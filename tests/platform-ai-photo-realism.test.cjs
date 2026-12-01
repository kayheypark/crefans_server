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

test('precise edits use source proportions even with costume and makeup references',()=>{
 const {PRO_SEEDREAM_MODEL,DEFAULT_SEEDREAM_MODEL,FLASH_SEEDREAM_MODEL}=require('../dist/src/platform/ai-photo-cost');
 for(const composite of [false,true]){
  const prompt=model=>aiPhotoPrompt('combined','cosplay','의상, 데일리 메이크업, 반가운 표정',['outfit','makeup','expression'],'female',1,false,composite,model);
  const precise=prompt(PRO_SEEDREAM_MODEL);
  assert.match(precise,/head width relative to the shoulders/);
  assert.match(precise,/unless the user explicitly requests a change to that aspect/);
  for(const model of [DEFAULT_SEEDREAM_MODEL,FLASH_SEEDREAM_MODEL])assert.doesNotMatch(prompt(model),/head width relative to the shoulders/);
 }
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
