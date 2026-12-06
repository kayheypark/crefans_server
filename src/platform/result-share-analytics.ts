// 2026-12-06 user request ("운영콘솔에 공유 분석 있어야함. 결과 페이지 공유한 리스트들"): AI 결과 공유 링크(/r/<code>)별 목록과
// 공유 경로·방문·전환. 사용자 결정(클릭): 기본 목록+경로+방문 수+전환, 콘텐츠 열람 권한(content.view), 이전 링크는 사진 생성 시각으로 대체(추정).
// - 공유 경로: 결과 화면 공유 버튼 결과(telemetry/share 의 code)와 카카오 친구 보내기 성공. 누를 때마다 1건.
// - 방문·전환: /r 페이지가 보내는 기록. 링크 주인 본인과 봇은 제외, 같은 방문자(서버 비밀값+IP+UA 해시)는 링크당 1번만.
//   전환(trial·signup)은 방문 기록이 있는 방문자의 브라우저가 알려 주는 값이라 근사치다(위조 가능, 분석용).
import {createHash} from 'crypto';
import {reject} from './http';
import {adminPage} from './admin-console';
import {isGuestId} from './guest-policy';

export const SHARE_CHANNELS=['native','copy','kakao','download','friend'] as const;
export const VISITOR_KINDS=['visit','trial','signup'] as const;
export const SHARE_CODE=/^[a-f0-9]{32}$/;

export function shareVisitor(secret:string,ip:string|undefined,userAgent:unknown){
 return createHash('sha256').update(`${secret}:result-share-visitor:${ip||'unknown'}:${typeof userAgent==='string'?userAgent.slice(0,300):''}`).digest('hex');
}
/** One share-button outcome for a link. Unknown codes are ignored (never an error for the sharer). */
export async function recordShareChannel(db:any,code:unknown,kind:string){
 if(typeof code!=='string'||!SHARE_CODE.test(code)||!(SHARE_CHANNELS as readonly string[]).includes(kind))return false;
 const n=await db.$executeRaw`INSERT INTO ai_result_share_events(code,kind,visitor) SELECT code,${kind},NULL FROM ai_result_shares WHERE code=${code}`;
 return n>0;
}
/** visit / trial / signup, once per visitor and link. A trial or signup counts only after a visit by the same visitor. */
export async function recordVisitorEvent(db:any,code:string,kind:string,visitor:string){
 if(!(VISITOR_KINDS as readonly string[]).includes(kind))reject(400,'INVALID_SHARE_EVENT','알 수 없는 기록이에요.');
 if(kind!=='visit'){const seen=await db.aiResultShareEvent.findFirst({where:{code,kind:'visit',visitor},select:{id:true}});if(!seen)return false;}
 const n=await db.$executeRaw`INSERT IGNORE INTO ai_result_share_events(code,kind,visitor) VALUES(${code},${kind},${visitor})`;
 return n>0;
}

type Row={code:string;presets:unknown;campaign:string|null;created_at:Date|null;media_created_at:Date;user_sub:string;media_deleted:number|boolean};
const kinds=[...SHARE_CHANNELS,...VISITOR_KINDS];
const zero=()=>Object.fromEntries(kinds.map(k=>[k,0])) as Record<string,number>;
/** Console list (content.view): newest first by share time, or the photo's creation time for links made before 2026-12-06. */
export async function adminResultShares(db:any,query:any){
 const {page,size,skip}=adminPage(query);
 const [rows,[{total}],sums]=await Promise.all([
  db.$queryRaw<Row[]>`SELECT s.code,s.presets,s.campaign,s.created_at,m.created_at AS media_created_at,m.user_sub,m.is_deleted AS media_deleted FROM ai_result_shares s JOIN medias m ON m.id=s.media_id ORDER BY COALESCE(s.created_at,m.created_at) DESC,s.code DESC LIMIT ${size} OFFSET ${skip}`,
  db.$queryRaw<{total:bigint}[]>`SELECT COUNT(*) AS total FROM ai_result_shares`,
  db.aiResultShareEvent.groupBy({by:['kind'],_count:{_all:true}}),
 ]);
 const codes=rows.map((r:Row)=>r.code);
 const counts=codes.length?await db.aiResultShareEvent.groupBy({by:['code','kind'],where:{code:{in:codes}},_count:{_all:true}}):[];
 const members=rows.map((r:Row)=>r.user_sub).filter((id:string)=>!isGuestId(id));
 const names=new Map<string,string>((members.length?await db.member.findMany({where:{id:{in:[...new Set(members)]}},select:{id:true,nickname:true}}):[]).map((m:any)=>[m.id,m.nickname]));
 const totals=zero();for(const s of sums)totals[s.kind]=s._count._all;
 return{page,pageSize:size,total:Number(total),totals,items:rows.map((r:Row)=>{
  const c=zero();for(const x of counts)if(x.code===r.code)c[x.kind]=x._count._all;
  const guest=isGuestId(r.user_sub);
  return{code:r.code,sharedAt:(r.created_at||r.media_created_at).toISOString(),estimated:!r.created_at,owner:{id:r.user_sub,guest,name:guest?null:names.get(r.user_sub)??null},
   presets:typeof r.presets==='string'?JSON.parse(r.presets):r.presets,campaign:r.campaign,counts:c,link:'/r/'+r.code,deleted:!!Number(r.media_deleted),image:'/api/v1/admin/result-shares/'+r.code+'/thumbnail'};
 })};
}

// 2026-12-06 user report ("공유 분석에서 xbox 뜸"): the public /media/result-shares/<code>/image answers with
// Cross-Origin-Resource-Policy: same-origin, so the console (admin.crefans.com) could not show it from crefans.com, and links
// whose result is no longer shareable 404 there. The console now uses its own thumbnail route (content.view); deleted photos are 404.
export async function resultShareMedia(db:any,code:string){
 if(typeof code!=='string'||!SHARE_CODE.test(code))reject(404,'RESULT_NOT_FOUND','공유 결과를 찾을 수 없어요.');
 const [row]=await db.$queryRaw<{media_id:string}[]>`SELECT media_id FROM ai_result_shares WHERE code=${code}`;
 const media=row?await db.media.findUnique({where:{id:row.media_id}}):null;
 if(!media||media.is_deleted||media.type!=='IMAGE')reject(404,'RESULT_NOT_FOUND','공유 결과를 찾을 수 없어요.');
 return media;
}
