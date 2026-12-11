require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-22 user report: a member's older posts showed today as 최근 수정 (updated_at) although nobody edited them.
// Views, likes, comment counts, operator hide/review and notice flags must keep updated_at; only the author's edit moves it.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {ConfigService}=require('@nestjs/config');
const {PlatformService}=require('../dist/src/platform/service'),{recordPostView}=require('../dist/src/platform/post-views'),{moderatePost,reviewPost}=require('../dist/src/platform/moderation');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),service=new PlatformService(db,undefined,new ConfigService({APP_ENV:'live'})),owner=randomUUID(),fan=randomUUID(),admin=randomUUID(),id=randomUUID();
const old=new Date('2026-11-01T03:00:00.000Z');
const req=member=>({headers:{origin:'http://127.0.0.1:3010','user-agent':'Mozilla/5.0'},user:member?{sub:member}:null});
const updatedAt=async()=>(await db.posting.findUnique({where:{id}})).updated_at.toISOString();
before(async()=>{
 for(const uid of [owner,fan])await db.member.create({data:{id:uid,email:uid+'@updated-at.invalid',name:'Updated QA',nickname:'Updated QA',preferred_username:'ua-'+uid,email_verified:true,status:'CONFIRMED'}});
 await db.creator.create({data:{user_id:owner,display_name:'Updated QA',is_active:true}});
 await db.posting.create({data:{id,user_sub:owner,title:'Updated QA',content:'body',status:'PUBLISHED',is_public:true,published_at:old,created_at:old,updated_at:old}});
});
after(async()=>{await db.comment.deleteMany({where:{posting_id:id}});await db.postingLike.deleteMany({where:{posting_id:id}});await db.postViewWindow.deleteMany({where:{posting_id:id}});await db.postMetric.deleteMany({where:{posting_id:id}});
 await db.moderationAction?.deleteMany?.({where:{target_id:id}}).catch(()=>{});await db.posting.deleteMany({where:{id}});await db.creator.deleteMany({where:{user_id:owner}});await db.member.deleteMany({where:{id:{in:[owner,fan]}}});await db.$disconnect();});

test('views, likes, comments, operator hide/review and notice flags keep 최근 수정',async()=>{
 assert.equal(await updatedAt(),old.toISOString());
 assert.equal((await recordPostView(service,id,{kind:'feed',source:'internal',visitor:randomUUID()},req())).views,1);
 assert.equal(await updatedAt(),old.toISOString(),'a counted view');
 await service.reaction(fan,id,'like',true);assert.equal((await db.posting.findUnique({where:{id}})).like_count,1);
 assert.equal(await updatedAt(),old.toISOString(),'a like');
 await service.addComment(fan,id,{body:'좋아요'});const c=await db.comment.findFirst({where:{posting_id:id}});assert.equal((await db.posting.findUnique({where:{id}})).comment_count,1);
 assert.equal(await updatedAt(),old.toISOString(),'a comment');
 await service.deleteComment(fan,id,c.id);assert.equal((await db.posting.findUnique({where:{id}})).comment_count,0);
 assert.equal(await updatedAt(),old.toISOString(),'a deleted comment');
 const operator={id:admin,role:'OWNER'};
 await reviewPost(db,operator,id);await moderatePost(db,operator,id,{hidden:true,reason:'검증',publicReason:'검증'});await moderatePost(db,operator,id,{hidden:false,reason:'검증',publicReason:'검증'});
 const p=await db.posting.findUnique({where:{id}});assert.equal(p.hidden_at,null);assert.ok(p.reviewed_at);
 assert.equal(p.updated_at.toISOString(),old.toISOString(),'operator review and hide/unhide');
});

test('control: the author editing the post still moves 최근 수정',async()=>{
 await db.posting.update({where:{id},data:{title:'Updated QA 2'}});assert.notEqual(await updatedAt(),old.toISOString());
});
