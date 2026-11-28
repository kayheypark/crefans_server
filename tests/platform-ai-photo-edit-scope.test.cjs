const {test}=require('node:test'),assert=require('node:assert/strict');
const {aiPhotoPrompt}=require('../dist/src/platform/ai-photo');
test('object-only continuation does not force the pose category to change the pose',()=>{
 const prompt=aiPhotoPrompt('pose','photo','사진의 총만 제거해 줘.');
 assert.doesNotMatch(prompt,/Change only the person's pose and body position/);
 assert.match(prompt,/Change pose and body position only when explicitly requested/);
 assert.match(prompt,/For object removal, remove only the requested object/);
 assert.match(prompt,/do not reposition the person, change their stance, or re-stage the scene/);
 assert.match(prompt,/Requested change: 사진의 총만 제거해 줘\./);
});
test('explicit pose and combined requests retain their requested changes under the scope rule',()=>{
 for(const [kind,kinds,request] of [['pose',['pose'],'양팔을 들어 올려 줘.'],['combined',['pose','background'],'총을 제거하고 양팔을 들어 올리고 배경을 바다로 바꿔 줘.']]){
  const prompt=aiPhotoPrompt(kind,'photo',request,kinds);
  assert.ok(prompt.includes('Requested change: '+request));assert.match(prompt,/unless the request explicitly changes that aspect/);
  if(kind==='combined'){assert.match(prompt,/Background: change the requested surroundings/);assert.match(prompt,/unless a pose change is explicitly requested, do not reposition/);}
 }
});
