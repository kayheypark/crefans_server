import {appendAudit,auditChange} from './audit';
import {reject} from './http';

const events=[
 {id:'feedback',title:'네이버페이 1만원 상품권 이벤트'},
 {id:'creator-advertising',title:'주목할 크리에이터 노출기간 2배 이벤트'},
 {id:'promotion-beans',title:'프로모션 100콩 이벤트'},
 {id:'founding-badge',title:'오픈 기념 한정판 배지 이벤트'},
];
const keyFor=(id:string)=>'event-visible-'+id;

export async function eventVisibility(db:any){
 const settings=await db.platformSetting.findMany({where:{key:{in:events.map(e=>keyFor(e.id))}},select:{key:true,value:true}});
 const hidden=new Set(settings.filter((s:{value:unknown})=>s.value===false).map((s:{key:string})=>s.key));
 return events.map(e=>({...e,visible:!hidden.has(keyFor(e.id))}));
}
export async function eventIsVisible(db:any,id:string){
 const setting=await db.platformSetting.findUnique({where:{key:keyFor(id)},select:{value:true}});
 return setting?.value!==false;
}
export async function updateEventVisibility(db:any,adminId:string,id:string,visible:unknown){
 if(!events.some(e=>e.id===id))reject(404,'EVENT_NOT_FOUND','이벤트를 찾을 수 없습니다.');
 if(typeof visible!=='boolean')reject(400,'INVALID_INPUT','공개 여부를 확인해 주세요.');
 const key=keyFor(id);
 return db.$transaction(async(tx:any)=>{
  await tx.platformSetting.upsert({where:{key},create:{key,value:true,updated_by:adminId},update:{}});
  const [row]=await tx.$queryRaw`SELECT value FROM platform_settings WHERE \`key\`=${key} FOR UPDATE`;
  const before=row.value===true||row.value==='true'||row.value===1;
  if(before!==visible){
   await tx.platformSetting.update({where:{key},data:{value:visible,updated_by:adminId}});
   await appendAudit(tx,{category:'admin',action:'admin.event_visibility_changed',entityId:id,data:{adminId,...auditChange({visible:before},{visible})}});
  }
  return {visible};
 });
}
