const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
require('dotenv').config({path:require('path').resolve(__dirname,'../.local/platform.env'),override:true});
const url=new URL(process.env.DATABASE_URL);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'3307');url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.href;
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const {postGiftProof,grantPostSignupGift,postGiftThumbnails}=require('../dist/src/platform/post-signup-gift');
test('gated post signup grants one spendable bean to each member and records both notices exactly once',async()=>{
 const rollback=new Error('discard synthetic fixtures');
 try{await assert.rejects(db.$transaction(async tx=>{
  let reader=randomUUID();const author=randomUUID(),secret=randomUUID();
  for(const id of [author])await tx.member.create({data:{id,email:id+'@example.invalid',name:'Synthetic',nickname:'Synthetic',preferred_username:id,email_verified:true}});
  const post=await tx.posting.create({data:{user_sub:author,title:'Synthetic',content:'',status:'PUBLISHED',is_public:true}});
  const media=await tx.media.create({data:{user_sub:author,type:'IMAGE',original_name:'a.jpg',file_name:'a.jpg',file_size:10,mime_type:'image/jpeg',original_url:'/a.jpg',s3_upload_key:'a',processing_status:'COMPLETED'}});
  await tx.postingMedia.create({data:{posting_id:post.id,media_id:media.id}});
  const source={signupPostId:post.id,postGiftProof:postGiftProof(secret,post.id,author)};
  const grant=input=>grantPostSignupGift(tx,reader,input,secret,null);
  const recipients={member_id:{in:[author,reader]}};
  await grant({signupPostId:post.id});await grant({...source,postGiftProof:'0'.repeat(64)});
  await tx.posting.update({where:{id:post.id},data:{guest_visible:true}});await grant(source);
  assert.equal(await tx.beanPromotion.count({where:recipients}),0);
  await tx.posting.update({where:{id:post.id},data:{guest_visible:false}});
  const {PlatformAuthService}=require('../dist/src/platform/auth.service');
  const {LegalDocumentsService}=require('../dist/src/platform/legal-documents');
  const {digest}=require('../dist/src/auth/local/credentials');
  const legal=new LegalDocumentsService();legal.catalog=require('./legal-fixture.cjs').publishedCatalog;
  const config={get:key=>({BEAN_LEDGER_ENABLED:'true',LOCAL_AUTH_SECRET:secret,SIGNUP_IDENTITY_MODE:'email-only',SIGNUP_OPEN:'true'})[key]};
  const scoped=new Proxy(tx,{get:(t,k)=>k==='$transaction'?fn=>fn(tx):t[k]});
  const auth=new PlatformAuthService(scoped,null,null,config,legal);
  delete process.env.X_PIXEL_TOKEN;
  const email=reader+'@example.invalid',proof=randomUUID(),now=new Date();
  await tx.signupChallenge.create({data:{email,code_hash:digest(proof),sent_at:now,expires_at:new Date(+now+600000),proof_hash:digest(proof),verified_at:now}});
  await auth.signup({email,emailProof:proof,password:'Post-gift-Test-113!',nickname:'테스트',terms:true,privacy:true,ageAcknowledged:true,policyVersions:legal.signup().versions,source});
  reader=(await tx.member.findUniqueOrThrow({where:{email}})).id;
  assert.equal(await tx.beanPromotion.count({where:{member_id:reader}}),1);
  await grant(source);
  for(const id of [author,reader]){
   const [lot]=await tx.beanLot.findMany({where:{member_id:id}});assert.equal(lot.bucket,'promotion');assert.equal(lot.available,1);
   const wallet=await tx.beanWallet.findUniqueOrThrow({where:{owner_key:'member:'+id}});
   const balance=await tx.beanAccount.findUniqueOrThrow({where:{wallet_id_bucket:{wallet_id:wallet.id,bucket:'promotion'}}});assert.equal(balance.balance,1n);
   const notes=await tx.memberNotification.findMany({where:{member_id:id,type:'bean-promotion'}});
   assert.equal(notes.length,1);assert.match(notes[0].text,/프로모션콩 1개/);assert.equal(notes[0].actor_id,null);assert.equal(notes[0].path,id===author?'/post/'+post.id:'/beans');
  }
  const authorNotes=await tx.memberNotification.findMany({where:{member_id:author}});
  assert.equal(authorNotes[0].text,'내 글을 보고 1명이 가입했어요. 프로모션콩 1개를 받았어요.');
  assert.equal((await postGiftThumbnails(tx,author,authorNotes)).get('/post/'+post.id),'/api/v1/media/'+media.id+'/file');
  assert.equal((await postGiftThumbnails(tx,reader,authorNotes)).size,0);
  throw rollback;
 },{timeout:20000}),e=>e===rollback);}finally{await db.$disconnect();}
});
