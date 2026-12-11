const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const url=new URL(process.env.DATABASE_URL);
assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'3307');assert.equal(url.pathname,'/crefans_platform_dev');
url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.href;process.env.CREFANS_E2E='true';
const {enqueueOperation}=require('../dist/src/platform/operations-events');
const {flushOperatorEmail,operatorEmailTitle}=require('../dist/src/platform/operator-email');
const {MemberMailService}=require('../dist/src/auth/local/member-mail.service');
test('operator mail targets the owner and only eligible transaction types',async()=>{
 const mail=new MemberMailService();mail.send=async(...args)=>args;
 const [recipient,message]=await mail.sendOperatorEvent('입금 확인','금액','id');
 assert.equal(recipient,'khpark@crefans.com');assert.match(message.subject,/입금 확인/);
 for(const type of ['bank_transfer.opened','bank_transfer.deposit_reported','bank_transfer.confirmed','beans.exchange_requested'])assert.ok(operatorEmailTitle(type));
 for(const type of ['shop.order_paid','ai_subscription.paid','subscription.started','subscription.renewed','beans.charge_paid']){
  assert.ok(operatorEmailTitle(type,'live'));assert.equal(operatorEmailTitle(type,'test'),undefined);assert.equal(operatorEmailTitle(type,'bank'),undefined);
 }
 assert.ok(operatorEmailTitle('shop.order_paid','portone'));
 assert.equal(operatorEmailTitle('payment.reconciliation_required','live'),undefined);
});
test('exchange request survives SMTP failure, retries once across workers independently of Telegram',async()=>{
 const db=require('../dist/src/prisma/create-client').createPrismaClient();
 const key=randomUUID(),past=new Date('2001-01-01'),queue=db.platformOperationalEvent;
 try{
  const submit=()=>db.$transaction(tx=>enqueueOperation(tx,'beans.exchange_requested',{targetId:key,amount:1000},key));
  const row=await submit();assert.equal((await submit()).id,row.id);
  assert.ok(row.email_due_at);assert.equal(row.delivered_at,null);
  await queue.update({where:{id:row.id},data:{email_due_at:past,delivered_at:past}});
  await flushOperatorEmail(db,{sendOperatorEvent:async()=>{throw Error('synthetic');}},past);
  const retry=await queue.findUniqueOrThrow({where:{id:row.id}});
  assert.ok(retry.email_due_at>past);assert.equal(retry.email_sent_at,null);
  await queue.update({where:{id:row.id},data:{email_due_at:past}});
  const sent=[],mail={sendOperatorEvent:async(...args)=>sent.push(args)};
  await Promise.all([flushOperatorEmail(db,mail,past),flushOperatorEmail(db,mail,past)]);
  assert.equal(sent.length,1);assert.match(sent[0][1],/1,000원/);assert.equal(sent[0][2],row.id);
  const done=await queue.findUniqueOrThrow({where:{id:row.id}});
  assert.ok(done.email_sent_at);assert.equal(done.email_due_at,null);assert.equal(+done.delivered_at,+past);
 }finally{const row=await queue.findUnique({where:{dedupe_key:key}});if(row){await db.platformAuditLog.deleteMany({where:{source_id:row.id}});await queue.delete({where:{id:row.id}});}await db.$disconnect();}
});
