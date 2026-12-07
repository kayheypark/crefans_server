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
// 2026-12-06 user decision (업로드 관리 사진이 늦게 뜸) → 2026-12-07 ("업로드 시 썸네일 같이 생성"): the thumbnail is made once — at
// upload (media.controller) or, for older uploads, on the first view — and kept in media storage next to the original, so a
// deploy no longer throws it away. The controller still checks operator, owner and deletion before every lookup.
export const THUMB_CONCURRENCY=4;
/** The admin thumbnail of an image: 360px inside, WebP. */
export const renderThumbnail=(input?:Buffer)=>(input?sharp(input,{limitInputPixels:64000000}):sharp({limitInputPixels:64000000})).rotate().resize(360,360,{fit:'inside',withoutEnlargement:true}).webp({quality:72});
type ThumbStorage=Pick<PlatformMediaStorage,'read'|'readThumbnail'|'putThumbnail'>;
export function clearThumbnailCache(){cache.clear();}

// The controller verifies the operator, owner and deletion status before every lookup.
export async function adminPhotoThumbnail(media:Media,storage:ThumbStorage,root:string){
 const key=media.id, cached=cache.get(key);
 if(cached && cached.expires>Date.now())return cached.image;
 const existing=pending.get(key);
 if(existing)return existing;
 if(waiting.length>=96)reject(503,'THUMBNAIL_BUSY','잠시 후 다시 시도해주세요.');
 const job=(async()=>{
  const saved=await storage.readThumbnail(key);
  if(saved){if(cache.size>=128)cache.delete(cache.keys().next().value!);cache.set(key,{image:saved,expires:Date.now()+300000});return saved;}
  if(active>=THUMB_CONCURRENCY)await new Promise<void>(resolve=>waiting.push(resolve));
  else active++;
  try{
   const signal=AbortSignal.timeout(20000);
   let input:Readable;
   if(managedMediaKey(media.s3_upload_key)){
    input=(await storage.read(media.s3_upload_key,{signal})).Body as Readable;
   }else if(media.s3_upload_key.startsWith('local/') && basename(media.file_name)===media.file_name){
    input=createReadStream(join(root,media.file_name));
   }else return reject(404,'MEDIA_NOT_FOUND','사진을 찾을 수 없어요.');
   const resize=renderThumbnail();
   const [,image]=await Promise.all([pipeline(input,resize,{signal}),resize.toBuffer()]);
   cache.delete(key);
   if(cache.size>=128)cache.delete(cache.keys().next().value!);
   cache.set(key,{image,expires:Date.now()+300000});
   await storage.putThumbnail(key,image).catch(()=>undefined);
   return image;
  }finally{
   const next=waiting.shift();
   if(next)next();else active--;
  }
 })();
 pending.set(key,job);
 try{return await job;}finally{pending.delete(key);}
}
