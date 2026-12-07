import {refreshMemberBalance} from './member-balance-summary';
import {recordRewardLot,restoreRewardLots,takeRewardLots} from './ai-reward-lots';
import {randomInt,randomUUID} from 'crypto';
import {reject} from './http';
import {appendAudit} from './audit';
import {isGuestId,guestHeartLock,grantGuestHeartReward,guestIpHashFromEnv,GUEST_HEART_SCORE,GUEST_HEART_REWARD} from './guest-policy';
import {timingEvent,settleTimingReward} from './ai-photo-timing';
export {timingEvent};
import {requestContext} from './request-context';
export const AI_HEART_DAILY_CAP=100;
export const deferHeartSettlement=(success:boolean,input:any)=>success&&(input?.deferGameSettlement===true||input?.deferGameSettlement==='true');
export const heartConversion=(hearts:number)=>hearts>=100?{hearts:hearts%10,credits:Math.floor(hearts/10)}:{hearts,credits:0};
export const heartBalance=async(db:any,user:string)=>await db.aiHeartWallet.findUnique({where:{user_id:user}})||{hearts:0,credits:0};
// 2026-11-17: member row, not creators — non-creator members also use AI photo (see ai-photo-grants).
// 2026-11-21: guests (no members row) lock their own bucket row.
export const lockHeartUser=async(tx:any,user:string)=>{if(isGuestId(user)){await guestHeartLock(tx,user);return;}await tx.$queryRaw`SELECT id FROM members WHERE id=${user} FOR UPDATE`;};
// 2026-12-07 user decision: leaving the editor with the back button keeps the earlier generation and its game open on the server;
// a new start used to answer GAME_ACTIVE ('이미 진행 중인 하트 게임이 있어요'). Now the earlier game ends and settles with the hearts it
// already has, and the new photo gets a fresh game. The earlier photo still finishes into the library.
export async function createHeartGame(db:any,user:string){const unfinished=await db.aiHeartGame.findMany({where:{user_id:user,status:{in:['ready','active','ended']}},take:100});
 const open=unfinished.filter((g:any)=>g.status!=='ended').map((g:any)=>g.id);if(open.length)await db.aiHeartGame.updateMany({where:{id:{in:open},status:{in:['ready','active']}},data:{status:'ended',ended_at:new Date()}});
 for(const game of unfinished)await settleHeartGame(db,user,game.id);return db.$transaction(async(tx:any)=>{await lockHeartUser(tx,user);const active=await tx.aiHeartGame.findFirst({where:{user_id:user,status:{in:['ready','active']},created_at:{gt:new Date(Date.now()-600000)}}});if(active)reject(409,'GAME_ACTIVE','이미 진행 중인 하트 게임이 있어요.');const kinds=['heart','candy','heart','moon','heart',...Array.from({length:460},()=>{const r=randomInt(100);return r<70?'heart':r<85?'candy':'moon';})];const g=await tx.aiHeartGame.create({data:{id:randomUUID(),user_id:user,kinds,clicks:[]}});return{id:g.id,kinds};});}
export async function startHeartGame(db:any,user:string,id:unknown){if(id===undefined)return;if(typeof id!=='string')reject(400,'INVALID_GAME','하트 게임을 다시 시작해 주세요.');const r=await db.aiHeartGame.updateMany({where:{id,user_id:user,status:'ready',created_at:{gt:new Date(Date.now()-60000)}},data:{status:'active',started_at:new Date()}});if(r.count!==1)reject(409,'INVALID_GAME','하트 게임을 다시 시작해 주세요.');}
export async function closeHeartGame(db:any,user:string,id:unknown,success=false){if(typeof id!=='string')return;await db.aiHeartGame.updateMany({where:{id,user_id:user,status:{in:['ready','active']}},data:{status:'ended',ended_at:new Date()}});if(success)await db.$transaction(async(tx:any)=>{await lockHeartUser(tx,user);const g=await tx.aiHeartGame.findFirst({where:{id,user_id:user}});if(g&&!['settled','ready'].includes(g.status)){const clicks=g.clicks as any[];if(!clicks.some(c=>c.type==='generation'))await tx.aiHeartGame.update({where:{id},data:{clicks:[...clicks,{type:'generation',success:true}]}});}});}
export async function clickHeart(db:any,user:string,id:string,piece:unknown,eventId:unknown){
 if(!Number.isInteger(piece)||Number(piece)<0||Number(piece)>465||typeof eventId!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(eventId))reject(400,'INVALID_CLICK','잘못된 게임 입력이에요.');
 return db.$transaction(async(tx:any)=>{await lockHeartUser(tx,user);const g=await tx.aiHeartGame.findFirst({where:{id,user_id:user}});if(!g)reject(404,'GAME_NOT_FOUND','하트 게임을 찾지 못했어요.');const clicks=g.clicks as any[];if(clicks.some(c=>c.event===eventId))return{score:g.score};
 if(clicks.some(c=>c.type==='timing'))return{score:g.score};
 if(!['active','ended'].includes(g.status)||!g.started_at||Date.now()-g.started_at.getTime()>300000||g.score>=30)return{score:g.score};
 const n=Number(piece),age=Date.now()-g.started_at.getTime(),born=n<=5?0:(n-5)*650;
 if(n&& (age<born||age>born+8000||clicks.some(c=>c.piece===n)))reject(409,'INVALID_CLICK','이미 지나갔거나 선택한 항목이에요.');
 const delta=n&&(g.kinds as string[])[n-1]==='heart'?1:-1,score=Math.max(0,Math.min(30,g.score+delta));
 // Store only bounded game events, never a client-reported score.
 if(clicks.length>=1000)reject(429,'GAME_LIMIT','게임 입력이 너무 많아요.');
 await tx.aiHeartGame.update({where:{id},data:{score,clicks:[...clicks,{event:eventId,piece:n}]}});return{score};
 });
}
export async function settleHeartGame(db:any,user:string,id:string){return db.$transaction(async(tx:any)=>{await lockHeartUser(tx,user);const g=await tx.aiHeartGame.findFirst({where:{id,user_id:user}});if(!g)reject(404,'GAME_NOT_FOUND','하트 게임을 찾지 못했어요.');if(g.status==='active'&&g.started_at&&Date.now()-g.started_at.getTime()>600000)await tx.aiHeartGame.update({where:{id},data:{status:'ended'}});else if(!['ready','ended','settled'].includes(g.status))reject(409,'GAME_RUNNING','사진 생성이 끝나면 하트가 적립돼요.');
 const timing=await settleTimingReward(tx,user,g);if(timing)return timing;
 // 2026-11-22 user report: the edit request settles the guest game first, so the client's finish lands here; answer in the guest
 // shape (ticket/capped) or the screen shows the member line '하트 10개를 이용권 1개로 바꿨어요'. converted=1 means the credit was paid.
 if(g.status==='settled')return isGuestId(user)?{hearts:0,credits:0,earned:g.score,converted:0,ticket:g.converted?GUEST_HEART_REWARD:0,capped:g.score>=GUEST_HEART_SCORE&&!g.converted}:{...await heartBalance(tx,user),earned:g.score,converted:g.converted};
 // 2026-11-21 user decision: guests earn GUEST_HEART_REWARD credit for a full game (30 hearts), capped per browser and per IP a
 // day (guest-policy). No heart wallet; converted stores 1 when the credit was paid.
 if(isGuestId(user)){
  const ticket=g.score>=GUEST_HEART_SCORE?await grantGuestHeartReward(tx,user,guestIpHashFromEnv(requestContext.getStore()?.ip)):0;
  await tx.aiHeartGame.update({where:{id},data:{status:'settled',converted:ticket?1:0}});
  await appendAudit(tx,{category:'business',action:'guest.heart_reward',entityId:user,data:{targetId:id,played:g.score,credited:ticket}});
  return{hearts:0,credits:0,earned:g.score,converted:0,ticket,capped:g.score>=GUEST_HEART_SCORE&&!ticket};
 }
 // 2026-11-15 user decision (night-work /ask-me): at most AI_HEART_DAILY_CAP hearts per member per KST day, so rewarded
 // generations cannot keep refilling themselves. A settled game's score is the hearts actually credited.
 const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),since=new Date(`${day}T00:00:00+09:00`),games=(await tx.aiHeartGame.aggregate({_sum:{score:true},where:{user_id:user,status:'settled',created_at:{gte:since}}}))._sum.score||0,
  // 2026-12-07 user decision ("게임 하트 상한 수정"): review hearts count toward the same daily cap (reviews already subtract games),
  // so a review first followed by games can no longer reach 130 hearts a day.
  reviews=(await tx.aiPhotoReview.aggregate({_sum:{reward_hearts:true},where:{user_id:user,created_at:{gte:since}}}))._sum.reward_hearts||0,used=games+reviews,earned=Math.max(0,Math.min(g.score,AI_HEART_DAILY_CAP-used));
 const before=await heartBalance(tx,user),next=heartConversion(before.hearts+earned);await tx.aiHeartWallet.upsert({where:{user_id:user},create:{user_id:user,hearts:next.hearts,credits:next.credits},update:{hearts:next.hearts,credits:{increment:next.credits}}});await recordRewardLot(tx,user,next.credits,'game');await refreshMemberBalance(tx,user,['rewards']);await tx.aiHeartGame.update({where:{id},data:{status:'settled',score:earned,converted:next.credits}});await appendAudit(tx,{category:'business',action:'ai-photo.hearts_settled',entityId:user,data:{targetId:id,count:earned,played:g.score,dailyCap:AI_HEART_DAILY_CAP,after:{hearts:next.hearts,credits:next.credits}}});return{...await heartBalance(tx,user),earned,capped:earned<g.score,converted:next.credits};});}
export async function reserveHeartUnits(tx:any,user:string,id:string,needed:number){
 const wallet=await heartBalance(tx,user),units=Math.min(wallet.credits,needed);
 if(!units)return null;
 await tx.aiHeartWallet.update({where:{user_id:user},data:{credits:{decrement:units}}});
 const use=await tx.aiHeartUse.create({data:{id,user_id:user,units}});await takeRewardLots(tx,user,units,id);
 await refreshMemberBalance(tx,user,['rewards']);
 return use;
}
export async function reserveHeartCredit(db:any,user:string,id:string){
 return db.$transaction(async(tx:any)=>{await lockHeartUser(tx,user);return reserveHeartUnits(tx,user,id,1);});
}
export async function finishHeartUnits(tx:any,id:string,success:boolean){
 const use=await tx.aiHeartUse.findUnique({where:{id}});
 if(!use)return;
 const changed=await tx.aiHeartUse.updateMany({where:{id,status:'reserved'},data:{status:success?'consumed':'released'}});
 if(changed.count&&!success){const back=await restoreRewardLots(tx,use.user_id,id,use.units);if(back>0)await tx.aiHeartWallet.update({where:{user_id:use.user_id},data:{credits:{increment:back}}});await refreshMemberBalance(tx,use.user_id,['rewards']);}
}
export async function finishHeartCredit(db:any,id:string,success:boolean){
 const use=await db.aiHeartUse.findUnique({where:{id}});if(!use)return;
 await db.$transaction(async(tx:any)=>{await lockHeartUser(tx,use.user_id);await finishHeartUnits(tx,id,success);});
}
// 2026-11-23 user decision (/ask-me "기동 시 환원 + 종료 유예"): an edit whose process dies (deploy, OOM, restart) never reaches
// finishHeartUnits, so its reserved heart credit stayed locked for good. The worker returns reservations older than an hour, at
// start and every tick. A live edit ends within about 7 minutes (input checks 10×15s, two Seedream tries 2×120s, output check
// 15s, storage), so an hour never touches a running request; it is also the threshold paid uses already use (ai-shop reconcile).
// finishHeartCredit only changes a row still 'reserved', so a second run (or a late finish) returns nothing twice.
export const HEART_RESERVATION_TTL_MS=3600000;
export async function releaseAbandonedHeartUses(db:any,now=new Date()){
 const rows=await db.aiHeartUse.findMany({where:{status:'reserved',created_at:{lt:new Date(now.getTime()-HEART_RESERVATION_TTL_MS)}},select:{id:true},orderBy:{created_at:'asc'},take:100});
 for(const use of rows)await finishHeartCredit(db,use.id,false);
 return rows.length;
}
