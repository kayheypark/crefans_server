import {guestBaseCredits} from './guest-policy';
import {recordRewardLot} from './ai-reward-lots';
import {Prisma} from '@prisma/client';
import {refreshMemberBalance} from './member-balance-summary';

export async function offerClosureBonus(db:Prisma.TransactionClient,guest:string){
 const credits=await guestBaseCredits(db);
 if(credits>0)await db.$executeRaw`INSERT INTO guest_closure_offers (guest_id,reward_credits) VALUES (${guest},${credits}) ON DUPLICATE KEY UPDATE guest_id=guest_id`;
 const [offer]=await db.$queryRaw<{claimed_by:string|null;reward_credits:number}[]>`SELECT claimed_by,reward_credits FROM guest_closure_offers WHERE guest_id=${guest}`;
 return offer?.claimed_by===null?offer.reward_credits:0;
}

// The signup transaction owns the new member. A unique root survives withdrawal/rejoin.
export async function claimClosureBonus(tx:Prisma.TransactionClient,guest:string,member:string,root:string){
 const changed=await tx.$executeRaw`UPDATE IGNORE guest_closure_offers SET claimed_by=${member}, account_root=${root}, claimed_at=UTC_TIMESTAMP(3)
 WHERE guest_id=${guest} AND claimed_by IS NULL`;
 if(!changed)return 0;
 // MySQL FOUND_ROWS can count a matched row even when IGNORE skips the unique root collision.
 const [receipt]=await tx.$queryRaw<{claimed_by:string|null;reward_credits:number}[]>`SELECT claimed_by,reward_credits FROM guest_closure_offers WHERE guest_id=${guest} FOR UPDATE`;
 if(receipt?.claimed_by!==member)return 0;
 await tx.aiHeartWallet.upsert({where:{user_id:member},create:{user_id:member,hearts:0,credits:receipt.reward_credits},update:{credits:{increment:receipt.reward_credits}}});await recordRewardLot(tx,member,receipt.reward_credits,'signup');
 await refreshMemberBalance(tx,member,['rewards']);
 await tx.memberNotification.create({data:{member_id:member,type:'ai_credit',text:`비회원 체험 마감 보상으로 AI 사진 이용권 ${receipt.reward_credits}장이 지급됐어요.`,path:'/studio/content/new'}});
 return receipt.reward_credits;
}
