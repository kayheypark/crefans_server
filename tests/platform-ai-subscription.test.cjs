// 2026-11-16 user decisions: AI 이용권 구독형 (monthly card billing, KG이니시스) next to 횟수형; no product below 98원 per generation.
require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {PrismaClient}=require('@prisma/client'),db=new PrismaClient();
const {AiSubscriptionService,addMonth,AI_SUBSCRIPTION_RETRIES}=require('../dist/src/platform/ai-subscription');
const {AiShopService,AI_SHOP_TERMS,AI_SHOP_MIN_UNIT_KRW,reservePaidPhoto,finishPaidPhoto,paidPhotoCount}=require('../dist/src/platform/ai-shop');
const {AiShopAdminController}=require('../dist/src/platform/ai-shop.controller');
const {memberBalanceSummaries}=require('../dist/src/platform/member-balance-summary');
const {InicisBillingProvider,billingHash,refundHash,windowHash}=require('../dist/src/platform/inicis-billing');
const creator=randomUUID(),code=c=>e=>e.getResponse?.().code===c,productIds=[];
const service={db,member:async id=>db.member.findUniqueOrThrow({where:{id}}),requireCreator:async()=>{}};
let charges=[],cancels=[],failNext=0,onApproval;
const provider={name:'fake',environment:()=>'test',charge:async input=>{if(failNext>0){failNext--;const e=new Error('declined');e.getResponse=()=>({code:'INICIS_CARD_DECLINED'});e.getStatus=()=>402;throw e;}if(uncertainNext>0){uncertainNext--;const e=new Error('timeout');e.code='ETIMEDOUT';throw e;}charges.push(input);onApproval?.();return{tid:'tid-'+charges.length,paidAt:new Date()};},cancel:async input=>{cancels.push(input);}};
const subs=new AiSubscriptionService(service,new ConfigService({}));subs.setProvider(provider);
const admin=new AiShopAdminController(service),shop=new AiShopService(service,{configForClient:()=>({clientKey:'test_ck_x'})},{billingConfig:async()=>({customerKey:'c'})},{register:()=>{},requireOpen:async()=>{throw new Error('bank not used');}});
let plan,pack,uncertainNext=0;
before(async()=>{globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
 await db.member.create({data:{id:creator,email:creator+'@sub.test.invalid',name:'Synthetic',nickname:'구독검증',preferred_username:creator.slice(0,20),email_verified:true}});await db.creator.create({data:{user_id:creator,is_active:true}});await db.aiPhotoGrant.create({data:{creator_user_id:creator,reason:'구독 테스트'}});
 plan=(await admin.create({kind:'subscription',name:'AI 이용권 구독 라이트',description:'매달 66회',amount:9900,quantity:66,validityDays:30,visible:true,onSale:true}));productIds.push(plan.id);
 pack=(await admin.create({kind:'pack',name:'AI 이용권 10회',description:'10회',amount:1900,quantity:10,validityDays:90,visible:true,onSale:true}));productIds.push(pack.id);
});
after(async()=>{try{const s=await db.aiSubscription.findMany({where:{creator_id:creator}});await db.aiSubscriptionCharge.deleteMany({where:{subscription_id:{in:s.map(x=>x.id)}}});await db.aiSubscription.deleteMany({where:{creator_id:creator}});await db.aiShopUse.deleteMany({where:{creator_id:creator}});await db.aiShopOrder.deleteMany({where:{creator_id:creator}});await db.aiShopProduct.deleteMany({where:{id:{in:productIds}}});await db.aiPhotoGrant.deleteMany({where:{creator_user_id:creator}});await db.creator.deleteMany({where:{user_id:creator}});await db.member.deleteMany({where:{id:creator}});}finally{await db.$disconnect();await globalThis.__release?.();}});

test('product guard: subscription terms describe a billing period and packs keep their configured day count',async()=>{
 assert.equal(AI_SHOP_MIN_UNIT_KRW,98);
 assert.notEqual(plan.termsVersion,pack.termsVersion);
 const calendarPlan=await admin.create({kind:'subscription',name:'일수 없는 정기 상품',description:'검증',amount:9900,quantity:66,visible:false,onSale:false});
 productIds.push(calendarPlan.id);
 assert.equal(calendarPlan.validityLabel,plan.validityLabel);assert.match(pack.validityLabel,/90일/);
 await assert.rejects(subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:pack.termsVersion}),code('PAYMENT_TERMS_REQUIRED'));
 await assert.rejects(admin.create({kind:'pack',name:'x',description:'x',amount:970,quantity:10,validityDays:30,visible:false,onSale:false}),code('PRICE_BELOW_COST'));
 await assert.rejects(admin.create({kind:'subscription',name:'x',description:'x',amount:9900,quantity:66,validityDays:31,visible:false,onSale:false}),code('INVALID_PRODUCT'));
 await assert.rejects(admin.create({kind:'weekly',name:'x',description:'x',amount:9900,quantity:66,validityDays:30,visible:false,onSale:false}),code('INVALID_PRODUCT'));
 assert.equal(plan.kind,'subscription');assert.equal(plan.kindLabel,'월 구독');assert.equal(plan.unitPrice,150);assert.equal(pack.kindLabel,'개별 구매');
 await assert.rejects(shop.create(creator,{productId:plan.id,version:plan.version,termsVersion:pack.termsVersion,requestId:randomUUID()}),code('SUBSCRIPTION_PRODUCT'));
});

test('one member keeps 365-day pack credits and their original expiry after cancelling and using a monthly subscription',async t=>{
 const paidAt=Date.parse('2024-12-15T09:00:00+09:00'),monthEnd=Date.parse('2025-01-15T09:00:00+09:00'),packEnd=paidAt+365*86400000;
 t.mock.timers.enable({apis:['Date'],now:paidAt});
 const annualPack=await admin.create({kind:'pack',name:'365일 10장',description:'검증',amount:1900,quantity:10,validityDays:365,visible:true,onSale:true});
 productIds.push(annualPack.id);
 assert.equal(annualPack.validityLabel,'결제 완료 후 365일');assert.equal(annualPack.benefit,'AI 이용권 10장');
 assert.equal(plan.benefit,'회차당 AI 이용권 66장');
 const checkout=new AiShopService(service,{
  configForClient:()=>({clientKey:'test_ck_pack'}),lookup:async()=>null,
  confirm:async(key,o)=>({orderId:o.id,paymentKey:key,totalAmount:o.amount,balanceAmount:o.amount,currency:'KRW',method:'카드',status:'DONE',approvedAt:new Date().toISOString()})
 });
 const individual=await checkout.create(creator,{productId:annualPack.id,version:annualPack.version,termsVersion:annualPack.termsVersion,requestId:randomUUID()});
 await checkout.confirm(creator,individual.id,{orderId:individual.id,amount:annualPack.amount,paymentKey:'test-'+individual.id});
 const monthly=new AiSubscriptionService(service,new ConfigService({}));
 monthly.setProvider({...provider,charge:async()=>({tid:'test-mixed-'+randomUUID(),paidAt:new Date()})});
 const {id}=await monthly.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});
 await monthly.activate(id,'test-billing-key','테스트 카드');
 const {order_id:monthlyOrderId}=await db.aiSubscriptionCharge.findFirstOrThrow({where:{subscription_id:id,status:'paid'}});
 assert.notEqual(individual.id,monthlyOrderId);
 const assertOrders=async(packRemaining,subscriptionRemaining)=>{
  const orders=await checkout.orders(creator),packOrder=orders.find(o=>o.id===individual.id),monthlyOrder=orders.find(o=>o.id===monthlyOrderId);
  assert.deepEqual([packOrder.subscription,packOrder.remaining,packOrder.expiresAt.getTime()],[false,packRemaining,packEnd]);
  assert.deepEqual([monthlyOrder.subscription,monthlyOrder.remaining,monthlyOrder.expiresAt.getTime()],[true,subscriptionRemaining,monthEnd]);
 };
 const useOne=async expectedOrder=>{
  const used=await reservePaidPhoto(db,creator);
  assert.equal(used.order_id,expectedOrder);
  await finishPaidPhoto(db,used.id,true);
 };
 assert.equal(await paidPhotoCount(db,creator),76);await assertOrders(10,66);
 await useOne(monthlyOrderId);await assertOrders(10,65);
 assert.equal((await monthly.cancel(creator,id)).status,'cancel_scheduled');
 t.mock.timers.setTime(monthEnd-1);assert.equal(await paidPhotoCount(db,creator),75);
 t.mock.timers.setTime(monthEnd);assert.equal(await monthly.tick(v=>v),0);
 assert.equal(await paidPhotoCount(db,creator),10);await assertOrders(10,65);
 await useOne(individual.id);assert.equal(await paidPhotoCount(db,creator),9);await assertOrders(9,65);
 t.mock.timers.setTime(packEnd-1);assert.equal(await paidPhotoCount(db,creator),9);
 t.mock.timers.setTime(packEnd);assert.equal(await paidPhotoCount(db,creator),0);
 await assert.rejects(reservePaidPhoto(db,creator),code('DAILY_LIMIT'));
});

test('paid subscription periods follow PG approval, expire at the exact boundary and keep the original monthly billing day',async t=>{
 // The first charge crosses midnight in Korea, so using the scheduled time instead of approval would select the wrong anchor.
 const now=iso=>Date.parse(iso+'+09:00');
 const firstPaid=now('2026-01-31T00:00:05.479'),febEnd=now('2026-02-28T00:00:05.479');
 const retryPaid=now('2026-03-01T00:00:07.642'),marEnd=now('2026-03-31T00:00:05.479');
 t.mock.timers.enable({apis:['Date'],now:now('2026-01-30T23:59:59.125')});
 t.after(()=>{onApproval=undefined;});
 const started=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});
 assert.equal(await paidPhotoCount(db,creator),0);
 onApproval=()=>t.mock.timers.setTime(firstPaid);
 const active=await subs.activate(started.id,'enc-billkey','신한 **** 1234');
 assert.equal(active.status,'active');assert.equal(charges.length,1);assert.equal(charges[0].amount,9900);assert.equal(charges[0].billingKey,'enc-billkey');
 const assertPeriod=async(paid,end)=>{
  const latest=await db.aiSubscriptionCharge.findFirstOrThrow({where:{subscription_id:started.id,status:'paid'},orderBy:{paid_at:'desc'}});
  const order=await db.aiShopOrder.findUniqueOrThrow({where:{id:latest.order_id}});
  const sub=(await subs.list(creator)).items.find(row=>row.id===started.id);
  for(const value of [order.paid_at,latest.paid_at,latest.period_start,sub.currentPeriodStart])assert.equal(value.getTime(),paid);
  for(const value of [order.expires_at,latest.period_end,sub.currentPeriodEnd,sub.nextChargeAt])assert.equal(value.getTime(),end);
  assert.equal(await db.platformOperationalEvent.count({where:{dedupe_key:'ai_subscription.paid:'+order.id}}),1);
  return order;
 };
 const first=await assertPeriod(firstPaid,febEnd);
 const cachedBalance=async()=>(await memberBalanceSummaries(db,[creator])).get(creator).paidRemaining;
 t.mock.timers.setTime(firstPaid-1);
 assert.equal(await paidPhotoCount(db,creator),0);assert.equal(await cachedBalance(),0);
 await assert.rejects(reservePaidPhoto(db,creator),code('DAILY_LIMIT'));
 t.mock.timers.setTime(firstPaid);assert.equal(await paidPhotoCount(db,creator),66);assert.equal(await cachedBalance(),66);
 const atStart=await reservePaidPhoto(db,creator);assert.equal(atStart.order_id,first.id);
 assert.equal(await paidPhotoCount(db,creator),65);assert.equal(await cachedBalance(),65);
 await finishPaidPhoto(db,atStart.id,false);
 await subs.activate(started.id,'enc-billkey','신한 **** 1234');
 assert.equal(charges.length,1,'a repeated activation does not charge again');
 await assert.rejects(subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion}),code('SUBSCRIPTION_EXISTS'));
 t.mock.timers.setTime(febEnd-1);
 assert.equal(await subs.tick(v=>v),0);
 assert.equal(await paidPhotoCount(db,creator),66);
 assert.equal((await reservePaidPhoto(db,creator)).order_id,first.id);
 t.mock.timers.setTime(febEnd);
 assert.equal(await paidPhotoCount(db,creator),0);assert.equal(await cachedBalance(),0);
 await assert.rejects(reservePaidPhoto(db,creator),code('DAILY_LIMIT'));
 failNext=1;
 assert.equal(await subs.tick(v=>v),1);
 const pastDue=(await subs.list(creator)).items.find(row=>row.id===started.id);
 assert.equal(pastDue.status,'past_due');assert.equal(pastDue.remaining,0);
 assert.equal(await subs.tick(v=>v),0,'do not attempt a retry before it is due');
 assert.equal(await db.aiSubscriptionCharge.count({where:{subscription_id:started.id,status:'paid'}}),1);
 t.mock.timers.setTime(pastDue.nextChargeAt.getTime());
 onApproval=()=>t.mock.timers.setTime(retryPaid);
 assert.equal(await subs.tick(v=>v),1);assert.equal(charges.length,2);
 const second=await assertPeriod(retryPaid,marEnd);
 assert.notEqual(first.id,second.id);assert.equal(await paidPhotoCount(db,creator),66,'only newly paid uses are available');
 assert.equal((await db.aiShopOrder.findUniqueOrThrow({where:{id:first.id}})).expires_at.getTime(),febEnd,'renewal does not rewrite a previous entitlement');
 assert.equal(await subs.tick(v=>v),0,'the same period is never charged twice');
 const cancelled=await subs.cancel(creator,started.id);
 assert.equal(cancelled.status,'cancel_scheduled');assert.equal(cancelled.nextChargeAt,null);assert.equal(cancelled.remaining,66);
 t.mock.timers.setTime(marEnd-1);assert.equal(await paidPhotoCount(db,creator),66);
 t.mock.timers.setTime(marEnd);
 assert.equal(await paidPhotoCount(db,creator),0);await assert.rejects(reservePaidPhoto(db,creator),code('DAILY_LIMIT'));
 assert.equal(await subs.tick(v=>v),0);assert.equal(charges.length,2);
 assert.equal((await subs.list(creator)).items.find(row=>row.id===started.id).status,'ended');
});

test('renewing a legacy March 28 boundary restores the original January 31 anchor without charging again three days later',async t=>{
 const kst=date=>new Date(date+'T12:00:00+09:00');
 const january=kst('2027-01-31'),february=kst('2027-02-28'),legacyMarch=kst('2027-03-28'),april=kst('2027-04-30');
 t.mock.timers.enable({apis:['Date'],now:january});
 const {id}=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});
 await subs.activate(id,'enc-legacy','테스트 카드');
 t.mock.timers.setTime(february.getTime());
 await subs.tick(v=>v);
 // Reproduce the stored window issued by the old version, which repeatedly added a month to February 28.
 const legacy=await db.aiSubscriptionCharge.findFirstOrThrow({where:{subscription_id:id,status:'paid'},orderBy:{paid_at:'desc'}});
 await db.$transaction([
  db.aiSubscriptionCharge.update({where:{id:legacy.id},data:{period_end:legacyMarch}}),
  db.aiShopOrder.update({where:{id:legacy.order_id},data:{expires_at:legacyMarch}}),
  db.aiSubscription.update({where:{id},data:{current_period_end:legacyMarch,next_charge_at:legacyMarch}})
 ]);
 t.mock.timers.setTime(legacyMarch.getTime()-1);
 assert.equal((await subs.list(creator)).items.find(row=>row.id===id).currentPeriodEnd.getTime(),legacyMarch.getTime());
 assert.equal(await subs.tick(v=>v),0);
 t.mock.timers.setTime(legacyMarch.getTime());
 assert.equal(await subs.tick(v=>v),1);
 const active=(await subs.list(creator)).items.find(row=>row.id===id);
 assert.equal(active.currentPeriodStart.getTime(),legacyMarch.getTime());assert.equal(active.nextChargeAt.getTime(),april.getTime());
 assert.equal((await db.aiShopOrder.findUniqueOrThrow({where:{id:legacy.order_id}})).expires_at.getTime(),legacyMarch.getTime());
 t.mock.timers.setTime(kst('2027-03-31').getTime());assert.equal(await subs.tick(v=>v),0);
 await subs.cancel(creator,id);
 t.mock.timers.setTime(april.getTime());await subs.tick(v=>v);
});

test('cancellation during a renewal preserves only the period actually paid for',async t=>{
 t.mock.timers.enable({apis:['Date']});
 for(const [year,approve] of [[2028,true],[2029,false]]){
  const month=n=>Date.parse(year+'-'+n+'-15T09:00:00+09:00');
  t.mock.timers.setTime(month('01'));
  const {id}=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});
  await subs.activate(id,'enc-cancel','테스트 카드');
  const charge=provider.charge;
  const delayed=t.mock.method(provider,'charge',async input=>{
   // The PG request is already in progress when the user cancels from a second request.
   await subs.cancel(creator,id);
   if(!approve)failNext=1;
   return charge(input);
  });
  t.mock.timers.setTime(month('02'));
  try{assert.equal(await subs.tick(v=>v),1);}finally{delayed.mock.restore();}
  const row=(await subs.list(creator)).items.find(item=>item.id===id);
  assert.equal(row.status,approve?'cancel_scheduled':'ended');assert.equal(row.nextChargeAt,null);
  assert.equal(await paidPhotoCount(db,creator),approve?66:0);
  t.mock.timers.setTime(month('03'));
  assert.equal(await subs.tick(v=>v),0);
 }
});

test('a failed renewal retries every 24 hours up to 3 times and then ends; cancel keeps uses until the period end',async()=>{
 const fresh=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});
 const s=await subs.activate(fresh.id,'enc-retry','테스트 카드');await db.aiSubscription.update({where:{id:s.id},data:{next_charge_at:new Date(Date.now()-1000)}});
 failNext=AI_SUBSCRIPTION_RETRIES+1;
 for(let i=0;i<=AI_SUBSCRIPTION_RETRIES;i++){await subs.tick(v=>v);const row=await db.aiSubscription.findUniqueOrThrow({where:{id:s.id}});if(i<AI_SUBSCRIPTION_RETRIES){assert.equal(row.status,'past_due');assert.ok(row.next_charge_at>new Date(Date.now()+23*3600000));await db.aiSubscription.update({where:{id:s.id},data:{next_charge_at:new Date(Date.now()-1000)}});}else{assert.equal(row.status,'ended');assert.equal(row.last_failure_code,'INICIS_CARD_DECLINED');}}
 // New subscription, then cancel: no further charge, ends at the period end.
 const again=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});await subs.activate(again.id,'enc-2','국민 **** 5678');
 const cancelled=await subs.cancel(creator,again.id);assert.equal(cancelled.status,'cancel_scheduled');assert.equal(cancelled.nextChargeAt,null);
 const before=charges.length;await db.aiSubscription.update({where:{id:again.id},data:{current_period_end:new Date(Date.now()-1000),next_charge_at:new Date(Date.now()-1000)}});await subs.tick(v=>v);
 assert.equal(charges.length,before,'a cancelled subscription is not renewed');assert.equal((await db.aiSubscription.findUnique({where:{id:again.id}})).status,'ended');
});

test('refund returns unused uses × unit price by partial cancel and ends the subscription; first-charge failure leaves nothing active',async()=>{
 await db.aiShopOrder.updateMany({where:{creator_id:creator},data:{expires_at:new Date(Date.now()-1000)}});// isolate from earlier periods
 const s=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});await subs.activate(s.id,'enc-3','하나 **** 0001');
 const use=await reservePaidPhoto(db,creator);await db.aiShopUse.update({where:{id:use.id},data:{status:'consumed'}});
 const order=await db.aiShopOrder.findFirstOrThrow({where:{creator_id:creator,status:'paid',expires_at:{gt:new Date()}}});assert.equal((await shop.orders(creator)).find(o=>o.id===order.id).subscription,true);await assert.rejects(shop.refund(creator,order.id),code('SUBSCRIPTION_ORDER'),'subscription uses are not refunded through the one-time PG path');
 await db.aiShopOrder.update({where:{id:order.id},data:{remaining:{decrement:.5}}});
 const refunded=await subs.refund(creator,s.id);assert.equal(refunded.status,'refunded');
 const c=cancels.at(-1);assert.equal(c.amount,150*64.5);assert.equal(c.remainingAmount,9900-150*64.5);assert.equal(await paidPhotoCount(db,creator),0);
 failNext=1;const f=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});await assert.rejects(subs.activate(f.id,'enc-4','x'),code('INICIS_CARD_DECLINED'));
 assert.equal((await db.aiSubscription.findUnique({where:{id:f.id}})).status,'ended');
});

test('KG billing reads the approval time in KST and leaves unconfirmed dates for reconciliation',async()=>{
 const card=new InicisBillingProvider(new ConfigService({INICIS_BILLING_MID:'test',INICIS_INIAPI_KEY:'fake',INICIS_INILITE_KEY:'fake',INICIS_BILLKEY_DECRYPT_CONFIRMED:'true'}));
 const response={resultCode:'00',tid:'test-id',price:'9900',payDate:'20260228',payTime:'235959'};
 card.fetcher=async()=>Response.json(response);
 const charge=()=>card.charge({billingKey:'fake-key',moid:'test-order',amount:9900,goodName:'test',buyerName:'QA'});
 assert.equal((await charge()).paidAt.toISOString(),'2026-02-28T14:59:59.000Z');
 response.payDate='20260231';await assert.rejects(charge(),code('BILLING_UNCERTAIN'));
 delete response.payDate;await assert.rejects(charge(),code('BILLING_UNCERTAIN'));
});

test('KG이니시스: hashes follow the official concatenation, and the provider stays unavailable until keys and billkey spec are confirmed',()=>{
 const sha=v=>createHash('sha512').update(v).digest('hex');
 assert.equal(billingHash('KEY',{type:'Billing',paymethod:'Card',timestamp:'20261116120000',clientIp:'1.2.3.4',mid:'MID',moid:'M1',price:9900,billKey:'BK'}),sha('KEYBillingCard202611161200001.2.3.4MIDM19900BK'));
 assert.equal(refundHash('KEY',{type:'PartialRefund',paymethod:'Card',timestamp:'T',clientIp:'IP',mid:'MID',tid:'TID',price:100,confirmPrice:900}),sha('KEYPartialRefundCardTIPMIDTID100900'));
 assert.equal(refundHash('KEY',{type:'Refund',paymethod:'Card',timestamp:'T',clientIp:'IP',mid:'MID',tid:'TID'}),sha('KEYRefundCardTIPMIDTID'));
 assert.equal(windowHash('LITE',{price:9900,mid:'MID',orderId:'O1',timestamp:'T'}),sha('9900MIDO1TLITE'));
 assert.equal(new InicisBillingProvider(new ConfigService({})).environment(),'unavailable');
 assert.equal(new InicisBillingProvider(new ConfigService({INICIS_BILLING_MID:'m',INICIS_INIAPI_KEY:'k',INICIS_INILITE_KEY:'l'})).environment(),'unavailable','billkey decryption must be confirmed first');
 assert.equal(addMonth(new Date('2026-01-31T03:00:00+09:00')).toISOString(),new Date('2026-02-28T03:00:00+09:00').toISOString());
});

test('2026-11-16 night-work #1: an uncertain renewal is never charged again (same moid, no new order), operators are alerted; an uncertain first charge keeps nothing double-charged',async()=>{
 const other=await db.member.findFirstOrThrow({where:{id:creator}});
 const s=await db.aiSubscription.findFirstOrThrow({where:{creator_id:creator,status:{in:['active','cancel_scheduled','past_due']}}}).catch(()=>null);
 let sub=s;if(!sub){const st=await subs.start(creator,{productId:plan.id,version:plan.version,termsVersion:plan.termsVersion});await subs.activate(st.id,'enc-u','신한 **** 1234');sub=await db.aiSubscription.findUniqueOrThrow({where:{id:st.id}});}
 const due=new Date(Date.now()-1000);await db.aiSubscription.update({where:{id:sub.id},data:{status:'active',next_charge_at:due,retry_count:0}});
 const before=charges.length;uncertainNext=1;await subs.tick(v=>v);
 const row=await db.aiSubscription.findUniqueOrThrow({where:{id:sub.id}});
 assert.equal(row.status,'active','not turned into a failure');assert.equal(row.next_charge_at.getTime(),due.getTime(),'schedule and order number kept');assert.equal(row.last_failure_code,'BILLING_UNCERTAIN');
 const ch=await db.aiSubscriptionCharge.findFirstOrThrow({where:{subscription_id:sub.id},orderBy:{created_at:'desc'}});assert.equal(ch.status,'uncertain');
 assert.equal(await db.platformOperationalEvent.count({where:{type:'ai_subscription.charge_uncertain',dedupe_key:'ai_subscription.charge_uncertain:'+ch.moid}}),1,'operators alerted once');
 await subs.tick(v=>v);await subs.tick(v=>v);assert.equal(charges.length,before,'never charged again automatically');
 assert.equal(await db.aiSubscriptionCharge.count({where:{subscription_id:sub.id,period_start:due}}),1,'no second order number for the period');
 await assert.rejects(shop.create(creator,{productId:pack.id,version:pack.version,termsVersion:AI_SHOP_TERMS,requestId:ch.moid}),code('INVALID_REQUEST'),'clients cannot take a subscription order number');
});
