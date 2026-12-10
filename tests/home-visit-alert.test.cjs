// 2026-12-10 user request (홈 방문 알림): a non-member tab whose first page is the home feed sends home_view; it is counted and
// alerted as its own '홈 방문' type (same fields and daily cap as the landing alert, separate count). Members are counted only.
const {test}=require('node:test'),assert=require('node:assert/strict');
const funnel=require('../dist/src/platform/funnel-stats');
const IPHONE='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const fakeOps=()=>{const calls=[];return{calls,record:async(...a)=>{calls.push(a);}}};
function fakeDb(sent,where={}){return{$executeRaw:async()=>1,platformSetting:{findUnique:async()=>null},platformOperationalEvent:{count:async q=>{where.type=q.where.type;return sent;}},funnelStepDaily:{findUnique:async q=>{where.step=q.where.day_step.step;return{count:7};}}};}
const settle=()=>new Promise(r=>setTimeout(r,20));
test('home_view from a non-member: counted and queued as 홈 방문 with source, device and today count',async()=>{
 const ops=fakeOps(),where={};
 assert.deepEqual(await funnel.reportFunnelStep(fakeDb(0,where),{step:'home_view',referrerHost:'chatgpt.com',utmSource:'chatgpt'},{operations:ops,userAgent:IPHONE,member:false}),{recorded:true});
 await settle();
 assert.equal(ops.calls.length,1);const [type,data,dedupe,opts]=ops.calls[0];
 assert.equal(type,'funnel.home_view');assert.equal(data['유입'],'chatgpt.com · utm_source=chatgpt');assert.equal(data['기기'],'모바일');assert.equal(data['오늘 홈 방문'],7);
 assert.equal(data['랜딩'],undefined);assert.equal(dedupe,undefined);assert.equal(opts,undefined,'keeps the client IP like the landing alert');
 assert.deepEqual(where,{type:{in:['funnel.home_view','funnel.home_test']},step:'home_view'},'own daily count, own step');
});
test('home_view from a signed-in member is counted but not alerted',async()=>{
 const ops=fakeOps();
 assert.deepEqual(await funnel.reportFunnelStep(fakeDb(0),{step:'home_view'},{operations:ops,userAgent:IPHONE,member:true}),{recorded:true});
 await settle();assert.equal(ops.calls.length,0);
});
test('home cap: one 홈 방문 cap alert without IP; landing alerts unchanged',async()=>{
 let ops=fakeOps();assert.equal(await funnel.landingVisitAlert(fakeDb(500),ops,{},IPHONE,new Date(),'home_view'),'capped');
 assert.equal(ops.calls[0][0],'funnel.home_cap');assert.match(ops.calls[0][2],/^funnel\.home_cap:\d{4}-\d\d-\d\d$/);assert.deepEqual(ops.calls[0][3],{omitIp:true});
 ops=fakeOps();assert.equal(await funnel.landingVisitAlert(fakeDb(0),ops,{},IPHONE),'queued');assert.equal(ops.calls[0][0],'funnel.landing_view');assert.equal(ops.calls[0][1]['랜딩'],'AI 사진 랜딩');
});
test('source fields stay limited to landing_view and home_view',async()=>{
 await assert.rejects(funnel.reportFunnelStep(fakeDb(0),{step:'signup_view',utmSource:'x'}),e=>e.getStatus?.()===400||/INVALID_FUNNEL_STEP/.test(JSON.stringify(e.response||e.message)));
});
