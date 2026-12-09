import {recordShareChannel,recordVisitorEvent,shareVisitor} from './result-share-analytics';
import {funnelRateLimit,isBotAgent} from './funnel-stats';
import {requestContext} from './request-context';
import {cookieName,cookieOptions,sealSession,readSession,kakaoFriends,verifiedRecipient,deliverToFriend} from './friend-share';
import {SERVICE_INVITE,recordKakaoDelivery,kakaoDeliveryStatus,timingAttempts,timingShareBonus} from './ai-photo-timing';
import {mediaReadDiagnostics,mediaReadFailure} from './media-read-diagnostics';
import {guestFromRequest} from './guest-policy';
import {GuestService} from './guest';
import {PlatformAdminGuard} from './admin.controller';
import {appendAudit} from './audit';
import {Permit} from './admin-permissions';
import {Body,Controller,Get,Put,HttpCode,Header,Headers,Logger,Param,Post,Req,Res,UploadedFile,UseGuards,UseInterceptors} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {ConfigService} from '@nestjs/config';
import type {Media} from '@prisma/client';
import {mkdir,writeFile,readFile,open,rename,stat,unlink} from 'fs/promises';
import {mkdirSync} from 'fs';
import {diskStorage} from 'multer';
import {join,resolve} from 'path';
import {randomUUID,createHash,timingSafeEqual} from 'crypto';
const sharp:typeof import('sharp').default = require('sharp');
import {Readable} from 'stream';
import {pipeline} from 'stream/promises';
import {PlatformService} from './service';
import {PlatformAuthGuard,PlatformOptionalAuthGuard,PlatformMediaEdgeGuard} from './platform-auth.guard';
import {reject} from './http';
import {PlatformMediaStorage,managedMediaKey} from './media-storage';
import {GuestRegionGuard} from './guest-region';
import {adminPhotoThumbnail,renderThumbnail} from './admin-photo-thumbnail';
import {profileOpenPost,signupGated,SIGNUP_PREVIEW_BLUR,SIGNUP_PREVIEW_BRIGHTNESS} from './signup-gate';
import {officialAccountId} from './official-trial-comments';
import {MAX_VIDEO_SECONDS,MAX_VIDEO_SIDE,QUICKTIME_MIME,sourcePath,videoTools} from './video-transcode';
import {WATERMARK_VERSION,watermarkText} from './media-watermark-render';
import {profilePhotoInUse} from './profile-photos';
import {enqueueOperation} from './operations-events';
import {videoThumbnail} from './video-thumbnail';
import {isLibraryOriginal,libraryPostScope} from './media-library-policy';
import {ShareImageRenderer,SHARE_FALLBACK} from './share-image';
// 2026-11-13 user decision: a generous per-photo cap (was 5MB); the front shrinks photos to a 4096px long edge first and
// every image is re-encoded to WebP below, with sharp's 40MP input limit still guarding memory.
export const IMAGE_UPLOAD_MAX_BYTES=50*1024*1024;
@Controller('media')
export class PlatformMediaController {
 private readonly shareImages=new ShareImageRenderer();
 private readonly signupPreviews=new Map<string,Buffer>();
 private readonly logger=new Logger(PlatformMediaController.name);
 constructor(private service:PlatformService,private config:ConfigService,private storage:PlatformMediaStorage,private guests:GuestService){}
 @Post() @UseGuards(PlatformAuthGuard) @UseInterceptors(FileInterceptor('file',{storage:diskStorage({destination:(_req,_file,done)=>{const directory=join(resolve(process.env.MEDIA_ROOT||'.local/media'),'.uploads');mkdirSync(directory,{recursive:true});done(null,directory);},filename:(_req,_file,done)=>done(null,randomUUID())}),limits:{fileSize:300*1024*1024}}))
 async upload(@UploadedFile() file:any,@Req() req:any){
   const owner:string=req.guestOwner??req.user.sub;
   if(!file)reject(400,'INVALID_MEDIA','파일을 선택해주세요.');
   const root=resolve(this.config.get('MEDIA_ROOT')||'.local/media'),id=randomUUID(),destination=join(root,id);let saved=false,tracked=false,source='';
   try{
    // iPhone videos come as QuickTime (.mov); they are converted to MP4 by the worker (video-transcode.ts, 2026-11-01).
    const quicktime=file.mimetype===QUICKTIME_MIME||(file.mimetype==='application/octet-stream'&&/\.mov$/i.test(file.originalname||''));
    if(!quicktime&&!['image/jpeg','image/png','image/webp','video/mp4','video/webm'].includes(file.mimetype))reject(400,'INVALID_MEDIA','JPG·PNG·WebP 이미지 또는 MP4·WebM·MOV 동영상만 지원합니다.');
    if(req.guestOwner&&!file.mimetype.startsWith('image/'))reject(400,'GUEST_IMAGE_ONLY','체험에서는 사진만 올릴 수 있어요.');
    const type:'IMAGE'|'VIDEO'=file.mimetype.startsWith('image/')?'IMAGE':'VIDEO';let mime=quicktime?QUICKTIME_MIME:file.mimetype,size=file.size;let thumbnail:Buffer|undefined;
    await mkdir(root,{recursive:true});
    if(type==='IMAGE'){
     if(file.size>IMAGE_UPLOAD_MAX_BYTES)reject(400,'FILE_TOO_LARGE','사진은 한 장에 50MB까지 올릴 수 있습니다.');
     let bytes:Buffer;try{bytes=await sharp(await readFile(file.path),{limitInputPixels:40000000}).rotate().webp().toBuffer();mime='image/webp';}catch{reject(400,'INVALID_IMAGE','이미지 파일을 확인해주세요.');}
     size=bytes.length;await writeFile(destination,bytes,{mode:0o600});
     // 2026-12-07 user decision: the admin thumbnail is made with the upload (stored after the original, below).
     try{thumbnail=await renderThumbnail(bytes).toBuffer();}catch{thumbnail=undefined;}
    }else{
     const handle=await open(file.path,'r'),buffer=Buffer.alloc(12);try{await handle.read(buffer,0,12,0);}finally{await handle.close();}
     const atom=buffer.subarray(4,8).toString('latin1'),mp4=atom==='ftyp',webm=buffer.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])),mov=['ftyp','moov','mdat','wide','free','skip','pnot'].includes(atom);
     if(quicktime?!mov:mime==='video/mp4'?!mp4:!webm)reject(400,'INVALID_VIDEO','동영상 파일을 확인해주세요.');
     // Too long or larger than 4K is refused before anything is stored: QuickTime since 2026-11-01, MP4·WebM since 2026-11-02.
     let info:{seconds:number;side:number};try{info=await videoTools.probe(file.path,mime==='video/webm'?'matroska':'mov');}catch{reject(400,'INVALID_VIDEO','동영상 파일을 확인해주세요.');}
     if(info.seconds>MAX_VIDEO_SECONDS)reject(400,'VIDEO_TOO_LONG','동영상은 10분 이하만 올릴 수 있어요.');
     if(info.side>MAX_VIDEO_SIDE)reject(400,'VIDEO_TOO_LARGE','4K보다 큰 동영상은 올릴 수 없어요.');
     if(quicktime){source=sourcePath(root,id);await rename(file.path,source);}
     // MP4·WebM are stored without location or other metadata; QuickTime loses it in the worker conversion.
     else{try{await videoTools.strip(file.path,destination,mime);}catch{reject(400,'INVALID_VIDEO','동영상 파일을 확인해주세요.');}size=(await stat(destination)).size;}
    }
    const remote=this.storage.enabled;
    // Eligibility is recorded at upload, not inferred from a later post edit. Profile/plan references remain untouched.
    const creator=await this.service.db.creator.findUnique({where:{user_id:owner}});let watermarkMetadata:any=undefined;
    if(creator?.is_active){const member=await this.service.member(owner);
     // A handle outside the watermark format (older or operator-made accounts) skips the watermark instead of failing every upload;
     // operators hear of it once per member (2026-11-02 user decision: code-only defense, no production query).
     try{watermarkText(member.preferred_username);watermarkMetadata={watermarkEligible:WATERMARK_VERSION,watermarkHandle:member.preferred_username};}
     catch{await enqueueOperation(this.service.db as any,'media.watermark_skipped',{memberId:owner,status:'invalid_handle'},`watermark-skipped:${owner}`);}}
    const row=await this.service.db.media.create({data:{id,user_sub:owner,type,...(watermarkMetadata?{metadata:watermarkMetadata}:{}),original_name:file.originalname.slice(0,200),file_name:id,file_size:size,mime_type:mime,original_url:`/api/v1/media/${id}/file`,s3_upload_key:remote?`platform/${id}`:`local/${id}`,processing_status:quicktime?'PROCESSING':remote?'UPLOADING':'COMPLETED',processed_at:remote||quicktime?null:new Date()}});tracked=true;
    if(quicktime)return{id:row.id,type:'video',url:row.original_url,processing:true};
    if(remote){await this.storage.put(id,destination,mime,size);await this.service.db.media.update({where:{id},data:{processing_status:'COMPLETED',processed_at:new Date()}});}saved=true;
    // A thumbnail that fails to store is made again on the first console view (admin-photo-thumbnail); the upload still succeeds.
    if(thumbnail)await this.storage.putThumbnail(id,thumbnail).catch(()=>this.logger.warn({event:'media.thumbnail_store_failed',mediaId:id}));
    return{id:row.id,type:type==='IMAGE'?'image':'video',url:row.original_url};
   }catch(error){
    // Retain a failed row for orphan cleanup if the upload or DB completion was interrupted.
    if(tracked&&!saved&&this.storage.enabled){try{await this.service.db.media.update({where:{id},data:{processing_status:'FAILED',is_deleted:true,deleted_at:new Date()}});await this.storage.remove(`platform/${id}`);}catch{this.logger.error('Failed media upload requires orphan cleanup');}}
    throw error;
   }finally{for(const path of[file.path,...(!saved||this.storage.enabled?[destination]:[]),...(source&&!tracked?[source]:[])]){try{await unlink(path);}catch(e:any){if(e.code!=='ENOENT')throw e;}}}
 }
 private async authorize(id:string,req:any,signupGate=true){const m=await this.service.db.media.findUnique({where:{id},include:{postings:{include:{posting:true}}}});if(!m||m.is_deleted||m.processing_status!=='COMPLETED')reject(404,'MEDIA_NOT_FOUND','파일을 찾을 수 없습니다.');
   // A guest (signed-out trial) sees its own uploads and AI results through its cookie (2026-11-15).
   const guest=req.user?.sub?undefined:guestFromRequest(req);let allowed=req.user?.sub===m.user_sub||(!!guest&&guest===m.user_sub);
   if(isLibraryOriginal(m.metadata)){
    if(req.user?.sub!==m.user_sub)reject(403,'MEDIA_ACCESS_DENIED','파일 이용 권한이 없습니다.');
    return m;
   }
   const postScope=libraryPostScope(m.metadata);
   const links=m.postings.filter(link=>!link.is_deleted&&!link.posting.is_deleted&&(!postScope||link.posting_id===postScope));
   // Public references must never weaken a shared file's paid, private or adult restrictions.
   const restricted=links.filter(link=>link.posting.is_membership||link.posting.is_sensitive||!link.posting.is_public||link.posting.hidden_at||link.posting.review_hours_hidden);
   // 2026-12-08: a signed-out visitor gets only the blurred signup preview of a member's post media, never the original.
   const official=officialAccountId(this.config);let gated=false;
   if(!allowed){for(const link of restricted){if(!await this.service.access(link.posting,req.user?.sub))reject(403,'MEDIA_ACCESS_DENIED','파일 이용 권한이 없습니다.');}for(const link of links){if(signupGate&&!link.posting.guest_visible&&signupGated(link.posting.user_sub,req.user?.sub,official)&&link.posting_id!==await profileOpenPost(this.service.db,link.posting.user_sub)){gated=true;continue;}if(await this.service.access(link.posting,req.user?.sub)){allowed=true;break;}}}
   // Membership versions preserve image references; only images used by publicly active plans are public.
   if(!allowed&&!postScope&&m.type==='IMAGE'){allowed=!!await this.service.db.membershipItem.findFirst({where:{creator_id:m.user_sub,image:m.original_url,is_active:true,is_deleted:false}})||await profilePhotoInUse(this.service.db,m);}
   if(!allowed&&gated)reject(403,'SIGNUP_REQUIRED','회원가입 후 확인할 수 있습니다.');
   if(!allowed)reject(403,'MEDIA_ACCESS_DENIED','파일 이용 권한이 없습니다.');
   for(const link of restricted){if(!await this.service.consumeContent(link.posting,req.user?.sub))reject(403,'MEDIA_ACCESS_DENIED','파일 이용 권한이 없습니다.');}
   return m;
 }
 // Guest trial upload (2026-11-15): photos only, owned by the cookie's guest id; no watermark (not an active creator).
 @Post('guest') @UseGuards(GuestRegionGuard) @UseInterceptors(FileInterceptor('file',{storage:diskStorage({destination:(_req,_file,done)=>{const directory=join(resolve(process.env.MEDIA_ROOT||'.local/media'),'.uploads');mkdirSync(directory,{recursive:true});done(null,directory);},filename:(_req,_file,done)=>done(null,randomUUID())}),limits:{fileSize:300*1024*1024}}))
 async guestUpload(@UploadedFile() file:any,@Req() req:any){const owner=guestFromRequest(req);if(!owner){if(file?.path)void unlink(file.path).catch(()=>undefined);reject(401,'GUEST_SESSION_REQUIRED','체험을 시작하려면 안내에 동의해 주세요.');}req.guestOwner=owner;try{await this.guests.guard('upload',owner);}catch(error){if(file?.path)void unlink(file.path).catch(()=>undefined);throw error;}return this.upload(file,req);}
 private async shareableResult(id:string,owner?:string){
  const media=await this.service.db.media.findUnique({where:{id},include:{postings:{include:{posting:true}}}});
  const meta=media?.metadata as any;
  if(!media||media.type!=='IMAGE'||media.is_deleted||media.processing_status!=='COMPLETED'||!meta?.aiGenerated||
    (owner&&media.user_sub!==owner)||meta.sensitivePhoto||isLibraryOriginal(meta)||libraryPostScope(meta)||
    media.postings.some(({posting:p})=>p.is_sensitive||p.is_membership||p.hidden_at||p.review_hours_hidden||!p.is_public||p.is_deleted)){
   reject(404,'RESULT_NOT_FOUND','공유할 수 없는 결과예요.');
  }
  return media;
 }
 @Post('result-shares') @UseGuards(PlatformOptionalAuthGuard)
 async createResultShare(@Req() req:any,@Body() body:any){
  const owner=req.user?.sub||this.guests.require(req);
  if(typeof body?.mediaId!=='string'||!/^[a-f0-9-]{36}$/.test(body.mediaId))reject(400,'INVALID_RESULT','결과를 선택해 주세요.');
  await this.shareableResult(body.mediaId,owner);
  const presets=Array.isArray(body.presets)?body.presets.filter((v:unknown)=>typeof v==='string'&&/^\/brand\/ai-photo\/[a-zA-Z0-9_./-]{1,180}\.(webp|png)$/.test(v)&&!v.includes('..')).slice(0,20):[];
  const campaign=typeof body.campaign==='string'&&/^[a-zA-Z0-9_.-]{1,40}$/.test(body.campaign)?body.campaign:null;
  const code=randomUUID().replace(/-/g,'');
  const db=this.service.db;
  await db.$executeRaw`INSERT INTO ai_result_shares(code,media_id,presets,campaign,created_at) VALUES(${code},${body.mediaId},${JSON.stringify(presets)},${campaign},NOW(3)) ON DUPLICATE KEY UPDATE presets=IF(${presets.length}>0,${JSON.stringify(presets)},presets)`;
  const [row]=await db.$queryRaw<{code:string}[]>`SELECT code FROM ai_result_shares WHERE media_id=${body.mediaId}`;
  const attempts=await timingAttempts(db,owner);
  return {code:row.code,sharesLeft:attempts.sharesLeft,friendSharing:!!this.config.get('KAKAO_REST_API_KEY')};
 }
 private friendOwner(req:any):string{return req.user?.sub||this.guests.require(req);}
 private friendOrigin(){
  if(this.config.get('APP_ENV')==='prod')return 'https://crefans.com';
  return new URL(this.config.get('PUBLIC_API_ORIGIN')||'https://crefans.com').origin;
 }
 private friendSession(req:any){
  return readSession(this.config.get('LOCAL_AUTH_SECRET'),req.cookies?.[cookieName],this.friendOwner(req));
 }
 @Get('friend-share/connect') @UseGuards(PlatformOptionalAuthGuard)
 connectFriend(@Req() req:any,@Res() res:any){
  const client=this.config.get<string>('KAKAO_REST_API_KEY');
  if(!client)reject(503,'FRIEND_SHARE_CONFIG','친구 공유 설정이 필요해요.');
  const state=randomUUID(),actor=this.friendOwner(req),redirect=this.friendOrigin()+'/api/v1/media/friend-share/callback';
  res.cookie(cookieName,sealSession(this.config.get('LOCAL_AUTH_SECRET'),{actor,state,expires:Date.now()+600000}),cookieOptions);
  res.set('Cache-Control','no-store').redirect('https://kauth.kakao.com/oauth/authorize?'+new URLSearchParams({client_id:client,redirect_uri:redirect,response_type:'code',scope:'friends,talk_message',state}));
 }
 @Get('friend-share/callback') @UseGuards(PlatformOptionalAuthGuard)
 async finishFriendLogin(@Req() req:any,@Res() res:any){
  const previous=this.friendSession(req),origin=this.friendOrigin(),end=origin+'/service/friend-share-connected';
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  if(!previous.state||previous.state!==req.query.state)reject(403,'INVALID_STATE','카카오 연결을 다시 시작해 주세요.');
  res.clearCookie(cookieName,{path:cookieOptions.path});
  if(typeof req.query.code!=='string'||req.query.error)return res.redirect(end+'?cancelled=1');
  const params=new URLSearchParams({grant_type:'authorization_code',code:req.query.code,client_id:this.config.get('KAKAO_REST_API_KEY'),redirect_uri:origin+'/api/v1/media/friend-share/callback'});
  const clientSecret=this.config.get<string>('KAKAO_CLIENT_SECRET');if(clientSecret)params.set('client_secret',clientSecret);
  const reply=await fetch('https://kauth.kakao.com/oauth/token',{method:'POST',body:params,signal:AbortSignal.timeout(5000)});
  if(!reply.ok)return res.redirect(end+'?cancelled=1');
  const data=await reply.json();if(typeof data.access_token!=='string')return res.redirect(end+'?cancelled=1');
  res.cookie(cookieName,sealSession(this.config.get('LOCAL_AUTH_SECRET'),{actor:previous.actor,expires:Date.now()+600000,token:data.access_token}),cookieOptions);
  return res.redirect(end);
 }
 @Get('friend-share/friends') @Header('Cache-Control','no-store') @UseGuards(PlatformOptionalAuthGuard)
 async selectableFriends(@Req() req:any){
  const {token}=this.friendSession(req);if(!token)reject(403,'FRIEND_LOGIN_REQUIRED','카카오 계정을 연결해 주세요.');
  const offset=Number(req.query.offset||0);if(!Number.isSafeInteger(offset)||offset<0)reject(400,'INVALID_OFFSET','친구 목록을 다시 열어 주세요.');
  return kakaoFriends(this.config.get('LOCAL_AUTH_SECRET'),token,offset);
 }
 @Post('friend-share/intent') @UseGuards(PlatformOptionalAuthGuard)
 async shareIntent(@Req() req:any,@Body() body:any){
  const actor=this.friendOwner(req);
  let state:string;
  if(body?.purpose===SERVICE_INVITE){
   if(req.user?.sub)reject(403,'GUEST_ONLY','비회원 체험에서 사용할 수 있어요.');
   state=SERVICE_INVITE;
  }else{
   const {media}=await this.sharedResult(body?.code);
   if(media.user_sub!==actor)reject(403,'INVALID_OWNER','내 결과 사진을 선택해 주세요.');
   state=media.id;
  }
  if(!this.config.get('KAKAO_WEBHOOK_KEY_SHA256'))reject(503,'FRIEND_SHARE_CONFIG','공유 설정을 확인해 주세요.');
  const expires=Date.now()+30*60000;
  return {intent:sealSession(this.config.get('LOCAL_AUTH_SECRET'),{actor:'kakao-delivery',token:actor,state,expires}),expires};
 }
 private deliveryIntent(value:unknown){
  if(typeof value!=='string'||value.length>2048)reject(400,'INVALID_INTENT','공유 화면을 다시 열어 주세요.');
  return readSession(this.config.get('LOCAL_AUTH_SECRET'),value,'kakao-delivery');
 }
 @Post('friend-share/status') @UseGuards(PlatformOptionalAuthGuard)
 async deliveryStatus(@Req() req:any,@Body() body:any){
  const actor=this.friendOwner(req),session=this.deliveryIntent(body?.intent);
  if(session.token!==actor)reject(403,'INVALID_OWNER','내 공유 결과를 확인해 주세요.');
  return kakaoDeliveryStatus(this.service.db,actor,body.intent);
 }
 @Post('friend-share/webhook') @HttpCode(200)
 async shareDelivered(@Req() req:any,@Body() body:any){
  const expected=this.config.get<string>('KAKAO_WEBHOOK_KEY_SHA256')||'';
  const key=/^KakaoAK ([a-f0-9]{32})$/i.exec(req.get('Authorization')||'')?.[1];
  if(!key||!/^[a-f0-9]{64}$/.test(expected)||!timingSafeEqual(Buffer.from(expected,'hex'),createHash('sha256').update(key).digest()))reject(401,'INVALID_CALLBACK','유효한 카카오 알림이 필요해요.');
  const resource=req.get('X-Kakao-Resource-ID');
  if(body?.CHAT_TYPE!=='DirectChat'||!body.HASH_CHAT_ID||!body.cf_intent||!resource||resource.length>256)return;
  let session:ReturnType<typeof readSession>;
  try{session=this.deliveryIntent(body.cf_intent);}catch{return;}
  if(session.token&&session.state)await recordKakaoDelivery(this.service.db,session.token,session.state,body.cf_intent,resource);
 }
 @Post('friend-share/send') @UseGuards(PlatformOptionalAuthGuard)
 async sendFriend(@Req() req:any,@Body() body:any){
  const {token,actor}=this.friendSession(req);
  if(!token||!verifiedRecipient(this.config.get('LOCAL_AUTH_SECRET'),token,body?.uuid,body?.proof))reject(400,'INVALID_FRIEND','친구 목록에서 받을 사람을 선택해 주세요.');
  const {media}=await this.sharedResult(body.code);
  if(media.user_sub!==actor)reject(403,'INVALID_OWNER','내 결과 사진을 선택해 주세요.');
  const origin=this.friendOrigin(),url=origin+'/r/'+body.code,img=origin+'/api/v1/media/result-shares/'+body.code+'/preview.jpg';
  const title=typeof body.title==='string'?Array.from(body.title).slice(0,100).join(''):'AI 사진 편집 결과';
  const result=await timingShareBonus(this.service.db,actor,media.id,()=>deliverToFriend(token,body.uuid,url,img,title));
  await recordShareChannel(this.service.db,body.code,'friend').catch(()=>false);
  return result;
 }
 private async sharedResult(code:string){
  if(typeof code!=='string'||!/^[a-f0-9]{32}$/.test(code))reject(404,'RESULT_NOT_FOUND','공유 결과를 찾을 수 없어요.');
  const [row]=await this.service.db.$queryRaw<{media_id:string;presets:unknown;campaign:string|null}[]>`SELECT media_id,presets,campaign FROM ai_result_shares WHERE code=${code}`;
  if(!row)reject(404,'RESULT_NOT_FOUND','공유 결과를 찾을 수 없어요.');
  return {row,media:await this.shareableResult(row.media_id)};
 }
 // 2026-12-06 share analytics (result-share-analytics.ts): the /r page reports a visit, and later a trial or signup from the same browser.
 @Post('result-shares/:code/events') @UseGuards(PlatformOptionalAuthGuard)
 async resultShareEvent(@Param('code') code:string,@Body() body:any,@Req() req:any,@Headers('user-agent') userAgent?:string){
  const kind=body?.kind;if(!body||typeof body!=='object'||Object.keys(body).some(k=>k!=='kind')||typeof kind!=='string')reject(400,'INVALID_SHARE_EVENT','알 수 없는 기록이에요.');
  if(!funnelRateLimit(requestContext.getStore()?.ip))reject(429,'RATE_LIMITED','잠시 후 다시 시도해주세요.');
  const {media}=await this.sharedResult(code);
  if(isBotAgent(userAgent))return{recorded:false};
  const viewer=req.user?.sub||guestFromRequest(req);if(viewer&&viewer===media.user_sub)return{recorded:false};
  const secret=String(this.config.get('LOCAL_AUTH_SECRET')||'');if(secret.length<32)return{recorded:false};
  return{recorded:await recordVisitorEvent(this.service.db,code,kind,shareVisitor(secret,requestContext.getStore()?.ip,userAgent))};
 }
 @Get('result-shares/:code')
 async resultInfo(@Param('code') code:string){
  const {row}=await this.sharedResult(code);
  return {presets:typeof row.presets==='string'?JSON.parse(row.presets):row.presets,campaign:row.campaign};
 }
 @Get('result-shares/:code/preview.jpg')
 async resultPreview(@Param('code') code:string,@Res() res:any){
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  const {media,row}=await this.sharedResult(code);
  const presets=typeof row.presets==='string'?JSON.parse(row.presets):row.presets;
  const christmas=Array.isArray(presets)&&presets.some(src=>typeof src==='string'&&src.startsWith('/brand/ai-photo/costumes/christmas-'));
  const bytes=await this.shareImages.render(media,this.config.get('MEDIA_ROOT')||'.local/media',this.storage,christmas);
  const {media:current}=await this.sharedResult(code);
  if(current.id!==media.id||+current.updated_at!==+media.updated_at)reject(404,'RESULT_NOT_FOUND','공유 결과를 찾을 수 없어요.');
  return res.type('image/jpeg').send(bytes);
 }
 @Get('result-shares/:code/image')
 async resultImage(@Param('code') code:string,@Req() req:any,@Res() res:any){
  const {media}=await this.sharedResult(code);
  return sendMediaFile(this.storage,this.config,media,req,res);
 }
 /** Public sharing deliberately ignores all sender cookies and checks permissions again after rendering. */
 @Get('posts/:id/share-image')
 async shareImage(@Param('id') id:string,@Res() res:any){
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const fallback=()=>res.redirect(302,SHARE_FALLBACK);
  if(!/^[0-9a-f-]{36}$/i.test(id))return fallback();
  const select=async()=>{
   const post=await this.service.db.posting.findFirst({where:{id,is_deleted:false,hidden_at:null,status:'PUBLISHED'},include:{medias:{where:{is_deleted:false},include:{media:true},orderBy:{sort_order:'asc'}}}});
   if(!post||post.is_membership||post.is_sensitive||!post.is_public||!await this.service.access(post))return null;
   const first=post.medias[0]?.media;if(!first||(first.metadata as any)?.sensitivePhoto===true||first.is_deleted||first.processing_status!=='COMPLETED')return null;
   try{return await this.authorize(first.id,{},false);}catch(error:any){if([403,404].includes(error.getStatus?.()))return null;throw error;}
  };
  const media=await select();if(!media)return fallback();
  let bytes:Buffer;try{bytes=await this.shareImages.render(media,this.config.get('MEDIA_ROOT')||'.local/media',this.storage);}catch{res.setHeader('Retry-After','30');return fallback();}
  const current=await select();if(!current||current.id!==media.id||current.updated_at.getTime()!==media.updated_at.getTime())return fallback();
  res.setHeader('Content-Type','image/jpeg');return res.send(bytes);
 }
 /** The uploader polls this while an iPhone video is being converted (2026-11-01); other members get 404. */
 @Get(':id/thumbnail') @UseGuards(PlatformAuthGuard)
 async thumbnail(@Param('id') id:string,@Req() req:any,@Res() res:any){
   const media=await this.service.db.media.findFirst({where:{id,user_sub:req.user.sub,type:'VIDEO',is_deleted:false,processing_status:'COMPLETED'}});
   if(!media)reject(404,'MEDIA_NOT_FOUND','동영상을 찾을 수 없습니다.');
   const jpeg=await videoThumbnail(media,this.storage,resolve(this.config.get('MEDIA_ROOT')||'.local/media'));
   res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}).type('image/jpeg').send(jpeg);
 }
 @Get(':id/status') @UseGuards(PlatformAuthGuard)
 async status(@Param('id') id:string,@Req() req:any){
   const m=await this.service.db.media.findFirst({where:{id,user_sub:req.user.sub,is_deleted:false},select:{processing_status:true}});
   if(!m)reject(404,'MEDIA_NOT_FOUND','파일을 찾을 수 없습니다.');
   return{status:m.processing_status==='COMPLETED'?'completed':m.processing_status==='FAILED'?'failed':'processing'};
 }
 @Get(':id/edge-authorize') @UseGuards(PlatformMediaEdgeGuard,PlatformOptionalAuthGuard)
 async edgeAuthorize(@Param('id') id:string,@Req() req:any){
   const m=await this.authorize(id,req);
   if(!managedMediaKey(m.s3_upload_key))return{delivery:'api'};
   if(m.s3_upload_key!==`platform/${id}`)reject(503,'STORAGE_KEY_MISMATCH','미디어 경로 확인이 필요합니다.');
   const range=req.headers?.range;
   if(range){const match=/^bytes=(\d{1,16})?-(\d{0,16})$/.exec(range),size=Number(m.file_size);if(!match||(!match[1]&&!match[2])||(match[1]?(Number(match[1])>=size||(match[2]&&Number(match[2])<Number(match[1]))):Number(match[2])===0))reject(416,'INVALID_RANGE','미디어 범위를 확인해주세요.');}
   return{delivery:'s3',key:m.s3_upload_key};
 }
 /** 2026-12-08: the blurred preview a signed-out visitor sees on a member's post (360px, blur and dimmed); only for media a
  *  signed-out visitor may otherwise see, and only when it belongs to a post. Not a substitute for the original. */
 @Get(':id/signup-preview') @UseGuards(PlatformOptionalAuthGuard)
 async signupPreview(@Param('id') id:string,@Res() res:any){
  if(!/^[0-9a-f-]{36}$/i.test(id))reject(404,'MEDIA_NOT_FOUND','파일을 찾을 수 없습니다.');
  const m=await this.authorize(id,{},false);
  if(!m.postings.some((link:any)=>!link.is_deleted&&!link.posting.is_deleted))reject(404,'MEDIA_NOT_FOUND','파일을 찾을 수 없습니다.');
  const key=`${m.id}:${m.updated_at.getTime()}`;let bytes=this.signupPreviews.get(key);
  if(!bytes){
   const root=resolve(this.config.get('MEDIA_ROOT')||'.local/media');
   const source=m.type==='VIDEO'?await videoThumbnail(m as any,this.storage,root):await adminPhotoThumbnail(m,this.storage,root);
   bytes=await sharp(source).resize(360,360,{fit:'inside',withoutEnlargement:true}).blur(SIGNUP_PREVIEW_BLUR).modulate({brightness:SIGNUP_PREVIEW_BRIGHTNESS}).jpeg({quality:70}).toBuffer();
   if(this.signupPreviews.size>=64)this.signupPreviews.delete(this.signupPreviews.keys().next().value!);this.signupPreviews.set(key,bytes);
  }
  res.set({'Cache-Control':'public, max-age=600','Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
  return res.send(bytes);
 }
 @Get(':id/origin-file') @UseGuards(PlatformOptionalAuthGuard)
 async originDownload(@Param('id') id:string,@Req() req:any,@Res() res:any){return this.download(id,req,res);}
 @Get(':id/file') @UseGuards(PlatformOptionalAuthGuard)
 async download(@Param('id') id:string,@Req() req:any,@Res() res:any){
   return sendMediaFile(this.storage,this.config,await this.authorize(id,req),req,res);
 }
 @Get(':id/library-file') @UseGuards(PlatformAuthGuard)
 async libraryDownload(@Param('id') id:string,@Req() req:any,@Res() res:any){
   res.setHeader('Cache-Control','private, no-store');
   const m=await this.service.db.media.findFirst({where:{
     id,user_sub:req.user.sub,is_deleted:false,processing_status:'COMPLETED',
     AND:[{metadata:{path:'$.aiLibrary.active',equals:true}}],
   }});
   if(!m)reject(404,'MEDIA_NOT_FOUND','보관함 파일을 찾을 수 없습니다.');
   return sendMediaFile(this.storage,this.config,m,req,res);
 }
}

async function sendMediaFile(storage:PlatformMediaStorage,config:ConfigService,m:Media,req:any,res:any){
   res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type',m.mime_type);res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Vary','Cookie');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
   if(managedMediaKey(m.s3_upload_key)){
    // Safe direct-origin/rollback path. CDN authorization reuses the exact checks above.
    const range=req.headers?.range,abort=new AbortController(),closed=()=>abort.abort();
    if(range&&(typeof range!=='string'||!/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range))){res.setHeader('Content-Range',`bytes */${m.file_size}`);return res.status(416).end();}
    res.once('close',closed);
    try{
     const object=await storage.read(m.s3_upload_key,{head:req.method==='HEAD',range,signal:abort.signal});
     res.setHeader('Accept-Ranges','bytes');
     if(object.ContentLength!==undefined)res.setHeader('Content-Length',object.ContentLength);
     if('ContentRange' in object&&object.ContentRange){res.status(206);res.setHeader('Content-Range',object.ContentRange);}
     if(req.method==='HEAD')return res.end();
     await pipeline(object.Body as Readable,res);
    }catch(error:any){
     if(abort.signal.aborted)return;
     if(res.headersSent){res.destroy();return;}
     if(error.$metadata?.httpStatusCode===416){res.setHeader('Content-Range',`bytes */${m.file_size}`);return res.status(416).end();}
     req[mediaReadFailure]=mediaReadDiagnostics(m.id,error);
     reject(503,'STORAGE_UNAVAILABLE','미디어를 불러오지 못했습니다.');
    }finally{res.off('close',closed);}
    return;
   }
   if(m.s3_upload_key.startsWith('local/'))return res.sendFile(join(resolve(config.get('MEDIA_ROOT')||'.local/media'),m.file_name));
   const abort=new AbortController(),closed=()=>abort.abort();
   res.once('close',closed);
   let destroy:undefined|(()=>void);
   try{
    const {object,mime,close}=await storage.readLegacy(m,{range:req.headers.range,signal:abort.signal});
    destroy=close;
    res.setHeader('Content-Type',mime);
    if(object.ContentRange){res.status(206);res.setHeader('Content-Range',object.ContentRange);}
    res.setHeader('Accept-Ranges','bytes');
    if(object.ContentLength!==undefined)res.setHeader('Content-Length',object.ContentLength);
    await pipeline(object.Body as Readable,res);
   }catch(error:any){
    if(abort.signal.aborted)return;
    if(res.headersSent){res.destroy();return;}
    if(typeof error.getStatus!=='function'||error.getStatus()===503)req[mediaReadFailure]=mediaReadDiagnostics(m.id,error);
    if(typeof error.getStatus==='function')throw error;
    reject(503,'STORAGE_UNAVAILABLE','미디어를 불러오지 못했습니다.');
   }finally{res.off('close',closed);destroy?.();}
 }

const availablePhoto:import('@prisma/client').Prisma.MediaWhereInput={is_deleted:false,processing_status:'COMPLETED',type:'IMAGE',mime_type:{in:['image/jpeg','image/png','image/webp','image/gif','image/avif']}};
function belongsToPost(metadata:unknown,postId:string){
 const scope=libraryPostScope(metadata);
 return !isLibraryOriginal(metadata)&&(!scope||scope===postId);
}

@Controller('admin/posts') @UseGuards(PlatformAdminGuard)
export class AdminPostPhotosController {
 constructor(private service:PlatformService,private config:ConfigService,private storage:PlatformMediaStorage){}

 @Get(':id/photos') @Permit(['content','view']) @Header('Cache-Control','private, no-store')
 async photos(@Param('id') postId:string){
  // 2026-12-10 user request: operators still see a post its author deleted (soft delete keeps body and attachments).
  const post=await this.service.db.posting.findFirst({where:{id:postId},select:{content:true,medias:{
   where:{is_deleted:false,media:availablePhoto},orderBy:[{sort_order:'asc'},{id:'asc'}],select:{media:{select:{id:true,metadata:true}}}
  }}});
  if(!post)reject(404,'POST_NOT_FOUND','게시물을 찾을 수 없습니다.');
  const photos=post.medias.filter(link=>belongsToPost(link.media.metadata,postId)).map(link=>link.media);
  return {content:post.content,photos:photos.map(media=>media.id),sensitivePhotos:photos.filter(media=>(media.metadata as any)?.sensitivePhoto===true).map(media=>media.id)};
 }

 @Put(':id/photos/:photoId/sensitivity') @Permit(['content','update'])
 async sensitivity(@Param('id') postId:string,@Param('photoId') photoId:string,@Body() input:any,@Req() req:any){
  if(typeof input?.sensitive!=='boolean')reject(400,'INVALID_INPUT','민감 사진 설정을 확인해 주세요.');
  return this.service.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT id FROM postings WHERE id=${postId} FOR UPDATE`;
   await tx.$queryRaw`SELECT id FROM medias WHERE id=${photoId} FOR UPDATE`;
   const link=await tx.postingMedia.findFirst({where:{posting_id:postId,media_id:photoId,is_deleted:false,posting:{is_deleted:false},media:availablePhoto},select:{media:{select:{metadata:true}}}});
   if(!link||!belongsToPost(link.media.metadata,postId))reject(404,'MEDIA_NOT_FOUND','첨부 사진을 찾을 수 없습니다.');
   const metadata=(link.media.metadata||{}) as Record<string,any>;
   if((metadata.sensitivePhoto===true)!==input.sensitive){
    await tx.media.update({where:{id:photoId},data:{metadata:{...metadata,sensitivePhoto:input.sensitive}}});
    await appendAudit(tx,{category:'admin',action:'admin.photo_sensitivity',entityId:photoId,data:{postId,status:input.sensitive?'covered':'visible',changedBy:String(req.admin.id)}});
   }
   return {sensitive:input.sensitive};
  });
 }

 @Get(':id/photos/:photoId') @Permit(['content','view'])
 async file(@Param('id') postId:string,@Param('photoId') photoId:string,@Req() req:any,@Res() res:any){
  const link=await this.service.db.postingMedia.findFirst({where:{posting_id:postId,media_id:photoId,is_deleted:false,
   media:availablePhoto},select:{media:true}});
  if(!link||!belongsToPost(link.media.metadata,postId))reject(404,'MEDIA_NOT_FOUND','첨부 사진을 찾을 수 없습니다.');
  return sendMediaFile(this.storage,this.config,link.media,req,res);
 }
}
