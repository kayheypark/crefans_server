import type {Prisma} from '@prisma/client';

export async function claimSignupEdit(tx:Prisma.TransactionClient, guest:string, member:string, input:any){
 const validId=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
 if(input?.owner!=='guest.'+guest||!validId(input.sourceId))return;
 async function claim(id:string){
  const media={id,type:'IMAGE' as const,processing_status:'COMPLETED' as const,is_deleted:false};
  const changed=await tx.media.updateMany({where:{...media,user_sub:guest},data:{user_sub:member,origin_guest_trial:guest}});
  return changed.count===1||!!await tx.media.findFirst({where:{...media,user_sub:member,origin_guest_trial:guest},select:{id:true}});
 }
 if(!await claim(input.sourceId))return;
 const backgroundId=validId(input.backgroundId)&&await claim(input.backgroundId)?input.backgroundId:undefined;
 return {memberId:member,sourceId:input.sourceId,backgroundId};
}
