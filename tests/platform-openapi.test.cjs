require('reflect-metadata');
const ADMIN_TOKEN='aa.'+'a'.repeat(43),DISABLED_TOKEN='aa.'+'d'.repeat(43);
const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
// This suite never loads .env, connects to a DB, sends mail or calls payment providers.
process.env.CREFANS_E2E='true';process.env.AUTH_PROVIDER='local';
process.env.LOCAL_AUTH_SECRET=randomBytes(64).toString('hex');
process.env.DATABASE_URL='mysql://unused:unused@127.0.0.1:1/openapi_no_connection';
process.env.TELEGRAM_OPERATIONS_BOT_TOKEN='';process.env.TELEGRAM_OPERATIONS_CHAT_ID='';
const {NestFactory}=require('@nestjs/core');
const {ROUTE_ARGS_METADATA,PATH_METADATA,METHOD_METADATA}=require('@nestjs/common/constants');
const Parser=require('@apidevtools/swagger-parser');
const {PlatformModule}=require('../dist/src/platform/module');
const {PrismaService}=require('../dist/src/prisma/prisma.service');
const {LocalMemberService}=require('../dist/src/auth/local/local-member.service');
const {PlatformOperationsService}=require('../dist/src/platform/operations.service');
const {PlatformService}=require('../dist/src/platform/service');
const {PlatformFinanceService}=require('../dist/src/platform/finance.service');
const {billingMethodView}=require('../dist/src/platform/billing-failures');
const {API_DOCS_PATH,API_DOCS_PAGES,buildPlatformOpenApi,installPlatformOpenApi}=require('../dist/src/platform/openapi');
const {endpoints}=require('../dist/src/platform/openapi-contract');
const {cookieParser}=require('../dist/src/platform/middleware');
const {PlatformExceptionFilter,EnvelopeInterceptor}=require('../dist/src/platform/http');
let app,base,document,documents,denyAdmin=false;
before(async()=>{
 app=await NestFactory.create(PlatformModule,{logger:false});
 const db=app.get(PrismaService),members=app.get(LocalMemberService);
 app.get(PlatformOperationsService).error=async()=>{};
 db.onModuleInit=async()=>{};db.onModuleDestroy=async()=>{};members.onModuleInit=async()=>{};
 members.validateToken=async token=>{if(!['admin','member','disabled-admin'].includes(token))throw Error('invalid test session');return{sub:token};};
 // Console docs use the separate operator session (admin_sessions), never a member session.
 const {digest}=require('../dist/src/auth/local/credentials'),future=new Date(Date.now()+3600000),operatorSessions={[digest(ADMIN_TOKEN)]:true,[digest(DISABLED_TOKEN)]:false};
 db.adminSession.findUnique=async({where})=>{if(denyAdmin)throw Error('private-db-failure');const active=operatorSessions[where.access_hash];return active===undefined?null:{access_until:future,expires_at:future,admin:{id:1,user_sub:'admin',name:'Test operator',role:'ADMIN',is_active:active,must_change_password:false}};};
 app.use(cookieParser());app.setGlobalPrefix('api/v1');
 app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());
 document=buildPlatformOpenApi(app);documents=installPlatformOpenApi(app);await app.listen(0,'127.0.0.1');base=await app.getUrl();
});
after(async()=>{await app?.close();});
const request=(path,cookie)=>fetch(base+path,{headers:cookie?{cookie}:{},redirect:'manual'});
test('OpenAPI 3 validates, has all runtime operations and no legacy controllers',async()=>{
 await Parser.validate(structuredClone(document));
 const operations=Object.entries(document.paths).flatMap(([path,item])=>Object.keys(item).filter(method=>['get','post','put','patch','delete','head','options'].includes(method)).map(method=>method+' '+path));
 assert.equal(operations.length,336);// +1 fan quota reset. +1 private library file.
 // 324: library source video. 323 (2026-11-24): +1 admin members/{id}/ai-library. 322 (2026-11-24): +2 admin guide-advisor-logs (list, detail). 320 (2026-11-24): +1 studio/content/caption. 319 (2026-11-24): +1 studio/replay-session. 318 (2026-11-24): +2 admin members/{id}/ai-history and its photo route. 316 (2026-11-24): +2 admin AI trial official-account comment create/delete. 314 (2026-11-24): +3 admin members/{id}/ai-credits (list, grant, revoke). 311 (2026-11-23): +1 public ai-photo/low-success-costumes. 310 (2026-11-22): +2 studio/ai-photo/library/source. 308 (2026-11-22): +1 admin ai-trials favorite. 307 (2026-11-22): +2 admin x-downloads (dev only). 305 (2026-11-22): +1 guest/ai-photo/shop-click. 304 (2026-11-21): +5 AI 사진 리뷰 (studio/guest review GET·POST, admin ai-photo-reviews). 299 (2026-11-21): +5 console 유입 분석 stats, 랜딩 링크 list/create/update/archive. 294 (2026-11-21): +1 guest/ai-photo/hearts. 293 (2026-11-21): +1 console landing-alert-cap. 292 (2026-11-20): +1 guest/replay-session. 291: +3 console AI 체험관리 (list, history, photo). 288 (2026-11-20): share link and visit replaced by one share-done. 289: +2 guest AI result share link and visit. 287: +1 public telemetry/share (2026-11-19). 286: +1 public telemetry/funnel, +1 console funnel-stats (2026-11-18); the earlier 281 was stale (actual 284 on prod d0637d3). 281: +1 console member phone reveal, +1 public shop products (2026-11-17); 279: +2 console closing payout get/post (2026-11-17); 277: +1 guest claim preview (2026-11-16); 276: +1 guest post edit (2026-11-16); 275: +2 signup phone start/confirm (2026-11-16); 273: +3 phone verification status/start/confirm (2026-11-16); 270: +4 studio AI subscription list/start/cancel/refund (2026-11-16); 266: +1 guest caption, +15 bank transfer (2026-11-16: payments/methods, instructions, ad order/refund, 11 console deposit routes).
 assert.deepEqual(operations.sort(),Object.keys(endpoints).sort());// 250: +1 studio partner-request (2026-11-15); 249: +6 signed-out AI photo trial (guest session get/post, content, ai-photo/edit, claim, media/guest) (2026-11-15); 225: +3 console AI photo reset tickets, +1 studio reset-ticket use (2026-11-13); 221: +2 console AI photo quota reset per creator/all (2026-11-13); 219: +1 user comment like (2026-11-13); 218: +2 console payout list/account reveal (2026-11-10); 216: +1 user post search (2026-11-08); 215: +2 studio AI photo quota/edit (2026-11-08); 213: +4 console AI photo allow-list (2026-11-08); 209: +1 guide advisor (user POST guide/advisor, 2026-11-07); 208: +2 post visibility (studio PUT content/:id/visibility, admin POST posts/:id/visibility, 2026-11-07). 206: +1 admin membership withdrawal reject after a refund (2026-11-07). 205: +1 admin subscription full refund (2026-11-06). 204: +1 admin subscription immediate cancel (2026-11-06). 203: +2 admin memberships/subscriptions (2026-11-06). 171: +4 manual payout routes, +1 GET categories (2026-10-31), +1 PUT me/profile/photos, +1 GET me/referral, +3 admin referrals, +1 GET media/:id/status, +1 POST admin/referrals/:id/revoke (2026-11-02) (2026-11-01)
 assert.ok(operations.every(key=>key.includes(' /api/v1/')));assert.equal(document.info.version,'v1');
 assert.equal(document.components.securitySchemes.memberSession.name,'access_token');
 assert.deepEqual(document.paths['/api/v1/media/{id}/library-file'].get.security,[{memberSession:[]}]);
 assert.equal(document.paths['/api/v1/admin/me'].get.security[0].adminSession.length,0);assert.equal(document.paths['/api/v1/admin/me'].get.security[0].memberSession,undefined,'console uses the operator session only');assert.equal(document.components.securitySchemes.adminSession.name,'admin_access_token');
});
test('named Body/Query parameters from every controller are documented',()=>{
 const controllers=Reflect.getMetadata('controllers',PlatformModule);
 for(const c of controllers)for(const method of Object.getOwnPropertyNames(c.prototype)){
  const handler=c.prototype[method];if(typeof handler!=='function'||Reflect.getMetadata(METHOD_METADATA,handler)===undefined)continue;
  const path='/api/v1/'+[Reflect.getMetadata(PATH_METADATA,c),Reflect.getMetadata(PATH_METADATA,handler)].filter(x=>x&&x!=='/').join('/').replace(/:([^/]+)/g,'{$1}');
  const op=Object.values(document.paths[path]).find(o=>o.operationId===c.name+'_'+method);
  assert.ok(op,path);const metadata=Reflect.getMetadata(ROUTE_ARGS_METADATA,c,method)||{};
  for(const [key,param]of Object.entries(metadata)){
   if(typeof param.data!=='string')continue;
   if(key.startsWith('3:'))assert.ok(op.requestBody?.content['application/json'].schema.properties[param.data],path+' body '+param.data);
   if(key.startsWith('4:'))assert.ok(op.parameters.some(p=>p.in==='query'&&p.name===param.data),path+' query '+param.data);
  }
 }
});
test('missing and stale contracts fail generation, with restored positive control',()=>{
 const key='get /api/v1/health',saved=endpoints[key];
 try{delete endpoints[key];assert.throws(()=>buildPlatformOpenApi(app),/Missing OpenAPI contract/);}finally{endpoints[key]=saved;}
 try{endpoints['get /api/v1/stale-doc']=saved;assert.throws(()=>buildPlatformOpenApi(app),/without controller/);}finally{delete endpoints['get /api/v1/stale-doc'];}
 assert.ok(buildPlatformOpenApi(app).paths['/api/v1/health']);
});
test('HTML, JSON, YAML, assets, trailing slash and encoded path require login',async()=>{
 for(const path of Object.values(API_DOCS_PAGES))for(const suffix of ['', '/', '/openapi.json','/openapi.yaml','/swagger-ui-init.js','/swagger-ui-bundle.js','/swagger-ui.css']){
  const response=await request(path+suffix);assert.equal(response.status,401,suffix);
  assert.equal((await response.json()).errorCode,'UNAUTHORIZED');assert.match(response.headers.get('cache-control'),/no-store/);
 }
 for(const path of Object.values(API_DOCS_PAGES))for(const cookie of ['access_token=expired','refresh_token=admin','access_token=member','admin_access_token=expired'])assert.equal((await request(path+'/openapi.json',cookie)).status,401);
 for(const audience of ['user','studio','console'])for(const path of ['/api/v1/admin/%64ocs/'+audience+'/openapi.json','/api/v1/admin/docs%2f'+audience+'/openapi.json'])assert.notEqual((await request(path)).status,200);
});
test('regular members and inactive operators cannot read or load docs',async()=>{
 for(const path of Object.values(API_DOCS_PAGES))for(const cookie of ['access_token=member','admin_access_token='+DISABLED_TOKEN])for(const suffix of ['', '/openapi.json','/openapi.yaml','/swagger-ui-bundle.js']){
  const response=await request(path+suffix,cookie);assert.equal(response.status,401);assert.equal((await response.json()).errorCode,'UNAUTHORIZED');
 }
});
test('active administrator can load local assets and both export formats; unsafe UI actions disabled',async()=>{
 for(const [audience,path]of Object.entries(API_DOCS_PAGES))for(const suffix of ['', '/openapi.json','/openapi.yaml','/swagger-ui.css','/swagger-ui-bundle.js','/swagger-ui-init.js']){
  const response=await request(path+suffix,'admin_access_token='+ADMIN_TOKEN);assert.equal(response.status,200,suffix);
  assert.match(response.headers.get('x-robots-tag'),/noindex/);assert.equal(response.headers.get('x-frame-options'),'DENY');assert.match(response.headers.get('content-security-policy'),/connect-src 'self'/);
  const content=await response.text();
  if(suffix==='')assert.ok(content.includes(documents[audience].info.title));
  if(suffix==='/openapi.json')assert.deepEqual(JSON.parse(content),JSON.parse(JSON.stringify(documents[audience])));
  if(suffix==='/openapi.yaml')assert.match(content,/openapi: 3\.0\.0/);
  if(suffix==='/swagger-ui-init.js'){assert.match(content,/"supportedSubmitMethods": \[\]/);assert.match(content,/"validatorUrl": null/);assert.match(content,/"persistAuthorization": false/);}
 }
 for(const path of ['/api/v1/admin/docs/openapi.json','/api/v1/admin/docs/openapi.yaml','/api/v1/admin/docs-json','/api/v1/admin/docs-yaml','/api-json','/api-yaml','/api/docs'])assert.equal((await request(path,'admin_access_token='+ADMIN_TOKEN)).status,404);
});
test('guard backend failure is closed and never exposes internal exception',async()=>{
 denyAdmin=true;
 try{for(const path of Object.values(API_DOCS_PAGES)){const response=await request(path+'/openapi.json','admin_access_token='+ADMIN_TOKEN);assert.equal(response.status,500);assert.doesNotMatch(await response.text(),/private-db-failure|openapi/);}}finally{denyAdmin=false;}
});
test('photo balances accept half units and reject quarters in every editor response',()=>{
 const Ajv=require('ajv'),validator=new Ajv();
 const endpoints=[
  ['get','guest/session',['remaining']],
  ['post','guest/ai-photo/edit',['remaining']],
  ['get','studio/ai-photo/quota',['remaining','paidRemaining','rewardRemaining']],
  ['post','studio/ai-photo/edit',['remaining']],
  ['post','studio/ai-photo/hearts',['remaining','credits']],
  ['post','studio/ai-photo/reset-ticket',['remaining']]
 ];
 for(const [method,path,fields] of endpoints){
  const success=document.paths['/api/v1/'+path][method].responses[method==='post'?'201':'200'];
  const properties=success.content['application/json'].schema.properties.data.properties;
  for(const field of fields){
   assert.ok(properties[field],path+' '+field);
   const validates=validator.compile(properties[field]);
   for(const value of [0,0.5,1,9.5])assert.equal(validates(value),true,path+' '+field);
   for(const value of [0.25,-0.5,'9.5'])assert.equal(validates(value),false,path+' '+field);
  }
 }
});

test('documented serializers use the current response field names',async()=>{
 const schema=document.components.schemas;
 const check=(name,value)=>assert.deepEqual(Object.keys(schema[name].properties).sort(),Object.keys(value).sort(),name);
 const finance=new PlatformFinanceService({}, {}, {}, {});
 check('Order',finance.orderView({id:'example',membership_id:'plan',amount:100,status:'pending',snapshot:{},expires_at:new Date()}));
 check('Account',finance.accountView({}));check('Withdrawal',finance.withdrawalView({created_at:new Date()}));check('BillingMethod',billingMethodView({}));
 const service=new PlatformService({$queryRaw:async()=>[{count:0n}],creator:{findUnique:async()=>({comments_enabled:true})}});service.consumeContent=async()=>true;
 const post=await service.post({id:'example',user_sub:'creator',medias:[],created_at:new Date()});check('Post',post);
 assert.equal(document.paths['/api/v1/studio/content'].post.requestBody.content['application/json'].schema.properties.body.maxLength,10000);
 const deletion=document.paths['/api/v1/studio/content/{id}/delete'].post.requestBody.content['application/json'].schema;assert.deepEqual(deletion.required,['confirmation']);assert.equal(deletion.properties.confirmation.type,'string');
 assert.equal(document.paths['/api/v1/me/inquiries'].post.requestBody.content['application/json'].schema.properties.title.maxLength,80);
});
test('media is documented as binary, JSON APIs have common envelope, key material has no real examples',()=>{
 for(const [path,methods]of Object.entries(document.paths))for(const [method,op]of Object.entries(methods)){
  const success=op.responses[path==='/api/v1/beans/webhook'?'200':method==='post'?'201':'200'];if(!success)continue;
  if(path.endsWith('/file')||path.endsWith('/origin-file')||path.endsWith('/library-file')||path.endsWith('/source-video')){assert.equal(success.content['application/octet-stream'].schema.format,'binary');assert.ok(op.responses['206']);}
  else if(path.endsWith('/thumbnail'))assert.equal(success.content['image/jpeg'].schema.format,'binary');
  else if(['/api/v1/categories/{id}/icon/{version}','/api/v1/admin/categories/{id}/icon/{version}'].includes(path))assert.equal(success.content['image/webp'].schema.format,'binary');
  else if(path==='/api/v1/media/posts/{id}/share-image'){assert.equal(success.content['image/jpeg'].schema.format,'binary');assert.ok(op.responses['302']);}
  else if(path==='/api/v1/marketing/unsubscribe'&&method==='get')assert.equal(success.content['text/html'].schema.type,'string');
  else assert.deepEqual(success.content['application/json'].schema.required,['success','data','errorMessage','errorCode']);
 }
 assert.doesNotMatch(JSON.stringify(document),/test_sk_|live_sk_|BEGIN PRIVATE KEY|smtp\.gmail|@gmail\.com/);
});

test('three valid documents isolate business APIs, retain required shared calls and cover all operations',async()=>{
 const operations=doc=>Object.entries(doc.paths).flatMap(([path,item])=>Object.keys(item).map(method=>method+' '+path));
 const user=operations(documents.user),studio=operations(documents.studio),console=operations(documents.console);
 assert.equal(user.length,120);// 2026-11-23: +1 ai-photo/low-success-costumes. 2026-11-22: +1 guest/ai-photo/shop-click. 2026-11-21: +2 guest/ai-photo/review GET·POST. 2026-11-21: +1 guest/ai-photo/hearts. 2026-11-20: +1 guest/replay-session. 2026-11-20: share link and visit replaced by share-done. +2 guest AI result share link and visit. 2026-11-19: +1 telemetry/share. 2026-11-18: +1 telemetry/funnel; the earlier 107 was stale (actual 108 on prod d0637d3). 2026-11-17: +1 public shop products. 2026-11-16: +1 guest claim preview, +1 guest post edit, +2 signup phone, +3 phone verification, +1 guest caption, +2 payment methods/instructions.
 // 2026-11-15: +6 signed-out AI photo trial routes.
 assert.equal(studio.length,81);// 2026-11-24: +1 studio/content/caption. 2026-11-24: +1 studio/replay-session. 2026-11-22: +2 studio/ai-photo/library/source GET·POST. 2026-11-21: +2 studio/ai-photo/review GET·POST. 2026-11-16: +2 advertising order/refund, +4 AI subscription.
 // 2026-11-15: +1 studio partner-request.
 assert.equal(console.length,157);// +1 library source video. 2026-11-24: +1 console members/{id}/ai-library. 2026-11-24: +2 console guide-advisor-logs (list, detail). 2026-11-24: +2 console members/{id}/ai-history (history, photo). 2026-11-24: +2 console ai-trials official-account comment create/delete. 2026-11-24: +3 console members/{id}/ai-credits. 2026-11-22: +1 console ai-trials favorite. 2026-11-22: +2 console x-downloads (dev only). 2026-11-21: +1 console ai-photo-reviews. 2026-11-21: +5 console landing-utm-stats, landing-links (4). 2026-11-21: +1 console landing-alert-cap (settings.update). 2026-11-20: +3 console AI 체험관리. 2026-11-18: +1 console funnel-stats; the earlier 124 was stale (126 before this change). 2026-11-17: +1 member phone reveal. +2 closing payout (contract 12(2)). 2026-11-16: +11 console bank transfer (account, payments, cash receipts, manual refunds).
 // 2026-11-13: +1 studio, +3 console AI photo reset tickets. 2026-11-13: +2 console AI photo quota reset. 2026-11-13: +1 user comment like. 2026-11-10: +2 console payout list/account reveal. 2026-11-08: +4 console AI photo allow-list. 2026-11-07: +1 user guide advisor, +1 studio, +1 console post visibility; +1 console withdrawal reject
 assert.deepEqual([...new Set([...user,...studio,...console])].sort(),operations(document).sort());
 const auth=['post /api/v1/auth/login','post /api/v1/auth/logout','post /api/v1/auth/refresh'];
 assert.deepEqual(user.filter(key=>console.includes(key)).sort(),auth);
 assert.deepEqual(studio.filter(key=>console.includes(key)).sort(),auth);
 assert.deepEqual(user.filter(key=>studio.includes(key)).sort(),[...auth,'get /api/v1/session','get /api/v1/bootstrap','get /api/v1/common','post /api/v1/identity/start','post /api/v1/identity/status','post /api/v1/media','get /api/v1/media/{id}/file','get /api/v1/media/{id}/origin-file','get /api/v1/media/{id}/library-file','get /api/v1/media/{id}/status','get /api/v1/media/{id}/thumbnail','post /api/v1/members/{id}/messages','put /api/v1/members/{id}/messages/read','put /api/v1/members/{id}/block','post /api/v1/reports','post /api/v1/telemetry/browser-errors'].sort());
 assert.ok(user.every(key=>!key.includes('/api/v1/admin/')&&!key.includes('/api/v1/studio/')));
 assert.ok(studio.every(key=>!key.includes('/api/v1/admin/')));
 for(const path of Object.keys(document.paths).filter(path=>path.startsWith('/api/v1/studio/')))assert.ok(documents.studio.paths[path],path);
 assert.ok(!documents.studio.paths['/api/v1/checkout']);assert.ok(!documents.studio.paths['/api/v1/billing/methods']);
 assert.ok(!documents.console.paths['/api/v1/studio/overview']);assert.ok(!documents.console.paths['/api/v1/checkout']);
 assert.ok(!documents.user.components.schemas.AuditEvent);assert.ok(!documents.studio.components.schemas.AuditEvent);assert.ok(!documents.console.components.schemas.Post);
 assert.ok(!documents.user.components.schemas.Finance);assert.ok(documents.studio.components.schemas.Finance);
 assert.ok(!documents.console.components.securitySchemes.passSignature);assert.ok(documents.user.components.securitySchemes.passSignature);
 assert.deepEqual(Object.keys(documents),['user','studio','console']);
 for(const doc of Object.values(documents))await Parser.validate(structuredClone(doc));
});
test('entry redirects to user page, all three pages link to each other and HEAD stays protected',async()=>{
 const entry=await request(API_DOCS_PATH,'admin_access_token='+ADMIN_TOKEN);assert.equal(entry.status,302);assert.equal(entry.headers.get('location'),API_DOCS_PAGES.user);
 assert.equal((await request(API_DOCS_PATH)).status,401);
 for(const [audience,path]of Object.entries(API_DOCS_PAGES)){
  for(const link of Object.values(API_DOCS_PAGES))assert.ok(documents[audience].info.description.includes(link));
  const response=await fetch(base+path+'/openapi.json',{method:'HEAD'});assert.equal(response.status,401);
  const init=await request(path+'/swagger-ui-init.js','admin_access_token='+ADMIN_TOKEN);assert.ok((await init.text()).includes(documents[audience].info.title));
 }
});

test('promotion event routes require a member session and derive the recipient from it',async()=>{
 const {BeansService}=require('../dist/src/platform/beans.service'),beans=app.get(BeansService),originalGet=beans.promotionEvent,originalClaim=beans.claimPromotionEvent,calls=[];
 beans.promotionEvent=async member=>{calls.push(['get',member]);return{status:'available',quantity:100,claimedAt:null};};
 beans.claimPromotionEvent=async(member,body)=>{calls.push(['post',member,body]);return{status:'claimed',quantity:100,claimedAt:'2026-11-03T00:00:00.000Z'};};
 try{for(const [path,method] of [['events/promotion-beans','GET'],['events/promotion-beans/claim','POST']]){
  for(const cookie of ['', 'access_token=invalid']){const r=await fetch(base+'/api/v1/'+path,{method,headers:{cookie,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});assert.equal(r.status,401);}
  assert.equal(calls.length,method==='GET'?0:1);
  const r=await fetch(base+'/api/v1/'+path,{method,headers:{cookie:'access_token=member','Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})});assert.ok(r.ok);assert.equal((await r.json()).success,true);
 }
 assert.deepEqual(calls,[['get','member'],['post','member',{}]]);
 }finally{beans.promotionEvent=originalGet;beans.claimPromotionEvent=originalClaim;}
});

test('founding badge routes are authenticated and only forward the current session member',async()=>{
 const service=app.get(PlatformService),names=['foundingBadge','claimBadge','badgeVisibility'],originals=names.map(n=>service[n]),calls=[];
 for(const name of names)service[name]=async(...args)=>{calls.push([name,...args]);return{status:'claimed',visible:true,claimedAt:'2026-11-03T00:00:00Z'};};
 try{for(const [index,[path,method,body]]of [['events/founding-badge','GET'],['events/founding-badge/claim','POST',{}],['me/founding-badge','PUT',{visible:false}]].entries()){
  for(const cookie of ['', 'access_token=invalid'])assert.equal((await fetch(base+'/api/v1/'+path,{method,headers:{cookie,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})})).status,401);
  assert.equal(calls.length,index);
  const result=await fetch(base+'/api/v1/'+path,{method,headers:{cookie:'access_token=member','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});assert.ok(result.ok);
 }
 assert.deepEqual(calls,[['foundingBadge','member'],['claimBadge','member',{}],['badgeVisibility','member',{visible:false}]]);
 }finally{names.forEach((n,i)=>service[n]=originals[i]);}
});

test('resume route requires member authentication and forwards the consent and session owner',async()=>{
 const finance=app.get(PlatformFinanceService),original=finance.resumeSubscription,calls=[];
 finance.resumeSubscription=async(...args)=>{calls.push(args);return{message:'재개 완료'};};
 try{
  const path=base+'/api/v1/subscriptions/test-subscription/resume',body={renewAt:'2030-02-01',price:10000,paymentTerms:'2026-11-02.1'};
  const missing=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(missing.status,401);assert.equal(calls.length,0);
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:'access_token=member'},body:JSON.stringify(body)});assert.equal(response.status,201);assert.deepEqual(calls,[['member','test-subscription',body]]);assert.equal((await response.json()).success,true);
 }finally{finance.resumeSubscription=original;}
});

test('prompt tools expose the four versioned contracts with bounded input and member-only library',()=>{
 for(const path of ['/api/v1/studio/ai-photo/translate','/api/v1/guest/ai-photo/translate']){
  const op=document.paths[path].post,body=op.requestBody.content['application/json'].schema;
  assert.deepEqual(body.properties.language.enum,['ja','zh','ko','en']);assert.equal(body.properties.prompt.maxLength,2000);
 }
 const library=document.paths['/api/v1/studio/ai-photo/prompts'];assert.ok(library.get&&library.post);assert.deepEqual(library.get.security,[{memberSession:[]}]);assert.deepEqual(library.post.security,[{memberSession:[]}]);
});

test('photo recovery receipt routes are registered before server listen and document job queries',()=>{
 for(const scope of ['guest','studio']){
  const route=document.paths['/api/v1/'+scope+'/ai-photo/edit-status'];assert.ok(route?.get,'runtime status route exists');assert.ok(route.get.parameters.some(p=>p.in==='query'&&p.name==='job'));
 }
});
test('face profile operations have member-only startup contracts and edit opt-in field',async()=>{const path='/api/v1/studio/ai-photo/face-profile';for(const method of ['get','post'])assert.deepEqual(document.paths[path][method].security,[{memberSession:[]}]);const schema=document.paths[path].post.requestBody.content['application/json'].schema;assert.equal(schema.properties.ids.maxItems,5);assert.equal(schema.properties.ids.uniqueItems,true);const edit=document.paths['/api/v1/studio/ai-photo/edit'].post.requestBody.content['multipart/form-data'].schema;assert.ok(edit.properties.useFaceProfile);assert.ok(edit.properties.kind.enum.includes('face'));assert.ok(!document.paths['/api/v1/guest/ai-photo/edit'].post.requestBody.content['multipart/form-data'].schema.properties.useFaceProfile);await Parser.validate(structuredClone(document));});

test('standard face HTTP routes authenticate and derive owner from session',async()=>{const {AiPhotoService}=require('../dist/src/platform/ai-photo'),photos=app.get(AiPhotoService),names=['faceHistory','applyStandardFace','startStandardFace','deleteFaceHistory'],originals=names.map(n=>photos[n]),calls=[];names.forEach(n=>photos[n]=async(...args)=>{calls.push([n,...args]);return {items:[]}});try{for(const [i,[suffix,method]]of [['history','GET'],['apply','POST'],['generate','POST'],['history/remove','POST']].entries()){const path=base+'/api/v1/studio/ai-photo/face-profile/'+suffix;assert.deepEqual(document.paths['/api/v1/studio/ai-photo/face-profile/'+suffix][method.toLowerCase()].security,[{memberSession:[]}]);for(const cookie of ['','access_token=invalid'])assert.equal((await fetch(path,{method,headers:{cookie,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({owner:'other'})}:{})})).status,401);assert.equal(calls.length,i);const r=await fetch(path,{method,headers:{cookie:'access_token=member','Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify({owner:'other'})}:{})});assert.ok(r.ok);assert.equal(calls.at(-1)[1],'member');}}finally{names.forEach((n,i)=>photos[n]=originals[i]);}});
test('operator standard-face history requires operator members.view, streams privately and registers startup contracts',async()=>{const module=require('../dist/src/platform/admin-standard-faces'),{AiTrialsAdminController}=require('../dist/src/platform/admin-ai-trials.controller'),photos=app.get(AiTrialsAdminController),db=app.get(PrismaService),fs=require('fs'),os=require('os'),path=require('path');const originals=[module.adminStandardFaces,module.adminStandardFaceMedia,photos.config,db.adminSession.findUnique],calls=[],root=fs.mkdtempSync(path.join(os.tmpdir(),'operator-standard-')),media='ffffffff-1111-4111-8111-111111111111';fs.writeFileSync(path.join(root,media),'synthetic-face-bytes');module.adminStandardFaces=async(_db,admin,id,query)=>{calls.push({kind:'list',id,query});return{items:[],total:0}};module.adminStandardFaceMedia=async(_db,admin,id,m)=>{calls.push({kind:'file',id,media:m});return{mime_type:'image/png',s3_upload_key:'local/'+media,file_name:media}};photos.config={get:k=>k==='MEDIA_ROOT'?root:undefined};try{const paths=['/api/v1/admin/members/member/standard-faces','/api/v1/admin/members/member/standard-faces/'+media+'/file'];for(const p of paths){for(const cookie of ['', 'access_token=member'])assert.equal((await request(p,cookie)).status,401);}assert.equal(calls.length,0);db.adminSession.findUnique=async args=>{const s=await originals[3](args);return s?{...s,admin:{...s.admin,permissions:{}}}:s};assert.equal((await request(paths[0],'admin_access_token='+ADMIN_TOKEN)).status,403);assert.equal(calls.length,0);db.adminSession.findUnique=originals[3];const list=await request(paths[0]+'?page=2&eventPage=3','admin_access_token='+ADMIN_TOKEN);assert.equal(list.status,200);assert.equal(list.headers.get('cache-control'),'private, no-store');const file=await request(paths[1],'admin_access_token='+ADMIN_TOKEN);assert.equal(file.status,200);assert.equal(file.headers.get('cache-control'),'private, no-store');assert.equal(await file.text(),'synthetic-face-bytes');assert.deepEqual(calls.map(c=>c.id),['member','member']);assert.equal(calls[0].query.page,'2');for(const p of ['/api/v1/admin/members/{id}/standard-faces','/api/v1/admin/members/{id}/standard-faces/{mediaId}/file'])assert.deepEqual(document.paths[p].get.security,[{adminSession:[]}]);assert.equal(document.paths['/api/v1/admin/members/{id}/standard-faces/{mediaId}/file'].get.responses['200'].content['image/webp'].schema.format,'binary');await Parser.validate(structuredClone(document));}finally{[module.adminStandardFaces,module.adminStandardFaceMedia,photos.config,db.adminSession.findUnique]=originals;fs.rmSync(root,{recursive:true,force:true})}});
test('single-ticket promotional reward descriptions retain valid authenticated guest contracts',async()=>{await Parser.validate(structuredClone(document));assert.match(document.paths['/api/v1/guest/session'].get.description,/첫 게시 보상 1장/);assert.match(document.paths['/api/v1/guest/content'].post.description,/이용권 1장 지급/);assert.match(document.paths['/api/v1/guest/ai-photo/share-done'].post.description,/이용권 1장/);});
