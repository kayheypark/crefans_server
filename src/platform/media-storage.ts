import {Injectable,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {S3Client,PutObjectCommand,DeleteObjectCommand,GetObjectCommand,HeadObjectCommand} from '@aws-sdk/client-s3';
import {createReadStream} from 'fs';
import {mkdir,readFile,unlink,writeFile,rename} from 'fs/promises';
import {join,resolve} from 'path';
import type {Media} from '@prisma/client';
import {reject} from './http';

export const managedMediaKey=(key:string)=>/^platform\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key);

/** New media only. Legacy S3 objects and local files retain their existing read path. */
@Injectable()
export class PlatformMediaStorage implements OnModuleInit,OnModuleDestroy {
 private client?:S3Client;
 constructor(private config:ConfigService){}
 get enabled(){return this.config.get('MEDIA_STORAGE')==='s3';}
 onModuleInit(){
  if(!['local','s3'].includes(this.config.get('MEDIA_STORAGE')||'local'))throw new Error('Invalid media storage mode');
  if(this.enabled)this.validate();
 }
 onModuleDestroy(){this.client?.destroy();}
 private validate(){
  if(!this.config.get('S3_MEDIA_BUCKET')||!this.config.get('AWS_REGION'))throw new Error('Private media storage configuration is incomplete');
 }
 private s3(){return this.client||(this.client=new S3Client({region:this.config.get<string>('AWS_REGION'),requestChecksumCalculation:'WHEN_REQUIRED'}));}
 async put(id:string,path:string,mime:string,size:number,signal?:AbortSignal){
  const key=`platform/${id}`;if(!this.enabled||!managedMediaKey(key))reject(503,'STORAGE_NOT_CONFIGURED','미디어 저장소 설정을 확인해주세요.');
  this.validate();const body=createReadStream(path);
  // Private bucket only; edge authorization precedes shared caching and viewer response is no-store.
  try{await this.s3().send(new PutObjectCommand({Bucket:this.config.get('S3_MEDIA_BUCKET'),Key:key,Body:body,ContentLength:size,ContentType:mime,ContentDisposition:'inline',CacheControl:'max-age=0, s-maxage=86400',ServerSideEncryption:'AES256'}),{abortSignal:signal});}
  catch{reject(503,'STORAGE_UNAVAILABLE','미디어를 저장하지 못했습니다. 다시 시도해주세요.');}
  finally{body.destroy();}
 }
 async remove(key:string){
  if(!this.enabled||!managedMediaKey(key))reject(503,'STORAGE_NOT_CONFIGURED','미디어 저장소 설정을 확인해주세요.');
  await this.s3().send(new DeleteObjectCommand({Bucket:this.config.get('S3_MEDIA_BUCKET'),Key:key}));
  await this.removeThumbnail(key.slice('platform/'.length));
 }
 // 2026-12-07 user decision ("업로드 관리가 너무 느리니 업로드 시 썸네일 같이 생성"): a 360px WebP thumbnail is stored next to
 // the original (same private bucket, or MEDIA_ROOT/.thumbs locally) and removed with it. Only media ids (UUID) name a file.
 private thumbnailKey(id:string){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id))return null;return this.enabled?`platform/thumbs/${id}.webp`:join(resolve(this.config.get('MEDIA_ROOT')||'.local/media'),'.thumbs',id+'.webp');}
 async putThumbnail(id:string,image:Buffer){
  const key=this.thumbnailKey(id);if(!key)return;
  if(this.enabled){this.validate();await this.s3().send(new PutObjectCommand({Bucket:this.config.get('S3_MEDIA_BUCKET'),Key:key,Body:image,ContentLength:image.length,ContentType:'image/webp',ServerSideEncryption:'AES256'}));return;}
  await mkdir(join(key,'..'),{recursive:true,mode:0o700});const temp=key+'.'+process.pid+'.tmp';await writeFile(temp,image,{mode:0o600});await rename(temp,key);
 }
 /** The stored thumbnail, or null when none was made yet (uploads before 2026-12-07) or it cannot be read. */
 async readThumbnail(id:string):Promise<Buffer|null>{
  const key=this.thumbnailKey(id);if(!key)return null;
  try{
   if(!this.enabled)return await readFile(key);
   this.validate();const r=await this.s3().send(new GetObjectCommand({Bucket:this.config.get<string>('S3_MEDIA_BUCKET'),Key:key}),{abortSignal:AbortSignal.timeout(10000)});
   return Buffer.from(await (r.Body as any).transformToByteArray());
  }catch{return null;}
 }
 async removeThumbnail(id:string){
  const key=this.thumbnailKey(id);if(!key)return;
  if(this.enabled)await this.s3().send(new DeleteObjectCommand({Bucket:this.config.get('S3_MEDIA_BUCKET'),Key:key}));
  else await unlink(key).catch((e:any)=>{if(e.code!=='ENOENT')throw e;});
 }
 async read(key:string,options:{head?:boolean;range?:string;signal?:AbortSignal}={}){
  if(!this.enabled||!managedMediaKey(key))reject(503,'STORAGE_NOT_CONFIGURED','미디어 저장소 설정을 확인해주세요.');
  this.validate();const input={Bucket:this.config.get<string>('S3_MEDIA_BUCKET'),Key:key};
  if(options.head)return {...await this.s3().send(new HeadObjectCommand(input),{abortSignal:options.signal}),Body:undefined};
  return this.s3().send(new GetObjectCommand({...input,...(options.range?{Range:options.range}:{})}),{abortSignal:options.signal});
 }
 /** Historical uploads use the same selected rendition for downloads and library copies. */
 async readLegacy(media:Media,options:{range?:string;signal?:AbortSignal}={}){
  let bucket=this.config.get<string>('S3_UPLOAD_BUCKET'),key=media.s3_upload_key,mime=media.mime_type;
  const versions=media.processed_urls as Record<string,string>|null;
  const preferred=media.type==='VIDEO'?versions?.['720p']||versions?.['1080p']:versions?.large||versions?.small;
  const processed=this.config.get<string>('S3_PROCESSED_BUCKET');
  if(preferred&&processed){
   try{key=decodeURIComponent(new URL(preferred).pathname.replace(/^\//,''));}
   catch{reject(503,'STORAGE_MIGRATION_REQUIRED','기존 미디어 경로 확인이 필요합니다.');}
   bucket=processed;
   mime=media.type==='VIDEO'?'video/mp4':'image/webp';
  }else if(!['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'].includes(mime)){
   reject(503,'STORAGE_MIGRATION_REQUIRED','지원 형식으로 미디어 이관이 필요합니다.');
  }
  const region=this.config.get<string>('AWS_REGION');
  if(!bucket||!region)reject(503,'STORAGE_NOT_CONFIGURED','기존 미디어 저장소 설정이 필요합니다.');
  const accessKeyId=this.config.get<string>('AWS_ACCESS_KEY_ID'),secretAccessKey=this.config.get<string>('AWS_SECRET_ACCESS_KEY');
  const client=new S3Client({region,...(accessKeyId&&secretAccessKey?{credentials:{accessKeyId,secretAccessKey}}:{})});
  try{
   const object=await client.send(new GetObjectCommand({Bucket:bucket,Key:key,...(options.range?{Range:options.range}:{})}),{abortSignal:options.signal});
   return {object,mime,close:()=>client.destroy()};
  }catch(error){client.destroy();throw error;}
 }

}
