# DliteLoom 아키텍처 문서

> 메타 규칙은 재서술하지 않으며, DliteLoom 프로젝트 고유의 구조와 계약만 정의한다.

---

## 1. 백엔드 아키텍처 (FSA v2)

### 구조 원칙

* **세그먼트 계층 (3-2, 3-5):** 백엔드는 Rust 단일 언어이므로 세그먼트 계층을 전역 생략한다. `ui/`는 TypeScript 별도 트리로 관리한다(3-1 면제).
* **컴포지션 루트:** `app/host`(`loom_host`, Tauri 비의존)가 코어·모듈·HTTP/WS 호스트를 조립하고 전체 명령 표면을 관리한다. `app/`(Tauri 실행 크레이트)은 `loom_host`를 구동하고 창·트레이·OS 네이티브 기능만 연결한다. 새 Rust 크레이트는 루트 `Cargo.toml`의 `members`에 등록한다.
* **호출 경계 (5-4):** 데스크톱 창과 원격 기기 모두 공통 호스트 세션(WebSocket / WebRTC)으로 명령(`call`→`reply`)과 이벤트(`event`)를 주고받는다(§7). Tauri IPC는 기동(`local_session`), 종료 확인(`quit_app`·`quit_cancelled`·`quit-requested`), 창 조작, 네이티브 전용 기능(`open_project`·`save_project`·`export_bundle`·`import_script`·`pick_script`·`run_script`·`import_documents`·`inspect_files`·`terminal_drop_text`·`workspace_pick_folder`)에만 사용한다. 하나의 기능은 단일 전송 경로만 가진다.
* **생명주기:** 앱은 시스템 트레이에 상주한다.
* 창 닫기: 창 크기를 저장하고 숨김 처리(코어·서버 유지).
* 트레이 열기/클릭: 창 재표시.
* 명시적 종료(트레이·앱 메뉴): 미저장 변경 확인 → 셸 세션 종료 → 서버 종료(연결 종료 코드 `1001`) → 앱 종료.



### Core 계층 (4-3)

#### `storage_io` · `core/policy` (`loom_policy`)

* **`storage_io::AppData`:** 앱 데이터 루트 경로를 받아 Record별 파일 경로와 탭별 세션 폴더(`session_dir`)를 제공한다. `replace`(임시 파일 후 교체, 읽는 쪽은 이전 또는 새 파일만 봄)·`append_line`(줄 단위 추가)로 앱 데이터를 쓴다.
* **`loom_policy`:** `KEYS`(점 표기 키·타입·기본값·한도), `settings.json`(버전·중첩 객체), 앱 전역 저장소 `loom_policy::store()`를 관리한다.
* 관대한 로드: 누락되거나 타입이 잘못된 키는 기본값으로, 범위 밖 숫자는 가까운 한도로 보정한다. 알 수 없는 키(상위 버전 키 포함)는 파일에 그대로 보존한다.
* 손상 복구: JSON 파싱 실패 시 기본값을 적용해 UI에 알리고, 다음 저장 시 파일을 새로 쓴다.
* 원자적 갱신: 파일 쓰기가 성공한 뒤에만 메모리 상태를 반영하고 구독자에게 통지한다.



#### `core/contract` 계약 목록

| 계약 | 소유 모듈 | 역할 및 주요 타입 |
| --- | --- | --- |
| `FileProbe` | `loom_file` | 로컬 파일 존재 여부 및 속성 조회 |
| `BundleFile` | `skill_bake` | 내보내기 출력 상대 경로와 완성된 바이트 쌍 |
| `QuotaSource` | `quota` | 에이전트별 잔여 사용량 창(`five_hour`·`seven_day` 등, 적용 모델 범위, 사용률, 초기화 Unix 초) 조회. 조회 비용이 큰 에이전트는 `on_request`로 표시해 요청 시에만 읽음 |
| `Agent` | — | 에이전트 목록의 단일 출처(키, 제품명, 셸 실행명 `launchers`, 실행 명령 파싱 순수 함수). 에이전트 추가 시 이 열거형과 `QuotaSource` 구현만 수정 |
| `Repository` | `git` | 로컬 저장소 루트·HEAD·브랜치·커밋 범위·층(커밋/스테이징/작업 트리)별 변경 파일과 hunk 조회, 브랜치 전환·생성 |
| `Settings` | `policy` | 사용자 설정의 정적 타입 표현 |
| 채팅 기록 프로토콜 | `terminal` | `ChatEntryKind`(user·agent·fold·note·status), `ChatOrigin`(terminal·chat·engine), `ChatInput`·`ChatEntry`·`ChatTurn`·`ChatHistory`·`ChatCursor`·`ChatUpdate`. UI·전송 방식과 무관한 이어받기 형식(§6) |
| 권한 판정 | `remote_access` | `Scope`(`view ⊂ manage`), `Principal`(anonymous·device·local), `Access`(public·device(scope)·local). 권한 판정은 `Principal::allows` 단일 함수로 수행 |
| `RemoteExposure` | `remote_access` | 루프백 포트를 원격 HTTPS 주소로 노출·철회. 실패 시 `ExposeError`(Missing·Stopped·NoHttps·Taken·Public·Failed) 반환 |
| `Reach<K>` | `remote_access` | 연결 진입 경로 구분(`Local`·`Remote`·`Peer(키)`) |
| `Link` | `web_host` | 텍스트 메시지 송수신·종료 연결 추상화. WebSocket과 WebRTC DataChannel이 동일 세션·핸드셰이크·권한 검사를 공유 |
| `PushTransport` | `push` | VAPID 키 생성·공개키 계산·구독 검증(`accepts`)·Web Push 전송. 대상 `PushTarget`(endpoint·p256dh·auth), 결과 `PushSent`(Delivered·Gone·Refused·Failed) |
| `AgentRuntime` · `AgentHandle` · `AgentSink` | `agent_session` | ACP 에이전트 연결(`connect`: 키로 어댑터 시작·`AgentCapabilities`), 세션 열기(`new_session`·`load_session`, 리플레이는 load 응답 전 업데이트로), `prompt`→`TurnEnd`(`StopReason`·`TurnUsage`), `cancel`(대기 권한 일괄 거절), `set_option`(`ConfigValue`), 권한 `answer`. 진행 상황은 모듈이 구현한 `AgentSink`가 `AgentUpdate`(Chunk·Tool·Plan·Usage·Options·Commands·Title·Permission·Ended)로 순서대로 수신. 값은 빌린 뷰이며 뷰만 렌더링하는 값(도구 호출 내용·plan·비텍스트 블록)은 ACP 원문 JSON. 설정 옵션은 `category`(`model`·`thought_level`·`mode`·`speed`)로 의미를 구분. 오류 `AgentError`(Missing·SignedOut·Refused·Ended·Failed) |
| `AgentSessions` | `terminal` | 셸 프롬프트에서 시작된 에이전트 세션(폴더, 시작 Unix ms)을 CLI 로그에서 추적해 마지막 모델·effort·기록 시각과 프롬프트별 도구 호출(`AgentCall`: 이름·입력·결과) 반환 |

### 도메인 모듈 (`modules/`)

* **`modules/remote_access` (`loom_remote`):** 원격 접근 설정과 인증 상태를 관리한다.
* **기본 인증:** `remote.json`(토큰은 SHA-256 해시만 저장), 페어링 코드(6자리·5분·5회·1회용, 요청 분당 10회), 승인 대기 요청(5분·최대 4건), 기기 토큰(미사용 30일 만료, 최대 32대, 상수 시간 비교), 주소 QR(SVG).
* **Easy Connect:** 활성 토글, 데스크톱 Nostr 키(`easy_key`), 사이트 주소(`easy_site`, `https` 또는 `localhost`만 허용), 릴레이 목록, 연결 티켓(128비트·5분·페어링용 1회성), 협상 수락(`admit`: 분당 30건, 등록 기기 키 또는 유효 티켓 필요, 오퍼 SDP 내 `sha-256` 지문 필수).
* **바인딩 및 차단 규칙:** 기기 토큰은 첫 Peer 인증 시 해당 키에 고정되어 이후 해당 키로만 통한다. 모든 변경은 파일 쓰기 성공 후 반영한다. Tailscale 연결은 Private Connect가, Peer 연결은 Easy Connect가 켜져 있어야 하며 둘 다 꺼지면 모든 기기 토큰이 거부된다.


* **`modules/push` (`loom_push`):** Web Push 알림을 관리한다.
* VAPID 비밀키(`push.json`의 `vapid`, 첫 사용 시 생성) 및 구독 목록(소유자 = 기기 ID 또는 `desktop`, 동일 endpoint 교체, 소유자당 4개·전체 64개).
* 시험 알림은 분당 6회 제한(기기는 본인 구독만, 데스크톱은 전체). 푸시 서비스가 `404`·`410`을 반환한 구독은 자동 삭제한다.
* 페이로드는 코드(`{"kind":"test"}`)만 담고 표시 문구는 서비스 워커가 생성한다. 명령은 싣지 않는다.


* **`modules/agent_session` (`loom_agent_session`):** 탭당 ACP 에이전트 세션 1개를 소유한다(`Sessions<R: AgentRuntime>`).
* **실행:** 세션당 워커 태스크가 연결 → 세션 열기(새 세션은 `settings` 적용, 재개는 `session/load`, 실패 시 새 세션) → FIFO 큐(64건)의 프롬프트를 하나씩 전송. 상태 `starting·idle·running·awaiting_permission·cancelling·ended`. `cancel`은 대기 권한을 거절하고 큐를 `unsent`로 돌려준다. 종료된 에이전트는 `restore`로 재연결.
* **대화:** 프롬프트 1개 = 턴 1개(`ChatTurn<AgentEntry>`: user·message·thought·content·tool·plan·end). 도구 호출은 ACP JSON 필드 병합. 읽기는 `ChatCursor` 델타(`read`)와 세션 상태(`status`: 옵션·명령·권한 요청·큐·`unsent`·`Metrics`), 33ms마다 스냅샷 게시 후 `wake(tab)`.
* **저장:** `sessions/<tab>/`의 `meta.json`(에이전트·CWD·외부 세션 id·epoch)·`turns.jsonl`(확정 턴 추가, 보관 수 2배+8 초과 시 재작성)·`pending.json`(진행 중 턴, 1초 간격). 복원 시 중복·찢어진 줄 제거, 미완료 턴은 `end{stop: null}`로 확정. 로컬 턴이 있으면 `load` 리플레이는 무시, 없으면 리플레이로 채움. 외부 세션 id는 영숫자·`-_.:` 128자 이하만. `close(tab)`은 폴더 삭제, `close_all`은 보존. 보관 한도는 `chat.historyLines`(줄 수). 에이전트별 마지막 옵션은 `agent-options.json`.
* **`modules/git` (`loom_git`):** 작업 폴더의 Git 상태를 층 스택(작업 트리 → 스테이징 → 기준 외 HEAD 커밋 최신 50개 → 기준)으로 조립한다. 작업 폴더·저장소별 기준(`git-view.json`)과 브랜치 전환·생성 요청을 관리한다. 기준은 `사용자 선택 → 현재 브랜치 upstream → 없음(커밋 층 생략)` 순으로 결정한다.
* **`modules/workspace` (`loom_workspace`):** 사이드바 배치(`workspaces.json`)를 관리한다. 워크스페이스(작업 폴더 1개, 미지정 시 홈 + 탭 목록)의 탭은 `kind`가 `agent`(기본, ACP 에이전트 세션) 또는 `terminal`(셸)이며 탭 ID가 세션 키다. 워커(`parent`)는 최상위 에이전트 탭 아래에만 붙고 터미널 탭은 부모·자식이 없다(정규화로 강제). 워크스페이스 최대 64개, 워크스페이스당 탭 16개, 탭 ID는 전역 유일하다. 재시작 시 배치만 복원하고 셸은 탭을 처음 열 때 시작한다.
* **`modules/skill_bake`:** 노드 그래프 기반 스킬 문서 생성 및 검증을 담당한다.
* 내장 YAML·Markdown 템플릿, 문서 시드(생성 섹션 추가·프리셋 꼬리 교체), 원본 블록 구간, 프로젝트 입력·문서별 출력·진단 형식 및 순수 변환을 포함한다.
* **규칙·템플릿 데이터:** `graph-rules.json`(하위 스택 호스트·역할당 모델 수·연결 금지·쌍 유일·연결 성격·오케스트레이터 판정. 연결 성격은 양끝 노드 종류로 결정: 진입점에서 나가거나 스킬로 들어가는 연결은 문서 참조(이름·경로·설명), 그 밖은 통신), `block-templates.json`(노드별 언어 무관 기본 블록과 제목 키 목록, YAML 문서는 모두 `YamlEntry`), `locales/<언어>.json`(제목 키 문구와 슬롯 안내. 블록 `description`이 비면 안내 문구 삽입).
* **통신과 지시 사항의 경계:** 통신 슬롯은 대화 상대별 항목(이름·지시어·경로·설명) 아래에 내가 쓰는 통신 언어(`MessageLang`)와 통신 포맷(`MessageFormat`, 파일이면 공용 `messageDirectory` 경로 포함)을 담는다. 두 값은 노드에 하나씩이며 모든 상대에게 같다. 모델 슬롯도 같은 모양으로 상대 아래에 모델을 들여쓴다. 지시 사항은 생각 언어·규칙·스크립트 등 내가 일하는 방식을 짧은 문장으로 담고 통신 언어·포맷은 담지 않는다. 진입점 규칙·공용 파일 참조를 포함한 문장 틀은 모두 `instruction-phrases.json`에 두고 Rust는 값만 채운다.
* **현지화 정책:** 앱 생성 블록 제목은 키로만 저장해 UI·생성 문서에서 사용자 언어로 표시하며, 사용자 추가 블록(`custom`)만 문구를 직접 가진다. 키 목록에 없는 제목은 변환하지 않고 스키마 위반(`FORMAT`)으로 거부한다(파일 열기·저장, 프리셋 읽기·저장, JSON 적용). Rust 소스에는 사용자 문구를 두지 않는다.
* **엔트리·일관성:** `CLAUDE.md`·`AGENTS.md`의 엔트리 진입 줄과 설치 경로를 관리한다. Entry 문서 지시 최상단에는 진입점 규칙(`instruction-phrases.json`의 `entryRule`: 스킬 형식을 따르지 않은 입력은 라우팅·위임 없이 현재 세션이 직접 응답)을 구조적으로 삽입한다. UI는 동일한 `graph-rules.json`을 기계적으로 적용하며 `graph-cases.json`으로 양단 일치 여부를 검증한다.



### 데이터 흐름 및 채널 명세

#### 터미널 · 채팅 · 에이전트 세션

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `modules/terminal → Shell ← local_shell::LocalShell` | 데스크톱 셸 PTY 열기(시작 폴더, 없거나 사라졌으면 홈)·크기 조절·입출력 |
| 6-6 | `app → loom_terminal::Console` | `terminal_start`·`terminal_frame`·`terminal_input`·`terminal_close`·`terminal_rest`(읽을 내용이 없으면 다음 셸 출력 시 `terminal-wake` 1회 예약). 탭 ID별 세션 최대 64개(초과 시 `sessions` 거절), 세션별 셸·화면·채팅 속도·대기열 독립, 공용 화면 기록 512행, 쓰기 큐 64건(사용자 입력 초과 시 거절, 응답은 대기). `terminal_start`는 탭의 워크스페이스 폴더에서 셸 시작 |
| 6-6 | `app → Console::open_link + loom_file::terminal_link` | `terminal_link`: 현재 프레임의 링크 검증 후 로컬 UTF-8 소스 미리보기(최대 2 MiB) 또는 HTTP(S) 브라우저 열기 |
| 6-6 | `app → AppData → read_seeded_json + load_patterns` | `terminal-patterns.json` v1을 첫 세션 시작 시 앱 데이터 폴더에 생성. `notices`·`options`·`navigation`·`answers`는 상호작용 인식용 Rust 정규식 배열(에이전트 실행 명령 인식은 `Agent::from_command`, 구버전 `launchers` 무시), 재시작 시 적용. 로드·컴파일 실패 시 사용자 파일 보존 후 내장 데이터 사용 |
| 6-6 | `app → AppData + loom_file + CustomAgents` | `agent_catalog`·`save_agent_entry`·`save_agent_choice`: 채팅 드롭다운 데이터. 내장 목록은 `modules/terminal/assets/agent-launch.json`(`model`·`effort`의 `{}` 치환, 세션 내 전환 명령 `switch_model`·`switch_effort`, 모델별 effort 목록)으로 앱 업데이트 시 갱신. 사용자 정의 프로바이더(셸 명령 한 단어)·모델과 최근 실행 선택(최신 16개, 시작 패널 정렬 기준)은 `agent-choices.json`(프로바이더 32개·프로바이더당 모델 64개). 값은 따옴표 없이 모든 셸에서 단일 토큰으로 읽히는 문자(영문·숫자·`. _ - : /`, `-` 시작 금지)만 허용 |
| 6-6 | `app → Console::input(Launch)` | 셸 프롬프트(OSC 133)가 보이고 입력 중인 명령이 없을 때만 시작 패널 선택으로 CLI 실행 명령 입력(출처 `engine`, 실행 선택 및 알려진 모델·effort 갱신). 프롬프트 부재 시 `launch`, 입력 중이면 `draft`, 명령줄 불가 값이면 `choice` 오류. 프롬프트 상태는 `terminal_frame.shell_prompt`로 전달 |
| 6-6 | `app → Console::input(Switch)` | 실행 중인 에이전트의 모델·effort 변경 시 다음 전송 전에 CLI 전환 명령을 선행 삽입. 조건: 입력칸이 비고 출력이 1.5초 정지(작업 중·초안 존재 시 대기). 대기 중 전송은 전환 뒤에 줄 서며, 이후 입력칸이 비면 줄 간격 0.7초로 순차 입력(90초 초과 시 포기). 대화 전 메뉴(폴더 신뢰·업데이트) 응답은 즉시 전달하며 90초에서 제외. 미전송 메시지는 `terminal_frame.unsent`(`seq`, `texts`)로 반환해 입력창 복원. 현재 실행 선택으로 되돌리면 대기 전환 취소. 전환 명령이 없는 변경은 무시. 채팅 입력·드롭다운은 에이전트를 새로 띄우지 않음(Launch 전용). 상태는 `terminal_frame.agent`(대기 전환 포함)와 `agent_wait`(`applying`·`busy`·`draft`)로 노출 |
| 6-6 | `app → Console::follow` | 셸 마크 명령줄이 에이전트를 실행하면 프로바이더는 즉시, 모델·effort는 에이전트 로그 첫 턴부터 `terminal_frame.agent`에 반영(터미널 `/model` 입력도 다음 턴 로그로 추적). 마지막 실행·전환 이전 로그, 대기 전환 존재 시, 한 단어가 아닌 값은 무시. 미확인 항목은 `terminal_frame.agent_known`으로 표시해 UI에 '알 수 없음' 노출 |
| 6-1 | `modules/terminal → AgentSessions ← agent_sessions::AgentLogs` | `terminal_frame`에서 세션당 2초마다 `Console::follow`에 주입. **Codex:** `sessions/YYYY/MM/DD/rollout-*.jsonl` 중 첫 줄 `session_meta`의 cwd·timestamp가 일치하는 가장 이른 세션의 마지막 `turn_context`(model·effort). **Claude Code:** `projects/*/*.jsonl` 중 첫 줄들의 cwd·timestamp가 일치하는 세션의 마지막 assistant 줄 `message.model`(서브에이전트·`<synthetic>` 제외, effort 미기록). **Antigravity:** 로그 없음. 찾은 파일은 캐시해 이후 끝에서 역순 읽기. 턴별 도구 호출(요청 시에만, 파일 끝 64 MiB): Claude Code는 텍스트 user 줄=프롬프트, assistant `tool_use`=호출, user `tool_result`(id 매칭)=결과; Codex는 `user_message`=프롬프트, `…_call`=호출, `…_call_output`(`call_id` 매칭)=결과. 입력은 `키: 값` 줄 형식, 결과는 40줄·4000자 제한 |
| 6-6 | `app → Console::chat` | `terminal_chat(tab, cursor)`: 커서 이후 확정 턴과 변경 시에만 살아 있는 꼬리 프레임 반환(§6). 원격 리더도 `Console::chat_reader`의 `ChatStore::read`를 동일 커서로 호출 |
| 6-6 | `app → Console::activity + AgentLogs` | `terminal_activity(tab, turn)`: 마지막 에이전트 실행(프롬프트 복귀 후 포함) 이후의 제출과 로그 프롬프트를 공백 제거 문자열로 순서대로 매칭해 도구 호출 반환. 로그 없거나 미기록 제출(슬래시 명령·메뉴 답)은 `null` |
| 6-6 | `app → Console::input` | `QueueReport`로 세션별 완료보고 대기(64건·본문 합계 60 KiB, 초과 시 거절), `SendReports`로 클릭 시점까지 일괄 전송. PTY 쓰기 완료 시 해당 묶음 제거, `terminal_frame.reports`에 대기 수·진행·복원 상태 제공 |
| 6-6 | `app → local_shell::quote_paths` | `terminal_drop_text`: 드롭 경로를 로컬 셸 규칙으로 인용(Windows PowerShell은 필요 시 큰따옴표, `$`·백틱 포함 시 작은따옴표 / POSIX·fish는 작은따옴표). 공백 구분·끝 공백, 제어 문자·비 UTF-8 제외. 채팅은 커서 삽입, 터미널은 단일 Paste |

#### 에이전트 세션 (ACP)

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `modules/agent_session → AgentRuntime ← acp_runtime::AcpRuntime` | 앱 주입. 키로 어댑터 시작(내장 `antigravity`·`claude`·`codex` + 사용자 추가 `agent-adapters.json`), 세션 열기·재개·프롬프트·취소·설정·권한 회신. 업데이트는 모듈의 `AgentSink`로 |
| 6-6 | `app → loom_agent_session::Sessions` | `agent_start`(탭의 워크스페이스 폴더, 없으면 홈; `settings`는 옵션 id 또는 종류)·`agent_resume`(재시작 후 복원·종료된 에이전트 재연결)·`agent_prompt`(텍스트 + 파일 경로)·`agent_cancel`·`agent_permission`·`agent_set_config`·`agent_forget_choice`·`agent_chat`(커서 델타 + 바뀐 경우 `Status`)·`agent_close`. 변경 시 `agent-changed`(data: 탭, 조회 권한) |
| 6-6 | `app → AcpRuntime + AppData + loom_file` | `agent_registry`(에이전트별 설치 여부·설치 명령·사용자 추가 여부 + 마지막 옵션), `agent_add`(프로바이더 한 단어 = 어댑터 실행 파일, 저장 후 즉시 반영) |
| 6-6 | `app → loom_file::save_attachment` | `agent_attach`: 기기에서 고른 파일을 프로젝트 `.loom/attachments`에 저장하고 경로 반환(프롬프트의 파일 블록) |
| 6-6 | `app → Sessions::mentions + loom_file::terminal_link` | `agent_link`: 세션 대화에 나온 링크·경로만 웹 브라우저로 열거나 소스 미리보기(최대 2 MiB) |

#### 원격 접근 · 푸시 알림

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `modules/remote_access → RemoteExposure ← tailscale::Tailscale` | `tailscale status --json`(Running·DNSName·CertDomains)과 `serve status --json`으로 443 확인: 비었으면 `serve --bg --https=443 [http://127.0.0.1](http://127.0.0.1):PORT`, 본인 설정이면 유지, 타 대상이면 `Taken`, Funnel이면 `Public`으로 미변경. 철회는 본인 설정일 때만 `serve --https=443 off`. Windows 콘솔 창 숨김 |
| 6-6 | `app/host → nostr_signal + loom_remote + rtc_host + web_host` | Easy Connect 배선(`app/host/src/easy.rs`): 서명·암호화 검증 → 오퍼 해석 → `Remote::admit` → WebRTC 답 생성·서명 전송 → DataChannel을 `Host::serve(link, 발신 키)`에 연결. 거절 시 코드만 회신. 토글·복원·종료 시 재동기화 |
| 6-6 | `app/host → web_host::Host + loom_remote::Remote` | 호스트 명령 표면(`loom_host::access` 권한 표 + `commands::run`). `web_host`가 권한 선검사(`DENIED`·`UNKNOWN`·`BUSY`) 후 실행. 이벤트는 권한 범위 내 연결에만 전송(`settings-changed`·`terminal-wake`: 조회 권한, `remote-changed`: 로컬 전용) |
| 6-6 | `app/host → loom_remote::Remote` | 공개(`pair_claim`·`pair_collect`), 로컬 전용(`remote_status`·`remote_enable`·`remote_disable`·`remote_code`·`remote_requests`·`remote_approve`·`remote_deny`·`remote_devices`·`remote_set_scope`·`remote_revoke`). 비활성 시 전체 기기, 철회 시 해당 기기 즉시 단절(`4001`). 권한 변경 시 재로그인 유도(`4008`). 기동 시 저장된 활성 상태 복원 |
| 6-1 | `modules/push → PushTransport ← web_push::WebPush` | RFC 8291(`aes128gcm` 단일 레코드) + RFC 8292 VAPID(`ES256`, 12시간, `sub`=`loom_host::OFFICIAL_SITE`), `aws-lc-rs` 사용. SSRF 차단: `https`·기본 포트·userinfo 없음·IP 리터럴 금지·FCM/Apple/Mozilla/Windows 푸시 도메인만 허용, DNS 해석 IP가 모두 공인 IP일 때 해당 IP로 직접 접속(TLS는 호스트명 검증), 프록시·리다이렉트 금지, 접속 5초·전체 15초, 응답 본문 미읽기 |
| 6-6 | `app/host → loom_push::Push + loom_remote::Remote` | `push_state`·`push_subscribe`·`push_unsubscribe`·`push_test`(조회 권한, 호출 기기 구독만 대상). 기기 철회 시 구독 즉시 삭제, 시험 전송 전 만료 기기 구독 정리 |

#### 워크스페이스 · 쿼터 · 설정 · Git

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-6 | `app → AppData + loom_file + loom_workspace::Layout` | `workspace_layout`·`save_workspace_layout`·`host_folders`·`workspace_pick_folder`. `workspaces.json` 읽기·저장 전 정규화(잘못된·중복 ID, 상대 경로, 한도 초과, 유실된 선택 제거, 비면 기본 배치) |
| 6-1 | `modules/quota → QuotaSource ← agent_quota::AgentQuota` | Claude Code(`.credentials.json` → OAuth usage), Codex(최근 세션 로그 끝에서 역순으로 `rate_limits` 탐색, 모든 창 경과 시 `auth.json` → wham usage), Antigravity(`agy -p /usage --output-format json`). 토큰은 읽기 전용(미갱신) |
| 6-6 | `app → loom_quota::Meter` | `quota_snapshot`·`quota_refresh`. Claude·Codex는 마지막 조회 후 5분 경과 시 재조회, Antigravity는 요청 시에만 조회(호출마다 쿼터 갱신). 초기화 시각 경과 창은 0%. 에이전트별 5h·주간 최다 사용 창 1개씩 `summary`로 하단바 제공 |
| 6-6 | `app → AppData + loom_file + loom_policy::store` | `settings`·`save_settings`(변경 키만 점 표기로 전송), `settings.json` 입출력 및 `settings-changed`(전체 View) 발행. 기동 시 `usage.showUsed`가 없으면 구 `quota-view.json` 값을 승계해 다음 저장 시 반영(구 파일 유지) |
| 6-2 | `modules → loom_policy::store()` | 모듈이 설정 직접 구독: `store().current()` 또는 `store().subscribe(...)`(등록 시 1회 + 변경 시). 채팅 보관소는 캡처마다 `chat.historyLines` 참조 |
| 6-1 | `modules/git → Repository ← git_cli::GitCli` | 설치된 `git` 기계 출력 파싱: `status --porcelain=v2 --branch -z`, `diff`/`diff-tree --raw --numstat -z`(충돌 경로 1개로 병합), NUL 구분 `log`·`for-each-ref`, 통합 diff(hunk 범위 기반 읽기, 파일당 4000줄·8 MiB). 미추적 파일은 `ls-files --others --exclude-standard` + `diff --no-index /dev/null`. `GIT_OPTIONAL_LOCKS=0`, `--literal-pathspecs`, 사용자 입력 `-` 시작 금지 및 `--end-of-options`, Windows 콘솔 창 숨김 |
| 6-6 | `app → AppData + loom_file + loom_git::Workbench` | `git_overview`(현재 워크스페이스 폴더 우선, 없으면 저장 폴더)·`git_open`·`git_set_base`·`git_files`·`git_patch`·`git_switch`·`git_create_branch`. `git-view.json`에 작업 폴더·저장소별 기준 저장. 브랜치 전환·생성 후 새 스택 반환, 거절 시 `GIT_REFUSED` + git 원문 |

#### 스킬 베이크 · 프로젝트 파일 · 창 상태

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `skill_bake::inspect_files → FileProbe ← loom_file::NativeFiles` | 앱 주입. 절대 경로 파일 여부·확장자 분류·공용 경로 재사용 ID 판별 |
| 6-6 | `app → loom_file::Files + skill_bake::Document::validate` | `open_project`·`save_project`: `.loom` v1~v3 로드, v3 저장(그래프·위치·ID 카운터·선택적 스크립트 본문·공용 파일 `reference`(기본 false)·연결 `sourcePort`/`targetPort`·역할 스택 `docked`·이름 고정 `named`·모델 `choices`/`catalog`·Script `stack`/`notes`·`Thinking`/`MessageLang`/`MessageFormat`) |
| 6-6 | `app → skill_bake` (`templates`·`seed_document`·`graph_rules`·`bake`) | 노드 기본 본문, 가져온 문서·프리셋 시드(`seed_documents`), 쌓기·연결 규칙(`graph_rules`), 단건 베이크(`bake`: 역할 스택 스킬은 참조 문서, 문서·모델의 docked 스크립트는 선택 항목 반영, 모델 스크립트는 연결된 역할 문서에만 반영, 체크된 모델은 호출 측 문서의 `models` 블록에 반영하며 `when` 공백 시 모델 정의의 추론 강도·설명 사용) |
| 6-6 | `app → loom_file::dropped_documents` | `import_documents`: 터미널 외 영역(편집 화면·타이틀바) 드롭 Markdown/YAML 읽기(최대 32개·2 MiB) |
| 6-6 | `app → AppData + loom_file` (부가 JSON) | `usage_history`·`save_usage_history`(`model-usage.json`: 모델 키별 최근 `when` 문구), `load_layout`·`save_layout`(`layouts.json`: 데이터셋별 원본·작업 좌표), 창 생성/트레이 숨김 시 `window.json` 논리 너비·높이 복원 및 원자적 저장 |
| 6-6 / 6-3 | `app / skill_bake → loom_file + storage_io::default_message_directory` | 프로젝트 공용 `messageDirectory` 선택(미지정 시 `TEMP/xhana.dliteloom/`). 통신 항목의 파일 포맷에 경로 주입(`inline`이면 경로 생략) |
| 6-6 | `app → loom_file + skill_bake::run_local` | `pick_script`·`import_script`(로컬 스크립트 선택·UTF-8 본문 가져오기), `run_script`(인터프리터·인자 해석, 실행 확인 후 종료 코드 반환) |
| 6-6 | `app → skill_bake` (`plan_export`·`export_bundle`·`point_agent_docs`) `+ loom_file` | `plan_export`(모델·스크립트 노드 제외 문서 + 본문 있는 공용 스크립트 + `pipeline.loom` 경로·진단), `export_bundle`(동일 스냅샷 재검증 후 새 하위 폴더에 일괄 쓰기), `agent_entry_point`(작업 폴더 git 루트 또는 해당 폴더의 `CLAUDE.md`·`AGENTS.md` 진입 줄을 `~/.xhana-labs/d-light-paseo/skills/SKILLs.yaml`로 교체·삽입, 없으면 생성) |

---

## 2. 프론트엔드 아키텍처 (UI Constitution v1)

### 스택 및 공통 규칙

* **스택 핀:** `markdown-it 15.1.0` · `solid-js 2.0.5` · `@solidjs/web 2.0.5` · `@solidjs/vite-plugin 3.0.1` · `vite 8.4.2` · `TypeScript 7.0.2` · `@vanilla-extract/css 1.21.3` · `@vanilla-extract/recipes 0.5.7` · `@vanilla-extract/vite-plugin 5.2.6` · `shiki 4.6.1` · `Tauri 2.13`(api/cli/crate).
* **백엔드 호출 경계:** 호스트 명령·이벤트는 `ui/services/host.ts`(`call`·`listen`·연결 상태) 단일 창구만 사용하며 `@tauri-apps/api`는 `ui/services/` 내부에서만 import한다. 네이티브 전용 기능은 데스크톱 창(`native`)에서만 노출한다.
* **대상 플랫폼 & 브라우저 분기:** 데스크톱 창과 모바일 원격 PWA가 동일한 반응형 화면을 쓴다(§3). 공통 구현과 기능 감지를 기본으로 하고, 불가피한 브라우저 차이만 `ui/shell/platform/`에 파일로 분리해 `install.ts` 전략 목록에 주입한다(현재 Chromium `beforeinstallprompt`, iOS 공유 시트 안내 2종).
* **진단 · i18n:** UI 프리즈 진단 절차는 `docs/ui/UI-Architecture.md` (UI 4-4, 4-5), 도구는 `ui/shell/devDiagnostics.ts`(`OBSERVE.diagnostics`, `DEV`). 백엔드는 코드+페이로드만 발신하며 프론트 문자열은 JSON 상태 라우팅 테이블 도입 전까지 유예한다(UI 5-3).
* **단축키 라우팅 (UI 3-3):** `ui/shared/interactions/shortcuts.ts`에서 단일 `keydown`, 물리 키(`KeyboardEvent.code`), `Mod`(Ctrl/Meta)로 처리한다. 적용 범위는 FileBar(열기·저장, 외부 층)와 Graph 캔버스 포커스 스코프(삭제·전체 선택·취소·확대/축소)이며, Graph 키 목록은 메뉴 안내 표(`shared/interactions/menus/items.ts`의 `GRAPH_KEYS`)와 단일 데이터를 공유한다.
* **화면 상태 & 스타일:**
* `screens/skillBake` 메모리 편집 → `services/bake.ts` 단건 호스트 조회 → Shiki JS 강조. 문서 모드(edit/preview)와 그래프 조작(idle/move/connect)은 독립 상태다.
* **테마 & 강조색:** 루트 `themeClass`가 기본색과 브라우저 `scheme`을 결정한다. 패널은 `panelColors`, 고대비는 `vars.contrast`, 코드 강조는 Shiki CSS 변수를 따른다. HTML·PWA 매니페스트 초기 배경색은 빌드 시 `ui/shared/tokens/startup.ts`에서 주입한다. 주요 강조(선택·포커스)는 `vars.color.accent`, 가벼운 강조(호버 등)는 `vars.color.accentCalm`(`theme.css.ts`)을 쓴다.
* **반응형 (`ui/shared/tokens/responsive.ts`):** 소수점 너비 공백을 막기 위해 범위 비교(`width < 768px` 등)를 사용한다.
* `compact` (`< 768px`, 모바일 단일 패널) / `medium` (`768px ~ < 1024px`, 태블릿 축소 사이드바) / `expanded` (`>= 1024px`, 데스크톱 멀티패널) / `mediumUp` (`>= 768px`).
* `touch`(거친 주 포인터)와 `hover`(호버 지원)는 화면 너비와 독립적으로 사용한다.


* **애니메이션 감소:** 앱 설정 `appearance.reduceMotion`(기본 끔) 또는 OS `responsive.reducedMotion` 중 하나라도 켜지면 적용한다. CSS 전환·애니메이션은 `shell/MainShell.css.ts`에서 일괄 해제하며, JS 애니메이션·부드러운 스크롤은 시작 전 `shared/state/settings.ts`의 `shouldReduceMotion()`을 확인한다.
* **공용 프리미티브 & CSS 배치:** 새 컴포넌트 작성 전 기존 구현(`ui/shared/components/`의 `SlideToggle`, `Dropdown`, `Snackbar`, `Firewall`, `ContextMenu`, `Dialog`, `FolderPicker`, `Tooltip`)을 우선 재사용한다. 스타일은 컴포넌트와 같은 폴더의 `<이름>.css.ts`에 두고, 스킬 베이크 공통 배치는 `screens/skillBake/workspaceParts.css.ts`, 인스펙터 공통 행은 `screens/skillBake/inspector/sections.css.ts`에 둔다.



### 주요 파일 구조

#### 앱 셸 · 호스트 연결 · 원격 페어링

| 파일 | 역할 |
| --- | --- |
| `shell/App.tsx` | 연결 상태별 화면 라우팅(미등록·해제는 `devicePairing`, 로그인 후 `MainShell` 로드 및 끊김 시 화면 유지 + 알림 띠, 버전 불일치 안내) |
| `shell/platform/install.ts` | 홈 화면 추가 방식 판정(설치됨·프롬프트·수동 안내·없음) 및 브라우저별 전략 주입 |
| `services/host.ts` | 단일 호스트 연결(`hello`→`welcome`, 명령·이벤트, 상태 `connecting`·`open`·`pairing`·`offline`·`revoked`·`outdated`, 0.5~5초 재연결·포그라운드 복귀 즉시 재연결, 버전 변경 시 초안 유지 후 1회 새로고침, `localStorage` 토큰 보관, 권한 검사 `can`) |
| `services/native.ts` | 데스크톱 창 판별(`native`), 로컬 세션 시크릿 수신, 종료 요청 구독·확정·취소 IPC |
| `services/window.ts` | 창 최소화·최대화·트레이 닫기 요청 |
| `services/easyTarget.ts` | Easy Connect 주소 조각(`#h=…&t=…&r=…`)·붙여넣기 링크 파싱, 데스크톱 키·릴레이·티켓·기기 Nostr 키 보관 및 URL 정리, 홈 화면 앱용 링크 생성 |
| `services/easy.ts` | 지연 로드 청크. Nostr 서명·암호화 오퍼/답 교환, `RTCPeerConnection`·DataChannel, 메시지 분할 및 종료 패킷 처리 |
| `services/remote.ts` | 원격 접근 상태·토글, Easy Connect 설정·QR 링크, 페어링 코드·승인·거절, 기기 철회, `remote-changed` 구독 |
| `screens/devicePairing/Pairing.tsx` | 미등록 기기 화면(홈 화면 추가 안내, 6자리 코드·기기명 전송, 2초 간격 승인 폴링, 승인 시 토큰 저장 및 영속 저장소 요청) |
| `screens/devicePairing/EasyLink.tsx` | Easy Connect 링크 수동 붙여넣기(대상 없음·거절·티켓 없는 홈 화면 앱 대응) |
| `screens/remoteAccess/openRemote.ts` | 원격 접근 다이얼로그(Easy/Private Connect 토글·QR·링크 복사·사이트/릴레이 상태, 페어링 코드·권한별 승인/거절, 기기 철회, `remote-changed` 재조회) |

#### 메인 프레임 · 섹션 · 공용 인터랙션

| 파일 | 역할 |
| --- | --- |
| `shell/MainShell.tsx` | 로그인 후 앱 프레임 조립(사이드바 배치 관리·닫힌 탭 셸 종료, 탭별 터미널 마운트, 화면 전환, 문서 드롭 가져오기, 전역 오버레이 배치) |
| `shell/titleBar/TitleBar.tsx` | 상단 타이틀바 섹션(세션·스킬 베이크·Git 전환, 원격 접근, 설정, 네이티브 창 조작) |
| `shell/sidebar/Sidebar.tsx` · `workspaces.ts` | 좌측 워크스페이스·탭 사이드바 섹션(접기/펼치기, 추가/닫기, 메뉴, 스와이프 삭제, 활동 점) 및 배치 편집 순수 함수 |
| `shell/footer/StatusBar.tsx` · `format.ts` | 하단 메인 푸터 섹션(에이전트별 5h·주간 사용량 요약 및 상세 다이얼로그) |
| `services/workspaces.ts` | 배치 읽기·저장(호스트), 작업 폴더 선택(IPC) |
| `shared/components/Firewall.tsx` | 영역별 오류 격리 및 재시도 |
| `shared/interactions/shortcuts.ts` | 물리 키 기반 단축키 창구 및 스코프 계층 |
| `shared/interactions/contextMenu.ts` · `shared/components/ContextMenu.tsx` | 단일 우클릭 메뉴 창구·터치 길게 누르기, 화면 안쪽 보정·바깥 클릭/Esc 닫기·화살표 이동·하위 메뉴 |
| `shared/interactions/menus/index.ts` · `items.ts` | 전체 우클릭 메뉴 블루프린트(그래프·터미널·사이드바·워크스페이스·탭 칩, `|` 구분선)와 단일 조립기 `assemble`, 항목 사전(`null` 생략) 및 `GRAPH_KEYS` |
| `shared/interactions/dialog.ts` · `shared/components/Dialog.tsx` | 단일 모달 다이얼로그 창구·타입, Esc 닫기·넓은 창 좌측 목차·섹션 헤더·동일 ID 칸 제자리 갱신(입력 포커스 유지) |
| `shared/interactions/dialogs/index.ts` · `items.ts` | 전체 다이얼로그(설정·사용량·새 채팅) 설계도 및 `assemble`, 순수 문맥 기반 칸·섹션 정의, 숫자 검증 `parseCount` |

#### 세션 · 채팅 · 터미널 (`screens/session/`)

| 파일 | 역할 |
| --- | --- |
| `AgentSession.tsx` | 에이전트 탭 조립 셸(`AgentContext` 제공, 드롭존 → 첨부, 모바일 서랍 끌기, 소스 미리보기) |
| `Session.tsx` · `imeInput.ts` · `SourcePreview.tsx` · `labels.ts` | 터미널 탭 조립 셸(`TerminalContext`, 헤더·드롭존 → 인용 경로 붙여넣기), 공용 IME 조합 종료 키 보정, 소스 미리보기, 오류 문구 |
| `state/useAgentChat.ts` · `agentContext.ts` · `agentRegistry.ts` · `chatHistory.ts` · `newChat.ts` | 에이전트 탭 세션(`agent-changed` 깨우기 + 커서 읽기, 시작·프롬프트·취소·권한·설정·첨부·링크, 시작 선택은 종류별), 앱 전역 에이전트 목록·옵션 저장소, 확정 턴 병합 `keep`, 역할·역할 모델 |
| `state/useTerminalSession.ts` · `terminalContext.ts` · `inputQueue.ts` | 터미널 탭 셸 수명주기·리비전 델타 폴링·휴면(`rest`/`wake`)·첫 명령 1회 실행(어댑터 설치), 입력 직렬화 큐 |
| `chat/ChatView.tsx` · `Message.tsx` · `PermissionDialog.tsx` · `Composer.tsx` · `StartPanel.tsx` · `ModelPicker.tsx` · `markdown.ts` · `diff.ts` · `attachments.ts` | 대화 피드(턴·진행 중 턴·대기·미전송·오류 안내·상태 표시줄), ACP 항목 렌더러, 권한 요청 대화상자, 입력창·설정 드롭다운·중단, 시작 패널(설치 안내), 3단 모델 시트(직접 입력), 마크다운·diff 순수 함수 |
| `terminal/TerminalSurface.tsx` | 터미널 탭 고정폭 화면, 커서·preedit, 클릭·휠 전달 |
| `grid/Line.tsx` · `FitSheet.tsx` · `prose.ts` | 터미널 `Row`/`Run` 렌더러, 폭 맞춤 스케일링·원본 보기, 셀 좌표 계산 |
| `services/terminal.ts` · `services/agents.ts` | 셸 시작·프레임·휴면·입력·종료·링크·드롭 인용, 에이전트 세션 명령·`agent-changed` 구독·엔트리 진입 |

#### 스킬 베이크 (`screens/skillBake/`)

| 파일 | 역할 |
| --- | --- |
| `SkillBake.tsx` · `FileBar.tsx` · `Divider.tsx` | 스킬 베이크 편집 화면 조립(그래프·속성·문서 분할), 파일 열기/저장/종료 확인, 패널 크기 조절 |
| `graph/Graph.tsx` · `Card.tsx` · `ports.ts` | 휠·핀치 확대, 다중 선택·이동, 스킬·모델·스크립트 쌓기/복사/공유 및 하위 스택 배치, 포트·곡선 연결·역할 간 평행 양방향 화살표·재연결, 네이티브 드롭 대상 선택 |
| `inspector/Inspector.tsx` · `Models.tsx` · `MessageSettings.tsx` · `PropertyField.tsx` · `Routing.tsx` · `Scripts.tsx` | 노드 이름·확장자, 역할 통신 언어·포맷·경로, 모델 `when`, 속성, 스크립트 등록·로컬 실행 |
| `document/Document.tsx` · `Code.tsx` · `Catalog.tsx` · `askAi.ts` | 제목·설명·단락 편집, 블록뷰/미리보기, 코드 강조, 탭 계층 모델 카탈로그 편집 |
| `state/workspaceStore.ts` · `graph.ts` · `session.ts` · `blocks.ts` · `models.ts` · `routingSample.ts` · `layout.ts` | 선택·좌표·문서 전환, 노드·연결·스택 편집 및 `graph_rules` 기계 적용, 모델 파싱·직렬화, 프리셋·좌표 복원 |
| `exportDialog/ExportDialog.tsx` · `target.ts` | 내보내기 사전 진단, 편집 대상 이동, 내보내기 결과 표시 |

#### Git · 설정

| 파일 | 역할 |
| --- | --- |
| `screens/git/Git.tsx` · `Stack.tsx` · `shared/gitFormat.ts` · `services/git.ts` | 워크스페이스 폴더 연동, 브랜치 표시·전환·생성, 기준 선택(자동=upstream), 5초 폴링, 층 스택 카드·파일 목록·hunk, 폴더 고르기(IPC) |
| `screens/settings/openSettings.ts` · `catalog.ts` · `shared/state/settings.ts` · `services/settings.ts` | 설정 다이얼로그 진입, 구역·항목 정의, 전역 낙관적 상태(`setting(key)`, 실패 시 롤백), 변경 키 저장·`settings-changed` 구독 |

---

## 3. 플랫폼 & 빌드

### 데스크톱 타깃

| OS | 지원 수준 | 웹뷰 | 번들 |
| --- | --- | --- | --- |
| **Windows 10/11 x64** | **1차 타깃 · 기준 빌드 호스트** | WebView2 (Evergreen) | NSIS `.exe`, MSI |
| Linux x64 | 예정 | WebKitGTK 4.1 | `.deb`, `.AppImage`, `.rpm` |
| macOS (arm64/x64) | 예정 | WKWebView | `.app`, `.dmg` |

### 모바일 원격 (PWA)

데스크톱 앱과 원격 접근이 활성화된 상태에서 휴대폰 브라우저로 접속한다(별도 모바일 앱·네이티브 빌드 없음; 같은 tailnet 브라우저 접속 기준).

| 브라우저 | 지원 수준 | 홈 화면 추가 |
| --- | --- | --- |
| **iOS Safari 16.4+** | 1차 | 공유 시트 수동 안내 (`platform/iosShareSheet.ts`) |
| **Android Chrome** | 1차 | `beforeinstallprompt` 버튼 (`platform/beforeInstallPrompt.ts`) |
| Firefox·기타 | 웹 표준 범위 | 브라우저 메뉴 안내(공통) |

* **웹 자산 & 캐시:** `ui/shell/manifest.json` → `dist/manifest.webmanifest`, `public/sw.js`(화면은 네트워크 우선·오프라인 시 마지막 셸, 해시 번들은 캐시 우선, `/api`·`/ws` 비캐시), `public/icons/`. `pnpm icons`로 `app/icons/logo.png`에서 데스크톱·PWA 아이콘을 일괄 생성한다. 서비스 워커는 데스크톱 창이 아닐 때만 등록한다.
* **내장 서빙:** 빌드된 `dist/`는 `app/host`에 `rust-embed`로 내장해 직접 서빙한다(`assets/`는 1년 `immutable`, 나머지는 `no-cache`).

### 빌드 기준 및 이식성 규칙

* 개발·CI·릴리즈 검증은 Windows 기준이며, Tauri는 크로스 컴파일을 지원하지 않으므로 Linux/macOS 번들은 해당 OS(또는 OS 러너)에서 빌드한다.
* 경로는 Rust `std::path::Path`/`PathBuf`로만 조합한다(`\`, `/` 하드코딩 및 드라이브 문자 가정 금지, UI는 경로를 표시 문자열로만 취급하고 파싱 금지).
* 파일명 대소문자를 엄격히 맞추고(Linux 대응) 줄바꿈은 LF(`.gitattributes`)로 통일한다.
* OS 분기는 백엔드 `#[cfg(target_os = "...")]`에만 두고 프론트엔드 OS 분기 및 `npm scripts`/셸 스크립트 내 OS 전용 명령(`del`, `rm -rf` 등)을 금지한다.
* 내장 프리셋 `d-light-paseo`의 `.ps1` 스크립트는 PowerShell 전용 프로젝트 데이터이며 앱 핵심 기능은 이에 의존하지 않는다.

---

## 4. 개발 및 테스트 명령

| 명령 | 용도 |
| --- | --- |
| `pnpm tauri dev` | 데스크톱 개발 실행 (Vite `1420`, `/ws`·`/api` → `127.0.0.1:${LOOM_HOST_PORT:-47831}` 프록시) |
| `pnpm tauri build` | 배포 번들 빌드 |
| `pnpm typecheck` | TypeScript 타입 검사 |
| `pnpm test` | 화면 상태 테스트 (Node 24) |
| `cargo test -p skill_bake` | 문서 변환 테스트 |
| `cargo test -p loom_agent_session` | 에이전트 세션 테스트(계약만 구현한 가짜 런타임): 큐·권한·취소·복원·리플레이·크래시 복구·생명주기 |
| `cargo test -p acp_runtime` | ACP 런타임 테스트(인프로세스 모의 에이전트). `-- --ignored`: 설치된 `agy acp` 실기 연결·취소, `npx` 실행 파일 해석 |
| `cargo test -p loom_policy` | 설정 로드·저장·구독 테스트 |
| `cargo test -p loom_remote -p web_host -p tailscale -p nostr_signal -p rtc_host -p web_push -p loom_push -p loom_host -p loom_contract` | 원격 접근·보안·핸드셰이크·Nostr·DataChannel·Web Push(RFC 8291)·VAPID·SSRF 차단·구독 통합 테스트 |
| `LOOM_DATA=<빈 폴더> cargo run -p loom_host --features dev --example serve` | 헤드리스 호스트 단독 실행(`pnpm build` 선행 필요). 환경변수: `LOOM_FAKE_REMOTE`(Tailscale 대체 호스트명), `LOOM_EASY_SITE`(Easy Connect 사이트), `LOOM_STUN`(쉼표 구분 STUN 목록, 빈 값이면 미사용) |

---

## 5. 사용자 설정

`AppData/settings.json` 단일 파일로 관리하며 `core/policy`(`loom_policy`)가 소유한다.

```json
{
  "version": 1,
  "chat": { "historyLines": 5000 },
  "usage": { "showUsed": false },
  "terminal": { "columns": 90, "rows": 70 }
}

```

| 키 | 타입 | 기본값 | 한도 | 적용 대상 |
| --- | --- | --- | --- | --- |
| `chat.historyLines` | 정수 | `5000` | `500~100000` | 세션별 채팅 기록 보관 줄 수(초과 시 오래된 턴부터 삭제) |
| `usage.showUsed` | 불리언 | `false` (남음) | — | 하단바·사용량 다이얼로그 표시 기준 |
| `terminal.columns` | 정수 | `90` | `60~320` | 전체 터미널 PTY 폭(창 크기와 독립) |
| `terminal.rows` | 정수 | `70` | `12~120` | 전체 터미널 PTY 높이 |

### 화면 렌더링 및 상호작용 규칙

* **창 크기와 분리된 PTY:** PTY 크기는 `terminal.*` 설정 변경 시에만 열린 터미널에 반영해 기기·창 크기가 달라도 셀 좌표와 줄 배치를 일정하게 유지한다. 모바일은 기본으로 전체 열을 화면 폭에 축소하고 포인터 좌표를 셀 크기로 환산한다. 원본 배율과 데스크톱에서는 가로·세로 스크롤을 허용하며 입력 중 커서를 추적한다.
* **채팅 표시:** 일반 본문은 화면 폭에 맞춰 줄바꿈한다. 열 구분선이 있는 직사각형 표는 최대 8열까지 셀 단위로 배치한다. 정렬된 코드·도식은 원래 간격을 유지한 채 한 덩어리로 축소 표시하며 확대 볼 수 있다.
* **선택 요청 판별:** 마지막 입력 이후 활성 화면의 행별 판별 결과만 유지하며, 같은 위치에 남은 행은 직전 화면 대비 내용이 바뀐 경우에만 재판별한다. 선택 표시 묶음, 확인 입력 형식, 방향키 이동 시 강조 변화를 관찰하며, 선택 키는 표시된 메뉴 버전과 현재 요청이 일치할 때만 전송한다.

### 설정 API 및 키 추가 절차

* **백엔드:** `loom_policy::store().current().chat.history_lines`로 읽고, 변경 감지는 `store().subscribe(...)`(등록 시 1회 + 로드/저장 시 호출, 콜백 내 재구독 금지)를 사용한다.
* **프론트엔드:** `state/settings.ts`의 `setting("chat.historyLines")`와 `changeSetting(key, value)`를 사용한다.
* **새 키 추가:** `loom_contract::Settings` 필드 추가 → `loom_policy::KEYS` 정의(기본값·한도) → `typed()` 매핑 → `ui/services/settings.ts` `SettingValues` 타입 → `settings/catalog.ts` 항목 등록. 스키마 변경 시 `VERSION`을 올리고 `migrate` 단계를 추가한다.

---

## 6. 채팅 기록 보관소

구현 위치는 `modules/terminal/src/display/archive.rs`, 스키마는 `core/contract`(소유자 `terminal`)이며 데이터 소스는 단일 터미널 화면이다. 지나간 대화를 턴 단위로 확정(굳히기)해 데스크톱·원격 등 여러 리더가 동일한 기록을 이어받도록 한다.

### 턴과 항목 구조

전송 번호가 턴을 식별한다. 터미널에 입력 에코가 보이면 그 줄부터 다음 입력 전까지를 한 턴으로 묶고, 에코가 보이지 않으면 전송 기록에서 입력 항목을 복원한다. 채팅 화면은 전송 번호와 턴 내 항목 순번(빈 줄·편집창 제외)으로 상세 내용을 연결한다.

| 종류 (`ChatEntryKind`) | 의미 | 생성 출처 |
| --- | --- | --- |
| `user` | 사용자 입력 | 전송 기록의 PTY 원문과 출처를 `input`에 저장 |
| `agent` | 에이전트 본문 | 그 외 출력 블록 |
| `fold` | 접을 수 있는 블록(도구 실행 등) | 들여쓴 흐린 줄 묶음 |
| `note` | 한 줄 요약("Read 1 file", 경과 시간 등) | 전체가 흐린 블록 |
| `status` | 상태·진행 표시 | 입력칸 아래 상태 줄, 진행률 |

* **부가 메타데이터:** 각 항목은 화면 모양 `shape`, 세션 기준 첫 줄 번호 `line`, 원래 행 `rows`, 머리 행 수 `heading`을 가진다. 살아 있는 꼬리 블록도 동일 분류를 `entry`(빈 줄·프롬프트·후보는 `null`)로, 소속 턴을 `owner`(상단 에코의 제출 번호)로 가진다.
* **도구 호출 연결:** 요약 문구("Read 1 file", "Worked for 12s")만으로는 실제 파일·명령을 알 수 없으므로 항목에 넣지 않고, 리더 요청 시 `terminal_activity`로 에이전트 로그에서 읽는다(캡처 잠금 외부에서 실행). 한 턴에 요약이 여럿이면 모두 해당 턴의 전체 호출을 보여준다(화면 문구 기반 1:1 추측 매칭 금지).
* **입력 출처 (`ChatOrigin`):** PTY에 기록한 원문과 함께 `terminal`(터미널 Enter), `chat`(채팅 전송), `engine`(앱 자동 명령: 실행·`/model`·`/effort`)을 저장한다. 필터링·표시 UI는 화면 텍스트를 재추론하지 않고 이 값만 사용한다. 메뉴 선택 키와 접기/펼치기 키는 제출 기록에 남지 않는다.

### 확정(굳히기) · 동시성 · 이어받기

* **확정 규칙:** 다음 제출의 입력이나 응답이 나타나면 이전 턴을 확정한다. 새 화면에서 이전 내용이 사라졌으면 마지막 관측 응답으로 확정한다. 상세 보기 키로 연 화면은 확정에서 제외한다. 확정 턴은 재렌더링되어도 내용과 번호를 유지한다. 누적 행이 `chat.historyLines`를 넘으면 최신 1턴을 남기고 오래된 턴부터 제거한다. 새 에이전트 시작 등으로 기록을 비우면 `epoch`를 증가시킨다.
* **동시성 (단일 작성자 · 다중 리더):**
* 모든 기록은 세션 잠금 안의 `Console::capture`에서만 순차 확정된다.
* 캡처 완료 시 확정 턴·대화 꼬리·선택 요청·`epoch`·`seq`를 스냅샷으로 묶어 `ChatStore`의 `RwLock<Arc<...>>` 포인터만 원자적으로 교체한다.
* 리더는 짧은 읽기 잠금으로 `Arc`만 복제한 뒤 잠금 밖에서 응답을 조립한다. 셸/캡처와 리더가 서로를 차단하지 않으며, 리더에게 반쯤 확정된 턴은 노출되지 않는다.


* **이어받기 프로토콜:** 리더가 `ChatCursor { epoch, turn, tail }`로 `ChatStore::read`를 호출하면, `ChatUpdate`로 해당 턴 이후 확정 턴, 현재 보관 중인 최구 턴 ID `first`, 새 `seq`를 반환한다. `tail`과 선택 요청 `interaction`은 별도 전송해 선택 이동 중에는 꼬리를 재사용하고 메뉴 영역만 갱신한다(신규 리더는 둘 다 수신). `epoch` 불일치 시 리더는 로컬 턴을 폐기하고 새로 받으며, `first`보다 이전 턴은 용량 초과로 삭제된 것으로 간주한다.

---

## 7. 원격 접근 & 알림

> 관련 크레이트: `integrations/web_host`(Axum HTTP/WS), `integrations/tailscale`, `integrations/nostr_signal`, `integrations/rtc_host`(webrtc-rs), `integrations/web_push`, `modules/remote_access`, `modules/push`, `app/host`

### 연결 방식 및 서버 바인딩

* **Private Connect:** Tailscale Serve가 루프백 포트를 tailnet HTTPS 주소로 노출하고 모바일 브라우저가 WebSocket으로 접속한다.
* **Easy Connect:** 정적 호스팅된 동일 Solid.js PWA를 열고, Nostr 릴레이로 암호화된 오퍼/답만 교환한 뒤 WebRTC DataChannel로 데스크톱에 직접 연결한다. TURN 중계는 없으며 직접 연결 실패 시 Private Connect를 안내한다(`NO_ROUTE`).
* **서버 바인딩:** 호스트는 항상 `127.0.0.1`에만 바인딩한다(기본 포트 `47831`, 충돌 시 `+9`까지 탐색). 원격 토글은 서버가 아니라 외부 노출(`RemoteExposure`)만 제어한다. 공개 인터넷 노출(Funnel)은 금지하며 사용자의 기존 Tailscale Serve 설정을 덮어쓰지 않는다(충돌 시 수동 안내).

### 주체 및 권한 모델

모든 명령 권한은 `app/host/src/lib.rs`의 `access` 표가 단일 관리하며(미등록 명령 `UNKNOWN`, 네이티브 명령은 표 제외), UI 숨김 여부와 무관하게 서버가 강제 검사한다.

| 주체 (`Principal`) | 인증 근거 및 조건 | 허용 범위 |
| --- | --- | --- |
| `local` | 프로세스 기동 시 메모리 생성 시크릿(IPC `local_session`으로 데스크톱 창에만 전달, 디스크·네트워크 미노출). 루프백 Host(`127.0.0.1:PORT`, `localhost:PORT`, 개발 시 `localhost:1420`) 및 프록시 헤더(`Forwarded`, `X-Forwarded-*`, `Tailscale-User-*`) 부재는 허용 진입점만 좁히며 시크릿 없이 `local` 불가 | 전체 권한 + 원격 설정·승인·철회·권한 변경 |
| `device` | 기기 토큰. Private Connect 활성 + 노출 Host 일치, 또는 Easy Connect 활성 + 토큰에 바인딩된 Peer 키 일치 | 승인 시 부여된 `Scope` (`view ⊂ manage`) |
| `anonymous` | 미인증 | 공개 명령(`pair_claim`, `pair_collect`)만 |

* **권한 세부 분류:**
* `view`: 화면·기록·설정·사용량·Git 조회, 본인 기기 푸시 구독·시험 전송.
* `manage`: PC 폴더 탐색(`host_folders`: 홈·드라이브·현재/상위 폴더·하위 최대 100개), 터미널 시작·입력·닫기·응답·링크, 채팅 선택·설정·배치·레이아웃·이력 저장, 사용량 재조회, Git 폴더·기준·브랜치 변경.
* `local`: 원격 접근 제어(Private/Easy 토글, Easy 사이트, QR, 코드, 요청 승인/거절, 기기 목록·권한 변경·철회).


* **입력 주도권 & 권한 변경:** 세션별 마지막 입력자가 5초간 주도권을 가지며, 그 사이 타 기기·PC 입력은 `held`로 거절된다(크기 조절 제외). 기기 권한 변경(`remote_set_scope`) 시 해당 연결을 `4008`로 닫아 즉시 새 권한으로 재로그인시키고, 철회 시 `4001`로 닫아 재접속을 차단한다.

### 보안 및 리소스 한도

* **HTTP/WS 방어:** Host 허용 목록 검사(DNS 리바인딩 차단, 불일치 시 `421`), WS Origin 일치 검증(원격은 `https://<이름>`), 쿠키 미사용(CSRF 대상 없음), 모든 응답에 `CSP`·`nosniff`·`DENY`·`no-referrer` 적용.
* **Peer 방어:** HTTP를 거치지 않으므로 서명된 Nostr 키와 SDP 내 DTLS 지문으로 상대를 검증한다.
* **연결 한도:** 동시 연결 64개, 최대 메시지 16 MiB, 연결당 동시 명령 32개, 송신 대기열 256건(초과 시 `4008` 종료 후 클라이언트 재연결·재조회).

### 프로토콜 (v2) 및 상태 동기화

* **핸드셰이크 & 메시지:** `hello{protocol, credential}` → `welcome{versions{app, protocol, asset}, principal, rejected}` 또는 `incompatible`(`4009`). 이후 `call{id, name, args}` → `reply{id, ok|err}`, 서버 푸시 `event{name, data}`(이름·권한·데이터 일반형 봉투로 Watchdog 등 확장 가능).
* **단절 & 갱신:** 오프라인 중 입력은 자동 재전송하지 않는다(`OFFLINE`, 사용자 재전송). 종료 코드: `4001`(해제됨), `4008`(느림/재로그인), `4009`(호환 불가), `1001`(서버 종료). `asset`은 내장 `index.html` 해시로, 변경 감지 시 입력 초안을 유지한 채 1회 새로고침한다.
* **배치·프리셋 낙관적 잠금:** `workspace_layout`·`load_layout`·`load_preset`은 `[버전, 데이터]`를 반환한다. 저장은 `storage_io`의 `Revision` 일치 시에만 허용하며 불일치 시 `STALE`을 반환한다. 성공 시 `workspaces-changed`·`layouts-changed`·`presets-changed`로 버전을 전파하고, 클라이언트는 재연결·통지 시 최신 상태를 읽되 미저장 프리셋 편집은 보존한다.

### Easy Connect 협상 · 호스팅

* **시그널링:** Nostr `kind 25050`(임시 이벤트, `p` 태그=수신 키), 본문 NIP-44 v2 암호화. 데스크톱은 서명·수신 키·`±120초` 신선도·이벤트 ID 중복(최근 4096개)을 검증한다. 미등록 키·무효 티켓은 거부한다(`DENIED`, 거절 응답 분당 10회 제한; 수락 분당 30회 제한은 통과 오퍼만 카운트).
* **교환 형식:** `{v:1, type:"offer", session, sdp, ticket?}` → `{v, type:"answer", session, sdp}` 또는 `{v, type:"error", session, code}`(`OUTDATED`·`DENIED`·`BUSY`·`REMOTE_OFF` 등). 초기 ICE 후보는 SDP에 포함(기기 2.5초, 데스크톱 5초 수집), 이후 추가 후보는 `{v, type:"candidates", session, candidates}`로 1회 묶어 전송(최대 10초, 32개).
* **DataChannel & 복구:** 채널명 `loom`, 16383바이트 조각 + 연속 플래그 1바이트로 분할 전송(최대 16 MiB). 서버 종료 시 `{"t":"closed", code}` 선행 전송. 피어 최대 16개, 키당 연결 1개(신규 오퍼가 기존 대체), 열림 대기 30초. 기기는 연속 6회 실패 시 자동 재시도를 중단하고 앱/네트워크 복귀나 수동 재연결 시 재개한다.
* **정적 사이트 배포:** `pnpm build` 산출물(`dist/`, 상대 경로)을 그대로 호스팅한다. 프로덕션 브랜치 푸시 시 Cloudflare Workers Builds가 `wrangler.jsonc`(Worker `dliteloom`, Static Assets 전용, 미존재 경로 404)로 공식 주소 `[https://app.dliteloom.com/](https://app.dliteloom.com/)`(`loom_host::OFFICIAL_SITE`)에 배포한다. 빌드 시 `LOOM_EASY_SITE`, 런타임 시 `remote.json`의 `easy_site`로 자체 호스팅 주소 변경 가능. 기본 릴레이는 `damus`·`nos.lol`·`primal`. 웹 앱은 프로토콜 버전만 일치하면 동작한다.

### 페어링 · PWA 설치 · Web Push

* **Easy Connect 페어링:** QR(`사이트#데스크톱키&티켓&릴레이`)을 열면 URL 조각을 저장소로 옮긴 뒤 주소에서 제거하고 티켓으로 협상한다(1회용 승인 요청). 승인·거절 후 티켓은 폐기하며 이후 기기 키로 재접속한다. iOS처럼 홈 화면 앱(`manifest`의 `id`·`start_url`·`scope` 모두 `./`)이 브라우저 저장소를 공유하지 않으면 브라우저의 '연결 링크 복사'로 앱에 붙여 넣어 완료한다.
* **Private Connect 페어링:** 자격 정보 없는 주소 QR 스캔 → 홈 화면 추가 → 앱에서 6자리 코드·기기명 제출 → 데스크톱에서 권한 선택 후 승인 → 토큰 1회 수령·보관.
* **비활성 정리:** Private Connect 해제 시 Tailscale 연결 종료, Easy Connect 해제 시 Peer 연결·티켓 제거, 둘 다 해제 시 코드·대기 요청 전체 삭제.
* **홈 화면 추가 유도:** 등록 기기가 설치 앱 밖의 브라우저 탭으로 접속하면 설치 다이얼로그를 표시한다(Chromium은 설치 이벤트 존재 시 버튼, iOS는 수동 절차, 30일 재표시 억제, "나중에" 선택 시 설정→모바일 경로 안내). 설치 앱·데스크톱 창에서는 띄우지 않는다.
* **Web Push 알림:** 설정의 "알림" 섹션에서 기기는 구독 활성화(권한 요청 및 데스크톱 VAPID 공개키 등록·교체)와 자기 기기 시험 전송을, 데스크톱은 전체 활성 기기 시험 전송을 제공한다. `public/sw.js`가 알림 코드를 문구로 렌더링하며(잠금 화면 민감 내용 미노출) 클릭 시 앱을 연다. iOS/iPadOS는 홈 화면 추가 앱(16.4+)에서만 수신한다.



---

### 정리 과정에서 수정한 오타 및 확인 필요 항목

원문의 기술적 사실·수치·제약은 누락 없이 유지하면서 문장 구조와 용어만 실무 문서 톤으로 다듬었습니다. 작업 중 명백한 마크다운 깨짐만 바로잡았고, 내용 판단이 필요한 항목은 원문 그대로 두었으니 확인해 보세요.

* **바로잡은 마크다운 오타 (2건):** §1 `agent*catalog`·`. * - : /` → `agent_catalog`·`. _ - : /`, §2 `interactions/menus/index.ts` 행의 이스케이프 누락 파이프 ``|`` → `\|`.
* **원문 유지(추후 확인 권장 3건):**
1. §2에 언급된 `appearance.reduceMotion`이 §5 `settings.json` 예시와 키 표에 빠져 있습니다.
2. §3 모바일 원격 설명이 아직 Tailscale(같은 tailnet) 기준만 적혀 있어 §7의 Easy Connect 경로와 톤을 맞추면 좋습니다.
3. §5는 PTY 크기가 설정 변경 시에만 바뀐다고 되어 있는데, §7 입력 주도권 예외에는 `(크기 조절 제외)`가 남아 있습니다.