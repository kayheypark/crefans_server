// Read-only proof of an existing merchant payment. Never print the provider response.
const {parseArgs} = require('node:util');

function verifyPayment(payment, expected) {
  return payment.status === 'PAID' &&
    payment.id === expected.id && payment.storeId === expected.store &&
    payment.channel?.key === expected.channel && payment.channel?.pgMerchantId === expected.mid &&
    payment.channel?.pgProvider === 'INICIS_V2' && payment.method?.type === 'PaymentMethodCard' &&
    payment.currency === 'KRW' && payment.amount?.total === expected.amount &&
    payment.amount?.cancelled === 0 && Number.isFinite(Date.parse(payment.paidAt));
}

async function main() {
  const {values} = parseArgs({options: {id: {type:'string'}, amount: {type:'string'}}});
  const expected = {id:values.id, amount:Number(values.amount), store:process.env.PORTONE_STORE_ID,
    channel:process.env.PORTONE_CHANNEL_KEY, mid:process.env.INICIS_MID};
  const secret = process.env.PORTONE_API_SECRET;
  if (!expected.id || !Number.isSafeInteger(expected.amount) || expected.amount <= 0 ||
      !expected.store || !expected.channel || !expected.mid || !secret) throw Error('Missing payment ID, amount or merchant configuration');
  const url = new URL('https://api.portone.io/payments/' + encodeURIComponent(expected.id));
  url.searchParams.set('storeId', expected.store);
  const response = await fetch(url, {headers:{Authorization:'PortOne ' + secret}, redirect:'error', signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error('Payment lookup HTTP ' + response.status);
  if (!verifyPayment(await response.json(), expected)) throw Error('Merchant payment does not match expected order');
  console.log('Verified PAID');
}
if (require.main === module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = {verifyPayment};
