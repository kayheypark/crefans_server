import {digest} from '../auth/local/credentials';
import {guestRewardDay} from './guest-policy';
import {reject} from './http-error';

const limit=5;
export async function bridgeAttempts(db:any,actor:string,requestId?:string){
 const day=guestRewardDay(),id=digest('bridge:day:'+day+':'+actor),expires=new Date((day+1)*86400000);
 const status=(used:number)=>({limit,remaining:Math.max(0,limit-used),resetAt:expires.toISOString()});
 if(requestId===undefined)return status((await db.authRateBucket.findUnique({where:{id}}))?.count??0);
 if(typeof requestId!=='string'||!/^[0-9a-f-]{36}$/i.test(requestId))reject(400,'INVALID_BRIDGE_ATTEMPT','도전 요청을 확인해 주세요.');
 const receipt=digest('bridge:attempt:'+actor+':'+day+':'+requestId);
 return db.$transaction(async(tx:any)=>{
  // Acquire the daily row's write lock even on the first concurrent attempts.
  await tx.$executeRaw`INSERT INTO auth_rate_buckets (id,count,expires_at) VALUES (${id},0,${expires}) ON DUPLICATE KEY UPDATE id=VALUES(id)`;
  const {count}=await tx.authRateBucket.findUniqueOrThrow({where:{id}});
  if(await tx.authRateBucket.findUnique({where:{id:receipt}}))return status(count);
  if(count>=limit)reject(429,'BRIDGE_DAILY_LIMIT','오늘의 도전 5회를 모두 사용했어요.');
  await tx.authRateBucket.create({data:{id:receipt,count:1,expires_at:expires}});
  await tx.authRateBucket.update({where:{id},data:{count:{increment:1}}});
  return status(count+1);
 });
}
