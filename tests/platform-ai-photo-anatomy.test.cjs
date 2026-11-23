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
// 2026-11-23 user report: a stadium broadcast-camera photo was distorted to fit every costume prop.
test('costume rule lets props that do not fit the scene go on the floor or be left out',()=>{
 const {COSTUME_DETAIL_RULE}=require('../dist/src/platform/ai-photo');
 assert.match(COSTUME_DETAIL_RULE,/place it naturally nearby, such as on the floor or a seat, or leave it out/);
 assert.match(COSTUME_DETAIL_RULE,/Never bend the body, add hands or distort the scene to show a prop/);
 const p=aiPhotoPrompt('outfit','cosplay','의상',['outfit'],undefined,1);assert.ok(p.includes(COSTUME_DETAIL_RULE));
});
