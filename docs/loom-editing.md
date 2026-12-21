# `.loom` 편집 규칙

스킬빌더 AI가 `.loom` 파일을 직접 고칠 때 따르는 규칙이다. 앱은 이 규칙을 벗어난 파일을 열지 않고 오류 코드를 낸다. 파일 버전은 `10`이다.

## 파일 모양

`.loom`은 표준 TOML 한 장이다. 맨 위 키는 아래 순서로 쓴다. 표에 없는 키는 `FORMAT`.

| 키 | 필수 | 내용 |
|---|---|---|
| `version` | 예 | `10` |
| `[entry]` | 예 | 진입점 하나 |
| `[roles.<id>]` | 아니오 | 역할 |
| `[skills.<id>]` | 아니오 | 스킬 문서 |
| `[commands.<id>]` | 아니오 | xhana 명령 문서 |
| `[docs]`, `[docs.<id>]` | 예(비어도 씀) | 참고 문서 |
| `[scripts]`, `[scripts.<id>]` | 예(비어도 씀) | 사용자 스크립트를 알리는 노드 |
| `[[island]]` | 아니오 | 역할에 안 붙은 명령 목록·모델 선호 |
| `[[edges]]` | 아니오 | 캔버스 노드끼리의 연결 |

주석(`#`)은 읽을 때 무시되고, 앱이 저장하면 사라진다. 앱은 저장할 때마다 파일을 새로 쓴다.

짧은 예:

```toml
version = 10

[entry]
position = [160, 0]

[roles.orchestrator]
position = [0, 184]
description = { text = "작업을 위임한다.", en = "Delegates work." }
stack = ["skills.delegate", "commands"]
commands = ["open", "request"]

[roles.worker]
position = [320, 184]
stack = ["commands", "modelPreferences"]
commands = ["respond"]

[roles.worker.settings]
messageLang = "English"
notifyDone = true

[roles.worker.modelPreferences]
"claude/opus/high" = { text = "큰 코드 변경", en = "Large code changes" }

[skills.delegate]
description = { text = "위임하는 법", en = "How to delegate" }

[commands.open]
description = { text = "워커를 여는 법" }

[commands.request]
description = { text = "작업을 보내는 법" }

[commands.respond]
description = { text = "답하는 법" }

[docs]

[scripts]

[[edges]]
from = "entry"
to = "roles.orchestrator"

[[edges]]
from = "roles.orchestrator"
to = "roles.worker"
```

## 경로와 id

- 노드는 경로로 부른다: `entry`, `roles.<id>`, `skills.<id>`, `commands.<id>`, `docs.<id>`, `scripts.<id>`. 역할의 명령 목록은 `roles.<id>.commands`, 모델 선호는 `roles.<id>.modelPreferences`.
- 경로가 곧 이름이다. 편집기 제목, 좌석이 읽는 이름(`xhana read <경로>`), 문서 제목(`# <경로>`), 역할 키가 모두 이 경로다. `name`·`key` 칸은 없다.
- id는 영문 소문자로 시작하고 소문자·숫자·`-`만, 64자까지. 어기면 `ID`. 섹션이 다르면 같은 id를 써도 된다(`skills.x`와 `docs.x`).
- 무엇을 하는지 드러나게 짓는다(`reviewer`, `delegate`). 붙은 호스트 이름은 넣지 않는다.
- id를 바꾸면 그 경로가 나오는 곳(다른 노드의 `stack`, 역할의 `commands`, `[[edges]]`의 `from`·`to`)을 모두 같이 바꾼다.

## 노드

| 섹션 | 종류 | 칸 |
|---|---|---|
| `entry` | 진입점 | `position`, `blocks`, `settings` |
| `roles.<id>` | 역할 | `position`, `description`, `stack`, `commands`, `blocks`, `settings`, `modelPreferences` |
| `skills.<id>` | 스킬 | `position`, `description`, `stack`, `blocks`, `settings` |
| `commands.<id>` | 명령 문서 | `description`, `blocks`, `settings` |
| `docs.<id>` | 참고 문서 | `position`, `description`, `blocks`, `settings` |
| `scripts.<id>` | 스크립트 | `position`, `description`, `blocks`, `settings` |

- 빈 칸(빈 문자열·빈 목록·`false`)은 쓰지 않는다.
- 오케스트레이터는 따로 있는 종류가 아니다. id와 설명이 그 역할을 오케스트레이터로 만들 뿐이다.
- 명령 문서는 캔버스에 서지 않는다. 역할의 명령 목록에 이름이 적혀야 읽힌다.

### `settings`

| 칸 | 노드 | 내용 |
|---|---|---|
| `thinking` | 모두 | 생각할 때 쓰는 언어 |
| `rules` | 모두 | 규칙 문장 목록 |
| `messageDirectory` | `entry` | 파일로 주고받는 메시지 폴더 |
| `messageLang` | 역할 | 다른 에이전트에게 쓰는 언어 |
| `messageFormat` | 역할 | `md`(기본), `inline` 등 |
| `notifyDone` | 역할 | `true`면 그 역할 좌석의 턴이 끝날 때 사용자에게 알림 |
| `peerRoundTrips` | 역할 | 같은 역할 좌석끼리의 왕복 한도, 1~100 |

## `stack`: 쌓기

- 역할과 스킬만 `stack`을 가진다. 항목은 경로이고, 목록 순서가 카드에 쌓이는 순서이자 문서에 실리는 순서다.
- 역할에 쌓을 수 있는 것: 스킬, 참고 문서, 스크립트, 그리고 낱말 `commands`(자기 명령 목록)와 `modelPreferences`(자기 모델 선호). 스킬에는 참고 문서와 스크립트.
- 역할의 `commands` 칸이 있으면 `stack`에 `commands`가 있고, 없으면 없다. `modelPreferences`도 같다. 어긋나면 `REFERENCE`.
- 스킬·참고 문서·스크립트는 여러 호스트에 동시에 쌓일 수 있다. 정의는 늘 자기 섹션에 한 번이고 `stack`에는 경로만 쓴다.
- 쌓인 노드는 `position`이 없다. 카드가 호스트 아래 그려진다.
- 없는 경로, 쌓을 수 없는 종류, 같은 목록에 두 번은 `REFERENCE`.

## 명령 목록과 모델 선호

- 역할의 `commands`는 읽을 명령 문서 id 목록이다(`["open", "request"]`). 순서대로 실린다. 없는 id나 같은 id 두 번은 `REFERENCE`.
- 역할의 `modelPreferences`는 `"에이전트/모델[/강도]" = { text, en }` 표다. 키는 모델 고르기 창의 맨 끝 칸이고, 값은 언제 쓰면 좋은지에 대한 메모다. 키에 `/`가 없거나 공백이 있으면 `FORMAT`. 지금 어떤 에이전트도 주지 않는 키도 지우지 않는다(편집기가 흐리게 보일 뿐).
- 역할 A가 열 수 있는 역할 B마다 B의 모델 선호가 A의 문서에 실린다. A는 자기 자신과, 통신 연결로 이어진 역할을 열 수 있다.
- 역할에서 뗀 목록은 `[[island]]`에 자리와 함께 남는다. 항목마다 `position`과 `commands` 또는 `modelPreferences` 중 정확히 하나. 둘 다거나 둘 다 없으면 `FORMAT`. 섬에 있는 목록은 아무에게도 실리지 않는다.

## `[[edges]]`: 연결

```toml
[[edges]]
from = "roles.orchestrator"
to = "roles.worker"
sourcePort = 4
targetPort = 10
roundTrips = 3
```

- 연결은 두 끝으로 구별하고 id가 없다. `sourcePort`·`targetPort`(0~11)와 `roundTrips`(역할↔역할만, 1~100)는 선택이다.
- 연결의 뜻은 두 끝의 종류로 정해진다.
  - `entry` → 역할: 그 역할로 들어감. 진입점 문서에 역할로 실린다.
  - 역할 ↔ 역할: 통신. 방향과 상관없이 쌍마다 하나. 서로를 열 수 있다.
  - 진입점·역할·스킬 → 그것이 쌓을 수 있는 종류(스킬·참고 문서·스크립트): 붙임. 쌓은 것처럼 읽힌다.
- 명령 목록과 모델 선호는 연결의 끝이 되지 않는다. 자기 자신으로 가는 연결, 같은 방향 연결 두 개는 없다. 어기면 `REFERENCE`, `roundTrips`가 잘못되면 `FORMAT`.
- 쌓인 노드에는 연결을 두지 않는다. 편집기는 노드를 쌓을 때 그 노드의 연결을 지운다.

## 블록

스킬빌더는 보통 블록을 건드리지 않는다. 비우면 앱 기본 블록이 쓰인다.

```toml
blocks = [
    { title = { text = "역할", en = "Role" }, body = { text = "요청을 수행한다." } },
    { slot = "references" },
    { slot = "models", title = { text = "모델", en = "Models" } },
    { body = { text = "제목 없는 본문" }, note = "편집기 메모" },
]
```

- **텍스트 블록:** 선택 `title`, `body`(둘 다 `{text, en}`), `note`(편집기에만 보이는 메모, 문서에 안 들어감).
- **자동 블록** `slot`: `roles`, `references`, `commands`, `scripts`, `communication`, `models`, `instructions` 중 하나. 내용은 앱이 그래프에서 채운다. 선택 `title`, `description`(채운 항목 앞 도입 문장)이 비면 앱 기본 문구. 한 노드에 같은 `slot`은 하나뿐(`FORMAT`).
- **스크립트 블록**(스크립트 노드만): `{ path = "/절대/경로", reference = true }` 하나까지, 그리고 동작마다 `{ action = "배포", command = "run", flags = "--prod", args = "<버전>", notes = "…" }`. 동작이 있으면 `path`가 있어야 하고, `path`는 비면 안 된다. 다른 노드에 두면 `FORMAT`. 룸은 스크립트 내용을 담지 않는다.

## 좌석이 읽는 법

디스크에 쓰는 문서는 없다. 좌석은 `xhana read <경로>`로 Markdown 문서를 읽는다. 한 역할의 좌석이 읽는 것은 그 역할로 들어가는 진입점, 그 역할, 그리고 둘이 쌓거나 붙인 것과 그 아래 것, 명령 목록이 고른 명령 문서, 열 수 있는 역할의 모델 선호뿐이다. 역할 문서에는 읽을 문서마다 `xhana read <경로>`와 설명 한 줄만 실린다.

## 좌표와 크기

- `position = [x, y]`, 카드 왼쪽 위의 정수 좌표(px). 캔버스에 서는 노드만 쓴다. 쌓인 노드에 쓰지 않는다. 없으면 편집기가 빈자리에 놓는다.
- 카드 너비 `164`, 높이 `68 + 22 × (settings.rules 수)`. 쌓인 줄은 높이 `34`, 들여쓰기 `10`.
- 편집기는 새 노드를 `(28, 20)`부터 가로 `240`, 세로 `150`씩 띄워 놓는다. 가로 `185` 이상 떨어뜨리면 겹치지 않는다.
- 연결 칸은 카드 둘레 12칸: `0~2` 위(왼→오), `3~5` 오른쪽(위→아래), `6~8` 아래(왼→오), `9~11` 왼쪽(위→아래).

## 노드 추가와 삭제

- 추가: 자기 섹션에 `[섹션.<id>]`를 넣는다. 캔버스에 세우면 `position`, 쌓으면 호스트 `stack`에 경로. 이어지면 `[[edges]]`.
- 명령 문서 추가: `[commands.<id>]`를 넣고, 읽을 역할의 `commands`에 id를 적는다.
- 삭제: 섹션 항목과, 그 경로가 나오는 `stack` 항목, 역할 `commands`의 id, 그 경로가 끝인 연결을 모두 지운다. 앱이 싣고 온 명령 문서는 지울 수 없다(`FIXED_DOC`).

## 문구: text와 en

설명, 블록 제목·본문, 자동 블록 도입 문장, 모델 메모는 `{ text = "…", en = "…" }`이다.

- `text`가 진실이다. 사용자가 쓴 언어 그대로 둔다. 항상 있어야 한다.
- `en`은 선택 번역이다. 있으면 문서에 `en`이, 없으면 `text`가 구워진다. `text`가 비었는데 `en`이 있으면 `FORMAT`.
- 편집할 때는 `text`만 고친다. `en`은 지우지 않는다: 앱이 `en`과 그것을 번역한 `text`를 따로 기억해 두고, `text`가 그 뒤로 바뀐 칸은 다시 번역될 때까지 `text`로 굽고 저장 결과로 알린다.
- 번역 단계에서는 알린 칸의 `en`만 새로 쓴다. 새 `en`은 지금의 `text`를 번역한 것으로 기억된다.

## 오류 코드

| 코드 | 뜻 |
|---|---|
| `VERSION` | `version`이 `10`이 아니다 |
| `FORMAT` | TOML이 아니거나, 모르는 키, 잘못된 값, `en`만 있는 문구, 자리에 맞지 않는 블록 |
| `ID` | id가 규칙에 어긋난다 |
| `REFERENCE` | 없는 경로를 가리키거나 쌓기·연결·목록 규칙을 어긴다 |
| `FIXED_DOC` | 앱이 싣고 온 명령 문서를 뺐다 |
