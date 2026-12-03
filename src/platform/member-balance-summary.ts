import {Prisma} from '@prisma/client';
import {digest} from '../auth/local/credentials';
import {isGuestId} from './guest-policy';

type Source='beans'|'paid'|'rewards'|'daily';
type Row={id:string;bean_expiries:unknown;paid_expiries:unknown;reward_remaining:number|null;free_day:number|null;used_today:number|null;reconciled_at:Date|null};
const dayOf=(now:Date)=>Math.floor(now.getTime()/86400000);
const usageId=(id:string,now:Date)=>digest(`ai-photo:creator-day:${id}:${dayOf(now)}`);

function remaining(expiries:unknown,now:Date){
 if(!Array.isArray(expiries))return 0;
 const at=now.getTime();
 return expiries.reduce((total,[expiry,amount,start])=>(start==null||start<=at)&&(expiry===null||expiry>at)?total+amount:total,0);
}

// Update only the affected fields, so two independent ledgers cannot overwrite each other.
export async function refreshMemberBalance(tx:Prisma.TransactionClient,id:string,sources:readonly Source[],now=new Date(),reconcile=false){
 if(isGuestId(id))return;
 const update:Prisma.MemberBalanceSummaryUncheckedUpdateInput={};
 if(sources.includes('beans')){
  const lots=await tx.beanLot.groupBy({by:['expires_at'],where:{member_id:id,bucket:{in:['purchased','promotion']},frozen:false,available:{gt:0},OR:[{expires_at:null},{expires_at:{gt:now}}]},_sum:{available:true}});
  update.bean_expiries=lots.map(lot=>[lot.expires_at?.getTime()??null,lot._sum.available??0]);
 }
 if(sources.includes('paid')){
  const orders=await tx.aiShopOrder.findMany({where:{creator_id:id,status:'paid',remaining:{gt:0},expires_at:{gt:now}},select:{request_key:true,paid_at:true,expires_at:true,remaining:true}});
  // Existing pairs remain readable. Subscription triples also cross their start boundary without a cache refresh.
  update.paid_expiries=orders.flatMap(order=>{
   const lot=[order.expires_at!.getTime(),order.remaining];
   if(!order.request_key.startsWith('aisub_'))return [lot];
   return order.paid_at?[[...lot,order.paid_at.getTime()]]:[];
  });
 }
 if(sources.includes('rewards')){
  update.reward_remaining=(await tx.aiHeartWallet.findUnique({where:{user_id:id},select:{credits:true}}))?.credits??0;
 }
 if(sources.includes('daily')){
  update.free_day=dayOf(now);
  update.used_today=(await tx.authRateBucket.findUnique({where:{id:usageId(id,now)},select:{count:true}}))?.count??0;
 }
 if(reconcile)update.reconciled_at=now;
 await tx.memberBalanceSummary.upsert({where:{member_id:id},create:{member_id:id,...update} as Prisma.MemberBalanceSummaryUncheckedCreateInput,update});
}

export async function memberBalanceSummaries(db:Prisma.TransactionClient,ids:string[],now=new Date()){
 if(!ids.length)return new Map();
 const rows=await db.$queryRaw<Row[]>(Prisma.sql`
  SELECT m.id, s.bean_expiries, s.paid_expiries, s.reward_remaining, s.free_day, s.used_today, s.reconciled_at
  FROM members m LEFT JOIN member_balance_summary s ON s.member_id=m.id
  WHERE m.id IN (${Prisma.join(ids)})`);
 return new Map(rows.map(row=>[row.id,{
  ready:!!row.reconciled_at,
  spendableBeans:remaining(row.bean_expiries,now),
  paidRemaining:remaining(row.paid_expiries,now),
  rewardRemaining:row.reward_remaining??0,
  usedToday:row.free_day===dayOf(now)?row.used_today??0:0,
 }]));
}

// Round-robin backfill and reconciliation. Lock the same member/wallet rows as live writes.
export async function reconcileMemberBalances(db:Prisma.TransactionClient&{ $transaction: any },now=new Date(),limit=100){
 const due=await db.$queryRaw<{id:string}[]>`
  SELECT m.id FROM members m LEFT JOIN member_balance_summary s ON s.member_id=m.id
  WHERE m.purged_at IS NULL AND (s.reconciled_at IS NULL OR s.reconciled_at < ${new Date(now.getTime()-86400000)})
  ORDER BY s.reconciled_at, m.id LIMIT ${limit}`;
 for(const {id} of due)await db.$transaction(async(tx:Prisma.TransactionClient)=>{
  const member=await tx.$queryRaw<{id:string}[]>`SELECT id FROM members WHERE id=${id} AND purged_at IS NULL FOR UPDATE`;
  if(!member.length)return;
  await tx.$queryRaw`SELECT id FROM bean_wallets WHERE owner_key=${'member:'+id} FOR UPDATE`;
  await refreshMemberBalance(tx,id,['beans','paid','rewards','daily'],new Date(),true);
 },{isolationLevel:'ReadCommitted'});
 return due.length;
}
