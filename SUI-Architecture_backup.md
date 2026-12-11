# Solid UI Architecture (SUI) — v1

특정 프로젝트를 서술하지 않는 **메타 아키텍처 문서**다. Solid.js 2.0 + TypeScript + vanilla-extract 스택의 프론트엔드에서 **코드가 놓이는 자리(구조)와 작성 규칙(반응성·스타일·상태)**을 정의하며, 여러 프로젝트가 공유한다. 백엔드의 FSA 메타 문서와 대칭 관계다 — FSA가 백엔드 트리를, 이 문서가 `ui/` 트리를 소유한다.

**설계 목표는 FSA와 같다**: AI가 코딩할 때 코드가 아무 데나 생기지 않는 단방향 구조. 다만 화면 몇 개짜리 프론트에 FSA식 장치(계약 주입·협력 채널·데이터셋)는 과하므로, 수단은 둘로 줄인다 — 의존 방향 표(2.1)와 배치 결정 트리(2.2). 프리즈(반응 그래프 정지)는 규율이 아니라 구조로 차단한다 — 방화벽 2겹(4.11).

## 0. 문서 계약 (메타/인스턴스)

- 각 프로젝트는 이 메타를 상속하는 **인스턴스 문서** 하나를 두고 메타 버전을 핀한다(예: "SUI v1"). 메타 개정은 소급되지 않는다 — 인스턴스는 명시적 마이그레이션으로 올린다.
- 인스턴스 문서는 메타 규칙을 재서술하지 않는다 — **중복은 드리프트다**. 인스턴스가 담는 것: 스택 버전 핀, 백엔드 호출 경계의 구체(IPC·URI 스킴 등), 화면 목록과 기준 폴더 트리, shared 직파일 현재 목록, services 선언값(배치 큐·이벤트 브릿지), 프로젝트 선언값(i18n 상태·대상 플랫폼·진단 런북 위치), 각 규칙의 "적용처" 기록.
- 규칙 참조 표기: 코드 주석·문서에서 `SUI 4.11`처럼 이 문서의 장 번호로 가리킨다.

---

## 1. 표준 스택

| 역할 | 패키지 | 비고 |
|------|--------|------|
| 프레임워크 | `solid-js` + `@solidjs/web` (2.0) | DOM 렌더러가 `@solidjs/web`으로 분리된 2.0 기준. 구체 버전은 인스턴스가 핀 |
| 언어 | TypeScript | `strict: true` + `noUncheckedIndexedAccess: true`(4.11의 기계 검증 — 필수), JSX `jsxImportSource: "@solidjs/web"` |
| 스타일링 | vanilla-extract (`@vanilla-extract/css` + `recipes`) | 컴파일 타임 CSS, 런타임 비용 없음 |
| 백엔드 경계 | 인스턴스 선언 (Tauri IPC·HTTP 등) | ui는 `ui/services`를 거쳐서만 백엔드와 통신 (2.0) |

**Solid 2.0 주의**: `createResource`·`Index`·`mergeProps`/`splitProps`·`on:`/`oncapture:`·`classList`·`onMount`·`Suspense`/`ErrorBoundary`·`batch()`는 이 스택에 없다 — 이 문서에 등장하지 않으며, 습관적으로 끌어다 쓰지 않는다(대체 API는 4장). 베타 기간 중 시그니처는 실제 설치 버전의 릴리즈 노트로 재확인한다.

SEO·라우팅/프리렌더는 다루지 않는다 — 데스크톱 앱 전제라 인덱싱 대상 페이지도 빌드 타임 정적 생성도 없다.

---

## 2. 구조 — 코드가 놓이는 자리

### 2.0 백엔드와의 경계

`ui/`는 백엔드 도메인 트리를 미러링하지 않는 별도 트리다. 백엔드 아키텍처(FSA)가 ui에 요구하는 것은 경계 규칙 셋뿐이다: ① 백엔드 호출은 `ui/services`를 거쳐 커맨드 표면만 본다(백엔드 모듈 직접 인지 금지) ② services에 판단 로직을 두지 않는다 ③ 백엔드 발신 사용자 문자열은 키로 받고 표시 문구는 `shared/backendLabels.ts`가 소유한다. 그 안쪽은 이 문서의 규칙으로 조직한다.

### 2.1 4개 폴더와 단방향 의존

| 폴더 | 역할 | import 허용 대상 |
|---|---|---|
| `shell/` | 진입점·전역 배선·화면 스택 조립 | screens, shared |
| `screens/` | 사용자가 보는 화면 단위 슬라이스 | services, shared — **다른 화면 폴더 금지** |
| `services/` | 백엔드 경계 어댑터 | 런타임 API만 — ui 내부를 import하지 않는다(도메인 타입은 co-locate, 8장) |
| `shared/` | 토큰·원자 컴포넌트·앱 전역 상태·도메인 중립 유틸 | shared 내부만. `ui/` 밖의 코드·에셋 참조 금지 — 백엔드와 공유하는 에셋은 ui 안으로 복사해 들여온다 |

화면끼리의 접점은 `shared/`와 `services/` 둘뿐이다.

### 2.2 배치 결정 트리 — 새 코드는 어디에

위에서부터 처음 맞는 항목이 자리다:

0. **데이터량에 비례하는 계산인가?** (전체 목록의 정렬·집계·그룹핑·해시·파싱 등) → ui가 아니라 **백엔드 커맨드로 위임**한다. 네이티브가 js보다 늘 빠르므로 호출 왕복이 병목이 아닌 한 백단이 옳다 — 예외는 상호작용 루프 안(타이핑·호버·드래그의 매 프레임)에 왕복이 끼는 경우뿐이다. 프론트에는 **화면 표시량에 비례하는** 계산만 남긴다(보이는 행의 매핑·포맷·접기 판정). 이 원칙은 성능만이 아니라 안정성 장치이기도 하다: 프론트에 무거운 파생 계산이 없으면 위험한 반응 그래프(깊은 memo 체인·수동 캐시)가 애초에 생기지 않는다(4.11).

1. **백엔드 경계인가?** (커맨드 호출·커스텀 URI·백엔드 이벤트·창 API) → `services/<커맨드그룹>.ts` — 파일 하나 = 백엔드 커맨드 그룹 하나. 소유 범위는 경계의 수송 기계장치까지다: DTO 매핑(snake→camel·기본값 채움), 이벤트 채널 구독 브릿지(컴포넌트가 `listen()`류를 직접 부르지 않도록 구독 헬퍼를 노출 — 수신값을 상태로 유지할지는 호출한 상태 소유자의 몫), 창 API 어댑터, 경계가 요구하는 인자 준비, 인스턴스 문서가 선언한 배치 큐. **화면 표시 판단(정렬·랭크·필터·접기)·화면 상태·도메인 규칙은 금지.**
2. **두 화면 이상이 쓰는가?** → `shared/` — 상태는 `state/*Store.ts`, 컴포넌트는 `components/`, 토큰은 `tokens/`, 순수 유틸·규칙 테이블·공용 스타일 조각은 루트 직파일(현재 목록은 인스턴스 문서가 유지). 예외 하나: `backendLabels.ts`는 소비자 수와 무관하게 여기 산다(2.0의 ③ — 자리 자체가 계약).
3. **한 화면의 것인가?** → `screens/<화면>/` 안에서 다시:
   - 한 위젯만 쓴다 → 그 위젯 폴더
   - 여러 위젯이 공유한다 → 화면 루트 계층: 상태 모듈은 `state/`, 위젯에 귀속되지 않는 제스처·명령 기계장치는 `interactions/`, 모델·순수 유틸·문구 조립은 루트 직파일
4. **화면 마운트·전역 배선인가?** → `shell/`

어디에도 맞지 않으면 책임이 하나가 아닌 것이다 — 쪼갠 뒤 다시 배치한다.

배치는 **실제 소비자 범위**로만 결정한다: "공유될 수도 있다"로 미리 올리지 않고(선제 승격 금지, 3.2), 소비자가 줄면 같은 규칙으로 내린다(강등).

### 2.3 화면 내부 골격

```
screens/<screen>/
  <ScreenName>.tsx + .css.ts   화면 루트 — 레이아웃 조립·오케스트레이션 (thin, 3.3). 위젯 마운트는 Firewall로 감싼다(4.11)
  <영역위젯>/                    시각 영역 하나 = 폴더 하나 (컴포넌트 + css + 전용 유틸 묶음)
  state/                       화면 스코프 상태 모듈 (7.1)
  interactions/                위젯에 귀속되지 않는 제스처·명령 기계장치 (DnD·러버밴드·컨텍스트메뉴 조립)
  <공용직파일>.ts               화면 공용 모델·순수 유틸·문구 조립 — 위젯도 상태도 제스처도 아닌 것만
```

- `state/`·`interactions/`는 해당 성격의 파일이 실제로 생길 때 만든다. 단일 파일 위젯은 직파일로 둬도 되고, 여러 파일이 되는 순간 폴더로 묶는다.
- import 방향: 화면 루트 → 모든 하위 허용(조립자) / 위젯 폴더 → 직파일·`state/`·`interactions/` 허용 / **위젯 폴더 → 다른 위젯 폴더 금지**(공유물이 생기면 화면 루트 계층으로 올린다) / 하위 → 화면 루트 금지(순환).
- 위젯 폴더 내부 조직은 자유다 — 뷰어별 하위 폴더처럼 깊게 쪼개도 된다.
- 한 파일에 성격이 섞이면 쪼갠다 — 이름만으로 "여기 들어오면 안 되는 것"이 판정돼야 한다.

### 2.4 화면 기준 구조

각 화면의 실제 폴더 트리(파일별 한 줄 역할 포함)는 **인스턴스 문서가 유지한다** — 재배치·신설 시 그 트리가 목표 상태의 기준이 된다.

### 2.5 shell

`main.tsx`(진입점 — 전역 css import·테마 클래스 적용·dev 전용 진단 동적 import) / `App.tsx`(화면 스택 조립만 — 라우터 없이 기본 화면 상시 마운트 + 오버레이 화면 `<Show>` 겹침. 전환이 아니라 겹침이라 아래 화면 상태가 보존된다) / `global.css.ts`(reset·타이포그래피) / `devDiagnostics.ts`(반응 그래프 진단 — 런북은 인스턴스 문서가 지정). 새 화면은 마운트 분기 한 줄로 늘고, 어느 화면을 띄울지의 판단이 커지면 그 판단은 `shared/state`의 store로 내린다.

---

## 3. 핵심 개발 규칙

### 3.1 재사용 우선 원칙 (최우선 규칙)

컴포넌트·함수·스타일·상태 모듈을 새로 만들기 전에 반드시 기존 것을 검색한다. 검색 없이 새로 만드는 것은 항상 잘못된 선택이다.

검색 순서:
1. `ui/shared/components/` — 원자 컴포넌트
2. 같은 화면의 `ui/screens/<screen-name>/` — 이미 있는 위젯·`state/`·`interactions/`·직파일
3. `ui/services/` — 이미 있는 invoke wrapper
4. `ui/shared/tokens/theme.css.ts` — 토큰
5. 기존 상태 모듈 — 화면 `state/`와 `ui/shared/state/`

동일한 게 있으면 재사용, 유사하면 props/variant로 확장(새 파일 생성 금지), 진짜 없으면 올바른 위치에 재사용 가능하게 생성한다.

### 3.2 컴포넌트 승격 규칙

"나중에 재사용될 수도 있다"는 이유로 화면 위젯을 미리 `ui/shared/components`로 옮기지 않는다. 다른 화면이 실제로 같은 위젯을 필요로 하는 시점(두 번째 소비자)에 그 화면 폴더 밖으로 꺼내 `ui/shared/components`로 승격한다 — 7.1의 상태 승격 규칙과 동일한 원칙을 컴포넌트에도 적용한다.

### 3.3 Thin Shell, Thin Screen Root

- `ui/shell/App.tsx`: 화면 스택 조립만(2.5). 반복 마크업·인라인 스타일 금지.
- `ui/screens/<screen>/<ScreenName>.tsx` 루트: 레이아웃 조립과 하위 위젯 배치가 중심이고, 세부 마크업·스타일은 하위 위젯으로 내린다. 화면 루트가 비대해지면 위젯을 더 쪼갠다.

### 3.4 네이밍 컨벤션

| 대상 | 규칙 | 예시 |
|------|------|------|
| 컴포넌트 파일 | `PascalCase.tsx` | `SearchBar.tsx` |
| 스타일 파일 | `<ComponentName>.css.ts` (컴포넌트와 동일 폴더에 co-locate) | `SearchBar.css.ts` |
| vanilla-extract 토큰 키 | camelCase, 네임스페이스형 중첩 객체 | `theme.color.textMuted`, `theme.radius.md` |
| Shared State 모듈 | `<feature>Store.ts`, camelCase 싱글턴 export | `navStore.ts` → `export const nav = ...` |
| 화면 위젯 폴더 | camelCase 영역명 | `mainPane`, `sideBar_preview` |
| ui/services 함수 | 백엔드 커맨드 그룹과 이름 정렬 | `search.ts`의 `queryFiles()` ↔ 커맨드 `search::query_files` |

---

## 4. 컴포넌트 & 반응성 전략

### 4.1 배칭이 기본값 — 쓰기 직후 읽기는 즉시 반영되지 않는다

2.0은 모든 쓰기가 자동으로 배치되고, 마이크로태스크가 flush될 때(또는 명시적 `flush()` 호출 시)까지 값이 반영되지 않는다. `batch()`를 직접 감쌀 필요는 없어졌지만, 대신 "setter 호출 직후 같은 동기 블록에서 읽으면 이전 값이 보인다"는 점을 항상 염두에 둔다.

```tsx
const [count, setCount] = createSignal(0);
setCount(1);
count(); // 아직 0
flush(); // 강제로 동기 반영
count(); // 이제 1
```

디버깅 중 "값이 안 바뀐다"는 증상의 상당수는 이 배칭 때문이다. `createEffect`/`createMemo`/JSX 렌더 경로가 자동으로 처리해 주는 것은 **의존성 추적과 재실행 시점**이지, 그 안에서 손으로 하는 읽기가 아니다 — **이펙트 *안*에서 setter를 부르고 같은 블록에서 그 신호를 되읽으면 거기서도 이전 값이 보인다.** 값이 아니라 제어 흐름이 그 읽기에 걸려 있으면("커서가 null이면 요청하지 않는다" 같은 분기) 증상은 "화면이 늦게 갱신된다"가 아니라 **동작이 통째로 사라지는** 형태로 나온다. 그래서 규칙은 세 가지다:

- 상태 갱신은 `set(prev => ...)` 함수형으로만 한다(되읽기 금지).
- 방금 쓴 값에 의존하는 제어 흐름은 그 값을 **인자로 넘겨서** 전달한다.
- 중복 실행을 막는 래치처럼 **즉시 보여야 하는 값은 신호로 두지 않는다** — 평범한 변수·배열로 두고, 신호는 화면 표시용 그림자로만 쓴다.

`tsc`도 `vite build`도 이 부류를 잡지 못한다. 실행해야 드러난다.

### 4.2 Props — 절대 구조분해하지 않는다

Solid의 props는 접근 시점에 추적되는 getter다. 구조분해(`const { title } = props`)하는 순간 그 시점의 값으로 고정되어 반응성이 끊긴다. 2.0 dev 모드는 컴포넌트 함수 최상위에서 반응값을 읽는 것(구조분해 포함)을 자동으로 경고한다.

```tsx
// ✅ props.title로 매번 접근
function Card(props: { title: string; tone?: 'blue' | 'emerald' }) {
  return <h2>{props.title}</h2>;
}

// ❌ 구조분해 — title이 이후 바뀌어도 갱신 안 됨, dev 모드 경고 발생
function Card({ title }: { title: string }) { ... }
```

기본값 병합·부분 spread가 필요하면 구조분해 대신 `merge`/`omit`을 쓴다.

```tsx
const resolved = merge({ tone: 'blue' as const }, props);
const rest = omit(props, 'class', 'style');
```

`merge`는 `undefined`도 "실제 값"으로 취급해 덮어쓴다("건너뛴다"가 아니다) — 기본값을 명시적으로 `undefined`로 덮어쓰지 않도록 주의한다.

### 4.3 계산값 — `createMemo`

다른 신호에서 파생되는 값은 `createMemo`로 선언한다. 화면·위젯의 memo에는 `{ name: "컴포넌트.변수명" }` 옵션을 붙인다 — dev 전용이며(prod에서 무비용), 반응 그래프 진단 이벤트의 ownerName과 그래프 워커(`__SOLID_DEV__`)에서 노드를 실명으로 식별하게 해준다(진단 런북은 인스턴스 문서가 지정).

```tsx
const [count, setCount] = createSignal(0);
const doubled = createMemo(() => count() * 2, { name: "Counter.doubled" });   // ✅
```

### 4.4 사이드 이펙트 — `createEffect(compute, apply)`

`createEffect`는 의존성을 선언하는 `compute` 함수와 부작용을 실행하는 `apply` 함수로 나뉜다. `apply`가 반환하는 함수는 다음 실행 전(또는 정리 시) 자동으로 호출되는 cleanup이다.

```tsx
createEffect(
  () => name(),          // compute: 이 값이 바뀔 때만 재실행
  (value) => {            // apply: 실제 부작용
    el.title = value;
    return () => { /* 필요하면 cleanup */ };
  }
);
```

**`apply`는 항상 블록 본문으로 쓴다.** 반환값이 곧 cleanup이라, 식 본문(`(v) => doSomething(v)`)은 그 호출의 반환값을 cleanup으로 넘긴다 — setter나 배열을 돌려주는 함수를 그렇게 부르면 `effect callback returned an invalid cleanup value`로 그 자리에서 터지고, 화면에서는 그 경계가 잡아낸 "불러오기 실패"로 보인다. 정말 cleanup이 필요할 때만 명시적으로 함수를 `return`한다.

DOM 접근·외부 라이브러리 초기화처럼 특정 신호가 아니라 "마운트 이후 한 번"이 필요하면 `onSettled`를 쓴다(cleanup 반환 가능).

```tsx
onSettled(() => {
  const player = initPlayer(el);
  return () => player.destroy();
});
```

두 primitive 모두 신호→신호 동기화 목적으로 쓰지 않는다 — 그 경우는 `createMemo`다.

### 4.5 제어 흐름 — `Show` / `For` / `Switch`

`{cond && <div>}`나 `.map()`도 동작은 하지만, 분기·리스트는 `<Show>`/`<For>`/`<Switch>`를 우선 사용한다.

`<For>`의 keyed 옵션에 따라 콜백 인자가 달라진다:

| 형태 | 콜백 인자 | 용도 |
|------|-----------|------|
| `<For each={items()}>` (기본) | `(item, index: Accessor<number>)` | 항목 참조 기준 재조정 — 항목 자체가 잘 안 바뀔 때 |
| `<For each={items()} keyed={false}>` | `(item: Accessor<T>, index: number)` | 인덱스 기준 재조정 |
| `<For each={items()} keyed={(item) => key}>` | `(item: Accessor<T>, index: Accessor<number>)` | 커스텀 키 함수 |

이 구분을 명시적으로 하지 않으면 리스트가 매번 통째로 재생성될 수 있다.

### 4.6 이벤트 핸들러

camelCase 델리게이트 핸들러(`onClick`)가 유일한 표준이다. 버블링하지 않는 이벤트나 캡처가 필요하면 `ref` 콜백으로 `addEventListener`를 직접 붙인다.

```tsx
<button onClick={handleClick}>클릭</button>

// 캡처가 필요한 경우
const on = (type: string, handler: (e: Event) => void, options?: AddEventListenerOptions) =>
  (el: HTMLElement) => el.addEventListener(type, handler, options);

<button ref={on('click', handleClick, { capture: true })} />
```

### 4.7 class 조합

`class`는 문자열뿐 아니라 배열·객체를 받는다 — 조건부 클래스를 여러 개 조합할 때 이 형태를 쓴다(별도 `classList` prop 없음).

```tsx
<div class={[button({ tone: props.tone }), { disabled: !props.enabled }]} />
```

### 4.8 children / named slot

단일 삽입은 `props.children`, 다중 삽입 지점(named slot)이 필요하면 함수를 prop으로 받는 render-prop 패턴을 쓴다.

```tsx
// 부모
<Card header={() => <h2>제목</h2>}>본문</Card>

// Card.tsx
function Card(props: { header?: () => JSX.Element; children?: JSX.Element }) {
  return (
    <div class="card">
      {props.header?.()}
      {props.children}
    </div>
  );
}
```

### 4.9 재사용 가능한 DOM 동작 — `ref` 팩토리

공용 DOM 동작(자동 포커스·툴팁 등)은 `use:` 디렉티브가 아니라 `ref`에 전달하는 팩토리 함수로 만든다. 여러 개는 배열로 합성한다.

```tsx
<button ref={[autofocus, tooltip({ content: '저장' })]} />
```

### 4.10 공유 상태

컴포넌트 간 공유 상태는 store 모듈 패턴을 쓴다(7장). 배치 폴더는 공유 범위가 정한다(7.1).

### 4.11 반응 그래프 안정성 — 프리즈 예방

이 스택에서는 렌더/반응 계산 중 uncaught 예외 **하나**가 이후 신호 전파를 전면 정지시킨다(클릭·화면전환 먹통, CSS 호버·rAF·invoke 직행 핸들러만 생존, 웹뷰 새로고침으로만 복구). async 결과가 도착하는 시점(asyncWrite flush)에는 그 값을 낳은 `<Show>`가 이미 닫혀 있을 수 있다는 것이 공통 전제다.

개별 규칙보다 앞서는 **구조 방화벽 두 겹**이 폭발 반경을 줄인다:

- **위젯 이음새 = 방화벽 이음새** — 화면 루트가 영역 위젯(2.3)을 마운트할 때 `ui/shared/components/Firewall.tsx`로 감싼다: `<Firewall label="사이드바"><Sidebar … /></Firewall>`. uncaught 예외의 폭발 반경이 앱 전체에서 위젯 하나로 준다. Firewall의 fallback은 조용한 재마운트가 아니라 **눈에 띄는 에러 패널**(danger 토큰 패널에 위젯 이름+에러 문구, 콘솔은 devDiagnostics가 이미 잡음)이다 — "조용히 복구되면 발생을 놓친다"는 이유로 경계를 꺼두는 선택은 앱 루트(App.tsx)에만 적용하고, 위젯 이음새는 시끄러운 fallback으로 가시성과 격리를 동시에 얻는다. 새 위젯을 마운트할 때 `<Errored>`를 손으로 다시 만들지 말고 Firewall을 재사용한다(3.1). 스핀(무한 루프)은 경계로 못 막는다 — 아래 발진 고리 절단 규칙이 그쪽 담당이다.
- **부분 룩업의 기계 검증** — tsconfig `noUncheckedIndexedAccess`가 인덱스 접근을 `T | undefined`로 강제해, 아래 "반응식 안의 부분 룩업 금지"를 사람 기억이 아니라 컴파일러가 지킨다. non-null 단언(`!`)으로 우회하지 않는다.

예외를 낳는 부류와 규칙:

- **키드 `<Show>` 자식/when 안에서 키드 접근자 재독 금지** — 동시 null 전이에서 바깥 폐기 전에 자식이 재평가되면 stale 접근자 throw(`StatusError: Attempting to access a stale value from <Show>`). 반응식은 키드 접근자 대신 원천 signal을 읽고 null 가드한다.
- **`memo()!` non-null 단언을 자식 props로 전달 금지** — 전이 플러시에서 null이 `<For>`까지 흘러가 throw. `?? []` 등으로 그 자리에서 방어한다.
- **임베드 뷰어에는 경계 필수** — 뷰어 조립체를 다른 화면(카드·컬럼)에 끼울 때 `<Errored>`+`<Loading>` 방화벽을 끼우는 쪽에서 감싼다.
- **반응식 안의 부분 룩업 금지** — `TABLE[props.key]`에서 타입이 `Exclude<>`로 전체를 보장해도, 전환/해체 플러시에서는 배제된 키가 실제로 들어온다(마운트 조건은 바깥이 판정하고 이 렌더 이펙트는 그보다 늦게 죽는다). 반응식이 읽는 룩업은 `?? 기본값`으로 항상 전체 함수로 만든다. 같은 원리를 이펙트에도: 해체 전이에서 빈 값(`""` 등)이 들어올 수 있는 이펙트는 첫 줄에서 조용히 return한다(부분 함수를 전체 함수로).
- **`ref` 콜백 안 `onCleanup` 금지** — ref 콜백은 반응 컨텍스트 밖이라 그 cleanup은 영영 실행되지 않는다(`NO_OWNER_CLEANUP` — 옵저버·리스너 누수). 마운트 후 1회 설치 + 해제는 `onSettled`(cleanup 반환)로 한다.
- **실측 폭 기반 레이아웃의 스크롤 컨테이너에는 `scrollbar-gutter: stable`** — 폭 실측 → 행 높이 → 내용 높이 → 스크롤바 등장 → 폭 변화의 발진 고리(스핀: `Potential Infinite Loop`)를 스크롤바 자리 상시 예약으로 구조적으로 끊는다. 디바운스 같은 방어가 아니라 의존 고리 절단이 답이다.

프리즈가 실제로 났을 때의 판별 절차·진단 장비는 인스턴스 문서가 지정하는 런북 참조.

### 4.12 비동기 pending과 트랜지션 — 전역 보류 예방

이 스택에서 시그널 쓰기는 배치로 커밋되는데, **같은 배치에서 비동기 메모가 pending으로 떨어지고 그 pending이 `<Loading>` 경계에 잡히지 않으면(경계가 이미 내용을 그린 뒤의 재로딩), 배치의 모든 쓰기가 트랜지션으로 보류되어 로드가 끝날 때까지 앱 전체가 옛값을 그린다.** 클릭의 부수 UI(선택 하이라이트 등)가 무거운 로드에 인질 잡히는 증상이 이것이다. 보류 트랜지션이 떠 있는 동안 도착한 무관한 쓰기는 병합되어 함께 인질이 된다.

처방 세 가지 — 어떤 비동기가 pending을 만드는지에 따라 고른다:

- **대상 전환**(선택 파일·라우트가 바뀌어 새로 로드) → 경계에 `on={대상}` 스코프. on 값이 바뀐 전환의 pending은 경계가 잡아 fallback(스켈레톤)으로 떨어지고, 나머지 쓰기는 즉시 커밋된다.
- **같은 대상 안의 재로딩**(페이지 넘김 등) → 비동기 메모가 아니라 **명령형 로더**(이벤트/이펙트에서 로드 후 시그널 쓰기)로 처리해 pending 자체를 만들지 않는다. 이전 프레임 붙잡기·지연 스켈레톤은 로더가 직접 구현한다.
- **대상 불변인 채 늦게 마운트되는 비동기**(지연 로드 하이라이터 등) → 그 자리에서 **로컬 `<Loading>`**으로 격리한다(첫 마운트의 pending은 로컬 경계가 잡는다).

역설계 리트머스: "이 로드가 진행되는 동안 사용자가 다른 것을 클릭하면 그 클릭이 즉시 보여야 하는가?" — 그렇다면 그 로드의 pending은 경계 밖으로 새어 나가면 안 된다.

### 4.13 키 라우팅 — 주인을 정하는 건 선택이 아니라 포커스

같은 키가 화면 여러 곳에서 다른 뜻을 갖는다(Ctrl+A = 목록의 전체 선택 / 문서 본문의 전체 선택). 이때 **무엇이 선택돼 있느냐로 갈라서는 안 된다** — 갈림의 근거는 사용자가 방금 들어간 곳, 즉 포커스다. 선택 상태로 판정하면 "선택은 남아 있는데 관심은 옮겨간" 구간에서 어긋나고, 조건이 키마다 하나씩 늘어난다.

형태는 **스코프의 생몰**이다. 판정식을 키 표에 넣지 않고, 그 영역이 포커스를 쥔 동안만 표를 등록했다가 나가면 해제한다 — 등록이 없으면 같은 키는 저절로 아래(더 바깥 영역)로 떨어진다.

```tsx
const [focused, setFocused] = createSignal(false);
createEffect(() => focused(), (inScope) => (inScope ? register(표) : undefined));

<div
  tabindex={-1}                      // 클릭으로만 들어오는 포커스(탭 순서에는 서지 않음)
  onFocusIn={() => setFocused(true)}
  onFocusOut={(e) => {
    // 하위로 옮겨가는 포커스는 나간 것이 아니다 — 이 검사가 빠지면 영역 안 버튼을 누르는
    // 순간 스코프가 죽는다. 이 idiom에서 유일하게 틀리기 쉬운 곳이다.
    if (!el?.contains(e.relatedTarget as Node | null)) setFocused(false);
  }}
/>
```

스코프는 **중첩**된다(문서 본문 안의 페이지 넘김처럼). 안쪽이 이기고, 안쪽이 더 할 일이 없으면 바깥이 받는다 — 스크롤 안의 스크롤과 같다. 키 표를 모으는 창구(단일 `keydown` 리스너·우선순위 층)와 각 영역의 포커스 추적은 별개다: 전자는 공용, 후자는 그 영역의 4줄이다. 인스턴스가 창구의 구체와 스코프 적용처를 기록한다.

---

## 5. 스타일링 전략 — vanilla-extract

### 5.1 토큰 (contract + theme)

`ui/shared/tokens/contract.css.ts`에 토큰 **이름**(소스 오브 트루스)을 선언하고, `theme.css.ts`에 실제 값을 채운다. 컴포넌트 안에서 색상 리터럴을 직접 쓰지 않는다.

**글자 크기도 토큰이다 — 단계 스케일(`font.size`)로만 쓰고 리터럴 px를 쓰지 않는다.** 단계 수와 값은 프로젝트 소유다. 리터럴로 흩어지면 "한 단계 크게" 같은 말이 성립하지 않고(실제로 0.5px 간격까지 섞인다), 최소 글자 크기를 한 줄로 못 박을 자리도, 작은 글자만 키우는 접근성 조정의 손잡이도 사라진다 — 그 조정은 값 묶음을 갈아끼우는 별도 테마일 뿐이라 쓰는 쪽은 아무것도 몰라도 된다.

```typescript
// ui/shared/tokens/contract.css.ts
import { createThemeContract } from '@vanilla-extract/css';

export const theme = createThemeContract({
  color: { text: null, textMuted: null, bg: null, primary: null, accent: null, danger: null },
  radius: { sm: null, md: null, lg: null, pill: null },
  font: { body: null, mono: null, size: { /* 단계 스케일 — 단계 수는 프로젝트 소유 */ } },
});
```

```typescript
// ui/shared/tokens/theme.css.ts
import { createTheme } from '@vanilla-extract/css';
import { theme as vars } from './contract.css';

// createTheme(contract, values)는 클래스 이름만 반환한다 — vars는 contract 자체를
// 재노출한 것이다(이미 CSS var 참조 형태라 컴포넌트에서 그대로 쓴다).
export const themeClass = createTheme(vars, { /* 실제 값 — 프로젝트 소유 */ });

export { vars };
```

`themeClass`는 `ui/shell`에서 루트 엘리먼트에 한 번만 적용한다. 연속 스케일링(폰트·간격)은 `clamp()` 문자열을 토큰 값으로 그대로 담는다.

디자인 토큰은 반드시 거쳐간다 — 새 값이 필요하면 토큰 추가를 주저하지 않는다. 다만 추가하기 전에 기존 토큰 중 목표 값(특히 색상)과 유사한 게 있는지 먼저 확인한다: 있으면 그 토큰을 그대로 재사용하거나, 그 토큰의 variation으로 추가한다(`accent` → `accentDark`처럼 기존 이름에서 파생). 근거 없이 별개의 새 네임스페이스를 만들지 않는다.

### 5.2 컴포넌트 스타일

각 컴포넌트의 스타일은 같은 폴더의 `<ComponentName>.css.ts`에 작성한다(vanilla-extract가 클래스명을 자동으로 스코프·해시).

```typescript
// ui/screens/search/SearchBar.css.ts
import { style } from '@vanilla-extract/css';
import { vars } from '../../shared/tokens/theme.css';

export const bar = style({
  padding: '12px 16px',
  background: vars.color.bg,
  borderRadius: vars.radius.md,
});
```

### 5.3 시각적 상태 & 변형 — `recipe()`

variant가 있는 컴포넌트는 `@vanilla-extract/recipes`의 `recipe()`를 쓴다. 타입이 variant 값까지 좁혀져서 오타가 컴파일 타임에 잡힌다. 여러 클래스를 합성해야 하면 4.7의 `class` 배열/객체 문법으로 묶는다.

```typescript
// ui/shared/components/Button.css.ts
import { recipe } from '@vanilla-extract/recipes';
import { vars } from '../tokens/theme.css';

export const button = recipe({
  base: { borderRadius: vars.radius.pill, border: 'none' },
  variants: {
    tone: {
      blue: { background: vars.color.primary },
      emerald: { background: vars.color.accent },
    },
    disabled: { true: { opacity: 0.5, pointerEvents: 'none' } },
  },
  defaultVariants: { tone: 'blue' },
});
```

```tsx
<button class={button({ tone: props.tone, disabled: !props.enabled })}>{props.label}</button>
```

인라인 `style` prop 사용은 금지한다(레이아웃 실험 중 임시로 쓰더라도 커밋 전 `.css.ts`로 옮긴다).

### 5.4 창 크기 대응

대상 플랫폼은 인스턴스 문서가 선언한다 — 데스크톱 창 하나가 기본값이며, 그 경우 모바일·태블릿 브레이크포인트를 선제적으로 넣지 않는다. 창 크기 변화는 브레이크포인트가 아니라 연속 스케일링으로 흡수한다:

- 폰트·간격은 5.1 토큰의 `clamp()` 값으로 창 너비에 맞춰 자연스럽게 조정한다.
- 패널을 접고 펼치는 등 명확한 레이아웃 분기가 실제로 필요해지면, 그때 가서 뷰포트 전역 미디어 쿼리가 아니라 레이아웃 루트에 스코프된 `@container` 쿼리를 우선 검토한다 — 분기점 자체를 미리 정의하지 않는다.
- 색상 투명도 조절은 토큰을 `rgb(from ... / <alpha>)` 상대 색상 문법으로 참조한다(`color-mix()` 금지 — 값의 출처를 토큰 하나로 유지시켜준다).
- 레이아웃 원자 컴포넌트(`Container`/`Section`/`Grid`/`Stack`)에 창 크기 대응 책임을 중앙화한다.

멀티 플랫폼 지원이 실제 로드맵에 오르면 그때 브레이크포인트 체계를 별도로 설계한다.

### 5.5 전역 스타일

reset·폰트 선언처럼 진짜 전역적인 것만 `ui/shell/global.css.ts`에서 `globalStyle()`로 선언하고, shell에서 한 번만 import한다.

---

## 6. 문자열 처리

백엔드 발신 문자열은 키가 정본이고 표시 문구는 `shared/backendLabels.ts` 소유다(2.0의 ③). 프론트 자체 문자열의 i18n 도입 여부·시점은 인스턴스 문서가 선언한다. **도입 전(유예 중)의 규칙**: 모든 문자열은 `.tsx` 안에 리터럴로 직접 박아 넣는다 — 별도 딕셔너리·`t.xxx.yyy` 토큰 간접 참조를 만들지 않는다.

```tsx
// ✅ 유예 중 — 리터럴 그대로
<button onClick={runSearch}>검색</button>

// ❌ 아직 없는 스키마를 향한 간접참조
<button onClick={runSearch}>{t.search.action}</button>
```

문자열이 리터럴로 마크업에 그대로 박혀 있다는 것 자체가 나중에 코드모드(AST 파싱으로 JSX 텍스트 노드·문자열 attribute를 긁어 스키마+딕셔너리로 치환)를 돌리기 쉬운 조건이다. 다만 나중 그랩을 어렵게 만드는 패턴은 피한다:
- 번역 대상 문구를 동적 값과 얽어서 문자열 접합하지 않는다. `` `${count}개 항목` `` 처럼 붙이지 말고, 정적 문구 조각과 동적 값을 JSX 조합으로 분리해둔다(`{count}개 항목`처럼 표현식과 리터럴이 형제 노드로 나뉘어 있으면 나중에 정적 조각만 추출하기 쉽다).
- 같은 뜻의 문구를 화면마다 다르게 표현하지 않는다(향후 딕셔너리 키 병합이 어려워진다) — 리뷰 시점에 참고할 원칙 정도로 취급한다.

---

## 7. 상태 관리

### 철학 — Context/Provider는 쓰지 않는다

**컴포넌트는 상태를 보유하지 않고 구독한다.** Solid의 반응성은 컴포넌트 트리 밖에서도 동작하므로, 공유 상태를 React처럼 공용 조상으로 끌어올리거나 Context로 주입할 필요가 없다 — **모듈 스코프 store로 빼서 구독**하면 끝이다. 따라서 `createContext`/Provider는 쓰지 않는다: 트리 위치마다 다른 값을 주입해야 하는 문제가 실제로 생기기 전까지 도입하지 않는다. 같은 상태 묶음의 인스턴스가 동시에 여럿 필요하면(예: 분할 페인) 팩토리로 만들어 소유자가 props로 내린다.

### 7.1 상태 티어

| 티어 | 정의 | 위치 |
|------|------|------|
| **Local State** | 현재 컴포넌트만 관심 있는 UI 상태 | 컴포넌트 함수 내부 `createSignal` — export 금지 |
| **Shared State** | 실제로 2개 이상의 컴포넌트가 읽거나 바꾸는 상태 | 한 화면 안이면 `screens/<화면>/state/`(싱글턴 store 또는 팩토리), 두 화면 이상이면 `ui/shared/state/*Store.ts` |
| **IPC Data** | `ui/services`로 조회하는 backend 데이터(읽기)와 그걸 바꾸는 동작(쓰기) | 읽기: `createMemo` + `<Loading>`/`<Errored>` 경계. 쓰기: `action()` + `createOptimistic`/`createOptimisticStore` |

싱글턴이냐 팩토리냐는 인스턴스 개수가 정한다: 화면·앱에 하나면 싱글턴 store, 동시에 여럿이면 팩토리.

**승격 규칙**: "공유할 수도 있다"는 이유로 선제 승격하지 않는다. 실제 두 번째 소비자가 생길 때 Shared로 올린다.

### 7.2 Local State

```tsx
function SearchBar() {
  const [isFocused, setIsFocused] = createSignal(false);
  // export하지 않는다
}
```

### 7.3 Shared State

기능별 store 모듈로 분리한다(배치 폴더는 7.1 표). 모듈 스코프에서 `createSignal`/`createStore`를 만들고 **읽기 전용 접근자 + mutator 함수만 export**한다 — 원시값 setter를 그대로 밖으로 노출하지 않는다.

```typescript
// ui/shared/state/navStore.ts
import { createSignal } from 'solid-js';

const [isOpen, setIsOpen] = createSignal(false);

export const nav = {
  get open() { return isOpen(); },
  toggle: () => setIsOpen((v) => !v),
  close: () => setIsOpen(false),
};
```

여러 필드를 가진 상태는 `createStore`를 쓴다. 2.0의 store setter는 draft-first가 기본이라 `produce()` 래퍼 없이 바로 중첩 필드를 대입할 수 있다.

```typescript
// ui/shared/state/filterStore.ts
import { createStore } from 'solid-js';

const [state, setState] = createStore({ query: '', sort: 'recent' as 'recent' | 'name' });

export const filters = {
  get query() { return state.query; },
  get sort() { return state.sort; },
  setQuery: (q: string) => setState((s) => { s.query = q; }),
  setSort: (sort: 'recent' | 'name') => setState((s) => { s.sort = sort; }),
};
```

store를 JSON 직렬화 등으로 순수 객체가 필요하면 `snapshot(store)`를 쓴다.

### 7.4 IPC Data — 읽기

`ui/services`가 노출하는 함수를 async `createMemo`에 넣고, 소비하는 트리를 `<Loading>`으로 감싼다. 계산이 Promise를 반환하면 반응 그래프가 알아서 suspend/resume한다 — `results()`를 그냥 동기값처럼 읽으면 된다.

```tsx
// ui/services/search.ts
export async function queryFiles(q: string) {
  return invoke<FileHit[]>('search::query_files', { q });
}

// ui/screens/search/SearchResults.tsx
const [query, setQuery] = createSignal('');
const results = createMemo(() => queryFiles(query()));

<Errored fallback={(err) => <ErrorState message={err().message} />}>
  <Loading fallback={<Spinner />}>
    <For each={results()}>{(hit) => <ResultRow hit={hit} />}</For>
  </Loading>
</Errored>
```

- **재조회 중임을 은근히 표시**하고 싶을 때(초기 로딩이 아니라 이미 결과가 있는 상태에서 새로고침 중)는 `isPending(() => results())`로 suspend 없이 boolean만 얻는다.
- **입력 중 이전 값을 유지**하고 싶을 때(예: 검색어 타이핑 중 깜빡임 방지)는 `latest(signal)`로 전환 중에도 마지막으로 정착된 값을 계속 읽는다.
- **뮤테이션 이후 강제 재계산**이 필요하면(7.5 참고) 해당 memo/projection에 `refresh()`를 호출한다.
- 여러 IPC 결과를 조합한 파생 뷰(예: 검색 결과를 폴더별로 묶기)는 `createProjection(fn, seed)`로 읽기 전용 파생 store를 만든다 — 매번 새 배열을 만드는 `createMemo`보다 세밀한 갱신이 필요할 때 쓴다.

IPC 데이터를 "안전하게 보관"하려고 별도 `createSignal`에 복사하지 않는다 — query가 바뀌어 memo가 재계산돼도 복사본은 갱신되지 않아 stale 데이터가 생긴다. Shared State로 올리는 대상은 IPC 원본이 아니라 그 위에서 만들어지는 클라이언트 UI 상태(선택·필터·정렬 등)다.

#### 7.4.1 누적 페이징 — 커서로 이어붙이는 목록

**적용 조건**: 백엔드가 한 번에 줄 수 없어 커서로만 이어받고, 스크롤을 따라 페이지를 **누적**하는 목록. 단발 조회·재조회는 예외 없이 위 7.4 그대로다. 이 좁은 조건이 이 항목이 번지지 않게 막는 장치이므로 넓게 읽지 않는다 — "비슷하니까"로 끌어다 쓰는 순간 7.4의 금지가 무의미해진다.

이 경우에 한해 결과를 `createSignal`에 누적한다. memo는 재계산이라 "지금까지 받은 페이지들"을 표현할 수 없다. 7.4의 금지가 겨냥하는 것은 *memo가 이미 소유한 값의 복사본*이고, 여기서 signal이 들고 있는 것은 어떤 memo도 소유하지 않는 **시간에 걸친 누적**이다. 대신 여섯을 의무로 진다.

1. **세대 키** — 요청마다 그 질의를 규정하는 키 객체를 들려 보내고, 응답이 도착하면 현재 키와 대조해 다르면 버린다. 7.4가 막으려는 stale의 정확한 대응물이다.
2. **첫 페이지는 교체, 이후는 append** — 키가 바뀌면 반드시 교체가 일어나므로 누적본이 영구히 stale일 수 없다. 새 결과가 도착할 때 갈아끼우므로 그 전까지 직전 판이 화면에 남는 이점도 같이 온다.
3. **중복 요청 래치는 신호 밖 평범한 값** (4.1) — 래치에 세대 키를 담아 세대가 바뀌면 저절로 풀리게 한다. 신호로 두면 새 질의가 이전 질의의 빗장에 걸려 통째로 사라진다.
4. **방금 쓴 값에 의존하는 제어 흐름은 인자로 전달** (4.1) — 커서처럼 "초기화 직후 곧바로 쓰는 값"은 신호에서 되읽지 않는다.
5. **페이지의 단위를 화면의 단위와 맞춘다** — "바닥에 닿으면 다음 페이지"는 받아온 만큼 목록이 자란다는 전제 위에 있다. 접기·묶기처럼 **받은 것이 화면 행을 늘리지 않는 처리**가 프런트에 끼어들면 화면은 영영 안 차고 사용자는 늘 바닥에 있어, 스크롤 한 번이 남은 결과 전부를 당겨온다(한 폴더에 수만 개가 몰린 검색 = 인덱스 질의 수백 회, 그동안 백엔드 정지). 답은 자동 연장에 상한을 씌우는 게 아니라 **그 처리를 데이터를 만드는 쪽으로 옮겨 한 페이지가 곧 화면 N행이 되게 하는 것**이다 — 접힌 대상은 다음 페이지 요청에 함께 실어 보내 아예 건너뛰게 하고(개수를 세자고 그 안을 훑지 않는다), 그러면 목록이 매번 실제로 자라 바닥 도달이 저절로 멎는다. 데이터 쪽으로 못 옮기는 경우에만 자동 경로 전부를 하나의 예산으로 묶고, 소진 시 사용자가 이어갈 길을 남긴다. "화면이 차면 멈추니 자기제한적"이라는 추론은 그 자체로는 성립하지 않는다.
6. **`<Loading>`/`<Errored>` 경계는 그대로 둔다** — 누적 상태는 suspend하지 않아 경계가 할 일이 없어 보이지만, 경계의 다른 역할은 **하위 트리**의 async 읽기와 렌더 예외를 막는 방화벽이다(4.11). 걷어내면 하위에 async 읽기가 생기는 순간 무방비가 된다. 로딩·에러 **표시**만 누적 상태로 직접 만들고 경계는 그 바깥에 남긴다 — 표시는 "질의 결과가 어땠나", 경계는 "아래에서 무언가 터졌나"로 층이 갈린다.

**채택하지 않은 대안 둘** (재논의 시 여기서 출발한다):

- **첫 페이지만 memo + 나머지는 signal** — 이탈 면적은 줄지만 한 목록에 주인이 둘이 되고, 그 이음매가 stale이 숨는 새 자리가 된다. 규율에 더 가깝지도 더 안전하지도 않다.
- **확장마다 0..N 페이지 전량 재조회 memo** — 유일하게 7.4에 온전히 순응한다. 화면이 `(키, 페이지수)`의 순수 함수가 돼 stale이 원리적으로 불가능하고, setter가 없어 4.1도 비껴간다. 대신 확장마다 처음부터 다시 훑어 비용이 스크롤 깊이를 따라 제곱으로 붙는다. **목록이 얕게 끝나는 화면이라면 이쪽이 낫다** — 깊게 스크롤하는 목록에서만 누적을 쓴다.

누적을 표준으로 올리지 않는 이유: 단발 조회에서는 memo 형태가 코드도 적고 setter가 아예 없어 4.1도 경계 문제도 만들지 않는다. 누적은 필요한 곳에서만 지불하는 추가 기계장치다.

적용처는 인스턴스 문서가 기록한다.

### 7.5 IPC Data — 쓰기 (뮤테이션)

사용자가 승인해야 하는 동작은 `action()`으로 감싸고, 낙관적 로컬 반영이 필요하면 `createOptimistic`/`createOptimisticStore`와 짝지어 쓴다. backend 호출이 실패하면 자동으로 롤백된다.

```typescript
// ui/shared/state/organizeStore.ts
import { createOptimistic, action } from 'solid-js';
import { listSuggestions, applyMove } from '@/ui/services/organize';

const [suggestions, setSuggestions] = createOptimistic(() => listSuggestions());

export const organize = {
  get suggestions() { return suggestions(); },
  approve: action(function* (suggestion: MoveSuggestion) {
    setSuggestions((list) => list.filter((s) => s.id !== suggestion.id)); // 낙관적 반영
    yield applyMove(suggestion); // 실패 시 자동 롤백
  }),
};
```

**backend push 이벤트**는 컴포넌트마다 개별적으로 구독하지 않는다. 채널 구독 코드는 services의 구독 헬퍼(2.2의 이벤트 브릿지)가 소유하고, 관련 Shared State 모듈이 자신의 초기화 시점에 한 번만 그 헬퍼를 호출해 콜백 안에서 자신의 mutator로 상태를 갱신한다 — 리스너가 화면 여기저기 흩어지는 것을 막는다.

### 7.6 규칙 요약

- Local State는 export하지 않는다.
- Shared State는 store 모듈(화면 스코프는 `screens/<screen>/state/`, 앱 전역은 `ui/shared/state/`)에 두고, 외부에는 읽기 접근자 + mutator 함수만 노출한다. 원시 setter를 직접 export하지 않는다.
- IPC 읽기는 `createMemo` + `<Loading>`/`<Errored>`로 다루고, 임의로 `createSignal`에 복사하지 않는다 — 커서로 이어받아 **누적**하는 목록만 7.4.1의 여섯 의무를 지고 예외다.
- 신호를 쓴 직후 같은 블록에서 되읽지 않는다(4.1) — 갱신은 `set(prev => ...)`, 방금 쓴 값이 필요한 제어 흐름은 인자로 전달, 즉시 보여야 하는 래치는 신호 밖에 둔다.
- IPC 쓰기(사용자 승인 뮤테이션)는 `action()` + `createOptimistic`으로 다뤄 실패 시 자동 롤백되게 한다.
- backend 이벤트 구독은 Shared State 모듈 하나가 소유한다 — 컴포넌트마다 개별 구독 금지.
- "필요할 수도 있다"는 이유로 Local을 Shared로 올리지 않는다.

---

## 8. 데이터 모델링 & 에셋

대부분의 데이터가 백엔드에서 온다. 화면이 다루는 도메인 타입은 해당 `ui/services/<domain>.ts` 옆에 co-locate하거나 필요시 `ui/services/<domain>.types.ts`로 분리한다. 별도 `ui/data/` 폴더는 만들지 않는다(정말 화면 전용 정적 상수 목록이 생기면 그때 화면 폴더 안에 둔다 — 도메인 미러링 없이).

최종 에셋 없이 개발을 막지 않는다: 목표 `aspect-ratio`를 가진 단색 `<div>`를 플레이스홀더로 쓰고, 최종 이미지는 명시적 `aspect-ratio`·`alt`·안정적 식별자를 갖춘다.

---

## 9. AI 워크플로우

이 문서의 규칙(2~8장)은 작성 시점에 그대로 따르는 기본 조건이다 — 편집을 마친 뒤 되짚어 검증하는 사후 체크리스트가 아니다. 맥락을 이해한 상태로 작업했다면 대부분 처음부터 어긋나지 않는다.

편집을 마친 뒤 하는 사후 확인은 이것 하나뿐이다: 편집된 파일 범위로 진단(typecheck·IDE diagnostics)을 실행해 새로 생긴 에러·경고·deprecation이 있는지 확인한다.
