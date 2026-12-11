require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const db=require('../dist/src/prisma/create-client').createPrismaClient();const {AiShopService,AI_SHOP_TERMS,reservePaidPhoto,finishPaidPhoto,paidPhotoCount}=require('../dist/src/platform/ai-shop');const {AiShopAdminController}=require('../dist/src/platform/ai-shop.controller');
let member,other,release,product,approvals=0,cancels=0,uncertain=false;const providerRows=new Map(),ids=[],productIds=[];
const service={db,member:async id=>db.member.findUniqueOrThrow({where:{id}}),requireCreator:async id=>{assert.ok(await db.creator.findUnique({where:{user_id:id}}));}};
const provider={configForClient:()=>({clientKey:'test_ck_fixture'}),lookup:async id=>providerRows.get(id)||null,confirm:async(key,o)=>{approvals++;const result={orderId:o.id,paymentKey:key,totalAmount:o.amount,balanceAmount:o.amount,currency:'KRW',method:'카드',status:'DONE',approvedAt:new Date().toISOString()};providerRows.set(o.id,result);return result;},cancel:async(key,reason,idem,amount)=>{cancels++;const id=idem.replace('shop-refund-',''),old=providerRows.get(id),r={...old,status:amount===old.totalAmount?'CANCELED':'PARTIAL_CANCELED',balanceAmount:old.totalAmount-amount};providerRows.set(id,r);if(uncertain){uncertain=false;throw Error('response lost');}return r;}};
const shop=new AiShopService(service,provider,{billingConfig:async()=>({customerKey:'synthetic-customer'})}),admin=new AiShopAdminController(service),code=c=>e=>e.getResponse?.().code===c;
async function create(extra={}){const r=await shop.create(member,{productId:product.id,version:product.version,termsVersion:AI_SHOP_TERMS,requestId:randomUUID(),...extra});if(!ids.includes(r.id))ids.push(r.id);return r;}
async function paid(){const o=await create();await shop.confirm(member,o.id,{orderId:o.id,amount:o.amount,paymentKey:'key-'+o.id});return o;}
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);for(const who of ['member','other']){const id=randomUUID();await db.member.create({data:{id,email:id+'@shop.test.invalid',name:'Shop QA',nickname:'Shop QA',preferred_username:id,password_hash:'unused',email_verified:true,status:'CONFIRMED'}});await db.creator.create({data:{user_id:id,handle:id,display_name:'Shop QA',is_active:true}});await db.aiPhotoGrant.create({data:{creator_user_id:id,reason:'격리 테스트 허용'}});if(who==='member')member=id;else other=id;}product=await admin.create({name:'검증용 10회',description:'격리 테스트 상품',amount:1000,quantity:10,validityDays:30,visible:true,onSale:true});productIds.push(product.id);});
after(async()=>{try{await db.aiShopUse.deleteMany({where:{creator_id:{in:[member,other].filter(Boolean)}}});await db.aiShopOrder.deleteMany({where:{creator_id:{in:[member,other].filter(Boolean)}}});await db.aiShopProduct.deleteMany({where:{id:{in:productIds}}});await db.platformAuditLog.deleteMany({where:{entity_id:{in:[...ids,...productIds]}}});await db.aiPhotoGrant.deleteMany({where:{creator_user_id:{in:[member,other].filter(Boolean)}}});await db.creator.deleteMany({where:{user_id:{in:[member,other].filter(Boolean)}}});await db.member.deleteMany({where:{id:{in:[member,other].filter(Boolean)}}});}finally{await db.$disconnect();await release?.();}});
test('catalog validation, optimistic version, server price and required consent',async()=>{await assert.rejects(admin.create({name:'x',description:'x',amount:1001,quantity:10,validityDays:30,visible:true,onSale:true}),code('INVALID_PRODUCT'));await assert.rejects(admin.update(product.id,{...product,version:0}),code('PRODUCT_CHANGED'));await assert.rejects(create({termsVersion:'wrong'}),code('PAYMENT_TERMS_REQUIRED'));await assert.rejects(create({version:0}),code('PRODUCT_CHANGED'));const o=await create({amount:1,quantity:999});assert.equal(o.amount,1000);assert.equal(o.quantity,10);await assert.rejects(shop.order(other,o.id),code('SHOP_ORDER_NOT_FOUND'));});
test('packs allow shorter promotions up to 90 days and reject edits beyond the limit',async()=>{
 const options={kind:'pack',name:'단건 기간 검증',description:'QA',amount:1000,quantity:10,visible:false,onSale:false};
 for(const validityDays of [91,365])await assert.rejects(admin.create({...options,validityDays}),code('INVALID_PRODUCT'));
 const promo=await admin.create({...options,validityDays:7});
 productIds.push(promo.id);assert.equal(promo.validityDays,7);
 await assert.rejects(admin.update(promo.id,{...options,version:promo.version,validityDays:91}),code('INVALID_PRODUCT'));
 assert.equal((await db.aiShopProduct.findUniqueOrThrow({where:{id:promo.id}})).validity_days,7);
});
test('duplicate order and duplicate confirmation grant exactly once; mismatch refused',async()=>{const key=randomUUID(),orders=await Promise.all([create({requestId:key}),create({requestId:key})]);assert.equal(orders[0].id,orders[1].id);const o=orders[0];await assert.rejects(shop.confirm(member,o.id,{orderId:o.id,amount:1,paymentKey:'key-'+o.id}),code('PAYMENT_MISMATCH'));const before=approvals;await shop.confirm(member,o.id,{orderId:o.id,amount:1000,paymentKey:'key-'+o.id});await shop.confirm(member,o.id,{orderId:o.id,amount:1000,paymentKey:'key-'+o.id});assert.equal(approvals,before+1);assert.equal(await db.platformOperationalEvent.count({where:{dedupe_key:'shop.order_paid:'+o.id}}),1);const paidRow=await shop.order(member,o.id);
 assert.equal(paidRow.remaining,10);
 assert.equal(paidRow.expires_at.getTime()-paidRow.paid_at.getTime(),product.validityDays*86400000,'one-time passes keep the purchased number of days');
 await assert.rejects(shop.confirm(member,o.id,{orderId:o.id,amount:1000,paymentKey:'different'}),code('PAYMENT_MISMATCH'));});
test('reservation/failure restoration are exactly once; no negative counts; refund waits for generation',async()=>{for(const o of await db.aiShopOrder.findMany({where:{creator_id:member,status:'paid'}}))await db.aiShopOrder.update({where:{id:o.id},data:{expires_at:new Date(0)}});const o=await paid(),initial=await paidPhotoCount(db,member),use=await reservePaidPhoto(db,member);assert.equal(await paidPhotoCount(db,member),initial-1);await assert.rejects(shop.refund(member,o.id),code('GENERATION_IN_PROGRESS'));await finishPaidPhoto(db,use.id,false);await finishPaidPhoto(db,use.id,false);assert.equal(await paidPhotoCount(db,member),initial);const uses=await Promise.all(Array.from({length:10},()=>reservePaidPhoto(db,member)));await assert.rejects(reservePaidPhoto(db,member),code('DAILY_LIMIT'));for(const u of uses)await finishPaidPhoto(db,u.id,true);assert.equal((await shop.order(member,o.id)).remaining,0);await assert.rejects(shop.refund(member,o.id),code('NO_REFUNDABLE_USES'));});
test('proportional refund freezes remaining and same identity recovers an uncertain cancellation',async()=>{const o=await paid(),use=await reservePaidPhoto(db,member);await finishPaidPhoto(db,use.id,true);uncertain=true;await assert.rejects(shop.refund(member,o.id),/response lost/);assert.equal((await shop.order(member,o.id)).status,'refunding');assert.equal(await paidPhotoCount(db,member),0);const before=cancels;const refunded=await shop.refund(member,o.id);assert.equal(cancels,before);assert.equal(refunded.refundAmount,900);assert.equal(refunded.remaining,0);assert.equal(refunded.status,'refunded');await shop.refund(member,o.id);assert.equal(cancels,before);});
test('a legacy 365-day pending order keeps its original purchase terms on retry and approval',async()=>{
 const termsVersion='2026-11-19.1',requestId=randomUUID();
 const old=await db.aiShopOrder.create({data:{creator_id:member,product_id:product.id,request_key:requestId,name:product.name,
  amount:product.amount,quantity:product.quantity,validity_days:365,terms:JSON.stringify({version:termsVersion,text:'기존 구매 조건'}),
  environment:'test',status:'pending'}});
 ids.push(old.id);
 await assert.rejects(create({termsVersion}),code('PAYMENT_TERMS_REQUIRED'),'old terms do not authorize a new order');
 assert.equal((await create({termsVersion,requestId})).id,old.id,'retry returns the original owned order');
 await assert.rejects(shop.create(other,{productId:product.id,version:product.version,termsVersion,requestId}));
 await shop.confirm(member,old.id,{orderId:old.id,amount:old.amount,paymentKey:'key-'+old.id});
 const paid=await shop.order(member,old.id);
 assert.equal(paid.terms,old.terms);assert.equal(paid.validity_days,365);
 assert.equal(paid.expires_at.getTime()-paid.paid_at.getTime(),365*86400000);
});
test('approval then local failure recovers without second provider charge',async()=>{const o=await create(),original=shop.apply.bind(shop),before=approvals;shop.apply=async()=>{throw Error('synthetic database failure');};try{await assert.rejects(shop.confirm(member,o.id,{orderId:o.id,amount:o.amount,paymentKey:'key-'+o.id}),/synthetic database/);}finally{shop.apply=original;}await shop.reconcile();assert.equal(approvals,before+1);assert.equal((await shop.order(member,o.id)).remaining,10);});
test('external cancellation freezes paid credits; forged callback cannot grant',async()=>{const o=await paid();await assert.rejects(shop.apply(o.id,{...providerRows.get(o.id),currency:'USD'}),code('PAYMENT_MISMATCH'));await shop.apply(o.id,{...providerRows.get(o.id),status:'CANCELED',balanceAmount:0});assert.equal((await shop.order(member,o.id)).status,'review');});
test('expired unused half-use balance is refundable at the purchased unit price in whole KRW',async t=>{
 const order=await paid();
 t.mock.timers.enable({apis:['Date'],now:(await shop.order(member,order.id)).expires_at});
 await db.aiShopOrder.update({where:{id:order.id},data:{remaining:9.5}});
 const result=await shop.refund(member,order.id);
 assert.equal(result.refundAmount,950);
 assert.equal(result.status,'refunded');
 assert.equal((await shop.order(member,order.id)).refund_quantity,9.5);
});
// 2026-11-21 user request: a paid order sends one X purchase conversion (hashed email, order id); a repeat confirm does not resend.
test('paid order sends the X purchase conversion once with a hashed email',async()=>{
 const realFetch=globalThis.fetch,sent=[];process.env.X_PIXEL_TOKEN='test-token';
 globalThis.fetch=async(url,init)=>{if(String(url).includes('ads-api.x.com')){sent.push({url,init});return {ok:true,status:200};}return realFetch(url,init);};
 try{
  const o=await paid();await new Promise(r=>setImmediate(r));
  assert.equal(sent.length,1);const body=JSON.parse(sent[0].init.body).conversions[0];
  assert.equal(sent[0].url,'https://ads-api.x.com/12/measurement/conversions/rjls2');assert.equal(sent[0].init.headers['X-Pixel-Token'],'test-token');
  assert.equal(body.event_id,'tw-rjls2-rjoi0');assert.equal(body.conversion_id,'shop-'+o.id);
  const email=(await db.member.findUnique({where:{id:member}})).email;
  assert.equal(body.identifiers[0].hashed_email,require('node:crypto').createHash('sha256').update(email.trim().toLowerCase()).digest('hex'));
  await shop.confirm(member,o.id,{orderId:o.id,amount:o.amount,paymentKey:'key-'+o.id});await new Promise(r=>setImmediate(r));
  assert.equal(sent.length,1,'already paid: no second conversion');
 }finally{globalThis.fetch=realFetch;delete process.env.X_PIXEL_TOKEN;}
});

test('archival keeps paid snapshots, blocks new sale, and permissions are independent',async()=>{const before=await db.aiShopOrder.findFirst({where:{creator_id:member,status:'paid'}});await admin.remove(product.id,{version:product.version});await assert.rejects(create(),code('PRODUCT_UNAVAILABLE'));assert.equal((await shop.order(member,before.id)).name,'검증용 10회');const {can}=require('../dist/src/platform/admin-permissions');assert.equal(can({role:'ADMIN',permissions:{advertising:{view:true,update:true}}},'shop','update'),false);assert.equal(can({role:'SUPER_ADMIN'},'shop','update'),true);});
// 2026-11-17 user decision: signed-out visitors browse the shop. The public list is the visible catalog only, without any member check.
test('public catalog lists only visible products and needs no member; the route has no session guard',async()=>{
 const hidden=await db.aiShopProduct.create({data:{name:'숨김 '+randomUUID().slice(0,6),description:'x',amount:2200,quantity:10,validity_days:30,visible:false,on_sale:true}});
 try{const list=await shop.publicCatalog();assert.ok(list.every(p=>p.visible),'only visible products');assert.equal(list.some(p=>p.id===hidden.id),false);
  const {AiShopWebhookController}=require('../dist/src/platform/ai-shop.controller'),{GUARDS_METADATA}=require('@nestjs/common/constants');
  assert.equal(Reflect.getMetadata(GUARDS_METADATA,AiShopWebhookController),undefined,'the public controller has no auth guard');
  const c=new AiShopWebhookController(service,{limit:async()=>{}},shop,{available:()=>false}),r=await c.publicCatalog();assert.equal(r.subscriptionsAvailable,false);assert.deepEqual(r.products.map(p=>p.id),list.map(p=>p.id));
 }finally{await db.aiShopProduct.delete({where:{id:hidden.id}});}
});


// 2026-12-02 user decision (re-confirmed 12-06): the console switch stops new PortOne card payments at once (on by default,
// production has been live since 2026-11-24). Off hides the card, refuses new card orders and payment windows; on restores.
test('PortOne card switch: on by default, off hides the card and refuses new card orders and windows, on again restores',async t=>{
 const {portOneCardEnabled,setPortOneCardEnabled,portOneCardKey}=require('../dist/src/platform/portone-shop'),started=new Date();
 const saved=await db.platformSetting.findUnique({where:{key:portOneCardKey}});await db.platformSetting.deleteMany({where:{key:portOneCardKey}});
 process.env.PORTONE_API_SECRET='fixture';t.mock.method(global,'fetch',async()=>Response.json({}));
 const own=await admin.create({name:'포트원 스위치 검증',description:'격리 테스트 상품',amount:1000,quantity:10,validityDays:30,visible:true,onSale:true});productIds.push(own.id);
 const order=()=>create({productId:own.id,version:own.version});
 const card=async()=>(await shop.publicCatalog()).find(p=>p.id===own.id).portOneCard,operator={id:randomUUID()};
 try{
  assert.equal((await portOneCardEnabled(db)).enabled,true,'on until an operator turns it off');
  assert.equal(await card(),true);
  const pending=await order();assert.equal((await db.aiShopOrder.findUniqueOrThrow({where:{id:pending.id}})).environment,'portone');
  await assert.rejects(setPortOneCardEnabled(db,operator,'off'),code('INVALID_INPUT'));
  assert.deepEqual(await setPortOneCardEnabled(db,operator,false),{enabled:false});
  assert.equal(await card(),false,'the catalogue stops offering the card');
  await assert.rejects(order(),code('CARD_PAYMENT_PAUSED'));
  await assert.rejects(shop.window(member,pending.id),code('CARD_PAYMENT_PAUSED'),'an order made before the stop cannot open a payment window');
  await setPortOneCardEnabled(db,operator,true);
  assert.equal(await card(),true);assert.equal((await shop.window(member,pending.id)).provider,'portone');
  assert.equal(await db.platformAuditLog.count({where:{action:'admin.portone_card_changed',entity_id:portOneCardKey,occurred_at:{gte:started}}}),2);
 }finally{delete process.env.PORTONE_API_SECRET;await db.platformSetting.deleteMany({where:{key:portOneCardKey}});if(saved)await db.platformSetting.create({data:saved});await db.platformAuditLog.deleteMany({where:{entity_id:portOneCardKey,occurred_at:{gte:started}}});}
});
