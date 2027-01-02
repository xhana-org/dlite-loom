# Architecture INDEX
책임범위: 프로젝트 전체의 구조도 작성 어떤 파일이 어떤 일을 하는가?


/app : Tauri 실행 크레이트 — 창·트레이·네이티브 IPC (tauri.conf.json, icons; IPC 권한은 기동 시 `lib.rs`가 부여), build.rs가 `xhana`를 소스에서 빌드해 `app/binaries/xhana-<타깃 트리플>`로 넘김(`bundle.externalBin`)
/app/host : 컴포지션 루트(Tauri 없음) — 코어 조립, 호스트 명령 표면과 권한 표, src/acp_settings.rs `acp.json`을 바꾸는 한 길, src/xhana.rs 에이전트용 `xhana` 명령 배선, src/pins.rs 고정한 화면을 세션과 좌석에 잇기, 내장 UI 서빙, examples/serve.rs 창 없는 개발 러너
/app/xhana : 에이전트가 셸에서 실행하는 `xhana` CLI(계약 명령 표로 인자 해석 → 호스트 호출 1회 → 출력). Tauri 사이드카로 번들
/core/contract : ACP 에이전트 런타임 계약(AgentRuntime·AgentHandle·AgentSink·AgentUpdate), 탭 자리 TabPlaces·브랜치 폴더 BranchWorktrees 계약과 세션 사실 SessionFact, `xhana` 명령·거절 표(XHANA·XHANA_ERRORS), git Repository 계약(worktree 포함), 호스트 권한(Scope·Principal·Access), RemoteExposure 계약, 연결 경로 Reach와 연결 Link 계약, Web Push 전송 PushTransport 계약, 알림 종류·등급 NoticeKind·NoticeGrade
/core/policy : 사용자 설정 키 표(기본값·한도), settings.json 읽기·쓰기, 모듈이 구독하는 설정 스토어, 알림을 보낼지 판정(admits)
/core/scheduler : 모듈이 묻는 시각에 허가(Lease)를 내는 앱 공용 타이머 하나 — 벽시계 기준, 저장하지 않음
/core/storage_io : 앱 데이터 레코드(Record)별 경로와 낙관적 잠금 리비전, 에이전트 계정 폴더(accounts/<agent>-<n>: 목록·추가·삭제)
/modules/remote_access : 원격 접근 켬/끔, 페어링 코드·요청·승인, 기기 공개키 등록부와 챌린지 서명 인증·철회·마지막으로 들어온 길(remote.json), 주소 QR, Easy Connect 키·티켓·협상 수락
/modules/known_desktops : 이 컴퓨터가 접속하는 다른 데스크톱 목록(known-desktops.json)과 데스크톱별 협상 키·로그인 키, 챌린지 서명
/modules/agent_session : 탭별 ACP 에이전트 세션(src/lib.rs 세션·워커·큐·권한·취소·생명주기), 대화 턴과 업데이트 투영(src/entry.rs), 이 컴퓨터의 계정(src/accounts.rs), 다른 계정으로 대화 잇기(src/handoff.rs), 한도에서 저절로 넘어가기(src/relay.rs), 리더용 스냅샷·세션 상태 타입(src/store.rs), 세션 폴더 저장·복구와 좌석(역할·그룹·영단어 주소)(src/saved.rs), 좌석 간 요청·응답·조회(peek)·좌석 열기·닫기·압축·재개 예약·워커 왕복 한도·중단 이유·자격 정보(src/talk.rs), 사용자에게 묻는 질문지와 답 편지(src/ask.rs), 도구 호출 대상 경로 해석(src/target.rs), 가짜 런타임 테스트(src/tests.rs)
/modules/notice : 모든 알림이 지나는 한 길 — 올리기(세션 사실 SessionFact·사용자 요청·`xhana notify`) → 시각까지 기다리는 목록(notices.json) → policy 판정 → Web Push 전달, VAPID 키·기기별 구독, 시험 알림과 사라진 구독 정리
/modules/quota : 에이전트별 마지막 사용량 답을 두고 다시 읽을 때를 정함
/integrations/agent_quota : 각 에이전트 CLI가 이 PC에 둔 정보로 남은 구독 사용량 읽기(토큰은 읽기만)
/integrations/acp_registry : ACP 레지스트리 읽기(에이전트 목록·npx·uvx 실행 명령·아이콘)
/integrations/acp_runtime : 공식 ACP Rust SDK로 에이전트 어댑터 시작·연결(src/lib.rs), 내장·사용자 어댑터와 PATHEXT 실행 파일 해석(src/adapters.rs), ACP 메시지 → 계약 업데이트 변환(src/updates.rs), 모의 에이전트 테스트(src/tests.rs), 먼저 깔 프로그램(src/needs.rs), 로그인 방법(src/sign_in.rs)
/modules/plugins : 플러그인 manifest·화면·데이터·스크립트 수명, bundled/ 앱에 든 플러그인
/integrations/script_process : 플러그인 스크립트 실행, 하위 프로세스까지 종료
/integrations/web_push : Web Push 암호화(RFC 8291)·VAPID 서명(RFC 8292)과 푸시 서비스로만 가는 전송(SSRF 차단)
/integrations/web_host : 루프백 HTTP/WebSocket 호스트(src/server.rs: Host·Origin 검사, 핸드셰이크, 권한 검사, 이벤트 발행, 정적 파일, WebSocket·DataChannel 공통 세션)와 `client` 기능의 동기 1회 호출 클라이언트(src/client.rs, `xhana`용)
/integrations/tailscale : Tailscale Serve로 HTTPS 노출·철회(기존 설정·Funnel은 건드리지 않음)
/integrations/nostr_signal : Nostr 릴레이로 서명·NIP-44 암호화된 협상 메시지 주고받기와 검증(신선도·중복·서명·수신자)
/integrations/rtc_host : webrtc-rs로 오퍼에 답하고 DataChannel을 Link로 제공(조각 나누기, 키당 연결 하나)
/modules/terminal : 터미널 탭 셸(src/lib.rs 세션·입력 점유·리비전 델타·휴면), 화면 캡처와 링크(src/display.rs, src/display/links.rs), OSC 133/7 마크 분리(src/shell_marks.rs), 프롬프트의 입력 줄 읽기(src/command_line.rs), 키·붙여넣기·마우스 인코딩(src/input.rs)
/integrations/local_shell : 셸 PTY 열기·크기 조절(src/lib.rs), 아는 셸의 표와 셸 찾기·경로 인용(src/shells.rs), 셸 통합 훅(OSC 133/7, src/integration.rs)
/modules/workspace : 사이드바 배치(워크스페이스=작업 폴더, 탭=에이전트 세션 또는 터미널, 워커는 에이전트 탭 아래)과 각자 따르는 프리셋, 고정한 화면(src/pins.rs), 정리와 기본값, 좌석 워커 탭(Seats)
/modules/bookmarks : 미리보기 북마크(웹·로컬 두 목록) 정리와 한도
/modules/command_history : 터미널 프롬프트에서 실행한 명령어 목록(추가·편집·삭제, 중복 제거와 한도)
/modules/git : 작업 폴더 git의 층 스택 조립, 작업 폴더·기준 설정, 브랜치 전환·생성, 연결된 worktree 목록·제거와 브랜치 좌석 worktree 마련
/integrations/git_cli : git 실행 파일의 기계용 출력(porcelain v2, -z, 통합 diff) 읽기와 스테이지·커밋·worktree 쓰기
/integrations/local_files : 프리셋 폴더(`bundle.rs`)와 `.toml` 파일(`toml_text.rs`) 읽기·쓰기, 앱 데이터 JSON 읽기·쓰기, 대상 토큰 및 임시 파일 교체
/modules/skill_bake : 프리셋 모델·검사·굽기·서빙 — src/model.rs `Preset`과 경로·종류 표, src/files.rs 노드별 `.toml`과 `.loom`으로 나누고 합치기, src/project_file.rs 스키마 검사, src/graph.rs 그래프 규칙(연결 뜻·쌓기 판정), src/slots.rs 한 노드의 슬롯 항목 수집(`attached`), src/render.rs Markdown 작성, src/communication.rs 통신 언어·포맷, src/english.rs 영어가 원문에서 어긋났는지, src/phrases.rs 지시 문구, src/seed.rs 기본 블록, src/output.rs 결과·진단, src/wiring.rs 역할 배선과 열 수 있는 역할, src/serve.rs 통과본(한 번 구운 문서·역할별 읽기·배선)과 바뀐 문서, src/plugins.rs 확인한 플러그인을 문서로 넣기와 역할의 플러그인 목록, system_context/default_preset.<언어>/ 사용자에게 주는 기본 프리셋(사용자는 사본을 고침), embedded/ 앱 안에서만 쓰는 글(commands.toml 명령 명세, system_preset/ 익스텐션 빌더와 보안 검토 역할, 기본 블록·자동 주입·지시 문구 JSON), src/system_preset.rs 명령 명세와 앱의 노드, 빌더를 좌석이 읽는 사본에 붙이기, src/tests.rs 검증
/ui : Solid.js 프론트엔드 (UI Constitution v1)
    /shell : 진입점(main.tsx)·전역 스타일(global.css.ts)·연결 상태 분기(App.tsx)·로그인 후 메인 프레임(MainShell.tsx)
        /titleBar : 상단 타이틀바 섹션(TitleBar.tsx — 화면 전환·설정·원격·창 조작)
        /sidebar : 좌측 워크스페이스·탭 사이드바 섹션(Sidebar.tsx) 및 배치 순수 함수(workspaces.ts)
    /screens/devicePairing : 미등록 기기 등록과 데스크톱 추가 화면(Pairing.tsx)
    /screens/session : 배치(SessionStage.tsx), 에이전트 탭(AgentSession.tsx)·터미널 탭(Session.tsx) 화면, labels.ts, imeInput.ts, SourcePreview.tsx
        /chat : 에이전트 대화(ChatView.tsx, Message.tsx, PermissionDialog.tsx, QuestionSheet.tsx, Composer.tsx, StartPanel.tsx, markdown.ts, diff.ts, attachments.ts)
        /preview : 미리보기 탭(PreviewPane.tsx), 고정 패널과 손잡이(PinPane.tsx, PinHandle.tsx), 공용 본문(ViewBody.tsx)과 웹·폴더·코드·3D 모델 보기(WebView.tsx, FolderView.tsx, CodePreview.tsx, ModelViewport.tsx), 북마크 메뉴(BookmarkMenu.tsx)
        /terminal : 터미널 탭 화면(TerminalSurface.tsx), 하단 입력창(CommandBar.tsx)·최근 명령어 목록(CommandList.tsx)·터미널 키(KeyPanel.tsx)
        /grid : 터미널 행/셀 렌더러(Line.tsx, FitSheet.tsx, prose.ts)
        /state : 세션 상태·통신·구독(useAgentChat.ts, agentContext.ts, chatHistory.ts, newChat.ts, useTerminalSession.ts, terminalContext.ts, inputQueue.ts, commandLine.ts, commandHistory.ts, terminalBack.ts), 열린 뷰 목록과 배치(views.ts, viewList.ts, systemViews.ts, dockSizes.ts)
    /screens/skillBake : 스킬 베이크 편집 화면(SkillBake.tsx, Divider.tsx, workspaceParts.css.ts)
        /graph : 노드 그래프 캔버스(Graph.tsx, Card.tsx, AddNodeDialog.tsx, PresetBar.tsx 프리셋 고르기와 적용, ports.ts)
        /inspector : 선택 노드 속성·통신 편집(Inspector.tsx, Checks.tsx 체크 목록, CommandDocs.tsx, PluginDocs.tsx, MessageSettings.tsx, PropertyField.tsx, Routing.tsx)
        /document : 문서·코드·모델 노드 편집(Document.tsx, Code.tsx, RoleModels.tsx)
        /state : 그래프·문서·모델 상태 스토어(workspaceStore.ts, graph.ts, session.ts, blocks.ts, blockTemplates.ts, layout.ts, words.ts). words.ts는 `{text, en}` 필드의 표시 글과, 글이 바뀌면 `en`을 지우는 `rewrite`
    /screens/git : Git 변경 이력 층 스택 및 브랜치 전환 화면(Git.tsx, Stack.tsx, Diff.tsx), 작업 트리 시트(Worktrees.tsx)
    /screens/settings : 설정 다이얼로그 진입(openSettings.ts), 프로바이더·모델 관리(providerModels.ts), 등록된 기기 목록·권한·해제, 릴레이 대상 모델 선택창(RelayTargetPicker.tsx)
    /screens/remoteAccess : 원격 접근(Easy/Private Connect)·페어링 승인 다이얼로그(openRemote.ts). 등록된 기기는 설정 창에서
    /shared : 2개 이상 화면·섹션이 공유하는 자산
        /components : 공용 원자·오버레이 컴포넌트(Firewall, Dropdown, CompactDropdown, WheelPicker, Sheet, SlideToggle, Snackbar, Dialog, ContextMenu, FolderPicker, FolderEntries, ProviderIcon, Tooltip, ModelPicker)
        /state : 앱 전역 설정 스토어(settings.ts), 에이전트 목록·옵션 저장소와 모델 키 읽기(agentRegistry.ts)
        /interactions : 공용 다이얼로그·우클릭 메뉴·단축키·드로어 드래그·누르기·끌어 놓기 창구(dialog.ts, contextMenu.ts, shortcuts.ts, drawerPull.ts, press.ts, drag/{index,specs,list,drag.css}.ts, dialogs/{index,shared,hosts,settings,quota,remote,install}.ts, menus/)
        /platform : 홈 화면 추가 판정(install.ts)과 브라우저별 전략(beforeInstallPrompt.ts, iosShareSheet.ts), 설치한 앱인지·폰 브라우저인지(installed.ts), 키보드에 가리지 않은 영역(visibleArea.ts)
        /tokens : vanilla-extract 디자인 토큰(contract.css.ts, theme.css.ts, color.ts[tint·mix], responsive.ts, startup.ts)
        /gitFormat.ts · /quotaFormat.ts · /settingsCatalog.ts · /nodeKinds.ts : 화면·다이얼로그 공용 순수 포매터·카탈로그·라벨
    /services : 백엔드 경계 어댑터 (host.ts, host/, native.ts, window.ts, remote.ts, push.ts, terminal.ts, agents.ts, workspaces.ts, bookmarks.ts, commandHistory.ts, git.ts, quota.ts, settings.ts, bake.ts, external.ts, files.ts)
/index.html, /vite.config.ts, /tsconfig.json : 프론트 빌드 설정 (vite 개발 서버가 /ws를 호스트로 넘김)
/wrangler.jsonc : 웹 앱 배포 설정 (`wrangler deploy`가 웹게이트를 빌드해 올림: dist-site/, app.dliteloom.com, Worker 스크립트 없음) (Easy Connect 사이트)
/app/src : update.rs(새 버전 확인·받기·설치, 화면 쪽은 ui/shared/state/appUpdate.ts), autostart.rs(시작프로그램)
/.github/workflows/release.yml : `release` 푸시로 세 OS를 빌드해 초안 릴리스로 올림
/app/tauri.release.json : 공개 릴리스 빌드에만 더하는 Tauri 설정 (서명된 업데이트 파일 생성)
/LICENSE, /NOTICE : Apache 2.0, 함께 싣는 남의 글꼴·아이콘의 고지
/ui/webgate : 공개 사이트의 전부. index.html·vite.config.ts(따로 빌드), webgate.ts(데스크톱 연결을 유지하고 그 화면을 열고 바꿈), page.ts(연결되지 않았을 때의 표시와 기기 선택, 물음, 화면 붙이기)
/ui/phonePages.html : 데스크톱에 닿기 전에 폰에 뜨는 화면을 상태별로 늘어놓은 개발 서버 전용 페이지
/ui/shell : writeBundle.ts·signBundle.mjs(데스크톱에 담기는 화면의 버전·파일 목록과 서명)
/ui/services/webgate : 화면 받기·보관(uiBundle.ts), 서명 확인(bundleSignature.ts), 연결에서 화면 파일 읽기(uiTap.ts), 웹게이트와 화면의 약속(pageWebgate.ts)
/public : 웹 앱 매니페스트·서비스 워커(오프라인 셸, 알림 표시·누르면 앱 열기)·아이콘 (빌드 시 dist로 복사)
/Cargo.toml : Rust 워크스페이스 루트
/docs : 프로젝트 문서들
    /architecture.md : FSA·UI 인스턴스 문서 (스택 핀, 세그먼트 사전, 호출 경계)
    /features.md : 현재 기능 명세 — 진입점, 호출 방식, 명령·이벤트·네이티브 IPC 표, 앱 데이터, 에이전트에 보내는 것
    /plugin-architecture.md : 플러그인 기능의 구조·명령·불변 조건 (앱 개발용, 플러그인에 관한 유일한 구조 문서)
    /todo.md : 할 일 목록
    /acp-rust-sdk-reference.md : ACP Rust SDK 참고
    /ui : 프론트엔드 메타 헌법서
        /UI-Architecture.md : FSA 대칭 UI 아키텍처·Solid 2.0 제약·스타일링·프리즈 진단 단일 문서
    /INDEX.md : 본 문서
