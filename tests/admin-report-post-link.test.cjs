require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PlatformAdminController}=require('../dist/src/platform/admin.controller');
// 2026-12-10: post and comment reports show the reported post's title, author and posted date.
test('pending post/comment reports carry the post title, author nickname and posted date',async()=>{
 const at=new Date('2026-12-01T00:00:00Z');
 const rows=[{id:'r1',target_type:'POSTING',target_id:'p1'},{id:'r2',target_type:'COMMENT',target_id:'c1'},{id:'r3',target_type:'POSTING',target_id:'gone'},{id:'r4',target_type:'USER',target_id:'m9'}];
 const db={userReport:{findMany:async()=>rows,count:async()=>rows.length},
  comment:{findMany:async()=>[{id:'c1',content:'댓글',posting_id:'p2',author_id:'m3',hidden:false,is_deleted:false}]},
  creatorChatMessage:{findMany:async()=>[]},
  posting:{findMany:async({where})=>[{id:'p1',title:'첫 글',user_sub:'m1',created_at:at,is_deleted:false},{id:'p2',title:'둘째 글',user_sub:'m2',created_at:at,is_deleted:true}].filter(p=>where.id.in.includes(p.id))},
  member:{findMany:async({where})=>[{id:'m1',nickname:'작성자1'}].filter(m=>where.id.in.includes(m.id))}};
 const out=await PlatformAdminController.prototype.reports.call({service:{db}},'1');
 assert.equal(out.total,4);
 const [a,b,c,d]=out.items;
 assert.deepEqual(a.post,{id:'p1',title:'첫 글',user_sub:'m1',created_at:at,is_deleted:false,author:'작성자1'});
 assert.equal(b.post.id,'p2');assert.equal(b.post.author,null);assert.equal(b.post.is_deleted,true);assert.equal(b.comment.id,'c1');
 assert.equal(c.post,null,'a missing post is reported as null');
 assert.equal('post' in d,false,'member reports are unchanged');
});
