import {ConfigService} from '@nestjs/config';
import {aiFailureDetail} from './ai-photo-failures';
import {can} from './admin-permissions';
import {isIP} from 'node:net';
import {auditCategories,safeAuditData} from './audit';
import {adminPage,revenuePeriod} from './admin-console';
import {reject,text} from './http';

function logAdmin(admin:any){if(!can(admin,'logs','view'))reject(403,'LOG_ADMIN_REQUIRED','운영 로그 조회 권한이 필요합니다.');}
function filter(query:any,key:string,max=191){if(query[key]===undefined||query[key]==='')return undefined;const value=text(query[key],max);if(!/^[a-zA-Z0-9_.:-]+$/.test(value))reject(400,'INVALID_LOG_FILTER','로그 검색값을 확인해주세요.');return value;}
export function auditView(row:any){return{id:row.id,category:row.category,action:row.action,level:row.level,actorId:row.actor_id,actorRole:row.actor_role,ip:row.ip,peerIp:row.peer_ip,requestId:row.request_id,jobId:row.job_id,entityId:row.entity_id,sourceId:row.source_id,release:row.release,environment:row.environment,status:row.status_code,durationMs:row.duration_ms,at:row.occurred_at,metadata:safeAuditData(row.metadata as Record<string,unknown>)};}
// Older manual grants recorded the operator as memberId. Resolve their recipient from the grant.
async function withPromotionRecipients(db:any,rows:any[]){
 const ids=[...new Set(rows.filter(r=>r.action==='beans.promotion'&&r.entity_id).map(r=>r.entity_id))];
 if(!ids.length)return rows;
 const grants=await db.beanPromotion.findMany({where:{id:{in:ids}},select:{id:true,member_id:true}});
 const recipients=new Map(grants.map(g=>[g.id,g.member_id]));
 return rows.map(r=>recipients.has(r.entity_id)&&r.action==='beans.promotion'
  ?{...r,metadata:{...r.metadata,memberId:recipients.get(r.entity_id)}}:r);
}
export async function adminLogs(db:any,admin:any,query:any){
 logAdmin(admin);const period=revenuePeriod(query),{page,size,skip}=adminPage(query),category=filter(query,'category',24),level=filter(query,'level',8),ip=filter(query,'ip',45);
 if(category&&!auditCategories.includes(category as any)||level&&!['info','warning','error'].includes(level)||ip&&!isIP(ip))reject(400,'INVALID_LOG_FILTER','로그 필터를 확인해주세요.');
 if(query.aiAttempts!==undefined&&!['true','false'].includes(query.aiAttempts))reject(400,'INVALID_LOG_FILTER','AI 시도 필터를 확인해주세요.');
 const where:any={occurred_at:{gte:period.start,lt:period.end},...(category?{category}:{}),...(level?{level}:{}),...(ip?{ip}:{})};
 for(const [key,column]of[['requestId','request_id'],['actorId','actor_id'],['entityId','entity_id'],['jobId','job_id'],['action','action']]){const value=filter(query,key);if(value)where[column]=value;}
 if(query.aiAttempts==='true')where.action='ai-photo.started';
 const [rows,total]=await db.$transaction([db.platformAuditLog.findMany({where,orderBy:[{occurred_at:'desc'},{id:'desc'}],skip,take:size}),db.platformAuditLog.count({where})]);
 const ids=rows.filter(r=>r.action==='ai-photo.started').map(r=>r.request_id).filter(Boolean);
 const events=ids.length?await db.platformAuditLog.findMany({where:{request_id:{in:ids},action:{in:['ai-photo.succeeded','ai-photo.failed','ai-photo.phase.started','ai-photo.step.started']}},orderBy:[{occurred_at:'asc'},{id:'asc'}]}):[];
 return{items:(await withPromotionRecipients(db,rows)).map(r=>({...auditView(r),...(r.action==='ai-photo.started'?{aiAttempt:attemptView([r,...events.filter(e=>e.request_id===r.request_id)])}:{})})),total,page,pageSize:size,period:{from:period.from,to:period.to,timeZone:'Asia/Seoul'}};
}
export async function adminLogDetail(db:any,admin:any,id:string,config?:ConfigService){
 logAdmin(admin);if(!/^[a-f0-9-]{36}$/i.test(id))reject(400,'INVALID_LOG_ID','로그 ID를 확인해주세요.');const row=await db.platformAuditLog.findUnique({where:{id}})??await db.platformAuditLog.findUnique({where:{source_id:id}});if(!row)reject(404,'LOG_NOT_FOUND','로그를 찾을 수 없습니다.');
 const links=[...(row.request_id?[{request_id:row.request_id}]:[]),...(row.entity_id?[{entity_id:row.entity_id}]:[]),...(row.job_id?[{job_id:row.job_id}]:[])];
 const related=links.length?await db.platformAuditLog.findMany({where:{OR:links},orderBy:[{occurred_at:'desc'},{id:'desc'}],take:101}):[row];
 const delivery=row.source_id?await db.platformOperationalEvent.findUnique({where:{id:row.source_id},select:{attempts:true,available_at:true,delivered_at:true,last_error_code:true}}):null;
 const attemptEvents=row.request_id?await db.platformAuditLog.findMany({where:{request_id:row.request_id,action:{startsWith:'ai-photo.'}},orderBy:[{occurred_at:'asc'},{id:'asc'}],take:200}):[];
 const aiAttempt=attemptEvents.some(r=>r.action==='ai-photo.started')?{...attemptView(attemptEvents),events:attemptEvents.map(auditView)}:null;
 // The encrypted request record exists for failed and (since 2026-11-16) succeeded attempts; payload.outcome tells them apart.
 const failure=related.find(r=>r.action==='ai-photo.failed')||(row.request_id?attemptEvents.find(r=>r.action==='ai-photo.succeeded'):undefined);
 const aiFailure=failure?.request_id?await aiFailureDetail(db,admin,failure.request_id,config):null;
 const [displayRow,...timeline]=await withPromotionRecipients(db,[row,...related.slice(0,100)]);
 const memberId=displayRow.metadata?.memberId;
 const member=typeof memberId==='string'&&can(admin,'members','view')?await db.member.findUnique({where:{id:memberId},select:{id:true,nickname:true}}):null;
 return{member,aiAttempt,aiFailure,event:auditView(displayRow),timeline:timeline.reverse().map(auditView),hasMore:related.length>100,delivery};
}

function attemptView(events:any[]){
 const start=events.find(r=>r.action==='ai-photo.started'),end=events.find(r=>['ai-photo.succeeded','ai-photo.failed'].includes(r.action)),steps=events.filter(r=>r.action==='ai-photo.step.started');
 const phases=events.filter(r=>r.action==='ai-photo.phase.started');
 return{status:end?.action==='ai-photo.succeeded'?'succeeded':end?'failed':start&&Date.now()-new Date(start.occurred_at).getTime()>600000?'unknown':'in_progress',selectedModel:start?.metadata?.selectedModel||null,selectedProvider:start?.metadata?.selectedProvider||null,currentStage:phases[phases.length-1]?.metadata?.operation||'validation',attemptedModels:[...new Set(steps.map(r=>r.metadata?.model).filter(Boolean))],durationMs:end?.duration_ms??null};
}
