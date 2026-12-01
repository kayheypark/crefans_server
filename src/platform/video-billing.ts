import {createHash} from 'crypto';
import {reservePaidUnits,finishPaidUnits} from './ai-shop';
import {appendAudit} from './audit';
import {reject} from './http-error';

const priceKey='video-ticket-prices';
const defaults={480:10,720:20,1080:50};
type Prices=typeof defaults;
const resolutions=[480,720,1080] as const;
function validPrices(data:any):data is Prices{
 return resolutions.every(size=>Number.isInteger(data?.[size])&&data[size]>0&&data[size]<=2147483647);
}
export async function videoPrices(db:any):Promise<Prices>{
 const row=await db.platformSetting.findUnique({where:{key:priceKey}});
 if(!row)return defaults;
 if(!validPrices(row.value))reject(503,'VIDEO_PRICE_UNAVAILABLE','영상 이용권 설정을 확인할 수 없어요.');
 return row.value;
}
export async function updateVideoPrices(db:any,adminId:string,input:any){
 if(!validPrices(input?.prices)||!validPrices(input?.previous))reject(400,'INVALID_VIDEO_PRICE','각 화질의 이용권 수를 양의 정수로 입력해 주세요.');
 const prices={480:input.prices[480],720:input.prices[720],1080:input.prices[1080]};
 return db.$transaction(async(tx:any)=>{
  await tx.$executeRaw`INSERT INTO platform_settings (\`key\`,value,updated_by,updated_at) VALUES (${priceKey},${JSON.stringify(defaults)},${adminId},CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE \`key\`=\`key\``;
  const before=await videoPrices(tx);
  if(resolutions.some(size=>before[size]!==input.previous[size]))reject(409,'VIDEO_PRICE_CHANGED','다른 관리자가 가격을 변경했어요. 새로고침 후 다시 확인해 주세요.');
  await tx.platformSetting.update({where:{key:priceKey},data:{value:prices,updated_by:adminId}});
  await appendAudit(tx,{category:'admin',action:'admin.video_prices_updated',entityId:priceKey,data:{changedBy:adminId,before,after:prices}});
  return prices;
 });
}
export function videoUnits(size:number,seconds:number,prices:Prices=defaults){
 if(!resolutions.some(value=>value===size)||![4,5,8].includes(seconds))reject(400,'INVALID_VIDEO_SETTINGS','영상 화질과 길이를 다시 선택해 주세요.');
 return prices[size as keyof Prices];
}

export async function reserveVideo(db:any,owner:string,input:any){
 if(typeof input?.clientJobId!=='string'||!/^[a-f0-9-]{36}$/i.test(input.clientJobId))
  reject(400,'VIDEO_PRICE_CONFIRMATION_REQUIRED','화면을 새로 열어 영상 이용권 수를 확인해 주세요.');
 const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
 const id='video-'+hash([owner,input.clientJobId]);
 const fingerprint=hash([input.sourceId,input.action,input.camera,input.motion,input.prompt,input.size,input.seconds,input.watermark,input.verifiedPortrait]);
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${owner} FOR UPDATE`;
  const prior=await tx.aiVideoJob.findUnique({where:{id}});
  if(prior){
   if(prior.settings_hash!==fingerprint)reject(409,'VIDEO_SETTINGS_CHANGED','영상 설정이 변경됐어요. 다시 시작해 주세요.');
   return {id,fresh:false};
  }
  const units=videoUnits(input.size,input.seconds,await videoPrices(tx));
  if(input.confirmedUnits!==units)reject(409,'VIDEO_PRICE_CONFIRMATION_REQUIRED','영상 가격이 변경됐어요. 영상 만들기를 다시 눌러 새 가격을 확인해 주세요.');
  const active=await tx.aiVideoJob.findFirst({where:{owner,settings_hash:fingerprint,status:{in:['submitting','pending']}}});
  if(active)return {id:active.id,fresh:false};
  await reservePaidUnits(tx,owner,id,units,()=>reject(409,'VIDEO_TICKETS_REQUIRED',`구매·구독 이용권 ${units}장이 필요해요. 무료 이용권은 영상에 사용할 수 없어요.`));
  await tx.aiVideoJob.create({data:{id,owner,units,settings_hash:fingerprint,status:'submitting',next_check:new Date(Date.now()+15*60000)}});
  return {id,fresh:true};
 });
}

export async function settleVideo(db:any,owner:string,id:string,url:string|null){
 await db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${owner} FOR UPDATE`;
  const changed=await tx.aiVideoJob.updateMany({where:{id,owner,status:{in:['submitting','pending']}},data:{status:url?'done':'failed',result_url:url}});
  if(!changed.count)return;
  await finishPaidUnits(tx,id,!!url);
  const prior=await tx.memberNotification.findFirst({where:{id,member_id:owner},select:{path:true}});
  const path=prior?.path||'/video-result/'+id;
  const clip=url?.match(/^\/api\/v1\/media\/([0-9a-f-]{36})\/file$/)?.[1];
  const data={type:url?'video_ready':'video_failed',text:url?'영상이 완성됐어요':'영상을 만들지 못했어요',path:clip?path+(path.includes('?')?'&':'?')+'clip='+clip:path,created_at:new Date(),read_at:null};
  if(prior)await tx.memberNotification.update({where:{id},data});
  else if(url)await tx.memberNotification.create({data:{id,member_id:owner,...data}});
 });
}
