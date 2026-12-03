import {measurePhotoFaces,PhotoFaceBounds} from './ai-photo-framing';

const sharp:typeof import('sharp').default=require('sharp');

function insideImage(box:PhotoFaceBounds){
 return box&&[box.cx,box.cy,box.width,box.height].every(Number.isFinite)&&
  box.width>0&&box.height>0&&box.cx>=box.width/2&&box.cx<=1-box.width/2&&
  box.cy>=box.height/2&&box.cy<=1-box.height/2;
}

// Only called for a single close portrait with an unchanged camera and an outfit-only edit.
export async function restoreOutfitPortrait(output:Buffer,sourceFace:PhotoFaceBounds):Promise<Buffer>{
 if(!insideImage(sourceFace))return output;
 try{
  const measured=await measurePhotoFaces(output);
  if(measured.status!=='single'||!insideImage(measured.face))return output;
  const face=measured.face;
  const widthScale=face.width/sourceFace.width,heightScale=face.height/sourceFace.height;
  const scale=Math.max(widthScale,heightScale),smaller=Math.min(widthScale,heightScale);
  // Require a clear pullback on both axes. Conflicting measurements, extreme enlargement
  // and tiny crops are too unreliable to use as a basis for reframing a customer's photo.
  if(scale>0.8||smaller<0.25||smaller<scale*0.75)return output;

  const image=sharp(output,{limitInputPixels:8000000});
  const {width,height,orientation}=await image.metadata();
  if(!width||!height||(orientation&&orientation!==1))return output;
  const cropWidth=Math.round(width*scale),cropHeight=Math.round(height*scale);
  if(Math.min(cropWidth,cropHeight)<192)return output;
  const left=Math.max(0,Math.min(width-cropWidth,Math.round(face.cx*width-sourceFace.cx*cropWidth)));
  const top=Math.max(0,Math.min(height-cropHeight,Math.round(face.cy*height-sourceFace.cy*cropHeight)));
  return await image.extract({left,top,width:cropWidth,height:cropHeight})
   .resize(width,height,{fit:'cover'}).png({compressionLevel:1}).toBuffer();
 }catch{return output;}
}
