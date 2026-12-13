# DliteLoom — 아키텍처 인스턴스 문서

메타 규칙은 재서술하지 않는다. 이 문서는 프로젝트 고유 선언만 담는다.

## 1. FSA 인스턴스 (pin: FSA v2)

- **세그먼트 사전 (3-2):** 백엔드는 Rust 단일 언어 → 세그먼트 계층 프로젝트 전역 생략(3-5). `ui/`는 TypeScript 별도 트리(3-1 면제).
- **core 계층 (4-3):** storage_io의 AppData는 앱 데이터 루트를 받아 Record별 경로를 제공한다. `core/contract`의 FileProbe(소유자 loom_file)는 파일 여부 조회 계약, BundleFile(소유자 skill_bake)은 출력 상대 경로와 완성된 바이트의 계약이다. QuotaSource(소유자 quota)는 에이전트별 잔여 사용량 창(기간 키 five_hour·seven_day 등, 적용 모델 범위, 사용률, 초기화 Unix 초)을 읽는 계약이고, 읽기에 비용이 있어 요청 때만 읽을 에이전트를 소스가 `on_request`로 밝힌다. `Agent`는 에이전트 목록의 유일한 출처로 키, 제품 이름, 셸 실행 이름(launchers)과 실행 명령에서 에이전트를 찾는 순수 함수를 가진다. 에이전트 추가는 이 열거형과 QuotaSource 구현의 읽기 방법만 고치면 된다. Repository(소유자 git)는 로컬 저장소의 루트·HEAD·브랜치·커밋 범위·층(커밋/스테이징/작업 트리)별 변경 파일과 파일별 hunk를 읽고 브랜치를 전환·생성하는 계약이다. `Settings`(소유자 policy)는 사용자 설정의 타입 값이다. 채팅 기록 프로토콜(소유자 terminal)은 `ChatEntryKind`(user·agent·fold·note·status), `ChatOrigin`(terminal·chat·engine), `ChatInput`·`ChatEntry`·`ChatTurn`·`ChatHistory`·`ChatCursor`·`ChatUpdate`로, 화면·전송 방식과 무관하게 이어받기 갱신을 주고받는 형식이다(§6). `Scope`(view ⊂ input ⊂ manage)·`Principal`(anonymous·device·local)·`Access`(public·device(scope)·local)는 호스트 명령의 권한 판정 형식이고(소유자 remote_access), `Principal::allows`가 유일한 판정이다. `RemoteExposure`(소유자 remote_access)는 루프백 포트를 원격 기기가 닿는 HTTPS 주소로 노출·철회하는 계약이며 실패를 `ExposeError`(Missing·Stopped·NoHttps·Taken·Public·Failed)로 돌려준다. `Reach<K>`(Local·Remote·Peer(키))는 연결이 들어온 길이고(소유자 remote_access), `Link`는 텍스트 메시지를 주고받고 닫는 연결 하나의 계약이다(소유자 web_host): WebSocket과 WebRTC DataChannel이 같은 세션·핸드셰이크·권한 검사를 쓴다. `PushTransport`(소유자 push)는 VAPID 키 만들기·공개 키 계산·구독 검사(`accepts`)·Web Push 전송 계약이고, 구독은 `PushTarget`(endpoint·p256dh·auth), 결과는 `PushSent`(Delivered·Gone·Refused·Failed)다. AgentSessions(소유자 terminal)는 셸 프롬프트에서 시작된 에이전트 세션(폴더, 시작 Unix ms)을 그 CLI가 쓰는 로그에서 찾아 마지막으로 기록된 모델·effort와 그 줄의 시각, 그리고 로그의 프롬프트마다 이어진 도구 호출(`AgentCall`: 이름, 입력, 결과)을 돌려주는 계약이다.
- **core/policy (loom_policy):** 사용자 설정의 키 목록(`KEYS`: 점 표기 키, 종류, 기본값, 한도), `settings.json` 형식(버전, 중첩 객체), 앱 하나의 살아 있는 저장소 `loom_policy::store()`를 소유한다. 읽기는 관대하다: 없는 키·타입이 틀린 키는 기본값, 범위 밖 숫자는 가까운 한도로, 모르는 키(새 버전이 쓴 것 포함)는 파일에 그대로 둔다. 파일이 JSON이 아니면 기본값을 쓰고 화면에 알리며, 저장하면 새로 쓴다. 변경은 파일 쓰기가 성공한 뒤에만 현재 값이 되고 구독자에게 알린다.
- **모듈:** `modules/remote_access`(loom_remote)는 원격 접근 켬/끔과 등록 기기(`remote.json`: 토큰은 SHA-256만), 페어링 코드(6자리·5분·5회·한 번만, 분당 10회 요청), 승인 대기 요청(5분·4개), 기기 토큰 인증(미사용 30일 만료, 기기 32개, 상수 시간 비교), 주소 QR(SVG)을 소유한다. Easy Connect는 켬/끔과 데스크톱 Nostr 키(`easy_key`), 사이트 주소(`easy_site`, https 또는 localhost만), 릴레이 목록, 연결 티켓(128비트·5분·페어링 코드로는 한 번만), 협상 요청 수락(`admit`: 분당 30개, 등록 기기의 키이거나 살아 있는 티켓, 오퍼 SDP에 sha-256 지문 필수)을 가진다. 기기 토큰은 처음 Peer로 인증할 때 그 키에 묶이고 이후 Peer 연결에서는 그 키로만 통한다. 저장은 파일 쓰기가 성공한 뒤에만 적용한다. 두 방식이 모두 꺼져 있으면 어떤 기기 토큰도 통하지 않는다(Tailscale 연결은 Private Connect가, Peer 연결은 Easy Connect가 켜져 있어야 함).
- **모듈:** `modules/push`(loom_push)는 알림을 소유한다: 이 컴퓨터의 VAPID 키(`push.json`의 `vapid`, 비밀, 처음 쓸 때 만듦), 구독(소유자 = 기기 id 또는 `desktop`, 같은 endpoint는 교체, 소유자당 4개·전체 64개), 시험 알림(분당 6번, 기기는 자기 구독에만, 데스크톱은 전부), 푸시 서비스가 사라졌다고 한(404·410) 구독 삭제. 푸시 내용은 코드(`{"kind":"test"}`)뿐이고 글은 기기의 서비스 워커가 만든다. 명령을 싣지 않는다.
- **모듈:** `modules/git`(loom_git)은 작업 폴더의 git을 층 스택(위에서부터 작업 트리 → 스테이징 → 기준에 없는 HEAD 커밋 최신순 50개, 맨 아래 기준)으로 조립하고, 사용자가 고른 작업 폴더·저장소별 기준(`git-view.json`)과 브랜치 전환·생성 요청을 소유한다. 기준은 사용자가 고른 값, 없으면 현재 브랜치의 upstream, 그것도 없으면 커밋 층 없음.
- **모듈:** `modules/workspace`(loom_workspace)는 사이드바 배치(`workspaces.json`)를 소유한다. 워크스페이스 = 작업 폴더 하나(없으면 홈)와 그 아래 탭 목록, 탭 = 터미널 세션 하나(탭 id가 세션 키). 워크스페이스 32개·워크스페이스당 탭 16개, 탭 id는 모든 워크스페이스에서 유일. 재시작 후에는 배치만 복원하고 셸은 탭을 처음 열 때 새로 시작한다.
- **모듈:** `modules/skill_bake`가 내장 YAML·Markdown 템플릿과 문서 시드(생성 섹션 덧붙이기·프리셋 꼬리 교체), 원본 블록 구간, 그래프 규칙(`graph-rules.json`: 하위 스택 호스트·역할당 모델 수·연결 금지·쌍 유일·오케스트레이터 판정), 프로젝트 입력과 문서별 출력·진단 형식 및 순수 변환을 소유한다. 진입점(Entry) 문서의 지시 맨 앞에는 `routing::ENTRY_RULE`(스킬 문서가 정한 형식을 따르지 않은 입력은 라우팅·위임 없이 그 세션이 직접 답함)이 구조적으로 들어간다. UI는 같은 규칙 데이터를 받아 기계적으로 적용하고, `graph-cases.json`으로 양쪽 답이 같은지 검사한다.

| 채널 | 연결 | 데이터 |
|---|---|---|
| 6-1 | modules/terminal → Shell (소유자 terminal) ← integrations/local_shell::LocalShell | 데스크톱 셸의 PTY 열기(시작 폴더, 없거나 사라졌으면 홈)·크기 조절·입출력 |
| 6-6 | app → loom_terminal::Console::open_link + loom_file::terminal_link | terminal_link, 현재 프레임의 링크 확인과 로컬 UTF-8 소스 미리보기(2 MiB) 또는 HTTP(S) 브라우저 열기 |
| 6-6 | app → storage_io::AppData → loom_file::read_seeded_json + loom_terminal::load_patterns | terminal-patterns.json v1, 첫 세션 시작 시 앱 데이터 폴더에 기본값 생성. notices·options·navigation·answers는 상호작용을 인식하는 Rust 정규식 배열이며(에이전트 실행 명령 인식은 `Agent::from_command`, 예전 파일의 launchers 항목은 무시) 앱 재시작 시 적용. 읽기나 컴파일 실패 시 사용자 파일을 보존하고 내장 데이터 사용. |
| 6-6 | app → loom_terminal::Console | terminal_start·terminal_frame·terminal_input·terminal_close·terminal_rest(읽을 게 없으면 다음 셸 출력 때 `terminal-wake` 이벤트 한 번 예약), 탭 id별 세션(동시 64개, 초과 시 거절 `sessions`, 세션마다 셸·화면·채팅 속도·대기열 독립)과 터미널·채팅 공용 화면, 기록 512행, 쓰기 큐 64건(사용자 입력 초과 시 거절, 응답은 대기). terminal_start는 탭의 워크스페이스 폴더에서 셸을 시작 |
| 6-6 | app → storage_io::AppData + loom_file + loom_workspace::Layout | workspace_layout·save_workspace_layout·workspace_pick_folder, workspaces.json 읽기·저장 전 normalized(잘못된·중복 id, 상대 경로 폴더, 한도 초과, 가리키는 곳 없는 선택 제거, 비면 기본 배치) |
| 6-6 | app → storage_io::AppData + loom_file + loom_terminal::CustomAgents | agent_catalog·save_agent_entry·save_agent_choice, 채팅 드롭다운 데이터. 내장 목록은 `modules/terminal/assets/agent-launch.json`(에이전트별 실행 인자 `model`·`effort`의 `{}` 치환, 세션 안 전환 명령 `switch_model`·`switch_effort`, 모델별 effort 목록)이고 앱 업데이트로 갱신된다. 사용자가 직접 입력한 프로바이더(셸 명령 한 단어)·모델과 마지막 선택은 `agent-choices.json`(프로바이더 32개·프로바이더당 모델 64개). 값은 따옴표 없이 모든 셸에서 한 단어로 읽히는 글자(영문·숫자·`. _ - : /`, `-`로 시작 금지)만 받는다 |
| 6-6 | app → loom_terminal::Console::input(Launch) | 새 채팅 다이얼로그의 선택(프로바이더·모델·effort)으로 셸이 표시한 프롬프트(OSC 133)가 보일 때만 CLI 실행 명령을 입력(제출 출처 engine, 실행 선택과 알려진 모델·effort를 그 선택으로). 프롬프트가 아니면 `launch`, 명령줄에 못 넣는 선택이면 `choice` 오류. terminal_frame.shell_prompt가 그 프롬프트가 보이는지 알림 |
| 6-6 | app → loom_terminal::Console::input(Switch) | 채팅 드롭다운(실행 중인 에이전트의 모델·effort만, 프로바이더는 실행 중인 것)에서 고르면 보내기 전에 바로 CLI 자체 명령을 넣음: 에이전트 입력칸이 비고 화면 출력이 1.5초 멈췄을 때만(작업 중이거나 초안이 있으면 기다림). 기다리는 동안의 전송은 전환 뒤에 줄 서고, 그때부터는 입력칸이 비기만 하면 전환과 전송이 차례로 들어감(줄 사이 0.7초, 90초 안에 못 넣으면 포기). 대화 전 메뉴(폴더 신뢰·업데이트)가 떠 있으면 전송은 그 답으로 바로 가고 그 시간은 90초에 넣지 않음. 못 넣은 전송은 terminal_frame.unsent(`seq`, `texts`)로 돌려주고 UI가 입력창에 되돌림. 지금 실행 중인 선택으로 되돌리면 대기 전환을 버림. CLI에 명령이 없는 변경은 아무것도 보내지 않음. 채팅 입력과 드롭다운은 에이전트를 띄우지 않음(새 채팅의 Launch가 띄움). terminal_frame.agent에 실행 중인 선택(대기 중인 전환 포함), agent_wait에 대기 이유(`applying`·`busy`·`draft`) |
| 6-6 | app → loom_terminal::Console::follow | 셸 마크가 묶은 명령줄이 에이전트를 실행하면(채팅 전송이든 터미널 입력이든) 프로바이더는 바로, 모델·effort는 그 에이전트 로그의 첫 턴부터 terminal_frame.agent에 반영. 이 창의 마지막 실행·전환보다 오래된 로그 줄, 대기 중인 전환이 있을 때, 명령줄 한 단어가 아닌 값은 무시. 터미널에서 `/model`을 쳐도 다음 턴 로그로 따라감. 모르는 부분은 terminal_frame.agent_known으로 표시하고 화면은 기본값 대신 '알 수 없음' |
| 6-6 | app → loom_terminal::Console::chat | terminal_chat(tab, cursor), 채팅 모드 조회: 리더가 가진 커서 뒤의 굳은 턴과, 바뀌었을 때만 살아 있는 꼬리 프레임(§6). 원격 리더는 `Console::chat_reader`의 `ChatStore::read`를 같은 커서로 부름 |
| 6-6 | app → loom_terminal::Console::activity + agent_sessions::AgentLogs | terminal_activity(tab, turn), 제출 하나가 에이전트에게 시킨 도구 호출. 이 창이 기억하는 마지막 에이전트 실행(프롬프트로 돌아온 뒤에도) 이후의 제출과 로그 프롬프트를 에코와 같은 식별(공백 뺀 글자)로 순서대로 맞춤. 로그가 없거나 그 제출이 로그에 없으면(슬래시 명령, 메뉴 답) null |
| 6-6 | app → local_shell::quote_paths | terminal_drop_text, 터미널에 놓은 경로를 로컬 셸 규칙으로 인용(Windows PowerShell은 필요할 때 큰따옴표, `$`·백틱이 있으면 작은따옴표 / 그 외 POSIX·fish 작은따옴표), 공백 구분·끝 공백, 제어 문자·비 UTF-8 경로 제외. 채팅은 입력칸 커서에, 터미널은 한 번의 Paste로 넣음 |
| 6-6 | app → loom_file::dropped_documents | import_documents, 터미널 밖(편집 화면·타이틀바)에 놓은 Markdown/YAML 읽기(32개·2 MiB) |
| 6-6 | app → loom_terminal::Console::input | QueueReport로 세션별 완료보고 대기(64건·본문 합계 60 KiB, 초과 시 거절), SendReports로 클릭 시점까지의 보고를 일괄 전송. PTY 쓰기 완료 시 해당 묶음을 제거하며 terminal_frame.reports에 대기 수·진행·복원 상태를 제공한다. |
| 6-1 | modules/remote_access → RemoteExposure (소유자 remote_access) ← integrations/tailscale::Tailscale | `tailscale status --json`(Running·DNSName·CertDomains)과 `serve status --json`으로 443 자리를 확인: 비었으면 `serve --bg --https=443 http://127.0.0.1:PORT`, 이미 우리 것이면 그대로, 다른 대상이면 Taken, Funnel이면 Public으로 손대지 않음. 철회는 443이 우리 것일 때만 `serve --https=443 off`. Windows는 콘솔 창 없이 실행 |
| 6-6 | app/host → integrations/nostr_signal + loom_remote::Offer/Remote::admit + integrations/rtc_host + web_host::Host::serve | Easy Connect 배선(`app/host/src/easy.rs`): 서명·암호화가 검증된 메시지 → 오퍼 해석 → 수락 → WebRTC 답 → 서명된 답 전송 → DataChannel을 `Host::serve(link, 보낸 키)`에. 거절은 코드만 돌려보냄. 켬/끔·복원·종료 때 다시 맞춤 |
| 6-6 | app/host → web_host::Host + loom_remote::Remote | 호스트 명령 표면 전체: `loom_host::access`(명령 → 필요한 권한)와 `commands::run`(명령 → 모듈 호출). web_host가 권한을 먼저 검사(DENIED·UNKNOWN·BUSY)한 뒤 부름. 이벤트(`settings-changed` 조회 권한, `terminal-wake` 조회 권한, `remote-changed` 로컬 전용)는 권한이 닿는 연결에만 보냄 |
| 6-6 | app/host → loom_remote::Remote | pair_claim·pair_collect(공개), remote_status·remote_enable·remote_disable·remote_code·remote_requests·remote_approve·remote_deny·remote_devices·remote_set_scope·remote_revoke(로컬 전용). 끄기는 모든 기기 연결을, 철회는 그 기기 연결을 즉시 끊음(4001). 권한 변경은 그 기기 연결을 다시 로그인시킴(4008). 시작할 때 저장된 켬 상태를 복원 |
| 6-1 | modules/push → PushTransport (소유자 push) ← integrations/web_push::WebPush | RFC 8291(aes128gcm, 레코드 하나) 암호화와 RFC 8292 VAPID(ES256, 12시간, `sub`는 웹 앱 주소 `loom_host::OFFICIAL_SITE`), aws-lc-rs. 보내는 곳은 https·기본 포트·사용자 정보 없음·IP 아닌 이름이 FCM·Apple·Mozilla·Windows 푸시 서비스일 때만, 이름이 가리키는 주소가 모두 공인 IP일 때만, 그 주소로 직접 접속(TLS는 이름으로 검증), 프록시·리다이렉트 없음, 접속 5초·전체 15초, 응답 본문은 읽지 않음 |
| 6-6 | app/host → loom_push::Push + loom_remote::Remote | push_state·push_subscribe·push_unsubscribe·push_test(조회 권한, 호출한 기기의 구독만). 철회한 기기의 구독은 바로 지우고, 시험 전송 전에 만료된 기기의 구독도 지움 |
| 6-1 | skill_bake::inspect_files → FileProbe ← loom_file::NativeFiles | app이 inspect_files에 주입, 절대 경로 파일 여부·확장자 분류·공용 경로 재사용 ID |
| 6-1 | modules/quota → QuotaSource (소유자 quota) ← integrations/agent_quota::AgentQuota | Claude Code(`.credentials.json` 토큰 → OAuth usage), Codex(최근 세션 로그의 마지막 rate_limits — 파일 끝에서 거꾸로 읽다 찾으면 멈춤, 창이 모두 지났으면 `auth.json` 토큰 → wham usage), Antigravity(`agy -p /usage --output-format json`). 토큰은 읽기만 하고 갱신하지 않음 |
| 6-1 | modules/terminal → AgentSessions (소유자 terminal) ← integrations/agent_sessions::AgentLogs | app이 terminal_frame에서 Console::follow에 주입(세션당 2초마다). Codex는 `sessions/YYYY/MM/DD/rollout-*.jsonl` 중 첫 줄 `session_meta`의 cwd·timestamp가 맞는 가장 이른 세션의 마지막 `turn_context`(model·effort), Claude Code는 `projects/*/*.jsonl` 중 첫 줄들의 cwd·timestamp가 맞는 세션의 마지막 assistant 줄 `message.model`(서브에이전트·`<synthetic>` 제외, effort 기록 없음). Antigravity는 읽을 로그가 없어 모름. 찾은 파일은 기억해 이후엔 끝에서 거꾸로만 읽음. 턴별 도구 호출(요청 때만, 파일 끝 64 MiB): Claude Code는 텍스트 user 줄이 프롬프트, assistant 줄의 `tool_use`가 호출, user 줄의 `tool_result`가 id로 결과. Codex는 `user_message` 이벤트가 프롬프트, `…_call` 응답 항목이 호출, `…_call_output`이 `call_id`로 결과. 입력은 `키: 값` 줄로, 결과는 40줄·4000자까지 |
| 6-6 | app → loom_quota::Meter | quota_snapshot·quota_refresh, Claude·Codex는 마지막 조회가 5분 지났을 때만 다시 읽고 Antigravity는 요청 시에만 읽음(호출마다 구글 쪽 쿼터 갱신). 초기화 시각이 지난 창은 0%. 에이전트마다 5h·주간에서 가장 많이 쓴 창 하나씩을 summary로 표시(하단바용) |
| 6-6 | app → storage_io::AppData + loom_file + loom_policy::store | settings·save_settings(바뀐 키만, 점 표기 키 → 값), settings.json 읽기·저장과 `settings-changed` 이벤트(전체 View). 시작할 때 settings.json에 `usage.showUsed`가 없으면 예전 quota-view.json 값을 이어받아 다음 저장 때 씀(quota-view.json은 지우지 않음) |
| 6-2 | modules → loom_policy::store() | 모듈이 설정을 직접 읽음: `store().current()`(타입 값) 또는 `store().subscribe(\|s\| …)`(지금 한 번, 이후 바뀔 때마다). 채팅 기록 보관소는 캡처마다 `chat.historyLines`를 읽음 |
| 6-1 | modules/git → Repository (소유자 git) ← integrations/git_cli::GitCli | 설치된 git 실행 파일의 기계용 출력만 읽음: `status --porcelain=v2 --branch -z`, `diff`/`diff-tree --raw --numstat -z`(층별 파일, 충돌 경로 1개로 합침), NUL 구분 `log`·`for-each-ref` 서식, 통합 diff 문법(hunk 범위 수만큼 줄 읽기, 파일당 4000줄·8 MiB). 추적 안 된 파일은 `ls-files --others --exclude-standard`, 내용은 `diff --no-index /dev/null`. `GIT_OPTIONAL_LOCKS=0`(index 잠금 안 잡음), `--literal-pathspecs`, 사용자 입력 이름은 `-`로 시작 금지·`--end-of-options`, Windows는 콘솔 창 없이 실행 |
| 6-6 | app → storage_io::AppData + loom_file + loom_git::Workbench | git_overview(folder: 보이는 워크스페이스의 폴더, 없으면 저장된 작업 폴더)·git_pick_folder·git_open·git_set_base·git_files·git_patch·git_switch·git_create_branch, git-view.json에 작업 폴더와 저장소 루트별 기준 저장. 전환·생성 후 새 스택 반환, git의 거절은 GIT_REFUSED + git 원문 |
| 6-6 | app → loom_file::Files + skill_bake::Document::validate | open_project·save_project, .loom v1~v3 읽기, v3 저장 (그래프·메시지·위치·ID 카운터·선택적 스크립트 본문·공용 파일 reference 플래그(기본 false)·연결의 출발/도착 포트 `sourcePort`·`targetPort`·역할 스택 `docked`·이름 고정 `named`·모델 선택 `choices`·모델 정의 `catalog`·Script 노드의 파일/기능 선택 `stack`·스크립트 기능 설명 `notes`·위임·보고 언어와 형식 `DelegateLang`/`ReportLang`/`ReportType`) |
| 6-6 | app → skill_bake::templates | 노드 종류별 기본 본문 |
| 6-6 | app → skill_bake::seed_document | seed_documents, 가져온 문서·프리셋 원문 + 경로 → 생성 섹션이 붙은 본문 |
| 6-6 | app → skill_bake::graph_rules | graph_rules, 쌓기·연결 판정 규칙 데이터 (저장 검증·보고 판정과 같은 데이터) |
| 6-6 | app → skill_bake::bake | 프로젝트 스냅샷 + 문서 ID → 본문과 진단 (역할 스택의 스킬은 참조 문서, 문서·모델의 docked 스크립트는 해당 노드의 선택 항목을 베이크 시 읽고 모델의 스크립트는 연결된 역할의 문서에만 반영, 모델 노드에서 체크한 모델은 그 역할에 일을 보내는 문서의 모델 규칙 블록 `models`, when이 비면 모델 정의의 추론 강도·모델 설명) |
| 6-6 | app → storage_io::AppData → loom_file::read_app_json·write_app_json | usage_history·save_usage_history, 앱 데이터 폴더의 `model-usage.json` — 모델 키별 최근 when 문구 |
| 6-6 | app → storage_io::AppData + loom_file + skill_bake::Layouts | load_layout·save_layout, layouts.json에 데이터셋별 원본 좌표와 작업 좌표 저장 |
| 6-6 | app → storage_io::AppData + loom_file | 창을 만들 때와 창을 닫아 트레이로 숨길 때 window.json의 논리 너비·높이 복원 및 원자적 저장 |
| 6-6 | app → loom_file::pick_report_directory + storage_io::default_report_directory | 프로젝트 공용 reportDirectory 선택, 미지정 시 TEMP/xhana.dliteloom/ |
| 6-3 | skill_bake → storage_io::default_report_directory | 보고서 작성 역할·수신 역할·보고 스킬의 보고 경로, inline이면 파일 지시 생략 |
| 6-6 | app → loom_file::pick_script·import_script | 로컬 스크립트 경로 선택, 배포용 UTF-8 본문 가져오기 |
| 6-6 | app → skill_bake::run_local + loom_file::confirm_and_run | run_script의 인터프리터·인자 해석과 실행 확인, 종료 코드 반환 |
| 6-6 | app → skill_bake::plan_export | plan_export, 문서(모델·스크립트 노드 제외), 본문이 있는 공용 스크립트와 편집용 pipeline.loom의 출력 경로·진단 |
| 6-6 | app → skill_bake::export_bundle + loom_file::encode_project·write_bundle | export_bundle, 같은 스냅샷 재검사 후 BundleFile 목록의 UTF-8 바이트를 새 하위 폴더에 일괄 쓰기 |

- **호출 경계 (5-4):** HTTP/WebSocket — 데스크톱 창과 원격 기기가 같은 `/ws`로 명령(`call`→`reply`)과 이벤트(`event`)를 주고받는다(§7). Tauri IPC는 기동(`local_session`), 종료 확인(`quit_app`·`quit_cancelled`·`quit-requested`), 창 조작, 네이티브 기능(open_project·save_project·export_bundle·import_script·pick_report_directory·pick_script·run_script·import_documents·inspect_files·terminal_drop_text·workspace_pick_folder·git_pick_folder)에만 쓴다. 한 기능에 전송은 하나다.
- **컴포지션 루트:** `app/host`(loom_host, Tauri 없음)가 코어·모듈·HTTP 호스트를 조립하고 명령 표면을 소유한다. `app/`(Tauri 실행 크레이트)는 loom_host를 시작하고 창·트레이·네이티브 명령만 잇는다. 새 Rust 크레이트는 루트 `Cargo.toml`의 `members`에 등록.
- **생명주기:** 앱 하나가 트레이에 상주한다. 창 닫기 = 크기 저장 후 숨김, 트레이 '열기'·클릭 = 다시 보임(코어·서버는 그대로). 명시적 종료(트레이 '종료'·앱 메뉴) = 창이 저장 안 한 변경을 확인한 뒤 셸 세션 종료 → 서버 종료(연결에 1001) → 앱 종료.

## 2. SUI 인스턴스 (pin: SUI v2)

- **스택 핀:** solid-js 2.0.5 · @solidjs/web 2.0.5 · @solidjs/vite-plugin 3.0.1 · vite 8.4.2 · TypeScript 7.0.2 · @vanilla-extract/css 1.21.3 · @vanilla-extract/recipes 0.5.7 · @vanilla-extract/vite-plugin 5.2.6 · shiki 4.6.1 · Tauri 2.13 (api/cli/crate)
- **백엔드 호출 경계:** 호스트 명령·이벤트는 `ui/services/host.ts`(`call`·`listen`·연결 상태) 하나로만, `@tauri-apps/api`는 `ui/services/`에서만 import. 네이티브 전용 기능은 `native`(데스크톱 창)일 때만 화면에 선다.
- **대상 플랫폼:** 데스크톱 창 + 모바일 원격(같은 화면의 반응형 레이아웃, 홈 화면 웹 앱). 플랫폼 매트릭스는 `3`.
- **브라우저 차이:** 공통 구현과 기능 감지가 기본이다. 공통으로 풀리지 않는 차이만 `ui/shell/platform/`에 브라우저별 파일로 두고 `install.ts`의 전략 목록에 주입한다(지금은 Chromium `beforeinstallprompt`, iOS 공유 시트 안내 둘).
- **진단 런북:** `docs/sui/when_ui_freeze.md`, 장비 `ui/shell/devDiagnostics.ts` (`OBSERVE.diagnostics`, `DEV`).
- **i18n:** 백엔드는 코드+페이로드만 발신. 프론트 문자열은 JSON 상태 라우팅 테이블 도입 전까지 유예(SUI:visual 2 유예 규칙).
- **키 라우팅 창구 (SUI:runtime 2.3):** `screens/workspace/interactions/shortcuts.ts` — 단일 `keydown`, `KeyboardEvent.code` 물리 키, `Mod`=Ctrl/Meta. 적용처: FileBar(열기·저장, 바깥 층), Graph 캔버스 포커스 스코프(삭제·전체 선택·취소·확대/축소). Graph의 키 목록은 메뉴 단축키 안내와 같은 표(`interactions/menus/items.ts`의 GRAPH_KEYS)를 읽는다.
- **화면:** `screens/workspace`에서 메모리 편집 → `services/bake.ts`의 단건 호스트 조회 → Shiki JS 강조. 문서 모드(edit/preview)와 그래프 조작(idle/move/connect)은 독립 상태다.
- **화면 구성:** 영역별 `.css.ts`를 사용하며 Routing은 Inspector 스타일을 공유한다.

| 파일 | 역할 |
|---|---|
| terminal/Terminal.tsx | 탭 하나의 로컬 세션(처음 열 때 시작, 숨겨져도 화면·입력 초안 유지, 숨은 탭은 에이전트 실행·사이드바 점이 있을 때만 1초마다 프레임 조회하고 아니면 보이거나 `terminal-wake`가 올 때까지 멈춤), 공유 프레임 표시와 입력(채팅 모드는 굳은 턴을 커서로 받아 쌓고 그 아래 살아 있는 꼬리를 그림, 굳은 항목 클릭은 에이전트에 보내지 않음. 접기·노트를 누르면 그 턴의 도구 호출을 아래에 펼치고, 없을 때만 에이전트에 펼치기를 요청. 입력창에 포커스가 없으면 방향키·Enter·Esc는 에이전트로(다른 입력칸·다이얼로그·메뉴 제외)), 파일 끌어놓기 안내와 경로 입력 |
| services/terminal.ts | 탭별 셸 시작·화면 조회·채팅 기록 조회(readChat, 커서 이어받기)·턴 도구 호출 조회(readActivity)·쉬기(rest·onWake)·입력·종료(호스트), 드롭 경로 인용(IPC) |
| sidebar/Sidebar.tsx | 좌측 워크스페이스 목록과 그 아래 탭 칩(접기·펼치기, 추가·닫기·이름 바꾸기, 가운데 클릭 닫기, 우클릭 메뉴, 탭 활동 점: 작업 중·선택 대기·안 보는 사이 끝남). 세션·Git 화면에서만 보임 |
| state/workspaces.ts | 사이드바 편집 순수 함수(추가·선택·닫기·이름·폴더, 닫힌 탭 목록), 새 id, 탭 활동 점 규칙 |
| services/workspaces.ts | 배치 읽기·저장(호스트), 작업 폴더 선택(IPC) |
| services/agents.ts | 채팅 드롭다운 목록·직접 입력 추가/빼기·마지막 선택 저장(호스트) |
| terminal/AgentPicker.tsx | 실행 중인 에이전트일 때 채팅 입력칸 위: 프로바이더 이름, 모델 → effort 선택(모델 목록 맨 위 직접 입력, 실행 중 세션과 다른 선택의 적용 시점 안내) |
| terminal/chatHistory.ts | 채팅 기록 조회 결과를 굳은 턴 목록에 붙이고 다음 조회 커서를 돌려줌(커서는 방금 만든 목록에서, 신호를 다시 읽지 않음) |
| terminal/newChat.ts | 에이전트 없는 채팅의 ＋ 새 채팅: 새 채팅 다이얼로그를 그래프에 열린 프로젝트의 역할·모델로 열고, 만들면 Launch(역할 전달은 CLI 쪽 몫, 단독 키의 역할 노드는 목록에서 빠짐). 마지막 역할·모델은 다음 새 채팅에 남음 |
| terminal/agentChoice.ts | 선택 정규화, 모델별 effort, 실행 중 선택과의 비교(전환·다음 실행·다른 에이전트) |
| shared/components/Firewall.tsx | 영역별 오류 격리와 재시도 |
| services/bundle.ts | 내보내기 목록(호스트)과 폴더 생성(IPC) |
| exportDialog/ExportDialog.tsx | 사전 진단, 편집 대상 이동, 내보내기 결과 |
| services/external.ts | 네이티브 드롭 단일 창구(watchDropZone: 진입·이동·이탈·놓기, CSS 픽셀 좌표), 문서 가져오기·파일 조회 IPC |
| services/files.ts | 네이티브 파일 선택과 저장 대상 토큰(IPC), 레이아웃·기본 보고 폴더(호스트) |
| services/window.ts | 창 최소화·최대화·닫기(트레이로) 요청 |
| services/native.ts | 데스크톱 창 여부(`native`), 로컬 세션 시크릿 받기, 종료 요청 구독·종료·취소 IPC |
| services/host.ts | 호스트 연결 하나: hello(프로토콜·자격) → welcome(버전·주체), 명령·이벤트, 연결 상태(connecting·open·pairing·offline·revoked·outdated), 0.5~5초 재연결과 앞으로 돌아오면 즉시 재연결, 버전이 바뀌면 입력 초안을 남기고 한 번 새로고침, 기기 토큰 보관(localStorage), 권한 확인 `can` |
| services/easyTarget.ts | Easy Connect 대상: 주소 조각(`#h=…&t=…&r=…`)이나 붙여 넣은 링크의 데스크톱 키·릴레이·티켓을 기기 Nostr 키와 함께 보관하고 주소에서 지움, 티켓 버리기, 홈 화면 앱에 붙여 넣을 링크 |
| ../pairing/EasyLink.tsx | Easy Connect 링크 붙여 넣기(대상이 없거나 거절됐을 때, 티켓 없는 홈 화면 앱) |
| services/easy.ts | Easy Connect 연결(필요할 때만 불러오는 청크): Nostr로 서명·암호화된 오퍼/답 교환, RTCPeerConnection·DataChannel, 조각 나누기와 닫힘 메시지 |
| services/remote.ts | 원격 접근 상태·켜기·끄기, Easy Connect 켬/끔·QR 링크·사이트 주소, 페어링 코드·요청·승인·거절, 기기 목록·철회, `remote-changed` 구독 |
| TitleBar.tsx | 화면 전환(세션·스킬 베이크·Git), 문서 가져오기, 원격 접근 열기(로컬 주체만), 설정 열기, 네이티브 창 조작 |
| remote/openRemote.ts | 원격 접근 다이얼로그: Easy Connect(켬/끔, 사이트 주소, 릴레이 연결 수, 티켓 QR·링크 복사)와 Private Connect(켬/끔, 주소와 QR), 코드 받기, 요청별 권한 고르기·승인·거절, 기기 철회. `remote-changed`마다 다시 읽음 |
| Divider.tsx | 그래프·문서 너비와 속성 패널 높이 조절, 접기 버튼 및 드래그 시작 비율로 복원 |
| inspector/Scripts.tsx | 스크립트 등록·명세 편집과 로컬 실행 |
| state/blocks.ts | 경로 중복 회피, 입력 칩 분리 (템플릿 블록 구간은 bake 결과 `blocks`) |
| FileBar.tsx | 열기·저장·다른 이름으로 저장(데스크톱 창만), 편집 버전 비교와 교체·종료 확인 |
| ../pairing/Pairing.tsx | 등록 안 된 기기: 홈 화면 추가 안내(설치 전), 6자리 코드·기기 이름 보내기, 2초마다 승인 확인, 승인되면 토큰 보관과 저장소 유지 요청 |
| ../../shell/App.tsx | 연결 상태별 화면: 등록 전·해제됨은 Pairing, 들어온 뒤에만 Workspace를 불러옴(끊겨도 화면 유지 + 알림 띠), 버전 불일치 안내 |
| ../../shell/platform/install.ts | 홈 화면 추가 방법 판정(설치됨·브라우저가 묻기·수동 단계·없음)과 브라우저별 전략 주입 |
| Workspace.tsx | 사이드바 배치 상태(저장·닫힌 탭의 셸 종료, 읽기 실패 시 저장 안 함), 탭별 터미널 마운트, 좌측 그래프와 상시 속성 패널(데스크톱 높이 조절·내부 스크롤, 모바일 내용 높이) 및 우측 문서 패널 조립 |
| interactions/shortcuts.ts | 물리 키 기반 단축키 창구와 스코프 층 |
| interactions/contextMenu.ts | 우클릭 메뉴 창구(화면에 하나만 열기·닫기)와 터치 길게 누르기 |
| interactions/menus/index.ts | 상황별 우클릭 메뉴 목록 전부(그래프·터미널·사이드바 빈 곳·워크스페이스·탭 칩)(블루프린트, `|` 구분선)와 단일 조립 경로 assemble — 메뉴를 보려면 이 파일 하나만 읽는다 |
| interactions/menus/items.ts | 메뉴 항목 정의(대상별 id 유니언·문맥·항목 사전, null이면 빠짐)와 그래프 단축키 표 GRAPH_KEYS |
| contextMenu/ContextMenu.tsx | 우클릭 메뉴 그리기·화면 안쪽 보정·바깥 클릭/Esc 닫기·화살표 이동·하위 메뉴 |
| interactions/dialog.ts | 다이얼로그 창구(화면에 하나만 열기·닫기)와 칸 모양(버튼·고르기·드롭다운·숫자·안내·막대), 섹션·보기 타입 |
| interactions/dialogs/index.ts | 다이얼로그 목록 전부(설정·사용량·새 채팅)의 설계도(제목·크기·목차, 머리줄·알림·섹션·아래 줄 id 순서)와 단일 조립 경로 assemble — 다이얼로그를 보려면 이 파일 하나만 읽는다 |
| interactions/dialogs/items.ts | 다이얼로그 칸·섹션 정의(다이얼로그별 id 유니언·문맥·사전, null이면 빠짐, 섹션 정의는 여러 섹션을 낼 수 있음)와 숫자 입력 검사 parseCount. 문맥만 읽는 순수 함수이고 신호·저장은 여는 자리가 문맥에 담는다 |
| dialog/Dialog.tsx | 다이얼로그 껍데기 하나: 모달·Esc 닫기, 넓은 창의 왼쪽 목차, 섹션 머리(제목·흐린 글·버튼), 칸 그리기. 같은 id 칸은 제자리에서 고침(입력 중 칸 유지) |
| graph/Graph.tsx | 휠·핀치 확대, 영역 다중 선택·묶음 이동, 스킬·모델 끌어 쌓기/Ctrl 복사, 스크립트 노드 쌓기·분리·Ctrl 공유 및 하위 스택 배치, 연결과 화살표 끝 재연결·해제, 네이티브 드롭 대상 선택 |
| graph/Card.tsx | 노드 카드, 역할 아래 스택 카드, 가장자리 연결 영역과 포트 |
| graph/ports.ts | 포트, 곡선 연결, 역할 간 평행 직선 양방향 화살표 |
| inspector/Inspector.tsx | 상단 이름과 호버·포커스 시 선택 표시되는 파일 확장자(.md·.yaml·.txt), 보고데이터 전달 방식과 속성, 스택, 공용 스크립트·외부 문서 경로 수정과 재확인 |
| inspector/Models.tsx | 모델 노드의 사용 모델 체크, 모든 모델의 when 상시 입력(미체크는 흐리게)과 이력 추천 |
| inspector/ReportSettings.tsx | 역할과 간선에서 보고데이터 전달 방식과 프로젝트 공용 보고서 경로 편집 |
| inspector/PropertyField.tsx | 노드와 역할 간선에서 공유하는 속성 이름·직접입력·프리셋 선택 |
| inspector/Routing.tsx | 직접 참조와 통신 여부, 방향별 언어·메시지·스킬 ID, 역할 간선에서 송신자 DelegateLang·수신자 ReportLang 및 ReportType·양쪽 Thinking을 각 역할의 스택에 직접 반영 |
| state/routingSample.ts | ui/assets/paseo/pipeline.json의 노드·배치·포트·연결 및 원본 문서로 프로젝트 생성, 생성 섹션은 seed_documents로 받음 |
| state/layout.ts | 프리셋 ID 또는 프로젝트 경로별 사용자 배치 복원, 이동 완료 시 저장과 종료 전 반영 |
| document/Prompt.ts | 자동 주입 문구 편집, 문서별 promptDefaults를 활용한 리셋 |
| document/reorder.ts | 본문 단락·자동 주입 블록의 포인터 이동과 가장자리 자동 스크롤 |
| document/Document.tsx | 제목·설명 첫 블록과 본문 단락 편집, 생성 항목별 원본 노드 ID로 문서 이동, 블록뷰·미리보기 전환과 연속 선택 복사 |
| document/Code.tsx | 강조 및 입력 스크롤 동기화 |
| document/Catalog.tsx | 탭 계층 모델 정의 편집 |
| state/models.ts | 모델 정의 파싱·직렬화, 선택 키, when 이력 병합 |
| services/usage.ts | when 이력 읽기·쓰기(호스트) |
| services/quota.ts | 에이전트 잔여 사용량 조회·다시 조회(호스트) |
| quota/StatusBar.tsx | 하단바, 에이전트별 summary 창(5h·주간)의 남음/사용됨 %, 1분마다 백엔드 최신값 요청, 로그인 없는 에이전트 숨김, 누르면 사용량 다이얼로그(모든 창의 막대·초기화 시각, 남음·사용됨 토글 `usage.showUsed`, 에이전트별 다시 조회)를 연다 |
| services/settings.ts | 설정 읽기·저장(바뀐 키만)·`settings-changed` 구독(호스트), 키 이름과 값 타입 |
| state/settings.ts | 앱 전체가 함께 보는 설정 값(`setting(key)`), 바꾸면 바로 보이고 백엔드가 받아들인 값으로 맞춤, 실패 시 저장된 값으로 되돌림 |
| settings/openSettings.ts | 타이틀바 톱니로 설정 다이얼로그를 연다: 설정 값·한도·문제·저장 실패를 문맥에 담음 |
| settings/catalog.ts | 설정 창의 구역과 항목(이름·설명·단위·선택지) 목록. 한도와 기본값은 백엔드 `KEYS`에서 받음 |
| git/Git.tsx | Git 화면: 보이는 워크스페이스의 폴더(고른 폴더는 워크스페이스 폴더가 됨), 작업 브랜치 표시·전환, 새 브랜치(이름·시작점) 만들고 전환, 기준 선택(자동=upstream), 화면이 보일 때 5초마다 새로 고침 |
| git/Stack.tsx | 층 스택: 층 번호와 카드(작업 트리·스테이징·커밋), 펼치면 파일 목록(커밋 파일은 펼칠 때 조회), 파일을 누르면 hunk(작업 트리·스테이징은 새로 고침마다 다시 읽음) |
| services/git.ts | git 스택·파일·hunk 조회, 폴더·기준 설정, 브랜치 전환·생성(호스트), 폴더 고르기(IPC) |
| state/session.ts | 단일·다중 선택, 위치, 묶음 이동과 문서 전환 |
| state/graph.ts | 예제, 노드·연결·기능 스택 편집, 역할 스택(쌓기·복사), graph_rules 데이터의 기계적 적용 |
| state/workspaceStore.ts | 화면 구독 및 변경 API |
| state/graph.test.mjs | 편집·참조·전환 테스트 |

## 3. 플랫폼 & 빌드

| OS | 지원 | 웹뷰 | 번들 |
|---|---|---|---|
| **Windows 10/11 x64** | **1차 타깃 · 기준 빌드 호스트** | WebView2 (Evergreen) | NSIS `.exe`, MSI |
| Linux x64 | 예정 | WebKitGTK 4.1 | `.deb`, `.AppImage`, `.rpm` |
| macOS (arm64/x64) | 예정 | WKWebView | `.app`, `.dmg` |

**모바일 원격 (웹 앱):** 데스크톱 앱이 켜져 있고 원격 접근이 켜졌을 때 같은 tailnet의 휴대폰 브라우저로 연다(별도 모바일 앱·빌드 없음).

| 브라우저 | 지원 | 홈 화면 추가 |
|---|---|---|
| **iOS Safari 16.4+** | 1차 | 공유 시트 수동 안내 (`platform/iosShareSheet.ts`) |
| **Android Chrome** | 1차 | `beforeinstallprompt` 버튼 (`platform/beforeInstallPrompt.ts`) |
| Firefox·그 밖 | 웹 표준 범위 | 브라우저 메뉴 안내(공통) |

- 웹 앱 파일: `public/manifest.webmanifest`, `public/sw.js`(화면은 네트워크 우선·끊기면 마지막 셸, 해시 번들은 캐시 우선, `/api`·`/ws`는 캐시 안 함), `public/icons/`. 서비스 워커는 데스크톱 창이 아닐 때만 등록한다.
- 빌드된 `dist/`는 `app/host`에 내장되어(rust-embed) 호스트가 직접 서빙한다. `assets/`는 1년 immutable, 나머지는 no-cache.

- **빌드 기준:** 개발·CI·릴리즈 검증은 Windows에서 한다. Tauri는 크로스 컴파일을 지원하지 않으므로 Linux/macOS 번들은 각 OS(또는 해당 OS 러너)에서 빌드한다.
- **이식성 규칙 (Windows에서 작성하되 깨지지 않게):**
  - 경로는 Rust `std::path::Path`/`PathBuf`로만 조립한다. `\`·`/` 하드코딩, 드라이브 문자 가정 금지. UI로 넘기는 경로는 표시용 문자열일 뿐 UI에서 파싱하지 않는다.
  - 파일명 대소문자를 정확히 맞춘다(Linux는 대소문자 구분). 저장소 줄바꿈은 LF(`.gitattributes`).
  - OS 분기는 `#[cfg(target_os = "...")]`로 백엔드에만 둔다. 프론트에서 OS를 판별해 동작을 바꾸지 않는다.
  - 셸 스크립트·`npm scripts`에 OS 전용 명령(`del`, `rm -rf` 등)을 넣지 않는다.
- **내장 프리셋 `.ps1`:** `d-light-paseo` 프리셋 스크립트는 PowerShell 전용 산출물(프로젝트 데이터)이며 앱 자체 기능은 이것에 의존하지 않는다.

## 4. 명령

| 명령 | 용도 |
|---|---|
| `pnpm tauri dev` | 데스크톱 앱 개발 실행 (Vite 1420 포트, `/ws`·`/api`는 Vite가 `127.0.0.1:${LOOM_HOST_PORT:-47831}` 호스트로 넘김) |
| `pnpm tauri build` | 배포 번들 빌드 |
| `pnpm typecheck` | TS 타입 검사 |
| `pnpm test` | 화면 상태 테스트 (Node 24) |
| `cargo test -p skill_bake` | 문서 변환 테스트 |
| `cargo test -p loom_policy` | 설정 읽기·저장·구독 테스트 |
| `cargo test -p loom_remote -p web_host -p tailscale -p nostr_signal -p rtc_host -p web_push -p loom_push -p loom_host -p loom_contract` | 페어링·토큰·티켓·권한·Host/Origin·핸드셰이크·재전송 중복 방지·명령 권한 표·Nostr 검증·DataChannel·Web Push 암호화(RFC 8291 예제)·VAPID·SSRF 차단·구독 테스트 |
| `LOOM_DATA=<빈 폴더> cargo run -p loom_host --features dev --example serve` | 창 없이 호스트만 실행(먼저 `pnpm build`). `LOOM_FAKE_REMOTE=<호스트 이름>`이면 Tailscale 대신 그 이름을 원격 주소로 씀. `LOOM_EASY_SITE`는 Easy Connect 사이트, `LOOM_STUN`은 쉼표로 구분한 STUN 목록(빈 값이면 없음) |

## 5. 사용자 설정

설정은 `AppData/settings.json` 한 파일이고 `core/policy`(loom_policy)가 소유한다. 파일은 중첩 객체, 키는 점 표기로 부른다.

```json
{ "version": 1, "chat": { "historyLines": 5000 }, "usage": { "showUsed": false }, "terminal": { "columns": 120, "rows": 40 } }
```

| 키 | 종류 | 기본값 | 한도 | 읽는 곳 |
|---|---|---|---|---|
| `chat.historyLines` | 정수 | 5000 | 500~100000 | 채팅 기록 보관소(세션마다 보관할 줄 수, 넘으면 오래된 줄부터 버림) |
| `usage.showUsed` | 켜기/끄기 | false(남음) | | 하단바·사용량 창 |
| `terminal.columns` | 정수 | 120 | 60~320 | 모든 터미널(PTY)의 폭. 창 크기와 상관없음 |
| `terminal.rows` | 정수 | 40 | 12~120 | 모든 터미널(PTY)의 높이 |

**터미널 크기는 창과 따로다.** 창 크기가 바뀌어도 PTY에는 리사이즈를 보내지 않는다. 리사이즈를 받으면 인라인 에이전트(Claude Code)는 보이는 화면을 새 폭으로 다시 그리고, 스크롤백의 옛 폭 사본과 섞인다. 크기는 `terminal.*` 설정 하나로 정하고, 설정을 바꿀 때만 열린 터미널에 한 번 적용한다. 터미널 보기는 넘치면 가로·세로로 스크롤하고, 입력 중이면 커서가 보이게 가로 스크롤을 따라간다. 채팅은 기록에서 그리므로 폭과 상관없다. 원격 기기 같은 다른 크기 클라이언트도 PTY 크기를 바꾸지 않고 기록을 읽는다.

- **백엔드에서 읽기:** `loom_policy::store().current().chat.history_lines` (u32, 이미 한도 안). 바뀔 때 알고 싶으면 `loom_policy::store().subscribe(move |s| …)`: 등록할 때 한 번, 이후 저장·로드마다 불린다. 리스너 안에서 다시 subscribe하지 않는다.
- **화면에서 읽기:** `state/settings.ts`의 `setting("chat.historyLines")`, 바꾸기는 `changeSetting(key, value)`.
- **키 추가:** `loom_contract::Settings`에 필드, `loom_policy::KEYS`에 한 줄(기본값·한도), `typed()`에 한 줄, `ui/services/settings.ts`의 `SettingValues`에 타입, `settings/catalog.ts`에 화면 항목. 형식이 바뀌면 `VERSION`을 올리고 `migrate`에 단계를 넣는다.

## 6. 채팅 기록 보관소

`modules/terminal/src/display/archive.rs`. 터미널 화면에서 지나간 대화를 턴 단위로 분류해 굳히고, 여러 리더(데스크톱 창, 원격 기기)가 같은 기록을 이어받게 한다. 형식은 `core/contract`(소유자 terminal), 소스는 그대로 터미널 화면 하나다.

**턴과 항목.** 턴 = 전송 기록의 제출 하나(에코 줄)와 그 아래 다음 에코 전까지의 블록. 턴이 굳을 때 블록마다 항목 하나가 되며 종류는 데이터에 박힌다.

| 종류 | 무엇 | 출처 |
|---|---|---|
| `user` | 사용자가 보낸 것 | 전송 기록에 있는 제출의 에코뿐(화면 글자로 추측하지 않음). `input`에 PTY로 보낸 원문과 출처 |
| `agent` | 에이전트 출력 | 그 밖의 출력 블록 |
| `fold` | 접을 수 있는 묶음(도구 실행 등) | 들여쓴 흐린 줄 묶음 |
| `note` | 한 줄 메모(“Read 1 file”, 경과 시간 등) | 전부 흐린 블록 |
| `status` | 상태·진행 표시 | 입력칸 아래 상태 줄, 진행률 |

항목에는 화면 모양 `shape`(블록 종류 이름), 세션 기준 첫 줄 번호 `line`, 원래 행 `rows`, 머리 행 수 `heading`도 담긴다. 살아 있는 꼬리의 블록도 같은 분류를 `entry` 필드로 갖고(분류 안 되는 빈 줄·프롬프트·후보는 null), `owner`에 속한 턴(위쪽 에코의 제출 번호)을 갖는다.

**접기·노트가 가리키는 것.** "Read 1 file", "Worked for 12s" 같은 요약이 어떤 파일을 읽고 무엇을 실행했는지는 화면에 없다. 그래서 항목에 담지 않고, 리더가 그 턴의 제출 번호로 `terminal_activity`를 불러 에이전트 자체 로그에서 읽는다(파일 읽기라 캡처 잠금 밖에서, 요청 때만). 한 턴에 요약이 여러 개면 모두 같은 턴 전체 호출을 보여준다: 요약과 호출 묶음을 하나씩 짝짓는 건 화면 글자를 추측해야 해서 하지 않는다.

**입력 출처.** 제출마다 PTY에 쓴 정확한 원문과 출처를 남긴다: `terminal`(터미널 뷰에서 Enter로 보낸 입력칸 내용), `chat`(채팅 입력칸 전송), `engine`(앱이 보낸 것: 에이전트 실행 명령, `/model`·`/effort` 전환). 나중에 출처별로 정리해 보이거나 숨기는 화면은 이 두 값만으로 만들고, 화면 글자에서 다시 추론하지 않는다. 메뉴 선택 키와 접기 펼치기 키는 아직 제출 기록에 남지 않는다.

**굳히기.** 턴은 닫혔고(뒤에 다른 제출의 에코가 있음) 모든 행이 스크롤백으로 올라가 에이전트가 더는 덮어쓸 수 없을 때 굳는다. 굳은 턴은 바뀌지 않는 `Arc`이고, 아직 굳지 않은 블록만 꼬리에 남는다. 에이전트가 대화를 다시 그리면(리사이즈 뒤 Claude Code, Windows 콘솔) 제출마다 가장 새 사본만 남기고, 굳은 턴이 다시 그려지면 새 사본으로 바꾸며 epoch를 올린다. 굳은 행 수가 `chat.historyLines`를 넘으면 오래된 턴부터 버린다. 새 에이전트 실행은 기록을 비우고 epoch를 올린다.

**동시성: 작성자 하나, 리더 여럿.**
- 작성자는 세션 캡처(`Console::frame`) 하나다. 세션 잠금 안에서 돌므로 턴은 캡처 순서대로 하나씩 굳는다.
- 캡처가 끝나면 새 스냅샷(굳은 턴 목록 + 꼬리 + epoch·seq)을 통째로 만들어 `ChatStore`의 `RwLock<Arc<…>>`에 바꿔 끼운다. 잠금은 포인터 교체 동안만 잡힌다.
- 리더는 같은 짧은 읽기 잠금으로 `Arc`만 복제하고, 답은 잠금 밖에서 만든다. 리더는 셸이나 캡처를 기다리지 않고, 캡처는 리더를 기다리지 않는다.
- 그래서 리더는 한 턴을 굳은 상태(기록에 있고 꼬리에 없음) 아니면 살아 있는 상태(꼬리에 있음)로만 본다. 반쯤 굳은 턴은 보이지 않는다.

**이어받기.** 리더는 `ChatCursor { epoch, turn, tail }`(마지막으로 받은 epoch, 굳은 턴 id, 꼬리 seq)을 들고 `ChatStore::read(cursor)`를 부른다. 답 `ChatUpdate`에는 그 id 뒤의 굳은 턴, 지금 보관 중인 가장 오래된 id `first`, 꼬리 seq가 오고, 꼬리 프레임은 seq나 epoch가 다를 때만 온다. epoch가 다르면 리더는 가진 턴을 버리고 받은 기록으로 바꾼다. `first`보다 오래된 턴은 용량 한도로 버려진 것이다. 이 형식은 리더가 누구든 같은 호스트 명령으로 오간다.

## 7. 원격 접근

근거: `docs/ZeroAppArchitecture.md` Phase 1·2. 크레이트: `integrations/web_host`(Axum HTTP/WS, 연결 세션), `integrations/tailscale`, `integrations/nostr_signal`(Nostr 신호), `integrations/rtc_host`(webrtc-rs DataChannel), `integrations/web_push`(Web Push 전송), `modules/remote_access`, `modules/push`, `app/host`.

**두 방식.** Private Connect = Tailscale serve가 루프백 포트를 tailnet HTTPS 주소로 노출하고 브라우저가 WebSocket으로 붙는다. Easy Connect = 같은 Solid.js 빌드를 정적 호스팅한 사이트를 휴대폰이 열고, Nostr 릴레이로 암호화된 오퍼/답만 주고받은 뒤 WebRTC DataChannel로 데스크톱에 직접 붙는다. TURN·중계 서버는 없고 직접 연결이 안 되면 Private Connect를 안내한다(NO_ROUTE). 두 길 모두 같은 `hello`/`welcome`·명령·이벤트·권한을 쓴다.

**서버.** `127.0.0.1`에만 묶는다(기본 47831, 차면 +9까지). 원격 토글은 서버가 아니라 바깥 노출(`RemoteExposure`)만 켜고 끈다. 공개 인터넷 노출(Funnel)은 하지 않고, 사용자가 이미 쓰는 serve 설정은 덮지 않는다(자동 설정이 안 되면 다이얼로그가 수동 방법을 안내).

**주체.**
- `local`: 근거는 실행마다 메모리에서 만든 시크릿 하나다(IPC `local_session`으로 데스크톱 창에만 전달, 디스크·네트워크에 없음). 루프백 Host(`127.0.0.1:PORT`·`localhost:PORT`, 개발 빌드는 Vite `localhost:1420`도)와 프록시 헤더(`Forwarded`·`X-Forwarded-*`·`Tailscale-User-*`) 없음은 시크릿을 받아 주는 자리를 좁힐 뿐이고, 시크릿 없이는 어떤 Host·헤더로도 local이 되지 않는다(`app/host`의 `is_local`).
- `device`: 기기 토큰으로. Private Connect가 켜져 있고 Host가 노출된 이름일 때, 또는 Easy Connect가 켜져 있고 그 토큰에 묶인 키의 Peer 연결일 때. 권한은 view ⊂ input ⊂ manage이고 승인할 때 고른 권한으로 동작한다. 데스크톱의 기기 목록에서 권한을 바꾸면(`remote_set_scope`) 그 기기의 열린 연결은 4008로 닫혀 곧바로 새 권한으로 다시 로그인하고, 철회는 4001로 닫혀 다시 들어오지 못한다. 화면의 `can`은 로그인한 주체를 따라 바로 바뀐다.
- `anonymous`: 나머지. 공개 명령(pair_claim·pair_collect)만.

**권한.** 명령마다 필요한 권한은 `app/host/src/lib.rs`의 `access` 한 곳이 정하고, 표에 없는 명령은 UNKNOWN, 네이티브 명령은 표에 없다. view = 읽기(화면·기록·설정·사용량·git 조회)와 자기 기기의 알림 구독·시험 전송, input = 터미널 시작·입력·닫기·답·링크, 채팅 선택 저장, manage = 설정·배치·레이아웃·이력 저장, 사용량 다시 조회, git 폴더·기준·브랜치 변경, local = 원격 켬/끔(Private·Easy)·Easy 사이트·QR 링크·코드·승인·거절·기기 목록·권한 변경·철회. 화면이 감추는 것과 무관하게 서버가 검사한다.

**보안.** Host 허용 목록(DNS 리바인딩 차단, 다른 Host는 421), WebSocket 업그레이드의 Origin 일치(원격은 `https://<이름>`), 쿠키 없음(CSRF 대상 없음), 모든 응답에 CSP·nosniff·DENY·no-referrer. Peer 연결은 HTTP를 거치지 않으므로 Host·Origin 대신 서명된 Nostr 키와 SDP 안의 DTLS 지문이 상대를 정한다. 연결 64개, 메시지 16 MiB, 연결당 동시 명령 32개, 보낼 대기열 256개(넘치면 4008로 끊고 클라이언트가 재연결해 다시 읽음).

**프로토콜 (v1).** 클라이언트 `hello{protocol, credential}` → 서버 `welcome{versions{app, protocol, asset}, principal, rejected}` 또는 `incompatible`(4009). 그 뒤 `call{id, name, args, once?}` → `reply{id, ok|err}`, 서버 `event{name, data}`. `once`가 있는 명령은 같은 주체가 같은 키로 다시 보내면(연결이 끊겨 답을 못 받은 재전송) 다시 실행하지 않고 첫 답을 돌려주며, 아직 실행 중이면 PENDING이다(어느 연결이든, 10분·256개, 실패한 명령은 잊어 다시 실행). 채팅 전송은 같은 내용을 다시 보내는 동안 같은 키를 쓰고 성공하면 버린다. 끊긴 동안의 입력은 자동으로 다시 보내지 않는다(OFFLINE, 사용자가 다시 전송). 닫힘: 4001 해제됨, 4008 느림, 4009 호환 안 됨, 1001 종료. `asset`은 내장 `index.html`의 해시로, 클라이언트는 처음 본 값과 다르면 입력 초안을 남기고 한 번 새로고침한다. 이벤트 봉투는 이름·권한·데이터만 가진 일반형이라 새 발행자(예: Watchdog)가 같은 길로 보낼 수 있다.

**Easy Connect 협상.** Nostr kind 25050(임시 이벤트, `p` 태그=받는 키), 내용은 NIP-44 v2. 데스크톱은 서명·받는 키·±120초 신선도·이벤트 id 중복(4096개)을 검사한다. 서명이 맞아도 등록 기기의 키나 살아 있는 티켓이 아니면 응답하지 않는다(DENIED, 거절 답은 분당 10개까지). 분당 30개 한도는 수락된 오퍼만 센다. 오퍼 `{v:1, type:"offer", session, sdp, ticket?}` → 답 `{v, type:"answer", session, sdp}` 또는 `{v, type:"error", session, code}`(OUTDATED·DENIED·BUSY·REMOTE_OFF 등). DTLS 지문은 서명된 SDP 안에 있어 상대 신원과 묶인다(양쪽 WebRTC 구현이 지문을 검증). 후보는 SDP에 담아 보내고(기기 2.5초, 데스크톱 5초까지 수집), 그 뒤 찾은 후보는 답이 오간 다음 한 번 묶어 `{v, type:"candidates", session, candidates}`로 보낸다(10초까지, 32개). 기기는 연속 6번 실패하면 자동 재시도를 멈추고 앱 복귀·네트워크 복귀·"다시 연결"에서 다시 시도한다. DataChannel `loom`은 메시지를 16383바이트 조각+이어짐 표시 1바이트로 나누고(최대 16 MiB), 서버가 닫을 때 `{"t":"closed", code}`를 먼저 보낸다. 피어 16개, 키당 연결 하나(새 오퍼가 이전 것을 대체), 열림 대기 30초.

**Easy Connect 사이트.** `pnpm build` 결과(`dist/`, 상대 경로)가 그대로 사이트다. Cloudflare Workers의 GitHub 연동(Workers Builds)이 프로덕션 브랜치에 푸시될 때 `pnpm build` 후 `wrangler.jsonc`(Worker `dliteloom`, `dist/`만, 실행 스크립트 없음, 없는 경로는 404)대로 Static Assets에 배포하고, 공식 주소는 `https://app.dliteloom.com/`이다. 기본 사이트는 공식 주소 `loom_host::OFFICIAL_SITE`(모든 릴리즈에 같은 주소)이고, 빌드 때 `LOOM_EASY_SITE`로 바꿀 수 있으며, 사용자는 다이얼로그에서 직접 호스팅한 주소로 바꿀 수 있다(`remote.json`의 `easy_site`). 경로는 모두 상대 경로라 저장소 하위 경로와 사용자 도메인 루트 양쪽에서 같은 빌드가 동작한다(서비스 워커는 자기 scope 기준). 릴레이는 `remote.json`의 `relays`(기본 damus·nos.lol·primal). 웹 앱은 프로토콜 버전만 맞으면 되고 다르면 업데이트를 안내한다.

**페어링.** Easy Connect: 데스크톱 다이얼로그의 QR(사이트 + 데스크톱 키 + 티켓 + 릴레이, 모두 `#` 뒤)을 휴대폰이 열면 페이지가 이를 저장소에 옮기고 주소에서 지운 뒤 티켓으로 협상하고, 그 티켓이 페어링 코드를 대신해 승인 요청이 된다(한 번만). 기기는 승인되거나 거절(DENIED)되면 티켓을 버리고, 승인 뒤에는 기기 키로 다시 붙는다. 홈 화면 앱(manifest `id`·`start_url`·`scope` 모두 `./`)이 브라우저 저장소를 공유하지 않으면(iOS), 브라우저 페이지의 "연결 링크 복사"로 받은 링크를 앱의 연결 링크 칸에 붙여 넣어 같은 흐름을 앱 안에서 마친다. Private Connect: 데스크톱이 주소 QR(자격 정보 없음)을 보이고 → 휴대폰이 열어 홈 화면에 추가 → 홈 화면 앱에서 데스크톱이 띄운 6자리 코드와 기기 이름을 보냄 → 데스크톱이 권한을 골라 승인 → 휴대폰이 토큰을 한 번 받아 보관. Private Connect를 끄면 Tailscale 연결이, Easy Connect를 끄면 Peer 연결과 티켓이 끊기거나 사라지고, 둘 다 꺼지면 코드·요청도 사라진다. 등록된 기기가 홈 화면 앱 없이 브라우저 탭에서 작업 화면을 열면(Android는 앱을 지워도 등록이 남음) 홈 화면 추가 다이얼로그를 띄운다. 앱이 없을 때만 오는 Chromium 설치 이벤트가 있을 때만 브라우저 설치 창 버튼을, 그런 이벤트가 없는 iOS는 따라 할 순서를 보이고, 한 번 띄우면 그 브라우저에서 30일 동안 다시 띄우지 않는다. "나중에"를 누르면 설정 → 모바일에서 언제든 설치할 수 있다고 알린다. 설치 앱 안·데스크톱 창에서는 띄우지 않는다. 설정 창의 "모바일" 섹션(데스크톱 창 제외)은 설치 앱이면 그렇다고, 아니면 브라우저 설치 창 버튼이나 따라 할 순서를 보인다.

**알림 (Web Push).** 설정 창의 "알림" 섹션: 기기에서는 "이 기기에서 받기"(누를 때 브라우저 권한을 묻고 데스크톱의 VAPID 공개 키로 구독, 다른 키로 만든 구독은 바꿈)와 "알림 전송"(자기 기기로 시험), 데스크톱 창에서는 "알림 전송"(알림을 켠 모든 기기로). 서비스 워커(`public/sw.js`)가 코드를 글로 바꿔 보이고(잠금 화면에 내용 없음), 누르면 앱을 연다. iPhone·iPad는 홈 화면에 추가한 앱(iOS 16.4+)에서만 받는다. 푸시는 명령 통로가 아니다.
