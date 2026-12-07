require('reflect-metadata');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ConfigService}=require('@nestjs/config');
const {LegalDocumentsService,LEGAL_NOTICE_DATE,NEXT_TERMS_EFFECTIVE}=require('../dist/src/platform/legal-documents');
const {PlatformAuthService}=require('../dist/src/platform/auth.service');
const {PlatformService}=require('../dist/src/platform/service');
const {publishedCatalog,blockedCatalog}=require('./legal-fixture.cjs');
const error=code=>e=>e.getResponse().code===code;
// 2026-11-23 generic.1 replaces the detailed privacy text; checks of the earlier detailed wording read the day before it.
const XADS_DAY=new Date('2026-11-22T12:00:00+09:00');
const currentPrivacy=legal=>new RegExp('^'+legal.catalog().documents.privacy.version.replace(/\./g,'\\.')+':[0-9a-f]{64}$');
test('the released documents are in force with no open items: terms/policy from 2026-11-06, collection/marketing from 2026-10-30',()=>{
 const source=new LegalDocumentsService();assert.deepEqual(source.catalog().blockers,[]);assert.equal(source.signup().signupReady,true);
 // 2026-11-06 user decision: the merged revision is now the single version in force, so terms/policy carry that day.
 for(const d of [source.catalog(new Date('2026-11-16T12:00:00+09:00')).documents.policy]){assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-06');assert.equal(d.effectiveAt,'2026-11-06');assert.doesNotMatch(d.version,/draft/);}
 // 2026-11-13: the partner revision of article 6 (only partners withdraw) is in force from its deploy day.
 {const d=source.catalog(new Date('2026-11-13T00:00:00+09:00')).documents.terms;assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-13');assert.equal(d.effectiveAt,'2026-11-13');assert.equal(d.version,'2026-11-13.partner.1');}
 // 2026-11-18: the advertising consent was revised (reward disclosure); before that day it is the 2026-10-30 release.
 for(const d of [source.catalog(XADS_DAY).collection,source.catalog(new Date('2026-11-17T23:59:00+09:00')).marketing]){assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-10-22');assert.equal(d.effectiveAt,'2026-10-30');assert.doesNotMatch(d.version,/draft/);}
 assert.equal(source.catalog().upcoming,undefined,'nothing pending');
 // The privacy policy was revised on the notice day of the merged revision (2026-11-02 user decision) and applies from that day.
 const p=source.catalog(XADS_DAY).documents.privacy;assert.equal(p.status,'published');assert.equal(p.publishedAt,'2026-11-22');assert.equal(p.effectiveAt,'2026-11-22');assert.equal(p.version,'2026-11-22.x-ads.1');assert.match(JSON.stringify(p),/16\. 대표 기능: AI 사진 편집/);assert.match(JSON.stringify(p),/최대 30일/);assert.match(JSON.stringify(p),/의미 검색 기능\(임베딩\)/);assert.match(JSON.stringify(p),/무작위 익명 ID/);assert.match(JSON.stringify(p),/최근 50개/);assert.doesNotMatch(JSON.stringify(p),/새로고침·새 대화 시 삭제/);assert.match(JSON.stringify(p),/cf_post_visitor/);
 const privacy=JSON.stringify(source.catalog().documents.privacy);for(const pending of ['시행 전','개방 전','확정하지 않았','아직 자동 삭제'])assert.ok(!privacy.includes(pending),pending);
 for(const recipient of ['Amazon Web Services Korea LLC','Google Asia Pacific Pte. Ltd.','Telegram Messenger Inc.'])assert.ok(privacy.includes(recipient),recipient);
});
test('an open item still blocks signup while the documents stay readable, including E2E env',async()=>{
 const legal=new LegalDocumentsService();legal.catalog=blockedCatalog;assert.equal(legal.signup().published,false);assert.equal(legal.signup().documentsPublished,true);assert.equal(legal.signup().signupReady,false);
 assert.throws(()=>legal.consents({}),error('POLICY_NOT_PUBLISHED'));
 // An invited email still waits for published terms; a non-invited email gets the beta notice first.
 // No console invite exists for the stranger, so only the env allowlist can admit it.
 const auth=new PlatformAuthService({signupInvite:{findFirst:async()=>null}}, {},{sendCode(){throw Error('must not send');}}, new ConfigService({BETA_MODE:'true',SIGNUP_EMAIL_ALLOWLIST:'synthetic@example.invalid'}),legal);
 await assert.rejects(auth.requestCode('synthetic@example.invalid'),error('POLICY_NOT_PUBLISHED'));
 await assert.rejects(auth.requestCode('stranger@example.invalid'),e=>e.getResponse().code==='SIGNUP_INVITE_REQUIRED'&&e.getResponse().message==='현재 기간(~26년 11월)에는 사전 협의된 유저만 가입할 수 있습니다. 빠른 시일 내에 그랜드 오픈을 준비하겠습니다.');
 assert.ok(legal.catalog().documents.privacy.sections.some(s=>s.body.includes('좋아하는일해야지')));
});
test('public documents ignore database legal rows, while database notices still work',async()=>{
 const db={serviceDocument:{findMany:async()=>[{kind:'privacy',title:'INJECTED DATABASE POLICY',content:{sections:[{body:'wrong'}]}},{id:'notice',kind:'notice',title:'공지',category:'안내',updated_at:new Date(),content:{paragraphs:['공지 내용']}}]}};
 const common=await new PlatformService(db).common();assert.equal(common.legal.privacy.title,'개인정보처리방침');assert.equal(common.notices[0].title,'공지');assert.ok(!JSON.stringify(common).includes('INJECTED DATABASE POLICY'));
});
test('all accepted documents must match displayed content versions; optional marketing is independent',()=>{
 const legal=new LegalDocumentsService();legal.catalog=publishedCatalog;
 const agreement=legal.signup();assert.equal(agreement.published,true);
 for(const policyVersions of [undefined,{}, {...agreement.versions,terms:'stale'}, {...agreement.versions,privacy:'forged'}])assert.throws(()=>legal.consents({policyVersions}),error('POLICY_VERSION_CHANGED'));
 const records=legal.consents({policyVersions:agreement.versions,marketing:false});assert.equal(records.length,2);assert.deepEqual(records[1].document_snapshot.document,agreement.documents.privacy);assert.deepEqual(records[1].document_snapshot.collection,agreement.collection);
 assert.equal(records[1].document_snapshot.acknowledgement,'privacy-notice');
 const changedMarketing={...agreement.versions,marketing:'old'};assert.equal(legal.consents({policyVersions:changedMarketing,marketing:false}).length,2);assert.throws(()=>legal.consents({policyVersions:changedMarketing,marketing:true}),error('POLICY_VERSION_CHANGED'));assert.equal(legal.consents({policyVersions:agreement.versions,marketing:true}).length,3);
});
test('future documents remain inactive and a content edit invalidates its previous identifier',()=>{
 const legal=new LegalDocumentsService(),c=publishedCatalog();legal.catalog=()=>structuredClone(c);const before=legal.signup();
 c.collection.sections[0].body+=' changed';assert.notEqual(legal.signup().versions.privacy,before.versions.privacy);assert.throws(()=>legal.consents({policyVersions:before.versions}),error('POLICY_VERSION_CHANGED'));
 c.documents.terms.effectiveAt='2999-01-01';assert.equal(legal.signup().published,false);
});
test('document output is isolated from consumer mutation and has no executable HTML',()=>{
 const legal=new LegalDocumentsService(),c=legal.catalog();c.documents.terms.sections=[];assert.ok(legal.catalog().documents.terms.sections.length>0);
 for(const d of [...Object.values(legal.catalog().documents),legal.catalog().collection,legal.catalog().marketing])for(const section of d.sections){assert.ok(section.title&&section.body);assert.doesNotMatch(section.body,/<script|<iframe|javascript:/i);for(const l of section.links||[])assert.match(l.href,/^https:\/\//);}
});

test('admin cannot create or repurpose legal documents through the generic document endpoint',async()=>{
 const {PlatformAdminController}=require('../dist/src/platform/admin.controller');
 const controller=new PlatformAdminController({db:{$transaction:fn=>fn({serviceDocument:{findUnique:async()=>({kind:'privacy'}),update:()=>{throw Error('must not update');}}})}});
 const req={admin:{role:'SUPER_ADMIN',user_sub:'synthetic'}};
 for(const kind of ['terms','privacy','policy'])await assert.rejects(controller.document({kind,published:true,content:{}},req),error('INVALID_DOCUMENT'));
 await assert.rejects(controller.document({id:'legacy-policy',kind:'notice',title:'Changed',published:true,content:{}},req),error('CODE_MANAGED_DOCUMENT'));
});
test('privacy policy and signup notice name the CI value explicitly (KG Inicis Kakao certificate requirement)',()=>{
 const c=new LegalDocumentsService().catalog(),text=d=>d.sections.map(s=>s.body).join('\n');
 assert.match(text(c.documents.privacy),/암호화된 이용자 확인값\(CI\)/);
 assert.match(text(c.collection),/암호화된 이용자 확인값\(CI\)/);
});
test('creator terms let an individual agreement override the default fee and payout terms without retroactive effect',()=>{
 const body=new LegalDocumentsService().catalog().documents.terms.sections.find(s=>s.title.startsWith('6.')).body;
 assert.match(body,/개별로 합의한 경우 그 합의가 이 조의 기본 기준보다 우선합니다/);assert.match(body,/소급하지 않습니다/);assert.match(body,/총 공제율은 20%/);
});
test('privacy policy describes the actual withdrawal purge: 30-day grace, erased fields, deleted posts, anonymized comments',()=>{
 const body=new LegalDocumentsService().catalog(XADS_DAY).documents.privacy.sections.find(s=>s.title.startsWith('7.')).body;
 assert.match(body,/탈퇴 후 30일 동안은/);assert.match(body,/작성한 게시물을 삭제합니다/);assert.match(body,/“탈퇴한 사용자”로 표시/);
 assert.doesNotMatch(body,/회원 정보 전체를 파기하지 않습니다/);
});
// 2026-11-06 user decision: no real users and no real charges, so this is published as the single version in force
// from the deploy day. There is no upcoming document and no scheduled-amendment window to honour.
test('2026-11-11 payout revision: article 6 states the company transfer from the announced start, article 4 keeps no real charges',()=>{
 const legal=new LegalDocumentsService(),{PAYOUT_TERMS_DATE}=require('../dist/src/platform/legal-documents');assert.equal(PAYOUT_TERMS_DATE,'2026-11-11');
 const before=legal.catalog(new Date('2026-11-10T23:59:00+09:00')).documents.terms,after=legal.catalog(new Date('2026-11-11T00:00:00+09:00')).documents.terms;
 assert.equal(before.version,'2026-11-06.4');assert.equal(after.version,'2026-11-11.payout.1');assert.equal(legal.catalog(new Date('2026-11-12T23:59:00+09:00')).documents.terms.version,'2026-11-11.payout.1');
 const body=title=>after.sections.find(s=>s.title===title).body;
 assert.match(body('6. 크리에이터 수수료·정산·출금'),/회사가 공지한 시작일부터 회사가 확인한 본인 명의 정산 계좌로 회사가 직접 이체/);assert.doesNotMatch(JSON.stringify(after),/실제 출금을 처리하지 않습니다|청구와 출금을 하지 않습니다/);
 assert.match(body('4. 결제와 자동 갱신'),/베타에서는 실제 청구를 하지 않습니다\. 크리에이터 출금은 제6조에 따릅니다/);
 assert.deepEqual(after.sections.map(s=>s.title),before.sections.map(s=>s.title),'no section added or dropped');
 for(const s of after.sections)if(!/^[46]\./.test(s.title))assert.equal(s.body,before.sections.find(x=>x.title===s.title).body,s.title);
 assert.match(after.notice,/2026년 11월 11일 개정/);assert.equal(legal.signup().published,true);
});

// 2026-11-12 user decision (ask-me): the verified badge marks a signed partnership contract and only partners withdraw.
// Applied from the deploy day (2026-11-13 KST); only article 6 changes.
test('2026-11-13 partner revision: article 6 limits withdrawals to partner creators and keeps the account/PIN and hold rules',()=>{
 const legal=new LegalDocumentsService(),{PARTNER_TERMS_DATE}=require('../dist/src/platform/legal-documents');assert.equal(PARTNER_TERMS_DATE,'2026-11-13');
 const before=legal.catalog(new Date('2026-11-12T23:59:00+09:00')).documents.terms,after=legal.catalog(new Date('2026-11-13T00:00:00+09:00')).documents.terms;
 assert.equal(before.version,'2026-11-11.payout.1');assert.equal(after.version,'2026-11-13.partner.1');assert.equal(legal.catalog(new Date('2026-11-14T12:00:00+09:00')).documents.terms.version,'2026-11-13.partner.1');assert.equal(legal.catalog(new Date('2026-12-06T12:00:00+09:00')).documents.terms.version,'2026-11-20.guest-daily.1');
 const six=after.sections.find(s=>s.title==='6. 크리에이터 수수료·정산·출금').body;
 assert.match(six,/파트너십 계약을 맺은 크리에이터\(프로필에 인증 배지 표시\)만 신청할 수 있습니다/);assert.match(six,/정산 계좌와 출금 비밀번호는 계약 전에도 미리 등록할 수 있습니다/);
 assert.match(six,/인증 배지가 해제되면 아직 지급되지 않은 출금 신청은 보류되며, 잔액은 그대로 유지됩니다/);assert.match(six,/출금에는 본인 명의 정산 계좌의 확인과 별도 출금 인증이 필요합니다/);
 for(const s of after.sections)if(!s.title.startsWith('6.'))assert.equal(s.body,before.sections.find(x=>x.title===s.title).body,s.title);
 assert.match(after.notice,/2026년 11월 13일 개정/);assert.match(after.notice,/2026년 11월 11일 개정/);
});

// 2026-11-13: the signup gate used the UTC day while catalog() uses the KST day, so a revision effective at KST midnight
// kept signup closed until 09:00 KST. Both now use the KST day.
test('signup stays open right after KST midnight on a revision day',t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-15T00:30:00+09:00')});
 try{const s=new LegalDocumentsService().signup();assert.equal(s.documents.terms.version,'2026-11-15.open.1');assert.equal(s.published,true);assert.equal(s.signupReady,true);}
 finally{t.mock.timers.reset();}
});

test('the revision is the single version in force from its KST effective day, with no upcoming document',()=>{
 const legal=new LegalDocumentsService(),after=legal.catalog(new Date('2026-11-06T00:00:00+09:00'));
 assert.equal(LEGAL_NOTICE_DATE,'2026-11-06');assert.equal(NEXT_TERMS_EFFECTIVE,LEGAL_NOTICE_DATE,'in force from the deploy day, not 30 days later');
 assert.equal(after.documents.terms.version,'2026-11-06.4');assert.equal(after.documents.policy.version,'2026-11-06.1');
 assert.equal(after.upcoming,undefined,'nothing is pending any more');
 assert.equal(after.documents.terms.effectiveAt,'2026-11-06');assert.equal(after.documents.terms.status,'published');
 // 시행일 전날은 이전 본이 보이고, 그 이후로는 계속 이 본이다.
 const before=legal.catalog(new Date('2026-11-05T23:59:00+09:00'));
 assert.equal(before.documents.terms.version,'2026-10-30.3');assert.equal(before.upcoming.effectiveAt,'2026-11-06');
 assert.equal(legal.catalog(new Date('2026-11-10T23:59:00+09:00')).documents.terms.version,'2026-11-06.4');
 const terms=JSON.stringify(after.documents.terms);
 for(const added of ['11. 콩','10%를 공제','미수금','신고한 회원에게 앱 알림','볼 수 없는 멤버십 전용 게시물에는 후원할 수 없습니다','오픈베타','회사가 부담하여 신고·납부','화요일 23:59','다음 영업일','친구 초대 보상 등으로 무상 지급한 프로모션콩','받은 회원이 환불하거나 출금할 수 없습니다','프로모션콩으로 후원해 크리에이터가 받은 콩은 일반 후원 콩과 같이 제6조 기준에 따라 출금할 수 있습니다','12. 친구 초대','남은 콩을 회수','https://crefans.com/핸들','끌 수 없습니다','지급일로부터 1년간 쓸 수 있으며','2026년 11월 6일부터 적용합니다','통신판매업 신고번호: 2026-서울관악-2144'])assert.ok(terms.includes(added),added);
 for(const removed of ['17개 계정','프로모션콩은 환불·출금 대상이 아닙니다','법정 원천징수는 별도','세금 처리 방식(원천징수 여부 포함)','공휴일·신청 마감 등 세부 일정','운영자가 지급한 프로모션콩','지급일로부터 5년간 쓸 수 있으며','30일 뒤에 시행','2026년 12월','통신판매업을 신고하고 신고번호를','통신판매업 신고번호는 확인 중'])assert.ok(!terms.includes(removed),removed);
 const privacy=JSON.stringify(before.documents.privacy);
 for(const added of ['메타데이터를 제거','운영자가 통장 사본 등으로 확인','처리를 마친 날부터 3년','회원 정보 파기 후 5년','재사용 금지 목록','ab***@n***.com','해시 값(앞 12자리)','edpo.com/telegram-gdpr-data-request'])assert.ok(privacy.includes(added),added);
 for(const removed of ['본인확인된 예금주명','문의·신고 기록은','요청·기록·회원·거래 식별자'])assert.ok(!privacy.includes(removed),removed);
});

test('upcoming terms separate the new30-day event from unchanged existing grants',()=>{const c=new LegalDocumentsService().catalog(new Date('2026-11-03T00:00:00Z')),text=JSON.stringify(c.upcoming.documents.terms);assert.match(text,/30일\(720시간\)/);assert.match(text,/기존 지급분의 사용기한이나 이미 후원한 크리에이터의 수익은 변경하지/);assert.equal(c.documents.terms.version,'2026-10-30.3');});

test('guide AI privacy notice distinguishes optional requests, provider retention and ordinary guide use',()=>{
 const c=new LegalDocumentsService().catalog(XADS_DAY).documents.privacy;
 const body=c.sections.find(s=>s.title.startsWith('15.')).body;
 for(const value of ['OpenAI OpCo, LLC','privacy@openai.com','HTTPS','기본 최대 30일','회원 탈퇴는 필요하지 않습니다','이전 대화','모델 학습','DB나 요청 로그에 저장하지'])assert.ok(body.includes(value),value);
 assert.match(c.sections.find(s=>s.title.startsWith('8.')).body,/OpenAI OpCo, LLC/);
 assert.match(c.sections.find(s=>s.title.startsWith('9.')).body,/이 기능을 이용하지 않아도/);
 assert.ok(c.sections.find(s=>s.title.startsWith('10.')).body.includes('cf_post_visitor'));
});
test('privacy article 8 discloses Modusign as the e-contract processor (2026-11-12 ask-me)',()=>{
 const p=new LegalDocumentsService().catalog(XADS_DAY).documents.privacy;
 assert.equal(p.version,'2026-11-22.x-ads.1');assert.equal(p.effectiveAt,'2026-11-22');assert.equal(p.status,'published');
 const s8=p.sections.find(s=>s.title==='8. 처리 위탁과 제3자 제공');
 assert.match(s8.body,/전자계약 체결·보관을 주식회사 모두싸인에 위탁/);
 assert.ok(s8.links.some(l=>l.href==='https://support.modusign.co.kr/ko/articles/9ae892d6'),'links to Modusign privacy policy');
 // earlier additions stay in place
 for(const kept of ['OpenAI OpCo, LLC에 위탁합니다','Amazon Web Services'])assert.ok(JSON.stringify(p).includes(kept),kept);
 assert.ok(!p.sections.find(s=>s.title==='9. 국외 이전').body.includes('모두싸인'),'article 9 unchanged by user decision');
});
test('non-business creators: RRN processing basis and 5-year retention are disclosed (2026-11-12 ask-me)',()=>{
 const p=new LegalDocumentsService().catalog(XADS_DAY).documents.privacy,by=t=>p.sections.find(s=>s.title===t).body;
 assert.match(by('4. 구독·결제·정산 정보'),/주민등록번호를 처리합니다\(개인정보 보호법 제24조의2제1항제1호, 소득세법 제127조·제164조/);
 assert.match(by('7. 보유기간과 파기'),/국세기본법 제85조의3에 따라 해당 과세기간의 법정신고기한부터 5년간/);
 assert.match(by('8. 처리 위탁과 제3자 제공'),/사업자등록번호가 없는 크리에이터의 주민등록번호/);
 // signup still never asks for it
 assert.match(by('2. 회원가입·인증·계정 정보'),/주민등록번호 원문을 신규 가입 API의 필수 입력으로 받지 않습니다/);
});

test('AI failure diagnostics disclose encrypted 30-day prompt retention and operator access',()=>{const p=new LegalDocumentsService().catalog(XADS_DAY).documents.privacy;const text=p.sections.find(s=>s.title==='7. 보유기간과 파기').body;assert.match(text,/질문 내용과 선택 옵션은 성공·실패와 관계없이/);assert.match(text,/암호화하여 요청 시점부터/);assert.match(text,/요청 시점부터 30일 보관한 뒤 파기/);assert.match(text,/권한을 가진 운영자만 조회/);});

test('privacy discloses BytePlus generation and OpenAI moderation with overseas transfer details (2026-11-15 ask-me)',()=>{
 const p=new LegalDocumentsService().catalog(new Date('2026-11-15T09:00:00+09:00')).documents.privacy,s8=p.sections.find(s=>s.title==='8. 처리 위탁과 제3자 제공'),s16=p.sections.find(s=>s.title==='16. 선택 기능: 스튜디오 AI 사진 편집');
 assert.match(s8.body,/사진 생성을 Byteplus Pte\. Ltd\.\(BytePlus ModelArk\)에, 요청 문구·사진의 유해성 검사를 OpenAI OpCo, LLC에 위탁/);assert.doesNotMatch(s8.body,/사진 편집·유해성 검사를 OpenAI/);
 for(const needle of ['Byteplus Pte. Ltd.','privacy@byteplus.com','말레이시아, 인도네시아 및/또는 EU·EEA','180일','모델 학습에 쓰지 않습니다','OpenAI OpCo, LLC','회원 ID·이메일·이름·결제 정보·접속 IP는 AI 공급사에 보내지 않습니다','회원 탈퇴는 필요하지 않습니다'])assert.ok(s16.body.includes(needle),needle);
 assert.ok(s16.links.some(l=>l.href.includes('BytePlus_ModelArk_Data_Processing')));assert.doesNotMatch(s16.body,/익명 식별값/);
});

test('2026-11-15 sync revision: article 11 states bean charge limits and article 13 states AI photo usage rules',()=>{
 const legal=new LegalDocumentsService(),t=legal.catalog(new Date('2026-11-15T00:00:00+09:00')).documents.terms;
 assert.equal(t.version,'2026-11-15.open.1');assert.equal(t.effectiveAt,'2026-11-15');assert.equal(legal.catalog(new Date('2026-11-14T23:59:00+09:00')).documents.terms.version,'2026-11-13.partner.1');
 const bean=t.sections.find(s=>s.title==='11. 콩').body;assert.match(bean,/한 번에 최대 900콩\(99,000원\), 한국 시간 하루 200,000원/);
 const {beanPolicy}=require('../dist/src/platform/bean-policy');assert.equal(beanPolicy.maxChargeQuantity,900);assert.equal(beanPolicy.dailyChargeLimitKrw,200000);
 const ai=t.sections.find(s=>s.title==='13. 스튜디오 AI 사진 편집과 횟수권').body;
 const {AI_PHOTO_DAILY_LIMIT}=require('../dist/src/platform/ai-photo');const {AI_HEART_DAILY_CAP}=require('../dist/src/platform/ai-photo-hearts');
 assert.equal(AI_PHOTO_DAILY_LIMIT,10);assert.equal(AI_HEART_DAILY_CAP,100);
 for(const needle of ['무료 생성은 하루 10회','오전 9시','최대 30하트','하루 최대 100하트','10하트마다 생성 1회','무료 횟수, 하트로 받은 횟수, 구매한 횟수권 순서','안전 기준에 걸려 거절되면 무료 횟수는 사용한 것','구매 당시 1회 단가','16번 항목'])assert.ok(ai.includes(needle),needle);
 assert.doesNotMatch(ai,/소멸/);
 for(const needle of [])assert.ok(ai.includes(needle),needle);
 assert.deepEqual(t.sections.slice(0,12).map(s=>s.title),legal.catalog(new Date('2026-11-14T12:00:00+09:00')).documents.terms.sections.map(s=>s.title));
});

// 2026-11-15 user decision: signed-out AI photo trial is disclosed before it ships (section 17 + cookie note in section 10).
test('privacy 2026-11-15.guest.1 discloses the signed-out AI photo trial: cookie, IP hash, limits, 24h public, claim, retention, transfer',async()=>{
 const p=new LegalDocumentsService().catalog(XADS_DAY).documents.privacy;assert.equal(p.version,'2026-11-22.x-ads.1');
 const guest=p.sections.find(s=>s.title==='17. 대표 기능: 비회원 AI 사진 체험');assert.ok(guest);
 for(const phrase of ['cf_guest','최대 30일','서버 보안키로 변환','감사 기록 기준(2년)','AI로 만든 사진만','브라우저당 하루 체험 이용권 3장','매일 오전 9시','그날 첫 게시글을 올리거나 체험 결과 사진을 처음 공유하면','빠르게 0.5장·표준 1장·정밀하게 2장','적용되는 수량은 체험 화면에 표시','하루 10회','하루 200회','24시간','비공개','같은 브라우저','게시 후 30일','16항과 같습니다','동의'])assert.ok(guest.body.includes(phrase),phrase);
 assert.match(p.sections.find(s=>s.title==='10. 쿠키와 자동 수집').body,/cf_guest를 최대 30일/);
 // The 30-day guest post retention of this (historical) text became 10 years in generic.4 (2026-11-23), so it is no longer a code constant.
 const {GUEST_AI_LIMIT,GUEST_POST_REWARD,GUEST_SHARE_REWARD,GUEST_IP_DAILY,GUEST_DAILY_TOTAL,GUEST_POST_HOURS}=require('../dist/src/platform/guest');
 assert.deepEqual([GUEST_AI_LIMIT,GUEST_POST_REWARD,GUEST_SHARE_REWARD,GUEST_IP_DAILY,GUEST_DAILY_TOTAL,GUEST_POST_HOURS],[3,3,3,10,200,24],'policy numbers match the code');
});

// 2026-11-15 user decisions (/ask-me after night-work): article 2 states open signup, article 6 states selling before the
// partnership contract; privacy 13 drops "invite beta", section 17 describes the IP value truthfully.
test('2026-11-15 open revision: signup open to adults, selling before the contract, honest IP wording',()=>{
 const legal=new LegalDocumentsService(),c=legal.catalog(new Date('2026-11-15T12:00:00+09:00')),t=c.documents.terms,p=c.documents.privacy,by=(d,title)=>d.sections.find(s=>s.title===title).body;
 assert.equal(t.version,'2026-11-15.open.1');assert.equal(p.version,'2026-11-15.open.1');
 assert.match(by(t,'2. 가입과 계정 관리'),/만 19세 이상이면 누구나 이메일 인증으로 가입/);assert.doesNotMatch(by(t,'2. 가입과 계정 관리'),/사전 협의된 초대 이메일로 가입/);
 assert.match(by(t,'6. 크리에이터 수수료·정산·출금'),/파트너십 계약 전에도 멤버십 판매·후원 받기와 수익 적립/);
 assert.doesNotMatch(by(p,'13. 아동과 민감정보'),/초대 베타/);
 const guest=by(p,'17. 선택 기능: 비회원 AI 사진 체험');assert.doesNotMatch(guest,/되돌릴 수 없게/);assert.match(guest,/감사 기록/);
 const {GUEST_CONSENT_VERSION}=require('../dist/src/platform/guest');assert.equal(GUEST_CONSENT_VERSION,'2026-11-26.guest.6','consent text changed, so the consent version moved');
});

// 2026-11-16 user decision: new memberships need the partnership contract; terms article 6 says so from the same day.
test('2026-11-16 membership revision: article 6 limits opening a membership to partners and keeps existing ones',()=>{
 const legal=new LegalDocumentsService(),t=legal.catalog(new Date('2026-11-16T09:00:00+09:00')).documents.terms,s6=t.sections.find(s=>s.title==='6. 크리에이터 수수료·정산·출금').body;
 assert.equal(t.version,'2026-11-16.ai.1');assert.equal(legal.catalog(new Date('2026-11-15T12:00:00+09:00')).documents.terms.version,'2026-11-15.open.1');
 assert.match(s6,/새 멤버십을 열거나 중지한 멤버십을 다시 여는 것도 파트너십 계약을 맺은 크리에이터만/);assert.match(s6,/이미 연 멤버십은 계약 전이라도 계속 판매/);assert.doesNotMatch(s6,/계약 전에도 멤버십 판매/);
 const {MEMBERSHIP_PARTNER_MESSAGE}=require('../dist/src/platform/partner-policy');assert.match(MEMBERSHIP_PARTNER_MESSAGE,/인증 배지/);
});

// 2026-11-16 user decisions: guest trial title/body written by AI when the visitor presses 'AI로 내용 작성' (item names + request text
// only), and bank transfer (무통장입금) for beans, AI 이용권 and advertising with account refunds within 3 business days.
test('2026-11-16 bank.1: bank transfer terms and privacy, guest caption button wording, effective the same day',()=>{
 const legal=new LegalDocumentsService(),c=legal.catalog(new Date('2026-11-16T09:00:00+09:00')),t=c.documents.terms,p=c.documents.privacy,by=(d,start)=>d.sections.find(s=>s.title.startsWith(start)).body;
 assert.equal(t.version,'2026-11-16.ai.1');assert.equal(p.version,'2026-11-16.ai.1');assert.equal(t.effectiveAt,'2026-11-16');assert.equal(p.effectiveAt,'2026-11-16');
 const pay=by(t,'4. ');assert.match(pay,/베타에서 카드 결제로는 실제 청구를 하지 않습니다/);assert.doesNotMatch(pay,/베타에서는 실제 청구를 하지 않습니다/);assert.match(pay,/무통장입금/);assert.match(pay,/주문 후 24시간/);assert.match(pay,/자동으로 취소/);assert.match(pay,/현금영수증/);assert.match(pay,/광고상품은 사용을 시작하기 전이면 전액 환불/);
 assert.match(by(t,'5. '),/3영업일 이내에 이체/);
 assert.match(by(p,'4. '),/입금자명/);assert.match(by(p,'4. '),/계좌번호와 예금주는 암호화/);assert.match(by(p,'7. '),/무통장입금 주문·입금 확인·현금영수증·환불 이체 기록 포함/);assert.match(by(p,'8. '),/국세청에 제공/);
 const guest=by(p,'17. ');assert.match(guest,/'AI로 내용 작성'을 누를 때 제목·본문 작성\(OpenAI\)/);assert.match(guest,/고른 편집 항목 이름과 직접 입력한 요청 문장만/);assert.match(guest,/방문자가 고친 뒤 게시/);assert.doesNotMatch(guest,/비워 둔 제목/);
 assert.equal(legal.catalog(new Date('2026-11-15T23:59:00+09:00')).documents.privacy.version,'2026-11-15.open.1');
});

// 2026-11-16 user decision: successful AI photo prompts are kept like failures (encrypted, 30 days).
test('2026-11-16 prompt.1: privacy keeps AI photo request prompts for successes and failures for 30 days, guest section points to it',()=>{
 const p=new LegalDocumentsService().catalog(new Date('2026-11-16T12:00:00+09:00')).documents.privacy,by=start=>p.sections.find(s=>s.title.startsWith(start)).body;
 assert.equal(p.version,'2026-11-16.ai.1');assert.match(by('7. '),/성공·실패와 관계없이/);assert.match(by('7. '),/요청 시점부터 30일/);assert.doesNotMatch(by('7. '),/실패한 요청의 질문 내용/);
 assert.match(by('17. '),/요청 문구와 선택 옵션은 7항에 따라 암호화해 30일 보관/);assert.match(by('4. '),/무통장입금/,'keeps the bank.1 changes');
});

test('2026-11-16 sub.1: terms describe AI 이용권 구독형 billing rules and privacy names KG이니시스 billing without card numbers',()=>{
 const c=new LegalDocumentsService().catalog(new Date('2026-11-16T12:00:00+09:00')),t=c.documents.terms,p=c.documents.privacy;
 assert.equal(t.version,'2026-11-16.ai.1');assert.equal(p.version,'2026-11-16.ai.1');
 const s13=t.sections.find(sec=>sec.title==='13. AI 사진 편집과 AI 이용권').body;
 for(const re of [/매달 같은 날/,/이월되지 않습니다/,/24시간 간격으로 3번/,/해지를 예약/,/1회 단가\(월 금액 ÷ 월 횟수\)/,/계약이 확정된 뒤 시작/])assert.match(s13,re);
 const by=prefix=>p.sections.find(sec=>sec.title.startsWith(prefix)).body;
 assert.match(by('4. '),/빌링키\(암호화 보관\)/);assert.match(by('4. '),/회사는 받거나 저장하지 않습니다/);assert.match(by('8. '),/KG이니시스 빌링을 이용할 예정/);
 assert.match(by('7. '),/성공·실패와 관계없이/,'the prompt.1 revision is kept');
});

test('2026-11-16 phone.1: privacy explains the OCTOMO phone-number check (entrusted, keyed hash only, not identity proof)',()=>{
 const p=new LegalDocumentsService().catalog(new Date('2026-11-16T12:00:00+09:00')).documents.privacy,by=x=>p.sections.find(sec=>sec.title.startsWith(x)).body;
 assert.equal(p.version,'2026-11-16.ai.1');assert.match(by('4. '),/번호 자체를 저장하지 않고/);assert.match(by('4. '),/회원가입 때/);assert.match(by('8. '),/회원가입·프로모션콩 수령 전/);assert.match(by('4. '),/실명·나이 확인이 아닙니다/);assert.match(by('7. '),/탈퇴 30일 후/);assert.match(by('8. '),/주식회사 옥토버스\(OCTOMO\)에 위탁/);
 assert.match(by('4. '),/빌링키\(암호화 보관\)/,'the sub.1 revision is kept');
});

test('2026-11-16 ai.1: AI photo editing is the service; sales notice names direct sales; 13 open to every member; privacy 1 names AI photos',()=>{
 const c=new LegalDocumentsService().catalog(new Date('2026-11-16T23:59:00+09:00')),t=c.documents.terms,p=c.documents.privacy;
 assert.equal(t.version,'2026-11-16.ai.1');assert.equal(p.version,'2026-11-16.ai.1');
 const s1=t.sections.find(s=>s.title.startsWith('1. ')).body;assert.match(s1,/AI 사진 편집 서비스 크레팬스/);assert.match(s1,/AI 이용권·콩·광고상품은 크레팬스가 직접 판매합니다\./);assert.doesNotMatch(s1,/팬은 콘텐츠를 이용하는 회원/);
 const s13=t.sections.find(s=>s.title==='13. AI 사진 편집과 AI 이용권').body;assert.match(s13,/회원은 누구나/);assert.doesNotMatch(s13,/운영팀이 허용한 크리에이터/);
 assert.match(p.sections.find(s=>s.title.startsWith('1. ')).body,/AI 사진 편집\(사진 업로드와 생성 결과\)/);
 assert.ok(p.sections.some(s=>s.title==='16. 대표 기능: AI 사진 편집'));assert.ok(p.sections.some(s=>s.title==='17. 대표 기능: 비회원 AI 사진 체험'));
 const before=new LegalDocumentsService().catalog(new Date('2026-11-15T12:00:00+09:00'));assert.notEqual(before.documents.terms.version,'2026-11-16.ai.1','older dates keep their own text');
});

// 2026-11-17 user decision: checked phone numbers are kept encrypted, shown masked in the console (audited full reveal) and searchable.
test('2026-11-17 phone.3: privacy 4 says the number is kept encrypted and shown masked to operators; earlier revisions unchanged',()=>{
 const legal=new LegalDocumentsService(),p=legal.catalog(new Date('2026-11-17T12:00:00+09:00')).documents.privacy,by=x=>p.sections.find(sec=>sec.title.startsWith(x)).body;
 assert.equal(p.version,'2026-11-17.phone.3');assert.equal(p.effectiveAt,'2026-11-17');
 assert.match(by('4. '),/번호는 암호화해 보관/);assert.match(by('4. '),/가운데 자리를 가려/);assert.match(by('4. '),/열람은 기록/);assert.match(by('4. '),/회원 문의 처리와 부정 이용 확인/);
 assert.doesNotMatch(by('4. '),/번호 자체를 저장하지 않고/);assert.match(by('7. '),/암호화한 휴대폰 번호와 확인 값은 회원 탈퇴 후/);
 assert.match(by('16. '),/./,'the ai.1 titles are kept');assert.match(p.notice,/2026-11-17 개정/);
 assert.equal(legal.catalog(new Date('2026-11-16T12:00:00+09:00')).documents.privacy.version,'2026-11-16.ai.1','the previous day keeps ai.1');
});

// 2026-11-17 user decision: not a beta any more, and adult content is never allowed (not 'opened later'); sanctions without prior warning.
test('2026-11-17 adult.1: terms/policy carry no beta wording, forbid adult content incl. AI photos, and keep the review request',()=>{
 const legal=new LegalDocumentsService(),c=legal.catalog(new Date('2026-11-17T12:00:00+09:00')),t=c.documents.terms,p=c.documents.policy,by=x=>t.sections.find(sec=>sec.title.startsWith(x)).body;
 assert.equal(t.version,'2026-11-17.adult.1');assert.equal(p.version,'2026-11-17.adult.1');assert.equal(t.effectiveAt,'2026-11-17');assert.equal(p.effectiveAt,'2026-11-17');
 for(const d of [t,p])assert.doesNotMatch(JSON.stringify(d),/베타|별도 개방/,'no beta or later-opening wording');
 assert.match(by('7. '),/성인 콘텐츠를 만들거나 올릴 수 없으며, AI 사진 편집으로 만드는 경우도 같습니다/);assert.match(by('7. '),/사전 경고 없이/);
 assert.match(JSON.stringify(p),/사전 경고 없이/);assert.match(JSON.stringify(p),/검토 요청/,'the review request stays');
 assert.match(by('4. '),/첫 갱신 실패 후 24시간 간격으로 최대 3회/);assert.match(by('4. '),/멤버십 카드 결제로는 실제 청구를 하지 않습니다/,'test-card wording kept without beta');
 assert.equal(legal.catalog(new Date('2026-11-16T12:00:00+09:00')).documents.terms.version,'2026-11-16.ai.1','the previous day keeps ai.1');
});
// 2026-11-18 user approval: the PostHog revision is published and in force from its deploy day (notice-based overseas transfer).
test('2026-11-18 posthog.1: privacy 7-10 disclose PostHog analytics and replay; in force from 2026-11-18 and used for signup',()=>{
 const {POSTHOG_PRIVACY:d}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService(),c=legal.catalog(new Date('2026-11-18T00:00:00+09:00'));
 assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-18');assert.equal(d.effectiveAt,'2026-11-18');assert.equal(d.version,'2026-11-18.posthog.1');
 assert.deepEqual(c.documents.privacy,d,'KST midnight of 2026-11-18 serves posthog.1');assert.match(d.notice,/2026-11-18 개정: 7항·8항·9항·10항/);
 assert.equal(legal.catalog(new Date('2026-11-17T23:59:00+09:00')).documents.privacy.version,'2026-11-17.phone.3','the previous day keeps phone.3');
 assert.equal(legal.catalog(new Date('2026-11-18T23:59:00+09:00')).documents.privacy.version,'2026-11-18.posthog.1');assert.equal(legal.catalog(new Date('2026-12-02T12:00:00+09:00')).documents.privacy.version,'2026-11-28.prompt-translation.2','later revisions follow (separate test)');
 const signup=legal.signup();assert.equal(signup.signupReady,true);assert.match(signup.versions.privacy,currentPrivacy(legal));assert.match(JSON.stringify(signup.documents.privacy),/PostHog/);
 assert.equal(c.documents.terms.version,'2026-11-18.beans.1','terms: only the bean revision (separate test)');assert.equal(c.documents.policy.version,'2026-11-18.franchise.1','policy: only the franchise clause (separate test)');
 const body=title=>d.sections.find(s=>s.title.startsWith(title)).body;
 // PIPA 28-8(2) items: what, country, when/how, recipient + contact, purpose + retention, how to refuse.
 assert.match(body('9. '),/④ PostHog, Inc\.\(미국, privacy@posthog\.com\): 서비스 화면을 이용할 때마다 다음 정보가 HTTPS로/);
 for(const item of ['접속 기록','기기·브라우저 정보','무작위 방문자 식별자','화면 이용 기록','입력한 값은 가리고 사진·영상은 기록하지 않음','접속 IP','이탈 원인 파악','최대 1년','최대 30일','①~③ 처리는','거부해도 서비스 이용에 제한이 없습니다'])assert.ok(body('9. ').includes(item),item);
 assert.ok(body('9. ').indexOf('④ PostHog')<body('9. ').indexOf('국외 이전을 원하지 않으면'));
 assert.match(body('8. '),/PostHog, Inc\.에 위탁합니다/);assert.match(body('7. '),/9조 ④를 따릅니다/);
 assert.match(body('10. '),/ph_로 시작하는 이름.*최대 1년.*추적 안 함\(Do Not Track\)/s);
 // Everything else is the phone.3 text unchanged.
 const current=legal.catalog(new Date('2026-11-17T12:00:00+09:00')).documents.privacy;
 for(const s of current.sections.filter(s=>!/^(7|8|9|10)\. /.test(s.title)))assert.deepEqual(d.sections.find(x=>x.title===s.title),s);
});

test('2026-11-18 reward.1: advertising consent names the sender and the first-consent reward; refusal loses only the reward',()=>{
 const legal=new LegalDocumentsService(),before=legal.catalog(new Date('2026-11-17T23:59:00+09:00')).marketing,d=legal.catalog(new Date('2026-11-18T00:00:00+09:00')).marketing;
 assert.equal(before.version,'2026-10-30.3');assert.equal(before.title,'마케팅 정보 수신 동의');
 assert.equal(d.version,'2026-11-18.reward.1');assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-18');assert.equal(d.effectiveAt,'2026-11-18');
 // KISA guide (7th revision): the consent must read as 광고성 정보 수신동의, not '마케팅 동의'.
 assert.equal(d.title,'광고성 정보 수신 동의');const body=JSON.stringify(d.sections);
 for(const phrase of ['좋아하는일해야지(크레팬스)','광고성 정보를 이메일로','프로모션 콩 10개','30일','처음 한 번','이 혜택을 받을 수 없을 뿐 그 밖의 불이익은 없습니다','회수하지 않으며','추가로 드리지 않습니다','출금·환불되지 않으며'])assert.ok(body.includes(phrase),phrase);
 assert.deepEqual(d.sections[2],before.sections[1],'withdrawal/retention section unchanged');
 const signup=legal.signup();assert.equal(signup.signupReady,true);assert.match(signup.versions.marketing,/^2026-11-18\.reward\.1:[0-9a-f]{64}$/);
 const now=legal.catalog(new Date('2026-11-18T00:00:00+09:00')),prior=legal.catalog(new Date('2026-11-17T23:59:00+09:00'));assert.equal(now.documents.terms.version,'2026-11-18.beans.1');assert.deepEqual(now.documents.policy.sections.slice(0,prior.documents.policy.sections.length),prior.documents.policy.sections);assert.equal(now.documents.privacy.version,'2026-11-18.posthog.1');assert.deepEqual(now.collection,prior.collection);
});
// 2026-11-18 user approval: operating-policy clause for AI photos with costumes modelled on third-party works (code already enforces it).
test('2026-11-18 franchise.1: operating policy adds the third-party-work costume clause from 2026-11-18 only; other documents unchanged',()=>{
 const {FRANCHISE_POLICY:d,FRANCHISE_POLICY_SECTION:sec,POSTHOG_PRIVACY,MARKETING_REWARD_CONSENT}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 const before=legal.catalog(new Date('2026-11-17T23:59:00+09:00')),now=legal.catalog(new Date('2026-11-18T00:00:00+09:00'));
 assert.equal(d.version,'2026-11-18.franchise.1');assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-18');assert.equal(d.effectiveAt,'2026-11-18');assert.equal(d.updatedAt,'2026-11-18');
 assert.match(d.notice,/^2026년 11월 18일부터 적용합니다\..*제3자 작품 모티프 의상을 사용한 AI 사진의 이용 제한/);
 assert.equal(before.documents.policy.version,'2026-11-17.adult.1','the previous day keeps adult.1');assert.doesNotMatch(JSON.stringify(before.documents.policy),/제한 사진/);
 for(const day of ['2026-11-18T00:00:00+09:00','2026-11-18T12:00:00+09:00','2026-11-30T23:59:59+09:00'])assert.deepEqual(legal.catalog(new Date(day)).documents.policy,d,day);
 assert.deepEqual(d.sections.slice(0,-1),before.documents.policy.sections,'existing clauses unchanged');assert.deepEqual(d.sections.at(-1),sec);
 assert.equal(sec.title,'제3자 작품 모티프 의상을 사용한 AI 사진의 이용 제한');
 for(const phrase of ['① 적용 대상: AI 사진 편집(비회원 체험 포함)','상업적 이용 권한이 확보되지 않은 의상','게임·애니메이션 분류','1. 게시물 후원(콩 후원)을 받을 수 없습니다(크리에이터 프로필 후원은 영향 없음).','전체 공개로만 게시할 수 있습니다','3. 이미 유료 공개 범위로 게시된 게시물에 제한 사진을 추가할 수 없습니다.','회수·환불하지 않습니다','④ 판정 기준','의상 정보가 기록되지 않은 이전 사진은 제한하지 않습니다','내려받아 다시 올린 경우 포함',"'신고와 이의제기' 절차를 따릅니다","⑥ 기본 의상: '기본' 분류 의상으로 만든 사진은 이 조항의 제한을 받지 않습니다."])assert.ok(sec.body.includes(phrase),phrase);
 for(const n of ['①','②','③','④','⑤','⑥'])assert.equal(sec.body.split(n).length,2,n);
 // Terms, privacy, collection and the advertising consent stay the versions already served on 2026-11-18.
 assert.equal(now.documents.terms.version,'2026-11-18.beans.1','terms: only the bean revision (separate test)');
 assert.deepEqual(now.documents.privacy,POSTHOG_PRIVACY);assert.deepEqual(now.marketing,MARKETING_REWARD_CONSENT);assert.deepEqual(now.collection,before.collection);
 const signup=legal.signup();assert.equal(signup.signupReady,true);assert.match(signup.versions.privacy,currentPrivacy(legal));assert.match(signup.versions.marketing,/^2026-11-18\.reward\.1:/);assert.match(signup.versions.terms,/^2026-11-20\.guest-daily\.1:/);
});
// 2026-11-18 user decision (/pilot-work): terms 6 states the bean withdrawal fee/minimum, terms 11 the consent-reward lot; immediate effect.
test('2026-11-18 beans.1: terms 6 bean withdrawal fee 20% and 1,000 beans, terms 11 reward beans 30 days with a 7-day notice; nothing else changes',()=>{
 const {BEAN_TERMS:d,FRANCHISE_POLICY,POSTHOG_PRIVACY,MARKETING_REWARD_CONSENT}=require('../dist/src/platform/legal-documents'),{beanPolicy}=require('../dist/src/platform/bean-policy'),{MARKETING_REWARD}=require('../dist/src/platform/marketing-reward');
 const legal=new LegalDocumentsService(),before=legal.catalog(new Date('2026-11-17T23:59:00+09:00')),old=before.documents.terms;
 assert.equal(old.version,'2026-11-17.adult.1','the previous day keeps adult.1');
 assert.equal(d.version,'2026-11-18.beans.1');assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-18');assert.equal(d.effectiveAt,'2026-11-18');assert.equal(d.updatedAt,'2026-11-18');
 assert.match(d.notice,/^2026년 11월 18일부터 적용합니다\..*제6조.*제11조/);
 for(const day of ['2026-11-18T00:00:00+09:00','2026-11-18T19:30:00+09:00'])assert.deepEqual(legal.catalog(new Date(day)).documents.terms,d,day);
 const by=(doc,x)=>doc.sections.find(s=>s.title.startsWith(x)).body,s6=by(d,'6. '),s11=by(d,'11. ');
 // Values come from the code that computes payouts and expiry.
 assert.equal(beanPolicy.withdrawalFeeBps,2000);assert.equal(beanPolicy.minimumWithdrawalBeans,1000);assert.equal(beanPolicy.krwPerBean,100);assert.equal(MARKETING_REWARD.validDays,30);assert.equal(MARKETING_REWARD.beans,10);assert.equal(beanPolicy.expiryNoticeDays,30);
 for(const phrase of ['후원받은 콩을 출금할 때는 1콩당 100원으로 계산한 금액에서 출금 수수료 20%를 공제하고 지급하며','80,000원 지급','최소 1,000콩부터 출금을 신청할 수 있습니다','멤버십 수익을 출금할 때는 별도 출금 수수료가 없습니다','은행 이체 수수료는 초기에는 멤버십 수익과 콩 출금 모두 플랫폼이 부담하며 지급액에서 빼지 않습니다','총 공제율은 20%이며','정산 보류기간은 7일입니다','최소 10만원부터','화요일 23:59'])assert.ok(s6.includes(phrase),phrase);
 assert.doesNotMatch(s6,/초기 이체 수수료는 플랫폼이 부담합니다/);assert.doesNotMatch(s6,/[은는]\d/);
 for(const phrase of ['일반 프로모션콩은 지급일로부터 1년간','만료 30일 전에 알리고','받은 때부터 30일(720시간) 동안 쓸 수 있고 만료 7일 전에 알립니다','프로모션 100콩 이벤트의 신규 지급분','광고성 정보 수신에 계정에서 처음 동의할 때 받는 프로모션 10콩','해당 미사용 콩만 소멸하며'])assert.ok(s11.includes(phrase),phrase);
 assert.deepEqual(d.sections.map(s=>s.title),old.sections.map(s=>s.title));
 d.sections.forEach((s,i)=>{if(!/^(6|11)\. /.test(s.title))assert.deepEqual(s,old.sections[i],s.title);});
 const now=legal.catalog(new Date('2026-11-18T12:00:00+09:00'));
 assert.deepEqual(now.documents.privacy,POSTHOG_PRIVACY);assert.deepEqual(now.documents.policy,FRANCHISE_POLICY);assert.deepEqual(now.marketing,MARKETING_REWARD_CONSENT);assert.deepEqual(now.collection,before.collection);
 const signup=legal.signup();assert.equal(signup.signupReady,true);assert.match(signup.versions.terms,/^2026-11-20\.guest-daily\.1:[0-9a-f]{64}$/);assert.match(signup.versions.privacy,currentPrivacy(legal));assert.match(signup.versions.marketing,/^2026-11-18\.reward\.1:/);
 assert.match(JSON.stringify(signup.documents.terms),/출금 수수료 20%/);
});

// 2026-11-19 user decision ("응 허용"): PostHog error information (exceptions) added to privacy 9조 ④, in force from 2026-11-19.
test('2026-11-19 posthog.2: 9조 ④ names screen error information; only that article changes; previous day keeps posthog.1',()=>{
 const {POSTHOG_ERRORS_PRIVACY:d,POSTHOG_PRIVACY:prev}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 assert.equal(d.version,'2026-11-19.posthog.2');assert.equal(d.effectiveAt,'2026-11-19');assert.equal(d.status,'published');
 assert.equal(legal.catalog(new Date('2026-11-19T00:00:00+09:00')).documents.privacy.version,'2026-11-19.guest-limits.1','same-day guest-replay.1/guest-limits.1 supersede posthog.2');assert.equal(legal.catalog(new Date('2026-11-18T23:59:00+09:00')).documents.privacy.version,'2026-11-18.posthog.1');
 const nine=d.sections.find(s=>s.title.startsWith('9. ')).body;assert.match(nine,/단계 도달 기록, 화면 오류 정보\(화면에서 난 오류의 종류·메시지와 오류가 난 서비스 코드 위치\. 주소 뒤 검색어·인증값, 이메일 주소, 긴 숫자는 지우고 보냄\), 일부 화면의 화면 이용 기록/);
 assert.match(d.notice,/2026-11-19 개정: 9항 ④ — PostHog로 보내는 항목에 화면 오류 정보/);
 d.sections.forEach((s,i)=>{if(!s.title.startsWith('9. '))assert.deepEqual(s,prev.sections[i],s.title);});
 const c=legal.catalog(new Date('2026-11-19T12:00:00+09:00'));assert.equal(c.documents.terms.version,'2026-11-19.ai-units.1');assert.equal(c.documents.policy.version,'2026-11-18.franchise.1');
});

// 2026-11-19 user decision ("17항 필수에 합침"): guest trial consent (17항) includes session replay of trial screens (PostHog, US).
test('2026-11-19 guest-replay.1: 17항 includes trial session replay; 9조 ④ notes the difference; other articles unchanged',()=>{
 const {GUEST_REPLAY_PRIVACY:d,POSTHOG_ERRORS_PRIVACY:prev}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 assert.equal(d.version,'2026-11-19.guest-replay.1');assert.equal(d.effectiveAt,'2026-11-19');assert.equal(d.status,'published');
 assert.equal(legal.catalog(new Date('2026-11-19T00:00:00+09:00')).documents.privacy.version,'2026-11-19.guest-limits.1','same-day guest-limits.1 follows');
 const seventeen=d.sections.find(s=>s.title.startsWith('17. ')).body;
 assert.match(seventeen,/화면 이용 기록\(PostHog, 미국\): 체험을 시작할 때 받는 이 항의 동의에는 체험 화면의 이용 기록이 포함됩니다/);
 assert.match(seventeen,/PostHog, Inc\.\(미국, privacy@posthog\.com\)에 보내고 최대 30일 보관합니다/);
 const nine=d.sections.find(s=>s.title.startsWith('9. ')).body;
 assert.match(nine,/비회원 AI 사진 체험 화면은 17항의 체험 동의에 따라 사진과 입력 내용도 기록합니다/);
 assert.match(nine,/다만 비회원 AI 사진 체험은 17항에 따라 체험 동의에 화면 이용 기록이 포함됩니다/);
 assert.match(d.notice,/2026-11-19 개정: 17항/);
 d.sections.forEach((s,i)=>{if(!s.title.startsWith('9. ')&&!s.title.startsWith('17. '))assert.deepEqual(s,prev.sections[i],s.title);});
});

// 2026-11-19 user decisions (/pilot-work): 17항 states the real guest credits and share-link processing; terms 13조 the per-method usage.
test('2026-11-19 guest-limits.1 / ai-units.1: historical privacy and terms preserve original rewards and generation units',()=>{
 const {GUEST_LIMITS_PRIVACY:p,GUEST_REPLAY_PRIVACY:prevP,GUEST_LIMITS_TERMS:t,BEAN_TERMS:prevT}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 const c=legal.catalog(new Date('2026-11-19T12:00:00+09:00'));assert.deepEqual(c.documents.privacy,p);assert.deepEqual(c.documents.terms,t);
 assert.equal(p.version,'2026-11-19.guest-limits.1');assert.equal(t.version,'2026-11-19.ai-units.1');assert.equal(t.effectiveAt,'2026-11-19');
 const {GUEST_AI_LIMIT}=require('../dist/src/platform/guest');
 const {resolveAiPhotoMethod:m,DEFAULT_SEEDREAM_MODEL:dm}=require('../dist/src/platform/ai-photo-cost');
 const seventeen=p.sections.find(s=>s.title.startsWith('17. ')).body,thirteen=t.sections.find(s=>s.title.startsWith('13. ')).body;
 assert.ok(seventeen.includes(`브라우저당 체험 이용권 ${GUEST_AI_LIMIT}장, 첫 게시글을 올리면 3장, 공유한 결과 링크로 다른 방문자가 처음 들어오면 3장`));
 assert.ok(seventeen.includes(`빠르게 ${m('fast',dm).units}장·표준 ${m('standard',dm).units}장·정밀하게 ${m('precise',dm).units}장`));assert.ok(thirteen.includes(`빠르게 ${m('fast',dm).units}개, 표준 ${m('standard',dm).units}개, 정밀하게 ${m('precise',dm).units}개`));
 assert.doesNotMatch(seventeen,/브라우저당 10회/);assert.match(seventeen,/결과 공유: 체험 결과 사진의 공유 링크를 만들면/);assert.match(seventeen,/링크에는 임의의 짧은 코드만 넣으며, 만료된 기록은 삭제합니다/);assert.match(seventeen,/만료 시각\(7일\)/);
 assert.match(thirteen,/빠르게 0\.5개, 표준 1개, 정밀하게 2개/);assert.match(thirteen,/브라우저당 체험 이용권 3장/);assert.match(thirteen,/이벤트·프로모션이나 안내 페이지에 따라 달라질 수 있으며/);
 assert.doesNotMatch(thirteen,/무료 생성은 하루 10회/);
 p.sections.forEach((s,i)=>{if(!s.title.startsWith('17. '))assert.deepEqual(s,prevP.sections[i],s.title);});
 t.sections.forEach((s,i)=>{if(!s.title.startsWith('13. '))assert.deepEqual(s,prevT.sections[i],s.title);});
});

// 2026-11-20 user decisions: the share reward is paid at the first share; 17항 drops the share-link storage and visitor IP check.
test('2026-11-20 guest-share.1 / share-reward.1: privacy 17항 and terms 13조 pay the share reward at the first share',()=>{
 const {SHARE_REWARD_PRIVACY:p,GUEST_LIMITS_PRIVACY:prevP,SHARE_REWARD_TERMS:t,GUEST_LIMITS_TERMS:prevT}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 // guest-daily.1 supersedes it on the same day (separate test); this checks the document itself.
 assert.equal(legal.catalog(new Date('2026-11-19T23:59:00+09:00')).documents.privacy.version,'2026-11-19.guest-limits.1');
 assert.equal(p.version,'2026-11-20.guest-share.1');assert.equal(t.version,'2026-11-20.share-reward.1');assert.equal(p.effectiveAt,'2026-11-20');assert.equal(t.effectiveAt,'2026-11-20');
 const seventeen=p.sections.find(s=>s.title.startsWith('17. ')).body,thirteen=t.sections.find(s=>s.title.startsWith('13. ')).body;
 assert.match(seventeen,/체험 결과 사진을 처음 공유하면 3장/);assert.match(seventeen,/공유 창으로 공유하거나 링크를 복사하면 그 브라우저의 체험 식별값으로 공유 보상을 한 번 기록/);assert.match(seventeen,/누구에게 공유했는지는 수집하지 않습니다/);
 assert.doesNotMatch(seventeen,/다른 방문자가 처음 들어오면|짧은 코드|방문자의 접속 IP 변환값/);
 assert.match(thirteen,/체험 결과 사진을 처음 공유\(공유 창으로 공유하거나 링크 복사\)하면 각각 3장/);assert.doesNotMatch(thirteen,/다른 방문자가 처음 들어오면/);
 // nothing else changes
 for(const [a,b] of [[p,prevP],[t,prevT]])for(const sec of a.sections){const old=b.sections.find(x=>x.title===sec.title);if(!sec.title.startsWith('17. ')&&!sec.title.startsWith('13. '))assert.equal(sec.body,old.body,sec.title);}
 assert.equal(legal.signup().signupReady,true);
});
// 2026-11-20 user decisions: guest credits refill daily at 09:00 KST and the post/share rewards are daily; same-day revision.
test('2026-11-20 guest-daily.1: privacy 17항 and terms 13조 refill guest credits daily and make the rewards daily',()=>{
 const {GUEST_DAILY_PRIVACY:p,SHARE_REWARD_PRIVACY:prevP,GUEST_DAILY_TERMS:t,SHARE_REWARD_TERMS:prevT}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 const c=legal.catalog(new Date('2026-11-20T00:00:00+09:00'));assert.deepEqual(c.documents.privacy,p);assert.deepEqual(c.documents.terms,t);
 assert.equal(p.version,'2026-11-20.guest-daily.1');assert.equal(t.version,'2026-11-20.guest-daily.1');assert.equal(p.effectiveAt,'2026-11-20');assert.equal(t.effectiveAt,'2026-11-20');
 const seventeen=p.sections.find(s=>s.title.startsWith('17. ')).body,thirteen=t.sections.find(s=>s.title.startsWith('13. ')).body;
 assert.match(seventeen,/브라우저당 하루 체험 이용권 3장을 매일 오전 9시\(한국 시간\)에 다시 채우고/);assert.match(seventeen,/그날의 공유 보상을 기록/);assert.doesNotMatch(seventeen,/처음 공유하면 3장을 각각 한 번 더 지급, 사진/);
 assert.match(thirteen,/매일 오전 9시\(한국 시간\)에 다시 채워지며/);assert.match(thirteen,/남은 체험 이용권과 보상은 다음 날로 넘어가지 않습니다/);
 for(const [a,b] of [[p,prevP],[t,prevT]])for(const sec of a.sections){const old=b.sections.find(x=>x.title===sec.title);if(!sec.title.startsWith('17. ')&&!sec.title.startsWith('13. '))assert.equal(sec.body,old.body,sec.title);}
 assert.equal(legal.signup().signupReady,true);
});
// 2026-11-22 user decisions (/ask-me): privacy 8·9·10 disclose the X ads pixel and conversion sending (notice + refusal, no consent UI).
test('2026-11-22 x-ads.1: privacy 8·9·10 disclose X pixel and conversions; 10항 no longer says there are no ad cookies; nothing else changes',()=>{
 const {X_ADS_PRIVACY:p,GUEST_DAILY_PRIVACY:prev}=require('../dist/src/platform/legal-documents'),legal=new LegalDocumentsService();
 assert.equal(legal.catalog(new Date('2026-11-21T23:59:00+09:00')).documents.privacy.version,'2026-11-20.guest-daily.1');
 const c=legal.catalog(new Date('2026-11-22T00:00:00+09:00'));assert.deepEqual(c.documents.privacy,p);assert.equal(p.version,'2026-11-22.x-ads.1');assert.equal(p.effectiveAt,'2026-11-22');
 const body=n=>p.sections.find(s=>s.title.startsWith(n+'. ')).body;
 assert.match(body(8),/판매하지 않습니다\. 다만 광고 성과 측정과 광고 대상 설정을 위해 X Corp\.\(미국\)/);assert.doesNotMatch(body(8),/광고 목적으로 제공하는 기능은 현재 사용하지 않습니다/);
 assert.match(body(9),/⑤ X Corp\.\(미국, 800 W Cesar Chavez St\., Austin, TX 78701, 개인정보 문의 https:\/\/help\.x\.com\/forms\/privacy\)/);
 for(const w of ['SHA-256','이메일 원문, 이름, 전화번호, 결제 금액','최대 13개월','최대 12개월','거부해도 서비스 이용에 제한이 없으며'])assert.ok(body(9).includes(w),w);
 assert.ok(p.sections.find(s=>s.title.startsWith('9. ')).links.some(l=>l.href==='https://x.com/en/privacy'));
 assert.doesNotMatch(body(10),/광고 추적용 쿠키나 외부 광고 맞춤화 스크립트를 도입하지 않았습니다/);assert.match(body(10),/static\.ads-twitter\.com/);assert.match(body(10),/Data sharing with business partners/);
 for(const sec of p.sections){if(/^(8|9|10)\. /.test(sec.title))continue;assert.equal(sec.body,prev.sections.find(x=>x.title===sec.title).body,sec.title);}
 assert.equal(legal.signup().signupReady,true);assert.match(legal.signup().versions.privacy,currentPrivacy(legal));
});

// 2026-11-23 user request: the privacy policy is rewritten generically (categories + examples) with the same article numbers and
// titles, keeps every statutory element, names the three expansions and no longer publishes internal handling details.
const GENERIC_REQUIRED={
 recipients:['Amazon Web Services Korea LLC','Google Asia Pacific Pte. Ltd.','Telegram Messenger Inc.','PostHog, Inc.','X Corp.','Byteplus Pte. Ltd.','OpenAI OpCo, LLC','토스페이먼츠','KG이니시스','주식회사 옥토버스(OCTOMO)','주식회사 모두싸인','국세청'],
 contacts:['aws-korea-privacy@amazon.com','Singapore 117371','edpo.com/telegram-gdpr-data-request','privacy@posthog.com','https://help.x.com/forms/privacy','privacy@byteplus.com','privacy@openai.com','khpark@crefans.com','010-3211-3164'],
 countries:['대한민국','미국','싱가포르','말레이시아','EU·EEA'],
 retention:['탈퇴','30일 보관한 뒤','5년','3년','6개월','국세기본법 제85조의3','접속 요청 기록 7일','감사 기록 2년','운영 알림 기록 30일','장애 복구용 백업 7일','최대 1년','최대 30일','최대 13개월','최대 12개월','180일'],
 refusal:['거부해도 서비스 이용에 제한이 없습니다','쿠키를 차단하거나 삭제','추적 안 함(Do Not Track)','비즈니스 파트너와 데이터 공유','회원 탈퇴는 필요하지 않습니다','회원가입을 하지 않거나 탈퇴할 수 있습니다'],
 statutory:['제30조','제15조제1항제4호','제28조의8제1항제3호','파기 방법','복구할 수 없는 방법','관리적 조치','기술적 조치','물리적 조치','개인정보 보호책임자','118','변경 내용과 시행일','행태정보'],
 features:[['2. ','유입 출처·매체·캠페인·광고 소재'],['2. ','처음 방문한 페이지·시각을 가입할 때 회원 정보와 함께 저장'],['7. ','가입 경로 정보'],['9. ','주문 식별번호, 결제 금액과 통화'],['9. ','입력 내용(예: 게시물 제목·본문)'],['9. ','비밀번호·인증번호, 결제수단·계좌 정보, 메시지 내용'],['8. ','판매하지 않으며'],['8. ','토스페이먼츠, KG이니시스: 결제 기능을 이용하는 경우'],['8. ','본인확인 기능을 이용하는 경우'],['14. ','법령이 미리 알리거나 동의를 받도록 정한 경우에는 그에 따릅니다']],
};
const GENERIC_FORBIDDEN=['cf_post_visitor','cf_guest','ph_로','static.ads-twitter.com','analytics.twitter.com','SHA-256','앞 12자리','서버 비밀값','보안키','해시','약 1분 간격','하루 10회','하루 200회','15회','최근 50개','Lambda@Edge','WebP','테스트 연동','준비 중','준비하고','이용할 예정','계약 확정','연결 전','결제·지갑·출금·정산·설정·로그인·회원가입·메시지 화면','결제 금액, 카드·계좌','입력한 값은 가리고','등 일체','모든 정보','적용하기 전에 미리'];
const genericProblems=doc=>{
 const all=doc.sections.map(s=>s.body).join('\n'),body=n=>doc.sections.find(s=>s.title.startsWith(n)).body,problems=[];
 for(const [group,list] of Object.entries(GENERIC_REQUIRED))for(const w of list){if(group==='features'){if(!body(w[0]).includes(w[1]))problems.push('missing '+w[0]+w[1]);}else if(!all.includes(w))problems.push('missing '+w);}
 for(const w of GENERIC_FORBIDDEN)if(all.includes(w))problems.push('detail '+w);
 return problems;
};
test('2026-11-23 generic.1: same article numbers/titles, every statutory element and recipient, the three expansions, no internal details',()=>{
 const m=require('../dist/src/platform/legal-documents'),{GENERIC_PRIVACY:p,X_ADS_PRIVACY:prev,GENERIC_PRIVACY_DATE,GENERIC_PRIVACY_EFFECTIVE}=m,legal=new LegalDocumentsService();
 assert.equal(p.version,'2026-11-23.generic.1');assert.equal(p.publishedAt,GENERIC_PRIVACY_DATE);assert.equal(GENERIC_PRIVACY_EFFECTIVE,GENERIC_PRIVACY_DATE,'2026-11-23 user decision: same-day effect');assert.equal(p.effectiveAt,GENERIC_PRIVACY_EFFECTIVE);assert.equal(p.status,'published');
 // switches on the effective KST day; the day before keeps x-ads.1; later days keep generic.1
 const day=new Date(GENERIC_PRIVACY_EFFECTIVE+'T00:00:00+09:00');
 assert.deepEqual(legal.catalog(day).documents.privacy,m.GENERIC4_PRIVACY,'generic.2, .3 and .4 (same day) supersede generic.1 in the catalog');
 assert.equal(legal.catalog(new Date(day.getTime()-60000)).documents.privacy.version,'2026-11-22.x-ads.1');
 assert.equal(legal.catalog(new Date('2026-12-02T12:00:00+09:00')).documents.privacy.version,'2026-11-28.prompt-translation.2');
 // only the privacy policy and (generic.2) the signup collection notice change
 const before=legal.catalog(new Date(day.getTime()-60000)),after=legal.catalog(day);
 for(const k of ['terms','policy'])assert.deepEqual(after.documents[k],before.documents[k],k);
 assert.deepEqual(after.collection,m.SIGNUP_COLLECTION);assert.deepEqual(after.marketing,before.marketing);
 // article numbers, titles, order and reference links are unchanged
 assert.deepEqual(p.sections.map(s=>s.title),prev.sections.map(s=>s.title));
 assert.deepEqual(p.sections.map(s=>s.links),prev.sections.map(s=>s.links));
 assert.deepEqual(genericProblems(p),[]);
 for(const n of ['①','②','③','④','⑤'])assert.ok(p.sections.find(s=>s.title==='9. 국외 이전').body.includes(n+' '),n);
 assert.ok(JSON.stringify(p).length<JSON.stringify(prev).length,'shorter than the detailed text');
 assert.match(p.sections.find(s=>s.title.startsWith('14. ')).body,new RegExp(GENERIC_PRIVACY_EFFECTIVE.replace(/^(\d+)-0?(\d+)-0?(\d+)$/,'$1년 $2월 $3일')+'부터 적용'));
 for(const pending of ['시행 전','개방 전','확정하지 않았','아직 자동 삭제'])assert.ok(!JSON.stringify(p).includes(pending),pending);
 // signup on the effective day records generic.2 (signupReady also needs the real KST day to reach effectiveAt, so it is not asserted here)
 legal.catalog=now=>LegalDocumentsService.prototype.catalog.call(legal,now||day);
 assert.match(legal.signup().versions.privacy,/^2026-11-23\.generic\.4:[0-9a-f]{64}$/);
});
test('2026-11-23 generic.1 control: the checker flags the detailed x-ads.1 text and a generic copy with a recipient or feature removed',()=>{
 const {GENERIC_PRIVACY:p,X_ADS_PRIVACY:prev}=require('../dist/src/platform/legal-documents');
 const old=genericProblems(prev);
 for(const w of ['detail cf_post_visitor','detail cf_guest','detail SHA-256','detail 하루 200회','detail 결제 금액, 카드·계좌','detail 입력한 값은 가리고','missing 9. 주문 식별번호, 결제 금액과 통화','missing 2. 유입 출처·매체·캠페인·광고 소재'])assert.ok(old.includes(w),w);
 const without=(from,to)=>({...p,sections:p.sections.map(s=>({...s,body:s.body.split(from).join(to)}))});
 assert.ok(genericProblems(without('X Corp.','X')).includes('missing X Corp.'));
 assert.ok(genericProblems(without('주식회사 옥토버스(OCTOMO)','문자 확인 업체')).includes('missing 주식회사 옥토버스(OCTOMO)'));
 assert.ok(genericProblems(without('최대 13개월','일정 기간')).includes('missing 최대 13개월'));
 assert.ok(genericProblems(without('결제 기능을 이용하는 경우 ','')).includes('missing 8. 토스페이먼츠, KG이니시스: 결제 기능을 이용하는 경우'));
 assert.ok(genericProblems(without('그에 따릅니다.','그에 따릅니다. 중요한 변경은 적용하기 전에 미리 알립니다.')).includes('detail 적용하기 전에 미리'));
 assert.ok(genericProblems(without('주문 식별번호, 결제 금액과 통화','주문 식별번호')).includes('missing 9. 주문 식별번호, 결제 금액과 통화'));
 assert.ok(genericProblems(without('클릭 움직임','cf_post_visitor 클릭 움직임')).includes('detail cf_post_visitor'));
});

// 2026-11-23 /pilot-work: signup requires the phone check (encrypted number) and stores the first-visit referral, so article 2 and
// the signup collection notice name both, as a same-day generic.2 / collection version.
const SIGNUP_PHONE='휴대폰 번호(가입 때 번호 소유 확인용, 암호화 보관';
const signupNoticeProblems=(p,c)=>{const problems=[],p2=p.sections.find(s=>s.title.startsWith('2. ')).body,ct=c.sections.map(s=>s.body).join('\n');
 if(!/필수 항목: [^\n]*휴대폰 번호\(가입 때 번호 소유 확인용, 암호화 보관/.test(p2))problems.push('privacy 2 required phone');
 for(const w of ['휴대폰 번호','암호화해 보관','가입 경로 정보(유입 출처·매체·캠페인·광고 소재 표시값, 첫 방문 페이지·시각)'])if(!ct.includes(w))problems.push('collection '+w);
 for(const w of GENERIC_FORBIDDEN)if(ct.includes(w))problems.push('collection detail '+w);
 return problems;};
test('2026-11-23 generic.2 + collection: phone in article 2 required items and the signup notice names phone and referral',()=>{
 const m=require('../dist/src/platform/legal-documents'),{GENERIC_PRIVACY:g1,GENERIC2_PRIVACY:p,SIGNUP_COLLECTION:c}=m,legal=new LegalDocumentsService();
 assert.equal(p.version,'2026-11-23.generic.2');assert.equal(c.version,'2026-11-23.collection.1');
 for(const d of [p,c]){assert.equal(d.status,'published');assert.equal(d.publishedAt,'2026-11-23');assert.equal(d.effectiveAt,'2026-11-23');}
 assert.deepEqual(signupNoticeProblems(p,c),[]);assert.deepEqual(genericProblems(p),[]);
 // only article 2 differs from generic.1, and only by the phone item
 assert.deepEqual(p.sections.map(s=>s.title),g1.sections.map(s=>s.title));
 p.sections.forEach((s,i)=>{if(!s.title.startsWith('2. '))assert.deepEqual(s,g1.sections[i],s.title);});
 assert.equal(p.sections[1].body.replace(/휴대폰 번호\(가입 때 번호 소유 확인용, 암호화 보관, 4조 휴대폰 번호 확인 참고\), /,''),g1.sections[1].body);
 assert.ok(p.notice.startsWith(g1.notice)&&p.notice.includes('휴대폰 번호'));
 // article 4 and 7 already describe the phone check and its deletion; 14's "same-day" sentence still holds
 assert.match(p.sections.find(s=>s.title.startsWith('4. ')).body,/휴대폰 번호 확인: 회원가입 때/);
 assert.match(p.sections.find(s=>s.title.startsWith('7. ')).body,/휴대폰 번호·가입 경로 정보/);
 assert.match(p.sections.find(s=>s.title.startsWith('14. ')).body,/2026년 11월 23일부터 적용/);
 const day=legal.catalog(new Date('2026-11-23T00:00:00+09:00'));assert.deepEqual(day.documents.privacy,m.GENERIC4_PRIVACY,'generic.3 and .4 (same day) follow');assert.deepEqual(day.collection,c);
 // the signup privacy acknowledgement hash covers the new collection notice
 legal.catalog=now=>LegalDocumentsService.prototype.catalog.call(legal,now||new Date('2026-11-23T12:00:00+09:00'));
 const v=legal.signup().versions.privacy;assert.match(v,/^2026-11-23\.generic\.4:[0-9a-f]{64}$/);
 assert.deepEqual(legal.consents({policyVersions:legal.signup().versions,marketing:false})[1].document_snapshot.collection,c);
});
test('2026-11-23 generic.2 control: the checker flags the generic.1 text and the 2026-10-30.3 collection notice',()=>{
 const {GENERIC_PRIVACY:g1,GENERIC2_PRIVACY:p,SIGNUP_COLLECTION:c}=require('../dist/src/platform/legal-documents');
 const old=new LegalDocumentsService().catalog(XADS_DAY).collection;assert.equal(old.version,'2026-10-30.3');
 const problems=signupNoticeProblems(g1,old);
 for(const w of ['privacy 2 required phone','collection 휴대폰 번호','collection 가입 경로 정보(유입 출처·매체·캠페인·광고 소재 표시값, 첫 방문 페이지·시각)'])assert.ok(problems.includes(w),w);
 assert.ok(signupNoticeProblems(p,{...c,sections:c.sections.map(s=>({...s,body:s.body+' 휴대폰 번호의 해시를 보관합니다.'}))}).includes('collection detail 해시'));
});

// 2026-11-23 user decision (AI photo review overhaul): the review comment goes to OpenAI for a meaningful-opinion check. That purpose
// and item were not in generic.2 (OpenAI: advisor, safety checks, guest caption) → same-day generic.3 naming it in 8, 16 and 17.
const reviewProblems=doc=>{const body=t=>doc.sections.find(s=>s.title.startsWith(t)).body,problems=[];
 if(!/OpenAI OpCo, LLC: [^\n]*AI 사진 리뷰 한마디 확인/.test(body('8. ')))problems.push('8 openai purpose');
 if(!/리뷰\(별점, 평가 선택, 한마디\)/.test(body('16. ')))problems.push('16 review items');
 if(!/목적은 유해성 검사와 리뷰 한마디 확인/.test(body('16. ')))problems.push('16 transfer purpose');
 if(!/리뷰 한마디 확인\(OpenAI/.test(body('17. ')))problems.push('17 guest');
 return problems;};
test('2026-11-23 generic.3: the review comment check (OpenAI) is named in 8, 16 and 17; nothing else changes',()=>{
 const m=require('../dist/src/platform/legal-documents'),{GENERIC2_PRIVACY:g2,GENERIC3_PRIVACY:p}=m,legal=new LegalDocumentsService();
 assert.equal(p.version,'2026-11-23.generic.3');for(const k of ['status','publishedAt','effectiveAt'])assert.equal(p[k],g2[k],k);
 assert.deepEqual(reviewProblems(p),[]);assert.deepEqual(genericProblems(p),[]);
 assert.deepEqual(p.sections.map(s=>s.title),g2.sections.map(s=>s.title));
 p.sections.forEach((s,i)=>{if(!['8. ','16. ','17. '].some(n=>s.title.startsWith(n)))assert.deepEqual(s,g2.sections[i],s.title);});
 assert.ok(p.notice.startsWith(g2.notice)&&p.notice.includes('리뷰의 한마디'));
 const day=legal.catalog(new Date('2026-11-23T00:00:00+09:00'));assert.deepEqual(day.documents.privacy,m.GENERIC4_PRIVACY,'same-day generic.4 follows');
 for(const k of ['terms','policy'])assert.deepEqual(day.documents[k],legal.catalog(new Date('2026-11-22T12:00:00+09:00')).documents[k],k+' unchanged');
});
test('2026-11-23 generic.3 control: the checker flags generic.2',()=>{
 const {GENERIC2_PRIVACY:g2}=require('../dist/src/platform/legal-documents');
 assert.deepEqual(reviewProblems(g2),['8 openai purpose','16 review items','16 transfer purpose','17 guest']);
});

// 2026-11-23 user decision ("10년 보관으로 하자"): AI request records, guest trial records and reviews are kept 10 years and deleted
// earlier on withdrawal (members) or a deletion request → same-day generic.4 changing only 7, 16 and 17.
const tenYearProblems=doc=>{const body=t=>doc.sections.find(s=>s.title.startsWith(t)).body,problems=[];
 if(!body('7. ').includes('AI 사진 편집·체험의 요청 문구와 선택 옵션, 비회원 체험 기록(올린 사진·만든 사진·게시물)과 AI 사진 리뷰는 서비스 운영·품질 개선·부정 이용 대응·문의 대응을 위해 10년 보관하고, 회원은 탈퇴(위 회원 정보 기준)나 삭제 요청 시, 비회원은 삭제 요청(12조) 시 그보다 먼저 파기합니다.'))problems.push('7 ten years');
 if(/암호화해 30일 보관/.test(body('7. '))||/암호화해 30일 보관/.test(body('17. ')))problems.push('30-day prompt retention');
 if(!body('16. ').includes('요청 문구와 선택 옵션, 리뷰, 이용 횟수 기록의 보관은 7조를 따릅니다.'))problems.push('16 review retention');
 if(/게시 후 30일이 지나면 삭제|7일 이내 삭제/.test(body('17. '))||!body('17. ').includes('7조에 따라 10년 보관하고, 삭제를 요청하면(12조) 그보다 먼저 파기합니다.'))problems.push('17 guest retention');
 return problems;};
test('2026-11-23 generic.4: 10-year retention of AI request/trial/review records in 7, 16 and 17; nothing else changes',()=>{
 const m=require('../dist/src/platform/legal-documents'),{GENERIC3_PRIVACY:g3,GENERIC4_PRIVACY:p}=m,legal=new LegalDocumentsService();
 assert.equal(p.version,'2026-11-23.generic.4');for(const k of ['status','publishedAt','effectiveAt','updatedAt'])assert.equal(p[k],g3[k],k);
 assert.deepEqual(tenYearProblems(p),[]);assert.deepEqual(genericProblems(p),[]);assert.deepEqual(reviewProblems(p),[]);
 assert.deepEqual(p.sections.map(s=>[s.title,s.links]),g3.sections.map(s=>[s.title,s.links]));
 p.sections.forEach((s,i)=>{if(!['7. ','16. ','17. '].some(n=>s.title.startsWith(n)))assert.deepEqual(s,g3.sections[i],s.title);else assert.notEqual(s.body,g3.sections[i].body,s.title);});
 // 12 (where a guest asks for deletion) names the privacy officer's email/phone for people who cannot sign in
 assert.match(p.sections.find(s=>s.title.startsWith('12. ')).body,/로그인이 어려운 경우에는 개인정보 보호책임자/);
 assert.ok(p.notice.startsWith(g3.notice)&&p.notice.includes('10년'));
 assert.match(p.sections.find(s=>s.title.startsWith('14. ')).body,/2026년 11월 23일부터 적용/);
 const day=legal.catalog(new Date('2026-11-23T00:00:00+09:00'));assert.deepEqual(day.documents.privacy,p);
 assert.equal(legal.catalog(new Date('2026-11-22T23:59:00+09:00')).documents.privacy.version,'2026-11-22.x-ads.1');
 for(const k of ['terms','policy'])assert.deepEqual(day.documents[k],legal.catalog(new Date('2026-11-22T12:00:00+09:00')).documents[k],k+' unchanged');
 assert.deepEqual(day.collection,m.SIGNUP_COLLECTION);
});
test('2026-11-23 generic.4 control: the checker flags generic.3',()=>{
 const {GENERIC3_PRIVACY:g3}=require('../dist/src/platform/legal-documents');
 assert.deepEqual(tenYearProblems(g3),['7 ten years','30-day prompt retention','16 review retention','17 guest retention']);
});

test('PortOne payment integration appears once in article 8 from November 25 KST',()=>{
 const legal=new LegalDocumentsService();
 const sectionAt=time=>legal.catalog(new Date(time)).documents.privacy.sections.find(section=>section.title.startsWith('8. ')).body;
 const prior=sectionAt('2026-11-24T23:59:59+09:00');
 const current=sectionAt('2026-11-25T00:00:00+09:00');
 const entry='- 포트원(코리아포트원): 결제 연동 업무\n';
 assert.ok(!prior.includes(entry));
 assert.ok(current.includes(entry));
 assert.equal(current.replace(entry,''),prior);
});

test('portrait policy takes effect at midnight KST and preserves existing rights and documents',()=>{
 const legal=new LegalDocumentsService();
 const before=legal.catalog(new Date('2026-11-30T23:59:59+09:00')).documents;
 const after=legal.catalog(new Date('2026-12-01T00:00:00+09:00')).documents;
 assert.equal(after.policy.version,'2026-12-01.portrait.1');
 assert.deepEqual(after.policy.sections.slice(0,-1),before.policy.sections);
 assert.match(after.policy.sections.at(-1).body,/본인 인증을 거쳐 자기 얼굴만/);
 assert.deepEqual(after.terms,before.terms);
 assert.deepEqual(after.privacy,before.privacy);
});


test('KCP signup publishes the processing notice, keeps past consent and distinguishes phone ownership',()=>{
 const legal=new LegalDocumentsService();
 const before=legal.catalog(new Date('2026-12-02T23:59:59+09:00'));
 const after=legal.catalog(new Date('2026-12-03T00:00:00+09:00'));
 const section=(doc,prefix)=>doc.sections.find(s=>s.title.startsWith(prefix));
 const providers=section(after.documents.privacy,'8. ');
 assert.equal(before.documents.privacy.version,'2026-11-28.prompt-translation.2');
 assert.equal(before.documents.terms.version,'2026-11-29.guest-reward.1');
 assert.match(section(before.documents.privacy,'8. ').body,/KG이니시스 통합인증/);
 assert.match(providers.body,/포트원.*결제 연동.*휴대폰 본인확인/);
 assert.match(providers.body,/NHN KCP.*출금 비밀번호.*인증 결과 전달/);
 assert.match(providers.body,/옥토버스.*번호 소유 확인/);
 assert.match(providers.body,/KG이니시스: 결제/);
 assert.doesNotMatch(providers.body,/KG이니시스 통합인증/);
 assert.ok(providers.links.some(l=>l.href==='https://kcp.co.kr/renewPolicy?type=3'));
 assert.match(section(after.documents.privacy,'2. ').body,/생년월일은 연령을 확인할 때만.*CI.*대조용 값/);
 assert.match(after.collection.sections[0].body,/NHN KCP.*만 19세 이상.*번호는 암호화/);
 assert.match(after.collection.sections[0].body,/가입 경로 정보/);
 assert.match(section(after.documents.privacy,'14. ').body,/2026년 12월 3일.*NHN KCP/);
 assert.doesNotMatch(section(after.documents.terms,'2. ').body,/연동은 준비 중|누구나 이메일 인증으로/);
 assert.deepEqual(after.documents.policy,before.documents.policy);
 assert.deepEqual(after.marketing,before.marketing);
 legal.catalog=()=>before;
 const oldVersions=legal.signup().versions;
 legal.catalog=()=>after;
 const versions=legal.signup().versions;
 assert.notEqual(oldVersions.terms,versions.terms);
 assert.notEqual(oldVersions.privacy,versions.privacy);
 assert.throws(()=>legal.consents({policyVersions:oldVersions}),error('POLICY_VERSION_CHANGED'));
 assert.deepEqual(legal.consents({policyVersions:versions})[1].document_snapshot.collection,after.collection);
});
test('2026-12-06 closing.1: terms match the released give-back cap, closing payout and card pause; other documents unchanged',()=>{
 const s=new LegalDocumentsService(),now=s.catalog(new Date('2026-12-06T12:00:00+09:00')),prev=s.catalog(new Date('2026-12-05T12:00:00+09:00'));
 const t=now.documents.terms,body=title=>t.sections.find(x=>x.title.startsWith(title)).body;
 assert.equal(t.version,'2026-12-06.closing.1');assert.equal(t.effectiveAt,'2026-12-06');assert.equal(prev.documents.terms.version,'2026-12-03.kcp.1');
 assert.ok(body('13. ').includes('하루 5회까지는 무료 횟수를 되돌리고, 그 이상은 사용한 것으로 봅니다.'));
 assert.ok(!body('13. ').includes('안전 기준에 걸려 거절되면 무료 횟수는 사용한 것으로 봅니다.'));
 assert.ok(body('6. ').includes('파트너십 종료 30일 후 정산이 끝난 수익과 후원받은 콩은 최소 출금 기준과 관계없이 출금 수수료를 공제해 정산 계좌로 지급합니다.'));
 assert.ok(body('4. ').includes('점검이나 장애가 있으면 카드 결제를 일시 중단할 수 있으며, 이때도 무통장입금은 이용할 수 있습니다.'));
 const changed=t.sections.filter((x,i)=>x.body!==prev.documents.terms.sections[i].body).map(x=>x.title.split('.')[0]);assert.deepEqual(changed,['4','6','13']);
 for(const k of ['privacy','policy'])assert.deepEqual(now.documents[k],prev.documents[k]);
 assert.equal(s.signup().signupReady,true);
});

test('2026-12-07 rewards.1: clause 13 adds the review-inclusive heart cap and the 90-day reward validity; nothing else changes',()=>{
 const s=new LegalDocumentsService(),now=s.catalog(new Date('2026-12-07T12:00:00+09:00')),prev=s.catalog(new Date('2026-12-06T12:00:00+09:00'));
 const t=now.documents.terms,body=title=>t.sections.find(x=>x.title.startsWith(title)).body;
 assert.equal(t.version,'2026-12-07.rewards.1');assert.equal(t.effectiveAt,'2026-12-07');assert.equal(prev.documents.terms.version,'2026-12-06.closing.1');
 assert.ok(body('13. ').includes('하루 최대 100하트(하트 게임과 리뷰 보상 합산)'));
 assert.ok(body('13. ').includes('무료로 받은 횟수는 받은 날부터 90일 동안 쓸 수 있고(2026년 12월 7일 전에 받은 횟수는 2026년 12월 7일부터 90일)'));
 const changed=t.sections.filter((x,i)=>x.body!==prev.documents.terms.sections[i].body).map(x=>x.title.split('.')[0]);assert.deepEqual(changed,['13']);
 for(const k of ['privacy','policy'])assert.deepEqual(now.documents[k],prev.documents[k]);
});
