require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
// Fake provider keys only make AiPhotoService.quota report allowed; no test calls a provider.
Object.assign(process.env,{LOCAL_AUTH_SECRET:'r'.repeat(64),DATA_ENCRYPTION_KEY:'r'.repeat(64),TELEGRAM_OPERATIONS_BOT_TOKEN:'',TELEGRAM_OPERATIONS_CHAT_ID:'',SMTP_HOST:'',BEAN_LEDGER_ENABLED:'false',AUTH_PROVIDER:'local',AI_PHOTO_BYTEPLUS_API_KEY:'test-only',AI_PHOTO_OPENAI_API_KEY:'test-only'});
const db=require('../dist/src/prisma/create-client').createPrismaClient(),{NestFactory}=require('@nestjs/core'),{PlatformModule}=require('../dist/src/platform/module'),{PlatformService}=require('../dist/src/platform/service'),{cookieParser,originGuard}=require('../dist/src/platform/middleware'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http');
// 2026-11-24 user request: operators send AI photo 이용권 to any member (creator or not); the member sees it in 알림센터.
// Units go to the reward balance (ai_heart_wallets.credits) that '○장 보유' already counts, never the paid shop ledger.
const members=[],admins=[],cookies={},ui='http://127.0.0.1:3003';let app,base,release,fan,creator,disabled;
async function api(path,body,user='editor',method=body?'POST':'GET',withOrigin=true){const r=await fetch(base+'/api/v1'+path,{method,headers:{'Content-Type':'application/json',...(withOrigin?{Origin:ui}:{}),...(cookies[user]?{Cookie:cookies[user]}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return{status:r.status,...await r.json()};}
async function makeMember(enabled=true,asCreator=false){const id=crypto.randomUUID();members.push(id);await db.member.create({data:{id,email:id+'@ai-credit.test.invalid',name:'AI 이용권 QA',nickname:'이용권QA'+id.slice(0,4),preferred_username:'ac_'+id.slice(0,8),password_hash:'unused',email_verified:true,status:'CONFIRMED',enabled}});if(asCreator)await db.creator.create({data:{user_id:id,handle:'ac_'+id.slice(0,8),display_name:'이용권 크리에이터',is_active:true}});return id;}
const rid=()=>'grant_'+crypto.randomUUID().replace(/-/g,'');
const credits=async id=>(await db.aiHeartWallet.findUnique({where:{user_id:id}}))?.credits??0;
const grant=(id,body,user='editor')=>api('/admin/members/'+id+'/ai-credits',{requestId:rid(),...body},user);
before(async()=>{
 release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const result=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(result.status,0,result.stdout+result.stderr);
 fan=await makeMember();creator=await makeMember(true,true);disabled=await makeMember(false);
 for(const [key,role,permissions]of[['super','SUPER_ADMIN',undefined],['viewer','MODERATOR',{members:{view:true}}],['editor','MODERATOR',{members:{view:true,update:true}}],['editor2','MODERATOR',{members:{view:true,update:true}}],['none','MODERATOR',{}]]){const a=await db.admin.create({data:{user_sub:crypto.randomUUID(),email:crypto.randomUUID()+'@ai-credit.test.invalid',name:'이용권 운영 QA '+key,role,...(permissions?{permissions}:{})}});admins.push(a);cookies[key]=await require('./admin-session.cjs')(db,a.id);}
 app=await NestFactory.create(PlatformModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use(originGuard(['http://127.0.0.1:3011'],[ui]));app.use((req,res,next)=>require('../dist/src/platform/request-context').requestContext.run({ip:'127.0.0.1',peerIp:'127.0.0.1',requestId:crypto.randomUUID()},next));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');base=await app.getUrl();
});
after(async()=>{await app?.close();try{await db.aiPhotoCreditGrant.deleteMany({where:{member_id:{in:members}}});await db.aiHeartWallet.deleteMany({where:{user_id:{in:members}}});await db.memberNotification.deleteMany({where:{member_id:{in:members}}});await db.platformAuditLog.deleteMany({where:{OR:[{actor_id:{in:admins.map(a=>a.user_sub)}},{entity_id:{in:members}}]}});await db.creator.deleteMany({where:{user_id:{in:members}}});await db.memberSession.deleteMany({where:{member_id:{in:members}}});await db.member.deleteMany({where:{id:{in:members}}});await db.admin.deleteMany({where:{id:{in:admins.map(a=>a.id)}}});}finally{await db.$disconnect();await release?.();}});

test('permissions: members.view lists, members.update sends and revokes; others and missing Origin are refused',async()=>{
 assert.equal((await api('/admin/members/'+fan+'/ai-credits',undefined,'anonymous')).status,401);
 assert.equal((await api('/admin/members/'+fan+'/ai-credits',undefined,'none')).status,403);
 assert.equal((await api('/admin/members/'+fan+'/ai-credits',undefined,'viewer')).status,200);
 assert.equal((await grant(fan,{quantity:1,reason:'권한 없는 운영자'},'viewer')).status,403);
 assert.equal((await grant(fan,{quantity:1,reason:'권한 없는 운영자'},'none')).status,403);
 assert.equal((await api('/admin/members/'+fan+'/ai-credits',{quantity:1,reason:'Origin 없는 요청',requestId:rid()},'editor','POST',false)).status,403);
 assert.equal(await credits(fan),0,'nothing credited by refused requests');
});

test('validation: half units up to 100, reason 5~200, message ≤100, requestId, unknown and disabled members',async()=>{
 for(const quantity of [0,0.25,1.3,100.5,101,-1,'1',null])assert.equal((await grant(fan,{quantity,reason:'수량 검증 사유'})).errorCode,'INVALID_QUANTITY',String(quantity));
 for(const reason of ['','네글자임','가'.repeat(201),undefined])assert.equal((await grant(fan,{quantity:1,reason})).errorCode,'INVALID_REASON',String(reason));
 assert.equal((await grant(fan,{quantity:1,reason:'메시지 길이 검증',memberMessage:'가'.repeat(101)})).errorCode,'INVALID_MESSAGE');
 for(const requestId of [undefined,'short','x'.repeat(101),'한글요청번호입니다'])assert.equal((await grant(fan,{quantity:1,reason:'요청 번호 검증',requestId})).errorCode,'INVALID_REQUEST',String(requestId));
 assert.equal((await grant(crypto.randomUUID(),{quantity:1,reason:'없는 회원 지급'})).errorCode,'MEMBER_NOT_FOUND');
 assert.equal((await grant(disabled,{quantity:1,reason:'비활성 회원 지급'})).errorCode,'MEMBER_DISABLED');
 assert.equal((await grant(fan,{quantity:100,reason:'상한 경계값 지급'})).status,201,'100 is allowed');
 assert.equal(await credits(fan),100);
 await db.aiHeartWallet.update({where:{user_id:fan},data:{credits:0}});await db.aiPhotoCreditGrant.deleteMany({where:{member_id:fan}});await db.memberNotification.deleteMany({where:{member_id:fan}});await db.platformAuditLog.deleteMany({where:{entity_id:fan,action:'admin.ai_credits_granted'}});
});

test('a fan and a creator both get the units in "○장 보유", one notification without the internal reason, no paid ledger',async()=>{
 const {AiPhotoService}=require('../dist/src/platform/ai-photo'),photos=app.get(AiPhotoService);
 for(const member of [fan,creator]){
  const before=await photos.quota(member);assert.equal(before.allowed,true);
  const r=await grant(member,{quantity:2.5,reason:'이벤트 당첨 보상(내부)',memberMessage:'이벤트 당첨을 축하해요'});assert.equal(r.status,201,JSON.stringify(r));assert.equal(r.data.duplicate,false);
  const after=await photos.quota(member);
  assert.equal(after.remaining-before.remaining,2.5,'shown balance grows by the grant');assert.equal(after.rewardRemaining,2.5);assert.equal(after.paidRemaining,0);
  assert.equal(await db.aiShopOrder.count({where:{creator_id:member}}),0,'paid shop ledger untouched');
  const notes=await db.memberNotification.findMany({where:{member_id:member}});assert.equal(notes.length,1);
  assert.equal(notes[0].type,'ai_credit');assert.equal(notes[0].path,'/studio/content/new');
  assert.equal(notes[0].text,'운영자가 AI 사진 이용권 2.5장을 보냈어요. “이벤트 당첨을 축하해요”');assert.ok(!notes[0].text.includes('내부'),'internal reason never shown');
  const boot=await app.get(PlatformService).bootstrap(member),shown=boot.data.notifications.find(n=>n.id===notes[0].id);
  assert.deepEqual({type:shown.type,href:shown.href},{type:'AI 이용권',href:'/service/studio/content/new'});
 }
 const plain=await grant(fan,{quantity:1,reason:'메시지 없는 지급'});assert.equal(plain.status,201);
 assert.ok((await db.memberNotification.findMany({where:{member_id:fan}})).some(n=>n.text==='운영자가 AI 사진 이용권 1장을 보냈어요.'),'no message, no quote');
 const list=await api('/admin/members/'+fan+'/ai-credits',undefined,'viewer');
 assert.equal(list.data.rewardCredits,3.5);assert.equal(list.data.max,100);assert.equal(list.data.items.length,2);
 assert.equal(list.data.items[1].reason,'이벤트 당첨 보상(내부)');assert.equal(list.data.items[1].memberMessage,'이벤트 당첨을 축하해요');assert.equal(list.data.items[1].grantedByName,'이용권 운영 QA editor');
 const audits=await db.platformAuditLog.findMany({where:{entity_id:{in:[fan,creator]},action:'admin.ai_credits_granted'}});
 assert.equal(audits.length,3);assert.ok(!JSON.stringify(audits).includes('이벤트 당첨'),'reason and message text not in audit');
});

test('same requestId credits once (sequential and concurrent); reused for another target/quantity/operator is 409',async()=>{
 const member=await makeMember(),requestId=rid(),body={quantity:3,reason:'중복 클릭 방지 확인',requestId};
 const [a,b]=await Promise.all([api('/admin/members/'+member+'/ai-credits',body),api('/admin/members/'+member+'/ai-credits',body)]);
 assert.deepEqual([a.status,b.status],[201,201]);assert.deepEqual([a.data.duplicate,b.data.duplicate].sort(),[false,true]);
 const again=await api('/admin/members/'+member+'/ai-credits',body);assert.equal(again.data.duplicate,true);assert.equal(again.data.id,a.data.id);
 assert.equal(await credits(member),3,'credited once');assert.equal(await db.memberNotification.count({where:{member_id:member}}),1,'one notification');
 assert.equal((await api('/admin/members/'+member+'/ai-credits',{...body,quantity:4})).errorCode,'REQUEST_REUSED');
 assert.equal((await api('/admin/members/'+fan+'/ai-credits',body)).errorCode,'REQUEST_REUSED');
 assert.equal((await api('/admin/members/'+member+'/ai-credits',body,'editor2')).errorCode,'REQUEST_REUSED');
 assert.equal(await credits(member),3);
});

test('revoke: only what is left of the grant, once, own member only; members.update required',async()=>{
 const member=await makeMember(),g=(await grant(member,{quantity:5,reason:'회수 시험 지급'})).data.id;
 assert.equal((await api('/admin/members/'+member+'/ai-credits/'+g+'/revoke',{reason:'권한 없는 회수'},'viewer')).status,403);
 assert.equal((await api('/admin/members/'+fan+'/ai-credits/'+g+'/revoke',{reason:'다른 회원 경로'})).errorCode,'GRANT_NOT_FOUND');
 assert.equal((await api('/admin/members/'+member+'/ai-credits/'+g+'/revoke',{reason:'짧음'})).errorCode,'INVALID_REASON');
 await db.aiHeartWallet.update({where:{user_id:member},data:{credits:{decrement:1.5}}});// the member used 1.5
 const r=await api('/admin/members/'+member+'/ai-credits/'+g+'/revoke',{reason:'잘못 보낸 지급 회수'});assert.equal(r.status,201,JSON.stringify(r));
 assert.equal(r.data.revoked,3.5);assert.equal(await credits(member),0,'used units stay used; the rest is taken back');
 assert.equal((await api('/admin/members/'+member+'/ai-credits/'+g+'/revoke',{reason:'두 번째 회수 시도'})).errorCode,'GRANT_REVOKED');
 const item=(await api('/admin/members/'+member+'/ai-credits',undefined,'viewer')).data.items[0];
 assert.deepEqual({status:item.status,revokedQuantity:item.revokedQuantity,revokeReason:item.revokeReason},{status:'revoked',revokedQuantity:3.5,revokeReason:'잘못 보낸 지급 회수'});
 // Fully used grant: nothing to revoke, record stays open.
 const used=(await grant(member,{quantity:1,reason:'모두 사용 시험'})).data.id;await db.aiHeartWallet.update({where:{user_id:member},data:{credits:0}});
 assert.equal((await api('/admin/members/'+member+'/ai-credits/'+used+'/revoke',{reason:'모두 쓴 뒤 회수'})).errorCode,'NOTHING_TO_REVOKE');
 assert.equal(await db.platformAuditLog.count({where:{entity_id:member,action:'admin.ai_credits_revoked'}}),1);
});
