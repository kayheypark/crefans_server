require('ts-node/register/transpile-only');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyBillingKey,chargeBilling,refundBillingPart,revokeBilling,billingChannel,developmentStore,identityTestChannel}=require('../src/platform/portone-dev-billing');
const {lookupPortOneIdentity}=require('../src/platform/inicis-identity');
test('development channel ownership, charge, lookup and partial refund',async t=>{
 const config={get:k=>({APP_ENV:'devbox',PORTONE_DEV_API_SECRET:'fixture'})[k]};
 const channel={type:'TEST',key:billingChannel,pgProvider:'INICIS_V2',pgMerchantId:'INIBillTst'};
 const key={status:'ISSUED',storeId:developmentStore,billingKey:'bk',issueId:'r',channels:[channel],customer:{id:'c'},methods:[{type:'BillingKeyPaymentMethodCard'}]};
 const p={status:'PAID',paidAt:'2026-01-31T00:01:02.345+09:00',storeId:developmentStore,id:'cf-dev-order',channel,currency:'KRW',amount:{total:1000,cancelled:0},method:{type:'PaymentMethodCard'}};
 const id={id:'attempt',status:'VERIFIED',channel:{type:'TEST',key:identityTestChannel,pgProvider:'INICIS_UNIFIED'},verifiedCustomer:{ci:'fixture',name:'test',birthDate:'2000-01-01'}};
 let deletes=0;
 t.mock.method(global,'fetch',async(url,opts)=>{
   assert.equal(url.origin,'https://api.portone.io');
   const body=opts.body&&JSON.parse(opts.body);
   assert.equal(body?.storeId||url.searchParams.get('storeId'),developmentStore);
   if(url.pathname.includes('identity-verifications'))return Response.json(id);
   if(url.pathname.startsWith('/billing-keys')){if(opts.method==='DELETE')deletes++;return Response.json(key);}
   if(url.pathname.endsWith('/billing-key')){assert.equal(body.channelKey,billingChannel);assert.equal(body.amount.total,1000);}
   if(url.pathname.endsWith('/cancel')){assert.equal(body.currentCancellableAmount,1000);p.status='PARTIAL_CANCELLED';p.amount.cancelled=body.amount;}
   return Response.json(p);
 });
 assert.equal((await lookupPortOneIdentity(config,'attempt')).adultVerified,true);
 id.channel.type='LIVE';await assert.rejects(lookupPortOneIdentity(config,'attempt'));
 assert.equal((await verifyBillingKey(config,'bk','c','r')).billingKey,'portone-dev:bk');
 await assert.rejects(verifyBillingKey(config,'bk','other','r'));await assert.rejects(verifyBillingKey(config,'bk','c','wrong'));
 const paid=await chargeBilling(config,'bk','c','order',{amount:1000,snapshot:{name:'test'}});
 assert.equal(paid.status,'DONE');assert.equal(paid.approvedAt,p.paidAt);
 await refundBillingPart(config,'order',1000,400,'test');assert.equal(p.amount.cancelled,400);
 await revokeBilling(config,'bk');assert.equal(deletes,1);
 channel.type='LIVE';await assert.rejects(verifyBillingKey(config,'bk','c','r'));await assert.rejects(revokeBilling(config,'bk'));assert.equal(deletes,1);
 await assert.rejects(verifyBillingKey({get:k=>k==='APP_ENV'?'prod':'fixture'},'bk','c','r'));
});
