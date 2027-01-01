# Command 노드와 시스템 빌더: 앱 명세는 앱이 갖고, 사용자는 고르기만 한다

작업 계획 문서다. 2027-01-01 대화에서 합의했고 코드는 아직 바꾸지 않았다. "결정"은 사용자와 합의한 것이고, "구현"은 코드를 보며 다시 확인할 초안이다.

## 목적

업데이트에 강건하게 만든다. 앱 배포 뒤 `xhana` 명령과 빌더 문서는 업데이트 때 앱 쪽에서 바뀐다. 사용자가 지금 버전으로 프리셋을 만들었어도 업데이트 뒤 앱과 엇갈리지 않아야 한다.

판단 기준은 "그 사실의 주인이 누구인가"다.
- 앱 명세(CLI 문법, 플러그인 manifest, 프리셋 형식, 빌더 문서)는 앱이 갖는다. 사용자 프리셋에는 복사하지 않고 참조만 한다.
- 사용자 정책(어떤 역할이 무엇을 아는지, 규칙, 말투)은 사용자 사본이다.
- 앱 버전이 곧 문서 버전이다. 문서 버전을 따로 관리하지 않는다.

## 결정

### Command 노드

- 명령 문서(설명, 사용법, 블록)는 앱만 가진다. 사용자는 덮어쓸 수도, 복사할 수도 없다. 앱에 없는 명령은 실행할 수 없으므로 사용자 정의 명령도 없다.
- Command 노드는 명령 id와 `inline`만 고른다.
- `inline`: 새 노드의 기본값은 꺼짐이다. 기본 프리셋은 지금 켜져 있는 대로, 지금과 같은 형식으로 둔다.
- 업데이트로 추가된 명령은 id를 나열한 목록에 자동으로 들어가지 않는다. 사용자가 어떤 역할을 쓸지 앱은 모른다.
- 업데이트로 명령이 빠지면 목록에서 조용히 빠진다.
- `all = true`는 익스텐션 빌더를 위해 특별히 둔 것이다. 하드코딩으로 따라갈 수 없는 업데이트된 모든 명령을 덮는다. 사용자용 기본 기능이 아니며 에디터에 `all` UI는 없다. toml을 직접 고치면 쓸 수는 있다.
- 에디터에서 명령 문서는 읽기 전용으로만 본다. 블록 뷰는 없다.
- 역할별 명령 사용 설명은 이미 스킬과 역할 문서에 있다. 건드리지 않는다.

### 시스템 빌더

- 빌더 역할, 거기 붙은 스킬 문서 두 벌(`skill-authoring`, `plugin-authoring`), 빌더의 `all = true` 명령 목록을 시스템으로 옮긴다.
- 시스템 빌더는 사용자 그래프와 완전히 별도인 얇은 계층이다. 어떤 사용자 그래프에도 노드로 있지 않고, 노드를 추가하지도 않는다.
- 사용자가 고를 수 있는 역할 목록에는 프리셋과 상관없이 항상 표시된다.
- entry는 공용이므로 시스템 빌더와 조건 없이 항상 연결된다.
- 다른 역할(예: orchestrator)은 역할 속성의 옵션으로 가상 연결을 열지 정한다. 연결은 통신 계층처럼 bake 문서에 그대로 들어간다.

### 작업 경계와 방식

- 문구는 한국어 그대로, 한 글자도 바꾸지 않고 옮긴다. 다국어는 이번 범위가 아니다. 명령 문구는 지금 `commands.toml`에 모두 있다.
- 예외: 바뀐 구조와 맞지 않게 된 설명(덮어쓰기, 커스텀 명령 언급)만 고친다. 아래 "문서" 절의 항목들이다.
- 처음부터 이 구조였던 것처럼 만든다. 코드, 주석, 문서에 "A였다가 B로 바뀜" 같은 서술을 남기지 않는다. 배선이 곳곳에 퍼져 있으니 빠짐없이 걷어낸다.

## 지금 구조 (바꾸기 전)

- 명세: `modules/skill_bake/system_context/default_preset.ko/commands.toml`. `SHIPPED_COMMANDS`로 바이너리에 들어간다 (`src/system_preset.rs`). 이 파일은 사용자 프리셋에 복사되는 섬 노드 `commands`이기도 하다 (`pipeline.loom`의 `[nodes.commands]`, `lib.rs` 출시 목록).
- 역할별 목록 노드 `roles/*.commands.toml`: `[[commands]] id, inline, description, settings, blocks`.
  - 읽을 때: `fill_commands`가 비어 있는 필드를 앱 문구로 채운다. `all = true` 목록에는 모든 명령을 합쳐 넣는다.
  - 저장할 때: `drop_told`가 앱 문구와 같은 필드를 지운다.
- 빌더: 사용자 프리셋의 `roles.builder` 노드. 스택은 `roles.builder.commands`(`all = true`), `skills.plugin-authoring`, `skills.skill-authoring`이다. `pipeline.loom`에 `entry → roles.builder`, `orchestrator → roles.builder` 연결이 있다.
- 선례: security review는 `embedded/security-review.toml`에 있는 독립 시스템 역할 `roles.system_security-review`다 (`system_preset.rs`). `system_` 접두사로 참조된다.

## 구현 (초안, 코드로 다시 확인)

### 명령 명세와 목록

- 명세 파일을 `modules/skill_bake/embedded/commands.toml`로 옮긴다. 모양은 `[[commands]] id, description, blocks`이다. `kind` 줄과 `inline` 줄은 뺀다. 기본 프리셋의 `inline` 값은 각 역할 목록에 이미 있다. 본문 문구는 한 글자도 바꾸지 않는다.
- `model.rs`: 목록 항목은 `{ id, inline }`만 갖는다. `Doc`에서 `inline` 필드를 없앤다. bake할 때 앱 카탈로그로 문구를 채운다. 카탈로그에 없는 id는 조용히 빠진다.
- `all = true`는 bake할 때 카탈로그 전체(카탈로그 순서)로 해석한다. 파일에는 펼치지 않는다.
- `system_preset.rs`: `told_commands`, `drop_told`, `listed_commands`, `fill_commands`의 문구 병합을 없앤다.
- `files.rs`: `Command`는 `{ id, inline }`만 갖는다. `open_node`에서 `told` 인자와 채우기를 없앤다. 모듈 주석의 `commands.toml` 예시를 고친다.
- `project_file.rs`: 명령 목록은 id 형식만 검사한다.
- `slots.rs`, `english.rs`, `serve.rs`: 명령 문구 덮어쓰기와 채우기 경로를 걷어내고 카탈로그를 참조한다. `untranslated`에서 `Kind::CommandDoc`을 뺀다 (명령은 앱의 말이다).
- `lib.rs`: 출시 목록에서 `"commands.toml"`을 지운다.
- `pipeline.loom`: `[nodes.commands]`와 그 position을 지운다.
- `embedded/block-templates.json`: `"CommandDoc"` 항목을 없앤다. 사용자가 명령 문서를 만들 일이 없다.
- 테스트 (`src/tests.rs`, `tests/graph-cases.json`):
  - 없어질 것: 덮어쓰기 테스트, 목록 문구 단언, 파일 왕복 테스트의 명령 description/blocks 부분.
  - 남길 것: inline 순서, 목록 분리, `all`, 없는 id는 건너뜀.
- `app/host`: `SHIPPED_COMMANDS` 경로와 관련 테스트를 맞춘다.

### 시스템 빌더

- `roles.builder`, `roles.builder.commands`, `skills.plugin-authoring`, `skills.skill-authoring`을 `system_context/default_preset.ko`에서 `embedded/`로 옮긴다. security review와 같은 방식이다 (`system_` 접두사). 문구는 그대로 옮긴다.
- 기본 프리셋 `pipeline.loom`에서 빌더 노드, 스택, 연결, position을 지운다.
- entry가 시스템 빌더와 항상 연결되는 것을 bake에 넣는다.
- 역할 속성에 빌더 가상 연결 옵션을 둔다. bake할 때 통신 계층과 같은 경로로 문서에 들어간다. 기본 프리셋에서는 orchestrator만 켠다 (지금 연결과 같다).
- 역할을 고르는 곳(워커 생성 등)에 시스템 빌더를 항상 표시한다.
- 위치와 이름은 코드를 보고 정한다: 옵션 필드 이름, 통신 계층 bake 코드, 역할 목록을 만드는 곳.

### UI (`ui/`)

- `services/bake.ts`: `Doc.inline`을 없앤다. 명령 목록 항목은 `{ inline?: boolean }`이다.
- `state/graph.ts`: CommandDoc 위치는 node 없이 id만 갖는다 (PluginDoc과 같은 모양). `named()`에서 명령 분기를 없앤다.
- `state/workspaceStore.ts`: 명령 문서 추가·삭제(`taken`, `addDoc`, `removeDoc`, `pageOf`의 inactive 분기)와 `all` 토글(`allCommands`)을 없앤다. `add("Command")`로 만든 새 목록은 앱의 모든 명령을 `inline` 꺼짐으로 고른 상태로 시작한다. 체크는 목록에 `{}`를 넣거나 지운다.
- `state/originals.ts`: 명령 찾기를 없앤다.
- `inspector/CommandDocs.tsx`: 휴지통 버튼, `+ 문서` 버튼, `all` UI를 없앤다.
- `document/Document.tsx`: Editor의 `inactive` 관련을 없앤다. 명령 문서는 `CommandPage`에서 읽기 전용으로 띄운다 (PluginPage와 같은 방식, 블록 뷰 없음). "명령 문서를 추가하세요" fallback을 없앤다.
- `blockTemplates`의 `defaultBlocksFor("CommandDoc")` 사용처를 정리한다.
- 역할 속성 패널에 빌더 가상 연결 옵션을 둔다.

### 문서

- `skills/skill-authoring.toml` 110행 부근: "description·blocks를 적으면 해당 항목만 덮어씀"을 지우고, 명령 목록은 id와 inline만 고른다고 쓴다. 20행과 27행의 목록 설명도 맞춘다.
- `extension` 명령의 "스킬·프리셋" 블록: `Command` 설명("역할별 내장·커스텀 `xhana` 명령")에서 "커스텀"을 지운다.
- `docs/`, `docs_temp/`에서 `commands.toml`, 명령 덮어쓰기, 프리셋 안의 빌더를 언급한 곳을 grep해서 정리한다.

## 작업 시 주의

- 기존 변경은 stage되어 있다. 이번 작업은 unstaged changes에 쌓는다.
- 호스트 빌드에는 cmake가 필요하다: `export PATH="$HOME/.local/bin:$PATH"`.
