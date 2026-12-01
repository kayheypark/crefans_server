// Development members only. Provider tokens and short-lived source grants stay in this API process.
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {reject} from './http-error';

const origin='https://www-dev.crefans.com';
const host='ark.ap-southeast-1.byteplusapi.com';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const mac=(key:string|Buffer,s:string)=>createHmac('sha256',key).update(s).digest();
export function portraitAllowed(user:{sub:string}){
 return Boolean(user?.sub && process.env.DEV_SEEDANCE_PROJECT==='crefans-seedance-dev' &&
  process.env.BYTEPLUS_ACCESS_KEY_ID && process.env.BYTEPLUS_SECRET_ACCESS_KEY);
}
function configuration(sub:string){
 if(!sub)reject(404,'NOT_FOUND','로그인이 필요해요.');
 const ak=process.env.BYTEPLUS_ACCESS_KEY_ID,sk=process.env.BYTEPLUS_SECRET_ACCESS_KEY;
 if(!ak||!sk||process.env.DEV_SEEDANCE_PROJECT!=='crefans-seedance-dev')reject(503,'PORTRAIT_SETUP','개발 서버의 얼굴 인증 키를 설정해 주세요.');
 return {ak,sk};
}
async function call(sub:string,action:string,params:object){
 const {ak,sk}=configuration(sub);
 const body=JSON.stringify({...params,ProjectName:'crefans-seedance-dev'});
 const date=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8);
 const query='Action='+action+'&Version=2024-01-01';
 const names='content-type;host;x-content-sha256;x-date',digest=hash(body);
 const headers='content-type:application/json\nhost:'+host+'\nx-content-sha256:'+digest+'\nx-date:'+date+'\n';
 const canonical=['POST','/',query,headers,names,digest].join('\n');
 const scope=day+'/ap-southeast-1/ark/request';
 const key=mac(mac(mac(mac(sk,day),'ap-southeast-1'),'ark'),'request');
 const signature=mac(key,['HMAC-SHA256',date,scope,hash(canonical)].join('\n')).toString('hex');
 const res=await fetch('https://'+host+'/?'+query,{method:'POST',body,signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json','X-Date':date,'X-Content-Sha256':digest,Authorization:'HMAC-SHA256 Credential='+ak+'/'+scope+', SignedHeaders='+names+', Signature='+signature}});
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
export async function beginPortrait(sub:string){
 const r=await call(sub,'CreateVisualValidateSession',{CallbackURL:origin+'/dev-portrait-complete.html'});
 if(typeof r.H5Link!=='string'||typeof r.BytedToken!=='string')reject(502,'PORTRAIT_LINK','인증 주소를 확인할 수 없어요.');
 const url=new URL(r.H5Link);
 if(url.protocol!=='https:'||!r.BytedToken)reject(502,'PORTRAIT_LINK','인증 주소를 확인할 수 없어요.');
 for(const [owner,existing] of sessions){if(existing.expires<=Date.now())sessions.delete(owner);}
 sessions.set(sub,{token:r.BytedToken,expires:Date.now()+30*60000});
 url.searchParams.set('lng','en');
 return {url:url.href};
}
export async function preparePortrait(sub:string,source:string){
 const s=session(sub);
 if(s.busy)reject(409,'PORTRAIT_BUSY','잠시 후 다시 확인해 주세요.');
 s.busy=true;
 try{
  if(!s.group){const r=await call(sub,'GetVisualValidateResult',{BytedToken:s.token});if(!r.GroupId)reject(422,'PORTRAIT_PENDING','얼굴 인증을 마쳐 주세요.');s.group=r.GroupId;}
  if(s.source!==source||!s.asset){
   s.active=false;s.asset=undefined;s.source=source;s.grant=randomBytes(32).toString('hex');s.grantUntil=Date.now()+10*60000;
   const r=await call(sub,'CreateAsset',{GroupId:s.group,AssetType:'Image',URL:origin+'/api/v1/dev-portrait/source/'+s.grant});
   if(!r.Id)reject(502,'PORTRAIT_ASSET','사진 등록에 실패했어요.');
   s.asset=r.Id;
  }
  if(!s.active){
   const r=await call(sub,'GetAsset',{Id:s.asset});
   if(r.Status==='Failed'){s.grant=undefined;s.asset=undefined;reject(422,'PORTRAIT_MISMATCH','본인 얼굴이 선명한 사진으로 다시 시도해 주세요.');}
   s.active=r.Status==='Active';
   if(s.active)s.grant=undefined;
  }
  return {ready:s.active};
 }finally{s.busy=false;}
}
export function portraitSource(grant:string){
 if(grant && process.env.DEV_SEEDANCE_PROJECT==='crefans-seedance-dev'){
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
