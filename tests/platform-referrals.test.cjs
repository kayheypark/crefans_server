require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-01 user decisions (docs/referral-design-20261101.md): the invitee's first live payment qualifies the direct inviter;
// 7 days later, if still unrefunded, the worker credits 100 withdrawable promotional beans (max 10 per KST month).
// A later refund claws it back; rewarded members may withdraw beans like creators.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source,/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {BeansService}=require('../dist/src/platform/beans.service'),{PlatformService}=require('../dist/src/platform/service'),{PlatformFinanceService}=require('../dist/src/platform/finance.service'),referrals=require('../dist/src/platform/referrals');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),ids=Array.from({length:6},()=>randomUUID()),[referrer,invitee,stranger,second,busy,third]=ids,pg=new Map();let release;
const settings={BEAN_LEDGER_ENABLED:'true',BEAN_LIVE_PAYMENTS_APPROVED:'true',BETA_MODE:'false'};
// The switch is a console setting (platform_settings referral.enabled); tests turn it on and restore the prior value afterwards.
const setSwitch=value=>db.platformSetting.upsert({where:{key:'referral.enabled'},create:{key:'referral.enabled',value},update:{value}});let priorSwitch;
const stub=key=>({configForClient:()=>({clientKey:key}),decrypt:x=>x,encrypt:x=>x,lookup:async id=>pg.get(id)||null,confirm:async(k,o)=>{const r={status:'DONE',currency:'KRW',totalAmount:o.amount,balanceAmount:o.amount,paymentKey:k,orderId:o.id,approvedAt:new Date().toISOString()};pg.set(o.id,r);return r;},cancel:async()=>({status:'PARTIAL_CANCELED'})});
function make(extra={},key='live_ck_synthetic'){const config=new ConfigService({...settings,...extra}),provider=stub(key),service=new PlatformService(db,undefined,config),finance=new PlatformFinanceService(service,provider,config,{transfer:async()=>({status:'paid'})});return new BeansService(service,finance,provider,{transfer:async()=>({status:'paid'})},config);}
const beans=make(),code=c=>e=>e.getResponse?.().code===c;
const buy=async(service,member,q=100)=>{const o=await service.createCharge(member,{quantity:q,requestId:randomUUID()});await service.confirm(member,o.id,{paymentKey:'synthetic-'+o.id,orderId:o.id,amount:o.amount});return o;};
const signupOf=member=>db.referralSignup.findUniqueOrThrow({where:{member_id:member}});
// Run the worker as if the hold had passed: due times move back instead of the clock moving forward, so lots are withdrawable now.
const grantDue=async()=>{await db.referralSignup.updateMany({where:{reward_status:'qualified'},data:{grant_due_at:new Date(Date.now()-1000)}});return referrals.grantDueReferralRewards(db,new ConfigService(settings),new Date());};
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
 priorSwitch=await db.platformSetting.findUnique({where:{key:'referral.enabled'}});await setSwitch(true);
 for(const id of ids)await db.member.create({data:{id,email:id+'@referral.invalid',name:'Referral fixture',nickname:'Referral fixture',preferred_username:id,email_verified:true}});});
after(async()=>{try{if(priorSwitch)await setSwitch(priorSwitch.value);else await db.platformSetting.deleteMany({where:{key:'referral.enabled'}});await db.creatorReceivable.deleteMany({where:{creator_id:{in:ids}}});await db.referralSignup.deleteMany({where:{OR:[{member_id:{in:ids}},{referrer_id:{in:ids}}]}});await db.referral.deleteMany({where:{member_id:{in:ids}}});}finally{await db.$disconnect();await release?.();}});

test('one referral row per member; its id is the code; self and unknown codes do not link',async()=>{
 const a=await referrals.ensureReferral(db,referrer),b=await referrals.ensureReferral(db,referrer);assert.equal(a.id,b.id);
 assert.equal(await referrals.findReferral(db,randomUUID()),null);assert.equal(await referrals.findReferral(db,'not-a-code'),null);
 assert.equal(await db.$transaction(tx=>referrals.linkReferralSignup(tx,a.id,referrer)),null,'self referral');
 const linked=await db.$transaction(tx=>referrals.linkReferralSignup(tx,a.id,invitee));assert.equal(linked.referrer_id,referrer);assert.equal(linked.reward_status,'pending');
 assert.deepEqual(await referrals.myReferral(db,referrer),{code:a.id,invited:1,rewarded:0,rewardBeans:0,rewardPerInvite:100,holdDays:7,monthlyCap:10,qualified:0});
 await setSwitch(false);try{await assert.rejects(referrals.myReferral(db,referrer),code('REFERRAL_DISABLED'));}finally{await setSwitch(true);}
});

test('test-key payments and a disabled switch never mint withdrawable beans',async()=>{
 await setSwitch(false);try{await buy(beans,invitee);}finally{await setSwitch(true);}assert.equal((await signupOf(invitee)).reward_status,'pending','switch off');
 await buy(make({},'test_ck_synthetic'),invitee);assert.equal((await signupOf(invitee)).reward_status,'pending','test payment');
});

test('a refund inside the 7-day hold cancels the qualification and the next live payment qualifies instead',async()=>{
 const refunded=await buy(beans,invitee);assert.equal((await signupOf(invitee)).reward_status,'qualified');
 await beans.refundCharge(invitee,refunded.id,{requestId:randomUUID()});assert.equal((await signupOf(invitee)).reward_status,'pending');
 assert.equal(await db.beanLot.count({where:{member_id:referrer,bucket:'earned-promotion'}}),0,'nothing credited');
});

const rewardLot=async(member,signupId)=>{const g=await db.beanPromotion.findUnique({where:{request_key:'referral-reward:'+signupId}});return g?db.beanLot.findMany({where:{member_id:member,grant_id:g.id}}):[];};
test('7 days after the first live payment the direct inviter gets 100 promotional beans for tips, not withdrawable (2026-11-01)',async()=>{
 const first=await buy(beans,invitee);await buy(beans,invitee);
 const q=await signupOf(invitee);assert.deepEqual([q.reward_status,q.reward_source_id],['qualified',first.id]);
 assert.equal(await referrals.grantDueReferralRewards(db,new ConfigService(settings),new Date()),0,'not before the hold ends');
 assert.equal(await grantDue(),1);assert.equal(await grantDue(),0,'once');
 const s=await signupOf(invitee);assert.deepEqual([s.reward_status,s.reward_quantity,s.reward_source,s.reward_source_id],['granted',100,'bean_charge',first.id]);
 const lots=await rewardLot(referrer,s.id);assert.equal(lots.length,1,'once');assert.deepEqual([lots[0].bucket,lots[0].available],['promotion',100]);assert.ok(lots[0].expires_at,'expires like other promotional beans');
 const w=await beans.wallet(referrer);assert.equal(w.withdrawableBeans,0,'not withdrawable');assert.equal(w.spendableBreakdown.promotion,100,'usable for tips');
 await assert.rejects(beans.studio(referrer),code('CREATOR_REQUIRED'),'bean payouts stay creator-only');
});

test('refunding the rewarding payment claws back what is left of the reward',async()=>{
 const s=await signupOf(invitee),charge=await db.beanCharge.findUniqueOrThrow({where:{id:s.reward_source_id}});
 await beans.refundCharge(invitee,charge.id,{requestId:randomUUID()});
 assert.equal((await signupOf(invitee)).reward_status,'clawed_back');const [lot]=await rewardLot(referrer,s.id);assert.deepEqual([lot.available,lot.frozen],[0,true]);
 assert.equal((await beans.wallet(referrer)).spendableBreakdown.promotion,0);
});

test('reward beans already used for tips are not reclaimed: no receivable, the company absorbs them',async()=>{
 const code2=(await referrals.ensureReferral(db,stranger)).id;await db.$transaction(tx=>referrals.linkReferralSignup(tx,code2,second));
 const o=await buy(beans,second);await grantDue();const s=await signupOf(second),[lot]=await rewardLot(stranger,s.id);
 await db.beanLot.update({where:{id:lot.id},data:{available:40}});// 60 beans already used for tips
 await db.$transaction(tx=>referrals.clawBackReferralReward(tx,'bean_charge',o.id));
 assert.equal((await signupOf(second)).reward_status,'clawed_back');
 assert.equal(await db.creatorReceivable.count({where:{creator_id:stranger,kind:'beans'}}),0,'no receivable');
 const [after]=await rewardLot(stranger,s.id);assert.deepEqual([after.available,after.frozen],[0,true]);
});

test('a disabled referrer forfeits a due reward so the queue keeps moving',async()=>{
 const owner=randomUUID(),friend=randomUUID();
 for(const id of [owner,friend])await db.member.create({data:{id,email:id+'@forfeit.invalid',name:'Forfeit fixture',nickname:'Forfeit fixture',preferred_username:id,email_verified:true}});
 try{
  const ref=await referrals.ensureReferral(db,owner);await db.$transaction(tx=>referrals.linkReferralSignup(tx,ref.id,friend));
  await buy(beans,friend);await db.member.update({where:{id:owner},data:{enabled:false}});
  await grantDue();const s=await signupOf(friend);assert.equal(s.reward_status,'forfeited');assert.equal((await rewardLot(owner,s.id)).length,0);
  assert.equal((await referrals.referralHistory(db,owner)).items[0].status,'forfeited');
  const forfeited=await require('../dist/src/platform/admin-referrals').adminReferrals(db,{status:'forfeited',pageSize:'100'});assert.ok(forfeited.items.some(i=>i.id===s.id));assert.ok(forfeited.summary.forfeited.count>=1);
 }finally{await db.member.update({where:{id:owner},data:{enabled:true}});await db.referralSignup.deleteMany({where:{OR:[{member_id:friend},{referrer_id:owner}]}});await db.referral.deleteMany({where:{member_id:{in:[owner,friend]}}});}
});

test('a valid referral link admits signup without an operator invite only while the switch is on',async()=>{
 const {PlatformAuthService}=require('../dist/src/platform/auth.service'),auth=new PlatformAuthService(db,{},{},new ConfigService({BETA_MODE:'true'}));
 const codeOf=(await referrals.ensureReferral(db,referrer)).id,email=randomUUID()+'@referral.invalid';
 assert.equal(await auth.assertInvitedOrReferred(email,codeOf),true);
 await assert.rejects(auth.assertInvitedOrReferred(email,randomUUID()),code('INVALID_REFERRAL'));
 await assert.rejects(auth.assertInvitedOrReferred(email,undefined),code('SIGNUP_INVITE_REQUIRED'),'no code: the invite rule stands');
 await setSwitch(false);try{await assert.rejects(auth.assertInvitedOrReferred(email,codeOf),code('SIGNUP_INVITE_REQUIRED'),'switch off: the invite rule stands');}finally{await setSwitch(true);}
});

test('at most 10 rewards per inviter per KST month; the rest are recorded as capped',async()=>{
 const codeOf=(await referrals.ensureReferral(db,busy)).id;
 for(let i=0;i<10;i++)await db.referralSignup.create({data:{referral_id:codeOf,referrer_id:busy,member_id:randomUUID(),reward_status:'granted',reward_quantity:100,rewarded_at:new Date()}});
 await db.$transaction(tx=>referrals.linkReferralSignup(tx,codeOf,third));await buy(beans,third);
 await grantDue();assert.equal((await signupOf(third)).reward_status,'capped');
 assert.equal(await db.beanLot.count({where:{member_id:busy,bucket:'earned-promotion'}}),0);
});

test('console: switch, list, member type filter and a link for any member',async()=>{
 const admin=require('../dist/src/platform/admin-referrals'),{adminMembers}=require('../dist/src/platform/admin-console');
 const operator={id:randomUUID()};await assert.rejects(admin.updateReferralSettings(db,operator,{enabled:'yes'}),code('INVALID_INPUT'));
 assert.equal((await admin.updateReferralSettings(db,operator,{enabled:false})).enabled,false);assert.equal((await admin.adminReferrals(db,{})).enabled,false);
 const log=await db.platformAuditLog.findFirst({where:{action:'admin.referral_settings_updated',entity_id:'referral.enabled'}});assert.ok(log,'audited');
 assert.equal((await admin.updateReferralSettings(db,operator,{enabled:true})).enabled,true);
 const list=await admin.adminReferrals(db,{status:'clawed_back',pageSize:'100'});assert.ok(list.items.every(i=>i.status==='clawed_back'));assert.ok(list.summary.clawed_back.count>=1);assert.ok(list.items.some(i=>i.referrer.id===stranger&&i.member.id===second));
 await assert.rejects(admin.adminReferrals(db,{status:'bogus'}),code('INVALID_QUERY'));
 const link=await admin.adminReferralLink(db,invitee);assert.equal(link.code,(await referrals.ensureReferral(db,invitee)).id);assert.match(link.link,/\/service\/signup\?ref=[0-9a-f-]{36}$/);
 await assert.rejects(admin.adminReferralLink(db,randomUUID()),code('MEMBER_NOT_FOUND'));
 await db.creator.create({data:{user_id:busy}});try{
  const creators=await adminMembers(db,{type:'creator',search:busy}),fans=await adminMembers(db,{type:'fan',search:busy});assert.equal(creators.items.length,1);assert.equal(fans.items.length,0);
  assert.equal((await adminMembers(db,{type:'fan',search:third})).items.length,1);await assert.rejects(adminMembers(db,{type:'admin'}),code('INVALID_QUERY'));
 }finally{await db.creator.deleteMany({where:{user_id:busy}});}
});

test('my invite history: masked emails only for invitees who agreed (2026-11-02), status filters, own rows only, no full email or ids',async()=>{
 const owner=randomUUID(),other=randomUUID(),people=[['카이팍크리에이터','pending','KaiPak@Naver.com',true],['minjun','qualified','minjun99@gmail.com',true],['jo','granted','jo@daum.net',false]].map(([nickname,status,email,agreed])=>({id:randomUUID(),nickname,status,email,agreed}));
 const all=[owner,other,...people.map(p=>p.id)];
 try{
  for(const id of all){const p=people.find(x=>x.id===id);await db.member.create({data:{id,email:p?id.slice(0,8)+'.'+p.email:id+'@history.invalid',name:'History fixture',nickname:p?.nickname||'History owner',preferred_username:id,email_verified:true}});if(p?.agreed)await db.memberConsent.create({data:{member_id:id,kind:referrals.REFERRAL_DISCLOSURE_KIND,document_snapshot:referrals.REFERRAL_DISCLOSURE}});}
  const ref=await referrals.ensureReferral(db,owner),otherRef=await referrals.ensureReferral(db,other);
  for(const [i,p] of people.entries())await db.referralSignup.create({data:{referral_id:ref.id,referrer_id:owner,member_id:p.id,reward_status:p.status,created_at:new Date(Date.now()-i*60000),...(p.status==='qualified'?{grant_due_at:new Date(Date.now()+86400000)}:{}),...(p.status==='granted'?{reward_quantity:100,rewarded_at:new Date()}:{})}});
  const outsider=randomUUID();all.push(outsider);await db.member.create({data:{id:outsider,email:outsider+'@history.invalid',name:'x',nickname:'outsider',preferred_username:outsider,email_verified:true}});
  await db.referralSignup.create({data:{referral_id:otherRef.id,referrer_id:other,member_id:outsider}});
  const h=await referrals.referralHistory(db,owner);
  assert.deepEqual(h.items.map(i=>i.name),[`${people[0].id.slice(0,2)}***@n***.com`,`${people[1].id.slice(0,2)}***@g***.com`,'가입한 회원'],'masked email with consent, nothing identifying without it');
  assert.deepEqual(h.items.map(i=>i.status),['joined','waiting','rewarded']);assert.deepEqual(h.summary,{invited:3,waiting:1,rewardBeans:100});
  assert.ok(h.items[1].dueAt&&!h.items[0].dueAt);assert.equal(h.items[2].rewardBeans,100);
  const text=JSON.stringify(h);for(const p of people){assert.ok(!text.includes(p.id),'invitee id hidden');assert.ok(!text.toLowerCase().includes(p.email.toLowerCase()),'full email hidden');assert.ok(!h.items.some(i=>i.name.includes(p.nickname)),'nickname no longer shown');}
  assert.ok(!text.includes('outsider'),'other referrers are isolated');
  assert.deepEqual((await referrals.referralHistory(db,owner,'waiting')).items.map(i=>i.name),[`${people[1].id.slice(0,2)}***@g***.com`]);
  await assert.rejects(referrals.referralHistory(db,owner,'everything'),code('INVALID_REFERRAL_STATUS'));
  await setSwitch(false);try{await assert.rejects(referrals.referralHistory(db,owner),code('REFERRAL_DISABLED'));}finally{await setSwitch(true);}
 }finally{await db.memberConsent.deleteMany({where:{member_id:{in:all}}});await db.referralSignup.deleteMany({where:{OR:[{member_id:{in:all}},{referrer_id:{in:all}}]}});await db.referral.deleteMany({where:{member_id:{in:all}}});await db.member.deleteMany({where:{id:{in:all}}});}
});

test('masked email keeps two characters, the first of the domain and the top-level domain',()=>{
 assert.equal(referrals.maskReferralEmail('AbCdef@Naver.com'),'ab***@n***.com');assert.equal(referrals.maskReferralEmail('a@b.co.kr'),'a***@b***.kr');assert.equal(referrals.maskReferralEmail('x@localhost'),'x***@l***');
});

test('operators exclude a waiting invite or take back what is left of a granted reward, with a reason; settled ones are refused',async()=>{
 // 2026-11-02 user decision: the referral card promises operator exclusion/reclaim; it must exist before the switch is turned on.
 const owner=randomUUID(),a=randomUUID(),b=randomUUID(),admin=randomUUID(),all=[owner,a,b];
 try{
  for(const id of all)await db.member.create({data:{id,email:id+'@revoke.invalid',name:'Revoke fixture',nickname:'Revoke fixture',preferred_username:id,email_verified:true}});
  const ref=await referrals.ensureReferral(db,owner);
  for(const id of[a,b])await db.referralSignup.create({data:{referral_id:ref.id,referrer_id:owner,member_id:id}});
  await buy(beans,b,100);const due=await signupOf(b);assert.equal(due.reward_status,'qualified');assert.equal(await grantDue(),1);
  await assert.rejects(referrals.revokeReferralReward(db,admin,(await signupOf(a)).id,{reason:''}),code('INVALID_INPUT'));
  assert.equal((await referrals.revokeReferralReward(db,admin,(await signupOf(a)).id,{reason:'같은 기기 다중 가입'})).message,'이 초대를 보상에서 제외했습니다.');
  assert.equal((await signupOf(a)).reward_status,'forfeited');
  const before=(await beans.wallet(owner)).accounts.find(x=>x.bucket==='promotion')?.balance;
  assert.equal((await referrals.revokeReferralReward(db,admin,(await signupOf(b)).id,{reason:'부정 결제 확인'})).message,'남은 보상 콩을 회수했습니다.');
  assert.equal((await signupOf(b)).reward_status,'clawed_back');assert.equal((await beans.wallet(owner)).accounts.find(x=>x.bucket==='promotion')?.balance,'0',`was ${before}`);
  for(const id of[a,b])await assert.rejects(referrals.revokeReferralReward(db,admin,(await signupOf(id)).id,{reason:'다시'}),code('REFERRAL_NOT_REVOCABLE'));
  await assert.rejects(referrals.revokeReferralReward(db,admin,randomUUID(),{reason:'없음'}),code('REFERRAL_NOT_FOUND'));
  const audits=await db.platformAuditLog.findMany({where:{action:'admin.referral_revoked',entity_id:{in:[(await signupOf(a)).id,(await signupOf(b)).id]}}});
  assert.equal(audits.length,2);
  assert.deepEqual([await signupOf(a),await signupOf(b)].map(r=>[r.revoke_reason,r.revoked_by]),[['같은 기기 다중 가입',admin],['부정 결제 확인',admin]],'reason and operator stay on the invite');
 }finally{await db.referralSignup.deleteMany({where:{OR:[{member_id:{in:all}},{referrer_id:{in:all}}]}});await db.referral.deleteMany({where:{member_id:{in:all}}});}
});

test('signing up through a referral link requires the disclosure agreement and records it; without it nothing is created',async()=>{
 // 2026-11-02 user decision: the referrer will see a masked email, so the invitee agrees on the referral signup screen.
 const {PlatformAuthService}=require('../dist/src/platform/auth.service'),{LegalDocumentsService}=require('../dist/src/platform/legal-documents'),{publishedCatalog}=require('./legal-fixture.cjs');
 const legal=new LegalDocumentsService();legal.catalog=publishedCatalog;const messages=[],emails=[];
 const auth=new PlatformAuthService(db,{limit:async()=>{}},{sendCode:async(email,value)=>messages.push({email,code:value})},new ConfigService({LOCAL_AUTH_SECRET:'test-only-'.repeat(8),SIGNUP_IDENTITY_MODE:'email-only',SIGNUP_INVITE_ONLY:'true'}),legal);
 const ref=await referrals.ensureReferral(db,referrer);
 const input=async()=>{const email=`ref-${randomUUID()}@example.invalid`;emails.push(email);await auth.requestCode(email,ref.id);const {proof}=await auth.verifyCode({email,code:messages.find(m=>m.email===email).code});return{email,emailProof:proof,password:'Referral-test-123!',nickname:'초대 가입',terms:true,privacy:true,marketing:false,ageAcknowledged:true,policyVersions:legal.signup().versions,referralCode:ref.id};};
 try{
  const refused=await input();
  for(const referralDisclosure of[undefined,false,'true'])await assert.rejects(auth.signup({...refused,referralDisclosure}),code('REFERRAL_DISCLOSURE_REQUIRED'));
  assert.equal(await db.member.count({where:{email:refused.email}}),0);
  const ok=await input();await auth.signup({...ok,referralDisclosure:true});
  const member=await db.member.findUniqueOrThrow({where:{email:ok.email}});
  assert.equal((await signupOf(member.id)).referrer_id,referrer);
  const consent=await db.memberConsent.findFirstOrThrow({where:{member_id:member.id,kind:referrals.REFERRAL_DISCLOSURE_KIND}});
  assert.equal(consent.document_snapshot.version,referrals.REFERRAL_DISCLOSURE.version);
  // 2026-11-02.2: the five items of a third-party provision consent (개인정보 보호법 제17조제2항).
  for(const item of['제공받는 자','목적','항목','보유·이용 기간','거부'])assert.ok(consent.document_snapshot.agreement.includes(item),item);assert.equal(consent.document_snapshot.version,'2026-11-02.2');assert.match(consent.document_snapshot.agreement,/이메일 일부/);
 }finally{const made=await db.member.findMany({where:{email:{in:emails}},select:{id:true}}),mids=made.map(m=>m.id);
  await db.referralSignup.deleteMany({where:{member_id:{in:mids}}});await db.memberConsent.deleteMany({where:{member_id:{in:mids}}});await db.accountPreference.deleteMany({where:{member_id:{in:mids}}});
  await db.beanAccount.deleteMany({where:{wallet:{owner_key:{in:mids.map(id=>'member:'+id)}}}}).catch(()=>{});await db.beanWallet.deleteMany({where:{owner_key:{in:mids.map(id=>'member:'+id)}}}).catch(()=>{});
  await db.member.deleteMany({where:{id:{in:mids}}});await db.signupChallenge.deleteMany({where:{email:{in:emails}}});}
});

test('invite lists and friend-invite records of purged members are deleted 5 years after purge, not before (2026-11-02)',async()=>{
 const {purgeWithdrawnMembers}=require('../dist/src/platform/member-purge');
 const [oldOne,recent,inviter]=[randomUUID(),randomUUID(),randomUUID()],all=[oldOne,recent,inviter],day=86400000;
 try{
  for(const [id,purged] of[[oldOne,new Date(Date.now()-(5*365+1)*day)],[recent,new Date(Date.now()-4*365*day)],[inviter,null]])
   await db.member.create({data:{id,email:id+'@retention.invalid',name:'x',nickname:'x',preferred_username:id,email_verified:true,...(purged?{enabled:false,withdrawn_at:new Date(purged.getTime()-31*day),purged_at:purged}:{})}});
  for(const id of[oldOne,recent])await db.signupInvite.create({data:{email:'invited-'+id+'@retention.invalid',member_id:id,used_at:new Date()}});
  const ref=await referrals.ensureReferral(db,inviter);await referrals.ensureReferral(db,oldOne);
  for(const id of[oldOne,recent])await db.referralSignup.create({data:{referral_id:ref.id,referrer_id:inviter,member_id:id}});
  await purgeWithdrawnMembers(db);
  assert.equal(await db.signupInvite.count({where:{member_id:oldOne}}),0);assert.equal(await db.referralSignup.count({where:{member_id:oldOne}}),0);assert.equal(await db.referral.count({where:{member_id:oldOne}}),0);
  assert.equal(await db.signupInvite.count({where:{member_id:recent}}),1,'kept until 5 years');assert.equal(await db.referralSignup.count({where:{member_id:recent}}),1);
  assert.equal(await db.referral.count({where:{member_id:inviter}}),1,'active members keep their invite code');
 }finally{await db.signupInvite.deleteMany({where:{member_id:{in:all}}});await db.referralSignup.deleteMany({where:{OR:[{member_id:{in:all}},{referrer_id:{in:all}}]}});await db.referral.deleteMany({where:{member_id:{in:all}}});await db.member.deleteMany({where:{id:{in:all}}});}
});
