const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {AiPhotoService}=require('../dist/src/platform/ai-photo');

test('video requests route by resolution and reject unsupported sizes before inference',async()=>{
 const source=await sharp({create:{width:16,height:16,channels:3,background:'white'}}).png().toBuffer();
 const calls=[];
 const service={service:{db:{media:{findMany:async()=>[{metadata:{generationSeconds:30}},{metadata:{generationSeconds:60}}]}}},source:async()=>source,videoKey:()=>{},limiter:{limit:async()=>{}},flagged:async()=>false,
  videoApi:async(path,body)=>{calls.push(body);return {id:'test'};},videoSignature:()=>'signature'};
 const create=size=>AiPhotoService.prototype.createVideo.call(service,'member',{size,seconds:8,selfPhotoConfirmed:true,sourceId:'image',action:'wave'});
 for(const size of [480,720,1080])assert.equal((await create(size)).averageSeconds,45);
 await assert.rejects(create(2160));
 assert.deepEqual(calls.map(body=>[body.resolution,body.model]),[
  ['480p','dreamina-seedance-2-0-mini-260615'],['720p','dreamina-seedance-2-0-mini-260615'],['1080p','dreamina-seedance-2-0-260128']]);
});

test('development AI videos require verified portrait for members and guests',async t=>{
 const old=process.env.DEV_SEEDANCE_PROJECT;
 process.env.DEV_SEEDANCE_PROJECT='crefans-seedance-dev';
 try{
  const input={size:480,seconds:4,selfPhotoConfirmed:true,sourceId:'source',action:'wave'};
  for(const guest of [false,true]){
   await assert.rejects(AiPhotoService.prototype.createVideo.call({},'qa',input,guest),e=>e.getStatus()===403);
  }
 }finally{if(old===undefined)delete process.env.DEV_SEEDANCE_PROJECT;else process.env.DEV_SEEDANCE_PROJECT=old;}
});

test('all person and camera presets reach the video request, including legacy selections',async()=>{
 const {videoActions,videoCameras}=require('../dist/src/platform/video-presets');
 const source=await sharp({create:{width:16,height:16,channels:3,background:'white'}}).png().toBuffer();
 let text;
 const service={service:{db:{media:{findMany:async()=>[]}}},source:async()=>source,videoKey:()=>{},limiter:{limit:async()=>{}},flagged:async()=>false,
  videoApi:async(_,body)=>{text=body.content[0].text;return {id:'test'};},videoSignature:()=>'signature'};
 const create=settings=>AiPhotoService.prototype.createVideo.call(service,'member',{size:480,seconds:4,selfPhotoConfirmed:true,sourceId:'image',...settings});
 assert.equal(videoActions.size,9);
 assert.equal(videoCameras.size,14);
 assert.deepEqual([...videoCameras.keys()].slice(0,3),['selfie-front','selfie-rear','photographer']);
 for(const [action,movement] of videoActions){
  for(const [camera,framing] of videoCameras){
   await create({action,camera});
   assert.ok(text.includes(movement)&&text.includes(framing));
  }
 }
 for(const motion of ['wave','clap','zoom','slide','pull'])await create({motion});
 for(const settings of [{action:'unknown'},{camera:'unknown'},{camera:'fixed'},{camera:'original'},{motion:'wave',action:'wave'}])await assert.rejects(create(settings),e=>e.getStatus()===400);
});
