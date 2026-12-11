require('reflect-metadata');require('dotenv').config({path:'.local/platform.env',override:true});
const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
assert.match(process.env.DATABASE_URL||'',/@127\.0\.0\.1:3307\/crefans_platform_dev$/);
const source=process.env.DATABASE_URL,url=new URL(source);url.pathname='/crefans_platform_e2e';process.env.DATABASE_URL=url.toString();
const db=require('../dist/src/prisma/create-client').createPrismaClient();
const {CreatorChatController,StudioChatController,CHAT_NAMES,chatSettingKey}=require('../dist/src/platform/creator-chat');
const {ConfigService}=require('@nestjs/config');
const config=new ConfigService({LOCAL_AUTH_SECRET:'q'.repeat(64)}),limits=[];
const room=randomUUID(),other=randomUUID(),api=new CreatorChatController(db,config,{limit:async(...args)=>limits.push(args)}),studio=new StudioChatController(db);
const visitor=()=>{const req={cookies:{}},response={cookie:(key,value,options)=>{req.cookies[key]=value;response.options=options;}};return{req,response};};
let release;
before(async()=>{release=await require('./e2e-db-lock.cjs').lockE2EDatabase(source);const r=require('node:child_process').spawnSync(process.execPath,[require.resolve('prisma/build/index.js'),'migrate','deploy'],{env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stderr);for(const id of [room,other]){await db.member.create({data:{id,email:id+'@example.invalid',name:'테스트',nickname:'테스트',preferred_username:id,status:'CONFIRMED'}});await db.creator.create({data:{user_id:id,display_name:'채팅 테스트'}});}
 // 2026-12-09: rooms are off until the creator turns them on; the shared rooms here start switched on.
 for(const id of [room,other])await studio.settings({user:{sub:id}},true,true);});
after(async()=>{await db.userReport.deleteMany({where:{target_type:'CHAT_MESSAGE',reporter_id:{startsWith:'chat-alias:'}}});await db.moderationAction.deleteMany({where:{target_type:'CHAT_MESSAGE'}});await db.platformSetting.deleteMany({where:{key:{in:[chatSettingKey(room),chatSettingKey(other)]}}});await db.creatorChatMessage.deleteMany({where:{creator_id:{in:[room,other]}}});await db.creatorChatAlias.deleteMany({where:{creator_id:{in:[room,other]}}});await db.creatorQuestion.deleteMany({where:{creator_id:room}});await db.creator.deleteMany({where:{user_id:{in:[room,other]}}});await db.member.deleteMany({where:{id:{in:[room,other]}}});await db.$disconnect();await release?.();});
test('aliases: meaningful five syllables, stable cookie per room, unique participants, no identity leaks',async()=>{for(const name of CHAT_NAMES)assert.equal([...name].length,5,name);const a=visitor(),b=visitor();const first=await api.read(room,undefined,a.req,a.response),again=await api.read(room,undefined,a.req,a.response),second=await api.read(room,undefined,b.req,b.response);assert.match(first.nickname,/^[가-힣]{5}_\d{2}$/);assert.equal(first.nickname,again.nickname);assert.notEqual(first.nickname,second.nickname);assert.equal(a.response.options.httpOnly,true);assert.equal(a.response.options.sameSite,'lax');assert.equal(first.isOwner,false);const rows=await db.creatorChatAlias.findMany({where:{creator_id:room}});assert.ok(rows.every(r=>r.token_hash.length===64&&!JSON.stringify(r).includes(a.req.cookies.cf_creator_chat)));});
test('public messages immediately visible, legacy private questions stay private, creator status server assigned',async()=>{const a=visitor();await db.creatorQuestion.create({data:{creator_id:room,body:'기존 비공개 질문'}});const m=await api.send(room,'<script>alert(1)</script>',a.req,a.response);assert.equal(m.isCreator,false);const owner=await api.send(room,'크리에이터 답변',{user:{sub:room}},{});assert.equal(owner.isCreator,true);const read=await api.read(room,undefined,a.req,a.response);assert.ok(read.items.some(r=>r.id===m.id));assert.ok(read.items.some(r=>r.id===owner.id));assert.ok(!read.items.some(r=>r.body==='기존 비공개 질문'));for(const item of read.items){assert.deepEqual(Object.keys(item).sort(),['body','createdAt','id','isCreator','isPrivate','nickname']);}assert.ok(limits.some(l=>l[1]===5&&l[2]===10));await assert.rejects(api.send(room,'',a.req,a.response));await assert.rejects(api.send(room,'가'.repeat(301),a.req,a.response));});
test('owner-only deletion and room-bound cursors',async()=>{const a=visitor(),m=await api.send(room,'삭제할 메시지',a.req,a.response);await assert.rejects(studio.remove({user:{sub:other}},m.id),e=>e.getStatus()===404);await assert.rejects(api.read(other,m.id,a.req,a.response),e=>e.getStatus()===400);await studio.remove({user:{sub:room}},m.id);assert.ok(!(await api.read(room,undefined,a.req,a.response)).items.some(r=>r.id===m.id));const own=await studio.read({user:{sub:room}},undefined);assert.equal(own.isOwner,true);assert.equal(own.creatorId,room);});
test('pagination: newest window ascending and older window without cross-room rows',async()=>{for(let i=0;i<52;i++)await db.creatorChatMessage.create({data:{creator_id:other,nickname:'노래하는별_00',body:String(i),created_at:new Date(Date.UTC(2026,11,8,1,0,i))}});const a=visitor(),page=await api.read(other,undefined,a.req,a.response);assert.equal(page.items.length,50);assert.equal(page.items[0].body,'2');assert.ok(page.nextCursor);const older=await api.read(other,page.nextCursor,a.req,a.response);assert.deepEqual(older.items.map(m=>m.body),['0','1']);});

test('owner switch persists, isolates rooms, rejects malformed values, disables writes but preserves history',async()=>{
 const a=visitor(),initial=await api.read(room,undefined,a.req,a.response);assert.equal(initial.enabled,true);
 for(const value of ['false',0,null,{}])await assert.rejects(studio.settings({user:{sub:room}},value),e=>e.getStatus()===400);
 await assert.rejects(studio.settings({user:{sub:randomUUID()}},false),e=>e.getStatus()===404);
 await studio.settings({user:{sub:room}},false);
 assert.equal((await api.read(room,undefined,a.req,a.response)).enabled,false);assert.equal((await studio.read({user:{sub:room}},undefined)).enabled,false);
 assert.equal((await api.read(other,undefined,a.req,a.response)).enabled,true);
 const count=await db.creatorChatMessage.count({where:{creator_id:room}});
 for(const req of [a.req,{user:{sub:room}}])await assert.rejects(api.send(room,'꺼진 방 메시지',req,a.response),e=>e.getResponse().code==='CHAT_DISABLED');
 assert.equal(await db.creatorChatMessage.count({where:{creator_id:room}}),count);
 assert.equal((await api.read(room,undefined,a.req,a.response)).items.length,0,'unused room is not public');assert.equal((await studio.read({user:{sub:room}},undefined)).items.length,initial.items.length,'owner history remains');
 await studio.settings({user:{sub:room}},true,true);await api.send(room,'다시 시작',a.req,a.response);assert.equal((await studio.read({user:{sub:room}},undefined)).enabled,true);
});
test('disable wins over a send which passed the initial enabled check',async()=>{
 const a=visitor();await api.read(room,undefined,a.req,a.response);let reached,release;
 const waiting=new Promise(r=>reached=r),gate=new Promise(r=>release=r);let first=true;
 const slow=new CreatorChatController(db,config,{limit:async()=>{if(first){first=false;reached();await gate;}}});
 const sent=slow.send(room,'경합 중인 메시지',a.req,a.response);
 await waiting;await studio.settings({user:{sub:room}},false);release();
 await assert.rejects(sent,e=>e.getResponse().code==='CHAT_DISABLED');
 assert.equal(await db.creatorChatMessage.count({where:{creator_id:room,body:'경합 중인 메시지'}}),0);
 await studio.settings({user:{sub:room}},true,true);
});

test('only the author edits; anonymous ownership is bound to cookie and room',async()=>{
 const a=visitor(),b=visitor(),m=await api.send(room,'수정 전',a.req,a.response),owner=await api.send(room,'주인 원문',{user:{sub:room}},{});
 await assert.rejects(api.edit(room,m.id,'다른 사람',b.req,b.response),e=>e.getStatus()===404);
 await assert.rejects(api.edit(room,m.id,'주인도 수정 금지',{user:{sub:room}},{}),e=>e.getStatus()===404);
 await assert.rejects(api.edit(other,m.id,'다른 방',a.req,a.response),e=>e.getStatus()===404);
 await assert.rejects(api.edit(room,owner.id,'위조',a.req,a.response),e=>e.getStatus()===404);
 await assert.rejects(api.edit(room,m.id,' ',a.req,a.response),e=>e.getStatus()===400);
 await assert.rejects(api.edit(room,m.id,'가'.repeat(301),a.req,a.response),e=>e.getStatus()===400);
 const edited=await api.edit(room,m.id,'수정 후',a.req,a.response);assert.equal(edited.body,'수정 후');assert.equal(edited.id,m.id);assert.equal(new Date(edited.createdAt).toISOString(),new Date(m.createdAt).toISOString());
 assert.equal((await api.read(room,undefined,b.req,b.response)).items.find(x=>x.id===m.id).body,'수정 후');
 assert.equal((await api.edit(room,owner.id,'주인 수정',{user:{sub:room}},{})).body,'주인 수정');
 await assert.rejects(api.remove(room,m.id,b.req,b.response),e=>e.getStatus()===404);
 await api.remove(room,m.id,a.req,a.response);
 await assert.rejects(api.edit(room,m.id,'삭제 후 수정',a.req,a.response),e=>e.getStatus()===404);
});


test('private messages are owner-only across list, cursor and author mutation; restore keeps content',async()=>{
 const a=visitor(),b=visitor(),message=await api.send(room,'나만 보관할 메시지',a.req,a.response);
 for(const value of ['true',null,1])await assert.rejects(studio.visibility({user:{sub:room}},message.id,value),e=>e.getStatus()===400);
 await assert.rejects(studio.visibility({user:{sub:other}},message.id,true),e=>e.getStatus()===404);
 await studio.visibility({user:{sub:room}},message.id,true);
 for(const v of [a,b]){
  assert.ok(!(await api.read(room,undefined,v.req,v.response)).items.some(x=>x.id===message.id));
  await assert.rejects(api.read(room,message.id,v.req,v.response),e=>e.getStatus()===400);
 }
 const own=(await studio.read({user:{sub:room}},undefined)).items.find(x=>x.id===message.id);assert.equal(own.body,message.body);assert.equal(own.isPrivate,true);
 assert.ok((await api.read(room,undefined,{user:{sub:room}},{})).items.some(x=>x.id===message.id));
 await assert.rejects(api.edit(room,message.id,'비공개 원문 바꾸기',a.req,a.response),e=>e.getStatus()===404);
 await assert.rejects(api.remove(room,message.id,a.req,a.response),e=>e.getStatus()===404);
 await studio.visibility({user:{sub:room}},message.id,false);
 assert.equal((await api.read(room,undefined,b.req,b.response)).items.find(x=>x.id===message.id).body,message.body);
 await api.remove(room,message.id,a.req,a.response);
 await assert.rejects(studio.visibility({user:{sub:room}},message.id,false),e=>e.getStatus()===404);
});


test('visibility and activation are separate, dependent, persistent and legacy paused rooms stay visible',async()=>{
 const a=visitor();await studio.settings({user:{sub:room}},true,true);const m=await api.send(room,'활성화 전환 검증',a.req,a.response);
 await studio.settings({user:{sub:room}},undefined,false);
 assert.deepEqual(await api.availability(room),{enabled:true,active:false});assert.ok((await api.read(room,undefined,a.req,a.response)).items.some(x=>x.id===m.id));
 await assert.rejects(api.send(room,'비활성 전송',a.req,a.response),e=>e.getResponse().code==='CHAT_DISABLED');
 await studio.settings({user:{sub:room}},false);assert.deepEqual(await api.availability(room),{enabled:false,active:false});assert.equal((await api.read(room,undefined,a.req,a.response)).items.length,0);
 await assert.rejects(studio.settings({user:{sub:room}},undefined,true),e=>e.getStatus()===400);
 await studio.settings({user:{sub:room}},true);assert.deepEqual(await api.availability(room),{enabled:true,active:false});await studio.settings({user:{sub:room}},undefined,true);await api.send(room,'활성화 후 전송',a.req,a.response);
 await db.platformSetting.update({where:{key:chatSettingKey(room)},data:{value:{enabled:false}}});assert.deepEqual(await api.availability(room),{enabled:true,active:false});
 await studio.settings({user:{sub:room}},undefined,true);assert.deepEqual(await api.availability(room),{enabled:true,active:true});
});

test('2026-12-09 opt-in: a creator who never chose has no chat tab, no messages and no writes',async()=>{
 const fresh=randomUUID();await db.member.create({data:{id:fresh,email:fresh+'@example.invalid',name:'테스트',nickname:'테스트',preferred_username:fresh,status:'CONFIRMED'}});await db.creator.create({data:{user_id:fresh,display_name:'새 크리에이터'}});
 try{
  const a=visitor();assert.deepEqual(await api.availability(fresh),{enabled:false,active:false});
  const read=await api.read(fresh,undefined,a.req,a.response);assert.equal(read.enabled,false);assert.equal(read.items.length,0);
  await assert.rejects(api.send(fresh,'기본값 전송',a.req,a.response),e=>e.getResponse().code==='CHAT_DISABLED');
  assert.equal(await db.creatorChatMessage.count({where:{creator_id:fresh}}),0);
  await studio.settings({user:{sub:fresh}},true,true);assert.deepEqual(await api.availability(fresh),{enabled:true,active:true});
 }finally{await db.platformSetting.deleteMany({where:{key:chatSettingKey(fresh)}});await db.creatorChatAlias.deleteMany({where:{creator_id:fresh}});await db.creator.deleteMany({where:{user_id:fresh}});await db.member.deleteMany({where:{id:fresh}});}
});
test('2026-12-09 report: anyone reports a public message once into the admin queue; private/other-room/bad reason rejected',async()=>{
 await studio.settings({user:{sub:room}},true,true);
 const a=visitor(),b=visitor(),m=await api.send(room,'신고 대상',a.req,a.response);
 await assert.rejects(api.report(room,m.id,'NOPE',b.req,b.response),e=>e.getStatus()===400);
 await assert.rejects(api.report(other,m.id,'SPAM',b.req,b.response),e=>e.getStatus()===404);
 await api.report(room,m.id,'SPAM',b.req,b.response);await api.report(room,m.id,'SPAM',b.req,b.response);
 const rows=await db.userReport.findMany({where:{target_type:'CHAT_MESSAGE',target_id:m.id}});assert.equal(rows.length,1,'duplicate pending report ignored');assert.match(rows[0].reporter_id,/^chat-alias:/);
 assert.ok(limits.some(l=>String(l[0]).startsWith('creator-chat-report-ip:')&&l[1]===10&&l[2]===3600));
 const hidden=await api.send(room,'나만 보기 대상',a.req,a.response);await studio.visibility({user:{sub:room}},hidden.id,true);
 await assert.rejects(api.report(room,hidden.id,'SPAM',b.req,b.response),e=>e.getStatus()===404);
});
test('2026-12-09 block: owner blocks the anonymous writer, who can read but not send; unblock restores; other rooms unaffected',async()=>{
 await studio.settings({user:{sub:room}},true,true);
 const a=visitor(),b=visitor(),m=await api.send(room,'차단될 작성자',a.req,a.response),owner=await api.send(room,'주인 글',{user:{sub:room}},{});
 await assert.rejects(studio.block({user:{sub:other}},m.id),e=>e.getStatus()===404);
 await assert.rejects(studio.block({user:{sub:room}},owner.id),e=>e.getStatus()===404,'the owner cannot block themself');
 assert.equal((await studio.block({user:{sub:room}},m.id)).blocked,true);
 await assert.rejects(api.send(room,'차단 후 전송',a.req,a.response),e=>e.getResponse().code==='CHAT_BLOCKED');
 const read=await api.read(room,undefined,a.req,a.response);assert.equal(read.blocked,true);assert.equal((await api.read(room,undefined,b.req,b.response)).blocked,false);
 await api.send(room,'다른 방문자는 가능',b.req,b.response);await api.send(other,'다른 방은 가능',a.req,a.response);
 const list=await studio.blocks({user:{sub:room}});assert.ok(list.items.some(x=>x.nickname===m.nickname));
 await assert.rejects(studio.unblock({user:{sub:other}},list.items[0].id),e=>e.getStatus()===404);
 await studio.unblock({user:{sub:room}},list.items.find(x=>x.nickname===m.nickname).id);await api.send(room,'해제 후 전송',a.req,a.response);
});
test('2026-12-09 admin: lists chat messages with writer alias and removes one with a moderation record',async()=>{
 await studio.settings({user:{sub:room}},true,true);
 const {adminChatMessages,removeChatMessage}=require('../dist/src/platform/moderation');
 const a=visitor(),m=await api.send(room,'운영자 삭제 대상',a.req,a.response);
 const listed=(await adminChatMessages(db,{creatorId:room,nickname:m.nickname})).items;assert.ok(listed.every(x=>x.nickname===m.nickname));assert.ok(listed.some(x=>x.id===m.id&&x.creatorName==='채팅 테스트'));
 const admin={id:randomUUID()};await removeChatMessage(db,admin,m.id,{reason:'명예훼손 신고'});
 assert.ok(!(await api.read(room,undefined,a.req,a.response)).items.some(x=>x.id===m.id));
 const action=await db.moderationAction.findFirst({where:{target_type:'CHAT_MESSAGE',target_id:m.id}});assert.equal(action.action,'chat.removed');assert.equal(action.reason,'명예훼손 신고');
 assert.equal((await removeChatMessage(db,admin,m.id,{reason:'중복'})).message,'이미 삭제된 메시지입니다.');
 await assert.rejects(removeChatMessage(db,admin,randomUUID(),{reason:'없음'}),e=>e.getStatus()===404);
 await assert.rejects(removeChatMessage(db,admin,m.id,{}),e=>e.getStatus()===400,'reason required');
});
