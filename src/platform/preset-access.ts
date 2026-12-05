import {createHash} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {appendAudit} from './audit';
import {reject} from './http';

const prefix='preset-access:';
const kinds=new Set(['outfit','skin','contacts','makeup','hair','expression','pose','background','camera','lens']);
type Rule={kind:string;prompt:string;referenceId:string|null};
export async function memberPresets(db:PrismaClient):Promise<Rule[]>{
 const rows=await db.platformSetting.findMany({where:{key:{startsWith:prefix}},select:{value:true}});
 return rows.map(row=>row.value as unknown as Rule);
}
export async function savePresetAccess(db:PrismaClient,adminId:string,input:any){
 const {kind,prompt,memberOnly,referenceId=null}=input||{};
 if(!kinds.has(kind)||typeof prompt!=='string'||!prompt.trim()||prompt.length>2000||typeof memberOnly!=='boolean'||(referenceId!==null&&(typeof referenceId!=='string'||!/^[0-9a-f]{6}$/.test(referenceId))))reject(400,'INVALID_PRESET','프리셋 설정을 확인해 주세요.');
 const rule:Rule={kind,prompt:prompt.normalize('NFC').trim(),referenceId};
 const key=prefix+createHash('sha256').update(JSON.stringify([kind,rule.prompt])).digest('hex').slice(0,48);
 await db.$transaction(async tx=>{
  if(memberOnly)await tx.platformSetting.upsert({where:{key},create:{key,value:rule,updated_by:adminId},update:{value:rule,updated_by:adminId}});
  else await tx.platformSetting.deleteMany({where:{key}});
  await appendAudit(tx,{category:'admin',action:'admin.preset_access_changed',entityId:key,data:{changedBy:adminId,memberOnly}});
 });
 return {memberOnly};
}
export function restrictedPreset(rules:Rule[],prompt:string,costumes:string[],background?:string){
 const lines=new Set(prompt.normalize('NFC').split('\n').map(line=>line.trim()));
 return rules.some(rule=>lines.has(rule.prompt)||(!!rule.referenceId&&(rule.kind==='outfit'?costumes.includes(rule.referenceId):rule.kind==='background'&&background===rule.referenceId)));
}
