import {basename, join} from 'node:path';
import {createReadStream} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {Media} from '@prisma/client';
import {managedMediaKey, PlatformMediaStorage} from './media-storage';
import {reject} from './http';

const sharp:typeof import('sharp').default=require('sharp');
const cache=new Map<string,{expires:number,image:Buffer}>();
const pending=new Map<string,Promise<Buffer>>();
const waiting:Array<()=>void>=[];
let active=0;

// The controller verifies the operator, owner and deletion status before every lookup.
export async function adminPhotoThumbnail(media:Media,storage:PlatformMediaStorage,root:string){
 const key=media.id, cached=cache.get(key);
 if(cached && cached.expires>Date.now())return cached.image;
 const existing=pending.get(key);
 if(existing)return existing;
 if(waiting.length>=96)reject(503,'THUMBNAIL_BUSY','잠시 후 다시 시도해주세요.');
 const job=(async()=>{
  if(active>=2)await new Promise<void>(resolve=>waiting.push(resolve));
  else active++;
  try{
   const signal=AbortSignal.timeout(20000);
   let input:Readable;
   if(managedMediaKey(media.s3_upload_key)){
    input=(await storage.read(media.s3_upload_key,{signal})).Body as Readable;
   }else if(media.s3_upload_key.startsWith('local/') && basename(media.file_name)===media.file_name){
    input=createReadStream(join(root,media.file_name));
   }else return reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
   const resize=sharp({limitInputPixels:64000000}).rotate().resize(360,360,{fit:'inside',withoutEnlargement:true}).webp({quality:72});
   const [,image]=await Promise.all([pipeline(input,resize,{signal}),resize.toBuffer()]);
   cache.delete(key);
   if(cache.size>=128)cache.delete(cache.keys().next().value!);
   cache.set(key,{image,expires:Date.now()+300000});
   return image;
  }finally{
   const next=waiting.shift();
   if(next)next();else active--;
  }
 })();
 pending.set(key,job);
 try{return await job;}finally{pending.delete(key);}
}
