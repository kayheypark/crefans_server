require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-11 user decision: 프로모션콩 13개 → 네이버페이 포인트 1,000원, 쿠폰번호 수기 입력. 격리 e2e DB.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source,/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {BeansService}=require('../dist/src/platform/beans.service'),{PlatformService}=require('../dist/src/platform/service'),{PlatformFinanceService}=require('../dist/src/platform/finance.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),ids=[randomUUID(),randomUUID()],[fan,poor]=ids,adminId=randomUUID(),admin={id:adminId,is_active:true,role:'SUPER_ADMIN',user_sub:adminId},started=new Date();let release;
const config=new ConfigService({BEAN_LEDGER_ENABLED:'true',BEAN_LIVE_PAYMENTS_APPROVED:'true',BETA_MODE:'false'}),provider={configForClient:()=>({clientKey:'live_ck_synthetic'}),lookup:async()=>null},service=new PlatformService(db,undefined,config),finance=new PlatformFinanceService(service,provider,config,{}),beans=new BeansService(service,finance,provider,{},config),code=c=>e=>e.getResponse?.().code===c;
const promo=m=>db.beanLot.aggregate({_sum:{available:true},where:{member_id:m,bucket:'promotion'}}).then(r=>r._sum.available??0);
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);for(const id of ids)await db.member.create({data:{id,email:id+'@example.invalid',name:'Synthetic',nickname:'Synthetic',preferred_username:id,email_verified:true}});});
after(async()=>{try{
 const wallets=await db.beanWallet.findMany({where:{owner_key:{in:ids.map(id=>'member:'+id)}}}),accounts=await db.beanAccount.findMany({where:{wallet_id:{in:wallets.map(w=>w.id)}}});
 const movements=[...new Set((await db.beanEntry.findMany({where:{account_id:{in:accounts.map(a=>a.id)}}})).map(e=>e.movement_id))];
 const companyEntries=await db.beanEntry.findMany({where:{movement_id:{in:movements},account_id:{notIn:accounts.map(a=>a.id)}}});
 await db.$transaction(async tx=>{for(const e of companyEntries)await tx.beanAccount.update({where:{id:e.account_id},data:{balance:{decrement:e.delta}}});await tx.beanEntry.deleteMany({where:{movement_id:{in:movements}}});await tx.beanMovement.deleteMany({where:{id:{in:movements}}});});
 await db.beanExchange.deleteMany({where:{member_id:{in:ids}}});await db.beanLot.deleteMany({where:{member_id:{in:ids}}});await db.beanPromotion.deleteMany({where:{member_id:{in:ids}}});await db.beanAccount.deleteMany({where:{wallet_id:{in:wallets.map(w=>w.id)}}});await db.beanWallet.deleteMany({where:{id:{in:wallets.map(w=>w.id)}}});
 await db.memberNotification.deleteMany({where:{member_id:{in:ids}}});await db.memberNotice.deleteMany({where:{member_id:{in:ids}}});await db.platformAuditLog.deleteMany({where:{occurred_at:{gte:started},action:{in:['admin.bean_exchange_fulfilled','admin.bean_exchange_rejected']}}});
 await db.memberPhone.deleteMany({where:{member_id:{in:ids}}});await db.member.deleteMany({where:{id:{in:ids}}});
}finally{await db.$disconnect();await release?.();}});
test('event beans → Naver Pay points: repeatable within balance, reject returns beans, coupon shown only after fulfilment',async()=>{
 const reason='가'.repeat(499)+'끝';
 const grant={memberId:fan,quantity:20,requestId:randomUUID(),reason,showReasonToMember:true};
 await beans.grant(admin,grant);
 await beans.grant(admin,grant);
 assert.deepEqual(await db.memberNotification.findMany({where:{member_id:fan,type:'bean-promotion'},select:{text:true,path:true,read_at:true}}),[{text:`운영자가 프로모션콩 20개를 보냈어요.\n지급 사유: ${reason}`,path:'/beans',read_at:null}]);
 await beans.grant(admin,{memberId:poor,quantity:12,requestId:randomUUID(),reason:'Synthetic event'});
 assert.equal((await db.memberNotification.findFirstOrThrow({where:{member_id:poor,type:'bean-promotion'}})).text,'운영자가 프로모션콩 12개를 보냈어요.');
 assert.equal((await beans.exchangeStatus(fan)).promotionBeans,20);
 await assert.rejects(beans.requestExchange(fan,{requestId:randomUUID()}),code('IDENTITY_REQUIRED'));
 for(const id of ids)await db.member.update({where:{id},data:{identity_hash:id.replace(/-/g,'').repeat(2)}});
 await assert.rejects(beans.requestExchange(fan,{requestId:randomUUID()}),code('PHONE_REQUIRED'));
 for(const id of ids)await db.memberPhone.create({data:{member_id:id,phone_hash:id.replace(/-/g,'').repeat(2),phone_encrypted:'synthetic',last_four:'0000'}});
 await assert.rejects(beans.requestExchange(fan,{pointWon:1,requestId:randomUUID()}),code('INVALID_DENOMINATION'));
 await assert.rejects(beans.requestExchange(poor,{requestId:randomUUID()}),code('INSUFFICIENT_BEANS'),'12 event beans are not enough');
 const key=randomUUID(),first=await beans.requestExchange(fan,{requestId:key});assert.equal(first.status,'requested');assert.equal(first.couponCode,null);assert.equal(await promo(fan),7);
 assert.equal((await beans.requestExchange(fan,{requestId:key})).id,first.id,'same request is idempotent');
 await assert.rejects(beans.requestExchange(fan,{requestId:randomUUID()}),code('INSUFFICIENT_BEANS'),'remaining balance is 7');
 await beans.rejectExchange(admin,first.id,{reason:'Synthetic'});assert.equal(await promo(fan),20,'rejected beans go back');
 await assert.rejects(beans.fulfillExchange(admin,first.id,{couponCode:'X'}),code('BEAN_EXCHANGE_DONE'));
 await beans.grant(admin,{memberId:fan,quantity:110,requestId:randomUUID(),reason:'Synthetic exchange'});
 const again=await beans.requestExchange(fan,{pointWon:10000,requestId:randomUUID()});
 assert.equal(again.quantity,130);assert.equal(again.pointWon,10000);assert.equal(await promo(fan),0);
 await assert.rejects(beans.fulfillExchange({...admin,role:'ADMIN',permissions:{beans:{view:true}}},again.id,{couponCode:'X'}),code('ADMIN_PERMISSION_REQUIRED'));
 await assert.rejects(beans.fulfillExchange(admin,again.id,{couponCode:'EARLY'}),code('BEAN_EXCHANGE_NOT_READY'));
 assert.equal((await beans.exchangeStatus(fan)).exchanges[0].couponCode,null);
 // Preserve the fixture's request order while moving both requests beyond the waiting period.
 for(const [row,days] of [[first,15],[again,14]])await db.beanExchange.update({where:{id:row.id},data:{created_at:new Date(Date.now()-days*86400000)}});
 const done=await beans.fulfillExchange(admin,again.id,{couponCode:'SYNTH-COUPON-0001'});assert.equal(done.couponCode,'SYNTH-COUPON-0001');
 const mine=await beans.exchangeStatus(fan);assert.equal(mine.used,false);assert.equal(mine.exchanges[0].couponCode,'SYNTH-COUPON-0001');assert.equal(mine.exchanges[1].status,'rejected');
 assert.equal((await beans.adminExchanges(admin,'fulfilled')).items.filter(i=>i.memberId===fan).length,1);
 assert.equal(await db.memberNotification.count({where:{member_id:fan,type:'bean-expiry'}}),2,'reject and fulfil each notify the member');
 // A pending or fulfilled row created under the previous cap must not prevent another exchange.
 await db.beanExchange.update({where:{id:again.id},data:{active_key:fan}});
 await beans.grant(admin,{memberId:fan,quantity:39,requestId:randomUUID(),reason:'Synthetic repeat'});
 const retryKey=randomUUID();
 const [a,b]=await Promise.all([1,2].map(()=>beans.requestExchange(fan,{requestId:retryKey})));
 assert.equal(a.id,b.id);assert.equal(await promo(fan),26);
 const next=await beans.requestExchange(fan,{requestId:randomUUID(),pointWon:2000});
 assert.notEqual(next.id,a.id);assert.equal(await promo(fan),0);
 await assert.rejects(beans.requestExchange(fan,{requestId:randomUUID()}),code('INSUFFICIENT_BEANS'));
 const ledger=await beans.reconcileLedger(),mineAccounts=(await db.beanAccount.findMany({where:{wallet:{owner_key:{in:ids.map(id=>'member:'+id)}}}})).map(a=>a.id),mineMoves=(await db.beanMovement.findMany({where:{reference_id:{in:[first.id,again.id]}}})).map(m=>m.id);
 assert.equal(mineMoves.length,3,'request, reject, request');assert.deepEqual(ledger.lots.filter(id=>mineAccounts.includes(id)),[],'member lots match accounts');assert.deepEqual(ledger.accounts.filter(id=>mineAccounts.includes(id)),[]);assert.deepEqual(ledger.movements.filter(id=>mineMoves.includes(id)),[],'each movement nets to zero');
});

test('exchange delivery follows the KST calendar at the original time',()=>{
 const {exchangeAvailableAt}=require('../dist/src/platform/bean-exchange');
 for(const [from,to] of [
  ['2026-12-11','2026-12-14'],['2026-12-12','2026-12-14'],
  ['2026-12-24','2026-12-28'],['2026-12-31','2027-01-04'],
  ['2027-02-05','2027-02-10'],['2027-03-02','2027-03-03'],
 ])for(const time of ['00:01:02','18:46:00','23:59:59']){
  const kst=date=>new Date(date+'T'+time+'+09:00');
  assert.equal(+exchangeAvailableAt(kst(from)),+kst(to));
 }
 assert.equal(exchangeAvailableAt(new Date('2027-12-31T00:01:00+09:00')),null);
});
