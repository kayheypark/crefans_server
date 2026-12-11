// 2026-12-08 user request (익명 질문함): anyone asks a creator anonymously; only the creator sees unanswered questions; answered ones are public.
// No asker id or IP is stored; IP-hash rate limit. Needs the platform server on PLATFORM_TEST_ORIGIN.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
require('dotenv').config({path:'.local/platform.env'});
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/,'Only isolated development DB allowed');
const {randomUUID}=require('node:crypto');
const {hashPassword,digest}=require('../dist/src/auth/local/credentials');
const {guestIpHashFromEnv}=require('../dist/src/platform/guest-policy');
const {QUESTION_LIMITS}=require('../dist/src/platform/creator-questions');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),creator=randomUUID(),fan=randomUUID(),other=randomUUID(),ids=[creator,fan,other],cookies={};
const origin=process.env.PLATFORM_TEST_ORIGIN||'http://127.0.0.1:3001';
const request=(path,user,options={})=>fetch(`${origin}/api/v1${path}`,{...options,headers:{Origin:'http://127.0.0.1:3010','Content-Type':'application/json',...(user?{Cookie:cookies[user]}:{}),...options.headers}});
const call=async(path,user,options)=>{const r=await request(path,user,options);return{status:r.status,...await r.json()};};
const ask=(body,user)=>call(`/creators/${creator}/questions`,user,{method:'POST',body:JSON.stringify({body})});
// Same-IP runs within one window would otherwise carry the count over.
const resetLimits=()=>{const ten=Math.floor(Date.now()/600000);const keys=[];for(const ip of ['127.0.0.1','::ffff:127.0.0.1','::1']){const h=guestIpHashFromEnv(ip);keys.push(digest(`question-ip:${h}:${ten}`),digest(`question-ip-day:${h}:${Math.floor(Date.now()/86400000)}`));}keys.push(digest(`question-creator-day:${creator}:${Math.floor(Date.now()/86400000)}`));return db.authRateBucket.deleteMany({where:{id:{in:keys}}});};
before(async()=>{
 const hash=await hashPassword('Question-test-123!');
 for(const id of ids){await db.member.create({data:{id,email:`${id}@example.invalid`,name:'질문함',nickname:'질문함',preferred_username:`q-${id}`,password_hash:hash,email_verified:true,status:'CONFIRMED'}});const login=await request('/auth/login',undefined,{method:'POST',body:JSON.stringify({email:`${id}@example.invalid`,password:'Question-test-123!'})});assert.equal(login.status,201);cookies[id]=login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
 await db.creator.create({data:{user_id:creator,display_name:'질문함'}});
 await resetLimits();
});
after(async()=>{await resetLimits();await db.creatorQuestion.deleteMany({where:{creator_id:{in:ids}}});await db.creator.deleteMany({where:{user_id:{in:ids}}});await db.member.deleteMany({where:{id:{in:ids}}});await db.$disconnect();});

test('signed out and signed in can ask; nothing about the asker is stored; unanswered stays private',async()=>{
 assert.equal((await ask('비회원 질문입니다')).status,201);
 assert.equal((await ask('회원 질문입니다',fan)).status,201);
 const rows=await db.creatorQuestion.findMany({where:{creator_id:creator},orderBy:{created_at:'asc'}});
 assert.deepEqual(rows.map(r=>r.body),['비회원 질문입니다','회원 질문입니다']);
 for(const r of rows)assert.deepEqual(Object.keys(r).sort(),['answer','answered_at','body','created_at','creator_id','id','is_deleted']);
 assert.deepEqual((await call(`/creators/${creator}/questions`)).data.items,[]);
 const inbox=await call('/studio/questions',creator);assert.equal(inbox.data.pending,2);assert.equal(inbox.data.items.length,2);
 assert.equal((await call('/studio/questions',other)).data.items.length,0,'another member sees none');
 assert.equal((await call('/studio/questions')).status,401);
});
test('invalid input, self question and non-creator target are refused',async()=>{
 assert.equal((await ask('')).status,400);assert.equal((await ask('가'.repeat(301))).status,400);
 assert.equal((await ask('내가 나에게',creator)).status,400);
 assert.equal((await call(`/creators/${other}/questions`,undefined,{method:'POST',body:JSON.stringify({body:'크리에이터 아님'})})).status,404);
});
test('answer publishes; another member cannot answer or delete; delete hides it',async()=>{
 const [q1,q2]=(await call('/studio/questions',creator)).data.items;
 assert.equal((await call(`/studio/questions/${q1.id}/answer`,other,{method:'POST',body:JSON.stringify({answer:'남의 답'})})).status,404);
 assert.equal((await call(`/studio/questions/${q1.id}`,other,{method:'DELETE'})).status,404);
 assert.equal((await call(`/studio/questions/${q1.id}/answer`,creator,{method:'POST',body:JSON.stringify({answer:''})})).status,400);
 const a=await call(`/studio/questions/${q1.id}/answer`,creator,{method:'POST',body:JSON.stringify({answer:'답변입니다'})});assert.equal(a.status,201);
 const pub=(await call(`/creators/${creator}/questions`)).data.items;assert.equal(pub.length,1);assert.equal(pub[0].body,q1.body);assert.equal(pub[0].answer,'답변입니다');
 assert.equal((await call('/studio/questions',creator)).data.pending,1);
 assert.equal((await call(`/studio/questions/${q1.id}`,creator,{method:'DELETE'})).status,200);
 assert.deepEqual((await call(`/creators/${creator}/questions`)).data.items,[]);
 assert.equal((await call(`/studio/questions/${q2.id}`,creator,{method:'DELETE'})).status,200);
 assert.equal((await call('/studio/questions',creator)).data.pending,0);
});
test('the same IP is limited to the 10-minute quota',async()=>{
 await resetLimits();
 for(let i=0;i<QUESTION_LIMITS.ipTenMinutes;i++)assert.equal((await ask('제한 확인 '+i)).status,201);
 assert.equal((await ask('제한 초과')).status,429);
});
