import * as parser from 'cookie-parser';
import {fail} from './http';
import {GUIDE_ADVISOR_PATH} from './guide-advisor';
export const cookieParser=parser;
const isGuideAdvisorPath=(path:string)=>path.split('?')[0].replace(/\/+$/,'').toLowerCase()===GUIDE_ADVISOR_PATH;

export const originList=(value:string|undefined,fallback:string)=>(value||fallback).split(',').map(v=>v.trim()).filter(Boolean);
// State-changing requests must come from an allowed page. Console routes accept only the console origin
// once ADMIN_ORIGINS is set, and fan routes never accept it; any session cookie or console route needs an Origin.
export function originGuard(origins:string[],adminOrigins:string[],guideOrigins:string[]=[]){
 const consoleOrigins=adminOrigins.length?adminOrigins:origins,fanOrigins=origins.filter(o=>!adminOrigins.includes(o));
 return (req:any,res:any,next:any)=>{
  // The guide advisor is the only route the static guide may call (credentialed CORS below, 2026-11-24). The fan service
  // calls it same-origin from its support page (2026-11-08); the console origin is never accepted here.
  if(isGuideAdvisorPath(req.path)&&req.method!=='OPTIONS')return [...guideOrigins,...fanOrigins].includes(req.get('Origin'))?next():res.status(403).json(fail('허용되지 않은 요청입니다.','INVALID_ORIGIN'));
  if(req.path==='/api/v1/identity/callback'||req.path==='/api/v1/marketing/unsubscribe'||['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const origin=req.get('Origin'),consoleRoute=req.path==='/api/v1/admin'||req.path.startsWith('/api/v1/admin/');
  if(origin&&!(consoleRoute?consoleOrigins:fanOrigins).includes(origin))return res.status(403).json(fail('허용되지 않은 요청입니다.','INVALID_ORIGIN'));
  if(!origin&&(consoleRoute||req.cookies?.access_token||req.cookies?.refresh_token||req.cookies?.admin_access_token||req.cookies?.admin_refresh_token))return res.status(403).json(fail('요청 출처가 필요합니다.','ORIGIN_REQUIRED'));
  next();
 };
}

// Per-request CORS: every route but the advisor keeps the service list. The advisor route admits only an exact GUIDE_ORIGINS
// entry, and since 2026-11-24 (user decision) with credentials, so a signed-in member's or guest trial's cookies link the
// guide's question log (guide-advisor.ts asker). The matched Origin is echoed (never "*", Vary: Origin); any other Origin gets
// no CORS headers at all. Its POST still needs that Origin (originGuard above), and it only reads the session to log who asked.
export function corsOptions(origins:string[],guideOrigins:string[]){
 const guide=guideOrigins.filter(o=>o!=='*');
 return (req:any,callback:(error:Error|null,options:any)=>void)=>{
  const path=String(req.originalUrl||req.url||'').split('?')[0],origin=req.headers?.origin;
  if(isGuideAdvisorPath(path))return callback(null,guide.includes(origin)?{origin,credentials:true,methods:['POST'],allowedHeaders:['Content-Type'],maxAge:600}:{origin:false});
  callback(null,{origin:origins,credentials:true,exposedHeaders:['X-Request-ID']});
 };
}
