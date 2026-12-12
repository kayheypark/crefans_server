import {claimSignupEdit} from './signup-photo-edit';
import {claimClosureBonus} from './guest-closure-bonus';
import {saveGuestSignupPhoto} from './ai-photo-library';
import {lockHandlePolicy,availableSignupHandle} from './handles';
import {grantPostSignupGift} from './post-signup-gift';
import {officialAccountId} from './official-trial-comments';
import {ensureBeanWallet} from './bean-ledger';
import {recordMarketingChoice} from './marketing.service';
import {marketingRewardOn} from './marketing-reward';
import {enqueueWelcome,welcomeMailEnabled} from './member-notices';
import {PaymentProvider} from './payment-provider';
import {memberPhoneHash,PhoneVerificationService} from './phone-verification';
import {LegalDocumentsService} from './legal-documents';
import {INVITE_REQUIRED_MESSAGE,signupPolicy} from './signup-policy';
import {kcpIdentityId} from './inicis-identity';
import {consumeInvite} from './signup-invites';
import {actorContext,observeAudit,safeError} from './audit';
import {enqueueOperation} from './operations-events';
import {guestIpHash} from './guest-policy';
import {requestContext} from './request-context';
export const SIGNUP_IP_HOURLY=5,SIGNUP_IP_DAILY=20,SIGNUP_MAIL_DAILY_TOTAL=500;
import {Injectable,Optional} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {randomBytes,randomInt,randomUUID,createHmac} from 'crypto';
import {PrismaService} from '../prisma/prisma.service';
import {LocalMemberService} from '../auth/local/local-member.service';
import {MemberMailService} from '../auth/local/member-mail.service';
import {assertNewPassword,digest,hashPassword,normalizeEmail} from '../auth/local/credentials';
import {reject,text} from './http';
import {assertReferralCode,linkReferralSignup,referralCodeInput,referralOn,REFERRAL_DISCLOSURE,REFERRAL_DISCLOSURE_KIND} from './referrals';
import {recordFunnelStep} from './funnel-stats';
import {sendXConversion,X_EVENT_SIGNUP} from './x-conversions';
import {recordMemberEntrySource} from './member-entry-source';
import {linkRejoinedMember,assertCiEmail} from './member-rejoin';
// Sign-in accepts any value a past contract could have stored (reset allowed up to 256 characters).
const signInPassword=(value:unknown)=>{if(typeof value!=='string'||!value||value.length>256)reject(400,'INVALID_INPUT','입력값을 확인해주세요.');return value as string;};
@Injectable()
export class PlatformAuthService {
 constructor(private db:PrismaService,private local:LocalMemberService,private mail:MemberMailService,private config:ConfigService,private legal:LegalDocumentsService=new LegalDocumentsService(),@Optional() private phones?:PhoneVerificationService){}
 private email(value:unknown){const email=normalizeEmail(text(value,191));if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))reject(400,'INVALID_EMAIL','이메일을 확인해주세요.');return email;}
 private codeHash(email:string,code:string){return createHmac('sha256',this.config.get('LOCAL_AUTH_SECRET')).update(`${email}:${code}`).digest('hex');}
 // A valid referral link admits a visitor without an operator invite while the console switch is on (user decision 2026-11-01).
 private async assertInvitedOrReferred(email:string,referralCode:unknown){if(referralCodeInput(referralCode)!==undefined&&await referralOn(this.db)){await assertReferralCode(this.db,referralCode);return true;}await signupPolicy(this.config).assertInvited(email,this.db);return false;}
 // 2026-11-15 user decision (open signup): verification mail per connecting IP (5 an hour, 20 a day) and a service-wide daily
 // ceiling (SIGNUP_MAIL_DAILY_TOTAL, default 500) so scripts cannot flood inboxes or use up the SMTP quota that password resets need.
 private async signupMailGuard(){
  const peer=requestContext.getStore()?.ip,busy=()=>reject(429,'SIGNUP_RATE_LIMITED','인증 코드 요청이 너무 많아요. 잠시 후 다시 시도해주세요.');
  // Requests always carry the connecting IP behind the proxy; direct service calls (tests, scripts) have none and skip this step.
  if(peer)try{const ip=guestIpHash(this.config,peer);await this.local.limit(`signup-ip-hour:${ip}`,SIGNUP_IP_HOURLY,3600);await this.local.limit(`signup-ip-day:${ip}`,SIGNUP_IP_DAILY,86400);}catch(error:any){if(error?.getStatus?.()===429)busy();throw error;}
  const total=Math.max(1,Number(this.config.get('SIGNUP_MAIL_DAILY_TOTAL'))||SIGNUP_MAIL_DAILY_TOTAL);
  try{await this.local.limit('signup-mail:total',total,86400);}catch(error:any){if(error?.getStatus?.()!==429)throw error;
   await this.db.$transaction(tx=>enqueueOperation(tx,'auth.signup_mail_closed',{status:'closed'},'signup-mail-closed:'+new Date().toISOString().slice(0,10))).catch(()=>undefined);
   reject(429,'SIGNUP_MAIL_BUSY','오늘은 가입 인증 메일 요청이 많아 잠시 쉬고 있어요. 내일 다시 시도해주세요.');}
 }
 async requestCode(raw:string,referralCode?:unknown){
   // The invitation check answers first so non-invited visitors see the beta notice; invited emails still wait for published terms.
   const email=this.email(raw);await this.assertInvitedOrReferred(email,referralCode);this.legal.requirePublished();await this.signupMailGuard();await this.local.limit(`signup-email:${email}`,10,3600);
   if(await this.db.member.findUnique({where:{email}}))reject(409,'EMAIL_IN_USE','이미 가입한 이메일입니다.');
   const code=String(randomInt(0,1000000)).padStart(6,'0'),now=new Date();
   await this.db.$transaction(async tx=>{
     await tx.$executeRaw`INSERT INTO signup_challenges (email,code_hash,attempts,sent_at,expires_at) VALUES (${email},${''},0,${new Date(0)},${new Date(0)}) ON DUPLICATE KEY UPDATE email=email`;
     const rows:any[]=await tx.$queryRaw`SELECT sent_at FROM signup_challenges WHERE email=${email} FOR UPDATE`;
     if(now.getTime()-new Date(rows[0].sent_at).getTime()<180000)reject(429,'RESEND_COOLDOWN','3분 후 인증 코드를 다시 요청해주세요.');
     await tx.signupChallenge.update({where:{email},data:{code_hash:this.codeHash(email,code),attempts:0,sent_at:now,expires_at:new Date(Date.now()+600000),proof_hash:null,verified_at:null}});
   });
   // A failed send gives the cooldown back so the visitor can retry right away (2026-11-15 night-work).
   try{await this.mail.sendCode(email,code,'verify');}catch{await this.db.signupChallenge.update({where:{email},data:{sent_at:new Date(0)}}).catch(()=>undefined);reject(503,'MAIL_UNAVAILABLE','이메일 발송 설정이 필요하거나 발송에 실패했습니다.');}
   return{message:'인증 코드를 발송했습니다.'};
 }
 async verifyCode(input:any){const email=this.email(input.email),code=text(input.code,6);
   const attempt=await this.db.signupChallenge.updateMany({where:{email,expires_at:{gt:new Date()},attempts:{lt:5},verified_at:null},data:{attempts:{increment:1}}});
   if(!attempt.count)reject(400,'CODE_EXPIRED','코드가 만료되었거나 시도 횟수를 초과했습니다.');
   const proof=randomBytes(32).toString('base64url');
   const result=await this.db.signupChallenge.updateMany({where:{email,code_hash:this.codeHash(email,code),verified_at:null,expires_at:{gt:new Date()},attempts:{lte:5}},data:{proof_hash:digest(proof),verified_at:new Date(),expires_at:new Date(Date.now()+1800000)}});
   if(!result.count)reject(400,'INVALID_CODE','인증 코드가 일치하지 않습니다.');return{message:'이메일 인증이 완료되었습니다.',proof};
 }
 private signupPhones(){
   if(signupPolicy(this.config).kcpIdentityRequired)reject(409,'SIGNUP_IDENTITY_CHANGED','가입 인증 방식이 변경되었어요. 휴대폰 본인인증을 진행해 주세요.');
   if(!this.phones)reject(503,'PHONE_VERIFICATION_UNAVAILABLE','휴대폰 확인을 준비 중이에요.');
   return this.phones;
 }
 async signupPhoneStart(input:any){return this.signupPhones().signupStart(this.email(input?.email),input);}
 async signupPhoneConfirm(input:any){return this.signupPhones().signupConfirm(this.email(input?.email),input);}
 async identity(){reject(503,'PASS_NOT_CONFIGURED','PASS 본인인증 공급자 설정이 필요합니다.');}
 async signup(input:any,guestId?:string){const email=this.email(input.email),nickname=text(input.nickname,40);
   const name=input.name===undefined?'':text(input.name,80);
   if(input.terms!==true||input.privacy!==true)reject(400,'INVALID_INPUT','비밀번호와 필수 동의를 확인해주세요.');const password=assertNewPassword(input.password);
   const policy=signupPolicy(this.config),referred=await this.assertInvitedOrReferred(email,input.referralCode);
   // Signing up through a referral link shows the referrer a masked email; the invitee agrees to it here (2026-11-02).
   if(referred&&input.referralDisclosure!==true)reject(400,'REFERRAL_DISCLOSURE_REQUIRED','초대한 회원에게 표시되는 정보에 동의해야 초대 링크로 가입할 수 있습니다.');
   if(!policy.identityRequired&&input.ageAcknowledged!==true)reject(400,'AGE_ACKNOWLEDGEMENT_REQUIRED','만 19세 이상 가입 조건을 확인해주세요.');
   if(policy.kcpIdentityRequired&&!input.identityProof)reject(403,'IDENTITY_VERIFICATION_REQUIRED','휴대폰 본인인증을 진행해 주세요.');
   if(policy.phoneRequired&&(typeof input.phone!=='string'||typeof input.phoneProof!=='string'))reject(403,'PHONE_VERIFICATION_REQUIRED','휴대폰 번호 확인이 필요해요.');
   const password_hash=await hashPassword(password);
   let memberId='',photoSaved=false;
   let editReceipt:Awaited<ReturnType<typeof claimSignupEdit>>;
   await this.db.$transaction(async tx=>{
     await lockHandlePolicy(tx);const challenge=await tx.signupChallenge.findUnique({where:{email}});
     if(!challenge?.verified_at||challenge.expires_at<=new Date()||challenge.proof_hash!==digest(text(input.emailProof,100)))reject(403,'EMAIL_VERIFICATION_REQUIRED','이메일 인증이 필요합니다.');
     let identity_hash:string|null=null,accountName=name;
     let identityPhone:string|null=null;
     if(policy.identityRequired){
       const proof=await tx.identityProof.findUnique({where:{token_hash:digest(text(input.identityProof,100))}});
       if(!proof||proof.purpose!=='signup'||proof.member_id||proof.consumed_at||proof.expires_at<=new Date())reject(403,'IDENTITY_VERIFICATION_REQUIRED','본인인증이 필요합니다.');
       if(policy.kcpIdentityRequired&&(proof.provider_reference!==kcpIdentityId(proof.attempt_id)||!proof.signup_phone_encrypted))reject(403,'IDENTITY_VERIFICATION_REQUIRED','휴대폰 본인인증을 다시 진행해 주세요.');
       if(proof.adult_verified!==true)reject(403,'MINIMUM_AGE_REQUIRED','만 19세 이상으로 확인된 경우에만 가입할 수 있습니다.');
       const consumed=await tx.identityProof.updateMany({where:{id:proof.id,consumed_at:null},data:{consumed_at:new Date(),signup_phone_encrypted:null}});if(consumed.count!==1)reject(409,'PROOF_USED','사용된 본인인증입니다.');
       if(proof.signup_phone_encrypted)identityPhone=new PaymentProvider(this.config).decrypt(proof.signup_phone_encrypted);
       identity_hash=proof.identity_hash;accountName=text(proof.verified_name,80);
       if(name&&name.normalize('NFC')!==accountName.normalize('NFC'))reject(400,'IDENTITY_NAME_MISMATCH','이전 단계에서 이름을 휴대폰 명의자의 이름과 동일하게 입력해 주세요.');
       // Only accounts that have not withdrawn hold a CI (withdrawal releases it, member-rejoin.ts); one account per person.
       if(await tx.member.findUnique({where:{identity_hash},select:{id:true}}))reject(409,'IDENTITY_IN_USE','이미 가입한 본인인증 정보입니다.');
       await assertCiEmail(tx,identity_hash,email);
     }
     const consents=this.legal.consents(input);const member=await tx.member.create({data:{id:randomUUID(),email,password_hash,name:accountName,nickname,preferred_username:await availableSignupHandle(tx),email_verified:true,status:'CONFIRMED',identity_hash}});memberId=member.id;
     // A console invite revoked after the check above must not still let this email in.
     if(!await consumeInvite(tx,email,member.id)&&policy.inviteOnly&&!policy.listed(email)&&!referred)reject(403,'SIGNUP_INVITE_REQUIRED',INVITE_REQUIRED_MESSAGE);
     if(referred&&!await linkReferralSignup(tx,input.referralCode,member.id))reject(400,'INVALID_REFERRAL','초대 링크를 확인해주세요.');
     if(referred)await tx.memberConsent.create({data:{member_id:member.id,kind:REFERRAL_DISCLOSURE_KIND,document_id:`code:referral-disclosure:${REFERRAL_DISCLOSURE.version}`,document_snapshot:{...REFERRAL_DISCLOSURE}}});
     if(policy.phoneRequired){
       if(!this.phones)reject(503,'PHONE_VERIFICATION_UNAVAILABLE','휴대폰 확인을 준비 중이에요.');
       await this.phones.attachSignup(tx,email,input,member.id);
     }
     else if(identityPhone)await tx.memberPhone.create({data:{
       member_id:member.id,phone_hash:memberPhoneHash(this.config,identityPhone),
       phone_encrypted:new PaymentProvider(this.config).encrypt(identityPhone),last_four:identityPhone.slice(-4)
     }});
     // 2026-11-24 user decision: a withdrawn person signing up again gets a new account, linked for one-time rewards.
     const root=await linkRejoinedMember(tx,member.id);
     if(guestId)await claimClosureBonus(tx,guestId,member.id,root||member.id);
     if(this.config.get('BEAN_LEDGER_ENABLED')==='true'){
       if(!root)await grantPostSignupGift(tx,member.id,input.source,this.config.get('LOCAL_AUTH_SECRET'),officialAccountId(this.config));
       await ensureBeanWallet(tx,member.id);
     }
     // 2026-11-23 user decision (가입 시 첫 유입 utm 저장): the tab's first visit, validated; invalid values are dropped.
     await recordMemberEntrySource(tx,member.id,input.source);
     await tx.accountPreference.create({data:{member_id:member.id,marketing_alert:false}});
     await tx.memberConsent.createMany({data:consents.filter(c=>c.kind!=='marketing').map(c=>({...c,member_id:member.id}))});if(input.marketing===true)await recordMarketingChoice(tx,member.id,true,'signup',this.legal.signup().documents.marketing,new Date(),marketingRewardOn(this.config));await tx.signupChallenge.delete({where:{email}});await enqueueOperation(tx,'member.signup',{memberId:member.id},`member.signup:${member.id}`);
     if(input.saveGuestPhotoId && guestId)photoSaved=await saveGuestSignupPhoto(tx,member.id,guestId,input.saveGuestPhotoId);
     if(guestId&&input.editDraft)editReceipt=await claimSignupEdit(tx,guestId,member.id,input.editDraft);
     // 2026-11-18: informational welcome mail, queued once per member and sent later by the member-notices job.
     if(welcomeMailEnabled(this.config))await enqueueWelcome(tx,member.id);
   }).catch((error:any)=>{
     // Two signups racing for the same value: the unique constraint decides, the loser gets the usual answer instead of a 500.
     if(error?.code==='P2002'){const target=String(error?.meta?.target||'');if(target.includes('email'))reject(409,'EMAIL_IN_USE','이미 가입한 이메일입니다.');if(target.includes('identity'))reject(409,'IDENTITY_IN_USE','이미 가입한 본인인증 정보입니다.');if(target.includes('phone'))reject(409,'PHONE_IN_USE','이미 다른 계정에서 확인한 번호예요.');}
     throw error;
   });await recordFunnelStep(this.db,'signup_completed');
   // 2026-11-21 user request: X Conversion API sign-up (hashed email only; skipped without X_PIXEL_TOKEN).
   void sendXConversion({eventId:X_EVENT_SIGNUP,conversionId:'signup-'+memberId,email,eventSourceUrl:'https://crefans.com/signup'});
   return{message:'회원가입이 완료되었습니다.',...(input.saveGuestPhotoId?{photoSaved}:{}),...(editReceipt?{editReceipt}:{})};
 }
 async logout(access?:string,refresh?:string){
  await this.local.signOut(access,refresh,async(tx,session)=>{
   actorContext({id:session.member_id});
   await enqueueOperation(tx,'member.logout',{memberId:session.member_id},'member.logout:'+session.id);
  });
  await observeAudit(this.db,{category:'auth',action:'auth.logout',data:{outcome:'completed'}});
  return{message:'로그아웃했습니다.'};
 }
 async login(input:any){
  try{
   const tokens=await this.local.signIn(this.email(input.email),signInPassword(input.password),async()=>null,async()=>null,async()=>null,async(tx,session)=>{
    actorContext({id:session.member_id});
    await enqueueOperation(tx,'member.login',{memberId:session.member_id},'member.login:'+session.id);
   });
   actorContext(await this.local.validateToken(tokens.accessToken));
   await observeAudit(this.db,{category:'auth',action:'auth.login',data:{outcome:'success'}});
   return tokens;
  }catch(error){await observeAudit(this.db,{category:'auth',action:'auth.login',level:'warning',data:{outcome:'failure',...safeError(error)}});throw error;}
 }
 async refresh(token:string){try{const result=await this.local.refreshToken(token);actorContext(await this.local.validateToken(result.accessToken));await observeAudit(this.db,{category:'auth',action:'auth.refresh',data:{outcome:'success'}});return result;}catch(error){await observeAudit(this.db,{category:'auth',action:'auth.refresh',level:'warning',data:{outcome:'failure',...safeError(error)}});throw error;}}
}
