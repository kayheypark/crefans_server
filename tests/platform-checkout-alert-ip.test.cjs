const {test}=require('node:test');
const assert=require('node:assert/strict');
const {checkoutAlertIp,operationsAlertText}=require('../dist/src/platform/operations.service');
const {LegalDocumentsService}=require('../dist/src/platform/legal-documents');

for(const [type,data,action,entityId,ip] of [
 ['shop.order_paid',{orderId:'order'},'shop.order_created','order','203.0.113.5'],
 ['ai_subscription.paid',{subscriptionId:'sub',orderId:'paid-order'},'ai_subscription.started','sub','2001:db8::5'],
]){
 test(type+' uses only the checkout audit IP',async()=>{
  const db={platformAuditLog:{findFirst:async({where})=>{
   assert.deepEqual(where,{category:'finance',action,entity_id:entityId});
   return {ip,peer_ip:'172.30.90.2'};
  }}};
  const buyer=await checkoutAlertIp(db,type,data);
  const message=operationsAlertText({id:'test',type,data,created_at:new Date(),ip:'198.51.100.3',peer_ip:'172.30.90.2'},'test',undefined,'',buyer);
  assert(message.includes('구매자 접속 IP: '+ip));assert.doesNotMatch(message,/198\.51\.100\.3|172\.30\.90\.2/);
 });
}
test('missing or proxy-only audit, automatic renewals and old subscriptions never use a callback IP',async()=>{
 for(const row of [null,{ip:'unknown'},{ip:'172.30.90.2',peer_ip:'172.30.90.2'}]){
  assert.equal(await checkoutAlertIp({platformAuditLog:{findFirst:async()=>row}},'shop.order_paid',{orderId:'order'}),null);
 }
 for(const data of [{kind:'renewal'},{orderId:'old'}]){
  assert.equal(await checkoutAlertIp({},'ai_subscription.paid',data),null);
  const message=operationsAlertText({id:'test',type:'ai_subscription.paid',data,created_at:new Date(),ip:'198.51.100.3',peer_ip:null},'test');
  assert(message.includes(data.kind?'자동 갱신 (사용자 접속 없음)':'확인 불가'));assert(!message.includes('198.51.100.3'));
 }
});
test('current and previous privacy revisions describe their respective behavior',()=>{
 const service=new LegalDocumentsService();
 const previous=service.catalog(new Date('2026-12-03T14:59:59Z')).documents.privacy;
 const current=service.catalog(new Date('2026-12-03T15:00:00Z')).documents.privacy;
 assert.notEqual(previous.version,current.version);
 assert(!previous.notice.includes('주문 또는 최초 구독'));assert(current.notice.includes('주문 또는 최초 구독'));
 for(const num of ['8.','9.'])assert(current.sections.find(s=>s.title.startsWith(num)).body.includes('AI 이용권 구매 확인'));
});
