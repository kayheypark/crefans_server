import {writeFile} from 'fs/promises';
import {runFfmpeg} from './video-transcode';
const sharp:typeof import('sharp').default=require('sharp');

export const WATERMARK_VERSION=1,MAX_WATERMARK_IMAGE_SIDE=2560;
export function watermarkText(handle:string){
 // Handles are server-owned identifiers. Never interpolate arbitrary text into XML or filter syntax.
 if(!/^[a-z0-9_]{3,24}$/.test(handle))throw new Error('INVALID_WATERMARK_HANDLE');
 return `https://crefans.com/${handle}`;
}
export async function watermarkImage(input:string,output:string,handle:string){
 const text=watermarkText(handle);
 sharp.concurrency(1);sharp.cache(false); // Worker-only bounded memory; originals remain unchanged.
 await (await watermarkPipeline(input,text)).toFile(output);
}
/** 2026-11-23 user decision: signed-out (guest) AI results carry the same mark without a handle. Fixed server text. */
export const SITE_WATERMARK_TEXT='https://crefans.com';
/** Guest AI result: the same position, size and opacity as the member mark, rendered before the file is first stored. */
export async function watermarkSiteImage(input:Buffer){return (await watermarkPipeline(input,SITE_WATERMARK_TEXT,4096)).toBuffer();}
async function watermarkPipeline(input:string|Buffer,text:string,maxSide=MAX_WATERMARK_IMAGE_SIDE){
 const source=sharp(input,{limitInputPixels:40000000}),metadata=await source.metadata();
 const rotated=(metadata.orientation||0)>=5,originalWidth=rotated?metadata.height!:metadata.width!,originalHeight=rotated?metadata.width!:metadata.height!;
 const ratio=Math.min(1,maxSide/Math.max(originalWidth,originalHeight)),width=Math.round(originalWidth*ratio),height=Math.round(originalHeight*ratio);
 const pad=Math.max(2,Math.round(Math.min(width,height)*0.03)),font=Math.max(1,Math.min(Math.min(width,height)*0.02,(width-2*pad)/(text.length*0.65)));
 // A small transparent strip avoids allocating a second full-size raster for large creator photos.
 const outline=Math.min(3,Math.max(0.75,font*0.09));
 const stripHeight=Math.min(height,Math.ceil(font*2+pad)),svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${stripHeight}"><text x="${width-pad}" y="${stripHeight-pad}" text-anchor="end" font-family="DejaVu Sans" font-size="${font}" font-weight="400" fill="white" fill-opacity="0.72" stroke="#202124" stroke-opacity="0.65" stroke-width="${outline}" stroke-linejoin="round" paint-order="stroke fill">${text}</text></svg>`);
 return source.rotate().resize({width,height,fit:'fill',withoutEnlargement:true}).composite([{input:svg,gravity:'southeast'}]).webp({quality:88});
}
export function watermarkVideoArgs(input:string,output:string,textFile:string,handle:string,mime:string,site=false){
 const text=site?SITE_WATERMARK_TEXT:watermarkText(handle);if(!['video/mp4','video/webm'].includes(mime))throw new Error('UNSUPPORTED_WATERMARK_VIDEO');
 // Generated absolute temp paths only. Literal textfile + expansion=none avoids filter/text injection.
 if(!/^\/[A-Za-z0-9_./-]+$/.test(textFile))throw new Error('INVALID_WATERMARK_PATH');
 const font=`min(min(w,h)*0.02,(w-min(w,h)*0.06)/${text.length*0.65})`;
 const scale=site?'':`scale='if(gte(iw,ih),trunc(min(1280,iw)/2)*2,-2)':'if(gte(iw,ih),-2,trunc(min(1280,ih)/2)*2)',`;
 const ink=site?'white@0.72:borderw=1:bordercolor=black@0.65':'white@0.4:borderw=0';
 const appliedFilter=`${scale}format=yuv420p,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:textfile=${textFile}:expansion=none:fontsize='${font}':fontcolor=${ink}:shadowx=0:shadowy=0:x=w-tw-min(w\\,h)*0.03:y=h-th-min(w\\,h)*0.03`;
 return ['-nostdin','-hide_banner','-loglevel','error','-y','-filter_threads','1','-threads','1','-f',mime==='video/webm'?'matroska':'mov','-protocol_whitelist','file','-i',input,'-map','0:v:0','-map','0:a:0?','-map_metadata','-1','-vf',appliedFilter,'-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac','-b:a','128k','-movflags','+faststart','-threads','1','-f','mp4',output];
}
export async function watermarkVideo(input:string,output:string,handle:string,mime:string){
 const textFile=output+'.txt';await writeFile(textFile,watermarkText(handle),{mode:0o600});
 await runFfmpeg(watermarkVideoArgs(input,output,textFile,handle,mime));
}

export async function watermarkSiteVideo(input:string,output:string){
 const textFile=output+'.txt';
 await writeFile(textFile,SITE_WATERMARK_TEXT,{mode:0o600});
 await runFfmpeg(watermarkVideoArgs(input,output,textFile,'','video/mp4',true),120000);
}
