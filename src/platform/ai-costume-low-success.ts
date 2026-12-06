// 2026-11-23 user decision: the "성공률 낮음" costume tag follows the AI request log instead of a hand-made list.
// Once a KST day (05:00, or right away when the last result is over 24 hours old) the worker counts, per costume, the last 14 days of
// requests in ai_photo_failure_details: attempts = successes + policy blocks (other failures such as limits or validation are not
// the costume's fault and are left out). With 5+ attempts a costume under 30% gets the tag and one at 50% or more loses it; between
// 30% and 50%, or with fewer attempts, the previous state stays (no flip-flopping). Only counts are stored, never prompts or members.
import {ConfigService} from '@nestjs/config';
import {PaymentProvider} from './payment-provider';
import {canonicalCostumeId} from './ai-photo-costume-references';
import {dateOnly} from './http';
import {aiRecordExpiry} from './ai-record-retention';
import {isBackgroundReferenceId} from './ai-photo-background-references';
// 2026-12-06 user decision: background presets get the same "성공률 낮음" tag by the same rule (backgroundIds in the same setting).

export const LOW_SUCCESS_SETTING='ai-costume-low-success';
export const LOW_SUCCESS_RULE={windowDays:14,minAttempts:5,thresholds:{tag:0.3,untag:0.5}} as const;
/** The hand-made list of 2026-11-23 (front AI_PHOTO_LOW_SUCCESS_COSTUME_IDS): the state before the first computed run. */
export const LOW_SUCCESS_INITIAL_IDS:readonly string[]=['4298dc','b516a6','752866','9e6184','6ee320','313a28','105dc8'];
/** Same codes the costume fit review counts as policy failures (ai-costume-review.ts). Input-photo refusals
 * (PROVIDER_INPUT_BLOCKED, INPUT_BLOCKED_LIMIT) are not the costume's fault, so they are not counted. */
export const POLICY_BLOCK_CODES=new Set(['PROVIDER_OUTPUT_BLOCKED','OUTPUT_MATERIAL_BLOCKED','OUTPUT_BLOCKED_LIMIT','UNSAFE_OUTPUT']);
const DAY=86400000,RUN_HOUR_KST=5;
type Stats=Record<string,{attempts:number;succeeded:number}>;

function idList(value:unknown):string[]|undefined{
 let ids:unknown=value;if(typeof value==='string'){try{ids=JSON.parse(value);}catch{ids=value.split(',');}}
 return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string'):undefined;
}
/** One decrypted request record → the costumes it tried and whether it worked; undefined when it is not a costume attempt. */
export function costumeAttempt(payload:any):{ids:string[];succeeded:boolean}|undefined{
 const succeeded=payload?.outcome==='succeeded';
 if(!succeeded&&!(payload?.outcome==='failed'&&POLICY_BLOCK_CODES.has(payload.errorCode)))return undefined;
 // trace.costumeIds is the validated list; options.costumeIds is the raw input (a JSON string for multipart edits).
 const ids=[...new Set((idList(payload.costumeIds)??idList(payload.options?.costumeIds)??[]).map(id=>canonicalCostumeId(id.trim())).filter((id):id is string=>!!id))];
 return ids.length?{ids,succeeded}:undefined;
}
/** One decrypted request record → the background preset it used and whether it worked; undefined when none or not counted. */
export function backgroundAttempt(payload:any):{id:string;succeeded:boolean}|undefined{
 const succeeded=payload?.outcome==='succeeded';
 if(!succeeded&&!(payload?.outcome==='failed'&&POLICY_BLOCK_CODES.has(payload.errorCode)))return undefined;
 const id=payload?.options?.backgroundId;
 return isBackgroundReferenceId(id)?{id,succeeded}:undefined;
}
export function lowSuccessIds(previous:readonly string[],stats:Stats){
 const ids=new Set(previous),{minAttempts,thresholds}=LOW_SUCCESS_RULE;
 for(const [id,s] of Object.entries(stats)){
  if(s.attempts<minAttempts)continue;const rate=s.succeeded/s.attempts;
  if(rate<thresholds.tag)ids.add(id);else if(rate>=thresholds.untag)ids.delete(id);
 }
 return [...ids].sort();
}
/** Records created in the last windowDays: every record expires a fixed retention after it was written (aiRecordExpiry). */
export async function costumeStats(db:any,decrypt:(value:string)=>string,now:Date){
 const stats:Stats={},backgroundStats:Stats={};let unreadable=0,cursor:string|undefined;
 const where={expires_at:{gt:aiRecordExpiry(+now-LOW_SUCCESS_RULE.windowDays*DAY)}};
 for(;;){
  const rows=await db.aiPhotoFailureDetail.findMany({where,select:{request_id:true,payload_encrypted:true},orderBy:{request_id:'asc'},...(cursor?{cursor:{request_id:cursor},skip:1}:{}),take:500});
  if(!rows.length)break;cursor=rows[rows.length-1].request_id;
  for(const row of rows){
   let payload:any;try{payload=JSON.parse(decrypt(row.payload_encrypted));}catch{unreadable++;continue;}
   const attempt=costumeAttempt(payload);
   const bg=backgroundAttempt(payload);if(bg){const s=backgroundStats[bg.id]||(backgroundStats[bg.id]={attempts:0,succeeded:0});s.attempts++;if(bg.succeeded)s.succeeded++;}
   for(const id of attempt?.ids??[]){const s=stats[id]||(stats[id]={attempts:0,succeeded:0});s.attempts++;if(attempt!.succeeded)s.succeeded++;}
  }
 }
 return{stats,backgroundStats,unreadable};
}
/** Public: the current tagged ids, or null before the first run (the front then keeps its built-in list). */
export async function lowSuccessCostumes(db:any){
 const value=(await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}}))?.value as any;
 return{ids:Array.isArray(value?.ids)?value.ids.filter((id:unknown)=>typeof id==='string'):null,backgroundIds:Array.isArray(value?.backgroundIds)?value.backgroundIds.filter((id:unknown)=>typeof id==='string'):[],computedAt:typeof value?.computedAt==='string'?value.computedAt:null};
}
const kstHour=(now:Date)=>Number(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(now));
/** Worker job. One claim per KST day (platform_jobs), so several workers or restarts run it once; a failed run retries after an hour. */
export async function refreshLowSuccessCostumes(db:any,config:ConfigService,now:Date,alert?:(added:string[],removed:string[],ids:string[],stats:Stats,day:string)=>Promise<unknown>){
 if(!config.get('DATA_ENCRYPTION_KEY'))return 0;
 const previous=(await db.platformSetting.findUnique({where:{key:LOW_SUCCESS_SETTING}}))?.value as any,last=Date.parse(previous?.computedAt);
 if(kstHour(now)<RUN_HOUR_KST&&Number.isFinite(last)&&+now-last<DAY)return 0;
 const day=dateOnly(now),id=`ai-costume-low-success-${day}`;
 await db.platformJob.upsert({where:{id},create:{id,locked_until:new Date(0)},update:{}});
 const claim=await db.platformJob.updateMany({where:{id,completed_at:null,locked_until:{lt:now}},data:{locked_until:new Date(+now+3600000)}});if(!claim.count)return 0;
 const crypto=new PaymentProvider(config),{stats,backgroundStats,unreadable}=await costumeStats(db,v=>crypto.decrypt(v),now);
 const before:string[]=Array.isArray(previous?.ids)?previous.ids:[...LOW_SUCCESS_INITIAL_IDS],ids=lowSuccessIds(before,stats);
 const backgroundIds=lowSuccessIds(Array.isArray(previous?.backgroundIds)?previous.backgroundIds:[],backgroundStats);
 const value={ids,computedAt:now.toISOString(),windowDays:LOW_SUCCESS_RULE.windowDays,minAttempts:LOW_SUCCESS_RULE.minAttempts,thresholds:LOW_SUCCESS_RULE.thresholds,stats,unreadable,backgroundIds,backgroundStats};
 await db.platformSetting.upsert({where:{key:LOW_SUCCESS_SETTING},create:{key:LOW_SUCCESS_SETTING,value,updated_by:'worker'},update:{value,updated_by:'worker'}});
 const added=ids.filter(x=>!before.includes(x)),removed=before.filter(x=>!ids.includes(x)).sort();
 if((added.length||removed.length)&&alert)await alert(added,removed,ids,stats,day);
 await db.platformJob.update({where:{id},data:{completed_at:now,note:`tagged=${ids.length} backgrounds=${backgroundIds.length} added=${added.length} removed=${removed.length} costumes=${Object.keys(stats).length} unreadable=${unreadable}`}});
 return added.length+removed.length;
}
