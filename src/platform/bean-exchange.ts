// 2026-12-11 user decision: 이벤트 콩 13콩 = 네이버페이 포인트 1,000원, 1인 1회, 쿠폰번호는 운영자가 콘솔에 수기 입력.
export const BEAN_EXCHANGE={quantity:13,pointWon:1000} as const;
export const exchangeView=(r:any)=>({id:r.id,quantity:r.quantity,pointWon:r.point_won,status:r.status as 'requested'|'fulfilled'|'rejected',couponCode:r.status==='fulfilled'?r.coupon_code:null,rejectReason:r.reject_reason??null,createdAt:r.created_at,fulfilledAt:r.fulfilled_at??null,rejectedAt:r.rejected_at??null});
