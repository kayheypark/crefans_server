// 2026-12-08 user request (익명 질문함): anyone, signed in or not, asks a creator anonymously; the creator answers in the studio.
// Industry pattern (NGL/Peing-style): questions are private to the creator until answered; only answered ones are shown on the profile.
// No asker member id or IP is stored. Abuse is limited with hashed rate-limit keys only (auth_rate_buckets).
import {Body,Controller,Delete,Get,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {PrismaService} from '../prisma/prisma.service';
import {LocalMemberService} from '../auth/local/local-member.service';
import {PlatformAuthGuard,PlatformOptionalAuthGuard} from './platform-auth.guard';
import {requestContext} from './request-context';
import {guestIpHash} from './guest-policy';
import {reject,text} from './http';

export const QUESTION_MAX=300,ANSWER_MAX=1000,QUESTION_PAGE=20;
export const QUESTION_LIMITS={ipTenMinutes:5,ipDay:30,creatorDay:300};

const publicItem=(q:any)=>({id:q.id,body:q.body,answer:q.answer,answeredAt:q.answered_at,createdAt:q.created_at});
const cursorOf=(rows:any[])=>rows.length>QUESTION_PAGE?rows[QUESTION_PAGE-1].id:null;

async function questionCreator(db:PrismaService,id:string){
 const member=typeof id==='string'&&id.length<=191?await db.member.findFirst({where:{id,enabled:true},select:{id:true}}):null;
 const creator=member?await db.creator.findUnique({where:{user_id:member.id},select:{id:true}}):null;
 if(!creator)reject(404,'CREATOR_NOT_FOUND','크리에이터를 찾을 수 없습니다.');
 return member!.id;
}

@Controller('creators/:creatorId/questions')
export class CreatorQuestionsController {
 constructor(private db:PrismaService,private limiter:LocalMemberService,private config:ConfigService){}
 @Post() @UseGuards(PlatformOptionalAuthGuard)
 async ask(@Param('creatorId') creatorId:string,@Body('body') raw:unknown,@Req() r:any){
  const body=text(raw,QUESTION_MAX),creator=await questionCreator(this.db,creatorId);
  if(r.user?.sub===creator)reject(400,'SELF_QUESTION','내 질문함에는 질문할 수 없습니다.');
  const ip=guestIpHash(this.config,requestContext.getStore()?.ip);
  await this.limiter.limit('question-ip:'+ip,QUESTION_LIMITS.ipTenMinutes,600);
  await this.limiter.limit('question-ip-day:'+ip,QUESTION_LIMITS.ipDay,86400);
  await this.limiter.limit('question-creator-day:'+creator,QUESTION_LIMITS.creatorDay,86400);
  await this.db.creatorQuestion.create({data:{creator_id:creator,body}});
  return {ok:true};
 }
 @Get() async answered(@Param('creatorId') creatorId:string,@Query('cursor') cursor?:string){
  const creator=await questionCreator(this.db,creatorId);
  const rows=await this.db.creatorQuestion.findMany({where:{creator_id:creator,is_deleted:false,answered_at:{not:null}},orderBy:[{answered_at:'desc'},{id:'desc'}],take:QUESTION_PAGE+1,...(cursor?{cursor:{id:String(cursor)},skip:1}:{})});
  return {items:rows.slice(0,QUESTION_PAGE).map(publicItem),nextCursor:cursorOf(rows)};
 }
}

@Controller('studio/questions') @UseGuards(PlatformAuthGuard)
export class StudioQuestionsController {
 constructor(private db:PrismaService){}
 @Get() async inbox(@Req() r:any,@Query('status') status?:string,@Query('cursor') cursor?:string){
  const answered=status==='answered';
  const rows=await this.db.creatorQuestion.findMany({where:{creator_id:r.user.sub,is_deleted:false,answered_at:answered?{not:null}:null},orderBy:answered?[{answered_at:'desc'},{id:'desc'}]:[{created_at:'desc'},{id:'desc'}],take:QUESTION_PAGE+1,...(cursor?{cursor:{id:String(cursor)},skip:1}:{})});
  const pending=await this.db.creatorQuestion.count({where:{creator_id:r.user.sub,is_deleted:false,answered_at:null}});
  return {items:rows.slice(0,QUESTION_PAGE).map(publicItem),nextCursor:cursorOf(rows),pending};
 }
 private async own(sub:string,id:string){
  const q=await this.db.creatorQuestion.findFirst({where:{id:String(id),creator_id:sub,is_deleted:false}});
  if(!q)reject(404,'QUESTION_NOT_FOUND','질문을 찾을 수 없습니다.');
  return q!;
 }
 @Post(':id/answer') async answer(@Param('id') id:string,@Body('answer') raw:unknown,@Req() r:any){
  const answer=text(raw,ANSWER_MAX),q=await this.own(r.user.sub,id);
  const saved=await this.db.creatorQuestion.update({where:{id:q.id},data:{answer,answered_at:q.answered_at??new Date()}});
  return publicItem(saved);
 }
 @Delete(':id') async remove(@Param('id') id:string,@Req() r:any){
  const q=await this.own(r.user.sub,id);
  await this.db.creatorQuestion.update({where:{id:q.id},data:{is_deleted:true}});
  return {ok:true};
 }
}
