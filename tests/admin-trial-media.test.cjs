// 2026-12-10: trial photo access must not scan the audit log per thumbnail (prod P2024 pool timeout).
const test=require('node:test'),assert=require('node:assert/strict');
const {aiTrialMedia}=require('../dist/src/platform/admin-ai-trials');
const TRIAL='guest:'+'a'.repeat(40),MEMBER='member-1',ID=n=>`00000000-0000-4000-8000-00000000000${n}`;
const CLAIM_AT=new Date('2026-12-01T00:00:00Z');
const admin={id:'admin-1',role:'SUPER_ADMIN',permissions:[]};
function fakeDb(media){
 const claimQueries=[];
 return{claimQueries,
  media:{findFirst:async({where})=>media.find(m=>m.id===where.id&&!m.is_deleted)||null},
  platformAuditLog:{
   findFirst:async({where})=>{claimQueries.push(where);return where.entity_id===MEMBER&&where.metadata?.equals===TRIAL?{occurred_at:CLAIM_AT}:null;},
   create:async({data})=>data},
 };
}
const rows=[
 {id:ID(1),user_sub:TRIAL,created_at:new Date('2026-12-05'),is_deleted:false},
 {id:ID(2),user_sub:MEMBER,created_at:new Date('2026-11-30'),is_deleted:false},
 {id:ID(3),user_sub:MEMBER,created_at:new Date('2026-12-02'),is_deleted:false},
 {id:ID(4),user_sub:'member-2',created_at:new Date('2026-11-30'),is_deleted:false},
];
const notFound=e=>e?.response?.code==='MEDIA_NOT_FOUND'||e?.getResponse?.().code==='MEDIA_NOT_FOUND'||/MEDIA_NOT_FOUND/.test(JSON.stringify(e?.response??e?.message));
test('the trial’s own photo opens without any link lookup',async()=>{
 const db=fakeDb(rows);
 assert.equal((await aiTrialMedia(db,admin,TRIAL,ID(1))).id,ID(1));
 assert.equal(db.claimQueries.length,0);
});
test('a linked member’s photo opens only if made before the link, looked up by the indexed member id',async()=>{
 const db=fakeDb(rows);
 assert.equal((await aiTrialMedia(db,admin,TRIAL,ID(2))).id,ID(2));
 assert.equal(db.claimQueries[0].entity_id,MEMBER);
 await assert.rejects(aiTrialMedia(db,admin,TRIAL,ID(3)),notFound,'after the link');
 await assert.rejects(aiTrialMedia(db,admin,TRIAL,ID(4)),notFound,'another member');
 await assert.rejects(aiTrialMedia(db,admin,TRIAL,ID(9)),notFound,'missing');
});
