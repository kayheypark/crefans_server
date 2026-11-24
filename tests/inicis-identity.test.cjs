const {test} = require('node:test');
const assert = require('node:assert/strict');
const {lookupInicisIdentity} = require('../src/platform/inicis-identity');
const config = {get: key => ({PORTONE_IDENTITY_STORE_ID:'store-fixture', PORTONE_IDENTITY_CHANNEL_KEY:'channel-fixture', PORTONE_API_SECRET:'fixture'})[key]};

test('only matching live verified records yield identity and exact Korean birthday age', async t => {
  const record = {id:'fixture',status:'VERIFIED',channel:{type:'LIVE',pgProvider:'INICIS_UNIFIED',key:'channel-fixture'},verifiedCustomer:{name:'테스트',ci:'fixture-ci',birthDate:'2007-11-25'}};
  let response = record;
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url.href,'https://api.portone.io/identity-verifications/fixture?storeId=store-fixture');
    assert.equal(options.headers.Authorization,'PortOne fixture');
    return {ok:true,json:async()=>response};
  });
  const lookup = instant => lookupInicisIdentity(config,'fixture',new Date(instant));
  assert.equal((await lookup('2026-11-24T14:59:59Z')).adultVerified,false);
  assert.equal((await lookup('2026-11-24T15:00:00Z')).adultVerified,true);
  for(const patch of [{id:'different'}, {status:'READY'}, ...[{key:'other'},{pgProvider:'OTHER'},{type:'TEST'}].map(change=>({channel:{...record.channel,...change}})), ...[{ci:''},{birthDate:'2007-02-31'}].map(change=>({verifiedCustomer:{...record.verifiedCustomer,...change}}))]){
    response = {...record,...patch};
    await assert.rejects(lookup('2026-11-24T15:00:00Z'), error=>error.getStatus()===403);
  }
});
