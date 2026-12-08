// Development members only. Provider tokens and short-lived source grants stay in this API process.
import {createHash,createHmac,randomBytes} from 'node:crypto';
import type {PrismaClient} from '@prisma/client';
import {reject} from './http-error';

// 2026-12-08 user decision: video editing is controlled by ai_video_grants (DB) on every server, not by which server runs.
// The Seedance project is deployment configuration: crefans-seedance-prod in production, crefans-seedance-dev on the development server.
export const seedanceProject=()=>{const p=process.env.SEEDANCE_PROJECT;return p==='crefans-seedance-prod'||p==='crefans-seedance-dev'?p:null;};
const origin=process.env.APP_ENV==='devbox'?'https://www-dev.crefans.com':'https://crefans.com';
const host='ark.ap-southeast-1.byteplusapi.com';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const mac=(key:string|Buffer,s:string)=>createHmac('sha256',key).update(s).digest();
export function portraitAllowed(user:{sub:string}){
 return Boolean(user?.sub && !!seedanceProject() &&
  process.env.BYTEPLUS_ACCESS_KEY_ID && process.env.BYTEPLUS_SECRET_ACCESS_KEY);
}
function configuration(sub:string){
 if(!sub)reject(404,'NOT_FOUND','로그인이 필요해요.');
 const ak=process.env.BYTEPLUS_ACCESS_KEY_ID,sk=process.env.BYTEPLUS_SECRET_ACCESS_KEY;
 if(!ak||!sk||!seedanceProject())reject(503,'PORTRAIT_SETUP','개발 서버의 얼굴 인증 키를 설정해 주세요.');
 return {ak,sk};
}
async function call(sub:string,action:string,params:object){
 const {ak,sk}=configuration(sub);
 const body=JSON.stringify({...params,ProjectName:seedanceProject()});
 const date=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8);
 const query='Action='+action+'&Version=2024-01-01';
 const names='content-type;host;x-content-sha256;x-date',digest=hash(body);
 const headers='content-type:application/json\nhost:'+host+'\nx-content-sha256:'+digest+'\nx-date:'+date+'\n';
 const canonical=['POST','/',query,headers,names,digest].join('\n');
 const scope=day+'/ap-southeast-1/ark/request';
 const key=mac(mac(mac(mac(sk,day),'ap-southeast-1'),'ark'),'request');
 const signature=mac(key,['HMAC-SHA256',date,scope,hash(canonical)].join('\n')).toString('hex');
 const request=()=>fetch('https://'+host+'/?'+query,{method:'POST',body,signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-Date':date,'X-Content-Sha256':digest,Authorization:'HMAC-SHA256 Credential='+ak+'/'+scope+', SignedHeaders='+names+', Signature='+signature}});
 if(action==='GetAsset'){
  for(let attempt=0;attempt<3;attempt++){
   if(attempt)await new Promise(resolve=>setTimeout(resolve,400*attempt));
   let res:Response;
   try{res=await request();}catch{continue;}
   if(res.status===429||res.status>=500)continue;
   const json=await res.json().catch(()=>null);
   const error=json?.ResponseMetadata?.Error;
   if(error?.Code==='FaceMismatch')return {Status:'Failed',Error:{Code:'FaceMismatch'}};
   if(res.ok&&!error&&json?.Result)return json.Result;
   if(res.status===404&&attempt<2)continue;
   console.warn('portrait status lookup failed',{status:res.status,code:String(error?.Code||'unknown').replace(/[^a-zA-Z0-9_.-]/g,'').slice(0,80)});
   break;
  }
  reject(503,'PORTRAIT_LOOKUP','사진 확인 결과를 불러오지 못했어요. 잠시 후 같은 사진으로 다시 시도해 주세요.');
 }
 const res=await request();
 const json=await res.json();
 if(!res.ok||!json.Result||json.ResponseMetadata?.Error)reject(422,'PORTRAIT_PROVIDER','BytePlus에서 '+action+' 요청을 완료하지 못했어요.');
 return json.Result;
}
type Session={token:string;expires:number;group?:string;asset?:string;source?:string;grant?:string;grantUntil?:number;active?:boolean;busy?:boolean};
const sessions=new Map<string,Session>();
function session(sub:string){
 configuration(sub);
 const s=sessions.get(sub);
 if(!s||s.expires<=Date.now()){sessions.delete(sub);reject(410,'PORTRAIT_EXPIRED','얼굴 인증을 다시 시작해 주세요.');}
 return s;
}
type ReceiptStore=Pick<PrismaClient,'devPortraitReceipt'>;
export function latestVerifiedPortrait(sub:string,db:ReceiptStore){
 configuration(sub);
 return db.devPortraitReceipt.findFirst({where:{member_id:sub,verified_at:{not:null},group_id:{not:null}},orderBy:{verified_at:'desc'},select:{group_id:true}});
}
export async function beginPortrait(sub:string,db:ReceiptStore){
 const r=await call(sub,'CreateVisualValidateSession',{CallbackURL:origin+'/dev-portrait-complete.html'});
 if(typeof r.H5Link!=='string'||typeof r.BytedToken!=='string')reject(502,'PORTRAIT_LINK','인증 주소를 확인할 수 없어요.');
 const url=new URL(r.H5Link);
 if(url.protocol!=='https:'||!r.BytedToken)reject(502,'PORTRAIT_LINK','인증 주소를 확인할 수 없어요.');
 for(const [owner,existing] of sessions){if(existing.expires<=Date.now())sessions.delete(owner);}
 const expires=Date.now()+30*60000;
 await db.devPortraitReceipt.deleteMany({where:{verified_at:null,expires_at:{lte:new Date()}}});
 await db.devPortraitReceipt.create({data:{member_id:sub,token_hash:hash(r.BytedToken),expires_at:new Date(expires)}});
 sessions.set(sub,{token:r.BytedToken,expires});
 url.searchParams.set('lng','en');
 return {url:url.href};
}
export async function confirmPortrait(sub:string,token:string,db:ReceiptStore){
 configuration(sub);
 if(typeof token!=='string'||!token||token.length>2048)reject(400,'PORTRAIT_TOKEN','인증 정보를 확인해 주세요.');
 const token_hash=hash(token);
 const receipt=await db.devPortraitReceipt.findUnique({where:{token_hash}});
 if(!receipt||receipt.member_id!==sub)reject(404,'NOT_FOUND','인증 정보를 찾을 수 없어요.');
 if(receipt.verified_at)return receipt.group_id;
 if(receipt.expires_at.getTime()<=Date.now())reject(410,'PORTRAIT_EXPIRED','얼굴 인증을 다시 시작해 주세요.');
 const result=await call(sub,'GetVisualValidateResult',{BytedToken:token});
 if(typeof result.GroupId!=='string'||!result.GroupId||result.GroupId.length>191)reject(422,'PORTRAIT_PENDING','얼굴 인증을 마쳐 주세요.');
 await db.devPortraitReceipt.updateMany({where:{token_hash,member_id:sub,verified_at:null},data:{group_id:result.GroupId,verified_at:new Date()}});
 return result.GroupId;
}
export async function preparePortrait(sub:string,source:string,db:ReceiptStore){
 configuration(sub);
 const current=sessions.get(sub);
 if(!current||current.expires<=Date.now()){
  const receipt=await latestVerifiedPortrait(sub,db);
  if(!receipt)reject(410,'PORTRAIT_EXPIRED','얼굴 인증을 다시 시작해 주세요.');
  if(sessions.get(sub)===current)sessions.set(sub,{group:receipt.group_id,token:'',expires:Date.now()+30*60000});
 }
 const s=session(sub);
 if(s.busy)reject(409,'PORTRAIT_BUSY','잠시 후 다시 확인해 주세요.');
 s.busy=true;
 try{
  if(!s.group)s.group=await confirmPortrait(sub,s.token,db);
  if(s.source!==source||!s.asset){
   s.active=false;s.asset=undefined;s.source=source;s.grant=randomBytes(32).toString('hex');s.grantUntil=Date.now()+10*60000;
   const r=await call(sub,'CreateAsset',{GroupId:s.group,AssetType:'Image',URL:origin+'/api/v1/dev-portrait/source/'+s.grant});
   if(!r.Id)reject(502,'PORTRAIT_ASSET','사진 등록에 실패했어요.');
   s.asset=r.Id;
  }
  if(!s.active){
   const r=await call(sub,'GetAsset',{Id:s.asset});
   if(r.Status==='Failed'){
    s.grant=undefined;s.asset=undefined;
    if(r.Error?.Code==='FaceMismatch')reject(422,'PORTRAIT_MISMATCH','이 사진의 얼굴이 인증한 얼굴과 일치하는지 확인할 수 없어요. 본인 얼굴이 혼자 선명하게 나온 사진을 선택해 주세요.');
    reject(422,'PORTRAIT_ASSET','이 사진을 영상용으로 준비하지 못했어요. 얼굴이 선명하게 나온 다른 사진을 선택해 주세요.');
   }
   s.active=r.Status==='Active';
   if(s.active)s.grant=undefined;
  }
  return {ready:s.active};
 }finally{s.busy=false;}
}
export function portraitSource(grant:string){
 if(grant && !!seedanceProject()){
  const now=Date.now();
  for(const [sub,s] of sessions){
   if(s.grant===grant && s.source && s.expires>now && s.grantUntil>now)return {sub,id:s.source};
  }
 }
 reject(404,'NOT_FOUND','사진을 찾을 수 없어요.');
}
export function verifiedPortraitUri(sub:string,id:string){
 const s=session(sub);
 if(!s.active||!s.asset||s.source!==id)reject(422,'PORTRAIT_REQUIRED','이 사진의 얼굴 인증을 완료해 주세요.');
 return 'asset://'+s.asset;
}
