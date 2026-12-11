require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-11 user decision: console switch shows/hides bean features. Default on; off hides beanSupport and refuses new charges only.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('crypto'),{ConfigService}=require('@nestjs/config');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source,/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const {beanVisibility,setBeanVisibility,beanVisibilityKey}=require('../dist/src/platform/bean-visibility'),{BeansService}=require('../dist/src/platform/beans.service'),{PlatformService}=require('../dist/src/platform/service'),{PlatformFinanceService}=require('../dist/src/platform/finance.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient();let release,saved;const started=new Date(),operator={id:randomUUID()};
const config=new ConfigService({BEAN_LEDGER_ENABLED:'true',BEAN_LIVE_PAYMENTS_APPROVED:'true',BETA_MODE:'false'}),provider={configForClient:()=>({clientKey:'live_ck_synthetic'}),lookup:async()=>null},service=new PlatformService(db,undefined,config),finance=new PlatformFinanceService(service,provider,config,{}),beans=new BeansService(service,finance,provider,{},config),code=c=>e=>e.getResponse?.().code===c;
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);saved=await db.platformSetting.findUnique({where:{key:beanVisibilityKey}});await db.platformSetting.deleteMany({where:{key:beanVisibilityKey}});});
after(async()=>{try{await db.platformSetting.deleteMany({where:{key:beanVisibilityKey}});if(saved)await db.platformSetting.create({data:saved});await db.platformAuditLog.deleteMany({where:{entity_id:beanVisibilityKey,occurred_at:{gte:started}}});}finally{await db.$disconnect();await release?.();}});
test('bean visibility switch: on by default, off hides beanSupport and refuses new charges, audited',async()=>{
 assert.deepEqual(await beanVisibility(db),{visible:true},'on until an operator turns it off');
 assert.equal((await service.bootstrap()).beanSupport,true);
 await assert.rejects(setBeanVisibility(db,operator,'off'),code('INVALID_INPUT'));
 assert.deepEqual(await setBeanVisibility(db,operator,false),{visible:false});
 assert.equal((await service.bootstrap()).beanSupport,false,'screens hide bean UI');
 await assert.rejects(beans.createCharge(randomUUID(),{quantity:10,requestId:randomUUID()}),code('BEANS_PAUSED'));
 await setBeanVisibility(db,operator,true);
 assert.equal((await service.bootstrap()).beanSupport,true);
 assert.equal(await db.platformAuditLog.count({where:{action:'admin.bean_visibility_changed',entity_id:beanVisibilityKey,occurred_at:{gte:started}}}),2);
});
