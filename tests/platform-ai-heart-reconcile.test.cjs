require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-11-23 user decision: a heart credit reserved by an edit the process never finished (deploy, OOM) is returned by the
// worker after an hour; a recent (possibly running) reservation is kept; a second run returns nothing. Uses the isolated e2e DB.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const hearts=require('../dist/src/platform/ai-photo-hearts');
const users=[],uses=[];
before(async()=>{globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);});
after(async()=>{try{await db.aiHeartUse.deleteMany({where:{id:{in:uses}}});await db.aiHeartWallet.deleteMany({where:{user_id:{in:users}}});}finally{await db.$disconnect();await globalThis.__release?.();}});
const use=async(user,minutesAgo,status='reserved',units=1)=>{const id=randomUUID();uses.push(id);await db.aiHeartUse.create({data:{id,user_id:user,units,status,created_at:new Date(Date.now()-minutesAgo*60000)}});return id;};
const credits=async user=>(await db.aiHeartWallet.findUnique({where:{user_id:user}})).credits;
const status=async id=>(await db.aiHeartUse.findUnique({where:{id}})).status;

test('an hour-old reservation returns once; a recent one and finished ones stay',async()=>{
 const user=randomUUID();users.push(user);await db.aiHeartWallet.create({data:{user_id:user,hearts:0,credits:2}});
 const stale=await use(user,61,'reserved',0.5),recent=await use(user,10),consumed=await use(user,120,'consumed'),released=await use(user,120,'released');
 await hearts.releaseAbandonedHeartUses(db);
 assert.equal(await status(stale),'released');assert.equal(await credits(user),2.5,'0.5 credit back');
 assert.equal(await status(recent),'reserved','a reservation under an hour may still be running');
 assert.equal(await status(consumed),'consumed');assert.equal(await status(released),'released');
 await hearts.releaseAbandonedHeartUses(db);
 assert.equal(await credits(user),2.5,'a second run returns nothing');
 // A late finish of the interrupted edit must not credit again either.
 await hearts.finishHeartCredit(db,stale,false);assert.equal(await credits(user),2.5);
});
