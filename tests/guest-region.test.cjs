// 2026-12-07 user decision: signed-out AI photo edits only from IPs registered to Korea (APNIC); members unaffected.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {koreanOrLocalIp,requireKoreanGuest}=require('../dist/src/platform/guest-region'),{KR_IPV4,KR_IPV6}=require('../dist/src/platform/kr-ip-ranges');
const ip4=n=>[n>>>24,(n>>>16)&255,(n>>>8)&255,n&255].join('.');
test('Korean registry ranges pass; Germany, US and unknown addresses do not; local addresses pass',()=>{
 const [a,b]=KR_IPV4[Math.floor(KR_IPV4.length/2)];
 for(const ip of [ip4(a),ip4(b),ip4(KR_IPV4[0][0]),'::ffff:'+ip4(a)])assert.equal(koreanOrLocalIp(ip),true,ip);
 assert.equal(koreanOrLocalIp(ip4(b+1)),KR_IPV4.some(([x,y])=>b+1>=x&&b+1<=y),'just past a range follows the table');
 const v6=KR_IPV6[0][0].padStart(32,'0').match(/.{4}/g).join(':');assert.equal(koreanOrLocalIp(v6),true,v6);
 for(const ip of ['85.214.0.1','91.198.174.192','8.8.8.8','2a01:4f8::1','2001:4860:4860::8888',undefined,'unknown','',null])assert.equal(koreanOrLocalIp(ip),false,String(ip));
 for(const ip of ['127.0.0.1','10.1.2.3','172.20.0.5','192.168.0.9','::1','fd00::5'])assert.equal(koreanOrLocalIp(ip),true,ip);
 assert.ok(KR_IPV4.length>500&&KR_IPV6.length>50);
});
// 2026-12-07 user decision ("일괄 인터셉트가 되어야함"): one guard covers every signed-out trial API, so a direct API call from abroad is refused too.
test('the guard refuses a non-Korean request on every guest API except shared catalogs and member claim; members are not checked',()=>{
 const {GuestRegionGuard}=require('../dist/src/platform/guest-region'),{Reflector}=require('@nestjs/core'),{requestContext}=require('../dist/src/platform/request-context');
 const {GuestController}=require('../dist/src/platform/guest'),guard=new GuestRegionGuard(new Reflector());
 const ctx=name=>({getHandler:()=>GuestController.prototype[name],getClass:()=>GuestController});
 const at=(ip,fn)=>requestContext.run({ip,peerIp:ip,requestId:'t'},fn);
 const blocked=e=>e.getStatus?.()===403&&JSON.stringify(e.getResponse?.()).includes('GUEST_REGION_BLOCKED');
 for(const name of ['edit','start','session','hearts','translate','caption','content','review','editStatus'])if(GuestController.prototype[name]){
  assert.throws(()=>at('85.214.0.1',()=>guard.canActivate(ctx(name))),blocked,name);assert.equal(at('10.0.0.1',()=>guard.canActivate(ctx(name))),true,name);}
 for(const name of ['costumeLicenses','presetAccess','claimable','claim'])assert.equal(at('85.214.0.1',()=>guard.canActivate(ctx(name))),true,name);
 assert.throws(()=>guard.canActivate(ctx('edit')),blocked,'no request address: refused');
 const src=fs.readFileSync('src/platform/guest.ts','utf8');assert.match(src,/@Controller\('guest'\) @UseGuards\(GuestRegionGuard\)/);
 assert.match(fs.readFileSync('src/platform/media.controller.ts','utf8'),/@Post\('guest'\) @UseGuards\(GuestRegionGuard\)/,'guest photo upload');
 assert.equal((fs.readFileSync('src/platform/ai-photo.ts','utf8').match(/GuestRegionGuard|requireKoreanGuest/g)||[]).length,0,'member AI routes untouched');
});

test('the refusal message reads as a network problem and does not reveal the region rule',()=>{
 const r=require('../dist/src/platform/guest-region');
 assert.equal(r.GUEST_REGION_MESSAGE,'네트워크 연결이 원활하지 않아요. 연결 상태를 확인하고 다시 시도해 주세요.');
 assert.throws(()=>r.requireKoreanGuest('85.214.0.1'),e=>{const b=e.getResponse?.()??e.response;const t=JSON.stringify(b);return /GUEST_REGION_BLOCKED/.test(t)&&!/한국|Korea/.test(t);});
});
