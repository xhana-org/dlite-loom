# 플러그인 빌드법

Loom 플러그인을 제작·수정할 때 따르는 지침이다. 이 문서에 정의되지 않은 API·파일·필드는 추측해서 쓰지 않는다.

## 1. 구성 요소 (필요한 것만 조합)

플러그인은 고정된 유형 없이 아래 요소를 필요한 만큼 조합해 만든다.

| 요소 | 역할 |
|---|---|
| **`index.html` (화면, 선택)** | UI 표시 및 사용자 입력. 없으면 헤드리스 플러그인 |
| **데이터 파일** | 화면·에이전트·스크립트가 함께 읽고 쓰는 JSON |
| **스크립트 + `xhana` (`plugins.<이름>`)** | 외부·MCP·DB 연동, 테스트 하네스, 주기적 수집 |
| **`.env` (선택)** | 스크립트에 환경 변수로 전달되는 키와 설정 |
| **`plugin.toml`** | 데이터·스크립트 선언과 에이전트용 사용법. 화면만 있는 플러그인은 생략한다 |

- 예: 시계·계산기(`index.html`만), 마일스톤(`index.html` + 세션별 데이터), 장보기 목록(`index.html` + 공유 데이터), CPU 모니터(`index.html` + 데이터 + 스크립트), Notion MCP·DB(스크립트 + `.env`, 헤드리스), 테스트 하네스(스크립트).

## 2. 폴더

| 항목 | 규칙 |
|---|---|
| 경로 | `<플러그인 폴더>/<이름>/` (Windows: `%APPDATA%\xhana.dlightloom\plugins`, 프리뷰 주소창 `plugin/`으로 확인) |
| `<이름>` | `^[a-z][a-z0-9-]{0,63}$`. URL(`plugin/<이름>`), 문서(`plugins.<이름>`), `xhana` 좌석(`plugins.<이름>`)에 공통 사용 |
| 내용 | `index.html` 또는 `plugin.toml` 중 하나 이상. 그 밖의 파일과 하위 폴더는 자유롭게 둔다(`package.json`, `node_modules`, `.venv`, 이미지, 실행 파일 포함) |

같은 이름의 폴더가 이미 있으면 덮어쓰기 전에 사용자에게 묻는다.

## 3. `index.html` (화면)

단일 HTML 파일. 격리된 sandbox에서 인라인 `<script>`·`<style>`과 `data:` URI로 동작한다. 외부 값은 스크립트가 받아 데이터 파일에 쓰고 화면이 구독하며, 남겨야 할 상태는 데이터 파일에 저장한다.

### 앱 인터페이스
`plugin.toml`의 `[[data]]`에 선언한 파일을 모두 자동으로 구독한다.

| 이벤트 | 방향 | `detail` |
|---|---|---|
| `loom:data` | 앱 → 화면 | `{ file, value }`. 열릴 때와 바뀔 때마다 파일별로 전체 값이 온다(diff 아님) |
| `loom:save` | 화면 → 앱 | `{ file, value }`. 파일 전체를 새 값으로 바꾼다 |
| `loom:saved` | 앱 → 화면 | `{ file, error }`. 성공이면 `error`가 `null` |
| `loom:open` | 화면 → 앱 | `{ address }`. 주소에 있는 것을 앱이 연다(아래 표) |
| `loom:opened` | 앱 → 화면 | `{ address, error }`. 성공이면 `error`가 `null` |

```js
addEventListener("loom:data", ({ detail: { file, value } }) => { /* 그린다 */ });
dispatchEvent(new CustomEvent("loom:save", { detail: { file: "list.json", value: { items: [] } } }));
addEventListener("loom:saved", ({ detail: { file, error } }) => { /* 실패하면 알린다 */ });
```

`loom:open`의 `address`:

| 주소 | 여는 것 |
|---|---|
| 파일·폴더의 절대 경로, `https://…`, `diff`, `plugin/<이름>` | 화면에 있는 세션의 미리보기 탭 |
| `app/usage` | 사용량 상세 창(다시 조회, 초기화 알림) |
| `app/settings`, `app/remote` | 설정 창, 원격 접근 창(PC에서만) |
| `app/session`, `app/git`, `app/skills` | 앱의 화면 전환 |

```js
button.onclick = () => dispatchEvent(new CustomEvent("loom:open", { detail: { address: "app/usage" } }));
```

- `loom:open`은 사용자가 화면을 누른 직후에만 동작한다. 아니면 `NOT_PRESSED`가 온다.
- 리스너는 스크립트가 처음 실행될 때 등록한다.
- 저장은 사용자가 입력을 마치거나 체크하는 순간에 한다. 저장된 값은 같은 파일을 보는 모든 화면에 `loom:data`로 온다.
- 저장에 실패하면 입력한 내용을 남겨 두고 알린다.
- **테마 변수:** 색상은 `--bg`, `--fg`, `--accent`, `--surface`, `--muted`, `--border`만 사용한다.
- **생명주기:** 세션 전환 시 화면은 유지되고 새 세션 값으로 `loom:data`가 재발송된다. 탭 이탈 시 화면이 종료되므로 내부 상태에 의존하지 않는다.

### 반응형 레이아웃 (`@media` 패널 높이 기준)
앱은 배치 자리 이름을 알려 주지 않으므로 세 구간을 모두 대응한다. 폭 300px에서도 가로 스크롤이 없어야 한다.

| 조건 | 자리 | 배치 규칙 |
|---|---|---|
| `max-height: 60px` | `composer` (기본 36px), `footer` (앱 맨 아래 하단바, 기본 폭 224px, 높이 32px·모바일 26px) | **정확히 한 줄.** 핵심 값 1개, 줄바꿈·스크롤 금지, 넘치면 `…`, 세로 중앙 정렬 |
| `max-height: 140px` | `header` (기본 120px) | 제목 숨김, 여백 축소, 넘치면 세로 스크롤 |
| 그 외 | 프리뷰 탭, `sidebar_right`, 모바일 | 전체 레이아웃 |

- `canvas` 크기 재계산은 `ResizeObserver`를 사용한다. 좌우 드래그 요소에는 `data-gesture` 속성을 부여한다(없으면 모바일 페이지 스와이프와 충돌).

### 방어적 렌더링
- 텍스트 삽입은 `textContent`만 사용한다(`innerHTML` 금지).
- 누락 필드·타입 불일치·한도 초과 항목은 오류를 내지 않고 제외하며(빈 상태 안내 포함), 한 줄 구간에서는 오류 안내를 숨긴다.
- 스타일 값(색·HTML)을 데이터로 받지 않고 의미 값(`"status": "done"`)만 받아 화면이 표현한다.

## 4. 데이터 파일

화면에 전달하거나 화면이 저장할 JSON·JSONC 파일이다. 이름과 개수는 자유다. 사용자(화면), 에이전트, 스크립트가 모두 읽고 쓴다.

| `per` | 값의 범위 | 값이 있는 곳 |
|---|---|---|
| `all` (기본) | 모두가 함께 쓰는 값 하나 | 그 파일. 플러그인 폴더 밖의 파일도 된다 |
| `workspace` | 워크스페이스마다 하나 | 앱이 만든 사본. 경로는 에이전트 문서에 실린다 |
| `session` | 세션마다 하나 | 앱이 만든 사본. 경로는 에이전트 문서에 실린다 |

- 최상위는 객체로 한다. 화면이 저장하면 주석 없는 JSON이 된다.
- `workspace`·`session`에서는 폴더의 파일이 견본이다. 에이전트의 문서에 그대로 실리고 사본의 처음 값이 된다. 에이전트가 쓰는 값이면 모든 필드를 빈 값(`""`, `[]`, `0`, `null`)으로 두고, 각 필드 위 영어 주석에 의미·허용 값·최대 길이/개수·필수 여부를 적는다. 화면이 글자로 보여 주는 값이면 첫 줄에 아래 주석을 둔다.
  `// Values shown by a Loom plugin view as plain text: no HTML, no Markdown. Write them in the user's language.`
- `all`을 에이전트가 쓰거나 읽으면 필드의 뜻을 `plugin.toml`의 `blocks`에 적는다.
- 스크립트는 `all` 파일을 작업 폴더에서 직접 읽고 쓴다. 임시 파일에 다 쓴 뒤 바꿔치기한다.
- **사용량:** 에이전트 계정별 사용량은 앱이 조회할 때마다 앱 데이터 폴더의 `usage.json`에 쓴다. `[[data]]`에 `../../usage.json`으로 선언해 구독하면 커스텀 사용량 바를 만들 수 있다. 읽기만 한다. 형식: `{ show_used, accounts: [{ account, name, fetched_at, error, windows: [{ label, scope, used_pct, resets_at, summary }] }] }`. 시각은 Unix 초, `show_used`는 사용률(`true`)과 잔여율 중 사용자가 고른 표시, `summary`는 앱의 하단바가 보여 주는 창이다. `resets_at`이 지난 창은 0%로 본다. 앱의 사용량 바는 사용자가 하단바를 우클릭해 숨긴다.
- 화면에 보일 필요가 없는 결과물은 선언하지 않는다. 스크립트가 원하는 곳에 파일을 만들고 경로를 응답으로 알려 준다.

## 5. `plugin.toml`

정의되지 않은 필드가 있으면 파일 전체가 거부된다. 최상위 필드는 `[[data]]`와 `[[scripts]]`보다 위에 적는다.

```toml
version = 1
description = { text = "Notion 문서를 찾거나 고칠 때 쓴다. 처음 쓰기 전에 한 번 읽는다." }
blocks = [
    { title = { text = "요청" }, body = { text = """
`xhana request plugins.notion --wait 60 -`에 JSON을 보낸다.
- 찾기: `{ "do": "search", "query": "<검색어>" }` → `{ "pages": [{ "id", "title" }] }`
- 실패하면 `{ "error": "<이유>" }`가 온다. 이유를 사용자에게 알린다.
""" } },
]

[[data]]
file = "recent.json"

[[scripts]]
run = "node server.mjs"
while = "placed"
```

| 필드 | 타입 | 필수 | 설명 |
|---|---|---|---|
| `version` | 정수 | 예 | `1` |
| `description` | `Words` | 아니오 | 한 줄 설명(**언제 쓰는지**). 역할 문서에 항상 노출되며 에이전트가 상세 열람 여부를 판단한다. **없으면 에이전트에게 노출되지 않는다** |
| `blocks` | `Block[]` | 아니오 | 사용 시기·규칙·`xhana` 요청/응답 JSON 스펙. 순서대로 출력. `description`이 있을 때만 쓴다 |
| `[[data]]` | `file`, `per` | 아니오 | 데이터 파일(4절). `file`은 플러그인 폴더에서 본 경로 |
| `[[scripts]]` | `run`, `while` | 아니오 | 실행할 스크립트(6절). `run`은 명령 한 줄 |

```
Words = { text: string, en?: string }   # en이 있으면 에이전트는 text 대신 en을 읽음
Block = { title?: Words, body?: Words }
```

- **적을 것:** 언제 쓰고 안 쓰는지, 선택 기준, 실패 시 대응, `xhana`로 주고받을 JSON 형식.
- **앱이 붙이는 것:** 견본의 내용과 데이터 파일의 경로. 어느 역할이 쓰는지는 배치할 때 정한다.

## 6. 스크립트와 `xhana` 대화

`run`은 플러그인 폴더에서 운영체제의 셸로 실행되는 명령 한 줄이다. 터미널에 입력하는 그대로 적는다.

| 예 | `run` |
|---|---|
| Node | `node server.mjs`, `npx -y some-mcp-server` |
| Python | `python calc.py`, `uv run server.py`, `.venv\Scripts\python server.py`(Windows), `.venv/bin/python server.py` |
| PowerShell | `powershell -ExecutionPolicy Bypass -File collect.ps1` |
| 실행 파일 | `tool.exe --port 8080` |

- 스크립트는 몇 개든 선언할 수 있고, 각각 프로세스 하나로 돈다. 플러그인은 앱에 하나이며 배치된 모든 세션이 함께 쓴다.
- 폴더의 `.env`(`이름=값`)는 환경 변수로 전달된다. API 키는 여기에 둔다. OAuth가 필요하면 스크립트가 임시 로컬 콜백 포트로 직접 처리한다.
- 스스로 끝난 스크립트는 사용자가 실행 버튼을 누를 때 다시 켜진다. 스크립트나 `plugin.toml`의 수정은 다음 실행부터 적용된다.

### 실행 시점 (`while`)

| 값 | 도는 동안 | 용도 |
|---|---|---|
| `view` | 화면이 하나라도 열려 있는 동안 | 주기적 수집기(간격 1초 이상 권장, `updatedAt`으로 생존 표시) |
| `placed` | 배치된 세션이 하나라도 열려 있는 동안 | MCP 서버, 외부 연동 브릿지 |
| `app` | 앱이 켜져 있고 어디든 배치되어 있는 동안 | 세션이 닫혀도 계속할 감시·동기화 |
| `call` | 요청마다 한 번. 하나만 선언한다 | 테스트 하네스, 단발성 변환 도구 |

예고 없이 종료될 수 있으므로 필요한 것은 그때그때 저장한다.

### 에이전트 → 스크립트

에이전트가 `xhana request plugins.<이름> [--wait <초>] [--file <파일>]... -`로 요청한다.

- **`call`:** stdin으로 요청 본문을 받아 stdout으로 응답한다. 함께 온 파일의 경로는 환경 변수 `XHANA_FILES`에 한 줄에 하나씩 있다. 종료 코드가 0이 아니면 실패로 전달되고 stderr가 이유가 된다.
- **그 밖:** `xhana receive`가 다음 요청이 올 때까지 기다렸다가 JSON 한 줄을 출력한다. `replyTo` 값을 그대로 넣어 `xhana respond <replyTo> -`로 응답한다. `replyTo`가 `null`이면 내가 보낸 요청에 대한 응답이다. `call` 스크립트가 있으면 요청은 그쪽이 받는다.

```
{ "replyTo": "...", "text": "...", "files": [] }
```

```js
// 여러 세션의 요청을 차례로 처리하는 상주 스크립트
import { execFileSync } from "node:child_process";
const xhana = (args, input) => execFileSync("xhana", args, { input, encoding: "utf8" });
for (;;) {
  const { replyTo, text } = JSON.parse(xhana(["receive"]));
  if (replyTo) xhana(["respond", replyTo, "-"], JSON.stringify({ echo: text }));
}
```

### 스크립트 → 에이전트

스크립트가 `xhana request [--wait <초>] -`를 부르면 이 플러그인을 소유한 세션이 받는다. `--scope session`으로 마지막에 놓은 세션이 소유자다. `--wait` 없이 보낸 요청의 응답은 `receive`로 온다.

### 동기/비동기

짧은 조회는 `--wait`로 같은 턴에서 결과를 이어 받고, 긴 작업은 `--wait` 없이 보낸다(응답이 새 메시지로 와 에이전트를 깨운다). 시간 안에 오지 않은 응답도 새 메시지로 도착한다.

## 7. 실행 확인·체크리스트·트러블슈팅

새 플러그인은 처음 열리거나 놓일 때 앱이 사용자에게 한 번 알린다. 사용자가 실행을 누르면 스크립트가 돌고 에이전트가 사용법을 읽는다. 이후의 수정은 바로 적용된다.

### 완료 전 확인
- [ ] (`index.html`이 있을 때) 폭 760px × 높이 26/36/120/600px 및 300×600px에서 넘침 없음(26·36px 한 줄), 빈 값·타입 불일치·초과 시 안전 렌더링
- [ ] 화면에 보이거나 화면이 저장하는 파일이 모두 `[[data]]`에 있음
- [ ] 스크립트를 터미널에서 직접 실행해 동작 확인
- [ ] 에이전트가 쓰는 플러그인이면 `description`과 요청/응답 형식이 있음

완료 후 사용자에게 **폴더 경로, 구성 방식, 미확인 사항, 실행 확인 안내**만 간결하게 알린다.

### 자주 발생하는 문제
- **목록 미표시:** 폴더 이름 규칙 위반, 또는 `index.html`과 `plugin.toml`이 모두 누락됨
- **역할 플러그인 목록 미표시:** `description` 누락
- **화면 미갱신:** `[[data]]` 선언 누락, JSONC 문법 오류, 리스너 지연 등록, 필드명 불일치
- **`plugin.toml`을 읽을 수 없음:** TOML 문법, 모르는 필드, 두 번 선언한 파일, 두 개 이상의 `call`
- **스크립트 비정상 종료:** 터미널에서 직접 실행해 오류 확인
- **스크립트의 먼저 말 걸기가 거절됨:** `--scope session`으로 놓은 세션이 없음
