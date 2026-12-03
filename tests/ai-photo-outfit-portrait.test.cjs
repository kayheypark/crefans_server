const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const {cropKnownPortraitReference,portraitCatalogPrompt}=require('../dist/src/platform/ai-photo-outfit-portrait');
const generic='의상 참조 사진 1의 코디를 적용해줘.';
const full=generic+' '+"어깨끈 없는 스트랩리스 드레스야. 양쪽 어깨 위는 완전히 드러내고 원본 옷의 끈이나 투명 끈도 남기지 마. 좁고 납작한 빨간 셔링 밴드는 어깨 아래 위팔에만 둘러줘. 흰 퍼는 가슴 위쪽 네크라인에만 둘러줘. 몸판은 중앙에 세로 절개선이 있는 레드 벨벳이고, 허리 앞중심이 V자로 내려와 같은 색 치마와 직접 이어져. 허리띠·흰 허리 퍼·흰 세로선은 없어. 치마에는 넓게 퍼지는 빨간 벨벳 2단 프릴과 밑단에 살짝 보이는 버건디 튤을 유지해줘. 흰 테두리 빨간 토끼 귀 사이에는 작은 금색 선물과 초록·빨강 장식이 있어. 다리가 보이는 범위에만 무릎 아래 검정 레이스업 롱부츠를 적용해줘. 원본의 얼굴·머리색·포즈·구도·배경을 유지해줘.";
const female='생성 인물을 성인 여성으로 바꿔줘.';
test('reviewed close portrait reference is exactly the upper region of the expected catalog image',async()=>{
 const ref=fs.readFileSync(path.join(__dirname,'../src/platform/ai-photo-costumes/christmas-karina-santa-girl-v2.webp'));
 const out=await cropKnownPortraitReference(ref,'a4c6e2');
 const {width,height,format}=await sharp(out).metadata();
 assert.deepEqual({width,height,format},{width:352,height:433,format:'webp'});
 const expected=await sharp(ref).extract({left:240,top:0,width:352,height:433}).raw().toBuffer();
 assert.deepEqual(await sharp(out).raw().toBuffer(),expected);
 assert.equal(await cropKnownPortraitReference(ref,'abcdef'),null);
 assert.equal(await cropKnownPortraitReference(Buffer.from('new catalog image'),'a4c6e2'),null);
});
test('only default catalogue text is eligible, preserving the exact selected gender line',()=>{
 assert.equal(portraitCatalogPrompt(' '+generic+' ','123abc'),generic);
 for(const gender of ['female','male']){
  const line=gender==='female'?female:'생성 인물을 성인 남성으로 바꿔줘.';
  const actual=portraitCatalogPrompt(full+'\n'+line,'a4c6e2',gender);
  assert.ok(actual.endsWith('\n'+line));assert.match(actual,/넓은 흰 퍼 네크라인/);assert.doesNotMatch(actual,/치마|부츠/);
 }
 assert.ok(portraitCatalogPrompt(full,'a4c6e2'));
 for(const [prompt,id,gender] of [[full+' 전신으로','a4c6e2'],[full,'f00baa'],[full+'\n'+female,'a4c6e2','male'],[generic+'\n가까이 찍어줘.','a4c6e2'],[generic+'\n'+female,'a4c6e2']]){
  assert.equal(portraitCatalogPrompt(prompt,id,gender),undefined);
 }
});
