require('ts-node/register/transpile-only');const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const {clickHeart,deferHeartSettlement}=require('../src/platform/ai-photo-hearts');
function fixture(status='ended',age=1000){const game={id:'g',status,started_at:new Date(Date.now()-age),score:0,kinds:['heart','candy','heart'],clicks:[]};const tx={$queryRaw:async()=>[],aiHeartGame:{findFirst:async({where})=>where.user_id==='u'?game:null,update:async({data})=>Object.assign(game,data)}};return{game,db:{$transaction:fn=>fn(tx)}};}
test('completed photo keeps verified round clickable, duplicate/foreign/stale/settled cannot earn',async()=>{
 const {game,db}=fixture();a.equal((await clickHeart(db,'u','g',1,'a')).score,1);a.equal((await clickHeart(db,'u','g',1,'a')).score,1);await a.rejects(clickHeart(db,'u','g',1,'b'),e=>e.getStatus()===409);await a.rejects(clickHeart(db,'other','g',3,'c'),e=>e.getStatus()===404);game.status='settled';a.equal((await clickHeart(db,'u','g',3,'d')).score,1);game.status='ended';game.started_at=new Date(Date.now()-300001);a.equal((await clickHeart(db,'u','g',3,'e')).score,1);
 const late=fixture('ended',10000);await a.rejects(clickHeart(late.db,'u','g',1,'late'),e=>e.getStatus()===409);
});
test('only opt-in successful edits defer settlement; failure and legacy keep settlement',()=>{
 const source=fs.readFileSync('src/platform/ai-photo.ts','utf8');a.match(source,/if\(!deferHeartSettlement\(settled,input\)\)await settleHeartGame/);
 for(const [success,optIn,shouldSettle] of [[true,true,false],[true,false,true],[false,true,true],[false,false,true]])a.equal(!deferHeartSettlement(success,{deferGameSettlement:optIn}),shouldSettle);a.equal(deferHeartSettlement(true,{deferGameSettlement:'false'}),false);a.equal(deferHeartSettlement(true,{deferGameSettlement:'true'}),true);
});
