import {digest} from '../auth/local/credentials';
import {appendAudit} from './audit';
import {reject} from './http';
import {isGuestId,guestRewardDay,guestIpHashFromEnv} from './guest-policy';
import {requestContext} from './request-context';
import {lockHeartUser} from './ai-photo-hearts';
import {refreshMemberBalance} from './member-balance-summary';
export const TIMING_REWARD=5;
const rewardKey=(actor:string,network=false,now=Date.now())=>digest(`ai-photo:timing-${network?'network':'actor'}:${guestRewardDay(now)}:${actor}`);
export async function timingRewardTotal(db:any,actor:string,network=false,now=Date.now()){
 const row=await db.authRateBucket.findUnique({where:{id:rewardKey(actor,network,now)}});return row?TIMING_REWARD:0;
}
/** All bounded attempts may win; daily actor/network grant remains once. Never accept a client exact/score flag. */
export async function timingEvent(db:any,user:string,id:string,action:string,elapsed:unknown){
 return db.$transaction(async(tx:any)=>{
  await lockHeartUser(tx,user);const g=await tx.aiHeartGame.findFirst({where:{id,user_id:user}});
  if(!g)reject(404,'GAME_NOT_FOUND','게임을 찾지 못했어요.');
  const clicks=g.clicks as any[],attempts=clicks.filter(c=>c.type==='timing'),attempt=attempts[attempts.length-1];
  if(action==='timing-start'&&(attempt?.status==='running'||g.status==='settled'))return{timing:{status:attempt?.status||'settled'}};
  if(action!=='timing-start'&&attempt?.status!=='running')return{timing:{status:attempt?.status||'practice'}};
  if(!['ready','active','ended'].includes(g.status)||Date.now()-(g.started_at||g.created_at).getTime()>300000)reject(409,'INVALID_GAME','보상 도전 시간이 지났어요.');
  if(action==='timing-start'){
   if(attempts.length>=100)reject(429,'GAME_LIMIT','이번 사진의 도전 횟수를 모두 사용했어요.');
   if(g.score||clicks.some(c=>c.event))reject(409,'INVALID_GAME','이미 다른 게임을 시작했어요.');
   await tx.aiHeartGame.update({where:{id},data:{clicks:[...clicks,{type:'timing',status:'running',started:Date.now()}]}});
   return{timing:{status:'running'}};
  }
  const wall=Date.now()-attempt.started;
  // The monotonic client duration determines the displayed hundredth; server elapsed bounds reject fabricated instant wins.
  // Network latency makes these clocks differ. This is a plausibility bound, not proof of human interaction.
  const valid=action==='timing-stop'&&typeof elapsed==='number'&&Number.isFinite(elapsed)&&elapsed>=0&&elapsed<=300000&&Math.abs(wall-elapsed)<=750;
  const next={...attempt,status:action==='timing-cancel'?'cancelled':'stopped',exact:valid&&Math.round(Number(elapsed)/10)===1000,elapsed:valid?Math.round(Number(elapsed)):null};
  await tx.aiHeartGame.update({where:{id},data:{clicks:clicks.map(c=>c===attempt?next:c)}});
  return{timing:{status:next.status,exact:next.exact}};
 });
}
/** Under the existing actor lock and the same transaction as wallet credit and audit. Receipts survive all retries. */
export async function settleTimingReward(tx:any,user:string,g:any){
 const clicks=g.clicks as any[],attempts=clicks.filter(c=>c.type==='timing');if(!attempts.length)return null;
 const previous=attempts.find(c=>c.receipt)?.receipt;if(previous)return{hearts:0,earned:0,converted:0,timing:previous};
 const attempt=attempts.find(c=>c.exact)||attempts[attempts.length-1];
 let awarded=0,capped=false;
 if(attempt.exact&&clicks.some(c=>c.type==='generation'&&c.success)){
  const now=Date.now(),keys=[rewardKey(user,false,now)];
  if(isGuestId(user))keys.push(rewardKey(guestIpHashFromEnv(requestContext.getStore()?.ip),true,now));
  // Reserve the network first for guests; an actor reservation must never survive a rejected network claim.
  const existing=await Promise.all(keys.map(id=>tx.authRateBucket.findUnique({where:{id}})));
  if(existing.some(Boolean))capped=true;
  else{
   const expires=new Date((guestRewardDay(now)+1)*86400000);
   const network=keys.length===2?await tx.$executeRaw`INSERT IGNORE INTO auth_rate_buckets (id,count,expires_at) VALUES (${keys[1]},${TIMING_REWARD},${expires})`:1;
   if(network!==1)capped=true;
   else{
    await tx.authRateBucket.create({data:{id:keys[0],count:TIMING_REWARD,expires_at:expires}});
    if(!isGuestId(user)){
     await tx.aiHeartWallet.upsert({where:{user_id:user},create:{user_id:user,hearts:0,credits:TIMING_REWARD},update:{credits:{increment:TIMING_REWARD}}});
     await refreshMemberBalance(tx,user,['rewards']);
    }
    awarded=TIMING_REWARD;
   }
  }
 }
 const receipt={awarded,capped,exact:!!attempt.exact,status:attempt.status==='running'?'incomplete':attempt.status};
 await tx.aiHeartGame.update({where:{id:g.id},data:{status:'settled',clicks:clicks.map(c=>c===attempt?{...attempt,receipt}:c)}});
 await appendAudit(tx,{category:'business',action:'ai-photo.timing_reward',entityId:user,data:{targetId:g.id,count:awarded,dailyCap:TIMING_REWARD}});
 return{hearts:0,earned:0,converted:0,timing:receipt};
}
