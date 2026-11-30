import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {reject} from './http';

type Session={actor:string;expires:number;state?:string;token?:string};
export const cookieName='cf_friend_share';
const cookiePath='/api/v1/media/friend-share';
export const cookieOptions={httpOnly:true,secure:true,sameSite:'lax' as const,path:cookiePath,maxAge:600000};
function encryptionKey(secret:string){
 if(!secret||secret.length<64)reject(503,'FRIEND_SHARE_CONFIG','친구 공유 설정을 확인해 주세요.');
 return createHash('sha256').update('friend-share-cookie-v1:'+secret).digest();
}
export function sealSession(secret:string,session:Session){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',encryptionKey(secret),iv);
 const body=Buffer.concat([cipher.update(JSON.stringify(session)),cipher.final()]);
 return [iv,cipher.getAuthTag(),body].map(b=>b.toString('base64url')).join('.');
}
export function readSession(secret:string,value:string,actor:string):Session{
 try{
  const [iv,tag,body]=value.split('.').map(v=>Buffer.from(v,'base64url'));
  const cipher=createDecipheriv('aes-256-gcm',encryptionKey(secret),iv);cipher.setAuthTag(tag);
  const session=JSON.parse(Buffer.concat([cipher.update(body),cipher.final()]).toString());
  if(session.actor===actor&&session.expires>Date.now())return session;
 }catch{}
 reject(403,'FRIEND_LOGIN_REQUIRED','카카오 계정을 연결해 친구를 선택해 주세요.');
}
export function friendProof(secret:string,token:string,uuid:string){
 return createHmac('sha256',encryptionKey(secret)).update(JSON.stringify(['selected-friend',token,uuid])).digest('base64url');
}
export function verifiedRecipient(secret:string,token:string,uuid:unknown,proof:unknown):uuid is string{
 if(typeof uuid!=='string'||!uuid||uuid.length>256||typeof proof!=='string')return false;
 const a=Buffer.from(friendProof(secret,token,uuid)),b=Buffer.from(proof);
 return a.length===b.length&&timingSafeEqual(a,b);
}
export async function kakaoFriends(secret:string,token:string,offset:number){
 const params=new URLSearchParams({offset:String(offset),limit:'50',order:'asc',friend_order:'nickname'});
 const r=await fetch('https://kapi.kakao.com/v1/api/talk/friends?'+params,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(5000)});
 if(!r.ok)reject(403,'FRIENDS_UNAVAILABLE','카카오 친구 목록 조회 권한을 확인해 주세요.');
 const data=await r.json();
 const elements=data.elements??[];
 return {friends:elements.map((f:{uuid:string;profile_nickname:string})=>({uuid:f.uuid,name:f.profile_nickname||"카카오톡 친구",proof:friendProof(secret,token,f.uuid)})),more:offset+elements.length<data.total_count};
}
export function deliveredTo(data:any,uuid:string){
 return Array.isArray(data?.successful_receiver_uuids)&&data.successful_receiver_uuids.includes(uuid);
}
export async function deliverToFriend(token:string,uuid:string,url:string,image:string,title:string){
 const link={web_url:url,mobile_web_url:url};
 const template={object_type:'feed',content:{title,image_url:image,link},buttons:[{title:'결과 보기',link}]};
 const r=await fetch('https://kapi.kakao.com/v1/api/talk/friends/message/default/send',{method:'POST',headers:{Authorization:'Bearer '+token},body:new URLSearchParams({receiver_uuids:JSON.stringify([uuid]),template_object:JSON.stringify(template)}),signal:AbortSignal.timeout(4000)});
 if(r.status>=500)throw Error('KAKAO_UNCERTAIN');
 if(!r.ok||!deliveredTo(await r.json(),uuid))reject(409,'FRIEND_DELIVERY_FAILED','친구에게 전송하지 못했어요. 도전 횟수는 그대로예요.');
}
