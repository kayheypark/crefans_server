import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setImmediate as yieldToRequests} from 'node:timers/promises';

const sharp:typeof import('sharp').default=require('sharp');

export interface PhotoFaceBounds {
 cx:number;
 cy:number;
 width:number;
 height:number;
}
export type PhotoFaceMeasurement =
 | {status:'single';face:PhotoFaceBounds;closePortrait:boolean}
 | {status:'multiple'|'none'|'unavailable'};

type Detection=[number,number,number,number];
type Classifier=(row:number,column:number,size:number,pixels:Uint8Array,stride:number)=>number;
interface Pico {
 unpack_cascade(bytes:Int8Array):Classifier;
 run_cascade(image:{pixels:Uint8Array;nrows:number;ncols:number;ldim:number},classifier:Classifier,
  options:{minsize:number;maxsize:number;shiftfactor:number;scalefactor:number}):Detection[];
 cluster_detections(detections:Detection[],overlap:number):Detection[];
}
const MODEL_SHA='d8014993e7298c7b1865d1f8b855d6dbf4ec5c808bf879e2091ab6837abf90cd';
let classifier:Classifier;

// Coordinates refer to the orientation-corrected input. Only the geometry survives this call.
export async function measurePhotoFaces(input:Buffer):Promise<PhotoFaceMeasurement>{
 try{
  const pico:Pico=require('./face-detector/pico.cjs');
  if(!classifier){
   const model=readFileSync(join(__dirname,'face-detector','facefinder'));
   if(createHash('sha256').update(model).digest('hex')!==MODEL_SHA)return {status:'unavailable'};
   classifier=pico.unpack_cascade(new Int8Array(model));
  }
  const thumbnail=await sharp(input,{limitInputPixels:40000000}).rotate()
   .resize({width:400,height:480,fit:'inside',withoutEnlargement:true})
   .removeAlpha().greyscale().raw().toBuffer({resolveWithObject:true});
  const {width,height}=thumbnail.info;
  // The classifier uses square windows. Give it room on the sides of narrow close-up selfies.
  const dx=Math.round(width*.12),dy=Math.round(height*.042);
  const pixels=await sharp(thumbnail.data,{raw:{width,height,channels:1}})
   .extend({left:dx,right:dx,top:dy,bottom:dy,extendWith:'copy'}).greyscale().raw().toBuffer();
  const cols=width+2*dx,rows=height+2*dy;
  const image={pixels,nrows:rows,ncols:cols,ldim:cols};
  const detections:Detection[]=[];
  for(let size=Math.max(22,width*.12);size<=Math.min(cols,rows);size*=1.08){
   detections.push(...pico.run_cascade(image,classifier,{minsize:size,maxsize:size,shiftfactor:.075,scalefactor:1.08}));
   // Bound clustering work for dense collages or repetitive patterns.
   if(detections.length>2000)return {status:'unavailable'};
   await yieldToRequests();
  }
  const candidates=pico.cluster_detections(detections,.2).filter(([r,c,,score])=>
   score>=20&&r>=dy&&r<dy+height&&c>=dx&&c<dx+width);
  // A second plausible face makes the subject ambiguous even if the stronger detection is reliable.
  if(candidates.length>1)return {status:'multiple'};
  if(!candidates.length||candidates[0][3]<50)return {status:'none'};
  const [r,c,size]=candidates[0];
  const left=Math.max(0,(c-dx-size/2)/width),right=Math.min(1,(c-dx+size/2)/width);
  const top=Math.max(0,(r-dy-size/2)/height),bottom=Math.min(1,(r-dy+size/2)/height);
  const face={cx:(left+right)/2,cy:(top+bottom)/2,width:right-left,height:bottom-top};
  const closePortrait=face.width>=.34&&face.height>=.25&&1-bottom<=1.8*face.height;
  return {status:'single',face,closePortrait};
 }catch{return {status:'unavailable'};}
}
