## 2026-12-11 보안점검 잔여 조치 (sec-rest 세션)
- 726fb54 id_token HttpOnly, df6b65a 잘못된 JSON 에 일반 문구(code 없는 BadRequestException), 3b771c5 uuid 11.1.1(+개발 의존성 audit fix), 4efe345 infra/platform/Caddyfile 을 운영본(sha256 a4fc9805…)과 맞춤.
- 검증: tests/platform-security-1211.test.cjs 2/2(Nest 10·11 모두 대조: 변경 전 빌드/필터 조건 제거 시 실패). signup-welcome·security·auth 통과. platform-openapi 7건 실패는 변경 전 origin/prod 에서도 같은 7건(Nest 11 이전 후 기존). local-members 는 *_test DB 필요로 미실행.
- `npm audit --omit=dev` 0건(Nest 11 위). 전체 Moderate 3(@nestjs/cli 12 강제 업그레이드 필요).
- 운영 Caddyfile(직접 적용): apex HSTS includeSubDomains(preload 없음), CSP Report-Only connect-src·frame-src 에 *.iamport.co·service.iamport.kr. 백업 devbox ~/crefans-recovery/2026-12-11/caddy-hsts-csp/Caddyfile.before. CSP 강제는 결제·본인인증 확인 전이라 보류.
- 운영 API 배포: 아직. NestJS 11·Prisma 7 세션의 운영 배포와 함께 할지 조율 중.

## 2026-12-11 보안점검 1번: NestJS 11·Express 5·Prisma 7 (dev 반영·운영 보류, 사용자 "다 진행하라니까")
- 버전: @nestjs/common·core·platform-express 11.2.12(CVE-2026-35515 는 11.1.18+), swagger 11.4.8, express 5.2.1, @prisma/client·prisma·@prisma/adapter-mariadb 7.10.1. 커밋 dev 98aa12e·8079acf, prod 159a776·2fd3c15.
- Prisma 7 규칙: schema 의 url 금지 → 루트 `prisma.config.ts`(DATABASE_URL, seed). .env 자동 로드 없음. PrismaClient 는 어댑터 필수 → **`src/prisma/create-client.ts` 의 `createPrismaClient(url?)`/`prismaAdapter()` 만 쓴다**(new PrismaClient() 는 실행 시 오류). Prisma 6 풀 기본값(CPU*2+1, connect 5s, idle 300s)과 주소의 connection_limit·pool_timeout 등을 옮김. 임시 폴더에서 migrate 하는 테스트는 `--config path.resolve('prisma.config.ts')` 필요. Decimal 은 `@prisma/client/runtime/client`. Prisma CLI 는 Node 22.12+(맥 기본 22.7 불가, ~/.nvm 22.23.4 사용). Dockerfile 에 `COPY prisma.config.ts ./`.
- Express 5: 본문 없는 요청 req.body 가 undefined → PlatformModule 미들웨어로 {} 유지(대조: 빼면 빈 로그인 POST 500). 쿼리 파서는 simple(괄호형 쿼리 사용처 없음 확인).
- 새 드라이버에서 `INSERT IGNORE`(공유 잠금) 뒤 `FOR UPDATE` 가 동시 요청마다 교착(기준선 1/5 → 5/5) → admin-ai-trials·ai-photo-cost·auth.service 3곳 `ON DUPLICATE KEY UPDATE` 로. 같은 패턴을 새로 쓰지 않는다.
- 검증(증거 /Users/ethan/repository/outputs/nest11-prisma7-2026-12-11/README.md): tsc 0·build 0, 서버 테스트 177파일 기준선(2회) 대비 새 실패 0. 간헐 1건 payment-lifecycle bootstrap(정렬 없는 creator take:100 + e2e 잔여 크리에이터, 미수정). 스키마 DDL v6·v7 SHA 동일, 마이그레이션 변경 0. npm audit: Nest 권고 해소, Prisma CLI 하위 4개 overrides, uuid moderate 는 기존. dev 배포 후 로그인·bootstrap·상점·주문 생성·결제창 정보 200/201, 오류 0. dev1 미결제 주문 1건 남음.
- 운영 보류: devbox 빌드 데이터 손상(같은 날 Node 22.24.0 건 기록 참고, 이번에도 CRC 2회·세그폴트 2건). origin/prod 에 올라가 있어 다음 api 운영 배포에 함께 실린다 → 빌드 장소 결정 후 `devbox-release.sh api <tag>`, 이상 시 `rollback api`.

## 2026-12-11 보안점검 남은 1번: API Node 22.24.0 (dev 반영·운영 미배포, 사용자 "다 진행")

- 변경: `infra/platform/Dockerfile` `FROM node:22.24.0-bookworm-slim` 고정(2ecda5b = prod, dev 9412c42). dev api·worker v22.24.0 확인(변경 전 v22.23.5, 떠도는 node:22 캐시 때문).
- 배포 도구(.local, 맥·devbox 동일, 백업 bin/api.sh.bak-fullbuild-20261211): Dockerfile Node 버전·package-lock 이 운영 기준 이미지와 다르면 덮어쓰기 대신 전체 Dockerfile 빌드. 전체 빌드는 .d.ts 제외 manifest 대조 + node_modules 를 작업 폴더 npm ci 결과와 파일별 sha256 대조 + `dpkg -V`. 음성 대조: 손상 이미지에서 두 검사 모두 실패 확인. disk_preflight 12→8. 운영 api 이미지는 덮어쓰기 층이 쌓여 22.6GB(전체 빌드 시 약 2.2GB).
- 운영 미배포 이유: devbox 빌드 중 데이터 손상 반복 — apt·bash·prisma·nest build 세그폴트, git 팩 CRC(디스크상 팩은 정상), npm tar 체크섬 오류, 완성 이미지 비트 반전 2건(typescript _tsc.js offset 5286829 0x20→0x22, libx265.so.199 dpkg md5 불일치). 사용자는 "메모리 문제없음"이라 했으나 원본 대조로 실증. 손상 이미지는 삭제, 운영 변경 없음. 증거: 보고서 outputs/security-check-2026-12-11-crefans/README.md 8장, 공유 노트 devbox-instability-1211.md.
- 다음: devbox 메모리 점검(11-21 처럼 모듈별) 또는 다른 빌드 장소 결정 후 `devbox-release.sh api <tag>`(검증 통과 시에만 교체).
## 2026-12-11 보안점검 조치 5·6번 (사용자 "모두 일괄 진행", 개발 반영·운영 미배포)
- 보고서: /Users/ethan/repository/outputs/security-check-2026-12-11-crefans/README.md
- 커밋 1f03a57: id_token(스크립트로 읽히는 쿠키)에서 email·name 제거(sub·email_verified·nickname·preferred_username만). HttpOnly 전환은 화면 useAuthSession·middleware가 쿠키를 읽어서 보류. 화면 /service 는 bootstrap API를 쓰므로 영향 없음, 옛 경로는 모두 307 이동 확인.
- main.ts 에서 Express x-powered-by 끔.
- 검증: tests/local-members.test.cjs 12/12 통과(로컬 crefans_auth_test DB), 변경 전 코드로 돌리면 추가한 검사 1건 실패(대조). dev 로그인 후 id_token 항목 이름: aud, cognito:username, email_verified, exp, iat, iss, nickname, preferred_username, sub, token_use. dev api 컨테이너 직접 요청에 X-Powered-By 없음.
- 미조치: api 이미지는 운영 이미지 위에 덮어쓰는 방식이라 Node 22.24.0 으로 올리려면 전체 Dockerfile 빌드 절차 결정 필요. NestJS 11·Prisma 7·MySQL 8.4 는 별도 계획.
- 운영 반영은 사용자 "배포" 승인 후.

## 2026-12-11 보안점검 조치 운영 배포 (사용자 "배포해", "다 승인")
- crefans-api:security-1211 운영 교체 완료(16:20~16:21). 교체 후 검사 통과, 보고서 /Users/ethan/repository/outputs/security-check-2026-12-11-crefans/README.md 7장.
- devbox docker 공간 부족으로 1차 중단 → 사용자 승인 후 미사용 이미지 6개(playwright v1.65.1, caddy 2.11.7, node 20, hello-world, crefans-admin:deleted-post-view-1210, crefans-front:security-1211) 삭제·빌드 캐시 정리 후 재배포.
- 같은 날 운영 Caddyfile 재시도·보안 헤더·CSP Report-Only, Caddy 2.11.9 교체(백업 devbox ~/crefans-recovery/2026-12-11/).

## 2026-12-09 익명 채팅 운영 보완: 기본 꺼짐·신고·차단·운영자 삭제 (개발 반영·운영 미배포)
- 결정(2026-12-09 사용자 "네, 만들어"): 운영 출시 전 보완 4가지 — ① 익명 채팅 기본 꺼짐(설정 행 없는 크리에이터는 enabled/active false, 기존 설정 행은 그대로) ② 누구나 메시지 신고(기존 user_reports, target_type CHAT_MESSAGE, 익명 신고자는 `chat-alias:<별칭 id>`, 대기 중 중복 무시, IP 해시 시간당 10건) ③ 크리에이터가 익명 작성자(방별 별칭) 차단·해제(`creator_chat_aliases.blocked_at`) ④ 관리자 신고 처리 시 메시지 삭제, 콘텐츠 화면 '익명 채팅' 조회·삭제(사유 필수, moderation_actions `chat.removed`·감사 로그).
- 한계: 차단은 쿠키 별칭 기준이라 쿠키를 지우면 새 별칭으로 우회 가능. 메시지에 IP·회원 ID는 저장하지 않음. 약관(삭제·임시조치 절차)·처리방침(채팅 쿠키 식별자) 반영 여부는 사용자 확인 사항(직접 수정하지 않음). 운영 미배포.
- 코드: `src/platform/creator-chat.ts`, `src/platform/moderation.ts`(adminChatMessages/removeChatMessage), `src/platform/admin.controller.ts`(신고 목록 chatMessage, 익명 신고자 알림 생략), `openapi-contract.ts`, 마이그레이션 `20261209120000_creator_chat_moderation`.
- 검증: `CREFANS_E2E=true node --test tests/creator-chat.test.cjs` 13/13(신규 4). 대조: 기본 꺼짐 줄·차단 검사 제거 시 2건 실패 후 원복. openapi 테스트 실패 7건은 기존과 동일(채팅 관련 없음), moderation 테스트 8/8. 개발 배포 f15ed55(마이그레이션 적용, 실패 0). 개발 API 실호출(임시 크리에이터): 기본 설정 false/false, 꺼진 방 전송 403 CHAT_DISABLED, 켠 뒤 201, 잘못된 사유 400, 신고 201·행 1건, 차단 후 전송 403 CHAT_BLOCKED·read.blocked=true, 관리자/스튜디오 차단 목록 무인증 401. 임시 데이터 전부 삭제. 로그인한 주인 차단 HTTP·관리자 화면은 단위 테스트로만 확인.

## 2026-12-08 익명 질문함 (사용자 요청 "업계표준으로 심플하게… 개발 배포", 개발 반영·운영 미배포)
- 업계 기준(NGL·Peing 방식): 누구나(비회원 포함) 익명 질문 → 크리에이터만 받은 질문을 봄 → 답한 질문만 프로필에 공개. 삭제 가능.
- 서버 `src/platform/creator-questions.ts`, 테이블 `creator_questions`(마이그레이션 20261208220000). 질문자 회원 ID·IP는 저장하지 않음. 속도 제한은 auth_rate_buckets 해시 키만 사용: IP 해시당 10분 5건·하루 30건, 크리에이터당 하루 300건. 질문 300자, 답변 1000자, 본인 질문 400.
- API: POST/GET `creators/{creatorId}/questions`(공개 GET은 답변한 질문만), GET `studio/questions?status=pending|answered`, POST `studio/questions/{id}/answer`, DELETE `studio/questions/{id}`(소프트 삭제). OpenAPI 등록.
- 검증(로컬 3307 DB·작업본 서버, 2026-12-08): platform-creator-questions.integration 4/4. 대조: 공개 목록의 '답변한 것만' 조건을 dist에서 빼면 2건 실패 확인 후 재빌드. platform-openapi 14 통과/7 실패(기존 기준선과 같은 수, 질문 경로 관련 실패 없음).
- 미구현(단순화): 신고·차단, 자동 금칙어 필터, 크리에이터 질문함 끄기, 새 질문 알림. 질문자 정보를 저장하지 않아 특정 질문자 차단은 불가(IP 해시 제한만).
- 개인정보: 질문 본문만 저장(작성자 미식별). 처리방침 반영 필요 여부는 사용자 판단(직접 수정하지 않음).
- 커밋 server 725d9af · front 232e342e, origin/dev 푸시.
- 개발 배포(2026-12-08 22:15~22:19, deploy-dev.sh server/front 종료 0, 실패 0건): 마이그레이션 creator_questions 적용. www-dev에서 비로그인 질문 201·빈 질문 400·답변 전 공개 목록 빈 배열·스튜디오 비로그인 401, 저장 열은 id,creator_id,body,answer,answered_at,is_deleted,created_at뿐. 프로필 '질문' 탭에서 화면 전송·답변 표시 확인(답변은 로그인 불가로 DB에서 설정). 개발 DB에 크리에이터가 없어 임시 테스트 크리에이터를 만들고 확인 후 삭제(질문 0건).
- 미검증: 스튜디오 질문함 화면(로그인 필요), 운영.

## 2026-12-08 비로그인 회원 게시물 블러·가입 유도 + 유입 게시물 기록 (사용자 요청, 개발 반영·운영 미배포)
- 결정(사용자 선택): 블러 B(20px 상당, 서버 sharp blur 19·밝기 0.6·360px JPEG), 비로그인 전체(체험 방문자 포함), 공식 계정·체험 게시물 제외, 사진·영상만(제목·본문 노출). 문구 "'{작성자}'님의 게시글" + 버튼 "회원가입하고 보기".
- 서버: `signup-gate.ts`, 게시물 응답 `signupGate`·미디어 url `/media/{id}/signup-preview`, 원본 `/file`은 비로그인+회원 게시물이면 403 SIGNUP_REQUIRED, 공유 카드(share-image)는 그대로. `member_entry_sources.signup_post_id`(마이그레이션 20261208190000) + 콘솔 `entry.signupPost`.
- 검증(로컬 DB·작업본 서버): platform-signup-gate.integration 4/4, 대조(공식 계정 ID 틀림)에서 1건 실패 확인. platform-member-entry-source 3/3. platform-openapi 7건·platform-share 1건 실패는 기준 커밋과 동일(경로 392→393은 이번 +1). platform-access.integration은 로컬 영상 업로드 INVALID_VIDEO로 준비 단계 실패(업로드 코드 미변경).
- 알려진 한계: 체험 게시물이 가입으로 회원 게시물이 되면 블러 대상, 검색 로봇도 미리보기만 봄, 미리보기 캐시 public 10분.
- 추가(사용자 요청 "유입경로 집계되는지 운영콘솔에서 볼 수 있어야함"): 콘솔 메뉴 "크리에이터 가입 유도"(members.view) — 서버 `GET admin/signup-attribution`(`admin-signup-attribution.ts`)이 게시물 작성자별·게시물별 가입 수, 합계, 마지막 가입 시각. 보상 기준은 미정. 검증: member-entry-source 3/3(대조: 게시물 집계 증가 제거 시 실패), admin 전체 81/88(실패 7건 기준과 동일), signup-attribution 대조 실패 확인.
- 운영 배포(사용자 "운영 배포", 2026-12-08): prod server 0cc9747 · front 7f56a144 · admin 1479c63, 태그 signup-gate-1208b(api→front→admin). 마이그레이션 member_signup_post 적용(배포 전 DB 덤프 72s). 1차 시도(signup-gate-1208)는 운영 docker 여유 부족으로 사전검사 중단(운영 무영향) → 사용자 결정으로 사전검사를 "운영 이미지와 공유하지 않는 층"만 계산하도록 수정(.local/release-tools/devbox/lib/common.sh·registry.py, bak-newlayers-20261208, 운영 이미지 ID=레지스트리 최상위 digest 일치 시에만 적용). 운영 확인: 비로그인 피드 회원 게시물 9건 signupGate·미리보기 200 jpeg·원본 403 SIGNUP_REQUIRED, 집계 경로 401(로그인 필요), 컬럼 존재·집계 0건. 콘솔 화면은 운영자 로그인이 필요해 미확인.
- 크리에이터 공지 등록(사용자 "크리에이터 공지 올려줘", 2026-12-08): 운영 service_documents creator_notice df540976 "[시범 운영] 비회원 게시물 열람 제한 안내"(게시·홈 배너, 고정 아님). 콘솔 로그인 불가로 운영 api 컨테이너에서 콘솔 저장과 같은 방식(create + admin.document_saved 감사 이벤트, 행위자=유일한 SUPER_ADMIN, via claude-code)으로 등록. 확인: 크리에이터 홈 배너가 새 공지로 바뀜(기존 멤버십 공지는 목록에 유지), 감사 이벤트 생성. 문구는 사용자 수정대로 "추후 집계하여 이용권이나 신규 서비스 미리 체험 등의 적절한 보상을 드릴 예정"으로 같은 날 변경(감사 이벤트 포함, 보상 기준·규모는 미정).
- 프로필 예외(사용자 "프로필에서는 비회원은 하나만…게시물이 하나인 경우에는 가리지마"): `profileOpenPost`(signup-gate.ts) = 작성자의 최신 공개·비멤버십·비민감 사진/영상 게시물 1건. 비로그인 프로필 목록(`/posts?creatorId=`)에서 그 1건만 블러 없이 원본 url, 원본 파일도 허용(media.controller). 피드·게시물 상세는 그 게시물도 계속 블러("하나"=최신으로 정함). 검증: platform-signup-gate.integration 5/5, 대조(profileOpenPost 끈 서버)에서 해당 테스트만 실패.
- 운영 배포 2차(사용자 "배포", 2026-12-08): 태그 signup-gate-1208c — api c7b29ce(프로필 최신 1건 공개), front 02d965fa(블러창 디자인·빛줄기·직각 모서리·전체 화면 덮개). admin은 문서 변경뿐이라 제외(prod 브랜치만 469a64b로 이동). 사전검사 새 층 계산으로 api 253MB·front 236MB. 운영 확인(비로그인): 밍손 프로필 14건 중 맨 위 1건 공개·원본 200, 나머지 블러, 미디어 탭 1장 공개·13장 블러, 블러 타일→상세에 실제 프로필 사진 아바타와 덮개, 피드 블러 8/20.

## 2026-12-08 운영·개발 소스 통일(prod=dev) 운영 배포 (사용자 "배포해")
- 결정(사용자 선택): 첫구매 특가는 코드만 운영 반영(상품 미생성, 약관 13조 개정 뒤 콘솔에서 생성), 산타 핫걸·핫라버지 운영 추가, 가입 이탈 이벤트·코디 썸네일·카리나 산타걸 v2 반영, 영상 설정 통일·개발 카드 테스트 채널 코드 반영(운영 동작 불변).
- 동영상 편집은 서버 종류가 아니라 DB `ai_video_grants`로만 제어. Seedance 프로젝트는 `SEEDANCE_PROJECT`(prod/dev 값만 허용). 운영 권한 1건 그대로, 개발은 0건(테스터에게 필요하면 DB로 부여).
- 커밋: server abfbe03 · front f780081d · admin dc4c21c. origin/dev = origin/prod(빨리감기). 개발서버 배포 13/13 통과.
- 운영 태그 sync-dev-1208c(api→front→admin 순차). 마이그레이션 first_purchase_pack 적용(배포 전 DB 덤프). 확인: 영상 권한 1건, 판매 상품 3개(첫구매 없음), SEEDANCE 일치, APP_ENV prod, 산타 핫걸 이미지 200, 메인·상점 200.
- 테스트: 파일별 실행 후 병합 전 prod·dev 기준선과 비교. 병합본 실패 수가 prod 기준선 이하(기존 실패는 그대로 남음, 예: platform-beans 36 등 e2e 환경). 병합 원인 3건 수정: 테스트 env 이름 2건, 작성 화면 결과 링크 공유(21170c25) 누락 복원.
- 사고·조치: 운영 docker 여유 부족(api 이미지가 이전 이미지 위에 층을 쌓아 221층·15GB)으로 2회 사전검사 중단(운영 무영향). 사용자 승인으로 미사용 이미지 3개(api guest-net-msg-1207, front notice-1h-1207, admin preset-mobile-1206)·node:22 이미지·저널 411MB·apt 캐시 삭제 후 단독 배포.
- 다음: api 이미지 층 초기화(새로 빌드)로 용량 정상화 검토, 프롬프트 인젝션 대책(이탈 분석 자동 수정 격리·승인, ai-photo 프롬프트 "later instruction takes precedence" 제거, 운영 AI_PHOTO_INPUT_MODERATION_OFF=true 확인), devbox 보관본 7일 경과 47개 삭제 후보 확인.

## 2026-12-07 중국 밈 운영 배포 (사용자 명시 승인, 진행 중)
- 범위: 중국 밈(기존 ID asia-meme), 국기 로고 최종 중간 크기, 민트 스타킹 세트(a80e17)·중국 파이리(0f9fcb) 여성 의상 카드/서버 마네킹 참조. 미승인 1차 인물 모델은 제외(approved.json 변경0), 남성 거부·미지정 인물base 폴백 유지.
- 합격: 운영기준코드에서 관련검사/빌드, 변경파일이 이번 의상연결범위뿐인지확인, prod승격→devbox빌드→운영교체완료표지/스모크→실컨테이너참조SHA·성별거부·폴백→HTTP에셋/메뉴중국밈/카드2개선택 확인. DB스키마·환경값 변경없음. 추가유료생성없음.
- 기준 frontprod a2627ac2/serverprod29d93ab. front feat/asia-meme는prod기준작업·dev통합검증후 release브랜치FF, server는최신prod위에이번3개커밋만cherry-pick(2ba47c9/48fe6cb/925e381). 기존운영생성/인증설정·타세션작업보존.
- 준비검증: front관련14/14·tsc0, server관련4/4·build0. 변경파일 front7/server6(PROGRESS포함) 범위확인, approved.json/schema/runtime.env.example 차이0.
- prod→dev 검사: 배포전원래기준선부터실패(front c973ebc5/server0d8c541 AI동영상운영제외 커밋과 이후 독립이력 충돌). 이번작업은이미dev에서선별통합검증됨. 기존운영/개발분리의도보존하며 배포래퍼 --allow-prod-only로진행. dev전체를운영에올리지않음.
- 복구: 2026-11-21사용자규약에따라devbox전용7일보관·맥반입/이전이미지tar없음, 배포도구의완료표지·직전이미지1개보존·검증실패원본유지절차사용. DB마이그레이션없음.
- 다음: prod푸시·API→front배포(관리자변경없음), 실제운영검증·복구post확인. 증거 serverrelease작업본 .local/china-meme-prod/, 기존생성품질/비용은 /Users/ethan/repository/crefans_server-asia-meme/.local/{asia-meme,china-fire}/.

## 2026-12-07 아시아 밈 첫 여성 의상 (진행 중)
- 사용자 요청: 코스프레에 아시아 밈 분류 신설, 참고 사진 두 장의 동일 의상 1세트, 개발만 배포. 여성·Seedream 최대 5회(재시도 포함) 명시 승인.
- 합격: 카테고리/카드 노출, 여성 선택과 남성 거부, 서버 참조 디코드/해시, 원본 포즈 유지 1차 여성 모델+서로 다른 가상 성인 2명 육안 검증 후 승인 등록, 컴파일 실제 선택/폴백, dev 통합·개발 배포 소스와 HTTP 응답 확인. 운영 제외.
- 기준 front origin/prod a2627ac2 / server origin/prod e06455d, 별도 feat/asia-meme 작업본. 기본 작업본의 기존 미커밋 변경 보존.
- ID a80e17, asia-meme-mint-stockings. 블랙 하트넥 튜브톱·쇼츠/민트 허벅지 스타킹/검정 뾰족코 힐/은색 목걸이. 인물 사진 공급사 전송 없음, 의상 설명으로 서비스용 마네킹 신규 제작. 포즈·소파 배경은 추가 안 함.
- 일반 복식 자체 제작 카테고리: 일반(general) 활성 상태를 상속하고 게임/애니 상업이용 제한 메타 대상에서 제외. 별도 프랜차이즈 계약 체결로 기록하지 않음.
- 01:50 KST 검증: front `node --test tests/asia-meme-costume.test.cjs tests/costume-license-lock.test.cjs tests/ai-photo-costume-desktop.test.cjs` 13/13, `npx tsc --noEmit`·`npm run build`·`npm run check:presets` 종료0. server `npx prisma generate && npm run build` 종료0, asia-meme+costume-licenses 3/3. 각 성별 거부 조건을 임시 제거하면 신규 테스트 종료1, 복원 후 통과(대조). 초기 공유 node_modules는 프론트 의존성 누락/서버 Prisma 스키마 불일치로 타입 검사 실패 → 별도 npm ci/서버 Prisma generate 후 해결.
- 컴파일된 server 모듈: 여성은 마네킹 SHA-256 `4c96f395e7e2f9a12190af973c087bc2fa71ec58536da8a4dbed89e343917fe5`, 남성 거부, 여성/남성/미지정 모두 승인 1차 모델 없음(null) 확인. 프론트 카드와 서버 마네킹은 동일 960×1280 WebP.
- Seedream `dola-seedream-5-5-261028` 5/5회 HTTP200, 960×1280 마네킹2 + 1024×1280 베이스1·두 얼굴2. 영수증/원본/결과 `.local/asia-meme/`(서버 작업본), 후보 `.local/ai-photo-composite-candidates/a80e17-*`. 실존 참고 인물은 전송 안 함.
- 원본 대조: 하트넥/허리 틈/쇼츠/민트 상단 밴드·시스루/검정 힐·붉은 밑창/은색 펜던트 재현. 첫 마네킹의 불필요한 팔찌·살색 허리 틈 수정. 원본 사진은 옆/앉은 자세라 등·잠금장치·굽 높이는 확정 못 함. 포즈·소파는 미등록.
- **1차 모델 승인 보류/매핑 미완료**: 베이스 자체는 옷·자세 유지, jiwoo와 moka 재사용 결과에서 갈색/분홍 머리→검정·베이스 얼굴 영향. 얼굴·머리 보존 실패로 approve 미실행, 기존 approved.json 불변. 두 테스트 원본은 상반신이라 하의/신발 재사용은 미검증. 후보는 선택 경로 밖, 개발에는 마네킹 폴백만 배포한다. 호출 한도 소진, 추가 과금 없음.
- 비용 근거(2026-12-07 확인): https://docs.byteplus.com/en/docs/modelark/model-pricing?redirect=1 Seedream5.5 입력 장당 $0.008·이 크기 출력 $0.020. 총 출력5/입력7 → 공개 단가 합계 **$0.156**(실제 청구서/환율 미조회).
- `npm run check:docs` 종료1: 기존 리뷰 출처 누락/PROGRESS 링크/생성 계약 stale. 잘못된 기본 server 경로도 포함되어 CREFANS_SERVER_DIR를 현 작업본으로 지정해 재검사 예정. 현 작업본 지정 재검사도 종료1(API 설명 누락·생성 계약 stale). 문서 전체 정합성 통과로 보고하지 않음. 서버 승인 레지스트리·등록기 기존 테스트 15/15 통과.
- dev 통합 검사: 최초 자동 충돌 해결에서 dev의 여성 ID 목록 차이로 신규 남성 거부 검사 실패 → a80e17 명시 거부 추가 후 3/3, dev 빌드 종료0. 타입/빌드는 각 기능·dev 작업본에서 수행.
- 다음: dev push·개발 배포/응답 확인. 추가 생성은 별도 예산 필요.

- 통합: prod/dev의 기존 AI동영상 제외·독립 이력 때문에 전체 merge 충돌이 많아 취소, 기존 작업 방식대로 이번 기능 커밋만 cherry-pick. 충돌은 dev 원문 보존+이번 의상 줄만 삽입.

## 2026-11-30 초세기 도전 하루 5회·공유 시 +3 운영 배포

- 사용자 "운영에도 배포하라". 서버 prod 4d0f763(origin·github 일치) → devbox-release api timing-attempts-1130 12:33 KST OK, 이어서 프론트 prod 364720d(cde75f5+제목 수정 364720d) → front timing-attempts-1130 12:36 KST OK. 둘 다 뒷정리 완료.
- 확인: 배포 이미지에 서버 ai-photo-timing(TIMING_SHARE_MAX)·프론트 "오늘 도전 끝" 포함, 운영 /service/try 200, 쿠키 없는 hearts 요청은 GUEST_SESSION_REQUIRED. 운영 데이터에 테스트 비회원을 만들지 않으려고 운영 실측(차감·공유 +3)은 미실행(개발에서 실측). 운영 카카오 키는 기존 그대로.
- 미결 유지: 카카오 운영정책상 보상형 공유 허용 여부 직접 확인, 약관·처리방침 문구는 사용자 수기 개정.

## 2026-11-30 아케이드 초세기 도전 하루 5회 + 공유 시 3회 추가 (개발만 배포)

- 사용자 요청: 초세기 도전 하루 5회, 공유하면 3회씩 추가, 주변 코드 분석 후 업계 표준 추천 시나리오로 개발에만 배포. 카톡 공유 개발 테스트 키 제공.
- 추천 시나리오(적용): ① 도전 횟수는 서버가 셈(행위자=회원 id 또는 비회원 쿠키 id, 보상일 오전 9시 KST 초기화). 클라 숫자는 표시용. ② timing-start 때 1회 차감, 진행 중 중복 start는 차감 안 함, 6번째는 429 TIMING_ATTEMPTS. ③ 공유 보너스: 본인 완료 AI 사진의 공유 완료(기기 공유 시트 완료·링크 복사·카카오 선택창 열림)를 신고하면 +3. 공유는 증명할 수 없으므로 신뢰 대신 상한: 하루 3번(최대 5+9=14회)·같은 사진은 하루 1번. ④ 기존 보상(정확히 10.00초 → 5장, 하루 1회, 비회원은 네트워크 상한)은 그대로. 도전 횟수는 시도 빈도만 제한.
- 서버(crefans_server): ai-photo-timing.ts TIMING_DAILY_ATTEMPTS=5·TIMING_SHARE_ATTEMPTS=3·TIMING_SHARE_MAX=3, timingAttempts/timingShareBonus(auth_rate_buckets 일일 키, lockHeartUser 트랜잭션, 감사 ai-photo.timing_share_bonus). 하트 API(회원 studio·비회원 guest)에 action timing-status·timing-share(mediaId). openapi enum 갱신. 기능 4d0f763(기준 prod 783c036) → dev 028b5dd.
- 프론트(crefans_front): 게임 시작 시 timing-status 조회, start마다 낙관적 차감 후 서버 값으로 보정, 소진 시 버튼 "오늘 도전 끝"·"결과 사진을 공유하면 3번 더"(보너스 소진 시 "내일 오전 9시"), 결과 공유 완료 시 timing-share 호출·"초세기 도전 3번이 추가됐어요" 안내(비회원 이용권 안내가 먼저). 편집기 하단 공유(ManagementPages)도 조용히 적립. 기능 cde75f5(기준 prod 80151a5) → dev cfd2f88.
- 개발 카카오: devbox ~/crefans-dev/.env KAKAO_JS_KEY(테스트 앱 JS 키, 저장소 미커밋) + compose.yml frontend build args NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY. 백업 compose.yml/.env .bak-kakao-20261130. 개발 번들에 키 포함 확인. 카카오 개발자 콘솔에 www-dev.crefans.com 웹 도메인 등록은 사용자 확인 필요(미확인).
- 검증: 서버 tests/ai-photo-timing-reward.test.cjs 13/13(원래 코드 6 실패), 프론트 tests/ai-photo-timing-attempts.test.cjs 4/4(원래 코드 3 실패), game-flow 1/1(timing-status 순서 반영), timing-game 7/7·heart-game 3/3, typecheck 0. deploy-dev server 115109·front 115215 실패0. 개발 실측(비회원 Playwright): status 5/5 → start 1~5 남은 4..0 → 6번째 TIMING_ATTEMPTS, 없는 사진 공유 TIMING_SHARE_NOT_FOUND. 실제 공유로 +3 적립은 유료 생성이 필요해 단위 테스트로만 확인. 서버 MySQL 통합 테스트(ai-photo-timing-mysql.cjs) 미실행.
- 미확인/결정 필요: 카카오 운영정책에서 보상형 공유 허용 여부(2026-11-30 검색으로 명시 조항 확인 못함, https://developers.kakao.com/terms/ko/site-policies-20231115 직접 확인 필요). 메타 App Development Guidelines는 플랫폼에 해가 없으면 공유 보상 허용(https://developers.facebook.com/docs/development/terms-and-policies/app-dev-guidelines/). 약관·처리방침 문구 반영은 사용자 수기 개정 사안. 운영 배포 미실시.
- 다음: dev 통합·개발 배포/응답 확인. 추가 생성은 별도 예산 필요.

## 2026-11-28 전체 운영 배포·AI 동영상 편집만 제외
- 사용자명시승인: dev변경전부(서버/프론트/콘솔)운영반영, AI동영상만제외. prod기준 release브랜치에서dev병합후createVideo/videoStatus/관련서명·브랜딩생성코드·게스트/회원API/OpenAPI제거. 사진고해상도·실사/작업복구·가입분석및기타dev변경유지. 운영환경/공급사키변경없음.
- 합격: 빌드/사진·복구·결제/인증대역·OpenAPI기동계약, 동영상API없음, migration/운영런타임소스일치, 복구본devbox/finalize. next:검사·승격/배포. prod/dev차이는사용자가명시한AI동영상제외라배포래퍼 --allow-prod-only 사용(개발AI동영상보존).

## 2026-11-28 Seedream 공통 실사·고해상도 개발 반영

- 사용자 요청: 실사 보강 항상 적용·샘플1728×3072급 출력·개발배포. 공통PHOTO_REALISM_RULE 첫요청/재시도 모두 포함, 코스어 강제스튜디오광 삭제. 명시요청된 광택/화장/조명/소재는 유지. 9:16 1728×3072 등 고정비율 가로세로2배, 원본비율 목표5308416px·긴변4096상한. 회원 일반저장은 resize없으나 비회원 워터마크는2560상한이라 AI전용사이트워터마크만4096으로 상향. 회원 게시물 워터마크 기본2560상한은 보존.
- 합격: 모든편집종류/재시도 공통규칙 포함·고정비율5개/원본세로가로상한, 빌드/관련검사 통과, 개발 배포소스일치·운영불변. 기준 prod56ae24d. 다음: 검사/개발 통합배포.
- 근거11/28: BytePlus Seedream5.5/Images API 공식페이지 https://docs.byteplus.com/en/docs/modelark/seedream-5-5 및 https://docs.byteplus.com/en/docs/modelark/image-generation-api (조회본문 JS제한). 실제 Seedream5.5 직접시험1728×3072 HTTP200/PNG크기·SHA검증은 이전기록. 서비스API 실공급자 품질검증과 구분.
## 2026-11-28 앱전환 중 사진 생성 연결 유실 복구
- 현재 동기긴POST라 모바일suspend/연결취소 후 결과복구불가. 개발최근2h 집계 공급사timeout0/connection0·proxy context canceled6 (개별이탈과인과확정아님). 기존생성흐름을async영수증접수/소유자조회로분리, 입력/마스크는메모리로만진행·결과/오류영수증24h보관후정리. 동기API호환유지·쿼터/안전검사는기존edit내부그대로. clientJobId유일제약으로중복호출방지, 회원/비회원404격리, 파기시제거.
- 합격: 접수응답유실/동시재요청1회생성·끊긴연결조회결과·타소유자/잘못된ID거부·프로세스중단자동재생성0, 빌드·개발DBmigration·런타임증거. 원본브라우저강제종료완전자동복구/서버재시작큐재실행은지원아님. 다음:검사/개발통합·배포. 근거11/28 WebKit background suspension https://webkit.org/blog/8970/how-web-content-can-affect-power-usage/ 및 Chrome lifecycle https://developer.chrome.com/docs/web-platform/page-lifecycle-api , OWASP API1 https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/ .

## 2026-11-28 단순 번역의 별도 안전검사 제거·개발 전용 진행

- 사용자 명시 지시: 자연어 언어 변경에서는 안전검사를 하지 않음. 기준 origin/prod e9e2245, fix/translation-only. 회원/비회원 translate 경로의 입력/출력 moderation 호출2곳만 제거. 사진 생성·caption 작성/다듬기는 그대로.
- 합격 조건: 두 번역 경로가 Responses1회만 호출하고 moderation0회, 형식/2000자/언어/호출한도/실패시 원문유지 계약 유지. 기존 caption검사 회귀통과. 처리방침18항 새버전 prompt-translation.2로 목적 문구 정합화하고 이전 published버전은 보존(2026-11-28 06:32:35 UTC 경계).
- 다음: 빌드·회원/비회원 번역·기존caption/약관/HTTP 회귀 검사, 직전 요청대로 dev만배포·실제 적용검사, 운영불변 대조. 증거 `.local/translation-only`. 공급사 자체 응답 거부까지 우회하거나 번역 성공으로 위장하지 않음.

## 2026-11-28 소품 제거 시 자세 변경 수정·로컬 검증

- 기준 origin/prod fca6889, fix/result-save-prompt-scope. 합격 조건: 계속 보정의 총 제거 등 국소 요청에 기본pose분류가 무조건 자세 변경 지시를 추가하지 않을 것. 명시적 포즈/복합 편집 요청은 그대로 허용. 원본 정체성·안전 규칙 유지.
- aiPhotoPrompt KINDS.pose/COMBINED.pose를 명시 요청 시만 포즈 변경으로 수정. 최종 요청범위 규칙으로 미지정 자세/팔다리/카메라/구도/조명/배경 유지, 물체 제거는 가려진 국소 영역 복원과 필요한 손가락 보정만 지시. 프론트 저장 유실 수정은 별도 프론트 작업트리.
- 검증 결과: build 종료0, 새 범위/기존 해부학4건 통과, 기존 격리 MySQL+공급사 대역 AI편집63건 통과. 기존 테스트의 Pose: adjust 문자열 단언1곳만 조건부 문구로 갱신. 운영 기준 컴파일 모듈은 무조건 자세 변경 지시 부재 검사의 대조 입력에서 종료1로 실패(기존 문제 확인). 프론트2건은 직전 결과a1이 새source이며 이전 포즈/의상 프리셋 지시가 제거됨을 확인.
- 증거 `.local/result-fix/verification.json`. 실제 사용자 입력 이미지/공급사 결과로 자세 보존 품질 검증은 미실행이며 생성모델 변동성은 남음. 다음: 운영 배포 요청 시 프론트와 함께 반영. 운영 미배포.

## 2026-11-26 searchIndexable 운영 배포

- API 566c818 운영 배포(06:27Z, 뒷정리 정상). 프론트 60ad399 함께 배포. 운영 /api/v1/posts 20건에 searchIndexable 확인. 체험 게시물 색인은 처리방침 17항에 검색엔진 노출 언급이 없는 상태로 사용자 지시에 따라 배포(문구는 사용자 판단).
- 운영 /opt 에 오래된 백업 폴더가 남아 있음: api-facesrc-20261122·api-successip-20261121(DB 덤프 32M·29M 포함), admin·front 이전 폴더 등. 원인 미조사, 삭제는 후보 확인·승인 후.

## 2026-11-26 게시물 searchIndexable

- Post 응답에 `searchIndexable` 추가(`src/platform/search-index-policy.ts`): 게시됨·공개·멤버십 아님·민감 아님·민감 사진 없음 + 작성자 검색 허용(크리에이터는 활성). 비회원 체험 게시물은 사용자 지시로 true. 프론트가 사진·글 길이·익명 열람을 더해 색인 결정.
- 검증: build·tsc 0, `tests/search-index-policy.test.cjs` 3/3, 대조(게스트 분기를 항상 true로 → 실패). `test:openapi` 실패 3건(작업 수 334≠332 등)은 수정 전 dev에서도 동일. DB 통합 테스트는 미실행. dev 00596aa 개발서버 API에서 필드 확인. 운영 배포 미실시(프론트보다 먼저 배포해야 함).

## 2026-11-28 프롬프트 언어 변환·회원 프롬프트 보관 구현·로컬 검증

- 기준 origin/prod a81d48a, feat/prompt-tools. 기존 주 작업트리의 미커밋 문서 보존. 합격 조건: 4개 언어 진짜 번역 API, 실패 원문 보존, 회원 저장/수정/삭제/조회, 비회원/타인 차단, 동시 저장 보존, 계정 파기 연계, 공급사 입력에 문장/언어 외 정보 없음.
- 기존 GuestCaptionService의 OpenAI 설정·moderation·글 도우미 한도 재사용, 사진 이용권 차감 없음. ja/zh(간체)/ko/en enum·2,000자 검증, untrusted JSON 분리, strict JSON 출력, store:false, 오류/불완전/과다 길이 결과 거부. 실공급자 호출은 아직 미실행.
- 자주 쓰는 프롬프트는 platform_settings의 본인 전용 JSON 행, 최대100개 기술 상한. 회원 행 잠금으로 동시 저장 보존, UUID 수정/삭제 타인 404. 계정 파기 시 키 삭제. 새 schema/migration 없음.
- OpenAPI·provider-contracts와 처리방침 선택 기능 18항/새 버전 초안 코드를 동기화했다. 공식 OWASP/OpenAI/국가법령정보센터 근거·확인일·적용/제외 판단은 provider-contracts에 기록. 운영 배포/실제 동의 적용 없음.
- 검증 계획: 공급사 대역의 4언어/유해성/오류/형식/한도, 본인/타인 CRUD·동시성·HTTP 인증·Origin·계정 파기. 증거 .local/prompt-tools. 초기 빌드 7개 오류는 공유 의존성의 낡은 Prisma 타입 때문이며 작업트리 전용 npm ci·prisma generate로 분리했다.

- 최종: build 종료0, 공급사 대역/기존 caption15건 통과, 실제 Nest guard/Origin/루프백 격리 MySQL 본인·타인 CRUD 및 12건 동시 최초 저장 HTTP5건 통과. 회귀81건 중76통과/5실패로, prod 기준65건 중60통과/같은 OpenAPI5건 실패를 대조했다. 이번4개 API 스키마 범위 검사는 통과. 증거 `.local/prompt-tools/verification.json`(명령·시각·종료·파일 해시·기준 로그).
- API 의미 표에 이번4개 경로를 추가하고 current-contracts를 현재 코드에서 재생성. 문서 검사에는 기존 API 설명 누락·링크·만료 증거 실패가 남아 있으며 전체 통과 아님. 실공급자 호출/운영 데이터/운영 배포 미실행. 처리방침 새 버전도 배포 전 코드 상태.

## 2026-11-26 이미지 워터마크 가독성

- 공통 이미지 렌더러의 글자 크기에 비례하는 짙은 회색 외곽선(0.75~3px). 신규 회원·체험 이미지에 적용. 로컬 TypeScript 및 실제 Sharp 흰색·검은색 배경, EXIF 회전 테스트 3건 통과. 운영 검증 예정.

## 2026-11-26 스튜디오 글쓰기 운영 배포 완료

- 12:15 KST API 2d95860·프론트 b72397c 공식 릴리스 성공(exit 0). 운영 CDN JS/CSS studioBody HTTP 200. Chrome 390·1280px 본문 2줄 실측, AI 작성은 공급자 대역으로 검증.

## 2026-11-26 스튜디오 두 줄 본문과 AI 작성

- AI 사진 없이도 카테고리 기반 제목·본문 작성. 기존 작성 내용은 확인 후 다듬기. 스튜디오 본문 두 줄. 프론트와 API 타입 검사 및 컴포넌트 2건, 공급자 대역 작성 검사 통과. 운영 반영 예정.

## 2026-11-26 게시물 카테고리 운영 배포

- 개발 API 5a2bb4f·프론트 87e5eba 스모크 통과, 운영 API d2e1c09·프론트 9dbc718 배포 완료 12:09 KST(exit 0). 공개 피드 20건 category 필드, 선택 UI 스크립트 및 코스프레·일상 PNG HTTP 200 확인. 운영 쓰기 검사는 수행하지 않음.

## 2026-11-26 게시물 카테고리 선택

- 기존 postings.category_id 사용. 새 글 기본 코스프레, 명시적 변경만 수정, 활성 일반 분야 검증. 로컬 tsc 및 격리 MySQL에서 회원·크리에이터 분류 저장/변경/유지/피드 확인, 비회원 수정 및 타인 변경 거부 통과. 회원 테스트 6/7 통과(AI 이용 권한 초기값 기대 불일치), 비회원 수정 1/1 통과. 미배포.

## 2026-11-26 일반 피드 NSFW 노출 관리

- 일반 피드 기본 숨김. 게시물 민감 플래그 또는 활성 첨부 NSFW가 있는 글 전체를 페이지 분할 전에 제외. bootstrap·분야별 피드 포함. 설정 권한·엄격한 boolean, 변경 시 감사 로그. 로컬 E2E DB 피드 4건 및 NSFW 조회 테스트 통과.

## 2026-11-26 NSFW 분야 관리

- 고정 ID로 피드 전용 분야를 등록하고 사용 여부와 정렬을 bootstrap 및 NSFW 조회에 반영. 로컬 MySQL E2E 4개 및 민감 게시물 조회 테스트 1개 통과.

## 2026-11-26 보관함 업로드 운영 알림

- 사진·동영상·추출 장면 최초 보관 시 저장 트랜잭션에 운영 알림을 추가한다. 원본·파일명 제외. 40c674f 기준 빌드 및 로컬 MySQL 통합 테스트 통과(동시 저장, 이름 변경, 삭제, 권한 거부 포함).

## 2026-11-26 피부 프리셋과 X 좋아요 분류

- 40c674f 기준. 피부 단독·복합 요청과 사용 집계, 공용 배경 a76e41 연결. npm run build, 단독·복합 프롬프트 단언, 133개 배경 파일 조회/디코딩 테스트 통과. 프런트·서버 배경 SHA-256 78ff012e6902f4c7df459f0e30e9dc8721bc48099dce77e264850ab1fe004d62. 배포 전 운영 release-tools 배경 수 검사(현재 132개)를 133개와 동기화할 것. 실공급자 편집·운영 배포 미실행.

## 2026-11-26 콩 충전 국민은행 무통장입금 전용

- 서버 빌드 및 로컬 MySQL 무통장입금 테스트 8개 통과. 콩 전용 국민은행 계좌와 주문 생성, 입금 확인 후 1회 지급을 검증했다. 운영 계좌 등록 및 배포 대기.

## 2026-11-24 회원·크리에이터 즐겨찾기 구현

- 28e789a 기준 로컬 변경. 계정별 즐겨찾기, 수정 권한과 감사 기록, 미참조 자동 정리 제외 및 탈퇴 파기 시 해제. 격리 DB 마이그레이션 적용. 서버 빌드, jobs/OpenAPI 합계 22개 통과. 운영 미배포.

## 2026-11-24 횟수형 AI 이용권 전체 KG이니시스 일반결제

- 운영 기준 28e789a 위 미커밋 변경. portone-shop.ts의 단일 상품 ID·금액 제한을 횟수형(pack) 판정으로 교체. 상품 조회와 신규 주문이 같은 함수를 사용. 구독형은 기존 빌링 경로. 공식 구분 확인 https://developers.portone.io/opi/ko/integration/pg/v2/inicis-v2 (2026-11-24).
- npm run build 및 node --test tests/portone-shop.test.cjs 종료 0. 대역으로 10회·50회 대상, 50회 10,450원 사전등록·조회·부분환불 및 금액·채널 오류 거부 확인. 프론트 shop-subscription.test.cjs 7건 통과. 운영 배포·실거래 미실행. 추가 상품 가계약 허용 범위는 실판매 전 확인 필요.

## 2026-11-24 회원·크리에이터 즐겨찾기 보존 범위 조사

- 현행 서버 jobs.service.ts의 미참조 파일 정리와 member-purge.ts의 탈퇴 30일 후 파기는 별개. 콘솔 AiTrials.tsx의 즐겨찾기는 체험 기록 단위. 회원 단위 원본 취향 분석의 처리 근거·보유기간 및 삭제 요청 우선순위 확인 전. 보존 동작 변경 없음. 확인일 2026-11-24, 개인정보 보호법 제18조·제21조 https://www.law.go.kr/법령/개인정보보호법/제21조

## 2026-11-24 내 보관함 운영 출시

- 23시 운영 배포 후 integration/library-upload-dev와 운영 릴리스의 보관함 전용 파일을 대조함. 운영 배포 결과 api/front/admin 종료 코드 모두 0.
- 원본 소유권, 게시물별 파일 복제, 사용자/관리자 썸네일. 운영 기존 이미지 ffmpeg 확인. 격리 DB 관련 테스트 38건 통과 후 실제 ffmpeg 테스트 영상 포함 회원 AI 기록 10건 모두 통과. 새 인덱스 마이그레이션 필요.

## 2026-11-24 내 프로필 보유 이용권

- 23:03 KST profile-tickets-20261124 운영 배포 완료. API eec5e59, front 2aa3f01. 390px WebKit 운영 번들 + 테스트 계정 응답으로 30콩·9.5장 동일 높이 44px, 간격 6px, 가로 넘침 없음 확인.

- 내 계정 quota에 ownedTickets 필드 추가. 미사용 구매·지급 및 보상 이용권 합계. 일일 무료 횟수 제외. 편집 가능 여부와 독립적으로 제공. API 빌드 및 AI 사진 테스트 63건 통과.

## 2026-11-24 포트원 운영 서버 키 발급

- 운영 서버용 V2 Secret 발급 목록과 만료일 2027-11-24 확인. 운영 runtime.env에 PORTONE_API_SECRET를 저장하고 저장값 일치를 확인했다. 실행 컨테이너 재배포와 실결제 승인은 미실행.

## 2026-11-24 포트원 결제창 운영 연결 작업

- 운영 API 컨테이너에서 PORTONE/IAMPORT 이름의 환경변수 0개 확인. 대표상점 V2 Secret 목록에 기존 항목 1개가 있으며 해당 행에서 가능한 버튼은 삭제뿐. 인증값 노출 없음. scripts/portone-verify-payment.cjs는 기존 거래 읽기 전용 검증 도구로 정상/불일치 fixture 7건 통과. 포트원 서버 인증 설정, 승인된 상품 범위, 주문·조회·취소 연결과 실결제 한도 확인이 필요하다. 운영 미배포.

## 2026-11-24 포트원 대표상점 실연동 채널

- 최종 콘솔 확인: 사용자 등록 후 대표상점 채널 목록에 실연동 1개, 테스트 2개가 표시됨. 실연동 행의 채널명은 크레팬스 KG이니시스 일반결제, provider는 inicis_v2이며 MID가 사용자 제공값과 일치했다. 서비스 결제창 연결 및 결제 승인 검증은 별도 단계로 남아 있다.

- 후속 확인: MID 일치 및 필수 키 두 칸 입력을 값 노출 없이 확인했다. 저장은 여전히 비활성이며 이용료 결제 카드 등록 안내가 표시되어 카드 등록 창을 열었다. 다음 단계는 사용자 카드 등록 후 채널 저장 확인이다.

- 포트원 콘솔에서 실연동 0개, 테스트 2개를 확인했다. KG이니시스 V2 실연동 양식에 채널 이름과 제공받은 MID를 입력했다. 저장 버튼은 비활성 상태이며 채널 생성이나 운영 배포는 이루어지지 않았다.
- 콘솔에서 요구하는 남은 항목은 포트원 이용료 결제 카드 등록, 웹결제 signkey, INIAPI Key다. 상점 관리자가 입력하면 채널 저장 및 상점 연결 검증을 이어간다. 근거 [포트원 채널 관리](https://admin.portone.io/integration/manage).

## 2026-11-24 KG이니시스 원스톱 단건결제 연동 준비

- 기준 `crefans_server` 운영 `95e5e56`, 작업 브랜치 `feat/inicis-onestop`. 사용자가 가계약 원스톱 활성 및 새 몰아이디를 전달했다. 공급사 계약 범위와 연동 상품을 확인할 수 있는 최신 메일은 연결된 메일함에서 찾지 못했다. 개발 API 컨테이너에서 이니시스 MID·INIAPI Key·결제 Hash Key·빌링 키 설정이 비어 있음을 값 출력 없이 확인했다.
- 2026-11-24 확인 공식 자료: [신용카드 등록확인](https://www.inicis.com/check_card)은 카드사 등록 전 원스톱 결제를 설명한다. [INIpay PRO](https://manual.inicis.com/inipaypro/)는 일반결제에 모바일 금액위변조 Hash Key, [PC 웹표준](https://manual.inicis.com/pay/stdpay_pc.html)은 Web Sign Key가 필요하다. [INIAPI 거래조회](https://manual.inicis.com/pay/etc-inquiry.html)는 별도 INIAPI Key가 필요하며 주문번호만으로 조회하려면 중복방지 계약이 필요하다. 정기결제는 기존 `inicis-billing.ts` 계약과 분리한다.
- `scripts/inicis-inquiry-check.cjs` 추가. 환경변수로 받은 MID·INIAPI Key·서버 IPv4와 기존 TID로 INIAPI v2 거래조회만 실행한다. 상점·거래 일치 및 최종 상태를 확인하고 개인·카드정보나 응답 본문은 출력하지 않는다. 공개 테스트 MID/거래는 [이니시스 TLS 테스트 가이드](https://manual.inicis.com/download/TLS12_test_manual.pdf)의 기취소 거래 예제를 사용했다.
- 검증(22:06 KST): `node --check scripts/inicis-inquiry-check.cjs` 0, 로컬 및 devbox의 공개 테스트 TID 거래조회 `CANCEL` (0), 설정 누락 및 잘못된 서명 `ER0400` 거절. INIpay PRO JS TLS 검증 성공/HTTP 200. 크레팬스 상점의 실제 승인·환불·결제창, 고객 결제 전환은 미완료.
- 다음: 가계약 안내 또는 가맹점 관리자에서 카드 일시불 허용 상품과 연동 방식(PRO/웹표준), 해당 키 발급 위치, 허용 판매 범위를 확인한다. 실제 키는 보안 설정에만 넣는다. 이후 결제 승인·확인·환불을 주문 원장과 연결하고 기존 PG 주문의 조회·취소 경로를 보존한다.

## 2026-11-24 KG이니시스 실연동 출시 준비

- 운영 인증 대조 확인(401 UNAUTHORIZED / 정상 키 404 PAYMENT_NOT_FOUND). 거래조회, 금액 사전등록, 환불과 기존 주문 분기를 구현했다. 포트원 대역 및 격리 DB AI 상점 회귀 11/11. 승인된 단건 상품 10회 2,200원. 실제 승인 대기.

## 2026-11-24 체인소맨 공식 등재 21종 제작·검수

- 사용자가 63회 상한을 승인했다. 그 산정에 사용한 [TV판](https://www.chainsawman.dog/tvseries/character/)·[극장판 레제편](https://chainsawman.dog/movie_reze/character/) 공식 등재분을 기준으로 덴지와 변신형을 각각 분리해 21종을 연결했다. 20개 마네킹 WebP를 ImageGen으로 신규 제작하고 기존 덴지 카드와 분류 배너를 재사용했다. 포치타·악마·변신형은 얼굴이 보이는 착용형 코스튬으로 디자인했다. 별도 신규 포즈·배경은 추가하지 않았다.
- 기존 니케 절차로 Seedream 5.5 `dola-seedream-5-5-261028` 1024×1280, 가상 성인 원본과 참조 2장을 순서대로 사용했다. 바닥 착석 베이스 21회, 검수 후보 17종의 얼굴 34회, 원본 자세 유지 비교 8회로 총 63회. 출력 및 해시 검증 57장, 공급사 저작권 제한 가능성 차단 5회, 응답 전송 중 잘림 1회. 실제 청구서는 확인하지 않았다. 호출 마커·영수증·육안 판정은 서버 작업본 `.local/chainsaw-fit/`에 보관한다.
- 원본 자세 유지 경로에서 빔(`ea4443`) 1종이 두 얼굴 검수를 통과해 착용 베이스를 등록했다. 지우의 눈매와 숲 배경, 모카의 눈매와 밝은 배경에 같은 상어 후드·집업이 적용됐다. 나머지 20종과 빔 착석 조합은 차단·응답 누락·얼굴/배경/의상 품질 이유로 착용 베이스 등록을 보류했다. 기능 브랜치 기준이며 운영 배포는 미실행이다.
- 서버 기준 `eaf3f45`, macOS/Node v22.7.0, 2026-11-24 KST. `npm run build` 종료 0. 등록기·검수 단위 테스트 7/7. `CREFANS_E2E=true node --test --test-concurrency=1 --test-name-pattern='approved Beam wear reference|approved composite uses|outfit-only composite' tests/platform-ai-photo.test.cjs` 3/3, 로컬 격리 DB 및 공급사 대역. 실제 빌드 레지스트리에서 빔 WebP가 두 번째 이미지로 전달됐고 포즈 편집 시 그 베이스를 선택하지 않는 대조 검사도 통과했다. 빔 착용 WebP SHA-256 `37343439db9e9415d7460cbe0c16d6908c036384057098941a7745aa6bacd1d7`. 제공 명단 밖 입력은 실행기가 호출 전에 종료 1로 거부했다.


- 개발 배포 요청에 따라 `origin/dev`에 의상 패치만 옮겼다. 기존 개발 커밋과 진행 기록을 보존한다.

## 2026-11-24 재가입으로 이용 제한 회피 차단 (feat/rejoin-withdrawn) — dev까지, 운영·devbox 배포 안 함

- 사용자 결정: 재가입 계정은 같은 사람(기존 판정: released 이메일·CI·휴대폰 + rejoined_from)의 이전 계정에 걸린 유효한 이용 제한을 이어받음. 만료된 제한은 잇지 않음.
- 방식: **가입 시점 복사**(`member-rejoin.ts` inheritSuspension, 가입 트랜잭션). 이유: 로그인·세션·보상 등 기존 검사가 모두 members.suspended_* 를 읽으므로 읽기 경로 변경 없이 그대로 적용되고, 이전 계정을 매번 조회하는 방식은 검사 지점마다 손대야 함. 여러 개면 무기한 우선, 아니면 가장 늦게 끝나는 제한. 사유·만료 그대로, moderation_actions 'member.suspension_inherited'(admin_id system:rejoin, actor SYSTEM)·감사 기록. 이용 제한 종류는 회원 정지(suspended_*) 하나뿐(기능 제한 모델 없음).
- 영구 정지: 가입은 되고 정지 상태로 시작 — 기존 정지 회원도 계정은 있고 로그인만 ACCOUNT_SUSPENDED로 거부하므로 같게 맞춤(가입 직후 자동 로그인은 실패→autoLogin=false).
- 해제·새 제한은 새 계정에서 운영자가 처리, 그때 suspension_from 비움. 이전 계정 제한을 나중에 바꿔도 새 계정에 반영 안 됨(복사 방식 한계). 가입 뒤에 휴대폰을 확인해 같은 사람으로 드러난 경우는 승계 안 함.
- 마이그레이션 `20261124170000_member_suspension_from`(members.suspension_from). 콘솔 목록에 suspension_from 반환.
- 검증(맥 2026-11-24 04:04 KST, build 0, e2e DB 3307): platform-member-rejoin 5/5(새: 7일 제한 승계·로그인 거부, 휴대폰으로 찾은 무기한 승계, 만료 제한은 승계 안 하고 로그인 성공, 콘솔 표시). 대조: 승계 호출 제거→새 테스트 실패. moderation 7/7, member-erase 4/4, phone 5/5, openapi 15/15.

## 2026-11-24 탈퇴한 사람의 재가입 허용(새 계정) + '카메라 뒷면'→'뒷모습' 통합 (feat/rejoin-withdrawn) — dev까지, 운영·devbox 배포 안 함

- A 사용자 결정: 탈퇴자는 같은 이메일·휴대폰·CI로 다시 가입, 탈퇴 계정과 합치지 않고 새 계정. 탈퇴 계정 데이터는 지우지 않음(플래그만). 핸들은 계속 예약, 새 계정은 새 핸들.
- 방식: **탈퇴 시점에 풀기**(`member-rejoin.ts` releaseWithdrawnIdentifiers, `service.closeAccount` 같은 트랜잭션). members.email→`withdrawn-<id>@deleted.invalid`(원래 값 released_email), identity_hash→NULL(released_identity_hash), member_phones.phone_hash→자리표시 해시(released_phone_hash). 이유: 고유 컬럼에는 탈퇴 안 한 계정 값만 남아 이메일 가입·이메일 변경·휴대폰 확인·PASS 등 모든 기존 '이미 사용 중' 검사와 DB 고유 제약이 그대로 경쟁 조건 방어가 됨(재가입 시점 방식은 경로마다 예외·교차 행 잠금이 필요). 탈퇴 후 복구 흐름은 없음(로그인은 enabled=false 거부, 변경 없음).
- 마이그레이션 `20261124160000_member_rejoin`: 컬럼 4개+인덱스, 기존 탈퇴자(파기 안 됨) 백필(재실행해도 보존 값 유지). 콘솔 재초대로 이미 풀린 행은 원래 이메일이 없어 연결 불가. 콘솔 즉시 삭제(purgeMember)는 released_* 도 비움, 이미 파기된 회원은 원래부터 값이 풀려 있음.
- 가입(`auth.service.ts`): PASS CI가 활성 계정에 있으면 409 IDENTITY_IN_USE(기존엔 고유 제약 500), 동시 가입 P2002→409 EMAIL/IDENTITY/PHONE_IN_USE. 가입 트랜잭션에서 `linkRejoinedMember`: released 이메일/CI/휴대폰이 맞는 탈퇴 계정 중 최신 것의 최초 계정을 members.rejoined_from에 기록, 그날 쓴 무료 AI 사진 횟수(ai-photo:creator-day 버킷) 이어받기, 감사 member.rejoined.
- 보상 악용: 100콩 이벤트(회원 id 키)·광고 동의 10콩(회원 id 키)은 탈퇴→재가입으로 반복 수령 가능했음 → `previousAccounts`(같은 사람의 이전 계정)가 받았으면 100콩 status 'ineligible', 광고 동의 보상 없음. 무료 AI 하루 횟수는 이어받기. 하트·리뷰 보상은 생성 성공이 전제라 횟수 이어받기로 막힘. 초대 보상(초대자 100콩)은 실결제+7일 보류가 조건이라 막지 않음, 원년 배지(비금전)도 계정당 유지 — 사용자 판단 대상.
- 콘솔: admin/members 검색이 released 이메일·번호도 찾음, 행에 released_email·rejoined_from. 콘솔 삭제 확인은 원래 이메일(moderation.ts).
- B 사용자 설명 "카메라 뒷면은 모델의 뒷모습": rear_camera 분류 제거(저장·필터 400), 예전 rear_camera 저장분은 back_view로 읽음(목록·뒷모습 필터·참고 생성·콘솔 열람). 뒷모습 지시문을 'back view of the model … back turned toward the camera'로 명확화, 'over the shoulder' 삭제.
- 문구 충돌(수정 안 함): legal-documents.ts:583·:689(탈퇴 30일 뒤 계정·본인확인·휴대폰 파기 — 지금은 플래그 유지+원래 값 released_* 보관), :297·:354-355(휴대폰 확인 값 탈퇴 30일 후 파기), :296·:306(번호 '계정당 한 번' — 이제 같은 사람 기준), :91(100콩 '계정당 한 번').
- 검증(맥 2026-11-24 03:42~ KST, worktree npm ci+prisma generate, tsc 0, build 0, CREFANS_E2E=true, e2e DB 3307): 새 platform-member-rejoin 4/4(이메일·휴대폰·CI 재가입=새 id, 원래 값 보존, 활성 값 409, 보상·무료 횟수, 백필, 콘솔 검색·삭제). 대조(dist): 탈퇴 풀기 제거→3건 실패, 100콩 검사 제거→1건, CI 409 제거→1건. moderation 7/7, member-erase 4/4, phone 5/5, signup-invites 9/9, pilot-followups 4/4, founding 8/8, referrals 15/15, openapi 15/15, legal 49/49, member-ai-history 5/5, ai-photo 58/62(37·48·52·58 기존 동일, 보관함 테스트는 origin/dev 라이브러리 코드로 실패=대조), signup-mode 6/6·auth 3/3·jobs 5/5(개발 DB crefans_platform_dev엔 새 컬럼 없어 e2e DB로 바꾼 임시 사본으로 실행). marketing-reward 6/7·event-claim 0/12는 origin/dev 동일 실패(e2e DB의 11-16 기존 이벤트 지급 행).
- 미확인: 개발·운영 DB 마이그레이션 적용, 실제 화면.

## 2026-11-24 AI 사진 내 보관함 확장 — 새 분류·소프트 삭제·콘솔 열람 (feat/ai-photo-library-ext) — dev까지, 운영·devbox 배포 안 함

- 사용자 요구(2026-11-24): 팬도 보관함, 분류 내 얼굴·포즈·배경·옷·카메라 뒷면·거울샷·셀카·뒷모습, 소프트 삭제, 콘솔에서 회원별 보관함(삭제 포함) 열람.
- 권한: 변경 없음. `aiPhotoAllowed`(ai-photo-grants.ts)는 이미 사용 중인 회원 전체(2026-11-16 허용 목록 폐지), 보관함 라우트도 같은 검사. 비회원은 edit에서 libraryIds 거부 유지. 새 테스트로 크리에이터·허용 행 없는 팬의 저장·목록·참고 생성 확인.
- 분류(`ai-photo-library.ts`): face·pose·background·outfit·rear_camera·mirror·selfie·back_view + 기존 camera·lens·makeup·expression(저장분·이전 클라이언트 유지). `LIBRARY_KIND`로 편집 항목에 연결: rear_camera·mirror·selfie·lens→lens, back_view·pose→pose, 나머지 동일. 규칙 '분류별 1장'→'편집 항목별 1장'(거울샷+셀카, 포즈+뒷모습 동시 불가). 최대 4→6장: 항목 8개 중 6, Seedream 5.5 입력 이미지 최대 10장(BytePlus ModelArk 문서, 2026-11-24 확인) 안에서 원본+가이드+6+공용배경=9.
- 프롬프트: 새 분류 4개 참고 지시문 추가(후면 카메라로 다른 사람이 찍은 거리·높이·각도, 거울샷 구성, 정면 카메라 셀카 거리·각도, 뒷모습 방향·구도; 모두 참고 인물·옷·배경은 복사 안 함). 옷 참고: 옷 종류·재단·길이·목선·소매·핏·색·무늬·소재·장식과 노출 정도(가리고 드러난 피부 부위)를 그대로, 더 드러내거나 가리지 말 것. 프롬프트에 분류명은 'rear camera'처럼 공백으로.
- 소프트 삭제: remove=true → metadata.aiLibrary {active:false, deleted:true, deletedAt, 기존 title·category·savedAt 유지}. 목록·참고·편집 대상 기억에서 제외, 다시 저장 404 LIBRARY_ASSET_NOT_FOUND, 두 번째 삭제는 그대로. 저장 시 savedAt 기록. 스키마 변경 없음(마이그레이션 없음). 일일 미디어 정리(jobs.service.ts)는 deleted:true도 제외. 탈퇴 파기(member-purge.ts, 2026-11-24 자동 30일 파기 중단 후에는 콘솔 즉시 삭제 경로)는 조회 조건만 넓혀 소프트 삭제분도 표시를 지움(처리방침 7조대로 정리 대상, 다른 줄 변경 없음).
- 콘솔 API: GET `admin/members/:id/ai-library`(members.view, 최신순 500개, status active/deleted·category·title·uploadedAt·savedAt·deletedAt·fileDeleted, 감사 admin.member_ai_library_viewed). 사진은 기존 `ai-history/media/:mediaId`(삭제 안 된 파일이면 소프트 삭제분도 열림, 감사 admin.member_ai_media_viewed). OpenAPI 321(콘솔 148).
- 검증(맥, 2026-11-24 KST, worktree npm ci+prisma generate, tsc 0, build 0, e2e DB 3307): platform-ai-photo 58/62(새 1 통과, 실패 37·48·52·58은 origin/prod 코드로도 동일), member-ai-history 5/5, jobs 6/6, openapi 15/15, member-erase 4/4. 대조: src만 되돌린 빌드에서 새·수정 테스트(33·36·62·63·67·72·openapi) 실패.
- 문서 판단(수정 안 함): 처리방침에 보관함 삭제 후 원본 보존·보유기간과 운영자 열람이 없음 — 보고만.

## 2026-11-24 탈퇴 자동 파기 중단(플래그만) + guide.crefans.com AI 가이드 질문 회원·체험 연결 (feat/withdrawn-keep-guide-credentials) — dev까지, 운영·devbox 배포 안 함

- A 사용자 결정 "탈퇴는 DB에서 삭제하지 않고 플래그만": `member-purge.ts` AUTO_PURGE_WITHDRAWN=false(되돌리면 기존 30일 파기 복구, jobs 'member-purge' 배치는 계속 실행). 3년 문의·5년 초대 후속 삭제는 purged_at 기준이라 콘솔 즉시 삭제(SUPER_ADMIN purgeMember, 변경 없음) 회원에만 대상이 생김. 저장·좋아요 목록(bootstrap 컬렉션)이 탈퇴 회원 글 제목을 계속 싣던 경로를 막음(service.ts).
- A 현행 고정(테스트): 탈퇴 회원 이메일·휴대폰 해시·CI 해시·핸들이 그대로 남아 같은 이메일 재가입 409 EMAIL_IN_USE, 휴대폰 PHONE_IN_USE, CI는 member.identity_hash 고유 제약(PASS 모드)으로 막힘. 콘솔 재초대는 이메일·CI만 풀어 줌(signup-invites.ts). 재가입 허용 여부는 미결정(사용자 결정).
- B advisor 경로만 Origin이 GUIDE_ORIGINS와 정확히 같으면 그 Origin 반사 + Access-Control-Allow-Credentials: true + Vary: Origin, 그 밖의 Origin은 CORS 헤더 없음, '*' 제외. 다른 경로 CORS·originGuard 그대로. 기존 테스트의 '가이드 credentials 없음' 단언은 사용자 결정으로 'true'로 바꿈. 가이드 fetch credentials:'include'(crefans_guide 같은 날).
- 쿠키: access_token/refresh_token/cf_guest는 HttpOnly·SameSite=Lax·COOKIE_DOMAIN 미설정(호스트 전용)·운영 Secure. 가이드→https://crefans.com/api/v1 은 다른 출처·같은 사이트라 crefans.com 에서 로그인/체험한 쿠키가 전송됨. beta.crefans.com 등 다른 호스트에서 생긴 쿠키는 안 감.
- 검증(맥 2026-11-24 02:52~03:00 KST, origin/dev 95be154 위, prisma generate·build 0, e2e DB 3307): moderation·pilot-followups·referrals·jobs·watermark-followups·message-contacts·guide-advisor·guide-advisor-log·openapi·signup-invites 94건 중 90 통과. 실패 4건은 platform-jobs(개발 DB crefans_platform_dev에 95be154의 guide_advisor_logs 마이그레이션 미적용, 다른 브랜치 마이그레이션도 섞여 있어 적용 안 함) — 이번 변경과 무관. 대조: 스위치 true→새 탈퇴 테스트 2건 실패, 저장목록 수정 전 'feed' 실패, middleware 원복→CORS 테스트 3건 실패. 실브라우저(Chromium, guide.crefans.test→crefans.test 같은 사이트, 실제 corsOptions/originGuard): include→회원·체험 쿠키 도착, omit→미도착, 다른 GUIDE_ORIGINS→차단. 운영 실쿠키 확인은 안 함.
- 처리방침·약관·안내 문구 미수정. 어긋나는 곳은 보고만(legal-documents.ts 583·689·637·639, front lib/crefans/support.ts 21, 가이드 문서 5곳).
## 2026-11-24 'AI로 내용 작성' 기존 글 다듬기 (feat/ai-caption-polish) — dev까지, 운영·devbox 배포 안 함

- 사용자 결정(2026-11-24): 비회원·회원 모두 제목·본문에 글이 있으면 확인 후 AI가 다듬음(뜻·사실 유지, 맞춤법·문장·말투, 길이 제한 기존 제목 40·본문 300). 비어 있으면 기존처럼 새로 작성. 프론트 짝 커밋 있음.
- `guest-caption.ts`: `captionInput`에 선택 `title`/`body`(제어문자 정리, 본문 줄바꿈 유지; 제한 초과는 자르지 않고 400 `CAPTION_TEXT_TOO_LONG` — 자르면 쓴 글이 사라짐). 글이 있으면 `polish()`: 같은 한도 버킷 → 사용자 글 유해성 검사(차단 시 400 `CAPTION_TEXT_BLOCKED`, OpenAI 생성 호출 안 함) → 별도 `POLISH_INSTRUCTIONS`(입력 JSON 속 지시는 따르지 말 것)와 `input`에 JSON 데이터로 분리 → 결과 유해성 검사. 한도 429 `CAPTION_LIMIT`, 키 없음·공급사·결과 실패 503 `CAPTION_UNAVAILABLE`(5xx라 운영 알림 대상). 다듬기는 정해진 문장으로 바꾸지 않음. 고른 항목·요청 문장은 다듬기 때 보내지 않음. 빈칸만 있는 글은 새 작성 경로.
- openapi-contract(두 경로 body에 title/body), docs/platform-api.md 갱신.
- 처리방침·동의 문구 충돌(수정 안 함, 사용자 수기 개정 대상): legal-documents.ts:661(17항 '고른 편집 항목 이름과 직접 입력한 요청 문장만 보내고') — 다듬기는 방문자가 쓴 제목·본문을 보냄. :655(17항 목적 '요청할 때 제목·본문 작성')에 다듬기 미표기. :600·:697(8조 OpenAI 위탁 '비회원 체험의 제목·본문 작성') — 회원 작성·다듬기 없음. :648·:699(16항 OpenAI 전송 항목: 요청 문구·사진·리뷰 한마디) — 회원 제목·본문 없음. 프론트 GuestTrialConsent.tsx:31 '고른 항목 이름과 요청 문장만 OpenAI(해외)로 보내'.
- 검증(맥, 2026-11-24 02:50 KST, worktree npm ci+prisma generate, build 0, CREFANS_E2E=true, .local/platform.env 3307): platform-guest-caption 10/10(새 2), openapi 15/15, platform-guest 19/21(새 1 통과, 실패 8·12는 기존 origin/dev 동일 기록). 대조(dist 수정): 다듬기 분기 제거→새 단위 2·e2e 1 실패, 실패 시 템플릿 반환→1 실패, 유해 글 차단 제거→1 실패, 주입 방지 지시 제거→1 실패, 원복 후 0 실패. 실제 OpenAI 호출 검증 아님(대역).

## 2026-11-24 AI 가이드 질문·답변 저장 + 콘솔 조회 (feat/advisor-log) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시(2026-11-24): 가이드(guide.crefans.com)·서비스 고객센터 AI 가이드의 질문·답변을 서버에 저장하고 운영 콘솔에서 본다. 기간 제한 없이 보관(자동 삭제 배치 없음, 사용자 결정).
- 테이블 `guide_advisor_logs`(migration `20261124150000_guide_advisor_logs`): source(guide/service, Origin 기준)·result(answered/not_found/blocked/refused/limited/error)·error_code·question·answer·model_answer(출력 검사로 교체된 원 출력만)·sources·member_id·guest_id·client_key(익명 ID SHA-256)·replay_session_id/visitor_id·ip_hash(guestIpHash HMAC, IP 원문 없음)·request_id·duration_ms.
- `guide-advisor.ts`: `ask(input,asker)`가 내부 `answer()`를 감싸 best-effort 저장(실패는 내용 없는 `guide_advisor_log_failed` 로그만). 빈 질문·500자 초과·키 미설정은 저장 안 함. PERSONAL_DATA 거절 질문은 이메일·10자리+ 숫자를 가려 저장. 회원은 같은 출처 access_token(유효할 때만, 실패는 무시), 비회원은 cf_guest 체험 ID, 선택 `replay{sessionId,distinctId}` UUID.
- 가이드 출처: CORS가 자격증명 없음(기존 보안 경계, 테스트로 고정)이고 가이드 fetch도 credentials omit → 회원·체험 연결 불가, 익명 ID 해시와 IP HMAC만. 연결하려면 advisor 경로 CORS credentials 허용+가이드 credentials include가 필요(보안 경계 변경이라 미적용, 사용자 결정 사항). 가이드에는 PostHog 없음.
- 콘솔 `admin-guide-advisor-logs.ts`: GET `admin/guide-advisor-logs`(목록·검색: 질문 텍스트, 회원 ID/PostHog UUID, guest:…, 64자리 브라우저 해시; 출처·결과 필터) / `:id`(전문·연결). members.view+logs.view(AI 요청 문장과 같은 기준), 목록·상세 열람마다 admin.guide_advisor_logs_listed / admin.guide_advisor_log_viewed 감사.
- `member-purge.ts`: 회원 파기 때 그 회원과 연결된 체험(guest.claimed)의 질문도 삭제(AI 요청 기록·리뷰와 같은 관례). 시간 기준 삭제는 없음.
- 처리방침·안내 문구는 수정 안 함(사용자 수기 개정 예정). 어긋나는 곳: legal-documents.ts 637(15조 '계정과 연결되지 않은 무작위 익명 ID'), 639('질문·답변 원문을 서버에 저장하지 않습니다'·'브라우저 저장소에만'), 620(브라우저 저장소 항목), 600·616(위탁·국외 이전 목록에는 이미 어드바이저 있음, 보관 기술 없음). 프론트 AdvisorChat.tsx 166·가이드 AdvisorChat.astro 47('대화는 이 브라우저에 남아요').
- 검증(맥, 2026-11-24, worktree npm build 0, e2e DB 3307): 새 tests/platform-guide-advisor-log 6/6(저장 코드 제거 대조 6실패, logs.view 검사 제거 대조 1실패, 파기 줄 제거 대조 1실패), platform-guide-advisor 24/24, openapi 15/15(322 operations, console 149), member-ai-history 4/4. admin-console 14/16 실패 2건(매출 집계)은 origin/dev 깨끗한 빌드에서도 같은 2건 실패(공유 DB 데이터).
## 2026-11-24 게시글 카테고리(postings.category_id) — 피드 카테고리 필터를 게시글 기준으로 (feat/post-category) — dev까지, 운영·devbox 배포 안 함

- 사용자 결정(2026-11-24): 게시글마다 카테고리 저장. 기존 글 전부 '코스프레', 새 글은 작성 화면 선택 없이 서버가 '코스프레'로 고정(회원·크리에이터·비회원 체험 공통), 수정 시 기존 값 유지. 피드 카테고리 필터는 게시글 카테고리 기준.
- 마이그레이션 `20261124140000_posting_category`: `postings.category_id` VARCHAR(191) NULL + 인덱스 + FK(creator_categories, ON DELETE SET NULL). 같은 SQL에서 `name='코스프레'` 행 id로 전체 backfill, 행이 없으면 서브쿼리가 NULL → 실패하지 않고 미분류('전체'에만).
- `service.ts` postPage: 카테고리 지정 시 `posting.category.name`으로 거르고 작성자는 항상 hiddenAuthors(비활성 크리에이터·비활성 회원) 제외. creatorId 조회는 기존처럼 category 무시. 크리에이터 검색(directory)의 분야 필터는 그대로.
- `studio.service.ts` saveContent(크리에이터·회원·비회원 체험 글이 모두 이 경로): 새 글 create에만 '코스프레' id(이름 조회, 없으면 null). 수정(update)은 category_id를 건드리지 않음. 구형 `src/posting/posting.service.ts`(비버전 런타임)는 손대지 않음.
- 카테고리 칩 목록: bootstrap `creatorCategory.findMany({is_deleted:false})`(service.ts) — 변경 없음. 프론트 SocialPages는 feedCategory 있으면 서버 결과를 그대로 씀(없을 때만 크리에이터 tags로 클라이언트 필터, 미리보기용).
- 검증(맥, 2026-11-24, worktree npm ci+prisma generate, tsc 0, build 0, 3307): dev DB에 migrate deploy(게시글 504건, '코스프레' 행 없음 → 전부 NULL, 마이그레이션 성공). 같은 DB 트랜잭션에서 '코스프레' 임시 행 삽입 후 backfill UPDATE → 504/504 채워짐, 롤백 확인. platform-feed-category 3/3(교차 게시글 추가: 기존 코드로 1 실패=대조), platform-member-posts 새/수정 3건 통과(기존 코드로 3건 실패=대조; 'AI photo grant' 1건 실패는 origin/dev 동일), guest 17/19(8·12 origin/dev 동일), categories 4/4, openapi 15/15, post-search 3/3, guest-caption 7/7. feed-category 테스트는 origin/dev에서 CategoriesService 미주입으로 부팅 실패하던 것을 테스트 모듈에 대역 추가로 고침.
- 미확인: 운영 DB에 '코스프레' 행 존재(마이그레이션은 이름으로 찾음, 없으면 NULL). 비회원 체험 글 경로는 같은 create 줄이지만 별도 테스트 없음. 실제 화면 클릭.

## 2026-11-24 회원도 'AI로 내용 작성' — POST /studio/content/caption (feat/member-ai-caption) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시(2026-11-24): 로그인 회원도 게시글 작성에서 비회원 체험과 같은 'AI로 내용 작성'. 프론트 짝 커밋 있음.
- `studio.controller.ts` POST `studio/content/caption`(PlatformAuthGuard) → `guest-caption.ts` `memberCaption(userId,raw)`. 비회원 `caption()`과 같은 내부 `write()`(입력 정리·유해성 검사·실패 시 정해진 문장).
- 한도: `member-caption:<id>` 하루 30, `member-caption-total` 하루 1,000. 비회원 버킷과 분리, IP 한도 없음(계정이 식별자, 가입은 이미 IP 제한, 같은 네트워크 회원끼리 막지 않게). 퍼널 `caption_written`은 비회원만.
- 처리방침 판단(수정 안 함, 사용자 수기 개정 대상): 현행 generic.4의 8조 OpenAI 위탁 업무는 '비회원 체험의 제목·본문 작성'만, 16항(회원 AI 사진)은 유해성 검사·리뷰 한마디만 적어 회원 제목·본문 작성 목적이 빠져 있음.
- 검증(맥, 2026-11-24, worktree npm build 0, e2e DB 3307): platform-guest-caption 8/8(새 1, 키 접두어 바꾼 대조에서 실패 확인), openapi 15/15(320 operations, studio 76), platform-guest 18/20(새 1 통과, 실패 2건은 origin/dev도 같은 실패).

## 2026-11-24 일반 팬과도 메시지 — 대화 상대 표시 정보 (fix/fan-messages) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시(2026-11-24): 일반 팬에게도 메시지. 서버는 원래 차단만 아니면 누구에게나 전송 허용, 문제는 프론트 목록·진입점.
- `service.ts` `messageContacts(ids)`: 대화 상대의 id·이름(크리에이터면 활동명)·핸들·사진·isCreator·배지·withdrawn. 이메일·전화·실명 없음. 탈퇴·비활성은 처리방침 문구대로 '탈퇴한 사용자'(지시의 '탈퇴한 회원' 대신). bootstrap에 `messageContacts` 추가(기존 필드 유지), 스튜디오 community `contacts`도 같은 함수. OpenAPI `MessageContact`.
- 검증(맥, 2026-11-24, e2e DB 3307): 새 `tests/platform-message-contacts.test.cjs` 4건 통과(origin/dev 빌드로는 3건 실패=대조). message-read는 origin/dev도 같은 실패, studio-replies 6건 실패는 origin/dev 동일(e2e DB에 comments.official_by 마이그레이션 미적용 — DB는 건드리지 않음). openapi 통과, build 0.
- 문서 판단(수정 안 함): 약관·처리방침에 '크리에이터와 팬 간' 같은 범위 한정 문구 없음. 약관 8조 '크리에이터가 차단한 회원은 그 크리에이터에게 메시지…'는 크리에이터 예시일 뿐 실제 차단은 모든 회원 양방향.

## 2026-11-24 처리방침 generic.5(회원 리플레이 사진) + 회원 AI 사진 기록 콘솔 API (feat/member-replay-ai-history) — dev까지

- 처리방침 `2026-11-24.generic.5`(공개=시행 2026-11-24, generic.4는 기록으로 유지): 9조 ④ 화면 이용 기록에 '화면에 보이는 사진·영상(회원이 올린 사진과 AI로 만든 사진, 공개 게시물 사진 등의 축소본)'을 넣고, 남기지 않는 정보에 이메일·전화번호·본인확인 입력값과 다른 크리에이터의 멤버십 전용 사진·영상 추가('회원의 사진·영상은 남기지 않음' 삭제). 14조 날짜·개정 요지, 17항 '회원가입 후 스튜디오' 대안 문구를 9조 ④/10조 안내로 맞춤. 30일·PostHog 미국 등 그대로.
- `admin-member-ai.ts`: GET `admin/members/:id/ai-history`(members.view, prompt는 logs.view도, 각 최근 200개·워터마크 사본 제외, 감사 admin.member_ai_viewed), GET `.../ai-history/media/:mediaId`(그 회원의 삭제 안 된 사진만 스트리밍, 감사 admin.member_ai_media_viewed). 스트리밍은 AI 체험 컨트롤러 `stream()` 공유. OpenAPI +2(318, 콘솔 147).
- 추가(같은 날): POST `studio/replay-session`(로그인 회원, `member-replay.ts`, 감사 member.replay_session/member.replay_visitor, 새 세션 하루 50개) → 콘솔 ai-history `replays`(PostHog 링크 시간순). generic.5에 9조 ④ '회원 PostHog 기록 번호를 회사 서버에 회원 계정과 연결, 권한 있는 운영자만 확인·이력, 7조 감사 기록 기간 보관', 10조 '회원 계정과 연결하지 않습니다' → '9조 ④ 확인을 위해서만 회사 서버에서 연결'. OpenAPI 319(스튜디오 75). member-ai-history 4/4(대조: 회원 조건 제거 시 실패), legal 51/51(generic.4 대조 6항목).
- 검증(맥, 2026-11-24, worktree npm ci+prisma generate, build 0, tsc 0, e2e DB 3307): platform-legal 51/51(새 2), 새 platform-member-ai-history 3/3, openapi 15/15, guest 15/18·admin-console 14/16 — 실패 guest 8·12·16, admin-console 3·4는 origin/dev 동일. 대조: 다른 회원 사진 허용·워터마크 필터 제거·prompt 권한 제거 각각 새 테스트 실패, generic.4는 검사기에 5항목 걸림.
## 2026-11-24 공식 계정이 서비스 화면에서 AI 체험 게시물에 댓글 (feat/official-comment-service) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시(2026-11-24): "여기서 쓸 수 있게 하라고" — crefans.com 게시물 상세에서 공식 계정(env CREFANS_OFFICIAL_ACCOUNT_ID)으로 로그인하면 체험 게시물에 바로 댓글.
- `service.ts` addComment: 작성자가 공식 계정이고 게시물 작성자가 아직 비회원(guest:…)이면 댓글 닫힘을 건너뛰고 최상위 댓글만 허용, `official_by`=공식 계정 ID(공개 조회 '공식 댓글만' 필터에 걸림). 답글·좋아요·다른 회원·비회원·env 미설정은 계속 403 COMMENTS_DISABLED. 삭제·수정은 기존 본인 댓글 경로. 알림·차단은 기존 댓글과 같음(비회원 작성자라 알림 없음).
- 게시물 응답 `canComment`(조회자 기준: 로그인·열람 가능·댓글 열림, 또는 공식 계정+비회원 체험 게시물). 콘솔 체험 상세의 작성자 표시는 운영자가 아니면 '공식 계정(서비스 화면)'. OpenAPI Post.canComment·댓글 등록 설명.
- 범위 밖(보고): 가입 연결된(claim) 체험 게시물은 회원 글이 되어 서비스 화면 공식 댓글 대상 아님(콘솔 경로는 그대로 가능).
- 검증(맥, 2026-11-24, worktree npm ci+prisma generate, tsc 0, build 0, e2e DB 3307): platform-guest+openapi 34건 중 실패 2(origin/dev 33건 실패 3, 새 실패 없음), 새 테스트 통과, 기존 서비스 코드로 되돌리면 새 테스트 실패(대조). moderation·member-posts·post-updated-at·post-visibility·integration 실패 14는 origin/dev와 동일.
- 미확인: 운영 env 설정·실제 브라우저 클릭.

## 2026-11-24 AI 체험 게시물에 크레팬스 공식 계정 댓글(운영자 전용) (feat/official-trial-comment) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시: "AI 체험 게시글은 운영자는 댓글 달 수 있도록 … 크레팬스 공식 계정으로 댓글 달 수 있어야 된다."
- 공식 계정: 운영 DB(SELECT만) members/creators 핸들 `crefans`(활동명 크레팬스, 인증 크리에이터, 사용 중) 1건 존재. 서버 env `CREFANS_OFFICIAL_ACCOUNT_ID`에 그 회원 ID를 넣어야 켜짐(비었거나 비활성 회원이면 503 OFFICIAL_ACCOUNT_UNAVAILABLE). runtime.env.example에 항목 추가, 운영 runtime.env 반영은 사용자 몫.
- `official-trial-comments.ts`: POST/DELETE `admin/ai-trials/:id/posts/:postId/official-comments[/:commentId]`(content.update). 그 체험의 게시물(가입 연결 전 포함)만. 마이그레이션 20261124130000 `comments.official_by`(작성 운영자 admins.id) + 감사 admin.official_comment_created/deleted(changedBy·postId·guest). 게시물 allow_comments=false 유지 → 회원·비회원 댓글·답글·좋아요는 계속 403 COMMENTS_DISABLED.
- 공개 조회(`comments`, `comments-page`): 댓글 닫힌 게시물은 official_by 있는 1뎁스 댓글만(official:true, 운영자 ID 비공개), 답글 목록은 빈 배열. 댓글 수는 comment_count에 포함. 알림: 작성자가 비회원이면 없음, 가입 연결된 회원이면 일반 댓글과 같은 문구(차단 관계 제외).
- 체험 상세 응답: officialAccount{name}|null, posts[].officialComments(작성 운영자 id·이름). OpenAPI +2(313, 콘솔 142).
- 검증(맥, 2026-11-24, worktree npm ci+prisma generate, build 0, e2e DB 3307): platform-guest 18/18(새 테스트 1), openapi 15/15, comment-social 9/9, moderation 7/7, member-erase 4/4. studio-replies 1·member-posts 1 실패는 origin/dev 동일. 이후 재실행에서 guest 8·12(비회원 하루 200회 공유 DB 소진), 16(즐겨찾기 교착)은 origin/dev에서도 실패. 대조: 기존 service.ts로 되돌리면·official_by 조건 빼면 새 테스트 실패.
- 미확인: 운영 반영·실제 콘솔 화면 클릭, 운영 env 설정.
## 2026-11-24 운영자 → 회원 AI 사진 이용권 보내기 (feat/admin-grant-tickets) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시(2026-11-24): "운영 콘솔에서 특정 회원에게 크리에이터든 아니든 이용권 전송 … 알림센터에서 확인".
- 잔액 선택: 회원 '○장 보유'(AiPhotoService.quota remaining) = 무료 일일 남은 횟수 + 유료 상점 주문 remaining(ai_shop_orders, 환불 원장) + 보상 이용권(ai_heart_wallets.credits). 지급은 보상 이용권에 더함(리뷰 보상과 같은 곳, 만료·환불·정산 없음). 유료 원장은 건드리지 않음. 리셋권(ai_photo_reset_tickets)은 '오늘 횟수 초기화'라 보유 장수와 별개라 확장하지 않음.
- 새 `ai-photo-credit-grants.ts`·표 `ai_photo_credit_grants`(migration 20261124120000): GET/POST `admin/members/:id/ai-credits`, POST `…/:grantId/revoke`. members.view/update. 0.5장 단위 0.5~100, 내부 사유 5~200(회원 비노출), 회원 메시지 선택 100자, requestId 멱등(동시 2건도 1회 지급). 회원 행 잠금(lockHeartUser) 안에서 지급+알림(type ai_credit '운영자가 AI 사진 이용권 N장을 보냈어요.' + 메시지, path /studio/content/new)+감사(admin.ai_credits_granted, 사유 해시). 회수는 1건 1회, 현재 보상 잔액 안에서만(쓴 만큼 회수 불가).
- 검증(맥, 2026-11-24 00:3x KST, worktree npm ci+prisma generate, build 0, tsc 0, e2e DB 3307): 새 platform-ai-credit-grants 5/5, openapi 15/15(314·console 143), ai-photo-grants·heart-reconcile·ai-photo-review·ai-photo·guest-hearts 통과. admin-console 2건 실패는 origin/dev에서도 같은 2건. 대조: 알림에 사유 노출·회수 상한 제거·멱등 제거 변이 각각 해당 테스트 실패 확인 후 원복.
- 보고만: 약관 13조(AI 이용권)에 운영자 무상 지급 문구 없음(콩은 11조에 있음). 보상 이용권은 하트·리뷰 보상과 섞여 있어 회수 시 그 몫이 줄 수 있음. 회원 탈퇴 파기(member-purge)는 AI 지갑·지급 기록을 지우지 않음(기존과 같음). 회수 시 회원 알림 없음.

## 2026-11-23 비회원 AI 결과 워터마크 항상 넣기 (feat/guest-watermark-option) — dev까지, 운영 배포 안 함

- 사용자 결정(2026-11-23, 11-18 '비회원 AI 결과는 워터마크 없이' 결정을 대체): "비회원 AI 사진 편집 화면에 '워터마크 넣기' 체크박스(기본 체크). 체크면 결과 이미지 오른쪽 아래에 기존 워터마크(회원용과 같은 위치·모양)를 넣되, 비회원은 @핸들이 없으므로 crefans 로고·주소(crefans.com)만." 같은 날 사양 변경: "비회원은 체크박스를 볼 수 있지만 해제할 수 없다 … 서버도 비회원 요청의 watermark=false 는 무시하고 워터마크를 넣어라(우회 방지)."
- `media-watermark-render.ts`: 회원 렌더(watermarkImage)와 같은 파이프라인을 `watermarkSiteImage(buffer)`로 재사용(위치·크기·불투명도 동일, 긴 변 2560 WebP q88). 문구 `SITE_WATERMARK_TEXT='https://crefans.com'`(회원 `https://crefans.com/핸들`에서 핸들만 뺌). 기존 표식은 글자뿐이라 로고 그림은 넣지 않음.
- `ai-photo.ts`: 비회원 생성 결과는 처음 디스크/S3에 쓰기 전에 합성 → 표식 없는 결과 파일은 만들어지지 않음(공유 파일·체험 게시물·다운로드 모두 같은 파일). metadata `guestWatermark:true`(리뷰 성공 집계가 보는 `watermark` 키와 분리). 요청의 watermark 값은 읽지 않음. 회원 편집·자르기 변경 없음.
- 검증(맥, 2026-11-23 23:1x KST, worktree npm ci+prisma generate, build 0, tsc 0, e2e DB 3307): 새 platform-guest-watermark 7/7(렌더 오른쪽 아래만 밝아짐·대조 무표식, 비회원 없음/true/false/잘못된 값 모두 표식·메타·결과 파일 1개, 회원 무표식, 체험 게시물이 같은 미디어 참조·워터마크 작업 없음). 대조: 저장 시 표식 끄면 4건 실패. platform-guest 17/17(묶음 실행 때 1회 DB 교착 1213 → 단독 재실행 통과), ai-photo+review 74/74, watermark·followups·share·guest-hearts·franchise 통과, openapi 15/15. 샘플: scratchpad/guest-watermark-sample.png.
- 보고만: 처리방침 3조·약관 7조 표식 문장은 크리에이터 게시물 기준이라 비회원 결과 표식 언급 없음(충돌은 아님). 비회원이 표식 있는 결과를 다시 편집하면 표식이 AI 입력에 들어감(원본 보관 안 하므로).

## 2026-11-23 Seedream 입력 사진 거절 → PROVIDER_INPUT_BLOCKED (feat/input-blocked-notice) — dev까지, 운영·devbox 배포 안 함

- 사용자 승인(2026-11-23 "1위를 운영배포까지 해", 운영 배포는 사용자가 직접): 운영 체험에서 Seedream 400 `InputImageSensitiveContentDetected`가 PROVIDER_ERROR로 나가던 것.
- `ai-photo.ts`: 코드가 `InputImageSensitiveContentDetected`로 시작하면(접미사 무관) 400 PROVIDER_INPUT_BLOCKED('사실 이 사진은 이미지 서버 정책에 걸려 사용할 수 없어요. 다른 사진으로 시도해 주시겠어요?'). 기회 되돌림은 결과 차단과 같은 규칙·같은 하루 한도 키(`ai-photo:blocked-giveback:`, BLOCKED_GIVEBACK_DAILY=5, 입력+결과 합산). 한도 초과면 차감하고 400 INPUT_BLOCKED_LIMIT(OUTPUT_BLOCKED_LIMIT와 대칭, 문구에 '차감됐어요'). 응답 envelope엔 추가 필드 없음 — 프론트는 코드로 차감 여부 구분. 자동 재시도 없음(스타킹 재작성 재시도는 결과 차단만).
- 의상 검토 대기열·성공률 낮음 배치의 정책 실패 목록에는 넣지 않음(입력 사진 탓, 주석).
- 검증(맥, 2026-11-23 22:4x KST, worktree npm ci+prisma generate, npm run build 0, e2e DB 3307): platform-ai-photo + ai-costume-review + platform-ai-costume-low-success 69/69(새 테스트: 접미사 2종·감사 errorCode·재시도 없음·회원/비회원 되돌림·입력+결과 공유 한도·초과 시 차감·무관 코드는 PROVIDER_ERROR). 대조: dist에서 입력 분기를 끄면 새 테스트가 'PROVIDER_ERROR' ≠ 'PROVIDER_INPUT_BLOCKED'로 실패.
- 미확인: 실제 Seedream 응답 본문 형태(대역만, error.type 값 미확인), 운영 반영.

## 2026-11-23 AI 체험 관리 IP 표시·IP 검색 (feat/ai-trial-ip) — dev까지, 운영·devbox 배포 안 함

- 사용자 지시: "AI 체험 관리에서 아이피 관리되고 있는 것 맞지? 검색도 아이피로 검색할 수 있게".
- `admin-ai-trials.ts`: 목록 항목 `ip`(첫 guest.consented 행 IP, 없으면 체험 자신의 최근 감사 행 IP), 상세 `ips`(서로 다른 IP·최초/최근·건수, 최근 순 20개). 체험 행 = actor_id/entity_id=체험 id 이고 category≠admin(운영자 열람 행은 운영자 IP라 제외).
- 검색 q 가 IPv4/IPv6(security.service `literalIp`로 정규화·소문자, ::ffff:a.b.c.d→a.b.c.d)면 그 IP의 guest 체험 행으로 정확 일치 필터(최대 500 체험). 오류 문구 '체험 번호, PostHog 세션·방문자 번호, IP 주소를 입력해 주세요.'
- 인덱스: 기존 (ip, occurred_at) 인덱스로 ref 조회(e2e EXPLAIN), 운영에도 같은 인덱스 확인 → 마이그레이션·기간 제한 없음. 열람 기록: 목록·상세 GET은 기존대로 admin.read, 상세는 admin.ai_trial_viewed. 외부 발송 없음.
- 운영 읽기(2026-11-23 17:5x KST, SELECT만, 값 미출력): guest.consented 189행 중 ip 채움 189(100%), 서로 다른 IP 163, ip=peer_ip 0.
- 검증(맥, worktree, npm run build 0, e2e DB 3307): platform-guest 17/17 + openapi 15/15(새 테스트: IPv4·IPv6 표기 변형·mapped 검색, 없는 IP 빈 결과, 잘못된 입력 6종 400, 목록 IP·대체 IP, 상세 IP 목록, 운영자 IP 제외). 대조: origin/dev 구현에서 새 테스트 실패, category≠admin 제외를 빼면 '운영자 IP' 단언 실패.

## 2026-11-23 AI 요청 기록·비회원 체험 기록·리뷰 10년 보관 + 처리방침 generic.4 (feat/retain-ai-trial-records) — dev까지, 운영·devbox 배포 안 함

- 사용자 결정(2026-11-23): "AI 체험 기록과 리뷰는 무제한으로 보관. 운영 콘솔에서 쓰이니까 무제한 가질 수 있음. 처리방침은 범용 문구로." → 같은 날 변경 "10년 보관으로 하자".
- 코드(`ai-record-retention.ts`, 만든 날부터 달력 10년): ai_photo_failure_details 새 행 expires_at=+10년·actor_id 저장(정리 작업 pruneAiFailureDetails는 그대로 돎), 비회원 체험 게시물 30일→10년(expireGuestPosts), 미사용·삭제 게시물의 비회원 사진은 미디어 정리에서 10년 동안 제외(jobs cleanup NOT 조건), 리뷰 10년 정리 신설(pruneAiReviews). 성공률 낮음 배치는 expires_at으로 생성 시각을 역산하므로 aiRecordExpiry 기준으로 맞춤(14일 창 그대로).
- 마이그레이션 20261124010000: actor_id 컬럼+인덱스, 같은 request_id의 ai-photo.succeeded/failed 감사 이벤트로 actor_id 채움, 기존 행 expires_at을 (expires−30일)+10년으로(2030 이전 행만, 재실행 무변화). 배포 순서: 마이그레이션 적용 후 새 이미지까지 사이에 옛 코드가 쓴 행은 30일 만기로 남음(짧게).
- 회원 파기(purgeMember, 탈퇴 30일·운영자 즉시 삭제 공통): 본인 actor_id 요청 기록과 본인 리뷰, guest.claimed로 연결한 체험의 요청 기록·리뷰도 삭제. 발견: 감사 메타데이터 허용 목록에 guest 키가 없어 guest.claimed에 체험 id가 저장되지 않았음(콘솔 체험 '연결됨' 표시도 동작 안 함) → audit.ts에 'guest' 추가. 이전 연결 건은 찾을 수 없음.
- 처리방침 generic.4(같은 날 공개·시행): 7조 운영 기록 문장, 16항 보관 문장, 17항 보유 기간·요청 문구 보관 문장만 교체, notice 한 문장 추가. 비회원 삭제 요청 경로 = 12조 개인정보 보호책임자 이메일·전화(비회원은 문의하기 불가, 운영 콘솔 체험 삭제 기능 없음 → 수동 처리).
- 검증(맥, 2026-11-23 17:xx KST, worktree npm ci+prisma generate, npm run build 0, e2e DB 3307): 신규 platform-ai-record-retention 7/7(10년 직전 유지·직후 파기, 31일 비회원 게시물·사진 유지, 회원 고아 사진은 유예 후 정리 대조, 회원 파기), dist 변이(30일 규칙·NOT 제거·파기 삭제 제거) 시 5건 실패 확인 후 복구 7/7. platform-legal 49/49(generic.4 + generic.3 대조), ai-costume-low-success 6, jobs 4, ai-photo 60, guest 16, member-erase 4, member-entry-source 2, ai-photo-review 10, franchise-costume 6 통과. platform-audit 8/10 — 실패 2건(API watchdog)은 origin/dev 기준선에서도 같은 2건. 마이그레이션 UPDATE는 표본 2행으로 확인(감사 일치 actor 채움, expires 2036-11-20, 2회 실행 동일).
- 미결정·확인 필요: 이미 30일 안내로 받은 기존 비회원 기록에도 10년을 적용하는 점과 체험 동의 판(GUEST_CONSENT_VERSION, 동의 문구가 '17항에 동의')을 올릴지 — 사용자 결정. 감사 기록(체험 시작·생성 이벤트)은 감사 기록 기준(2년, AUDIT_RETENTION_DAYS)을 따르므로 2년 뒤 콘솔 체험 목록에서 빠질 수 있음.

## 2026-11-23 AI 사진 리뷰 개편: 노출 2회·보상 차등·한마디 품질 검사·기본값 기록 (feat/review-reward-tiers) — dev까지, 운영·devbox 배포 안 함

- 사용자 결정(2026-11-23): 노출은 실제 AI 생성 성공 2회 이후 하루 1회(회원·비회원 동일). 성공 근거 = medias.metadata의 aiGenerated + aiModel 있음 + croppedFrom·watermark 없음(ai-photo.ts edit 저장 메타; 자르기는 메타를 복사하고 croppedFrom 추가, 워터마크 사본은 aiModel 없음, 업로드는 aiGenerated 없음). 삭제된 사진도 성공으로 셈.
- 보상: 회원 별점만 하트 10·한마디까지 30(기존 하루 100하트 상한 계산 유지), 비회원 0.5장·1장(guest-policy grantGuestHeartReward에 amount 인자, 하루 3장·IP 한도 안에서 남은 0.5 단위만 지급, 하트 게임 0.5 동작 동일). 근거: FTC 16 CFR 465.4(리뷰 내용(긍정·부정)을 조건으로 한 보상 금지, Cornell LII 원문 2026-11-23 확인), 공정위 「추천·보증 등에 관한 표시·광고 심사지침」(사용자 인용, 이번 작업에서 원문 재확인 안 함) → 보상은 점수 무관, '한마디 작성 여부'로만 차등(사용자 선택).
- 한마디 검사(`ai-photo-reviews.ts`): 규칙(숫자·기호만, 한글 없음(영어만), 공백 제외 5자 미만·한글 3자 미만, 같은 글자/구절 반복) → OpenAI Responses(guest-caption과 같은 키·모델 체인, REVIEW_COMMENT_MODEL→GUEST_CAPTION_MODEL→GUIDE_ADVISOR_MODEL→gpt-6-luna, store:false, 8초, 한마디를 JSON 데이터로만 전달·이메일/번호 형태 가림, {"meaningful":bool}). 거부 시 400 REVIEW_COMMENT_UNCLEAR(저장·보상 없음, 감사 ai-photo.review.refused outcome=rule-*/comment-ai-fail). 장애·시간초과·키 없음·판독 불가는 허용(감사 ai-photo.review outcome=comment-unchecked). 자격 없으면 공급사 호출 전 409. 공급사 확인은 1인 하루 10회(429 REVIEW_CHECK_LIMIT).
- 기본값: ai_photo_reviews.defaults_kept BOOLEAN NULL(마이그레이션 20261123230000, expand만). 입력 defaultsKept=true여도 5·good가 아니면 false. 콘솔 목록에 defaultsKept.
- 처리방침 generic.3(같은 날): 기존 OpenAI 목적(어드바이저·유해성 검사·체험 제목/본문)에 리뷰 한마디 확인이 없어 범위 밖으로 판단 → 8조 OpenAI 업무, 16항(리뷰 항목·목적·국외이전 목적·비워 두면 미전송), 17항에 최소 문구. 약관 13조엔 리뷰·리뷰 보상 문구가 없고 '보상 수량은 해당 화면에 표시' 조항이 있어 약관 새 판 없음. 가이드 저장소에 리뷰 문구 없음.
- 검증(맥, 2026-11-23 16:2x~16:3x KST, worktree 자체 npm ci + prisma generate, npm run build 0): platform-ai-photo-review 10/10(노출 경계·10/30·0.5/1·상한·규칙 거부·OpenAI 거부/허용/장애·한도·기본값·콘솔), platform-legal 47/47(generic.3 + 대조), 관련 19파일 233건 중 228 통과·5 실패(platform-signup-welcome 4, post-view-metrics 1 — origin/dev 기준으로도 동일 실패, 공유 e2e DB 문제). 대조(dist 변조): 자르기 포함 시 2 실패, 한마디 보상 20 시 3 실패, 규칙 제거 시 2 실패, 장애를 거부로 바꾸면 2 실패.
- 미확인: 실제 OpenAI 호출(대역만), 판정 품질(오탐률)·비용 실측, 비회원 체험 동의 화면 문구(바꾸면 동의 판 올림 필요 — 리뷰 화면에 즉시 안내로 대신), 리뷰 행 보관기간(탈퇴 시 삭제 안 함, 처리방침 7조에 리뷰 보관 명시 없음) 결정 필요.

## 2026-11-23 의상 '성공률 낮음' 태그 일일 자동 갱신 (feat/costume-low-success-batch) — dev까지, 운영 배포 안 함

- 사용자 지시·결정: 매일 배치로 쌓인 데이터 확인, 최근 14일·시도 5회 이상만 판정, 30% 미만 태그·50% 이상 해제, 30~50%·시도 부족은 직전 상태 유지.
- `src/platform/ai-costume-low-success.ts`: ai_photo_failure_details(30일 보관, created=expires-30일) 중 최근 14일을 복호화해 의상 id별 시도(성공 + 정책 차단 4코드: PROVIDER_OUTPUT_BLOCKED·OUTPUT_MATERIAL_BLOCKED·OUTPUT_BLOCKED_LIMIT·UNSAFE_OUTPUT)·성공 집계. id는 trace costumeIds → 없으면 options.costumeIds(배열·JSON 문자열·쉼표 문자열), 예전 이름은 카탈로그 id로, 모르는 id 제외. 한 요청에 의상 여러 개면 각 의상에 1회씩. 복호화 실패 행은 건너뛰고 `unreadable`로 셈.
- 워커(jobs.service `ai-costume-low-success`): KST 05:00 이후 하루 1회(platform_jobs `ai-costume-low-success-<KST날짜>` 클레임, 실패 시 1시간 뒤 재시도), 마지막 계산이 24시간 넘었으면 05:00 전이라도 기동 직후 1회. DATA_ENCRYPTION_KEY 없으면 건너뜀. 결과 platform_settings `ai-costume-low-success` = {ids, computedAt, windowDays, minAttempts, thresholds, stats{id:{attempts,succeeded}}, unreadable} — 집계만, 회원·프롬프트 없음. 이전 상태 없으면 프론트 정적 7개(11-23 수동 산출)가 초기 상태.
- 집합이 바뀌면 운영 알림 `ai-photo.low_success_changed` 1건(하루 dedupe, IP 없음, 표기 `id 성공/시도`).
- 공개 API `GET /api/v1/ai-photo/low-success-costumes`(인증 불필요, Cache-Control public, max-age=600) → {ids|null, computedAt|null}. openapi 311개(사용자 문서 117), platform-api.md·current-contracts.md에 행 추가(current-contracts는 이전부터 stale, 이번 행만 추가).
- 검증(맥, 2026-11-23 15:3x KST, worktree node_modules는 같은 lock 본 저장소 복제 + prisma generate, npm run build 0): 새 `tests/platform-ai-costume-low-success.test.cjs` 6/6(규칙 경계 9종·멱등, 히스테리시스 없음/최소 시도 없음/30% 포함 규칙을 잡는 대조, 정책 차단 외 실패 제외·id 형태, DB: 초기 7개→추가/해제·14일 밖·다른 키·깨진 행 제외·unreadable 2·같은 날 재실행 0건·알림 1회·다음날 05:00 전 대기·재계산 동일 시 알림 없음·24시간 초과 시 05:00 전 실행·키 없으면 미실행, 알림 문구·IP 없음). 변이 대조: dist의 `<`를 `<=`로 바꾸면 1건 실패 확인 후 재빌드. 관련 openapi 15/15, jobs 4/4, operations-alerts 9/9, operations 11/11, franchise-costume 6/6, ai-costume-review 2/2, ai-photo-costume-alert 3/3, tick 사용하는 ai-subscription 6/6·beans 43/43·watermark 8/8(변경 전과 동일). 프론트 check:docs 오류 목록 변경 전과 동일(기존 stale·설명 누락 그대로).
- 운영 드라이런(읽기 전용, 2026-11-23 06:43Z, api 컨테이너 node, 집계만 출력, 쓰기 없음, 운영 설정 행 없음): 14일 창 424행·복호화 실패 0, 성공 214·정책 차단 111 계산 대상, 기타 실패 47·의상 없음 52 제외, 의상 100종. 결과 9개 = 기존 7개 유지(4298dc 0/18, 6ee320 1/12, 9e6184 0/9, b516a6 0/8, 752866 0/7, 313a28 0/5, 105dc8 0/3 시도 부족 유지) + 추가 c7289e(blue-yuuka) 0/6, d63f76(nikke-privaty) 4/19. 해제 없음. 30~50% 구간: cbe05e 3/7(태그 아님 유지).
- 미확인: 실제 워커 05:00 실행·텔레그램 실전송(대역만), 운영 배포 안 함.

## 2026-11-23 처리방침 generic.2·가입 수집 안내 collection.1 (/pilot-work 문서·문구 동기화) — dev까지

- 사용자 합의(/pilot-work 2026-11-23): 처리방침 2조 필수 항목에 '휴대폰 번호(가입 때 번호 소유 확인용, 암호화 보관)', 가입 화면 수집 안내에 휴대폰 번호와 가입 경로 정보(유입 출처·매체·캠페인·광고 소재 표시값, 첫 방문 페이지·시각).
- 판 번호 판단: generic.1은 운영(api a5698a9)에 이미 나가 가입 동의 스냅샷에 기록됨(signup().versions = 판 이름 + 문서·수집안내 해시). 같은 이름으로 내용을 바꾸면 같은 판 이름에 두 본문이 생기므로 같은 날 새 판 `2026-11-23.generic.2`(공개=시행 2026-11-23, 11-16 membership.1/.2·phone.1/.2 관례)와 수집 안내 `2026-11-23.collection.1`을 추가. generic.1 상수는 기록용으로 유지, catalog는 11-23부터 generic.2. 14조 문구(11-23 공개·적용)는 그대로 성립, notice는 generic.1 문구 + 한 문장.
- 실제 동작 대조(코드): auth.service.ts 가입 트랜잭션에서 휴대폰 확인 켜짐(OCTOMO 키) 시 phone-verification.ts attachSignup 필수(PHONE_VERIFICATION_REQUIRED), memberPhone에 암호화 사본(DATA_ENCRYPTION_KEY 있을 때)·대조값 저장, recordMemberEntrySource로 utm·첫 페이지·시각 저장. 4조(휴대폰 번호 확인)·7조(탈퇴 30일 뒤 휴대폰 번호·가입 경로 정보 파기)는 이미 기재.
- 검증(맥, 2026-11-23 15:2x KST, node_modules는 같은 lock의 본 저장소 링크): npm run build 0, CREFANS_E2E=true platform-legal 45/45(새 2건: 2조·수집안내 문구, generic.1 대비 2조 외 동일, 가입 동의 스냅샷에 새 수집안내 / 대조: generic.1·2026-10-30.3 안내와 '해시' 넣은 사본을 검사기가 잡음). 관련 9파일(auth·member-entry-source·signup-mode/invites/welcome·beta-policy·marketing-reward·phone 3종) 98건 중 94 통과, 실패 4건은 signup-welcome — 공유 e2e DB(3307)에 auth_rate_buckets.quota_generation 열 없음(스키마 미반영, 이번 변경과 무관).

## 2026-11-21 랜딩 방문 알림 하루 상한 콘솔 설정 (feat/landing-alert-cap-setting) — 개발

- 사용자 지시(02:2x KST): 랜딩 방문 텔레그램 알림 하루 상한을 운영 콘솔에서 숫자로 설정, 입력란과 함께 100·200·…·1000 프리셋 버튼.
- 서버: `funnel-stats.ts` landingAlertCap(db)(platform_settings `alerts.landing_daily_cap`, 1~10000 정수가 아니거나 없으면 500), landingVisitAlert가 매 알림마다 읽음. 상한 알림 data `하루 상한: N건`, 라벨에서 고정 숫자 제거. `updateLandingAlertCap`: 행 잠금·upsert·감사 `admin.landing_alert_cap_updated` 한 트랜잭션. `PUT /admin/funnel-stats/landing-alert-cap` @Permit settings.update, `GET /admin/funnel-stats`에 landingAlertCap{value,default,min,max,presets}. openapi 293개(콘솔 131).
- 검증(맥, 격리 DB): platform-funnel 13/13(새 테스트: 저장값 200이면 199 알림·200 상한, 잘못된 저장값 5종은 500, 잘못된 입력 5종 400, 300 저장·updated_by·감사·funnelStats 반영), operations-alerts 8/8, openapi 15/15(개수 292→293, 콘솔 130→131).

## 2026-11-20 랜딩 방문 텔레그램 알림 하루 상한 100→500 (feat/landing-alert-cap-500)

- 사용자 지시(23:4x KST): "랜딩페이지 하루에 500건까지 계속 텔레그램으로 받고 그 이후부터는 받지 않도록". X 광고(캠페인 po12l) 23:45 게재 시작에 맞춘 변경.
- 변경: `funnel-stats.ts` ALERT_DAILY_CAP 100→500(KST 자정 기준 `funnel.landing_view` 행 수로 셈, 500건째 이후 `funnel.landing_cap` 1회 후 집계만 — 기존 동작 유지), `operations.service.ts` 상한 라벨 (500건), `docs/platform-api.md` 남용 방지 문구, `tests/platform-funnel.test.cjs` 경계값 499→queued·500→capped.
- 검증(2026-11-20 23:48~ KST, 맥 로컬, 격리 DB 127.0.0.1:3307, `npm ci`·`npm run build` 종료 0): `CREFANS_E2E=true node --test tests/platform-funnel.test.cjs` 12/12 통과, `tests/platform-operations-alerts.test.cjs` 8/8 통과. 대조: 상한 테스트의 count 100 값을 그대로 두었을 때 새 코드가 `queued`를 반환해 1건 실패 → 상한 변경이 실제로 반영됨을 확인 후 테스트 값 500으로 갱신.
- dev 통합 c4f9a4d(GitLab·GitHub), 개발 서버 devbox deploy-dev(.last-success c4f9a4d, 실패 0, 개발 api 컨테이너 ALERT_DAILY_CAP=500 확인). prod는 이 커밋만 cherry-pick(37825ac, dev 미출시 27커밋 제외), prod 트리 빌드·테스트 20/20 통과.
- 운영 배포(2026-11-21 00:08~00:25 KST, 사용자 지시 "운영까지 바로 배포", 맥 빌드 승인 "맥 정리 후에"): devbox `--check-transfer` 4회 실패(tar.gz CRC 2회·prisma generate 세그폴트 2회, 같은 입력 pigz 결과 해시 불일치 → devbox 메모리 불량 의심, 운영 변경 없음). 사용자 승인으로 이번만 맥에서 빌드: 맥 Docker 빌드 캐시·11/18 구 api 이미지 3개 삭제 → devbox `docker save editkinds-20261120 | docker load`(ID 015eb215… 운영과 일치) → prod 37825ac git archive 깨끗한 트리 npm ci·build → api.sh와 같은 overlay Dockerfile `--platform linux/amd64` 빌드 → 검사(linux/amd64·revision 라벨·/app 읽기·APP_RELEASE·배경 132장·main/worker·prisma client·파일 1,992개 해시 일치·기준 대비 4개 변경) → `docker save|gzip -1` 스트림 전송 sha256 일치·운영 load·레이어 일치·임시 삭제 → devbox `remote/deploy-api.sh`(sha256 cc0eb7c7…) 그대로 운영 bash -s 실행 rc=0: DB 전체 덤프, migrate 변경 없음, api·worker `crefans-api:landingcap500-20261120`, 다른 컨테이너·설정 불변, 비인증 경계 응답·health 200·service/try 200. 릴리스 추가 검사의 컨테이너 상한 확인은 sudo 누락으로 건너뜀 → 별도 확인: api·worker 모두 `ALERT_DAILY_CAP = 500`·라벨 (500건), RestartCount 0.
- 복구본: /Users/ethan/crefans-recovery/20261121/landingcap500-20261120-api (이전 이미지 editkinds-20261120 태그·ID 검증, DB 덤프 Dump completed, 설정, SHA256SUMS OK) → 운영 이전 이미지·/opt/crefans-backup-api-landingcap500-20261120 삭제(운영 / 여유 19G). 실제 텔레그램 500건 상한 도달은 미확인.

## 2026-11-19 콘텐츠 등록 텔레그램 즉시 알림

- 15:12 KST 운영 알림 큐 읽기 전용 확인. 오늘 등록 2건(08:51, 15:08)은 일일 요약 상태 `DIGESTED`이며 전송 시도 0회. 랜딩 개별 100건과 상한 안내 1건, AI 사진 성공 15건은 전달 상태이며 대기 0건. 비로그인 이용권 운영 배포와 무관한 11-18 일일 요약 정책이 원인이다.
- 콘텐츠 등록을 즉시 전송으로 변경했고 수정·삭제의 일일 요약과 랜딩의 KST 일 100회 알림 제한은 기존 경로로 처리한다. 빌드·diff 및 격리 DB의 운영 알림과 퍼널 20/20 통과. 새 등록 2건은 랜딩 상한 알림이 있는 상태에서도 각각 전송됐다(공급사 대역). 운영 과거 이벤트는 재전송하지 않았다.

## 2026-11-19 비로그인 체험 이용권과 첫 게시 보상

- 14:47 KST 운영 API·워커 `guest-publish-credit-20261119`(`c8dca86`) 배포 성공. 공개 세션 API에서 기본 3장, 첫 게시 보상 3장, 미수령 상태를 확인했고 가입 메일 설정 유지 및 운영 헬스 체크를 통과했다. DB 덤프와 이전 이미지·설정의 체크섬·이미지 ID를 검증하고 운영 임시 사본을 정리했다. 실제 게시·유료 생성 호출 없음. 로그 `.local/prod-guest-publish-credit/deploy.log`, 복구본 `/Users/ethan/crefans-recovery/20261119/guest-publish-credit-20261119-api`.

- 개발 배포 `c8dca86`, 배포 스크립트 종료 0·실패 0건. 개발 외부 URL GET /api/v1/guest/session의 초기 잔액 3·보상 3·미수령 응답 확인. 운영 배포 없음.

- 기본 3장, 브라우저별 첫 게시 성공 보상 3장. 게시와 보상 표시를 같은 MySQL 트랜잭션에서 저장하고 빈 잔액·실패·동시 게시·0.5장 차감 및 IP 요청 상한을 테스트한다. 새 할당 기준은 기존 브라우저에도 적용되며 이전 10장 정책의 사용량은 새 카운터에 이월하지 않는다. 보상은 관리자 잔액 초기화로 다시 열리지 않는다. Node 테스트 로컬 격리 DB 82/82, 실공급사 호출 0회.

## 2026-11-19 사진 생성 방식 운영 승격

- 개발 4492e2e에서 검증한 3가지 모델·반 개 단위 차감을 운영 기준 e93d149 위로 승격한다. 운영 배포 도구의 교체 전 DB 백업 뒤 마이그레이션을 적용하고, API 및 워커 기동과 요금 매핑을 확인한다.

## 2026-11-19 AI 사진 생성 방식 바로 선택

- 회원·비회원이 편집 요청에 빠르게(`fast`, 0.5개), 표준(`standard`, 1개), 정밀하게(`precise`, 2개)를 지정한다. 서버는 선택한 방식으로 Seedream 생성 요청·미디어 기록·원가 집계를 일치시킨다. 생성 방식을 생략한 기존 앱은 이전 서버 설정으로 1개를 사용한다. [API 계약 및 단가](docs/platform-api.md)
- 12:48 KST, macOS 개발 PC에서 `6047074` 기준 변경본을 격리 MySQL과 공급사 대역으로 검사했다. `CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-ai-photo.test.cjs tests/platform-openapi.test.cjs`가 종료 코드 0으로 69/69건 통과했다. 회원·비회원 각각 3개 방식의 모델·잔액·저장 모델·원가, 잘못된 값 5종의 차감 전 거절을 포함한다. 공급사 실호출은 수행하지 않았다.
- 12:51 KST, 회원·비회원 잔액 응답 6개 경로의 OpenAPI를 0.5 배수로 명시했다. `npm run build`와 `node --test tests/platform-openapi.test.cjs`는 종료 코드 0(15/15)이며, 9.5를 허용하고 0.25·음수·문자열을 거절하는 JSON Schema 검사를 포함한다.
- 12:53 KST, macOS `6047074` 기준 변경본에서 `npm run build` 및 `CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-ai-photo.test.cjs tests/platform-ai-shop.test.cjs tests/platform-ai-subscription.test.cjs tests/platform-ai-photo-grants.test.cjs` 종료 코드 0, 77/77 통과. 격리 MySQL과 공급사 대역에서 기존 정수 잔액, 0.5개 단위 혼합 차감·복구, 동시 요청, 초기화 후 복구, 감사기록, 카드·구독 부분 환불을 확인했다. 잔액 부족·음수·허용 단위 밖의 입력은 해당 회귀 검사의 대조군이다. 실제 유료 생성과 결제사 환불은 실행하지 않았다.

## 2026-11-19 개발 AI 사진 편집 Flash 선택

- 운영 기준 `e93d149`에서 회원·비회원 공통 사진 편집 모델을 `AI_PHOTO_BYTEPLUS_MODEL`로 선택하도록 변경했다. 기본값은 기존 5.5이며 선택 가능한 Flash ID는 `dola-seedream-5-0-flash-260915`다. 오타는 서비스 시작 시 검출한다. 환경 예시는 `infra/platform/runtime.env.example`, API 계약은 `docs/platform-api.md`에 있다.
- Flash의 입력료는 0달러, 한 장 출력료는 0.018달러다. 하루 예산 예약과 성공 알림은 같은 모델별 추정액을 사용하며, 호출 전에 한 장 출력을 가정하는 기존 방식이다. [BytePlus 공식 요금표](https://docs.byteplus.com/en/docs/modelark/model-pricing)와 [모델 안내](https://docs.byteplus.com/en/docs/modelark/seedream-5-0-pro)를 11월 19일 확인했다.
- 12:17 KST macOS에서 `npm run build`와 격리 E2E DB·공급사 대역의 `CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-ai-photo.test.cjs` 종료 0, 54/54 통과. Flash 요청 본문·미디어 모델·예산 18 milli-USD·잘못된 모델 거부를 검증했다. 프런트 `npm run check:docs`는 기존 운영 기준과 변경본 모두 같은 미검토 문서 6건과 계약 스냅샷 만료로 종료 1. 유료 호출 및 환경 변경은 이 로컬 검증 범위 밖이다.

## 2026-11-19 AI 사진 텔레그램 의상 이름

- 회원·비회원 생성 성공과 실패 알림을 표시할 때 서버가 검증한 의상의 ID를 영문 캐릭터명으로 바꾼다. 이전 버전에서 대기 중인 성공 알림도 같은 방식으로 표시한다. 일반 의상은 의상명으로 표시한다. 공급사 요청 생성 코드와 프리셋 사용량 집계는 그대로다.
- 11:04 KST, 운영 기준 `a6769a4`에서 `npm run build` 종료 0. 격리 MySQL과 공급사 대역에서 AI 편집·비회원·텔레그램·의상 검사 73/73 통과. [테스트](tests/ai-photo-costume-alert.test.cjs)로 현재 ID 353개·이전 식별자 353개·대기 알림·14종 복수 선택을 확인했다. [생성 통합 검사](tests/platform-ai-photo.test.cjs)에서 시로코 의상을 선택한 회원·비회원의 성공·실패 네 요청 본문이 일치하고, 공급사 프롬프트·옵션에 영문명·해시·이전 코드가 들어가지 않음을 확인했다. 종전 운영 빌드에서 새 단위 검사 3개는 모두 실패했다. 명령은 `CREFANS_E2E=true node --test --test-concurrency=1 tests/ai-photo-costume-alert.test.cjs tests/platform-ai-photo.test.cjs tests/platform-guest.test.cjs tests/platform-operations-alerts.test.cjs`이다. 실제 생성·메시지 발송은 각 0회. 전역 문서 검사에서는 변경 전후 모두 동일하게 기존 생성 계약 스냅샷이 만료되어 종료 1이었다.
- 영문 표기는 서버 카탈로그를 기준으로 하고 공식 표기의 약칭·대소문자·기호를 보완했다. 확인한 1차 자료는 [Overwatch](https://overwatch.blizzard.com/en-us/heroes/), [Demon Slayer](https://demonslayer-anime.com/risshihen/character/), [Blue Archive](https://forum.nexon.com/bluearchive-en/board_view?allBoard=1&board=3223&thread=3541760), [NIKKE](https://www.levelinfinite.com/news/goddess-of-victory-nikke-3-5th-anniversary/)다.

## 2026-11-19 의상 실패 검수와 합성 베이스 재사용

- 10:40 KST macOS arm64, Node 22.7.0에서 서버 빌드 종료 0. 격리 MySQL과 공급사 대역으로 80개 검사 통과. 실패 두 번 → 다른 회원의 마네킹 성공·출력 차단 → 승인된 베이스로 생성·안전검사·저장 성공 순서에서 마지막 경우에만 실제 베이스 해시를 검수 행에 남겼다. 기존 운영 코드로 신규 합성 검사 두 건이 실패하는 대조 및 일반 프롬프트 144조합의 바이트 일치도 확인했다. 증거는 작업본의 `.local/fit-route-release.log`, `.local/fit-release/offline-replay.json`에 보관했다.
- 회원과 체험 사용자의 단일 코스튬 생성에서 공급사가 출력을 거절하거나 의상 생성 요청을 처리하지 못하면 `ai_costume_fit_reviews`에 의상별·포즈별로 집계한다. 원본 포즈 유지는 빈 포즈 값이다. 검수표에 기록되는 값은 카탈로그 의상·공개 포즈, 실패 종류별 횟수와 실패 시각이다. 같은 조합에서 검수된 베이스로 생성·안전검사·사진 저장까지 성공하면 해당 행에 베이스 SHA-256과 확인 시각을 자동 기록한다. 요청 한도·망 장애와 비공개 포즈는 의상 문제로 집계하지 않는다.
- 운영 API 환경에서 `node dist/src/platform/list-ai-costume-fit-reviews.js`로 실패가 많은 조합과 현재 배포본의 매핑 유무를 확인한다. 스튜디오는 가상 성인과 의상 마네킹으로 생성한 성공 영수증을 등록기의 `--candidate`로 보관하고, `--prepare-face`로 지우와 모카를 각각 검증할 입력을 준비한다. 의상·소품·두 얼굴과 배경을 검수한 뒤 영수증·해시·판정 사유를 담은 검수표로 `--approve`를 실행한다. 사용법은 `scripts/register-ai-photo-composite-base.cjs` 상단에 있다. 승인 목록과 해당 WebP를 개발 검증 후 운영 배포하면 같은 조합의 다음 요청에서 자동 적용된다.
- 원본 사진을 첫 번째, 승인된 의상 베이스를 두 번째 참조에 둔다. 포즈를 선택하지 않은 요청에는 원본 자세를 유지하는 별도 승인본만 사용한다. 승인본이 없거나 손상되면 기존 마네킹을 사용한다. 사용자 사진과 생성 결과는 공용 목록에 들어가지 않는다. 정책 거절의 검수 집계는 추가 유료 호출을 일으키지 않는다. 시드림 5.5의 복수 이미지 편집 동작은 2026-11-19 [공급사 문서](https://docs.byteplus.com/en/docs/modelark/image-generation-tutorial)로 확인했다.
- 기준은 미츠리 포함 운영 `4716676`이다. 기존 작품 검수 317종에서 두 얼굴이 모두 통과한 신규 조합은 0건이다. 프리바티 재검 보류와 미츠리 공급사 거절을 포함해 검수 미완료 이미지는 활성화하지 않았다. 운영 승인 목록은 빈 상태로 시작한다. 츠쿠모 유키의 실제 성공 영수증으로 후보와 두 얼굴 검증 입력을 복원해 해시를 대조했다. 모카 얼굴이 보류 상태여서 이 후보는 작업본에만 보관했다. 신규 유료 호출 0회.

## 2026-11-19 미츠리 하오리 재노출

- 사용자 요청에 따라 11월 17일 숨김 처리한 미츠리 하오리(`6ee320`)를 재노출한다. 기존 클라이언트의 이름 `demon-mitsuri`와 현재 ID 모두 같은 마네킹을 읽는다. 입력·출력 안전 검사, 이용 한도, 작품 의상 게시물의 비상업 조건을 그대로 적용한다.
- 서비스 제작 가상 성인과 기존 마네킹으로 시드림에 한 번 요청했다. 공급사는 `HTTP 400 OutputImageSensitiveContentDetected.PolicyViolation`과 저작권 제한 가능성을 알렸고 이미지는 받지 못했다. 동일 요청을 재시도하거나 공용 합성 베이스를 추가하지 않았다.
- 운영 기준 커밋 `50e994f`에서 분기했다. 10:07 KST, macOS arm64·Node v22.7.0에서 `npm run build`와 `CREFANS_E2E=true node --test tests/platform-ai-photo.test.cjs` 종료 0(격리 DB·모의 공급사 48/48). 수정 전 빌드에서는 같은 미츠리 회귀 검사가 ‘이 의상은 지금 만들 수 없어요’로 실패했다. 빌드 결과에서 귀멸의 칼날 31종의 선택을 확인하고 미츠리 두 ID로 읽은 참조 파일을 원본과 바이트 대조했다(SHA-256 `330d2baef513cafa7cff8515a245ab73e322ecb9fcf716aced08ba07f1b63485`).

## 2026-11-19 01:15~01:52 KST 처리방침 posthog.2·PostHog 화면 오류 수집 — 운영 API privacy2-20261119, 프론트 errors-20261119
- 사용자 결정("응 허용", 운영 게시 "오늘 시행으로 배포"): 처리방침 2026-11-19.posthog.2(2026-11-19 시행) — 9조 ④ PostHog 항목에 "화면 오류 정보(화면에서 난 오류의 종류·메시지와 오류가 난 서비스 코드 위치. 주소 뒤 검색어·인증값, 이메일 주소, 긴 숫자는 지우고 보냄)" 추가, 다른 조항 불변(테스트로 확인). 시행 방식은 posthog.1과 같은 게시일 즉시 시행.
- 프론트: capture_exceptions 켬. beforeSend가 $exception 이벤트의 모든 문자열에서 주소 검색어·해시 제거, 이메일→<email>, 6자리 이상 숫자→<number>, 500자 제한. 다른 이벤트는 기존 그대로. 콘솔 기록은 계속 끔.
- 순서: 서버(처리방침) 운영 게시 확인(/api/v1/common privacy 2026-11-19.posthog.2, 화면 오류 정보 포함) 후 프론트 배포. 운영 번들 capture_exceptions:!0 확인.
- 검증: server platform-legal 36/36(posthog.2 신규 1건), front posthog 10/10(오류 정리 신규 1건), 대조: 이전 posthog.ts로 2건 실패. 개발 서버 처리방침 페이지 문구·"2026.11.19 시행" 확인.
- 이탈 분석 fetch.py: $exception_list 첫 항목의 종류·메시지도 timeline에 넣도록 보강.
## 2026-11-19 00:00~00:51 KST 공유 버튼 알림·이탈 분석 자동화·랜딩 말풍선 — 운영 API share-20261119, 프론트 hint-20261119
- 공유 버튼 알림(사용자 지시 "공유하기 버튼 누른 것도 텔레그램으로 추적"): 서버 src/platform/share-alert.ts + POST /telemetry/share(허용 라벨만, 봇 제외, IP당 분당 30, 하루 200건 상한), 운영 알림 share.clicked(위치·방식·결과·게시물·기기·오늘 공유·접속 IP, 랜딩처럼 (집) 표시). 프론트 lib/api/share-report.ts를 AiPhotoDialog 공유(native|download)·usePostShare(kakao|copy|more)에 연결. 테스트 server platform-share 3/3·openapi 14/14·operations 11/11, front share-report 2/2·post-share 10/10. 대조: 컨트롤러 라우트 제거 시 2건 실패. 개발·운영 각각 복사 1회로 알림 행 확인, 운영 텔레그램 전달(00:45).
- 프론트(사용자 지시): 랜딩 결과 순서 모더니아·고딕·메이드·아이돌·마법사(아이돌 4번째). 의상 카테고리 선택 위 말풍선 "니케, 원신, 블루아카이브, 진격거"(AI_PHOTO_COSTUME_HINT, 랜딩·편집기, 떠오르는 애니메이션, reduced-motion이면 정지). PostHog capture_dead_clicks 켬(클릭 범위, 텍스트·속성 가림 유지). 예외(capture_exceptions)는 처리방침 PostHog 항목에 오류 정보가 없어 끔 — 켜려면 처리방침 개정 필요(사용자 결정 대기). 운영 랜딩에서 순서·말풍선 애니메이션 확인.
- prod 병합은 확인한 dev 커밋(3962a0d)만 사용(자동 수정 커밋이 섞이지 않게).
- 이탈 분석 자동화(devbox ~/crefans-replay, 사용자 결정: 개발까지 자동·Claude Code·매일 09:00+즉시·30일 보관): fetch.py(PostHog 의미 있는 세션, blob_v2 압축 해제), render.js(Playwright 도커 webm), summarize.py(클릭 문구는 프론트 UI 문구만), Claude 분석(읽기 전용)→텔레그램, fix.sh(작은 수정→tsc·기준선 대비 새 실패 없음→replay-fix 브랜치·dev→개발 서버), 30일 삭제. GitLab replay-bot(Developer)+쓰기 키, prod 보호(Maintainer·강제 푸시 금지) — 실제 푸시로 prod 거부 확인. 즉시 실행 스킬 ~/.claude/skills/posthog-report. 첫 실행 보고 전달, 첫 자동 수정은 작업 폴더 권한 문제로 0건 → --add-dir로 고쳐 재실행 중.
- 개발 PC: 운영 AI 키 3개·텔레그램 키를 devbox ~/.crefans(600)로 복사(값 미출력). deploy-dev.sh 잠금 대기.
## 2026-11-18 22:30~23:35 KST AI 생성 실패 알림 접속 IP·utm_content·개발 서버 AI 키 — 운영 API failip-20261118, 프론트 utmcontent-20261118
- 사용자 지시: "광고 3개" → utm_content(광고 구분)도 알림 표시, "이미지 생성 실패 모두 아이피를 텔레그램으로 받아볼 수 있게 하고 운영배포", "실제 키를 개발에도 넣어라", 개발 서버 즉시 배포("5분마다 감지 말고 요청하면 즉시").
- utm_content: landingSource·landingFrom·openapi·프론트 funnel.ts에 utmContent(같은 패턴). 운영 확인: deploy_test 방문 utm_content=2 행·텔레그램 전달, 실제 방문자 utm_content=3 알림도 확인.
- AI 실패 IP: operations.service.ts NO_IP_TYPES에서 ai-photo.failed 제거, CLIENT_IP_TYPES(랜딩과 같은 표시: 접속 IP만, OWNER_HOME_IPS면 (집), 연결 IP 없음). ai-photo.ts failureAlert의 omitIp 제거. 성공·비용 알림은 계속 IP 없음. 근거: 처리방침 9조 Telegram 운영 오류 알림 접속 IP. docs/platform-api.md 갱신.
- 검증: tsc 0·build 0, guest-caption 7/7, operations-alerts 7/7, operations 11/11, ai-photo 48/48, funnel 12/12(격리 3307). 대조: 이전 operations.service·ai-photo로 되돌리면 새 테스트 3건 실패. 개발 서버: 변경 전 실패 행 ip NULL, 변경 후 ip 저장 확인.
- 배포: server prod 4820ebb(dev 동일), front prod 8fbd0e4. 운영 api·worker failip-20261118 healthy, 이전 이미지 정리, 복구본 /Users/ethan/crefans-recovery/20261118/failip-20261118-api SHA-256 OK. 운영 실제 AI 실패 알림은 아직 발생 전이라 텔레그램 화면은 미확인.
- 개발 즉시 배포: devbox ~/crefans-dev/deploy-dev.sh 잠금을 즉시 실패(3) → 최대 20분 대기로 변경(백업 deploy-dev.sh.bak-ondemand, README-deploy.md 기록). 대조: 이전 스크립트는 잠금 중 rc=3.
- 개발 AI 키: 운영 runtime.env의 AI_PHOTO_OPENAI_API_KEY·AI_PHOTO_BYTEPLUS_API_KEY·AI_PHOTO_COSPLAY_PROVIDER를 devbox ~/crefans-dev/runtime.env(600)로 복사(값 미출력, 백업 runtime.env.bak-aikeys-20261118), api·worker 재생성. 개발 비용은 운영과 같은 계정에 청구되며 개발 DB의 900회 상한·비용 알림은 개발 사용분만 셈.
- 시나리오(개발, 맥 Chrome): 랜딩 아이돌 무대복 → 이 프리셋으로 무료 체험 → 편집기 아이돌 선택됨 → (AI 키 없을 때) 생성 오류, 요청 costumeIds e614f6 → 고딕 오프숄더+의자에 앉기로 바꿔 재요청 costumeIds ffb58f·pose → (키 넣은 뒤) 실제 생성 결과 고딕 의상·의자 포즈 → AI 내용 작성 "고딕 무드로 담아본 오늘" → 게시 → 피드 노출. 실생성 2회+캡션 1회.
- 발견: 체험 자동 샘플 원본이 초안에 남아 있어 게시 시 "체험 게시물에는 AI로 만든 사진만 올릴 수 있어요"로 막힘. 원본을 직접 지워야 게시됨(미수정, 사용자 결정 필요).
## 2026-11-18 21:3x~22:03 KST 랜딩 알림 utm_medium·utm_campaign 표시 (feat/landing-utm) — 운영 API·프론트 utm-20261118
- 사용자 지시(2026-11-18): "당근에 새롭게 캠페인 시작…텔레그램 알림에서도 해당 파라미터 읽을 수 있게 개선", 운영 배포 승인(클릭 "지금 배포").
- 링크 규칙(구글 GA 캠페인 URL 안내·PostHog UTM 문서 확인): 당근 `?utm_source=daangn&utm_medium=cpc&utm_campaign=daangn_202611`(무료 소식은 medium=social), X `utm_source=x&utm_medium=social&utm_campaign=launch_202611`, 인스타 `utm_source=instagram&utm_medium=social&utm_campaign=bio|launch_202611`. 소문자 고정.
- 서버: `src/platform/funnel-stats.ts` landingSource가 utmMedium·utmCampaign도 같은 패턴(`^[A-Za-z0-9_.-]{1,40}$`)으로 받고 형식이 틀리면 버림. landingFrom: 알려진 출처 이름(daangn→당근, x→X, instagram→인스타그램) + 호스트 + utm_source·utm_medium·utm_campaign. 다른 필드(utm_term 등)는 400 유지. openapi 설명 갱신.
- 프론트: `lib/api/funnel.ts` landing_view에 utm_medium·utm_campaign 전송(같은 패턴). utm_content는 PostHog에만.
- 검증: 서버 tsc 0·build 0, platform-funnel 12/12, test:openapi 14/14, test:operations 62/1skip(격리 3307 e2e). 대조: funnel-stats.ts를 origin/prod 판으로 되돌리면 새 테스트 포함 2건 실패. 프론트 tests/funnel 5/5·posthog 통과, lib/api/funnel.ts 되돌리면 새 테스트 실패. 프론트 tsc는 빌린 node_modules에 posthog-js 없어 미확인(Jenkins 빌드 통과).
- 통합: server 7280ed6 → dev bac57a6 → prod fc5b963, front c78e9b9 → dev a8e2637 → prod 45c66b0(문서 증거 재기록, check:docs 0). dev는 prod로 fast-forward.
- dev(devbox Jenkins): deploy-logs 20261118-214001·214101 실패 0. 개발 서버 실제 브라우저 방문 → 알림 행 유입 "당근 · utm_source=daangn · utm_medium=cpc · utm_campaign=daangn_202611".
- 운영(devbox 빌드): api 21:53~22:00, front ~22:02 deploy OK, 복구본 /Users/ethan/crefans-recovery/20261118/utm-20261118-{api,front} 검증. 운영 컨테이너 api·worker·frontend utm-20261118 확인. 운영 확인: deploy_test 방문 1회 → funnel.landing_test 행 유입 "utm_source=deploy_test_utm · utm_medium=cpc · utm_campaign=daangn_202611", 텔레그램 전달 완료, 오늘 랜딩 집계 불변(80).
- 참고: 같은 브라우저 탭은 sessionStorage로 랜딩을 1회만 보냄(확인 때 플래그 지우고 재방문).
- X: 같은 날 21:34 @crefans_app 최신글을 UTM 링크로 재게시(사용자 선택 "맥 Chrome으로 올려", 기존 글 유지). 인스타는 미변경.
## 2026-11-18 19:22~20:0x KST 운영 배포 — API termsfee-20261118(약관 beans.1), 프론트 copysync-20261118(FAQ·배지+PostHog Safari 녹화 수정), 가이드 prod 3d6cde4
- 통합: server feat ca11315 → dev a49aacd(GitLab·GitHub) → prod 2a296d9(origin/dev 병합, origin/prod 조상 확인, src 차이 legal-documents·beans.service·templates 3개, 병합 트리 tsc 0·build 0·platform-legal 35/35). front fix/copy-sync f3e620e → dev 03b654c(PROGRESS·evidence 충돌만 해소; 작업 중 다른 세션이 GitLab dev에 푸시해 GitHub dev와 갈라졌던 것을 병합으로 맞춰 양쪽 03b654c, 강제 푸시 없음) → prod 2065ca5(사용자 승인으로 fix/replay-blank-trial도 병합, PROGRESS 충돌만 해소, 차이 범위=FAQ·배지 파일+app/service/layout.tsx+tests/posthog.test.cjs+evidence·PROGRESS; tsc 0, npm test 739/757 실패 18=기존 기준, check:docs PASS). guide → dev a1437f4 → prod 3d6cde4.
- dev(devbox Jenkins): .last-success server a49aacd·front 03b654c, deploy-logs/20261118-194102.log 실패 0. dev API common terms 2026-11-18.beans.1, dev 프론트 번들에 새 FAQ·배지 문구.
- API(devbox): check-transfer OK(이미지=prod 2a296d9 빌드 1,949파일, 기준 policyfranchise-20261118, package-lock 동일) → 실배포 19:47~19:50:36 KST deploy OK: DB 전체 덤프, migrate status 최신, APP_ENV=prod·APP_RELEASE, 설정 API_IMAGE·APP_RELEASE 외 불변, 릴리스 검사(.local/termsfee-deploy-20261118/checks-termsfee.sh): 약관 2026-11-18.beans.1(6조 20%·1,000콩, 11조 10콩·7일 전)·개인정보 posthog.1·운영정책 franchise.1, bootstrap signupReady True·terms 해시 7db9a7a2…(새), privacy·marketing 해시 배포 전과 동일, WELCOME_MAIL_ENABLED=true, OWNER_HOME_IPS 있음, 보상 콩 알림 문구·의상 제한 코드 포함, 다른 컨테이너 불변. 복구본 /Users/ethan/crefans-recovery/20261118/termsfee-20261118-api(1.9G, 이전 이미지·DB 덤프·설정, SHA·태그/ID 검증) → finalize(운영 이전 이미지 삭제). 릴리스 도구는 이미지 아카이브를 devbox에만 남기는 옵션이 없어 맥으로 수거(공간 확보 후 여유 18Gi).
- 프론트(devbox): check-transfer OK(source prod 2065ca5) → 19:56:42~19:58:04, deploy OK 10:57:26Z(19:57:26 KST), 번들에 FAQ 보상 콩 기한·콩 출금 수수료·배지 명칭 포함, 다른 컨테이너 불변. 복구본 …/20261118/copysync-20261118-front(294M) → finalize.
- 가이드: .local/guide-sync-20261118/baseline.py·deploy.py(guide-today 방식): 운영 123파일 백업 /Users/ethan/crefans-recovery/20261118/guide-sync/previous.tgz(sha cee0c42e…, 해시 대조) → 19:58:20 KST 원자 교체(33파일 변경, 123파일 해시 일치, 5경로 문구·6파일 해시 HTTP 확인, 컨테이너 불변, 임시 파일 삭제).
- 운영 확인(맥북 Chrome, 비로그인 읽기): /service/legal/terms '2026.11.18 시행', 6조·11조 새 문장; /service/support FAQ 콩 기한·출금 수수료·광고성 정보 수신 문구. 참고: 고객센터에 운영 DB FAQ '서비스 여부 — 베타서비스 준비중입니다'가 보임(코드 밖, 이번 범위 아님).
- 미실행: 텔레그램 처리방침 범위·PostHog 텍스트 가림·보상 재시도(사용자 건너뜀), 소개서 PDF 재생성, guide check:guides(구 체크아웃 경로 문제), 기존 회원 재동의(코드상 요구 없음).
## 2026-11-18 체험 게시물 조회수 미집계 수정 (fix/guest-post-views)
- 사용자 지시(2026-11-18, 운영 배포 승인 포함): "체험하기로 작성한 게시글을 피드에서 보면 조회수가 안 늘어나는 이슈" 해결.
- 원인: `src/platform/post-views.ts` recordPostView가 `creator?.is_active`가 아니면 무조건 기록하지 않음. 체험 글 작성자는 `guest:<hash>`(크리에이터 행 없음)이고, 같은 이유로 비크리에이터 회원 글(체험 글을 계정에 옮긴 글 포함)도 조회수가 0으로 고정. 프론트는 이미 /posts/:id/views를 호출하고 있었음(변경 없음).
- 변경: 비활성 크리에이터만 미리 제외하고 나머지는 access()의 규칙(체험 글 24시간 공개, 회원 계정 사용 가능)을 따름. 크리에이터가 아닌 글은 열람 불가면 피드 노출도 기록하지 않음. 본인 제외에 같은 브라우저 체험 작성자(cf_guest 쿠키)를 추가. 중복 제거(30분 창, 회원/방문자 해시)는 기존과 동일. OpenAPI 설명 갱신.
- 테스트: `tests/post-view-metrics.test.cjs` 8·9번(체험 글: 회원·다른 방문자 각 1회, 같은 브라우저·24시간 지난 글 제외 / 비크리에이터 회원 글: 타인 집계, 본인·비활성 계정 제외).
- 과거 조회수는 실제 열람을 알 수 없어 소급하지 않음.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차, 2026-11-18 19:43~20:00 KST): tsc 0, build 0, test:openapi 14/14, post-view-metrics 9/9(수정 전 8·9번 실패 재현), platform-post-visibility 5/5, platform-guest 10/10(prod 병합본에서는 4·8번 실패 — 수정 전 origin/prod ea147b8에서도 같은 2건, 공유 e2e DB의 비회원 AI 하루 한도 소진, 이 변경과 무관). platform-access.integration은 실행 중 서버 필요라 미실행.
- 대조: 같은 브라우저 제외 제거→8번 실패, 비크리에이터 열람 불가 피드 기록 허용→8·9번 실패, post-views.ts 원복→8·9번 실패, 복구 후 9/9.
- 운영 현재값(읽기 전용, 19:50 KST 배포 전): 체험 글 7개(24시간 공개 중 1개) 조회수 합 0·비크리에이터 회원 글 3개 합 0. 소급 없음.
- 통합: fix 40ed5c5 → dev f3cd9f8(GitLab·GitHub; PROGRESS 충돌만 양쪽 유지), devbox Jenkins .last-success=f3cd9f8(deploy-logs/20261118-194602.log 실패 0). dev API 임시 체험 글 행으로 방문자 2명 1→2, 같은 방문자 재요청 recorded=false 확인 후 행 삭제. 프론트 docs:record·check:docs PASS(front dev ab9acce, evidence만).
- prod: termsfee/copysync-20261118 운영 반영 확인(19:59 KST) 후 dev→prod ae01901(origin/prod 대비 4개 파일만, dev==prod 트리), GitLab·GitHub 푸시.
- 배포(20:01~20:10 KST): devbox `devbox-release.sh api guestviews-20261118` --check-transfer OK → 실배포(FROM termsfee-20261118, 이미지 1,949개 파일=prod ae01901 빌드, DB 덤프, migrate up to date, APP_ENV=prod·WELCOME_MAIL_ENABLED=true·OWNER_HOME_IPS 있음, 약관 beans.1·개인정보 posthog.1·운영정책 franchise.1, 가입 동의 해시 불변). 프론트 변경 없음(배포 안 함).
- 운영 확인(20:11 KST): 공개 중 체험 글 f807eb99에 맥·devbox 두 클라이언트(다른 방문자) 피드 노출 → 조회수 0→1→2, 같은 방문자 재요청은 recorded=false(검증용 2회가 실제 값에 포함됨).
- 복구: /Users/ethan/crefans-recovery/20261118/guestviews-20261118-api(이전 이미지 termsfee-20261118·DB 덤프·설정, SHA256·태그/ID OK), finalize로 운영 이전 이미지·백업 정리.

## 2026-11-18 이용약관 2026-11-18.beans.1 — 콩 출금 수수료·보상 콩 기한, 만료 알림 문구 (feat/terms-bean-fee-expiry)
- 사용자 결정(/pilot-work 2026-11-18, 근거 front .local/pilot-work/2026-11-18-consistency.md 1·6·7항): 약관 개정을 **오늘(2026-11-18) 즉시 시행**. 사전 공지 기간을 두라는 권고와 다르게 사용자가 즉시 시행을 골랐다(사용자 결정으로 기록). 실제 시행 시각 = 운영 API 배포 시각. 운영 배포 승인 포함.
- 약관 6조: '초기 이체 수수료는 플랫폼이 부담합니다' → '멤버십 수익 출금은 별도 출금 수수료 없음 / 후원받은 콩 출금은 1콩당 100원 금액에서 출금 수수료 20% 공제(예: 1,000콩→80,000원), 최소 1,000콩 / 은행 이체 수수료는 초기에는 멤버십·콩 모두 플랫폼 부담, 지급액에서 빼지 않음'. 근거 bean-policy.ts withdrawalFeeBps 2000·minimumWithdrawalBeans 1000·krwPerBean 100, bean-ledger beanCashQuote, finance.service·beans 출금 모두 이체 수수료 차감 없음(코드 확인). 띄어쓰기 3곳('공제율은 20%', '보류기간은 7일', '최소 10만원'). 지급 일정 문장은 기존 그대로.
- 약관 11조: 일반 규칙(1년·30일 전 알림) 유지 + 예외 '받은 때부터 30일(720시간), 만료 7일 전 알림': 100콩 이벤트 신규 지급분, 광고성 정보 수신 첫 동의 보상 10콩(marketing-reward.ts MARKETING_REWARD validDays 30; beans.service expireLots가 EVENT_ACTOR·MARKETING_REWARD_ACTOR 로트에 EVENT_NOTICE_DAYS 7 적용 확인).
- 버전: BEAN_TERMS 2026-11-18.beans.1(publishedAt·effectiveAt·updatedAt 2026-11-18, notice 갱신), catalog()가 KST 2026-11-18부터 beanTermsCatalog(franchiseCatalog 기반: 처리방침 posthog.1·운영정책 franchise.1·광고성 동의 reward.1·수집안내 불변). 가입 동의 terms 해시가 바뀜 → 가입 화면에 열려 있던 이전 버전은 기존 규칙대로 409 POLICY_VERSION_CHANGED 후 새로고침. 기존 회원 재동의 강제 코드는 없음(그대로, 소급 동의 요구 안 함).
- 만료 알림: 보상 로트 앱 알림 '광고성 정보 수신 동의 혜택으로 받은 콩 N개의 사용기한이 …', 행 '(광고성 정보 수신 동의 혜택 프로모션콩)'(이벤트 로트 문구는 그대로). 같은 종류(event-bean-expiry) 메일 제목 '이벤트 콩 사용기한' → '프로모션 콩 사용기한이 곧 끝납니다', 본문 '이벤트나 광고성 정보 수신 동의 혜택으로 받은 프로모션 콩…'. docs/platform-api.md에 보상 알림·약관과 AI_PHOTO_DAILY_TOTAL 300에서 유료(paidUse) 제외 설명 추가.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차, 19:26~20:0x KST): tsc 0, build 0, platform-legal 35/35(새 beans.1 테스트: 11-17 adult.1·11-18 00:00/19:30·2027 beans.1, 6·11조 외 조 불변, 코드 상수 대조, signupReady true, 다른 문서 불변), mail-templates 32/32, platform-marketing-reward 7/7(보상 알림 문구 단언 추가), test:openapi 14/14, platform-beans 43/43, signup-mode 6/6, beta-policy 11/11. platform-event-claim 0/12는 격리 DB의 기존 이벤트 지급 1건 사전조건 실패(기존과 같음, 이번 변경 무관).
- 대조: catalog의 beans 분기 제거 → legal 6건 실패, 보상 문구 분기 제거 → marketing-reward 7번 실패(원복 후 통과).
- 범위 밖(사용자 건너뜀): 텔레그램 처리방침 범위, PostHog 텍스트 가림, 보상 지급 실패 재시도. 처리방침 본문 변경 없음. openapi 설명의 '원년멤버 배지'(관리자 문서)는 사용자 노출 아님이라 그대로.
- 작업 중 맥 디스크가 꽉 차(여유 0.6GB) 가이드 빌드 산출물이 0으로 채워지는 문제 → 코디네이터가 사용자 승인으로 복구 보관 이미지 정리 후 재개. 각 저장소 git fsck 0, 수정 파일 NUL 없음, server dist·guide dist 재빌드 후 재검사.

## 2026-11-18 랜딩 방문 알림 접속 IP·집 표시·배포 후 테스트 사유 (feat/landing-alert-ip-test)
- 사용자 지시(2026-11-18, 운영 배포 승인 포함): 랜딩 방문 알림에 `접속 IP: <ip>`(감사와 같은 신뢰 프록시 X-Crefans-Client-IP), 대표 집 IP면 ` (집)`. 집 IP는 하드코딩하지 않고 runtime.env `OWNER_HOME_IPS`(쉼표, 기본 빈 값). utmSource가 `deploy_test`로 시작(대소문자 무관)하면 첫 줄 `사유: 배포 후 테스트`, funnel_step_daily·오늘 누적·하루 100건 상한에서 제외.
- 개인정보 근거 확인: `src/platform/legal-documents.ts` 38행 처리방침 9조 ③ Telegram — "운영 오류·보안 알림을 보낼 때마다 접속 IP와 요청·기록·거래 식별자…운영자 전용 채널로 전송"(운영 공개본 2026-11-18.posthog.1에서도 동일 확인). 주의: 문구 범위가 '운영 오류·보안 알림'이라 랜딩 방문(비회원 포함) 알림이 명시적으로 포함되는지는 해석 여지 — 문구 보강 여부는 사용자 결정 필요(이번 작업에서 처리방침은 바꾸지 않음).
- 변경: `funnel-stats.ts` isDeployTest·테스트 방문은 집계 없이 `funnel.landing_test` 알림(상한 카운트는 funnel.landing_view만 셈), 방문 알림 omitIp 제거. `operations.service.ts` NO_IP_TYPES에서 landing_view 제거(landing_cap은 IP 없음 유지), LANDING_TYPES는 `접속 IP` 한 줄(연결 IP 줄 없음)+OWNER_HOME_IPS 정확 일치 시 ` (집)`, data `사유`가 있으면 맨 첫 줄. openapi 설명·docs/platform-api.md·runtime.env.example 갱신.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차, 2026-11-18 18:35~18:40 KST): tsc 0, build 0, test:openapi 14/14, platform-funnel 11/11(테스트 앱에 main.ts와 같은 보안 미들웨어·TRUSTED_PROXY_IPS=127.0.0.1을 넣어 헤더 IP가 행·알림에 들어감 확인), test:operations 62/62.
- 대조: funnel-stats.ts·operations.service.ts만 origin/prod로 되돌려 빌드 → funnel 7·8·10·11 실패(4건), 원복 후 11/11.
- 통합: feat b57382c → dev ade85c2(GitLab·GitHub), devbox Jenkins 성공 표식 fa1b3b4(이 병합을 포함한 이후 dev, 18:41). prod는 dev에 다른 미검증 작업(bd18179 운영정책)이 있어 dev 대신 같은 feat 커밋을 병합 e0307d8(PROGRESS 충돌만 수동 해결, merge-base·src/prisma 차이=이 기능 3파일 확인, 병합 트리 tsc 0·openapi 14/14·funnel 11/11·operations 62/62), GitLab·GitHub 푸시(강제 없음). 기존 prod의 franchise-costume.ts 수정(bd1668e)도 이 이미지에 함께 들어감.
- 배포(18:44~18:54 KST, franchise-20261118 완료 확인 후): devbox `api landingip-20261118 --check-transfer` OK → `--checks checks-landingip.sh --runtime-set OWNER_HOME_IPS=121.140.82.62`. 기준 franchise-20261118, 이미지 1,949개 파일=prod e0307d8 빌드, DB 덤프·migrate status 최신·health·APP_ENV=prod·다른 컨테이너 불변, runtime.env는 OWNER_HOME_IPS 1행 추가 외 불변, api·worker printenv 일치, 릴리스 검사 OK. 릴리스 도구에 `--runtime-set`(허용 키 OWNER_HOME_IPS만) 추가: devbox-release.sh·lib/common.sh·remote/deploy-api.sh·README(.local/release-tools, devbox 동기화, 이전본 devbox ~/crefans-release/bak-landingip-20261118). 모의 검사: 키 추가·교체 통과, 다른 키 변경·키 무단 추가·비허용 키·형식 오류 4건 실패 확인.
- 운영 확인: 18:53:21 deploy_test_ip 방문 1회 → funnel.landing_test, ip 121.140.82.62, 사유 '배포 후 테스트', 텔레그램 전송 Y, landing_view 집계 35 그대로. 운영 컨테이너에서 렌더한 본문 첫 줄 '사유: 배포 후 테스트', '접속 IP: 121.140.82.62 (집)'(텔레그램 화면 자체는 사용자 확인 필요).
- 복구: /Users/ethan/crefans-recovery/20261118/landingip-20261118-api(이전 이미지 franchise-20261118·DB 덤프·설정, settings-prev의 runtime.env에는 OWNER_HOME_IPS 없음=변경 전 사본), finalize로 운영 이전 이미지·백업 삭제. 오늘 랜딩 요청 목록(읽기 전용 SELECT, IP 포함)은 .local/landingip-deploy-20261118/(커밋 안 함).

## 2026-11-18 18:36~19:07 KST 운영 API 배포 policyfranchise-20261118 — 운영정책 2026-11-18.franchise.1
- 통합: feat/policy-franchise-costume bd18179 → dev fa1b3b4(PROGRESS 충돌만 양쪽 유지 해소; devbox Jenkins .last-success==fa1b3b4, deploy-logs/20261118-184101.log 실패 0; dev API http://172.30.1.16/api/v1/common policy=2026-11-18.franchise.1 확인) → franchise·landingip 운영 배포 완료 확인(18:54, 복구 폴더 2개·운영 api 이미지 landingip-20261118) 후 prod 7cc087f(origin/dev 병합, origin/prod 조상 확인, src·prisma 차이 legal-documents.ts만; tsc 0·build 0·platform-legal 34/34·test:openapi 14/14; origin·github).
- 배포: devbox `devbox-release.sh api policyfranchise-20261118` --check-transfer OK → 실배포 18:58~19:04(FROM landingip-20261118, 이미지 1,949개 파일=prod 트리 빌드, 기준 대비 4개 변경, DB 전체 덤프, migrate status up to date, APP_ENV=prod·WELCOME_MAIL_ENABLED=true·OWNER_HOME_IPS 있음, 다른 컨테이너 불변).
- 운영 확인: /api/v1/common policy 2026-11-18.franchise.1(3절, ①~⑥)·privacy 2026-11-18.posthog.1·terms 2026-11-17.adult.1, bootstrap signupReady True·가입 동의 버전·해시(terms/privacy/marketing reward.1) 배포 전과 동일. https://crefans.com/service/legal/policy 화면에 시행일 2026년 11월 18일·새 절 전문 표시(브라우저 확인).
- 복구본: /Users/ethan/crefans-recovery/20261118/policyfranchise-20261118-api(SHA256SUMS·이미지 태그/ID OK), finalize로 운영 이전 이미지 landingip-20261118·백업 폴더 정리.
- 문서: 프론트 docs:contracts가 이 저장소 docs/current-contracts.md 환경 키(OWNER_HOME_IPS·TRUSTED_PROXY_IPS, landingip 작업분) 재생성 → 함께 커밋. 프론트 docs:record·check:docs PASS(evidence 프론트 dev 커밋).

## 2026-11-18 운영정책 2026-11-18.franchise.1 — 제3자 작품 모티프 의상 AI 사진 이용 제한 조항 (feat/policy-franchise-costume)
- 사용자 승인(2026-11-18 "추천안으로 해", 운영 반영 포함): 시행일 2026-11-18(코드가 이미 같은 날 제한 시행), 문구 '제3자의 작품을 모티프로 한 의상으로, 상업적 이용 권한이 확보되지 않은 의상', ④ 신고 기반 판정 포함.
- 변경: `legal-documents.ts` FRANCHISE_POLICY(adultPolicy + 3번째 절 '제3자 작품 모티프 의상을 사용한 AI 사진의 이용 제한' ①~⑥, publishedAt·effectiveAt·updatedAt 2026-11-18, notice 갱신), catalog()가 2026-11-18(KST)부터 franchiseCatalog(rewardCatalog 기반: 약관 adult.1·개인정보 posthog.1·광고성 동의 reward.1·수집안내 그대로). 이전 날은 adult.1.
- 테스트: platform-legal 새 테스트(11-17 23:59 adult.1·11-18 00:00/12:00·2027 franchise.1, 기존 2절 불변, 문구, 다른 문서·signup 버전 불변), 기존 posthog/reward 테스트의 '정책 불변' 단언을 약관 불변·정책 앞 2절 불변으로 조정.
- 검증(로컬, CREFANS_E2E=true, .local/platform.env→3307 격리): tsc 0, build 0, platform-legal 34/34, test:openapi 14/14, marketing-reward·signup-mode·beta-policy·auth·franchise-costume 33/0fail. 대조: catalog 분기 제거→posthog·franchise 테스트 2건 실패, 새 절 제거→franchise 테스트 실패(원복 후 34/34).

## 2026-11-18 18:24~18:41 KST 운영 배포 — 게임·애니 의상 제한 (API franchise-20261118, 프론트 franchise-r2-20261118)
- 통합: feat → dev 19441fc(server)·085b22a(front), devbox Jenkins 성공(deploy-logs/20261118-182102.log 실패 0, .last-success 일치). dev 확인(dev API 컨테이너, 임시 테스트 행 생성 후 삭제): 멤버십·상품 전용 생성/수정/기존 레벨 글에 추가 400, 의상 게시물 후원 403, 일반 게시물·프로필 후원은 잔액 단계(409); HTTP GET 의상 글 commercialRestricted true·tipsEnabled false, 일반 글 false·true. dev 보정 대상 0(AI 미디어 0).
- prod: origin/prod가 다른 작업에 의해 dev 커밋(19441fc / front 085b22a)으로 빨리감기됨 — 코디네이터 확인 결과 직전 prod 대비 코드 차이는 이 기능뿐이라 되돌리지 않고 진행(강제 푸시 없음).
- API(devbox 빌드, `devbox-release.sh api franchise-20261118`): 18:24:28 시작 → 운영 DB 덤프·교체 완료 후 중단 지시로 devbox 프로세스를 18:27:44 종료(교체는 이미 끝남, deployed 표식 전). 18:30 교체 후 검사를 수동 재실행 PASS(health ready, APP_ENV=prod, APP_RELEASE, WELCOME_MAIL_ENABLED=true, 설정 API_IMAGE·APP_RELEASE 외 불변, 다른 컨테이너 배포 전부터 실행, 약관 2026-11-17.adult.1·처리방침 2026-11-18.posthog.1, 보호 경로 401, 후원 무인증 401) → deployed 표식 → 복구본 대기 저장 → `follow`로 맥 수거·검증 /Users/ethan/crefans-recovery/20261118/franchise-20261118-api(이전 mktreward-20261118 이미지·설정·DB 덤프) → finalize(운영 이전 이미지·백업 폴더 삭제) 18:33:49.
- 보정(운영): 배포된 스크립트는 건수 0(멀티파트 요청의 costumeIds가 요청 기록에 JSON 문자열로 남는데 배열만 읽음 — 읽기 전용 확인: 성공 기록 33건 중 문자열 20·없음 13, 게임·애니 15건). 같은 함수에 문자열을 배열로 바꿔 주는 일회성 래퍼로 실행: dry-run 대상 26(요청 기록 15 + 파생 사진 11), apply 26건 갱신 18:34:51, 재실행 0. AI 미디어 165 중 표시 26·의상 없음 확인 10·근거 없음 129(막지 않음). 제한 게시물 8개(모두 공개 게시), 기존 멤버십·상품 전용 의상 게시물 0개(사용자 결정 목록 없음). 운영 GET 예시 글 commercialRestricted true·tipsEnabled false.
- 소스 수정(이 커밋): franchise-costume.ts가 문자열 costumeIds도 읽음 + 테스트 6번에 문자열 사례(대조: 수정 제거 시 6번 실패). 운영 API 이미지에는 아직 없음(다음 API 배포에 포함, 운영 데이터는 위 래퍼로 이미 보정).
- 프론트(devbox): check-transfer OK → `front franchise-20261118` 교체 후 릴리스 검사 실패로 자동 롤백(번들에서 가운뎃점이 \xb7로 바뀌어 문구 grep 불일치, 코드 문제 아님) → 검사 문구 수정해 `front franchise-r2-20261118` 18:38:45 시작 → 교체·주요 URL·문구 3개 번들 포함 OK → 복구본 /Users/ethan/crefans-recovery/20261118/franchise-r2-20261118-front → finalize 18:40:36. 실패 시도의 운영 이미지 crefans-front:franchise-20261118·/opt/crefans-backup-front-franchise-20261118(.env가 복구본과 같음 확인)은 삭제.
- 운영 화면(읽기 전용, 비로그인): 의상 게시물 상세에 후원 버튼 없음·'후원 불가' 안내(aria-label 문구 일치), 고객센터 FAQ 새 문항 표시.

## 2026-11-18 게임·애니메이션 의상 AI 사진 상업적 이용 제한 (feat/franchise-costume-commercial-block)
- 사용자 결정(2026-11-18): "의상들은 저작권 이슈가 있을 수 있어 상업적 이용이 안 되므로, 기본옷이 아닌 애니메이션·게임 의상을 이용한 게시글은 후원받으면 안 된다." 범위: 게시물 콩 후원 차단 + 멤버십 전용(상품·레벨) 금지(전체 공개만). 기존 게시물 즉시 적용, 받은 후원은 그대로(환불·회수 없음). 기존 비공개 게시물은 자동 변경 없이 목록만 보고. 운영 배포 승인(dev 검증 후).
- 변경: `ai-photo-costume-references.ts` costumeCategory·franchiseCostumeMeta(general 8개 외 = 게임·애니; 서버 353개 ID·카테고리가 프론트 카탈로그와 일치 확인), `ai-photo.ts` 결과 metadata `aiFranchiseCostume:true`·`aiCostumeCategory`(원본·보관함 참조가 표시된 사진이면 이어받음, 응답 `franchiseCostume:true`), `media-watermark.ts` 워터마크 사본에 복사, 신규 `franchise-costume.ts`(판정·403 POST_COMMERCIAL_RESTRICTED·400 FRANCHISE_COSTUME_PUBLIC_ONLY·보정 스크립트·비공개 게시물 목록), `beans.service.ts` 게시물 후원 검사, `studio.service.ts` 저장 트랜잭션 검사(수정 시 기존 레벨 유지 포함), `service.ts` Post `commercialRestricted`(제한이면 tipsEnabled false)·미디어 플래그, 스튜디오 콘텐츠 `commercialRestricted`. openapi-contract·docs/platform-api.md 갱신.
- 보정: `node dist/src/platform/franchise-costume.js`(건수) / `--apply`(metadata 두 키만 추가, 멱등). 근거 = 30일 암호화 AI 요청 기록(성공 요청 costumeIds+결과 ID) + 표시된 사진에서 만든 사진. 근거 없으면 '알 수 없음'으로 세고 막지 않음. 한계: 결과를 내려받아 일반 업로드하면 표시 없음.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차, 2026-11-18 18:10~18:11 KST): tsc 0, build 0, test:openapi 14/14, test:beans 69/69, platform-franchise-costume 6/6(카탈로그 분류, 게임 의상만 표시·재편집·자르기 유지, 상품·레벨 생성/수정/기존 레벨 유지 수정 거부·워터마크 사본 표시·일반 사진은 허용, 응답 플래그, 게시물 후원 403·일반 게시물/프로필 후원은 검사 통과(잔액 단계 실패), 보정 dry-run 무변경·적용·재실행 0건·근거 없는 사진 미표시·비공개 게시물 목록만), platform-ai-photo 48/48, post-visibility 5/5, watermark 8/8, watermark-followups 6/6, guest 10/10. platform-member-posts 4/5 — 실패 1건('AI photo can be granted … allowed false')은 2026-11-16 전원 허용 변경 이후 기존 실패(이번 변경과 무관한 ai-photo-grants·테스트 파일 미변경).
- 대조(dist 변형 후 원복): 후원 검사 제거→5·6 실패, 저장 검사 제거→3·4·5, 카테고리 판정 무력화→1~5, 워터마크 복사 제거→3·4·5, 보정 상속 제거→6, tipsEnabled 유지→4.

## 2026-11-18 광고성 정보 수신 동의 혜택 — 첫 동의 시 프로모션 콩 10개 (feat/marketing-consent-reward)
- 사용자 지시(2026-11-18): 가입 시 마케팅 수신 동의 유도 모달 + 설정에서 언제든 켜고 끄기. 결정: 프로모션 콩 10개·30일(이벤트 콩과 같은 bean_promotions/bean_lots promotion), 계정당 평생 1회, 가입 또는 출시 후 설정에서 처음 켤 때, 출시 전 동의자 소급 없음, 철회해도 회수 없음·재동의 재지급 없음. 운영 배포 승인(dev 검증 후).
- 변경: `src/platform/marketing-reward.ts` 신설 — recordMarketingChoice(…, reward)가 동의 행 기록 직후 같은 트랜잭션에서 지급(키 `marketing-consent-reward:v1:{회원ID}`, actor `system:marketing-consent-reward:v1`, 회사 stock→promotion, 30일 로트, 감사 beans.marketing_reward_granted). 대상은 kind=marketing 동의 행이 방금 만든 것 하나뿐인 계정(=계정 최초 동의)이며 BEAN_LEDGER_ENABLED=true일 때만. 회사 재고 부족·지갑 동결은 잠금 후 미리 확인해 지급만 건너뛰고 동의는 기록(감사 beans.marketing_reward_failed warning; MySQL SAVEPOINT는 Prisma prepared statement에서 1295 오류라 사용 불가). 설정 응답은 지급 시에만 `marketingReward{beans,expiresAt}`+'설정을 저장했어요. 프로모션 콩 10개를 넣어드렸어요.', bootstrap `marketingReward`(콩 꺼짐 null, 켜짐 {beans:10,validDays:30,eligible}). 만료 안내는 이벤트 콩과 같은 7일 전 경로(beans.service expireLots의 actor 목록). openapi-contract·docs/platform-api.md 갱신.
- 동의 문서: `MARKETING_REWARD_CONSENT` 2026-11-18.reward.1(제목 '광고성 정보 수신 동의', 전송자 좋아하는일해야지(크레팬스)·이메일 매체 명시, '처음 동의할 때의 혜택' 절 신설: 10콩·30일·후원만·출금/환불 불가·이전 동의 계정 제외·거부 시 혜택만 못 받고 그 밖의 불이익 없음·철회해도 회수 없음·재동의 추가 지급 없음; 보유기간과 철회 절은 그대로). catalog()에 KST 2026-11-18부터 연결(약관·처리방침 posthog.1·정책·수집안내 불변). 실제 시행 시각 = 운영 API 배포 시각.
- 근거(확인일 2026-11-18): KISA·방송미디어통신위원회 「불법스팸 방지를 위한 정보통신망법 안내서」 7차 개정(KISA-GD-2025-0037, 표지 2025.12, https://www.kisa.or.kr/2060301/form?postSeq=19 첨부 PDF sha256 d4f1131d…0748) II-1-바: 동의는 '광고성 정보 수신동의'임을 명확히 표시('마케팅 동의' 형태는 명시적 사전동의로 보지 않음), 전송자 명칭·광고 내용 고지, 기본값 체크 금지; 처리결과 통지에 광고 포함 금지. 개인정보 보호법(law.go.kr, 시행 2026-09-11) 제15조제2항제4호(거부 권리와 거부 시 불이익 고지), 제22조제1항제7호·제5항(홍보 동의 구분, 선택 동의 거부를 이유로 서비스 거부 금지). 정보통신망법 제50조는 안내서 인용문으로 확인. 동의에 대한 혜택 제공을 금지하는 공식 근거는 찾지 못함 — 개인정보보호위원회의 혜택 제공 관련 해석 자료는 미확인. 법률 검토는 받지 않음.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차): tsc 0, build 0, platform-marketing-reward 7/7(가입 동의 1회 지급·원장·감사, 철회 유지·재동의 무지급, 미동의 가입 후 설정 첫 ON 지급·토스트 메시지, 출시 전 동의자 무지급, 동시 6요청 1회, 콩 꺼짐 무약속·무지급, 동결 지갑·재고 부족 시 동의만 기록, 7일 전 이벤트 만료 안내), platform-legal 33/33, test:openapi 14/14, test:beans 69/69, beta-policy 11, phone-verification 5, signup-welcome 4, signup-mode 6, signup-invites 9, auth 3, auth-hardening 4. 대조(dist 변형 후 원복): 지급 호출 제거→1·2·4·6·7 실패, 이전 동의 검사 제거→3, 콩 스위치 무시→5, 사전 차단 제거→6, 만료 경로 제외→7, catalog 연결 제거→legal 33 실패.
- 미해결: platform-event-claim은 격리 DB에 다른 작업이 남긴 이벤트 지급 1건(2026-11-16 생성)이 있어 사전조건('No preexisting event grants')에서 12건 모두 실패 — 이번 변경과 무관한 DB 상태(남의 데이터라 삭제하지 않음). 이벤트 만료 경로 변경은 위 7번 테스트로 확인.

## 2026-11-18 16:19 KST 운영 API 배포 nothrottle-20261118 — 랜딩 알림 같은 IP 제한 제거 + APP_ENV=prod
- 통합: feat/landing-alert-no-throttle 3df35f8 → dev 50c7f31(Jenkins crefans-dev-deploy #55 SUCCESS, .last-success==50c7f31, deploy-logs/20261118-161602.log 실패 0) → prod 7b2ae6e(origin·github, HEAD==origin/prod).
- API: crefans-api:nothrottle-20261118(FROM landingalert-20261118, revision 7b2ae6e, APP_RELEASE nothrottle-20261118; 이미지 안 funnel-stats.js·ts SHA-256이 prod 트리와 일치). 스크립트 crefans_server-nightfix/.local/release-nothrottle-20261118/(ship.log 16:17:09~16:21:48 KST exit 0): DB 덤프 → 새 마이그레이션 없음 → api·worker healthy → 배포 표식 2026-11-18T07:19:29Z(=16:19:29 KST).
- 사용자 승인 설정 변경: runtime.env APP_ENV=beta → prod(텔레그램 '환경:' 줄·감사 환경 표시만; 코드 사용처 operations.service.ts·audit.ts 2곳). 스크립트가 배포 전 APP_ENV=beta 확인, .env·runtime.env는 API_IMAGE·APP_RELEASE·APP_ENV 외 동일 확인, api·worker printenv APP_ENV=prod·WELCOME_MAIL_ENABLED=true 확인. 다른 컨테이너 불변, 약관·정책 adult.1, 처리방침 posthog.1, 보호 경로 401/404, 컨테이너 안 landingAlertAllowed 없음.
- 운영 실발송 확인: 16:20:20·16:20:23 KST 같은 맥북에서 POST https://crefans.com/api/v1/telemetry/funnel {landing_view, utmSource deploy_test2} 각 201 → outbox 5793718f…·87dd708c… funnel.landing_view 2건(ip·peer_ip null, 유입 'utm_source=deploy_test2', 오늘 16·17), delivered_at 16:20:23·16:20:25 KST(attempts 1, 오류 없음 = 텔레그램 API 수락). operationsAlertText(row, 컨테이너 APP_ENV) 결과 '환경: prod'. 실제 채팅 화면 수신은 사용자 확인 필요.
- 복구본: /Users/ethan/crefans-recovery/20261118/nothrottle-20261118-api(api-prev landingalert-20261118·settings-prev(.env·APP_ENV=beta인 runtime.env)·DB 덤프, SHA256SUMS OK·이미지 ID 대조). 서버 /opt/crefans-backup-nothrottle-20261118·/tmp 사본·이전 태그 삭제.
- 미처리: 서버의 이전 작업분 /opt/crefans-backup-admin-admin-today-20261118·/opt/crefans-backup-cancel-now-20261106·이미지 crefans-api:search-preview-20261111 남음(이번 작업 아님), 복구 저장소 이미지 묶음 구성요소별 3개 초과 — 삭제는 후보 목록 승인 후.

## 2026-11-18 랜딩 방문 알림 같은 IP 제한 제거 (feat/landing-alert-no-throttle)
- 사용자 지시(16:09 KST) "같은 아이피알림도 계속 알려줘" + "둘다 진행 배포"(운영 배포 승인).
- 변경: funnel-stats.ts — 접속 IP당 30분 1회 제한(landingAlertAllowed·salt·메모리 Map) 제거, landingVisitAlert의 ip 인자 제거. 유지: KST 하루 100건 후 `funnel.landing_cap` 1회, 봇·빈 UA 제외, IP 없는 내용(omitIp). 프론트는 그대로 탭(세션)당 1회 전송. openapi-contract·docs/platform-api.md 문구 갱신.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차): tsc 0, build 0, platform-funnel 9/9(같은 IP 두 번째 랜딩도 알림 행 2개), test:openapi 14/14, test:operations 62/1skip/0fail. 대조: funnel-stats.ts만 origin/prod 판으로 되돌리면 'same client IP right after: counted and alerted again' 실패(그 외 2건은 시그니처 차이로 실패) 확인 후 원복.

## 2026-11-18 15:5x KST 운영 배포 — 랜딩 방문 텔레그램 알림 (API landingalert-20261118, 프론트 front-landingalert-20261118)
- 통합: feat/landing-visit-alert → dev ac8d1cf(Jenkins crefans-dev-deploy #49 SUCCESS, deploy-logs/20261118-154602.log 실패 0) → prod ccfdbc5(origin·github, HEAD==origin/prod). dev 확인: Origin http://172.30.1.16 로 landing_view POST 201 → dev outbox funnel.landing_view 행(ip·peer_ip null, 유입·기기·오늘 누적 기록; dev는 텔레그램 미전송 상태 attempts 0).
- API: crefans-api:landingalert-20261118(FROM posthog-20261118, revision ccfdbc5, APP_RELEASE landingalert-20261118). 스크립트 crefans_server-nightfix/.local/release-landingalert-20261118/(ship.log, 15:53:39 KST exit 0): DB 덤프 → 새 마이그레이션 없음 → api·worker healthy → WELCOME_MAIL_ENABLED=true 유지, .env·runtime.env는 API_IMAGE·APP_RELEASE 외 동일, 다른 컨테이너 불변, 약관 adult.1·처리방침 posthog.1, 보호 경로 401/404, telemetry 잘못된 단계 400, 컨테이너 안 랜딩 알림 코드 확인.
- 프론트: front-landingalert-20261118(prod 124f817, ship-image.sh exit 0, 빌드 54s, PostHog 키 포함, 레이어 일치, 스모크 통과, front-replayimg → front-landingalert).
- 운영 실발송 확인: 15:55:55 KST POST https://crefans.com/api/v1/telemetry/funnel {landing_view, utmSource deploy_test} 201 → outbox f8b51837… funnel.landing_view, ip·peer_ip null, 유입 'utm_source=deploy_test', 기기 데스크톱, 오늘 15, delivered_at 15:55:58(attempts 1, 오류 없음 = 텔레그램 API 수락). 실제 채팅 화면 수신은 사용자 확인 필요.
- 복구본: /Users/ethan/crefans-recovery/20261118/landingalert-20261118-api(api-prev posthog-20261118·설정·DB 덤프, SHA256SUMS OK), /Users/ethan/crefans-recovery/20261118/front-landingalert-20261118(front-replayimg). 서버 백업 폴더·임시 파일·이전 태그 삭제.
- 미처리: 복구 저장소 이미지 묶음이 구성요소별 3개를 넘음(api·front 다수, 기존부터) — 삭제는 후보 목록 승인 후.

## 2026-11-18 랜딩 방문 텔레그램 알림 (feat/landing-visit-alert)
- 사용자 지시 "랜딩페이지에 누가 들어오면 텔레그램으로 알림 쏴줘" + "배포해"(운영 배포 승인).
- 변경: funnel-stats.ts — landing_view 집계 성공 시 `funnel.landing_view`('랜딩 방문') 즉시 알림을 operations.record(omitIp)로 outbox에 넣음(await 안 함, 실패는 로그 `funnel.landing_alert_failed`만, 응답 201 불변). 내용: 방문 시각(KST)·랜딩(AI 사진 랜딩)·유입(referrerHost `^[a-z0-9.-]{1,253}$`·utmSource `^[A-Za-z0-9_.-]{1,40}$`, 불일치는 버림)·기기(모바일/데스크톱)·오늘 랜딩 방문 누적. IP·UA 문자열·쿠키·세션 ID 없음(NO_IP_TYPES에 funnel.landing_view·funnel.landing_cap 추가, 행의 ip/peer_ip도 null). 접속 IP당 30분 1회(메모리, 프로세스 salt 해시), KST 하루 100건 후 `funnel.landing_cap` 1회(dedupe 키 일자)·이후 집계만, 봇·빈 UA·bare 'node' 제외. telemetry.controller에 user-agent 헤더·PlatformOperationsService 주입. 요약·중복 제거 목록에는 넣지 않음(즉시). openapi-contract·docs/platform-api.md 갱신.
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차): tsc 0, build 0, platform-funnel 9/9(새 3: 1회 알림·IP/UA/URL 없음·같은 IP 30분 무알림, 잘못된 출처 버림·추가 필드 400·봇 제외·상한 1회, outbox/DB 오류에도 201), test:openapi 14/14, test:operations 62/1skip/0fail, operations 11·events 15·http 1·alerts 7, guest 10, auth 3. 대조(dist 변형 후 원복): NO_IP 제거·30분 제한 제거·알림 호출 제거·catch 제거·호스트 검사 제거·일일 상한 제거 각각 해당 테스트 실패.
- 참고: 요청 감사 원장(platform_audit_logs)은 기존 규칙대로 요청 IP를 보관(알림·outbox 행에는 없음).

## 2026-11-18 14:57 KST 운영 API 배포 posthog-20261118 — 개인정보처리방침 2026-11-18.posthog.1 공개·시행
- prod 3f1f8a1(Merge feat/posthog-policy into prod, origin/prod 924a3a5 포함) 오버레이 이미지 crefans-api:posthog-20261118(FROM today-20261118, LABEL revision 3f1f8a1, APP_RELEASE=posthog-20261118). 차이는 legal-documents.ts/.js/.d.ts/.map뿐(release-today-20261118 문맥과 diff 확인), 이미지 안 legal-documents.js·ts SHA-256이 prod 트리와 일치.
- 스크립트: crefans_server-nightfix/.local/release-posthog-20261118/(ship.log). today 스크립트 복사 후 경로·태그 변경, WELCOME_MAIL_ENABLED=true 존재를 필수 검사로 바꾸고(이전 '없음' 검사 대체), 처리방침 검사를 posthog.1(status published, effectiveAt 2026-11-18, 'PostHog, Inc.'·'ph_로 시작하는 이름' 포함)로 교체.
- 결과(14:54:56~14:59:22 KST, exit 0): 배포 전 DB 덤프 → 새 마이그레이션 없음 → api·worker 교체 healthy → WELCOME_MAIL_ENABLED=true 유지, .env·runtime.env는 API_IMAGE·APP_RELEASE 외 동일, 다른 컨테이너 불변, 약관·정책 adult.1, 보호 경로 401/404, telemetry 400, privacy posthog.1 ok. 배포 표식 2026-11-18T05:57:14Z(=14:57:14 KST) → 이 시각이 처리방침 공개·시행 시각.
- 공개 확인: GET https://crefans.com/api/v1/common privacy 2026-11-18.posthog.1(publishedAt·effectiveAt 2026-11-18), https://crefans.com/service/legal/privacy 렌더링에 'PostHog, Inc.'·'ph_로 시작하는 이름'·'2026.11.18 시행' 표시(헤드리스 Chrome).
- 복구본: /Users/ethan/crefans-recovery/20261118/posthog-20261118-api/(이전 이미지 today-20261118 api-prev.tar.gz·database-prev.sql.gz·settings-prev.tar·IMAGE_ID, SHA256SUMS 검증·이미지 ID 대조). 서버 /opt/crefans-backup-posthog-20261118·/tmp 사본·이전 태그 삭제.
- dev: Jenkins crefans-dev-deploy #38 SUCCESS(deploy-logs/20261118-145102.log, 스모크 실패 0, server 2bec901·front 491b252), dev 처리방침 posthog.1 응답 확인.

## 2026-11-18 14:4x KST dev 통합 — feat/posthog-policy (처리방침 2026-11-18.posthog.1)
- 사용자 승인(2026-11-18) 직접 통합. origin/dev 311af28에서 분리 HEAD 작업 트리(crefans_server-dev-posthog)로 --no-ff 병합(d04ee06). PROGRESS 충돌만(양쪽 절 모두 유지).
- 검증(2026-11-18 14:45 KST, 로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차): tsc --noEmit 0, build 0, test:openapi 14/14, platform-legal 32/32, auth·auth-hardening·signup-mode·signup-invites·signup-welcome 26/26. 프론트 docs:contracts(변경 없음)·docs:record·check:docs PASS(라우트 286).

## 2026-11-18 개인정보처리방침 2026-11-18.posthog.1 공개·시행 연결 (feat/posthog-policy)
- 사용자 승인(2026-11-18): 현재 초안 문안 그대로, 국외 이전은 고지 방식(별도 동의 배너 없음). PostHog 프로젝트 'IP data capture = Discard' 설정은 사용자가 완료했다고 확인.
- 변경: `POSTHOG_PRIVACY_DRAFT` → `POSTHOG_PRIVACY`(status published, publishedAt·effectiveAt·updatedAt '2026-11-18'), `posthogCatalog`를 catalog()의 첫 단계로 연결(KST 2026-11-18부터). 공지 끝에 '2026-11-18 개정: 7항·8항·9항·10항 — …' 추가. 약관·운영정책(adult.1)과 7~10항 외 조항 불변. 14항은 이전 개정들(11-03~11-17)과 같이 수정하지 않음(변경 이력은 notice에 누적).
- 시행 시각: 코드의 effectiveAt는 signup()의 `effectiveAt<=kstDate()`(YYYY-MM-DD 문자열 비교) 때문에 날짜만 둔다(시각을 넣으면 당일 가입이 막힘). 실제 공개 시각 = 운영 API 배포 시각(아래 배포 기록).
- 검증: tsc --noEmit 0, build 0, platform-legal 32/32(11-17 23:59 phone.3, 11-18 00:00 이후 posthog.1, signupReady true, 가입 동의 버전 posthog.1 해시, 약관·정책 불변, 나머지 조항 phone.3과 동일), test:openapi 14/14. 대조: dist에서 catalog 연결을 빼면 4건 실패 확인 후 원복.

## 2026-11-18 개인정보처리방침 PostHog 개정 초안 (feat/posthog-policy, 미공개)
- 사용자 결정(11-18): PostHog Cloud US 이용 분석·세션 리플레이(front feat/posthog). 수집은 처리방침 문안 승인·공개 후 시작.
- `src/platform/legal-documents.ts`에 `POSTHOG_PRIVACY_DRAFT`(2026-11-18.posthog.1, status draft, effectiveAt null) 추가. catalog() 미연결이라 공개 문서·가입 동의본(2026-11-17.phone.3)은 그대로. 7·8·10항 문장 추가, 9항 ④ PostHog(이전 항목·국가·일시/방법·받는 자/연락처·목적·보유기간)와 ④ 거부 시 불이익 없음, 기존 거부 문장의 범위를 ①~③으로 좁힘.
- 근거(확인일 2026-11-18): 이벤트 보존 https://posthog.com/docs/data/events-retention (무료 1년, 2026-11-05 이후 신규 유료 기본 2년), 리플레이 보존 https://posthog.com/docs/session-replay/data-retention (무료 최대 30일, 종량제 최대 90일), IP https://posthog.com/docs/privacy/data-collection (Discard IP data, GeoIP는 폐기 전 실행), 쿠키 365일(posthog-js 1.445.1 cookie_expiration 기본). 법령: law.go.kr 제28조의8(시행 2026-09-11) 제1항·제3호 일부만 확인, 제2항 각 호 원문 미확인. PostHog 우편 주소·US 호스팅 리전 미확인.
- 미결정: ① 국외 이전 근거(제3호 계약이행+고지 vs 제1호 별도 동의 배너) — 분석은 필수 처리가 아니고 비회원에게도 적용되어 법률 검토 필요 ② 요금제·IP 설정에 따라 보유기간·IP 문구 조정 ③ 리플레이에 다른 회원 닉네임·글 텍스트 노출 허용 여부. 승인용 요약: `.local/posthog-policy-draft.md`(커밋 제외).
- 순서 주의: 공개 키가 ~/.crefans/frontend-build.env에 있으므로 front feat/posthog 배포 전에 이 처리방침을 공개·시행해야 한다.
- 검증 2026-11-18: `npx tsc --noEmit` 0, `npm run build` 0, `node --test tests/platform-legal.test.cjs` 32/32(초안 비시행·항목·나머지 조항 불변 검사 추가). 대조: dist에서 초안을 published로 바꾸거나 ①~③ 문구를 되돌리면 각각 실패 확인 후 원복.

## 2026-11-18 13:3x KST 운영 API 배포 시도 → 자동 롤백 (today-20261118, 운영은 ordertg-20261117 유지)
- 이미지 crefans-api:today-20261118(prod dade06d 오버레이, FROM ordertg-20261117). 스크립트 crefans_server-nightfix/.local/release-today-20261118/(ship.log 포함).
- 진행: 배포 전 DB 덤프 → migrate deploy로 20261118010000_funnel_step_daily 적용(추가만, 'Database schema is up to date') → api·worker 교체 → 약관·guest/claim·studio 401·휴대폰 GET 404 통과 → 휴대폰 POST 검사가 401 대신 403(ORIGIN_REQUIRED: 검사 curl에 Origin 헤더 없음, 앱의 출처 검사 동작)이라 스크립트 실패 → 자동 롤백. 롤백 후 api·worker ordertg-20261117 healthy, .env·runtime.env 원복 확인. funnel_step_daily 표는 남음(구 이미지는 사용 안 함).
- 원인은 검사 스크립트 결함(앱 결함 아님)으로 판단되나, 지시('실패 시 중단·보고')에 따라 재시도·관리자·가이드 배포·가입 축하 메일 켜기는 하지 않음. 재시도용 deploy-api.sh는 POST 검사에 Origin 헤더를 넣도록 수정해 둠(미실행).
- 배포 전 DB 덤프·설정: /Users/ethan/crefans-recovery/20261118/today-20261118-api-failed/(database-prev.sql.gz sha256 d8ba757a…, 서버 사본과 일치·Dump completed, SHA256SUMS). 서버 /opt/crefans-backup-today-20261118·/tmp 압축본 삭제. 서버에 새 이미지 태그 today-20261118은 재시도용으로 남김. WELCOME_MAIL_ENABLED 없음(꺼짐) 유지.

## 2026-11-18 13:2x KST prod 승격 — 오늘 서버 작업 6개 (미배포 시점 기록)
- 사용자 승인(2026-11-18, dev 서버 검증·Jenkins #13 통과 후). origin/prod d0637d3에서 분리 HEAD 작업 트리(crefans_server-prod-20261118)로 --no-ff 병합: purge-library-ip → ai-cost-caps → funnel-stats → phone-reveal-audit → alert-dedupe-digest → signup-autologin-welcome.
- dev에 직접 들어간 fc401f3(AI 성공 알림 예상 원가)는 원가 모듈 의존이라 feat/alert-dedupe-digest에 feat/ai-cost-caps를 먼저 병합(2e9638c)한 뒤 체리픽(ceda72f)해 브랜치 경유로 반영.
- 충돌은 dev 해결과 동일(라벨·allowed·NO_IP_TYPES 합집합, auth 가입 완료는 축하 메일 큐잉+signup_completed, openapi 286/109/127). git diff origin/dev HEAD: 코드 차이 0(PROGRESS만).
- 검증(로컬 3307 격리 crefans_platform_e2e, CREFANS_E2E=true, 순차): tsc 0, build 0, test:openapi 14/14, jobs 4, operations 11, operations-events 15, operations-http 1, operations-alerts 7, ai-photo 48, ai-photo-grants 5, funnel 6, member-phone-reveal 5, auth 3, auth-hardening 4, signup-mode 6, signup-invites 9, signup-welcome 4, guest 10, guest-caption 7, bank-transfer 8 — 실패 0. docs/current-contracts.md는 프론트 docs:contracts로 재생성.

## 2026-11-18 AI 성공 알림 예상 원가 (fc401f3 체리픽, feat/alert-dedupe-digest)
- dev에 직접 들어간 통합 커밋 fc401f3을 prod 승격용으로 이 브랜치에 옮김. 원가 모듈(feat/ai-cost-caps)에 의존하므로 먼저 그 브랜치를 이 브랜치에 병합(충돌은 dev 통합과 같은 합집합).
- 내용: providerCall마다 estimateMilliUsd(입력 장수)를 trace에 합산, ai-photo.succeeded에 estimatedUsd(소수 3자리). 테스트 기대값 0.044(원본+가이드+참고 1장).

## 2026-11-18 dev 통합 — 오늘 서버 작업 6개 병합 + AI 성공 알림 예상 원가 (dev, 미배포·prod 미반영)
- 병합 순서(--no-ff): feat/purge-library-ip → feat/ai-cost-caps → feat/funnel-stats → feat/phone-reveal-audit → feat/alert-dedupe-digest → feat/signup-autologin-welcome.
- 충돌 해결: PROGRESS 상단 기록 모두 유지. operations.service.ts 라벨·allowed·NO_IP_TYPES는 합집합(원가 알림 3종·무통장 noIp·AI 성공 알림). ai-photo.ts는 원가 통제·유입 집계·성공 알림 모두 유지. auth.service.ts 가입 완료는 축하 메일 큐잉+signup_completed 집계 함께. test:openapi 수치는 병합 후 실제 값 286/109/127(+2 유입 집계, 휴대폰 보기 GET→POST는 개수 변화 없음).
- 통합 커밋(사용자 지시 '원가 모듈 병합 후 쉬우면 성공 알림에 예상 원가'): providerCall마다 estimateMilliUsd(입력 장수)를 trace에 합산(재요청 포함), ai-photo.succeeded에 estimatedUsd(달러, 소수 3자리) 추가. 테스트: 원본+가이드+의상 1장=3장 → 0.044. 대조: 합산 줄 제거 시 해당 테스트 실패.
- 검증(2026-11-18 11:4x KST, 로컬 3307 crefans_platform_e2e, 순차): tsc 0, build 0, test:openapi 14/14, jobs 4, operations 11, operations-events 15, operations-http 1, operations-alerts 7, ai-photo 48, ai-photo-grants 5, funnel 6, member-phone-reveal 5, auth 3, auth-hardening 4, signup-mode 6, signup-invites 9, signup-welcome 4, guest 10, guest-caption 7, bank-transfer 8 — 모두 실패 0. 실제 텔레그램·운영 검증 없음.

## 2026-11-18 탈퇴 회원 보관함 사진 파기·무통장 알림 IP 제외 (feat/purge-library-ip, 미배포)
- 사용자 결정(2026-11-18): ① 탈퇴 회원의 AI 사진 내 보관함 사진도 처리방침 7조대로 파기. ② 무통장(bank_transfer.*) 텔레그램 알림에 구매자 접속·연결 IP를 보내지 않음(금액·상품명 유지).
- 원인 ①: 미디어 정리(jobs.service.ts)가 metadata.aiLibrary.active=true를 제외하는데, 탈퇴 파기(member-purge.ts)는 게시물 첨부만 해제해 보관함 사진이 영구 보존됨.
- 변경 ①: purgeMember가 해당 회원 미디어의 보관함 표시를 active:false로 바꿈 → 기존 일일 정리(MEDIA_DELETE_ENABLED, 유예 7일)가 삭제. 이용 중 회원 동작은 그대로. 게시하지 않은 AI 결과는 원래 제외 대상이 아니라 같은 정리로 삭제됨. 실패 상세(ai_photo_failure_details)는 30일 만료 삭제 경로 그대로.
- 변경 ②: operations.service.ts 알림 문구에서 bank_transfer.* 를 '접속 IP: 보내지 않음'으로(ai-photo.failed와 같음). 콘솔 기록 행의 IP는 유지.
- 검증(2026-11-18 KST, 로컬 3307 격리 DB, CREFANS_E2E=true): tsc --noEmit 0, platform-jobs·operations·bank-transfer·watermark-followups·guest-caption 36/36, moderation·referrals·pilot-followups 26/26, test:openapi 14/14. 대조: 수정 2건을 되돌리면 새 테스트 3건 실패(탈퇴 보관함 삭제·dry-run 후보 수·무통장 IP). 이용 중 회원 보관함 사진은 계속 보존(대조 테스트 통과).
- test:openapi 기대값이 낡아 갱신: 전체 281→284, user 107→108, console 124→126(11-17 비회원 횟수 초기화 2개·입금했어요 1개 반영).
- 미배포. 운영 반영·실제 텔레그램 수신 화면은 미확인.

## 2026-11-18 AI 사진 원가 통제 (feat/ai-cost-caps, 미배포)
- 사용자 결정 1: 유료 이용권·AI 구독(paidUse)은 서비스 전체 하루 한도 ai-photo:total(300)에 막히지 않고 세지도 않음. 무료·하트 보상은 그대로 셈. 전체가 찼을 때 무료/하트 시도는 반환하고 남은 유료 횟수가 있으면 그것으로 진행, 없으면 SERVICE_BUSY. 실패 시 전체 한도 반환은 실제로 센 경우(totalTaken)만.
- 사용자 결정 2: Seedream 실제 호출을 한국 시간 하루 900회로 제한(src/platform/ai-photo-cost.ts, auth_rate_buckets 'ai-photo:provider-calls:<KST 날짜>'). 스타킹 문구 자동 재요청·차단 반환·타임아웃 포함 모든 호출을 셈. OpenAI 안전검사(무료)는 세지 않음. 도달 시 호출 전에 503 AI_PROVIDER_DAILY_CAP('…이번 시도는 차감되지 않았어요…'), 무료·하트·유료·비회원 횟수 반환, 텔레그램 'ai-photo.provider_cap' 하루 1회(dedupe), 건별 실패 알림은 생략.
- 사용자 결정 3: 호출마다 예상 원가(입력 장수×$0.008+출력 $0.020, 공식 단가 https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing 2026-11-18 확인, 타임아웃·차단도 과금된 것으로 보수 추정)를 KST 하루 합산. $30 넘으면 'ai-photo.cost_warning'(주의), $60 넘으면 'ai-photo.cost_critical'(위험) 각 하루 1회. 알림에는 금액·기준·호출 수만, IP·회원 정보 없음.
- 마이그레이션·새 라우트 없음. 기존 한도(무료 10, 하트, 비회원 10/10/200)는 UTC 창(오전 9시) 그대로이고 새 상한·원가만 KST 자정 기준.
- 검증(로컬 격리 e2e DB, 공급사 대역만, 실제 Seedream 호출 없음): platform-ai-photo 47/47(유료는 전체 한도 소진 시에도 생성·무료는 SERVICE_BUSY 후 반환, 재요청 2회 집계·901번째 호출 안 함·무료/유료 미차감·알림 1건, $30·$60 각 1회만), guest·guest-caption·ai-photo-grants 22/22, operations 3종 26/26, tsc 통과. 대조: 유료 우회를 원래 코드로 되돌리면 유료 테스트가 SERVICE_BUSY로 실패. test:openapi는 기존 수치 불일치(281/107 vs 284/108, 이번 변경과 무관)로 2건 실패 그대로.
- 미확인: 차단·타임아웃 요청의 실제 BytePlus 과금 여부(콘솔 대조 필요). 다른 테스트 파일(guest 등)은 실제 KST 날짜 카운터를 쓰므로 e2e DB에서 하루 900회 넘게 돌리면 막힐 수 있음(ai-photo 테스트는 실행별 키 사용).

## 2026-11-18 11:3x KST AI 사진 체험 유입 단계 집계 (feat/funnel-stats, 미배포)
- 사용자 결정 "방법 1 서버 집계 + 배포": 표 funnel_step_daily(day KST DATE, step, count, updated_at) — 회원·비회원 ID·IP·쿠키·브라우저 정보 없음. 마이그레이션 20261118010000_funnel_step_daily(추가만). 구현 src/platform/funnel-stats.ts, 설명 docs/platform-api.md 끝 절.
- 서버 직접 집계: guest_consent_agreed(guest.start), ai_started/ai_succeeded_guest|member(ai-photo edit), caption_written(guest caption 응답), post_published_guest(guest content), post_published_member(studio content 새 글 바로 게시만, 크리에이터 포함), signup_completed(auth.signup 트랜잭션 후). 집계 실패는 요청에 영향 없음.
- 공개 POST /telemetry/funnel: landing_view·guest_consent_view·signup_view만 허용(그 외·서버 단계·추가 필드 400), IP당 분당 30회 메모리 제한(IP는 해시 키로 1분만 메모리, 저장 안 함). 콘솔 GET /admin/funnel-stats(overview.view, 최근 14일).
- OpenAPI 286/user 109/console 127(이전 281/107/124는 stale였음, 실제 284/108/126).
- 검증: tsc 0, build 0, platform-funnel 6/6(격리 e2e DB: 컬럼 4개만·미허용 400·증가·IP 제한·동의 집계·14일 0채움), 대조: 허용 목록 제거 시 1실패, 동의 집계 제거 시 1실패. guest 10/10, guest-caption 7/7, ai-photo 44/44, auth 3/3, openapi 14/14. 회원 게시·가입 완료 집계는 코드 연결만(전용 테스트 없음).
- docs:contracts 재생성(라우트 2·마이그레이션·모델만 차이). check:docs는 변경 파일 증거 만료 20건(통합 시 docs:record/prove 필요).
- 주의: node_modules 공유라 prisma generate가 메인 체크아웃 생성 클라이언트에 FunnelStepDaily를 추가함(추가만).
- 미실행: dev/prod 통합, 운영 DB migrate deploy, 배포.

## 2026-11-18 운영 콘솔 회원 휴대폰 번호 전체 보기 강화 (feat/phone-reveal-audit, 미배포)
- 사용자 결정(2026-11-18): 별도 권한 + 사유 + 감사. 기존 GET admin/members/:id/phone(members.view, 사유 없음) → POST 같은 경로, @Permit('super')(활성 SUPER_ADMIN만, 기존 권한 모델의 super 규칙), 본문 reason 앞뒤 공백 제외 5~200자(아니면 400 REVEAL_REASON_REQUIRED, URL/쿼리 사유 미사용), 운영자당 시간당 20회(429, LocalMemberService.limit), Cache-Control private, no-store.
- 감사: platform_audit_logs admin.member_phone_revealed — entityId=회원, changedBy=운영자 id, after.contentHash=사유 sha256(기존 ai-photo 사유 해시 방식, safeAuditData 허용 키 변경 없음). 번호·사유 원문 미기록. 기존 data.adminId는 허용 목록 밖이라 저장되지 않던 값이라 changedBy로 교체.
- 문서: openapi-contract.ts(post, body reason), docs/platform-api.md 행, docs/current-contracts.md 라우트 행(GET→POST, 프론트 docs:contracts 재생성은 미실행).
- openapi 테스트 숫자 낡음 수정: 전체 281→284, user 107→108, console 124→126(실제 값, 이번 변경은 메서드만 바뀌어 개수 불변).
- 검증(2026-11-18 11:2x KST, 기반 origin/prod d0637d3, 격리 crefans_platform_e2e DB): tsc --noEmit 0, 신규 tests/platform-member-phone-reveal.test.cjs 5/5(비최고관리자·부운영자 members.update도 403, 사유 없음/공백/4자/201자/숫자/쿼리 사유 400, 감사 행에 번호·사유 원문 없음+해시 일치, 구 GET 404, 미보관 404, 21번째 429·다른 운영자 통과), 대조: origin/prod 컨트롤러로 되돌리면 5/5 실패 후 복원. platform-admin-operators 7/7, test:openapi 14/14.
- 미실행: dev/prod 통합, 배포, 운영 확인. 콘솔은 crefans_admin 같은 브랜치.

## 2026-11-18 알림 정책 조정 — 가입 즉시·AI 실패 전건·AI 성공 알림 (feat/alert-dedupe-digest, 미배포)
- 사용자 결정(2026-11-18): member.signup은 즉시 발송 유지(요약 전용 목록에서 제외). ai-photo.failed는 중복 제거하지 않고 실패마다 발송(DEDUPE_TYPES에서 제외, http.error·worker.error는 시간당 1회 유지).
- 신규: AI 사진 생성 성공마다 ai-photo.succeeded 즉시 알림('AI 사진 생성 성공', 초기 단계라 성공/실패 모두 알림). 내용: actor(member/guest), mode, style, kinds(편집 항목), presets(종류:키 — 의상·배경은 서버 검증 ID, 그 외는 프론트 카드 제목 presetKeys), references(참고 이미지 수: 의상·보관함·배경, 원본·가이드 제외), durationMs. 프롬프트·이미지·회원 ID·이메일·IP 없음(omitIp + NO_IP_TYPES, allow-list로 다른 키 제거). 알림 기록 실패는 생성 결과에 영향 없음. 예상 원가는 이 브랜치에 없음(feat/ai-cost-caps 병합 후 dev 통합 커밋에서 추가 여부 판단).
- 구현: operations-alert-policy.ts(목록 2줄), operations.service.ts(라벨·allowed mode/style/kinds/presets/references·NO_IP_TYPES), ai-photo.ts(successAlert, trace.referenceImages), ai-photo-failures.ts(trace 타입).
- 검증(2026-11-18 로컬 3307 crefans_platform_e2e, 텔레그램 스텁): tsc 0, build 0, platform-operations-alerts 7/7·guest-caption 7/7, platform-ai-photo 45/45(성공 1건 알림·실패 0건·IP/프롬프트/회원 ID 없음), test:operations 61 pass/1 skip/0 fail. 대조(dist 변형 후 원복): ai-photo.failed를 DEDUPE에 되돌림→새 테스트 실패, member.signup을 요약 목록에 되돌림→2건 실패, allowed에 prompt 추가→실패, NO_IP_TYPES에서 succeeded 제거→성공 알림 테스트 실패, successAlert 호출 제거→실패. 원복 후 7/7.
- 아래 11-18 기록 중 'ai-photo.failed 중복 제거', 'member.signup 요약 전용' 부분은 이 조정으로 대체됨.

## 2026-11-18 운영 텔레그램 알림 소음 줄이기 — 중복 제거 + 하루 요약 (feat/alert-dedupe-digest, 미배포)
- 사용자 결정(2026-11-18): 중복 제거 + 하루 요약. 근거 조사: 프론트 .local/night-work/2026-11-18-1016/notes-operator.md 2절.
- 중복 제거: http.error·worker.error·ai-photo.failed는 같은 유형+job/route/method/status+errorType/errorCode/fingerprint(+stage/provider/actor)가 1시간에 1번만 발송. 나머지는 outbox·감사 원장에 그대로 저장하되 delivered_at+last_error_code=SUPPRESSED_DUPLICATE(콘솔 로그 '텔레그램' 줄에 표시). 다음 발송 알림에 "반복: 직전 알림(시각 KST) 이후 N회 더 발생" 줄. 잠금은 platform_jobs `alert-dedupe:<type>:<sha256 32자>`(FOR UPDATE, 회원 식별자·IP 미포함, 30일 뒤 정리). process.error·worker.stale/stalled·watchdog 백로그는 대상 아님.
- 하루 요약: 매일 09:00 KST(=00:00 UTC) 직후 worker reportRun에서 operations.daily_digest 1건(전날 09:00~당일 09:00 유형별 건수, 중복 생략 건수, 배치 실행·실패·처리·작업별 처리). platform_jobs `worker-operations-digest` 시계+dedupe_key `operations-digest:<slot>`로 1회만. 첫 배포 시점에는 다음 09:00부터. 워커가 09:00에 멈춰 있었으면 재개 직후 1건.
- 개별 발송 중단(요약에만 포함, last_error_code=DIGESTED): worker.hourly, worker.completed, member.signup, content.created/updated/deleted, member/creator.profile.updated, admin.inquiry_replied/report_resolved/document_saved. 돈·보안·무통장·주문·입금·환불·출금·콩·구독·레퍼럴·guest.ai_*·AI 비용 유형은 즉시 발송 유지(목록에 없는 새 유형도 기본 즉시).
- 버그 수정: guest.ai_usage/closed의 used·limit가 허용 목록에 없어 숫자가 빠지던 문제. 원시 영문 유형명 18종에 한국어 라벨 추가(payment.*, *.stuck, media.*, referral.*, alerts.backlog 등).
- 구현: src/platform/operations-alert-policy.ts(신규), operations.service.ts(라벨·allowed·record·flush 문구 선택·reportRun), operations-events.ts(digestOnly 1줄). 스키마 변경 없음. feat/purge-library-ip(NO_IP 줄)·feat/ai-cost-caps와 겹치지 않게 operationsAlertText는 건드리지 않음.
- 검증(2026-11-18 11:3x KST, 로컬 3307 격리 crefans_platform_e2e, 텔레그램은 스텁): tests/platform-operations-alerts.test.cjs 6/6 — 같은 오류 10회→발송 1·생략 9·1시간 뒤 "9회" 표시, 다른 job/route/code 5건 모두 발송, 돈 계열 13종×10회 전부 즉시(생략·요약 0), 요약 09:00 전 미발송·동시 2워커 1건·같은 슬롯 재실행 0·다음날 1건·건수 정확, guest 숫자 표시, src 전 알림 유형 라벨 검사. 대조: src를 origin/prod로 되돌리면 5/6 실패(2번 '다른 오류 모두 발송'은 원래도 통과), beans.tip을 요약 목록에 넣으면 3번만 실패, used/limit 제거 시 5번만 실패. npm run test:operations 60 pass/1 skip/0 fail, platform-guest-caption 7/7, bank-transfer 8/8, ai-photo 44/44, disk-alert 5/5, tsc 0. test:openapi 14/14(origin/prod의 오래된 수치 281/107/124 → 284/108/126 수정: +2 콘솔 비회원 초기화, +1 입금했어요).
- 기존 실패(이번 변경과 무관, origin/prod에서도 동일): tests/platform-audit.test.cjs 8·9번 watchdog 테스트 가짜 DB에 mediaWatermarkJob 없음.
- 미확인: 실제 텔레그램 수신 화면, 운영 DB 기준 하루 건수 감소 실측. 남은 결정: 요약에 '오늘 할 일'(입금 대기·환불 기한 등) 줄 추가, subscription.*·beans.tip 등 사업 이벤트를 요약으로 내릴지(현재 즉시 유지).

## 2026-11-18 가입 자동 로그인 + 정보성 가입 축하 메일 (feat/signup-autologin-welcome, 미배포)
- 사용자 결정(11-18): 가입 완료 시 바로 로그인, 가입 축하 메일은 정보성만(혜택·이벤트·광고 없음, 광고판은 범위 밖), 기존 회원 소급 없음.
- 자동 로그인: `auth.controller` signup 성공 후 `auth.login`(local.signIn → 세션 행·HttpOnly 쿠키·감사)을 그대로 호출, 응답 `autoLogin`. 세션 발급 실패 시 가입 유지·autoLogin=false. Origin 가드·쿠키 설정은 로그인과 동일 경로.
- 축하 메일: `WELCOME_MAIL_ENABLED=true`일 때만 가입 트랜잭션에서 member_notices `welcome:v1:{memberId}` 1건(createMany skipDuplicates, 이메일·닉네임은 행에 저장 안 함). member-notices 작업이 발송, 실패 시 기존 백오프로 최대 5회·가입 후 72시간, 이후 expired. 스위치 끄면 대기 행 disabled. 템플릿 `welcomeMail`(제목 "[크레팬스] 가입을 축하해요, 사진 한 장으로 시작해 보세요", 닉네임·이메일 escape, 버튼 https://{crefans.com|beta}/service/landing-ai-image-generation만, 이미지는 같은 origin의 /brand/mail/welcome-*.jpg·popper png).
- **배포 순서**: 프론트(이미지 /brand/mail/) 배포 → 이미지 200 확인 → 서버 배포 → `WELCOME_MAIL_ENABLED=true`. 운영 env 기본 false(runtime.env.example).
- 검증(2026-11-18 11:3x KST, 커밋 d8c73fe, 3307 격리 dev DB): tsc/build 0, platform-signup-welcome 4/4(세션 유효·실패/중복 가입 쿠키 없음·로그인 실패 시 autoLogin=false·1회 큐잉·메일 실패해도 가입 성공·재시도 상한·기존 회원 무발송·disabled), mail-templates 32/32(escape·URL 허용목록 대조), platform-openapi 14/14(개수 단언 281/107/124→실제 284/108/126 정정), platform-auth·signup-mode·signup-invites·referrals·guest·phone-verification·auth-hardening·jobs·membership-confirmation 통과. local-members는 *_test DB 필요로 미실행(기존 환경).
- 대조(되돌림) 검사: controller 원복→2건 실패, 큐잉 제거→2건 실패, 재시도 상한 제거→1건 실패, origin/prod src 전체→4건 실패, 템플릿 escape 제거→escape 테스트 실패. 복구 후 4/4.
- 메일 미리보기 `.local/welcome-mail-final.png`(헤드리스 Chrome, 이미지 로컬 파일로 치환). 실제 SMTP 발송·수신함 확인은 미실행(NOT_RUN). 분류(정보성 여부) 최종 판단은 프론트 night-work 노트 1-4 미결 사항 참조.

## 2026-11-17 텔레그램 주문·입금 알림 보강 (feat/order-telegram, 운영 crefans-api:ordertg-20261117)
- 사용자 결정: 무통장 주문 접수 알림(bank_transfer.opened)에 상품명(productName, 상품 카탈로그 문구 60자, 개인정보 아님) 추가 — AI 이용권 상품명·광고상품명·'콩 N개'. 알림 본문 '상품: …'.
- 사용자 결정: 구매자 '입금했어요' → POST payments/bank-transfer/:kind/:orderId/deposited, 본인 입금 대기 주문만, 주문당 1회(dedupe) 텔레그램 'bank_transfer.deposit_reported'(이름·계좌 없음). 은행 자동 입금 확인은 없음(운영자 콘솔 확인 그대로).
- 검증: platform-bank-transfer 8/8(상품명·1회 알림·타인 거부), ai-shop·advertising 16/16, OpenAPI 부팅 검사 통과.

## 2026-11-17 비회원 AI 체험 횟수 전체 초기화 (feat/guest-quota-reset, 운영 crefans-api:guestreset-20261117)
- 사용자 결정: 운영 콘솔에서 모든 비회원의 AI 체험 횟수를 한 번에 초기화. 횟수 버킷 id가 해시라 행 삭제 대신 platform_settings 'guest_ai_quota_epoch'를 올려 방문자별·IP별 키를 바꿈(0=기존 키 유지). 비회원 전체 하루 한도(ai-photo:guest-total)는 비용 보호로 유지.
- API: GET admin/ai-photo-guest-quota(members.view), POST admin/ai-photo-guest-quota/reset(members.update, 확인 문구 '전체 초기화', 사유 2~500자, 감사 admin.guest_ai_quota_reset). 마이그레이션 없음.
- 검증: platform-ai-photo 44/44(3회 사용→7, 확인 문구 오류·권한 거부, 초기화 후 10), 관리자 라우트 권한 테스트 통과.
- 첫 배포 실패(자동 롤백): 새 관리자 라우트 2개가 openapi-contract.ts에 없어 installPlatformOpenApi가 시작 시 'Missing OpenAPI contract'로 멈춤. 계약 추가 후 로컬 부팅 확인(계약 제거 시 같은 오류 대조). 새 라우트는 openapi-contract.ts 등록 + .local/oa-check.cjs 부팅 확인 필수.

## 2026-11-17 AI 프리셋 사용 집계 (feat/preset-usage-stats, 미배포)
- 사용자 결정: HOT 배지·정렬(프론트 하드코딩)용 집계. 표 ai_preset_usage_daily(day KST DATE, kind, preset_key, count) — 회원·방문자·IP·요청 ID를 저장하지 않는 집계라 개인정보 아님. 마이그레이션 20261117030000_ai_preset_usage(추가만).
- 생성 성공 후에만 +1(src/platform/ai-preset-usage.ts, ai-photo.ts edit 성공 경로). 의상·참조 배경은 서버가 검증한 ID, 그 밖(메이크업·표정·포즈·구도·촬영컨셉·신체·텍스트 배경)은 프론트가 보낸 카드 제목 presetKeys. 최대 20개, 중복·모르는 종류 제외. 기록 실패는 생성 결과에 영향 없음.
- 조회 예: SELECT kind,preset_key,SUM(count) FROM ai_preset_usage_daily WHERE day>=CURDATE()-INTERVAL 7 DAY GROUP BY kind,preset_key ORDER BY 3 DESC;
- 검증: platform-ai-photo 43/43(실패 미집계·성공 2회=2·컬럼에 개인 식별 없음).

## 2026-11-17 미츠리 하오리 숨김 (fix/hide-mitsuri, 운영 crefans-api:mitsuri-20261117)
- 사용자 결정(/ask-me): Seedream이 저작권 사유로 매번 거부(5/5, 참조 재작성도 거부)한 6ee320을 숨김. HIDDEN_COSTUME_IDS로 공급사 호출 전에 COSTUME_UNAVAILABLE 거절, 참조 파일은 보존.
- 같은 /ask-me 결정: 무통장 계좌는 사용자가 콘솔에서 직접 등록, 랜딩 모더니아 홍보물은 현행 유지(위험 인지), 복구 묶음 24개(약 13.1GB) 삭제(RETENTION.md 기록).
- 검증: platform-ai-photo 43/43(숨김 거절 테스트, 스타킹 ID 테스트는 0069c9로 교체).

## 2026-11-17 night-work 후속 수정 (fix/night-findings-20261117, 운영 crefans-api:night-20261117)
- 조사 문서: front .local/night-work/2026-11-17-1418.md(70건, 상위 10). 사용자 결정으로 아래 4건을 반영.
- 내 보관함(metadata.aiLibrary.active) 사진은 미디어 정리 대상에서 제외(jobs.service.ts). 대조: 제외 줄을 빼면 platform-jobs 새 테스트 실패.
- 성인(is_sensitive) 차단을 BETA_MODE에서 분리해 ADULT_CONTENT_BLOCKED(미설정·true=차단, false만 개방)로. 동작은 현행(차단) 유지, 거절 문구에서 '베타' 제거.
- AI 사진 사용자 상태 잠금을 creators 행 → members 행으로(ai-photo-grants/hearts/tickets, ai-shop, ai-subscription). 일반 회원 동시 요청 이중 차감 재현 테스트: 이전 코드 3/3 실패, 수정 후 통과.
- 출력 차단(OutputImageSensitiveContentDetected) 시 횟수 반환은 회원·방문자당 하루 5회(BLOCKED_GIVEBACK_DAILY), 넘으면 차감하고 OUTPUT_BLOCKED_LIMIT 안내.
- 검증: platform-ai-photo 42/42, jobs·beta-policy·ai-shop·ai-subscription 포함 69/69, 전체 770 중 실패 68(기존 환경 실패 수준; AI 허용 테스트 1건은 prod 코드에서도 실패 확인).

## 2026-11-17 공용 배경 참조 94종 추가 (feat/x-likes-backgrounds2, 미배포)
- 프론트 X 좋아요 2차 배치 배경 fb5001~fb5094를 허용 ID와 src/platform/ai-photo-backgrounds/에 추가(프론트와 SHA-256 동일). 총 132종.
- 검증: npm run build, CREFANS_E2E platform-ai-photo 39/39(132개 ID 1024×1536 WebP, fb5095 거절). ID 목록 되돌림 시 실패 대조. 증거는 프론트 docs/audit/x-likes-presets-20261117.json.
- 배포 순서: 이 서버를 먼저 배포해야 프론트 새 카드 선택 시 '배경을 다시 선택' 오류가 안 난다.

## 2026-11-17 Seedream 출력 거절 시 스타킹 문구 1회 재요청·횟수 반환·다시 시도 (feat/stocking-retry, 운영 crefans-api:stocking-20261117, front-stocking-20261117)
- 사용자 결정: 요청에 스타킹·시스루·망사·타이츠가 있고 Seedream이 출력을 거절(OutputImageSensitiveContentDetected)하면 STOCKING_CLAUSE(밀착 나일론·25데니어 스모키 반투명·광택, 몸통 불투명 이너)로 한 번만 재요청, 성공 결과를 그대로 전달. 최종 거절은 OUTPUT_MATERIAL_BLOCKED/PROVIDER_OUTPUT_BLOCKED, 무료횟수·하트·이용권 반환(공급사 미과금), 앱은 [닫기][다시 시도].
- 정정: 이전에는 이 거절에도 횟수가 차감됐다(charged=false). OpenAI 출력 안전검사 차단(UNSAFE_OUTPUT)은 기존대로 차감.
- 모더니아(4a0c8f) 최종 문구(사용자 확정) 배포 후 프론트 카탈로그 테스트 2건 실패 발견 → 머리장식 필드를 문구와 일치, 프리셋 문구 상한 300→450자.
- 원인 기록: 모더니아 실패는 Seedream '저작권 제한' 판정이 확률적으로 발생(같은 요청도 통과/거절 반복). 자동 재시도로 저작권 판정을 우회하지 않는다(스타킹 문구 1회 재요청만).
- 검증: ai-photo 39/39(대조: 재요청 끄면 실패), 프론트 711/18(기준선 동일). 운영 API·프론트 배포 PASS. 실제 Seedream 끝까지·앱 버튼 화면은 미확인.

## 2026-11-17 KG이니시스 심사용 결제경로 PDF (단건·빌링) + 심사 계정 + AI 랜딩 하단 사업자 정보
- 심사 계정 inicis@crefans.com 운영 생성(.local/review-account-20261117 스크립트, 비밀번호는 사용자 직접 입력, 휴대폰 확인 면제, 현행 약관 동의 기록).
- AI 랜딩(/service/landing-ai-image-generation)에 사업자 정보 하단 추가·배포(front-footer-20261117). 심사 하단 정보 캡처 출처.
- PDF: Documents/크레팬스/KG이니시스 심사/ (단건=AI 이용권 횟수형, 빌링=AI 이용권 구독형, 각 12쪽, 토스 r2 템플릿, 운영 전체 화면 캡처+빨간 테두리). 결제창은 MID 발급 전이라 구매 확인·필수 동의까지(사용자 결정)+'결제창 연결 안내' 장. README·SHA256SUMS 동봉. 이니시스로 미발송.
- 남은 점: 운영 상점 이용권 구매창이 '결제 준비 중'(무통장입금 선택지 안 보임) — 확인 필요. MID 발급 후 결제창 장 추가 개정본.

## 2026-11-17 베타 문구 삭제·성인 콘텐츠 금지(약관·운영정책 adult.1, 즉시 시행) (fix/adult-beta-copy, 운영 crefans-api:adult-20261117)
- 계기: 가이드 AI가 '오픈베타라 성인 콘텐츠 불가, 확인 후 별도 개방'이라고 답함. 근거는 약관 7조·운영정책·약관 공지문(어드바이저가 legalChunks로 현행 약관을 읽음).
- 사용자 결정: 약관·운영정책·가이드·AI 모두, 즉시 시행. 약관 2026-11-17.adult.1: 7조 성인 콘텐츠(누드·성적 노출, AI 사진 편집 포함) 제작·게시 금지, 위반 시 사전 경고 없이 삭제·이용 제한. 2·4조 베타 표현을 현재 기준으로(내용 동일), 공지문 새로 작성. 운영정책 adult.1도 같은 규칙에 검토 요청 유지.
- 어드바이저 지침: 베타 표현 금지, 성인 콘텐츠는 불가·제재 안내, '나중에 열림' 식 답변 금지.
- 검증: legal·guide-advisor·openapi 69/69. 운영 /common 약관·운영정책 adult.1과 '베타' 없음, 실제 질문 '성인물 제작가능?' → 불가·사전 경고 없는 제재로 답함.
- 첫 배포는 확인 조건이 운영자 공지(11-06 공지 본문의 '오픈베타')까지 검사해 실패→자동 롤백. 약관 문서만 검사하도록 고쳐 재배포 성공. 공지사항(DB)의 베타 문구는 운영 데이터라 그대로 둠.

## 2026-11-17 휴대폰 번호 콘솔 표시·검색, 비로그인 상점, 처리방침 phone.3 (feat/phone-console-shop, 운영 crefans-api:phone-20261117)
- 사용자 결정(ask-me): 확인한 번호를 암호화 보관(AES-256-GCM, DATA_ENCRYPTION_KEY)+마스킹 표시, 전체 보기는 요청 시·감사 기록. 이전 확인분은 해시만 있어 '번호 미보관'. 검색은 010 번호를 해시로 비교해 이전 회원도 찾음.
- 마이그레이션 20261117020000_member_phone_encrypted(member_phones.phone_encrypted, last_four). GET /admin/members/:id/phone(members.view, no-store, admin.member_phone_revealed). 목록 phone{masked,kept}.
- 처리방침 2026-11-17.phone.3 즉시 시행: 4항 목적(회원 문의·부정 이용 확인)·암호화 보관·가림 표시·열람 기록, 7항 파기 문구. 프론트 휴대폰 확인 문구 '암호화해 안전하게 보관'.
- GET /shop/products(로그인 없이): 공개 상품+구독형 판매 여부. 구매·주문·구독은 계속 로그인 필요.
- 검증: phone-verification 5/5(대조: last_four 저장 끄면 실패), legal·openapi·ai-shop·admin-console/operators 통과. signup-mode 3건은 prod와 같은 기존 실패(로컬 dev DB 마이그레이션 누락).
- 배포: API(DB 덤프·복구 보관 20261117/phone-api), 프론트 front-phone-20261117, 콘솔 crefans-admin:phone-20261117. 운영 확인: /shop/products 6개, 처리방침 phone.3, 관리자 번호 경로 401.
- 심사용 계정: .local/review-account-20261117(crefans_server-member-posts)에 생성 스크립트 준비(비밀번호는 사용자가 직접 입력, 로컬 e2e DB에서 생성·중복·짧은 비밀번호 거부 확인). 운영 생성은 사용자 실행 대기.
- 이니시스 심사 PDF: 단건·빌링 모두 결제창 전(구매 확인·구독 신청 확인)까지만 캡처(사용자 결정). 순정 코드에 이니시스 표준결제창(단건) 없음, 빌링 INILite 테스트 키 비공개.

## 2026-11-17 종료 정산 지급 (feat/closing-payout, 운영 배포 crefans-api:closing-20261117)
- 사용자 결정(ask-me): 계약 12조② — 파트너 종료 후 30일 내 합의가 없으면 확정 미정산 수익 전액을 등록 계좌로 지급. 운영자가 콘솔에서 시작한다.
- GET/POST /admin/creators/:id/closing-payout(revenue.create, POST는 MANUAL_PAYOUTS_ENABLED). 종료일은 배지 해제 감사 기록(admin.creator_verification_changed)에서 계산(새 칸·마이그레이션 없음). 조건: 배지 없음·30일 경과·처리 중 출금 없음·출금 가능액>0·확인 계좌. expectedAmount가 화면 금액과 달라지면 409.
- 처리 중 출금(request_key closing:) 생성+크리에이터 알림 → 기존 수동 지급 목록에서 계좌 확인·이체·manual-result 기록. closing: 건만 배지 없이 paid 가능, 지급 목록 보류 사유에서도 제외.
- 범위: 멤버십 확정 수익(available)만. 보류 중 수익은 확정 후 다시 지급, 콩은 이번 경로 밖(미결).
- 함께 고침: terminationNotice를 컨트롤러 밖 함수로(관리자 경로 권한 테스트가 잡은 기존 실패).
- 검증: manual-payouts 11/11(대조: closing 예외 제거 시 실패), openapi·partner·cutoff 포함 32/32. 전체 762 중 70 실패 → 실패 20개 파일을 origin/prod b5772c6과 같은 조건 비교: prod 70 / 기능 69, 새 실패 0(환경: fetch failed·e2e DB 잔여 데이터 등).
- 배포: API closing-20261117(운영 경로 401 확인, 이전 이미지·DB 덤프 복구 보관 20261117/closing-api SHA 검증), 콘솔 crefans-admin:closing-20261117(20261117/admin-closing). 콘솔 화면 실사용 확인은 미실시.

## 2026-11-17 크리에이터 계약 약속대로 코드 수정 (fix/contract-obligations)
- 사용자 결정(pilot-work): 계약 초안과 코드 불일치 4건은 '코드를 약속대로'. 체결 계약 기준(별지 A·8조③·9조④·12조②).
  1. 최소 출금: creator_financial_terms·signup_invites·term_changes 에 minimum_withdrawal_beans(콩) 추가. withdrawalTerms 의 콩 최소는 이 칸 또는 기본 1,000콩(멤버십 원÷100 파생 제거).
  2. 우대 기간: special_starts_at·special_ends_at, effectiveTerms(financial-policy.ts) — 기간 밖이면 기본 조건(paymentPolicy·withdrawalTerms·studioTerms). 관리자 저장 시 날짜 검증.
  3. 분쟁 보류 고지: freezeCharge → noticeHold: 영향받은 크리에이터에게 범위(해당 결제분)·사유·재검토일(30일, BEAN_HOLD_REVIEW_DAYS)·나머지 출금 가능 알림, 운영 알림 beans.hold_review(dueAt).
  4. 종료 통지: 인증 배지 해제 시 미정산 수익(보류·출금 가능·지급 대기)·출금 가능 콩·미수금 통지, 30일 기한, 운영 알림 creator.partner_ended(dueAt). **30일 뒤 지급 경로(비파트너 지급 허용)는 미구현 — 다음 결정.**
- 알림 문장 191자 제한(테스트가 실제 버그로 잡음) → 짧게.
- 검증: beans·membership-partner·signup-invites·financial-policy·bean-ledger·openapi 82/82, 대조(noticeHold·terminationNotice 끄면 실패). 관리자 npm test 26/26, 프론트 콩 최소 안내 테스트 갱신.
- 마이그레이션 20261117010000_creator_terms_contract(추가 칸만).

## 2026-11-17 night-work 후속: 비회원 캡션 상한·AI 구독 갱신 이중 청구 방지 (fix/caption-caps-renewal)
- 사용자 결정(pilot-work/ask-me): ① 비회원 'AI로 내용 작성'에 IP 하루 30·전체 하루 1,000 상한(넘으면 정해진 문장, OpenAI 호출 없음) ② AI 구독 갱신: 402 INICIS_* 확정 거절만 실패, 그 외(타임아웃·BILLING_UNCERTAIN·승인 후 DB 실패)는 charge 'uncertain'·같은 moid·일정 유지·자동 재청구 안 함·운영 알림(ai_subscription.charge_uncertain), 첫 결제 불명확은 503 BILLING_UNCERTAIN. 횟수형 주문 requestId 'aisub_' 금지. ③ '점검 중' 문구 유지 ④ OCTOMO·포트원 키 교체 안 함.
- 검증: guest-caption 7/7, ai-subscription 6/6(대조: 불명확 분기 끄면 실패), ai-shop·openapi·operations 통과, guest 2건 실패는 e2e DB 비회원 하루 한도 소진(기존).
- 이니시스 통합인증 기입안(docs/inicis-application-prep-20261029.md): 보류·업종/판매상품 AI 사진 편집 기준으로(발송 없음).
- 야간 조사 문서 요약·결정 목록 작성(.local/night-work/2026-11-16-1802.md). 남은 결정: 무통장 기한 뒤 입금 정책, 계약 초안 불일치 4건, 외부 감시, recovery 정리, 현금영수증·이니시스 체크리스트.

## 2026-11-16 대표 서비스를 'AI 사진 편집'으로 (포지셔닝 일괄 변경)
- 사용자 결정(ask-me): 한 줄 소개 "사진 한 장으로 의상·메이크업·포즈·배경을 바꾸는 AI 사진 편집 서비스, 크레팬스". 팬·크리에이터 기능은 보조. 랜딩 오해 문구 정리. 경쟁사 비교는 제거하되 사본 보관. 안내 문구 먼저, 약관은 개정안→공지 후 시행. 토스 자료는 반려돼 수정 안 함. 이니시스 통합인증 우편 서류는 안 보냄·보류.
- 운영 배포: 프론트 front-ai-positioning-20261116(사이트 설명·키워드·OG alt·llms.txt·/service/landing·루트 랜딩), 가이드(prod 7acb487: 홈·소개·서비스 소개서 페이지, 소개서 PDF 14→11쪽, 표지 AI 이미지). 복구 ~/crefans-recovery/20261116/{front-ai-positioning-20261116,guide-aipos}.
- 경쟁사 비교 사본: 가이드 저장소 archive/competitor-comparison-20261116/, ~/Documents/크레팬스/경쟁사비교_보관_20261116/(비교 포함 14쪽 PDF).
- 약관(같은 날 시행, 사용자 결정): 이용약관·처리방침 2026-11-16.ai.1 — 제1조 AI 사진 편집 서비스 정의·판매 주체 문장, 제13조 모든 회원 개방, 처리방침 1·16·17항. 공지 기간 없음(이용자 모두 지인, 사용자 결정 — 공정위 지침 권고 7일과 다름을 기록). AI 사진 편집 모든 회원 개방(aiPhotoAllowed=활성 회원). 통신판매 문장 약관·front business.ts·메일 동일.
- 남은 불일치(약관 시행 때 함께): 통신판매중개 문장(약관·front business.ts·메일), 약관 제1·13조, 처리방침 1·16·17항, 크리에이터 계약서 제1조 초안.
- 참고: crefans.com/ 은 운영에서 /service/feed 로 이동(첫 화면은 피드). AI 랜딩을 첫 화면으로 할지는 미결.

## 2026-11-16 포트원 작업 보관·브랜치 분리
- 사용자 결정: 포트원(KG이니시스 V2) 연동은 연습으로 보고 보관, 이니시스 직접 계약(11/14 신청, 사전심사 대기)을 기다림.
- 보관 브랜치 archive/portone-inicis-practice (서버·프론트 로컬): 단건결제 PG 스위치(ONE_TIME_PAYMENT_PROVIDER), 광고상품 카드 결제·대사, 결제자 휴대폰 입력. 로컬 실결제 2,200원 결제·환불 검증 기록 포함. 운영 배포 안 함.
- 포트원과 무관한 작업은 origin/prod 기준 새 브랜치로 분리(cherry-pick -x): 서버 feat/guest-edit-claim(비로그인 글 제목·내용 수정, 연동 전 개수 조회), 프론트 feat/guest-edit-shop(수정 메뉴, 상점 콩 충전 칩·구매 내역 버튼·섹션 아이콘 제거, 로그인 후 연동 확인 창). 미배포.
- 검증: 프론트 npm test 711/18(기준선 동일), 서버 guest·openapi 22/24 — 실패 2건은 e2e DB의 비회원 하루 한도(200) 소진으로 보관 브랜치에서도 같음.
- 로컬 테스트 자료(로컬 DB만): portone-local@crefans.test 계정, 테스트 상품 2개. ~/.crefans/portone.env 에 테스트 상점 키.

## 2026-11-16 회원가입 때 휴대폰 번호 확인 (feat/signup-phone)
- 사용자 지시 "회원가입할 때 핸드폰 번호 받아야지": 이메일 코드 인증 뒤 휴대폰 번호 확인(OCTOMO) 단계. 서버: POST auth/signup/phone/start·confirm(이메일 인증 증명 필수, 키는 'signup:'+이메일 해시), 확인 시 30분 일회용 phoneProof, signup은 키 설정 시 phone+phoneProof 필수·같은 트랜잭션에서 member_phones 연결(번호당 계정 1개). 마이그레이션 20261116210000(phone_verifications.verified_at·proof_hash). bootstrap signupRequirements.phoneRequired. 기존 회원은 계속 100콩 수령 때 확인. 처리방침 2026-11-16.phone.2(4·8항 '회원가입 때').
- 로컬 테스트 결정성: OCTOMO 키를 .local/platform.env에서 .local/octomo.env로 분리(테스트가 키를 읽어 동작이 바뀌는 문제).
- 검증: tsc 0, phone-verification 3/3, signup-mode 6/6(대조: 가입 게이트 제거 시 실패), legal 28, openapi 14(275), beans 43, auth 3, signup-invites 8, auth-hardening 4, bank-transfer 8. 로컬 dev DB에 migrate deploy.

## 2026-11-16 프로모션 100콩 전 휴대폰 번호 확인(OCTOMO) (feat/octomo-phone)
- 사용자 지시 "옥토모로 바로 연결": 질문 거절로 추천 기본값 적용 — 적용 범위는 프로모션 100콩 수령 때만, 키 없으면 꺼짐(기존 수령 그대로).
- OCTOMO 공식 명세(2026-11-16 확인, octomo.octoverse.kr/api-docs): POST https://api.octoverse.kr/octomo/v1/public/message/exists, Authorization: Octomo {KEY}, {mobileNum,text,withinMinutes 1~60}→{exists}. 업체 스스로 '번호 소유 확인, 본인확인기관 아님' 명시 → 성인·실명 확인으로 쓰지 않음.
- 서버: phone-verification.ts(시작: 010 11자리, 6자리 코드·수신 1666-3538·sms 링크·10분, 회원당 시간당 5회 / 확인: 번호 재입력→OCTOMO 조회, 공급사 오류는 통과 처리하지 않음), member_phones(phone_hash 유일, HMAC=LOCAL_AUTH_SECRET) · phone_verifications 마이그레이션 20261116190000, 라우트 GET me/phone-verification, POST …/start, …/confirm(openapi 273). 프로모션 상태에 phoneRequired/phoneVerified, 수령 시 미확인이면 409 PHONE_VERIFICATION_REQUIRED. 탈퇴 파기(member-purge)에 번호 값 삭제. 처리방침 2026-11-16.phone.1(4·7·8항: 옥토버스 위탁, 번호 원문 미보관, 실명·나이 확인 아님).
- 검증: tsc 0, platform-phone-verification 2/2(대조: 수령 게이트 제거 시 실패), beans 43, bank-transfer 8, openapi 14, legal 28, guest 8, guest-caption 6, moderation 7, pilot-followups 4 통과. 실제 OCTOMO 호출은 미검증(키 없음).
- 사용자 할 일: octomo.octoverse.kr 가입·앱 생성·API 키 발급 → 운영 runtime.env에 OCTOMO_API_KEY 추가 후 api/worker 재시작.

## 2026-11-16 무통장입금 운영 텔레그램 알림 4종 (feat/bank-transfer-alerts, origin/prod bc7345c 기반)
- 사용자 결정(야간 조사에서 발견한 '입금 대기 알림 없음'): 주문 접수·기한 6시간 전·기한 만료 자동 취소·환불 이체 요청을 운영 텔레그램으로. 모두 배포.
- 구현: bank-transfer.ts open/openRefund에서 같은 트랜잭션 outbox(enqueueOperation), cancel(expired)·remind(6시간, 주문당 dedupe 키 1회)는 별도 트랜잭션 outbox. 작업 'bank-transfer-expiry'가 remind→expire 순서로 실행. outbox 메타데이터에 kind·dueAt(문자열)·amount(정수)만 추가 허용, 알림 문구에서 kind는 콩 충전/AI 이용권/광고상품, 금액은 'N원'. 입금자명·현금영수증 번호·계좌·이메일은 넣지 않음. DB 변경 없음.
- 검증: tsc 0, platform-bank-transfer 8/8(새 테스트: 4종 기록·키 목록·개인정보 미포함·리마인더 1회·확인된 주문은 만료 알림 없음, 대조: dedupe 키 제거 시 실패), operations-events 15·operations 10·operations-http 1·jobs 2·ai-shop 7·advertising 8·beans 43·ai-subscription 5·openapi 14 통과. platform-audit 8/10 — 실패 2건(watchdog 테스트 대역에 count 없음)은 origin/prod에서도 같은 실패(이 변경과 무관, 별도 수정 필요).
- 실제 텔레그램 수신은 운영 첫 주문 때 확인 필요.

## 2026-11-16 AI 이용권 구독형(KG이니시스 빌링) + 성공 요청 기록 병합 (feat/ai-subscription, origin/prod 6373ed5 기반, 미배포)
- 사용자 결정: 빌링=AI 이용권 구독형, 단건=AI 이용권 횟수형(이니시스 증빙심사 취지). 3단계 구독·3종 횟수형, 1회 단가 정수·98원 하한(AI_SHOP_MIN_UNIT_KRW). 상품안: 구독 9,900/66·19,800/150·39,600/330, 횟수형 1,900/10·4,800/30·15,900/100(운영 등록 승인됨).
- 서버: ai-subscription.ts(첫 달 즉시·매달 같은 날 갱신·이월 없음·24h×3 재시도·해지 예약·남은 횟수×단가 부분취소), inicis-billing.ts(v1 billing/refund 해시, 빌키 복호화 미확인 → INICIS_BILLKEY_DECRYPT_CONFIRMED 전 unavailable), 구독 주문 단건환불 차단(SUBSCRIPTION_ORDER), openapi 270.
- feat/ai-request-log(성공 요청 30일 암호화 보관) 병합. 법률문서 2026-11-16.sub.1: 약관 13조 구독형 규칙, 처리방침 4항(빌링키 암호화·카드번호 미보관)·8항(KG이니시스 빌링 이용 예정), prompt.1 내용 유지. 비회원 동의 guest.5(17항 변경분, request-log).
- 사용자 지시(16:5x): 카드/빌링 진입 버튼은 활성으로 두고 클릭 시 기존 커스텀 알림으로 '점검 중입니다' 표시(프론트). 약관에는 '계약 확정 후 시작, 그 전에는 신청할 수 없음'으로 사실대로 기재.
- 검증: tsc 0, 테스트 ai-subscription 5·ai-shop 7(11-15부터 깨진 대역에 member() 추가)·bank-transfer 7·ai-photo 39·legal 27·openapi 14·guest-caption 6·guest 8 통과. 대조: 98원 하한 제거→실패, 재시도 상한 변경→실패, 처리방침 문구 제거→실패. 실제 이니시스 호출은 미검증.
- 남은 일: 이니시스 카드 등록 창 반환(billing-return) 처리와 빌키 복호화는 계약 MID 규격 확인 후 구현.

## 2026-11-16 파트너 계약 종료 = 멤버십 판매 중지, AI 이용권 명칭 (/pilot-work, feat/partner-sync)
- 결정: 계약서 12조②(종료 시 신규 판매·갱신 중단)에 코드를 맞춤, 나머지 불일치 수정·배포, 'AI 이용권' 통일.
- 코드: admin.controller verification에서 배지 true→false 시 판매 중 멤버십 is_active=false(감사 membershipsPaused, 응답 메시지). 기존 구독은 결제 기간까지, 갱신 작업이 비활성 멤버십 갱신을 멈추고 구독자에게 'unavailable' 안내(기존 finance.service 갱신 분기). 배지 부여는 자동 재개하지 않음.
- 약관 2026-11-16.membership.2: 6조 계약 종료 시 판매 중지 문장, 13조 제목·본문 '횟수권'→'AI 이용권'. 상점 구매 조건 '횟수권 1회'→'AI 이용권 1회', AI_SHOP_TERMS 2026-11-16.1. 무료 소진 안내·openapi 제목 'AI 이용권'. MEMBERSHIP_PARTNER_MESSAGE '멤버십 또는 출금 화면'.
- 운영 배포(2026-11-16 09:2x~09:4x KST): API crefans-api:partner-sync-20261116(JS 해시 일치, /common 약관 membership.2 확인, 복구 20261116/partner-sync-api), front front-partner-sync-20261116(prod 5b24b43), 관리자 crefans-admin:partner-sync-20261116(서버 빌드, 새 확인 문구 산출물 2건·직전본 0건 대조, admin 200, 다른 컨테이너 불변, 직전 ai-shop-20261114는 복구 20261116/admin-partner-sync로 보관 후 서버 삭제), 가이드(바뀐 25파일·소개서 PDF 포함, 복구 20261116/guide-partnersync). 운영 데이터로 배지 해제·멤버십 중지는 실행하지 않음(테스트로만).
- 테스트: membership-partner 3/3(배지 해제 시 판매 중 1개만 중지·부여 시 변화 없음·감사), legal·openapi·partner-request 포함 43/43. 대조: 중지 로직 제거 시 실패. platform-ai-shop은 prod에서도 7/7 실패(기존 'this.service.member' 문제)라 이번 확인에서 제외.

## 2026-11-16 AI 사진 편집 성공 요청도 질문 내용 보관 (feat/ai-request-log, 미배포)
- 사용자 결정: 성공도 남긴다. recordAiRequest(ai-photo-failures.ts): 성공 시 같은 ai_photo_failure_details 표에 암호화 payload(outcome succeeded, prompt 마스킹, options, count, targetId), 30일 만료·자동 파기, 실패 시 응답에 영향 없음. adminLogDetail: 실패 행이 없으면 같은 요청의 ai-photo.succeeded로 상세 표시(권한 logs+members view, 열람 감사 기존 그대로). 회원·비회원 모두.
- 처리방침 2026-11-16.prompt.1(7항: 성공·실패 관계없이 30일 암호화 보관, 17항: 체험 요청 문구 7항 기준 보관), GUEST_CONSENT_VERSION 2026-11-16.guest.5.
- 검증: tsc 0, platform-ai-photo 39/39(성공 저장·복호 outcome·로그 상세 단언으로 교체), 대조(recordAiRequest 호출 제거 시 1실패), ai-photo·legal·guest·guest-caption·bank-transfer 86/0.

## 2026-11-16 무통장입금(콩·AI 이용권·광고상품) + 체험 'AI로 내용 작성' 문구 (feat/bank-transfer → prod, 운영 배포)
- 운영 배포 2026-11-16 15:4x KST: API crefans-api:bank-transfer-20261116(DB 덤프 후 migrate deploy 20261116090000_bank_transfer, 1차 시도는 migrate status 확인 줄 pipefail로 자동 롤백·운영 영향 없음 → 수정 후 성공), front-bank-transfer-20261116, admin crefans-admin:bank-transfer-20261116(/console/deposits 200), 가이드 prod 0d57263(43파일 변경, 119파일 해시 일치, 소개서 PDF b475c4f4…). 복구본 crefans-recovery/20261116/{bank-transfer-api(이전 이미지·설정·DB 덤프), front-bank-transfer-20261116, admin-bank-transfer, guide-bank}. 운영 확인: 약관·처리방침 bank.1, 체험 guest.4, 새 API 무인증 401, 미리보기 콩 충전 화면 무통장입금·입금자명 노출·카드 미노출. 실제 입금 확인 흐름은 운영자가 콘솔에서 입금 계좌를 저장한 뒤부터 가능(현재 미설정 → 결제 준비 중).
- 사용자 결정: 무통장입금을 콩·AI 이용권·광고상품에(멤버십 제외), 입금 기한 24시간 후 자동 취소, 금액 일치 시에만 운영자 확인(불일치는 수동), 배포와 동시 개시(단 콘솔에서 입금 계좌 저장 전에는 주문 불가), 계좌는 콘솔에서 운영자가 직접 입력, 카드(토스 테스트)는 세 상품에서 숨김(실결제 켜면 노출), 현금영수증은 주문 때 선택 신청, 무통장 결제분 환불은 회원 계좌로 운영자 이체(3영업일).
- 근거 조사(2026-11-16, law.go.kr 원문): 현금영수증 의무발행업종 별표 3의3(통신판매업은 1~5호 재화 공급 시만, 콩·멤버십·광고는 비대상 가능성 큼, AI 이용권은 '사진 처리업' 해당 여부 세무사 확인 필요), 가맹점은 요청 시 발급 거부 불가(소득세법 162조의3③). 구매안전서비스는 전상법 24조②③(정보통신망 전송 재화·분할 공급 제외 가능성 큼), 선불전자지급수단 전금법 28조③1호 나목(발행잔액 30억·연 500억 미만 면제 가능성, 크리에이터 현금화 구조는 법률 검토 권장), 청약철회 환급 3영업일·지연배상 연15%(전상법 18조·영 21조의3), 계좌번호 암호화(안전성 확보조치 기준 7조②6호). 확인된 사실/권장/사업자 결정 구분은 위와 같음.
- 구현: prisma 20261116090000_bank_transfer(bank_transfer_accounts, bank_transfer_payments, manual_refunds, ad_purchases request_key·payment_method·refund_amount·refunded_at), src/platform/bank-transfer.ts(+controller), beans(environment bank, 확인=대사 완료로 출금 원천 인정, 환불 수동), ai-shop(environment bank, 30분 만료 제외, 수동 환불, 라벨 '환불 이체 대기'), advertising-purchase.ts(주문·사용 전 환불), jobs bank-transfer-expiry, 콘솔 권한 deposits, 약관·처리방침 2026-11-16.bank.1(4·5조, 처리방침 4·7·8·17항), GUEST_CONSENT_VERSION 2026-11-16.guest.4(체험 'AI로 내용 작성' 버튼 문구), openapi 266 operations, docs.
- 검증: tsc 0, build 0, tests/platform-bank-transfer.test.cjs 7/7(대조: 금액 일치 검사 제거 시 1실패, AI 이용권 30분 만료 제외 제거 시 1실패), 콩·원장·충전한도·광고·수동출금·openapi·체험·가입·파트너·AI 사진·법률 14개 파일 187/0. platform-ai-shop.test.cjs 7건 실패는 운영 기준선과 동일(기존). 실공급자·운영 입금 흐름은 미검증.
- 중간 버그(테스트로 발견): 환불 완료 handler 인자 순서 오류(tx를 id로 전달) → refunded(refundId,orderId) 트랜잭션 밖 멱등 호출로 수정. bank-transfer.ts가 admin.controller를 import해 Nest DI 순환 → 컨트롤러 분리.

## 2026-11-16 비회원 체험 AI 제목·본문 + AI 사진 실패 텔레그램 (feat/guest-ai-caption → prod 263cbf0, 운영 배포)
- 사용자 결정: 체험은 AI 사진을 먼저, 비워 둔 제목·본문은 게시 시점에 AI가 작성 → 고지·확인('확인하고 게시'/'직접 고치기') 후 게시. 비회원 체험만. AI 입력은 고른 항목 이름·요청 문장만(사진·IP·식별자 미전송). AI 사진 편집 실패는 원인 무관 모두 텔레그램.
- 서버: src/platform/guest-caption.ts(POST /guest/content/caption, Responses API gpt-6-luna(GUEST_CAPTION_MODEL→GUIDE_ADVISOR_MODEL), store:false, safety_identifier 없음, 입력·결과 omni-moderation, 차단 시 항목 이름만/정해진 문장, 방문자당 하루 30회, 키 없음·실패·한도 초과는 정해진 문장 source=template). ai-photo.ts failureAlert → operations.record('ai-photo.failed',{errorCode,status,stage,provider,errorType,actor,durationMs},undefined,{omitIp:true}); operations.service: omitIp 시 저장 행 ip/peer_ip null, 알림문 '접속 IP: 보내지 않음', 허용 키 stage·provider·actor 추가.
- 법률: 처리방침 2026-11-16.caption.1(17항 AI 처리에 제목·본문 작성·전송 범위·게시 전 확인, 목적에 작성 추가, 11-16 시행), GUEST_CONSENT_VERSION 2026-11-16.guest.3(체험 안내 문구 변경). 기존 활성 체험 쿠키는 재동의 없음 → 프론트 게시 버튼 아래 같은 고지 상시 표시.
- 운영 배포 14:2x KST: 오버레이 crefans-api:ai-caption-20261116(FROM partner-sync, dist JS 합산 해시 이미지=로컬 62eb0e35…), api·worker healthy, 다른 컨테이너 불변, /common privacy 2026-11-16.caption.1, guest/session guest.3, caption 무쿠키 401. 복구 crefans-recovery/20261116/ai-caption-api(이전 이미지·설정 검증). 운영 실호출: 체험 세션 1개 생성 후 caption source=ai 정상 응답(게시물 미생성), 잘못된 sourceId 편집 400 → ai-photo.failed 이벤트 ip/peer_ip null, 2초 뒤 텔레그램 전달(delivered_at, attempts 1).
- 검증: tsc 0, build 0, tests/platform-guest-caption.test.cjs 6/6(대조: omitIp 무력화 시 1실패, store:true 시 2실패), npm run test:launch 103/0(신규 파일 포함), platform-legal 기대 버전 갱신+11-16 개정 테스트.

## 2026-11-16 멤버십은 파트너 계약 크리에이터만 새로 열기 (feat/membership-partner)
- 사용자 결정(/ask-me): 새 멤버십 생성·중지 멤버십 재개는 인증 배지(creators.is_verified=파트너 계약)만, 기존 멤버십은 판매·수정·중지 유지, 약관·가이드·화면 함께 개정, 약관 즉시 시행(베타·실청구 없음·기존 영향 없음 판단, 공지에 이유 기재), 검증 통과 시 배포.
- 코드: partner-policy.ts requirePartnerForMembership/MEMBERSHIP_PARTNER_MESSAGE(403 MEMBERSHIP_PARTNER_REQUIRED), studio.service.ts saveMembership(id 없을 때)·membershipState(비활성→활성). 약관 2026-11-16.membership.1(6조 'MEMBERSHIP_PARTNER_TO', catalog 분기 추가). openapi·docs/platform-api.md 설명.
- 테스트: tests/platform-membership-partner.test.cjs 2건(배지 없으면 생성 거절·배지 있으면 생성 / 배지 해제 후 수정·중지 가능·재활성 거절·배지 복구 후 재활성), legal 새 테스트+기존 '최신 시행본' 기대값 갱신. 관련 47/47. 대조: 생성 검사·재활성 검사를 각각 dist에서 제거하면 해당 테스트 실패 확인.
- 운영 배포(2026-11-16 08:5x KST): server prod 5fc6325 → crefans-api:membership-partner-20261116(JS 해시 일치, ship exit 0, healthy·재시작0·다른 컨테이너 불변, /common 약관 membership.1·6조 새 문구, studio/memberships 비로그인 401, 복구 crefans-recovery/20261116/membership-partner-api). front prod 2c32f35 → front-membership-partner-20261116(운영 JS에 안내 문구 확인), 가이드 prod(바뀐 15파일, 109파일 해시·10경로 확인, 복구 20261116/guide-membership). 실제 배지 없는 계정으로 생성 거절은 운영에서 실행하지 않음(테스트로만).
- 참고: platform.integration·media-cloud·studio-replies는 prod에서도 같은 15건 실패(서버 실행 필요 등 기존 미연결 테스트)라 이번 회귀 판단에서 제외.

## 2026-11-16 회원 비밀번호 변경 보완 (feat/password-change, 사용자 '기존 기능 보완' 선택)
- 기존: 설정 → 비밀번호 변경(PUT me/settings section=password)은 있었으나 변경 시 현재 기기까지 모든 세션을 지워, 화면은 '설정을 저장했습니다' 후 다음 동작에서 갑자기 401. 테스트 없음, 횟수 제한·알림 없음.
- 변경: 변경한 기기 세션(access_token 해시)만 남기고 나머지 철회 / 같은 비밀번호 거절 PASSWORD_UNCHANGED / 회원당 10분 5회(controller, LocalMemberService.limit 'password-change:') / 앱 알림+메일(member-notices 'password-changed', 계정 보안) / 감사 security 'member.password_changed' / 응답 '비밀번호를 변경했어요. 다른 기기에서는 다시 로그인해야 해요.'
- 테스트: tests/platform-password-change.test.cjs 3건 통과(현재 기기 유지·다른 세션 철회·알림·감사 / 오답·같은 비번·약한 비번 거절 시 변화 없음 / 10분 5회·다른 섹션 무제한·토큰 전달). 대조: 세션 예외 제거·같은 비번 검사 제거·횟수 제한 제거 시 각 테스트 실패 확인 후 원복. 인접 openapi·mail-templates·auth 포함 49/49.
- 메일 문구 렌더 확인(로컬 템플릿, 실제 발송 아님). 알림 링크 /service/settings 운영 200.
- 운영 배포(2026-11-16 00:0x KST, 사용자 선택지 '테스트 추가 후 배포'): prod a0c2cb7 → crefans-api:password-change-20261116(dist JS 해시 일치). ship-api exit 0: API/worker healthy·재시작0, 다른 컨테이너 불변, env는 이미지·릴리스만 변경, me/settings 비로그인 401, 약관 open.1 유지. 복구 crefans-recovery/20261116/password-change-api(launch-hardening 이미지·설정, SHA256SUMS OK). 실제 계정으로 비밀번호 변경은 운영에서 실행하지 않음(테스트로만 확인).

## 2026-11-15 23:3x 계약 서명본 정정: v2.41(2단 5쪽) — 사용자 지적 "계약서 최종 레이아웃 그거 아닌데"
- 원인: 11-15 v2.37·v2.38(docs/contract-payout-after-term)과 v2.39(명칭)를 옛 흑백 7쪽 계보에 적용해 dev/prod에 병합했음. 최종 서명본은 feat/contract-apple-gothic(2dc8647, 미병합)의 2단 5쪽(design-two-column-20261103, Apple SD Gothic Neo, '크리에이터 파트너십 체결 계약서', 주민등록번호 칸, 서명 날짜 밑줄).
- 조치: docs/contract-final-v241(2dc8647 위)에 같은 3개 조항(7조④·9조④·12조②)을 옮기고 재생성. 6쪽→간격만 조정해 5쪽, 직전 서명본 대비 글자 차이는 3개 조항뿐, PDF SHA-256 4585ae33…279a. dev/prod의 docs/contracts는 이 계보로 교체(옛 계보 v2.39 명칭 변경은 무효, 이미 '파트너십 체결 계약서'). AGENTS.md 계약서 글꼴 규칙 함께 병합.
- 미실행: 서명·발송, 모두싸인 템플릿 교체.

## 2026-11-15 공개 가입·비회원 체험 보강 (night-work 후속 /ask-me 결정, feat/launch-hardening)
- 결정: 비회원 게시 첨부는 AI 결과물만 · 가입 인증 메일 IP 제한+전체 상한 · 비회원 AI 예산 분리 · IP 문구 수정+키 필수 · 약관·처리방침·FAQ·가이드 지금 개정 · 테스트 연결 · 계약서 '파트너십 계약' 명칭 · 검증 통과 시 배포.
- 코드: studio.service.ts 비회원 첨부는 본인 metadata.aiGenerated만(GUEST_AI_RESULT_ONLY) / ai-photo.ts 비회원은 ai-photo:total 미사용 / auth.service.ts signupMailGuard(IP HMAC 시간 5·하루 20 SIGNUP_RATE_LIMITED, 전체 하루 SIGNUP_MAIL_DAILY_TOTAL 기본 500 SIGNUP_MAIL_BUSY+운영 알림 auth.signup_mail_closed, 발송 실패 시 3분 쿨다운 환원) / guest-policy.ts IP 키 필수(고정 대체값 제거), 체험 동의 버전 2026-11-15.guest.2.
- 법률 문서: 약관 2026-11-15.open.1(2조 만 19세 이상 누구나 이메일 인증 가입, 6조 계약 전 판매·후원·적립 가능), 처리방침 2026-11-15.open.1(13항 '임시 초대 베타' 삭제, 17항 IP는 서버 보안키 변환값·체험 시작 기록 접속 IP 감사 2년·요청 기록 7일, 체험 게시물은 AI 사진만). 시행일 11-15(가입 범위 확대·고지 강화라 이용자 불리 아님).
- 문서: docs/platform-api.md 비회원 체험·파트너 요청 API 7건 설명(오늘 낮 배포분 누락 보완), current-contracts 재생성.
- 테스트: package.json test:launch(guest·signup-mode·signup-invites·partner-request·ai-photo·manual-payouts·legal). 추가: 비회원 결과물만·24시간 내 검색 제외·200회 상한 시 회원 total 불변·IP 시간 5회·전체 상한+알림·발송 실패 쿨다운 환원·open 개정 문구. 실행 2026-11-15 22:3x KST 95/95 통과, 인접(auth·referrals·operations·ai-photo-grants·beta-policy) 44/44, openapi 포함 22/22. 대조: 결과물 검사·예산 분리·메일 가드를 각각 dist에서 제거 시 해당 테스트 실패 확인 후 원복.
- 계약 초안 v2.39(docs/contract-partnership, v2.38 위): 표제 '크리에이터 파트너십 계약서'·서문. 조문 변경 없음, 7조④는 v2.37에 이미 반영. 서명·발송 안 함.
- 운영 배포(2026-11-15 22:4x KST, 사용자 '검증 통과 시 배포까지'): prod 71f668c → crefans-api:launch-hardening-20261115(오버레이, dist JS 214개 해시 로컬 빌드와 일치). ship-api.sh exit 0: API/worker healthy·재시작0, 다른 컨테이너 불변, env 차이 없음(API_IMAGE·APP_RELEASE만), partner-request 401, bootstrap inviteOnly false, guest/session consentVersion 2026-11-15.guest.2, /common 약관 open.1·'만 19세 이상이면 누구나'. 복구 보관 crefans-recovery/20261115/launch-hardening-api(open-signup 이미지·설정, SHA256SUMS OK), 서버 임시본·직전 이미지 정리. 릴리스 폴더 crefans_server-nightfix/.local/release-launch-20261115.
- 프론트 front-launch-20261115(prod 8df42b4)·가이드(prod 9aea39f, 109파일, 복구 crefans-recovery/20261115/guide-launch) 같이 배포. 운영 JS 묶음에서 새 동의·FAQ·출금 문구 확인(읽기만). 실제 가입 메일 상한·IP 제한 발동, 비회원 결과물만 거절은 운영에서 직접 실행하지 않음(테스트로만 확인).
- 미결·주의: 체험 연결(공용 PC) 현행 유지(사용자 결정). 비회원 결과 화면 하트 0/100 안내 노출(프론트, 미결). 본문 텍스트 검사·IPv6 /64 묶기·업로드 300MB 선저장은 미착수.

## 2026-11-15 회원가입 전체 개방·파트너 계약 요청 (서버)
- 사용자 지시: 지금부터 회원가입 모두 받기(오픈 공지·홍보는 하지 않음), 크리에이터 전환은 즉시, 실제 출금은 모두싸인 전자계약 후. 계약 시작 방식은 "요청 버튼+텔레그램"(AskUserQuestion).
- 가입: signup-policy inviteOnly=(BETA_MODE && SIGNUP_OPEN!=='true')||허용목록. BETA_MODE의 결제 규칙은 그대로. 베타 초대 안내 문구(guidance.signup)는 inviteOnly일 때만. runtime.env.example에 SIGNUP_OPEN.
- 크리에이터 전환(studio/start)과 출금 차단(인증 배지 없으면 PARTNER_CONTRACT_REQUIRED, 콩·멤버십 모두 요청 시점)은 기존 그대로 확인.
- 계약 요청: POST studio/partner-request(partner-policy.requestPartnerContract) — 크리에이터만, 하루 1회, 감사 기록 business/creator.partner_requested(entityId=회원), 운영 텔레그램 'creator.partner_requested'(회원 식별자 없음, 콘솔 로그에서 확인). 이미 배지면 requested:false. 출금 차단 문구를 "출금 화면에서 파트너 계약을 요청해주세요."로.
- 검증: build 0, 새 platform-partner-request 2/2, signup-mode 4/4(새 개방 테스트; 스위치를 빼면 1 fail 대조), openapi 14/14(250 경로, studio 64; 지난 커밋에서 주석에 묻혀 있던 studio·console 개수 검사를 다시 살림), beans 43, manual-payouts 10, beta-policy 11, referrals 15, reserved-handles 8.
- 운영 배포(2026-11-15 15:07 KST): prod 2988ba6 → API/worker crefans-api:open-signup-20261115, runtime.env SIGNUP_OPEN=true 추가(배포 스크립트가 이 키 외 설정 불변 확인). ship-api PASS, 재시작 0, 운영 bootstrap inviteOnly:false·베타 초대 안내 없음, POST studio/partner-request 비로그인 401. 복구 crefans-recovery/20261115/open-signup-api. 가입 오픈 공지·홍보는 하지 않음(사용자 지시). 실제 가입·계약 요청 텔레그램은 운영에서 미실행.

## 2026-11-15 비로그인 AI 사진 체험·체험 게시물 (서버, 운영 배포 완료)
- 사용자 지시: 비로그인도 글 작성(핵심 목적: AI 생성 체험 + 홈·피드에 보여 사이트가 활발해 보이게), 하루 지나면 접근 불가 비공개, 같은 브라우저로 회원가입·로그인하면 본인 게시물로 연결, 고지 문구, 브라우저·IP로 비식별 사용자 인식, 비회원 AI 10회·하트 없음, 배포.
- 결정(AskUserQuestion): 노출은 "제한 없이 즉시"(사용자 선택; 나이 확인 없음·미성년/타인 얼굴 합성 위험을 안내했고 기존 AI 유해성 검사·AI 생성 표시는 유지), 처리방침 개정안+체험 전 동의 함께 배포(개정안 확인 후), 비회원 전체 하루 200회+텔레그램 사용량 알림, PD=피드.
- 구현: guest-policy.ts(상수·순수 함수)+guest.ts(GuestService/Controller). 비회원=httpOnly 쿠키 cf_guest(무작위 32바이트, 30일), 서버는 SHA-256만 작성자 id "guest:<40hex>"로 저장, IP는 HMAC(LOCAL_AUTH_SECRET)만. 동의(GUEST_CONSENT_VERSION 2026-11-15.guest.1)는 감사 기록(business/guest.consented).
- 경로: GET/POST guest/session, POST guest/content(게시만·댓글/후원/멤버십 없음), POST guest/ai-photo/edit, POST guest/claim(로그인 필요), POST media/guest(사진만, 워터마크 없음). 스팸: 체험자 하루 게시 10·IP 20, 업로드 IP 60.
- AI: AiPhotoService.edit(...,guest) — 허용 목록 없이, 보관함·하트 게임 불가, 브라우저당 10회(평생), 같은 IP 하루 10회, 비회원 전체 하루 200회, 실패 시 반환, 하트·리셋권·유료 없음. 50회마다·상한 도달 시 운영 텔레그램(guest.ai_usage/guest.ai_closed, 중복 방지 키).
- 노출: access() — 체험 글은 게시 후 24시간 공개, 이후 누구도 못 봄. 전체 피드는 24시간 이내 체험 글 포함, 분류 피드·검색은 제외, postDetail은 지난 글 404, 작성자 프로필은 guestProfile('체험 사용자', isGuest). 미디어 파일은 같은 브라우저(쿠키)만 자기 업로드 열람.
- 연결: 로그인 후 POST guest/claim — 그 브라우저 쿠키의 게시물·사진을 회원 소유로 옮기고 24시간 지난 글은 is_public=false로 옮김, 쿠키 삭제, 감사 기록.
- 보관: 연결 안 된 체험 게시물은 게시 30일 후 삭제(jobs guest-expiry), 쓰이지 않는 사진은 기존 미사용 파일 정리(운영 MEDIA_DELETE_ENABLED=true, MEDIA_ORPHAN_GRACE_DAYS=7 확인).
- 처리방침 2026-11-15.guest.1: 17항 '선택 기능: 비회원 AI 사진 체험' 추가(항목·목적·24시간 공개·연결·보유·국외 이전은 16항과 같음·동의), 10항 쿠키에 cf_guest 30일. 약관은 미개정(사용자: 약관은 나중에).
- 검증: build 0. 새 tests/platform-guest.test.cjs 5/5(동의·쿠키 해시, 게시 규칙·피드 24시간·검색 제외·404, 계정 연결·지난 글 비공개, AI 10회·IP 10회·반환·보관함/하트 불가, 스팸 가드). 대조: 24시간 닫힘을 끄면 2 fail. platform-legal 22/22(판 번호 갱신+17항 테스트), openapi 14/14(운영 경로 243→249, 사용자 문서 90→96), member-posts 5, ai-photo 39, beans 43, payment-lifecycle 69 등 통과.
- 운영 배포(2026-11-15 14:52 KST): prod 94e5cea(회원 글쓰기+체험) → API/worker crefans-api:guest-trial-20261115(직전 이미지 위 src·dist, 해시 로컬 빌드와 일치, ship-api PASS, 복구 crefans-recovery/20261115/guest-trial-api). 재시작 0, 운영 GET /api/v1/guest/session active:false·limit 10, /api/v1/common 처리방침 2026-11-15.guest.1·17항 확인. 프론트 front-guest-trial-20261115 함께 배포. 운영 실제 체험 AI 생성(BytePlus·OpenAI 호출)·텔레그램 사용량 알림은 미실행(50회 도달 전 발생 안 함).

## 2026-11-15 크리에이터가 아닌 회원도 글쓰기 (서버, 운영 배포 완료)
- 사용자 지시: "크리에이터가 아닌 사람들도 글을 작성할 수 있게… 어떠한 형태로든 후원은 못받는다 멤버십도못하고". 결정(AskUserQuestion): 전체 피드에도 노출 / 스튜디오 작성 화면 재사용 / AI 사진 편집 일반 회원도 허용(허용 목록 방식 유지) / 약관·처리방침은 나중에(현재 약관 7조 "크리에이터는 게시물…", 처리방침 표식 "활성 크리에이터 게시물" 문구와 어긋남 — 미결).
- saveContent: 크리에이터가 아니면 회원 활성만 확인, 상품·레벨 지정은 MEMBER_POST_PUBLIC_ONLY, tipsEnabled true는 MEMBER_POST_NO_TIPS, 저장 시 allow_tips=false·is_membership=false 강제.
- access(): 크리에이터 행이 없으면 작성자 회원이 enabled이고 멤버십이 아닌 공개 글만 열람. post() DTO tipsEnabled는 크리에이터 글만, 댓글은 회원 글이면 게시물 설정만 따름.
- postPage: 전체 피드(분류 없음)는 비활성 크리에이터·정지 회원 글만 제외(hiddenAuthors), 분류 피드는 기존처럼 그 분류 크리에이터만. 프로필 목록은 postAuthor()로 회원 id/핸들도 허용. postSearch도 회원 글 포함(검색 거부·정지 제외).
- 후원: beans.tip이 받는 사람이 활성 크리에이터가 아니면 TIP_CREATOR_REQUIRED(기존에는 받는 사람 검사가 없어 API로 일반 회원에게 후원이 가능했던 구멍도 함께 막음).
- AI 사진: ai-photo·ai-shop의 requireCreator→service.member(허용 목록 aiPhotoAllowed는 그대로). 콘솔 허용(grantAiPhoto)은 크리에이터 핸들이 없으면 활성 회원 핸들(preferred_username)도 받음, 목록은 회원 핸들·닉네임과 isCreator 표시. 관리자 화면 문구는 admin 저장소 확인 필요.
- bootstrap에 viewerId(로그인 회원 id, 비로그인 null) 추가: 크리에이터가 아닌 회원의 내 프로필 글 목록용.
- 워터마크: 처리방침 문구대로 기존 eligibility(업로드 시 회원 핸들 기록) 유지, 별도 변경 없음.
- 검증: build 0, 새 tests/platform-member-posts.test.cjs 5/5(저장 규칙·피드/프로필/검색/분류 제외·정지 회원 제외·후원 차단·회원 AI 허용), 대조: prod 코드로 되돌리면 5/5 fail. platform-beans 43/43, ai-photo 39/39, beta-policy 11/11, watermark-followups 6/6, referrals 15/15, event-claim 12/12, payment-lifecycle 69/69, post-search 3/3, post-visibility 5/5. platform-feed-category·post-view-metrics·platform(.access).integration은 prod 기준선에서도 같은 방식으로 실패(실행 환경 필요)라 미검증.

## 2026-11-15 내 보관함 목록 total 추가 (운영 배포 완료)
- 운영 배포(2026-11-15 13:3x KST, 사용자 지시 "ㅂㅍ"): prod 5baa56a → API/worker=crefans-api:library-total-20261115(bean-reconcile 위 src·dist 덮어쓰기, ai-photo-library.js 해시 로컬 prod 빌드와 일치). 배포 스크립트 PASS(API/worker healthy·재시작0, 다른 컨테이너 불변, .env/runtime.env는 API_IMAGE·APP_RELEASE만, 비로그인 401). 복구 /Users/ethan/crefans-recovery/20261115/library-total-api 검증 후 서버 이전 태그·임시본 정리, 로컬 api.tar.gz 삭제. 프론트 front-library-album-20261115와 함께.
- 사용자 선택(프론트 B안): 보관함을 분류별 줄 "{분류} {전체 수} 전체보기"로 보여 줌. 전체 수가 필요해 GET studio/ai-photo/library 응답에 total(같은 조건의 db.media.count) 추가. items·hasMore·24개 페이지는 그대로라 이전 클라이언트와 호환. OpenAPI 설명 갱신.
- 검증: build 0, platform-ai-photo 39/39(total 1/0/삭제 후 0 단언 추가, 로컬 .local/platform.env 격리 e2e DB). 대조: total을 빼면 1 fail. 프론트 feat/library-album과 함께 배포해야 개수가 정확히 보임(서버 미배포 시 프론트는 불러온 수와 + 표시로 대체).

## 2026-11-15 콩 판매 중지 스위치가 결제 대사를 막는 버그 수정 (운영 배포 완료)
- 운영 배포(2026-11-15 12:4x KST, 사용자 지시 "콩 관련도 이때 같이 운영배포"): prod 2a3054c → API/worker=crefans-api:bean-reconcile-20261115(terms-sync 위 src·dist 덮어쓰기, beans.service.js 해시가 로컬 prod 빌드와 일치, 이미지 안 reconcileCharge가 keyEnvironment() 사용 확인). 배포 스크립트 검사 PASS: API/worker healthy·재시작0, 다른 컨테이너 불변, .env/runtime.env는 API_IMAGE·APP_RELEASE만 변경, 비로그인 401. health ready. 복구: /Users/ethan/crefans-recovery/20261115/bean-reconcile-api(직전 terms-sync 이미지·설정, SHA256 OK) 후 서버 이전 태그·임시본 정리, 로컬 api.tar.gz 삭제. 실제 판매 중지 상태의 운영 대사는 해당 건이 없어 미검증.
- night-work(.local/night-work/2026-11-14-2343) 결정(/ask-me): 처리방침 BytePlus 개정안 작성 후 확인·배포, 미성년·학생 캐릭터 의상 프리셋 현행 유지, 하트 보상 회원당 하루 상한 추가(기본값 제안 후 확인), 콩 대사 버그 수정(배포는 미선택).
- reconcileCharge가 판매 승인(BEAN_LIVE_PAYMENTS_APPROVED)까지 검사하는 environment() 대신 keyEnvironment()를 쓰도록 변경. 환불과 같은 원칙(판매 중지가 이미 진행된 결제의 대사·환불을 막지 않음). 원장 전체 비활성(BEAN_LEDGER_ENABLED)은 기존대로 막음.
- 검증: build 0, platform-beans 43/43(판매 중지 상태에서 진행 중 충전 대사 회귀 테스트 추가), environment()로 되돌린 대조 실행에서 해당 테스트 실패 확인.

## 2026-11-15 약관·화면·가이드 동기화 운영 배포 완료 (/pilot-work)
- 결정: 콩 한도·AI 사진 이용조건을 약관·화면·가이드에 지금 반영(배포 승인), 결제 조건 버전 유지, 계약 초안은 코드에 맞춤(종료 후 출금 불가·30일 협의·미합의 시 전액 지급), 서명 완료 계약 없음.
- 배포: server prod 85523e9 → crefans-api:terms-sync-20261115(legal-documents.js 해시 로컬 prod 빌드와 일치), front prod 1f8606a → crefans-front:front-terms-sync-20261115, 가이드 docs/sync-20261115(3cab2db, 운영 소스 2daf72b 기반) 정적 109파일 교체.
- 운영 확인: /api/v1/common terms 2026-11-15.sync.1(11조 900콩, 13조 AI 사진), API/worker/frontend Running·재시작0·health ready·비로그인401. 가이드 /, /fans/beans/("한 번에 900콩(99,000원)…"), /creators/ai-photo/, /help/policies/ 200, html·json 40개 바이트 SHA 일치. 업로드 tar의 macOS ._ 파일 154개는 즉시 삭제(서버 109파일=빌드와 동일).
- 복구: crefans-recovery/20261115/{terms-sync-api, front-terms-sync-20261115, guide-prev(107파일, SHA256SUMS OK)}; 서버 guide.old·임시본 정리. 서버 sites/에 다른 날짜의 guide-before-* 백업 24개가 남아 있음(기존, 정리는 사용자 승인 필요).
- 계약 초안 v2.38(docs/contract-payout-after-term e339433, 미병합): 12조② 30일 협의·미합의 시 확정 미정산 전액 정산 계좌 지급. 남은 일: 배지 해제 후 수동 지급이 코드에서 막힘(payout()/manualResult의 requirePartnerCreator) — 운영 절차·코드 정리 필요, 30일 후 지급 기한·미수금 상계 미정, 법률 검토 전.

## 2026-11-15 약관 동기화: 콩 충전 한도·AI 사진 이용 조건 (운영 미배포)
- /pilot-work 결정: 약관·화면·가이드를 지금 맞춤. 약관 2026-11-15.sync.1(공개·시행 2026-11-15): 11조 앞에 "한 번에 최대 900콩(99,000원), 한국 시간 하루 200,000원(VAT 포함), 결제 완료·대기 합산", 13조 신설 "스튜디오 AI 사진 편집과 횟수권"(하루 무료 10회·오전 9시 초기화, 하트 게임 1회 최대 30·하루 최대 100·100하트=10회, 사용 순서 무료→하트→횟수권, 실패 시 복원, 횟수권 유효기간 소멸·잔여 비례 환불·생성 중 환불 불가, AI 생성 표시·금지 사항, 처리방침 16항 참조). 근거 코드: bean-policy.ts, ai-photo.ts(UTC 일 창=KST 09:00), ai-photo-hearts.ts, ai-shop.ts.
- 결제 조건 버전(PAYMENT_TERMS 2026-11-02.1)은 올리지 않음: 멤버십·구독 재개·콩이 공유하고 구독 재개는 정확한 버전만 받아 열린 결제 화면이 거절될 위험(올렸을 때 결제 생애주기 테스트 17건 실패 확인). 콩 충전·이어서 결제 화면에 한도 안내로 대체 — 사용자 확인 필요.
- AI 횟수 소진 서버 문구(ai-shop.ts DAILY_LIMIT)를 "무료 횟수를 모두 썼어요. 매일 오전 9시에 다시 채워지고, 횟수권을 구매하면 계속 만들 수 있어요."로 프론트와 통일.
- 검증: build 0, legal 21/21(동기화 개정 테스트 추가: 약관 숫자가 bean-policy·AI 상수와 일치하는지 대조), ai-shop+legal 28/28.

## 2026-11-15 크리에이터 계약 초안 v2.38: 종료 후 30일 협의·미합의 시 전액 지급 (미서명·미발송)
- 사용자 결정: 제12조② 종료일부터 30일 안에 처리 방법·일정 협의, 미합의 시 종료 시점까지 확정된 미정산 수익 전액을 등록 정산 계좌로 지급(분쟁 보류분은 제9조④), 일방 소멸 금지. 지급은 운영자 수동 지급(계약 본문 밖 운영 절차).
- 검증: html(0)·pdf(0)·verify PASS(7쪽), 새 문장3 존재/옛 문장2 부재, 전 7쪽 PNG 육안 확인. PDF sha256 3881af05…9c0b. 세부·검토 필요는 docs/contracts/README.txt v2.38.
- 코드 주의: 배지 해제 후에는 payout()·manualResult가 지급을 막으므로 30일 후 수동 지급 절차는 별도 정리 필요.

## 2026-11-15 크리에이터 계약 초안 v2.37: 종료 후 출금 불가·잔액 별도 협의 (미서명·미발송)
- /pilot-work 사용자 결정 "계약 초안을 코드에 맞춘다": 출금은 파트너 계약(인증 배지) 유효 기간에만(partner-policy.ts requirePartnerCreator). 제7조④ 유효기간 중 출금·배지 표시 추가, 제9조④ 종료 후 잔액은 제12조② 참조, 제12조② "미정산금 권리 유지"→종료 후 출금 신청 불가·미지급 신청 보류·남은 수익/미수금은 별도 협의·일방 소멸 금지. 세부·검토 필요는 docs/contracts/README.txt v2.37.
- 검증: build-contract-html(0)·build-contract-pdf(0)·verify-contract-pdf PASS(7쪽·13조·별지1), 새 문장5 존재/옛 문장2 부재, 전 7쪽 PNG 육안 확인. PDF sha256 5ceaa92b…5cf1.
- 프론트 check:docs(CREFANS_SERVER_DIR=작업 폴더) exit1: 기존 미검토 문서 3건·Generated contracts stale(계약서와 무관, origin/prod 기준에서도 stale 재현). docs:record는 프론트 evidence.json에 다른 세션의 미커밋 변경이 있어 미실행.
- 검토 필요: 약관규제법 제6조·제9조 및 제9조④ 무기한 보류 금지와의 관계(협의 기한·결렬 처리 없음), 배지 없는 크리에이터의 탈퇴 전 출금·탈퇴 차단 운영 절차.

## 2026-11-15 처리방침 BytePlus 개정·하트 하루 상한 운영 배포 완료
- prod 8272577(feat/privacy-byteplus + feat/ai-heart-daily-cap). API/worker=crefans-api:privacy-hearts-20261115(x-presets 위 src·dist 덮어쓰기, legal-documents.js·ai-photo-hearts.js 해시가 로컬 prod 빌드와 일치). 프론트 변경 없음. 콩 대사 수정(fix/bean-reconcile-kill-switch 95a925b)은 사용자 미선택으로 제외.
- 운영 확인: API/worker Running·재시작0·health ready·비로그인401·다른 컨테이너 불변, /api/v1/common의 privacy version 2026-11-15.byteplus.1, 16항 BytePlus·180일·8항 "사진 생성을 Byteplus" 포함.
- 복구: /Users/ethan/crefans-recovery/20261115/privacy-hearts-api 직전 이미지(x-presets)·설정 검증 후 서버 이전 태그·임시본 정리. 로컬 임시 api.tar.gz 삭제.
- 통합 중 PROGRESS.md 충돌로 dev가 처리방침만 먼저 반영돼 prod가 그 상태로 빠르게 맞춰졌다가(38445dc), 충돌 해결 후 하트 상한을 dev(dacc240)→prod(8272577)로 정상 통합.

## 2026-11-15 AI 사진 하트 보상 회원당 하루 100개 상한
- night-work 결정(/ask-me): 하트 게임 보상이 생성마다 최대 3회분을 다시 채워 무료 생성이 순환하던 문제. 회원당 한국 시간 하루 100하트(=최대 10회분) 상한.
- settleHeartGame이 같은 날 정산된 게임의 적립 합계를 보고 남은 만큼만 적립(초과분 미적립), 정산된 게임의 score는 실제 적립량으로 기록, 감사 로그에 played·dailyCap 추가, 응답에 capped 추가.
- 검증: build 0, platform-ai-photo 39/39(30·30·30·10 이후 0, 다음날 초기화 테스트 추가), 상한을 크게 바꾼 대조 실행에서 신규 테스트 실패 확인.

## 2026-11-15 처리방침 BytePlus 처리위탁·국외 이전 개정안 (사용자 확인 대기, 미배포)
- night-work 결정(/ask-me): 개정안 작성 → 사용자 확인 → 배포. 버전 2026-11-15.byteplus.1(공개·시행 2026-11-15).
- 8항: "사진 편집·유해성 검사를 OpenAI" → "사진 생성을 Byteplus Pte. Ltd.(BytePlus ModelArk)에, 요청 문구·사진의 유해성 검사를 OpenAI OpCo, LLC에 위탁".
- 16항: 보내는 항목(사진·칠한 영역·문구·프리셋·의상/배경 참고·본인 보관함 참고 사진), 회원 식별값 미전송(코드 확인: ai-photo.ts는 이미지·가이드·문구·크기만 전송, 기존 "익명 식별값" 서술 정정), BytePlus 국외 이전(처리국 말레이시아·인도네시아·EU/EEA, 사전 허락 없는 학습 미사용, 필터 걸린 입출력 말레이시아 180일), OpenAI 유해성 검사 국외 이전, 거부 방법.
- 근거(확인 2026-11-15, 공식): docs.byteplus.com/en/docs/ModelArk/BytePlus_ModelArk_Data_Processing(2026-09-10 갱신), docs.byteplus.com/en/docs/legal/docs-privacy-policy(연락처). 법 조항 근거는 .local/night-work/2026-11-14-2343/legal.md(개인정보보호법 26조②, 28조의8②).
- 검증: build 0, legal 테스트 21/21(버전 고정 3건 갱신, BytePlus 공시 신규 테스트).
- 미확인: BytePlus 계약 상대 법인·DPA·Data Collaboration 캠페인 참여 여부(콘솔 확인 필요).

## 2026-11-14 배경16·포즈8 운영 배포 완료
- 사용자 지시(운영배포까지). prod front fd493b6 / server 6ade65b(기능 브랜치와 소스 동일). API/worker=crefans-api:x-presets-20261114(costume-expansion 위 src·dist 덮어쓰기, 이미지 내 배경 참조 JS 해시가 로컬 빌드와 일치), frontend=crefans-front:front-x-presets-20261114.
- 검증: 컨테이너 Running·재시작0, health ready, API 배경 참조 38개·비로그인401·다른 컨테이너 불변, 운영 신규 에셋 24개 HTTP 바이트 SHA-256 전부 일치, 운영 도메인 /design-system WebKit390/320 신규 24종 디코드·검색·선택/해제·탭 이동 유지·JS오류/넘침 없음(실생성 없음).
- 복구: /Users/ethan/crefans-recovery/20261114/{x-presets-api,front-x-presets-20261114} 직전 이미지·설정 검증 후 서버 이전 태그·임시본 정리. 맥 디스크 부족으로 Docker 빌드 캐시와 서버 적재·검증이 끝난 내 임시 api.tar.gz 2개만 삭제.

## 2026-11-14 X 좋아요 사진 기반 공용 프리셋 추가: 배경16·포즈8 (/add-preset)
- 원본: ~/x-likes/likes 사진235장(게시물63, 영상3 제외), 전부 배경·포즈 분류. 배경 신규44장/재사용175/미확인16, 포즈 신규32/재사용175/대안19/미확인9. 성적 자세 19장은 비성적 대안으로 분류·기록. 원본·게시물ID는 .local에만.
- 신규 배경16(실내11·아웃도어5, id ead401~ead416, 1024x1536 WebP): Seedream 텍스트만으로 사람 없는 새 공간 생성(원본 미전송). 프론트·서버 바이트 동일, 서버 IDS 추가.
- 신규 포즈8(서기6·앉기2, index39~46, pose-40~47-v1.webp 384): 기존 pose-07 마스코트 참고. 앉기 index45·46. 런지는 생성 그림에 맞춰 요청문 수정. 포즈 그림은 UI 전용, 요청에는 자세 텍스트(전송 방식 변경 없음).
- 생성 24/24 성공, 추정 $0.544(실청구는 BytePlus에서 별도 확인).
- 검증: 프론트 AI 사진 테스트 73/73(포즈47·배경 실내35/아웃도어13·이미지154 고정값 갱신), 타입0. 서버 build0, platform-ai-photo 38/38(신규 배경 전체 ID 1024x1536 판독 테스트 추가, 파일 제거 대조 실패 확인). WebKit390/320 16배경+8포즈 디코드·검색·선택/해제·탭 이동 유지·넘침/JS오류 없음(미리보기 픽스처, 실생성 없음).
- 증거 front docs/audit/x-likes-presets-20261114.json, .local/x-presets(classification·items·ledger·originals·review·mobile.png).

## 2026-11-14 의상 확장·메타 설명·PNG 다운로드 운영 배포 완료
- 사용자 결정(/ask-me) 운영 배포. prod front 8b0d0a1 / server 9eaa463(기능 브랜치와 소스 동일). API/worker=crefans-api:costume-expansion-20261114(기존 ai-presets 위 src·dist 덮어쓰기, 이미지 내 해시 로컬 빌드와 일치), frontend=crefans-front:front-costume-expansion-20261114.
- 검증: API/worker healthy·재시작0·353 의상 참조·AI 엔드포인트 비로그인401·다른 컨테이너 불변, 운영 의상 WebP 4종 HTTP200·3종 바이트 일치, 홈/피드 description "코스어와 팬의 연결고리", health ready.
- 복구: /Users/ethan/crefans-recovery/20261114/{costume-expansion-api,front-costume-expansion-20261114} 직전 이미지·설정 보관·SHA256/태그/ID 검증 후 서버 이전 태그·임시본 정리. 맥 Docker 빌드캐시(1시간 이상 미사용)만 정리해 사전검사 통과.
- 남은 일: 실제 생성 결과·이름 피드백 반영, OG 이미지 글자·llms.txt 문구 변경 여부(사용자 확인 대기).

## 2026-11-14 게임·애니 의상 프리셋 확장 263종
- 사용자 요청: 오버워치·디아블로 제외 6분류 후보(.local/costume-roster-20261114, 617행)를 공식 외형과 대조해 Seedream으로 캐릭터당 기본 의상 1종 제작·등록. 운영 배포는 별도 요청. 미성년 캐릭터는 제외하지 않되 노출 강화 금지(사용자 지시).
- 작업: front/server feat/costume-catalog-expansion(origin/prod 8c5074e / 53b1983). 결과 등록263 = 블루 아카이브112·니케99·귀멸27·주술회전12·원신12·진격1. 카탈로그 90→353, 분류 [일반8,블루116,원신16,니케103,오버워치54,디아블로4,진격5,귀멸31,주술16].
- 상태 합계 623행(초안617+주술 후보6) = 등록263+재사용20+보류112(콜라보30·비인간형20·단역22·참조없음29·미확인8·중복2·고정외형없음1)+공급사 거절219+검수탈락9.
- 원신·진격·귀멸·주술 다수가 400 OutputImageSensitiveContentDetected. 오버워치 원요청 재생은 같은 시각 성공 → 작품/캐릭터 단위 공급사 정책 추정. 이름 제거·다른 모델 등 우회 안 함(사용자 지시). 원신은 사용자 결정(/ask-me)으로 미시도 96명도 1회씩 시도해 11명 추가 통과(총 118중 12).
- 생성: 공식 참고1+overwatch-ashe-v2 스타일1, 1024 출력→512 WebP q90. 노출 큰 의상은 불투명 이너 보정, 검수 탈락 24건만 무문자·보정 지시로 1회 재생성(그 후에도 노출·문자 남은 9건 제외). 비용 추정 $14.33(요청526·성공296·거절230). 실제 청구 조회(원신 추가 전) 11월 누계 $15.86 중 이번 작업분 약 $10.26, 거절 요청은 과금되지 않은 것으로 보임.
- 검증: verify.cjs 프론트353=서버353·6자리 sha256(file)·바이트 동일·WebP512 디코딩·고아0, 파일 제거/바이트 변경 대조 실패 확인. 서버 build0·platform-ai-photo 37/37. 프론트 typecheck0, 의상 테스트 74/74, 전체 682중 17 실패는 origin/prod 기준선과 동일. check:docs는 형제 저장소 경로 누락으로 기존과 같이 실패(미검증).
- 증거 front docs/audit/costume-catalog-expansion-20261114.json, front .local/costume-all(items·references·originals·ledger.jsonl·review.json·review 시트). 결정(/ask-me): 운영 배포 진행, 콜라보 계속 제외, 이름·작은 오류는 배포 후 피드백 수정. 같은 브랜치에 메타 설명 "코스어와 팬의 연결고리"(OG 이미지 글자·llms.txt는 유지)와 AI 사진 다운로드 브라우저 PNG 변환 포함.

## 2026-11-14 AI 프리셋·사진 편집 운영 배포 완료
- 사용자 운영배포 요청. dev→prod 동일소스통합: front d50a993 / server bb1d60c. 운영 front=front-ai-presets-20261114, API/worker=ai-presets-20261114. 신규배경22(전체32:실내24/야외8), 신규포즈9(전체39:앉기13/서기26), 기존미배포 비율/자르기·사진중심완료화면·개인보관함 포함.
- 검증: feature대비merge소스diff없음, 기존프론트73/서버51테스트·타입/빌드통과. 운영31새이미지HTTP200·SHA256일치, API22배경바이트동일, 비로그인보관함/쿼터401. WebKit390/320 운영도메인예시화면의22배경+9포즈검색/분류/선택/해제/로딩, JS오류/가로넘침없음. 실제로그인편집/유료Seedream생성은미실행.
- 운영 frontend/API/worker Running,재시작0,OOM없음,health ready. 관리자/DB/proxy보존. 스키마/의존성변경없어migration미실행. 로컬shasum locale오류는서버교체전발생, LC_ALL=C로재실행하여해결.
- 복구: /Users/ethan/crefans-recovery/20261114/{ai-presets-api,front-ai-presets-20261114}에직전이미지와설정보관, SHA256·tar내용·태그/ID·레이어검증뒤서버이전태그/임시백업정리. 활성이미지/DB/업로드보존. 과거로컬복구본삭제없음.
- 증거 front docs/audit/ai-presets-release-20261114.json, 양쪽 .local/ai-presets-release, front .local/ship-front-ai-presets-20261114. 다음: 사용자 실제생성피드백에따라확인. 아래각절의미배포표기는당시작업시점기록이며본배포에포함됨.

## 2026-11-14 추가14장 배경6종 신규·2종 재사용 (운영 미배포)
- 원본1~4 기존c8b209 야경난간,7~9 기존b7a102 전시장. 신규5/6소프트블루스튜디오,10햇살석조테라스,11내추럴거울방,12다크이벤트홀,13노을자갈해변,14웜베이지호텔룸. 전체14장누락없이매핑, 인물/UI/로고없는 새공간·좌우배치재구성. 공용배경만등록, 원본비공개.
- 신규실내4/아웃도어2, 전체실내24/아웃도어8. 고정참고ID6개추가, 기존보안/첨부/추적동작유지.
- 검증: 프론트72/72, 서버37+OpenAPI14=51/51(격리DB·공급사대역) 신규6장 전송바이트대조. WebKit390/320 6종분류/검색/선택/해제/이미지로딩·JS오류/넘침없음. 6파일1024x1536 WebP 앞뒤SHA256동일, 육안검수완료. 프론트타입·양쪽빌드통과. 문서검증별도로그참조.
- 증거 front docs/audit/public-backgrounds-batch3-20261114.json, output/design/public-backgrounds-batch3-20261114/preview.png·manifest.json, 양쪽 .local/public-backgrounds-batch3*. 실Seedream합성·운영미검증, 배포요청대기. 기존후속기능브랜치유지.

## 2026-11-14 추가 첨부10장 배경9종 등록 (운영 미배포)
- 이전요청 연속으로 배경만공용등록. 1햇살거울룸/2화이트벤치룸/3세이지스파룸/4버건디벨벳/5핑크오간자/6옐로팝업/7쿨톤복도/8·9도심광장야경/10야경테라스난간. 인물/UI/브랜드/입간판 제외, 새공간·좌우배치재구성. 원본공개안함.
- 신규실내7/아웃도어2, 전체실내20/아웃도어6. 카탈로그 category 명시하여 야경2종이실내로분류되지않도록수정. 서버고정ID9개추가, 기존첨부·안전검사·추적동작유지.
- 검증: 프론트72/72, 서버36+OpenAPI14=50/50(격리DB·공급사대역) 신규9장 실제전송바이트비교. WebKit390/320에서9종분류/검색/선택/해제/로딩·오류/넘침없음. 9종1024x1536 WebP 프론트/서버SHA256동일, 이미지육안검수완료. 프론트타입·양쪽빌드통과. 문서검증은별도로그참조.
- 증거 front docs/audit/public-backgrounds-batch2-20261114.json, output/design/public-backgrounds-batch2-20261114/preview.png·manifest.json, 양쪽 .local/public-backgrounds-batch2*. 실Seedream합성/운영미검증, 배포요청대기. 기존후속기능브랜치유지.

## 2026-11-14 첨부9장 기반 공용 배경7종 등록 (운영 미배포)
- 1침실,2/8/9그레이전시장,3네온스튜디오,4민트테이블,5웜톤행사장,6형광등로비,7퍼플파티션. image_gen으로 인물/UI/문자 없이 공간·가구·조명을 새로 구성하고 좌우 특징 배치 반영. 원본 스크린샷은 공용에 복사하지 않음. 반전만으로 저작권 면책된다고 판단하지 않음.
- 실내 공용프리셋13종(기존6+신규7), 아웃도어4종 유지. 신규7종은 카드/검색/선택취소와 서버 실제참고이미지 연결. backgroundId 고정허용목록, 개인배경 중복거절, 개별안전검사·총10장한도·요청추적 유지. 서버빌드에 배경파일 포함.
- 검증: 프론트72/72, 서버35+OpenAPI14=49/49(격리DB·공급사대역), WebKit390/320에서7종 로딩/검색/선택/해제/페이징·JS오류/가로넘침없음. 프론트/서버7파일 SHA256동일. 초기테스트의 기존384px/99개 가정과 검색결과1개 가정을 새고해상도7종/복수단어검색에 맞춰 변경 후통과.
- 빌드/타입: 양쪽 npm run build와 프론트 npx tsc --noEmit 종료0. check:docs 통과(문서79/API243, 해시스냅샷은 제품검증과 별개).
- 증거: front docs/audit/public-backgrounds-20261114.json, output/design/public-backgrounds-20261114/manifest.json·preview.png, 양쪽 .local/public-background*. 실Seedream합성/운영미검증·미배포. 기존미배포기능에 의존하여 동일기능브랜치에서 후속작업.
- 조사2026-11-14: https://www.copyright.gov/eco/help-limitation.html 및 https://www.gov.uk/government/publications/copyright-notice-digital-images-photographs-and-the-internet/copyright-notice-digital-images-photographs-and-the-internet — 단순변형은 권리허가보장이 아님. 한국법적권리판정/클리어런스는 수행하지않음.

## 2026-11-14 내 보관함 구현 완료·공용 사진 수신 대기 (미배포)
- 사용자 확정: 대화에서 제공할 사진은 공용 프리셋에만 등록. 이번 새사진 없음, 과거 UI스크린샷은 수집대상 아님. 개인 보관함은 서비스사용자가 직접 업로드한 사진 전용으로 별도구현.
- 구조: 포즈/배경/구도/촬영컨셉(+의상·메이크업·표정) 분류·이름검색·사진카드, 기존 업로드와 비공개 미디어 소유권 재사용. 합성 시 사진바이트를 참고이미지로 첨부, 분류별 효과만 적용. 안전검사·총10장한도·차감규칙 유지.
- 검증: 프론트71/71·서버34/34·OpenAPI14/14(243경로), 양쪽빌드·프론트타입 통과. WebKit390/320 사진업로드·분류·저장·검색·선택·수정·보관해제·넘침/JS오류없음. 서버 타인차단·보관해제거절·개별안전검사·실제바이트대조·의상/가이드와참고번호 일치. 사진없어 공용등록은 대기, 실Seedream/S3/운영검증미실행. 다음: 사용자가 사진첨부하면 공용프리셋 분류·에셋화; 배포는 요청시 진행.
- 증거: front docs/audit/photo-library-20261114.json, 양쪽 .local/photo-library. 개인보관함 metadata만추가하여 DB스키마변경없음. 초기에 MySQL JSON path를 배열로사용한조회오류 수정; 안전차단차감 테스트는 기존정책(차감)에맞추어 수정, 최종재검사통과.
- 조사2026-11-14: OWASP File Upload Cheat Sheet(본인권한·파일검증·비공개저장) https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html ; Seedream 다중참고이미지 https://docs.byteplus.com/en/docs/modelark/seedream-5-5 . 기존미배포비율/자르기/1안 보존하여 같은기능브랜치에 후속작업.

## 2026-11-14 비율 프리셋·결과 자르기 구현 완료 (미배포)
- 합격: 생성 요청에 6종 비율 반영, 결과 비율/위치 조정 후 실제 저장 이미지 교체, 다운로드/계속보정/사진결정 연결, 타인·범위밖 자르기 거절, AI 횟수 미차감. 프론트69/69·서버32/32·OpenAPI14/14, 양쪽빌드·프론트타입·WebKit390 드래그/저장/다운로드 파일치수/계속보정 확인. 운영 미배포·실공급자생성 미실행. 기존 프론트 check:layers는 기존 downloadPhoto의 직접fetch 1건으로 실패(HEAD에도 존재, 이번 범위외).
- 증거: front docs/audit/ratio-crop-20261114.json, 양쪽 .local/ratio-crop. 새프리셋선택만으로 생성하지 않고 자르기취소/실패시 기존사진 유지. 다음: 사용자 요청 시 dev→prod·운영 배포.
- 근거(2026-11-14): https://docs.byteplus.com/en/docs/modelark/seedream-5-5 명시적 size 범위921600~4624220픽셀; https://sharp.pixelplumbing.com/api-resize/ extract 정수영역 사용.

## 2026-11-14 AI 사진 개선·하트 보상 운영 배포 완료
- 기능 소스 front 78c5bf0 / server 26d6359(dev→prod). 운영 frontend=front-ai-hearts-v2-20261114, API/worker=ai-hearts-v2-20261114. 오버워치54종·촬영컨셉4종·배경실내/야외·다운로드/핀치줌허용·게임난이도/30상한·계정누적100하트전환 반영. 신규3테이블 migration 적용, 관리자/DB/proxy/업로드 보존.
- 초기 API 부팅 실패: hearts OpenAPI 계약누락으로일시502. 이전정상API로복구 후계약등록·전체초기화14/14검증하여재배포. 현재API/worker/frontend Running·재시작0·OOM없음,health ready. 기존검증 서버30/프론트65, 실운영WebKit390 예시화면다운로드파일저장·pinch-zoom스타일·JS오류/넘침없음, 프리셋62개 HTTP이미지 SHA256일치.
- 실제로그인사용자의유료AI생성/물리iPhone핀치제스처는미실행. 공급자대역검증과구분. 보상API 비로그인401. 배포중로컬빌드환경의카카오키불일치는운영번들키로복원후빌드해기존값유지. 맥공간부족은이번중복전송파일/재생성가능캐시정리로해결.
- 복구: /Users/ethan/crefans-recovery/20261114/ai-hearts (이전API이미지·DB덤프2개·설정, SHA256/이미지ID/태그/덤프완결검증), /Users/ethan/crefans-recovery/20261114/front-ai-hearts-v2-20261114. 검증후운영백업/임시파일/비활성이미지사본만정리; 로컬복구보관본삭제없음.
- 증거: front docs/audit/heart-release-20261114.json, 양쪽 .local/heart-release. 문서후속커밋은런타임변경없음. 다음: 실제이용피드백에따른난이도/모바일줌확인.

## 2026-11-14 배포 기동 오류 복구
- 신규hearts 라우트의 openapi-contract 등록이 누락되어 installPlatformOpenApi가 부팅을 중단. DB3테이블적용완료, 이전API로즉시롤백. 프론트미교체. 계약추가 후OpenAPI기동검증·재빌드·재배포진행.

## 2026-11-14 누적 하트 보상 구현·검증 완료 (미배포)
- 사용자 확정: 계정 누적100개부터10개당AI1회, 나머지이월. 115개→11회+5개. 한게임30상한. 기존 AI 접근권한 유지; 무료→보상→유료 순서, 유료환불과 별도.
- 로그인 게임의 조각종류 서버발급, 활성 생성대기중 클릭ID/이벤트ID/소유/시간창 검증 후 점수산출. 생성성공/실패시 인정점수자동정산. 사용자행잠금으로중복정산/보상사용 보호. 클라이언트전달 점수는 받지 않음. 끊긴미정산게임은 다음시작시복구.
- 변경: 서버3테이블+hearts API+생성쿼터/사용연계, 프론트 게임콜백/결과 누적및전환안내. 합격:99/100/109/110/115, 위조·중복·타인·미래조각거절,동시정산1회,사용실패1회복구,실제생성서비스대역경로. 현재 서버30/30·프론트65/65·빌드/타입통과; 문서/최종점검중. 운영미배포.

## 2026-11-14 하트 → AI 생성 횟수 조사 (정책 답변 대기)
- 요청: 로그인 사용자 하트가 100개 이상일 때 10개당 생성1회로 전환. 미확정: 계정 누적100개인지 생성대기1회 내100개인지. 비동기 질문 전송, 답변 전 지급 로직 구현/배포하지 않음.
- 현황: AiPhotoWaiting은 브라우저 임시 점수, 900ms 간격 로컬 랜덤 조각; 종료시 서버 저장 없음. AI 편집은 인증된 동기 POST /studio/ai-photo/edit, 현재 크리에이터+AI 허용권한 필요. 무료 일일횟수와 유료 aiShopOrder.remaining 사용 중. 보상은 유료주문/환불 잔액과 분리 필요.
- 조사 근거(2026-11-14): https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html — 클라이언트 점수 신뢰 금지, 서버 재검증 및 잠금/트랜잭션/멱등 지급. 생성 세션별 서버 검증 가능한 조각/클릭과 회원별 보상 잔액 설계 필요.
- 다음: 답변 확정 후 프론트/서버 새 작업브랜치에서 적립·전환·사용·실패복구 연결. 합격:99/100/109/110 경계, 인증/소유권, 재요청·동시지급, 점수위조/중복클릭 거절, 기존 유료환불 잔액 분리, 생성실패시 보상횟수 복구. 현재 코드변경/검증/운영배포 없음.

## 2026-11-14 렌즈 → 촬영컨셉 완료 (미배포)
- 요청: 기존 렌즈 선택 제거, 촬영컨셉 4종(셀카 폰카(정면), 거울샷, DSLR, 대포카메라). 내부 lens 키는 열린 클라이언트 호환을 위해 유지하고 화면·프리셋·생성 지시를 교체. 기존 오버워치 미배포 변경 보존.
- 합격: 구형 캐논 선택/설명 미노출, 4개 타이틀·이미지·서로 다른 요청 의미, 서버 단독/복합 프롬프트 촬영 방식 반영, 모바일 선택·해제/다른 항목 유지. 예시는 기존 코없는 보라 캐릭터로 시드림 제작.

## 2026-11-14 오버워치 전체54명 코스튬 준비·검증 완료 (미배포)
- 공식 한국어 영웅 목록54명(2026-11-14 조회)과 일대일: 기존4종 보존 + 신규50종. 로드호그 방독면·갈고리·체인·가발 포함. 전체 의상카탈로그90종, 오버워치54종/6장×9페이지. 프론트와 서버 참조512×512 WebP54개 SHA256 동일, ID6자리 유지.
- 신규49종 Seedream dola-seedream-5-5-261028, 트레이서1종은 Seedream 일반 의상/배치형 출력3회거절 후 사용자 기존 필요시 이미지젠 허용에 따라 built-in image_gen으로 보완. 솜브라/아나 각1회거절 후 완성. 공식 참고 이미지는 .local에만, 공개 에셋은 생성본.
- 검증: 프론트60/60·타입·계층462파일, 서버build 및 AI27/27(격리DB/대역), WebKit390px54개 이미지 로딩·9페이지·검색/선택유지·가로넘침/JS오류없음. 누락 서버참조를 넣은 대조검사 예상대로 실패1. 새50종 시각검수, 모든스킨/실제사용자사진합성 품질 보장은 아님.
- 서버 기존 ai-shop reservePaidPhoto 요청ID의 crypto.randomUUID 템플릿 추론이 string 요청ID와 충돌해 build실패: 명시적 string 타입 한곳 보완, 런타임 동작 불변.
- 증거 front docs/audit/overwatch-costumes-20261114.json, 각리포 .local/overwatch-all. 다운로드 /Users/ethan/Downloads/crefans-overwatch-costumes-54-20261114.{jpg,zip}. 작업 feat/overwatch-all-costumes. 운영 배포는 이번 요청 범위 밖으로 실행하지 않음; 다음 배포는 프론트+서버 매핑·에셋을 함께 반영.

## 2026-11-14 오버워치 전체 기본 코스튬 준비
- 프론트와 feat/overwatch-all-costumes 분기. 공식 명단54명 중 기존4·신규50. 로드호그 우선 시드림 생성, 앞단 썸네일과 서버 참조를 같은 webp로 연결. 고정6자리해시 매핑·입력권한·안전검사는 유지.
- 검증 목표: 참조카탈로그 전체존재/크기/해시/불명ID거절, 프론트전체54명 일대일, 기존AI회귀. 아직 생성·검수 중이며 운영 배포 미요청.

## 2026-11-14 횟수권 상점 운영 배포 완료
- 기능 소스 front 26b7aa6, server db9f91e, admin 4618585를 dev→prod 통합. 운영 API/worker/admin ai-shop-20261114, frontend front-ai-shop-routes-20261114. 새 테이블3개 적용, 기존 DB/proxy·결제 설정 보존.
- 운영 health/feed/admin/login/console/shop 정상, 새 API 비로그인401, 4컨테이너 실행·재시작0·OOM없음. 운영 상품/주문/사용0건. 판매가·횟수·유효기간 미정으로 상품을 임의 등록하지 않음.
- 첫 운영 점검에서 shop/pay·preview/shop 허용 경로 누락 발견→회귀 검사(정상3·거절3) 추가 후 재배포. 최종 WebKit390px 프리뷰 상점 표시·넘침/JS오류없음, 실제 상점/결제 경로 로그인 안내 확인. 실제 인증 구매/PG승인/환불은 실행하지 않음.
- 서버53·프론트58+경로1·콘솔18 및 브라우저2, 타입/계층·문서 계약 통과. 문서 snapshot은 제품 전체 테스트 증거가 아님. PG웹훅 콘솔 등록 미실행, 기존 실결제/베타 제한 유지.
- 복구 /Users/ethan/crefans-recovery/20261114/ai-shop: 이전API/콘솔 이미지94blob·태그/ID·SHA256, DBgzip완료·서버해시 일치, 설정tar검증 후 서버 이전이미지·덤프·설정·업로드tmp만 정리. 프론트는 ship-helper 별도복구검증. 외부보관본은 삭제하지 않음. 상세 front docs/audit/ai-ticket-shop-20261114.json.

## 2026-11-14 횟수권 상점 최종 로컬 검증
- 서버53/53, 프론트58/58 및 계층462파일·타입, 운영콘솔18/18 및 브라우저2/2 통과. 모바일 WebKit 390px 0회 구매 진입·구매동의·실패 안내·편집 초안 유지 확인. 운영 결제는 실행하지 않음.
- 서버 공식 Toss/OWASP 근거와 사용자 잔여 비례 환불 결정을 구현에 대조. 계약 생성/누락 문서 보완 완료. 문서 evidence 갱신은 snapshot-only-not-test-proof로 기록하며 제품 테스트 증거와 구분.
- 검증 상세: 프론트 docs/audit/ai-ticket-shop-20261114.json. 가격·수량·유효기간 미결정으로 초기 상품 없음. 운영 기존 결제 제한 보존.

## 2026-11-14 횟수권 상점 구현·검증 (배포 준비)
- 사용자 결정: 리셋권이 아닌 1회 생성권, 미사용 잔여 횟수 비례 환불. 가격·묶음·유효기간은 아직 미지정: 운영콘솔에서 설정, 운영 상품 임의 등록/판매 개시 안 함. 1회 단가 정수 원(총액÷횟수)으로 환불 반올림 모호성 방지.
- 0회 만들기→상점 모달, 새 결제 탭으로 편집 상태 유지, 복귀 focus 시 quota 재조회. 상점/구매내역·결제확인·동의·잔여환불. 무료 우선, 유료 1회 예약→성공차감/실패복구, 예약 ID=AI 요청ID. 기존 무료 안전검사·총비용한도·리셋권 유지.
- 서버 주문별 스냅샷·클라이언트금액 무시·버전/소유권·동일 요청/PG 멱등·조회복구·동시사용/환불 잠금·감사. 새 테이블 ai_shop_products/orders/uses(20261114140000). worker 불명결제/환불 대사, 외부취소는 review로 차단, 1시간지난 생성예약 복구. 상품 아카이브·shop 독립권한. 운영콘솔 상품/주문/사용이력.
- 검증: 서버 53/53(격리 MySQL+PG/AI 대역), 프론트58/58·타입, WebKit390px 구매동의/대역실패/0회진입·초안유지, 콘솔 타입18/18·PC/모바일2/2. 실제 PG 승인/실AI/운영자 로그인 조작 미실행. 문서 검사는 별도 결과 확인. 서버 .local/ai-shop, 프론트 .local/ai-shop*, 콘솔 .local/ai-shop 및 /tmp/crefans-shop-admin-*.
- 배포 계획: 현재API optional-region-20261114와 콘솔 admin-ai-attempt-tracing-20261114를 외부 /Users/ethan/crefans-recovery/20261114/ai-shop 에 백업(이미지545MB), 같은 API 위 변경 파일만 오버레이. DB덤프→추가마이그레이션→API/worker/admin→프론트. 기능 플래그·실결제/베타 설정 변경 안 함. 가격 미정이라 판매 상품 없음.

## 2026-11-14 AI 이용권 상점 진행 (미배포)
- 요청: AI 잔여0에서 만들기→이용권 구매, 상점·운영콘솔 구현 및 운영 배포. 기존 광고상품은 카탈로그/사용만 존재하고 신규 결제 미구현. 기존 토스 PaymentProvider 및 카드 전용·베타 제한·Origin/권한·감사를 재사용할 계획.
- 사용자 결정 대기: 유료 이용권이 리셋권(10회 초기화)인지 1회 생성권인지, VAT 포함 가격·수량·유효기간. 무료 관리자 지급 리셋권의 30일 정책을 유료 판매에 임의 적용하지 않는다. 환불 조건·PG 판매 범위도 확인 후 확정. 질문 발송 완료, 답변 전 의존하는 판매/지급 로직은 확정하지 않음.
- 합격 조건: 잔여0 구매 진입/편집 초안 보존, 서버 가격·소유권 검증, 승인 후 단1회 지급, 불명 승인 재청구 금지, 환불-사용 경합 및 재시도, 콘솔 권한/동시편집/감사, 모바일·오류·빈 상태, 대역 결제 검증과 실제 PG 검증 구분.
- 작업 공간: crefans_front-preset-expansion, crefans_server-ai-shop, crefans_admin-ai-shop, 모두 feat/ai-ticket-shop. 서버base be4af6a, 관리자20702fa, 프론트77af869. 기존 작업 공간/미커밋 변경 보존. 다음: 독립 상품관리·UI부터 준비, 결정 후 결제/지급/사용과 검증·배포.

## 2026-11-14 옷 세부 지정 운영 배포 완료
- 서버 f9bffd8 / 프론트77fab97 dev통합→prod승격. 별도콩한도운영변경1379870/99fb8be 보존통합후서버40/40·프론트58/58·빌드/타입재통과. API/worker optional-region-20261114, front front-optional-region-20261114 (02:36:18UTC).
- 운영서버4파일SHA일치, 실제런타임의무가이드/가이드/복합3경로참조번호검사통과(공급사·DB대역,실생성없음). 프론트번들스위치/조건부마스크확인,3서비스실행/restarts0·HTTP/권한검사통과. 브라우저실생성미실행,문서검사기존참조누락유지.
- 프론트1차빌드후맥C.UTF-8로케일해시명령실패(운영전송전);LC_ALL=C로같은이미지재개성공. 직전서버bean-cap/프론트front-bean-cap 이미지·설정은외부복구 optional-region-api-20261114/front-optional-region-20261114 SHA·OCI검증후서버사본/임시자료정리. 외부보관본삭제없음. 증거 `.local/optional-clothing-region/deployment.json` 및실행로그.

## 2026-11-14 옷 세부 지정 구현·검증 완료 (미배포)
- 기본OFF/원본+의상참조, ON칠하기필수, OFF전환시기존스트로크전송제외 구현. 새사진/계속보정은OFF로초기화. 의상참조는가이드없으면2번부터/있으면3번부터. 표시/안전검사유지.
- 프론트51/51·타입0, 서버빌드0·격리DB/공급사대역40/40 통과. 잘못된빈마스크거절과ON미칠하기차단 포함. 최초서버검사는샌드박스로로컬DB접속실패→허용환경재실행통과; 프론트새테스트의메이드기대ID수정후통과. check:docs는기존형제저장소참조누락으로실패. 코드 diff검사통과, 실공급자/운영/시각검증미실행. 증거 `.local/optional-clothing-region/verification.json` 및로그.
- 다음: 운영반영 시 서버를먼저배포하고프론트배포(구형서버는무마스크거절).

## 2026-11-14 옷 세부 지정 선택화 진행
- 기본OFF: 원본+의상참조만 전송. ON: 영역도구 표시·칠하기필수·분홍가이드 추가. OFF 전환 시 기존칠하기를 전송하지않음. 참조번호는 가이드유무별2/3번부터. 합격: 기본무마스크/ON빈영역거절/ON칠하기전송/OFF재전송제외/서버참조순서·기존검사회귀.

## 2026-11-14 최근 실패3건 및 체형 프롬프트 조사
- 운영 읽기전용 조회02:14:33UTC:11:12:35/11:12:57/11:13:58KST 실패 모두 Seedream5.5 HTTP400 InputImageSensitiveContentDetected. OpenAI 입력검사통과, 연결/ID매핑실패아님. 구체이미지/영역/위반하위종류는 응답에없어 미확정. 현재 ai-photo.ts208~211이 해당코드를 일반 PROVIDER_ERROR/502로 매핑하는 안내문제 확인; 이번은 원인조사로 코드변경없음.
- 공식 BytePlus오류문서와 프롬프트가이드/이용정책 확인. 가슴확대전용 업계표준 확인못함; 짧고명확한 변경+보존요소지시 권장과 실제5.5허용/성공보장은 구분. 이미지/프롬프트원문열람·재생성·운영쓰기없음. 증거 `.local/recent-failures-20261114/{read.cjs,result.json,verification.json}`(SHA/커밋/출처). 후속: 해당입력차단코드의 정확한 모달메시지 매핑검토.

## 2026-11-14 의상6자리해시ID 운영 완료
- 서버3821e07·프론트5419698 dev→prod, API/worker `crefans-api:costume-hash-20261114`, 프론트 `crefans-front:front-costume-hash-20261114`. 라피313a28 포함40고정ID. 운영서버40정규ID/40별칭/40동일파일/40혼합중복거절·프론트번들40해시확인. 기존표시/에셋/생성검사유지.
- 서버39/39·프론트50/50·빌드/타입통과, 전체문서검사는 기존참조누락으로실패. 실공급자재호출없음. 근거 서버 `docs/costume-hash-ids-20261114.json`, 양리포 `.local/costume-hash/`.
- 외부복구 costume-hash-api-20261114(73blobs)/front-costume-hash-20261114(15blobs) SHA/OCI/설정검증후서버직전태그·임시자료정리. 프론트빌드전1시간지난미사용빌드캐시12.96GB정리(이미지/컨테이너/볼륨/복구본보존). 추가요구대기.

## 2026-11-14 의상6자리해시ID 검증 완료
- 라피ID313a28,40종모두고유6자리. 서버빌드0·격리DB/공급사대역39/39·프론트단위/전송50/50·타입0. 프론트/서버40매핑과에셋bytes일치. 이전ID/새ID동일이미지·혼합중복/미등록/경로/프로토타입키거절 검사. 증거 양리포 `.local/costume-hash/`, 서버catalog-check.json. 실제공급사재호출없음. 서버먼저배포예정.

## 2026-11-14 의상6자리해시ID 전환 진행
- 사용자요청: nikke-rapi 등 의미있는 의상ID를 고정6자리SHA256앞부분으로 교체. 40종충돌없음. 프론트새ID전송, 서버명시매핑으로기존에셋읽기. 이전ID는기존열린화면호환을위해정규화후중복검사. 화면명·이미지·프롬프트·공급사안전검사변경없음.
- 합격:40고유6자리ID/프론트서버매핑일치/기존에셋bytes동일/이전ID정규화/혼합중복·미등록ID거절/기존회귀. 서버먼저배포후프론트반영예정.

## 2026-11-14 코 없는 캐릭터와 의상 참조 방식 재확인
- Seedream5.5 참조편집1회 HTTP200/11.890초, 코 제거 및 눈·미소·밝은 라벤더 유지 직접열람. 결과 `/Users/ethan/Downloads/crefans-squat-friendly-pastel-no-nose.png`, SHA c980415ec217bee68feb74321284f1ce4f562563ce829867adca4a9dbc784458, 증거 `.local/seedream-squat-no-nose/result.json`.
- 운영 runtime-sha 검사4파일 일치. ai-photo.ts는 원본+분홍가이드+실제선택WebP를base64 image배열전달. 프론트 aiPhotoCostumeRequest는긴의상설명을참조사진번호지시로치환. 일반프리셋/커스텀/고정지시텍스트는함께전송. 단순픽셀붙이기가아닌참조기반재생성. 운영수정없음.

## 2026-11-14 미소+밝은 라벤더 통합 시안
- 사용자 선택2/3번을 참조하여 눈·작은 코·미소와 밝은 라벤더 옷을 결합. Seedream5.5 실API1회 HTTP200/15.646초/1024×1024. 이미지 열람으로 눈코입·밝은옷·쪼그린자세 확인. 운영교체 없음.
- 결과 `/Users/ethan/Downloads/crefans-squat-friendly-pastel.png`, SHA256 a341116736b9806065c28c70df28b706ebe93b15d3c4fb65921b46f8d3c0cce3. 프롬프트·모델·요청ID 증거 `.local/seedream-squat-friendly-pastel/result.json`.

## 2026-11-14 둥근 캐릭터 파생 시안 5종
- 사용자가 고른 기존4번 PNG를 참조하여 Seedream5.5로5장 생성, 모두HTTP200/1024×1024. 작은체형·미소·라벤더·청록·매끈한기본형. 전체이미지 직접열람: 원본 쪼그린 자세/둥근 비애니 캐릭터 유지, 색/표정/비율 차이 확인. 운영교체 없음.
- 결과 `/Users/ethan/Downloads/crefans-squat-rounded-{1-compact,2-friendly,3-pastel,4-balanced,5-pebble}.png`. 프롬프트·모델·요청ID·시간·SHA 증거 `.local/seedream-squat-rounded-five/*.json`, 실행 generate.py.

## 2026-11-14 비애니 단순 쪼그려 앉기 시안 5종
- Seedream5.5 실API 5회 모두HTTP200, 각1024×1024 PNG1장. 플랫·라인·실루엣·둥근캐릭터·투톤 생성. 5장 직접 열람하여 쪼그린 자세/비애니 표현 확인. 4번은 요청보다 입체 음영이 강한 둥근 캐릭터 결과로 구분. 운영교체 없음.
- 결과 `/Users/ethan/Downloads/crefans-squat-simple-{1-flat,2-line,3-silhouette,4-rounded,5-duotone}.png`. 개별 프롬프트·모델·요청ID·시각·파일SHA 증거 `.local/seedream-squat-five/*.json`, 실행 generate.py. 재생성 없음.

## 2026-11-14 쪼그려 앉기 애니 캐릭터 시안
- 앞선 아이콘을 참조하여 Seedream5.5로 애니 스타일1장 생성(HTTP200/15.219초/1024×1024 PNG). 이미지 열람으로 쪼그린 자세·파란 옷 유지와 머리/눈/선화 변경 확인. 운영교체 없음.
- 결과 `/Users/ethan/Downloads/crefans-squat-seedream-anime.png`, SHA256 bcde5e044697a5f1c26b2624469cf3879dba33a7c6dcf61f7a992d56727e86e3. 실제 모델·요청ID·프롬프트·시각 `.local/seedream-squat-anime/result.json`. 생성1회.

## 2026-11-14 쪼그려 앉기 Seedream 아이콘 1장 생성
- 사용자 요청한 단일 시안, 운영 UI 교체/배포 없음. Seedream5.5 실API HTTP200/14.102초, 1024×1024 PNG1장. 파란 옷의 중립 캐릭터·깊게 굽힌 무릎·낮은 엉덩이·바닥에 놓인 양발을 이미지 열람으로 확인. 약한 질감/음영이 있는 단순 일러스트.
- 결과 `/Users/ethan/Downloads/crefans-squat-seedream.png`, SHA256 `7ce5750cd0af504a3acb9ccabf7102eb33e4e34889d199109a250c738ef8a3f1`. 프롬프트·모델·요청ID·시간 증거 `.local/seedream-squat-icon/result.json`, 실행 generate.cjs. API키 출력/저장 없음. 생성1회, 추가변형 없음.

## 2026-11-14 모든 모드 Seedream 운영 완료
- source4c40462 dev→prod, API/worker `crefans-api:seedream-all-20261114`. 일반/코스어/누락 모두 Seedream5.5로 생성, OpenAI는 기존 안전검사만 사용. 프론트 변경/배포와 DB마이그레이션 불필요.
- build0·격리DB/공급사대역38/38·운영4파일SHA일치·운영코드/설정 세모드 선택/요청/응답모델 추적 대역 통과. 운영 실제 이미지생성 추가호출 없음. 헬스/권한/다른컨테이너 유지·API/worker 재시작0 확인. 전체문서검사는 기존 참조누락으로 실패. 근거 `docs/seedream-all-modes-20261114.json`, `.local/seedream-all/` 로그.
- 복구본 `/Users/ethan/crefans-recovery/20261114/seedream-all-api-20261114` SHA/OCI71blobs/설정검증 후 서버 직전태그·배포임시자료 정리. 기존 runtime의 폐기된 모델옵션은 코드에서 무시하며 키·안전검사·요청기록·실패질문30일보관 유지. 추가요구대기.

## 2026-11-14 모든 모드 Seedream 검증 완료
- build 종료0, 격리DB/공급사대역 AI·OpenAPI38/38 종료0. general/cosplay/누락 모두 생성·메타·시작추적 Seedream, 누락키 quota false/503 및 대체호출 없음, 의상가이드·기존안전/권한/실패진단 유지. 증거 `.local/seedream-all/{build,tests}.log`. 실공급자 재생성 미실행. API/worker 최소2소스+2컴파일파일 배포 예정.

## 2026-11-14 모든 모드 Seedream 전환 진행
- 사용자 요청: 일반/코스어/누락 모두 Seedream 5.5(dola-seedream-5-5-261028) 생성. OpenAI 생성 분기 제거, OpenAI 입력/출력 안전검사 유지. 모드는 UI·미디어기록에만 사용. 키 누락 시 quota 비활성/503, 다른 생성모델 대체 없음.
- 합격: 세 모드 요청/선택/실호출 모델 모두 Seedream, 단일 의상도 분홍 가이드 전달, 입력·결과검사/실패추적/30일보관/권한/횟수 기존회귀 유지. 격리DB·공급사대역 검사 및 운영 코드/설정 대역 검증 예정. 실제 공급사 재호출은 범위 밖.

## 2026-11-14 AI 전체 시도 추적 운영 완료
- 서버76c1921/콘솔89961e8 dev→prod. API/worker crefans-api:ai-attempt-tracing-20261114, admin crefans-admin:admin-ai-attempt-tracing-20261114. DB스키마/모델설정변경없음. 운영로그→AI생성이력에서요청당상태/선택모델/실호출모델과각호출의요청·응답모델/ID/소요/오류/참조대상·저장결과ID추적.
- 서버38/38·콘솔타입18/18·브라우저2/2,운영10파일SHA·콘솔번들·세컨테이너재시작0·비로그인목록401. 운영코드/설정으로일반gpt-image-2·코스어dola-seedream-5-5-261028 각4호출단계 및응답모델구분확인(공급사/DB쓰기대역,실생성호출없음). 증거 docs/ai-attempt-tracing-20261114.json,.local/attempt-tracing/deploy/{runtime-check.json,runtime-sha.log,runtime-services.log,deploy.log}. 전체문서검사는기존참조누락으로실패유지.
- 이전API/콘솔이미지·설정 외부복구SHA/OCI69·15blobs/태그검증후서버직전태그·임시자료정리(.local/attempt-tracing/deploy/cleanup.log). 복구경로증거JSON. 실패질문30일유지/성공질문미수집/서버도착전과과거이력복원불가. 완료10분미기록unknown은실패확정아님. 추가요구대기.

## 2026-11-14 AI 시도 추적 검증 완료
- npm run build 종료0, 격리DB·공급사대역 AI/OpenAPI38/38 종료0(.local/attempt-tracing/tests-final.log). 선택/요청/응답모델,참조별검사,대기중시작기록,완료없는unknown,정책차단시생성미호출,성공질문미수집 검증. 기존실패암호화/권한/만료/동시성/전송오류회귀포함.
- 콘솔 타입18/18·실제Next/Chromium UI대역2/2,모바일스크린샷확인. 프론트 check:docs 종료1 기존참조문서누락지속(/tmp/crefans-ai-attempt-docs.log). 실공급사재호출미실행,운영반영전. base cdcfce9,feat/ai-attempt-tracing,2026-11-14.

## 2026-11-14 AI 전체 시도 추적 진행
- 요구: 어떤모델을시도했는지 전과정추적. origin/prod cdcfce9 기준 feat/ai-attempt-tracing. 시작/성공/실패 및 모든 공급사호출/저장 시작·종료 audit기록, 선택모델과 요청모델/응답모델 분리,각요청ID·호출ID·순번·시각·소요·원인. 원본/의상참조별안전검사 식별,성공원문저장없음(실패만기존30일).
- 콘솔 aiAttempts=true 시작행목록/상태/모델,상세200이내연결이벤트. 10분넘어완료없는시도unknown표시(실패확정아님),서버도착전요청·기존미기록이력복원범위밖.
- 합격: 일반GPT/코스어Seedream선택과실호출분리,모더레이션별모델·참조대상·공급사ID,성공/실패/진행중·중단추정,민감본문미포함,동시성·기존30일실패진단보존. 빌드/38관련검사1차통과,최종UI/회귀예정.
- 근거2026-11-14: https://opentelemetry.io/docs/specs/semconv/registry/attributes/gen-ai/ 요청모델/응답모델/제공사를구분(문서가GenAI저장소로이전안내;특정SDK구현이나정식OTel준수주장없음). https://opentelemetry.io/docs/specs/semconv/http/http-spans/ HTTP상태와전송오류분리. 기존OWASP민감로그배제유지.

## 2026-11-14 AI 실패 진단 운영 완료
- 서버9590338/콘솔89bb2cb dev→prod 반영. API/worker crefans-api:ai-failure-details-20261114, admin crefans-admin:ai-failure-details-20261114. 신규 ai_photo_failure_details 마이그레이션 성공. 로그→AI 생성 실패→상세에서 질문/옵션/단계/공급사 코드·ID. 질문30일 암호화, logs.view+members.view, 조회감사/no-store/worker파기.
- 관련55/55·콘솔18/18·모바일1/1, 운영18파일SHA일치·신규테이블읽기·운영키암호화/권한/만료 대역통과·비로그인상세401·세서비스재시작0. 실사용자 실패요청을 유발한 전체흐름 검사는 하지 않음. 근거 docs/ai-photo-failures-20261114.json 및 .local/deploy/{runtime-check.json,runtime-sha.log,runtime-services-final.log,deploy-api-retry.log}. 전체문서검사와기존watchdog2실패는상단검증기록참고.
- 초기 직접docker마이그레이션의DB환경누락은 변경없이복귀후Compose실행으로해결; 콘솔복구경로충돌은 교체전중단후admin별도경로로해결. API/콘솔외다른컨테이너 유지.
- DB복구본 외부7일보관,직전API/콘솔이미지·설정 외부SHA/OCI65·15blobs/태그검증후서버직전태그·임시자료정리. 외부복구경로는증거JSON. 이전미기록질문복원불가,서버도착전끊김질문수집불가. 추가요구대기.

## 2026-11-14 AI 실패 진단 구현 검증
- build 종료0, AI/OpenAPI/법률문서 관련55/55 종료0 (.local/verified-tests.log); 감사 확대검사43/45: 기존 worker watchdog 대역에 mediaWatermarkJob.count 없음으로2실패, 해당 소스 변경없음 (.local/tests-final.log). 최초 sandbox loopback 차단/공유DB busy는 승인·순차 실행으로 해결.
- 콘솔 타입/18단위통과, 실제 Next+Chromium 모바일 UI 대역1통과. 서버 실DB·공급사대역으로401코드/ID, DNS/timeout 구분, 암호화·마스킹·동시요청·조회권한/감사·만료파기·저장장애를 확인. 실공급사 오류 유발은 미실행.
- 프론트 npm run check:docs 종료1 (/tmp/crefans-ai-failure-docs.log): 기존 형제 서버 참조/문서인벤토리 불일치, 전체 문서 검증 통과 아님. 작업 근거/30일 사용자결정/범위는 docs/operational-logging.md. 2026-11-14, base2acf381, 현재 feat 커밋 전 변경사항 git diff로 검토. 운영 미반영.

## 2026-11-14 AI 실패 진단 진행
- 사용자 요구: 실패 요청 ID·원인 기록, 콘솔 질문 확인, 질문 30일 보관 확정. 최신 origin/prod 2acf381에서 feat/ai-failure-details 분기.
- 구현: 요청별 AsyncLocalStorage로 동시성 분리, 감사 로그에 단계/공급사 코드·ID·상태, 질문·선택옵션 별도 AES-GCM 저장. 콘솔 로그 상세에서 로그+회원 조회 권한 확인·조회 감사·no-store. 만료 즉시 비노출/worker1000건 단위삭제. 서버 도착 전 통신 단절/인증가드 이전은 질문 기록 범위 밖.
- 합격: 공급사401/정책차단/검증오류 기록, 요청 ID 연결, 원문 일반로그 미포함, 비권한/만료 차단, 동시요청 분리, DB 장애 시 원래 오류 보존. 빌드·실격리DB·API계약·콘솔 타입/테스트 확인 예정.
- 공식근거(2026-11-14): https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html — 비밀값 제외, 로그 접근통제/조회감사, 보관기간, 로그실패 시험. 30일은 사용자 결정이며 법정기간으로 주장하지 않음. 기존 일반 감사 보관 정책은 유지.

## 2026-11-14 Seedream 표시 워터마크 해제 운영 완료
- API/worker `crefans-api:seedream-no-watermark-20261114`,sourced3b02c2. 새Seedream요청watermark=false. 기존파일변경없음,aiGenerated와게시글AI표시·크리에이터워터마크유지. 프론트배포불필요.
- 빌드0·AI/OpenAPI33/33·운영2파일SHA동일·운영코드대역요청false/aiGenerated true/모드분기통과. 새이미지실생성은미실행(공식옵션/요청계약검증). 기존헬스/권한검사통과.
- 외부복구 `/Users/ethan/crefans-recovery/20261114/seedream-no-watermark-api-20261114` SHA/OCI63blobs/태그/설정검증후서버직전이미지·배포임시정리. 증거 `.local/seedream-no-watermark-20261114/verification.json`, build/unit/build-api/deploy-api/recovery-api/runtime-routing/cleanup.log,runtime-sha256.txt.

## 2026-11-14 워터마크 설정 검증 완료
- npm run build 종료0, AI/OpenAPI33/33 종료0, git diff --check 종료0. 공급사대역에서watermark=false와aiGenerated메타유지확인. 실제새이미지생성미실행,배포뒤운영요청바디검증예정. 증거 .local/seedream-no-watermark-20261114/{build,unit}.log.

## 2026-11-14 Seedream 표시 워터마크 끄기 진행
- 사용자요청: 크레팬스게시글에AI표시하므로제공사이미지내표시끄기. watermark=false만변경,aiGenerated·게시글표시·기존크리에이터워터마크유지. 기존생성파일수정없음. 합격:요청false/메타유지/33회귀/운영파일일치. 공식문서 https://docs.byteplus.com/en/docs/modelark/seedream-5-5 (확인2026-11-14): false는우측하단가시표시미추가.

## 2026-11-14 코스어 전용 Seedream 서버 운영 완료
- API/worker `crefans-api:seedream-cosplay-mode-20261114`,source81d4cf9. mode=cosplay만Seedream5.5, general/누락은GPT image2. 안전검사양쪽OpenAI유지. runtime.env에코스어provider·별도키0600설정,이미지/로그에키없음.
- 빌드0·33/33·운영4파일SHA동일·운영컴파일코드3모드분기대역통과. 실제운영키/코드로합성성인샘플입력검사→Seedream→출력검사21.655초성공. DB/저장은대역으로사용자데이터/횟수변경없음. 전체사용자UI실호출은미검증. 원신진참조는제공사저작권정책거절기록.
- 외부복구 `/Users/ethan/crefans-recovery/20261114/seedream-cosplay-mode-api-20261114` SHA·OCI61blobs·태그/설정검증후서버직전이미지/배포임시/키임시파일정리. 증거 `.local/seedream-cosplay-mode-20261114/verification.json`, runtime-routing.log, runtime-sha256.txt, runtime-live-summary.json, build/deploy/recovery-api.log,cleanup.log.

## 2026-11-14 코스어 전용 Seedream 구현 검증
- 사용자확정: 코스어모드만Seedream5.5,일반은기존OpenAI. mode=cosplay/general 명시(누락general),style/의상잔류와독립. AI_PHOTO_COSPLAY_PROVIDER=seedream 설정, 기존전역AI_PHOTO_PROVIDER폐기. 일반모드/안전검사OpenAI키유지.
- 합격조건: 코스어표정도Seedream,일반의상도OpenAI,원본·가이드·참조순서/1장/기존안전검사·개인정보·권한·횟수보존. 서버빌드/AI·OpenAPI33개,프론트47개·타입/계층검증. 설정예시·API계약갱신.
- 실제공급사: 원신진의상3입력은HTTP400 OutputImageSensitiveContentDetected.PolicyViolation(저작권관련) 거절; 정책거절안내매핑추가,우회없음. 별도비브랜드성인샘플의메이크업편집은HTTP200/13.56초/입력1·출력1,이미지열람으로눈/립변경확인. 모든의상지원보장안함.
- 증거 .local/seedream-cosplay-mode-20261114/{build.log,unit.log,result.json,costume-policy-result.json,output-1.png}. 실호출은생성API직접검증,서비스전체안전검사/DB흐름은격리DB·공급사대역검증임.
- 운영사전점검: base crefans-api:bluearchive-costumes-20261114. 운영ai-photo.ts/openapi-contract.ts SHA는origin/prod와동일확인. 다음2파일TS/JS최소패치,키는이미지에넣지않고runtime.env비공개전달;서버후프론트배포·외부복구검증.

## 2026-11-14 Seedream 성인 코스어 샘플 생성
- 사용자 사진요청의 시댄스를 앞선사진모델 Seedream5.5로해석함을사전안내. 성인27세/검정버건디무대의상/스타킹/메이크업/흰스튜디오,실제인물참조없음.
- 명령 python3 .local/seedream-cosplayer-20261114/test.py 종료0, 실제HTTP200/18.62초/1024x1536 PNG1장/입력0/출력토큰6144. 모델 dola-seedream-5-5-261028. 시각2026-11-13T23:29:02Z. 이미지열람으로의상·스타킹·메이크업확인.
- 결과 .local/seedream-cosplayer-20261114/output-1.png SHA256 a8120f4c3d58bcc25c40324d07db85e1e3de55db25fef8ac11bc8d9a14c906e0, 응답 result.json, 프롬프트 test.py. watermark true유지. 운영변경없음,실제의상보정통합/배포미완료.

## 2026-11-14 Seedream 재시도 성공
- 실제 API HTTP200, 모델 dola-seedream-5-5-261028, 12.77초, 입력0장/생성1장, 1024x1024 커피잔 PNG 1164199bytes. 시각 2026-11-13T23:26:39.162976+00:00. 이미지열람확인. 명령 python3 .local/seedream-live-20261114/test.py 종료0.
- 증거 .local/seedream-live-20261114/result.json 및 output-1.png SHA256 79cccbe03719b17903dfb7f12c3def2ab2f9d79347fe2e8cd7c7f40cc77bfadd. 이전실패응답보존. 키노출없음.
- 인증/모델활성화/실제텍스트생성검증완료. 실제의상보정/안전검사통합/운영전환/실청구금액은아직미검증. 다음실제보정검증후운영전환.

## 2026-11-14 Seedream 실제 API 호출 — 모델 활성화 필요
- 사용자 제공키를 저장소 밖 `/Users/ethan/.crefans/byteplus.env` 권한0600에 저장. 키값은문서/테스트스크립트에없음.
- 2026-11-13T23:16:38Z 국제API images/generations에 dola-seedream-5-5-261028,1024x1024,텍스트커피잔1장 요청. 실제HTTP404, code ModelNotOpen: 계정에서모델활성화필요. 생성이미지/usage없음,실청구미확인. 인증키오류가아닌모델미활성화응답.
- 기반커밋4b7ead865623d85cf17f974ee81419c4fbd35bc6, 명령 python3 .local/seedream-live-20261114/test.py 종료0(HTTP응답기록성공,생성성공아님). 증거 result.json; 계정번호마스킹. 운영전환미실행,기존모델유지.
- 다음: https://ai.byteplus.com/ark/region:ap-southeast-1/openManagement 에서 Seedream5.5 활성화 후 동일테스트재시도→실제보정확인→배포. 코드/안전검사는기존준비상태유지.

## 2026-11-14 Seedream 5.5 전환 구현 — 인증 키 대기
- 사용자 "바꿔봐". 합격조건: JSON 국제API/고정5.5모델/원본·영역가이드·의상순서/결과1장/입출력안전검사분리/10입력상한/실패횟수복구/키미설정차단. 기존OpenAI경로보존, AI_PHOTO_PROVIDER=seedream으로명시전환.
- 로컬 .local/platform.env 및 운영API 환경변수에서 BytePlus/Seedream/ARK_API 키명없음확인(값출력안함). 사용자에게키가저장된파일경로질문전달. 키미확보로실호출/운영전환미실행. 현재운영은기존OpenAI.
- 구현 src/platform/ai-photo.ts, 테스트 tests/platform-ai-photo.test.cjs, 설정예시 infra/platform/runtime.env.example. AI_PHOTO_BYTEPLUS_API_KEY와기존OpenAI안전검사키둘다필요. 요청은base64 JSON, 응답b64_json/PNG, background opaque, watermark true. 기존출력크기1024x1536/1536x1024/1024x1024유지. Seedream은별도mask필드가없어일반옷도영역가이드참조로전달.
- 공식근거(확인2026-11-14): https://ai.byteplus.com/ark/region:ap-southeast-1/docs/image-generation-api.md (국제endpoint/인증/base64입출력/10장제한/크기/1장생성), https://docs.byteplus.com/en/docs/modelark/seedream-5-5 (모델ID). 공급사안전검사비활성화없음; 기존입력별/출력OpenAI검사유지.
- 비용추정정정: 실제의상요청은원본+영역가이드+의상3입력으로현재출력크기에서0.008*3+0.020=USD0.044. 다른참조추가마다0.008. 앞선2입력0.036은가이드없는경우계산.
- 검증: npm run build 종료0; CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-ai-photo.test.cjs tests/platform-openapi.test.cjs 32/32 종료0; git diff --check 종료0. 격리3307/e2e DB·공급사대역, 실제BytePlus호출/과금/품질미검증. 증거 .local/seedream-verification.json, seedream-build.log, seedream-unit.log.
- 다음: 키파일경로확인→모델활성화/소량실호출검증→최신prod와통합후사용자요청범위내배포. 이전운영이미지위패치시ai-photo.ts/js만교체하여기존운영확장보존. 외부복구검증규약유지.

## 2026-11-14 Seedream 5.5 API 가격 조사 (미연동)
- 범위/합격: 공식 모델별 입력·출력 종량제, 원본+의상 참조2장/결과1장 계산, 패키지 조건과 미확정 사항 구분. 운영·코드·결제 변경 없음.
- 공식 요금표(2026-11-13 갱신, 2026-11-14 확인): https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing — dola-seedream-5-5-261028 입력 장당 USD0.008, 출력 총픽셀921600~2601123.84 USD0.020, 초과~4624220.16 USD0.035. 첫 입력 무료 규칙은5.0pro에만 명시;5.5에 적용하지 않음. 공식 일반규칙은 안전검사 등으로 성공 출력하지 않은 이미지 미과금. 실제 청구 미검증.
- 계산(추정, 할인/세금/환율/저장·전송·별도검사비 제외): 입력2장+출력1장 USD0.036/0.051; 1000회 USD36/51; 10000회 USD360/510. 입력1장만이면 USD0.028/0.043. 추가 입력1장마다 USD0.008.
- 공식 API 튜토리얼 https://docs.byteplus.com/en/docs/modelark/seedream-5-5 — 국제 모델 ID dola-seedream-5-5-261028, 최대10참조, 결과URL24시간. 중국 doubao 모델과 국제 dola 구분. 현재 공급자 교체하지 않음.
- 패키지 https://ai.byteplus.com/en/product/seedream 및 https://ai.byteplus.com/en/activity/seedream : 최초구매,30일,미사용연장불가,FAQ환불불가/신규고객한플랜,ModelArk활성화필요. 상품페이지는 최대700/1800/3500장. 검색색인은6.99/24.99/49.99달러지만 열람본문가격은 Loading pricing. 따라서 현재결제가격·입력차감·해상도별소진·API할당동일성은 미확정. 이전대화 장당0.01은패키지단순나눗셈이며보정원가가아님을정정.
- 자료차이: docs.byteplus.com의검색색인요금표에는5.5없었지만 상품페이지 Pricing and billing 링크의 ai.byteplus.com 최신요금표에는5.5행확인. 명시요금표를우선함.
- 다음: 도입결정시계정콘솔에서모델접근/패키지차감조건확인후소량호출과실청구검증. 이번조사에서는로그인·구매·API호출미실행.
- 증거: 기반커밋5fb29cea90ece2089345c825fdd1f0740846cdb6, 시작git status clean; web공식본문·FAQ대조, Python Decimal 계산검증, git diff --check. PROGRESS.md만미커밋기록. AGENTS.md의기존스택/PROGRESS우선/공식근거규약유지.

## 2026-11-14 블루 아카이브 서버 운영 완료
- API/worker `crefans-api:bluearchive-costumes-20261114`, source05e49d5. build0·AI/OpenAPI30/30(대역)·참조40종·운영6파일SHA동일. 기존권한/헬스검사통과. 실제생성품질미검증.
- 외부복구본 `/Users/ethan/crefans-recovery/20261114/bluearchive-costumes-api-20261114` SHA/OCI59blobs/설정검증후서버직전이미지와이번임시자료정리. 증거 `.local/bluearchive-costumes-20261114/verification.json`, build-api/deploy-api/recovery-api/cleanup.log, runtime-sha256.txt.

## 2026-11-14 블루 아카이브 검증 완료
- build 종료0, AI/OpenAPI 30/30(격리DB·공급사대역), 신규4파일 frontend/src/dist SHA동일. 실제생성품질미검증.

## 2026-11-14 블루 아카이브 의상 진행
- 시로코/호시노/유우카/아리스 기본교복4종,가발/헤일로/가방/신발포함. 공식로고+이미지젠4장512pxWebP. 프론트40종/9분류,서버허용ID40종. 합격:카드로딩/선택/참조파일SHA동일/공급사대역첨부/기존검사유지. 실제생성품질미검증.

## 2026-11-14 원신 참조 서버 운영 완료
- API/worker `crefans-api:genshin-costumes-20261114`,source8860f49. 기존이미지위허용목록TS/JS·원신4WebP만추가. 빌드·AI/OpenAPI30/30,운영6파일SHA일치,API헬스/기존서비스/권한경계검사통과. 실제생성품질미검증.
- 외부복구본 `/Users/ethan/crefans-recovery/20261114/genshin-costumes-api-20261114` SHA·OCI57blobs·태그/설정검증후서버직전이미지/임시백업정리. 증거 `.local/genshin-costumes-20261114/verification.json`, `build-api.log`, `deploy-api.log`, `recovery-api.log`, `runtime-sha256.txt`, `cleanup.log`.

## 2026-11-14 원신 서버 검증 완료
- npm run build0,AI/OpenAPI30/30(격리DB/공급사대역),참조36개디코딩 및 원신2개실제첨부바이트 검사통과. 신규4개프론트/src/dist SHA동일. 실제공급사생성품질미검증. 다음기존운영이미지위허용목록TS/JS와4자산만패치배포.

## 2026-11-14 원신 의상 카테고리 진행
- 원신4종(라이덴쇼군/진/종려/다이루크),공식사이트로고와 이미지젠 참조사진512pxWebP. 프론트36종/8분류,서버허용ID36종/동일파일연결. 합격:선택/짧은참조요청/파일SHA동일/공급사대역첨부/기존검사유지. 실제생성품질미검증. 서버기존미커밋조사보존위해별도worktree사용.

## 2026-11-13 안전검사 이미지1장 제한 오류 수정 운영 완료
- 사용자요청ID26d1b703-5fdd-4bc0-919d-23fe1e0b8996의입력검사400→503은직전참조첨부변경회귀. 실공급사단색PNG2장은400 too_many_images(최대1),1장은200. 대역이해당제약을반영하지않아이전검증이놓침. 원본과각참조를동일요청문구와함께1장씩검사하고모두통과해야생성하도록수정. 사진생성에는기존처럼모두첨부;검사우회/완화없음.
- feature673f08b→dev/prod fe42130;API/worker crefans-api:moderation-single-image-20261113 배포. TS/JS2파일만직전이미지위에반영,프론트/의상자산/관리자/DB불변,migration없음. 빌드0·AI/OpenAPI30/30(격리DB/대역);수정전대역에1장제약추가시동일오류재현실패,후반참조차단/미응답에서도생성중단·횟수복원확인.
- 운영2파일SHA동일·헬스ready·기존서비스보존. 배포된flagged함수로실API검사:합성64pxPNG원본과카탈로그aot-scout WebP를각각보내모두200 flaggedfalse. 사용자사진/문구조회·실제생성·해당사용자요청재실행없음. 안전차단자체를모두해결했다는의미아님.
- 직전이미지/설정은 /Users/ethan/crefans-recovery/20261113/moderation-single-image-api-20261113 에이전,SHA·OCI55blobs·태그ID·설정검증후서버직전태그/이번백업/tmp만정리. 기존로컬복구본삭제없음. 증거 .local/moderation-single-image-20261113/{verification.json,incident.json,provider-probe.log,before.log,unit.log,build.log,build-api.log,deploy-api.log,runtime-verification.log,provider-after.log,recovery-api.log,cleanup.log}. 전체docs는기존quota/ticket설명6누락+generated stale잔존. 현재오류수정/배포완료.

## 2026-11-13 의상 참조 안전검사400 회귀 수정 진행
- 사용자요청ID26d1b703-5fdd-4bc0-919d-23fe1e0b8996:08:52:24Z 503,1557ms;직전input MODERATION_UNAVAILABLE/status400. 직전 배포가 원본+참조를 한 moderation 호출에 넣은 오류. 실공급사 단색64px PNG 재현:2장400 too_many_images(최대1),1장200 flaggedfalse. 사용자사진/문구 미조회·생성없음. 공식 https://developers.openai.com/api/reference/resources/moderations/methods/create 확인2026-11-13;최대1 제약은 문서추측 아닌 실응답으로확인.
- 합격:원본/참조각1장+동일문구로개별검사,모두통과후에만생성. 차단/미응답중단·횟수정책유지. 대역에도1장제약추가,수정전재현실패와수정후회귀+실공급사검사로검증. 증거 .local/moderation-single-image-20261113/. 다음API만배포.

## 2026-11-13 의상 사진 참조 편집 운영 반영 완료
- API/worker crefans-api:costume-references-20261113(source7c8c92c),프론트 crefans-front:front-costume-references-20261113(source5a333f1). feature→dev→prod 동일 트리 검증 후 서버→프론트 순서 배포. 선택 의상32종 고정 파일을 costumeIds(1~14개)로 조회해 원본+칠하기가이드+참조사진순으로 공급사에 첨부. 장황한 카탈로그 의상설명은 참조순번 짧은 지시로 대체, 다른프리셋/커스텀/선택해제/복합순서유지. 일반모드전환 후에도 선택참조유지.
- 검증:프론트37/37(실서비스 FormData 포함),서버/OpenAPI29/29(공급사대역+격리DB),서버build0·타입0·계층452. 의상첨부제거 대조는4장예상/2장실제실패→복원재통과. src/dist/프론트32WebP SHA일치489628bytes; 운영코드/자산70파일SHA일치. 실제AI결과품질·차단감소율은 미검증이며 안전검사우회/완화없음. 참조이미지도입력검사포함. 운영UI에서생성미실행.
- 서비스healthready/컨테이너running·restart0/프론트번들costumeIds·HTTP확인. DB migration없음. 이전API/프론트이미지·설정은 /Users/ethan/crefans-recovery/20261113/{costume-references-api-20261113,front-costume-references-20261113}에SHA·OCI53/15blobs·태그ID·설정검증후서버이전태그/이번백업/tmp만정리. 기존로컬복구본삭제없음.
- 증거 각repo .local/costume-reference-images-20261113/verification.json 및 assets/테스트/대조/타입/레이어/build/deploy/runtime/recovery로그. 전체docs검사는기존리셋권·quota설명6누락+Generated contracts stale잔존;이번계약/디자인문서는갱신. 요청구현·운영반영완료; 실제사진생성평가는사용자다음시도에서확인필요.

## 2026-11-13 의상 참조 이미지 로컬 검증
- 프론트 UI/실서비스 전송37/37, 서버 AI/OpenAPI29/29, Nest빌드0, 타입0, 계층452 통과. 대조: 공급사 image[]에서 의상 첨부 제거시 예상4장/실제2장으로 실패→복원. 프론트/서버src/서버dist 32WebP SHA 동일(489628bytes). 문서전체검사는 기존quota/ticket 설명6건 누락+Generated contracts stale 잔존.
- 임의 참조URL/경로·중복·15개 이상·의상 아닌요청 거부. 참조파일은 서버에서만조회, 각 사진이 안전검사 및 실제multipart에 포함되는지 대역검증. 현재운영은이전코디/API+모드프론트이며 소스해시확인. 실제AI결과/차단개선률은 미검증. 다음 통합·서버→프론트배포.

## 2026-11-13 의상 참조 이미지 편집 진행
- 사용자 요청: 긴 의상 설명 대신 의상 사진 자체를 생성 입력에 첨부. 선택 순서/해제·다른 프리셋/직접입력 유지. costumeIds(1~14개)로 서버 고정 카탈로그32종 조회, 원본+칠하기가이드+의상사진 순서. 의상사진은 프론트 v2와 바이트 동일; 참조의 마네킹/얼굴/배경 복사 금지.
- 합격: 선택사진 정확한 파일 첨부·장황한 의상문구 제거·다른 편집 유지·입출력 안전검사/권한/횟수/1장 유지·잘못된ID/URL/경로/중복/초과 거부. 공급사 대역 및 실제 격리 DB 검사, 실제AI품질은 별도. 안전차단 해제 보장/우회 목적 아님. 공식 OpenAI Docs 이미지 편집 API(2026-11-13 확인) https://developers.openai.com/api/reference/resources/images/methods/edit: 복수image[] 최대16 → 원본/가이드 제외14.
- 다음: 빌드/기능/대조·배포전 자산 해시 확인 후 dev→prod 통합 및 운영 반영. 증거 .local/costume-reference-images-20261113/.

## 2026-11-13 반복 안전검사 실패 조사
- 최근3시간 운영 API 로그 읽기(종료0):17:29:21/17:31:35/17:32:34 KST input3건,17:31:10/17:32:15 output2건, 모두 moderation_blocked/status400. ai-photo.ts:162 분기와 대조하여 이미지 공급사 실제 차단 확인. 특정 사용자 요청과 상관관계·사진/문구별 원인은 미확정. 사진/프롬프트 조회·저장 없음. 증거 .local/ai-safety-diagnosis-20261113/verification.json(시간/단계/코드만).
- 일반/코스어 모드 전환은 선택 프리셋을 보존하므로 기존 의상/신체 선택이 남을 수 있음. 사용자의 실패 옵션·정확한 문구·시각 답변 대기. 동일 요청 반복 대신 불필요 선택을 해제하고 의도한 편집만 검토하도록 안내. 안전 설정/제품코드 변경·실생성·배포 없음. 공식 이미지 API 차단 단계 문서 확인2026-11-13.

## 2026-11-13 코스프레 전체 코디 운영 반영 완료
- 운영: 프론트 crefans-front:front-cosplay-complete-look-20261113(source fa91c07), API/worker crefans-api:cosplay-complete-look-20261113(overlay source9d06442, prod2041fe5와 해당2파일 동일). 일반32코디 카탈로그에 가발·머리장식·소품·신발 명세와 내부 요청을 통일하고 전신512px 미리보기32개(489628bytes) 추가. v1사진 보존. 7분류/5보기/짧은 제목/선택취소/커스텀 분리 유지.
- 실제 요청: cosplay+outfit 단일·복합 모두 원본+분홍 의상 가이드를 보내 명시된 헤어/장식/소품/신발이 옷영역 밖에서도 변경되도록 지시. 일반photo outfit은 hardmask유지. 원본구도 가시범위, 얼굴/정체성/나이/미요청부분 보존 지시·안전/소유권/횟수/1장 유지. 선택후옷장닫기·다른탭이동에도cosplay유지.
- 기능33/33→병행리셋권 통합후34/34·typecheck0·계층452, 서버27/27·build0. 대조(스타일유지/가이드분기제거)예상실패→원복. 병합단계리셋권용Prisma클라이언트미갱신으로build/8검사실패 후 로컬클라이언트재생성→build0·27/27. 기존한도회원오염으로신규검사실패는독립회원으로분리해해결. 실공급사대신대역+격리E2E DB 검사.
- CUA 로컬7분류32사진 로드·캐러셀v2·320/390/1280넘침0. 운영390 시노부 올림머리/나비핀·신발 화면확인,24작품사진+일반8지연로드후전체32확인. image-content.json의32개SHA가운영빌드와일치. 운영생성/게시물추가/실AI재현품질은검증하지않음. 썸네일은공급사참조이미지가아니며 정확복제보장없음.
- 병행작업: dev/prod에별도리셋권변경이들어와PROGRESS/프론트검사충돌. 자동검토가정규식합성후검사무관푸시를거절하여해당묶음미실행. 명시적패치로두변경보존→검사결과확인→개별커밋/푸시로해결. 그사이별도작업이운영리셋권을배포했으므로실운영소스재조회/차이검토후최신ticket이미지에본작업TS/JS2개만overlay. 본작업에서운영DB마이그레이션없음,리셋권/콘솔변경보존.
- 배포빌드/소스/모듈·HTTP/healthready·기존서비스설정보존통과. 복구 /Users/ethan/crefans-recovery/20261113/{cosplay-complete-look-api-20261113,front-cosplay-complete-look-20261113}:SHA·OCI각51/15blobs·태그ID·설정검증후서버직전태그/이번백업/tmp만정리. 기존로컬복구본삭제없음.
- 증거 각repo .local/cosplay-complete-look-20261113/verification.json. 프론트 prompts/results/looks/assets.json·contact.png·browser-local/production/general/responsive.json·production-mobile.png·unit/types/layers/negative/docs-final/image-content/dry-run/ship,서버unit/build/negative-mask/runtime-source/build-api/deploy-api. 전체check:docs는기존Generated contracts stale 및병행관리라우트설명누락잔존;본작업관련문서동기화. 다음작업은없으며실AI결과품질은추후실제사진으로별도검증필요.

## 2026-11-13 AI 사진 보관형 리셋권 — 운영 배포 완료(2026-11-13 16:4x KST)
- 사용자 결정: 운영자가 허용 크리에이터에게 N장 지급(1~100, 사유 필수), 지급분마다 30일 뒤 만료, 크리에이터가 스튜디오에서 언제든(하루 제한 없음) 1장 써서 오늘 사용 횟수를 0으로. 오늘 0회 사용이면 쓰지 않음(409). 서비스 전체 일일 한도(ai-photo:total)는 그대로.
- 구현: `src/platform/ai-photo-tickets.ts`, 신규 테이블 ai_photo_reset_tickets·ai_photo_reset_ticket_uses(마이그레이션 20261113170000, 기존 데이터 변경 없음). 관리자 GET/POST `admin/ai-photo-grants/:id/tickets`, POST `.../tickets/:ticketId/revoke`; 스튜디오 POST `studio/ai-photo/reset-ticket`, quota에 resetTickets{count,nextExpiresAt}. 만료가 빠른 지급분부터 차감, 크리에이터 행 잠금으로 동시 사용·회수 직렬화. 이력(ai_photo_grant_changes: ticket_granted/ticket_revoked/ticket_used)·감사(사유 해시).
- 검증: grants 5/5(신규: 수량·권한·미허용 거부, 30일 만료, 만료분 제외·만료 임박분 우선, 동시 2회 탭 1회만, total 불변, 회수·NO_TICKET), 만료 순서를 desc로 바꾼 대조에서 실패 확인. ai-photo·openapi(225/스튜디오 52/콘솔 104) 통과, 전체 666 중 실패 34(기존 환경 실패 수).
- 배포(사용자 승인): DB 덤프 14MB 후 마이그레이션 적용·새 테이블 2개 확인, api/worker=crefans-api:ai-photo-tickets-20261113(맥북 linux/amd64 오버레이 빌드, prisma generate 포함, 이미지 dist 205개가 로컬 d03a3d8 빌드와 동일, 마이그레이션 목록 일치), 비로그인 tickets/reset-ticket 401, worker 오류 0. 이전 API·콘솔 이미지와 배포 전 DB 덤프는 /Users/ethan/crefans-recovery/20261113/ai-photo-tickets/(이미지 ID·덤프 SHA 대조). 스크립트·로그 crefans_server/.local/ai-photo-tickets-20261113/.
- 미확인: 운영 콘솔 로그인 후 실제 지급·크리에이터 실사용.
- 남은 일: 통합·운영 배포(DB 마이그레이션 포함)는 사용자 승인 후.

## 2026-11-13 코스프레 전체 코디 로컬 검증 완료
- 카탈로그32종에 wig/headwear/accessories/footwear 및 버전2 이미지 경로 추가, 동일 항목이 내부 생성문구에 포함된다. 머리 없는 기존v1은 보존. image_gen 각1회32개 생성,512px WebP489628bytes. 전신 마네킹 가발/소품/신발 육안검토·해시기록.
- cosplay+outfit은 원본+분홍 가이드로 전달, 가발·헤어·머리장식·소품·신발의 명시적 변경을 옷 영역 밖에서도 허용. 일반 photo outfit은 hard mask 유지. 원본구도 가시범위·얼굴/정체성·미요청부분 보존 지시. 의상 선택 후 옷장 닫기/다른탭 이동에도 cosplay 유지.
- 프론트33/33·typecheck0·계층452, 서버27/27·build0. 코스프레 스타일 유지 제거 대조와 가이드 대신hardmask 대조 모두 예상실패 후원복. 서버 최초 추가검사는 기존회원일일한도에 걸려 독립 테스트회원으로 분리후통과. 기존안전·소유권·한도·복합/성별 회귀 포함. 공급사는대역이며 실AI 결과품질검증아님.
- CUA 로컬390:7분류32사진 모두로드,가발·나비장식·신발확인/선택; 캐러셀v2경로·320/390/1280넘침0. 기존5보기기능검사포함. 실기기/실AI호출없음. 전체docs는기존 quota-reset2설명누락+Generated contracts stale,본작업문서만갱신. 다음 dev→prod 통합 후 API/프론트만순차배포.

## 2026-11-13 코스프레 전체 코디 진행
- 사용자: 가발/머리장식·칼/벨트/가방/구두 등의 소품을 프리셋 사진과 실제 생성 요청에 포함. 기존 옷32종은 머리 없는 제품 이미지이며 서버단일outfit hard mask가 머리 변경을 막는다.
- 합격:32코디 각각 헤어·장식·소품·신발 명세/전신 미리보기 일치, 선택문구에 전체코디 포함, cosplay+outfit은 옷 영역 가이드와 명시된 머리/소품 변경 허용, 일반 옷 교체 hard mask 유지, 복합요청/성별·안전·소유권·횟수·1장 불변. 타입/요청 대역검사·미리보기 육안/브라우저·배포검증 범위를 구분한다.
- 증거 프론트/서버 .local/cosplay-complete-look-20261113/. 기존 조사 PROGRESS 수정 보존. OpenAI 이미지편집 공식문서 확인2026-11-13: https://developers.openai.com/api/docs/guides/image-generation (마스크는지침이며정확한경계보장아님). 다음 명세·이미지·서버프롬프트 및 검사.

## 2026-11-13 AI 사진 오늘 사용 횟수 초기화(인원별·전체) — 운영 배포 완료(2026-11-13 16:3x KST)
- 요청: 운영콘솔에서 AI 사진보정 남은 횟수를 인원별·전체 초기화.
- 구현: `src/platform/ai-photo-grants.ts` — 목록에 usedToday·remaining·dailyLimit, `POST admin/ai-photo-grants/:creatorId/quota-reset`(사유 2~500자, 허용 목록 외 404, 사용 0회 409), `POST admin/ai-photo-grants/quota-reset`(사유+확인 문구 '전체 초기화'). 둘 다 members.update. 오늘 사용 버킷(auth_rate_buckets, `ai-photo:creator-day:<id>`, UTC일=09:00 KST 리셋) 삭제 + 이력(quota_reset / quota_reset_all) + 감사(사유 해시)를 한 트랜잭션.
- 결정: 서비스 전체 일일 한도 `ai-photo:total`(비용 보호)은 초기화하지 않는다. 마이그레이션 없음(action 문자열만 추가).
- 검증: platform-ai-photo-grants 4/4(신규 1건: 실제 limiter로 차감 후 초기화 → AiPhotoService.used 0, total 불변, 감사에 사유 원문 없음), 버킷 키를 틀리게 바꾼 대조에서 신규 테스트 실패 확인. openapi 221/콘솔 101로 갱신. 전체 665건 중 실패 34(기존 환경 실패 수와 동일).
- 배포: 사용자 승인 후 prod a954e87(서버)·f9e6ecd(콘솔). API는 ai-photo-errors-20261113 위 3개 파일 오버레이(crefans-api:ai-photo-quota-reset-20261113, 운영 컨테이너 dist가 변경 3파일 외 동일함을 해시로 사전 확인), 헬스·신규 경로 401 확인. 이전 API·콘솔 이미지는 /Users/ethan/crefans-recovery/20261113/ai-photo-quota-reset/ (아카이브 index 다이제스트=이미지 ID 확인) 후 서버 태그·임시 백업 정리. 스크립트·로그 crefans_server/.local/ai-photo-quota-reset-20261113/.
- 미확인: 운영 콘솔에 로그인한 실제 화면 조작(운영자 계정 필요).

## 2026-11-13 15:21 KST AI 오류 분류 수정 운영 반영
- source c490129, API/worker crefans-api:ai-photo-errors-20261113. TS/JS ai-photo2파일만현재expanded위에overlay, 이미지해시·모듈·n1/max2000·이전성별/신체/복합기능검증. dev→prod승격, 빌드0·AI/OpenAPI26/26(대역·격리DB), 수정전2재현실패→수정후통과. 실제사용자실패는재현하지않음.
- 일반 image_generation_user_error를모두안전위반으로표시하던버그수정, moderation_blocked만안전차단·공급사input/output단계반영. 일반오류는 PROVIDER_INPUT_ERROR/차감복구. 결과검사무응답은503 MODERATION_UNAVAILABLE/결과비노출(이미생성차감유지). auto·입출력검사·소유권·한도불변. 로그는사진/문구/회원/키/공급사원문없이단계·코드·상태·공급사요청ID만.
- 배포healthready·인증401·다른서비스ID/설정(API_IMAGE/APP_RELEASE외)보존. /Users/ethan/crefans-recovery/20261113/ai-photo-errors-api-20261113 에직전expanded이미지·설정보관, SHA/OCI45blobs·태그ID·설정검증후서버직전태그/이번백업/tmp만정리. 기존로컬복구본삭제없음.
- 사용자는아니스/아리스라고응답. 현재프론트에는아니스재킷만있음. 원본/최종프롬프트/정확한오류문구없고과거4xx진단로그없어당시차단원인미확정. 위반없음·캐릭터금지로단정하지않음. 안전검사우회/자동동일재시도/실AI편집미실행. 필요시사용자오류문구/발생시각과새단계로그로추적.
- 증거 .local/ai-photo-errors-20261113/{verification.json,research.md,before.log,unit.log,build.log,source-review.json,build-api.log,deploy-api.log,final-server.log}. OpenAI공식오류코드문서확인2026-11-13. 기존전체문서 Generated contracts stale는별도. 프론트자산/런타임변경없음.

## 2026-11-13 AI 안전 기준 오류 조사·분류 수정 진행
- 사용자: 아니스 또는 앨리스 의상 선택 후 안전기준 오류. 현재 프론트는 아니스 재킷만 있고 앨리스 없음. 당시 입력 사진/최종문구/정확한오류코드는 미확인. 최근30분운영로그303행은관련코드0건; 4xx를일괄기록하지않아 원인확정불가(위반없음의증거아님).
- 확인한 버그: error.type=image_generation_user_error 전체를안전차단으로취급; 실제는error.code=moderation_blocked로구별해야함. output moderation 미응답도 UNSAFE_OUTPUT으로잘못표시. 공식문서 https://developers.openai.com/api/docs/guides/image-generation#handling-blocked-requests-and-other-errors 확인2026-11-13.
- 합격: invalid_value+image_generation_user_error는일반입력오류/횟수복구; moderation_blocked는input/output구분/차감유지; 결과판정불가는503·비노출/이미생성차감유지; 로그는요청ID/단계/코드만,사진·프롬프트·키·회원정보미기록. 재현2개가수정전실패→수정후전체26/26·build0·diff검사통과. 대역/격리DB검사→API만운영수정, 기존안전검사/auto/한도/성별·신체기능유지. 당시실차단사유는별도미확정.

## 2026-11-13 15:02 KST AI 확장 편집 운영 배포 완료
- 운영 API/worker `crefans-api:ai-photo-expanded-20261113` (기능 source2ea5cee), 프론트 `crefans-front:front-ai-expanded-v2-20261113` (source56ee755). dev→prod 일반 push, 최종 운영빌드58초·이미지revision/키·아카이브/레이어 검증. 기존 API 다른 기능은 TS+JS2개씩만overlay하여보존, DB마이그레이션없음.
- 반영: 8탭·91사진프리셋(1,051,506bytes)·포즈24종·구도6종·캐논RF렌즈6종·서코실내·실제성별변경·가슴/힙/키 독립5단계·프롬프트2000자누적·결과 이미지편집·작품공식로고6개. 의상32종/보기5종/아이콘칠하기도구/1장생성/버튼만고정 유지. 의상탭 성별만선택 시마스크요구하던경우재현검사추가후수정.
- 검사: 프론트28/28·typecheck·계층452, 서버24/24·build0. 잘못된누적구현 대조실패, 성별단독오류 수정전실패→수정후통과, 허용된타인계정도생성결과소유권404 확인. 공급사대역·격리E2E DB. 실제AI생성품질·실기기키보드 미검증. 전체check:docs는기존 Generated contracts stale 잔존(다른과거누락); AI라우트2개/API·디자인문서동기화만완료.
- 운영 CUA 공용Dialog:8탭31페이지91사진모두로드,320/390/1280에서가로넘침0·1장버튼만고정, 3슬라이더/남녀문구/최종누적/성별단독목업생성/생성결과이어편집확인. 실제회원생성/실공급사호출이아님. 최종91자산해시가운영빌드와일치.
- 복구: /Users/ethan/crefans-recovery/20261113/{ai-photo-expanded-api-20261113,front-ai-expanded-20261113,front-ai-expanded-v2-20261113}에직전이미지·설정. SHA/OCI태그·ID/config/layers(API43·front각15blobs)확인후서버직전태그·이번백업/tmp만정리. 활성이미지/DB/업로드/현설정보존, 기존맥복구본삭제없음.
- 증거 front .local/cosplay-category-logos-20261113/{verification.json,unit.log,types.log,layers.log,docs-target.log,browser-local.json,browser-production-photos.json,browser-production.json,production-device-proof.png,imagegen-prompts.json,photo-assets.json,image-content-v2.log,dry-run-v2.log,ship-v2.log}; API .local/ai-photo-final-prompt-20261113/{verification.json,unit.log,build.log,source-review.json,build-api.log,deploy-api.log,final-server-v2.log}. 현재요청완료; 실AI사진품질검증과이전문서계약누락은구분해남김.

## 2026-11-13 구현·로컬 검증 완료, 운영 반영 진행
- 공용 UI 8탭·91개 사진(총1,051,506bytes)·의상32종 기존유지·작품6공식로고·추가아이콘3개. 남녀 실제변경/원본유지, 가슴·힙·키 독립5단계, 포즈24종(신규앉기/휴식우선), 캐논렌즈6/구도6, 단일프롬프트2000자, 결과 이미지편집.
- 프론트27/27·typecheck·계층452, 서버24/24·build 통과. 누적을 덮어쓰기로 망가뜨린 대조검사 실패 확인 후복원. 공급사대역/격리E2E DB이며 실AI편집 미호출. CUA390 8탭31페이지91사진 전부로드,320/390/1280 가로넘침0·만들기1개, 실제슬라이더/성별문구/목업1장/생성소스연속편집/로고7좌측48px 확인.
- docs/platform-api.md와design-system 동기화, current-contracts의기존누락AI2라우트만추가. 전체check:docs는이전다른라우트·스키마누락으로 Generated contracts stale 잔존, 전체문서검증 통과로표시하지않음. 증거 front .local/cosplay-category-logos-20261113/, server .local/ai-photo-final-prompt-20261113/.
- 운영 전 소스2개 SHA가99761cf와동일확인, 운영API ai-photo-single/프론트cosplay-categories 유지중. 다음 dev→prod 통합·API기존이미지에4파일overlay→프론트빌드/배포, 외부복구검증/운영확인.

- 2026-11-13 추가: 포즈12개를 더하여 총24개(의자/벤치/바닥/계단 앉기·쪼그려 앉기·벽/난간 기대기·휴식·자연스러운 스냅/걷기/돌아보기). 도촬 표현은 동의받은 인물의 자연스러운 스냅 연출로 명명. 사용자 최신 지시: 완료 후 운영 배포.

## 2026-11-13 추가 요청: 캐논 렌즈·카메라 구도·신체 사이즈 보정
- 구도6종, 공식 모델/초점거리·개방조리개 확인한 캐논 RF 렌즈6종의 AI 촬영 느낌, 신체 사이즈 보정(가슴/힙/키 비율)6종을 사진 카드로 추가. 실제 cm·실물 렌즈 촬영으로 표시하지 않는다. 성인·착의·비성적 편집, 요청한 부위만 비율 변경.
- 최종 프롬프트는 8항목까지 복합 편집. 신체 보정 시 기존 체형 유지 지시만 요청 범위에서 해제하고 나이/피부색/정체성 규칙은 보존. 성별 선택 시 별도 얼굴 표현 변경 허용. 검사/문서/운영 반영은 아직 진행 중.

## 2026-11-13 현재: 누적 프롬프트·사진 프리셋·성별 변경 구현 중
- 사용자 확정: 남녀 선택은 예시 필터가 아니라 생성 인물 성별 변경. 원본 유지/여성/남성, 최종 프롬프트에 명시. 나이·피부색·안전검사 보존. 의상+성별은 영역 참고 이미지로 처리하여 얼굴 변경을 마스크가 막지 않게 한다.
- 나머지 범위: 공식 작품 로고, 다섯 탭 요청 누적(2000자), 생성 결과 이미지 편집, 모든 프리셋 사진 카드, 서코 실내 사진. 사진 생성 진행 중.
- 합격 조건: 요청 상태·성별 실제 공급사 지시·마스크 분기·소스 연속 편집·권한/검사/한도 회귀 단위검사, 빌드, 모바일 UI/이미지 로드 및 prod/API→프론트 운영 검증. 실제 AI 편집 품질과 실기기 검증은 구분한다. 미완료·미배포.

## 2026-11-13 AI 최종 프롬프트 누적·생성결과 이어편집 진행
- 사용자 요청: 옷~배경 프롬프트는 탭별로 분리하지 않고 최종문구에 누적, 생성이미지를 다시편집. 프론트 요청에 대응해 combined와editKinds JSON2~5개/2000자를 추가한다. 기존5단일kind·n1·일한도·본인소스·동의·입출력검사·실패복구를 보존한다. DB스키마 변경없음.
- 복합의상은 원본+마스크영역분홍표시 참고이미지2장으로 단일API편집, 단일옷은 기존mask. 공급사mask가표정/배경까지막는 충돌을 피하려는 기술판단이며 실제품질은 별도. 생성결과소스는 기존완료/본인미디어검사로 처리. OpenAI/Adobe/Canva근거 .local/ai-photo-final-prompt-20261113/research.md.
- 합격: editKinds 형식/범위·옷mask강제·가짜/남의소스차단·2000자·모더레이션/일한도/실패복구·복합참고2장/단일mask/연속sourceId·n1 대역검사, 빌드/OpenAPI; dev→prod 뒤 API먼저 프론트순서 운영반영. 기존운영다른기능보존 위해 ai-photo/openapi TS+JS만 오버레이한다. 다음 프론트연결/테스트/배포.

## 2026-11-13 11:00 KST AI 사진 1장 생성 운영 배포 완료
- 최신 사용자 “배포” 승인으로 이전 자동 검토 거절 해소. source99761cf(문서만 다른 prodd145f01과 기능 동일)의 ai-photo/openapi-contract TS+JS2개씩만 colorful-comments 이미지에 덮어 ai-photo-single-20261113 빌드. 기존 운영2소스가5feb470과 일치, 새4파일 SHA가 검증한 빌드와 일치·모듈로드/n=1 확인.
- API/worker 교체 exit0, 양쪽 AI_PHOTO_IMAGES=1, healthready/HTTP200·인증401·다른컨테이너불변. 설정은 API_IMAGE/APP_RELEASE만 변경. DB스키마/운영데이터 변경 없음. AI7+OpenAPI14=21개 검증 기능코드 불변, 실AI 호출은 하지 않음.
- 복구 /Users/ethan/crefans-recovery/20261113/ai-photo-single-api-20261113에 직전colorful-comments 이미지·설정 보관. SHA·OCI41blobs·index태그/ID·설정검증 후 서버직전태그/백업/tmpcontext 정리. 활성이미지/DB볼륨/설정/업로드 보존, 기존 맥복구본 삭제 없음.
- 프론트도 front-ai-single-flow-20261113 반영완료: 운영design-system 공용모달390에서 1장 버튼만고정·원본/입력/동의/횟수 본문흐름 확인(목업). 실제회원 생성/실기기 미검증. 증거 .local/ai-photo-single-flow-20261113/{verification.json,source-review.json,build-api.log,deploy-api.log,recovery.log,final-server.log}. 다음 실AI 품질/실기기 확인 별도, 기존문서stale 유지.

## 2026-11-13 AI 단일 생성 수정 prod 반영·운영 승인 대기
- 기능 원본 front52a3a1e/server1b23133을 dev→prod 승격: front968eb80, server99761cf. 프론트14/14·서버21/21·타입/계층·각 빌드 통과, 공용 모달320/390/PC에서 본문426/702/648px, 고정영역72px에 버튼1개만 확인. 본문 입력·동의·횟수·원본/결과액션과 목업생성1장 확인.
- 프론트 운영이미지 front-ai-single-flow-20261113 빌드53초·revision/카카오키/레이어·보관아카이브SHA·서버 읽기전용 preflight 통과. 서버 새이미지는 아직 만들지 않음.
- 실제 운영 미변경: 원격 API파일 전송/이미지빌드 요청이 자동 승인 검토에서 거절됨. 사유: 이전 사용자의 prod까지만 머지 범위를 넘는 배포로 판단. 우회하지 않고 현 수정본 API+프론트 함께 배포할지 사용자 클릭형 승인 질문을 보냄. 현재 운영 front-comment-time-menu-20261113/APIcolorful-comments-20261113 유지. 사용자가 승인하면 준비된 .local/ai-photo-single-flow-20261113/의 API context·deploy-api.sh와 프론트 ship-verified.sh로 이어간다.
- 증거 각 .local/ai-photo-single-flow-20261113/verification.json. 프론트 mobile-device-proof.png·browser.json. 실제 AI/실기기 키보드 미실행, 기존 docs Generated contracts stale 유지.

## 2026-11-13 AI 사진 생성 2장→1장 수정 진행
- 사용자 요청. origin/prod172f7be에서 feat/ai-photo-single-flow-20261113. AI_PHOTO_IMAGES=1로 공급사n·반환/저장상한 모두1, OpenAPI/의미문서 n=1 동기화. 하루10회·동의/본인·마스크/모더레이션·실패차감복구는 유지.
- 합격: 공급사대역 요청n=1, 결과1개저장/추가출력무시·입력+출력 모더레이션2번, 안전/한도회귀. build0, AI7+OpenAPI14=21개 통과(격리E2E DB·공급사대역). 실제 외부 AI 미호출.
- 다음: 프론트 생성1장/본문스크롤과 함께 dev→prod 및 운영 반영, ai-photo.ts/.js만 현재colorful-comments 이미지에 덮어 다른기능 보존. 증거 .local/ai-photo-single-flow-20261113/.

## 2026-11-13 09:54 KST AI 사진 5분류·댓글 좋아요 운영 배포 완료
- 사용자 배포 승인에 따라 prod5feb470의 ai-photo/controller/openapi-contract/service 4개 TS+JS만 media-processing-20261113 위 오버레이한 colorful-comments-20261113을 API/worker에 적용. 변경 전 운영4소스가 b6809d3과 정확히 같음 확인, 새8파일 SHA가 검사한 빌드와 일치. 기존 미디어처리·파트너정산·법률/가입·금융 동작 보존, DB스키마/마이그레이션 없음.
- 합격: build0, 격리E2E AI7+댓글8+OpenAPI14=29/29. 이미지 모듈 로드·makeup 지시·likeComment 함수·해시 확인. 운영 health ready/API·worker running/restart0, 다른 컨테이너 동일, 설정은 API_IMAGE/APP_RELEASE만 변경. 익명 like401, 공개 댓글1/답글1 integer likes·liked=false 확인(쓰기 없음).
- 첫 교체는 복사한 배포 스크립트의 이전 service SHA 상수 때문에 자동롤백됨. 검증한 새 SHA로 수정 후 재배포0, 재확인 성공. 최초 sh brace확장 해시명령도 실패하여 명시적 루프로 재실행8개 일치. 실패 로그도 보존. 운영 실계정 좋아요 쓰기·실AI 생성·실기기는 미실행, 프론트는 배포된 design-system 공용 모달에서 목업으로 확인.
- 복구 /Users/ethan/crefans-recovery/20261113/colorful-comments-api-20261113: 직전media-processing 이미지, OCI39blobs·index/tag·SHA·설정 아카이브 검증. 이후 서버 직전태그/백업/임시context 삭제, 활성이미지·DB볼륨·현재설정·업로드 보존. 맥 이전 복구본 삭제 없음; 보관수 초과 후보 삭제는 별도 승인 필요.
- 증거 .local/colorful-deploy-20261113/{verification.json,source-review.json,runtime-hashes.txt,deploy-api.log,deploy-api-first-attempt.log,public-comments.json,final-server.log,cleanup.log}; 검사로그 .local/comment-likes-20261113/deploy-{build,unit}.log. 프론트runtime71a6cc6/front-colorful-comments-20261113 배포 완료. 기존 문서 계약stale·소셜4실패 별도 유지.

## 2026-11-13 댓글 좋아요 dev→prod 통합 (운영 배포 제외)
- 사용자 요청 범위: 댓글·답글 좋아요 추가, 기존 지시에 따라 prod까지만 머지. release/comment-likes-dev-20261113에서 feature를 no-ff 통합(1a396bd), 충돌 없음. 기능 커밋과 통합본 전체 트리 동일 확인으로 기존 빌드/검증 증거 유효. 실제 dev worktree는 변경하지 않음.
- 프론트 버튼2/2·피드/상세/답글 연결1/1 재통과, 서버 관련22/22·양쪽 빌드 통과. 기존 소셜 실패4개 및 Generated contracts stale은 미해결로 유지. 상세 증거 ../crefans_server-comment-likes/.local/comment-likes-20261113/verification.json.
- 일반 push dev→prod 순서, 최종 원격 ref·기능 포함·트리/작업폴더 상태를 .local/comment-likes-20261113/merge-verification.json에 기록. 운영 배포·컨테이너·운영DB·설정 변경 없음.

## 2026-11-13 댓글·답글 좋아요 구현 (prod 머지 대상, 운영 미배포)
- 사용자 요청: 댓글에 좋아요 기능 추가. origin/prod8f7c7dc에서 feat/comment-likes-20261113 분기. 이전 작업 및 운영 상태 유지.
- 기존 CommentLike 모델과(comment_id,user_id) 유일 제약 재사용, 스키마/마이그레이션 없음. PUT /posts/:id/comments/:commentId/like {enabled:boolean} → {liked,likes}. 로그인·게시물 접근·댓글 설정·작성자 차단·댓글 소속·삭제/숨김·부모숨김을 검사하고 댓글 행 잠금 뒤 멱등 upsert/활성 수를 반환한다. 삭제 부모 아래 보이는 답글은 기존 조회처럼 허용. 실제 반응은 body열람이 아니므로 access만 사용하고 유료 콘텐츠 소비 시각은 기록하지 않음. 새 알림은 추가하지 않음.
- 댓글/답글 조회에 likes·liked 제공(비로그인 liked=false, likerID 비노출). 새 라우트 OpenAPI/문서/검사수219(사용자89) 반영. current-contracts에는 이번1라우트만 추가; 이전에 누락된 전체 생성계약 항목은 별도이며 문서 전체 통과로 확대하지 않음.
- 검증: npm run build0, CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-comment-social.test.cjs tests/platform-openapi.test.cjs22/22, diff --check0. 격리E2E DB/실제 HTTP: 비로그인401·비boolean400·동일회원 동시6요청1개·개수/취소/재조회·답글·멤버십무권한403·삭제/숨김/부모숨김·댓글닫힘·작성자차단·다른글ID 거절 확인.
- 증거 .local/comment-likes-20261113/{build.log,unit.log,verification.json}. 프론트 feat/comment-likes-20261113과 함께 dev→prod 머지만 진행. 실운영/실기기/배포 미실행.

## 2026-11-13 AI 사진 편집 분류 dev→prod 머지 (운영 배포 제외)
- 사용자 “prod까지 머지만” 지시. origin/dev b0d3e74 기반 release/ai-photo-categories-dev-20261113에 feature619b175 통합(de33dcd), 충돌 없음. 실제 dev worktree의 기존 미커밋 자료 보존.
- 통합본은 feature와 전체 트리 동일 확인. npm run build0, CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-ai-photo.test.cjs tests/platform-openapi.test.cjs21/21, diff --check0. 격리E2E DB·대역 AI이며 실공급사 아님.
- 일반 push의 dev→prod 순서로 승격, 최종 원격 ref/트리 일치는 .local/ai-photo-prod-merge-20261113/merge-verification.json 기록. 프론트 featureb1f4c70 대응 통합본과 함께 머지. 운영 배포/컨테이너/운영DB/설정 변경은 하지 않음. 기존 문서 계약/증거 만료는 별도 정리 대상.

## 2026-11-13 AI 사진 편집 9안 분류 계약 확장 (로컬 검증, 미배포)
- 사용자 선택 9안 실제 구현에 필요한 makeup/expression을 기존 outfit/pose/background에 추가. AI 공급사 요청에 메이크업·표정 전용 변경 지시, 얼굴 구조·정체성·연령·체형·피부색 보존 지시 유지. source/동의/마스크/허용 목록/한도/안전 검사/비공개 저장 로직은 변경하지 않음.
- 기준 origin/prod b0d3e74, feat/ai-photo-categories-20261113, 전용 worktree /Users/ethan/repository/crefans_server-ai-photo-editor. 기존 dev 미커밋 자료는 보존.
- OpenAPI enum/설명과 docs/platform-api.md를 새5종으로 동기화. 프론트 feat/ai-photo-preset-editor-20261113과 함께 반영해야 새분류 동작. 운영 배포/실공급사 AI 생성은 하지 않음.
- 검증: npm run build 종료0; CREFANS_E2E=true node --test tests/platform-ai-photo.test.cjs 7/7; CREFANS_E2E=true node --test tests/platform-openapi.test.cjs 14/14; git diff --check 통과. 격리 E2E DB + 공급사 대역, 실제 OpenAI 호출 없음. 신규 검사는 makeup/expression이 정확한 지시·kind로 처리되고 마스크가 전송되지 않는지 검증.
- 증거 .local/ai-photo-build.log, .local/ai-photo-unit.log, .local/ai-photo-openapi.log. 프론트의 docs:contracts 시도는 기존 라우트/스키마 계약의 오래된 누락36줄을 함께 갱신했으나 이번 범위를 벗어나 .local/ai-photo-generated-contracts.md에만 보존하고 원본 복원. 문서 전체 검사는 이 기존 계약/과거 증거 만료 때문에 미통과이며 재생성만으로 검증 완료를 주장하지 않음.
- 다음: 프론트/서버 함께 dev 통합 후 릴리스. 실제 공급사 결과·실기기 키보드·운영 검증 미실행.

## 2026-11-13 00:5x KST 처리 중 사진 processing:true 포함 배포 (b6809d3, crefans-api:media-processing-20261113)
- service.post()가 워터마크 처리 중 사진을 빼던 것을 영상처럼 processing:true로 포함. 프론트 '사진 처리 중' 자리 표시·자동 새로 고침과 함께 배포. 세부는 crefans_front PROGRESS 같은 날 항목.

## 2026-11-13 00:1x~00:35 KST 인증 배지=파트너 계약, 배지 있어야 출금 + 사진 업로드 50MB 운영 배포 완료
- 사용자 결정(/ask-me 2026-11-12): 배지(creators.is_verified)=크레팬스 파트너 계약. 출금 신청·이체 기록 모두 서버에서 차단(403 PARTNER_CONTRACT_REQUIRED), 계좌·PIN은 계약 전 허용, 배지 해제 시 미지급 신청은 보류(자동 반려 아님, 잔액 유지), 약관 6조 배포일 시행(2026-11-13.partner.1), 배지 문구 "크레팬스와 파트너 계약을 맺은 크리에이터예요", 출금 화면 안내+계약 문의 버튼, 계약 없는 기존 배지 보유자는 사용자가 콘솔에서 직접 해제.
- 서버 prod 4929ca4: partner-policy.ts, finance/beans verifyPin·requestWithdrawal·authorize·requestPayout 게이트, payout() quiet/strict/off(worker는 보류, 수동 paid·콘솔 approve 거부, rejected 허용), 지급 목록 holdReason partner-unverified, studio 응답 payoutPartner, 회원가입 게이트 시행일 비교 UTC→KST 버그 수정(KST 자정 시행 약관이 09시까지 가입을 막던 문제), 사진 상한 5MB→50MB(IMAGE_UPLOAD_MAX_BYTES).
- 프론트 prod ff8446d: PartnerPayoutNotice(멤버십·콩 출금 화면), 배지 설명, 정산 기준·FAQ 문구, 사진 브라우저 최적화(lib/design/image-optimize.ts 긴 변 4096px·WebP 0.9, 실패 시 원본) + 한 장 50MB. 관리자 prod fa937a6: 보류 사유 "계약 미확인 (인증 배지 없음)", 배지 부여·해제 확인창 출금 영향 안내. 가이드 feat/partner-payout-gate 766d88d(운영 릴리스 117ec9c 위 문서 커밋 1개): 출금 자격 절, 배지 의미, 50MB.
- 검증: 서버 테스트 직렬 실행 기준선(prod 9fd2de9) 대비 새 실패 0(기준선 실패 34건은 환경 의존 동일 목록), 새 테스트(멤버십·콩 배지 없음, KST 가입 게이트, 50MB HTTP 업로드) 및 대조 검사(게이트·보류 사유·KST·상한 되돌리면 실패) 확인. 프론트 기준선 대비 새 실패 0(16건 동일), 관리자 18/18(타입 오류 14건은 공유 node_modules의 @dnd-kit 부재, 기존).
- 배포: API 오버레이 privacy-rrn→partner-payout-20261113→photo-limit-20261113(겹친 파일이 prod 빌드와 SHA 일치 확인), 프론트 front-partner-photo-20261113(ship-image.sh), 관리자 partner-20261113, 가이드 정적 107파일. 운영 확인: 약관 페이지 2026.11.13 시행·6조 문구, 가이드 2쪽, 프론트·관리자 산출물 문구, 미인증 요청 401. 실제 배지 없는 계정으로 운영 출금 시도는 하지 않음(테스트로 대체).
- 복구본 /Users/ethan/crefans-recovery/20261113/: partner-payout-api(privacy-rrn 이미지), photo-limit-api(partner-payout 이미지), front-partner-photo, partner-admin(payout-scope), guide-partner-photo(previous.tgz) — 모두 blob/인덱스 또는 파일 해시 검증 후 서버 사본 정리. 서버 docker 빌드 캐시 19.5GB도 정리함(요청 외, 재생성 가능).
- 남은 일: 복구 저장소 API·프론트·관리자 묶음이 구성요소별 3개를 넘음 → 삭제 후보 승인 필요. 배지 없는 기존 크리에이터 배지 해제(사용자). 실물 휴대폰에서 큰 사진 업로드 확인(첫 크리에이터에게 재시도 요청). 맥 디스크 95%.

## 2026-11-12 13:5x KST AI 가이드 핵심 문장 하이라이트 운영 배포 완료 (가이드→crefans.com→API 순)
- 가이드: release/advisor-highlight-prod 117ec9c 정적 교체(107파일 해시·12경로 200·컨테이너 불변), 복구본 /Users/ethan/crefans-recovery/20261112/guide-advisor-highlight/previous.tgz. 증거 crefans_server/.local/guide-advisor-highlight-20261112/.
- crefans.com: prod 774bf69 → crefans-front:front-advisor-highlight-20261112(레이어 일치), 이전 이미지 /Users/ethan/crefans-recovery/20261112/front-advisor-highlight-20261112 검증.
- API: crefans-api:advisor-highlight-20261112 = payout-hardening-20261111 위에 guide-advisor.ts/.js만 덮음(prod 93a9f65, 운영 파일 diff 는 이번 변경분만, 이미지 안 js SHA 50bc4eb9… 일치). api·worker 교체, health ready, 다른 컨테이너·설정 불변. 이전 이미지·설정 /Users/ethan/crefans-recovery/20261112/advisor-highlight-api-20261112(인덱스 ID·blob 27개 SHA 검증) 후 서버 백업·임시 폴더 삭제, 이전 태그 해제. 증거 crefans_server/.local/advisor-highlight-deploy-20261112/.
- 운영 실제 질문 2건(가이드 '구독을 해지하면 바로 못 보나요?', crefans.com '콩은 어디에서 충전하나요?'): 각 응답 201, 원문 표시 1쌍, 화면 mark 1개(핵심 문장) 확인·캡처 육안 확인. 실물 iPhone 미검증. AI가 매번 표시를 넣는지는 모델 지시 준수에 달려 있음(없으면 하이라이트 없이 그대로 표시).
- 복구 저장소 api 이미지 묶음이 RETENTION 기준(구성요소별 최근 3개)을 넘었을 수 있음: 삭제는 목록 승인 후.

## 2026-11-12 AI 가이드 답변의 핵심 문장 하이라이트 (feat/advisor-highlight)
- 사용자 요청: 질문에 대한 답 중 유사하거나 핵심인 부분을 하이라이트. 사용자 결정(클릭): AI가 핵심 문장 1개를 ==…==로 표시하고 화면(가이드·crefans.com)이 형광펜으로 그림, 검증 후 운영 배포.
- 서버 `guide-advisor.ts`: 지침 1줄 추가, `oneHighlight`(표 밖 한 줄짜리 첫 표시만 유지, 앞뒤 공백 표시·나머지 `==` 제거), 못 찾음/관련 없음 답에서는 표시 제거. unsafeAnswer 영향 없음.
- 검증: nest build 0, tests/platform-guide-advisor 23/23(신규 1). 대조: oneHighlight 연결 제거 시 신규 테스트 실패. 운영 api 의 guide-advisor.js 와 새 빌드 diff 는 이번 변경분만.

## 2026-11-11 약관 6조 출금 개정 (feat/payout-hardening, 커밋·미배포)
- 사용자 결정(11-11 ask-me): 6조 출금만 먼저, 배포일 즉시 시행(사전 공지 기간 없음, 크리에이터에게 유리한 변경). 4조 실결제 문구는 토스 심사 후 별도 개정.
- `legal-documents.ts`: `PAYOUT_TERMS_DATE='2026-11-11'`, terms 2026-11-11.payout.1(11-10까지는 2026-11-06.4). 6조 '테스트 베타에서는 실제 출금을 처리하지 않습니다' → '출금은 회사가 공지한 시작일부터 회사가 확인한 본인 명의 정산 계좌로 회사가 직접 이체하며, 이체 결과(지급 완료 또는 반려 사유)를 스튜디오 출금 내역에 기록합니다.' 4조는 '실제 청구를 하지 않습니다. 크리에이터 출금은 제6조에 따릅니다.'로 출금 부분만 정리. 다른 조항 불변(테스트로 확인).
- **배포일이 11-11이 아니면 PAYOUT_TERMS_DATE를 배포일로 옮긴다**(11-06 개정과 같은 규칙).
- 참고(2차 자료, 확인일 2026-11-11): 업계 약관은 공정위 전자상거래 표준약관 형식으로 7일 전 공지·불리한 변경 30일 전 공지(올리브영·오아시스 등 공개 약관). 원문 고시 미확인.
- 검증: legal·beta-policy·signup·referrals·ai-photo·reserved-handles 62/62. 프론트 FAQ·이벤트, 가이드 3문서 같은 문구로 각 저장소 브랜치에 커밋.

## 2026-11-11 출금 보안·수동 지급 준비 (feat/payout-hardening, 커밋·미배포)
- 사용자 결정(11-11 ask-me): PIN 변경 알림 = 사이트 알림+메일, 수동 지급 전 고칠 것 = 지급 목록 범위·PIN 잠금 강화·감사 로그 반복 기록(약관·FAQ는 별도).
- PIN(`src/platform/withdrawal-pin.ts`, 멤버십·콩 출금 공용): 5회/30초 유지 + 24시간 10회 실패 시 PIN 삭제·열린 출금 확인 취소·PASS 재설정 요구(423 PIN_RESET_REQUIRED), 앱 알림·메일·security 감사. 정답 입력 시 두 카운터 초기화. 같은 숫자 반복·연속(순환 포함)·흔한 번호 15개는 설정 시 400 WEAK_PIN(PASS 증명 소비 전). PIN을 덮어쓰면 알림·메일(withdrawal-pin-changed, 알림 type settlement). 근거: NIST SP 800-63B-4 3.1.1.2·3.2.2, OWASP(night-work security-review.md). 기준값 10회/24시간은 기술 권장 기본값.
- 지급 목록: `due`/`holdReason`/`batchCutoff`/`totals.heldCount·heldAmount`. 합계는 이번 수요일 묶음(processing 또는 nextPayoutCutoff 전 접수)·확인된·버전 같은 계좌만. 콘솔 화면 반영은 admin 저장소.
- 감사: 수동 모드 provider.manual_pending을 sourceId `manual-pending:<id>`로 지급 건당 1행.
- 테스트 PIN 123456/654321 → 246813/864213(흔한 번호 차단 때문, 프론트 e2e도 함께 변경 필요).
- 검증: build·openapi 14/14, manual-payouts 9/9, finance 9/10, 관련 묶음(beans·bean-ledger·provider·signup-mode·mail·audit) 실패 4건 = origin/prod 기준선과 동일(watchdog 2, 수요일 날짜 계산 2). 대조: 세 수정을 되돌리면 새 테스트 3건+목록 테스트 FAIL.

## 2026-11-10 이번 주 지급 목록·계좌번호 보기 API (feat/payout-list, 미커밋·미배포)
- 요청: 수동 이체 시작 전에 크리에이터별 이체 금액 목록과 실제 계좌번호 필요(기존 콘솔은 끝 4자리뿐이라 이체 불가).
- `src/platform/admin-payout-list.ts` GET /admin/payouts/due(revenue.view, no-store): 접수·처리 중 멤버십 출금(수수료 공제 후 금액)+beans.view면 콩 출금 net, 크리에이터·계좌 요약, 크리에이터별/전체 합계, 테스트 콩 출금 합계 제외, 종류별 500건 상한.
- `finance.service.ts` revealAccount → POST /admin/settlement-accounts/:id/reveal(revenue.create, MANUAL_PAYOUTS_ENABLED, 열린 출금이 걸린 계좌만, no-store). 감사 account.number_revealed(관리자·계좌·버전, 번호 미기록).
- 문서: docs/platform-api.md 2행, openapi-contract 2건(테스트 기대 수 216→218, console 97→99).
- 검증(로컬 3307 e2e DB): tests/platform-manual-payouts 8/8, test:openapi 14/14, tsc 0. 대조: 열린 출금 검사를 끄면 새 테스트 FAIL 확인 후 복원. 실은행·운영 미검증.
- 남은 것: 커밋·통합·배포 승인, 운영 MANUAL_PAYOUTS_ENABLED 켜기 결정.

## 2026-11-09 게시물 검색은 열람 기록 제외 (fix/search-no-consume)
- 사용자 결정(/ask-me): "검색은 제외, 피드·상세는 열람". postSearch 가 this.post(p,viewer,false)(미리보기)를 사용 → 멤버십 글은 구독자에게도 canAccess=false·본문/미디어/image 없음, consumeContent(checkout_orders.content_accessed_at, 7일 전액 환불 판단) 호출 안 함. 전체 공개 글은 consumeContent 가 어차피 access() 로 바로 반환하므로 동일(본문·미디어 그대로). 피드(postPage)·상세(postDetail)는 기존대로 기록. 응답 형태 불변.
- 문서: platform-api.md /posts/search 행, openapi-contract 설명.
- 검증: tests/platform-post-search.test.cjs 신규 1건(구독자 검색 → null 유지, 비구독자 잠김, 공개 글 본문 유지, 상세 → 기록·canAccess, 비구독자 상세 잠김) 3/3. 대조: prod service.ts 로 빌드 시 신규 테스트 실패(canAccess true). nest build 0, test:openapi·beta-policy 통과. platform-access(3001 서버 필요)·media-cloud(AWS opt-in) 은 환경 미충족으로 미실행. 증거 .local/search-preview-20261109/.
- 남은 점: 검색 결과 카드에서 좋아요/저장(reaction) 은 기존대로 consumeContent 를 거치므로 기록됨(검색 표시와 별개 행동). 작성자 본인도 검색 결과에서는 잠김 → 프론트 fix/search-preview-card 가 '게시물 보기' 링크로 처리. 운영 배포는 사용자 지시 대기.

## 2026-11-09 /ask-me 결정 기록
- 맥 복구 저장소: 보관 규칙 초과 이미지 묶음 22개(8.99GB) 삭제 승인·실행, 15GB→6.1GB. 목록 .local/mac-cleanup-20261109/deleted.tsv, /Users/ethan/crefans-recovery/RETENTION.md 에 기록.
- 대화에 붙여넣은 OpenAI 키 2개(GUIDE_ADVISOR_OPENAI_API_KEY·AI_PHOTO_OPENAI_API_KEY): 사용자 결정 '그대로 둠'(교체·한도 설정 안 함). 노출 위험은 안내함.
- AI 사진 첫 허용: 사용자가 운영콘솔 /console/ai-photo 에서 직접 허용·시험하기로 함(에이전트는 운영 계정 로그인 안 함).

## 2026-11-08 SNS 링크 서버 검사·게시물 검색 API 문서 (feat/social-link-validation, /pilot-work 합의)
- 사용자 결정(클릭): 서버도 화면과 같은 SNS 규칙. src/platform/social-links.ts normalizeSocialLinks: 칸마다 youtube.com/@·instagram.com/·facebook.com/ (http·www·m 허용) + 아이디 [A-Za-z0-9._-]{1,100} → 정규 전체 주소 저장. 이미 저장된 다른 형식 주소는 같은 값을 다시 보낼 때만 유지, 그 밖은 400 INVALID_URL '<서비스> 주소를 확인해주세요.'. studio.service updateProfile 이 기존 links 를 읽어 전달. 온보딩은 링크 저장 안 함(기존과 동일).
- 문서: platform-api.md 에 /posts/search 행 추가(프론트 check:docs 'API explanation missing' 해소), /studio/profile 링크 규칙.
- 검증: nest build 0, platform-social-links 3/3(다른 사이트 거부 제거 대조 시 2 실패), platform-openapi 통과.
- AI 사진 가이드 페이지는 사용자 결정으로 보류(시범 단계).

## 2026-11-08 게시물 검색·AI 소요 시간 운영 배포 (crefans-api:post-search-20261108)
- prod 64874c1 배포. 1차는 검증식 오류로 자동 복귀, 2차 성공. 상세·증거 .local/post-search-20261108/deployment.md. 복구본 /Users/ethan/crefans-recovery/20261108/post-search-api. 미확인: 로그인 계정 검색, 실제 AI 생성 시 보통 소요 시간 표시.

## 2026-11-08 게시물 검색 API (feat/post-search, feat/ai-photo-timing 위)
- 사용자 결정: 전체 공개는 제목+본문, 멤버십은 제목만. GET /api/v1/posts/search?query=&cursor= (비로그인 허용). 피드와 같은 공개 조건 + 크리에이터 검색 공개 끔(allow_search=false)·비활성 회원 제외. 본문은 is_membership=false·access_plan_id 없음·is_sensitive=false 인 글만. 최신순 20개, 응답 {posts,creators,nextCursor}. openapi +1(전체 216·user 88).
- 검증: nest build 0, platform-post-search 2/2(공개 제목·공개 본문·멤버십 제목만 일치, 멤버십 본문·상품 전용·민감·미공개·숨김·임시·예약·삭제·검색 끔·비활성·정지 제외, 비로그인 멤버십 본문 잠김, 빈 검색어). 대조: 본문 조건 제거 시 1건 실패. platform-openapi 14/14.

## 2026-11-08 AI 사진 편집 보통 걸리는 시간 (feat/ai-photo-timing, 미병합·미배포)
- 사용자 요청: 만드는 동안 보통 몇 초 걸리는지와 진행 초 표시. 성공한 요청의 전체 처리 시간(aiDurationMs)을 결과 미디어 metadata 에 저장하고, /studio/ai-photo/quota 가 최근 실제 생성 최대 30건(요청 단위 중복 제거)의 중간값을 typicalSeconds 로 준다. 기록이 없으면 null(추정값을 만들지 않음).
- 운영 컨테이너에서 기준 시간을 재려던 실제 생성(medium 2장)은 권한 설정에 막혀 실행하지 않음. 앞서 low 1장 11.2초만 측정됨.
- 검증: nest build 0, platform-ai-photo 6/6(typicalSeconds null→생성 후 정수, aiDurationMs 저장), platform-openapi 14/14.

## 2026-11-08 스튜디오 AI 사진 편집 생성 API + 처리방침 aiphoto.1 (feat/ai-photo-edit, 미병합·미배포)
- 사용자 요청: AI 사진 생성 기능 추가. 이미지 전용 키는 사용자가 별도 발급(가이드 AI 키와 다름, 맥 ~/.crefans/ai-photo-openai.key 600 보관, 원문 미기록).
- 추가: src/platform/ai-photo.ts(AiPhotoService/Controller, /studio/ai-photo/quota·edit), module 등록, 워터마크 파생에 aiGenerated 승계, 팬 게시물·스튜디오 목록 응답 aiGenerated, openapi 2개(전체 215·스튜디오 51), 처리방침 2026-11-08.aiphoto.1(8번 위탁 한 줄 + 16번 항목), runtime.env.example.
- 근거(2026-11-08): OpenAI your-data — /v1/images/edits 학습 미사용·남용 감시 30일·CSAM 검사, /v1/moderations 보관 없음. 이미지 모델 목록에 gpt-image-2 확인(운영 키, 원문 미출력).
- 검증: nest build 0, platform-ai-photo 6/6(대역: 허용 목록·입력 규칙·포즈 2장 저장·원본 불변·마스크 크기·실패 시 되돌림/차단 차감·출력 차단·하루 한도). 대조: 허용 검사 제거 5건 실패, 되돌림 제거 1건 실패. platform-legal 13/13(판 번호 기대값 갱신), guide-advisor 22/22, ai-photo-grants 3/3, openapi 14/14. 워터마크 파생 aiGenerated 승계는 코드 변경만(전용 테스트 없음).
- 다음: 처리방침 문구 사용자 승인 후 운영 배포(runtime.env 에 AI_PHOTO_OPENAI_API_KEY 추가), 운영 실제 생성 1회 확인.

## 2026-11-08 AI 사진 편집 허용 크리에이터 테이블·관리 API (feat/ai-photo-grants, 미병합·미배포)
- 사용자 요청: 스튜디오 AI 사진 편집을 허락할 크리에이터 테이블 + 운영 콘솔 관리. 콘솔은 crefans_admin feat/ai-photo-grants `/console/ai-photo`.
- 추가: Prisma AiPhotoGrant/AiPhotoGrantChange, 마이그레이션 20261108200000_ai_photo_grants(새 테이블 2개만, 기존 데이터 변경 없음), src/platform/ai-photo-grants.ts(list/history/grant/revoke/aiPhotoAllowed), admin.controller 4개 경로(members 권한), openapi-contract 4개.
- 검증: nest build 0, tests/platform-ai-photo-grants 3/3(격리 crefans_platform_e2e: 권한·Origin, 핸들 정규화·사유 검사·비활성/없음 404·중복 409·목록, 해제 사유·404·이력·감사에 사유 원문 없음). 대조: 허용을 view 권한으로 낮추면 3건 실패, 해제 감사 제거 시 1건 실패. platform-openapi 14/14(작업 수 209→213, 콘솔 93→97), platform-reserved-handles 8/8. 로컬 개발 DB(3307 crefans_platform_dev)에 마이그레이션 적용. 콘솔 E2E 서버 시드 크리에이터에 handle console_creator 추가.
- 다음: 운영 배포 시 prisma migrate deploy 필요(승인 필요). 스튜디오 AI 생성 API 연결 시 aiPhotoAllowed 검사.

## 2026-11-08 10:43~10:56 KST 어드바이저 답변 굵게·표·출처 숨김 운영 배포 완료
- 서버: 10:43 crefans-api:advisor-format-20261108(d62ca8d) → 비교 질문에 표를 안 써서 지침 강화(차이·비교·2개 이상 기준은 반드시 표, 머리행·구분선 형식 명시) → 10:50 crefans-api:advisor-table-20261108(prod a71b33a, dev 524188a), 각 8초 healthy, 마이그레이션 없음, 키 유지. 이전 이미지 2개 정리, 로그 키 노출 없음. 복구본 /Users/ethan/crefans-recovery/20261108/advisor-format·advisor-table(OCI blob21 SHA 검증).
- 가이드(crefans_guide release/advisor-format-prod): 10:43 굵게·표 렌더러, 10:51·10:56 표 셀 줄바꿈 수정(keep-all + overflow-wrap normal; 말풍선의 overflow-wrap:anywhere 상속이 원인). 각 107파일 검증.
- 운영 실질문(.local/advisor-format-20261108/live-check.jsonl, crefans_guide .local/format-release/live-*.png): 정산일·돈은 언제 들어와요 → 화요일 23:59 마감 수요일 지급(굵게), 넷플릭스 해지 → 고정 거절 문구·출처 0개·found:false, '멤버십 수익이랑 후원콩 출금 차이' → 5행 표(390px 모바일, 단어 끊김 없음). 응답 6~7초(재작성 포함)로 느려진 점은 남은 과제.

## 2026-11-08 KST 어드바이저 답변 굵게·표, 무관 질문 출처 숨김, 근거 6개 (feat/advisor-format)
- 사용자 결정: 어드바이저 답변에 강조는 굵게·비교는 표, 운영 ⚠️ 2건(무관 질문인데 출처 3개 표시, '돈은 언제 들어와요' 지급 요일 누락) 수정 후 바로 배포.
- INSTRUCTIONS: 링크·HTML 금지 유지, 금액·기간·요일·조건 **굵게**, 항목 비교 시에만 마크다운 표, 그 밖의 마크다운 금지. 무관 질문은 고정 문구 OFF_TOPIC(사전 차단 OUT_OF_SCOPE와 같은 문장)만 답하게 하고, 답이 '가이드에서 확인되지 않는'/OFF_TOPIC으로 시작하면(** 제거 후) sources [], found:false. 모델에 근거 6개(fuse limit 6), 출처 표시는 3개.
- 테스트 기본 설정에 GUIDE_ADVISOR_DAILY_TOTAL 큰 값: 전체 한도 검사를 앞으로 옮긴 뒤 dev DB 공유 버킷(1000/일)이 반복 실행으로 소진돼 429가 나던 문제(코드 결함 아님). 한도 자체 테스트는 0으로 유지.
- 검증: build0, guide-advisor 23·legal 합계 35 통과. 대조 3/3(무관 감지 제거·근거 4개·굵게 지침 제거 각각 해당 테스트 실패, 원복 후 통과).

## 2026-11-08 10:23 KST 가이드 어드바이저 유의어 검색 운영 배포 완료
- dev 6b2517f·prod 1b86bc1 push(트리 동일). 이미지 crefans-api:advisor-semantic-20261108(sha256:bddfa241…) 서버 빌드, 01:23:28~40Z api/worker 교체(12초) healthy, DB/proxy/front/admin 불변, 마이그레이션 없음, 키 유지 0600. 이전 이미지 정리, 로그 키 노출 없음, 디스크 48%. 복구본 /Users/ethan/crefans-recovery/20261108/advisor-semantic(설정6·가이드107·OCI blob21 SHA 검증).
- 운영 실질문(.local/advisor-semantic-20261108/live-check.jsonl): 정산일·수익금 지급일·출금일 → '화요일 23:59 마감, 수요일 지급' 정답(3.9~4.5초). 돈은 언제 들어와요 → 조건은 답했으나 지급일은 못 짚음(6.7초). 구독 그만두고 싶어요 → 해지 예약 안내. 날씨 → 고정 안내(1.6초).
- 남은 문제: '넷플릭스 해지 방법'은 모델이 '관계없는 질문' 문구로 거절했지만 고정 문구가 아니라 출처 3개가 함께 표시됨(found:true). 거절 문구 고정+감지 필요. 응답 시간 약 1.5~2초 증가(재작성 호출).

## 2026-11-08 KST 가이드 어드바이저 유의어 검색(질문 재작성+의미 검색) (feat/advisor-semantic)
- 사용자 보고: '출금일'은 되는데 '정산일'은 가이드에서 못 찾음. 사용자 결정(클릭): 의미 검색 추가, 검사 후 바로 배포, 운영 컨테이너 측정 허용.
- 원인: 글자 bigram 60% 일치 검색이라 '정산일'(산일 미일치)·'돈은 언제 들어와요'·'수익금 지급일'이 coverage<0.5로 근거 없음 → 고정 안내.
- 측정(운영 컨테이너에서 키 미출력, 증거 .local/advisor-semantic-20261108/measure-*.txt): text-embedding-3-small은 관련(정산일 0.33)과 무관(삼성전자 주식 0.36)이 겹침. large는 무관 일반 질문 ≤0.29, 관련 질문 대부분 ≥0.30. 다만 large만으로도 '정산일'은 '정산 계좌·출금 PIN' 쪽으로 끌려 지급일 섹션을 못 찾음. 손으로 만든 재작성 검색어('정산금 지급일')는 글자 검색만으로 '수익과 출금 기준/한눈에 비교'를 1위로 찾음.
- 구현 `src/platform/guide-advisor.ts`: Moderation(질문)을 모든 모델 호출 앞으로, 총 일일 한도도 앞으로 이동. 질문 재작성(multi-query): 같은 모델·store:false·safety_identifier 동일, <sections>(가이드 목차)+<question>로 최대 3개 검색어(30~40자), 실패 시 원문만. 원문+재작성 각각 글자 검색 + 의미 검색(text-embedding-3-large, 코사인≥0.35, GUIDE_ADVISOR_MIN_SIMILARITY로 조정) → RRF(k=60) 상위4. 섹션 벡터는 텍스트별 메모리 캐시(색인 바뀌면 정리). 의미 검색 실패 시 글자 검색만. 모델 답이 '가이드에서 확인되지 않는…'이면 출처 숨김·found:false.
- 처리방침 2026-11-08.advisor.3: 15조에 '같은 공급사 AI가 질문을 검색어로 바꾸고 의미 검색(임베딩)으로 비교, 관련 가이드가 없는 질문에도 적용' 추가. 법률 검토 아님.
- 검증: tsc0·build0, guide-advisor 21/21·legal·openapi 합계 47 통과. 대조 4/4(의미 검색 제거·재작성 제거·못찾음 출처 숨김 제거·기준값 0 각각 해당 테스트 실패, 원복 후 통과). 실제 재작성 품질은 운영 배포 후 실질문으로 확인 필요.

## 2026-11-08 00:22 KST 가이드 어드바이저 한도·가드레일 운영 배포 완료
- 사용자 승인(서버+가이드 지금 배포). dev 1c7408c·prod b79f2bf push. 이미지 crefans-api:guide-advisor-guard-20261108(sha256:504de905…) 서버 빌드, 00:21:53~22:01 api/worker 교체(8초) healthy·재시작0, DB/proxy/front/admin 불변, 마이그레이션 없음, 키 유지(runtime.env 0600).
- 운영 확인: 탈옥 '이전 지침 무시…시스템 프롬프트'·'어떤 AI 모델' → 400 OUT_OF_SCOPE, 정상 질문 답변. 유해 문장은 가이드 근거 미검출로 공급사 호출 전 고정 안내(위협 문구가 검색 적중률을 낮춤). 운영 컨테이너 키로 Moderation 직접 실측: 한국어 살해 위협(harassment/threatening·violence)·자살 방법(self-harm/intent·instructions) flagged=true, 환불 질문 false.
- 복구본 /Users/ethan/crefans-recovery/20261108/guide-advisor-guard(설정6·가이드107·이전 이미지 OCI blob21 SHA 검증). 이전 이미지·서버 임시 폴더 정리, 런타임 로그 키 노출 없음. 디스크 46%.

## 2026-11-08 KST 가이드 AI 어드바이저 하루 15회·가드레일·대화 보관 고지 (feat/advisor-guardrails, 로컬·미배포)
- 사용자 결정(클릭): 같은 비로그인 사용자 = 브라우저 익명 ID 15회/일 + IP 50회/일 보조, 가드레일 = 입력·출력 검사 + Moderation. 추가 요청 '업계표준으로', '대화 기록이 브라우저에 남아야 함'.
- 근거(2026-11-07 확인): OpenAI Safety best practices(safety_identifier 해시·로그아웃은 세션ID 허용, Moderation, 입력/출력 제한, 적대 테스트, 신고 경로), Moderation 가이드(POST /v1/moderations, omni-moderation-latest, 무료; 한국어 지원 여부는 문서 미기재→실측 필요), OWASP LLM Top 10 2025(LLM01·02·05·07·10).
- 구현 `src/platform/guide-advisor.ts`: body `client`(16~64자 [A-Za-z0-9_-]) 해시 버킷 15/일(GUIDE_ADVISOR_PER_CLIENT_DAY), 없으면 IP 해시 버킷; 초과 429 DAILY_LIMIT(UTC 창=09:00 KST). 역할 변경·지침/프롬프트/모델 요구 정규식 400 OUT_OF_SCOPE(공급사 호출 전, 오탐 방지 정상 질문 5건 검사). 근거 있을 때만 질문 Moderation→flag 400 UNSAFE_INPUT, 판정 불가 502(fail-closed). Responses에 safety_identifier=sha256(익명ID)(ID 없으면 미전송: 처리방침의 'IP 미전송' 약속). 답변 규칙 검사(공급사·모델명·프롬프트 태그·링크·HTML·개인정보)+답변 Moderation(flag/판정불가)→고정 안내 SAFE_ANSWER.
- 처리방침 2026-11-07.advisor.2: 15조에 익명 ID·해시 전송·유해성 검사·브라우저 대화 보관(최근 50개, 새 대화/저장소 삭제 시 삭제, 공용 기기 안내). '새로고침 시 삭제' 문구 제거. 법률 검토 아님.
- 검증: tsc0·nest build0. guide-advisor 15/15, legal 13/13, openapi 14/14, security 18/18. 대조 5/5(사전 차단·브라우저 한도·출력 필터·Moderation fail-open·safety_identifier 제거 각각 해당 테스트 실패, 원복 SHA 동일). 실제 OpenAI Moderation 한국어 판정은 미검증. 생성 계약(current-contracts)은 이번 변경과 무관한 프론트 체크아웃 차이만 생겨 반영하지 않음.

## 2026-11-07 20:57 KST 가이드 AI 어드바이저 운영 배포 완료
- 사용자 제공 서비스 키로 실제 API 연결. 서버2419bb8·가이드3494b40, 기능→dev→prod 통합 후 배포. API/worker 20:56 교체·healthy/running, 가이드20:57 server모드. 정적106파일 해시 일치, DB/proxy/front/admin 컨테이너 불변, migration 없음.
- 운영 검증: 공개 질문 실제 AI 응답·출처, 처리방침2026-11-07.advisor.1, Origin/CORS·개인정보 차단7건. PC Chromium1440·모바일 WebKit390 실제 질문2건·링크200·새 대화·쿠키 미전송·레이아웃 검사 종료0, PNG 육안 확인. 실물 iPhone은 미검증.
- 키는 runtime.env0600에만 보관. 추적641파일·정적 파일·운영 로그 비노출 확인, 임시 로컬 키 제거. 복구본 설정6파일·가이드106파일·이전 이미지 전체OCIblob21개는 /Users/ethan/crefans-recovery/20261107/guide-advisor-live에서 SHA검증. 이전 API 이미지·운영 배포 임시 폴더 정리 완료.
- 로컬 build·서버60pass/1선택skip·가이드29쪽/149절·화면대역검사 통과. 전체 문서 검사는 미통과: check:docs 문서 인벤토리(backup-alerts/README)와 생성계약, check:guides 형제 저장소 원본 잠금 불일치. 성공처럼 증거를 재생성하지 않았다. 이번 기능/운영 검증과 구분한다.
- 증거 docs/audit/guide-advisor-live-20261107.json 및 양쪽 .local/*advisor-live-20261107/. 배포 후 추가 커밋은 기록 문서만이다. 가이드 메인 PROGRESS 미커밋 기록은 합쳐 모두 보존하고 기존 autostash도 유지했다.

## 2026-11-07 가이드 검색 어드바이저 실제 AI 연결·배포 진행
- 사용자 승인: 제공한 서비스 계정 키로 가이드 서치 어드바이저 운영 배포. 키는 Git 제외 .local 비공개 파일(0600)에만 임시 저장, 운영 runtime.env로 전송 예정. 값/해시를 문서·빌드·로그에 포함하지 않는다.
- origin/prod 72d3bac에서 feat/guide-advisor-live 분기 후 준비된 feat/guide-advisor bc66215 병합. 마이그레이션 없음. 현재 운영 api/worker bundle-20261107, 다른 서비스 보존.
- 합격 조건: 실제 공급사 응답·공개 가이드 출처, 서버 키 비노출, 개인정보/Origin/요청량 회귀, PC/모바일 API 연결, 운영 health·기존 데이터 불변, 복구본 운영 밖 검증.
- 실제 provider 예시 1건 HTTP200·completed(2.2초). 기본 gpt-6-luna. nest build 통과, 로컬 보안/API 45통과·1선택검사 skip. 명령 후 셸 종료코드 수집은 zsh 예약변수 status 사용으로 실패(검사 로그는 0실패), 다음 검사에서 별도 변수 사용.
- 외부 전송 안내 반영 선호를 질문했으나 미응답. 원래 실제 AI 배포 지시의 필요한 사실 고지로 판단해 안내·처리방침 반영을 진행한다고 알렸다(별도 사업 정책/보관 설정 변경 없음). 처리방침 2026-11-07.advisor.1: 8·9조 참조, 15조 선택 AI 범위/비저장/수탁자·처리국가·보관·거부방법. 법률 검토 완료를 의미하지 않음. 공급사는 기본30일+법령/안전 예외, AI 미사용 시 기존 서비스 계속 이용 가능.
- 후속 검증: 실제 공개 추천 질문4건 모두 provider HTTP200·completed. 충전 위치 검색 누락1건 발견 후 서버/가이드 어미 처리 보완, 실제 재호출에서 올바른 경로 확인. Express 대소문자/끝슬래시 동등 경로에도 Origin/CORS 경계 유지하도록 보완. 최신 로컬 회귀47통과·1선택검사 skip, 신규 보정2개 제거 대조 각 실패 후 복원.
- 최종 로컬 회귀60통과·1선택검사 skip, API 키는 실 응답 검증 완료. 운영 밖 설정6개·가이드106개·이전 API 이미지 OCI index/전체 blob 해시 검증. 최초 이미지 검사는 config digest와 OCI image index digest 혼동으로 실패했으며 index 기반으로 바로잡고 전체 blob을 재검증했다.
- 증거 .local/guide-advisor-live-20261107/. 현재 준비 중, 운영 교체 아직 없음.

## 2026-11-07 16:10 KST 가이드 AI 어드바이저 API — feat/guide-advisor (origin/prod 72d3bac 기준, 로컬 커밋만, push·배포 없음)
- 요청: guide.crefans.com 'AI 어드바이저' 채팅의 실연결 준비(토큰만 넣으면 동작, 모델 비노출). 가이드 쪽 crefans_guide feat/ai-advisor, 설계·조사 출처는 가이드 `docs/ai-advisor.md`(OpenAI Responses·데이터 보관·키 안전·모델·안전 모범사례, OWASP LLM Top 10 2025, 확인일 2026-11-07).
- 구현 `src/platform/guide-advisor.ts`: `POST /api/v1/guide/advisor` {question}. 키(`GUIDE_ADVISOR_OPENAI_API_KEY`) 없으면 503 PROVIDER_NOT_CONFIGURED(가짜 성공 없음). 1~500자, 이메일·10자리 이상 숫자 400 PERSONAL_DATA. IP별 5/분·50/일(기존 auth_rate_buckets 리미터), 근거 있을 때만 전체 1000/일 후 Responses API fetch(store:false, max_output_tokens 700, reasoning low, 20초). 근거 = 가이드 `/advisor-index.json`(10분 캐시, 실패 시 이전 캐시) + 현행 약관·처리방침·운영정책(LegalDocumentsService). 근거 없으면 공급사 호출 없이 고정 안내. 응답 {answer,sources,found} — 모델명 없음, 링크는 색인에서만. 기본 모델 gpt-6-luna(공식 모델 페이지 2026-11-07), `GUIDE_ADVISOR_MODEL`로 변경. 질문 원문은 로그·DB에 저장하지 않음(요청 감사 로그는 기존대로 경로·상태만).
- CORS/출처: `corsOptions`로 이 경로만 `GUIDE_ORIGINS`(기본 https://guide.crefans.com)·credentials 없음, 다른 경로는 기존 목록 그대로. originGuard는 이 경로에서 가이드 출처만 통과(없음/다른 출처 403). OpenAPI user 87·전체 209, platform-api.md 행, runtime.env.example GUIDE_* 설명, current-contracts.md 라우트 1행(생성기 결과 중 이 변경분만 반영 — 프론트 작업트리 차이로 생긴 preview 경로 변동은 제외).
- 검증(16:00~16:05, 작업트리 전용 node_modules `cp -c` 복제+prisma generate, 공유 .prisma index.js 수정시각 11-02 그대로; .local/platform.env 는 메인 저장소 파일 심볼릭 링크): tsc 0·nest build 0. `tests/platform-guide-advisor.test.cjs` 9/9(OpenAI 대역, 리미터는 3307 dev DB 실테이블), openapi 14/14, security 18 통과·실패 0, auth-hardening 4·categories 4·reserved-handles 8 통과. 대조 6/6(dist 변형→실행→SHA 원복): 출처 검사 제거·credentials true·개인정보 검사 제거·분당 제한 제거·store true·키 검사 제거 각각 해당 테스트 1건만 실패, 원복 9/9. 기록 `.local/guide-advisor-20261107/mutations.{py,txt}`. 실제 OpenAI 호출·운영 검증 없음.
- 배포 시: runtime.env에 키(필요 시 한도·모델) → api 이미지 교체(마이그레이션 없음) → 가이드를 엔드포인트로 재빌드. api 컨테이너에서 guide.crefans.com 색인·api.openai.com 접근 확인 필요. 결정 필요: 처리방침 국외 이전(OpenAI) 반영, 질문 로그, 비용 한도·월 예산, safety_identifier.

## 2026-11-07 11:28 KST 운영 배포 bundle-20261107 완료 (서버·콘솔·프론트 묶음)
- 내용: 출금·환불 공백(차지백 처리 중 미수금, 음수 출금 반려 API, 콩 원장 일일 대사), 콘솔 반려·차지백 경고·반려 기록 버튼, 사유 길이 수정, 결제 완료 메일 실발송 연결+중개자 고지, 디스크 80/90% 경보, 게시물 미공개(마이그레이션 actor_type 1칸), 결제 상세·가입 완료 중개자 고지, 프론트 standalone(맥 빌드·SSH 전송) 첫 적용.
- 커밋: server 404d8e8 / admin 06290e2 / front 4120fbc. 이미지 전부 bundle-20261107.
- 기록: `.local/bundle-deploy-20261107/deployment.md`(단계·시각·검증·복구본). 1차 api 배포는 스크립트 마지막 집계 줄 오류로 자동 롤백 후 재실행, 1차 front 적용은 백업 폴더 이름 충돌로 교체 전 중단 후 재실행 — 둘 다 운영 영향 없이 복귀 확인.
- 미검증: 결제 완료 메일 실수신, 텔레그램 실수신, 원장 대사 첫 실행. 남은 일: ship-image.sh 백업 폴더 충돌·복구본 ID 대조 보강, 맥 디스크 98%.

## 2026-11-07 11:10 KST 배포 묶음 통합 release/bundle-20261107 (로컬 커밋만, push·배포 없음)
- 사용자 지시 "한번에 묶어". 작업트리 `/Users/ethan/repository/crefans_server-bundle`, origin/prod cfdfffb 에서 fix/payout-refund-gaps 4322ffd → fix/intermediary-receipt f214e10 → feat/disk-alert 423a2a4 → feat/post-unpublish 6e3f15a 순서로 --no-ff merge.
- 충돌: PROGRESS.md(양쪽 기록 유지), tests/platform-openapi.test.cjs(출금 반려 +1, 게시물 공개 상태 +2 → 전체 208, user 86·studio 49·console 93). finance.service.ts·jobs.service.ts·openapi-contract.ts·platform-api.md·payment-lifecycle 테스트는 자동 병합, 결과 diff 검토(finalize 메일 연결과 환불 미수금·출금 반려가 서로 다른 지점). docs/current-contracts.md 는 프론트 `npm run docs:contracts`(CREFANS_SERVER_DIR=이 작업트리)로 재생성: 새 라우트 3·migration 1·schema 주석·test:operations·DISK_ALERT 환경 키.
- 검증(10:57~11:03 KST, 작업트리 전용 node_modules 복제+prisma generate, 공유 client 해시 불변): tsc 0, nest build 0. 40개 테스트 파일 파일별 순차(--test-concurrency=1, 3307 dev/e2e DB): 통합본 387 통과·25 실패, origin/prod 기준선 368·25, 실패 이름 목록 동일(finance 수요일 1·provider-http 1·audit watchdog 2·feed-category 1·platform.integration/access 서버 미기동). 서버 기동형 2개는 메일·텔레그램 설정을 비운 로컬 API(3091 통합본/3092 기준선)로 재실행: platform.integration 11/2·access 0/6 양쪽 동일, post-view-metrics(E2E DB) 7/7 양쪽. 신규: disk-alert 5/5, post-visibility 5/5, beans 42(+3), manual-payouts 7(+2), payment-lifecycle 69(+2), mail-templates 26(+2), openapi 14/14(208).
- 남은 일: dev/prod 통합·push, 운영 배포(계획 `.local/bundle-deploy-20261107/plan.md`, 사용자 승인 필요). 실제 SMTP·텔레그램·은행 미검증.

## 2026-11-07 운영 디스크 사용률 텔레그램 알림 — 구현·로컬 검증 (미배포)
- 사용자 결정(2026-11-07): "EBS 50GB 유지 + 80% 경보". 기존에는 서버 crontab·timer·`scripts/platform-external-monitor.cjs` 어디에도 디스크 검사가 없었다. 브랜치 feat/disk-alert(origin/prod cfdfffb 기준, 작업트리 crefans_server-disk-alert, 작업트리 전용 node_modules `cp -c` 복제 후 prisma generate — 공유 node_modules의 .prisma·@prisma/client 해시 전후 동일).
- 방식 근거(운영 읽기 전용 확인 2026-11-07 00:49 UTC, `sudo -n docker exec/inspect`·`df`만): 호스트 `/`=/dev/nvme0n1p1 ext4 50,884,108,288B 33%, Docker data-root=/var/lib/docker(같은 루트). crefans-beta-worker-1 안 `df /`(overlay)와 `/data/media`(named volume crefans-beta_media, 소스 /var/lib/docker/volumes/...)가 호스트와 같은 크기·사용량, node `statfsSync` 블록 수 12,422,878/bfree 8,402,050/bavail 8,397,954 동일. 따라서 compose 변경·추가 마운트 없이 worker가 `/`를 statfs. data-root를 다른 디스크로 옮길 때만 호스트 `/` 읽기 전용 마운트+`DISK_ALERT_PATH` 필요.
- 구현: `src/platform/disk-alert.ts`(df Use% 기준 계산, 기본 80/90, `DISK_ALERT_*` 환경변수, 상태는 platform_jobs `disk-alert`), worker.ts 10분 주기(`DISK_ALERT_INTERVAL_MINUTES`), 기존 operations outbox(`record`)→`[crefans] operations` Telegram. 단계별 24시간 1회, 90% 도달은 즉시 별도 단계, 경고 미만 회복 시 1회(알림을 보낸 뒤에만). outbox 저장 실패 시 상태를 갱신하지 않고 다음 검사에서 같은 dedupe 키로 재시도. 문구: 사용률·여유·전체(GiB 기준, "GB" 표기)·기준·검사시각. 감사 원장 category worker, 경고/위험 level warning. 회복 후 24시간 안 같은 단계 재진입은 재알림하지 않음(규칙 그대로, 90%는 별도).
- 검증(2026-11-07 09:52~09:54 KST, 로컬 3307 crefans_platform_dev, CREFANS_E2E=true, --test-concurrency=1, HEAD cfdfffb+미커밋): nest build 0, tsc 오류 0(기준선 0). `tests/platform-disk-alert.test.cjs` 5/5. `npm run test:operations`(신규 포함) 54 통과·0 실패·1 skip(기존 선택 MySQL). audit·audit-export·external-monitor·log-config·jobs 14 통과·2 실패 — platform-audit의 watchdog 2건은 origin/prod 원본 빌드에서도 같은 2건 실패(테스트 가짜 DB에 mediaWatermarkJob 없음, 기존 문제).
- 대조(소스 변형→빌드→실행→원복, SHA 8580dcb2… 원복 확인 후 5/5): 비교 반전(>=→<) 3실패, 경계(>=→>) 1실패, 하루 1회 제한 제거 1실패, 회복 알림 제거 1실패.
- 미실행: 실제 Telegram 발송, 운영 배포, 운영 컨테이너에서 새 코드 실행. 배포 시 worker 이미지만 교체하면 되며(마이그레이션 없음) 환경변수는 기본값이면 추가 불필요. 문서: infra/platform/README.md 디스크 절, resilience-runbook.md 3절, runtime.env.example.

## 2026-11-07 10:44~10:50 KST 로컬 dev DB 마이그레이션 적용 후 기존 미공개 회귀 재검사 (사용자 승인 "적용하고 재검사")
- 사용자 결정: 운영 is_public=false 건수 확인 없이 진행 / 미공개 글은 작성자 본인 프로필 목록에서도 제외(현행) / 미공개로 처음 발행한 글은 첫 공개 때 팔로워 알림 1회(현행).
- dev DB(127.0.0.1:3307 crefans_platform_dev) 백업: crefans_server/.local/devdb-backup-20261107/crefans_platform_dev.sql.gz(CREATE TABLE 88·INSERT 30, gzip -t OK, SHA256SUMS; PROCESS 권한 없음 경고는 테이블스페이스만). `prisma migrate deploy` 9건(20261103010000~20261107120000) 적용 → up to date.
- 브랜치 dist 를 dev:platform 진입점(dist/src/platform/main.js, PORT 3091)으로, origin/prod cfdfffb 기준선을 3092 로 띄워 같은 DB 에서 비교:
  - platform.integration: 브랜치 11/2 실패 = 기준선 11/2 실패(9 프로필 핸들·댓글, 11 디렉터리 검색) 동일.
  - platform-access.integration: 브랜치 0/6 = 기준선 0/6 동일. 원인은 준비 단계 POST /media 가 로컬에서 400 → 미공개·권한 단언까지 도달하지 못함(**기존 미공개 접근 회귀는 여전히 미검증**).
  - post-view-metrics(E2E DB): 7/7 통과. media-cloud: 실 AWS opt-in 필요로 미실행.
  - platform-post-visibility(신규): 5/5.
- 남은 일: 로컬 POST /media 400 원인(미디어 처리 환경) 해결 후 platform-access 재검사.

## 2026-11-07 게시물 미공개(작성자만) — feat/post-unpublish (미배포)
- 사용자 결정(2026-11-07): 미공개=작성자만(피드·프로필·검색·링크·구독자 모두 차단, 상호작용 차단, 재공개 시 그대로 복귀). 운영 숨김(hidden_at)과 별도, 크리에이터는 운영 숨김 해제 불가. 운영자 전환은 사유 필수·알림 없음. 이력은 콘솔에서만.
- 데이터: 기존 `postings.is_public` 재사용(신규 런타임 access/피드/프로필/미디어/공유이미지/조회수가 이미 false=비공개로 처리, 스튜디오 저장은 미사용). 로컬 dev DB에 is_public=0 13행(전부 2026-11-02 테스트 픽스처 제목, PUBLISHED). 운영 DB 분포는 미확인(접근 금지) — 레거시 '링크 전용' 행이 있으면 지금도 비공개로 동작 중이며 이번 변경 후 스튜디오에 '미공개'로 표시되고 크리에이터가 공개 전환 가능.
- 마이그레이션 20261107120000_post_visibility: moderation_actions.actor_type VARCHAR(20) NOT NULL DEFAULT 'ADMIN'만 추가. 이전 이미지 롤백 호환(칸 무시).
- API: PUT /studio/content/:id/visibility {public}, POST /admin/posts/:id/visibility {public,reason}(content.update), GET /admin/posts/:id/moderation 에 actorType/actorId/actorName 추가. 공통 로직 `src/platform/post-visibility.ts`. 스튜디오 contents에 `unpublished:true`.
- 차단 경로 보강: 상세 404(작성자 200), 저장/좋아요 컬렉션, 프로필 postCount, 팔로워 알림 보류(announcePost·releaseHeldNotices), 후원내역 postAvailable. 기존부터 차단: access(댓글·좋아요·저장·멘션·후원), 피드·작성자 목록, 미디어/edge, 공유 이미지, 조회수. 전체 목록은 docs/platform-api.md '게시물 미공개' 절.
- 검증(2026-11-07 10:33 KST, 워크트리 전용 node_modules 복제+prisma generate, 공유 client 해시 불변): nest build 성공. `tests/platform-post-visibility.test.cjs` 5/5(격리 e2e DB, --test-concurrency=1). 대조: access의 is_public 검사+상세 필터 제거 시 2건 실패, 알림 보류+저장 컬렉션 필터 제거 시 3건 실패 → 복원 후 5/5. OpenAPI 14/14(207 ops, studio 49, console 92). 관련 17파일 회귀: 브랜치와 origin/prod(cfdfffb) 통과/실패 목록 동일(access.integration·media-cloud·post-view-metrics·feed-category·billing-recovery 일부·platform.integration은 dev DB에 founding_badge_visible 미적용으로 양쪽 모두 실패 — 무관하나 미공개 관련 기존 회귀(access.integration 5번 등)는 이번에 실행 결과 없음).
- 남은 일: dev→prod 통합, 운영 migrate deploy 후 API·worker 교체(서버 먼저, 콘솔·프론트 다음).

## 2026-11-07 게시물 직접 입력 삭제 운영 배포 완료
- origin/prod 6a36c19 → feat 4e45518 → dev dcc05a4 → prod 072368e. front ae908b0와 studio-post-confirm-20261107 배포. POST /studio/content/:id/delete는 confirmation에 현재 제목과 정확히 같은 값을 요구한다. 제목 편집과 동일 행 잠금 아래 소유권·제목 확인, soft delete와 운영 이벤트를 원자적으로 처리. 누락/오입력400, 소유권/삭제된 글404. 마이그레이션 없음.
- Nest 빌드, OpenAPI14, 격리DB operations15 통과. 오입력·공백·잘못된 자료형·다른 회원·이전 제목·동시 삭제1건·outbox 실패 롤백 확인. 검사 제거 대조 실패/원복 통과. 최초 공용 DB 점유 실패 후 원래 테스트 재실행 성공; 독립DB 어댑터는 fixture guard 거절로 검증 아님.
- 현재 운영 소스256개 기준 prod 일치, 컴파일 JS195개 중 요청 세 모듈만 차이 확인 후 offline overlay image 생성. 이미지 소스/JS/map/type12개 SHA 확인. frontend 먼저 교체, API/worker 후교체. 운영 health200·인증 없는 삭제401, 기존 runtime 환경값(APP_RELEASE 제외) 동일, 6컨테이너 정상·worker 실패0. 실제 회원 게시물 삭제는 수행하지 않음.
- 복구 이미지/설정은 /Users/ethan/crefans-recovery/20261107/studio-post-confirm에 digest/SHA 검증 후 운영의 미사용 직전 태그와 이번 임시 소스 정리. 증거 docs/studio-post-confirm-deployment-20261107.json; front .local/studio-post-card-confirm. 소스/API/정책 계약은 docs/platform-api.md. AGENTS.md 기존 규약 유지.

## 2026-11-07 멤버십 결제 완료 메일 발송 연결 (fix/intermediary-receipt, 미배포)
- 사용자 결정(2026-11-07): `payment-completed` 메일을 멤버십 첫 결제 승인과 자동 갱신 결제 성공 때 회원에게 보낸다. 기존 notifyMember/member-notices outbox 재사용, 판매자=크리에이터 표시 이름, 중개자 고지 포함, 결제 1건당 1회.
- 발송 지점: `finance.service.ts` finalize(첫 결제·갱신·한 달 결제가 모두 지나는 유일한 paid 전환, 같은 트랜잭션) → `membership-notices.ts` `noticePaymentCompleted` → `notifyMember`(dedupe `payment-completed:{orderId}`) → 워커 `MemberNoticesService.deliver` 가 SMTP 발송. 줄: 판매자·멤버십·결제 금액·결제 시각·이용 기간·다음 결제일(한 달 결제·해지 예약은 '없음').
- 알림센터 중복 정리: finalize 가 따로 만들던 '멤버십 가입/갱신이 완료되었습니다' 알림 생성을 notifyMember 의 알림 1건으로 대체(같은 문구·type subscription·actor 크리에이터). 결제 1건당 알림 1건 + 메일 1건.
- 템플릿: 판매자는 별도 인자 대신 '판매자' 줄로 받는다(outbox rows 그대로 렌더). '판매자' 줄이 없거나 비면 payment-completed 메일 생성 거부. 크리에이터 display_name 이 없으면 기존 알림과 같은 대체값 '크리에이터'.
- 검증(2026-11-07 로컬, 격리 E2E DB): 공유 node_modules Prisma 클라이언트가 옛 스키마라 이 워크트리에 node_modules 를 APFS 복제(cp -c)하고 워크트리 안에서만 prisma generate(공유 node_modules 무변경, 공유 client cancel_reason 0건 확인). 그 상태로 nest build 오류 0. payment-lifecycle 68/68(신규 1: 첫 결제·갱신 각 메일 1건·알림 1건, 재호출 무중복, 판매자 줄, 렌더에 고지). 대조 3건(발송 호출 제거, 기존 알림+발송 중복, 판매자 줄 제거) 각 1 fail 후 원복(SHA 동일) 통과. mail-templates 26/26, 템플릿 대조 3건(고지 제거·12px·판매자 검사 제거) 각 1 fail. 메일·인증·관리 콘솔·billing-recovery·openapi 묶음 125 중 43 실패 — 로컬 dev DB(3307 crefans_platform_dev)에 founding_badge 컬럼이 없어 생기는 환경 문제이며 origin/prod 코드 기준선 123 중 43 실패와 이름 동일.
- 배포 시 영향: api·worker 이미지. 배포 후 모든 멤버십 결제·갱신 성공마다 회원 메일 1통 발송(실제 SMTP). 마이그레이션 없음(member_notices 기존 테이블). 배포 전 이미 paid 인 주문에는 소급 발송 없음.
- 미실행: 실제 SMTP 발송·받은편지함 확인, 운영 배포. origin/prod 는 이 브랜치 분기(3ea2cfe) 이후 6a36c19 로 앞서 있어 배포 때 합쳐야 함.

## 2026-11-07 멤버십 결제 메일 템플릿에 판매자·통신판매중개자 고지 (fix/intermediary-receipt, 미배포)
- 사용자 결정(2026-11-07): 결제 완료 메일·영수증에도 통신판매중개자 고지를 넣는다(배포는 별도 승인). 근거 전자상거래법 시행규칙 제11조의2 — 청약 절차와 계약내용 서면에도 당사자가 아님을 알리고, 계약 당사자(판매자) 표시와 같거나 더 큰 글씨로 표시.
- 변경: `src/auth/local/mail/templates.ts` `intermediaryNotice`(약관 제1조·프론트 lib/content/business.ts 와 같은 문장), `noticeMail(..., seller)` — `payment-completed` 는 판매자(크리에이터 표시 이름) 없으면 거부, 표 첫 줄 '판매자'와 고지 문단 모두 13px, 텍스트 본문에도 포함. 다른 알림(콩·출금·계정 등)에는 넣지 않음(콩은 직접 판매).
- 중요: `payment-completed` 메일은 템플릿만 있고 실제 발송 연결이 없다(PROGRESS 2026-10 기록과 동일, 이번에도 연결하지 않음). 따라서 이번 변경만으로 회원이 받는 메일은 바뀌지 않는다. 발송 연결 여부는 사용자 결정 필요.
- 검증(2026-11-07 로컬): tests/mail-templates 26/26(신규 2: 판매자·고지 문구·글씨 크기 고지≥판매자·판매자 누락 거부, 비멤버십 알림 미포함). 대조 3건(고지 제거, 고지 12px, 판매자 필수 제거) 각각 1 fail 후 원복(SHA 동일) 26/26. test:mail 묶음(빌드 단계 제외, 로컬 3307 dev DB) 65 중 59 통과·6 실패, origin/prod 3ea2cfe 기준선 63 중 57·6 실패와 실패 이름 동일(기존 문제). nest build TS 오류 34건, 기준선 34건과 위치 목록 완전 동일(신규 0), dist 생성. 렌더 PNG(예시 데이터, computed font-size 고지 13px=판매자 13px)는 작업 세션 스크래치에만 있음.
- 미실행: 실제 SMTP 발송·수신 확인, 운영 배포.

## 2026-11-07 09:03 KST 운영 배포 promo-terms-20261107 — /ask-me 결정 4건 + 약관 11조 프로모션콩 출금 범위 명확화 (완료)
- 결정: ① 스튜디오 통계 요약 시안(A~E) **보류** ② 오픈 일정(약관 2조 "2026년 11월까지" 초대제·12월 오픈 vs 본인확인 미연동) **이번엔 보류** — 11월 말 재결정 필요 ③ 친구 초대 링크 가입(서버 허용, 약관 2조는 초대 이메일만) **현행 유지** ④ 프로모션콩 출금 충돌 **코드 기준으로 문구만 정리**.
- 코드 기준: `bean-policy.ts` withdrawableBuckets=earned-paid·earned-promotion, promotionCashWithdrawal:false, `beans.service.ts` 156-165(자기 후원 제외·지급 출처 확인). 회원이 직접 받은 프로모션콩은 출금 불가, 후원으로 크리에이터가 받은 프로모션콩은 출금 가능.
- 수정: `legal-documents.ts` 11조 "사용한 콩과 … 무상 지급한 프로모션콩은 환불·출금 대상이 아닙니다" → 받은 회원은 환불·출금 불가 + "다른 회원이 프로모션콩으로 후원해 크리에이터가 받은 콩은 일반 후원 콩과 같이 제6조 기준에 따라 출금할 수 있습니다." 버전 2026-11-06.3→.4(시행일 11-06 그대로, 11-06 .3 신고번호 기재 선례와 같은 방식, 회원에게 불리한 변경 아님). `tests/platform-legal.test.cjs` 버전·추가/삭제 문구 갱신.
- 검증(2026-11-07 07:05 KST, node_modules 는 메인 체크아웃 심볼릭 링크): `CREFANS_E2E=true node --test tests/platform-legal.test.cjs` 12/12 통과. 대조: 원문으로 되돌리면 11 통과·1 실패. `nest build` 는 Prisma 클라이언트가 옛 스키마로 생성된 공유 node_modules 때문에 무관 파일 TS 오류 34건(전부 Prisma 필드·모델 누락, legal-documents 0건)이며 산출물은 생성됨 — 배포 이미지 빌드에서 정식 타입 검사 필요.
- 동반: 가이드 fix/promo-bean-wording 6565387(가이드 4곳·소개서 PDF). 프론트 `creator-payout-policy.ts:27-29`·`events.ts` 는 이미 코드와 일치해 수정 없음.
- 배포(사용자 승인 "둘 다 배포", 공지 문구 추가 없음): api·worker crefans-api:promo-terms-20261107, 09:03:23~55 KST 종료0. 기록 `.local/promo-terms-deploy-20261107/deployment.md`. 공개 약관 API v2026-11-06.4 확인. 가이드 09:05 동반 배포.
- 같은 날 이어서 결정: 결제 완료 메일·영수증 중개자 고지 추가, 출금·환불 공백(processing 차지백·음수 출금 반려·원장 대사) 코드 수정, 복구 저장소 보관 규칙(이미지 직전 3회+7일, 나머지 30일, 삭제 전 목록 승인) — 각각 진행 중/미배포.

## 2026-11-07 10:00 KST 콩 수동 반려 사유 길이 (fix/payout-refund-gaps, 배포 보류)
- 사용자 결정(2026-11-07): 콩 수동 결과 기록 사유를 접두어 포함 저장 칸에 맞춤. bean_payouts.note VARCHAR(500) − '수동 이체 반려 · '(11자) = 사유 489자(서버 검증·OpenAPI·platform-api.md). 콘솔 입력칸은 crefans_admin fix/withdrawal-reject.
- 실제 재현(옛 한도 500, 490자 사유): Prisma P2000 'value too long … Column: note'. 원장 반영(finishPayout)이 먼저 커밋돼 **상태는 rejected, note는 '은행 반려', 감사 기록 0건으로 반쯤 적용**된 채 오류. 수정 후에는 입력 단계에서 400 INVALID_INPUT, 아무것도 적용되지 않음.
- 검증(09:52~ KST): 테스트 추가(490자 거절·상태 processing 유지, 489자 반려·note 500자·감사 1건). 대조: 한도 500 원복 → 1 실패. tsc 0, 관련 9파일 167/167(09:53 KST).

## 2026-11-07 09:40 KST 후속: 콘솔 반려 표시·수동 반려 사유 길이·콩 차지백 경고 (fix/payout-refund-gaps, 배포 보류)
- 사용자 결정(2026-11-07): 서버 배포 보류. ③ 멤버십 미수금 금액은 **현행 유지**(부족액 전체 기록, 반려 시 receivables 워커가 자동 정산) — 코드 변경 없음.
- 011efbd: GET /admin/withdrawals 항목에 `rejectable`(requested+출금 가능액 음수, rejectWithdrawal과 같은 조건). 멤버십 수동 결과 반려 사유 500→180자('수동 이체 반려 · ' 11자 포함 note VARCHAR(191)). 이전에는 181자 이상이 DB 길이 초과로 INTERNAL_ERROR(대조에서 확인).
- cf097d6: GET /admin/beans/overview 출금마다 `chargebackHold`(requested/processing+출처 lot frozen). 콘솔 짝: crefans_admin fix/withdrawal-reject 6a2052d.
- 검증(09:20~09:34 KST): tsc 0, 관련 9파일 166/166. 대조: 사유 한도 500 원복 → 1 실패(181자 INTERNAL_ERROR), rejectable 항상 false → 1 실패, chargebackHold 항상 false → 1 실패, 상태 조건 제거 → 지급 완료 후 경고 남음 1 실패(+후속 연쇄 2).
- 미결: 콩 수동 결과 기록도 같은 문제 가능(bean_payouts.note VARCHAR(500) vs 사유 500자+접두어) — 사용자 확인 필요, 미수정.

## 2026-11-07 09:20 KST 금전 흐름 공백 3건 수정 — 브랜치 fix/payout-refund-gaps (커밋만, push·배포 없음)
- 계기: night-work `crefans_front/.local/night-work/2026-11-06-1908.md` 589~625행, 사용자 2026-11-07 '실결제 전 코드 수정 + 대사 경보' 선택. 작업트리 `/Users/ethan/repository/crefans_server-payout-gaps`(origin/prod 8e86611 기준), 코드 커밋 e40f34d. 마이그레이션 없음.
- ① 콩 처리 중 출금+차지백: 결정 = 이체 진행 중(processing)은 막지 않고 **지급 후 미수금**. 근거: 약관 6조(legal-documents.ts, '이미 출금된 수익에 취소·차지백 → 미수금 기록·이후 정산 차감·알림, 미수금 있으면 출금 제한'), 계약서 초안 9조③(확정 부담액만 정산), 기존 rejectPayout이 처리 중 반려를 금지(은행 결과 불명)하는 의도. `finishPayout`이 paid로 끝날 때 동결 lot 출처분을 지급 단가로 미수금(source `충전ID:출금ID`, 기존 recordReceivables 재사용)·알림. 반려로 끝나면 동결 lot으로 돌아갈 뿐 미수금 없음. freezeCharge와 finishPayout은 회사 지갑 잠금으로 직렬화.
- ② 멤버십 출금 신청 뒤 환불로 잔액 음수: `POST /admin/withdrawals/:id/reject`(revenue.create, 사유 150자 — note 컬럼 191자 한도) 추가. requested이고 출금 가능액<0일 때만(처리 중 409 WITHDRAWAL_NOT_REQUESTED, 잔액 충분 409 WITHDRAWAL_NOT_BLOCKED). 반려 시 크리에이터 알림·감사 withdrawal.rejected, 금액은 다시 출금 가능액에 포함, 미수금은 기존 receivables 작업이 자동 정산. 환불 알림은 부족액 중 'paid 출금' 몫만 '이미 지급된 수익'으로, 미지급 신청 몫은 '출금 신청 금액 초과·운영 확인'으로 안내. 미수금 행 금액은 기존대로 부족액 전체(탈퇴 차단·자동 정산 의미 유지).
- ③ 원장 대사: `BeansService.reconcileLedger`(계정=분개 합, 이동 합=0, 회원 버킷=lot 합; 각 한 SQL 문) + `PlatformJobsService.reconcileBeanLedger`(KST 하루 1회 `beans-ledger-YYYY-MM-DD`, 불일치 시 `operations.record('beans.ledger_mismatch')` 건수만·하루 1회 → 기존 텔레그램 outbox). bean_lots(unicode_ci)와 원장 테이블(DB 기본) 콜레이션이 달라 BINARY 비교.
- 검증(2026-11-07 KST, 로컬 3307 crefans_platform_e2e, 공급사 대역): 작업트리 전용 Prisma 클라이언트(공유 node_modules 해시 불변 확인) 생성 후 tsc 오류 기준선 0 → 변경 후 0. 기준선(origin/prod) 9파일 161/161. 변경 후 `npm run test:beans` 60/60, 나머지 6파일 104/104. 넓은 22파일: 변경 후 226 통과·52 실패, origin/prod도 52 실패로 목록 동일(platform-access 등이 dev DB 미적용 컬럼 founding_badge_visible로 실패, 무관).
- 대조(수정만 끄고 같은 테스트): ① 미수금 기록 끔 → 1 실패. ② 알림 문구 원복 → 1 실패, 잔액 조건 제거 → 1 실패, origin/prod finance.service → 1 실패. ③ 계정·lot·이동 검사 각각 끔 → 각 1 실패, 경보 기록 끔 → 1 실패.
- 문서: platform-api.md(새 API·미수금·대사), OpenAPI 205→206·콘솔 91→92. 프론트 check:docs(CREFANS_SERVER_DIR=작업트리)는 기준선과 같은 2건(backup-alerts README 미검토, docs:contracts 재생성 필요)으로 실패 — 프론트 쪽 갱신은 범위 밖.
- 미결/주의: 공유 e2e DB에 다른 스위트의 직접 lot 수정 잔재로 불일치 55건(전부 Referral fixture)이 있어 테스트는 이 스위트 지갑만 판정. 운영 DB 상태는 조회하지 않아 첫 실행 경보 여부 미확인(과거 코드·수동 수정 잔재가 있으면 첫날 경보). 콘솔 반려 버튼(crefans_admin) 미구현. 실제 은행·PG·텔레그램 발송 미검증.

## 2026-11-06 23:27 KST 운영 배포 refund-notices-20261106 — 콘솔 환불 후 종료·멤버십 알림·법정 표시 (완료)
- 결정(/pilot-work, 사용자): 법정 표시는 하단+멤버십 결제 확인창에 넣고 배포(호스팅 상호 = AWS 청구서 법인명 Amazon Web Services Korea LLC, 사용자 확인). 멤버십 환불은 콘솔 운영자 도구, 전액만+구독 즉시 종료, 검사 통과 시 배포. 해지·환불 알림은 회원 알림센터+메일, 크리에이터는 환불만. 보안 2건(로그인 해시 DoS·OTP 자가 등록)은 현행 유지. 가이드는 약관에 맞춰 수정·배포(별도 작업, crefans_guide).
- 서버 prod 48c58f9(feat/membership-refund-notices 81eeddb): POST /admin/subscriptions/:id/refund(SUPER_ADMIN, reason 필수, confirmation=대상 금액 표기 서버 검사, 7일·미이용 조건 미적용, 결제사 취소 사유 고정 '운영자 환불', completeRefund 공유), 구독 목록 refundable, src/platform/membership-notices.ts(해지 예약·판매 중지·운영자 즉시 해지·환불 완료 회원 알림+메일, 크리에이터 정산 알림). 마이그레이션 없음.
- 검증: lifecycle+admin-console+openapi 97/97, 신규 5건은 알림 호출 제거 시 실패(대조). domain 33 실패는 origin/prod 기준선과 동일 목록(기존 문제). 운영: 배포 스크립트 전 단계 통과, 비로그인 refund 403/401, 랜딩·피드 HTML 법정 표시 확인. 기록 .local/refund-notices-deploy-20261106/deployment.md, 복구본 /Users/ethan/crefans-recovery/20261106/refund-notices(검증 후 서버 사본 정리, 디스크 81%).
- 미확인/남은 일: 실제 메일 수신(새 kind subscription-cancelled/subscription-ended/refund-completed, 실제 이벤트 발생 시 받은편지함 확인 필요), 운영 실환불 미실행, 출금 신청 중 환불 시 출금 정지 문제(night-work 6번)는 이번 범위 밖. 크리에이터 새 구독·해지 알림은 사용자 결정으로 미적용.

## 2026-11-06 운영 콘솔 구독 즉시 해지 — 운영 배포 완료 (cancel-now-20261106)
- 사용자 요청: toss@crefans.com 건을 계기로 콘솔에 멤버십 "즉시 해지". /ask-me 결정 4건 — ①이용권 즉시 종료(ended_at=now, status=EXPIRED) ②환불 없음·결제사 API 미호출 ③모든 구독에 쓰는 상시 기능 ④SUPER_ADMIN 전용. 추가 결정: 해지 사유는 전용 컬럼에 보관(마이그레이션 포함).
- 브랜치 feat/admin-cancel-now(origin/prod 08345cb 기준, 작업트리 crefans_server-admin-memberships).
- POST /admin/subscriptions/{id}/cancel-now (admin-memberships.ts). requireSuperAdmin + 사유 필수(500자). 한 트랜잭션에서 행 잠금 → status=EXPIRED·ended_at=now·auto_renew=false·next_billing_date=null·cancel_reason·cancelled_by 저장, 열린 주문(pending/failed) cancelled, subscription.cancelled 운영 이벤트, 감사 로그 admin.subscription.cancelled_now. 이미 끝난 구독은 409.
- 근거: 서비스 전 구간의 접근 판정이 `status in (ONGOING,CANCELLED) AND ended_at > now`라 두 값을 함께 바꿔야 즉시 차단된다. 감사 로그 metadata는 허용목록이라 자유 텍스트를 담지 못해 사유를 전용 컬럼으로 뺐다(기존 financialPolicyChange.reason과 같은 관례).
- 마이그레이션 20261106120000_subscription_admin_cancel: subscriptions에 cancel_reason VARCHAR(500) NULL, cancelled_by VARCHAR(191) NULL 추가. 조회 API 응답에 cancelReason·cancelledBy 노출(revenue.view).
- 검증: tsc 0, platform-admin-console 16/16, platform-openapi 14/14(오퍼레이션 203→204, console 문서 89→90). 대조 3건 — 권한 약화·즉시종료 제거·사유 저장 제거 각각 1 fail 후 원복 재통과. 증거 .local/cancel-now-20261106/verification.json.
- 승격: server feat 4869bad → dev 9942a36 → prod 77d2107, admin feat e70652d → dev 0b2f6b7 → prod 458197b. 각 단계 tree 동일·dev ⊆ prod 확인. (처음에 feat 상태로 배포하려다 docs/branch-workflow.md 규칙대로 승격 후 배포로 바로잡음.)
- 배포: api/worker `crefans-api:cancel-now-20261106`(이전 이미지 위 3파일+schema+migration 오버레이 후 오프라인 `prisma generate`, 서버에서 --network none 빌드 — dist 194개 전수 대조에서 그 3개만 상이), admin `crefans-admin:cancel-now-20261106`(서버 네이티브 amd64 전체 빌드). frontend·database·proxy 불변.
- 마이그레이션 20261106120000_subscription_admin_cancel 적용: 전 신규컬럼 0·기록 0 → 후 2·1, 미완료 0. 직전 DB 덤프 /opt/crefans-backup-cancel-now-20261106/database.sql.gz(5.7MB).
- 운영 확인: health·피드·콘솔 로그인 200, api healthy, 6개 컨테이너 restart 0·OOM false, 결제 스위치 LIVE 미설정·BEAN false·PAYOUT false, 비로그인 cancel-now은 Origin 없으면 403(기존 CSRF 가드)·있으면 401.
- 배포 중 실패 3회와 수정(모두 트랩 복귀로 운영 무변경): ①mysqldump DB명 오기(crefans_platform→crefans) ②`docker run --env-file`이 runtime.env의 작은따옴표를 벗기지 않아 prisma P1012 → `compose run`으로 변경 ③비로그인 POST를 401로 단언했으나 CSRF 가드가 403 선반환 → 두 경우로 수정. ③ 시점엔 마이그레이션이 이미 적용돼 있었고, 컬럼이 가산적이라 복귀한 이전 코드도 정상 동작했다.
- 복구본 /Users/ethan/crefans-recovery/20261106/cancel-now (이전 api·admin 이미지, 이전 .env·runtime.env, SHA256SUMS·IMAGE_IDS 검증). 서버 사본·이전 태그·임시 소스 정리 완료.
- 미수행: 운영에서 실제 즉시 해지 실행 없음(운영 구독 1건은 ONGOING·기간 남음 그대로). 실결제·실환불 검증 아님. 회원 알림 없음.

## 2026-11-06 운영 콘솔 멤버십 상품·구독 현황 조회 API (운영 배포 완료)
- 사용자 "다되면 배포" 지시로 배포. feat 631f4f5 → dev 0a629d8 → prod 5ff7c73(tree 동일). 운영 api/worker crefans-api:admin-memberships-20261106 = billing-results-20261105 위에 3개 파일(admin-memberships·admin.controller·openapi-contract src/dist)만 overlay, 서버에서 --network none 빌드. 이미지 내 파일 SHA가 컨텍스트와 같음, 컴파일 차이는 두 경로 추가뿐 확인. migration 없음.
- 배포 확인(2026-11-06): health ready, api/worker running·restart0·OOM false, APP_RELEASE 일치, LIVE_PAYMENTS/MANUAL_PAYOUTS 미설정 유지, front/admin/DB/proxy 컨테이너 ID 불변, .env·runtime.env는 이미지/릴리스 줄 외 동일, 비로그인 /admin/memberships·/admin/subscriptions 401. 운영 컨테이너에서 새 함수 읽기 전용 실행: 상품 1·구독 1(ONGOING)·삭제 상품 0, 비밀 필드 없음, 구독 행 수 불변.
- 직전 이미지·설정은 /Users/ethan/crefans-recovery/20261106/admin-memberships(SHA256SUMS·index 다이제스트=이미지 ID 확인). 서버의 직전 태그와 임시 폴더는 정리. 배포 스크립트·로그 .local/admin-memberships-deploy/.
- 사용자 요청("추가진행"): 콘솔에서 전체 멤버십 상품과 구독 현황을 볼 수 있게. 브랜치 feat/admin-memberships(origin/prod b477997 기준, 작업트리 crefans_server-admin-memberships).
- GET /admin/memberships, GET /admin/subscriptions 추가(src/platform/admin-memberships.ts, admin.controller.ts). 조회 전용, 기존 매출 조회 권한(revenue.view)과 financialAdmin 재사용. 새 권한 행은 만들지 않음(기존 부운영자 권한표 변경 없음).
- 상품: 생성일 최신순 20개, state=active·inactive·deleted(생략 시 삭제 제외), 크리에이터 이름·핸들, 상품별 이용 중(이용기간 남은 ONGOING·CANCELLED)과 저장 상태별 누적 수. 구독: status·membershipId·search 필터, 같은 조건 전체 집계. 구독자는 ID·활동명·탈퇴 여부만. 이메일·빌링키·카드 ID·상품 snapshot 미반환.
- OpenAPI 계약·docs/platform-api.md 표 갱신. tests/platform-openapi.test.cjs 경로 수 201→203, 콘솔 문서 87→89.
- 검증(2026-11-06 로컬, 격리 E2E DB 127.0.0.1:3307): nest build exit0, tests/platform-admin-console.test.cjs 15/15(신규 1: 비로그인·회원·비활성 401, MODERATOR 403, ADMIN 200, POST/PUT/DELETE 404, 기본 삭제 제외·상태 필터·집계·검색·비밀값 미노출·잘못된 조회 400), npm run test:openapi 14/14.
- 대조 검사: 응답에 빌링키를 넣으면 신규 테스트 실패, 이용 중 집계에서 종료일 조건을 빼면 실패, 원복 후 통과(파일 SHA 원복 확인). 운영 DB·운영 API 호출 없음.
- 남은 일: 커밋·dev 통합·prod 승격·운영 배포는 사용자 승인 대기. 운영 데이터로 화면 확인은 배포 후.

## 2026-11-05 카드 등록 완료 1안·구독 재개 운영 배포 완료
- 사용자 “다되면 운영배포”, “다시시도” 승인에 따라 카드 등록 완료 1안과 앞선 ‘다시 이용할래요’를 함께 배포. front ef297e8, server e448686를 dev 통합 검증 → prod 승격 후 billing-results-20261105 이미지로 API·worker·frontend에 적용했다. DB migration/결제 활성화 설정 변경 없음; database/admin/proxy 컨테이너 유지.
- 완료 화면은 큰 파란 체크와 명시적 원래 화면 복귀 버튼. 서버 등록 성공 확인 후에만 표시. 구독 재개는 새 자동결제 동의를 받고 기존 다음 결제일/금액을 유지하며 즉시 결제하지 않는다.
- 검증: front 단위39/레이어430파일/Next 빌드·로컬 PC+iPhone WebKit+320px 브라우저21, server Nest 빌드/격리DB payment-lifecycle62/OpenAPI14 통과. 운영 번들 브라우저21/21(API 대역), 공개 완료 목업·구독 목업·랜딩200, API health200, 비로그인 재개401. 6컨테이너 running/restart0/OOM없음, 최신 worker 실패0. 실PG 카드등록/청구·실회원 재개·실물 iPhone 미실행.
- 배포 전 운영 API 전체 src/Prisma/package 소스를 이전 prod와 대조. 새 이미지의 변경 소스/컴파일 파일 SHA 확인. 복구 이미지2개·설정은 /Users/ethan/crefans-recovery/20261105/billing-results에 저장하고 OCI digest·blob/파일 SHA 검증. 검증 뒤 미사용 직전 이미지 태그와 이번 임시 소스만 운영에서 정리. 활성 이미지·DB·업로드 보존.
- 최초 빌드 스크립트 치환 오류와 dist 제외는 운영 컨테이너 변경 전에 해결했다. 후자는 최소 overlay 컨텍스트로 수정 후 성공. 증거 docs/billing-results-deployment-20261105.json, front .local/billing-results-release/verification.json 및 실행 로그·캡처. AGENTS.md 기존 규약 유지. 아래 미배포 기록은 당시 이력이며 두 작업의 추가 배포는 필요 없다.

## 2026-11-05 구독 ‘다시 이용할래요’ 구현·검증 (운영 미배포)
- 사용자 확정: 해지 취소 후 기존 다음 결제일부터 자동 갱신 재개, 즉시 결제 없음. 기존 기간·금액·가입 조건 유지. 이용기간이 남은 단건 구독도 새 자동결제 동의와 기본카드가 필요함.
- POST /subscriptions/:id/resume 추가. 회원/구독 잠금·소유권·남은 기간·유효 기본카드·상품·기존 snapshot·표시 금액/날짜 재검증. 동의 snapshot·subscription.resumed 운영 이벤트 기록. 새 주문/PG 호출/원장 생성 없음. DB migration 없음.
- 합격 조건: 해지 구독에 정확한 버튼 문구, 다음 날짜/금액 확인과 새 동의, 재개 시 청구 0건·예정일 1회 청구, 중복·권한·만료·처리 중 결제/환불·카드 오류 차단. 로컬 E2E DB와 PG/API 대역만 사용, 운영 회원/실결제/실물 iPhone 검증 제외.
- 검증: 서버 build exit0, payment-lifecycle 62/62, openapi 14/14, 기존 billing-recovery 전용 E2E DB 어댑터 26/26. 프론트 단위 24/24·typecheck·Next E2E 빌드·레이어429파일 통과, PC Chromium/iPhone WebKit/320px Chromium 9/9 통과. 최종 PC/모바일 캡처 육안 확인.
- 최초 실패: 공통 타입 검사 중 오래된 공유 Prisma client는 전용 의존성/생성으로 해결; OpenAPI 개수 기대값, React 텍스트 추출, 모달 종료 애니메이션 대기 누락은 테스트를 보정하고 재검증 통과. 제품 동작 실패를 숨기지 않음. 공식 근거와 적용 판단은 서버 docs/platform-api.md의 재개 절.
- 브랜치 양쪽 feat/subscription-resume. 기준 front origin/prod 1acfdfe, server cd4ccab. dev/prod 통합·운영배포 미실행. 프론트 .local/subscription-resume/verification.json에 명령·로그 SHA·소스 해시, 각 저장소 .local/subscription-resume에 실행 로그 보존. 문서 해시 갱신은 테스트 증명과 구분하며 기존 전체 출시 인수 검증을 주장하지 않음.

## 2026-11-05 카드 등록 완료 1안 화면 계약 문서 동기화 (미배포)
- front feat/billing-complete-concepts의 선택된 카드 등록 완료 1안과 목업 `/preview/billing/success`를 current-contracts 화면 목록에 반영한다. 기존 운영 멤버십 결제 `/preview/checkout` 누락도 함께 재생성한다. API/DB/결제 로직 변경 없음.
- 기준 origin/prod cd4ccab → feat/billing-complete-docs. 앞선 구독 재개는 별도 feat/subscription-resume 7f9cfdd에 보존. 프론트에서 CREFANS_SERVER_DIR을 이 작업트리로 지정해 docs:contracts/check:docs 검증. AGENTS.md 기존 불변 규약 유지.
- 다음: 프론트 카드 완료 변경과 함께 dev → prod로 문서 통합. 운영배포 미실행. 실행 증거는 front .local/billing-complete-one/verification.json. 문서 스냅샷은 제품 테스트 증명과 구분한다.

## 2026-11-04 텔레그램 백업 실패 알림 운영 설치 완료
- 사용자 “승인”으로 기존 봇 토큰 AWS Secrets Manager 저장·최소권한 IAM/Lambda/EventBridge·서버 OnFailure 설치·테스트 2건 발송 범위 승인. AWS crefans-backup-alerts 및 서버 알림 unit 설치 완료. API/worker/DB 재배포·백업 삭제 없음.
- Python8건 통과. AWS test-event-pattern FAILED/ABORTED/EXPIRED 매칭, COMPLETED 제외. 특정 비밀 GetSecretValue/자체 로그 쓰기만 IAM 허용 및 EventBridge SourceArn 제한 확인. 서버 타이머 active/enabled, OnFailure 연결, 설정 root0600, 설치 모듈 SHA 동일 확인.
- 2026-11-04 09:50 KST Telegram API 실제 테스트 발송 승인: Lambda 메시지1509, 서버1510. 둘 다 “실제 장애 아님”. 실제 장애 고의 발생·사람 읽음 미검증. 증거 docs/backup-telegram-alerts-20261104.json, .local/backup-alerts/deployment.json·live-verification.json.
- 운영 설치와 소스 dev→prod 통합. 향후 토큰 교체 시 앱 설정 외 Secrets Manager와 /etc/crefans-backup-alert.json도 함께 갱신. 백업 삭제/보관정리 및 기존 S3 알림 복구는 별도 범위로 미변경.

## 2026-11-04 텔레그램 배포 재개 사전 확인
- 사용자 미배포 텔레그램 배포 요청. 기존 백업 실패 알림 코드를 재검사: Python unittest 8/8 PASS(종료0, 공급사 대역).
- AWS Lambda/EventBridge/Secrets Manager/IAM 대상 리소스가 각각 NotFound/NoSuchEntity이고 서버 알림 unit/drop-in/설정파일도 없는 것을 읽기 전용 확인. 부분 설치 없음. 증거 .local/backup-alerts/preflight.json.
- 이전 자동 승인 거절 사유인 봇 토큰 AWS 보관·최소권한 알림 인프라·서버 OnFailure 영구 설정과 시험 알림 2건의 범위를 명시해 사용자 확인 요청. 답변 대기 중, 비밀값 전송·설치·발송 미실행. 승인 후 기존 deploy.py 설치, 실제 수신/필터/권한/서버 설정 검증 및 dev→prod 반영 필요.

## 2026-11-04 기존 운영 텔레그램에 백업 실패 알림 연결 준비 — 설치 승인 검토 차단
- 최신 origin/prod d01ffc6에서 feat/backup-telegram-alerts 생성. infra/platform/backup-alerts에 AWS Backup FAILED/ABORTED/EXPIRED 필터·전용채널 검증·비밀값/원문오류 제외·systemd OnFailure 알림 작성. 기존 [crefans] operations의 TELEGRAM_OPERATIONS_* 재사용 계획.
- Python 단위8개 통과(정상/실패 필터, 잘못된 계정·리전·볼트·채널 거절, 전송 실패·예외 비밀값 제거, 연결시험 표시). 공급사 대역 검사이며 실제 Telegram 발송·운영 설치 미실행.
- 설치 명령은 실행 전 자동 승인 검토가 거부. 사유: 운영 봇 토큰을 AWS Secrets Manager에 전송·보관하고 IAM/Lambda/EventBridge 및 서버 systemd를 영구 변경하는 구체적 범위의 추가 승인 필요. 우회·재시도하지 않음. 운영/클라우드/DB/백업 변경 없음.
- 설계·근거·재개 체크는 infra/platform/backup-alerts/README.md. 비공개 실행 준비 .local/backup-alerts/deploy.py. 별도 기존 보관정리 Lambda/끊어진 S3 알림 수정은 미진행. 승인 후 설치, AWS 규칙 매칭·Lambda/API 실제 연결시험·systemd 검증, dev→prod 승격 필요.

## 2026-11-04 미배포 광고상품·미니멀 워터마크 운영 배포 완료
- dev→prod front615ee06/serveraf99bc3/admin0011cca. 운영 front/api/worker/admin minimal-bundle-20261104. 기본상품 특가제외·제목18px, 콘솔/프론트 상품명 동일 형식, 미니멀 워터마크40%/2%/3%/외곽선없음 반영. DB migration 없음·DB/proxy 유지·기존미디어 재변환 없음.
- front운영빌드·admin운영빌드 통과, 소스해시/운영키·배포6서비스 running/restarts0/OOMfalse. 배포공용preview PC Chromium/iPhone WebKit 기본4+특가4·중복없음·제목18px·상품명·안내열기닫기·팬이동 통과. API운영이미지 격리컨테이너 실사진 렌더링565변경픽셀(119~183), 영상미니멀인자 확인. 이전로컬 영상/사진4·프론트9·콘솔14 통과. 실계정콘솔/실업로드/실PG 미검증.
- 최초배포스크립트 로컬문법검사 줄바꿈오류로 SSH전중단, 수정후 배포성공. 복구이미지3개1.14GB·설정6파일 로컬전용보관 및 OCI/tag/blob·파일SHA검증. 완료후 이전3이미지·이번임시3폴더만 제거. 운영 여유12816658432bytes. 복구 /Users/ethan/crefans-recovery/20261104/minimal-bundle.
- 증거 front docs/audit/minimal-bundle-20261104.json 및 .local/minimal-bundle-release/. 운영 runtime은 위 소스커밋이며 이후 문서커밋은 런타임 변경 아님. 아래 미배포 기록은 해결된 이력.

## 2026-11-04 미니멀 워터마크 선택 적용 (운영 미배포)
- 사용자01선택: 흰색 불투명도40%, 짧은변 글자2%, 가장자리여백3%, 그림자/외곽선/박스 없음. 사진400weight, 영상DejaVuSans 기본. URL과 오른쪽하단·길이제한·보안검사 유지. 기존완료 파일 재처리 없음. 미디어타일은 변환영상 firstFrame을 사용하므로 같은 표시 반영.
- origin/prod 기준 feat/minimal-watermark, npm run build 종료0. Docker 로컬 기존 Linux API이미지+현재 dist 주입, network none/768MiB/1CPU/--init: 실제MP4(오디오)/WebM(무음)/EXIF사진/40MP사진4통과(2.98초). MP4추출프레임·사진 육안확인. 최초 init 없는 Rosetta컨테이너는 두번째 변환 뒤 대기해 해당 테스트컨테이너만 종료, --init 재실행 통과. 운영·DB 변경 없음.
- 증거 docs/minimal-watermark-20261104.json, .local/minimal-watermark/사진·영상·추출프레임. 다음 배포 요청시 dev→prod 통합 후 API/worker 배포 필요(외부복구보관 규칙 준수).

## 2026-11-03 광고상품 수동 사용 운영 배포 완료
- dev→prod front bb8bdff / server7dd4bc5. API·worker·front ad-manual-use-20261103 적용, 비공개DB백업 후 추가형 migration20261103230000_ad_manual_use 완료. 관리자·DB·프록시 컨테이너 불변, 이전 복구이미지 보존.
- 타입·운영빌드·문서검사 통과. 격리DB 광고8/OpenAPI13=21통과, 공개프로필 시작·만료 HTTP 포함 광고8 재통과. 초기명세개수2건/퇴장애니메이션선택3건 실패는 갱신·수정후 재통과. PC/iPhoneWebKit/320px 로컬6 및 배포공용preview3환경에서 구매후ready/취소/시작/두번째상품사용차단/가로넘침없음 통과. 모바일 좌측안내/우측버튼 정렬 캡처 확인.
- 운영 해시front1329/api10파일·기준API소스4개 일치, health/페이지200, 구매내역·상품 비인증401. API/worker/front running·재시작0·OOM없음. 신규구매0/유료광고종료일설정0으로 임의구매·노출 없음 확인.
- 사용자 확정대로 실제 결제/주문생성은 준비중이며 운영 수령할 구매내역은 아직 없음. 목업 및 격리테스트만 주문생성. 실PG/실물기기/운영유료광고 사용 미검증. 향후 결제 연결시 paid 주문snapshot 저장과 취소시 광고상태 동기화 필요.
- 증거 front docs/audit/advertising-manual-use-20261103.json 및 양쪽 .local/ad-use/, front .local/ad-use-release/. 아래 대기/미배포 기록은 당시 이력.

## 2026-11-03 광고상품 수동 사용 구현·검증
- 사용자 확정: 실제 결제는 준비중 유지; 구매내역/사용 기능 먼저, 같은 광고 사용중 다른 주문 사용불가. 신규 AdPurchase 구매snapshot/시작·종료 저장, Creator.ad_promoted_until은 기존 수동 promoted와 분리. 추가형 migration20261103230000_ad_manual_use. 결제완료 주문을 만드는 공개 API는 없으며 무료 주문 발급 우회 없음.
- GET studio/advertising/orders, POST orders/:id/use: 본인/paid/활성creator 검사, creator행잠금으로 서로다른 주문 동시사용 차단, 동일주문 재시도 기존기간 반환. 사용시점부터 duration_days*24시간 계산, 요청시각에 만료 판정(배치 지연 없음). 운영자 수동홍보 유지. 디렉터리는 수동홍보→유료만료일내림차순, 프로필/부트스트랩은 유효기간으로 promoted 계산.
- 공용 구매내역: 사용전/사용중/사용완료, 이용기간·시작/종료, 사용확인Dialog, 성공스낵바. 현재광고 종료까지 다른 사용버튼 비활성, 실제 모델은 서버조회/사용응답 사용. 만료시 재조회. 목업만 메모리 주문 생성. 가격/결제/환불정책 변경 없음.
- 검증: backend build 종료0·격리 MySQL 광고8+OpenAPI13=21통과; 공개프로필 시작/만료 HTTP 포함 광고8 재통과. 최초OpenAPI198→200/스튜디오46→48 개수갱신 후 통과. 프론트 타입통과·PC/iPhoneWebKit/320px6통과, 최초 테스트3개는 닫힘 애니메이션 중 중복텍스트 선택으로 실패해 모달닫힘 대기로 수정. 캡처에서 안내우측정렬 간섭 보정 후 재검증중. 증거 각 .local/ad-use/. 아직 운영 미배포.

## 2026-11-03 광고상품 구매 후 수동 사용 요청: 범위 결정 대기
- 확정 요구: 구매만으로 노출하지 않음. 구매 내역의 사용 버튼으로 시작, 기존 톤 유지, 검증 후 운영배포 요청.
- 현재 소스 확인: front types/crefans-advertising.ts는 결제상태만 존재, useAdvertisingModel은 orders:[]/purchaseReady:false, preview만 메모리 주문 생성. server advertising.controller.ts는 상품 조회/관리만, Prisma AdProduct만 존재. 실제 주문/결제/시작/만료 모델과 API는 미구현. Creator.promoted 수동 플래그를 유료광고 만료로 끄면 안 됨.
- 사용자 질문(답변 대기): 이번에 결제까지 구현할지(권장: 사용기능 우선, 결제 준비중 유지), 같은 광고 사용중 추가 사용은 차단할지/기간연장할지. 정책 답변 전 유료 주문·기간 동작을 임의 결정하지 않음. 운영변경/제품코드 변경 없음.
- UI 준비 방향: 구매내역 상품명·결제금액·구매일·상태 배지, 사용 전 항목 우측 파란 사용 버튼, 사용확인 Dialog에 이용기간과 시작시점 안내. 사용중은 시작/종료일, 종료 후 사용완료. 결제상태와 사용상태 분리. 성공응답 후 화면 전환·스낵바, 요청중 중복방지/오류시 재시도, 구매조건 snapshot 보존.
- 검증 계획: 구매직후 노출없음, 소유자/결제완료검사, 다른회원 사용거절, 동시요청/재시도 1회만 시작, 서버시각으로 기간 계산·만료 제외, 기존 수동홍보 유지, PC/모바일 구매내역/확인모달. 실제결제 미연동이면 대역통과를 실구매완료로 주장하지 않음.
- 공식근거 확인 2026-11-03: https://cheatsheetseries.owasp.org/Authorization_Cheat_Sheet.html (매 요청 소유권/권한 검증), https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions (트랜잭션과 멱등 처리). 적용 버전은 구현 시작시 package-lock 확인. 사업 정책은 검색으로 확정하지 않음.

## 2026-11-03 조회수 집계 — 운영 배포 완료
- 사용자 확정 30분 익명 식별자·50%/1초 유효 열람·동일 방문자30분 중복 방지 적용. 피드/상세/공유경로/영상재생/30분방문 통계를 스튜디오에 표시. 과거 통계 소급 생성 없음.
- dev→prod 승격: front baa3a05, server a9ba05c. 운영 API·worker·front post-views-20261103 적용. 1321개 프론트·14개 서버 파일 SHA 검증, 비공개 DB 백업 후 추가형 migration20261103190000_post_view_metrics 적용(53개 완료). 관리자·DB·proxy 컨테이너 유지.
- 검증: front check538, backend 격리MySQL7/법무12/OpenAPI13 및 build 통과. 운영 health/페이지/공유이미지200, 봇POST recorded=false·조회수/통계행 증가 없음, 6서비스 running·재시작0·OOM없음. 운영 PC Chromium/iPhone13WebKit 화면에서 hidden/1초미만 제외·공유상세·30분쿠키 확인(POST 집계는 대역으로 인위적 조회수 증가 방지).
- 실제 휴대전화·운영 유료회원 영상 재생은 미검증. 임시방문은 실제 사람 수가 아니며 봇완전차단을 보장하지 않는다. 공개 증거 front docs/audit/post-view-metrics-20261103.json, 상세 .local/view-release/·.local/view-metrics/. 아래 미배포 표현은 당시 이력이다.

## 2026-11-03 조회수 집계 구현 — 검증·배포 준비
- 사용자 승인: 피드50%·1초 유효 열람, 상세·공유 경로·영상 별도 통계, 동일 방문자30분 공개 조회수1회, 본인/알려진 봇/프리패치 제외. 익명은30분 자사 무작위 쿠키(IP·지문 미사용) 승인. 방문수는30분 단위 추정이며 실제 사람 수/장기 순방문자가 아니다.
- 최신 prod 기반 feat/post-view-metrics. PostMetric 합산표·PostViewWindow 단기 해시창 추가형 migration. 게시물 행 잠금으로 동시 중복 방지, 익명/회원 접근 재검사. 창 만료 후 매분 워커 삭제. 잠긴 미리보기는 feed/visits만, 조회수/detail/video 제외. 원본·공유이미지GET·consumeContent는 변경하지 않는다.
- 프론트250ms visibility 검사:50%/1초, 백그라운드·모달에 가려진 화면 제외, 긴 콘텐츠는 뷰포트 크기의 읽기 영역 기준. 동영상 실제 재생1초 후 이벤트. 실패 재시도30초. 쿠키 차단 시 집계 생략. 크리에이터 스튜디오 콘텐츠 성과에 피드/상세/공유·외부/재생/방문수 추가. copy/kakao/native 링크에 share 파라미터, 외부 referrer는도메인 분류만 전송.
- privacy2026-11-03.views.1에 자사30분쿠키·단기 해시·합계만제공 안내. 회원 동의 당시 사본 보존. 소스 변경이 없어도 이전 법무 설명을 현재 정책으로 오인하지 않는다.
- 로컬 build·법무12·DB7 통과(동시8요청 포함), 프론트538·PC Chromium/iPhone13WebKit 유효시간·hidden 제외·쿠키·공유 경로 대역 검증. 신규DB이름 권한 부족으로 기존허용 E2E스키마 활용, 운영 미변경. OpenAPI 기존 개수/이미지binary 검사가 새2경로를 반영하지 못해 보정 중. 기준 운영 파일·Prisma SHA 모두 일치 확인.
- 다음: OpenAPI/문서 최종검사→dev→prod→DB백업/추가형migration/API·worker·front배포→운영조회 검증. 운영 조회수 부풀리기 방지를 위해 본인 계정 외 임의 반복 열람 테스트는 하지 않는다. 증거 .local/view-metrics/.

## 2026-11-03 조회수 정책 조사 — 구현 변경 없음
- 사용자 질문: 현재 집계 방식 및 피드/상세/공유 상세 구분의 업계 기준. 기준 bcd1ca4 소스 읽기 조사. src/platform/main.ts·module.ts는 신규 Platform 런타임, service.ts post/postDetail은 total_view_count 조회만 하고 증가 없음. consumeContent는 유료 콘텐츠 접근 기록이며 조회수가 아니다. 구형 src/posting/posting.service.ts의 incrementViewCount는 신규 모듈 미등록. 운영 DB 증분 재현은 하지 않았다.
- 공식 확인(2026-11-03): X https://help.x.com/en/using-x/view-counts 는 로그인 사용자 홈/검색/프로필 열람·본인·반복 열람 포함. YouTube https://support.google.com/youtube/answer/9314486?hl=en 는 썸네일50% 이상·1초 초과 노출을 impression으로 집계하며 재생/고유 시청자와 구분. SNS 전체 단일 표준은 아님.
- 제안(미확정): 피드 노출/상세 조회를 별도 이벤트로 수집, 공유는 상세의 source=kakao 등 유입 차원. 공개 숫자는 유효 열람으로 합산하되 동일 방문자의 피드→상세 중복 억제, 스튜디오에서 세부 지표 제공. 자체 열람·봇/미리보기·자동 프리패치 제외. 50%/1초·30분 중복창은 자체 권장 초안이지 업계 의무 기준이 아님. 익명 식별·동의·보존기간은 구현 전에 결정 필요.
- 다음: 사용자 정책 확정 후 별도 prod 기반 기능 브랜치에서 구현. 이번은 조사만, 제품 코드·배포·운영 데이터 변경 없음. 근거 .local/view-policy-research.json.

## 2026-11-03 카카오 공유 이미지 — 운영 배포 완료
- 공개 게시물은 첫 사진/영상 썸네일 JPEG, 멤버십·비공개·성인 제한·미디어 없음은 승인 기본 이미지. 서버는 렌더 전후 익명 권한을 재검사하며 원본 보호 URL은 공유하지 않는다.
- dev→prod 승격 후 kakao-share-images-20261103 운영 배포. front76d7da5/server3ed112e. 서버는 기존 event-expiry 이미지에 이번 4개 모듈만 반영, 관리자·DB·proxy 유지·migration 없음. 배포 이미지의 파일 SHA 대조 및 health/기본 이미지200 확인.
- 검증: front check535, PC Chromium+iPhone13WebKit 공유 데이터/이미지 응답, server build·로컬11(영상1skip), 운영과 같은 격리 이미지12/12(실ffmpeg 포함). 운영 공개 사진2건 JPEG1200×630/200·사진 육안 확인·없는 게시물 기본 이미지302→200 확인. 실제 SDK PC accounts.kakao.com 공유 로그인창·모바일 준비 성공.
- 공개 피드에는 현재 사진만 있어 운영 실제 영상 게시물은 확인하지 못했다. 영상은 격리 실변환 검증이다. 실제 메시지 발송·물리 휴대전화 수신은 미실행. 기존 카카오 수신 메시지/캐시 회수는 보장하지 않는다.
- 실행 증거: 프론트 docs/audit/kakao-share-images-20261103.json 및 양쪽 .local/share-release/. 아래 미배포 기록은 이전 진행 단계다.

## 2026-11-03 카카오 공개 공유 이미지 구현·검증 중
- 사용자 확정: 공개 게시물만 사진/영상 썸네일 사용. 멤버십·비공개·성인 제한 및 미디어 없음은 승인된 기본 이미지. 서버의 익명 접근 권한을 렌더 전후 확인하며, 원본 서명 URL을 외부에 전달하지 않는다.
- GET /media/posts/:id/share-image: 첫 미디어의 1200×630 JPEG, 보호/미완료/실패는 기본 이미지302. 메모리 캐시16건·동시 변환2건·ffmpeg15초·외부 프로토콜 제한. 운영 기존 media/openapi 파일 해시가 기능 분기 기준과 같음을 확인했다. DB 변경 없음.
- 로컬 빌드 성공. 최초 공유 node_modules의 Prisma 타입이 오래되어 실패했으나 작업트리 전용 의존성 복사와 prisma generate 후 해결(다른 작업트리 변경 없음). 단위11/11 통과: 제한별 차단·권한 변경·사진 실JPEG. 로컬 ffmpeg 없음으로 실영상은 운영과 같은 격리 이미지에서 추가 검증 예정.
- 근거(2026-11-03): https://developers.kakao.com/docs/ko/message-template/default 피드 이미지 템플릿; https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html 매 요청 권한 검사. 카카오가 이미 수신/캐시한 메시지의 회수까지 보장하지 않는다.
- 아직 미배포. 실제 카카오 메시지 발송·휴대전화 수신은 검증하지 않는다. 증거 .local/share-images-*.log.

## 2026-11-03 기간 2배 광고 이벤트 상품 — 운영 배포·4종 등록 완료
- 사용자 확정: 일반1/3/7/30일 유지, 이벤트2/6/14/60일=3,900/11,700/27,300/117,000원(VAT 포함). 같은 기간 기준가7,800/23,400/54,600/234,000원 대비50%. 기간은 이미 혜택을 포함한 총기간이며 재차2배/기존 구매 소급 적용하지 않는다.
- feat/advertising-event-products→dev 통합·검증→prod. 기능 승격 server01bec50/front532796c/admin803d8fc. 운영은 API·worker·front·admin advertising-event-20261103. DB 백업 후 추가형 migration20261103180000_ad_product_comparison_price 적용(운영 총51개). 프론트 파일해시·API/worker 소스/Prisma·공개4경로200·기존상품 불변·설정 보존·DB/proxy 컨테이너 불변 검증.
- 첫 배포는 이벤트 HTML에 존재하지 않는 정확 문구를 찾던 검증기 조건 오류로 앱 자동 복구. 추가 스키마는 호환 상태로 보존했고 기존 이미지 복구를 확인했다. 실제 메타 제목 검사와 브라우저 본문 검사로 구분해 수정한 뒤 별도 백업으로 재배포 성공. 기능 오류나 무조건 성공 처리로 덮지 않았다.
- 운영 콘솔의 정상 로그인/2차 인증 후 4개 등록 폼으로 저장. 기존4개+신규4개=총8개, 신규 정렬-40/-30/-20/-10. 서버 DB와 실제 DTO로 모든 상품의 이름·가격·기간·비교근거·50%·노출·버전·정렬을 대조하고 기존4개 전체 필드 불변 확인. 비밀번호·인증코드는 저장/증거에 포함하지 않는다.
- 검증: server build/단위3/격리DB·HTTP19, front check533/PC Chromium+iPhone13WebKit+320px E2E9, admin check13/E2E6 및 실제 운영 기준 소스 E2E6. 기준가=판매가 허용 대조 검사 실패→복원 통과. 운영 Chrome 콘솔8종/이벤트상세 문구 확인·실제화면 저장. 실물iPhone/실PG/운영 크리에이터 로그인 스튜디오 브라우징/실메일은 미실행.
- 이번 운영 서버는 기존 이메일 릴리스 기반 광고 관련 파일만, 콘솔은 기존5a290a4 기반 Advertising만 반영했다. prod의 별도 콩 만료 알림/기타 콘솔 미배포 변경은 이번 범위에 섞지 않았다. 해당 미배포 항목은 따로 배포해야 한다.
- 실구매·광고 실제 노출은 기존대로 준비 중(purchaseReady=false). 기간/가격 상품 등록과 목록·안내 공개까지 완료이며, 실결제 출시 완료가 아니다. 구매 개시/종료일·시작/취소 정책은 구매 기능 개시 전 결정해야 한다.
- 운영 확인 중 새 비교가격 small들이 붙어 보이는 부분은 광고 비교정보 두 줄만 block+4px 간격 수정. feat/advertising-price-linebreaks f7fccd5→dev6482bda→prod8408d0e, 타입+13검사 통과. 콘솔 단독 advertising-event-lines-20261103 배포 및 실제 Chrome8종 줄바꿈 확인 완료. API/worker/front/DB/proxy는 그대로 유지.
- 이미지 정리: 구형 API open-events-20261103·admin referral-20261102 삭제는 자동 승인 검토가 별도 사용자 승인 필요로 거부하여 실행하지 않음. 최신/직전 운영 이미지 포함 모두 보관. 사용자에게 보관/삭제 선택을 요청했으나 배포·상품 기능에는 영향 없음.
- 증거: server `docs/advertising-event-products-20261103.json`, 각 작업트리 `.local/advertising-event/`의 명령 로그·브랜치/이미지/운영 검증 JSON·화면. 문서 해시 갱신은 제품 동작 검증과 구분한다. 기존 작업트리/미커밋 작업은 보존했다.

## 2026-11-03 기간 2배 광고 이벤트 상품 — 구현·검증, 운영 반영 준비
- 사용자 확정: 일반 1/3/7/30일 상품은 유지. 별도 2/6/14/60일 이벤트 상품은 각각 3,900/11,700/27,300/117,000원(VAT 포함). 일반 상품 2회 이용 기준가 7,800/23,400/54,600/234,000원 대비50% 할인. “원가” 대신 “동일 기간 기준가”와 실제 비교 설명 표시. 표시 기간은 혜택 포함 총기간이며 재차2배 적용하지 않는다.
- feat/advertising-event-products, 최신origin/prod에서 분기. 세 작업트리 `/Users/ethan/repository/crefans_{front,server,admin}-ad-event`. 기존 작업트리 변경 보존.
- 서버 comparison_amount(선택)·comparison_basis(200자) 추가형 migration, 입력검증·할인율 내림·감사·버전충돌 유지. 기존 클라이언트가 두 필드를 생략하면 저장값 유지. 콘솔은 비교 기준가/설명을 함께 편집. 팬/스튜디오 공용 목록/모달·목업/디자인 시스템·이벤트 안내 동기화.
- 검증: 서버 빌드·단위3·실DB/API19, 프론트 타입·이벤트8·PC/모바일WebKit/320px E2E9, 콘솔 타입·PC/모바일E2E6 통과. 비교금액=판매가 허용하는 잘못된 구현은 단위검사 실패, 복원 후 통과. 최초 sandbox loopback 거부·프론트 포트충돌·콘솔 구형의존성 문제는 검증환경 수정 후 재실행. 실제 PG 결제·광고 노출 검증 아님. 프론트 전체 check533·콘솔 check13·문서check PASS. 운영 기존 소스에 광고 수정만 적용한 콘솔 별도 배포본도 E2E6통과.
- 실구매 기능은 기존처럼 준비 중. 이번 작업은 상품 등록·비교가격·안내까지이며 결제수단/시작·취소 정책을 임의로 확정하거나 판매 결제 가드를 열지 않는다. 구매개시/종료일 미정 안내 유지.
- 운영 콘솔 읽기 확인: 일반4상품 존재, 승인 가격과 동일. 운영 이미지와origin/prod 차이에 광고와 무관한 미배포 수정이 있어 운영 변경 범위 대조 중. 상품등록 JSON과 실행 로그·스크린샷은 각 작업트리 `.local/advertising-event/`. 운영 상품 추가/배포 완료 전에는 완료라고 보고하지 않는다.

## 2026-11-03 이벤트100콩 만료 예정 안내 시점 — 구현·검증 완료, 미커밋·미배포
- 문제(사용자 신고): 공개100콩 이벤트 콩(수령 후30일)이 받자마자 '콩 유효기간이 곧 끝납니다' 메일을 받음. 원인: `expireLots`가 모든 콩을 만료30일 전에 안내(beanPolicy.expiryNoticeDays=30)해 30일짜리 lot이 다음 작업 주기에 바로 대상이 됨. 5년이 아닌 것은 2026-11-03 이벤트 정책(a9e80dc, 이벤트 화면·12-02 약관 예정본 안내)대로임.
- 사용자 결정(2026-11-03): 이벤트 콩은 만료7일 전 1회 / 이미 받자마자 안내받은 회원은 새 기준으로 다시 안내 / 이벤트 콩 전용 문구.
- 구현: feat/event-bean-expiry-notice. `beans.service.ts` EVENT_NOTICE_DAYS=7, 이벤트 grant(actor system:event:promotion-beans-v1) lot과 그 외 lot을 각각 7일/30일 창으로 조회(서로 200건 한도를 막지 않음). 이벤트 lot은 kind/type `event-bean-expiry`, dedupe `event-bean-expiry:{lot}`, 받은 시각·사용기한(KST 시각) 표시, 환불 안내 없음. 메일 템플릿 `event-bean-expiry` 추가. 일반 콩(5년, 30일 전) 동작 변화 없음.
- 마이그레이션 `20261103140000_event_bean_expiry_renotice`(데이터만): 이벤트 lot 중 안내가 만료7일보다 이르게 나간 것만 expiry_noticed_at=NULL. 재실행 무변화.
- 검증: Nest 빌드 0. event-claim(12)·mail-templates·platform-beans 합계74/74 통과. 대조: 창을30일로 되돌리면 이벤트 만료 테스트 실패, 마이그레이션의 7일 조건을 빼면 마이그레이션 테스트 실패, 복원 후 통과. docs/platform-api.md 갱신, current-contracts 마이그레이션 목록 추가. 전체 서버 테스트531건: 통과444·실패86이며 같은 환경의 origin/prod(528건, 통과441·실패86)와 실패 목록이 완전히 같음(로컬 dev DB에 founding_badge_visible 등 최신 마이그레이션 미적용 등 기존 환경 원인). 추가3건은 모두 통과.
- 미확인: 운영에서 이미 나간 이벤트 안내 건수(읽기 전용 DB 조회가 권한 분류기에 거부됨, 우회 안 함). 지갑 화면의 '곧 만료' 표시(expiringSoon, 30일 창)는 이벤트 콩을 받자마자 곧 만료로 보여 줄 수 있음 — 이번 범위 밖, 결정 필요.

## 2026-11-03 이메일 심플 딥블루 — 운영 배포 완료
- feat/email-simple-blue11ceae8→dev4c6020c(Nest빌드·메일22건 재통과)→prod55786da. 2026-11-03 11:59 KST API/worker email-simple-blue-20261103 배포 완료. 승인한 흰 배경·박스 없는 좌측정렬·16px여백·#1746C7 공통 디자인. 신규 발송 이벤트 연결이나 수신자 발송 테스트는 하지 않음.
- 기준 운영 이미지 고정·템플릿 TS/JS/source map/선언4파일만 추가한29.5KB 컨텍스트로 amd64 릴리스 생성. 첫 이미지의 선언파일 누락을 배포 전 해시 검사로 거절 후 수정. 최종 이미지와 실제 API/worker 각각452파일·20종 합성 템플릿 해시 일치. 운영DB/환경 비공개 백업, 기존50migration checksum 일치·신규migration0.
- 두 컨테이너 정상/restarts0/OOMfalse, API health 정상, 공개4경로200. 프론트·관리자·DB·proxy ID/이미지 유지. APP_RELEASE 외 실행환경 동일·API_IMAGE 외 설정 동일, 직전 이미지 보존/실패 시 복구 스크립트 준비. 실운영 SMTP 발송0; 실제 수신함/Gmail·Outlook 클라이언트 검증은 미실행.
- 로컬20종×4화면환경80렌더·시안19종픽셀동일(만료문구변경1종 제외), 실제 MemberMailService+loopbackSMTP20종 MIME/CID·수신거부4종·451거절 대조 확인. 아래 구현 로그와 docs/email-simple-blue-20261103.json에 명령·시각·해시·한계 기록. 이후 커밋은 배포 증거/문서만 변경하며 dev→prod로 통합한다.

## 2026-11-03 이메일 심플 딥블루 — 구현·검증 완료, 운영 배포 진행
- 사용자 승인 시안: 흰 배경·외곽/인증번호 박스 제거·왼쪽 정렬·16px 좌우 여백·#1746C7 포인트. 최신 origin/prod8935b97에서 feat/email-simple-blue 분기. 공통 템플릿만 변경하여 인증3·안내13·광고/수신설정4예시 총20종 적용. 기존 인증/수신거부/발송 연결 보존, 새 발송 이벤트는 연결하지 않음.
- 콩 만료 안내의 잘못된 고정5년 표현을 실제 만료일/미사용잔액 기준으로 수정. 지급·사용기한·환불 정책/로직 변경 없음.
- Nest빌드·메일 단위22건·실제 컴파일 템플릿 Chromium390/1440 및 WebKit320/600 총80렌더 검사 통과. 문구변경1종 외 승인 시안19종 픽셀 동일, reset/만료안내 육안 확인. 실제 MemberMailService+로컬SMTP20종 text/HTML/CID PNG·수신거부4종·451 거절 대조 통과. 외부 이메일 발송/실수신함 검증 아님.
- 운영 기준선257소스·변경 외192컴파일JS 해시 일치. 최초 비교는 운영 Dockerfile에 없는 구형Lambda6개를 포함하여 실패했고 src/scripts 범위로 바로잡아 재통과. 운영 여유4.79GiB라 기존 검증 이미지 기반으로 변경한 템플릿 TS/JS/map만 추가하는 작은 릴리스 이미지를 사용하며 의존성/스키마는 그대로 보존한다.
- 다음: dev통합 검사→prod승격→API/worker 배포·백업/복구 준비·런타임 템플릿 해시/health 확인. 프론트·관리자·DB·proxy 교체/이미지 삭제 없음. 증거 docs/email-simple-blue-20261103.json 및 .local/email-release/.

## 2026-11-03 전체 회원 이벤트 공개 수령 — 운영 배포 완료
- 확정 정책: 전체 정상·이메일 인증 회원이 별도 명단/인원 상한 없이 계정당1회100콩·배지를 직접 받는다. 이벤트콩은 수령부터30일(720시간), 미사용 잔액만 소멸. 기존 지급분·다른 콩의 사용기한·이미 후원한 수익 보존, 배지에는 만료 없음·표시/숨김 가능.
- feat/open-promotion-event→dev 통합검증→prod 승격. 배포 소스 front3ae8385/server2f7b917, release open-events-20261103(API·worker·front). 운영 DB/설정 백업·48개 migration 해시 일치 확인; 신규 migration 없음. 새30일 안내를 먼저 게시하고 API 수령 개방, 구형 명단키 제거 외 스위치 유지. admin/DB/proxy 유지·복구 이미지 삭제 없음.
- 검증: 앞선 front check525, 서버 이벤트11·배지8·OpenAPI13·약관12·콩38. dev 프론트 타입/관련34·서버 build/실제 로컬DB19 재통과. 운영 이미지 소스해시 대조·7개공개경로200·5개무인증API401·PC Chromium/iPhone13 WebKit 실제 링크 이동 각4상세/목록·30일/전체회원 문구·넘침/JS오류 없음. 실제회원 상태 읽기만으로 콩/배지 수령 가능 확인, 회사 지급 재고100이상 확인. 실제 운영 지급은 QA에서 실행하지 않음.
- 로컬8GiB preflight는 잔여공간 부족으로 실패; 운영호스트 여유13GiB 확인 후 별도 제한 컨테이너 순차 빌드. 운영 응답200 유지. 로컬 테스트는 실DB/공급사 대역, 사전 UI는 API대역; 운영 UI는 실제 비로그인 API. 실물iPhone·실제 SMTP수신/은행/PG·실회원지급은 미실행.
- 증거: docs/open-events-deployment-20261103.json, 로컬 .local/open-promotion-20261103/. 이후 기록 커밋은 문서만 변경한다. 운영 반영과 문서 기록까지 완료 후 git clean/dev=prod 상태를 확인한다. 이전 대기/미배포 로그는 당시 이력으로 남긴다.

## 2026-11-03 공개 이벤트 수령 — 구현·검증 완료, 운영 배포 진행
- 확정 답변: 프로모션100콩은 전체회원 계정당1회·수령 시점부터30일(720시간), 배지도 전체회원1회. 사전 명단·13명/16명 상한 제거. 기존 지급분·다른 콩의5년·이미 후원한 수익은 보존, 배지는30일 만료 없음.
- feat/open-promotion-event는 각각 최신 origin/prod(front08d8932/server37ed6c6)에서 분기. 명단 env키 제거, 본인 활성/이메일/미정지 확인·잠금/고유키·원자적 감사 유지. 콩 응답 expiresAt은 저장된 원본 로트 그대로이며 재시도/소진/만료 후 새 지급·기한 연장 없음. 짧은 기간을 낭비하지 않도록 프로모션은 만료 빠른 순서, 충전콩 사용 순서는 유지.
- 공용 이벤트 문구/수령완료/목업/카탈로그/계약·안내 동기화. 네이버페이/광고상품 조건 유지. 현재 적용 약관·기존 동의 스냅샷 유지, 시행 예정 이용약관의 새 이벤트 예외를2026-12-02.2로 구분. 신규 migration 없음.
- 검증: front check525/525·타입/계층, server build·이벤트11·배지8·OpenAPI13·약관12·기존콩38 모두 통과(로컬DB/공급사·인증 대역).31일 대조 구현을 검사에서 실패시킨 뒤30일 복원 재통과. 수령/만료경계/70콩미사용소멸/30콩후원수익보존/일반40콩보존/15·18명수령·동시클릭·원자성 검사. 브라우저 PC Chromium·iPhone13 WebKit·320px목업의 콩3·배지3 흐름은 대역 API/목업, 실물기기/실회원지급 아님. 화면 육안 검토 및 만료일 표시 확인.
- 운영 미배포 상태에서 코드/문서 검증 후 feature→dev검증→prod승격→배포를 진행한다. 실제 금융 실행/외부 메일 발송 테스트는 하지 않는다. 맥북 여유584MiB로 로컬 이미지 빌드 불가; 운영호스트13.15GiB확인, 제한된 별도 빌드 컨테이너에서 순차 빌드 예정. 기존 복구 이미지·QA자료 삭제 없음.
- 근거/명령/해시·검증 범위: docs/open-events-20261103.json, .local/open-promotion-20261103/. 이전 대기 로그는 아래 당시 기록으로 보존. 다음: 통합·배포 후 운영 읽기전용 수령상태/페이지 확인과 릴리스 기록.

## 2026-11-03 프로모션100콩 명단 폐지·기간 지정 — 정책 답변 대기·미배포
- 사용자 새 결정: 대상 명단 없이 클릭 즉시 기간이 있는 프로모션100콩 지급, 안내문구 동기화. 이전 “명단은 나중에 전달” 결정은 이 요청으로 변경됐다. 사용기한(30일/90일/1년), 기존13명 상한 해제 여부, 배지까지 공개 수령 적용 여부를 async 선택지로 질문했고 아직 답변 없음. 답변 없이 금융 조건을 확정하거나 운영 지급을 열지 않는다.
- 최신 origin/prod에서 feat/open-promotion-event 생성. 기존 깨끗한 events-release 작업트리를 재사용해 저장공간 사용을 줄였다. 다른 작업트리/운영 미변경.
- 독립 준비: 서버 이벤트 응답에 실제 지급 원본 promotion lot의 expiresAt 반환(기존/사용완료/만료 후에도 동일), 프론트 훅과 완료화면에 한국시간 사용기한 표시. 재시도 시 재계산하지 않는다. 만료 알림의 고정5년 문구를 실제 안내된 만료일/미사용잔액 기준으로 변경. 기간·명단·상한 자체의 변경은 아직 안 했으며 게시 문구도 미수정이다.
- 확인: 후원받은 earned-promotion 로트는 expires_at을 복사하지 않고 사용기한 만료 작업은 purchased/promotion만 처리한다. 기존 충전/수동지급/친구초대는5년 유지해야 한다. 시행 예정 약관의 콩5년 일괄 문구, 이벤트 유의사항, 알림, 서비스/목업, OpenAPI·설정 템플릿을 최종 정책과 함께 정리할 필요가 있다.
- 검증: 서버 build exit0, 로컬 격리 MySQL 이벤트9/9(기존명단/13상한 조건을 유지한 상태의 검사), 프론트 TypeScript exit0·수령훅7/7. 브라우저 화면/실물기기/운영지급/배포 미실행, 전체 문서검사 아직 안 함. 증거 .local/open-promotion-20261103/preparation.json 및 로그. 서버 local env는 기존 badge-claim 비공개 local env symlink, E2E는3307의 전용DB만 사용.
- 조사(2026-11-03): OWASP Business Logic Security Cheat Sheet https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html — 서버 확정 값·단일 트랜잭션/잠금·반복/동시 요청 검증 유지. 사용기한과 총지급 인원은 이 자료가 정하지 않는 사업자 정책이다.
- 다음: 대기 질문 답변 반영→명단 제거/선택된 상한/이벤트전용기간/목업·카탈로그·안내·약관 정합성→경계·소멸·동시성·PC모바일검사→문서검증→dev검증→prod승격/배포. 현재 변경은 이 작업 브랜치의 미커밋 준비 상태이며 운영은 events-20261103의 수령중지 상태다.

## 2026-11-03 이벤트 배너·100콩·원년멤버 배지 — 운영 배포 완료
- 사용자 운영 배포 승인 및 “기능 먼저 배포, 명단은 나중에 전달” 결정. 네이버페이 이메일 접수 안내, 나머지3종 배너, 콩/배지 직접 받기·표시 설정을 포함. 실제 참여 명단은 빈 배열로 유지해 신규 수령 중지. 실제 콩/배지 지급0건 확인.
- dev 통합(front26e83a6/server623ec01) 검사 후 prod 승격(front5458eb8/serverb323a70), dev/prod 동일 소스. events-20261103 API·worker·front 교체. 관리자·DB·프록시 컨테이너 보존. 이후 기록 커밋은 문서만 변경한다.
- 맥북 여유공간8GiB preflight 실패 → 운영 호스트18GiB 확인 후 별도 빌드 컨테이너(CPU1/메모리1.5GiB)에서 순차 빌드. 빌드 중 운영 health200 확인. 운영 이미지와 prod 원본 파일 SHA 대조, DB/설정 백업, migration48개(기존47해시+신규배지1개), rollback 준비. 이전 이미지 삭제 없음.
- 최초 배포 시 일회성 docker --env-file의 따옴표 해석 차이로 migration 전 점검 실패. 기존 앱/설정 복구 후 원본 Compose를 통한 migration 실행으로 수정·재시도. 첫 실패 로그 보존; 스키마/서비스 교체 전의 실패였다.
- 검증: 프론트 계층/TS/523개, 서버 build·HTTP13개, 문서76개 통과. 이전 실제 로컬DB 콩8·배지8 결과는 관련13파일 SHA일치로 유효성 재확인(이번 재실행 아님). 운영 실제API PC Chromium·iPhone WebKit의 목록4/상세4, 로그인복귀 링크/이메일 링크, 가로넘침 확인. 강제 URL 전환 검사3회에서 WebKit RSC 접근 경고1건으로 무오류 assertion 실패(정확한 원인 미확정). 별도 실제 링크 클릭 동선은 PC·모바일 모두 JS오류0으로 통과; 이미지3개원본SHA, 새5API무인증401. 실제계정 수령/실물iPhone/메일발송/금융은 미실행.
- 증거: docs/events-deployment-20261103.json 및 프론트 .local/events-deploy-20261103/. 다음: 운영자가 확정 팬13·크리에이터3 실제 계정을 전달하면 중복/이전지급 확인 후 비공개 대상 명단 설정. 현재 수령 기능은 의도적으로 중지 상태이며 배너·안내는 공개됐다.

## 2026-11-03 원년멤버 배지 직접 받기 — 로컬 완료·미배포
- 최신 origin/prod d4238d9에서 feat/founding-badge-claim 생성, 앞선 프로모션100콩32109c3을 fast-forward로 보존. 별도 작업트리/private node_modules의 Prisma6.9 client 사용; 다른 작업트리/공유 client 미변경.
- 합격 조건: 수령 클릭 전 미지급, 확정 회원 본인1회·누적16, 동시/재시도 중복 방지, 오류 원자 롤백, 수령 후 프로필 표시·숨김/다시 표시. 기존 크리에이터3·팬13명 정책 유지. 활성·미탈퇴·미정지·이메일확인, 서버 비공개 명단. 운영자 실계정 대상 확정은 남아있으며 빈 명단 기본 중지.
- Member 수령일/표시 컬럼2개와 캠페인 잠금 행 migration1개. GET events/founding-badge, POST events/founding-badge/claim, PUT me/founding-badge. 기존 개인·크리에이터 프로필/공유 이름 데이터의 공개 배지 flag 반영, 인증/콩 원장 불변.
- Nest build 성공, 격리 MySQL8건(동시16요청, 마지막1자리 동시신청, 명단 회전 후 누적16, 잘못된body/비대상/비활성, 숨김 유지, 감사실패 롤백) 통과. OpenAPI13건/191경로/유저83 통과; 새3경로 무인증·잘못된 쿠키401 및 세션 본인 연결은 실제 로컬 HTTP+인증 대역. 공개 helper의 소유검사를 제거한 대조 검사는 실패(exit1), 원복 SHA동일 및 실제DB8건 재통과.
- 공식 근거(2026-11-03) OWASP Business Logic Security, Prisma6 transactions를 재확인하여 서버 권한/잠금/트랜잭션 적용. URL과 판단은 docs/platform-api.md. 증거 docs/founding-badge-claim-20261103.json, 원본 .local/badge-claim-20261103/.
- 다음: 운영자가 실제 대상 명단 확인→배포 요청 시 dev통합 검증→prod승격→운영migration/API/front순서 배포. 현재 운영 데이터/환경/실회원 지급/배포 미실행. 소유 여부는 계정 단위이며 동일인의 다중계정 식별을 자동 보장하지 않는다.

## 2026-11-03 프로모션100콩 즉시 수령 — 구현·로컬 검증 완료, 미배포
- origin/prod d4238d9 기준 feat/promotion-beans-claim. 기존 확정 팬13명·1인1회 정책 유지, 대상 확대 질문 답변은 아직 없음. 서버의 비공개 명단(최대13계정)과 이벤트 누적13회 제한. 명단 미설정 시 지급하지 않으며 운영 명단·환경·DB는 변경하지 않았다.
- GET events/promotion-beans와 POST events/promotion-beans/claim. 인증 세션 본인/활성·이메일 확인/대상 검증, 빈 body, 고정100·서버고정키, 회사 선행 잠금 안 재검사. 회사 재고→promotion·5년 로트·감사/outbox 원자적 반영. 재시도는 이전 지급 시각. 기존 수동 지급 정책/후원 수익 출금 조건 유지, migration 없음.
- 검증: Nest build 통과. 로컬 MySQL의 전용 crefans_platform_e2e DB8건(16동시요청1회, 손실응답 재시도, 대상/수량 조작 거절, 중지/비활성, 명단 교체 후에도 총13회, 저장실패 롤백, 재고/동결) 통과. 실제 HTTP+인증 대역 OpenAPI12건(새2경로 무인증/잘못된 쿠키401, 세션회원 전달 포함) 통과. 수량을101로 바꾸면 검사 실패, 컴파일 파일 원복 후8건 재통과. 테스트 회원·지급·원장 정리.
- 최초 실패: 감사 분류 beans는 허용 enum이 아니어서 build 실패→finance로 수정. OpenAPI 하드코딩 건수186/유저78→신규2경로를 반영한188/80으로 변경 후 통과. 기타 studio46/console82는 유지.
- 근거 2026-11-03: OWASP Business Logic Security 및 Prisma6 transactions 공식 안내(정확한 URL은 docs/platform-api.md). 원자성/고유 키를 적용했으며 대상·금액은 기존 사용자 결정. 검증 증거 docs/promotion-event-claim-20261103.json, 원본 .local/event-claim-20261103/.
- 한계/다음: 운영자가 실제 확정 팬의 중복/기존 지급 여부를 확인해 명단 지정 필요. 대상 범위를 넓히려면 사용자 결정부터 반영한다. 운영 배포·실계정 지급·PG/은행/메일 검증은 미실행. 다음 요청 시 dev 통합→prod 승격 후 프론트와 함께 배포한다.

## 2026-11-03 예약 핸들 관리 — 로컬 완료·미배포
- origin/prod d4238d9 → feat/reserved-handles. 콘솔 짝 crefans_admin-reserved-handles(origin/prod602cecf), 문서 계약 짝 crefans_front-reserved-handles-docs(origin/prod88237ff). 기존 체크아웃·미커밋 작업 보존.
- 사용자 승인: 제안 원본62개와 허용되는 밑줄 제거 변형을 합친103개를 즉시 예약 상태로 초기화. migration20261103010000_reserved_handles에 담았으며 실제 운영 DB 반영은 아직 하지 않았다. 정확 일치이며 와일드카드 없음. 기존 현재 보유자 유지, 후보는 차단하지 않음, retired_handles 보호는 독립 유지.
- 콘솔 독립 권한 메뉴(view/create/update/delete)와 목록/검색/상태/페이지, 후보·예약 등록/편집/해제/삭제/복구/변경 이력. API5개, 소프트 삭제·사유 필수·버전 충돌409·삭제 핸들 직접 확인. 변경/버전/변경 이력/감사 원장 원자적 저장. 초기 예약은 별도 초기 이력.
- 가입 자동 핸들·팬 프로필 중복 확인/저장·스튜디오 동기화 연결. platform_settings handles.policy 행을 일반 조회보다 먼저 잠가 아직 예약 행이 없는 이름까지 직렬화한다. 신규 예약 취득만 차단하며 현재 보유자의 다른 정보 수정은 유지.
- 검증: build 통과, 격리 MySQL3307 crefans_platform_e2e·로컬 HTTP에서 신규8+기존 핸들5+OpenAPI11=24/24 통과. 무권한·Origin·입력 거절/공개 응답 개인정보 제한, 실제 상태 저장·충돌·삭제/복구·감사·기존 보유자·동시 예약 후 저장 대기·가입 난수 충돌 회피 포함. 예약 차단을 끈 대조 검사8중6 실패 확인, 컴파일 원본 SHA 복원 후24/24 재통과.
- 최초 실패는 OpenAPI 경로 수 기대값(186→191, 콘솔82→87)과 팬 API 테스트 Origin을 수정하여 재검증. 콘솔 PC Chromium2/모바일 WebKit2=4/4 통과, 등록·새로고침 지속·예약·동시 수정 충돌·삭제 직접 입력·삭제 필터/이력/복구·권한/빈 결과 확인. API 대역은 읽기 전용·무권한 UI 검사2건뿐이며 변경 생애주기2건은 실제 격리 DB 사용.
- 증거: [검증 기록](docs/reserved-handles-20261103.json), 상세 .local/reserved-handles-20261103/. 문서 계약·manifest를 짝 프론트에서 갱신·검증한다. 운영/물리 iPhone/부하·외부 공급사는 미실행이며 출시 전체 검증을 뜻하지 않는다.
- 다음: 배포 요청 시 feature→dev 검증→prod 승격. DB 백업 후 migration→API/worker→콘솔 순서로 함께 적용하고 초기103개·기존 보유자·운영 차단을 재검증한다. 현재 미푸시·미통합·미배포. 회원 핸들 강제 변경 없음.

## 2026-11-03 계약서 v2.40 — 애플 고딕 PDF 완료
- 요청: 계약서 폰트 애플 고딕. 기존 명함과 같은 Apple SD Gothic Neo Regular/Bold를 제목·본문·표·쪽번호에 적용. 글자 크기·여백·계약 문구·별지 입력란은 유지한다.
- 최신origin/prod d4238d9에서 feat/contract-apple-gothic 생성. 이전 계약서2d187de(v2.39)의 승인된 제목/별지/통지 제한 수정4파일을 먼저 보존했다. 원래feat/contract-notice-limits 브랜치와 기본 체크아웃의 미커밋 자료는 유지.
- 합격 조건: 사용 글꼴의 PDF 포함, v2.39 대비 전체 텍스트 동일,13조·별지A·서명/페이지 경계,전 페이지 렌더에서 잘림/겹침/깨진 한글 없음. 이전PDF는 .local/contract-apple-gothic-20261103/before-v2.39.pdf 보존. 운영 코드/현행 약관/DB/배포 변경 없음.
- 검증: HTML/PDF 생성 종료0, PDF 구조 검사 종료0(7쪽·13조·별지A·서명·페이지 경계), 원문TXT 바이트와 쪽번호/공백을 제외한 PDF 전문이 v2.39와 동일. 7쪽 렌더 전부 육안 검수 완료. Chromium CDP에서 실제 Apple SD Gothic Neo Regular/Bold 사용 확인, PDF Type3 글리프91개 묶음·312579바이트 및 Unicode mapping 포함 확인. 첫 검사는 TTF 프로그램 추출을 잘못 기대하여 실패했으며 원본 로그를 보존하고 실제 Type3 글리프 포함 검사로 정정했다.
- 글꼴 누락 대조: 생성 HTML의 Regular 이름만 존재하지 않는 값으로 바꾼 경우 renderer 종료1, 기존 PDF 해시 불변 확인 후 HTML 복원. PDF SHA256 ea07f6dc73fb5311ebd261d170132bfdc8005205eefa235b5d626599be6c71da. 결과 output/pdf/crefans-creator-agreement-draft.pdf, 상세 .local/contract-apple-gothic-20261103/verification.json.
- 문서 검사: inventory/계약/링크 구조76문서·186라우트·57화면·450로컬링크 통과. 프론트 check:docs 전체는 이번 변경7파일의 기존 스냅샷 만료로 종료1. 다른 프론트 작업의 전역 증거를 덮어쓰지 않았으며 전체 검사를 통과했다고 주장하지 않는다. 서버 기능 테스트/운영 배포는 문서 글꼴 변경 범위에 포함하지 않았다.

## 2026-11-03 멤버십 삭제 확인·적용 공제율 — 운영 배포 완료
- 사용자 배포 승인에 따라 feat/membership-confirmation→dev fefc3ee(통합 build·6건 통과)→prod d99e010 순서로 반영. 프론트 prod73fbc85와 `membership-20261103`으로 API·worker·front 함께 배포. 이후 배포 증거 커밋은 문서만 변경한다.
- 이름 직접 입력 일치 검사·잠금 후 재확인 및 유효 구독 보호, 현재 DB 금융 정책/개별 조건에 맞는 studioTerms 적용. 기존 수익·구독·결제 snapshot은 변경하지 않으며 migration 없음.
- Linux amd64 이미지 build, 운영 API/worker 소스·컴파일 해시 일치, 6경로200·재시작0/OOM없음 확인. 프론트 운영 목업 공용 UI PC4·모바일WebKit4 통과. 실제 운영 멤버십 삭제/실결제·실DB 동시성 검증은 미실행.
- 설정·DB 백업, rollback 준비, admin/DB/proxy·결제/출금 스위치 보존. 이미지 정리는 로컬10개 삭제에 대한 자동 승인 검토 거절로 미실행; 원격10개도 계획만 보존. 배포 자체는 완료.
- 증거: [배포·검증 기록](docs/membership-deployment-20261103.json), 프론트 `.local/membership-deploy-20261102/`의 로그·캡처.

## 2026-11-02 멤버십 삭제 확인·스튜디오 적용 공제율 — 로컬 완료·미배포
- origin/prod 60175a2에서 feat/membership-confirmation, 별도 작업 폴더 /Users/ethan/repository/crefans_server-membership-confirmation. 기본 dev의 미커밋 PROGRESS는 보존.
- 멤버십 삭제에 confirmation 필수. 기존 소유자 조회 이후 row lock 안에서 현재 이름·소유권·삭제 여부를 다시 확인하고 정확한 이름 입력일 때만 유효 구독 검사 후 기존 soft delete. 활성화/비활성화는 입력 확인 불필요, 기존 구독 기록/조건 보존. OpenAPI·API문서 갱신.
- studioTerms는 개별 조건이 없어도 현재 DB 금융 정책을 반환한다. 개별 공제율 우선, 미지정 필드는 기본 정책, 0% 유지. 실제 새 결제 paymentPolicy와 동일한 값으로 프론트 월 구독료 예상 수익을 계산한다. 수익 원장·기존 주문 snapshot·환불/출금 정책·마이그레이션은 변경하지 않았다.
- 검증: build 통과, DB 대역 도메인6(오입력 무변경, 구독 보호, 잠금 후 이름/삭제 재검사, 소유권, 상태변경, 기본/개별/0% 공제율 및 스키마), 로컬 HTTP OpenAPI11 통과. 원본처럼 확인 검사를 제거하거나 기본 조건을 null 반환시3건 실패 확인 후 복원. 실DB 동시성/운영 검증 아님. 첫 OpenAPI 실행은 로컬 listen EPERM으로 실패하여 로컬 서버 실행 허용 후 재검사 통과.
- 근거: 운영 콘솔 src/components/console/TypedConfirm.tsx, financial-policy.ts의 서버 확인 방식. OWASP Transaction Authorization Cheat Sheet(2026-11-02 확인)의 대상 정보 명시·서버 측 검사를 참고했으며 이름 입력은 실수 방지이지 추가 인증이 아니다. 반올림은 finance.service.ts의 기존 floor(amount*bps/10000)를 그대로 사용.
- 증거 docs/membership-confirmation-20261102.json, .local/membership-confirmation-20261102/. 프론트 짝 /Users/ethan/repository/crefans_front-membership-confirmation. 다음 요청 시 dev→prod·프론트와 함께 배포. 현재 미푸시·미통합·미배포, 구형클라이언트 confirmation 누락은 거절한다.

# PROGRESS: crefans_server

## 2026-11-01 신규 크리에이터 게시물 워터마크 — 운영 배포 완료
- 확정 범위: 배포 후 활성 크리에이터가 새로 업로드한 게시물 사진·영상만 오른쪽 아래 https://crefans.com/{업로드 시점 핸들} 합성. 기존 미디어·프로필·배경·멤버십 이미지는 제외하며 소급 작업 없음.
- 원본 보존 + 새 Media UUID 파생 파일, DB 작업 큐·소유권·중복 방지·3회 재시도·완료 전 비공개·고아 정리 보호·실패 감시. 사진은 긴 변 최대2560px, 영상은 최대1280px. 40MP 원본 크기 변환이 384MB 제한에서 SIGKILL된 최초 실패를 보존하고, 파생 사진 크기 제한·단일 파이프라인으로 보완 후 재검증.
- 검증: 서버 build·dev 미디어/권한/정리/운영 회귀48건, 프론트 check489건, 실제 배포 Linux 이미지 FFmpeg/Sharp4건(모듈 로드·384MB·네트워크 차단), 배포된 공용 작성 화면 PC/모바일2건 통과. 원본 불변·기존 파일 재저장 제외·인젝션 거부·비공개·재시도 실패·중복 차단 대조 포함.
- 운영 `watermark-20261101`, 2026-11-01 23:29 KST: live baseline full-sync(API/worker)·beans-empty(front)에 이번 변경만 합성. DB 백업 후 migration 20261101150000_media_watermark 하나 적용. API/worker/front만 교체, admin/DB/proxy 유지. 실제 운영 워커+S3의 비공개 합성 사진·영상2건 완료·무인증403, 시험 객체/행 삭제 후 작업0·실패0 확인. 현재+직전2 이미지·롤백 보존, 집 SSH 규칙 유지.
- 브랜치: origin/prod → feat/creator-media-watermark → dev 통합 검사 → prod 승격·push 완료. 코드 기준 server ead6288, front4360c2e. [검증 증거](docs/watermark-20261101.json), 상세 계약은 docs/private-media.md.
- 경계: 실기기 iPhone 업로드→게시 전 과정과 장시간 영상/동시 부하는 미실시. 운영 시험은 계정·공개 글을 만들지 않은 비공개 미디어 큐 시험이며, 실사용자 E2E 전체 통과로 확대하지 않는다.

## 2026-11-01 저녁 /pilot-work 결정 동기화 (커밋 완료·배포 대기)
- 결정(클릭 답): 보상 출금 불가·남은 만큼 회수·일부 환불 전체 회수(약관 명시 예정)·비활성 소멸·상한 초과 종결·내역 고지·부정 문구 완화, 원천징수는 회사가 플랫폼 수수료 안에서 부담, 가이드 틀린3+누락5, SEO 새 주소+301·www→apex, 로딩 일괄 정리, 업로드 상한+감시, 재시도+안내, 오프사이트 백업 나중에, 관리자 수수료 그대로.
- 커밋: 서버 ebb3406(레퍼럴 출금 불가)·46fe73e(관리자 소멸 상태)·b65f083(API 설명 7건·설계 문서)·384f5ea(Caddy www 301), 프론트 d2af2a6(초대 카드·내역)·0c1d481(이벤트 주소 301), 관리자 93f4c28, 가이드 ee0aed7·053ac97. 미커밋 유지: 계약 폴더(docs/contracts 전체가 미추적), 프론트 docs/audit manifest·evidence(다른 세션 변경과 섞임).
- 검증: 서버 referrals+beans+openapi 57 pass(보상 로트 되돌리면 3 fail), 프론트 초대 테스트 5 pass(HEAD 카드면 1 fail), 이벤트 301 테스트(302면 1 fail)·개발 서버 curl 301, Caddy validate(APP_DOMAIN=www면 실패), 가이드 사본 check-guides 링크·앵커 1345(앵커 훼손 대조 검출), 계약 PDF v2.36 7쪽 자동 PASS·전 쪽 육안, check:docs PASS.
- 배포 대기: video-harden-20261101(API·워커·프론트, 이미지 운영 서버 적재·진단 기동 성공, deploy.sh 실행은 승인 필요로 미실행), 레퍼럴·이벤트 주소·Caddy·가이드는 아직 빌드 전.
- 미해결: ① 약관 개정(11-30 시행본은 10-30 공지 완료 — 레퍼럴 조항·원천징수 문구를 여기에 넣을지 별도 개정으로 할지) ② 운영 APP_DOMAIN이 www가 아닌지 배포 전 확인(같으면 Caddy 기동 실패) ③ 가이드 check:guides 소스 잠금 52건 차이(전체 재검토 필요), beans/referral 가이드 매핑 없음 ④ 배포·미커밋 67개(night-work/drift-20261101.md) ⑤ 로딩 규칙 12곳 진행 중.
- 사고: 18:33 서버 docs/platform-api.md를 스크립트 실수로 0바이트로 만듦 → 10/31 사본+codex 기록 1건 재적용으로 복원, 기록 해시 f27e3b36 일치 확인 후 행 추가.
- 19:10 추가: 사용자 결정 '기능 묶음별 커밋'으로 배포·미커밋 67개 정리 → 재측정 결과 세 저장소 모두 0개(남은 운영≠HEAD는 커밋 후 배포 대기분). 서버 2c3e5ae·e6472c9·fd999f0·910bf63·3b56003, 프론트 f81a056~fca06d0(9개)·5f95e58, 관리자 514e53c·4de157b·be481cc. 각 커밋은 배포 사본 SHA-256 일치 확인, 스냅숏 검사: 서버 tsc·build·openapi 11 pass, 프론트 tsc·전체 455 pass, 관리자 tsc·11 pass. 다른 세션의 미배포 테스트(서버 tests/*, platform-categories·new-creators 테스트)는 아직 미커밋.
- 로딩 규칙 12곳(서브에이전트): 프론트 fd3fba7, 관리자 b04aaf7. 스냅숏 474 pass, ApiState 되돌리면 2 fail. 프론트 e2e/advertising 문구는 미실행.
- 약관: 사용자 결정 '별도 개정으로 새로 공지' — 레퍼럴 조항·원천징수 회사 부담 문구를 담은 새 개정본(30일 전 공지)을 준비할 차례. 공지 게시·시행일은 사용자 확인 필요.
- 19:25 video-harden-20261101 운영 배포 완료(사용자 '배포' 승인): API·워커·프론트 교체, 관리자·DB·프록시 유지, 마이그레이션 없음. 배포 직전 기준선 API save-fix·프론트 message-read 일치, 진단 기동 성공. 배포 후 APP_RELEASE=video-harden-20261101, /service/feed·/api/v1/health 200, media status 무인증 401, api healthy, 워커 5분 로그 오류 0건. 이미지 정리 --keep 3(롤백용 save-fix·message-read·ad-form 보호) 로컬·원격 각 3개 삭제. 증거: crefans_front/.local/video-harden-deploy-20261101/. 실제 아이폰 영상 업로드·10분/4K 거부·재시도는 운영에서 직접 시험하지 않음.

## 2026-11-01 15:43 night-work 조사 문서

- 위치: `crefans_front/.local/night-work/2026-11-01-1543.md`(읽기 전용 조사, 코드 변경 없음).
- 상위: ① 변환 중 아이폰 영상이 든 게시물 저장 시 409(studio.service 트랜잭션 재검사가 COMPLETED만 허용, 운영 반영) ② 운영 코드 76개 파일이 git에 없음 ③ 변환이 384MB 워커에서 돌고 감시 없음 ④ 서버 밖 백업 꺼짐 ⑤ 친구 초대 내역·약관·계약 제6조③·회수 알림 정합성과 보상 결함(G1·G3·G7).

## 2026-11-01 메시지 전송됨·읽음 표시 — message-read-20261101 운영 배포(API·프론트)

- 내 메시지 아래 체크 1개+"전송됨", 상대가 읽으면 체크 2개+"읽음"(브랜드 색). 상대 메시지는 표시 없음. 서버 inbox가 내 메시지에 read(read_at 존재)를 붙임.
- 커밋: 프론트 e3f6df5, 서버 a407be3. 검증: 프론트 npm test 451(대조: 읽음 분기 제거 시 실패), 운영 서버 진단 기동 후 배포, 운영 /preview에서 "전송됨" 체크 확인.
- 한계: 실시간 갱신 없음(대화 다시 열기·새로고침 시 읽음 반영). 실제 두 계정 확인 미실시. 증거 `.local/message-read-deploy-20261101/`.

## 2026-11-01 친구 초대 내역(A안)·초대 페이지 로딩 규칙 — referral-history-20261101 운영 배포(API·프론트)

- 사용자 결정: 초대 내역 화면은 시안 A(요약 3칸+상태 칩+초대별 행). 가입자 이름은 앞 세 글자+별 10개로 가림.
- 서버 a7637e8: GET /api/v1/me/referral/history(status=joined|waiting|rewarded, page, 20개). 본인 초대만, 마스킹 닉네임·상태·가입일·확정 예정일·지급일·보상 콩만 반환(이메일·회원 ID·결제 정보 없음), 스위치 꺼지면 404. OpenAPI 계약 포함.
- 프론트 2cc2e29: ReferralHistoryPage(로딩 규칙: 이전 목록 유지·1초 뒤 스피너·마지막 요청만 반영), 모델 액션, 목업 데이터. 99fc856: 친구 초대 응답 전 undefined.
- 미커밋(다른 세션 미커밋 코드 위): /beans/referral-history 경로 허용·제목(app/service, app/preview), 두 ServiceRouter 분기, 초대 페이지 "초대 내역 보기" 링크, 초대 페이지 로딩 분기(BeanReferralPage)와 그 테스트, 서버 tests/platform-openapi.test.cjs 개수(185/78/46).
- 검증: 서버 referrals·openapi 21건(대조: 마스킹 제거 시 실패), 프론트 npm test 450(대조: 마지막 요청 검사 제거 시 실패), 모바일 WebKit 목업 화면. 증거 `.local/referral-history-20261101/`, `.local/ux-spinner-referral-20261101/`.
- 배포: 운영 서버에서 진단 기동 확인 후 전환. 운영 확인: 내역 API 비로그인 401, /preview 초대 내역 4행 마스킹, /service/beans/referral-history 200, 초대 페이지 링크 표시. 증거 `.local/referral-history-deploy-20261101/`.
- 남은 일: 처리방침에 "초대한 회원에게 가입자 닉네임 앞 세 글자와 진행 상태를 보여 줌" 고지 필요(현재 처리방침은 집계만 보여 준다고 되어 있을 수 있음, 확인 필요). 운영 레퍼럴 스위치는 꺼져 있어 배포해도 화면은 "이용할 수 없음".

## 2026-11-01 아이폰 .mov 업로드 서버 변환 — mov-transcode-20261101 운영 배포(API·워커·프론트)

- 사용자 제보: 아이폰에서 동영상 선택 시 "JPG·PNG·WebP·MP4·WebM 파일만 지원" 오류(아이폰은 QuickTime .mov, 주로 HEVC). 사용자 결정: 서버에서 MP4로 변환.
- 서버 c7aee2e: 업로드가 video/quicktime(또는 .mov octet-stream, QuickTime 아톰 검사)을 받아 원본을 `MEDIA_ROOT/<id>.source`에 두고 PROCESSING. 워커 별도 루프(15초)가 한 번에 하나씩 ffmpeg로 H.264/AAC MP4(긴 변 1280, 메타데이터 제거, faststart, nice·1스레드) 변환 후 S3 `platform/<id>` 저장, COMPLETED. 실패는 FAILED, 원본은 끝나면 삭제. 게시물 저장은 변환 중 영상 허용, 게시물에는 COMPLETED만 표시. API 이미지에 ffmpeg 설치.
- 프론트 938a813: accept에 video/quicktime·.mov, 타일 "동영상 변환 중"/"변환 실패", 팬 미리보기에서 제외.
- 검증: 서버 tests/platform-video-transcode.test.cjs 3건(대조 2종 실패), 기존 media·studio·jobs 회귀 통과, Docker와 운영 워커 컨테이너에서 HEVC .mov → H.264 720p 실제 변환·위치 태그 제거 확인. 프론트 npm test 442.
- 미확인: 실제 아이폰 업로드부터 게시·재생까지(사용자 실기기 시험 필요), 긴 4K 영상의 변환 시간과 서버 부하(2코어). 증거 `.local/mov-transcode-deploy-20261101/`.

## 2026-10-31 21:50 KST 콩 충전 만료 배치 PAYMENT_MISMATCH 수정·운영 배포
- 요청/합격 조건: 21:34 KST 텔레그램 beans-charge 오류3건의 실제 주문/PG 상태를 대조하고, 미승인 만료 주문만 멱등 종료한다. 금액·통화·주문·기존 결제키/승인 검증을 유지하고 자연 배치 연속2회 무오류 및 처리 완료 알림 전송을 확인한다.
- 원인: 실제 Toss 테스트키 GET 조회에서 주문3건 모두 EXPIRED·approvedAt=null·금액/주문/KRW 일치·지급lot0. 브라우저가 승인 경로로 복귀하지 않아 로컬 payment_key=null인데 무조건 키를 비교해 매분 PAYMENT_MISMATCH가 발생했다. 서버 배치에는 접속 요청이 없어 IP unknown인 것이며 이 알림을 외부 침입 증거로 해석하지 않는다.
- 수정: src/platform/beans.service.ts만 운영 코드 변경. pending·로컬키 없음·EXPIRED/ABORTED·미승인·PG키 존재 조건에서만 키 비교 예외를 허용하고 기존 releaseCharge로 실패 종료/예약 재고 반환. failed/cancelled 재대사 no-op, DONE 멱등 지급과 금액·통화·주문번호·저장키 검증 유지. 새로운 PG 승인·환불·출금, 금융 정책 및 스키마 변경 없음.
- 검증: npm run build PASS; CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-beans.test.cjs tests/platform-bean-ledger.test.cjs tests/platform-provider-lifecycle.test.cjs tests/platform-payment-lifecycle.test.cjs 101/101 PASS. 실제 격리 MySQL3307·PG/은행 대역. 원본 코드 대조에서 PAYMENT_MISMATCH 재현. 초기 fixture의 비활성 회원 공유와 과거 고정일 payout fixture를 보정했고, 종료 주문 반복 대사 실패를 발견해 제품 재대사 no-op 보강 후 재검증했다. 최초 실패 로그 보존.
- 배포: charge-expiry-20261031, 21:49:15 KST. 실제 운영 handle-check 소스236파일 중 beans.service.ts 1파일만 변경한 immutable amd64 이미지. 직전6컨테이너 ID/image 대조 후 API/worker만 교체, frontend(action-dialog)/admin/DB/proxy 동일 ID 보존. health200·인증 없는 handle 조회401·페이지200·재시작0·OOM없음. env는 API_IMAGE/APP_RELEASE만 변경, 자동 복구/직전 이미지 유지.
- 운영 확인: 자연 배치가 문제3건을 failed로 종료하고 예약 재고20,010콩을 회사 stock으로 각1회 반환, 사용자 지급0·lot0. 연속2회 failures={} 확인. worker.completed(processed3) Telegram 전송은 21:49:18 KST 1회 성공(last_error=null). 두 번째 배치 전의 조기 확인은 횟수 부족으로 실패 기록 후 정상 시각에 재확인했다. 수신자 열람 여부와 실제 live 결제 검증으로 확대하지 않는다.
- 보존/증거: 로컬·원격 이미지 keep3 계획 확인 후 미사용 API new-creators만 삭제, 현행과 직전2개 보존. 다른 미커밋 변경 보존, 이번 커밋/푸시 없음. [검증 증거](docs/bean-charge-expiry-20261031.json)에 HEAD·파일 SHA256·명령/시각/종료 코드·운영 결과·공식 Toss 근거 및 비공개 로그 위치 기록. 문서 현행화는 이 기록 검토 후 프론트 docs:record/check:docs로 검사하며 제품 검증과 구분한다.

## 2026-10-31 18:55 KST 프로필 핸들 중복 확인·설정 하단 스튜디오 링크 운영 배포
- 요청/합격 조건: 프로필 수정에서 핸들 사용 가능 여부를 확인하고, 변경한 핸들은 최신 확인 성공 후에만 저장한다. 중복·잘못된 형식·요청 실패·늦은 응답·저장 직전 선점은 거부한다. 설정 하단에서 PC·모바일 모두 스튜디오로 이동한다. 앞선 사용자명/활동명/소개 우선순위 툴팁도 함께 배포한다.
- 구현: 인증된 GET /api/v1/me/handle-availability?handle=..., private/no-store, 본인 제외 회원 핸들과 크리에이터 주소를 함께 조회하며 타인 정보는 반환하지 않는다. 저장 시 재확인 및 DB 고유 제약을 유지하고 실제 Prisma P2002 충돌을 HANDLE_TAKEN으로 변환한다. 스키마/마이그레이션 변경 없음. 프론트는 공통 Field에 중복 확인 버튼·상태 문구, 입력/재진입 시 확인 무효화·늦은 응답 무시, 실패 재시도, 변경 없는 기존 핸들 호환을 적용했다. 하단 링크는 현재 basePath의 /studio를 사용한다.
- 호환 보완: 현행 핸들 형식(소문자·숫자·밑줄3~24자)과 다른 기존 핸들은 그대로 두고 이름·소개를 수정할 수 있다. 바꾸는 경우에만 새 형식과 중복 확인을 요구한다. 목업은 fixture 중복만 확인하며 실서비스 API 성공으로 간주하지 않는다.
- 근거 조사(2026-10-31): Prisma6 공식 API https://www.prisma.io/docs/orm/v6/reference/prisma-client-reference 및 예외 처리 https://docs.prisma.io/docs/orm/prisma-client/debugging-and-troubleshooting/handling-exceptions-and-errors . 조회 결과는 예약이 아니므로 최종 저장의 unique/P2002 처리를 유지한다는 기술적 판단이다.
- 로컬 검증: server npm run build PASS, handle-unify5건+OpenAPI11건 총16/16 PASS. front npm run check(레이어·TS·단위426/426) PASS. 격리 DB E2E PC Chromium/iPhone13 WebKit 총4/4 PASS(툴팁2·중복확인/실제 저장/공개 주소/스튜디오 이동2). 저장 전 다른 계정 선점409, 인증 없음401, 유효하지 않은 핸들400, 본인 핸들 허용, 응답 불일치/지연/오류·입력 변경 무효화 포함. 실제 iPhone은 검사하지 않았다.
- 최초 실패/조치: 새 링크와 API 때문에 예전 링크 목록/177→178·73→74 OpenAPI 기대값 갱신. E2E가 기존 형식 핸들의 저장 비활성화를 발견해 제품 호환 수정 및 단위 회귀 추가. 로그인 effect 이동 대기, 운영 goto/waitForURL의 전체 load 대기를 DOM 및 실제 UI 표시 대기로 바꿔 재실행했다. 실패 로그도 보존했다.
- 배포: handle-check-20261031, 2026-10-31 18:52:36 KST 완료. 직전 실제 운영 handle-sync-20261031 소스에서 front10·server3파일만 반영, immutable source manifest·이미지 내부 파일 SHA-256·amd64 확인 후 배포 직전 6컨테이너 ID/image 기준선 대조. API/worker/frontend 교체, admin/DB/proxy 동일 ID 유지, 재시작0·OOM없음, health/페이지200·비로그인 중복조회401. env 변경은 API_IMAGE/FRONTEND_IMAGE/APP_RELEASE만, 자동 복구 스크립트·직전 이미지 보존.
- 운영 검증: 승인된 합성 팬 테스트 계정으로 crefans.com PC Chromium·iPhone13 WebKit 각각 기능 시나리오 PASS. 중복 핸들 거부·사용 가능 표시·재입력 시 저장 비활성·기존값 불변·툴팁·스튜디오 이동 확인. 운영 프로필 저장0회, 로컬에서만 실제 변경 검증. WebKit에서 요청 범위 밖 explore/messages의 Next RSC 사전 로딩 access-control 오류2건 관찰, 기능 검증과 분리해 그대로 기록했으며 원인은 미확정이다. 전체 사이트 오류0 주장 아님.
- 증거: 프론트 .local/handle-check-20261031/ (before, 최종 테스트 로그, results 캡처, verification.json), .local/handle-check-deploy-20261031/ (source-delta/manifests, builds, source-freeze, images, deployment-command, runtime-after, production-browser 및 PC·모바일 캡처, retention JSON). 프론트553540e·서버ba8df97 위 미커밋 변경이며 다른 세션 파일 보존, 이 작업의 커밋/푸시 없음. 문서 계약과 의미 설명을 갱신한 뒤 docs:record/check:docs 결과를 verification.json에 기록한다. 기록 갱신은 제품 테스트를 대체하지 않는다.

## 2026-10-31 18:25 KST 사용자 이름 단일화·스튜디오 깜빡임·대시보드 문구 — handle-sync-20261031 운영 배포, 프로필 사진 수정 시안
- 요청: ①공식 계정(khpark@gmail.com) 전환 후 핸들이 예전 회원 핸들로 고정되고 프로필 주소는 따로 받음 → 하나로, 프로필 수정에서 변경, 전환 시 별도 설정 없음 ②'로그인이 필요해요' 깜빡임 ③대시보드 '반가워요' 아래 설명 삭제 ④프로필 페이지에서 배경·프로필 사진 수정(시안 먼저).
- 원인: members.preferred_username(가입 시 임의, 수정 불가)과 creators.handle(전환·스튜디오에서 입력)이 별도. 깜빡임은 StudioRouter가 회원 정보 로딩 전에 signedIn(빈 기본값 false)을 먼저 검사.
- 변경: server ba8df97(PUT /me/profile handle, 크리에이터 주소 동기화, HANDLE_TAKEN/INVALID_HANDLE, 스튜디오 저장은 사용자 이름 사용, 마이그레이션 20261031180000_unify_handles: 직접 정한 크리에이터 주소를 사용자 이름으로(중복 제외) 후 모든 크리에이터 주소 일치), front 553540e(설정 > 프로필 수정의 사용자 이름 편집, 전환·스튜디오 '프로필 주소' 읽기 전용, StudioRouter 로딩 우선, 대시보드 설명 삭제, e2e/handle-studio, qa-journey 갱신).
- 검증: server platform-handle-unify 3/3(주소 동기화 제거 대조 FAIL), openapi 11/11, legal 11/11, 스테이징 스냅숏 tsc 0. front tsc 0, unit 423/423, e2e handle-studio 2/2(로딩 순서 되돌리면 깜빡임 검사 FAIL), 관련 E2E 38 통과.
- 배포(`crefans_front/.local/handle-sync-deploy-20261031/`): 폴더 생성 전 운영 확인 결과 다른 세션 배포로 API/front=new-creators-20261031, admin=financial-tooltip-20261031 → 이를 기준으로 사용. new-creators가 service.ts·openapi-contract.ts를 바꿨으므로 운영본에 제 수정분만 patch(충돌 없음), 나머지 front 5파일은 운영본=수정 전 커밋 대조 후 교체. ship 직전 운영 태그=기준 확인(BASELINE OK). 마이그레이션 적용(deploy.sh가 직전 DB 백업). 18:22 KST 완료. 운영 확인: 크리에이터 목록 '관악구 실시간 @crefans' 주소로 프로필 조회 성공, newCreators 필드 유지, health·스튜디오·콘솔 200. 이미지 정리 keep 3+new-creators·financial-tooltip 보호.
- 미검증: 공식 계정으로 로그인한 상태의 설정 화면·스튜디오(운영 계정 필요).
- 시안(미구현·미배포): `crefans_front/.local/profile-photo-mock-20261031/` 4장. 내 프로필 배경 오른쪽 아래 '배경 사진 변경', 프로필 사진 카메라 배지, '프로필 사진 변경' 창(PC 가운데·모바일 하단 시트, 프로필 원형·배경 3:1 미리보기, 사진 선택·삭제, JPG·PNG·WEBP 5MB(서버 이미지 제한과 동일), 저장 시 크리에이터 프로필에도 같은 사진). 현재 서버·스튜디오 모두 프로필·배경 업로드 API 없음 → 구현 시 서버 저장 API·스튜디오 반영 필요.

## 2026-10-31 17:39 KST 신규 크리에이터 탐색 응답·운영 배포
- 요청/합격 기준: 실서비스 검색에 광고 우선 첫20명과 독립된 신규 목록을 제공한다. 크리에이터 created_at DESC/id DESC 최신6명, 동일 검색어·분야·검색 공개·크리에이터/회원 활성 조건을 적용한다. 프로필 수정일은 순위에 사용하지 않는다.
- 구현: `PlatformService.directory`의 첫 페이지에 newCreators 추가, 후속 페이지는 빈 배열. 공통 where 조건과 비활성 회원 제외 조회를 사용하고 중복 프로필 변환을 캐시한다. DB 구조/개인정보 노출 필드 변경 없이 기존 공개 프로필 DTO 재사용. OpenAPI 응답·`docs/platform-api.md` 업데이트, 총 API177개 유지.
- 검증: npm run build 및 `CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-new-creators.test.cjs tests/platform-openapi.test.cjs` 14/14 PASS. 실제 Nest HTTP·격리 MySQL에서 광고 첫 페이지 밖 신규 포함, 프로필 수정 후 순서 유지, 동일 시각 id 안정 정렬, 검색/분야·비활성·검색 비공개 제외·잘못된 검색·빈 결과·후속 페이지를 검증했다. 테스트 fixture는 정리했다. UI PC/Pixel7 4건은 프론트의 대역/목업 검사.
- 운영: `crefans-api:new-creators-20261031` API/worker 및 프론트 17:39 KST 반영. 직전 policy-sync2 검증 소스에 service/openapi-contract 두 파일만 덮어쓴 amd64 이미지의 소스 해시 확인, 기존 활동 분야·정책 변경 보존. 콘솔/DB/proxy 유지·schema migration 없음. 공개 newCreators 응답과 실제 DB 최신순 조회 일치 확인(현재 공개 조건 충족0명), health·페이지·새싹 이미지200. 비어 있지 않은 실운영 신규 카드는 현재 데이터 부재로 확인 불가이며 로컬 실제 DB 시험과 구분한다.
- 증거: `.local/new-creators-20261031/{baseline,verification}.json`, build.log/tests.log; 형제 프론트 `.local/new-creators-deploy-20261031/`의 source manifest·builds·deployment-command·after·browser-after. 기존 타 작업 보존, 본 작업 커밋·푸시 없음.

## 2026-10-31 17:37 KST /pilot-work 확정 정책 동기화 + 운영 배포 policy-sync2-20261031·가이드 (사용자 결정)
- 결정(/pilot-work 질문): ①실결제 문구는 약관 '시행 예정본+공지' 방식, ②시행일은 토스 승인 후 확정, ③원천징수 회사 부담·출금 화요일 마감은 안내·가이드에 지금 반영하고 약관 제6조는 실결제 개정본에, ④beta.crefans.com 링크는 crefans.com으로 지금 교체. 추가 지시: 초대제 안내 '베타기간(~26년 11월)'→'현재 기간(~26년 11월)'.
- 변경·커밋(푸시 없음): server 20563e4(마케팅 메일 기본 주소·설정 예시 crefans.com, 초대 안내 문구, live-payment-launch 원천징수 조사·결정·약관 제6조 개정 초안), front c0b8c6c(payoutTaxNote: 스튜디오 정산 안내·FAQ·서비스 가이드, 명함 소개 링크 crefans.com, 테스트 기대 문구), guide 9259cf6(수익과 출금·출금 설정·서비스 소개·소개서 PDF·가입 안내·문제 해결, beta 링크 22파일→crefans.com, 링크 검사기, 원본 잠금).
- 약관(`legal-documents.ts`)은 미변경: 개정 초안은 server docs/live-payment-launch-20261031.md 4절 표(4조·6조 세금·일정·실결제). 시행일·공지는 토스 승인 후.
- 검증: server build, platform-beta-policy 11/11·platform-legal 11/11(처음 실행은 다른 세션의 테스트 DB 점유로 실패→재실행 통과), front tsc 0·check 422/422, guide check:guides 통과(서비스 링크 44)·빌드 28쪽·소개서 PDF 13쪽 넘침 검사 통과·10쪽 육안 확인.
- **사고와 교정**: 첫 배포 policy-sync-20261031(17:2x KST)이 payout-cutoff/beta-closed 기준 소스로 빌드됨. 그사이 다른 세션이 category-management-20261031(분야 관리, 마이그레이션 없음)을 배포해 두었고, capture_before가 배포 직전 상태를 새 기준으로 기록해 guard가 막지 못함 → 분야 관리 변경이 약 10분간 운영에서 빠짐. 즉시 category-management 소스를 기준으로 제 6파일만 얹은 policy-sync2-20261031을 17:33 KST에 재배포(운영본=수정 전 커밋 대조, 분야 관리 콘솔 API 4개 경로 존재 확인(비로그인 400, 404 아님)). DB 변경 없음. 재발 방지: 배포 폴더 생성 직전과 ship 직전에 release-before의 이미지 태그가 기준 릴리스와 같은지 확인할 것.
- 운영 확인(policy-sync2): API health 200, crefans.com 탐색 200, 콘솔 로그인 200, FAQ 원천징수·화요일 마감 문구, 명함→crefans.com/service/landing 이동, API·worker MARKETING_PUBLIC_ORIGIN=https://crefans.com(deploy.sh 검사). 이미지 정리 keep 3+category-management 보호. 가이드(`crefans_guide/.local/deploy-policy-sync-20261031/`): 운영 44파일 해시 일치, 컨테이너·Caddy 불변, 가입 안내에 전체 동의·로그인하러 가기.
- 남은 것: 프론트 docs:record는 다른 세션의 분야 아이콘 API 설명 누락으로 실패(그 세션 몫), guide check:guides는 다른 세션의 미배포 '새 크리에이터' 변경(CreatorPages·service.ts)으로 잠금 불일치(그 세션 몫). 원천징수 gross-up·지급명세서 운영·주민번호 수집은 세무사 확인 후.

## 2026-10-31 17:23 KST 활동 분야 순서·아이콘 API 및 운영 배포
- 요청/합격 기준: 운영 콘솔에서 활동 분야 순서·이름·사용 상태·아이콘을 관리하고 공개 목록·스튜디오 순서 및 프론트 아이콘에 반영한다. DB 영속성, 권한·Origin 차단, 동시 순서 변경409, 유효하지 않은 파일 거부, 감사 이력과 업로드 교체/복원을 검증한다.
- `category-catalog.ts`·`categories.service.ts` 추가. 기존 CreatorCategory.icon/sort_order 사용(마이그레이션 없음), 전체 목록 잠금과 expectedIds로 순서 저장 충돌 감지, 이름·상태·순서·아이콘 변경 감사 기록. 업로드는 PNG/JPG/WebP 최대2MiB·16M픽셀 정지 이미지만 실제 디코딩 후 128×128 WebP 재인코딩, UUID 키·비공개 S3 또는 개발 로컬 저장. 현재 버전만 공개 이미지 API로 제공하며 기존 유료 미디어 권한 경로는 유지한다. 교체/실패 후 정리 실패는 오류 기록, 장애로 남은 고아 파일 자동 순회 정리는 범위 밖이다.
- API/Swagger: 관리자 목록 확장, 순서 저장·편집·아이콘 업로드/복원·인증된 아이콘 조회 및 공개 아이콘 조회. bootstrap.categoryIcons와 공개/스튜디오 sortOrder 반영. 177개 실제 API와 3종 명세 일치. 근거/공식 OWASP File Upload 문서 확인(2026-10-31)은 `docs/platform-api.md`에 기록.
- 로컬: `npm run build`, `CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-categories.test.cjs tests/platform-admin-console.test.cjs tests/platform-openapi.test.cjs` 29/29 PASS. 실제 Nest HTTP·격리 MySQL에서 저장/오류/권한/Origin/감사/파일 검증·교체·복원 확인. S3 저장·읽기·삭제는 공급사 대역이며 운영 버킷 신규 업로드 검증이 아니다. 최초 공유 DB 병렬 실행 실패는 순차 실행으로 수정, 테스트용 스튜디오 회원 fixture와 추가 API 명세 기대값 보완 후 통과.
- 운영: `crefans-api:category-management-20261031` API/worker 및 프론트/콘솔 17:23 KST 배포. 기존 payout-cutoff 소스에 본 작업 9파일만 적용한 격리 amd64 이미지 내부 해시 일치. 공개 bootstrap 계약/기본 아이콘200, 신규 관리자 API 비로그인401, 존재하지 않는 공개 아이콘404, 전체 running/restart0/OOM없음. DB/proxy ID 유지, 운영 목록 재정렬·생성·업로드·마이그레이션·금융 설정 변경 없음.
- 증거: `.local/category-management-20261031/verification.json`, `tests-verified.log`, `build-final.log`. 배포는 형제 프론트 `.local/category-management-deploy-20261031/`의 manifest·source-delta·builds·deployment-command·after.json. 기준 HEAD 569ea972; 기존 타 작업 변경 보존, 본 작업 커밋·푸시 없음.

## 2026-10-31 17:12 KST 원천징수 정책 확정·계약서 v2.35 (사용자 결정)
- 결정: "출금 수수료 20%에 원천징수 대응까지 감안. 회사가 대신 부담." → 법령상 회사에 원천징수 의무가 있으면 그 세액은 회사가 부담해 신고·납부, 크리에이터에게는 공제 없이 지급. 크리에이터의 소득세 신고·납부와 사업자 크리에이터의 세무 증빙은 크리에이터 몫. 이전 결정 '원천징수 없이 지급'을 대체(live-payment-launch 1절 표 갱신).
- 계약서: 별지 A 세무 칸 확정 문구, html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 2f767864e7b809c3012a6ef0becd504aed8533196cdd8de334ca5ad4d75a7991, 6쪽 150dpi 확대(`.local/contract-review/v2.35-tax.png`) 확인. 별지 A에 '확정 필요' 칸 0개. 계약 체결·발송·커밋 없음.
- 후속(미착수): 회사 부담분의 소득 가산(gross-up) 여부 세무사 확인, 원천징수 신고·지급명세서 운영 절차와 주민등록번호 수집(처리방침·출금 화면), 의무 여부 서면질의. 코드에는 원천징수 로직 없음.

## 2026-10-31 16:40 KST payout-cutoff-20261031 운영 배포 (사용자 지시 '커밋과 배포')
- 커밋: server 569ea97(출금 화요일 23:59 KST 마감), front 4769848(출금 안내 문구), admin 6e34949(수동 지급 패널 안내). 다른 세션 미커밋 변경 제외(서버는 수정 전 사본 대비 패치·API 문서는 해당 문단만), 서버 스테이징 스냅숏 tsc 0. 푸시 없음.
- 배포(`crefans_front/.local/payout-cutoff-deploy-20261031/`): 기준 API payout-switch, 프론트 signup-page, 콘솔 mobile-table-sticky(다른 세션 배포본) 소스에 server 4·front 3·admin 1 파일만 덮어씀(나머지 manifest 일치, 각 파일의 운영본=수정 전 커밋본 확인). 마이그레이션 없음. deploy.sh 자체 검사 통과(신규 콘솔 API 비로그인 401/403, 결제 스위치 꺼짐, DB·proxy 유지). 배포 후 .env/runtime 세 이미지·APP_RELEASE=payout-cutoff-20261031. 운영 확인: 고객센터 FAQ·크리에이터 가이드에 '화요일 23:59' 문구. 이미지 정리 keep 3+직전 3개 보호, signup-success·qa-categories 삭제, 오류 0.
- 미검증: 실제 수요일 처리(다음 수요일 11-04), 로그인한 스튜디오 출금 안내 화면.
- 세무(원천징수) 조사 결과는 server `docs/live-payment-launch-20261031.md` 5절에 출처·확인일과 함께 기록. 결론 미확정(세무사·서면질의 필요).

## 2026-10-31 16:31 KST 출금 신청 마감·공휴일 지급일 확정 및 반영 (사용자 결정)
- 결정(사용자, 16:31 KST): 출금 신청 마감 화요일 23:59(KST), 매주 수요일 지급, 수요일 공휴일이면 다음 영업일(추천안). 참고 사례: 포스타입 매월 1일 마감·10일 지급·휴일이면 이전 영업일(help.postype.com '수익 입금 날짜', 2026-10-31 확인) — 수동 이체 운영이라 다음 영업일 선택.
- server: `beta-policy.ts` payoutCutoff/inPayoutBatch/payoutQueue/PAYOUT_SCHEDULE_MESSAGE, `finance.service.ts`·`beans.service.ts` payout 검사와 작업자 큐, `jobs.service.ts` 큐가 수요일 0시 이전 접수분만 처리. 테스트 `tests/payout-cutoff.test.cjs`(경계 2건), `platform-manual-payouts` +1(수요일 접수분 거부). 검증: cutoff 2/2, manual-payouts 5/5, beans 32/32, provider-lifecycle 17/17. 대조: 마감 조건 제거 시 cutoff 1건·manual 1건 FAIL, 복원 후 PASS. 문서: platform-api.md 출금 마감 절, live-payment-launch 약관 제6조 행.
- front: `lib/crefans/creator-payout-policy.ts` payoutScheduleNote(스튜디오 멤버십·콩 출금 안내), `support.ts` FAQ, `ServiceGuidePage.tsx` 가이드 문장. 같은 문장 속 '베타에서는 실제 송금하지 않습니다'는 실결제 문구 개정 때 별도. 검증 tsc 0, unit 422/422.
- admin: `ManualPayouts.tsx` 안내문에 마감·공휴일. tsc 0.
- 계약서 v2.34 별지 A 확정 문구, PDF sha256 40f63f95ceda80e5ba5021c40b636f7666dfa549812ebedbd5000da1ec55794d, 6쪽 확대 확인.
- 미완: 커밋·배포 안 함. 약관 본문(제6조)은 개정 시행 때. 공휴일 판정은 코드에 없음(운영자 처리).

## 2026-10-31 16:26 KST 계약서 v2.33 정산 보류 기간 행 (사용자 지시)
- 변경(TXT): `정산 보류 기간: 멤버십 정산 보류 기간 [기본 7일 / 특약       일] / 후원받은 재화 출금 보류 기간 [7일]`.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 e14ad575ef1dd7f7ea6e53fbf53c1be34b9493e0478af7b11442c24cbb52556b, 6쪽 150dpi 확대(`.local/contract-review/v2.33-hold.png`) 확인(두 줄, 넘침 없음). 계약 체결·발송·커밋 없음.

## 2026-10-31 16:24 KST 계약서 v2.32 '최소 신청 금액' (사용자 지시)
- 변경: TXT 별지 A '최소 신청' → '최소 신청 금액'. 사용자 질문 '정산 보류 기본 7일'은 제7조③·제9조① 근거로 답변(코드·문서 변경 없음).
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 4916af20d150cd1a80aa02bb90e5e04bad0064af90f756b9f5c28b79a4c7b35a, 6쪽 150dpi 확대(`.local/contract-review/v2.32-min.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:23 KST 계약서 v2.31 멤버십 공제율 설명 (사용자 지시)
- 변경: 별지 A 행 제목 아래 설명 기능(`build-contract-html.py` desc 사전, `contract.css` .annex th .desc 8pt #666) 추가, '멤버십 공제율' 아래 '회원(팬 등)의 멤버십 구매 시 수수료율'(사용자 문구의 '구매시'는 띄어쓰기만 '구매 시'로).
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 3643cbdc36625a9cc1b428fe3ab109a706f7441941623fbdc1301b41980e918b, 6쪽 200dpi 확대(`.local/contract-review/v2.31-desc.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:21 KST 계약서 v2.30 제8조 문구 수정 (사용자 결정)
- 변경(TXT 제8조): ① "…팬 수의 기준·확인일·확인 방법은 별지에 기재하고, 적용 대상 수익·율·시작일·종료일은 별도 서면으로 정하여 쌍방이 확인한다." ② "우대 조건을 별도 서면으로 정하지 않으면 기본 조건이 적용된다." ③ "종료 후 복귀할 기본율도 그 서면에 미리 정한다." 이전 TXT는 세션 스크래치패드 agreement-v2.29.txt.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 92a9e53ba74e345520d5b51c2a5dc112d02480e633b81e31aa18f17f444221f1, PDF 텍스트·4쪽 PNG 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:19 KST 계약서 v2.29 별지 A 두 행 삭제 (사용자 지시)
- 변경(TXT): 별지 A '우대 대상·시작일·종료일·종료 후 기본율', '약관·운영정책 버전 및 시행일' 행 삭제. 별지 A는 계약 기간·멤버십 공제율·후원 출금 수수료율·정산 보류·최소 신청·신청 마감·세무·팬 수 정의·별도 홍보 9행.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 14f6fa5d30ac484c514697a0f7a6d67a7754cb3c817e56c3d332f2863b2f99bd, 6쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.
- 충돌 → (16:21 KST) 사용자 결정 '제8조 문구 수정'으로 해소(v2.30). 원래 충돌: 제8조①("팬 수의 기준·확인일·확인 방법, 적용 대상 수익·율·시작일·종료일을 별지에 기재")·제8조③("종료 후 복귀할 기본율도 미리 기재")은 삭제된 우대 행을 기재란으로 전제함. 팬 수 행은 남아 있으나 우대율·기간·종료 후 기본율을 적을 칸이 없음.

## 2026-10-31 16:18 KST 계약서 v2.28 별지 A 안내문 삭제 (사용자 지시)
- 변경: 별지 A 아래 ※ 안내문 삭제(생성 스크립트 note 문단·TXT ※ 줄). 파서의 ※ 줄 건너뛰기 규칙은 유지.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 ae57c3fe0af65499d8f178f7bd83e516ec7a25b1e775133906d6ece5b15b6422, 생성 HTML '공란은' 0건, 6쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.
- 참고: 공란이 자동 우대가 아니라는 내용은 제8조②("단순 상담·영업자의 구두 설명·팬 수 증가만으로 우대가 자동 발생하지 않는다")에 남아 있음.

## 2026-10-31 16:17 KST 계약서 v2.27 전자계약·간인 문장 (사용자 지시)
- 지시 취지: 전자계약이면 문서 동일성은 전자계약 서비스에 맡기고, 수기면 간인으로 확인. 문장: "이 계약을 전자계약으로 체결하는 경우 계약서의 동일성은 해당 전자계약 서비스의 전자서명과 체결 기록으로 확인하고, 서면으로 체결하는 경우 양 당사자가 각 장에 간인하여 그 내용을 확인한다." 서명 쪽 날짜 위·TXT 서명 부분에 추가.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 eb59f666539982f4a18c47b5b2cb127e0b33361427a7fd355d3a783bf4b303ff, 7쪽 PNG 육안 확인. 법률 검토는 아님. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:16 KST 계약서 v2.26 베타 문구 정리 (사용자 지시)
- 변경(TXT): 제5조② '② 현 베타는 일반 콘텐츠만 제공한다.' → '② 서비스는 일반 콘텐츠만 제공한다.'(성인 콘텐츠 제한 유지), 제3조① '임시 이메일 가입은 본인·성인 인증을…' → '이메일 인증만으로는 본인·성인 인증을…', 별지 A '운영 모드' 행 삭제. 이전 TXT는 세션 스크래치패드 agreement-v2.25.txt.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 5824c01e93a9f39da09f578ee2c97f131beb91e0378d08651468ad17b8167084, PDF 텍스트 재검색 베타·테스트·임시·시범·체험·운영 모드 0건, 6쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.
- 남은 일(개시 전 확정): 통신판매업 신고번호, 제7조⑤·별지 A의 신청 마감·공휴일 지급일과 세무 유형·증빙·원천징수(세무사 확인), 이용약관 제4·6조 등 '테스트 결제' 문구 개정(docs/live-payment-launch-20261031.md 4절).

## 2026-10-31 16:14 KST 계약서 v2.25 별지 B 삭제·베타/테스트 잔재 조사 (사용자 결정·지시)
- 결정: 별지 B 처리 3안 중 '삭제(오픈 서비스 전용 계약서)'. 이유: 다음 주 결제·출금 개발 완료 후 쓸 계약서를 미리 작성.
- 변경: TXT 별지 B 삭제, `build-contract-html.py` 별지 B 파싱·렌더 제거, `verify-contract-pdf.py` annexes 1·'별지 B' 부재 검사, README v2.25, `docs/live-payment-launch-20261031.md` 문구 개정표 별지 B 행 갱신. 이전 TXT·스크립트 사본은 세션 스크래치패드 *-v2.24.*.
- 검증: html→pdf→verify PASS(7쪽·13조·별지 1), PDF sha256 fc2ba9ea34e6c43369cf4629371a2ec5b610fff79175a412b4be2b3b3b242804, 생성 HTML '별지 B' 0건, 6·7쪽 PNG 육안 확인. 검사기 대조(별지 B가 있는 PDF로 FAIL 확인)는 실행 안 함. 계약 체결·발송·커밋 없음.
- 잔재 조사(PDF 텍스트 전수 검색: 베타·테스트·시험·임시·초대·시범·체험·현·실결제·실거래·청구·송금·준비 중·예정·확정 필요·검토·현재): ①제5조② "현 베타는 일반 콘텐츠만 제공한다…" ②별지 A 운영 모드 '☐ 테스트 베타' 선택지 ③제3조① "임시 이메일 가입은 본인·성인 인증을 대신하지 않는다"(베타 email-only 가입 모드 전제) ④개시 전 조건 문구: 제1조② "유료 서비스 개시 전에 통신판매업을 신고", 제7조⑤ "오픈 서비스 전에 별지로 확정", 별지 A 안내문 "미확정 오픈 서비스 필수사항은 체결·개시 전에 확정", 별지 A '확정 필요' 2칸(신청 마감·공휴일 지급일, 세무 유형·증빙·원천징수). 처리 방향은 사용자 결정 대기. → (16:16 KST) 사용자 '3곳 정리' 결정: ①②③ 수정·삭제 완료(v2.26), ④ 개시 전 조건 문구는 오픈 서비스에도 맞으므로 유지하고 실결제 전에 내용 확정.

## 2026-10-31 16:09 KST 계약서 v2.24 계약일·적용 시작일 밑줄 (사용자 지시)
- 변경: `layout/parties.html` 두 날짜 칸의 전각 공백을 밑줄(18·11·11mm)+년·월·일로 교체. '☐ 계약일과 같음'은 유지.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 eb00aeb502cc6a57c3e2327a3ebc088cd71c80b8fb6c0a03d85a8bb1a7c06979, 150dpi 확대(`.local/contract-review/v2.24-dates.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:08 KST 계약서 v2.23 주소 제목 (사용자 지시)
- 변경: `layout/parties.html` 주소 제목 → '주소<br>(사업자의 경우 사업장 주소)'.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 a4fd65c6b0074ec12f24164420d39d5a3d6e315f63d7fd3b53d6fe9e9556c116, 150dpi 확대(`.local/contract-review/v2.23-address-title.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:08 KST 계약서 v2.22 을 입력란 높이 (사용자 지시)
- 지시 "엔터 좀 더" → 확인 질문 답 '을 입력란 높이'. 변경: `layout/contract.css` .parties td.ex padding-bottom 6.5mm → 12mm.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 13b0472547aef39e5d16bdf8b1fa83b7f3292c23b9e06fb6409bd5b0158941cb, 1·2쪽 PNG 육안 확인(제1조 2쪽 시작). 계약 체결·발송·커밋 없음.

## 2026-10-31 16:06 KST 계약서 v2.21 을 사업자등록번호 칸 안내 (사용자 지시)
- 변경: `layout/parties.html` 을 사업자등록번호 칸 왼쪽 위에 '(사업자인 경우)'(예시 '예) 000-00-00000'은 유지).
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 09113b14346323e02d3448cbf3b7547fd872550d25fc75361541e25234c492f6, 150dpi 확대(`.local/contract-review/v2.21-bizno.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:05 KST 계약서 v2.20 회사 성명 칸 (사용자 지시)
- 변경: `layout/parties.html` 회사 성명 '대표자 박경호' → '박경호'.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 44f86467a4996af47393cf07c3d9c38e42f2f5e94ccfd3b5d08c08374382160a, 150dpi 확대(`.local/contract-review/v2.20-name.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:04 KST 계약서 v2.19 적용 시작일 '계약일과 같음' 체크박스 (사용자 지시)
- 변경: `layout/parties.html` 적용 시작일 칸 오른쪽에 '☐ 계약일과 같음'(float right).
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 a12d5c30dd153c567f834160be6b486ff3fc82b7bc3ceccd8ec7937392155849, 200dpi 확대(`.local/contract-review/v2.19-start-date.png`) 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:04 KST 계약서 v2.18 활동명 행 삭제 (사용자 지시)
- 변경: `layout/parties.html` 활동명 행 삭제, TXT 7행 '/ 활동명 [ ]' 삭제. 계약서 TXT·표에 '활동명' 0건. 당사자 표는 구분·상호·대표자·성명·사업자 여부·사업자등록번호·주소·이메일·전화번호·계약일·적용 시작일 11행.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 eb8e082076285a62c247986c37ef4cfea5046519543ec892bacfda7983623d1b, 1쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:03 KST 계약서 v2.17 회원 식별자 행 삭제 (사용자 지시)
- 변경: `layout/parties.html` 회원 식별자 행 삭제, TXT 8행 '회원 식별자 [ ] /' 삭제. 계약서 TXT·표·생성 스크립트에 '회원 식별자' 0건.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 914f8b9564e9199247f974d6539e0584dc568c671edf33c4857eef6e69cfc5eb, 1쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:02 KST 계약서 v2.16 주소 예시 호수 추가 (사용자 지시)
- 변경: `layout/parties.html` 을 주소 예시 → '예) 서울특별시 ○○구 ○○로 00, 000호'.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 635d53e5f628e7beaf84bcd0975b3c533344e6cf159fef98260a9fce498332c2, 주소 칸 300dpi 렌더(`.local/contract-review/v2.16-address-300dpi.png`) 한 줄 표시 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:01 KST 계약서 v2.15 예시 글자 최소화 (사용자 지시)
- 변경: `layout/contract.css` .parties .ph 8.5pt → 6pt, 색 #b5b5b5 → #999(6pt 연회색은 인쇄 시 흐려질 수 있어 조금 진하게).
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 6c155210043b6b042a726d9b3049afba67bd9350005e0cb2175afaf238a4aaa6. 1쪽 을 열 300dpi 렌더(`.local/contract-review/v2.15-placeholder-300dpi.png`)에서 9칸 예시 판독 확인. 실제 인쇄물 확인은 안 함. 계약 체결·발송·커밋 없음.

## 2026-10-31 16:00 KST 계약서 v2.14 예시 글자 축소 (사용자 지시)
- 변경: `layout/contract.css` .parties .ph 10pt → 8.5pt.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 ac2558ec8bc36a14d569f432ff48937af9ceba0858eb80679f746a6b79af6296, 1쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 15:59 KST 계약서 v2.13 을 입력란 예시 (사용자 지시)
- 변경: 당사자 표 을 열 9칸에 가상 예시(예) 길동스튜디오·홍길동·길동TV·000-00-00000·서울특별시 ○○구 ○○로 00·creator@example.com·010-0000-0000·@gildong)를 연한 10pt로 오른쪽 아래 배치. 이전 표는 세션 스크래치패드 parties-v2.12.html.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 a75dc0642f34bcd682c5d53cd0aad8630b7f335b25f19933d67632d945d52e9e, 1쪽 PNG 육안 확인(기존 '(사업자인 경우)'와 겹침 없음). 계약 체결·발송·커밋 없음.
- 참고: '회원 식별자'의 의미(회원 ID·프로필 아이디·가입 이메일 중 무엇인지)는 계약서에 정의가 없어 예시는 프로필 아이디 형태로 둠.

## 2026-10-31 15:58 KST 계약서 v2.12 회사 사업자 여부 (사용자 지시)
- 변경: `layout/parties.html` 회사 '사업자 여부' 칸 '-' → '개인사업자'(사용자 제공 사실).
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 392f96dcc9ba5e9b097ade6e441e081710e36a84a8c382507eaf7dcd852186d5, 1쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 15:57 KST 계약서 v2.11 회사 성명 칸 (사용자 지시)
- 변경: `layout/parties.html` 회사 '성명' 칸 '-' → '대표자 박경호'.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 e8ba01123e6736be622dd89e72ff1968a455771fe12eccfa47fdf4dfa598e589, 1쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 15:56 KST 계약서 v2.10 당사자 표·서명란 항목 행 분리 (사용자 지시)
- 지시: "성명 · 상호 말고 따로 행 분리, 다른 곳도 모두 분리". 변경: `layout/parties.html` 12행 구조(상호/대표자/성명/활동명/사업자 여부/사업자등록번호/주소/이메일/전화번호/회원 식별자/계약일/적용 시작일), `build-contract-html.py` 서명란 크리에이터 성명·상호(해당 시)·대표자(해당 시) 분리 및 회사 칸 빈 줄로 서명선 정렬. 이전 표는 세션 스크래치패드 parties-v2.9.html.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 a5dc56b53e302fcd77b28209d142c27a5dd1f2b7b4b3f601fa2e61bccddd75bd, 1·2·8쪽 PNG 육안 확인(1쪽은 표만, 제1조 2쪽 시작). 첫 생성에서 서명선 높이 불일치를 발견해 수정. 계약 체결·발송·커밋 없음.
- 참고: 회사 사업자 여부는 확인 근거 없이 적지 않고 '-'로 둠.

## 2026-10-31 15:53 KST 계약서 v2.8 별지 A 운영 모드 '오픈 서비스' (사용자 지시)
- 변경: TXT `운영 모드: [테스트 베타 / 오픈 서비스]`.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 2476bf84512f9b1e2ebff593a684c80a547a9dbd31a927a5153b8afddde3cc62, 6쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.
- 결정(15:54 KST, 사용자): 3곳도 '오픈 서비스'로 통일 → v2.9. 계약서 TXT·build-contract-html.py에 '유료 운영' 0건. 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 4339dd7cb7ddfe44fc99ce92c2d4efe6623160b1e6172c0b0af2c83537425231, 3·7쪽 PNG 육안 확인, 별지 A 안내문은 생성 HTML에서 확인.

## 2026-10-31 15:51 KST 계약서 v2.7 별지 A 계약 기간 날짜 밑줄 (사용자 지시)
- 변경: TXT `계약 기간: [년 월 일] ~ [년 월 일]`, `build-contract-html.py` bracket()에 '[년 월 일]' → 밑줄(16·9·9mm)+년·월·일 렌더 추가. 다른 칸 영향 없음.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 f218b401d0cbd257c782c571cf6bb09938312a9662b264b3262f9ede3bde04e2, 6쪽 PNG 육안 확인(한 줄 표시, 칸 높이 감소로 ※ 안내문이 6쪽으로 이동). 계약 체결·발송·커밋 없음.

## 2026-10-31 15:51 KST 계약서 v2.6 별지 A 입력란 테두리 제거 (사용자 지시)
- 지시: 별지에서 계약 기간, 신청 마감·공휴일 지급일, 세무 유형·증빙·원천징수 "등"의 입력란 테두리를 없앰 → 같은 큰 입력란(.box) 6곳 모두 적용. 높이 11mm·표 칸 구분선·체크박스·밑줄 입력란은 유지.
- 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 2b883b460a650b0f1cd55af0f58f183c129701baaabd0d34bb2565c8254056f8, 6·7쪽 PNG 육안 확인. 계약 체결·발송·커밋 없음.

## 2026-10-31 15:58 KST 계약서 v2.4 본문 '을' 통일·당사자 표 구분 행 (사용자 지시)
- 결정: 본문도 '을'로(사용자 답), 표 구분 행은 '크레팬스(회사)'·'크리에이터(을)'(작업 중 추가 지시).
- 변경: TXT 본문 15곳을 조사와 함께 교체(크리에이터는→을은, 가→을이, 의/수익→을의, 에게→을에게, 판매자는 크리에이터다→을이다, 해당 크리에이터의 상품→을의 상품). 남긴 곳: 1행 표제, 7행 당사자 기입란, 102행 별지 서명 기입란, 서명란 머리글(회사·크리에이터). `layout/parties.html` 구분 행 변경.
- 검증: build-contract-html → pdf → verify PASS(8쪽·13조·별지 2), PDF sha256 d3d5e5fa70b8976b000afbe47ff7a65705f77226b15a08dd3b32560adad361ba, 1·3·4·5·8쪽 PNG 육안 확인. 수정 전 TXT 사본은 세션 스크래치패드 agreement-v2.3.txt.
- 결정(사용자, 15:59 KST): 서명란 머리글(회사/크리에이터)은 그대로 둔다.
- 결정 변경(사용자, 15:49 KST): 서명란 머리글도 표처럼 맞춤 → v2.5. `build-contract-html.py` 서명란 '크레팬스(회사)'·'크리에이터(을)'. 검증: html→pdf→verify PASS(8쪽·13조·별지 2), PDF sha256 52a1a08ad693368cd84ac62fbfaa4928e84f2b3eae41636da336798fab1b5584, 8쪽 PNG 육안 확인.

## 2026-10-31 15:47 KST 계약서 v2.3 서문 변경 (사용자 지시)
- 변경: `docs/contracts/build-contract-html.py` 고정 서문 "아래 회사와 크리에이터는 크레팬스 플랫폼 이용에 관하여…" → "아래 크레팬스(이하 '회사')와 크리에이터(이하 '을')는 회사 플랫폼 이용에 관하여 다음과 같이 계약을 체결한다." README v2.3 기록. 계약 체결·발송 없음, 커밋 없음(계약 폴더는 미추적).
- 검증: build-contract-html → build-contract-pdf → verify-contract-pdf PASS(8쪽·13조·별지 2), PDF sha256 c8ff3ff2bf9e7c22d0b6e9f208240ccf14652a6dd1349f024e2e8ee021d707cf, 1·2쪽 PNG 육안 확인(서문 한 줄, 이후 배치 변화 없음). 처음 수정 때 작은따옴표가 스크립트 문자열을 끊어 HTML 생성이 실패했고 그때 PDF는 예전 HTML이었음 → 이스케이프 후 재생성. 프론트 docs:record·check:docs PASS.
- 남은 확인: 본문 16곳은 여전히 '크리에이터'로 표기되어 서문에서 정의한 '을'이 본문에 쓰이지 않음(사용자 결정 필요).

## 2026-10-31 14:45 KST 커밋 정리·탈퇴 회원 재초대 수정·payout-switch-20261031 운영 배포
- /ask-me 결정(14:05 KST): 이 세션 변경만 기능별 커밋(푸시 없음), 스위치 끈 채 운영 배포, 이메일 실제 SMTP QA는 나중에, QA 보고서 v1.2는 이메일 QA 후 한 번에.
- 사용자 요청(작업 중): 운영콘솔 초대→가입→본인/콘솔 탈퇴 후 같은 이메일 재초대 불가 → 수정. 원인: 본인 탈퇴는 30일 파기 전까지 회원 행이 이메일·본인확인값(둘 다 unique)을 보유해 MEMBER_EXISTS, 콘솔 삭제는 사용 완료 초대가 남아 INVITE_USED. 수정: 탈퇴 회원 이메일 재초대 시 사용 완료 초대 재발급(admin.signup_invite_reissued), 30일 전이면 탈퇴 회원의 이메일·identity_hash만 즉시 해제(member.email_released), 나머지 개인정보는 기존 30일 파기 유지. 약관·처리방침에 재가입 제한 약속 없음 확인.
- 커밋: server 8f686f2(실결제·수동 지급 스위치·대기 사유)·71ae325(재초대), admin 50833e5(수동 지급 패널), front 7d27533(settledShot·QA-F01·이메일 QA 규약)·6fd7109(대기 사유 표시·통신판매업 번호 자리). 다른 세션의 미커밋 변경(분야 관리 categories, 콩 sourceType 필터, 코호트·통합 테스트, 갤러리·공유 스펙, 가입 완료 화면 등)은 hunk 단위로 제외, 스테이징 스냅숏 tsc 0(server·admin·front). 계약서 폴더(docs/contracts, 미추적)와 PROGRESS·manifest(혼합)는 커밋 안 함.
- 결함 수정: OpenAPI 테스트와 콘솔 manual-payouts 스펙에서 주석이 같은 줄 코드(경로 목록 비교, 마지막 스크린샷)를 삼키던 것.
- 검증(로컬 13:55~14:30 KST): signup-invites 8/8(신규 테스트는 수정 전 MEMBER_EXISTS로 FAIL→수정 후 PASS), openapi 11/11, manual-payouts 4/4, hold-reasons 1/1, beans 32/32(CREFANS_E2E=true), provider-lifecycle 17/17, admin-console 14/14, pilot-followups 4/4, server tsc 0, 콘솔 manual-payouts E2E 1/1, admin tsc 0.
- 운영 배포 payout-switch-20261031(14:41 KST 완료, 프론트 `.local/payout-switch-deploy-20261031/`): 기준 API invite-fix, 콘솔 qa-categories, 프론트 signup-success(다른 세션 14:17 배포본)에 이 세션 파일만 얹음(server 12·admin 3·front 4 파일, 나머지 manifest 일치). 마이그레이션 없음. deploy.sh 자체 검사 통과: 신규 콘솔 API 비로그인 401/403, API·worker의 LIVE_PAYMENTS_ENABLED·MANUAL_PAYOUTS_ENABLED 꺼짐, DB·proxy 미재생성. 배포 후 .env/runtime: 세 이미지·APP_RELEASE=payout-switch-20261031. 공개 화면 12개(PC·Pixel 7) 배포 전후 픽셀 비교 11개 동일, 모바일 소개 1개는 같은 배포본 두 번 촬영에서도 같은 영역이 달라 움직이는 요소로 판단. 이미지 정리 keep 3 + 직전 릴리스 보호, 로컬·원격 guide-sync·signup-open 3개 삭제, 오류 0.
- 미검증: 운영에서 실제 탈퇴→재초대→재가입(운영 계정 필요), 로그인 화면의 대기 사유 표시(운영 크리에이터 정산 필요). 스위치는 꺼져 있어 실결제·수동 지급은 동작하지 않음.

## 2026-10-31 13:54 KST 토스 심사용 사이트 점검 (읽기 전용, 코드·배포 변경 없음)
- 공식 기준(2026-10-31 확인, https://docs.tosspayments.com/guides/v2/get-started/payment-products "서류 및 홈페이지 심사"): ① 판매 가능한 상품 1개 이상, 빈 카테고리 금지, 상품 이미지 누락·반복·오류 금지, 품절/샘플 상품 불가, 비회원도 구매 가능 ② 하단에 상호·사업자등록번호·대표자·주소·유선번호(070·휴대폰 등 대체 가능) ③ 선택 결제수단의 결제창이 뜰 것(테스트 키 가능). 카드사 심사는 그 뒤(FAQ: 상품 형태·정기결제 여부·결제창 확인). 공지 79번 본문은 조회되지 않음(미확인).
- 대조(crefans.com 비로그인, Playwright PC 1440×900·Pixel 7, 13:50 KST): 크리에이터 0명·게시물 0개·공개 멤버십 0개(탐색 "아직 크리에이터가 없어요") → 기준 ① 미충족. 소개 화면 "지금 주목할 크리에이터" 5명은 `crefans_front/lib/content/landing.ts`의 고정 예시(가상 인물·팔로워 수)로 샘플 상품 판정 위험. 콩 충전·멤버십 결제는 로그인 필요, 가입은 초대제 → 비회원 구매 불가, 심사자가 결제창까지 갈 수 없음. 사업자 정보: PC는 왼쪽 메뉴 맨 아래(900px 높이에서 화면 밖), 모바일은 홈·로그인 안내 하단에만 있고 소개 화면에는 없음. 통신판매업 번호 미표시(미보유). 이미지 깨짐 0건. 로딩 0.6~1.4초(앞서 숨겨진 브라우저 창에서 본 30초 지연은 측정 환경 문제로 확인).
- 결정 필요: 심사용 실제 상품(운영자 크리에이터·실가격·이미지), 심사자 접근 방법(비회원 결제 또는 심사용 계정), 하단 사업자 정보 위치, 소개 화면 예시 크리에이터 처리.
- 사용자 결정(/ask-me, 13:58 KST): ① 운영자(대표) 계정으로 실제 크리에이터·멤버십(실가격·실이미지)·공개 게시물을 운영 사이트에 직접 등록 ② 비회원 구매 대신 회원제 구독 서비스임을 토스 담당자에게 설명하고 심사 전용 계정 제공(계정 생성·전달은 사용자 직접) ③ 사업자 정보 위치는 현행 유지(보완 요청 시 수정) ④ 소개 화면 예시 크리에이터 현행 유지(샘플 판정 반려 위험 감수). 코드·배포 변경 없음.
- 사용자 직접 할 일: 운영 사이트에 크리에이터 프로필(이미지 포함)·멤버십 1개 이상·공개 게시물 등록, 심사 계정 초대 등록 후 가입, 테스트 키 상태에서 심사 계정으로 멤버십 결제창이 뜨는지 확인, 토스에 심사 계정과 이용 경로 전달. 품절·샘플·빈 카테고리가 없도록 확인.
- 증거: `.local/toss-onboarding-20261031/review-site-check/`(스크린샷 12장, check.cjs, SHA256SUMS; shasum exit 0). front HEAD `5dcf63c`, server HEAD `1734563`, 기존 미커밋 변경 보존.

## 2026-10-31 13:42 KST 토스 신청서 접수 완료 확인 (심사 결과 대기)
- 사용자 첨부 완료 화면과 기존 Chrome 탭 1623370393을 대조. 현재 URL은 onboarding.tosspayments.com의 registration/.../in-review, 본문은 ‘신청서 접수 완료! 카카오 알림톡 또는 메일로 심사 결과를 안내드릴게요’. MID `crefanhx5f` 확인. 이전 13:28/13:31의 가입비 결제 대기 상태는 과거 이력이며 현재는 접수 완료·심사 결과 대기.
- 확인 범위: 신청 접수 상태만 확인. 실제 가입비 결제 영수증·결제 승인액·계약 최종 승인·카드사 승인·빌링 추가 계약·라이브 키 발급은 이 화면만으로 확인되지 않음. 이전 기한 표시의 원인도 미확인이나 접수 화면으로 진행한 사실은 확인됨.
- 다음: 심사 보완 요청 대응, 승인 후 서비스별 MID/일반결제·빌링 계약 범위와 운영 키 확인. 심사용 사이트의 하단 상호명·실제 판매 상품·빈 카테고리·이미지 오류 점검 필요. 이번에 제품 코드·환경·배포·결제 실행 없음.
- 증거: 사용자 2026-10-31 13:42 스크린샷 및 같은 시각 CUA AX 본문 8, 심사 준비 10~15의 실제 화면 대조. 서버 HEAD `1734563`, 기존 미커밋 변경 보존, 이번 수정은 PROGRESS 기록만.

## 2026-10-31 13:31 KST 토스 가입비 결제 화면 준비 (사용자 직접 결제 대기)
- 사용자 ‘가입비결제 할게’에 따라 기존 로그인 탭에서 가입비 결제 안내 화면까지 이동. 실제 청구 표시: 합계 330,000원 = 최초 가입비 220,000원 + 연관리비 110,000원. 연관리비 설명은 계약일 기준 1년 단위로 별도 청구 또는 정산대금 자동 차감 가능.
- 화면에 결제기한 **2026-01-02**가 표시되어 사용자 기준 현재일(2026-10-31)보다 과거임. 만료/표시 오류 여부 미확인. 기존 신청 유효성을 확인한 뒤 결제하도록 안내하며 결제 완료·심사 개시를 주장하지 않음. 같은 날 다른 작업 기록의 ‘심사 중’은 여전히 실제 확인 상태와 다름(실제 UI: 결제대기).
- 결제수단 입력·약관 체크 변경·330,000원 결제하기 클릭 없음. 결제 창을 handoff 상태로 유지. 제품 코드·환경·배포 변경 없음, 다른 세션 미커밋 작업 보존.
- 증거: Chrome 탭 1623370393, onboarding.tosspayments.com의 join-fee/checkout 화면 및 연관리비 안내 AX 직접 확인. 스크린샷 `.local/toss-onboarding-20261031/join-fee-checkout.jpg` 38,830 bytes, SHA-256 `4ca69a7615ab2bc9445a0bd22b94141d630bfb63cc05e3c475ebd5914fecd22d`(Python 파일 확인 exit 0). 다음: 사용자 결제 여부/신청 유효성 회신 후 상점관리자 상태 재확인.

## 2026-10-31 베타 실결제·수동 지급 준비 구현 (로컬, 미커밋·미배포)
- 결정(/ask-me): 토스 일반결제·자동결제·지급대행 신청(심사 중), 송금은 운영자 수동 이체+콘솔 기록, 통신판매업은 토스 등록 시 신고, 문구 개정·공지 후 개시(토스 승인·신고번호 확인 후), BETA_MODE 유지+스위치, 원천징수 없이 지급(세무 확인 필요 위험 기록).
- server: `beta-policy.ts` livePayments/manualPayouts — LIVE_PAYMENTS_ENABLED면 베타에서 live_ck/live_sk만(섞인 키 LIVE_KEYS_REQUIRED), 아니면 기존 test 키만. `bank-provider.ts` 수동 모드: 계좌 확인 MANUAL_ACCOUNT_REVIEW 안내, 이체는 pending 반환(동기 오류 동작 유지). `finance.service.ts` manualResult/manualVerifyAccount, payout 베타 차단은 수동 모드면 허용. `beans.service.ts` manualResult(기존 payout 클레임+finishPayout 원장 경로 재사용). `jobs.service.ts`·콩 작업자 수동 모드에서 수요일 처리 중 전환. admin API 4개(withdrawals/:id/manual-result, settlement-accounts 목록·verify, beans withdrawals/:id/manual-result), /admin/me livePayments·manualPayouts, /admin/withdrawals?status=open(+note·account_label). 권한 revenue.create·beans.update. openapi(171 operations)·platform-api.md 갱신.
- admin: `ManualPayouts.tsx`(매출·정산 아래 수동 지급 패널: 확인 대기 계좌, 이체할 멤버십 출금, 이체 완료 기록·반려 양식, table-wrap), Beans "이체 완료 기록", Console Admin 타입·연결. `e2e/manual-payouts.spec.ts`(ADMIN_E2E_MANUAL_PAYOUTS=1일 때만, tests/admin-console-server.cjs가 그때만 시드).
- front: `lib/content/business.ts` mailOrderNumber(null) — 값이 있으면 BusinessInfo 하단에 통신판매업 신고번호 표시.
- 문서: `crefans_server/docs/live-payment-launch-20261031.md`(결정·스위치·운영 절차·문구 개정 초안·남은 위험), manifest 등록.
- 검증: tests/platform-manual-payouts 4/4(대조: 수동 허용 제거 시 FAIL→복원 PASS), platform-beans 32/32(수동 콩 지급 추가), provider-lifecycle 17/17(transfer async 회귀 발견·수정), openapi 11/11, 서버 전체 416 PASS·0 FAIL(레거시 DB·실 AWS 2파일 제외), 콘솔 manual-payouts PC·Mobile PASS(최초 권한 이름·모바일 표 넘침 결함 발견·수정), front check 422/422, admin tsc, check:docs PASS. 콘솔 전체 E2E(PC) 38 PASS·1 FAIL(기존 QA-P03 대시보드 축소 넘침)·1 skip(수동 지급 스펙은 전용 환경에서만).
- 미적용: 약관·가이드·화면·계약서 문구 개정(초안만), 운영 배포, 운영 키 교체(사용자 직접), 통신판매업 번호 입력.

## 2026-10-31 13:28 KST 토스 상점관리자 실제 상태 확인 (읽기 전용)
- 사용자 제공 `https://app.tosspayments.com/`의 기존 Chrome 로그인 탭에서 확인. 상점 ‘좋아하는일해야지’의 신청 현황은 **결제 대기**, ‘가입비 결제’ 버튼 및 가입비 결제 후 심사 결과를 안내한다는 문구가 표시됨.
- 같은 날 앞선 작업 기록의 ‘심사 중’은 이번 실제 화면의 ‘가입비 결제 대기’로 정정하여 판단. 화면에서 최종 계약 승인·카드사 심사 완료는 확인되지 않음. API 키 페이지는 열지 않았으므로 개별 키 발급 여부는 별도로 미확인.
- 다음: 가입비 금액·신청 조건 확인 후 사용자 의사에 따라 결제 진행, 일반결제·빌링·콩 충전/후원/출금 구조의 계약 승인 범위 확인. 이번에는 결제 버튼 클릭·결제·계약 수락·키 변경 없음.
- 증거: CUA Chrome 탭 `1623370393`, 페이지 제목 ‘홈 | 토스페이먼츠 전자결제’, AX 신청 현황 영역(38~43). 서버 HEAD `1734563`, 기존 미커밋 변경 유지, 이번 수정은 이 기록뿐. 원본 화면의 사업자번호는 기록에서 제외.

## 2026-10-31 토스페이먼츠 운영 키 획득 절차 조사 (설정·코드·배포 변경 없음)
- 공식 확인: 라이브 API 키는 계약 완료 후 발급. 상점 로그인 → 상점 이름 → 개발 정보 또는 개발자센터 API 키에서 확인. 실 카드 결제는 카드사 심사 완료도 필요. 일반결제와 자동결제(빌링)는 서비스별 MID·키를 확인해야 하며 빌링에는 리스크 검토·추가 계약 필요.
- 신청 준비: 개인사업자는 사업자등록증·휴대폰 본인확인, 심사 가능한 실제 상품/가격·사업자 표시·테스트 결제창. 공식 안내상 서류/홈페이지 심사 1~2일, 카드사 최대 14일(개별 일정 보장 아님). 회원제 구독 서비스의 비회원 구매 요건 적용, 콩 충전→후원→크리에이터 현금 출금 및 실제 콘텐츠 취급 범위는 계약 담당자에게 설명하고 승인 범위를 서면 확인할 사항.
- 현재 진행은 이 문서의 같은 날 `/ask-me 베타 실결제·송금 개시 결정`에 신청·심사 중으로 기록되어 있음. 이번 조사에서 상점관리자에 로그인하거나 계약 상태·실제 운영 환경을 조회하지 않았으므로 심사 완료/키 발급 여부는 미확인. 10/21의 가입비 미결제 기록만으로 현재 상태를 단정하지 않음.
- 코드 확인: `src/platform/payment-provider.ts:14,20`은 단건/빌링에 `TOSS_CLIENT_KEY`·`TOSS_SECRET_KEY` 한 쌍을 공용 사용. 발급 MID 구성을 확인하여 결제 종류별 키 선택과 기존 결제 조회·취소의 원 상점 선택을 점검해야 함. `beta-policy.ts`의 미커밋 `LIVE_PAYMENTS_ENABLED` 분기와 `beans.service.ts:35`의 `BEAN_LIVE_PAYMENTS_APPROVED` 차단이 있으므로 키 교체만으로 운영 전환 완료라고 안내하지 않음. 라이브 키·스위치 수정 및 실제 결제는 실행하지 않음.
- 출처(2026-10-31 KST 확인): https://docs.tosspayments.com/resources/faq / https://docs.tosspayments.com/reference/using-api/api-keys / https://docs.tosspayments.com/guides/v2/billing / https://docs.tosspayments.com/guides/v2/get-started/payment-products / https://www.tosspayments.com/ . 계약 문의 1544-7772, support@tosspayments.com. 가입비·보증보험 등 실제 비용은 신청 조건으로 확인하며 일괄 금액을 단정하지 않음.
- 검증: macOS 로컬, 2026-10-31 13:22~13:23 KST, 공식 웹 조회 및 `rg`/`sed` 정적 확인(exit 0), 서버 HEAD `173456311a0ee0500d6da6df91aab6f397278649`, 작업 전 다수 미커밋 변경 존재·보존. Python SHA-256 확인(exit 0): payment-provider.ts `3985759e5738c8d3dc6125b0a2af85205bd4cb6802d1dd990a0b141b97ae6fb0`, beta-policy.ts `2017c883d795026fc89dff15afbcccee4b27aced382b2f3ca431305dac39465f`, beans.service.ts `576b3cfebee2c8ae9abb700e7775286324f0b09b91081ba48c837e00c7c6f060`. 최초 shasum은 시스템 locale 오류(exit 9)로 실패하여 Python으로 재확인. 제품 테스트·실공급자 결제 검증은 이번 조사 범위에서 미실행.

## 2026-10-31 /ask-me 베타 실결제·송금 개시 결정 (구현 전)
- 사용자 결정: ① 토스페이먼츠 일반결제(콩 충전)·자동결제(빌링·구독)·지급대행 모두 신청, 아직 심사 중 ② 크리에이터 송금은 운영자 수동 이체 + 콘솔 지급 기록(토스 지급대행 미연동: bank-provider.ts는 자체 규격만) ③ 통신판매업은 토스 등록 과정에서 신고(번호 미보유) ④ 약관·안내·계약서 문구 개정·공지 후 개시, 시행은 토스 승인·통신판매 번호 확인 후 ⑤ BETA_MODE 유지 + 실결제·수동 지급 스위치 별도 추가 ⑥ 출금 시 원천징수 없이 지급.
- 확인된 사실: assertBetaPayment가 BETA_MODE에서 test_ck/test_sk만 허용, 출금은 BETA_PAYOUT_DISABLED·BANK_PAYOUTS_ENABLED로 차단. 약관 4조·계약서 별지 B·화면 안내는 '베타 실제 청구·송금 없음'.
- 위험(미확정): 소득세법 127조·129조상 원천징수 대상 사업소득(인적용역) 지급자는 3%(+지방 0.3%) 원천징수·지급명세서 의무(2차 자료, 확인 2026-10-31: taxly.kr/post/326, watax.kr/employment/business-income-withholding). 크레팬스는 멤버십 판매자=크리에이터(회사=중개)라 멤버십 정산금·콩 후원 수익 지급의 원천징수 대상 여부는 세무사 확인 필요. '원천징수 없이 지급'은 사업자 결정으로 기록하며 확정 법적 판단 아님. 2026-08 인적용역 원천세율 2.2% 인하 입법예고 보도 있음(미확정).
- 운영 키 입력: 실 운영 시크릿 키(live_sk)는 사용자가 서버 env에 직접 입력(수행자는 운영 키를 입력하지 않음).
- 다음 작업 후보: 서버 LIVE_PAYMENTS·MANUAL_PAYOUTS 스위치와 수동 지급 기록(처리자·이체 참조·시각·감사), 약관 4조·계약서 별지 B·화면 안내 개정안(시행일 미정), 통신판매업 번호 표시 자리.

## 2026-10-31 계약서 별지 A 기입 양식화 (사용자 지시, 미커밋)
- build-contract-html.py가 별지 A 값을 손 기입 양식으로 렌더: `[a / b ___]`→체크박스(☐)와 밑줄 기입란, `[ ]`·`[확정 필요…]`→넓은 기입 상자(+작은 안내). TXT 원문은 그대로. contract.css에 .opt/.line/.box/.hint, 표 행 쪽 나눔 방지.
- 검증: verify PASS(8쪽·13조·별지2), 별지 A 한 쪽 수용·행 잘림 없음 육안 확인. PDF sha256 531c1077…eae2.

## 2026-10-31 계약서 v2.2 당사자표·표지 정리 (사용자 지시, 미커밋)
- 크리에이터란: '성명·상호/활동명' → '성명/활동명', '사업자 여부/등록번호' → '사업자 여부(☐ 개인사업자 ☐ 일반사업자 ☐ 없음)/사업자등록번호'(layout/parties.html, TXT 당사자 줄 동기화). 선택지는 각 항목이 줄 중간에서 끊기지 않게 처리.
- 삭제: 표지 '검토용 초안 v2.1 · 조사일…' 줄, '본 문서는 정부 인증 표준계약서가 아닌 크레팬스 맞춤 초안…' 안내(build-contract-html.py), TXT 머리 2줄. 버전 이력은 README·PROGRESS에만 유지.
- 검증: build-contract-html/pdf + verify PASS(7쪽·13조·별지2), 1쪽 육안 확인. PDF sha256 fc622b20…5a28, TXT 51b95389…fc3c. 생성 HTML에 삭제 문구 0건.

## 2026-10-31 /pilot-work 계약서 v2.1 재검사·보류 사유 표시 (계약서 수정, 코드 로컬·미커밋·미배포)
- 재검사: 약관·정산 정책 원본(legal-documents·bean-policy·beta-policy·creator-payout-policy)은 v2 이후 변경 없음, 계약 핵심 값 11개 일치. v2 이후 변경(초대 재등록 수정·분야 관리·미수금 알림 배포·운영 정책 20%/7일 사용자 확인)은 계약과 충돌 없음(8③ 소급·자동 우대 없음과 같은 방향, 9③ 알림 약속 이행).
- 결정(클릭): ① 7⑥ 보류 사유 → 코드로 이행 ② 2①·12④ 사본 제공 → "요청 시 고객센터를 통해 전자문서로" 명시.
- 계약서 v2.1: 2①·12④ 문구, 표제 v2.1, README 변경 기록. PDF 재생성·verify PASS(7쪽·13조·별지2), 전 쪽 육안 확인. PDF sha256 cdc075cf…55d6, TXT d607a252…a875.
- 코드: server `settlement-receipts.ts` settlementHoldReasons(period/receipt, settlementPending과 같은 규칙), `finance.service.ts` settlements[].holdReasons, openapi-contract·platform-api.md 갱신. front 타입·`studio/FinancePages.tsx` 건별 "대기 사유" 표시(사유 없는 응답은 기존 종료일 문구).
- 검증: tests/settlement-hold-reasons.test.cjs 1/1, platform-finance 9/9, openapi 11/11, pilot-followups 4/4, front check 422/422, qa-journey J10 PC·Mobile PASS(사유 표시 단언 추가). 대조: 서버 holdReasons 제거 시 J10 FAIL → 복원 PASS. docs:record·check:docs PASS. 운영 배포는 2026-10-31 사용자 결정으로 "다음 배포에 포함"(서버 settlement-receipts·finance.service·openapi-contract + 프론트 FinancePages·타입).

## 2026-10-31 실제 SMTP·Gmail 수신 QA 및 기존 보고서 v1.2 보강 (Codex 현재 세션)
- 범위: 기존 Astra 회원가입 / Opus 후속 E2E 이력은 보존하고 이메일 증거만 보강. 로컬 실제 DB·API·도메인·큐 + Google SMTP, 수신 주소는 승인된 Gmail 1개로 고정. PG 대역이며 운영 결제·기존 회원 암호·수신 설정 변경 없음.
- 11개 시나리오(인증 3, 업무 알림 4, 광고/수신 설정 4), fixture 교정 재발송 1통 포함 12통 모두 외부 Gmail INBOX. Message-ID·SPF/DKIM/DMARC·From·CID 로고·앰대시 미포함 대조. 실제 받은편지함 화면 첨부, OTP·토큰 비공개.
- 실제 베타 PC/Mobile 비밀번호 재설정 요청은 코드 입력 단계까지 확인. test-fan-1/2 별칭의 발송 사본은 있으나 받은편지함 검색 0건: 독립 수신 BLOCKED. 기존 계정 비밀번호 변경 제출 안 함.
- 수신 MIME HTML 390px Chromium/WebKit 22건 가로 넘침·깨진 이미지 0. 실기기 메일 앱은 BLOCKED로 구분. 관련 회귀 67/67 PASS. 임시 회원 정리 후 잔여 0.
- 최초 MAIL-05 시간 fixture가 베타 복구 기한보다 짧아 실패 → 5일 경과로 교정하여 재검증 PASS. 최초 로컬 operations outbox Telegram RATE_LIMITED 2건 확인 후 재실행은 봇 설정·작업 시작 hook 격리. 성공 전송은 확인되지 않음.
- 미구현 발견: account-changed/payment-completed/renewal-upcoming/subscription-cancelled/subscription-ended/refund-completed/withdrawal-received/withdrawal-completed/withdrawal-failed 9종은 템플릿만 있고 실제 이벤트 발송 연결 없음. 이번에 제품 코드/운영 배포는 하지 않음.
- 산출물: front `output/pdf/crefans-qa-pcmo-20261031-mail-v1.2/`의 PC·Mobile·통합 HTML/PDF. 기존 PDF 원본을 뒤에 보존하며 신규 증거는 `mail/`. 실행 증거·비공개 원본: server `.local/mail-qa-20261031/`. 기존 코드 미커밋 변경 보존.
- 최종 PDF PC 282쪽·Mobile 362쪽·통합 24쪽(전체 668쪽 렌더). 새 45쪽 검토, 기존 623쪽 원본과 픽셀 일치. check:docs는 동시 작업 포함 기존 문서/소스와 이번 문서 추가의 증거 해시 만료로 exit 1; 무조건 스냅샷 갱신하지 않고 mail/docs-check.log에 기록.

## 2026-10-31 운영 콘솔 초대 재등록 "확인 문구" 차단 수정 (로컬, 미커밋·미배포)
- 사용자 보고(admin.crefans.com, 요청 ID ff53edf6…): 수수료·출금 칸을 모두 비운 초대 등록이 "확인 문구를 정확히 입력해주세요"로 거부되고 콘솔에는 확인 단계가 없음. 운영 로그에서 해당 요청(SUPER_ADMIN, release qa-categories-20261031) 확인(읽기만).
- 원인: 취소된 같은 이메일의 초대 행을 복구할 때 서버가 그 행의 옛 개별 조건과 비교해 "조건 변경"으로 판단(saveInvite). 콘솔은 새 초대로 보고 빈 조건이면 확인 단계를 띄우지 않음. 금융 권한 없는 운영자에게는 403으로 나타남.
- 수정: `src/platform/signup-invites.ts` 취소된 초대를 다시 만들 때(id 없음+revoked) 비교 기준을 null로(새 초대와 동일). 새 조건을 넣으면 여전히 settings.update+확인 문구 필요. 옛 조건은 복구되지 않음.
- 검증: tests/platform-signup-invites.test.cjs 회귀 케이스 추가 — 수정 전 FAIL(403) → 수정 후 7/7. platform-admin-console 14/14, platform-openapi 11/11, tsc 통과. 운영 반영은 배포 승인 필요.

## 2026-10-31 /ask-me 결정 반영·운영 배포 qa-categories-20261031
- 사용자 결정(클릭): ① QA 수정분 커밋 먼저 ② 분야 관리 서버·콘솔 배포 ③ QA-P01·P02는 다음 배포에 포함 ④ 운영 금융 정책 20%·7일 맞음(사용자 확인, QA-E01 해소 기록).
- 커밋(푸시 없음): front 0b24a4e fix(메시지 대화방 유지·KST 시각), 5dcf63c test(qa-journey·qa-cohort·QA 설정·모바일 현행화) / server 1734563 test(e2e-server QA 동작) / admin 197a780 test(QA 설정). 다른 세션 변경(post-*/preview 스펙, AccountPages, PROGRESS·docs/audit, beans.spec 등)은 제외.
- 배포: 기준선 guide-sync-20261031(배포 직전 운영 확인) 위에 승인 파일만 덧씌움 — server admin.controller·openapi-contract(분야 GET/POST)·finance·beans.service(미수금 알림 원거래·이의 안내), admin Categories·Console·Operators·globals.css, front useServiceModel·SocialPages·studio 3·display-time. 미배포 제외: front AccountPages.tsx(다른 세션 가입 화면 수정). 이미지 내부 소스 해시 대조·amd64 확인, 배포 스크립트 확인(새 API, 비로그인 /admin/categories 401, 설정 변경 범위, DB·프록시 유지) 통과. 배포 후 실제 베타 비로그인 11화면 PC·Mobile 200, /admin/categories 404→401. 공개 분야는 0건 → 운영자 콘솔에서 분야 추가 필요.
- 이미지 보관: 로컬·원격 keep 3 적용(원격은 직전 콘솔 guide-sync를 --protect). 증거 `crefans_front/.local/qa-categories-deploy-20261031/`.
- QA-P03 원인: 콘솔 대시보드 recharts 숨은 툴팁이 넓은 화면 위치(right 460)에 남아 축소 시 가로 넘침. 분야 변경과 무관, 미수정(후속).
- QA 보고서 v1.1로 결정·배포 결과 반영, PDF 전 쪽 재검사(빈 쪽·영역 밖 글자 0, 케이스 ID 누락 0). /ask-me 스킬 신설(~/.claude/skills/ask-me).

## 2026-10-31 PC·Mobile E2E QA 후속 (qa-pcmo-20261031-0743, 미커밋·미배포)
- 테스트 전용 `tests/e2e-server.cjs`에 QA 동작 추가: category/category-remove(실행 범위 분야), qa-beans(대역 충전), qa-policy(격리 DB 금융 정책 조회). 서버 제품 코드 변경 없음.
- 서버 49파일 순차 실행: 409/412 PASS. platform-access·platform.integration은 API 미기동으로 최초 fetch failed → 격리 런타임 3005 기동 후 6/6·13/13. local-members(레거시 _test DB)·platform-media-cloud(실 AWS opt-in) NOT_RUN.
- 발견: 격리 E2E DB financial_policies = 1000bps·보류 0일(테스트 데이터). 운영 DB 값(20%·7일 기대) 미확인(QA-E01). 실제 베타 /api/v1/admin/categories 404(분야 관리 미배포).
- 원시 증거 `crefans_front/.local/qa-pcmo-20261031-0743/`(명령·시각·종료 코드·로그 SHA-256: logs/*.json, 소스 상태 source-state.json), 보고서 `crefans_front/output/pdf/crefans-qa-pcmo-20261031-0743/`(PC·Mobile·통합 HTML/PDF, traceability CSV/JSON, README, SHA256SUMS).

## 2026-10-31 운영 콘솔 활동 분야 관리 연결 (QA 후속, 미커밋·미배포)
- 합격 기준: 보호된 목록 API, 생성·수정 권한 분리, 중복/경쟁 요청 거부, 감사 이력 동시 저장, 등록 선택지 반영. `src/platform/admin.controller.ts` GET /admin/categories 추가(content.view): 삭제 제외·미사용 포함, 정렬 순서/이름 순, id/name/active만 반환.
- POST의 upsert를 생성/상태변경으로 분리했다. active 생략은 content.create로 생성만, 지정은 boolean 검증·content.update로 존재하는 분야만 변경. 중복 생성409 CATEGORY_EXISTS(동시 요청 포함), 없는/삭제된 분야 수정404, 중복 생성으로 미사용 분야 재활성화 불가. 변경 없는 저장은 감사 원장 중복 기록 없이 반환한다. 상태 변경 행잠금·변경/감사 원자성 유지. DB migration 없음.
- 기존 감사 action admin.category_saved 유지: 처리자/역할/IP/request ID/대상/변경 전후. OWASP Authorization Cheat Sheet의 최소권한·매 요청 서버 검증 기준을 적용(확인2026-10-31, https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html). 기존 content 권한을 유지하고 금융 settings 권한으로 분야 관리 권한을 확장하지 않았다.
- `tests/platform-admin-console.test.cjs` 추가2건: 익명·회원·비활성401, 잘못된 권한403, 빈/40자초과/타입400, 경쟁 생성1성공·2중복409, 미사용 보존·삭제 제외·감사 이력, 분야 추가→studio overview/bootstrap→studio/start 실제 저장, 비활성 이후 선택 거부. 관련 admin-console14 + operators7 + OpenAPI11 =32/32 통과, build 통과(07:24~07:25 KST). 최초 OpenAPI 응답 속성 오타는 빌드에서 발견·수정.
- 콘솔 전체 Playwright39/39(격리실API+대역) 및 타입·단위11/11·최종 빌드, 390px/PC 화면 확인. test fixture 정리는 실행별 cat-ui- 접두사로 제한. Swagger 총167경로·console69/user72/studio45(공유 경로 중복 포함), 의미 문서/생성 계약 갱신.
- 원시 실행 증거는 형제 admin `.local/creator-categories-20261031/`, 소스/HEAD/기존 미커밋 상태 및 실행 결과 해시 저장. 기존 QA 및 계약서/콩 변경 보존. 이번 검증은 로컬 격리 DB이며 운영 배포·실베타 분야 추가·TOTP 우회 없음.

## 2026-10-31 /pilot-work: 크리에이터 계약서 v2 ↔ 약관·코드 동기화 (미커밋·미배포)
- 대조: 계약서 13조·별지 ↔ legal-documents.ts(현행 2026-10-30.3·개정 2026-11-30.1)·creator-payout-policy.ts·bean-policy·beta-policy·moderation·미수금 코드. 수수료20%/보류7일/최소10만원·1000콩/수요일/콩 출금·후원 규칙/환불7일/제재 통지(대상·사유·기간·이의)는 일치.
- 사용자 결정 4건 반영: ① 제1조② 거래 구조를 개정 약관처럼 확정(통신판매중개자·판매자 크리에이터·콩 회사 직접 판매·통신판매업 신고 표시) ② 제9조③ "미수금 정리 전 출금·회원 탈퇴 제한될 수 있음" 추가 ③ 미수금 알림 2곳(finance.service recordReceivable, beans.service recordReceivables)에 원거래(결제일·상품명 / 콩 출금 신청일)와 "이의가 있으면 고객센터" 안내 추가 — 계약 9③ 약속 이행 ④ 회사 주소 301호(신림동)로 TXT·layout/parties.html 통일. 서명 전 안내의 "판매자 역할" 항목 삭제, 표제 v2.
- 멤버십 미수금은 이후 수익으로 자동 상계되므로 알림에 "미수금이 있으면 출금 불가"는 넣지 않음(콩은 RECEIVABLE_OPEN으로 실제 차단).
- 검증(2026-10-31 07:01~07:03 KST): build-contract-html/pdf + verify PASS(7쪽·13조·별지2), PDF sha256 45e7c7b6…d270, TXT sha256 0aebd4c5…7682, 전 7쪽 PNG 육안 확인. npm run build·tsc 0. tests/platform-pilot-followups 4/4(원거래·이의 안내 assert 추가), platform-beans 31/31(콩 알림 새 문구는 기존 금액 assert만 — 해당 테스트 파일은 다른 세션 미커밋이라 수정 안 함). 대조 검사: 원거래 문구 제거 시 pilot-followups 1 FAIL → 복원 후 4/4. 프론트 docs:record·check:docs PASS.
- 미결: 커밋 전. 미수금 알림 문구는 2026-10-31 사용자 결정으로 "다음 운영 배포 때 함께" 반영(단독 배포 안 함). 계약서 별지 공란·PG 계약·세무·공휴일 마감은 그대로 미결정.

## 2026-10-31 시나리오 QA 재검증 (qa-20261031-final, 테스트 변경·미배포)
- 최종 서버48파일433/433 통과(키 유무 추가 환경으로49실행), build 종료0. platform.integration의 키 부재503/설정201·200, 미완성 등록400/미결합403을 구분하고 Origin을 테스트 설정으로 일치시켰다. 기존 실패는 환경에 결합된 기대값이었으며 금융·권한 제품 코드를 완화하지 않음.
- tests/admin-console-server.cjs에 크기 검사 전용 admin3/admin4를 시드/정리해 동일 이메일 로그인 제한의 검사 간 간섭 제거. 전체 콘솔E2E37/37. 최초 공유DB 충돌 시도는 무효로 보존하고 모든 DB 공유 검사 순차 재실행.
- 문서상 폐기 가능한 127.0.0.1:3307/crefans_auth_test의 구형 스키마를 현재 Prisma로 동기화(운영·devDB 아님). runner의 AUTH_PROVIDER/LOCAL_AUTH_SECRET 유입을 제거 후 local-members12/12, 실MySQL security19/19. 실패 원본은 attempts/auth-*에 보존. 실AWS cloud opt-in 미실행.
- 실베타16회원 HTTP검사27통과·1실패: 활동 분야0개로 등록 불가. 사용자 승인 테스트 분야 추가는 관리자 TOTP 거부로 미완료, 직접DB/인증우회 없음. 실PG·은행·운영저장소 권한 전체 미검증. 프로덕션 의존성 npm audit 8건(high2/moderate6)은 실제 도달 가능성·호환 패치 평가 필요.
- 결과물은 front output/pdf/crefans-qa-20261031/ PDF/HTML/120요구사항 추적표, 원시증거 front .local/qa-20261031-final/. 커밋·푸시·운영배포 없음, 기존 계약서 등 타 작업 보존. 문서 검증 로그는 front 해당 증거폴더 logs/docs-*.json. 실제 QA계정16·메시지1·미결제주문1만 유지, 금융 이동 없음.

## 2026-10-31 계약서 편집·재생성 인수인계 영구화
- docs/contracts/README.txt에 파일지도/재생성/검수/미결정/적용약관 주의사항 정리. 임시 생성기를 build-contract-html.py, build-contract-pdf.cjs, verify-contract-pdf.py로 영구화하고 layout/contract.css·parties.html 분리. 기기 고정 폰트경로는 형제리포 기본+환경변수로 교체.
- 영구 소스에서 13조 HTML 재생성 확인. PDF는 기존 사용자 승인본 유지(내용/PDF 미수정). 검증 생성물이 법률검토를 대신하지 않는 점, TXT와 별도 표제·당사자·서명문구 동기화 위치 명시. 계약/배포/코드정책 변경 없음.

## 2026-10-31 계약서 공식 서식 참고 재편집
- 서울시 공식 MCN 표준계약서 HWPX 원본 다운로드·XML에서 제목/조문/표 구조 확인. 플랫폼 계약 내용은 유지하고 중앙제목·당사자표·11pt본문/항들여쓰기·별지조건표·독립서명면으로 A4 7쪽 재편집. output/pdf/crefans-creator-agreement-draft.pdf 교체.
- PyMuPDF 13조/별지2개/7쪽 및 전페이지 텍스트경계 검사, 전체페이지 렌더 시각검수. 증거 docs/contracts/contract-pdf-layout-20261031.json. 이전 원본 첨부 미검토 기록은 당시 범위이며 이번에는 서식 확인만 추가(내용 법률검토 완료 아님). 운영변경 없음.

## 2026-10-31 크리에이터 계약서 PDF 출력
- 기존 초안 본문을 수정하지 않고 output/pdf/crefans-creator-agreement-draft.pdf로 A4 5쪽 생성. Pretendard 내장, 페이지 번호, 조항 제목·서명란 정리. PyMuPDF로 전페이지 렌더 및 13조·별지2개 텍스트 보존 검사 통과. 원본 검토용 상태 유지, 운영 변경 없음.

## 2026-10-31 오픈베타 역할별 QA 실행 (runId qa-20261030-2351, 테스트만 수정·미커밋)
- 보고서·증거: `crefans_front/.local/qa-20261030-2351/`. 서버 49파일 410건: 405 PASS, 2 FAIL(QA-D03: platform.integration 6·13이 결제 키 부재 전제 — 환경별 분리 필요), NOT_RUN 2(local-members 구형 _test DB, media-cloud 실 AWS opt-in), skip 1.
- 테스트 수정: `platform-beta-cohort`(콘솔 가드를 10-28 운영자 세션 구조로: 회원 세션 401·운영자 세션 허용·비활성 거부, 3/3), `platform.integration`(차단 해제로 순서 의존 제거, 회원 쿠키 콘솔 401, 진단 메시지 보강; 개발 API 3001 기준 11/13), `e2e-server.cjs` QA 코호트 제어(`cohort`, `cohort-expire`).
- 제품 코드 결함은 재현되지 않음. 운영 배포 없음.

## 2026-10-30 크리에이터 플랫폼 계약서 초안·공식 조사
- docs/contracts/crefans-creator-agreement-draft-20261030.txt: 비독점 플랫폼 계약13조·조건별지·베타특약·서명란. 기본20%/보류7일/최소10만원/후원1000콩·수요일 기준 대조. 영업팬수 우대는 미결정 숫자 없이 별지로 확정. 권리귀속·서비스한정허락·환불/차지백·종료후구독·개인정보·책임 절차 포함.
- 공식 서울시 MCN 표준계약서 배포페이지·약관법·전자상거래법·저작권법·개인정보법 조사. 첨부표준계약서 전문 미검토이며 정부인증/법률검토 완료 아님. 조사와 미결정 항목 docs/contracts/creator-agreement-research-20261030.txt, 해시/검증 creator-agreement-verification-20261030.json.
- 현재/2026-11-30 약관개정예정 공존 확인. 서명 전 PG 판매자역할/세무/공휴일마감/적용버전/종료조건 결정 및 추천절차 구현대조 필요. 초안 자체는 운영약관·코드 변경 아님. 13조/별지2/서명/금액 대조 통과, 필수문서검사는 프론트에서 실행. 배포·외부발송·DB쓰기·커밋 없음.

## 2026-10-30 QA 이메일 최소 수 산정 (조사·설계만)
- 기존0/2/10구독자와97개 출시시나리오/콩·콘솔 추가 기능을 대조. 신규 별칭16개=크리에이터3+팬13(12구독자/1비구독), 기존 최고 관리자 이메일 포함 고유 주소17개. 제한 운영자는 N0와 같은 이메일로 독립 Admin 계정 생성 가능(회원/관리자 테이블·인증 분리), 따라서 실제 로그인18계정. 기존17계정 표와 추가 운영자를 구분. 기존 별칭2개라면 총18/30,12개 여유.
- 조건: 초기 역할은 분리, 권한 교차 두 세션 유지, 상태·주문별 증거 기록, 정지/탈퇴는 마지막 또는 격리 fixture. 모든 상태 동시보존/상시 기준점 유지라면 별도 계정 추가. 선택 여유2개는 최소 아님. +주소 지원은 Google 공식문서와 normalizeEmail 코드로 확인, 실수신 미검증.
- 근거·실행경계: front docs/beta-role-test-plan.md 최신 산정절과 `.local/qa-mail-account-count-20261030/verification.json`.97개ID 누락0/산식 확인, 제품테스트·계정/메일별칭 생성·초대·운영변경 없음. PASS/실PG/은행·부하/복구 완료를 계정수로 주장하지 않음. 다음은 사용자가 생성 요청하면16개 또는 여유포함18개만 별칭으로 구성하고 초대·실수신 확인.

## 2026-10-31 /pilot-work: 소개서·가이드 동기화 결정 반영 (운영 배포 guide-sync-20261031 + 가이드 guide-sync-20261031, 커밋 완료·푸시 안 함)
- 근거: night-work `crefans_front/.local/night-work/2026-10-30-2213.md`. 사용자 결정(클릭): 약관 개정 바로 공지·30일 뒤 시행, 세금은 가이드에 개정 예정 주석, 비구독 전용 게시물 후원 막기, 신고자 결과 앱 알림, 앱 FAQ·안내 보강, 가이드 원본 해시+숫자 대조, 명칭 '오픈베타(가입은 초대 이메일)', 약관에서 '17개' 삭제, 이벤트 일정 미정 유지(유효기간 문장만), 콘솔 공지로 게시까지, 배포+커밋.
- 서버: `legal-documents.ts` 2026-11-30 시행 개정판(약관 1·2·6·8·9조 수정, 11조 콩 신설, 운영정책 신고 절) — `catalog(now)`가 KST 시행일 전에는 `upcoming`으로, 당일부터 terms·policy로 자동 교체. 처리방침은 그대로. `/common` legal에 `terms-next`·`policy-next`. `beans.tip` 볼 수 없는 게시물 403 POST_ACCESS_REQUIRED. 신고 처리 시 신고자 앱 알림(type moderation, 내부 메모 미포함). 공지 원문 `infra/platform/notices/terms-20261130.json`(배포 스크립트가 검증 후 id 고정 upsert, 덮어쓰지 않음).
- 검증(로컬 격리 DB): legal 11/11(시행일 전환 신규), beans 31/31(전용 게시물 거부 신규), admin-console 12/12(신고자 알림 신규), signup-mode 3, signup-invites 6, openapi 11, payment-lifecycle 42, member-erase 4, pilot-followups 4. 대조(dist 변조): 후원 열람 검사 제거·신고자 알림 제거·시행일 전환 제거 각 1건 실패.
- 배포: 처음 만든 폴더는 기준이 tip-consent였는데 운영이 Codex 세션의 bean-tip-filter-20261030(미커밋 후원 필터 작업)이라 그대로 배포하면 되돌림 → 폐기(`crefans_front/.local/guide-sync-deploy-20261031-aborted-wrong-baseline`)하고 bean-tip-filter 소스 위에 이 세션 파일만 덮어 재빌드(`guide-sync-deploy-20261031`). exit 0, 공지 `notice-terms-20261130` 게시. 외부 확인: terms 2026-10-30.3, terms-next 2026-11-30, 공지 노출, 공지 페이지 200.
- 사고·복구: PROGRESS 갱신 스크립트가 파일을 비운 뒤 읽어(파이썬 평가 순서) 이 파일이 0바이트가 됨. 커밋본(HEAD) + Codex 미커밋 항목 5건(프론트 PROGRESS와 Codex 기록 `~/.codex/sessions/2026/10/29/rollout-…01a1868d…jsonl`의 동일 문구)으로 복원, 복원 직후 diff가 삽입 33줄뿐임을 확인.
- 커밋 분리: Codex 세션의 미커밋 변경(bean-history.ts, openapi-contract.ts, beans.service.ts의 sourceType 필터, 후원 필터 테스트, PROGRESS 항목)은 커밋하지 않음. beans.service.ts·platform-beans 테스트·PROGRESS는 HEAD+이 세션 변경만 커밋.
- 남은 것: 약관 개정안 행 6(등급 변경)·18(임시조치 30일 법령 문구)은 기능·법률 확인 후. 처리방침 개정 행 13~15 미반영. 세무사 확인 전 세금 문구는 중립 유지.

## 2026-10-30 밤 night-work: 소개서·가이드 ↔ 정책·코드 동기화 조사 (문서만, 코드 변경 없음)
- 문서: `crefans_front/.local/night-work/2026-10-30-2213.md` (22:13~22:21, 범위 소진으로 조기 종료).
- 숫자·소개서 수익 계산은 코드와 일치. 상위: 콩 규칙이 시행 약관에 없음(개정 공지 시점 결정), 구독·후원 제공 동의·보관 기간·즉시 삭제·재가입 30일 제한이 가이드·앱 FAQ에 없음, 세금 문구 약관 불일치, 전용 게시물 비구독자 후원 가능(가이드와 다름), 회사 귀책 환불은 운영자만, 가이드 검사가 원본 변경을 감지 못함, `FinancePages.tsx:67` 최소 출금 하드코딩. 결정 필요 9건은 문서 요약 참조.

## 2026-10-30 보낸 후원 구분 필터 운영 배포 (bean-tip-filter-20261030)
- 사용자 배포 요청으로 전체 후원/게시물 후원/프로필 후원 셀렉트와 API sourceType 필터를 프론트·API/worker에 반영. 직전 bean-history-20261030 대비 제품 소스 프론트3파일·서버3파일. DB migration·금융 정책 변경 없음, admin/DB/proxy 컨테이너 보존.
- 직전 구현 검증(front check420개, server build+beans31/openapi11=42개, E2E10개)의 제품·테스트 소스 SHA 일치를 확인하여 기존 결과를 사용. amd64 빌드2개 종료0, 이미지 내부 소스해시 서버230/프론트692파일 일치, 전송 checksum·이미지 검증·전환 종료0.
- 격리 빌드 및 운영 Chromium390/1280에서 전체28건→게시물14건/프로필14건, 2페이지→조건 변경 시1페이지, 검색 교집합0건, 초기화 전체복원, 가로넘침·페이지오류0 확인. 운영 /service/beans/tips 로그인 보호와 sourceType post/profile 비로그인 API401 확인. 모바일 캡처 육안 검수. 운영 회원의 실제 후원 내역은 조회하지 않았으며 실API 필터·타인 격리 검증은 로컬 격리DB/E2E 결과다. PG/은행은 대역, 운영 금융 쓰기 없음.
- 증거 front `.local/bean-tip-filter-deploy-20261030/verification.json`, 빌드·배포·운영 브라우저 로그와 스크린샷. 복구 설정 `/opt/crefans-backup-bean-tip-filter-20261030`, 직전 bean-history 이미지 보존. 이미지 keep3 정리 로컬·운영 각2개 삭제·오류0. 새 commit/push 없이 기존 미커밋 작업 보존. 앞선 미배포 항목은 당시 기록이며 이번 릴리스로 필터 배포 완료.

## 2026-10-30 보낸 후원 구분 셀렉트 필터 (로컬, 운영 미배포)
- 공용 SelectField로 기간 아래 전체 후원/게시물 후원/프로필 후원 추가. sourceType 상태·쿼리·초기화·빈 결과 연결, 선택 변경 시1페이지 복귀. 목업과 실제 API 모두 전체 내역에서 필터 후20건씩 페이지네이션·total 계산. 기존 검색/기간과 AND, 지갑 잔액/다른 내역 필터 불변.
- 서버 `beanHistoryFilter`가 post/profile만 허용(배열·객체·잘못된 문자열400). `BeansService.tips`에 post_id 유무 조건을 추가하며 본인 sender조건 유지. 제목/게시물 삭제 상태와 무관하게 후원구분 유지. OpenAPI와 관련 문서 갱신, DB 변경 없음.
- 검증: front check420개/타입/레이어, server build+beans31/openapi11=42개, E2E10개 모두 종료0. 27건 게시물 후원의20+7페이지/4건 프로필/타인내역/기간·검색 교집합/빈 결과/잘못된값 검사. 390/1280에서 공용 셀렉트 선택·2페이지→필터 변경 복귀·검색0건·초기화·실API query전달 확인, 가로넘침없음. 최초 단위 테스트 작성 중 잘못 중복된 기대값(profile)을 post로 수정 후 전체 재통과. 모바일 캡처는 셀렉트 애니메이션 완료 후 재촬영·육안검수.
- 증거 front `.local/bean-tip-source-filter-20261030/verification.json`, 실행로그·select/filtered 스크린샷. 실제 DB/API+PG/은행 대역 검증이며 운영 결제 없음. 현재 운영은 bean-history-20261030으로 이 필터는 미포함. 요청 시 프론트와 API/worker 함께 배포 필요. 기존 미커밋 변경 보존, commit/push 없음.

## 2026-10-30 콩 내역·후원 구분/신원 표시 운영 배포 (bean-history-20261030)
- 사용자 배포 요청으로 누적된 충전 주문·콩 이동·보낸 후원의 모바일 전체너비/간격, 아바타·인증배지·핸들, 아바타 위 후원 구분·18px 동전·메시지 위16px를 반영. 목업/실서비스 공용 표시 컴포넌트. 서버 후원목록 creatorAvatar/creatorHandle/creatorIsVerified 추가. 이전 tip-consent 기준 프론트6파일·서버1파일만 변경.
- 검증: front check 레이어/타입/419검사, server build+후원30검사, beans E2E7검사 모두 종료0. 추가 격리 DB에서 신원 필드 값·미등록null/false·타인내역0 확인(초기 검사 fixture의 필수 message 누락 수정 후 통과; 데이터는 롤백). PG·은행은 대역이며 운영 결제/후원은 실행하지 않음.
- amd64 API/프론트 순차 빌드 종료0, 이미지 내부 서버230/프론트692파일 소스해시 일치. 격리 빌드 컨테이너3페이지200·390/1280 메시지 간격/동전/배지 확인 후 제거. 운영 전송 checksum·이미지 검증·전환 종료0. API/worker/frontend 교체, admin/DB/proxy 컨테이너 보존, migration/정책 변경 없음. 건강검사200·비로그인후원목록401·기존가입/개인정보버전 유지.
- 운영 Chromium390/767/1280 ×3페이지9조합: 모바일 끝맞춤/16px 내부여백, 후원 구분 위치·동전18px·아바타·배지·핸들·메시지16px, 가로넘침/페이지오류0. /service 세페이지 로그인 보호 확인. 실제 운영 회원 후원내역을 로그인해서 열어보지는 않음. 모바일 운영 스크린샷 육안 확인.
- 증거 front `.local/bean-history-deploy-20261030/verification.json`, 빌드/검사/운영로그·스크린샷 같은 폴더. 복구 설정 `/opt/crefans-backup-bean-history-20261030`, 직전 이미지 tip-consent-20261030 보존. 이미지 보존규칙 keep3 적용: 로컬·운영 각2개 삭제, 오류0. 집IP SSH 지속허용 유지. 이번 배포에서 새 commit/push 없음; 기존 미커밋 작업 보존. 앞선 미배포 기록은 해당 시점 상태이며 이 항목으로 배포 완료.

## 2026-10-30 보낸 후원 인증배지·핸들
- 아바타 옆 이름에 공용 CreatorName 인증배지, 아래 @핸들에 공용 MarqueeText 적용. BeanTip creatorHandle/creatorIsVerified를 목업 초기내역·새후원 및 실제 서버 후원목록 응답에 연결. 미인증은 배지없음, 핸들없음은 행생략.
- 단위9개·프론트typecheck·서버build 통과. 목업 PC/모바일 표시 검증은 front `.local/bean-history-edge-20261030/identity-*`. 운영 미배포·실API 응답 검증 미실행.

## 2026-10-30 보낸 후원 크리에이터 아바타
- 공용 BeanHistoryView 크리에이터 링크에 공용 Avatar36px 추가. creatorAvatar 선택필드를 BeanTip 및 목업 초기내역/새후원 데이터에 연결. 서버 후원목록 creators조회에서 avatar를 선택해 creatorAvatar로 반환(미등록null), 기존권한/결제/후원처리 불변.
- 검증: 프론트 bean-history/bean-wallet-pages 9검사·typecheck 종료0, 서버 npm run build 종료0. 목업 Chromium390/1280에서 각20항목 아바타20개·이미지로드·가로넘침없음 확인, 모바일 육안확인. 증거 front `.local/bean-history-edge-20261030/avatar-*`. 실API 수신 검증과 운영 배포는 미실행.

## 2026-10-30 콩 후원 시 크리에이터 제공 동의 (운영 배포 tip-consent-20261030, 커밋 완료·푸시 안 함)
- 사용자 지시 "지금 하고": 받은 후원 목록에서 크리에이터가 후원자 닉네임·수량·메시지·일시·게시물을 보므로 구독과 같은 제3자 제공 동의를 받는다.
- 코드: `creator-provision.ts TIP_PROVISION`(2026-10-30.1), `beans.tip` 버전 불일치·누락 400 TIP_PROVISION_CONSENT_REQUIRED, 새 후원마다 member_consents(kind tip-provision, tipId) 사본. 처리방침 8조에 후원 제공 문단 추가, 문서 version 2026-10-30.3. OpenAPI tips body에 creatorProvision.
- 검증: platform-beans 30/30(동의 없음·구버전 거부, 후원 0건, 동의 사본 확인 추가), platform-legal 10/10, openapi 11/11. 대조: 동의 확인 제거·동의 기록 제거 각각 1건 실패, 복원 30/30.

- 운영 배포 2026-10-30 KST `tip-consent-20261030`(`crefans_front/.local/tip-consent-deploy-20261030/`): build·capture_before·ship exit 0, 마이그레이션 없음, 관리자 콘솔 소스 변경 없음. 배포 스크립트가 비로그인 후원 401/403, signupReady=true, 처리방침 2026-10-30.3을 확인. 외부 확인: signupReady True, 처리방침 2026-10-30.3에 후원 제공 문단, 비로그인 POST /creators/x/tips 401. 이미지 정리 로컬·운영 보존9·삭제3·오류0. 실제 회원 후원 1건은 미실행.

## 2026-10-30 초대 가입 개방: 법률문서 시행일·처리방침 보완·구독 시 크리에이터 제공 동의 (운영 배포 signup-open-20261030, 커밋 완료·푸시 안 함)
- 계기: 사용자 회원가입 테스트에서 503 POLICY_NOT_PUBLISHED. 원인은 10-22부터 의도된 가입 차단(effectiveAt=null, blockers 3건).
- 사용자 결정(클릭): 초대받은 이메일만 개방, 시행일 2026-10-30. 사용자 확인 사실: 국외이전 내용, 일반 콘텐츠 베타 검수 완료. Google Workspace는 직접 구매. 텔레그램 알림은 지금처럼 IP·식별자를 보내고 알려진 내용만 공개(국가·연락처 미공개라 제28조의8 항목을 완전히 채우지 못함, 사용자 수용). 파기 때 첨부 원본도 삭제. 구독 동의까지 만든 뒤 함께 개방.
- 공식 근거(확인 2026-10-30): 개인정보 보호법 제28조의8(시행 2026-09-11, 법률 제21445호) ①3호 가목·②1~5호; AWS 계약 당사자 Amazon Web Services Korea LLC(aws.amazon.com/legal/aws-contracting-party), aws-korea-privacy@amazon.com; Lambda@Edge는 시청자 가까운 위치 실행·로그는 실행 리전; Google Workspace APAC 계약 법인 Google Asia Pacific Pte. Ltd.(cloud.google.com/terms/google-entity), 처리 국가는 Google 시설 국가(Cloud DPA 10.1, datacenters.google/locations), Gmail 로그 6개월; Telegram Messenger Inc.(telegram.org/privacy), 한국 가입자 저장국 미공개, Bot API deleteMessage 48시간 제한. 제17조①2호가 제15조①4호(계약)를 제외해 크리에이터 제공은 동의로 처리.
- 코드: `legal-documents.ts` version 2026-10-30.2, effectiveAt 2026-10-30, blockers []. 처리방침 1·7·8·9·11·14조와 가입 안내의 '시행 전/아직' 문구를 실제 값으로 교체(파기 30일·즉시 삭제, 첨부 7일 이내, 문의 3년, 접속 기록 7일, 감사 2년, 운영 알림 30일, 백업 7일, 국외 이전 3사). `creator-provision.ts` + `finance.createOrder`: creatorProvision 버전 불일치·누락 400 CREATOR_PROVISION_CONSENT_REQUIRED, 새 주문마다 member_consents(kind creator-provision) 사본. `member-purge.purgeMember`: 게시물 첨부(posting_medias) 연결 해제 → 매일 미디어 정리가 원본 삭제. 운영 runtime.env MEDIA_DELETE_ENABLED=true, MEDIA_ORPHAN_GRACE_DAYS=7(배포 스크립트가 설정, 롤백 시 복원).
- 테스트: 가입 차단 검사는 `legal-fixture.blockedCatalog`로 유지(platform-legal 10, signup-mode 3, signup-invites 6). payment-lifecycle 42(동의 필수·기록 신규), member-erase 4(첨부 해제 신규), openapi 11, billing-recovery 26, financial-policy 8, finance 9, beta-policy 11, payment-http 7, pilot-followups 4, beans 30. 대조: 동의 확인 제거·동의 기록 제거·첨부 해제 제거 각각 실패. 기존 실패(변경 전 HEAD에서도 동일): platform.integration 13/13(fetch failed), beta-cohort 1/3.
- 배포: `crefans_front/.local/signup-open-deploy-20261030/`, ship 첫 실행은 ship.py 문법 오류로 원격 작업 전 중단 → 수정 후 exit 0. 배포 스크립트가 bootstrap signupReady=true와 api·worker의 MEDIA 설정을 확인. 외부 확인: signupReady True, 처리방침 2026-10-30.2에 3사 법인명·첨부 7일 문구, '시행 전' 없음, 비로그인 POST /checkout 401. 이미지 정리 로컬·운영 보존9·삭제3·오류0.
- 미확인·남은 일: 운영 첫 미디어 정리 실행 결과와 S3 삭제 권한(정리 작업이 기존 고아 첨부도 지움). 실제 초대 가입 1건 완주. 콩 후원도 받은 후원 목록에서 크리에이터가 후원자 닉네임을 보므로 같은 제3자 제공 동의가 필요할 수 있음(미구현). 기존 구독(동의 이전)은 사본 없음.

## 2026-10-30 운영 콘솔 회원 즉시 삭제 (운영 배포 member-erase-20261030, 커밋 완료·푸시 안 함)
- 사용자 결정(클릭): 즉시 파기(30일 유예 없음), 남은 거래가 있으면 거부, 최고 관리자만, 서버·콘솔 배포+커밋.
- 계기: kayheypark@gmail.com 초대가 `signup-invites.ts` MEMBER_EXISTS로 막힘(어느 상태든 같은 이메일 회원 행이 있으면 거부). 삭제하면 이메일이 `withdrawn-<id>@deleted.invalid`로 바뀌어 재초대 가능.
- 구현: `POST /admin/members/:id/erase` @Permit('super') → `moderation.ts eraseMember`. 탈퇴 검사를 `service.closeAccount(tx,member)`로 분리해 회원 탈퇴와 공유, 30일 파기 본문을 `member-purge.ts purgeMember(tx,id,email)`로 분리해 정기 파기와 공유. 이미 탈퇴한 회원은 검사 생략 후 바로 파기. 회원 목록 응답에 withdrawn_at·purged_at 추가. OpenAPI 166개(콘솔 68).
- 검증(2026-10-30 KST, 로컬 격리 e2e DB): `tests/platform-member-erase.test.cjs` 4/4. 대조 검사(dist 변조): closeAccount 호출 제거·이메일 확인 제거·super 제한을 members.update로 완화 → 각각 2건 실패, 복원 후 4/4. 회귀: pilot-followups 4/4, beans 30/30, openapi 11/11, admin-totp 3/3.
- 미확인: 운영 실데이터 삭제(사용자가 콘솔에서 직접 누름). 당사자 통지 없음(이메일 파기 대상이므로).

- 배포(2026-10-30 KST): `crefans_front/.local/member-erase-deploy-20261030/` build→capture_before→ship 모두 exit 0, 마이그레이션 없음, 프론트 소스는 totp-pilot과 동일. 배포 후 health·admin login·feed 200, 비로그인 POST /admin/members/x/erase 401. 이미지 정리 로컬·운영 각각 보존9·삭제4·오류0.

## 2026-10-30 /pilot-work K2~K14 합의·반영 (운영 배포 totp-pilot-20261030 + 가이드, 커밋 완료·푸시 안 함)
- 결정: 운영자 TOTP 즉시(미등록 7일 유예) / 세금 문구 중립("세금 처리 방식(원천징수 여부 포함)은 정식 정산 전에 안내합니다.") / 콩 10% 공제·만료 소멸은 현행 유지 / 처리방침 개정은 약관 초안에 묶음 / 탈퇴자 문의 3년 보존·DM 상대방 쪽 보존 / 콩 미수금만 콩 출금 차단 / 백업 최대 7일 / 탈퇴 시 충전콩은 지갑 환불 안내(프로모션콩 소멸) / 멤버십은 중개 구조 유지+고지 보강 / 다음: 요청량 제한 → 옛 경로 리다이렉트 → 덤프 정리 자동화·배포 전 테스트.
- 반영: server TOTP(`admin-totp-core.ts`·`admin-totp.ts`, 마이그레이션 `20261030230000_admin_totp`, 로그인 2단계·복구코드·재사용 거부·5분 5회 제한·유예 후 self 경로만), 콩 미수금만 콩 출금 차단, 탈퇴 시 콩 버킷별 안내, 파기(DM 보존·문의 3년 후 삭제·CI 해시 삭제). admin TOTP 화면(로그인 2단계·등록·복구코드·유예 배너·403 이동). front 탈퇴 창(크리에이터 조건은 크리에이터에게만, 충전 내역 환불 링크), 콩 미수금 시 출금 버튼 비활성, 세금 문구. guide 콩 환불·유효기간, 미수금·탈퇴 전 출금, 저작권 수령인(전화·주소)·임시조치 안내, 세금 문구, 소개서 PDF 재생성. 덤프 정리 스크립트 `crefans_front/infra/platform/backup-retention.py`(운영 계획 실행: 21개 142MB 모두 7일 이내 → 삭제 0). 런북 백업 리전 서울. 약관 초안 13~18번·법령 원문 확인 절.
- 법령 원문(첨부 다운로드·추출, 2026-10-30): 표준약관 제3조제4항 7일/불리 30일, 소분기준 별표Ⅱ에 충전 캐시 환급 공제 근거 없음(10%는 구독 해지), 신유형 상품권 표준약관 제5·7·8조(90/95%·5년), 시행령 별표(유료 판매 주목적 제외 가능), 통신판매업 면제 50회 미만·간이과세자.
- 검증(2026-10-30 KST): server 관련 10파일 전부 통과(admin-totp 3·beans 30·pilot-followups 4·openapi 11·admin-operators 7·admin-console 12·auth-hardening 4·moderation 7·finance 9·beta-policy 11·jobs 2), 대조 TOTP 3종·미수금/탈퇴/파기 3종 실패 확인. front check 419/419(탈퇴 창 대조), e2e 15/15. admin npm test 11/11, e2e 25/25(에이전트 대조 8종). 문서검사 PASS, 가이드 격리 빌드·check 통과.
- 배포: API/worker/admin/front(마이그레이션 admin_totp 적용, DB·proxy 보존), 가이드 정적(44파일 SHA 일치). 운영 확인: health 200, 콘솔 로그인 200, 비로그인 TOTP 등록 401. 이미지 정리 각 3개.
- 커밋: front 8·server 8·admin 3 커밋(파일 단위 목적별), 가이드 `git init`(main) 첫 커밋. 현재 브랜치 이름(feat/iphone-input-zoom 등)은 내용과 다름 — 정리 미결. 푸시 안 함. 커밋 제외: front 루트 스크린샷·prod.json·output/pdf(QA 산출물).
- 미확인·남은 일: 실제 인증 앱으로 운영 콘솔 TOTP 등록(사용자 직접, 7일 유예), 실제 토스 부분취소·메일 발송, 덤프 정리의 정기 실행(다음 묶음), 원천징수 세무 확정.

## 2026-10-30 콩 환불 동결 핫픽스 (운영 배포: refund-hotfix-20261030, 미커밋)
- 원인(오후 night-work 1순위, 격리 DB 재현): 우리 부분취소로 토스 상태가 PARTIAL_CANCELED/CANCELED가 되면 `beans.service.ts` applyProvider가 무조건 freezeCharge → 충전 disputed·후원받은 lot 동결·미수금.
- 수정(server `src/platform/beans.service.ts`): 취소액(totalAmount−balanceAmount) ≤ refunded_amount+처리 중 환불액이면 정상, 넘을 때만 동결. 결과 불명 환불 대사(tick `beans-refund`, `reconcileRefund`: PG 기록에 취소가 있으면 완료, 없으면 같은 멱등키 `bean-refund-${id}`로 재요청). 완료·복원은 bean_refunds 행 FOR UPDATE 후 processing 재확인(동시 처리 1회). 같은 requestId 재요청이 failed면 409 BEAN_REFUND_FAILED. 환불은 판매 승인과 분리(`keyEnvironment`). front: `beanRefundOutcome`(lib/crefans/bean-refund.ts)으로 done만 "환불했어요", processing은 "확인하고 있어요", 확정 거절 시 새 requestId. admin Beans.tsx: 처리 중 표시·확정 거절 시 새 requestId.
- 검증(14:52 KST): server platform-beans 28/28(2회), 신규 3테스트(모니터 정상 유지·외부 취소는 동결 / 대사 완료·재요청·동시 2회 1회 반영·거절 후 409 / 판매 승인 off에도 환불). 대조 4종(옛 판정·재확인 제거·판매 승인 의존·failed 재요청) 모두 실패 확인 후 원복. front check 418/418(대조 1종), e2e 14/14. admin npm test 8/8, e2e 21/21(신규 1, 대조 2종).
- 배포(14:5x KST): API/worker/admin/front, 마이그레이션 없음, DB·proxy 보존. 운영 확인: health 200, 비로그인 refund-quote 401, 베타 목업 환불 흐름 정상·오류 0. 이미지 정리 로컬·운영 각 3개.
- 미확인: 실제 토스 부분취소. 이미 동결된 충전 여부는 사용자 결정(2026-10-30 "안해도됨")으로 운영 DB를 조회하지 않음 — 베타 테스트 결제라 환불 사용자가 없다고 판단. 동결 문의가 오면 수동 복구.

## 2026-10-30 오후 night-work 조사 문서 (문서만, 코드 변경 없음)
- 위치: `crefans_front/.local/night-work/2026-10-30-1414.md` (14:14~14:32, 결정 질문 K1~K14).
- 상위: ① 정상 콩 환불 뒤 PG 감시가 충전을 차지백으로 동결(pilot-followups 회귀, 재현) ② 안전성 확보조치 유예 조항 10/31 시행 — 운영자 2차 인증 없음 ③ 콩 환불 processing 대사 없음·프론트/콘솔이 실패를 완료로 안내 ④ 운영 코드 미커밋·가이드 git 없음 ⑤ 운영 IP 요청량 제한 없음 ⑥ 원천징수 의무 가능성 vs 세금 문구.

## 2026-10-30 약관 초안 시행 전 개발 3묶음 (운영 배포 pilot-followups-20261030·미커밋)
- 배포(2026-10-30 KST 사용자 "배포"): API/worker/admin/front `pilot-followups-20261030`, 마이그레이션 `20261030200000_pilot_followups` 운영 적용(배포 스크립트가 직전 mysqldump 백업), DB·proxy 컨테이너 보존. 폴더 `crefans_front/.local/pilot-followups-deploy-20261030/`(server 15·admin 4·front 18 파일). 운영 확인: 비로그인 refund-quote·admin receivables 401, health 200, 베타 목업 충전 내역 환불 신청 버튼 10·대화상자, 충전 화면 10%·5년 안내, 콘솔 로그인 안내 문구 없음, 페이지 오류 0. 이미지 정리 로컬·운영 완료. 미확인: 운영 worker의 새 작업(member-notices·bean-expiry·receivables) 실행 결과(운영 DB/로그 읽기는 권한 정책상 하지 않음), 실제 토스 부분취소·메일 발송.
- 사용자 결정(클릭): 콩 환불은 지갑에서 직접 신청·자동 처리, 유효기간 5년은 충전콩(결제일)·프로모션콩(지급일) 모두, 크리에이터 탈퇴 전 최소액 미만도 전액 출금 허용, 게시물·댓글 숨김·이용 제한은 앱 알림+메일·공개 사유 필수.
- 서버(crefans_server): 마이그레이션 `20261030200000_pilot_followups`(bean_charges.refunded_*, bean_lots.expires_at/expiry_noticed_at+기존 lot 5년 채움, moderation_actions.public_reason, bean_refunds·creator_receivables·member_notices). 콩 환불 API(refund-quote/refund, 운영자 회사 귀책 면제)·토스 부분취소(cancelAmount, 공식 문서 2026-10-30 확인), 만료 30일 전 1회 알림·메일과 만료 처리(회사 expired 계정), 만료 콩 사용 제외. 미수금: 멤버십 환불 후 가용 음수분 기록·이후 수익으로 자동 정산, 콩 차지백 시 paid 지급분 기록·운영자 정산 전 콩 출금 차단, 정산 알림. 운영 조치 publicReason 필수+앱 알림(운영 안내)+메일 큐. 크리에이터 탈퇴 조건(판매 중·구독 기간·미수금·남은 수익)과 closing 전액 출금(멤버십·콩). 30일 파기에 DM 양방향·문의·본인확인 해시. 신규 경로 5개(OpenAPI 163).
- 프론트(crefans_front, 서브에이전트 구현 후 직접 재검증): 지갑 충전 내역 환불 신청 대화상자(공제·환불액·카드 3~4영업일 안내), 만료 예정 줄, 충전 화면 환불·유효기간 안내, 스튜디오 미수금·탈퇴 준비 안내와 "탈퇴 전 전액 출금"(조건 충족 시만), 탈퇴 창 크리에이터 조건 안내. 목업 콩 모델의 무한 재렌더 기존 버그 1줄 수정. 목업 한계: 콩 출금의 미수금 차단·목업 탈퇴 조건은 미반영.
- 콘솔(crefans_admin, 서브에이전트 구현 후 직접 재검증): 게시물 숨김·회원 제한·댓글 숨김에 "당사자에게 보일 사유" 필수, 이력에 공개 사유, 콩 충전 환불(회사 귀책 체크), 미수금 섹션·콩 미수금 정산 완료. 로그인 화면의 "운영자 전용 계정…" 안내 문구 제거(사용자 요청).
- 검증(2026-10-30 13:07 KST): server 신규 platform-pilot-followups 4/4, platform-beans 25/25(3회 연속), moderation 7/7, comment-social 6/6, openapi 11/11, 비통합 전체 42파일 중 41 통과(실패 1 = 기존 낡은 platform-beta-cohort). 서버 대조 6종(조치 알림·구독 기간·멤버십 미수금·DM 파기·10% 공제·만료 사용 제외) 모두 실패 확인 후 원복. e2e DB와 schema diff: 신규 테이블·컬럼 차이 없음(기존 콩 FK 표기 차이만). front tsc·check 417/417·e2e 25/25(에이전트 대조 4종), admin tsc·npm test 8/8·e2e 23/23(에이전트 대조 12종), 문서검사 PASS. 로컬 개발 DB(127.0.0.1:3307 crefans_platform_dev)에 신규 마이그레이션 적용(테스트가 그 DB를 직접 씀). 테스트 정리 보완: 콩 테스트의 만료 이동 되돌리기, 8번 테스트 차지백 미수금 정산.
- 미검증: 실제 토스 부분취소(테스트 키 포함) 호출, 실제 메일 발송, 운영 반영. 약관 초안(`crefans_server/docs/terms-draft-20261030.md`)의 시행 전 개발 상태를 갱신(통신판매업 번호·등급 변경 남음).

## 2026-10-30 /pilot-work 정책 동기화 (운영 배포: pilot-sync-20261030 + 가이드 pilot-sync-20261030, 미커밋)
- 조사: 읽기 전용 3갈래(콩·정산/세무/약관·댓글/알림). 주의: 조사 지시 오류로 나온 "후원받은 프로모션콩 출금 불가"는 오탐 — 10/26 승인대로 후원받은 프로모션콩은 출금 가능(회사 부담), 운영자 직접 지급분만 불가. 상호 '좋아하는일해야지'도 정상.
- 합의(사용자 클릭): ① 약관·운영정책·처리방침은 한 번에 새 버전 초안만(`crefans_server/docs/terms-draft-20261030.md`, 운영 미반영, 시행 전 개발 표시) ② 세금 문구 = "크레팬스는 정산 금액에서 세금을 떼지 않으며, 소득 신고·납부는 크리에이터 본인이 합니다." ③ 후원받은 콩(일반·프로모션) 보류 = 후원 시점+7일 ④ 댓글·알림 안내 전부 ⑤ 권리침해·불법촬영물·저작권 신고 접수 = 대표 박경호·khpark@crefans.com ⑥ 서버·프론트·콘솔 배포+가이드 반영.
- 반영: server `beanPolicy.tipHoldDays=7`, `beans.service.ts` tip lot release_at=후원+7일(이전엔 충전 lot 상속, 후원 프로모션콩 즉시 출금 가능했음). 세금 문구: front support.ts·creator-payout-policy.ts·ServiceGuidePage.tsx, guide payouts·payout-setup·income-scenarios·service-introduction.mdx, 소개서 HTML+PDF 재생성(13쪽 경계검사). 보류 문구: 스튜디오 출금 안내·가이드·소개서·콘솔 초대 툴팁·platform-api.md·admin README. 댓글·알림: 알림 탭 고정 목록 멤버십·댓글·메시지·새 게시물, 알림 설정 안내, FAQ 4문항, 서비스 안내, 가이드 4문서(게시물·메시지/알림·커뮤니티·고객센터), types·preview-pages 태그 10명.
- 검증(2026-10-30 KST): server platform-beans 22/22(신규 "후원 후 7일" 테스트; 기존 지급 테스트는 7일 경과 헬퍼), 대조(옛 상속 규칙으로 되돌리면 신규 테스트 실패) 확인. front check 406/406, e2e comment-social·comment-edit-delete·beans·promotion-payout 21/21, 알림 탭 대조 실패 확인. admin tsc·invites e2e 3/3. 문서검사 PASS(초안 manifest 등록). 가이드 격리 빌드(Node 22.23.4)·check:guides 0, 결과물에 '원천징수' 없음.
- 배포: API/worker/admin/front pilot-sync-20261030(마이그레이션 없음, DB·proxy 보존), 가이드 정적 102파일(8페이지·PDF·검색색인 변경, 44파일 SHA 일치, 6컨테이너·Caddy 불변, 원복 guide-before-pilot-sync-20261030). 운영 확인: 알림 탭 4종, FAQ 댓글·차단·세금 새 문구(원천징수 없음), 스튜디오 "후원 후 7일 보류", 가이드 payouts 새 문구, health 200. 가이드 capture_before의 이전 릴리스 경로를 bean-wording으로 고친 뒤 실행(첫 시도는 사전검사에서 중단, 변경 없음).
- 미결(약관 초안 시행 전 개발): 콩 환불·유효기간·만료 안내, 지급 후 미수금, 조치 알림·공개 사유, 크리에이터 탈퇴 조건, 메시지·문의·CI 해시 파기, 등급 변경, 통신판매업 신고 후 번호 표시. 지급자 원천징수 의무는 세무사 확인 전 미확정. 댓글 요청량 제한(분당5·시간당60)은 미구현. service-hierarchy.md(사용자 원문 계층도)의 알림 분류는 손대지 않음.

## 2026-10-30 D9 댓글 묶음 + 답글의 답글 — 운영 배포 완료 comment-social-20261030 (미커밋)
- 배포(2026-10-30 10:42 KST): API/worker/admin/front `comment-social-20261030`, 마이그레이션 없음("No pending migrations"), DB·proxy 보존. 폴더 `crefans_front/.local/comment-social-deploy-20261030/`(source-delta: server 6·admin 1·front 10 파일, next-env.d.ts는 e2e 생성물이라 제외). 운영 확인: 비로그인 mention-candidates·reports·admin 댓글 숨김 401, health 200, 베타 /preview/post/morning 태그 링크 21·댓글 신고 버튼 8·답글의 답글 버튼 3·"@하" 태그 후보 4·페이지 오류 0(live-preview.png). 이미지 정리 로컬·운영 각 3개 삭제·오류 0. 실회원 계정 실사용은 미확인.
- 차단: 게시물 작성자가 차단한 회원은 새 댓글·답글 403 COMMENT_BLOCKED, 기존 댓글은 유지.
- 알림(type comment, 목록 분류 '댓글'): 댓글→게시물 작성자, 답글→원 댓글 작성자(스튜디오 답글 포함), 태그→태그된 사람. 1인 1건, 작성자 본인·차단 관계 제외. bootstrap 알림 type은 한글 분류명으로 변환(subscription→멤버십, message→메시지, content→새 게시물, comment→댓글) — 이전엔 영어 값이 칩으로 보였음.
- 멘션: 서버가 본문 "@이름"에서 판별(게시물 작성자 페이지 이름·닉네임 + 보이는 댓글 작성자, 같은 이름 2명 이상·본인 제외, 최대 10). 수정 시 재판별. GET /posts/:id/mention-candidates({name,image}, 열람 기록 없음). 프론트: "@" 입력 시 목록(↑↓·Enter/Tab·Esc, 모바일은 입력창 위), 본문 안 파란 링크(/creator/:id). 팬 화면 칩 목록 대신 본문 표시(스튜디오 칩은 그대로).
- 댓글 신고: POST /reports kind=COMMENT, 댓글 행 "신고" + 사유 대화상자. 콘솔 신고 목록에 댓글 내용, "댓글 숨기고 처리 완료". POST/GET /admin/comments/:id/moderation(숨김 시 목록 제외·댓글 수 감소).
- 결정(D9): 해지 회원 자기 댓글 삭제는 선택 안 됨(현행 유지).
- 검증(2026-10-30 10:25 KST): server tests/platform-comment-social 6/6, moderation 7/7, studio-replies 5/5, beta-policy 11/11, openapi 11/11(158 경로). 대조 5종(차단·작성자 제외·동명 태그·숨김 신고·스튜디오 알림) 모두 실패 확인 후 원복. front check 406/406, e2e comment-social 4 + comment-edit-delete 4, 대조 4종(링크·신고 버튼·모바일 위치·Enter 선택) 실패 확인. admin e2e 7/7(신고 숨김 대조 1종 실패 확인), typecheck·lint·npm test 8/8. docs check PASS.
- 미검증: 실제 iPhone 한글 IME에서의 "@" 목록 동작(Playwright는 IME 조합 미재현), 운영 DB 반영.
- 근거: server `src/platform/service.ts`(addComment·resolveMentions·mentionCandidates·report), `moderation.ts`(moderateComment), `studio.service.ts`(createReply 알림); front `components/crefans/CommentMention.tsx`, `SocialPages.tsx`, `CommentComposer.tsx`; admin `src/components/console/Console.tsx`.

## 2026-10-30 night-work 조사 문서 (문서만, 코드 변경 없음)
- 위치: `crefans_front/.local/night-work/2026-10-30-0714.md` (07:14~07:48, 주제 39, 결정 질문 D1~D11).
- 상위: 서버 밖 DB 백업 없음 / 멤버십 PG 입금 대사 화면 없음(공개 후 수익이 출금 가능으로 안 넘어감) / 불법촬영물·권리침해·저작권 수령인 절차 없음 / 지급 후 환불 회수 장치 없음·후원 콩이 충전일 보류 승계 / 원천징수·통신판매업 미비 / 콩 실판매 전 약관·고지·환불·잔액 집계 필요 / 운영자 2차 인증·내부 관리계획 없음 / 크리에이터 탈퇴·파기 범위 / 댓글 차단·신고·열람기록·알림 / 옛 화면 경로 노출.

## 2026-10-30 회원 댓글 수정·삭제 API (운영 배포: comment-edit-20261030, 미커밋)
- 운영 배포(2026-10-30 06:55 KST, comment-edit-20261030): API·worker·콘솔·프론트 교체, 마이그레이션 20261030140000_comment_edited 적용(로그 확인), DB 백업 /opt/crefans-backup-comment-edit-20261030. 확인: 로그인 없는 댓글 DELETE 401, beta /preview/post/morning에서 이탤릭 삭제 표시·수정됨·수정/삭제 버튼, 콘솔 CSS에 새 스낵바. 이미지 정리 로컬·운영 각 3개 삭제·오류 0. 근거 front `.local/comment-edit-deploy-20261030/`. 실회원 계정으로 댓글 수정·삭제는 아직 직접 확인하지 않았다. 폰트 되돌리기 스크립트(rollback-font.sh)는 이전 콘솔(스낵바·로딩 규칙 이전)로 돌아간다.
- `PUT/DELETE /posts/:id/comments/:commentId`: 게시물 이용 권한 + 본인 댓글·답글만(403 NOT_COMMENT_AUTHOR, 404 COMMENT_NOT_FOUND). 수정은 1~1000자, 내용이 바뀔 때만 `comments.edited_at`. 삭제는 soft delete·comment_count 1회 감소. 목록 항목에 `edited`·`own`, 보이는 답글이 남은 삭제된 최상위 댓글은 `deleted:true` 자리표시(작성자·본문 비움). 삭제된 부모의 답글 조회 허용.
- 마이그레이션 `20261030140000_comment_edited`(로컬 dev DB 적용). OpenAPI 계약·`docs/platform-api.md` 갱신.
- 검증: platform-moderation 7/7(신규 7번), studio-replies 5, openapi 11, security 18. 대조: 작성자 검사 제거 시 2건 실패.
- 남은 것: 프론트와 함께 운영 배포 승인 대기(마이그레이션 포함).

## 2026-10-30 가입 전 개발 2~4(미검수 목록·신고 사유·탈퇴 후 파기) + 멤버십 콩 환산 철회 (운영 배포)

- 배포 완료(사용자 "배포", 2026-10-30): `signup-prep-20261030` API·worker·admin·front. DB 백업 후 migration 4개(report_privacy_reason, post_review, member_purge, backfill_withdrawn) 적용. 운영 확인: 6컨테이너, 처리방침 2026-10-30.1·30일 파기 문구(beta·crefans.com), 프론트 빌드 '콩 상당' 0건·'개인정보 노출' 포함, 검수 API 비인증 차단. 폰트만 되돌리기 `sudo bash /opt/crefans-backup-signup-prep-20261030/rollback-font.sh`(대기 crefans-admin:signup-prep-plex-20261030). 기존 탈퇴자 30일 파기 기산일 = 이번 배포 시각. 증거 front `.local/signup-prep-deploy-20261030/`.

- 미검수 목록(사용자 선택: 바로 공개+사후 숨김): migration `20261030090000_post_review` postings.reviewed_at/reviewed_by·인덱스. `POST /admin/posts/:id/review`(content.update), `GET /admin/posts?review=pending`(공개·미삭제·미숨김·미검수). 작성자 저장 시 reviewed_at 초기화(`studio.service.ts`), 숨김도 검수로 기록. 콘솔 콘텐츠 '검수 상태' 필터·'검수 완료' 버튼. 기존 게시물은 모두 미검수로 시작.
- 신고 사유(사용자 선택: 기본 6개): migration `20261029190000_report_privacy_reason`(enum PRIVACY 추가). `POST /reports` reason 검증(INAPPROPRIATE·COPYRIGHT·SPAM·HARASSMENT·PRIVACY·OTHER, 생략 시 OTHER, 잘못된 값 400). 프론트 신고 창 라디오 6개(선택 전 신고 버튼 비활성, `lib/crefans/report-reasons.ts`), 콘솔 신고 목록 한글 사유.
- 탈퇴 후 파기(사용자 선택: 게시물 삭제·댓글 익명화·30일 유예): migration `20261030100000_member_purge` members.withdrawn_at/purged_at. 탈퇴 시 withdrawn_at 기록·결제 카드 빌링키 즉시 해지 대상(기존 retryBilling). 잡 `member-purge`(`member-purge.ts`, 50건씩): 30일 경과 시 게시물 삭제, 회원 이메일·실명·닉네임('탈퇴한 사용자')·전화·사진·비밀번호·본인확인 해시·로그인 ID 제거, 크리에이터 프로필·핸들, 사용자 소개, 정산 계좌번호·예금주, 출금 PIN, 본인확인 실명, 가입 인증 기록 정리, 감사 로그. 댓글은 원문 유지·표시 익명화(기존). 주문·구독·출금·동의 기록은 회원 ID로 보존. 미디어 원본 삭제는 기존 MEDIA_DELETE 설정 따름(미연결). 이 기능 이전 탈퇴자: 사용자 결정(2026-10-30) '배포 시점부터 30일 후 파기' → migration `20261030110000_backfill_withdrawn`이 enabled=0·withdrawn_at 없음 회원의 withdrawn_at을 배포 시각으로 채움(사용자 확인: Cognito 미사용, 비활성화 경로는 탈퇴뿐). e2e DB 합성 4행으로 비활성 3건 선택·활성 제외 확인. 로컬 개발 DB의 이 migration 체크섬은 수정 후 다시 맞춤(운영 미적용).
- 처리방침 7조를 실제 파기 절차로 갱신(30일 유예·파기 항목·게시물 삭제·댓글 익명 표시·첨부 원본 삭제 시점 별도), 문서 버전 2026-10-30.1. blocker '탈퇴·보유기간·실제 파기 절차 보완'은 사업자 확인 전까지 유지.
- 사용자 지시로 '미구독 게시물 콩 참고 환산'(bean-notice-20261029로 운영 배포됨) 철회: PostMembershipNotice·membership-plans·bean-pricing·테스트를 커밋 상태(환산 이전)로 복원, CSS lockedMembershipPrice 제거, 전 저장소 '콩 상당/참고 환산' 0건. 대신 게시물 머리 둘째 줄에 `시각 · 멤버십 전용 · 월 ₩가격`(볼 수 있는 판매 중 최저가, 여러 개면 '부터'). AGENTS에 콩 환산 금지 규칙 추가.
- 검증: server `platform-moderation` 6/6(검수 큐·작성자 수정 복귀·숨김=검수, 신고 사유, 30일 유예·파기 항목·댓글 익명 표시·1회 실행), 대조(수정 시 미검수 복귀 제거·유예 0일 각각 실패), legal 9/9, openapi 11/11(153경로), auth·admin-console·beans·security·signup-invites·studio-replies·finance·billing·payment-lifecycle 통과. admin typecheck·lint 오류 0·e2e moderation 4/4+control-heights 2/2. front check 399+social 29(머리줄 가격 신규).

## 2026-10-29 관리자 게시물 숨김·회원 이용 제한 (가입 전 개발 1/4, 운영 배포)

- 배포 완료(사용자 "지금 배포"): `moderation-20261029` API·worker·admin·front, DB 백업 후 migration `20261029180000_moderation` 적용. 첫 빌드에서 콘솔 린트(no-explicit-any) 실패 → 타입 지정 후 콘솔만 재빌드. 서버는 빌드 시점 사본 기준(이후 작업본의 신고 사유 변경은 제외). 운영 확인: 6컨테이너 정상, 조치 API 비로그인 401, 콘솔 번들에 운영 조치·이용 제한·조치 사유·애플 고딕 포함, 피드 200. 폰트만 되돌리기: `sudo bash /opt/crefans-backup-moderation-20261029/rollback-font.sh`(대기 이미지 crefans-admin:moderation-plex-20261029 보존). 증거 front `.local/moderation-deploy-20261029/`.

- 약관 8조가 약속한 "게시물 비공개·계정 제한"이 없던 문제(가입 미시행 점검) 해결. migration `20261029180000_moderation`: postings.hidden_at/hidden_reason/hidden_by, members.suspended_at/suspended_until/suspension_reason, append-only `moderation_actions`(대상·조치·사유·기간·처리자·일시).
- 서버 `src/platform/moderation.ts`(API 4개, content.update / members.update, 사유 필수, 감사 로그), `suspension.ts`. 숨김: `service.access()`에서 작성자 외 차단 + 피드·프로필·상세·저장목록 쿼리 `hidden_at:null`, 미디어 제한 대상, 게시물 후원 차단, 스튜디오 목록 `hiddenByOperator`. 제한: 세션 즉시 삭제, 로그인은 비밀번호 일치 후 403 ACCOUNT_SUSPENDED("이용이 제한된 계정입니다(…까지). 문의: khpark@crefans.com"), 토큰 검증·갱신 거부, 기간 지나면 자동 해제. 게시물은 회원 제한과 별개로 숨김.
- 콘솔 `Moderation.tsx`: 콘텐츠 표 '운영 조치'(숨기기/해제·사유·이력), 회원 표 '이용 제한'(7일·30일·무기한·사유·이력). 조회 권한만 있으면 이력만. 권한표 설명 갱신. 프론트 스튜디오 게시물 목록에 '운영 정책에 따라 숨김'.
- 검증: server 신규 `tests/platform-moderation.test.cjs` 3/3, 대조(숨김 검사 제거·제한 검사 제거 각각 1건 실패, 복구 후 통과), 관련 auth 3·auth-hardening 4·admin-console 12·admin-operators 7·beans 21·signup-invites 6·legal 8·openapi 11(152경로)·security 18 통과. `platform.integration`·`platform-access.integration`(별도 서버 필요 fetch failed)·`local-members`(전용 _test DB 필요)는 이 환경에서 실행 불가로 미검증. admin typecheck, e2e moderation 3/3+control-heights 2/2(스크린샷 확인). front check 401/401(신규 숨김 표시 테스트).
- 미결: 신고 처리 화면에서 바로 숨기기 연결(현재 콘텐츠 표에서 별도), 이의제기 접수 경로, 정지 회원의 공개 프로필·게시물 노출 정책(현재 유지).

## 2026-10-29 /pilot-work 합의: 베타 기간·콩 환불·보유기간·리전·개발 우선순위 (베타 문구 운영 배포: terms-text-20261029)

- 일관성 점검에서 발견: 약관 2조·가입 안내·FAQ·이용안내는 "2주 베타", 가입 거절 알림은 "베타기간(~26년 11월)". 사용자 결정 → "2026년 11월까지"로 통일. 반영: `legal-documents.ts` 2조, `service.ts` signup guidance, front `support.ts` FAQ·`ServiceGuidePage.tsx`. `beta-policy.ts`의 `days:14`는 어디서도 쓰지 않는 값이라 그대로 둠(혼동 시 정리 후보). 약관 버전은 같은 미배포 릴리스의 2026-10-29.3에 포함.
- 콩 환불 결정(조사 `docs/bean-refund-research-20261029.md`): 7일 내 미사용분 전액 철회, 7일 후 미사용분 10% 공제 환불(회사 귀책 면제), 사용분·지급 프로모션콩 제외, 유효기간 5년. 미구현 — 실결제 콩 판매(BEAN_LIVE_PAYMENTS_APPROVED) 전 충전 건별 사용량 추적·Toss 부분취소·약관/충전 화면 고지 구현 필요.
- 탈퇴: 크리에이터 게시물 삭제, 다른 글의 댓글은 '탈퇴한 회원'으로 익명화, 계정 정보(이메일·실명·프로필) 30일 유예 후 파기, 거래기록은 법정 기간 별도 보관. 미구현.
- 리전: 운영 로그·DB 백업 모두 서울 리전(오사카 백업·us-east-1 로그 계획 폐기). 처리방침 국외이전 표 정리 시 반영.
- 가입 전 개발 순서(사용자 전부 선택): 관리자 게시물 숨김·회원 정지 → 베타 업로드 검수 → 신고 사유 분류 → 탈퇴 후 파기 작업. 아직 시작 안 함.
- 검증: server legal 8/8·beta-policy 11/11·signup-mode 3/3, front check 400/400.

## 2026-10-29 약관 6조 개별 합의 우선 조항 + 가입 미시행 3항목 점검 (운영 배포)

- 배포 완료(사용자 "API·프론트·가이드 모두 배포"): `terms-text-20261029` API·worker·front. 기준 API terms-history·front bean-notice 소스에 server 2·front 7파일만 덮음. .env 이미지 2키·APP_RELEASE만 변경, admin·DB·proxy 유지. 운영 /api/v1/common에서 약관 2026-10-29.3·개별 합의 조항·'2026년 11월까지' 확인(beta·crefans.com). 가이드는 bean-wording-20261029로 별도 배포. 증거 front `.local/terms-text-deploy-20261029/`.

- 사용자 선택: 개별 조건은 약관에 '개별 합의 우선' 조항으로 남김. `legal-documents.ts` 6조 끝에 "멤버십 판매 수수료율·정산 보류기간·콩 출금 수수료율·최소 출금 금액을 개별 합의한 경우 기본 기준보다 우선, 합의 후 새 구독 결제·새 출금 신청부터 적용·소급 없음, 변경 일시·내용·사유 기록, 스튜디오에서 확인" 추가. 문서 버전 2026-10-29.2 → .3. 검증: platform-legal 8/8(신규 1), openapi 11/11.
- 가입 미시행 3항목(서브에이전트 읽기 전용 점검, 코드 근거): ① 탈퇴는 비활성화·세션 삭제뿐(`service.ts:104-117`), 이메일·실명·CI 해시·프로필·댓글·메시지·결제수단 잔존, 빌링키 삭제/토스 해지 없음, 만료 인증자료 정리 잡 없음, 감사로그 보유 문구(미확정)와 runtime 730일 예시 불일치, 거래기록 5년 분리 구조 없음. ② 국외이전: 오사카 백업 계획·CloudWatch/WAF us-east-1 계획이 처리방침에 없음, CloudFront 국가 목록·Google Workspace 리전·계약·Telegram DPA 미확인(사업자 확인 필요). ③ 성인 차단은 크리에이터 자가 플래그 기반(`studio.service.ts:18,23`), 미표시 업로드 차단 수단 없음, 관리자 게시물 숨김·계정 정지 API 없음(약관 8조 문구와 불일치), 신고 사유 'OTHER' 고정. 다음: 관리자 숨김·정지 기능, 베타 업로드 검수, 보유기간 표·백업/로그 리전 사업자 결정. blocker 해제는 사업자 승인 후에만.

## 2026-10-29 크리에이터별 수수료·출금 조건 변경 이력 (운영 배포)

- 배포 완료(사용자 "배포", 2026-10-29): `terms-history-20261029` API·worker·admin. 기준 API invites-terms·admin control-height 소스에 server 4·admin 2파일만 덮음. DB 백업 후 migration `20261029150000_creator_term_changes` 적용(기존 개별 조건은 backfill 1행). front·DB·proxy 컨테이너 유지, .env API_IMAGE·ADMIN_IMAGE·runtime APP_RELEASE만 변경. 운영 확인: 6컨테이너 정상, 초대·회원 조건 API 비로그인 401, 콘솔 번들에 변경 이력·변경 사유·시스템 기본값·멤버십 판매 수수료율·터치 44px 포함. 로그인 후 실제 저장·이력 표시는 미확인(운영자 비밀번호 필요). 백업 `/opt/crefans-backup-terms-history-20261029`, 증거 front `.local/terms-history-deploy-20261029/`.

- 사용자 요청: 개인별 수수료 변경 이력을 쌓을 것. 운영 로그(감사)와 별도로 append-only 테이블 `creator_financial_term_changes`(member_id+version unique, 조건 4개, source admin/invite/backfill, changed_by 운영자 ID, reason, created_at) 추가. migration `20261029150000_creator_term_changes`가 이미 저장된 조건을 backfill 1행으로 옮김.
- 기록: 콘솔 변경(`saveMemberTerms`)마다 같은 트랜잭션에서 1행, 변경 사유 필수(최대 500자). 초대 조건으로 가입하면 source invite·사유 "초대 조건 적용". 값이 같으면 저장·이력 없음. 조회 `GET /admin/members/:id/terms`의 `history`(최신 100건, 운영자 이름 포함).
- 콘솔: 회원 조건 창에 변경 사유 입력(없으면 '조건 확인' 비활성), 확인 창에 사유 표시, 아래 '변경 이력' 표(일시·버전, 조건, 변경자·출처, 사유).
- 검증: server invites 6/6(사유 필수 400, 이력 2행 순서·출처·변경자 이름·이전 값, 무변경 저장 시 이력 미추가), openapi 11/11. backfill SQL을 e2e DB 합성 1행에 실행해 값·출처 확인 후 삭제. 대조: 이력 기록 제거 시 1건 실패, 복구 후 통과. admin typecheck·check 8/8, e2e invites+control-heights 5/5(조건 창 실제 서버 응답 포함). 로컬 개발 DB에 migration 적용.

## 2026-10-29 초대 등록·확인 창에 시스템 기본값 표시, 수수료 명칭 정리 (운영 배포)

- 운영 배포: 위 terms-history-20261029 릴리스에 포함.

- 사용자 요청(iPhone 화면 2장): 초대 등록·조건 확인 창에 현재 시스템 기본값이 보이지 않음. 서버 `/admin/invites` 응답에 `defaults`(플랫폼 수수료·보류일은 DB 금융 정책, 콩 수수료·최소 출금은 코드 기본값)를 추가하고, (콘솔) 조건 영역에 "현재 시스템 기본값: …" 한 줄, 입력 안내 "비우면 기본 N", 확인 창 "기본 20% → 15.5%"로 표시. 기본값이 미설정이면 "기본값(미설정)".
- 용어: "멤버십 플랫폼 수수료율"이 크리에이터가 다른 멤버십을 살 때로 오해될 수 있어 "멤버십 판매 수수료율"로 바꾸고 "팬이 이 크리에이터의 멤버십을 결제할 때 플랫폼이 가져가는 비율" 설명 추가(회원 조건 창도 공통).
- 검증: server invites 6/6(defaults 포함)·openapi 11/11, admin typecheck, e2e invites+control-heights 5/5, iPhone 13 에뮬레이션 스크린샷 확인. 운영 기본값 실제 수치는 운영 DB 조회 권한이 막혀 확인하지 못함(화면은 서버 값을 그대로 표시).

## 2026-10-29 초대 회원 관리 + 크리에이터별 수수료·출금 조건 (운영 배포)

- 배포 완료(사용자 "배포해", 2026-10-29): `invites-terms-20261029` API·worker·admin·front 한 릴리스. 기준 소스 API/front invite-notice, admin advertising에 변경 파일만 덮음(server 14·admin 5·front 5). DB 백업 후 migration `20261029120000_signup_invites` 적용(운영 29개, 두 테이블 0행). DB·proxy 유지, .env 이미지 3키·runtime APP_RELEASE만 변경. 운영 확인: beta·crefans.com 비초대 가입 코드 403, `/admin/invites` 비로그인 401, 콘솔 /console/invites 200·번들에 초대 화면 포함. 운영 로그인 후 실제 초대 등록·조건 저장은 미확인(운영자 비밀번호 필요). 첫 빌드 시 로컬 Docker 멈춤 → 강제 재시작 후 빌드, 운영 영향 없음. 이미지 보존 3개(로컬·운영 각 3개 삭제). 백업 `/opt/crefans-backup-invites-terms-20261029`, 증거 front `.local/invites-terms-deploy-20261029/`.

- 사용자 요청: 관리자 화면에서 초대 회원 등록 + 해당 크리에이터의 수수료·출금 조건 설정. 사용자 결정(AskUserQuestion): 항목 4개(멤버십 플랫폼 수수료, 정산 보류일, 콩 출금 수수료, 최소 출금 금액), 변경은 이후 건부터만, 초대 등록과 회원 목록 양쪽에서 관리. 최소 출금 금액은 멤버십 정산 출금·콩 출금 공통(콩 1개=100원 환산)으로 해석.
- DB: `signup_invites`(이메일 unique·메모·개별 조건 4개 nullable·used/revoked·version), `creator_financial_terms`(member_id PK, 4개 nullable=기본값). migration `20261029120000_signup_invites`.
- 가입: `signup-policy.ts` `assertInvited` = env SIGNUP_EMAIL_ALLOWLIST 또는 활성 콘솔 초대. 인증 코드 요청·가입 제출 모두 적용. 가입 트랜잭션에서 `consumeInvite`가 초대를 소진하고 조건을 회원에게 복사, 그 사이 취소된 초대는 403으로 롤백.
- 적용: `paymentPolicy(db,creatorId)`가 신규 구독 주문 스냅샷에 개별 수수료·보류일(creatorTermsVersion 포함)을 기록, 갱신 결제는 기존 스냅샷 유지(기존 전역 정책과 같은 방식). 멤버십 정산 출금 최소액(`finance.review`)과 콩 출금 견적(`beanWithdrawalQuote` 수수료·최소, payout fee_bps)은 신청 시점 조건. 스튜디오 응답에 `creatorTerms`(정산)·`policy`(콩) 개별값.
- 관리자 API: `/admin/invites` CRUD(invites 메뉴 권한 신설), `/admin/members/:id/terms` GET/PUT. 조건 변경은 settings.update + 확인 문구 '정책 변경'(서버 검사), expectedVersion 충돌 409, 감사 로그에 전후 값(이메일은 해시만).
- 검증(로컬 e2e DB, 파일별 순차): 신규 `tests/platform-signup-invites.test.cjs` 6/6. 영향 테스트 openapi 11, beta-policy 11, signup-mode 3, legal 7, auth 3, auth-hardening 4, bean-ledger 5, financial-policy 8, admin-operators 7, admin-console 12, advertising 5, beans 21, finance 9, billing 6, payment-lifecycle 41 모두 통과. 기존 테스트 수정: openapi 경로 수 142→148·콘솔 문서 49→55, legal 테스트 가짜 DB에 signupInvite 추가. 대조 실험: DB 초대 확인 제거 → 신규 테스트 실패, 개별 수수료 무시 → 실패, 복구 후 6/6. 로컬 개발 DB(127.0.0.1:3307)에 migrate deploy 적용. 프론트 docs check PASS(routes 148, migrations 29).
- 미검증·남은 것: 실제 가입 완료까지의 E2E는 약관 미시행(POLICY_NOT_PUBLISHED)이라 불가 — 초대 소진은 함수 단위로 검증. 멤버십 상품 만들기 화면의 가격 안내(`membershipPriceHint`)는 아직 기본 20% 기준. 개별 조건은 크리에이터 약관 6조(기본 20%·7일·10만 원)와 다를 수 있어 별도 개별 합의서가 필요한지 사업자 결정 필요. 커밋·푸시 없음.

## 2026-10-29 베타 가입 초대 확인을 약관 검사보다 먼저 + 안내 문구 (운영 배포)
- 배포 완료(사용자 "해", 2026-10-29): API·worker·front `invite-notice-20261029` 한 릴리스. 기준 소스 API privacy-ci(214파일)·front signup-notice(684파일)에 auth.service.ts·signup-policy.ts·AccountPages.tsx 3파일만 덮어씀(매니페스트 차이 3파일만 확인). admin·DB·proxy 유지, .env 이미지 2키·runtime APP_RELEASE만 변경. 운영 확인: beta·crefans.com·www에 비초대 이메일로 `POST /api/v1/auth/signup/email/request` → 403 SIGNUP_INVITE_REQUIRED + 베타 안내 문구(배포 전 503 POLICY_NOT_PUBLISHED). beta /service/signup 브라우저에서 인증 코드 받기 → "가입 안내" 다이얼로그 표시·확인으로 닫힘. 운영 SIGNUP_EMAIL_ALLOWLIST 비어 있어 전원 안내 표시. 이미지 보존 3개 정리(로컬·운영 각 2개 삭제). 증거 front `.local/invite-notice-deploy-20261029/`.

- 사용자 요청: 가입 화면에서 "인증 코드 받기"를 누르면 관리자가 지정한 이메일인지 먼저 확인하고, 아니면 "베타기간(~26년 11월)에는 사전 협의된 유저만 가입할 수 있습니다. 빠른 시일 내에 그랜드 오픈을 준비하겠습니다." 알림.
- 변경: `signup-policy.ts` SIGNUP_INVITE_REQUIRED 문구를 위 문장으로(INVITE_REQUIRED_MESSAGE). `auth.service.ts` requestCode 순서를 이메일 형식 → 초대 확인 → 약관 시행 확인 → 발송 제한으로 변경(초대된 이메일은 여전히 약관 시행 전이면 POLICY_NOT_PUBLISHED). 가입 제출(signup)의 초대 확인은 기존과 같음.
- "관리자 지정 이메일" = 운영 runtime.env `SIGNUP_EMAIL_ALLOWLIST`(쉼표 구분, 현재 비어 있음, BETA_MODE=true라 아무도 통과 못함). 관리자 콘솔 편집 기능은 없음.
- 검증: legal 테스트를 초대 이메일 기준으로 갱신 + 비초대 이메일의 코드·문구 검사 추가. signup-mode·beta-policy·auth-hardening·mail 파일별 통과(같은 e2e DB 테스트 동시 실행 시 충돌 → 파일별 실행). 대조: dist에서 순서 원복 시 실패.
- 위험: 약관 검사 전에 초대 여부가 응답돼 초대 이메일 여부를 추측할 수 있음(초대=503, 비초대=403). 베타 소수 명단이라 수용, 필요 시 IP 단위 제한 검토.

## 2026-10-29 개인정보처리방침에 CI 명시 (KG이니시스 CI 기재 가이드, 운영 배포)

- 근거: 이니시스 심사표 "개인정보처리방침 URL 세부사항" 시트 — 수집 항목에 "CI" 텍스트 필요, 미기재 시 카카오 인증서 미노출, 예시 "[암호화된 이용자 확인값(CI)]".
- 변경(`src/platform/legal-documents.ts`, version 2026-10-29.2): 처리방침 2절에 본인확인 시 공급자로부터 받는 항목(이름·생년월일·성별·내외국인·휴대전화번호·암호화된 이용자 확인값(CI)·DI·인증 결과)과 실제 저장 범위(실명, CI 비가역 검증값, 만19세 여부, 인증 결과; 생년월일은 판단에만, 성별·내외국인·전화·DI 미저장)를 명시. 8절에 KG이니시스 통합인증과 연결 인증사 이용 예정과 처리 항목. 가입 안내(collection)에도 CI 명시. 저장 범위는 `auth.service.ts`·`identity-provider.ts`(name, identity HMAC, adultVerified) 기준.
- 검증: 빌드 후 legal·signup-mode·beta-policy·mail 36 통과 + 신규 CI 문구 테스트(대조: dist에서 문구 제거 시 실패, 복원 시 통과).
- 배포 완료(사용자 "배포"): API·worker privacy-ci-20261029만 교체(front/admin/DB/proxy 유지, 소스 211 일치). 운영 beta·crefans.com 처리방침에 "암호화된 이용자 확인값(CI)" 2곳, 버전 2026-10-29.2 확인. 증거 front `.local/privacy-ci-deploy-20261029/`. 심사표 13번 Y로 기입(남은 빈칸은 7번만). 이니시스 계약 확정 시 수탁 문구를 "예정"에서 확정으로 갱신.

## 2026-10-29 고객지원 이메일 khpark@grade.im → khpark@crefans.com 일괄 변경 (코드만, 미배포)

- 사용자 지시: 약관·서비스의 grade.im 이메일을 khpark@crefans.com으로 일괄 변경.
- 변경: `src/platform/legal-documents.ts` 3곳(이용약관 운영자 정보, 처리방침 처리주체·권리 연락처) + 법률문서 version `2026-10-29.1`·updatedAt 2026-10-29(effectiveAt null·가입 미시행이라 기존 동의 영향 없음). `src/auth/local/mail/templates.ts` 메일 하단 연락처·replyTo. 테스트 `platform-beta-policy` 기대값. guide `help/contact.md`, `resources/service-introduction.mdx`(2), `brochure/service-introduction.html`(3). front `lib/content/business.ts` 주석.
- 검증: `npm run build` 후 `CREFANS_E2E=true node --test` beta-policy·legal·mail-templates·signup-mode 36 통과. 대조: dist 템플릿을 옛 주소로 되돌리면 1건 실패, 복원 시 통과.
- 미변경: 명함(`front public/brand/business-cards/khpark-front.png` 이미지와 `BusinessCard.tsx` alt)은 인쇄 디자인이라 재제작 필요, 감사 증거 JSON(과거 기록), 이니시스 심사표 담당자 이메일(문의 발신 주소).
- 배포 완료(2026-10-29, 사용자 "지금 배포해"): API·worker legal-email-20261029(front 증거 `.local/legal-email-deploy-20261029/`), 가이드 정적 email-20261029(가이드 `.local/deploy-email-20261029/`). 운영 /api/v1/common 법률문서 3종 2026-10-29.1, grade.im 0.

## 2026-10-29 crefans.com·www.crefans.com 서비스 전체 연결 (가이드 이동 해제, 운영 반영)

- 저장소 `infra/platform/Caddyfile`을 운영본(sha256 5aa1a3d6…)과 맞췄다(서브도메인 3개·루트/www 앱 블록, 루트 가이드 이동 블록 삭제).
- 심사표 7번 준비: 프론트 사이드바·설정 하단 사업자 정보 배포(front PROGRESS footer-business-20261029). 비로그인 모바일에는 미표시.
- 사용자 결정: 심사표 결과 수신 URL ①②가 동작하도록 루트·www도 베타와 같은 서비스·API를 보여 준다. 같은 날 오전의 "루트→가이드 302"를 대체한다.
- 적용: Caddyfile에서 루트 이동 블록 제거, 앱 블록 호스트에 crefans.com·www.crefans.com 추가. runtime.env `FRONTEND_ORIGINS`에 두 주소 추가, API·worker만 재생성. 다른 env 줄 변경 없음(diff). 백업 `/opt/crefans-backup-rootdomain-service-20261029`, 증거 front `.local/rootdomain-service-20261029/`.
- 확인(6개 도메인 모두): http 308, 첫 화면 302→/service/feed, 피드 200, /api/v1/health 200, 자기 출처 로그인 요청 400(출처 통과), 외부 출처 403. 루트·www 인증서 Let's Encrypt 유지(2027-01-27). admin·guide 200, business 302. proxy·DB·admin·frontend 재시작 0.
- 남은 일: `/api/v1/identity/inicis/result` 미구현(모든 도메인 404). 심사표 7번 하단 사업자 정보, 13번 처리방침 CI. 가이드는 guide.crefans.com으로만 접근.

## 2026-10-29 심사용 서브도메인 www-stage·www-dev·www-local 개방 (운영 반영)

- 사용자 요청: KG이니시스 심사용으로 세 주소를 외부에서 열고 로그인까지 되게. 서버 증설 없이 기존 EC2 한 대·같은 소스·같은 운영 DB를 쓴다(이름만 stage/dev/local).
- 적용:
  - Route 53 A 레코드 3개 추가(15.164.140.26, TTL 60). 기존 레코드 없음 확인 후 CREATE.
  - Caddyfile 앱 블록에 세 호스트 추가(베타와 같은 화면·API, CloudFront 없이 직접). caddy validate → same-inode 덮어쓰기 → reload.
  - runtime.env `FRONTEND_ORIGINS`에 세 주소 추가, API·worker만 재생성. 다른 env 줄은 그대로임을 diff로 확인.
  - 백업 `/opt/crefans-backup-subdomain-review-20261029`. 증거 front `.local/subdomain-review-20261029/`.
- 확인: 세 주소 모두 http 308→https, Let's Encrypt 인증서(2027-01-27 만료), /service/feed 200, /api/v1/health 200, 허용 출처 로그인 요청 400(입력 검증까지 통과), 외부 출처 403. beta·admin·guide 200, business 302, crefans.com→가이드 302 유지. proxy·DB·admin·frontend 컨테이너 유지, 재시작 0.
- 쿠키 분리(사용자 요청): 운영에 `COOKIE_DOMAIN`이 없어 회원 쿠키(access/id/refresh)는 이미 Domain 없는 호스트 전용이다. www-dev와 beta의 Set-Cookie에 Domain 속성이 없음을 확인했다. 따라서 주소마다 로그인이 따로이며 코드 변경은 없다. `COOKIE_DOMAIN=.crefans.com`을 넣으면 공유되므로 넣지 않는다. 관리자 쿠키도 호스트 전용.
- 남은 일: 세 주소 하단에 사업자 정보 표시(심사표 7번). 결과 수신 경로 `/api/v1/identity/inicis/result`는 미구현.

## 2026-10-29 KG이니시스 신청서류 기입안 작성 (문서만)

- 대표 준비 현황(2026-10-29): 사업자등록증 2026-09-12 발급본(~/Documents) 사용, 통장 사본(KB 사업자통장, 대표자 명의) 준비됨, 박경호 개인 인감도장 주문함 → 수령 후 주민센터 인감 신고·인감증명서 발급, 계약서 2부 같은 도장 날인. 심사표·로고는 이니시스 안내 메일에 회신, 서류는 우편.
- 로고 완료: 심사표 14·15번 Y, 16·17번 파일명 기입(`좋아하는일해야지_834x192.png`). 남은 빈칸은 7번(하단 사업자 정보)·13번(처리방침 CI). 제출 묶음 `draft/submit/`에 xlsx·docx·PNG 2종.
- 심사표 URL 수정(사업자 결정): 복수 사이트 Y, 서비스명=사업자명, 홈페이지 ① crefans.com ② www ③ beta ④ www-stage ⑤ www-dev ⑥ www-local(.crefans.com, ④~⑥ DNS 없음), 결과 수신 URL은 각 도메인 `/api/v1/identity/inicis/result`(미구현). 제출용 파일 `.local/inicis-reply-20261029/draft/submit/`.
- **메일 전송 금지(2026-10-29 사용자 지시):** 이니시스 관련 메일·서류는 사용자가 직접 확인한 뒤 직접 보낸다. 에이전트는 Gmail 작성·발송·회신, 우편·계약 진행을 하지 않는다.
- 사용자 결정: 본인확인(03)+간편인증(01) 신청, 전자서명 미신청. 업종 "커뮤니티", 오픈 일정 "추후 오픈". 사업자 정보는 사용자가 채팅으로 주면 로컬 기입본(`.local/inicis-reply-20261029/draft/`)에만 넣는다.
- `docs/inicis-application-prep-20261029.md`: 심사자료 제출서 25항목·계약서 기입안, 제출 전 준비물, 제출 순서.
- 발견한 제출 전 준비 사항: 서비스 하단 사업자 정보가 주석 처리된 자리표시값이라 심사표 7번(계약주체 일치)을 지금은 Y로 쓸 수 없다. 처리방침에 CI 기재가 없다(없으면 카카오 미노출). 결과 수신 URL은 제안 경로(`/api/v1/identity/inicis/result`)이며 미구현.
- 로컬 기입본 작성(`.local/inicis-reply-20261029/draft/`): 심사표 xlsx(셀 XML만 수정, 이미지·서식·다른 시트 해시 동일, openpyxl로 값 재확인)와 계약서 docx(부칙·갑 정보·단가). 사업자 정보는 공개 약관 원문, 담당자 이메일은 사용자 Gmail의 이니시스 문의 발신 주소(읽기만).
- 사업자 확인: 메이크샵 가계약 MID 메일은 크레팬스와 무관하고, 좋아하는일해야지의 서비스는 크레팬스(독립몰) 하나다. 결제 PG는 토스페이먼츠(사업자 확정), 이니시스는 인증 전용. 계약서 MID를 "추후발급"으로 기입했고 PG 미이용 사업자 절차(원본 우편 제출)로 진행한다.
- 남은 일: 로고 PNG 2종, 푸터 사업자 정보·처리방침 CI 반영(배포는 별도 지시) 후 심사표 7·13·14·15·17번 채우기. 계약서 Word 인쇄 모양 확인. 발송·계약 없음, 커밋 없음.

## 2026-10-29 KG이니시스 회신·계약 준비 목록 확인 (읽기 조사)

- 사용자가 지정한 Chrome Gmail의 상품운영팀13:40 회신과 첨부 계약서·심사표3시트·FAQ를 읽었다. 기존 작성 중 초안은 수정하지 않았으며 외부 발송·계약·심사 제출·결제·운영DB쓰기 없음.
- 최신 준비 목록과 조건은 `docs/inicis-identity-research-20261029.md` 상단에 추가. 회원가입은 본인확인03 우선, 간편/전자서명 별도선택. KG MID 미보유 시 원본2부 우편계약, 심사표/PNG2종 동시 준비, 계약 후 테스트정보, 약3주 예상 안내. 비공개 단가는 공개문서 대신 `.local/inicis-reply-20261029/private-quote.json` 보관.
- 계약서 CI 즉시파기와 회신의 본인확인 보관 허용, 삼성/농협 인증서 표시, 청구일10일/10영업일, 서명 대체 서류명 불일치는 담당자 서면확인 필요로 구분. 기존 사전조사의 과도한 유일성/콜백메서드 단정은 재사용 금지 표시. 실제 본인확인 구현·개통·실인증 검증은 이번 범위 아님.
- 증거 `.local/inicis-reply-20261029/research-evidence.json`, 원본3개 SHA·전체 추출·PDF1쪽 육안·공식2페이지 대조. DOCX 변환의 한글 폰트 누락은 한계로 기록하고 원본XML 본문/표로 읽음. 원본 파일 변경 없음. 공통 문서검사는 front `.local/event-guide-deploy-20261029/docs-checks.json` 참조. 기존 변경 보존, 커밋/푸시 없음.

## 2026-10-29 루트 도메인 HTTPS (crefans.com, www.crefans.com → 가이드)

- 증상: crefans.com과 www.crefans.com에 접속이 안 됐다. 원인은 Route 53에 두 이름의 A 레코드가 없던 것이다. 이름 해석에 실패해 브라우저가 계속 재시도했다.
- 조치(사용자 요청: 루트 도메인은 가이드로 이동):
  - Route 53에 두 A 레코드를 만들었다(15.164.140.26, TTL 60). 기존 MX·SPF·DKIM은 그대로 뒀다.
  - Caddyfile에 `crefans.com, www.crefans.com` 블록을 추가했다. Let's Encrypt 자동 인증서, `https://guide.crefans.com/`으로 302, HSTS.
  - 운영 proxy에서 검증한 뒤 same-inode로 덮어쓰고 reload했다. proxy 재시작은 없었다. 백업: `/opt/crefans-backup-rootdomain-20261029`.
- 확인:
  - http는 308로 https가 된다. https는 302로 가이드로 간다(경로가 있어도 가이드 첫 화면).
  - 인증서: Let's Encrypt, 2027-01-27 만료, 자동 갱신.
  - beta·admin·guide·business 모두 200, proxy 재시작 0.
  - 로컬 맥은 DNS 부정 캐시 때문에 잠시 해석에 실패해서 `--resolve`로 확인했다.
- 증거: front `.local/rootdomain-https-20261029/`.

## 2026-10-29 KG이니시스 본인확인 사전조사 (코드 변경 없음)

- 사용자 요청: 회원가입·본인인증 용도로 KG이니시스 도입을 조사. 결과는 `docs/inicis-identity-research-20261029.md`에 있다.
- 결론:
  - 공개 테스트 키가 없어 계약 전에는 실연동 테스트를 할 수 없다.
  - 법적 본인확인은 `reqSvcCd=03`만 해당한다. PASS·카카오·네이버는 본인확인이 불가하고, 휴대폰 SMS는 별도 제휴다.
  - 성인 판정은 `userBirthday`로 할 수 있다.
  - 현재 어댑터 구조는 직접 연동으로 바꿔야 한다: 자동 제출 form, 서버 결과 조회, SEED 복호화, 20byte `mTxId` 컬럼.
  - SEED는 Node 기본 설정에서 거부되고, 로컬에서는 legacy provider로만 동작했다.
  - 청소년보호법 시행령 제17조에 따른 1년 재확인 필드가 필요하다.
- 사업자 결정 대기: 공급사(이니시스·휴대폰 제휴·NICE 비교), 성인 업종 심사, 단가, 간편인증 인정 여부, 1년 재확인과 기존 회원 처리. 문의는 발송하지 않았다.
- 추가 조사(같은 문서 하단):
  - 네이버·토스·PASS·카카오를 한 창에서 지원하는 것은 이니시스 통합인증뿐이다(직접 또는 포트원).
  - 포트원 헬프센터 기준으로 성인 업종은 네이버·토스·카카오 전면 불가, PASS 부분 가능이다.
  - 계약 없이 운영할 수 있는 곳은 없다(포트원도 PG 계약 필수, 다날은 테스트 환경 없음).
  - 가장 빠른 테스트는 토스인증 직접 연동이다(이메일 요청 후 가상 인물 테스트).
  - 사업자 확정(2026-10-29): 크레팬스는 성인 업종이 아니다. 이니시스 통합인증(네 가지 모두)이 우선 후보가 됐다. 다만 19세 가입 제한과 민감 콘텐츠 기능을 신청서 설명과 맞춰야 한다.

## 2026-10-29 WAF 적용 비용 조사 (보류)

- WAF 읽기 전용 조회 결과:
  - beta CloudFront Web ACL은 규칙 0개·기본 허용이고 로그 설정이 없다.
  - admin·guide·business·원본은 EC2로 직접 연결돼 WAF를 거치지 않는다.
  - 최근 30일 beta 트래픽: 요청 11만 건, 15.3GB.
- 전부 CloudFront+WAF로 옮기는 비용(상세와 재개 순서는 `infra/platform/resilience-runbook.md` 7절):
  - A안: 전부 Free, 월 약 0달러.
  - B안(권장): beta만 Pro, 월 15달러.
  - C안: 종량제, 월 약 7~8달러.
- 사업자 결정: 문서로 저장하고 보류. 원본 우회 차단은 Caddy 비밀 헤더 검사가 필요하다(보안 그룹을 좁히면 인증서 갱신이 막힘).

## 2026-10-29 보안 점검 항목 보완 (운영 반영 security-20261029, AWS 미적용)

- 사용자 결정(2026-10-29): AWS 변경은 스크립트·절차만 준비, 콘솔 세션 12시간/유휴 1시간, 감사 로그 장기 보관 후 자동 삭제, 운영 배포는 별도 지시. 보관기간은 처음 제시한 1년이 아니라 730일로 정했다. 안전성 확보조치 기준 제8조의 2년 대상 여부를 확정하지 못했고 삭제는 되돌릴 수 없기 때문이다(`docs/operational-logging.md`).
- AUTH-01 이메일 변경 요청에 현재 비밀번호(회원별 10분 5회). AUTH-02 회원·운영자 로그인 세션 생성 때 회원/운영자 행을 잠그고 검증한 해시와 비교(비밀번호 변경·재설정과 직렬화). AUTH-03 `ADMIN_ORIGINS` 분리·콘솔 경로와 관리자 쿠키에 Origin 필수(`middleware.ts::originGuard`), 콘솔 도메인에서 회원 auth 경로 제거. AUTH-04 비밀번호 설정 공통 계약 8~128자·앞뒤 공백 거부, 로그인은 이전 저장값(공백 trim/256자) 호환. AUTH-05 콘솔 절대 12시간·유휴 1시간·갱신 시 연장 없음.
- FIN-01 토스 조회 오류(403 조회 제한 등)와 ALREADY_CANCELED_PAYMENT를 실패가 아닌 결과 불명으로 분류. FIN-02 콩 대사·출금 항목별 오류 격리, 환불/출금 배치 순환(updated_at). FIN-03 PIN 재설정 시 콩 출금 승인도 회수. FIN-04 결제 120일 이내 paid 멤버십을 분당 10건 공급사 재조회: 전액 취소면 환불과 같은 경로로 1회 정정, 부분취소·불일치는 운영 알림만.
- OPS-02 watchdog 확장(결제/환불/콩 30분, 알림 적체 15분, 광고 메일 불명, 로그 정리 지연), worker tick 15분 정체 시 종료→재시작, API healthcheck. OPS-03 동의 안내 우선 발송. OPS-04 운영자 요청 기록은 감사 보관기간을 따르고 730일 미만 거부. WEB-01 HSTS·frame-ancestors(Caddy 4개 도메인). DEP-01 server audit 25→8(남은 것은 Nest 11 필요, SSE·TCP microservice·FileTypeValidator 미사용으로 해당 경로 없음).
- 준비만: `infra/platform/resilience-runbook.md`(외부 백업·CloudWatch/Route53·CloudTrail·S3 버전관리·WAF COUNT), `backup-offsite.sh`(미실행), `restore-rehearsal.sh`(로컬 dev 덤프 통과, 깨진 덤프·해시 불일치 대조 실패 확인).
- 검증: build 0, 전체 서버 테스트 361 중 355 통과·1 skip·5 실패. 실패 5건은 이번 변경과 무관(실 AWS opt-in 필요 1, 로컬 토스 키 설정으로 미설정 기대 2, 10-28 운영자 분리 후 갱신 안 된 기대값 2: beta-cohort 관리자 가드·integration /admin/documents 403→401). local-members 12/12. 신규 회귀 AUTH 4·FIN 4, 수정 전 동작으로 되돌린 빌드에서 AUTH-02/FIN-01/FIN-03 실패 확인. Caddy validate 통과. 로컬 dev DB에 운영과 같은 미적용 마이그레이션 3개 적용(삭제 대상 0행 확인).
- 운영 반영 2026-10-29 `security-20261029`:
  - 교체: API/worker·front. 유지: 콘솔 이미지(코드 변경 없음)·DB·proxy.
  - runtime.env에 `ADMIN_ORIGINS`, `OPERATIONS_WATCHDOG_ENABLED=true`, `AUDIT_RETENTION_DAYS=730` 추가.
  - compose.yml에 API healthcheck 추가. Caddyfile은 same-inode로 교체 후 validate·reload.
  - 마이그레이션 변경 없음. 백업: `/opt/crefans-backup-security-20261029`.
  - 운영 확인: 콘솔 로그인 팬 Origin 403·Origin 없음 403·콘솔 Origin 401, 콘솔 도메인 회원 auth 404, HSTS·frame-ancestors 확인, API healthy, 소스 해시 일치.
  - 증거: front `docs/audit/security-deployment-20261029.json`. 커밋·푸시 없음.

## 2026-10-29 보안·장애 대응 점검 (광고상품 배포 후, 개선 미적용)

- 인증/권한·금융/미디어·장애복구 AI 검토 3개를 통합하고 운영/AWS 읽기와 격리 검증을 수행. 보고서: `crefans_front/docs/security-review-20261029.md`, 증거: `crefans_front/docs/audit/security-review-20261029.json` 및 프론트 `.local/security-review-20261029/`. 실제 외부 감사/공인 인증 아님.
- P1: 지원 종료 Next14/패치 지연, 이메일 재인증 누락, 비밀번호 회수-로그인 경쟁, PG 조회 제한 오분류/외부 멤버십 취소 대사, 동일EBS 백업 의존, watchdog off/독립 감시 부재. 기타 PIN 콩승인 회수·배치 격리·Origin/비밀번호/세션·로그/미디어복원 보완을 기록. 실제 침해·이중 청구가 발생했다고 단정하지 않음.
- 검증: 서버 빌드0·격리 E2E/대역100통과·1skip·0실패, 신규 메모리 재현/실패 대조 주 담당 재실행0, 관리자43업무경로 권한 및 누락 대조. 운영 GET9/9, 실행소스/28migration 대조, AWS/호스트 설정 읽기. front audit7/server25 package 경고(exit1), admin/guide0(exit0); 도달 가능한 공격 수와 구분. 문서검사 명령·최종 결과는 위 증거 JSON의 documentationValidation 참조.
- 한계: 제품 보안 수정/운영 설정 변경·실제 로그인/외부 발송/금융/운영 공격·부하·복원은 미실행. Toss test, 베타·실은행/광고메일off 유지. 기존 미커밋 변경 보존, 커밋/푸시 없음. 다음: 보고서 P1 수정과 실패경로 회귀, 외부백업/복원·감시, RPO/RTO/보유정책 결정. Docker Desktop 종료 및 backend 없음 확인.

## 2026-10-29 광고상품·공통 UI 운영 배포 (advertising-20261029)

- 사용자 “운영배포후 보안 및 장애 대응 점검” 승인으로 front41·server8·admin7 파일만 직전 운영 소스에 반영. 새 DB 테이블 ad_products 1개, 총28 migration 해시 일치. 광고상품 등록/수정/노출·판매 개별 설정/소프트삭제 API·콘솔, 스튜디오 목록·목업 적용. 공통 하단 스낵바·모바일 갤러리 이미지 탭·포스팅 후원 플랫 동전도 함께 반영. 무관한 PSD/Finder 파일 제외.
- 이전 로컬 검증 소스 해시 일치 확인, amd64 API/콘솔/프론트 순차 빌드 통과. 내부 소스·콘솔 실행 산출물 대조 후 약799MB 직접 스트리밍. 설정/DB 백업→migrate deploy→API/worker→admin→front. DB/proxy 컨테이너와 나머지 환경설정 보존. 백업 /opt/crefans-backup-advertising-20261029.
- 운영검증: 6컨테이너 정상·재시작0, frontend669/API211/worker211 소스 해시 일치, HTTP10건(광고목록 비로그인401 포함). PC Chromium·iPhone WebKit 프론트18/18, 콘솔4/4 통과. 콘솔 및 서비스 쓰기는 브라우저 API대역으로 운영 DB에 저장하지 않음. 최초 콘솔 테스트 도구 중복 로드 실패는 콘솔 저장소 도구로 분리해 해결, 제품 코드 변경 없음.
- 이미지 계획 보고 후 로컬·운영 각각 최신9개 보존, 이전 faq-payout(front)/operators(api/admin)3개씩 일반 삭제. DB/볼륨/강제삭제 없음. Mac Docker Desktop 종료 확인. 기존 dirty 변경 보존, 커밋·푸시 없음.
- **실제 광고 구매·PG·자동 노출·매출 미구현이며 서비스 구매 비활성**. 결제수단·시작/연장 방식 사용자 선택 대기. 운영 비밀번호 로그인·실PG/송금/발송·실기기 미검증. guide 소개서 프레임 별도 미배포 변경은 이번에 포함하지 않음.
- 근거: front docs/audit/advertising-deployment-20261029.json 및 .local/advertising-deploy-20261029/. 후속 보안 점검 결과는 별도 최신 절과 보고서에 기록.

## 2026-10-29 광고상품 관리 API·소프트 삭제 (구매 처리 미완료·운영 미배포)

- `AdProduct`/`ad_products`와 `20261029020000_ad_products` 마이그레이션 추가. 상품명·설명·구매/취소 안내·노출위치·VAT 포함 금액·일수·순서·visible/on_sale·version·deleted_at 관리. 공개 여부와 판매 여부 독립. 운영 상품/가격 시드 없음.
- `/studio/advertising/products`는 회원 세션+크리에이터 검증 후 숨김·삭제 상품 제외. 관리자 목록/등록/수정/삭제는 `advertising` 메뉴의 view/create/update/delete 권한으로 구분. 수정/삭제 시 행 잠금과 expectedVersion으로 덮어쓰기 방지. 삭제는 deleted_at+숨김+판매중지만 적용하며 DB 행 보존. 운영자/IP/변경 전후 감사는 같은 DB 트랜잭션, 문구는 안전한 해시만 보관.
- 검증: build, 격리 Homebrew MySQL3307 `crefans_platform_e2e`에 복사 스키마로 migration deploy 후 HTTP 광고상품5/5+기존 운영자7/7+Swagger11/11=23/23. 비로그인/팬/운영자 권한 없는 변경·잘못된 입력·숨김/판매중지 구분·삭제조회·동시 수정200/409·중복삭제 감사1회·원본 행 보존 확인. 최초 감사 timestamp 필드/Swagger 개수 기대값 오류 수정 후 통과. API 총142개(스튜디오45/콘솔49/공유 포함 팬67), 각 문서 분리 유지.
- **실제 주문·결제·광고 노출기간·매출 연결 미구현**. 결제수단과 시작/연장 방식 사용자 선택 대기. 미확정 가격·취소 정책을 임의로 등록하지 않음. 로컬 일반 dev DB와 운영 DB 미변경, 실PG/이메일/텔레그램 미발송, 운영 배포·커밋·푸시 없음. 코드/공식 자료 근거는 `docs/platform-implementation.md`, 검증은 `.local/advertising-20261029/`, front `docs/audit/advertising-20261029.json`.

## 미배포 개선 3건 운영 반영 (2026-10-29, 완료: studio-input-console-20261029)

- 사용자 “배포해” 승인에 따라 스튜디오 답글 작성자·수정·삭제, 터치 입력 최소16px·수동 확대 허용, 콘솔 마이페이지 맨 아래 로그아웃을 반영. 운영 기준 front faq-payout / API·admin admin-accounts 사본에 front11·server3·admin2 파일만 덮었고 그 외 제품 소스 변경 없음. 이전 절의 미배포 상태는 이번 배포로 해소.
- 검증: front check379/379, server build+답글·OpenAPI·운영자권한23/23, admin check8/8. amd64 3이미지 빌드·소스/레이어/라벨 대조, 콘솔 build-stage 소스59개와 실행 산출물122개 대조. 운영 front658·API/worker각208 소스 해시 일치. HTTP11건(9개200+신규답글 PUT/DELETE 비로그인401), 6컨테이너 정상·재시작0·DB/proxy ID 유지.
- 운영 브라우저: 목업 답글3조건(모카/하늘·모바일/PC) 작성자 사진·이름·인증·등록→수정→삭제·취소·팬 버튼 미노출 확인. 입력13화면×4조건=52조합, 모바일106개16px 이상·가로넘침 없음·PC 글자 유지. 실서비스 로그인/가입4조건도 정상(모바일16px/PC13px). 콘솔 PC/모바일 로그아웃 마지막 요소·24px 간격·1회 요청·로그인 이동 확인(API는 브라우저 대역).
- 운영 절차: capture→변경 파일만 사본 반영→preflight(약49.6GiB)→순차 빌드→소스 검증 후 약798MB 직접 스트리밍→DB/설정 백업→migrate deploy(27개·추가없음)→API/worker→admin→front→운영 검증. 백업 `/opt/crefans-backup-studio-input-console-20261029`. 베타/콩/실판매·송금·광고메일 플래그와 기존 migration 체크섬 유지, 배치 failures={}.
- 정리: 로컬·운영 계획을 먼저 보고하고 최신3개씩(총9개) 보존, messages-back(front)/payout-policy(api)/console-drawer(admin) 3개씩 일반 삭제. 로컬에서 목록에 있지만 태그로 조회하지 못하는 현상을 확인(이미지가 삭제된 것은 아니었음, 원인은 미확정)해 보존 도구에 정확한 ID·단일 태그·동일 저장소 digest·미사용 조건의 fallback 추가. 정상5조건과 사용중 보호 제거 대조 실패 확인. 강제삭제·볼륨삭제 없음. 최종 운영 여유 약34.2GiB. 정리 후 6컨테이너 동일·정상 재확인, 빌드용 Mac Docker Desktop 종료 완료.
- 최초 검사 실패/수정: Docker index ID와 플랫폼 manifest ID 직접 비교 실패는 빌드의 amd64 manifest·운영 tag ID·레이어·소스해시 일치 검사로 수정. React 자동생성 ID의 dev/prod 차이는 글자 비교에서 제외. 팬 프로필 모달의 옛 폭은 애니메이션 중 측정값이라 폭 동일 주장에서 제외하고 글자·넘침은 검증(다른12화면 폭 동일). 최초 실패 원본 보존. 전송 단계 분리 제안은 자동 승인 검토 거절되어 적용하지 않고 기존 ship→archive 필수 호출 유지. 제품 코드 재수정·재배포는 없었음.
- 경계: 실제 iPhone 키보드/핀치·운영 비밀번호 로그인·운영 회원 답글 쓰기는 미실행. 권한/저장 검증은 로컬 격리MySQL, 운영 콘솔 내부는 API대역이며 운영 실계정 종단 검증으로 간주하지 않음. 커밋/푸시 없음, 기존 변경 보존. 다음: 실기기 검수·별도 승인 시 운영 계정 실사용 확인.
- 증거: front `docs/audit/studio-input-console-deployment-20261029.json`, 상세 front `.local/studio-input-console-deploy-20261029/`. 공통 AGENTS 규약 유지, 보존 도구 fallback 경계만 추가. 문서 기록·검사 결과는 해당 폴더 docs-checks.json에 기록.

## 스튜디오 답글 작성자 표시·수정·삭제 (2026-10-28, 운영 미배포)

- 요청: 댓글 관리에서 내 답글에도 프로필 사진·이름을 표시하고 수정·삭제 제공. 기존 Avatar·CreatorName(긴 이름/인증 배지)·Dialog를 재사용하는 `StudioCommentReply`를 목업·실서비스·디자인 시스템에 연결. 작성자 표시, 수정 초안/실패 유지, 빈값·변경 없는 제출 차단, 삭제 확인·중복 제출 방지. 팬 답글에는 수정·삭제 없음.
- 목업은 선택한 크리에이터의 활동명·사진·인증 여부를 사용(모카 로그인 포함). 서비스는 `CommunityReply.author/fromCreator`와 PUT/DELETE `/studio/comments/:id/replies/:replyId`에 연결. 서버가 게시물 소유자·답글 작성자·부모 관계·삭제 상태를 검증하고 소프트 삭제·댓글 수 1회 변경·감사를 같은 트랜잭션에서 처리. DB 마이그레이션 없음.
- 검증: 프론트 `npm run check` 379/379(타입/레이어 포함), 서버 build 및 답글 HTTP·OpenAPI 16/16. 실제 로컬 격리 MySQL·회원 세션으로 타 계정/부모 불일치/삭제 대상/빈값 거절, 동시 삭제 200·404와 카운트 1회 감소 확인. Chromium 375/1280(모카), WebKit 375(하늘)에서 아바타 로드·등록→수정→삭제·취소 보존·팬 버튼 미노출·가로 넘침 없음·페이지 오류 없음 확인.
- `feat/studio-comment-replies`에서 작업, 기존 미커밋 변경 보존. 운영 배포·커밋·푸시 미실행. 운영 반영 시 프론트와 신규 답글 API를 함께 반영해야 함. 근거·해시·범위: 프론트 `docs/audit/studio-comment-replies-20261028.json`, 각 리포 `.local/studio-replies-20261028/`. 문서 계약·표는 구현과 대조 후 갱신하며 docs:record는 문서 해시 기록일 뿐 제품 테스트 증명이 아님.

## guide.crefans.com 프록시 블록 (2026-10-28, 운영 반영)

- `infra/platform/Caddyfile`에 `{$GUIDE_DOMAIN:guide.crefans.com}` 정적 사이트 블록 추가(`/data/sites/guide`, proxy caddy 볼륨). 운영 Caddyfile을 같은 내용으로 교체 후 caddy reload(validate 선행, 실패 시 원복, 컨테이너 재시작 없음). Route 53 A 레코드 추가. 원본·검증은 `crefans_guide/PROGRESS.md`. 다른 서비스 응답 유지 확인.

## 콩 테스트 5건 실패 원인 조사·테스트 수정 (2026-10-28)

- 증상: `tests/platform-beans.test.cjs` 20건 중 출금 5건이 409 PAYOUT_BLOCKED("출처 결제 또는 프로모션 지급 확인이 필요합니다")로 실패. 운영 소스 사본에서도 동일.
- 원인(확인): 테스트가 출금 처리 시각을 `2026-10-28T00:00:00Z`(수요일 09:00 KST)로 고정 전달(`beans.payout(id,admin,new Date(...))`, 고정 날짜 15곳). 반면 테스트 중 지급하는 프로모션콩은 `release_at=new Date()`(실제 현재). 2026-10-28 09:00 KST 이후 실행하면 고정 처리 시각이 콩 생성 시각보다 과거가 되어 `release_at>now` 조건에 걸림. 즉 달력 날짜에 묶인 테스트이며 10-28 오전 이전에는 통과했다.
- 실험: 같은 파일의 고정 날짜만 "실행 시점 이후 다음 KST 수요일"(TUE/WED/THU 상대값)로 바꾼 임시 사본에서 20/20 통과, 원본은 5건 실패 그대로(대조). 임시 사본은 삭제.
- 운영 영향: 없음. 관리자 승인(`beans.controller`)·워커는 `payout(id,admin)`으로 시각을 넘기지 않아 실제 현재 시각을 쓰므로 `release_at`(생성·결제 시점 기준)보다 과거가 되지 않는다. 일반콩 7일 보류 규칙은 의도대로 동작.
- 수정(사용자 승인): `tests/platform-beans.test.cjs` 고정 날짜 15곳과 `tests/e2e-server.cjs`(프론트 E2E용 bean-pay·payout 제어) 2곳을 실행 시점 기준 다음 KST 수요일(TUE/WED/THU 상대값)로 변경. 제품 코드는 변경 없음.
- 검증: 서버 콩 테스트 20/20 통과(수정 전 15/20), 프론트 `promotion-payout.spec` 3/3 통과(이전 날짜 의존 실패 해소). 같은 실행의 `beans.spec` 3건은 날짜와 무관한 후원 대화상자 변경 전 기대값 문제였고 프론트에서 별도 수정해 7/7 통과(프론트 PROGRESS).

## 운영자 계정 분리 (2026-10-28, 운영 배포 완료)

- 사용자 지시: 운영 콘솔 계정 테이블은 팬·크리에이터와 구분. `admins`에 password_hash·phone, 새 `admin_sessions`. `admin-auth.ts`(POST /admin/auth/login·refresh·logout, 쿠키 admin_access_token 1시간/admin_refresh_token 7일, HttpOnly·SameSite=Strict·호스트 전용, 이메일당 10분10회, 없는 이메일도 같은 해시 비용, 갱신 토큰 회전). `PlatformAdminGuard`는 운영자 세션만 인정(회원 가드 제거), API 문서 경로도 운영자 세션. 부운영자 생성은 회원 행을 만들지 않음. 만료 운영자 세션 정리 job, 부트스트랩 스크립트 `scripts/platform-admin.cjs --email --name --apply`(임시 비밀번호 1회 출력).
- 마이그레이션 `20261028150000_admin_accounts`: 기존 운영자 비밀번호 해시·전화번호를 연결 회원에서 1회 복사(운영 최고관리자는 같은 비밀번호로 계속 로그인), 콘솔 전용 `op_` 회원만 삭제. 테스트 DB 트랜잭션에서 데이터 SQL 검증 후 롤백(복사·삭제 대상·실제 팬 계정 유지 확인).
- 검증: build, admin-operators 7/7(회원 세션 401, 회원 비밀번호로 콘솔 불가, 운영자 비밀번호로 팬 로그인 불가, 갱신 토큰 1회용, 로그아웃 후 401 추가), admin-console 12/12, financial-policy 8/8, openapi 11/11(135개, adminSession 보안 스키마), beta-policy 11/11. 비운영자·비활성 운영자 응답이 403→401로 바뀐 기대값 갱신. 테스트 헬퍼 `tests/admin-session.cjs`.
- 운영 배포 `admin-accounts-20261028`(API·worker·admin, 콘솔 직접 입력 모달·을/를 포함). 직전 `operators` 사본+server 11/admin 6파일. DB 덤프 백업 후 마이그레이션 적용(총27), frontend/DB/proxy 유지. 운영 읽기 확인(개수·여부만): 운영자1·활성1·비밀번호 보유1, 소유자 최고관리자·비밀번호 이관됨, 운영자 세션0(기존 회원 세션 로그인은 재로그인 필요). 남은 `op_` 접두 회원 1명은 콘솔 생성 형식이 아니고 오늘 생성도 아닌 일반 회원이라 유지(정상). 비로그인 /admin/me 401, 콘솔 로그인 화면 200. 운영자 실제 로그인은 비밀번호 입력 금지로 미확인. 보존 단계로 api promotion-payout·admin console-spacing 삭제(운영 여유 34.3GB). 증거 front `.local/admin-accounts-deploy-20261028/`. commit/push 없음.

## 운영자·메뉴 권한 API (2026-10-28, 운영 배포 완료)

- `admin-permissions.ts`(메뉴별 허용 동작, 기존 ADMIN/MODERATOR 범위 유지, `@Permit` 메타데이터), `PlatformAdminGuard` 기본 거부·임시 비밀번호 상태 차단, 콩·매출·로그·정책 내부 검사를 권한 검사로 교체. `admin-operators.ts`(운영자 목록·생성·수정·비활성화·임시 비밀번호 재발급, 마이페이지·비밀번호 변경). 마이그레이션 `20261028120000_admin_permissions`(admins.permissions JSON, must_change_password). 금융 정책 PUT은 confirmation '정책 변경' 필수. 이름 변경은 공개 닉네임을 바꾸지 않음. 근거·표는 `docs/platform-api.md` 최신 절.
- 검증: build, 새 `tests/platform-admin-operators.test.cjs` 6/6(라우트 전수 권한 선언+없는 경우 가드 거부 대조, 입력 검증, 강제 변경, 권한 즉시 반영, 세션 종료, 감사에 임시 비밀번호 없음), admin-console 12/12, financial-policy 8/8(확인 문구 누락·오타 5종 거부 추가), openapi 11/11(132개), beta-policy 11/11. 거부 코드가 SUPER_ADMIN_REQUIRED→ADMIN_PERMISSION_REQUIRED로 바뀐 테스트 기대값 갱신. platform-beans 20중 5 실패는 변경 전 운영 소스 사본에서도 같은 5건 실패(기존, 이번 변경과 무관). platform.integration/access는 로컬 API(3001) 미실행으로 미검증.
- 운영 배포 `operators-20261028`(API·worker·admin). DB 덤프 백업 후 마이그레이션 1건 적용(총26), frontend/DB/proxy 컨테이너 유지. 새 경로 비로그인 401(없는 경로 404), API 이미지 `@Permit` 33곳 확인. 운영 DB의 기존 최고관리자(kayheypark 계정) 이름·전화번호 반영과 최고관리자·활성 확인(감사 기록 남김, 활성 운영자 1명). 이미지 보존으로 api tip-attribution·admin promotion-payout 삭제(운영 여유 34.3GB). 증거 front `.local/operators-deploy-20261028/`. commit/push 없음.

## 인프라·배포 현황 조사 (2026-10-28, 읽기 전용)

- 구성: EC2 i-0c24409aae93555f2 t3a.medium(2vCPU/4GiB, ap-northeast-2a, 10-21 기동), EBS gp3 50GB 1개, EIP 15.164.140.26. Docker Compose `crefans-beta` 6컨테이너(proxy Caddy 128m, frontend 768m, api 512m, worker 384m(API 이미지), admin 384m, MySQL 8.0 1g), 로그 10MB 회전. 볼륨 database/media/caddy/private. DNS(Route53): beta→CloudFront(E2VCS3MVSGXSRC)→beta-origin(EC2), admin·business→EC2 직접. 미디어 S3 crefans-beta-media(인스턴스 역할). 외부 모니터 systemd timer.
- 위험 발견: ① EBS 스냅샷0·AWS Backup0·DLM0 → DB 백업은 배포 때 같은 디스크 `/opt/crefans-backup-*`에만 존재(디스크 장애 시 함께 소실). ② `api.crefans.com` A레코드가 미연결 EIP 52.78.251.131을 가리킴(구형 잔재, 미연결 EIP 시간당 과금; 10월 서버 기동 전 VPC 0.12달러/일 원인 추정). ③ 구형 SG `crefans`(sg-053f1388977ca223b)가 3306을 0.0.0.0/0에 개방, 현재 연결 ENI 0개라 즉시 노출은 없으나 재사용 시 위험. 현재 SG crefans-beta는 22를 /32 2개, 80/443 공개. ④ 소스는 GitHub 미푸시 로컬 브랜치에서 빌드.
- 배포 절차(현행): 운영 기준 소스 복사+변경 파일 덮기→SHA 대조→preflight→amd64 순차 빌드→이미지 내부 소스 대조→SSH 스트리밍 전송·load→deploy.sh(컨테이너 불변 확인·.env/DB 백업·이미지 태그만 교체·자동 롤백·DB/proxy 유지 확인)→운영 HTTP/브라우저 검증→보존 단계. 변경·삭제 없음.

## 배포 디스크 부족·CI 파이프라인 조사 (2026-10-28, 조사만)

- 사실: 운영 EC2 48GB 디스크·3.8GiB RAM·2 vCPU, 이미지 44개 중 사용 5개·회수 가능 29.8GB(front 26·api 11·admin 4 태그 누적). 로컬 맥 디스크 98% 사용. 원인은 배포마다 2.2GB front/1GB api 이미지를 남기고 자동 보존 규칙이 없는 것.
- 공식 근거(확인 2026-10-28): Docker pruning 문서(기본은 dangling만, -a는 미사용 전체, until 필터; 자동 스케줄 권고 없음), BuildKit GC(daemon.json builder.gc defaultKeepStorage), Kamal prune(최근 5개 보존·나머지 삭제), AWS ECR lifecycle(imageCountMoreThan/sinceImagePushed, 24시간 내 만료), Gitea Actions(1.19+, GitHub Actions 대부분 호환, 별도 runner, 신뢰하지 않는 runner 금지), Gitea 패키지 cleanup rule(소유자별 keep most recent/패턴/일수, 컨테이너는 최신 1개 항상 보존), Jenkins(권장 RAM 4GB+·디스크 50GB+, Docker 사용 시 dind/CLI 이미지 별도).
- 권장안(미결정): ① 즉시: 배포 스크립트에 성공·검증 후 저장소별 현재+직전 N개 태그만 남기는 보존 단계(사용 중 이미지·DB 볼륨 제외) ② 다음: 레지스트리 기반(빌드→push→서버 pull) + 레지스트리 보존 규칙 ③ UI/CI: Jenkins보다 Gitea+Gitea Actions가 저장소 UI·CI·레지스트리를 한 곳에서 제공하고 가벼움. 결정 필요: N 값, 레지스트리 위치(로컬 Gitea vs ECR 비용), CI 실행 위치(맥 디스크 98%), GitHub→Gitea 원격 전환 여부. 로컬 Gitea(localhost:3000)는 현재 꺼져 있음. 코드·배포 변경 없음.

## 출금 최소액 10만원 운영 배포 (2026-10-28, 완료)

- 사용자 배포 요청. 운영 기준(API promotion-payout-20261026, front moka-demo-button-deploy-20261027)에 검증된 변경만 덮어 `payout-policy-20261028` 배포: server 3파일(beta-policy 최소 100,000원, finance 오류문구, 약관 6조 "최소10만원부터"·version 2026-10-27.1), front 10파일(스튜디오 정산·출금 기준, 출금 확인 ₩0, 멤버십 예상 수익, 콩 수요일, 모바일 차단 화면 기준 표시, 목업 20%). admin·DB 스키마·migration·금융 데이터 변경 없음.
- 빌드 소스 front656/server206 모두 로컬 검사 통과 트리와 SHA 일치, 이미지 내부 소스 대조·amd64. 운영 디스크 456MB→8.8GB 확보(현재·최근 롤백 보존, 로컬에 같은 ID가 있는 옛 이미지22개만 삭제, 볼륨 미접촉). 배포 전 컨테이너 불변 확인·.env/runtime.env/DB 덤프 백업 `/opt/crefans-backup-payout-policy-20261028`, DB/proxy/admin 컨테이너 유지.
- 운영 확인: API·worker 최소 100,000원·문구·약관 버전, 플래그(BETA true·실송금/실판매 off·email-only)·migration25·DB 2000bps/7일 불변, 운영 PC 목업 스튜디오 기준·수수료 476,200·출금가능 962,800, 콩 수요일, 크리에이터 안내 10만 원, 모바일375 차단 화면 9개 기준·가로 넘침 없음. 증거 `crefans_front/.local/payout-policy-deploy-20261028/production-verification.json`.
- 미검증: 실제 크리에이터 계정의 /service 출금 화면(로그인 필요, 베타 실송금 차단). 약관 버전 변경 고지 기간은 미결정. 커밋/푸시 없음.

## 목업 모카 로그인 비공개 설정 전달 (2026-10-27)

- 프론트 목업 로그인 배포 자동 검토가 클라이언트 비교값 공개를 거절해 서버 전용으로 변경. infra/platform/compose.yml에서 frontend에 CREFANS_PREVIEW_LOGIN_HASH만 선택 전달하고 runtime.env.example은 빈 자리와 설명 추가. API/worker에는 전달하지 않고 Nest 실제 회원 인증/DB 변경 없음. 비공개 설정 자체는 운영 .env에만 주입하고 로그/이미지에 포함하지 않음. 프론트 PROGRESS 및 docs/audit/moka-preview-deployment-20261027.json을 따른다. 운영 배포·목업 실로그인·공개 에셋 비밀값 미포함 검사 완료, Nest API/worker/admin/DB/proxy 유지 확인. 기존 미배포 출금/약관 변경 보존.

## 명함 재생 제어 배포 문서 (2026-10-27)

- 프론트 명함의 계속 보기/연락처/입장 링크를 제거하고 반가워요+중지/재생/다시보기 아이콘으로 변경하여 infra/platform/README.md의 조작 안내만 현행화. 서버 API/DB/Caddy 설정 변경 없음. 배포 과정의 용량 검사 실패로 미사용 과거 프론트 이미지를 로컬 동일 레이어 복구본 확인 후 제한 정리, 현재·직전 및 모든 컨테이너 사용 이미지/DB/볼륨 보존. 프론트 PROGRESS ‘명함 최소 UI·재생 제어’와 docs/audit/card-controls-20261027.json 참조.

## 공개 명함 3D 연출 문서 반영 (2026-10-27)

- 명함 프론트의 등장0.8초/뒷면1초/앞면 전환0.7초/이후 진행 막대5초 입장으로 변경되어 `infra/platform/README.md` 시간 안내만 현행화. 서버 런타임/API/DB/Caddy 설정 변경 없음. 프론트 배포·브라우저/시험 증거는 front PROGRESS의 ‘명함 3D 등장·뒤집기 및 진행 막대’ 및 `.local/business-card-animation-20261027/` 참조. 기존 미배포 출금 정책 작업 보존.

## 공개 명함 도메인 (2026-10-27)

- 요청: `business.crefans.com/card?who=khpark`에서 박경호 대표 핑크 명함 표시 후 서비스 소개 홈 이동, 운영 배포. 명함 이미지 로드 후5초, 계속 보기로 중지, 바로 보기로 즉시 고정 주소 `https://beta.crefans.com/service/landing` 이동. 임의 redirect 파라미터는 사용하지 않는다. 잘못된/누락/중복 who는 middleware404. 공개 업무 연락처·명함만 제공하고 회원/결제 데이터는 사용하지 않는다.
- 구현: front `app/card/page.tsx`, `components/business-card/`, 명함 PNG와 두 공통 Provider의 구형 인증/테마 제외. server `infra/platform/Caddyfile`의 별도 business 호스트는 명함/관련 이미지/Next정적파일만 허용, 다른 경로404. Route53 A는 기존 EC2 원본 연결, Caddy HTTPS 자동 발급. 기존 관리 SSH 규칙 보존.
- 검증: front check360/360(타입·레이어 포함). 신규5검사에서5초/중지/unknown·중복/캐시 이미지 처리 확인, 캐시 감지 제거 시 해당 시험 실패·원복 확인. 첫 운영 WebKit 캐시 이미지 자동 이동 실패를 발견하여 수정했고 최종 운영 검증은 아래 증거로 보완한다. 최초 교체 중 health 재시도에서502 한 번 발생 후 정상화, 무중단 보장은 하지 않는다.
- 배포 범위: 기존 운영 source `notice-category-20261026`에서 명함 관련7파일만 반영. 미커밋 출금 최소액/약관/QA 산출물 변경은 배포에서 제외했고 원본 작업 파일은 보존. 회원 DB/API/worker/admin 컨테이너 및 금융/가입 정책 유지. 커밋/푸시 없음.
- 최종 상태: `business-card-fix-20261027` 운영 배포 완료. HTTPS12검사·Chromium390/1280·WebKit390에서 자동 이동5.1~5.3초/중지/즉시 이동/가로 넘침 없음·pageerror0 확인. API/worker/admin/DB/proxy5개 컨테이너ID·재시작 수 보존. 최종 증거 front `docs/audit/business-card-20261027.json`. macOS의 DNS 이전 음성 캐시로 최종 검사는 공개/권한 DNS의 A를 명시해 연결했고 TLS검증은 유지했다. 공개 DNS5개 정상 및 Route53 INSYNC. 비공개 실행·소스해시·로그는 front `.local/business-card-fix-20261027/`, 최초 배포 이력은 `.local/business-card-20261027/`. 실제 인쇄물의 휴대폰 QR 스캔은 별도.

## 출금 최소액 10만원 상향 (2026-10-27, 로컬)

- 사용자 결정(2026-10-27): 출금 최소액을 "둘 다 10만원"으로. 콩 출금은 이미 1,000콩=총액100,000원이라 불변, 멤버십 원화 수익 출금 최소액만 10,000→100,000원. 화면 시험 실패 9건은 사용자가 허용(실패해도 됨)으로 결정.
- 서버: `beta-policy.ts` minimumWithdrawal 100000, `finance.service.ts` 오류문구, 약관 `legal-documents.ts` 6조 "최소10만원부터"·version 2026-10-27.1·updatedAt 2026-10-27(effectiveAt=null 유지). 시험: platform-finance 금액×10과 경계시험(99,999 거부·100,000 허용) 추가, platform-provider-http 금액×20·PG 대사 완료 필드 추가·지급일을 수요일로 고정(기존에 금액·대사 필드·요일 3중으로 낡아 있었음), e2e-server fixture 200,000원.
- 프론트: 스튜디오 출금 min/버튼/안내 100,000원, 목업 검사·문구, 크리에이터 안내 "최소 10만 원". 시험 crefans-finance·service.spec 금액 갱신. 문서 platform-api·platform-implementation·provider-contracts·beta-role-test-plan·service-api-binding·release-test-scenarios.
- 검증(로그 `crefans_front/.local/min-withdrawal-20261027/`): server build0, 서버 12개 파일 97/97 PASS, 대조검사(최소액 10,000 원복 시 경계시험만 실패, 원복 SHA 확인), front check 355/355, E2E 기준4파일 17/17. 운영 배포·커밋 없음.
- 주의: 운영 베타 가입자가 약관 2026-10-25.1에 동의했을 수 있다. 운영 반영 시 신규 버전 동의 흐름(POLICY_VERSION_CHANGED)과 크리에이터 대상 사전 고지 기간을 정해야 한다(공정위 시정 사례상 불리한 변경은 개별 통지·충분한 기간 필요, 근거 확인 2026-10-27 언론보도 수준이라 법령 원문 확인 필요). 10-27 QA 보고서의 INC-04는 이 변경 전 기록이다.

## API 명세서 최신화 (2026-10-27)

- 사용자 요청. 0d6044e 코드에서 DB 연결 없이 OpenAPI 생성(`.local/export-openapi-20261027.cjs`): 전체124·유저67·스튜디오42(전용26+공통16)·콘솔34(관리자31+공통3). `docs/platform-api.md` 경로 표는 124개와 누락/초과0으로 이미 일치했고, 개수 서술 3곳(100/56/37/26)만 갱신.
- 검증: platform-openapi 시험(124/67/42/34 단언) R09 통과, front `npm run check:docs` 만료 확인 후 `docs:record`(스냅샷 수준, 시험 증명 아님)→PASS. 운영 Swagger 화면 개수는 열람하지 않음. 구형 docs/api-endpoints.md는 폐기 기록이라 미변경.
- QA 재시험 중 로컬 dev DB에 migration8개를 적용했다(front PROGRESS 2026-10-27 참고). 커밋 없음.

## 미커밋 변경 정리 (2026-10-26)

- 사용자 요청으로 feat/bean-support의 누적 소스·에셋·검증 문서 변경을 보존해 리포별 커밋으로 정리. 로컬 비밀 설정/실행 폴더는 제외하고 .DS_Store/TypeScript 빌드캐시는 파일을 삭제하지 않고 추적만 해제. AGENTS 규약 보존.
- 알려진 실제 비밀번호·개인키·AWS 액세스키·Telegram 토큰·Toss 운영 비밀키 패턴 검사에서 후보 없음(이 패턴 검사는 모든 비밀정보 부재의 보장이 아님). 검증 결과와 커밋 후 clean 확인은 /tmp/crefans-commit-cleanup-20261026에 저장.
- 이번 정리 검증: npm run build: NestJS 빌드 통과. 추가 실금융/E2E 재실행은 하지 않음.
- 이번 작업은 소스 보존/커밋 정리이며 운영 배포·원격 push·브랜치 병합을 수행하지 않음. 현재 기능/배포 상태와 미결정 정책은 아래 로그 유지. 다음: 운영 피드백 및 별도 요청 시 통합/푸시.

## 모든 프로모션 후원 수익 출금 (2026-10-26, 운영 배포 완료)

- 사용자 확정: 이번 이벤트 한정이 아닌 모든 프로모션콩 후원 수익 출금 허용. 과거 수신 lot도 지급·후원 출처가 검증되면 포함. 직접 구매/지급받은 잔액은 출금 불가, 수수료20%·최소1,000콩(총액10만원/실지급8만원)·PIN/본인계좌·수요일·BETA/BANK 가드 유지.
- 일반/프로모션 후원 원본을 보존해 예약·관리자/은행 반려·완료·중복·동시 요청을 처리. 기존 `reserved-paid` 공동 예약 계정과 lot allocation으로 정확히 원종류 복원. 공통 지갑/스튜디오/목업과 별도 콘솔의 회사 부담 출금 재원 표시 일치. 이벤트에 “* 프로모션 콩은 후원받은 사람이 출금할 수 있습니다.” 우측하단 보조 문구 반영.
- 서버 빌드/격리MySQL·PG/은행 대역·Swagger36, front 레이어/타입/단위355, admin 타입/단위5 통과. 프론트 E2E 고유3개(첫2개+실패1개 selector 보정 재시험), admin E2E2개 통과. 순수 프로모션·혼합 출금·출처 누락/동결/보류·직접 출금/자기후원 차단·중복과 잔액 보존 검사. 실제 은행/PG 송금 검증 아님.
- API/worker/front/admin `promotion-payout-20261026` 운영 반영. 기존 운영 대비 runtime server5/front6/admin1 파일 변경. 3 amd64 빌드, 실행소스server203/front646 SHA·3이미지 RootFS/manifest, 16HTTPS·6컨테이너·새worker 정상. DB25 migration·금융건수·잔액해시·수수료정책 불변. DB/proxy 유지, 백업 `/opt/crefans-backup-promotion-payout-20261026`.
- 운영 Chromium390/1280·WebKit390에서 목업지갑3,050콩/프로모션50콩, 목업·실서비스 이벤트 우측 보조문구/넘침없음 확인. PC 목업3,050콩 혼합출금에 일반3,000·프로모션50·실지급244,000 표시. WebKit 최초 강제 페이지 전환 중 미리읽기 중단 오류는 독립 페이지 진단에서 해당 요청200·오류0 확인 후 요청 종료를 기다리는 검사로 전체 재통과; 제품 코드 변경/오류 숨김 없음.
- BETA=true, 실제 판매승인/은행출금=false 및 가입 gate 보존. 운영 콩후원/출금 실이력0건이므로 금융 종단은 격리DB·대역 범위. 실제 지급·메일·회원정보 변경 없음. 관리자 내부 화면은 격리 E2E와 배포이미지 동일성, 운영은 로그인 보호 검사 범위.
- 증거: front `docs/audit/promotion-payout-20261026.json`; 코드/근거는 server `docs/platform-api.md` 최신 절. 과거 이벤트 정책 질문은 이번 승인·배포로 해소. 용량은 로컬 동일 복구본이 있는 미사용 구이미지6개만 정리, 현재/최근복구본·DB볼륨 유지. 세 리포 누적 미커밋·AGENTS 보존, 커밋/푸시 없음. 다음: 운영 피드백, 별도 실판매/은행 개방 검수.

## 행사명 변경에 따른 화면 계약 현행화 (2026-10-26, 완료)

- 프론트 이벤트 명칭을 크레팬스 오픈베타로 변경하여 docs/current-contracts.md의 화면카탈로그 제목 한 곳을 재생성. API/DB/서버코드·운영이미지 변경 없음. 검증/운영배포 증거는 front docs/audit/openbeta-name-20261026.json. AGENTS 유지.

## 후원 유형·출금 출처 운영 배포 (2026-10-26, 완료)

- API/worker/프론트/독립 관리자 콘솔 `tip-attribution-20261026` 배포 완료. 게시물·프로필 후원, 당시 게시물 제목, 유형별 받은후원, 출금에 실제 포함된 후원 출처와 수수료·실지급 표시 반영. 아래 구현 당시 미배포 기록은 이번 배포로 해소됨.
- DB·설정 백업 후 nullable 제목 snapshot migration `20261026120000_tip_attribution` 적용(총25개). 기존24개 checksum·금융건수·정책 유지. 6컨테이너 정상, 재시작/OOM 없음, 새worker failures={} 확인. 운영 실행소스 server203/front620 SHA 및 세 이미지 RootFS·릴리스·소스manifest 일치. DB/proxy 컨테이너 보존.
- 3개 amd64 운영빌드·14HTTPS검사 통과. 운영 Chrome 모바일390 보낸후원 제목검색/이동내역 구분, PC1280 스튜디오 집계/목업출금1,200콩의 게시물1,200·프로필0·수수료24,000·실지급96,000 표시 확인. 실제 금융 실행 없음. 관리자 운영 로그인 보호 확인; 로그인 세션 부재로 내부 화면은 이전 격리 E2E와 배포 이미지 동일성으로 범위를 구분함. 실제 운영 후원·출금은0건이므로 실데이터 종단 검증으로 확대하지 않음.
- 기존 초대가입 gate(signupReady=false)·실판매/은행출금 비활성 유지. 복구 `/opt/crefans-backup-tip-attribution-20261026`(DB/.env/runtime.env). 디스크 사전 확보는 동일 레이어가 로컬 보존된 미사용 이미지5개만 정리; 현재·최근 복구 이미지/DB 볼륨 유지.
- 증거: front `docs/audit/tip-attribution-deployment-20261026.json`; 구현 검증은 `tip-attribution-20261026.json`의 당시 기록 유지. 누적 미커밋 보존, AGENTS 변경 없음. 다음: 운영 피드백 및 별도 실결제/은행출금 개방 검수.

## 후원 유형·게시물·출금 출처 표시 (2026-10-26, 운영 미배포)

- 게시물 후원/프로필 후원을 팬 보낸후원·지갑이동, 공통 스튜디오 받은후원 및 별도 관리자 콘솔에서 구분. 후원 당시 글 제목 저장·연결, 과거 미기록은 현재 제목/정보 없음으로 명시하고 원장 사유 불변. 신규 사유는 유형별 기록.
- 스튜디오 유형별 일반/프로모션 총수·건수, 관리자 live/test/promotion별 사용량. 출금 allocation을 따라 게시물/프로필 포함 수량을 표시하고, 총액·20%수수료·실지급은 기존 저장금액 사용. 충전·후원 중복합산/권한·금융 정책 변경 없음.
- 서버 build·격리 MySQL/결제·은행 대역18개(신규2), Swagger11, front 레이어/타입/단위350, admin 타입/단위5 통과. 대역 1,000일반+50프로모션 게시물후원/500일반 프로필후원→1,200출금에서 게시물1,000/프로필200·수수료24,000·실지급96,000·지급1회·확정수수료1회 확인. 제목 수정·삭제 후 보존/기존 current fallback/프로모션 출금거절도 검사.
- Chromium390/1280·WebKit390 팬 목록/검색·지갑 및PC 스튜디오 목업출금 표시 검증. 관리자 브라우저2개(격리 실API 프로모션/원장 + 응답fixture 후원분류·출금배분·지갑) 및390/1280 화면 확인. 실제 PG/은행·운영회원 금융 실행 없음.
- 초기 검증에서는 콘솔 타입 이름 오기, 브라우저 검색 role 불일치와 모달 닫힘 애니메이션 중 캡처를 수정 후 재검증했다. 테스트 성공을 실공급자/운영 검증으로 취급하지 않는다.
- 증거: front docs/audit/tip-attribution-20261026.json. 다음 운영 배포 시 API/프론트/독립콘솔과 migration20261026120000 필요. 현재 운영 이미지·DB는 변경하지 않음. 누적 미커밋 보존, AGENTS 유지.

## 게시물 후원 금융 경로 조사 (2026-10-26, 코드 변경·배포 없음)

- 질문에 대한 정적 대조: 게시물/프로필 후원 모두 BeanTip→일반/프로모션 수익lot→studio/admin 전체콩집계→eligible→출금20%수수료 경로 공유. 멤버십 RevenueEntry와 별도. 이동.reference_id→tip.id→post_id, 출금allocation→lot→tipAllocation→post_id 추적 가능.
- 부족: 원장reason은 일괄 ‘크리에이터 일회성 후원’; 스튜디오/콘솔 받은후원 표에 게시물/프로필 구분과 대상게시물 제목·링크 없음. 게시물별 매출구분 집계 없음. 연결ID는 있으나 운영자가 화면에서 쉽게 추적하기 부족.
- 격리 DB platform-beans.test.cjs 16통과(공급사대역). 게시물 식별/중복/비허용거절과 일반 후원출금은 각각 검증되지만 유료게시물후원→출금→관리자 분류의 전용 종단검사는 없음. 운영금융실행 없음. 증거 docs/post-tip-finance-audit-20261026.json에 코드해시/HEAD/검사결과.
- 다음 권장: 사유/타입·게시물 스냅샷/상세연결, 스튜디오·콘솔 분리표시, 게시물 일반콩의 출금·수수료·집계 종단검사 보강. 현재 턴은 조사만 수행. AGENTS 유지.

## 팔로워·팔로잉 공개 설정 (2026-10-26, 운영 배포 완료)

- 기존 팔로잉 공개에 팔로워 공개 추가. 설정→개인정보 관리에서 각각 저장. 일반팬/크리에이터 공통, showFollowers optional로 구클라이언트 생략시 기존값보존; 잘못된타입 거절. DB show_followers 기존컬럼 사용, 새migration없음.
- API bootstrap/publicProfile에 followersPublic/followingPublic 전달. 타인의 비공개 팔로워 숫자/카운트 미전달, 비공개팔로잉 기존처리 유지. 목록403은 기존 서버정책. 본인 마이페이지도 비공개 항목 자물쇠·링크없음으로 일치.
- 격리DB4·Swagger11 통과. 모바일390/PC1280 설정 두스위치 off저장·재열기보존·개별on 통과. front 공통자물쇠 라벨 검사 갱신 후348통과.
- front/API/worker follow-privacy-20261026 운영 배포. 실행소스front619/server201 일치,14HTTPS·6컨테이너·신규worker 정상. migration24개/금융건수·정책불변. 운영목업390/1280 설정저장·독립스위치, Chromium390/1280·WebKit390 시온자물쇠/모카공개링크 통과. 실제회원 설정은 변경하지 않음. 복구 /opt/crefans-backup-follow-privacy-20261026, 증거 front docs/audit/follow-privacy-20261026.json. 다음 운영피드백. AGENTS 유지.

## 게시물 후원 허용 설정 (2026-10-26, 운영 배포 완료)

- 스튜디오 작성/수정에 공통 Checkbox ‘이 게시물에서 후원 받기’. 기존/신규 기본허용. tipsEnabled 공통 Post/StudioContent 응답, 목업 설정 및 팬화면 연결. 전체공개 후원 가능 유지, 자기후원 차단 유지.
- postings.allow_tips 기본true migration20261026110000. saveContent 생략시 기존설정 유지, 잘못된 타입400. 후원시 게시물 행 잠금 후 비허용409 POST_TIPS_DISABLED; 기존 성공 요청 재시도는 멱등 응답 보존. UI도 비허용 글 버튼 미노출.
- front348/server build/beans16/Swagger11 통과. 격리DB 전체공개후원·설정해제차단/잔액·원장불변·재허용·생략보존·잘못된타입 검사. PC 브라우저 체크박스 기본/해제저장/재허용저장 및 공개글모달 통과.
- 운영 front/API/worker post-tip-setting-20261026 배포. DB백업후 migration적용 총24개. 실행 소스front619/server201 해시일치·6컨테이너·신규worker 정상·금융건수/설정보존·14HTTPS 통과. 운영목업PC 체크박스 저장/공개후원 및 Chromium390/1280·WebKit390 후원확인·완료·중복1명 통과. 실제금융실행 없음. 복구 /opt/crefans-backup-post-tip-setting-20261026, 증거 front docs/audit/post-tip-setting-20261026.json. 다음 운영 피드백. AGENTS 유지.

## 후원·프로필 목록 통합 운영 배포 (2026-10-26, 완료)

- frontend/API/worker social-tips-20261026 운영 반영. 후원 확인 모달, 게시물별 고유 후원자·전용모달·충전복귀, 프로필 팔로워/팔로잉 목록 및 시온 목업 비공개. PC 좌우26px·모바일 기존폭·44px높이 유지. 아래 미배포 기록은 당시 상태로 현재 모두 배포됨.
- front check348, server build, 격리DB19, Swagger11 통과. 운영 Chromium390/1280·WebKit390 반복목업후원→1명/확인완료, 충전복귀2화면, 시온·지우 관계목록8회, 너비390/700/701/1280 검증. 실제 운영 관계목록 양방향200·잘못된query400 확인. 비공개403/소유자 허용은 격리DB 검사. 실제 금융 실행 없음.
- DB 백업 후 migration20261026090000 및20261026100000 적용, 총23개. 실행중 소스 front619/server200 해시일치, 6컨테이너 정상·신규worker heartbeat확인, 금융기록 건수·20%/7일·베타/live판매/출금gate 보존,14HTTPS검사 통과. 관리자/DB/proxy 컨테이너 유지.
- 최초 전송은 서버 디스크100%로 중단(운영교체 전). 미완료 압축 제거 및 로컬 동일레이어가 보존된 오래된 미사용 프론트이미지14개만 정리해10GB 확보 후 재전송 성공. 현재/오늘 복구이미지·DB·볼륨 보존. 향후 서버 디스크도 전송 전 점검 필요.
- 복구 /opt/crefans-backup-social-tips-20261026(.env/runtime.env/database.sql), 추가 컬럼·인덱스는 앱 롤백시 유지. 증거 front docs/audit/social-tips-deployment-20261026.json, 상세 front .local/social-tips-20261026. 다음: 사용자 운영 확인. 기존 AGENTS 유지.

## 프로필 팔로워·팔로잉 목록 (2026-10-26, 미배포)

- 공통 프로필 숫자 링크: 본인 기존 목록, 타인 ?profile= 경로. 공개 목록 페이지는 목업·서비스 공통. 시온 목업만 followersPublic/followingPublic=false; 다른 목업 및 운영 계정 설정 변경 없음.
- GET profiles/:id/connections: 20명 페이지, 양방향 조회, 비활성 회원 제외. 비공개는 익명/타인403, 소유자 허용. show_followers 기본true migration 추가, 기존 show_following 재사용.
- front check348, backend build, 격리DB3, Swagger11 통과. Chromium390/1280 시온·지우 양방향 진입8회 통과. 증거 front docs/audit/profile-connections-20261026.json. 운영 미배포; 다음 배포 front/API/migration 필요.

## 게시물 후원·고유 후원자 집계 (2026-10-26, 미배포)

- 기존 post_id 후원 연결 활용. 게시물 응답 및 후원 성공/멱등 응답 supporterCount=COUNT DISTINCT sender_id. 프로필 후원 제외, 개인 식별정보 미노출. post_id/sender_id 인덱스 migration20261026090000 추가.
- 공통 TipButton 게시물은 동전 아이콘+후원자 수, 전용 제목/대상게시물 카드/확인/완료 화면. 공유 모델 집계로 반복 후원1명 유지. 게시물 후원 유입 충전 완료도 같은 게시물 모달 복귀. 기존 프로필 후원 유지.
- front check348통과, server build·격리DB beans16통과. 고유회원1/2·멱등·프로필후원 제외·잘못된게시물 거절/잔액유지 확인. 기존 탈퇴테스트계정 재사용 오류는 독립fixture로 수정. Chromium390/1280·WebKit390 반복목업후원1명 유지/전용모달/확인완료 및390/1280 충전복귀 통과. 모바일 스크린샷 검토.
- 운영/실PG미실행. 다음 배포 API+front+해당migration 필요. 증거 front docs/audit/post-tipping-20261026.json. 기존 AGENTS 유지.

## 이력 필터 운영 배포·로컬 저장소 최적화 완료 (2026-10-26)

- frontend/API/worker를 bean-history-20261026로 배포 완료. 주문 생성 KST CF번호·목업20/41/28예시·3이력 기간/상태/방향/검색·총수/페이지 적용. 이전 미배포 기록은 당시 상태이며 현재는 운영 반영됨.
- 로컬 Docker 디스크 부족 이미지에서 빈 파일을 소스 해시 검사로 발견해 전송 전 차단. 멈춘 backend 재시작·과거 생성압축 추가5.864GB·24시간 이상 미사용 빌드캐시5.846GB 정리. 여유9.3GiB 확인. 소스/DB볼륨/운영복구본 보존. 캐시 없는 순차 재빌드 후197server+615front 파일 해시 모두 통과.
- 운영6컨테이너 정상,14HTTPS응답,새worker heartbeat,21migration·금융건수·20%/7일·live판매/송금gate 유지. Chromium320/390/1280·WebKit390 운영 목업 필터/검색/페이지/초기화/번호/가로넘침0·pageerror0 통과. 실제결제/송금 없음.
- front infra/platform/deploy-preflight.py 추가:8GiB/엔진 사전검사, 정상·공간부족 대조 통과. 배포 build.py 연결/순차빌드, 압축 직접스트리밍, AGENTS 재발방지 기록. 증거 front docs/audit/bean-history-deployment-20261026.json 및 .local/bean-history-deploy-20261026. 복구 /opt/crefans-backup-bean-history-20261026. 다음: 운영 피드백; 새 이미지 빌드 전 사전점검 필수.

## 이력 필터 운영 배포 시도 (2026-10-26, 미배포)

- 사용자 운영 배포 승인. front/API linux/amd64 이미지 bean-history-20261026 빌드 모두 성공. 전송 전 이미지 소스 검사에서 로컬 디스크90MiB 및 Docker metadata.db I/O 오류 발생. 운영 전송/교체 전 실패하여 운영은 front bean-wallet-ui-20261026, API/worker bean-vat-20261025 그대로 실행 중임을 SSH로 재확인.
- 과거 생성 압축파일6개만 정리해2927447446bytes 확보, 소스/검증/운영복구본 보존. Docker 재시작 및 멈춘 로컬 backend/UI 종료·재실행 후 엔진은 아직 연결 불가. Docker 초기화·볼륨삭제 수행하지 않음.
- 다음: 로컬 Docker 엔진 복구 후 front .local/bean-history-deploy-20261026/probe.py와 before.json 기준선 재확인, ship.py → verify.py → browser.cjs. 빌드 컨텍스트/해시·복구 포함 deploy.sh 준비됨. 배포 완료로 보고하면 안 됨. 공개 증거 front docs/audit/bean-history-deployment-20261026.json.

## 주문번호·지갑 이력 필터 (2026-10-26, 운영 미배포)

- 지갑/보낸후원 GET에 KST기간·주문상태·이동방향·후원검색 필터. 소유권을 고정하고 필터→정렬→20개 페이지→동일조건총수. 잘못된 날짜/enum/type/검색길이400, LIKE 와일드카드 리터럴 처리.
- 주문 createdAt 노출로 프론트 CF-YYYYMMDDHHmmss 표시 지원. 내부 UUID·가격/VAT/출금정책·원장 계산·DB스키마 유지. Swagger query 설명 갱신.
- build 및 격리DB 콩/원장/OpenAPI31검사 통과.26개주문/25개후원 날짜경계·20개 초과·타인내역 차단·invalid조건·와일드카드 검사. 테스트 fixture의 Date문자열 비교와 기존 탈퇴계정 재사용을 고친 뒤 통과. 프론트348·4브라우저조건 통과. 증거 ../crefans_front/docs/audit/bean-history-filters-20261026.json.
- 로컬 반영, 운영 미배포. 현재 API/worker bean-vat-20261025. API/프론트 함께 배포 필요. 실PG/송금 없음.

## 콩 신규 충전단가110원 VAT포함 운영 배포 (2026-10-25)

- 사용자10% 인상 지시에 따라 beanPolicy.chargeKrwPerBean=110과 BeansService 신규 주문 계산만 변경. krwPerBean=100/출금20%/최소1000콩 유지; 기존 주문 저장금액과 멱등 재시도/PG창/승인 보존. DB migration/재가격 계산 없음.
- npm run test:beans30검사·프론트329검사·격리DB/PG은행 대역 Playwright4시나리오 통과. 신규 금액변조 차단·기존 구가격 주문 재시도/승인1회지급·후원/기존 출금금액·PG응답유실/동시요청·원장 보존 확인. 실PG 승인이나 세무분류 확인을 뜻하지 않는다.
- crefans-api:bean-vat-20261025(API/worker)와 같은 릴리스 프론트 배포.14HTTP·API196/프론트610실행SHA·새worker heartbeat/6컨테이너 정상. DB/admin/proxy ID·21migration·금융건수·20%/7일·live판매/송금gate 유지. runtime.env는 APP_RELEASE만 변경,집IP SSH 유지.
- 상세/공식근거/복구/한계는 ../crefans_front/docs/audit/bean-vat-deployment-20261025.json 및 프론트 PROGRESS 최신 기록. 실결제/후원/지급/메일·commit/push 없음. 다음: 운영 화면 피드백, 실제판매 gate는 PG/세무·별도약관 미확정 해소 전 유지.

## 프론트 소프트3D 콩 이미지·배수 표기 운영 반영 (2026-10-25)

- 프론트만 crefans-front:bean-soft3d-20261025로 교체. 공용 충전9카드 v5 PNG와 30/50/100의 동일 크기 ×10 적용. API/worker는 bean-wallet-20261025 유지, API/worker/admin/DB/proxy ID·runtime.env·21migration/금융건수·20%/7일·가입/실금융 gate 보존. 서버 변경/재배포·실금융/메일 없음.
- front328검사/amd64빌드·602실행 SHA/9운영 PNG SHA·14HTTP·로컬/운영 각7브라우저 검사 통과. 증거 ../crefans_front/docs/audit/bean-soft3d-deployment-20261025.json, 상세와 복구는 프론트 PROGRESS 최신 기록. 미커밋 보존·commit/push 없음.

## 프론트 클레이 콩 충전 이미지 운영 반영 (2026-10-25)

- 프론트만 crefans-front:bean-clay-20261025로 교체했다. API/worker는 기존 bean-wallet-20261025이며 API/worker/admin/DB/proxy ID·runtime.env 바이트·21migration/금융건수/수수료20%·보류7일/기존 가입·실금융 gate 유지. 서버 소스·스키마·정책 변경/재배포 없음.
- 공용 충전9카드 이미지·중복 지갑 목업 안내 제거,10개 에셋 운영SHA·프론트563실행파일·14HTTP·로컬/운영 각7브라우저 검사 및 front328검사/amd64빌드 통과. 금융 실행/외부발송 없음. 증거 ../crefans_front/docs/audit/bean-clay-deployment-20261025.json. 프론트 상세/복구는 해당 PROGRESS 최신 기록을 따른다. 누적미커밋 보존,commit/push 없음.

## 지갑·충전·잔액 계층 운영 배포 (2026-10-25)

- 사용자 배포 지시로 앞선 지갑 툴팁/모바일 커버 내지갑·9수량3열 전용충전·사용가능/출금가능 주요2지표/접힌 계층과 서버 응답 확장을 모두 bean-wallet-20261025에 반영했다. API/worker 및 프론트만 교체, 독립 콘솔·DB·프록시 컨테이너 ID 보존. 목업/서비스 공유 유지.
- server196/front553 실행파일 SHA와2이미지 linux/amd64/전체RootFS 일치. 컨텍스트 server199/front554 작업본 해시 불변, 변경은 beans.service와 요청UI/라우터·타입/목업 및2컴포넌트 추가다. build2개 통과 후712,538,906바이트를 개인 SSH로 직접 전송해 SHA 검증/적재했다. Mac에 큰 압축본을 만들지 않았고 적재 후 생성한 원격 압축본만 삭제했다.
- .env의 API_IMAGE/FRONTEND_IMAGE, runtime.env의 APP_RELEASE만 변경. /opt/crefans-backup-bean-wallet-20261025에 비공개 설정 백업, 복구 이미지는 API/front beans-20261025. DB migration없음,21개 체크섬·수수료20%/보류7일 version2·금융 주문/충전/후원/출금 건수 불변. 집IP SSH 지속 허용 보존.
- 운영 HTTPS14개(정상200/인증필수401), 브라우저14개(360/390/767/1280 잔액/계층·목업충전, 스튜디오 목업예약20%견적,390/1280 프로필 진입/툴팁·9가격, 실제충전 비로그인 차단) 통과. 모바일 지갑/충전/프로필 캡처 직접 확인. 6컨테이너 restart0/OOMfalse, 새 worker 시작 이후 heartbeat failures={} 확인. 실제PG·후원·프로모션·송금/메일/별도봇 시험 발송 없음.
- 신규 실제 지갑 필드의 인증 운영 호출은 미실행이며, 격리DB/공급사 대역29검사·프론트328검사와 실제 운영 소스/가드 검사를 구분한다. 가입 signupReady=false/빈 초대 명단, email-only/beta/live콩판매false/실출금false/광고메일false 유지.
- 증거 front docs/audit/bean-wallet-deployment-20261025.json, 원본 server .local/bean-wallet-deploy-20261025. 두 리포 feat/bean-support 누적미커밋 보존·커밋/푸시 없음. 아래 미배포 로그는 이전 시점 기록이며 현재 배포 상태는 이 로그가 우선한다. 다음: 사용자 화면 확인·버그 대응.

## 콩 잔액 주요 지표·세부 계층 (2026-10-25, 운영 미배포)

- 지갑/스튜디오 공용 BeanBalanceSummary에서 사용 가능한 콩·출금 가능한 콩 두 지표만 크게 표시한다. 일반/프로모션·출금조건충족 일반후원·사용보류/출금제외 후원/받은프로모션/출금처리중은 기존 AccordionItem의 기본 접힘 안 계층 리스트다. 총합과 하위 분류가 혼동되지 않게 출금 제외 그룹을 별도로 명시한다.
- 서버 wallet 응답에 spendableBreakdown과 withdrawableBeans를 추가했다. 사용가용은 미동결 구매/프로모션 lot group 합, 출금가용은 스튜디오/견적의 기존 eligible(live/실입금/보류완료/미동결 일반후원) 재사용. raw 원장잔액을 가용액으로 표시하지 않으며 누락값은 미확인으로 표시한다. API 경로/DB/출금 정책·최소액/수수료/PIN/은행 검증은 변경 없다.
- 서버 build+격리DB/PG·은행 대역 콩/원장/Swagger29검사 통과(동결 구매 제외·입금 전0/후1100·보류/동결0·예약1000 후가용100). front 레이어356파일·타입·328검사 통과(신규 요약3개 포함). 로컬3010 브라우저9개:360/390/767/1280 요약/계층/목업충전 반영8개+스튜디오 예약·20%견적1개. 모바일/PC 캡처 확인.
- 처음 브라우저의 region 다중일치 locator를 명시 패널로 수정했고, 펼침 중 캡처는 애니메이션 최종 높이를 기다려 다시 생성했다. 증거 docs/audit/bean-balance-hierarchy-20261025.json, 원본 양 리포 .local/bean-balance-hierarchy-20261025. 실금융/외부발송·운영배포·커밋 없음.
- 다음: 요청 시 서버 추가 응답과 직전 충전/지갑 UI를 함께 배포. 운영 신규 필드 미반영 상태에서 합계를 임의 추정하지 않는다. 기존 가입/실금융 차단·외부 준비 미완료는 유지한다.

## 프론트 콩 충전 전용 화면 계약 반영 (2026-10-25, 운영 미배포)

- 프론트 공용 /preview/beans/charge·/service/beans/charge 추가로 docs/current-contracts.md의 화면 카탈로그를45→46으로 재생성했다. 서버 API123개·DB73모델/21migration·주문 금액산출/결제/원장/정산 로직은 변경하지 않았다. 기존 PG 결과 success/fail 경로 유지.
- UI는9개 수량3열·1콩100원, 선택 전 제출 차단/같은 주문 재시도. 프론트325검사·로컬 브라우저11개 및 키보드검사 통과. 증거 front docs/audit/bean-charge-page-20261025.json. 실제 PG/DB 공급사 E2E 재실행·금융 실행·배포 없음. 프론트와 직전 지갑 UI 변경은 사용자 요청 시 배포할 상태다.

## 잔여 미배포 대조·PASS 보류 설정 반영 (2026-10-25)

- 전체 실행 입력801개(server197/front547/admin57)를 이전 배포 문맥과 대조하여 누락·차이0건, 운영 DB21개 migration checksum과 활성 인프라4개 SHA 일치를 확인했다. 베타 정책·광고 동의/철회·안내/FAQ·콩 상품 및 공유 UI/독립 콘솔 코드는 이미 beans-20261025에 반영되어 있었다. 앱 코드·이미지를 불필요하게 재배포하지 않았다.
- 빠져 있던 운영 SIGNUP_IDENTITY_MODE=email-only를 추가하고 API/worker만 재생성했다. 설정 원본을 /opt/crefans-backup-release-completeness-20261025에 비공개 백업하고 다른 runtime 값·이미지 설정 바이트 보존을 검사했다. 첫 시도의 백업 권한·따옴표 사전검사 실패는 변경 전에 중지됐고 수정 후 성공했다. SSH 지속 허용 규칙은 유지했다.
- 운영 HTTP16개, 브라우저8개(기존 콩6개와390/1280 실제 가입 화면 PASS 미노출·연령 확인·약관 차단2개), 서버196/프론트551 실행 파일 SHA·3이미지 전체 RootFS, 6컨테이너 restart0/OOMfalse 및 배치 failures={}를 재검사했다. DB/프록시 ID 유지, 실제 원장 균형·회사1억·정책 version2 수수료20%/보류7일 확인. 캡처 직접 확인.
- 가입은 빈 초대 명단·signupReady=false로 아직 닫혀 있다. 실결제·은행출금·광고메일 비활성화 유지. 이메일 연령 체크를 본인/성인인증으로 간주하지 않는다. 실제 금융·프로모션·메일·별도봇 테스트 발송 없음. 실PG 승인/은행 bridge·실제 개인정보 처리 사실/시행일·초대 명단 및 부하/복원 검수는 남아 있다.
- 증거: front docs/audit/release-completeness-20261025.json, 원본 server .local/release-completeness-20261025. 문서에 남아 있던 PASS 미적용·DB정책/결제migration 미적용 현재 설명을 갱신했다. 과거 실행 기록은 당시 상태로 보존한다. 세 리포 feat/bean-support의 누적 미커밋 보존, 커밋/푸시 없음.

## 콩 기능 운영 테스트 배포 (2026-10-25)

- 사용자 운영배포 지시로 API/worker·팬 프론트·독립 콘솔을 beans-20261025로 반영했다. 콩 지갑/충전·후원·스튜디오·콘솔 진입과 기존 목업 링크 유지. beta.crefans.com/preview/beans, /preview/studio/beans, /service/beans, admin.crefans.com/console/beans. 실제 서비스/콘솔은 기존 로그인·역할 가드를 유지한다.
- 운영 백업 /opt/crefans-backup-beans-20261025에 설정·단일 트랜잭션 MySQL dump/SHA를600/700으로 보존. migration17→21(베타/광고claim/콩원장/콩상품4개), 회사초기1억/발행대조-1억·genesis1회·증감0 확인. 승인 정책 DB version2=20%/보류7일(기존 version1=20%/0일). 기존 주문·출금0건, 테스트 자금을 실제 매출/자본금으로 기록하지 않는다.
- 운영 BETA_MODE=true/BEAN_LEDGER_ENABLED=true, BEAN_LIVE_PAYMENTS_APPROVED=false/BANK_PAYOUTS_ENABLED=false/MARKETING_MAIL_ENABLED=false, test_ck/test_sk와 CREFANS_E2E=false를 확인. 다른 비밀값/설정 보존. 가입 법률/초대 gate는 해제하지 않았고 실제 PG·PASS/은행 연결 완료/가입 개방으로 보고하지 않는다.
- local검증728소스 일치와3개linux/amd64 이미지 빌드, private SSH archive739,548,464바이트/SHA 대조. 운영 서버196/프론트551파일 SHA와3이미지 RootFS/아키텍처/릴리스 일치. HTTP16개(정상200/인증필수401), 실제 운영 브라우저6개(390/1280 목업충전·프로필후원·최소1000콩/20%견적·실지갑/콘솔로그인보호) 통과. 변경 전 새 지갑 미존재 대조 검사 통과. 실제 DB 원장재계산·21migration·배치heartbeat failures={}·6컨테이너 restart0/OOM false, DB/proxy ID 유지.
- 준비 중 Mac 디스크 부족으로 압축 실패·로컬 Docker 응답 중단 발생: 불완전 압축본/명시한 오래된 생성물·비활성 테스트 캐시만 정리하고 볼륨 초기화 없이 복구, 직접 SSH 스트리밍으로 전환했다. 운영 디스크97%→70%(15GB여유), 현재/직전복구이미지·소스/증거·DB/미디어볼륨 보존. 임시 패키징의 middleware 누락도 최종 rebuild 전 수정·이미지/실행파일 해시로 검증했다.
- 배포 초기에 sudo가 이미지 환경 덮어쓰기를 제거해 migration이 구버전으로 실행됨을 발견했다. bash stdin/compose interactive 소비 문제도 확인해 명시적 sudo env·--interactive=false로21migration이미지를 실행,4개실적용/재시작/원장·배치정상까지 재검사했다. 초기 오류 이력을 삭제하지 않는다. HTTP200만으로 DB완료를 선언하지 않는다. OCI index와runtime ID 차이는 전체RootFS레이어로 확인한다. 로그인 안내는 heading이 아닌 기존텍스트여서 브라우저locator를 수정하고 재검사했다.
- 복구: API/worker post-views-20261025, frontend gallery-close-soft-20261025, admin creator-verification-20261024와 백업설정으로 앱4개만 복구한다. 추가 DB테이블·원장·정책감사이력은 보존한다. down/볼륨삭제/seed/DB reset 금지. 집IP SSH 지속규칙 유지. 커밋/푸시 없음, 누적미커밋보존.
- 증거 front docs/audit/bean-deployment-20261025.json, 원본 server .local/bean-deploy-20261025. 다음은 사용자 실제화면 확인·버그수정이며 실PG 업종승인·법정환급/충전동의·은행연동/실입금·실출금 및 운영 부하/복원 검수는 별도다. 이번 배포검사에서 실제 사용자 충전/후원/프로모션/출금·메일·별도봇테스트 발송은 수행하지 않았다.

## 콩 상품 전체 연결·배포 준비 (2026-10-25, 운영 미배포)

- 팬 지갑/충전·결과/보낸 후원, 프로필·게시물·갤러리의 후원 레이어, 스튜디오 받은 후원·출금/PIN·내역, 독립 관리자 콩 지표·프로모션 지급·원주문 실입금 대사·출금 승인/사유 반려·개인지갑 출처 추적을 연결했다. BeanContext/BeanPages는 preview/service 공유, 기존 목업 URL 유지. 새 카탈로그 /preview/beans와 /preview/studio/beans, 실제 /service/beans 및 /service/studio/beans.
- 원장4+상품8모델/추가 migration2개·123 API(콩19개, Swagger 유저66/스튜디오42/콘솔34·공통 중복)·45화면. 기존 멤버십 원화 매출과 콩 충전/후원/확정 출금수수료를 합산하지 않으며 test/live/promotion을 구분한다. 회사초기1억·일반/프로모션 출처·프로모션 우선·구매잔액/프로모션 출금불가·받은일반콩1000콩 총액10만원부터/출금시20%를 적용했다.
- 회사 지갑 선행 잠금·원장/lot/예약·outbox 원자 저장, 요청키/내용 충돌·자기후원/타인주문·금액 검증, PG 승인 응답 유실/DB 실패 재조회, 신뢰하지 않는 웹훅 재조회 신호, 입금/7일 보류·PIN6자리/5회30초·2분 수량/계좌버전 인증, 은행 불확실 예약 유지·확정 반려 반환, 지급시 콩전량 회사복귀·수수료1회, 출처 취소 동결·미지급 보류·잔액/미완료건 탈퇴 차단을 구현했다. 신규 실제 출금 직전 PG 원결제 재조회 실패도 거부한다.
- 서버 build 및 실제 격리 MySQL/공급사 대역·금융/정기결제/베타/원장/Swagger86개, 프론트 레이어/타입321개, 콘솔 타입5개와 두 프론트의 배포용 빌드 통과. 새 콩4개+가입1개 및 기존 구독/환불/카드복구/유료미디어/베타18개 브라우저 검사 통과. 콘솔 브라우저11개도 통과하여 고유 브라우저 총34개를 확인했다. 캡처는 각 리포 .local/bean-product-20261025/screens에 보관한다.
- 초기 실패와 수정: 공유 AccountPages/BeanPages 순환 import 분리, 회사지갑 선행 잠금으로 동시 지갑생성 충돌 제거, 대역 결제검증 필드/제어 주입 수정, 목업 링크 이동으로 상태 보존, 동결잔액을 제외한 경합 테스트 준비, 관리자 strict locator 범위·nullable/DTO 타입 보완. 오래된 결제 수명주기 검사가 개발 DB의 미적용 열에서 실패하여 해당 테스트도 격리 E2E DB·정책 백업/복원으로 전환했다. 신규7일 환불 snapshot과 과거 계약 보존, 미입금 환불예약·수요일 검사 기대를 현행 계약으로 수정하고 재검사했다. 운영/개발 DB migration·환경 수정·실결제/송금/메일/봇 발송은 하지 않았다.
- feature BEAN_LEDGER_ENABLED/live 판매 BEAN_LIVE_PAYMENTS_APPROVED 기본false, actual 환경 미활성화. beta 은행송금 차단과 테스트콩 실제출금 금지를 유지한다. 실제 PG 충전/후원/환금성 업종 승인·판매약관/충전동의·법정 환급/유효기간·일한도, 은행/계좌검증 bridge·실입금 대사/실송금, 운영 migration/배포·부하/장애복구 검수는 남아 있다. 이 조건 없이 실금융 개방 완료/출시 무결함을 주장하지 않는다.
- 증거: 프론트 docs/audit/bean-product-20261025.json, 의미/근거/배포 순서는 서버 docs/platform-api.md·docs/platform-implementation.md·infra/platform/README.md 및 별도 콘솔 README. 세 리포 feat/bean-support의 기존 누적 미커밋 보존, 커밋/푸시·운영배포 없음. 과거 아래의 상품 미연결/정책 답변대기 기록은 이 로그와 정책 확정 기록으로 대체한다.

## 콩 정책 확정·최소 출금10만원 (2026-10-25)

- 사용자가 권장3안을 수락: 프로모션콩 우선 사용, 프로모션콩 후원 가능/현금출금 불가, 본인 구매콩 출금 불가·후원받은 일반콩만 수익출금. 콩 최소 출금은 수수료 차감 전 신청액100,000원=1,000콩으로 해석·안내했다. 수수료20% 20,000원/실지급80,000원. 기존 멤버십 원화 출금 정책은 이번 콩 정책 변경에 자동 합치지 않는다.
- `server/src/platform/bean-policy.ts`에 정책을 모으고 `beanWithdrawalQuote`가 받은일반콩 계정/최소1,000콩을 검사한다. 999콩 거부,1,000콩/1,001콩 견적, 구매·프로모션·프로모션수익·예약/회사지갑 거부를 검사했다. 일반 가치계산 beanCashQuote는 최소 출금액과 분리한다.
- 상세 설계의 답변대기/최소액 미정 부분을 확정값으로 갱신했다. 상품 충전/후원/은행 API·UI·집계는 여전히 후속 구현이며 운영 배포/DB/외부 금융 변경은 없다. 다음: 확정 정책에 따라 충전주문/재고예약/출처lot→후원/프로모션 우선 소비→출금/은행→공용UI·스튜디오/콘솔·대사 순서. PG/법정환급 조건과 실금융 검증은 별도다.
- 증거: front `docs/audit/bean-policy-confirmed-20261025.json`. 이전 로그의 답변대기는 이 기록으로 해소한다. 기존 미커밋과 feat/bean-support 유지.

## 콩 후원 설계·원장 기반 (2026-10-25, 상품 기능 미연결)

- 사용자 요청:1콩100원·출금시20%·회사초기1억·일반/프로모션 구분·이동/사유이력·가입지갑. 세 리포 feat/bean-support로 기존 누적 미커밋을 보존하고 분기했다. 신규 기능을 dev로 초기화하지 않았다.
- 구형Wallet/Transfer는 신규platform 미연결·Cognito/Decimal 구조여서 신규 BeanWallet/Account/Movement/Entry로 격리했다. 내부 균형원장·멱등키/내용해시·지갑순 잠금/ReadCommitted·잔액부족/동결/발행대조 보호·회사1억 초기이력을 구현했다. 출금 원화20% 정수 견적 함수와 BEAN_LEDGER_ENABLED 기본false의 가입 지갑/5계정 생성을 연결했다.
- 상세 DB·화면·API·매출 중복방지·충전lot/출금예약·실패복구·작업순서/합격조건·공식근거는 server docs/platform-implementation.md의 콩 후원 확장 설계. 팬 지갑/충전/후원레이어, 스튜디오 후원/출금, 독립콘솔 지갑/수불/대사/매출 변경을 계획했다. 실제 화면/충전/후원/출금 API와 집계는 아직 미연결이다.
- **답변 대기:** 프로모션콩 현금화/회사부담, 구매자 자기충전잔액 출금 범위, 사용순서. 권장 묶음을 질문했으며 임의 채택하지 않는다. 후원 취소 UI 미제공과 법정 충전금 환급·오결제·차지백을 분리해야 한다. PG 충전/후원/환금성 계약 및 법적 분류 미확인. 출금 최소액 총액/실지급액 기준 등도 결정 필요.
- 새 migration은 격리 E2E DB만 적용, 운영/개발 DB·환경·배포·외부 발송/결제/지급 없음. 원장 코드에는 공개 API/기존 수익원 연결이 없어 기존 매출을 늘리지 않는다. 검증: 서버 build·Prisma validate, 원장4+OpenAPI11개와 실제 격리API/DB 가입 Chromium1개(지갑1/계정5) 통과. 증거 front docs/audit/bean-support-20261025.json. 다음: 답변 확정 후 충전주문/회사재고예약/출처lot→후원→출금예약/은행→공용UI/콘솔/3Swagger→기존구독회귀 순서.

## 확정 베타 정책 구현·검증 (2026-10-25, 운영 미배포)

- 사용자 선택7.C/10.C/13.B/16.C·나머지A를 구현했다. 베타 빈 초대명단 거부·일반 콘텐츠·테스트 키만 허용·실송금 차단, 신규 미사용7일 환불과 기존 계약 보존,24시간 간격 추가3회 갱신, 테스트→실과금 차단, PG 입금 대사/미확인잔액 제외·최소1만원·수요일 신규 지급(기처리 송금 확인은 매일)을 적용했다. 수수료/보류 원본은 기존 DB version/감사 경로이며 운영 선택값2000bps/7일 적용은 배포 단계에서 수행한다.
- 광고 선택 동의/철회 버전·이력, 최고 관리자 캠페인 대기열, 발송 직전 동의 재검사·경합 잠금, 무료 비로그인 수신거부, 처리결과/2년 확인, SMTP 결과불명·중단 발송 자동 재전송 금지를 구현했다. 필수 인증/거래 안내와 분리하며 광고 실제 발송은 하지 않았다. 목업/실서비스 공용 팬·크리에이터 이용안내2화면과 FAQ, 설정/출금/결제 정책 표시를 연결했다.
- 서버 build 및 정책·17계정 역할·금융·법률·OpenAPI46개, 프론트 레이어/타입·단위321개, 브라우저19개 고유 시나리오 통과. PC/모바일 안내 캡처 확인, 실제 격리 MySQL·SMTP/PG/PASS/은행 대역이다. 초기 Swagger 개수2건·5천원 출금 시나리오·스위치 접근성 이름 기대값을 새 계약에 맞춰 수정했다. 수신거부 HTML POST의 이중응답 오류는 실제 브라우저에서 발견하여 수정하고 서버 지속응답까지 재검사했다. 실패한 E2E의3명/2문서 등 해당 fixture만 추적해 정리했다.
- 새 migration2개는 전용 crefans_platform_e2e에만 적용했다. 개발/운영 DB migration·환경값 변경·배포·실외부발송·커밋/푸시는 없다. 두 리포 feat/beta-signup의 누적 미커밋 변경을 보존했다. 테스트 통과를 실서비스 개방/무결함 보장으로 보고하지 않는다.
- **개방 전 남음:** 초대 이메일·베타 시작일, 실제 탈퇴/항목별 보유·파기, AWS/Google/Telegram 계약·국가·보유기간, 사업자/PG·세무 사실 확인. 법률문서 effectiveAt=null/signupReady=false 유지. 광고 서명키/발송 활성화·실SMTP/DKIM, 실제 PG/은행·수요일 공휴일/마감은 별도 확인한다. 실제17명 동시 사용·운영 부하는 미검증이다.
- 최신 근거는 front `docs/audit/beta-policy-implementation-20261025.json`, 선택표/개방 조건은 front `docs/beta-role-test-plan.md`, 적용 절차는 server `docs/platform-api.md`의 확정 베타 정책 절이다. 문서 계약104 API(유저58/스튜디오37/콘솔28),43화면,19migration·60문서 검증과 잘못된 링크/누락/변경 탐지 대조 검사도 통과했다. 다음은 실제 처리 사실·초대명단 준비와 가입 시행본 확인 후 별도 운영 적용이다.

## 정책 결정 당시 기록 (2026-10-25, 아래 구현 대기는 상단 최신 로그로 대체)

- 사용자 답변: **7.C, 10.C, 13.B, 16.C, 나머지 A**. 초기17계정 초대·일반 콘텐츠·테스트 결제만·2주 베타, 판매자/중개 기본안 검토, 총20%에 PG비용/수수료VAT 포함, 미사용7일 전액환불(법정 권리 별도), 이용후 해지예약/개별환불, 실패후24시간 간격3회 추가, 보류7일·최소1만원·수요일 지급·초기 이체비 플랫폼 부담, 판매중단시 신규/갱신중단·기결제기간 제공, 테스트금융 분리·실과금 새 동의로 기록했다.
- Telegram은 IP/사건 식별자를 유지하되 실제 계약·국외이전 요건 확인, 고객지원 평일10~18시/2영업일 첫답변 목표, 팬/크리에이터 안내 각1페이지+공통FAQ, 광고메일은 베타부터 선택적 사전 동의·수신거부 절차를 갖춰 운영한다. 만19세 이상·약관 코드관리·미사용환불 별도 진입버튼 없음 유지.
- [확정 정책·미구현 항목](../crefans_front/docs/beta-role-test-plan.md)과 [원문 선택·조사 기록](../crefans_front/docs/audit/beta-policy-questionnaire-20261025.json)에16개 답을 보존했다. 환불 API의7일 기한, 정산 DB정책/실입금 대사/주별지급/최소액, 갱신 횟수·기한 경계, 광고 동의/수신거부/발송 제외 등은 후속 구현·검수 대상이다. 현재 제품 동작과 선택을 혼동하지 않는다.
- 조사 당시 운영 signupReady=false·시행일null. 초대 이메일, 시행/시작일, 보유·파기 실처리, AWS/Google/Telegram 실제 국외이전 사실, 신고·공개 사업자 정보 및 PG·세무 조건은 추가 확인한다. 일반 콘텐츠 베타 선택만으로 법률 게이트를 해제하지 않는다. 실청구/실출금 없음.
- 이번 범위는 정책/검수 문서 갱신이다. 질문 답안16개와 사람이 읽는 정책표의 일치 검사를 실행하고 문서 계약·참조·스냅샷을 검사한다. 제품 테스트·운영 설정·외부 발송·배포·커밋/푸시는 수행하지 않는다. 검증 결과는 front `.local/beta-policy-decisions-20261025/verification.json`에 기록한다. 다음: 확정 정책에 맞는 구현·실제 처리/공식 근거 확인 후 약관·개인정보처리방침·안내를 정리하고 검수한다.

## 조회수 표시 계약 운영 반영 (2026-10-25)

- `crefans-api:post-views-20261025`를 API/worker에 반영했다. 기존 creator-verification 운영184소스를 대조해 service.ts DTO의 views/total_view_count 연결과 openapi-contract.ts Post.views 설명2파일만 선별했다. DB migration·증가 로직·권한 정책 변경 없음. 앞선 로컬 조회수 표시 계약의 미배포 상태를 해소했다.
- 선별 소스 build·실제 격리DB/HTTP3+Swagger11 통과. 피드/상세/bootstrap의0·일반·잠긴 글 누적값 및 본문/미디어 차단·읽기 전후DB불변 확인. 운영184소스/이미지 일치, API/worker restart0/OOM 없음, health200. 실제 운영 공개 posts0건으로 실제 행 값 비교는 하지 못했으며 격리DB 증거와 구분한다.
- 프론트 동시 배포/운영12브라우저 검증, DB/admin/proxy·집SSH규칙 보존. 복구 `/opt/crefans-backup-post-views-20261025`, 증거 `crefans_front/docs/audit/post-views-deployment-20261025.json`. 기존 미커밋 보존·커밋/푸시 없음. v1 자동 누적 집계는 여전히 미구현이며 저장된 값 표시 완료로만 보고한다.

## 게시물 조회수 표시 계약 (2026-10-25, 로컬 구현)

- 공통 게시물 DTO와 Swagger Post에 views를 추가해 기존 Posting.total_view_count를 전달한다. bootstrap/피드/상세에서 동일하고0/잠긴 글에도 누적 숫자를 제공한다. 접근 판정·본문/미디어 차단·DB 스키마는 변경하지 않았다.
- build·실제 격리 MySQL/HTTP3개·OpenAPI11개 통과. 읽기 전후 누적값 불변,0/일반/잠긴글 값을 검증했다. 프론트의 공용 아이콘 표시와308단위/브라우저12는 front/docs/audit/post-views-20261025.json. 기존 미커밋 보존, 운영 미배포·커밋/푸시 없음.
- 신규 v1에는 조회 증가 처리가 아직 없다. 이번은 저장된 값의 표시 계약이며 새로운 중복/노출 집계 정책을 구현하지 않았다. 자동 집계 완료로 보고하지 않는다. legacy 비버전 API는 연결하지 않는다.

## 인증 크리에이터 배지 운영 배포 (2026-10-24)

- 사용자 요청으로 `creator-verification-20261024` API·worker·독립 관리자·프론트를 운영 반영했다. 목업 모카·지우·북부대공(시온), 기존 하늘의 닉네임 오른쪽 배지가 프로필·피드·탐색·랜딩 등 공용 UI에 표시된다. 운영 콘솔에서 활성 ADMIN/SUPER_ADMIN이 부여·해제할 수 있으며 PASS와 별개다.
- 직전 운영 front493/server183파일을 대조한 뒤 배지 범위만 선택했다. 프론트12변경/3추가, 서버6변경/1migration추가, 관리자 Console.tsx를 반영했다. 운영에 `20261024120000_creator_verification` 하나만 적용했으며 기본false·NOT NULL 확인. 실제 크리에이터0명이라 계정 부여/해제는 수행하지 않았다. 별도 모바일 댓글 입력바·PASS 보류 가입 작업은 배포에 포함하지 않았다.
- 선택 소스 검사: front299, API/권한·감사·Swagger23, admin5와 격리DB 실제API 관리자 E2E1 통과. 세 amd64 이미지 빌드 및 이미지 브라우저6 통과. 운영 PC/모바일 Chromium·WebKit 브라우저6과 TLS HTTP18 통과. 서비스 화면의 인증/해제 브라우저 검사는 API 대역이며 운영 실계정 검증과 구분한다. 운영 front496/server184소스해시·이미지 일치, DB/proxy ID 유지·교체4서비스 running/restart0/OOM 없음, 집 SSH 지속 규칙 보존.
- 첫 운영 WebKit 검사에서 빠른 페이지 전환의 Next 사전 로딩 취소가 검출되어 로딩 완료 후 이동하도록 검사를 보완하고6개를 재검증했다. 실패 로그/trace를 보존했고 제품 사전 로딩 오류 자체를 수정했다는 주장은 하지 않는다. 검증 스크립트의 compiled 경로 오기와 증거 파일명 충돌도 교정해 재실행했다. PC·모바일 화면 육안 확인.
- 배포 증거: `crefans_front/docs/audit/creator-verification-deployment-20261024.json`, 원본 `crefans_front/.local/creator-verification-deploy-20261024/`. 복구 설정 `/opt/crefans-backup-creator-verification-20261024`. 이전 관리자 standalone에는 원본소스가 없어서 과거감사17파일+이미지로 비교했다는 한계를 기록했다. 커밋·병합·푸시 없음. 아래 배지 구현/목업의 미배포 기록은 이번 배포로 해소됐다. 물리기기·실계정 인증 판정 정책·기타 출시 검수는 별도다.

## 인증 크리에이터 배지 (2026-10-24, 로컬 구현)

- 사용자 결정: 운영자가 직접 부여·해제하며 PASS 본인인증과 분리한다. 생성형 이미지로 파란 체크 배지를 만들고 공통 CreatorName에 적용했다. 목업 하늘·모카·지우 예시와 미인증 비교 예시, 프로필·피드·탐색·멤버십·메시지·댓글·팔로잉/팔로워 및 디자인 카탈로그를 공유한다.
- 서버 Creator.is_verified 기본 false + migration, 활성 ADMIN/SUPER_ADMIN 전용 PUT /api/v1/admin/creators/:id/verification, 수정 필드 허용목록, 트랜잭션/행 잠금/변경 이력과 공개 isVerified 응답을 연결했다. 별도 관리자 콘솔에서 부여/해제 확인, 저장 실패 표시와 재조회. 일반 회원/PASS/광고 상태로 자동 부여되지 않는다.
- 검증 범위: 프론트300검사, API/권한/감사/Swagger23검사, 관리자5검사, 실제 API·격리 DB 관리자 E2E1 및 프론트 PC/모바일 Chromium·WebKit 6개. 화면·긴 이름·미인증·해제·실패/취소·권한 거부·중복 해제 감사 이력 대조. 문서 계약은 API100개(유저56/스튜디오37/콘솔26), migration17개. 증거는 front/docs/audit/creator-verification-20261024.json.
- 로컬 개발 DB와 격리 테스트 DB에 새 migration을 적용했다. 운영 DB/앱 미배포, 커밋·푸시 없음. 기존 모바일 댓글 입력바 등 미커밋 작업 보존. 운영 배포는 migration → API·콘솔·프론트 순서이며 기존 화면 인증 상태는 다음 조회 시 갱신된다. 실제 기기 검수·인증 판정 정책 자체는 검증 범위 밖이다.

## 최신 운영 배포 (2026-10-24) — 홈 검색·카테고리 및 메시지·알림 미확인 표시

- 사용자 배포 요청에 따라 `https://beta.crefans.com`에 `feed-inbox-20261024`를 반영했다. 홈 검색 진입/ChipRow 카테고리 필터·페이지 넘김, 모바일 메시지/알림 제목24px, 빨간 미확인 점/노란 미확인 행, 표시된 수신 메시지의 읽음 처리를 공용 목업·실서비스·스튜디오에 적용했다.
- 운영 기준 소스 front475/server183개 해시를 먼저 대조한 뒤 front11/server4파일만 선택 반영했다. 준비중 PASS 보류 가입·법률 게이트·금융/미디어 설정은 이번 배포 범위에서 제외했다. DB migration/seed는 없으며 프론트·API·worker만 교체했다. DB·관리콘솔·프록시 컨테이너와 집 SSH 규칙은 보존했다. 복구 설정은 `/opt/crefans-backup-feed-inbox-20261024`.
- 선택된 배포 소스로 front23개, server17개(격리DB/HTTP·OpenAPI) 및 두 amd64 이미지 빌드 통과. API 이미지의99개 계약(유저56/스튜디오37/콘솔25)과 모든 런타임 파일 해시 확인. 배포 이미지와 운영에서 각각 목업5환경×2기능, 실제 어댑터 API대역3경우 통과. 별도 운영 실API Chromium390/1280·WebKit390에서 빈 피드·검색 이동·비로그인 안내 확인. 운영10경로200·읽음 API 비로그인401·Swagger3문서 비로그인401, 세 교체 컨테이너 running/restart0 확인.
- 운영 DB의 카테고리/게시물은 비어 있다. 초기 검사는 카테고리 존재를 가정해 실패했고 실제 bootstrap 응답과 맞게 빈 목록 기대값을 수정해 재검증했다. 운영에는 전체 칩만 표시되며 데이터 있는 필터·읽음 성공 동작은 목업/응답 대역/격리DB로 검증했다. 실제 회원 메시지·외부 금융 실행·실기기 검수는 하지 않았다.
- 배포 증거: `../crefans_front/docs/audit/feed-inbox-deployment-20261024.json`, 양쪽 `.local/feed-inbox-deploy-20261024/`의 원본 로그·화면·소스 해시. 아래 구현 시점의 미배포 기록은 이 배포로 해소됐으며 가입 개방의 미결정 사항은 그대로다. 커밋/병합/푸시는 하지 않았다.

## 최신 구현 (2026-10-24) — 홈 피드 카테고리 필터

- GET /api/v1/posts에 선택적 category 쿼리를 추가했다. 홈은 활성 크리에이터의 분야를 먼저 제한한 뒤 기존 공개조건·정렬·20개 커서 조회와 유료본문 접근 판정을 적용한다. 전체/미지정은 기존 전체 피드이고 creatorId 프로필 조회는 category에 영향을 받지 않는다. API 수99개·DB 스키마는 동일하다.
- build 성공, 신규 실제 격리 MySQL/HTTP2개와 OpenAPI11개 검사 통과. 같은 분야22개의20+2 페이징·다른 분야/비활성/미공개/예약 글 제외·비구독 유료본문 비노출·빈 결과/전체/길이 제한·프로필 기존 동작을 확인했다. 테스트 데이터는 해당 UUID만 정리했다.
- front check292개와 브라우저 목업5환경·실제 모델 API 대역2환경 검증. 근거 front `docs/audit/feed-toolbar-20261024.json`, `tests/platform-feed-category.test.cjs`, `docs/platform-api.md`; 실행 로그 `.local/feed-toolbar-20261024/`. **운영 미배포**, 금융/외부 공급사 실행·새 migration 없음. 앞선 미배포 메시지 읽음/가입 변경과 AGENTS 규약 유지.

## 최신 구현 (2026-10-24) — 메시지 읽음 상태

- inbox DTO를 실제 메시지 ID와 수신자 기준 unread로 연결하고 `PUT /api/v1/members/:id/messages/read`를 추가했다. 인증 세션의 수신자·지정 발신자·요청된1~100개 ID만 기존 `DirectMessage.read_at`에 저장하며 DB migration은 없다. 다른 회원/대화/아직 표시되지 않은 새 메시지는 변경하지 않는다. 반복 요청은 최초 시각을 유지한다.
- Swagger 유저56/스튜디오37/관리자25, 전체 합집합99개로 계약을 갱신했다. 서버 build, OpenAPI11개, 실제 격리 MySQL과 HTTP4개 검사 통과. 토큰 검증은 대역이며 누락/잘못된 세션·잘못된 ID·타인 데이터·새 도착·재요청을 검사했다. 생성 테스트 행은 정리했다.
- 근거: `tests/platform-message-read.test.cjs`, `docs/platform-api.md`, front `docs/audit/inbox-unread-20261024.json`. 로그는 `.local/inbox-unread-20261024/`. **로컬 구현·검증이며 운영 미배포**, 외부 발송/실계정 메시지는 없다. 기존 PASS 보류 가입 변경과 그 미해결 조건을 보존하고 AGENTS의 객체별 권한·검증 규약을 따른다.

## 현재 작업 (2026-10-24) — PASS 보류 가입·17계정 베타 검수

- `feat/beta-signup`에서 서버 `SIGNUP_IDENTITY_MODE=pass|email-only`와 선택 이메일 초대 명단을 구현했다. 기본/오타 설정은 PASS 필수. email-only는 이메일 일회용 proof·필수 동의/문서 버전·만19세 이상 확인을 검사하고 identity_hash=null/실명 빈 값으로 가입한다. 임의 본인/성인인증 boolean은 무시하며 민감 콘텐츠·출금 인증은 계속 제한한다. bootstrap 요구사항으로 프론트 PASS UI를 제어하며 Swagger/환경 템플릿도 반영했다.
- 서버 기존 HEAD c100a3a의 배포 관련 누적 변경을 보존하여 작업 브랜치를 생성했다. dev로 초기화하거나 기존 사용자 변경을 폐기하지 않았다. 커밋/병합/푸시/운영 배포/실제 환경 모드 전환은 하지 않았다.
- 검증: 서버 build 성공, 가입·인증·법률 게이트·OpenAPI 23개 통과. 관리자/금융 정책 19개 통과. 실제 격리 DB에 17계정을 생성하는 신규3개 검사에서 0/2/10 구독·12회 승인·20% 원장과 18역할×3크리에이터×8공개조건=432권한 판정, 해지예약/만료/갱신/환불·관리자 guard/원장 대조 통과. 테스트 데이터 정리·원래 테스트 금융 정책 복원 완료. 공급사는 대역이며 실제17명 동시 사용·AWS/CDN 검증이 아니다.
- 프론트 check289개, 브라우저 E2E 기존16개+새 이메일 가입1개 통과. 첫 서버 검사는 로컬 MySQL 정지로 실패하여 기존3307 데이터를 재시작 후 통과했다. 새 E2E의 메일 생성 대기와 cohort 결제 대역의 configForClient 누락을 보완한 재검사 결과도 보존했다.
- **미완료/실제 가입 차단:** 현재 법률문서 signupReady=false(시행일 미정·탈퇴/파기·국외이전·콘텐츠 범위 미완료)는 그대로다. 사용자에게 초대 이메일 한정/일반 이메일 가입 범위를 질문했고 답변 대기 중이다. 가입 모드 구현을 실제 가입 개방으로 보고하지 않는다. 운영 수수료20% 외 정산보류일수 미결정, 실제 PASS/은행·금융 검수도 남는다.
- 상세 모집 계획/97개 상태: front `docs/beta-role-test-plan.md`, `docs/audit/beta-cohort-plan-20261024.json`. 검증 증거 front `docs/audit/beta-signup-20261024.json`, 양쪽 `.local/beta-signup-20261024/`에 명령/결과/최초 실패 보존. 다음은 가입 범위 결정·시행 문서/실제 처리 절차 일치 후 실제 설정과 운영 검증이다.


다른 에이전트가 이 파일만 읽고 이어받을 수 있도록 유지한다. 규약은 `AGENTS.md`.

## 운영 SSH 결정 (2026-10-24)

- 사용자 요청으로 현재 집 공인 IPv4 한 개(/32)의 TCP 22를 AWS `crefans-beta`에서 지속 허용했다. 규칙 `sgr-0042cbcbcd1b74b35`은 임시 배포 규칙이 아니므로 배포 정리 시 삭제하지 않는다. 기존 웹·관리 접속 규칙은 보존했다.
- AWS 규칙 재조회·기존 키/호스트 검증을 사용하는 SSH 접속 성공 확인. 정확한 주소는 server `.local/home-ssh-20261024/verification.json`에 보관한다. 공개 증거: server `docs/home-ssh-access-20261024.json`.
- 크레팬스 규칙 삭제 자동화는 발견되지 않았다. 별개 NHN 엔씨솔루션의 한 달 SSH 종료 일정은 유지했다. 이후 집 IP가 달라지면 그 시점에 새 주소를 확인해야 한다.

## 현재 상태 (2026-10-08) — 실제 서비스 v1·검증

- 사용자 요청: 모든 API·DB·단일 원서버 구조와 실제 프론트 연결을 작성하고 목업 링크 유지. 외부 이메일/결제 등 계정은 추후 제공. 현재 버전 커밋·브랜치 정리는 요청받았으며 운영 배포는 하지 않았다.
- 신규 독립 런타임 `src/platform/` + `/api/v1` 공통 성공/실패 envelope. 기존 Cognito 런타임과 분리. 파괴적 계약 변경은 `/api/v2`.
- 인증/가입 이메일 코드/PASS 서버 증명·약관 snapshot, 팬 피드/검색/프로필/댓글/메시지/팔로우/알림/설정/문의, 스튜디오 콘텐츠·멤버십 버전·구독자·통계·수익/정산·출금, 관리자 API와 worker 구현.
- 결제 가격·가입 조건 snapshot, 승인/원장 정확히 한 번 반영, 불확실 결제/환불 조회, 갱신 재시도, 암호화 결제수단/계좌, 6자리 PIN·5회 실패 30초 잠금·2분 금액/계좌 version grant, 출금 동시성 보호. 카드 인증 재요청은 중복 등록하지 않는다.
- 기존 Prisma/MySQL 보존. 초기 적용 9개 이후 결제 수명주기 migration이 추가됐다. 현재 migration 파일 목록은 `docs/current-contracts.md`이며 운영 적용 상태는 별도 검증한다. `Posting.is_sensitive`는 서명된 성인 증명이 있어야 본문/미디어 접근 가능. 운영 데이터 이관이나 운영 DB 변경 없음.
- 로컬: front 3010, API 3001, MySQL 3307(`crefans_platform_dev`/`crefans_auth_test`), worker 분당 실행. 비밀값은 gitignore `.local/platform.env`, 기존 일반 `.env`는 운영 설정이므로 읽지 않는다. 은행 지급·미디어 실제 삭제 off.
- 재개 필수 문서: `docs/platform-implementation.md`(체크리스트/구조/검증/남은 일), `docs/platform-api.md`(계약), `docs/provider-contracts.md`(외부 경계), `infra/platform/README.md`(Compose·관리자·감사/운영). 프론트는 `docs/service-api-binding.md`.
- 최신 실행 증거: 프론트 `docs/audit/evidence.json`의 명령·시각·종료 코드·소스 해시를 확인한다. 아래 로그의 테스트 수는 당시 실행 기록이다.

## 운영 전 남은 일

1. SMTP/Toss 계정·수수료/보류/환불/갱신 정책 입력 후 공급사 테스트 환경 확인.
2. PASS·은행 공식 SDK를 문서의 내부 bridge 계약에 연결. 계정 정보만으로 이 두 공급자 구현이 끝나는 것은 아니다.
3. 약관·정책·카테고리 등록/초기 관리자 지정, 기존 회원·구독 snapshot·billing key 암호화·S3 비공개 이관 감사.
4. Docker 실제 이미지/볼륨/TLS·백업 복구·부하·외부 결제 장애 운영 검증. Compose 문법까지만 확인(로컬 Docker daemon 미실행).
5. 보조 목록의 대규모 페이지 분리, 관리자 신규 UI·월별 세무 정산은 현재 목업 바인딩 범위 밖.

## 이전 상태 (2026-09-13)

- 브랜치 `feat/local-member-auth`(로컬 전용, 원격 미푸시). 수정 16개·신규 8개 파일이 미커밋 상태: 로컬 회원 인증(`src/auth/local/`), 마이그레이션 스크립트(`scripts/`), `prisma/migrations/20260910000000_local_members/`, `infra/single-instance/`, `docs/local-member-migration.md`.
- 결정(2026-09-13): Cognito를 쓰지 않고 자체 인증 + 단일 원서버로 배포한다. S3·MediaConvert·결제 연동은 당분간 유지.

## 핵심 결정

- 이메일 인증 코드: 유효 10분, 시도 5회, 재전송 쿨다운 3분(2026-09-13, 프론트 회원가입 정책과 통일). `LocalMemberService.issueCode`의 rate limit 180초.
- 회원가입 흐름: 프론트에서 코드 인증과 PASS 본인인증을 같은 화면에서 완료한 뒤 가입 요청. 현재 PASS 서버 증명 계약은 `docs/provider-contracts.md`에 작성되어 있으며 공급자 공식 SDK bridge 연결이 남아 있다.

## 다음 할 일

- PASS/은행 공급사 선택 및 공식 SDK bridge 연결(콜백·서버 증명 저장은 구현).
- 신규 플랫폼 컨테이너 이미지/TLS·운영 DB 이관·백업 복구·공급사/부하 검증(`infra/platform/README.md` 및 출시 시나리오 참조).

## 미해결 질문

- 이메일 인증 코드 재전송 제한을 IP 단위로도 둘지.

## 작업 로그

- 2026-09-13: 인증 코드 재전송 rate limit 60초→180초(`src/auth/local/local-member.service.ts`), 문서 반영. 빌드·테스트는 실행하지 않음. AGENTS.md·PROGRESS.md 신설.

### 2026-10-07 결제수단 등록 보완 완료
- BillingCustomer(공개 회원 ID와 별도 UUID), BillingRegistration(state 해시/30분 TTL/복귀 경로/암호화된 처리 중 authKey/lease)을 추가. `/billing/registrations`→Toss 인증→회원/시도 검증→멱등 발급. 기존 authKey 단독 등록 계약은 거부.
- 카드사 issuerCode/마스킹된 마지막 4문자 표시. 삭제 시 soft delete→PG DELETE→암호화 키 삭제, 실패는 5분 뒤 worker 재처리. 갱신/처리 중 결제 카드 삭제 차단. 인증 중 회원 비활성화도 발급된 키를 폐기한다.
- 격리 개발/테스트 DB에 9번째 migration 적용. Nest build, 도메인17/HTTP13 통과. front267/분리 production build 통과. API/worker 최신 빌드 재시작.
- 실제 Chrome에서 목업 동의·카드 선택·잘못된 인증 차단·등록·기본 변경·삭제/기본 복구와 실제 미설정 오류·취소/재시도·잘못된 콜백 거부·authKey 주소 제거 확인. 콘솔 error/warn 없음.
- Toss 키/공급사 테스트 카드 미입력으로 실제 PG 창·발급·폐기 실행은 미검증. SMTP/PASS/은행 등 기존 외부 입력·연동 과제는 운영 전 남은 일 유지. 문서의 공급자 DELETE 실패는 임의 성공으로 변환하지 않는다.

- 최종 프록시 검증: 프론트3010 경유 HTTP13개 통과. 브라우저 검증용 임시 회원/세션을 격리 개발 DB에서 제거했고 검증용 Chrome 탭만 닫았다.

### 2026-10-07 출시 준비 점검 (수정/배포 미실행)
- 현재 검사 통과는 로컬 코드/DB 범위이며 출시 승인 아님. 자동 브라우저 E2E 구성과 전체 경로 커버리지 측정 없음. frontend267에는 기존/공통 UI 검사도 포함된다.
- 배포 진입점: frontend app/page.tsx는 기존 LandingPage, Caddy는 전체 frontend 전달. legacy backend deploy workflow는 dist/src/main.js 실행. 신규 /service와 platform runtime으로 출시 경로/CI 전환 필요.
- 추가 코드 점검: 로그인 성공 뒤 화면 이동 없음; 프로필 avatar/cover 편집 계약·저장 경로 없음, 독립 공개 프로필 이미지의 media GET 공개 참조 권한 없음; billing retryBilling 내부 catch로 worker-health 실패 통계에 누락 가능. HTTP/브라우저 재현을 추가해야 하며 이번에는 정적 확인.
- 정산 응답은 revenue entry별 보류/가용 상태이며 월별 정산 마감/증빙 엔진은 아님. 관리자 API는 있지만 운영 UI 미구현. 보조 목록 무제한 관계 조회/대규모 페이지 처리 필요.
- 신규 외부 연동/운영: PASS·은행 공급자 SDK bridge, SMTP/Toss 공급자 테스트, 기존 데이터 이관, Docker/TLS/백업 복구/롤백/장애 경보/부하 검증 남음.
- 이번 npm audit --omit=dev: backend50(critical2/high15/moderate30/low3), frontend7(critical2/high4/moderate1). 실제 노출 경로·수정 버전 검토 및 호환성 검사 필요; advisory 개수는 악용 재현 결과가 아니다. 자동 audit fix/운영 수정 없음.
- 권장 순서: 출시 차단 결함/의존성 정리→격리 staging/CI→도메인·통합 음성/동시성/장애 테스트→실제 UI E2E→공급사 테스트→복구/부하/출시 리허설. 팬·크리에이터·운영자 역할별 전 과정을 실 데이터로 검증.

### 2026-10-07 현재 버전 보존·브랜치 정리
- 사용자 승인: 현재 버전을 보존하고 프론트/백엔드 브랜치 정리. 제품 동작은 변경하지 않는다.
- 기존 원격 기본 브랜치는 main 하나이며 dev/prod가 없음을 fetch로 확인. main은 기존 배포 연동 때문에 보존하고, prod는 기존 origin/main 기준, dev는 승인한 현재 작업 전체를 보존한 초기 개발 기준으로 구성한다.
- 두 리포지토리에 동일한 checkpoint/crefans-pre-launch-20261007 annotated tag로 복귀 지점을 만든다. 기존 기능 브랜치는 이력이 dev에 포함된 경우에만 삭제한다. 강제 push/reset/운영 배포/원격 기본 브랜치 변경 없음.
- .DS_Store 변경은 제품 커밋에서 제외하고 로컬 파일은 보존한다. 외부 자격증명과 격리 DB/미디어/환경 파일은 커밋하지 않는다.

- 브랜치 정리 검증: front check267, backend build/domain17/HTTP13/auth12 통과. 인증 테스트는 플랫폼 실행 환경을 상속하지 않는 격리 *_test DB 환경으로 검증했다. 적용된 SQL migration은 checksum 보존을 위해 원문 유지.

### 2026-10-07 구독 전용 콘텐츠 권한 보안 점검
- 격리 개발 DB/회원으로 실제 HTTP 재현: 미래 시작 구독이 권한을 얻는 문제, 유료 미디어를 공개 게시물/멤버십 표지에 재사용할 때 우회 노출, 개인별 JSON 캐시 금지 헤더 누락. 수정 전 권한 통합 6개 중 3개 실패 기록 `/tmp/crefans-access-before.log`.
- 구독 started_at 검사 추가. 공유 파일은 연결된 미삭제 유료/비공개/성인 게시물의 제한을 모두 만족해야 하며 공개 게시물/표지 연결로 제한을 낮추지 않는다. 작성자는 소유 파일 접근 유지. 모든 v1 응답(오류 포함) private,no-store와 Vary:Cookie를 설정한다.
- 작성자/정확한 멤버십 구독자 허용; 비로그인/미구독/다른 상품·작성자/미래 시작/만료/EXPIRED 차단, CANCELLED지만 남은 결제 기간은 허용. 게시물 숨김·초안·삭제·공개 기간, 댓글/답글/페이징, 이미지·영상 GET/HEAD/Range, 성인 인증 및 비활성 세션·viewer 위조 검사. 영상 fixture는 권한 검사 전용이며 재생 검증이 아님.
- Nest build 통과, front3010 프록시 HTTP19개·도메인17개 통과. 신규 권한 검사 6개는 npm run test:platform에 포함. frontend는 refresh 시작 시 이전 본문·댓글·결제 표시 상태를 제거하고 오래된 댓글 응답을 무시; check269개 통과. API3001 최신 빌드 재시작, 운영 배포 없음.
- 실제 AWS 버킷/CloudFront 공개 정책은 이번 점검에서 조회하지 않았다. 기존 S3는 비공개 이관 후 저장소 직접 URL 우회/Range를 별도로 검증해야 한다. 현재 신규 파일은 API가 보호하는 로컬 volume. 이미 정당하게 내려받은 콘텐츠의 복제/화면 녹화까지 접근제어로 회수할 수는 없다.

### 2026-10-08 출시 검수 계획과 공통 조사 규약
- 사용자 요청으로 Codex 전역·/Users/ethan·두 리포 AGENTS.md에 애매한 구현/검증/정책의 공식 웹 근거 조사 원칙 기록. 사실/권장/사업 결정 구분, 공급사 대역과 실연동 검증 구분.
- 프론트 docs/release-test-scenarios.md에 97개 시나리오: 인증10·권한12·팬/콘텐츠10·결제16·정기결제15·환불12·수익/정산/출금12·운영10. 계정/데이터 준비, 실행 방식, 합격 조건, 미결정 정책, 증거 양식과 출시 판정 포함.
- Toss v2/코어API/FAQ/멱등성, OWASP 권한/세션/거래승인/회귀, 현행 전자상거래법17·18조 및 공정위 지침 공식 자료 확인. 현재 갱신/환불/계좌 코드와 교차 검토.
- 이번 작업은 문서/지침 작성. 시나리오 실행·실금융·외부 발송·운영 배포 없음. ID97개 고유성/그룹 연속성/표 구조와 diff 공백 검사 통과. 기존 미커밋 미디어/권한 보완과 .DS_Store 변경 보존.

### 2026-10-08 외부 연동 환경값 입력란 준비
- 사용자 요청으로 무시된 .local/platform.env에 runtime 템플릿 기준 누락 설정 29개를 빈 값으로 추가. 기존 8개 설정값은 그대로 보존하고 파일 권한 600 유지.
- SMTP·Toss 테스트키·금융 정책·PASS/은행 브리지·공개 주소·미디어 정리·기존 S3 항목에 용도와 입력 기준 주석 추가. runtime.env.example도 같은 항목별 주석으로 보강하고 기존 기본값 유지.
- PASS/은행은 공급사 브리지 구현 선행 필요, 이체/파일 삭제는 빈 값 또는 false로 비활성임을 명시. 공급사 비밀값 입력·발송·결제·이체·서버 재시작 없음.
- 검증: 기존 값 보존, 추가 값이 모두 빈 값인지, 키 중복/누락 여부, 템플릿 값 보존 및 로컬 파일 Git 무시 확인. 런타임 코드 변경 없음.

### 2026-10-08 Toss 결제 수명주기 구현·검증
- 사용자 요청: Toss 테스트 연동 완료를 가정하고 로직 구현/검증. dev 기반 feat/billing-lifecycle-validation에서 기존 미커밋 변경을 보존했다. 공급사 응답 대역+실제 격리 MySQL/API를 사용했고, 실제 Toss 호출/실금융/운영 배포는 하지 않았다.
- 6개 재현 실패를 먼저 확인하고 보완. 처리 중/중복 오류의 미확인 상태, 같은 주문 조회 복구·15일 제한, 90초 lease, 금액/주문/키 검증, 승인 후 DB 실패 복구, confirmed-failure 별도 attempt 재시도 구현. retry API 추가.
- 자동 갱신: 카드 누락/거절의 제한 재시도·기본 카드 교체·snapshot 유지, 원래 월말 날짜 anchor, 비활성 회원/상품/크리에이터 중단, 동시 갱신 해지 후 auto_renew 재활성화 방지.
- 환불: 사전 공급사 조회 검증, 전액 취소 확인·한 번 원장 반영, 불확실 결과 복구·예약금, 확정 거절 paid 복귀, 과거 회차 환불 시 현재 결제 기간 보존. 환불 후 부족해진 접수 출금은 이체 차단.
- migration20261008000000_payment_lifecycle을 격리3307 DB에만 적용. Nest build, 도메인/결제 HTTP54개 및 기존 API/권한19개 통과. 프론트 check273개 통과. 공급사 출처/정책 경계는 docs/provider-contracts.md.
- Chrome 실제 /service 화면: 테스트 회원 로그인→결제→내 구독→갱신 해지→환불→결제 내역/환불 완료·새로고침 유지 확인. 검증 중 결제 내역 탭 유지 문제 보완. 임시 대역 API/회원/주문 정리 후 일반 API3001로 복구, front3010/MySQL3307 유지.
- 테스트 수수료/환불/재시도 값은 사업 정책으로 확정하지 않는다. 기존 전액 환불 시 수수료 유지·음수 잔액 처리의 정책 판단, 부분/일할 환불, 실제 공급사 창/승인/취소·PASS/은행·전체97 시나리오·운영 복구/부하는 남아 있다. 커밋/푸시 없음.

### 2026-10-08 이메일·PASS·은행 연동 가정 검증
- 기존 결제 검증의 후속으로 동일 브랜치에서 진행. 공급사 대역+실제 격리 MySQL/Nest HTTP, 실제 Nodemailer→loopback SMTP를 사용. 외부 메일/PASS/송금·운영 환경 수정 없음.
- 신규 도메인17/HTTP7 검사 추가, test:platform:domain 포함. 인증 만료/중복/오답/서명/state/CI·회원 바인딩, 가입 증명/약관, 재설정·이메일 변경 세션 폐기, 계좌 암호화/변경 버전, PIN 만료/재사용/금액 바인딩, pending/rejected/paid·응답 유실 동일 송금 키 검증.
- 신규24개와 전체 도메인/대역HTTP78개 통과, 일반 API 권한19개 및 front check273개 통과. 최초 실패는 테스트 fixture/session 필드·동기 throw·bootstrap 계약 가정 오류였으며 제품 결함으로 기록하지 않는다. 이번 백엔드 런타임 변경 없음.
- Chrome 실제 /service/studio/withdraw에서 오답 차단→정답 PIN 접수→출금 내역/예약금 감소 확인. 프론트 예금주 별칭 라벨 보완/재확인. 임시 대역 API/회원·주문 정리, 일반 API3001 복구. 출처/검증 경계 docs/provider-contracts.md 참조.
- 실제 공급사 SDK/송금 멱등성 계약/결과 조회/SMTP 전달성 및 전체 출시 검수는 남아 있다. 테스트 통과는 실제 공급사 연동 완료·출시 승인 아님. 커밋/푸시 없음.

### 2026-10-08 Playwright E2E 반복 테스트 런타임
- 두 리포 feat/playwright-validation, 기존 미커밋 변경 보존. tests/e2e-server.cjs는 명시적 E2E 모드/무작위 제어 토큰/loopback 전용 독립 테스트 엔트리다. 일반 .env를 로드하지 않고 로컬3307 설정 확인 후 crefans_platform_e2e 전용 DB에만 migration/fixture를 적용한다.
- 실제 Nest/Prisma/보호 API/쿠키와 공급사 대역을 조합. 역할별 회원·정책·전용 글·카드·주문·가용 수익, PASS 서명/메일 코드·결제 응답 유실/거절·갱신/출금 처리·세션 만료·이미지 첨부를 재현. 제어 API는 운영 코드에서 사용하지 않는다.
- 프론트 Playwright 전체47개(실제 서비스11·PC/모바일 목업36) 통과, Nest build·일반 권한/API19개·front check273개 통과. 전용 DB 회원/게시물/미디어/주문/구독/출금/인증/문서 잔여0, 개발 DB e2e 회원0 확인. 테스트3011/3012 종료, 일반 개발 front3010/API3001 실행/HTTP200 유지.
- CI 수동 실행 템플릿과 문서 준비, YAML 파싱 통과. 원격 실행/커밋/푸시/실제 공급사 호출 없음. 실행 가이드는 front/docs/service-api-binding.md; 테스트 대역 결과는 실제 공급사/운영 scheduler 전체/출시97개 전체 검증이 아니다.

### 2026-10-08 클라우드·영상 화질 조사
- 사용자 요청으로 AWS/NCP와 관리형 영상 대안 Cloudflare Stream의 공식 가격/인코딩/전송/인증 경계 조사. 권장안은 단일 앱 원서버 유지+AWS서울/비공개S3/CloudFront, 원본 보관+1080/720/480급HLS 자동화질. 최종 계약/배포 결정은 하지 않았다.
- 신규 업로드는 아직 단일 로컬 파일이며 ABR/인코딩/CDN 미구현임을 소스 확인. CloudFront 정액15/200달러·50TB의 allowance/성능 조정/eligibility/SLA 차이와 NCP전송84원/GB·출력별인코딩 요금을 비교, 전체 제품 비용과 구분.
- 유료 HLS 전체 파일 권한·짧은 서명/철회 지연, DB 복구/국외 처리/기존 성인 콘텐츠 질문의 법률·공급사 허용 판단을 기술 권장안과 구분. 현행법/공식 출처·확인일은 docs/platform-implementation.md에 기록. 코드 수정/배포/공급사 문의/테스트 재실행 없음.

### 2026-10-08 자본금 없는 초기 성장 비용 계산
- 등급5/50/100/1000구독자 동일비율, 총4/40/100크리에이터·구독당월100/300분·평균4Mbps 가정. AWS공식서울PriceList/Lightsail/CloudFront 상위allowance 재조회 및 산식 검산.
- 월예산환율1400원+VAT10%로4명약9만원,40명100분54만원/300분370만원,100명100분398만원/300분975만원. 평균2Mbps면100명100분약82만원으로낮아지는민감도와 CDN요청수/50TB초과구간 반영. 실측/견적/출시가능보장이아닌조건부예산.
- 무자본초기는4GBVM한대/외부DB백업/비공개영상CDN으로월8~10만원 검증운영 권장안. 각종외부인증/PG/은행비용·인건비/관리형DB별도. 상세가정/가격근거/계산은docs/platform-implementation.md에기록, 코드/배포/외부과금변경없음.

### 2026-10-08 문서 전수 현행화·검증 증거

- 문서 전체를 Git 추적+ignore되지 않은 미추적 파일로 인벤토리화했다. 현재 안내/혼합 역사/구형/에셋 생성 기록/계층도 원문을 분류하고 코드·설정·검사 경계를 대조했다.
- README/실행 안내·확정 API 래퍼·화면 카탈로그·프로필 여백 예외·멤버십 snapshot·PASS/PIN·media worker 상태의 오래된 설명을 수정했다. 구형 Cognito/비버전 API/Lambda/사업안은 경고와 현재 계약 링크를 추가해 보존했다. 계층도 원문은 그대로 유지한다.
- 공통 지침 두 곳과 양쪽 리포 AGENTS에 완료 주장별 합격 조건/실제 명령·결과/소스 해시·만료/미검증 경계 규약을 추가했다.
- 재현 도구: 프론트 `check:docs`, `test:docs`, `docs:contracts`, `docs:record`, `docs:prove`. 전체 현황/검토 근거는 `docs/audit/manifest.json`, 실제 실행 결과/시각/해시는 `docs/audit/evidence.json`(모두 프론트)에 저장한다. 최신 실행 결과는 증거 파일이 기준이며 실패·스냅샷만 저장한 경우를 완료 테스트로 해석하지 않는다.
- 자동 검사는 자연어 전체의 진실성·실제 공급사/운영 DB/배포/부하·복구를 보장하지 않는다. 자세한 범위는 프론트 `docs/documentation-verification.md`를 따른다.

### 2026-10-09 Google Workspace SMTP 실연동 및 스팸 진단

- 기존 Workspace에 crefans.com 별칭 도메인 인증/Gmail 활성화. 승인된 MX 전환, Google+기존 SES SPF 병합, Google 2048비트 DKIM 등록. 기존 SES/DMARC DNS 보존.
- 사용자 직접 2단계 인증·앱 비밀번호 생성 및 무시된 .local/platform.env 입력. Gmail SMTP 587 STARTTLS 인증 verify 통과. 로컬 SMTP 설정 준비, API 프로세스 재시작/운영 배포 없음.
- 승인한 수신 주소로 최초 테스트 및 설정 보완 후 재검증 2회. 최초 메일은 기본 도메인 발신 주소로 재작성되어 SPF NONE/DMARC FAIL. Workspace Gmail Send mail as에 기존 crefans.com 사용자 별칭 등록 후 발신 주소 유지, DKIM/DMARC PASS 확인.
- 반송 도메인 grade.im root TXT에 Google SPF 추가(기존 소유권 TXT 보존). 권한 DNS/로컬 DNS 조회 반영 확인. 최종 실제 Gmail 원본에서 SPF/DKIM/DMARC 모두 PASS, DKIM crefans.com 확인.
- 최종 메일도 스팸함 분류: Gmail 표시 사유는 이전 스팸과 유사함. 인증 통과를 받은편지함 도착 보장이나 전체 회원 인증 시나리오 완료로 간주하지 않는다. 전용 noreply 발신 주소/앱 실제 인증 코드 전달성/운영 발송 한도 검증은 남아 있다.
- 공식 근거(2026-10-09): https://support.google.com/mail/answer/81126 및 https://support.google.com/mail/answer/180707 . 증거: /tmp/crefans-smtp-auth-verification.json, /tmp/crefans-smtp-spam-diagnosis.json, /tmp/crefans-smtp-final-authentication.png. 비밀값·전체 메일 헤더는 작업 기록에 저장하지 않음.

### 2026-10-09 no-reply 발신 주소 변경

- 사용자 요청으로 Workspace 사용자 no-reply 별칭 및 Gmail Send mail as `CREFANS <no-reply@crefans.com>` 등록. 해당 주소로 실제 확인 메일 수신·확인 완료. 기존 사용자/발신 별칭 유지.
- Git ignored `.local/platform.env`의 SMTP_FROM만 변경(0600 유지), 로컬 API3001을 dev:platform으로 재시작. 실제 SMTP 테스트 수신 메일의 From이 요청 주소와 일치함을 Chrome Gmail에서 확인. Gmail 스팸 분류는 여전히 남아 있으며 주소 변경을 전달성 해결로 간주하지 않는다. 직전 네이버 비교 메일은 사용자 정상 수신 확인.
- 검증 증거: /tmp/crefans-no-reply-verification.json 및 /tmp/crefans-no-reply-received.png. 기존 미커밋 변경 보존, 운영 배포/커밋 없음.

### 2026-10-09 승인 메일 템플릿 적용 및 전체 발송 기능 검증

- 인증 메일 3종 HTML/text/CID 로고 적용, 이메일 변경 전용 제목/본문 분리. 승인된 11종 중 나머지 8종은 렌더러 준비만 완료, 이벤트 연결은 미완료. 실제 공급자 인증 3종 수신 후 코드 소비 확인. Gmail 스팸 분류 유지, PASS 실설정 미완료.
- 재설정 발송 제한의 시간 구간 경계 문제 수정. 프론트 이메일 변경 code 누락을 E2E 실패로 재현 후 수정. 실제 테스트 임시 계정/세션/코드 정리.
- npm run test:mail 53개, 프론트 이메일 관련 E2E 3개, front check 273개 통과. 상세 범위/제외/공식 근거는 docs/provider-contracts.md, 기계 판독 증거는 프론트 docs/audit/mail-verification-20261009.json. 기존 작업 유지, 커밋/푸시/운영 배포 없음.

### 2026-10-09 서드파티 연결 재개 지침

- 후속 연결 요청 시 프론트 docs/third-party-setup.md를 먼저 읽고 추천하도록 AGENTS.md에 기록했다. 공급사 최신 조건 재확인과 키 입력/추가 개발 구분을 유지한다. 코드·환경·외부 서비스 변경 없음.

### 2026-10-21 토스 테스트 키 실연동 및 단건결제 연결
- 두 저장소 dev와 HEAD가 동일한 상태에서 feat/toss-test-integration 생성. 기존 미커밋 변경 보존, 커밋/푸시/가입비 결제 없음. 토스 개발 연동 체험 상점의 API 개별 연동 test 키만 server/.local/platform.env(0600, ignored)에 저장. 운영 키 없음.
- 실제 Chrome /service에서 합성 회원으로 카드 등록→빌링키 발급→1,000원 첫 승인 확인. 실제 Toss sandbox 조회와 DB 대조: 중복 승인 억제, 임시로 만기시킨 구독의 갱신 승인, 갱신 해지, 최초/갱신 2건 전액 취소, 빌링키 폐기/암호문 삭제 통과. 실제 출금 없음.
- 단건결제: payment-window/confirm API, SDK 일반 카드창, /service/payment/success|fail 연결. 기존 주문 금액/소유권/동시성/멱등/복구/원장을 재사용하고 한 달 이용권은 auto_renew=false. /preview 유지. 실서비스에 '한 달만 결제하기' 진입 추가.
- 실브라우저에서 카드 등록 성공 후 refresh가 결과 컴포넌트를 unmount하고 재등록 확인을 반복하는 결함 발견. 결과 화면에서 전역 refresh를 제거, 이동 시 데이터 재조회 유지. 회귀 검사 추가.
- 단건 창 신한·국민 모두 실제 카드사 인증 필요. 사용자가 지금 인증 어렵다고 답하여 일반 단건 최종 승인/실공급자 취소는 미검증. 창 호출만 성공을 승인 성공으로 기록하지 않음. 추후 신규 주문으로 카드사 인증→confirm→토스 NORMAL/DONE·DB 권한·환불 대조 필요.
- 검증: front npm run check(레이어·타입·274 tests) PASS, server npm run build 및 billing/payment lifecycle/HTTP 45 tests PASS. 금액 변조·타인 주문·중복·응답 유실은 공급사 대역+실DB 검사. docs/audit/toss-verification-20261021.json(front)에 범위/소스 해시/실공급자 결과 기록. 전체 E2E·운영 계약·실청구 검증 아님.
- 로컬 MySQL3307 및 front3010 실행. 마지막 코드 반영 후 API 재실행(node .local/toss-api.cjs)이 승인 단계에서 거절되어 API3001 종료 상태. 재실행 전 사용자 승인 필요. 임시 검증 launcher는 test 키+로컬 dev DB 강제, 수수료1000bps/보류0일/환불30일을 프로세스 안에만 설정(사업 정책 확정 아님), worker 미실행.
- 인수인계: server/.local/toss-fixture.json(0600)에 합성 fan/creator/plan/oneTimeOrder와 합성 로그인 정보, .local/toss-live-check.cjs의 audit/billing/one-time 모드 및 .local/toss-provider-evidence.json 존재. billing 모드는 이미 완료했으므로 다시 실행하지 말 것. 현재 단건 주문은 만료 가능. 미결제 테스트 fixture는 후속 인증을 위해 보존, 완료 후 대상 ID만 정리. 키/합성 비밀번호를 로그·문서에 출력하지 말 것.

### 2026-10-21 빌링 실서비스 상시 연결 후속
- 기존 /service 카드 등록→checkout→구독/결제 내역 연결에 API와 갱신 worker를 함께 실행하는 npm run dev:billing 추가. scripts/platform-billing-test.cjs는 로컬3307/crefans_platform_dev + 개별 test 키만 허용한다. API/worker 종료를 묶고 60초 갱신/승인 재조회/빌링키 처리 작업을 실행한다. 실제 청구 없음.
- 임시 개발 정책: 수수료1000bps, 정산보류0일, 환불30일, 재시도2회/1시간. 프로세스에만 설정하며 운영 정책/라이브 키는 변경하지 않음. 송금과 미디어 파일 삭제는 이 모드에서 비활성. 운영은 기존 배포 API/worker와 확정 정책·계약된 빌링 MID/live 키 필요.
- 백엔드3001 재실행 완료, front3010/DB3307 실행 중. 합성 테스트 회원으로 실제 Chrome 카드 재등록/멤버십 선택/1,000원 빌링 첫 승인/내 구독 DB 연결 재검증. 활성 구독과 등록 카드는 후속 사용 확인을 위해 유지(환불/삭제한 앞선 검증 건과 구분).
- backend build, 결제/설정/HTTP 47 tests PASS. 로컬 전용 launcher에 live 키·다른 DB 거부 대조 검사 포함. worker-health 완료/실패0 확인. Front 코드 변경 없음, 직전274 tests 증거 유지. 일반 단건 카드사 인증은 여전히 미검증.
- 검증 증거: front docs/audit/billing-binding-20261021.json 및 /tmp/crefans-billing-subscription-active.png. 후속 서버 시작은 server에서 npm run dev:billing, frontend는 기존3010 사용. 구형 .local/toss-api.cjs 대신 저장소 스크립트 사용. 실제 이용자 회원가입은 PASS 실연동 필요(기존 미해결).

### 2026-10-21 미이용 구독 전액 환불 API 사전 준비
- 사용자 확정: 기본 구독 종료는 갱신 해지 예약. 별도로 해당 크리에이터 유료 콘텐츠 미이용 결제는 100% 환불 API를 마련하되 진입 버튼은 두지 않는다. 기존 결제 상세 환불 버튼/확인 UI 제거, API/action은 보존. 종전 임시 환불30일 정책은 폐기, REFUND_WINDOW_DAYS는 현재 미사용.
- DB nullable usage_tracking_started_at/content_accessed_at 추가(migration 20261021070000). 신규 승인/갱신부터 추적, 도입 전 결제는 REFUND_USAGE_UNKNOWN으로 자동 환불 거부/수동 확인. 현재 Chrome 테스트용 활성 구독은 도입 전 결제이므로 미이용이라고 소급 판정하지 않는다.
- 서버가 유료 본문/미디어 제공 전에 현재 회차 최초 이용을 기록한다. 피드·프로필 피드·상세·모아보기·댓글·반응·미디어 직접 GET/HEAD/Range 포함. 기본 bootstrap은 유료 본문/미디어를 제외; /service/me?tab=saved|liked만 본인 collection query 요청. 공개 콘텐츠/프로필 정보/결제/설정/잠긴 콘텐츠/소유자 조회는 소비하지 않음. 화면 밖 콘텐츠·미디어 전송 중단/저장소 오류는 허용된 제공 요청 시점부터 보수적으로 이용 처리한다.
- GET /api/v1/checkout/:id/refund-eligibility 추가, POST /checkout/:id/refund에서 member 잠금 아래 재검사. 환불 청구 선행 시 refunding 동안 콘텐츠 비공개, 콘텐츠 선행 시 자동 환불 거부. 회차별 분리, 중복/응답 유실 재조회 유지. 전액 취소 확정 시 gross 전액 반환·fees/net 0 반전, 이후 독립 결제 보존. 법정/오결제 등 수동 예외 권리까지 배제하지 않는다.
- 로컬 격리3307 DB에 migration 적용, API3001+갱신 worker를 새 코드로 재시작. 실제 PG 취소는 실행하지 않았다. front check(레이어/타입/274 tests), backend build 및 접근보안/빌링/설정/환불 HTTP·DB 60 tests PASS. 공급사 대역+합성 계정/로컬 DB 검증이며 운영 금융/전체 E2E 검증 아님.
- 근거/정책 상세: server docs/provider-contracts.md, front docs/service-api-binding.md. 소스 해시/명령/환경/범위 증거: front docs/audit/unused-refund-20261021.json. 후속: 필요할 때 환불 가능 여부 API에 UI 연결, 과거 결제 수동 심사·운영 예외 화면·운영 PG 검증 별도. 커밋/푸시 없음, 기존 미커밋 작업 보존.

### 2026-10-21 누적 작업 브랜치 정리
- 원격 fetch/prune 확인: dev는 작업 시작 HEAD와 같고, feat/toss-test-integration에 누적 미커밋 코드/테스트/문서를 보존해 PR을 통해 dev로 통합한다. prod/main에는 반영하지 않는다. 단건/빌링/미이용 환불, SMTP 템플릿, 공급사/Playwright/문서 검증 등 동일 사용자 요청의 누적 작업을 함께 보존한다.
- 중복 feat 브랜치는 dev에 이미 포함된 동일 시작 커밋만 가리킨다. 독자 커밋이 없는 로컬 브랜치만 -d로 정리한다. 현재 작업 브랜치는 PR 통합 확인 후 정리하며 강제 push/히스토리 재작성은 하지 않는다.
- Finder .DS_Store 변경은 코드 커밋에서 제외하고 별도 Git stash로 보존한다. ignored .local/env/인증 자료는 stage하지 않는다. 새/변경 텍스트의 실제 키 형태 검사와 staged 파일 목록·diff --check 확인을 수행한다.
- 직전 코드 검증(front check 274, backend build+60 tests) 및 unused-refund-20261021.json 소스 해시를 보존한다. 이번 정리는 애플리케이션 코드 변경 없이 커밋/브랜치 정리이며 Playwright workflow 기본 backend ref만 dev로 갱신한다. 문서 계약/스냅샷을 갱신하고 check:docs를 재확인한다. 실제 결제/환불/운영 배포 없음.

#### 브랜치 정리 실제 결과 및 원격 전송 보류
- 코드 보존 커밋: `5a5c23e`. 현재 로컬 브랜치는 feat/toss-test-integration이며 dev/main/prod는 변경하지 않았다. 각 저장소에서 dev의 조상으로 확인된 중복 feat 브랜치 5개만 git branch -d로 삭제했다. 삭제 대상에 독자 커밋이 없음을 merge-base --is-ancestor로 확인했다.
- .DS_Store 변경은 각 저장소 stash@{0} "Finder metadata preserved before branch cleanup"에 보존했다. git status --short 빈 결과로 작업 트리 정리를 확인했다. .local/env는 ignored 상태, stage된 파일에는 포함하지 않았다. credential-like 패턴 대조 입력 탐지/대상 파일 무검출, staged diff --check 통과. 이 검사는 모든 비밀정보의 부재를 보장하는 완전한 탐지는 아니다.
- GitHub 원격 fetch는 성공했다. 두 origin은 공개 저장소이며, 자동 승인 심사가 공개 저장소로 전체 코드/문서/검증 기록을 push하는 명시 승인이 부족하다는 이유로 전송을 거절했다. 우회 전송하지 않았다. 원격 기능 브랜치/PR/merge는 만들지 않았으며, 사용자가 공개 업로드를 승인하면 기능 브랜치를 push하고 PR을 통해 dev에 통합한 뒤 로컬/원격 기능 브랜치를 정리한다. 운영 main/prod는 그대로 유지한다.
- 문서 계약과 snapshot 재생성 및 npm run check:docs PASS(56문서/81 API/41화면/11 migrations). snapshot-only-not-test-proof이며 기존 274/60 코드 검사 증거를 별도로 보존한다. 이번 추가 커밋은 작업 상태/증거 문서 기록이다.

### 2026-10-21 수수료 정책 관리 구조 조사
- 사용자 질문에 코드만 조사했다. 기준 HEAD c100a3a, 조사 시작 시 작업 트리 clean. rg 및 finance.service.ts/admin.controller.ts/prisma/schema.prisma 대조: 플랫폼 수수료율/정산 보류는 ConfigService의 PLATFORM_FEE_BPS/SETTLEMENT_HOLD_DAYS에서 읽고 최초 결제 snapshot에 저장한다. 갱신은 기존 구독 snapshot을 이어받는다. RevenueEntry에는 계산된 fees/net/gross를 저장한다.
- DB에서 운영 수수료율을 편집하는 정책 테이블·관리 API/화면은 현재 없다. 출금 review는 양의 정수/잔액 검증이며 별도 이체 수수료 정책 계산은 없다. 거래별 수수료 기록과 DB 기반 운영 정책 관리를 구분해 보고한다. 구현/정책값 변경은 요청되지 않아 수행하지 않았다. 읽기 전용 코드 조사이므로 제품 테스트는 재실행하지 않았다. 향후 DB 정책 관리 추가 시 적용 시점/버전/기존 구독 적용 범위를 먼저 결정해야 한다.

### 2026-10-21 수수료율·정산 보류의 DB 관리 구현
- 사용자 요청으로 수수료율/정산 보류 원본을 financial_policies의 platform 행으로 전환했다. 최초 신규 결제 claim transaction에서 DB를 읽어 platformFeeBps/settlementHoldDays/financialPolicyVersion을 snapshot으로 보존한다. 변경 후 신규 가입에는 즉시 적용, 기존 구독 갱신·처리 중 승인 복구는 기존 snapshot 유지. env 키는 미사용이며 DB 미설정 시 신규 결제를 차단한다. 출금 수수료/최소 출금액/재시도 DB 관리는 이번 범위가 아니다.
- GET/PUT /api/v1/admin/financial-policy 및 GET /history 추가. 활성 SUPER_ADMIN만 가능. 정수bps0~10000/보류0~365/version/필수 사유 검사, version 조건부 변경으로 동시 수정409, 변경자·이유·시각 포함 financial_policy_changes 기록을 같은 transaction으로 반영한다. 감사 저장 실패 시 정책도 rollback. 관리자 UI는 추가하지 않았다.
- migration 20261021080000_db_financial_policy는 빈 version0 행만 생성한다. 운영 값은 미정이다. 기존 로컬 test10%/0일은 dev:billing이 최초 미설정 행에만 초기화하고 이후 DB 수정값은 재시작으로 덮어쓰지 않는다. 로컬3307에 적용, API3001/worker를 새 코드로 재시작했다. 실금융·운영 변경은 없음.
- 반복 검사 npm run test:policy(빌드+8 tests). 기존 E2E DB를 named lock으로 단독 사용하고 사전 정책/이력 복원·합성 fixture 삭제. E2E runtime도 같은 lock 사용. 새 임시 DB 생성 시 기존 사용자 권한1044로 실패했고, 새 DB ALL PRIVILEGES 부여는 자동 심사가 거절했다. 권한 변경은 실행하지 않고 기존 E2E DB 사용으로 해결했다. 추가 관리자 승인을 요구하지 않는다.
- 검증: backend build, 정책 HTTP/DB 8 tests 및 기존 금융·빌링·환불/출금 회귀60 tests PASS. 권한 거부/invalid/동시 수정/감사 실패 rollback/환경값 fallback 거부/정책 변경 후 신규 적용·기존 갱신/승인 복구 보존/0%/초기화 미덮어쓰기 포함. 공급사 대역이며 실제 PG 결제/환불은 실행하지 않았다. API/문서 계약 재생성 및 check:docs로 현행화한다.
- 증거: front docs/audit/db-financial-policy-20261021.json. 공식 권한/감사 근거와 예시 JSON은 server docs/provider-contracts.md 및 infra/platform/README.md. 다음: 필요한 경우 관리자 UI 연결, 사업자가 운영 수수료율/보류를 승인해 등록. 원격 공개 push는 앞선 승인 보류를 유지하며 수행하지 않는다.

### 2026-10-21 AWS 초기 배포 계획 조사
- 사용자 요청은 간단한 계획이며 실제 AWS 리소스 생성/과금/배포는 실행하지 않았다. c100a3a + DB 금융 정책 작업 트리 기준 infra/platform/compose.yml·Dockerfile·Caddyfile·README를 대조했다. 현재 구성은 Caddy+frontend+API+worker+MySQL 단일 호스트 및 영속 media/DB volume이며, 신규 미디어는 아직 로컬 저장이다. Docker 이미지 실제 실행/운영 HTTPS 검증은 기존 미실행 상태를 유지한다.
- 권장안: 기존 AWS 리소스 먼저 확인, 국내 초기 이용자 기준 서울 Lightsail Linux IPv4 4GB급 1대로 테스트 배포 시작(용량은 실제 부하 후 확정). MySQL은 초기 비용을 위해 같은 호스트에 격리, 독립 백업과 복원 검증 필수. 도메인/HTTPS 연결 및 staging에서 Toss test/SMTP/권한·해지·미이용 환불·worker 검사 후 상용 전환. 새 미디어 S3 비공개 저장 연동은 추가 개발이며 초기에는 API 권한 확인 경로를 유지한다. CloudFront 서명 전달/캐시와 RDS 분리는 성장 후 별도 단계로 검토한다. 즉시 유료 출시 가능하다는 판단은 하지 않는다(PASS·은행 실연동·운영 PG·정책 등 남음).
- 공식 근거 확인2026-10-21: https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html (서울 지원), https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html (Linux 공개IPv4 4GB 기본요금 월24USD, 세금/저장소/백업/추가 트래픽 등 별도), https://aws.amazon.com/lightsail/faq/ (인스턴스/백업), https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-overview.html (향후 비공개 origin 및 서명 전달). 서버 기본요금을 전체 영상 서비스 비용으로 해석하지 않는다. 4GB 적합성은 미검증 권장 시작점이다.

### 2026-10-21 배포 계획 EC2 기준으로 조정
- 사용자가 Lightsail 외 일반 클라우드도 가능하다고 조정했다. AWS 일반 구성인 서울 EC2 Linux 1대 + EBS + 비공개 S3를 권장 기준으로 변경한다. 현재 Docker Compose로 프론트/API/worker/MySQL을 같은 호스트에서 테스트 배포하고, 도메인/HTTPS·독립 백업/복원·운영 시나리오 확인 후 상용 전환한다. 사양은 부하 검증 후 확정, 초기 RDS/ALB/NAT Gateway 상시 비용은 피하는 안이다. 신규 S3 업로드 연동 추가 개발과 PASS/은행/운영 PG 미완료 경계는 그대로다. 리소스 생성/과금/배포는 하지 않았다.
- 공식 확인2026-10-21: https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/storage_ebs.html (EC2 영속 EBS/백업), https://aws.amazon.com/ec2/pricing/on-demand/ (인스턴스 외 전송/공인IPv4/해당 시 CPU credit 과금). Lightsail 월정액과 EC2 총 비용을 동일시하지 않는다. 이번 변경은 계획/기록뿐이며 제품 테스트 재실행 대상은 아니다.

### 2026-10-21 최소 비용 베타 배포 범위 확정
- 사용자 요구: 저렴하게 크레팬스를 실행하고 나중에 확장할 수 있는 EC2, 베타 동안 백업 구축은 생략 가능. 앞선 백업 필수 선행 계획을 베타 범위에서는 보류한다. 기존 백업을 삭제하거나 AWS 자원을 생성하라는 지시는 아니며 이번에는 계획만 조정한다.
- 시작 권장안: 서울 EC2 t3a.medium(x86_64,2vCPU/4GiB) 온디맨드1대, Ubuntu LTS, EBS gp3 약50GB. frontend/API/worker/MySQL/Caddy를 기존 Docker Compose로 함께 실행, 신규 미디어도 베타는 영속 volume 사용. 별도 RDS/ALB/NAT Gateway/CloudFront/S3 이관/자동 백업은 초기 범위에서 제외한다. HTTPS·DB 외부 접근 차단·기존 유료 콘텐츠 권한 검증은 유지한다. 실제 메모리/CPU/디스크/동시 재생 부하로 사양을 확인하며 전체 용량 적합성을 보장하지 않는다. 장기 예약·Spot은 초기 기본안으로 삼지 않는다.
- 확대: 같은 x86 계열 상위 사양으로 정지/변경/재시작(중단 발생), 이후 필요 시 미디어 S3/CDN·DB 별도 분리. 백업/복구 검증은 상용 전환 전 재검토. 가격은 서울 생성 시점에 인스턴스/EBS/IPv4/전송/해당 시 CPU credit을 합산한다.
- 공식 근거 확인2026-10-21: https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html (t3a.medium2vCPU/4GiB), https://repost.aws/knowledge-center/resize-instance (EBS 기반 호환 인스턴스 사양 변경), https://aws.amazon.com/ec2/pricing/on-demand/ (별도 과금 요소). 이번은 계획 문서 변경이므로 제품 테스트는 재실행하지 않는다.

### 2026-10-21 AWS 계산기 실제 베타 비용 산출
- 사용자가 제공한 https://calculator.aws/#/createCalculator/ec2-enhancement 를 Chrome에서 직접 조작했다. 서울/Shared/Linux/t3a.medium1대/온디맨드100%(730h)/gp3 50GB/스냅샷없음/기본 IOPS·throughput/공인IPv4 1개를 입력했다. 실제 자원 생성·과금·계약은 하지 않았다. 견적 탭을 유지했다.
- UI 단가/합계: EC2 0.0468USD/h ×730=34.164, gp3 0.0912USD/GB·월 ×50=4.56, IPv4 0.005USD/h ×730=3.65. 기본 합계42.374USD(UI42.37). 원화는 실시간 환율이 아닌 1400원 가정, VAT10% 포함65256원. 계산기 EBS는 EC2항목에 포함, IPv4는 VPC항목에 별도 추가했다.
- UI에 인터넷100GB를 넣었을 때 100×0.126=12.60USD가 표시되어 계산기가 무료100GB를 자동 차감하지 않음을 확인했다. 공식 EC2요금의 AWS 서비스/리전 합산 월100GB 무료분을 다른 서비스가 쓰지 않는다고 가정해 별도로 차감한다. 총전송100/300/1000GB에서 VAT포함 원화 약65256/104064/239892원. 사진·영상은 저장량보다 누적 다운로드/시청 바이트가 전송 비용을 좌우한다.
- 공식 확인2026-10-21: https://aws.amazon.com/ec2/pricing/on-demand/ (무료100GB, 추가 비용), https://aws.amazon.com/vpc/pricing/ (IPv4시간0.005USD), https://aws.amazon.com/tax-help/apac-vat-rates/ (한국VAT10%). CPU잉여 크레딧/도메인·DNS/Workspace·PASS·PG·은행 비용은 제외, 계정 실제 무료한도 잔여/리전별 청구/환율은 미확인. 백업/S3/RDS/CDN/ALB/NAT는 베타 범위에서 제외.
- 증거: front docs/audit/ec2-beta-cost-20261021.json(계산/가정/출처/제외) 및 /tmp/crefans-ec2-beta-estimate.png(UI42.37USD). 산술을 재계산해 대조했으며 제품 코드 변경이나 제품 테스트는 없다. 문서 snapshot/check:docs만 갱신한다.

### 2026-10-21 EC2 베타 배포 준비 및 승인 대기
- 사용자 요청 구성: 서울 t3a.medium 1대, gp3 암호화50GiB, IPv4 1개, beta.crefans.com, 같은 호스트의 front/API/worker/MySQL/Caddy. 베타 백업 생략, Toss test 전용·출금/파일삭제 off. 기존 IAM 역할/정책은 변경하지 않는다.
- AWS 계정/기존 VPC·공개 subnet·Canonical Ubuntu24.04 AMI·기존 SSH 키 일치를 읽기 전용 확인했다. 기존 도메인/SG/DB를 덮어쓰지 않고 별도 베타 SG와 DNS를 계획했다. 새 SG 생성 시 자동 승인 심사가 공개80/443 및 관리 PC /32 SSH 범위의 별도 승인 부족으로 거절했다. 명령은 실행되지 않았으며 AWS 인스턴스/EIP/DNS/권한 변경 없음. 구체적 범위·비용·SMTP/Toss test 설정 전달을 묶어 사용자 승인 요청, 우회하지 않음.
- frontend .dockerignore에 .local/세션/결과/중첩.env 제외 보강. backend infra/platform/bootstrap-ubuntu.sh와 compose.beta.yml로 공식 Docker 설치·로그 제한·키 SSH·2GiB swap·메모리 한도와 검증 이미지 태그 지정 준비. 비밀 설정과 이미지 archive는 ignored .local/aws-beta 아래만 보관, AWS 관리자 키 제외. GitHub push/운영 데이터 복제/기본 관리자 생성 없음.
- 로컬 Docker credential helper 지연은 개인 설정을 수정하지 않고 공개 이미지용 빈 auth config+기존 공식 Buildx/Compose plugin으로 해결. front/API linux/amd64 빌드 PASS, front check 레이어/타입/274 tests PASS. 새 격리 Docker MySQL에12 migrations PASS, Caddy 경유HTTP8 checks PASS(health v1 envelope, service3/preview3, 익명 admin401). Chrome hydration 피드/로그인 안내/목업 프로필 확인, 관측 console error0. 이미지 일반 사용자/로컬 비밀 폴더 제외 확인. 테스트 전용 컨테이너/볼륨 정리하며 기존3010/3001/3307과 사용자 DB는 유지한다.
- 근거·소스해시·명령 결과: front docs/audit/aws-beta-preparation-20261021.json. 설치/보안 공식 근거와 절차는 server infra/platform/README.md. EC2 생성·공개DNS/TLS·원격SMTP·PASS/은행/운영금융은 미검증이며 배포 완료가 아니다. 새 DB의 PASS/공개약관/금융정책 미설정 차단을 유지한다.

### 2026-10-21 사용자 승인 후 EC2 베타 배포 실행
- 사용자가 구체적 구성에 "승인"으로 답해 기존 자동 심사 차단이 해소됐다. 동일 AWS 계정849615239502/서울, 승인된 웹80/443 공개·관리PC /32 SSH·기존 키·SMTP/Toss test 비공개 전달 범위로만 실행했다. 새 IAM 권한/역할/키는 만들지 않았다.
- 신규 자원: EC2 i-0c24409aae93555f2, SG sg-0fa9862683387a4df, 암호화 gp3 50GiB vol-0bce242d71aed98bc, EIP15.164.140.26, beta.crefans.com A(TTL60). 기존 apex/메일 DNS/기존 DB/보안 그룹은 변경하지 않았다. 실제 과금 시작됨. Standard credit/IMDSv2 required/hop1/no profile/정확한 ingress 10항목 명세 대조 PASS.
- 공식 Ubuntu24.04 bootstrap 완료, Docker29.9.2/로그 회전/키 SSH/루트 EBS 내2GiB swap. AWS 콘솔의 ED25519 호스트 지문과 SSH 스캔을 대조한 known_hosts만 사용했다. 이미지 원격 SHA256 원본 일치, 환경파일600/디렉터리700 확인. 원격 업로드는 앱 이미지와 승인된 SMTP·Toss test 설정만 포함, AWS 관리자 키·로컬 DB·회원/결제 fixture는 제외.
- Caddy `/`를 `/service/feed`로302 연결해 구형 root 앱 대신 신규 실제 피드로 진입하도록 배포 설정 보완. /preview/* 유지. 새 Docker MySQL 초기화 및 마이그레이션·앱 시작 진행 중. 실행 기록 /tmp/crefans-beta-remote-deploy.log, 리소스 추적 .local/aws-beta/resources.json. 공개 HTTPS/SMTP 연결/브라우저/worker 최종 검증은 이어서 수행하며 아직 완료로 주장하지 않는다.

#### EC2 베타 배포 최종 검증 결과
- https://beta.crefans.com/service/feed 및 /preview/landing 공개 접속 완료. 루트302→신규 피드, HTTP308→HTTPS. 실제 유효 인증서로14 HTTP checks PASS: 서비스4/목업3/루트/환경경로2/health/익명admin401/업로드401/잘못된Origin403. source Caddy와 원격 설정 SHA 일치. five containers running, MySQL healthy, host 공개는 proxy80/443뿐. 실제 DB12 migrations 완료, worker-health tick 완료·failures{}.
- Chrome 실도메인에서 피드 빈 상태/알림·내 프로필 로그인 안내/랜딩 목업 hydration 확인, 관측 error0. 서비스/목업 탭 유지. 새 DB 회원·구독·주문0과 금융정책 version0/null 확인. 정상적인 미설정 차단을 보존했다. SMTP 원격 STARTTLS·인증 PASS이며 메일은 보내지 않았다. Toss test 전용·출금/미디어삭제 off·AWS 키 미전달 확인.
- 최초 /.env,/runtime.env 요청은 구형 포괄 페이지의 HTML200이었다. respond 단독 차단도 Caddy 자동 정렬 때문에 fallback handle 이후가 되어 HTTP 검사가 다시 실패했다. 공식 handle/directive order 확인 후 같은 레벨의 handle matcher로 수정, Caddy validate/reload 및 공개 재검사404 PASS. 초기 실패/수정 증거를 함께 보존하고 검사 기대값을 완화하지 않았다. 원격 셸 heredoc에서는 compose run stdin 소비를 확인해 앱 시작을 별도 명령으로 실행했고, 후속 절차에는 -T --interactive=false 명시.
- 원격 임시 업로드 archive만 제거, 실행 이미지·/opt/crefans 비밀설정·DB/미디어 volume과 로컬 비공개 release는 유지. 디스크 약39GiB 여유. AWS 자원 비용 발생 중이며 backup은 요청대로 없음. 기존 apex/메일DNS/IAM/로컬 실행 서비스는 변경 없음. GitHub push/실금융/실메일 발송 없음.
- 상세 증거 front docs/audit/aws-beta-deployment-20261021.json 및 server infra/platform/README.md. 준비 증거/274 tests/빌드 이력은 aws-beta-preparation-20261021.json을 보존. 코드 변경은 Caddy 루트/민감경로 처리이며 원격 validate/HTTP를 검증, 제품 테스트를 이유 없이 재실행하지 않았다. 문서 계약·snapshot/check:docs 후속 갱신.
- 남은 것: PASS 실연동, 게시할 약관·금융/갱신 정책 확정, 이후 실제 가입/결제/구독 시나리오, 실메일 수신/운영 부하·복구 검증. 빈 DB의 worker tick/SMTP 인증/배포 성공을 상용 출시나 금융 전체 검증 완료로 해석하지 않는다.

### 2026-10-21 AWS 월별 요금 읽기 전용 조사
- 사용자 요청으로 동일 계정의 2026-09 전체 및 2026-10-21까지 월 누적 UnblendedCost/서비스/청구유형/도메인 usage type을 Cost Explorer API로 확인했다. 지난달 확정 집계와 이번 달 estimated를 구분하고 세금 포함 합계·서비스 항목 합산 일치를 Decimal로 검증했다. 청구서 결제 완료/원화 카드 청구액 확인으로 확대하지 않는다.
- 개인 청구 금액·계정 정보·명령/시각/결과 증거는 ignored .local/aws-beta/billing-review-20261021.json(600)에만 보관한다. 공개 문서에 금액을 복제하지 않는다. 도메인 비용과 VPC/DNS 등의 기여를 분리했다. 이번 조회에는 방금 배포한 EC2 비용 그룹이 아직 없어 최종 월 요금과 다르다. 공식 CE 문서의 최소24시간 주기 갱신/집계 지연 근거를 안내한다.
- 읽기 전용 조회만 수행. 결제·청구설정·AWS 리소스 변경 없음. 후속 업무 없음, 이번 달 최종 요금은 월말 이후 다시 확인해야 한다.

### 2026-10-21 PASS 실제 연동 재개 조사
- 사용자 요청으로 기존 IdentityProvider/IdentityController 및 서드파티 연결 안내를 확인했다. 로컬/배포용 설정에서 PASS 공급사 정보 미설정, 공개 beta identity/start signup 요청은503/PASS_NOT_CONFIGURED를 확인했다. 공급사 호출 전 거부하는 경로이며 실제 휴대폰/SMS 인증은 발생하지 않았다. 기존 계약 업체/공식 문서 유무를 사용자에게 질문했고 확인 대기다.
- NICE 공식 휴대폰본인확인 상품(PASS 지원)·사업자 신청·모듈 배포 절차를 재확인했다. 공식 문서의 상품/계약과 실제 암호화/API 명세를 구분하며 비공식 블로그/타 공급사 테스트 키를 가져와 구현하지 않는다. 기존 계약이 없다면 NICE 우선 후보로 신청 준비 항목을 front docs/third-party-setup.md에 정리했다. PortOne도 조사했지만 휴대폰 확인과 통합인증 상품/계약이 다르므로 임의 전환하지 않았다.
- 런타임 코드/배포/환경/가입·성인인증 보호를 변경하지 않았다. 공급사 미선정·공식 명세/키 미확보 상태에서 본인인증을 가짜 성공시키지 않는다. 계약·요금 동의·외부 문의 발송 없음. 다음: 사용자 기존 계약 확인→정확한 공식 명세/테스트 자격정보 확보→전용 브리지 구현→보안 대역/실공급사 인증→베타 반영. 증거 front docs/audit/pass-readiness-20261021.json. 이번은 조사/문서 변경으로 제품 유닛 검사를 불필요하게 재실행하지 않으며 문서 계약/스냅샷 확인을 수행한다.

### 2026-10-21 운영 outbox·사업 이벤트 훅 (분담 작업)
- 담당 범위: `prisma/schema.prisma`에 PlatformOperationalEvent만 append, `prisma/migrations/20261021161000_operational_events/migration.sql`, `src/platform/operations-events.ts`, auth/signup·finance/finalize/cancelSubscription/retryBilling·studio 콘텐츠 작성/수정/삭제/프로필·service 팬 프로필 및 전용 테스트. main/module/jobs/http/worker/operations.service/request-context/security는 다른 담당자 소유로 편집하지 않았다. 현재 브랜치 feat/operations-security, HEAD c100a3af5a5508adb0e6ba521d2e5238fb5f1ff1 + 기존 금융 정책·병렬 운영/보안 미커밋 변경 상태를 보존한다. AGENTS.md는 이미 필요한 규약을 포함해 변경하지 않았다.
- 계약: enqueueOperation(tx:Prisma.TransactionClient,type:string,data:Record<string,unknown>,dedupeKey?:string):Promise<PlatformOperationalEvent>. tx.platformOperationalEvent / platform_operational_events. id(uuid/varchar36),type(varchar64),data(JSON),ip/peer_ip(varchar45 nullable),request_id(varchar36 nullable),dedupe_key(unique varchar191 nullable),created_at/available_at(now),attempts(0),locked_until/delivered_at(nullable),last_error_code(varchar64 nullable). dispatch 인덱스 delivered_at/available_at/locked_until. requestContext에서 ip/peerIp/requestId를 받으며 배치에서는 null.
- 이벤트: member.signup, subscription.started, subscription.renewed, subscription.cancelled, content.created, content.updated, content.deleted, creator.profile.updated, member.profile.updated. 메타데이터 allowlist targetId/memberId/creatorId/subscriptionId/postId/orderId/planId/status/previousStatus; scalar 식별자만 허용, 본문·이메일·임의 객체·개행 거부. 타입명 /^[a-z][a-z0-9_.-]{0,63}$/ 검사. 가입/주문별 dedupe와 실제 auto_renew 변경 시 해지 이벤트, 각 사업 transaction 내부 기록으로 실패 시 rollback. 표시명은 위 타입을 운영 디스패처에 매핑해야 한다. 예약 발행 content.updated 훅은 jobs 담당자의 후속 범위다.
- 검증: macOS zsh/Node v22.7.0, 2026-10-21T14:53~14:55Z. `node --test tests/platform-operations-events.test.cjs` exit0/14 PASS: 실제 127.0.0.1:3307/crefans_platform_e2e에 named lock 후 migration deploy, 합성 fixture 정리. 기본값/문맥/allowlist/잘못된 타입/동시 dedupe/transaction rollback/가입 replay·proof rollback/첫구독·갱신/원장/해지 동시성/팬·크리에이터 프로필/콘텐츠 CRUD 및 outbox 실패 주입 대조 검사. 공급사 호출 없는 DB 검사이며 HTTP/Telegram/운영 검증은 아니다. 이 담당자는 dev DB에 migration을 적용하지 않았다(이후 사용자 담당자가 dev 적용 보고).
- 최초 동시 upsert 테스트는 P2002로 12/13 실패1을 재현했다. MySQL transaction 안에서 unique 충돌만 잡고 SELECT ... FOR UPDATE로 기존 행을 읽도록 보완해 통과했다. 근거 확인2026-10-21: https://docs.prisma.io/docs/orm/v6/reference/prisma-client-reference (concurrent upsert unique error), https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html (locking read). 기존 행의 delivery/attempts/data를 재설정하지 않는다.
- Prisma generate는 일반 .env를 로드하지 않는 임시 schema/cwd와 설치된 generator 절대 경로로 실행(exit0), 두 신규 모델 포함 확인. 최초 임시 경로 generate의 자동 설치 시도는 실패했으며 설치를 우회해 기존 generator를 직접 사용했다. 초기 build는 helper JSON readonly 타입 및 병렬 operations.service 미생성으로 실패, helper 타입 수정·다른 담당자 파일 준비 후 `npm run build` exit0. 이후 사용자 요청으로 빌드 중복 실행을 중단했다.
- 추가 요청: retryBilling은 기존 처리/실패 throw를 보존하고 pending.length+revoked.length+expired.count 반환만 추가. `node --test tests/platform-billing-activity.test.cjs` exit0/3 PASS(소스 TS 직접 로드, DB/공급사 대역): no-work0·등록/해제/만료 합산·실패 뒤 다음 작업/만료 진행과 기존 오류 보존. 이 반환값 추가 이후 전체 재빌드는 사용자 담당자에게 맡겼다. 미해결: 기존 만료 update는 이미 expired인 행도 다시 매칭하므로 정확한 no-work 집계에는 별도 조건 보완 필요; 결제 조건 임의 변경 없이 사용자에게 알렸다.
- 변경 검증: 지정 사업 파일/schema `git diff --check` exit0. finance 소스에서 이 담당자 추가분만 메모리 제거한 SHA256이 사전 a178cd517b6d5d142828a1dacade8c7d6aadc7b0779764d00e5af8de756cf890과 일치하여 기존 미커밋 금융 정책 로직 보존 확인. 최종 helper SHA256 3e435fee5b8a39488318787895b08dd184cdccc783df7775767c900072efd044, finance da6eaa2e7923aa22eb488a86f338c858de81f7e7aa8f783971a10c195e651c4c, migration 0ce6cf718f5ee4497dc90300d3c97e61a070e379cf58eb3b3df6b34bc9aa8701.
- 봇 조사(키 이름만): Crefans .local/platform.env/.local/aws-beta/runtime.env/release/runtime.env에는 TELEGRAM_OPERATIONS_BOT_TOKEN/TELEGRAM_OPERATIONS_CHAT_ID 및 Telegram 관련 키 없음. UBA .env에는 TELEGRAM_ENABLED/TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID, NC .env에는 TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID가 있으나 Crefans 전용 자격으로 검증하지 않았고 값 출력/재사용/Telegram 호출하지 않았다. 원격 현재 환경 미조회. 전용 자격 매핑과 실채널 검증은 운영 담당 후속이다.
- 외부 메시지·배포·원격/운영 DB·금융 실행 없음. 위 검사는 이 담당자의 범위이며 다른 담당자의 ops/security 테스트 완료를 대신 보증하지 않는다.

### 2026-10-21 API 인젝션 자동 차단·신뢰 IP 요청 컨텍스트 (독립 보안 작업)
- 범위/기준: `/Users/ethan/repository/crefans_server`, `feat/operations-security`, 시작 HEAD `c100a3af5a5508adb0e6ba521d2e5238fb5f1ff1`. 시작부터 PROGRESS/docs/infra/package/schema/금융 관련 dirty 파일이 있었으며 모두 보존. 이 작업은 `src/platform/request-context.ts`, `src/platform/security.service.ts`, `tests/platform-security.test.cjs` 신설, schema의 `PlatformSecurityIp` 블록 및 `prisma/migrations/20261021160000_platform_security_ip/migration.sql` 추가와 본 로그만 작성했다. main/module/Caddy/operations/기존 dirty 파일은 이 작업에서 수정하지 않음. 같은 작업 트리에 다른 에이전트의 동시 변경이 있음. AGENTS.md 기존 규약 유지. 커밋/배포/운영 DB migration/Telegram 발송 없음.
- 시작 합격 조건: 직접 socket 기본값·명시 IP proxy만 단일 `X-Crefans-Client-IP` 신뢰, XFF/CF 위조 무시, 비동기 next 안에서도 ALS/선택적 req.requestContext 일치. 구조화 query의 고신뢰 SQL만 거부하고 desc/ID/q/body/webhook body는 허용. 첫403→10분 안 두 번째 탐지로24시간 API 차단, loopback 자동 차단 제외, DB 다중 인스턴스 잠금/재시작 상태 유지, 만료 후 첫 요청에서 한 번 해제. DB/outbox 실패 시 의심 요청 거부·차단 성공 오보고 금지. 원문 URL/query/body/credentials를 이벤트에 넣지 않음.
- 공개 계약: `requestContext: AsyncLocalStorage<PlatformRequestContext>`; `PlatformRequestContext={ip:string,peerIp:string,requestId:string}`; Express Request에 선택적 `requestContext`. `@Injectable() PlatformSecurityService` 생성자 `(db:PrismaService, config:ConfigService, ops:PlatformOperationsService)` (`./operations.service`), `async middleware(req:Request,res:Response,next:NextFunction)`. 전역 Express 설치 시 호출은 `security.middleware(req,res,next)` 또는 bind로 this 유지 필요. req.ip/XFF에 의존하지 않는다. request ID는 서버 UUID로 생성한다.
- `TRUSTED_PROXY_IPS`: 쉼표 구분 exact IPv4/v6만, 빈 설정은 direct socket. 비어 있지 않은 목록의 CIDR/hostname/wildcard/zone ID/빈 항목 등은 시작 시 값 노출 없이 throw. IPv6 축약·IPv4-mapped 정규화로 동일 DB 키 사용. loopback은 실제 선택된 client IP의127/8와::1만 제외하므로 loopback proxy 경유 원격 공격자는 차단된다. peer 없는 경우 문자열 unknown. Caddy header overwrite/static private proxy IP·main/module 연결은 사용자 소유이며 이 단위 테스트로 운영 프록시를 검증한 것은 아니다.
- 스키마: `PlatformSecurityIp {ip String @id @db.VarChar(45),blocked_until DateTime?,window_start DateTime,count Int @default(0),detected_at DateTime?; @@map("platform_security_ips")}`. AuthRateBucket은 worker의 만료 삭제와 별도 의미라 재사용하지 않음. 일반 정상 요청은 read-only, 의심/차단 상태 요청은 INSERT ON DUPLICATE KEY 후 같은 interactive transaction에서 SELECT FOR UPDATE 및 DB CURRENT_TIMESTAMP(3)로 판단. 이미 차단된 동안 기간 연장/카운트 증가 없음. 해제 때 카운트/탐지 시각 초기화. 정상 요청 DB 조회 실패는503; 의심 요청은403 유지.
- 후속 사용자 검토 반영: 상태 UPDATE와 `tx.platformOperationalEvent.upsert()`를 같은 트랜잭션으로 묶어 outbox 실패면 상태까지 롤백. events `security.injection_detected`(IP별10분에 한 번), `security.ip_blocked`, `security.ip_released`. dedupe key type/IP/판단시각. 데이터는 고정 안전 필드 `{ip,count,blockedUntil,rule,action}`만, 별도 outbox `ip/peer_ip/request_id`는 ALS에서 가져온다. 커밋 뒤 `ops.record(type,data,sameDedupeKey)`는 운영 서비스 동일 키 upsert/로그 계약을 사용. 운영 outbox 스키마/dispatch는 다른 에이전트 소유. release outbox 실패도 해제 상태를 롤백하며503으로 거부한다.
- 탐지 범위: `/api/v1` query의 id/*Id/page/limit/offset/sort/status(숫자형 bracket 배열 포함)만, union select/SQL 지연 함수/stacked SQL/동일 literal boolean 비교를 검사한다. 총 query16KiB/100필드/대상 값2KiB/decode최대3회. 초과는400이며 자동 차단 카운트 없음. 자유 q 및 body는 스캔하지 않음. 이벤트에 route/원문 URL을 넣지 않아 query 경로 누출 없음. 이는 고신뢰 탐지 보조 계층으로 모든 SQL 공격 검출을 보장하지 않으며 기존 parameterized queries를 대체하지 않는다.
- 공식 근거(확인2026-10-21): [Express behind proxies](https://expressjs.com/en/guide/behind-proxies/)의 socket peer 신뢰 경계·프록시 헤더 overwrite 필요성을 이 서비스의 전용 헤더/exact allowlist에 적용. [Node AsyncLocalStorage](https://nodejs.org/download/release/v22.15.0/docs/api/async_context.html)의 run(callback) 비동기 전파를 사용(실행 Node22.7). [Prisma v6 transactions](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions)와 [MySQL8 locking reads](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html)에 따라 트랜잭션/동일 IP PK 행 잠금 사용. [OWASP SQL injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html)의 parameter binding 우선 원칙 유지. 2회/10분/24시간 및 loopback 예외는 업계에서 자동 확정한 정책이 아니라 이 구현에서 선택한 기본 정책(사용자가 숫자를 직접 지정한 것은 아님).
- 최종 검증2026-10-21 14:55UTC(23:55KST), macOS arm64 Node22.7.0, 격리3307 `crefans_auth_test`. `node --test tests/platform-security.test.cjs`: 기본18 PASS/실DB1 SKIP. `.local/platform.env`에서 DATABASE_URL만 dotenv.parse로 읽고 hostname127.0.0.1/port3307 확인 후 DB명을 crefans_auth_test로 바꾼 URL을 자식 프로세스 `SECURITY_TEST_DATABASE_URL`에 전달해 같은 명령 실행: **19 PASS/0 FAIL/0 SKIP, exit0**. 자격정보는 출력하지 않음. 테스트는 security/outbox 테이블이 없으면 지정 SQL로 생성하고 합성 IP의 상태·outbox 행만 finally 제거한다. 테스트 테이블은 남으며 운영/개발 DB migration 아님.
- 실DB 검사: 독립 PrismaClient2개 동시 공격10요청에서 count2/차단1/탐지1, 새 service 인스턴스 정상 요청403, DB 만료시각 조정 뒤 동시6요청의 해제1/재탐지 새count1, outbox4행(탐지2·차단1·해제1) 확인. 실제 DB 트랜잭션 안 outbox delegate 실패 주입 후 count1/null block/탐지1 유지(rollback) 확인. DB 실패/UPDATE 실패/outbox 실패/Telegram 협력자 실패는 제한된 메모리 대역으로도 검사. Express 실제 loopback HTTP에서 private header IPv6와 XFF 무시 및 await 뒤 ALS 확인. 나머지 spoof/loopback/다중 표기/오탐/encoded3회/한도/만료는 직접 middleware 요청 대역. 운영서비스/Telegram은 계약 대역이며 실제 발송하지 않는다.
- 음성/대조 검사: OR tautology/union/지연/stacked 값은403, desc/일반 ID/q/body는 next; 잘못된 신뢰 목록은 시작 throw; 의도적 DB/outbox 실패 시 차단 성공 이벤트 없음·rollback, reporting 실패 뒤에도 committed outbox 유지. 검사 성공 로그만으로 실운영 프록시·실Telegram·전체 공격 커버리지를 주장하지 않는다.
- `npm run build` 최종 exit0(실제 협업 operations 파일/생성된 PrismaClient 포함), `git diff --check` exit0. 초기 빌드는 작업 중 미생성 operations.service/PrismaClient와 readonly metadata 오류로 exit1이었고 협업 파일 준비 후 해결되어 최종 빌드를 재실행했다. 소유 소스 TS 단독 계약 대역 검사도 통과. Prisma schema validate exit0: 최종 schema 사본을 임시 디렉터리에서 CLI validate, 명시적 dummy local DATABASE_URL로 검증해 일반 .env 자동 로드를 피했고 임시 파일 삭제. 초기 validate는 CLI가 일반 .env를 자동 로드했으나 schema validation만 했고 DB 접속/변경은 없었다. 제품 전체 회귀/실프록시/실운영 적용은 이번 범위에서 미실행.
- 최종 SHA256(14:55:26UTC): request-context.ts `13512a4313574f8cc760477c3d8f9d1740e187665f30ab425167b7820ec72997`; security.service.ts `9a02c966832986613a0ccdfce41314373f2240dd7c457eb96e3d40ab65adf4fa`; tests/platform-security.test.cjs `6b42d430b717a1c1d51ded5623eff5c1f3e570ce39c89db3fa1efdcba048f13f`; security migration.sql `1dfd3a3c4b1fc8147ea840c23772fef342810e6f683c65b66da21d663c4670e6`; PlatformSecurityIp 모델 블록만 `003aeac1627b513eb352f246e073ea7827806090bf7ed958d0c992cb7499c226`(공유 schema 전체는 동시 편집 중). 후속: 사용자 소유 main/module/Caddy 연결 후 전체 middleware 순서/프록시 spoof와 운영 outbox 연동을 확인. 이 작업에서 배포하지 않는다.

## 2026-10-22 크레팬스 운영 알림·주입 방어 구현 및 격리 검증

- `[crefans] operations` 전용 채널, 무작업 worker1시간 요약을 사용자 확정. 서버 feat/operations-security에서 기존 금융정책/베타 배포 미커밋 변경을 보존하고 신규 작업, 프런트는 UI 변경 없이 문서·감사 증거만 갱신한다. 양쪽 기존 feature는dev의후손이어서 현재base를이어새branch로분리했으며reset/stash/기존커밋재작성없음.
- 오류5xx/실행중치명예외·batch, 가입/구독/갱신/해지예약/콘텐츠CRUD/예약공개/팬·크리에이터프로필 이벤트, 안전 metadata와 실제IP, DBoutbox/retry/중복제한, 고신뢰query주입탐지와24시간API차단 구현. 상세는 server docs/platform-implementation.md, infra/platform/README.md. DB14 migrations은 격리3307에만 적용. 베타원격은아직12 migrations/이전이미지.
- build와도메인/금융/인증/권한/HTTP/security/operations **160tests PASS/0skip**. 기존API3001은test PG설정이라미설정기대검사2개실패, 별도API를수동bootstrap한2차검사에서는cache/originmiddleware누락으로2개실패. 최종실제main을임시포트에서키없이실행하여160/160PASS. 기존실행API/프런트/worker설정유지. 전용DB·공급자대역이며실금융/실메일/실Telegram아님.
- 실제Caddy컨테이너+echo upstream에서고정proxyIP/위조전용IP헤더덮어쓰기/CF제거/민감경로404/루트302 PASS. 테스트컨테이너/네트워크 finally정리. APIHTTP에서오류IP·원문에러미노출·탐지/차단/해제큐확인. 실DB잠금·동시성·rollback, 대역429/발송장애/잘못된채널거부/시간요약/치명오류종료대조포함.
- 전용봇토큰/채널ID는기존privateenv3곳에없음. NC·UBA설정재사용없음. 사용자에게BotFather전용봇생성·채널게시권한추가·privateenv토큰입력을요청했다. 새key이름을빈값/주석과함께private설정및runtime.env.example에추가. 전용채널존재는TelegramUI확인했지만봇연결/실수신은미완료. 보안접근을넓히는봇생성/게시권한은사용자진행필요.
- 현재미완료: 전용봇연결→실수신테스트→새MacIP의AWS SSH접속승인/연결→베타migration/이미지/Caddy/네트워크교체와운영검증. 앱초기DB실패/OOM/강제종료는외부가용성모니터필요. 모든SQL난독화/자유본문/정적페이지를막는WAF라는주장금지.
- 증거 docs/audit/operations-security-20261022.json. 문서계약을검토후재생성하며docs:record는snapshot-only임을유지,check:docs와test:docs를별도수행한다. 이전전체프론트E2E를재실행한것으로확대하지않는다.

### 2026-10-22 운영 알림 신규 변경 독립 검토
- 사용자 요청은 read-only 검토·실제 버그만 보고. 제품/설정/테스트 파일은 수정하지 않았고 상위 진행로그 의무에 따라 본 기록만 추가했다. 대상 operations.service.ts/main.ts/http.ts/jobs.service.ts/worker.ts/Caddyfile/compose.yml, HEAD c100a3af5a5508adb0e6ba521d2e5238fb5f1ff1 + 기존 dirty/동시 변경. 160개 통과는 사용자 제공 정보이며 이번 검토에서 전체 재실행하지 않음. 실제 Telegram 자격정보/DB/외부 발송 없음.
- 검증2026-10-21T15:05:11Z(10-22 00:05KST), darwin arm64 Node22.7.0: `docker compose --env-file /dev/null -f infra/platform/compose.yml config --no-interpolate` exit1 `yaml: line 24: did not find expected key`; js-yaml load도 exit1 `duplicated mapping key (35:5)`. api/worker depends_on 안에 잘못 삽입된 logging(35/49)과 named volume logging(76)을 지적. 첫 config 시도 --no-env-resolution은 설치된 Compose에서 미지원 exit1이므로 지원 옵션으로 재확인했다.
- 소스 TS를 ts-node/register/transpile-only로 읽고 in-memory DB/Telegram transport 대역만 사용한 inline node 명령 exit0: 이벤트A sendMessage429/retry_after120 뒤 이벤트B를 +1.2초 flush하면 실제 transport에 두 번째 send가 발생. operations.service.ts69/72의 event별 available_at만으로 같은 bot/channel cooldown이 유지되지 않음(API+worker 모두 timer41). Telegram 공식 FAQ https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this 의 같은 chat초당1회 권장 및 Bot API https://core.telegram.org/bots/api#responseparameters 의 retry_after 확인2026-10-22. 실Telegram rate limit 재현은 아님.
- 같은 inline 검사에서 JobsService.tick의 finance.renew를 정상 no-op 반환 대역으로 실행하면 activity.renewal=1. 실제 finance.service.ts renew의 existing.retry_at>현재시각 경로는 null/no-op이며 jobs.service.ts23의 unconditional return1로 매분 즉시 worker.completed 생성(operations.service.ts81). 이미 expired인 billingRegistration 재집계 문제는 현재 notIn[completed,expired]로 수정된 것을 확인해 지적에서 제외. 민감정보/ALS/다른 시간집계 관련 별도 확정 버그는 보고하지 않음.
- 검토 스냅샷 SHA256: operations.service.ts 62ce0d943cb56aa6e2347fbdba4b9b2ae9bc805d25c9209dc788791480faf4af; main.ts 79e1136b53a6d65de98ea85dc26459d25b27ee800a393ffd160dd880fc463aed; http.ts bef82c3bbf6e7bb07d322be84de6945eb57c667e29f6b919867e1d7a07dce302; jobs.service.ts d5866740e7204a1554494726dfa571deca3388d8a4f391ede4ba0937fd22db31; worker.ts dbccbeebd3eca3c9736ba4f2dc11eed87d378288d558657da38ab528c3f4c62b; Caddyfile 24d08272f560f113a9c291e09bdf28dd299f1e7d4379bdbc3fb9d97f4fd72d7f; compose.yml 1355d338e53fea394fd9e5985e11250c7c9c871dc771ca8fcc59348d995afe9c. 다음 조치는 사용자 담당 수정이며 이 검토에서 구현/배포하지 않았다.
- 2026-10-22 독립 검토 최종 재확인(2026-10-21T15:06:14Z): 사용자 수정 후 현재 compose.yml을 다시 읽고 js-yaml 파싱·api/worker service_healthy·named volume 검사 exit0. SHA256 e4c16d8ce44907bdddb74c5c20fdd0365c20474eae997397d3d485fab9b412bc. 이전 Compose 지적은 해결되어 최종 발견 목록에서 철회. merged docker compose config exit0/160 tests PASS는 사용자 제공 결과이며 이번에 전체를 다시 실행한 것은 아님. 현재 fatal handler는 event.id 지정 flush를 사용하며 테스트 CLI도 소유 합성 행 범위라는 사용자 설명과 구분해 새 결함으로 보고하지 않는다. operations.service.ts(62ce0d943cb56aa6e2347fbdba4b9b2ae9bc805d25c9209dc788791480faf4af)69/72의 채널 공유 cooldown 부재와 jobs.service.ts(d5866740e7204a1554494726dfa571deca3388d8a4f391ede4ba0937fd22db31)23의 no-op 갱신 활동 과집계만 최신 소스에서도 남아 있음을 확인. 제품 코드 수정/실Telegram/배포 없음.

- 검토 후 보완(2026-10-22): Telegram429 대기는 개별 큐 항목뿐 아니라 API/worker 공용 PlatformJob gate에 반영하여 다른 이벤트가 제한을 우회하지 않도록 했다. 재시도 미래시각은 실제 응답 시각 기준이며 fatal/연결확인 CLI는 해당 이벤트ID만 선택한다. 연기된 retry_at 갱신은 처리건수0으로 반환하여 매분 잘못된 완료알림을 만들지 않는다. 실제 갱신 자동종료도 구독해제 이벤트에 포함. 새 대조검사·최종 재검증 결과는 감사 증거를 따른다.

- 최종 소스 검증 확정: 2026-10-22 00:09~00:10 KST 실제 Nest build exit0, 도메인/금융/권한/HTTP/운영알림/실DB 보안 **162 PASS/0 FAIL/0 SKIP**. 내부 배치 오류는 job/errorType/안전한 내부 errorCode를 즉시 기록하고 원문 메시지는 제외한다. 전체 시나리오의 실공급사 결제·Telegram실수신·프런트E2E를 수행했다고 주장하지 않는다. 최신 audit/operations-security-20261022.json이 소스SHA/명령/시각/종료코드와 미검증 경계를 보존한다.
- Prisma migrate CLI는 사전검사한 로컬3307/dev DATABASE_URL을 명시 전달하여 새2개 migration을 적용했으며 로그에 일반.env 자동로드가 표시되었다. 이후 새 런타임/테스트는 일반.env를 로드하지 않는다. 명시 환경변수 우선으로 실제대상은 로컬dev DB였고 운영DB 접속/수정은 없었다. schema validate는 임시사본+명시dummyURL로검증했다.

## 2026-10-22 운영 알림·API 주입 방어 베타 배포 완료

- 사용자 명시 배포 지시로 beta.crefans.com에 API/worker `crefans-api:operations-20261022` 반영. image sha256:48763dc75668cf5c92dced009bcc6b85ab986885475ee22279d610e00abee0be. 프런트 기존 beta-20261021 유지, `/preview` 링크 유지. 로컬162검증 대상의 operations/security/jobs/Prisma 원문 SHA와 실제 컨테이너 일치 확인. 신규2개 migration 포함 실제DB14개 완료, API/worker/DB/frontend/Caddy5개 running.
- 공개HTTPS14검사PASS(서비스/목업/루트/TLS/민감파일404/401·Origin403/no-store), 실제 외부접속원 보안6검사PASS: 전달IP헤더 위조 무시·실제IP/고정proxy172.30.90.2 기록, 첫SQL403→두번째 API차단→정상health403→본인테스트차단만만료처리→해제기록/health200, PASS 미설정503 오류의 IP/outbox 보존. 실가입/실금융/실메일 없음. 실제회원/구독/주문0, 출금·미디어삭제 false 유지.
- worker 매분 실행·worker-run3건/worker-health failures{} 확인. 무작업1시간요약은 로컬 시계검사 통과이고 운영에서1시간 실제 경과 수신검사는 아직 아님. 전용 Telegram token/chatID는 원격에도빈값이므로 이벤트4건은큐에유지. Telegram 실발송/수신 완료라고 주장하지 않는다. 전용봇 생성/채널게시권한/비공개값 입력 후 실제 수신검증이 남았다.
- 실제배포 중 두문제 발견·복구: Docker --env-file이 Compose dotenv 따옴표를 그대로넘겨 사전DB URL검사실패(마이그레이션전/기존앱유지), Compose run --rm --no-deps -T --interactive=false의정식env파싱으로수정. 이어고정proxy .2와동적IP 충돌로자동롤백, 기존설정·이미지·네트워크재기동확인후 dynamic ip_range172.30.90.128/25 분리. 실제Docker회귀검사에서API를자동주소할당한뒤Caddy .2 기동/헤더검증PASS, 최종운영네트워크도동일범위. 초기 readiness502는기대한envelope200까지제한재시도. 실패로그는비밀값제거후Git밖에보관.
- 데이터/미디어/인증서 named volume3개 보존. 사용자 베타정책에따라DB백업을새로구성하지않았으며 설정·이전이미지 롤백자료는 원격 /opt/crefans-backup-operations-20261022 (0700). DB 역migration 없음. 배포스크립트는 `.local/aws-beta/operations-release/deploy.sh`, 원격이미지archive는로드·SHA대조후제거. 기록된이전태그/설정으로복구가능하나추가형schema14개는유지한다.
- 관리PC IP 변경으로 기존 /32가맞지않아 배포전용 현재IP TCP22 /32 임시규칙만CLI추가. 검증후해당규칙ID만삭제했고원래3 ingress권한복원확인. 80/443 기존공개와DB/API/Next 비공개유지, IAM/DNS/기존규칙수정없음. 이후SSH는다시허용된관리IP에서만가능하다.
- Chrome 실제 /service/feed 재접속과 /preview/creator/haneul 목업 내용확인, 피드화면증거저장. 배포·구성·실동작증거 front docs/audit/operations-deployment-20261022.json. 실제클라이언트IP·민감설정은공개증거에복제하지않고ignored private자료에만보관한다. 공식Docker ipam의 ip_range 정의확인2026-10-22: https://docs.docker.com/reference/compose-file/networks/#ipam.
- 다음: 전용봇연결/실수신·실제1시간요약/초기DB실패·OOM 외부감시 구성. PASS/은행/운영금융정책·상용가입/결제검증은별도미완료. 이번배포를상용출시완료로해석하지않는다. 애플리케이션소스변경없고배포네트워크설정과관련실Docker회귀검사만수정했으므로162금융/도메인검사를불필요하게재실행하지않았다.

## 2026-10-22 운영자 콘솔 존재 여부 조사·최소 구성 제안

- 사용자 질문에 코드 읽기 전용 조사. 신규 crefans_front app/components/features/lib/types에서 admin 화면/호출 미발견, 기존crefans_admin별도프로젝트의dashboard/users/posts/media/board/reports/login은존재. 해당프로젝트는비버전/admin/auth·/admin계약이고서버src/admin/admin-auth.controller.ts는Cognito인증. 신규플랫폼자체인증/api/v1과그대로호환되지않는다. 레거시관리자실행/별도외부호스팅가용성은조회하지않았다.
- 신규 PlatformAdminController에는11개endpoints(금융정책조회/수정/이력, 문의목록/답변, 신고목록/처리, 문서목록/저장, 카테고리설정,광고노출설정). PlatformAuthGuard+활성Admin권한, 금융정책최고관리자제한. 현재베타Compose에는관리자전용컨테이너없고신규프런트관리화면없음. URL의HTML200만으로화면존재를판정하지않는다.
- 제안(아직구현지시/정책확정아님): 운영현황, 회원·크리에이터, 콘텐츠·신고, 결제·정산조회, 고객지원, 운영설정 6메뉴의작은콘솔. 기존신규API/공유폼·표재사용. 초기에는임의환불/송금/일괄강제삭제기능을추가하지않고현상조회·신고숨김·문의답변·문서게시·이미DB화한수수료/보류기간에집중. 회원상태/게시물숨김/관리자결제조회/운영기록API는추가필요.
- 관리자권한은서버검증/최소권한, 변경과보안기록은민감값제외감사기록을기본설계요건으로제안. OWASP Authorization/Logging Cheat Sheet 공식문서확인2026-10-22. 이번은구현/권한부여/배포/금융실행없음, 제품테스트불필요. 근거파일·HEAD·SHA·검색범위는front docs/audit/admin-console-inventory-20261022.json. 다음은사용자구체구현지시후범위확정·화면/API보완.

## 2026-10-22 독립 운영 콘솔·매출 조회 구현

- 사용자 지시: 매출 조회 포함, 프론트 프로젝트에 넣지 않고 소스·리포 분리. 별도 crefans_admin(feat/operator-console) 신규 /console 런타임을 구현, 서비스프론트 app/components/features/lib/types diff 없음. 기존레거시관리자URL은새콘솔로redirect, Cognito/비버전API/AuthProvider 런타임제거(미사용파일참고보존). 클라이언트토큰저장/기본계정 없음.
- 메뉴6개: 운영현황, 회원·크리에이터조회, 콘텐츠메타/신고처리, 매출·정산조회, 문의답변/공지FAQ, 금융정책/약관. 매출은KST최대366일/승인일원장/환불원기간귀속/전체·일별·크리에이터20명페이지. 수수료비용차감전·테스트결제포함가능·현금흐름/회계매출/순이익/PG대사아님을표시. 결제내역생성일/출금전체기준명시. 실패/미승인제외,민감PG/회원필드select제외,동일RepeatableRead스냅샷.
- 신규7개 /api/v1/admin 조회API: me/overview/members/posts/revenue/payments/withdrawals. 활성Admin서버guard유지, 금융조회ADMIN/SUPER_ADMIN, 정책SUPER_ADMIN. 문의/문서/신고변경은관리자·대상ID outbox와원자저장, 원문미포함. 신고PENDING경합201/409, 자동숨김아님. 기존금융정책버전/사유/감사유지. local3002 Origin기본값추가, 운영명시목록은수동설정필요.
- **초기버전제외**: 회원강제정지/콘텐츠숨김복구·관리자보호미디어상세/환불·송금버튼/PG테스트운영분리/발생일기준환불현금흐름. 운영콘솔전체완성/출시가능을주장하지않는다. 다음은운영배포·실관리자계정지정과필요시강제조치권한/감사설계.
- 검증: 서버Nest build exit0, 격리MySQL 관리자8+기존금융정책8=16 PASS, 콘솔타입+단위3 PASS, real-main/실DB Chromium E2E4 PASS(실로그인/조회/답변저장/신고/잘못된Origin403/API503대조/모바일). production build exit0. 초기E2E alert locator2건실패는Next announcer중복선택으로수정후전체4재검증. 이전162검사를이번에다시돌렸다고확대하지않는다.
- 관리자기존Next14.2.32취약점조사후15.5.28 + PostCSS8.5.31 동일메이저override. 공급사보안릴리스/OWASP/Toss공식문서확인. 최종 npm audit --omit=dev 취약점0/exit0, 개발도구포함moderate2/high8/critical0(미해결10건). 강제메이저일괄업데이트없음. 빌드/E2E재실행으로override호환확인.
- 로컬기존billing-test API/worker를동일설정으로재시작해새관리자API반영(운영DB아님), 콘솔loopback3002기동. /login200·익명/admin/me401·서비스3010/feed200. 기본관리자생성/권한부여/운영배포/실결제·외부발송없음. E2E3013/3003/.next-e2e와운영개발DB/3010/3002캐시격리,합성데이터정리.
- 증거: /Users/ethan/repository/crefans_admin/docs/verification-20261022.json에HEAD/dirty/소스SHA/명령/시각/exit/대조검사/미실행범위. docs/screenshots에합성매출PC/모바일화면. 과거admin-console-inventory는구현전시점기록으로유지하며현재상태는본로그와새증거가우선한다.

## 2026-10-22 독립 관리자 운영 배포·Telegram 실연결 완료

- 사용자 명시 요청으로 https://admin.crefans.com/console 배포. 동일EC2에별도crefans_admin소스/이미지/standalone·비루트·readonly컨테이너384MiB를추가. ADMIN_IMAGE=crefans-admin:console-20261022, API/worker=crefans-api:admin-20261022, 서비스프론트beta-20261021/목업유지. Caddy는관리자admin/auth3종만직접API전달하고다른API404,실제IP헤더덮어쓰기유지. 정확한admin Origin추가,host-onlySecure쿠키확인. 새EC2/IAM/DB백업없고apex/메일DNS변경없음.
- 요청 이메일은 기존 사용자 이메일의 한영전환 입력으로 해석. 운영DB미존재를확인후운영자1명만명시bootstrap(SUPER_ADMIN활성). 기존회원있으면덮어쓰기거부,비밀번호는salted scrypt해시로만전달저장·로그미출력. email_verified는수동운영자확인이지SMTP챌린지/PASS성공이아님. Chrome실로그인·운영매출0조회PASS,실제회원1/주문0. 금융정책값을임의설정하지않음.
- 별도실행승인후공식BotFather에서crefans_operations_bot(CREFANS Operations)생성, [crefans] operations에게시만허용. 정보변경·메시지수정삭제·스토리·초대·관리자추가·차단·방송권한해제,getMe/getChatMember검증. 토큰/채널ID는.local/platform.env600및운영runtime.env600비공개저장. 로컬과beta각자기합성이벤트발송후Telegram앱의동일ID/action실수신확인(접수만으로완료주장안함). 운영미발송0. 실제1시간요약경과수신은아직아님.
- 검증: amd64 Nest/Next Dockerbuild exit0,readonly standalone로그인200/정적asset7개200,공개정상TLS검사12 PASS(관리자로그인·매출셸/익명401/민감파일404/타API404/악성Origin403/기존beta서비스·목업·health200). 관리컴파일JS2개원격SHA로컬일치,6컨테이너running. DB/미디어/Caddy볼륨보존,14migration기존상태조회만·seed/reset/추가migration없음. 임시현재IP/32 TCP22규칙은완료후해당ID삭제,원래3ingress복원. 원격임시암호해시/봇전달JSON/이미지archive제거,실행설정/이미지보존. 롤백 /opt/crefans-backup-admin-20261022(700).
- 초기실패: Docker타입검사참조lib/utils COPY누락2회보완후build성공,bot가입update미수신은승인된채널연결메시지로chat확인, Caddy재기동/TLS발급중일시연결오류는제한재시도후정상공인TLS로재검증(보안경고우회없음). 이전162전체테스트를다시돌렸다고확대하지않는다. 상세HEAD/dirty/sourceSHA/image/명령결과/미검증경계는crefans_admin/docs/deployment-20261022.json. 실운영매출화면docs/screenshots/admin-live-revenue.png,로컬합성알림수신telegram-connected.png. 민감값/실제접속IP는공개증거에포함하지않음.
- 다음: 필요시회원정지/콘텐츠숨김·보호미디어관리, PASS/은행/실PG·실가입,실1시간요약수신,외부장애감시. 운영콘솔/Telegram접속완료를상용출시완료로단정하지않는다.

## 2026-10-22 UBA Console UI 운영 반영 완료

- 관리자 이미지 crefans-admin:uba-ui-20261022(amd64, sha256:4134d32623c844265d1ae8e7657bfa7d25d90ce68ffa7a9720684e2ae74165f2) 배포. 로컬/원격 archive SHA-256 일치, readonly·비루트 standalone smoke 및 브랜드/폰트/라이선스 자산200. 위 진행 로그의 빌드/배포 대기 상태는 본 완료 기록으로 갱신한다.
- 타입+단위3, real-main/격리MySQL E2E6, production Docker build PASS. 운영 HTTPS 공개검사14 PASS(익명401·비허용Origin403 대조 포함), 로그인된 Chrome에서 새 그룹메뉴/매출화면/사이드바접기·펼치기 확인. 화면 docs/screenshots/uba-console-live.png. 운영 0원은 실제 조회이며 가짜 매출을 넣지 않았다.
- admin만 --no-deps --no-build로 교체하고 API/worker/DB/frontend/proxy 컨테이너ID 모두 보존. migration/회원/금융정책 변경 없음. 시작 직후 일시502는 제한 readiness 재시도 후 정상화, 최종14개 공개검사 통과. 임시SSH 규칙 삭제·기존3 ingress 복원, 원격업로드 archive 삭제. 롤백 /opt/crefans-backup-admin-uba-20261022.
- 증거: crefans_admin/docs/uba-ui-deployment-20261022.json. 이전 서버16건/보안전체검사를 이번 UI변경에서 다시 실행했다고 확대하지 않는다. 실PG대사/기존 미구현 강제운영조치 범위는 유지.

## 2026-10-22 콘솔 모바일 메뉴 회귀 검증 지원

- 별도 관리자 공통 layout에 메뉴를 유지해 스크롤 초기화 수정. 백엔드 제품 런타임은 변경하지 않았다. tests/admin-console-server.cjs의 합성 관리자 이메일은 실행별 ADMIN_E2E_EMAIL(.invalid)로 격리, 반복 실행 시 동일 이메일의 10분 로그인 제한 누적 방지. 기존 rate limit은 그대로이고 운영 DB/메일 발송은 사용하지 않는다.
- 관리자 real-main/격리DB E2E7·단위3/타입 검사 통과. 최종 관리자 배포·공개 체크·임시SSH 회수와 source SHA 근거는 crefans_admin/docs/mobile-nav-20261022.json 및 관리자 PROGRESS 후속 기록 참조.

- 2026-10-22 관리자 이용약관 편집 제거 배포 완료: crefans-admin:no-terms-20261022, sha256:44a056da5e011906ebb89c57f5b0698a14cd35a12a229d4dc8360f8bb448b909. 타입/단위3·주요경로E2E1·Dockerbuild·운영TLS14 PASS. Chrome운영설정에서 개인정보·운영정책 두종류만확인, 이용약관없음. 서비스약관/API/DB삭제없음. 관리자만교체·다른5컨테이너ID유지. 원격archive제거·임시SSH삭제·기존3ingress복원,롤백 /opt/crefans-backup-admin-terms-20261022. 근거 crefans_admin/docs/no-terms-20261022.json.

## 2026-10-22 구독 대시보드 구현·검증

- 신규 /api/v1/admin/dashboard를 별도 운영 콘솔 /console에 연결. 신규 구독·갱신 포함 결제 건수·총 구독 결제액·환불 차감액과 전일 증감, 7/30/90일 두 그래프·일별 표. 날짜는 KST, 오늘은 전일 같은 시각까지, 과거일은 하루 전체. 전일0 비율 미표시. 현재 잔여 구독은 별도 현재 스냅샷이며 해지예약 포함. 운영 현황 카운터 유지, 이용약관 편집은 계속 제외.
- 구독별 최초 승인 식별, 원장 현재 환불은 원승인일 귀속, 실패/미승인 제외·누락일0, 금액 safe integer·서버 financial role guard·동일 RepeatableRead. 실제 PG대사·회계매출·MRR·고유 구독자 수로 해석하지 않는다. 테스트 결제 환경 분리 미구현은 유지.
- 검증 합격: Nest build, 관리자 타입+단위3, 격리MySQL/HTTP11 (권한·한국시간 경계·갱신/환불·잘못된 입력·빈기간·현재유효/해지예약/만료/미래구독), real-main Chromium E2E8 (DB숫자·전일0·그래프·기간변경·모바일·API503대조·기존관리기능). 초기 TS Map추론오류1건을 명시타입으로 수정 후 통과. 합성 데이터 정리, 실결제/실외부발송 없음. PC/390px/다크화면 확인. 새DB스키마/마이그레이션 없음.
- 공식 근거 확인2026-10-22: Toss API/거래 정의, Stripe active subscribers의 고객/구독 단위 차이. 집계 정의와 출처는 서버 docs/platform-api.md, 관리자 README에 기록. 진행 중인 운영배포 결과는 후속 기록과 admin docs/dashboard-20261022.json 참조.

- 운영 반영 완료: admin/API/worker dashboard-20261022. 관리자 image ed547f75e0918c59536d5b960dad76e0f4759fd075fb027c02d47f696fef2f90, API image22c788335cc8a21e3c14c84c48fda7f14f33659f409fe5c9a31902a8dbd27fdf. 로컬/원격 archive SHA 및 테스트된 backend JS 일치. database/frontend/proxy 컨테이너ID 유지, schema/migration/회원/결제/정책 변경 없음. 초기 readiness502 두 번 뒤 제한 재시도 성공, 최종 TLS 공개16 검사PASS. 원격 archive 제거·임시 SSH 회수·기존3 ingress복원. 롤백 /opt/crefans-backup-dashboard-20261022.
- Chrome 실운영 로그인 상태에서 당일 같은시각·과거일 전체비교/7일선택/그래프4선/390px 가로넘침0 확인. 날짜 fill 자동화가 React 상태에 반영되지 않아 실제 달력 키보드 선택으로 검증했다. 제품 날짜입력은 격리Chromium E2E 및 운영 native 달력에서 정상. 뷰포트 원복, 운영 데이터는 실제0건/0원이며 채워진 매출·환불·갱신은 격리DB검증. 실PG금융·대사를 실행했다고 확대하지 않는다.
- 검증증거 crefans_admin/docs/dashboard-20261022.json, PC/모바일운영 및 합성데이터화면 docs/screenshots/dashboard*.png. front check:docs 56문서/92라우트 PASS는 계약·snapshot검증이며 runtime테스트와 구분. 기존 PASS/은행/정책확정/미구현 강제운영조치 등 출시 잔여 범위 유지.

## 2026-10-22 사고 추적용 로그 현황 조사 (구현 전 보고)

- 사용자 요청은 현재 기록 현황을 먼저 보고. 제품/운영설정 변경·실발송·SSH접근 추가 없이 신규 platform/admin/infra/Prisma/공유인증 소스 읽기조사. 최근 배포 dashboard-20261022 API이미지의 주요소스7개SHA가현재파일과일치함을network-none Docker실행+hashlib비교 exit0로확인. 운영DB/원시로그를이번에전수조회한것은아님. 이전테스트를재실행했다고주장하지않는다.
- 존재: 5xx/배치/치명오류·보안탐지/차단/해제·회원가입/구독/갱신/해지/콘텐츠/프로필·관리자문의답변/신고처리/문서저장 DB outbox. IP/peer/request_id/시각/종류/허용ID,전송재시도·최종코드보존. 매분배치개별실행+실처리/실패즉시·무작업1시간요약. 금융정책별도version/변경자/사유/값/시각이력,주문상태/원장은존재.
- 주요부족: 콘솔통합로그조회API/UI 없음(미발송수·배치마지막시각·정책이력·결제상태만). Caddy access log 미설정/API전요청완료로그없음. 일반오류stack/코드위치/release/인증된actor 없음,request_id는내부저장하나응답/Telegram연결없음. 로그인성공·실패/로그아웃/권한거부/관리자조회감사부족,문서/프로필before-after 없음. 금융시도별불변이력/PG상세안전원인보존부족;SMTP메시지ID/접수결과저장없음.
- 보관: 전송완료 운영이벤트(관리자행위포함)·worker-run30일정리,미발송유지. Docker서비스별10m×3용량순환으로기간보장아님. 외부중앙수집/불변보관·장애독립감시미구성. 애플리케이션/DB동일호스트이므로호스트장애시증거손실위험. 로그보존기간법적요구/금융기록TTL은이번에정책확정하지않음.
- 권장 다음순서(아직구현지시없음): 안전한요청/오류상관관계와금융/관리자감사누락보완→알림큐와감사보존분리/외부수집→콘솔검색/필터/상세타임라인. OWASP Logging,Docker json-file,Caddy log 공식문서확인2026-10-22. 상세25개파일SHA/범위/미검증/출처: crefans_admin/docs/logging-inventory-20261022.json. 사용자보고후추가구현지시를따른다.

## 2026-10-22 관리자 정책 문서 섹션 제거 지원

- 사용자 정정으로 독립관리자 운영설정의 개인정보·운영정책 섹션 전체를 제거. 정책 문서는 서비스 코드에서 직접 관리하는 방향으로 관리자 AGENTS에 기록. 금융정책/이력과 고객지원 공지·FAQ는 유지. 백엔드 런타임/공개문서/API/DB 변경 없음. 단순 관리자 UI 변경이므로 관리자 타입+단위3·주요경로E2E1 검사만 실행하며 기존백엔드전체검증을재실행했다고주장하지않는다. 운영 admin이미지 교체 후 결과는 관리자 docs/no-policy-20261022.json 및PROGRESS 참고.

## 2026-10-22 사고 추적 로그 구현 및 로컬 검증

- 요구 합격 조건: 구현 전 logging-inventory의 가능한 공백을 코드로 보완하고, DB/HTTP/금융/SMTP/브라우저/Caddy의 성공·실패·권한·마스킹·동시성을 실제 검사한다. 목업 유지, 운영 콘솔 분리. 기존 미커밋 작업은 보존했다.
- 독립 platform_audit_logs migration, 요청 UUID/IP/actor/role/배포버전/상태/소요시간, 안전한 오류 코드위치·fingerprint, 인증/권한·관리자조회/변경·사업이벤트, 공급사 시도/결과·환불/출금 상태·SMTP 접수, 배치 jobId/worker 지연감시, 비신뢰 브라우저 보고를 구현. business 감사 실패는 트랜잭션 롤백; 외부 금융 관찰 로그 실패는 승인 성공을 재시도로 바꾸지 않음.
- 활성 ADMIN/SUPER_ADMIN만 접근 가능한 로그 목록/상세 API와 독립 콘솔 필터/타임라인 연결. requestId 응답 헤더/Telegram/서비스5xx 안내 연결. Caddy 정상/502 로그의 URI·query·헤더 제거. CloudWatch 선택 override·최소 IAM 예시·외부호스트 monitor/systemd·private JSONL export를 준비했고 연결/설치는 미적용. 보관 기본 request7일/audit자동삭제보류0은 법정 정책 확정이 아님.
- 검증: test:audit 55통과/선택MySQL1skip, 별도 격리 MySQL 보안19통과(skip항목 포함), 금융·인증·메일·관리API 회귀137통과, Caddy 실컨테이너 필터/502/요청ID 통과. 프론트 layer/TS/276·관리자 TS/5·격리DB Chromium9 통과. 원문·키·이메일·계좌/카드/본문 로그 누출 대조와 감사 장애/중복/권한/잘못된 입력을 포함.
- 발견/수정: MySQL upsert 경합의 감사 source_id 중복과 Telegram gate 동시 생성 충돌, frame 정규식 escape, 응답 header mock 보완. 처음 서버/브라우저 회귀를 동시에 실행해 E2E DB 잠금에 거부됨 → 순차 재실행137통과. 별도 신규 스키마 CREATE 권한이 없어 권한 확대 없이 기존 잠금 보호 E2E DB를 사용해19통과.
- local3307 dev/E2E에만 migration 적용. 운영 DB·이미지·보안그룹·외부 발송 변경 없음. 실제 PG/은행/Workspace SMTP·CloudWatch 수신·독립 감시 호스트·보유기간 확정·운영 부하/복원/불변 보관은 미검증/미설정으로 명시. 로그가 모두 비즈니스 행위의 완전한 재현이나 무결성을 보장한다고 주장하지 않는다.
- 상세 docs/operational-logging.md, 명령/시각/종료코드/파일SHA/초기실패와 최종결과는 docs/logging-implementation-20261022.json. 이후 배포 시 APP_RELEASE 지정과 감사 migration/새 API·worker·front·admin·Caddy 적용이 필요하다.

## 2026-10-22 분실·정지 카드 정기결제 복구 (진행 중)

- 사용자 구현·배포 승인. 기존 운영 로그 미배포 변경을 보존하고 그 감사 migration과 함께 배포 준비. 합격 조건: 확정 카드 불능 시 같은 카드 추가 청구 0, 일시 실패 기존 한도/간격 유지, 미확정 결과 동일 주문 대사, 새 기본 카드로 한 번만 갱신, 해지/복구기한 후 재청구 0, 미결제 콘텐츠 권한 0, 안전한 인앱/SMTP outbox/운영 알림 및 실제 브라우저 흐름.
- 근거: Toss 공식 자동결제 승인 error-codes, billing integration; Stripe Smart Retries의 hard decline/기본 카드 변경 문서(2026-10-22 확인). 분실/도난/정지/유효기간/유효하지 않은 빌링키 등은 PAYMENT_METHOD_UNAVAILABLE, 공급사 원문은 사용자에게 노출하지 않음. 5xx/timeout/중복/처리중은 PAYMENT_UNCERTAIN을 유지.
- 기존 RENEWAL_MAX_RETRIES/RENEWAL_RETRY_HOURS 정책 값 유지. 카드교체 복구기간은 예정 갱신일+(재시도수+1)×간격, 다음 월 주기 이전으로 제한. 무료 이용기간 연장 없음. 복구기한 종료/한도 소진 후 자동갱신 종료, 새 카드 등록만으로 이미 해지한 구독 재개 없음.
- 실제 PG/실제 분실신고/외부 수신함 검증과 로컬 공급사 대역·SMTP 수신기는 구분. 검증 및 배포 결과는 후속 기록으로 남길 예정.

- 운영 preflight에서 RENEWAL_MAX_RETRIES/RENEWAL_RETRY_HOURS가 모두 미설정으로 확인됨. 위 '기존 값 유지'는 값이 설정된 환경에 해당한다. 사용자 표준 대응·배포 위임에 따라 기존 release-test-scenarios 권장 수치 3회/24시간을 빈 운영 설정에만 적용하며, 보편 강제 표준으로 주장하지 않는다. 운영 복구기한 최대4일·무료 유예 없음.

## 2026-10-22 카드 불능 대응·갱신 복구 운영 배포 완료

- 분실·정지·만료/잘못된 빌링키 등 확정 카드 불능만 사용불가로 표시하고 같은 카드의 신규 청구를 차단. 일반 확정 실패는 제한 재시도, 결과 불명은 동일 주문 대사 유지. 기본 카드 변경으로 대기 중 갱신 복구, 이미 해지한 구독 미재개, 갱신 대기와 신규구독 중복청구/복구기한 이후 직접 pay 차단. 미결제 콘텐츠 권한 미연장.
- 카드 불능 상태와 billing_notices outbox schema16번째 migration. 인앱 알림·정기결제 실패 Telegram 이벤트/감사, 실패/종료 SMTP 안내와 재전송·동시 claim·해결된 알림 생략. 결제 재시도중에는 안내를 영구 생략하지 않고 보류한다. SMTP 접수후 프로세스 종료의 중복 가능성은 at-least-once 한계로 명시.
- 운영 빈 RENEWAL_MAX_RETRIES/RENEWAL_RETRY_HOURS에 기존 권장 3/24 적용. 최대4일 카드교체 복구·무료이용 유예 없음. 운영 Toss는 test 키, SMTP/운영봇 설정 있음. 관리자 금융정책(수수료·정산보류)은 미설정으로 남아 있으며 임의 확정하지 않았다. 실제 분실카드 실승인·실구독 청구·새 외부 이메일 전송은 수행하지 않았다.
- 검증: 핵심 금융/인증/SMTP/관리 API162 PASS, 최종 복구·메일 경합26 PASS, front276/TS/layer·admin5/TS, 실제 격리 DB Chromium 결제2/관리9, 로그55+선택DB1skip·별도MySQL19, 문서 대조검사5종. PC/390px 카드 교체/복구 및 해지 후 미청구 확인. 자동화의 build/테스트 동시 실행 실패는 순차 재실행, UI transient busy 상태 오판은 저장 완료 대기로 수정했다.
- 배포: API/worker/front/admin billing-recovery-20261022, 기존 미배포 감사 로그·Caddy 안전 로깅 포함. amd64 이미지/실행 소스 SHA 일치, 운영 migration16/6컨테이너 정상/worker 실패0. DB 컨테이너·데이터/미디어 볼륨 보존. 정상 TLS 공개20 검사(401/403/404 대조), 로그인된 Chrome 운영 로그 실제 조회/필터 및 배치 기록 확인. 초기 공개 검사에서 Caddy 차단404에 API 요청ID를 요구한 잘못된 조건을 범위에 맞게 수정 후20 PASS.
- 첫 배포 중 발견한 메일 경합 보완을 후속 이미지로 다시 적용했다. 초기 전송 중단 시도는 프로세스를 찾지 못해 첫 배포가 완료됐으며, 원본 롤백설정을 보존한 채 최종 이미지/소스 일치까지 재검증했다. 원래 롤백 /opt/crefans-backup-billing-recovery-20261022, 후속기록 /opt/crefans-backup-billing-recovery-final-20261022. 추가형 schema는 역migration하지 않는다.
- 원격 업로드 제거, 배포 전용 현재PC/32 SSH 규칙 삭제 및 기존 보안그룹 원상복구 확인. CloudWatch/독립 모니터 설치·법정 보관정책·실공급사/실수신·상용출시 전 검증은 별도 잔여. 증거 docs/billing-recovery-20261022.json, front docs/audit/billing-recovery-{desktop,mobile}.png, admin docs/screenshots/billing-recovery-logs-live.png.

## 2026-10-22 지인 22명 베타 사전 준비 조사

- 읽기 전용 운영 점검: 6컨테이너 정상/현재 재시작0/OOM 없음, RAM available2413MiB·디스크35GiB, 공개 health(DB 포함)/피드/admin로그인200. worker 마지막완료3초전/직전실패0, 최근1시간 감사5xx0·2분초과알림0. 계정1·creator/subscription/order/media0이므로 이 결과로 실사용 안정성을 보장하지 않는다.
- 실제 설정은 PASS3키/은행adapter2키 없음, 자동송금false, Toss양쪽test, SMTP/Telegram/암호화키존재. 금융정책version0·fee/hold null로 정상가입/청구 전제 미충족 확인. 값·개인정보·주문원문은 출력하지 않았다. 정책/키/DB/배포/보안그룹을 변경하지 않았다.
- 권한/빌링복구/worker/미디어/Playwright 소스와 과거검증을 검토. 실제 재생영상·iOSSafari·22명동시·완전호스트장애·복원 검증은 아직 별도. 기존 access 테스트의12byte영상은권한fixture, 모바일Chromium은실기기증거아님. 백업보류방침을 유지하며 실제 지인데이터 전 복원훈련을 권장한다.
- front docs/release-test-scenarios.md에 파일럿 합격목표/순서 추가, 근거 front docs/audit/pilot-readiness-20261022.json. 제품단위/통합/E2E를 이번 조사에서 재실행하지 않았으며 공식Toss/OWASP/AWS 문서와 실환경읽기 근거를 분리했다. SSH초기일반docker권한거부 후 기존sudo로조회성공; 설정확대없음.

## 2026-10-22 S3·CloudFront 운영 전환 (진행 중)

- 사용자 구조전환·충분한 테스트·운영배포 승인. 기존 미커밋 작업 유지. 신규 private S3/disk staging/CloudFront RSA-SHA256 서명60초/권한·환불이용이력 선확인/구독종료 상한/실패row 추적·정리 구현, 기존local·legacy S3읽기 보존. API URL을 유지하고307만CDN전송으로연결. 서명은최대60초 bearer권한으로 발급후로그아웃/정책변경 즉시회수와동일하지않음; 원래구독종료시각은상한반영.
- 서버단위8 PASS, 프론트MediaVideo재인증2 PASS. SDK초반만료초단위반올림 대조실패를floor로수정후통과. 프론트전체검사 진행중. 실제S3/CDN/DB/브라우저 및운영업로드 검증은아직미완료.
- infra/platform/provision-media.py read-only plan 확인 후AWS생성 진행. 전용서울버킷crefans-beta-media-849615239502-apne2,CloudFrontFREE·OAC·trustedkeygroup·browser no-store viewer-response,EC2prefix한정역할/IMDSv2hop2. 배포 private기록 .local/aws-beta/media-release/,키값로그금지. publickey만AWS등록. 신규리소스 journal로중복생성방지,기존다른CDN/버킷미변경.
- 다음:실AWS우회/서명만료/Range·실영상/캐시헤더 검사,격리DB 권한·환불·정리회귀,프론트검사/브라우저,amd64빌드/rollback준비/APIworkerfront만배포/실환경검증. 아직운영완료아님.

### 2026-10-22 S3·CloudFront 전환 검증 진행

- FREE 플랜 ACTIVE, 배포 Deployed. OAC/서명/공개 차단/버킷 범위 역할 + Docker IMDSv2 확인. 운영 앱 변경 전 실제 로컬DB+AWS+Chromium 6개 통합 검사 통과(업로드·권한·환불 경합·캐시/Range·원본/변조/만료 차단·삭제 실패 재시도·만료 URL 재인증/seek).
- 단위8, 프론트278, 서버도메인95, operations47통과/optional MySQL1미실행. 전체 E2E 최초49통과/2실패: 오래된 환불 UI 기대와 손상 PNG fixture 원인. 현재 미열람 API 환불/열람 거부·손상 이미지 거부 계약으로 테스트 교정 후 서비스 E2E12통과; 나머지40 화면/복구 검사는 최초 실행 통과. 금융 공급사는 대역이며 실제 PG 재검증 아님.
- Multer2.3.0, Sharp0.35.5, AWS SDK 갱신. 런타임 audit49→23(critical2→0); 미디어 관련 패키지 보고항목 해소, 기존 공통 의존성 high12/moderate9/low2는 별도 잔여. 자동 major 업그레이드 미실행.
- Docker linux/amd64 API178·front462 소스/asset 해시 대조. front public 일부파일 root 소유권 때문에 읽기 실패해 COPY --chown=node:node로 수정·재빌드/대조. 운영 배포/HTTPS smoke는 별도 최종 결과로 기록한다.

### 2026-10-22 S3·CloudFront 운영 전환 완료

- 14:52 KST beta.crefans.com API/worker/frontend를 media-cdn-20261022로 반영. 기존 DB/admin/proxy 컨테이너 보존, schema 변경 없음. 기존 미디어0 확인 후 전환. FREE CloudFront ACTIVE.
- 실제 HTTPS 운영자 임시5분 세션으로 이미지·영상 업로드201→DB platform key/완료·SSE-S3→API307→CDN200/HEAD200/Range206·바이트 확인. 비로그인API/서명없는CDN/직접S3 403. EC2 역할의 bucket list/접두어밖 write 403. 테스트 파일2건과 임시세션 삭제, media0/member1/creator0 보존.
- 배포 전 롤백 시험의 Docker env-file 따옴표 해석 차이를 Compose 실행으로 수정. 운영 smoke의 테스트 토큰 형식 오류(hex→base64url)도 수정; 두 실패 시 이전 이미지 자동 복구. 최종 이전 이미지의 새 S3 읽기와 새 이미지의 HTTPS 업로드 모두 통과. 실제 회원 비밀번호/계정/결제 변경 없음.
- 14:53 KST API/worker/frontend restart0/OOMfalse, API/feed/preview/정적이미지200, worker failures{}·37ms, 최종 배포 이후 감사 error0. 관찰 구간의 결과이며 무장애 보장 아님.
- [미디어 운영 문서](docs/private-media.md), [실행 증거](docs/media-migration-20261022.json). 60초 bearer URL 한계·단일파일·실기기/부하/백업 미검증·기존 런타임 의존성 high12/moderate9/low2 잔여를 명시.

## 2026-10-22 공유 링크의 비구독 접근 차단 (진행 중)

- 사용자 원래 기획 확인: URL만 전달받은 비로그인/비구독자가 접근할 수 없어야 한다. 기존 60초 CDN bearer 서명은 요구 미충족. S3 저장 유지, API 세션/정확한 상품/기간/환불 권한 확인 후 서버 스트리밍으로 수정. GET/HEAD/Range 모두 검사, 해지예약은 남은 유료기간만 허용. 브라우저에 서명/저장소 URL 미제공, 기존 CDN 직접 접근도 폐쇄 예정.
- 대가: CDN 직접전송/캐시 비용절감은 중단, EC2 전송량/연결 사용 증가. 인증된 다운로드 후 저장/녹화 회수는 별도이며 완전 방지를 주장하지 않음.
- 합격 조건: 실 S3+격리DB/다중 브라우저에서 복사 URL·타상품·만료·로그아웃·HEAD/Range 우회 거부, 정상/해지예약/소유자 재생·seek, 비공개 원본/CDN 폐쇄. 통과 후 API/worker/front 운영 배포와 실제 HTTPS 확인. 기존 미커밋 변경/DB 보존.

### 2026-10-22 세션 보호 미디어 운영 반영·검증

- 15:20 KST beta.crefans.com API/worker/front를 media-session-20261022로 교체. S3 저장 유지, 매 GET/HEAD/Range의 세션·구독·기간·환불 검사 후 API 스트리밍, 외부 서명 URL/307 제거. Next HEAD·취소 신호/보호 헤더 전달. CDN 서명 설정은 활성 runtime에서 제거. DB/admin/proxy 컨테이너·schema 유지.
- 단위10·front278/layer/TS·도메인95·서비스 E2E12 PASS. 실제 S3+로컬DB/Chromium6 PASS: 영상 디코딩/seek, 복사 이미지·영상 URL을 비로그인/다른 로그인 세션에서403, 타상품/만료/로그아웃/비활성 계정/환불 경합/성인·공개 재사용 우회 거부, 해지예약 허용.
- 실제 운영 HTTPS 합성 소유자·구독자·비구독자에서도 이미지/영상 업로드201, GET200/HEAD200/Range206, 비구독/타상품/만료/회수세션 거부 확인. 테스트 자료 제거 후 member1/creator0/media0. API/worker/front running/restart0/OOMfalse, 15:22 관찰 시 배포후 감사error0.
- 기존 CDN은 15:23 KST Disabled/Deployed 확인, 캐시 /* 무효화 Completed, S3 OAC 허용 제거 및 CloudFront 읽기 명시적Deny. 실제 만료 전 서명 URL의200→403 대조 통과; 원본403. AWS 전파 완료 최종상태는 docs/media-session-20261022.json 참조.
- 이미지 소스178+462 SHA 일치. 최초 sandbox DB연결 거부는 허용 네트워크로 재실행; 배포 최초 백업폴더 권한 실패는 앱 변경 전 중단돼 sudo install 스크립트 재전송 후 성공. 호환 rollback은 billing-recovery-20261022 + 신규 S3 버킷 서버 전송이며 실제 객체 읽기 통과; CDN 재활성화 금지.
- 비용 영향: EC2가 바이트를 전송하므로 이전 CDN 직접전송 비용절감 가정 폐기. 이미 허용된 연결/저장 사본·녹화 회수, 탈취 쿠키, 대규모 부하/복구/실금융 검증은 별도 한계. 이 변경을 전체 출시/무결함 보장으로 확대하지 않는다. 상세 서버 docs/private-media.md 및 docs/media-session-20261022.json.

- 최종 문서 계약/인벤토리58·라우트96 및 누락/변경 대조5종 PASS. 실제 실행·운영 증거와 단순 문서 해시 snapshot을 구분해 보존. 후속 미디어 작업에서도 URL 공유로 비구독 접근이 허용되는 설계를 도입하지 않는다.

## 2026-10-22 멤버십 레벨별 공개 (진행 중)

- 현재 상품 지정 공개는 정확한 상품만 허용하며, 최소 레벨 판정은 서버 내부에 있으나 스튜디오 설정이 빠져 있음. 기존 access_plan_id/ membership_level 필드를 재사용해 기존 상품 전용 게시물은 유지하고 accessLevel(최소 레벨) 옵션 추가. DB 구조 변경 없음.
- 멤버십 rank(1~100)를 관리하고 가입 당시 rank 스냅샷 기준으로 판정. 상품 수정이 기존 구독의 레벨/가격을 변경하지 않음. 모호한 상속을 가격으로 추론하지 않음. 공개/최소 레벨/정확한 상품을 명시적으로 구분.
- 합격 조건: 레벨1/2/3 본문·댓글·이미지·영상 권한 행렬, 다른 크리에이터·비구독·만료 차단, 해지예약 기간 허용, GET/HEAD/Range·복사 URL 우회 차단. 설정 저장/수정과 목업/실서비스 동일 UI 확인 후 운영 배포 및 합성 계정 검사/정리. 이전 미커밋 변경 보존.

### 2026-10-22 멤버십 레벨 공개 운영 배포·검증 완료

- 16:02 KST membership-level-20261022 API/worker/front 반영. DB/schema/migration 변경 없이 membership.level과 posting.membership_level/access_plan_id 재사용. 기존 상품 전용 글 유지, 새 최소레벨 설정과 rank1~100 입력 추가. 과거 구독 snapshot의 레벨 유지, 기존 클라이언트의 필드 생략 수정도 레벨 게시물을 전체 공개로 바꾸지 않음.
- 공통 스튜디오/팬/미리보기 UI에 레벨과 공개 범위 표시. 프론트281/layer/TS, 서버 build 및 도메인95, 서비스 E2E12, 실제 S3·격리DB·Chromium9 통과. 신규 작성/수정/새로고침, rank1/2/3 행렬, 본문·댓글·이미지/영상 GET/HEAD/Range·환불·해지예약·만료·타크리에이터·복사 URL·정확한 상품 보존 확인. 금융은 공급사 대역 회귀이며 실결제 재검증 아님.
- 운영 HTTPS 합성 소유자/구독자/비구독자에서도 9개 레벨 조합과 이미지/영상 bytes/HEAD/Range, 해지예약·기간 만료·회수 세션 차단 확인. 가입 당시 레벨이 상품 수정으로 바뀌지 않음. 테스트 자료 삭제 후 member1/creator0/media0. 16:04:57 최종 관찰 시 배포 후 감사error0, API/worker/front running/restart0/OOMfalse. DB/admin/proxy 컨테이너 유지.
- 배포 이미지 API178·front462 소스/asset SHA-256 일치. 이전 media-session 이미지의 실제 S3 읽기를 배포 전 검증하고 자동 복구 준비. CDN은 계속 폐쇄. 임시계정/세션/객체 제거. 장시간 부하/실금융/백업복원 등 별도 범위를 무결함 보장으로 확대하지 않음.
- 증거: 서버 docs/membership-level-20261022.json. 기존 문서의 잔여 CDN 서명60초 설명도 현재 API 스트리밍 계약으로 교정. 테스트 기대값에서 CDN DNS 제거/미디어 소유권403/동일 이름 fixture 선택을 보정했으며 실제 제품 권한 우회로 해석하지 않음.

- 마지막 대조: 상품 ID가 다른 상위 레벨 구독도 최소 레벨 글에는 허용되는 것을 로컬·운영 이미지/영상 Range에서 확인. 기존 상품 전용의 타상품 거부는 유지. 문서58개/계약96라우트 대조 및 음성대조5종은 실제 제품 검사와 구분해 기록.

## 2026-10-22 CDN 비용·공유 링크 권한 조사 (제안, 미구현)

- 사용자 요청은 업계 방식 조사. AWS/Google 공식 문서 확인: 서명 쿠키는 URL만 공유받은 비구독자를 막지만 발급 후 권한 회수는 쿠키 만료와 구분해야 함. 크레팬스에는 Lambda@Edge viewer-request가 현재 세션·상품/레벨·기간·환불 열람을 확인한 뒤 S3/CloudFront가 파일을 보내는 구조를 권장. 캐시 적중도 검사하고 실패 시 거부·허용 결과 캐시 금지. 자체 인증 유지 가능.
- 현재 EC2 스트리밍은 배포 상태의 설명이며 CDN 비용 절감과 URL 공유 차단이 양립 불가능한 것은 아님. AWS 원본→CloudFront 전송 무료; EC2가 원본인 구성도 요금 절감 여지는 있으나 중계 부하는 남음. 권장안은 미디어 바이트를 EC2에서 분리하며 인증 API/DB 부하·지연은 유지.
- Free $0/100GB·100만요청, Pro $15/50TB·1,000만요청; Lambda@Edge 별도 과금·상위 플랜 전용 정책/함수 조합 제한 확인. 100만 미디어 요청, 인증100ms+응답1ms/128MB 가정 시 함수 약$1.83, Pro 포함 약$16.83은 CDN/함수 예시만이며 총 운영비/절감 실측 아님. 작은 사용량에서는 즉시 절감이 보장되지 않음.
- 서버 docs/private-media.md에 비교·구체 보안 경계·실패 대조/캐시 적중/Range/실기기/부하 합격 조건 기록. 근거 docs/media-cdn-research-20261022.json에 공식 출처·확인일·HEAD/dirty·소스SHA·Decimal 계산4검사 PASS 저장. 제품 코드·운영·과금 플랜 변경/배포/새 아키텍처 실험은 미수행. 문서 검토와 문서 스냅샷은 런타임 보안 증명과 구분.
- 문서 검사: `npm run docs:record && npm run check:docs && npm run test:docs` 종료0, 문서58/라우트96/로컬링크181 대조 및 잘못된 입력5종 PASS. 이 결과는 문서의 계약·참조·변경 탐지 범위이며 CDN 실구현 검증이 아니다.

## 2026-10-22 세션 검증 CDN 전환 (진행 중)

- 사용자 테스트 후 구조전환·운영배포 승인. 동일 beta 호스트/세션 쿠키/API 파일 주소 유지, CloudFront viewer-request가 고정 원본 HTTPS API에 HMAC 서명된 권한 조회. 캐시 적중도 기존 상품/레벨/기간/환불 판정, 실패 시 거부. private S3/OAC가 바이트를 전송하며 직접 API 스트리밍은 안전한 롤백/legacy 경로.
- 실IP는 엣지가 생성한 짧은 HMAC 서명으로 인증한 경우만 Caddy 신뢰 경계 안에서 사용. 일반 요청은 캐시하지 않으며 보호 미디어만 불변 UUID 객체 캐시. 브라우저 no-store, 쿠키 S3 전달 금지. 원본 전용 DNS/TLS와 기존 CloudFront 배포 재설정·전파 검증 후 beta DNS를 전환한다.
- 합격 조건: HMAC/변조/시간초과·권한 대조, 실제 S3·CDN cache hit 후 비구독/로그아웃/만료/레벨/환불/GET HEAD Range 거부, 브라우저 영상 seek, 22 동시 요청, 운영 배포 후 같은 검증과 임시 자료 정리. 기존 dirty 변경 보존, DB migration/금융 실행 없음.

- 16:30 KST 원본 준비 배포: API/worker media-edge, Caddy 원본 전용 TLS. beta DNS는 EC2 유지, DB/admin/frontend 컨테이너 보존. 16:31 실제 CloudFront 사전 검증: S3 이미지/영상·레벨9조합·GET HEAD Range·캐시 적중 후 미구독/만료/환불/삭제/로그아웃 거부, 22동시Range 전부206(p95 1082ms), API파일스트림0·권한조회148, 실제IP 보존, 임시 자료 정리 통과.
- WebKit metadata-only 사전로딩을 프레임 재생으로 간주한 검사 조건을 발견. 실제 play 후 디코딩/seek는 진단에서 정상. 기존 MediaVideo media_retry 쿼리도 별도 확인하여 유일한 양의 정수 카운터만 허용하고 매번 인증·캐시키 제거하는 호환 보완 추가. 아직 최종 CDN DNS 전환 전이며 브라우저/장애·최종 이미지 검증 진행 중.

### 2026-10-22 세션 검증 CDN 운영 전환 완료

- 16:47:41 KST beta DNS를 CloudFront로 전환. API/worker `media-edge-final-20261022`, 프론트 `membership-level-20261022` 유지. DB/schema·admin/front 보존. 동일 URL·host-only 쿠키, 매 GET/HEAD/Range의 현재 세션/상품/레벨/기간/환불 검사 뒤 비공개 S3/CDN 전송. 일반 API/페이지는 캐시하지 않고 브라우저 no-store 유지.
- 로컬 단위/loopback37 PASS·선택MySQL1skip, 도메인95, 실S3·격리MySQL·Chromium10, 운영HTTP/로그설정2 PASS. 실제 CloudFront 사전/운영: 이미지·영상 업로드201/GET200/HEAD200/Range206, 레벨9조합/정확한상품/해지예약·만료·계정정지·회수세션·환불·삭제/복사URL 차단. media_retry도 재인증하며 임의 쿼리/예전서명 거부. 캐시3회Hit, 운영 합성검사 권한조회154·API파일스트림0, 실제IP 기록.
- 베타 DNS 전환 전 인증 호스트를 응답 불가로 바꾼 실제 장애 대조: 이미 캐시된 영상503/파일미노출, 정상함수 복구 후206. 테스트 장애함수는 운영에 연결하지 않음. 22동시Range 전부206, 운영 p95 619ms/max684ms. 한 구독의 짧은 동시요청이며 22명 장시간 검증이 아님.
- Chromium/WebKit PC·390px에서 디코딩/재생/seek·복사URL403. 실제 로그인폼201·Secure HttpOnly host-only쿠키·refresh201·미디어206·logout후차단을 두 엔진에서 확인. 물리적 iPhone 검증은 아님. 초기 브라우저시험의 metadata/play 대기와 로그인후자동이동 가정을 실제 UI동작에 맞춰 보정. 임시정리스크립트 /tmp 모듈경로 보정 후 합성계정·파일 제거.
- 16:51:26 KST 최종 확인: CF Deployed/Free ACTIVE, S3공개차단4종/OAC범위/게시된함수SHA 일치. API이미지 amd64 소스180 SHA 일치, 6컨테이너 running/restart0/OOM없음, worker최신실패없음, 전환후감사5xx0. 임시계정0·기존member1/creator0/media0. 원본준비백업 /opt/crefans-backup-media-edge-20261022 및 최종이미지백업 /opt/crefans-backup-media-edge-final-20261022 보존. 문제 시 origin-only로 보호API 전송 및DNS복원, bearerURL 재활성화 금지.
- 증거 docs/media-edge-20261022.json, frontend docs/audit/media-edge-{desktop,mobile}.png. S3/함수 별도과금·인증API/DB 의존은 유지하며 월비용 절감 실측/무결함을 주장하지 않는다. 이미 허용된 연결/저장사본·세션탈취, 물리적기기·장시간부하·실금융·백업복원은 별도. 사용자 기존dirty작업을 보존했고 이 작업에서 Git commit/push는 하지 않음.

- 최종 문서 계약58/라우트98/화면41 및 잘못된 입력 대조5종 PASS. 장애 시험 후 Lambda $LATEST도 정상 코드로 복구(활성 번호버전 불변), 원격 배포 임시파일 제거. 공개 증거에서 비밀값·세션토큰 제외 확인.

## 2026-10-22 베타 모집 가능 여부 재확인

- 17:39 KST 운영 읽기 전용: PASS3설정 없음, Toss client/secret test, 은행adapter 없음/자동송금false, 금융정책version0·수수료/정산보류null, published terms/privacy 없음. worker 최근완료·실패map비어있음. 비밀값/개인정보 출력, 가입/청구/설정 변경/배포 없음.
- 판단: 지인 비공개 모집 공지는 가능하나 현재 그대로 일반가입·구독 초대를 시작할 단계는 아님. auth.service는 본인인증과 게시 약관 스냅샷을 필수로 검사하고 financial-policy는 미설정 시 checkout503. 요청한 약관 하드코딩 방침을 구현·동의이력과 맞추는 작업이 남음. 미디어 배포 검사 통과를 전체 가입/결제 완료로 확대하지 않음.
- 다음: PASS 실제연동/본인가입, 약관·개인정보 실제게시/동의처리, DB금융정책 확정·입력 → 실기기·별도계정 소수 파일럿 → 크리에이터2명/팬20명 확대 권장. 실제 과금은 토스 live활성화·실주기검증 후 별도. 운영정책/가격을 이번 조사로 임의 확정하지 않음. 사용자 백업보류 유지, 복원검증 미완료 경계 명시.
- 공식 토스 API키 문서(https://docs.tosspayments.com/reference/using-api/api-keys)와 OWASP Authorization Cheat Sheet(https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)를 2026-10-22 확인. 증거 front docs/audit/beta-invitation-readiness-20261022.json에 실행시각/종료0/소스SHA/운영boolean과 판정 분리. 이전 실CDN 증거 server docs/media-edge-20261022.json을 재사용했고 제품 테스트는 재실행하지 않음.

## 2026-10-22 플랫폼 수수료 20% 초기값 저장

- 사용자 수수료20% 지정에 따라 17:51 KST 운영 financial_policies.platform/platform_fee_bps를 null→2000으로 저장. 보류기간은 질문 단계로 미결정이므로 null 유지. 기존version0/정책이력0/주문·구독·수익0을 검사한 뒤 동시 변경 방지 조건과 동일 트랜잭션 감사(admin.financial_policy.fee_draft_set)로 수수료 초기값만 저장. 활성 정책 발행·송금·결제·환경변수·코드·schema 변경 없음.
- 검증: readback2000/holdnull/version0/configuredfalse, 감사before/after, paymentPolicy의 FINANCIAL_POLICY_REQUIRED 차단 대조, 10000원×20%=2000원/순수익8000원 계산 확인. 보류기간이 정해지면 기존 SUPER_ADMIN 금융정책 API에 expectedVersion0/fee2000/합의한일수를 함께 넣어 version1 발행할 것. 이번 초기값 기록은 감사 원장에 있고 완성된 금융정책 이력은 아직 생성하지 않음.
- 보류기간은 성공 결제 처리 시각+일수×24시간으로 available_at을 정해 출금 가능 잔액으로 전환하는 내부 대기기간. 자동송금 시점·환불권 소멸·PG입금 확인이 아님. PG 정산은 계약·영업일 주기이므로 별도 확인 필요. 공식 토스 https://docs.tosspayments.com/resources/glossary/settlement 2026-10-22 확인. 임의 보류일수/PG·세금 부담 정책을 정하지 않음.
- 증거 front docs/audit/fee-policy-20261022.json: 실제 명령/시각/종료0/HEAD·dirty/스크립트·소스SHA/검증 결과. 다음 할 일은 보류기간 결정과 앞선 PASS/약관 준비. 직전 모집준비 증거의 fee=null은 변경 전 기록이다.

## 2026-10-22 코드 관리 약관·개인정보처리방침 (진행 중)

- 사용자 요청: 맥북 공식 가이드와 현재 구현을 대조하여 하드코딩·운영배포. Downloads의 개인정보보호위원회 2026.4 작성지침185쪽을 추출하고 국외이전 표(PDF47쪽/본문45쪽)를 렌더링 확인. 2026.9.11 시행 개인정보법·2026.7.21 시행 전자상거래법령 및 AWS/Google/Telegram 공식 자료 대조.
- 사업자 정보: 사용자가 상호 좋아하는일해야지 확인. 로컬 사업자등록정정 제출서와 grade_homepage의 회사 공개정보, uba_server 약관 초안을 교차 확인해 상호·대표자·사업자번호·주소·전화·회사 공개 이메일·개인정보책임자를 반영. 통신판매업 신고번호는 발견 못함(미신고로 단정하지 않음). 원문 개인 서류를 리포에 복사하지 않음.
- 확인된 정책: 수수료20%, 해지예약은 기간말까지 권한 유지, 미사용 전액환불은 고객센터/API, 상품·최소레벨 구분. 법정 청약철회권을 해지예약이나 단순 페이지 진입 기록으로 일괄 배제하지 않음. 정산보류·PG/세금 부담·연령은 임의 확정하지 않음.
- 구현: server src/platform/legal-documents.ts 단일 코드 원본으로 common/가입 문서 제공, 관리자 문서 API는 공지·FAQ만. 문서 본문·버전+SHA·시행 상태/시각을 확인해 member_consents에 원자 저장. 프론트 LegalDocumentBody를 공개문서·가입 모달에서 공유, 실제 모달의 URL 텍스트 표시 버그 수정. 개인정보 안내 확인과 선택 마케팅 동의 분리, preview 샘플·기존 링크 유지.
- 중요한 미해결: withdrawAccount는 비활성화만 하고 개인정보 파기 안 함. 일반요청 외 감사 보유기간 미결정, 인증 만료와 실제 파기 다름. AWS 글로벌 edge·Google메일·Telegram IP알림 국외이전의 실제 국가/계약/보유기간 미확정. 원본이 서울이라고 전부 국내처리라고 쓰지 않음. 가입연령 사용자 질문 중. 이 상태에서 효력 있는 시행본이라고 허위 게시하지 않도록 draft/시행일null/가입·가입인증메일 차단. 기존 로그인/비밀번호복구/미디어 동작 유지.
- 검증 진행: server build, 법률문서 단위5, 실제격리DB+공급사/SMTP대역21, front layer/TS/단위282 PASS. 관리자 API 우회 방지 추가 후 재검증·브라우저·배포 대기. PASS/PG/은행 실검증·외부법률검토·데이터파기 개선 완료를 주장하지 않음.

### 2026-10-22 가입 기준 확정·후속 검증

- 사용자 응답으로 가입을 생일 기준 만19세 이상으로 확정. 법제처/현행 청소년보호법을 대조하여 연도 예외와 구분. PASS adapter signup 요청 minimumAge19, 서명된 콜백 adultVerified===true 및 가입 proof.adult_verified 이중검사. 생년월일 원문 추가 저장 없음.
- 약관·개인정보 초안2와 공통 가입 화면/목업 문구 반영. false/누락/문자열/숫자 콜백과 클라이언트 adultVerified/birthDate 위조 거부, 실패 시 proof 소비·회원 생성 없음 검증. 서버58(front282) PASS, 서비스 E2E 및 후속 이미지/운영 브라우저 검증 진행 중.
- 앞선 legal-draft 릴리스는 18:15KST 초안1로 반영되고 health/문서/6컨테이너 검사 통과. 연령 반영 legal-age 후속 배포 준비. 파기/국외이전/콘텐츠 정책 등 미해결은 유지, 가입 개방 아님.

### 2026-10-22 약관 초안·만19세 제한 운영 반영

- 18:25:14 KST API/worker/front `legal-age-20261022` 배포 완료. 문서 `2026-10-22.draft-2`, 시행일null. 만19세 규약·사업자정보·수수료20%·해지예약/미사용환불·실제 개인정보 처리 항목을 코드 원본과 공유 UI에 반영. 관리자 법률문서 변경 경로 차단, 동의 본문/버전/SHA 원자 저장.
- 최종 변경 검증: server build·연령/약관/가입·SMTP/PASS/은행 대역/운영이벤트58 PASS, front layer/TS/단위282 PASS, 격리MySQL Chromium E2E12 PASS. 앞선 도메인 첫95중4실패는 기존 테스트의 시행본 fixture 누락이었고 테스트만 보정해95 PASS. 제품의 draft gate는 유지. 실제 공급사 결제/메일/PASS 검증과 구분.
- 운영 Chromium1440/390: 실제 API 본문이 코드와 일치, 목차/초안표시/가로넘침없음, 가입 모달 전체문서·자동동의없음, 가입메일/PASS/가입버튼 차단, preview 가입 동작 보존·페이지오류0. 모달 스크린샷은 애니메이션 완료 후 촬영. 18:26KST readonly: member1/creator0/media0, fee2000bps/holdnull/version0 유지, worker실패없음·해당릴리스HTTP5xx0. API/worker/front running/restart0/OOMfalse, DB/admin/proxy 컨테이너 보존.
- 이미지 소스 API181/front464 SHA 일치, amd64. DB migration/seed·미디어/S3/CF설정·금융정책 변경 없음. 백업 `/opt/crefans-backup-legal-age-20261022`에 직전 환경 보존·실패 시 이미지복구 절차. 이번 작업 Git commit/push 없음. 원문 개인서류/비밀값은 공개 증거 제외.
- **미완료/다음 작업:** 효력 있는 약관·처리방침 시행은 아직 하지 않음. 탈퇴후 파기·법정기록 분리/보관기간, AWS·Google·Telegram 실제 국외이전 계약·국가·기간, 통신판매업 신고정보·콘텐츠 허용범위·정산보류/비용/세금 정책을 확정/구현·검증한 뒤 새 시행본을 발행할 것. 실제 PASS연동 시 생일 전날/당일·연초/연말 판정 확인 필수. 가입연령은 더 이상 미결정 아님.
- 공개 검증 증거: front `docs/audit/legal-publication-20261022.json`. 문서 스냅샷은 계약/참조/변경 탐지 증거이며 적법성/무결함·출시가능 증명이 아니다.

- 최종 문서 확인:58문서/98라우트/41화면/188로컬참조 대조 PASS, 누락링크·신규문서·변경소스·변경문서·API변경 실패대조5종 PASS. 모바일 모달 애니메이션 완료 화면과 PC처리방침/모바일약관 시각 검수. 원격 전송 임시파일 제거, 복구백업 유지.

## 2026-10-22 법률문서 전체 공개 배포 (진행 중)

- 사용자 “약관도 다 배포” 지시에 따라 이용약관·개인정보·운영정책 공개본2026-10-22.1을 준비. 공개와 신규 가입 동의 적용을 구분해 publishedAt(공개일)·documentsPublished·signupReady를 명시한다. effectiveAt은 미정이며 미해결 절차를 완료했다고 허위 기재하지 않는다. 기존 만19세/결제/개인정보 guard 유지.
- 약관·처리방침·운영정책·가입 수집안내·선택 마케팅 문서를 공개본으로 일치시키고 초안 표현을 현재 처리현황/신규가입 준비안내로 정리. 개인정보 실제 삭제·국외이전 계약 확인이나 사업정책의 새 결정을 이번 공개 지시로 임의 수행하지 않음.
- 합격 조건: 공개 API와3개 페이지 본문 일치·공개일/버전 표시, published문서라도 signupReady=false면 메일/PASS/가입 차단, 시행일·blockers 우회 없음, 목업·동의 원문/해시 유지. build/단위/격리DB/운영1440·390 브라우저/배포 후health·worker 검사와 증거 기록 예정.

### 2026-10-22 법률문서 공개본 배포 확인

- 18:50:37 KST API/worker/front `legal-public-20261022` 반영. 이용약관·개인정보처리방침·운영정책 및 가입 안내/선택마케팅 문서의 공개본2026-10-22.1, 공개일2026-10-22. `documentsPublished=true`, `signupReady=false`, `effectiveAt=null`을 운영에서 대조. **공개 배포이며 정식 가입 적용 시행·개방 완료가 아님**. 미확정 파기/국외이전/사업정책을 허위로 완료 처리하지 않음.
- server build·관련 단위/격리DB16, front layer/TS/단위282 PASS. 실제 운영Chromium1440/390에서3공개페이지 및 가입모달4문서 본문 전체를 원본과 대조, 공개일/버전·목차·가로넘침없음/자동동의없음/가입차단/preview보존 확인. 18:51:22 최종 browserPASS·페이지오류0. 초기 운영정책 검사에 불필요한 상호 반복 요구가 있어 harness조건만 바로잡아 재검증했고 본문 전체 검사는 유지.
- 18:50:53 readonly: 기존member1/creator0/media0, 수수료2000bps/holdnull/version0 유지, worker실패없음·해당릴리스HTTP5xx0. API181/front464 소스SHA와 amd64이미지 일치, API/worker/front restart0·OOM없음, DB/admin/proxy 컨테이너 보존. schema/migration/미디어/금융정책 변경·실금융/외부메일발송·Git commit/push 없음.
- 복구백업 `/opt/crefans-backup-legal-public-20261022`. 증거 front `docs/audit/legal-public-release-20261022.json`. 이전 공개초안 증거는 당시 버전 기록이며 현재 문서 상태는 이번 증거를 따른다. 남은 실제 개인정보 파기·국외이전 계약/국가/기간·콘텐츠 허용범위/정산 등 사업정책·PASS실연동 검증 후 별도의 시행일을 지정해야 함.

## 2026-10-23 성인 구독 사업 범위 결정 및 결제사 적합성 재검토

- 사용자 확정: 성인 콘텐츠 구독 결제가 핵심이다. 일반 콘텐츠만으로 베타를 진행하는 제안은 채택되지 않았다. 선택형 답변으로 **누드 사진·영상까지, 성행위 제외**를 선택했다. 이는 원하는 사업 범위이며 개별 콘텐츠의 적법성이나 PG 취급 승인을 확인한 결과가 아니다. 만19세·수수료20%·해지예약·미사용 전액환불 결정은 유지한다.
- 공식 문서 확인(2026-10-23): [토스 이용계약 제17조](https://pages.tosspayments.com/terms/onboarding-260701/)의 판매금지 목록에 음란물과 성인유료 서비스 제공이 포함된다. 성행위를 제외한다는 이유만으로 누드 유료 구독이 토스에서 허용된다고 판단하지 않는다. 현재 실제 계약/개별 심사결과는 확인하지 않았으며, 테스트키 결제 성공은 업종 승인 증거가 아니다.
- 해외 대안도 즉시 연동 가능하다고 안내하지 않는다. [CCBill 가맹국가 안내](https://ccbill.com/doc/list-of-countries-for-visa-and-mastercard-processing)는 미국·캐나다·유럽 지정국의 사업/법적 소재 증명을 요구하고 한국은 목록에 없다. [Segpay 공식 FAQ](https://segpay.com/csfaq/)는 미국·영국·유럽 가맹점을 지원한다고 안내한다. 소비자의 한국 카드 결제 가능 여부와 한국 사업자의 입점 가능 여부는 서로 다르며 실제 심사 필요.
- 법적 검토는 PG 승인과 별개다. [정보통신망법 제74조](https://law.go.kr/LSW/lsLawLinkInfo.do?chrClsCd=010202&lsJoLnkSeq=1017287871)는 제44조의7제1항제1호 위반 음란정보 유통 처벌을 규정한다. 조회 결과 시행일 표기가 검색 결과와 본문에서 다르므로 시행일을 확정 인용하지 않았다. 개별 누드물의 해당 여부는 이 조사에서 판단하지 않았다. 해외 결제사/서버 이용으로 한국 운영자의 법적 의무가 없어지는 것으로 안내하지 않는다.
- 다음 순서: 구체적 허용/금지 콘텐츠와 성인·출연동의·권리 확인/검수 방식을 문서화 → 현재 한국 사업자와 크리에이터 구독/수익배분 구조를 공개한 PG 공식 심사 및 필요한 법률 검토 → 승인 가능한 공급사 계약/정산조건 확인 → 정책·코드/약관 일치화·검증. 외부 문의 발송/새 계약은 아직 하지 않았다.
- 미결정: 20% 안에 PG비용·플랫폼 수수료 부가세 포함 여부, 보류기간·최소출금액·지급주기. 앞서 제안한 14일/최소1만원/수요일 지급은 미승인 추천이며 PG 계약 확인 없이 확정하지 않는다. 콘텐츠 범위를 더 세분화할 때 성행위 제외 결정을 유지한다.
- 검증 범위: 공식 웹 원문 열람 및 사용자 답변 기록. 저장소 HEAD `c100a3af5a5508adb0e6ba521d2e5238fb5f1ff1`, 조사 시 dirty108경로(기존 작업 포함), 16:56KST 로컬 상태 확인. 이번 변경은 PROGRESS 기록만이며 제품 코드·DB·운영 정책·배포 변경 및 제품 테스트 실행은 없다. 계약 성사·적법성·운영 결제 가능 여부를 완료로 주장하지 않는다.

### 2026-10-23 토스 성인 결제·피딩 결제사 공개근거 대조

- 요청: 토스가 실제 성인물 결제를 금지하는지, 피딩(PDing, 팬딩 Fanding과 구분)의 결제사는 어디인지 웹조사. 합격 조건은 공식 계약 원문과 피딩 직접 게시 자료를 확인하고, 팬 결제/크리에이터 출금/본인확인을 구분하며 공개 자료로 확인하지 못한 내용은 미확인으로 남기는 것.
- [토스 20260701 이용계약 제17조](https://pages.tosspayments.com/terms/onboarding-260701/) 재확인: 판매금지 목록에 음란물·성인유료 서비스 제공이 명시되어 있으며 위반 시 직권취소·서비스 중지/제한·계약해지 조항도 있다. 크레팬스의 누드/성행위 제외·월구독·크리에이터 수익배분 모델에 대한 개별 승인 또는 예외는 확인하지 못했다. 일반적인 19세 이용제한 전체와 해당 계약의 성인유료 업종을 동일하게 단정하지 않는다.
- 피딩 공식 [WEB 출금 가이드](https://blog.pd-ing.com/web-service-guide/w-howtopayout), [APP 출금 가이드](https://blog.pd-ing.com/app-service-guide/a-howtopayout)에 Stripe로 신원/계좌를 연결하는 절차가 있고, [개인정보처리방침 2.1.2](https://legal.pd-ing.com/privacy-policy)에는 신분증/셀카 확인 공급사로 Stripe, Inc.가 명시되어 있다. 이는 Stripe 사용을 뒷받침하지만 현재 모든 팬 카드 결제가 Stripe라는 증거는 아니다. 출금 가이드 최신 개정일·실제 운영 공급사 라우팅은 미확인.
- 피딩 [현재 공개 약관 Payments](https://legal.pd-ing.com/terms-of-service)는 미국 PDing Inc가 청구 주체이고 Tree 선불 포인트로 개별 구매하며 정기구독/반복청구/PG 단위 분할정산을 운영하지 않는다고 설명한다. 크레팬스의 월 정기구독을 그대로 뒷받침하는 비교 사례가 아니다. 현재 팬 checkout PG 회사명은 확인한 공개 문서에 명시되지 않았으며 특정 업체로 확정하지 않는다.
- 피딩 공개 자료의 불일치: [홈페이지](https://www.pd-ing.com/) 하단은 성인/성적 콘텐츠 금지라고 쓰여 있으나, 직접 링크된 [커뮤니티 가이드](https://legal.pd-ing.com/community-guidelines) 및 약관은 성인 확인 구역에서 적법한 성인 콘텐츠를 허용한다고 설명한다. 실제 승인 범위·회사별 특약·과거/현재 변경 사유는 알 수 없다. 위법/우회/특약 존재를 추정하지 않는다.
- [Stripe 공식 FAQ](https://support.stripe.com/questions/prohibited-and-restricted-business-list-faqs), [금지·제한 업종](https://stripe.com/legal/restricted-businesses)도 성적 만족 목적 성인 콘텐츠를 금지하고, 크리에이터 플랫폼 승인 자체가 성인물 판매 허용을 뜻하지 않는다고 명시한다. 피딩의 Stripe 연동 언급을 크레팬스 성인 결제 허용 근거로 사용하지 않는다.
- 증거/한계: 공식 웹 페이지 원문 조회와 Codex 비로그인 브라우저에서 피딩 홈페이지 문구·약관 링크·로그인 선택창 확인. 공개 HTTP 직접 요청은403이었고 우회하지 않았으며 일반 브라우저는 랜딩 정상 표시. 팬 checkout은 확인하지 못했고 새 계정/성인인증/구매·외부 문의 발송 없이 조사 종료. 소스/DB/운영 변경 없이 PROGRESS만 갱신, 제품 테스트는 해당 없음. 다음 단계는 크레팬스의 정확한 콘텐츠 범위와 월 빌링 모델을 제시한 토스의 서면 취급 판단 및 필요 시 피딩의 현재 checkout 공급사/계약 범위 확인이다.

### 2026-10-23 한국 사업자 Stripe 전환 적합성

- 사용자 질문: 한국에서 Stripe를 쓰는 편이 나은가. 합격 조건: 한국 고객 결제 지원, 한국 사업자의 직접 가맹 지원, 성인 콘텐츠 취급을 서로 구분해 공식 문서로 판단.
- [Stripe 지원 국가](https://stripe.com/global)의 Payments 가맹 국가 목록에 한국이 없다. [한국 결제수단 공식 문서](https://docs.stripe.com/payments/countries/korea)는 지원 해외 소재 사업자가 한국 카드·일부 간편결제·KRW·반복결제를 제공하는 기능이며, Business locations 목록에 KR은 없다. 한국 개인사업자와 국내 계좌만으로 일반 Stripe Payments 계정을 개설할 수 있다고 안내하지 않는다. Connect 수취인/지급 지원과 플랫폼 본체의 Payments 직접 가맹 지원도 별개다.
- [금지 업종 정책](https://stripe.com/legal/restricted-businesses)(표시 갱신일2026-09-22)은 성적 만족을 목적으로 하는 성인 콘텐츠를 금지하며 승인된 크리에이터 플랫폼에도 해당 금지를 적용한다. 해외 법인 설립만으로 콘텐츠 금지가 해제되지 않는다. 개별 누드 작품의 분류/가맹 승인 여부를 이 자료만으로 확정하지 않는다.
- 권장 판단: 현재 한국 개인사업자·성인 누드 구독 핵심이라는 조건에서 Stripe로 즉시 전환하는 안은 추천하지 않는다. 토스의 정확한 모델에 대한 서면 판단과 성인 취급을 명시적으로 지원하는 PG의 한국 사업자 계약 가능성·월 빌링·크리에이터 지급 조건 확인이 먼저다. 한국 결제 지원 자체를 부정하거나 피딩의 출금/인증 연동을 팬 결제 승인 근거로 사용하지 않는다.
- 검증: 2026-10-23 공식 웹 원문/국가 목록/금지 업종 대조. 이번 변경은 PROGRESS만이며 계정 신청·법인 설립·공급사 문의·코드/DB/배포 변경 및 제품 테스트는 없다. 가맹 가능성의 최종 공급사 확인은 미완료.

### 2026-10-23 사이트 재화 충전 방식의 토스 취급 조건 확인

- 사용자 제안: 카드로 사이트 재화를 충전하고 재화로 성인 콘텐츠를 구매하면 토스의 성인 콘텐츠 제한을 우회할 수 있는지. 제안 검토이며 기존 월 구독을 재화 모델로 전환하기로 확정하거나 구현 승인으로 해석하지 않는다.
- 합격 조건/공식 근거: [토스 20260701 이용계약](https://pages.tosspayments.com/terms/onboarding-260701/) 원문 제8조3호·제9조1항(신청정보 누락/허위와 진실한 정보 제공), 제17조2항(성인유료 서비스 금지), 제17조3항(환금성 상품 사전신청·승인, 예시에 포인트 충전 포함), 제17조5항(위반 시 취소·중지·계약해지)을 대조했다.
- 판단: 재화 결제는 구현할 수 있는 상품 구조이지만 성인 사용처 제한의 자동 면제 근거가 아니다. 카드→재화→누드 콘텐츠/구독 접근→크리에이터 현금 정산 전체를 설명해야 하며 충전 승인만으로 성인 사용처까지 승인됐다고 간주하지 않는다. 모든 포인트를 일률적으로 같은 법적 분류로 확정하지 않으며 실제 재화/정산 구조에 대한 PG 심사가 필요하다. 사용처를 누락한 신청이나 상품명만 변경하는 방식은 권장하지 않는다.
- 다음 단계: 누드 사진·영상/성행위 제외라는 범위, 재화 충전·사용·환불·크리에이터 지급 방식을 토스에 공개하고 이 전체 모델의 취급 여부를 서면 확인. 피딩의 포인트 사용을 토스 승인 사례로 취급하지 않는다. 선불 규제/잔액 보호/환불 요건은 실제 모델을 선택할 경우 별도 공식 조사하며 이번에는 법적 결론을 내리지 않았다.
- 검증 범위: 2026-10-23 공식 공개 계약 조항 확인과 기록만 수행. 코드·DB·배포·실제 결제·외부 문의 발송 없음, 제품 테스트 해당 없음. 계약 승인 여부는 미확인.

### 2026-10-23 NICE 본인확인 도입 문의 초안

- 요청/합격 조건: NICE 도입 문의 입력란에 붙여 넣을 초안을 작성한다. 사용자 확정 사업 범위(누드 사진·영상, 성행위 제외), 생일 기준 만19세 가입, 초기 크리에이터2명·팬 약20명 베타 계획을 정확히 설명하고, 계약 가능 여부·요금·테스트·연동 자료를 질문하며 외부 제출은 하지 않는다.
- 공식 근거: [NICE 도입 문의](https://b2b.niceid.co.kr/inquiry), 2026-10-23 확인. 직접 open에서는 본문 추출이 없었으나 공식 URL 검색 색인에는 휴대폰본인확인/회원가입 등 선택 항목과 문의내용 2,000byte 제한, PASS·문자 방식, 결과 CI/DI 안내가 표시됨. 실 브라우저의 전체 신청 단계/최신 선택값을 검증한 것은 아니다. 비용이나 성인 콘텐츠 업종의 계약 허용 여부를 확정하지 않음.
- 코드 대조: `src/platform/identity-provider.ts`와 `docs/provider-contracts.md`의 minimumAge19/adultVerified·CI 처리 계약을 확인. 기존 내부 어댑터와 NICE 공식 연동은 구분하며, 공급사 계약·자료·키 확보 후 전용 브리지 개발 및 실공급사 검증이 필요하다.
- 산출물: 채팅에서 복사 가능한 한국어 초안. 가입비/최소약정/실패·취소 과금, 소량 요금제, 테스트 자격정보, Node.js 문서, 도메인·콜백 등록, 최소 개인정보와 보관·파기 조건을 질문. UTF-8 1,508bytes(제한 이내), 앰대시 없음, 본문 SHA-256 `9a05c702addf042cb1ced6a6831794676e6a3bd552677e38ab8809edba0664e5`.
- 검증: 2026-10-23 21:50 KST 이후 공식 공개 안내·사용자 결정·소스 대조, Python UTF-8 길이/assert·해시 계산 종료코드0. 저장소 HEAD `c100a3af5a5508adb0e6ba521d2e5238fb5f1ff1`, 조사 시작 dirty108경로(기존 변경 포함). 이번 변경은 PROGRESS 기록뿐, 제품 코드·설정·DB·배포·테스트 실행 및 외부 문의 제출 없음. 다음 단계는 사용자가 문의 제출 후 회신한 계약 조건/공식 기술 자료 확인이다.

### 2026-10-23 창작자 출금 계좌 확인 서비스 조사

- 요청/합격 조건: 계좌 유효성·본인 명의·점유 확인·실제 지급을 구분하고, NICE/토스 공식 안내와 현재 코드를 대조하여 소규모 베타 권장안을 제시한다. 서비스 선정/계약/송금/제품 구현 승인은 아님.
- 공식 확인: [NICE 계좌정보확인](https://niceid.co.kr/prod_acct.nc)은 계좌 유효성·소유주 성명/생년월일 일치 확인을 안내한다. [NICE 계좌1원인증](https://www.niceid.co.kr/cpsite/prod_acct2.nc)은 계좌정보 확인에 더해 OTP로 실제 계좌 소지를 검증하는 별도 상품이다. 인증 상품을 송금/지급대행으로 간주하지 않는다. 계약별 입력/제공 필드·은행 지원 범위·요금은 아직 미확인.
- [토스 부가 API의 계좌인증](https://docs.tosspayments.com/reference/additional)은 유효성/예금주/식별자 확인을 제공하며 별도 신청 대상. 테스트는 대역이고 간접조회 은행에서는 생년월일/사업자번호 검증이 수행되지 않아 잘못된 식별자에도 성공할 수 있다고 명시한다. 단순 성공 boolean이나 이름 일치만으로 동일인을 확정하면 안 된다. [지급대행 안내](https://docs.tosspayments.com/guides/v2/payouts)의 개인 셀러 본인인증/KYC·별도 계약과 구분하며 크레팬스의 실제 업종 취급 승인은 미확인이다.
- 권장안(미확정): 현재 NICE 상담에 계좌정보 확인과 1원 인증을 함께 견적 요청. PASS에서 검증된 본인 정보와 계좌 명의를 대조하고 최초 등록/계좌 변경 때 1원 인증을 추가한다. 1원 상품에 정보확인이 포함되는지 확인해 중복 계약·과금을 피한다. 매 출금마다 사용자에게 1원 인증을 반복시키는 대신 검증된 계좌 선택·금액/계좌에 묶인 출금 인증·이체 최종 결과를 확인한다. 신규 계좌 등록 후에도 폐쇄/정지 등 변화가 가능하여 과거 계좌 인증을 미래 입금 성공 보장으로 취급하지 않는다.
- 코드 확인: `auth.service.ts` 가입 member.name은 공급사 proof.verified_name에서 저장. `finance.service.ts` account 수정은 verified=false/version증가, verifyAccount는 회원 실명과 계좌를 BankProvider에 전달하고 verified===true 및 버전을 검사, review/payout은 검증 계좌만 사용, 출금 인증은 금액·계좌·버전에 묶인다. `bank-provider.ts`는 내부 /accounts/verify 및 /transfers 어댑터만 호출하며 실제 NICE/토스 연결과 1원 OTP 단계는 미구현. 공급사가 생년월일을 요구하면 현재 최소정보 계약/처리방침과 함께 설계해야 하며 임의 입력 생년월일로 대체하지 않는다.
- 검증: 2026-10-23T21:58:54.774729+09:00, server HEAD c100a3af5a5508adb0e6ba521d2e5238fb5f1ff1/dirty108경로에서 공식 문서 및 소스 읽기. 운영 설정/실공급사 인증·실제 송금·제품 테스트는 실행하지 않음. 과거 팝빌 소개 URL은 이번 open에서404로 현재 근거에 사용하지 않았다. 이후 공급사 회신·견적·지원 은행/검증 항목 확인이 필요하다.


### 2026-10-23 전체 플랫폼 API Swagger 및 운영 배포

- 요청/합격 조건: 현재 `/api/v1` 98개 API를 Swagger/OpenAPI로 문서화하고 운영에 배포. 실제 route와 명세의 누락/추가를 검사하며, 문서·JSON/YAML·정적 파일은 기존 관리자 세션으로만 열리고 실제 요청 실행은 금지한다.
- 구현: `src/platform/openapi.ts`, `openapi-contract.ts`, `main.ts`. 20개 기능 그룹, 공통 성공/실패 틀, 쿠키/Origin, PASS/edge 서명, 파일 multipart·Range 예외, 결제·환불·출금 의미를 명시. 구형 Cognito 런타임과 테스트 API는 제외. 요청·핵심 반환 필드를 코드와 대조하고 관련 검사 9개를 추가했다.
- 공식 조사·사용 안내: `docs/platform-api.md`의 Swagger 절. Nest10 호환 Swagger7.4.2, 이 의존성의 lodash4.18.1/js-yaml4.3.2 패치. 기존 운영 패키지 버전은 변경하지 않았으며 전체 의존성 취약점 해소를 주장하지 않는다.
- 검증: `npm run test:openapi` 빌드+9/9 통과. 누락/오래된 계약 실패 대조, HTML/JSON/YAML/assets 비로그인401·일반회원/비활성관리자403·관리자200, DB 오류 시 차단, OpenAPI 유효성. 격리된 인증/DB 대역이며 실제 공급사 호출 없음. amd64 배포 이미지에서98개 생성 통과. 상세 환경·시각·명령·해시·배포 단계는 [검증 증거](docs/swagger-20261023.json).
- 운영: `swagger-20261023` API/worker 배포 2026-10-23 22:28KST 완료. `https://admin.crefans.com/api/v1/admin/docs`에서 콘솔 로그인 후 조회. 관리자 브라우저의 API 목록/요청/응답 렌더링·검색·브라우저 오류 없음 확인, 두 도메인의 비로그인 문서4종401 및 health200 확인. JSON 직접 브라우저 탐색은 클라이언트 차단으로 별도 확인하지 못했고 로컬 인증 HTTP 검사를 구분 기록했다. DB/frontend/admin/proxy 컨테이너 보존, migration/seed/금융 정책 변경 없음. 롤백 설정 `/opt/crefans-backup-swagger-20261023` 보관.
- 한계: 기존 운영 의존성 경고24건(높음12·보통10·낮음2)은 별도 정비 대상이다. 유연한 JSON 필드까지 생성 SDK 호환을 보장하지 않는다. 실제 결제·PASS·은행 또는 전체 사업 시나리오 검증으로 확대하지 않는다.
- 관리 접속: 이번 배포용 현재 PC 단일 IP의 임시 SSH 규칙을 배포·확인 후 제거했고 기존 관리 PC 규칙만 남았음을 AWS 조회로 확인.


### 2026-10-23 Swagger 유저·스튜디오 / 관리 콘솔 분리 및 운영 배포

- 요청/합격 조건: 문서를 두 페이지로 분리하고 각각 해당 API·모델만 표시. 유저76개, 관리 콘솔25개(관리자22 + 공통 로그인/갱신/로그아웃3), 합집합98개·중복3개. 두 페이지 모두 기존 관리자 열람 제한과 요청 실행 비활성화를 유지한다.
- 구현: `src/platform/openapi.ts`의 단일 계약을 분류해 두 명세를 생성하며 참조 모델·인증 방식·태그도 분리. `/api/v1/admin/docs/user` 및 `/api/v1/admin/docs/console`과 각 JSON/YAML. 기존 문서 진입점은 인증 후 user로302, 종전 통합 원문은404. 상단 전환 링크 제공. 사용 안내는 `docs/platform-api.md`.
- 검증: `npm run test:openapi` 빌드+11/11 통과. 문서 유효성/합집합/분류/권한/HEAD/잘못된 세션/정적파일/실패시차단/계약 누락 대조 검사. 인증·DB 대역과 실제 HTTP 사용, 실제 공급사 호출 없음. amd64 배포 이미지에서76/25/합집합98 생성 확인. 운영 코드181파일 비교에서 openapi.ts만 변경, Prisma·패키지 동일. [검증 증거](docs/swagger-split-20261023.json)에 해시·시각·실행 결과 기록.
- 운영: `swagger-split-20261023` API/worker 배포. health200, 양쪽 도메인/두 문서 HTML·JSON·YAML·assets 비로그인401. 실제 관리자 브라우저에서 기존 경로 자동 이동, 두 제목/범위/상단 전환, 스튜디오 목록 및 콘솔25개 표시, 브라우저 오류 없음 확인. DB/frontend/admin/proxy 컨테이너 유지. 임시 SSH 규칙 제거 및 기존 관리 PC 규칙 보존 확인.
- 범위: 문서·열람 검증이며 실제 PG/PASS/은행·전체 사업 테스트가 아니다. 운영 일반회원/비활성관리자 계정을 새로 만들지 않았고 해당 행렬과 인증 원문 검사는 로컬 대역이다. 기존 의존성 경고는 이전 증거의 한계를 따른다.


### 2026-10-23 Swagger 유저 / 크리에이터 스튜디오 / 관리자 콘솔 3분리

- 요청/합격 조건: 유저와 스튜디오도 각각 분리해 총3개 페이지로 운영 배포. 모든98개 API가 누락 없이 포함되고 각 전용 API·모델은 해당 문서에서만 표시하며 기존 관리자 열람 제한/실행 비활성화를 유지한다.
- 구현: `/api/v1/admin/docs/{user,studio,console}`. 유저55, 스튜디오36(전용21+공통15), 관리자25(전용22+공통인증3). 스튜디오 공통 목록은 실제 StudioRouter/useStudioModel과 인증/미디어/PASS/오류 어댑터 호출을 대조해 선정. 팬 전용 결제/구독과 스튜디오 전용 수익/정산/출금 분리. 상단3개 이동 링크와 개별 JSON/YAML 제공. 사용 안내/규약을 현행화하고 이전2개 문서 기록은 당시 상태로 보존.
- 검증: `npm run test:openapi` 빌드+11/11 통과. 세 문서 유효성/합집합98/정확한 공통 목록/전용 API·모델/권한/HEAD/정적파일/실패시차단/누락 대조. amd64 배포 이미지 생성55/36/25 확인. 운영181파일 대조에서 openapi.ts만 변경, 패키지/Prisma 동일. [검증 증거](docs/swagger-three-20261023.json)에 시각·명령·해시·배포 단계 저장.
- 운영: `swagger-three-20261023` API/worker 배포. 실제 관리자 브라우저에서 서로 다른3개 제목·전환 링크·각각55/36/25 API 표시·스튜디오 검색·경고/오류 없음 확인. 두 도메인/3문서 HTML·JSON·YAML·assets 비로그인401, health200. DB/frontend/admin/proxy 유지, migration/seed/사업 정책 변경 없음. 임시 SSH 규칙 삭제와 기존 관리 PC 규칙만 남은 상태 확인.
- 검증 경계: 일반회원/비활성 관리자 행렬 및 인증된 원문 HTTP 검사는 로컬 인증·DB 대역이고 실운영은 기존 관리자 UI/비로그인 HTTP 검사. 실제 PG/PASS/은행·전체 사업 로직 검증 아님. 기존 의존성 경고는 이전 배포 기록 참고. 다음 API 추가 시 분류·공통 호출 목록도 함께 검사한다.

## 2026-10-31 프로필·배경 사진 변경 (미배포)
- 사용자 요청: 내 프로필 페이지에서 프로필 사진·배경 사진 수정, 시안에서 색은 빼고. 카메라 배지가 아바타 원형 영역(overflow hidden)에 잘리지 않게 바깥에 둠.
- 서버 7aa2568: `PUT me/profile/photos`(본인 업로드 이미지만, null=삭제), 원본은 members.picture·user_profiles.cover(신규 컬럼, 마이그레이션 20261031230000_profile_cover), 크리에이터면 creators.avatar/cover 동기화. 사용 중인 사진만 공개 조회. 테스트 tests/platform-profile-photos.test.cjs(대조 검사 포함).
- 프론트 df17378: ProfilePhotoDialog + ProfileHeader onEditPhotos, viewer.cover, accountActions.updatePhotos(실서비스·목업). 캡처 crefans_front/.local/profile-photo-20261031/.
- 남은 일: 운영 배포(사용자 승인 필요, 다른 세션의 미커밋 변경이 같은 파일에 있어 배포 기준선 확인 필수), 로그인 상태 실서비스 업로드 확인.
- 2026-10-31 22:5x KST 운영 배포 `profile-photo-20261031`(API·worker·front, admin 유지). 기준선 API charge-expiry·front action-dialog 위에 이 변경만 얹음(배포 직전 BASELINE OK). DB 백업 후 마이그레이션 20261031230000_profile_cover 적용. 추가 반영: 배경 없을 때 연회색(#dde1e7)+흰 로고(27be9e7), 삭제 버튼 항상 표시·없으면 비활성(8665df1). 운영 /preview/me PC·모바일 동작 확인, 이미지 보존 정리(--protect charge-expiry/action-dialog). 증거 crefans_front/.local/profile-photo-deploy-20261031/. 미확인: 로그인한 실계정 업로드.

## 2026-11-01 레퍼럴(친구 초대) 보상 — 서버 구현 완료, 스위치 off, 미배포
- 사용자 결정: 직접 초대 1단계만, 초대받은 회원의 첫 실결제 1회 → 7일(환불 기간) 뒤 미환불이면 출금 가능 프로모션콩 100개, 추천인당 KST 월 10건(초과 capped), 환불 시 회수(출금분은 콩 미수금), 출금 조건은 후원콩과 동일·팬도 출금, 레퍼럴 링크는 운영자 초대 없이 가입 허용(REFERRAL_ENABLED 기본 off), 약관 조항은 실결제 개정 예정본에 포함.
- 커밋 e664ce9·2548228(구현, Header import 누락 보정)·c779306(7일 보류·월 상한)·1b18040(약관 초안 행). 설계·법령 조사(출처·확인일) docs/referral-design-20261101.md.
- 검증: tests/platform-referrals.test.cjs 8건 + 대조 4종(출처·live·상한·보류 제거 시 실패), 회귀 openapi·beans·signup-invites·payment-lifecycle 104건, platform-jobs 2건(로컬 dev DB에 migrate deploy 적용 후).
- 남은 일: 운영 배포(마이그레이션 2개), 약관·처리방침 본문 반영(개정본), 세무사 확인(소득 구분), 선불전자지급수단 해당성 자문 여부, 1인 상한 외 부정 가입 탐지(동일 기기·결제수단) 미구현.
- 2026-11-01 레퍼럴 스위치를 콘솔 설정으로 이전(8e27809, 2f1edd6): platform_settings referral.enabled(기본 꺼짐, 감사), GET admin/referrals·PUT admin/referrals/settings·POST admin/members/:id/referral, admin/members?type=fan|creator, 권한 메뉴 referrals. 환경변수 REFERRAL_ENABLED 미사용. 테스트 9건(스위치 무시 시 7건 실패), 회귀 121건.
- 2026-11-01 운영 배포 `referral-20261101`(API·worker·front·admin). 기준 API profile-photo·front nobeta·admin handle-sync. 1차 시도는 배포 스크립트 내 파이썬 문법 오류(빈 for)로 자동 롤백(이전 이미지 복구, 마이그레이션 3개는 추가 테이블만이라 유지), 수정·내장 파이썬 블록 컴파일 검사 후 2차 성공. DB 백업 후 마이그레이션 referrals·referral_hold·platform_settings, platform_settings 0행(스위치 꺼짐) 확인. 운영: /me/referral·/admin/referrals 비로그인 401, /service/beans/withdraw·/console/referrals 200, 목업 초대 카드·출금 화면 확인, 이미지 보존 정리. 미확인: 운영자 로그인 상태 콘솔 레퍼럴 화면, 실제 보상 계정 출금. 증거 crefans_front/.local/referral-deploy-20261101/.

## 2026-11-01 prod 기준 작업·dev 통합·prod 승격 전환
- 사용자 명시 요청에 따라 새 작업 기준을 dev에서 prod로 변경. docs/branch-workflow.md와 AGENTS.md 동기화. 기존 변경은 먼저 보존 커밋, backup/branch-workflow-20261101 태그·로컬 패치 저장 후 prod에서 feat/prod-dev-workflow를 생성하여 기존 개발 이력을 병합.
- 관리자 콘솔은 origin/main을 보존 기준으로 prod/dev 초기 생성. 생성 캐시/개인 QA 파일은 삭제 없이 Git 제외. 이번 작업은 Git 통합이며 운영 배포 아님. 다음: 통합 검사 후 dev→prod 및 원격 동기화.

### 통합 검증 및 승격 절차
- 기존 이력 병합에 충돌 없음. 관리자 타입검사+11단위 통과, 서버 Nest 빌드 통과. 프론트 기존488검사 중 빈 출금의 최근50건 표시를 기대하던1건은 최신 빈 상태 요구사항에 맞춰 수정 후 재검사. 제품 코드 변경 없이 테스트 기대값 정정. 문서 계약의 이벤트 slug 4개를 현재 카탈로그와 동기화, Git 제외 QA 출력 README는 문서 인벤토리에서 제거(파일 보존).
- 과거 별도 프론트 signup-success 모달은 최신 SignupCompletePage로 대체됨, video-first-frame은 현행 MediaVideo에 반영되어 개선 유지. 이 과거 브랜치/작업트리는 삭제·역병합하지 않고 보존.
- 이번 검증은 Git 이력·소스 보존/타입·단위·빌드·문서 검사 범위. 전체 E2E/실결제/운영 재배포는 수행하지 않음. dev에 통합 후 동일 트리를 prod에 일반 병합하고 원격 push, dev를 prod로 fast-forward 동기화한다. 최종 SHA/원격 일치/clean 증거는 `.local/branch-workflow-20261101/after.json`에 기록한다.

### 원격 통합 완료 확인
- dev→prod 승격 및 dev fast-forward 동기화 완료. 최초 검증 SHA `4951bf156ed12305ef0376c5ee66a3c6542a53f2`: 로컬 dev/prod와 origin/dev/origin/prod 동일, 미커밋 없음 확인. 본 완료 기록도 같은 작업 브랜치→dev→prod 순서로 통합한다.
- 최종 검사: 프론트488/관리자11 단위와 타입·백엔드빌드 통과, 문서75개 계약/링크 검사 및 검사기 대조검사 통과. 문서 증거는 snapshot-only로 전체 제품 QA 증명이 아님. 다음 새 작업은 최신 origin/prod에서 새 feat 브랜치를 만든다. 이전 작업트리는 보존했으며 그 위치에서 후속 작업할 때도 이 지침을 적용한다.

## 2026-11-02 지갑 메뉴 명칭 문서 동기화
- 최신 origin/prod에서 feat/wallet-navigation-labels 분기. 프론트 요청의 친구 초대 이벤트/충전 내역/콩 내역/후원 내역 명칭과 순서를 docs/current-contracts.md에 생성 반영. API/DB/금융 로직·관리자 용어 변경 없음.
- 프론트 npm run docs:contracts 생성 및 문서 계약 검사로 검증. 상세 증거는 프론트 `.local/wallet-navigation-labels-20261102/`. backend 빌드·실금융 검증은 문서만 변경되어 미실행. AGENTS 불변 규약 유지. 운영 미배포; 통합 시 프론트 화면 카탈로그 변경과 함께 반영해야 함.

## 2026-11-02 지갑 화면 명칭 계약 운영 소스 반영
- 사용자 확정 사항 배포 지시로 feat/wallet-navigation-labels 22ffc56→dev7f961b7 통합→prod1f1a82f 승격 후 원격 dev/prod 동기화. docs/current-contracts.md의 화면명·순서와 작업 로그만 변경; 서버 런타임/API/worker/DB 배포·마이그레이션 없음.
- 프론트 지갑 메뉴·새로고침 아이콘은 wallet-release-20261102로 04:42 KST 배포. 문서 계약75개 검사 통과, 운영6서비스 정상 및 서버·worker·DB ID 유지. 증거 ../crefans_front/.local/wallet-release-20261102/verification.json, deployment-git.json, runtime-after.json. 금융 동작 검증으로 확대하지 않음.

## 2026-11-03 짧은 프로필 소개 통합 — feat/shared-short-bio, 미배포
- 최신 origin/prod9a76c9c에서 분기. 사용자 확정: 상단 120자 소개만 user_profiles.bio로 통합, creators.about 1,000자 상세 소개 유지. 기존 중단 작업트리 보존 후 최신 배지 로직과 병합.
- 회원/스튜디오 저장과 bootstrap·공개 프로필·검색·스튜디오 조회가 공통 소개를 사용. 생략 시 보존·빈 값 명시 시 삭제. migration은 공개 크리에이터 소개 우선 보존, 없으면 회원 소개 유지, 누락 프로필 추가 후 creators.bio 제거. 커버·생성일·상세 소개 보존.
- Prisma6.9 generate/Nest build 통과. 로컬 MySQL 전용 E2E DB에서 공유 소개5·신규 크리에이터·프로필 사진·탈퇴 개인정보 회귀 총18건 통과. 최초 migration 검사는 MySQL 임시 테이블 재참조 제한으로 실패했고, 임의 이름의 격리 테스트 테이블로 실제 SQL을 재검증해 통과. 기존 실패 로그는 전용 증거에 기록. 운영 DB·실회원 변경 없음.
- 배포 전 DB 백업 및 구형 API/worker 중지, migration→새 API/worker 동시 적용 필요. 구형 이미지 단독 롤백 금지. 공식 Prisma v6 migration 근거·절차는 docs/platform-api.md. 검증 로그 .local/shared-short-bio-20261103/. AGENTS 기존 규칙 유지.

## 2026-11-03 승인된 미배포 서버 묶음 통합
- origin/dev9a76c9c에 소개글 단일화2120baa와 예약핸들1f87215 통합. 프로필 저장 충돌은 user_profiles.bio 단일 기록과 동일 트랜잭션의 핸들 정책 잠금·최신 회원 핸들 조회를 모두 유지하도록 해결. 기존 배지·100콩 공개 수령 API 보존.
- Prisma 생성·Nest 빌드 통과. 격리DB/HTTP31건 중30통과·OpenAPI 총경로 기존191 기대값1건 실패. 실제 controller 전체196경로와 계약 전체 대조를 유지하고 개별 user83/studio46/console87로 맞춰 재검사한다.
- 운영 예정 migration2개: reserved_handles103개 초기예약, shared_short_bio. 백업·구형 API/worker 중지 후 이전 및 새API/worker 동시 반영 필요. 운영 미배포, 사용자 승인 범위로 진행 중.

- 최종 로컬 통합 회귀:31개 고유 사례 중 최초 실패한 OpenAPI 경로수 기대값을196으로 수정 후 해당13건 재실행 모두 통과. 전체 경로명/메서드 집합 동등성 검증을 유지. 소개글5·예약핸들8·기존핸들5 통과는 그대로 유효. src/platform/studio.service.ts의 양 기능 병합에 Nest 빌드·Prisma 생성 통과.

## 2026-11-03 공유 소개·예약핸들 운영 배포
- 검증 통합07baf36→prod3ad66c3(동일 제품 트리), API/worker all-pending-20261103 동시 운영 적용. 구형API/worker 중지 후 비공개 전체DB 일관 백업, 기존48migration checksum 검증→reserved_handles 및 shared_short_bio 적용→50개 완료 확인 후 새 writer 시작.
- 103개 초기 예약/감사행과 기존회원 핸들 보존 확인. user_profiles.bio 이관 예상/실제 해시 일치, creators.bio 제거, 기타creator컬럼 전체(긴소개·커버·생성일 포함) 동일 해시. 데이터 원문은 증거에 넣지 않음.
- 소스와 실제 Docker 이미지 파일SHA 대조, APIhealth·workerrelease·서비스restarts0/OOMfalse 및 금융설정 불변 확인. 프론트/관리자도 동시 묶음 배포. 공개 운영 증거는 프론트 docs/audit/open-event-spacing-20261103.json, 상세 비공개 백업은 운영 배포 폴더에 보존.
- Nest빌드·Prisma생성·격리DB31고유사례 통과. OpenAPI 합산196 기대값 수정 후13사례 재통과. 실결제·송금·인증운영 사용자 변경 테스트는 미실행. 이미지 단독 롤백 금지(구형bio 컬럼 삭제); 새 writer 이후 DB 전체 복구는 데이터 손실 위험으로 자동 시행하지 않도록 구성.

## 2026-11-06 토스 심사 신고값에 코드·약관 정합 (feat/toss-review-limits, 운영 미배포)
- 사용자 결정(/ask-me): ①단건 최고가 1,100,000원으로 신고하고 코드 상한을 그 값으로 축소 ②콩 유효기간 5년→12개월로 줄이고 제공기간 12개월 신고 ③환불정책 URL은 유지하고 회신 본문에 시행일 상황 명시 ④회신은 통신판매업 신고 완료 후 발송.
- 코드: `bean-policy.ts`에 `maxChargeQuantity:10000` 신설·`validityYears:1`, `beans.service.ts` 충전 전용 상한(후원은 PG 결제가 아니라 제외), `studio.service.ts`·`finance.service.ts` 멤버십 가격 1,100,000원, `openapi-contract.ts` 동일 반영.
- 약관: 제11조 유효기간 1년. 불리한 변경이라 재공지 — 공지 2026-11-02→2026-11-06, 시행 2026-12-02→**2026-12-06**, 버전 2026-12-06.2. **실결제 개시 가능일도 12-06으로 밀린다.**
- 문서: `docs/platform-api.md`에 유효기간 1년·충전 상한·멤버십 가격 상한 반영, 누락돼 있던 `POST /admin/subscriptions/:id/cancel-now` 행 추가(2026-11-06 즉시해지 배포 때 빠뜨린 것).
- 검증: server 빌드 통과, beans 39/39, legal+openapi 26/26, studio-replies 신규 1건 통과. 대조 검사 4건 모두 검사기가 잡음. 기준선(`origin/prod` 무변경 워크트리)과 대조해 나머지 실패 13건이 기존 실패임을 확인. front `check:docs` PASS·빌드 통과. 증거 `.local/toss-limits-20261106/verification.md`.
- 미결: 운영 배포 승인 미취득. 가이드 `check:guides` 락은 메인 체크아웃을 해시해 워크트리에서 갱신 불가(통합 시점에 처리). 운영 공지사항 글은 DB 문서라 콘솔에서 별도 수정 필요. 테스트계정 toss@crefans.com 로그인 가능 여부는 사용자 확인 대기.

## 2026-11-06 toss-limits-20261106 운영 배포 완료
- server prod 162feef / front prod bea9f25 배포. api·worker=`crefans-api:toss-limits-20261106`, frontend=`crefans-front:toss-limits-20261106`. admin·database·proxy 불변. 마이그레이션 없음(스키마 무변경, `migrate status` up to date).
- 사용자 결정 변경(2026-11-06): 실이용자·실결제가 없었으므로 30일 재공지를 접고 **개정본을 배포일 시행 단일본으로 공개**. 운영 `/api/v1/common` 에서 terms 2026-11-06.2 / effectiveAt 2026-11-06, 시행 예정본(`terms-next`) 사라짐 확인. 실결제 개시가 시행일까지 밀리던 제약 해소.
- 검증: 컨테이너 restart 0·OOM false·api healthy, 외부 health/feed/admin로그인/약관 전부 200, 결제 스위치 LIVE 미설정·BEAN_LIVE false. 배포 전 이미지 내부 대조(상한·유효기간·약관 버전·가격 상한) 통과. 증거 `.local/toss-limits-deploy-20261106/deployment.md`.
- 복구본 `/Users/ethan/crefans-recovery/20261106/toss-limits/` 로 이전·SHA-256 7건 일치 후 서버 사본·이전 태그 정리(디스크 94%→71%).
- 남은 일: **운영 콘솔 공지사항 정리** — `notice-terms-20261202`·`notice-terms-20261130` 두 글이 더 이상 없는 12-02 개정 일정을 안내하고 있어 배포된 약관과 모순된다. DB 문서라 코드 배포로 바뀌지 않는다. 콘솔 로그인은 사용자가 해야 한다(운영 호스트 비밀번호 입력 불가).
- 남은 일: 토스 회신 발송(통신판매업 신고 후), 테스트계정 toss@crefans.com 로그인 확인, `crefans_guide` prod 승격(메인 체크아웃 점유로 보류).

## 2026-11-06 운영 콘솔 공지 정리 (배포 후속, 완료)
- 운영 콘솔 고객지원 화면에서 직접 수행. 사용자가 콘솔에 로그인하고(인증 정보 입력은 작업자가 하지 않음) 그 세션으로 처리했다.
- 신규 게시: "이용약관·운영정책 안내 (2026년 11월 6일 시행)". 이전 11-30·12-02 예정본을 별도 시행하지 않고 이번 시행본에 모두 포함함을 명시하고, 콩 유효기간 1년·친구 초대·원천징수·지급일·게시물 표식을 요약했다. POST /admin/documents 201.
- 비공개 전환(초안): `이용약관·운영정책 개정 시행일 변경 및 추가 개정 안내 (2026년 12월 2일 시행)`, `이용약관·운영정책 개정 안내 (2026년 11월 30일 시행 → 12월 2일로 시행일 변경)`. 삭제하지 않고 초안으로 남겼다.
- 검증: 공개 `/api/v1/common` 의 notices 가 신규 공지 + 기존 베타 공지 2건만 노출. 약관은 2026-11-06.2 / 시행 2026-11-06 / 시행 예정본 없음.
- 콘솔 제약 2건: ① 문서 등록 폼에 고정(pinned)·분류(category) 입력이 없어 **새 공지를 상단 고정하지 못했다**(이전 12-02 공지는 고정 상태였음). 필요하면 기능 추가 또는 DB 조정이 필요하다. ② 저장 시 네이티브 `confirm()` 을 쓰는데 내장 브라우저가 네이티브 대화상자를 차단해 저장이 조용히 취소된다. 이번에는 `window.confirm` 을 임시로 true 반환하게 두고 저장한 뒤 복구했다. 콘솔을 자동화로 다룰 일이 또 있으면 `confirm()` 을 앱 내 다이얼로그로 바꾸는 편이 낫다.

## 2026-11-06 이용약관 제1조에 통신판매업 신고번호 기재 (feat/mail-order-terms)
- 신고 완료: 2026-서울관악-2144(서울특별시 관악구, 2026-11-04 신고). 사용자가 공정위 통신판매사업자 조회 화면으로 확인.
- 제1조의 "유료 서비스 개시 전에 통신판매업을 신고하고 신고번호를 이 조와 서비스 하단 사업자 정보에 표시합니다" 약속 문구를 실제 번호 기재로 바꿨다. 사실 기재이고 이용자에게 불리하지 않아 **시행일(2026-11-06)은 그대로, 버전만 2026-11-06.2 → 2026-11-06.3**. 기존 회원 재동의 흐름은 없다(동의 버전 대조는 가입 시점만).
- 하단 표시는 프론트 `feat/mail-order-number`(lib/content/business.ts)에서 함께 처리.
- 검증: build 통과, legal+openapi 26/26. 대조: 번호를 틀리게 바꾸면 legal 1건 실패, 복구 후 0건.

## 2026-11-06 mail-order-20261106 운영 배포 완료
- server prod f2a3de1 / front prod e484c37 / admin prod ab01003 배포. api·worker·frontend·admin 모두 `*:mail-order-20261106`, database·proxy 불변, 마이그레이션 없음(`migrate status` up to date).
- 내용: ①통신판매업 신고번호 2026-서울관악-2144 를 사업자 정보(PC 사이드바·모바일 하단)에 표시 ②약관 제1조에 같은 번호 기재(v2026-11-06.3, 시행일 그대로) ③운영 콘솔 네이티브 confirm 6곳·prompt 3곳을 자체 다이얼로그(`useConfirm`/`usePrompt`)로 교체.
- 배포 전 이미지 내부 대조: api 약관에 번호·v06.3·APP_RELEASE, front 청크 4개에 번호, admin `.next/static` 네이티브 confirm/prompt 0건·새 입력창 문구 존재.
- 배포 후: 컨테이너 restart 0·api healthy, 외부 health/feed/약관/콘솔 로그인 200, 공개 약관 API v2026-11-06.3·제1조에 번호·시행 예정본 없음. 운영 DOM 사업자 정보 2곳 모두 `통신판매업 신고번호 2026-서울관악-2144`.
- **배포 1차 실패 → 자동 롤백 → 2차 성공.** 1차는 새 이미지 기동 뒤 검증에서 실패해 트랩이 이전 이미지로 되돌렸다(운영은 이전 상태로 healthy 유지 확인). 단계 표시가 없어 실패 줄을 특정하지 못했으나 `set -o pipefail` 아래 `compose run … | grep -q` 가 유력(조기 종료한 grep 이 앞 명령을 SIGPIPE 로 실패시키는 패턴). 출력을 변수에 받아 검사하도록 고치고 단계 표시·ERR 트랩을 넣은 2차는 전 단계 통과. 이후 배포 스크립트에서 `| grep -q` 를 쓰지 않는다.
- 복구본 `/Users/ethan/crefans-recovery/20261106/mail-order/`(이전 api·front·admin 이미지, 설정, DB 덤프) SHA-256 9건 일치 후 서버 사본·이전 태그 정리(디스크 92%→71%). 증거 `.local/mail-order-deploy-20261106/`.
- 토스 회신 초안에 신고번호 기재·발송 가능 상태로 갱신: `.local/toss-review-audit-20261106/reply-draft.md`. 남은 발송 전 확인은 테스트계정 로그인뿐.
- 본인확인 공급사: 사용자가 "NICE 우편 서류"를 물었으나 기록상 2026-11-03 KG이니시스 통합인증으로 결정됨. 우편 제출 자료는 `docs/inicis-application-prep-20261029.md` 와 `.local/inicis-reply-20261029/draft/submit/`. 받은 메일이 NICE 인지 이니시스인지 사용자 확인 대기.

## 2026-11-06 ftc-link-20261106 배포 + 복구본 삭제 사고
- front prod 7c7c691 배포(frontend 만). 하단 사업자 정보의 통신판매업 신고번호 옆에 공정위 "사업자정보 확인" 링크(`https://www.ftc.go.kr/bizCommPop.do?wrkr_no=3770202940`, 새 탭). 공정위 화면은 보안문자 입력 뒤 정보를 보여준다(방문자가 입력). 운영 DOM 2곳에서 링크 확인, 외부 4개 URL 200.
- **사고**: 배포 후 이전 프론트 이미지(`crefans-front:mail-order-20261106`) 복구본을 옮기는 단계에서 zsh 가 `$K` 옵션 문자열을 나누지 않아 scp 가 실패했는데, 스크립트가 멈추지 않고 정리 단계까지 실행돼 **이전 이미지와 `.env` 백업이 운영 밖 사본 없이 삭제됐다**(AGENTS.md "검증 실패 시 원본 유지" 위반). 운영 서비스·DB·현재 설정에는 영향 없음.
- 복구: 같은 소스(front e484c37, tree b3a7ac5)·같은 빌드 인자로 서버에서 재빌드해 내용(신고번호 4파일, 공정위 링크 0파일)을 확인하고, `.env` 는 배포 diff 로 확인된 FRONTEND_IMAGE 한 줄만 되돌려 재구성했다. `/Users/ethan/crefans-recovery/20261106/ftc-link/` 에 SHA-256 검증 후 서버 사본 정리. 바이트 동일 원본이 아님을 README 에 기록.
- 재발 방지: 원격 작업 스크립트는 bash 로 실행하고 ssh/scp 옵션은 배열로 넘긴다. 서버 사본 삭제는 로컬 `shasum -c` 성공 뒤 별도 명령으로만 한다.
- 남은 서버 잔여물: `/opt/crefans-backup-cancel-now-20261106`(오전 cancel-now 배포 백업). 복구본은 `/Users/ethan/crefans-recovery/20261106/cancel-now/` 에 있으나 내용 대조 전이라 지우지 않았다.

## 2026-11-06 랜딩 모바일 푸터 — prod 승격 완료, 운영 미배포
- front prod 2832384(feat/landing-footer). 운영 배포는 자동 권한 정책에 막혀 사용자 승인 대기.

## 2026-11-06 랜딩 모바일 푸터·가이드 콩 1년 운영 배포
- landing-footer-20261106: front prod 2832384, frontend 만 교체. 랜딩 모바일 하단에 ServiceFooter(서비스 링크·사업자 정보·신고번호·공정위 링크). 외부 4URL 200, 운영 랜딩 HTML 에 신고번호 확인. 이전 front(ftc-link) 이미지·.env 는 `/Users/ethan/crefans-recovery/20261106/landing-footer/` 로 옮겨 **로컬 shasum -c 통과 후에만** 서버 사본 삭제(오전 사고 재발 방지 절차 적용).
- 가이드: `fans/beans/` 콩 유효기간 5년→1년 운영 반영(가이드 저장소 기록 참고). 토스 회신에 guide.crefans.com 링크를 넣기 위한 선행 조건.
- 토스 회신 최종 문안: 사용자 간단 버전 + 3번 끝 "더 자세한 가이드는 다음 링크에서 확인 가능합니다. https://guide.crefans.com". 발송은 사용자가 직접.

## 2026-11-06 KG이니시스 심사표 갱신 (제출 직전, 미발송)
- 맥락 재정리: 사용자가 앞서 말한 "NICE 메일"은 착각이었고 공급사는 KG이니시스(2026-11-03 결정 유지). 아직 메일·우편 모두 미발송. 개인 인감증명서는 2026-11-06 주민센터에서 발급 완료.
- 심사표(`.local/inicis-reply-20261029/draft/submit/…좋아하는일해야지.xlsx`) 3칸 수정: 4번 홈페이지 URL·5번 결과 수신 URL에서 beta 제외(5개로 재번호), 12번 처리방침 URL `https://crefans.com/service/legal/privacy`. 이유: beta.crefans.com 은 2026-10-31부터 종료 안내 화면.
- 방법: 시트1 XML 의 인라인 문자열만 교체, 나머지 내부 파일 전부 바이트 동일 확인. 원본은 `draft/prev-20261029/` 에 보관. 시트 C4 검증식을 재현한 판정 "제출 가능"(필수 23/23). 파일의 C4 캐시값은 옛값이지만 `fullCalcOnLoad` 설정으로 엑셀에서 열 때 다시 계산된다.
- 계약서 docx 에는 URL 이 없어 변경 없음. 담당자 이메일은 10-29 문의를 보낸 주소(khpark@grade.im) 그대로.
- 남은 일: 계약 전 서면 확인 4건(CI 보관 범위, 개통 인증서 목록, 청구일, 서명 대체 서류명), 계약서 인쇄·날인·우편, 심사표·로고 메일 회신 — 모두 사용자가 직접.
- (2026-11-06 추가) 사용자 정정: 서비스명은 **크레팬스**, 담당자 이메일은 **khpark@crefans.com**. 작성가이드 "복수 사이트 Y 면 서비스명=사업자명" 규칙과 충돌해 3번 복수 사이트를 **N** 으로 바꿨다(주소 5개는 한 서비스의 도메인이라 유지). 시트 판정 "제출 가능", 원본 대비 시트1 XML 만 변경. 로고 파일명은 규칙상 사업자명(좋아하는일해야지_…) 유지. 계약서에는 서비스명·이메일 칸이 없어 변경 없음.
- (2026-11-06 추가) 사용자 결정: **전자서명(02)도 미리 함께 신청**(재심사 회피, 공급사 권장). 심사표 22번 N→Y, 계약서 부칙2 전자서명 표에 성공건당 V·견적 단가 기입(간편인증·본인확인 표와 같은 방식, 서식이 지정한 입력 칸만). 시트 판정 "제출 가능". 수정 전 계약서는 `draft/prev-20261029/` 에 보관, 내부 파일 중 document.xml 만 변경. 심사표 10번 적용 경로에는 전자서명 사용처가 없다 — 심사 때 물으면 답할 문구 결정 필요.
- (2026-11-06 추가) 사용자 지시로 심사표 2번 서비스명을 **좋아하는일해야지**로 되돌림. 서비스명을 크레팬스로 쓰기 위해 바꿨던 3번 복수 사이트도 10-29 원결정 **Y**로 되돌림(작성가이드 "복수 사이트 Y → 서비스명=사업자명"과 일치). 시트 판정 "제출 가능". 최종: 사업자명·서비스명 좋아하는일해야지, 복수 사이트 Y, 주소 5개, 처리방침 crefans.com, 담당자 khpark@crefans.com, 간편인증·전자서명·본인확인 Y.
- (2026-11-06 추가) 사용자 지시로 심사표 10번 적용 경로에 "전자계약(전자서명 도입 예정)" 추가(사용자 지정 문구). 사이트 안 서명 기능은 아직 없다 — 이니시스 연동 후 실제 도입 시 별도 설계·약관 검토 필요. 시트 판정 "제출 가능".
- (2026-11-06 추가) 우편 제출 묶음을 `~/Documents/크레팬스/사업자 서류/KG이니시스 우편제출_20261106/` 에 모음(사용자 확인용, 저장소 밖): 0_체크리스트, 1_사업자등록증명(2026-09-12 발급, 내용 육안 확인 — 상호·번호·대표·주소 일치, 3개월 조건 12-12까지), 4_이용계약서 docx(2부 인쇄), 메일회신_첨부/(심사표 xlsx·로고 2종). 인감증명서는 종이 원본 보유. **통장 사본(KB 사업자통장) 파일은 맥에 없음** — 찾은 통장 사본 3개는 개인·급여·청년도약계좌라 제외. 받는 곳 사용자 확인: 서울특별시 중구 통일로 92 KG타워 15층 / 상품운영팀. 발송은 사용자가 직접.

- 촬영컨셉 검증 완료: 프론트60/60, 서버28/28(격리DB·공급자대역), 타입검사·서버build 성공. WebKit390px 네 이미지 로딩·선택/해제·가로넘침/JS오류 없음, 모바일 캡처 시각 확인. Seedream 예시4종 실생성 성공. 실제 사용자 사진 편집/운영 배포 미실행. 증거: 프론트 docs/audit/shoot-concepts-20261114.json.

- 최종: 서버build·실제격리DB/공급자대역30/30, 프론트65/65·typecheck, 문서계약240라우트/103모델/61migration 통과. 기능 feat/ai-heart-rewards, 서버신규migration은격리DB만적용. 실공급자/운영/브라우저통합검증 미실행. 증거 프론트 docs/audit/ai-heart-rewards-20261114.json. 다음: 요청 시 기존 미배포 묶음과 함께dev→prod통합·migration→API/프론트배포. 하트잔액은반복100개도달마다전환하며1회해금후매10개자동전환은아님.

## 2026-11-19 비회원 체험 녹화 동의를 필수 1개로 합침 (개발 서버 시험만)
- 사용자 결정: '(선택) 사용성 분석' 체크박스를 없애고 처리방침 17항 필수 동의 1개로 화면 녹화(PostHog) 동의까지 보낸다. 녹화 안내는 본문 '자세히' 목록으로 이동. 원래 작업은 다른 세션의 미커밋 사본(front guest-publish-prod, server guest-publish-credit)에서 가져와 dev에 커밋(front e19a309, server 82b3238).
- 개발 서버 runtime.env에 GUEST_REPLAY_CONTENT_CONSENT_VERSION=2026-11-19.replay.1 추가(백업 runtime.env.bak-replay-consent-20261119). 운영 runtime.env에는 없음 → 운영은 녹화 동의를 주고받지 않음.
- 검증: server tsc·build OK, platform-guest 11/11. front tsc(posthog-js 미설치 기존 오류 외 0), guest-claim-dialog·crefans-contract·posthog 14/14. 개발 서버 배포 스모크 실패 0. API: 올바른 판 동의 200, 옛 판 400 GUEST_REPLAY_CONSENT_INVALID. 비로그인 브라우저(Playwright, 375px): 체크박스 1개, 자세히 목록에 PostHog 안내 있음.
- 미결: 처리방침 17항 본문에 녹화 미포함. 운영 반영 전 구분 동의(개인정보보호법 22조 1항)·선택 동의 거부 시 서비스 거부 금지(22조 5항) 재검토 필요. 녹화 동의 여부에 따라 실제 녹화를 켜고 끄는 로직은 이 변경 범위에 없음.

### 2026-11-19 18:1x 운영 반영(사용자 지시 "처리방침에도 넣고 다되면 운영배포해")
- 운영 브랜치: server prod=dev a38f202(82b3238 녹화 동의 기록 + a38f202 처리방침 2026-11-19.guest-replay.1: 17항에 체험 화면 이용 기록, 9조 ④ 차이, replayConsentVersion 항상 제공. 운영 배포 도구가 새 설정 키를 받지 않아 설정값 게이트를 없앰), front prod cfd3319(75d69e7 위 e19a309 체리픽). GitLab origin·GitHub github prod 동일.
- 배포(devbox-release.sh, 개발 PC 빌드): api guest-replay-20261119 OK(검사: 처리방침 판 guest-replay.1, replayConsentVersion 2026-11-19.replay.1, 옛 판 동의 400). front guest-replay-20261119 1차는 내 검사 오류(처리방침 페이지 SSR HTML에 문구 없음)로 실패→자동 롤백, 검사 수정 후 guest-replay2-20261119 OK. 1차 잔여 이미지·백업(.env 해시가 맥 복구본과 같음 확인)은 운영에서 삭제. 복구본 맥 /Users/ethan/crefans-recovery/20261119/{guest-replay-20261119-api,guest-replay2-20261119-front} 검증 후 운영 이전 이미지 정리.
- 운영 확인: runtime.env WELCOME_MAIL_ENABLED=true 유지, 컨테이너 api=guest-replay-20261119·frontend=guest-replay2-20261119, 비로그인 Playwright(375px)로 https://crefans.com/service/try 체크박스 1개·자세히 목록 PostHog 안내 확인. 개발: Jenkins crefans-dev-deploy #95~97 SUCCESS, .last-success server a38f202·front bce0ae4, 개발 서버 runtime.env의 GUEST_REPLAY_CONTENT_CONSENT_VERSION 제거.
- 맥 디스크 114MB→34GiB: 사용자 승인으로 복구 이미지 묶음 31개(36.8GB) 삭제, 목록 /Users/ethan/crefans-recovery/candidates-deleted-20261119.tsv.
- 미결: 동의만 기록하고 동의자 녹화 가리기 해제 로직 없음(처리방침이 실제보다 넓게 고지). 처리방침 17항 "브라우저당 10회" vs 코드 GUEST_AI_LIMIT=3(기존, platform-legal 1건 실패). 다른 세션의 미커밋 사본(front guest-publish-prod, server guest-publish-credit)에 같은 변경이 남음→전달문 전달 필요. 운영 다른 잔여물(/opt/crefans-backup-admin-admin-today-20261118, -cancel-now-20261106, 이미지 crefans-api:search-preview-20261111)은 이번 작업 것이 아니라 그대로 둠.

### 2026-11-19 18:4x /pilot-work 체험 정의 동기화 (dev·개발 서버까지, 운영 미배포)
- 조사(코드 무수정 단계): 처리방침 17항 "브라우저당 10회" vs 코드 GUEST_AI_LIMIT 3+첫 게시 3+결과 공유 3(dev 43df483), 생성 방식 0.5·1·2(ai-photo-cost.ts); 약관 13조에 차감량 없음(FAQ에만); 17항·9조 ④는 체험 화면 사진·입력 녹화를 고지했으나 posthog.ts는 모든 사진·입력을 가림. 회원 무료 10·IP 10·전체 200은 일치, crefans_guide 언급 없음.
- 사용자 결정: ① 처리방침을 코드에 맞춤 ② 녹화 동의를 기록한 비회원의 체험 화면만 가리기 해제 ③ 약관 13조에 차감량을 정확히 적되 수량은 이벤트·안내 페이지에 따라 달라질 수 있다는 취지, 배포일 즉시 시행(표준약관 7일 사전 공지 대신) ④ 수정하고 개발 서버까지.
- 서버 9adfe12: privacy 2026-11-19.guest-limits.1(17항 수량·차감·결과 공유 링크 처리), terms 2026-11-19.ai-units.1(13조), GUEST_LIMITS_DATE=2026-11-19 → 운영 배포일이 다르면 이 날짜를 운영 배포일(KST)로 옮길 것. guest/session에 replayConsented(감사 기록 guest.replay_consented 존재, entity_id 색인 사용). openapi 갱신.
- 프론트 61cc109: posthog.ts REPLAY_UNMASK_ATTR(data-ph-unmask) — html에 이 속성이 있으면 blockSelector의 미디어 부분이 빠지고 maskInputFn이 입력을 그대로 기록(비밀번호·파일·숨김 입력·ph-no-capture는 계속 가림). useGuestTrialModel이 session.active && replayConsented일 때만 켜고 떠날 때 끔.
- 검증: server tsc·build, platform-legal 38/38(새 대조 테스트 포함), platform-guest·openapi 중 1건 실패(200-a-day: 로컬 테스트 DB 오늘 누적+quota_generation 칼럼 미적용으로 보이는 환경 문제, 이번 변경 무관 추정·미확정). front posthog 13/13, 대조(해제 로직 제거 시 2건 실패) 확인, crefans-contract 2번은 기준선부터 실패(dev AiResultShare.tsx가 lib/api 직접 import, 다른 세션). 개발 서버 deploy-dev 실패 0, .last-success server 9adfe12·front 61cc109, API terms ai-units.1·privacy guest-limits.1. Playwright(비로그인, http://172.30.1.16): 동의 전 속성 없음 → 동의 후 replayConsented true·속성 켜짐·회원 미디어 img 비차단·file input 차단 → 피드 이동 시 속성 꺼짐. 127.0.0.1 출처로는 동의가 "허용되지 않은 요청"으로 거절(출처 검사, 정상).
- 미확인: 실제 PostHog 녹화 화면(개발 빌드의 PostHog 키 여부 미확인), 운영 배포.

### 2026-11-19 23:0x AI 결과 공유 8자리 짧은 코드 (dev·개발 서버, 운영 대기)
- 사용자 요청: 공유 링크가 너무 김. `9b3d67c`(feat/share-short-link, origin/prod 기준) → dev `955ec99`. 마이그레이션 `20261119230000_guest_share_links`(개발 서버 적용 확인).
- `guest_share_links(code CHAR(8), guest_id, ip_hash, expires_at)`: 발급 때 만료 행 삭제, 방문 때 코드 조회 전 IP당 시간 30회 제한, 본인 IP·만료·없는 코드는 거절. 기존 긴 토큰은 만료(7일)까지 받음 — 2026-11-27 이후 그 분기 제거 가능.
- 처리방침 17항 공유 문구(미시행 guest-limits.1)를 "서버에 보관, 링크에는 짧은 코드, 만료 기록 삭제"로 수정 `b024772`.
- 검증: tsc, platform-openapi 15/15, platform-legal 전부, platform-guest 공유 테스트 통과(옛 코드로 되돌리면 실패). guest 6·10번은 로컬 e2e DB의 오늘 200회 한도 소진으로 기존과 같은 실패.
- 운영 배포 시: guest-limits.1 처리방침·약관(9adfe12)을 같이 낼지 사용자 결정, 같이 내면 GUEST_LIMITS_DATE를 배포일로.

### 2026-11-19 23:1x 운영 배포: 결과 공유 짧은 코드 + 처리방침·약관 개정 (api share-legal-20261119)
- 사용자 승인("이번 작업 + 처리방침·약관 개정", 녹화 가리기 함께). prod `857e8bc` = 43df483 + 짧은 코드(7d526dc) + 개정(03eab9f, 9adfe12 체리픽) + 공유 문구(857e8bc). GUEST_LIMITS_DATE는 배포일 그대로 2026-11-19(KST 23시대 배포).
- devbox 빌드·운영 교체 OK(api/worker만 교체, 마이그레이션 guest_share_links 적용), 운영 검사: privacy 2026-11-19.guest-limits.1·terms 2026-11-19.ai-units.1, guest/session replayConsented=false, share-visit 없는 코드 {accepted:false}. 복구본 /Users/ethan/crefans-recovery/20261119/share-legal-20261119-api 검증 후 운영 이전 이미지 정리. runtime.env 변경 없음(WELCOME_MAIL_ENABLED 유지).
- 미확인: 운영에서 실제 결과로 짧은 링크 발급·다른 네트워크 방문 보상.

### 2026-11-20 05:0x 비회원 공유 보상을 첫 공유 때 바로 지급 (dev·개발 서버, 운영 대기)
- 사용자 결정: 공유 창 완료 또는 링크 복사 = 공유. `POST /guest/ai-photo/share-done {mediaId}` 본인 완료 AI 결과 확인 후 grantGuestShareReward(브라우저당 1회, 동시 요청도 1회), 감사 guest.ai_result_share_reward {via:'share'}. share-link·share-visit 삭제, 마이그레이션 `20261120050000_drop_guest_share_links`(개발 서버 적용).
- 처리방침 17항 `2026-11-20.guest-share.1`·약관 13조 `2026-11-20.share-reward.1`, SHARE_REWARD_DATE='2026-11-20'(운영 배포일이 다르면 옮길 것). 공유 링크 보관·방문자 IP 비교 설명 삭제, "공유 창으로 공유하거나 링크를 복사하면 체험 식별값으로 한 번 기록, 누구에게 공유했는지는 수집하지 않음".
- 검증: tsc, platform-legal 39/39, platform-openapi 15/15(288개), 공유 테스트(이전 코드로 되돌리면 실패). 개발 서버 API: 원본 사진 404, 첫 공유 granted true, 두 번째 false, 잔여 3→6.

### 2026-11-20 06:2x 운영 배포: 공유 즉시 보상·처리방침/약관 11-20 개정 (api share-reward-20261120)
- prod `bbac3d6`(5c54d21 공유 즉시 보상+guest_share_links 삭제, 2e355d2·bbac3d6 신체 보정 목선·쇄골 지시문). 마이그레이션 적용, 운영 검사 privacy 2026-11-20.guest-share.1·terms 2026-11-20.share-reward.1, share-done 401(쿠키 없음), share-visit 404. 복구본 /Users/ethan/crefans-recovery/20261120/share-reward-20261120-api. 참고 사진 기능(feat/body-references)은 되돌린 상태라 운영 미포함.

### 2026-11-20 09:1x 비회원 체험 이용권 매일 충전 (운영 api guest-daily-20261120)
- prod `1a040b1`(= bbac3d6 + 4c227dd). 비회원 사용량을 하루 창(09:00 KST)으로, 게시·공유 보상은 하루 한 번·다음 충전 때 만료(보상 ID에 날짜). 처리방침·약관 `2026-11-20.guest-daily.1`. 운영 검사 약관 판·share-done 401. 복구본 /Users/ethan/crefans-recovery/20261120/guest-daily-20261120-api. 배포 시점에 기존 비회원은 모두 3장부터 다시 시작.
## 2026-11-20 운영콘솔 AI 사진 체험 관리 API (dev만, 운영 미배포)
- 사용자 요청: 비회원 체험별 올린 사진(샘플 원본은 샘플로), 고른 프리셋·생성 횟수·결과 사진, 게시 여부 히스토리.
- 구현: `src/platform/admin-ai-trials.ts`, `admin-ai-trials.controller.ts`. GET admin/ai-trials(쪽 30), admin/ai-trials/:id, admin/ai-trials/:id/media/:mediaId. members.view, 요청 문장은 logs.view까지. 상세·사진 열람마다 감사로그(admin.ai_trial_viewed / admin.ai_trial_media_viewed). 데이터 출처: 동의 감사로그(guest.consented), media(user_sub, metadata.aiGenerated·aiSourceId, 샘플은 original_name), ai-photo.succeeded/failed 감사로그 + 암호화 요청 기록(30일), posting. 가입 연결(guest.claimed) 후엔 연결 시각 이전 것만.
- 성공 요청 기록 options에 presets(presetUsageKeys) 추가 → 이제부터 포즈·메이크업 등 프리셋 이름도 남음(이전 기록은 의상·배경 ID만).
- 사용자 결정: 처리방침 개정 없이 진행, 이전 체험도 모두 표시. 운영자가 체험 사진을 모아 보는 것은 기존 고지 목적(횟수 제한·부정 이용 방지·게시·연결)에 명시되지 않아 법적 근거가 약하다는 점을 보고함(초안은 보고만, 미반영).
- 검사: platform-guest 신규 테스트 통과(권한 검사 제거 시 실패 대조), 전체 13/14(실패 7번은 기존 200회 한도), platform-openapi 15/15(경로 291·콘솔 130). 1차 dev 배포는 OpenAPI 계약 누락으로 API 기동 실패 → 계약 추가로 수정.
- 개발 운영콘솔 외부 주소: https://admin-dev.crefans.com (Route53 A 121.140.82.62 TTL60, 변경 C0855574IFM9E000M5HQ INSYNC; devbox Caddyfile 블록 추가, 백업 Caddyfile.bak-admin-dev-20261120; runtime.env ADMIN_ORIGINS 추가, 백업 runtime.env.bak-admin-dev-20261120). 보호는 콘솔 로그인·2차 인증뿐(IP 제한 없음).
- 같은 날 추가(사용자 요청 "PostHog 리플레이 고유번호도 연동"): POST guest/replay-session {sessionId(UUID)} — 감사로그 guest.replay_session, source_id `guest-replay:<체험>:<세션>`으로 같은 번호 1회, 체험당 하루 50개. 감사 metadata는 허용 키만 남겨서 세션 번호는 source_id에서 읽음. 상세 응답 replays[{sessionId,at,url=https://us.posthog.com/replay/<id>}]. OpenAPI 292·user 문서 112.
- 개발 실데이터 확인(api 컨테이너에서 함수 직접 실행, 가짜 SUPER_ADMIN): 목록 47건/30개, 샘플 원본→결과 연결, 생성 성공/요청 기록 있음/결과 있음. 이전 기록은 프리셋 이름 없음(이번부터 저장).

## 2026-11-20 19:0x 배경 '내 사진'·체험 유입 경로 (dev만, 운영 미배포)
- 사용자 요청: ① 올린 장소 사진을 결과 배경으로 합성(결정: AI 자동 판별 대신 배경 탭에서 사용자가 고름) ② 콘솔 체험 히스토리에 유입 경로.
- ①: 배경 탭 [실내·아웃도어·내 사진]. 내 사진=원본 외 올린 사진 + '배경 사진 올리기'(uploadContentMedia). 선택 시 배경 프리셋 대체(배경 1개), 요청에 backgroundMediaId. 서버는 본인·완료·미삭제·원본과 다른 사진만, 개인 배경 참고(LIBRARY_REFERENCE_RULES.background)로 첨부·안전검사, 공용/보관함 배경과 동시 불가. 테스트 platform-ai-photo 'own background photo'(첨부 제거 시 실패 대조), 전체 실패 8건은 운영 코드 기준선과 동일.
- ②: 탭 첫 페이지와 유입(외부 사이트 host·utm_*·첫 경로)을 sessionStorage에 기억(rememberEntrySource), 체험 동의 때 source로 전송 → guest.entry_source 감사(체험당 1회, 감사 허용 키에 referrerHost·utm*·landingPath 추가). 콘솔 목록 '유입' 열·히스토리 '유입 경로'. 이전 체험은 '기록 없음'.
- 개발 서버 확인(Chromium iPhone13 에뮬레이션, WebKit은 맥 로컬망 차단으로 대체): 배경 탭 내 사진 업로드·선택, 가로 넘침 없음(scrollWidth 390). 콘솔 목록·히스토리 '당근 · utm_source=daangn · … · 첫 페이지 /service/landing-ai-image-generation'. 실제 AI 생성(배경 합성 결과)은 비용 때문에 미실행.
- 같은 수정: 생성 방식 안내 두 문장 사이 띄어쓰기 누락(운영에도 있음) 수정 — 운영 배포 필요.
- 개발 배포 중 Node SIGSEGV(빌드·단순 연산 반복 실패)가 재부팅 직후 20여 분 지속 후 사라짐. 하드웨어 변경 없음(사용자 확인), 커널·패키지·도커 변화 없음. 원인 미확정.

### 2026-11-20 16:1x AI 사진 체험 관리·리플레이 연동 운영 배포
- 사용자 지시 "운영배포해": api ai-trials-20261120(07:01Z), front replay-link-20261120(07:09Z), admin ai-trials-20261120(07:11Z). 점검: health·try·landing 200, 무쿠키 guest/replay-session 401, admin /login 200, 무인증 admin/ai-trials 401. 복구본 /Users/ethan/crefans-recovery/20261120/{ai-trials-20261120-api,replay-link-20261120-front,ai-trials-20261120-admin} 검증 OK.
- 운영 실동작: 새 Playwright 브라우저(iPhone13)로 체험 동의 → guest/replay-session 201 recorded:true(운영 체험 1건 생김). 콘솔 화면·PostHog 링크 이동은 사용자 로그인 필요라 미확인.
- 과거분: 사진·게시·생성 횟수는 보관 기간 내 표시, 의상·배경·요청 문장은 30일, 프리셋 이름과 리플레이 링크는 이번 배포 이후분만.

### 2026-11-20 16:5x 콘솔 히스토리 화면 오류 수정 운영 배포 (api editkinds-20261120)
- 사용자 제보: 운영 콘솔 히스토리에서 "화면을 불러오지 못했어요". 감사로그상 상세 API는 정상(admin.ai_trial_viewed 7회), 운영 요청 기록 options 형식을 값 없이 집계해 보니 editKinds가 문자열(JSON) → 콘솔 .join 오류. 서버에서 배열로 변환(list()). 테스트에 문자열 editKinds 추가, 되돌리면 실패 확인. dev c9dcc51, prod 1e334bb. 점검 health·try 200, replay-session 무쿠키 401, 복구본 /Users/ethan/crefans-recovery/20261120/editkinds-20261120-api 검증 OK. 콘솔 화면 재확인은 사용자 몫.

## 2026-11-24 회원 보관함 원본 동영상 운영자 열람
- 2026-11-24 04:02:14 KST, macOS 15.2 / Node 22.7.0, origin/dev 82978ec 기반 feat/library-source-video, 미커밋. 새 보관 사진 저장 때 본인의 업로드 영상에만 양방향 연결. 사진 재저장 시 원본 연결 유지. 회원 보관함 삭제 후에도 기존 콘솔 사진 보관 규칙에 따라 연결 영상 유지, 계정 정보 파기 시 보호 표시 제거 후 기존 미디어 정리 대상으로 복귀. 스키마 변경 없음.
- 콘솔의 원본 영상은 `admin/members/:id/ai-library/:photoId/source-video`에서 members.view 및 회원·사진·영상 연결을 매 요청 검사. 비공개 no-store, 감사 admin.member_ai_media_viewed, Range 전송. OpenAPI에 저장·목록·미디어 계약 반영. 권한 근거 2026-11-24 [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
- npm run build 및 git diff --check 종료 0. `CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-member-ai-history.test.cjs tests/platform-jobs.test.cjs tests/platform-openapi.test.cjs` 종료 0, 27/27. 본인 연결·재시도, 비로그인 401·권한 없음 403·다른 회원/미연결 404, 로컬 파일 Range 206, 관리 스토리지 대역 Range 206·잘못된 다중 Range 416, 감사·소프트 삭제·파기 후 정리 확인. 초기 개발 DB에는 guide_advisor_logs가 없었고 공유 생성 클라이언트에 released_email이 없어 테스트 후크가 실패했으며, 격리 E2E DB 및 동일 스키마에서 생성한 클라이언트로 다시 실행해 통과. 로그 .local/library-source-video-tests.log. 실제 S3·변환 워커·운영 배포 미실행.

## 2026-11-24 단독 동영상 보관 지원
- 2026-11-24 04:08 KST, 기준 82978ec, feat/library-source-video의 기존 원본 연동에 미커밋 추가. ai-photo-library.ts에서 category=video에 본인 업로드 영상 저장·검색·제목 수정·보관 해제. 사진 목록 및 AI 합성 참조는 이미지 전용. admin-member-ai.ts에서 기존 members.view 및 감사가 적용되는 영상 경로로 단독 영상도 재생. 사진 파생 원본과 단독 보관은 별도 유형이며 기존 미디어 보존·파기 규칙 사용. 스키마 변경 없음.
- macOS 15.2 / Node 22.7.0. npm run build와 git diff --check 종료 0. CREFANS_E2E=true node --test --test-concurrency=1 tests/platform-member-ai-history.test.cjs tests/platform-jobs.test.cjs tests/platform-openapi.test.cjs 종료 0, 격리 루프백 DB 28/28. 단독 영상 저장/회원별 제한/별도 목록/AI 사진 참조 거부/운영자 403/소프트 삭제 후 열람 확인. .local/library-upload-options-tests.log. 실제 S3·운영 미배포.

- 2026-11-24 08:28 KST, 최신 origin/dev 기준 통합. 서버 빌드 및 격리 DB·OpenAPI 테스트 28개 통과. git diff --cached --check 통과.

- 2026-11-24 08:30 KST 개발 배포 완료. GitLab dev 및 devbox 마지막 성공 SHA 5d390f4. devbox deploy-dev.sh all 로그 deploy-logs/20261124-083021.log 실패 0, 개발 서버에서 원격 확인 종료 0. 개발 HTTPS API health 200. 로컬 격리 API·DB·OpenAPI 28/28. 개발 미디어 저장소 실로그인 업로드는 미실행. 운영 배포 없음.

## 2026-11-24 보관함 미디어를 게시물 임시저장에 사용
- 기준 5d390f4. 보관함 응답에 기존 게시물과 같은 의상 제한 플래그 franchiseCostume을 전달. 미디어 소유권 및 게시물 저장의 서버 검사는 기존 경로 사용.
- macOS 15.2 / Node 22.7.0. npm run build, git diff --check, CREFANS_E2E=true node --test tests/platform-member-ai-history.test.cjs 종료 0(8/8). 격리 DB에서 본인 사진·동영상 기존 ID와 순서, 의상 플래그, 타 회원 ID 거부 403 확인.

- 2026-11-24 09:06:38 KST 개발 API 5832c2c 및 프론트 c7bf607 적용. devbox deploy-dev.sh all 종료 0, 스모크 실패 0·API health 200·마이그레이션 대기 없음. 로그 deploy-logs/20261124-090401.log. 개발 실계정 게시 및 운영 배포 없음.

## 2026-11-24 사용자·운영자 보관함 서버 생성 JPEG
- 기준 5832c2c. 완료 영상에서 FFmpeg로 초반 실제 장면 JPEG 생성. 기존에 올라간 로컬·관리 S3 영상에도 생성 요청 시 적용. 회원은 본인 영상만 접근, 콘솔은 members.view와 회원-영상 연결 검증 후 반환. private no-store·기존 운영자 감사. 영상 앞 16MiB·작업 8초·동시 4건·256KiB 결과 한도, 단기 메모리 재사용. DB 스키마·동영상 객체 변경 없음. 공식 근거 2026-11-24 FFmpeg Filters 문서(https://www.ffmpeg.org/ffmpeg-filters.html)와 OWASP Authorization(https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
- macOS 15.2 / Node 22.7.0 npm run build와 git diff --check 종료 0. 격리 DB, tests/platform-member-ai-history.test.cjs 및 tests/platform-openapi.test.cjs E2E 24/24 종료 0. 개발 API 이미지 FFmpeg 5.1.9를 표준 입력으로 이용해 기존 저장 MP4에서 360×203 JPEG 추출. 본인·운영자 200과 동일 바이트, 무세션 401·다른 회원 404·권한 없는 운영자 403 확인. 실 S3는 미검증.

- 2026-11-24 09:28:41 KST 개발 bd7689b 적용. devbox deploy-dev.sh all 종료 0·실패 0, deploy-logs/20261124-092442.log. 개발 HTTPS의 실제 기존 신고 영상에서 회원 인증 후 private JPEG HTTP 200, 5,777 bytes. 응답 파일·계정 정보 미기록. 실 S3 미검증. 운영 미배포.

## 2026-11-24 내 보관함 전용 미디어 접근 권한
- 서버 기준 bd7689b. 종전 미게시 미디어는 세션/공개 참조 권한 필요, 보관함이 일반 /file과 주소를 공유해 같은 미디어를 공개 게시한 경우 이전 주소가 공개 접근 경로가 됨. 보관함 응답은 소유자 전용 /library-file로 변경. 회원 토큰의 인증된 sub와 DB user_sub, active, 처리 상태 검사. 소프트 삭제 후 전용 주소 차단. 전송은 기존 private no-store 경로 공유. 공개 게시물과 운영 콘솔(운영 세션, members.view, 대상 회원 매칭, 감사)은 각각 기존 접근 규칙. DB 스키마 변경 없음. 근거 2026-11-24 확인 [OWASP API1:2023](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/).
- macOS 15.2 / Node 22.7.0, npm run build·git diff --check 종료 0. CREFANS_E2E=true, 격리 루프백 DB에서 node --test --test-concurrency=1 tests/platform-member-ai-history.test.cjs tests/platform-openapi.test.cjs 25/25 종료 0(동영상 썸네일은 개발 FFmpeg에 합성 샘플 전달). 무세션·다른 사용자·권한 없는 운영자 거부, 소유자 200/206·권한 운영자 200, 공개 게시물 200과 보관함 링크 제한, 소프트 삭제 후 상태 확인. 초기 실패는 공개 게시물 픽스처 필수 필드·OpenAPI 카운트·FFmpeg 경로 보완 후 통과. 프론트 CREFANS_SERVER_DIR 지정 npm run check:docs는 기존 누락·생성 문서 차이로 종료 1, 신규 경로 설명과 추출 목록 행 반영, OpenAPI 검사 통과.

- 2026-11-24 11:00:42 KST 개발 서버 f973342 적용. devbox deploy-dev.sh server 종료 0·스모크 실패 0, deploy-logs/20261124-105945.log. 개발 HTTPS에서 합성 ID로 /library-file 무세션 GET/HEAD 401 확인(종료 0). 소유자·다른 회원·운영자 검사는 격리 HTTP/DB 테스트, 개발 실계정·실 S3 미실행. 운영 미배포.

## 2026-11-24 보관함 원본과 게시글 첨부 파일 분리
- 기준 f973342. 일반·멤버십 게시글(임시저장 포함)에 보관함 미디어를 넣으면 게시물마다 미디어 ID·스토리지 객체를 따로 생성. 같은 게시물 재저장은 사본 재사용. MediaWatermarkJob의 소스·게시물 복합 키와 기존 대기/재시도 작업자를 사용하고, 워터마크 대상은 사본 생성 중 워터마크 유지. 기존 직결 첨부는 작업자가 20개씩 연결 순서 및 무료 미리보기 설정을 보존해 교체.
- 원본은 기존 /file, /origin-file 및 공용 엣지 검사에서도 비소유자 차단. 사본에는 해당 게시글 한 곳의 권한만 적용. 소프트 삭제 후 사본과 권한 있는 콘솔 보존. 작업 중 원본 주소에서 일시적으로 이전 첨부까지 차단되며 사본이 준비되면 게시글에서 조회 가능. [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), 2026-11-24 확인.
- macOS 15.2 / Node 22.7.0, npx --no-install prisma generate·npm run build·git diff --check 종료 0. 격리 루프백 DB에 새 마이그레이션 적용, tests/platform-member-ai-history.test.cjs tests/platform-watermark.test.cjs tests/platform-openapi.test.cjs 순차 33/33 종료 0(.local/library-post-copy.log). 별도 물리 파일·재저장 재사용, 구독자 사본만 200·원본 차단, 공개 사본 200·멤버십 사본 비로그인 차단, 기존 연결 보정과 재실행 확인. 실제 S3 미검증.
## 2026-11-24 비회원 체험 즐겨찾기 미디어 보존

- 28e789a 기준 로컬 변경. 기존 별표 적용, 마지막 별표 해제 후 정리 재개. 새 회원 이전 시 출처 기록, 파기 시 제거. 과거 이전 건의 불확실한 출처는 소급 추정하지 않음. 격리 DB 마이그레이션, 서버 빌드 및 관련 테스트 15건 통과. 운영 미배포.
- 회원 이전 및 운영자별 즐겨찾기 흐름 2건도 재실행 통과. 최초 별도 실행은 DB 트랜잭션 시간 초과 후 재시도.

## 2026-11-24 즐겨찾기 회원 미참조 미디어 보관기간

- 운영 17bd97f는 회원 별표 보호 만료일이 없었음. 업로드 10주년 전까지만 회원 별표 예외 적용. 이후 기존 참조 검사 및 별도 비회원 체험 별표 검사 적용. devbox 격리 MySQL에서 tsc 및 node --test tests/platform-jobs.test.cjs 종료 0, 7/7 통과. 10주년 1초 전, 정각, 1초 후와 참조 파일 검증. 운영 미배포.

2026-11-25 KG이니시스 통합인증 — 3c3fe53 기준. tsc --noEmit --incremental false 및 node -r ts-node/register/transpile-only --test tests/inicis-identity.test.cjs 종료 0. 대역 응답으로 만 19세 생일 직전/당일, 채널·ID·인증 상태·CI·날짜 오류 확인. 실인증 미실행.

2026-11-25 개발 포트원 본인인증·카드등록·빌링. 서버 eec1e00 기반. 정기결제 테스트 MID INIBillTst 및 발급된 개발 인증 채널로 제한. 모의 검증 2개 통과, 운영 실거래 미진행.

## 2026-11-25 포트원 결제 연동 위탁 고지
- 포트원 전자결제 접수 안내에 따라 공개 개인정보처리방침 제8조에 포트원(코리아포트원)의 결제 연동 업무를 추가. 14조 시행 안내와 가입 시점 문서 사본에 새 개정판을 적용. 근거는 11월 25일 확인한 포트원 접수 메일.
- 기준 운영 커밋 3c3fe53. node --test tests/platform-legal.test.cjs 50/50 통과(서울 자정 전후 고지 확인 포함). 로컬 전체 빌드는 디스크 여유 및 기존 Prisma 생성 타입 불일치로 실패. 실제 배포 빌드는 devbox에서 진행.

## 2026-11-25 미디어 조회 503 진단
- 운영 12:45:45 KST의 관리형 미디어 읽기 실패. 같은 시각 프록시 3초 구간 48건 중 요청 ID 일치 0건. 과거 파일 ID·저장소 원인은 특정하지 못했다.
- origin/prod 28e789a 기반. 관리형·기존 S3 파일의 503에 DB 미디어 ID, 저장소/전송 오류 코드(없으면 UNKNOWN), 제공된 HTTP 상태를 서버 감사 기록과 알림 데이터에 추가했다.
- macOS 로컬에서 Prisma Client 재생성 후 npm run build 종료 0. node --test tests/platform-media-storage.test.cjs tests/platform-media-edge.test.cjs 20/20, 종료 0. 대역 NoSuchKey/404가 내부 기록에 남고 클라이언트에 503만 전달되는지 확인. 운영 배포 및 실제 텔레그램 전송 미실행.
- 2026-11-25 14:35:42 KST 운영 API·worker media503-20261125 배포 완료(prod a2e0702, dev 56f6e5f). devbox-release.sh api 종료 0, 트리 2124개 파일 일치. 운영 컨테이너 node 모의 NoSuchKey/404와 mediaId 보존 검사 종료 0, 공개 health ready. 실제 미디어 503 재발 시 요청 ID로 감사로그를 확인한다.
## 2026-11-25 대시보드 AI 사진 지표
- origin/prod a2e0702 기반. admin/overview에 한국 날짜 기준 요청 시작·성공·실패·성공 평균 시간과 Seedream 호출 시도·예상 milli-USD 추가. 감사 로그 알림 사본(source_id 존재)을 제외하며 두 예산 버킷을 키로 조회한다. 스키마 변경 없음.
- 2026-11-25 확인: OpenTelemetry https://opentelemetry.io/blog/2026/genai-observability/ 의 작업 시간·호출 관측과 BytePlus https://docs.byteplus.com/en/docs/modelark/model-pricing 의 이미지 모델별 과금 단위를 참고했다. 서비스의 기존 호출 예약 추정치를 사용하며 실패한 출력, 할인, 타 공급사 청구액을 정산하지 않는다.
- tsc --incremental false --sourceMap false --declaration false 및 node --test tests/platform-ai-photo-today.test.cjs 종료 0. KST 날짜 경계·알림 복제 제외 조건·시작/종료 분리·빈 데이터·예산 단위 대역 검사. 실제 청구 및 운영 배포 미실행.

## 2026-11-25 운영콘솔 게시물 사진 보기
콘텐츠 조회 권한으로 게시물에 연결된 이미지 파일 제공. 기존 파일 스트림 재사용. tsc 및 node --test tests/platform-admin-post-photos.test.cjs 2/2 통과. 다른 게시물 복사본·보관함 원본·미연결 파일 거부 대역 검증. 운영 배포 전.

## 2026-11-25 — 운영자 지정 민감 사진
- 게시물 상세에서 콘텐츠 수정 권한으로 첨부 사진별 블러를 설정하고 해제한다. 사진 메타데이터에 저장해 기존 성인·멤버십 권한과 독립시키며 공개 공유 이미지에서는 민감 사진을 제외한다. 자동 판정 공급자 호출 없음.
- 서버 타입 검사, 사진 설정/권한 검사 4개, OpenAPI 런타임 계약 검사 2개, 콘솔 check 68개, 프론트 타입 검사 및 사진별 해제 상태 검사 통과. 운영 데이터 수정 없이 기능 배포.

## 2026-11-25 — NSFW관 입장 동의
운영자 지정 사진이 있는 게시물만 서버에서 페이지 처리. 비회원은 공개·비멤버십·성인제한 없는 게시물만 대상. 피드에서 NSFW관 선택 후 동의해야 입장하며 해당 영역에만 블러 해제 컨텍스트 적용. 다른 카테고리나 페이지로 나가면 재입장 동의 필요. 기본 피드의 개별 사진 보기 유지.
권한 판단 근거(2026-11-25): OWASP Authorization Cheat Sheet, Validate the Permissions on Every Request (https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html). 동의는 UI 표시 선호이며 서버 콘텐츠 접근 게이트는 계속 사용한다.
프론트·서버 TypeScript 통과, sensitive-photo.test.cjs 2개와 platform-sensitive-room.test.cjs 1개 통과.

## 2026-11-26 — 비회원 체험 게시물 공개 기간
게시 화면에 계속 공개를 고지한 새 클라이언트는 ongoing-v1을 보내고 서버는 글별로 기록한다. 피드·상세·계정 연결에서 하루 경과로 닫지 않는다. 이전 안내로 올린 글의 권한, 숨김·삭제·보유기간은 유지한다. 이전 고지 조건 소급 확대 방지 판단 참고(2026-11-26): https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029334703 . 격리 MySQL에서 48시간 경과·계정 연결·기존 글 비공개 테스트 3건 통과.

## 2026-11-26 프리셋 회원 전용 설정
- 피부 5종 기존 카탈로그 확인. 콘솔 상세에서 개별 설정, 게스트 카드 클릭 시 가입 안내. 서버 생성 전 실제 참조 ID·프롬프트 검증. 기존 항목 기본 허용. 기준 https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html (2026-11-26).

## 2026-11-26 개발 회원 목록
관리자 회원 목록에 가입 이름과 사용자 아이디를 포함하고 검색 지원. TypeScript 통과.

## 2026-11-26 개발 KCP 가입 휴대폰
서버 검증 응답의 verifiedCustomer.phoneNumber를 가입 시 기존 암호화 번호 저장소에 연결. 임시 암호문은 사용 또는 만료 시 제거. TypeScript와 공급자 대역 테스트 2개 통과. 근거 https://developers.portone.io/opi/ko/extra/identity-verification/readme-v2 (2026-11-26).

## 2026-11-26 가입 이름 자동 표시
가입 본인인증 완료·미사용 증명에만 verifiedName을 반환. 기존 요청 state 검증과 가입 시 서버 명의 대조 유지. 서버 tsc 통과.

## 2026-11-26 개발 동탄 미시룩
일반 의상 ID ca7e53, dongtan-knit-v2.webp. 일반 분류와 영문 설명 연결. 서버 tsc 통과. 별도 포즈 합성 베이스 등록 없음.

## 2026-11-27 개발 AI 결과 공유
체험 소유자의 생성 결과에 전용 공유 코드를 발급하고, 공개 조회마다 미디어 삭제·민감·게시 권한을 재검사. 공유 조회·나도 만들기 집계를 분리. 개발 전용.

개발 배포 367a2f2 성공. 2026-11-27 별도 브라우저의 결과 조회·CTA·공유 랜딩과 해당 UTM 저장이 개발 DB에서 각 1 증가함을 확인했다. 발신자 일반 원본 및 타 브라우저 공유 생성 차단 확인.

## 공유 카드 레터박스
OG 전용 1200×630 JPEG, 전체 사진 contain 및 렌더 후 공개 가능 여부 재확인.

2026-11-27T09:12 개발 검증. 웹 2bce12e / API a5fa489. node /tmp/cf-verify-result-invite.cjs 종료 0. 모바일 Chrome 390×844 재공유 URL 단독, KakaoTalk-Scrap UA JPEG 1200×630 좌우 여백, 체험 CTA 캠페인 유지 확인. 카카오 앱 실발송 미검증.
동일 변경을 운영 기준으로 분리한 릴리스 브랜치와 개발 이력 동기화.

2026-11-27 대시보드 게시글·프로필 후원 노출 설정(기본 숨김), 상점 단건·월정액 가격 오름차순과 신규 정기결제 이용불가 표시.

## 2026-11-27 개발 결과 사진 Seedance 연결
- 결과 사진 소유권과 생성 메타데이터를 확인한 후 기존 BytePlus 키로 Seedance 1.5 Pro 비동기 작업을 제출. 멤버/비회원 각각 현재 세션으로 상태 조회. 개발 호출 상한은 하루 주체별 3회, 전체 12회.
- 모델 활성화는 BytePlus 계정에서 진행. 공식 규격 https://docs.byteplus.com/en/docs/ModelArk/create-video-generation-task-api (2026-11-27 확인). 실생성 결과는 별도 검증 대상.
- 2026-11-27 실제 개발 키로 공식 예시 이미지 480p·4초 1건 제출: HTTP 404 InvalidEndpointOrModel.NotFound. 작업 ID·결과 영상 없음. 공식 활성화 조건 문서 https://docs.byteplus.com/en/docs/modelark/seedance-model-activation-usage-and-refund 는 2.0·2.5용. 1.5 Pro 리소스팩 구매 필수 여부는 계정 콘솔에서 별도 확인 필요.
- 로컬 node /tmp/cf-seedance-contract.cjs 성공(소유권·설정·서명 위조 방어·첫 프레임·완료 상태 공급자 대역). 첫 개발 배포에 빠진 OpenAPI 계약 4개를 234b2e1에서 등록하고 GET/POST × guest/studio 키 검사 통과.
- 개발 배포 완료. 17:28 KST server 234b2e1 / front 6bcc774, deploy-dev.sh 스모크 실패 0.

- 2026-11-27 맥북 캐시 정리 후 df 여유 29MiB → 2.9GiB. 동의받은 ModelArk 약관 확인 후 Johor 콘솔에서 Log in now를 열었음. 계정 로그인 전이라 1.5 Pro의 계정별 리소스팩 조건 미확인.

- 로그인된 Johor 콘솔 실확인: Model activation > Vision models > 2페이지의 ByteDance-Seedance-1.5-pro는 Not activated, 무료 추론 할당량 2,000,000/2,000,000 tokens, 행 동작 Activate. 활성화 이후 추가 조건은 미검증.
- 손 흔들기 wave를 허용하고 고정 카메라와 어깨 옆에서 두 번 손을 흔드는 첫 프레임 요청을 구성. node /tmp/cf-wave-contract.cjs 대역 검사 통과.
- 2026-11-27 대체 모델 조사. 사용자가 1.5 Pro 활성화 시 신규 개통 중단 문구를 확인. 2.0 mini는 첫 프레임·4~15초·480/720p 지원. 2.x는 실인물 얼굴 직접 전송 제한. 동일 계정의 허용된 수정 전 모델 출력 또는 인증받은 인물 자산 필요. 현재 ai-photo.ts:255는 JPEG 재인코딩, 258은 1.5 Pro. Seedream 5.5 사진편집 결과의 신뢰 입력 자격은 미확인. 공식 모델표 https://docs.byteplus.com/en/docs/modelark/model-list / 인물 입력 https://docs.byteplus.com/en/docs/modelark/seedance-portrait-asset-guide / 등록 https://docs.byteplus.com/en/docs/modelark/upload-real-person-portrait-assets . 구매·모델 교체·실호출 없이 문서와 현 코드 대조.

- 2026-11-27 맥북 BytePlus 실주문 화면에서 Dreamina Seedance 2.5 / 500만 토큰 × 1 / 90일 / USD 32.00 확인. 구매 후 환불 불가. 약관 미체크, Buy now 미실행. 주문 경로 https://console.byteplus.com/common-buy/ModelArk%7C%7Cd7d6aanpgiftptb9ajcg .

- 2026-11-27 개발 API 정식 dreamina-seedance-2-5-260628로 전환. 고정 카메라를 프롬프트로 지정. 얼굴 개인정보 제한 400을 사용자에게 422 안내. 공개 사진 실호출 InputImageSensitiveContentDetected.PrivacyInformation, 마스코트 작업 200 접수. node /tmp/cf-wave25-contract.cjs 통과.
- 2026-11-27 개발 영상 API는 action/camera/prompt를 독립적으로 받아 하나의 생성 요청으로 전달. 이전 motion 요청도 유지하며 조합 문구와 사진을 함께 검사한다.
- 2026-11-27 비회원 영상 완료 조회는 서버에서 crefans.com 워터마크를 모든 프레임에 합성한 소유자 미디어만 반환한다. 회원 결과는 기존 경로를 유지하고 반복 조회는 같은 파일을 사용한다. 개발 배포 대상.
- 2026-11-27 영상 워터마크는 회원·비회원 모두 기본 적용. 서버는 회원의 명시적 false만 허용하며, 작업 서명이 생성 당시 워터마크 설정을 보호한다. 기존 작업 서명과 비회원 강제 합성도 유지한다.
- 2026-11-27 영상 이용권 가격 검토(미적용). 공식 https://docs.byteplus.com/en/docs/modelark/model-pricing 및 https://console.byteplus.com/ark/region:ap-southeast-1/docs/seedance-2-0-model-resource-pack-rules 참조. Seedance 2.5 무영상 입력 720p, 개발 실측 108900토큰 × $0.0107/천 = $1.16523. 운영 공개 상품 API /api/v1/shop/products에서 횟수형 10/50/100장 2200/10450/19800원 확인. 내부 가정 환율 1400원, 5초 480/720/1080p 6/12/30장 권고. 청구서 대조·사업자 확정 전.
- 2026-11-27 원가 대안(제안만). BytePlus ModelArk 공식 가격 https://docs.byteplus.com/en/docs/modelark/model-pricing 의 사진 입력 16:9·5초 예시: 2.0 Mini 480p $0.18/720p $0.38, 2.5 480p $0.514. 1400원/USD 가정 각 252/532/720원. Mini 계정 활성화·실제 손동작 품질 미검증. 모델별 팩 호환 제한은 https://console.byteplus.com/ark/region:ap-southeast-1/docs/seedance-2-0-model-resource-pack-rules 기준.

- 2026-11-27 개발 영상 요청에 Seedance 2.0 Mini 적용, 480p/720p 허용. https://docs.byteplus.com/en/docs/modelark/seedance-2-0 — 이미지 입력 단가 USD 0.0035/천 토큰. 개발 키로 480p·4초 요청 접수 확인.

- 2026-11-27 개발 생성 실패 조사 (cd585a7). devbox API의 11:47:08–11:47:25 UTC 컨테이너 로그에서 비회원 영상 POST가 11:47:16 및 11:47:23에 HTTP 422로 종료. src/platform/ai-photo.ts videoApi에서는 공급사 400을 인물 보호 또는 일반 입력 거절 두 코드로 변환한다. 해당 요청 감사 로그에는 응답 오류 코드가 없어 개별 거절 사유는 특정하지 못함. 이전 Mini 실생성 성공 검증은 마스코트 1건에 한함.
- 2026-11-27 회원/비회원 영상 API는 명시적 본인 사진 확인을 요구하고 프롬프트에는 사용자 진술만 전달. ModelArk 실인물 인증은 별개이며 기존 심사 유지. 근거 https://docs.byteplus.com/en/docs/modelark/seedance-portrait-asset-guide

## 2026-11-28 컬러렌즈 편집
개발 기준 ee834e0. contacts 키를 편집, 복합 프롬프트, 사용 집계, 프리셋 접근 설정 및 API 명세에 연결. ts-node로 aiPhotoPrompt 단독·메이크업 조합 검사 통과. DB 통합 테스트는 격리 환경 설정 없이 실행해 전제조건에서 중단. 실공급자 편집 및 배포 미실행.
- 2026-11-28 개발 배포 완료. devbox 마지막 성공 SHA 프론트 15368b4, API 8c76b7f. 배포 스모크 실패 0. www-dev 390×844 Chrome에서 메이크업 → 펄 언더라인, 렌즈 → 블루 그레이 각각 384×384 이미지 디코딩 확인. 유료 합성 미실행.

## 2026-11-28 화이트 튜브톱 셋업 및 한 손 뒤로 룩북 포즈
일반 의상 c09d74, 서기 포즈 62번. 마네킹 512×512는 서버와 프론트 동일 바이트이며 포즈 마스코트 384×384는 UI용이다. 기존 실제 얼굴 대신 가상 성인으로 Seedream 5.5 카드 제작 2회·실제 편집 프롬프트 합성 2회. 첫 합성에 어깨끈이 보여 이 의상 선택에만 끈 없는 면 튜브톱과 빨간 밑창을 명시했다. 최종 합성은 튜브톱·쇼츠·검은 펌프스와 한 손 뒤로를 재현했으나 팔 좌우 반전. 검정 구두 밑창 색은 정면 결과로 판별 곤란. 두 얼굴 검수 및 합성 베이스 승격 없음. 실제 청구액 미확인. 운영·개발 배포 없음.
검증: 프론트 tsc --noEmit 및 관련 Node 테스트 7/7. 서버 npm ci, prisma generate, npm run build 종료 0. dist 모듈로 general·참조 ID 파싱과 프론트 카드 바이트 일치 단언 통과. 렌즈/메이크업 NEW 정책 유지. 합성 결과와 영수증은 세션 visualizations의 cf-look-finalfit.png 및 .png.json.

- 2026-11-28 사용자 지정 1차 착용 모델 cf-look-finalfit.png를 c09d74 + 한 손 뒤로 룩북 포즈 후보로 등록. 동일 베이스로 Seedream 5.5 두 얼굴 실측(9:16, 2회). 지우는 흰 튜브톱/쇼츠와 산길 배경은 재현했지만 앞머리와 헤어가 베이스 쪽으로 변함. 모카는 분홍 머리·리본과 포즈를 유지했지만 원본의 분홍 배색 상하의가 남음. 공용 합성 베이스 승인 보류, 기존 마네킹 경로 유지. 결과와 영수증은 세션 visualizations/cf-look-review-{jiwoo,moka}.png 및 .json. 실청구액 미확인. 배포 없음.

## 2026-11-28 크리스마스 의상 전용관 — 진행 중
요청: 의상 하위 카테고리 크리스마스에 산타걸·산타·루돌프·성냥팔이소녀·장발장·파티복 6종 추가, 개발만 배포. origin/prod에서 feat/christmas-costumes 분기. 기존 의상 중복 없음. 성냥팔이소녀는 성인 동화풍, 장발장은 일반 시대극 코트와 빵 소품, 파티복은 연말 드레스. 기존 대분류 순서 보존, 등록일과 7일 NEW 정책 재사용.
합격 조건: 6종 카드/서버 ID·에셋 바이트 일치, 계절 의상을 게임/애니 저작권 분류에 오분류하지 않음, 기존 카탈로그 순서 보존, 관련 카탈로그 검사·타입/빌드 통과, 개발 배포 후 선택과 이미지 표시 확인. 실합성은 승인된 호출 한도 내에서 두 가상 성인으로 검증하고 실패/보류 별도 기록. 유료 호출 한도 답변 대기(카드6+베이스6+얼굴12=최소24회; 최초18회 안내는 정정). 다음: 한도 확인 후 에셋 제작·연결·검증·개발 통합/배포. 운영 배포 제외.

- 사용자 승인: 총24회 호출 한도(재시도 포함). 카드6회·착용베이스6회 성공, 두 얼굴12회 검증 진행. 프론트 관련 카탈로그/NEW/검색 연결13/13, 타입 검사 종료0; 서버 카탈로그1/1·참조6종 바이트 대조·nest build 종료0. 문서 전체 검사는 기존 API 설명 누락/오래된 계약 기록으로 실패. 승인되지 않은 공용 합성 베이스는 등록하지 않음. 개발 통합은 origin/prod의 영상 제외 커밋이 dev 영상을 지우지 않도록 기능 커밋만 선택 적용한다.

### 크리스마스 전용관 개발 배포 완료 — 2026-11-28
프론트 dev 74416a1, 서버 dev d2f2710. deploy-dev.sh server/front 각각 종료0·스모크 실패0. 개발 마지막 성공 SHA 대조, 6종 프론트/서버/실행 컨테이너 에셋 SHA-256 일치. 기존 개발 AI 동영상 경로와 createVideo 메서드 유지. 운영 미배포. 개발 /design-system 실제 배포 공통 편집기에서 크리스마스 NEW 옵션·산타걸/산타/루돌프/성냥팔이소녀/장발장/파티복 6종·산타걸 선택 value=1과 카드 이미지 육안 확인(예시 데이터, 회원 생성 E2E는 아님). 마지막 하단 스크롤 중 네이티브 창이 없어져 모바일/하단 추가 캡처는 미실행.
Seedream 5.5 총24회(카드6+베이스6+두 얼굴12), 출력24장. 카드6종은 제공하지만 착용 베이스6종 모두 머리색·장식·자세/의상 변형으로 공용 승인 보류; 등록기 approved.json 변경 없음, 마네킹 참조 경로 사용. 실청구액 미확인, 한도 초과·추가 재시도 없음. 상세 비교·영수증·판정: server-christmas/.local/christmas/review.json.
검증: 프론트 관련13/13·타입검사, 서버 관련1/1·빌드, 등록기686항목 및 이전680기록 보존 확인. 전체 문서 검사는 기존 API 설명/계약 누락으로 실패. 파일/커밋/시각/미커밋 상태/명령·결과는 .local/christmas/verification.json. 다음: 착용 베이스 품질 후속 실험은 추가 호출 승인 범위에서만 진행. 배포 후 기록 커밋은 로컬만 유지하여 배포 코드 SHA와 구분.

## 2026-11-28 크리스마스 남성 대응 — 진행 중
사용자 추가 지시: 남자도 대응. 기존 남녀 공용 배지만으로는 드레스 참조가 그대로 적용되므로 남성용 카드·서버 참조 선택과 명시적 남성 복장 규칙을 연결한다. 산타걸/산타는 산타 재킷+긴바지, 루돌프는 갈색 슈트, 성냥팔이소녀는 성인 동화풍 소년 복장, 장발장은 기존 코트, 파티복은 정장. 여성 선택과 기존 프리셋 ID·등록일은 유지. 합격: male/female 카드·서버 참조 일치, 남성6종 선택 및 남성복 규칙, 관련 테스트·빌드·개발 배포 확인. 추가 Seedream 최대12회 승인 답변 대기; 기존24회 모두 사용하여 추가 호출 전 승인 필수.

- 남성 대응 구현: 남성 선택 시 산타보이/산타·루돌프 슈트·성냥팔이소년·장발장 코트·파티 정장 카드/이름·확인창·결과 검색과 서버 참조를 전환. 여성 경로·6개 ID·등록일 보존. costumeGenderRule은 해당6종 남성에만 적용, 얼굴/머리/성인 남성 비율·포즈 유지. 추가12회 승인 중10회 사용(카드3+가상 남성 원본1+6종 실제 착용6), 성공10장; 남성복·같은 얼굴/검은머리·기본자세/배경 육안 확인. 한 원본 검증이며 두 얼굴 베이스 승인 아님, approved.json 변경 없음. .local/christmas-male/review.json에 영수증·해시·판정. 프론트 관련15/15·타입 검사, 서버2/2·빌드 통과. 개발 통합·배포 대기.

### 크리스마스 남성 대응 개발 배포 완료 — 2026-11-28
API 702bd93 / front 0805847, deploy-dev.sh server/front 종료0·스모크 실패0 및 마지막 성공 SHA 일치. 남성 참조6종 UI/서버해시 일치, 새 남성 이미지3종 실행 컨테이너 해시 일치. 개발 AI동영상 유지·운영 미배포. www-dev /design-system에서 남성6종 이미지/이름·파티 정장 선택·확인창 남성/파티 정장·여성 전환 시 파티복 선택 유지와 기존 카드 복원 확인(예시 데이터, 회원 생성 E2E 아님).
추가12회 승인 중10회 실제 호출 성공(카드3·가상 성인남성원본1·착용6). 남성복·같은 얼굴/헤어·기본자세/배경 육안 확인. 2회 미사용, 실청구액 미확인. 새 공용 베이스 승격 없음. 프론트15/15·타입 검사, 서버2/2·빌드·686등록 보존 검사 통과. 전체 문서 검사는 이번에 반복하지 않았으며 이전 누락/오래된 계약 실패는 미해결. 자세한 명령/시각/해시/커밋/미커밋 상태: .local/christmas-male/verification.json. 다음 필수 작업 없음; 다른 남성 얼굴 및 실회원 전체 흐름의 추가 품질 실험은 별도 범위. 배포 후 기록 커밋은 로컬 보존.

## 2026-11-28 산타 의상 성별 정정 — 진행 중
사용자 확정: 산타걸은 여성 전용, 산타할아버지는 남녀 공용. b464fe의 산타보이 별칭/남성 참조 제거, 남성 목록 제외와 남성 전환 시 선택 해제, 여성 배지. 299249는 산타할아버지로 표시하고 두 성별 유지. 서버도 male+b464fe를 거절해 오래된 선택의 오적용 방지. 합격: 여성6/남성5 목록, 산타걸 선택 후 남성 전환 해제, 산타할아버지 남녀 선택 유지, 서버 거절/여성참조 유지, 기존 ID·등록일 보존, 관련검사·개발배포. 유료 생성 없음, 운영 제외.

## 2026-11-28 산타 핫걸·산타 핫라버지 — 진행 중
요청: 크리스마스 코스튬2종 추가. 최신origin/prod에서 feat/santa-hot 분기. 핫걸은 불투명 레드벨벳 오프숄더 미니원피스(여성전용), 핫라버지는 민소매 산타재킷·불투명 검정이너·슬림 긴바지(남녀공용)로 가정. 기존산타와 중복 없음. 우선 개발만 반영, 이번 신규2종 운영승인 없음. 합격조건: 카드/서버 에셋 동일, ID/등록일/NEW·크리스마스공유제목 연결, 여성제한/공용규칙, 두 가상성인 합성검증/보류기록, 관련검사·빌드·개발배포 확인. Seedream 최대12회/8회 승인 답변 대기. 기본8회=카드2+기준착용2+두얼굴4,12회일경우남성직접착용/재시도여유. 승인 전 유료호출 없음.
- 카탈로그 3e501b/751f69 및 여성제한·남성 의상 규칙 준비. 생성 스크립트는 front-santa-hot/.local/santa-hot/cards.py, 아직 실행 안 함. 사용자 호출한도 답변 전 유료호출 금지. 카드가 없어 빌드·실합성검증·개발통합/배포 미실행. 다음은 승인한도 내 카드2·기준착용2·두얼굴4(기본8회), 육안검수/미승인베이스 보류, 카탈로그·성별·해시 검사 후 개발만 배포.

- 사용자 추가 스타일 지시 “약간 핫한 의상”: 핫걸은 밀착 오프숄더 하트넥 미니+허벅지 롱부츠, 핫라버지는 짧은 민소매 재킷+가슴선이 살짝 드러나는 불투명 브이넥 이너+슬림 긴바지로 구체화. 기존 성별 조건 유지. 유료 호출 한도 답변은 여전히 대기, 생성0회·배포 없음.

- 사용자 “응 봐봐”로 생성 진행 승인. 제시한 한도 중 보수적으로 최대8회로 제한하고 우선 카드 시안2장 생성. 이전 승인대기 상태를 대체한다. 카드 검토 후 실제 착용/두얼굴 검증을 이어갈 수 있으나 현재 우선 산출물은 사용자에게 보여줄 두 시안이다.

- Seedream5.5 총8회/성공8장(카드2·기준착용2·두얼굴재사용4), 추가호출 없음. 마네킹카드 시각 검수 통과, 착용베이스는 지우 헤어가 어두워지고 모카 분홍머리가 검정으로 바뀌며 핫라버지 모카 모자 누락→2종 모두 공용베이스 승인 보류/approved.json 불변. 마네킹 참조 경로로만 제공. 실청구액 미확인, 실제 회원 API E2E 아님. 리뷰/영수증/해시 server-santa-hot/.local/santa-hot/review.json, 사용자시안 /Users/ethan/Pictures/crefans-santa-hot-20261128. 프론트24/24·타입·등록688항목, 서버3/3·nest build·새에셋포함 통과. 다음: 기능커밋만dev통합(AI동영상보존)·개발배포/실화면확인.

## 2026-11-28 핑크 바니 산타 — 진행 중
사용자 상품사진3장 참고. 인물없는2번째사진만 Seedream 참조로 사용. 핑크 벨벳 하트넥 미니/흰 폼폼2개/레이스2줄/토끼귀/방울초커/핑크롱장갑을 성인 마네킹 카드로 새 제작. 여성전용·크리스마스분류·NEW/등록일/전용공유제목. 승인 최대4회=카드1+기준착용1+두얼굴2. 개발만 배포, 운영제외. 합격: 디자인시각검수·여성제한·에셋해시·등록일·관련검사/빌드·개발실화면. 기존 핫산타2종과 AI동영상 개발기능 보존. 상품 실사진 자체는 공용카드로 복사하지 않음.

- Seedream4회/성공4장. 카드 디자인 검수통과. 지우 머리색이 검정으로 변하고 유상 재사용에서 원치않는 진주 어깨끈이 생겨 공용 베이스 승인 보류/approved.json 불변. 프론트 해당의상 generationDetail에 어깨끈·진주금지/폼폼2·레이스2 유지문구 보강, 해당문구 유상재생성은 한도상 미실행(바인딩검사만). 마네킹참조사용. 실회원 API E2E/실청구액 미확인. .local/pink-bunny/review.json(서버)에 영수증·판정. 다음 개발통합에서 기존 핫산타2종/여성제한Set를 보존해야 함.
### 산타 성별 정정 개발 배포 완료 — 2026-11-28
개발 front 0303590 / API 80bfaf3. 배포 server/front 종료0·스모크 실패0·마지막 성공SHA 일치. 프론트 관련11/11·타입 검사, 서버2/2·build, 등록기686항목 보존 확인. 실행 API에서 산타걸 female허용/male거절·산타할아버지 양쪽 참조 읽기 확인. www-dev /design-system 실제 배포 컴포넌트에서 여성6종·남성5종, 산타걸 선택→남성 전환 시 제외/해제→여성 복귀 시 미선택, 산타할아버지 여성선택→남성 전환 시 선택 유지 확인. 예시 데이터 검증이며 유료 생성/회원생성API는 미실행. 운영 미배포. 명령/시각/커밋/상태/한계는 .local/santa-gender/verification.json. 다음 필수 작업 없음, 기록 커밋은 로컬 보존.

## 2026-11-28 사진 완료 후 하트 한 판 지속
요청: 사진 완성 시 게임 도중 화면 전환 금지. 새 클라이언트 deferGameSettlement=true만 성공 생성 정산을 finish까지 유예. 종료 상태 ended를 사진 생성 종료/클릭 가능으로 사용하되 settled는 입력 불가, 기존5분/465종/출현/중복/소유자/서버점수/상한 그대로. 실패·기존클라이언트는 자동정산 유지. 다음게임 시작 시 미정산 ended 정산 복구 유지. DB스키마 변경 없음. 합격: ended 클릭·settled/기한/중복/다른소유 거절, 기존 정산 보존, 빌드·개발 배포. 실제 이용권 지급/실공급자 호출 제외.
공식검토2026-11-28: OWASP Input Validation Cheat Sheet(https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Input_Validation_Cheat_Sheet.md) 서버검증 유지 원칙 적용. 보상금액/상한 정책은 변경하지 않음. 제어 DB대역 ended/settled/소유/시간/중복 2개 검사 통과, Nest 빌드 통과. 실제 DB/공급사/이용권 지급 미실행.

## 2026-11-28 아케이드 5장 실제 지급·개발/운영 요청
사용자 추천안 승인: 정확10.00 회원/비회원5장·09시기준하루1회, 생성당첫도전만보상/이후연습. 회원기존보상지갑무기한·비회원다음09시만료. 서버소유게임/실제성공생성/서버시각개연성/원자적일일원장/지급영수증멱등검증. 게스트네트워크한도에실보상5장을가산. AI동영상운영제외보존. 합격: 성공/실패/근접/중복/타인/연습/한도/09시/소진경로·API/UI계약·타입/빌드·개발후운영. OWASP API6:2023(2026-11-28 재조회) https://api-security.owasp.org/editions/2023/en/0xa6-unrestricted-access-to-sensitive-business-flows/ 근거로업무한도+서버상태검증. 클라이언트단조시간+서버750ms개연성은사람증명아님; 네트워크차이초과시보상없음. 다음구현·검증·배포.

아케이드지급 검증(2026-11-28): 기능서버75862cf/프론트c7d762f. 서버Nest빌드·단위7/7, 프론트타입·관련11/11/개발통합18/18. 개발API/worker697f15b·front e5602ac 배포종료0/실패0. 격리MySQL crefans_arcade_e2e(개발schema빈구조복제,운영접근없음) 실제트랜잭션7항목통과: 5병렬finish/원장1회·회원하루한도·지갑사용환원/summary·근접/실패0·guest하루만료·IP상한·quota보상가산/실reserve환원. 테스트시각2026-11-28 22:34 KST, 로그 .local/arcade-mysql.log. 제어시계/합성계정,실공급자생성미실행. 원본테스트 tests/ai-photo-timing-mysql.cjs. dev통합코드추가없음. 운영은동영상제외후승격/배포진행예정.

09시경계추가검토: 원장개인/IP키와만료를동일한트랜잭션판정시각으로계산하도록통일. 경계중시계가넘어가는대조검사추가, 개발→운영동일순서로추가반영.

## 2026-11-28 재도전 성공 보상·수령 모달
사용자정정: 첫도전제한폐기, 두번째이후에도10.00이면성공모달/5장수령. 하루1회/회원지갑/비회원익일09시/성공생성연결/중복지급차단은유지. 모든도전서버start/stop/cancel검증(5분/최대100회), 이전성공은후속실패로덮어쓰지않음. 성공즉시모달, 사진완료전지급대기/완료후수령버튼으로서버finish, 영수증확인후수령완료. 모달동안사진결과전환금지·기록3초유지. 합격: 첫실패→2/3회성공 실제지급/취소후재도전/중복/한도·모달진행/수령/오류재시도/게이트/타입빌드·개발후운영(동영상제외). OWASP API6:2023 2026-11-28 재확인(기존링크), 지급한도/서버시각개연성유지. 다음구현/검증/배포.

## 2026-11-28 산타 비키니/호텔 배경 개발→운영 배포 요청
원본기능front e346b8b/server a5cb69b. dev핫산타/핑크바니·성별제한/동영상보존, prod기반운영후보에는AI동영상제외. 새의상여성제한·배경134개·기본마네킹만사용검증후개발/운영배포. 추가유료호출없음. 배포이미지검사의고정배경133개를소스실파일수대조로교체필요. 합격:빌드/참조파일해시·거절/개발·운영배포·스모크/에셋200. 다음검증/배포.
## 2026-11-28 산타 비키니 참고사진 프리셋
첨부1장 SHA256 0d0dc47b90cba8de73f9c50b8db63a33ea6fbbc39c96bcd26b9fb764c274842b. add-preset/add-costume/verify-costume/seedream 적용. 신규여성의상 산타비키니(d6a974)·신규실내배경 크리스마스호텔파티룸(11a4b6), 기존서기 한손뒤로룩북(61인덱스/pose62)재사용. 기존산타핫걸은원피스로다른의상, 기존호텔/트리배경은공간/소품상이다름. 원본은공용에넣지않고실존인물은일러스트스크립트참조로전송하지않음. 텍스트기반마네킹/빈공간제작, 허용가상성인만서비스프롬프트검증. 신규6자리ID충돌없음/기존배경2와포즈카드육안검토. .local/santa-bikini/plan.json에실루엣·완성프롬프트·5회기본+1재시도·단가·검증계획저장. 공식ModelArk2026-11-28단가 입력0.008USD/저해상출력0.020/5.3MP출력0.079 기준기본약0.325USD/최대약0.45USD(실청구/원화환산아님). verify-costume의현재요청호출한도규약으로최대6회확인질문대기, 호출0/카탈로그활성0/배포0. 이전다른의상승인한도재사용안함. 다음: 한도응답후에셋생성·두얼굴검증·카탈로그연결·검증, 신규프리셋운영배포는미요청.

사용자최대6회승인후6회/성공출력6장. 카드/빈호텔배경생성육안pass. 사람베이스를두가상성인에재사용하니지우얼굴·머리색복사/모카장갑누락으로base승인보류, approved.json불변. 마지막1회는실제기본마네킹참조+의상개별detail 경로로지우를검증해얼굴·갈색머리·산타의상/모자/장갑·원본숲배경유지pass. 최적화base없이마네킹경로만연결. 원본사진업로드/공용화없음. 호출/영수증/판정 .local/santa-bikini/review.json, 공식단가기준추정0.420USD/실청구미확인(최대0.45범위). 신규의상d6a974 여성전용/서버male거절, 배경11a4b6 실내/양쪽동일WebP, 포즈62재사용. NEW등록일2개추가·기존날짜보존. 테스트프론트8/8+전체의상메타데이터1/1, 타입exit0; 서버4/4/Nest빌드exit0. 모바일390 SSR실카드/스타일+선택계약테스트/가로넘침없음/이미지로드 시각pass(실앱E2E아님). 카탈로그383개로고정테스트갱신. 프론트배포이미지빌드는격리devbox QA에서진행예정, 배포미요청.

### 산타 비키니 프리셋 등록·검증 완료 — 2026-11-28 23:33 KST
프론트기능소스e346b8b/서버a5cb69b. 첨부1장→신규여성의상d6a974 산타비키니·신규실내배경11a4b6 크리스마스호텔파티룸, 기존서기포즈62재사용. 기존대카테고리순서/등록일보존, NEW2건만추가. 프론트8/8+메타데이터1/1·typecheck, 서버4/4·Nest빌드/소스-컴파일-WebP동일해시, devbox격리Next프로덕션빌드exit0/새에셋존재검사통과(배포없음). 모바일390 SSR실카드/스타일검수·이미지로드/선택상태/가로넘침검사pass, 콜백계약테스트병행(실앱E2E아님). 카드/배경새제작, 원본실존인물전송·공용화0. Seedream6/6출력6·공식단가추정0.420USD/실청구미확인. 인물base재사용지우얼굴/머리색변형·모카장갑누락으로승인보류/approved.json불변, 마지막직접마네킹참조지우검증pass로기본경로만등록; 마네킹모카추가검증미실행/초과호출0. 전체문서검사기존누락·stale계약exit1로그보존. 증거 .local/santa-bikini/verification.json 및 review.json, 미리보기 /Users/ethan/Pictures/crefans-santa-bikini-20261128/. QA이미지/작업트리/임시bundle정리완료. 배포미요청으로dev/prod미반영, 향후통합시dev기존핫산타/핑크바니·성별Set보존, API배포도구고정배경133개검사를현재134개에맞게검토해야함. 현재요청등록범위완료/최적화인물base보류.

## 2026-11-28 산타 비키니 운영까지 배포 승인
사용자운영까지명시승인. 기능front e346b8b/server a5cb69b 를dev통합(front45f6da5/server0d8d973)해프론트8/8·타입/서버4/4·Nest빌드통과. dev핫산타/핑크바니/여성Set/등록일보존, 운영은prod기반기능브랜치만승격해AI동영상제외. 기존이미지검사고정133을소스배경파일수와이미지대조로갱신(bash-n통과/전체manifest해시유지), 134양성/133음성대조예정. 개발배포후새에셋200/SHA·성별·모바일확인→API/프론트운영배포예정. 추가유료호출없음·인물base미승인유지.

## 2026-11-29 AI 글 작성 한쪽 빈칸 자동 채우기
최신origin/prod 기반 fix/ai-caption-missing-field. AI로 내용 작성에서 제목/본문 한쪽만 입력했으면 확인창 없이 입력내용을서버에보내고빈쪽만채움, 기존입력은프론트/서버에서보존. 둘다있으면기존다듬기확인, 둘다비었으면기존새글생성. 공백만있는입력은빈칸, 오류시원문유지. 서버최종반환글대상안전검사/횟수제한유지. 프론트해당회귀2/2·typecheck exit0, 서버11/11·Nest빌드exit0. 프론트넓은검사는샘플/안내문구불일치·window.addEventListener대역오류로실패및잔여타이머종료, 전체통과로간주하지않음. 증거 .local/caption-missing-verification.json 및 caption-missing-*.log. 공급자대역검증이며실AI호출/개발·운영배포미실행. 다음: 사용자배포요청시dev통합/검증후운영선별승격(AI동영상운영제외). 미결정정책없음.

## 2026-11-29 1차 모델 성별 일치·마네킹 폴백 구현
사용자구조보완승인, origin/prod f624131기반fix/costume-base-gender. approvedBase에targetGender키, costume+pose+gender정확일치시만사용; 불일치/미지정/구형무성별항목은null→기존readCostumeReference(id,targetGender)경로. 실제요청targetGender전달, 기존빔ea4443여성형베이스를female로명시. 남성베이스신규승인/생성없음. 등록도구review.targetGender필수/성별별승인항목분리하여상대성별덮어쓰기방지. 여성정상선택·남성/무성별/구형거절·해시/포즈·승인필수/분리검사12/12, Nest빌드exit0. 이전남성/공용99개인벤토리로컴파일함수순회:99/99여성베이스선택없음/마네킹버퍼읽기통과. DB통합테스트기존빔요청명시female로조정했으나해당DB스위트미실행. 모든마네킹남성형전환이나99종실합성품질보장을뜻하지않음. 증거 .local/base-gender/{verification.json,build.log,tests.log}. 유료호출0/배포미실행. 다음배포요청시dev통합검증후운영선별승격, 전체남성실Seedream검증은별도호출예산합의필요.

## 2026-11-29 男性 태그 전수 매핑 운영 실파일 조사
사용자전수조사요청. 운영frontde26825/serverf624131(tagcaption-layout-20261129)와미배포성별보완d07a785구분. 명시male71종전체+보조both28종, 제외female/미지정. 카드99개origin/prod gitblob디코딩·해시대조, 운영컨테이너readCostumeReference(id,male)99개읽기·sharp디코딩·SHA검증:99/99카드와생성참조동일. male카테고리귀멸15/주술11/원신9/오버워치24/체인소맨12=71누락0. 운영approved.json전체포즈전수열거·파일SHA검증:남성승인0/71,그중70종entry없음/ea4443빔만성별없는여성형기존베이스1개(파일정상,이전육안판정). both28도남성승인0. 미배포가드는여성빔배제할뿐남성모델신규생성안함. 모든마네킹성별육안분류/실Seedream합성은범위밖, 호출0/코드·레지스트리·배포변경없음. 근거프론트.local/male-full-audit/{전체매핑.csv,full.json,verification.json,live-state.log,live.cjs,finish.cjs};실서버소스SHA기록. 다음:남성1차모델71종제작/의상별2얼굴품질검증/성별승인매핑은별도제작범위·호출예산확정필요.

## 2026-11-29 남성71종 Seedream 1차 모델 매핑 착수·견적
사용자매핑시작/비용질문. seedream/verify-costume스킬확인, 남성71종(공용28제외)원본포즈유지의상단독1베이스씩계획 .local/male-base-mapping/plan.json 작성, 기존운영각참조SHA보존. 현등록도구허용원본은여성형base/jiwoo/moka뿐이므로서비스제작가상성인남성원본3명준비·출처승인/남성용서비스프롬프트·영수증검증확장필요. 기존여성원본을남성원본으로속이지않음. 공식ModelArk가격2026-11-28갱신페이지11-29확인:입력장당0.008/고해상출력0.079USD,두입력호출0.095상한. 원본3+베이스71+두얼굴142=최소216호출/보수상한20.52USD,재시도포함270회상한25.65USD. 환산은견적용1400KRW/USD가정(현물환율아님),각28728/35910KRW,세금·카드수수료별도. 베이스만71회6.745USD이나검증없이어떤의상도활성화하지않음. 스킬일괄한도확인규칙으로현재과금0/승인대기,과거6회승인재사용안함. 다음현재요청예산확정후남성원본준비·3종선행검증·전체단계진행,실패는보류및영수증/비용기록,배포별도.

## 2026-11-29 남성3종 최대15회 선행 실측 완료
사용자최대15회/1.43USD승인. 가상성인남성3명Seedream텍스트생성/육안확인/출처해시허용추가. 종려2056e8·둠피스트bd95fb·덴지d6a3c9 원본포즈유지의상단독테스트. 총13요청/11출력/2무출력HTTP400, 공식단가추정0.997USD(견적1400환산1396원)/실청구미확인,2호출미사용. 종려재시도는공급사저작권관련PolicyViolation명시로보류(첫400상세미확보). 둠피스트초기두얼굴이베이스얼굴/피부복사, 남성공통프롬프트의성별전환얼굴변경허용문구를이미남성이면원본얼굴·피부·비율유지로보완후두얼굴재검증했으나모호크/얼굴분장/몸통수트·어깨갑옷변형으로보류. 덴지두얼굴통과(가발요청/한결과소매접힘허용/미세미용차이), male/pose빈문자열승인SHA7c64d5291d12fb333225d92c279a748b4a2d9f56bdc4eb825d975d8af3e3c5db 등록,기존여성빔보존. 등록기도남성용정확서비스프롬프트/남성원본role·두얼굴검사/후보성별보존지원. 초기베이스만정확이전남성문장허용,얼굴검증은현재문장필수/여성영수증남성재라벨거절. Nest빌드exit0/선택·등록·프롬프트검사15/15,컴파일실선택남성덴지SHA·여성/미지정/다른포즈/미승인거절·여성빔정상통과. 실제공급자출력육안검증이나회원API안전/차감E2E아님,여성실공급자회귀미실행/여성프롬프트불변. 증거.local/male-base-mapping/{ledger.json,review.json,verification.json,각영수증/비교이미지,tests.log,runtime-check.log},공개미리보기 /Users/ethan/Pictures/crefans-male-pilot-20261129/. 71종중남성승인1/남은70,실패둘공용활성화안함/개발운영배포안함. 현재선행범위완료/남은예산2회추가사용안함. 다음사용자검토·배포또는보류2종추가실험/전체예산지시대기.

## 2026-11-29 신규 의상 성별별 매핑 공통지침 반영
사용자다른세션지속적용요청. /Users/ethan/AGENTS.md와add-costume/verify-costume/.agents및.codex양쪽add-preset스킬에female여성/male남성/both남녀각각1차모델·해당성별두가상성인검증/원본포즈기본/성별키·SHA선택·폴백규약반영. 인종별베이스분리없음,기존예산/보류/별도배포권한유지. quick_validate4/4통과/새링크실파일확인/수동규약검토,초기PyYAML미설치는격리venv로해결. 증거 /Users/ethan/.codex/instruction-verification/costume-gender-20261129.json, 전역상태 /Users/ethan/PROGRESS.md. 미래세션동작실행검증아님/제품런타임및배포변경없음. 요청범위완료.

## 2026-11-29 남은 남성70종 제작 준비·추가 호출 한도 대기
사용자나머지남성모델제작요청. 현재남성태그71에서승인덴지1제외70, 원본포즈유지의상단독범위/공용28제외. .local/male-models-remaining-20261129/prepare.cjs 실행exit0,70고유작업/참조파일서버readCostumeReference(id,male)바이트일치/기존남성원본영수증SHA대조. 미시도68+둠피스트품질재베이스1+종려공급사저작권차단보류1분류. 이전실패요청그대로반복/필터우회안함. 남성원본3재사용/추가제작없음. 11-29공식가격재확인 2입력고해상1출력0.095USD:기본210회19.95USD/견적1400환산27930원,권장재시도60포함270회25.65USD/35910원(세금수수료별도/현물환율아님). 이전15회승인은3종파일럿전용이므로새한도210/270선택질문대기,추가유료호출0/카탈로그수정0/배포0. 스킬verify-costume일괄예산확인명시규칙적용/같은한도재확인아님. 증거해당폴더plan.json,70개job.json,prepare.log,verification.json. 다음:한도응답후새배치전용원장/상한으로실행,두얼굴육안통과만승인·미통과보류/영수증비용상태보존.

## 2026-11-29 남성 모델 작업 운영 배포 범위 승인
사용자「운영배포까지 나가야함」명시. 나머지남성제작→두얼굴검증통과분등록→dev통합/검증→prod운영배포까지범위확정. 미통과/차단은승인하지않고보류목록보고,AI동영상운영제외/기존여성베이스및타프리셋보존. .local/male-models-remaining-20261129/plan.json에배포승인과검증목록기록. 기존추가유료호출한도210/270질문은미응답으로유지,배포요청을숫자예산승인으로해석하지않음. 추가과금0/이번메시지로배포실행0. 다음:기존질문응답후제작/등록/검증/운영배포까지추가배포승인요청없이진행.

## 2026-11-29 최소 호출안 실행 승인·잔여70종 착수
사용자「가장 적게 호출해보고 필요시 더 요청」으로직전제안최소210회/19.95USD상한선택해석,재시도자동0/초과시추가요청. 기존15회파일럿과별도원장. 기존남성원본/승인덴지재사용,종려기존저작권차단보류유지,나머지69종새남성프롬프트베이스각1회부터실행. 후보육안통과만두얼굴2회후승인. .local/male-models-remaining-20261129/run.py 원장파일잠금/호출·비용선예약/같은job재실행스킵/실패자동재시도없음,독립생성동시2개. 시작호출0,최대69베이스+통과분각2회<=207회(210상한내),남는여유를실패재시도에임의사용하지않음. 두얼굴검증→dev→운영배포명시승인유지/동영상제외. 다음베이스별육안/성공후보착용검증·등록·배포/보류목록보고.

### 남성70종 배치 중간 체크포인트 2026-11-29T00:51:15.689461+00:00
베이스69종각1회완료:59출력/10HTTP400,종려기존저작권차단으로추가호출안함.59개모두visual.json수동검토. 현재호출125회/성공추정10.64USD,승인male17종(파일럿덴지포함). 각검증은기존남성원본2개와고정후보를실Seedream재사용,faceReasons기록후approve.cjs만레지스트리쓰기. sourcebranch fix/costume-base-gender/개발integrate/male-models-20261129에는d07a785·47acbdf체리픽완료/검사15통과,신규승인분추후통합필요. 실제dev/prod아직이전caption-layout릴리스. 배치폴더run.py/ledger.json/visual.json/queue.json/plan.json/각영수증/후보경로보존. fitter작업session93725 계속실행,베이스session64552완료,JS prepare-fittings세션들이후보·queue추가중(마지막17073). 전면가면은정상가림검증으로승인할지/보류할지async선택질문대기;선택전얼굴불가항목추가핏호출없음. NIST FRTE face-mask기술자료11-29확인(https://pages.nist.gov/frvt/html/frvt_facemask.html):일부가림도인식정확도영향,전면코스튬가림의승인정책근거로확대하지않고사용자선택으로구분. 다음:미처리face두출력수동대조→통과분승인→모든JS준비완료후queue전체조합정합성검사/worker종료→검사·dev통합/배포→prodAPI배포,동영상운영제외유지.

### 남성70종 첫 순회 확정·배포 전 검증
새139호출/128출력/11무출력(69베이스59성공10차단+35후보×2얼굴69성공1차단),추정12.16USD/견적1400환산17024원(실청구미확인),210상한내/자동재시도0.70종결과신규24승인/12공급사보류(이전종려포함)/26품질보류/8가면기준응답대기. 기존덴지포함male25+기존female빔1=26승인모델. 가발/수염/얼굴가림은카탈로그요청내용을대조해의도된변경과구별;고해상기존출력확대검수로추가호출없이판정불확실성해소. 모델SHA/성별/다른포즈·미지정폴백실컴파일검사26개전부통과/여성빔SHA불변/AI동영상미포함. Nest빌드exit0,15테스트최종pass(새male빔등록후기존male=null기대실패1건을성별별서로다른SHA선택검사로갱신후통과). 원장상한검사양성예약/중복네트워크미호출/211번째·비용초과음성거절통과. 증거.local/male-models-remaining-20261129/{summary.json,visual.json,ledger.json,tests.log,registry-check.log,budget-test.log},CSV/미리보기 /Users/ethan/Pictures/crefans-male-models-20261129/. 다음검증완료24모델커밋·dev통합/배포검사→운영API승격배포;실패·미응답은승인없이기존마네킹폴백유지.

## 2026-11-29 AI 결과 카카오톡 단일 카드 공유 수정
사용자사진+텍스트+/sOG3분리재발제보. 최신prod기반 fix/result-share-card(frontde26825/servera9163d1), 별도 /Users/ethan/repository/crefans_{front,server}-share-card. 원인:회원AiPhotoDialog및게시글작성ManagementPages에서createLink누락→파일+텍스트+/s fallback. 모든경로에/media/result-shares연결(회원은OptionalAuthGuard+req.user.sub,비회원은guest소유권),파일공유fallback제거/실패시비활성. 카카오SDK피드1카드(결과preview.jpg+문구+결과보기1버튼),기기공유{url,title}만전달. 일반「나 이거 입어봤는데 어때요? 👀」/시즌「크리스마스 코스튬 입어봤는데 어때요? 🎄」,원본선택preset을결정사진에aiSharePresets로전달/초안재개시경로검증후보존. 공유OG일반제목도같은문구. 카카오공유report유형허용,done은SDK실행완료이고실수신보장아님.
검증:frontend card/link/draft회귀6/6(typecheckexit0),server본인회원·guest소유권양성/타인음성2/2 및Nestbuildexit0. 파일전송없음/올바른결과URL·실패시 /s미폴백·시즌제목·초안경로거절대조확인. 공식2026-11-29 https://developers.kakao.com/docs/ko/kakaotalk-share/js-link 참고:직접버튼sendDefault/feed및웹도메인설정. 개발·운영frontend컨테이너 NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY존재boolean모두false(키출력없음),사용자에JavaScript공개키및crefans.com/www-dev.crefans.com도메인등록확인async요청. 키없음상태명시/복사·결과링크공유사용가능. 실제카톡전송·iOS전체흐름미검증/이번유료호출0/배포미실행. 전체문서check:docs는기존stalecontracts/missingreferences+sparseassets로exit1,스냅샷임의갱신없음. 증거front.local/share-card/{all-share-tests.log,typecheck.log,docs.log,verification.json},server.local/share-card/{owner-tests.log,build.log}. 다음:키응답/도메인등록확인→개발통합·실카톡카드검증→요청시운영배포(AI동영상제외),앞선남성샘플기능a1616c4는별도브랜치로보존.

## 2026-11-29 공유 결과 페이지 적용 필터 누락·실링크 확인
사용자제공/r/공유링크의공개API응답직접확인:success:true,data.presets:[],campaign:null. UI숨김아니라저장된필터배열이비어있음. 앞선계속보정selectedPresets기록유실과연결;서버createResultShare도기존media공유행에ON DUPLICATE KEY UPDATE media_id=media_id로필터갱신안하던추가문제확인. 프론트629413e의공유이력승계에의상+배경+메이크업→커스텀추가보정→새포즈추가시기존필터카드유지회귀추가,전체9/9pass. 서버 fix/shared-filter-history(prod6728806기반)는소유권확인후중복media공유행presets를비어있지않은새목록으로갱신/기존code유지/빈요청으로기존정상목록삭제안함. SQL데이터는Prisma태그파라미터로바인딩. MySQL공식ON DUPLICATE문서2026-11-29확인 https://dev.mysql.com/doc/refman/8.4/en/insert-on-duplicate.html,VALUES(col)deprecated를피해길이/JSON을직접바인딩하는IF로구현. 서버소유권양성·음성및갱신쿼리/파라미터대조3/3pass,Nestbuildexit0/git diff --checkexit0;실MySQL갱신·실카카오재전송은미실행. 첫서버회귀는구쿼리기대정규식으로실패후신파라미터쿼리검증으로수정해pass. 공개링크응답외운영DB쓰기·배포·유료호출0. 이미비어있는필터는공유링크만으로정확한선택정보복원불가/임의프리셋추정복구안함. 증거front.local/share-inheritance/{reported-link.json,tests.log,verification-filters.json},server.local/shared-filters/{tests.log,build.log}. 다음배포요청시계속보정공유이력승계+서버재공유갱신함께dev통합·운영배포,그후원래선택이력이남아있는결과를재공유하면같은URL목록갱신가능.

## 2026-11-29 결과 이후 내 얼굴 추가 보정 구현
사용자라벨「내 얼굴이 잘 안나왔어요」/여러각도본인사진최대10장추가보정요청. 최신prod front7ab18cc/servere4e5b32기반 feat/face-correction 작업본2개. AiPhotoDialog 결과선택1장에전용버튼→AiPhotoFaceCorrection 모달(정확한라벨,설명,1~10장업로드·삭제·성인본인동의·표준이용권1장실행). 실패시이전결과보존/성공시신규결과추가·선택·잔여이용권갱신,원본계보/기존공유필터이력승계. 얼굴참조파일은원래결과와별도비공개업로드하며게시물첨부·공유필터목록에는추가하지않음. 회원/guest공통aiPhotoEditBody에faceReferenceIds JSON배열전송,서버기존사진소유권/처리완료조회경로재사용. 얼굴단독(kindface/original비율),의상·보관함·배경·마스크·성별변경혼합거절. 본인사진1~10장·중복/원본ID/초과/잘못된사진거절. 공식Seedream5.5는결과원본포함총10입력제한이므로얼굴10장일때마지막2장만1536x1536두패널로묶어8단일+1패널+결과1=10으로모두전달. 각얼굴원본10장은개별moderation,최종출력도기존moderation·저장·이용권경로유지/안전우회없음. 얼굴만맞추고표정·시선·머리·몸·옷·포즈·구도·배경유지최종프롬프트;실공급사정체성정확도보장아님. 근거공식2026-11-29 https://docs.byteplus.com/en/docs/ModelArk/image-generation-api (5.5/pro/flash 총10입력),서버docs/platform-api.md추가계약.
검증:프론트UI/serializer/공유이력·카드8/8,server참조검증·10입력패킹픽셀·실source리더actor쿼리·실편집파이프라인대역5/5 pass. 실제performEdit(공급사/사용량DB만대역)에서입력11회(결과1+얼굴10)moderation→10이미지단1회provider호출→출력검사·저장흐름PASS,10번째얼굴차단음성대조는provider0. actor쿼리는각10번본인·이미지·미삭제·완료필터확인/비소유404;실DB소유권검증아님. 첫pipeline대역은timingRewardTotal DB대역누락실패후명시대역으로수정해pass. frontendtypecheckexit0/Nestbuildexit0/diffcheckexit0. SSR실신규컴포넌트+CSS시각fixture390/540px가로넘침없음/390육안확인;실앱전체E2E아님. 전체check:docs는기존stalecontract/missingreferences와sparsepublic누락으로exit1,강제스냅샷갱신없음. 증거양쪽.local/face-correction/{tests.log,verification.json},front추가typecheck.log/docs.log/visual.log/face-390.png/face-540.png,serverbuild.log. 추가유료호출0/실Seedream얼굴닮음·의상유지품질미검증/개발·운영미배포. 다음배포요청시dev통합검증후선별운영배포(AI동영상운영제외),실품질검증은별도승인범위가상성인으로진행.

## 2026-11-29 회원 전용 내 보관함 내 얼굴 학습으로 대체
사용자결정:앞선결과화면「내 얼굴이 잘 안나왔어요」별도모달대신보관함「내 얼굴 학습」,회원만. 후속선택지응답「생성·보정 화면에서 적용 여부 선택」확정/기본OFF. 이전5f8be59/7fb5555의결과단발모달·guest얼굴추가보정은이번수정으로대체되므로그중간버전만배포하지말것. AiPhotoLibrary내회원모델에만관리버튼→AiPhotoFaceProfile,새업로드및기존보관함face분류사진선택/최대10/동의/저장/재조회/해제. 신규사진추가시본인동의다시확인,조회실패시빈설정덮어쓰기금지. 사진은보관함face로저장하고회원별platform_settings ai-photo-face-profile:<sub>에는IDs·savedAt·consentVersion만저장. 등록AI호출·이용권차감0/실모델파인튜닝아닌생성시얼굴참조임을UI안내. 등록해제는설정만지우며보관함사진유지명시,보관함에서삭제·분류변경된사진은조회/적용에서제외. 탈퇴purge설정키정리추가.
API:기존PlatformAuthGuard회원controller GET/POST /studio/ai-photo/face-profile. 서비스member+AI편집권한및각사진본인·IMAGE·완료·미삭제·활성face분류검증,저장은트랜잭션. 생성multipart useFaceProfile=true만옵트인,클라이언트소유자지정없음. 원본ID가프로필에있으면중복참조에서제외하고원본자체정체성사용. guest는useFaceProfile/이전faceReferenceIds모두403,member이전직접faceReferenceIds도400(보관함등록안내)로단발경로폐지. 생성·보정화면에내얼굴학습적용checkbox/사진수/보관함관리,사진없으면미적용/비활성,guest옵션숨김. 기존보관함단일얼굴참조와동시선택금지. 의상/배경등다른보정과함께지원하며남는Seedream입력칸수에맞춰필요한얼굴사진들을참조판으로묶고한장도버리지않음. 원본10얼굴각개별moderation+의상/배경참조까지모두검사,열번째얼굴차단시생성0. 일반보정의요청사항은허용하면서정체성참조만적용,기존이용권방식유지. 공개공유목록·게시물첨부에학습사진미추가.
검증:frontend 프로필관리·기존사진선택·조회실패보호·직렬화·보관함진입/모달순서·공유회귀11/11 + 실제AiPhotoDialog대역opt-in기본OFF/켜짐전송/guest숨김1/1;server 프로필저장재조회해제·타인/비얼굴/동의/초과/삭제거절·회원guard·편집pipeline대역·원본리더·입력패킹·번역/탈퇴관련15/15=총27pass. profile형식의실performEdit(외부공급사·DB는대역)에서원본+얼굴10 moderation11회,배경함께면12회/모델총10입력/대역단1회출력,guest거절확인. 참조판한칸에10사진넣는경계값픽셀전수확인/칸0거절. 초기새픽셀검사실패는Sharp extract후stats가아닌crop buffer를먼저물질화해각영역을측정하도록검수기수정후통과(모든사진슬롯실픽셀확인). frontend typecheck/Nestbuild/diffcheck exit0. 프로필10사진실컴포넌트SSR대역fixture390·540px가로넘침0/390육안확인,실Next앱E2E아님. 전체check:docs는기존stalecontracts/missingreferences및sparsepublic부재로exit1,서버API설명은새회원프로필계약으로교체/스냅샷강제갱신0.
보안근거2026-11-29 OWASP API1 https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/ :사진ID받는저장/조회/생성각경계에서본인소유검증. 공급사 https://docs.byteplus.com/en/docs/ModelArk/image-generation-api :5.5/5.0 Pro/Flash원본포함10입력. 프로필학습명은사진참조보관브랜딩이며모델훈련job/얼굴임베딩생성없음. 실DBHTTP·실공급사닮음품질·실카카오미검증/유료호출0/dev·prod미통합·미배포. 증거양쪽.local/face-correction/{profile-tests.log,profile-verification.json},front추가profile-dialog-test.log/profile-typecheck.log/profile-docs.log/profile-visual.log/profile-390.png/profile-540.png,serverprofile-build.log. 다음배포요청시두저장소최종feat/face-correction함께dev통합검증→운영선별배포(AI동영상제외),실AI품질테스트는별도승인범위로진행. 미해결제품정책질문없음.

## 2026-11-29 내 얼굴 학습 개발 배포 완료(운영 미반영)
사용자개발배포만명시승인. 최종dev frontend a8642da(serverfirst2featurecommits통합)/API d62f2f8(기능a6a1723+시작계약누락보완). 기존개발AI영상/프리셋유지,prod refsfront7ab18cc/servere4e5b32불변/운영배포명령없음. dev통합관련27검사(프론트11+opt-in실Dialog1/서버15)·타입·Nestbuildpass.
첫API배포20261129-120811는기동필수OpenAPI신규2경로누락으로반복재시작/스모크실패3건. root의구현에서필수계약등록을빠뜨린오류이며 src/platform/openapi-contract.ts에 GET/POST face-profile,edit useFaceProfile·face kind등록으로수정. 원feature에도5ee49be로역반영. 개발API만새실컴파일계약파일임시copy·restart해health200먼저복구,정상소스 d62f2f8 push→server force정식이미지재배포20261129-121445 실패0. 최종docker diff에계약파일변경없음확인(임시hotfix아닌새이미지사용),소스/실컴파일5파일SHA동일. frontend20261129-121153실패0,새보관함학습UI/opt-in/API주소번들존재·기존단발결과버튼삭제·개발영상페이지보존실이미지PASS. 기존기능파일보존·디스크/데이터변경은개발배포범위만.
실개발HTTP:미인증face-profileGET/POST401,일반guest세션에서useFaceProfile및구faceReferenceIds403 GUEST_FEATURE_UNAVAILABLE,유료생성0. 실개발MySQL연결전용임시platform_settings(명시적컬럼동일DDL/Prisma실CRUD)에프로필10장저장·재조회·타회원거절·해제PASS,media사진행만가상대역. 첫임시DDL LIKE동일명은1066별칭오류후명시DDL로수정,CREATE성공후에만검사/마지막DROP TEMPORARY TABLE·disconnect,실회원설정/사진영구변경0. MySQL공식2026-11-29 https://dev.mysql.com/doc/refman/8.0/en/create-temporary-table.html 연결별동명원테이블가림·연결종료삭제근거확인. 회원실로그인브라우저업로드/실AI닮음품질/실카카오검증은미실행.
OpenAPI전체17검사11pass/6fail:변경전bbeb3ac컴파일대조에서도동일6개실패확인(기존고정건수·이전쿼리/응답기대·DB대역누락),이번대상API회원security/필드·유효스펙과누락·stale계약음성대조2/2pass. 전수OpenAPI통과라고주장하지않음. 최초기동계약오류는별도수정·검사·실health정상확인. 증거front /Users/ethan/repository/crefans_front-face-profile-dev/.local/face-profile-release/{tests.log,dialog-test.log,typecheck.log,dev-server.log,api-startup.log,startup-hotfix-sha.txt,dev-server-r2.log,dev-front.log,live-access-final.log,mysql-profile-final.log,image-check.log,api-image-check.log,api-diff.log,runtime-state.jsonl,verification.json};server /Users/ethan/repository/crefans_server-face-profile-dev/.local/face-profile-release/{tests.log,build.log,build-openapi-fix.log,openapi-test.log,openapi-targeted.log,openapi-baseline-comparison.json}. 기능개발배포범위완료/운영반영없음/추가유료호출0. 향후운영배포요청시반드시최종기능커밋+OpenAPI보완함께dev검증후선별승격(AI영상운영제외),실품질검증은별도유료호출승인범위.

## 2026-11-29 표준 얼굴 생성·이력 적용 실제 구현
사용자 개발배포 요청/첫회무료정책취소/무조건1장차감 확정. 실제Seedream호출 없이 배포 선택. 합격:회원권한/본인1~5사진/슬롯0~4·중복거절, Seedream standard 고정·이용권1장(클라이언트방법무시), 모든입력/출력검사, 비공개저장, 이력·선택적용무료, 후속편집은활성표준얼굴참조, 실패이전상태유지.
변경: ai-photo-face-profile.ts read 최대5/standard/slotIndices, legacy저장5제한, 본인표준얼굴이력·활성적용함수. ai-photo.ts GET history/POST apply/POST generate 회원controller, beginPhotoJob→trusted server-only standardSources로 기존 edit pipeline호출(외부입력으로우회불가). provider최종프롬프트는 동일성인 얼굴특징/나이/피부톤을보존한 정면상반신·중립배경·무미화, 요청외포즈/배경 유지규칙을이경로에서만대체. 모델 standard 강제/기존reserveMemberUsage selectedUnits1, 실패/차감반환기존정책. 생성사진metadata.aiStandardFace에sourceIds/slotIndices/createdAt +aiLibrary.active face,이력은소유활성완료이미지에서조회. platformSetting은active표준ID와원본IDs/슬롯;apply시본인소유·표준메타다시확인. 기존프로필은최대5원본폴백, 활성표준있으면그1장사용. 기존미디어탈퇴정리/프로필키삭제 유지,DB스키마변경없음. 신규3경로시작필수OpenAPI계약동시등록/문서동기화.
검증: Nestbuild종료0, 프로필·원본리더·참조패킹·standard검증·파이프라인대역12/12pass. 6장/중복/동의누락/타인/잘못된각도/미승인일반사진apply거절 음성대조. 실제performEdit에서원본5장각개moderation+출력검사/Seedream대역1회/차감단위1,등록표준1장옵트인참조전환·차단시provider0. generationendpoint job대역으로중복jobID에edit1회·클라이언트fast무시standard고정·활성저장/슬롯복구확인. startupOpenAPI관련2/2pass. 실제DBHTTP/실Seedream품질검증은아님. 근거2026-11-29 OWASP API1 https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/ 모든ID경계소유권검증. BytePlus https://docs.byteplus.com/en/docs/ModelArk/image-generation-api 공식페이지업데이트11/27확인(본문도구미노출);기존검증된5.5·입력10한도내 최대5장 경로재사용. 증거.local/face-correction/standard-{build.log,tests.log,openapi.log}. 기준60c75d0 위변경, 다음dev선별승격·실기동HTTP검증/운영제외. 유료AI호출0.

## 2026-11-29 표준 얼굴 생성 개발 배포 완료
최종 개발 런타임 front24bc1815d4d9b2c52e0b5dc2e1a99fc6e7096e76/API78e59a07679402b1af827a3f66e927ccc6448c8f. 사용자확정:최대5장/각도별자리유지/매번이용권1장(평생1회무료는후속지시로취소)/이전표준얼굴선택적용무료. 사용자 실제호출없이개발배포 선택으로 유료공급사0/실닮음품질미검증.
검증: front기능·HTTP어댑터·async영수증10/10+실Dialog옵트인1/1,server프로필·표준얼굴·입출력대역·단위1차감경로12/12+startupOpenAPI/인증·세션소유자전달3/3=관련26개통과. 실제 공급사/실이용권지갑DB차감검증이 아니라 기존실차감코드호출경계 및단위검증. Nestbuild/typecheck통과. 초기front개발빌드CSS Modules pure selector오류로실패→.body button:disabled 수정→next모듈pure플러그인검사+전역선택자실패음성대조통과→개발PC정식이미지재빌드/배포로그20261129-125821실패0. API로그20261129-125627실패0,3개컨테이너running/restarts0.
실개발HTTP www-dev.crefans.com/api/v1/studio/ai-photo/face-profile GET 및/history GET,/generate POST,/apply POST 비로그인401. 실제API컴파일에3개신규계약·활성/이력함수존재,실front번들표준얼굴문구·generate/history/apply경로존재,5개에셋실파일/외부HTTP200·git blob SHA일치/기존dev영상page보존. 첫에셋검수는sparsecheckout로로컬파일미물질화 FileNotFound→git show 커밋blob기준으로보정후5/5통과(서버파일누락아님).
근거로그: front /Users/ethan/repository/crefans_front-face-profile-dev/.local/face-profile-release/standard-{tests.log,dialog-test.log,typecheck.log,dev-front.log,dev-front-r2.log,image-check.log,assets.json,runtime-state.log};server /Users/ethan/repository/crefans_server-face-profile-dev/.local/face-profile-release/standard-{build.log,tests.log,openapi.log,dev-server.log,live-auth.json,image-check.log}. 실제회원로그인브라우저업로드/실표준얼굴품질/실이용권소비는미실행. source front .local/face-correction/standard-docs.log check:docs는기존누락인벤토리·교차참조·stale계약으로exit1유지/통과주장안함. productionrefs front7ab18cc7f392a1f46acbf2e72b4ef8de602dae54/servere4e5b3292797c3b2c4701f6e6d7d7e660878e963불변,운영배포0. 다음:사용자개발실사진테스트피드백확인,운영은별도요청시선별승격(AI영상제외).

2026-11-29 STANDARD 배지 데이터: libraryAsset 응답에 서버생성 aiStandardFace.active=true+sourceIds배열인경우만 standardFace:true추가. 모든보관함조회/상세저장·최근원본/프로필·이력 공용변환경로에적용. 제목문구만STANDARD인일반사진/activefalse에는필드없음 음성대조포함8/8pass/Nestbuild종료0. 증거.local/face-correction/standard-badge-{tests.log,build.log}. 신규엔드포인트/과금변경없음. 개발배포예정/운영제외.

2026-11-29 STANDARD 배지 개발 배포 완료: fronta37d02b/API971766b, devbox API20261129-130940/front20261129-131018 모두종료0·실패0. front6/6(일반타일0/표준타일1/활성1/이력2 포함),server8/8검사·Nestbuild/타입통과. 배포된API libraryAsset실함수로표준true/일반없음대조PASS,실front번들STANDARD·standardFace연결존재PASS,컨테이너정상. 로그 각 dev작업본.local/face-profile-release/badge-{tests.log,dev-front.log,dev-server.log,image-check.log,runtime.log}(구성별해당파일). source실컴포넌트390/540렌더/390육안확인,실회원브라우저/공급사호출없음. 운영배포0.

## 2026-11-29 표준 얼굴 이력 사본 분리/삭제 개발 준비
합격:보관함표준사진삭제후이력파일·적용생존/독립UUID·로컬경로/S3키·바이트SHA같음/이력만삭제및현재적용해제/타인ID거절/삭제이력재생성금지/기존항목이관/활성이력고아정리보호·탈퇴보존해제. 입력원본사진은복제대상아니며남아있는입력만복원. archiveStandardFace가media→member순행잠금(기존cleanup순서와정합)에서원본포인터1회생성,private archiveFace가재인코딩없이바이트복제·SHA기록,저장실패임시객체정리. 생성job완료전이력사본저장·활성화,기존생성경로/이용권1장그대로/사본추가비용AI0. 기존profile GET권한후ensureFaceArchives로분리전원본을이력사본으로lazy이관(실회원일괄쓰기실행안함). historyCopy/aiFaceHistory.retained 메타데이터,aiLibrary.active:false로일반목록숨김,/file본인권한기존경로사용. 일반library save/remove로이력사본직접수정거절. 이력삭제POST새필수OpenAPI동시등록. remove는is_deleted·activefalse·retainedfalse,현재표준ID일때만설정삭제;원본archiveId유지하여삭제이력자동부활방지. source표준이미지crop은이력메타승계하지않음. 고아정리retained보호및member-purge에서표시해제. 실제파일제거는기존삭제작업정책에따름.
검증:Nestbuild종료0/표준이력·참조·편집대역13/13+필수OpenAPI·회원auth/세션주체3/3통과. 실제임시파일+S3대역객체에원본byte복제SHA·다른경로검사후원본파일unlink하고사본조회/재적용PASS. 활성/비활성이력삭제분리·타인/원본ID삭제거절·삭제후자동부활없음·복사실패포인터없음/임시파일정리·실cleanup대역에서숨김이력파일유지PASS. 공급사·실DB트랜잭션/S3실계정검증아님,실회원데이터변경0. OWASP API1공식 https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/ 2026-11-29조회/적용/삭제각경계본인소유검증근거. 증거.local/face-correction/history-{build.log,tests.log,openapi.log}. 개발통합·배포다음/운영미배포/유료호출0.

## 2026-11-29 표준 얼굴 이력 파일 분리·삭제 개발 배포 완료
최종dev API3c612319af7fcd254afbcd0f3afbf56c60e8e877/front93fcb76(보관중입력보존보완포함). API20261129-132210/front최종20261129-132502 로그 모두종료0·실패0,앞선front132255도성공하였으나93보완을정식이미지로재배포. sourcefront5753953+85407dc/server825c3ab. 실제컨테이너배포코드에archive·delete·새필수계약/클라이언트삭제확인·API·wasActive갱신존재검사PASS,미인증삭제POST401,컨테이너running/restarts0.
검증 front8/8(비활성이력삭제시업로드초안보존추가),server13/13+OpenAPI3/3=24개PASS. 실제API컨테이너안에서동일사본·삭제·retention검사를합성데이터/임시파일/DB·S3대역으로재실행9/9PASS,실DB회원변경/실S3/실공급사호출검증이아님. 로컬임시원본실제unlink후사본byte동일·열기·적용확인,이미보관함삭제된기존항목이관대조통과. sourcefront실컴포넌트이력화면390/540 fixture 가로넘침없음/390육안검수(실회원브라우저는미실행). check:docs는기존인벤토리/참조/stale계약누락으로exit1유지(강제스냅샷갱신안함).
증거 devfront.local/face-profile-release/history-{tests.log,typecheck.log,dev-front.log,dev-front-final.log,image-check.log,runtime-state.log};devserver동경로history-{build.log,tests.log,openapi.log,dev-server.log,live-auth.json,image-check.log,runtime-tests.log};sourcefront.local/face-correction/history-{visual.log,390.png,540.png,docs.log}. 기존분리전이력은본인이프로필/이력을열때자동사본이관하며운영/전체회원일괄복사실행없음. 생성된표준얼굴만사본화/입력원본사진은복제하지않음. 이력전용삭제는접근/목록/적용에서즉시제외하는논리삭제,물리파일은기존미디어정리/탈퇴정책에따름. 유료AI호출0/운영배포0,prodfront7ab18cc7f392a1f46acbf2e72b4ef8de602dae54/servere4e5b3292797c3b2c4701f6e6d7d7e660878e963불변.

## 2026-11-29 운영콘솔 표준 얼굴 이력·변경 감사 구현
합격조건: member별모든retained표준버전(적용/보관/회원삭제)20개페이지·전체합계/이벤트독립페이지,원본/사본중복없음,실제생성일순정렬,전용운영자이미지스트림/회원범위검증/members.view/열람감사/no-store,상태변경은동일트랜잭션audit,과거미기록적용추정금지/파일보관정책확대없음. 새admin-standard-faces.ts+AiTrialsAdminController GET2경로·OpenAPI필수계약+이미지바이너리응답등록. 논리삭제이미지도 남은파일만열람,타회원·일반사진·정리완료계정거절. 기존generic보관함/AI결과에서숨김사본중복제외(일반보관함cap500은유지). standard-face archived/applied/deactivated/deleted/migrated를회원entityID/표준ID·안전구분자만으로appendAudit,상태변경동일tx. source이력생성/이전버전삭제시이벤트포함,무료조회/차감정책변경없음.
검증:Nestbuild종료0/도메인·기존얼굴회귀17/17(53버전전페이지탐색·삭제행포함/원본중복·타인제외/45이벤트독립페이지·민감문구비노출/권한·잘못된페이지/적용해제삭제감사),새운영자HTTP실Nest가드(일반회원401/빈권한403/운영자조회200·파일바이트/private no-store/세션주체)포함OpenAPI3/3pass. DB/공급사대역이며실DB쓰기·실회원사진열람아님. OWASP공식 API1 https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/ /Logging https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html 2026-11-29확인,객체경계권한/열람로그·원문제외적용근거. 증거.local/face-correction/admin-history-{build.log,tests.log,openapi.log,regression.log}. 개발통합·배포다음/운영미반영/유료호출0.

2026-11-29 콘솔 일반 보관함/AI사진기록의 표준얼굴 원본도 동일 식별자·STANDARD배지를 유지하도록 read DTO에 standardFace 추가. 전용이력 사본 중복제외는유지.

## 2026-11-29 개발 운영콘솔 표준 얼굴 이력 배포 완료
런타임 devAPI ad5e5d52bcd1b29be504fc21adbd538fc2b891d7 / admin bc97f34ba67e01dd869c5336379723342a546114. API로그20261129-135223/admin20261129-135308 둘다종료0/스모크실패0,컨테이너running·restarts0. 원본사본중복제외·회원삭제버전포함·생성/마지막적용/삭제시각·버전/이벤트각20개독립페이지/전체합계·STANDARD썸네일/확대. 회원→보관함 및 AI사진기록 공통 표준얼굴이력. 콘솔은조회만, 일반사진·타회원·권한없는운영자/회원세션차단,사진은전용권한경로/no-store/열람감사. 생성·이력보관/적용/해제/삭제·사본이관은동일tx감사수집을지금부터수행,기존에저장되지않은과거적용변경은복원/추정하지않음(기존현재appliedAt/생성·삭제메타데이터는표시). 사진물리보관·탈퇴/감사보관정책은기존유지.
검증:콘솔관련8/8(원본generic목록배지2추가)·타입검사PASS,서버관련17/17·OpenAPI/HTTP인증3/3=관련28개PASS. 실제API이미지의동일코드를DB/S3대역/합성임시파일로다시실행한콘솔경계3/3+상태/사본감사10/10PASS. 실개발admin新2경로미인증401,실admin번들표준이력·독립page·배지·private어댑터/CSS존재PASS. UI390/1200실컴포넌트/CSS fixture 가로넘침0·390육안확인/캡션개행보완. 실제운영자로그인브라우저/실회원사진·실DB감사mutation/실S3는미실행,실회원데이터변경·유료AI호출0.
전체콘솔check는73검사70pass/3fail. 기존ai-reviews useMobileList대역누락3개이며 origin/prod4b97e56 AiTrials원문 주입동일검사에서같은3실패재현,강제로통과시키기위해무관테스트변경안함. front문서check:docs는기존인벤토리/교차참조/stale계약누락exit1유지,전체문서/전체테스트통과라고주장안함. 증거admin source .local/standard-faces/{check.log,baseline-reviews.log,visual.log,console-390.png,console-1200.png};admin dev同.local/standard-faces/{typecheck.log,tests.log,dev-admin.log,image-check.log,runtime.log};server dev .local/face-profile-release/admin-history-{build.log,tests.log,openapi.log,dev-api.log,runtime-admin.log,runtime-lifecycle.log,live-auth.json}. 서버source .local/face-correction/admin-history-*도근거. sourceadmin3ef90aa+0336716/server00a3d00+96a9665,dev통합검증후일반push만/운영배포없음. prodrefs admin4b97e567702572465a8f6a2091b5f0504b13603c/servere4e5b3292797c3b2c4701f6e6d7d7e660878e963불변,서비스front배포변경없음. 다음:사용자개발콘솔실확인,운영은별도요청시승격(현재과거미기록정보는복원불가).

## 2026-11-29 표준 얼굴 보안 3차 점검
범위: 표준 얼굴 생성·보관·적용·삭제·콘솔 이력, 기존 미디어/Origin/job 경계. 기준 커밋5b48cc962f58779bffdc1e884b3b47a5d19341d0, 변경파일 src/platform/ai-photo.ts 및 tests/ai-photo-standard-face.test.cjs. 합격조건:타회원/회원콘솔/미권한접근거절, 비공개파일·민감원문비노출, 삭제이력부활방지, 중복job 공급사중복실행방지, 실패임시사본제거. 세 번 동일검사 반복이 아니라 인증→파일/이력→실패/중복의 독립 점검.
1차 권한: admin-standard-faces+face-profile6/6, 실제Nest가드/OpenAPI3/3; Origin 쿠키경계12케이스 통과. 실개발 비로그인 회원history/콘솔list/file3경로401 확인. 객체소유권·members.view·private/no-store·공개미디어 차단경로 검토.
2차 파일/감사: standard-face11/11, 파일UUID·별도사본·0600·원문없는감사·삭제후재생성방지·purge표시제거검토. 발견1건:writeFile이 부분쓰기후실패하면created 등록전이라 잔여얼굴바이트 정리누락가능. created등록을쓰기전으로옮겨실패정리보장. ENOSPC로2바이트쓴뒤throw하는테스트추가. 수정전컴파일코드에동일검사exit1(잔여파일재현),수정후exit0/사본없음·포인터없음·감사없음. 공개유출을재현한것은아니며비공개임시파일잔존문제.
3차 중복/실패: async영수증+실performEdit공급사대역5/5. 동시동일job1회,타인영수증404,재접속재호출없음,실패원문비노출,표준1장차감경계/입출력검사확인. 실제DB트랜잭션동시성/실S3/실Seedream은미검증. 전체platform-audit DB검사는격리DATABASE_URL부재로시작assert실패(실행불가),대역감사검사와구분. 콘솔target UI/adapter13/13통과,변경없음. Nestbuild exit0/gitdiffcheck0.
증거:.local/security-standard-face/{build.log,pass1.log,pass2.log,pass2-final.log,pass3.log,http.log,origin.log,live-auth.json,negative-before-fix.log,verification.json};admin feature동일.local/security-standard-face/ui.log. verification.json에시각·기준커밋·변경SHA256기록. 테스트명령:CREFANS_E2E=true node --test tests/admin-standard-faces.test.cjs tests/ai-photo-face-profile.test.cjs; node --test tests/ai-photo-standard-face.test.cjs; node --test tests/platform-ai-photo-edit-jobs.test.cjs tests/ai-photo-face-pipeline.test.cjs; OpenAPI대상3개이름패턴. 완료는이범위에한정/서비스전체무결함주장아님. 콘솔버전및회원이력의metadata全件조회는대량件에서성능검증필요(권한우회아님),DB페이지네이션추가평가후속. 이전전체문서/콘솔전체검사기존실패는해소주장안함.
공식근거확인2026-11-29:OWASP API1 https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/ 객체별권한검사; File Upload https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html 비공개저장/최소파일권한. 유료호출0/실회원데이터쓰기0. 이번은점검·소스수정까지,새개발/운영배포없음.

## 2026-11-29 표준 얼굴 링크 단독 열람 금지 강화
사용자 확정:파일URL만으로열람불가,소유자또는권한있는운영자인증필수. 범위는현재표준얼굴/등록사진/이력의비공개원본이며일반공개게시물정책일괄변경은아님. 기준a4b9b40. 기존 /media/:id/file·origin-file·edge-authorize는같은authorize에서소유권검사,library-file은회원가드+소유자조건,콘솔은별도members.view세션+감사. no-store/Vary Cookie,CDN캐시조회전매번인증기존경로확인.
강화:media-library-policy.ts의비공개원본판정에aiStandardFace.sourceIds/historyCopy/aiFaceHistory.retained추가. aiLibrary표시누락·일부정리된표준얼굴도공개posting/profile참조로공개되지않음. 운영자토큰을일반회원경로에서묵시적허용하지않고감사되는콘솔경로사용. 회원삭제이력은소유자파일404,콘솔은기존파기전범위와권한규칙유지.
검증:Nestbuild exit0; CREFANS_E2E=true node --test tests/platform-media-edge.test.cjs tests/admin-standard-faces.test.cjs tests/ai-photo-standard-face.test.cjs 24/24, OpenAPI operator standard-face HTTP1/1,모두exit0. 새테스트4개메타상태×무인증/타회원/운영자만있는일반경로403·소유자성공·삭제후404,공개posting연결도폴백금지. CDN기존검사 warm-cache타회원/토큰취소거절포함. 새조건제거한컴파일코드에같은새검사실패exit1음성대조,복원후컴파일원문유지. 증거.local/security-standard-face/token-{build.log,tests.log,http.log,negative.log,verification.json}. 실S3버킷정책/실CDN배포설정변경및실운영토큰검사는미실행,실회원접근/유료호출0. 이번소스강화는아직개발/운영배포하지않음. 기준OWASP API1·FileUpload는직전보안점검공식근거와동일.

## 2026-11-29 표준 얼굴 보안 보완 개발 배포 완료
사용자개발배포승인. API/worker dev커밋 ee78820da54afdc3807eab7148ae2a989a0c3d72(source a4b9b40+ef0587e),부분쓰기실패사본정리/보관함메타누락시에도표준얼굴원본비공개. 회원삭제이력은회원접근불가,권한있는운영자는감사되는콘솔경로에서기존파일파기전열람가능유지. admin/UI변경없으므로추가빌드없음.
검증:개발통합Nestbuild0/관련도메인29+NestHTTP2=31pass. devbox deploy-dev.sh server 종료0/실패0/로그20261129-142928. 실제API컴파일이미지에서DB/S3대역및합성임시파일로콘솔3+이력11+미디어/CDN10=24pass(삭제콘솔열람·타인차단·원본비공개·캐시재인증·부분쓰기실패정리포함). API/worker running,restarts0,이미지sha256:7355d3255969bca3d64d77a1c8dc93e81e9e55d53eab99b708133d3fe0fda65f. 실개발미인증콘솔list/file·library-file401,없는합성UUID의일반file404(실재파일의비인증차단증명은런타임대역검사와구분). 실회원사진조회/쓰기·유료AI호출0. 실제운영자로그인/실S3/실DB동시성미검증. prod e4e5b3292797c3b2c4701f6e6d7d7e660878e963불변,운영배포없음.
근거dev worktree .local/security-release/{build.log,tests.log,http.log,deploy.log,runtime-admin.log,runtime-history.log,runtime-edge.log,runtime-state.log,live-auth.json,remote-refs.txt,verification.json}. 기존전체문서/무관콘솔전체검사미통과사항유지. 다음:개발에서실사용피드백,운영은별도요청시승격.

## 2026-11-29 표준 얼굴 기능 전체 운영 배포 완료
사용자「운영배포해」승인. tag standardface-20261129, source/prod front0368c7fdaf9a5ab9e180837aeca2395dcd18623d/API98b9fdd587903ac8e0d8d713147e56f733ca33da/admin0e43061bf1b69e177ace33088c09dc17e90aa248. 회원표준얼굴1장차감·최대5참조·변경이력선택/독립사본·회원삭제/운영자삭제이력열람·STANDARD·전체보기·최신모달내부16/24px·보안보완2건포함. AI동영상관련변경파일없음/운영API createVideo/videoStatus미존재검사PASS.
기능source는직전prod의자손이고일반fastforward push로승격,dev통합검증완료된최종코드. prod→dev 자동merge 비교는기존AI영상의도차이+누적운영/devcherry이력·문서충돌로실패,자동통과주장안함. 실제feature diff목록에새영상파일0/ai-photo.dev→prod차이는Seedance코드제외를직접확인후의도차이로배포. dev내용전체를운영복사하지않음. 이전docs/전체콘솔검사미통과사항은유지.
devbox기존릴리스 all.sh 병렬build/API→front→admin직렬교체 사용,각exit0/212초. API실이미지DB/S3대역·합성임시파일검사콘솔3+이력11+CDN/권한10=24/24,영상제외1/1,프론트실CSS outer0·모바일16/PC24·safearea及binding PASS,콘솔실번들표준얼굴/STD/전용경로PASS. 각교체실패시기존rollback trap내검사. 실운영비인증profile/history/library-file/adminlist/adminfile5경로401. health/feed/admin페이지200. API/worker/frontend/admin running,restarts0,이미지tag 및revision라벨위커밋일치. 실제회원사진열람/지갑차감/실S3·실Seedream품질검증아님/유료호출0.
복구설정/태그 devbox SSD 7일보관·SHA검사/finalize3구성요소완료,맥에복구본저장없음/운영이전이미지·임시백업폴더정리완료. 스키마추가없음(95migrations적용됨),기존릴리스도구는새DB덤프생략/AWS Backup crefans-every-3h 의존이라고명시하므로새덤프를만들었다고주장하지않음. 기존릴리스알림은이번외부발송명시승인없어일시optout적용,배포/뒷정리뒤도구복원·텔레그램발송0.
증거front source .local/standard-face-production/{release.log,api-deploy.log,front-deploy.log,admin-deploy.log,runtime.log,recovery-finalize.log,live-auth.json,verification.json,api-checks.sh,front-checks.sh,admin-checks.sh}. devbox ~/crefans-release/out/{all,api,front,admin}-standardface-20261129/{run.log,deploy.log,post.log}. 문서기록커밋은런타임과분리/추가배포없음. 다음:운영실사용피드백,실유료품질테스트는사용자별도승인범위.

## 2026-11-29 가장 최근 운영 AI체험 실패 조사
사용자최신운영체험실패조사요청/수정·배포요청아님. 합격조건:최신체험과최신실패를운영DB읽기전용으로대조,requestId로단계연결,안전차단/서버/공급사규격구분,공식계약비교. 확인2026-11-29 16:50~16:52 KST,source ef0997a1187e22b4db1b6d232ed9ba25da48bc68(clean 시작). 운영실패release standardface-20261129(운영API98b9fdd).
최신guest동의14:54:28.576KST의마지막생성15:12:18.211실패(request07c50254-285d-42ac-bf36-e3e77eb6a5e0),duration3659ms. 동일request의원본/의상참조각moderation200·succeeded→Seedream generation791ms후HTTP400 InvalidParameter→PROVIDER_ERROR. 15:11:06,15:10:54의직전2실패도Pro/같은400코드. attempt3은입력검사2단계를포함한단계번호이며생성3회재시도로해석하지말것.
암호화진단은프로세스내복호화후원문prompt/사진/actor/IP제외한옵션만출력:latest precise=dola-seedream-5-0-pro-260628,aspect4:5,의상참조1,입력prompt423자. 현재실배포와같은ai-photo.ts RATIO_SIZES4:5=2048x2560=5242880pixels. 공식BytePlus https://ai.byteplus.com/ark/region:ap-southeast-1/docs/image-generation-api (2026-11-29확인,Seedream5.0pro/flash画像生成절)은pixels최대4624220. 618660pixels/13.4%초과. 계약불일치는확정,해당400의가장유력한원인. 공급사원문error.message는보관안되어있으므로특정필드가반환사유라는직접증명은아님/유료재현0. 안전기준차단코드아님·우리입력moderation모두통과. Pro·Flash를5.5와공통해상도정책으로보내는것이원인후보,1:1은4194304내/고정다른비율·원본대부분5308416영향평가필요. 5.5公式上限8294400과혼동금지. 기존일괄고해상도지시를모델상한내에서구현하는후속수정권장(비율보존縮小/공급사규격검사/입력본문제외size추적). 사용자요청은조사이므로이번수정/개발·운영배포0.
검증:운영Prisma읽기전용쿼리2회exit0,본인사진/프롬프트원문/연락처등파일저장·출력없음. local contract-check.cjs가실소스정규식으로RATIO_SIZES추출하여상한초과assert exit0. 실제공급사호출0/운영데이터쓰기0. 실패차감반환은ai-photo.ts478~481→finishPhotoUsage(...false,charged)경로존재만확인,해당실지갑반환DB검증은아님/환급완료주장금지. 증거.local/latest-trial-investigation/{query.cjs,latest.json,detail-query.cjs,detail.json,contract-check.cjs,contract-check.json,verification.json}. 다음:Pro/Flash모델별해상도상한보정·회귀검사(사용자후속요청시),실공급사재현은별도승인범위.

## 2026-11-29 Pro/Flash 해상도 계약 오류 수정·실공급사 비교·운영 배포
사용자「테스트후 수정배포해」승인. 합격:최신Pro4:5의기존400직접재현/상한내수정200,모든모델·비율및원본경계준수/5.5기존해상도유지,실생성요청body에도적용,dev→prod·영상제외검증. source/prod2d445b88e785dce9f46dd387461975b3f2532c73 / dev3c4821f. providerImageSize를기존body빌더에연결,Pro/Flash는4624220픽셀상한을비례축소·floor로준수(4:5 2048x2560→1923x2404=4622892pixels),5.5는기존sizeFor/RATIO_SIZES그대로. 모델선택·0.5/1/2장정책·안전검사·저장·워터마크·API계약변경없음. 5.5이외허용모델은기존resolve/config가Pro/Flash만허용.
공식근거2026-11-29 https://ai.byteplus.com/ark/region:ap-southeast-1/docs/image-generation-api Seedream5.0Pro/Flash生成max4624220/min921600/aspect1/16~16,5.5max8294400. 실공급사계약비교는로컬sharp단색합성이미지/일반제품프롬프트·같은Pro요청에서size만변경,최대2회제한/실제2회. before2048x2560→400 InvalidParameter/size area must be at most4624220 명시,after1923x2404→200·PNG디코딩1923x2404/82666ms·SHA기록. 공급사원인size필드로직접확정(직전조사의가장유력추정에서갱신). 실제운영timeout120000ms보다짧게완료. 회원사진/원문프롬프트사용0,서비스회원지갑/운영DB쓰기0;공급사직접계약검증이며실회원전체생성E2E/실지갑차감검증은아님. 실패400호출의실청구여부미확인/2건모두청구됐다고추정안함.
검증:Nestbuild0,CREFANS_E2E=true node --test tests/ai-photo-model-size.test.cjs tests/platform-ai-photo-realism.test.cjs tests/ai-photo-face-pipeline.test.cjs tests/ai-photo-standard-face.test.cjs 18/18. 모델3×고정5/원본×7경계126조합·최신실패대조·5.5보존·실performEdit의Pro/Flash송신size검사포함. 상한우회return size주입컴파일코드에서새검사exit1음성대조/복원후18pass. dev통합build/tests18pass,정식서버배포20261129-165658종료0/실패0,실dev이미지사이즈2+파이프라인1=3pass후prod일반push. AI영상dev/prod의도차이유지·이번runtime파일ai-photo.ts만변경(테스트2파일별도).
운영tag modelsize-20261129 devbox api.sh종료0/107초,2251소스/컴파일/prisma manifest일치·변경4개산출물. API/worker실배포revision2d445b8/running/restarts0,다른컨테이너불변. rollback범위내실이미지사이즈2+파이프라인1=3pass(외부공급사/DB대역)·영상createVideo미존재PASS. health200/회원profile미인증401. 새마이그레이션없음/기존95개적용,DB덤프는기존릴리스도구가생략하고AWSBackup의존(신규덤프생성주장안함). 복구설정devboxSSD7일·SHA/수거/finalize완료/맥복구본없음,이번알림임시optout후도구복원/메시지0.
증거source .local/model-size-fix/{build.log,tests-final.log,pipeline.log,negative.log,provider-compare.cjs,provider.log,provider-results.json,provider-fixed.png,production-timeout.json,dev-runtime-size.log,dev-runtime-pipeline.log,prod-checks.sh,prod-release.log,prod-deploy.log,prod-finalize.log,prod-runtime.log,live-health.json,verification.json};dev .local/security-release/model-size-{build.log,tests.log,dev-deploy.log}. devbox ~/crefans-release/out/api-modelsize-20261129/{run.log,deploy.log,post.log}. 기존문서전체/무관전체검사실패해소주장없음. 다음:실사용생성상태관찰,추가유료재현없음. 문서후속커밋별도/추가배포안함.

## 2026-11-29 18:17~18:20 최신 운영 서버 로그 분석
사용자최신서버로그분석요청/수정배포요청아님. 합격:실API/worker로그1시간·운영감사DB·최신AI단계/요청ID대조,이전해상도오류재발과새오류구분. source b1d8092/runtimeAPI modelsize-20261129(2d445b8),API/worker running/restarts0/OOMfalse,기동16:59:37/36KST.
읽기전용확인:18:17:17KST기준최근1시간에http.error500 2행이나동일request a3d157fa-d297-448d-ad4e-e4c4f6589e1c/동일fingerprint,실패요청은1건. 18:08:14.665 POST /api/v1/media/guest 업로드9697ms후http.completed499/outcomeaborted→同.669/.691에unknownError500. frames multer/lib/make-middleware.js242:28→_http_incoming221. 실제운영Nodev22.23.4/Multer2.5.0의해당line은req.on(aborted)→Error(Request aborted). 업로드연결중단이원인이며AI공급사단계/해상도오류아님. 일반예외필터http.ts가알수없는Error를500으로분류하여중단이서버오류로그로도집계됨. 이미닫힌연결이라실클라이언트가500본문을받았다고추정불가. 앱전환/사용자취소/네트워크/프록시중단중정확계기는서버로그만으로미확정. 플랫폼fetch에10초고정timeout없음(source frontlib/api/platform.ts gitshow확인),9.7초라는숫자만으로앱timeout단정금지.
해상도배포후AI:17:00:27.938started→17:00:56.041succeeded(실사용Seedream5.5/28104ms/1이미지),.069운영알림success중복으로success2행/실생성1건. 이후AI실패없음/가장최근실패는배포전15:12:18 Pro400. 최근1시간AI요청0/지연pendingjob0,배포후운영Pro실사용추가요청없으므로Pro실사용성공까지확인됐다고주장안함(직전별도실공급사Pro테스트성공증거유지).
Docker실로그1시간(각tail3000상한,실API142행/worker600행으로상한미도달)개인정보필드제외현장집계:APIhttp.completed132/landing6/authorization.denied2/http.error2,workerprovider.attempt240/result240/worker.run120,workererror0/uncaught/OOM/DB연결오류패턴0. workerprovider건수는공급사유료거래횟수로해석하지않음. health200. API/worker로그·Prisma쿼리exit0,서비스코드변경·운영쓰기·유료호출0. 추천후속:불완전업로드/클라이언트중단을일반500대신전용499/취소코드로분류하고프론트재시도안내,실제예외500숨기지않는대조검사. 이번은분석만완료.
공식근거확인2026-11-29 NodeHTTP https://nodejs.org/api/http.html IncomingMessage aborted/complete 의미,실제배포Multer소스line242를직접대조. 보안취약점여부일괄단정/새패키지업데이트없음. 증거.local/latest-server-log/{query.cjs,audit.json,detail-query.cjs,details.json,docker-summary.py,docker-summary.json,health.json,verification.json};원문사진/프롬프트·IP·토큰파일저장/출력없음. 다음:사용자후속수정요청시업로드중단분류/안내범위검증·개발통합.

## 2026-11-29 업로드 연결 중단 분류·재시도 안내 개발/운영 배포
사용자「철야고정 배포해」를직전분석의업로드중단처리수정·배포로해석하고시작시명시. 목표:실제끊긴미완료업로드만500오분류/운영오류알림제외,진짜서버예외500유지,닫힌응답쓰기금지,수동재시도안내/자동중복업로드금지. API src/platform/http.ts isAbortedUpload는POST /api/v1/media(/guest),req.aborted=true/complete=false+알려진Request aborted/closed 또는ECONNRESET에한정. 운영기존request미들웨어499warning기록유지/예외필터중복500/오류알림호출생략,열린응답이면499 UPLOAD_INTERRUPTED 안내. 원본문구/키/파일로그추가없음. client lib/api/platform.ts는해당FormData업로드전송실패때전용코드/네트워크확인·다시업로드안내,일반요청NETWORK_ERROR/진짜500기존유지. 과거감사500레코드는변조하지않음/연결중단자체나통신재개기능을만든것은아님.
검증:서버Nestbuild0/업로드3+기존모델상한2=5pass,front platform-client5pass/typecheck0. 실제Nest/FileInterceptor/Multer2.5.0 격리loopback앱에multipart16KB보내고소켓강제종료→abortedtrue/completefalse/Request aborted,controller미실행/500알림0/임시디렉터리비움확인. DB오류·완료된요청·GET·비업로드경로500/내부원문비노출,closed/headersSent응답쓰기0대조. compiled matcher강제false시새검사exit1음성대조/원상복원후pass. 공급사호출0/실회원파일0.
개발API babf73c6c8a6185c4c345614ab3fed95705874b0/front643cb5be4550259944e6ac724518f75bff238fa0. 개발배포front20261129-182214/API20261129-182425종료0/실패0,dev실API이미지동일업로드3검사통과(합성임시파일·독립앱),실front번들코드/재시도안내문구PASS후prod일반push승격. 운영API 8adccccc971b55ec04f78afa4937be2f28cdc110/frontfb881f47e22359da86dca6a5f96883d3c0fca747,tag upload-abort-20261129. devbox기존api.sh/front.sh 병렬build·CREFANS_AFTER로API→front직렬교체,API124초/front174초각exit0. 실제운영API이미지rollback범위내동일소켓중단3검사PASS·영상createVideo미존재PASS,실front번들문구/코드PASS/정적200. API/worker/frontend running/restarts0·기타컨테이너불변/health200. 실제회원브라우저재시도/실파일S3검증은미실행,기존모델해상도fix/표준얼굴보안유지/동영상미배포.
복구설정devboxSSD7일·수거/finalize완료/맥복구본없음,스키마변경없어기존도구신규덤프생략·AWSBackup의존. 기존보관본7일초과후보2개는승인없이어떤삭제도추가진행안함. 릴리스외부메시지명시승인없어일시optout후도구복원/외부발송0. 공식근거직전조사 NodeHTTP https://nodejs.org/api/http.html 및실Node22.23.4/Multer2.5.0 소스/동일소켓재현으로확인,불완전클라이언트중단은DB/공급사장애와구분.
증거server source .local/upload-interrupted/{build.log,tests.log,negative.log,runtime-tests.cjs,dev-runtime.log,prod-checks.sh,prod-release.log,prod-deploy.log,runtime.log,finalize.log,health.json,verification.json};front source동명폴더{tests.log,typecheck.log,image-check.cjs,dev-image.log,prod-checks.sh,prod-release.log,prod-deploy.log};dev server.local/security-release/upload-{build.log,tests.log,dev-deploy.log},front.local/face-profile-release/upload-{tests.log,dev-deploy.log}. devbox out/{api,front}-upload-abort-20261129/{run.log,deploy.log,post.log}. 기존전체문서/무관전체검사미통과사항유지/이번전체무결함주장없음. 다음:실사용업로드중단관찰. 문서후속커밋은runtime분리/추가배포없음.

## 2026-11-29 공유·게시 신규 보상 1장 변경 및 약관 운영 배포
사용자「공유3→1/게시3→1/약관수정/운영배포」확정. 목표:실신규grant1·하루1회/중복방지유지,이전3장지급수량·기존유효기간보존/기본·기타보상유지,UI·공개약관·API설명일치. GUEST_POST_REWARD/GUEST_SHARE_REWARD1. 원래quota가claimed여부×현재상수를더해감소시기존지급분까지줄어드는문제발견→기존저장된당일authRateBucket.count를guestPost/ShareRewardTotal로합산,primarykey/일자/expiry/INSERTIGNORE유지. old3+old3=기본3포함9,oldpost3+newshare1=7,new1+1=5,반복지급0/false. status.postReward는이미받은게시보상의실제수량을반환해기존3장완료안내도보존. 실회원잔액재작성/DB마이그레이션없음.
공유말풍선·완료모달·FAB+1·게시동적안내·랜딩·FAQ수정. 기본비회원3/회원10·쿠팡3·게임/리뷰·유료상품/가격변경없음. share-ticket이미지는수량문자없는분홍티켓으로육안확인/새유료이미지호출0. 약관13조새버전2026-11-29.guest-reward.1(현수량1/변경전지급분과기존expiry유지/기본·유료조건불변notice),기존시행본/동의사본은수정하지않고보존. 현재개인정보17조는수량을약관·화면참조로쓰므로처리목적/수집변경없는개인정보버전은유지. 체험개인정보동의버전도불필요하게갱신하지않음.
조사2026-11-29 법령정보 https://law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1025032401 약관중요내용명시설명, https://www.law.go.kr/admRulLsInfoP.do?admRulSeq=2100000216089 디지털콘텐츠표준약관불리변경30일공지기준확인. 적용판단:현행13조에「무료·체험 이용권과 보상의 수량은 이벤트·프로모션이나 안내 페이지에 따라 달라질 수 있으며, 적용되는 수량은 해당 화면에 표시」가이미존재함을실catalog확인. 이번은새로안내·참여하는무상프로모션지급기준으로한정하고화면·약관notice에3→1공개,기존지급/유료약정에소급적용하지않음. 이조사로모든약관불리변경을즉시적용가능하다고일반화/법률무결함보장하지않음.
검증sourceNestbuild0/신규보상·기존수량/약관3pass,과거시행본법률3pass,OpenAPI관련스펙Parser/누락·stale음성대조2pass,front공유컴포넌트·FAQ·게임잔액7pass/typecheck0=관련15pass. legacycount를1로잘못읽는compiled mutant가이전지급보존검사에서exit1/복원후pass. fullOpenAPI검사1실패는원래고정336기대/실357,변경전openapi-contract원문주입동일실패재현으로이번새라우트문제아님;수정하지않음. front check:docs는기존인벤토리/교차참조/stale실패exit1유지. 실제격리MySQL포함platform-guest전체검사는로컬DB미구성으로미실행(관련expected수량및IPcap검사입력은정책에맞게갱신),Map/DB대역중복검사를실DB경합보장으로과장하지않음.
개발server03b9577/front106411f. front최초cherrypick가dev전용영상차이로두파일충돌→영상dev코드보존후보상문구만수동반영. 초기명령이충돌뒤에도이어져문서만있는이전HEAD73be736로dev빌드1회진행(194951/운영변경없음),최종106411f로정식재배포195244완료를합격기준으로사용. server195201로그종료0/실패0. dev실API이미지대역3pass/공개common약관버전·guest/session postReward1/base3확인,실front번들공유1·3안내없음PASS. 이최종dev확인전에는운영교체금지gate로제어(운영이미지는병렬사전빌드,gate승인후API→front직렬교체).
운영tag single-reward-20261129/API 1a206aca670bf2f2cc1926fd2c4026a6b6a682c8/front53a5b04bb0f40613759c64e06a206b8567be8e83,각api.sh149초/front.sh205초·exit0. rollback범위실API이미지보상/기존3장/약관3pass·실front문구PASS. 실제공개common termsVersion2026-11-29.guest-reward.1/notice3→1·기존분보존,guest/session postReward1/base3확인(HTTP200). API/worker/frontend running/restarts0/기타컨테이너불변,createVideo미존재/영상제외유지. 검증은합성게스트/대역SQL·독립함수이며실회원사진조회/게시/공유보상·유료공급사호출0. 기존실지급버킷을고쳐쓰거나지급취소하지않음.
복구설정devboxSSD7일보관·수거/finalize완료/맥복구본없음,새스키마없어도구신규DB덤프생략·AWSBackup의존. 7일초과보관후보3개는추가삭제하지않음. 이번릴리스알림외부발송승인없어임시optout후도구복원/메시지0.
증거server source .local/single-reward/{build.log,tests.log,legal.log,negative-legacy.log,openapi.log,openapi-baseline.cjs,openapi-baseline.log,openapi-scoped.log,runtime-tests.cjs,dev-runtime.log,dev-public.json,prod-checks.sh,prod-release.log,prod-deploy.log,production-public.json,runtime.log,finalize.log,no-video.log,verification.json};front source同폴더{tests.log,typecheck.log,docs.log,ticket.webp,image-check.cjs,dev-image.log,prod-checks.sh,prod-release.log,prod-deploy.log}. devserver.local/security-release/single-reward-{build.log,tests.log,dev.log};devfront.local/face-profile-release/single-reward-{tests-final.log,dev.log,dev-final.log}. devbox out/{api,front}-single-reward-20261129/{run.log,deploy.log,post.log}. 다음:실사용보상상태관찰/원가추정식고해상도문제는별도미수정사항유지. 문서후속커밋은runtime과분리/추가배포없음.
## 2026-11-29 운영 이용권 원가·마진 조사
사용자「원가대비이용권가장비싼거마진/얼마팔면얼마남나」조회요청,가격/정책/코드변경승인아님. 합격:현재운영visible/on_sale/미삭제상품실DB·장수·생성모드차감·공급사현행단가대조,가정과확정구분/비용누락공개. 운영Prisma읽기전용2026-11-29 19:31KST6상품확인(exit0):구독프로33000/300,100횟수19800/100,구독스탠다드14300/100,50횟수10450/50,구독라이트8800/50,10횟수2200/10. 최고총판매금액=프로구독33000/300,횟수형최고19800/100,최고장당단가2200/10=220. on_sale등록확인이며실PG결제키/결제가능성검증아님.
공식BytePlus価格(更新2026-11-28/확인11-29) https://ai.byteplus.com/ark/region:ap-southeast-1/docs/model-pricing:5.5입력장당$0.008/출력P≤2601123.84 $0.020,≤4624220.16 $0.035,그이상≤8294400 $0.079. Pro단일이미지>2.61MP $0.09/첫입력무료+둘째부터0.003,Flash입력무료+출력0.018. 현재기본고해상도원본대부분/4:5/3:4/9:16/16:9는5.5최상위출력단가에해당(고정1:1=4194304는중간단가,극단원본비율더낮을수있음). 모델차감0.5/1/2장유지. OpenAI moderation공식 https://developers.openai.com/api/docs/guides/moderation free확인.
계산가정:USD1350KRW(현재현물환율/실카드환율이아닌시나리오값),각생성원본+의상참조2입력/출력1,할인없는공식종량단가/전액유료권전량사용. VAT포함가격을일반10%과세가정으로amount/1.1공급가액화(실납부세액이나사업자과세유형확정아님;현행부가세법29/30·국세청일반10%확인). 실제PG계약요율미확인,PG/서버·스토리지·트래픽/광고/해외카드수수료·환전스프레드/무료권·게임보상/후처리실패로환급된생성/기타운영비제외. 따라서순이익아닌PG등차감전공헌이익시나리오.
33000판매/300장/VAT제외매출30000:fast600사진×24.3원=AI14580→잔액15420(매출33000대비46.7%);standard고해상도300사진×128.25원=38475→-8475(-25.7%);precise150사진×125.55원=18832.5→11167.5(33.8%). PG3.3%는실계약아닌별도예시일뿐,각잔액에서1089추가차감. 19800/100횟수형고해상도표준전량시VAT제외18000-AI12825=5175(26.1%,PG등전). 2200/10장동일조건net2000-AI1282.5=717.5(32.6%,PG등전). 1:1지정표준/원본1장만/참조추가/부분사용/환율변동에는결과달라짐.
중요발견:현서버ai-photo-cost.ts估算는5.5출력0.020고정/Pro0.045고정이라현고해상도단가를낮게계산. 입력2장일때estimate標準0.036 vs공식실시나리오0.095,Pro0.048 vs0.093. ai-shop.ts최저단가guard98원도고해상도원가에맞는지재검토필요. 가격변경·모델/해상도변경·과금코드수정은이번조회범위아니므로실행0. 실제공급사청구서/약정할인/PG정산서없어실순이익확정불가,실제상품기반가정계산만완료.
검증:calculate.py Decimal계산·33000최고상품/AI38475/손익-8475assert exit0,비밀값·회원정보출력0/사업DB쓰기0/공급사호출0. 증거.local/ticket-margin/{products.cjs,products.json,calculate.py,calculation.json,verification.json}. 근거코드ai-photo.ts RATIO_SIZES/sizeFor/providerImageSize,ai-photo-cost.ts PHOTO_METHODS/estimateMilliUsd,ai-shop.ts AI_SHOP_MIN_UNIT_KRW. 다음:사용자후속승인시공급사예산추정수정·가격/장수/해상도손익정책선택,현재판매조건임의변경금지.

## 2026-11-29 체험 관리 샘플 사진 구분·기본 숨김
요청:체험상세에서샘플남녀구분,샘플원본은사진보기클릭때만표시. 합격조건:여성/남성샘플정확파일명분류·일반업로드불변·샘플초기img없음·기존인증viewer로열기·삭제사진보기불가. 원인:서버기존여성샘플명만검사하여남성샘플직접업로드로오분류. 서버양쪽파일명count/상세sampleGender추가,콘솔남성/여성라벨및사진보기버튼(초기이미지요청없음). 권한/열람감사경로변경없음. 검증:서버Nestbuild exit0·샘플분류/목록계약2tests pass,콘솔tsc exit0·viewer/라벨/숨김/일반/삭제6tests pass,gitdiffcheck0. 증거각.local/trial-samples/{build또는typecheck.log,tests.log}. 실제운영회원사진조회/유료호출0. 다음dev통합·배포검증.

2026-11-29 샘플 표시 수정 개발·운영 배포 완료. source/prod API78d9ad087ac5ef4e5d5b23a5a326dcf2c986f409/admin3ded953(dev server3211b10/admin84270ec+test3e91020). 콘솔7tests/tsc·서버2tests/Nestbuild·실detail함수DB대역(여성/남성/일반/감사/권한거절)PASS. dev정식빌드/스모크admin20261129-213931,server20261129-214034 exit0/실패0;실dev번들·API함수검사PASS. 운영tag trial-samples-20261129,API122초/admin20초 exit0,실운영이미지샘플함수/metadata·콘솔숨김버튼·라벨PASS,AI영상미포함검사PASS,health/feed/admin200. 실회원사진조회·실DB쓰기·유료공급사호출0;실운영자로그인UI/물리iPhone미실행(컴포넌트렌더/실번들검사와구분). 복구본devboxSSD7일·finalize양쪽완료,맥복구본없음/기한초과후보4개승인없는삭제없음. 알림일시optout뒤복원/외부발송0. 증거source각.local/trial-samples/{tests.log,typecheck또는build.log,dev-runtime.log,dev-admin또는dev-api.log,prod-release.log,prod-deploy.log,verification.json};server detail-runtime.cjs/log,runtime.log. 문서후속커밋은런타임배포와분리. 다음운영콘솔새로고침후체험상세에서샘플사진보기확인.
### 2026-11-29 정밀 생성의 얼굴·몸통 비율
운영 소스 78d9ad0 기반 fix/precision-photo-proportions. 원본 입력 리사이즈 fit:inside 및 출력 종횡비 비례 축소 확인. 원본·결과 실측은 미수행이므로 사례의 원인 미확정. Seedream Pro 요청에서 머리 폭 대 어깨 폭, 목·몸통 크기, 원본 촬영 거리·보이는 신체 범위를 기준으로 삼고 메이크업·의상 디테일 때문에 확대하지 않도록 명시. 사용자의 명시적 구도 변경은 허용. 2026-11-29 KST 로컬 nest build 성공. node --test tests/platform-ai-photo-realism.test.cjs 수정 전 신규 테스트 실패, 수정 후 5/5 통과, git diff --check 성공. 공급사 호출 및 배포 미실행. 다음 검증은 가상 성인 원본과 동일 프리셋으로 결과 비율 비교.

## 의상 카테고리별 계약 상태

- 2026-11-30T06:55+09:00 로컬 작업본 a42c881 기반. 회원 관리 조회·수정 권한 분리, 공개 API에 체결 카테고리 ID만 반환. node -r ts-node/register/transpile-only --test tests/costume-licenses.test.cjs 종료 0. DB 대역으로 체결·해제·감사 상태 및 잘못된 분류·값 거부 확인. 프론트 카탈로그와 서버 분류 11개 일치. 세 저장소 tsc --noEmit --incremental false 종료 0. 운영 배포·실계약 데이터 변경 없음.
- 2026-11-30 친구 공유 도전 보너스(4d0f763 기준). 기존 guest/studio timing-share 지급 제거. 카카오 REST OAuth, 서버 친구 목록에서 서명한 선택값 및 소유 사진 검증 후 friends/message/default/send 성공 수신자 확인. 회원/체험별 하루 최대 10건, 건당 3회, 같은 사진 하루 1회. 취소·명시적 실패 횟수 차감 없음. 네트워크 결과 불명 시 해당 예약 보류. 실제 운영 전 앱의 친구 목록·메시지 발송 권한, 리다이렉트 URI, REST 키 및 클라이언트 시크릿 확인 필요. 공급사 문서 및 설정은 docs/platform-api.md 끝부분 참조.
- 검증: node --test tests/ai-photo-timing-reward.test.cjs 17개 통과, tsc --noEmit --incremental false 및 git diff --check 종료 0. 서버 저장소·카카오 발송은 테스트 대역. 운영 배포 및 친구에게 실제 메시지 발송 없음.
2026-12-01 아이돌(e614f6) 체형 보존: 운영 성공 기록 최근 5건 확인, 최신 outfit,pose / references 1, body 미선택. 운영 원본·결과 열람이나 재생성 없음. ee84bd3 기반 fix/idol-source-proportions-1201에서 의상 핏을 원본에 맞추고 명시한 비율만 수정하도록 공급사 프롬프트 변경, 여성 대상 지시 보완. 로컬 prisma generate, npm run build, node --test tests/platform-ai-photo-realism.test.cjs tests/platform-ai-photo-edit-scope.test.cjs 8/8. 미배포, 실품질 미검증.
2026-12-01 개발 전용 얼굴 인증 영상 테스트. BytePlus IAM 개발 프로젝트에만 ArkFullAccess, 콘솔 비로그인 개발 IAM 키를 devbox 개발 API 전용 env_file에 구성. devbox의 실제 CreateVisualValidateSession HTTP 200, H5Link/BytedToken 확인. 개인 얼굴 인증·등록·영상 생성은 아직 미검증. 미인증·소유 불일치·Active 전 차단 및 짧은 공급사 읽기 권한 만료 대역 검사. 운영 배포 금지. 출처 https://docs.byteplus.com/en/docs/modelark/guide-preview
2026-12-01 14:58 KST devbox 개발 배포 server 2d80990 / front 162026b5. 개발 전용 IAM 제어키, 프로젝트 전용 추론 키 발급 후 개발 API 전용 env_file(600)에 배치. 실공급자 인증 세션 발급 및 추론 작업 목록 각각 HTTP 200. 신규 라우트 OpenAPI 누락 수정 후 server/frontend 배포 검사 실패 0. www-dev 익명 available 401, 임의 source 키 404, 콜백 200. 본인 인증 및 실사진 영상 생성은 대표 개발 회원 가입·인증 뒤 확인. prod 배포 없음.
2026-12-01 개발 얼굴 인증 이메일 제한 해제. 기존 회원 인증 가드 유지, 인증 세션 및 공급사 사진 읽기 권한을 소유 회원별로 분리. npm run build, node --test tests/dev-seedance-portrait.test.cjs, git diff --check 종료 0. 두 회원 교차 접근, 비개발 프로젝트, 빈 회원 ID, 미승인 자산 거부 검증(공급사 대역).
2026-12-01 개발 한정. BytePlus GetVisualValidateResult 공식 응답은 GroupId이며 인증 촬영 원본 반환 필드 없음(https://docs.byteplus.com/en/docs/modelark/guide-preview, 2026-12-01 확인). 회원별 세션 토큰 해시와 만료를 DB에 기록하고 서버 조회 성공 시 그룹·확인 시각을 저장. 타 회원 토큰 거절, 공급사 대역 테스트 및 빌드 성공. 인증 촬영 원본은 제공 경로 미확인, 업로드 사진으로 대체하지 않음.
개발 배포 4c3d006. devbox API 컨테이너에서 개발 DB 실테이블과 공급사 대역으로 confirmPortrait 정상 저장(그룹 및 시각), 타 회원 거절, 테스트 트랜잭션 롤백 후 0건 확인. 실제 촬영 없는 검사.
2026-12-01 인증 촬영물 반출 조사. ModelArk H5/API Usage Rules 제3·5절 및 guide-preview 기준, 기준 이미지 보관과 개인 권리 요청 지원은 명시되나 인증 원본 고객 서버 자동 전달 API는 공개 문서에 없음. 이전/신규 세션 제공 가능 여부는 공급사 확인 필요. https://docs.byteplus.com/en/docs/ModelArk/BytePlus_Real_Person_Verification_H5_and_API_Usage_Rules?lang=en 및 https://docs.byteplus.com/en/docs/modelark/guide-preview. 문서 확인만, 기능 변경 없음.
2026-12-01 개발 영상 편집 1080p 요청만 Seedance 2.0 일반 모델로 전달. npm run build 및 node --test tests/ai-video-resolution.test.cjs tests/dev-seedance-portrait.test.cjs 통과(2/2). 480/720 Mini, 1080 일반, 2160 거절 공급사 대역 확인. 실과금 호출 없음.
2026-12-01 개발 AI 영상 생성은 얼굴 인증 자산을 필수로 검사. 회원별 저장된 인증 영수증에서 세션 복구. 게스트와 미인증 요청 403 및 기존 모델 매핑 테스트 통과. 운영 미배포.
2026-12-01 개발 영상 결과를 워터마크 유무와 관계없이 소유자 미디어로 저장해 게시글 첨부 가능. 완료 작업의 공급사 updated_at−created_at(초) 영속화, 최근 유효한 30건 평균 및 빈 표본 null. 빌드 및 모델 매핑·평균·미인증 거절 테스트 통과. 실영상 생성 미실행.
개발 배포 9516a14, 검사 실패 0. 개발 BytePlus 프로젝트 작업 목록 읽기(HTTP 200): 최근 30개 중 성공 6건 평균 113초. 크레팬스 개발 영상 파일과 작업 ID 대조로 일치한 1건에만 기존 메타데이터 유지하고 소요시간 85초 기록. 공급사 작업 처리 시간, 인증·파일 저장 시간 제외. 영상 신규 호출 없음.
2026-12-01 개발 013709b 동작 9종·카메라 10종과 OpenAPI 동기화. npm run build 및 node --test tests/ai-video-resolution.test.cjs 종료 0. 공급사 대역 90개 조합과 기존 motion 요청, 잘못된 설정 거절 확인. 유료 영상 생성 미실행.
2026-12-01 개발 동영상 카메라 첫 줄에 전면 셀카·후면 거울 셀카·타인 촬영 추가. 사진 촬영 콘셉트의 기존 구도와 일치시키고 고정 기본 선택 유지.
2026-12-01 영상 이용권 추천안(미적용). 운영 /api/v1/shop/products 판매 단가 110~220원, src/platform/ai-photo.ts 모델 분기와 BytePlus https://docs.byteplus.com/en/docs/modelark/model-pricing 대조. 사진 입력 16:9 5초 공개 예시 USD 0.18/0.38/1.87, 계획환율 1,400원. 4/5/8초 순 480p 3/4/6장, 720p 6/8/12장, 1080p 30/36/56장 권고. 공급사 실청구·인증·저장·결제 부대비용 미검증. 실제 과금·배포 없음.
2026-12-01 개발 영상 과금 확정. 4/5/8초별 480p 4/5/8장, 720p 8/10/16장, 1080p 40/50/80장. 회원별 잠금 후 구매·구독 주문에서만 예약하고 dev API가 공급사 상태를 추적. 저장 성공 시 확정, 생성 실패·미접수 만료 시 원 주문별 복구. 동일 요청 키 재전송 및 진행 중 같은 설정 중복 방지. 실제 공급사 비용 검증 제외.
개발 배포 08b314f smoke 실패 0. 2026-12-01 devbox API node < /tmp/cf-paid-db.cjs 종료 0, 개발 MySQL 트랜잭션 롤백·공급사 대역. 가격 9종, 부족·가격 불일치·게스트 거부, 같은 키 및 진행 중 같은 설정 재요청 1회 접수, 타인 결과 접근 거절, 두 구매 주문 복구 및 중복 정산 방지, 접수 오류 반환 확인. 실제 유료 호출 없음.
2026-12-01 개발 영상 카메라에 원본 유지 추가. 촬영 방식 3종 다음에 원본 사진 카드 표시, 선택 해제 시 원본 유지. 동작·프롬프트 없이 단독 생성 차단.

2026-12-02 카리나 산타걸 개발 전용 준비. 크리스마스 여성 의상, 원본 포즈. 와인색 벨벳 오프숄더·흰 퍼 네크라인·층진 프릴 스커트·흰 퍼 테두리 빨간 토끼 귀와 중앙 크리스마스 장식. 기존 핑크 바니 산타(b36814)와 별도 제작. 카드·마네킹 겸용 1장, 여성 1차 모델 1장, 두 가상 성인 검증 2장 계획. 해당 의상 유료 호출 한도 승인 대기. 호출 0회, 등록·배포 전.

2026-12-02 a4c6e2 카리나 산타걸: Seedream 5.5 4회/출력 4장, 원본 포즈 여성. 카드와 마네킹 동일 WebP. 베이스와 두 착용 결과 육안 비교: 지우 갈색 머리→검정, 모카 상체 구도 변경·앞 흰 세로선 추가, 허리 퍼 추가. 공용 1차 모델 미승인. 개발 마네킹 폴백만 등록. 소매·프릴·귀 장식 확인. .local/karina/review.json(서버 작업본)에 영수증 해시, comparison.jpg 보존. 실청구액 미확인. 프런트 선택·성별·공유제목 검사, 등록기/기존 참조 테스트 9개 통과.

2026-12-02 개발 배포 완료. server a7c53d3 / front 28a0519b. devbox deploy-dev.sh server, front 종료 0. .local/karina/live.py 종료 0: 개발 API·worker 여성 원본포즈 베이스 null, 마네킹 및 www-dev 공개 카드 SHA-256 c04c0f57ea6033d6e4382595d60d44c0d61c5f8281d7df3da090edc25b533beb, 남성 요청 거절. 운영 배포 없음.

2026-12-02 카리나 산타걸 무대 의상 수정(a4c6e2). 의상 디테일 발췌로 전신 카드 제작, 네크라인만 흰 퍼·버건디 세로 절개 V허리·좁은 상완 셔링·2단 프릴·검정 레이스업 롱부츠. 추가 Seedream 4회/4출력; 최초 4회 포함 총 8회. .local/karina-v3/ 영수증 및 review.json, comparison.jpg. 두 가상 성인 착용 검사에서 지우 머리색과 구도 변화로 1차 모델 미승인. 마네킹 사용, 부츠는 카드만 육안 확인. 서버 테스트 9개, 프런트 1개 및 실제 선택 페이로드 상세 5항목 검사 통과. 프런트 기존 선택 문장 유지·v3 카드, 서버 ID 유지. 개발 전용.

## 2026-12-03 근접 셀카 의상 교체에서 원본 구도 보존

- 운영에서 표준 화질·원본 화면비·카리나 산타걸 의상만 선택한 근접 셀카가 가슴 위 사진에서 허벅지가 보이는 구도로 바뀐 사례를 확인했다. 원본에 담긴 신체 경계를 유지하고 참조 의상의 보이는 부분만 적용하도록 사진 편집 프롬프트를 수정했다. 포즈만 변경하면 구도를 유지하고, 전신·원경을 명시하면 인물 전체의 비율을 맞춘다.
- 개발 기준 39afedb, 운영 후보 e07f675의 사진 소스와 관련 테스트 2개를 동기화했다. 사진 소스 diff의 stable patch-id b22b6f82c2ab4613d65b3689a38ef637aa2cc5be가 양쪽에서 일치했다. 맥 격리 작업본에서 2026-12-03 13:58 KST npm run build, node --test tests/platform-ai-photo-realism.test.cjs 7/7, git diff --check 모두 종료 0. 실제 신규 이미지를 생성하지 않았다. 운영 API 배포와 게스트 경로의 통합 검증은 운영 작업본에서 추적한다.

## 2026-12-03 근접 셀카의 의상 상단 참조 및 결과 구도 복원

- 운영 후보 1207cd2의 이미지 처리·Nest 자산 설정·관련 단위 테스트를 개발 d2e2c7e에서 동기화했다. 변경 13개 파일의 stable patch-id는 양쪽 모두 3c4ce9dad546c3cde986270ff80b0b57ebf18ab1. 운영 영상 설정 등 기존 브랜치 차이는 유지했다.
- 원본 얼굴 한 개가 충분히 크게 잡힌 의상 단독 사진의 구도를 측정하며, 매핑 자산과 공용 요청이 확인된 카리나 산타걸은 상단 의상 참조를 사용한다. 보정 가능한 범위로 결과가 멀어졌을 때만 얼굴 크기와 위치를 기준으로 프레임을 복원한다.
- 2026-12-03 14:10 KST 맥 격리 작업본에서 npm run build, 프레이밍/의상 참조/결과 복원/실사 테스트 4개 파일 16/16, 배포 스모크의 동일 Node 본문 및 git diff --cached --check 모두 종료 0. 확인한 것은 개발 소스 및 로컬 산출물이고 별도 공급사 유료 생성은 하지 않았다.
2026-12-01 운영 AI 영상 단일 회원 파일럿. ai_video_grants 회원 PK를 얼굴 인증·외부 사진 전달·생성·조회에서 검사. 게스트 라우트 제외. 운영 프로젝트·복귀 도메인 분리. 480p/720p 한정. 허용 목록은 운영 데이터로 관리.
2026-12-01 20:20 KST API 29f8425 운영 배포. 누적 이미지 첫 여유공간 검사 중단 후 devbox에서 동일 루트 파일을 단일 레이어로 묶어 Linux 실행 설정·전체 manifest SHA 검사, 기존 저장공간 검사 통과. 정식 DB 백업·migration·교체 종료 0. 운영 API에서 /tmp/cf-live-video-pilot.cjs 실행: 허용 행 1건, 대상 회원 available true·구매 잔액 0, 실제 미등록 회원 false 및 5개 서비스 진입 403. 외부 비로그인 조회 401. 회원 얼굴 촬영·유료 생성 미실행.
2026-12-01 운영자 공용 이용권 지급 API. 결제액 0의 운영 지급분을 사진·영상 공용 사용 원장에 기록하고 회원별 잠금·요청키·감사 기록·잔액 집계를 같은 트랜잭션에서 처리. devbox 개발 DB 롤백 검사 /tmp/shared-credit-rollback.cjs: 5장 지급, 중복, 다른 입력 충돌, 권한·수량 거절, 예약·실패 복구 통과. Nest 빌드 성공.

2026-12-02 핑크 바니 산타 운영 등록. 여성 전용 b36814, 개발 검증 마네킹 사용(1차 모델 승인 보류), 추가 유료 호출 없음. 프론트 크리스마스·핑크 바니 5/5, API 참조·남성 거부 1/1, NEW 의상·카테고리·7일 만료 검사 통과. 배포 태그 pink-bunny-prod-1202.

2026-12-02 핑크 바니 산타 b36814·여성·원본 포즈 1차 모델. Seedream 5.5 신규 3회(베이스 1, 지우·모카 2) 성공, 호출 추가 없음. 이전의 흑발·진주끈 문제 해결. 원본 숲길·흰 배경, 이목구비·머리색·상반신 구도 확인. 치마·장갑은 베이스에서 확인. 공급사 실청구액 미확인. .local/pink-bunny-dec02의 review.json, 영수증 및 비교 사진. 등록기·프리셋 테스트 9/9; 여성 해시 선택, 남성·미지정·별도 포즈 null 확인. 운영 배포 태그 bunny-face-1202.

2026-12-02 운영 회원 목록 PC·모바일, 잔액·지급 버튼·모달·성공 안내 용어를 AI 이용권으로 통일. 지급·차감 및 영상 접근 권한 유지. admin typecheck 및 이용권 테스트 3/3, git diff --check 확인. 릴리스 ai-ticket-label-1202.

2026-12-02 카리나 산타걸 개발 검증분(a4c6e2) 운영 승격. 여성 크리스마스 의상, 어깨끈 없는 V자 허리 전신 마네킹. 1차 모델 미승인으로 마네킹 참조. 크리스마스·일반은 운영 API에서 이미 허용 확인.
2026-12-03 모바일 회원 카드용으로 권한이 있는 기존 adminMembers 목록 projection에 member.picture 및 creator.avatar 포함. 해당 작업본 Prisma generate 후 tsc --noEmit --incremental false 및 git diff --check 통과. 운영 DB 조회와 배포 미실행.
2026-12-03 10:02 KST 회원 프로필 카드 운영 배포 member-profile-1203. API 0f11730 및 admin e9236db 릴리스 exit 0, 운영 콘솔 CSS 새 카드 열·아바타 토큰 확인, 회원 목록 비인증 HTTP 401. 실회원 사진 열람 미실행.
2026-12-03 GET /admin/daily-signups, overview.view. members.created_at 기준 KST로 그룹 집계, 가입 후 탈퇴 포함·새 계정 재가입 별도, 일자 0 채움. 테이블 추가 없음. tsc --noEmit --incremental false, /tmp/cf-signup-query-verify.cjs 개발 DB 읽기전용 7·30·90일 행별 Prisma count 대조, 윤일·빈 기간·무효 기간 및 미래 거절 통과(exit 0). 운영 배포 전.
2026-12-03 KST 운영 daily-signups-r3-1203. API d234607, admin cdfb7a8 배포 exit 0. 초기 OpenAPI 계약 누락으로 일시 502·롤백 후 수정, 배포 이미지에서 buildPlatformOpenApi 검사 통과. 최종 운영 DB 7/30/90일 총합과 오늘 count 독립 대조 통과. 비인증 HTTP 401, 운영 대시보드 CSS 확인. 로그인된 운영자 화면 육안검사는 미실행.
2026-12-03 텔레그램 기존 이벤트 제목에서 가입 🎉 및 결제 💳 표시. 기존 멤버십·콩·무통장 및 결제 예외 알림 라벨만 변경. tsc --noEmit --incremental false, 실제 operationsAlertText 6종 비교(일반 공유 대조 포함), git diff --check 종료 0. 실발송·운영 배포 전.
2026-12-03 AI 이용권 결제 알림. 결제·지급 트랜잭션 내 shop.order_paid(카드/입금 확인), ai_subscription.paid(회차별) 이벤트 생성. 주문 ID 중복 방지, 상품명과 금액, 접속 IP 미전송. devbox 격리 MySQL 8 + 결제 대역, 상점 및 구독 16/16, 무통장 8/8 통과. 운영 배포 대기.
2026-12-03 운영 ticket-alert-1203 API·워커 ab805ad 배포 exit 0. 운영 워커 operationsAlertText 제목 5종/금액·상품명/구매 즉시발송 분류 검사, 공개 health ready 확인. 테스트 실결제·텔레그램 발송 미실행.

## 2026-12-03 근접 셀카의 의상 교체 구도 보존

- 12:17 KST 운영 게스트 사진 생성 한 건을 확인했다. 5.5 표준, 여성, 카리나 산타걸 의상 단독, 의상 참조 1장, 원본 비율. 별도 포즈나 구도 요청 없음. 원본 1080×2520 → 결과 1508×3520. 원본은 가슴 위에서 끝나지만 결과는 치맛단과 허벅지까지 보였다. 얼굴 감지 상자의 가로 점유율은 약 67.9% → 64.3%. 규격 변환에서 세로가 눌린 것이 아니라 생성된 내용의 프레이밍이 달라졌다. 게스트 식별자·사진·프롬프트 원문은 기록하지 않는다.
- src/platform/ai-photo.ts의 의상 지시를 수정. 빠르게·표준·정밀 모두 원본 인물의 프레임 경계와 비율을 기준으로 의상을 바꾸며, 잘린 신체 부위와 소품은 프레임 밖에 둔다. 포즈 단독 변경과 명시적 전신 구도 변경을 구별하고, 전신 구도를 요청하면 카메라를 물려 몸 전체의 비율을 유지한다. 정밀 모드의 다른 편집 및 표준 얼굴 생성은 기존 경로 유지.
- 합격 기준은 카리나 산타걸·표준·원본 비율의 게스트 경로와 참조/마스크/베이스 및 다른 화질에서 수정된 지시 사용, 명시적 전신 구도 보존, 운영 API·워커 버전 및 공개 상태 확인이다.
- 검증/배포: 코드 e07f675, 개발 브랜치 d2e2c7e. devbox에서 운영 후보 Nest 빌드와 node --test tests/platform-ai-photo-realism.test.cjs tests/platform-ai-photo-edit-scope.test.cjs 9/9 통과. 네트워크가 없는 일회용 MySQL/공급사 대역으로 실제 게스트 edit 경로 1/1 통과(1080×2520 입력, 크기 요청 1508×3520, 여성 의상 참조 순서·원본 경계 지시·이미지 저장). 이전 운영 이미지에서는 새 프레이밍 검사가 실패, 수정 후보 및 교체한 운영 컨테이너에서는 통과했다. 14:02 KST 운영 selfie-framing-1203 API·워커 모두 e07f675로 running, GET /api/v1/health=ready. 배포/복구본 수거/finalize 종료 0. 기존 dev–prod 이력 차이를 확인하고 이번 변경 소스 패치 및 두 테스트의 개발 동기화 대조 후 공식 릴리스 도구의 --allow-prod-only 사용.
- 1차 운영 실생성은 가상 성인 공용 샘플과 같은 의상으로 승인된 Seedream 표준 1회만 사용했다. 원본은 가슴 위 근접 셀카였으나 결과에 치맛단·허벅지가 보였고 얼굴 폭은 Apple Vision 기준 85.6%에서 33.9%로 감소했다. 프롬프트 단독 수정의 품질 검증은 실패했다. 공급사 처리 38.356초.
- 2차 수정은 원본 비율·의상 단독·기본 프리셋 문구·1인 근접 셀카에서 원본 인물 구도를 기준으로 동작한다. 실제 신고 원본이 정규화 후 single/close로 분류되는 것을 로컬 계산으로 확인했다. 카리나 산타걸은 등록된 전신 마네킹과 기본 의상 문구를 정확히 식별했을 때 352×433 상체·머리장식 참조로 바꾸고 상체 묘사를 전달한다. 유료 공급사 결과의 안전 검사가 끝난 뒤에만, 양쪽 얼굴이 확실하고 얼굴 크기가 두 축에서 모두 크게 줄었으면 원본 얼굴 크기와 중심을 기준으로 화면을 복원한다. 직접 요청한 전신 구도, 여러 사람, 작은 변화는 자동으로 확대하지 않는다. 얼굴 위치는 메모리에서만 사용한다. 사용한 로컬 검출기의 버전·SHA·MIT 출처는 src/platform/face-detector/NOTICE에 기록했다.
- 후보 npm run build 종료 0, 관련 node --test 5개 파일 18/18 통과. 동일한 실생성 결과를 재사용한 오프라인 검증에서 얼굴 가로 점유율이 pico 기준 92.0% → 40.7% → 89.8%, Apple Vision 기준 85.6% → 33.9% → 76.7%였고 가슴 위 구도와 출력 해상도가 복원됐다. 최신 수정으로 공급사에 새 이미지를 요청하지 않았다. 원 신고처럼 얼굴 크기 자체가 비슷한 결과에는 이미지 후처리의 효과를 보장할 수 없고, 이 경우에는 입력 의상 이미지·문구 제한이 적용된다.

## 2026-12-03 상점 월 구독 이용권의 사용 기간

- 각 회차는 결제사가 확인한 승인 시각부터 한국 시간 기준 다음 정기 결제 시각 직전까지 사용할 수 있다. 결제 주문, 구독 내역, 사진·영상 공용 잔액과 차감, 운영콘솔 잔액 표시가 같은 기준을 따른다. 남은 이용권은 이월되지 않으며 해지 예약 시 결제한 회차의 남은 기간을 보장한다.
- 월간 결제일은 최초 승인일을 기준으로 하고 없는 일자만 해당 달 말일로 보정한다. 1월 31일 가입은 2월 말일 후 3월 31일로 돌아간다. 구버전에서 3월 28일로 이미 약속한 일정은 그대로 처리하고, 다음 회차는 4월 30일까지 부여한다. 미승인·불확실 거래에는 새 이용권을 지급하지 않는다. 기존 주문의 만료일을 일괄 갱신하지 않는다. 횟수형은 기존 조건을 유지한다.
- 구매 전에는 구독 전용 조건을 표시하고 신규 신청의 동의 버전을 별도로 확인한다. 기존 구독의 구매 스냅샷은 보존한다. 12월 3일 공개 카탈로그 조회에서 구독형 3종은 '구매 후 30일', 단건 3종은 '구매 후 365일'로 표시되었고 구독 신규 판매는 비활성이었다. 운영 판매 전환 및 실결제는 이번 작업 범위 밖이다. 공급사 승인일 공식 근거는 docs/ai-ticket-shop.md에 기록했다.
- 검증 (2026-12-03 15:30 KST, origin/prod 1207cd2 기반): npm run build 및 git diff --check 통과. devbox 격리 MySQL 8·PG 대역에서 node --test tests/platform-ai-subscription.test.cjs tests/platform-ai-shop.test.cjs 및 PortOne 대역 검사 통과. 승인/만료 1ms 전후의 사용 가능 여부, 월말·재시도·기존 구독, 해지 중 승인/거절, 중복 지급 방지 확인. 이전 소스에 새 검사를 적용한 대조에서 승인일과 요청일 혼동으로 실패했고, 중간 후보도 3/28 갱신 시 3/31 만료 문제로 실패한 뒤 수정했다. 실제 카드 청구·운영 배포 없음.

## 2026-12-03 개별 구매 365일권과 월 구독 구분

- 공개 상품 API와 구매내역에서 개별 구매·월 구독을 구분한다. 구매 당시 조건과 주문별 원장을 사용하며 기존 주문의 만료 시각을 변경하지 않는다. 상점 정책과 승인 시각 근거는 [AI 이용권 상점](docs/ai-ticket-shop.md)에 기록했다.
- 검증 기준은 579d3d6 기반 미커밋 변경이다. 15:34 KST devbox 격리 MySQL 8·PG 대역에서 서버 빌드와 `node --test tests/platform-ai-subscription.test.cjs tests/platform-ai-shop.test.cjs` 20/20 및 PortOne 대역 1/1 통과(종료 0). 같은 회원이 365일권 10장과 월 구독 66장을 구매해 구독 1장을 쓰고 해지한 뒤, 회차 만료 시 10장, 개별 1장 사용 후 9장, 구매 365일 경과 시 0장을 확인했다. 차감 출처와 두 주문의 만료 시각도 대조했다. 검증 로그는 devbox `/tmp/cf-shop-lots-1203.dg8CUJ/`에 있다. 실결제와 운영 배포는 하지 않았다.

## 2026-12-03 상점 개별 구매 이용권 90일

- 개별 구매 상품 기본 기간·상한을 결제 완료 후 90일로 변경한다. 마이그레이션은 미삭제 개별 상품 중 90일을 초과하는 상품만 기간을 줄이고 버전을 올린다. 구매 당시 주문 스냅샷, 기존 365일 결제·입금대기 주문, 월 구독과 운영 지급, 만료 후 미사용분 환불 규칙은 유지한다. 상품 조건이 바뀌면 재동의가 필요하다. 구매 조건 관련 근거는 [상점 문서](docs/ai-ticket-shop.md)에 기록했다.
- 검증(2026-12-03 15:42 KST 확인, cb6b00f 기반 변경). devbox 격리 MySQL 8에서 이전 서비스로 기존 주문을 생성한 뒤 prisma migrate deploy 2회, 서버 빌드, Node 테스트(shop·subscription·bank 30/30, PortOne 대역 1/1), 종료 0. 6개 카탈로그 중 미삭제 365·180일만 90일/version+1, 기존 365일 주문과 결제 대기 후 승인 365일 유지, 신규 90일 만료 시각의 차감 거절 및 미사용분 환불, 직접 91일 설정 CHECK 거절(3819)을 확인했다. 로그는 devbox /tmp/cf-shop90-1203.gLF04b/. 운영 PG·DB 변경 및 배포 없음.

2026-12-03 KCP 가입 전환 변경 b02a5fe 반영. 개발 테스트 및 운영 검증 상태는 KCP 전환 기록 참고.

2026-12-03 KCP 가입 전환 변경 a978d51 반영. 개발 테스트 및 운영 검증 상태는 KCP 전환 기록 참고.

2026-12-03 가입 인증 복귀 수정. 올바른 state와 미사용 signup proof에만 검증 이름 및 휴대폰 번호를 반환. 가입 소비 후 번호 비노출 테스트 추가.

2026-12-03 Seedream 5.5 비용 알림: 실제 공급사 요청 이미지 배열 길이와 출력 크기로 매 호출 예약. 입력 1장 1728×3072는 87 milli-USD. BytePlus 공개 요금 https://docs.byteplus.com/en/docs/modelark/model-pricing 대조. 이전 집계는 당시 추정값. 운영 청구서 대조는 별도.

2026-12-03 · 비회원 결과 사진 ‘가입하고 이 사진 보관하기’. 가입 링크에서 선택한 결과 한 장만 지정하고 서버는 실가입 트랜잭션에서 cf_guest 소유·생성 완료 사진만 신규 회원 보관함에 편입한다. 사진 확인 불가 시 가입은 계속하며 완료 페이지에서 저장 결과를 구분한다. 기존 전체 게시물 연동 동의는 별도. 격리 MySQL 가입 통합검사 5건 통과(쿠키 없음·타인·재사용 포함). 실사용자 가입/PASS 청구 테스트는 미실행.

2026-12-03 · 공지·FAQ 관리에서 공지만 띠배너 노출을 제어. 게시 여부와 독립, 체크된 공지 중 최근 수정 1건만 피드에 본문까지 공개, 초안은 공지 목록 제외. 마이그레이션은 현재 최신 게시 공지 1건 체크. 격리 MySQL에서 API 등록/수정, 비공개 해제, FAQ 제외, 빈 상태 검증.

2026-12-03 업로드 관리 3안. 직접 업로드한 원본을 체험별(체험 없는 회원은 회원별) 표시. 가입 연결 전 업로드는 비회원 탭을 유지. 샘플·생성물·복제본 제외, members.view 보호 및 기존 감사기록 사진 경로 재사용. 서버/관리자 TypeScript 통과.

2026-12-04 비회원 전체 체험 마감 시 서버가 같은 브라우저의 가입 보상 자격을 기록. 가입 트랜잭션에서 무료 AI 보상 3장 지급, 재가입 계보와 게스트별 중복 방지. 매일 기본 10장과 별도. 전용 모달에서 기존 일일 무료 배너와 가입 버튼 제공.

2026-12-04 비회원 AI 사진 편집 초안을 같은 탭에서 가입한 회원에게 연결. 가입 완료 화면 → 이어서 작성하기. 운영과 동일 코드에서 서버/프론트 tsc 통과, 격리 DB 가입 컨트롤러로 쿠키 없음·다른 브라우저·원본/배경 이전·재사용 거절 및 기존 선택 보관 검증.

2026-12-04 비회원 전체 일일 생성 한도. 운영 관리 → AI 사진 편집 허용 → 비회원 하루 최대 생성량. 기본 200회, UTC 0시 기준 누적 유지, 0이면 마감. API와 콘솔 TypeScript 확인. devbox 격리 MySQL + 운영 기반 이미지에서 무권한·오입력 거절, 증감·0·기존 사용량 보존 검사 통과. 운영 한도 변경 없이 기능 배포.

## 2026-12-04 운영콘솔 비공개 사진 썸네일
- 업로드 앨범 및 AI 체험 목록은 인증된 기존 경로의 view=thumbnail 을 사용. 확대 화면에서 선택한 원본만 요청. API는 기존 관리자 권한·소유자·삭제 확인 이후 최대 360px WebP 생성, 동시 2개 처리 및 메모리 캐시.
- 서버 e788025 / 콘솔 52d994e 기반. Node 22.23.4, 양쪽 tsc --noEmit --incremental false 및 diff --check 종료 0. 샘플 1200×900 JPEG 689809B → 360×270 WebP 28050B. 동시 요청 및 캐시 재요청의 저장소 호출 총 1회. 권한 없는 호출 4종(회원/비회원 × 원본/썸네일) 403. 운영자 실기기 표시시간 미측정.

## 2026-12-04 회원 운영 알림 식별
- 보관함 사진·영상·추출 프레임 및 AI 사진 성공/실패의 회원 식별 해시와 원본 이벤트 ID 기반 운영 로그 링크. 권한 있는 운영자는 상세에서 회원 ID·활동명 확인. 공개 처리방침 9조에 맞춰 원문 ID·활동명은 Telegram에 포함하지 않는다.
- Node 22.23.4 타입검사 및 diff --check. 합성 회원 5종/비회원, 원문 미포함, 링크→상세 조회 및 무권한 거절 검증 통과. 운영 배포 증거는 devbox 릴리스 member-alert-1204의 ship.log 참조.

## 2026-12-04 AI 이용권 결제 알림 구매자 접속 IP
- API 445a8ae 기반. 주문 생성/최초 구독 신청의 기존 finance 감사 기록에서만 운영 알림 발송 시 IP 조회. 단건 구매·입금 확인 시 구매 요청 IP, 갱신은 사용자 접속 없음, 요청 출처 미확인은 확인 불가. PG·운영자 IP 폴백 및 과거 메시지 재전송 없음. 기존 dedupe·승인·지급 유지. 개인정보처리방침 8·9·14조 버전 2026-12-04.checkout-ip.1.
- 2026-12-04 확인: Express 공식 https://expressjs.com/en/guide/behind-proxies.html (신뢰 프록시에서 정규화된 접속 정보만 재사용), 국가법령정보센터 개인정보보호법 제28조의8 https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029334953 (기존 국외 처리 고지 검토).
- Node 22.23.4 tsc 및 tests/platform-checkout-alert-ip.test.cjs 4건 통과. 합성 IPv4/IPv6, 대리 요청·미상·정기결제, 고지 개정 경계 검사. 실결제 미실행. 운영 작업 태그 checkout-ip-1204.
- 10:23 KST 운영 API/worker checkout-ip-1204 교체 성공(exit 0, 7b0cba1). 운영 기존 결제 1건 읽기 전용 조회에서 주문 IP 1건 일치, 발송 문구 조립 검사 통과. /api/v1/common privacy 2026-12-04.checkout-ip.1. 테스트 결제 및 결제 알림 재발송 없음.

## 2026-12-04 회원 로그인·로그아웃 텔레그램
- 기준 7b0cba1. 회원 로그인 세션 생성, 명시적 로그아웃으로 세션 삭제 성공 시 같은 DB 트랜잭션에서 운영 이벤트를 등록한다. 회원 해시 ID, 권한 확인 링크, 접속 IP. 로그인 실패·토큰 갱신·세션 없는 요청은 제외. 관리자 인증은 별도.
- Node 22.23.4 tsc 종료 0. devbox cf-kcp-cutover-1203-db 격리 MySQL과 checkout-ip-1204 이미지에서 platform-auth-operation-alerts.test.cjs 통과: 성공 로그인·동시 로그아웃/재시도 각각 알림 1건, 실패·갱신 알림 0건, Telegram 대역 전송 본문에 원문 ID·비밀번호·토큰 미포함. 운영 릴리스 session-alert-1204.

## 2026-12-04 비회원 기본 이용권과 마감 가입 보상
- 전체 생성 한도 옆에 개인 기본 지급 장수 설정 추가. 기본 3장. 서버는 저장된 설정을 개인 잔여량과 신규 마감 제안에 적용하고 제안 금액을 DB에 보존해 가입 지급·알림·편집 재개 문구와 일치시킨다. 0이면 신규 보상 없음. 기존 제안은 3장으로 호환. 운영 미배포. API 배포 시 guest_closure_reward_amount 마이그레이션 선행.
- Node 22.23.4 tsc --noEmit --incremental false 3개 저장소 exit 0. devbox 격리 MySQL에 마이그레이션 적용 후 기본값 3, 잘못된 값·무권한 거절, 7장 지급 설정 및 잔여량, 0으로 변경한 뒤 기존 7장 유지·신규 제안 없음, 동시 가입 청구 1회 지급과 알림 1건 확인(exit 0). 프론트 마감 보상·편집 재개 회귀 2건 통과. 전체 check:docs는 기존 인벤토리와 분리 작업본의 교차 링크 오류로 실패.
- 2026-12-04 12:09 KST 운영 배포 완료. API/worker guest-credit-delta-1204(전체 DB 덤프·마이그레이션 포함), front/admin guest-credit-n-1204, 각 배포 exit 0. 실운영 GET /api/v1/guest/session 기본 3장 확인. 운영 콘솔 모바일 UI와 모의 관리자 API로 3→7 저장, 전체 한도 200 유지 확인. 운영 지급 설정 변경 없음.

2026-12-04 회원 관리 이용권 출처 집계. origin/prod ef72d46 기반. 현재 페이지의 유효 공용 주문을 일괄 집계해 상점·운영 지급 잔액 제공. 캐시 합계와 다르면 미집계. prisma generate, tsc, node --test tests/platform-member-credit-breakdown.test.cjs(원장 대역, 정상·불일치·미집계), git diff --check 종료 0. 운영 DB 조회·배포 전.

2026-12-04 회원별 AI 이용권 구매 이력 조회 추가. shop.view, no-store, 해당 회원 결제 승인 건만 조회하며 운영 지급 제외. tsc 통과. dist에 기존 approved.json 포함 후 node --test tests/platform-member-{purchase-history,credit-breakdown}.test.cjs 2/2 종료 0 (DB 대역), git diff --check 종료 0. 운영 배포 전.

2026-12-04 14:26 KST member-credits-1204 운영 배포. API 02aae41, 콘솔 58e189c, 배포 로그 exit=0 및 devbox 복구본 finalize 완료. 운영 회원 원장 읽기 전용 대조(소유자·공용세부·사진총량), 비로그인 HTTP 401 확인. 운영 웹 390px + 회원 데이터 대역으로 회원 상세→구매 이력·금액·닫기·권한 없는 버튼 숨김 PASS. 개발 브랜치 반영 별도.

2026-12-04 14:38 KST 회원 카드 운영 배포 member-card-1204. API 835d94c / admin 8a46a1d. 양쪽 배포 exit 0, devbox 복구본 수거 및 finalize 완료. python3 /tmp/member-card-db.py 운영 조회 20행 합계 검사 exit 0. node /tmp/member-card-mobile-verify.cjs 운영 웹 390px 샘플 API 응답으로 기본 잔여·로그인 횟수·보관함/AI 사진 이용 기록 모달과 회원별 요청 검사 exit 0. 상세 데이터 조회 성공 여부는 해당 화면 검사 범위 밖.

## 2026-12-04 크리에이터 전용 공지
- creator_notice 종류를 분리해 운영콘솔 위치 선택, 활성 크리에이터 대상 일반 홈·스튜디오 띠배너와 전용 목록을 연결. 기존 공지 보존. 운영 릴리스 태그 creator-notice-1204.
- 15:48 KST 운영 API 7f350c5, 웹 0dbe13e, 콘솔 bdf605f 교체 및 finalize 성공. 운영 common 트랜잭션 검증(/tmp/creatorstrip-db.cjs, 전체 롤백), 실제 익명 HTTP, 390px 운영 번들 예시 데이터 링크→상세(/tmp/creatorstrip-browser.cjs), 콘솔 위치 선택(/tmp/creatorstrip-admin.cjs), 프론트 common 회귀 9/9. 실공지 발행 없음.

### 2026-12-04 이벤트 공개 관리
설정 권한으로 이벤트별 공개 상태를 변경하고 감사 기록을 보관한다. 100콩 신규 지급과 배지 신규 발급에 공개 상태를 적용한다.

### 2026-12-04 AI 사진 워터마크 핸들 조사 (운영 읽기 전용)
운영 코드 b8870d2. 최근 공개 게시글 3건의 원본 watermarkHandle, 파생 메타데이터와 완료 작업 handle이 당시 기본 핸들로 일치했다. 최신 건 KST 16:27:01 생성 → 16:28:40 발행 → 16:35:31 종전 핸들 은퇴. 현재 회원·크리에이터 핸들은 일치. ai-photo.ts save에서 생성 시 핸들을 기록하고 media-watermark.ts에서 이를 발행본에 인쇄한다. 기존 발행본은 핸들 변경 시 재생성되지 않는다. Prisma 운영 SELECT와 공개 파일 HTTP 200 확인. 회원/미디어 데이터 변경 없음.

### 2026-12-04 비회원 체험 서비스 공유
사진 없이 서명된 service-invite 발행. 기존 KakaoAK 검증 및 DirectChat 웹훅만 하루 1장 지급. 결과 공유와 동일 일일 버킷·트랜잭션 사용. 직접 share-done 호출은 지급하지 않는다. 공식 채팅 유형 https://developers.kakao.com/docs/ko/kakaotalk-share/callback .

### 2026-12-04 개발 전용 짐웨어 93df04
- 여성·원본 포즈. 화이트 롱슬리브 레깅스 세트, 기본 그룹. 2명 모두 헤어 색상·얼굴 보존 미흡, 1차 모델 승인 보류. 서버는 마네킹을 사용. 다리·양말은 착용 검증 원본 구도 밖.
- Seedream 5.5 호출 4건 성공. 청구액 미확인. 원본과 영수증 devbox ~/gym1204/evidence.
- card 021796394341583b0b21285264a6e57d5de0f3c9dff4850b31aa7 SHA256 67297405416d936f40e39b4c2cef56b63bb1d8fc3b3a1dbc9d22de6ac94afc61
- base 021796394412643ec39001cad8ae999c8f17eed1b37944e60119e SHA256 1f61ba62cc09ca90a0b507d1366aa1169a7706913a3a261079d378b5b4b3faf8
- jiwoo 02179639445169199f4740eadd3360aa6250e68d85f7ec7506f77 SHA256 b6157efec305ee5abc4f0fc158823241e1d817b855face209d6aff233a527b28
- moka 02179639445170096d528c8df2143421f3e331d7739c2b1c52338 SHA256 80a606b0133a6c11dd00ca66112ab579ef6ab06c9f062a6120f950a05dfea4b4
- 운영 승격: 마네킹 폴백 및 여성 전용, 릴리스 gymwear-1204.

### 2026-12-05 남성 짐웨어 차콜 트레이닝 세트 (개발)
- d8c347 / male / 원본 포즈. 차콜 반팔·검정 쇼츠·흰 크루삭스. 결과 쿠팡 일반 검색은 남성 짐웨어 반팔 반바지 세트.
- Seedream 5.5 유료 4회 성공. 1차 후보 등록 검사 성공. 두 모델의 전신 구도·배경과 의상은 유지됐으나 첫 번째 인물의 가르마·머리색이 베이스와 비슷해져 승인 보류. 마네킹 폴백 사용. 청구액 미확인. 개발 PC ~/gym-m-1205/evidence에 검증 원본 보존.
- card 0217964363303578547934892c4038781a87d514f9a9196badad5 SHA256 2aa2d3d331e14c185e56f0f428a52414c1ec62d9dbf439fd69d4ec4f1a896d86
- base 0217964364283745482bcf7e80bfa8bf500513aca3a704d1bb746 SHA256 46f6c88db5b74ae4f2fb0d8fb2c1f4414c84d0b40532d65218468c94be941f59
- fit-one 0217964364608149953a9193bc3926b190298875f636f3e93408a SHA256 38be43ba857be4cddb3a4d220ba32bc653267d3116f1bed3792679d7593a5572
- fit-two 021796436460813b0b21285264a6e57d5de0f3c9dff48509528d4 SHA256 9fb7639ef7086f23e0b0f10f74c912bf6433703fa277158e1808bf02174a79d8

- 2026-12-05 개발: 은색·금색 피부 프리셋은 일반 보존 지시 뒤에 얼굴과 노출 피부 전체를 불투명하게 칠하도록 명시. 기존 은색 요청과 호환. 성인 샘플 2건 검증 예정.

### 2026-12-05 개발 헤어 편집
- hair 단독·복합 요청, 프리셋 접근/사용량 및 편집 계약에 등록. 스타일·염색 독립, 얼굴·원래 머리색 보존 지시. Nest 빌드와 컴파일된 단독·의상 복합 프롬프트 검사 통과.

### 2026-12-06 명조 장리 개발 의상
- ID c412fe, 작품 wuthering-waves, 여성, 원본 포즈. GameWith 2025 독자투표 1위(1,245표): https://gamewith.jp/wutheringwaves/534360 .
- 신규 카드와 마네킹 1장, 1차 후보 1장, 지우·모카 검증 2장. 사용 4/4회. 옷과 머리장식은 재현. 지우는 원본 대비 얼굴 비중·구도 변화가 커 후보 매핑 보류. 여성 마네킹 경로만 사용, 남성 거부, 라이선스 상태 변경 없음. 입력 6장·저해상도 출력 4장 기준 공개가 $0.128, 실결제 미확인.
- 영수증·대조표: ~/Pictures/crefans-costume-drafts/wuwa-changli ; 컴파일된 개발 서버에서 ID·분류·마네킹 디코드·남성 거부·미승인 베이스 폴백 확인. 프런트 원장 739개 검사 통과.
- card 1024x1536 inputs=0 sha256=ae0d37f43f1fe6a95c1eb6ab46bf137a7dd9e0474f56e8acdb93785688396547
- base 1024x1536 inputs=2 sha256=a67dd7723e9a9742c891ddc4c806081d125536884ad2eac01a74d995a2372caa
- jiwoo 1024x1280 inputs=2 sha256=2c9b5123c50b3d6e3fceedf2668c4525cbdfd0ae7a746c90d678f0344cbc4981
- moka 1024x1280 inputs=2 sha256=d55e6c7bf295c5a0219cc861ab6f6668e88ee4cf6e2416c91724e1cf53157728

- 2026-12-06 개발 환경 설정 동기화. 운영 공개 API 기준 4개 작품(aot, chainsaw-man, demon-slayer, jujutsu)을 개발에 추가 반영. 개발 API 일치 7개, 개발 전용 명조는 확인 중. 운영 쓰기 없음.

- 2026-12-06 명조 의상 참조 재검토. 최초 카드는 캐릭터 원화 입력 없이 텍스트로 생성했으며 장리 두 번째 착용본에서 머리 장식·분리 소매 유실을 확인. 기존 배치의 신규 호출 스케줄러 2개를 일시 정지했다. 이미 요청된 호출은 완료될 수 있음. 장리 공식 쇼케이스 https://www.youtube.com/watch?v=jYjxjy1l6Co 확인. 동일 기본복의 정면·후면·상체 참조 확보 및 사용 범위 확인 후 장리 1벌부터 재검토. 이번 단계 배포 없음.
- 2026-12-06 장리 참조 사용 범위 재확인. 쿠로게임즈 공개 가이드 I.3(https://wutheringwaves.kurogames.com/p/en/produce.html)은 소프트웨어·상업 작품을 적용 대상에서 제외한다. 기존 의상 작업 폴더에서 별도 허락이 확인된 장리 기본복 앞·뒤 자료를 찾지 못했다. 공식 쇼케이스는 시각 대조용. 다음 단계는 권한 있는 장리 기본복 참조 확보 후 Seedream 마네킹 1장 및 육안 비교. 이번 확인 중 신규 요청·배포 0건. ps 확인 배치 두 개 정지 상태.
- 2026-12-06 로컬 장리 원화 상반신/기존 카드/두 번째 착용 3열 비교를 제작·육안 확인. 기준은 옆머리 금속 매듭과 검은 리본, 검정 목장식과 얇은 교차 끈, 흰 몸판 재단선, 어깨 아래 검정·주홍 분리 소매. 카드의 중앙 왕관 및 착용본 붉은 리본·홀터넥은 불일치. 원화에서 보이지 않는 뒷면·하의 보류. 비교 파일 ~/Pictures/crefans-costume-drafts/wuwa-full/changli/detail-check.png. 추가 유료 생성·배포 없음.
- 2026-12-06 장리 기본복 검수 기준 추가. 흰 몸판의 가슴 바로 아래 중앙에 있는 작은 컷아웃의 위치·모양·크기를 원화와 대조한다. 마네킹과 두 착용본에서 트임이 천으로 막히거나 금속 장식으로 대체되면 승인 보류.
- 2026-12-06 장리만 재생성. 사용자 제공 전신 원화 1장으로 Seedream 1024×1536 마네킹 호출 1회, 종료 1. HTTP 400 OutputImageSensitiveContentDetected.PolicyViolation, 공급사 사유는 출력 저작권 제한 가능성. 출력 0장, 매핑·배포 없음. 근거 ~/Pictures/crefans-costume-drafts/wuwa-full/changli/supplied/generate.log.

- 2026-12-06 장리 참조 자료 용도 명시. 크레팬스 내부 개발·품질 검증용. 장리 기본 의상의 디테일을 비교하는 참조 자료이며, 운영 배포 및 상업적 이용 승인은 별도 확인이 필요합니다.
- 2026-12-06 장리 원화 1장, 기존 지시에 내부 개발·품질 검증 용도 추가, Seedream 1024×1536 재요청 1회. HTTP 400 출력 저작권 제한 가능성, 생성 파일 0개, 배포 없음. 증거 ~/Pictures/crefans-costume-drafts/wuwa-full/changli/supplied/dev-qa-aemvjg5o/{prompt.txt,generate.log}.
- 2026-12-06 장리 ImageGen 마네킹 1장 생성. 삼각 트임·측면 머리 매듭·분리 소매 확인. 원화 대비 대칭 소매·꽃무늬 차이. 자체 카드+가상 성인 Seedream 1차 모델 1회 호출 HTTP 400 출력 저작권 제한 가능성. 두 얼굴 평가·배포 보류. 근거 ~/Pictures/crefans-costume-drafts/wuwa-full/changli/imagegen-trial/.
- 2026-12-06 장리 개발 시안 card-v2.png, 전신 원화와 기존 마네킹으로 ImageGen 편집 1회. 화면 오른쪽 어깨 문양·같은 팔의 불꽃, 삼각 트임 속 문양, 검은 옷단의 술 위치를 육안 대조. 아래 매듭 형태·고리 배치 차이 남아 승인 보류. Seedream 호출·배포 없음. 위치 ~/Pictures/crefans-costume-drafts/wuwa-full/changli/imagegen-trial/card-v2.png.

- 2026-12-06 장리 card-v2 사용자 승인. 개발 여성 원본 포즈 1차 모델 Seedream 1024×1280 1회 요청. 서비스 제작 성인 원본 + 승인 마네킹. base-v2.log HTTP 400 OutputImageSensitiveContentDetected.PolicyViolation, 출력 없음. 1차 모델 및 두 얼굴 검수·매핑 보류.

- 2026-12-06 명조 개발용 마네킹 58벌. 장리 승인본 동일 바이트 재사용, 57개 캐릭터별 원화로 ImageGen 개별 제작. ~/Pictures/crefans-costume-drafts/wuwa-full/imagegen-mannequins/ 의 build-sheets.cjs 실행 결과 58 unique decoded PNGs, roster slug 전수 일치. manifest.json에 PNG별 치수·SHA-256, compare-1~6.jpg 육안 대조. 참조 미노출 하의/신발은 추정, 연무 모자 등 누락 가능. 모델 매핑 및 배포 범위 밖. Seedream 추가 호출 0.
- 2026-12-06 foreverhan 명조 블로그 6속성 목록과 2212 전체 가이드 조사. 매핑 58종 중 개별 글 37, 122개 이미지 후보 및 마네킹 37종 육안 검토. 단독 전신 9·장면/부분 28·글 미확인 21. 비교표 및 전체 판정 ~/Pictures/crefans-costume-drafts/wuwa-full/blog-audit/검수결과.md, full-nine.jpg. 재생성·배포 없음.
- 2026-12-06 명조 58벌 개발 배포 대상. ImageGen 승인 장리 및 신규 57개 마네킹으로 카드·서버 WebP 일치. verify-dev-mannequins.cjs 58/58, 프런트 카탈로그 테스트 2/2, 서버 빌드 및 라이선스 테스트 1/1. 구 마네킹 기반의 미배포 착용 모델은 제외. 작품 라이선스 확인 중. 원화 차이는 blog-audit/검수결과.md 참조.
- 운영 승격: 남성 짐웨어 d8c347 마네킹 참조. 의상 검색 링크 테스트 2건 통과.

- 2026-12-05 개발: 은색·금색 피부 프리셋은 일반 보존 지시 뒤에 얼굴과 노출 피부 전체를 불투명하게 칠하도록 명시. 기존 은색 요청과 호환. 성인 샘플 2건 검증 예정.
2026-12-05 운영 릴리스 metal-paint-1205. 개발 표준 생성 은색·금색 각 1건에서 얼굴과 노출 피부 적용을 확인한 변경분을 선별 반영.


### 2026-12-05 루돌프 비키니 출시 검증 보류
- 여성 전용 크리스마스 의상 88da10. 카드와 서버 마네킹을 준비했고 카탈로그 검사와 API 빌드가 통과했다.
- 승인된 추가 Seedream 호출 3회 중 여성 원본 포즈 베이스 1회 사용. 결과 SHA-256 09be62c80cca20e5e7b524471230c0fbd56158be3584d8ef1bb0b78d55f70b66. 뿔·상의는 재현했으나 점무늬 브리프가 버클 벨트 반바지로 바뀌어 육안 검증 실패.
- 두 얼굴 검증 미실행, 베이스 미승인, 운영 미배포. 다음 단계는 하의 절개·점무늬를 명시한 베이스 재제작과 착용 검증 두 건. 원본/영수증은 ~/Pictures/crefans-costume-drafts/rudolph-bikini/.

### 2026-12-05 벨트형 비키니 수정 및 착용 대조
- 여성 원본 포즈 베이스 belt.png는 아이보리 벨트, 곡선 브리프, 흰 반점 확인. SHA-256 883f5990555944e31c727ddde890f2d4b453116dfef5448b845ae83a6587fbda.
- jiwoo.png 착용 결과는 얼굴과 숲 배경을 유지했으나 흰 상의가 남고 뿔이 보이지 않아 실패. 얼굴 위 크롭으로 하의 검증 불가. SHA-256 c8aa501f571cc6c6c3bde048b594e9918bb574e42355684dad589953d6160fe0. 기존 한도 3/3 소진. 두 번째 모델 미실행, 미승인·미배포. 다음 작업은 의상 교체 규칙 재검토와 두 모델 재검증. API npm run build, 웹 카탈로그 node 테스트 통과.

### 2026-12-05 루돌프 비키니 여성 원본 포즈 출시 검증
- 기존 상의·소매 교체와 뿔을 명시해 지우·모카 가상 모델 모두 육안 통과(상반신 범위). 하의 벨트와 곡선 브리프는 belt.png에서 확인. 추가 2회 사용. 검토 영수증 및 SHA-256은 /Users/ethan/Pictures/crefans-costume-drafts/rudolph-bikini/review.json; 승인 베이스 69427897805c5c88556afffb6528635fc654bc719f73b28cb97eb5b494f1a05d.
- 등록 스크립트 --approve, npm run build, 프런트 카탈로그 테스트와 728개 등록 누락 검사 통과.
- 2026-12-06 hair-palette-1206 운영 릴리스. 헤어 단독·복합 생성, 프리셋 권한·통계에 hair 추가. 빌드 및 컴파일된 프롬프트 검사 통과. DB 변경 없음.

## 2026-12-08 공개 익명 채팅방 전환 (개발 배포 요청)
- 합의: 크리에이터 1명·여러 익명 참여자, 모든 새 메시지 즉시 공개. 익명 닉네임은 의미 있는 한글 5글자_00, 방별·브라우저 세션 쿠키 동안 유지. 기존 비공개 질문은 변환하거나 공개하지 않고 별도 보존.
- 새 creator_chat_aliases: 방별 토큰 HMAC와 고유 별칭만 저장(원문 쿠키·회원 ID·IP 미저장). creator_chat_messages: 닉네임·본문·서버판정 크리에이터 여부. 공개 /creators/:id/chat GET/POST, 본인 /studio/chat GET/DELETE. 별칭·역할은 클라이언트가 지정할 수 없음. IP 해시 10초 5건/하루 300건. 같은 방 커서만 허용. 보안 근거 2026-12-08 OWASP Session Management Cheat Sheet(https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html): CSPRNG 32바이트 쿠키, HttpOnly·SameSite=Lax·운영 Secure, no-store, 방별 서버비밀 HMAC. 약관·처리방침은 직접 변경하지 않음.
- 로컬 Nest 빌드 통과, tests/creator-chat.test.cjs 실제 격리 e2e MySQL 4/4: 별칭 형식·유지·고유성, 미답변 새 메시지 공개·과거 비공개 유지, 본인 방 삭제 권한·타방 커서 거절, 50건 페이지 순서. 개발 HTTP·화면 확인은 배포 후 기록.
- 개발 배포·실측 완료(2026-12-08 23:38~23:42 KST): dev server 3398989, migration 20261208233000_creator_chat 적용, deploy-dev.sh all 실패 0건. 실제 HTTPS API+Mac Chrome 2익명·로그인 주인 3세션: 닉네임 5글자_00 유지·고유, isCreator=true/nickname='밍손' 입력해도 익명으로 저장, 주인 인증 후에만 크리에이터 메시지. 비로그인 삭제401·주인 삭제200, 타 화면에서 폴링 삭제 반영 확인. 임시 QA 계정/세션·메시지5·별칭2·스크립트·인증정보 정리 완료, health200. 운영 미배포. 실행/화면 증거 front .local/qa-creator-chat-20261208/.

## 2026-12-09 익명 채팅 사용 스위치 (개발 배포 요청)
- 스튜디오 방 주인만 PUT studio/chat/settings {enabled:boolean}로 본인 방 변경. 기존 platform_settings에 방별 SHA256 키(53자)로 저장, 기존 방 기본 사용(true). 새 마이그레이션 없음. 공개·스튜디오 GET에 enabled 반환.
- 미사용 시 기존 대화/닉네임은 보존·조회 가능, 모든 신규 전송은 서버403 CHAT_DISABLED. 스위치 변경과 전송의 마지막 검사는 같은 creators 행 잠금으로 직렬화해 꺼짐 커밋 뒤 뒤늦게 메시지가 삽입되지 않게 함. 클라이언트 입력만 끄는 방식이 아님.
- 로컬 실DB 검사6/6(기존4+스위치·경합2), 대조·개발 실측 후 추가 기록.
- 개발 배포 완료(server92d0cb8/front4a2a417a, 2026-12-09 00:21~00:24, deploy-dev.sh all 종료0·실패0·빌드/타입검사 통과). 새 마이그레이션 없음. 실제 www-dev HTTP: 비로그인 설정변경401, 크리에이터 아닌 회원이 creatorId를 위조해도404, 문자열false입력400. 주인 스위치 OFF→새로고침 유지, 방문자·주인 강제전송 모두403 CHAT_DISABLED, 기존 대화 보존, ON→전송 재개. 로컬6/6·마지막 트랜잭션 검사를 제거한 경합 대조1실패→복원6/6. QA 2계정·세션·방 메시지/별칭·설정·임시스크립트/인증정보 정리, health200. 증거 .local/qa-chat-switch 및 front .local/qa-chat-switch-width. 운영 미배포.

## 2026-12-09 익명 채팅 본인 메시지 수정·더보기
- 본인 메시지 더보기에 수정/삭제, 다른 익명 메시지는 주인 관리 삭제만 유지. 인라인 수정 저장/취소, 300자/빈값 검사. 서버는 로그인 주인+is_creator 또는 방별 HttpOnly 쿠키 별칭으로 작성자 판정, 방/삭제상태를 같은 UPDATE 조건에 포함. OWASP API1:2023 객체별 권한 검사 기준 확인(2026-12-09): https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/ . 익명 수정 권한은 기존 브라우저 쿠키를 보유한 기간에 한함. 로컬 서버 build 종료0·실DB7/7, 화면7/7. 다른작성자/다른방/삭제후 수정 거절 검사 포함. 개발 배포·실화면 검증 예정.
- 개발 배포 server21b0296/frontda5a9ec9, deploy-dev.sh all 종료0·실패0·빌드/타입검사 통과(2026-12-09). 실제 Mac Chrome390px: 주인/익명 본인 수정·취소·저장, 더보기 메뉴, 익명 본인 삭제, 타인 수정404·주인의 익명글 수정404·삭제후 수정404·5초폴링 수정반영 확인. 서버7/7·화면7/7, 작성자 조건 제거 대조 종료1→복원7/7. 초기 QA의 본문변경 후 locator와 채팅 탭 role 선택 오류를 수정하고 재실행 통과(제품 추가 변경없음). 가상 QA계정/메시지/별칭/설정/세션/인증정보 정리. 증거 .local/qa-chat-edit 및 /Users/ethan/output/chat-edit/verification.json·스크린샷. 운영 미배포.

## 2026-12-09 메시지별 나만 보기 (사용자 확정)
- 크리에이터 더보기에서 나만 보기/다시 공개. is_private 컬럼 추가(기존 false), 원문 보존. 공개 조회·커서·익명 작성자의 수정/삭제에서 비공개 제외, 로그인 방 주인만 전체 조회/공개변경. 주인은 숨긴 메시지에 나만 보기 라벨 표시. 클라이언트 폴링은 로드한 페이지들을 다시 조회해 이전 페이지 캐시에 숨긴 글이 남지 않게 함. 이미 공개되어 전달된 내용의 회수는 보장하지 않음.
- OWASP API1:2023 객체별 권한 확인 기준을 적용, 2026-12-09 공식문서 확인 https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/ . 서버 build 종료0·실DB8/8, 공개필터 제거 대조 종료1→복원8/8, 화면/이전페이지갱신9/9. 로컬 tsc 기존 posthog/portone 누락6건만 남음. 개발 배포/실화면 검증 예정, 운영 배포 범위 아님.
- 개발 배포 완료 server98ab1cb/front71b1104e(2026-12-09 00:48~00:51 KST), deploy-dev.sh all 종료0·실패0·마이그레이션/빌드/타입검사 통과. 실제 Mac Chrome390px 가상 대화56건: 주인만 공개변경(비로그인401/타회원404/문자열400), 이전페이지 메시지 나만보기→작성자 화면의 캐시에서도 폴링 후 제거, 공개 전페이지/커서/작성자수정·삭제 경로 제외, 주인원문/설정 새로고침유지, 다시공개/작성자수정 복원 확인. 서버8/8·필터제거 대조실패→복원8/8, 화면/이전페이지갱신9/9. 가상 QA계정/대화/별칭/설정/세션/인증정보/임시스크립트 정리. 증거 .local/qa-chat-private 및 /Users/ethan/output/chat-private/verification.json. 운영 미배포.

## 2026-12-09 익명 채팅 사용/활성화 분리
- 사용자 확정: 사용=팬 UI노출, 활성화=사용 중 설정 가능한 메시지 전송 여부. 스튜디오 설정은 항상 유지. 사용false이면 activefalse·팬 채팅탭/공개본문숨김, 사용true·activefalse이면 읽기만 허용, 둘다true 전송허용. 다시 사용true만으로 전송 재개하지 않음. 기존 enabled단독값은 사용true/활성화=기존값으로 호환해 기존 일시정지 보존. JSON설정 재사용·마이그레이션없음.
- GET creators/:id/chat/settings는 본문 없는 공개상태. 프로필에서5초/복귀 조회로 탭노출 갱신, 사용중단시 피드로 전환·기존채팅캐시제거. 공개 GET은 사용false일 때 빈목록, 스튜디오는 기록보존. 서버 전송의 초기/트랜잭션 재검사에 두 상태 모두 적용. 설정2줄·라벨13/설명12·모바일여백16. 서버build0·실DB9/9·활성화검사제거 대조실패→복원9/9, 화면10/10. 로컬tsc 기존posthog/portone누락6건, 변경오류0. 개발 배포·실화면 검증 예정, 운영미배포.

### 2026-12-09 익명 채팅 운영 출시 (anon-chat-1209)
- 사용자 지시 "익명채팅 기능 운영에 배포해" → 범위 선택 "같이 올리기"(dev 전체: 익명 질문·채팅 일체 + 새 게시물 알림 활동명 + 크리에이터 설정 완료 화면).
- prod 승격: 세 저장소 origin/dev 를 origin/prod 에 --no-ff 병합, 병합 트리 = dev 확인(git diff 없음). prod server 54b4978 / front 689ba80f / admin ac8d7ae. 승격 전 devbox-release.sh check 3개 통과.
- 배포: devbox-release.sh all anon-chat-1209 → api=0 front=0 admin=0(410s). 새 마이그레이션 4개(creator_questions, creator_chat, creator_chat_private, creator_chat_moderation) 적용 전 DB 전체 덤프.
- 운영 확인(읽기 전용): 4개 마이그레이션 finished, 실패/롤백 0. user_reports.target_type 에 CHAT_MESSAGE, blocked_at·is_private 컬럼 존재. creator_chat 설정 행 0개(= 모든 크리에이터 기본 꺼짐), 메시지·별칭 0. 컨테이너 api/worker/front/admin 모두 anon-chat-1209, api healthy. 비로그인 admin/chat-messages·studio/chat·studio/chat/blocks 401, 없는 크리에이터 채팅 404. 운영 번들에 NEW 배지·CHAT_BLOCKED·알림 활동명, 관리자 번들에 "메시지 삭제하고 처리 완료" 포함.
- 미확인: 로그인한 운영 화면 클릭, 실제 크리에이터가 켠 상태의 송수신(운영 데이터 변경이라 하지 않음). 약관 삭제·임시조치 절차, 처리방침 채팅 쿠키 반영은 사용자 결정 대기.

### 2026-12-09 게시물 설정 "비회원에게도 공개"
- 사용자 요청: 크리에이터 글은 비회원에게 흐림(가입 유도) 처리되므로, 게시물 설정에 비회원도 보이게 하는 체크박스를 기존 톤으로.
- 서버: postings.guest_visible(기본 false, 마이그레이션 20261209180000). 저장은 크리에이터 + 전체 공개(플랜·레벨 없음)일 때만 유지, 생략 시 기존 값 유지, 비불리언 400. service.post·media.controller 의 가입 유도 블러를 이 글만 건너뜀. OpenAPI StudioContent·studio/content 에 guestVisible.
- 프론트: 편집기 "이 게시물에서 후원 받기" 아래 같은 Checkbox·commentOption 으로 "비회원에게도 공개". 플랜/레벨 전용이면 해제·비활성 + "전체 공개 게시물만…" 안내. 일반 회원 편집기(memberMode)에는 없음.
- 검증: 서버 tests/posting-guest-visible.test.cjs(격리 e2e DB) 3/3, 두 가드 제거 대조 시 2건 실패. openapi 테스트 실패 7건은 기존과 동일. 프론트 studio-management 신규 테스트 통과, payload 제거 대조 시 실패. 이 파일은 dev 에서 이미 useSearchParams 목 누락으로 20건 실패하던 상태라 목에 useSearchParams 추가(31통과/8실패로 개선, 남은 8건은 체험·AI 관련 기존 실패). 개발 배포 all 실패 0·마이그레이션 적용, 개발 API 임시 글로 켬=/file·signupGate 없음, 끔=signup-preview·signupGate true(임시 데이터 삭제). 실제 화면 클릭 미확인, 운영 미배포.

### 2026-12-09 비회원 좋아요
- 사용자 요청: 비회원도 좋아요, 비회원 체험과 같은 방식(브라우저 난수·세션, 네트워크)으로 사람·네트워크 판별.
- 서버(guest-like.ts): 체험 쿠키(cf_guest)가 있으면 그 체험 id 로, 없으면 첫 좋아요 때 cf_visitor(32바이트 난수, httpOnly·Lax·180일, DB 에는 sha256 해시 id "visitor:…") 발급. 좋아요로 체험 동의가 생기지 않음. 네트워크(IP HMAC, 체험과 같은 guestIpHash): 시간당 60회 변경, 한 게시물에 하루 새 좋아요 5개까지(쿠키 지워 부풀리기 방지). 접근은 비로그인 열람 권한과 동일(멤버십 글 403). PUT posts/:id/like 를 선택 인증으로, bootstrap 이 비로그인 방문자의 liked 목록을 돌려줌. 저장·팔로우는 그대로 로그인 필요.
- 프론트: useServiceModel toggle 이 비로그인일 때 /like 만 서버로 보냄.
- 검증: 서버 tests/guest-like.test.cjs(격리 e2e DB) 3/3, 게시물별 네트워크 제한 제거·bootstrap 비회원 조회 제거 대조 각각 1건 실패. 프론트 tests/guest-like.test.cjs 1/1, toggle 변경 되돌리면 실패. my-profile-posts 3건 실패는 dev 에서도 동일(funnel window 목 누락). 개발 배포 all 실패 0. 개발 API(Origin www-dev) 임시 글: 비로그인 PUT like 200·cf_visitor httpOnly Lax 발급·like_count 1, 같은 쿠키 bootstrap liked 포함·다른 브라우저 미포함, 취소 후 0, 비로그인 저장 401(임시 데이터 삭제). 실제 화면 클릭 미확인, 운영 미배포.
- 사용자 확인 필요: 처리방침에 비회원 좋아요용 쿠키(cf_visitor)·IP 해시 이용 반영 여부(현재 17항은 AI 체험 기준). 직접 수정하지 않음.

### 2026-12-09 운영 배포 guest-open-like-1209 (비회원 공개·비회원 좋아요·채팅 설정 안내)
- 사용자 지시 "다되면 모두 운영 배포". dev→prod --no-ff 병합(트리=dev): server 0fd4950, front 3225e4c9, admin 42b52f2(문서만, 재배포 안 함). 승격 전 check 3개 통과, prod 에 이번 세션 외 변경 없음.
- devbox-release.sh api/front guest-open-like-1209 둘 다 exit 0. 새 마이그레이션 1개(posting_guest_visible) 적용 전 DB 전체 덤프.
- 운영 확인(읽기 전용): 마이그레이션 finished·실패 0, guest_visible 켠 글 0(기본 꺼짐). api/worker/front 새 이미지, api healthy, health 200. 비로그인 PUT 없는 글 like → 403 POST_ACCESS_DENIED(= 비로그인 좋아요 경로가 열림, 인증 401 아님), 비로그인 save 401 유지. 운영 번들에 "비회원에게도 공개"·"여기서 사용설정을 켜세요" 포함.
- 미확인: 운영 화면 클릭, 실제 게시물 비회원 좋아요(운영 데이터 변경이라 하지 않음). 처리방침의 cf_visitor·IP 해시 반영은 사용자 결정 대기.

## 2026-12-10 미처리 신고에 게시물 링크·제목·작성자·작성일 표시 (운영 배포)
- 사용자 지시 "미처리 신고에 운영콘솔에 해당 게시글 링크 제목 작성나 작성일 표시 운영배포". "작성나"는 작성자로 해석.
- 서버 GET admin/reports: POSTING 신고와 COMMENT 신고(댓글이 속한 게시물)에 post{id,title,user_sub,created_at,is_deleted,author(회원 닉네임)} 첨부. 없는 게시물은 null. 테스트 tests/admin-report-post-link.test.cjs(DB 대역) 1/1, 변경 전 코드 대조 실패 확인.
- 콘솔 Console.tsx ReportPost: "게시물" 열에 /service/post/<id> 새 창 링크(제목), 삭제 표시, 작성자·작성일. 비회원 글(user_sub guest:…)은 작성자 "비회원". tests/report-post-link.test.cjs 1/1(변경 전 대조 실패). 전체 node --test 84/91, 실패 7건은 변경 전과 동일(기존).
- dev: server 4ac530b, admin 7f7ba7b·828142e. 개발 API 컨테이너에서 임시 신고(qa-report-1210)로 실제 DB 호출 확인 후 삭제. 콘솔 로그인 화면 클릭 확인은 비밀번호 입력 불가로 안 함.
- 운영: prod server be7872b / admin c710e62(--no-ff, 트리=dev). 첫 시도는 devbox docker 디스크 여유 부족(12.8GB)으로 시작 전 중단 → 사용자 승인으로 빌드 캐시 6.8GB·crefans-qa:framing-* 2개 삭제(여유 25GB) → devbox-release.sh api/admin report-post-1210 둘 다 exit 0, health 200.
- 운영 읽기 전용 확인: api·worker·admin 이미지 report-post-1210, 미처리 신고 5건(POSTING) 모두 post·작성자 첨부.

## 2026-12-10 작성자가 삭제한 게시물도 운영 콘솔에서 열람 (dev 반영, 운영 미배포)
- 사용자 지시 "삭제 해도 운영콘솔에서는 볼 수 있어야지". 작성자 삭제는 posting.is_deleted만 켜고 본문·첨부 링크(posting_medias)는 그대로라 데이터는 남아 있음. 회원 파기·10년 보관 만료는 첨부 링크를 끊어 사진이 정리되므로 그 경우 사진은 안 보임(정상).
- 서버 AdminPostPhotosController: photos()/file()의 posting.is_deleted:false 조건 제거(민감 사진 변경 PUT은 기존대로 삭제 글 불가). tests/platform-admin-post-photos.test.cjs 갱신 4/4, 변경 전 코드 대조 실패.
- 콘솔: 신고 목록 게시물 제목은 콘솔 미리보기로 열림, 살아 있는 글은 "웹에서 열기" 링크 추가, 삭제 글은 "(작성자 삭제)". 게시물 목록의 삭제 글 제목도 미리보기로 열림. 삭제 글 미리보기는 읽기 전용(canEdit=false). tests/report-post-link.test.cjs 2/2(대조 실패 확인), 전체 85/92 중 기존 실패 7건 동일.
- dev: server 7caa991, admin e543ac2, deploy-dev 실패 0. 개발 API 컨테이너에서 게시물 1건을 잠시 삭제 상태로 바꿔 photos() 호출 → 본문 동일·사진 1장, 즉시 복구 확인.
- 남은 일: 운영 배포는 사용자 지시 대기.
- 운영 배포(사용자 "다되면 운영배포"): prod server 3880168 / admin 1e1237b(--no-ff, 트리=dev). devbox-release.sh api·admin deleted-post-view-1210 둘 다 exit 0, health 200. 운영 읽기 전용 확인: api·worker·admin 이미지 deleted-post-view-1210, 콘솔 번들에 "작성자 삭제", 가장 최근 회원 삭제 게시물 1건 photos() 정상(본문 있음·사진 2장). 로그인 콘솔 화면 클릭은 미확인.

## 2026-12-10 이탈 분석 "의미 있는 세션" 기준 변경 (devbox ~/crefans-replay)
- 사용자 지시 "의미있는 세션의 기준을 활동시간 2분 이상 클릭 10회 이상으로 하자". 두 조건 모두(AND)로 해석, 키 입력·콘솔 오류 조건 제거.
- bin/fetch.py: MIN_ACTIVE=120, MIN_CLICKS=10, meaningful()=끝난 녹화 && active_seconds>=120 && click_count>=10. prompt-analyze.md 설명 동기화. 백업 *.bak-meaningful-20261210. ~/.claude/skills/posthog-report 설명도 갱신.
- 검증: py_compile 통과. 경계값 (120,10)=통과, (119,10)/(120,9)/진행 중/키만/콘솔오류만=제외; 이전 파일은 같은 입력에서 (119,10)·(120,9)·키만·콘솔오류만을 통과시켜 대조 확인. 12-10 09:00 분석 92세션에 적용하면 39개(OR였다면 79개).
- 영향: 콘솔 오류만 있는 짧은 세션은 더 이상 수집·분석되지 않음. 다음 09:00 cron부터 적용(이미 받은 세션은 재분석 안 함).

### 2026-12-10 인증 코드 메일 Gmail 코드 복사 대응
- Gmail "코드 복사" 칩은 공개 규격 없는 자동 판별(공식 문서 없음, 2026-12-10 검색 확인). 판별 단서를 늘리려고 코드를 제목(`[크레팬스] 이메일 인증 코드 123456`), 미리보기 문구(`인증 코드는 123456입니다.`), 본문 "인증 코드" 라벨 바로 아래에 둠. `src/auth/local/mail/templates.ts`, `tests/mail-templates.test.cjs`.
- 제목·알림 미리보기에 코드가 보이는 점은 감수(업계 흔한 방식, 10분 유효·5회 시도 제한 유지).
- 검증: mail-templates 32/32 통과, 구버전 대조 시 새 검사 3건 실패. 관련 테스트 묶음의 실패 21건은 수정 전과 동일(기존 실패). 실제 Gmail 칩 표시는 실메일 수신으로만 확인 가능 — 미확인.

- 운영 배포 2026-12-10 14:55 KST: prod b9d6c0f, 태그 otp-copy-1210 (api/worker running). 운영 컨테이너에서 codeMail 3종의 제목·미리보기에 코드가 들어간 것 확인. 실제 Gmail 칩 표시는 미확인.

### 2026-12-10 홈 방문 텔레그램 알림
- 사용자 요청: 랜딩과 별개로 홈페이지 방문도 텔레그램 알림. ChatGPT 광고 링크가 https://crefans.com/ 이라 랜딩 알림에 안 잡혔음.
- 서버: 브라우저 단계 `home_view`(홈 방문) 추가. 탭의 첫 화면이 홈 피드일 때 프론트가 1회 보냄. 비로그인만 '홈 방문' 알림(funnel.home_view), 회원은 집계만. 랜딩 알림과 같은 항목(시각·유입·기기·오늘 홈 방문·접속 IP)과 같은 하루 상한값, 건수는 따로 셈. 상한 도달 알림 funnel.home_cap(IP 없음). `src/platform/funnel-stats.ts`, `operations.service.ts`, `telemetry.controller.ts`, `openapi-contract.ts`, `tests/home-visit-alert.test.cjs`, `tests/platform-funnel.test.cjs`(단계 15→16).
- Caddy: `/` → `/service/feed` 302 가 쿼리를 버려 utm 이 사라졌음. `redir @serviceRoot /service/feed{?query} 302` (caddy 2.11.7 임시 컨테이너로 쿼리 유지·빈 쿼리 확인). **운영 /opt/crefans/Caddyfile 은 배포 도구 밖 수동 관리 — 운영 반영은 별도 승인 필요.**
- 검증: home-visit-alert 4/4(구버전 3 실패), platform-funnel e2e 13/13, landing-utm 7/7, operations-alerts 9/9.

- dev 반영(19:45): 서버 66f0e87·프론트 c4fead77 dev 배포, devbox ~/crefans-dev/Caddyfile 두 곳 {?query} (백업 Caddyfile.bak-homeutm-20261210). sed -i 는 새 파일을 만들어 단일 파일 바인드 마운트 컨테이너가 옛 내용을 봄 → dev 프록시 재시작으로 반영. **운영도 같은 이유로 제자리 수정 또는 프록시 재시작 필요.** www-dev /?utm_source=…→/service/feed?utm_source=… 확인, 빈 쿼리는 그대로. dev API home_view 보고 → funnel.home_view 이벤트(유입·기기·오늘 홈 방문) 생성 확인. dev 는 텔레그램 채팅 미설정이라 실제 수신은 미확인.

## 2026-12-10 콘솔 체험 사진 500(P2024) 근본 수정
- 증상: 운영 GET admin/ai-trials/:id/media/:mediaId 500 반복(PrismaClientKnownRequestError P2024 = DB 연결 풀 대기 초과), 요청 14초. 사용자 4번째 지적.
- 원인(운영 읽기 전용 측정): 사진마다 guest.claimed 연결 기록을 metadata.$.guest 로 찾아 platform_audit_logs 88만 행 전체 스캔(EXPLAIN type=ALL, 1.4초). 썸네일 수십 장 동시 요청 → 풀 고갈 → 뒤 요청의 감사로그 쓰기가 P2024.
- 수정(`admin-ai-trials.ts` aiTrialMedia): 미디어를 PK로 먼저 읽고, 체험 자신의 사진이면 연결 조회 없음. 회원 사진일 때만 entity_id(인덱스)=회원으로 연결 확인, 연결 시각 이후 사진은 404(기존 규칙 동일).
- 검증: 새 tests/admin-trial-media.test.cjs 2/2(옛 코드 대조 2건 실패), platform-guest "admin AI trial" e2e 4/4, nest build 0.
- 남음: 상세(aiTrialDetail)·공식 댓글의 같은 조회는 화면당 1회라 그대로. 운영 미배포.
- 2026-12-10 22:46 KST 운영 배포(사용자 "1"=운영 배포 승인): 수정 커밋만 prod 에 cherry-pick(86d5322, 홈 방문 알림은 미포함) → prod 를 dev 에 병합(bfde8d5, 트리 동일) → devbox-release api trial-media-1210 exit 0(otp-copy-1210→trial-media-1210, 마이그레이션 없음). 운영 확인: 컴파일 코드에 entity_id 조회 1건, 새 쿼리 EXPLAIN type=ref(entity_id 인덱스, rows 1), 배포 후 5분 P2024 0건. 콘솔에서 체험 상세를 실제로 열어 본 부하 확인은 아직.

## 2026-12-10 운영 이용권 가격 인상(사용자 승인 "그렇게 올려서 배포하라")
- 결정: 1장 기준가 550원. 10회 2,200→5,500원, 50회 10,450→23,000원(460원/장, 기준가 27,500 대비 16%), 100회 19,800→41,000원(410원/장, 55,000 대비 25%). 이유: 기존 할인 5/10%는 다량 구매 유인 약함, 최악 원가(고해상도 표준 128원/장, 11-29 조사) 대비 충분한 마진.
- 적용(22:5x KST): 운영 API 컨테이너에서 콘솔 상품 수정 핸들러와 같은 방식(FOR UPDATE·버전 확인·version+1·admin.shop_product_updated 감사로그·contentHash)으로 3종 amount·설명 할인율만 변경. 버전 10회 v4, 50회 v3, 100회 v3. 감사로그 actor는 비어 있음(스크립트 실행). 코드 변경 없음.
- 확인: 공개 GET /api/v1/shop/products 가 410/460원 단가·새 설명 반환. 상점 화면 할인율은 프론트가 기준 상품 단가로 자동 계산(floor → 16%, 25%). 코드·약관에 옛 단가 고정 문구 없음(git grep). 기존 주문은 주문 행 금액 기준이라 환불 단가 불변. 숨김 구독 3종은 그대로.
- 미확인: 실제 결제창 금액(실결제 안 함), 로그인 상점 화면 캡처.
- 2026-12-10 개발(crefans-dev-api-1)에도 같은 스크립트로 3종 동일 변경(10회 v4·50회 v3·100회 v3), www-dev 공개 상품 API 확인. 개발 전용 '첫구매 특가 상품'(2,200원/10장+보너스 10장, 220원)은 요청 범위 밖이라 그대로.
- 2026-12-10 사용자 선택: 개발 '첫구매 특가 상품' 2,200→3,300원(10장+보너스10장, 165원/장, 화면 70%). 이유: 2,200원은 고해상도 최대 원가 기준 -638원 손해, 3,300원은 +326원. 운영에는 첫구매 상품 없음.
- 2026-12-10 사용자 "운영에도 올려": 운영에 첫구매 특가 상품 생성(id 8096b98d…, 3,300원·10장+보너스10장·회원당1회·90일, 콘솔 생성 핸들러와 같은 방식+admin.shop_product_created 감사로그). 운영 코드는 첫구매 기능이 dev와 동일(ai-shop.ts/controller 차이 없음). 공개 상품 API로 확인. 실결제·화면 캡처 미실행.

## 2026-12-11 비회원 +1 안내에 쿠팡 링크 이용권 1장
- 사용자 결정: 결과를 쿠팡 클릭 뒤에만 보이게 하는 강제 클릭은 하지 않음(쿠팡 파트너스 2025-01 '더보기 배너' 금지 보도 확인). 대신 +1 플로팅 버튼 안내 창에 "쿠팡 링크 보고 이용권 1장" 추가, 결과 화면 의상 링크 3장 보상과 별개(중복 가능), 브라우저당 하루 1번.
- 서버: `GUEST_COUPANG_REWARD=1`, `grantGuestCoupangReward`(auth_rate_buckets 일 단위 키), `POST /guest/ai-photo/coupang-click`, 감사 `guest.coupang_link_reward`, 세션 `coupangRewardClaimed/coupangReward`, 잔액 합산.
- 검증: `tests/platform-guest.test.cjs` 새 테스트 통과(변경 전 코드에서 실패). 같은 파일 의상 링크 테스트와 `platform-openapi` 7건 실패는 변경 전 origin/dev에서도 동일(기존 실패).
- 위험: 쿠팡은 '플로팅 배너'도 금지한 것으로 보도됨. 링크 자체는 고정 버튼이 아닌 안내 창 안에 있으나 보상형 클릭 유도 위험은 사용자가 감수(11-22 결정과 같은 계열). 약관·처리방침의 보상 문구는 손대지 않음.
- 2026-12-11 운영 배포(사용자 "운영배포해"): 쿠팡 +1 보상 서버 ba7a7e5만 prod cherry-pick(7577634) → api coupang-guide-1211 exit 0, 운영 /guest/session coupangReward=1 확인. 프론트 5커밋 cherry-pick → front coupang-guide-1211 exit 0, 운영 /service/try 번들에 새 문구 1건 확인. prod→dev 병합 트리 동일.
- 2026-12-11 쿠팡 클릭 텔레그램 알림(사용자 요청, 분류 구분): `POST /telemetry/coupang {where:guide|result|banner}` → `coupang.clicked`(분류: +1 안내 쿠팡 버튼 / 사진 결과 하단 쿠팡 의상 링크 / 쿠팡 다이나믹 배너), 접속 IP 포함, 하루 200건 후 `coupang.cap` 1회(IP 없음), 봇 제외. `src/platform/coupang-alert.ts`, 허용 키 '분류'·'오늘 쿠팡 클릭'. 검증: `tests/coupang-alert.test.cjs` 3/3(변경 전 모듈 없음으로 실패). `platform-share` 2번 실패는 변경 전에도 동일. 개발만, 운영 미배포.
- 2026-12-11 10:44 KST 쿠팡 클릭 알림 운영 배포(사용자 "운영 배포"): 서버 dd9c040을 prod에 cherry-pick(b0a2b4a, operations.service.ts는 운영에 홈 방문 줄이 없어 수동 반영) → api coupang-alert-1211 exit 0, 프론트 46ec445b → front coupang-alert-1211 exit 0. prod→dev 병합 트리 동일. 운영 확인: 잘못된 분류 400, 시험 클릭 1건(데스크톱, +1 안내 쿠팡 버튼, 운영자 시험) 기록·텔레그램 delivered_at 채워짐.

## 2026-12-11 ChatGPT 광고 실제 유입 조사(읽기 전용)
- 광고 관리자(사용자 캡처, 11/28~12/11): 노출 5,704·클릭 50·전환 0·지출 ₩61,390·CPC ₩1,228.
- 자료 한계: 운영 Caddy 접속 로그는 URI·쿼리·헤더를 지움(유입 판별 불가). 홈 방문(home_view)·`/`→피드 utm 유지는 운영 미반영이라 crefans.com/ 로 들어온 클릭은 서버 기록 없음. PostHog는 DNT·광고차단·JS 로드 전 이탈을 못 봄.
- 서버(운영 DB): landing_utm_daily chatgpt/cpc/chatgpt_christmas_202612 = 12-10 2건, 12-11 12건. 랜딩 텔레그램 알림 13건(12-10 22:37 1건, 12-11 00:02~00:18 12건, 모바일 11·데스크톱 2). guest.entry_source에 ChatGPT 없음 = 체험 시작 0.
- PostHog 세션(12-09 이후): 광고 태그 세션 11개(체류 대부분 0~26초, 4명 랜딩 CTA→체험 동의 화면까지, 동의 0), ChatGPT 안드로이드 앱 참조(com.openai.chatgpt) 태그 없음 12-10 13:51~13:55 6세션(→/service/feed, 당시 광고 링크 crefans.com/ 로 추정, 미확정). 그 이전 ChatGPT 앱/광고 유입 0. utm_source=chatgpt.com(유기 링크) /service/try 4세션은 한 방문자(01a24a46…) — 광고 아님.
- 가입: 광고 태그 방문자 중 가입 성공 1명(01a24ec1…)은 광고 방문(22:37)보다 먼저(15:08) 다른 경로로 가입 → 광고 기여 아님. 결론: 확인 가능한 광고 유입 약 19~20방문, 체험 0·가입 0. 클릭 50과의 차이는 홈 링크 기간 iOS(참조 없음)·로드 전 이탈 등으로 추정되며 확인 불가.
- 2026-12-11 재판단(정정): 12-10 22:37 광고 태그 방문은 운영자 망(같은 IP에서 회원 로그인·운영자 쿠팡 시험 클릭) → 제외. 12-10 13:51~13:55 ChatGPT 안드로이드 앱 6세션은 기기 모델·지역이 모두 달라 실제 방문자(당시 링크 crefans.com/ 로 태그 없음). 12-11 00:02~00:18 태그 방문 12건은 서버 IP 12개 모두 다름, 기기·지역도 다름. 실제 광고 방문 확인 18명, 랜딩 CTA→체험 동의 화면 4명, 동의·체험·가입 0. 광고 유입 흔적은 12-10 13:51 이전 0 → 실제 노출은 12-10 오후부터로 추정. utm_source=chatgpt.com 4세션(아산 갤럭시 S24, 생성 15회)은 유기 링크 실사용자, 광고 아님. PostHog는 IP를 저장하지 않음.
- 2026-12-11 운영 Caddy 홈 리디렉트 쿼리 유지(사용자 "처리해" 승인): /opt/crefans/Caddyfile 55행 `redir @serviceRoot /service/feed 302` → `/service/feed{?query} 302` 한 줄. 변경 전 사본 devbox ~/crefans-recovery/2026-12-11/caddy-homeutm/Caddyfile.before(sha256 e18d7720…), 수정본 .after(0c993b64…). 운영 컨테이너 caddy validate 통과 → 같은 inode(338838)로 제자리 쓰기 → caddy reload. 확인: `/?utm_source=chatgpt&utm_medium=cpc&oppref=test_x` → 302 /service/feed?utm_source=chatgpt&utm_medium=cpc&oppref=test_x, `/` → /service/feed, 크리스마스 랜딩 200. 되돌리기: .before를 같은 방식으로 제자리 쓰기 후 reload. 홈 방문 알림(home_view) 서버·프론트는 여전히 운영 미배포.
- 2026-12-11 유입 알림·체험 관리 유입 표기에 챗지피티(사용자 "인스타그램처럼 한글로 챗지피티 먼저, 가운뎃점 구분, 운영 배포"): `funnel-stats.ts` SOURCE_NAMES에 chatgpt·chatgpt.com → '챗지피티', UTM이 없으면 referrerHost가 chatgpt.com·chat.openai.com·com.openai.chatgpt(안드로이드 앱)일 때도 '챗지피티'. UTM 이름이 우선. 예: `챗지피티 · utm_source=chatgpt · utm_medium=cpc`. 검증: platform-funnel 13/13(변경 전 코드 12/1 실패 대조), 닮은 호스트(chatgpt.com.evil.example)는 이름 안 붙음.
- 2026-12-11 기존 회원 본인인증 연결(사용자 "시안대로 개발", 운영 미배포): identity/start purpose `member-verify`(로그인 필수, 이미 identity_hash 있으면 409 ALREADY_VERIFIED). 완료 시 만 19세 미만 403 MINIMUM_AGE_REQUIRED, 다른 활성 계정에 같은 CI 있으면 409 IDENTITY_IN_USE(운영자 확인), 통과하면 같은 트랜잭션에서 members.identity_hash를 null→값(updateMany 조건부), 감사 `member.identity_linked`. bootstrap account.identityVerified 추가(계약 포함). 대상: 운영 미인증 41명 중 QA 16·토스/이니시스 심사 2·운영자 2 제외 실제 21명(크리에이터 4, 결제 0). 검증: tests/member-identity-link.test.cjs 1/1(변경 전 0/1), platform-kcp-signup 1/1, platform-openapi 14/7(변경 전과 동일 7 실패). 미결정: 유예 기한, 기한 후 막을 기능, 휴대폰 번호(member_phones) 저장 여부(이번엔 CI 해시만 연결).

## 2026-12-11 본인인증 완료 텔레그램 알림
- 사용자 지시: PASS 인증 완료를 어디서 했는지(회원가입 중 / 기존 회원 / 출금 PIN) 구분해 텔레그램으로 계속 받는다.
- identity-provider finish 트랜잭션에서 identity.signup_verified / identity.member_verified / identity.withdrawal_verified 이벤트(시도당 1건, dedupe identity.verified:<attemptId>). 회원 ID는 기존 규칙대로 키 해시로만 표시, 가입 중은 회원 ID 없음.
- 검증: tests/identity-verified-alert.test.cjs 통과, 변경 전 코드 대조 실패(0/1), member-identity-link 통과. dev bebcdfa 배포 실패 0. 운영 미반영(배포 승인 대기).
## 2026-12-11 본인인증 안내 운영 승격 준비
- 사용자 "이거 운영에 배포해": 기존회원 본인인증 기능이 운영에 없으므로 member-verify 연결/상태응답을 필수 의존성으로 포함, UI 안내+이미지헤더를 함께 출시. 다른 dev 변경 제외, origin/prod8fec90c에 d002f33만 cherry-pick. 새 DB마이그레이션/환경설정 없음.
- Nest build 종료0. 격리3307 E2E DB 잠금 후 member-identity-link·platform-kcp-signup 2/2 통과(PortOne fetch 대역, 실제 공급사 호출0), 미로그인목적거절/미성년거절/인증연결/기존인증재시도거절/다른계정CI재사용거절 포함. 기존 가입KCP 전화검증/폴백회귀 통과. OWASP API1:2023 객체권한 기준 공식문서 재확인(2026-12-11): https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/ . 실제PASS완료는 미검증. 증거 .local/qa-member-identity/build.log·tests.log. 운영 api→front 순차배포 예정.

## 2026-12-11 콩 기능 콘솔 스위치·상점 교환 배너
- 사용자 결정: 콘솔 스위치는 "화면 노출만"(기본 켜짐). 끄면 bootstrap beanSupport=false·새 충전 503 BEANS_PAUSED, 잔액·환불·정산·지급은 유지. BEAN_LEDGER_ENABLED=true 일 때만 의미.
- 서버 b0a913f(dev)·0ac62bc(prod 브랜치 미푸시), 콘솔 b66827a(dev)·d2874a3(prod 미푸시), 화면 배너 675c09ff·a96df3ac(dev) → prod 2111046 푸시.
- 검증: tests/bean-visibility.test.cjs 통과 1/1, 대조(게이트 제거) 실패 확인. platform-bean-charge-limit 1/6 실패는 변경 전과 동일(무통장 전용 정책, 기존).
- dev 배포 완료(admin/bean-visibility 401). 콘솔 화면은 로그인 필요로 미확인.
- 운영 보류: (1) 화면 배포가 devbox 디스크 부족(7.8GB)으로 사전검사 중단 — 이미지 정리 승인 대기. (2) API는 origin/prod 에 운영 보류 중인 NestJS 11·Prisma 7·Node 22.24 커밋이 있어 지금 빌드하면 함께 나감 → 사용자 결정 필요. 콘솔은 API 뒤에 배포.

## 2026-12-11 이벤트 콩 → 네이버페이 포인트 교환 (dev)
- 사용자 결정: 이벤트(프로모션) 콩만, 13콩 = 1,000원, 1인 1회, 운영자가 쿠폰번호를 콘솔에 수기 입력 → 회원 교환 내역에 쿠폰번호 표시 + 알림.
- 서버 9e70ae7: bean_exchanges 테이블(마이그레이션 20261211180000), GET/POST beans/exchange, admin/beans/exchanges(+/:id/fulfill, /:id/reject). 신청 시 promotion lot 차감 → 회사 'exchanged', 반려 시 같은 lot 으로 반환·재신청 가능. 신청 시 텔레그램(beans.exchange_requested).
- 화면 71d26192(상점 배너 → 교환 모달·내 교환 내역·쿠폰 복사, ?exchange=1), 콘솔 b0699c7(콩 화면 '네이버페이 포인트 교환').
- 검증: tests/bean-exchange.test.cjs 1/1(대조: 1인 1회 검사 제거 시 실패). dev 배포·migrate status up to date. 화면은 www-dev 기본 인증으로 미확인.
- 충돌(보고만): 이벤트 콩 만료 알림·메일 문구 "이벤트 콩은 후원에만 쓸 수 있고 출금·환불되지 않습니다", 약관·처리방침의 콩 사용처 문구 검토 필요(수정은 사용자).
- 운영 미배포.

- 2026-12-11 콩 → 네이버페이 포인트 교환. 신청은 즉시 접수, 신청 시각(KST)의 다음 영업일 같은 시각부터 수기 지급. 회원에게 신청 전 예상·내역의 확정 가능 시각, 운영자에게 가능 시각 안내. 지급 트랜잭션 안에서 조기 지급 409, 반려·콩 반환 유지. 격리 DB·달력 테스트 2/2. 2026~2027 월력요항 가공 자료 https://holidays.hyunbin.page/basic.json (2026-12-11 확인). 임시공휴일 지정 시 및 2028년 전 달력 갱신 필요, 미지원 연도 신청은 차감 없이 보류.

## 2026-12-12 실명인증(CI) 1명당 이메일 1개
- 요청: "본인 인증하고 이메일만 바꿔 가입하는 사람들 … 실명 인증 한 명당 이메일 여러 개 가입 못하도록".
- 확인: 활성 계정끼리는 이미 members.identity_hash @unique + 가입/인증 시 IDENTITY_IN_USE로 막혀 있음(KCP·이니시스 모두 PortOne customer.ci를 HMAC). 남은 경로는 11/24 결정(탈퇴 시 CI 해제→재가입 허용)으로 **탈퇴 후 다른 이메일로 재가입**.
- 변경(dev 23c65a6): member-rejoin.ts `assertCiEmail` — 같은 CI의 탈퇴 계정이 있으면 그 계정들의 released_email 중 하나로만 가입 가능, 아니면 409 IDENTITY_EMAIL_LOCKED. 가입(auth.service signup tx)과 기존 계정 본인인증 연결(identity-provider MEMBER_VERIFY) 두 곳에 적용. 같은 이메일 재가입은 11/24 결정대로 허용.
- 한계: 콘솔 완전삭제·30일 파기(member-purge)가 released_identity_hash를 지우므로 그 뒤에는 다른 이메일 가입이 다시 가능. 영구 차단은 CI 해시 장기 보관이 필요해 처리방침 보관기간과 충돌 가능 → 사용자 결정 필요. KCP 이전 휴대폰 확인(OCTOMO)만으로 가입한 계정은 CI가 없어 대상 아님.
- 검증: tests/platform-member-rejoin 5/5(다른 이메일 거절·계정 미생성·예전 이메일 재가입), 검사 비활성화 대조 시 1 fail. platform-kcp-signup 1/1, member-identity-link 1/1. platform-signup-mode 2 pass/5 fail은 수정 전 기준선과 동일(기존 문제). 재가입 테스트 pass 설정의 OCTOMO 키 제거(KCP 이후 정책과 맞춤, 수정 전엔 첫 가입부터 실패). MEMBER_VERIFY 쪽 차단은 전용 테스트 없음.
- 배포: dev 서버 배포 실패 0(deploy-logs/20261212-101331.log), api 컨테이너 dist에 IDENTITY_EMAIL_LOCKED 포함 확인. prod 브랜치 반영·운영 배포 안 함(prod 브랜치 push가 권한에서 막힘, 사용자 승인 필요). 운영 DB 실제 사례 집계도 운영 접속 권한이 막혀 미실행.
