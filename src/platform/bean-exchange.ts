// 2026-12-11 user decision: 프로모션콩 13개 = 네이버페이 포인트 1,000원, 1인 1회, 쿠폰번호는 운영자가 콘솔에 수기 입력.
export const BEAN_EXCHANGE={quantity:13,pointWon:1000} as const;
// KST public holidays from the Korean almanac, via https://holidays.hyunbin.page/basic.json.
// Extend the calendar before accepting exchanges whose delivery falls in a new year.
const holidays=new Set([
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-01', '2026-03-02', '2026-05-01', '2026-05-05', '2026-05-24', '2026-05-25', '2026-06-03', '2026-06-06', '2026-07-17', '2026-08-15', '2026-08-17', '2026-09-24', '2026-09-25', '2026-09-26', '2026-10-03', '2026-10-05', '2026-10-09', '2026-12-25',
  '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-01', '2027-05-03', '2027-05-05', '2027-05-13', '2027-06-06', '2027-07-17', '2027-07-19', '2027-08-15', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-03', '2027-10-04', '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27',
]);
export function exchangeAvailableAt(requestedAt:Date):Date|null {
 const local=new Date(requestedAt.getTime()+9*3600000);
 do {
  local.setUTCDate(local.getUTCDate()+1);
  if(local.getUTCFullYear()>2027||local.getUTCFullYear()<2026)return null;
 } while(local.getUTCDay()===0||local.getUTCDay()===6||holidays.has(local.toISOString().slice(0,10)));
 return new Date(local.getTime()-9*3600000);
}
export const exchangeView=(r:any)=>({id:r.id,quantity:r.quantity,pointWon:r.point_won,status:r.status as 'requested'|'fulfilled'|'rejected',couponCode:r.status==='fulfilled'?r.coupon_code:null,rejectReason:r.reject_reason??null,availableAt:exchangeAvailableAt(r.created_at),createdAt:r.created_at,fulfilledAt:r.fulfilled_at??null,rejectedAt:r.rejected_at??null});
