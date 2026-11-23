import {appendAudit} from './audit';
import {can} from './admin-permissions';
import {reject} from './http';
import {REPLAY_URL} from './admin-ai-trials';

// 2026-11-24 user request: console "AI 가이드 질문 기록" — the questions people asked the AI guide (guide.crefans.com and the
// service support page) with the answers, newest first. Same rule as the AI request text in the AI records: members.view and
// logs.view. Every list and detail view is written to the admin audit log. Rows come from guide-advisor.ts (guide_advisor_logs).
export const PAGE=30;
const SUMMARY=120;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RESULTS=['answered','not_found','blocked','refused','limited','error'];
function requireView(admin:any){if(!can(admin,'members','view')||!can(admin,'logs','view'))reject(403,'ADMIN_FORBIDDEN','회원 조회와 운영 로그 조회 권한이 필요합니다.');}

/** Search: a guest trial id, a member id or PostHog session/visitor number (UUID), a browser id (64 hex), else question text. */
function searchWhere(raw:unknown){
 const q=String(raw??'').trim();if(!q)return{};
 if(q.length>100)reject(400,'ADVISOR_LOG_QUERY_INVALID','검색어는 100자 이내로 입력해 주세요.');
 const lower=q.toLowerCase();
 if(/^guest:[0-9a-f]{40}$/.test(lower))return{guest_id:lower};
 if(UUID.test(lower))return{OR:[{member_id:q},{member_id:lower},{replay_session_id:lower},{replay_visitor_id:lower}]};
 if(/^[0-9a-f]{64}$/.test(lower))return{client_key:lower};
 return{question:{contains:q}};
}

export async function listAdvisorLogs(db:any,admin:any,query:any){
 requireView(admin);
 const page=Math.max(1,Math.min(1000,Number.parseInt(String(query?.page??'1'),10)||1));
 const where:any={...searchWhere(query?.q)};
 if(query?.source==='guide'||query?.source==='service')where.source=query.source;
 if(RESULTS.includes(query?.result))where.result=query.result;
 const [total,rows]=await Promise.all([db.guideAdvisorLog.count({where}),db.guideAdvisorLog.findMany({where,orderBy:[{created_at:'desc'},{id:'desc'}],skip:(page-1)*PAGE,take:PAGE,
  select:{id:true,created_at:true,source:true,result:true,error_code:true,question:true,member_id:true,guest_id:true,client_key:true,replay_session_id:true}})]);
 const memberIds=[...new Set(rows.map((r:any)=>r.member_id).filter(Boolean))];
 const members=new Map((memberIds.length?await db.member.findMany({where:{id:{in:memberIds}},select:{id:true,nickname:true}}):[]).map((m:any)=>[m.id,m.nickname]));
 await appendAudit(db,{category:'admin',action:'admin.guide_advisor_logs_listed',data:{changedBy:admin.id,count:rows.length}});
 return{total,page,pageSize:PAGE,items:rows.map((r:any)=>({id:r.id,at:r.created_at,source:r.source,result:r.result,errorCode:r.error_code,
  question:r.question.length>SUMMARY?r.question.slice(0,SUMMARY)+'…':r.question,memberId:r.member_id,memberName:r.member_id?members.get(r.member_id)??null:null,
  guestId:r.guest_id,clientKey:r.client_key,replay:!!r.replay_session_id}))};
}

/** One question with the full answer and what it links to (member, guest trial, PostHog replay, same browser). Audit-logged. */
export async function advisorLogDetail(db:any,admin:any,id:string){
 requireView(admin);
 const row=typeof id==='string'&&id.length<=191?await db.guideAdvisorLog.findUnique({where:{id}}):null;
 if(!row)reject(404,'ADVISOR_LOG_NOT_FOUND','질문 기록을 찾을 수 없어요.');
 const [member,trial,sameBrowser]=await Promise.all([
  row.member_id?db.member.findUnique({where:{id:row.member_id},select:{id:true,nickname:true,enabled:true}}):null,
  row.guest_id?db.platformAuditLog.findFirst({where:{action:'guest.consented',entity_id:row.guest_id},select:{id:true}}):null,
  row.client_key?db.guideAdvisorLog.count({where:{client_key:row.client_key}}):0,
 ]);
 await appendAudit(db,{category:'admin',action:'admin.guide_advisor_log_viewed',entityId:row.id,data:{changedBy:admin.id}});
 return{id:row.id,at:row.created_at,source:row.source,result:row.result,errorCode:row.error_code,question:row.question,answer:row.answer,modelAnswer:row.model_answer,
  sources:Array.isArray(row.sources)?row.sources:[],durationMs:row.duration_ms,requestId:row.request_id,
  member:row.member_id?{id:row.member_id,nickname:member?.nickname??null,enabled:member?.enabled??null,exists:!!member}:null,
  guest:row.guest_id?{id:row.guest_id,trial:!!trial}:null,
  replay:row.replay_session_id?{sessionId:row.replay_session_id,visitorId:row.replay_visitor_id,url:REPLAY_URL+encodeURIComponent(row.replay_session_id)}:null,
  clientKey:row.client_key,sameBrowser};
}
