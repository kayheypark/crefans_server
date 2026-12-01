import {createHash} from 'crypto';
import {reservePaidUnits,finishPaidUnits} from './ai-shop';
import {reject} from './http-error';

export function videoUnits(size:number,seconds:number){
 const units=new Map([[480,5],[720,10],[1080,20]]).get(size);
 if(!units||![4,5,8].includes(seconds))reject(400,'INVALID_VIDEO_SETTINGS','영상 화질과 길이를 다시 선택해 주세요.');
 return units;
}

export async function reserveVideo(db:any,owner:string,input:any){
 const units=videoUnits(input?.size,input?.seconds);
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
  if(input.confirmedUnits!==units)reject(400,'VIDEO_PRICE_CONFIRMATION_REQUIRED','화면을 새로 열어 영상 이용권 수를 확인해 주세요.');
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
  if(changed.count)await finishPaidUnits(tx,id,!!url);
 });
}
