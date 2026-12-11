# SUI — 반응성, 안정성 및 상태 관리

## 1. Solid 2.0 반응성 기본

### 1.1 자동 배칭과 되읽기 금지

2.0은 모든 쓰기가 자동 배치되어 마이크로태스크 flush(또는 명시적 `flush()`) 전까지 반영되지 않는다. 이펙트 내부라도 setter 직후 같은 동기 블록에서 신호를 되읽으면 이전 값이 보이며, 제어 흐름이 그 읽기에 걸려 있으면 동작이 통째로 사라진다(`tsc`/`vite build` 미검출).
- 상태 갱신은 `set(prev => ...)` 함수형으로만 한다(되읽기 금지).
- 방금 쓴 값에 의존하는 제어 흐름은 그 값을 **인자로 전달**한다.
- 중복 실행 방지 래치처럼 즉시 보여야 하는 값은 신호 밖 평범한 변수로 두고, 신호는 표시용 그림자로만 쓴다.

### 1.2 Props — 구조분해 금지

props는 접근 시점에 추적되는 getter이므로 구조분해(`const { title } = props`)를 금지한다. 항상 `props.title`로 접근한다. 기본값 병합·부분 spread는 `merge`/`omit`을 사용한다(`merge`는 명시적 `undefined`도 값으로 덮어쓰므로 주의).

### 1.3 파생 계산 — `createMemo`

파생값은 `createMemo`로 선언한다. 화면·위젯의 memo에는 `{ name: "컴포넌트.변수명" }` 옵션을 붙여 dev 반응 그래프 진단에서 실명으로 식별되게 한다(prod 무비용).

### 1.4 사이드 이펙트 — `createEffect(compute, apply)` & `onSettled`

- `createEffect(compute, apply)`는 의존성 선언(`compute`)과 부작용(`apply`)이 분리된다.
- **`apply`는 항상 블록 본문(`{ ... }`)으로 작성한다.** 반환값이 곧 cleanup이므로 식 본문(`(v) => doSomething(v)`)을 쓰면 반환값이 잘못된 cleanup으로 전달되어 런타임 예외가 발생한다. cleanup이 필요할 때만 명시적으로 함수를 `return`한다.
- 마운트 이후 1회 실행(DOM 초기화·외부 라이브러리)은 `onSettled`(cleanup 반환 가능)를 사용한다.
- 두 primitive 모두 신호→신호 동기화 용도로 쓰지 않는다(`createMemo` 사용).

### 1.5 제어 흐름 — `Show` / `For` / `Switch`

분기·리스트는 `<Show>`, `<For>`, `<Switch>`를 우선 사용한다. `<For>`는 재조정 기준에 따라 keyed 옵션을 명시한다:

| 형태 | 콜백 인자 | 용도 |
|---|---|---|
| `<For each={items()}>` (기본) | `(item, index: Accessor<number>)` | 항목 참조 기준 재조정 |
| `<For each={items()} keyed={false}>` | `(item: Accessor<T>, index: number)` | 인덱스 기준 재조정 |
| `<For each={items()} keyed={(item) => key}>` | `(item: Accessor<T>, index: Accessor<number>)` | 커스텀 키 기준 재조정 |

### 1.6 이벤트 · `class` · Slot · `ref` 팩토리

- **이벤트:** camelCase 델리게이트(`onClick`)가 표준. 비버블링·캡처 이벤트는 `ref` 콜백에서 `addEventListener`로 직접 붙인다.
- **클래스 조합:** `class={[base(), { active: isActive() }]}`처럼 배열·객체 문법을 사용한다(`classList` 없음).
- **Slot:** 단일 삽입은 `props.children`, 다중 삽입(named slot)은 `header?: () => JSX.Element` 형태의 render-prop을 쓴다.
- **공용 DOM 동작:** `use:` 디렉티브 대신 `ref` 팩토리 함수를 배열로 합성한다(`ref={[autofocus, tooltip(...)]}`).

---

## 2. 안정성, 비동기 트랜지션 및 키 라우팅

### 2.1 반응 그래프 안정성 — 프리즈 예방

렌더·반응 계산 중 경계 밖 uncaught 예외 **하나**가 이후 신호 전파를 전면 영구 정지시킨다(`REACTIVITY_HALTED`). async 결과가 도착하는 시점(`asyncWrite → flush`)에는 그 값을 낳은 `<Show>`가 이미 닫혀 있을 수 있음을 항상 전제한다.

**구조 방화벽 2겹 (필수):**
1. **위젯 이음새 = 방화벽 이음새:** 화면 루트가 영역 위젯을 마운트할 때 `ui/shared/components/Firewall.tsx`로 감싼다(`<Firewall label="..."><Widget /></Firewall>`). fallback은 조용한 복구가 아니라 **눈에 띄는 에러 패널**로 두어 격리와 가시성을 동시에 확보한다(`<Errored>` 수동 중복 작성 금지).
2. **부분 룩업의 기계 검증:** `noUncheckedIndexedAccess: true`를 유지하고 non-null 단언(`!`)으로 우회하지 않는다.

**예외·스핀 차단 규칙:**
- **`<Show>`/`<Match>` 함수형 자식의 좁힌 접근자 재독 금지:** 기본(non-keyed) 형태 `{u => … u() …}`의 접근자 `u`를 async 도착·동시 null 전이 시점에 재독하면 이미 닫힌 경계의 stale 접근자 throw가 난다(`Attempting to access a stale value from <Show>`). 반응식·이펙트·핸들러는 접근자 대신 원천 signal을 읽고 null 가드한다. (`keyed` 형태는 원시값을 받고 값 identity 변경 시 재마운트된다.)
- **`memo()!`를 자식 props로 전달 금지:** 전이 플러시 중 null이 `<For>` 등으로 흘러 throw된다. `?? []` 등으로 그 자리에서 방어한다.
- **임베드 뷰어 경계 필수:** 뷰어 조립체를 다른 화면(카드·컬럼)에 끼울 때 끼우는 쪽에서 `<Errored>` + `<Loading>`으로 감싼다.
- **반응식·이펙트를 전체 함수로 유지:** `TABLE[props.key]`는 타입상 안전해 보여도 해체 플러시에서 배제된 키가 들어온다. 항상 `?? 기본값`으로 방어하고, 빈 값이 들어올 수 있는 이펙트는 첫 줄에서 조용히 `return`한다.
- **`ref` 콜백·`onSettled` 내부 `onCleanup` 금지:** dev에서 `CLEANUP_IN_FORBIDDEN_SCOPE`로 거부된다(소유자 없는 곳의 `onCleanup`은 `NO_OWNER_CLEANUP` — 영영 실행되지 않는다). 마운트 후 1회 설치+해제는 `onSettled`에서 cleanup 함수를 **반환**한다.
- **실측 폭 기반 스크롤 컨테이너에는 `scrollbar-gutter: stable`:** 폭 실측 → 높이 → 스크롤바 등장 → 폭 변화의 발진 고리(스핀)를 디바운스가 아닌 자리 예약으로 절단한다.

프리즈 발생 시 진단 절차는 `when_ui_freeze.md`(`SUI:freeze`) 참조.

### 2.2 비동기 Pending과 트랜지션 — 전역 보류 예방

같은 배치에서 비동기 memo가 pending으로 떨어졌는데 `<Loading>` 경계에 잡히지 않으면(이미 그린 경계의 재로딩), **배치의 모든 쓰기와 그 사이 도착한 무관한 쓰기까지 트랜지션으로 묶여 앱 전체가 옛값을 그린다.**

상황별 3처방:
- **대상 전환(선택 파일·라우트 변경):** 경계에 `on={대상()}` 스코프를 걸어 전환 pending을 경계가 fallback으로 흡수하게 한다. `on`에는 접근자가 아니라 **읽은 값**을 넘긴다(`on={[query(), page()]}` — 함수를 넘기면 `LOADING_ON_ACCESSOR`, 경계가 재무장되지 않음). 같은 데이터를 경계 **밖**에서도 읽으면 fallback이 영영 보이지 않는다(`LOADING_ON_OUTSIDE_HOLD`) — 밖의 읽기를 경계 안으로 옮긴다.
- **같은 대상 안의 재로딩(페이지 넘김 등):** 비동기 memo 대신 **명령형 로더**(이벤트/이펙트에서 로드 후 signal 쓰기)로 pending 자체를 만들지 않는다.
- **대상 불변인 채 늦게 마운트되는 비동기(지연 로드 하이라이터 등):** 해당 자리에 **로컬 `<Loading>`**으로 격리한다.

`<Loading>`은 데이터 의존 슬롯만 감싼다 — 헤더·내비 같은 크롬까지 감싸면 재검증 때 화면 전체가 fallback으로 바뀐다.

*리트머스 기준:* "이 로드가 도는 동안 사용자가 다른 곳을 클릭했을 때 즉시 반응해야 하는가?" → 그렇다면 pending이 경계 밖으로 새면 안 된다.

### 2.3 키 라우팅 — 선택이 아닌 포커스 기반 스코프

같은 키가 영역마다 다른 의미를 가질 때 선택 상태로 분기하지 않고 **포커스 스코프의 생몰**로 라우팅한다. 영역이 포커스를 쥔 동안만 키 표를 등록하고 나가면 해제해, 미처리 키가 자연스럽게 바깥 스코프로 떨어지게 한다.

```tsx
let el: HTMLDivElement | undefined;
const [focused, setFocused] = createSignal(false);
createEffect(() => focused(), (inScope) => {
  if (inScope) return register(keyMap); // register는 해제 함수를 반환 → cleanup
});

<div
  ref={el}
  tabindex={-1}
  onFocusIn={() => setFocused(true)}
  onFocusOut={(e) => {
    // 하위 요소로 이동한 포커스는 이탈이 아님 — 누락 시 내부 버튼 클릭에 스코프가 즉시 사망
    if (!el?.contains(e.relatedTarget as Node | null)) setFocused(false);
  }}
/>
```

스코프는 **중첩**된다(문서 본문 안의 페이지 넘김처럼) — 안쪽이 이기고, 안쪽이 처리하지 않은 키는 바깥이 받는다. 키 표를 모으는 창구(단일 `keydown` 리스너·우선순위 층)는 공용이고, 각 영역의 포커스 추적은 그 영역의 몇 줄이다. 창구의 구현 위치와 스코프 적용처는 인스턴스 문서가 기록한다.

---

## 3. 상태 관리

### 3.0 철학 — Context/Provider를 쓰지 않는다

컴포넌트는 상태를 보유하지 않고 **구독**한다. Solid의 반응성은 컴포넌트 트리 밖에서도 동작하므로 공유 상태는 **모듈 스코프 store**로 빼서 구독한다. `createContext`/Provider는 트리 위치마다 다른 값을 주입해야 하는 문제가 실제로 생기기 전까지 쓰지 않는다. 같은 상태 묶음의 인스턴스가 동시에 여럿 필요하면(분할 페인 등) 팩토리로 만들어 소유자가 props로 내린다.

### 3.1 상태 티어

| 티어 | 정의 | 위치 |
|---|---|---|
| **Local** | 현재 컴포넌트만 관심 있는 UI 상태 | 컴포넌트 내부 `createSignal` — **export 금지** |
| **Shared** | 실제로 2개 이상의 컴포넌트가 읽거나 바꾸는 상태 | 한 화면 안: `screens/<화면>/state/` / 두 화면 이상: `ui/shared/state/*Store.ts` |
| **IPC Data** | `ui/services`로 조회(읽기)·변경(쓰기)하는 백엔드 데이터 | 읽기: async `createMemo` + `<Loading>`/`<Errored>` / 쓰기: `action()` + `createOptimistic`(`Store`) |

싱글턴 vs 팩토리는 동시 인스턴스 개수가 정한다. 승격은 실제 두 번째 소비자가 생길 때만(`SUI:core 4.3`).

### 3.2 Shared Store — 읽기 접근자 + mutator만 export

모듈 스코프에서 `createSignal`/`createStore`를 만들고 **읽기 전용 접근자 + mutator 함수만** export한다. 원시 setter를 밖으로 노출하지 않는다.

```ts
// ui/shared/state/navStore.ts
const [isOpen, setIsOpen] = createSignal(false);
export const nav = {
  get open() { return isOpen(); },
  toggle: () => setIsOpen((v) => !v),
};
```

- 여러 필드면 `createStore`. setter는 draft-first라 `setState((s) => { s.query = q; })`로 중첩 필드를 바로 대입한다(`produce()` 불필요).
- 순수 객체가 필요하면(직렬화 등) `snapshot(store)`.

### 3.3 IPC 읽기

`ui/services` 함수를 async `createMemo`에 넣고 소비 트리를 `<Errored>` + `<Loading>`으로 감싼다. Promise를 반환하면 그래프가 알아서 suspend/resume하므로 `results()`는 동기값처럼 읽는다.

```tsx
const results = createMemo(() => queryNodes(query()), { name: "NodeList.results" });

<Errored fallback={(err, reset) => <ErrorState error={err()} onRetry={reset} />}>
  <Loading fallback={<Spinner />}>
    <For each={results()}>{(hit) => <Row hit={hit} />}</For>
  </Loading>
</Errored>
```

- 이미 결과가 있는 상태의 재조회 표시: `isPending(() => results())` (suspend 없이 boolean).
- 전환 중 마지막 정착값 유지(타이핑 깜빡임 방지): `latest(() => results())`.
- 뮤테이션 이후 강제 재계산: 해당 memo/projection에 `refresh()`.
- 여러 IPC 결과를 조합한 세밀 갱신 파생 뷰: `createProjection(fn, seed)`.
- **IPC 결과를 별도 `createSignal`에 복사하지 않는다** — memo가 재계산돼도 복사본은 stale로 남는다. Shared로 올리는 대상은 IPC 원본이 아니라 그 위의 클라이언트 UI 상태(선택·필터·정렬)다. 유일한 예외는 `3.4`.

### 3.4 누적 페이징 (예외 — 좁게 읽는다)

**적용 조건:** 백엔드가 커서로만 이어주고, 스크롤을 따라 페이지를 **누적**하는 목록. 단발 조회·재조회는 예외 없이 `3.3`. 이 경우에 한해 결과를 `createSignal`에 누적하고, 대신 여섯 의무를 진다:

1. **세대 키** — 요청마다 질의를 규정하는 키를 실어 보내고, 응답 도착 시 현재 키와 다르면 버린다.
2. **첫 페이지는 교체, 이후는 append** — 키가 바뀌면 반드시 교체되므로 누적본이 영구 stale일 수 없다.
3. **중복 요청 래치는 신호 밖 평범한 값**(`1.1`) — 래치에 세대 키를 담아 세대가 바뀌면 저절로 풀리게 한다.
4. **방금 쓴 값(커서 등)에 의존하는 제어 흐름은 인자로 전달**(`1.1`).
5. **페이지 단위 = 화면 행 단위** — 접기·묶기처럼 받은 것이 화면 행을 늘리지 않는 처리가 프론트에 끼면 바닥 도달이 멈추지 않아 스크롤 한 번이 전체를 당겨온다. 그 처리를 데이터를 만드는 쪽(백엔드)으로 옮겨 한 페이지가 곧 화면 N행이 되게 한다. 옮길 수 없을 때만 자동 연장 전체를 하나의 예산으로 묶고 소진 시 사용자가 이어갈 길을 남긴다.
6. **`<Loading>`/`<Errored>` 경계는 그대로 둔다** — 누적 상태는 suspend하지 않지만 경계는 하위 트리의 async 읽기·렌더 예외 방화벽이다(`2.1`). 로딩·에러 **표시**만 누적 상태로 직접 만든다.

얕게 끝나는 목록이면 "확장마다 0..N 페이지 전량 재조회 memo"(stale 원리적 불가, 비용은 깊이의 제곱)가 낫다 — 깊게 스크롤하는 목록에서만 누적을 쓴다. 적용처는 인스턴스 문서가 기록한다.

### 3.5 IPC 쓰기 & 백엔드 이벤트

- 사용자 승인 뮤테이션은 `action(function* () { … yield call(); })`으로 감싸고, 낙관적 반영이 필요하면 `createOptimistic`/`createOptimisticStore`와 짝짓는다 — 실패 시 자동 롤백.
- **백엔드 push 이벤트는 컴포넌트마다 구독하지 않는다.** 채널 구독 코드는 `ui/services`의 구독 헬퍼(이벤트 브릿지)가 소유하고, 관련 Shared store가 자신의 초기화 시점에 한 번만 호출해 콜백 안에서 자신의 mutator로 갱신한다.
