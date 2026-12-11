require('reflect-metadata');require('dotenv').config({path:'.local/platform.env'});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev(?:\?|$)/);
const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {Module}=require('@nestjs/common'),{NestFactory}=require('@nestjs/core');
const {AiPhotoController,AiPhotoService}=require('../dist/src/platform/ai-photo'),{PlatformAuthGuard}=require('../dist/src/platform/platform-auth.guard');
const {LocalMemberService}=require('../dist/src/auth/local/local-member.service'),{EnvelopeInterceptor,PlatformExceptionFilter}=require('../dist/src/platform/http');
const {cookieParser,originGuard}=require('../dist/src/platform/middleware'),{listSavedPrompts,saveSavedPrompt,savedPromptKey}=require('../dist/src/platform/ai-photo-prompts');
const {GuestController,GuestService}=require('../dist/src/platform/guest'),{GuestCaptionService}=require('../dist/src/platform/guest-caption');
const {PlatformStudioController}=require('../dist/src/platform/studio.controller'),{PlatformStudioService}=require('../dist/src/platform/studio.service'),{PlatformOperationsService}=require('../dist/src/platform/operations.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),a=randomUUID(),b=randomUUID(),concurrent=randomUUID(),full=randomUUID(),members=[a,b,concurrent,full],allowed='https://prompt-tests.invalid';let app,origin,release;
before(async()=>{
 release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);await db.$connect();
 const memberService={validateToken:async token=>{if(!members.includes(token))throw Error('invalid');return{sub:token}},limit:async()=>{}};
 const photos=Object.create(AiPhotoService.prototype);photos.service={db,member:async sub=>{assert.ok(members.includes(sub));}};photos.limiter=memberService;
 const config={get:key=>key==='AI_PHOTO_OPENAI_API_KEY'?'synthetic-provider-key':key==='LOCAL_AUTH_SECRET'?'s'.repeat(64):undefined};
 const captions=new GuestCaptionService(config,memberService);captions.fetcher=async uri=>({ok:true,json:async()=>uri.endsWith('/moderations')?{results:[{flagged:false}]}:{output:[{type:'message',content:[{type:'output_text',text:'{"prompt":"synthetic translation"}'}]}]}});
 const guests=new GuestService({db},config,memberService);
 class TestModule{};Module({controllers:[AiPhotoController,PlatformStudioController,GuestController],providers:[{provide:GuestService,useValue:guests},{provide:GuestCaptionService,useValue:captions},{provide:PlatformStudioService,useValue:{db}},{provide:PlatformOperationsService,useValue:{}},{provide:AiPhotoService,useValue:photos},PlatformAuthGuard,{provide:LocalMemberService,useValue:memberService}]})(TestModule);
 app=await NestFactory.create(TestModule,{logger:false});app.setGlobalPrefix('api/v1');app.use(cookieParser());app.use(originGuard([allowed],[]));app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());await app.listen(0,'127.0.0.1');origin=await app.getUrl();
});
after(async()=>{await app?.close();await db.platformSetting.deleteMany({where:{key:{in:members.map(savedPromptKey)}}});await db.$disconnect();await release?.();});
async function request(member,body,requestOrigin=allowed){const response=await fetch(origin+'/api/v1/studio/ai-photo/prompts',{method:body?'POST':'GET',headers:{...(member?{Cookie:'access_token='+member}:{}),Origin:requestOrigin,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return{status:response.status,cache:response.headers.get('cache-control'),body:await response.json()};}
test('actual auth/Origin guards deny missing/invalid member cookies and cross-origin writes',async()=>{
 for(const member of [null,'invalid'])assert.equal((await request(member)).status,401);
 assert.equal((await request(a,{title:'title',prompt:'text'},'https://other.invalid')).status,403);
 assert.equal((await request(null,{title:'title',prompt:'text'})).status,401);
 assert.equal((await db.platformSetting.findMany({where:{key:{in:[savedPromptKey(a),savedPromptKey(b)]}}})).length,0);
});
test('member-scoped CRUD persists, ignores claimed owner, prevents another member id, and disables caching',async()=>{
 const one=await request(a,{title:'  포즈  ',prompt:'얼굴은 유지해 줘.',userId:b});assert.equal(one.status,201);const id=one.body.data.item.id;
 const other=await request(b,{title:'Bob',prompt:'배경을 유지해 줘.'});const otherId=other.body.data.item.id;
 const list=await request(a);assert.equal(list.cache,'no-store');assert.equal(list.body.data.items[0].title,'포즈');assert.equal((await request(b)).body.data.items.length,1);
 assert.equal((await request(a,{id:otherId,title:'attack',prompt:'attack',userId:b})).status,404);
 assert.equal((await request(a,{id:otherId,remove:true})).status,404);
 assert.equal((await request(a,{id,title:'수정',prompt:'일본어 문장'})).body.data.item.title,'수정');
 assert.equal((await request(a,{id,remove:true})).body.data.removed,true);assert.equal((await request(a)).body.data.items.length,0);assert.equal((await request(b)).body.data.items[0].id,otherId);
});
test('negative controls refuse empty/overlong saved input, invalid id and technical storage bound',async()=>{
 for(const input of [{title:'',prompt:'x'},{title:'x',prompt:' '},{title:'x'.repeat(61),prompt:'x'},{title:'x',prompt:'x'.repeat(2001)},{id:'invalid',remove:true}])assert.equal((await request(a,input)).status,400);
 await db.platformSetting.create({data:{key:savedPromptKey(full),value:{items:Array.from({length:100},()=>({id:randomUUID(),title:'test',prompt:'text',updatedAt:new Date().toISOString()}))}}});
 const result=await request(full,{title:'overflow',prompt:'text'});assert.equal(result.status,400);assert.equal(result.body.errorCode,'PROMPT_LIBRARY_FULL');assert.equal((await listSavedPrompts(db,full)).items.length,100);
});
test('first simultaneous saves to the same member do not lose entries',async()=>{
 await Promise.all(Array.from({length:12},(_,index)=>saveSavedPrompt(db,concurrent,{title:'entry-'+index,prompt:'synthetic '+index})));
 const result=await listSavedPrompts(db,concurrent);assert.equal(result.items.length,12);assert.equal(new Set(result.items.map(item=>item.title)).size,12);
});

test('member and guest translation routes require their own sessions; a guest cookie never opens the member library',async()=>{
 const post=async(path,cookie)=>{const response=await fetch(origin+'/api/v1/'+path,{method:'POST',headers:{Origin:allowed,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify({prompt:'original',language:'en'})});return{status:response.status,body:await response.json()};};
 assert.equal((await post('studio/ai-photo/translate')).status,401);
 assert.equal((await post('guest/ai-photo/translate')).status,401);
 assert.equal((await post('studio/ai-photo/translate','access_token='+a)).body.data.prompt,'synthetic translation');
 assert.equal((await post('guest/ai-photo/translate','cf_guest='+'g'.repeat(43))).body.data.prompt,'synthetic translation');
 const response=await fetch(origin+'/api/v1/studio/ai-photo/prompts',{headers:{Cookie:'cf_guest='+'g'.repeat(43)}});assert.equal(response.status,401);
});
