ui/screens/workspace/graph

- 노드 사용성 개선
  노드가 선택 된 상태에서 한번 더 클릭하면 이름을 수정하도록 해놨는데, 드래그할 때 거슬리네, 그냥 옆에 연필띄워주자. 연필 아이콘 필요하면 lucide로 하고.

- 문서화 개선

- ui개선

  /\* 이번 세션작업 생략
  현재 모델 노드에서 텍스트 칸을 클릭하면 툴팁이 뜨는데 굉장히 조잡하고 쓸데가 없어. 이런 툴팁은 나와서도 안되고 우리만의 툴팁 ui도 만들어야해.

  우클릭 컨텍스트 메뉴(모바일의 롱프레스)에 대한 공용 기능도 추가해야해. 이건 나중에 별도 세션에 수행할거니 하지마.
  \*/

- 다이얼로그 레지스트리로 옮길 것 (interactions/dialogs)
  설정·사용량은 옮겼다. 남은 것: 내보내기(exportDialog/ExportDialog.tsx, 진단 목록·이동 버튼·결과 단계가 있어 '목록' 칸 종류가 필요), 종료 확인(FileBar.tsx의 저장 안 한 변경 확인, 버튼 셋이라 아래 줄만 쓰면 됨), 소스 미리보기(terminal/SourcePreview.tsx, 코드 본문이라 '본문' 칸 종류가 필요).

---

# 성능 부담 · 임시방편 정리 (2026-12-13, main 8e570a1 기준, PR #1~#23)

우선순위: **P1** 체감되거나 곧 문제 됨 · **P2** 탭·세션이 늘면 문제 · **P3** 정리 수준.
영향 수치는 코드로 추정한 값이고 실측이 아니다.

## A. 앱을 무겁게 만드는 처리

### A1 (P1) 매 프레임 스크롤백 전체를 캡처·직렬화·전송

- **어디:** `modules/terminal/src/display.rs` `Frame::capture_in`, `modules/terminal/src/lib.rs` `Console::frame`, `ui/screens/workspace/terminal/Terminal.tsx` `poll()`
- **무엇:** 화면이 바뀔 때마다 히스토리 512행 + 화면 행 전체를 `Row`/`Run`으로 다시 만들고(런마다 fg·bg hex 문자열), `chat::project`로 전체 블록을 다시 나눈 뒤, 프레임 통째로 JSON IPC로 보낸다. 백엔드에도 `previous`·`shown`·`drawn`·반환본까지 같은 행 배열이 3~4벌 복제된다.
- **왜 무거움:** 터미널 보기(`chat=false`)는 300ms 주기 제한을 안 받아서 스트리밍 중 50ms(입력 직후 16ms)마다 전체 프레임이 나간다. #23으로 Claude Code·Codex가 인라인으로 뜨면서 스크롤백이 금방 512행을 채우니 프레임이 늘 최대 크기다.
- **영향:** 프레임당 수백 KB 추정, 초당 최대 20~60회. CPU(직렬화·파싱)와 GC가 제일 먼저 체감될 곳.
- **제대로:** 행 단위 증분 전송(바뀐 행 번호 + 내용, 행에 안정 id). 색은 팔레트 인덱스로. 화면 밖 히스토리는 요청할 때만.

### A2 (P1) 터미널 보기가 전체 행을 가상화 없이 다시 그림

- **어디:** `Terminal.tsx` `<For each={terminalFrame()?.rows} keyed={false}>`
- **무엇:** 새 프레임마다 행 객체가 새로 오니 600여 행의 `Line`이 전부 다시 계산된다. 숨은 탭도 프레임을 받으면 DOM을 갱신한다.
- **제대로:** 보이는 행만 그리는 가상 스크롤 + A1의 행 id로 바뀐 행만 갱신.

### A3 (P1) 스크롤백이 꽉 차면 채팅 메시지가 매 프레임 다시 마운트됨

- **어디:** `Terminal.tsx` 채팅 `<For ... keyed={b=>b.start}>`, `cadence.rs` `shift()`
- **무엇:** 512행 한도에 닿으면 새 줄마다 모든 행 번호가 하나씩 밀린다. 블록 키가 시작 행 번호라 채팅 메시지 전체가 매번 새로 마운트된다(접기 애니메이션·열림 상태도 다시 시작될 수 있음). 백엔드는 같은 프레임에서 `shift()`를 두 번(최대 128×32행 비교) 돈다.
- **제대로:** 행·블록에 스크롤과 무관한 절대 번호(지금까지 쓴 총 줄 수 기준)를 붙이고 그걸 키로 쓴다. 그러면 `shift()` 탐색도 필요 없다.

### A4 (P2) 탭마다 독립 세션, 숨은 탭도 1초마다 프레임 읽기 (최대 64개)

- **어디:** `modules/terminal/src/lib.rs` `MAX_SESSIONS = 64`, `Terminal.tsx` `HIDDEN_READ_MS = 1000`
- **무엇:** 탭 하나 = 셸 프로세스 + 읽기·쓰기 스레드 2개 + 512행 Alacritty 그리드 + 프레임 복제본. 숨은 탭은 대기열·보고 진행 때문에 1초마다 `terminal_frame`을 부르고, 바뀌었으면 A1 전체 캡처가 돈다.
- **영향:** 그리드만 탭당 최대 수 MB(320열 기준), 프레임 복제본 포함 탭 수십 개면 수백 MB 가능.
- **제대로:** 대기열·보고 진행을 백엔드 타이머로 옮기고, 숨은 탭은 프레임을 만들지 않고 상태(활동 점)만 받는다.
- **2026-12-13 일부 반영:** 에이전트 실행·활동 점·보고 전송이 없고 백엔드에 읽을 게 없으면 숨은 탭은 폴링을 멈추고 다음 셸 출력(`terminal-wake`)이나 다시 보일 때까지 쉰다. 에이전트가 도는 숨은 탭은 여전히 1초 전체 캡처.

### A5 (P2) 쿼터 조회: Codex 로그 파일 통째 읽기, 직렬 조회

- **어디:** `integrations/agent_quota/src/lib.rs` `codex_log`, `modules/quota/src/lib.rs` `POLL = 300s`
- **무엇:** 5분마다 최근 Codex 롤아웃 로그를 최대 20개까지 `read_to_string`으로 전부 읽는다(로그는 수십 MB까지 커짐). Claude·Codex는 직렬 조회라 각 15초 타임아웃이면 최악 30초+.
- **제대로:** 파일 끝부분만 역방향으로 읽기, 소스별 병렬 조회.
- **2026-12-13 일부 반영:** Codex 로그는 끝에서 64 KB씩 거꾸로 읽고 첫 rate_limits 줄에서 멈춘다. 병렬 조회는 아직. (UI의 1분 폴링은 캐시 읽기라 가볍다.)

### A6 (P3) Git 탭 5초 폴링

- **어디:** `ui/screens/workspace/git/Git.tsx` `POLL_MS = 5_000`, `modules/git` `overview`
- **무엇:** Git 탭이 보이는 동안 5초마다 git 프로세스 6~7개(rev-parse, status, 브랜치, diff 두 층, log).
- **제대로:** 파일 감시(`.git/index`, HEAD, 작업 폴더) 이벤트로 갱신, 폴링은 백업으로 길게.

### A7 (P3) 작은 것들

- 매 캡처마다 제출 로그(최대 512개)를 통째로 `clone` (`lib.rs` `frame`).
- `shiki`는 `document/Code.tsx`에서만 쓰는데 그 파일을 import하는 곳이 없다. 번들에는 안 들어가지만 의존성만 남음 → 쓰거나 지우기.

확인했지만 무겁지 않은 것: 300ms 덮어쓰기 주기 자체, 한글 조합 오버레이(#20, 조합 이벤트 때만 갱신), UI 쿼터 1분 폴링. 백엔드에 대화 기록을 따로 쌓는 코드는 없다(#23은 인라인 실행으로 스크롤백에 남기는 방식).

## B. 임시방편에 가까운 처리

### B1 (P1) 채팅 시작 경계·클릭 펼침이 절대 행 번호라 스크롤백이 차면 어긋남

- **어디:** `display/startup.rs` `Startup.before`, `display.rs` `Frame.expanded`
- **무엇:** 에이전트를 띄운 시점의 행 번호로 채팅 시작을 자르고, 클릭한 항목도 행 번호로 기억한다. 512행 한도 뒤 밀림 보정이 없어서, 인라인 모드 긴 세션에선 앞쪽 대화가 실제로 밀려나기 전에 채팅에서 잘리고 클릭 펼침 판정이 다른 항목에 붙을 수 있다. 시작 배너가 채팅에 섞이는지도 실앱 확인 필요.
- **제대로:** A3의 절대 줄 번호로 기준을 옮긴다.

### B2 (P1) 인라인 모드 강제 (#23)

- **어디:** `modules/terminal/assets/agent-launch.json` `env`/`args`, `integrations/local_shell` `set_env`
- **무엇:** Claude Code는 바이너리 안 문구에서 찾은 비공식 환경변수 `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`, Codex는 피커로 띄울 때만 `--no-alt-screen`(손으로 `codex` 치면 전체 화면). 대화가 512행 스크롤백에만 남아서 긴 대화는 결국 잘린다.
- **제대로:** 에이전트 출력의 영구 기록(턴 단위 transcript)을 백엔드가 소유하고 채팅은 그걸 그린다. 그리드는 화면 표시용으로만.

### B3 (P1) 입력창 판정: 마커 글자 + 커서 위치 + 아래쪽 규칙선 대체 (#15, #23)

- **어디:** `display/startup.rs` `borders`, `terminal-patterns.json` 입력 마커, `display/layout.rs` `Line::read`
- **무엇:** `❯`/`›` 같은 마커와 위아래 가로선으로 에이전트 입력창을 찾고, 커서가 다른 데 있으면 맨 아래 규칙선 사이를 입력창으로 친다. 이번에 NBSP(U+00A0) 때문에 입력창을 통째로 못 찾은 것처럼, CLI가 그리는 방식을 조금만 바꿔도 채팅 전체가 "터미널 화면" 블록 하나로 무너진다.
- **제대로:** 셸은 OSC 133처럼 마크를 쓰니, 에이전트도 가능하면 구조화 출력(`--output-format stream-json` 류, 훅)으로 턴 경계를 받는다. 화면 판정은 대체 경로로만.

### B4 (P2) 도구 호출 접기 = 흐린색 의존 (#3), 클릭 후 늘어남으로 접기 판정 (#13)

- **어디:** `display/chat.rs` `muted`, `expanded`
- **무엇:** 첫 줄이나 바로 아래 들여쓴 줄이 DIM/기본색 아님이면 도구 호출로 접는다. 테마·CLI 색이 바뀌면 바로 깨진다. 펼친 내용은 "클릭한 항목 아래에 들여쓴 줄이 늘었는지"로만 안다(최근 16개).
- **제대로:** B3과 같이 구조화 출력의 도구 호출 이벤트. 그 전까진 색 판정을 한 함수·데이터로 모아 테스트 픽스처를 실제 캡처로.

### B5 (P2) 타이밍 상수로 맞춘 판정 (#1, #3, #20)

- **어디:** `display/cadence.rs` `INTERVAL 300ms`, `VOLATILE_FOR 2s`, `TICK_GROWTH 8`, `SUBMIT_SETTLE 500ms`; `services/terminal.ts` `SUBMIT_SETTLE_MS`; `Terminal.tsx` IME Enter 재전송 30ms
- **무엇:** 2초 안에 폭 유지 변경이 있던 줄이 8칸 이하로 늘면 틱으로 본다. 전송 후 0.5초는 출력을 보류(첫 출력이 그만큼 늦게 보임). 조합 끝 키는 30ms 안에 다시 안 오면 대신 보낸다. 전부 지금 Claude/Codex 렌더링과 브라우저에 맞춘 값.
- **제대로:** 상수를 `Timing` 하나로 모으고 settle 기본값은 백엔드 소유(UI 상수 제거). 근본적으로는 B3이 되면 틱·보류 추정 자체가 필요 없다.

### B6 (P2) 쿼터: 비공식 엔드포인트와 agy CLI 호출 (#2, #5)

- **어디:** `integrations/agent_quota`
- **무엇:** Claude `api.anthropic.com/api/oauth/usage`, Codex `chatgpt.com/backend-api/wham/usage`는 문서화 안 된 경로. agy는 `agy -p /usage`를 실행(조회할 때마다 Google 쪽 쿼터 갱신이라 수동 전용). 실패하면 원인이 `FAILED` 하나로 뭉개진다. 실제 토큰으로 확인 안 됨.
- **제대로:** 오류에 세부 코드(HTTP 상태·파싱 실패), 응답 스키마 변경 감지, 공식 API가 생기면 교체.

### B7 (P2) 모델 목록이 정적 JSON (#19)

- **어디:** `modules/terminal/assets/agent-launch.json`, `launch.rs` `plain()`
- **무엇:** 모델 id를 손으로 적어둠(앱 업데이트로만 갱신). agy 모델 목록은 비어 있고 세션 안 모델 전환 명령도 없음. 직접 입력 값은 셸 인용 없이 넣으려고 `[A-Za-z0-9._-:/]`만 받아서 `opus[1m]` 같은 이름이 거절된다. Codex `xhigh`, `/model --reasoning` 전환은 실제 CLI에서 확인 안 됨.
- **제대로:** CLI에서 모델 목록을 읽어오기(가능한 곳), 값은 셸별 인용(`local_shell::quote` 재사용)으로 넣어 문자 제한 제거.

### B8 (P3) 감사 보고서에서 남은 것

- **#7 표시 판단이 프론트로 샘:** `Terminal.tsx` `joined`(`endsWith("  ")`), 모노 그리드 종류 목록, `run().bg==="#16181d"` 기본 배경 비교, 턴 종료 상태 목록. 블록 kind/state가 문자열.
- **#4 셀 크기 8×22 단일 출처 아님:** `lib.rs` `TextAreaSizeRequest`, `local_shell` 픽셀 크기, `Terminal.tsx` `/22`·`*22`, CSS `lineHeight 22px`. 폰트·줌 바꾸면 클릭 좌표와 PTY 크기가 어긋남.
- 방향은 2026-12-13 기술부채 감사 보고서 항목 4·7 그대로 (kind/state enum, 백엔드가 `joined`·그리드 여부·팔레트 인덱스 전달, 프론트가 실측 셀 크기를 resize에 실어 보냄).

### B10 (P2) 터미널 보기가 바뀔 때마다 프레임 전체를 다시 보냄

- **어디:** `terminal_frame`(`Console::frame`), `Terminal.tsx` `poll`
- **무엇:** 한 글자만 바뀌어도 스크롤백 포함 모든 행을 JSON으로 다시 보낸다. PTY 크기가 고정이라 행 단위 차분을 걸기 쉽다.
- **제대로:** 행마다 세션 줄 번호(`Frame.first` 기준)와 바뀐 순번을 두고, 리더가 받은 순번을 보내면 그 뒤로 바뀐 행만 준다(채팅 `ChatCursor`와 같은 방식). 같은 흐름을 모바일 WebSocket이 쓴다.

### B9 (P3) 웹뷰 기본 메뉴는 릴리스 빌드에서만 막음 (#12)

- **어디:** `ui/shell/main.tsx`
- **무엇:** 개발 빌드는 검사(DevTools) 때문에 일부러 남겨서, 개발 중엔 앱 메뉴가 없는 곳에서 뒤로·새로고침 메뉴가 뜬다. 의도된 동작이라 우선순위 낮음.
- **제대로:** 개발 빌드는 앱 메뉴에 "검사" 항목을 넣고 기본 메뉴는 항상 막기.

---

# 설정 화면으로 옮길 후보 (2026-12-13)

설정 틀(`settings.json`, core/policy)이 생겼다. 지금 따로 사는 사용자 선호 파일 중 옮길 만한 것:

- [x] **quota-view.json** 사용량 남음/사용됨 → `usage.showUsed`로 옮김. 예전 파일 값은 한 번 이어받고 파일은 남겨 둠(다음 정리 때 지워도 됨).
- [ ] **agent-choices.json** 마지막 프로바이더·모델·effort 선택 → "기본 에이전트" 설정 후보. 직접 입력한 프로바이더·모델 목록은 사용자 데이터라 그대로 두고, 마지막 선택만 옮길지 정하기.
- [ ] **terminal-patterns.json** 상호작용 인식 정규식 → 설정 화면에 "고급: 패턴 파일 열기" 정도만. 내용은 규칙 데이터라 settings.json에 넣지 않음.
- [ ] **window.json** 창 크기 → 옮길 필요 없음(자동 저장 상태). "시작 창 크기 기억" 켜기/끄기 정도만 후보.
- [ ] **workspaces.json**, **layouts.json**, **git-view.json**, **model-usage.json** → 사용자가 고르는 설정이 아니라 작업 상태라 옮기지 않음.
- [ ] 코드 상수 중 설정 후보: `SUBMIT_SETTLE_MS`(채팅 전송 후 출력 보류 0.5초), 터미널 기록 512행, Git 새로 고침 5초, 쿼터 조회 5분, 숨은 탭 프레임 1초. 채팅·터미널 쪽은 해당 작업이 끝난 뒤 키로 뺄지 정한다.
- [ ] 설정 창: 검색, 항목이 늘면 분류별 화면 나누기, "settings.json 열기" 버튼.

---

# Zero-App Phase 1·2 (모바일 원격) 구현 계획 (2026-12-13 확정)

근거: `docs/ZeroAppArchitecture.md`. Phase 3·4·Atlas·Watchdog 구현은 제외(이벤트 봉투만 Watchdog이 쓸 수 있게 일반형).

**확정 사항**

- 별도 데몬 없음: 현재 Tauri 앱이 트레이 상주. 창 닫기 = 트레이로 숨김, 명시적 종료 = 서버·셸 정상 종료. 창을 다시 열어도 코어·서버 재생성 없음.
- 데스크톱·브라우저 모두 같은 HTTP/WS. Tauri IPC는 기동(로컬 세션), 창 조작, 네이티브 기능(파일 대화상자·드롭·스크립트 실행·프로젝트 열기/저장/내보내기)에만. 한 기능에 전송 하나.
- 로컬 HTTP/WS 서버는 항상 루프백. 원격 토글은 외부 노출(Tailscale Serve, Funnel 금지, 기존 serve 설정 안 덮음)만 제어. 코어는 contract `RemoteExposure`만 안다.
- 로컬 시크릿: 실행마다 메모리 생성, IPC로만 전달(디스크 없음).
- 페어링: 주소 QR(인증 정보 없음) → 홈 화면 추가 → PWA에서 데스크톱이 띄운 6자리 일회용 코드 입력(만료·재사용 방지·시도 제한) → 데스크톱 승인(권한 선택). 기기 토큰은 해시만 저장, 미사용 30일 만료, 철회 시 활성 연결 즉시 종료.
- 권한: 조회 ⊂ 입력 ⊂ 관리(원격) / 로컬 전용(원격 토글·기기 승인·철회·보안 설정·네이티브 파일·스크립트). 검사는 Rust 서버에서.
- 브라우저: iOS Safari 16.4+, Android Chrome 우선, 그 밖은 웹 표준 범위. 공통 구현+기능 감지, 확인된 차이만 파일 분리해 주입.

**크레이트(승인)**: `integrations/web_host`(Axum), `integrations/tailscale`, `modules/remote_access`, `app/host`(Tauri 무관 컴포지션: 명령 표·서버 조립). 새 core 계층 없음.

**완료 조건(이 환경)**: cargo test(인증·권한·코드 만료/재사용/시도 제한·철회·Host/Origin·핸드셰이크), typecheck·pnpm test, 개발 러너 + Chromium 모바일 에뮬레이션 확인. 실제 iOS/Android·Tauri 빌드(webkit2gtk 없음)는 사용자 확인 단계.

# Easy Connect (2026-12-13 구현)

범위: 최소 구현·유지보수 비용 우선. 기존 Solid.js 빌드를 그대로 정적 호스팅(Cloudflare Workers Builds → Static Assets), Bootstrap·버전별 사이트·TURN·자체 백엔드 없음. Nostr는 암호화된 협상에만. 직접 연결 실패 시 Private Connect(Tailscale) 안내. 구조와 규칙은 `docs/architecture.md` §7.

- WebRTC 라이브러리: webrtc-rs(ICE·STUN 후보 수집과 tokio 통합이 내장돼 작성할 코드가 적음). str0m은 UDP 루프·후보 수집을 직접 써야 해 제외.

**남은 확인(사용자 환경)**

- Tauri 빌드(Windows): 새 의존성(webrtc, nostr)으로 `pnpm tauri build`.
- 실제 기기: iOS Safari·Android Chrome에서 QR 열기 → 승인 → 재접속, 홈 화면 추가 후 주소 조각(`#h=…`) 유지, 백그라운드 복귀·Wi-Fi↔LTE 전환 뒤 재연결.
- 공개 Relay(damus·nos.lol·primal)와 STUN(google·cloudflare)이 실제로 kind 25050을 전달·응답하는지.
- Cloudflare: `dliteloom.com` 존 등록, Workers & Pages → Import a repository로 이 저장소 연결(빌드 명령 `pnpm build`, 배포 명령 `npx wrangler deploy`, 빌드 변수 `NODE_VERSION=22`·`PNPM_VERSION=10`). 프로덕션 브랜치에 푸시될 때 배포되고, 첫 배포가 `app.dliteloom.com` 사용자 도메인을 만든다.
- iOS: Safari에서 "연결 링크 복사" → 홈 화면 앱에서 붙여 넣기 흐름, Android: 설치 앱이 저장소를 공유해 바로 페어링되는지.
- 늦은 후보 묶음이 실제 이동통신망(LTE·5G)에서 연결을 살리는지.

# Zero-App Phase 3(원격 실행)·4(푸시) 일부 (2026-12-13 구현)

범위: 승인한 권한(입력·관리) 그대로 동작, 한 세션의 동시 입력은 데스크톱 우선(기기는 다른 곳이 5초 안에 입력했으면 거절), 설정 창 "알림" 섹션(이 기기 구독, 시험 "알림 전송"). 구조와 규칙은 `docs/architecture.md` §7.

**크레이트**: `integrations/web_push`(RFC 8291·8292, SSRF 차단 전송), `modules/push`(VAPID 키·구독·시험 전송). 계약 `PushTransport`는 core/contract.

**남은 일**

- [ ] Watchdog 규칙 및 기계적 검증(Phase 3) — 나중에.
- [ ] 알림 정책과 실제 알림(작업 끝남·입력 대기 등 어떤 일에 보낼지), 알림에서 해당 세션으로 이동(Phase 4).

**남은 확인(사용자 환경)**

- Android Chrome: 설정 → 알림 → "현재 기기에서 알림 활성화" → "알림 전송"이 잠금 화면에 뜨는지, 누르면 앱이 열리는지. iOS 16.4+: 홈 화면 앱에서 같은 흐름.
- 데스크톱 창의 "알림 전송"이 알림을 켠 모든 기기에 가는지, 기기 철회 뒤에는 가지 않는지.
- 입력 권한으로 승인한 기기에서 채팅·터미널 입력, 관리 권한 기기에서 설정 저장. 데스크톱 기기 목록에서 권한을 바꾸거나 철회하면 연결된 기기에 바로 적용되는지. 이전 빌드에서 등록한 기기는 다시 등록해서 정리한다(마이그레이션 없음).
- Windows Tauri 빌드: 새 의존성(reqwest rustls·aws-lc-rs).
