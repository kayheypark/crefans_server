require('reflect-metadata');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {PrismaClient} = require('@prisma/client');
const {ConfigService} = require('@nestjs/config');
const {PlatformAuthService} = require('../dist/src/platform/auth.service');
const {IdentityProvider} = require('../dist/src/platform/identity-provider');
const {LegalDocumentsService} = require('../dist/src/platform/legal-documents');
const {PaymentProvider} = require('../dist/src/platform/payment-provider');
const {PhoneVerificationService, memberPhoneHash} = require('../dist/src/platform/phone-verification');
const {signupPolicy} = require('../dist/src/platform/signup-policy');
const hasCode = expected => error => error.getResponse?.().code === expected;

test('KCP cutover uses the provider-verified number once and retains the OCTOMO-only fallback', async t => {
  assert.equal(process.env.CREFANS_E2E, 'true');
  const source = new URL(process.env.DATABASE_URL);
  assert.equal(source.host, '127.0.0.1:3307');
  assert.equal(source.pathname, '/crefans_platform_dev');
  source.pathname = '/crefans_platform_e2e';
  const db = new PrismaClient({datasources:{db:{url:source.href}}});
  const legacy = {SIGNUP_IDENTITY_MODE:'email-only', OCTOMO_API_KEY:'test', LOCAL_AUTH_SECRET:'fixture', DATA_ENCRYPTION_KEY:'f'.repeat(64)};
  const settings = {...legacy, SIGNUP_IDENTITY_MODE:'required', PORTONE_IDENTITY_STORE_ID:'store-test', PORTONE_KCP_IDENTITY_CHANNEL_KEY:'channel-test', PORTONE_API_SECRET:'test-only'};
  const config = new ConfigService(settings);
  assert.equal(signupPolicy(new ConfigService(legacy)).phoneRequired, true);
  assert.equal(signupPolicy(new ConfigService({...settings, SIGNUP_IDENTITY_MODE:'email-only'})).phoneRequired, true);
  assert.equal(signupPolicy(config).phoneRequired, false);
  const phone = '010' + String(Date.now()).slice(-8);
  const email = 'kcp-' + randomUUID() + '@example.invalid';
  const verification = {id:'', status:'VERIFIED', channel:{key:'channel-test', type:'LIVE', pgProvider:'KCP_V2'},
    verifiedCustomer:{ci:randomUUID(), name:'검증회원', birthDate:'2000-01-01', phoneNumber:'+82'+phone.slice(1)}};
  t.mock.method(global, 'fetch', async url => {
    assert.equal(new URL(url).hostname, 'api.portone.io');
    return {ok:true, json:async()=>verification};
  });
  const attempts=[];
  t.after(async()=>{
    try{
      const member=await db.member.findUnique({where:{email},select:{id:true}});
      if(member){
        await db.memberConsent.deleteMany({where:{member_id:member.id}});
        await db.accountPreference.deleteMany({where:{member_id:member.id}});
        await db.memberPhone.deleteMany({where:{member_id:member.id}});
        await db.platformOperationalEvent.deleteMany({where:{dedupe_key:'member.signup:'+member.id}});
        await db.member.delete({where:{id:member.id}});
      }
      await db.signupChallenge.deleteMany({where:{email}});
      await db.identityProof.deleteMany({where:{attempt_id:{in:attempts}}});
      await db.identityAttempt.deleteMany({where:{id:{in:attempts}}});
    } finally { await db.$disconnect(); }
  });
  const service={db};
  const limiter = {limit:async()=>{}};
  const phones = new PhoneVerificationService(service, config, limiter);
  phones.fetcher = () => {throw Error('unexpected OCTOMO call')};
  assert.equal(phones.enabled(), true);
  const crypto = new PaymentProvider(config);
  const identity = new IdentityProvider(config, service, crypto);
  const legal = new LegalDocumentsService();
  let emailCode;
  const mail = {sendCode:async(_,value)=>{emailCode=value}};
  const previous = new PlatformAuthService(db,limiter,mail,new ConfigService(legacy),legal,phones);
  await previous.requestCode(email);
  const {proof:emailProof} = await previous.verifyCode({email,code:emailCode});
  const auth = new PlatformAuthService(db,limiter,mail,config,legal,phones);
  const input = {email,emailProof,password:'Test-check-8192!',name:'검증회원',nickname:'검증회원',privacy:true,terms:true,policyVersions:legal.signup().versions};
  await assert.rejects(auth.signupPhoneStart({email,emailProof,phone}), hasCode('SIGNUP_IDENTITY_CHANGED'));
  await assert.rejects(auth.signupPhoneConfirm({email,emailProof,phone}), hasCode('SIGNUP_IDENTITY_CHANGED'));
  await assert.rejects(auth.signup({...input,phone,phoneProof:'previous'}), hasCode('IDENTITY_VERIFICATION_REQUIRED'));
  async function start(){
    const a=await identity.start('signup');
    assert.match(a.portOne.identityVerificationId,/^kcp[0-9a-f]{32}$/);
    attempts.push(a.attemptId);
    verification.id=a.portOne.identityVerificationId;
    return a;
  }
  const a=await start();
  const status=()=>identity.status(a.attemptId,a.state,true);
  await assert.rejects(identity.status(a.attemptId,'other-state',true), hasCode('INVALID_ATTEMPT'));
  assert.equal((await identity.status(a.attemptId,a.state)).proof,null);
  verification.status='READY';
  await assert.rejects(status(), hasCode('IDENTITY_FAILED'));
  verification.status='VERIFIED';
  verification.verifiedCustomer.birthDate='2020-01-01';
  await assert.rejects(status(), hasCode('MINIMUM_AGE_REQUIRED'));
  verification.verifiedCustomer.birthDate='2000-01-01';
  const goodPhone=verification.verifiedCustomer.phoneNumber;
  verification.verifiedCustomer.phoneNumber=null;
  await assert.rejects(status(), hasCode('IDENTITY_DATA_MISSING'));
  verification.verifiedCustomer.phoneNumber=goodPhone;
  const {proof:identityProof}=await status();
  const verified=await status();
  assert.equal(verified.proof, identityProof);
  assert.equal(verified.verifiedPhone, phone);
  assert.equal(verified.verifiedName, input.name);
  await assert.rejects(auth.signup({...input,identityProof,name:'다른이름'}), hasCode('IDENTITY_NAME_MISMATCH'));
  await auth.signup({...input,identityProof,phone:'01099999999',phoneProof:'ignored'});
  const member=await db.member.findUniqueOrThrow({where:{email}});
  const kept=await db.memberPhone.findUniqueOrThrow({where:{member_id:member.id}});
  assert.equal(crypto.decrypt(kept.phone_encrypted), phone);
  assert.equal(kept.phone_hash, memberPhoneHash(config,phone));
  assert.equal(kept.last_four, phone.slice(-4));
  assert.equal(await db.memberConsent.count({where:{member_id:member.id}}),2);
  const used=await db.identityProof.findUniqueOrThrow({where:{attempt_id:a.attemptId}});
  assert.ok(used.consumed_at);
  assert.equal((await status()).verifiedPhone,undefined);
  assert.equal(used.signup_phone_encrypted,null);
  const second=await start();
  const check=()=>identity.status(second.attemptId,second.state,true);
  await assert.rejects(check(), hasCode('IDENTITY_IN_USE'));
  verification.verifiedCustomer.ci=randomUUID();
  await assert.rejects(check(), hasCode('PHONE_IN_USE'));
  assert.equal(await db.identityProof.count({where:{attempt_id:second.attemptId}}),0);
});
