import type {Prisma} from '@prisma/client';
import {appendAudit,auditChange} from './audit';
import {reject} from './http';

const feedKey='nsfw-general-feed-visible';
export const tipVisibilityKey='bean-tip-visible';
export async function generalFeedVisibility(db:any,key=feedKey){
 const setting=await db.platformSetting.findUnique({where:{key},select:{value:true}});
 return {visible:setting?.value===true};
}
export async function generalFeedFilter(db:any):Promise<Prisma.PostingWhereInput>{
 if((await generalFeedVisibility(db)).visible)return {};
 return {is_sensitive:false,medias:{none:{is_deleted:false,media:{is_deleted:false,metadata:{path:'$.sensitivePhoto',equals:true}}}}};
}
export async function updateGeneralFeedVisibility(db:any,admin:any,visible:unknown,key=feedKey){
 if(typeof visible!=='boolean')reject(400,'INVALID_INPUT','노출 여부를 확인해 주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT 1 FROM platform_settings WHERE \`key\`=${key} FOR UPDATE`;
  const before=await generalFeedVisibility(tx,key);
  await tx.platformSetting.upsert({where:{key},create:{key,value:visible,updated_by:admin.id},update:{value:visible,updated_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:key===tipVisibilityKey?'admin.tip_visibility_changed':'admin.nsfw_feed_visibility_changed',entityId:key,data:{adminId:admin.id,...auditChange(before,{visible})}});
  return {visible};
 });
}
