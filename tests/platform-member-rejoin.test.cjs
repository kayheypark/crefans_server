// 2026-11-24 user decision (탈퇴한 사람 재가입 허용): the same email / phone / CI signs up again as a NEW account; the withdrawn
// account keeps its data (released_* hold the original values), its handle stays reserved, active accounts still block the values,
// and one-time rewards (100콩 event, ad-consent 10콩) plus today's free AI photo tries do not reset by withdrawing and rejoining.
require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const {digest}=require('../dist/src/auth/local/credentials');
const {LegalDocumentsService}=require('../dist/src/platform/legal-documents'),{publishedCatalog}=require('./legal-fixture.cjs');
const {PlatformAuthService}=require('../dist/src/platform/auth.service'),{PlatformService}=require('../dist/src/platform/service');
const {PhoneVerificationService}=require('../dist/src/platform/phone-verification');
const {BeansService}=require('../dist/src/platform/beans.service'),{PlatformFinanceService}=require('../dist/src/platform/finance.service'),{BankTransferService}=require('../dist/src/platform/bank-transfer');
const {marketingRewardEligible,grantMarketingReward,marketingRewardKey}=require('../dist/src/platform/marketing-reward');
const {aiPhotoUsageId}=require('../dist/src/platform/ai-photo-grants');
const {eraseMember}=require('../dist/src/platform/moderation');
const {adminMembers}=require('../dist/src/platform/admin-console');
const code=c=>e=>e.getResponse?.().code===c,tag=randomBytes(4).toString('hex'),emails=[],messages=[],sms=new Set();
const legal=new LegalDocumentsService();legal.catalog=publishedCatalog;
const limiter={limit:async()=>{}},mail={sendCode:async(email,value)=>messages.push({email,code:value})};
const base={LOCAL_AUTH_SECRET:'rejoin-test-'.repeat(6),OCTOMO_API_KEY:'test-octomo-key',BEAN_LEDGER_ENABLED:'true'};
const config=new ConfigService({...base,SIGNUP_IDENTITY_MODE:'email-only'}),passConfig=new ConfigService({...base,OCTOMO_API_KEY:'',SIGNUP_IDENTITY_MODE:'pass'});
const service=new PlatformService(db,undefined,config),phones=new PhoneVerificationService(service,config,limiter);
phones.fetcher=async(u,init)=>{const body=JSON.parse(init.body);return{ok:true,json:async()=>({exists:sms.has(body.mobileNum+':'+body.text)})};};
const auth=new PlatformAuthService(db,limiter,mail,config,legal,phones),passAuth=new PlatformAuthService(db,limiter,mail,passConfig,legal);
const provider={configForClient:()=>({clientKey:'test_ck_x'}),encrypt:x=>x,decrypt:x=>x};
const transfers=new BankTransferService(service,provider,config),finance=new PlatformFinanceService(service,provider,config,{}),beans=new BeansService(service,finance,provider,{},config,transfers,phones);
const EVENT_KEY=id=>'event:promotion-beans-v1:'+digest(id);
let release;

async function emailProof(client,email){await client.requestCode(email);const {proof}=await client.verifyCode({email,code:messages.filter(m=>m.email===email).pop().code});return proof;}
async function phoneProof(email,proof,phone){const s=await phones.signupStart(email,{emailProof:proof,phone});sms.add(phone+':'+s.code);return(await phones.signupConfirm(email,{emailProof:proof,phone})).proof;}
const form=(email,proof,extra={})=>({email,emailProof:proof,password:'Rejoin-test-123!',nickname:'재가입 '+tag,terms:true,privacy:true,marketing:false,ageAcknowledged:true,policyVersions:legal.signup().versions,...extra});
async function signupWithPhone(email,phone){emails.push(email);const proof=await emailProof(auth,email);const pp=await phoneProof(email,proof,phone);await auth.signup(form(email,proof,{phone,phoneProof:pp}));return db.member.findUniqueOrThrow({where:{email}});}
async function passProof(identity){const token=randomBytes(24).toString('base64url');await db.identityProof.create({data:{token_hash:digest(token),provider_reference:'rejoin-'+randomUUID(),attempt_id:randomUUID(),identity_hash:identity,verified_name:'재가입검증',adult_verified:true,purpose:'signup',expires_at:new Date(Date.now()+1800000)}});return token;}
async function signupWithCi(email,identity){emails.push(email);const proof=await emailProof(passAuth,email);await passAuth.signup(form(email,proof,{identityProof:await passProof(identity)}));return db.member.findUniqueOrThrow({where:{email}});}
const withdraw=id=>db.$transaction(tx=>service.closeAccount(tx,id),{isolationLevel:'ReadCommitted'});
async function memberIds(){return(await db.member.findMany({where:{OR:[{email:{in:emails}},{released_email:{in:emails}},{nickname:'재가입 '+tag},{preferred_username:{in:['legacy'+tag,'done'+tag]}}]},select:{id:true}})).map(m=>m.id);}

before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);});
after(async()=>{try{const ids=await memberIds();
 await db.beanPromotion.deleteMany({where:{member_id:{in:ids}}});await db.authRateBucket.deleteMany({where:{id:{in:ids.map(id=>aiPhotoUsageId(id))}}});
 await db.memberPhone.deleteMany({where:{member_id:{in:ids}}});await db.phoneVerification.deleteMany({where:{member_id:{in:ids}}});await db.identityProof.deleteMany({where:{provider_reference:{startsWith:'rejoin-'}}});
 for(const t of ['memberConsent','accountPreference','memberEntrySource','memberSession'])await db[t].deleteMany({where:{member_id:{in:ids}}});
 const wallets=(await db.beanWallet.findMany({where:{owner_key:{in:ids.map(id=>'member:'+id)}},select:{id:true}})).map(w=>w.id);await db.beanAccount.deleteMany({where:{wallet_id:{in:wallets}}});await db.beanWallet.deleteMany({where:{id:{in:wallets}}});
 await db.moderationAction.deleteMany({where:{target_id:{in:ids}}});await db.platformAuditLog.deleteMany({where:{entity_id:{in:ids}}});await db.retiredHandle.deleteMany({where:{handle:'legacy'+tag}});
 await db.member.deleteMany({where:{id:{in:ids}}});await db.signupChallenge.deleteMany({where:{email:{in:emails}}});
}finally{await db.$disconnect();await release?.();}});

test('email + phone: withdrawal frees both, the same values sign up as a new account, originals kept, active holders still blocked',async()=>{
 const email=`rejoin-${tag}@rejoin.test.invalid`,phone='0104'+String(Date.now()).slice(-7);
 const first=await signupWithPhone(email,phone),hash=phones.hash(phone);
 await assert.rejects(auth.requestCode(email),code('EMAIL_IN_USE'),'an active account still holds the email');
 const otherEmail=`other-${tag}@rejoin.test.invalid`;emails.push(otherEmail);const otherProof=await emailProof(auth,otherEmail);
 await assert.rejects(phones.signupStart(otherEmail,{emailProof:otherProof,phone}),code('PHONE_IN_USE'),'an active account still holds the number');
 // Today's free AI photo tries used by the first account.
 await db.authRateBucket.create({data:{id:aiPhotoUsageId(first.id),count:7,expires_at:new Date(Date.now()+86400000)}});
 await withdraw(first.id);
 const gone=await db.member.findUniqueOrThrow({where:{id:first.id}});
 assert.deepEqual([gone.email,gone.released_email,gone.enabled,!!gone.withdrawn_at,gone.preferred_username,gone.purged_at],[`withdrawn-${first.id}@deleted.invalid`,email,false,true,first.preferred_username,null],'unique email freed, original kept, handle and flags unchanged');
 const gonePhone=await db.memberPhone.findUniqueOrThrow({where:{member_id:first.id}});assert.equal(gonePhone.released_phone_hash,hash);assert.notEqual(gonePhone.phone_hash,hash);
 assert.equal((await db.member.findUnique({where:{email}})),null,'no account holds the email now');

 const again=await signupWithPhone(email,phone);
 assert.notEqual(again.id,first.id,'a new account, not the withdrawn one');assert.notEqual(again.preferred_username,first.preferred_username,'new handle');
 assert.equal(again.rejoined_from,first.id,'linked to the first withdrawn account');assert.equal(again.enabled,true);
 assert.equal((await db.memberPhone.findUniqueOrThrow({where:{member_id:again.id}})).phone_hash,hash,'the number is bound to the new account');
 assert.equal((await db.member.findUniqueOrThrow({where:{id:first.id}})).released_email,email,'the withdrawn account still keeps its original email');
 assert.equal((await db.authRateBucket.findUniqueOrThrow({where:{id:aiPhotoUsageId(again.id)}})).count,7,'today\'s used free tries carry over');
 assert.ok(await db.platformAuditLog.findFirst({where:{action:'member.rejoined',entity_id:again.id}}));
 await assert.rejects(auth.requestCode(email),code('EMAIL_IN_USE'),'the new active account blocks the email again');
 await assert.rejects(phones.signupStart(otherEmail,{emailProof:otherProof,phone}),code('PHONE_IN_USE'),'and the number');

 // Console: both rows are told apart; searching the original email or number finds the withdrawn one too.
 const listed=(await adminMembers(db,{search:email},x=>phones.hash(x))).items;
 assert.deepEqual(listed.map(m=>m.id).sort(),[first.id,again.id].sort());
 const old=listed.find(m=>m.id===first.id),now=listed.find(m=>m.id===again.id);
 assert.equal(old.released_email,email);assert.ok(old.withdrawn_at);assert.equal(now.rejoined_from,first.id);assert.equal(now.withdrawn_at,null);
 assert.deepEqual((await adminMembers(db,{search:phone},x=>phones.hash(x))).items.map(m=>m.id).sort(),[first.id,again.id].sort(),'number search finds both');
});

test('one-time rewards are once per person: 100콩 event and ad-consent 10콩 of an earlier account are not paid again',async()=>{
 const email=`reward-${tag}@rejoin.test.invalid`,phone='0105'+String(Date.now()).slice(-7);
 const first=await signupWithPhone(email,phone);
 await db.beanPromotion.createMany({data:[{request_key:EVENT_KEY(first.id),member_id:first.id,quantity:100,reason:'test',actor_id:'system:event:promotion-beans-v1'},{request_key:marketingRewardKey(first.id),member_id:first.id,quantity:10,reason:'test',actor_id:'system:marketing-consent-reward:v1'}]});
 await withdraw(first.id);
 // Rejoins with a different email but the same number: still the same person.
 const second=await signupWithPhone(`reward2-${tag}@rejoin.test.invalid`,phone);
 assert.equal(second.rejoined_from,first.id);
 assert.equal((await beans.promotionEvent(second.id)).status,'ineligible','100콩 already received by the earlier account');
 assert.equal(await marketingRewardEligible(db,second.id),false);
 assert.equal(await db.$transaction(tx=>grantMarketingReward(tx,second.id,randomUUID())),null,'the ad-consent reward is skipped');
 // Withdraws again and rejoins with the first email: the chain still reaches the first account.
 await withdraw(second.id);
 const third=await signupWithPhone(email,'0106'+String(Date.now()).slice(-7));
 assert.equal(third.rejoined_from,first.id,'linked to the first account of the person');
 assert.equal((await beans.promotionEvent(third.id)).status,'ineligible');
 // Contrast: an unrelated new member is still eligible.
 const fresh=await signupWithPhone(`fresh-${tag}@rejoin.test.invalid`,'0107'+String(Date.now()).slice(-7));
 assert.equal(fresh.rejoined_from,null);assert.notEqual((await beans.promotionEvent(fresh.id)).status,'ineligible');assert.equal(await marketingRewardEligible(db,fresh.id),true);
});

test('CI (PASS): an active holder gets 409 IDENTITY_IN_USE (no server error); after withdrawal the same CI signs up again only with its earlier email',async()=>{
 const ci=randomBytes(32).toString('hex');
 const first=await signupWithCi(`ci-${tag}@rejoin.test.invalid`,ci);assert.equal(first.identity_hash,ci);
 const dupEmail=`ci-dup-${tag}@rejoin.test.invalid`;emails.push(dupEmail);const dupProof=await emailProof(passAuth,dupEmail);
 await assert.rejects(passAuth.signup(form(dupEmail,dupProof,{identityProof:await passProof(ci)})),code('IDENTITY_IN_USE'));
 await withdraw(first.id);
 const gone=await db.member.findUniqueOrThrow({where:{id:first.id}});assert.deepEqual([gone.identity_hash,gone.released_identity_hash],[null,ci]);
 // 2026-12-12: one person, one email — a different email with the same CI is refused, the earlier email rejoins.
 const other=`ci-new-${tag}@rejoin.test.invalid`;emails.push(other);const otherProof=await emailProof(passAuth,other);
 await assert.rejects(passAuth.signup(form(other,otherProof,{identityProof:await passProof(ci)})),code('IDENTITY_EMAIL_LOCKED'));
 assert.equal(await db.member.count({where:{email:other}}),0,'no account created for the other email');
 const again=await signupWithCi(`ci-${tag}@rejoin.test.invalid`,ci);
 assert.notEqual(again.id,first.id);assert.equal(again.identity_hash,ci);assert.equal(again.rejoined_from,first.id,'matched by CI');
});

test('members who withdrew before this release: the migration backfill frees them the same way; an erased member is already free',async()=>{
 const old=randomUUID(),email=`legacy-${tag}@rejoin.test.invalid`,ci=randomBytes(32).toString('hex'),phoneHash=phones.hash('01080001234');emails.push(email);
 await db.member.create({data:{id:old,email,name:'',nickname:'예전 탈퇴',preferred_username:'legacy'+tag,email_verified:true,enabled:false,withdrawn_at:new Date(Date.now()-5*86400000),identity_hash:ci}});
 await db.memberPhone.create({data:{member_id:old,phone_hash:phoneHash}});
 await assert.rejects(auth.requestCode(email),code('EMAIL_IN_USE'),'before the backfill the old row holds the email (contrast)');
 // An account already released (by withdrawal after this release) must keep its kept originals when the SQL runs again.
 const done=randomUUID();await db.member.create({data:{id:done,email:`withdrawn-${done}@deleted.invalid`,released_email:`done-${tag}@rejoin.test.invalid`,released_identity_hash:'d'.repeat(64),name:'',nickname:'풀린 탈퇴',preferred_username:'done'+tag,email_verified:true,enabled:false,withdrawn_at:new Date()}});emails.push(`done-${tag}@rejoin.test.invalid`);
 const sql=require('fs').readFileSync('prisma/migrations/20261124160000_member_rejoin/migration.sql','utf8').replace(/--.*$/gm,'').split(';').map(s=>s.trim()).filter(s=>/^UPDATE/.test(s));
 assert.equal(sql.length,2);for(const s of sql)await db.$executeRawUnsafe(s);
 const row=await db.member.findUniqueOrThrow({where:{id:old}});assert.deepEqual([row.email,row.released_email,row.identity_hash,row.released_identity_hash],[`withdrawn-${old}@deleted.invalid`,email,null,ci]);
 const kept=await db.member.findUniqueOrThrow({where:{id:done}});assert.deepEqual([kept.released_email,kept.released_identity_hash],[`done-${tag}@rejoin.test.invalid`,'d'.repeat(64)],'re-running the backfill never clears kept values');
 const ph=await db.memberPhone.findUniqueOrThrow({where:{member_id:old}});assert.equal(ph.released_phone_hash,phoneHash);assert.notEqual(ph.phone_hash,phoneHash);
 const proof=await emailProof(auth,email);assert.ok(proof,'the email can request a signup code again');
 // Console erase of a withdrawn member: typed original email still confirms, and the kept originals are cleared with the rest.
 await eraseMember(service,{id:randomUUID()},old,{reason:'테스트 정리',confirmEmail:email});
 const erased=await db.member.findUniqueOrThrow({where:{id:old}});assert.deepEqual([erased.released_email,erased.released_identity_hash,!!erased.purged_at],[null,null,true]);
 assert.equal(await db.memberPhone.findUnique({where:{member_id:old}}),null);
});

// 2026-11-24 user decision: withdrawing and signing up again does not escape a restriction. The new account takes over the
// person's active restriction at signup (expiry included; indefinite stays indefinite) and, like any suspended account, cannot sign
// in (ACCOUNT_SUSPENDED); expired restrictions are not carried over.
test('restriction carry-over: active (dated or indefinite) is inherited and blocks login, expired is not, the console sees the source',async()=>{
 const {LocalMemberService}=require('../dist/src/auth/local/local-member.service');
 const local=new LocalMemberService(db,new ConfigService({AUTH_PROVIDER:'local',LOCAL_AUTH_SECRET:'h'.repeat(64)}),{sendCode:async()=>{}});
 const n=()=>'0108'+String(Date.now()).slice(-7);
 // Dated restriction (7 days): same email rejoins → same end, login refused.
 const until=new Date(Date.now()+7*86400000),email=`susp-${tag}@rejoin.test.invalid`;
 const a=await signupWithPhone(email,n());await db.member.update({where:{id:a.id},data:{suspended_at:new Date(),suspended_until:until,suspension_reason:'스팸 게시'}});
 await withdraw(a.id);
 const a2=await signupWithPhone(email,n());
 assert.equal(a2.rejoined_from,a.id);assert.equal(a2.suspended_until?.getTime(),until.getTime(),'same end time');assert.ok(a2.suspended_at);assert.equal(a2.suspension_from,a.id);assert.equal(a2.suspension_reason,'스팸 게시');
 await assert.rejects(local.signIn(email,'Rejoin-test-123!',async()=>null,async()=>null,async()=>null),e=>e.getResponse?.().code==='ACCOUNT_SUSPENDED','login refused like any suspended account');
 const action=await db.moderationAction.findFirst({where:{target_id:a2.id,action:'member.suspension_inherited'}});assert.equal(action?.until?.getTime(),until.getTime());
 const row=(await adminMembers(db,{search:a2.id})).items.find(m=>m.id===a2.id);assert.equal(row.suspension_from,a.id);
 // Indefinite restriction, matched by phone with a new email.
 const phone=n(),b=await signupWithPhone(`susp-b-${tag}@rejoin.test.invalid`,phone);await db.member.update({where:{id:b.id},data:{suspended_at:new Date(),suspended_until:null,suspension_reason:'사칭'}});
 await withdraw(b.id);
 const b2=await signupWithPhone(`susp-b2-${tag}@rejoin.test.invalid`,phone);
 assert.ok(b2.suspended_at);assert.equal(b2.suspended_until,null,'indefinite stays indefinite');assert.equal(b2.suspension_from,b.id);
 // Expired restriction: not carried over (contrast), login works.
 const c=await signupWithPhone(`susp-c-${tag}@rejoin.test.invalid`,n());await db.member.update({where:{id:c.id},data:{suspended_at:new Date(Date.now()-10*86400000),suspended_until:new Date(Date.now()-3*86400000),suspension_reason:'만료'}});
 await withdraw(c.id);
 const c2=await signupWithPhone(`susp-c-${tag}@rejoin.test.invalid`,n());
 assert.equal(c2.rejoined_from,c.id);assert.equal(c2.suspended_at,null);assert.equal(c2.suspension_from,null);
 const tokens=await local.signIn(`susp-c-${tag}@rejoin.test.invalid`,'Rejoin-test-123!',async()=>null,async()=>null,async()=>null);assert.ok(tokens.accessToken);
});
