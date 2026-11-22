import {Controller,Get,Header,Param,Query,Res,UseGuards} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {readFile,readdir,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {PlatformAdminGuard} from './admin.controller';
import {Permit} from './admin-permissions';
import {reject} from './http';

// 2026-11-22 user request: the dev console shows the X posts saved by /x-down on the devbox 2TB disk (/data/x-down, mounted
// read-only into the dev API as X_DOWN_DIR). Off unless X_DOWN_DIR is set, so production never exposes it. NSFW = the x_down
// manifest's nsfw flag (X possibly_sensitive or the OpenAI image check). Files are streamed only through this admin route.
const PAGE=60,FOLDER=/^[a-z0-9_-]{1,40}$/i,FILE=/^[A-Za-z0-9_.-]{1,200}$/;
type Entry={postId:string;postUrl:string;author:string;createdAt?:string;nsfw?:boolean;xSensitive?:boolean;imageSexual?:boolean;imageSexualScore?:number;type:string;width?:number;height?:number;file:string;bytes:number;downloadedAt:string};
const MIME:Record<string,string>={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4'};

export function xDownRoot(config:ConfigService){const dir=(config.get<string>('X_DOWN_DIR')||'').trim();return dir?resolve(dir):null;}
async function manifest(root:string,folder:string):Promise<Entry[]>{
 if(!FOLDER.test(folder))reject(400,'X_DOWN_FOLDER_INVALID','폴더를 확인해 주세요.');
 try{const rows=JSON.parse(await readFile(join(root,folder,'manifest.json'),'utf8'));return Array.isArray(rows)?rows:[];}catch{return [];}
}
/** Folders with a manifest, then the folder's posts (newest download first), grouped by post, filtered by nsfw. */
export async function listXDownloads(root:string|null,query:any){
 if(!root)return{enabled:false,folders:[],items:[],total:0,page:1,pageSize:PAGE,counts:{all:0,nsfw:0}};
 const folders:string[]=[];
 for(const d of await readdir(root,{withFileTypes:true}).catch(()=>[] as any[]))if(d.isDirectory()&&FOLDER.test(d.name)&&await stat(join(root,d.name,'manifest.json')).then(()=>true,()=>false))folders.push(d.name);
 folders.sort((a,b)=>a==='liked'?-1:b==='liked'?1:b.localeCompare(a));
 const folder=typeof query?.folder==='string'&&folders.includes(query.folder)?query.folder:folders[0];
 if(!folder)return{enabled:true,folders,items:[],total:0,page:1,pageSize:PAGE,counts:{all:0,nsfw:0}};
 const posts=new Map<string,{postId:string;postUrl:string;author:string;createdAt:string|null;downloadedAt:string;nsfw:boolean;media:{file:string;type:string;nsfw:boolean;score:number|null}[]}>();
 for(const e of await manifest(root,folder)){
  if(!e?.postId||!FILE.test(e.file||''))continue;
  const p=posts.get(e.postId)||{postId:e.postId,postUrl:e.postUrl,author:e.author,createdAt:e.createdAt||null,downloadedAt:e.downloadedAt,nsfw:false,media:[]};
  p.media.push({file:e.file,type:e.type,nsfw:!!e.nsfw,score:typeof e.imageSexualScore==='number'?e.imageSexualScore:null});p.nsfw=p.nsfw||!!e.nsfw;
  if(e.downloadedAt>p.downloadedAt)p.downloadedAt=e.downloadedAt;posts.set(e.postId,p);
 }
 const all=[...posts.values()].sort((a,b)=>b.downloadedAt.localeCompare(a.downloadedAt)||b.postId.localeCompare(a.postId));
 const filter=query?.nsfw==='only'?all.filter(p=>p.nsfw):query?.nsfw==='hide'?all.filter(p=>!p.nsfw):all;
 const page=Math.max(1,Math.min(10000,Number.parseInt(String(query?.page??'1'),10)||1));
 return{enabled:true,folders,folder,items:filter.slice((page-1)*PAGE,page*PAGE),total:filter.length,page,pageSize:PAGE,counts:{all:all.length,nsfw:all.filter(p=>p.nsfw).length}};
}
/** Resolves one listed file inside the folder (names come from the manifest only; no path traversal). */
export async function xDownloadFile(root:string|null,folder:string,file:string){
 if(!root)reject(404,'X_DOWN_DISABLED','X 다운로드 보기가 꺼져 있어요.');
 if(!FILE.test(file))reject(400,'X_DOWN_FILE_INVALID','파일을 확인해 주세요.');
 if(!(await manifest(root as string,folder)).some(e=>e?.file===file))reject(404,'X_DOWN_FILE_NOT_FOUND','파일을 찾을 수 없어요.');
 const ext=(file.match(/\.[a-z0-9]+$/i)?.[0]||'').toLowerCase();
 return{path:join(root as string,folder,file),mime:MIME[ext]||'application/octet-stream'};
}

@Controller('admin') @UseGuards(PlatformAdminGuard)
export class XDownloadsAdminController {
 constructor(private config:ConfigService){}
 @Get('x-downloads') @Header('Cache-Control','private, no-store') @Permit(['members','view']) list(@Query() query:any){return listXDownloads(xDownRoot(this.config),query);}
 @Get('x-downloads/:folder/:file') @Permit(['members','view'])
 async file(@Param('folder') folder:string,@Param('file') file:string,@Res() res:any){
  const f=await xDownloadFile(xDownRoot(this.config),folder,file);
  res.setHeader('Cache-Control','private, max-age=3600');res.setHeader('Content-Type',f.mime);res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  return res.sendFile(f.path);
 }
}
