import {refreshMemberBalance} from './member-balance-summary';
import {createHash,randomUUID} from 'crypto';
import {appendAudit} from './audit';
import {digest} from '../auth/local/credentials';
import {suspension} from './suspension';
import {reject} from './http';

// 2026-11-24 user decision (탈퇴한 사람 재가입 허용): a withdrawn person may sign up again with the same email, phone number and
// CI (PASS), as a NEW account; the withdrawn account is not merged and its data stays (flags only, member-purge.ts).
// The identifiers are released at withdrawal (service.closeAccount): the unique columns then only ever hold values of accounts
// that have not withdrawn, so every signup / email-change / phone check keeps its plain "already used" test and the DB unique
// constraints stay the race guard. The original values move to released_* for operators and for the reward checks below.
// The handle is NOT released (watermarks keep printing the old address, member-purge.ts); a new account gets a new handle.
export const releasedEmail=(id:string)=>`withdrawn-${id}@deleted.invalid`;
// Same daily bucket as AiPhotoService.creatorKey / aiPhotoUsageId (ai-photo-grants.ts), kept local to avoid an import cycle.
const aiPhotoUsageId=(id:string,now:number)=>digest(`ai-photo:creator-day:${id}:${Math.floor(now/86400000)}`);
const releasedPhoneHash=(id:string)=>createHash('sha256').update('released-phone:'+id).digest('hex');

/** Inside the withdrawal transaction. Idempotent: a value already released is not moved again. */
export async function releaseWithdrawnIdentifiers(tx:any,id:string){
 const m=await tx.member.findUnique({where:{id},select:{email:true,identity_hash:true}});if(!m)return;
 const placeholder=releasedEmail(id);
 if(m.email!==placeholder||m.identity_hash)await tx.member.update({where:{id},data:{email:placeholder,identity_hash:null,...(m.email!==placeholder?{released_email:m.email}:{}),...(m.identity_hash?{released_identity_hash:m.identity_hash}:{})}});
 const phone=await tx.memberPhone.findUnique({where:{member_id:id},select:{phone_hash:true,released_phone_hash:true}});
 if(phone&&!phone.released_phone_hash)await tx.memberPhone.update({where:{member_id:id},data:{phone_hash:releasedPhoneHash(id),released_phone_hash:phone.phone_hash}});
}

// 2026-12-12 user request (실명 1명당 이메일 1개): a withdrawn person may rejoin only with the email of an earlier account of the
// same CI. Different-email rejoin was used to collect signup rewards again. Bounded by what is kept: the console erase and the
// 30-day purge clear released_identity_hash (member-purge.ts), after which the CI no longer blocks.
export async function assertCiEmail(db:any,identityHash:string,email:string){
 const earlier=await db.member.findMany({where:{released_identity_hash:identityHash,withdrawn_at:{not:null}},select:{released_email:true}});
 if(earlier.length&&!earlier.some((m:any)=>m.released_email===email))reject(409,'IDENTITY_EMAIL_LOCKED','이 본인인증 정보로 가입했던 계정이 있어요. 예전에 쓰던 이메일로만 다시 가입할 수 있어요.');
}

/** Withdrawn accounts holding (in released_*) the email, CI or verified phone this member uses now, newest withdrawal first. */
async function matchingWithdrawn(db:any,id:string){
 const m=await db.member.findUnique({where:{id},select:{email:true,identity_hash:true,rejoined_from:true}});if(!m)return{member:null,rows:[] as any[]};
 const phone=await db.memberPhone.findUnique({where:{member_id:id},select:{phone_hash:true}});
 const byPhone=phone?(await db.memberPhone.findMany({where:{released_phone_hash:phone.phone_hash},select:{member_id:true}})).map((p:any)=>p.member_id):[];
 const rows=await db.member.findMany({where:{id:{not:id},withdrawn_at:{not:null},OR:[{released_email:m.email},...(m.identity_hash?[{released_identity_hash:m.identity_hash}]:[]),...(byPhone.length?[{id:{in:byPhone}}]:[])]},select:{id:true,rejoined_from:true},orderBy:{withdrawn_at:'desc'}});
 return{member:m,rows};
}

/**
 * Every other account of the same person: withdrawn accounts matched by email / CI / phone, the first withdrawn account recorded at
 * signup (rejoined_from), and all accounts that recorded the same first account. Used so one person gets a one-time reward once.
 */
export async function previousAccounts(db:any,id:string):Promise<string[]>{
 const {member,rows}=await matchingWithdrawn(db,id);if(!member)return[];
 const roots=[...new Set([...rows.map((r:any)=>r.rejoined_from||r.id),...(member.rejoined_from?[member.rejoined_from]:[])])];
 if(!roots.length)return[];
 const chain=await db.member.findMany({where:{id:{not:id},OR:[{id:{in:roots}},{rejoined_from:{in:roots}}]},select:{id:true}});
 return [...new Set([...rows.map((r:any)=>r.id),...chain.map((c:any)=>c.id)])];
}

/**
 * Inside the signup transaction, after the email / CI / phone are stored on the new account. Records the person's first withdrawn
 * account and carries today's used free AI photo tries over, so withdrawing and signing up again does not reset the daily allowance.
 */
export async function linkRejoinedMember(tx:any,id:string){
 const {rows}=await matchingWithdrawn(tx,id);if(!rows.length)return null;
 const root=rows[0].rejoined_from||rows[0].id;
 await tx.member.update({where:{id},data:{rejoined_from:root}});
 const prior=await previousAccounts(tx,id),now=Date.now();
 const used=(await tx.authRateBucket.findMany({where:{id:{in:prior.map(p=>aiPhotoUsageId(p,now))}},select:{count:true}})).reduce((n:number,b:any)=>n+b.count,0);
 if(used>0){const day=Math.floor(now/86400000);await tx.$executeRaw`INSERT INTO auth_rate_buckets (id,count,expires_at,quota_generation) VALUES (${aiPhotoUsageId(id,now)},${used},${new Date((day+1)*86400000)},${randomUUID()}) ON DUPLICATE KEY UPDATE count=GREATEST(count,${used})`;}
 if(used>0)await refreshMemberBalance(tx,id,['daily'],new Date(now));
 await appendAudit(tx,{category:'auth',action:'member.rejoined',entityId:id,data:{memberId:id,targetId:root}});
 await inheritSuspension(tx,id,prior);
 return root;
}

/**
 * 2026-11-24 user decision: withdrawing and signing up again must not escape a restriction. The new account copies the strongest
 * still-active restriction of the person's earlier accounts (indefinite over dated, then the latest end; expired ones are ignored)
 * at signup, so every existing check (login refused with ACCOUNT_SUSPENDED, sessions, rewards) applies unchanged. Signup itself
 * still succeeds, like an existing suspended account that keeps its row but cannot sign in; an operator lifts it on the new account.
 */
async function inheritSuspension(tx:any,id:string,prior:string[]){
 const now=new Date(),active=(await tx.member.findMany({where:{id:{in:prior},suspended_at:{not:null}},select:{id:true,suspended_at:true,suspended_until:true,suspension_reason:true}})).filter((m:any)=>suspension(m,now));
 if(!active.length)return;
 const from=active.sort((a:any,b:any)=>(a.suspended_until?a.suspended_until.getTime():Infinity)-(b.suspended_until?b.suspended_until.getTime():Infinity)).pop();
 const reason=from.suspension_reason||'이전 계정 이용 제한 승계';
 await tx.member.update({where:{id},data:{suspended_at:now,suspended_until:from.suspended_until,suspension_reason:reason,suspension_from:from.id}});
 await tx.moderationAction.create({data:{target_type:'MEMBER',target_id:id,action:'member.suspension_inherited',reason:reason.slice(0,500),until:from.suspended_until,admin_id:'system:rejoin',actor_type:'SYSTEM'}});
 await appendAudit(tx,{category:'admin',action:'member.suspension_inherited',entityId:id,data:{memberId:id,targetId:from.id}});
}
