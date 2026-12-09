// Public room messages are separate from legacy private creator_questions.
import {Body,Controller,Delete,Get,Header,Param,Post,Put,Query,Req,Res,UseGuards} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {createHash,createHmac,randomBytes,randomInt} from 'node:crypto';
import {PrismaService} from '../prisma/prisma.service';
import {LocalMemberService} from '../auth/local/local-member.service';
import {PlatformAuthGuard,PlatformOptionalAuthGuard} from './platform-auth.guard';
import {guestIpHash} from './guest-policy';
import {requestContext} from './request-context';
import {reject,text} from './http';
export const CHAT_NAMES=['노래하는별','춤추는여우','웃고있는달','꿈꾸는나무','반짝이는숲','산책하는곰','여행하는새','미소짓는꽃','수줍은토끼','용감한사슴','다정한구름','포근한바람','행복한하늘','씩씩한고래','느긋한수달','졸고있는곰','책읽는여우','별보는토끼','햇살든정원','바다빛하늘'];
const COOKIE='cf_creator_chat',PAGE=50,REPORT_REASONS=['INAPPROPRIATE','COPYRIGHT','SPAM','HARASSMENT','PRIVACY','OTHER'];
export const chatSettingKey=(room:string)=>'creator_chat:'+createHash('sha256').update(room).digest('hex').slice(0,40);
async function chatSettings(db:Pick<PrismaService,'platformSetting'>,room:string){
 const row=await db.platformSetting.findUnique({where:{key:chatSettingKey(room)}}),value=row?.value as {enabled?:boolean;active?:boolean}|null;
 // 2026-12-09 user decision: a creator who never chose stays off (opt-in). Legacy enabled-only rows controlled sending only; keep them visible.
 if(!row)return{enabled:false,active:false};
 return typeof value?.active==='boolean'?{enabled:value.enabled!==false,active:value.active}:{enabled:true,active:value?.enabled!==false};
}
async function chatEnabled(db:Pick<PrismaService,'platformSetting'>,room:string){const state=await chatSettings(db,room);return state.enabled&&state.active;}

export const chatItem=(m:any)=>({id:m.id,body:m.body,nickname:m.nickname,isCreator:m.is_creator,createdAt:m.created_at,isPrivate:m.is_private===true});
async function creator(db:PrismaService,id:string){
 const c=await db.creator.findUnique({where:{user_id:String(id)},select:{display_name:true}});
 const m=c?await db.member.findFirst({where:{id:String(id),enabled:true},select:{id:true}}):null;
 if(!m)reject(404,'CREATOR_NOT_FOUND','크리에이터를 찾을 수 없어요.');return c!;
}
async function identity(db:PrismaService,config:ConfigService,room:string,req:any,res:any){
 let token=req.cookies?.[COOKIE];
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token)){
  token=randomBytes(32).toString('base64url');
  res.cookie(COOKIE,token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/'});
 }
 const secret=config.get<string>('LOCAL_AUTH_SECRET');if(!secret||secret.length<64)reject(503,'CHAT_UNAVAILABLE','대화방을 준비하고 있어요.');
 const token_hash=createHmac('sha256',secret!).update('creator-chat:'+room+':'+token).digest('hex');
 const where={creator_id_token_hash:{creator_id:room,token_hash}};
 const found=await db.creatorChatAlias.findUnique({where});if(found)return found;
 for(let i=0;i<30;i++){
  const nickname=CHAT_NAMES[randomInt(CHAT_NAMES.length)]+'_'+String(randomInt(100)).padStart(2,'0');
  try{return await db.creatorChatAlias.create({data:{creator_id:room,token_hash,nickname}});}
  catch(e){if(e?.code!=='P2002')throw e;const concurrent=await db.creatorChatAlias.findUnique({where});if(concurrent)return concurrent;}
 }
 reject(503,'CHAT_UNAVAILABLE','잠시 후 다시 참여해 주세요.');
}
async function list(db:PrismaService,room:string,before?:string,isOwner=false){
 const visible=isOwner?{}:{is_private:false};
 let cursor;
 if(before){cursor=await db.creatorChatMessage.findFirst({where:{id:before,creator_id:room,is_deleted:false,...visible},select:{id:true}});if(!cursor)reject(400,'CHAT_CURSOR','대화 위치를 확인해 주세요.');}
 const rows=await db.creatorChatMessage.findMany({where:{creator_id:room,is_deleted:false,...visible},orderBy:[{created_at:'desc'},{id:'desc'}],take:PAGE+1,...(cursor?{cursor:{id:cursor.id},skip:1}:{})});
 return{items:rows.slice(0,PAGE).reverse().map(chatItem),nextCursor:rows.length>PAGE?rows[PAGE-1].id:null};
}
@Controller('creators/:creatorId/chat')
export class CreatorChatController{
 constructor(private db:PrismaService,private config:ConfigService,private limiter:LocalMemberService){}
 @Get() @Header('Cache-Control','private, no-store') @UseGuards(PlatformOptionalAuthGuard)
 async read(@Param('creatorId') room:string,@Query('before') before:string,@Req() req:any,@Res({passthrough:true}) res:any){
  const c=await creator(this.db,room),isOwner=req.user?.sub===room;
  const state=await chatSettings(this.db,room);
  if(!state.enabled)return{items:[],nextCursor:null,name:c.display_name,isOwner,nickname:'',...state};
  const alias=isOwner?null:await identity(this.db,this.config,room,req,res),nickname=alias?alias.nickname:c.display_name;
  return{...await list(this.db,room,before,isOwner),name:c.display_name,isOwner,nickname,blocked:!!alias?.blocked_at,...state};
 }
 @Get('settings') @Header('Cache-Control','private, no-store')
 async availability(@Param('creatorId') room:string){await creator(this.db,room);return chatSettings(this.db,room);}
 @Put(':id') @UseGuards(PlatformOptionalAuthGuard)
 async edit(@Param('creatorId') room:string,@Param('id') id:string,@Body('body') raw:unknown,@Req() req:any,@Res({passthrough:true}) res:any){
  const body=text(raw,300);await creator(this.db,room);
  const own=req.user?.sub===room?{is_creator:true}:{is_creator:false,is_private:false,nickname:(await identity(this.db,this.config,room,req,res)).nickname};
  const result=await this.db.creatorChatMessage.updateMany({where:{id,creator_id:room,is_deleted:false,...own},data:{body}});
  if(!result.count)reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없어요.');
  return chatItem(await this.db.creatorChatMessage.findUnique({where:{id}}));
 }
 @Delete(':id') @UseGuards(PlatformOptionalAuthGuard)
 async remove(@Param('creatorId') room:string,@Param('id') id:string,@Req() req:any,@Res({passthrough:true}) res:any){
  await creator(this.db,room);
  const own=req.user?.sub===room?{}:{is_creator:false,is_private:false,nickname:(await identity(this.db,this.config,room,req,res)).nickname};
  const result=await this.db.creatorChatMessage.updateMany({where:{id,creator_id:room,is_deleted:false,...own},data:{is_deleted:true}});
  if(!result.count)reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없어요.');return{ok:true};
 }
 @Post() @UseGuards(PlatformOptionalAuthGuard)
 async send(@Param('creatorId') room:string,@Body('body') raw:unknown,@Req() req:any,@Res({passthrough:true}) res:any){
  const body=text(raw,300),c=await creator(this.db,room),isCreator=req.user?.sub===room;
  if(!await chatEnabled(this.db,room))reject(403,'CHAT_DISABLED','익명 채팅이 꺼져 있어요.');
  const ip=guestIpHash(this.config,requestContext.getStore()?.ip);
  await this.limiter.limit('creator-chat-ip:'+ip,5,10);
  await this.limiter.limit('creator-chat-ip-day:'+ip,300,86400);
  const alias=isCreator?null:await identity(this.db,this.config,room,req,res),nickname=alias?alias.nickname:'';
  if(alias?.blocked_at)reject(403,'CHAT_BLOCKED','크리에이터가 이 방에서 메시지를 보낼 수 없게 했어요.');
  return this.db.$transaction(async tx=>{
   // Serialize sends with the owner switch so nothing is inserted after disabling commits.
   await tx.$queryRaw`SELECT user_id FROM creators WHERE user_id=${room} FOR UPDATE`;
   if(!await chatEnabled(tx,room))reject(403,'CHAT_DISABLED','익명 채팅이 꺼져 있어요.');
   return chatItem(await tx.creatorChatMessage.create({data:{creator_id:room,body,nickname,is_creator:isCreator}}));
  });
 }
 // 2026-12-09: anyone can report a public message; operators review it in the admin report queue (user_reports, CHAT_MESSAGE).
 @Post(':id/report') @UseGuards(PlatformOptionalAuthGuard)
 async report(@Param('creatorId') room:string,@Param('id') id:string,@Body('reason') reason:unknown,@Req() req:any,@Res({passthrough:true}) res:any){
  if(!REPORT_REASONS.includes(reason as string))reject(400,'INVALID_REPORT_REASON','신고 사유를 선택해 주세요.');
  await creator(this.db,room);
  const ip=guestIpHash(this.config,requestContext.getStore()?.ip);
  await this.limiter.limit('creator-chat-report-ip:'+ip,10,3600);
  if(!await this.db.creatorChatMessage.findFirst({where:{id,creator_id:room,is_deleted:false,is_private:false},select:{id:true}}))reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없어요.');
  // A signed-in reporter is the member (gets the review result notice); an anonymous one is their per-room alias.
  const reporter=req.user?.sub||'chat-alias:'+(await identity(this.db,this.config,room,req,res)).id;
  if(!await this.db.userReport.findFirst({where:{reporter_id:reporter,target_type:'CHAT_MESSAGE',target_id:id,status:'PENDING'},select:{id:true}}))
   await this.db.userReport.create({data:{reporter_id:reporter,target_type:'CHAT_MESSAGE',target_id:id,reason:reason as any}});
  return{message:'신고를 접수했어요.'};
 }
}
@Controller('studio/chat') @UseGuards(PlatformAuthGuard)
export class StudioChatController{
 constructor(private db:PrismaService){}
 @Get() @Header('Cache-Control','private, no-store')
 async read(@Req() req:any,@Query('before') before:string){const c=await creator(this.db,req.user.sub);return{...await list(this.db,req.user.sub,before,true),name:c.display_name,isOwner:true,nickname:c.display_name,creatorId:req.user.sub,...await chatSettings(this.db,req.user.sub)};}
 @Put(':id/visibility') async visibility(@Req() req:any,@Param('id') id:string,@Body('isPrivate') value:unknown){
  if(typeof value!=='boolean')reject(400,'INVALID_CHAT_VISIBILITY','공개 여부를 확인해 주세요.');
  await creator(this.db,req.user.sub);
  const result=await this.db.creatorChatMessage.updateMany({where:{id,creator_id:req.user.sub,is_deleted:false},data:{is_private:value as boolean}});
  if(!result.count)reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없어요.');return{isPrivate:value};
 }
 @Put('settings') async settings(@Req() req:any,@Body('enabled') value:unknown,@Body('active') active?:unknown){
  if((value===undefined&&active===undefined)||(value!==undefined&&typeof value!=='boolean')||(active!==undefined&&typeof active!=='boolean'))reject(400,'INVALID_CHAT_SETTING','사용 여부를 확인해 주세요.');
  await creator(this.db,req.user.sub);
  return this.db.$transaction(async tx=>{
   await tx.$queryRaw`SELECT user_id FROM creators WHERE user_id=${req.user.sub} FOR UPDATE`;
   const previous=await chatSettings(tx,req.user.sub),enabled=value===undefined?previous.enabled:value as boolean;
   if(!enabled&&active===true)reject(400,'INVALID_CHAT_SETTING','익명 채팅을 사용한 뒤 활성화해 주세요.');
   const next={enabled,active:enabled?(active===undefined?previous.active:active as boolean):false};
   const key=chatSettingKey(req.user.sub),data={value:next,updated_by:req.user.sub};
   await tx.platformSetting.upsert({where:{key},create:{key,...data},update:data});
   return next;
  });
 }
 @Delete(':id') async remove(@Req() req:any,@Param('id') id:string){
  const result=await this.db.creatorChatMessage.updateMany({where:{id,creator_id:req.user.sub,is_deleted:false},data:{is_deleted:true}});
  if(!result.count)reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없어요.');return{ok:true};
 }
 // 2026-12-09: the room owner blocks the anonymous writer of a message (their per-room alias) from sending again.
 @Get('blocks') @Header('Cache-Control','private, no-store')
 async blocks(@Req() req:any){return{items:(await this.db.creatorChatAlias.findMany({where:{creator_id:req.user.sub,blocked_at:{not:null}},orderBy:{blocked_at:'desc'},take:200})).map(a=>({id:a.id,nickname:a.nickname,blockedAt:a.blocked_at}))};}
 @Post(':id/block') async block(@Req() req:any,@Param('id') id:string){
  const m=await this.db.creatorChatMessage.findFirst({where:{id,creator_id:req.user.sub,is_creator:false},select:{nickname:true}});
  if(!m)reject(404,'CHAT_NOT_FOUND','메시지를 찾을 수 없어요.');
  await this.db.creatorChatAlias.updateMany({where:{creator_id:req.user.sub,nickname:m!.nickname,blocked_at:null},data:{blocked_at:new Date()}});
  return{nickname:m!.nickname,blocked:true};
 }
 @Delete('blocks/:aliasId') async unblock(@Req() req:any,@Param('aliasId') aliasId:string){
  const result=await this.db.creatorChatAlias.updateMany({where:{id:aliasId,creator_id:req.user.sub,blocked_at:{not:null}},data:{blocked_at:null}});
  if(!result.count)reject(404,'CHAT_BLOCK_NOT_FOUND','차단 목록에서 찾을 수 없어요.');return{ok:true};
 }
}
