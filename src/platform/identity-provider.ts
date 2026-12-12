import {Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import axios from 'axios';
import {randomBytes,createHmac,timingSafeEqual} from 'crypto';
import {PlatformService} from './service';
import {PaymentProvider} from './payment-provider';
import {digest} from '../auth/local/credentials';
import {identityChannel,kcpIdentityId,lookupPortOneIdentity} from './inicis-identity';
import {memberPhoneHash,normalizePhone} from './phone-verification';
import {reject,text} from './http';
import {appendAudit} from './audit';
import {enqueueOperation} from './operations-events';
import {assertCiEmail} from './member-rejoin';
// 2026-12-11 user decision: every PASS completion goes to Telegram, labelled by where it happened (가입 중 / 기존 회원 / 출금 PIN).
const IDENTITY_ALERT_TYPES:Record<string,string>={signup:'identity.signup_verified','member-verify':'identity.member_verified','withdrawal-pin':'identity.withdrawal_verified'};
// 2026-12-11 user request (기존 회원 실명인증, 설정 줄 + 로그인 후 안내 모달): a member who joined before PASS became required
// (2026-12-03) runs the same PASS check and the result is attached to the signed-in account. Same rules as signup: age 19+,
// one identity per active account (IDENTITY_IN_USE → the operator reviews), and the account must not already have one.
export const MEMBER_VERIFY='member-verify';
/** Provider-neutral PASS adapter boundary. A contracted vendor bridge must implement docs/provider-contracts.md. */
@Injectable()
export class IdentityProvider {
 constructor(private config:ConfigService,private service:PlatformService,private encryption:PaymentProvider){}
 async start(purpose:string,member?:string){
   if(!['signup','withdrawal-pin',MEMBER_VERIFY].includes(purpose)||purpose!=='signup'&&!member)reject(400,'INVALID_PURPOSE','본인인증 목적을 확인해주세요.');
   if(purpose===MEMBER_VERIFY&&(await this.service.member(member!)).identity_hash)reject(409,'ALREADY_VERIFIED','이미 본인인증을 마친 계정이에요.');
   const endpoint=this.config.get<string>('PASS_ADAPTER_URL'),secret=this.config.get<string>('PASS_ADAPTER_SECRET');
   const channel=identityChannel(this.config);
   if(!channel&&(!endpoint||!secret))reject(503,'PASS_NOT_CONFIGURED','PASS 본인인증 공급자 설정이 필요합니다.');
   const state=randomBytes(32).toString('base64url'),attempt=await this.service.db.identityAttempt.create({data:{state_hash:digest(state),purpose,member_id:member||null,expires_at:new Date(Date.now()+600000)}});
   if(channel){
    const id=channel.provider==='KCP_V2'?kcpIdentityId(attempt.id):'crefans-id-'+attempt.id;
    await this.service.db.identityAttempt.update({where:{id:attempt.id},data:{provider_reference:id}});
    return {attemptId:attempt.id,state,portOne:{storeId:channel.storeId,channelKey:channel.channelKey,identityVerificationId:id}};
   }
   let data:any;try{data=(await axios.post(`${endpoint}/verifications`,{attemptId:attempt.id,purpose,...(purpose==='signup'?{minimumAge:19}:{}),callbackUrl:this.config.get('PUBLIC_API_ORIGIN')+'/api/v1/identity/callback'},{headers:{Authorization:`Bearer ${secret}`},timeout:15000})).data;}catch{reject(503,'IDENTITY_PROVIDER_UNAVAILABLE','본인인증 서비스를 사용할 수 없습니다.');}
   let url:URL;try{url=new URL(data.redirectUrl);}catch{reject(502,'INVALID_PROVIDER_RESPONSE','본인인증 응답이 올바르지 않습니다.');}if(url.protocol!=='https:')reject(502,'INVALID_PROVIDER_RESPONSE','안전한 본인인증 주소가 필요합니다.');
   await this.service.db.identityAttempt.update({where:{id:attempt.id},data:{provider_reference:text(data.reference,191)}});return{attemptId:attempt.id,state,redirectUrl:url.toString()};
 }
 async callback(body:any,signature:string,raw:Buffer){const secret=this.config.get<string>('PASS_CALLBACK_SECRET');if(!secret)reject(503,'PASS_NOT_CONFIGURED','본인인증 설정이 필요합니다.');const expected=createHmac('sha256',secret).update(raw).digest('hex');if(!/^[a-f0-9]{64}$/i.test(signature||'')||!timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(signature,'hex')))reject(403,'INVALID_SIGNATURE','본인인증 콜백을 확인할 수 없습니다.');
   const attempt=await this.service.db.identityAttempt.findUnique({where:{id:body.attemptId}});if(!attempt||attempt.expires_at<=new Date()||attempt.provider_reference!==body.reference)reject(403,'INVALID_ATTEMPT','본인인증 요청이 만료되었거나 일치하지 않습니다.');if(attempt.status==='verified')return{message:'이미 확인했습니다.'};if(attempt.provider_reference?.startsWith('crefans-id-')||attempt.provider_reference===kcpIdentityId(attempt.id))reject(403,'INVALID_ATTEMPT','본인확인 경로를 확인해주세요.');if(body.verified!==true)reject(403,'IDENTITY_FAILED','본인인증에 실패했습니다.');
   return this.finish(attempt,body);
 }
 private async finish(attempt:{id:string;purpose:string;member_id:string|null;provider_reference:string|null},body:{adultVerified?:boolean;identity?:string;name?:string;phoneNumber?:string}){
   // The signed bridge result must mean age 19 after the birthday, not the calendar-year youth exemption.
   if(attempt.purpose==='signup'&&body.adultVerified!==true)reject(403,'MINIMUM_AGE_REQUIRED','만 19세 이상으로 확인된 경우에만 가입할 수 있습니다.');
   if(attempt.purpose===MEMBER_VERIFY&&body.adultVerified!==true)reject(403,'MINIMUM_AGE_REQUIRED','만 19세 이상으로 확인된 경우에만 이용할 수 있어요. 고객센터로 문의해 주세요.');
   const identity=createHmac('sha256',this.config.get('LOCAL_AUTH_SECRET')).update(text(body.identity,1000)).digest('hex');if(attempt.member_id&&attempt.purpose!==MEMBER_VERIFY){const member=await this.service.member(attempt.member_id);if(member.identity_hash!==identity)reject(403,'IDENTITY_MISMATCH','계정 소유자의 본인인증이 필요합니다.');}
   if(attempt.purpose===MEMBER_VERIFY){const other=await this.service.db.member.findUnique({where:{identity_hash:identity},select:{id:true}});if(other&&other.id!==attempt.member_id)reject(409,'IDENTITY_IN_USE','다른 계정에서 이미 본인인증한 정보예요. 고객센터로 문의해 주세요.');await assertCiEmail(this.service.db,identity,(await this.service.member(attempt.member_id!)).email);}
   let signupPhone:string|null=null;
   if(attempt.purpose==='signup'){
     const kcp=attempt.provider_reference===kcpIdentityId(attempt.id);
     if(kcp&&!body.phoneNumber)reject(403,'IDENTITY_DATA_MISSING','인증기관에서 휴대폰 번호를 확인할 수 없어요. 다시 인증해 주세요.');
     if(body.phoneNumber)signupPhone=normalizePhone(body.phoneNumber);
     if(kcp){
       const db=this.service.db;
       if(await db.member.findUnique({where:{identity_hash:identity},select:{id:true}}))reject(409,'IDENTITY_IN_USE','이미 가입한 본인인증 정보입니다.');
       if(await db.memberPhone.findUnique({where:{phone_hash:memberPhoneHash(this.config,signupPhone)},select:{member_id:true}}))reject(409,'PHONE_IN_USE','이미 다른 계정에서 확인한 번호예요.');
     }
   }
   const proof=randomBytes(32).toString('base64url');await this.service.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM identity_attempts WHERE id=${attempt.id} FOR UPDATE`;const current=await tx.identityAttempt.findUniqueOrThrow({where:{id:attempt.id}});if(current.status==='verified')return;if(current.expires_at<=new Date())reject(403,'INVALID_ATTEMPT','본인확인 요청이 만료되었습니다.');await tx.identityProof.create({data:{token_hash:digest(proof),provider_reference:current.provider_reference!,identity_hash:identity,verified_name:text(body.name,80),signup_phone_encrypted:signupPhone?this.encryption.encrypt(signupPhone):null,adult_verified:body.adultVerified===true,member_id:attempt.member_id,purpose:attempt.purpose,attempt_id:attempt.id,expires_at:new Date(Date.now()+1800000)}});await tx.identityAttempt.update({where:{id:attempt.id},data:{status:'verified',proof_encrypted:this.encryption.encrypt(proof)}});await enqueueOperation(tx,IDENTITY_ALERT_TYPES[attempt.purpose]||'identity.signup_verified',attempt.member_id?{memberId:attempt.member_id}:{},'identity.verified:'+attempt.id);if(attempt.purpose===MEMBER_VERIFY&&attempt.member_id){const linked=await tx.member.updateMany({where:{id:attempt.member_id,identity_hash:null},data:{identity_hash:identity}});if(linked.count!==1)reject(409,'ALREADY_VERIFIED','이미 본인인증을 마친 계정이에요.');await appendAudit(tx,{category:'business',action:'member.identity_linked',entityId:attempt.member_id,data:{purpose:MEMBER_VERIFY}});}});return{message:'본인인증 결과를 확인했습니다.'};
 }
 async status(id:string,state:string,complete=false):Promise<{status:string;proof:string|null;message:string;verifiedName?:string;verifiedPhone?:string}>{const attempt=await this.service.db.identityAttempt.findUnique({where:{id}});if(!attempt||attempt.state_hash!==digest(text(state,100))||attempt.expires_at<=new Date())reject(403,'INVALID_ATTEMPT','본인인증 요청을 확인해주세요.');if(complete&&attempt.status==='pending'&&(attempt.provider_reference==='crefans-id-'+attempt.id||attempt.provider_reference===kcpIdentityId(attempt.id))){
    await this.finish(attempt,await lookupPortOneIdentity(this.config,attempt.provider_reference));
    return this.status(id,state);
   }
   const signupProof=attempt.purpose==='signup'&&attempt.status==='verified'
     ?await this.service.db.identityProof.findUnique({where:{attempt_id:attempt.id},select:{verified_name:true,signup_phone_encrypted:true,consumed_at:true}})
     :null;
   return{...(signupProof?.verified_name&&!signupProof.consumed_at?{verifiedName:signupProof.verified_name,...(signupProof.signup_phone_encrypted?{verifiedPhone:this.encryption.decrypt(signupProof.signup_phone_encrypted)}:{})}:{}),status:attempt.status,proof:attempt.proof_encrypted?this.encryption.decrypt(attempt.proof_encrypted):null,message:attempt.status==='verified'?'본인인증이 완료되었습니다.':'본인인증을 기다리고 있습니다.'};}
}
