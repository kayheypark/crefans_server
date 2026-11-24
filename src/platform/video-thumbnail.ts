import {spawn} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {join} from 'node:path';
import type {Readable} from 'node:stream';
import {reject} from './http';
import {managedMediaKey,PlatformMediaStorage} from './media-storage';

type Video={id:string;file_name:string;s3_upload_key:string;mime_type:string;type:string};
const inputLimit=16*1024*1024,outputLimit=256*1024,ttl=5*60_000;
const cache=new Map<string,{image:Buffer;expires:number}>();
const pending=new Map<string,Promise<Buffer>>();
const waiters:(()=>void)[]=[];
let active=0;

async function extract(video:Video,storage:PlatformMediaStorage,root:string){
 const abort=new AbortController();
 const timeout=setTimeout(()=>abort.abort(),8000);
 let input:Readable|undefined;
 try{
  if(managedMediaKey(video.s3_upload_key)&&video.s3_upload_key===`platform/${video.id}`){
   input=(await storage.read(video.s3_upload_key,{range:`bytes=0-${inputLimit-1}`,signal:abort.signal})).Body as Readable;
  }else if(video.s3_upload_key===`local/${video.id}`&&video.file_name===video.id){
   input=createReadStream(join(root,video.id),{end:inputLimit-1,signal:abort.signal});
  }
  if(!input)throw new Error('Invalid thumbnail input');
  const stream=input;
  const format=video.mime_type==='video/webm'?'matroska':'mov';
  return await new Promise<Buffer>((resolve,reject)=>{
   const ffmpeg=spawn(process.env.FFMPEG_PATH||'ffmpeg',[
    '-nostdin','-hide_banner','-loglevel','error','-threads','1','-filter_threads','1',
    '-protocol_whitelist','pipe','-f',format,'-i','pipe:0','-map','0:v:0',
    '-vf','scale=360:360:force_original_aspect_ratio=decrease,thumbnail=5',
    '-frames:v','1','-c:v','mjpeg','-threads','1','-f','image2pipe','pipe:1',
   ],{signal:abort.signal,killSignal:'SIGKILL',stdio:['pipe','pipe','ignore']});
   const chunks:Buffer[]=[];let bytes=0;
   ffmpeg.stdin.on('error',()=>{}); // The decoder stops reading when its single frame is ready.
   stream.on('error',reject);
   ffmpeg.on('error',reject);
   ffmpeg.stdout.on('data',(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>outputLimit){abort.abort();return;}chunks.push(chunk);});
   ffmpeg.on('close',code=>{if(code===0&&bytes>0&&bytes<=outputLimit)resolve(Buffer.concat(chunks));else reject(new Error('No thumbnail frame'));});
   stream.pipe(ffmpeg.stdin);
  });
 }finally{
  clearTimeout(timeout);
  abort.abort();
  input?.destroy();
 }
}

/** Call only after checking access to this exact completed video. */
export async function videoThumbnail(video:Video,storage:PlatformMediaStorage,root:string){
 if(video.type!=='VIDEO')reject(404,'MEDIA_NOT_FOUND','동영상을 찾을 수 없습니다.');
 const cached=cache.get(video.id);
 if(cached&&cached.expires>Date.now())return cached.image;
 const existing=pending.get(video.id);
 if(existing)return existing;
 if(waiters.length>=64)reject(503,'THUMBNAIL_BUSY','잠시 후 다시 시도해주세요.');
 const job=(async()=>{
  if(active>=4)await new Promise<void>(resolve=>waiters.push(resolve));
  else active++;
  try{
   const image=await extract(video,storage,root);
   cache.delete(video.id);
   if(cache.size>=128)cache.delete(cache.keys().next().value!);
   cache.set(video.id,{image,expires:Date.now()+ttl});
   return image;
  }catch{
   reject(404,'THUMBNAIL_UNAVAILABLE','동영상 썸네일을 불러오지 못했습니다.');
  }finally{
   pending.delete(video.id);
   const next=waiters.shift();
   if(next)next();else active--;
  }
 })();
 pending.set(video.id,job);
 return job;
}
