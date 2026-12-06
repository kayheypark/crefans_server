import {PrismaClient} from '@prisma/client';
import {appendAudit} from './audit';
import {costumeLicenseCategories} from './ai-photo-costume-references';
import {reject} from './http';

const prefix='costume-license:';

export async function signedCostumeCategories(db:PrismaClient){
 const rows=await db.platformSetting.findMany({where:{key:{startsWith:prefix}},select:{key:true}});
 const categories=rows.map(row=>row.key.slice(prefix.length));
 // Service-created everyday clothing follows the general category's availability, without claiming a franchise contract.
 return categories.includes('general')?[...new Set([...categories,'asia-meme'])]:categories;
}

export async function saveCostumeLicense(db:PrismaClient,adminId:string,input:{category?:string;contracted?:boolean}){
 const {category,contracted}=input||{};
 if(typeof category!=='string'||!costumeLicenseCategories.has(category)||typeof contracted!=='boolean')
  reject(400,'INVALID_COSTUME_LICENSE','의상 카테고리와 계약 상태를 확인해 주세요.');
 const key=prefix+category;
 await db.$transaction(async tx=>{
  if(contracted)await tx.platformSetting.upsert({where:{key},create:{key,value:true,updated_by:adminId},update:{value:true,updated_by:adminId}});
  else await tx.platformSetting.deleteMany({where:{key}});
  await appendAudit(tx,{category:'admin',action:'admin.costume_license_changed',entityId:key,data:{changedBy:adminId,status:contracted?'signed':'pending'}});
 });
 return {contracted};
}
