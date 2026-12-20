# `.loom` 편집 규칙

스킬빌더 AI가 `.loom` 파일을 직접 고칠 때 따르는 규칙이다. 앱은 이 규칙을 벗어난 파일을 열지 않고 오류 코드를 낸다. 현재 파일 버전은 `9`이다.

## 파일 모양

`.loom`은 평문 YAML 한 장이다. 맨 위 키는 아래 순서로만 쓴다. 표에 없는 키가 있으면 `FORMAT`으로 거부된다.

| 키 | 필수 | 내용 |
|---|---|---|
| `version` | 예 | 파일 버전. 지금은 `9` |
| `serial` | 예 | 숫자 id(스크립트·스크립트 동작)의 최댓값. 숫자 id를 새로 만들면 이 값도 올린다 |
| `messageDirectory` | 아니오 | 파일로 주고받는 메시지를 쓸 폴더 |
| `definitions` | 예 | 정의부: 어떤 노드가 있고, 캔버스에 선 노드는 어디에 있으며, 그 위에 무엇이 쌓였는가 |
| `edges` | 아니오 | 연결부: 캔버스의 어떤 노드가 어떤 노드로 이어지는가 |
| `nodes` | 아니오 | 노드부: 각 노드의 실제 내용 |
| `commands` | 아니오 | 명령 문서: 명령 노드가 골라 읽는 문서들('3. nodes'의 `commands`) |
| `scripts` | 아니오 | 사용자가 만든 스크립트의 명세(프로젝트 공용, '4. scripts') |

짧은 예:

```yaml
version: 9
serial: 0
definitions:
- id: "orchestrator"
  kind: "Role"
  x: 0
  "y": 184
  stacked:
  - id: "command"
    kind: "Command"
- id: "worker"
  kind: "Role"
  x: 320
  "y": 184
  stacked:
  - id: "command_1"
    kind: "Command"
  - id: "model"
    kind: "Model"
edges:
- from: "orchestrator"
  to: "worker"
nodes:
  orchestrator:
    description:
      text: "작업을 위임하고 질문에 답한다."
  command:
    picks:
    - "request"
  command_1:
    picks:
    - "request"
    - "respond"
  model:
    models:
    - key: "claude/opus/high"
      when:
        text: "긴 작업"
commands:
- id: "request"
  description:
    text: "작업이나 질문을 보내는 방법"
- id: "respond"
  description:
    text: "답하거나 보고하는 방법"
```

## id

- id가 있는 것은 노드, 명령 문서, 스크립트, 스크립트 동작뿐이고 모두 한 이름공간을 쓴다. 파일 안에서 겹치면 `ID`.
- 연결, 스택 항목, 블록에는 id가 없다. 이미 든 값으로 구별한다: 연결은 두 끝(`from`·`to`), 스택 항목은 목록 안의 자리, 블록은 자동 블록이면 `slot`, 텍스트 블록이면 목록 안의 자리.
- 노드와 명령 문서의 id는 그 이름이다. 편집기가 보이는 이름, 좌석이 읽는 이름(`xhana read <id>`), 역할이면 역할을 부르는 키가 모두 이 id다. 따로 `name`이나 `key`를 두지 않는다.
- 노드 id 규칙: 영문 소문자로 시작하고 소문자·숫자·`-`만, 64자까지. 끝에 `_숫자`(0으로 시작하지 않음)를 붙일 수 있고, 이 꼬리는 같은 노드의 복제본 번호다(`model`, `model_1`). 어기면 `ID`.
- 무엇을 하는지 드러나게 짓는다(`reviewer`, `delegate`). 붙은 호스트 이름을 id에 넣지 않는다: 노드를 옮기면 id가 틀린 말이 된다. 이름 짓기가 어색한 `Command`·`Model` 노드는 종류 이름에 복제 번호를 붙인다(`command`, `command_1`).
- 스크립트와 그 동작의 id는 영문자, 숫자, `-`로 1~128자다. 숫자만으로 된 id는 `serial` 이하여야 하므로, 숫자 id를 쓰면 `serial`을 그 수 이상으로 올린다.
- 노드 id를 바꾸면 그 id가 나오는 곳(`definitions`와 그 안의 `stacked`, `edges`의 `from`·`to`, `nodes`의 키, `picks`)을 모두 같이 바꾼다.

## 1. definitions: 정의부

맨 위 목록은 캔버스에 서 있는 노드이고, 항목마다 `id`, `kind`, 좌표 `x`, `y`(아래 '좌표와 크기'), 그리고 그 위에 쌓인 노드 `stacked`를 둔다. 쌓인 노드는 호스트 항목의 `stacked` 안에 같은 모양(`id`, `kind`, 그 위에 또 쌓인 것은 `stacked`)으로 정의하고, 좌표는 없다. 노드마다 정의는 정확히 한 번이다. 앱은 캔버스 노드를 순서대로, 각각 그 위에 쌓인 노드를 쌓인 순서대로 쓰고, `nodes`도 이 순서로 쓴다.

| kind | 뜻 | 서 있는 곳 |
|---|---|---|
| `Entry` | 진입점 문서 | 캔버스. 들어오는 연결 없음 |
| `Role` | 역할. 좌석 에이전트가 읽는 역할 문서 | 캔버스 |
| `Skill` | 스킬 문서 | `Entry`·`Role` 위에 쌓임 |
| `Command` | 명령 문서(`commands`) 중 그 호스트가 읽을 것을 고르는 노드. 여러 개 둘 수 있다 | `Entry`·`Role` 위, 호스트마다 하나 |
| `Model` | 그 역할이 쓰는 모델 목록 | `Role` 위에만, 역할마다 하나 |
| `Docs` | 프로젝트 성격에 맞는 참고 문서. 내용을 룸이 갖는다 | `Role`·`Skill` 위, 여러 곳에 동시에 |
| `Script` | 사용자가 만든 스크립트를 에이전트에게 알려 주는 노드('4. scripts') | `Entry`·`Role`·스킬·`Model` 위, 여러 곳에 동시에 |

오케스트레이터는 따로 있는 종류가 아니다. id와 설명이 그 역할을 오케스트레이터로 만들 뿐, 구조는 다른 `Role`과 같다.

### `stacked`: 쌓기

```yaml
- id: "worker"
  kind: "Role"
  x: 320
  "y": 184
  stacked:
  - id: "ask"
    kind: "Skill"
    stacked:
    - id: "architecture"     # 여러 곳에 쌓이는 Docs: 처음 나오는 곳에서 정의
      kind: "Docs"
  - "architecture"           # 이미 정의된 공유 노드는 id만
  - id: "model"
    kind: "Model"
```

- 목록 순서가 카드가 쌓이는 순서이자 그 호스트 문서에 실리는 순서다.
- 쌓기는 여기에만 쓴다. `nodes`에 `docked` 같은 역방향 정의를 두지 않는다.
- `Docs`, `Script`는 여러 호스트에 쌓일 수 있다. 처음 나오는 곳에서 `{id, kind}`로 정의하고, 다른 호스트에는 id 문자열만 쓴다. 아직 정의되지 않은 id를 쓰면 `REFERENCE`, 공유 종류가 아닌 노드를 id로 다시 쓰면 `FORMAT`, 두 번 정의하면 `ID`.
- 나머지 종류는 한 호스트에만 쌓인다. `Command`와 `Model`은 호스트마다 하나까지다. 두 호스트가 명령 문서를 읽으려면 `Command` 노드를 하나씩 둔다.
- 모델 노드는 쌓기로만 역할에 붙는다. 모델로 가는 연결은 없다. 역할 A가 열 수 있는 역할 B마다 B의 모델 목록이 A의 문서에 들어간다.
- 어디에도 쌓이지 않은 `Docs`·`Script`는 맨 위에 좌표와 함께 둔다.

## 2. edges: 연결부

```yaml
edges:
- from: "orchestrator"
  to: "worker"
  sourcePort: 4
  targetPort: 10
  roundTrips: 3
```

- 연결은 캔버스에 서 있는 노드끼리만 잇는다. 쌓이는 종류(`Skill`, `Command`, `Model`, `Docs`, `Script`)는 연결의 어느 끝에도 오지 않는다. 이런 노드는 `stacked`로 붙인다.
- 연결은 두 끝으로 구별되므로 id가 없다. `id`를 쓰면 `FORMAT`.
- `sourcePort`(나가는 칸), `targetPort`(들어오는 칸), `roundTrips`(왕복 한도, `Role`↔`Role`만, 1~100)는 선택이다.
- 연결의 성격은 나가는 끝의 종류로 정해진다. `Entry`에서 `Role`로 가는 연결은 문서 참조다. 그 밖의 연결은 `Role`↔`Role` 통신뿐이다.
- `Entry`로 들어가는 연결은 없다.
- 자기 자신으로 가는 연결은 없다. 같은 방향 연결은 하나뿐이다. `Role`↔`Role`은 방향과 상관없이 쌍마다 하나뿐이다.
- 역할 A와 B가 통신 연결로 이어져 있으면 서로를 열 수 있다. 역할은 자기 자신도 열 수 있다. 화살표 방향은 이 판정에 상관없다.
- 위 규칙을 어기면 `REFERENCE`, `roundTrips`가 잘못되면 `FORMAT`.

## 3. nodes: 노드부

`id: { 내용 }` 맵이다. 정의에 없는 id를 쓰면 `REFERENCE`. 내용이 하나도 없는 노드는 항목을 생략한다. 빈 필드(빈 문자열, 빈 목록, `false`)는 쓰지 않는다. 아래 표에 없는 필드나 정의부가 쓰는 `id`, `kind`, `docked`를 여기에 쓰면 `FORMAT`. 노드에는 `name`, `key` 필드가 없다(id가 그 이름).

| 필드 | 쓰는 노드 | 내용 |
|---|---|---|
| `description` | 모두 | 이 노드를 여는 쪽 문서에 실리는 설명. `{text, en}` |
| `picks` | `Command` | 이 노드가 읽을 `commands` 문서 id, 순서대로. 없는 id나 같은 id 두 번, 다른 노드에 쓰면 `REFERENCE` |
| `blocks` | 문서를 쓰는 노드 | 본문 블록 목록. 비우면 앱 기본 블록('블록') |
| `stack` | 모두 | 노드의 설정 항목 |
| `models` | `Model` | 붙은 역할에 체크한 모델 목록 |
| `peerRoundTrips` | `Role` | 같은 역할 좌석끼리의 왕복 한도, 1~100 |
| `notifyDone` | `Role` | `true`면 그 역할 좌석의 턴이 끝날 때 사용자에게 알림 |

스택 항목 `stack`: 항목마다 `{kind, value}`와, `Script` 항목이면 선택 `action`. 항목은 목록 안의 자리로 구별하고 id가 없다. 목록 순서가 문서에 실리는 순서다. 실제 예는 기본 파일 `default.ko.loom`을 본다.

| kind | value |
|---|---|
| `Thinking` | 생각할 때 쓰는 언어(`English` 등) |
| `MessageLang` | 다른 에이전트에게 쓰는 언어 |
| `MessageFormat` | `md`(기본), `inline` 등 전달 방식 |
| `Rule` | 규칙 한 줄 |
| `Script` | `scripts`의 스크립트 id. 동작 하나만 쓰면 `action`에 그 동작 id |

모델 목록 `models`: 항목마다 `key`와 선택 `when`.

- `key`는 모델 고르기 창의 맨 끝 칸이다: `에이전트/모델/강도`, 강도가 없는 모델은 `에이전트/모델`. 에이전트가 실제로 제공하는 모델 목록은 파일이 아니라 앱이 에이전트에게서 받는다.
- `when`은 그 모델을 언제 쓰면 좋은지에 대한 메모(`{text, en}`). 규칙이 아니라 추천이다. 이 역할을 열 수 있는 역할이 askuser로 사용자에게 모델을 물을 때 이 메모를 보고 추천을 고른다.
- 지금 어떤 에이전트도 제공하지 않는 키도 지우지 않는다. 편집기가 흐리게 표시할 뿐이다.
- `Model`이 아닌 노드에 `models`를 쓰거나, 키에 `/`가 없거나, 키에 공백이 있거나, 같은 키를 두 번 쓰면 `FORMAT`.

### `commands`: 명령 문서

`nodes` 다음 맨 위 목록이다. 항목마다 `id`, `description`, `blocks`만 쓴다. 종류는 늘 같아서 `kind`를 쓰면 `FORMAT`이고, `stack`·`picks` 같은 다른 필드도 `FORMAT`. id는 노드와 같은 이름공간을 쓴다. 문서 내용은 모든 `Command` 노드가 함께 쓰고, 각 노드는 `picks`로 읽을 문서만 고른다.

## 4. scripts: 스크립트

`Script` 노드는 사용자가 직접 만든 스크립트(xhana 명령을 거치지 않는 것)의 명세를 에이전트에게 넘기는 노드다. 앱이 주는 기본 안내 문서는 이런 스크립트를 모르므로, 쓰는 법은 이 명세로만 전달된다.

```yaml
scripts:
- actions:
  - id: "deploy-run"
    name: "배포"
    command: "run"
    notes: "배포 전에 테스트를 돌린다."
    flags: "--prod"
    args: "<버전>"
  reference: false
  id: "deploy"
  path: "/home/me/scripts/deploy.sh"
```

- `id`, `path`는 필수다. `path`는 에이전트가 스크립트를 부르는 디스크의 절대 경로다. 룸은 스크립트 내용을 담지 않는다: 룸 파일은 공유되므로 코드는 각자의 디스크에만 있다. 앱은 위 순서대로 쓰고, `reference`는 `false`여도 쓴다.
- `actions`는 동작 목록이다. 동작마다 `id`, `name`, `flags`, `args`를 쓰고(비면 `""`), `command`, `notes`는 선택이다. 에이전트는 `path command flags args`로 부르라는 안내를 받는다.
- `reference: true`면 실행하지 않고 읽기만 하는 참고 스크립트다. 이때는 `actions`를 쓰지 않는다.
- 스크립트와 동작에 위에 없는 필드(예: 스크립트 내용 `body`)는 읽을 때 버려지고 다시 쓰이지 않는다.
- 노드와의 관계: 스택의 `Script` 항목이 `value`로 스크립트 id를, 선택 `action`으로 동작 id 하나를 가리킨다. `Script` 노드는 이런 항목을 담아 호스트 위에 쌓이고, 그 항목들이 호스트 문서의 사용자 스크립트 목록(`scripts` 슬롯, "Available custom scripts")에 들어간다. `Role` 같은 노드가 자기 스택에 직접 둘 수도 있다.
- 없는 스크립트나 동작을 가리키면 `REFERENCE`.

## 좌표와 크기

- 좌표는 정의부 항목의 `x`, `y`다. 카드 왼쪽 위 꼭짓점의 화면 좌표(px). 정수면 정수로 쓴다(`320`). `y`는 키가 따옴표로 쓰인다(`"y"`).
- 둘은 같이 쓰거나 같이 뺀다. 하나만 있으면 `FORMAT`.
- 캔버스에 서 있는 노드만 쓴다. 쌓인 노드는 호스트 카드 아래에 그려지므로 좌표가 없다. 쌓인 노드에 좌표를 쓰면 `FORMAT`. 쌓인 노드에서 기억하는 것은 호스트와 순서(정의된 자리)뿐이다.
- 좌표가 없는 캔버스 노드는 편집기가 빈자리에 놓는다.
- 크기는 저장하지 않는다. 편집기가 계산한다.
  - 카드 너비는 `164`.
  - 카드 높이는 `68 + 22 × (스택의 Script·Rule 항목 수)`.
  - 쌓인 노드 한 줄은 높이 `34`, 들여쓰기 `10`.
- 간격: 편집기는 새 노드를 `(28, 20)`에서 시작해 가로 `240`, 세로 `150`씩 띄워 놓는다. 기본 파이프라인은 진입점을 `(160, 0)`, 두 역할을 `(0, 184)`와 `(320, 184)`에 둔다. 카드끼리 가로 `185` 이상 떨어뜨리면 겹치지 않는다.
- 연결 칸(`sourcePort`, `targetPort`)은 카드 둘레 12칸이다. `0~2` 위쪽(왼→오), `3~5` 오른쪽(위→아래), `6~8` 아래쪽(왼→오), `9~11` 왼쪽(위→아래). 각 변의 1/4, 1/2, 3/4 지점이다. 생략하면 편집기가 가까운 칸을 고른다.

## 노드 추가와 삭제

추가:

1. 캔버스에 서는 노드면 `definitions` 맨 위에 `id`, `kind`, `x`, `y`를 넣는다. 다른 노드 위에 쌓이면 그 호스트의 `stacked`에 `id`, `kind`를 넣는다(좌표 없음). 이미 정의된 `Docs`·`Script`를 또 쌓을 때는 id만 넣는다.
2. 필요한 내용을 `nodes`에 넣는다.
3. 다른 노드와 이어지면 `edges`에 연결을 넣는다.
4. 명령 문서는 노드가 아니다. `commands`에 항목을 넣고, 읽을 호스트에 쌓인 `Command` 노드의 `picks`에 그 id를 적는다.

삭제는 그 id가 나오는 곳을 모두 지운다: 정의(그리고 다른 호스트의 `stacked`에 id만 적힌 곳), `nodes`, 그 id가 `from`·`to`인 연결. 그 노드의 `stacked`에 정의된 노드도 함께 지우거나 다른 호스트로 옮긴다. 공유 노드의 정의를 지우고 다른 곳에 id로 남는다면, 처음 나오는 그 자리로 정의를 옮긴다. 명령 문서를 지우면 모든 `Command` 노드의 `picks`에서도 지운다.

## 좌석이 읽는 법

파일로 쓰이는 문서는 없다. 좌석은 `xhana read <id>`로 문서를 읽고, 문서는 모두 Markdown으로 구워진다. 문서인 종류는 `graph-rules.json`의 종류 표(`document`)가 정한다: `Entry`, `Role`, `Skill`, `Command` 문서, `Docs`. `Model`, `Script` 노드는 문서가 아니다.

한 역할의 좌석이 읽는 것은 그 역할을 참조하는 진입점, 그 역할, 그 둘에 쌓인 문서(`Command` 노드는 그 노드가 고른 명령 문서), 그 아래 쌓인 문서뿐이다. 그래서 id는 그대로 읽는 이름이자 문서 제목(`# <id>`)이 된다. 다른 이름으로 읽히게 하려면 id를 바꾸고, 그 id가 나오는 곳(`definitions`와 그 안의 `stacked`, `edges`, `nodes`의 키, `picks`)을 모두 같이 바꾼다.

## 블록

스킬빌더는 보통 블록을 건드리지 않는다. 문서 본문을 바꿔야 할 때만 쓴다.

```yaml
blocks:
- title:
    text: "역할"
    en: "Role"
  body:
    text: |
      요청을 수행한다.
- slot: "references"
  title:
    text: "사용 가능한 스킬"
    en: "Available skills"
- slot: "models"
- title:
    text: "검토 기준"
  note: "편집기에만 보이는 메모"
  body:
    text: "짧게 쓴다."
- body:
    text: "제목 없는 본문"
```

블록은 두 가지다. `slot`이 있으면 자동 블록, 없으면 텍스트 블록이다. `kind`, `id`, `heading`은 쓰지 않는다(쓰면 `FORMAT`).

- **텍스트 블록:** 선택 `title`, `body`(둘 다 `{text, en}`), `note`. 제목도 본문처럼 사용자가 쓰는 문구다. 정해진 제목 목록은 없고 겹쳐도 된다. 제목이 없으면 문서에 제목 줄 없이 본문만 들어간다.
- **자동 블록** `slot`: `roles`, `references`, `commands`, `scripts`, `communication`, `models`, `instructions` 중 하나. 내용은 앱이 그래프에서 채운다. `references`는 쌓인 스킬·참고 문서, `commands`는 쌓인 `Command` 노드가 고른 명령 문서, `scripts`는 붙은 사용자 스크립트다. 선택 `title`(`{text, en}`)이 없으면 슬롯의 기본 제목을 쓴다(`references` "References", `commands` "Available xhana CLI commands", `scripts` "Available custom scripts" 등). 선택 `description`은 채워 넣는 항목 앞에 쓰는 도입 문장(`{text, en}`)이고, 비면 앱 기본 문장을 쓴다. 슬롯 블록이 없는 노드에는 그 항목이 실리지 않는다.
- 한 노드에 같은 `slot`의 블록은 하나뿐이다(둘이면 `FORMAT`).
- `note`는 제목 옆에 보이는 편집기 메모다. 문서에는 들어가지 않는다.

## 문구: text와 en

설명, 블록 제목·본문, 자동 블록 설명, 모델 메모는 쓸 때 항상 `{text, en}` 맵이다. 노드 이름(id)은 영어 한 벌이라 맵이 아니다.

- `text`는 진실이다. 사용자가 쓴 언어 그대로 둔다. 항상 있어야 한다.
- `en`은 사용자가 원해서 만든 영어 번역이다. 있으면 생성 문서에 `text` 대신 `en`이 들어가고, 없거나 비면 `text`가 들어간다. 없어도 아무것도 막지 않는다.
- `text`가 비었는데 `en`이 있으면 `FORMAT`. 번역할 원문이 없는 번역은 없다.
- 맵 키는 `text`, `en` 둘뿐이다.
- 편집할 때는 `text`만 고친다. 고친 필드의 `en`은 낡았으므로 지운다(앱도 저장할 때 같은 일을 한다).
- `en`은 번역 단계에서만 채운다. 그때는 `en`만 쓰고 `text`는 건드리지 않는다.

## 값 쓰는 법

- 한 줄 문자열은 항상 큰따옴표로 감싼다: `name: "Deploy #now"`. 안에서는 JSON 이스케이프를 쓴다: `\"`, `\\`, `\t`.
- 여러 줄 문자열은 `|` 블록으로 쓴다. 키보다 두 칸 더 들여쓴다. 끝 줄바꿈이 없으면 `|-`, 줄바꿈이 둘 이상이면 `|+`.
- 숫자와 `true`/`false`는 따옴표 없이 쓴다.
- 키는 영문자로 시작하고 영문자·숫자·`_`·`-`만 있으면 따옴표 없이 쓴다. `y`, `on`, `yes`, `no`, `true` 같은 낱말은 따옴표로 감싼다.
- `#` 규칙:
  - 주석 줄은 쓸 수 없다.
  - 따옴표 없는 값의 맨 앞이나 공백·탭 바로 뒤에 `#`이 오면 읽기가 `COMMENT`와 줄 번호로 멈춘다. 이런 값은 큰따옴표로 감싼다.
  - 따옴표 안과 `|` 블록 안의 `#`은 그대로 글자다.
- 앱은 저장할 때 이 모양으로 다시 쓴다. 손으로 고친 파일도 앱이 다시 쓴 결과와 같은 모양이 되도록 쓴다.

## 오류 코드

| 코드 | 뜻 |
|---|---|
| `VERSION` | `version`이 지금 버전이 아니다 |
| `COMMENT` | 주석이나 따옴표 없는 값 속 `#` (줄 번호와 함께) |
| `FORMAT` | 모르는 키, 잘못된 종류·값, 키가 아닌 앱 제목, `en`만 있고 `text`가 빈 문구, 반만 쓴 좌표나 쌓인 노드의 좌표 |
| `ID` | id가 겹치거나 규칙에 어긋난다 |
| `REFERENCE` | 없는 노드를 가리키거나, 연결·쌓기 규칙을 어긴다 |
