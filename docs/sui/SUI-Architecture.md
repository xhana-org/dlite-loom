# Solid UI Architecture (SUI) — v2

특정 프로젝트를 서술하지 않는 **메타 아키텍처 진입점**이다. Solid.js 2.0 + TypeScript + vanilla-extract 프론트엔드(`ui/`)의 구조와 작성 규칙을 소유하며, 백엔드 FSA 메타 문서와 대칭 관계다.

## 1. 문서 계약 (메타 / 인스턴스)

- 각 프로젝트는 이 메타를 상속하는 **인스턴스 문서** 1개를 두고 메타 버전을 핀한다(예: `SUI v2`). 메타 개정은 소급되지 않으며 명시적 마이그레이션으로 올린다.
- 인스턴스 문서는 메타 규칙을 재서술하지 않는다(**중복은 드리프트다**). 인스턴스 전용 선언 항목:
  - 스택 버전 핀, 백엔드 호출 경계 구체(IPC·URI 스킴 등)
  - 화면 목록 및 화면별 기준 폴더 트리, `shared/` 직파일 목록
  - `services/` 선언값(배치 큐·이벤트 브릿지), 키 라우팅 창구 구현 위치
  - 프로젝트 선언값(i18n 상태/방식·대상 플랫폼·진단 런북 위치) 및 규칙 적용처
- 참조 표기: 코드 주석과 문서에서 `SUI:core 4.3`, `SUI:runtime 2.1`, `SUI:visual 1.2`, `SUI:freeze 2`처럼 문서 식별자와 장 번호로 가리킨다.

## 2. 표준 스택

| 역할 | 패키지 | 필수 제약 |
|---|---|---|
| 프레임워크 | `solid-js` + `@solidjs/web` (2.0) | 구체 버전은 인스턴스 핀 (최신버전 조회 필요) |
| 언어 | TypeScript | `strict: true`, `noUncheckedIndexedAccess: true`(필수), `jsxImportSource: "@solidjs/web"` |
| 스타일링 | `@vanilla-extract/css` + `recipes` | 컴파일 타임 CSS, 인라인 `style` 금지 |
| 백엔드 경계 | 인스턴스 선언 (Tauri IPC·HTTP 등) | `ui/services` 경유만 허용 (`4.1`) |

- **Solid 2.0 금지 API:** `createResource`, `Index`, `mergeProps`/`splitProps`, `on:`/`oncapture:`, `classList`, `onMount`, `Suspense`/`ErrorBoundary`, `batch()`. 베타 시그니처는 설치 버전 릴리즈 노트로 확인한다.
- SEO·웹 라우팅·프리렌더는 다루지 않는다(데스크톱 앱 전제).

## 3. 문서 라우팅 (온디맨드 로드)

이 문서를 기본으로 읽고, 현재 작업에 해당하는 하위 문서만 추가로 연다.

| 작업 유형 | 추가 로드 문서 | 다루는 내용 |
|---|---|---|
| 컴포넌트 작성, 반응성, 상태·Store, IPC 읽기/쓰기, 키 라우팅 | `runtime.md` | 반응성 기본, 프리즈 방어, 비동기 트랜지션, 포커스 키 라우팅, 상태 티어·Store·IPC 읽기/쓰기·누적 페이징 |
| 토큰, `.css.ts`, `recipe()`, 창 크기 대응, UI 문자열·i18n | `visual.md` | vanilla-extract 토큰·스타일·레이아웃, UI 문자열 및 i18n 경계 |
| UI 프리즈(스핀/스톨), `REACTIVITY_HALTED` 디버깅 시에만 | `when_ui_freeze.md` | DevTools 진단 절차, 내장 코드, stale `<Show>` 대응 런북 |

## 4. 구조, 배치 및 컨벤션

### 4.1 백엔드와의 경계

`ui/`는 백엔드 도메인 트리를 미러링하지 않는다. 백엔드(FSA)와의 경계 규칙은 셋뿐이다:
1. 백엔드 호출은 `ui/services`를 거쳐 커맨드 표면만 본다(백엔드 모듈 직접 인지 금지).
2. `ui/services`에 화면 표시 판단(정렬·필터·접기)·화면 상태·도메인 규칙을 두지 않는다.
3. 백엔드 발신 사용자 문자열은 키/코드로만 받고, 표시 문구 매핑은 UI 계층(`shared/backendLabels.ts` 또는 인스턴스가 선언한 UI 상태 라우팅 테이블)이 소유한다.

### 4.2 4개 폴더와 단방향 의존

| 폴더 | 역할 | import 허용 대상 |
|---|---|---|
| `shell/` | 진입점·전역 배선·화면 스택 조립 | `screens`, `shared` |
| `screens/` | 화면 단위 슬라이스 | `services`, `shared` (**타 화면 폴더 금지**) |
| `services/` | 백엔드 경계 어댑터 | 런타임 API만 (`ui/` 내부 import 금지, 도메인 타입은 co-locate) |
| `shared/` | 토큰·원자 컴포넌트·앱 전역 상태·도메인 중립 유틸 | `shared/` 내부만 (`ui/` 밖 참조 금지 — 공용 에셋은 `ui/` 안으로 복사) |

화면끼리의 접점은 `shared/`와 `services/` 둘뿐이다.

### 4.3 배치 결정 트리 및 승격 원칙

새 코드는 위에서부터 처음 맞는 자리에 둔다:

0. **데이터량에 비례하는 계산인가?** (전체 정렬·집계·그룹핑·해시·파싱) → **백엔드 커맨드로 위임**. 예외는 매 프레임 상호작용 루프(타이핑·호버·드래그)뿐이다. 프론트에는 화면 표시량에 비례하는 계산만 남겨 무거운 반응 그래프 생성을 차단한다(`SUI:runtime 2.1`).
1. **백엔드 경계인가?** (커맨드 호출·커스텀 URI·이벤트 브릿지·창 API) → `services/<커맨드그룹>.ts` (1파일 = 1커맨드 그룹). 소유 범위: DTO 매핑, `listen()` 구독 브릿지 헬퍼 노출, 창 API 어댑터, 호출 인자 준비, 인스턴스 선언 배치 큐. 판단·상태·규칙 금지(`4.1`).
2. **실제 소비자가 2개 화면 이상인가?** → `shared/` (`state/*Store.ts`, `components/`, `tokens/`, 순수 유틸·규칙 테이블·공용 스타일은 루트 직파일). 예외: 백엔드 라벨 매핑(`4.1` ③)은 소비자 수와 무관하게 `shared/`에 둔다.
3. **한 화면의 것인가?** → `screens/<화면>/`:
   - 한 위젯만 쓴다 → 해당 위젯 폴더
   - 여러 위젯이 공유한다 → 화면 루트 계층(`state/`, `interactions/`, 루트 직파일)
4. **화면 마운트·전역 배선인가?** → `shell/`

어디에도 맞지 않으면 책임이 섞인 것이므로 쪼갠 뒤 다시 배치한다.

**승격·강등 단일 원칙 (컴포넌트·상태·유틸 공통):** 배치는 오직 **실제 소비자 범위**로만 결정한다. "나중에 공유될 수도 있다"는 이유로 `shared/`나 화면 루트로 선제 승격하지 않으며, 실제 두 번째 소비자가 생길 때 올리고 소비자가 줄면 다시 내린다.

### 4.4 화면 및 Shell 골격 (Thin Root)

```text
screens/<screen>/
  <ScreenName>.tsx + .css.ts   화면 루트 — 레이아웃 조립·오케스트레이션 전용(thin). 위젯 마운트는 Firewall로 감싼다(SUI:runtime 2.1)
  <영역위젯>/                    시각 영역 1개 = 폴더 1개 (컴포넌트 + css + 전용 유틸). 단일 파일이면 직파일 허용
  state/                       화면 스코프 상태 모듈 (실제 파일 발생 시 생성)
  interactions/                위젯 비귀속 제스처·명령 기계장치 (DnD·러버밴드·컨텍스트메뉴)
  <공용직파일>.ts               화면 공용 모델·순수 유틸·문구 조립
```

- `state/`·`interactions/`는 해당 성격의 파일이 실제로 생길 때 만든다. 단일 파일 위젯은 직파일로 두고, 여러 파일이 되는 순간 폴더로 묶는다. 위젯 폴더 내부 조직은 자유다.
- **화면 내부 import 방향:** 화면 루트 → 모든 하위 허용(조립자) / 위젯 폴더 → 직파일·`state/`·`interactions/` 허용 / **위젯 폴더 → 다른 위젯 폴더 금지**(공유물은 화면 루트 계층으로 올린다) / 하위 → 화면 루트 금지(순환).
- 한 파일에 성격이 섞이면 쪼갠다 — 이름만으로 "여기 들어오면 안 되는 것"이 판정돼야 한다.
- 각 화면의 실제 폴더 트리(파일별 한 줄 역할)는 인스턴스 문서가 유지하며, 재배치·신설 시 목표 상태의 기준이 된다.

**shell 구성:**
- `main.tsx` — 진입점. 전역 css import, dev 전용 진단 동적 import(`SUI:freeze 1`).
- `App.tsx` — 화면 스택 조립만. 라우터 없이 기본 화면 상시 마운트 + 오버레이 화면을 `<Show>`로 **겹친다**(전환이 아니라 겹침이라 아래 화면 상태가 보존된다). `themeClass`를 루트 엘리먼트에 한 번 적용. 반복 마크업·인라인 스타일 금지. 어느 화면을 띄울지의 판단이 커지면 그 판단은 `shared/state`의 store로 내린다.
- `global.css.ts` — reset·타이포그래피(`SUI:visual 1.3`).
- `devDiagnostics.ts` — 반응 그래프 진단 장비(`SUI:freeze 1`).

화면 루트(`<ScreenName>.tsx`)도 thin을 유지한다 — 세부 마크업·스타일은 하위 위젯으로 내리고, 비대해지면 위젯을 더 쪼갠다.

## 5. 핵심 개발 규칙

### 5.1 재사용 우선 (최우선 규칙)

[프로젝트 인스턴스 §2](../architecture.md#2-sui-인스턴스-pin-sui-v2)의 반응형 분기와 공용 프리미티브 목록을 먼저 확인한다. 컴포넌트·함수·스타일·상태 모듈을 새로 만들기 전에 반드시 기존 것을 검색한다. 검색 순서:
1. `ui/shared/components/` — 원자 컴포넌트 (`Firewall` 포함)
2. 같은 화면의 `ui/screens/<screen>/` — 위젯·`state/`·`interactions/`·직파일
3. `ui/services/` — 기존 invoke 래퍼
4. `ui/shared/tokens/` — 토큰
5. 기존 상태 모듈 — 화면 `state/`, `ui/shared/state/`

동일한 것이 있으면 재사용, 유사하면 props/variant로 확장(새 파일 생성 금지), 진짜 없을 때만 `4.3`에 따라 올바른 위치에 생성한다.

### 5.2 네이밍 컨벤션

| 대상 | 규칙 | 예시 |
|---|---|---|
| 컴포넌트 파일 | `PascalCase.tsx` | `NodeCard.tsx` |
| 스타일 파일 | `<ComponentName>.css.ts` (같은 폴더 co-locate) | `NodeCard.css.ts` |
| 토큰 키 | camelCase, 네임스페이스형 중첩 객체 | `vars.color.textMuted` |
| Shared State 모듈 | `<feature>Store.ts`, camelCase 싱글턴 export | `navStore.ts` → `export const nav = …` |
| 화면 위젯 폴더 | camelCase 영역명 | `canvas`, `sideBar_preview` |
| `ui/services` 함수 | 백엔드 커맨드 그룹과 이름 정렬 | `project.ts`의 `loadProject()` ↔ 커맨드 `load_project` |

### 5.3 데이터 모델링 & 에셋

- 화면이 다루는 도메인 타입은 `ui/services/<group>.ts` 옆에 co-locate하거나 `ui/services/<group>.types.ts`로 분리한다. 별도 `ui/data/` 폴더는 만들지 않는다(화면 전용 정적 상수는 그 화면 폴더 안).
- 최종 에셋 없이 개발을 막지 않는다: 목표 `aspect-ratio`를 가진 단색 `<div>`를 플레이스홀더로 쓰고, 최종 이미지는 명시적 `aspect-ratio`·`alt`·안정적 식별자를 갖춘다.

### 5.4 AI 워크플로우

이 문서군의 규칙은 작성 시점에 그대로 따르는 기본 조건이지 사후 체크리스트가 아니다. 편집 후 사후 확인은 하나뿐이다: 편집된 파일 범위로 진단(`pnpm typecheck`·IDE diagnostics)을 실행해 새 에러·경고·deprecation이 없는지 확인한다. 반응성 배칭(`SUI:runtime 1.1`) 부류는 `tsc`/`vite build`가 잡지 못하므로 실행(`pnpm tauri dev`)으로 확인한다.
