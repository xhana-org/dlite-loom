# DliteLoom 기능 명세

> 현재 코드 기준. 명령 이름·인자·권한은 `app/host/src/commands.rs`(`run`)와 `app/host/src/lib.rs`(`access`)가 출처이며, 구조·규칙은 `architecture.md`가 다룬다.

---

## 1. 진입점

| 실행 형태 | 진입점 | 하는 일 |
| --- | --- | --- |
| 데스크톱 앱 | `app/src/lib.rs` (Tauri) | `loom_host::start`로 호스트 기동, 창·트레이, 네이티브 IPC |
| 창 없는 개발 러너 | `app/host/examples/serve.rs` (`cargo run -p loom_host --features dev --example serve`) | 같은 호스트를 창 없이 기동하고 데스크톱 시크릿 출력. `LOOM_DATA`(데이터 폴더), `LOOM_PORT`, `LOOM_STUN` |
| 호스트 | `app/host/src/lib.rs` `start(config)` | 코어 조립(터미널·에이전트 세션·git·사용량·원격·푸시), 루프백 HTTP/WS 서버(`127.0.0.1:47831`, 충돌 시 +9까지) |
| 명령 처리 | `app/host/src/commands.rs` `run(core, caller, name, args)` | 아래 §3의 모든 명령. 권한은 `access(name)`이 먼저 검사 |
| 프론트엔드 | `ui/shell/MainShell.tsx` | 사이드바 탭 종류에 따라 `AgentSession`(에이전트) 또는 `Session`(터미널) 마운트 |
| 원격 기기 | 같은 UI(PWA) | Private Connect(WebSocket) 또는 Easy Connect(WebRTC)로 같은 명령 표면 사용 |

## 2. 호출 방식

* **명령:** `services/host.ts` `call(name, args)` → `{"t":"call","id","name","args"}` → `{"t":"reply","id","ok"|"err"}`. 데스크톱·원격 모두 같은 경로.
* **이벤트:** `listen(name, fn)` ← `{"t":"event","name","data"}`. 호출자 권한 범위 안에서만 전달.
* **권한:** `Public`(미인증) ⊂ `View` ⊂ `Manage` ⊂ `Local`(데스크톱만). 표에 없는 명령은 `UNKNOWN`.
* **오류:** 문자열 코드(`ARGS`, `DENIED`, `UNKNOWN`, `BUSY`, 명령별 코드) 또는 구조화된 값(`{"refused": "…"}` 등). 화면 문구는 UI가 코드로 고른다.

## 3. 명령

### 3.1 에이전트 세션 (ACP) — `ui/services/agents.ts`

| 명령 | 권한 | 인자 → 결과 | 설명 |
| --- | --- | --- | --- |
| `agent_registry` | View | — → `{agents, troubles, sign_ins, needs, options, rules, last_used}` | 시작 가능한 에이전트(계약 `Provider` 그대로: `key·name·custom·install·updates·updated·on·mode·installed·login·accounts`, `on`은 `acp.json`에 있고 끄지 않았는지, `mode`는 세션을 여는 모드(에이전트가 스스로 여는 모드면 null), `updated`는 앱에서 설치 명령을 끝까지 돌린 때(Unix 밀리초), `accounts`는 계정 번호들(자기 것 0이 맨 앞), `login`은 계정에 로그인하는 명령(계정을 여럿 못 받으면 null), `installed`는 해당 호스트 기준), 마지막으로 물었을 때 세션을 열지 못한 에이전트별 까닭 `troubles`(`signed_out`·`failed`)과 그 에이전트들이 내놓은 로그인 방법 `sign_ins` `[{id, name, description}]`, 설치 안 된 에이전트별로 먼저 깔 프로그램 `needs` `{name, line, page}`, 앱이 xhana 규칙을 넣을 수 있는 에이전트별 `rules` `{present, file, rule}`, 에이전트별 마지막 설정 옵션(직접 입력 값 포함. effort는 옵션이 아니라 모델마다 `efforts`로: 에이전트가 그 모델일 때 알린 것, 없으면 `[]`, 아직 모르면 생략), 사용자가 마지막으로 쓴 것 `last_used` `{models: [model_keys의 답과 같은 모양, 최신 먼저], role}`(`role`은 마지막으로 시작한 역할, 단독 세션은 `standalone`, 시작한 적 없으면 null) |
| `model_keys` | View | `{keys}` → `[{key, agent?, model?, effort?, offered}]` | 모델 키를 `xhana create`과 같은 규칙으로 나눈 결과(앱이 모르는 에이전트거나 모델이 비면 나눈 값 없음)와, 그 에이전트가 마지막으로 알린 목록에 모델이 있고 그 모델이 그 강도를 받는지(아직 알리지 않았으면 있음). 모델 창·모델 노드·새 대화가 키를 직접 나누지 않고 이걸 읽는다 |
| `model_pick` | View | `{keys}` → `model_keys`의 답 하나 또는 null | `keys`를 모델 노드에 가진 역할(비면 노드 없는 역할)의 모델 질문이 어느 모델에서 시작할지: `keys` 중 가장 최근에 쓴 것, 없으면 `keys`의 첫 모델, `keys`가 비면 가장 최근에 쓴 것. 앱이 모르는 에이전트의 키는 뺀다 |
| `account_add` | Manage | `{agent}` → 계정 키 | 계정을 여럿 받는 에이전트(Claude·Codex)의 계정을 하나 더: 앱 데이터 `accounts/<agent>-<n>` 폴더. 아니면 `NO_ACCOUNT`. 로그인은 `terminal_start {account}`에서 `login` 명령으로 |
| `account_remove` | Manage | `{account}` → registry | 계정과 그 폴더(로그인·에이전트 세션 기록 포함)를 지움. 에이전트 자기 계정은 `NO_ACCOUNT`, 새 세션의 계정(`agents.account`)이면 `DEFAULT`, 열린 세션이든 저장된 세션이든 쓰고 있으면 `IN_USE`. 화면은 두 번 눌러야 지운다 |
| `agent_switch_account` | Manage | `{tab, account}` → — | 그 탭 세션이 같은 에이전트의 계정 `account`(번호, 0은 자기 것)로 이어짐: 그 계정의 새 에이전트 세션, 대화 기록과 설정은 그대로, 새 세션의 첫 요청 앞에 마지막 턴들(설정 `agents.handoffTurns`, 기본 5, 합쳐 8000줄 안의 온전한 턴만)(입력·답·생각 전체, 도구는 접힌 한 줄(제목·상태)만, 파일 변경은 diff로 전체, 고정 머리말 `head::HANDOFF`(다른 세션에서 하던 일이고 보통 사용량 한도로 멈췄다, 맥락을 따라가고 모자라면 프로젝트 성격을 파악해 끝까지 완수하라) 다음 `Last N of M turns:`. 화면에는 머리말도 붙여 넣은 기록도 안 나오고 대화 기록 자체가 그대로 보인다, 그 요청이 답을 받을 때까지), 한도로 멈췄던 세션이면 `Continue where you left off.`로 이어 감. 턴 사이에만(턴이 도는 중이면 `RUNNING`, 화면 드롭다운도 잠김). 마지막 턴 하나가 8000줄을 넘으면 `TOO_LONG`(아무것도 안 바뀜). 없는 계정 `NO_ACCOUNT` |
| `agent_catalog` | View | — → `{icons, listed}` | ACP 레지스트리에서 남긴 것: 에이전트 키별 아이콘 SVG와, 레지스트리의 에이전트(더했든 아니든) `listed` `[{key, name, page, here, need}]`. `here`는 그 프로그램이 이 컴퓨터의 PATH에 있는지, `page`는 앱이 받아 오지 못하는 것(바이너리 전용)의 공식 페이지(npx·uvx로 띄우는 것은 null), `need`는 먼저 깔 프로그램 `{name, line, page}`(Node.js·uv, 있으면 null). 기본 지원하는 것과 이 시스템용이 없는 것은 빠진다. 바뀌면 `agent-catalog-changed` |
| `agent_catalog_refresh` | Manage | — | PATH를 다시 읽고, ACP 레지스트리를 다시 받아 목록·아이콘·더한 것의 실행 명령(버전)을 고친다. npx로 띄우는 것은 깔렸을 때의 프로그램 이름을 npm에서 함께 읽는다. 받지 못하면 `registry`. 첫 실행에는 앱이 한 번 스스로 받는다 |
| `agent_add` | Manage | `{listed}` 또는 `{line}` → 키 | 에이전트를 `acp.json`에 더해 쓴다: 레지스트리 id로(빈 항목), 또는 목록에 없는 것을 실행 명령 한 줄로(키와 이름은 프로그램 이름, 공백으로 나누고 큰따옴표로 묶는다). 이미 있으면 `choice`, 목록에 없으면 `unknown`, 명령의 프로그램이 PATH에 없으면 `program`. 저장 후 즉시 반영 |
| `agent_sign_in` | Manage | `{agent, way}` → null 또는 `{command, env}` | 에이전트가 ACP로 내놓은 로그인 방법 `way`(`sign_ins`의 id)로 로그인. 에이전트가 스스로 하는 것은 `authenticate`를 부르고(보통 데스크톱의 브라우저가 열린다) 끝날 때까지 기다린다(5분, 넘으면 `sign_in`). 터미널에서 하는 것은 그 셸이 읽는 명령 한 줄과 환경 변수를 돌려주고, 화면이 `terminal_start {env}`로 연 탭에서 친다. 그런 방법이 없으면 `no_sign_in`. 로그인 명령(`login`)이 있는 에이전트는 화면이 이것 대신 그 명령을 친다 |
| `agent_remove` | Manage | `{agent}` | 사용자가 더한 프로바이더를 `acp.json`에서 지운다. 앱이 기본 지원하는 것은 `choice`. 돌던 세션은 에이전트가 끝날 때까지 그대로 |
| `agent_set` | Manage | `{agent, enabled?, mode?}` → registry | `acp.json`의 켬·끔과 세션을 여는 모드. 끄면 `enabled: false`만 적혀 고쳐 둔 실행 설정이 남는다. 모르는 에이전트는 `choice`, 파일이 밖에서 바뀌었거나 잘못돼 있으면 `RELOAD`·`FORMAT`·`READ` |
| `agent_installed` | Manage | `{agent}` → registry | 설치·업데이트 명령이 끝까지 돌았다: 그때를 적는다. 셸이 실패를 알렸거나 끝나기 전에 탭이 닫혔으면 부르지 않는다 |
| `agent_try_model` | Manage | `{agent, model, directory?}` → 모델 | 직접 친 모델이나 effort를 아직 모르는 모델을 그 에이전트에 그대로 물어본다(물어보기용 세션을 열어 모델 옵션에 넣어 봄, 40초). 받아 주면 에이전트가 지금 쓴다고 답한 모델을 돌려주고, 목록에 없던 것이면 저장해 목록에 넣는다(그 모델에서의 effort 등 옵션도 함께). 거절하면 에이전트가 말한 이유로 실패하고 아무것도 남기지 않는다 |
| `agent_forget_choice` | Manage | `{agent, id, value}` → registry | 직접 입력해 저장된 모델 빼기. 그 모델로 도는 세션이 있어도 목록에 되돌아오지 않는다 |
| `agent_allow_xhana` | Manage | `{agent}` → registry | 사용자가 허용했을 때 에이전트 규칙 파일에 `xhana` 규칙 넣기. 규칙 파일이 없는 에이전트 `agent`, 일반 JSON이 아님 `FORMAT`, 못 씀 `WRITE` |
| `agent_start` | Manage | `{tab, agent, directory, settings:[{option, value}], seat:{preset, role, group}\|null}` → — | 탭에 새 세션. `directory`가 없거나 잘못되면 홈. `option`은 옵션 id 또는 종류(`model`·`thought_level`), 세션이 열린 직후 첫 프롬프트 전에 적용. `seat`(역할을 고른 경우)은 32개 영단어 중 그룹(루트 에이전트 탭)에서 사용하지 않는 주소를 무작위로 배정받는다(없으면 `FULL`) |
| `agent_resume` | Manage | `{tab}` → bool | 재시작 후 저장된 세션 복원·종료된 에이전트 재연결. 외부 세션 재개 실패 시 `new_session` 표시 턴을 남기고 새 세션 |
| `agent_prompt` | Manage | `{tab, prompt:{text, files}}` → — | 텍스트 + 파일 경로(리소스 링크). 진행 중이면 세션 큐에 대기 |
| `agent_cancel` | Manage | `{tab}` → — | 진행 중 턴 취소(대기 중 권한 요청은 거절) |
| `agent_permission` | Manage | `{tab, request, choice}` → — | 권한 요청에 선택지 id로 응답, `null`은 거절 |
| `agent_answer` | Manage | `{tab, question, answers}` → `{sent}` | 좌석이 `xhana askuser`로 남긴 질문지에 단계마다 답 하나씩(`null`은 답하지 않기). 답은 그 좌석에 편지로 간다(§7). 없는 질문 `NO_QUESTION`, 단계 수와 다르거나 빈 답 `ARGS`, 되살릴 수 없으면 `ENDED`. 보내지 못하면 질문지는 제자리에 남는다 |
| `agent_set_config` | Manage | `{tab, id, value}` → — | 실행 중 세션 옵션 변경(`id`는 옵션 id 또는 종류). 거절 시 `{"refused": 에이전트 메시지}` |
| `agent_follow` · `agent_unfollow` | View | `{tab}` → null | 이 연결에서 탭의 상세 변경 알림 등록·해제. 최대 32개, 초과 시 `SIZE`. 세션을 실행하지 않음 |
| `agent_chat` | View | `{tab, cursor, window?}` → `{history, seq, tail, patch?, status}` \| null | 커서 이후 확정 턴, 바뀐 경우 진행 중 턴·세션 상태. `null`은 세션 없음 |
| `agent_attach` | Manage | `{directory, name, data(base64)}` → path | 첨부를 프로젝트 `.dliteloom/attachments`에 저장 |
| `agent_link` | Manage | `{tab, target}` → 미리보기 \| null | 그 세션 대화에 나온 링크·경로만: 웹은 브라우저, 파일은 소스 미리보기(최대 2 MiB) |
| `agent_refresh_options` | Manage | `{agent?, directory?}` → registry | 세션을 열지 않고 에이전트 옵션(모델 등)을 다시 읽는다. `agent`가 없으면 설치된 모든 에이전트. `directory`가 없거나 잘못되면 홈. 끝나면 `agent-registry-changed` |
| `agent_schedule_retry` | Manage | `{tab, at_s}` → — | `at_s`(Unix 초)에 세션을 깨워 `Continue where you left off.` 한 줄로 다음 턴을 연다(사용량 한도 해제 뒤 이어 하기). 한 번도 일한 적 없으면 `NO_PROMPT` |

* **세션 상태(`status`):** `agent·directory·state(starting|idle|running|awaiting_permission|cancelling|ended)·error·capabilities·resumed·title·options·commands·permissions·role·address·queued·unsent·questions·workers·metrics`. `workers`는 그룹 루트에만: 답을 기다리는 워커 좌석 `{tab, role, address, permissions, questions}`(주소 순). `queued`·`unsent.prompts`는 `{text, origin?}`(`origin`: `request`·`response` + 보낸 주소, `answer` + 질문 id, 사용자 입력은 생략). `questions`는 답을 기다리는 질문지 `{id, title?, steps}`. 단계는 종류(`kind`)별: `choice` `{question, direction?, suggestions?:[{label, detail?}]}`, `model` `{question, direction?, role, pick?, checked?:[{key, when?}]}`.
* **대화 항목:** `user`·`message`·`thought`·`content`·`tool`·`plan`·`new_session`·`end`(멈춘 이유·토큰·소요 시간). ACP 데이터를 그대로 옮긴다.
* **내장 어댑터** (`integrations/acp_runtime/src/adapters.rs`): `antigravity` = `agy acp`, `claude` = `claude-agent-acp`, `codex` = `codex-acp`, `pi` = `pi-acp`, `dsh` = `dsh --profile acp`, 그리고 스스로 ACP를 말하는 `opencode`·`kiro`·`vibe`·`goose`·`muse`·`cursor`·`poolside`·`minimax`·`junie`·`cortex`·`duo`. 이 표에는 ACP 레지스트리로 안 되는 것만 둔다: 앱이 따로 해 주는 것(사용량·계정·규칙)이 있거나, 자기 설치 프로그램으로 깔거나, 함께 깔 프로그램이 있거나, 레지스트리에 없는 것. 나머지는 모두 레지스트리에서 연결한다(`KEYS`는 레지스트리 id와 다른 키를 쓰는 것들: `grok`·`kimi`·`copilot`·`qwen`·`codebuddy`·`droid`). 표의 `registry`는 아이콘을 가져올 ACP 레지스트리 id(레지스트리에 없는 `dsh`는 이름 첫 글자로 보인다). `install`은 만든 곳이 문서에 적은 설치 명령 한 줄(OS마다 다르면 표에 둘 다, 추가한 프로바이더는 null)이고, Claude·Codex·Pi는 CLI(`claude`·`codex`·`pi`)가 PATH에 이미 있으면 어댑터만, 없으면 CLI까지 함께 깐다. 설정의 에이전트 탭에서 "설치"나 "업데이트"를 누를 때만 뒤에 연 새 터미널 탭에서 치고, 명령이 끝나면 `agent_refresh_options`로 다시 확인하고, 찾았으면 켠다. 업데이트도 같은 명령이고, 다시 쳐도 새 버전이 되지 않는 프로바이더(표의 `updates`가 false: 스스로 업데이트하는 Antigravity, Windows의 Vibe)와 추가한 프로바이더에는 "업데이트"가 없다(추가한 것은 npx·uvx가 받아서 띄우고, 목록 새로고침이 버전을 올린다). 돌던 세션은 다시 열 때 새 버전으로 뜬다. PATH는 설치가 끝날 때와 목록을 새로고침할 때 다시 읽으므로, 새 폴더에 깔린 것도 앱을 다시 켜지 않고 찾는다.

### 3.2 터미널 — `ui/services/terminal.ts`

| 명령 | 권한 | 인자 → 결과 | 설명 |
| --- | --- | --- | --- |
| `terminal_start` | Manage | `{tab, shell?, cols, rows, directory, account?, env?}` → — | 탭의 셸을 폴더에서 시작(이미 실행 중이면 그대로). `shell`은 그 탭만의 셸 이름이나 경로(`""`이면 이 컴퓨터가 고른 셸), 없으면 설정 `terminal.shell`. 그런 셸이 없으면 `shell`. `account`면 그 계정 에이전트 CLI로 로그인되는 환경으로(에이전트 자기 계정은 셸 그대로, 없는 계정 `NO_ACCOUNT`). `env`는 셸의 환경 변수에 더할 `[이름, 값]`들(터미널 로그인). 세션 최대 64 |
| `terminal_frame` | View | `{tab, revision, wait?}` → `{revision, prefix, frame}` \| null | 리더가 가진 리비전 이후의 화면. 앞쪽 같은 행은 `prefix`만큼 생략(줄 번호 `frame.first + i`로 맞춘 행), 그대로면 `null`. `wait`이면 그대로인 화면은 다음 셸 출력(16ms 모아서)까지 최대 20초 기다렸다 답하고, 셸이 없으면 `closed`. `frame.command_line`은 프롬프트에 입력된 줄 `{text, cursor}`, 프롬프트가 아니거나 알 수 없으면 `null` |
| `terminal_rest` | View | `{tab, revision}` → bool | 화면이 그대로면 `true`, 다음 셸 출력에 `terminal-wake` 1회. 숨은 탭이 새 출력을 LED로 알리는 데 쓴다 |
| `terminal_input` | Manage | `{tab, input}` → — | `Text`·`Paste`·`Submit`·`Edit`(셸 커서 이동·지우기·넣기를 한 번에)·`Key`·`Click`·`Wheel`·`Resize`. 다른 기기가 5초 내 입력 중이면 `held` |
| `terminal_link` | Manage | `{tab, target}` → 미리보기 \| null | 현재 화면에 링크로 보이는 대상만 열기 |
| `command_history` | Manage | — → `[revision, [명령어]]` | 터미널 프롬프트에서 실행한 명령어, 오래된 순 |
| `save_command_history` | Manage | `{commands, revision}` → revision | 리비전이 다르면 거절. 정규화 후 저장, 성공 시 `command-history-changed` |

* **프레임:** `first`(세션 줄 번호), `shell_prompt`(OSC 133 프롬프트 표시 중), `command_failed`(마지막 명령이 실패로 끝났다고 셸이 알림, OSC 133;D), `mouse_start`, `rows[{runs[{text,width,fg,bg,style,link}], wrap}]`, `cursor`, `ended`.

### 3.3 워크스페이스·폴더 — `ui/services/workspaces.ts`

| 명령 | 권한 | 인자 → 결과 | 설명 |
| --- | --- | --- | --- |
| `workspace_layout` | View | — → `[revision, layout]` | 사이드바 배치. 탭 `kind: agent`(기본) \| `terminal`, 워커는 에이전트 탭 아래에만 |
| `save_workspace_layout` | Manage | `{layout, revision, removed, delete}` → revision | 닫을 탭과 하위 워커의 ID를 `removed`에 담는다. 닫기는 셸·로컬 세션·좌석별 플러그인 데이터를 정리한다. 없어진 워크스페이스의 플러그인 데이터도 지운다. `delete`가 참이면 먼저 ACP 세션 삭제를 확인한다. 리비전 불일치나 정리 실패 시 새 배치를 게시하지 않는다. 성공 시 `workspaces-changed` |
| `bookmarks` | View | — → `[revision, {web, local}]` | 미리보기 북마크(항목: `title`·`address`) |
| `save_bookmarks` | Manage | `{bookmarks, revision}` → revision | 리비전이 다르면 거절. 정규화 후 저장, 성공 시 `bookmarks-changed` |
| `host_folders` | Manage | `{path, offset}` → 폴더 페이지 | 원격 기기용 PC 폴더 탐색(하위 최대 100개) |
| `fs_write` | Manage | `{path, revision, text}` → 새 revision | 편집한 텍스트 파일 쓰기(UTF-8, 최대 2 MiB). `revision`은 `file_preview`나 앞선 쓰기가 준 값이고, 파일이 그사이 달라졌으면 `CHANGED`로 거절. 줄바꿈 방식과 BOM은 파일의 것을 유지 |
| `fs_edit_lines` | Manage | `{path, line, old, new}` → — | `line`(1부터)에서 시작하는 줄들이 아직 `old`(`\n` 구분)일 때만 `new`로 바꿔 씀, 아니면 `CHANGED`. 줄바꿈 방식과 BOM은 파일의 것을 유지 |
| `fs_rename` | Manage | `{path, new_name}` → 새 경로 | 같은 폴더 안에서 이름 바꾸기. 잘못된 이름 `PATH`, 이미 있으면 `EXISTS` |
| `fs_delete` | Manage | `{path}` → — | 파일 또는 폴더(하위 포함) 삭제. 루트는 불가(`PATH`) |
| `fs_paste` | Manage | `{source, dest_dir, cut}` → 새 경로 | 붙여넣기(복사, `cut`이면 이동). 같은 이름이 있으면 `이름 (2)`처럼 비어 있는 이름으로, 폴더를 자기 안으로는 `CYCLE` |
| `file_preview` | Manage | `{path, base}` → 미리보기 | 폴더 탭·주소창·북마크에서 고른 경로 읽기. 대화·터미널 언급 여부를 묻지 않음(링크는 `agent_link`·`terminal_link`가 언급된 대상만). 상대 경로는 `base` 기준, `base`가 없으면 절대 경로만. 웹 주소는 거절 |
| `code_definition` · `code_references` · `code_implementations` | Manage | `{root?, name?, path?, line?, column?, limit?}` → `{root, name, total, other, hits: [{file, line, column, end, kind, tier, first, lines}]}` | `root`(없으면 `path`가 든 저장소: 가장 가까운 `.git` 폴더, 없으면 그 폴더, `file`은 그 기준) 폴더 코드에서 정의·참조·구현 찾기. `path`와 `line`(0부터)이 있으면 인덱스가 그 자리에 가진 이름(`column` 없으면 그 줄의 정의 → 구현 → 참조 순 첫 이름, 있으면 그 열이나 바로 앞 열에 선 이름만. 가까운 이름으로 옮기지 않는다), 아니면 `name`(`path`가 있으면 그 파일 기준 순위, import로 이어지지 않은 후보는 그 파일의 언어 계열(`language.toml`의 `family`)만. 계열 안에 없으면 전부). `tier`는 정의 `local`·`file`·`imported`·`folder`·`workspace`(`local`·`file`이 있으면 그것만, 없으면 `imported`가 먼저고 나머지도 남긴다), 참조·구현 `importer`·`file`·`other`. 이 명령들은 참조를 빼지 않으므로 `other`(뺀 참조 수)는 0. `end`는 정의·구현이면 선언 전체(`@definition.*`·`@reference.implementation`이 감싼 노드)의 마지막 줄, 참조면 `line`. `lines`는 `first`줄부터: 정의·구현은 6줄 이하면 선언 전체, 더 길면 첫 4줄, 참조는 앞뒤 한 줄씩. `limit` 기본 50, 최대 500. 처음 묻는 폴더는 인덱싱이 끝나야 답한다. 폴더가 아니면 `NO_FOLDER`, 파일이 없으면 `NO_FILE`, 자리에 이름이 없으면 `NO_SYMBOL`, 어댑터가 읽지 못하는 파일의 자리면 `UNSUPPORTED` |
| `syntax_spans` | View | `{asks: [{lang, text, from?, to?}]}` → 물음마다 줄별 `[시작, 끝, 종류, …]` 또는 null | 구문 강조. 한 화면이 같이 칠할 것을 한 번에 묻는다(최대 32개, 넘으면 `SIZE`). `lang`은 경로나 언어 이름(별칭·파일명·확장자로 어댑터를 찾음). 파싱은 처음부터, 돌려주는 것은 `from..to`줄(없으면 전부). 오프셋은 UTF-16, 종류는 `SYNTAX_KINDS`의 자리. 모르는 언어와 2 MiB 초과는 null |

### 3.4 Git — `ui/services/git.ts`

`git_overview {folder?}`·`git_files {root, layer}`·`git_patch {root, layer, file}`(View), `git_open {folder}`·`git_set_base {root, base}`·`git_switch {root, branch}`·`git_create_branch {root, branch, start}`·`git_stage {root, paths}`·`git_unstage {root, paths}`(paths 없음 = 전체)·`git_commit {root, message}`·`git_fetch {root, auto}`(로그인 창 없이 원격 추적 브랜치만 갱신, 60초 제한. `auto`는 Git 화면이 보인다는 신호일 뿐, 할지는 git 모듈이 `git.*` 설정과 저장소별 마지막 fetch 시각으로 정함)·`git_remove_worktree {root, folder}`(Manage). 층(커밋·스테이징·작업 트리) 단위 변경 파일과 hunk, 기준·브랜치 관리, 스테이지·커밋. 개요의 `incoming`은 현재 브랜치의 upstream에만 있는 커밋(마지막 fetch 기준, 최신 20개)으로 그래프가 HEAD 옆 갈래에 그린다. 개요의 `worktrees`(연결된 worktree `{folder, branch}`, 메인·보이는 것 제외)는 헤더의 작업 트리 시트에 나오고, 지우기는 git이 변경·미추적 파일이 있는 worktree를 거절한다(강제 없음).

### 3.5 스킬 굽기 — `ui/services/bake.ts`

`templates`(기본 블록과 슬롯의 제목·도입 문장)·`graph_rules`·`default_preset`(설정 `language`의 앱 기본 파이프라인)·`shipped_commands`(앱의 명령 명세 한 벌, id → 글. 새 커맨드 노드가 여기서 시작)·`preset_plugins`(에이전트용 사용법이 있는 플러그인: 이름, 설명, `ready`·`review`·`broken`, 화면이 있는지 `has_view`)·`presets`(View, `{default, presets: [{key, name, workspaces}], own}`: 프리셋마다 이름과 그것을 따르는 워크스페이스, 못 읽는 파일은 `name: null`)·`apply_preset {key, workspace}`(Manage, `workspace`가 `null`이면 전체 기본, `key`가 `null`이면 지정 해제, 없는 프리셋 `MISSING`, 바뀌면 `workspaces-changed`)·`bake {project, id}`(`{text, slots, issues, read?}`, `read`는 좌석이 그 노드를 읽는 명령 `xhana read <id>`이며 어느 역할도 안 읽으면 없음)·`chat_roles {key}`(저장된 그 프리셋의 배선의 `seats`: 진입점에 이어진 역할의 키와 이름, 그 역할의 모델 노드에 있는 모델 키.저장하면 바로 반영된다)·`default_message_directory`·`load_preset {key}`(View, `[버전, 데이터]`: 저장본, 없으면 기본본), `save_preset {revision, key, preset}`(바뀐 파일에 바로 저장)·`create_preset {key, preset}`(Manage, 성공 시 `presets-changed`). Role 노드의 `notifyDone`(인스펙터 "작업 완료 알림", 기본 끔)은 관계표 `notify`로 구워진다. `save_preset`은 `[버전, 영문 없는 노드 id 목록]`을 반환하고, 검사를 통과하지 못하면 쓰지 않고 `INVALID`로 거부하며, 스키마 검증에 걸리면 `{code, at}`(걸린 노드·스크립트·연결)으로 거부한다. 저장한 것은 사용자가 에이전트에게 말할 때(`agent_prompt`·`agent_answer`·`agent_start`) 좌석에 제공된다: 좌석이 `xhana read`로 읽는 문서와 관계표(`Wiring`: 역할별 통신 상대, 워커 쌍 왕복 한도, 체크한 모델 키와 메모, 새 대화가 앉을 수 있는 역할 `seats`, 파일 메시지 폴더). 디스크에 쓰는 문서는 없다. 그때 다르게 구워지는 문서는 그것을 읽는 역할의 좌석(진입 안내를 받은 좌석)에게 다음 요청 맨 앞 한 줄로 알린다(`<id>, … changed.`).

### 3.6 사용량·설정

| 명령 | 권한 | 설명 |
| --- | --- | --- |
| `quota_snapshot` · `quota_refresh {account}` · `quota_refresh_all` | View · Manage · Manage | 설치됐고 켜진 에이전트(꺼졌어도 세션이 열려 있으면 포함) 중 마지막 연결에서 ACP `quota` 지원을 알렸거나 `agent_quota`가 읽을 줄 아는 것의 계정별 잔여 사용량 창 조회·재조회·전체 재조회. 읽어 보니 쿼터가 없는 계정(API 키 로그인 등)은 빠진다. 보고마다 `account`(키). `quota_refresh`는 어느 계정이든 |
| `settings` · `save_settings {changes}` | View · Manage | 사용자 설정 조회·변경(`settings-changed`). 키: `language`(기본 파이프라인 파일을 고르고 플러그인 보안 검토 요청의 응답 언어로 전달, `ko`·`en`), `appearance.*`, `chat.historyLines`, `usage.showUsed`, `terminal.rows·fontSize·lineHeight`, `agents.xhanaRule`(에이전트별, 바꿀 에이전트만 `{agent: 낱말}`로 전송, xhana 규칙 제안에 `declined`), `agents.account`(에이전트별, 새 세션의 계정 번호), `agents.relay`(릴레이 켬/끔, 기본 끔), `agents.relayTarget`(에이전트별, 새 세션이 사용량 한도에 걸리면 넘어갈 곳: 어느 에이전트든 계정 키, 고른 모델이 있으면 그 뒤에 `codex:1/gpt-5/high`, 빈 값은 끔. 설정 창에선 모델 선택창 아래 칸의 계정 드롭다운으로 고름), `agents.relaySession`(릴레이로 이어 가는 곳: `same` 같은 창, `new` 새 창, 기본 `same`), `agents.handoffTurns`(넘겨줄 마지막 턴 수, 1~100, 기본 5). |

### 3.7 원격 접근·푸시

* **페어링(Public):** `pair_claim {code, name, key}`, `pair_collect`.
* **데스크톱 전용(Local):** `remote_status`·`remote_check`(원격 접근 창을 열 때: 켜져 있으면 지금 Tailscale이 서빙하는 것을 읽기만 함. 사라졌으면 `GONE`, 읽기만 실패하면 주소 유지)·`remote_enable`·`remote_disable`·`remote_code`·`remote_requests`·`remote_approve {request, scope}`·`remote_deny {request}`·`remote_devices`·`remote_set_scope {device, scope}`·`remote_revoke {device}`·`remote_easy_enable`·`remote_easy_disable`·`remote_easy_link`.
* **등록 기기 자신(View):** `remote_device`(데스크톱이 아는 이 기기: 이름·처음 연결·마지막 접속), `remote_leave`(이 기기 등록 해제, 끊기면 등록 화면으로). 등록된 기기를 보는 곳은 설정 창 하나다: "연결된 기기"(데스크톱: 기기마다 들어온 길 아이콘(Private Connect·Fast Connect, 마지막 로그인 기준), 이름·처음 연결·마지막 접속 날짜, 권한, 해제)·"이 기기"(기기: 이름과 연결 해제)가 이 둘과 `remote_devices`·`remote_set_scope`·`remote_revoke`를 쓴다. 원격 접근 창은 켜기·QR·코드·등록 승인만.
* **앱 업데이트(Manage):** `app_update`(데스크톱이 최신 릴리스, `{version}`이 있으면 그 버전의 릴리스를 받아 자기 앱을 바꾸고 다시 시작한다. 받은 뒤에 답하고, 실패는 `NETWORK`·`NONE`·`DOWNLOAD`·`UNSUPPORTED`·`VERSION` 코드). `app_latest`(View)는 최신 배포 버전을 답한다.
* **알림(View, 본인 기기):** 구독은 `notice_key`(구독할 때만, 처음이면 VAPID 키를 만듦)·`notice_subscribed {endpoint}`(키를 건드리지 않음)·`notice_subscribe`·`notice_unsubscribe`·`notice_test`. `notice_pending`·`notice_schedule {kind, at_s}`·`notice_cancel {id}`: 시각을 기다리는 알림 목록 `[{id, kind, grade, at_s, text?}]`(사용량 창의 "초기화 알림 받기", 한도에 걸린 채팅의 "리셋 알림 받기"는 `quota_reset`의 `asked`를 걸고 끈다). 사용자가 요청한 것은 그 시각에 한 번, 토글과 방해 금지 시간에 상관없이 가며 재시작해도 남는다(앱이 꺼진 동안 지난 시각은 버림). 시각은 앞으로 8일 안만(`NOTICE_TIME`). 자동 알림은 세션 사실로 백엔드가 올린다: `Limited` → 해제 시각에 한도 리셋, `TurnDone` → 작업 완료(`notifyDone` 역할만, 좌석 없는 세션은 항상), `WaitingOnUser` → 응답 대기. 각각 `notifications.quotaReset`·`taskComplete`·`waitingOnUser` 토글과 방해 금지 시간을 따르고, 페이로드는 코드(`quota_reset`·`task_complete`·`waiting`)뿐이다. 에이전트 알림(`xhana notify`)은 글을 싣고, 방해 금지 시간에는 `notifications.agentIgnoresQuiet`가 켜졌을 때만 간다.

### 3.8 에이전트 간 통신 — `xhana` (Agent)

에이전트가 자기 셸에서 실행하는 `xhana`가 부르는 명령이다. 명령 이름·인자는 `loom_contract::XHANA` 표, 거절 문구는 `core/contract/brief-and-refusals.toml`(빌드 때 `XHANA_ERRORS`로 구워짐) 하나가 정하고, CLI와 호스트가 같은 표를 쓴다. 답은 그 일을 맡은 모듈(agent_session, quota)이 에이전트가 읽을 텍스트로 내고 CLI는 그대로 찍는다. 거절은 호스트와 세션이 코드만 내고, 문구로 바꾸는 곳은 CLI의 `refusal` 하나다. CLI가 가진 글은 실패 문구뿐이다: 사용법·도움말은 없고, 모르는 명령은 받은 낱말을 넣어 `NO_COMMAND`, 명령이 없거나 인자를 못 읽으면 어느 쪽이 거절했든 `ARGS`(`xhana read`로 역할이 쓸 수 있는 문서를 보라는 한 줄), 호스트에 없는 명령(`UNKNOWN`)은 `OUTDATED`로 읽는다. 호출자는 그 세션의 에이전트로 증명된 `agent` 주체뿐이다(§7).

| CLI | 명령 | 인자 → 결과 | 설명 |
| --- | --- | --- | --- |
| `xhana read ID...` | `agent_read` | `{ids}` → 텍스트 | 내 역할이 쓰는 스킬·문서: id 하나 이상(없으면 `ARGS`). 진입 안내에 역할 문서가 포함된다. 역할 문서는 인라인 명령의 설명과 사용법을 먼저 싣고, 추가로 읽을 명령은 `xhana read <id>`와 설명으로 묶는다. 그 문서들을 순서대로 빈 줄 하나 사이에 두고 이어서(UTF-8 일반 텍스트). 역할에 안 붙은 id가 하나라도 있으면 아무것도 내지 않고 그 id를 담아 `UNKNOWN_ID`, 통과본이 없으면 `UNAVAILABLE`. 무엇을 읽게 할지·검사·언어 대체는 앱이 하고 응답에는 문서만 나간다. 참고 문서(`docs.<id>`)는 끝에 노드의 `path`가 붙는다 |
| `xhana peers` | `agent_peers` | — → 텍스트(`address:`·`role:` 줄, `peers:` 아래 동료마다 `- address: …, role: …, model: …, account: …, branch: …, state: …, queued: N, context: …` 한 줄, 없는 값은 뺌. `account`는 에이전트 자기 계정이 아닐 때만. 릴레이는 표시하지 않는다: 좌석은 주소로 그대로 그 좌석) | 내 좌석과, 같은 그룹에서 관계표상 대화할 수 있는 좌석. `state`는 쉬는 좌석이면 마지막 답 이후 분(`idle 6 min`, 60분부터 `idle 60+ min`: 프롬프트 캐시가 식었는지 판단용). 에이전트 프로세스를 내려둔 좌석은 `dormant (idle 6 min)`이고 메시지를 받으면 깨어난다. 앱을 다시 켠 뒤 아직 열지 않은 좌석도 저장된 기록에서 읽어 이렇게 보여 주며 에이전트를 띄우지 않는다. `ended`는 에이전트가 비정상 종료했거나 저장된 세션이 없을 때다. `model`은 좌석의 에이전트/모델/강도, `branch`는 좌석 폴더의 브랜치, `context`는 ACP가 알린 컨텍스트 사용률(`62%`, 70%부터 `over 73%`). 왕복 한도의 남은 횟수는 보여 주지 않음(루프 방지용일 뿐) |
| `xhana request <주소> [--wait <초>] [--file P]… [본문\|-]` | `agent_request` | `{to, wait?, text, files}` → `queued: N` 텍스트, 플러그인이면 `sent`, `--wait`면 응답 본문 | 상대 큐에 요청을 넣는다. 받는 쪽에는 `[xhana request] Reply to: <주소>` 머리말 한 줄. `--wait`는 그 시간까지 응답을 기다려 바로 출력하고(머리말의 주소에 표가 붙는다), 넘으면 `TIMEOUT`이며 늦은 응답은 새 메시지로 온다. `plugins.<이름>`은 그 문서를 읽는 좌석만(`NOT_PLACED`), 받을 스크립트가 없으면 `PLUGIN_OFF`, 스크립트가 실패하면 `SCRIPT`. 스크립트는 주소 없이 부르며 소유 세션이 받는다(`NO_OWNER`, 너무 잦으면 `TOO_MANY`) |
| `xhana receive` | `agent_receive` | → `{replyTo, text, files}` | 플러그인의 스크립트만. 다음 편지가 올 때까지 기다린다. `replyTo`가 `null`이면 응답이다 |
| `xhana respond <주소> …` | `agent_respond` | 위와 같음 | 응답을 넣는다(`[xhana response] From: <주소>`) |
| `xhana peek <주소> [-n N]` | `agent_peek` | `{of, lines}` → 텍스트 | 상태 한 줄(`peers`와 같은 상태·대기 수·50% 이상이면 `context`) + 대화 마지막 N줄(기본 10, 최대 100). 입력은 `> [user]`·`> [request from …]`, 도구는 제목·상태, 생각·도구 내용은 제외(인계와 같은 렌더러, 부분 표만 다름) |
| `xhana create <역할> --model 에이전트/모델[/강도] [--branch B]` | `agent_create_seat` | `{role, model, branch?}` → 주소 텍스트 | 그룹 루트 아래 워커 탭을 추가하고(`workspaces-changed`) 그 역할 좌석으로 세션 시작. 모델 키는 필수이며 시스템이 대신 고르지 않음. 키의 첫 칸은 앱이 아는 에이전트, 마지막 칸은 그 에이전트가 강도로 알리는 값(강도 목록을 알리지 않은 에이전트면 그대로 강도)일 때만 강도, 아니면 나머지 전체가 모델. 에이전트를 모르거나 모델이 비면 `ARGS`. `--branch`면 그 브랜치의 worktree에서 일한다: 이미 체크아웃된 worktree가 있으면 그 폴더, 없으면 저장소 옆 `<저장소>.worktrees/<브랜치>`(`/`는 `-`)에 만들고, 브랜치가 없으면 HEAD에서 새로. 워크스페이스에 폴더가 없으면 `NO_REPO`, git을 못 돌리면 `NO_GIT`, git이 거절하면 `GIT`(git 원문). 좌석을 닫아도 worktree는 남고, 지우기는 Git 화면에서 사용자만. 병합은 하지 않음 |
| `xhana compact <주소>` | `agent_compact` | `{address}` → `queued: N` 텍스트 | 그룹 루트만(`ROOT_ONLY`). 대상 에이전트가 광고한 `compact` 명령일 때만(`UNSUPPORTED`) `/compact`를 머리말·프레임 없이 큐에 넣는다(출처 `command`). 지원 여부는 세션에 저장되어 `dormant` 좌석도 깨워서 압축한다 |
| `xhana resume <주소> [--in 분]` | `agent_resume_seat` | `{address, minutes?}` → 남은 시간 텍스트(`59 min`) | 그룹 루트만. 사용량 한도가 풀리는 시각 또는 N분 뒤(최대 7일)에 대상을 깨운다. 풀리는 시각은 사용량을 한 번 새로 읽어 소진된 창(5시간·주간) 중 가장 늦은 해제 시각, 그게 없을 때만 에이전트가 오류에 실은 `resets_at`(둘 다 없으면 `NO_RESET`)(`schedule_retry`): 멈춘 프롬프트는 이미 대화에 있으므로 다시 보내지 않고 `Continue where you left off.` 한 줄(출처 `resume`)만 넣는다. 한 번도 일한 적 없으면 `NO_TASK` |
| `xhana relay <주소> <계정>[/<모델>[/<effort>]] [--turn N]` | `agent_relay_seat` | `{address, target, turns?}` → 준 대상 그대로(`codex:1/gpt-5`, 기다리면 `… at its limit`, 끄면 `off`) | 이 컴퓨터에서 릴레이(`agents.relay`)가 꺼져 있으면 무엇보다 먼저 `RELAY_OFF`. 그룹 루트만(`ROOT_ONLY`). 좌석이 한도에 걸리면 넘어갈 계정(`xhana quota` 줄 맨 앞의 키, 다른 프로바이더 계정도)과 거기서 돌릴 모델(선택)을 정한다. 좌석의 주소·역할·그룹은 그대로. 다른 프로바이더면 준 모델, 안 줬으면 그 좌석 역할의 모델 노드에서 그 프로바이더의 첫 모델, 둘 다 없으면 넘기지 않고 `NO_MODEL`. 같은 프로바이더에 모델을 안 줬으면 지금 모델 그대로: 한도로 멈추는 순간 그 계정의 새 에이전트 세션으로 넘어가 마지막 N턴(없으면 넘어갈 때의 설정 `agents.handoffTurns`, 기본 5, 0이면 `ARGS`, 상한 없이 합쳐 `HANDOFF_LINES`(8000)줄 안에 드는 최신 턴만 온전히. 최신 턴 하나가 8000줄을 넘으면 넘기지 않음: 이미 멈춘 좌석이면 `TOO_LONG`, 한도에서 넘어갈 때면 넘어가지 않고 멈춰 루트에 알림(그 거절 문구를 붙여))을 받아 이어 간다(넘어간 계정이 곧 대상이라 거기서 또 걸리면 멈추고 루트에 알림. 대상 계정도 한도면 넘어가지 않고 `EXHAUSTED`). 이미 한도로 멈춰 있으면 바로 넘어간다. `off`는 끔(설정의 릴레이 대상도 안 씀). 안 정한 좌석은 설정 `agents.relayTarget`을 따른다. 이 컴퓨터에 없는 계정이면 `NO_ACCOUNT`, 정한 뒤 그 계정이 지워졌으면 한도에서 넘어가지 않고 멈춰 루트 알림에 `NO_ACCOUNT` 문구를 붙인다. 기본 프리셋의 `commands.relay`는 어느 역할에도 붙지 않은 문서로 들어 있어, 붙이기 전엔 아무 좌석도 못 읽는다. 좌석이 스스로 자기 계정을 바꾸는 명령은 없다 |
| `xhana askuser [--question Q [--suggest A …] [--why W]] [--model ROLE] …` | `agent_ask_user` | `{steps:[{question, suggest?, why?} 또는 {model}]}` → 질문지 id 텍스트 | 사용자에게 질문지를 남긴다(답을 기다리지 않음). `--question`과 `--model`마다 단계 하나이고(CLI의 `ArgForm::Group`) 합쳐 1~8개. `--question` 뒤의 `--suggest`(다음 플래그까지의 값 목록, 8개까지, 첫 후보가 추천)와 `--why`는 그 질문의 것. `--model`은 역할 경로만 받고(다른 플래그를 붙이면 `ARGS`), 연결되지 않은 역할이면 `UNWIRED`. 저장 모양은 `{kind: "choice", question, why?, options?}` 또는 `{kind: "model", role, models?}`(`models`는 그 역할의 모델 노드). 앱은 `choice`면 첫 후보에서 시작하고 직접 쓰기를, `model`이면 역할의 모델을 강조색으로, 최근 모델을 그 뒤에 보이고 `model_pick`의 답에서 시작하며 직접 선택(전체 모델 창)을 둔다. `model`의 답은 모델 키 하나. 좌석 세션만(`NO_SEAT`), 답을 기다리는 질문지가 4개면 `BUSY`. id는 `q1`부터 세션마다 증가 |
| `xhana close <주소>` | `agent_close_seat` | `{address}` → `closed` | 그룹의 좌석을 닫고 탭 제거. 루트(`ROOT`)·자기 자신(`SELF`) 불가 |
| `xhana delete <주소>` | `agent_delete_seat` | `{address}` → `deleted` | `close`와 같고, 에이전트 쪽 세션이 있으면 ACP `session/delete` 성공 후 닫는다 |
| `xhana code def\|ref\|impl <이름\|경로:줄[:열]> [문맥 파일] [-n N] [--all]` · `xhana code outline <파일> [-n N]` | `agent_code` | `{query, target, context?, limit?, all?, root}` → 텍스트 | `root`는 `xhana`를 실행한 폴더(명령 표의 `Cwd`, CLI가 판단 없이 넘김). 인덱스는 그 폴더나 위에서 가장 가까운 `.git`을 가진 폴더(없으면 그 폴더)로 하나만 두고, 입력의 상대 경로는 실행한 폴더 기준, 출력 경로는 인덱스 루트 기준. 정의·참조·구현은 `code_definition` 등과 같다. 경로가 그 폴더에 있는 파일이면 자리(1부터), 아니면 이름. 입출력의 줄·열은 1부터. 기본 20개, 최대 100. `ref`는 `--all`이 없으면 `importer`·`file` 참조가 있을 때 `other`를, 없으면 다른 언어 계열을 빼고(계열 안에 참조가 없으면 빼지 않는다) 마지막 줄에 그 수를 쓴다. `-n`은 개수만 자른다. 첫 줄 `def Store (3)`(잘렸으면 `20 of 57`, 마지막 줄 `... (+37 more, pass -n)`, 뺀 참조가 있으면 `... (+3 other, pass --all)`, 둘 다면 `... (+37 more, pass -n; +3 other, pass --all)`), 자리마다 `파일:줄:열 종류 순위`(정의·구현이 여러 줄이면 `파일:시작-끝`)와 그 줄들(`>`가 이름의 줄): 정의·구현은 6줄 이하면 선언 전체, 7줄 이상이면 첫 4줄(나머지는 범위로 열어 본다), 참조는 앞뒤 한 줄씩. 없으면 `def Store: none`, 자리에 이름이 없으면 `…: no name there`(그 줄에 인덱스의 이름이 있으면 다음 줄 `hint: names on line 47: css, lineText`), 파일이 없으면 `…: no such file`, 어댑터가 읽지 못하는 파일의 자리면 `…: unsupported (…)`(심볼이 없다는 `none`과 다르다). `outline`은 `target`이 파일: 그 파일의 정의·구현(인덱스, 무시 파일에 빠진 파일은 어댑터가 바로 읽음)을 (줄, 열) 순으로, 앞의 것의 줄 범위 안에 엄격히 들면 두 칸씩 들여 써서 `시작-끝 종류 첫 줄`(한 줄이면 `줄 종류 첫 줄`, 첫 줄은 다듬어 200자까지). 첫 줄 `outline <파일> (N)`(잘렸으면 `100 of 230`과 마지막 줄 `... (+130 more, pass -n)`), 없으면 `outline <파일>: none`. 기본 100개, 최대 500 |
| `xhana quota` | `agent_quota` | — → 텍스트 | 켠 에이전트의(꺼졌어도 세션이 열려 있으면 포함) 읽은 적 있는 계정마다 한 줄, 맨 앞이 계정 키, 상태바와 같은 5시간·주간 창(`claude: five_hour 40% (resets in 3h 20m), seven_day 12% (resets in 2d 3h)`, 다른 계정은 `claude:1: …`), 읽기 실패면 `codex: EXPIRED`. 2분 넘은 답만 다시 읽고(요청할 때만 읽는 에이전트는 마지막 답), 상태바의 30초 제한·자동 조회 설정과 무관 |
| `xhana notify [--in N] <메시지>` | `agent_notify` | `{text, minutes?}` → 텍스트(`Notification sent to the user's devices.`, 미루면 `… in N min.`) | 사용자 기기로 알림. 글은 한 줄로 접어 300자 이내(`NOTICE_TEXT`), `--in`은 0~10080분(`NOTICE_TIME`), 전체 분당 6개(`NOTICE_BUSY`), 기다리는 알림 64개까지(`NOTICE_FULL`). 기본 프리셋은 `orchestrator` 역할에 `commands.notify`를 붙인다 |
| `xhana place-plugin <플러그인> <자리> [--scope session\|workspace\|all] [--role <역할>\|all]` | `agent_place_plugin` | `{plugin, place, scope?, role?}` → `이름: placed at 자리 in 범위, for 역할`, 새 플러그인이거나 `plugin.toml`을 못 읽으면 그 줄 | 플러그인을 놓거나 옮긴다(`pins-changed`). `--role`을 말하면 그 역할의 플러그인 노드에도 더한다(`presets-changed`). 놓인 세션은 화면을 보여 주고, 노드에 그 플러그인이 있는 역할의 에이전트와 `session`으로 놓인 세션의 에이전트가 사용법을 읽는다(다음 요청에서 바뀐 문서를 안다). 자리는 `header`·`composer`·`sidebar_right`·`footer`(앱 하단바, 여러 개)·`background`(화면 없음, 화면이 없는 플러그인은 늘 이것). 범위는 새것이면 `workspace`, `session`은 사용자가 대화하는 세션(부른 워커의 주인). 말하지 않은 값은 옮길 때 그대로. `NOT_INSTALLED`·`NO_PLACE`·`NO_SCOPE`·`NO_ROLE`·`WHICH_ROLE`(에이전트가 쓰는데 역할을 말하지 않음)·`PLACE_TAKEN` |
| `xhana unplace-plugin <플러그인> [--scope …] [--role <역할>]` | `agent_unplace_plugin` | `{plugin, scope?, role?}` → `이름: off in 범위, for 역할` | 놓인 범위 전체에서, 말하면 그곳에서만 끈다. 자리는 남아 다시 켜면 돌아간다. 놓인 것이 없으면 `NOT_PLACED` |

* **본문:** `request`·`respond`는 본문과 `--file` 중 하나면 된다(둘 다 없으면 `ARGS`). 본문 자리의 `-`만 stdin을 읽는다(에이전트 셸의 stdin은 열린 채 비어 있을 수 있음).
* **허용:** 같은 그룹이고, 상대(또는 열 좌석)의 역할이 프리셋 통과본의 배선에서 내 역할의 상대이거나 같은 역할일 때만. 아니면 `UNWIRED`, 그룹에 없는 주소는 `UNKNOWN_ADDRESS`.
* **왕복 한도:** 양쪽 모두 워커(그룹 루트가 아닌 좌석)일 때 쌍마다 방향이 바뀌는 송신만 센다. 관계표의 한도를 넘으면 큐에 넣지 않고 `LIMIT`: 보낸 쪽에 지금까지의 내용을 그룹 루트(주소를 문구에 넣음)에게, 그게 안 되면 사용자에게 보고하라고 돌려준다. 사용자가 그룹의 어느 좌석에든 입력하면 그룹 전체가 0으로. 메모리에만 둔다.
* **오류 응답:** `{code, peer?, root?, detail?}`. CLI는 코드의 문구를 stderr에 쓰고 표 순서 + 2로 종료(1은 표에 없는 거부). 호스트의 `UNKNOWN`(없는 명령)은 `OUTDATED`로 읽는다. `XHANA_SESSION`이 없으면 호출 없이 `NO_SEAT`, `XHANA_HOST`가 없으면 기본 주소(`127.0.0.1:47831`, `HOST_PORT`). 호스트에 닿지 못하면(연결 실패·3초 내 미연결·링크 끊김) `UNREACHABLE`: 앱이 꺼진 것과 에이전트 샌드박스가 루프백을 막은 것은 CLI에서 구별되지 않으므로, 문구가 샌드박스 밖 재실행을 먼저 안내하고 그래도 안 되면 사용자에게 돌린다.
* **중단 알림:** 워커 좌석(루트 아님)의 턴이 오류로 끝나거나 에이전트 프로세스가 끝나면, 그 즉시 그룹 루트 큐에 `[xhana notice] From: <주소>` 머리말과 `<주소> stopped: <이유>`(사용량 한도면 창 이름과 남은 시간)를 넣는다. 정지 한 번에 한 번, 다음 턴이 시작되면 다시 알릴 수 있음. 사용자 취소·닫은 탭·루트 자신·좌석 없는 세션은 알리지 않음. 끝난 좌석에 편지·압축을 보내면 먼저 되살린다.
* **질문지:** 글자 수는 제목 120·질문/안내 500·선택지 120·설명 300·답 4000자까지. 세션 메타에 저장돼 재시작 후에도 남고, 사람만 답한다(다른 좌석은 볼 수 없음). 첫 질문지가 생기면 `WaitingOnUser` 알림. UI는 권한 요청이 먼저, 그다음 질문지를 같은 시트로 하나씩 띄우고(그룹 루트 탭은 자기 것 다음에 워커 좌석 것도 그 좌석 이름을 달고 띄워 그 자리에서 답한다) 단계마다 선택지 하나 또는 직접 쓰기로 답한다.
* **미전송 편지:** 취소로 돌아온 다른 좌석의 편지는 UI에서 닫기만 가능(다시 보내거나 고치면 사용자 입력이 되어 출처가 사라지므로). 질문 답변은 사용자가 쓴 것이므로 다시 보내거나 고칠 수 있다.

## 4. 이벤트

| 이벤트 | data | 권한 | 의미 |
| --- | --- | --- | --- |
| `agent-chat-changed` | `{tab, base?, step?}` | View | 구독한 탭의 상세 스냅샷 게시. `step`은 `seq`가 `base`인 스냅샷까지 읽은 리더가 받을 `agent_chat` 답과 같은 꼴이라 그대로 적용하고, 그 자리가 아닌 리더나 `step`이 없을 때(새 epoch)는 `agent_chat`으로 읽음 |
| `agent-activity-changed` | `{tab, activity}` | View | 첫 발행·활동 변경·세션 해제 시 전달. `activity` `{busy, waiting, answered_ms}`는 사이드바 점·응답 시각용으로, 열지 않은 탭도 받는다(`waiting`은 그룹 워커의 대기 포함). 처음 보는 탭은 `agent_activities`로 읽음 |
| `terminal-wake` | 탭 | View | 휴면 중인 터미널 탭에 새 출력 |
| `command-history-changed` | 리비전 | View | 명령어 히스토리가 바뀜 |
| `workspaces-changed` · `presets-changed` | 리비전 | View | 저장된 배치·프리셋 변경 |
| `settings-changed` | 설정 뷰 | View | 설정 변경 |
| `notice-pending-changed` | 기다리는 알림 목록 | View | 알림이 올라가거나 취소되거나 보내짐 |
| `agent-registry-changed` | — | View | 에이전트 목록이 바뀜(시작 시 옵션 확인, 사용자 어댑터, 표시 설정과 업데이트 시각) |
| `remote-changed` | — | Local | 원격 접근 상태 변경 |

## 5. 네이티브 IPC (데스크톱만, `app/src/lib.rs`)

`local_session`(호스트 주소·시크릿), `quit_app`·`quit_cancelled`, `import_project`·`export_project`(프리셋 폴더 사본: `pipeline.loom`을 골라 가져오기, 고른 폴더 아래에 내보내기), `import_node`·`export_node`(노드 하나의 `.toml`), `import_documents`, `terminal_drop_text`(드롭 경로를 셸 규칙으로 인용), `workspace_pick_folder`, 웹 탭 자식 웹뷰 `web_sync {page,revision,tabs:[{id,url,visit,bounds,visible}]}`(있어야 할 웹뷰 전체. 빠진 탭은 닫고, 늦게 온 `revision`과 다시 불러오기 전 `page`의 말은 버린다)·`web_step {id, step: back|forward|reload}`(이벤트 `web-moved {id,url,title}`), `clear_web_cache`(웹뷰의 디스크 캐시만 비움), 이 컴퓨터가 접속하는 데스크톱 `desktop_list`·`desktop_add {id,relays,ticket}`·`desktop_spend {id,ticket}`·`desktop_set_runtime {id,runtime}`·`desktop_link_key {id}`·`desktop_public_key {id}`·`desktop_approved {id,device}`·`desktop_sign {id,challenge}`·`desktop_unpaired {id}`(`id`는 상대의 Easy Connect 공개키).

## 6. 앱 데이터 (`core/storage_io` `Record`)

`workspaces.json`, `settings.json`, `agent-options.json`(에이전트별 마지막 옵션·모델마다의 effort·직접 입력 값·업데이트한 때), `acp.json`(쓰는 에이전트와 고친 실행 설정), `agent-catalog.json`(ACP 레지스트리에서 추가할 수 있는 것·아이콘), `agent-recent.json`(마지막으로 쓴 모델들과 역할), `known-plugins.json`(사용자가 확인한 플러그인의 이름), `bundled-plugins.json`(한 번 설치한 기본 플러그인), `layouts.json`, `git-view.json`, `window.json`, `remote.json`, `known-desktops.json`(이 컴퓨터가 접속하는 데스크톱의 릴레이·티켓·받은 기기 id·실행 위치로 고른 런타임), `notices.json`(구독·시각을 기다리는 알림), `usage.json`(계정별 사용량의 마지막 답, 사용자 플러그인용으로 쓰기만 함). 서명 키(Easy Connect `easy-key`, VAPID `vapid`, 접속하는 데스크톱마다 `desktop-<공개키>-link`·`desktop-<공개키>-sign`)는 json에 없고 운영체제 키 저장소에, 저장소가 없는 Linux 등에서만 `keys/<이름>`(나만 읽는 파일)에 둔다. 에이전트 세션은 `sessions/<탭>/`의 `meta.json`·`turns.jsonl`·`pending.json`. `path` 없이 만든 참고 문서의 파일은 `docs/<id>.md`.

## 7. 에이전트에 보내는 것 (컨텍스트 주입 여부)

| 경로 | 보내는 내용 | 시점 |
| --- | --- | --- |
| `initialize` | 프로토콜 버전만(클라이언트 fs·terminal 기능 선언 없음) | 연결 시 1회 |
| `session/new` · `session/load` | 작업 폴더와 좌석 진입 안내. `sessionCapabilities.systemPrompt`를 지원하면 `systemPrompt.mode`를 `append`로 지정해 ADE 안내문, 연결된 진입점 문서, 역할 문서를 함께 전달한다. 앱 내장 좌석은 진입점 문서만 받는다. 첫 요청으로 안내를 받은 세션을 복원할 때는 생략한다. | 세션 시작·재개 |
| `session/set_config_option` | 고른 모델·effort 등 | 시작 직후·사용자가 바꿀 때 |
| `session/prompt` | 사용자 텍스트와 첨부 파일. 시스템 지시를 지원하지 않는 에이전트에는 세션의 첫 일반 요청 앞에 진입 안내를 한 번 붙인다. 앱 대화 기록에는 진입 안내를 저장하지 않는다. 인계 기록, 문서 변경 알림, 편지 머리말은 해당 요청에만 붙인다. | 요청을 보낼 때 |
| 오래 쉰 루트의 워커 현황 | 그룹 루트 좌석이 1시간 이상 답이 없다가(사이드바 LED 빨강과 같은 기준) 사용자가 그 좌석에 입력하면, 그 요청 앞에 `Over an hour since your last answer; xhana peers now:`와 `xhana peers`의 동료 줄들(대화 기록에는 남지 않음). 동료가 없으면 없음. 설정 `chat.peersAfterIdle`(기본 켬) | 그 사용자 요청이 보내질 때 1회 |
| 다른 좌석의 편지 | 본문 앞 한 줄 `[xhana request] Reply to: <주소>`(또는 `[xhana response] From: <주소>`) (대화 기록에는 출처만 구조로 남음) | 편지가 차례가 되어 보내질 때 |
| 질문 답변 | 본문 앞 한 줄 `[xhana answer] Question: <id>`, 본문은 단계마다 `N. 질문 → 답` 한 줄(답하지 않으면 `declined`) | 사용자가 보내면 그 좌석 큐로(멈춰 있으면 되살림) |
| 어댑터 프로세스 환경 | 좌석 세션만: `XHANA_SESSION`(연결마다 새 자격 정보)·`XHANA_HOST`·`XHANA_BIN`, `PATH` 맨 앞 사이드카 폴더 | 에이전트 연결 시 |
