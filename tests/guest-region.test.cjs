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
test('guest edit refuses a non-Korean address with GUEST_REGION_BLOCKED before any work; members are not checked',()=>{
 assert.throws(()=>requireKoreanGuest('85.214.0.1'),e=>e.getStatus?.()===403&&e.getResponse?.().code==='GUEST_REGION_BLOCKED'||String(JSON.stringify(e.getResponse?.())).includes('GUEST_REGION_BLOCKED'));
 const src=fs.readFileSync('src/platform/guest.ts','utf8'),line=src.split('\n').find(l=>l.includes("edit(@Req() req:any,@Body() body:any,@UploadedFile() mask:any)"));
 const at=line.indexOf('requireKoreanGuest(requestContext.getStore()?.ip)');assert.ok(at>=0&&at<line.indexOf('this.photos.'),'checked before the edit starts');
 assert.equal((fs.readFileSync('src/platform/ai-photo.ts','utf8').match(/requireKoreanGuest/g)||[]).length,0,'member edit path untouched');
});
