require('reflect-metadata');
// 2026-12-11 보안점검: 잘못된 JSON 요청에 body-parser 원문 문구를 돌려주지 않고(추가 발견 2), 로그인 쿠키는 모두 HttpOnly(5번).
const {test}=require('node:test'),assert=require('node:assert/strict');
const {NestFactory}=require('@nestjs/core'),{Module,Controller,Post,Body}=require('@nestjs/common');
const {PlatformExceptionFilter,EnvelopeInterceptor}=require('../dist/src/platform/http');
class Echo{echo(body){return{received:!!body};}}
Body()(Echo.prototype,'echo',0);Post('echo')(Echo.prototype,'echo',Object.getOwnPropertyDescriptor(Echo.prototype,'echo'));Controller()(Echo);
class M{};Module({controllers:[Echo]})(M);
test('malformed JSON gets a generic 400 message, valid JSON still works',async()=>{
 const app=await NestFactory.create(M,{logger:false,bodyParser:true,rawBody:true});
 app.useGlobalInterceptors(new EnvelopeInterceptor());app.useGlobalFilters(new PlatformExceptionFilter());
 await app.listen(0,'127.0.0.1');const url=`http://127.0.0.1:${app.getHttpServer().address().port}/echo`;
 try{
  const post=body=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body}).then(async r=>({status:r.status,json:await r.json()}));
  const bad=await post('{x');
  assert.equal(bad.status,400);assert.equal(bad.json.errorCode,'INVALID_INPUT');
  assert.equal(bad.json.errorMessage,'요청 형식이 올바르지 않습니다.');
  assert.doesNotMatch(JSON.stringify(bad.json),/JSON|position|property|token/i);
  const good=await post('{"a":1}');assert.equal(good.status,201);assert.deepEqual(good.json.data,{received:true});
 }finally{await app.close();}
});
// 보안점검 5번: 로그인·갱신 쿠키 세 개 모두 HttpOnly(id_token 포함).
test('setAuthCookies marks access, id and refresh tokens HttpOnly',()=>{
 const {setAuthCookies}=require('../dist/src/auth/utils/cookie.util');const set={};
 setAuthCookies({cookie:(name,value,options)=>{set[name]=options;}},{accessToken:'a',idToken:'i',refreshToken:'r'});
 assert.deepEqual(Object.keys(set).sort(),['access_token','id_token','refresh_token']);
 for(const name of Object.keys(set))assert.equal(set[name].httpOnly,true,name);
});
