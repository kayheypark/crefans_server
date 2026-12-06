<!-- 2026-11-03 최신 실행 검사: 전체198 / 유저85 / 스튜디오46 / 콘솔87. 아래 날짜가 명시된 과거 집계와 구분. -->
# CREFANS v1 API 계약

새 서비스의 HTTP 진입점은 `/api/v1`. 실행은 `src/platform/main.ts`, 별도 자동 작업은 `src/platform/worker.ts`. 기존 앱의 비버전 API와 Cognito 컨트롤러는 이 런타임에 등록하지 않는다. 파괴적인 응답·의미 변경은 `/api/v2`로 분리한다.

## Swagger / OpenAPI

운영 문서는 **[유저](https://admin.crefans.com/api/v1/admin/docs/user)**, **[크리에이터 스튜디오](https://admin.crefans.com/api/v1/admin/docs/studio)**, **[관리자 콘솔](https://admin.crefans.com/api/v1/admin/docs/console)** 세 Swagger 페이지로 분리한다. 먼저 같은 도메인의 [콘솔 로그인](https://admin.crefans.com/login)을 완료해야 한다. 페이지 이름은 API 분류를 뜻하며 세 문서 모두 관리자만 열람한다. 로컬은 같은 경로의 `http://127.0.0.1:3001`이며 API를 호출할 수 있는 관리자 세션 쿠키가 필요하다.

- `/api/v1/admin/docs/user`, `/api/v1/admin/docs/studio`, `/api/v1/admin/docs/console`: Swagger UI. 각 경로 뒤 `/openapi.json`·`/openapi.yaml`은 해당 문서만 담는 OpenAPI 3.0 원문이다. 기존 `/api/v1/admin/docs`는 인증 후 유저 문서로 이동하며 종전 통합 원문 경로는 제공하지 않는다. 문서 화면·원문·정적 파일 모두 기존 회원 세션 및 활성 관리자 guard로 보호한다. 비로그인 401, 일반 회원·비활성 관리자 403. 검색엔진 색인·캐시·외부 validator 전송을 차단한다.
- 유저 문서 **67개**, 스튜디오 문서 **44개**(전용 28개 + 공통 16개), 콘솔 문서 **45개**(관리자 42개 + 공통 로그인·갱신·로그아웃 3개). 2026-10-28 현재 작업 트리의 OpenAPI 검사에서 재집계했다. 스튜디오 공통 API는 실제 화면/어댑터에서 사용하는 세션·초기화·본인확인 시작/결과·미디어·메시지/차단/신고·브라우저 오류 보고를 포함한다. 팬 전용 결제/구독과 스튜디오 전용 수익/정산/출금은 각각 분리한다. 각 문서에는 해당 API가 참조하는 모델·인증 스키마·기능 그룹만 표시하고 상단 링크로 전환한다. 세 문서의 합집합은 전체 137개 API와 일치하며 공통 API를 별도 사업 API로 중복 계산하지 않는다.
- 등록된 신규 플랫폼 controller의 **124개 API**를 자동 수집한다. 구형 Cognito API, worker 내부 작업, 테스트 제어 API는 제외한다. 문서 리소스 자체는 사업 API 개수에 포함하지 않는다. 미디어 GET 경로의 Express HEAD 지원도 설명한다.
- `src/platform/openapi.ts`가 실제 route/guard를 읽고, `src/platform/openapi-contract.ts`가 요청·응답 스키마와 의미를 정의한다. controller에 API를 추가·삭제하고 계약을 갱신하지 않으면 문서 생성 검사가 실패한다. 파라미터 이름과 핵심 응답 변환도 회귀 검사한다. 임의 JSON 필드는 변동 가능한 데이터로 명시하며 검증하지 않은 SDK 생성 호환성을 보장하지 않는다.
- 운영 문서는 **조회용**이다. `Try it out` 및 요청 실행을 비활성화한다. 결제·환불·출금·발송·콘텐츠 소비 기록이 문서 확인 중 발생하지 않게 한다. 실제 API 권한과 기능은 변경하지 않는다. 요청을 직접 실행하는 API 클라이언트에는 기존 쿠키·Origin 규약을 적용한다.
- 인증 증명·계좌번호·PIN 등은 실제 예시 값을 싣지 않는다. 문서 UI의 쿠키 인증을 수동 bearer 토큰 방식으로 바꾸지 않는다. 로그인 만료 시 콘솔에서 다시 로그인한 뒤 문서를 연다.
- 검사: `npm run test:openapi` (빌드 + 세 명세 유효성·124개 API 합집합/중복/누락 대조·권한별 HTTP 차단·직렬화 계약). 인증·DB 대역을 사용하며 실제 결제·PASS·은행 연동 완료의 증거가 아니다.

공식 근거(2026-10-23): [Nest OpenAPI](https://docs.nestjs.com/openapi/introduction), [인증 스키마](https://docs.nestjs.com/openapi/security), [Swagger UI 설정](https://swagger.io/docs/open-source-tools/swagger-ui/usage/configuration/). Nest10과 호환되는 `@nestjs/swagger` 7.4.2를 고정하고 이 패키지 하위 lodash4.18.1·js-yaml4.3.2를 적용했다. [Lodash 보안 권고](https://github.com/advisories/GHSA-r5fr-rjxr-66jc), [YAML 보안 권고](https://github.com/advisories/GHSA-2883-xcg3-v3hh)의 수정 범위를 확인했다. 저장소 전체의 기존 의존성 취약점까지 해결했다는 뜻은 아니다.

운영 배포 및 검사 기록: [메시지 읽음·피드 카테고리 배포](../../crefans_front/docs/audit/feed-inbox-deployment-20261024.json), [세 문서 분리 검증 증거](./swagger-three-20261023.json), [두 문서 배포의 과거 기록](./swagger-split-20261023.json), [최초 통합 문서 배포의 과거 기록](./swagger-20261023.json).

## 공통 규약

```json
{"success":true,"data":{},"errorMessage":null,"errorCode":null}
```

```json
{"success":false,"data":null,"errorMessage":"로그인이 필요합니다.","errorCode":"UNAUTHORIZED"}
```

HTTP 상태는 보존한다. 400 입력, 401 세션, 403 권한, 404 없음, 409 상태/멱등 충돌, 429 제한, 503 공급자/설정 미준비. 내부 오류는 DB·외부 키·스택을 응답에 노출하지 않는다. `/media/:id/file`은 권한 확인된 바이너리/Range 응답이므로 성공 시 JSON을 감싸지 않는다. 관리형 S3 파일도 GET/HEAD/Range마다 세션·상품·기간·환불 권한을 확인한다. CDN은 viewer-request에서 현재 권한 확인 후 비공개 S3 파일을 전송하며 브라우저에 bearer 서명 URL을 제공하지 않는다. 직접 API 스트리밍은 같은 검사를 적용하는 롤백/호환 경로다. 복사한 URL만으로 비구독자가 접근할 수 없어야 한다.

인증은 HTTPOnly access/refresh 쿠키. 운영은 Secure·동일 출처. 쓰기 요청은 출처 검사, PASS 콜백은 원문 서명 검사. refresh 토큰은 일회용 회전한다. 프론트는 401에 단일 갱신·재요청, 지원 브라우저에서는 탭 사이 Web Locks로 중복 갱신을 직렬화한다. 일반 API에서 클라이언트 사용자 ID·가격·권한·인증완료 boolean을 신뢰하지 않는다.

아래 경로에는 `/api/v1`을 붙인다. 사용자 표시용 필드와 내부 DB snake_case를 섞지 않는다. 날짜 표시는 한국 시간 `YYYY-MM-DD`, 예약 시각은 ISO datetime, 금액은 정수 KRW. 목록의 필드별 계약은 `types/crefans*.ts`, 서버 변환은 `PlatformService`·studio/finance service에 있다.

## 인증과 공통 조회

| Method | 경로 | 인증 / 요청 · 응답 |
| --- | --- | --- |
| GET | /health | 공개; DB 준비 상태와 version |
| GET | /bootstrap | 선택 인증; 현재 사용자·팬 화면 데이터·계정 설정 |
| GET | /session | 회원; 세션 유효 여부 |
| GET | /common | 선택 인증; 공지·FAQ·정책·내 결제수단 legal에 시행 전 개정본이 있으면 `terms-next`·`policy-next` 키로 함께 준다(2026-11-02 재공지한 2026-12-02 시행본, KST 시행일에 terms·policy로 자동 교체. 처리방침 개정은 공지일부터 현재본). |
| GET | /ai-photo/low-success-costumes | 인증 불필요, `Cache-Control: public, max-age=600`. `{ids,backgroundIds,computedAt}` — 의상 카드 "성공률 낮음" 태그 대상 id. `backgroundIds`(2026-12-06)는 같은 규칙으로 계산한 배경 프리셋 id(첫 계산 전 `[]`). 워커가 KST 매일 05:00(마지막 계산 24시간 초과 시 기동 직후)에 최근 14일 AI 요청 기록(성공+정책 차단만 시도로)으로 계산: 시도 5회 이상, 30% 미만 태그·50% 이상 해제, 그 사이·시도 부족은 유지. 첫 계산 전 `ids:null`(프론트 내장 목록 사용). platform_settings `ai-costume-low-success`에 집계만 저장, 변경 시 운영 알림 `ai-photo.low_success_changed`(2026-11-23). |
| POST | /auth/signup/email/request | email; 6자리 코드, 10분 유효·180초 재요청 제한 |
| POST | /auth/signup/email/verify | email, code; 일회용 email proof |
| POST | /auth/signup/phone/start | email, emailProof, phone(010 11자리) → 보낼 6자리 코드·1666-3538·sms 링크·10분. 2026-11-16 OCTOMO(번호 소유 확인, 본인확인 아님), 다른 계정 번호면 409 PHONE_IN_USE |
| POST | /auth/signup/phone/confirm | email, emailProof, phone → OCTOMO 수신 조회 후 일회용 phoneProof(30분). 가입 요청에 phone·phoneProof 필수(키 설정 시, 없으면 403 PHONE_VERIFICATION_REQUIRED), 번호 HMAC을 새 계정에 연결 |
| POST | /identity/start | purpose=signup 또는 withdrawal-pin; attemptId/state/redirectUrl |
| POST | /identity/status | attemptId, state; 완료 시 서버 proof; URL에 증명값을 넣지 않음 |
| POST | /identity/callback | 공급자 원문 HMAC, reference·목적·만료 검증 |
| POST | /auth/identity | 과거 호출 호환용, PASS_NOT_CONFIGURED |
| POST | /auth/signup | email/password/nickname/terms/privacy/marketing/policyVersions + emailProof; PASS 모드는 identityProof, email-only 모드는 ageAcknowledged=true. 초대 링크(referralCode) 가입은 referralDisclosure=true 필수(추천인에게 가린 이메일·진행 상태 표시 동의, member_consents kind referral-disclosure, 2026-11-02). 2026-11-18: 성공 시 로그인과 같은 경로로 세션 쿠키 발급(`autoLogin`=true, 실패 시 false·가입 유지), `WELCOME_MAIL_ENABLED=true`면 정보성 가입 축하 메일 1건을 member_notices(`welcome:v1:{memberId}`)에 큐잉 — 최대 5회·72시간 재시도, 기존 회원 소급 없음 |
| POST | /auth/login | email/password; 쿠키 발급 |
| POST | /auth/refresh | refresh 쿠키; 기존 토큰 폐기 후 회전 |
| POST | /auth/logout | access 또는 refresh로 회원 세션 철회, 쿠키 삭제 |
| POST | /auth/forgot-password | email; SMTP 코드 요청 |
| POST | /auth/reset-password | email/code/password; 기존 세션 철회 |

`/auth/identity`는 과거 호출에 대해 PASS_NOT_CONFIGURED를 반환하는 호환용 경로다. 새 프론트는 /identity/start/status를 사용한다. signup은 가입 적용 가능한 시행본 이용약관·개인정보처리방침을 요구하고 수락 시점 원문 snapshot을 기록한다. PASS의 실명/CI/성인 확인은 서명된 공급자 결과만 사용한다. CI 원문 대신 HMAC을 저장한다.

## 팬 서비스

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /creators | 공개 검색; query/category/cursor, 20개 + nextCursor. 첫 페이지는 newCreators(등록일 내림차순·동일 시각 id 내림차순 최신6명)도 반환하며 후속 페이지는 빈 배열. 신규 목록은 첫 페이지 20명과 독립 조회하고 같은 검색어·분야·활성/검색 공개/회원 활성 조건 적용 |
| GET | /profiles/:id | UUID·회원 핸들·크리에이터 핸들 조회; 판매 멤버십 포함 |
| GET | /profiles/:id/connections | kind=followers/following, offset 기본0·20명. 비공개는 소유자 외403 CONNECTIONS_PRIVATE. show_followers/show_following 기본true, 비활성 회원 제외 |
| GET | /profiles/:id/following | 팔로잉 공개 또는 본인만 조회 |
| GET | /posts | creatorId/cursor/category; 20개 + nextCursor. 홈 category는 게시물 자체 카테고리(`postings.category_id`, 2026-11-24)로 페이지 분할 전에 필터(전체/미지정은 기존 전체). 카테고리 필터에서도 비활성 크리에이터·비활성 회원 글은 제외. 새 글은 작성 화면 선택 없이 서버가 '코스프레'로 저장(크리에이터·회원·비회원 체험 공통), 수정 시 기존 값 유지. creatorId 직접 조회에서는 category 무시 |
| GET | /posts/search | 비로그인 허용. `query`(최대 100자)·`cursor`. 피드와 같은 공개 조건 + 검색 공개 끔(allow_search=false)·비활성 회원 크리에이터 제외. 제목은 모든 글, 본문은 멤버십·상품 전용·민감 글이 아닌 글만 일치. 최신순 20개, `{posts,creators,nextCursor}`(빈 검색어는 빈 목록). 잠긴 글 본문은 피드와 같이 비움. 결과는 미리보기(2026-11-09 사용자 결정 "검색은 제외, 피드·상세는 열람"): 멤버십 글은 구독자에게도 `canAccess:false`·본문/미디어 없이 반환하고 consumeContent(checkout_orders.content_accessed_at 기록)를 호출하지 않는다. 열람 기록은 상세 `GET /posts/:id`에서만 남는다. 응답 형태 불변. |
| GET | /posts/:id | 직접 게시물 조회; 서버가 유료 본문·미디어 차단; views는 DB 누적 조회수 |
| GET | /posts/:id/comments-page | offset; 댓글 10개 + nextOffset |
| GET | /posts/:id/comments | parentId가 있으면 2뎁스 답글; 권한·전역/게시물 댓글 설정 검증 |
| POST | /posts/:id/comments | 회원; body, 선택 parentId. 게시물 작성자가 차단한 회원은 403 COMMENT_BLOCKED(기존 댓글은 유지). 본문의 "@이름"을 서버가 태그로 판별: 게시물 작성자(페이지 이름·닉네임)와 보이는 댓글 작성자만, 같은 이름 2명 이상·본인 제외, 최대 10명 → 목록 `mentions:[{id,name}]`(탈퇴·비활성 제외). 수정 시 다시 판별. 알림 type `comment`(목록 분류 '댓글'): 댓글→게시물 작성자, 답글→원 댓글 작성자, 태그→태그된 사람, 1인 1건·작성자 본인·차단 관계 제외. 스튜디오 답글도 원 댓글 작성자에게 알림 |
| GET | /posts/:id/mention-candidates | 회원; 게시물 이용 권한(열람 기록 없음). 태그할 수 있는 사람 `[{name,image}]`(본인·차단 관계 제외, 회원 ID 없음) |
| PUT | /posts/:id/comments/:commentId/like | 회원; enabled:boolean 필수. 댓글·답글 좋아요/취소 멱등 설정. 응답 {liked,likes}. 게시물 접근 권한·댓글 설정·작성자 차단·댓글 소속·숨김·삭제·부모 숨김 검사. 삭제된 부모 아래 보이는 답글은 허용. 같은 회원 중복 집계 없음. |
| PUT | /posts/:id/comments/:commentId | 회원; body 1~1000자. 게시물 이용 권한 + 내가 쓴(삭제·숨김 아닌) 댓글·답글만, 아니면 403 NOT_COMMENT_AUTHOR. 내용이 바뀔 때만 edited_at 기록 → 목록 `edited:true`, 내 댓글·답글은 `own:true` |
| DELETE | /posts/:id/comments/:commentId | 같은 소유권 검사; soft delete·댓글 수 1회 감소. 보이는 답글이 남은 최상위 댓글은 목록에 `deleted:true`(작성자·본문 비움) 자리표시로 남음 |
| PUT | /posts/:id/like | 회원; enabled |
| PUT | /posts/:id/save | 회원; enabled |
| PUT | /members/:id/follow | 회원; enabled, 상태 변화 이력 저장 |
| PUT | /members/:id/block | 회원; enabled |
| POST | /members/:id/messages | 회원; body, 양방향 차단 검증 |
| PUT | /members/:id/messages/read | 회원; ids 1~100개. 인증된 수신자 + 지정 발신자 + 요청한 메시지 ID만 읽음 처리; readIds 반환 |
| POST | /reports | 회원; id, kind=USER/POSTING/COMMENT(삭제·숨김 아닌 댓글만, 없으면 404) |
| PUT | /notifications/read | 회원; ids, 본인 알림만 처리 |
| GET | /me/handle-availability | 회원; 필수 handle(영문 소문자·숫자·밑줄 3~24자), 본인 제외 회원·크리에이터 핸들 중복 확인(비활성 포함). {handle, available}만 반환, 예약/변경 없음, private no-store |
| PUT | /me/profile | 회원; name(사용자명), bio, 선택 handle(크리에이터 핸들도 동기화). 저장 시 중복 재검사, 충돌 409 HANDLE_TAKEN |
| PUT | /me/settings | 회원; section=password/notifications/privacy 등. password는 현재 비밀번호 확인·같은 비밀번호 거절·10분 5회, 변경한 기기만 로그인 유지·다른 세션 철회·알림/메일(2026-11-16) |
| POST | /me/email/request | 회원; 새 email과 현재 비밀번호(currentPassword, 회원별 10분 5회 제한), 현재 회원과 대상에 묶인 코드 |
| POST | /me/email/confirm | 회원; email/code, 변경 후 세션 철회 |
| POST | /me/inquiries | 회원; category/title/message |
| POST | /me/withdraw | 회원; 자동 갱신·처리 중 출금 확인 후 탈퇴/세션 철회. 크리에이터는 추가로(2026-10-30 D8) 판매 중 멤버십 409 MEMBERSHIP_ON_SALE, 결제된 구독 기간 남음 409 PAID_PERIOD_REMAINS, 미정산 미수금 409 RECEIVABLE_OPEN, 남은 멤버십 수익 409 EARNINGS_REMAIN. **2026-11-24 사용자 결정: 탈퇴는 플래그(withdrawn_at·enabled=false)만 남기고 30일 자동 파기는 끔(`member-purge.ts` AUTO_PURGE_WITHDRAWN=false). 아래 파기 범위는 콘솔 즉시 삭제(/admin/members/:id/erase)와 스위치를 다시 켤 때의 범위.** 탈퇴 30일 후 파기에 메시지(주고받은 양쪽)·문의·본인확인 해시 포함. 콩: 남은 충전콩은 지갑 환불 후(409 BEAN_BALANCE_REMAINS 안내 문구), 후원받은 콩은 출금 후, 프로모션콩은 막지 않고 소멸. 30일 후 파기는 본인확인 해시를 지우고 DM은 상대방 쪽 보존(보낸 사람 "탈퇴한 사용자"), 문의는 파기 3년 후 삭제(2026-10-30 /pilot-work) |
| PUT | /me/profile/photos | 회원; avatar·cover(POST /media 응답 url, null=삭제, 생략=유지). 본인이 올린 이미지만 사용, 크리에이터면 크리에이터 프로필 사진·배경도 같은 값으로 변경. 사용 중인 사진은 공개 조회 가능 |
| GET | /me/referral | 회원; 스위치(platform_settings referral.enabled)가 켜졌을 때만, 꺼지면 404 REFERRAL_DISABLED. 초대 코드와 집계(가입·확정 대기·보상 수, 받은 보상 콩)만 반환. 보상은 직접 초대한 회원의 첫 실결제 1회에 후원 전용 프로모션콩 100개(출금 불가, 2026-11-01) |
| GET | /me/referral/history | 회원; status=joined/waiting/rewarded, page. 본인이 초대한 회원만, 가입 때 동의한 회원은 가린 이메일(ab***@n***.com), 동의 기록이 없으면 '가입한 회원'(2026-11-02, 닉네임 표시는 폐지). 전체 이메일·회원 ID·결제 정보 없음. 항목 상태 joined/waiting/rewarded/clawed/capped/forfeited(소멸) |

게시물 DTO의 `views`는 기존 `Posting.total_view_count`를 그대로 제공한다(bootstrap·피드·직접 상세 공통).0회와 잠긴 글에도 집계 숫자를 제공하며 본문·미디어 접근 판정은 기존대로다. 신규 v1의 증가 처리는 아직 없고 이번 변경은 조회수 표시 계약만 추가했다. 예전 비버전 PostingService의 조회 증가 API를 호출하거나 DB 값을 보정하지 않는다. 검증: `tests/platform-feed-category.test.cjs`의 실제 격리DB/HTTP 대조, 프론트 `docs/audit/post-views-20261025.json`. 2026-10-25 `post-views-20261025` 운영 반영, 배포 증거는 프론트 `docs/audit/post-views-deployment-20261025.json`. 자동 증가 기능의 미구현 경계는 동일하다.

메시지 bootstrap 및 `/studio/community`는 DB 메시지 ID와 수신자 기준 `unread`를 제공한다. 대화가 화면에 보일 때 프론트가 표시된 메시지 ID 목록만 읽음 API로 전송한다. 모바일 목록만 열거나 숨겨진 브라우저 탭에서는 처리하지 않고, 실패 시 미확인 표시를 유지한다. 기존 `DirectMessage.read_at`을 사용하며 재요청은 최초 읽음 시각을 보존한다. 요청에 없던 새 메시지·다른 상대방·다른 수신자의 ID는 변경하지 않는다. 메시지와 별개로 생성된 알림의 읽음 상태는 알림 화면에서 처리한다. [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)의 요청마다 권한 검사·객체 소유관계 검증 기준을 적용했다(확인: 2026-10-24). 검증은 `tests/platform-message-read.test.cjs`의 실제 격리 DB/HTTP 검사이며 인증 토큰 검증은 대역이다. 2026-10-24 `feed-inbox-20261024`로 운영에 배포했다. 실제 운영에서는 비로그인401과 배포 소스 해시를 확인했고 실회원 대화 쓰기는 수행하지 않았다. [배포 증거](../../crefans_front/docs/audit/feed-inbox-deployment-20261024.json)를 참고한다.

피드·탐색·댓글은 서버 페이지 조회를 사용한다. bootstrap의 최초 공개 크리에이터/게시물 목록은 제한된 초기 데이터이며, 직접 프로필·저장/좋아요·구독/팔로우·메시지 관계는 추가 조회한다. 다른 회원의 이메일·실명·CI·계좌 번호는 공개 DTO에 포함하지 않는다. 탈퇴한 댓글 작성자는 익명 표시한다.

프로필 상단의 짧은 소개(`bio`, 최대 120자)는 `user_profiles.bio` 하나를 사용한다. 회원 프로필 수정과 스튜디오 프로필 수정 모두 같은 값을 저장하고 bootstrap·공개 프로필·검색·스튜디오 조회에 반영한다. 스튜디오에서 `bio`를 생략하면 유지하고 빈 문자열이면 지운다. `creators.about`(최대 1,000자)는 소개 탭의 별도 상세 소개이며, 생략 시 유지한다.

2026-11-03 이전 migration은 현재 공개되던 크리에이터의 비어 있지 않은 짧은 소개를 우선 보존하고, 없으면 기존 회원 소개를 유지한 뒤 `creators.bio`를 제거한다. 상세 소개·배경 사진·원래 프로필 생성 시각은 보존한다. **운영 미적용**: DB 백업 후 이전 API/worker를 중지하고 migration과 새 API/worker를 함께 반영해야 한다. 이전 이미지만 재실행하는 롤백은 불가하며 구형 컬럼 복원과 데이터 복구 절차가 필요하다. Prisma 6.9 기준 [공식 custom migration 안내](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/customizing-migrations)를 확인(2026-11-03)하여 데이터 복사 후 컬럼 삭제 순서를 적용했다. 검증은 `tests/platform-shared-bio.test.cjs`의 로컬 격리 DB/HTTP 검사이며 실제 운영 이전 검증과 구분한다.

## 크리에이터 스튜디오

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /studio/overview | 본인 프로필·시작 여부·콘텐츠·멤버십·가입자·지표 |
| GET | /studio/community | 본인 게시물 댓글/답글·메시지 상대방/대화 |
| POST | /studio/start | name/handle/bio/category |
| PUT | /studio/profile | 위 정보 + about/links(youtube/instagram/facebook). 링크는 칸마다 해당 서비스 주소만: `https://youtube.com/@아이디`·`https://instagram.com/아이디`·`https://facebook.com/아이디`(http·www·m 변형 허용, 아이디는 영문·숫자·`.`·`_`·`-`), 정규 전체 주소로 저장. 이미 저장된 다른 형식 주소(예: 유튜브 /channel/…)는 같은 값을 다시 보낼 때만 유지, 그 밖은 400 INVALID_URL. 빈 칸은 저장하지 않음(src/platform/social-links.ts, 프론트 lib/crefans/social-links.ts 와 같은 규칙). |
| PUT | /studio/activity | active |
| PUT | /studio/comments-setting | enabled; 게시물 설정보다 우선 |
| POST | /studio/content | id?, title/body/media/commentsEnabled/accessPlanId/status/scheduledAt |
| POST | /studio/content/:id/delete | `confirmation`에 현재 제목 정확 입력 필수. 게시물 잠금·소유권 검사 후 soft delete·운영 이벤트를 같은 트랜잭션으로 처리 |
| PUT | /studio/content/:id/visibility | `{public:boolean}`. 본인 게시물 공개·미공개 전환(사유 없음, 2026-11-07). 아래 '게시물 미공개' 절 참고 |
| POST | /studio/content/caption | 로그인 회원의 'AI로 내용 작성'(2026-11-24). `{items?,prompt?}` → `{title,body,source:'ai'|'template'}`. 비회원 `/guest/content/caption`과 같은 처리(고른 항목 이름·요청 문장만 OpenAI 전송, 입력·결과 유해성 검사, 실패·한도 초과 시 정해진 문장). 한도: 회원당 하루 30회, 회원 전체 하루 1,000회(비회원 버킷과 별도, IP 한도 없음). 퍼널 `caption_written`에 세지 않음. 2026-11-24 다듬기: `{title?,body?}`(제목 40자·본문 300자 이하, 넘으면 400 `CAPTION_TEXT_TOO_LONG`)에 글이 있으면 그 글만 OpenAI로 보내 다듬음(뜻·사실 유지, 사용자 글은 데이터로만 취급하도록 지시 분리). 쓴 글이 유해성 검사에 걸리면 400 `CAPTION_TEXT_BLOCKED`, 한도 429 `CAPTION_LIMIT`, 실패·결과 차단 503 `CAPTION_UNAVAILABLE` — 정해진 문장으로 바꾸지 않음 |
| POST | /studio/memberships | id?, name/price/benefits/image; price는 1~1,100,000원(2026-11-06 토스 신고 단건 최고가, finance.service createOrder도 같은 상한), immutable version 생성 새로 만들기(id 없음)는 인증 배지 크리에이터만(MEMBERSHIP_PARTNER_REQUIRED, 2026-11-16). |
| PUT | /studio/memberships/:id | active 또는 deleted; 삭제는 confirmation에 현재 멤버십 이름 정확히 입력 필수, 잠금 후 이름·소유자·삭제 여부·유효 구독 재확인 중지된 멤버십 다시 켜기는 인증 배지 크리에이터만(MEMBERSHIP_PARTNER_REQUIRED). |
| PUT | /studio/comments/:id | hidden, 본인 게시물만 |
| POST | /studio/comments/:id/reply | body 1~1000자, 본인 게시물·삭제되지 않은 부모, 2뎁스·댓글 수 반영 |
| PUT | /studio/comments/:id/replies/:replyId | body 1~1000자, 내 게시물의 해당 부모에 내가 쓴 답글만 수정 |
| DELETE | /studio/comments/:id/replies/:replyId | 같은 소유권 검사, soft delete·댓글 수 1회 감소 |
| GET | /studio/reports/:id | revenue/subscribers/followers, startDate/endDate |
| POST | /media | 소유권 있는 업로드; image 5MB/video 300MB, 영상 10분·4K 이하(2026-11-02 MP4·WebM도). MP4·WebM은 메타데이터(위치) 제거 후 저장 |
| GET | /media/:id/file | owner/게시물 권한/공개 멤버십 이미지에 따른 파일 응답; CDN 캐시 적중도 현재 권한 검사 |
| GET | /media/:id/edge-authorize | 엣지 HMAC + 현재 세션/콘텐츠 권한; S3 객체 키 또는 legacy API 경로 선택, 파일 바이트 없음 |
| POST | /posts/:id/views | 유효 열람 집계. kind=feed/detail/video, source=kakao/copy/native/external/direct/internal, visitor=무작위 UUID. 30분 중복 제거·서버 권한 검사·본인/알려진 봇 제외. 공유는 상세의 경로이며 유료 콘텐츠 이용 기록과 독립. |
| GET | /media/posts/:id/share-image | 익명 공개 권한 재검사 후 첫 사진/영상 프레임 JPEG; 제한/없음은 기본 이미지302 |
| GET | /media/:id/library-file | 유지 중인 보관함의 사진·동영상. 로그인한 소유자만 열람 가능, private no-store. 운영자 열람은 별도 콘솔 경로 |
| GET | /media/:id/origin-file | 동일 권한 검사를 적용한 직접 스트리밍; legacy/롤백 경로 |
| GET | /media/:id/status | 업로더 본인만; 아이폰 QuickTime 변환 상태 processing/completed/failed. 다른 회원에게는 404 MEDIA_NOT_FOUND |

스튜디오 답글(2026-10-28): `community.comments[].replies[]`는 항상 `author`(id/name/image)를 제공하고 `fromCreator`로 본인 작성 여부를 명시한다. 내 답글에는 크리에이터 활동명·프로필 사진이 우선 적용된다. 프론트는 공통 `StudioCommentReply`로 사진·이름·작성자 표시와 본인 수정·삭제를 제공한다. 삭제 전 확인하고 실패하면 초안/기존 본문을 유지한다. 서버는 로그인 사용자·게시물 소유자·답글 작성자·부모 관계·삭제 상태를 검사하며, 소유하지 않은 대상은404로 거절한다. 수정/소프트 삭제/댓글 수 변경과 `creator.reply.created/updated/deleted` 감사 기록은 같은 DB 트랜잭션에서 처리한다. 감사에는 본문을 저장하지 않는다. 권한 근거: [OWASP API1:2023 객체 수준 권한 검사](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/), 확인2026-10-28. 검증: `tests/platform-studio-replies.test.cjs`의 격리 로컬DB·실제 회원 세션 HTTP 검사 및 `tests/platform-openapi.test.cjs`. 이 변경은 아직 운영 미배포.

이미지와 동영상 합계 게시물당 최대 10개. 소유자·중복·처리완료 여부와 첨부 순서를 서버에서 검사한다. 이미지 재인코딩, 비디오는 MP4/WebM 컨테이너 확인. 업로드는 임시 디스크 + 스트리밍 프록시를 사용한다. `MEDIA_STORAGE=s3`이면 이미지 정규화/영상 검사 후 비공개 S3 `platform/<UUID>`에 저장하고 임시 파일을 지운다. 기본 local 모드는 개발/이전 파일 호환용이다. S3 완료 전 DB 상태는 UPLOADING, 완료 후 COMPLETED이며 실패 상태는 읽기를 거부한다. 기존 S3 자료는 승인 후 SDK 스트리밍으로 읽으며, 지원된 변환본을 우선한다. S3 버킷의 공개 접근/기존 공개 URL은 운영 이관 시 차단해야 한다.

`Posting.is_sensitive` 콘텐츠는 서명된 성인 확인 증명 없이는 본문·미디어를 제공하지 않는다.

최초 발행과 예약 발행은 팔로워/유효 구독자에게 중복 없는 발행 알림을 생성하고 알림 설정을 확인한다. 예약 발행·일일 정리는 worker가 담당한다.

멤버십 해지·종료·환불 알림(2026-11-06 사용자 결정, `src/platform/membership-notices.ts`): 회원에게는 해지 예약(본인·판매 중지로 갱신 중단), 운영자 즉시 해지, 환불 완료(회원 7일·운영자·결제사 측 취소) 때 알림센터(type subscription, 멤버십 탭)와 메일(member_notices 대기열 → worker `member-notices`, kind subscription-cancelled/subscription-ended/refund-completed)을 dedupe 키로 한 번만 보낸다. 판매 중지 갱신 중단은 비활성 회원에게 보내지 않는다. 운영자 내부 사유는 회원에게 보이지 않는다. 크리에이터는 환불·결제사 측 취소 때만 정산 알림(type settlement, /studio/settlements)을 받는다. 가입·갱신·결제 실패 알림은 기존 그대로다.

## 결제·구독·정산·출금

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /billing/config | 회원의 server customerKey + 공개 Toss clientKey |
| POST | /billing/registrations | returnPath; registrationId/state/private customerKey, 30분 만료 |
| POST | /billing/methods | registrationId/state/authKey/customerKey; 시도·회원 결합 검증, 암호화된 billing key 저장, returnPath 반환 |
| PUT | /billing/methods/:id | operation=default/delete, 소유권·갱신/처리 중 결제 검증; 삭제 후 PG 빌링키 해제 및 실패 재처리 |
| POST | /checkout | planId/requestId; 서버 가격·가입 조건 snapshot으로 주문 생성 |
| GET | /checkout/:id | 본인 주문만 |
| POST | /checkout/:id/retry | failed 최초 주문만 명시적 재시도, 갱신 주문 거부 |
| POST | /checkout/:id/payment-window | 본인 pending 최초 주문; 서버 금액/주문번호와 SDK 키 반환, 한 달 단건 모드 고정 |
| POST | /checkout/:id/confirm | 본인 주문; paymentKey/orderId/amount 검증 후 토스 일반결제 승인, 자동 갱신 없는 한 달 권한 |
| POST | /checkout/:id/pay | methodId?; 서버 승인·공급자/DB 멱등 처리 |
| GET | /checkout/:id/refund-eligibility | 본인 주문; 서버 이용 기록 기준 전액 환불 가능 여부/사유/금액 |
| POST | /checkout/:id/refund | 소유권·추적 이력·미이용 확인; 실제 전액 취소 후 수수료/원장/권한 반영 |
| POST | /subscriptions/:creator/cancel | 자동 갱신 해지, 남은 권한 유지 |
| POST | /subscriptions/:id/resume | 본인 구독의 자동 갱신 재개; renewAt/price/paymentTerms 필수, 즉시 과금 없음 |
| GET | /studio/finance | 원장/정산 보류/출금 가능/신청/지급 내역 |
| POST | /studio/accounts | id?, bank/holderAlias/accountNumber; AES-GCM 보관 |
| POST | /studio/accounts/:id/verify | PASS 실명과 은행 예금주 검증 |
| PUT | /studio/accounts/:id/default | 확인된 본인 계좌만 |
| POST | /studio/pin | pin=6자리 + withdrawal-pin용 본인 proof |
| POST | /studio/withdraw/review | amount/accountId; 서버 잔액 검토 |
| POST | /studio/withdraw/verify | pin/amount/accountId; 2분 금액·계좌 version 지정 grant |
| POST | /studio/withdraw | amount/accountId/requestId/authorizationId |

동일 카드 인증 재요청은 등록을 중복 생성하지 않는다. 결제 내역은 서버 주문의 결제일·paid/refunding/refunded 상태를 표시한다.

주문은 pending → processing → paid 또는 failed. 타임아웃은 processing을 유지하며 worker가 공급자를 조회한다. 동일 승인으로 구독/수익 원장이 두 번 생성되지 않는다. 가입 금액·혜택은 snapshot, 수수료·보류 기간은 승인 요청 직전에 고정한다. 갱신은 이전 구독 조건을 사용하며 확정 실패의 재시도 횟수/간격은 사업 설정을 따른다. 환불 불확실성은 refunding으로 유지하고 재확인한다.

계좌와 PIN/CI 증명·빌링키는 일반 조회에서 반환하지 않는다. PIN은 목적이 분리된 scrypt hash이며 5회 실패 시 30초 잠근다. 24시간 안에 10회 틀리면 PIN을 지우고 열린 출금 확인을 취소해 PASS 재설정을 요구한다(423 PIN_RESET_REQUIRED, 앱 알림·메일·security 감사). 같은 숫자 반복·연속 숫자·흔한 번호는 설정 시 400 WEAK_PIN, PIN을 바꾸면 크리에이터에게 앱 알림·메일(2026-11-11, `src/platform/withdrawal-pin.ts`). 출금은 creator 행 잠금·잔액 재검증·grant 소비·requestId 멱등 처리를 한 transaction에서 수행한다. 접수 중 계좌 편집을 막는다. 은행은 요청 키를 유지하여 재조회·송금 중복 방지를 담당한다. 로컬 접수는 은행 지급 완료와 다르다.

## 관리자·운영

관리자 DB 역할 검증을 추가로 적용한다. 공개 signup은 관리자 역할을 받지 않는다.

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /admin/me | 활성 관리자 본인 이름/역할, totp:{enabled,graceUntil,recoveryCodesLeft} |
| GET | /admin/overview | 최소 운영 카운트·배치 최근 확인 |
| GET | /admin/members | search/page 회원·크리에이터20개 조회, 비밀번호/본인인증 키 제외 회원별 보유콩과 AI 이용권 잔액 포함 |
| GET | /admin/posts | search/page 게시물 메타데이터20개 조회, 보호 콘텐츠 본문/미디어 제외 |
| GET | /admin/dashboard | ADMIN/SUPER_ADMIN; date=KST 기준일·days=7/30/90; 신규구독/갱신포함결제/총액/환불차감액, 전일비교, 빈날짜0추이, 현재잔여구독 |
| GET | /admin/revenue | 매출·정산 조회 권한; from/to 한국 날짜 최대366일, 승인일 원장 합계·일별·크리에이터20명 page |
| GET | /admin/payments | 매출·정산 조회 권한; from/to 주문 생성일 기준 결제20개 page, PG키/snapshot 제외 |
| GET | /admin/memberships | 매출·정산 조회 권한, 조회 전용(2026-11-06). 전체 크리에이터의 멤버십 상품 20개 page(생성일 최신순). state=active·inactive·deleted(생략 시 삭제 제외), search=상품명·ID·크리에이터 이름·핸들. 상품별 구독 수: current(이용기간이 남은 ONGOING·CANCELLED)와 저장 상태별 누적 |
| GET | /admin/subscriptions | 매출·정산 조회 권한, 조회 전용(2026-11-06). 구독 20개 page(생성일 최신순). status=ONGOING(자동 갱신)·CANCELLED(해지 예약, endedAt까지 이용)·EXPIRED, membershipId, search=구독자 ID·활동명·크리에이터 이름·핸들. 구독자는 ID·활동명·탈퇴 여부만, 이메일·빌링키·카드 ID·상품 snapshot 제외. summary는 같은 조건의 전체 집계 |
| POST | /admin/subscriptions/:id/cancel-now | 활성 SUPER_ADMIN 전용(2026-11-06). 이용 종료 시각을 지금으로 당기고 상태를 EXPIRED로 바꿔 접근을 즉시 차단한다. 환불·결제 취소는 하지 않으며 결제사 API를 호출하지 않는다. 사유(500자) 필수이며 구독 행과 감사 로그에 남는다. 이미 종료된 구독은 409 |
| POST | /admin/subscriptions/:id/refund | 활성 SUPER_ADMIN 전용(2026-11-06 사용자 결정). 구독의 가장 최근 paid 결제를 결제사 취소 API로 **전액** 환불(부분 환불 없음)하고 구독을 즉시 종료(EXPIRED)한다. 회원 셀프 환불의 7일·미이용 조건은 적용하지 않는다. 콘솔에서 입력한 금액 표기 `confirmation`(예: "12,000원")이 대상 결제 금액과 다르면 400 CONFIRMATION_REQUIRED. 결제사에 보내는 취소 사유는 고정 문구 '운영자 환불'이며 운영자 사유(500자, 필수)는 구독 행에만 저장되고 감사 로그(`admin.subscription.refunded`)에는 자유 문구 없이 남는다. 환불할 결제가 없으면 409 NO_REFUNDABLE_PAYMENT, 처리 중 결제가 있으면 409 PAYMENT_IN_PROGRESS. 수익 차감·미수금·추천 보상 회수는 회원 환불과 같은 `completeRefund` 경로를 쓴다 |
| GET | /admin/withdrawals | 매출·정산 조회 권한; 전체 출금신청20개 page, 계좌/지급 자격정보 제외. 항목마다 `rejectable`(2026-11-07): requested이고 크리에이터 출금 가능액이 음수라 반려 API가 받아들일 건만 true |
| GET | /admin/inquiries | 문의 조회 |
| POST | /admin/inquiries/:id/reply | 문의 답변 |
| GET | /admin/reports | 신고 조회. 댓글 신고는 `comment:{content,posting_id,author_id,hidden,is_deleted}` 포함 |
| POST | /admin/reports/:id/resolve | 신고 처리 처리하면 신고자에게 앱 알림(type moderation: 처리 완료 "검토하고 조치했습니다" / 기각 "위반을 확인하지 못했습니다", 내부 메모 미포함, 2026-10-31). |
| GET | /admin/documents | 공지·FAQ 조회(약관·개인정보는 코드 원본) |
| POST | /admin/documents | 공지·FAQ 등록·수정. 코드 관리 법률문서 변경 거부 |
| POST | /admin/marketing/campaigns | 활성 SUPER_ADMIN; campaignId/subject/body/memberIds(최대100), 현재 증빙 동의자만 중복 없는 광고 대기열 등록. 법률문서 발행·서명키 필요 |
| POST | /admin/revenue/:id/receipt | 매출·정산 생성 권한; reference/reason/amount/receivedAt, 실제 결제의 PG 입금 대사·감사 기록. 테스트 결제/중복 정정 거부 |
| POST | /admin/withdrawals/:id/manual-result | 매출·정산 생성 권한, `MANUAL_PAYOUTS_ENABLED`일 때만. 접수 건은 기존 출금 검사(수요일·잔액·확인 계좌)로 처리 중 전환 후, 운영자가 직접 이체한 결과(paid: 참조번호·이체 시각, rejected: 사유 180자 — 접두어 포함 note 191자, 2026-11-07)를 한 번만 기록. 감사 `withdrawal.manual_result`. 은행 API 호출 없음 |
| POST | /admin/withdrawals/:id/reject | 매출·정산 생성 권한(2026-11-07). 신청 뒤 환불로 출금 가능 잔액이 음수가 되어 `PAYOUT_BALANCE_CHANGED`로 멈춘 접수(requested) 출금만 사유(150자)와 함께 반려. 처리 중이면 409 `WITHDRAWAL_NOT_REQUESTED`, 잔액이 충분하면 409 `WITHDRAWAL_NOT_BLOCKED`. 반려 금액은 다시 출금 가능액에 포함되고 크리에이터 알림·감사 `withdrawal.rejected`를 남김. 은행 API 호출 없음 |
| GET | /admin/settlement-accounts | 매출·정산 조회 권한. 수동 지급 모드에서 예금주 확인 대기 계좌(은행·예금주 표시명·끝 4자리, 최대 100건). 전체 계좌번호는 반환하지 않음 |
| POST | /admin/settlement-accounts/:id/verify | 매출·정산 생성 권한, `MANUAL_PAYOUTS_ENABLED`일 때만. 통장 사본 등으로 예금주 확인 후 expectedVersion·확인 내용으로 기록, 이미 확인·버전 불일치는 409. 감사 `account.manual_verified` |
| GET | /admin/payouts/due | 매출·정산 조회 권한. 이번 주 지급 목록(2026-11-10): 접수·처리 중 멤버십 출금(수수료 공제 후 이체 금액)과 콩 조회 권한이 있으면 콩 출금(net)을 크리에이터·계좌 요약(은행·예금주·끝 4자리·확인 여부)과 함께, 크리에이터별·전체 합계 포함. 테스트 환경 콩 출금은 합계 제외. 2026-11-11부터 합계는 이번 수요일 묶음(처리 중, 또는 batchCutoff 전 접수)이면서 확인된·바뀌지 않은 계좌 건만(`due`), 나머지는 `holdReason`(next-batch·account-unverified·account-changed·account-missing·test)과 heldCount·heldAmount로 따로 표시. 종류별 최대 500건. 전체 계좌번호 미반환, no-store |
| POST | /admin/settlement-accounts/:id/reveal | 매출·정산 생성 권한, `MANUAL_PAYOUTS_ENABLED`일 때만. 접수·처리 중 출금이 걸린 계좌만 전체 계좌번호 반환(없으면 409 NO_OPEN_PAYOUT). 조회마다 감사 기록 account.number_revealed(번호는 기록하지 않음), no-store |
| POST | /admin/beans/withdrawals/:id/manual-result | SUPER_ADMIN(2026-11-02), `MANUAL_PAYOUTS_ENABLED`일 때만. 반려 사유 489자(접두어 포함 note 500자, 2026-11-07). 접수 건은 기존 콩 지급 처리(수요일·실입금 출처)로 처리 중 전환 후 이체 결과를 은행 결과와 같은 원장 경로로 한 번만 반영. 감사 `bean.payout_manual_result` |
| GET | /admin/financial-policy | 운영 설정 조회 권한; 현재 DB 수수료율/정산 보류·version 조회 |
| PUT | /admin/financial-policy | 운영 설정 수정 권한; expectedVersion/platformFeeBps/settlementHoldDays/reason와 confirmation='정책 변경'(정확히 일치, 아니면 400 CONFIRMATION_REQUIRED), 충돌409·감사 기록 원자 반영 |
| GET | /admin/financial-policy/history | 운영 설정 조회 권한; 최근 정책 변경100건 |
| GET | /categories/:id/icon/:version | 공개 분야 아이콘 WebP. 현재 분야에 연결된 버전만 조회 가능 |
| GET | /admin/categories/:id/icon/:version | 콘솔용 분야 이미지 조회, content.view. image/webp 바이너리 |
| PUT | /admin/categories/order | content.update. 전체 ids와 expectedIds(현재 순서)를 검증 후 정렬 원자 저장. 중복/누락 400, 동시 편집 409, 각 분야 변경 전후 순서 감사 기록 |
| PUT | /admin/categories/:id | content.update. name(1~40자)·active 수정, 기존 크리에이터 연결 유지, 중복 이름 409 |
| POST | /admin/categories/:id/icon | content.update. multipart file PNG/JPG/WebP 2MiB 이하 정지 이미지. 확장자·실제 디코딩·1600만 픽셀 한도 검사, 128×128 WebP 변환. 새 UUID로 저장 후 연결 변경 및 감사 기록, 이전 파일 정리 |
| DELETE | /admin/categories/:id/icon | content.update. 사용자 이미지 해제·기본 아이콘 복원, 감사 기록 |
| GET | /admin/categories | 활동 분야 목록(미사용 포함, 삭제 제외): content.view. id/name/active/sortOrder/iconUrl/customIcon, 정렬 순서·이름 순 |
| POST | /admin/categories | 신규 등록: content.create / 기존 상태 변경: content.update, content.view 공통 필수. active 생략 시 생성만 가능하며 중복 이름은 409. active 지정은 boolean만 허용하고 없는 분야는 404. 변경·감사 이력 원자 저장 |
| POST | /admin/creators/:id/promotion | 주목할 크리에이터 광고 배치 설정 |
| PUT | /admin/creators/:id/verification | 회원·크리에이터 수정 권한; 크리에이터 인증 배지 부여·해제. body isVerified:boolean, 감사 이력 동시 저장 |
| GET | /admin/creators/:id/closing-payout | 매출·정산 생성 권한. 종료 정산 지급(계약 제12조②, 2026-11-17) 가능 여부: 계약 종료일(배지 해제 감사 기록)·지급 가능일(+30일)·지급액(확정 출금 가능 수익 전액)·보류 중 수익·확인 계좌 요약·막힌 사유(blocker) |
| POST | /admin/members/:id/phone | 2026-11-18 사용자 결정(별도 권한+사유+감사): 활성 SUPER_ADMIN 전용(그 외 403). JSON 본문 reason(앞뒤 공백 제외 5~200자, 아니면 400 REVEAL_REASON_REQUIRED)을 받고 URL에는 사유를 넣지 않음. 운영자당 시간당 20회(초과 429). 2026-11-17부터 확인한 휴대폰 번호(암호화 보관)의 전체 번호, Cache-Control private, no-store. 열람마다 감사 기록 admin.member_phone_revealed(처리자 changedBy·대상 entityId·사유 해시 after.contentHash, 번호·사유 원문은 기록하지 않음). 이전 확인분은 404 PHONE_NOT_KEPT. 기존 GET은 제거(404). 회원 목록은 phone{masked:'010-****-1234',kept}만 주고 search에 010 번호를 넣으면 해시로 찾음 |
| POST | /admin/creators/:id/closing-payout | 매출·정산 생성 권한, `MANUAL_PAYOUTS_ENABLED`일 때만. body expectedAmount(화면의 지급액과 같아야 함, 다르면 409 AMOUNT_CHANGED). 배지 없음·종료 30일 경과·처리 중 출금 없음·지급액>0·확인 계좌일 때 처리 중 출금(request_key `closing:`)을 만들고 크리에이터에게 알림. 이체 결과는 `/admin/withdrawals/:id/manual-result`로 기록하며 이 출금만 배지 없이 paid 기록 가능 |
| POST | /admin/auth/login | 운영자 전용 계정(admins) 로그인. 팬·크리에이터 회원 계정으로는 불가. 이메일당 10분10회, 실패 시 동일 응답·동일 해시 비용. HttpOnly·SameSite=Strict·콘솔 도메인 전용 admin_access_token(1시간)/admin_refresh_token(7일). 2차 인증(2026-10-30, 안전성 확보조치 기준 제6조제2항 2026-10-31 시행): 등록 운영자는 code(TOTP 6자리) 또는 recoveryCode 필요(401 TOTP_REQUIRED/TOTP_INVALID, 5분 5회 제한, 같은 시간창 재사용 거부). 미등록 운영자는 첫 로그인부터 7일 유예 후 본인(self) 경로만 허용(403 TOTP_ENROLLMENT_REQUIRED) |
| POST | /admin/me/totp/setup | 본인. 비밀값(base32)·otpauth URI 발급, 암호화해 등록 대기로 저장. 등록 후 409 |
| POST | /admin/me/totp/enable | 본인. 6자리 확인 후 켜기, 일회용 복구 코드 8개를 한 번만 반환(해시 저장), 유예 해제 |
| POST | /admin/auth/refresh | 운영자 갱신 토큰으로 두 토큰 교체 발급, 이전 갱신 토큰 폐기 |
| POST | /admin/auth/logout | 운영자 세션 삭제·쿠키 제거 |
| GET | /admin/me/profile | 본인 이름·이메일·전화번호·종류·마지막 로그인·메뉴별 권한 |
| PUT | /admin/me/profile | 본인 이름(60자)·전화번호 변경, 감사 기록. 임시 비밀번호 상태에서는 거부 |
| POST | /admin/me/password | currentPassword/newPassword(10자 이상, 현재와 달라야 함). 성공 시 임시 비밀번호 상태 해제, 현재 세션 외 로그아웃. 10분 5회 제한 |
| GET | /admin/operators | SUPER_ADMIN 전용; 운영자 목록(비밀번호·해시 미포함) |
| POST | /admin/operators | SUPER_ADMIN 전용; name/email/phone/permissions로 로그인 계정+부운영자 생성. 임시 비밀번호는 응답에 한 번만 포함, 메일 미발송, 첫 로그인 때 변경 필수 |
| PUT | /admin/operators/:id | SUPER_ADMIN 전용; 이름·전화·permissions·isActive 변경. 최고관리자·본인은 대상 불가 |
| POST | /admin/operators/:id/password-reset | SUPER_ADMIN 전용; 임시 비밀번호 재발급, 기존 세션 종료 |
| DELETE | /admin/operators/:id | SUPER_ADMIN 전용; 비활성화(로그인 계정 비활성·세션 종료, 이력 보존) |

첫 관리자는 `scripts/platform-admin.cjs`에 기존 확인된 회원 ID와 --apply를 명시해 운영자가 지정한다. 스크립트는 기본 비밀번호나 임의 계정을 만들지 않는다. 기존 DB 이관 전 `scripts/platform-audit.cjs`로 과거 snapshot·평문 billing key·미확인 PASS·미완료 작업을 숫자로만 점검한다.

## 검증과 운영 경계

코드/DB/프론트 바인딩 검증은 `docs/platform-implementation.md`. SMTP·Toss 계정은 환경값 주입 후 해당 서비스 테스트 환경에서 확인한다. PASS/은행은 공급사 공식 SDK를 내부 어댑터 계약에 연결해야 한다(`docs/provider-contracts.md`). 기존 Cognito 회원/과거 구독 조건/스토리지 이관, Docker 실제 컨테이너·TLS·부하·장애 복구 검증은 운영 전 별도 수행한다. 현재 원장의 정산 내역은 지급 가능 시각이 있는 개별 수익 건이며, 세무용 월별 증빙/세금계산서 기능을 의미하지 않는다.

## 구독 전용 게시물 접근 보안 (2026-10-07)

- 본문·첨부 미디어·댓글/답글은 서버에서 동일 게시물 권한을 검증한다. 권한 없는 게시물 응답은 홍보용 제목/작성자/집계 등 메타데이터만 유지하며 body는 빈 문자열, media는 빈 배열이다. 댓글/파일은 403을 반환한다.
- 지정 상품이 있는 게시물은 해당 상품의 구독만 인정한다. 구독 시작 <= 현재 < 종료 및 ONGOING/CANCELLED 상태를 요구한다. 자동 갱신 해지 후 남은 이용 기간은 유지하고 만료/환불 완료로 EXPIRED가 된 구독은 거부한다. 상품 지정 없이 최소 레벨을 설정한 게시물은 동일 크리에이터 구독의 가입 당시 snapshot.rank >= membership_level일 때 허용한다. 가격이나 현재 상품 레벨로 권한을 추정하지 않는다.
- 미디어는 원본/변환본 직접 주소 대신 권한 API로 제공한다. 공유된 파일에 유료·비공개·성인 제한이 있으면 모든 해당 제한을 만족해야 한다. 공개 글/멤버십 표지에 같은 파일을 재사용해도 제한을 낮추지 않는다. 여러 상품에서 파일을 공유하면 모든 연결 상품의 권한이 필요하므로 각각 업로드하는 편이 적절하다.
- v1 응답은 private, no-store; 작성자 본인 파일을 제외한 직접 파일 GET/HEAD/Range에도 동일 검사를 적용한다. 브라우저와 API는 no-store를 유지한다. CDN은 HMAC 인증된 권한 조회 후 S3 바이트를 전송하고 쿠키를 S3로 전달하지 않는다. viewer-response는 no-store를 유지하며 캐시 허용 결과를 공유하지 않는다. 직접 API도 동일한 권한 검사를 적용한다. 이미 전송된 바이트나 허용 중인 연결의 회수는 보장하지 않는다. 상세 계약은 [비공개 미디어 운영](./private-media.md)을 따른다.
- 권한 회귀 검사: npm run test:platform (기존 HTTP13개 + 권한6개), 격리 3307 개발 DB 전용이며 테스트 회원/파일은 종료 시 삭제한다.

## 결제 상태와 재시도 (2026-10-08)

- `POST /api/v1/checkout/:id/retry`: 소유한 최초 결제 failed 주문의 명시적 재시도. 미만료 주문을 pending으로 바꾸고 attempt를 한 번 증가시킨다. 중복 요청은 현 상태 반환. 갱신 주문은 worker가 관리하며 `RENEWAL_MANAGED`로 거부한다. 이후 기존 `/pay`로 현재 기본 카드를 사용한다.
- pending → processing → paid. 승인 미확인은 processing을 유지하고 같은 주문 `/pay` 또는 worker 조회로 복구한다. 확정 거절은 failed. 다른 회원 주문/카드 사용은 거부한다.
- paid → refunding → refunded. 미확인 취소는 refunding 유지, 확정 취소 거절은 paid 복구. refunded 반복 요청은 성공 응답이며 원장을 중복 반영하지 않는다.
- CheckoutOrder는 locked_until·processing_started_at·paid_at·period_end를 기록한다. migration `20261008000000_payment_lifecycle`을 포함한 21개 migration은 2026-10-25 운영 DB 적용·checksum 대조를 완료했다.
- 스튜디오 finance.summary.refundReserved는 미확인 환불에 필요한 예약액이다. available에서 차감하며, 환불로 잔액이 부족해진 접수 출금은 `PAYOUT_BALANCE_CHANGED`로 이체를 막는다.

미이용 결제 환불 준비(2026-10-21): `GET /api/v1/checkout/:id/refund-eligibility`는 본인 주문의 `{eligible,reason,amount,currency}`를 공통 응답 envelope로 제공한다. `POST /api/v1/checkout/:id/refund`는 서버 기록상 미이용인 결제만 전액 취소하며, 조회 이력·과거 추적 미지원 결제를 거부한다. 프론트 진입은 없다. `/bootstrap?collection=saved|liked`는 해당 컬렉션의 유료 콘텐츠만 노출/소비 기록하고 기본 bootstrap은 유료 본문·미디어를 제외한다. 상세 판정·동시성·예외는 `provider-contracts.md`의 미이용 환불 절을 따른다.

2026-10-21 금융 정책은 DB `financial_policies`에서 매 신규 최초 결제 시 읽으며 환경변수 수수료율/보류 기간을 사용하지 않는다. 설정이 없으면 신규 결제를 차단하고, 기존 구독 갱신/승인 복구는 저장된 snapshot을 유지한다. 관리자 변경은 재시작 없이 적용하며 이력·버전 충돌 검사를 포함한다. 상세는 `provider-contracts.md` 및 `infra/platform/README.md`를 따른다.

## 확정 베타 정책 구현 (2026-10-25)

| Method | 경로 | 의미·권한 |
| --- | --- | --- |
| GET | /marketing/unsubscribe | 서명 token query 확인 HTML. 로그인 불필요·상태 변경 없음 |
| POST | /marketing/unsubscribe | 같은 token으로 무료 수신거부. 반복 요청 멱등, 필수 메일은 유지. Accept text/html이면 완료 HTML, 기본은 공통 JSON envelope |

- `BETA_MODE=true`: 초대 명단이 비어 있으면 가입 거부, 일반 콘텐츠만 공개, Toss 개별 `test_ck_`/`test_sk_`만 허용, 실제 은행 지급 차단. 기존 법률문서 signupReady와 PASS/출금 인증을 우회하지 않는다. 초기 17계정 명단은 비공개 설정에 넣는다.
- 신규 주문은 `policyVersion/refundWindowDays=7/paymentEnvironment`를 snapshot에 보존한다. paid_at부터 정확히7일 이내이며 콘텐츠 이용 이력이 없어야 자발적 전액 환불 가능. 조회/실행은 동일 판정이다. 기존 snapshot에 기한 필드가 없는 주문의 조건을 소급 축소하지 않으며 진행 중 환불은 결과 확인을 계속한다. 법정 환불은 이 자동 API의 기한으로 제한하지 않는다. 별도 화면 진입은 없다.
- 베타 갱신은 첫 실패 후24시간 간격3회 추가다. 분실/정지 카드는 교체 전 중단하고 기결제 기간 종료 후 접근을 차단한다. 테스트 snapshot을 운영 키로 재청구할 수 없다. 실결제로 전환하려면 테스트 구독을 정리하고 새 계약·결제 동의를 받아야 한다.
- 수수료·보류일은 기존 DB version 정책을 유지한다. 선택값은2000bps/7일이며 배포 때 `GET /admin/financial-policy`의 현재 version을 받아 `PUT`에 expectedVersion/2000/7/reason을 보내 적용·이력을 확인한다. 이번 작업은 운영 DB 값을 변경하지 않았다. 기존 결제 snapshot은 보존한다.
- 최소 출금100,000원(2026-10-27 사용자 결정으로 10,000원에서 상향, 콩 출금 최소 1,000콩=총액100,000원과 동일). 보류기간이 끝났어도 `receipt_confirmed_at/received_amount/receipt_reference`가 없는 수익은 출금 가능액에서 제외한다. 대사는 수동 PG·은행 기록 확인 API이며 실제 은행 조회를 했다는 보장이 아니다. 신규 지급은 수요일(KST), 이미 처리 중인 송금의 결과 확인은 다른 요일에도 가능하다. 베타는 모두 실송금 금지. 공휴일·신청마감은 실결제 전 별도 확정한다.
- 2026-10-31(계약서 7⑥): `GET /studio/finance`의 `settlements[].holdReasons`는 대기 사유를 `period`(보류기간 중)·`receipt`(PG 입금 대사 미기록 또는 입금액 부족)로 구분한다. 판정은 `settlementPending`과 같은 규칙이며, 스튜디오 정산 내역은 건별 '대기 사유'로 표시한다.
- 2026-10-31 출금 신청 마감(사용자 결정): 수요일(KST) 처리 대상은 그 주 수요일 0시(KST) 이전에 접수된 신청(`created_at`)뿐이다. 수요일에 접수된 신청은 다음 주로 넘어가며, 그날 처리·수동 기록 시도는 409 `PAYOUT_SCHEDULED`. 공통 규칙은 `src/platform/beta-policy.ts`의 `payoutCutoff`·`inPayoutBatch`·`payoutQueue`(멤버십·콩 출금·작업자 공통). 수요일이 공휴일이면 운영자가 다음 영업일에 이체·기록한다(코드는 공휴일을 판정하지 않음).
- 2026-10-31 실결제·수동 지급 스위치: `LIVE_PAYMENTS_ENABLED`면 베타에서도 토스 운영 키만 허용(아니면 테스트 키만), `MANUAL_PAYOUTS_ENABLED`면 계좌 확인·이체를 운영자가 콘솔에서 기록(은행 API 없음). `/admin/me`에 `livePayments`·`manualPayouts`, `/admin/withdrawals?status=open`은 접수·처리 중만. 절차·문구 개정안은 `docs/live-payment-launch-20261031.md`.
- 설정의 광고 동의 활성화에는 최신 marketingVersion이 필요하다. 회원가입·설정·메일 수신거부가 MemberConsent 이력과 AccountPreference 동의 ID를 같은 트랜잭션에 보존한다. 기존 true값만 있고 증빙 ID가 없으면 광고 대상에서 제외한다. 큐 등록/발송 직전 현재 동의·계정 활성·이메일 인증을 다시 확인하고 수신거부와 회원 잠금으로 직렬화한다.
- 2026-11-18 광고성 정보 수신 동의 혜택(`src/platform/marketing-reward.ts`): 회원가입 또는 `PUT /me/settings`(notifications)에서 계정의 **최초** 광고 동의(`member_consents` kind=marketing 행이 그 동의 하나뿐)가 기록될 때, BEAN_LEDGER_ENABLED=true면 같은 트랜잭션에서 프로모션 콩 10개를 지급한다(`bean_promotions` request_key `marketing-consent-reward:v1:{회원ID}`, actor `system:marketing-consent-reward:v1`, 회사 stock→promotion 이동, 30일 로트, 만료 7일 전 안내(이벤트 콩과 같은 `event-bean-expiry` 경로·종류, 2026-11-18부터 알림 문구는 '광고성 정보 수신 동의 혜택으로 받은 콩'·메일 제목은 '프로모션 콩 사용기한'), 감사 `beans.marketing_reward_granted`). 회사 재고 부족·지갑 동결은 잠금 후 미리 확인해 지급만 건너뛰고 동의는 기록하며 감사 `beans.marketing_reward_failed`(warning)를 남긴다. 출시 전 동의자(이전 동의 행 존재)·재동의는 지급하지 않고, 철회해도 회수하지 않는다. 설정 응답은 지급된 경우만 `marketingReward{beans,expiresAt}`와 '프로모션 콩 10개를 넣어드렸어요' 메시지를 준다. `GET /bootstrap`의 `marketingReward`는 콩 기능이 꺼져 있으면 null, 켜져 있으면 `{beans:10,validDays:30,eligible}`(비로그인 true, 회원은 지급 이력·이전 동의가 없을 때만 true)이며 프론트는 이 값이 있을 때만 혜택을 안내한다. 동의 문서는 같은 날 `2026-11-18.reward.1`(제목 '광고성 정보 수신 동의', 혜택·거부 시 불이익 고지)로 바뀐다. 이용약관 `2026-11-18.beans.1`(같은 날 시행) 11조에 이 30일 기한과 만료 7일 전 안내를, 6조에 콩 출금 수수료 20%·최소 1,000콩을 적었다.
- 광고 메일은 `(광고)` 제목, 발신자/연락처, 로그인 없는 수신거부 링크를 사용한다. 처리결과와2년 동의 확인은 비광고 안내다. 기한이 지난 확인 안내가 미접수이면 광고를 보류한다. SMTP 결과 불명 또는15분 이상 중단된 발송은 uncertain으로 남기고 자동 재전송하지 않는다. worker 오류 보고로 운영 확인한다. `MARKETING_MAIL_ENABLED=false` 기본이며 실제 발송은 미실행이다. List-Unsubscribe 헤더는 준비했지만 운영 DKIM 및 수신처의 one-click 인식은 검증하지 않았다.
- 추가 migration2개는 `20261025100000_beta_policy`, `20261025110000_marketing_delivery_claim`이다. 격리 테스트 DB만 적용했으며 운영과 개발 DB에는 적용하지 않았다. API/worker 배포 전에 두 migration과 DB 정책·환경값을 함께 확인한다.

근거와 전체 선택표: 프론트 `docs/beta-role-test-plan.md`. 테스트는 `tests/platform-beta-policy.test.cjs`, `tests/platform-finance.test.cjs`, `tests/platform-beta-cohort.test.cjs`; SMTP/PG/은행은 대역이다.

## 운영 방어 응답

모든 /api/v1 라우트에 구조화 query 주입 탐지 시403 INJECTION_DETECTED, 활성 IP차단 시403 IP_BLOCKED, 보안 DB조회 불가 시503 SECURITY_UNAVAILABLE envelope를 반환한다. 과대한 query는400 INVALID_INPUT. 자유 본문·공급자 콜백 본문은 SQL 문자열 필터 대상이 아니다. 상세 신뢰 경계/한계는 platform-implementation.md의 운영 이벤트 절을 따른다.

### 독립 운영 콘솔·매출 집계 (2026-10-22)

UI는 별도 `crefans_admin` 저장소의 `/console`이며 서비스 프론트에는 추가하지 않는다. 기본 local3002, API main의 default허용 출처에 local3002 추가. 명시 FRONTEND_ORIGINS 환경설정이 있으면 콘솔 출처를 직접 포함해야 한다. 배포/권한 부여를 자동으로 수행하지 않는다.

매출 `basis=approval-cohort-current-ledger`: CheckoutOrder.paid_at의 KST 구간 [시작일00:00, 종료일다음날00:00)과 RevenueEntry의 현재gross/reversals/fees/net을 조인한다. 실패/미승인 주문 제외, 이후환불은원승인기간에귀속. 일별/전체/크리에이터별집계는RepeatableRead스냅샷. 합계는페이지와독립이며creator목록20개. 플랫폼수수료는비용/세금차감전, 순이익/환불발생일현금흐름/PG정산대사가아니다. PG테스트/운영구분필드가없어테스트결제포함가능함을UI에표시한다. 요청예: `/api/v1/admin/revenue?from=2026-10-01&to=2026-10-22&page=1`.

신규 콘솔에서는 문의답변·신고처리·문서저장을 동일DB트랜잭션의 admin.* outbox(관리자memberId/대상targetId, 원문제외)에기록한다. 신고상태는PENDING인경우만변경하며경합시409. 신고처리자체가콘텐츠자동숨김을의미하지않는다. 강제회원정지/콘텐츠숨김/환불·송금UI는초기버전제외. 금융정책은기존SUPER_ADMIN/version/변경사유/이력계약유지.


### 구독 대시보드 (2026-10-22)

`GET /api/v1/admin/dashboard?date=2026-10-22&days=30`은 활성 ADMIN/SUPER_ADMIN 전용이다. `src/platform/admin-dashboard.ts`에서 기존 권한·기간 검증 및 RepeatableRead를 사용한다. `summary/previous`는 신규 구독·구독 결제 건수·gross/refunds/netSales/platformFees, `trend`는 요청한 일수만큼 누락 날짜를 0으로 채운다. 오늘은 현재까지와 어제 같은 시각까지 비교하고 과거 날짜는 전일 전체와 비교한다. 미래/잘못된 날짜와 7·30·90 외 기간은 400이다.

구독 ID가 연결된 승인 주문과 원장만 집계하며, 구독별 최초 승인 한 건을 신규 구독으로 본다. 갱신은 결제 건수/금액에 포함되지만 신규 구독에서 제외된다. 실패·미승인 주문은 제외한다. 이후 환불은 원승인일의 현재 원장을 차감한다. `basis=subscription-approval-cohort-current-ledger`이며 환불 발생일 현금흐름·MRR·순이익·고유 구독자 수가 아니다. 테스트 결제도 포함될 수 있다. `currentActive`는 조회 시점에 기간이 남은 ONGOING/CANCELLED 구독 스냅샷으로, 과거 기준일이나 전일 증감값이 아니다. 해지 예약 후 유효기간이 남은 구독을 포함한다.

근거 확인 2026-10-22: [Toss 결제 API](https://docs.tosspayments.com/reference), [거래 정의](https://docs.tosspayments.com/resources/glossary/transaction)는 승인·취소 거래를 구분한다. [Stripe active subscribers](https://support.stripe.com/questions/understanding-active-subscribers?locale=en-GB)는 고객 단위 지표이므로 본 서비스의 구독 건수와 구별했다. 본 대시보드 집계 기준은 기존 크레팬스 승인/환불 원장에 맞춘 기술적 선택이며 외부 PG 대사나 새 사업 정책이 아니다. 실제 DB·HTTP 검증은 `tests/platform-admin-console.test.cjs`, 브라우저는 별도 admin 저장소 `e2e/console.spec.ts`.


### 운영 로그 API (2026-10-22, 로컬 구현)

| Method | 경로 | 의미·권한 |
| --- | --- | --- |
| GET | /admin/logs | 활성 ADMIN/SUPER_ADMIN. KST from/to 최대366일, category/level/ip/requestId/actorId/entityId/jobId/action 정확일치, page당20건 |
| GET | /admin/logs/:id | 동일 권한. 상세·동일 요청/대상/배치의 최근100건 타임라인·outbox 발송 상태, 미존재404 |
| POST | /admin/client-errors | 활성 관리자. 비신뢰 브라우저 오류 종류·정적 JS 위치 보고, IP별10회/분 |
| POST | /telemetry/browser-errors | 선택 인증. 서비스 브라우저 오류 보고, 동일 제한·허용 목록 재검증 |
| POST | /telemetry/funnel | 선택 인증. 유입 단계 화면 방문(landing_view·guest_consent_view·signup_view)만 허용, 그 외 400. IP당 분당 30회(메모리, IP 미저장). KST 일자·단계·횟수만 저장(2026-11-18). landing_view만 선택 필드 referrerHost·utmSource 허용(형식 불일치는 버림)하고 랜딩 방문 텔레그램 알림을 큐에 넣음(아래 절) |
| POST | /telemetry/share | 선택 인증. 2026-11-19 공유 버튼 누름 알림: where=ai_result(method native·download) 또는 post(method kakao·copy·more, postId 선택), outcome done·cancelled·failed만 허용, 그 외·추가 필드 400. 봇 제외, IP당 분당 30회. 운영 텔레그램 '공유 버튼' 즉시 알림(위치·방식·결과·게시물·기기·오늘 공유 수·접속 IP), 하루 200건 뒤 상한 알림 1회(IP 없음). 응답은 알림을 기다리지 않음. |
| POST | /guide/advisor | 비로그인 가능, 인증 불요. 회원(access_token)·체험(cf_guest) 쿠키가 오면 질문 기록에 연결만 한다. CORS는 `GUIDE_ORIGINS`(기본 guide.crefans.com)와 정확히 같은 Origin만 그대로 반사하고 `Access-Control-Allow-Credentials: true`·`Vary: Origin`(2026-11-24, 와일드카드 없음, 그 밖의 Origin은 CORS 헤더 없음, 다른 경로는 기존 서비스 목록 그대로), Origin 검사는 `GUIDE_ORIGINS`와 서비스 출처(`FRONTEND_ORIGINS`에서 `ADMIN_ORIGINS` 제외; 2026-11-08 고객센터 AI 가이드가 같은 출처로 호출)를 허용한다. 콘솔 출처는 거부. `{question}` 1~500자, 이메일·10자리 이상 숫자 400 PERSONAL_DATA, 역할 변경·지침/모델 요구 400 OUT_OF_SCOPE(공급사 호출 전), 근거가 있을 때만 Moderation(omni-moderation-latest) 유해 400 UNSAFE_INPUT·판정 불가 502. 가이드 색인+현행 약관 3종에서 글자 일치 검색과 의미 검색(Embeddings `text-embedding-3-small`, 코사인 ≥ `GUIDE_ADVISOR_MIN_SIMILARITY`)을 순위 융합(RRF)해 근거를 찾고 OpenAI Responses API(store=false)로 평문 답변 `{answer,sources,found}`; 근거 없으면 답변·Moderation 호출 없이 고정 안내(질문은 의미 검색에만 전송). 의미 검색 실패 시 글자 검색만 사용. 키 없음 503 PROVIDER_NOT_CONFIGURED, 선택 `client`(브라우저 익명 ID 16~64자, 없거나 형식 오류면 IP) 15회/일 429 DAILY_LIMIT(UTC 일 단위, 09:00 KST 초기화), IP별 5회/분·50회/일·전체 1000회/일 429; Responses 요청에 safety_identifier=익명 ID 해시. 답변에 공급사·모델명·지침/태그·링크·HTML·개인정보가 있거나 Moderation 플래그·판정 불가면 고정 안내로 교체, 시간 초과 504, 공급사 오류 502. 모델명 비노출. 2026-11-24 사용자 요청: 질문·답변을 `guide_advisor_logs`에 기간 제한 없이 저장(best-effort, 실패해도 답변 그대로; 회원 파기 시 함께 삭제). 출처는 Origin(guide/service), 결과 answered·not_found·blocked(출력 검사 교체, 원 출력 model_answer)·refused(PERSONAL_DATA·OUT_OF_SCOPE·UNSAFE_INPUT, 개인정보 거절은 이메일·10자리+ 숫자 가림)·limited(429)·error. 빈 질문·500자 초과·키 미설정은 저장 안 함. IP 원문 대신 HMAC(`guestIpHash`), 익명 ID는 SHA-256. 서비스 화면은 같은 출처 쿠키로 회원(access_token 유효 시)·비회원 체험(cf_guest)과 선택 `replay {sessionId,distinctId}`(PostHog UUID)를 연결. 가이드는 자격증명 없는 CORS라 익명 ID 해시·IP HMAC만. 콘솔 `GET /admin/guide-advisor-logs`(members.view+logs.view, 열람 감사). 구현 `src/platform/guide-advisor.ts`, `src/platform/admin-guide-advisor-logs.ts` |

응답 envelope 4개 필드는 유지하며 `X-Request-ID` 응답 헤더를 추가했다. 클라이언트 입력 ID는 신뢰하지 않는다. 로그 API는 수정/삭제를 제공하지 않는다. 수집·보관·감사/외부 공급사 실패 경계·공식 근거는 [운영 사고 추적 로그](./operational-logging.md)를 따른다. 운영 배포 상태는 PROGRESS 최신 기록과 실행 증거를 확인한다.


### 카드 불능·갱신 복구 응답 (2026-10-22)

- `/api/v1/common`의 `paymentMethods[]`와 bootstrap 계정 결제수단에 `requiresUpdate:boolean` 추가. 서버만 보관하는 분실/정지 구체 코드·빌링키는 반환하지 않는다. `PUT /billing/methods/:id`의 default 작업은 불능 카드를 거부하며, 사용 가능한 새 기본 카드는 현재 자동갱신 구독의 미결제 다음 시도에 반영된다. 기존 processing 주문의 카드/주문은 변경하지 않는다.
- bootstrap `subscriptions[]`에 `renewalPending`, `billingIssue?:action_required|retrying`, `retryAt?:ISO시간` 추가. `status:expired`는 이용권한 만료와 일치하며 renewalPending이 true이면 결제 복구 대기가 별도로 남아 있다. 같은 크리에이터의 갱신 대기와 신규 구독을 동시에 청구할 수 없다. 해지 후에는 복구하지 않는다.
- 확정 카드 불능의 공통 오류 코드는 `PAYMENT_METHOD_UNAVAILABLE`. 기존 4필드 응답 틀과 `/api/v1`을 유지. `PAYMENT_UNCERTAIN`은 결제 조회로 확인하고 실패로 바꾸지 않는다. 결제된 종료일 이후 권한은 확정 갱신 성공 전까지 없다.
- 새 공개 route 없이 기존 결제수단/구독 경로를 재사용한다. `billing_notices`의 실패/종료 안내는 worker가 처리하고 실제 SMTP 접수 성공 및 실패는 감사 원장에 기록한다. 한계/공식근거는 provider-contracts의 정기결제 실패 분류 절을 따른다.

## 멤버십 레벨 공개 (2026-10-22)

- `POST /studio/memberships`: 선택적 정수 `rank`(1~100)를 받아 MembershipItem.level에 저장. 신규 생략은1, 기존 수정 생략은 기존값 유지. version과 MembershipVersion.snapshot.rank 발행, 기존 주문/구독 snapshot은 변경하지 않는다.
- `POST /studio/content`: `accessPlanId`가 있으면 해당 상품 전용. `accessPlanId:null, accessLevel:N`이면 최소 레벨 N 이상. 둘 다 null이면 전체 공개. 최소 레벨은 정수1~100, 상품과 동시 설정은400. 타인 상품/미디어 거부. 이전 클라이언트가 accessLevel을 생략한 기존 레벨 게시물 수정은 원래 최소 레벨을 보존한다. 전체 공개 전환은 명시적 null을 보낸다.
- `/studio/overview`는 membership.rank와 content.accessLevel을 반환. DB 신규 컬럼/마이그레이션 없이 기존 is_membership/membership_level/access_plan_id를 이용한다. 기존 상품 전용 글을 자동으로 레벨 공개로 바꾸지 않는다.
- 팬 응답 requiredPlanId 존재 시 상품 전용, 없으면 requiredRank 최소 레벨. Plan.entitlementMode 과거값이 exact여도 게시물의 공개 범위가 레벨이면 가입 당시 유효한 정수 rank로 판정한다. 본문·댓글·미디어는 동일한 서버 검사, 파일 GET/HEAD/Range와 URL 공유 차단 유지.
- 공식 근거 확인 2026-10-22: [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)의 매 요청 검사/기본 거부/회귀검사 적용. [Patreon 게시물 공개 설정](https://support.patreon.com/hc/en-us/articles/37807653033997-Setting-post-access-for-your-Patreon-audience)은 선택한 tier만 허용하므로 상위 레벨 자동 포함이 모든 서비스의 공통 표준이라고 주장하지 않는다. 최소 레벨 이상은 이번 사용자 요구의 적용 판단이며 상품 전용도 보존한다.

### 코드 관리 약관 계약 (2026-10-22)

- `/common.legal` 및 `/bootstrap.account.agreements`: 코드 문서 본문·version·status·effectiveAt·notice·선택 링크. 가입용 versions는 문서 전체의 해시와 버전을 포함한다. DB 약관 게시로 대체하지 않는다.
- `POST /auth/signup`: `policyVersions`(terms/privacy, 마케팅 동의 시 marketing) 필수, 누락/구버전/변조409. 동일 트랜잭션에 원문과 해시를 저장한다. 현재 공개본도 가입 적용 시행일과 절차가 미완료여서503 POLICY_NOT_PUBLISHED이며 가입 인증 메일 요청도 차단한다.
- `/admin/documents`: FAQ·공지로 한정. terms/privacy/policy 또는 기존 법률문서를 다른 종류로 덮어쓰기 거부.
- 준비 상태와 법률·구현 미해결 항목은 [구현 문서](./platform-implementation.md)의 코드 관리 약관 절을 따른다. 문서 공개 배포를 가입 적용 시행본 발행이나 가입 개방으로 보고하지 않는다.

- 가입 기준은 생일 기준 만19세 이상(2026-10-22 사용자 확정). 기본 PASS 가입 모드는 서명된 PASS 콜백의 adultVerified=true와 DB identityProof.adult_verified를 모두 검사하며 누락/false/비boolean·클라이언트 자가신고는 MINIMUM_AGE_REQUIRED(403). 공급사 요청의 signup minimumAge=19 계약은 provider-contracts.md 참조. 실제 공급사 나이 산출 검증은 연결 후 별도 수행.

- 공개본2026-10-22.1: 문서 status=published/publishedAt=2026-10-22와 effectiveAt=null을 구분한다. 가입 bundle의 documentsPublished=true, signupReady=false, blockingMessage가 실제 준비 상태를 표시한다. 기존 published는 가입 가능 여부의 호환 필드로 signupReady와 같다. API와 가입 화면은 문서 status만 보고 가입을 허용하지 않는다.


## PASS 보류 가입 모드 (2026-10-24)

- 서버 `SIGNUP_IDENTITY_MODE=pass`가 기본이며 잘못된 값도 PASS 필수다. 명시적인 `email-only`에서만 가입의 PASS 증명을 보류한다. `/bootstrap.account.signupRequirements`의 `identityRequired`/`inviteOnly`가 공용 가입 화면을 제어한다.
- email-only도 이메일 일회용 proof·비밀번호·필수 문서 버전·동의·`ageAcknowledged === true`를 검사한다. 이 확인은 성인인증이 아니며 `identity_hash=null`, 실명은 빈 값으로 저장한다. 임의 `identityVerified`/`adultVerified` 입력으로 권한이 생기지 않는다. 민감 콘텐츠·출금 본인확인은 계속 별도 서버 증명을 요구한다.
- `SIGNUP_EMAIL_ALLOWLIST`에 쉼표로 구분한 이메일이 있으면 인증 메일 요청과 가입 모두 명단을 검사한다. 베타 모드가 아니면 빈 값은 초대 제한 없음이며, `BETA_MODE=true`에서는 빈 값도 가입·인증메일 요청을 거부한다. 명단은 응답에 포함하지 않는다.
- 2026-10-25 운영은 `SIGNUP_IDENTITY_MODE=email-only`로 전환했다. 운영 bootstrap의 `identityRequired=false`와 PC/모바일 PASS 미노출을 확인했다. 공개 법률문서 `signupReady=false`와 빈 베타 초대 명단 차단은 유지하여 가입 개방을 뜻하지 않는다. 시행 문서·실제 처리 절차와 초대 명단이 준비된 뒤 개방한다. [운영 대조 증거](../../crefans_front/docs/audit/release-completeness-20261025.json).
- 검증: `tests/platform-signup-mode.test.cjs`, `tests/platform-beta-cohort.test.cjs`, front `e2e/signup-deferred.spec.ts`; 모집 인원과 97개 전체 검수 대응은 [역할별 베타 검수 계획](../../crefans_front/docs/beta-role-test-plan.md).


## 운영자 부여 크리에이터 인증 배지 (2026-10-24)

- `Creator.is_verified`는 기본 false이며 PASS 본인인증·광고 노출·멤버십 권한과 별개다. 운영자 콘솔의 회원·크리에이터 목록에서 활성 ADMIN/SUPER_ADMIN이 확인 후 부여·해제한다. MODERATOR/일반 회원/비로그인/비활성 관리자는 변경할 수 없다.
- `PUT /api/v1/admin/creators/:id/verification`의 id는 회원 ID이며 `isVerified` boolean만 저장한다. 잘못된 타입은 400, 크리에이터 레코드가 없으면 404. 동일 상태 요청은 성공하되 변경 이력을 중복 생성하지 않는다. 크리에이터 행 잠금 안에서 변경과 `admin.creator_verification_changed` 감사 기록을 같은 트랜잭션으로 저장한다. 기록은 운영자·역할·IP·요청 ID·대상·변경 전후 상태를 포함한다.
- 공개 프로필/탐색/피드 작성자/초기화 및 댓글 작성자에는 `isVerified`를 직렬화한다. 프로필 편집에서는 서버가 허용한 필드만 저장하므로 회원이 `isVerified`나 `is_verified`를 보내도 부여되지 않는다. 이미 열린 화면은 다음 데이터 조회/새로고침에서 갱신되며 실시간 푸시 기능은 아니다.
- [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) 및 [Mass Assignment](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html), 확인일 2026-10-24: 매 요청 기본 거부·역할 검사와 수정 필드 허용목록을 적용했다. 인증 판정 기준은 운영자가 판단하며 PASS/성인확인 또는 콘텐츠 품질 보증으로 사용하지 않는다.
- 검증: `tests/platform-admin-console.test.cjs`, `tests/platform-openapi.test.cjs`, 별도 콘솔 `e2e/console.spec.ts`. 로컬 격리 MySQL과 실제 HTTP로 부여·해제·권한·감사를 검증했다. 2026-10-24 운영에 `20261024120000_creator_verification` migration과 API·콘솔·프론트를 반영했으며 운영 크리에이터0명이라 실제 계정 변경은 하지 않았다. 로컬 증거는 프론트 `docs/audit/creator-verification-20261024.json`, 운영 소스/DB/권한 거부·브라우저 증거는 [배포 검증](../../crefans_front/docs/audit/creator-verification-deployment-20261024.json)이다.

## 콩 충전·후원·출금 (2026-10-25, 운영 테스트 배포)

공통 `/api/v1` 4필드 envelope를 유지한다. Bean BigInt 잔액/원장 증감은10진 문자열, 주문/후원 수량과 원화는 안전 정수다. bootstrap과 admin/me의 beanSupport로 메뉴를 제어한다. BEAN_LEDGER_ENABLED=false면 기능은503이며 일반 가입/멤버십 경로를 활성화하지 않는다. 실결제는 추가로 BEAN_LIVE_PAYMENTS_APPROVED=true와 공급사 승인이 필요하다. 베타는 테스트 키만 허용하고 은행 송금을 막는다.

| Method | 경로 | 의미·검증 |
| --- | --- | --- |
| GET | /events/founding-badge | 세션 본인 배지 상태 available/claimed/ineligible/unavailable, claimedAt, visible. 신규 지급 없이 조회. private/no-store |
| POST | /events/founding-badge/claim | 빈 객체만 허용. 전체 활성·이메일 확인 회원·본인1회. 회원 행 잠금 후 재검사, 수령 시각·표시 설정·감사를 원자 저장. 재시도는 이전 기록 반환 |
| PUT | /me/founding-badge | {visible:boolean}만 허용. 세션 본인이 이미 수령한 배지의 표시·숨김만 변경. 미수령409 BADGE_NOT_CLAIMED, 잘못된 값400 |
| GET | /events/promotion-beans | 회원 본인 이벤트 상태만. available/claimed/ineligible/unavailable, quantity100, claimedAt/expiresAt. 원장 변경 없음, 전체 활성·이메일 확인 회원 |
| POST | /events/promotion-beans/claim | 회원 본인 고정100콩 즉시 수령. 빈 객체만 허용(400 INVALID_EVENT_CLAIM). 계정 상태/이전 수령 재검사, 회사/회원 잠금과 BeanPromotion 고유 키로 중복 방지. 잔액·로트·감사 원자적 반영. 재시도는 기존 지급·만료 시각 반환, 신규 지급 없이 ineligible/unavailable 반환 가능 |
| GET | /me/phone-verification | 휴대폰 번호 확인 상태(required=OCTOMO 키 설정 여부, verified, receiver 1666-3538). 번호 원문은 저장·반환하지 않음. 2026-11-16 |
| POST | /me/phone-verification/start | phone(010 11자리) → 6자리 코드·수신번호·sms 링크·만료 10분. 다른 계정이 확인한 번호면 409 PHONE_IN_USE, 회원당 시간당 5회. OCTOMO 키 없으면 503 PHONE_VERIFICATION_UNAVAILABLE. |
| POST | /me/phone-verification/confirm | phone 재전송 → 서버가 OCTOMO에 그 번호에서 코드 문자가 왔는지 조회(번호 소유 확인, 본인확인기관 아님). 성공 시 번호 HMAC만 저장(번호당 계정 1개). 미수신 409 PHONE_SMS_NOT_FOUND, 공급사 오류 502(통과 처리 안 함). 키가 설정되면 프로모션 100콩 수령에 필요(409 PHONE_VERIFICATION_REQUIRED). |
| GET | /beans/wallet | 세션 본인 지갑 멱등 생성·5원장잔액·사용가용 합/일반·프로모션 세부합·일반·프로모션 후원 출처 심사 후 출금가용 합/종류별 합·필터 후 충전/이동 각20건·총수, page/from/to/status/direction (후속 필터는 로컬 반영). chargeLimits: 충전 누적 한도가 켜졌을 때만 {dailyLimitKrw,monthlyLimitKrw,dailyRemainingKrw,monthlyRemainingKrw}(꺼진 한도는 null), 둘 다 꺼지면 null |
| POST | /beans/charges | quantity(1~900 정수, beanPolicy.maxChargeQuantity; 2026-11-14 KG이니시스 카드사 사이버머니 기준에 맞춰 99,000원으로 낮춤(이전 11-06 토스 신고값 10,000콩·1,100,000원). 후원 수량은 PG 결제가 아니므로 이 상한을 쓰지 않는다), requestId; 110원/콩(VAT 포함) 서버 계산, 환경 snapshot·30분 주문·회사재고 예약, 미완료 최대5건. 2026-11-09 충전 누적 한도(beanPolicy.dailyChargeLimitKrw·monthlyChargeLimitKrw, 결제 금액 원 기준, null=꺼짐; 2026-11-14부터 하루 200,000원 켬, 월 한도 꺼짐): 회원 지갑 잠금 뒤 KST 오늘 0시/이번 달 1일 0시 이후 만든 주문 중 paid(환불분 포함 총액)·disputed·processing·미만료 pending 금액 합 + 새 주문 금액이 한도를 넘으면 429 BEAN_DAILY_LIMIT/BEAN_MONTHLY_LIMIT(남은 금액 안내). failed·cancelled·만료 pending 제외. 같은 requestId 재시도는 한도 검사 전에 기존 주문 반환 |
| GET | /beans/charges/:id | 본인 충전 상태, 타인404, paymentKey 미노출 |
| POST | /beans/charges/:id/payment-window | 본인 유효 주문, 환경 일치·개별 결제창 clientKey/customerKey/orderId/amount |
| POST | /beans/charges/:id/confirm | paymentKey/orderId/amount 검증, PG lookup/confirm, 원주문 lease·1회 lot/원장; 불확실 결과는 재조회 |
| GET | /beans/charges/:id/refund-quote | 본인 충전의 미사용 충전콩 환불 예상(quantity·gross·deduction·amount·fullRefundWindow). 결제 후 7일 이내 전액, 이후 10% 공제(beanPolicy.refundFullDays·refundDeductionBps). 프로모션콩·사용분·만료분 제외 |
| POST | /beans/charges/:id/refund | requestId 멱등. lot 예약 후 토스 부분취소(cancelAmount) → 성공 시 원장 purchased→회사 stock, 충전 refunded_quantity/amount 누적. PG 거절은 콩 복원(failed), 결과 불명은 processing 유지(BEAN_REFUND_IN_PROGRESS로 재시도 차단) |
| POST | /creators/:id/tips | 세션 후원자·활성 크리에이터 회원ID, quantity/requestId/message(선택500자)/postId(선택), 본인후원 불가·프로모션 우선·출처 보존; 구독권 미부여 postId 게시물은 후원자가 볼 수 있어야 한다(service.access, 아니면 403 POST_ACCESS_REQUIRED, 2026-10-31). |
| GET | /beans/tips | 필터 후 보낸 후원20건·page·total, from/to/q, 본인만 (후속 필터는 로컬 반영) |
| POST | /beans/webhook | 공개 접수200, IP별30회/분, UUID 주문 재조회 대기만 변경; 본문으로 승인/지갑 수정 불가 |
| GET | /studio/bean-finance | 크리에이터 지갑/받은 후원/실입금·보류 완료 가용수량/출금/검증계좌/PIN 상태, page |
| GET | /studio/tips | 받은 후원20건·page·total, 크리에이터 본인 |
| POST | /studio/bean-withdrawal-quotes | quantity>=1000·accountId 본인 검증계좌·live입금 출처, 총액/20%/실지급 견적. 열린 콩 미수금이 있으면 409 RECEIVABLE_OPEN(멤버십 미수금은 콩 출금을 막지 않음, 2026-10-30). closing:true면 탈퇴 준비 조건 충족 시 출금 가능 전량을 최소 수량 미만이라도 신청(CLOSING_WITHDRAWAL_ALL·EARNINGS_PENDING) |
| POST | /studio/bean-withdrawals/verify | quantity/accountId/pin, 기존 PIN 해시와5회/30초 제한 재사용, 2분 수량·계좌버전 인증 |
| POST | /studio/bean-withdrawals | quantity/accountId/authorizationId/requestId, 받은 일반콩 가용 lot를 원자 예약, 중복/경합 방지 |
| GET | /admin/beans/overview | 활성 ADMIN/SUPER_ADMIN만 회사재고/충전·후원·출금/부채·환경별 집계, page. 출금마다 `chargebackHold`(2026-11-07): requested/processing이면서 출처 lot이 차지백으로 동결된 건 true — 콘솔이 '차지백 발생 · 이체 전 확인' 경고를 표시 |
| GET | /admin/beans/wallets/:id | SUPER_ADMIN 본인 업무로 회원 지갑·원장·최근100 출처 lot/충전·배분 추적, page |
| POST | /admin/beans/promotions | SUPER_ADMIN, 1회·KST 하루 운영자 합계 10,000콩 이하(친구 초대 자동 보상 제외, 2026-11-02), memberId/quantity/reason/requestId, 회사재고→프로모션, 중복 지급 방지·사유 기록 |
| POST | /admin/beans/charges/:id/receipt | SUPER_ADMIN, amount/reference/receivedAt/reason, live 승인된 원주문 실제입금 대사·불변 기록/감사 |
| POST | /admin/beans/charges/:id/refund | beans.update. requestId·reason, waived=true면 회사 귀책으로 7일 이후 10% 공제 면제 |
| GET | /admin/beans/receivables | beans.view. 열린 미수금(멤버십·콩). 지급 후 환불·차지백으로 생김(D4), 생성 시 크리에이터에게 정산 알림 |
| POST | /admin/beans/receivables/:id/settle | beans.update. note 필수. 콩 미수금만 수동 정산(회수 확인). 멤버십 미수금은 작업이 이후 수익으로 가용잔액 ≥0이 되면 자동 정산(409 RECEIVABLE_AUTOMATIC) |
| POST | /admin/beans/withdrawals/:id/approve | SUPER_ADMIN, beta/은행 활성화/수요일·실결제 재조회·동결·계좌버전 검증, 동일 은행ID; 승인 클릭 자체는 송금성공 아님 |
| POST | /admin/beans/withdrawals/:id/reject | SUPER_ADMIN, reason, requested/blocked만 반려·예약 반환·감사. 은행 결과 미확정 processing 임의 반려 금지 |

직접 지급받은 프로모션/직접 구매는 출금 불가. 후원받은 콩의 lot release_at은 후원 시점+7일(beanPolicy.tipHoldDays, 2026-10-30 변경; 이전엔 충전 lot 상속). 후원받은 일반콩은 live 승인·실입금(총액80~100%)·후원 후 7일 보류 완료·미동결 lot만 지급 가능하다. 후원받은 프로모션콩은 회사 지급기록·후원 연결·수신자 일치·release_at 도래·미동결을 검사하여 과거 잔액도 지급 가능하다. 최소1000콩 총액10만원→수수료2만원/실지급8만원. 출금 성공 때1000콩 전량 회사 재고로 회수하고 수수료는 한 번만 확정한다. 입금 확인 증빙은 외부 은행 이체 결과와 다른 절차이며 운영자 허위 입력을 기술적 대사 완료로 표현하지 않는다.

worker는 충전/결과불명·만료·승인 후 취소와 지급 대사를 반복한다. 네트워크 결과 불명이면 예약을 유지하며 은행 반려가 확정된 때만 반환한다. 외부 취소는 원출처 동결·관련 요청 보류로 운영 사건을 남긴다. `withdrawAccount`는 콩 잔액·미완료 주문/지급이 있는 계정의 탈퇴를 같은 회사 지갑 잠금 아래 거부한다.

충전 현금유입, 후원 사용액, 지급 총액, 지급 완료 수수료를 별도 집계한다. 기존 멤버십 매출/리포트와 합산하지 않는다. test/live/promotion을 구분하고 대시보드의 실입금·확정 수수료에서 test를 제외한다. 법정 매출·부가세 인식은 별도 확인 사항이다. 검증: tests/platform-beans.test.cjs, tests/platform-bean-ledger.test.cjs, tests/platform-openapi.test.cjs, 프론트/콘솔 e2e/beans.spec.ts. 실제 PG/은행·운영 배포는 미실행이다.

운영 적용2026-10-25: beans-20261025, 기능 on·베타/테스트 결제·live 판매/실출금/광고메일 off. DB21migration·회사 초기원장·수수료20%/보류7일 version2·운영 HTTP/브라우저/배치 상태를 [배포 증거](../../crefans_front/docs/audit/bean-deployment-20261025.json)에서 확인한다. 위의 실공급자 미실행은 유지하며 운영 코드 배포와 실금융 개방을 구분한다.

2026-10-25 지갑 요약 응답 확장(운영 반영: bean-wallet-20261025): `spendableBeans`와 `spendableBreakdown:{purchased,promotion}`은 미동결 구매/프로모션 lot의 available 합이다. `withdrawableBeans`는 스튜디오/견적과 동일한 기존 `eligible` 판정(일반콩의 live 승인·실입금·보류완료 또는 검증된 프로모션 후원 수익)을 재사용한다. 2026-10-26부터 `withdrawableBreakdown:{paid,promotion}`으로 구분한다. 직접 지급·미입금·테스트 결제·동결·예약 수량을 출금 가능액에 합산하지 않는다. 기존 accounts는 원장 총잔액이므로 프론트의 큰 지표로 대체하지 않고 접힌 세부내역에만 쓴다. 새 API/DB migration·원장 이동/수수료/은행 정책 변경은 없다. 검증은 실제 격리DB/공급사 대역 `tests/platform-beans.test.cjs`의 동결 구매 제외·입금 전0/입금 후1100·보류/동결0·출금 예약 후100 검사와 [프론트 증거](../../crefans_front/docs/audit/bean-balance-hierarchy-20261025.json).

위 지갑 응답과 공용 지갑/충전 UI는 `bean-wallet-20261025` 운영 반영. migration21개·정책 version2(20%/7일)·주문/충전/후원/출금 건수 불변, 실제 지급·청구 없음. 실행 API196/프론트553파일 SHA와 이미지 전체 RootFS·HTTP14/브라우저14·신규 worker heartbeat 검증은 [운영 기록](../../crefans_front/docs/audit/bean-wallet-deployment-20261025.json)을 따른다. 인증된 실제 지갑 응답 필드 호출은 미실행이며 격리DB 대역 검사/운영 실행소스와 구분한다.

2026-10-25 `bean-vat-20261025`: 신규 충전 단가는 `beanPolicy.chargeKrwPerBean=110`이며 지갑 policy에도 제공한다. 기존 `krwPerBean=100`은 후원·출금 가치다. 기존 주문의 amount는 변경하지 않고 재시도/결제창/승인에서 그대로 검증한다. 관리자 충전현금유입은 실제 저장 amount,후원/출금은 콩수량×100원으로 계속 분리한다. [이번 운영 검증](../../crefans_front/docs/audit/bean-vat-deployment-20261025.json).

### 콩 환불·유효기간·미수금 (2026-10-30, /pilot-work D4·D6)

- 환불: 충전 후 7일 이내 미사용 충전콩 전액, 이후 10% 공제(회사 귀책은 운영자가 면제). 사용분·프로모션콩·만료분 제외. 원결제 부분취소(토스 cancelAmount, 공식 문서 docs.tosspayments.com/guides/v2/cancel-payment 2026-10-30 확인 — 카드 부분취소 환불은 영업일 3~4일).
- 유효기간: 충전콩은 결제일, 일반 프로모션콩은 지급일부터 1년(2026-11-06 토스 심사 신고값에 맞춰 5년에서 단축, 약관 제11조 2026-12-06 시행)(공개100콩 이벤트는 수령 시점부터30일)(`bean_lots.expires_at`, 기존 lot은 마이그레이션 `20261030200000_pilot_followups`에서 채움). 만료 30일 전 1회 앱 알림+메일(type bean-expiry). 공개100콩 이벤트 lot만 만료 7일 전 1회 이벤트 전용 알림+메일(type event-bean-expiry, 환불 안내 없음, 2026-11-03). 수령 직후 30일 기준으로 먼저 나간 안내는 마이그레이션 `20261103140000_event_bean_expiry_renotice`가 안내 기록만 비워 7일 전에 한 번 더 보낸다, 만료 시 남은 수량을 회사 `expired` 계정으로 이동. 만료 lot은 후원·지갑 사용 가능액에서 제외.
- 미수금(`creator_receivables`): 멤버십은 환불 완료 때 가용잔액이 음수가 되면 min(해당 결제 net, 부족액)을 기록하고 작업(`receivables`)이 이후 수익으로 0 이상이 되면 자동 정산. 콩은 차지백(freezeCharge) 때 이미 paid 지급에 쓰인 출처를 지급 단가(net/quantity)로 환산해 기록, 운영자 정산 전까지 콩 출금 차단. 둘 다 크리에이터에게 정산 알림. (2026-11-07) 차지백 때 은행·수동 이체가 진행 중(processing)인 콩 출금은 멈추지 않고, 이후 지급 완료되면 동결 출처분을 같은 단가로 미수금(source `충전ID:출금ID`)으로 기록한다. 멤버십 부족액이 아직 지급되지 않은 출금 신청 때문이면 알림을 '이미 지급된 수익'이 아닌 '출금 신청 금액 초과'로 보내고(미수금 행은 기존처럼 부족액 전체), 운영자는 `POST /admin/withdrawals/:id/reject`로 그 신청을 반려한다.
- 원장 대사(2026-11-07): 워커가 KST 하루 1회(`platform_jobs` id `beans-ledger-YYYY-MM-DD`, 실패 시 1시간 뒤 재시도) 계정 잔액=분개 합계, 이동별 분개 합계=0, 회원 버킷 잔액=lot 합계(구매·프로모션: available+환불예약 reserved, 받은콩: available, reserved-paid: 받은콩 lot의 출금예약 reserved)를 각각 한 SQL 문으로 확인한다. 불일치가 있으면 운영 알림 `beans.ledger_mismatch`(건수만, 하루 1회)를 남긴다. 자동 수정은 하지 않는다.
- 메일 큐 `member_notices`: 운영 조치·콩 만료 안내 메일. 탈퇴·미인증 주소는 건너뜀, 실패 시 지수 백오프.

### 콩 내역 필터와 주문 생성시각 (2026-10-26, 운영 미배포)

- `GET /beans/wallet?page=1&from=2026-10-01&to=2026-10-26&status=paid&direction=in`: KST 시작일00:00 이상·종료일 다음날00:00 미만. status는 주문에, direction=in/out은 이동 delta>0/<0에만 적용한다. 모두 필터 후 created_at DESC,id DESC 정렬,20건씩 skip/take, chargesTotal/entriesTotal 별도 총수. 잔액 계산은 필터로 줄이지 않는다.
- `GET /beans/tips?page=1&from=2026-10-01&to=2026-10-26&q=모카`: 본인 sender_id와 기간 AND (표시 크리에이터명 OR 후원 당시 게시물 제목 OR 메시지 부분 검색). q는100자 이하이며 LIKE 와일드카드 문자는 문자 그대로 취급한다. `items/total/page` 유지. 스튜디오 받은 후원 호출은 기존 계약을 유지한다.
- 값 타입·날짜 유효성·역전 기간·status/direction enum 오류는 `INVALID_HISTORY_FILTER`(400). page1~10000 기존 조건 유지. Prisma where 조건으로 구성하며 사용자 문자열을 raw SQL로 조합하지 않는다. 소유권 조건은 필터로 변경할 수 없다.
- 생성·상세·확인·지갑의 주문 응답에 `createdAt`을 포함한다. DB created_at 기반이며 HTTP JSON에서는 ISO8601 문자열이다. 프론트 표시 `CF-YYYYMMDDHHmmss`(KST)는 UUID를 대체하는 식별키가 아니다. 생성 초가 같으면 표시번호는 중복될 수 있으며 결제·멱등성·권한은 기존 id를 사용한다. 데이터/정책/migration 변경 없음.
- Prisma Client6.9.0 + 로컬 MySQL 격리DB에서 날짜 양끝/20건 이후 조회/타인 차단/와일드카드 리터럴/잘못된 조건 거절을 검증했다. 공식 최신 Prisma 문서는 다른 API 세대로 이동해 이번 구현의 버전 근거로 사용하지 않았다. 배포 전 프론트와 API 릴리스를 함께 준비한다. [검증](../../crefans_front/docs/audit/bean-history-filters-20261026.json).

2026-10-26 후속 운영 반영: 위 주문번호·세 이력 필터와 예시 데이터를 frontend/API/worker `bean-history-20261026`로 배포했다. 이전 미배포 표기는 당시 기록이다. 소스해시·주요HTTP·worker·운영 목업4브라우저 조건 통과, DB/금융정책 유지. [배포 검증](../../crefans_front/docs/audit/bean-history-deployment-20261026.json).


### 게시물 후원자 수 (2026-10-26)

게시물 응답 `supporterCount`는 `bean_tips`의 게시물별 고유 `sender_id` 수다. 프로필 후원(post_id 없음)은 제외하고 동일 회원의 반복 후원·멱등 재시도는 한 명으로 집계한다. 후원자 ID/개인정보는 공개 게시물 응답에 포함하지 않는다. 게시물 후원 성공 응답도 이 수치를 반환하며 공통 BeanModel에서 카드/상세/갤러리에 공유한다. 기존 권한·게시물 소유자 검사·콩 원장은 유지한다.

프론트는 동전 아이콘+인원수, 게시물 제목이 있는 전용 입력/확인/완료 화면을 사용한다. 후원 유입 충전 완료는 해당 게시물 후원으로 복귀한다. 배포 시 API/프론트와 `20261026090000_post_supporters` 복합 인덱스 마이그레이션을 함께 적용해야 한다. 2026-10-26 social-tips-20261026 릴리스로 운영 반영.

### 게시물 후원 설정 (2026-10-26)

게시물/스튜디오 콘텐츠의 `tipsEnabled`는 `postings.allow_tips`다. 작성·수정은 boolean 값을 받고 생략 시 기존값(신규 true)을 보존한다. 공개 범위와 별개로 전체공개도 후원 가능하다. 꺼진 글의 신규 후원은 게시물 행 잠금 후409 POST_TIPS_DISABLED로 거절하며 잔액과 원장을 변경하지 않는다. 성공한 동일 요청 재시도는 기존 응답을 반환한다. 본인 후원은 기존대로 금지. 변경은 콘텐츠 감사이력에 포함한다. migration20261026110000_post_tip_setting 필요.

### 팔로워·팔로잉 공개 설정 (2026-10-26)

`PUT me/settings` privacy의 `showFollowers`와 `showFollowing`은 각각 목록·숫자 공개를 제어한다. 기존 클라이언트가 showFollowers를 생략하면 저장된 값을 유지한다. 기본은 둘 다 공개. bootstrap/publicProfile의 followersPublic/followingPublic로 공통 프로필 자물쇠를 표시하고, 타인에게 비공개 팔로워 수는 빈 문자열·followerCount 없음으로 반환한다. 소유자는 API로 자기 수·목록을 조회할 수 있으나 타인은 비공개 목록403. 새 DB migration은 없다. 검증 tests/platform-connections.test.cjs.


### 후원 대상·출금 출처 표시 (2026-10-26, 운영 배포 완료)

- `BeanTip.post_title_snapshot` nullable TEXT를 추가한다. 신규 게시물 후원은 같은 원장 트랜잭션에서 잠근 게시물의 제목을 저장한다. 기존 후원의 제목이나 원장 사유를 소급해서 덮어쓰지 않는다.
- 후원 응답·보낸/받은 후원·관리자 목록: `sourceType=post|profile`, `postTitle`, `postTitleSource=snapshot|current|unavailable|null`, `postAvailable`. 당시 제목이 없으면 현재 제목임을 표시하고, 삭제/비공개 글은 연결을 제공하지 않는다. 삭제 뒤에도 당시 제목·post_id와 출금 배정은 보존된다. 이 표시는 게시물 열람 권한을 부여하지 않는다.
- 지갑 `entries[].movement.tip`은 본인과 연결된 후원의 동일한 정보다. 신규 이동 사유는 게시물 후원/프로필 후원으로 기록하며 과거 원장 reason은 보존한다.
- 스튜디오 `receivedByType`은 유형별 전체 건수와 일반/프로모션 수량. 관리자 `summary.tipSourceGroups`는 유형별 live/test/promotion 수량이다. 기존 총액과 동일 원천을 분리 표시하며 충전과 후원을 중복 합산하지 않는다.
- 스튜디오/콘솔 `payouts[].sources`의 `postQuantity/profileQuantity/unattributedQuantity`는 해당 출금의 실제 lot 배정 수량이다. 한 후원 중 일부만 출금한 경우 배정된 양만 센다. 출처가 없는 잔여량은 확인 필요로 표시하고 프로필 후원으로 추정하지 않는다. 수수료는 출금 자체의 저장된 금액만 사용한다.
- 근거: `src/platform/bean-attribution.ts`, `beans.service.ts`, `tests/platform-beans.test.cjs`. 새 migration `20261026120000_tip_attribution`을 DB 백업 후 운영에 적용했고 API/프론트/별도 관리자를 `tip-attribution-20261026`으로 함께 반영했다. 실제 운영 후원·출금 이력은 없으므로 금융 종단 검증은 격리 DB·공급사 대역 결과와 구분한다. [운영 배포 증거](../../crefans_front/docs/audit/tip-attribution-deployment-20261026.json).

### 프로모션 후원 수익 출금 (2026-10-26)

- `policy.promotionCashWithdrawal=false`는 직접 지급받은 잔액의 출금 제한을 유지한다. `earnedPromotionCashWithdrawal=true`, `withdrawableBuckets=[earned-paid,earned-promotion]`이 후원 수익 정책이다. 기존 단수 `withdrawableBucket`은 v1 호환 기본값이며 전체 허용 목록이 아니다.
- 최소1,000콩·가치100원·수수료20%·PIN/본인계좌·수요일 지급·BETA/BANK 비활성 가드 유지. 일반콩을 포함한 출금만 PG운영키/원결제 재확인 필요. 프로모션 전용 출금은 PG 승인으로 위장하지 않는다.
- 기존 `reserved-paid`는 호환되는 공동 출금예약 계정이다. allocation과 lot 원종류를 보존하여 관리자/은행 반려 때 일반/프로모션 잔액에 각각 복원한다. DB 스키마/기존 이력 변경 없음.
- payout `funding:{paidQuantity,promotionQuantity,unknownQuantity}` 및 admin `summary.payoutFundingGroups`(environment/status/source/quantity/gross/fee/net)가 재원을 구분한다. 회사 부담 프로모션 실지급과 차감액을 PG충전 매출에 합산하지 않는다. 합계 금액은 저장된 출금 금액에 기반하며 회계·세무 처리 확정을 의미하지 않는다.
- 근거 확인일2026-10-26: [Prisma v6 트랜잭션](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions)의 원자적 커밋/롤백 및 멱등성, [OWASP Transaction Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html)의 서버 권한검사·실행 직전 검증·일회성 인증을 적용한다. 최신 v8 문서는 본 프로젝트 v6에 적용하지 않았다. 지급 범위는 사용자 사업 결정이며 위 문서가 이를 법적으로 승인하는 근거는 아니다.

## 운영자·메뉴 권한 (2026-10-28)

- 모든 `/admin/*` 경로는 `@Permit`로 메뉴·동작을 선언하고 `PlatformAdminGuard`가 매 요청 확인한다. 선언 없는 경로는 기본 거부(OWASP Authorization Cheat Sheet: deny by default, 모든 요청 검증, 최소 권한; 2026-10-28 확인).
- 메뉴와 실제 존재하는 동작만 부여할 수 있다: 대시보드(조회), 회원·크리에이터(조회·수정), 콘텐츠·신고(조회·생성·수정), 매출·정산(조회·생성=입금 대사), 콩 후원·출금(조회·생성=프로모션 지급·입금 대사, 수정=출금 승인·반려), 고객지원(조회·생성·수정), 운영 설정(조회·수정), 운영 로그(조회). 현재 광고상품·초대 회원·예약 핸들 메뉴에는 삭제 동작도 제공한다(2026-11-03 현행화). 다른 동작은 조회 권한이 있어야 줄 수 있다.
- SUPER_ADMIN은 전체 권한. 운영자·권한 관리와 광고 메일 등록은 SUPER_ADMIN 전용이며 위임하지 않는다(권한 상승 방지). 사용자 결정(2026-10-28): 금융 실행(출금 승인·지급·정책 변경)도 권한표로 위임 허용.
- `admins.permissions`가 null인 기존 ADMIN/MODERATOR는 이전 역할 범위를 그대로 쓴다. 신규 부운영자는 role=ADMIN + permissions JSON.
- 임시 비밀번호(`must_change_password`) 상태에서는 me·me/profile 조회·me/password 외 모든 관리자 경로가 403 PASSWORD_CHANGE_REQUIRED.
- 운영자 계정 분리(2026-10-28 사용자 지시): 운영 콘솔 계정·비밀번호·전화번호는 `admins`, 세션은 `admin_sessions`에 둔다. `/admin/*`는 운영자 세션 쿠키만 인정하고 회원 세션(access_token)은 무시한다. 운영자 비밀번호로 팬 로그인 불가, 회원 비밀번호로 콘솔 로그인 불가. `user_sub`는 감사 이력용 운영자 식별자로만 남는다(기존 운영자는 이전 회원 ID 값을 유지해 과거 이력과 연결).
- 마이그레이션 `20261028150000_admin_accounts`: 기존 운영자는 연결돼 있던 회원의 비밀번호 해시·전화번호를 한 번 복사해 같은 비밀번호로 계속 로그인한다(평문 미취급). 콘솔 전용으로 만들어졌던 `op_` 회원 행만 삭제하고 실제 팬·크리에이터 회원은 그대로 둔다.


## 광고상품 관리 (2026-10-29, 로컬 구현·운영 미배포)

모든 경로는 `/api/v1` 접두어와 기존 공통 응답을 사용한다. 실제 주문 생성·결제·매출 API는 준비중이다. 구매내역 조회·수동 사용 API는 2026-11-03 절을 따른다.

| Method | Path | 계약 |
| --- | --- | --- |
| GET | /studio/advertising/products | 회원 세션 및 크리에이터 등록 필수. visible=true/deleted_at=null, 정렬 순서·ID순 최대100개. 판매중지 상품도 안내 조회 가능 |
| GET | /admin/advertising/products | advertising.view. page(1부터)/deleted(true·false),20개 페이지와 total/page. 삭제 상품 별도 조회 |
| POST | /admin/advertising/products | advertising.create. name/description/terms/placement/amount/durationDays/visible/onSale/sortOrder, 선택 comparisonAmount/comparisonBasis, 판매 허용 시 terms 필수 |
| PUT | /admin/advertising/products/:id | advertising.update. 동일 필드와 expectedVersion 필수, 충돌409·없는/삭제상품404 |
| DELETE | /admin/advertising/products/:id | advertising.delete. expectedVersion 확인, deleted_at 및 숨김/판매중지, 반복 삭제 멱등. 물리 삭제 없음 |
| GET | /admin/invites | invites.view. page/status(active·used·revoked)/search(이메일·메모), 20개 페이지. 초대별 개별 조건(terms)·가입 회원 ID |
| POST | /admin/invites | invites.create. email/memo와 개별 조건(platformFeeBps·settlementHoldDays·beanWithdrawalFeeBps·minimumWithdrawalKrw, null=기본값). 조건이 있으면 settings.update와 confirmation '정책 변경' 필요. 가입 회원 이메일·중복 409, 취소된 이메일은 같은 행 복구. 탈퇴(본인·콘솔 삭제)한 회원의 이메일은 다시 초대 가능(2026-10-31): 사용 완료 초대를 새 초대로 재발급(`admin.signup_invite_reissued`)하고, 30일 파기 전이면 탈퇴 회원의 이메일·본인확인 중복값만 즉시 해제(`member.email_released`) |
| PUT | /admin/invites/:id | invites.update. memo·개별 조건과 expectedVersion. 조건 변경 시 settings.update·확인 문구. 가입 완료·취소 초대 409 |
| DELETE | /admin/invites/:id | invites.delete. expectedVersion 확인 후 revoked_at 기록(이 이메일은 다시 가입 코드 불가). 가입 완료 초대는 409 |
| POST | /admin/posts/:id/moderation | content.update. hidden(true/false)·reason 필수. 숨긴 게시물은 작성자 외 피드·프로필·상세·댓글·반응·미디어·게시물 후원에서 제외, 스튜디오에는 hiddenByOperator 표시. moderation_actions에 기록. publicReason(당사자에게 보일 사유, 500자) 필수(2026-10-30 D11): 당사자에게 앱 알림(type moderation, 목록 분류 "운영 안내")과 메일 큐(member_notices)로 공개 사유를 알림. reason은 내부 기록 |
| POST | /admin/posts/:id/review | content.update. 베타 사후 검수 완료 표시(reviewed_at). 작성자가 수정하면 미검수로 복귀, 숨김도 검수로 간주. 목록은 GET /admin/posts?review=pending |
| POST | /admin/posts/:id/visibility | content.update. `{public:boolean, reason}` 사유 필수(공백만 400). 크리에이터 미공개 상태를 운영자가 켜고 끈다. 작성자 알림 없음. 운영자 숨김과 별개 |
| GET | /admin/posts/:id/moderation | content.view. 게시물 조치·공개 전환 이력(최신 100건). 항목 action·reason(크리에이터 본인 전환은 null)·publicReason·actorType(admin/creator)·actorId·actorName(운영자 이름 또는 크리에이터 활동명)·adminName(호환)·createdAt |
| POST | /admin/comments/:id/moderation | content.update. hidden·reason 필수. 숨긴 댓글은 모든 목록에서 제외(숨긴 최상위 댓글의 답글 포함)·게시물 댓글 수 감소, 해제 시 복구. moderation_actions(target_type COMMENT) 기록. publicReason(당사자에게 보일 사유, 500자) 필수(2026-10-30 D11): 당사자에게 앱 알림(type moderation, 목록 분류 "운영 안내")과 메일 큐(member_notices)로 공개 사유를 알림. reason은 내부 기록 |
| GET | /admin/comments/:id/moderation | content.view. 댓글 조치 이력(최신 100건) |
| POST | /admin/members/:id/suspension | members.update. suspended·days(7/30/null=무기한)·reason. 제한 시 세션 삭제, 기간 중 로그인 403 ACCOUNT_SUSPENDED(비밀번호 일치 후에만 안내), 토큰 검증·갱신도 거부. 기간 경과 시 자동 해제. publicReason(당사자에게 보일 사유, 500자) 필수(2026-10-30 D11): 당사자에게 앱 알림(type moderation, 목록 분류 "운영 안내")과 메일 큐(member_notices)로 공개 사유를 알림. reason은 내부 기록 |
| GET | /admin/referrals | referrals.view. 스위치 상태, 상태별 집계, 추천인·초대받은 회원(활동명·이메일)·보상 상태(pending/qualified/granted/clawed_back/capped/forfeited)·수량·확정 예정일 |
| PUT | /admin/referrals/settings | referrals.update. enabled(boolean) 필수, platform_settings referral.enabled 저장, 감사 기록 admin.referral_settings_updated. 기본 꺼짐 |
| POST | /admin/referrals/:id/revoke | referrals.update. reason(500자) 필수. 첫 결제 전·확정 대기는 보상 제외(forfeited), 지급 완료는 쓰지 않은 프로모션콩 회수(clawed_back, 쓴 몫은 회사 부담). 사유·운영자는 초대 행(revoke_reason·revoked_by), 감사 기록 admin.referral_revoked. 그 밖의 상태 409 REFERRAL_NOT_REVOCABLE (2026-11-02) |
| POST | /admin/members/:id/referral | referrals.create. 팬·크리에이터 구분 없이 회원당 초대 링크 1개(이미 있으면 같은 코드). 스위치가 꺼져 있으면 가입에 쓰이지 않음 |
| GET | /admin/members/:id/suspension | members.view. 회원 이용 제한 이력 |
| GET | /admin/members/:id/ai-credits | members.view. 2026-11-24 회원(크리에이터 여부 무관)에게 보낸 AI 사진 이용권 최근 50건(수량·회수량·내부 사유·회원 메시지·처리 운영자)과 현재 보상 이용권 잔액(ai_heart_wallets.credits) |
| POST | /admin/members/:id/ai-credits | members.update. quantity(0.5장 단위 0.5~100)·reason(내부 사유 5~200자, 회원 비노출)·memberMessage(선택 100자)·requestId(중복 제출 방지). 보상 이용권 잔액에 더해 회원 ‘○장 보유’에 바로 반영되며 유료 상점 원장(ai_shop_orders)·환불·정산과 무관. 회원 알림(type ai_credit, ‘AI 이용권’, /studio/content/new)과 감사(admin.ai_credits_granted, 사유는 해시)를 한 트랜잭션에 남김. 같은 requestId는 한 번만 지급(duplicate:true), 다른 대상·수량·운영자면 409 REQUEST_REUSED |
| POST | /admin/members/:id/ai-credits/:grantId/revoke | members.update. reason 5~200자. 지급 1건당 1회, 현재 보상 이용권 안에서 지급 수량까지만 회수(이미 쓴 만큼 회수 불가, 없으면 409 NOTHING_TO_REVOKE). 감사 admin.ai_credits_revoked |
| POST | /admin/members/:id/erase | SUPER_ADMIN 전용 회원 즉시 삭제(2026-10-30). reason(내부, 500자)·confirmEmail(회원 이메일, 대소문자 무시) 필수, 불일치 400 CONFIRMATION_MISMATCH. 탈퇴 전 회원은 회원 탈퇴와 같은 검사(자동 갱신 구독·남은 콩·진행 중 콩 충전·출금·남은 수익·진행 중 출금·판매 중 멤버십·남은 구독 기간·미수금, 409)를 통과해야 함. 통과하면 30일 유예 없이 `purgeMember`로 즉시 파기(이메일·이름·프로필·게시물·본인확인 값·세션, 이메일이 `withdrawn-<id>@deleted.invalid`가 되어 같은 이메일 재초대·재가입 가능). 결제·정산·주문 기록은 회원 번호로 보관, 댓글·메시지는 '탈퇴한 사용자'. 이미 파기됨 409 MEMBER_ALREADY_PURGED. moderation_actions(member.erased)·감사 로그(admin.member_erased, member.purged) 기록, 당사자 알림 없음 |
| GET | /admin/members/:id/terms | members.view. 회원 개별 수수료·출금 조건(terms, null=기본값)·version·플랫폼 기본값(defaults)·변경 이력(history, 최신 100건) |
| PUT | /admin/members/:id/terms | members.update + settings.update, confirmation '정책 변경', expectedVersion, reason(필수). 이후 신규 구독 결제·출금 신청부터 적용, 기존 결제·진행 중 정기결제 조건 유지. 저장마다 creator_financial_term_changes 이력 1행 |

AdProduct 응답: id/name/description/terms/placement/amount/durationDays/visible/onSale/sortOrder/version/deletedAt/createdAt/updatedAt. placement는 featured_creator, amount는 VAT 포함 원 단위 정수100~10,000,000, durationDays는1~365 정수, sortOrder는-100,000~100,000 정수. 문자열 제한은 name100/description3000/terms5000자. 가격·기간은 관리자 입력이며 실제 운영 시드 없음. 변경 감사와 상품 쓰기는 같은 트랜잭션이고 행 잠금+version으로 동시 수정 충돌을 거절한다. PG 구매/노출 적용 정책 선택 대기.

### 2026-10-30 보낸 후원 sourceType 필터 (운영 반영: bean-tip-filter-20261030)

`GET /api/v1/beans/tips?sourceType=post` 또는 `sourceType=profile`로 후원 구분을 선택한다. 생략하면 전체이며 다른 문자열·배열·객체는400 `INVALID_HISTORY_FILTER`다. 본인 sender_id·기간·q 조건에 AND로 결합하고, `post_id`의 유무로 구분하여 정렬·20개 페이지네이션 전에 적용한다. `total`도 같은 조건을 사용하며 삭제된 게시물의 후원도 게시물 후원으로 유지한다. 아바타·핸들·인증 표시 필드는 기존 응답 그대로. 신규 DB/금융 정책 변경 없음.

운영 배포 및 검증 증거는 프론트 `.local/bean-tip-filter-deploy-20261030/verification.json`과 양쪽 `PROGRESS.md`의 같은 릴리스 항목에 기록한다. 운영 브라우저 확인은 목업 자료와 비로그인 접근 제한이며, 본인 범위의 실제 API 필터는 격리 DB/E2E로 검증했다.

### 활동 분야 순서·아이콘 (2026-10-31)

기존 CreatorCategory.sort_order/icon 컬럼을 사용한다. 신규 migration 없이 운영자 순서를 bootstrap·스튜디오 분야 선택 목록에 일관되게 적용한다. bootstrap.data.categoryIcons는 분야 이름→아이콘 URL/null 사전이며 미사용 분야의 기존 프로필 태그도 표시할 수 있다. 목업의 라이프스타일·뷰티·코스프레·피트니스·음악·여행·게임·아트·일상은 기존 기본 이미지를 제공하며 업로드한 이미지가 우선한다. ‘목업 순서로 정렬’은 현재 등록된 분야만 재배치하고 새로운 운영 데이터를 생성하지 않는다.

업로드는 운영자 수정 권한·기존 Origin 검사·10분 30회 제한을 적용한다. 저장 모드는 icon에 local:/s3: UUID로 기록하고 기존 비공개 S3 저장소를 재사용한다. 공개 조회는 해당 분야에 연결된 현재 아이콘만 허용하며 회원 미디어의 접근 권한을 변경하지 않는다. 외부 URL·SVG·움직이는 이미지 업로드는 받지 않는다. 실패한 업로드와 교체된 파일을 정리하며 정리 실패는 서버 로그에 파일 ID로 남긴다. 프로세스 중단으로 남은 비참조 파일의 자동 스캔 복구는 이번 범위에 포함하지 않았다.

근거: [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html), 2026-10-31 확인. 확장자·실제 형식·용량·권한을 함께 검사하고 애플리케이션 생성 파일명과 이미지 재인코딩을 적용한다. PNG/JPG/WebP 2MiB·128px 출력은 작은 칩 아이콘 용도에 맞춘 구현 기준이다. 검증 증거는 각 리포 `.local/category-management-20261031/`에 저장하며 대역 S3 검증과 운영 실업로드를 구분한다.

- 2026-11-02: `/studio/finance`의 `creatorTerms`는 개별 조건이 없어도 현재 DB 기본값을 반영한 적용 조건을 반환한다. 멤버십 예상 수익은 `platformFeeBps` 기준이며 기존 주문·구독의 공제율 스냅샷은 변경하지 않는다.

### 프로모션 100콩 이벤트 즉시 받기 (2026-11-03 개정)
사용자 확정 정책: 전체 회원에게 계정당1회100콩. 명단·13명 상한을 제거했다. 활성·미탈퇴·미정지·이메일 인증 계정과 `BEAN_LEDGER_ENABLED=true`를 검사한다. 신규 이벤트 지급분만 수령 시점+30일(720시간)에 만료하며 기존 충전·일반 프로모션·친구초대 지급분의 유효기간(지급 당시 기준)은 유지한다.
회사→회원 지갑 잠금 후 수령 여부와 계정 상태를 재검사한다. 서버 고정 수량과 `event:promotion-beans-v1:`+회원ID SHA256 고유 키, actor `system:event:promotion-beans-v1`는 유지한다. 회사 재고·잔액·원장·로트·감사·outbox는 같은 트랜잭션이다. 재고부족·동결·저장실패 시 전체 취소. 수동 지급 일한도와 분리하며 별도 이벤트 인원 상한은 없다.
GET/POST는 `claimedAt`, 원본 promotion 로트의 `expiresAt`을 ISO로 반환한다. 재시도는 원래 기록을 반환하고 기한을 늘리거나 사용/만료 후 다시 지급하지 않는다. 명단 설정 두 키는 폐기했으며 남은 환경값도 사용하지 않는다. 프로모션은 만료가 이른 로트부터 쓰고, 후원받은 earned-promotion은 원본 만료일을 승계하지 않는다. 만료 작업은 미사용 이벤트 잔액만 회수하며 기존 콩·이미 후원한 수익을 만료시키지 않는다. 소멸 알림은 실제 만료일을 사용한다. 신규 migration 없음.
검증: `tests/platform-event-claim.test.cjs`(격리 MySQL:30일 경계·미사용잔액·기존지급/후원수익·동시수령·13명초과·원자성), `platform-openapi.test.cjs`(인증 대역 HTTP). 실제 운영 지급·PG·은행·메일 검증과 구분한다. 배포 증거/잔여 경계는 PROGRESS.md를 따른다. 근거 확인2026-11-03: [OWASP 업무 검증](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html), [Prisma6 트랜잭션](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions). 30일·전체회원은 법정 기준이 아닌 사용자 확정 이벤트 정책이다.

### 원년멤버 배지 받기 (2026-11-03 개정)
전체 활성·미탈퇴·미정지·이메일 인증 회원이 계정당1회 수령한다. 명단과16명 상한을 제거했으며 조회나 가입만으로 지급하지 않는다. 회원 행 잠금과 ReadCommitted 트랜잭션 안에서 재검사·기록·감사를 원자적으로 처리한다. 이전 migration의 campaign 잠금용 행은 이력으로 보존하되 더 이상 사용하지 않는다. 콩 재고·금융 원장과 독립적이며 배지에는30일 만료가 없다.
`founding_badge_claimed_at`과 `founding_badge_visible`에 기록한다. 숨김 이후 재수령 요청이 표시 설정을 강제로 켜지 않는다. 공개 isFoundingMember는 활성·미탈퇴·실제수령·visible일 때만 true이며 isVerified와 독립적이다. 수령 후 본인 표시 여부만 변경할 수 있다.
검증: `tests/platform-founding-badge.test.cjs`(실제 로컬 MySQL:18명 수령·동시 클릭·표시설정·감사롤백)와 `platform-openapi.test.cjs`. 실회원 지급과 브라우저 API대역 검증을 구분하며 최신 결과는 PROGRESS.md에 기록한다.

## 예약 핸들 관리 (2026-11-03, 구현 후 운영 배포 별도)

콘솔 `/console/reserved-handles`에서 정확 일치하는 핸들을 관리한다. 사용자 결정에 따라 기존 제안 62개와 허용되는 밑줄 제거 변형을 중복 제거한 103개를 초기 `reserved` 상태로 등록한다. 마이그레이션 `20261103010000_reserved_handles`가 원본 목록이며 현재 형식에서 불가능한 점·하이픈 변형은 포함하지 않는다. 전체 접두사·부분 일치·정규식 차단은 없다.

| Method | 경로 | 권한·계약 |
| --- | --- | --- |
| GET | /admin/reserved-handles | reserved-handles.view. page/search/status(candidate·reserved·deleted), 20개씩. 상태 미지정은 삭제 제외. 사용 중·이전 핸들 보호·사용자 없음만 표시하며 회원 이메일은 반환하지 않는다. |
| POST | /admin/reserved-handles | reserved-handles.create. handle/status/reason 필수. 소문자 정규화·3~24자 영문 소문자/숫자/밑줄. 삭제 상태 포함 중복409. |
| PUT | /admin/reserved-handles/:id | reserved-handles.update. handle/status/reason/expectedVersion 필수. 후보 전환으로 예약 해제, 삭제 항목 복구도 가능. 버전 충돌409. |
| DELETE | /admin/reserved-handles/:id | reserved-handles.delete. expectedVersion/reason/confirmation(현재 핸들 정확히 입력). 소프트 삭제·이력 보존. |
| GET | /admin/reserved-handles/:id/history | reserved-handles.view. 버전 내림차순, 20개 페이지. 전후 핸들/상태·사유·처리자 ID/이름·시각. |

- 후보(`candidate`)는 신규 취득을 차단하지 않는다. 예약(`reserved`)만 신규 취득 차단, 삭제(`deleted`)는 예약 차단 해제다. 기존 현재 보유자는 그대로 유지하고 본인 핸들 유지·다른 프로필 정보 수정이 가능하다. 이미 사용 중이라는 표시를 공식 계정 인증으로 해석하지 않는다.
- 이전에 사용한 핸들 `retired_handles`는 별도 보호다. 운영 예약 해제/삭제로 이전 주소를 다른 사람에게 열지 않는다. 현재 보유자가 예약 핸들을 떠난 뒤 다시 취득하는 경우에는 운영 예약이 적용된다.
- 회원 가입은 사용자가 핸들을 지정하지 않고 난수로 생성한다. 생성 시에도 운영 예약·사용 중·이전 핸들을 피한다. 팬 프로필 중복 확인과 직접 저장, 스튜디오 현재 핸들 동기화는 같은 규칙을 사용한다. 중복 확인은 예약이 아니므로 저장 시 다시 검사한다.
- 예약 테이블에 행이 없는 이름도 경쟁할 수 있어, `platform_settings`의 고정 `handles.policy` 행을 먼저 잠근 뒤 예약 변경·가입 핸들 생성·프로필 저장·스튜디오 동기화를 직렬 처리한다. 가입의 이메일 proof 등 일반 조회보다 먼저 잠가 오래된 트랜잭션 스냅샷을 사용하지 않는다. 잠금 행이 없으면503으로 실패하고 예약 검사를 건너뛰지 않는다.
- 새 테이블 `reserved_handles`·`reserved_handle_changes`; 변경과 버전·변경 이력·`admin.reserved_handle_changed` 감사를 같은 트랜잭션에 저장한다. 삭제 후에도 이력을 보존한다. 감사 원장에는 사유/핸들 원문을 추가하지 않고 해시·전후 상태·버전·처리자만 기록한다. 초기103개는 변경 이력에서 초기 예약으로 구분한다.
- 기존 운영자에게 새 권한을 자동 부여하지 않는다. 최고관리자는 기존 규칙대로 전체 권한, 부운영자는 운영자·권한에서 메뉴별 입장/생성/수정/삭제를 지정한다. 서버의 세션·Origin·OTP·`@Permit` 검사를 유지한다.
- 2026-11-03 확인: [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)의 기본 거부·매 요청 서버 권한 검증, [Input Validation Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)의 서버 허용 형식 검증을 적용했다. 예약할 이름과 기존 보유자 유지 범위는 사용자 결정이다.
- 검증: `tests/platform-reserved-handles.test.cjs`, 기존 `tests/platform-handle-unify.test.cjs`, `tests/platform-openapi.test.cjs`. 콘솔 `e2e/reserved-handles.spec.ts`는 실제 로컬 격리 API·DB를 사용한다. 운영 배포 시 DB 백업→마이그레이션→API/worker→콘솔 순서가 필요하며 현재 운영 반영 여부는 PROGRESS.md를 따른다.

### 광고상품 비교가격 (2026-11-03)
- `AdProduct`는 `comparisonAmount`(null 또는 VAT 포함 정수), `comparisonBasis`(빈 문자열 또는200자 이내 비교 근거), `discountPercent`(null 또는 내림 계산값)를 반환한다. 기준가는 결제금액 초과·1천만원 이하여야 하고 비교 설명이 필수다. 입력 두 필드 생략은 이전 클라이언트 호환을 위해 기존 값을 보존하며, null/빈 문자열 쌍으로 명시하면 제거한다. 금액 변경 후에도 보존된 기준가가 더 커야 한다. 버전 잠금·권한·감사 이력은 유지한다.
- 기간2배 상품은 별도 상품ID와 최종 노출기간2/6/14/60일을 사용한다. 승인 금액3,900/11,700/27,300/117,000원, 기준가는 일반1/3/7/30일 상품을2회 이용한 값이며50% 할인. 일반 상품과 기존 이력의 기간은 변경하지 않는다. 실제 광고 주문·결제·노출 개시 기능은 아직 없고 UI도 준비 상태다.
- 추가형 migration `20261103180000_ad_product_comparison_price`는 기존 상품 비교값을 null/빈문자열로 유지한다. 상품 데이터는 승인된 운영 콘솔 등록으로 별도 추가하며 migration/seed로 임의 생성하지 않는다. 검증: `tests/advertising-price.test.cjs`, `tests/platform-advertising.test.cjs`.

## 광고 구매내역·수동 사용 (2026-11-03)
이 절은 과거의 광고기간 미구현 설명을 대체한다. 실제 결제/주문 생성은 미구현·준비중으로 유지한다. 사용자 승인으로 `AdPurchase`는 구매 당시 이름/조건/가격/기간을 보존하고 구매만으로 시작하지 않는다. 결제 연결 전 운영용 주문을 임의 생성하지 않는다.
- `GET /api/v1/studio/advertising/orders`: 본인 구매내역, 결제상태와 ready/active/completed 사용상태, startsAt/endsAt/blockedUntil.
- `POST /api/v1/studio/advertising/orders/:id/use`: 활성 크리에이터 본인의 paid 주문만 사용. 동일주문 재시도는 최초기간 반환, 다른 주문 사용중이면409. creator행잠금으로 동시성 보장. 서버 사용시각부터 구매기간×24시간, 만료는 조회시 판정하며 다른 상품은 그 이후 사용 가능.
- 기존 Creator.promoted 수동설정은 유지하고 ad_promoted_until 별도 저장. 개인정보/가격/결제/환불 정책 변경 없음. 이미 노출중인 수동홍보는 유료 주문으로 취급하지 않는다.
- https://cheatsheetseries.owasp.org/Authorization_Cheat_Sheet.html 및 https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions (2026-11-03 확인): 요청마다 소유권/권한 검사와 트랜잭션/멱등 설계 근거. 실제 구현은 구매기간 정책을 사용자 확정대로 적용.

| Method | Path | 계약 |
| --- | --- | --- |
| GET | /studio/advertising/orders | 본인 크리에이터 구매내역·사용상태·다른 광고 종료일. 실제 결제 준비중 |
| POST | /studio/advertising/orders/:id/use | 본인 paid/활성creator만, creator잠금·동일주문멱등·다른 광고 사용중409, 사용시점부터 구매기간 적용 |

## 구독 자동 갱신 재개 (2026-11-05)

`POST /api/v1/subscriptions/:id/resume`는 `renewAt`(화면의 YYYY-MM-DD), `price`, `paymentTerms`(현재 2026-11-02.1)를 받는다. 회원·구독 잠금 안에서 소유권, 활성 회원, 남은 이용기간, 기존 금액/날짜, 활성 상품/크리에이터, 기존 가입 snapshot, 사용 가능한 기본 카드를 검사한다. 결제/환불 처리 중에는 거절한다. 성공하면 `auto_renew=true`, `status=ONGOING`, `next_billing_date=ended_at`과 기본 카드만 연결하고 실패 횟수를 초기화한다. 기존 시작/종료 시각·금액·가입 snapshot은 유지하고 주문 생성·PG 승인·원장 생성은 하지 않는다. 이미 재개된 동일 요청은 동의/운영 이벤트를 중복 생성하지 않는다. 다음 결제일의 기존 갱신 worker가 청구한다.

동의는 `member_consents`에 금액·다음 결제 시각·purpose=subscription-resume와 함께 기록하고 `subscription.resumed` 운영 이벤트를 남긴다. 한 달 단건 결제도 아직 이용기간이 남았다면 이 명시적 동의와 기본 카드 검사 후 정기결제로 전환할 수 있다. 만료/환불로 종료된 구독은 새 가입이 필요하다. 카드 교체 자체가 해지를 취소하는 것은 아니다.

사용자 확정 정책: “해지 취소 후 다음 결제일부터 자동 갱신 재개, 즉시 결제 없음”. 2026-11-05 공식 문서 확인: [Stripe 기간 종료 전 해지 취소](https://docs.stripe.com/billing/subscriptions/cancel)는 남은 유료 기간의 취소 예약 복원을 설명한다. [Toss 자동결제 연동](https://docs.tosspayments.com/guides/v2/billing/integration-api)은 가맹점이 청구 시점을 관리하므로 이번 재개 API에서는 승인 API를 호출하지 않는다. Stripe는 동작 설계 참고이며 실제 결제 공급사는 Toss다.

검증: `tests/platform-payment-lifecycle.test.cjs`의 재개·동의·소유권·만료·중복·카드 오류·기존 조건 유지·예정일 1회 청구, `tests/platform-openapi.test.cjs`의 인증/라우트 계약. 로컬 E2E DB·PG 대역이며 실제 회원이나 실결제 변경은 하지 않았다.

### 게시물 삭제 직접 입력 확인 (2026-11-07)

`POST /studio/content/:id/delete`는 `{confirmation: string}`을 받는다. 소유자가 아니거나 이미 삭제된 글은 404 POST_NOT_FOUND, 현재 제목과 다르거나 누락·다른 자료형은 400 CONFIRMATION_REQUIRED다. 공백 제거·대소문자 보정을 하지 않는다. 제목 편집과 같은 게시물 행 잠금을 잡고 현재 제목을 검사하므로 확인 화면을 연 뒤 제목이 바뀌면 다시 목록에서 확인해야 한다. 실패 시 삭제와 운영 이벤트 모두 생성하지 않는다. 기존 soft delete·권한·운영 기록을 보존하며 DB migration은 없다.

근거: [OWASP Input Validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html), 2026-11-07 확인. 클라이언트 확인만으로 동작을 확정하지 않고 서버에서도 입력 의미와 권한을 별도로 검사하는 규칙을 적용했다. 프론트 공통 TypedConfirmDialog와 콘솔의 직접 입력 패턴을 재사용한다. 검증: `tests/platform-operations-events.test.cjs`의 현재 제목·오입력·소유권·동시 삭제·이벤트 롤백, `tests/platform-openapi.test.cjs`의 요청 계약.

## 게시물 미공개 (2026-11-07)

- 사용자 결정: 미공개 범위는 작성자만. 운영자 숨김(`hidden_at`)과 별도 상태이며 둘 중 하나라도 켜져 있으면 작성자 외에는 보이지 않는다. 크리에이터는 운영 숨김을 해제할 수 없다. 운영자는 콘솔에서 미공개도 켜고 끈다(사유 필수, 크리에이터 알림 없음). 처리 이력은 콘솔에서만 보인다.
- 데이터: 기존 `postings.is_public`(기본 true)을 재사용한다. 신규 플랫폼 코드는 이미 `is_public=false`를 비공개로 취급하고 있었고(access·피드·프로필 목록·미디어·공유 이미지·조회수), 스튜디오 저장(`POST /studio/content`)은 이 칸을 쓰지 않는다. 레거시 런타임의 "링크로만 접근" 의미는 신규 런타임에서 쓰이지 않는다. 이력은 `moderation_actions`(target_type POST, action `post.unpublished`/`post.republished`, `actor_type` ADMIN/CREATOR, 크리에이터면 `admin_id`에 회원 ID, reason 빈 값)와 `platform_audit_logs`(`admin.post_unpublished`·`creator.post_republished` 등)를 같은 트랜잭션으로 기록한다.
- 마이그레이션 `20261107120000_post_visibility`: `moderation_actions.actor_type VARCHAR(20) NOT NULL DEFAULT 'ADMIN'` 추가만. 기존 행은 ADMIN. 롤백 시 이전 API 이미지는 이 칸을 무시하므로 그대로 동작하며(삽입은 기본값), 칸 삭제는 크리에이터 이력 구분이 사라지므로 하지 않는다.
- 작성자 외 차단 경로: 상세 `GET /posts/:id`(404, 작성자는 200), 피드 `/bootstrap`·`/posts`·작성자별 `/posts?creatorId=`(작성자 본인 프로필 목록 포함 제외), 저장·좋아요 컬렉션, 프로필 `postCount`, 댓글 목록·페이지·작성·수정·삭제·멘션 후보, 좋아요·저장, 게시물 콩 후원(403 POST_ACCESS_REQUIRED), 미디어 GET/HEAD/Range·CDN edge 승인(공용 파일이라도 제한 링크 하나로 거부), 공유 이미지(대체 이미지로 302), 조회수 기록, 팔로워 새 게시물 알림(미공개 중 발행되면 `notify_pending`으로 보류하고 다시 공개되면 워커가 1회 발송), 후원 내역 `postAvailable`. 검색은 크리에이터만 대상이고 사이트맵에는 게시물이 없다. 기존 알림 링크는 상세 404로 막힌다. 멤버십 구독자도 같은 규칙.
- 미차단(의도): 신고 접수는 게시물 존재만 확인한다. 운영 콘솔 목록·스튜디오는 상태를 보여 준다.
- 검증: `tests/platform-post-visibility.test.cjs`(격리 e2e DB, `--test-concurrency=1`).

### 스튜디오 AI 사진 편집 허용 크리에이터 (2026-11-08)
| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | /admin/ai-photo-grants | members.view. 허용 중인 크리에이터(핸들·활동명·사유·허용 운영자·시각) 최신순 20개 페이지, `search`는 핸들·활동명·사유. |
| GET | /admin/ai-photo-grants/:creatorId/history | members.view. granted/revoked·사유·처리자·시각 최신순. |
| POST | /admin/ai-photo-grants | members.update. `{handle,reason}` 활성 크리에이터 핸들(앞 @·대문자 허용), 사유 2~500자. 없거나 비활성 404 CREATOR_NOT_FOUND, 이미 허용 409 ALREADY_GRANTED. |
| DELETE | /admin/ai-photo-grants/:creatorId | members.update. `{reason}` 2~500자. 목록에 없으면 404 GRANT_NOT_FOUND. |

- 저장: 현재 목록 `ai_photo_grants`(크리에이터당 1행, 해제 시 삭제), 전체 이력 `ai_photo_grant_changes`. 허용·해제·이력·감사(`admin.ai_photo_granted`/`admin.ai_photo_revoked`, 사유는 contentHash만)를 한 트랜잭션에 쓰고 크리에이터 행을 잠근다.
- 사용 검사: 스튜디오 AI 사진 편집 API는 요청마다 `aiPhotoAllowed(db,creatorUserId)`(src/platform/ai-photo-grants.ts)로 허용 여부를 확인해야 한다.

### 스튜디오 AI 사진 편집 (2026-11-08)

- 2026-11-29 회원 전용 **내 보관함 → 내 얼굴 등록**: 사진 1~5장과 각도 슬롯 `slotIndices`(0 정면,1 인물 왼쪽45도,2 오른쪽45도,3 왼쪽옆모습,4 오른쪽옆모습)를 등록해 Seedream standard 모델로 표준 얼굴을 생성한다. 모델 훈련은 아니다. `GET /studio/ai-photo/face-profile`은 `{items,slotIndices,standard,savedAt}`. `POST /face-profile/generate` JSON `{ids,slotIndices,consent:true,clientJobId}`는 기존 작업 영수증을 반환하며 `/studio/ai-photo/edit-status?job=`로 조회한다. 매 생성 이용권1장, 첫회 무료 없음(사용자 최종 결정). 기존 안전검사·실패 차감/반환 규칙 유지. `GET /face-profile/history`는 본인 활성 표준 얼굴 이력, `POST /face-profile/apply {id}`는 소유권 재확인 후 해당 표준 얼굴과 원본사진/슬롯을 복구(차감 없음). 레거시 `POST /face-profile {ids,consent}` 참조 저장은 최대5장, `{ids:[]}`는 적용 해제만 하며 사진/이력은 유지한다. 탈퇴는 기존 개인 미디어와 설정 정리 경로를 따른다.
- 생성·보정 multipart `useFaceProfile=true`는 로그인한 본인의 저장된 표준 얼굴을 우선 참조한다(기존 표준얼굴 없는 프로필은 원본 참조 최대5장). 기본값은 미적용이며 프론트에서 사용자가 선택한다. 비회원이 이 필드 또는 이전 `faceReferenceIds`를 전송하면 403 `GUEST_FEATURE_UNAVAILABLE`이다. 저장된 얼굴이 없으면 400 `FACE_PROFILE_REQUIRED`. 직접 선택한 보관함 얼굴과 프로필 얼굴을 동시에 사용하지 않는다. 의상·배경 등 다른 요청과 결합할 수 있으며, 기존 생성 방식/이용권 요금을 따른다. 모델 입력 총10장 안에서 모든 얼굴 사진을 필요 시 참조판에 묶고, 원본 사진 각각의 소유권·디코딩·입력 안전 검사와 최종 출력 검사를 유지한다. 학습용 사진이나 ID를 공개 공유 필터/게시물 첨부에 추가하지 않는다. 근거: `src/platform/ai-photo-face-profile.ts`, `src/platform/ai-photo-face-references.ts`, `tests/ai-photo-face-profile.test.cjs`; [공식 모델 입력 제한](https://docs.byteplus.com/en/docs/ModelArk/image-generation-api)(2026-11-29 확인).
| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | /studio/ai-photo/quota | 로그인 회원 본인. `{allowed,limit,remaining}`. allowed = 활성 회원 + 공급사 키 설정(2026-11-16 모든 회원 개방; ai_photo_grants는 운영 기록·리셋권 대상으로만 남음). |
| GET | /studio/ai-photo/library | 본인 AI 허용 크리에이터 사진 보관함. q(60자)/category/page(0부터), 24개와 hasMore 응답. |
| POST | /studio/ai-photo/library | 본인 완료 이미지의 id/title(1~60자)/category 저장·수정. remove=true는 보관해제만 수행. |
| POST | /studio/ai-photo/crop | 본인 완료 AI 이미지. JSON `sourceId,left,top,width,height` 정수 픽셀 영역, 범위검사 후 새 AI 미디어 응답. 횟수 미차감·원본 보존. |
| POST | /studio/ai-photo/edit | multipart `sourceId,kind(outfit|makeup|expression|pose|background|camera|lens|body|face|combined),editKinds(combined 필수 JSON 배열 2~8항목),style(photo|cosplay|daily),prompt(1~2000),generationMethod(fast|standard|precise, 선택),targetGender(female|male, 선택),consent=true,mask(PNG, outfit 포함 시 선택; 옷 세부 지정 ON일 때 전송)`. 응답 `{images:[{id,type,url,aiGenerated}],remaining}`. |

- 회원 및 비회원의 `generationMethod`는 `fast`(빠르게, 0.5개), `standard`(표준, 1개), `precise`(정밀하게, 2개)다. 생략한 기존 앱 요청은 설정된 기본 모델로 1개를 사용한다. 다른 값은 공급사 호출 및 차감 전에 400 `INVALID_GENERATION_METHOD`로 거절한다. 편집 결과와 잔액 조회의 `remaining`에는 0.5 단위 소수가 올 수 있다.
- 서버는 위 세 값을 순서대로 `dola-seedream-5-0-flash-260915`, `dola-seedream-5-5-261028`, `dola-seedream-5-0-pro-260628`에 연결한다. 실제 호출 모델로 예산을 추산한다. 현재 출력 크기에서는 Flash는 $0.018, 5.5는 입력 사진당 $0.008 및 출력 1장당 요청 픽셀 수에 따라 $0.020(2,601,123 이하), $0.035(4,624,220 이하), $0.079(그 초과, 지원 크기 이내), Pro는 출력 $0.045 및 두 번째 입력 사진부터 장당 $0.003이다. 2026-11-19 확인. [BytePlus 요금표](https://docs.byteplus.com/en/docs/modelark/model-pricing?redirect=1)
- 순서: 활성 회원 확인(403 AI_PHOTO_NOT_ALLOWED) → 본인 완료 이미지(404) → 문구 개인정보·지시 무력화 차단 → 마스크(칠한 곳 없음 400) → 하루 `AI_PHOTO_PER_DAY`(기본 10, UTC 하루=한국 오전 9시, 429 DAILY_LIMIT)·전체 `AI_PHOTO_DAILY_TOTAL`(기본 300; 무료·하트 보상 사용만 셈, AI 이용권·구독형 유료 사용(paidUse)은 제외(2026-11-18). 전체가 차면 무료·보상 시도는 되돌리고 남은 유료 횟수가 있으면 그것으로 진행, 없으면 429 SERVICE_BUSY) → 문구+사진 Moderation(판정 불가 503, 실패 시 진행 안 함) → 모든 모드(general/cosplay/누락)에서 BytePlus `/api/v3/images/generations`(요청이 생성 방식을 생략하면 `AI_PHOTO_BYTEPLUS_MODEL`을 사용하며 이 설정의 기본값은 5.5, PNG 1장, watermark=false; 원본·의상 가이드·참조 총10장 이하). 생성 키는 `AI_PHOTO_BYTEPLUS_API_KEY`, OpenAI 키는 안전검사에만 사용하며 생성 대체 모델은 없음 → 결과별 Moderation(통과만 저장) → 크리에이터 비공개 미디어(webp, metadata.aiGenerated·aiSourceId·aiKind·aiModel, 워터마크 대상 기록).
- 2026-11-13: 단일 최종 프롬프트에 누적한 요청은 combined+editKinds로 전달한다. 의상 단일은 공급사 mask, 복합 의상 또는 성별 변경+의상은 원본 첫 이미지와 분홍 의상영역 표시 참고 이미지 두 장(image[])으로 전달한다. 요청한 다른 영역 변경을 마스크가 막지 않도록 하는 처리이며 실제 AI 품질을 보장하지 않는다. targetGender 미지정은 정체성·체형 유지, 지정 시 성인 남성/여성 얼굴 표현 변경 허용. body는 요청한 가슴/힙/키 비율만 변경하도록 체형 고정 지시를 해제한다. 나이·피부색·착의·안전검사는 보존한다. 렌즈는 촬영 느낌의 AI 재현이며 실제 렌즈 촬영/정확한 광학 성능으로 표시하지 않는다. 생성 결과는 본인 완료 미디어와 같은 소스 검사를 거쳐 다시 편집할 수 있다. metadata.aiEditKinds/aiTargetGender를 기록한다.
- 횟수: 공급사 일반 오류·시간 초과·입력 안전검사 판정 불가는 되돌리고, 입력·결과 차단 및 생성 완료 뒤 결과 검사 판정 불가는 차감한다. 문구 원문은 DB에 저장하지 않는다. 키는 `AI_PHOTO_OPENAI_API_KEY`(없으면 GUIDE_ADVISOR 키).
- 표시: 게시 시 워터마크 파생 미디어도 aiGenerated 를 이어받고, 팬 게시물·스튜디오 목록 미디어 응답에 `aiGenerated:true`를 넣는다. 처리방침 2026-11-08.aiphoto.1 의 16번 항목.

### 댓글 좋아요 (2026-11-13)

- 기존 CommentLike의 (comment_id,user_id) 유일 제약을 사용하며 DB 변경은 없다. 조회 댓글/답글에 likes(활성 좋아요 수), liked(조회 회원 상태, 비로그인은 false)를 제공한다. 숨김/삭제 댓글에는 반응을 노출하지 않는다.
- 댓글 행 잠금 아래 enabled의 멱등 upsert와 개수 조회를 처리한다. 개별 좋아요 회원 목록/ID는 반환하지 않으며 새 알림을 추가하지 않는다. 좋아요 요청 자체는 유료 본문 소비 기록을 만들지 않고 access로 권한만 검사한다.
- 근거 확인2026-11-13: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html — 매 요청의 객체 소속/게시물 접근 권한과 숨김·삭제 상태를 서버에서 확인한다. 경로 ID가 다른 글의 댓글이면 404, 권한 없는 글은403, 비로그인은401. tests/platform-comment-social.test.cjs의 성공·거절·동시/중복 검사로 확인한다. 운영/실사용 계정 확인을 대신하지 않는다.

- 2026-11-13 AI 오류 분류: 공급사 error.code=moderation_blocked만 안전 차단으로 분류하고 moderation_details.moderation_stage가 output이면 UNSAFE_OUTPUT, 나머지는 UNSAFE_INPUT으로 안내한다(단계가 없으면 입력 차단으로 확정하지 않음). 일반 image_generation_user_error는 PROVIDER_INPUT_ERROR로 표시하고 횟수를 복구한다. 결과 안전검사 판정이 없으면 MODERATION_UNAVAILABLE(503), 사진은 반환·저장하지 않는다. 진단은 ai-photo.failure 단계/코드/status/공급사 요청ID만 기록하며 원본·프롬프트·회원정보·인증키를 기록하지 않는다.


### 2026-11-13 코스프레 전체 코디
- AI 사진 편집의 outfit+cosplay는 원본과 분홍 의상 영역 가이드를 전달한다. 단일 의상 요청도 hard mask 대신 가이드를 사용하여 명시된 가발·헤어색/스타일·머리장식·소품·신발을 의상 영역 밖에서도 적용한다. 일반 outfit+photo도 분홍 가이드로 의상 편집 영역을 전달한다. 얼굴·정체성·요청하지 않은 부분을 보존하며 원본 구도 안에 보이는 부분만 적용한다(별도 구도/포즈 요청은 허용).
- 생성 방식은 `generationMethod`로 고른다. 일반과 코스어 모드 모두 Seedream 생성과 OpenAI 입력/출력 Moderation을 사용한다. Seedream은 원본·가이드·의상 순서의 base64 JSON, 최대10입력(의상8개), b64_json PNG1장, 현재 출력크기 유지, watermark=false(제공사 표시 워터마크 끔, 크레팬스 aiGenerated 표시 유지). 생성 키가 없으면 두 모드 모두 비활성화한다.
- 기존 마스크 필수·원본소유권·동의·8종 복합요청·성별·신체 보정·1장·2000자·입출력 안전 검사·횟수 정책은 유지. 선택한 코디 사진은 costumeIds JSON 배열(1~14개)로 지정한 서버 고정 카탈로그에서 읽어 원본·가이드 다음에 첨부한다. 긴 의상 설명은 참조 순번의 짧은 지시로 대체하고 다른 프리셋·직접입력은 유지한다. 참조 이미지도 입력 안전검사에 포함한다. Moderation API는 요청당 이미지 1장만 받으므로 원본과 각 참조를 같은 요청 문구와 함께 개별 검사하고, 모두 통과해야 생성한다. 임의 URL/파일 경로는 받지 않는다.
- 근거: https://developers.openai.com/api/docs/guides/image-generation (확인2026-11-13). 공급사 마스크는 지침이며 경계나 보존을 보장하지 않으므로 실제 결과 품질 검증과 요청 대역 검사를 구분한다. 검사 tests/platform-ai-photo.test.cjs.

### AI 사진 실패 진단
운영 로그 `ai-photo.failed`를 요청 ID로 찾을 수 있습니다. `/admin/logs/:id`의 `aiFailure`는 available/expired/restricted/unavailable 상태를 반환하며, 로그+회원 조회 권한이 있는 운영자에게만 30일 이내 질문·선택옵션·실패단계·공급사 코드와 ID를 제공합니다. 조회 감사 및 no-store 적용. 일반 로그/목록에 질문은 포함하지 않습니다.

### AI 생성 시도 이력
`GET /admin/logs?aiAttempts=true`는 시작기록을 요청당1개와 aiAttempt 요약(status,selectedModel,selectedProvider,attemptedModels,currentStage,durationMs)으로 반환합니다. status는 in_progress/succeeded/failed/unknown이며 unknown은 시작10분후최종기록없음입니다. `/admin/logs/:id`의 aiAttempt.events는 동일요청모델호출·단계이력을 제공합니다. 실제요청model과 제공사responseModel은 별도이며 미제공값을추정하지않습니다. 성공요청의원문은기록하지않습니다.

- 2026-11-14 의상 `costumeIds`는 고정6자리 소문자16진수 카탈로그ID다. 프론트/서버 명시매핑으로 기존 참조에셋을 유지한다. 이전 클라이언트ID는 서버에서 새ID로 정규화하며, 새/이전ID를 섞어 같은 의상을 보내도 중복으로 거절한다. ID는 인증값이 아니며 소유권·안전검사는 그대로 적용한다.

- 2026-11-14: 옷 세부 지정 기본 OFF는 의상 마스크 없이 원본+의상 참조를 전송한다. ON일 때만 분홍 가이드를 추가한다. 가이드 미포함 시 의상 참조는 image 2부터, 포함 시 image 3부터이며 이전 마스크 필수 설명을 대체한다.

## AI 횟수권 상점 — 2026-11-14
- `/studio/shop/products` GET: 허용 크리에이터 카탈로그. `/studio/shop/orders` GET/POST: 본인 내역/주문 생성(productId,version,termsVersion,requestId). 가격/수량은 서버 상품에서 결정.
- `/studio/shop/orders/:id` GET, `/payment-window` POST, `/confirm` POST(orderId,amount,paymentKey), `/refund` POST. 소유권 확인, 금액/통화/PG키 일치, 단1회 지급, 잔여 횟수 구매단가 환불. 생성 예약과 환불 직렬화.
- `/admin/shop/products` GET/POST, `/:id` PUT/DELETE: shop view/create/update/delete. 버전 충돌409·소프트삭제. `/admin/shop/orders` GET(page,status), `/:id` GET(조건스냅샷·사용 이력100건). 키·카드정보 비노출.
- `/shop/webhook` POST: 비인증 IP분당30회, 데이터로 지급하지 않고 worker PG조회 예약.
- quota.remaining은 무료·하트 보상·유료 잔액의 합이며 paidRemaining은 그 중 유료분이다. 두 값은 0.5회 단위다. 주문별 사용 내역에는 request_id, units가 포함된다. limit은 기존 무료 일일한도. 기존 리셋권과 분리. 유료 실패는 복구. 상세 `docs/ai-ticket-shop.md`, 검증 `tests/platform-ai-shop.test.cjs` 및 `platform-ai-photo.test.cjs`.

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /studio/shop/products | 허용 크리에이터 상품 조회 |
| GET | /studio/shop/orders | 본인 주문 목록 |
| POST | /studio/shop/orders | 서버 가격으로 멱등 주문 생성 |
| GET | /studio/shop/orders/:id | 본인 주문 상태 |
| POST | /studio/shop/orders/:id/payment-window | 본인 미결제 주문의 결제창 설정 |
| POST | /studio/shop/orders/:id/confirm | 금액·PG 결과 검증 후 한 번만 지급 |
| POST | /studio/shop/orders/:id/refund | 잔여 횟수 잠금 및 비례 환불 |
| GET | /admin/shop/products | shop 조회 권한 |
| POST | /admin/shop/products | shop 생성 권한 |
| PUT | /admin/shop/products/:id | shop 수정 권한 및 버전 확인 |
| DELETE | /admin/shop/products/:id | shop 삭제 권한 및 소프트 삭제 |
| GET | /admin/shop/orders | shop 조회 권한 주문 페이지 |
| GET | /admin/shop/orders/:id | shop 조회 권한 주문·사용 이력 |
| GET | /shop/products | 로그인 없이. 2026-11-17 비로그인 상점 둘러보기: 공개 상품(visible)과 구독형 판매 가능 여부(subscriptionsAvailable). 구매·주문·구독은 /studio/shop(로그인) |
| POST | /shop/webhook | PG 재조회 예약, 콜백 자체로 지급하지 않음 |
| GET | /studio/shop/subscriptions | 본인 AI 이용권 구독 목록과 결제 준비 여부(available) |
| POST | /studio/shop/subscriptions | 구독 신청(productId,version,termsVersion) → 카드 등록 창 값 |
| POST | /studio/shop/subscriptions/:id/cancel | 다음 결제 해지 예약(이번 달 횟수 유지), 재시도 중이면 즉시 종료 |
| POST | /studio/shop/subscriptions/:id/refund | 이번 달 남은 횟수 × 1회 단가를 결제사 부분 취소, 구독 즉시 종료 |

AI 이용권 구독형/횟수형 (2026-11-16 사용자 결정)
- 상품 `kind`: `pack`(AI 이용권 횟수형, 단건 결제) / `subscription`(AI 이용권 구독형, 월 자동결제, 결제 승인 시각부터 다음 정기 결제 예정 시각 직전까지 유효). 모든 상품은 1회 단가가 원 단위 정수이고 `AI_SHOP_MIN_UNIT_KRW`=98원 이상이어야 저장·판매된다(최악 Seedream 원가 USD 0.059≈86원 + 부가세 + PG 수수료).
- 구독: 카드 등록 직후 첫 달을 서버에서 청구하고, 결제마다 `ai_shop_orders`(paid, 남은 횟수=월 횟수, 만료=기간 끝)를 만들어 기존 횟수 차감 경로를 그대로 쓴다. 이월 없음. 최초 결제의 한국 시간 기준 일자·시각에 매달 갱신하며, 해당 일자가 없는 달에만 말일을 적용한다, 실패 시 24시간 간격 3회 재시도 후 종료. 같은 기간은 moid 고유값으로 두 번 청구하지 않는다. 구독 주문은 단건 환불 경로에서 거부(SUBSCRIPTION_ORDER).
- KG이니시스(manual.inicis.com, 2026-11-16 확인): 승인 `/api/v1/billing`, 취소 `/api/v1/refund`(Refund/PartialRefund) 해시 구현. 빌키 응답 복호화·응답 해시 규격은 공개 문서로 확인되지 않아, 계약 MID 확인 후 운영자가 `INICIS_BILLKEY_DECRYPT_CONFIRMED=true`를 설정하기 전까지 `available=false`(결제 준비 중). 필요한 설정: `INICIS_BILLING_MID`, `INICIS_INIAPI_KEY`, `INICIS_INILITE_KEY`, `INICIS_ENV`(live/test), `INICIS_SERVER_IP`.
- 검증: `tests/platform-ai-subscription.test.cjs`(결제사 대역). 실제 이니시스 호출 검증 아님.

### 기존 AI 리셋권 API 문서 누락 보완 (2026-11-14)

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /admin/ai-photo-grants/:creatorId/tickets | members.view: 기존 무료 리셋권 조회 |
| POST | /admin/ai-photo-grants/:creatorId/tickets | members.update: 기존 무료 리셋권 지급 |
| POST | /admin/ai-photo-grants/:creatorId/tickets/:ticketId/revoke | members.update: 기존 무료 리셋권 회수 |
| PUT | /admin/members/:id/favorite | members.update: 회원·크리에이터 공통 즐겨찾기 설정. 별표가 있는 동안 업로드일부터 10년간 미참조 파일을 자동 정리에서 제외한다. |
| POST | /admin/members/:id/ai-photo-quota-reset | members.update: 활성 일반 회원 한 명의 오늘 무료 횟수 초기화 |
| POST | /admin/ai-photo-grants/:creatorId/quota-reset | members.update: 대상 무료 일일 횟수 초기화 |
| POST | /admin/ai-photo-grants/quota-reset | members.update: 무료 일일 체험 횟수 일괄 초기화. scope는 all(회원+비회원), members(회원 전체), creators(크리에이터), fans(일반 회원), guests(비회원). 생략 시 기존 허용 목록만 적용. |
| GET | /admin/funnel-stats | overview.view: 최근 14일(KST) AI 사진 체험 유입 단계별 횟수·합계. 개인 식별 정보 없는 집계(2026-11-18) |
| GET | /admin/ai-photo-guest-quota | members.view: 비회원 AI 체험 횟수 초기화 회차·마지막 초기화 시각(2026-11-17) |
| POST | /admin/ai-photo-guest-quota/reset | members.update: 모든 비회원 AI 체험 횟수(방문자별·IP별) 초기화. 확인 문구 '전체 초기화'·사유 필요, 비회원 전체 하루 한도는 유지(2026-11-17) |
| POST | /studio/ai-photo/reset-ticket | 본인 무료 리셋권 사용, 유료 횟수권과 별도 |

### AI 하트 보상 (2026-11-14)
| Method | Path | 동작 |
| --- | --- | --- |
| POST | /studio/ai-photo/hearts | 로그인·AI편집허용 크리에이터 본인 게임 start/click/finish |

게임별 최대30개를 계정에 누적. 잔여하트100개 이상이면 10개당1회 자동전환(115→11회+5개),100개 미만은 이월. 유료 구매/환불과 분리된 보상잔액이며 무료→보상→유료순 사용한다. 보상 사용실패는 멱등복구. 기존 AI 접근권한을 확대하지 않는다.
start는1회용 game id와서버결정 조각종류, edit는 선택적heartGameId를 받는다. 실제검증/쿼터통과 후 활성화, 생성종료시자동정산. click은piece번호(0=빈공간)와eventId만 받으며 점수입력없음. 서버시간·본인소유·활성세션·조각중복·최대30 검증; 사용자행잠금으로 지급/차감 직렬화. 자동클릭 봇 식별을 보장하지 않는다. finish는중복호출안전한잔액조회/정산재시도. 실패한 생성 중 서버가 인정한 하트도 적립된다. quota.hearts는미전환하트,rewardRemaining은보상횟수. 게임이끊기면600초후재시도가능; 정산전게임은보관하며 다음start시미정산분을복구하며finish도재시도가능.
근거 확인2026-11-14: [OWASP Business Logic Security](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html) — 서버재계산·트랜잭션·멱등처리. 검증: tests/platform-ai-photo.test.cjs. 운영배포 미실행.

### AI 사진 비율·자르기 (2026-11-14)
- `POST /studio/ai-photo/edit` 선택적 aspectRatio=original/1:1/4:5/3:4/9:16/16:9. 미지정 original은 원본 종횡비 기준 약1.5MP(허용1:16~16:1), 나머지는 1024x1024/1024x1280/960x1280/864x1536/1536x864.
- `POST /studio/ai-photo/crop`: 인증된 크리에이터, 본인 소유 완료 AI 이미지에 `{sourceId,left,top,width,height}`. 방향보정 후 정수 픽셀 영역을 범위검사하고 Sharp extract, 새 비공개 WebP/AI메타데이터 보존. 타인404 MEDIA_NOT_FOUND, 비AI400 INVALID_CROP_SOURCE, 범위오류400 INVALID_CROP. 원본 유지, 모델 호출/횟수차감 없음.
- 공급사 규격 확인2026-11-14: https://docs.byteplus.com/en/docs/modelark/seedream-5-5 (921600~4624220픽셀,1:16~16:1). 자르기 https://sharp.pixelplumbing.com/api-resize/ 의 정수 extract 사용. 공급자 대역 검사와 운영 생성은 구분한다.

### 개인 사진 보관함과 합성 참고 이미지 (2026-11-14)
- 데이터는 기존 medias.metadata.aiLibrary `{active,title,category}`. 파일·소유권을 복제하지 않고 metadata 갱신은 media행 잠금으로 기존 AI/워터마크 메타데이터를 보존한다. 공용 프리셋 등록 API가 아니다. 개인 보관함 조회는 user_sub=본인, IMAGE/COMPLETED/미삭제 조건을 강제한다. remove는 active=false로 보관해제(원본/기존게시물 보존).
- `category` 허용 pose/background/camera/lens/outfit/makeup/expression. `GET` q는 이름검색60자, page0~10000, 24개/hasMore. 사용자 제목은 생성프롬프트에 포함하지 않는다. JSON 필터는 MySQL `$.aiLibrary.*` 경로(Prisma 공식 Json fields 문서 확인2026-11-14).
- edit multipart `libraryIds`: 본인 활성 보관 이미지 UUID JSON 배열, 최대4개·중복불가·분류별1개·editKinds에 실제분류 포함. 타인/보관해제/미완료/삭제는 LIBRARY_ASSET_NOT_FOUND, 형식/분류충돌은 INVALID_LIBRARY_REFERENCES. source()로 매번 소유권 재확인 후1536px 이내WebP로정규화하여 원본/가이드/고정의상 뒤 첨부. 각 이미지의 실제번호·분류별참고역할 지정. 합계10장 제한. 개별안전검사·기존생성차감/복구정책 유지. 실패상세30일 암호화옵션에 libraryIds/aspectRatio 기록, 일반로그 원문 비노출.
- 공용 프리셋은 별도의 검토된 정적 카탈로그만 사용한다. 사용자가 이번 대화에서 앞으로 보낼 사진은 공용으로 분류하되 현재 첨부없음, 실제등록대기. 개인 라이브러리 사진은 자동 공용전환하지 않는다.
- 근거(2026-11-14): https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html ; https://docs.byteplus.com/en/docs/modelark/seedream-5-5 ; https://www.prisma.io/docs/orm/v6/prisma-client/special-fields-and-types/working-with-json-fields .

## 비회원 AI 사진 체험·파트너 계약 요청 — 2026-11-15
- 비회원 체험은 `cf_guest`(httpOnly, 30일) 쿠키로 방문자를 구분한다. 동의 버전은 `GUEST_CONSENT_VERSION`(현재 2026-11-15.guest.2)과 같아야 한다. 접속 IP는 서버 보안키 HMAC 값으로만 횟수를 센다.
- AI 한도: 브라우저 기본 이용권 3장(GUEST_AI_LIMIT) 및 첫 게시 성공 시 1장 1회 지급, AI 결과 공유 링크를 통해 인정된 첫 유입이 있으면 별도로 1장 1회 지급, 같은 IP 하루 10회(GUEST_IP_LIMIT), 비회원 전체 하루 200회(GUEST_DAILY_CLOSED). 비회원 생성은 회원의 서비스 전체 상한(`ai-photo:total`)을 쓰지 않는다.
- 체험 게시물은 바로 게시만 되고(댓글·후원 없음) 24시간 공개 후 비공개, 검색 제외. 첨부는 본인의 AI 결과물만(GUEST_AI_RESULT_ONLY). 같은 브라우저로 로그인하면 `/guest/claim`이 게시물·사진을 회원으로 옮긴다.
- AI 사진 편집 실패는 회원·비회원·원인과 관계없이 모두 운영 텔레그램 알림 `ai-photo.failed`로 보낸다(오류 코드·단계·공급자·회원/비회원 구분·소요 시간과 접속 IP. 요청 문장·사진·회원 식별자 없음. 2026-11-16 결정, 2026-11-18 사용자 지시로 접속 IP 추가 — 랜딩 알림처럼 신뢰 프록시가 넘긴 접속 IP만, OWNER_HOME_IPS면 '(집)', 연결 IP 없음. 근거: 처리방침 9조 Telegram 운영 오류 알림에 접속 IP 포함). 성공·비용 알림은 계속 IP 없음.
- AI 사진 생성 성공·실패 알림은 요청에서 검증한 공용 의상의 영문 캐릭터명을 선택 순서대로 표시한다(예: `의상: Modernia, D.Va`). 특정 캐릭터가 없는 기본 의상은 영문 의상명을 쓴다. 의상 선택이 없거나 검증 전에 실패하면 의상 줄을 생략한다. 사용량 통계의 프리셋 키는 기존 카탈로그 ID를 사용한다.
- `/studio/partner-request`는 인증 배지 없는 크리에이터의 파트너 계약 요청이다. 하루 1회, 감사 기록 `creator.partner_requested`와 운영 텔레그램 알림(회원 식별자 없음). 출금은 인증 배지가 있어야 한다(PARTNER_CONTRACT_REQUIRED).

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /guest/session | 체험 상태(동의 여부, 잔액, 한도, 첫 게시 보상 여부와 지급량). 체험 중이면 authorId(본인 글 수정 메뉴용) |
| POST | /guest/session | 체험 동의(consent, version) 후 cf_guest 발급 |
| POST | /media/guest | 체험 사진 업로드(이미지만, IP당 하루 60회) |
| POST | /guest/ai-photo/edit | 체험 AI 사진 편집(보관함·하트 불가) |
| POST | /guest/ai-photo/share-done | 본인의 완료된 AI 결과 사진을 공유 창으로 공유했거나 링크를 복사하면 체험 이용권 1장을 브라우저당 하루 한 번 지급(그날만 사용, 2026-11-20 매일 충전 결정. 처음 2026-11-20 사용자 결정, 공유 내용은 저장하지 않음) |
| POST | /guest/content | 체험 게시물 바로 게시(본인 AI 결과물만) |
| POST | /guest/content/caption | 비워 둔 제목·본문 AI 작성(고른 항목 이름·요청 문장만 OpenAI 전송, 입력·결과 유해성 검사, 실패·한도 초과 시 정해진 문장, 방문자당·IP당 하루 30회, 전체 하루 1,000회). 방문자가 확인한 뒤 /guest/content로 게시. 2026-11-24: `title`/`body`에 글이 있으면 회원 `/studio/content/caption`과 같은 다듬기(같은 오류 코드, 한도 공유) |
| POST | /guest/content/:id | 같은 브라우저(작성자 guest id) 체험 게시물의 제목·본문만 수정(사진·공개 범위·삭제 불가, 하루 30회·IP 60회, 남의 글 404) — 2026-11-16 |
| GET | /guest/claim | 로그인 회원: 이 브라우저의 연동할 체험 게시물 수. 로그인 후 자동 연동하지 않고 화면이 먼저 묻는다 — 2026-11-16 |
| POST | /guest/claim | 로그인 회원에게 같은 브라우저의 체험 게시물·사진 연결 |
| POST | /studio/partner-request | 파트너 계약 요청(하루 1회, 운영 알림) |

## 무통장입금 — 2026-11-16 (콩·AI 이용권·광고상품)

사용자 결정: 무통장입금은 콩 충전·AI 이용권·광고상품에 연다(멤버십은 기존 카드). 입금 기한 24시간 후 자동 취소, 주문 금액과 같은 입금만 운영자가 확인, 현금영수증은 주문 때 선택 신청(휴대폰 번호/사업자번호, 암호화), 무통장입금 결제분 환불은 회원이 준 계좌로 운영자가 3영업일 이내 이체(계좌·예금주 암호화). 운영자가 콘솔에서 입금 계좌를 저장·사용 설정하기 전에는 주문 불가(BANK_TRANSFER_UNAVAILABLE). 카드(PG) 선택지는 실결제(LIVE_PAYMENTS_ENABLED)일 때만 `payments/methods.card=true`.
구조: `src/platform/bank-transfer.ts`(BankTransferService: 계좌·입금 대기·만료·현금영수증·수동 환불, 상품별 handler 등록), `bank-transfer.controller.ts`, 상품 handler는 beans.service(environment `bank`, 확인 시 대사 완료·출금 가능 원천), ai-shop(environment `bank`, 30분 만료 제외), advertising-purchase.ts. 워커 `bank-transfer-expiry`가 기한 지난 주문 취소. 콘솔 메뉴 권한 `deposits`(view·update).

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /payments/methods | 결제 방식(bankTransfer, card, 기한 24시간, 환불 3영업일) |
| GET | /payments/bank-transfer/:kind/:orderId | 본인 주문 입금 안내(계좌·금액·입금자명·기한·상태) |
| POST | /payments/bank-transfer/:kind/:orderId/deposited | 본인 입금 대기 주문의 '입금했어요' — 운영 텔레그램에 주문당 1회 알림(이름·계좌 없음), 확인된 주문은 그대로 성공, 기한 지남·취소는 409(2026-11-17) |
| POST | /beans/charges | method=bank_transfer + depositorName(+cashReceipt) 시 24시간 입금 대기 |
| POST | /beans/charges/:id/refund | 무통장입금 충전은 refundAccount 필수, 운영자 이체 후 완료 |
| POST | /studio/shop/orders | method=bank_transfer 시 입금 대기, 확인 시점부터 유효기간 |
| POST | /studio/shop/orders/:id/refund | 무통장입금 주문은 refundAccount 필수, refunding → refunded |
| POST | /studio/advertising/orders | 광고상품 무통장입금 주문(크리에이터, 입금 대기 3건 한도) |
| POST | /studio/advertising/orders/:id/refund | 사용 전 무통장입금 구매 전액 환불 신청 |
| GET | /admin/bank-transfer/account | 입금 계좌 조회 |
| PUT | /admin/bank-transfer/account | 입금 계좌 저장·사용 설정(감사 기록은 끝 4자리) |
| GET | /admin/bank-transfer/payments | 입금 대기·내역(status, page) |
| POST | /admin/bank-transfer/payments/:id/confirm | 금액 일치 시 입금 확인·같은 트랜잭션에서 지급 |
| POST | /admin/bank-transfer/payments/:id/cancel | 입금 전 주문 취소 |
| POST | /admin/bank-transfer/payments/:id/cash-receipt/reveal | 현금영수증 번호 보기(감사) |
| POST | /admin/bank-transfer/payments/:id/cash-receipt | 현금영수증 발급 기록 |
| GET | /admin/bank-transfer/refunds | 환불 이체 목록(기한순) |
| POST | /admin/bank-transfer/refunds/:id/account/reveal | 환불 계좌 보기(감사) |
| POST | /admin/bank-transfer/refunds/:id/complete | 이체 완료 기록 |
| POST | /admin/bank-transfer/refunds/:id/reject | 환불 반려(구매 복원) |


- 2026-12-07 (사용자 결정, 개발 한정 시험): Seedream 결과 민감 거절 시 `AI_PHOTO_OPENAI_FALLBACK=true`일 때만 OpenAI `POST /v1/images/edits`(생성 방식별: 빠르게 gpt-image-2.6-flare, 정밀하게 gpt-image-2.6-sunburst, 표준·기본 `AI_PHOTO_OPENAI_FALLBACK_MODEL` 기본 gpt-image-2; quality medium, moderation 기본값 유지)로 같은 프롬프트·입력을 1회 재시도. 서비스 전체 하루 `AI_PHOTO_OPENAI_FALLBACK_DAILY`(기본 20)회 상한, 결과는 기존 OpenAI 출력 안전검사를 그대로 거침. OpenAI 거절·실패·상한 초과면 기존 PROVIDER_OUTPUT_BLOCKED 응답 그대로. 성공 사진 메타 `aiFallback:'openai'`. 운영 기본값은 꺼짐. 근거: https://developers.openai.com/api/reference/resources/images/methods/edit (확인 2026-12-07; gpt-image-1은 2026-10-23 종료).
- 2026-11-17 AI 사진 Seedream 출력 거절(OutputImageSensitiveContentDetected): 요청에 스타킹·시스루·망사·타이츠가 있으면 승인된 스타킹 문구(STOCKING_CLAUSE)로 한 번만 다시 요청. 최종 거절은 400 OUTPUT_MATERIAL_BLOCKED(소재 문구) 또는 PROVIDER_OUTPUT_BLOCKED이며 이용 횟수·하트·이용권을 되돌린다(공급사 미과금). 앱은 '다시 시도/닫기'를 보여 준다. OpenAI 출력 안전검사 차단(UNSAFE_OUTPUT)은 기존대로 차감.
- 2026-12-06 (사용자 결정 12-02, 12-06 재확정): 입력 안전검사 차단(UNSAFE_INPUT)과 공급사 moderation_blocked(UNSAFE_INPUT/UNSAFE_OUTPUT)도 공급사 차단과 같은 일일 공유 상한(BLOCKED_GIVEBACK_DAILY=5, `ai-photo:blocked-giveback:<회원·비회원>`) 안에서 무료 횟수·하트·이용권을 되돌린다. 상한을 넘으면 400 UNSAFE_INPUT_LIMIT("…차감됐어요")로 차감한다. 공급사가 결과를 만든 뒤의 OpenAI 출력 안전검사 차단(UNSAFE_OUTPUT)은 기존대로 차감.
- 2026-11-17 후속: 의상장 선택은 프리셋 문구 대신 costumeIds만 오므로 STOCKING_COSTUME_IDS(프론트 카탈로그의 스타킹·시스루·망사·타이츠 의상 65종)로도 스타킹 재요청을 판단. retryImproved=true(앱의 '네')면 첫 요청부터 개선 문구(스타킹 문구+실제 코스튬 촬영 문구 IMPROVED_PHOTO_CLAUSE)로 한 번 요청하고 자동 재요청은 하지 않음.

## AI 사진 체험 유입 단계 집계 (2026-11-18)

- 사용자 결정 "방법 1 서버 집계": 표 `funnel_step_daily`(day KST DATE, step, count)에 단계별 일 합계만 더한다. 회원 ID·비회원 ID·IP·쿠키·브라우저 정보는 저장하지 않는다. 구현 `src/platform/funnel-stats.ts`, 마이그레이션 `20261118010000_funnel_step_daily`(추가만).
- 서버가 직접 세는 단계: 체험 동의 완료(`POST /guest/session` 성공), AI 생성 시작·성공(비회원/회원, `ai-photo.ts` edit), 글 자동 작성(`POST /guest/content/caption` 응답, 회원 `/studio/content/caption`은 세지 않음), 게시(비회원 `POST /guest/content`, 회원 `POST /studio/content`의 새 글 바로 게시만), 회원가입 완료(`POST /auth/signup` 트랜잭션 후).
- 브라우저가 보내는 단계: 랜딩 방문(`/service/landing-ai-image-generation`), 체험 동의 화면, 회원가입 화면. 탭(sessionStorage)당 한 번만 보내므로 대략값이다. 개인을 구분하지 않아 같은 사람이 여러 번 셀 수 있고, 전환율은 단계 합계 비율일 뿐 같은 사람의 이동을 뜻하지 않는다.
- 집계 실패는 원래 요청을 바꾸지 않는다(로그 `funnel.record_failed`만). 콘솔은 대시보드(overview.view)에서 최근 14일 표를 읽기 전용으로 본다.

## 랜딩 방문 텔레그램 알림 (2026-11-18)

- 사용자 지시 "랜딩페이지에 누가 들어오면 텔레그램으로 알림": `POST /telemetry/funnel`이 `landing_view`를 집계하면 운영 outbox에 즉시 알림 `funnel.landing_view`(라벨 '랜딩 방문')를 넣는다. 요청은 기다리지 않으며 알림 실패는 응답(201)을 바꾸지 않는다(로그 `funnel.landing_alert_failed`). 요약·중복 제거 목록(`operations-alert-policy.ts`)에 넣지 않아 바로 보낸다.
- 내용: 방문 시각(KST), 랜딩(AI 사진 랜딩), 유입(외부 referrer 호스트 이름·utm_source, 없으면 '직접 방문 또는 알 수 없음'), 기기(모바일/데스크톱, User-Agent로 대략 판단), 오늘 랜딩 방문 누적(`funnel_step_daily`). 2026-11-18 사용자 지시로 신뢰 프록시 기준 접속 IP(`X-Crefans-Client-IP`)를 행에 저장하고 알림에 `접속 IP: <ip>`로 보낸다(연결 IP 줄은 없음). `OWNER_HOME_IPS`(runtime.env, 쉼표 구분, 기본 빈 값)에 있는 IP면 ` (집)`을 붙인다. User-Agent 문자열·쿠키·세션 ID는 보내지 않는다. 상한 알림(`funnel.landing_cap`)은 IP 없음 유지. 요청 감사 원장은 기존 규칙대로 요청 IP를 보관한다.
- 입력 검사: referrerHost `^[a-z0-9.-]{1,253}$`, utmSource `^[A-Za-z0-9_.-]{1,40}$`. 다르면 버린다. 프론트(`lib/api/funnel.ts`)는 외부 referrer일 때 `new URL(document.referrer).hostname`만 보낸다.
- 배포 후 테스트(2026-11-18): utmSource가 대소문자 무관 `deploy_test`로 시작하면 `funnel.landing_test`(라벨 '랜딩 방문') 알림 첫 줄에 `사유: 배포 후 테스트`를 넣고, `funnel_step_daily`와 오늘 누적에서 제외한다(응답 `recorded:false`). 2026-11-23 사용자 결정부터는 하루 알림 상한에서 빠지지 않고 실제 방문 알림과 같은 상한을 함께 쓴다(`funnel.landing_view`+`funnel.landing_test` 합산).
- 콘텐츠 등록(`content.created`)은 즉시 텔레그램 큐에 넣고 건별로 전송한다. 콘텐츠 수정·삭제는 09:00 KST 일일 요약에 포함한다. 랜딩 방문 하루 100건 기준은 랜딩 알림에만 적용한다.
- 남용 방지: 같은 접속 IP도 방문마다 알림(2026-11-18 사용자 지시 "같은 아이피알림도 계속 알려줘"로 IP당 30분 1회 제한 제거), KST 하루 N건 — N은 운영 콘솔 대시보드 「AI 사진 체험 유입」 아래에서 설정(2026-11-21 사용자 지시, 프리셋 100~1000·직접 입력 1~10000, `PUT /admin/funnel-stats/landing-alert-cap`, settings.update, platform_settings `alerts.landing_daily_cap`, 저장값 없으면 500). N건이 넘으면 `funnel.landing_cap`(오늘 랜딩 알림 상한 도달) 1회만 보내고 이후는 집계만. 봇·자동화 User-Agent(빈 값, bot·crawl·headless·curl 등)는 알림 제외(집계는 함).
- 검증: `tests/platform-funnel.test.cjs` 랜딩 알림 5개 테스트(격리 e2e DB).


## 게임·애니메이션 의상 AI 사진 상업적 이용 제한 (2026-11-18)
- 사용자 결정(2026-11-18): 게임·애니메이션 의상은 저작권 문제가 있을 수 있어 상업적 이용 불가. 기본(general) 외 카탈로그 의상(니케·오버워치·디아블로·진격의 거인·귀멸의 칼날·주술회전·원신·블루 아카이브)으로 만든 사진이 들어간 게시물은 게시물 콩 후원과 멤버십 전용(상품 accessPlanId·최소 레벨 accessLevel)을 쓸 수 없다. 프로필 후원은 영향 없음. 이미 받은 후원은 그대로 둔다(환불·회수 없음).
- 기록: `POST /studio/ai-photo/edit`·`/guest/ai-photo/edit`가 서버 검증 costumeIds(`costumeCategory`, src/platform/ai-photo-costume-references.ts)로 결과 미디어 metadata에 `aiFranchiseCostume:true`·`aiCostumeCategory`(선택 순서상 첫 게임·애니 카테고리)를 넣는다. 원본(sourceId)이나 보관함 참조가 이미 표시된 사진이면 이어받고, 자르기·게시 워터마크 사본도 복사한다. 응답 이미지에 `franchiseCostume:true`.
- 판정: 게시물의 삭제되지 않은 첨부 미디어 중 하나라도 표시가 있으면 제한(`src/platform/franchise-costume.ts`). 비회원 체험 글을 계정으로 옮겨도 미디어 metadata가 그대로라 동일하다.
- 강제: 게시물 후원(`POST /creators/{id}/tips` + postId) → 403 `POST_COMMERCIAL_RESTRICTED` "게임·애니메이션 의상을 사용한 게시물은 저작권 문제로 후원을 받을 수 없어요." / 게시물 저장(`POST /studio/content`)에서 결과가 상품·레벨 지정이면(수정 시 accessLevel 생략으로 기존 레벨이 유지되는 경우 포함) 400 `FRANCHISE_COSTUME_PUBLIC_ONLY` "게임·애니메이션 의상을 사용한 게시물은 전체 공개로만 올릴 수 있어요."
- 응답: Post `commercialRestricted`(제한이면 `tipsEnabled`도 false), 미디어 `franchiseCostume:true`, 스튜디오 콘텐츠 `commercialRestricted`.
- 2026-11-26 Post `searchIndexable`: 게시됨·공개·멤버십 아님·민감 아님·민감 사진 없음이고 작성자가 검색 허용(`allow_search`, 크리에이터는 활성)일 때 true. 비회원 AI 체험 게시물은 사용자 결정으로 true(작성자 설정 없음). 규칙은 `src/platform/search-index-policy.ts`, 프론트가 사진·글 길이 기준과 익명 열람 가능 여부를 더해 색인을 정한다.
- 이전 생성분 보정: `node dist/src/platform/franchise-costume.js`(건수만) / `--apply`(metadata 두 키만 추가, 이미 있는 행은 건드리지 않아 반복 실행해도 같음). 근거는 30일 암호화 AI 요청 기록(2026-11-16부터 성공 요청의 costumeIds·결과 미디어 ID)과 표시된 사진에서 만든 사진(aiSourceId·croppedFrom·watermark.sourceId)뿐이며, 근거가 없는 AI 사진은 '알 수 없음'으로 세고 막지 않는다. 기존 비공개(상품·레벨) 게시물은 바꾸지 않고 게시물 ID·크리에이터 핸들·작성일만 출력한다.
- 한계: 결과 사진을 내려받아 일반 업로드로 다시 올리면 표시가 없다(파일 내용 판별 안 함).

## 커스텀 프롬프트 도구 (2026-11-28, 운영 배포 전)

| Method | 경로 | 설명 |
| --- | --- | --- |
| GET | /studio/ai-photo/prompts | 회원 본인의 프롬프트 목록 `{items}`. Cache-Control no-store. |
| POST | /studio/ai-photo/prompts | `{title,prompt,id?}` 저장·수정, `{id,remove:true}` 삭제. 이름60자·본문2000자·100개 상한, 본인 ID만 허용. |
| POST | /studio/ai-photo/translate | 회원 `{prompt,language:ja/zh/ko/en}` 문장 번역 → `{prompt}`. 기존 글 도우미 한도, 사진 이용권 차감 없음. |
| POST | /guest/ai-photo/translate | 기존 게스트 세션으로 같은 번역. 보관함 권한은 부여하지 않음. |

번역 공급사·실패·개인정보 범위는 [공급사 계약](./provider-contracts.md), 저장/권한 검증은 `tests/platform-prompt-tools-http.test.cjs`를 따른다.

## 사진 생성 연결 복구 (2026-11-28)

| 메서드 | 경로 | 계약 |
| --- | --- | --- |
| GET | `/studio/ai-photo/edit-status` | 회원소유 clientJobId를 query job으로조회. pending/done(result)/failed(error), 타소유자·만료404 |
| GET | `/guest/ai-photo/edit-status` | 현재비회원소유 clientJobId를 query job으로조회. 동일상태·소유권계약 |

기존 POST edit 두경로에 multipart async=true/clientJobId(UUIDv4)를넣으면 긴생성연결대신접수영수증을반환한다. 동일번호는같은생성결과만조회하며 재생성/차감하지않는다. 기존동기호출은유지한다. 입력원문/사진/마스크는작업테이블에저장하지않고, 결과와오류영수증만24h보관후worker정리·회원파기시함께제거. API프로세스가재시작돼도공급사자동재시도하지않으며20분지난미완료작업은 AI_JOB_INTERRUPTED로불확실상태를알린다. 내구성있는큐/자동환불을추가한것은아니다.

### 2026-11-28 생성 대기 게임 완료 유예
AI 사진 편집 FormData `deferGameSettlement=true`는 성공 생성의 하트 게임을 `ended`로 두고 `/ai-photo/hearts`의 `finish`에서 정산한다. 사진 준비 후에도 `ended`에서 기존 소유자·서버종류·출현시각·5분·중복·30점 상한을 검사하며 `settled`에는 입력할 수 없다. 실패/옵션누락은 기존 자동정산. 미정산 ended는 다음 게임 시작 때 복구 정산한다. 10초 게임은 로컬 놀이로 이용권 지급 없음. 단위검사: `tests/ai-photo-game-finish.test.cjs`.

### 2026-11-28 크레팬스 아케이드 초세기 보상
기존 회원/비회원 ai-photo/hearts POST에 timing-start, timing-stop, timing-cancel 추가. 동일 서버발급 heartGameId·소유자·실제성공생성과 연결, 두 번째 이후 도전도 적립대상(동일생성 최대100회). stop elapsedMs는 브라우저 단조시간이며 Math.round(ms/10)===1000이고 서버 시작/종료차와750ms이내일 때만 정확 판정. 클라이언트 exact/점수는 받지 않는다. 사람/봇 판별 보장은 없으며 일일한도로 통제한다. finish의 timing={awarded,capped,exact,status}는 서버 지급영수증; 동일게임재시도는 같은값 반환.
회원계정/비회원브라우저별09시KST기준 하루1회5장. 비회원은 기존IP HMAC 네트워크별도 하루1회; 추가 개인정보수집없음. 회원은 기존AiHeartWallet credits(무기한), 비회원은 AuthRateBucket 당일만/다음09시만료. 비회원 quota limit에5장, 네트워크생성10회에 그 네트워크의실지급5회가산(전체서비스한도는유지). 실패/취소/근접은0장, 재도전성공도대상이며오늘의보상수령후추가적립은0장. 기존하트·리뷰보상별도유지. DB스키마추가없고기존행잠금+일일고유키+지갑+감사원자처리.

- 2026-11-29 표준 얼굴 변경 이력은 생성 결과 보관함 행과 다른 media UUID/파일키로 원본 바이트 그대로 복제한다(SHA-256 기록, 재인코딩·추가AI호출 없음). 이력용 사본은 일반 보관함 목록에 숨기고 본인 `/media/:id/file` 접근만 허용한다. 기존 분리 전 항목은 회원 프로필/이력 조회 시 사본 생성과 활성 ID 이전을 수행한다. 보관함에서 제거한 항목의 남은 파일도 이관할 수 있다. 입력 얼굴 원본 자체는 복제하지 않으며 삭제된 입력 사진은 슬롯에 복원하지 않는다. `POST /studio/ai-photo/face-profile/history/remove {id}`는 본인 이력용 사본만 논리 삭제하고 적용 중이면 프로필 적용을 해제한다. 보관함 원본은 유지하며 삭제된 이력은 다시 자동 복제하지 않는다. 실제 파일 정리는 기존 미디어 삭제 작업/탈퇴 정책을 따르고, 활성 이력 사본은 고아 정리에서 제외한다.

- 2026-11-29 운영콘솔 `GET /admin/members/:id/standard-faces?page=1&eventPage=1`: members.view 운영자 세션만, 회원 표준 얼굴 전체 버전을 현재/보관/삭제 상태로 조회한다. 버전과 변경이벤트는 각각20개 페이지, 최근N건 고정잘림 없음. 라이브러리 원본과 이력사본 중 사본만 대표표시(분리 전 원본도 포함), 숨김사본을 일반 보관함의 삭제사진으로 중복표시하지 않는다. 생성시각은 원본 메타데이터 기준이며 현재표준의 기존 appliedAt도 반환한다. `GET /admin/members/:id/standard-faces/:mediaId/file`은 같은 회원의 표준 얼굴만 운영자용 비공개 스트림으로 보내며 논리삭제 후에도 기존 파기정책상 남은 파일만 열람 가능하다. 조회·사진열람은 admin 감사 기록을 남긴다. 기록 수집 전 과거 적용 변경은 추정하지 않는다.
- 신규 표준얼굴 상태 변경은 mutation과 같은 DB트랜잭션의 `standard-face.archived/applied/deactivated/deleted/migrated` business 감사로 기록한다. entity_id는 회원, mediaId는 표준얼굴 ID, operation은 generated/selected/deleted-active 등 안전한 구분자만이다. 사진 바이트/URL/얼굴사진 목록·프롬프트는 감사 메타데이터에 넣지 않으며 기존 감사 보관/탈퇴·파일 정리 정책을 그대로 따른다. 운영콘솔은 읽기 전용이다.

## 의상 카테고리 라이선스

| Method | 경로 | 권한 및 동작 |
| --- | --- | --- |
| GET | /guest/costume-licenses | 공개. 체결로 저장한 의상 카테고리 ID 목록 |
| GET | /admin/costume-licenses | members.view. 체결 카테고리 목록 |
| PUT | /admin/costume-licenses | members.update. category와 contracted를 받아 해당 분류의 체결 여부와 감사 로그를 한 트랜잭션으로 저장 |

### 초세기 친구 공유

| Method | 경로 | 동작 |
| --- | --- | --- |
| GET | /media/friend-share/connect | 회원 또는 체험 사용자에게 연결된 10분짜리 상태 쿠키를 발급하고 카카오 동의로 이동 |
| GET | /media/friend-share/callback | 동일 사용자·state 검증 후 코드를 교환하고 암호화된 HttpOnly 쿠키 발급 |
| GET | /media/friend-share/friends | 카카오가 앱에 제공하는 친구 목록을 50명씩 조회. 친구 선택 증명과 이름만 UI에 제공 |
| POST | /media/friend-share/send | 본인 결과·친구 선택 증명·일일 한도 확인 후 카카오 친구 메시지 API 발송. 응답의 성공 수신자 UUID가 선택한 친구와 일치해야 +3회 |

설정은 카카오 로그인, 친구 목록 및 메시지 발송 권한, friends 및 talk_message 동의, REST 키의 redirect URI 등록이 필요하다. 비회원도 카카오 친구에게 보낼 때는 카카오 계정을 연결한다. 토큰 쿠키와 인가 코드, 친구 목록, UUID는 운영 로그에 기록하지 않는다. 운영과 개발에서 각각 환경에 맞는 키와 HTTPS PUBLIC_API_ORIGIN을 사용한다.
다른 사진의 성공한 공유에 대해 보상일(한국시간 09시 경계) 최대 10번, 도전 총 30회. 카카오의 불명확한 네트워크 응답은 지급하지 않고 해당 전송을 보류해 이중 발송을 방지한다. 링크 복사에 대한 별도 이용권 정책은 독립적으로 처리한다.
공식 규격 확인 2026-11-30. [카카오 친구 목록](https://developers.kakao.com/docs/ko/kakaotalk-social/rest-api), [친구 메시지의 성공 수신자](https://developers.kakao.com/docs/ko/kakaotalk-message/rest-api), [카카오 로그인](https://developers.kakao.com/docs/ko/kakaologin/rest-api).
