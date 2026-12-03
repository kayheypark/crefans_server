require('reflect-metadata');
const test=require('node:test'),assert=require('node:assert/strict');
const {aiPhotoPrompt,PHOTO_REALISM_RULE,RATIO_SIZES,sizeFor}=require('../dist/src/platform/ai-photo');
test('realism is always in single, composite and reference edits and preserves intentional effects',()=>{
 for(const [kind,style,kinds] of [['pose','photo',['pose']],['skin','photo',['skin']],['outfit','cosplay',['outfit']],['combined','daily',['pose','background']]]){
  for(const guide of [true,false])for(const composite of [true,false]){
   const p=aiPhotoPrompt(kind,style,'의상과 광택 피부',[''+kinds[0],...kinds.slice(1)],undefined,1,guide,composite);
   assert.equal(p.split(PHOTO_REALISM_RULE).length-1,1);assert.match(p,/preserve explicitly requested cosmetic gloss, makeup, body paint/);assert.match(p,/unless an explicitly requested edit changes them/);assert.doesNotMatch(p,/studio-quality lighting/);
  }
 }
});
test('five output ratios double each dimension, 9:16 matches the verified sample',()=>{
 assert.deepEqual(RATIO_SIZES,{'1:1':'2048x2048','4:5':'2048x2560','3:4':'1920x2560','9:16':'1728x3072','16:9':'3072x1728'});
 for(const [ratio,size] of Object.entries(RATIO_SIZES)){const [rw,rh]=ratio.split(':').map(Number),[w,h]=size.split('x').map(Number);assert.equal(w/h,rw/rh);assert.ok(w*h>=4194304&&w*h<=5308416);}
});
test('original ratio targets about 5.3MP and keeps portrait, landscape and extreme dimensions bounded',()=>{
 assert.equal(sizeFor(864,1536),'1728x3072');assert.equal(sizeFor(1536,864),'3072x1728');assert.equal(sizeFor(600,900),'1881x2822');
 for(const [w,h] of [[600,900],[900,600],[1,16],[16,1],[10,10000],[10000,10]]){const [ow,oh]=sizeFor(w,h).split('x').map(Number);assert.ok(ow>0&&oh>0&&ow<=4096&&oh<=4096);assert.ok(Math.abs(ow/oh-Math.max(1/16,Math.min(16,w/h)))<.01);}
});

test('guest AI watermark preserves the high-resolution photo instead of shrinking to 2560',async()=>{
 const sharp=require('sharp'),{watermarkSiteImage}=require('../dist/src/platform/media-watermark-render');
 const input=await sharp({create:{width:1728,height:3072,channels:3,background:'#aaa'}}).png().toBuffer();const result=await watermarkSiteImage(input),m=await sharp(result).metadata();assert.equal(m.width,1728);assert.equal(m.height,3072);
});

test('an outfit alone keeps the original chest-up crop on every tier and costume reference path',()=>{
 const {PRO_SEEDREAM_MODEL,DEFAULT_SEEDREAM_MODEL,FLASH_SEEDREAM_MODEL}=require('../dist/src/platform/ai-photo-cost');
 for(const model of [DEFAULT_SEEDREAM_MODEL,FLASH_SEEDREAM_MODEL,PRO_SEEDREAM_MODEL]){
  for(const [guide,composite] of [[false,false],[true,false],[false,true]]){
   const p=aiPhotoPrompt('outfit','cosplay','카리나 산타걸 의상만 입혀줘',['outfit'],'female',1,guide,composite,model);
   assert.match(p,/same body landmarks at the image edges/);
   assert.match(p,/cropped at the upper chest must still end at the upper chest/);
   assert.match(p,/leave the waist, skirt hem, thighs and shoes outside that crop/);
   assert.doesNotMatch(p,/apply the requested complete costume|unless a framing or pose change/);
  }
 }
});

test('changing pose alone retains framing; an explicit wide shot scales the whole person',()=>{
 for(const [kinds,request] of [[['outfit','pose'],'양팔을 올린 전신 포즈로 바꿔줘'],[['outfit','camera'],'머리부터 발끝까지 잘리지 않는 전신 구도로 바꿔줘']]){
  const p=aiPhotoPrompt('combined','cosplay',request,kinds,'female',1,false,false);
  assert.ok(p.includes('Requested change: '+request));
  assert.match(p,/A pose or costume change alone keeps that framing/);
  assert.match(p,/full-length shot is explicitly requested, move the camera back and scale the entire person together/);
 }
 const {PRO_SEEDREAM_MODEL}=require('../dist/src/platform/ai-photo-cost');
 const makeup=aiPhotoPrompt('makeup','photo','데일리 메이크업',['makeup'],undefined,0,false,false,PRO_SEEDREAM_MODEL);
 assert.match(makeup,/head width relative to the shoulders/);
 assert.doesNotMatch(makeup,/skirt hem/);
});

test('idol outfit and pose fit the original visible torso on mannequin and composite paths',()=>{
 for(const composite of [false,true]){
  const render=kinds=>aiPhotoPrompt('combined','cosplay','아이돌 의상과 포즈',kinds,'female',1,false,composite);
  assert.match(render(['outfit','pose']),/Preserve the visible chest volume, torso depth/);
  assert.match(render(['outfit','pose']),/without flattening or enlarging the chest/);
  assert.match(render(['outfit','pose','body']),/Change only a proportion explicitly requested/);
  assert.doesNotMatch(render(['pose','makeup']),/Fit the garment to the person/);
 }
});
