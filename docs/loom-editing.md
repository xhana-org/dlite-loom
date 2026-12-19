# `.loom` 편집 규칙

스킬빌더 AI가 `.loom` 파일을 직접 고칠 때 따르는 규칙이다. 앱은 이 규칙을 벗어난 파일을 열지 않고 오류 코드를 낸다. 현재 파일 버전은 `8`이다.

## 파일 모양

`.loom`은 평문 YAML 한 장이다. 맨 위 키는 아래 순서로만 쓴다. 표에 없는 키가 있으면 `FORMAT`으로 거부된다.

| 키 | 필수 | 내용 |
|---|---|---|
| `version` | 예 | 파일 버전. 지금은 `8` |
| `serial` | 예 | 숫자 id의 최댓값. 숫자 id를 새로 만들면 이 값도 올린다 |
| `messageDirectory` | 아니오 | 파일로 주고받는 메시지를 쓸 폴더 |
| `definitions` | 예 | 정의부: 어떤 노드가 있고, 캔버스에 선 노드는 어디에 있는가 |
| `edges` | 아니오 | 연결부: 무엇이 무엇에 연결되고, 무엇이 무엇 위에 쌓였는가 |
| `nodes` | 아니오 | 노드부: 각 노드의 실제 내용 |
| `scripts` | 아니오 | 사용자가 만든 스크립트의 명세(프로젝트 공용, '4. scripts') |

짧은 예:

```yaml
version: 8
serial: 0
definitions:
- id: "lead"
  kind: "Role"
  name:
    text: "오케스트레이터"
    en: "Orchestrator"
  x: 0
  "y": 184
- id: "worker"
  kind: "Role"
  name:
    text: "워커"
  x: 320
  "y": 184
- id: "sharedskill"
  kind: "SharedSkill"
- id: "models"
  kind: "Model"
edges:
  links:
  - id: "lead-worker"
    from: "lead"
    to: "worker"
  stacked:
    lead:
    - sharedskill:
      - "request"
    worker:
    - sharedskill:
      - "request"
      - "respond"
    - "models"
nodes:
  lead:
    key: "orchestrator"
  worker:
    key: "worker"
  sharedskill:
    docs:
    - id: "request"
      name:
        text: "요청 보내기"
    - id: "respond"
      name:
        text: "응답하기"
  models:
    models:
    - key: "claude/opus/high"
      when:
        text: "긴 작업"
```

## id

- 노드, 연결, 스크립트, 스크립트 동작, 스택 항목의 id는 모두 한 이름공간을 쓴다. 파일 안에서 겹치면 `ID`.
- 영문자, 숫자, `-`만 쓴다. 1~128자.
- 새 노드는 역할이 드러나는 소문자 이름을 쓴다(`reviewer`, `review-skill`). 숫자만으로 된 id는 `serial` 이하여야 하므로, 숫자 id를 쓰면 `serial`을 그 수 이상으로 올린다.
- 블록 id는 한 노드 안에서만 겹치지 않으면 된다.
- id는 바꾸지 않는다. 바꿔야 하면 `definitions`, `edges`, `nodes`에 나오는 그 id를 모두 같이 바꾼다.

## 1. definitions: 정의부

노드 하나에 항목 하나. 항목에는 `id`, `kind`, 이름 `name`과, 캔버스에 선 노드라면 좌표 `x`, `y`를 둔다(아래 '좌표와 크기'). `name`은 비면 생략한다(위 예의 `models`처럼). 목록 순서가 편집기의 노드 순서이고, 앱은 `nodes`도 이 순서로 쓴다.

| kind | 뜻 | 서 있는 곳 |
|---|---|---|
| `Entry` | 진입점 문서(YAML) | 캔버스. 들어오는 연결 없음 |
| `Role` | 역할. 좌석 에이전트가 읽는 역할 문서 | 캔버스 |
| `Skill` | 스킬 문서 | `Entry`·`Role` 위에 쌓임 |
| `SharedSkill` | 여러 호스트가 함께 쓰는 스킬 문서들. 프로젝트에 하나 | `Entry`·`Role` 위, 여러 곳에 동시에 |
| `Model` | 그 역할이 쓰는 모델 목록 | `Role` 위에만, 역할마다 하나 |
| `Docs` | 프로젝트 성격에 맞는 참고 문서. 내용을 룸이 갖는다 | `Role`·`Skill` 위, 여러 곳에 동시에 |
| `Script` | 사용자가 만든 스크립트를 에이전트에게 알려 주는 노드('4. scripts') | `Entry`·`Role`·스킬·`Model` 위, 여러 곳에 동시에 |

오케스트레이터는 따로 있는 종류가 아니다. 이름과 설명이 그 역할을 오케스트레이터로 만들 뿐, 구조는 다른 `Role`과 같다.

## 2. edges: 연결부

### `links`: 연결

```yaml
- id: "lead-worker"
  from: "lead"
  to: "worker"
  sourcePort: 4
  targetPort: 10
  roundTrips: 3
```

- `sourcePort`(나가는 칸), `targetPort`(들어오는 칸), `roundTrips`(왕복 한도, `Role`↔`Role`만, 1~100)는 선택이다.

- 연결의 성격은 나가는 끝의 종류로 정해진다. `Entry`에서 `Role`로 가는 연결은 문서 참조다. 그 밖의 연결은 `Role`↔`Role` 통신뿐이다.
- `Entry`로 들어가는 연결은 없다. 쌓이는 종류(`Skill`, `SharedSkill`, `Model`, `Docs`, `Script`)는 연결의 어느 끝에도 오지 않는다. 이런 노드를 붙이려면 `stacked`에 쓴다.
- 자기 자신으로 가는 연결은 없다. 같은 방향 연결은 하나뿐이다. `Role`↔`Role`은 방향과 상관없이 쌍마다 하나뿐이다.
- 역할 A와 B가 통신 연결로 이어져 있으면 서로를 열 수 있다. 역할은 자기 자신도 열 수 있다. 화살표 방향은 이 판정에 상관없다.
- 위 규칙을 어기면 `REFERENCE`, `roundTrips`가 잘못되면 `FORMAT`.

### `stacked`: 쌓기

```yaml
worker:
- "ask"
- sharedskill:
  - "request"
  - "respond"
- "models"
```

- 호스트 id마다 목록 하나. 목록 순서가 카드가 쌓이는 순서이자 그 호스트 문서 `references`에 실리는 순서다. 호스트끼리의 순서는 의미가 없다.
- 쌓기는 여기에만 쓴다. 호스트 쪽(`nodes`)에 역방향 정의를 두지 않는다.
- 공용 스킬은 `sharedskill:` 칸 하나로 쓰고, 그 호스트가 읽을 문서 id를 순서대로 적는다. 하나 이상이어야 하고(비면 `REFERENCE`), 공용 스킬 노드 id를 그냥 쓰면 `FORMAT`.
- `SharedSkill`, `Docs`, `Script`는 여러 호스트에 쌓일 수 있다. 그때는 붙은 호스트마다 그 목록에 쓴다. 나머지 종류는 한 호스트에만 쌓인다.
- 모델 노드는 쌓기로만 역할에 붙는다. 모델로 가는 연결은 없다. 역할 A가 열 수 있는 역할 B마다 B의 모델 목록이 A의 문서에 들어간다.
- 호스트가 정의에 없으면 `REFERENCE`.

## 3. nodes: 노드부

`id: { 내용 }` 맵이다. 정의에 없는 id를 쓰면 `REFERENCE`. 내용이 하나도 없는 노드는 항목을 생략한다. 빈 필드(빈 문자열, 빈 목록, `false`)는 쓰지 않는다. 아래 표에 없는 필드나 정의부·연결부가 쓰는 `id`, `kind`, `name`, `docked`, `picks`를 여기에 쓰면 `FORMAT`.

| 필드 | 쓰는 노드 | 내용 |
|---|---|---|
| `key` | `Role` | 역할을 부르는 이름(영문). 비면 `name`의 bake 문구 |
| `description` | 모두 | 이 노드를 여는 쪽 문서에 실리는 설명. `{text, en}` |
| `format` | `Role`, `Skill` | `yaml` 또는 `txt`. 없으면 Markdown. 다른 노드에 쓰면 `FORMAT` |
| `docs` | `SharedSkill` | 공용 스킬 문서 목록. 항목마다 `id`, `name`, `description`, `blocks`. 다른 노드에 쓰면 `FORMAT` |
| `blocks` | 문서를 쓰는 노드 | 본문 블록 목록. 비우면 앱 기본 블록('블록') |
| `stack` | 모두 | 노드의 설정 항목 |
| `models` | `Model` | 붙은 역할에 체크한 모델 목록 |
| `peerRoundTrips` | `Role` | 같은 역할 좌석끼리의 왕복 한도, 1~100 |
| `notifyDone` | `Role` | `true`면 그 역할 좌석의 턴이 끝날 때 사용자에게 알림 |

스택 항목 `stack`: 항목마다 `{id, kind, value}`와, `Script` 항목이면 선택 `action`. 실제 예는 기본 파일 `default.ko.loom`을 본다.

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
  path: "scripts/deploy.sh"
```

- `id`, `path`는 필수다. `path`는 에이전트가 스크립트를 부르는 경로다. 앱은 위 순서대로 쓰고, `reference`는 `false`여도 쓴다.
- `actions`는 동작 목록이다. 동작마다 `id`, `name`, `flags`, `args`를 쓰고(비면 `""`), `command`, `notes`는 선택이다. 에이전트는 `path command flags args`로 부르라는 안내를 받는다.
- `reference: true`면 실행하지 않고 읽기만 하는 참고 스크립트다. 이때는 `actions`와 `body`를 쓰지 않는다.
- `body`가 있으면 게시할 때 그 내용이 `path` 파일로 함께 나간다.
- 노드와의 관계: 스택의 `Script` 항목이 `value`로 스크립트 id를, 선택 `action`으로 동작 id 하나를 가리킨다. `Script` 노드는 이런 항목을 담아 호스트 위에 쌓이고, 그 항목들이 호스트 문서의 안내(`instructions`)에 들어간다. `Role` 같은 노드가 자기 스택에 직접 둘 수도 있다.
- 없는 스크립트나 동작을 가리키면 `REFERENCE`.

## 좌표와 크기

- 좌표는 정의부 항목의 `x`, `y`다. 카드 왼쪽 위 꼭짓점의 화면 좌표(px). 정수면 정수로 쓴다(`320`). `y`는 키가 따옴표로 쓰인다(`"y"`).
- 둘은 같이 쓰거나 같이 뺀다. 하나만 있으면 `FORMAT`.
- 캔버스에 서 있는 노드만 쓴다. 쌓인 노드는 호스트 카드 아래에 그려지므로 좌표가 없다. 쌓인 노드에 좌표를 쓰면 `FORMAT`. 쌓인 노드에서 기억하는 것은 호스트와 순서(`edges.stacked`)뿐이다.
- 좌표가 없는 캔버스 노드는 편집기가 빈자리에 놓는다.
- 크기는 저장하지 않는다. 편집기가 계산한다.
  - 카드 너비는 `164`.
  - 카드 높이는 `68 + 22 × (스택의 Script·Rule 항목 수)`.
  - 쌓인 노드 한 줄은 높이 `34`, 들여쓰기 `10`.
- 간격: 편집기는 새 노드를 `(28, 20)`에서 시작해 가로 `240`, 세로 `150`씩 띄워 놓는다. 기본 파이프라인은 진입점을 `(160, 0)`, 두 역할을 `(0, 184)`와 `(320, 184)`에 둔다. 카드끼리 가로 `185` 이상 떨어뜨리면 겹치지 않는다.
- 연결 칸(`sourcePort`, `targetPort`)은 카드 둘레 12칸이다. `0~2` 위쪽(왼→오), `3~5` 오른쪽(위→아래), `6~8` 아래쪽(왼→오), `9~11` 왼쪽(위→아래). 각 변의 1/4, 1/2, 3/4 지점이다. 생략하면 편집기가 가까운 칸을 고른다.

## 노드 추가와 삭제

추가:

1. `definitions`에 `id`, `kind`와 필요하면 `name`을 넣는다. 캔버스에 서는 노드면 `x`, `y`도 넣는다.
2. 필요한 내용을 `nodes`에 넣는다.
3. 다른 노드와 이어지면 `edges.links`에 연결을 넣는다.
4. 다른 노드 위에 쌓이면 `edges.stacked`의 그 호스트 목록에 id를 넣는다. 이때 좌표는 넣지 않는다.
5. 공용 스킬 문서는 노드가 아니다. `sharedskill`의 `docs`에 항목을 넣고, 읽을 호스트의 `sharedskill:` 칸에 그 id를 적는다.

삭제는 그 id가 나오는 곳을 모두 지운다: `definitions`, `nodes`, 그 id가 `from`·`to`인 연결, 쌓기 목록의 그 id와 그 id를 키로 한 목록. 그 노드 위에 쌓여 있던 노드가 다른 곳에 쌓이지 않았다면 그것도 함께 지우거나 다른 호스트로 옮긴다. 공용 스킬 문서를 지우면 `sharedskill:` 칸에서도 지우고, 칸이 비면 칸을 지운다.

## 발행 위치

노드는 경로를 갖지 않는다. 어디에 쓰이는지는 `graph-rules.json`의 종류 표(`file`, `stacked`)가 id, 역할 키, 쌓인 호스트에서 정한다.

| kind | 쓰이는 곳 |
|---|---|
| `Entry` | `SKILLs.yaml` |
| `Role` | `roles/<역할 키>.<형식>` |
| `Skill` | 쌓인 호스트마다 `<호스트 역할 키>-skills/<id>.<형식>`(진입점이면 `entry-skills`), 아무 데도 안 쌓이면 `skills/<id>.<형식>` |
| `SharedSkill` 문서 | 그 문서를 고른 호스트마다 `<호스트 역할 키>-skills/<id>.md`. 아무도 안 고른 문서는 쓰지 않는다 |
| `Docs` | `docs/<id>.md` 한 번 |
| `Model`, `Script` 노드 | 파일 없음 |

그래서 id는 그대로 파일 이름이 된다. 파일 이름을 바꾸려면 id를 바꾼다.

## 블록

스킬빌더는 보통 블록을 건드리지 않는다. 문서 본문을 바꿔야 할 때만 쓴다.

```yaml
blocks:
- kind: "text"
  id: "role"
  heading: "role"
  body:
    text: |
      요청을 수행한다.
- kind: "auto"
  id: "models"
  slot: "models"
  heading: "models"
- kind: "text"
  id: "note-1"
  heading: "검토 기준"
  custom: true
  body:
    text: "짧게 쓴다."
```

- `heading`은 앱 제목 키(`rules`, `role`, `roles`, `references`, `skills`, `communication`, `models`, `instructions`, `report`, `taskSpec`, `commands`) 중 하나다. 다른 말을 제목으로 쓰려면 `custom: true`를 둔다. 아니면 `FORMAT`.
- `auto` 블록의 `slot`은 `roles`, `references`, `communication`, `models`, `instructions` 중 하나다. 내용은 앱이 그래프에서 채운다.
- `text` 블록의 선택 `note`는 제목 옆에 보이는 편집기 메모다. 문서에는 들어가지 않는다.
- `auto` 블록의 선택 `description`은 채워 넣는 항목 앞에 쓰는 도입 문장이다. `{text, en}`이고, 비면 앱 기본 문장을 쓴다.

## 문구: text와 en

이름, 설명, 블록 본문, auto 블록 설명은 쓸 때 항상 `{text, en}` 맵이다.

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
