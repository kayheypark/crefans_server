import {ConfigService} from '@nestjs/config';
import {normalizeEmail} from '../auth/local/credentials';
import {isBeta} from './beta-policy';
import {reject} from './http';
import {hasActiveInvite} from './signup-invites';
import {kcpChannelKey} from './inicis-identity';

// Shown when a non-invited email asks for a signup code during the beta.
export const INVITE_REQUIRED_MESSAGE='현재 기간(~26년 11월)에는 사전 협의된 유저만 가입할 수 있습니다. 빠른 시일 내에 그랜드 오픈을 준비하겠습니다.';

// Only an explicit server setting can defer identity verification. It never grants adult access.
// Invited emails come from SIGNUP_EMAIL_ALLOWLIST or an active console invite (signup_invites); either one passes.
// 2026-11-15 user decision: signup opens to everyone with SIGNUP_OPEN=true while BETA_MODE keeps its payment rules.
// An allowlist still restricts signup (it is an explicit operator setting).
export function signupPolicy(config:ConfigService){
 const identityRequired=config.get('SIGNUP_IDENTITY_MODE')!=='email-only';
 // KCP verifies the mobile number in the same signed identity result. Keep OCTOMO available for existing members' promotions.
 const kcpIdentityRequired=identityRequired&&!!kcpChannelKey(config);
 const phoneRequired=!kcpIdentityRequired&&!!config.get<string>('OCTOMO_API_KEY')?.trim();
 const allowedEmails=String(config.get('SIGNUP_EMAIL_ALLOWLIST')||'').split(',').map(normalizeEmail).filter(Boolean);
 const inviteOnly=(isBeta(config)&&config.get('SIGNUP_OPEN')!=='true')||allowedEmails.length>0,listed=(email:string)=>allowedEmails.includes(normalizeEmail(email));
 return{identityRequired,kcpIdentityRequired,phoneRequired,inviteOnly,listed,assertEmail(email:string){
  if(inviteOnly&&!listed(email))reject(403,'SIGNUP_INVITE_REQUIRED',INVITE_REQUIRED_MESSAGE);
 },async assertInvited(email:string,db:any){
  if(inviteOnly&&!listed(email)&&!await hasActiveInvite(db,email))reject(403,'SIGNUP_INVITE_REQUIRED',INVITE_REQUIRED_MESSAGE);
 }};
}
