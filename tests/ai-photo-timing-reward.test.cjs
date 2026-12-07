require('ts-node/register/transpile-only');
const {test}=require('node:test'),a=require('node:assert/strict');
const {timingEvent,settleTimingReward,timingRewardTotal,timingAttempts,timingShareBonus,TIMING_DAILY_ATTEMPTS}=require('../src/platform/ai-photo-timing');
const {closeHeartGame,settleHeartGame}=require('../src/platform/ai-photo-hearts');
const {requestContext}=require('../src/platform/request-context');
process.env.LOCAL_AUTH_SECRET='q'.repeat(64);
function fixture(user='member'){
 const game={id:'g',user_id:user,status:'active',score:0,clicks:[],created_at:new Date(),started_at:new Date()};const buckets=new Map(),wallet={hearts:0,credits:0};let credits=0,audits=0;const tx={
  $queryRaw:async()=>[], $executeRaw:async(strings,...values)=>{if(strings.join('').includes('timing'))throw Error('unexpected');if(strings.join('').includes('INSERT IGNORE')){if(buckets.has(values[0]))return 0;buckets.set(values[0],{count:values[1]});}return 1;},
  authRateBucket:{findUnique:async({where})=>buckets.get(where.id)||null,create:async({data})=>{a.equal(buckets.has(data.id),false);buckets.set(data.id,data);return data;},update:async({where,data})=>{a.ok(buckets.has(where.id));buckets.set(where.id,{...buckets.get(where.id),...data});}},
  aiRewardLot:{create:async()=>({})},// 2026-12-07: reward lots (ai-reward-lots) are recorded next to the wallet credit
  media:{findFirst:async({where})=>where.user_sub===user&&where.id.startsWith('own')?{id:where.id}:null},
  aiHeartGame:{findFirst:async({where})=>where.user_id===user?game:null,update:async({data})=>Object.assign(game,data),updateMany:async({data})=>{Object.assign(game,data);return{count:1};}},
  aiHeartWallet:{upsert:async()=>{credits+=5;wallet.credits+=5;},findUnique:async()=>wallet},memberBalanceSummary:{upsert:async()=>{}},platformAuditLog:{create:async()=>audits++}
 };const db={...tx,$transaction:async fn=>fn(tx)};return{game,db,buckets,get credits(){return credits},get audits(){return audits}};
}
async function round(f,elapsed=10000,wall=10000,success=true){await timingEvent(f.db,f.game.user_id,'g','timing-start');f.game.clicks.filter(c=>c.type==='timing').at(-1).started-=wall;await timingEvent(f.db,f.game.user_id,'g','timing-stop',elapsed);await closeHeartGame(f.db,f.game.user_id,'g',success);return settleHeartGame(f.db,f.game.user_id,'g');}
test('successful exact round grants five once; replayed finish is same receipt and audit once',async()=>{const f=fixture(),r=await round(f);a.equal(r.timing.awarded,5);a.equal(f.credits,5);a.deepEqual((await settleHeartGame(f.db,'member','g')).timing,r.timing);a.equal(f.credits,5);a.equal(f.audits,1);a.equal(await timingRewardTotal(f.db,'member'),5);});
test('near miss, fabricated instant win, failed generation and cancellation never pay',async()=>{for(const [elapsed,wall,success] of [[9994,10000,true],[10000,0,true],[10000,10000,false],[NaN,10000,true],['10000',10000,true]]){const f=fixture();a.equal((await round(f,elapsed,wall,success)).timing.awarded,0);a.equal(f.credits,0);}const f=fixture();await timingEvent(f.db,'member','g','timing-start');await timingEvent(f.db,'member','g','timing-cancel');await timingEvent(f.db,'member','g','timing-start');a.equal(f.game.clicks.filter(c=>c.type==='timing').length,2);a.equal(f.game.clicks[0].status,'cancelled');a.equal(f.game.clicks[1].status,'running');});
test('ownership, game window and a completed first attempt cannot be overridden',async()=>{const f=fixture();await a.rejects(timingEvent(f.db,'other','g','timing-start'),e=>e.getStatus()===404);await round(f,9000,9000);await timingEvent(f.db,'member','g','timing-start');a.equal(f.game.clicks.find(c=>c.type==='timing').exact,false);const old=fixture();old.game.started_at=new Date(Date.now()-300001);await a.rejects(timingEvent(old.db,'member','g','timing-start'),e=>e.getStatus()===409);});
test('second daily member grant is capped; guest daily credit is separate from member wallet',async()=>{const f=fixture();await round(f);f.game.id='g2';f.game.clicks=[];f.game.status='active';const second=await round(f);a.equal(second.timing.awarded,0);a.equal(second.timing.capped,true);a.equal(f.credits,5);const guest=fixture('guest:'+ 'a'.repeat(40));const result=await requestContext.run({ip:'192.0.2.33'},()=>round(guest));a.equal(result.timing.awarded,5);a.equal(guest.credits,0);a.equal(guest.buckets.size,3,'actor and network reward plus the daily attempt counter (2026-11-30)');a.equal(await timingRewardTotal(guest.db,guest.game.user_id),5);});
test('09:00KST changes the reward day and guest credit expires',async()=>{const f=fixture('guest:'+ 'b'.repeat(40));await round(f);a.equal(await timingRewardTotal(f.db,f.game.user_id,false,Date.now()+86400000),0);});

test('claim keys and expiry use one timestamp even when 09KST passes during settlement',async()=>{const f=fixture('guest:'+ 'c'.repeat(40)),now=Date.now,day=Math.floor(now()/86400000),edge=(day+1)*86400000;f.game.clicks=[{type:'timing',status:'stopped',exact:true},{type:'generation',success:true}];let clock=edge-1;Date.now=()=>clock++;try{const r=await settleTimingReward(f.db,f.game.user_id,f.game);a.equal(r.timing.awarded,5);a.equal(await timingRewardTotal(f.db,f.game.user_id,false,edge-1),5);a.equal(await timingRewardTotal(f.db,f.game.user_id,false,edge),0);}finally{Date.now=now;}});

async function attempt(f,elapsed){await timingEvent(f.db,f.game.user_id,'g','timing-start');f.game.clicks.filter(c=>c.type==='timing').at(-1).started-=elapsed;await timingEvent(f.db,f.game.user_id,'g','timing-stop',elapsed);}
test('miss then second exact wins; later miss cannot erase success; duplicate starts do not create extra attempt',async()=>{const f=fixture();await attempt(f,9910);await timingEvent(f.db,'member','g','timing-start');await timingEvent(f.db,'member','g','timing-start');a.equal(f.game.clicks.filter(c=>c.type==='timing').length,2);f.game.clicks.at(-1).started-=10000;await timingEvent(f.db,'member','g','timing-stop',10000);await attempt(f,10500);await closeHeartGame(f.db,'member','g',true);a.equal((await settleHeartGame(f.db,'member','g')).timing.awarded,5);a.equal(f.credits,5);a.equal((await settleHeartGame(f.db,'member','g')).timing.awarded,5);a.equal(f.credits,5);});
test('guest cancellation then third attempt exact pays, 100-attempt bound prevents unbounded events',async()=>{const f=fixture('guest:'+ 'd'.repeat(40));await timingEvent(f.db,f.game.user_id,'g','timing-start');await timingEvent(f.db,f.game.user_id,'g','timing-cancel');await attempt(f,10200);await attempt(f,10000);await closeHeartGame(f.db,f.game.user_id,'g',true);a.equal((await settleHeartGame(f.db,f.game.user_id,'g')).timing.awarded,5);const limit=fixture();limit.game.clicks=Array.from({length:100},()=>({type:'timing',status:'stopped',exact:false}));await a.rejects(timingEvent(limit.db,'member','g','timing-start'),e=>e.getStatus()===429);});

// 2026-11-30 user request: 5 attempts a day, +3 per share of an own AI photo (3 shares a day, one per photo), reset at 09:00 KST.
async function spend(f,n){for(let i=0;i<n;i++){f.game.clicks=[];f.game.status='active';await timingEvent(f.db,f.game.user_id,'g','timing-start');}}
test('five attempts a day; the sixth start is refused with 429 and counts nothing',async()=>{const f=fixture();a.equal(TIMING_DAILY_ATTEMPTS,5);await spend(f,4);const fifth=(f.game.clicks=[],await timingEvent(f.db,'member','g','timing-start'));a.deepEqual(fifth.timing.attempts,{limit:5,used:5,remaining:0,shareBonus:3,sharesLeft:10});f.game.clicks=[];await a.rejects(timingEvent(f.db,'member','g','timing-start'),e=>e.getStatus()===429&&e.getResponse().code==='TIMING_ATTEMPTS');a.equal(f.game.clicks.length,0);a.equal((await timingAttempts(f.db,'member')).used,5);});
test('a repeated start while running does not use another attempt',async()=>{const f=fixture();await timingEvent(f.db,'member','g','timing-start');await timingEvent(f.db,'member','g','timing-start');a.equal((await timingAttempts(f.db,'member')).used,1);});
test('sharing an own AI photo adds three, once per photo and at most ten times a day',async()=>{const f=fixture();await spend(f,5);
 let r=await timingShareBonus(f.db,'member','own1',async()=>{});a.equal(r.granted,true);a.equal(r.attempts.limit,8);a.equal(r.attempts.remaining,3);
 r=await timingShareBonus(f.db,'member','own1',async()=>{});a.equal(r.granted,false);a.equal(r.reason,'same_photo');a.equal(r.attempts.limit,8);
 for(let i=2;i<=10;i++)r=await timingShareBonus(f.db,'member','own'+i,async()=>{});
 a.equal(r.attempts.limit,35);a.equal(r.attempts.sharesLeft,0);
 r=await timingShareBonus(f.db,'member','own11',async()=>{throw Error("cap must block send")});a.equal(r.granted,false);a.equal(r.reason,'daily_max');
 a.equal(r.attempts.limit,35);a.equal(f.audits,10);});
test('someone else\'s or an unknown photo and a malformed id add nothing',async()=>{const f=fixture();await a.rejects(timingShareBonus(f.db,'member','other1'),e=>e.getStatus()===404);await a.rejects(timingShareBonus(f.db,'member','../x'),e=>e.getStatus()===400);a.equal((await timingAttempts(f.db,'member')).limit,5);});
test('attempts reset at 09:00 KST',async()=>{const f=fixture('guest:'+'e'.repeat(40));await spend(f,5);a.equal((await timingAttempts(f.db,f.game.user_id)).remaining,0);a.equal((await timingAttempts(f.db,f.game.user_id,Date.now()+86400000)).remaining,5);});

test('a failed or cancelled delivery leaves all ten shares available',async()=>{
 const f=fixture();await a.rejects(timingShareBonus(f.db,'member','own1',async()=>{require('../src/platform/http').reject(409,'FRIEND_DELIVERY_FAILED','거절')}));
 const status=await timingAttempts(f.db,'member');a.equal(status.sharesLeft,10);a.equal(status.limit,5);a.equal(f.audits,0);
 const retry=await timingShareBonus(f.db,'member','own1',async()=>{});a.equal(retry.granted,true);
 await a.rejects(timingShareBonus(f.db,'member','own2',async()=>{throw Error('timeout')}));
 const unsure=await timingShareBonus(f.db,'member','own2',async()=>{throw Error('should not resend')});a.equal(unsure.reason,'pending');
});
test('friend picker proofs and Kakao successful recipient must match',()=>{
 const {friendProof,verifiedRecipient,deliveredTo,sealSession,readSession}=require('../src/platform/friend-share');
 const proof=friendProof('k'.repeat(64),'access','friend-id');
 a.ok(verifiedRecipient('k'.repeat(64),'access','friend-id',proof));a.ok(!verifiedRecipient('k'.repeat(64),'access','self',proof));a.ok(!verifiedRecipient('k'.repeat(64),'other','friend-id',proof));
 for(const body of [{}, {successful_receiver_uuids:[]},{successful_receiver_uuids:['another']}])a.equal(deliveredTo(body,'friend-id'),false);
 a.ok(deliveredTo({successful_receiver_uuids:['friend-id']},'friend-id'));
 const secret='s'.repeat(64),cookie=sealSession(secret,{actor:'a',token:'test',expires:Date.now()+10000});
 a.equal(readSession(secret,cookie,'a').token,'test');a.throws(()=>readSession(secret,cookie,'b'));
 a.throws(()=>readSession(secret,sealSession(secret,{actor:'a',expires:Date.now()-1}),'a'));
});

test('REST adapter sends one feed card to the selected friend and rejects an empty success list',async()=>{
 const {deliverToFriend,kakaoFriends,verifiedRecipient}=require('../src/platform/friend-share');
 const original=global.fetch,requests=[];let delivered=true;
 global.fetch=async(url,options)=>{
  requests.push([url,options]);return {ok:true,status:200,json:async()=>url.includes('message/default/send')?{successful_receiver_uuids:delivered?['friend-42']:[]}:{total_count:1,elements:[{uuid:'friend-42',profile_nickname:'테스트 친구'}]}};
 };
 try{
  const token='test-only',list=await kakaoFriends('k'.repeat(64),token,0),selected=list.friends[0];
  a.ok(verifiedRecipient('k'.repeat(64),token,selected.uuid,selected.proof));
  const args=[token,selected.uuid,'https://example.org/r/a','https://example.org/preview.jpg','크리스마스 코스튬 입어봤어, 어때?'];
  await deliverToFriend(...args);
  const [url,options]=requests.at(-1);a.equal(url,'https://kapi.kakao.com/v1/api/talk/friends/message/default/send');
  a.deepEqual(JSON.parse(options.body.get('receiver_uuids')),['friend-42']);const card=JSON.parse(options.body.get('template_object'));a.equal(card.content.title,args[4]);a.equal(card.buttons[0].link.mobile_web_url,args[2]);
  delivered=false;await a.rejects(deliverToFriend(...args),e=>e.getResponse().code==='FRIEND_DELIVERY_FAILED');
 }finally{global.fetch=original;}
});
test('member and guest legacy share reports cannot request any attempt award',async()=>{
 const {AiPhotoService}=require('../src/platform/ai-photo');
 const service={configured:()=>true,service:{member:async()=>{},db:{member:{findFirst:async()=>({id:'member'})}}}};
 for(const entry of ['hearts','guestHearts']){
  await a.rejects(AiPhotoService.prototype[entry].call(service,'actor',{action:'timing-share',mediaId:'own1'}),e=>e.getResponse().code==='INVALID_GAME');
 }
});
test('official share callback only rewards one confirmed DirectChat per photo and ten per day',async()=>{
 const {PlatformMediaController:C}=require('../src/platform/media.controller');
 const {createHash}=require('node:crypto');
 const {sealSession}=require('../src/platform/friend-share');
 const key='a'.repeat(32),f=fixture(),ctrl=Object.create(C.prototype);
 ctrl.service={db:f.db};ctrl.config={get:k=>k==='LOCAL_AUTH_SECRET'?process.env.LOCAL_AUTH_SECRET:createHash('sha256').update(key).digest('hex')};
 const issue=(i)=>sealSession(process.env.LOCAL_AUTH_SECRET,{actor:'kakao-delivery',token:'member',state:'own'+i,expires:Date.now()+60000});
 const req=(id,auth=key)=>({get:k=>k==='Authorization'?'KakaoAK '+auth:id});
 const body={cf_intent:issue(0),HASH_CHAT_ID:'chat',CHAT_TYPE:'DirectChat'};
 await a.rejects(ctrl.shareDelivered(req('e','0'.repeat(32)),body));
 for(const type of ['MemoChat','OpenDirectChat','OpenMultiChat','MultiChat'])await ctrl.shareDelivered(req('e'),{...body,CHAT_TYPE:type});
 a.equal((await timingAttempts(f.db,'member')).sharesLeft,10);
 await ctrl.shareDelivered(req('e'),body);await ctrl.shareDelivered(req('e'),body);
 await ctrl.shareDelivered(req('other'),{...body,cf_intent:issue(0)});
 a.equal((await timingAttempts(f.db,'member')).remaining,8);
 for(let i=1;i<=10;i++)await ctrl.shareDelivered(req('e'+i),{...body,cf_intent:issue(i)});
 a.equal((await timingAttempts(f.db,'member')).remaining,35);
});
