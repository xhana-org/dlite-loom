# D-light Loom — 아키텍처 인스턴스 문서

메타 규칙은 재서술하지 않는다. 이 문서는 프로젝트 고유 선언만 담는다.

## 1. FSA 인스턴스 (pin: FSA v2)

- **세그먼트 사전 (3-2):** 백엔드는 Rust 단일 언어 → 세그먼트 계층 프로젝트 전역 생략(3-5). `ui/`는 TypeScript 별도 트리(3-1 면제).
- **core 계층 (4-3):** `core/contract`의 FileProbe(소유자 loom_file)는 파일 여부 조회 계약, BundleFile(소유자 skill_bake)은 출력 상대 경로와 완성된 바이트의 계약이다.
- **모듈:** `modules/skill_bake`가 내장 YAML·Markdown 템플릿, 프로젝트 입력과 문서별 출력·진단 형식 및 순수 변환을 소유한다.

| 채널 | 연결 | 데이터 |
|---|---|---|
| 6-1 | skill_bake::inspect_files → FileProbe ← loom_file::NativeFiles | app이 inspect_files에 주입, 절대 경로 파일 여부·확장자 분류·공용 경로 재사용 ID |
| 6-6 | app → loom_file::Files + skill_bake::Document::validate | open_project·save_project, .loom v1~v3 읽기, v3 저장 (그래프·메시지·위치·ID 카운터·선택적 스크립트 본문·공용 파일 reference 플래그(기본 false)·연결의 출발/도착 포트 `sourcePort`·`targetPort`·역할 스택 `docked`·이름 고정 `named`·모델 선택 `choices`·모델 정의 `catalog`) |
| 6-6 | app → skill_bake::templates | 노드 종류별 기본 본문 |
| 6-6 | app → skill_bake::bake | 프로젝트 스냅샷 + 문서 ID → 본문과 진단 (역할 스택의 스킬은 참조 문서, 모델 노드에서 체크한 모델은 그 역할에 일을 보내는 문서의 모델 규칙 블록 `models`, when이 비면 모델 정의의 추론 강도·모델 설명) |
| 6-6 | app → loom_file::read_app_json·write_app_json | usage_history·save_usage_history, 앱 데이터 폴더(데스크톱 app_data_dir, 모바일 app_local_data_dir)의 `model-usage.json` — 모델 키별 최근 when 문구 |
| 6-6 | app → skill_bake::plan_export | plan_export, 문서(모델 노드 제외)와 본문이 있는 공용 스크립트의 출력 경로·진단 |
| 6-6 | app → skill_bake::export_bundle + loom_file::write_bundle | export_bundle, 같은 스냅샷 재검사 후 BundleFile 목록의 UTF-8 바이트를 새 하위 폴더에 일괄 쓰기 |

- **호출 경계 (5-4):** Tauri IPC — `invoke` 커맨드 + `listen` 이벤트. 커맨드 표면은 `app/`이 소유.
- **컴포지션 루트:** `app/` (Tauri 실행 크레이트, Cargo 워크스페이스 멤버). 새 Rust 크레이트는 루트 `Cargo.toml`의 `members`에 등록.

## 2. SUI 인스턴스 (pin: SUI v2)

- **스택 핀:** solid-js 2.0.5 · @solidjs/web 2.0.5 · @solidjs/vite-plugin 3.0.1 · vite 8.4.2 · TypeScript 7.0.2 · @vanilla-extract/css 1.21.3 · @vanilla-extract/recipes 0.5.7 · @vanilla-extract/vite-plugin 5.2.6 · shiki 4.6.1 · Tauri 2.13 (api/cli/crate)
- **백엔드 호출 경계:** `@tauri-apps/api` 를 `ui/services/` 에서만 import.
- **대상 플랫폼:** 데스크톱 단일 창 (플랫폼 매트릭스는 `3`).
- **진단 런북:** `docs/sui/when_ui_freeze.md`, 장비 `ui/shell/devDiagnostics.ts` (`OBSERVE.diagnostics`, `DEV`).
- **i18n:** 백엔드는 코드+페이로드만 발신. 프론트 문자열은 JSON 상태 라우팅 테이블 도입 전까지 유예(SUI:visual 2 유예 규칙).
- **키 라우팅 창구 (SUI:runtime 2.3):** `screens/workspace/interactions/shortcuts.ts` — 단일 `keydown`, `KeyboardEvent.code` 물리 키, `Mod`=Ctrl/Meta. 적용처: FileBar(열기·저장, 바깥 층), Graph 캔버스 포커스 스코프(삭제·전체 선택·취소·확대/축소).
- **화면:** `screens/workspace`에서 메모리 편집 → `services/bake.ts`의 단건 IPC 조회 → Shiki JS 강조. 문서 모드(edit/preview)와 그래프 조작(idle/move/connect)은 독립 상태다.
- **화면 구성:** 영역별 `.css.ts`를 사용하며 Routing은 Inspector 스타일을 공유한다.

| 파일 | 역할 |
|---|---|
| shared/components/Firewall.tsx | 영역별 오류 격리와 재시도 |
| services/bundle.ts | 내보내기 목록과 폴더 생성 IPC |
| exportDialog/ExportDialog.tsx | 사전 진단, 편집 대상 이동, 내보내기 결과 |
| services/external.ts | 네이티브 드롭 구독·해제와 파일 조회 IPC |
| services/files.ts | 네이티브 파일 선택과 저장 대상 토큰 IPC |
| services/window.ts | 네이티브 종료 요청 구독과 해제, 창 종료 |
| FileBar.tsx | 열기·저장·다른 이름으로 저장, 편집 버전 비교와 교체·종료 확인 |
| Workspace.tsx | 좌측 그래프(단일 선택 시 하단 속성 슬라이드)·우측 문서 패널 조립 |
| interactions/shortcuts.ts | 물리 키 기반 단축키 창구와 스코프 층 |
| graph/Graph.tsx | 휠·핀치 확대, 영역 다중 선택·묶음 이동, 스킬·모델 끌어 쌓기/Ctrl 복사, 연결과 화살표 끝 재연결·해제, 네이티브 드롭 대상 선택 |
| graph/Card.tsx | 노드 카드, 역할 아래 스택 카드, 가장자리 연결 영역과 포트 |
| graph/ports.ts | 포트, 곡선 연결, 역할 간 평행 직선 양방향 화살표 |
| inspector/Inspector.tsx | 상단 종류·이름 즉석 수정·문서 형식(yaml/markdown/txt) 칩, 속성, 스택, 공용 스크립트·외부 문서 경로 수정과 재확인 |
| inspector/Models.tsx | 모델 노드의 사용 모델 체크, 모든 모델의 when 상시 입력(미체크는 흐리게)과 이력 추천 |
| inspector/Routing.tsx | 직접 참조와 통신 여부, 방향별 언어·메시지·스킬 ID |
| state/routingSample.ts | 역할 라우팅 예제 데이터 |
| document/Document.tsx | 본문 오버라이드와 베이크 조회 |
| document/Code.tsx | 강조 및 입력 스크롤 동기화 |
| document/Catalog.tsx | 탭 계층 모델 정의 편집 |
| state/models.ts | 모델 정의 파싱·직렬화, 선택 키, when 이력 병합 |
| services/usage.ts | when 이력 읽기·쓰기 IPC |
| state/session.ts | 단일·다중 선택, 위치, 묶음 이동과 문서 전환 |
| state/graph.ts | 예제, 노드·연결·기능 스택 편집, 역할 스택(쌓기·복사·오케스트레이터 판정) |
| state/workspaceStore.ts | 화면 구독 및 변경 API |
| state/graph.test.mjs | 편집·참조·전환 테스트 |

## 3. 플랫폼 & 빌드

| OS | 지원 | 웹뷰 | 번들 |
|---|---|---|---|
| **Windows 10/11 x64** | **1차 타깃 · 기준 빌드 호스트** | WebView2 (Evergreen) | NSIS `.exe`, MSI |
| Linux x64 | 예정 | WebKitGTK 4.1 | `.deb`, `.AppImage`, `.rpm` |
| macOS (arm64/x64) | 예정 | WKWebView | `.app`, `.dmg` |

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
| `pnpm tauri dev` | 데스크톱 앱 개발 실행 (Vite 1420 포트) |
| `pnpm tauri build` | 배포 번들 빌드 |
| `pnpm typecheck` | TS 타입 검사 |
| `pnpm test` | 화면 상태 테스트 (Node 24) |
| `cargo test -p skill_bake` | 문서 변환 테스트 |
