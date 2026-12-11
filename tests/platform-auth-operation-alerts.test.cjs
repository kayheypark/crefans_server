const assert=require('node:assert/strict'),{test}=require('node:test'),{randomUUID}=require('node:crypto');
const {ConfigService}=require('@nestjs/config');
const {PlatformAuthService}=require('../dist/src/platform/auth.service');
const {LocalMemberService}=require('../dist/src/auth/local/local-member.service');
const {hashPassword}=require('../dist/src/auth/local/credentials');
const {PlatformOperationsService}=require('../dist/src/platform/operations.service');
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);

test('successful member session transitions queue once and send sanitized login/logout alerts',async()=>{
 const db=require('../dist/src/prisma/create-client').createPrismaClient(),id=randomUUID(),email=id+'@example.invalid',password=randomUUID()+'Aa!';
 const config=new ConfigService({LOCAL_AUTH_SECRET:'t'.repeat(64),AUTH_PROVIDER:'local',TELEGRAM_OPERATIONS_BOT_TOKEN:'dummy',TELEGRAM_OPERATIONS_CHAT_ID:'dummy'});
 const auth=new PlatformAuthService(db,new LocalMemberService(db,config,{}),{},config);
 const events=()=>db.platformOperationalEvent.findMany({where:{data:{path:'$.memberId',equals:id}},orderBy:{created_at:'asc'}});
 try{
  await db.member.create({data:{id,email,name:'샘플',nickname:'샘플',preferred_username:id,password_hash:await hashPassword(password),email_verified:true,status:'CONFIRMED'}});
  await assert.rejects(auth.login({email,password:'wrong'}));await auth.logout();
  assert.equal((await events()).length,0);
  const first=await auth.login({email,password});
  const next=await auth.refresh(first.refreshToken);
  assert.deepEqual((await events()).map(e=>e.type),['member.login']);
  await Promise.all([auth.logout(undefined,next.refreshToken),auth.logout(next.accessToken,next.refreshToken)]);
  await auth.logout(next.accessToken,next.refreshToken);
  const rows=await events();assert.deepEqual(rows.map(e=>e.type),['member.login','member.logout']);
  const ops=new PlatformOperationsService(db,config);
  for(const [i,row] of rows.entries()){
   let text;
   const transport=async(url,opts)=>({ok:true,status:200,json:async()=>{
    if(url.endsWith('/getChat'))return {ok:true,result:{type:'channel',title:'[crefans] operations'}};
    text=JSON.parse(opts.body).text;return {ok:true,result:{message_id:1}};
   }});
   assert(await ops.flush(new Date(Date.now()+5000*(i+1)),transport,row.id));
   assert(text.includes(i?'회원 로그아웃':'회원 로그인'));assert.match(text,/회원 식별 ID: h:[0-9a-f]{12}/);
   for(const secret of [id,email,password,next.refreshToken,first.accessToken])assert(!text.includes(secret));
  }
 }finally{
  const rows=await events();const ids=rows.map(r=>r.id);
  await db.platformAuditLog.deleteMany({where:{source_id:{in:ids}}});
  await db.platformOperationalEvent.deleteMany({where:{id:{in:ids}}});
  await db.member.deleteMany({where:{id}});await db.$disconnect();
 }
});
