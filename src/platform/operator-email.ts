import type {PrismaService} from '../prisma/prisma.service';
import type {MemberMailService} from '../auth/local/member-mail.service';

const bankAndExchange:Record<string,string>={
 'bank_transfer.opened':'무통장입금 주문 접수',
 'bank_transfer.deposit_reported':'구매자 입금 신고',
 'bank_transfer.confirmed':'무통장입금 확인 완료',
 'beans.exchange_requested':'네이버페이 포인트 교환 신청',
};
const card:Record<string,string>={
 'shop.order_paid':'AI 이용권 카드결제 완료',
 'ai_subscription.paid':'AI 구독 카드결제 완료',
 'subscription.started':'멤버십 카드결제 완료',
 'subscription.renewed':'멤버십 정기결제 완료',
 'beans.charge_paid':'콩 충전 카드결제 완료',
};
export function operatorEmailTitle(type:string,environment:unknown){
 if(Object.prototype.hasOwnProperty.call(bankAndExchange,type))return bankAndExchange[type];
 if((environment==='live'||environment==='portone')&&Object.prototype.hasOwnProperty.call(card,type))return card[type];
}

export async function flushOperatorEmail(db:PrismaService,mail:MemberMailService,now=new Date()){
 const row=await db.platformOperationalEvent.findFirst({where:{email_due_at:{lte:now}},orderBy:{email_due_at:'asc'}});
 if(!row)return;
 const lease=new Date(+now+120000),event=db.platformOperationalEvent;
 const claim=await event.updateMany({where:{id:row.id,email_due_at:row.email_due_at},data:{email_due_at:lease,email_attempts:{increment:1}}});
 if(!claim.count)return;
 const title=bankAndExchange[row.type]||card[row.type],data=row.data as Record<string,unknown>;
 const body=[title,row.created_at.toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' (한국시간)',
  typeof data.amount==='number'?'금액: '+data.amount.toLocaleString('ko-KR')+'원':'',
  '운영콘솔: https://admin.crefans.com/console/logs?event='+row.id].filter(Boolean).join('\n');
 const where={id:row.id,email_due_at:lease};
 try{await mail.sendOperatorEvent(title,body,row.id);}
 catch{await event.updateMany({where,data:{email_due_at:new Date(Date.now()+Math.min(3600000,30000*2**Math.min(row.email_attempts,7)))}});return;}
 await event.updateMany({where,data:{email_due_at:null,email_sent_at:new Date()}});
}
