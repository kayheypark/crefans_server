import {landingSource} from './funnel-stats';
import {reject} from './http';

// 2026-11-23 user decision (가입 시 첫 유입 utm 저장): a signup may carry the tab's first visit (utm_* values, first page path and
// time) so ad visits can be followed to a signup. Same value rules as the landing alert and trial entry (ASCII utm up to 40
// characters, a plain lowercase path without query); invalid values are dropped one by one, never rejected, so the signup
// itself never fails on them. Values that look like a Korean mobile number are dropped too, so no personal data is kept.
const PHONE=/(^|[^0-9])01[016789][-.]?[0-9]{3,4}[-.]?[0-9]{4}($|[^0-9])/,PATH=/^\/[a-z0-9/_-]{0,120}$/,UTM=/^[A-Za-z0-9_.-]{1,40}$/;
const MAX_AGE_MS=30*86400000,SKEW_MS=5*60000,POST_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const clean=(value:string|undefined)=>value&&!PHONE.test(value)?value:'';
export function memberEntrySource(input:any,now=new Date()){
 const utm=landingSource(input);
 const path=typeof input?.landingPath==='string'&&PATH.test(input.landingPath)?clean(input.landingPath):'';
 const seen=typeof input?.firstSeenAt==='string'&&input.firstSeenAt.length<=40?new Date(input.firstSeenAt):null;
 const first_seen_at=seen&&!Number.isNaN(+seen)&&+seen<=+now+SKEW_MS&&+seen>=+now-MAX_AGE_MS?seen:null;
 // 2026-12-08: the member post whose blurred preview led to this signup ("회원가입하고 보기").
 const signup_post_id=typeof input?.signupPostId==='string'&&POST_ID.test(input.signupPostId)?input.signupPostId:'';
 const row={utm_source:clean(utm.utmSource),utm_medium:clean(utm.utmMedium),utm_campaign:clean(utm.utmCampaign),utm_content:clean(utm.utmContent),landing_path:path,signup_post_id};
 return Object.values(row).some(Boolean)?{...row,first_seen_at}:null;
}
export async function recordMemberEntrySource(tx:any,memberId:string,input:unknown){
 const row=memberEntrySource(input);
 if(!row)return;
 // A post id is kept only when that post exists; anything else is dropped like other invalid values.
 if(row.signup_post_id&&!await tx.posting.findFirst({where:{id:row.signup_post_id,is_deleted:false},select:{id:true}}))row.signup_post_id='';
 if(Object.entries(row).some(([key,value])=>key!=='first_seen_at'&&value))await tx.memberEntrySource.create({data:{member_id:memberId,...row}});
}
/** Console member list filter: exact utm_source / utm_campaign (same pattern as stored values); anything else is a 400. */
export function entryFilter(query:any){
 const value=(key:string)=>{const v=query?.[key];if(v===undefined||v==='')return undefined;if(typeof v!=='string'||!UTM.test(v))reject(400,'INVALID_QUERY','조회 조건을 확인해주세요.');return v;};
 const utm_source=value('utmSource'),utm_campaign=value('utmCampaign');
 return utm_source||utm_campaign?{...(utm_source?{utm_source}:{}),...(utm_campaign?{utm_campaign}:{})}:null;
}
export const entryView=(row:any,posts:any[]=[])=>{if(!row)return null;const post=row.signup_post_id?posts.find((p:any)=>p.id===row.signup_post_id):null;return{utmSource:row.utm_source||null,utmMedium:row.utm_medium||null,utmCampaign:row.utm_campaign||null,utmContent:row.utm_content||null,landingPath:row.landing_path||null,firstSeenAt:row.first_seen_at??null,signupPost:row.signup_post_id?{id:row.signup_post_id,title:post?.title??null,authorId:post?.user_sub??null}:null};};
