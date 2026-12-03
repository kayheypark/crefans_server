import {Prisma} from '@prisma/client';
import {SAMPLE_PHOTO_NAME,SAMPLE_MALE_PHOTO_NAME} from './admin-ai-trials';
import {reject} from './http';

const albumSource=Prisma.sql`
 SELECT m.id,m.created_at AS at,m.user_sub AS ownerId,u.nickname,
   COALESCE(m.origin_guest_trial,CASE WHEN m.user_sub LIKE 'guest:%' THEN m.user_sub END) AS trialId
 FROM medias m LEFT JOIN members u ON u.id=m.user_sub
 WHERE m.type='IMAGE' AND m.is_deleted=0 AND m.processing_status='COMPLETED'
   AND (u.id IS NOT NULL OR m.user_sub LIKE 'guest:%')
   AND m.original_name NOT IN (${SAMPLE_PHOTO_NAME},${SAMPLE_MALE_PHOTO_NAME})
   AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(m.metadata,'$.aiGenerated')),'false') <> 'true'
   AND COALESCE(JSON_CONTAINS_PATH(m.metadata,'one','$.watermark','$.libraryPostCopy','$.aiStandardFace.historyCopy'),0)=0`;

type Upload={id:string;at:Date;ownerId:string;nickname:string|null;trialId:string|null};
export async function uploadAlbum(db:Prisma.TransactionClient,query:{tab?:string;page?:string}){
 const tab=query.tab??'all',page=Number(query.page??1),size=30;
 if(!['all','member','guest'].includes(tab)||!Number.isSafeInteger(page)||page<1||page>1000000)reject(400,'INVALID_QUERY','조회 조건을 확인해 주세요.');
 const filter=tab==='member'?Prisma.sql`trialId IS NULL`:tab==='guest'?Prisma.sql`trialId IS NOT NULL`:Prisma.sql`TRUE`;
 const counts=await db.$queryRaw<{allCount:bigint;memberCount:bigint}[]>`SELECT COUNT(*) allCount,COUNT(*)-COUNT(trialId) memberCount FROM (${albumSource}) uploads`;
 const items=await db.$queryRaw<Upload[]>`SELECT id,at,ownerId,nickname,trialId FROM (${albumSource}) uploads WHERE ${filter}
 ORDER BY MAX(at) OVER (PARTITION BY COALESCE(trialId,ownerId)) DESC,COALESCE(trialId,ownerId),at DESC,id DESC
 LIMIT ${size} OFFSET ${(page-1)*size}`;
 const all=Number(counts[0].allCount),member=Number(counts[0].memberCount);
 return {items,counts:{all,member,guest:all-member},pageSize:size};
}
