import {recordPostView} from './post-views';
import {LocalMemberService} from '../auth/local/local-member.service';
import {CategoriesService} from './categories.service';
import {Res} from '@nestjs/common';
import {Body,Controller,Delete,Get,Header,Param,Post,Put,Query,Req,UseGuards} from '@nestjs/common';
import {EmailChangeService} from './email-change.service';
import {PlatformService} from './service';
import {ConfigService} from '@nestjs/config';
import {bridgeAttempts} from './bridge-attempts';
import {reject} from './http-error';
import {ensureGuestLiker,guestLiker} from './guest-like';
import {updateProfilePhotos} from './profile-photos';
import {myReferral,referralHistory} from './referrals';
import {PlatformAuthGuard,PlatformOptionalAuthGuard} from './platform-auth.guard';
import {lowSuccessCostumes} from './ai-costume-low-success';
import {eventVisibility} from './event-visibility';
@Controller()
export class PlatformController {
 constructor(private service:PlatformService,private emailChange:EmailChangeService,private categories:CategoriesService,private local:LocalMemberService,private config:ConfigService=new ConfigService()){}
 @Get('arcade/bridge-catch/attempts') @Header('Cache-Control','private, no-store') @UseGuards(PlatformOptionalAuthGuard)
 bridgeStatus(@Req() req:any,@Res({passthrough:true}) res:any){return bridgeAttempts(this.service.db,req.user?.sub??ensureGuestLiker(req,res,this.config));}
 @Post('arcade/bridge-catch/attempts') @UseGuards(PlatformOptionalAuthGuard)
 bridgeStart(@Req() req:any,@Body() body:any){
  const actor=req.user?.sub??guestLiker(req);
  if(!actor)reject(409,'BRIDGE_SESSION_REQUIRED','게임을 다시 열어 주세요.');
  return bridgeAttempts(this.service.db,actor,body?.requestId??'');
 }
 @Get('categories/:id/icon/:version') categoryIcon(@Param('id') id:string,@Param('version') version:string,@Res() res:any){return this.categories.image(id,version,res);}
 @Get('health') async health(){await this.service.db.$queryRaw`SELECT 1`;return{status:'ready',version:'v1'};}
 @Get('events/visibility') @Header('Cache-Control','no-store') async visibleEvents(){return {ids:(await eventVisibility(this.service.db)).filter(e=>e.visible).map(e=>e.id)};}
 @Get('me/badges/paid-member') @Header('Cache-Control','private, no-store') @UseGuards(PlatformAuthGuard) paidBadge(@Req() r:any){return this.service.paidBadge(r.user.sub);}
 @Put('me/badges/paid-member') @UseGuards(PlatformAuthGuard) paidVisibility(@Req() r:any,@Body() b:any){return this.service.paidVisibility(r.user.sub,b);}
 @Get('events/founding-badge') @Header('Cache-Control','private, no-store') @UseGuards(PlatformAuthGuard) foundingBadge(@Req() r:any){return this.service.foundingBadge(r.user.sub);}
 @Post('events/founding-badge/claim') @UseGuards(PlatformAuthGuard) claimBadge(@Req() r:any,@Body() b:any){return this.service.claimBadge(r.user.sub,b);}
 @Put('me/founding-badge') @UseGuards(PlatformAuthGuard) badgeVisibility(@Req() r:any,@Body() b:any){return this.service.badgeVisibility(r.user.sub,b);}
 @Get('session') @UseGuards(PlatformAuthGuard) session(){return{active:true};}
 @Get('bootstrap') @UseGuards(PlatformOptionalAuthGuard) bootstrap(@Req() r:any,@Query('collection') collection:string){return this.service.bootstrap(r.user?.sub,collection,r.user?.sub?undefined:guestLiker(r));}
 @Get('creators') @UseGuards(PlatformOptionalAuthGuard) creators(@Query('query') query:string,@Query('category') category:string,@Query('cursor') cursor:string,@Req() r:any){return this.service.directory(r.user?.sub,query,category,cursor);}
 @Get('posts') @UseGuards(PlatformOptionalAuthGuard) posts(@Query('creatorId') creator:string,@Query('cursor') cursor:string,@Query('category') category:string,@Req() r:any){return this.service.postPage(r.user?.sub,creator,cursor,category);}
 @Post('posts/:id/views') @UseGuards(PlatformOptionalAuthGuard) view(@Param('id') id:string,@Body() b:any,@Req() r:any){return recordPostView(this.service,id,b,r);}
 @Get('posts/search') @UseGuards(PlatformOptionalAuthGuard) postSearch(@Query('query') query:string,@Query('cursor') cursor:string,@Req() r:any){return this.service.postSearch(r.user?.sub,query,cursor);}
 @Get('posts/:id') @UseGuards(PlatformOptionalAuthGuard) post(@Param('id') id:string,@Req() r:any){return this.service.postDetail(id,r.user?.sub);}
 @Get('profiles/:id') @UseGuards(PlatformOptionalAuthGuard) profileData(@Param('id') id:string,@Req() r:any){return this.service.publicProfile(id,r.user?.sub);}
 @Get('profiles/:id/connections') @UseGuards(PlatformOptionalAuthGuard) profileConnections(@Param('id') id:string,@Query('kind') kind:string,@Query('offset') offset='0',@Req() r:any){return this.service.profileConnections(id,kind,offset,r.user?.sub);}
 @Get('profiles/:id/following') @UseGuards(PlatformOptionalAuthGuard) profileFollowing(@Param('id') id:string,@Req() r:any){return this.service.profileFollowing(id,r.user?.sub);}
 // 2026-11-23: costumes tagged "성공률 낮음" by the daily worker count (counts only, no session needed, same for everyone).
 @Get('ai-photo/low-success-costumes') @Header('Cache-Control','public, max-age=600') lowSuccess(){return lowSuccessCostumes(this.service.db);}
 @Get('common') @UseGuards(PlatformOptionalAuthGuard) common(@Req() r:any){return this.service.common(r.user?.sub);}
 @Get('posts/:id/comments-page') @UseGuards(PlatformOptionalAuthGuard) commentPage(@Param('id') id:string,@Query('offset') offset:string,@Req() r:any){return this.service.commentPage(id,r.user?.sub,offset);}
 @Get('posts/:id/comments') @UseGuards(PlatformOptionalAuthGuard) comments(@Param('id') id:string,@Query('parentId') parent:string,@Req() r:any){return this.service.comments(id,r.user?.sub,parent);}
 @Get('posts/:id/mention-candidates') @UseGuards(PlatformAuthGuard) mentionCandidates(@Param('id') id:string,@Req() r:any){return this.service.mentionCandidates(r.user.sub,id);}
 @Post('posts/:id/comments') @UseGuards(PlatformAuthGuard) comment(@Param('id') id:string,@Body() b:any,@Req() r:any){return this.service.addComment(r.user.sub,id,b);}
 @Put('posts/:id/comments/:commentId') @UseGuards(PlatformAuthGuard) editComment(@Param('id') id:string,@Param('commentId') commentId:string,@Body() b:any,@Req() r:any){return this.service.editComment(r.user.sub,id,commentId,b);}
 @Delete('posts/:id/comments/:commentId') @UseGuards(PlatformAuthGuard) deleteComment(@Param('id') id:string,@Param('commentId') commentId:string,@Req() r:any){return this.service.deleteComment(r.user.sub,id,commentId);}
 @Put('posts/:id/comments/:commentId/like') @UseGuards(PlatformAuthGuard) likeComment(@Param('id') id:string,@Param('commentId') commentId:string,@Body('enabled') enabled:unknown,@Req() r:any){return this.service.likeComment(r.user.sub,id,commentId,enabled);}
 @Put('posts/:id/like') @UseGuards(PlatformOptionalAuthGuard) like(@Param('id') id:string,@Body('enabled') enabled:boolean,@Req() r:any,@Res({passthrough:true}) res:any){return r.user?.sub?this.service.reaction(r.user.sub,id,'like',enabled===true):this.service.guestLike(r,res,id,enabled===true,this.local);}
 @Put('posts/:id/save') @UseGuards(PlatformAuthGuard) save(@Param('id') id:string,@Body('enabled') enabled:boolean,@Req() r:any){return this.service.reaction(r.user.sub,id,'save',enabled===true);}
 @Put('members/:id/follow') @UseGuards(PlatformAuthGuard) follow(@Param('id') id:string,@Body('enabled') enabled:boolean,@Req() r:any){return this.service.follow(r.user.sub,id,enabled===true);}
 @Put('members/:id/block') @UseGuards(PlatformAuthGuard) block(@Param('id') id:string,@Body('enabled') enabled:boolean,@Req() r:any){return this.service.block(r.user.sub,id,enabled===true);}
 @Post('members/:id/messages') @UseGuards(PlatformAuthGuard) message(@Param('id') id:string,@Body('body') body:string,@Req() r:any){return this.service.sendMessage(r.user.sub,id,body);}
 @Put('members/:id/messages/read') @UseGuards(PlatformAuthGuard) readMessages(@Param('id') id:string,@Body('ids') ids:unknown,@Req() r:any){return this.service.readMessages(r.user.sub,id,ids);}
 @Post('reports') @UseGuards(PlatformAuthGuard) report(@Body() b:any,@Req() r:any){return this.service.report(r.user.sub,b.id,b.kind==='POSTING'||b.kind==='COMMENT'?b.kind:'USER',b.reason??'OTHER');}
 @Put('notifications/read') @UseGuards(PlatformAuthGuard) async read(@Body('ids') ids:string[],@Req() r:any){await this.service.db.memberNotification.updateMany({where:{member_id:r.user.sub,id:{in:Array.isArray(ids)?ids.slice(0,100):[]}},data:{read_at:new Date()}});return{message:'읽음 처리했습니다.'};}
 @Get('me/handle-availability') @Header('Cache-Control','private, no-store') @UseGuards(PlatformAuthGuard) handleAvailability(@Query('handle') handle:string,@Req() r:any){return this.service.handleAvailability(r.user.sub,handle);}
 @Put('me/profile') @UseGuards(PlatformAuthGuard) profile(@Body() b:any,@Req() r:any){return this.service.profile(r.user.sub,b);}
 @Get('me/referral') @Header('Cache-Control','private, no-store') @UseGuards(PlatformAuthGuard) referral(@Req() r:any){return myReferral(this.service.db,r.user.sub);}
 @Get('me/referral/history') @Header('Cache-Control','private, no-store') @UseGuards(PlatformAuthGuard) referralHistoryList(@Req() r:any,@Query('status') status?:string,@Query('page') page?:string){return referralHistory(this.service.db,r.user.sub,status,page);}
 @Put('me/profile/photos') @UseGuards(PlatformAuthGuard) profilePhotos(@Body() b:any,@Req() r:any){return updateProfilePhotos(this.service.db,r.user.sub,b);}
 @Post('me/email/request') @UseGuards(PlatformAuthGuard) emailRequest(@Body() b:any,@Req() r:any){return this.emailChange.request(r.user.sub,b?.email,b?.currentPassword);}
 @Post('me/email/confirm') @UseGuards(PlatformAuthGuard) emailConfirm(@Body() b:any,@Req() r:any){return this.emailChange.confirm(r.user.sub,b.email,b.code);}
 // Password changes: 5 tries per member per 10 minutes, so a stolen session cannot guess the current password (2026-11-16).
 @Put('me/settings') @UseGuards(PlatformAuthGuard) async settings(@Body() b:any,@Req() r:any){if(b?.section==='password')await this.local.limit('password-change:'+r.user.sub,5,600);return this.service.settings(r.user.sub,b,r.cookies?.access_token);}
 @Post('me/inquiries') @UseGuards(PlatformAuthGuard) inquiry(@Body() b:any,@Req() r:any){return this.service.inquiry(r.user.sub,b);}
 @Post('me/withdraw') @UseGuards(PlatformAuthGuard) withdraw(@Req() r:any){return this.service.withdrawAccount(r.user.sub);}
}
