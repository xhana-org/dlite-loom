# SUI — 반응 그래프 프리즈 진단 런북

Solid 2.0.5 기준(버전 변경 시 재검증). 예방 규칙은 `SUI:runtime 2.1`이 소유하며, 이 문서는 **프리즈가 이미 발생했을 때의 판별 절차와 장비**만 다룬다.

## 1. 전제 — 로그 위치 및 상시 장비

- `pnpm tauri dev` = Solid **dev** 빌드(진단 내장) / `pnpm tauri build` = **prod** 빌드(진단 소거, 단 `[REACTIVITY_HALTED]` + 원인 에러 1줄만 잔존). prod 번들을 진단해야 하면 `@solidjs/vite-plugin`의 `dev: true`(또는 진단 채널만 살리는 `observe: true`)로 임시 빌드한다.
- 프론트 로그는 터미널이 아니라 **앱 창 DevTools 콘솔**에 출력된다(터미널은 Rust 로그 전용). Windows = F12(WebView2) / macOS = 우클릭 → 검사(WKWebView) / Linux = 우클릭 → 검사(WebKitGTK). DevTools는 debug 빌드에서만 열린다.
- 상시 장비(`ui/shell/devDiagnostics.ts`, `import.meta.env.DEV` 동적 import): `DEV.diagnostics.subscribe` 경고, 전역 `unhandledrejection`/`error` 리스너, `window.__SOLID_DEV__ = DEV` 노출.
- 경계(`<Errored>`/Firewall)가 잡은 에러는 전역 리스너에 닿지 않는다 — `configureClientErrors({ onError })`(또는 `render(..., { onError })`)로 콘솔에 남긴다(prod에서도 동작, `ownerPath`로 위치 식별).
- 주요 memo에 `{ name: "컴포넌트.변수명" }`을 붙여 실명 식별한다(`SUI:runtime 1.3`). `(이름 없음)`이 찍히면 그 노드부터 이름을 붙인다.

## 2. 판별 절차 (스핀 vs 스톨)

| 구분 | 스핀 (무한 루프) | 스톨 (그래프 영구 정지) |
|---|---|---|
| 증상 | 완전 무반응, 웹뷰 프로세스 CPU 100% | 페인트·hover·rAF는 생존, 데이터 영역·클릭만 먹통 |
| 로그 | `"Potential Infinite Loop Detected."` (dev) | `[REACTIVITY_HALTED]` + 원인 에러 (이후 쓰기 `Update ignored`) |
| 주원인 | effect가 자기 의존성을 재기록 | 미결 Promise, 경계 밖 예외/rejection, stale `<Show>` 접근자 |

**진단 순서:**
0. **위젯 에러 패널 확인:** Firewall(`SUI:runtime 2.1`) 패널이 떠 있으면 전면 프리즈가 아니라 격리된 위젯 예외다. 패널 문구 + DevTools 스택으로 즉시 추적.
1. **DevTools 콘솔 확인:** `[REACTIVITY_HALTED]`가 있으면 함께 찍힌 원인 에러가 종착점(2단계 생략). 없으면 `[solid:*]` / `[unhandledrejection]` / `[window.error]` 확인.
2. **Sources 탭 F8 (Pause):** `@solidjs/signals` 내부에서 멈추면 **스핀**(콜스택 위로 추적). idle이면 **스톨** 확정.
3. **스톨 분기:** 마지막 `invoke`가 미응답이면 Rust 데드락/블로킹 점검; 콘솔에 `StatusError: Attempting to access a stale value from <Show>`가 있으면 `§3` 확인.
4. **그래프 걷기:** 콘솔에서 `__SOLID_DEV__.getSources(node)`, `.getObservers(sig)`, `.getChildren` / `.getParent` / `.getSignals` 활용 (async 스택은 Sources의 Async stack traces로 추적).

## 3. 내장 진단 코드 및 상습 패턴

- **핵심 코드 (dev.js):** `REACTIVITY_HALTED`(영구 정지), `ASYNC_OUTSIDE_LOADING_BOUNDARY`(경계 밖 async 읽기), `NO_OWNER_EFFECT` / `RUN_WITH_DISPOSED_OWNER` / `SETTLED_CLEANUP_UNOWNED`(소유권·정리 누수), `PENDING_ASYNC_UNTRACKED_READ` / `REACTIVE_WRITE_IN_OWNED_SCOPE` / `FLUSH_IN_EFFECT_CALLBACK`(실행 단계 위반).
  - 비동기 경계 오용: `LOADING_ON_ACCESSOR`(`on`에 함수 전달), `LOADING_ON_OUTSIDE_HOLD`(같은 데이터를 경계 밖에서도 읽음 → fallback 불가시), `CLEANUP_IN_FORBIDDEN_SCOPE`(ref 콜백·`onSettled` 안 `onCleanup`) — 예방 규칙은 `SUI:runtime 2.1`·`2.2`.
  - 구간 캡처: `__SOLID_DEV__.diagnostics.capture()` (`.events` / `.clear()` / `.stop()`). 전체 코드 목록(80여 종)은 `@solidjs/signals/dist/types/core/dev.d.ts`의 `DiagnosticCode`, 코드별 설명은 `https://docs.solidjs.com/reference/solid-js/diagnostics/<slug>` 참조.
- **상습 패턴 — stale `<Show>` 접근자:** 경계 밖(화면 루트·전역 리스너·경계 누락 하위)에서 `asyncWrite → flush` 시점에 이미 폐기된 `<Show>` 하위가 키드 접근자를 재독하면 `REACTIVITY_HALTED`로 앱 전체가 정지한다(웹뷰 새로고침으로만 복구). 대상 전환·화면 전환 직후 이전 Promise가 늦게 도착하거나 memo가 null로 플러시되는 지점이 상습 발생처다.

## 4. 제약

- `solid-devtools`는 1.x 전용(0.34.x, `solid-js ^1.9` peer — 2.0 미지원). 그래프 걷기는 `__SOLID_DEV__`로만 한다.
- 프리즈 재현과 상세 진단은 반드시 `pnpm tauri dev`에서 수행한다.