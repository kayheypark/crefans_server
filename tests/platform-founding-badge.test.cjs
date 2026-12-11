require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after,afterEach}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source,/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {PlatformService}=require('../dist/src/platform/service'),{claimFoundingBadge,foundingBadgeVisible}=require('../dist/src/platform/founding-badge');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),ids=Array.from({length:18},()=>randomUUID()),config=new ConfigService({FOUNDING_BADGE_MEMBER_IDS:JSON.stringify(ids.slice(0,16))}),service=new PlatformService(db,undefined,config),code=c=>e=>e.getResponse?.().code===c;let release;
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(await db.member.count({where:{founding_badge_claimed_at:{not:null}}}),0);await db.member.createMany({data:ids.map(id=>({id,email:id+'@example.invalid',name:'Badge fixture',nickname:'Badge fixture',preferred_username:id,email_verified:true}))});});
afterEach(async()=>{await db.platformAuditLog.deleteMany({where:{entity_id:{in:ids}}});await db.member.updateMany({where:{id:{in:ids}},data:{founding_badge_claimed_at:null,founding_badge_visible:false,enabled:true,email_verified:true,withdrawn_at:null,suspended_at:null,suspended_until:null}});config.set('FOUNDING_BADGE_MEMBER_IDS',JSON.stringify(ids.slice(0,16)));});
after(async()=>{try{await db.creator.deleteMany({where:{user_id:{in:ids}}});await db.member.deleteMany({where:{id:{in:ids}}});}finally{await db.$disconnect();if(release)await release();}});
test('read never grants; click grants durable badge with one audit and repeat preserves receipt',async()=>{assert.equal((await service.foundingBadge(ids[0])).status,'available');assert.equal((await service.publicProfile(ids[0])).isFoundingMember,false);const receipt=await service.claimBadge(ids[0],{});assert.equal(receipt.status,'claimed');assert.equal(receipt.visible,true);assert.ok(receipt.claimedAt);assert.deepEqual(await service.claimBadge(ids[0],{}),receipt);assert.equal((await service.publicProfile(ids[0])).isFoundingMember,true);assert.equal(await db.platformAuditLog.count({where:{entity_id:ids[0],action:'event.founding_badge_claimed'}}),1);});
test('16 concurrent clicks and a fresh service retry keep one timestamp and audit',async()=>{const results=await Promise.all(Array.from({length:16},()=>service.claimBadge(ids[0],{})));for(const result of results)assert.deepEqual(result,results[0]);assert.deepEqual(await new PlatformService(db,undefined,config).claimBadge(ids[0],{}),results[0]);assert.equal(await db.platformAuditLog.count({where:{entity_id:ids[0],action:'event.founding_badge_claimed'}}),1);});
test('recipient and badge fields cannot be forged; inactive, suspended and unverified accounts denied',async()=>{for(const input of [{memberId:ids[1]},{visible:true},{claimedAt:'2026-11-03'},null,[]])await assert.rejects(service.claimBadge(ids[0],input),code('INVALID_EVENT_CLAIM'));for(const data of [{enabled:false},{email_verified:false},{withdrawn_at:new Date()},{suspended_at:new Date()}]){await db.member.update({where:{id:ids[0]},data});await assert.rejects(service.claimBadge(ids[0],{}),code('MEMBER_INACTIVE'));await db.member.update({where:{id:ids[0]},data:{enabled:true,email_verified:true,withdrawn_at:null,suspended_at:null}});}await assert.rejects(service.claimBadge(randomUUID(),{}),code('MEMBER_INACTIVE'));});
test('claim no longer requires a participant list',async()=>{config.set('FOUNDING_BADGE_MEMBER_IDS','[]');assert.equal((await service.claimBadge(ids[17],{})).status,'claimed');});
test('visibility requires ownership and persists across retries/removal from allowlist; public member and creator match',async()=>{await assert.rejects(service.badgeVisibility(ids[0],{visible:true}),code('BADGE_NOT_CLAIMED'));const first=await service.claimBadge(ids[0],{});await db.creator.create({data:{user_id:ids[0],display_name:'Badge fixture'}});for(const input of [{visible:'true'},{visible:false,memberId:ids[1]},null,{}])await assert.rejects(service.badgeVisibility(ids[0],input),code('INVALID_INPUT'));config.set('FOUNDING_BADGE_MEMBER_IDS','[]');const hidden=await service.badgeVisibility(ids[0],{visible:false});assert.equal(hidden.status,'claimed');assert.equal(hidden.claimedAt,first.claimedAt);assert.equal(hidden.visible,false);assert.equal((await service.publicProfile(ids[0])).isFoundingMember,false);assert.deepEqual(await service.claimBadge(ids[0],{}),hidden);const shown=await service.badgeVisibility(ids[0],{visible:true});assert.equal(shown.visible,true);assert.equal((await service.publicProfile(ids[0])).isFoundingMember,true);assert.equal((await service.publicProfile(ids[1])).isFoundingMember,false);await db.creator.deleteMany({where:{user_id:ids[0]}});});
test('all18 members can claim without a16-person ceiling',async()=>{const results=await Promise.all(ids.map(id=>service.claimBadge(id,{})));assert.ok(results.every(r=>r.status==='claimed'));assert.equal(await db.member.count({where:{id:{in:ids},founding_badge_claimed_at:{not:null}}}),18);});
test('audit failure rolls back receipt and visibility; a retry succeeds',async()=>{const failing={member:db.member,$transaction:(fn,opts)=>db.$transaction(tx=>fn(new Proxy(tx,{get(target,key){if(key==='platformAuditLog')return{create:async()=>{throw Error('test audit failure')}};return Reflect.get(target,key);}})),opts)};await assert.rejects(claimFoundingBadge(failing,ids[0],{}));assert.equal((await service.foundingBadge(ids[0])).status,'available');assert.equal((await service.publicProfile(ids[0])).isFoundingMember,false);assert.equal((await service.claimBadge(ids[0],{})).status,'claimed');});
test('visible preference alone cannot confer a badge; withdrawn accounts never show it',()=>{assert.equal(foundingBadgeVisible({enabled:true,founding_badge_visible:true}),false);assert.equal(foundingBadgeVisible({enabled:true,founding_badge_visible:true,founding_badge_claimed_at:new Date(),withdrawn_at:new Date()}),false);});

test('paid badge follows settled store orders and keeps its independent display preference',async()=>{
 const id=ids[0],other=ids[1];
 const status=()=>service.paidBadge(id);
 const publicBadge=async()=>(await service.publicProfile(id)).isPaidMember;
 try{
  assert.equal((await status()).status,'ineligible');
  await assert.rejects(service.paidVisibility(id,{visible:true}),code('BADGE_NOT_CLAIMED'));
  const order=await db.aiShopOrder.create({data:{creator_id:id,product_id:'fixture',name:'fixture',request_key:randomUUID(),quantity:1,validity_days:1,terms:'fixture',amount:2200,environment:'portone'}});
  const update=data=>db.aiShopOrder.update({where:{id:order.id},data});
  for(const data of [{status:'pending'},{status:'failed'},{status:'paid',paid_at:null},{paid_at:new Date(),environment:'admin'},{environment:'test'},{environment:'portone',amount:0}]){
   await update(data);assert.equal(await publicBadge(),false);
  }
  for(const environment of ['portone','bank','live']){
   await update({amount:2200,environment});assert.equal(await publicBadge(),true);
  }
  assert.equal((await service.paidBadge(other)).status,'ineligible');
  await service.claimBadge(id,{});
  await service.paidVisibility(id,{visible:false});
  assert.equal(await publicBadge(),false);assert.equal((await service.publicProfile(id)).isFoundingMember,true);
  await update({status:'refunded',refund_amount:2200});assert.equal((await status()).status,'ineligible');
  await update({refund_amount:1100});assert.equal((await status()).status,'claimed');assert.equal(await publicBadge(),false);
  await service.paidVisibility(id,{visible:true});assert.equal(await publicBadge(),true);
  await update({refund_amount:2200});
  const charge=await db.beanCharge.create({data:{member_id:id,request_key:randomUUID(),quantity:10,amount:1100,environment:'bank',expires_at:new Date(),paid_at:new Date(),status:'paid'}});
  assert.equal(await publicBadge(),true);
  await db.beanCharge.update({where:{id:charge.id},data:{refunded_amount:1100}});assert.equal(await publicBadge(),false);
 }finally{
  await db.aiShopOrder.deleteMany({where:{creator_id:id}});
  await db.beanCharge.deleteMany({where:{member_id:id}});
  await db.$executeRaw`DELETE FROM member_badge_preferences WHERE member_id=${id}`;
 }
});
