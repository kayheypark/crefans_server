import {randomUUID} from 'crypto';
import {appendAudit} from './audit';
import {refreshMemberBalance} from './member-balance-summary';

// 2026-12-07 user decision ("받은 날부터 90일", "유효기간 기능 진행해"): reward credits (games, reviews, timing, signup closure,
// operator grants) expire 90 days after they were granted. Balances held when the rule starts expire 90 days after the start.
// The member's spendable total stays ai_heart_wallets.credits; ai_reward_lots records who-got-what-when so it can expire, and
// ai_reward_lot_uses records which lots a reservation took so a failed edit restores the same lots.
// Effective expiry = max(granted_at, AI_REWARD_EXPIRY_START) + 90 days, usable to the end of that KST day (2026-12-07: the
// published notice says older balances last "2027년 3월 7일까지", so the whole expiry day counts). No start: nothing expires.
export const REWARD_VALID_DAYS=90;
const DAY=86400000,KST=9*3600000;
const kstDayStart=(at:number)=>Math.floor((at+KST)/DAY)*DAY-KST;
export function rewardExpiryStart(env:Record<string,string|undefined>=process.env){
 const raw=env.AI_REWARD_EXPIRY_START?.trim();if(!raw)return null;
 const at=new Date(raw);return Number.isNaN(at.getTime())?null:at;
}
export function rewardExpiresAt(grantedAt:Date,start=rewardExpiryStart()){
 return start?new Date(kstDayStart(Math.max(grantedAt.getTime(),start.getTime())+REWARD_VALID_DAYS*DAY)+DAY):null;
}
const expired=(grantedAt:Date,now:Date,start=rewardExpiryStart())=>{const at=rewardExpiresAt(grantedAt,start);return !!at&&at<=now;};

/** Call right after the wallet's credits were increased by amount (same transaction, member row locked). */
export async function recordRewardLot(tx:any,member:string,amount:number,source:string,now=new Date()){
 if(!(amount>0))return;
 await tx.aiRewardLot.create({data:{id:randomUUID(),member_id:member,source,granted:amount,remaining:amount,granted_at:now}});
}

/** Call right after the wallet's credits were decreased by amount. Oldest lots go first (they expire first). */
export async function takeRewardLots(tx:any,member:string,amount:number,useId?:string){
 let left=amount;
 const lots=await tx.aiRewardLot.findMany({where:{member_id:member,remaining:{gt:0}},orderBy:[{granted_at:'asc'},{id:'asc'}]});
 for(const lot of lots){
  if(left<=0)break;
  const take=Math.min(lot.remaining,left);left=Math.round((left-take)*100)/100;
  await tx.aiRewardLot.update({where:{id:lot.id},data:{remaining:{decrement:take}}});
  if(useId)await tx.aiRewardLotUse.create({data:{use_id:useId,lot_id:lot.id,amount:take}});
 }
}

/** A failed edit gives its reservation back to the lots it took; amounts whose lot has expired meanwhile stay expired.
 * Returns the amount to add back to the wallet. Reservations made before lots existed come back as a new lot. */
export async function restoreRewardLots(tx:any,member:string,useId:string,units:number,now=new Date()){
 const taken=await tx.aiRewardLotUse.findMany({where:{use_id:useId}});
 if(!taken.length){await recordRewardLot(tx,member,units,'refund',now);return units;}
 let back=0;const start=rewardExpiryStart();
 for(const t of taken){
  const lot=await tx.aiRewardLot.findUnique({where:{id:t.lot_id}});
  if(!lot||expired(lot.granted_at,now,start))continue;
  await tx.aiRewardLot.update({where:{id:lot.id},data:{remaining:{increment:t.amount}}});back+=t.amount;
 }
 return back;
}

/** Worker tick: zero lots past their expiry and take the same amount off the wallet. */
export async function expireRewardLots(db:any,now=new Date(),lock?:(tx:any,member:string)=>Promise<void>){
 const start=rewardExpiryStart();if(!start||rewardExpiresAt(start,start)!.getTime()>now.getTime())return 0;
 // A lot granted at g is past its expiry once the KST day of g + 90 days has ended: g + 90 days < today's KST midnight.
 const cutoff=new Date(kstDayStart(now.getTime())-REWARD_VALID_DAYS*DAY);
 const due=await db.aiRewardLot.findMany({where:{remaining:{gt:0},granted_at:{lt:cutoff}},select:{member_id:true},distinct:['member_id'],take:100});
 let count=0;
 for(const {member_id:member} of due){
  await db.$transaction(async(tx:any)=>{
   await lock?.(tx,member);
   const lots=await tx.aiRewardLot.findMany({where:{member_id:member,remaining:{gt:0},granted_at:{lt:cutoff}}});
   const amount=lots.reduce((sum:number,lot:any)=>sum+lot.remaining,0);if(!(amount>0))return;
   await tx.aiRewardLot.updateMany({where:{id:{in:lots.map((lot:any)=>lot.id)}},data:{remaining:0}});
   const wallet=await tx.aiHeartWallet.findUnique({where:{user_id:member}});
   const cut=Math.min(wallet?.credits??0,amount);
   if(cut>0)await tx.aiHeartWallet.update({where:{user_id:member},data:{credits:{decrement:cut}}});
   await refreshMemberBalance(tx,member,['rewards']);
   await appendAudit(tx,{category:'business',action:'ai-photo.reward_expired',entityId:member,data:{count:cut,processed:lots.length}});
   count++;
  });
 }
 return count;
}

/** For the member screen: remaining reward credits grouped by KST expiry day, nearest first; at most 3 rows, the third
 * folding in every later day (orLater). Empty when no start is configured. */
export async function rewardExpirySummary(db:any,member:string,start=rewardExpiryStart()){
 if(!start)return [];
 const lots=await db.aiRewardLot.findMany({where:{member_id:member,remaining:{gt:0}},orderBy:[{granted_at:'asc'},{id:'asc'}],select:{remaining:true,granted_at:true}});
 return foldExpiries(lots.map((lot:any)=>({expiresAt:rewardExpiresAt(lot.granted_at,start)!.toISOString(),amount:lot.remaining})));
}

/** Groups {expiresAt, amount} sorted by expiresAt: same instant adds up; at most 3 rows, the third folding in later ones. */
export function foldExpiries(items:{expiresAt:string;amount:number}[]){
 const days:{expiresAt:string;amount:number;orLater:boolean}[]=[];
 for(const {expiresAt:at,amount} of items){
  const last=days[days.length-1];
  if(last&&(last.expiresAt===at||days.length===3)){last.amount+=amount;if(last.expiresAt!==at)last.orLater=true;}
  else days.push({expiresAt:at,amount,orLater:false});
 }
 return days.map(d=>({...d,amount:Math.round(d.amount*100)/100}));
}
