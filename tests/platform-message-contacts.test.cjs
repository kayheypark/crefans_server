// 2026-11-24: fans can message fans; the inbox names every contact (creator or not) and shows closed accounts as '탈퇴한 사용자'.
require('reflect-metadata');
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
require('dotenv').config({path:'.local/platform.env'});
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/,'Only isolated development DB allowed');
const {PlatformService}=require('../dist/src/platform/service'),{PlatformStudioService:StudioService}=require('../dist/src/platform/studio.service');
const db=require('../dist/src/prisma/create-client').createPrismaClient(),service=new PlatformService(db);
// The shared e2e DB may lag comment migrations; the studio inbox check does not need comments.
const studio=new StudioService(new PlatformService(new Proxy(db,{get:(t,k)=>k==='comment'?{findMany:async()=>[]}:t[k]})));
const ids={fan:randomUUID(),peer:randomUUID(),creator:randomUUID(),gone:randomUUID(),blocker:randomUUID()};
before(async()=>{
 for(const [role,id] of Object.entries(ids))await db.member.create({data:{id,email:`dm-${id}@example.invalid`,phone_number:'01000000000',name:'실명 '+role,nickname:'닉 '+role,preferred_username:'dm-'+id,picture:`https://img.invalid/${role}.png`,email_verified:true,status:'CONFIRMED'}});
 await db.creator.create({data:{user_id:ids.creator,display_name:'DM 크리에이터',handle:'dmc-'+ids.creator.slice(0,8),avatar:'https://img.invalid/creator-avatar.png',is_verified:true}});
 await db.directMessage.create({data:{sender_id:ids.gone,recipient_id:ids.fan,body:'탈퇴 전 메시지'}});
 await db.member.update({where:{id:ids.gone},data:{enabled:false}});
 await db.memberBlock.create({data:{member_id:ids.blocker,target_id:ids.fan}});
});
after(async()=>{const all=Object.values(ids);await db.directMessage.deleteMany({where:{OR:[{sender_id:{in:all}},{recipient_id:{in:all}}]}});await db.memberNotification.deleteMany({where:{member_id:{in:all}}});await db.memberBlock.deleteMany({where:{member_id:{in:all}}});await db.creator.deleteMany({where:{user_id:{in:all}}});await db.member.deleteMany({where:{id:{in:all}}});await db.$disconnect();});

test('a fan messages another fan and both inboxes name each other',async()=>{
 await service.sendMessage(ids.fan,ids.peer,'팬끼리 안녕');await service.sendMessage(ids.peer,ids.fan,'반가워요');
 const [peer]=await service.messageContacts([ids.peer]);
 assert.deepEqual(peer,{id:ids.peer,name:'닉 peer',handle:'dm-'+ids.peer,image:'https://img.invalid/peer.png',isCreator:false,isFoundingMember:false,isVerified:false,withdrawn:false});
 assert.deepEqual((await service.inbox(ids.peer))[ids.fan].map(m=>[m.body,m.mine]),[['팬끼리 안녕',false],['반가워요',true]]);
 assert.equal(await db.memberNotification.count({where:{member_id:ids.peer,type:'message'}}),1);
});
test('creator contacts use the creator profile; closed accounts read 탈퇴한 사용자; no e-mail or phone',async()=>{
 await service.sendMessage(ids.fan,ids.creator,'크리에이터님께');
 const contacts=await service.messageContacts(Object.keys(await service.inbox(ids.fan)));
 const byId=Object.fromEntries(contacts.map(c=>[c.id,c]));
 assert.deepEqual(Object.keys(byId).sort(),[ids.fan,ids.peer,ids.creator,ids.gone].filter(id=>id!==ids.fan).sort());
 assert.deepEqual([byId[ids.creator].name,byId[ids.creator].image,byId[ids.creator].isCreator,byId[ids.creator].isVerified],['DM 크리에이터','https://img.invalid/creator-avatar.png',true,true]);
 assert.deepEqual(byId[ids.gone],{id:ids.gone,name:'탈퇴한 사용자',handle:'',image:'',isCreator:false,isFoundingMember:false,isVerified:false,withdrawn:true});
 const text=JSON.stringify(contacts);for(const leak of ['@example.invalid','01000000000','실명'])assert.ok(!text.includes(leak),leak);
 await assert.rejects(service.sendMessage(ids.fan,ids.gone,'답장'),e=>e.getResponse?.().errorCode==='MEMBER_NOT_FOUND'||/MEMBER_NOT_FOUND|찾을 수 없/.test(JSON.stringify(e.getResponse?.()??e.message)));
});
test('blocking either way stops fan-to-fan messages (control: unblocked peer still works)',async()=>{
 await assert.rejects(service.sendMessage(ids.fan,ids.blocker,'차단된 상대'),e=>e.getStatus?.()===403);
 await assert.rejects(service.sendMessage(ids.blocker,ids.fan,'차단한 쪽'),e=>e.getStatus?.()===403);
 await service.sendMessage(ids.fan,ids.peer,'차단 없는 상대');
 assert.equal(await db.directMessage.count({where:{OR:[{sender_id:ids.blocker},{recipient_id:ids.blocker}]}}),0);
});
test('bootstrap and studio inbox return the same contact view',async()=>{
 const boot=await service.bootstrap(ids.fan);
 assert.deepEqual(boot.messageContacts.map(c=>c.id).sort(),Object.keys(boot.messagesByCreator).sort());
 assert.equal(boot.messageContacts.find(c=>c.id===ids.peer).name,'닉 peer');
 const community=await studio.community(ids.creator);
 const fan=community.contacts.find(c=>c.id===ids.fan);
 assert.deepEqual([fan.name,fan.isCreator,fan.withdrawn],['닉 fan',false,false]);
});
