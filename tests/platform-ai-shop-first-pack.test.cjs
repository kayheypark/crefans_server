require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-08 첫구매 특가 상품: 2,200원에 10장+보너스 10장, 회원당 1회, 7일 안에는 미사용 구매분 1장 단가 환불(보너스 회수), 이후에는 전부 미사용일 때만 전액 환불.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const {AiShopService,AI_SHOP_TERMS,AI_SHOP_FIRST_TERMS,orderView}=require('../dist/src/platform/ai-shop');const {AiShopAdminController}=require('../dist/src/platform/ai-shop.controller');
let member,other,release,first;const providerRows=new Map(),ids=[],productIds=[];
const service={db,member:async id=>db.member.findUniqueOrThrow({where:{id}})};
const provider={configForClient:()=>({clientKey:'test_ck_fixture'}),lookup:async id=>providerRows.get(id)||null,
 confirm:async(key,o)=>{const r={orderId:o.id,paymentKey:key,totalAmount:o.amount,balanceAmount:o.amount,currency:'KRW',method:'카드',status:'DONE',approvedAt:new Date().toISOString()};providerRows.set(o.id,r);return r;},
 cancel:async(key,reason,idem,amount)=>{const id=idem.replace('shop-refund-',''),old=providerRows.get(id),r={...old,status:amount===old.totalAmount?'CANCELED':'PARTIAL_CANCELED',balanceAmount:old.totalAmount-amount};providerRows.set(id,r);return r;}};
const shop=new AiShopService(service,provider,{billingConfig:async()=>({customerKey:'synthetic-customer'})}),admin=new AiShopAdminController(service),code=c=>e=>e.getResponse?.().code===c;
async function buy(who=member,extra={}){const o=await shop.create(who,{productId:first.id,version:first.version,termsVersion:AI_SHOP_FIRST_TERMS,requestId:randomUUID(),...extra});ids.push(o.id);await shop.confirm(who,o.id,{orderId:o.id,amount:o.amount,paymentKey:'key-'+o.id});return db.aiShopOrder.findUniqueOrThrow({where:{id:o.id}});}
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
 for(const who of ['member','other']){const id=randomUUID();await db.member.create({data:{id,email:id+'@first-pack.test.invalid',name:'First QA',nickname:'First QA',preferred_username:id,password_hash:'unused',email_verified:true,status:'CONFIRMED'}});await db.creator.create({data:{user_id:id,handle:id,display_name:'First QA',is_active:true}});await db.aiPhotoGrant.create({data:{creator_user_id:id,reason:'격리 테스트 허용'}});if(who==='member')member=id;else other=id;}});
after(async()=>{try{const who=[member,other].filter(Boolean);await db.aiShopUse.deleteMany({where:{creator_id:{in:who}}});await db.aiShopOrder.deleteMany({where:{creator_id:{in:who}}});await db.aiShopProduct.deleteMany({where:{id:{in:productIds}}});await db.platformAuditLog.deleteMany({where:{entity_id:{in:[...ids,...productIds]}}});await db.aiPhotoGrant.deleteMany({where:{creator_user_id:{in:who}}});await db.creator.deleteMany({where:{user_id:{in:who}}});await db.member.deleteMany({where:{id:{in:who}}});}finally{await db.$disconnect();await release?.();}});

test('console: bonus only on packs, loss guard counts the bonus, product saves bonus and once-per-member',async()=>{
 const base={kind:'pack',name:'첫구매 특가 상품',description:'QA',amount:2200,quantity:10,validityDays:90,visible:true,onSale:true};
 await assert.rejects(admin.create({...base,kind:'subscription',validityDays:30,bonusQuantity:10}),code('INVALID_PRODUCT'));
 await assert.rejects(admin.create({...base,bonusQuantity:-1}),code('INVALID_PRODUCT'));
 await assert.rejects(admin.create({...base,oncePerMember:'yes'}),code('INVALID_PRODUCT'));
 await assert.rejects(admin.create({...base,bonusQuantity:13}),code('PRICE_BELOW_COST'),'2,200원/23장 = 95.6원 < 98원');
 first=await admin.create({...base,bonusQuantity:10,oncePerMember:true});productIds.push(first.id);
 assert.equal(first.bonusQuantity,10);assert.equal(first.oncePerMember,true);assert.equal(first.termsVersion,AI_SHOP_FIRST_TERMS);
 assert.equal(first.benefit,'AI 이용권 10장 + 보너스 10장');assert.match(first.terms,/7일 안에는 사용하지 않은 구매 이용권/);
});

test('one purchase per member: grants 20 credits, hides from the buyer, rejects a second order; others still see it',async()=>{
 await assert.rejects(shop.create(member,{productId:first.id,version:first.version,termsVersion:AI_SHOP_TERMS,requestId:randomUUID()}),code('PAYMENT_TERMS_REQUIRED'),'regular pack terms do not cover the first-pack refund rule');
 assert.ok((await shop.catalog(member)).some(p=>p.id===first.id));
 const o=await buy();
 assert.equal(o.remaining,20);assert.equal(o.bonus_quantity,10);assert.equal(JSON.parse(o.terms).version,AI_SHOP_FIRST_TERMS);
 assert.equal((await shop.catalog(member)).some(p=>p.id===first.id),false,'hidden after purchase');
 assert.ok((await shop.catalog(other)).some(p=>p.id===first.id),'another member still sees it');
 await assert.rejects(shop.create(member,{productId:first.id,version:first.version,termsVersion:AI_SHOP_FIRST_TERMS,requestId:randomUUID()}),code('FIRST_PACK_PURCHASED'));
 const view=orderView(o);assert.equal(view.benefit,'AI 이용권 10장 + 보너스 10장');assert.equal(view.refundableAmount,2200);assert.equal(view.refundDeadline.getTime(),o.paid_at.getTime()+7*86400000);
});

test('within 7 days: unused paid credits refund at 220원 and the remaining bonus is withdrawn',async()=>{
 const o=await db.aiShopOrder.findFirstOrThrow({where:{creator_id:member,product_id:first.id,status:'paid'}});
 await db.aiShopOrder.update({where:{id:o.id},data:{remaining:17}});// 3 paid credits used, 7 paid + 10 bonus left
 assert.equal(orderView(await db.aiShopOrder.findUniqueOrThrow({where:{id:o.id}})).refundableAmount,1540);
 const r=await shop.refund(member,o.id);
 assert.equal(r.status,'refunded');assert.equal(r.refundAmount,1540);
 const row=await db.aiShopOrder.findUniqueOrThrow({where:{id:o.id}});assert.equal(row.refund_quantity,17);assert.equal(row.remaining,0);
 assert.equal(providerRows.get(o.id).balanceAmount,660);
});

test('within 7 days with only bonus credits left nothing is refundable',async()=>{
 const o=await buy();// a refunded order does not count as the one purchase
 await db.aiShopOrder.update({where:{id:o.id},data:{remaining:8}});
 assert.equal(orderView(await db.aiShopOrder.findUniqueOrThrow({where:{id:o.id}})).refundableAmount,0);
 await assert.rejects(shop.refund(member,o.id),code('NO_REFUNDABLE_USES'));
 assert.equal((await db.aiShopOrder.findUniqueOrThrow({where:{id:o.id}})).status,'paid');
});

test('after 7 days: partly used is not refundable; fully unused refunds the whole amount',async t=>{
 const o=await db.aiShopOrder.findFirstOrThrow({where:{creator_id:member,product_id:first.id,status:'paid'}});
 t.mock.timers.enable({apis:['Date'],now:o.paid_at.getTime()+7*86400000+1000});
 await db.aiShopOrder.update({where:{id:o.id},data:{remaining:19.5}});
 assert.equal(orderView(await db.aiShopOrder.findUniqueOrThrow({where:{id:o.id}})).refundableAmount,0);
 await assert.rejects(shop.refund(member,o.id),code('FIRST_PACK_NOT_REFUNDABLE'));
 await db.aiShopOrder.update({where:{id:o.id},data:{remaining:20}});
 const r=await shop.refund(member,o.id);
 assert.equal(r.status,'refunded');assert.equal(r.refundAmount,2200);assert.equal(providerRows.get(o.id).status,'CANCELED');
});
