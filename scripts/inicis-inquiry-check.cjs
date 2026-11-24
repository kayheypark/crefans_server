// Read-only check against KG Inicis INIAPI v2. Provide credentials via the local secret environment.
const {createHash}=require('node:crypto');
const {isIPv4}=require('node:net');

const {INICIS_ENV='test',INICIS_MID:mid,INICIS_INIAPI_KEY:key,INICIS_SERVER_IP:clientIp}=process.env;
const tid=process.argv[2];
const hosts={test:'https://stginiapi.inicis.com',live:'https://iniapi.inicis.com'};

async function main(){
 if(!Object.hasOwn(hosts,INICIS_ENV)||!mid||!/^[A-Za-z0-9]{10}$/.test(mid)||!key||!isIPv4(clientIp)||!tid||!/^[A-Za-z0-9]{1,40}$/.test(tid)){
  throw new Error('Set INICIS_ENV, INICIS_MID, INICIS_INIAPI_KEY and INICIS_SERVER_IP, then pass a TID for that merchant.');
 }
 const timestamp=new Date(Date.now()+9*3600000).toISOString().slice(0,19).replace(/\D/g,'');
 const type='inquiry',data={tid};
 const hashData=createHash('sha512').update(key+mid+type+timestamp+JSON.stringify(data),'utf8').digest('hex');
 const response=await fetch(hosts[INICIS_ENV]+'/v2/pg/inquiry',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
  headers:{'Content-Type':'application/json'},body:JSON.stringify({mid,type,timestamp,clientIp,hashData,data}),
 });
 if(!response.ok)throw new Error('Inquiry HTTP '+response.status);
 const result=await response.json();
 const resultCode=String(result?.resultCode??'');
 if(resultCode!=='SUCCESS')throw new Error('Inquiry rejected: '+(/^[A-Z0-9_]{1,32}$/.test(resultCode)?resultCode:'UNRECOGNIZED_RESPONSE'));
 const states=['APPROVAL','CANCEL','PART_CANCEL','DEPOSIT_COMPLETED','NON_DEPOSIT','DEPOSIT_CANCELED','WAITING_FOR_REFUND','REFUND_COMPLETED'];
 if(result.mid!==mid||result.tid!==tid||!states.includes(result.transactionStatus)){
  throw new Error('Inquiry did not return the requested merchant, transaction and a known status.');
 }
 console.log('INIAPI '+INICIS_ENV+' inquiry verified: '+result.transactionStatus);
}

main().catch(error=>{console.error(error.message);process.exitCode=1;});
