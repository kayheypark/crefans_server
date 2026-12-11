require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
// 2026-12-07 user decision: reward credits expire 90 days after grant (or after AI_REWARD_EXPIRY_START for older balances).
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.equal(process.env.CREFANS_E2E,'true');const source=process.env.DATABASE_URL;assert.match(source||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);const url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const hearts=require('../dist/src/platform/ai-photo-hearts');
const users=[],uses=[];
before(async()=>{globalThis.__release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);
 const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);});

const lots=require('../dist/src/platform/ai-reward-lots');
after(async()=>{try{await db.aiRewardLotUse.deleteMany({where:{use_id:{in:uses}}});await db.aiRewardLot.deleteMany({where:{member_id:{in:users}}});await db.aiHeartUse.deleteMany({where:{id:{in:uses}}});await db.aiHeartWallet.deleteMany({where:{user_id:{in:users}}});}finally{delete process.env.AI_REWARD_EXPIRY_START;await db.$disconnect();await globalThis.__release?.();}});
const DAY=86400000,wallet=async u=>(await db.aiHeartWallet.findUnique({where:{user_id:u}}))?.credits??0,left=async u=>(await db.aiRewardLot.findMany({where:{member_id:u}})).reduce((n,l)=>n+l.remaining,0);
const give=async(u,amount,daysAgo,source='game')=>{await db.aiHeartWallet.upsert({where:{user_id:u},create:{user_id:u,hearts:0,credits:amount},update:{credits:{increment:amount}}});await db.$transaction(tx=>lots.recordRewardLot(tx,u,amount,source,new Date(Date.now()-daysAgo*DAY)));};

test('expiry: max(granted, start) + 90 days, usable to the end of that KST day; no start, no expiry',()=>{
 const start=new Date('2026-12-07T00:00:00+09:00'),iso=v=>new Date(v).toISOString();
 assert.equal(lots.rewardExpiresAt(new Date('2026-12-10T00:00:00Z'),null),null);
 assert.equal(lots.rewardExpiresAt(new Date('2026-12-01T00:00:00Z'),start).toISOString(),iso('2027-03-08T00:00:00+09:00'),'held before the start: usable through 2027-03-07 as the notice says');
 assert.equal(lots.rewardExpiresAt(new Date('2026-12-07T02:24:52Z'),start).toISOString(),iso('2027-03-08T00:00:00+09:00'),'backfilled at deploy (11:24 KST): through 2027-03-07');
 assert.equal(lots.rewardExpiresAt(new Date('2026-12-07T15:30:00Z'),start).toISOString(),iso('2027-03-09T00:00:00+09:00'),'granted 2026-12-08 00:30 KST: through 2027-03-08');
});

test('summary groups by KST expiry day, nearest first, third row folds later days',async()=>{
 const u=randomUUID();users.push(u);process.env.AI_REWARD_EXPIRY_START=new Date(Date.now()-200*DAY).toISOString();
 assert.deepEqual(await lots.rewardExpirySummary(db,u),[]);
 await give(u,1,50);await give(u,1.5,50);await give(u,2,40);await give(u,3,30);await give(u,0.5,20);
 const rows=await lots.rewardExpirySummary(db,u);
 assert.deepEqual(rows.map(r=>[r.amount,r.orLater]),[[2.5,false],[2,false],[3.5,true]]);
 assert.ok(rows[0].expiresAt<rows[1].expiresAt&&rows[1].expiresAt<rows[2].expiresAt);
 assert.deepEqual(await lots.rewardExpirySummary(db,u,null),[],'no start: no expiry rows');
 delete process.env.AI_REWARD_EXPIRY_START;
});

test('purchased credits: usable orders by expiry instant, expired/unpaid orders left out, third row folds later ones',async()=>{
 const shop=require('../dist/src/platform/ai-shop'),u=randomUUID();users.push(u);const now=Date.now(),ids=[];
 const order=async(remaining,days,status='paid')=>{const id=randomUUID();ids.push(id);await db.aiShopOrder.create({data:{id,creator_id:u,product_id:'test',name:'test',amount:1000,quantity:remaining,validity_days:90,terms:'test',environment:'test',status,remaining,paid_at:new Date(now-DAY),expires_at:new Date(now+days*DAY),request_key:'t_'+id}});};
 try{
  await order(2,-1);await order(5,10,'pending');await order(1,3);await order(4,20);await order(2,40);await order(3,60);
  const rows=await shop.paidExpirySummary(db,u);
  assert.deepEqual(rows.map(r=>[r.amount,r.orLater]),[[1,false],[4,false],[5,true]]);
 }finally{await db.aiShopOrder.deleteMany({where:{id:{in:ids}}});}
});

test('a reservation takes the oldest lot first and a failed edit restores the same lots',async()=>{
 const u=randomUUID();users.push(u);await give(u,2,30);await give(u,3,1);
 const id=randomUUID();uses.push(id);
 await db.$transaction(tx=>hearts.reserveHeartUnits(tx,u,id,2.5));
 const [old,young]=(await db.aiRewardLot.findMany({where:{member_id:u},orderBy:{granted_at:'asc'}}));
 assert.equal(old.remaining,0);assert.equal(young.remaining,2.5);assert.equal(await wallet(u),2.5);
 await db.$transaction(tx=>hearts.finishHeartUnits(tx,id,false));
 assert.equal(await wallet(u),5);assert.equal(await left(u),5,'lots and wallet agree after the refund');
 const id2=randomUUID();uses.push(id2);await db.$transaction(tx=>hearts.reserveHeartUnits(tx,u,id2,1));await db.$transaction(tx=>hearts.finishHeartUnits(tx,id2,true));
 assert.equal(await wallet(u),4);assert.equal(await left(u),4,'a consumed use stays spent');
});

test('the worker expires lots past 90 days only once a start is set, and takes them off the wallet',async()=>{
 const u=randomUUID();users.push(u);await give(u,4,95);await give(u,1,10);
 delete process.env.AI_REWARD_EXPIRY_START;assert.equal(await lots.expireRewardLots(db),0);assert.equal(await wallet(u),5,'no start: nothing expires');
 process.env.AI_REWARD_EXPIRY_START=new Date(Date.now()-30*DAY).toISOString();
 await lots.expireRewardLots(db);assert.equal(await wallet(u),5,'start + 90 days not reached yet: balances held at the start survive');
 process.env.AI_REWARD_EXPIRY_START=new Date(Date.now()-120*DAY).toISOString();
 assert.ok(await lots.expireRewardLots(db)>=1);assert.equal(await wallet(u),1);assert.equal(await left(u),1);
 const audit=await db.platformAuditLog.findFirst({where:{action:'ai-photo.reward_expired',entity_id:u}});assert.equal(audit?.metadata?.count,4);
 assert.equal(await lots.expireRewardLots(db),0,'a second run expires nothing');
 // Expiry day boundary: granted 01:00 KST 90 days ago, so grant + 90 days is 01:00 today; still usable at 23:00 KST today.
 const today=Math.floor((Date.now()+9*3600000)/DAY)*DAY-9*3600000,w=randomUUID();users.push(w);
 await db.aiHeartWallet.create({data:{user_id:w,hearts:0,credits:1}});await db.$transaction(tx=>lots.recordRewardLot(tx,w,1,'game',new Date(today+3600000-90*DAY)));
 await lots.expireRewardLots(db,new Date(today+23*3600000));assert.equal(await wallet(w),1,'usable through the whole expiry day');
 await lots.expireRewardLots(db,new Date(today+DAY));assert.equal(await wallet(w),0,'gone at the next KST midnight');
 // A refund to an expired lot stays expired.
 const v=randomUUID();users.push(v);await give(v,2,80);const id=randomUUID();uses.push(id);await db.$transaction(tx=>hearts.reserveHeartUnits(tx,v,id,2));
 await db.aiRewardLot.updateMany({where:{member_id:v},data:{granted_at:new Date(Date.now()-100*DAY)}});
 await db.$transaction(tx=>hearts.finishHeartUnits(tx,id,false));assert.equal(await wallet(v),0,'refund of an expired lot is not given back');
 delete process.env.AI_REWARD_EXPIRY_START;
});

test('a reservation made before lots existed comes back as a refund lot',async()=>{
 const u=randomUUID();users.push(u);await db.aiHeartWallet.create({data:{user_id:u,hearts:0,credits:0}});
 const id=randomUUID();uses.push(id);await db.aiHeartUse.create({data:{id,user_id:u,units:1}});
 await db.$transaction(tx=>hearts.finishHeartUnits(tx,id,false));
 assert.equal(await wallet(u),1);const [lot]=await db.aiRewardLot.findMany({where:{member_id:u}});assert.equal(lot.source,'refund');assert.equal(lot.remaining,1);
});
