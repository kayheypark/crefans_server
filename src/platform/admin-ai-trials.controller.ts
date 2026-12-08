import {Body,Controller,Delete,Get,Header,Param,Post,Query,Req,Res,UseGuards} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {join,resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {PlatformAdminGuard} from './admin.controller';
import {Permit} from './admin-permissions';
import {PlatformService} from './service';
import {PlatformMediaStorage,managedMediaKey} from './media-storage';
import {reject} from './http';
import {aiTrialDetail,aiTrialMedia,listAiTrials,setTrialFavorite} from './admin-ai-trials';
import {uploadAlbum} from './admin-upload-album';
import {signupAttribution} from './admin-signup-attribution';
import {listReviews} from './ai-photo-reviews';
import {addOfficialTrialComment,deleteOfficialTrialComment} from './official-trial-comments';
import {memberAiHistory,memberAiLibrary,memberAiLibraryVideo,memberAiMedia} from './admin-member-ai';
import {advisorLogDetail,listAdvisorLogs} from './admin-guide-advisor-logs';
import {adminStandardFaces,adminStandardFaceMedia} from './admin-standard-faces';
import {adminPhotoThumbnail} from './admin-photo-thumbnail';
import {resultShareMedia} from './result-share-analytics';
import {videoThumbnail} from './video-thumbnail';

// 2026-11-20 user request: console "AI 체험관리" (members.view). Photos are streamed only through this route, never as public URLs.
@Controller('admin') @UseGuards(PlatformAdminGuard)
export class AiTrialsAdminController {
 constructor(private service:PlatformService,private config:ConfigService,private storage:PlatformMediaStorage){}
// 2026-11-21 user request: AI photo reviews in the same console menu.
 @Get('signup-attribution') @Header('Cache-Control','private, no-store') @Permit(['members','view']) signupAttribution(){return signupAttribution(this.service.db);}
 @Get('uploads') @Header('Cache-Control','private, no-store') @Permit(['members','view']) uploads(@Query() query:any){return uploadAlbum(this.service.db,query);}
 @Get('ai-photo-reviews') @Header('Cache-Control','private, no-store') @Permit(['members','view']) reviews(@Query() query:any){return listReviews(this.service.db,query);}
 @Get('ai-trials') @Header('Cache-Control','private, no-store') @Permit(['members','view']) list(@Query() query:any,@Req() req:any){return listAiTrials(this.service.db,req.admin,query);}
 // 2026-11-22: per-operator star (members.view; personal, not a business change).
 @Post('ai-trials/:id/favorite') @Permit(['members','view']) favorite(@Param('id') id:string,@Body() body:any,@Req() req:any){return setTrialFavorite(this.service.db,req.admin,id,body?.favorite);}
 @Get('ai-trials/:id') @Header('Cache-Control','private, no-store') @Permit(['members','view']) detail(@Param('id') id:string,@Req() req:any){return aiTrialDetail(this.service.db,req.admin,id,this.config);}
 // 2026-11-24 user request: comment on the trial's post as the official crefans account (content.update; viewing the trial needs members.view).
 @Post('ai-trials/:id/posts/:postId/official-comments') @Permit(['content','update']) officialComment(@Param('id') id:string,@Param('postId') postId:string,@Body() body:any,@Req() req:any){return addOfficialTrialComment(this.service.db,this.config,req.admin,id,postId,body);}
 @Delete('ai-trials/:id/posts/:postId/official-comments/:commentId') @Permit(['content','update']) deleteOfficialComment(@Param('id') id:string,@Param('postId') postId:string,@Param('commentId') commentId:string,@Req() req:any){return deleteOfficialTrialComment(this.service.db,req.admin,id,postId,commentId);}
 // 2026-12-06: console 공유 분석 thumbnails (content.view), same cached thumbnail as 업로드 관리 (result-share-analytics.ts).
 @Get('result-shares/:code/thumbnail') @Permit(['content','view'])
 async resultShareThumbnail(@Param('code') code:string,@Res() res:any){return this.photo(await resultShareMedia(this.service.db,code),{query:{view:'thumbnail'}},res);}
 @Get('ai-trials/:id/media/:mediaId') @Permit(['members','view'])
 async media(@Param('id') id:string,@Param('mediaId') mediaId:string,@Req() req:any,@Res() res:any){
  return this.photo(await aiTrialMedia(this.service.db,req.admin,id,mediaId),req,res);
 }
 // 2026-11-24 user request: one member's AI photo history (uploads, results, generations), like the trial history (admin-member-ai.ts).
 @Get('members/:id/standard-faces') @Header('Cache-Control','private, no-store') @Permit(['members','view']) standardFaces(@Param('id') id:string,@Query() query:any,@Req() req:any){return adminStandardFaces(this.service.db,req.admin,id,query);}
 @Get('members/:id/standard-faces/:mediaId/file') @Permit(['members','view'])
 async standardFaceMedia(@Param('id') id:string,@Param('mediaId') mediaId:string,@Req() req:any,@Res() res:any){return this.stream(await adminStandardFaceMedia(this.service.db,req.admin,id,mediaId),res);}
 @Get('members/:id/ai-history') @Header('Cache-Control','private, no-store') @Permit(['members','view']) memberHistory(@Param('id') id:string,@Req() req:any){return memberAiHistory(this.service.db,req.admin,id,this.config);}
 // 2026-11-24 user request: the member's AI photo library, kept and soft-deleted photos (photos open through ai-history/media).
 @Get('members/:id/ai-library') @Header('Cache-Control','private, no-store') @Permit(['members','view']) memberLibrary(@Param('id') id:string,@Req() req:any){return memberAiLibrary(this.service.db,req.admin,id);}
 @Get('members/:id/ai-library/:photoId/source-video') @Permit(['members','view'])
 async memberLibraryVideo(@Param('id') id:string,@Param('photoId') photoId:string,@Req() req:any,@Res() res:any){
  return this.stream(await memberAiLibraryVideo(this.service.db,req.admin,id,photoId),res,req);
 }
 @Get('members/:id/ai-library/:photoId/source-video/thumbnail') @Permit(['members','view'])
 async memberLibraryThumbnail(@Param('id') id:string,@Param('photoId') photoId:string,@Req() req:any,@Res() res:any){
  const media=await memberAiLibraryVideo(this.service.db,req.admin,id,photoId);
  const jpeg=await videoThumbnail(media,this.storage,resolve(this.config.get('MEDIA_ROOT')||'.local/media'));
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}).type('image/jpeg').send(jpeg);
 }
 @Get('members/:id/ai-history/media/:mediaId') @Permit(['members','view'])
 async memberMedia(@Param('id') id:string,@Param('mediaId') mediaId:string,@Req() req:any,@Res() res:any){return this.photo(await memberAiMedia(this.service.db,req.admin,id,mediaId),req,res);}
 // 2026-11-24 user request: AI guide questions and answers (admin-guide-advisor-logs.ts; members.view + logs.view checked inside).
 @Get('guide-advisor-logs') @Header('Cache-Control','private, no-store') @Permit(['members','view']) advisorLogs(@Query() query:any,@Req() req:any){return listAdvisorLogs(this.service.db,req.admin,query);}
 @Get('guide-advisor-logs/:id') @Header('Cache-Control','private, no-store') @Permit(['members','view']) advisorLog(@Param('id') id:string,@Req() req:any){return advisorLogDetail(this.service.db,req.admin,id);}
 private async photo(media:any,req:any,res:any){
  if(req.query?.view!=='thumbnail')return this.stream(media,res);
  // 2026-12-06 user decision: the operator's browser may keep a thumbnail for a day (private, never shared caches).
  res.set({'Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
  const image=await adminPhotoThumbnail(media,this.storage,resolve(this.config.get('MEDIA_ROOT')||'.local/media'));
  return res.type('image/webp').send(image);
 }
 private async stream(m:any,res:any,req?:any){
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type',m.mime_type);res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if(managedMediaKey(m.s3_upload_key)){
   const range=req?.headers?.range,unsatisfied=()=>{res.setHeader('Content-Range','bytes */'+m.file_size);return res.status(416).end();};
   if(range&&(typeof range!=='string'||!/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range)))return unsatisfied();
   const abort=new AbortController(),closed=()=>abort.abort();
   res.once('close',closed);
   try{
    const head=req?.method==='HEAD',object=await this.storage.read(m.s3_upload_key,{head,range,signal:abort.signal});
    res.setHeader('Accept-Ranges','bytes');
    if(object.ContentLength!==undefined)res.setHeader('Content-Length',object.ContentLength);
    if('ContentRange' in object&&object.ContentRange){res.status(206);res.setHeader('Content-Range',object.ContentRange);}
    if(head)return res.end();
    await pipeline(object.Body as Readable,res);
   }catch(error:any){
    if(abort.signal.aborted)return;
    if(res.headersSent){res.destroy();return;}
    if(error.$metadata?.httpStatusCode===416)return unsatisfied();
    reject(503,'STORAGE_UNAVAILABLE','미디어를 불러오지 못했습니다.');
   }finally{res.off('close',closed);}
   return;
  }
  if(m.s3_upload_key.startsWith('local/'))return res.sendFile(join(resolve(this.config.get('MEDIA_ROOT')||'.local/media'),m.file_name));
  reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
 }
}
