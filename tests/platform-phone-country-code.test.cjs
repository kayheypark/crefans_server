// 2026-11-23: autofill can send '+8210…'; the server treats it as the same 010 number (no DB needed).
const {test}=require('node:test'),assert=require('node:assert/strict');
const {normalizePhone}=require('../dist/src/platform/phone-verification');
test('normalizePhone accepts the +82 form and still rejects non-mobile numbers',()=>{
 assert.equal(normalizePhone('+821044679801'),'01044679801');
 assert.equal(normalizePhone('82 10 4467 9801'),'01044679801');
 assert.equal(normalizePhone('010-4467-9801'),'01044679801');
 assert.throws(()=>normalizePhone('+8221234567'));assert.throws(()=>normalizePhone('01144679801'));
});
