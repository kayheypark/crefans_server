// 2026-11-23 user report: a third (non-prop) hand appeared, and mirror selfies showed one hand on the phone in the reflection but two
// outside. Every prompt carries the anatomy rule; requests with a shooting concept (lens) also carry the mirror-consistency rule.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {aiPhotoPrompt,ANATOMY_RULE,MIRROR_RULE}=require('../dist/src/platform/ai-photo');
test('every prompt keeps two hands; only lens requests add the mirror rule',()=>{
 const plain=aiPhotoPrompt('pose','photo','의자에 앉기');
 assert.ok(plain.includes(ANATOMY_RULE));assert.ok(!plain.includes(MIRROR_RULE));
 assert.match(ANATOMY_RULE,/exactly two arms and two hands/);
 const mirror=aiPhotoPrompt('lens','photo','거울 셀카');assert.ok(mirror.includes(ANATOMY_RULE)&&mirror.includes(MIRROR_RULE));
 const combined=aiPhotoPrompt('combined','cosplay','거울 셀카',['outfit','lens'],undefined,1);assert.ok(combined.includes(MIRROR_RULE));
 assert.match(MIRROR_RULE,/number of hands holding the phone, which hand holds it/);
 assert.ok(plain.indexOf(ANATOMY_RULE)<plain.indexOf('Do not add nudity'),'safety line stays last');
});
