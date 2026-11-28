import {HttpException,Logger} from '@nestjs/common';
const logger=new Logger('AiPhotoEditJobs');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const fail=()=>{throw new HttpException({code:'AI_JOB_NOT_FOUND',message:'내 사진 생성 작업을 찾을 수 없어요.'},404);};
export async function photoJobStatus(db:any,owner:string,id:unknown,now=new Date()){
 if(typeof id!=='string'||!UUID.test(id))return fail();
 const row=await db.aiPhotoEditJob.findUnique({where:{id}});
 if(!row||row.owner_id!==owner||row.expires_at<=now)return fail();
 if(row.status==='done')return {job:id,status:'done',result:row.result};
 if(row.status==='failed')return {job:id,status:'failed',error:row.error};
 // An API process restart cannot resume the provider call. Never automatically generate again.
 if(now.getTime()-row.created_at.getTime()>20*60_000)return {job:id,status:'failed',error:{code:'AI_JOB_INTERRUPTED',message:'생성 상태를 확인하지 못했어요. 이용 내역을 확인한 뒤 다시 시도해 주세요.'}};
 return {job:id,status:'pending'};
}
export async function beginPhotoJob(db:any,owner:string,id:unknown,run:()=>Promise<unknown>,now=new Date(),beforeStart:()=>Promise<unknown>=async()=>{}){
 if(typeof id!=='string'||!UUID.test(id))throw new HttpException({code:'INVALID_AI_JOB',message:'사진 생성 요청을 다시 확인해 주세요.'},400);
 const existing=await db.aiPhotoEditJob.findUnique({where:{id}});
 if(existing)return photoJobStatus(db,owner,id,now);
 await beforeStart();
 try{await db.aiPhotoEditJob.create({data:{id,owner_id:owner,status:'pending',created_at:now,expires_at:new Date(now.getTime()+86400000)}});}
 catch(error){if(error?.code==='P2002')return photoJobStatus(db,owner,id,now);throw error;}
 // Work is independent of the response socket. The normal edit path still owns authorization,
 // safety checks, quota reservation/refund and saved media access controls.
 void Promise.resolve().then(run).then(
  result=>db.aiPhotoEditJob.update({where:{id},data:{status:'done',result}}),
  error=>{const response=error?.getResponse?.();return db.aiPhotoEditJob.update({where:{id},data:{status:'failed',error:{code:typeof response?.code==='string'?response.code:'AI_JOB_FAILED',message:typeof response?.message==='string'?response.message:'사진을 만들지 못했어요. 잠시 후 다시 시도해 주세요.'}}});}
 ).catch(()=>logger.warn({event:'ai-photo-job.persist-failed',job:id})); // A lost DB connection leaves a recoverable receipt; polling never triggers another generation.
 return {job:id,status:'pending'};
}
