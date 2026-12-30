# Federated UI Architecture (UI Constitution) — v1

특정 프로젝트를 서술하지 않는 **프론트엔드 메타 헌법서**다. 백엔드 FSA v2와 대칭되며, Solid.js 2.0 + TypeScript + vanilla-extract 기반 `ui/`에서 **AI 컨텍스트 크기를 최소화하고 스파게티를 구조적으로 차단**하기 위한 비자명한 규칙만 담는다.

- **메타 / 인스턴스 계약:** 프로젝트는 이 문서를 상속하는 인스턴스 문서 1개에 메타 버전을 핀하고, 프로젝트 고유 항목(스택 버전, 호출 경계, 화면 트리, 공용 프리미티브, 플랫폼/i18n 선언)만 기록한다. **중복 서술은 드리프트다.**
- **참조 표기:** `(UI N-M)` = 제N장 M조.

---

## Chapter 1. Governing Principles (FSA 대칭 · 스파게티 방지)

**1-1 (Subscribe > Own)** 컴포넌트는 공유 상태를 소유하지 않고 구독한다. 화면 루트나 컨테이너가 하위 컴포넌트의 상태·판단·DOM을 중앙에서 독점하는 **제어 평면(Control Plane)**을 금지한다.

**1-2 (Facts > Commands)** 세션·스토어 계층은 **사실(reactive signals, state)**만 발행한다. 각 화면·위젯은 사실을 구독해 스스로 동작한다.

**1-3 (Autonomous DOM Ownership)** 각 화면·위젯은 자신의 DOM(스크롤, 포커스, 클릭/키보드 이벤트, 애니메이션)을 단독 소유한다.
- 부모가 `bind` 핸들이나 ref 콜백으로 자식 내부 DOM을 끌어올려 직접 조작하는 것을 금지한다.
- 자식이 부모를 호출하고 부모가 다시 자식의 DOM을 건드리는 **부메랑 호출**을 금지한다.
- 교차 뷰 조율이 필요하면 명령형 ref 호출 대신 세션이 **사실 신호**(예: `focusSeq`, `draftEvent`)를 발행하고 대상 뷰가 구독해 스스로 처리한다.

**1-4 (1 Feature = 1~2 Files)** 하나의 기능을 이해하거나 수정하기 위해 AI(또는 개발자)가 3개 이상 파일을 왕복해야 한다면 경계가 잘못된 것이다.
- **3단 이상 Prop Drilling 금지:** 중간 컴포넌트가 사용하지 않는 props를 통과시키는 구조가 보이면 즉시 Store 또는 인스턴스 Context 구독으로 전환한다.
- **Thin Shell:** 화면 루트(`<Screen>.tsx`)는 세션 생성·Context 제공·레이아웃 조립만 담당한다. 세부 마크업·스타일·인터랙션은 하위 영역 폴더로 내린다.

**1-5 (Concrete Naming & No Preemptive Structure)**
- `components/`·`hooks/`·`utils/`·`common/` 같은 기술별 수평 바구니를 금지한다. 폴더 이름만으로 **"여기에 들어가면 안 되는 것"**이 판별돼야 한다(예: `chat/`, `surface/`, `grid/`, `session/`).
- 승격·분리는 **실제 소비자 범위**로만 결정한다. "나중에 공유될 수도 있다"는 이유로 `shared/`나 화면 루트로 선제 승격하지 않는다(실제 2곳 이상일 때 승격, 1곳으로 줄면 강등).

---

## Chapter 2. Structure & Dependency Graph

**2-1 (4개 영역과 단방향 의존)** `ui/`는 백엔드 도메인 트리를 미러링하지 않고 화면 단위로 자른다.

| 영역 | 역할 | import 허용 대상 |
|---|---|---|
| `shell/` | 진입점(`main.tsx`), 전역 스타일(`global.css.ts`), 화면 스택 조립(`App.tsx`, 기본 화면 상시 마운트 + `<Show>` 오버레이) | `screens`, `shared` |
| `screens/` | 화면 단위 수직 슬라이스 | `services`, `shared` (**타 화면 금지**) |
| `services/` | 백엔드 경계 어댑터 (1파일 = 1커맨드 그룹, 도메인 타입 co-locate) | 런타임 API만 (`ui/` 내부 import 금지) |
| `shared/` | 디자인 토큰, 원자 컴포넌트(`Firewall` 등), 앱 전역 Store, 백엔드 라벨 맵 | `shared/` 내부만 |

**2-2 (백엔드 경계 3원칙)**
1. 백엔드 호출은 `ui/services`를 거쳐 커맨드 표면만 본다(백엔드 모듈 직접 인지 금지).
2. `ui/services`에 화면 표시 판단(정렬·필터·접기)·화면 상태·도메인 규칙을 두지 않는다.
3. **데이터량에 비례하는 계산**(전체 정렬·집계·파싱·해시)은 백엔드에 위임한다. 프론트에는 화면 표시량에 비례하는 계산과 매 프레임 상호작용 루프만 남긴다.

**2-3 (화면 내부 골격과 의존 방향)**
```text
screens/<screen>/
  <Screen>.tsx + .css.ts      Thin Shell — 세션 생성, Context 제공, 레이아웃 조립
  <영역>/                     시각 영역 1개 = 폴더 1개 (예: chat/, surface/, grid/)
  session/ 또는 state/        화면·인스턴스 상태 및 통신 (DOM/JSX 금지)
  interactions/               위젯 비귀속 제스처·단축키·메뉴·다이얼로그 창구
```
- `화면 루트 → 모든 하위` 허용 / `영역 폴더 → session·state·interactions·공용 직파일` 허용 / **영역 폴더 → 타 영역 폴더 직접 import 금지** / `하위 → 화면 루트` 금지.
- 새 코드 작성 전 기존 구현(`shared/components/`, 같은 화면 폴더, `services/`, `shared/tokens/`)을 먼저 검색해 재사용·확장한다.

---

## Chapter 3. State, Subscription & Input Routing

**3-1 (상태 3티어와 구독 채널 선택)**

| 티어 | 정의 | 구현 및 위치 |
|---|---|---|
| **Local** | 단일 컴포넌트 내부 UI 상태 | 컴포넌트 내부 `createSignal` (export 금지) |
| **Shared (싱글턴)** | 화면·앱 전체에서 1개만 존재하는 공유 상태 | 모듈 스코프 Store (`screens/<screen>/state/` 또는 `shared/state/*Store.ts`). **읽기 접근자 + mutator만 export** (원시 setter 노출 금지) |
| **Shared (다중 인스턴스)** | 탭·분할 페인처럼 동일 화면 인스턴스가 동시에 여럿 존재 | **인스턴스 스코프 `Context`** (`session/useXSession.ts` + `session/xContext.ts`, Solid 2.0 `<Ctx value={session}>` + `useX()`). 다중 인스턴스 상태를 props drilling으로 내리지 않는다 |
| **Backend Data** | `ui/services`로 조회·변경하는 데이터 | 읽기: async `createMemo` + `<Loading>`/`<Errored>` / 쓰기: `action()` + `createOptimistic` |

- 백엔드 push 이벤트는 컴포넌트마다 구독하지 않는다. `services/` 브릿지가 구독을 소유하고, Store/Session 초기화 시 1회 등록해 mutator로 반영한다.

**3-2 (IPC 복사 금지 & 누적 페이징 예외)**
- async `createMemo` 결과를 별도 `createSignal`에 복사하지 않는다(stale 원인). 재조회 표시는 `isPending()`, 전환 중 값 유지는 `latest()`, 강제 갱신은 `refresh()`를 쓴다.
- **유일한 예외 — 커서 기반 무한 스크롤 누적:** 이 경우에만 `createSignal`에 누적하며 다음 6의무를 진다: ① 요청마다 세대 키 대조(불일치 시 폐기) ② 첫 페이지는 교체·이후는 append ③ 중복 방지 래치는 신호 밖 일반 변수 ④ 방금 쓴 커서 등은 인자로 전달 ⑤ 페이지 단위 = 화면 행 단위(접기/묶기는 백엔드 처리) ⑥ `<Loading>`/`<Errored>` 경계 유지.

**3-3 (포커스 기반 키 라우팅)** 같은 키가 영역마다 다르게 동작할 때 선택 상태로 분기하지 않고 **포커스 스코프 생몰**로 라우팅한다. `onFocusOut`에서는 반드시 `!el?.contains(e.relatedTarget as Node | null)`로 내부 이동을 걸러낸다.

**3-4 (Blueprint-Spec-Mechanism 선언형 조립 패턴)** 우클릭 메뉴(`contextMenu`)·표준 모달(`dialog`)처럼 앱 전역에서 반복되는 오버레이 UI는 반드시 3단으로 분리한다:
1. **기계장치(Mechanism):** `shared/interactions/<name>.ts` + `shared/components/<Name>.tsx` — 화면에 하나만 띄우기·위치 보정·키보드 이동·닫기만 담당하며, 어떤 항목이 존재하는지 모른다.
2. **설계도·조립기(Blueprint + `assemble`):** `index.ts` — 앱 전역 목록을 선언적 ID 배열(`["edit", "|", "delete"]`)로 모아두고, 유일한 순수 조립기 `assemble()`이 `null` 생략과 빈 구분선/빈 섹션 제거를 기계적으로 처리한다.
3. **항목 사전(Specs):** 도메인별 순수 함수 파일(`(ctx) => Entry | null`)로 분리한다(단일 거대 파일 금지).
   - `run`·`pick`·`save`는 **반드시 1줄**(화면 핸들러 1회 호출)로 유지한다.
   - 조건 미충족 시 `null`을 반환해 항목을 생략한다(회색 비활성 남용 금지).
   - 단축키와 메뉴 안내는 단일 데이터 소스(예: `GRAPH_KEYS`)를 공유하고, 조립 로직은 DOM 없이 `node --test`로 단위 검증한다.

---

## Chapter 4. Solid 2.0 Runtime Traps & Freeze Defense

**4-1 (금지 API — Solid 1.x 잔재 금지)**
`createResource`, `Index`, `mergeProps`/`splitProps`, `on:`/`oncapture:`, `classList`, `onMount`, `Suspense`/`ErrorBoundary`, `batch()`, `<Ctx.Provider>`(2.0은 `<Ctx value={...}>`).
- `jsxImportSource: "@solidjs/web"`, `strict: true`, `noUncheckedIndexedAccess: true` 필수.

**4-2 (자동 배칭과 되읽기 금지)**
2.0의 모든 setter는 자동 배치되어 동기 블록 안에서 신호를 되읽으면 **이전 값**이 보인다(`tsc`/`vite build` 미검출).
- 갱신은 `set(prev => ...)` 함수형만 사용한다.
- 방금 쓴 값에 의존하는 분기는 그 값을 **인자로 전달**한다.
- 중복 실행 방지 래치·즉시 읽어야 하는 플래그는 **신호 밖 일반 변수**로 둔다.

**4-3 (Props · Effect · Cleanup 함정)**
- **Props 구조분해 금지:** 항상 `props.x`로 접근한다(병합/제외는 `merge`/`omit`).
- **`createEffect(compute, apply)`의 `apply`는 반드시 블록 본문(`{ ... }`)으로 작성한다.** 식 본문(`v => fn(v)`)은 반환값이 cleanup으로 오인되어 런타임 예외를 낸다.
- **`ref` 콜백·`onSettled` 내부 `onCleanup` 금지**(`CLEANUP_IN_FORBIDDEN_SCOPE`). 마운트 후 1회 설치·해제는 `onSettled`에서 cleanup 함수를 `return`한다.
- 화면·위젯의 주요 `createMemo`에는 `{ name: "Component.var" }`를 붙여 진단 시 실명으로 식별한다.

**4-4 (반응 그래프 프리즈 `REACTIVITY_HALTED` 방어)**
경계 밖 uncaught 예외 단 하나가 전체 신호 전파를 영구 정지시킨다.
1. **위젯 경계 방화벽:** 화면 루트가 영역 위젯을 마운트할 때 `ui/shared/components/Firewall.tsx`로 감싼다.
2. **Stale `<Show>` 접근자 재독 금지:** non-keyed `<Show>{u => ...}</Show>`의 접근자 `u()`를 이펙트·핸들러·비동기 콜백에서 읽으면 닫힌 경계 throw가 발생한다. 원천 signal을 읽고 null 가드한다.
3. **`memo()!` 전달 금지:** 전이 플러시 중 null이 흘러 throw된다. `?? []` 등으로 방어하고, 부분 룩업은 `!` 단언 대신 기본값으로 전체 함수화한다.
4. **전역 트랜지션 보류 차단:** 대상 전환 시 `<Loading on={값}>`을 건다(`on`에 접근자 함수 전달 금지 → `LOADING_ON_ACCESSOR`, 같은 데이터를 경계 밖에서 읽기 금지 → `LOADING_ON_OUTSIDE_HOLD`). 같은 대상 내 재로딩은 명령형 로더를 쓴다.
5. **레이아웃 발진 차단:** 실측 폭 기반 스크롤 컨테이너에는 `scrollbar-gutter: stable`을 지정한다.

**4-5 (프리즈 진단 요약 — dev 빌드 전용)**
- **스핀 (무한 루프):** CPU 100%, DevTools Sources F8이 `@solidjs/signals` 내부에서 멈춤, `"Potential Infinite Loop Detected."` → effect의 자기 의존성 재기록 점검.
- **스톨 (영구 정지):** 페인트/hover만 생존, 콘솔에 `[REACTIVITY_HALTED]` + 원인 에러 → 함께 찍힌 원인 에러 또는 stale `<Show>`·미결 IPC 점검.
- `solid-devtools`는 2.0 미지원. DevTools 콘솔에서 `window.__SOLID_DEV__`(`getSources`, `getObservers`, `diagnostics.capture()`)로 그래프를 추적한다.

**4-6 (반응형 값의 추적 누락 `STRICT_READ_UNTRACKED` 방지)**
- 컴포넌트 본문에서 props·신호·스토어 값을 읽어 상수나 `createSignal`의 초깃값으로 고정하지 않는다. 파생값은 접근자나 `createMemo`로 정의하고 JSX 또는 effect의 계산부에서 읽는다. 설정·권한·캐시를 읽는 함수 내부까지 같은 기준을 적용한다.
- `createEffect(compute, apply)`에서 의존성을 추적하는 곳은 `compute`다. 폴더·연결 상태·터미널 크기처럼 작업에 필요한 값을 함께 계산해 `apply`와 하위 함수에 인자로 넘긴다. 비동기 작업은 요청 당시의 ID를 보존하고 결과 반영 전에 현재 대상과 대조한다.
- 최초 캐시 로딩처럼 마운트 시 한 번 필요한 작업은 `onSettled`에 둔다. 권한 변경·재연결·설정 변경에 따라 반복할 작업은 해당 조건을 추적한다. 클릭 시점의 값은 이벤트 핸들러에서 읽는다.
- 종류에 따라 바뀌는 컴포넌트는 `dynamic(() => ICONS[props.kind])`처럼 선택한다. 값이 바뀔 때 하위 UI를 새로 만들어야 하면 `<Show keyed>`의 콜백 값으로 아이콘을 선택하거나 문서 ID를 전달한다. 일반 `<Show>`의 콜백 접근자는 추적 범위에서 호출한다.
- **검증**은 개발 빌드에서 최초 표시와 값 변경을 모두 확인한다. 권한 전환, 폴더·문서 전환, 아이콘 교체·제거, 탭 재활성화와 연결 중 크기 변경 등 해당 경로에서 화면 갱신과 중복 요청 여부를 점검한다. 경고의 호출 스택을 따라 실제 읽기 지점을 찾고, 경고 제거만을 위해 `untrack`을 쓰지 않는다.

**4-7 (파생 상태의 한 프레임 지연 `EFFECT_RELAY_TEAR` 방지)**
- 같은 화면이 원본과 파생값을 함께 읽을 때 effect로 파생값을 다른 신호에 복사하면 새 원본과 이전 파생값이 함께 표시될 수 있다. 순수 계산은 접근자나 `createMemo`에 두고 사용자 입력만 별도 신호에 저장한다.
- 질문지처럼 대상별로 편집 상태가 독립적이면 탭과 요청 ID 등 안정적인 식별자를 `<Show keyed>`에 사용한다. 같은 대상의 데이터가 갱신돼도 입력이 유지되고, 대상이 바뀌면 첫 렌더부터 단계·기본값·버튼 상태가 일치하는지 확인한다.

---

## Chapter 5. Styling, Design Tokens & Strings

**5-1 (1:1 Co-location & 단일 스타일 소유권)**
- 모든 `<Component>.tsx`는 같은 폴더의 `<Component>.css.ts` 하나만 import한다(`ui/componentStyles.test.mjs` 기계 검증).
- 인라인 `style` prop 금지.
- **단일 스타일 소유권:** 한 요소(예: `Message`의 `<article>`)의 스타일을 부모 `.css.ts`와 자식 `.css.ts`에 나눠 쓰지 않는다.

**5-2 (디자인 토큰 강제 & 속성-그룹 1:1 매핑)**
색상·크기·간격·두께·레이어 리터럴을 금지한다. 모든 값은 `ui/shared/tokens/contract.css.ts`의 `vars.*`로만 쓰며, 그룹 선택은 판단이 아니라 CSS 속성으로 기계 결정한다:

| CSS 속성 | 필수 토큰 그룹 | 비고 |
|---|---|---|
| `padding`, `margin`, `gap`, `inset/top/right/bottom/left` | `vars.space.*` | `appearance.textSize` 연동 |
| 컨트롤·행·히트 영역 `width`/`height` | `vars.size.*` | 반응형 유동 스케일 |
| `svg` 아이콘·체크박스 크기 | `vars.icon.*` | `appearance.textSize` 연동 |
| 다이얼로그·시트·팝오버·본문 폭 | `vars.container.*` | `min(px, 92vw)` 캡 내장 |
| 앱 고유 영역 폭(사이드바·컴포저 등) | `vars.layout.*` | 다중 파일 공유 영역만 |
| `border`/`outline`/`ring` 두께 | `vars.stroke.*` | `1`, `2`, `4` |
| `z-index` / `border-radius` / `font-size` / `font-weight` | `vars.zIndex.*` / `vars.radius.*` / `vars.font.size.*` / `vars.font.weight.*` | `font.size`는 `textSize` 연동 |

- **접근성 연동:** `appearance.textSize` 설정이 `font.size.*`, `icon.*`, `space.*`를 한 묶음으로 스왑하므로 리터럴 `px`는 접근성 설정을 깨뜨린다(예외: 터미널 뷰의 `terminal.fontSize`와 상대 의도 단위 `em`/`%`/`vw`/`dvh`).
- **없는 단계가 필요하면** 리터럴을 쓰지 말고 사람과 합의해 토큰을 추가한다.

**5-3 (색상 의미 계약 & 혼합 규칙)**
- **표면 층위 (`vars.color`):** `bg`(앱 바탕) · `surface`(패널·카드·다이얼로그·팝오버·메뉴·툴바·토스트) · `surfaceLight`(surface 위의 보조 표면·내부 카드) · `raised`(모노톤 버튼·컨트롤 전용) · `hover`(포인터 호버) · `selected`(선택·활성 항목).
- **경계선:** `border`(영역·패널·카드·다이얼로그·메뉴·컨트롤 경계).
- **텍스트·신호:** `text` · `textMuted` · `onAccent`(accent 배경 위 텍스트) · `white`(palette 배경 위 아이콘) · `accent`(유일한 강조색) · `success`(정상·연결·저장) · `warning`(경고·진행 중) · `danger`(오류·연결 끊김·파괴적 동작).
- **데이터 전용 색상 (`vars.palette`):** `mint`·`gold`·`violet`는 데이터 카테고리(신택스·git 상태·노드 종류) 전용이며 UI 상태에 쓰지 않는다.
- **`vars.contrast.*` 직접 참조 금지** (`[data-contrast]`가 `color.text`, `color.textMuted`를 스왑한다).
- **투명도·색상 혼합:** 컴포넌트 `.css.ts`에 `color-mix()`를 직접 쓰지 말고 `ui/shared/tokens/color.ts`의 `tint(color, percent)`(투명도) · `mix(a, percent, b)`(토큰 간 혼합) 단일 헬퍼만 사용한다.
- 전역 스타일(`globalStyle`)은 `ui/shell/global.css.ts` 1곳에 한정한다.

**5-4 (문자열 & i18n 경계)**
- 백엔드 발신 사용자 문자열은 **키/코드 + 파라미터**로만 받고, 표시 문구 매핑은 UI가 소유한다.
- i18n 도입 유예 중에는 가짜 딕셔너리(`t.xxx`)를 선제 생성하지 않고 리터럴로 쓰되, 동적 값은 템플릿 리터럴 대신 JSX 형제 노드(`{count}개 항목`)로 분리한다.
- 개발은 한국어로 진행하되, 추후 json 마이그레이션 이후, json파일로 번역본을 관리한다. 따라서 백엔드계층에는 한국어가 남아선 안되며, tsx, ts에 하드코딩 하도록 한다.

**5-5 (크로스브라우저 호환 — iOS Safari / WebKit 제약)**
- CSS `field-sizing: content`는 iOS Safari(WebKit)에서 지원되지 않는다. 여러 줄 자동 확장이 필요한 `<textarea>`는 `field-sizing: content`에만 의존하지 말고, `ref`·`onInput`·값 변경(`createEffect`)·`ResizeObserver`에서 `el.style.height = "auto"; el.style.height = \`${el.scrollHeight}px\`;`로 높이를 직접 동기화한다(인라인 `style` prop이 아닌 명령형 DOM 갱신).
- 최대 높이 캡이 없는 문서 블록형 `<textarea>`는 `overflow: hidden`을 함께 지정해 내부 스크롤바 없이 전체 내용이 펼쳐지게 유지한다.
- 높이가 `auto`인 `display: flex; flex-direction: column` 컨테이너(특히 `narrow` `<dialog>`)의 자식 본문에 `flex: 1`(`flex-basis: 0%`) + `min-height: 0`을 주면 iOS Safari(WebKit)에서 본문 높이가 `0px`로 찌그러진다. `flex: "1 1 auto"`와 `min-height: 0`을 사용해 콘텐츠 높이를 유지하면서 `max-height` 초과 시에만 스크롤되게 한다.
