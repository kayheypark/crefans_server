require('reflect-metadata');require('dotenv').config({path:'.local/platform.env'});
// 2026-11-23 user decision: the "성공률 낮음" costume tag is recounted once a KST day from the last 14 days of AI request records.
// Synthetic rows only, dated 2099 so the window never sees real dev rows; the shared setting row is saved and restored.
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,randomBytes}=require('node:crypto');
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const {ConfigService}=require('@nestjs/config');
const {PaymentProvider}=require('../dist/src/platform/payment-provider');
const low=require('../dist/src/platform/ai-costume-low-success'),{aiRecordExpiry}=require('../dist/src/platform/ai-record-retention');
const {PlatformOperationsService,operationsAlertText}=require('../dist/src/platform/operations.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),key=randomBytes(32).toString('hex'),config=new ConfigService({DATA_ENCRYPTION_KEY:key}),crypto=new PaymentProvider(config);
delete process.env.DATA_ENCRYPTION_KEY;// ConfigService falls back to process.env; only the test key below may exist.
const DAY=86400000,{LOW_SUCCESS_SETTING}=low,rows=[],jobs=[];let saved;
// 2099-01-10 20:00Z = 2099-01-11 05:00 KST.
const runAt=new Date('2099-01-10T20:00:00Z');
const record=async(payload,createdAt,encrypt=v=>crypto.encrypt(v))=>{const id=randomUUID();rows.push(id);await db.aiPhotoFailureDetail.create({data:{request_id:id,payload_encrypted:encrypt(JSON.stringify(payload)),expires_at:aiRecordExpiry(createdAt)}});};
const ok=ids=>({outcome:'succeeded',costumeIds:ids,prompt:'synthetic'}),blocked=(ids,errorCode='PROVIDER_OUTPUT_BLOCKED')=>({outcome:'failed',errorCode,costumeIds:ids});

before(async()=>{saved=await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}});await db.platformSetting.deleteMany({where:{key:LOW_SUCCESS_SETTING}});});
after(async()=>{try{await db.aiPhotoFailureDetail.deleteMany({where:{request_id:{in:rows}}});await db.platformJob.deleteMany({where:{id:{in:jobs}}});await db.platformSetting.deleteMany({where:{key:LOW_SUCCESS_SETTING}});if(saved)await db.platformSetting.create({data:{key:saved.key,value:saved.value,updated_by:saved.updated_by}});}finally{await db.$disconnect();}});

// Rule cases: [previous tagged?, attempts, succeeded, expected tagged?]
const cases={
 under30:[false,5,1,true],at30:[false,10,3,false],between:[false,5,2,false],between_kept:[true,10,4,true],
 at50_removed:[true,10,5,false],over50_removed:[true,6,6,false],few_kept:[true,4,4,true],few_not_added:[false,4,0,false],zero_success:[false,5,0,true],
};
function assertRule(decide){
 const previous=Object.entries(cases).filter(([,c])=>c[0]).map(([id])=>id),stats=Object.fromEntries(Object.entries(cases).map(([id,c])=>[id,{attempts:c[1],succeeded:c[2]}]));
 assert.deepEqual(decide(previous,stats),Object.entries(cases).filter(([,c])=>c[3]).map(([id])=>id).sort());
}
test('rule: 5+ attempts, under 30% tags, 50% or more untags, between and too few keep the previous state',()=>{
 assertRule(low.lowSuccessIds);
 assert.deepEqual(low.lowSuccessIds(['kept'],{}),['kept'],'no data keeps everything');
 // Idempotent: the result fed back with the same counts does not change.
 const stats={a:{attempts:5,succeeded:1},b:{attempts:10,succeeded:4},c:{attempts:8,succeeded:8}},first=low.lowSuccessIds(['b','c'],stats);
 assert.deepEqual(low.lowSuccessIds(first,stats),first);assert.deepEqual(first,['a','b']);
});
test('control: the rule check fails for a rule without hysteresis, without the minimum or with <= 30%',()=>{
 const noHysteresis=(prev,stats)=>Object.entries(stats).filter(([,s])=>s.attempts>=5&&s.succeeded/s.attempts<0.5).map(([id])=>id).concat(prev.filter(id=>stats[id].attempts<5)).sort();
 const noMinimum=(prev,stats)=>{const ids=new Set(prev);for(const [id,s] of Object.entries(stats)){const r=s.succeeded/s.attempts;if(r<0.3)ids.add(id);else if(r>=0.5)ids.delete(id);}return [...ids].sort();};
 const inclusive=(prev,stats)=>{const ids=new Set(prev);for(const [id,s] of Object.entries(stats)){if(s.attempts<5)continue;const r=s.succeeded/s.attempts;if(r<=0.3)ids.add(id);else if(r>=0.5)ids.delete(id);}return [...ids].sort();};
 for(const wrong of [noHysteresis,noMinimum,inclusive])assert.throws(()=>assertRule(wrong),assert.AssertionError);
});
test('attempts: successes and policy blocks only; ids from the trace, else options (array, JSON or comma string); old names map to ids',()=>{
 assert.deepEqual(low.costumeAttempt(ok(['4298dc'])),{ids:['4298dc'],succeeded:true});
 assert.deepEqual(low.backgroundAttempt({outcome:'failed',errorCode:'UNSAFE_OUTPUT',options:{backgroundId:'fb5087'}}),{id:'fb5087',succeeded:false});
 assert.equal(low.backgroundAttempt({outcome:'failed',errorCode:'PROVIDER_INPUT_BLOCKED',options:{backgroundId:'fb5087'}}),undefined);
 assert.equal(low.backgroundAttempt({outcome:'succeeded',options:{backgroundId:'zzzzzz'}}),undefined,'only real background presets');
 for(const code of ['PROVIDER_OUTPUT_BLOCKED','OUTPUT_MATERIAL_BLOCKED','OUTPUT_BLOCKED_LIMIT','UNSAFE_OUTPUT'])assert.deepEqual(low.costumeAttempt(blocked(['4298dc'],code)),{ids:['4298dc'],succeeded:false});
 for(const code of ['QUOTA_EXCEEDED','INVALID_PROMPT','PROVIDER_ERROR','INTERNAL_ERROR','PROVIDER_INPUT_BLOCKED','INPUT_BLOCKED_LIMIT'])assert.equal(low.costumeAttempt(blocked(['4298dc'],code)),undefined,code);
 assert.equal(low.costumeAttempt({outcome:'succeeded'}),undefined,'no costume');
 assert.deepEqual(low.costumeAttempt({outcome:'succeeded',options:{costumeIds:'["773106","b516a6"]'}}).ids,['773106','b516a6']);
 assert.deepEqual(low.costumeAttempt({outcome:'succeeded',options:{costumeIds:'773106,b516a6'}}).ids,['773106','b516a6']);
 assert.deepEqual(low.costumeAttempt({outcome:'succeeded',costumeIds:'["773106"]',options:{costumeIds:['b516a6']}}).ids,['773106'],'trace first');
 assert.deepEqual(low.costumeAttempt({outcome:'succeeded',costumeIds:['genshin-vesna','zzzzzz','773106','773106']}).ids,['b25a15','773106'],'old name mapped, unknown dropped, deduplicated');
});

test('daily job: first run starts from the built-in seven, skips unreadable rows and old rows, saves counts only, alerts once',async()=>{
 const inWindow=new Date(+runAt-13*DAY),old=new Date(+runAt-15*DAY);
 // 4298dc (built-in) 3/5 = 60% → removed. b516a6 (built-in) 0/2 → too few, kept. 773106 1/6 → added. 80974e 2/5 = 40% → stays off.
 for(let i=0;i<3;i++)await record(ok(['4298dc']),inWindow);for(let i=0;i<2;i++)await record(blocked(['4298dc']),inWindow);
 for(let i=0;i<2;i++)await record(blocked(['b516a6'],'UNSAFE_OUTPUT'),inWindow);
 await record(ok(['773106']),inWindow);for(let i=0;i<5;i++)await record(blocked(['773106'],'OUTPUT_MATERIAL_BLOCKED'),inWindow);
 for(let i=0;i<2;i++)await record(ok(['80974e']),inWindow);for(let i=0;i<3;i++)await record(blocked(['80974e']),inWindow);
 // Not counted: a limit failure, rows older than 14 days, a row under another key, a corrupt row.
 for(let i=0;i<5;i++)await record(blocked(['80974e'],'QUOTA_EXCEEDED'),inWindow);
 for(let i=0;i<5;i++)await record(blocked(['4298dc']),old);
 await record(blocked(['4298dc']),inWindow,v=>new PaymentProvider(new ConfigService({DATA_ENCRYPTION_KEY:randomBytes(32).toString('hex')})).encrypt(v));
 await record(blocked(['4298dc']),inWindow,()=>'not.an.encrypted.payload');
 // 2026-12-06 backgrounds, same rule: fb5087 1/5 → tagged; b7a101 5/5 → not; unknown id and limit failures are not counted.
 const bg=(backgroundId,outcome,errorCode)=>({outcome,errorCode,options:{backgroundId}});
 await record(bg('fb5087','succeeded'),inWindow);for(let i=0;i<4;i++)await record(bg('fb5087','failed','PROVIDER_OUTPUT_BLOCKED'),inWindow);
 for(let i=0;i<5;i++)await record(bg('b7a101','succeeded'),inWindow);
 for(let i=0;i<5;i++)await record(bg('zzzzzz','failed','PROVIDER_OUTPUT_BLOCKED'),inWindow);
 for(let i=0;i<5;i++)await record(bg('b7a101','failed','QUOTA_EXCEEDED'),inWindow);
 const alerts=[],alert=async(...args)=>{alerts.push(args);};jobs.push('ai-costume-low-success-2099-01-11','ai-costume-low-success-2099-01-12');
 assert.equal(await low.refreshLowSuccessCostumes(db,config,runAt,alert),2);
 const value=(await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}})).value;
 const expected=['4298dc','b516a6','752866','9e6184','6ee320','313a28','105dc8'].filter(id=>id!=='4298dc').concat('773106').sort();
 assert.deepEqual(value.ids,expected);
 assert.deepEqual(value.stats,{'4298dc':{attempts:5,succeeded:3},b516a6:{attempts:2,succeeded:0},'773106':{attempts:6,succeeded:1},'80974e':{attempts:5,succeeded:2}});
 assert.deepEqual(value.backgroundIds,['fb5087']);assert.deepEqual(value.backgroundStats,{fb5087:{attempts:5,succeeded:1},b7a101:{attempts:5,succeeded:5}});
 assert.equal(value.unreadable,2);assert.equal(value.computedAt,runAt.toISOString());assert.equal(value.windowDays,14);assert.equal(value.minAttempts,5);assert.deepEqual(value.thresholds,{tag:0.3,untag:0.5});
 assert.doesNotMatch(JSON.stringify(value),/synthetic|prompt/,'counts only');
 assert.equal(alerts.length,1);assert.deepEqual(alerts[0].slice(0,3),[['773106'],['4298dc'],expected]);
 assert.deepEqual(await low.lowSuccessCostumes(db),{ids:expected,backgroundIds:['fb5087'],computedAt:runAt.toISOString()});
 // Same day again (another tick, restart or second worker): no work, no second alert.
 assert.equal(await low.refreshLowSuccessCostumes(db,config,new Date(+runAt+60000),alert),0);assert.equal(alerts.length,1);
 // Next KST day before 05:00 with a fresh result: waits. At 05:00 the same data recounts to the same set: saved, no alert.
 assert.equal(await low.refreshLowSuccessCostumes(db,config,new Date(+runAt+DAY-60000),alert),0);
 assert.equal((await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}})).value.computedAt,runAt.toISOString());
 assert.equal(await low.refreshLowSuccessCostumes(db,config,new Date(+runAt+DAY),alert),0);assert.equal(alerts.length,1);
 assert.equal((await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}})).value.computedAt,new Date(+runAt+DAY).toISOString());
 assert.deepEqual((await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}})).value.ids,expected);
});
test('stale result runs right after start even before 05:00 KST; no key, no run',async()=>{
 const early=new Date('2099-01-13T17:00:00Z');jobs.push('ai-costume-low-success-2099-01-14');// 02:00 KST, last run over 24h ago
 assert.equal(await low.refreshLowSuccessCostumes(db,new ConfigService({}),early),0);
 assert.notEqual((await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}})).value.computedAt,early.toISOString(),'no key: untouched');
 await low.refreshLowSuccessCostumes(db,config,early);
 assert.equal((await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}})).value.computedAt,early.toISOString());
});
test('operations alert keeps the costume fields and sends no IP',async()=>{
 let stored;const tx={platformOperationalEvent:{upsert:async({create})=>(stored={id:'synthetic',created_at:new Date(0),...create})},platformAuditLog:{create:async()=>({}),upsert:async()=>({})}};
 const ops=new PlatformOperationsService({$transaction:fn=>fn(tx)},new ConfigService({}));
 await ops.record('ai-photo.low_success_changed',{'태그 추가':'773106 1/6','태그 해제':'4298dc 3/5','현재 태그':'105dc8,773106'},'ai-costume-low-success:2099-01-11',{omitIp:true});
 assert.deepEqual(stored.data,{'태그 추가':'773106 1/6','태그 해제':'4298dc 3/5','현재 태그':'105dc8,773106'});
 const text=operationsAlertText(stored,'synthetic');
 assert.match(text,/의상 "성공률 낮음" 태그 변경/);assert.match(text,/접속 IP: 보내지 않음/);assert.match(text,/태그 추가: 773106 1\/6/);assert.match(text,/현재 태그: 105dc8,773106/);
});
