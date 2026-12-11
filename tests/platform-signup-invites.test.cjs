require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// Console invites gate beta signup; their fee/withdrawal terms follow the creator into payments and withdrawals.
process.env.BETA_MODE='true';process.env.SIGNUP_EMAIL_ALLOWLIST='';
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module'),{cookieParser}=require('../dist/src/platform/middleware'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http'),{requestContext}=require('../dist/src/platform/request-context');
// The invite check is tested in front of an open item, so no verification mail is sent (signup itself opened 2026-10-30).
{const {LegalDocumentsService}=require('../dist/src/platform/legal-documents');LegalDocumentsService.prototype.catalog=require('./legal-fixture.cjs').blockedCatalog;}
const {consumeInvite,withdrawalTerms}=require('../dist/src/platform/signup-invites'),{paymentPolicy}=require('../dist/src/platform/financial-policy'),{beanWithdrawalQuote}=require('../dist/src/platform/bean-ledger');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),tag=randomBytes(4).toString('hex'),mail=n=>`${n}-${tag}@invite.test.invalid`,memberId=randomUUID(),admins=[],cookies={};let app,origin,release;
const terms={platformFeeBps:1500,settlementHoldDays:3,beanWithdrawalFeeBps:1000,minimumWithdrawalKrw:50000};
async function api(path,actor,body,method=body?'POST':'GET'){const res=await fetch(origin+'/api/v1'+path,{method,headers:{'Content-Type':'application/json',...(actor?{cookie:cookies[actor]}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return{status:res.status,...await res.json()};}
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const fs=require('node:fs/promises'),path=require('node:path'),temp=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'crefans-invite-schema-'));try{await fs.copyFile('prisma/schema.prisma',path.join(temp,'schema.prisma'));await fs.cp('prisma/migrations',path.join(temp,'migrations'),{recursive:true});const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy','--schema',path.join(temp,'schema.prisma'),'--config',path.resolve('prisma.config.ts')],{cwd:temp,env:process.env,encoding:'utf8'});assert.equal(r.status,0,'isolated migrations must pass');}finally{await fs.rm(temp,{recursive:true,force:true});}
 await db.member.create({data:{id:memberId,email:mail('member'),nickname:'검증',name:'검증',preferred_username:'inv'+tag,email_verified:true,status:'CONFIRMED'}});
 for(const [name,permissions]of[['owner',{invites:{view:true,create:true,update:true,delete:true},members:{view:true,update:true},settings:{view:true,update:true}}],['inviter',{invites:{view:true,create:true,update:true,delete:true},members:{view:true,update:true}}],['reader',{invites:{view:true}}],['none',{}]]){const a=await db.admin.create({data:{user_sub:randomUUID(),name,email:randomUUID()+'@invite.test.invalid',role:'ADMIN',permissions}});admins.push(a.id);cookies[name]=await require('./admin-session.cjs')(db,a.id);}
 app=await NestFactory.create(PlatformModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use((req,res,next)=>requestContext.run({ip:'127.0.0.1',peerIp:'127.0.0.1',requestId:randomUUID()},next));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');origin=await app.getUrl();});
after(async()=>{await app?.close();const invites=await db.signupInvite.findMany({where:{email:{endsWith:`-${tag}@invite.test.invalid`}}});await db.platformAuditLog.deleteMany({where:{entity_id:{in:[...invites.map(i=>i.id),memberId]}}});await db.signupInvite.deleteMany({where:{id:{in:invites.map(i=>i.id)}}});await db.creatorFinancialTermChange.deleteMany({where:{member_id:memberId}});await db.creatorFinancialTerms.deleteMany({where:{member_id:memberId}});await db.admin.deleteMany({where:{id:{in:admins}}});await db.member.deleteMany({where:{id:memberId}});await db.$disconnect();await release?.();});
const code=email=>api('/auth/signup/email/request',null,{email});

test('invite endpoints enforce menu permissions',async()=>{assert.equal((await api('/admin/invites')).status,401);assert.equal((await api('/admin/invites','none')).status,403);const listed=await api('/admin/invites','reader');assert.equal(listed.status,200);assert.equal(listed.data.defaults.beanWithdrawalFeeBps,2000);assert.equal(listed.data.defaults.minimumWithdrawalKrw,100000);assert.ok('platformFeeBps' in listed.data.defaults);assert.equal((await api('/admin/invites','reader',{email:mail('r')})).status,403);});
test('an invited email passes the beta check; revoking it brings the beta notice back',async()=>{const email=mail('fan');const denied=await code(email);assert.equal(denied.status,403);assert.equal(denied.errorCode,'SIGNUP_INVITE_REQUIRED');
 const made=await api('/admin/invites','inviter',{email:email.toUpperCase(),memo:'팬 초대'});assert.equal(made.status,201,made.errorMessage);assert.equal(made.data.invite.email,email);assert.equal((await api('/admin/invites','inviter',{email})).status,409);
 assert.equal((await code(email)).errorCode,'POLICY_NOT_PUBLISHED','invited email moves on to the published-terms check');
 assert.equal((await api('/admin/invites/'+made.data.invite.id,'inviter',{expectedVersion:9},'DELETE')).status,409);assert.equal((await api('/admin/invites/'+made.data.invite.id,'inviter',{expectedVersion:1},'DELETE')).status,200);assert.equal((await code(email)).errorCode,'SIGNUP_INVITE_REQUIRED');
 const again=await api('/admin/invites','inviter',{email,memo:'재초대'});assert.equal(again.status,201,again.errorMessage);assert.equal(again.data.invite.id,made.data.invite.id);assert.equal(again.data.invite.status,'active');
 assert.equal((await api('/admin/invites','inviter',{email:mail('member')})).errorCode,'MEMBER_EXISTS');assert.equal((await api('/admin/invites','inviter',{email:'not-an-email'})).status,400);});
test('fee and withdrawal terms need settings.update and the typed phrase, and are range checked',async()=>{const email=mail('creator');
 assert.equal((await api('/admin/invites','inviter',{email,...terms,confirmation:'정책 변경'})).status,403);assert.equal((await api('/admin/invites','owner',{email,...terms})).errorCode,'CONFIRMATION_REQUIRED');
 for(const bad of [{platformFeeBps:10001},{settlementHoldDays:-1},{beanWithdrawalFeeBps:1.5},{minimumWithdrawalKrw:50050},{minimumWithdrawalKrw:0}])assert.equal((await api('/admin/invites','owner',{email,...terms,...bad,confirmation:'정책 변경'})).errorCode,'INVALID_CREATOR_TERMS');
 const made=await api('/admin/invites','owner',{email,...terms,confirmation:'정책 변경'});assert.equal(made.status,201,made.errorMessage);assert.deepEqual(made.data.invite.terms,{...terms,minimumWithdrawalBeans:null,specialStartsAt:null,specialEndsAt:null});
 assert.equal((await api('/admin/invites/'+made.data.invite.id,'inviter',{memo:'메모만',...terms,expectedVersion:1},'PUT')).status,200,'memo-only edits keep terms and need no phrase');
 const logs=await db.platformAuditLog.findMany({where:{entity_id:made.data.invite.id}});assert.ok(logs.length>=2);assert.ok(logs.every(l=>!JSON.stringify(l.metadata).includes(email)),'audit stores a digest, never the email');assert.equal(logs.find(l=>l.action==='admin.signup_invite_created').metadata.after.platform_fee_bps,1500);});
test('signup consumes the invite once and copies its terms to the new member',async()=>{const invite=await db.signupInvite.findUnique({where:{email:mail('creator')}});
 assert.equal(await db.$transaction(tx=>consumeInvite(tx,mail('creator'),memberId)),true);assert.equal(await db.$transaction(tx=>consumeInvite(tx,mail('creator'),memberId)),false,'a used invite is not reusable');
 const row=await db.creatorFinancialTerms.findUnique({where:{member_id:memberId}});assert.deepEqual([row.platform_fee_bps,row.settlement_hold_days,row.bean_withdrawal_fee_bps,row.minimum_withdrawal_krw],[1500,3,1000,50000]);
 assert.equal((await db.signupInvite.findUnique({where:{id:invite.id}})).member_id,memberId);assert.equal((await api('/admin/invites/'+invite.id,'owner',{expectedVersion:3},'DELETE')).errorCode,'INVITE_USED');
 assert.equal((await api('/admin/invites?status=used','reader')).data.items.some(i=>i.id===invite.id),true);});
test('creator terms apply to new orders and withdrawals; null fields fall back to platform defaults',async()=>{
 const policy=await paymentPolicy(db,memberId);assert.equal(policy.platformFeeBps,1500);assert.equal(policy.settlementHoldDays,3);assert.equal(policy.creatorTermsVersion,1);
 const w=await withdrawalTerms(db,memberId);assert.deepEqual(w,{beanWithdrawalFeeBps:1000,minimumWithdrawalKrw:50000,minimumWithdrawalBeans:1000},'2026-11-17 contract Schedule A: the 콩 minimum is its own field (default 1,000콩), not derived from the KRW minimum');
 assert.deepEqual(beanWithdrawalQuote(1000,'earned-paid',w),{quantity:1000,grossKrw:'100000',feeKrw:'10000',netKrw:'90000',feeBps:1000});assert.throws(()=>beanWithdrawalQuote(999,'earned-paid',w),e=>e.response?.errorCode==='BEAN_WITHDRAWAL_MINIMUM'||/100,000원\(1,000콩\)/.test(JSON.stringify(e.response??e.message)));
 assert.deepEqual(await withdrawalTerms(db,randomUUID()),{beanWithdrawalFeeBps:2000,minimumWithdrawalKrw:100000,minimumWithdrawalBeans:1000},'creators without terms keep the platform policy');});
test('member terms edits need a version match, permission and phrase; clearing a field restores the default',async()=>{const path=`/admin/members/${memberId}/terms`;
 const read=await api(path,'reader');assert.equal(read.status,403);const got=await api(path,'inviter');assert.equal(got.status,200);assert.equal(got.data.version,1);assert.equal(got.data.defaults.beanWithdrawalFeeBps,2000);
 const next={...terms,beanWithdrawalFeeBps:null};assert.equal((await api(path,'inviter',{...next,expectedVersion:1,confirmation:'정책 변경'},'PUT')).status,403);assert.equal((await api(path,'owner',{...next,expectedVersion:0,confirmation:'정책 변경'},'PUT')).errorCode,'TERMS_CHANGED');
 assert.equal((await api(path,'owner',{...next,expectedVersion:1,confirmation:'정책 변경'},'PUT')).status,400,'a reason is required');const saved=await api(path,'owner',{...next,expectedVersion:1,confirmation:'정책 변경',reason:'콩 수수료 기본값 복귀'},'PUT');assert.equal(saved.status,200,saved.errorMessage);assert.equal(saved.data.version,2);assert.equal((await withdrawalTerms(db,memberId)).beanWithdrawalFeeBps,2000);
 const log=await db.platformAuditLog.findFirst({where:{entity_id:memberId,action:'admin.creator_terms_updated'}});assert.equal(log.metadata.before.bean_withdrawal_fee_bps,1000);assert.equal(log.metadata.after.bean_withdrawal_fee_bps,null);assert.equal(log.ip,'127.0.0.1');
 const history=(await api(path,'inviter')).data.history;assert.deepEqual(history.map(h=>[h.version,h.source,h.reason]),[[2,'admin','콩 수수료 기본값 복귀'],[1,'invite','초대 조건 적용']]);assert.equal(history[0].changedByName,'owner');assert.equal(history[0].terms.beanWithdrawalFeeBps,null);assert.equal(history[1].terms.beanWithdrawalFeeBps,1000);assert.equal(history[1].changedBy,null);
 assert.equal((await api(path,'owner',{...next,expectedVersion:2,confirmation:'정책 변경',reason:'같은 값'},'PUT')).data.message,'변경된 조건이 없습니다.');
 assert.equal(await db.creatorFinancialTermChange.count({where:{member_id:memberId}}),2,'an unchanged save adds no history');
 assert.equal((await api(`/admin/members/${randomUUID()}/terms`,'owner')).status,404);});
test('re-inviting a revoked email with blank terms needs no phrase; the old custom terms are not carried over',async()=>{const email=mail('reinvite');
 // 2026-10-31 operator report: a revoked invite that once had custom terms blocked a plain re-invite with "확인 문구" and the console never asked for it.
 const made=await api('/admin/invites','owner',{email,...terms,confirmation:'정책 변경'});assert.equal(made.status,201,made.errorMessage);
 assert.equal((await api('/admin/invites/'+made.data.invite.id,'owner',{expectedVersion:1},'DELETE')).status,200);
 const plain=await api('/admin/invites','inviter',{email,memo:'수기 재초대'});assert.equal(plain.status,201,plain.errorCode);assert.equal(plain.data.invite.id,made.data.invite.id);
 assert.deepEqual(plain.data.invite.terms,{platformFeeBps:null,settlementHoldDays:null,beanWithdrawalFeeBps:null,minimumWithdrawalKrw:null,minimumWithdrawalBeans:null,specialStartsAt:null,specialEndsAt:null},'revoked terms must not come back');
 assert.equal((await api('/admin/invites/'+plain.data.invite.id,'owner',{expectedVersion:plain.data.invite.version},'DELETE')).status,200);
 assert.equal((await api('/admin/invites','owner',{email,...terms})).errorCode,'CONFIRMATION_REQUIRED','custom terms on a re-invite still need the phrase');});

test('a withdrawn member can be invited again: the used invite is reissued and the email and identity value are released',async()=>{
 // 2026-10-31 user request: after self-withdrawal or a console erase the same email must be invitable again.
 const cases=[];
 try{
  for(const kind of ['self','erased','active']){
   const email=mail('rejoin-'+kind),id=randomUUID(),identity=randomBytes(32).toString('hex');cases.push(id);
   await db.member.create({data:{id,email,nickname:'재가입',name:'재가입',preferred_username:'rj'+kind+tag,email_verified:true,status:'CONFIRMED',identity_hash:identity,
    ...(kind==='self'?{enabled:false,withdrawn_at:new Date()}:kind==='erased'?{enabled:false,withdrawn_at:new Date(),purged_at:new Date(),email:`withdrawn-${id}@deleted.invalid`,identity_hash:null}:{})}});
   await db.signupInvite.create({data:{email,memo:'첫 초대',used_at:new Date(),member_id:id}});
   const again=await api('/admin/invites','inviter',{email,memo:'재초대'});
   if(kind==='active'){assert.equal(again.errorCode,'MEMBER_EXISTS','a member who has not withdrawn keeps the email');continue;}
   assert.equal(again.status,201,`${kind}: ${again.errorCode} ${again.errorMessage}`);assert.equal(again.data.invite.status,'active');assert.equal(again.data.invite.memberId,null);
   assert.equal((await code(email)).errorCode,'POLICY_NOT_PUBLISHED',kind+': the reissued invite opens signup again');
   const old=await db.member.findUniqueOrThrow({where:{id}});assert.notEqual(old.email,email);assert.equal(old.identity_hash,null,'the same person can verify again');
   if(kind==='self'){assert.equal(old.purged_at,null,'other personal data still waits for the 30-day purge');assert.equal(old.nickname,'재가입');}
   assert.equal(await db.platformAuditLog.count({where:{entity_id:again.data.invite.id,action:'admin.signup_invite_reissued'}}),1);
  }
 }finally{await db.platformAuditLog.deleteMany({where:{entity_id:{in:cases}}});await db.member.deleteMany({where:{id:{in:cases}}});}
});

test('2026-11-17 contract 8(3): special terms apply only inside their window, then the creator is back on the base terms; the 콩 minimum can be set on its own',async()=>{
 const {effectiveTerms}=require('../dist/src/platform/financial-policy');
 const row={platform_fee_bps:1000,special_starts_at:new Date('2026-12-01T00:00:00+09:00'),special_ends_at:new Date('2027-01-01T00:00:00+09:00')};
 assert.equal(effectiveTerms(row,new Date('2026-11-30T12:00:00+09:00')),null,'not yet');assert.equal(effectiveTerms(row,new Date('2026-12-15T12:00:00+09:00')),row);assert.equal(effectiveTerms(row,new Date('2027-01-01T00:00:00+09:00')),null,'ended: base terms again');
 assert.equal(effectiveTerms({platform_fee_bps:1000},new Date()).platform_fee_bps,1000,'no window: always in force');
 await db.creatorFinancialTerms.update({where:{member_id:memberId},data:{minimum_withdrawal_beans:300,special_ends_at:new Date(Date.now()+86400000)}});
 assert.equal((await withdrawalTerms(db,memberId)).minimumWithdrawalBeans,300);assert.equal((await paymentPolicy(db,memberId)).platformFeeBps,1500);
 await db.creatorFinancialTerms.update({where:{member_id:memberId},data:{special_ends_at:new Date(Date.now()-1000)}});
 assert.equal((await withdrawalTerms(db,memberId)).minimumWithdrawalBeans,1000,'after the end date the default 콩 minimum applies');assert.notEqual((await paymentPolicy(db,memberId)).platformFeeBps,1500,'after the end date the platform fee applies');
 await db.creatorFinancialTerms.update({where:{member_id:memberId},data:{minimum_withdrawal_beans:null,special_ends_at:null}});
});
