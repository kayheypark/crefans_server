import {Prisma} from '@prisma/client';
import {PrismaService} from '../prisma/prisma.service';
import {activeMember} from './founding-badge';
import {reject} from './http';

type Reader=Pick<Prisma.TransactionClient,'$queryRaw'>;

// Resolve from settled purchases so historical buyers and completed refunds need no backfill.
export async function paidBadges(db:Reader,ids:string[]){
 const result=new Map<string,boolean>();
 if(!ids.length)return result;
 const members=Prisma.join([...new Set(ids)]);
 // The devbox PortOne channel uses test payments under the same order environment label.
 const shopEnvironments=process.env.APP_ENV==='devbox'?['live','bank']:['live','bank','portone'];
 const rows=await db.$queryRaw<{id:string;visible:number}[]> `
  SELECT DISTINCT m.id, COALESCE(p.visible,1) AS visible FROM members m
  LEFT JOIN member_badge_preferences p ON p.member_id=m.id AND p.badge_key='paid-member'
  WHERE m.id IN (${members}) AND m.enabled=1 AND m.withdrawn_at IS NULL AND (
   EXISTS (SELECT 1 FROM ai_shop_orders o WHERE o.creator_id=m.id AND o.environment IN (${Prisma.join(shopEnvironments)})
    AND o.amount>0 AND o.paid_at IS NOT NULL AND (o.status IN ('paid','refunding')
     OR (o.status='refunded' AND o.refund_amount<o.amount)))
   OR EXISTS (SELECT 1 FROM bean_charges b WHERE b.member_id=m.id AND b.environment IN ('bank','live')
    AND b.status='paid' AND b.paid_at IS NOT NULL AND b.amount>b.refunded_amount)
  )`;
 for(const row of rows)result.set(row.id,Number(row.visible)===1);
 return result;
}
export async function paidBadgeStatus(db:PrismaService,id:string){
 await activeMember(db,id);
 const badges=await paidBadges(db,[id]);
 return {status:badges.has(id)?'claimed':'ineligible',visible:badges.get(id)??false,claimedAt:null};
}
export async function setPaidBadgeVisibility(db:PrismaService,id:string,input:any){
 if(typeof input?.visible!=='boolean'||Object.keys(input).length!==1)reject(400,'INVALID_INPUT','표시 여부를 확인해주세요.');
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM members WHERE id=${id} FOR UPDATE`;
  await activeMember(tx,id);
  if(!(await paidBadges(tx,[id])).has(id))reject(409,'BADGE_NOT_CLAIMED','보유한 배지만 설정할 수 있어요.');
  await tx.$executeRaw`INSERT INTO member_badge_preferences(member_id,badge_key,visible) VALUES(${id},'paid-member',${input.visible}) ON DUPLICATE KEY UPDATE visible=VALUES(visible)`;
  return {status:'claimed',visible:input.visible,claimedAt:null};
 });
}
