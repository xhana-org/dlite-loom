# SUI — 스타일링 및 UI 문자열

## 1. 스타일링 — vanilla-extract

### 1.1 디자인 토큰 (contract + theme)

- `ui/shared/tokens/contract.css.ts`에 `createThemeContract`로 토큰 이름(정본)을 선언하고, `theme.css.ts`에서 `createTheme`으로 값을 채운 뒤 `vars`와 `themeClass`를 export한다. `themeClass`는 `ui/shell` 루트에서 한 번만 적용한다.
- 컴포넌트 내부에 색상 리터럴과 글자 크기 px 리터럴을 직접 쓰지 않는다. 글자 크기도 반드시 단계 스케일 토큰(`font.size.*`)으로만 사용한다.
- 새 값이 필요하면 기존 토큰 중 유사한 값이 있는지 먼저 확인해 재사용하거나 기존 토큰의 variation(`accent` → `accentDark`)으로 파생한다.

### 1.2 컴포넌트 스타일 및 `recipe()`

- 각 컴포넌트 스타일은 동일 폴더 `<ComponentName>.css.ts`에 co-locate한다.
- variant가 있는 컴포넌트는 `@vanilla-extract/recipes`의 `recipe()`를 사용해 오타를 컴파일 타임에 잡는다. 여러 클래스 합성은 `class={[...]}` 문법(`SUI:runtime 1.6`)을 사용한다.
- 인라인 `style` prop은 금지한다(임시 실험 후 커밋 전 `.css.ts`로 이동).

### 1.3 창 크기 대응 및 전역 스타일

- 대상 플랫폼은 인스턴스 문서가 선언한다. 여러 기기군을 선언해도 화면은 하나이고 폭 차이는 아래 방식으로 흡수하며, 선언되지 않은 기기군의 브레이크포인트는 선제 도입하지 않는다.
- 창 크기 변화는 토큰의 `clamp()` 연속 스케일링과 레이아웃 원자 컴포넌트(`Container`/`Section`/`Grid`/`Stack`)로 흡수한다. 명확한 분기가 실제 필요할 때만 뷰포트 미디어 쿼리 대신 레이아웃 루트 기준 `@container` 쿼리를 우선 검토한다.
- 색상 투명도 조절은 `rgb(from ... / <alpha>)` 상대 색상 문법을 사용한다(`color-mix()` 금지 — 토큰 출처 단일화).
- reset·폰트 선언 같은 진짜 전역 스타일만 `ui/shell/global.css.ts`의 `globalStyle()`에 두고 shell에서 한 번만 import한다.

---

## 2. UI 문자열 및 i18n 경계

- 백엔드 발신 사용자 문자열 경계는 `SUI:core 4.1` ③을 따른다(백엔드·도메인 계층에 UI 표시 문구 하드코딩 금지).
- 프론트 자체 문자열의 i18n 도입 방식(예: JSON 기반 상태 라우팅 테이블 vs 도입 유예)과 시점은 인스턴스 문서가 선언한다.
- **i18n 유예 중 규칙:** 존재하지 않는 딕셔너리(`t.xxx.yyy`)를 미리 만들지 말고 `.tsx`에 리터럴로 직접 작성한다. 단, 추후 추출·치환을 위해 번역 대상 문구와 동적 값을 템플릿 리터럴로 접합(`` `${count}개 항목` ``)하지 말고 JSX 형제 노드(`{count}개 항목`)로 분리하며, 같은 뜻의 문구를 화면마다 다르게 쓰지 않는다.