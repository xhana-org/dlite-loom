# DliteLoom 아키텍처 문서

> 메타 규칙은 재서술하지 않으며, DliteLoom 프로젝트 고유의 구조와 계약만 정의한다.

---

## 1. 백엔드 아키텍처 (FSA v2)

### 구조 원칙

* **세그먼트 계층 (3-2, 3-5):** 백엔드는 Rust 단일 언어이므로 세그먼트 계층을 전역 생략한다. `ui/`는 TypeScript 별도 트리로 관리한다(3-1 면제).
* **컴포지션 루트:** `app/host`(`loom_host`, Tauri 비의존)가 코어·모듈·HTTP/WS 호스트를 조립하고 전체 명령 표면을 관리한다. `app/`(Tauri 실행 크레이트)은 `loom_host`를 구동하고 창·트레이·OS 네이티브 기능만 연결한다. 새 Rust 크레이트는 루트 `Cargo.toml`의 `members`에 등록한다.
* **호출 경계 (5-4):** 데스크톱 창과 원격 기기 모두 공통 호스트 세션(WebSocket / WebRTC)으로 명령(`call`→`reply`)과 이벤트(`event`)를 주고받는다(§7). Tauri IPC는 기동(`local_session`), 종료 확인(`quit_app`·`quit_cancelled`·`quit-requested`), 앱 업데이트(`update_check`·`update_download`·`update_install`·`update-requested`), 이 컴퓨터가 접속하는 다른 데스크톱과 그 키(`desktop_*`), 웹 캐시 삭제(`clear_web_cache`), 창 조작, 네이티브 전용 기능(`import_project`·`export_project`·`import_documents`·`terminal_drop_text`·`workspace_pick_folder`, 웹 탭 `web_open`·`web_bounds`·`web_show`·`web_step`·`web_close`·`web-moved`)에만 사용한다. 하나의 기능은 단일 전송 경로만 가진다.
* **웹뷰 저장소:** 메인 웹뷰와 웹 탭은 한 폴더(`AppData::webview`: OS의 로컬 데이터 폴더 아래 `webview/`)를 쓴다. Linux는 로컬 데이터 폴더가 앱 데이터 폴더와 같아서 하위 폴더로 나눈다. macOS는 WebKit이 자기 자리에 둔다. 웹뷰 저장소에는 잃어도 되는 화면 상태와 웹 탭의 사이트 로그인만 둔다. 키·연결 정보·대화는 두지 않는다. 설정의 "캐시 삭제"(`webview_cache.rs`)는 폴더를 지우지 않고 엔진에 디스크 캐시만 비우라고 하므로(WebView2 `DISK_CACHE`, WKWebView·WebKitGTK 디스크·메모리 캐시) 쿠키·localStorage·IndexedDB는 남는다. 자동으로 지우지 않는다.
* **웹 탭 (데스크톱):** 미리보기와 고정 패널의 웹 뷰마다 메인 창에 자식 웹뷰(Tauri `unstable` 기능의 `Window::add_child`)를 하나씩 둔다. 화면(`webViews.ts`)은 열기·숨기기를 따로 시키지 않고 바뀔 때마다 있어야 할 웹뷰 전체(주소, 패널 본문 영역의 위치, 표시 여부)를 `web_sync`로 보내고(끌기 중이거나 다른 층에 덮이면 숨김), `browser.rs`의 작업자 하나가 순서대로 마지막 상태에 맞춘다: 목록에 없거나 조작에 실패한 웹뷰는 닫고, 새 웹뷰는 창 밖에 만들어 그때도 필요할 때만 들이며, 메인 화면을 다시 불러오면 모두 닫는다. 웹뷰 안으로 들어간 포커스는 메인 문서에 이벤트로 오지 않으므로 `web-focused`로 알린다(Windows). 자식 웹뷰는 `http(s)`만 열고 새 창 요청은 같은 탭으로 연다. IPC 권한(capability)은 메인 웹뷰(`webviews: ["main"]`)의 번들·개발 서버 페이지와 호스트의 실제 주소(`http://127.0.0.1:<바인딩된 포트>`)에만, 포트가 정해지는 기동 시점에 준다. 다른 루프백 포트의 페이지와 웹 탭은 앱 명령을 호출할 수 없다. 앱 명령 목록은 `app/src/commands.rs` 한 곳에 있고 핸들러와 ACL 선언(`build.rs`)이 함께 쓴다. 원격 클라이언트는 웹뷰가 없고 대부분의 사이트가 프레임 삽입을 막으므로, 웹 탭에 주소와 "브라우저에서 열기"만 보여 기기 자신의 브라우저로 연다(외부 브라우저로 여는 웹 링크도 호스트가 아닌 기기에서 연다).
* **생명주기:** 앱은 시스템 트레이에 상주한다.
* 시작: 앱은 하나만 실행된다(다시 실행하면 기존 창을 연다). 시스템이 시작하면(`--hidden`) 트레이로만 뜬다. 업데이트가 다시 시작한 앱은 앞선 시작의 인자와 상관없이 창을 연다(`reopen.json`).
* 업데이트: 화면(`shared/state/appUpdate.ts`)이 시작할 때와 6시간마다(실패하면 1시간 뒤) 새 버전을 확인해 알리기만 하고, 설치는 사용자가 데스크톱 창의 설정이나 기기 목록의 "동기화"에서 누를 때만 한다. 받고(`update_download`), 종료와 같은 저장(`leavePage`)을 거쳐, 바꾸고 다시 시작한다(`update_install`). "동기화"는 그 데스크톱에 `app_update`(Manage)를 보낸다: 거기서 릴리스를 받은 뒤 `update-requested`로 자기 창에 알려 같은 저장과 교체를 거친다. 받는 릴리스는 설정 `app.syncTo`가 정한다. `latest`(최신 배포 버전)는 인자 없이 보내 최신 릴리스(`releases/latest/download/latest.json`)를, `highest`(설치된 최고 버전)는 `{version}`을 보내 그 태그의 `releases/download/v<version>/latest.json`을 받는다(프리릴리스도 된다). 버전의 높고 낮음은 Semantic Versioning 우선순위(1.0.2 > 1.0.2-rc.* > 1.0.2-beta.* > 1.0.2-alpha.*)이고, 화면은 `shared/state/versionOrder.ts` 하나, 앱은 updater의 비교(`semver`)가 묻는다. 개발 빌드도 같은 길을 간다. 업데이트가 바꿀 것이 없는 자리(Linux의 AppImage, macOS의 앱 번들 밖)에서 켠 앱은 업데이트 칸이 없고, "동기화"에는 `UNSUPPORTED`로 답한다: 거기서는 켠 파일이나 폴더가 통째로 바뀐다.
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
* **`loom_policy::admits`:** 알림 하나를 지금 보낼지 판정한다(내용은 policy, 적용은 `notice`). 등급별: `Asked`(사용자가 직접 요청: 리셋 알림 받기, 시험 전송)는 늘 보냄, `Agent`(`xhana notify`)는 방해 금지 시간이 아니거나 `notifications.agentIgnoresQuiet`가 켜졌으면 보냄, `Ambient`(시스템이 스스로 보내는 것)는 종류 토글이 켜지고 방해 금지 시간이 아닐 때만(턴 완료는 사용자가 어느 화면에서도 활성이 아닐 때만).

#### `core/scheduler` (`loom_scheduler`)

* **시간 허가(4-6):** 어느 시각에 할 일이 있는 모듈은 그 시각을 묻고(`Scheduler::at(at_s)`) 받은 `Lease`를 기다린다. 시각이 되면 허가가 나고, `Lease`를 버리면 물음이 철회된다. 일의 내용은 모르고 아무것도 저장하지 않는다: 무엇을 왜 기다리는지는 묻는 모듈의 데이터이고, 재시작하면 모듈이 자기 데이터를 읽어 다시 묻는다.
* **타이머 하나:** 앱 전체가 하나를 나눠 쓴다(앱이 만들어 주입). 가장 이른 시각까지, 길어도 `MAX_NAP`(30초)만 자고 깰 때마다 벽시계를 다시 읽어 지난 것을 모두 허가한다. 컴퓨터가 잠들었거나 시계가 바뀌어도 늦어야 한 번 잔 만큼이다.
* 쓰는 곳: `notice`(알림이 갈 시각), `agent_session`(사용량 한도 뒤 재개 `schedule_retry`, `xhana resume`과 채팅의 "자동 작업 예약").



#### `core/contract` 계약 목록

| 계약 | 소유 모듈 | 역할 및 주요 타입 |
| --- | --- | --- |
| `Wiring` · `ExecutionTarget` | `skill_bake` | `executions`는 `settings.execution`이 지정된 역할의 실행 런타임 ID와 워크스페이스 ID를 담는다. 생략하면 그룹을 연 런타임에서 실행한다. 프리셋 통과본의 에이전트 간 관계표(`SeatPresets::wiring`). 역할은 경로(`roles.<id>`)로 부른다: `peers` 역할 → {통신 상대 역할: 워커 쌍 왕복 한도}(통신 연결은 방향과 무관하게 양쪽에, 자기 자신 포함), `notify` 턴이 끝나면 알리는 역할(`settings.notifyDone`), `models` 역할 → 모델 노드의 모델 키(사용자가 정한 순서), `seats` 새 대화가 앉을 수 있는 역할(진입점이 들어가는 역할, 프리셋 순서), `messages` 파일 메시지 폴더(`entry.settings.messageDirectory`). 한도 기본 `ROUND_TRIPS`(5), 최대 `MAX_ROUND_TRIPS`(100) |
| `SeatPresets` | `skill_bake` | 좌석이 워크스페이스 프리셋의 마지막 통과본에서 받는 것: 좌석 역할이 읽는 문서 경로 목록(`list`, 진입점 먼저), 한 문서(`read`), 같은 통과본의 진입점·역할 본문과 읽을 수 있는 문서별 지문(`documents`), 배선(`wiring`). 없으면 `UNAVAILABLE`, 역할이 읽지 않는 경로는 `UNKNOWN_ID`. 구현 `skill_bake::ServedPresets`, 앱이 `Groups::open`에 주입 |
| `GroupSeats` · `Seat` · `Seating` · `RuntimeIdentity` · `SessionRef` · `Membership` | `agent_group` | 그룹 좌석 배정과 해제, 구성원 조회, 최초 지시문과 문서 조회. `binding`은 좌석 배정마다 바뀌는 실행 식별값이며 인증 자격으로 쓰지 않는다 |
| `LetterRoute` · `Correspondent` · `TurnLimit` | `agent_group` | 요청과 응답의 양 끝은 실행 식별값을 가진 좌석 또는 플러그인이다. 그룹이 답장 대기와 쌍별 왕복 횟수를 관리한다 |
| `BUILTIN` | `skill_bake` | 앱이 내장한 역할들의 프리셋 키. 사용자 프리셋은 이 키를 쓸 수 없다 |
| `ToolTarget` | `agent_session` | ACP 도구 호출의 구조화 대상: 좌석이 `xhana read`로 읽은 문서들(`Doc`, 읽은 순서의 id 목록), 메시지 폴더, 워크스페이스. 영문 키+파라미터만 내고 표시 문구는 UI 소유 |
| `QuotaSource` | `quota` | 계정별 잔여 사용량 창(`five_hour`·`seven_day` 등, 적용 모델 범위, 사용률, 초기화 Unix 초) 조회. 읽을 계정은 부르는 쪽이 넘긴다. 창이 없으면 알릴 쿼터가 없는 계정이다. 조회 비용이 큰 에이전트는 `on_request`로 표시해 요청 시에만 읽음 |
| `AgentSetup` | `agent_session` | `acp.json`이 한 에이전트에 대해 정한 것: 켬(`enabled`)과 이름·실행 파일·인자·환경변수·여는 모드(`mode`)의 부분 변경. 비운 것은 앱의 것 그대로. 파일에 없는 에이전트는 꺼진 것이다 |
| `Provider` | `agent_session` | 앱이 띄울 수 있는 에이전트 하나의 지금 상태: 키·제품명·설치 명령·업데이트한 때·켜짐·여는 모드·설치 여부·로그인 명령·계정 번호들(자기 것 0이 맨 앞). `Sessions::providers`가 읽을 때마다 `acp.json`대로 맞춘 어댑터(`AgentRuntime::providers`), 계정 폴더, 업데이트한 때에서 만들고 어디에도 저장하지 않는다(사본이 없으니 맞출 것도 없다). 에이전트나 계정의 목록이 필요한 곳은 모두 이걸 읽는다. 사용량 값은 주기가 달라 여기 넣지 않고 계정 키로 잇는다 |
| `Account` | — | 에이전트의 로그인 하나 `{agent, n}`. `n` 0은 에이전트 자기 것(CLI 기본 폴더, 환경 그대로), 그 밖은 앱이 가리키는 폴더. 키는 0이면 에이전트 키, 아니면 `<agent>:<n>`(`claude:1`). 모델 키·프리셋에는 들어가지 않는 이 컴퓨터의 층이다. 폴더와 목록은 `storage_io`(`account_home`·`accounts`·`add_account`·`remove_account`, 폴더가 있으면 계정이 있다), 어느 에이전트가 여러 계정을 받고 어떻게 폴더를 가리키는지는 `acp_runtime` 어댑터 표의 `accounts` 한 칸 |
| `Repository` | `git` | 로컬 저장소 루트·HEAD·브랜치·커밋 범위·층(커밋/스테이징/작업 트리)별 변경 파일과 hunk 조회, 브랜치 전환·생성, 스테이지·언스테이지·커밋, 원격 추적 브랜치 갱신(fetch), worktree 목록·추가·제거 |
| `FileWatch` · `WatchScope` | `file_watch` | 폴더 또는 하위 트리의 상대 경로 변경 감지, 재조회 신호 |
| `CodeSyntax` · `Tag` · `TagRole` · `FileSymbols` · `Point` | `code_nav` | 언어 어댑터가 읽는 파일의 심볼: `tags.scm`의 정의·구현(`definition.*`·`reference.implementation`), 문법 트리에서 직접 모은 참조(주석·문자열·리터럴 밖의 이름 잎 노드에서 정의 자리를 뺀 것. 문자열 안이라도 보간처럼 문자열이 아닌 안쪽 노드는 코드로 읽는다. 같은 자리를 `tags.scm`의 `reference.*`가 잡으면 그 종류 이름만 빌린다), 이름이 선 자리(줄·열은 0부터, 열은 UTF-16), `imports.scm`의 import 원문, `locals.scm`의 지역 정의, `language.toml`의 언어 계열(`family`, 없으면 언어 이름. 서로의 이름을 부르는 언어끼리 같다: TypeScript·TSX·JavaScript, C·C++)·폴더를 대신하는 파일 이름(`index_names`). 어댑터가 바뀌면 바뀌는 `generation`. 구현 `loom_tree_sitter::Languages` |
| `SourceFiles` | `code_nav` | 폴더 트리의 소스 파일 목록(무시 파일을 따름, 상대 경로·`/`)과 텍스트 읽기. 구현 `local_files::SourceTree` |
| `ScriptLaunch` | `plugins` | 플러그인 스크립트 실행. 가드를 놓으면 스크립트와 그것이 띄운 프로세스까지 종료, 종료 코드 통지. 입력을 주면 stdin으로 넣고 출력을 함께 돌려준다 |
| `PluginDesk` · `PluginLetter` | `agent_session` | 좌석의 요청과 응답을 플러그인에 전달하고, 플러그인의 소유 세션을 답한다. 구현은 `loom_plugins::Desk` |
| `Span` · `PLUGINS` | `workspace` · `skill_bake` | 범위의 낱말(`session`·`workspace`·`all`), 플러그인 문서이자 주소의 접두사 |
| `WorktreeFiles` · `FileImage` | `git` | Git 대상 경로, 무시 경로, 인덱스 및 디스크의 텍스트 조회 |
| `Settings` | `policy` | 사용자 설정의 정적 타입 표현 |
| 채팅 기록 프로토콜 | `agent_session` | `ChatTurn`·`ChatHistory`·`ChatCursor`·`ChatUpdate`. 항목 타입과 무관한 확정 턴 이어받기 형식(§6) |
| 권한 판정 | `remote_access` | `Scope`(`view ⊂ manage`), `Principal`(anonymous·device·local·agent(탭)·plugin(이름)), `Access`(public·device(scope)·local·agent). 권한 판정은 `Principal::allows` 단일 함수로 수행. `agent`와 `plugin`은 `Access::Agent`만 통과 |
| `xhana` 명령 표 | `agent_session` | `XHANA`(동사 → 호스트 명령·인자 형태 `ArgForm`. 무엇에 쓰고 어떻게 쓰는지는 프리셋의 명령 문서 몫), `XHANA_ERRORS`(코드 → 문구, 순서 = 종료 코드. 내용은 `brief-and-refusals.toml`), `HOST_PROTOCOL`(호스트 메시지 프로토콜 버전, 소유 `web_host`) |
| `RemoteExposure` | `remote_access` | 루프백 포트를 원격 HTTPS 주소로 노출·철회, 바꾸지 않고 지금 서빙 중인지 읽기(`served`), 사용자가 터미널에서 칠 도구 이름(`tool`). 실패 시 `ExposeError`(Missing·Stopped·NoHttps·Taken·Public·Gone·Consent·Failed) 반환 |
| `Reach<K>` | `remote_access` | 연결 진입 경로 구분(`Local`·`Remote`·`Peer(키)`) |
| `Link` | `web_host` | 텍스트 메시지 송수신·종료 연결 추상화. WebSocket과 WebRTC DataChannel이 동일 세션·핸드셰이크·권한 검사를 공유 |
| `KeyStore` · `KeyProtection` | `remote_access`·`notice`·`known_desktops` | 이 컴퓨터의 32바이트 서명 키를 이름으로 보관(`get`·`set`)하고 보호 수준(`os`·`file`)을 알림. 알고리즘은 프로토콜 그대로(Nostr secp256k1, VAPID P-256), 바뀌는 건 키가 놓이는 곳뿐. 읽지 못한 키는 오류이고 주인은 새로 만들지 않는다. 주인은 쓸 때만 묻고(Easy Connect 키는 켜져 있을 때, VAPID 키는 구독 하나 이상에 보낼 때, 만들기는 Easy Connect를 켤 때와 기기가 구독하려고 공개키를 달라고 할 때뿐) 상태 잠금을 쥔 채로는 묻지 않는다(시스템 저장소가 사용자 확인을 기다릴 수 있음). 구현 `os_keystore::OsKeystore`(앱이 주입, 원격 접근 창이 `remote_status`의 `keys`로 보여 줌) |
| `PushTransport` | `notice` | VAPID 키 생성·공개키 계산·구독 검증(`accepts`)·Web Push 전송. 대상 `PushTarget`(endpoint·p256dh·auth), 결과 `PushSent`(Delivered·Gone·Refused·Failed) |
| `ReportRelay` · `Report` · `ReportKind` · `ReportImage` · `ReportSent` | `user_report` | 제보 하나(종류 `bug`·`idea`, 글, 버전, 허락한 때만 기기 정보, 이미지 이름·형식·바이트)를 만드는 사람들에게 보낸다. 결과 `Delivered`·`Limited`·`Refused`·`Failed` |
| `NoticeKind` · `NoticeGrade` | `notice` | 알림의 종류(`test`·`quota_reset`·`task_complete`·`waiting`·`agent`, 기기가 문구로 바꾸는 코드)와 누가 원했는지(`ambient`·`asked`·`agent`). `loom_policy::admits`가 판정에 쓴다 |
| `AgentRuntime` · `AgentHandle` · `AgentSink` | `agent_session` | ACP 에이전트 연결(`connect`: 키로 어댑터 시작·`AgentCapabilities`), 호스트의 설치 여부(`installed`), 세션 열기(`new_session`·`load_session`, 리플레이는 load 응답 전 업데이트로), `prompt`→`TurnEnd`(`StopReason`·`TurnUsage`), `cancel`(대기 권한 일괄 거절), `set_option`(`ConfigValue`), 권한 `answer`. 진행 상황은 모듈이 구현한 `AgentSink`가 `AgentUpdate`(Chunk·Tool·Plan·Usage·Options·Commands·Title·Permission·Ended)로 순서대로 수신. 값은 빌린 뷰이며 뷰만 렌더링하는 값(도구 호출 내용·plan·비텍스트 블록)은 ACP 원문 JSON. 설정 옵션은 `category`(`model`·`thought_level`·`mode`·`speed`)로 의미를 구분. 오류 `AgentError`(Missing·SignedOut·Refused·Ended·Failed) |

### 에이전트 상태가 있는 곳

| 종류 | 무엇 | 진실 | 쓰는 곳 |
| --- | --- | --- | --- |
| 사용자가 정한 것 | 쓰는 에이전트, 실행 명령·환경, 여는 모드 | `acp.json` (`loom_policy::AcpFile`) | `app/host/src/acp_settings.rs` 하나 |
| 사용자가 정한 것 | 새 세션의 계정, 넘겨줄 턴 수, 릴레이, xhana 규칙 제안의 답 | `settings.json` (`agents.*`) | `save_settings` |
| 앱의 기본값 | 내장 에이전트의 실행 명령·설치·여는 모드·스위치 | `acp_runtime::builtin()` 표 한 줄씩 | — |
| 앱의 기본값 | ACP 레지스트리 에이전트의 실행 명령·아이콘 | `agent-catalog.json` (받아 둔 사본) | `agent_catalog.rs` |
| 앱이 알아낸 것 | 모델·강도 목록, 할 수 있는 것, 직접 친 모델, 업데이트한 때 | `agent-options.json` | `agent_session` |
| 앱이 알아낸 것 | 마지막으로 쓴 모델과 역할 | `agent-recent.json` | `agent_session` |
| 앱이 알아낸 것 | 열리지 않은 까닭(`troubles`), 로그인 방법, 계정별 사용량 | 메모리 | `agent_session`, `acp_runtime`, `quota` |
| 계정 | 로그인 하나하나 | `accounts/<agent>-<n>` 폴더 | `agent_session` |

`acp.json`이 바뀌면 `loom_policy::Store`의 구독자가 듣는다: `agent_session`은 `agent-registry-changed`를 내게 하고, 사용량은 켜진 에이전트만 다시 읽고, 설정 화면은 새 값을 받는다. 끈 에이전트는 어디에도 권하지 않고(모델 창·마지막 모델·사용량·기본 모드·릴레이 대상) 아무것도 묻지 않는다. 그 에이전트를 이름으로 부르는 세션과 프리셋은 그대로 돈다.

### 도메인 모듈 (`modules/`)

* **`modules/remote_access` (`loom_remote`):** 원격 접근 설정과 인증 상태를 관리한다.
* **기본 인증:** 기기 키쌍. 기기가 페어링 요청에 공개키(`DeviceKey{kind, public}`, 종류 `p256` = ECDSA P-256·SHA-256, 비압축 점 65바이트, 서명 `r‖s` 64바이트, 모두 hex)를 함께 보내고, 승인되면 `remote.json`의 `paired`에는 공개키만 남는다. 기기는 연결마다 호스트가 연 챌린지에 서명해 `<기기 id>:<서명>`으로 로그인한다(`authenticate`). 키 종류별 검증과 공개키 길이는 `KeyKind::spec` 한 줄씩이고 알 수 없는 종류의 기기는 다시 페어링한다. 페어링 코드(6자리·5분·5회·1회용, 요청 분당 10회), 승인 대기 요청(5분·최대 4건, 쓸 수 없는 공개키는 `KEY`), 기기(미사용 30일 만료, 최대 32대), 주소 QR(SVG).
* **Easy Connect:** 활성 토글, 데스크톱 Nostr 키(키 저장소의 `easy-key`, 처음 켤 때 생성, 시작 때 한 번 읽음. 읽지 못하면 새로 만들지 않고 `KEY_STORE`), 릴레이 목록, 연결 티켓(128비트·5분·페어링용 1회성), 협상 수락(`admit`: 분당 30건, 등록 기기 키 또는 유효 티켓 필요, 오퍼 SDP 내 `sha-256` 지문 필수).
* **바인딩 및 차단 규칙:** 기기는 첫 Peer 인증 시 그 링크의 Nostr 키(`peer`)에 고정되어 이후 Peer 링크로는 그 키로만 통한다. 모든 변경은 파일 쓰기 성공 후 반영한다. Tailscale 연결은 Private Connect가, Peer 연결은 Easy Connect가 켜져 있어야 하며 둘 다 꺼지면 모든 기기가 거부된다.


* **`modules/known_desktops` (`loom_known_desktops`):** 이 컴퓨터가 Easy Connect로 접속하는 다른 데스크톱. `known-desktops.json`에 데스크톱별 릴레이·1회용 티켓·승인받은 기기 id·실행 위치로 고른 런타임을 마지막에 연결한 순서로 두고, 키는 키 저장소에만 둔다: 협상용 Nostr 키(`desktop-<공개키>-link`, 협상을 하는 화면에 접속할 때 건넴)와 로그인용 P-256 키(`desktop-<공개키>-sign`, 앱 안에서만 서명). 상대가 등록을 해제하면 로그인 키를 새로 만들어 둔다. 데스크톱 창만 IPC로 부른다. 휴대폰 등 브라우저는 자기 저장소를 쓴다(`deviceKey.ts`·`easyTarget.ts`).
* **`modules/code_nav` (`loom_code_nav`):** 폴더 트리 코드의 정의·참조·구현 찾기. 트리마다 메모리 인덱스(이름별 정의·참조·구현, import 엣지 정방향·역방향. 자리 하나는 16바이트: 파일 번호·자리·종류 번호, 이름과 종류는 한 번씩만 둔다)를 처음 물을 때 파일을 나눠 병렬로 읽어 만들고(트리 8개까지, 오래 안 물은 것부터 버림), 그 뒤로는 `FileWatch`가 들은 경로만 다음 질문 때 다시 읽는다. 모르던 파일을 들으면 목록을 다시 읽는다(2초에 한 번까지). 감시가 안 되는 트리는 30초 넘은 인덱스를 통째로 다시 만든다. 어댑터의 `generation`이 바뀌면 인덱스를 버린다. 언어마다 다른 것은 모두 어댑터 데이터이고 이 모듈에 언어 분기는 없다. import는 한 규칙으로 잇는다: `./`·`../`는 가져오는 파일의 폴더 기준, 그 밖은 `/`(없으면 `::`·`.`)로 잘라 앞쪽을 남긴 가장 긴 이름 줄이 파일 경로 끝과 맞는 것(폴더는 `index_names`의 파일, `*`는 그 안 모든 파일). 이름 하나만 맞으면 같은 언어 계열의 가장 가까운 것만, 그래도 폴더가 3개를 넘으면 버린다. 정의: 지역(`locals.scm`) → 같은 파일 → 그 파일이 import한 파일 → 같은 폴더 → 전체, 앞 둘에 있으면 그것만(이름으로 읽은 import는 틀릴 수 있어 import한 파일이 있어도 나머지를 남긴다). 묻는 파일이 있으면 import로 이어지지 않은 후보는 그 언어 계열만(계열 안에 없으면 전부). 참조·구현: 정의 파일을 import하는 파일 → 정의 파일·묻는 파일 → 나머지. 참조는 따로 묻지 않으면(`all`) 앞 둘이 있을 때 나머지를, 없으면 다른 계열을 빼고 그 수만 준다(계열 안에 참조가 없으면 빼지 않는다: FFI). 자리로 물으면 그 줄에서 인덱스가 가진 태그로 이름을 고른다(열 없으면 정의 → 구현 → 참조, 열 있으면 그 열이나 바로 앞 열). 같은 순위 안은 묻는 파일과 폴더를 더 많이 나누는 것부터. 결과마다 앞뒤 한 줄씩. 어댑터가 파일 하나에서 실패하면(패닉 포함) 그 파일만 비고 나머지는 그대로다. 이름으로 찾으므로 같은 이름의 메서드 호출도 참조로 잡힌다.
* **`modules/user_activity` (`loom_user_activity`)** 호스트에 직접 연결된 인증 UI들의 마지막 입력 수신 시각 하나를 메모리에 둔다. 호스트 시계로 60초간 활성으로 보며, 최초 입력 전은 비활성이다. 호스트 간 실행 연결로 활동 신호를 전달하지 않는다.
* **`modules/notice` (`loom_notice`):** 모든 알림이 지나는 한 길. 누가 올렸든(세션 사실, 사용자 요청, 에이전트) 같은 순서를 거친다: 올리기 → 기다리기 → 판정 → 전달.
* 올리기: `Notices::post(Raise { kind, grade, at_s, text })`, 세션 사실은 `Notices::hear`가 알림으로 바꾼다(`Limited` → 그 해제 시각의 `quota_reset`, `TurnDone`은 역할이 끄지 않았으면 지금 `task_complete`, `WaitingOnUser` → 지금 `waiting`, 모두 `Ambient`). 같은 요청(종류·등급·시각이 같고 글이 없음)은 이미 있는 것을 돌려준다. 사용자 요청(`Asked`)은 앞으로의 시각만, 모두 지금부터 8일 안(`NOTICE_TIME`), 에이전트 글은 한 줄로 접어 300자 이내(`NOTICE_TEXT`)·전체 분당 6개(`NOTICE_BUSY`), 기다리는 것은 64개까지(`NOTICE_FULL`).
* 기다리기: 올린 알림은 모두 `notices.json`의 `pending`에 두고, 그 시각을 `core/scheduler`에 묻는다(`Notices::wait`, 시각 하나에 기다림 하나). 지금 갈 것은 바로 허가되는 시각이다. 앱이 시작할 때 지난 시각의 것은 버리고 남은 시각마다 다시 기다린다(`Notices::times`). 목록이 바뀔 때마다(올림·취소·보냄) 알리고(`watch_pending`) 앱은 `notice-pending-changed`로 잇기만 한다.
* 판정: 시각이 되면 그때 지난 것을 모두 꺼내 그때의 설정으로 `loom_policy::admits`에 묻는다(방해 금지는 호스트 현지 시각의 분, 사용자 활성은 앱이 주입한 `UserActivity::active`). 같은 종류·같은 글은 원한 쪽 중 하나라도 통과하면 한 번 보낸다.
* 전달: Web Push. VAPID 비밀키(키 저장소의 `vapid`, 첫 사용 시 생성. 읽지 못하면 새로 만들지 않음)와 구독 목록(소유자 = 기기 ID 또는 `desktop`, 동일 endpoint 교체, 소유자당 4개·전체 64개). 푸시 서비스가 `404`·`410`(사라진 구독)이나 `401`·`403`(다른 VAPID 키로 만든 구독)을 반환한 구독은 자동 삭제한다. 기기는 알림이 꺼진 것으로 보고 다시 켜면 새 키로 구독한다. 전달 수단이 늘면 이 자리에 하나 더 붙는다.
* 시험 알림은 기다리지 않고 바로 판정·전달로 간다(`Asked`, 분당 6회, 기기는 본인 구독만, 데스크톱은 전체).
* 페이로드는 코드(`{"kind":"test"}`)만 담고 표시 문구는 서비스 워커가 만든다. 에이전트 알림만 자기 글을 싣는다(`{"kind":"agent","text":…}`). 명령은 싣지 않는다.

* **`modules/user_report` (`loom_user_report`):** 사용자의 버그 제보·개선 건의를 검사해 `ReportRelay`로 보낸다. 글(앞뒤 공백 제거, 4000자)·이미지(`jpeg`·`png`·`webp`·`gif`, 표준 base64, 10장·합계 8 MiB, 파일 이름은 폴더를 뗀 100자)를 검사하고, 글과 이미지가 모두 없으면 `REPORT_EMPTY`. 이 컴퓨터에서 보내는 제보는 누가 보내든 10초에 1건(`REPORT_BUSY`). 기기 정보는 사용자가 허락한 때만 싣는다: 호스트의 OS·아키텍처를 앞에, 화면이 말한 실행 형태(`desktop`·`pwa`·`browser`)·접속(`local`·`easy`·`private`)·user agent·화면 크기·언어를 제어 문자를 빼고 300자씩. 수신 측 답은 `REPORT_LIMITED`(429)·`REPORT_REFUSED`(그 밖의 4xx)·`REPORT_FAILED`.

* **`modules/agent_group` (`loom_agent_group`)** 앱 데이터의 `runtime-id`로 런타임을 구별한다. 형식이 깨진 ID와 좌석 파일은 원본 옆에 .corrupt-N으로 보존한 뒤 해당 파일만 새 ID 또는 빈 좌석으로 복구한다. 기존 좌석의 실행 대상은 자동으로 바꾸지 않는다. `group-seats.json`에는 좌석의 주소, 역할, 실행 런타임과 탭을 저장한다. 연결이 끊겨도 좌석과 실행 기록은 유지한다. 그룹 안에서 탭을 다시 열면 주소를 유지하고 실행 식별값을 새로 발급한다. 세션을 복원할 때 `meta.json`의 실행 식별값과 대조한다.
* **`modules/agent_session` (`loom_agent_session`):** 탭당 ACP 에이전트 세션 1개를 소유한다(`Sessions<R: AgentRuntime>`).
* **그룹과 실행 연결(`assignment.rs`)** `open_worker_on`은 그룹 소유 측의 하위 탭과 실행 측 워크스페이스의 독립 탭을 연결한다. 실행 측이 계정, 작업 폴더와 대화 기록을 관리한다. 그룹 측은 커서와 조회 범위를 보내고 실행 측이 직렬화한 대화 응답을 그대로 전달한다. 첫 화면이 구독하면 출력 알림을 켜고 마지막 화면이 구독을 놓으면 활동과 식별 정보 변경만 전달한다. 재연결은 기존 좌석, 실행 위치, 배정 식별값과 승인된 기기 ID를 대조한다. 시작의 수신 확인이 없으면 연결과 좌석을 그대로 두고, 시작한 쪽이 뒤늦게 알리는 상태나 실패를 받는다. 연결이 끊겼으면 같은 좌석으로 재접속한다. 시작 명령은 재전송하지 않는다. 끊긴 컴퓨터로 가는 명령은 보내지 않고 `NOT_CONNECTED`로 거절하며(다시 이어진 뒤 아직 물어볼 차례가 오지 않은 좌석도 같다), `compact`·`resume`·`relay`는 다른 컴퓨터의 좌석에 하지 못한다(`UNSUPPORTED`). `read`·`peers`·`request`·`respond`의 처리 주체는 그룹을 연 런타임이다. 연결 경계를 넘는 파일 경로는 거절한다.
* **계정·인계·릴레이:** 한 방향으로만 기댄다. 릴레이는 계정과 인계를 부르기만 하고, 인계는 누가 불렀는지 모르고, 계정은 둘을 모른다. 멈추고 옮기는 일은 세션 잠금 하나 안에서 끝나야 해서 셋 다 이 모듈 안의 파일이다.

  | 것 | 파일 | 가진 것 | 쓰는 쪽 |
  | --- | --- | --- | --- |
  | 계정 | `src/accounts.rs` | 이 컴퓨터에 있는 계정과 폴더, 더하기·지우기, 한도에 걸렸는지(`at_limit`, 사용량 조회) | 세션 열기, 인계, 릴레이, 계정 화면 |
  | 인계 | `src/handoff.rs` | 갈 수 있는지(`can_go_over`), 옮기기(`switch_to`), 넘겨줄 턴(`agents.handoffTurns`) | 사용자의 계정 바꾸기(`switch_account`), 릴레이 |
  | 릴레이 | `src/relay.rs` | 언제(한도에서 멈춤), 어디로(`meta.relay`, `agents.relay*`), 같은 탭인지 새 탭인지 | `xhana relay`, 한도에서 끝난 턴(`at_stop`) |

* **계정:** 세션은 열 때 `agents.account`의 계정을 meta(`account`)에 적고, 연결·재개는 그 계정 폴더로 한다(없어진 계정이면 자기 계정으로 바꾸지 않고 `NO_ACCOUNT`로 멈춤). 계정 추가·삭제(`add_account`·`remove_account`: 계정을 받는 에이전트인지 `Provider::login`, 열린 세션과 저장된 세션 meta를 모두 보는 쓰는 중 검사 `IN_USE`, 새 세션의 계정이면 `DEFAULT`)와 로그인 터미널 환경(`account_env`)도 여기 한 곳.
* **인계:** `switch_account`는 그 계정의 새 에이전트 세션을 같은 설정으로 연다(`Opening::Resume(None)`: 대화 기록은 그대로, `NewSession` 표시). 턴 사이에만 된다: 상태가 `running`·`awaiting_permission`·`cancelling`이면 `RUNNING`(돌던 턴은 그 계정의 일). 그래서 좌석이 자기 턴 안에서 자기 계정을 바꾸지는 못한다. 새 세션의 요청 앞머리(`heads`)에 인계(`meta.handoff`, 그 요청이 답을 받으면 꺼짐): 마지막 `meta.handoff`턴(설정 `agents.handoffTurns`, 기본 5, 또는 `--turn`)을 `entry::transcript`로 합쳐 `HANDOFF_LINES`(8000)줄 안에 드는 최신 온전한 턴만(자르지 않음). 최신 하나가 넘으면 인계를 안 하고 전환 자체를 막는다(`last_turns`가 `None`): 입력줄 전환·`xhana relay`는 `TOO_LONG`, 한도에서의 자동 전환은 넘어가지 않고 멈춰 루트 알림에 그 거절 문구를 붙인다. 판단은 `last_turns` 하나, 머리말은 다른 요청 머리말들과 같은 자리의 `head::HANDOFF`(같은 창이든 새 창이든 같은 머리말) 다음 `Last N of M turns:`. 머리말과 기록은 에이전트 입력에만 들어가고(`heads`는 화면 기록에 남지 않음), 화면은 대화 기록 그대로: 같은 창은 원래 턴들 아래 새 세션 표시, 새 창은 복사된 턴들. 턴의 어느 부분을 쓸지는 읽는 쪽 표(`entry::PEEK`: 입력·답·도구·끝·새 세션 표시, `entry::HANDOFF`: 입력·답·생각·도구 한 줄·파일 변경(diff 전체)·끝, 도구가 읽거나 출력한 건 어디에도 안 씀) 한 줄씩이고 렌더러는 하나. 사용량 한도로 멈췄던 세션이면 `Continue where you left off.`(출처 `resume`)를 이어서 넣는다.
* **릴레이:** 넘어갈 곳과 넘길 턴 수는 넘어가는 그때 읽는다(`relay_target`, 결과는 `Hop`: 에이전트·계정 번호·열 설정). 루트가 `xhana relay`로 그 좌석에 정한 값(`meta.relay`, 대상 낱말 또는 꺼짐, `--turn`을 줬을 때만 턴 수)이 있으면 그것, 없으면 설정 `agents.relayTarget`, 턴 수는 `agents.handoffTurns`. 대상 낱말은 `read_target` 하나가 읽는다: 첫 `/` 앞이 계정 키(어느 에이전트든, 계정을 하나만 받는 에이전트도), 뒤는 그 계정 에이전트의 모델 키 나머지(`split_rest`, `xhana create`의 키 읽기와 같은 규칙). 모델은 고른 것, 없으면 같은 에이전트는 세션 설정 그대로, 다른 에이전트는 좌석 역할 모델 노드에서 그 에이전트의 첫 후보. `switch_to`/`fork`가 `Hop`대로 `meta.agent`·`meta.account`·설정을 바꾼다(같은 에이전트에 고른 모델이면 모델·강도만 갈아 끼움, 다른 에이전트면 고른 것만, 옵션은 그 에이전트의 캐시로). 좌석의 주소·역할·그룹은 그대로. 이 컴퓨터의 `agents.relay`가 꺼져 있으면 넘기지 않고 `xhana relay`도 `RELAY_OFF`. 턴이 사용량 한도로 끝나면 넘어갈 수 있는지 `can_go_over` 하나로 본다(계정이 이 컴퓨터에 있는지 `NO_ACCOUNT`, 다른 에이전트인데 돌릴 모델이 없는지 `NO_MODEL`, 그 계정도 한도인지 `EXHAUSTED`: 사용량 조회 `set_reset_lookup`으로, 세션 잠금 밖에서 읽음, 그래서 다 쓴 두 계정 사이를 오가지 않음, 넘길 기록이 줄 상한 안에 드는지 `TOO_LONG`). 릴레이 대상은 하나라 넘어간 뒤엔 대상이 지금 계정이어서 다시 넘기지 않는다. 입력줄 전환·`xhana relay`·한도 분기가 모두 이 확인을 거치고 거절을 보낼 곳만 다르다(화면 알림, 명령 거절, 루트에 가는 멈춤 알림 끝의 거절 문구). 되면 `switch_to`(같은 탭) 또는 `fork`(새 탭), 워커는 같은 워커가 다음 에이전트 세션을 연다(`drive`가 `work`를 이어 부름). 이미 한도로 멈춘 세션에 정하면 바로 넘어간다. 계정 전환은 앱이 아니라 `agent_session`이 한도 사실을 보고 기계적으로 하므로 좌석이 자기 턴 안에서 자기 계정을 바꾸는 길은 없다. 어디서 이어 갈지는 `Continuation`(설정 `agents.relaySession`) 한 갈래: `Here`는 그 탭에서, `Beside`는 `fork`가 `TabPlaces::new_tab`으로 사이드바 +처럼 새 에이전트 탭을 받아 대화 기록을 복사하고 그 계정의 새 에이전트 세션으로 깨운다(옛 탭은 멈춘 그대로, 자기 계정·에이전트 세션을 그대로 둠, 새 탭 자리가 없으면 그 탭에서). 좌석은 늘 `Here`(그룹은 좌석 주소와 말하고, 루트 좌석은 탭 id가 그룹이다). 이어 간 대화를 옛 세션에 다시 붙이는 건 없다(두 탭이 각자 저장된 세션이라 나중에 엮을 자리만 남음). 인계는 계정 전환에서만 생긴다.
* **실행:** 세션당 워커 태스크가 연결 → 세션 열기(새 세션은 `settings` 적용, 재개는 `session/load`, 실패 시 새 세션) → FIFO 큐(64건)의 프롬프트를 하나씩 전송. 상태 `starting·idle·running·awaiting_permission·cancelling·ended`. `cancel`은 대기 권한을 거절하고 큐를 `unsent`로 돌려준다. 종료된 에이전트는 `restore`로 재연결.
* **최근 사용(`recent.rs`):** 사용자가 마지막으로 쓴 모델 키(최신 먼저, 8개. 에이전트마다 마지막 하나는 늘 남는다)와 마지막으로 시작한 역할을 `agent-recent.json`에 둔다. 사용자의 `start`와 사용자가 자기 세션(워커 제외)에 보낸 입력만 남기고, `xhana create`로 연 좌석과 내장 역할은 남기지 않는다. 역할의 모델 질문이 어느 모델에서 시작할지는 `pick` 한 곳이 정한다: 역할의 모델 노드에 있는 것 중 가장 최근에 쓴 것 → 그 노드의 첫 모델 → (노드가 없으면) 가장 최근에 쓴 것. 화면은 `model_pick`으로 받는다. 시작 패널은 역할과 무관하게 `last_used`의 첫 모델에서 연다. 화면은 `agent_registry`의 `last_used`로 읽고, 바뀌면 `watch_agents`가 알린다.
* **질문지(`ask.rs`):** `xhana askuser`의 단계(`AskStep`)는 `--question`(`question`·`suggest`·`why`) 아니면 `--model <역할>`이다. 질문·후보·글자 수 한도와 그 역할을 열 수 있는지를 검사하고, 역할의 모델 키를 배선에서 채워 메타에 둔다(`Step::Choice { question, why, options }`, `Step::Model { role, models }`). UI `QuestionSheet`는 후보 카드(`Candidates`)를 같이 쓰고, 종류마다 다른 건 표(`KINDS`) 한 줄씩이다: `choice`는 첫 후보가 추천이고 직접 쓰기를 두며, `model`은 역할의 모델(강조색)과 최근에 쓴 모델을 보이고 `model_pick`의 답에서 시작하며 직접 선택을 둔다. 사람의 답은 단계별 `N. 질문 → 답`(`model for <역할> → 키`) 편지로 만들어 출처 `Origin::Answer { question }`으로 그 좌석 큐에 넣는다. 보내기 전에 질문지를 지우고, 보내지 못하면 제자리에 되돌린다. 답 편지는 사용자 입력처럼 왕복 한도를 0으로 돌린다(`Origin::by_user`). 취소(`None`)하면 에이전트를 깨우거나 메시지를 보내지 않고 질문지만 지운다.
* **대화:** 프롬프트 1개 = 턴 1개(`ChatTurn<AgentEntry>`: user·message·thought·content·tool·plan·end). 도구 호출은 ACP JSON 필드 병합. 읽기는 `ChatCursor` 델타(`read`)와 세션 상태(`status`: 옵션·명령·권한 요청·질문지·큐·`unsent`·`Metrics`), 33ms마다 스냅샷 게시 후 `wake(tab)`.
* **저장:** `sessions/<tab>/`의 `meta.json`(에이전트·CWD·외부 세션 id·epoch·답을 기다리는 질문지·마지막 컨텍스트 크기·`/compact` 지원 여부)·`turns.jsonl`(확정 턴 추가, 보관 수 2배+8 초과 시 재작성)·`pending.json`(진행 중 턴, 1초 간격). 복원 시 중복·찢어진 줄 제거, 미완료 턴은 `end{stop: null}`로 확정. 로컬 턴이 있으면 `load` 리플레이는 무시, 없으면 리플레이로 채움. 외부 세션 id는 영숫자·`-_.:` 128자 이하만. `close(tab)`은 폴더 삭제, `close_all`은 보존. 보관 한도는 `chat.historyLines`(줄 수). 에이전트별 마지막 옵션은 `agent-options.json`.
* **`modules/git` (`loom_git`):** 작업 폴더의 Git 상태를 층 스택(작업 트리 → 스테이징 → 기준 외 HEAD 커밋 첫 50개 → 기준)으로 조립한다. 작업 폴더·저장소별 기준(`git-view.json`)과 브랜치 전환·생성, 파일 스테이지·언스테이지(경로 없음 = 전체), 커밋(빈 메시지는 `GIT_MESSAGE`), 연결된 worktree 목록(메인 제외)과 제거(목록에 없는 폴더는 `GIT_WORKTREE`, 강제 없음), 브랜치 좌석의 worktree 마련(`BranchWorktrees`) 요청을 관리한다. 세 가지 모두 같은 worktree 목록 하나를 읽는다. upstream에만 있는 커밋(`incoming`, 최신 20개)은 스택과 따로 답한다. 원격은 사용자가 새로 고칠 때, 그리고 보이는 화면이 알릴 때 `git.autoFetch`·`git.autoFetchMinutes`를 읽어 저장소마다 때가 됐으면 fetch한다. 기준은 `사용자 선택 → 현재 브랜치 upstream → 없음(커밋 층 생략)` 순으로 결정한다.
* **`modules/workspace` (`loom_workspace`):** 사이드바 배치(`workspaces.json`)를 관리한다. 워크스페이스(작업 폴더 1개, 미지정 시 홈 + 탭 목록)의 탭은 `kind`가 `agent`(기본, ACP 에이전트 세션) 또는 `terminal`(셸)이며 탭 ID가 세션 키다. 워커(`parent`)는 최상위 에이전트 탭 아래에만 붙고 터미널 탭은 부모·자식이 없다(정규화로 강제). 워크스페이스 최대 64개, 워크스페이스당 탭 16개, 탭 ID는 전역 유일하다. 재시작 시 배치만 복원하고 셸은 탭을 처음 열 때 시작한다. `Places`는 세션이 여는 탭을 놓는다(`TabPlaces`): 좌석의 워커 탭, 한도 시 새 창으로 이어 가는 세션의 새 에이전트 탭.
* **`modules/plugins` (`loom_plugins`):** 설치 폴더의 플러그인을 `plugin.toml`대로 읽는다. 화면과 데이터를 내주고, 스크립트를 정한 때에 실행하고, 스크립트에 온 편지를 맡아 둔다. 구조와 불변 조건은 [플러그인 구조](plugin-architecture.md).
* **`modules/bookmarks` (`loom_bookmarks`):** 미리보기 홈 화면(런처) 항목·그리드 열 수(`3..=6`, 기본 `4`)·배경 이미지 경로(`bookmarks.json`)를 관리한다. 최초 초기화 시 기본 파일 브라우저(`files`)를 넣고 기존 `web`/`local` 목록을 자유 셀 좌표(`col`, `row`)로 마이그레이션한다. 정규화로 공백 제거·빈 항목 제거·주소 중복 제거(앞이 우선)·셀 충돌 해소·최대 200개(최신 유지)·제목 120자(비면 주소)를 강제한다.
* **`modules/command_history` (`loom_command_history`):** 터미널 프롬프트에서 실행한 명령어(`command-history.json`)를 관리한다. 모든 터미널 탭과 기기가 한 목록을 쓴다. 다시 실행한 명령어는 가장 최근으로 옮기고, 빈 줄·여러 줄·4096자 초과는 남기지 않으며, 최대 500개(최신 유지)다.
* **`modules/skill_bake`:** 프리셋의 모델·검사·굽기·서빙을 갖는다. 흐름은 한 줄이다: 프리셋 폴더(`.loom` + 노드 `.toml`) ─`local_files`─▶ `Preset` ─`validate`─▶ 저장 ─`passed`─▶ `ServedPresets` 통과본 ─▶ 좌석(`list`·`read`·`wiring`). 편집기는 같은 `Preset`을 IPC(JSON)로 주고받고, 미리보기는 `ServedPresets::preview(key, preset, path)`로 좌석이 저장 후 읽을 모양 그대로(어긋난 영어는 원문으로) 굽는다. IPC와 굽기 사이에 변환 계층은 없고, 파일로 나누고 합치는 곳은 `files.rs` 하나다.
* **앱의 노드(`system_preset.rs`, `embedded/system_preset/`):** id가 `system_`으로 시작하고 좌석이 읽는 사본에서만 사용자 프리셋과 만난다: 사용자 프리셋이 `system_` 노드를 갖거나 가리키면 `ID`·`REFERENCE`로 열리지 않고, 진입점의 노드도 이 역할들에는 닿지 않는다. 앱 버전이 곧 이 문서들의 버전이다.
* **익스텐션 빌더:** `roles.system_builder`(플러그인·스킬 프리셋 제작)와 그것이 읽는 문서 두 장(`skills.system_plugin-authoring` 플러그인 빌드법, `skills.system_skill-authoring` 스킬 빌드법), 모든 명령을 고르는(`all`) 커맨드 노드. 좌석이 읽는 사본에만 붙는다(`join_builder`): 진입점은 늘 빌더로 이어지고(새 대화의 역할 목록에 어느 프리셋이든 있다), 역할 설정 `builder`를 켠 역할만 빌더와 대화한다. 기본 프리셋은 `roles.orchestrator`에 켜 둔다.
* **앱만 여는 역할(프리셋 키 `BUILTIN`):** `roles.system_security-review`(플러그인 보안 검토). 역할 문서를 첫 요청 맨 앞에 넣고, 다른 좌석과 연결하지 않는다. 앱 데이터의 빈 `builtin` 폴더에서 묻는 권한 모드(`read-only`·`default`·`plan` 중 에이전트에 있는 첫 번째)로 열며, `agent_session`이 읽기·검색이 아닌 권한 요청을 사용자에게 보이지 않고 거절한다.
* **모델(`model.rs`):** `Preset { entry, roles, skills, docs, commands, plugins, models, edges }`. 섹션은 입력 순서를 지키는 맵이고 비어도 쓴다(편집기가 기본값을 채우지 않게). 노드는 경로로 부른다: `entry`, `<섹션>.<id>`. 목록 노드(커맨드·플러그인·모델)는 경로가 곧 키다: 역할 이름과 종류의 낱말(`roles.worker.commands`), 역할이 없으면 낱말만(`commands`, `commands-2`). 낱말 표는 `LISTS` 하나이고(화면은 `state/graph.ts`의 같은 이름), **누구의 목록인지는 이름이 아니라 역할의 `stack`만 정한다**. 목록은 역할 하나의 것이고 역할은 종류마다 하나를 갖는다. 관계없는 노드는 따로 적지 않는다: 어느 스택과 연결에도 없으면 그 자리에 홀로 선다. 커맨드 노드는 명령을 id로 부르고(`<목록>.<id>`), 좌석은 `commands.<id>`로 읽는다(`Node.path`와 `Node.name`). 설정은 노드마다 `settings`(진입점 `messageDirectory`·`thinking`, 역할 `messageLang`·`messageFormat`·`notifyDone`·`peerRoundTrips`·`execution`·`thinking`, 문서 `thinking`), 자동 블록의 제목·도입 문장은 프리셋이 아니라 앱의 `inject.json`에, 왕복 한도 `roundTrips`는 역할↔역할 연결에.
* **파일(`files.rs`):** 노드 하나가 `.toml` 한 장이고 글과 설정을 갖는다(`kind`, `description`, `settings`, `blocks`, 참고 문서의 `path`, 목록의 내용). 자리·쌓기·연결은 `pipeline.loom`에 있다. 쌓인 노드는 호스트의 `stack`에만 있고 자리가 없다. 연결은 한 줄에 두 끝(`"경로:포트"`)이고 앞뒤에 뜻이 없다: 무슨 연결인지는 종류가 정하고, 메모리의 `Edge`는 그 뜻대로 방향을 세운다. `Preset::files`가 나누고 `open_files`가 합쳐 검사한다. `.loom`이 부르는 노드는 파일이 있어야 하고(`REFERENCE`), `.loom`이 모르는 파일은 관계없는 노드로 열린다. 파일에 형식 번호는 없고, 앱이 모르는 필드는 읽지 않고 넘긴다: 다른 빌드가 만든 노드도 열린다. `kind`는 파일 자리와 같아야 하며, 한 장만 건네받아도(`open_node`) 무엇인지 알게 한다. 내보낼 때는 이 컴퓨터에만 맞는 `execution`·`messageDirectory`와 참고 문서의 `path`를 뺀다(`shared`). 형식은 [스킬 빌드법](../modules/skill_bake/embedded/system_preset/skills/system_skill-authoring.toml).
* **검사(`project_file.rs`):** `validate`가 id와 목록 경로의 규칙, `en`만 있는 문구, 쌓기(경로가 있고 호스트가 그 종류를 쌓을 수 있고 겹치지 않음, 목록은 역할 하나에 종류마다 하나), 목록의 명령 id·플러그인 이름·모델 키, 연결 뜻·포트·한도를 본다. 오류는 코드와 자리(`Invalid { code, at }`). 파일로 읽을 때는 코드만(`Preset::open`).
* **앱이 갖는 글:** 모두 앱에 컴파일되고 실행 중에는 아무도 쓰지 않는다. 누구의 것인지로 폴더가 갈린다. `system_context/`는 사용자에게 주는 것이다: `default_preset.<언어>/`. 처음 고칠 때 `sources/presets/`에 복사되고, 그 뒤로 원본이 바뀌어도 사본은 그대로다. `embedded/`는 앱 안에서만 쓰는 것이다: `commands.toml`, `system_preset/`, `block-templates.json`, `inject.json`, `instruction-phrases.json`. 사본이 없고 늘 앱에 든 그대로 쓰인다. 사본은 편집기에서 원본으로 되돌린다(`state/originals.ts`): 문서의 **리셋**은 같은 경로의 원본이 있고 글이 다를 때만 보이며 설명과 블록만 되돌린다. 설정, 스택, 연결은 그대로 둔다. **새 파이프라인**은 늘 원본의 새 사본으로 시작한다.
* **규칙·템플릿 데이터:** `graph-rules.json`(종류마다 `stack` 쌓기를 가짐, `holds` 쌓거나 붙일 수 있는 종류, `stackOnly` 연결 없이 호스트에만 붙음(목록 노드). 연결 뜻은 두 끝의 종류로: `enter` 진입점→역할, `talk` 역할↔역할, 그 밖에 `holds`인 쌍은 붙임(쌓은 것처럼 읽힘). 편집기도 같은 데이터를 받아 같은 판정을 하고 테스트 전용 `tests/graph-cases.json`으로 양쪽을 맞춘다), `block-templates.json`(종류별 기본 블록)과 `inject.json`(자동 슬롯의 제목·도입 문장. 모든 프리셋의 모든 문서에 같고 프리셋은 바꾸지 못한다: 덧붙일 말은 노드의 블록에 쓴다. 둘 다 `templates` 하나로 화면에 간다), `instruction-phrases.json`(지시 문장 틀, Rust는 값만 채운다), `default_preset.<언어>/`(앱 기본 파이프라인의 프리셋 폴더, 설정 `language`와 맞는 것, 없으면 첫 폴더. 파일 목록은 `lib.rs` `PRESETS`). 종류별 이름·아이콘·색은 UI `shared/nodeKinds.ts` 표 하나에.
* **한 노드 굽기:** `slots::collect` → `render`. 문서는 `# <좌석이 읽는 이름>`, 노드의 블록, 그 뒤에 내용이 있는 슬롯(`AutoSlot::ALL` 순서: 스킬, 참조 문서, 명령, 플러그인, 통신, 지시 사항)이다. `collect`는 통신 상대와 `attached`(그 노드가 자기 것으로 읽는 것: 쌓은 순서대로, 목록은 담긴 것들로 펼치고, 그다음 붙인 연결. 역할은 진입점의 것도: 진입점에 쌓거나 붙인 노드는 진입점이 들어가지 않는 역할까지 모든 역할이 읽는다)를 슬롯으로 나누고, 설정을 `instructions`로 모은다. 슬롯 항목은 `xhana read <경로>`와 설명 한 줄뿐이고, 내용은 그 경로를 읽어야 나온다.
* **명령과 인라인:** 명령 문서 하나가 명령 하나를 다룬다(`description`은 언제·무엇에 쓰는지 한 줄, 본문은 어떻게 쓰는지). 본문과 블록 제목은 코드가 읽지 않는 글이고, CLI는 문서 id를 모른다. 인라인 여부는 명령의 `inline` 옵션에만 있고 앱이 그에 따라 싣는다. 에이전트가 읽는 글은 인라인을 말하지 않는다. `inline`인 명령은 목록에 이름과 설명으로 서고, 문서가 역할 문서 **뒤에** 이어진다. 둘을 함께 `xhana read`한 것과 같은 글이라(`bake`, 좌석에는 `Served::told`) 제목이 깊어지지 않고, 지문은 문서마다 따로라 명령만 바뀌면 명령만 다시 읽게 한다. **명령 문서는 앱만 갖는다:** `embedded/commands.toml`(`SHIPPED_COMMANDS`, 화면에는 `shipped_commands`). 커맨드 노드는 명령을 고른다: 파일에는 id와 `inline`이 있고, 좌석이 읽는 사본에 명세가 채워진다(`fill_commands`). 그래서 업데이트로 바뀐 명령은 모든 프리셋에 바로 닿는다. 새 명령은 id를 나열한 목록에 저절로 들어가지 않는다(명령은 역할의 권한이다). `all = true`인 목록만 앱의 모든 명령을 고르고, 앱에 없는 id는 조용히 빠진다. 편집기에서 명령 문서는 읽기 전용이다. 어떤 노드를 좌석이 읽는지는 `bake`의 `read`가 알려 준다.
* **모델:** 모델 노드는 `askuser --model`과 새 대화의 선택창에 먼저 보일 모델이고, 연결된 상대 역할의 통신 항목에도 `models`로 실린다(둘 중 누구나 상대를 열 수 있으므로 양쪽에).
* **통신과 지시 사항의 경계:** 통신 슬롯은 대화 상대별 항목 아래에 내 `messageLang`과 `messageFormat`(파일이면 `entry.settings.messageDirectory`, 없으면 `TEMP/xhana.dliteloom/`(macOS·Linux는 `xhana.dliteloom-<사용자>/`)의 경로 포함)을 담는다. 두 값은 노드에 하나씩이며 모든 상대에게 같다. 지시 사항은 생각 언어와 규칙만 담는다.
* **현지화 정책:** 생성 문서는 항상 영어로 굽는다. 사용자가 쓰고 읽는 원문 `text`가 진실이고, `en`이 있으면 그 번역이 구워진다(`Words::baked` 한 곳). `en`은 선택이고, `text` 없이 `en`만 있으면 `FORMAT`. 파서·굽기·저장은 사용자 언어를 모른다: 설정 `language`는 기본 파이프라인 파일을 고를 때만 쓴다. 앱이 정하는 기본 문구는 영어 한 벌이고 Rust 소스에는 사용자 문구가 없다. 블록은 목록 안의 자리로, 연결은 두 끝으로 구별해 id가 없다.
* **플러그인(`plugins.rs`):** 역할이 쓰는 플러그인은 플러그인 노드가 이름으로 적고, 무엇인지는 플러그인 폴더가, 어디에 켜고 보이는지는 핀이 정한다. 좌석은 **노드에 적혀 있고 그 자리에 켜진** 것 가운데 사용자가 확인한 것을 `plugins.<이름>`으로 읽는다. 그 세션 하나에만 놓은 것은 노드에 없어도 읽는다(`Placed { on, given }`). 이름과 설명은 굽는 사본에서 자동으로 실린다(`fill_plugins`). 그래서 같은 역할도 세션마다 다를 수 있고, (키, 놓인 플러그인)마다 한 벌 굽는다. `xhana place-plugin --role`은 그 역할의 노드에도 이름을 더한다(`list_plugin`, 저장본과 좌석이 읽는 것 모두. 저장된 다른 수정은 함께 풀지 않는다). [플러그인 구조](plugin-architecture.md).
* **영어 어긋남(`english.rs`):** 프리셋 파일은 `{text, en}`만 갖고, 앱은 영어마다 그것을 번역한 원문들을 따로 둔다(`Matched`). 저장할 때 기록에 없는 영어는 새 번역이라 지금 원문과 짝지어 넣고, 아무 칸에도 없는 영어는 뺀다. 기록에 있는 영어는 짝지은 원문에만 맞는다: 원문이 바뀐 칸은 몇 번을 다시 저장해도 어긋난 채로 남고, 영어를 새로 쓰거나 원문을 되돌려야 풀린다. 서빙할 때 어긋난 칸의 영어를 뗀 사본을 굽는다(`drop_moved`). 미리보기(`preview`)는 그 노드의 어긋난 칸(설명, 블록 자리)을 `Output.stale`로 함께 돌려주고, 편집기는 그 칸을 위험색 상자로만 그린다. 기록이 없는 프리셋(가져온 사본, 처음 저장)은 지금 상태를 기준으로 삼는다.
* **관계표:** 통과본에서 `wiring.rs`가 만든다(`Wiring`). 역할이 열 수 있는 역할은 자기 자신과 통신 연결로 이어진 역할이다.
* **참고 문서의 경로:** 참고 문서 노드(`docs.<id>`)의 `path`는 사용자의 문서가 있는 곳이다. 굽기가 노드의 블록 뒤에 그 경로를 싣고(`render.rs`), 에이전트가 파일을 직접 연다. 앱은 그 파일을 열거나 있는지 확인하지 않는다. `path`가 없는 노드에는 `ServedPresets::whole`이 앱 데이터의 `docs/<id>.md`를 채우고(`AppData::doc_file`이 빈 파일을 만들고, 있는 파일은 그대로 둔다), 저장할 때 노드의 `.toml`에 적힌다. id마다 하나라 모든 프리셋과 프로젝트가 같이 쓴다.
* **좌석이 읽는 프리셋:** 프리셋이 유일한 진실이고 에이전트는 CLI 표준 출력으로 읽는다(`xhana read [경로...]`, UTF-8 일반 텍스트). CLI는 `XHANA_SESSION`으로 실행 런타임에 인증한다. 그룹 소유자가 좌석에서 프리셋 키와 역할을 찾는다. 그 파일이 없어졌으면 전체 기본 프리셋이, 그것도 없으면 앱의 프리셋이 대신한다(`ServedPresets::standing`). 그래서 병렬 워크스페이스끼리 섞이지 않는다. 한 역할이 읽는 것(`read_by`)은 그 역할로 들어가는 진입점, 그 역할, 그리고 그 둘부터 `attached`를 따라 닿는 노드 전부(각각 한 번)다. 연결·쌓기·고르기가 안 된 것은 경로조차 나가지 않는다. 검사는 저장마다와 좌석을 열 때: 스키마가 맞고 모든 노드가 진단 없이 구워져야 통과다(`passed`). 통과하면 그 자리에서 한 번 구운 결과(문서 텍스트, 역할별 읽기 목록과 그 역할로 들어가는 진입점, 배선)를 `ServedPresets`가 들고, `list`·`read`·`documents`·`wiring`은 그 결과를 돌려준다. 그룹 소유자는 각 좌석에 허용된 문서의 지문과 최초 지시문만 실행 런타임에 제공한다. 실행 런타임은 저장·복원·재연결 시 얻은 지문을 마지막으로 안내한 지문과 비교한다. 계속 읽을 수 있는 문서 중 내용이 바뀐 경로만 다음 일반 프롬프트에서 한 번 `xhana read`로 안내한다. 지문은 변경 감지용이며 실제 읽기 권한은 그룹 소유자가 매번 검사한다. 통과 못 한 저장은 원본만 남고 좌석은 이전 통과본을 계속 읽는다. 왜 막혔는지는 편집기만 보고 에이전트 응답에는 검증 이야기가 없다. 아직 통과본이 없는 프리셋은 원본(없으면 기본 파이프라인)을 한 번 읽어 통과하면 제공한다. 좌석은 통과본이 있어야 열린다(`UNAVAILABLE`). `en`이 없거나 `text`가 그 `en`을 번역한 원문에서 바뀐 문구는 그 자리만 `text`로 구워지고, 저장 응답이 그런 노드를 돌려줘 편집기가 알린다(아래 영어 어긋남).



### 데이터 흐름 및 채널 명세

#### 터미널 · 채팅 · 에이전트 세션

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `modules/terminal → Shell ← local_shell::LocalShell` | 데스크톱 셸 PTY 열기(셸 이름이나 경로, 시작 폴더는 없거나 사라졌으면 홈)·크기 조절·입출력. 셸마다 다른 것(인자·환경으로 거는 프롬프트 마크, 경로 인용)은 `local_shell/src/shells.rs`의 `SHELLS` 표 하나에 있고, 표에 없는 셸은 마크 없이 열린다. 빈 이름은 이 컴퓨터가 고른다: Windows는 `pwsh`, 없으면 `powershell`, 그 밖은 로그인 셸. 그 셸이 없으면 다른 셸로 바꾸지 않고 `shell`로 거절 |
| 6-2 | `modules/terminal → loom_policy` | 탭이 제 셸을 말하지 않으면 `terminal.shell`을 연다 |
| 6-6 | `app → loom_terminal::Console` | 터미널 탭 셸: `terminal_start`(탭의 워크스페이스 폴더, `shell`은 그 탭만의 셸: 없으면 설정, `""`이면 이 컴퓨터가 고른 셸. 앱이 치는 설치·로그인·fetch 명령의 탭은 `""`)·`terminal_frame(tab, revision, wait)`(리더가 가진 리비전 이후 바뀐 화면, `wait`이면 바뀔 때까지 최대 20초 기다림, 앞쪽 동일 행은 `prefix`로 생략(행은 줄 번호 `first + i`로 맞춰, 스크롤로 맨 앞 줄이 밀려도 그대로인 줄은 생략), 그대로면 `null`)·`terminal_input`(다른 기기가 5초 내 입력 중이면 `held`)·`save_workspace_layout`(셸 종료)·`terminal_rest(tab, revision)`(화면이 리더의 리비전 그대로면 다음 셸 출력 시 `terminal-wake` 1회 예약). 탭 ID별 세션 최대 64개(`sessions` 거절), 화면 기록 512행, 쓰기 큐 64건(초과 입력 `busy`). `Frame.shell_prompt`는 셸 마크(OSC 133) 기준 프롬프트 표시 여부 |
| 6-6 | `app → Console::open_link + local_files::terminal_link` | `terminal_link`: 현재 화면에 링크로 보이는 대상만 로컬 UTF-8 소스 미리보기(최대 2 MiB) 또는 HTTP(S) 브라우저 열기 |
| 6-6 | `app → local_shell::login_environment → 프로세스 환경` | macOS·Linux: 앱이 시작할 때 로그인 셸의 환경 변수를 전부(셸 자신의 `PWD`·`SHLVL` 등 제외) 프로세스에 넣어, 앱과 앱이 띄우는 프로그램(어댑터·git·플러그인)이 터미널에서와 같은 환경을 받음. 셸이 앱 자신을 `--print-environment`로 띄워 표식 사이에 출력한 것을 읽음. 대화형 로그인 셸이 10초 안에 답하지 않거나 그냥 끝나면 비대화형 로그인 셸, 그것도 안 되면 기존 환경 |
| 6-6 | `app/host → local_shell::path_at_start·path_now → AcpRuntime::set_path` | 에이전트를 찾고 실행하는 `PATH`. 시작할 때는 앱의 `PATH` 뒤에 흔한 설치 폴더(macOS·Linux: `/opt/homebrew/bin`·`/usr/local/bin`·`~/.local/bin`)를 붙이고, `agent_refresh_options`(설치가 끝난 뒤 포함)와 `agent_catalog_refresh`에서 새 터미널이 받는 값(Windows 레지스트리, 그 밖은 로그인 셸)을 앞에 합친다. 읽지 못하면 알던 값을 그대로 쓴다 |
| 6-6 | `app → local_shell::quote_paths` | `terminal_drop_text`: 드롭 경로를 그 탭의 셸 규칙으로 인용(PowerShell은 필요 시 큰따옴표, `$`·백틱 포함 시 작은따옴표 / bash·zsh·fish는 작은따옴표 / cmd는 큰따옴표). 공백 구분·끝 공백, 제어 문자·비 UTF-8 제외. 채팅은 커서 삽입, 터미널은 단일 Paste |

#### 에이전트 세션 (ACP)

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `modules/agent_session → AgentRuntime ← acp_runtime::AcpRuntime` | 앱 주입. 키로 어댑터 시작(내장·카탈로그 정의에 로컬 실행 설정 적용), 세션 열기·재개·프롬프트·취소·설정·권한 회신. 업데이트는 모듈의 `AgentSink`로 |
| 6-2 | `agent_session → loom_policy::Store::permission_mode` | 세션을 열 때 에이전트가 알린 모드에 GUI에서 저장한 기본값을 적용한다. 프리셋과 세션이 명시한 값이 우선하며 기본값은 세션 기록에 복사하지 않는다. 앱 내부 역할은 자체 권한 모드를 선택한다 |
| 6-6 | `acp_settings → Store::edit_acp + AcpRuntime::configure` | `acp.json`을 바꾸는 한 길: 켬·끔과 여는 모드(`agent_set`), 더하기·지우기(`agent_add`·`agent_remove`), 데스크톱의 실행 스위치(`set_launch_switch`). 바뀐 항목만 적고 앱의 기본 명령은 풀어 쓰지 않는다. 파일을 밖에서 바꾸면 다시 읽기 전까지 저장하지 않는다(`RELOAD`). 실행 스위치는 어댑터 표의 `switches` 한 칸이고, 실행 명령이 그 에이전트의 것으로 시작할 때만 보인다. `agent_registry.launch_switches`는 실제 실행 인자에서 상태를 읽는다. Antigravity는 기본적으로 `agy acp --dangerously-skip-permissions`로 실행해 도구 요청을 자동 승인하고, 세션은 `auto` 모드로 연다. 둘은 서로 독립이고 다음 프로세스·다음 세션부터 적용한다 |
| 6-6 | `app → loom_agent_session::Sessions` | `agent_start`(탭의 워크스페이스 폴더, 없으면 홈; `settings`는 옵션 id 또는 종류; `seat`는 프리셋·역할·그룹 → 그룹 안 무작위 영단어 주소, 그 역할이 읽을 통과본이 없으면 `UNAVAILABLE`. 에이전트에게 가는 글(첫 요청 앞머리: 읽기 명령·역할·주소, 편지 머리말: `Origin` 종류 낱말)은 `agent_group`의 최초 지시문과 `agent_session`의 편지로 구성한다)·`agent_open_history`(기록만 열람)·`agent_prepare`(입력 시 연결 준비)·`agent_resume`(명시적 재연결)·`agent_prompt`(텍스트 + 파일 경로)·`agent_cancel`·`agent_permission`·`agent_answer`(질문지 답 → 그 좌석에 `Origin::Answer` 편지)·`agent_set_config`·`agent_forget_choice`·`agent_chat`(커서 델타·확정 턴 페이지·진행 중 항목 갱신·변경된 `Status`)·`agent_activities`(지금 세션이 도는 탭들의 `Activity`)·`save_workspace_layout`(세션 정리). `agent_follow`·`agent_unfollow`(조회 권한, 연결당 최대 32개 탭). `agent-chat-changed`는 해당 탭을 구독한 연결에 직전 스냅샷에서의 델타(`Sessions::step`)와 함께, `agent-activity-changed`는 활동 상태 전환 시 조회 권한이 있는 연결에 전달 |
| 6-2 | `agent_session → loom_policy::AGENT_IDLE_TIMEOUT` | 요청 큐가 비고 유휴 시간이 5분 지나면 ACP 연결을 해제한다. 입력 준비·설정 변경·사용자 전송·동료 편지·예약 재시도는 같은 세션에서 연결을 준비한다. |
| 6-1 | `acp_runtime → 어댑터 프로세스 환경` | `connect(key, caller, home, sink)`는 실행 호스트에서 어댑터를 직접 시작한다. `launch_env`는 좌석마다 `XHANA_SESSION`·`XHANA_HOST`(`127.0.0.1:포트`)를 넣고, 사이드카 폴더가 있으면 `XHANA_BIN`과 `PATH` 맨 앞에 그 경로를 설정한다. 호스트 주소와 폴더는 `set_xhana`로 주입한다. `home`은 어댑터의 `accounts.folder`(Claude `CLAUDE_CONFIG_DIR`, Codex `CODEX_HOME`)로 전달하고 계정을 지원하지 않으면 `Missing`을 반환한다. 연결과 푸시된 사용량은 에이전트와 계정 폴더로(`link_key`), ACP로 알릴 사용량이 있었는지는 에이전트로 구분한다. `launch(key)`는 어댑터를 시작하는 명령(`acp.json` 반영)을 같은 `PATH`로 찾아 ACP 밖의 조회(`agent_quota`의 `agy /usage`)에 내준다. |
| 6-6 | `app → acp_runtime::CommandRules` | 에이전트가 자기 명령 규칙을 두는 파일은 어댑터 표의 `rules` 한 칸(지금은 Antigravity의 `~/.gemini/antigravity-cli/settings.json`, `agy acp`도 읽음). 터미널 샌드박스(Antigravity `auto` 모드)가 루프백을 막아 `xhana`마다 승인을 묻기 때문에, `agent_registry`가 설치된 에이전트마다 `xhana_rule`(파일·규칙·이미 있는지)을 싣고, `agent_allow_xhana`는 사용자가 허용했을 때만 `XHANA_RULE`(명령 하나짜리 `xhana` 줄만, `;`·`&`·`|`·`<`·`>`·`$`·`(`·`)`·백틱·줄바꿈 없음)을 넣는다. 다른 키는 그대로, 이미 있으면 쓰지 않음, 임시 파일 후 교체. 일반 JSON이 아닌 파일(주석 등)은 건드리지 않음(`FORMAT`). 화면은 실행마다 한 번 묻고, "허용 안 함"은 `agents.xhanaRule`(에이전트별 `declined`)에 남아 다시 묻지 않으며, 설정의 에이전트 권한 줄에서 언제든 넣을 수 있다 |
| 6-6 | `app → Sessions::set_reset_lookup ← loom_quota::Meter::exhausted_until` | `xhana resume`의 깨울 시각: 좌석 계정의 사용량을 새로 읽어 다 쓴 창 중 가장 늦은 해제 시각 |
| 6-6 | `app → Sessions::switch_account · add_account · remove_account · account_env` | 앱은 잇기만 한다. `agent_switch_account {tab, account}`(화면)은 `switch_account`로, `account_add`·`account_remove`는 그대로 넘기고, `terminal_start`의 `account`는 `account_env`가 준 환경으로 셸을 연다(어댑터 표의 로그인 명령을 거기서 친다). 판단은 모두 `agent_session` |
| 6-1 | `agent_session → GroupSeats ← agent_group::Groups` | `Sessions::set_groups`로 주입한다. 그룹 소유 런타임이 좌석 배정과 해제, 주소와 역할, 최초 지시문, 읽을 수 있는 문서와 질문의 모델 선택지를 결정한다. `agent_session/src/subscription.rs`는 논리 탭을 실행 세션에 연결한다. 실행 런타임은 질문과 권한 요청을 보관하고 상태·대기열 길이·대기 요청의 변경을 그룹에 알린다. 채팅 본문은 구독자가 커서로 조회한다. `xhana` 연결은 인증 시점의 탭과 실행 식별값에 묶인다. 답장 대기는 소유 런타임당 256건, 답장 채널은 1건이다. 같은 쌍에 전송 중이거나 대기 한도에 도달하면 `BUSY`로 거절한다. 전달 성공과 수신 확인 유실(`UNCONFIRMED`)은 왕복 한도에 반영한다. 전송 전 거절은 횟수를 소모하지 않는다. 전달이 확인된 뒤 좌석 해제나 연결 종료로 답장 대기가 끝나면 `WAIT_INTERRUPTED`를 반환한다. 런타임 간 전달은 30초, 그룹 경유 요청은 전달을 포함해 60초, CLI 응답 대기는 90초다. `--wait`는 전달 후 답장을 기다릴 초(최대 86,400)로 그룹과 CLI 제한에 더한다 |
| — | `agent_session/src/target.rs` | ACP 도구 호출을 `ToolTarget`으로: 제목의 `xhana read <id>...`의 id가 전부 좌석 역할의 문서면 그 목록으로 `Doc`(카드는 앞 3개와 `외 N`), 아니면 메시지 폴더(프리셋의 것, 기본 폴더)·워크스페이스와 리터럴 prefix 매칭 |
| 6-6 | `app/host/src/xhana.rs → agent_session` | `xhana` 명령(§`features.md` 3.8): `Principal::Agent`(루프백 + 세션 자격 정보, `Sessions::caller`)만. 명령 하나 = 모듈 호출 하나(`read_doc`·`peers`·`request`·`respond`·`peek`·`resume_later`·`relay`·`open_seat`·`compact`·`close_seat`·`ask_user`, `notify`는 `Notices::post`), 인자는 `XHANA` 표의 키 그대로(표와 구조체의 일치는 테스트) |
| 6-1 | `agent_group → SeatPresets ← skill_bake::ServedPresets` | `Groups::open`에 주입한다. 배정 시 `list`로 역할을 확인하고 그룹의 프리셋·역할·탭으로 `documents`와 `read`를 조회한다. `xhana read`는 하나 이상의 문서 경로를 받아 차례로 읽는다. 배선은 마지막으로 검사를 통과한 저장본을 따른다 |
| 6-6 | `skill_bake::ServedPresets(changed) → Sessions::reread` | 새 통과본의 키를 받아 그 프리셋을 사용하는 좌석의 문서 정보를 갱신한다. 실행 중인 세션은 도구 매칭 목록을 비우고 다음 일반 요청에 필요한 변경만 `head::UPDATED` 한 줄로 안내한다. 이 알림을 위해 에이전트를 깨우지 않는다 |
| 6-1 | `modules/agent_session → TabPlaces ← loom_workspace::Places` | 앱 주입(`set_places`). `open_seat`이 그룹의 워커 탭을 받고 원격 실행 측은 `execution`으로 지정한 워크스페이스에 독립 탭을 연다.  `close_seat`이 탭을 뺀다(worktree는 남김). 한도 시 새 창으로 이어 가는 세션은 `new_tab`으로 같은 워크스페이스에 새 에이전트 탭을 받는다(사이드바 +와 같이 맨 뒤). 저장은 앱이 넘긴 `change_workspaces`(`Revision::change` → `workspaces-changed`) |
| 6-1 | `modules/agent_session → BranchWorktrees ← loom_git::Workbench` | 앱 주입(`set_worktrees`). `--branch`면 `open_seat`이 탭을 놓은 뒤 그 폴더의 브랜치 worktree를 받는다: 체크아웃된 worktree가 있으면 그 폴더, 없으면 메인 worktree 옆 `<저장소>.worktrees/<브랜치, / → ->`에 추가(로컬이나 원격에 브랜치가 있으면 그 브랜치, 없으면 HEAD에서 새 브랜치). 폴더 없는 워크스페이스는 `NO_REPO`, git 실행 불가 `NO_GIT`, 거절은 `GIT` + git 원문. worktree나 세션 시작이 실패하면 `open_seat` 한 곳에서 탭을 되돌린다 |
| 6-6 | `UI → user_activity → UserActivity::record` | 조회 권한 이상인 직접 연결에만 입력 사실을 보낸다. 호스트는 비활성에서 활성으로 돌아올 때 quota의 대기를 깨운다. |
| 6-2 | `user_activity → loom_policy::USER_ACTIVE_WINDOW` | 마지막 입력의 유효 시간 |
| 6-2 | `app/src/autostart.rs → loom_policy(app.autostart)` | 설정이 바뀔 때만 시작프로그램 등록을 바꾼다(`autostart.json`). 시스템 목록에서 끈 것은 되돌리지 않는다 |
| 6-6 | `app → Sessions(hear) → loom_notice::Notices::hear` | `SessionFact`(소유 `agent_session`)를 notice에 잇고, 올라간 알림의 시각을 기다린다(`Core::wait_notice`). 알림으로 바꾸고 보낼지 정하는 일은 notice와 policy의 것이다(`modules/notice`, `loom_policy::admits`). `TurnDone { role_notify }`의 `role_notify` = 좌석 역할이 배선의 `notify`에 있는지(좌석 없으면 없음). `WaitingOnUser`(권한 요청으로 상태가 `awaiting_permission`이 될 때, 또는 기다리는 질문지가 없다가 생길 때 한 번)는 `Config.attention`(데스크톱이 주입: 창의 `request_user_attention`, 창을 올리거나 포커스를 옮기지 않음)에도 잇는다 |
| 6-6 | `app → Notices::new ← UserActivity::active` | 판정 때 읽을 사용자 활성 여부. 앱은 잇기만 한다 |
| 4-6 | `notice`·`agent_session → core/scheduler` | 앱이 만든 `Scheduler` 하나를 `Notices::new`·`Sessions::new`에 주입한다. 알림이 갈 시각, 재개(`schedule_retry`)할 시각의 허가 |
| 6-6 | `app → Sessions + AcpRuntime + AppData + local_files` | `agent_registry`: `Sessions::providers`(계약 `Provider`) 그대로와 마지막 옵션, 에이전트별 규칙 파일(`rules`), 마지막 선택(`last_used`)을 묶어 답할 뿐. `agent_catalog`·`agent_catalog_refresh`(`app/host/src/agent_catalog.rs`): `acp_registry::Registry`가 읽은 ACP 레지스트리에서 추가할 수 있는 것과 아이콘만 `agent-catalog.json`에 남기고, 쓰는 자리에서 읽는다. 더한 것은 `acp.json`의 빈 항목이라 새로고침이 그 실행 명령(버전)도 고친다. `agent_try_model → Sessions::try_model`: 직접 친 모델은 물어보기용 세션에서 에이전트가 받아 줄 때만 목록에 남는다 |
| 6-6 | `app → loom_policy::Store::load_acp → AcpRuntime::configure` | 데스크톱 `show_acp_defaults`는 내장 어댑터로 참고용 `acp.default.json`을 생성한다. `edit_acp`는 사용자 파일 `acp.json`을 열고 두 파일은 `acp.schema.json`을 공유한다. 파일이 없으면 `ACP_TEMPLATE`(Antigravity·Claude·Codex의 빈 항목)이다. 시작·`reload_acp` 때 `agents`의 키별로 내장 정의, 없으면 레지스트리 정의에 사용자 값을 적용한다. `enabled: false`는 나머지를 둔 채 끈다. `name`은 표시 이름, `command`는 실행 파일, `args`는 순서가 있는 전체 인자 배열, `mode`는 세션을 여는 모드(`""`이면 에이전트가 스스로 여는 모드)다. 생략한 필드는 앱의 것을 따르고 `args: []`는 인자를 비운다. `env`는 변수 이름별로 합친다. 앱도 레지스트리도 모르는데 `command`가 없는 것은 설치되지 않은 에이전트로 보이고 나머지는 그대로 돈다. 실행 설정은 내부 리뷰를 포함해 다음 연결부터 적용된다. 검증에 실패하면 마지막 정상 정의를 유지한다 |
| 6-6 | `Sessions::watch_agents → agent-registry-changed` | 앱이 잇기만 한다. 설정이 어떤 에이전트의 켜짐·업데이트한 때를 바꿀 때만 `agent_session`이 알리고, 앱이 그대로 발행 |
| 6-6 | `app → local_files::save_attachment` | `agent_attach`: 기기에서 고른 파일을 프로젝트 `.dliteloom/attachments`에 저장하고 경로 반환(프롬프트의 파일 블록) |
| 6-6 | `app → Sessions::mentions + local_files::terminal_link` | `agent_link`: 세션 대화에 나온 링크·경로만 웹 브라우저로 열거나 소스 미리보기(최대 2 MiB) |

#### xhana 배선

설계 방향:
* **점진적 문서 공개가 핵심이다.** AI의 컨텍스트를 아끼는 것이 이 앱의 존재 이유다. 스킬 베이크가 노드로 라우팅한 문서로 CLI 명령을 공개하고, 필요한 정보는 필요한 에이전트만 받는다.
* **주입은 아주 작다.** 좌석 주소는 짧은 영단어다. 이모지는 UI에서만 표시한다. 시스템이 에이전트에게 넣는 글은 진입 머리말과 편지 머리말뿐이다. 진입점과 역할 문서를 최초 지시문에 포함하고 나머지는 필요할 때 `xhana read`로 읽는다.
* **CLI 명령은 원소다.** "AI가 복잡하게 할 일을 한 줄로 처리해 준다." 수직 계층이 없다: 워커든 오케스트레이터든 자기에게 공개된 스킬의 명령을 쓸 뿐이다.
* **앱은 명령에 연결된 기능을 부르고, 보여주거나 예약한다.** 과설계가 필요 없고 있을 수도 없는 구조다. CLI에 더할 것은 질문·알림·브랜치 좌석으로 끝이다.
* **미출시 앱이다.** 마이그레이션·호환 코드를 넣지 않는다.

방향마다 타입 하나, 경로 하나다. 공통 배선은 한 번 만들고 모두가 지나며, 새 기능은 타입에 변형 하나·표에 행 하나로 얹는다.

| 방향 | 유일한 타입 | 유일한 경로 | 새 기능이 더하는 것 |
| --- | --- | --- | --- |
| 에이전트 → 시스템 | `XhanaVerb`(명령 표 `XHANA`, 거절 표 `XHANA_ERRORS`, `core/contract`) | CLI 공통 파서 → 호스트 호출 → `app/host/src/xhana.rs`의 갈래 하나 → `Sessions` 메서드 하나 | 표에 행 하나, 갈래에 한 줄, 인자 구조체 하나(일치 테스트 `every_command_in_the_table_reads_into_its_arguments`에 한 줄) |
| 시스템 → 에이전트(글) | `Origin`(`agent_session/src/entry.rs`) | `Groups::brief`(진입 머리말) + `Inner::updated`(바뀐 문서 한 줄) + `Inner::frame`(편지 머리말), `agent_session/src/lib.rs` | `Origin` 변형 하나와 `kind`·`from`·`label`에 한 줄씩 |
| 시스템 → 사용자 · 다른 모듈 | `SessionFact`(`core/contract`, 소유 `agent_session`) | `Sessions::new`의 `hear(tab, fact)` → app이 `Notices::hear`에 잇는다(위 6-6) | 변형 하나, 내보내는 곳 한 곳, `Notices::hear`의 match 한 줄 |
| 누구든 → 사용자(알림) | `NoticeKind`·`NoticeGrade`(`core/contract`, 소유 `notice`) | `Notices::post`/`hear` → `pending` → `core/scheduler` → `loom_policy::admits` → Web Push | 종류 하나면 `NoticeKind` 변형, `admits`의 토글 한 줄, `public/sw.js`의 문구 한 줄 |
| 좌석 자리·폴더·문서(동기 질의) | 계약 `TabPlaces`(구현 `loom_workspace::Places`), `BranchWorktrees`(구현 `loom_git::Workbench`), `GroupSeats`(구현 `loom_agent_group::Groups`) | `Sessions::set_places`·`set_worktrees`·`set_groups`으로 한 번 주입(6-1) | 메서드 하나 |
| 시스템 → 에이전트(설정) | ACP 세션 설정(`mode` 등, policy) | 세션이 열릴 때 `agent_session` | — |
| 사용자 → 에이전트 | 프롬프트, 질문지 답, 권한 답 | UI 명령 → `agent_session` | — |

규칙:
* **갈래 하나 = 모듈 호출 하나.** `xhana.rs`·`commands.rs`의 갈래는 인자를 타입으로 읽고, 모듈 메서드 하나를 부르고, 답을 그대로 돌려준다. 여러 모듈을 차례로 부르거나, 실패하면 되돌리거나, 조건으로 고르는 일은 모듈의 것이다(5-2).
* **에이전트에게 가는 글.** `agent_group`이 진입 머리말(`BRIEF`, 좌석의 `{role}`·`{address}`만 채움)을 만들고 `agent_session`이 바뀐 문서 한 줄(`UPDATED`)과 편지 머리말(한 줄 `[xhana <kind>] <label>: <from>`; 주소는 진입 머리말에서 한 번만)을 만든다. 진입 머리말 문장과 `xhana` 거절 문구는 `core/contract/brief-and-refusals.toml` 파일 하나에 있고, `build.rs`가 상수(`BRIEF`·`XHANA_ERRORS`·`XHANA_UNLISTED`)로 굽는다(런타임 비용 없음, 잘못 고치면 빌드가 실패). 나머지 머리말 낱말은 `loom_contract::head`에 한 벌만 있다. 프리셋 문서 본문은 코드가 읽지 않으므로, 기본 프리셋이 머리말을 인용한다면 맞추는 것은 프리셋의 몫이다. `peek`의 출처 표시(`<kind> from <from>`)와 UI 배지도 같은 종류 낱말(`Origin`의 직렬화 `kind`)을 쓴다.
* **사실과 변경 신호는 다르다.** `wake(tab)`은 "다시 읽어라"(33 ms마다 올 수 있는 고빈도 신호), `SessionFact`는 "이 일이 있었다"(저빈도, 6-8)다. 둘을 섞지 않는다.
* **해석은 듣는 쪽이 한다.** `agent_session`은 사실만 내보내고, 알림으로 무엇을 언제 보낼지는 notice가, 보내도 되는지는 policy가 정한다. 시스템 알림 페이로드는 코드만 싣는다(도구 제목·질문 문구는 잠금 화면에 싣지 않는다). 에이전트가 `xhana notify`로 쓴 글만 그대로 싣는다.
* **동기로 답이 필요한 것은 계약, 일어난 일은 사실.** 좌석 탭이 생겨야 세션을 열 수 있으므로 자리는 계약으로 묻고, 실패하면 `open_seat` 안에서 되돌린다. 몰라도 진행되는 것만 사실로 보낸다.
* **사람이 결정할 일은 사람 쪽으로만 간다.** 권한 요청과 질문지는 세션 상태(UI)와 `WaitingOnUser`(알림·창 주의)로만 나가고, 편지로 에이전트에게 보내지 않는다. 워커 좌석의 것은 그룹 루트의 `Status.workers`에도 실려 루트 화면에서 바로 답한다(루트 에이전트에게는 가지 않음). 루트에게 가는 중단 보고(`[xhana notice]`)는 오류·종료만 알리며, 루트는 대기 상태를 `peers`·`peek`로 본다.
* **앱에 도착한 권한 요청은 사용자가 승인한다.** 에이전트가 다른 에이전트의 권한 요청에 답하는 명령은 없다. 에이전트 자체의 세션 모드, 자동 승인 실행 인자, 사용자가 허용한 명령 규칙(`agent_allow_xhana`)에 따라 에이전트가 요청을 생략할 수 있다.

#### 원격 접근 · 푸시 알림

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `modules/remote_access → RemoteExposure ← tailscale::Tailscale` | `tailscale status --json`(Running·DNSName·CertDomains)과 `serve status --json`으로 443 확인: 비었으면 `serve --bg --https=443 http://127.0.0.1:PORT`, 본인 설정이면 유지, 타 대상·포그라운드 serve면 `Taken`, Funnel이면 `Public`으로 미변경. 철회는 Tailscale이 꺼져 있어도 serve 설정에서 본인 설정(`127.0.0.1:PORT` 프록시)을 찾아 `serve --https=443 off`(백그라운드 serve는 재시작·재부팅 후에도 되살아남). 철회 실패는 `WITHDRAW`로 알림. 원격 접근 창을 열 때(`remote_check`)는 읽기만 해서 사라졌으면 `Gone`(다시 켜야 복구, 보는 것만으로 되살리지 않음), 읽기만 실패하면 주소 유지. 켜 둔 채 주소가 없고 도구가 아직 안 떴으면(`Stopped`·`Failed`, 컴퓨터를 켠 직후 등) 2초부터 두 배씩 최대 60초 간격으로 다시 노출(`Remote::restore`, `app/host`의 `keep_exposed`)하고, 사용자만 풀 수 있는 것은 기다리지 않음. tailscaled에 닿지 못하면(`failed to connect to local tailscale…`) `Stopped`. 기기마다 마지막으로 들어온 길(Private·Easy)을 기록해 설정 목록 아이콘으로 보임. 호스트명은 소문자·끝 점 없음으로 한 번만 정규화해 넘김(소비자는 그대로 비교). PATH에 CLI가 없으면 설치 경로(Windows `Program Files`, macOS 앱 번들·Homebrew)에서 찾고, 직접 실행 안내에도 그 경로를 보임. macOS 앱의 실행 파일은 창과 CLI가 하나라 늘 `TAILSCALE_BE_CLI=1`로 부름(없으면 오류 문장을 쓰고 0으로 끝남). 실패에는 인자·종료 상태·출력을 담고 tailnet 이름은 뺌. Windows 콘솔 창 숨김 |
| 6-6 | `app/host → rtc_host::Negotiations + agent_session::Sessions + loom_remote::Remote` | 로컬 데스크톱은 `runtime_targets`로 연결이 필요한 런타임만 조회하고 `runtime_offer`·`runtime_finish`로 연결한다. `runtime_answer`는 Easy Connect에서 인증된 관리 기기와 해당 공개 키를 확인한다. 연결은 Rust 호스트가 소유한다. 실행 쪽은 기기 승인 취소·권한 강등·만료·Easy Connect 비활성화 시 연결을 끝내고, 그룹 쪽은 마지막 사용 그룹과 저장 좌석이 사라지면 해제한다. 런타임 연결별로 송신 큐·응답 대기·동시 그룹 호출은 각각 32건까지 허용한다. 포화 시 새 호출은 `BUSY`로 거절하고 응답이나 알림을 큐에 넣을 수 없으면 연결을 종료한다. 추가 상태가 없는 채팅 조회 알림만 좌석 바인딩별로 큐에서 하나로 합친다. |
| 6-1 | `agent_session → Link ← rtc_host::Channel` | `serve_runtime`이 양방향 메시지를 처리한다. 연결당 송신 큐, 응답 대기, 수신 작업 각각 32개로 제한한다. 대기가 가득 차면 `BUSY`, 전달할 수 없는 알림이나 수신 과부하는 연결 종료 후 재구독한다. |
| 6-6 | `app/host → nostr_signal + loom_remote + rtc_host + web_host` | Easy Connect 배선(`app/host/src/easy.rs`): 서명·암호화 검증 → 오퍼 해석 → `Remote::admit` → WebRTC 답 생성·서명 전송 → DataChannel을 `Host::serve(link, 발신 키)`에 연결. 거절 시 코드만 회신. 토글·복원·종료 시 재동기화 |
| 6-6 | `app/host → web_host::Host + loom_remote::Remote` | 호스트 명령 표면(`loom_host::access` 권한 표 + `commands::run`). `web_host`가 권한 선검사(`DENIED`·`UNKNOWN`·`BUSY`) 후 실행. 이벤트는 권한 범위 내 연결에만 전송(`settings-changed`·`terminal-wake`: 조회 권한, `remote-changed`: 로컬 전용) |
| 6-6 | `app/host → loom_remote::Remote` | 공개(`pair_claim`·`pair_collect`), 로컬 전용(`remote_status`·`remote_enable`·`remote_disable`·`remote_code`·`remote_requests`·`remote_approve`·`remote_deny`·`remote_devices`·`remote_set_scope`·`remote_revoke`), 등록 기기 자신(조회 권한: `remote_device` 자기 정보, `remote_leave` 자기 해제, 해제는 `remote_revoke`와 같은 한 경로). 비활성 시 전체 기기, 철회 시 해당 기기 즉시 단절(`4001`). 권한 변경 시 재로그인 유도(`4008`). 기동 시 저장된 활성 상태 복원 |
| 6-1 | `modules/remote_access`·`modules/notice`·`modules/known_desktops → KeyStore ← os_keystore::OsKeystore` | 키마다 한 곳에만 산다. 어디인지는 실행에서 키를 처음 쓸 때 한 번, 키 폴더의 `.store` 표시와 운영체제 저장소의 답으로 정하고 그 전엔 아무것도 건드리지 않는다(보호 수준도 그때까지 없음). `os`면 운영체제 저장소(Windows 자격 증명 관리자·macOS 키체인·Linux Secret Service, `keyring` 한 줄, 서비스 이름 `xhana.dlightloom`)이고, 답하지 못하면 오류(`KEY_STORE`)다. `file`이거나 표시가 없으면 저장소에 묻고, 있다고 답하면 `keys/`의 키 파일을 저장소로 복사 → `os` 표시 → 파일 삭제, 아니면 앱 데이터 `keys/<이름>` 파일(쓸 때마다 폴더 0700·파일 0600, 처음이면 `file` 표시). 키는 파일에서 저장소로만 옮겨 가고 되돌아오지 않는다. 한 번 읽은 키는 메모리에 둔다 |
| 6-1 | `modules/notice → PushTransport ← web_push::WebPush` | RFC 8291(`aes128gcm` 단일 레코드) + RFC 8292 VAPID(`ES256`, 12시간, `sub`=`loom_host::OFFICIAL_SITE`), `aws-lc-rs` 사용. SSRF 차단: `https`·기본 포트·userinfo 없음·IP 리터럴 금지·FCM/Apple/Mozilla/Windows 푸시 도메인만 허용, DNS 해석 IP가 모두 공인 IP일 때 해당 IP로 직접 접속(TLS는 호스트명 검증), 프록시·리다이렉트 금지, 접속 5초·전체 15초, 응답 본문 미읽기 |
| 6-1 | `modules/user_report → ReportRelay ← report_relay::SiteRelay` | `loom_host::OFFICIAL_SITE`의 `report`로 multipart POST 한 번: 글·버전·기기 정보는 `payload`(JSON), 이미지는 `image<N>`. 프록시·리다이렉트 금지, 접속 10초·전체 60초. 2xx 전달, 429 제한, 그 밖의 4xx 거절 |
| 6-6 | `app/host → loom_user_report::Reports` | `report_send`(조회 권한, 등록 기기와 데스크톱 모두). 화면은 확장 응답 대기(`extended`)로 부른다 |
| 6-6 | `app/host → loom_notice::Notices + loom_remote::Remote` | 모두 조회 권한. 구독: `notice_key`(구독할 때만, 처음이면 VAPID 키를 만듦)·`notice_subscribed {endpoint}`(키를 건드리지 않음)·`notice_subscribe`·`notice_unsubscribe`·`notice_test`(호출 기기 구독만, 데스크톱은 전체). 기다리는 알림: `notice_pending`·`notice_schedule {kind, at_s}`(사용자 요청, 지금은 `quota_reset`만)·`notice_cancel {id}`, 답은 바뀐 목록이고 올린 것은 `Core::notify`가 기다린다. 기기 철회 시 구독 즉시 삭제, 시험 전송 전 만료 기기 구독 정리 |

#### 워크스페이스 · 쿼터 · 설정 · Git

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-6 | `app → AppData + local_files + loom_workspace::Layout` | `workspace_layout`·`save_workspace_layout`·`host_folders`·`file_preview`·`workspace_pick_folder`. 탭 제거 시 호스트가 저장된 배치와 제거 목록을 대조하고, 세션 삭제는 그룹 전체에 5초 이내로 ACP 삭제를 확인한 뒤 로컬 기록과 플러그인 값을 정리한다. 화면은 저장이 확인되면 탭과 초안을 해제한다. `workspaces.json` 읽기·저장 전 정규화(잘못된·중복 ID, 상대 경로, 한도 초과, 유실된 선택 제거, 비면 기본 배치) |
| 6-1 | `modules/plugins → FileWatch ← file_watch::NativeWatch` | 구독 중인 데이터 파일당 상위 폴더 감시 공유, 변경 신호 한 칸에 125ms 동안 병합. 설치 폴더 전체의 감시 하나가 플러그인이 생기고 바뀌고 사라지는 것을 듣는다 |
| 6-1 | `modules/plugins → ScriptLaunch ← script_process::ScriptProcess` | 명령 한 줄을 셸로 창 없이 실행. Windows는 작업 개체, Unix는 프로세스 그룹으로 하위 프로세스까지 종료 |
| 6-6 | `app → AppData + loom_plugins + web_host` | 플러그인 목록·화면·데이터 구독과 저장. 명령과 이벤트는 [플러그인 구조](plugin-architecture.md) 3절 |
| 6-6 | `app → loom_plugins::Scripts ← workspace::Pins · agent_session` (`app/host/src/plugins.rs`) | 핀, 탭, 세션의 역할, 열린 화면이 바뀌면 스크립트가 돌 조건을 다시 계산하라고 알린다(`soon`). 상태는 `Scripts`가 `World`로 직접 읽는다 |
| 6-1 | `agent_session → PluginDesk ← app ← loom_plugins::Scripts` | `xhana request plugins.<이름>`을 `call` 실행이나 `receive` 대기열로. 스크립트의 요청과 응답도 좌석과 같은 `Sessions::request`·`respond`로 온다(`Party::Plugin`) |
| 6-1 | `modules/code_nav → CodeSyntax ← loom_tree_sitter::Languages` | 파일의 태그·import 원문·지역 정의·`index_names`·언어 계열. 하이라이트와 같은 `Arc<Languages>`를 앱이 넘긴다 |
| 6-1 | `modules/code_nav → SourceFiles ← local_files::SourceTree` | 검색과 같은 걷기(무시 파일, `.git` 제외, 10만 개까지)와 텍스트 읽기(2 MiB, 바이너리 제외) |
| 6-1 | `modules/code_nav → FileWatch ← file_watch::NativeWatch` | 인덱스한 트리의 하위 트리 감시. 들은 경로는 다음 질문 때 반영 |
| 6-6 | `app → loom_code_nav::CodeNav` | `code_definition`·`code_references`·`code_implementations`(Manage, JSON)와 `xhana code`(`agent_code`, 에이전트가 읽는 텍스트, 루트는 `xhana`를 실행한 폴더) |
| 6-6 | `app → loom_tree_sitter::Languages` | `syntax_spans`(View). 어댑터 폴더(`language.toml`·쿼리)는 시작할 때 목록만 읽고, 처음 요청한 언어의 정적 링크 문법과 쿼리를 한 번 초기화해 모두가 같이 쓴다. 파서는 부르는 쪽마다 따로 꺼내 쓰므로(놀고 있는 것 8개까지 보관) 긴 파싱이 다른 요청을 막지 않는다. 응답은 줄마다 `[시작, 끝, 종류]`를 평평하게 늘어놓은 수 배열(UTF-16, 종류는 `SYNTAX_KINDS`의 자리). 같은 노드에는 뒤 패턴이 앞을 덮되 색 없는 패턴은 색을 지우지 않는다. 2 MiB 초과는 null. 한 번에 여러 물음(최대 32)을 받아 물음마다 답한다. 앱은 번들의 `languages/`를 넘긴다 |
| 6-6 | `app → local_files::write_text · edit_lines` | `fs_write`(읽은 revision과 다르면 `CHANGED`), `fs_edit_lines`(그 자리에 diff가 본 줄이 그대로 있을 때만, 아니면 `CHANGED`). 둘 다 안 바뀐 줄을 맞춰 파일의 줄바꿈과 BOM을 되살려 쓴다 |
| 6-6 | `app → AppData + local_files + loom_bookmarks::Bookmarks` | `bookmarks`·`save_bookmarks`. `bookmarks.json` 읽기·저장 전 정규화, 리비전 불일치 시 거절, 저장 후 `bookmarks-changed` |
| 6-6 | `app → AppData + local_files + loom_command_history::normalized` | `command_history`·`save_command_history`(둘 다 Manage). 북마크와 같은 배선: 저장 전 정규화, 리비전 불일치 시 거절, 저장 후 `command-history-changed` |
| 6-1 | `modules/quota → QuotaSource ← app::QuotaWire(acp_runtime + agent_quota::reader)` | 읽는 대상은 마지막 연결에서 ACP `quota` 지원을 알린 에이전트(`agent_session`이 저장)와 `agent_quota`의 `READERS` 표에 있는 에이전트다(`Core::metered`). 계정마다 ACP `quota/status` 먼저, 안 되면 표에 있는 것만 CLI 파일: Claude Code(macOS는 키체인, 그 밖이나 키체인에 없으면 계정 폴더 또는 기본 폴더의 `.credentials.json` → OAuth usage), Codex(같은 폴더의 최근 세션 로그 끝에서 역순으로 `rate_limits` 탐색, 모든 창 경과 시 `auth.json` → wham usage), Antigravity(자기 계정만, 에이전트를 시작하는 명령의 `acp`부터를 `-p /usage --output-format json`으로 바꿔 실행). 계정 폴더는 `AppData::account_home`. 토큰은 읽기 전용(미갱신) |
| 6-6 | `app → loom_quota::Meter ← Sessions::metered + UserActivity::active` | 호스트당 타이머 하나가 계정별 마지막 조회 시각과 `usage` 설정을 사용한다. 자동 조회 대상은 활동 중 `activePollMinutes`, 그 외에는 `idlePollMinutes`가 지났을 때만 다시 읽는다. `quota_snapshot`은 캐시만 읽는다. 수동 조회(`quota_refresh`, `quota_refresh_all`)와 `xhana quota`는 별도 요청이며 조회 결과는 공유한다. 계정 삭제 시 `forget`으로 캐시를 지운다. |
| 6-6 | `app → loom_quota::Meter::watch → AppData + local_files` (`app/host/src/usage.rs`) | 계정을 읽거나 지울 때, 설정이 바뀔 때 마지막 답을 `usage.json`에 비동기로 쓴다(내용이 같으면 쓰지 않음). 사용자 플러그인용이며 앱은 읽지 않는다 |
| 6-6 | `app → AppData + local_files + loom_policy::store` | `settings`·`save_settings`(변경 키만 점 표기로 전송), `settings.json` 입출력 및 `settings-changed`(전체 View) 발행. UI는 첫 View를 받은 뒤에 메인 화면을 띄우며 기본값을 따로 두지 않는다 |
| 6-2 | `modules → loom_policy::store()` | 모듈이 설정 직접 구독: `store().current()` 또는 `store().subscribe(...)`(등록 시 1회 + 변경 시). `plugins`는 검토 요청을 만들 때마다 `language`를 읽어 마지막 줄에 싣는다. 채팅 보관소는 캡처마다 `chat.historyLines` 참조. `agent_session`은 세션이 열릴 때마다 `store().permission_mode(agent)`를 물어 세션의 `mode` 종류 옵션에 적용(세션 설정이 mode를 지정하면 그쪽 우선, meta에 저장하지 않음) |
| 6-1 | `modules/git → Repository ← git_cli::GitCli` | 설치된 `git` 기계 출력 파싱: `status --porcelain=v2 --branch -z`, `diff`/`diff-tree --raw --numstat -z`(충돌 경로 1개로 병합), HEAD와 제외 기준 OID를 고정한 `log --topo-order --skip`(부모 OID 포함)·`for-each-ref`(브랜치 끝 OID 포함), 통합 diff(hunk 범위 기반 읽기, 파일당 4000줄·8 MiB). 미추적 파일은 `ls-files --others --exclude-standard` + `diff --no-index /dev/null`. 파일 200개를 넘는 미추적 폴더는 한 항목으로 묶고(`inside`), 줄 수는 크기·수정 시각이 바뀐 파일만 조회당 200ms까지 센다. 묶인 폴더는 펼칠 때만 한 단계씩 읽는다(`git_folder`, 200개씩). 작업 트리·인덱스 조회는 10초에 종료(`GIT_TIMEOUT`). 쓰기는 `.gitignore` 규칙 추가·`add -A --`·`reset -q --`(첫 커밋 전 저장소 포함)·`commit -q -m`. 원격은 `fetch --quiet --no-write-fetch-head`(로그인 창 없음, 60초 뒤 종료, 원격이 없으면 하지 않음). worktree는 `worktree list --porcelain -z`·`worktree add -q [-b 브랜치] -- 폴더 [브랜치]`(브랜치는 `check-ref-format --branch` 먼저)·`worktree remove --`. `GIT_OPTIONAL_LOCKS=0`, `--literal-pathspecs`, 사용자 입력 `-` 시작 금지 및 `--end-of-options`, Windows 콘솔 창 숨김 |
| 6-1 | `modules/git → FileWatch ← file_watch::NativeWatch` | 저장소 루트의 하위 트리 변경 감지 |
| 6-1 | `modules/git → WorktreeFiles ← git_cli::GitCli` | 폴더별 감시 공유, 무시 경로는 큐에 넣지 않음(`.gitignore`·`.git/info/exclude` 변경 시 다시 읽고 해당 스냅샷 제거, 새 무시 경로는 처음 만날 때 등록), 이벤트 1024개 또는 한 묶음 120개 파일 초과 시 비교하지 않고 건너뛴 뒤 잠잠해지면 기준 스냅샷만 다시 읽음, 100ms 묶음에서 마지막 저장 순서로 직전 내용과 줄 비교. 파일당 512 KiB, 스냅샷 4096개·16 MiB, 이력 120건·2 MiB 한도. 스냅샷은 변경된 지 가장 오래된 파일부터, 이력은 오래된 항목부터 제거 |
| 6-6 | `app → loom_git::Workbench` | `git_timeline`(View)으로 구독자별 마지막 번호 이후 최대 16건 조회 및 종료. 페이지에 경로의 기준인 저장소 루트(`root`). 모든 구독자가 받은 이력은 바로 제거. 폴더 8개, 폴더당 32명, 90초 미갱신 시 구독 해제 |
| 6-6 | `app → AppData + local_files + loom_git::Workbench` | `git_overview`(현재 워크스페이스 폴더 우선, 없으면 저장 폴더)·`git_open`·`git_set_base`·`git_files`·`git_folder`·`git_patch`·`git_switch`·`git_create_branch`·`git_stage`·`git_unstage`·`git_ignore`·`git_commit`·`git_fetch`·`git_remove_worktree`. `git-view.json`에 작업 폴더·저장소별 기준 저장. 브랜치 전환·생성·스테이지·커밋 후 새 스택 반환, 거절 시 `GIT_REFUSED` + git 원문 |

#### 스킬 베이크 · 프로젝트 파일 · 창 상태

| 채널 | 연결 | 동작 및 제약 |
| --- | --- | --- |
| 6-1 | `skill_bake (PresetFiles::plugins) ← app ← loom_plugins::guides` | 앱 주입. 사용법과 데이터 견본, 확인 여부. `PresetFiles::copies`는 좌석이 읽을 때 그 세션의 데이터 파일 경로를 답한다. 확인하거나 폴더가 바뀌면 앱이 `ServedPresets::refresh`를 부른다 |
| 6-6 | `app → skill_bake::ServedPresets (+ local_files 주입)` | 프리셋 하나 = `sources/presets/<key>/` 폴더 하나. 키로만 가리키고(그래서 이름을 바꿔도 끊기지 않는다), 사용자에게 보이는 `name`은 `.loom` 안에 있으며 겹치지 않는다: 새 프리셋은 번호를 붙이고(`기본 2`), 있는 이름으로 바꾸면 `NAME`으로 거절한다. `presets`는 모든 프리셋과 그것을 따르는 워크스페이스를 답하고, `apply_preset`은 `workspaces.json`의 `preset` 칸(워크스페이스 또는 전체)을 고친다. **저장과 적용은 다르다:** `save_preset`은 바뀐 노드의 `.toml`이나 `.loom`에 바로 쓰고, 좌석은 풀릴 때까지 직전 것을 읽는다. 푸는 것은 사용자가 에이전트에게 말할 때(`agent_prompt`·`agent_answer`·`agent_start`가 부르는 `ServedPresets::release`) 한 번이다: 그동안의 저장을 한 번 비교해, 각 좌석의 다음 요청 머리에 그 역할이 읽는 것 가운데 달라진 것만 `commands.talk changed.`로 알린다. 새 대화에서 고를 역할(`chat_roles`)만은 저장된 것을 바로 본다(`latest_wiring`). 검사를 통과하지 못하면 쓰지 않는다. 무엇을 따르는지는 `Layout::preset_of`(자기 것 → 전체 → 앱) 한 곳이 정하고 화면은 답만 쓴다(`ui/shared/state/presets.ts`). 앱은 `preset_files`로 `local_files`의 읽기·쓰기·디코드를 `skill_bake::PresetFiles`에 넣을 뿐이고, 리비전·열기·저장은 `ServedPresets`가 갖는다: `load_preset`은 `open`(저장본, 없으면 기본본), `save_preset`은 `save`, `create_preset`은 `create`, `default_preset`은 `shipped`. `import_project`·`export_project`는 사본을 사용자 폴더와, `import_node`·`export_node`는 노드 하나를 `.toml` 한 장과 주고받을 뿐 위치를 기억하지 않는다. `local_files`은 데이터 타입을 모르는 serde 제네릭이다: 폴더에는 달라진 파일만 노드, `.loom`, 지울 것 순서로 쓰고(`bundle.rs`, 끊겨도 글을 잃지 않는다) 읽는 쪽은 그동안 기다린다. 파일 읽기는 `toml_edit`로 역직렬화하고(`FORMAT`), 쓰기는 직렬화 후 표를 펼친다(문구 `{text, en}`만 인라인, 맨 위 표 목록은 `[[…]]`, 그 밖의 목록은 한 줄에 하나, 숫자뿐인 목록은 한 줄). 주석은 읽을 때 무시하고 남기지 않는다. 편집기는 파일과 같은 `Preset`을 들고, 편집기에만 있는 것은 카드 자리(`Places`)를 읽고 쓰는 접근자뿐이다. 글을 고치는 곳은 편집기가 보이는 언어 쪽만 쓴다: 원문 보기는 `text`만 쓰고 `en`은 두며(`words.ts`의 `rewrite`, `text`를 비우면 `en`도 뺌), EN 보기는 `en`만 쓴다(`translate`). 프리셋 옆 `<key>.english.json`(`AppData::preset_english`)에 영어마다 그것을 번역한 원문 목록을 둔다. 카드 자리는 `.loom`에만 있다 |
| 6-6 | `app → workspace::Pins → skill_bake · agent_session` (`app/host/src/pins.rs`) | 고정한 화면의 기록 하나(`pins.json`)가 어느 세션에 무엇이 놓였는지 정한다. 앱은 `Pins::plugins`·`given`(세션, 역할)의 답을 `PresetFiles::placed`로 넘기고, 기록이 바뀌면 화면에 `pins-changed`를, 달라진 좌석에 `reread_by`를 보낸다. 판정은 `workspace`, 굽기는 `skill_bake`가 한다 |
| 6-6 | `app → skill_bake` (`templates`·`graph_rules`·`bake`) | 노드 기본 본문, 쌓기·연결 규칙(`graph_rules`), 단건 베이크(`bake`: 역할 스택 스킬은 참조 문서, 목록 노드는 자기를 쌓은 역할의 것이고 간선이 없다) |
| 6-6 | `app → local_files::dropped_documents` | `import_documents`: 터미널 외 영역(편집 화면·타이틀바) 드롭 Markdown/YAML 읽기(최대 32개·2 MiB) |
| 6-6 | `app → AppData + local_files` (부가 JSON) | 창 생성/트레이 숨김 시 `window.json` 논리 너비·높이 복원 및 원자적 저장 |
| 6-6 / 6-3 | `app / skill_bake → local_files + storage_io::default_message_directory` | 프로젝트 공용 `messageDirectory` 선택(미지정 시 `default_message_directory`). 통신 항목의 파일 포맷에 경로 주입(`inline`이면 경로 생략) |

---

## 2. 프론트엔드 아키텍처 (UI Constitution v1)

### 스택 및 공통 규칙

* **스택 핀:** `markdown-it 15.1.0` · `katex 0.19.2` · `mermaid 13.0.0` · `solid-js 2.0.5` · `@solidjs/web 2.0.5` · `@solidjs/vite-plugin 3.0.1` · `vite 8.4.2` · `TypeScript 7.0.2` · `@vanilla-extract/css 1.21.3` · `@vanilla-extract/recipes 0.5.7` · `@vanilla-extract/vite-plugin 5.2.6` · `Tauri 2.13`(api/cli/crate).
* **런타임과 구독 화면:** 각 Rust 호스트가 자기 에이전트·터미널·워크스페이스의 실행 및 데이터 수명을 소유한다. 데스크톱 창과 PWA는 호스트별로 인증하고 명령을 보내며 상태를 구독한다. 화면의 연결 전환과 목록 구독 해제는 런타임의 종료 요청을 만들지 않는다.
* **백엔드 호출 경계:** 호스트 명령·이벤트는 `ui/services/host.ts`(`call`·`listen`·연결 상태) 단일 창구만 사용하며 `@tauri-apps/api`는 `ui/services/` 내부에서만 import한다. 창 제어는 실행 환경(`desktop`), 네이티브 파일·웹뷰 작업은 데스크톱의 자기 호스트 연결(`localDesktop`)에 따른다.
* **대상 플랫폼 & 브라우저 분기:** 데스크톱 창과 모바일 원격 PWA가 동일한 반응형 화면을 쓴다(§3). 공통 구현과 기능 감지를 기본으로 하고, 불가피한 브라우저 차이만 `ui/shell/platform/`에 파일로 분리해 `install.ts` 전략 목록에 주입한다(현재 Chromium `beforeinstallprompt`, iOS 공유 시트 안내 2종).
* **진단 · i18n:** UI 프리즈 진단 절차는 `docs/ui/UI-Architecture.md` (UI 4-4, 4-5), 도구는 `ui/shell/devDiagnostics.ts`(`OBSERVE.diagnostics`, `DEV`). 백엔드는 코드+페이로드만 발신하며 프론트 문자열은 JSON 상태 라우팅 테이블 도입 전까지 유예한다(UI 5-3).
* **단축키 라우팅 (UI 3-3):** `ui/shared/interactions/shortcuts.ts`에서 단일 `keydown`, 물리 키(`KeyboardEvent.code`), `Mod`(Ctrl/Meta)로 처리한다. 적용 범위는 Graph 캔버스 포커스 스코프(삭제·전체 선택·취소·확대/축소)와 열린 모델 창(방향키)이며, Graph 키 목록은 메뉴 안내 표(`shared/interactions/menus/items.ts`의 `GRAPH_KEYS`)와 단일 데이터를 공유한다.
* **화면 상태 & 스타일:**
* `screens/skillBake` 메모리 편집 → `services/bake.ts` 단건 호스트 조회 → 호스트 구문 강조(`syntax_spans`). 문서 모드(edit/preview)와 그래프 조작(idle/move/connect)은 독립 상태다.
* **테마 & 강조색:** 루트 `themeClass`가 기본색과 브라우저 `scheme`을 결정한다. 고대비는 `[data-contrast]`에서 `vars.contrast`로 `color.text`/`color.textMuted`를 스왑하고, 코드 강조는 `SyntaxKind`별 색(`shared/tokens/syntax.ts`)을 따른다. HTML·PWA 매니페스트 초기 배경색은 빌드 시 `ui/shared/tokens/startup.ts`에서 주입한다. 데스크톱에 연결되기 전의 화면(설치 안내·등록·연결·기기 추가·QR 촬영)도 같은 `splashBackground`(#000000)를 쓰고, 브라우저 상단 막대도 그동안 이 색이다. 주요 강조(선택·포커스)는 `vars.color.accent`(`theme.css.ts`)를 쓴다.
* **반응형 (`ui/shared/tokens/responsive.ts`):** 소수점 너비 공백을 막기 위해 범위 비교(`width < 768px` 등)를 사용한다.
* `compact` (`< 768px`, 모바일 단일 패널) / `medium` (`768px ~ < 1024px`, 태블릿 축소 사이드바) / `expanded` (`>= 1024px`, 데스크톱 멀티패널) / `mediumUp` (`>= 768px`).
* `touch`(거친 주 포인터)와 `hover`(호버 지원)는 화면 너비와 독립적으로 사용한다.


* **애니메이션 감소:** 앱 설정 `appearance.reduceMotion`(기본 끔) 또는 OS `responsive.reducedMotion` 중 하나라도 켜지면 적용한다. CSS 전환·애니메이션은 `shell/MainShell.css.ts`에서 일괄 해제하며, JS 애니메이션·부드러운 스크롤은 시작 전 `shared/state/settings.ts`의 `shouldReduceMotion()`을 확인한다.
* **공용 프리미티브 & CSS 배치:** 새 컴포넌트 작성 전 기존 구현(`ui/shared/components/`의 `SlideToggle`, `Dropdown`, `Snackbar`, `Firewall`, `ContextMenu`, `Dialog`, `Sheet`, `FolderPicker`, `Tooltip`)을 우선 재사용한다. 스타일은 컴포넌트와 같은 폴더의 `<이름>.css.ts`에 두고, 스킬 베이크 공통 배치는 `screens/skillBake/workspaceParts.css.ts`, 인스펙터 공통 행은 `screens/skillBake/inspector/sections.css.ts`에 둔다.



### 주요 파일 구조

#### 앱 셸 · 호스트 연결 · 원격 페어링

| 파일 | 역할 |
| --- | --- |
| `shell/App.tsx` | 연결 상태별 화면 라우팅(미등록·해제는 `devicePairing`, 로그인 후 `MainShell` 로드 및 끊김 시 화면 유지 + 알림 띠, 버전 불일치 안내) |
| `shell/desktopAway.ts` | 데스크톱이 끊긴 동안 작업 화면을 덮는 것. 0.6초 넘게 끊기면 로딩, 다시 연결하다 한 번 실패한 뒤로 돌아올 때까지 이유를 말하는 시작 화면(기기 선택, "QR 촬영"). 읽을 수 없는 응답으로 끊긴 연결은 스스로 다시 잇지 않으므로 바로 시작 화면이다. 데스크톱 창 자신의 호스트만 다시 시작하는 것이라 로딩에서 기다린다. 기기를 옮길 때 끊긴 데스크톱에 저장하지 못한 것은 버리고 옮긴다(`hostNavigation.ts`, 웹게이트와 같음) |
| `shell/platform/install.ts` | 홈 화면 추가 방식 판정(설치됨·프롬프트·수동 안내·없음) 및 브라우저별 전략 주입 |
| `services/host.ts` · `services/host/hostConnection.ts` | 페이지의 명령 대상은 하나로 고정한다. 각 연결은 인증·요청 번호·구독·권한을 독립적으로 유지한다. 언제 다시 연결할지는 `keepLink.ts`가 정한다. 화면은 `hostStatus`·`can`을 구독하고 연결 콜백과 사용자 동작은 `currentStatus`·`canNow`로 즉시 조회한다. 권한은 `open` 동안만 유효하다. 연결별 미결 요청은 32개까지이며 응답 대기가 만료되면 작업 취소나 재전송 없이 `UNCONFIRMED`로 종료한다. WebSocket과 RTC 모두 호스트 메시지를 여기서 한 번 해석한다. |
| `shared/state/hostDirectory.ts` · `shared/state/sessionIndex.ts` | 이 페이지가 아는 데스크톱(`hosts`)과 그 연결. 다른 데스크톱에는 쓰는 동안만 연결한다(`visit`: 연결하고, 일을 마치면 놓는다). 워커 실행 위치를 고르는 칸은 다른 호스트의 런타임과 레이아웃을 읽고, 마지막 구독 해제 60초 후 멈춘다. 실행 대상의 최초 연결과 단절 후 재연결에는 로컬 데스크톱 페이지의 기기 인증을 사용한다. 연결 협상이 끝나면 인증용 페이지 연결을 반납한다. 이 데스크톱에서 선택한 런타임 ID와 Easy Connect 공개 키의 대응만 로컬에 저장한다. 탭 이름과 활동은 선택한 호스트에서만 읽는다. |
| `services/host/keepLink.ts` | 연결 하나를 유지하고 다시 연결할지 정하는 유일한 곳(WebSocket·Easy Connect 공통). `4010`·`DENIED`·`1002`·`1009`만 사용자를 기다리고 나머지는 끝없이 다시 시도한다(0.5초부터 두 배씩, 보일 때 10초·안 보일 때 5분까지. 데스크톱 창은 트레이에 있어도 10초). Easy Connect에서 데스크톱이 답이 없으면(`NO_ANSWER`) 켜졌다는 말(`up`)을 듣고 있다가 오면 바로 연결하고, 그동안의 시도는 1분까지 뜸해진다. 화면이나 네트워크가 돌아오면 바로 시도하고, 열려 있는 연결은 연 쪽이 준 `check`로 살아 있는지 확인한다(`hostConnection.ts`와 웹게이트: 가벼운 것을 묻고 5초 동안 아무것도 오지 않으면 닫음) |
| `services/host/reach.ts` · `shared/linkWords.ts` | 연결 시도의 한도(3초, 실패할 때마다 두 배로 최대 네 배)와 페이지 자신의 호스트로 가는 WebSocket. 열지 못하면 `UNREACHED`다(브라우저는 꺼진 호스트와 거절한 호스트를 구분해 주지 않는다). 닿지 못한 이유를 말하는 문구는 웹게이트와 화면이 `linkWords` 한 표에서 읽는다 |
| `services/host/presence.ts` | 데스크톱이 켜져 있는지 묻고 답을 갖는 유일한 곳(`ask`·`watch`). 목록을 열면 데스크톱마다 한 번 묻고, 재시도하지 않는다. 노랑 = 묻고 아직 답이 없음, 초록 = 답함, 빨강 = 한도 안에 답이 없음, 흐림 = 이 기기가 릴레이에 닿지 못해 알 수 없음. 한 번 안 것은 다시 묻는 동안 그대로이고 다른 사실이 와야 바뀐다. 앱이 열려 있는 동안만 기억해(`sessionStorage`) 데스크톱을 바꿔 페이지를 다시 열어도 남는다. 연결 시도의 성패도 같은 답이므로 연결 중인 데스크톱에는 따로 묻지 않는다. 웹게이트가 있으면 웹게이트의 것을, 데스크톱 창은 자기 것을 쓴다 |
| `services/webgate/pageWebgate.ts` | 웹게이트가 화면에 주는 것(`loomWebgate`: 데스크톱 연결, 교체 전 저장, 기기 상태). 이 화면의 데스크톱 연결은 웹게이트의 것을 쓴다 |
| `shared/state/hostNavigation.ts` · `shared/state/pageExit.ts` | 호스트 전환과 화면 교체(원본 서버가 준 페이지는 스스로, Easy Connect는 웹게이트가 시작)는 화면별 저장 완료 후 페이지를 다시 연다. 초안은 호스트별로 구분한다. |
| `shell/sidebar/openHosts.ts` · `shared/interactions/dialogs/hosts.ts` · `shared/state/versionOrder.ts` | 기기 전환 목록. 데스크톱마다 상태·이름·버전 한 줄이고, 상태와 버전은 `presence`가 준 것을 그대로 보인다. 줄을 누르면 그 데스크톱으로 옮긴다. 이 화면이 다른 버전을 열 수 없으면(웹게이트 밖) 흐리다. 목록 위 `< 동기화 버전 >` 한 줄이 `app.syncTo`를 고른다. "동기화"는 켜져 있고 그 목표보다 낮을 때만 활성화된다: `latest`면 이 화면의 데스크톱이 `app_latest`(View)로 알려 준 최신 배포 버전, `highest`면 목록에서 가장 높은 버전. 누를 때에야 그 데스크톱에 연결하고, 다시 시작해 새 버전을 말할 때까지(최대 5분) 놓지 않는다. 버전의 높고 낮음은 화면에서 이 버튼만 묻는다. 링크로 데스크톱을 더하는 일은 페어링 화면이 하고, 설정의 기기 칸이 그 화면을 연다. |
| `services/host/desktopKey.ts` | 데스크톱 창이 다른 데스크톱에 접속할 때 쓰는 목록·키·서명을 앱(`modules/known_desktops`)에 묻는 IPC. 로그인 함수는 `deviceKey.ts`와 같은 모양 |
| `services/host/deviceKey.ts` | 브라우저의 기기 키: WebCrypto ECDSA P-256(비공개 키 `extractable:false`)을 IndexedDB `preset`/`device-keys`에 데스크톱별로 보관. 공개키 내보내기(페어링), 승인된 기기 id 기록, 챌린지 서명. 키가 없으면(만든 적 없음·브라우저가 지움) 자격 정보 없이 접속해 등록 화면으로 간다 |
| `services/native.ts` | 데스크톱 창 판별(`desktop`), 로컬 세션 시크릿 수신, 종료 요청 구독·확정·취소 IPC |
| `services/window.ts` | 창 최소화·최대화·트레이 닫기 요청 |
| `services/host/easyTarget.ts` | Easy Connect 주소 조각(`#h=…&t=…&r=…&n=…`) 파싱. 열린 주소, 찍은 QR, 붙여 넣은 링크, 홈 화면 앱으로 넘어온 링크가 모두 `adoptLink` 하나로 들어온다, 데스크톱 공개키별 릴레이·티켓 보관(브라우저는 기기 Nostr 키와 함께 `loom.targets`, 데스크톱 창은 앱이 보관하고 페이지를 열 때 한 번 읽음) 및 URL 정리 |
| `services/host/hostName.ts` | 데스크톱 이름을 저장하고 고르는 유일한 곳(별명 → 데스크톱이 알린 이름 → 공개키 앞자리). 이름은 QR 링크의 `n`과 로그인 때마다의 `welcome`으로 온다. 웹게이트와 화면이 함께 쓴다 |
| `shared/components/QrScan.ts` | 카메라로 QR을 읽는 전체 화면. 웹게이트와 화면이 함께 쓰는 순수 DOM이고, 해독(`qr` 패키지)은 누를 때 받는다. 카메라가 있는지는 미리 묻지 않고, 열지 못하면 그 화면이 말한다 |
| `services/host/easy.ts` | 지연 로드 청크. Nostr 서명·암호화 오퍼/답 교환, `RTCPeerConnection`·DataChannel 연결. 웹 호스트가 제공하는 페이지의 신호 릴레이는 `DEFAULT_RELAYS`로 제한한다. |
| `services/host/rtcWire.ts` | RTC 조각 분할·재조립. 단일 조각은 직접 디코딩한다. 수신 메시지당 최대 96 MiB, 조각 수는 이 크기를 16,383바이트로 나눠 올린 값까지 허용하며 초과 시 연결을 닫는다. |
| `services/remote.ts` | 원격 접근 상태·토글, Easy Connect 설정·QR 링크, 페어링 코드·승인·거절, 기기 목록·권한·철회(설정 창이 씀), 이 기기 정보·해제, `remote-changed` 구독 |
| `screens/devicePairing/Pairing.tsx` | 미등록 기기 화면(6자리 코드·기기명·공개키 전송, 2초 간격 승인 폴링, 승인 시 기기 id 기록 및 영속 저장소 요청)과 데스크톱 추가 화면(`NeedLink`: 추가·거절·티켓이 끝난 때). 그 화면을 여는 "QR 촬영"(`AddHost`)은 등록 화면과, 이유를 말하는 시작 화면에 있다. Private Connect로 온 폰 브라우저에는 등록 대신 설치 안내 |
| `shared/components/InstallGuide.ts` · `shared/components/AddDesktop.ts` | 설치 안내와 데스크톱 추가(QR 찍기, 그 아래 링크 붙여넣기. 어디서나 둘 다). 웹게이트와 화면이 같은 것을 쓰는 순수 DOM |
| `screens/remoteAccess/openRemote.ts` | 원격 접근 다이얼로그(Easy/Private Connect 토글·QR·링크 복사·사이트/릴레이 상태, 페어링 코드·권한별 승인/거절, `remote-changed` 재조회). 등록된 기기는 설정 창 "연결된 기기"에서 |

#### 메인 프레임 · 섹션 · 공용 인터랙션

| 파일 | 역할 |
| --- | --- |
| `shell/MainShell.tsx` | 로그인 후 앱 프레임 조립(사이드바 배치 관리·닫힌 탭 셸 종료, 탭별 터미널 마운트, 화면 전환, 문서 드롭 가져오기, 전역 오버레이 배치) |
| `shell/titleBar/TitleBar.tsx` | 상단 타이틀바 섹션(세션·스킬 베이크·Git 전환, 원격 접근, 설정, 네이티브 창 조작) |
| `shell/sidebar/Sidebar.tsx` · `workspaces.ts` | 좌측 워크스페이스·탭 사이드바 섹션(접기/펼치기, 추가/닫기, 메뉴, 스와이프 삭제, 활동 점, 끌어 옮기기: 워크스페이스 목록 > 탭 목록(워커를 단 채) > 같은 부모의 워커) 및 배치 편집 순수 함수 |
| `shared/state/userActivity.ts` | 표시 중인 문서에서 직접 입력이 발생했을 때 각 연결에 최대 10초에 한 번 `user_activity`를 보낸다. 포커스·탭 동기화·호스트 이벤트는 입력으로 세지 않는다. |
| `shell/footer/StatusBar.tsx` · `shared/state/usage.ts` | 하단바: 사용량 요약과 고정한 플러그인, 우클릭 메뉴(사용량 숨기기·표시). `usage.ts`는 연결 시와 `quota-changed` 수신 시 호스트 캐시를 읽고 상세 다이얼로그를 제공한다 |
| `services/workspaces.ts` | 배치 읽기·저장(호스트), 작업 폴더 선택(IPC) |
| `shared/components/Firewall.tsx` | 영역별 오류 격리 및 재시도 |
| `shared/components/Sheet.tsx` · `WheelPicker.tsx` | 하단 유리 시트(아이콘·제목·보조 글·확인 체크 헤더, Esc·바깥 클릭 닫기, 선택 행 스타일), 그 위의 휠 선택기 |
| `shared/components/ModelPicker.tsx` · `shared/state/agentRegistry.ts` | 3단 모델 창(프로바이더·모델·강도 세 칸이 나란히, `responsive.compact`에서만 두 칸씩 밀기; 켜져 있고 설치된 프로바이더만 서고, 추가·설치·업데이트와 모델 관리는 설정의 에이전트 탭(`screens/settings/providerModels.ts`)에 있다; 칸 아래 입력칸 하나가 지금 단계의 목록을 이름이나 ID로 거르고 그 이름을 받으며, 목록에 없으면 모델 ID로 보고 친 그대로 에이전트에 물어봐 받아 주면 목록에 넣고 그 effort로 간다. effort는 모델마다 다르고 에이전트는 지금 모델의 것만 알려서, 아직 모르는 모델은 고를 때 같은 길로 물어보고 effort가 없는 모델은 그 자리에서 고른다. 방향키: ↑↓ 줄, ←→ 줄 안 버튼과 옆 칸, 글자를 치면 입력칸으로. 물어볼 곳은 늘 지금 고른 프로바이더다(프로바이더 단계의 입력칸은 프로바이더만 고른다). 프로바이더를 고르면 거기서 마지막으로 쓴 모델과 강도(`lastOf`)가 선택된 채 열린다. `marks`로 키 표시(이름을 강조색으로), `toggle`이면 끝 칸이 체크박스, `provider`를 주면 모델·강도 두 칸만이고 열린 채로 바뀌면 그 프로바이더로, `footer`는 칸 아래를 부르는 쪽이 채우는 자리(닫기 함수를 받음). 부르는 곳: 입력줄 두 개, askuser 모델 답, 역할 모델 노드, 설정의 릴레이 대상(`screens/settings/RelayTargetPicker.tsx`: 아래 칸에 계정 드롭다운·계정만 정하기·끄기, 계정이 프로바이더를 정함, 셸에 하나 붙어 있고 설정이 연다)), 앱 전역 에이전트 목록·옵션 저장소와 모델 키 조립(`modelKey`). 키를 나누거나 제공 여부를 판단하지 않는다: `readModelKeys`가 화면에 보이는 키 목록을 호스트 `model_keys`로 읽고, 키 목록이나 에이전트 목록이 바뀌면 다시 읽는다(실패하면 다음 변화까지 그대로) |
| `shared/interactions/shortcuts.ts` | 물리 키 기반 단축키 창구 및 스코프 계층 |
| `shared/interactions/offstage.ts` | 화면 밖이나 가림막 뒤에 있는 큰 화면에서 포커스와 낭독기를 막는다(좁은 화면의 서랍 뒤 본문, 밀려난 채팅). `inert`는 안쪽 요소 전체의 스타일을 다시 계산해 움직임이 시작될 때 프레임을 떨어뜨리므로 여기에 쓰지 않는다 |
| `shared/interactions/arrows.ts` | 방향키 포커스 이동(`stepFocus`): 우클릭 메뉴·질문지·모델 창이 같이 쓴다 |
| `shared/interactions/contextMenu.ts` · `shared/components/ContextMenu.tsx` | 단일 우클릭 메뉴 창구, 화면 안쪽 보정·바깥 클릭/Esc 닫기·화살표 이동·하위 메뉴 |
| `shared/interactions/press.ts` | 누르기 제스처 하나: 마우스는 조금 움직이면, 터치는 길게 누른 뒤 진동과 함께 잡힘, 잡고 그냥 떼면 길게 누르기(메뉴), Esc·두 번째 손가락·취소 이벤트로 거둠. 대기·임계값·진동 상수 한 곳 |
| `shared/interactions/textSelection.ts` | 터치로 글 선택하기(`data-text-region` 스크롤 영역: 대화 피드·파일 보기·변경 내역). 브라우저는 핸들을 끄는 손가락 밑의 요소로 선택 끝을 옮기고 보이게 스크롤하므로, 선택 중(`:root[data-selecting]`)에는 그 영역 밖이 잡히지 않게 한다. 페이지가 받는 첫 터치에서 풀린다. 선택이 걸린 턴은 `turnWindow.ts`가 남겨 둔다 |
| `shared/interactions/drag/` (`index.ts` · `specs.ts` · `list.ts` · `drag.css.ts`) | 끌어 놓기: 끌리는 `{ kind, id }`와 받는 자리 표(`DROP_ZONES`, 자리마다 받는 kind). 한 요소에 kind가 다른 자리 여럿을 달 수 있고, 여러 줄을 한 덩어리로 끌 때는 자리가 `blocks`로 묶음을 준다. 포인터 아래 그 kind를 받는 가장 안쪽 자리가 받고 `onDrop(item, at, ids)`만 부른다(지우거나 옮기지 않음). 더 좁힐 판정은 자리의 `accept`. 출처 목록 안에서는 이웃이 비켜서고 다른 자리 위에서는 테두리만. 떠오른 항목·비켜서기·받는 자리 테두리 모양 한 벌 |
| `shared/interactions/menus/index.ts` · `items.ts` | 전체 우클릭 메뉴 블루프린트(그래프·터미널·사이드바·워크스페이스·탭 칩, `|` 구분선)와 단일 조립기 `assemble`, 항목 사전(`null` 생략) 및 `GRAPH_KEYS` |
| `shared/interactions/dialog.ts` · `shared/components/Dialog.tsx` | 단일 모달 다이얼로그 창구·타입, Esc 닫기·넓은 창 좌측 목차·섹션 헤더·동일 ID 칸 제자리 갱신(입력 포커스 유지) |
| `shared/interactions/dialogs/index.ts` · `items.ts` | 전체 다이얼로그(설정·사용량·새 채팅) 설계도 및 `assemble`, 순수 문맥 기반 칸·섹션 정의, 숫자 검증 `parseCount` |

#### 세션 · 채팅 · 터미널 (`screens/session/`)

| 파일 | 역할 |
| --- | --- |
| `state/previewAddress.ts` · `preview/PluginView.tsx` · `preview/plugin-frame.html` | 주소창·북마크의 예약 주소 해석, 설치 목록 및 격리된 HTML 프레임. MessageChannel로 현재 뷰의 데이터만 전달하고, 화면의 저장 요청을 받는다. `state/jsonc.ts`가 주석과 끝 쉼표를 걷어 읽는다 |
| `SessionStage.tsx` | 채팅과 그 둘레의 배치: 세션마다 대화와 미리보기, 앱 전체에 하나인 고정 패널(대화 위와 입력창 위에 하나씩, 오른쪽 열에 여럿). 넓은 화면에서 미리보기는 오른쪽 열을 덮는 층이고 경계선 하나를 함께 쓴다. 좁은 화면에서는 대화·오른쪽 열·미리보기가 페이지다: 대화에서 왼쪽으로 밀면 오른쪽 열(비었으면 미리보기), 미리보기는 탭 수 버튼으로도 연다. 상자는 좌표로만 옮기고 DOM에서 자리를 바꾸지 않아 프레임이 다시 열리지 않는다 |
| `state/views.ts` · `viewList.ts` · `previewView.ts` | 열린 뷰 전부의 목록 하나(세션 탭과 고정 패널)와 이동 규칙(순수 함수). 네이티브 웹뷰와 플러그인 화면의 수명은 이 목록에서 나온다. 고정 패널은 보일 범위(모든 화면·워크스페이스·세션)를 갖고, 하나만 들어가는 자리에서는 범위가 가장 좁은 것이 보인다. 가려진 것은 남아 다른 화면에서 보인다. 없어진 워크스페이스와 세션의 것은 함께 닫힌다. 기기에 저장된다(`loom.pins`) |
| `state/composerSlot.ts` · `chat/ComposerSlot.tsx` | 입력창 위 상태 표시 왼쪽의 빈자리. 화면의 대화가 좌표를 알리고 배치가 고정 패널을 그 위에 놓는다. 대화 DOM에는 들어가지 않는다 |
| `state/dockSizes.ts` · `stageInsets.ts` · `pinFocus.ts` | 패널 크기(기기별 `loom.dockSizes`), 대화 위가 차지하는 높이, 사용자가 들어가 있는 고정 패널과 상단바 |
| `preview/PreviewPane.tsx` · `PinPane.tsx` · `PinHandle.tsx` · `ViewBody.tsx` | 주소창과 탭을 단 세션 미리보기, 제목 없는 고정 패널, 포커스된 패널 왼쪽 가장자리 가운데에 붙는 손잡이 하나(끌면 옮기고 누르면 상단바), 둘이 함께 쓰는 뷰 본문. 컴팩트 탭 목록은 카드를 왼쪽으로 밀어 닫고 최근 3개까지 되돌린다(`drop`·`undrop`) |
| `AgentSession.tsx` | 에이전트 탭 조립 셸(`AgentContext` 제공, 드롭존 → 첨부, 모바일 서랍 끌기) |
| `Session.tsx` · `imeInput.ts` · `SourcePreview.tsx` · `labels.ts` | 터미널 탭 조립 셸(`TerminalContext`, 헤더·드롭존 → 인용 경로 붙여넣기), 공용 IME 조합 종료 키 보정, 소스 미리보기(마크다운은 `preview/MarkdownView.tsx`로 렌더링해 열고 우하단 버튼으로 원문과 오간다. 줄을 가리켜 열면 원문. 링크와 그림은 파일 위치 기준), 오류 문구 |
| `preview/TextEditor.tsx` | 텍스트 미리보기가 곧 편집기(Manage 권한이 없거나 revision이 없으면 읽기 전용 `CodePreview`). 파일은 `
`만 가진 문자열 하나로, 투명 글자의 textarea가 호스트 구문 색으로 칠한 같은 글자 위에 겹친다(둘이 같은 칸이라 줄바꿈과 높이가 저절로 같다). 입력이 1초 멈추거나 포커스를 잃거나 페이지를 떠나면 `fs_write`. git은 모른다. 코드 탐색: Ctrl/Cmd+클릭이나 F12는 정의, Shift를 더하면 참조, Alt를 더하면 구현(`code_*`, 자리는 textarea의 `selectionStart`에서, 한글 조합 중에는 무시). 정의가 하나면 그 파일·줄로 바로 가서 그 줄을 잠깐 밝히고, 그 밖에는 `CodeJump.tsx` 목록(호스트가 준 앞뒤 줄, 정의·참조·구현 탭, Esc나 바깥 누르면 닫힘). 가기 전에 쓰던 것을 저장하고, 보던 자리는 뷰의 뒤로 기록에 그 줄로 남는다(`views.jumpTo`): 패널의 뒤로 버튼, 마우스 뒤로 버튼, Alt+←. 탭이 없는 곳(채팅 위 파일)은 `파일:줄`로 연다 |
| `state/useAgentChat.ts` · `agentContext.ts` · `chatHistory.ts` · `newChat.ts` | 에이전트 탭 세션(`chatSubscription.ts`가 활성 탭의 구독 등록 후 첫 조회, `agent-chat-changed`가 실어 온 델타가 지금 자리에서 시작하면 적용하고 아니면 커서 읽기, 시작·프롬프트·취소·권한·설정·첨부·링크, 시작 선택은 종류별, 모델은 열 때 한 번 마지막에 쓴 모델로 서고 그 뒤로는 사용자만 바꾸며(역할을 골라도 그대로), 역할이 없으면 시작하지 않고 알림으로 고르게 한다), 확정 턴 병합 `keep`, 새 대화 역할(`chat_roles`로 프리셋이 출판한 배선에서 받고 `presets-changed`마다 다시 읽음, 단독 세션 키만 뺌) |
| `state/useTerminalSession.ts` · `terminalContext.ts` · `inputQueue.ts` | 터미널 탭 셸 수명주기·리비전 델타 폴링·휴면(`rest`/`wake`)·첫 명령 1회 실행과 끝남 알림(`shared/state/terminalRun.ts`로 온 계정 로그인·프로바이더 설치·git fetch; 프롬프트가 돌아오거나 셸이 끝나면 끝), 입력 직렬화 큐 |
| `chat/ChatView.tsx` · `turnWindow.ts` · `turnRange.ts` · `Message.tsx` · `PermissionDialog.tsx` · `QuestionSheet.tsx` · `Composer.tsx` · `StartPanel.tsx` · `diff.ts` · `attachments.ts` | 대화 피드(활성 탭의 확정 턴 가상 스크롤·탭별 읽기 위치·진행 중 턴·대기·미전송·오류 안내·상태 표시줄), ACP 항목 렌더러, 권한 요청·질문지 시트(같은 `Sheet`, 권한 먼저 하나씩, 내려 두면 배너 하나, 모델 단계는 역할의 모델·최근 모델과 모델 창), 입력창·설정 드롭다운·중단(시작 모델 창에 고른 역할의 키 표시), 시작 패널(설치 안 된 에이전트면 모델 창 열기), diff 순수 함수 |
| `chat/Prose.tsx` · `markdown.ts` · `mathSyntax.ts` · `proseRenderers.ts` | 채팅과 파일 미리보기의 공통 Markdown 표시. markdown-it이 수식 구분자와 코드 블록을 보존하고, 완성된 본문에서 영역별로 KaTeX·Mermaid·구문 강조(`syntax_spans`)를 적용한다. 쓰이는 중인 답변은 최상위 블록별 HTML(`renderBlocks`)로, 바뀔 수 있는 블록(마지막 블록, 아직 닫히지 않은 수식 블록)부터만 다시 파싱하고(링크 참조 정의가 있으면 전체) 문자열로 비교해 처음 달라진 블록부터만 바꾼다. 끝난 항목의 HTML은 항목 객체별로 한 번만 만든다(`WeakMap`, 항목이 버려지면 함께 사라짐). 코드 강조는 본문을 먼저 그린 뒤 보이는 곳의 위아래 한 화면 안에 든 코드 블록만 하나씩 칠한다. |
| `terminal/TerminalSurface.tsx` | 터미널 탭 고정폭 화면, 커서·preedit, 클릭·휠 전달 |
| `terminal/CommandBar.tsx` · `CommandList.tsx` · `KeyPanel.tsx` | 터미널 하단 입력창(필드 = 셸의 입력 줄, 양방향; 내용이 있으면 목록 버튼이 실행 버튼으로), 최근 명령어 제안(위·아래 키로 고르기, 누르면 필드에 채움, 왼쪽 스와이프로 편집·삭제), 터미널 키 창 |
| `state/commandLine.ts` · `commandHistory.ts` | 보낸 입력을 바로 반영하는 입력 줄 모델과 줄 차이 → `Edit`, 제안 순서(앞이 같은 것 먼저, 최신순) / 히스토리 구독. 입력 후 250ms가 지난 화면의 `command_line`이 최종값이고, 셸 자신의 프롬프트에서 실행한 줄만 기억한다 |
| `grid/Line.tsx` · `FitSheet.tsx` · `prose.ts` | 터미널 `Row`/`Run` 렌더러, 폭 맞춤 스케일링·원본 보기, 셀 좌표 계산 |
| `services/terminal.ts` · `services/agents.ts` | 셸 시작·프레임·휴면·입력·종료·링크·드롭 인용, 에이전트 세션 명령·`agent-activity-changed`·`agent-chat-changed` 구독·엔트리 진입 |

#### 스킬 베이크 (`screens/skillBake/`)

| 파일 | 역할 |
| --- | --- |
| `SkillBake.tsx` · `Divider.tsx` | 스킬 베이크 편집 화면 조립(그래프·속성·문서 분할), 패널 크기 조절. 프리셋 저장 상태는 캔버스 우상단 표시등(노랑 저장 중·초록 저장됨·빨강 저장 실패), 새 파이프라인·프리셋 폴더 사본·노드 하나 가져오기는 그래프 툴바 ⋯ 메뉴로, 둘 다 `graph/PresetTools.tsx`. 화면 맞춤은 캔버스 우하단 버튼. 연결선은 쌓기를 만들지 않고, 쌓기는 카드를 호스트 위로 옮겨서만 한다. 새 파이프라인·프리셋 가져오기는 현재 프리셋을 먼저 저장한 뒤 항상 새 프리셋(새 키)으로 열고, 열린 키는 기기별로 기억한다. **여는 것과 적용은 다르다**(`graph/PresetBar.tsx`): 이름 버튼은 프리셋을 열어 보고 고치고 복제하며, 옆의 사용처 버튼만 워크스페이스나 전체 기본에 적용한다. 새 세션부터 적용된다. 고치면 바로 저장되고, 에이전트에게는 사용자가 말을 걸 때 적용된다. 저장이 스키마 검증에 걸리면 위치와 함께 알리고 열지 않는다 |
| `graph/Graph.tsx` · `Card.tsx` · `ports.ts` | 휠·핀치 확대, 다중 선택·이동(터치는 카드를 짧게 쓸면 화면 이동, 길게 눌러 진동 뒤 이동, 잡고 그냥 떼면 메뉴), 스킬·목록 노드 쌓기/복사/공유 및 하위 스택 배치, 포트·곡선 연결·역할 간 평행 양방향 화살표·재연결 |
| `inspector/Inspector.tsx` · `MessageSettings.tsx` · `PropertyField.tsx` · `Routing.tsx` · `Checks.tsx` · `CommandDocs.tsx` · `PluginDocs.tsx` | 노드 id(바꾸면 경로가 나오는 쌓기·명령 목록·연결을 한 번에 고침)·설명, 역할 통신 언어·포맷·경로, 생각 언어·규칙, 커맨드·플러그인 노드의 목록(`Checks`: 노드에 넣고 뺌, 이름을 누르면 편집기에 열림. 뺀 명령은 이 편집기에서 다시 넣으면 쓰던 글 그대로 돌아옴. 플러그인은 승인 필요·형식 오류·미설치·꺼짐을 표시) |
| `document/Document.tsx` · `PluginPage.tsx` · `Code.tsx` · `RoleModels.tsx` | 제목·설명·단락 편집(노드), 커맨드 노드에서 연 명령 문서 보기(읽기 전용), 플러그인 노드가 싣는 목록과 거기서 연 사용법 보기(읽기 전용, 못 쓰는 이유 표시), 블록 손잡이로 끌거나 위·아래 화살표로 순서 바꾸기, 블록뷰/미리보기, 원문·EN 보기 전환(EN에서는 번역을 씀), 코드 강조, 모델 노드(모델 창 체크로 키 추가, 체크한 순서, 제공하는 에이전트가 없는 키는 흐리게) |
| `state/workspaceStore.ts` · `graph.ts` · `session.ts` · `blocks.ts` · `words.ts` | 편집기 상태는 파일과 같은 `Preset` 하나(`state.preset`)와 선택·제스처(`session`). `graph.ts`가 경로로 노드를 찾고(`at`) 쌓기·연결·이름 바꾸기·삭제를 `graph_rules` 그대로 적용, `places`가 카드 자리를 프리셋의 `position`에 읽고 쓴다. 기본 파이프라인은 `default_preset`으로 한 번 읽고(새 파이프라인·문서 리셋), 앱이 가진 명령 문구는 `shipped_commands`로 한 번 읽는다 |

#### Git · 설정

| 파일 | 역할 |
| --- | --- |
| `screens/git/Git.tsx` · `Stack.tsx` · `gitState.ts` · `shell/sidebar/GitGraph.tsx` · `gitTree.ts` · `shared/components/Diff.tsx` · `Worktrees.tsx` · `shared/gitFormat.ts` · `shared/codeHighlight.ts` · `services/git.ts` | 사이드바 워크스페이스 폴더 상속, 브랜치 표시·전환·생성, 커밋 입력, 기준 선택(자동=upstream), 5초 폴링(변화 없으면 그대로, 직전 조회 시간의 10배까지 쉬고 시간 초과 시 멈춘 뒤 `다시 시도`), 새로 고침은 fetch도 함께(실패하면 알림에서 새 터미널 탭의 `git fetch`로 로그인), 그래프에 원격 브랜치 끝과 upstream에만 있는 커밋, 그래프와 목록이 이력 페이지를 공유하고 커밋 OID로 기존 행을 유지, 층 스택 카드(스테이징→변경 사항→커밋)·파일/전체 스테이지·언스테이지, hunk 접기, 변경 사항(staged 아님) diff의 지금 파일에 있는 줄은 눌러서 그 자리에서 고침(`fs_edit_lines`, 벗어나면 저장·Esc는 취소, 갱신은 폴링이 한다), 넓은 화면 좌우·좁은 화면 통합 diff(구문 강조), 연결된 worktree가 있을 때만 헤더의 작업 트리 시트(브랜치·폴더·지우기) |
| `screens/session/preview/DiffTimeline.tsx` | 프리뷰 주소 `diff`에서 세로형 변경 이력 표시. 최근 80건·384 KiB 가중치 이내. 최근 20건 중 파일별 마지막 변경만 펼치고 나머지는 헤더만 두며(누르면 펼침), 가려진 동안에는 행을 새로 그리지 않음. 위로 스크롤하면 읽는 목록 고정. diff 줄은 Git 화면과 같이 눌러서 고친다(파일이 그 줄을 아직 가질 때만 써지고, 고친 결과는 새 이력으로 들어온다) |
| `screens/settings/openSettings.ts` · `catalog.ts` · `shared/state/settings.ts` · `services/settings.ts` | 설정 다이얼로그 진입, 구역·항목 정의, 전역 낙관적 상태(`setting(key)`, 실패 시 롤백), 변경 키 저장·`settings-changed` 구독 |
| `screens/feedback/ReportSheet.tsx` · `services/report.ts` | 버그 제보·개선 건의 시트. 상단바 버전 오른쪽의 "버그/건의" 버튼과 설정 목차 좌하단(오픈소스 라이선스 위)의 "버그·개선 제보"가 바로 연다(`openReport`). 설정의 것은 내용 없는 목차 항목이다(`DialogSection.run`). 두 탭은 `CyclePicker`로 순환하고 글 하나에 이미지를 붙여 넣거나(Ctrl+V) 골라 붙인다. 기기 정보(OS·접속 환경) 토글은 기본 켬. 보내기 전까지 쓴 것은 남는다 |
| `shared/images/shrink.ts` · `imageTray.ts` · `shared/components/ImageTray.tsx` | 이미지 줄이기(긴 변 2048px JPEG)·base64, 붙여 넣은 이미지 고르기(`pastedImages`: 글이 함께 오면 글), 개수·합계 크기·형식 한도가 있는 이미지 목록과 썸네일 줄. 채팅 첨부도 같은 줄이기를 쓴다 |

---

## 3. 플랫폼 & 빌드

### 데스크톱 타깃

| OS | 지원 수준 | 웹뷰 | 번들 |
| --- | --- | --- | --- |
| **Windows 10/11 x64** | **1차 타깃 · 기준 빌드 호스트** | WebView2 (Evergreen) | NSIS `.exe`, MSI |
| Linux x64 | 예정 | WebKitGTK 4.1 | `.deb`, `.AppImage`, `.rpm` |
| macOS (arm64/x64) | 예정 | WKWebView | `.app`, `.dmg` |

### 모바일 원격 (PWA)

데스크톱 앱과 원격 접근이 활성화된 상태에서 휴대폰 브라우저로 접속한다(별도 모바일 앱·네이티브 빌드 없음). 연결은 Private Connect(같은 tailnet) 또는 Easy Connect(WebRTC)다(§7)..

| 브라우저 | 지원 수준 | 홈 화면 추가 |
| --- | --- | --- |
| **iOS Safari 16.4+** | 1차 | 공유 시트 수동 안내 (`platform/iosShareSheet.ts`) |
| **Android Chrome** | 1차 | "앱 설치하기" 버튼(`platform/beforeInstallPrompt.ts`). 누를 때 `beforeinstallprompt`가 와 있으면 그 창을 띄우고, 없으면 접혀 있던 메뉴 순서를 펼친다. 허락했거나 취소한 것은 기억하지 않는다 |
| Firefox·기타 | 웹 표준 범위 | 브라우저 메뉴 안내(공통) |

* **웹 자산 & 캐시:** `ui/shell/manifest.json` → `dist/manifest.webmanifest`, `public/sw.js`(화면은 네트워크 우선·오프라인이거나 3초 동안 답이 없으면 마지막 셸, 해시 번들은 캐시 우선, `/ws` 비캐시. 데스크톱이 꺼져 있어도 다른 데스크톱을 더해 옮길 수 있게 QR 인식과 Easy Connect 코드는 `main.tsx`가 미리 받아 둔다), `public/icons/`. 아이콘 원본은 `app/icons/logo-source/`의 `logo-background.png`(배경 있음)·`logo-transparent.png`(투명)·`logo-header.png`(창 헤더) 셋뿐이며, `pnpm icons`가 데스크톱·PWA·앱 내부 로고를 모두 생성한다. 서비스 워커는 데스크톱 창이 아닐 때만 등록한다.
* **내장 서빙:** 빌드된 `dist/`는 `app/host`에 `rust-embed`로 내장해 직접 서빙한다(`assets/`는 1년 `immutable`, 나머지는 `no-cache`).

### 빌드 기준 및 이식성 규칙

* 개발·CI·릴리즈 검증은 Windows 기준이며, Tauri는 크로스 컴파일을 지원하지 않으므로 Linux/macOS 번들은 해당 OS(또는 OS 러너)에서 빌드한다.
* 릴리스 빌드는 C 컴파일러와 CMake를 준비한다. `aws-lc-sys`는 빌드 환경에 따라 CMake를 사용한다.
* `node infra/languages/build.mjs [이름…]`는 `infra/languages/pins.json`에 고정한 문법의 C 소스와 헤더를 `infra/languages/sources/`에 압축하고 메타데이터·쿼리·라이선스를 `infra/languages/adapters/`에 만든다. `loom_tree_sitter`의 빌드 스크립트가 소스를 풀어 대상 플랫폼용으로 정적 링크하고 문법 심볼 목록을 생성한다. 앱은 어댑터만 `languages/`로 번들하며 새 문법을 추가하면 앱을 다시 빌드한다. TS·TSX·C++처럼 다른 문법의 쿼리를 이어받는 것은 그 문법의 `tree-sitter.json` 순서대로 여기서 합친다. `infra/languages/queries/<언어>/`의 쿼리(문법에 없는 `imports.scm`, 문법의 `tags.scm`이 빠뜨린 정의·구현)는 같은 이름의 문법 쿼리 뒤에 붙는다.
* **어댑터의 책임은 네 가지뿐이다**(표준 캡처 이름 그대로, 외부 어댑터도 같다): ① 타입(`definition.class`·`interface`·`type`·`enum` 등) ② 호출할 수 있는 선언(`definition.function`·`method`·`macro` 등) ③ 모듈 최상위·export 값(`definition.constant`·`variable`, 함수·블록 안의 지역은 넣지 않는다: 그건 `locals.scm`의 몫) ④ 구현(`reference.implementation`)과 import(`imports.scm`의 `@import`). 참조는 엔진이 문법 트리에서 모으므로 어댑터가 쓸 필요가 없다. 지금 보충한 것: Rust의 모듈·impl·trait 단위 `const`·`static`과 제네릭·경로 트레이트 구현, Go의 패키지 최상위 `const`·`var`·타입 별칭, Swift `typealias`, Python 모듈 최상위 `type`, JS·TS의 모듈 최상위 `const`·`let`·`var`와 TS `type`·`enum`, 여러 언어의 상위 타입 구현. Swift·Kotlin 원래 쿼리의 `property_declaration`은 함수 안의 것도 잡는다(덧붙이는 쿼리로는 뺄 수 없다). 문법을 받거나 빌드할 수 없는 언어는 넣지 않는다.
* 어댑터 폴더는 여러 개를 순서대로 받는다(`Config.languages`). 같은 이름의 언어는 뒤 폴더의 것이 통째로 쓰이고, 별칭·확장자·파일명이 겹치면 뒤 폴더의 언어가 가진다. 지금 앱은 번들의 `languages/` 하나만 넘긴다. 읽을 수 없는 `language.toml`은 건너뛰고, 로드되지 않는 문법은 그 언어만 색과 심볼 없이 두며, 컴파일되지 않는 선택 쿼리(`tags`·`locals`·`imports`)는 그것만 빠진다. 어댑터 묶음을 새로 만들면 새 `generation`이다.
* 경로는 Rust `std::path::Path`/`PathBuf`로만 조합한다(`\`, `/` 하드코딩 및 드라이브 문자 가정 금지, UI는 경로를 표시 문자열로만 취급하고 파싱 금지).
* 파일명 대소문자를 엄격히 맞추고(Linux 대응) 줄바꿈은 LF(`.gitattributes`)로 통일한다.
* OS 분기는 백엔드 `#[cfg(target_os = "...")]`에만 두고 프론트엔드 OS 분기 및 `npm scripts`/셸 스크립트 내 OS 전용 명령(`del`, `rm -rf` 등)을 금지한다.

---

## 4. 개발 및 테스트 명령

| 명령 | 용도 |
| --- | --- |
| `pnpm tauri dev` | 개발 앱 실행. 설치된 앱과 함께 켤 수 있다(§7 개발 앱 분리) (Vite `1420`, `/ws` → `127.0.0.1:${LOOM_HOST_PORT:-47841}` 프록시) |
| `pnpm tauri build` | 배포 번들 빌드 |
| `pnpm dev` → `http://localhost:1420/ui/phonePages.html` | 설치 안내·등록·연결·기기 추가 화면을 상태별로 한눈에 보며 고치기. 데스크톱도 인증도 필요 없다. `pnpm tauri dev`가 켜져 있으면 주소만 연다 |
| `pnpm typecheck` | TypeScript 타입 검사 |
| `node infra/languages/build.mjs [이름…]` | 언어 어댑터 다시 만들기(처음 한 번 CLI가 clang을 받는다) |
| `cargo test -p loom_tree_sitter` | 모든 어댑터 로드·쿼리 컴파일, 줄 범위·UTF-16 오프셋, 동시 파싱, 태그 중복 제거·import 원문·지역 스코프 |
| `cargo test -p loom_code_nav` | 장난감 언어(계약 가짜)로 정의 순위·참조 묶음·import 해석·증분 갱신·실패 격리·`generation` 무효화 |
| `pnpm test` | 화면 상태 테스트 (Node 24) |
| `cargo test -p skill_bake` | 문서 변환 테스트 |
| `cargo test -p loom_agent_session` | 에이전트 세션 테스트(계약만 구현한 가짜 런타임): 큐·권한·취소·복원·리플레이·크래시 복구·생명주기 |
| `cargo test -p acp_runtime` | ACP 런타임 테스트(인프로세스 모의 에이전트). `-- --ignored`: 설치된 `agy acp` 실기 연결·취소, `npx` 실행 파일 해석 |
| `cargo test -p loom_policy` | 설정 로드·저장·구독 테스트 |
| `cargo test -p loom_remote -p loom_known_desktops -p os_keystore -p web_host -p tailscale -p nostr_signal -p rtc_host -p web_push -p loom_notice -p loom_scheduler -p loom_host -p loom_contract` | 원격 접근·보안·핸드셰이크·Nostr·DataChannel·Web Push(RFC 8291)·VAPID·SSRF 차단·구독·알림 대기와 판정 통합 테스트 |
| `LOOM_DATA=<빈 폴더> cargo run -p loom_host --features dev --example serve` | 헤드리스 호스트 단독 실행(`pnpm build` 선행 필요). 환경변수: `LOOM_FAKE_REMOTE`(Tailscale 대체 호스트명), `LOOM_EASY_SITE`(Easy Connect 사이트), `LOOM_STUN`(쉼표 구분 STUN 목록, 빈 값이면 미사용), `LOOM_CLI_DIR`(`xhana`가 있는 폴더) |
| `cargo test -p web_host --features client` | `xhana`의 동기 클라이언트가 실제 서버에 에이전트로 한 번 호출하는 통합 테스트 |

---

## 5. 사용자 설정

`AppData/settings.json` 단일 파일로 관리하며 `core/policy`(`loom_policy`)가 소유한다.

```json
{
  "version": 1,
  "chat": { "historyLines": 20000 },
  "usage": { "showUsed": false },
  "terminal": { "rows": 70 }
}
```

키·기본값·한도의 정본은 `loom_policy::KEYS`, 화면 문구는 `ui/shared/settingsCatalog.ts`다.

| 키 | 타입 | 기본값 | 한도 | 적용 대상 |
| --- | --- | --- | --- | --- |
| `appearance.textSize` | 정수 | `1` | `0~3` | 글자·아이콘 크기 단계 |
| `appearance.highContrast` | 불리언 | `false` | — | 글자를 선명하게(고대비) |
| `appearance.reduceMotion` | 불리언 | `false` | — | 화면 전환·버튼 효과 감소(OS의 동작 줄이기도 따름) |
| `chat.historyLines` | 정수 | `20000` | `500~100000` | 세션별 채팅 기록 보관 줄 수(초과 시 오래된 턴부터 삭제) |
| `chat.showInputTokens` · `chat.showOutputTokens` · `chat.showCacheHit` | 불리언 | `true` | — | 응답 아래 입력·출력 토큰 수, KV 캐시 적중률 |
| `chat.showTimestamp` | 불리언 | `false` | — | 응답 아래 응답 시각 |
| `chat.foldThought` · `chat.foldRead` · `chat.foldSearch` · `chat.foldEdit` · `chat.foldExecute` · `chat.foldOther` | 불리언 | `true`(접음) | — | 생각과 도구 종류별(읽기·검색·수정·실행·기타) 호출을 접어서 보일지 |
| `chat.peersAfterIdle` | 불리언 | `true` | — | 1시간 넘게 답이 없던 그룹 루트에 사용자가 입력하면 `xhana peers` 결과를 요청 앞에 붙일지 |
| `links.webInBrowser` | 불리언 | `false` (미리보기) | — | 채팅·터미널 웹 주소 클릭 시 여는 곳. Ctrl+클릭은 반대 |
| `git.autoFetch` | 불리언 | `true` | — | Git 화면을 보는 동안 원격 주기 확인(fetch) |
| `git.autoFetchMinutes` | 정수(분) | `3` | `1~120` | 저장소별 마지막 fetch 뒤 다시 하기까지의 간격 |
| `usage.showUsed` | 불리언 | `false` (남음) | — | 하단바·사용량 다이얼로그 표시 기준 |
| `usage.autoPoll` | 불리언 | `true` | — | 에이전트 사용량 주기 조회 |
| `usage.activePollMinutes` | 정수(분) | `2` | `2~60` | 활동 중 조회 간격 |
| `usage.idlePollMinutes` | 정수(분) | `20` | `2~240` | 활동이 없을 때 조회 간격 |
| `agents.xhanaRule` | 에이전트별 낱말 `{ "<agent>": "declined" }` | `{}` | `declined` | xhana 규칙을 에이전트 규칙 파일에 넣자는 제안에 "허용 안 함"으로 답한 에이전트. 있으면 다시 묻지 않는다(설정의 에이전트 권한 줄에서는 여전히 넣을 수 있음) |
| `agents.account` | 에이전트별 낱말 `{ "<agent>": "<n>" }` | `{}` | 낱말 128바이트 | 새 세션이 로그인할 계정 번호(`1`이면 `claude:1`). `""`·없음·숫자 아님은 에이전트 자기 계정. 세션은 열 때 이 값을 자기 meta에 적고 바꿀 때까지 그 계정이다. 없는 계정이면 열기가 `NO_ACCOUNT` |
| `agents.handoffTurns` | 정수 | `5` | 1~100 | 대화를 넘겨받는 새 세션이 받는 마지막 턴 수. 입력줄의 계정 전환과 릴레이가 함께 쓴다(`xhana relay --turn`이 있으면 그것). 실제로는 합쳐 `HANDOFF_LINES`(8000)줄 안에 드는 최신 턴만 온전히, 턴을 자르지 않음(최신 하나가 넘으면 전환하지 않고 `TOO_LONG`) |
| `agents.relay` | 토글 | `false` | — | 릴레이: 한도에 걸린 세션을 다른 계정으로 넘겨 이어 감. 꺼져 있으면 넘기지 않고 `xhana relay`도 `RELAY_OFF`. 로컬 층이라 프리셋에는 닿지 않음(프리셋의 `commands.relay` 문서는 붙일지 말지 사용자가 정함) |
| `agents.relaySession` | 낱말 `same`·`new` | `same` | 둘 중 하나 | 릴레이로 이어 가는 곳: 같은 탭, 또는 옆의 새 탭(옛 탭은 멈춘 그대로). 좌석은 늘 같은 탭 |
| `agents.relayTarget` | 에이전트별 낱말 `{ "<agent>": "<대상>" }` | `{}` | 낱말 128바이트 | 새 세션의 계정이 사용량 한도에 걸리면 넘어가 이어 갈 곳: 어느 에이전트든 계정 키(`claude`, `codex:1`), 고른 모델이 있으면 그 뒤(`codex:1/gpt-5/high`). `""`·없음은 끔. 읽는 건 `agent_session`(`read_target`). 넘어갈 때 읽고 세션에 적어 두지 않는다(루트가 좌석에 정한 값이 있으면 그것). 지금 계정과 같으면 넘기지 않고, 없는 계정이면 `NO_ACCOUNT`, 다른 에이전트인데 모델이 없으면 `NO_MODEL` |
| `terminal.shell` | 글 한 줄 | `""` (자동) | 1024바이트 | 새 터미널 탭이 여는 셸: 프로그램 이름이나 전체 경로. 이름은 새 터미널이 받는 PATH에서 찾는다. 앱이 치는 명령의 탭은 늘 자동 셸 |
| `terminal.rows` | 정수 | `70` | `12~120` | 전체 터미널 PTY 높이 |
| `terminal.fontSize` | 정수(px) | `14` | `10~32` | 터미널 글자 크기 |
| `terminal.lineHeight` | 정수(%) | `160` | `100~250` | 글자 크기에 대한 줄 높이 비율 |
| `notifications.quotaReset` | 불리언 | `true` | — | 사용 한도 해제 알림 |
| `notifications.taskComplete` | 불리언 | `false` | — | 사용자 비활성 시 턴 완료 알림(좌석은 역할의 `notifyDone`이 켜진 것만, 좌석 없는 세션은 전부) |
| `notifications.waitingOnUser` | 불리언 | `true` | — | 권한 요청·질문지로 답을 기다리기 시작할 때 알림(대기마다 한 번) |
| `notifications.quietHours` | 불리언 | `false` | — | 방해 금지 시간 사용 |
| `notifications.quietStart` · `notifications.quietEnd` | 정수(자정부터 분) | `1320` · `480` | `0~1439` | 방해 금지 시작·끝(호스트 현지 시각, 기본 22:00~08:00, 자정을 넘을 수 있음). 시스템이 스스로 보내는 알림만 막는다. 사용자가 요청한 알림은 늘 간다 |
| `notifications.agentIgnoresQuiet` | 불리언 | `false` | — | 에이전트가 `xhana notify`로 보낸 알림도 방해 금지 시간에 보냄 |

### 화면 렌더링 및 상호작용 규칙

* **PTY 크기:** 터미널 탭의 PTY 열 수는 터미널 뷰의 폭(글자 크기 반영)에 맞춰 따라가고, 행 수는 `terminal.rows` 설정을 따른다. 세로는 스크롤하며 입력 중 커서를 추적한다.
* **채팅 표시:** 일반 본문은 화면 폭에 맞춰 줄바꿈한다. 열 구분선이 있는 직사각형 표는 최대 8열까지 셀 단위로 배치한다. 정렬된 코드·도식은 원래 간격을 유지한 채 한 덩어리로 축소 표시하며 확대 볼 수 있다.
* **선택 요청 판별:** 마지막 입력 이후 활성 화면의 행별 판별 결과만 유지하며, 같은 위치에 남은 행은 직전 화면 대비 내용이 바뀐 경우에만 재판별한다. 선택 표시 묶음, 확인 입력 형식, 방향키 이동 시 강조 변화를 관찰하며, 선택 키는 표시된 메뉴 버전과 현재 요청이 일치할 때만 전송한다.

### 설정 API 및 키 추가 절차

* **백엔드:** `loom_policy::store().current().chat.history_lines`로 읽고, 변경 감지는 `store().subscribe(...)`(등록 시 1회 + 로드/저장 시 호출, 콜백 내 재구독 금지)를 사용한다.
* **프론트엔드:** `state/settings.ts`의 `setting("terminal.rows")`와 `changeSetting(key, value)`를 사용한다.
* **에이전트별 키(`Kind::PerAgent`)와 글(`Kind::Text`):** `Settings`(no_std 계약)에 넣지 않고 `store()`의 질의 메서드(`permission_mode(agent)`, `terminal_shell()`)로 답한다.
* **프론트엔드 표:** `ui/shared/settingsCatalog.ts`의 `SPECS`(키 → 종류·이름·안내·단위·보일 조건 `when`)와 `GROUPS`(분류 → 키 순서) 둘. 값의 TS 타입(`SettingValues`)은 `SPECS`의 종류에서 나오고, 설정 창은 분류마다 키의 칸을 백엔드 규칙으로 만든다(규칙이 없는 키는 칸이 없다). 분류끼리의 순서와 분류가 아닌 섹션은 다이얼로그 설계도(`interactions/dialogs/index.ts`). 두 끝의 키·종류 일치는 `dialogs.test.mjs`가 `KEYS`를 읽어 확인한다. UI는 첫 View를 받은 뒤 메인 화면을 띄우므로 기본값을 따로 두지 않는다.
* **새 키 추가:** `loom_policy::KEYS` 한 줄(모듈이 형식 있는 값으로 읽으면 `loom_contract::Settings` 필드와 `typed()` 한 줄) → `SPECS` 한 줄 → `GROUPS`의 자리 하나. 스키마 변경 시 `VERSION`을 올리고 `migrate` 단계를 추가한다.

---

## 6. 채팅 기록 보관소

구현 위치는 `modules/agent_session`(`store.rs`·`saved.rs`), 스키마는 `core/contract`(소유자 `agent_session`)이며 데이터 소스는 ACP 세션 업데이트다. 지나간 대화를 턴 단위로 확정해 데스크톱·원격 등 여러 리더가 같은 기록을 이어받고, 앱을 다시 켜도 같은 기록을 본다.

### 턴과 항목 구조

프롬프트 하나가 턴 하나다. 항목(`AgentEntry`)은 ACP 업데이트를 그대로 옮긴 것이며 화면을 다시 해석하지 않는다.

| 종류 | 의미 |
| --- | --- |
| `user` | 보낸 프롬프트(텍스트·첨부 경로) |
| `message` · `thought` | 에이전트 본문·생각 청크(연속 청크는 한 항목으로 합침) |
| `content` | 텍스트 외 블록(이미지 등) ACP 원문 |
| `tool` | 도구 호출(상태·제목·종류·위치·내용·입력·출력), 같은 id의 갱신은 같은 항목에 반영 |
| `plan` | 계획 항목 목록(갱신 시 교체) |
| `new_session` | 외부 세션 재개에 실패해 새 추론 세션으로 시작했다는 표시(이전 대화를 에이전트가 기억하지 못함) |
| `end` | 턴 끝: 멈춘 이유·토큰 사용량·소요 시간 |

### 확정 · 동시성 · 이어받기

* **확정 규칙:** 프롬프트가 끝나면(`end`) 그 턴을 확정하고 세션 폴더의 `turns.jsonl`에 한 줄 추가한다(진행 중 턴은 `pending.json`, 세션 정보는 `meta.json`). 확정 턴은 바뀌지 않는다. 누적 줄 수가 `chat.historyLines`를 넘으면 오래된 턴부터 버리고(최신 1턴 유지), 파일에 남은 턴이 보관 턴의 두 배를 넘으면 파일을 다시 쓴다. 새 세션으로 기록을 비우면 `epoch`를 올린다.
* **동시성 (단일 작성자 · 다중 리더):** 세션이 33 ms 간격으로 변경을 모아 확정 턴·진행 중 턴·`epoch`·`seq`·상태를 한 버전으로 발행한다. 본문 변화가 없으면 진행 중 턴을 공유하고, 다른 독자가 보유하지 않은 턴은 `LivePatch`로 갱신한다. 보유 중인 버전은 변경하지 않는다. 구독자는 연결마다 탭을 등록한 뒤 커서로 읽고 마지막 화면이 떠날 때 해제한다. 재접속 시 등록과 조회를 반복한다.
* **이어받기 프로토콜:** 리더가 `ChatCursor { epoch, turn, tail }`로 읽으면 `ChatUpdate`로 그 턴 이후의 확정 턴, 보관 중인 가장 오래된 턴 ID `first`, 새 `seq`, 변경된 진행 중 턴(`tail`) 또는 항목별 갱신(`patch`)을 받는다. `epoch`가 다르면 리더는 가진 턴을 버리고 새로 받으며, `first`보다 앞선 턴은 용량 초과로 삭제된 것으로 본다.
* **채팅 화면:** `ChatWindow`를 지정한 최초 조회와 `before` 이전 조회는 최신순으로 최대 8턴을 골라 시간순으로 반환한다. 이전 페이지는 현재 커서를 바꾸지 않는다. 같은 진행 턴을 가진 화면에는 기준 `seq` 뒤에 바뀐 항목의 위치와 값을 보낸다. 마지막 항목이 답변이나 생각이면 각 화면은 `window.text`에 인덱스·종류·UTF-8 바이트 수를 담는다. 호스트는 해당 항목에서 이어진 문자열만 `patch.append`로 보내며, 화면은 기준이 어긋나면 스냅샷을 다시 읽는다. 접힌 상세 본문은 펼칠 때 생성한다. 확정 턴은 피드 위아래로 3화면을 더 렌더링하고 여유가 1화면 미만이면 범위를 갱신한다. 위쪽에 4화면 미만이 남으면 이전 기록을 요청하고 스크롤이 끝나면 8화면보다 먼 과거 페이지를 해제한다. 프롬프트를 보내면 그 턴이 시작될 때 한 번 화면 위로 올리고 답변은 따라가지 않는다. 사용자가 아래로 스크롤해 끝 128px 안에 들면 따라가고, 위로 스크롤하면 멈춘다. 비활성 탭은 최근 확정 8턴과 진행 턴을 유지하고 24시간 뒤 화면의 기록 캐시를 비운다. 입력 초안과 첨부는 탭이 유지한다.

---

## 7. 원격 접근 & 알림

> 관련 크레이트: `integrations/web_host`(Axum HTTP/WS), `integrations/tailscale`, `integrations/nostr_signal`, `integrations/rtc_host`(webrtc-rs), `integrations/web_push`, `integrations/os_keystore`, `modules/remote_access`, `modules/notice`, `core/scheduler`, `app/host`

### 연결 방식 및 서버 바인딩

* **Private Connect:** Tailscale Serve가 루프백 포트를 tailnet HTTPS 주소로 노출하고 모바일 브라우저가 WebSocket으로 접속한다.
* **Easy Connect:** 정적 호스팅된 동일 Solid.js PWA를 열고, Nostr 릴레이로 암호화된 오퍼/답만 교환한 뒤 WebRTC DataChannel로 데스크톱에 직접 연결한다. TURN 중계는 없으며 직접 연결 실패 시 Private Connect를 안내한다(`NO_ROUTE`).
* **서버 바인딩:** 호스트는 항상 `127.0.0.1`에만 바인딩한다(기본 포트 `47831`, 충돌 시 `+9`까지 탐색). 원격 토글은 서버가 아니라 외부 노출(`RemoteExposure`)만 제어한다. 공개 인터넷 노출(Funnel)은 금지하며 사용자의 기존 Tailscale Serve 설정을 덮어쓰지 않는다(충돌 시 수동 안내).

### 주체 및 권한 모델

모든 명령 권한은 `app/host/src/lib.rs`의 `access` 표가 단일 관리하며(미등록 명령 `UNKNOWN`, 네이티브 명령은 표 제외), UI 숨김 여부와 무관하게 서버가 강제 검사한다.

| 주체 (`Principal`) | 인증 근거 및 조건 | 허용 범위 |
| --- | --- | --- |
| `local` | 프로세스 기동 시 메모리 생성 시크릿(IPC `local_session`으로 데스크톱 창에만 전달, 디스크·네트워크 미노출). 루프백 Host(`127.0.0.1:PORT`, `localhost:PORT`, 개발 시 `localhost:1420`) 및 프록시 헤더(`Forwarded`, `X-Forwarded-*`, `Tailscale-User-*`, `X-Real-IP`, `Via`) 부재는 허용 진입점만 좁히며 시크릿 없이 `local` 불가 | 전체 권한 + 원격 설정·승인·철회·권한 변경 |
| `device` | 등록된 공개키로 검증되는 이 연결의 챌린지 서명. Private Connect 활성 + 노출 Host 일치, 또는 Easy Connect 활성 + 기기에 바인딩된 Peer 키 일치 | 승인 시 부여된 `Scope` (`view ⊂ manage`) |
| `anonymous` | 미인증 | 공개 명령(`pair_claim`, `pair_collect`)만 |
| `agent` | 루프백(프록시 헤더 없음) + 좌석 세션이 자기 에이전트 프로세스에만 넘긴 자격 정보(연결마다 새로 발급, 메모리만, 상수 시간 비교). Origin 없는 연결은 이 경로에서만 허용(브라우저는 항상 Origin을 보냄) | `xhana` 명령(`Access::Agent`)만. 이벤트·공개 명령도 받지 않음 |

* **권한 세부 분류:**
* `view`: 화면·기록·설정·사용량·Git 조회, 본인 기기 푸시 구독·시험 전송.
* `manage`: PC 폴더 탐색(`host_folders`: 홈·드라이브·현재/상위 폴더·하위 최대 100개), 터미널 시작·입력·닫기·링크, 에이전트 세션 시작·재개·프롬프트·취소·권한 응답·설정·첨부·링크·프로바이더 추가, 설정·배치·레이아웃·이력 저장, 사용량 재조회, Git 폴더·기준·브랜치 변경·fetch.
* `local`: 원격 접근 제어(Private/Easy 토글, QR, 코드, 요청 승인/거절, 기기 목록·권한 변경·철회).


* **입력 주도권 & 권한 변경:** 세션별 마지막 입력자가 5초간 주도권을 가지며, 그 사이 타 기기·PC 입력은 `held`로 거절된다(크기 조절 제외). 기기 권한 변경(`remote_set_scope`) 시 해당 연결을 `4008`로 닫아 즉시 새 권한으로 재로그인시키고, 철회 시 `4001`로 닫아 재접속을 차단한다.

### 보안 및 리소스 한도

* **HTTP/WS 방어:** Host 허용 목록 검사(DNS 리바인딩 차단, 불일치 시 `421`), 프록시 헤더가 붙은 루프백 Host 요청 거절(`421`: Tailscale Serve는 TLS SNI로 경로를 고르고 클라이언트 Host를 그대로 넘기므로 tailnet 기기가 `Host: 127.0.0.1:PORT`를 보낼 수 있다. Serve가 늘 붙이는 `X-Forwarded-Host`와, 들어온 것은 지우고 다시 붙이는 신원 헤더로 가려낸다. 헤더를 붙이지 않는 전달자(TCP 포워드, Host를 바꾸고 아무것도 안 붙이는 프록시)는 서버가 구분할 수 없으므로 루프백 판정은 시크릿을 받는 자리만 좁힐 뿐 권한이 아니다), `Host`가 둘 이상인 요청 거절, WS Origin 일치 검증(원격은 `https://<이름>`), 쿠키 미사용(CSRF 대상 없음), 모든 응답에 `CSP`·`nosniff`·`DENY`·`no-referrer` 적용.
* **Peer 방어:** HTTP를 거치지 않으므로 서명된 Nostr 키와 SDP 내 DTLS 지문으로 상대를 검증한다.
* **연결 한도:** 동시 연결 64개, 최대 메시지 16 MiB, 연결당 동시 명령 32개, 송신 대기열 256건(초과 시 `4008` 종료 후 클라이언트 재연결·재조회).

### 프로토콜 및 상태 동기화

* **핸드셰이크 & 메시지:** 호스트가 연결마다 `challenge{nonce, version}`(nonce는 128비트 hex, 화면이 없는 호스트의 `version`은 null)를 먼저 보내고, 클라이언트 `hello{credential}` → `welcome{principal, rejected, name}`(`name`은 호스트 컴퓨터 이름, 인증된 연결에만 전달하고 그 외에는 null. 기기는 이를 저장해 오프라인에서도 표시하며 표시 순서는 별명 → `name` → 공개키 앞자리). 성공 응답은 `web_host`가 결과를 응답 버퍼에 직렬화하고 호출 id를 붙인다. 이벤트는 수신자가 있을 때 한 번 직렬화해 전송 큐 간에 공유한다. `call{id, name, args}` → `reply{id, ok|err}`, 서버 푸시 `event{name, data}`(이름·권한·데이터 일반형 봉투로 Watchdog 등 확장 가능).
* **버전:** 문자열 하나이고 출처는 `app/tauri.conf.json`의 `version` 하나다. 화면을 빌드할 때 `writeBundle.ts`가 파일 목록(`bundle.json`)과 `index.html`(`data-version`)에 적고, 호스트는 목록에 적힌 것을 말하며, 페이지는 자기에게 적힌 것을 읽는다(`services/host/version.ts`, 웹게이트는 연 화면의 것을 자기 페이지에 적는다). 비교는 같냐 다르냐뿐이고 휴대폰과 데스크톱이 같은 함수를 쓴다. 다르면 화면은 그 호스트에 `app_update`밖에 부르지 못한다. 버전이 같으면 내용이 달라도 같은 것이다. `pnpm tauri dev`가 켜질 때 하는 화면 빌드(`pnpm build:dev`, vite 모드 `dev`)만 뒤에 `+dev.<파일 목록의 해시>`를 붙이며, 앱 코드는 이를 구분하지 않는다. 개발 중 고친 화면을 휴대폰에서 보려면 `pnpm build:dev`를 다시 돌리거나 다시 켠다.
* **공개 릴리스:** `app/tauri.conf.json`의 `version`을 올려 `release` 브랜치에 푸시하면 `.github/workflows/release.yml`이 Windows·macOS(칩마다)·Linux용을 빌드해 초안 릴리스에 올린다. 초안을 사람이 공개할 때까지 설치본은 새 버전을 보지 못한다. 버전이 공개된 것보다 높지 않으면 멈추고(`0.9.1-alpha` < `0.9.1`), 같은 버전의 초안은 새 빌드로 바꾼다. 앱이 업데이트를 받는 저장소(`plugins.updater.endpoints`)에서는 서명 키(환경 `release`의 `TAURI_SIGNING_PRIVATE_KEY`·`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`)가 없으면 실패하고, 포크는 서명과 `latest.json` 없이 빌드한다. 파일 이름에 버전이 없어 `releases/latest/download/DliteLoom-<플랫폼>.<확장자>` 주소가 늘 최신이다. 번들은 스스로 바뀔 수 있는 것만 만든다(NSIS, app·dmg, AppImage). macOS 앱은 공증 없이 임시 서명(`signingIdentity: "-"`)만 한다.
* **단절 & 갱신:** 오프라인 중 입력은 자동 재전송하지 않는다(`OFFLINE`, 사용자 재전송). 종료 코드: `4001`(등록 해제됨: 기기가 키를 버림), `4008`(느림/재로그인. 들어온 길을 껐을 때도 이것이라 기기는 등록된 채로 남음), `4010`(같은 기기의 다른 창이 연결함: 사용자가 "여기서 사용"을 누를 때까지 다시 연결하지 않음), `1001`(서버 종료). 호스트가 직접 준 페이지는 호스트의 버전이 자기와 다르면 입력 초안을 유지한 채 1회 새로고침한다.
* **배치·프리셋 낙관적 잠금:** `workspace_layout`·`load_preset`은 `[버전, 데이터]`를 반환한다. 저장은 `storage_io`의 `Revision` 일치 시에만 허용하며 불일치 시 `STALE`을 반환한다. 성공 시 `workspaces-changed`·`presets-changed`로 버전을 전파하고, 클라이언트는 재연결·통지 시 최신 상태를 읽되 미저장 프리셋 편집은 보존한다. 프리셋은 편집이 확정될 때(텍스트 입력칸의 포커스 이탈, 그 밖의 변경은 즉시) 자동 저장되고, 저장은 한 줄로 직렬화되어 각자 아직 뒤처졌을 때만 쓴다. 종료는 대기 중인 저장을 마친 뒤에만 진행한다.

### Easy Connect 협상 · 호스팅

* **시그널링:** Nostr `kind 25050`(임시 이벤트, `p` 태그=수신 키), 본문 NIP-44 v2 암호화. 데스크톱은 서명·수신 키·`±120초` 신선도·이벤트 ID 중복(최근 4096개)을 검증한다. 미등록 키·무효 티켓은 거부한다(`DENIED`, 거절 응답 분당 10회 제한; 수락 분당 30회 제한은 통과 오퍼만 카운트).
* **교환 형식:** `{v:1, type:"offer", session, sdp, ticket?}` → `{v, type:"answer", session, sdp}` 또는 `{v, type:"error", session, code}`(`OUTDATED`·`DENIED`·`BUSY`·`REMOTE_OFF` 등). 후보를 다 모을 때까지 기다리는 쪽은 없다: 기기는 릴레이 하나가 열리는 대로 오퍼를, 데스크톱은 받는 대로 답을 보내고, 그 뒤에 찾은 후보는 `{v, type:"candidates", session, candidates}`로 뒤따라 보낸다(0.1초 안에 찾은 것끼리 묶음, 메시지당 32개). 한 번씩만 주고받는 런타임 사이 연결만 SDP에 후보를 다 담는다(최대 5초).
* **켜져 있는지 묻기:** `{v:1, type:"ask", session}` → `{v:1, type:"here", session, version}`. 오퍼와 같은 릴레이·암호화를 쓰고 WebRTC 연결은 만들지 않는다. 데스크톱은 등록된 기기의 물음에만 답하고 나머지는 없는 것처럼 둔다. 기기는 릴레이가 열려 물은 때부터 3초 안에 답이 없으면 "응답 없음"으로 보이되, 늦게 온 답도 12초까지는 듣고 켜진 것으로 고친다.
* **켜졌다고 알리기:** 데스크톱은 릴레이에 붙을 때마다(켜짐, 잠자기에서 깸, 릴레이 재접속) 그 릴레이로 등록된 기기마다 `{v:1, type:"up"}`을 한 번 보낸다. 답이 없던 데스크톱을 기다리는 기기만 듣고, 들으면 바로 연결한다(`keepLink.ts`의 `listen`).
* **살아 있는지 아는 네 가지:** 저마다 자기가 본 것만 말하고, 다른 것의 상태를 바꾸지 않는다.

  | 이름 | 무엇을 보는가 | 때 | 하는 일 | 말하지 않는 것 |
  | --- | --- | --- | --- | --- |
  | 릴레이 핑(relay ping, `nostr_signal`) | 이 데스크톱이 릴레이에 붙어 있는가 | 15초마다, 5초 안에 답이 없으면 죽음 | 그 릴레이 연결만 다시 맺는다 | 다른 기기, 이미 열린 직결 |
  | 직결 핑(link ping, WebRTC가 하고 `rtc_host`가 듣는다) | 이어진 상대와 아직 이어져 있는가 | 2초마다, 30초 답이 없으면 끊김 | 연결을 닫는다. `xhana`의 `NOT_CONNECTED`와 `peers`의 `offline`이 이것이다 | 상대가 꺼졌는지 |
  | 상태 질문(`ask`·`here`, `presence.ts`) | 부르면 답하는가 | 목록을 열 때 한 번 | 목록의 상태 점 | 명령이 닿는지. 목록 말고는 읽지 않는다 |
  | 수신 확인(receipt, `runtime_link.rs`) | 보낸 명령을 상대가 받았는가 | 30초 | 없으면 `UNCONFIRMED`·`START_UNCONFIRMED`: 갔는지 모른다 | 연결과 기기의 상태 |
* **실려 오는 값:** 릴레이 핑은 아무것도 싣지 않고, 직결 핑은 앱에 오지 않는다. `ask`는 답에 되돌려 줄 `session`만, `here`는 거기에 `version`만 싣는다. 등록되지 않은 키의 말은 등록하려는 오퍼 말고는 쓰지 않는다. 다른 컴퓨터가 말한 버전은 `isVersion`(글자·숫자·`.+-`, 64자)이 아니면 없는 것으로 보고, 이름은 제어 문자를 뺀 40자, 오류 코드는 아는 것만, 런타임 이름은 `RuntimeIdentity::is_plain`인 것만 받는다. 모두 글자로만 그리고 어느 것도 실행하지 않는다. 모르는 필드는 버린다.
* **시도의 한도(`easy.ts`):** 릴레이 열림 3초, 데스크톱의 답 3초, 채널 열림 4초다. 넘기면 그 단계의 이유(`NO_RELAY`·`NO_ANSWER`·`NO_ROUTE`)로 끝나고, 이어서 실패할 때마다 두 배(최대 네 배)가 되어 느린 망은 다음 시도에서 붙는다. 릴레이는 임시 이벤트를 받을 사람이 있는지 알려 주지 않으므로 데스크톱이 꺼진 것은 답이 없는 것으로만 안다. 잠자기에서 깬 뒤처럼 릴레이 소켓이 말없이 끊긴 것은 릴레이 핑으로만 안다.
* **DataChannel & 복구:** 채널명 `preset`, 16383바이트 조각 + 연속 플래그 1바이트로 분할 전송(최대 16 MiB). 서버 종료 시 `{"t":"closed", code}` 선행 전송. 피어 최대 16개, 키당 연결 1개(새 채널이 열리면 `rtc_host`가 기존 것에 `4010`을 알리고 닫음; 열리지 못한 시도는 기존 연결을 건드리지 않음), 열림 대기 30초. 기기는 `disconnected`인 채 8초 동안 아무것도 오지 않으면 연결을 버린다(`rtcWire.ts`). 재시도는 `keepLink.ts`를 따른다.
* **데스크톱이 주는 화면 (Easy Connect):** 공개 사이트에는 화면이 없다. 웹게이트(`ui/webgate/webgate.ts`)만 있고, 화면은 늘 접속하는 데스크톱과 같은 빌드의 것이다. 데스크톱은 연결의 첫 메시지 `challenge`에서 자기 버전을 알리고, 기기는 `asset{path, at}` → `asset{path, at, size, data}`(128 KiB 조각, deflate)로 파일을 받는다. Peer 연결에서는 `hello` 전에도 답한다. 화면의 이름은 이 `version` 하나뿐이다.
* 열기(`webgate.ts`): 웹게이트는 화면이 열린 뒤에도 페이지에 남아 데스크톱 연결을 유지한다. 보관된 화면이 있으면 비교와 네트워크 없이 연다. 열리지 않은 화면은 파일까지 버린다: 보관된 것이었으면 페이지를 다시 열어 새로 받고, 방금 받은 것이었으면 사용자에게 알린다. 파일 이름에 내용의 해시가 있으므로 공식 화면의 파일은 모두 한 폴더(`b/`)에 두고, 이름이 같으면 다시 받지 않는다. 등록부터는 화면이 한다.
* 처음 뜨는 것(`webgate.ts`의 `PAGES`): 표 하나를 위에서부터 보고 처음 맞는 줄을 띄운다. ① 폰·태블릿의 브라우저(주 입력이 손가락이고 설치한 앱이 아님) → 설치 안내, ② 링크를 들고 있음 → 그 데스크톱에 연결해 등록, ③ 등록된 데스크톱이 있음 → 연결, ④ 아무것도 없음 → 데스크톱 추가. 컴퓨터의 브라우저는 ①에 걸리지 않아 앱과 같다. 화면끼리는 서로 모른다: 사실이 바뀌면(링크를 받음, 등록이 끝남) 페이지를 다시 열어 표를 다시 본다. "설치했음"이나 "닫았음"은 저장하지 않는다.
* 연결과 기기 선택(`webgate.ts`의 `tell`·`show`): 여는 것과 연결하는 것은 따로다. 데스크톱에 닿을 때까지 웹게이트의 화면이 보관된 화면 위에도 떠 있고, 닿으면 물러난다. 로고와 기기 이름뿐이며, 이름을 누르면 등록된 데스크톱이 상태 점과 함께 펼쳐지고 고르면 시도 중이라도 바로 그 데스크톱으로 페이지를 다시 연다. 실패하면 같은 화면에 이유와 "다시 시도", 그 아래 다른 데스크톱을 더하는 "QR 촬영"이 더해지고, 떠 있던 화면에서도 연결 시도가 실패하면 다시 덮는다. 상태 점은 `presence`가 준 값이고, 펼칠 때 다른 데스크톱에 한 번 묻는다. 계속 다시 연결하는 것은 고른 데스크톱뿐이다. 옮길 때 화면이 저장하지 못한 것이 있어도 옮긴다. 화면이 스스로 띄우는 시작 화면(`shared/components/StartScreen`)과 같은 스타일을 써서 바뀌는 것이 보이지 않는다. 웹게이트의 스타일 이름은 `webgate_`로 시작해 버전이 다른 화면의 토큰과 섞이지 않는다.
* 처음 여는 데스크톱: 마지막에 고른 것이다. 데스크톱이 직접 주는 페이지(데스크톱 창, Private Connect)의 새 창은 그 데스크톱에서 시작한다. 웹게이트에서는 고르거나 새로 등록하면 목록(`loom.targets`)의 맨 앞으로 오고(`selectTarget`), 새 창은 맨 앞에서 시작한다. 창마다의 선택은 그 창의 `loom.selected`가 새로고침 동안 지킨다.
* 교체(`webgate.ts`의 `follow`): 규칙은 하나다. 데스크톱이 말한 버전이 지금 화면의 것과 다르면 첫 화면에 필요한 파일(`first`)을 받아 그것을 열고, 나머지를 뒤에서 받는다. 처음 여는 것도, 데스크톱 업데이트도, 다른 데스크톱으로 옮기는 것도 같다. 떠 있는 화면은 그동안 "버전 불일치로 앱 버전 동기화중."을 띄우고 기다린다. 연결될 때마다, 그리고 화면이 다시 보일 때마다(목록을 다시 읽으며 연결이 살아 있는지도 확인) 비교하고, 실패하면 5초 뒤 다시 한다. 데스크톱이 화면을 주지 못하면 버전이 다른 떠 있는 화면도 덮고 이유와 "QR 촬영"을 보인다. 떠 있던 화면은 쓰던 글과 첨부를 남기고 물러난다(`leave`). 아직 오지 않은 파일은 서비스 워커가 웹게이트에 부탁해 먼저 받는다.
* 서명: 버전을 비교한 뒤 화면을 받는 단계의 규칙이다. 받은 코드는 사이트의 권한(등록된 모든 데스크톱의 키)으로 돌기 때문에 앱 업데이트와 같은 키로 서명된 목록만 바로 연다. 빌드와 주소에 따른 예외는 없다. 그 서명이 없거나 맞지 않으면 웹게이트가 묻고("그냥 사용" 뒤에 한 번 더), 두 번 다 허락해야 파일을 받기 시작한다. 답은 그 페이지에서 그 버전에만 쓰고 저장하지 않는다: 연결이 끊겼다 이어지면 다시 묻지 않고, 페이지를 새로 열거나 다른 서명 없는 화면이 오면 다시 묻는다. 허락한 화면의 파일은 준 데스크톱의 폴더(`b/<데스크톱 공개키>/`)에 따로 두고, 다음에 열 화면으로 기억하지 않는다. 그래서 같은 버전이라고 말하는 다른 데스크톱에서 열리지 않는다. 취소하면 연결을 놓고 등록된 다른 데스크톱으로 넘어간다(`passOver`). 공식이든 아니든 SHA-256이 목록과 맞는 파일만 쓰며, 안 맞으면 묻지 않고 다시 받는다. 서명은 `pnpm build`와 `pnpm build:dev`가 `TAURI_SIGNING_PRIVATE_KEY`가 있을 때 한다(`signBundle.mjs`).
* 사이트 빌드: 웹게이트는 자기 페이지와 설정(`ui/webgate/index.html`·`vite.config.ts`)으로 따로 빌드된다. `ui/webgate`는 `shell`과 나란한 두 번째 진입점이며 `services`, `shared/tokens`와 시작 화면·상태 점의 스타일(`StartScreen.css`·`Led.css`), 순수 DOM 화면(`InstallGuide`·`AddDesktop`), `shared/platform`만 import하고, 어느 것도 이것을 import하지 않는다(`pnpm build:webgate` → `dist-site/`). `wrangler deploy`가 이 명령을 스스로 돌려 그 결과만 올린다. `pnpm build`(`dist/`)는 데스크톱에 담기는 화면이다. 데스크톱 창과 Private Connect는 데스크톱이 직접 주는 화면을 쓰므로 웹게이트를 거치지 않는다.
* **영구 고정:** `challenge`·`hello`·`welcome`·`asset`·`call`·`reply` 메시지와 명령 `app_update`(버전이 다른 기기가 부를 수 있는 유일한 명령), Easy Connect 봉투(`ask`·`here` 포함)와 DataChannel 분할 형식, `bundle.json`의 모양, `loomWebgate`(연결 `KeptLink`·`LinkUser`·`Wire`, `leave`, 기기 상태 `presence`)·`loomInstallPrompt`, QR 링크의 조각 이름(`h`·`t`·`r`·`n`), 서비스 워커의 `loomMissing`, 브라우저 저장소의 `loom.targets`·`loom.uiBundles`·`loom.hostName.*`·`loom.hostAlias.*`·기기 키·`loom-ui` 캐시 주소, 사이트의 `plugin-frame.html`은 공개 뒤 바꾸지 않는다. 서로 다른 버전의 웹게이트·화면·데스크톱이 함께 쓴다.
* **개발 앱 분리:** 디버그 빌드(`loom_host::DEV`)는 식별자·키 저장소 이름 `xhana.dlightloom.dev`(앱 데이터·웹뷰 데이터·서명 키), 기본 포트 `47841`, 실행 파일 `DliteLoom-dev`를 쓴다. Easy Connect 사이트는 설치된 앱과 같고, 휴대폰에는 별도의 데스크톱으로 등록된다. Tailscale Serve의 443은 하나뿐이라 두 앱 중 하나만 Private Connect를 쓸 수 있다.
* **정적 사이트 배포:** 웹게이트의 빌드(`dist-site/`, 상대 경로)를 그대로 호스팅한다. `webgate` 브랜치 푸시 시 Cloudflare Workers Builds가 `wrangler.jsonc`(Worker `dliteloom`, 정적 파일 + 스크립트 `infra/site_worker/index.js`, 미존재 경로 404)로 공식 주소 `[https://app.dliteloom.com/](https://app.dliteloom.com/)`(`loom_host::OFFICIAL_SITE`)에 배포한다. 자체 호스팅 주소는 빌드 시 `LOOM_EASY_SITE`로 정한다. 기본 릴레이는 `damus`·`nos.lol`·`primal`.
* **제보 중계 (`POST /report`):** 사이트의 유일한 스크립트다. 데스크톱의 `report_relay`가 보낸 제보를 Discord 웹후크(Worker 시크릿 `DISCORD_REPORT_WEBHOOK`, 앱에는 없다)에 임베드 하나(종류별 제목·색, 글, 버전, 기기 정보 코드 블록)와 이미지 첨부로 넘긴다. IP당 분당 3건(rate limit 바인딩 `REPORT_LIMIT`, 넘으면 429), 본문 9 MiB, 이미지 10장, 글 4000자. 멘션은 막는다(`allowed_mentions.parse = []`). 답: 204 전달, 400 형식, 413 크기, 429 제한, 502 Discord 실패.

### 페어링 · PWA 설치 · Web Push

* **Easy Connect 페어링:** QR(`사이트#데스크톱키&티켓&릴레이&이름`)을 열면 URL 조각을 저장소로 옮긴 뒤 주소에서 제거하고 티켓으로 협상한다(1회용 승인 요청). 승인·거절 후 티켓은 폐기하며 이후 기기 키로 재접속한다. 다른 데스크톱을 더하거나 티켓이 끝났을 때는 앱 안에서 QR을 찍는다(연결 중에는 사이드바 아래 모바일 버튼, 연결 실패 화면에서는 "QR 촬영"). 링크 붙여넣기는 카메라가 없을 때의 방법이다. 티켓만으로는 등록되지 않는다: 승인(`remote_approve`)은 데스크톱 창만 부를 수 있다.
* **폰의 첫 등록:** 폰은 QR을 브라우저로 연다(설치한 앱이 있는 Android는 앱으로). 브라우저에서는 등록하지도 연결하지도 않고 설치 안내만 띄우면서 링크를 5분짜리 쿠키(`Secure`·`SameSite=Strict`)에 둔다(`ui/webgate/handOver.ts`). Android의 앱은 브라우저와 쿠키를 같이 쓰고, iOS는 17.2부터 홈 화면에 추가할 때 쿠키만 앱으로 복사한다. 앱은 열릴 때 쿠키를 꺼내 지우고 그 링크를 `adoptLink`에 넘긴다. 넘어온 것이 없으면 데스크톱 추가 화면이 뜬다. 쿠키는 그동안 이 사이트로 가는 요청에 실린다.
* **Private Connect 페어링:** 자격 정보 없는 주소 QR 스캔 → 홈 화면 추가 → 앱에서 6자리 코드·기기명 제출 (기기가 만든 키쌍의 공개키 동봉) → 데스크톱에서 권한 선택 후 승인 → 기기 id 1회 수령, 이후 연결마다 챌린지 서명.
* **비활성 정리:** Private Connect 해제 시 Tailscale 연결 종료, Easy Connect 해제 시 Peer 연결·티켓 제거, 둘 다 해제 시 코드·대기 요청 전체 삭제.
* **설치 안내:** 브라우저가 설치 창을 줄 수 있으면 버튼, 아니면 따라 할 순서와 "Chrome이나 Safari에서 열어 주세요"를 보여 준다(앱 안 브라우저는 설치할 수 없다). 앱에 들어온 뒤에는 묻지 않고, 설정 → 기기에만 설치 카드가 있다.
* **Web Push 알림:** 설정의 "알림" 섹션에서 기기는 구독 활성화(권한 요청 및 데스크톱 VAPID 공개키 등록·교체)와 자기 기기 시험 전송을, 데스크톱은 전체 활성 기기 시험 전송을 제공한다. `public/sw.js`가 알림 코드를 문구로 렌더링하며(잠금 화면 민감 내용 미노출, 에이전트 알림만 그 글) 클릭 시 앱을 연다. 알림 칸에는 사용자·에이전트가 걸어 둔 알림 수를 보인다. iOS/iPadOS는 홈 화면 추가 앱(16.4+)에서만 수신한다.
