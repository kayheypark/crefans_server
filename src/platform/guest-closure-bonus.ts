import {Prisma} from '@prisma/client';
import {refreshMemberBalance} from './member-balance-summary';

export async function offerClosureBonus(db:Prisma.TransactionClient,guest:string){
 await db.$executeRaw`INSERT INTO guest_closure_offers (guest_id) VALUES (${guest}) ON DUPLICATE KEY UPDATE guest_id=guest_id`;
 const [offer]=await db.$queryRaw<{claimed_by:string|null}[]>`SELECT claimed_by FROM guest_closure_offers WHERE guest_id=${guest}`;
 return offer?.claimed_by===null;
}

// The signup transaction owns the new member. A unique root survives withdrawal/rejoin.
export async function claimClosureBonus(tx:Prisma.TransactionClient,guest:string,member:string,root:string){
 const changed=await tx.$executeRaw`UPDATE IGNORE guest_closure_offers SET claimed_by=${member}, account_root=${root}, claimed_at=UTC_TIMESTAMP(3)
 WHERE guest_id=${guest} AND claimed_by IS NULL`;
 if(!changed)return 0;
 // MySQL FOUND_ROWS can count a matched row even when IGNORE skips the unique root collision.
 const [receipt]=await tx.$queryRaw<{claimed_by:string|null}[]>`SELECT claimed_by FROM guest_closure_offers WHERE guest_id=${guest} FOR UPDATE`;
 if(receipt?.claimed_by!==member)return 0;
 await tx.aiHeartWallet.upsert({where:{user_id:member},create:{user_id:member,hearts:0,credits:3},update:{credits:{increment:3}}});
 await refreshMemberBalance(tx,member,['rewards']);
 await tx.memberNotification.create({data:{member_id:member,type:'ai_credit',text:'비회원 체험 마감 보상으로 AI 사진 이용권 3장이 지급됐어요.',path:'/studio/content/new'}});
 return 3;
}
