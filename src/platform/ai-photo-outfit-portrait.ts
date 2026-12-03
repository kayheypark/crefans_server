import {createHash} from 'node:crypto';

const sharp:typeof import('sharp').default=require('sharp');
const KARINA_SANTA='a4c6e2';
const REFERENCE_SHA='a148228587ab56ac3004c371fa01847323806d0ce0a83d345e4680f9186481f5';
const FULL_PROMPT_SHA='c63abb419dbce06e4ff7890c3a65bb77d04e4dc76ba78ec37b4fb193ae3928be';
const GENERIC='의상 참조 사진 1의 코디를 적용해줘.';
const PORTRAIT_DETAIL='원본 사진에 보이는 범위에만 의상을 적용해줘. 빨간 벨벳 스트랩리스 몸판, 넓은 흰 퍼 네크라인, 어깨 아래의 좁은 빨간 셔링 소매를 살려줘. 머리띠는 원래 화면에 들어오는 부분만 흰 퍼 테두리의 빨간 토끼 귀와 금색 선물, 초록·빨강 장식으로 바꿔줘. 얼굴·머리색·포즈·구도·배경은 원본 그대로 유지해줘.';

export async function cropKnownPortraitReference(reference:Buffer,id:string):Promise<Buffer|null>{
 if(id!==KARINA_SANTA||createHash('sha256').update(reference).digest('hex')!==REFERENCE_SHA)return null;
 // Reviewed on the original 832x1040 catalog asset: headband, neckline, upper arms and bodice.
 try{return await sharp(reference).extract({left:240,top:0,width:352,height:433}).webp({lossless:true}).toBuffer();}
 catch{return null;}
}

export function portraitCatalogPrompt(prompt:string,id:string,targetGender?:string):string|undefined{
 const trimmed=prompt.trim();
 const gender=targetGender==='female'?'생성 인물을 성인 여성으로 바꿔줘.':targetGender==='male'?'생성 인물을 성인 남성으로 바꿔줘.':'';
 const suffix=gender&&trimmed.endsWith('\n'+gender)?'\n'+gender:'';
 const body=suffix?trimmed.slice(0,-suffix.length):trimmed;
 if(body===GENERIC)return trimmed;
 // Recognize the unchanged full preset, excluding a legitimate, independently selected gender line.
 // A customized prompt or a future catalog revision keeps the normal edit path.
 if(id!==KARINA_SANTA||createHash('sha256').update(body).digest('hex')!==FULL_PROMPT_SHA)return undefined;
 return GENERIC+' '+PORTRAIT_DETAIL+suffix;
}
