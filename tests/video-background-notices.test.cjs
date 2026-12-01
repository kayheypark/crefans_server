const test=require('node:test');
const assert=require('node:assert/strict');
const {AiPhotoService}=require('../dist/src/platform/ai-photo');
const {settleVideo}=require('../dist/src/platform/video-billing');

const id='video-'+'a'.repeat(64),owner='owner';
const clip='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',url='/api/v1/media/'+clip+'/file';
function fixture(status){
 const job={id,owner,status:'pending',provider_job:'provider-id',next_check:new Date(),created_at:new Date()};
 const notice={id,member_id:owner,path:'/video-result/'+id+'?seconds=5&size=720&preset=wave',type:'video_pending'};
 let writes=0;
 const db={
  $transaction:fn=>fn(db),$queryRaw:async()=>[],
  aiVideoJob:{findMany:async()=>[job],findFirst:async({where})=>where.owner===owner?job:null,
   updateMany:async({where,data})=>{if(where.status?.in&&!where.status.in.includes(job.status))return {count:0};Object.assign(job,data);return {count:1};}},
  aiShopUse:{findMany:async()=>[]},
  memberNotification:{findFirst:async()=>notice,update:async({data})=>{writes++;Object.assign(notice,data);}}
 };
 const service=Object.assign(Object.create(AiPhotoService.prototype),{service:{db},requireVideoGrant:async()=>{},videoStatus:async()=>({status,url:status==='done'?url:null})});
 return {service,db,notice,writes:()=>writes};
}
for(const outcome of ['done','failed'])test('server reconciliation after client leaves: '+outcome,async()=>{
 const {db,service,notice,writes}=fixture(outcome);
 await service.reconcileVideos();
 assert.equal(notice.type,outcome==='done'?'video_ready':'video_failed');assert.equal(notice.read_at,null);
 const result=await service.readVideo(owner,id);
 assert.equal(result.status,outcome);assert.equal(result.noticeHref,'/service'+notice.path);
 if(outcome==='done'){assert.equal(result.url,url);assert(notice.path.includes('&clip='+clip));}
 await assert.rejects(service.readVideo('another-member',id),e=>e.getResponse().code==='VIDEO_NOT_FOUND');
 await settleVideo(db,owner,id,outcome==='done'?url:null);assert.equal(writes(),1);
});
