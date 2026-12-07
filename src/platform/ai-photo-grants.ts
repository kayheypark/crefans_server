import {refreshMemberBalance} from './member-balance-summary';
// Studio AI photo editor allow-list (2026-11-08). Operators grant or revoke per creator with a reason;
// the current list is ai_photo_grants, the full history ai_photo_grant_changes, and each change is audited in the same transaction.
import {PrismaClient,Prisma} from '@prisma/client';
import {adminPage} from './admin-console';
import {appendAudit,contentDigest} from './audit';
import {requirePermission} from './admin-permissions';
import {reject,text} from './http';
import {digest} from '../auth/local/credentials';
import {randomUUID} from 'crypto';
import {ticketCounts} from './ai-photo-tickets';
import {GUEST_QUOTA_EPOCH_SETTING,guestQuotaEpoch,GUEST_CAP_KEY,guestDailyCap,validGuestCap,GUEST_BASE_KEY,guestBaseCredits,GUEST_HOURLY_KEY,guestHourlyCap} from './guest-policy';

export const reasonOf=(value:unknown)=>{const reason=typeof value==='string'?value.trim():'';if(reason.length<2||reason.length>500)reject(400,'INVALID_REASON','사유를 2~500자로 입력해주세요.');return reason;};
const handleOf=(value:unknown)=>{const handle=typeof value==='string'?value.trim().replace(/^@/,'').toLowerCase():'';if(!/^[a-z0-9_.]{2,30}$/.test(handle))reject(400,'INVALID_HANDLE','크리에이터 핸들을 확인해주세요.');return handle;};
async function names(db:PrismaClient,ids:(string|null)[]){const list=[...new Set(ids.filter((id):id is string=>!!id))];return list.length?db.admin.findMany({where:{id:{in:list}},select:{id:true,name:true}}):[];}
const nameOf=(actors:{id:string;name:string}[],id:string|null)=>id?(actors.find(a=>a.id===id)?.name||'삭제된 운영자'):null;

// Daily usage lives in auth_rate_buckets under the same key AiPhotoService passes to the limiter (UTC day = resets 09:00 KST).
// Batch resets also support all members, either member type, and guests. Service-wide daily caps are retained.
export const AI_PHOTO_RESET_ALL_PHRASE='전체 초기화';
export const aiPhotoUsageId=(creatorId:string,now=Date.now())=>digest(`ai-photo:creator-day:${creatorId}:${Math.floor(now/86400000)}`);
export async function usedToday(db:PrismaClient|Prisma.TransactionClient,creatorIds:string[],now=Date.now()){
 const ids=new Map(creatorIds.map(id=>[aiPhotoUsageId(id,now),id]));if(!ids.size)return new Map<string,number>();
 const rows=await db.authRateBucket.findMany({where:{id:{in:[...ids.keys()]}},select:{id:true,count:true}});
 return new Map(rows.map(r=>[ids.get(r.id)!,r.count]));
}

/** Whether a member may use the AI photo editor. The studio feature must check this on every request.
 * 2026-11-16 user decision: AI photo editing is the main service and is open to every member (it was an operator allow-list).
 * Any enabled member passes (same rule as PlatformService.member); the grant table stays for operator records and the daily/service caps still apply. */
export async function aiPhotoAllowed(db:PrismaClient|Prisma.TransactionClient,creatorUserId:string){return !!await db.member.findFirst({where:{id:creatorUserId,enabled:true},select:{id:true}});}

export async function listAiPhotoGrants(db:PrismaClient,admin:any,query:any,dailyLimit:number){
 requirePermission(admin,'members','view');
 const {page,size,skip}=adminPage(query),search=text(query.search??'',100,false).replace(/^@/,'');
 const matched=search?[...(await db.creator.findMany({where:{OR:[{handle:{contains:search.toLowerCase()}},{display_name:{contains:search}}]},select:{user_id:true}})).map(c=>c.user_id),...(await db.member.findMany({where:{OR:[{preferred_username:{contains:search.toLowerCase()}},{nickname:{contains:search}}]},select:{id:true}})).map(m=>m.id)]:null;
 const where:Prisma.AiPhotoGrantWhereInput=matched?{OR:[{creator_user_id:{in:matched}},{reason:{contains:search}}]}:{};
 const [rows,total]=await Promise.all([db.aiPhotoGrant.findMany({where,skip,take:size,orderBy:{created_at:'desc'}}),db.aiPhotoGrant.count({where})]);
 let sums:{used:number;tickets:number}|undefined;
 if(query.totals==='1'){
  const all=await db.aiPhotoGrant.findMany({where,select:{creator_user_id:true}});sums={used:0,tickets:0};
  for(let i=0;i<all.length;i+=500){const ids=all.slice(i,i+500).map(r=>r.creator_user_id);const [used,tickets]=await Promise.all([usedToday(db,ids),ticketCounts(db,ids)]);
   for(const n of used.values())sums.used+=n;for(const n of tickets.values())sums.tickets+=n;}
 }
 const [creators,actors,used]=await Promise.all([db.creator.findMany({where:{user_id:{in:rows.map(r=>r.creator_user_id)}},select:{user_id:true,handle:true,display_name:true,is_active:true}}),names(db,rows.map(r=>r.granted_by)),usedToday(db,rows.map(r=>r.creator_user_id))]),tickets=await ticketCounts(db,rows.map(r=>r.creator_user_id));
 // Grants for members who are not creators (2026-11-15) show the member handle/nickname; creatorActive stays false for them.
 const members=await db.member.findMany({where:{id:{in:rows.filter(r=>!creators.some(c=>c.user_id===r.creator_user_id)).map(r=>r.creator_user_id)}},select:{id:true,preferred_username:true,nickname:true}});
 return{items:rows.map(r=>{const c=creators.find(x=>x.user_id===r.creator_user_id),m=members.find(x=>x.id===r.creator_user_id),today=used.get(r.creator_user_id)??0;return{creatorId:r.creator_user_id,handle:c?.handle??m?.preferred_username??null,displayName:c?.display_name??m?.nickname??null,creatorActive:c?.is_active??false,isCreator:!!c,reason:r.reason,grantedBy:r.granted_by,grantedByName:nameOf(actors,r.granted_by),createdAt:r.created_at,usedToday:today,remaining:Math.max(0,dailyLimit-today),resetTickets:tickets.get(r.creator_user_id)??0};}),sums,total,page,pageSize:size,dailyLimit};
}

export async function aiPhotoGrantHistory(db:PrismaClient,admin:any,creatorId:string,query:any){
 requirePermission(admin,'members','view');const {page,size,skip}=adminPage(query),where={creator_user_id:creatorId};
 const [rows,total]=await Promise.all([db.aiPhotoGrantChange.findMany({where,orderBy:{created_at:'desc'},skip,take:size}),db.aiPhotoGrantChange.count({where})]);
 const actors=await names(db,rows.map(r=>r.changed_by));
 return{items:rows.map(r=>({id:r.id,action:r.action,reason:r.reason,changedBy:r.changed_by,changedByName:nameOf(actors,r.changed_by),createdAt:r.created_at})),total,page,pageSize:size};
}

export async function grantAiPhoto(db:PrismaClient,admin:any,input:any){
 requirePermission(admin,'members','update');const handle=handleOf(input?.handle),reason=reasonOf(input?.reason);
 const creatorId=await db.$transaction(async tx=>{
  // 2026-11-15 user decision: members who are not creators may use AI photos too, so a grant accepts an active creator handle or an enabled member's handle.
  const found=await tx.creator.findUnique({where:{handle},select:{user_id:true,is_active:true}});
  const member=found?null:await tx.member.findFirst({where:{preferred_username:handle,enabled:true},select:{id:true}});
  if(found?!found.is_active:!member)reject(404,'CREATOR_NOT_FOUND','활성 크리에이터나 회원을 찾을 수 없습니다. 핸들을 확인해주세요.');
  const creator={user_id:found?.user_id??member!.id};
  // 2026-11-17: AI photo per-user state (tries, tickets, hearts, paid uses) is serialized on the member row, which every
  // member has — the creators row lock let two concurrent requests of a non-creator member both spend the same balance.
  await tx.$queryRaw`SELECT id FROM members WHERE id=${creator.user_id} FOR UPDATE`;
  if(await tx.aiPhotoGrant.findUnique({where:{creator_user_id:creator.user_id}}))reject(409,'ALREADY_GRANTED','이미 허용된 회원입니다.');
  await tx.aiPhotoGrant.create({data:{creator_user_id:creator.user_id,reason,granted_by:admin.id}});
  await tx.aiPhotoGrantChange.create({data:{creator_user_id:creator.user_id,action:'granted',reason,changed_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:'admin.ai_photo_granted',entityId:creator.user_id,data:{changedBy:admin.id,before:{status:'none'},after:{status:'granted',contentHash:contentDigest(reason)}}});
  return creator.user_id;
 });
 return{message:`@${handle}에게 AI 사진 편집을 허용했습니다.`,creatorId};
}

export async function revokeAiPhoto(db:PrismaClient,admin:any,creatorId:string,input:any){
 requirePermission(admin,'members','update');const reason=reasonOf(input?.reason);
 await db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${creatorId} FOR UPDATE`;
  const before=await tx.aiPhotoGrant.findUnique({where:{creator_user_id:creatorId}});
  if(!before)reject(404,'GRANT_NOT_FOUND','허용 목록에 없는 크리에이터입니다. 목록을 새로 불러와주세요.');
  await tx.aiPhotoGrant.delete({where:{creator_user_id:creatorId}});
  await tx.aiPhotoGrantChange.create({data:{creator_user_id:creatorId,action:'revoked',reason,changed_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:'admin.ai_photo_revoked',entityId:creatorId,data:{changedBy:admin.id,before:{status:'granted',contentHash:contentDigest(before.reason)},after:{status:'revoked',contentHash:contentDigest(reason)}}});
 });
 return{message:'AI 사진 편집 허용을 해제했습니다.'};
}

export async function resetAiPhotoQuota(db:PrismaClient,admin:any,memberId:string,input:any,scope:'grant'|'fan'='grant'){
 requirePermission(admin,'members','update');const reason=reasonOf(input?.reason);
 const name=await db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${memberId} FOR UPDATE`;
  const creator=await tx.creator.findUnique({where:{user_id:memberId},select:{handle:true}});
  let name=creator?'@'+creator.handle:'크리에이터';
  if(scope==='fan'){
   const member=await tx.member.findUnique({where:{id:memberId},select:{enabled:true,nickname:true}});
   if(!member)reject(404,'MEMBER_NOT_FOUND','회원을 찾을 수 없습니다.');
   if(!member.enabled)reject(409,'MEMBER_DISABLED','활성 회원의 횟수만 초기화할 수 있습니다.');
   if(creator)reject(409,'FAN_REQUIRED','일반 회원의 횟수만 이 목록에서 초기화할 수 있습니다.');
   name=member.nickname||'회원';
  }else if(!await tx.aiPhotoGrant.findUnique({where:{creator_user_id:memberId}})){
   reject(404,'GRANT_NOT_FOUND','허용 목록에 없는 크리에이터입니다. 목록을 새로 불러와주세요.');
  }
  const usageId=aiPhotoUsageId(memberId);
  const used=(await tx.authRateBucket.findUnique({where:{id:usageId},select:{count:true}}))?.count??0;
  if(used<=0)reject(409,'NOTHING_TO_RESET','오늘 사용한 횟수가 없어 초기화할 것이 없습니다.');
  await tx.authRateBucket.deleteMany({where:{id:usageId}});
  await refreshMemberBalance(tx,memberId,['daily']);
  await tx.aiPhotoGrantChange.create({data:{creator_user_id:memberId,action:'quota_reset',reason,changed_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:'admin.ai_photo_quota_reset',entityId:memberId,data:{changedBy:admin.id,count:used,after:{status:'quota_reset',contentHash:contentDigest(reason)}}});
  return name;
 });
 return{message:`${name}의 오늘 사용 횟수를 초기화했습니다.`};
}

const RESET_SCOPES=['all','members','creators','fans','guests'] as const;
type ResetScope=typeof RESET_SCOPES[number];
const SCOPE_LABEL:Record<ResetScope|'granted',string>={all:'회원',members:'회원',creators:'크리에이터',fans:'일반 회원',guests:'비회원',granted:'허용 회원'};

function quotaResetReason(input:any){
 const reason=reasonOf(input?.reason);
 if(input?.confirm!==AI_PHOTO_RESET_ALL_PHRASE)reject(400,'CONFIRMATION_REQUIRED',`확인 문구 '${AI_PHOTO_RESET_ALL_PHRASE}'를 정확히 입력해주세요.`);
 return reason;
}

export async function resetAllAiPhotoQuota(db:PrismaClient,admin:any,input:any){
 requirePermission(admin,'members','update');
 const reason=quotaResetReason(input),requested=input?.scope;
 if(requested!==undefined&&!RESET_SCOPES.some(scope=>scope===requested))reject(400,'INVALID_SCOPE','초기화 대상을 확인해주세요.');
 // Preserve the existing request contract for older consoles.
 const scope:ResetScope|'granted'=requested??'granted';
 const {resetCount,epoch}=await db.$transaction(async tx=>{
  const now=Date.now(),day=Math.floor(now/86400000);
  let resetCount=0;
  if(scope!=='guests'){
   const creator=Prisma.sql`EXISTS (SELECT 1 FROM creators c WHERE c.user_id=m.id)`;
   const filter=scope==='creators'?creator:scope==='fans'?Prisma.sql`NOT ${creator}`:scope==='granted'?Prisma.sql`EXISTS (SELECT 1 FROM ai_photo_grants g WHERE g.creator_user_id=m.id)`:Prisma.sql`TRUE`;
   const candidates=await tx.$queryRaw<{id:string}[]>`
    SELECT m.id FROM members m
    JOIN auth_rate_buckets b ON b.id=SHA2(CONCAT('ai-photo:creator-day:',m.id,':',${day}),256)
    WHERE m.purged_at IS NULL AND ${filter} AND b.count>0
    ORDER BY m.id`;
   for(let offset=0;offset<candidates.length;offset+=500){
    const ids=candidates.slice(offset,offset+500).map(row=>row.id);
    // Take the existing member locks before re-reading buckets and updating their balance summaries.
    const members=await tx.$queryRaw<{id:string}[]>`
     SELECT m.id FROM members m WHERE m.id IN (${Prisma.join(ids)})
     AND m.purged_at IS NULL AND ${filter} ORDER BY m.id FOR UPDATE`;
    const used=await usedToday(tx,members.map(row=>row.id),now);
    const reset=[...used].filter(([,count])=>count>0).map(([id])=>id);
    if(!reset.length)continue;
    await tx.authRateBucket.deleteMany({where:{id:{in:reset.map(id=>aiPhotoUsageId(id,now))}}});
    await tx.memberBalanceSummary.updateMany({where:{member_id:{in:reset}},data:{free_day:day,used_today:0}});
    await tx.aiPhotoGrantChange.createMany({data:reset.map(id=>({id:randomUUID(),creator_user_id:id,action:'quota_reset_all',reason,changed_by:admin.id}))});
    resetCount+=reset.length;
   }
   if(resetCount)await appendAudit(tx,{category:'admin',action:'admin.ai_photo_quota_reset_all',data:{changedBy:admin.id,count:resetCount,mode:scope,after:{status:'quota_reset_all',contentHash:contentDigest(reason)}}});
  }
  const epoch=scope==='guests'||scope==='all'?await bumpGuestQuota(tx,admin.id,reason):null;
  return{resetCount,epoch};
 },{isolationLevel:'ReadCommitted',timeout:30000});
 const memberMessage=resetCount?`${SCOPE_LABEL[scope]} ${resetCount}명의 오늘 체험 횟수를 초기화했습니다.`:'초기화할 오늘 체험 횟수가 없습니다.';
 const guestMessage='모든 비회원의 AI 체험 횟수를 초기화했습니다.';
 const message=scope==='guests'?guestMessage:scope==='all'?`${memberMessage} ${guestMessage}`:memberMessage;
 return{message,resetCount,...(epoch===null?{}:{epoch})};
}

/** Reset the visitor and IP quotas by advancing the epoch. Daily service budgets and reward records use separate keys. */
export async function guestAiQuotaStatus(db:any,admin:any){requirePermission(admin,'members','view');const row=await db.platformSetting.findUnique({where:{key:GUEST_QUOTA_EPOCH_SETTING}});const usage=await db.authRateBucket.findUnique({where:{id:digest('ai-photo:guest-total:'+Math.floor(Date.now()/86400000))}});
 const hour=await db.authRateBucket.findUnique({where:{id:digest('ai-photo:guest-total-hour:'+Math.floor(Date.now()/3600000))}});
 return{epoch:await guestQuotaEpoch(db),resetAt:row?.updated_at??null,used:usage?.count??0,limit:await guestDailyCap(db),hourlyUsed:hour?.count??0,hourlyLimit:await guestHourlyCap(db),baseCredits:await guestBaseCredits(db)};}

export async function saveGuestDailyCap(db:PrismaClient,admin:any,input:any){
 requirePermission(admin,'members','update');
 const limit=input?.limit,baseCredits=input?.baseCredits,hourlyLimit=input?.hourlyLimit;
 if(hourlyLimit!==undefined&&!validGuestCap(hourlyLimit))reject(400,'INVALID_GUEST_HOURLY_CAP','시간당 한도는 0 이상의 정수를 입력해 주세요.');
 if(baseCredits!==undefined&&!validGuestCap(baseCredits))reject(400,'INVALID_GUEST_CREDITS','기본 지급 장수는 0 이상의 정수를 입력해 주세요.');
 if(!validGuestCap(limit))reject(400,'INVALID_GUEST_CAP','0 이상의 정수를 입력해 주세요.');
 await db.$transaction(async tx=>{
  const setting={value:{limit},updated_by:admin.id};
  await tx.platformSetting.upsert({where:{key:GUEST_CAP_KEY},create:{key:GUEST_CAP_KEY,...setting},update:setting});
  if(baseCredits!==undefined){
   const base={value:{credits:baseCredits},updated_by:admin.id};
   await tx.platformSetting.upsert({where:{key:GUEST_BASE_KEY},create:{key:GUEST_BASE_KEY,...base},update:base});
  }
  if(hourlyLimit!==undefined){
   const hourly={value:{limit:hourlyLimit},updated_by:admin.id};
   await tx.platformSetting.upsert({where:{key:GUEST_HOURLY_KEY},create:{key:GUEST_HOURLY_KEY,...hourly},update:hourly});
  }
  await appendAudit(tx,{category:'admin',action:'admin.guest_daily_cap',data:{changedBy:admin.id,after:{limit,...(baseCredits===undefined?{}:{baseCredits}),...(hourlyLimit===undefined?{}:{hourlyLimit})}}});
 });
 return{limit,...(baseCredits===undefined?{}:{baseCredits}),...(hourlyLimit===undefined?{}:{hourlyLimit})};
}

async function bumpGuestQuota(tx:Prisma.TransactionClient,adminId:string,reason:string){
 await tx.$executeRaw`INSERT INTO platform_settings (\`key\`,value,updated_by,updated_at)
  VALUES (${GUEST_QUOTA_EPOCH_SETTING},${JSON.stringify({epoch:0})},${adminId},NOW(3))
  ON DUPLICATE KEY UPDATE \`key\`=\`key\``;
 const epoch=await guestQuotaEpoch(tx)+1;
 await tx.platformSetting.update({where:{key:GUEST_QUOTA_EPOCH_SETTING},data:{value:{epoch},updated_by:adminId}});
 await appendAudit(tx,{category:'admin',action:'admin.guest_ai_quota_reset',data:{changedBy:adminId,version:epoch,after:{contentHash:contentDigest(reason)}}});
 return epoch;
}

export async function resetGuestAiQuota(db:PrismaClient,admin:any,input:any){
 requirePermission(admin,'members','update');
 const reason=quotaResetReason(input);
 const epoch=await db.$transaction(tx=>bumpGuestQuota(tx,admin.id,reason));
 return{epoch,message:'모든 비회원의 AI 체험 횟수를 초기화했어요. 하루 전체 체험 한도는 그대로예요.'};
}
