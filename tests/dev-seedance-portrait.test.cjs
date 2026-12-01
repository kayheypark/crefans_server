const test=require('node:test');
const assert=require('node:assert/strict');
const {portraitAllowed,beginPortrait,preparePortrait,verifiedPortraitUri,portraitSource}=require('../dist/src/platform/dev-portrait');
test('test account, provider result and matching active asset are required',async t=>{
 Object.assign(process.env,{DEV_SEEDANCE_TEST_EMAIL:'qa@example.test',DEV_SEEDANCE_PROJECT:'crefans-seedance-dev',BYTEPLUS_ACCESS_KEY_ID:'mock',BYTEPLUS_SECRET_ACCESS_KEY:'mock'});
 let sourceURL,active=false;
 t.mock.method(global,'fetch',async (url,opts)=>{
  const action=new URL(url).searchParams.get('Action'),body=JSON.parse(opts.body);
  assert.equal(body.ProjectName,'crefans-seedance-dev');
  if(action==='CreateAsset')sourceURL=new URL(body.URL);
  const results={CreateVisualValidateSession:{H5Link:'https://www.byteplus.com/verify',BytedToken:'opaque'},GetVisualValidateResult:{GroupId:'group-mock'},CreateAsset:{Id:'asset-mock'},GetAsset:{Status:active?'Active':'Processing'}};
  return Response.json({Result:results[action]});
 });
 await assert.rejects(beginPortrait('other'));
 assert.equal(portraitAllowed({sub:'other',email:'other@example.test'}),false);
 assert.equal(portraitAllowed({sub:'tester',email:'qa@example.test'}),true);
 await beginPortrait('tester');
 assert.equal((await preparePortrait('tester','photo')).ready,false);
 const grant=sourceURL.pathname.split('/').at(-1);
 assert.deepEqual(portraitSource(grant),{sub:'tester',id:'photo'});
 assert.throws(()=>portraitSource('invalid'));
 assert.throws(()=>verifiedPortraitUri('tester','photo'));
 active=true;
 assert.equal((await preparePortrait('tester','photo')).ready,true);
 assert.throws(()=>portraitSource(grant));
 assert.throws(()=>verifiedPortraitUri('tester','other-photo'));
 assert.throws(()=>verifiedPortraitUri('other','photo'));
 assert.equal(verifiedPortraitUri('tester','photo'),'asset://asset-mock');
});
