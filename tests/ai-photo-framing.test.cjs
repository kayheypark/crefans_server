const {test}=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const sharp=require('sharp');
const {measurePhotoFaces}=require('../dist/src/platform/ai-photo-framing');

const model=join(__dirname,'../dist/src/platform/ai-photo-composite-bases/0f6e0c65d5add56ecbf847ad62ec4f1fb8feeb08186ddd2aea1ba0631598049e.webp');

async function portrait(){
 const {width,height}=await sharp(model).metadata();
 return sharp(model).extract({left:Math.round(width*.36),top:Math.round(height*.035),
  width:Math.round(width*.27),height:Math.round(height*.275)}).resize(180,240,{fit:'contain'}).png().toBuffer();
}

test('frontal crop is close only when the face and bottom of the frame support it',async()=>{
 const full=await measurePhotoFaces(await sharp(model).png().toBuffer());
 assert.equal(full.status,'single');
 assert.equal(full.closePortrait,false);
 const zoom=await measurePhotoFaces(await portrait());
 assert.equal(zoom.status,'single');
 assert.equal(zoom.closePortrait,true);
 assert.ok(zoom.face.width>.4&&zoom.face.height>.27);
 for(const n of Object.values(zoom.face))assert.ok(n>=0&&n<=1);
});

test('two synthetic faces are ambiguous and a plain image has no face',async()=>{
 const head=await portrait();
 const wide=await sharp({create:{width:360,height:240,channels:3,background:'white'}})
  .composite([{input:head,left:0,top:0},{input:head,left:180,top:0}]).png().toBuffer();
 assert.deepEqual(await measurePhotoFaces(wide),{status:'multiple'});
 const blank=await sharp({create:{width:200,height:320,channels:3,background:'white'}}).png().toBuffer();
 assert.deepEqual(await measurePhotoFaces(blank),{status:'none'});
});

test('an unreadable photo leaves the existing generation path available',async()=>{
 assert.deepEqual(await measurePhotoFaces(Buffer.from('invalid image')),{status:'unavailable'});
});
