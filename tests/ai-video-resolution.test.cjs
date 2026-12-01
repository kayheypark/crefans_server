const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {AiPhotoService}=require('../dist/src/platform/ai-photo');

test('video requests route by resolution and reject unsupported sizes before inference',async()=>{
 const source=await sharp({create:{width:16,height:16,channels:3,background:'white'}}).png().toBuffer();
 const calls=[];
 const service={source:async()=>source,videoKey:()=>{},limiter:{limit:async()=>{}},flagged:async()=>false,
  videoApi:async(path,body)=>{calls.push(body);return {id:'test'};},videoSignature:()=>'signature'};
 const create=size=>AiPhotoService.prototype.createVideo.call(service,'member',{size,seconds:8,selfPhotoConfirmed:true,sourceId:'image',action:'wave'});
 for(const size of [480,720,1080])await create(size);
 await assert.rejects(create(2160));
 assert.deepEqual(calls.map(body=>[body.resolution,body.model]),[
  ['480p','dreamina-seedance-2-0-mini-260615'],['720p','dreamina-seedance-2-0-mini-260615'],['1080p','dreamina-seedance-2-0-260128']]);
});
