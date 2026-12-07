import {isIP} from 'node:net';
import {CanActivate,ExecutionContext,Injectable,SetMetadata} from '@nestjs/common';
import {Reflector} from '@nestjs/core';
import {requestContext} from './request-context';
import {reject} from './http';
import {literalIp} from './security.service';
import {KR_IPV4,KR_IPV6} from './kr-ip-ranges';

// 2026-12-07 user decision: someone kept using the signed-out AI trial through a VPN (Germany) and back, spending generation
// tokens. Signed-out AI photo edits are allowed only from IP addresses registered to Korea (APNIC allocations, see
// scripts/update-kr-ip-ranges.cjs); members may use a VPN. Loopback and private addresses (local/dev) pass.
export const GUEST_REGION_MESSAGE='비회원 체험은 한국에서만 이용할 수 있어요. 회원가입하면 계속 이용할 수 있어요.';
function inRanges<T extends number|bigint>(ranges:readonly (readonly [T,T])[],value:T){let lo=0,hi=ranges.length-1;while(lo<=hi){const mid=(lo+hi)>>1,[a,b]=ranges[mid];if(value<a)hi=mid-1;else if(value>b)lo=mid+1;else return true;}return false;}
const v6Ranges=KR_IPV6.map(([a,b])=>[BigInt('0x'+a),BigInt('0x'+b)] as const);
function v6Value(ip:string){const [h,t='']=ip.split('::'),a=h?h.split(':'):[],b=t?t.split(':'):[];return [...a,...Array(8-a.length-b.length).fill('0'),...b].reduce((n,p)=>n*BigInt(65536)+BigInt(parseInt(p||'0',16)),BigInt(0));}
function local(ip:string){
 if(isIP(ip)===4){const [a,b]=ip.split('.').map(Number);return a===10||a===127||(a===172&&b>=16&&b<=31)||(a===192&&b===168);}
 return ip==='::1'||/^f[cd]/i.test(ip)||/^fe[89ab]/i.test(ip);
}
/** True for an address registered to Korea, or a local/private one. Anything else (including no address) is false. */
export function koreanOrLocalIp(value:unknown){
 const ip=literalIp(value);if(!ip)return false;
 if(local(ip))return true;
 return isIP(ip)===4?inRanges(KR_IPV4,ip.split('.').reduce((n,o)=>n*256+Number(o),0)):inRanges(v6Ranges,v6Value(ip));
}
export function requireKoreanGuest(ip:unknown){if(!koreanOrLocalIp(ip))reject(403,'GUEST_REGION_BLOCKED',GUEST_REGION_MESSAGE);}
// 2026-12-07 user decision ("일괄 인터셉트가 되어야함"): one guard on every signed-out trial API (GuestController and the guest
// photo upload), so a direct API client (Postman etc.) outside Korea is refused the same way. Shared catalogs that member
// editors also read and the member-only claim routes opt out with @SkipGuestRegion().
const SKIP='guest-region:skip';
export const SkipGuestRegion=()=>SetMetadata(SKIP,true);
@Injectable()
export class GuestRegionGuard implements CanActivate{
 constructor(private reflector:Reflector){}
 canActivate(context:ExecutionContext){
  if(this.reflector.getAllAndOverride<boolean>(SKIP,[context.getHandler(),context.getClass()]))return true;
  requireKoreanGuest(requestContext.getStore()?.ip);return true;
 }
}
