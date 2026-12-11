import {reject} from './http';
import {appendAudit,auditChange} from './audit';

// 2026-12-11 user decision: an operator switch in the console shows or hides the bean features (콩 메뉴·충전·상점 교환 배너).
// It is on unless an operator turned it off (production has run with beans on). It only works while BEAN_LEDGER_ENABLED=true.
// Off: bootstrap beanSupport becomes false (the screens hide bean UI) and new charges are refused; existing balances, payment
// confirmation, refunds, settlement and payouts keep working, so money already in flight is never stranded.
export const beanVisibilityKey='bean-feature-visible';
export async function beanVisibility(db:any){
 const setting=await db.platformSetting.findUnique({where:{key:beanVisibilityKey},select:{value:true}});
 return {visible:setting?.value!==false};
}
export async function setBeanVisibility(db:any,admin:any,visible:unknown){
 if(typeof visible!=='boolean')reject(400,'INVALID_INPUT','노출 여부를 확인해 주세요.');
 return db.$transaction(async(tx:any)=>{
  await tx.$queryRaw`SELECT 1 FROM platform_settings WHERE \`key\`=${beanVisibilityKey} FOR UPDATE`;
  const before=await beanVisibility(tx);
  await tx.platformSetting.upsert({where:{key:beanVisibilityKey},create:{key:beanVisibilityKey,value:visible,updated_by:admin.id},update:{value:visible,updated_by:admin.id}});
  await appendAudit(tx,{category:'admin',action:'admin.bean_visibility_changed',entityId:beanVisibilityKey,data:{adminId:admin.id,...auditChange(before,{visible})}});
  return {visible};
 });
}
