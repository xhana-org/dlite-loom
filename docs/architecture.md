# D-light Rig — 아키텍처 인스턴스 문서

메타 규칙은 재서술하지 않는다. 이 문서는 프로젝트 고유 선언만 담는다.

## 1. FSA 인스턴스 (pin: FSA v2)

- **세그먼트 사전 (3-2):** 백엔드는 Rust 단일 언어 → 세그먼트 계층 프로젝트 전역 생략(3-5). `ui/`는 TypeScript 별도 트리(3-1 면제).
- **core 계층 (4-3):** 아직 없음. 첫 공유 사실이 생길 때 `core/contract`부터 추가.
- **도메인/모듈 목록:** 아직 없음.
- **협력 케이스 표 (6-7):** 아직 없음.
- **호출 경계 (5-4):** Tauri IPC — `invoke` 커맨드 + `listen` 이벤트. 커맨드 표면은 `app/`이 소유.
- **컴포지션 루트:** `app/` (Tauri 실행 크레이트, Cargo 워크스페이스 멤버). 새 Rust 크레이트는 루트 `Cargo.toml`의 `members`에 등록.

## 2. SUI 인스턴스 (pin: SUI v2)

- **스택 핀:** solid-js 2.0.5 · @solidjs/web 2.0.5 · @solidjs/vite-plugin 3.0.1 · vite 8.4.2 · TypeScript 7.0.2 · @vanilla-extract/css 1.21.3 · @vanilla-extract/recipes 0.5.7 · @vanilla-extract/vite-plugin 5.2.6 · shiki 4.6.1 · Tauri 2.13 (api/cli/crate)
- **백엔드 호출 경계:** `@tauri-apps/api` 를 `ui/services/` 에서만 import.
- **대상 플랫폼:** 데스크톱 단일 창 (플랫폼 매트릭스는 `3`).
- **진단 런북:** `docs/sui/when_ui_freeze.md`, 장비 `ui/shell/devDiagnostics.ts`(첫 화면 생길 때 생성).
- **i18n:** 백엔드는 코드+페이로드만 발신. 프론트 문자열은 JSON 상태 라우팅 테이블 도입 전까지 유예(SUI:visual 2 유예 규칙).
- **화면 목록:** 아직 없음.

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
