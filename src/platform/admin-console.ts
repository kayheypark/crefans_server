import {cardRewards,memberCardActivity} from './member-card';
import {usablePaidOrders} from './ai-shop';
import {aiPhotoToday} from './ai-photo-cost';
import {memberBalanceSummaries} from './member-balance-summary';
import {maskPhone} from './phone-verification';
import {can} from './admin-permissions';
import {Prisma} from '@prisma/client';
import {dateOnly,reject,text} from './http';
import {entryFilter,entryView} from './member-entry-source';

export function financialAdmin(admin:any){if(!can(admin,'revenue','view'))reject(403,'FINANCE_ADMIN_REQUIRED','매출 조회 권한이 필요합니다.');}
export function adminPage(query:any){const raw=query.page??'1';if(typeof raw!=='string'||!/^\d{1,6}$/.test(raw)||Number(raw)<1)reject(400,'INVALID_PAGE','페이지를 확인해주세요.');return{page:Number(raw),size:20,skip:(Number(raw)-1)*20};}
export function revenuePeriod(query:any,now=new Date()){
 const today=dateOnly(now),from=query.from??today.slice(0,8)+'01',to=query.to??today;
 const parse=(value:unknown)=>{if(typeof value!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(value))reject(400,'INVALID_PERIOD','조회 기간을 확인해주세요.');const day=new Date(value+'T00:00:00+09:00');if(!Number.isFinite(+day)||dateOnly(day)!==value)reject(400,'INVALID_PERIOD','조회 날짜를 확인해주세요.');return day;};
 const start=parse(from),last=parse(to),end=new Date(+last+86400000);
 if(start>last||(+end-+start)/86400000>366)reject(400,'INVALID_PERIOD','조회 기간은 최대 366일입니다.');
 return{from,to,start,end,timeZone:'Asia/Seoul'};
}
function number(value:any){const n=Number(value??0);if(!Number.isSafeInteger(n))reject(500,'AMOUNT_OVERFLOW','금액 집계 범위를 초과했습니다.');return n;}
function amounts(row:any){return{count:number(row?.count),gross:number(row?.gross),refunds:number(row?.refunds),netSales:number(row?.gross)-number(row?.refunds),platformFees:number(row?.platformFees),creatorNet:number(row?.creatorNet)};}

// Cohort accounting: current ledger values attributed to the ORIGINAL approval date.
// Refund-date cashflow cannot be inferred: CheckoutOrder has no immutable refunded_at.
export async function adminRevenue(db:any,admin:any,query:any){
 financialAdmin(admin);const period=revenuePeriod(query),{page,size,skip}=adminPage(query);
 return db.$transaction(async(tx:any)=>{
  const where=Prisma.sql`o.paid_at >= ${period.start} AND o.paid_at < ${period.end} AND o.status IN ('paid','refunding','refunded')`;
  const measures=Prisma.sql`COUNT(*) AS count, COALESCE(SUM(e.gross),0) AS gross, COALESCE(SUM(e.reversals),0) AS refunds, COALESCE(SUM(e.fees),0) AS platformFees, COALESCE(SUM(e.net),0) AS creatorNet`;
  const join=Prisma.sql`FROM revenue_entries e JOIN checkout_orders o ON o.id=e.order_id WHERE ${where}`;
  const [totals,daily,creators,groups]=await Promise.all([
   tx.$queryRaw(Prisma.sql`SELECT ${measures} ${join}`),
   tx.$queryRaw(Prisma.sql`SELECT DATE_FORMAT(DATE_ADD(o.paid_at,INTERVAL 9 HOUR),'%Y-%m-%d') AS day, ${measures} ${join} GROUP BY day ORDER BY day`),
   tx.$queryRaw(Prisma.sql`SELECT e.creator_id AS id, ${measures} ${join} GROUP BY e.creator_id ORDER BY gross DESC,e.creator_id ASC LIMIT ${size} OFFSET ${skip}`),
   tx.$queryRaw(Prisma.sql`SELECT COUNT(DISTINCT e.creator_id) AS count ${join}`)
  ]);
  const names=await tx.creator.findMany({where:{user_id:{in:creators.map((c:any)=>c.id)}},select:{user_id:true,display_name:true,handle:true}});
  return{period:{from:period.from,to:period.to,timeZone:period.timeZone},basis:'approval-cohort-current-ledger',currency:'KRW',summary:amounts(totals[0]),daily:daily.map((r:any)=>({date:r.day,...amounts(r)})),creators:{items:creators.map((r:any)=>({id:r.id,name:names.find((c:any)=>c.user_id===r.id)?.display_name||r.id,...amounts(r)})),page,pageSize:size,total:number(groups[0]?.count)}};
 },{isolationLevel:'RepeatableRead'});
}

export async function adminOverview(db:any){const [members,creators,posts,reports,inquiries,failedPayments,pendingWithdrawals,undeliveredEvents,jobs,aiPhoto]=await Promise.all([
 db.member.count(),db.creator.count(),db.posting.count({where:{is_deleted:false}}),db.userReport.count({where:{status:'PENDING'}}),db.supportTicket.count({where:{status:'pending'}}),db.checkoutOrder.count({where:{status:'failed'}}),db.withdrawalRequest.count({where:{status:{in:['requested','processing']}}}),db.platformOperationalEvent.count({where:{delivered_at:null}}),db.platformJob.findMany({where:{id:'worker-health'},select:{id:true,completed_at:true}}),
 aiPhotoToday(db),
 ]);return{members,creators,posts,reports,inquiries,failedPayments,pendingWithdrawals,undeliveredEvents,jobs,aiPhoto};}

// type=creator|fan narrows the list by member kind (2026-11-01); a creator is a member with a creators row.
// 2026-11-17 user decision: the member list shows the checked phone number masked (010-****-1234) and searches by number. A search
// that is a 010 mobile number (dashes/spaces allowed) is matched through the keyed hash, so members checked before the number was
// kept encrypted are found too; their number shows as 'not kept' (phone.kept=false).
// 2026-11-23 user decision (가입 시 첫 유입 utm 저장): utmSource / utmCampaign narrow the list to members whose signup carried them.
// 2026-11-24 (탈퇴 후 재가입 허용): withdrawn accounts are found by their original email / number (released_*), and rows carry
// released_email and rejoined_from (first withdrawn account of a member who signed up again) so the console tells them apart.
export async function adminMembers(db:any,query:any,phoneHash?:(phone:string)=>string,dailyLimit=10){const {page,size,skip}=adminPage(query),search=query.search===undefined?'':text(query.search,100,false),type=query.type===undefined||query.type===''?undefined:query.type;if(type!==undefined&&!['creator','fan'].includes(type))reject(400,'INVALID_QUERY','조회 조건을 확인해주세요.');const entry=entryFilter(query);const digits=search.replace(/[\s-]/g,'');return db.$transaction(async(tx:any)=>{const creatorIds=type?(await tx.creator.findMany({select:{user_id:true}})).map((c:any)=>c.user_id):[];const phoneOwners=phoneHash&&/^010[0-9]{8}$/.test(digits)?(await tx.memberPhone.findMany({where:{OR:[{phone_hash:phoneHash(digits)},{released_phone_hash:phoneHash(digits)}]},select:{member_id:true}})).map((p:any)=>p.member_id):[];const entryIds=entry?(await tx.memberEntrySource.findMany({where:entry,select:{member_id:true}})).map((e:any)=>e.member_id):null;const where={...(search?{OR:[{email:{contains:search}},{released_email:{contains:search}},{nickname:{contains:search}},{name:{contains:search}},{preferred_username:{contains:search}},{id:search},...(phoneOwners.length?[{id:{in:phoneOwners}}]:[])]}:{}),...(type==='creator'?{id:{in:creatorIds}}:type==='fan'?{id:{notIn:creatorIds}}:{}),...(entryIds?{AND:[{id:{in:entryIds}}]}:{})};const [items,total]=await Promise.all([tx.member.findMany({where,select:{id:true,email:true,name:true,preferred_username:true,nickname:true,picture:true,enabled:true,media_favorite:true,status:true,suspended_at:true,suspended_until:true,suspension_reason:true,withdrawn_at:true,purged_at:true,released_email:true,rejoined_from:true,suspension_from:true,created_at:true},orderBy:[{created_at:'desc'},{id:'desc'}],skip,take:size}),tx.member.count({where})]);const sums={beans:0,credits:0,unavailable:0};
 if(query.totals==='1'){
  let cursor:string|undefined;const now=new Date();
  do{
   const batch=await tx.member.findMany({where,select:{id:true,enabled:true,purged_at:true},orderBy:{id:'asc'},take:500,...(cursor?{cursor:{id:cursor},skip:1}:{})});
   const balances=await memberBalanceSummaries(tx,batch.map((m:any)=>m.id),now);
   for(const m of batch){const balance=balances.get(m.id);if(m.purged_at||!balance?.ready){sums.unavailable++;continue;}
    sums.beans+=balance.spendableBeans;sums.credits+=balance.rewardRemaining+balance.paidRemaining+(m.enabled?Math.max(0,dailyLimit-balance.usedToday):0);}
   cursor=batch.length===500?batch[batch.length-1].id:undefined;
  }while(cursor);
 }
 const ids=items.map((m:any)=>m.id),creators=await tx.creator.findMany({where:{user_id:{in:ids}},select:{user_id:true,display_name:true,avatar:true,is_active:true,is_verified:true}}),phones=await tx.memberPhone.findMany({where:{member_id:{in:ids}},select:{member_id:true,last_four:true,phone_encrypted:true}}),entries=await tx.memberEntrySource.findMany({where:{member_id:{in:ids}}}),signupPosts=await tx.posting.findMany({where:{id:{in:entries.map((e:any)=>e.signup_post_id).filter(Boolean)}},select:{id:true,title:true,user_sub:true}}),now=new Date(),balances=await memberBalanceSummaries(tx,ids,now);
 const activity=await memberCardActivity(tx,ids);
 const orders=ids.length?await tx.aiShopOrder.groupBy({by:['creator_id','environment'],where:{...usablePaidOrders({in:ids},now),remaining:{gt:0}},_sum:{remaining:true}}):[];
 const sources=new Map<string,{shop:number;admin:number}>();
 for(const order of orders){
  const amounts=sources.get(order.creator_id)??{shop:0,admin:0};
  amounts[order.environment==='admin'?'admin':'shop']+=order._sum.remaining??0;
  sources.set(order.creator_id,amounts);
 }
 return{items:items.map((m:any)=>{const ph=phones.find((p:any)=>p.member_id===m.id);const balance=balances.get(m.id);
  const freeRemaining=m.enabled?Math.max(0,dailyLimit-(balance?.usedToday??0)):0;
  const amounts=sources.get(m.id)??{shop:0,admin:0};
  const sharedSources=amounts.shop+amounts.admin===balance?.paidRemaining?amounts:null;
  const card=activity.get(m.id);
  const aiPhotoBalance=balance?.ready&&!m.purged_at?{dailyLimit,shareAttempts:card?Number(card.shareAttempts):null,rewardSources:card?cardRewards(balance.rewardRemaining,card):null,sharedSources,usedToday:balance.usedToday,freeRemaining,paidRemaining:balance.paidRemaining,rewardRemaining:balance.rewardRemaining,remaining:freeRemaining+balance.paidRemaining+balance.rewardRemaining}:null;
  return{...m,loginActivity:card?{last:card.lastLogin,count:Number(card.loginCount)}:null,aiPhotoBalance,spendableBeans:balance?.ready&&!m.purged_at?balance.spendableBeans:null,creator:creators.find((c:any)=>c.user_id===m.id)||null,phone:ph?{masked:maskPhone(ph.last_four),kept:!!ph.phone_encrypted}:null,entry:entryView(entries.find((e:any)=>e.member_id===m.id),signupPosts)};}),...(query.totals==='1'?{sums}:{}),total,page,pageSize:size};});}
export async function adminPosts(db:any,query:any){const {page,size,skip}=adminPage(query),search=query.search===undefined?'':text(query.search,100,false);if(query.review!==undefined&&query.review!=='pending')reject(400,'INVALID_QUERY','조회 조건을 확인해주세요.');const where={...(search?{OR:[{title:{contains:search}},{id:search},{user_sub:search}]}:{}),...(query.review==='pending'?{status:'PUBLISHED',is_deleted:false,hidden_at:null,reviewed_at:null}:{})};const [items,total]=await db.$transaction([db.posting.findMany({where,select:{id:true,title:true,user_sub:true,status:true,is_membership:true,is_public:true,is_deleted:true,hidden_at:true,hidden_reason:true,reviewed_at:true,review_hours_hidden:true,created_at:true},orderBy:[{created_at:'desc'},{id:'desc'}],skip,take:size}),db.posting.count({where})]);return{items,total,page,pageSize:size};}
export async function adminPayments(db:any,admin:any,query:any){financialAdmin(admin);const period=revenuePeriod(query),{page,size,skip}=adminPage(query),where={created_at:{gte:period.start,lt:period.end}};const [items,total,sums]=await db.$transaction([db.checkoutOrder.findMany({where,select:{id:true,member_id:true,amount:true,status:true,failure_code:true,paid_at:true,created_at:true},orderBy:[{created_at:'desc'},{id:'desc'}],skip,take:size}),db.checkoutOrder.count({where}),db.checkoutOrder.aggregate({where,_sum:{amount:true}})]);return{items,total,amount:sums._sum.amount??0,page,pageSize:size};}
// status=open lists only requests still to transfer (requested/processing) for the manual payout queue.
export async function adminWithdrawals(db:any,admin:any,query:any){financialAdmin(admin);const {page,size,skip}=adminPage(query);const where=query?.status==='open'?{status:{in:['requested','processing']}}:{};const [items,total,sums]=await db.$transaction([db.withdrawalRequest.findMany({where,select:{id:true,creator_id:true,amount:true,status:true,note:true,account_label:true,created_at:true,updated_at:true},orderBy:[{created_at:'desc'},{id:'desc'}],skip,take:size}),db.withdrawalRequest.count({where}),db.withdrawalRequest.aggregate({where,_sum:{amount:true}})]);return{items,total,amount:sums._sum.amount??0,page,pageSize:size};}
