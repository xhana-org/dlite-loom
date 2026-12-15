# Architecture INDEX
책임범위: 프로젝트 전체의 구조도 작성 어떤 파일이 어떤 일을 하는가?


/app : Tauri 실행 크레이트 — 창·트레이·네이티브 IPC (tauri.conf.json, capabilities, icons)
/app/host : 컴포지션 루트(Tauri 없음) — 코어 조립, 호스트 명령 표면과 권한 표, 내장 UI 서빙, examples/serve.rs 창 없는 개발 러너
/core/contract : FileProbe와 BundleFile 선언, git Repository 계약, 호스트 권한(Scope·Principal·Access), RemoteExposure 계약, 연결 경로 Reach와 연결 Link 계약, Web Push 전송 PushTransport 계약
/modules/remote_access : 원격 접근 켬/끔, 페어링 코드·요청·승인, 기기 토큰 인증·철회(remote.json), 주소 QR, Easy Connect 키·티켓·협상 수락
/modules/push : 알림의 VAPID 키·기기별 구독(push.json), 시험 알림 전송과 사라진 구독 정리
/integrations/web_push : Web Push 암호화(RFC 8291)·VAPID 서명(RFC 8292)과 푸시 서비스로만 가는 전송(SSRF 차단)
/integrations/web_host : 루프백 HTTP/WebSocket 호스트(Host·Origin 검사, 핸드셰이크, 권한 검사, 이벤트 발행, 정적 파일), WebSocket·DataChannel 공통 세션
/integrations/tailscale : Tailscale Serve로 HTTPS 노출·철회(기존 설정·Funnel은 건드리지 않음)
/integrations/nostr_signal : Nostr 릴레이로 서명·NIP-44 암호화된 협상 메시지 주고받기와 검증(신선도·중복·서명·수신자)
/integrations/rtc_host : webrtc-rs로 오퍼에 답하고 DataChannel을 Link로 제공(조각 나누기, 키당 연결 하나)
/modules/workspace : 사이드바 배치(워크스페이스=작업 폴더, 탭=터미널 세션) 정리와 기본값
/modules/git : 작업 폴더 git의 층 스택 조립, 작업 폴더·기준 설정, 브랜치 전환·생성
/integrations/git_cli : git 실행 파일의 기계용 출력(porcelain v2, -z, 통합 diff) 읽기
/integrations/loom_file : 외부 파일 여부 조회, 네이티브 파일 선택, JSON 직렬화, 앱 데이터 JSON 읽기·쓰기, 대상 토큰 및 임시 파일 교체, src/bundle.rs의 폴더 선택과 새 파일 쓰기
/modules/skill_bake : 문서 굽기(lib.rs 진입 → src/slots.rs 슬롯 항목 수집 → src/render.rs Markdown·YAML 작성), src/model.rs 그래프 데이터, src/communication.rs 연결별 언어·포맷·보내는 메시지, src/instructions.rs 지시 사항, src/phrases.rs 지시 문구, src/seed.rs 블록 시드·로케일, src/output.rs 결과·이슈, src/project_file.rs 프로젝트 파일 데이터 및 참조 검사, src/graph.rs 그래프 규칙, src/bundle.rs 내보내기 목록·경로 충돌 검사, src/external.rs 드롭 분류와 경로 재사용, src/agent_docs.rs 에이전트 기본 문서 진입 줄, src/tests.rs 변환 검증
/ui : Solid.js 프론트엔드 (SUI)
    /shell : 진입점(main.tsx, 서비스 워커 등록)·전역 스타일·연결 상태별 루트 조립(App.tsx)
        /platform : 홈 화면 추가 판정(install.ts)과 브라우저별 전략(beforeInstallPrompt.ts, iosShareSheet.ts)
    /screens/pairing : 등록 안 된 기기의 홈 화면 추가 안내와 페어링 코드 입력, Easy Connect 링크 복사·붙여 넣기
    /screens/workspace : 그래프·속성·문서와 화면 상태 (파일별 역할은 architecture.md)
        /install/offerInstall.ts : 브라우저 탭에서 연 등록 기기에 앱이 없을 때만 홈 화면 추가 다이얼로그(Chromium 설치 이벤트가 있을 때, iOS는 한 번), 띄운 뒤 30일 조용히, "나중에"면 설정 → 모바일 안내
    /services/bundle.ts : 내보내기 진단(호스트) 및 일괄 쓰기(IPC)
    /services/window.ts : 창 최소화·최대화·닫기(트레이로)
    /services/native.ts : 데스크톱 창 여부, 로컬 세션, 종료 확인 IPC
    /services/host.ts : 호스트 연결 하나(WebSocket 또는 Easy Connect, 명령·이벤트·연결 상태·재연결·버전 새로고침)
    /services/easyTarget.ts : Easy Connect 대상(주소 조각의 데스크톱 키·릴레이·티켓, 기기 키 보관)
    /services/easy.ts : Easy Connect 협상(Nostr)과 WebRTC DataChannel 연결 (지연 로딩)
    /services/remote.ts : 원격 접근·페어링·기기 관리 명령
    /services/push.ts : 이 기기의 알림 구독·해지(브라우저 Push API)와 시험 알림 명령
    /services/external.ts : 네이티브 드롭 이벤트와 외부 파일 조회 IPC
    /services/files.ts : 프로젝트 열기와 저장 IPC
    /services/bake.ts : templates·bake 호스트 명령 및 입출력 타입
    /services/usage.ts : 모델별 when 이력 호스트 명령
    /services/git.ts : git 스택·브랜치 호스트 명령, 폴더 고르기 IPC
    /shared/components/Firewall.tsx : 위젯별 오류 표시
    /shared/tokens : vanilla-extract 디자인 토큰 (contract + theme)
/index.html, /vite.config.ts, /tsconfig.json : 프론트 빌드 설정 (vite 개발 서버가 /ws·/api를 호스트로 넘김)
/wrangler.jsonc : 웹 앱 배포 설정 (Cloudflare Workers Builds가 읽음: dist/, app.dliteloom.com, Worker 스크립트 없음) (Easy Connect 사이트)
/public : 웹 앱 매니페스트·서비스 워커(오프라인 셸, 알림 표시·누르면 앱 열기)·아이콘 (빌드 시 dist로 복사)
/Cargo.toml : Rust 워크스페이스 루트
/docs : 프로젝트 문서들
    /architecture.md : FSA·SUI 인스턴스 문서 (스택 핀, 세그먼트 사전, 호출 경계)
    /sui : Solid.js 관련 스펙 및 준수사항
        /SUI-Architecture.md : 프론트엔드 계층 최상위 문서
        /runtime.md : 반응성, 안정성 및 상태 관리 규칙
        /visual.md : 스타일링 관리
        /when_ui_freeze.md : ui freeze시 대처 방법
    /INDEX.md : 본 문서
    /project.md : 전체 프로젝트 지시사항
/sample-docs
    /d-light-paseo : paseo ADE를 단일 타겟으로 최적화한 스킬 예시,
        /bin : 스크립트 파일 (AI가 skills조회시 스크립트내용까지 읽지 않게 하기위한 폴더 분리)
        /skills : 에이전트 관리 스킬 모음집, 문서 예시 데이터
            / ...
