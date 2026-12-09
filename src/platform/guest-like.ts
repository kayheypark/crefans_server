import {createHash,randomBytes} from 'node:crypto';
import {ConfigService} from '@nestjs/config';
import {guestFromRequest} from './guest-policy';
/** 2026-12-09 user request: signed-out visitors may like posts, told apart the same way as the guest trial: a random browser token
 * (httpOnly cookie, stored only as a hash) and the HMAC'd network address for limits. A visitor with the trial cookie likes as that
 * trial id; anyone else gets a separate cf_visitor token on the first like, so liking never starts or implies a trial consent. */
export const VISITOR_COOKIE='cf_visitor',VISITOR_PREFIX='visitor:',VISITOR_COOKIE_DAYS=180;
const validToken=(t:unknown):t is string=>typeof t==='string'&&/^[A-Za-z0-9_-]{43}$/.test(t);
export const visitorIdFromToken=(t:string)=>VISITOR_PREFIX+createHash('sha256').update('crefans-visitor:'+t).digest('hex').slice(0,40);
export function guestLiker(req:any):string|undefined{const t=req?.cookies?.[VISITOR_COOKIE];return guestFromRequest(req)??(validToken(t)?visitorIdFromToken(t):undefined);}
export function ensureGuestLiker(req:any,res:any,config:ConfigService):string{
 const id=guestLiker(req);if(id)return id;
 const token=randomBytes(32).toString('base64url'),cookie:any=config.get('app.cookie')||{};
 res.cookie(VISITOR_COOKIE,token,{httpOnly:true,secure:!!cookie.secure,sameSite:'lax',path:'/',maxAge:VISITOR_COOKIE_DAYS*86400000,...(cookie.domain?{domain:cookie.domain}:{})});
 return visitorIdFromToken(token);
}
/** Per network: at most 60 like changes an hour, and at most 5 new likes on one post a day (cookie clearing cannot inflate a post). */
export const GUEST_LIKE_IP_HOURLY=60,GUEST_LIKE_POST_IP_DAILY=5;
