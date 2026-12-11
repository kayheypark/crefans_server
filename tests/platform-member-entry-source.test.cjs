require('reflect-metadata');require('dotenv').config({path:'.local/platform.env'});
const {test,after}=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const {LegalDocumentsService}=require('../dist/src/platform/legal-documents');
const {publishedCatalog}=require('./legal-fixture.cjs');
const {PlatformAuthService}=require('../dist/src/platform/auth.service');
const {memberEntrySource,entryFilter}=require('../dist/src/platform/member-entry-source');
const {adminMembers}=require('../dist/src/platform/admin-console');
const {signupAttribution}=require('../dist/src/platform/admin-signup-attribution');
const {purgeMember}=require('../dist/src/platform/member-purge');
// 2026-11-23 user decision (가입 시 첫 유입 utm 저장): the signup keeps the tab's first visit (utm_*, first page, time) per member,
// drops invalid or personal-looking values without failing the signup, the console filters members by utm_source/utm_campaign,
// and the purge deletes the row.
const db=require('../dist/src/prisma/create-client').createPrismaClient(),emails=[],members=[],messages=[];
const legal=new LegalDocumentsService();legal.catalog=publishedCatalog;
const code=wanted=>error=>error.getResponse?.().code===wanted;
const client=new PlatformAuthService(db,{limit:async()=>{}},{sendCode:async(email,value)=>messages.push({email,code:value})},new ConfigService({LOCAL_AUTH_SECRET:'test-only-'.repeat(8),SIGNUP_IDENTITY_MODE:'email-only'}),legal);
const tag='t'+randomUUID().slice(0,8);
async function signup(source){
 const email=`entry-${randomUUID()}@example.invalid`;emails.push(email);await client.requestCode(email);
 const {proof}=await client.verifyCode({email,code:messages.find(m=>m.email===email).code});
 await client.signup({email,emailProof:proof,password:'Entry-test-123!',nickname:'유입 검증',terms:true,privacy:true,marketing:false,ageAcknowledged:true,policyVersions:legal.signup().versions,...(source===undefined?{}:{source})});
 const member=await db.member.findUniqueOrThrow({where:{email}});members.push(member.id);return member;
}
after(async()=>{await db.memberEntrySource.deleteMany({where:{member_id:{in:members}}});await db.memberConsent.deleteMany({where:{member_id:{in:members}}});await db.accountPreference.deleteMany({where:{member_id:{in:members}}});await db.member.deleteMany({where:{id:{in:members}}});await db.signupChallenge.deleteMany({where:{email:{in:emails}}});await db.$disconnect();});

test('validation keeps utm_* (ASCII, 1-40), a plain path and a recent time; drops everything else one by one',()=>{
 const now=new Date('2026-11-23T03:00:00Z');
 assert.deepEqual(memberEntrySource({utmSource:'instagram',utmMedium:'paid_social',utmCampaign:'ai_photo_growth_carousel',utmContent:'boost_v4',landingPath:'/service/landing-ai-image-generation',firstSeenAt:'2026-11-23T02:50:00.000Z'},now),
  {utm_source:'instagram',utm_medium:'paid_social',utm_campaign:'ai_photo_growth_carousel',utm_content:'boost_v4',landing_path:'/service/landing-ai-image-generation',signup_post_id:'',first_seen_at:new Date('2026-11-23T02:50:00.000Z')});
 // Control: each invalid value is dropped — email (@), spaces, Korean text, over 40 characters, phone numbers, path with query or upper case.
 const dropped=memberEntrySource({utmSource:'a@b.com',utmMedium:'c pc',utmCampaign:'캠페인',utmContent:'x'.repeat(41),landingPath:'/service/try?email=a@b.c',firstSeenAt:'2026-11-23T03:10:00Z'},now);
 assert.equal(dropped,null,'nothing valid → no row');
 assert.deepEqual(memberEntrySource({utmSource:'01012345678',utmCampaign:'call_010-1234-5678',utmContent:'ad_01098765432_x',landingPath:'/service/u/01012345678',utmMedium:'cpc'},now),{utm_source:'',utm_medium:'cpc',utm_campaign:'',utm_content:'',landing_path:'',signup_post_id:'',first_seen_at:null},'mobile numbers (bare or with - / .) are dropped');
 assert.equal(memberEntrySource({utmCampaign:'ad_120212345678901'},now).utm_campaign,'ad_120212345678901','a long numeric ad id that is not a mobile number stays');
 assert.equal(memberEntrySource({utmSource:'x',landingPath:'/Service/Try'},now).landing_path,'');
 for(const firstSeenAt of ['2026-10-23T02:59:00Z','2026-11-23T03:06:00Z','not a date',1700000000000,'2026-11-23T02:00:00Z'+' '.repeat(40)])assert.equal(memberEntrySource({utmSource:'x',firstSeenAt},now).first_seen_at,null,String(firstSeenAt));
 assert.equal(memberEntrySource(undefined,now),null);assert.equal(memberEntrySource('instagram',now),null);
 assert.deepEqual(entryFilter({utmSource:'instagram',utmCampaign:''}),{utm_source:'instagram'});assert.equal(entryFilter({}),null);
 for(const bad of ['a b','a@b',['x'],'x'.repeat(41)])assert.throws(()=>entryFilter({utmSource:bad}),code('INVALID_QUERY'));
});

test('signup stores the first visit; invalid source never blocks the signup; console filter by utm_source/utm_campaign; purge deletes it',async()=>{
 const seen=new Date(Date.now()-60000).toISOString();
 const ad=await signup({utmSource:tag,utmMedium:'paid_social',utmCampaign:tag+'_c1',utmContent:'boost_v4',landingPath:'/service/landing-ai-image-generation',firstSeenAt:seen,referrerHost:'l.instagram.com',email:'leak@example.invalid'});
 const row=await db.memberEntrySource.findUniqueOrThrow({where:{member_id:ad.id}});
 assert.deepEqual({...row,created_at:undefined},{member_id:ad.id,utm_source:tag,utm_medium:'paid_social',utm_campaign:tag+'_c1',utm_content:'boost_v4',landing_path:'/service/landing-ai-image-generation',first_seen_at:new Date(seen),signup_post_id:'',created_at:undefined});
 const other=await signup({utmSource:tag,utmCampaign:tag+'_c2'});
 const garbage=await signup({utmSource:'bad value',landingPath:'https://evil.example/x',firstSeenAt:'tomorrow'});
 const none=await signup();
 assert.equal(await db.memberEntrySource.count({where:{member_id:{in:[garbage.id,none.id]}}}),0,'no row without a valid value; both signups succeeded');
 const ids=async query=>(await adminMembers(db,{pageSize:'100',...query})).items.map(m=>m.id).sort();
 assert.deepEqual(await ids({utmSource:tag}),[ad.id,other.id].sort());
 assert.deepEqual(await ids({utmSource:tag,utmCampaign:tag+'_c2'}),[other.id]);
 assert.deepEqual(await ids({utmCampaign:tag+'_c1'}),[ad.id]);
 assert.deepEqual(await ids({utmSource:tag.toUpperCase()}),[],'exact, case-sensitive match');
 const listed=(await adminMembers(db,{utmSource:tag,utmCampaign:tag+'_c1'})).items[0];
 assert.deepEqual(listed.entry,{utmSource:tag,utmMedium:'paid_social',utmCampaign:tag+'_c1',utmContent:'boost_v4',landingPath:'/service/landing-ai-image-generation',firstSeenAt:new Date(seen),signupPost:null});
 assert.equal((await adminMembers(db,{search:none.id})).items[0].entry,null);
 await assert.rejects(adminMembers(db,{utmSource:'a b'}),code('INVALID_QUERY'));
 await db.$transaction(tx=>purgeMember(tx,ad.id,ad.email));
 assert.equal(await db.memberEntrySource.count({where:{member_id:ad.id}}),0,'purge deletes the entry source');
 assert.equal(await db.memberEntrySource.count({where:{member_id:other.id}}),1,'other members keep theirs');
});

// 2026-12-08 user decision (회원 게시물 가입 유도): the member post whose "회원가입하고 보기" was pressed last is kept with the signup
// and shown in the console; a malformed or unknown post id is dropped without failing the signup.
test('signup keeps the member post that led to it; bad or unknown post ids are dropped; console shows the post title',async()=>{
 const now=new Date('2026-12-08T10:00:00Z'),id='0b9c3f8e-1d2a-4c5b-9e7f-112233445566';
 assert.equal(memberEntrySource({signupPostId:id},now).signup_post_id,id,'a post id alone makes a row');
 for(const bad of ['0B9C3F8E-1D2A-4C5B-9E7F-112233445566','../x','x'.repeat(36),12])assert.equal(memberEntrySource({signupPostId:bad},now),null,String(bad));
 const author=(await db.member.findFirstOrThrow({select:{id:true}})).id;
 const post=await db.posting.create({data:{user_sub:author,title:tag+' 유입 게시물',content:'',status:'PUBLISHED',is_public:true,published_at:new Date()}});
 try{
  const led=await signup({signupPostId:post.id,landingPath:'/service/feed'});
  const unknown=await signup({signupPostId:randomUUID()});
  assert.equal((await db.memberEntrySource.findUniqueOrThrow({where:{member_id:led.id}})).signup_post_id,post.id);
  assert.equal(await db.memberEntrySource.count({where:{member_id:unknown.id}}),0,'an unknown post id alone leaves no row; the signup still succeeds');
  const listed=(await adminMembers(db,{search:led.id})).items[0];
  assert.deepEqual(listed.entry.signupPost,{id:post.id,title:tag+' 유입 게시물',authorId:author});
 // 2026-12-08 user request (크리에이터 가입 유도 집계): counted per author and per post; the unknown post id adds nothing.
 const before=(await signupAttribution(db)).items.find(a=>a.authorId===author);
 assert.deepEqual(before.posts.find(p=>p.id===post.id),{id:post.id,title:tag+' 유입 게시물',signups:1});
 await signup({signupPostId:post.id});
 const tally=await signupAttribution(db),mine=tally.items.find(a=>a.authorId===author);
 assert.equal(mine.posts.find(p=>p.id===post.id).signups,2);assert.equal(mine.signups,before.signups+1);
 assert.equal(tally.total,tally.items.reduce((n,a)=>n+a.signups,0));
 }finally{await db.posting.delete({where:{id:post.id}});}
});
