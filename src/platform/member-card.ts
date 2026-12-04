import {Prisma} from '@prisma/client';

type Activity={id:string;lastLogin:Date|null;loginCount:number;shareAttempts:number;signup:number;game:number;operator:number;spent:number};

// Historical photo rewards share one wallet. Only attribute amounts if the receipts and usage prove the split.
export function cardRewards(wallet:number,activity:Activity){
 const signup=Number(activity.signup),game=Number(activity.game),operator=Number(activity.operator);
 const spent=Number(activity.spent);
 const other=wallet+spent-signup-game-operator;
 if(wallet===0)return {signup:0,game:0,operator:0,other:0};
 if(other<0 || (spent>0 && [signup,game,operator,other].filter(n=>n>0).length>1))return null;
 return {signup:Math.min(wallet,signup),game:Math.min(wallet,game),operator:Math.min(wallet,operator),other:Math.min(wallet,other)};
}

export async function memberCardActivity(tx:Prisma.TransactionClient,ids:string[]){
 if(!ids.length)return new Map<string,Activity>();
 const rows=await tx.$queryRaw<Activity[]>(Prisma.sql`
 SELECT m.id,
 (SELECT MAX(occurred_at) FROM platform_audit_logs WHERE actor_id=m.id AND action='auth.login' AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.outcome'))='success') AS lastLogin,
 (SELECT COUNT(*) FROM platform_audit_logs WHERE actor_id=m.id AND action='auth.login' AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.outcome'))='success') AS loginCount,
 COALESCE((SELECT SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.count')) AS UNSIGNED)) FROM platform_audit_logs WHERE entity_id=m.id AND action='ai-photo.timing_share_bonus' AND occurred_at>=UTC_DATE()),0) AS shareAttempts,
 COALESCE((SELECT SUM(reward_credits) FROM guest_closure_offers WHERE claimed_by=m.id),0) AS signup,
 COALESCE((SELECT SUM(converted) FROM ai_heart_games WHERE user_id=m.id AND status='settled'),0)
 +COALESCE((SELECT SUM(CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.count')) AS DECIMAL(12,1))) FROM platform_audit_logs WHERE entity_id=m.id AND action='ai-photo.timing_reward'),0) AS game,
 COALESCE((SELECT SUM(quantity-revoked_quantity) FROM ai_photo_credit_grants WHERE member_id=m.id),0) AS operator,
 COALESCE((SELECT SUM(units) FROM ai_heart_uses WHERE user_id=m.id AND status IN ('reserved','consumed')),0) AS spent
 FROM members m WHERE m.id IN (${Prisma.join(ids)})`);
 return new Map(rows.map(r=>[r.id,r]));
}
