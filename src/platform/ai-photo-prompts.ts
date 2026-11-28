import {randomUUID} from 'node:crypto';
import {reject,text} from './http';

export const SAVED_PROMPT_LIMIT=100;
export type SavedPrompt={id:string;title:string;prompt:string;updatedAt:string};
export const savedPromptKey=(sub:string)=>`photo-prompts:${sub}`;
const entries=(value:any):SavedPrompt[]=>Array.isArray(value?.items)?value.items:[];
export async function listSavedPrompts(db:any,sub:string){
 const row=await db.platformSetting.findUnique({where:{key:savedPromptKey(sub)}});
 return {items:entries(row?.value)};
}
export async function saveSavedPrompt(db:any,sub:string,input:any){
 const id=input?.id,remove=input?.remove===true;
 if(id!==undefined&&(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)))reject(400,'INVALID_PROMPT','프롬프트를 다시 선택해 주세요.');
 if(remove&&!id)reject(400,'INVALID_PROMPT','삭제할 프롬프트를 선택해 주세요.');
 const title=remove?'':text(input?.title,60),prompt=remove?'':text(input?.prompt,2000),key=savedPromptKey(sub);
 return db.$transaction(async(tx:any)=>{
  // The single per-member row is locked before reading/modifying its array; concurrent saves cannot overwrite each other.
  await tx.$executeRaw`INSERT INTO platform_settings (\`key\`,value,updated_by,updated_at) VALUES (${key},JSON_OBJECT('items',JSON_ARRAY()),${sub},NOW()) ON DUPLICATE KEY UPDATE \`key\`=\`key\``;
  await tx.$queryRaw`SELECT \`key\` FROM platform_settings WHERE \`key\`=${key} FOR UPDATE`;
  const row=await tx.platformSetting.findUnique({where:{key}}),items=entries(row?.value);
  if(id&&!items.some(item=>item.id===id))reject(404,'PROMPT_NOT_FOUND','내가 보관한 프롬프트만 변경할 수 있어요.');
  if(!id&&items.length>=SAVED_PROMPT_LIMIT)reject(400,'PROMPT_LIBRARY_FULL',`프롬프트는 ${SAVED_PROMPT_LIMIT}개까지 보관할 수 있어요.`);
  const item:SavedPrompt={id:id||randomUUID(),title,prompt,updatedAt:new Date().toISOString()};
  await tx.platformSetting.update({where:{key},data:{value:{items:remove?items.filter(item=>item.id!==id):[item,...items.filter(previous=>previous.id!==item.id)]},updated_by:sub}});
  return remove?{removed:true}:{item};
 });
}
