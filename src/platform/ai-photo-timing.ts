import {digest} from '../auth/local/credentials';
import {recordRewardLot} from './ai-reward-lots';
import {appendAudit} from './audit';
import {reject} from './http';
import {grantGuestShareReward,isGuestId,guestRewardDay,guestIpHashFromEnv} from './guest-policy';
import {requestContext} from './request-context';
import {lockHeartUser} from './ai-photo-hearts';
import {refreshMemberBalance} from './member-balance-summary';
export const TIMING_REWARD=5;
// 2026-11-30 user request (dev first): 5 challenge attempts a day per actor (member id or guest cookie id); a completed share of the
// actor's own AI result adds 3 more, at most 10 share bonuses a day and once per photo. Attempts reset with the reward day
// (09:00 KST). The once-a-day 5-credit reward and its network cap are unchanged; attempts only bound how often one may try.
export const TIMING_DAILY_ATTEMPTS=5,TIMING_SHARE_ATTEMPTS=3,TIMING_SHARE_MAX=10;
const dayKey=(kind:string,actor:string,now=Date.now())=>digest(`ai-photo:timing-${kind}:${guestRewardDay(now)}:${actor}`);
const dayEnd=(now=Date.now())=>new Date((guestRewardDay(now)+1)*86400000);
async function bump(tx:any,id:string,now:number){
 const row=await tx.authRateBucket.findUnique({where:{id}});
 if(row){await tx.authRateBucket.update({where:{id},data:{count:Number(row.count)+1}});return;}
 await tx.authRateBucket.create({data:{id,count:1,expires_at:dayEnd(now)}});
}
export type TimingAttempts={limit:number;used:number;remaining:number;shareBonus:number;sharesLeft:number};
export async function timingAttempts(db:any,actor:string,now=Date.now()):Promise<TimingAttempts>{
 const [used,shares]=await Promise.all([db.authRateBucket.findUnique({where:{id:dayKey('attempts',actor,now)}}),db.authRateBucket.findUnique({where:{id:dayKey('shares',actor,now)}})]);
 const shareCount=Math.min(TIMING_SHARE_MAX,Number(shares?.count||0)),limit=TIMING_DAILY_ATTEMPTS+shareCount*TIMING_SHARE_ATTEMPTS,count=Number(used?.count||0);
 return{limit,used:Math.min(count,limit),remaining:Math.max(0,limit-count),shareBonus:TIMING_SHARE_ATTEMPTS,sharesLeft:TIMING_SHARE_MAX-shareCount};
}
/** Reserve a photo and one daily slot before contacting Kakao. Unknown network outcomes
 * stay reserved until reset: repeating a request must never resend an uncertain message. */
export async function timingShareBonus(db:any,actor:string,mediaId:unknown,deliver:()=>Promise<void>){
 if(typeof mediaId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(mediaId))reject(400,'TIMING_SHARE_INVALID','공유할 사진을 확인해 주세요.');
 const now=Date.now(),photo=digest(`ai-photo:timing-share-photo:${guestRewardDay(now)}:${actor}:${mediaId}`);
 const reservation=digest('timing-share-reserved:'+photo),pending=dayKey('pending-shares',actor,now);
 const reason=await db.$transaction(async(tx:any)=>{
  await lockHeartUser(tx,actor);
  const media=await tx.media.findFirst({where:{id:mediaId,user_sub:actor,type:'IMAGE',processing_status:'COMPLETED',is_deleted:false,metadata:{path:'$.aiGenerated',equals:true}},select:{id:true}});
  if(!media)reject(404,'TIMING_SHARE_NOT_FOUND','공유할 결과 사진을 찾을 수 없어요.');
  if(await tx.authRateBucket.findUnique({where:{id:photo}}))return 'same_photo';
  const reserved=await tx.authRateBucket.findUnique({where:{id:reservation}});
  if(reserved?.count)return 'pending';
  const inFlight=await tx.authRateBucket.findUnique({where:{id:pending}});
  if((await timingAttempts(tx,actor,now)).sharesLeft<=Number(inFlight?.count||0))return 'daily_max';
  await bump(tx,reservation,now);await bump(tx,pending,now);
  return null;
 });
 if(reason)return{granted:false,reason,attempts:await timingAttempts(db,actor)};
 async function settle(sent:boolean){
  return db.$transaction(async(tx:any)=>{
   await lockHeartUser(tx,actor);
   const reserved=await tx.authRateBucket.findUnique({where:{id:reservation}});
   if(!reserved?.count)return timingAttempts(tx,actor);
   if(sent){
    await tx.authRateBucket.create({data:{id:photo,count:1,expires_at:dayEnd(now)}});
    await bump(tx,dayKey('shares',actor,now),now);
    await appendAudit(tx,{category:'business',action:'ai-photo.timing_share_bonus',entityId:actor,data:{targetId:mediaId,count:TIMING_SHARE_ATTEMPTS}});
   }
   await tx.authRateBucket.update({where:{id:reservation},data:{count:0}});
   const total=await tx.authRateBucket.findUnique({where:{id:pending}});
   await tx.authRateBucket.update({where:{id:pending},data:{count:Number(total.count)-1}});
   return timingAttempts(tx,actor);
  });
 }
 try{await deliver();}catch(error){
  if(error?.getResponse?.()?.code==='FRIEND_DELIVERY_FAILED')await settle(false);
  else reject(503,'FRIEND_DELIVERY_UNKNOWN','전송 결과를 확인하지 못했어요. 중복 전송 방지를 위해 이 사진의 재전송은 보류돼요.');
  throw error;
 }
 let attempts:TimingAttempts;
 try{attempts=await settle(true);}catch{attempts=await settle(true);}
 return{granted:true,attempts};
}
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
   const now=Date.now(),daily=await timingAttempts(tx,user,now);
   if(!daily.remaining)reject(429,'TIMING_ATTEMPTS','오늘 도전 횟수를 모두 사용했어요. 결과 사진을 공유하면 3번 더 도전할 수 있어요.');
   await bump(tx,dayKey('attempts',user,now),now);
   await tx.aiHeartGame.update({where:{id},data:{clicks:[...clicks,{type:'timing',status:'running',started:now}]}});
   return{timing:{status:'running',attempts:{...daily,used:daily.used+1,remaining:daily.remaining-1}}};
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
     await tx.aiHeartWallet.upsert({where:{user_id:user},create:{user_id:user,hearts:0,credits:TIMING_REWARD},update:{credits:{increment:TIMING_REWARD}}});await recordRewardLot(tx,user,TIMING_REWARD,'timing');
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

export const SERVICE_INVITE='service-invite';
const ticketReceipt=(intent:string)=>digest('kakao-share-ticket:'+intent);
async function creditVerifiedShare(tx:any,actor:string,intent:string,now:number){
 if(!isGuestId(actor)||!await grantGuestShareReward(tx,actor,now))return false;
 await bump(tx,ticketReceipt(intent),now);
 await appendAudit(tx,{category:'business',action:'guest.ai_result_share_reward',entityId:actor,data:{amount:1,method:'kakao'}});
 return true;
}

// Kakao has already delivered the message. Keep the receipt and award in one transaction.
export async function recordKakaoDelivery(db:any,actor:string,mediaId:string,intent:string,resource:string){
 const now=Date.now(),photo=digest(`ai-photo:timing-share-photo:${guestRewardDay(now)}:${actor}:${mediaId}`);
 const receipt=digest('kakao-share-status:'+intent),event=digest('kakao-delivery:'+resource);
 return db.$transaction(async(tx:any)=>{
  await lockHeartUser(tx,actor);
  if(await tx.authRateBucket.findUnique({where:{id:receipt}})||await tx.authRateBucket.findUnique({where:{id:event}}))return;
  if(mediaId===SERVICE_INVITE){
   if(!isGuestId(actor))return;
   const paid=await creditVerifiedShare(tx,actor,intent,now);
   await bump(tx,event,now);
   await tx.authRateBucket.create({data:{id:receipt,count:paid?1:2,expires_at:new Date(Math.max(+dayEnd(now),now+30*60000))}});
   return;
  }
  const owned=await tx.media.findFirst({where:{id:mediaId,user_sub:actor,type:'IMAGE',is_deleted:false,processing_status:'COMPLETED',metadata:{path:'$.aiGenerated',equals:true}},select:{id:true}});
  if(!owned)return;
  await creditVerifiedShare(tx,actor,intent,now);
  const prior=await tx.authRateBucket.findUnique({where:{id:photo}});
  const reserved=await tx.authRateBucket.findUnique({where:{id:digest('timing-share-reserved:'+photo)}});
  const pending=await tx.authRateBucket.findUnique({where:{id:dayKey('pending-shares',actor,now)}});
  const canGrant=!prior&&!reserved?.count&&(await timingAttempts(tx,actor,now)).sharesLeft>Number(pending?.count||0);
  await bump(tx,event,now);
  await tx.authRateBucket.create({data:{id:receipt,count:canGrant?1:2,expires_at:new Date(Math.max(+dayEnd(now),now+30*60000))}});
  if(canGrant){
   await bump(tx,photo,now);
   await bump(tx,dayKey('shares',actor,now),now);
   await appendAudit(tx,{category:'business',action:'ai-photo.timing_share_bonus',entityId:actor,data:{targetId:mediaId,count:TIMING_SHARE_ATTEMPTS}});
  }
 });
}
export async function kakaoDeliveryStatus(db:any,actor:string,intent:string){
 const row=await db.authRateBucket.findUnique({where:{id:digest('kakao-share-status:'+intent)}});
 const ticketGranted=!!row&&!!await db.authRateBucket.findUnique({where:{id:ticketReceipt(intent)},select:{id:true}});
 return {ticketGranted,status:!row?'waiting':row.count===1?'granted':'limit',attempts:await timingAttempts(db,actor)};
}
