const {test}=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const detector=require('../dist/src/platform/ai-photo-framing');
const {restoreOutfitPortrait}=require('../dist/src/platform/ai-photo-framing-output');

const source={cx:0.55,cy:0.40,width:0.60,height:0.30};
const moved={cx:0.45,cy:0.25,width:0.30,height:0.15};
const single=face=>({status:'single',face,closePortrait:false});
const width=480,height=960;

// A red patch at the detected face and a green band at the hem mark their pixel locations.
async function example(face){
 const patch=Buffer.from([255,0,0]);
 return sharp({create:{width,height,channels:3,background:'#222'}}).composite([
  {input:await sharp(patch,{raw:{width:1,height:1,channels:3}}).resize(21,21).png().toBuffer(),left:Math.round(face.cx*width)-10,top:Math.round(face.cy*height)-10},
  {input:await sharp({create:{width,height:64,channels:3,background:'#00ff00'}}).png().toBuffer(),left:0,top:height-64},
 ]).png().toBuffer();
}
async function rgb(bytes,x,y){
 const result=await sharp(bytes).extract({left:x,top:y,width:1,height:1}).removeAlpha().raw().toBuffer();
 return [...result];
}

test('outfit pullback restores the source face anchor, removes the visible hem and preserves pixel dimensions',async t=>{
 t.mock.method(detector,'measurePhotoFaces',async()=>single(moved));
 const input=await example(moved),result=await restoreOutfitPortrait(input,source);
 const meta=await sharp(result).metadata();
 assert.deepEqual([meta.width,meta.height],[width,height]);
 assert.deepEqual(await rgb(result,Math.round(source.cx*width),Math.round(source.cy*height)),[255,0,0]);
 assert.deepEqual(await rgb(result,1,height-8),[34,34,34]);
});

test('crop respects image edges when the requested placement goes beyond the available frame',async t=>{
 const edge={...moved,cx:0.20,cy:0.08};
 t.mock.method(detector,'measurePhotoFaces',async()=>single(edge));
 const result=await restoreOutfitPortrait(await example(edge),source);
 // Both offsets clamp to zero, making the face land at twice its previous coordinates.
 assert.deepEqual(await rgb(result,Math.round(edge.cx*width)*2,Math.round(edge.cy*height)*2),[255,0,0]);
});

test('ambiguous faces, inconsistent scales, mild drift and detector failures return the exact original buffer',async t=>{
 const input=await example(moved);
 const mark=t.mock.method(detector,'measurePhotoFaces');
 for(const value of [{status:'none'},{status:'multiple'},{status:'unavailable'},single(source),single({...moved,width:source.width*0.85,height:source.height*0.85}),single({...moved,height:0.06}),single({...moved,width:NaN}),single({...moved,cx:0.02})]){
  mark.mock.mockImplementation(async()=>value);
  assert.equal(await restoreOutfitPortrait(input,source),input);
 }
 mark.mock.mockImplementation(async()=>{throw Error('unavailable');});
 assert.equal(await restoreOutfitPortrait(input,source),input);
 mark.mock.resetCalls();
 assert.equal(await restoreOutfitPortrait(input,{...source,cy:Infinity}),input);
 assert.equal(mark.mock.callCount(),0);
});

test('low-resolution crops fall back without upscaling a tiny face patch',async t=>{
 t.mock.method(detector,'measurePhotoFaces',async()=>single(moved));
 const input=await sharp({create:{width:200,height:400,channels:3,background:'#333'}}).png().toBuffer();
 assert.equal(await restoreOutfitPortrait(input,source),input);
});
