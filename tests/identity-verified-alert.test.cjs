// 2026-12-11 user decision: every PASS completion queues a Telegram alert that says where it happened (가입 중 / 기존 회원).
require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {PrismaClient}=require('@prisma/client'),{ConfigService}=require('@nestjs/config');
const {IdentityProvider}=require('../dist/src/platform/identity-provider'),{PaymentProvider}=require('../dist/src/platform/payment-provider');
const {operationsAlertText}=require('../dist/src/platform/operations.service');
test('PASS completion alerts Telegram labelled signup vs existing member, once per attempt',async t=>{
 assert.equal(process.env.CREFANS_E2E,'true');
 const source=new URL(process.env.DATABASE_URL);assert.equal(source.host,'127.0.0.1:3307');source.pathname='/crefans_platform_e2e';
 const db=new PrismaClient({datasources:{db:{url:source.href}}});
 const config=new ConfigService({SIGNUP_IDENTITY_MODE:'required',LOCAL_AUTH_SECRET:'fixture',DATA_ENCRYPTION_KEY:'f'.repeat(64),PORTONE_IDENTITY_STORE_ID:'store-test',PORTONE_KCP_IDENTITY_CHANNEL_KEY:'channel-test',PORTONE_API_SECRET:'test-only'});
 const verification={id:'',status:'VERIFIED',channel:{key:'channel-test',type:'LIVE',pgProvider:'KCP_V2'},verifiedCustomer:{ci:randomUUID(),name:'알림확인',birthDate:'2000-01-01',phoneNumber:'+821098765432'}};
 t.mock.method(global,'fetch',async()=>({ok:true,json:async()=>verification}));
 const member=randomUUID(),attempts=[];
 await db.member.create({data:{id:member,email:member+'@example.invalid',name:'기존회원',nickname:'기존회원',preferred_username:'u'+member.slice(0,12)}});
 t.after(async()=>{try{await db.platformOperationalEvent.deleteMany({where:{dedupe_key:{in:attempts.map(a=>'identity.verified:'+a)}}});await db.identityProof.deleteMany({where:{attempt_id:{in:attempts}}});await db.identityAttempt.deleteMany({where:{id:{in:attempts}}});await db.member.deleteMany({where:{id:member}});}finally{await db.$disconnect();}});
 const identity=new IdentityProvider(config,{db,member:id=>db.member.findUniqueOrThrow({where:{id}})},new PaymentProvider(config));
 const run=async(purpose,who)=>{const a=await identity.start(purpose,who);attempts.push(a.attemptId);verification.id=a.portOne.identityVerificationId;verification.verifiedCustomer.ci=randomUUID();verification.verifiedCustomer.phoneNumber='+8210'+String(Math.floor(Math.random()*1e8)).padStart(8,'0');assert.equal((await identity.status(a.attemptId,a.state,true)).status,'verified');await identity.status(a.attemptId,a.state,true);return db.platformOperationalEvent.findMany({where:{dedupe_key:'identity.verified:'+a.attemptId}});};
 const existing=await run('member-verify',member);
 assert.equal(existing.length,1,'one alert per attempt, repeats do not add more');
 assert.equal(existing[0].type,'identity.member_verified');assert.equal(existing[0].data.memberId,member);
 const text=operationsAlertText(existing[0],'production','k');
 assert.match(text,/본인인증 완료 · 기존 회원/);assert.ok(!text.includes(member),'raw member id stays out of Telegram');
 const signup=await run('signup');
 assert.equal(signup.length,1);assert.equal(signup[0].type,'identity.signup_verified');assert.equal(signup[0].data.memberId,undefined);
 assert.match(operationsAlertText(signup[0],'production','k'),/본인인증 완료 · 회원가입 중/);
});
