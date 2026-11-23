import {appendAudit} from './audit';
import {reject} from './http';

// 2026-11-24 user request: the console member AI record links to that member's PostHog replays, like the trial history. The signed-in
// browser reports the PostHog session number (and visitor number, both random UUIDs, no content); our server stores them with the
// member id in the audit ledger (member.replay_session / member.replay_visitor, source_id keeps the number). PostHog never receives the
// member's id, e-mail or nickname. 처리방침 문구는 사용자가 직접 개정한다(2026-11-24 결정: generic.5 는 되돌림). At most 50 new sessions a member a day.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MEMBER_REPLAY_DAILY=50;
export async function recordMemberReplaySession(db:any,limiter:{limit(key:string,max:number,seconds:number):Promise<unknown>},member:string,sessionId:unknown,distinctId?:unknown){
 if(typeof sessionId!=='string'||!UUID.test(sessionId))reject(400,'REPLAY_SESSION_INVALID','세션 번호를 확인해 주세요.');
 const session=(sessionId as string).toLowerCase(),key=`member-replay:${member}:${session}`;
 if(!await db.platformAuditLog.findUnique({where:{source_id:key},select:{id:true}})){
  try{await limiter.limit('member-replay:'+member,MEMBER_REPLAY_DAILY,86400);}catch(error:any){if(error?.getStatus?.()!==429)throw error;return{recorded:false};}
  await appendAudit(db,{category:'business',action:'member.replay_session',entityId:member,sourceId:key});
 }
 const visitor=typeof distinctId==='string'&&UUID.test(distinctId)?distinctId.toLowerCase():'';
 if(visitor&&!await db.platformAuditLog.findUnique({where:{source_id:`member-visitor:${member}:${visitor}`},select:{id:true}}))
  await appendAudit(db,{category:'business',action:'member.replay_visitor',entityId:member,sourceId:`member-visitor:${member}:${visitor}`});
 return{recorded:true};
}
