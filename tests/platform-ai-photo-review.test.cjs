require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-21 user request: after a first successful AI photo, a repeat generation shows a review instead of the heart game.
// 2026-11-23 user decisions: shown after two successful AI generations, once a KST day; reward by effort, not score (stars 10 hearts /
// 0.5 credit, plus a meaningful comment 30 / 1); the comment is checked by rules and then OpenAI (stubbed fetcher here).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64)});
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const reviews=require('../dist/src/platform/ai-photo-reviews'),policy=require('../dist/src/platform/guest-policy'),{requestContext}=require('../dist/src/platform/request-context');
const users=[],media=[],games=[];
const ipOf=()=>`10.${crypto.randomInt(255)}.${crypto.randomInt(255)}.${crypto.randomInt(1,255)}`;
async function member(){const id=crypto.randomUUID();users.push(id);await db.member.create({data:{id,email:`${id}@review.test.invalid`,name:'리뷰',nickname:'리뷰'+id.slice(0,4),preferred_username:'rv'+id.slice(0,8),password_hash:'x',email_verified:true,status:'CONFIRMED'}});return id;}
const guest=()=>{const id=policy.guestIdFromToken(crypto.randomBytes(32).toString('base64url'));users.push(id);return id;};
// A generation writes aiModel/aiKind (ai-photo.ts); a crop copies them and adds croppedFrom; a watermark copy has only aiGenerated+watermark.
const GEN={aiGenerated:true,aiSourceId:'src',aiKind:'outfit',aiModel:'seedream-test',aiMode:'general'};
async function made(owner,metadata=GEN){const id=crypto.randomUUID();media.push(id);await db.media.create({data:{id,user_sub:owner,type:'IMAGE',original_name:'ai.webp',file_name:id,file_size:1,mime_type:'image/webp',original_url:`/api/v1/media/${id}/file`,s3_upload_key:`local/${id}`,processing_status:'COMPLETED',processed_at:new Date(),metadata}});return id;}
const twice=async owner=>{await made(owner);await made(owner);};
const send=(user,input,judge,ip=ipOf())=>requestContext.run({ip,peerIp:ip,requestId:crypto.randomUUID()},()=>reviews.submitReview(db,user,input,judge));
// OpenAI Responses stub: answers the given verdict (true/false), or a status / throw for provider trouble. Records requests.
function openai(verdict,{status=200,raw,responseStatus='completed'}={}){const calls=[];const fetcher=async(url,init)=>{calls.push({url,body:JSON.parse(init.body),auth:init.headers.Authorization});if(verdict==='throw')throw Object.assign(new Error('timeout'),{name:'TimeoutError'});
 return{ok:status<400,status,json:async()=>({status:responseStatus,output:[{type:'message',content:[{type:'output_text',text:raw??JSON.stringify({meaningful:verdict})}]}]})};};return{judge:{apiKey:'sk-test',model:'gpt-test',fetcher},calls};}
const audits=async(user,action)=>(await db.platformAuditLog.findMany({where:{entity_id:user,action},orderBy:{occurred_at:'asc'}})).map(r=>r.metadata);
const code=c=>e=>e.getResponse?.().code===c;
before(async()=>{globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);});
after(async()=>{try{await db.aiPhotoReview.deleteMany({where:{user_id:{in:users}}});await db.aiHeartWallet.deleteMany({where:{user_id:{in:users}}});await db.media.deleteMany({where:{id:{in:media}}});await db.platformAuditLog.deleteMany({where:{entity_id:{in:users}}});await db.aiHeartGame.deleteMany({where:{id:{in:games}}});await db.member.deleteMany({where:{id:{in:users}}});}finally{await db.$disconnect();await globalThis.__release?.();}});

test('input: whole stars 1–5, one of three choices, comment optional ≤500, defaultsKept only for an untouched 5/좋아요',()=>{
 for(const rating of [0,6,2.5,'3',null])assert.throws(()=>reviews.reviewInput({rating,sentiment:'good'}),code('INVALID_REVIEW'),String(rating));
 assert.throws(()=>reviews.reviewInput({rating:3,sentiment:'meh'}),code('INVALID_REVIEW'));
 assert.throws(()=>reviews.reviewInput({rating:3,sentiment:'good',comment:'가'.repeat(501)}),code('INVALID_REVIEW'));
 assert.throws(()=>reviews.reviewInput({rating:5,sentiment:'good',defaultsKept:'yes'}),code('INVALID_REVIEW'));
 assert.deepEqual(reviews.reviewInput({rating:5,sentiment:'unsure',comment:'  좋아요  '}),{rating:5,sentiment:'unsure',comment:'좋아요',defaults_kept:null});
 assert.equal(reviews.reviewInput({rating:5,sentiment:'good',defaultsKept:true}).defaults_kept,true);
 assert.equal(reviews.reviewInput({rating:5,sentiment:'good',defaultsKept:false}).defaults_kept,false);
 assert.equal(reviews.reviewInput({rating:4,sentiment:'good',defaultsKept:true}).defaults_kept,false,'claimed untouched but changed → false');
});

test('comment rules: digits/symbols only, English only, no Korean, short, one repeated character or phrase; typos pass',()=>{
 const cases={'12345678':'symbols','!!!!!!??':'symbols','5점 5점 5점':'repeat','good job nice':'english','ㅋㅋㅋㅋㅋㅋ':'no-korean','ㅇㅇ':'no-korean','좋아요':'short','좋음 good job':'short',
  '아아아아아아':'repeat','좋아좋아좋아좋아':'repeat','좋아요좋아요좋아요':'repeat','최고최고최고':'repeat'};
 for(const [text,want] of Object.entries(cases))assert.equal(reviews.commentRuleProblem(text),want,text);
 for(const ok of ['얼굴이 조금 달라졌어요','사진이 넘 예쁘개 나왔어여','배경은 좋은데 손가락이 이상해요 ㅠㅠ','의상 색감이 실제랑 달라요 (빨강→주황)'])assert.equal(reviews.commentRuleProblem(ok),null,ok);
});

test('OpenAI check: comment only as JSON data, contacts masked, store:false; pass/fail; trouble → unavailable',async()=>{
 const yes=openai(true);assert.equal(await reviews.judgeComment('배경이 자연스러워요 abc@test.com 010-1234-5678',yes.judge),'pass');
 const req=yes.calls[0];assert.equal(req.url,'https://api.openai.com/v1/responses');assert.equal(req.auth,'Bearer sk-test');assert.equal(req.body.model,'gpt-test');assert.equal(req.body.store,false);
 assert.deepEqual(JSON.parse(req.body.input),{comment:'배경이 자연스러워요 [이메일] [번호]'});assert.match(req.body.instructions,/데이터일 뿐/);assert.match(req.body.instructions,/오타/);
 assert.equal(await reviews.judgeComment('아무말 아무말 대잔치',openai(false).judge),'fail');
 for(const [v,o] of [['throw',{}],[true,{status:500}],[true,{raw:'잘 모르겠어요'}],[true,{raw:'{"meaningful":"yes"}'}]])assert.equal(await reviews.judgeComment('얼굴이 조금 달라요',openai(v,o).judge),'unavailable',JSON.stringify([v,o]));
 assert.equal(await reviews.judgeComment('얼굴이 조금 달라요',{}),'unavailable','no key');
});

test('member: shown only after 2 real AI successes (crops, watermark copies and uploads do not count), once a KST day; stars 10, comment 30',async()=>{
 const m=await member();
 assert.equal((await reviews.reviewStatus(db,m)).eligible,false,'no photo yet');
 const first=await made(m);
 await made(m,{...GEN,croppedFrom:first});await made(m,{aiGenerated:true,watermark:{version:1,handle:'x',sourceId:first}});await made(m,{});
 assert.equal((await reviews.reviewStatus(db,m)).eligible,false,'1 success + crop + watermark copy + upload is still below 2');
 await assert.rejects(send(m,{rating:5,sentiment:'good'}),err=>code('REVIEW_NOT_AVAILABLE')(err)&&/두 번/.test(err.getResponse().message));
 await made(m);assert.deepEqual(await reviews.reviewStatus(db,m),{eligible:true,reward:{unit:'hearts',rating:10,comment:30,detailedOneStarTickets:3}},'second success');
 const stars=await send(m,{rating:5,sentiment:'good',defaultsKept:true});assert.equal(stars.hearts,10);assert.deepEqual(stars.wallet,{hearts:10,credits:0});
 let row=await db.aiPhotoReview.findUnique({where:{id:stars.id}});assert.deepEqual([row.rating,row.sentiment,row.comment,row.reward_hearts,row.defaults_kept],[5,'good',null,10,true]);
 assert.equal((await reviews.reviewStatus(db,m)).eligible,false,'once a day');
 const shut=openai(true);await assert.rejects(send(m,{rating:4,sentiment:'good',comment:'얼굴이 조금 달라요'},shut.judge),code('REVIEW_NOT_AVAILABLE'));assert.equal(shut.calls.length,0,'no provider call when not eligible');
 await db.aiPhotoReview.update({where:{id:stars.id},data:{created_at:new Date(Date.now()-36*3600000)}});
 const ok=openai(true),r=await send(m,{rating:3,sentiment:'bad',comment:'얼굴이 조금 달라졌어요',defaultsKept:false},ok.judge);
 assert.equal(r.hearts,30);assert.equal(ok.calls.length,1);row=await db.aiPhotoReview.findUnique({where:{id:r.id}});assert.deepEqual([row.comment,row.reward_hearts,row.defaults_kept],['얼굴이 조금 달라졌어요',30,false]);
 assert.equal((await audits(m,'ai-photo.review')).at(-1).outcome,'comment-ai-pass');
});

test('member: refused comments (rules, then OpenAI) save nothing; provider trouble allows a rule-passing comment and the audit says so',async()=>{
 const m=await member();await twice(m);
 for(const text of ['12345','good good','ㅋㅋㅋㅋㅋ','좋아요','아아아아아아']){const o=openai(true);
  await assert.rejects(send(m,{rating:5,sentiment:'good',comment:text},o.judge),err=>code('REVIEW_COMMENT_UNCLEAR')(err)&&err.getStatus()===400&&/별점만 남겨도 돼요/.test(err.getResponse().message),text);
  assert.equal(o.calls.length,0,'rules refuse before any provider call: '+text);}
 const no=openai(false);await assert.rejects(send(m,{rating:5,sentiment:'good',comment:'아무거나 써봤어요 헤헤'},no.judge),code('REVIEW_COMMENT_UNCLEAR'));assert.equal(no.calls.length,1);
 assert.equal(await db.aiPhotoReview.count({where:{user_id:m}}),0,'nothing saved');assert.equal(await db.aiHeartWallet.count({where:{user_id:m}}),0,'no hearts');
 assert.deepEqual((await audits(m,'ai-photo.review.refused')).map(d=>d.outcome).sort(),['comment-ai-fail','rule-english','rule-no-korean','rule-repeat','rule-short','rule-symbols']);
 const down=openai('throw'),r=await send(m,{rating:4,sentiment:'unsure',comment:'배경 조명이 조금 어두워요'},down.judge);
 assert.equal(r.hearts,30,'availability first');assert.equal((await audits(m,'ai-photo.review')).at(-1).outcome,'comment-unchecked');
});

test('member: the daily heart cap still applies (90 from games → a comment review pays 10, capped)',async()=>{
 const m=await member();await twice(m);
 const g=crypto.randomUUID();games.push(g);await db.aiHeartGame.create({data:{id:g,user_id:m,kinds:[],clicks:[],score:90,status:'settled'}});
 const r=await send(m,{rating:2,sentiment:'bad',comment:'피부가 너무 하얗게 나왔어요'},openai(true).judge);assert.equal(r.hearts,10);assert.equal(r.capped,true);
});

test('provider-check limit: over the daily check count the comment is refused with 429 REVIEW_CHECK_LIMIT (stars only still works)',async()=>{
 const m=await member();await twice(m);const {HttpException}=require('@nestjs/common');
 const o=openai(true);o.judge.limit=async()=>{throw new HttpException('잠시 후 다시 시도해주세요.',429);};
 await assert.rejects(send(m,{rating:5,sentiment:'good',comment:'머리색이 자연스러워요'},o.judge),err=>code('REVIEW_CHECK_LIMIT')(err)&&err.getStatus()===429);assert.equal(o.calls.length,0);
 assert.equal((await send(m,{rating:5,sentiment:'good'},o.judge)).hearts,10);
});

test('visitor: after 2 successes once a KST day; stars 0.5 credit, comment 1 credit, inside the shared guest daily max',async()=>{
 const g=guest();await made(g);assert.equal((await reviews.reviewStatus(db,g)).eligible,false,'one success');
 await made(g);assert.deepEqual(await reviews.reviewStatus(db,g),{eligible:true,reward:{unit:'tickets',rating:0.5,comment:1,detailedOneStarTickets:3}});
 const r=await send(g,{rating:2,sentiment:'bad'});assert.equal(r.tickets,0.5);assert.equal(r.hearts,0);assert.equal(await policy.guestHeartRewardTotal(db,g),0.5);
 assert.equal((await reviews.reviewStatus(db,g)).eligible,false,'once a day');await assert.rejects(send(g,{rating:5,sentiment:'good'}),code('REVIEW_NOT_AVAILABLE'));
 const g2=guest();await twice(g2);const r2=await send(g2,{rating:4,sentiment:'good',comment:'코스프레 의상이 잘 어울려요'},openai(true).judge);assert.equal(r2.tickets,1);assert.equal(r2.capped,false);
 assert.equal(await policy.guestHeartRewardTotal(db,g2),1);assert.equal((await db.aiPhotoReview.findUnique({where:{id:r2.id}})).reward_tickets,1);
 // near the daily max (2.5 of 3 from heart games) only the 0.5 that fits is credited
 const g3=guest(),ip=ipOf(),hash=policy.guestIpHashFromEnv(ip);await twice(g3);
 for(let i=0;i<5;i++)await db.$transaction(tx=>policy.grantGuestHeartReward(tx,g3,hash));assert.equal(await policy.guestHeartRewardTotal(db,g3),2.5);
 const r3=await send(g3,{rating:5,sentiment:'good',comment:'포즈가 자연스럽게 바뀌었어요'},openai(true).judge,ip);assert.equal(r3.tickets,0.5);assert.equal(r3.capped,true);assert.equal(await policy.guestHeartRewardTotal(db,g3),3);
});

test('detailed private 1-star feedback: member credits exactly three tickets once, outside standard heart balance',async()=>{
 const m=await member();await twice(m);
 await db.aiHeartWallet.create({data:{user_id:m,hearts:75,credits:2}});
 const positive=openai(true,{raw:'{"meaningful":true,"detailed":true}'}),input={rating:1,sentiment:'bad',comment:'배경은 괜찮은데 오른손 손가락이 여섯 개로 나왔어요.'};
 const attempts=await Promise.allSettled([send(m,input,positive.judge),send(m,input,positive.judge)]);
 const winners=attempts.filter(r=>r.status==='fulfilled');
 assert.equal(winners.length,1);
 assert.ok(attempts.some(r=>r.status==='rejected'&&code('REVIEW_NOT_AVAILABLE')(r.reason)));
 const paid=winners[0].value;
 assert.deepEqual([paid.tickets,paid.hearts,paid.wallet],[3,0,{hearts:75,credits:5}]);
 assert.equal((await db.aiPhotoReview.findUnique({where:{id:paid.id}})).reward_tickets,3);
 assert.equal((await audits(m,'ai-photo.review')).at(-1).outcome,'comment-ai-detailed');
 const request=positive.calls[0].body;
 assert.equal(request.store,false);
 assert.deepEqual(JSON.parse(request.input),{comment:input.comment});
 assert.deepEqual(request.text.format.schema.required,['meaningful','detailed']);
});

test('no special award for other scores, absent or vague feedback, or unavailable/invalid verification',async()=>{
 const detail='{"meaningful":true,"detailed":true}';
 for(const [input,provider,hearts] of [
  [{rating:2,comment:'오른손 손가락이 여섯 개로 나왔어요.'},openai(true,{raw:detail}),30],
  [{rating:1},openai(true,{raw:detail}),10],
  [{rating:1,comment:'결과가 기대보다 아쉬웠어요.'},openai(true,{raw:'{"meaningful":true,"detailed":false}'}),30],
  [{rating:1,comment:'오른손 손가락이 여섯 개로 나왔어요.'},openai('throw'),30],
  [{rating:1,comment:'오른손 손가락이 여섯 개로 나왔어요.'},openai(true),30],
  [{rating:1,comment:'오른손 손가락이 여섯 개로 나왔어요.'},openai(true,{raw:detail,responseStatus:'incomplete'}),30],
 ]){
  const m=await member();await twice(m);
  const result=await send(m,{sentiment:'bad',...input},provider.judge);
  assert.deepEqual([result.tickets,result.hearts,result.wallet.credits],[0,hearts,0]);
 }
});

test('guest detailed bonus adds exactly three separate credits, at most once per network per refill day',async()=>{
 const first=guest(),second=guest(),ip=ipOf(),hash=policy.guestIpHashFromEnv(ip);
 await twice(first);await twice(second);
 await db.$transaction(tx=>policy.grantGuestHeartReward(tx,first,hash));
 const yes=openai(true,{raw:'{"meaningful":true,"detailed":true}'});
 const input={rating:1,sentiment:'bad',comment:'옷은 바뀌었는데 원본 얼굴과 눈매가 다르게 나왔어요.'};
 const paid=await send(first,input,yes.judge,ip);
 assert.deepEqual([paid.tickets,paid.capped],[3,false]);
 assert.equal(await policy.guestDetailedReviewReward(db,first),3);
 assert.equal(await policy.guestHeartRewardTotal(db,first),0.5);
 const {AiPhotoService}=require('../dist/src/platform/ai-photo');
 const quota=await AiPhotoService.prototype.guestQuota.call({service:{db},usedIn:async()=>0},first);
 assert.equal(quota.remaining,policy.GUEST_AI_LIMIT+0.5+3,'bonus is spendable through the ordinary guest quota');
 assert.equal(await policy.guestDetailedReviewReward(db,first,Date.now()+86400000),0);
 const capped=await send(second,input,yes.judge,ip);
 assert.deepEqual([capped.tickets,capped.capped],[1,true]);
 assert.equal(await policy.guestDetailedReviewReward(db,second),0);
});

test('guest heart game credit is unchanged by the amount parameter (0.5 per full game, 0 at the max)',async()=>{
 const g=guest(),hash=policy.guestIpHashFromEnv(ipOf());
 const got=[];for(let i=0;i<7;i++)got.push(await db.$transaction(tx=>policy.grantGuestHeartReward(tx,g,hash)));
 assert.deepEqual(got,[0.5,0.5,0.5,0.5,0.5,0.5,0]);
});

test('console list: newest first with filters, nickname for members only, average and choice counts',async()=>{
 const all=await reviews.listReviews(db,{});assert.ok(all.items.length>=1);
 const mine=all.items.filter(i=>users.includes(i.userId));assert.ok(mine.some(i=>i.guest&&i.nickname===null));assert.ok(mine.some(i=>!i.guest&&i.nickname?.startsWith('리뷰')));
 const bad=await reviews.listReviews(db,{sentiment:'bad',who:'guest'});assert.ok(bad.items.every(i=>i.sentiment==='bad'&&i.guest));
 const five=await reviews.listReviews(db,{rating:'2'});assert.ok(five.items.every(i=>i.rating===2));
 assert.ok(mine.some(i=>i.defaultsKept===true)&&mine.some(i=>i.defaultsKept===false)&&mine.some(i=>i.defaultsKept===null),'defaultsKept true/false/null');
 assert.equal(typeof all.summary.averageRating,'number');assert.deepEqual(Object.keys(all.summary.bySentiment),['good','bad','unsure']);
});
