import {mailLogo} from './logo';

export type CodePurpose = 'verify' | 'reset' | 'email-change';
const codeCopy = {
  verify: ['이메일 인증 코드', '이메일을 인증해주세요', '크레팬스 회원가입 화면에 아래 인증 코드를 입력해주세요.'],
  reset: ['비밀번호 재설정 코드', '비밀번호를 재설정해주세요', '비밀번호 재설정 화면에 아래 인증 코드를 입력해주세요.'],
  'email-change': ['이메일 변경 인증 코드', '새 이메일을 인증해주세요', '계정 이메일 주소를 변경하려면 아래 인증 코드를 입력해주세요.'],
} as const;
export const noticeCopy = {
  'moderation': ['크레팬스 운영 조치 안내', '운영 조치를 안내드립니다', '운영 정책에 따라 아래 조치를 했습니다. 이의가 있으면 고객센터로 설명과 자료를 보내 주세요.', '자세히 보기'],
  'bean-expiry': ['콩 유효기간이 곧 끝납니다', '콩 유효기간 만료 예정', '아래 안내된 만료일이 지나면 해당 콩의 미사용 잔액이 소멸합니다. 기간 안에 후원에 사용하거나, 충전한 콩은 지갑에서 환불을 신청할 수 있습니다.', '콩 지갑 보기'],
  'event-bean-expiry': ['프로모션 콩 사용기한이 곧 끝납니다', '프로모션 콩 사용기한 안내', '이벤트나 광고성 정보 수신 동의 혜택으로 받은 프로모션 콩의 사용기한이 곧 끝납니다. 기한 안에 크리에이터 후원에 사용해 주세요.', '콩 지갑 보기'],
  'bean-exchange': ['네이버페이 포인트 교환 안내', '네이버페이 포인트 교환 안내', '신청하신 네이버페이 포인트 교환 처리 결과를 안내드립니다. 쿠폰번호는 크레팬스 상점의 콩 교환 내역에서 확인할 수 있습니다.', '교환 내역 보기'],
  'renewal-stopped': ['멤버십 자동 갱신이 종료되었습니다', '자동 갱신이 종료되었습니다', '결제가 완료되지 않아 멤버십 자동 갱신이 종료되었습니다. 결제수단을 확인한 후 다시 가입할 수 있습니다.', '구독 내역 보기'],
  'account-changed': ['계정 정보가 변경되었습니다', '계정 정보가 변경되었습니다', '계정 정보 변경 내역을 확인해주세요.', '계정 설정 확인'],
  'payment-completed': ['멤버십 결제가 완료되었습니다', '멤버십 결제가 완료되었습니다', '멤버십 결제 내역을 확인해주세요.', '결제 내역 보기'],
  'renewal-upcoming': ['멤버십 정기결제가 예정되어 있습니다', '다음 결제를 안내드립니다', '다음 정기결제가 예정되어 있습니다. 결제수단과 구독 상태를 확인해주세요.', '구독 관리'],
  'payment-failed': ['멤버십 결제를 완료하지 못했습니다', '결제수단을 확인해주세요', '멤버십 결제를 완료하지 못했습니다. 등록된 결제수단의 상태를 확인해주세요.', '결제수단 관리'],
  'subscription-cancelled': ['멤버십 구독 해지가 예약되었습니다', '구독 해지가 예약되었습니다', '이용 종료 시점까지 멤버십을 이용할 수 있으며 다음 정기결제는 진행되지 않습니다.', '구독 내역 보기'],
  'subscription-ended': ['멤버십 구독이 종료되었습니다', '멤버십 구독이 종료되었습니다', '멤버십 이용기간이 종료되었습니다. 그동안 이용해주셔서 감사합니다.', '구독 내역 보기'],
  'refund-completed': ['환불이 처리되었습니다', '환불 처리가 완료되었습니다', '멤버십 결제의 환불 처리가 완료되었습니다.', '환불 내역 보기'],
  'withdrawal-received': ['출금 신청이 접수되었습니다', '출금 신청이 접수되었습니다', '신청하신 출금 내용을 확인해주세요. 처리 상태는 출금 내역에서 확인할 수 있습니다.', '출금 내역 보기'],
  'withdrawal-completed': ['출금이 완료되었습니다', '출금이 완료되었습니다', '수령 계좌의 입금 내역을 확인해주세요.', '출금 상세 보기'],
  'withdrawal-failed': ['출금을 완료하지 못했습니다', '출금 계좌를 확인해주세요', '아래 사유와 수령 계좌 정보를 확인해주세요.', '출금 상세 보기'],
  'withdrawal-pin-changed': ['출금 PIN이 변경되었습니다', '출금 PIN이 변경되었습니다', 'PASS 본인인증으로 출금 PIN을 새 번호로 바꿨습니다.', '출금 PIN 확인'],
  'password-changed': ['계정 비밀번호가 변경되었습니다', '계정 비밀번호가 변경되었습니다', '크레팬스 계정 비밀번호가 변경되어 다른 기기에서는 로그아웃되었습니다. 본인이 바꾸지 않았다면 로그인 화면의 비밀번호 찾기로 바로 다시 바꾸고 고객센터에 알려 주세요.', '계정 설정 열기'],
  'withdrawal-pin-locked': ['출금 PIN 사용이 중지되었습니다', '출금 PIN을 다시 설정해주세요', '출금 PIN을 여러 번 잘못 입력해 PIN 사용을 중지했습니다. PASS 본인인증으로 새 PIN을 설정해주세요.', '출금 PIN 재설정'],
} as const;
const clean = (value: string) => String(value).replace(/\u2014/g, ', ');
const escape = (value: string) => clean(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const security = '본인이 요청하지 않았다면 이 메일을 무시하셔도 됩니다. 인증 코드는 다른 사람에게 알려주지 마세요.';
const linkStyle = 'display:inline-block;background:transparent;border:0;border-radius:0;padding:0;color:#1746C7;font-size:14px;line-height:1.8;font-weight:bold;text-decoration:underline;text-underline-offset:5px';
// hero: optional image shown between the logo and the title (welcome mail popper icon, 2026-11-18).
function render(subject: string, title: string, intro: string, body: string, plain: string, note: string, hero = '', preheader = intro) {
  const text = clean(`${title}\n\n${intro}\n\n${plain}\n\n${note}\n\n© CREFANS\n이 메일은 계정 및 서비스 이용에 관한 자동 안내 메일입니다.`);
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#fff;color:#262832;font-family:Arial,'Apple SD Gothic Neo',sans-serif"><div style="display:none;max-height:0;overflow:hidden">${escape(preheader)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:540px;background:white;border:0;border-radius:0;border-spacing:0"><tr><td style="padding:24px 16px 0"><img src="cid:crefans-logo@crefans.com" width="112" alt="crefans" style="display:block;border:0;max-width:100%;height:auto">${hero}<h1 style="font-size:22px;line-height:1.45;letter-spacing:-.6px;margin:${hero?'16px':'30px'} 0 12px;color:#262832">${escape(title)}</h1><p style="font-size:14px;line-height:1.8;color:#616875;margin:0;word-break:keep-all;overflow-wrap:anywhere">${escape(intro)}</p>${body}<p style="font-size:12px;line-height:1.8;color:#7a818d;border:0;padding:0;margin:30px 0 0;word-break:keep-all;overflow-wrap:anywhere">${escape(note)}</p></td></tr><tr><td style="padding:22px 16px 24px;background:white;border:0;font-size:11px;line-height:1.8;color:#8b929c">© CREFANS<br>이 메일은 계정 및 서비스 이용에 관한 자동 안내 메일입니다.</td></tr></table></td></tr></table></body></html>`;
  return {subject: `[크레팬스] ${clean(subject)}`, text, html, attachments: [{filename:'crefans-logo.png',content:mailLogo,cid:'crefans-logo@crefans.com',contentType:'image/png',contentDisposition:'inline' as const}]};
}
export function codeMail(code: string, purpose: CodePurpose) {
  if (!/^\d{6}$/.test(code) || !Object.prototype.hasOwnProperty.call(codeCopy, purpose)) throw new Error('Invalid verification mail');
  const [subject,title,intro] = codeCopy[purpose];
  // 2026-12-10: Gmail shows its "copy code" chip by heuristics (no published markup), so the code sits in the subject, preview text and next to a "인증 코드" label.
  return render(`${subject} ${code}`,title,intro,`<p style="font-size:13px;line-height:1.6;margin:28px 0 0;color:#616875;text-align:left">인증 코드</p><p style="background:transparent;color:#1746C7;border:0;border-radius:0;text-align:left;padding:0;margin:4px 0 8px;font-size:36px;font-weight:bold;letter-spacing:7px">${code}</p><p style="font-size:12px;line-height:1.8;margin:0;color:#7a818d;text-align:left">발송 시점부터 10분간 유효합니다.</p>`,`인증 코드: ${code}\n발송 시점부터 10분간 유효합니다.`,security,'',`인증 코드는 ${code}입니다. 10분간 유효합니다.`);
}
export function marketingMail(subject:string,body:string,unsubscribeUrl:string,advertisement:boolean){
 const url=new URL(unsubscribeUrl);
 if(url.protocol!=='https:'||!['crefans.com','beta.crefans.com'].includes(url.hostname)||url.username||url.password||url.port||url.pathname!=='/api/v1/marketing/unsubscribe')throw Error('Invalid unsubscribe URL');
 const contact='좋아하는일해야지(크레팬스) · 고객지원 khpark@crefans.com · 010-3211-3164';
 const result=render(subject,subject,advertisement?'수신에 동의한 크레팬스 이벤트·프로모션 안내입니다.':'광고 메일 수신 설정에 관한 안내입니다.',`<p style="white-space:pre-line;font-size:14px;line-height:1.8">${escape(body)}</p><p><a href="${escape(url.href)}" style="${linkStyle}">광고 메일 무료 수신거부</a></p>`,`${body}\n광고 메일 무료 수신거부: ${url.href}`,contact);
 result.subject=(advertisement?'(광고) ':'')+result.subject;
 result.html=result.html.replace('이 메일은 계정 및 서비스 이용에 관한 자동 안내 메일입니다.',advertisement?'이 메일은 광고성 정보입니다.':'이 메일은 수신 설정 처리에 관한 안내입니다.');
 result.text=result.text.replace('이 메일은 계정 및 서비스 이용에 관한 자동 안내 메일입니다.',advertisement?'이 메일은 광고성 정보입니다.':'이 메일은 수신 설정 처리에 관한 안내입니다.');
 return{...result,replyTo:'khpark@crefans.com',headers:{'List-Unsubscribe':`<${url.href}>`,'List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}};
}
// Billing notices deliver payment-failed/renewal-stopped; member notices deliver moderation/bean-expiry/event-bean-expiry
// and, since 2026-11-06, subscription-cancelled/subscription-ended/refund-completed (membership-notices.ts);
// since 2026-11-07 also payment-completed (membership payment and renewal success, finance.service finalize).
// Other notice templates remain prepared only, without event delivery.
/**
 * 통신판매중개자 고지(전자상거래법 제20조①, 시행규칙 제11조의2: 계약내용에 관한 서면에도 고지하고, 계약 당사자를 알리는 글씨와
 * 같거나 더 크게 표시). 문구는 이용약관 제1조(src/platform/legal-documents.ts)·프론트 lib/content/business.ts 와 같다. 2026-11-07 사용자 결정.
 */
export const intermediaryNotice = 'AI 이용권·콩·광고상품은 크레팬스가 직접 판매합니다. 크리에이터 멤버십 거래에서 크레팬스는 통신판매중개자로 거래 당사자가 아니며, 멤버십의 판매자는 각 크리에이터입니다.';
// Membership payment mail is a written contract notice: it must carry a '판매자' (creator) row and the notice.
const sellerKinds = new Set<string>(['payment-completed']);
const rowStyle = 'padding:8px 0;vertical-align:top;font-size:13px';
export function noticeMail(kind: keyof typeof noticeCopy, rows: Array<[string,string]>, actionUrl: string, note: string) {
  if (!Object.prototype.hasOwnProperty.call(noticeCopy,kind)) throw new Error('Unknown notice');
  const url = new URL(actionUrl);
  if (url.protocol !== 'https:' || !['crefans.com','beta.crefans.com'].includes(url.hostname) || url.username || url.password || url.port) throw new Error('Invalid mail action URL');
  if (sellerKinds.has(kind) && !rows.some(([label,value])=>label==='판매자'&&String(value||'').trim())) throw new Error('Seller required');
  const [subject,title,intro,action] = noticeCopy[kind];
  const table = rows.map(([label,value])=>`<tr><td style="${rowStyle};color:#626b7c">${escape(label)}</td><td align="right" style="${rowStyle}">${escape(value)}</td></tr>`).join('');
  const notice = sellerKinds.has(kind) ? `<p data-notice="intermediary" style="font-size:13px;line-height:1.8;color:#262832;margin:0 0 24px;word-break:keep-all;overflow-wrap:anywhere">${escape(intermediaryNotice)}</p>` : '';
  return render(subject,title,intro,`<table role="presentation" width="100%" style="font-size:13px;margin:24px 0">${table}</table>${notice}<a href="${escape(url.href)}" style="${linkStyle}">${escape(action)}</a>`,rows.map(([k,v])=>`${k}: ${v}`).join('\n')+(notice?`\n${intermediaryNotice}`:'')+`\n${action}: ${url.href}`,note);
}

// Welcome mail, informational version only (user decision 2026-11-18; approved mockup .local/welcome-mail-ai-mockup.html).
// No benefits, events, prices or tickets: those would make it advertising (정보통신망법 제50조, KISA 2026 guide; see the
// front night-work notes 2026-11-18). Images are mail-only JPEG/PNG copies served by the front at /brand/mail/ on the same
// allow-listed https origin as the button, so remote-image blocking clients still read every step as text.
const mailOrigins = ['crefans.com','beta.crefans.com'];
export const welcomeSubject = '가입을 축하해요, 사진 한 장으로 시작해 보세요';
const welcomeExamples: Array<[string,string,string]> = [['welcome-base-v1.jpg','원본 사진','원본'],['welcome-maid-v1.jpg','메이드 코스튬 결과','메이드'],['welcome-gothic-v1.jpg','고딕 코스튬 결과','고딕'],['welcome-idol-v1.jpg','아이돌 코스튬 결과','아이돌']];
const welcomeSteps = ['얼굴이 잘 보이는 사진을 올려요.','코스튬·배경·포즈 프리셋을 골라요.','완성된 사진을 게시물로 바로 올려요.'];
export function welcomeMail(data: {nickname: string; email: string; joinedAt: string}, actionUrl: string) {
  const url = new URL(actionUrl);
  if (url.protocol !== 'https:' || !mailOrigins.includes(url.hostname) || url.username || url.password || url.port || url.pathname !== '/service/landing-ai-image-generation') throw new Error('Invalid mail action URL');
  const asset = (name: string) => escape(`${url.origin}/brand/mail/${name}`);
  const name = String(data.nickname || '').trim() || '회원';
  const title = `가입을 축하해요, ${name}님`;
  const intro = '크레팬스에서는 내 사진 한 장으로 코스튬·배경·포즈를 바꾼 화보를 만들 수 있어요. 얼굴은 그대로, 분위기만 새롭게요.';
  const hero = `<img src="${asset('welcome-popper-v1.png')}" width="88" height="88" alt="" style="display:block;border:0;margin:28px 0 0">`;
  const cell = ([file,alt,label]: [string,string,string], left: boolean) => `<td width="50%" style="padding:${left?'0 5px 12px 0':'0 0 12px 5px'};vertical-align:top"><img src="${asset(file)}" alt="${escape(alt)}" width="250" height="313" style="max-width:100%;display:block;width:100%;height:auto;border:0;border-radius:8px"><p style="margin:6px 0 0;font-size:11px;color:#7a818d;text-align:center">${escape(label)}</p></td>`;
  const grid = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0 0;table-layout:fixed"><tr>${cell(welcomeExamples[0],true)}${cell(welcomeExamples[1],false)}</tr><tr>${cell(welcomeExamples[2],true)}${cell(welcomeExamples[3],false)}</tr></table><p style="font-size:11px;line-height:1.7;color:#8b929c;margin:0 0 24px">예시는 AI로 만든 가상 인물입니다.</p>`;
  const steps = `<p style="font-size:14px;line-height:1.8;color:#262832;margin:0 0 6px;font-weight:bold">3단계면 끝나요</p><ol style="font-size:14px;line-height:1.9;color:#616875;margin:0 0 24px;padding-left:20px;word-break:keep-all">${welcomeSteps.map(step=>`<li>${escape(step)}</li>`).join('')}</ol>`;
  const button = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:8px 0 0"><tr><td align="center" bgcolor="#2563eb" style="border-radius:10px;background:#2563eb"><a href="${escape(url.href)}" style="display:block;padding:16px 20px;color:#ffffff;font-size:17px;line-height:1.4;font-weight:bold;text-decoration:none;border-radius:10px">AI 사진 편집 시작하기</a></td></tr></table>`;
  const note = `가입 이메일 ${data.email} · 가입일 ${data.joinedAt}\n본인이 가입하지 않았다면 고객센터(khpark@crefans.com)로 알려 주세요.`;
  const plain = `예시: 원본·메이드·고딕·아이돌 (예시는 AI로 만든 가상 인물입니다.)\n\n3단계면 끝나요\n${welcomeSteps.map((step,i)=>`${i+1}. ${step}`).join('\n')}\n\nAI 사진 편집 시작하기: ${url.href}`;
  const result = render(welcomeSubject, title, intro, grid + steps + button, plain, note, hero);
  // The note keeps its line break in HTML (escape() runs first, so the break cannot come from member input).
  result.html = result.html.replace(escape(note), escape(note).replace('\n', '<br>'));
  return result;
}
