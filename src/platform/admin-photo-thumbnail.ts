import {basename, join} from 'node:path';
import {createReadStream} from 'node:fs';
import {mkdir, readFile, readdir, rename, stat, unlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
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
// 2026-12-06 user decision (업로드 관리 사진이 늦게 뜸 → "썸네일 저장+캐시"): a made thumbnail is kept on the container's own disk
// (not the upload volume) for 7 days, so the next view skips the multi-MB original download and resize. A deploy or restart
// clears it; the controller still checks operator, owner and deletion before every lookup, so a deleted photo is never served.
export const THUMB_CONCURRENCY=4,THUMB_DISK_MS=7*86400000;
let diskDir=join(tmpdir(),'crefans-admin-thumbs'),writes=0;
export function setThumbnailDiskDir(dir:string){diskDir=dir;cache.clear();}
const diskFile=(id:string)=>/^[A-Za-z0-9-]{1,64}$/.test(id)?join(diskDir,id+'.webp'):null;
async function fromDisk(id:string){
 const file=diskFile(id);if(!file)return null;
 try{const s=await stat(file);if(Date.now()-s.mtimeMs>THUMB_DISK_MS){await unlink(file).catch(()=>undefined);return null;}return await readFile(file);}catch{return null;}
}
async function toDisk(id:string,image:Buffer){
 const file=diskFile(id);if(!file)return;
 try{await mkdir(diskDir,{recursive:true,mode:0o700});const temp=file+'.'+process.pid+'.tmp';await writeFile(temp,image,{mode:0o600});await rename(temp,file);}catch{return;}
 if(++writes%200===0)void pruneDisk();
}
export async function pruneDisk(){
 try{for(const name of await readdir(diskDir)){const file=join(diskDir,name);const s=await stat(file).catch(()=>null);if(s&&Date.now()-s.mtimeMs>THUMB_DISK_MS)await unlink(file).catch(()=>undefined);}}catch{/* cache only */}
}

// The controller verifies the operator, owner and deletion status before every lookup.
export async function adminPhotoThumbnail(media:Media,storage:PlatformMediaStorage,root:string){
 const key=media.id, cached=cache.get(key);
 if(cached && cached.expires>Date.now())return cached.image;
 const existing=pending.get(key);
 if(existing)return existing;
 if(waiting.length>=96)reject(503,'THUMBNAIL_BUSY','잠시 후 다시 시도해주세요.');
 const job=(async()=>{
  const saved=await fromDisk(key);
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
   const resize=sharp({limitInputPixels:64000000}).rotate().resize(360,360,{fit:'inside',withoutEnlargement:true}).webp({quality:72});
   const [,image]=await Promise.all([pipeline(input,resize,{signal}),resize.toBuffer()]);
   cache.delete(key);
   if(cache.size>=128)cache.delete(cache.keys().next().value!);
   cache.set(key,{image,expires:Date.now()+300000});
   await toDisk(key,image);
   return image;
  }finally{
   const next=waiting.shift();
   if(next)next();else active--;
  }
 })();
 pending.set(key,job);
 try{return await job;}finally{pending.delete(key);}
}
