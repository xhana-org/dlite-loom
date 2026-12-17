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
| `agent_registry` | View | — → `{agents, options}` | 시작 가능한 에이전트(`key·name·installed·install·custom`)와 에이전트별 마지막 설정 옵션(직접 입력 값 포함) |
| `agent_add` | Manage | `{agent}` → registry | 프로바이더 직접 입력: ACP 어댑터 실행 파일 한 단어(영문·숫자·`. _ - : /`, `-` 시작 불가). `agent-adapters.json` 저장 후 즉시 반영 |
| `agent_forget_choice` | Manage | `{agent, id, value}` → registry | 직접 입력해 저장된 옵션 값 빼기 |
| `agent_entry_point` | Manage | `{folder}` → — | 폴더의 git 루트(없으면 그 폴더) `CLAUDE.md`·`AGENTS.md` 맨 위에 스킬 엔트리 경로 한 줄을 쓰거나 고침. UI가 에이전트 시작 직전에 호출 |
| `agent_start` | Manage | `{tab, agent, directory, settings:[{option, value}]}` → — | 탭에 새 세션. `directory`가 없거나 잘못되면 홈. `option`은 옵션 id 또는 종류(`model`·`thought_level`), 세션이 열린 직후 첫 프롬프트 전에 적용 |
| `agent_resume` | Manage | `{tab}` → bool | 재시작 후 저장된 세션 복원·종료된 에이전트 재연결. 외부 세션 재개 실패 시 `new_session` 표시 턴을 남기고 새 세션 |
| `agent_prompt` | Manage | `{tab, prompt:{text, files}}` → — | 텍스트 + 파일 경로(리소스 링크). 진행 중이면 세션 큐에 대기 |
| `agent_cancel` | Manage | `{tab}` → — | 진행 중 턴 취소(대기 중 권한 요청은 거절) |
| `agent_permission` | Manage | `{tab, request, choice}` → — | 권한 요청에 선택지 id로 응답, `null`은 거절 |
| `agent_set_config` | Manage | `{tab, id, value}` → — | 실행 중 세션 옵션 변경. 거절 시 `{"refused": 에이전트 메시지}` |
| `agent_chat` | View | `{tab, cursor}` → `{history, seq, tail, status}` \| null | 커서 이후 확정 턴, 바뀐 경우 진행 중 턴·세션 상태. `null`은 세션 없음 |
| `agent_attach` | Manage | `{directory, name, data(base64)}` → path | 첨부를 프로젝트 `.loom/attachments`에 저장 |
| `agent_link` | Manage | `{tab, target}` → 미리보기 \| null | 그 세션 대화에 나온 링크·경로만: 웹은 브라우저, 파일은 소스 미리보기(최대 2 MiB) |
| `agent_close` | Manage | `{tab}` → — | 세션 종료 |

* **세션 상태(`status`):** `agent·directory·state(starting|idle|running|awaiting_permission|cancelling|ended)·error·capabilities·resumed·title·options·commands·permissions·queued·unsent·metrics`.
* **대화 항목:** `user`·`message`·`thought`·`content`·`tool`·`plan`·`new_session`·`end`(멈춘 이유·토큰·소요 시간). ACP 데이터를 그대로 옮긴다.
* **내장 어댑터** (`integrations/acp_runtime/src/adapters.rs`): `antigravity` = `agy acp`, `claude` = `claude-agent-acp`, `codex` = `codex-acp`. 미설치 시 `install` 명령을 UI가 새 터미널 탭에서 실행(사용자가 누를 때만).

### 3.2 터미널 — `ui/services/terminal.ts`

| 명령 | 권한 | 인자 → 결과 | 설명 |
| --- | --- | --- | --- |
| `terminal_start` | Manage | `{tab, cols, rows, directory}` → — | 탭의 셸을 폴더에서 시작(이미 실행 중이면 그대로). 세션 최대 64 |
| `terminal_frame` | View | `{tab, revision}` → `{revision, prefix, frame}` \| null | 리더가 가진 리비전 이후의 화면. 앞쪽 같은 행은 `prefix`만큼 생략, 그대로면 `null` |
| `terminal_rest` | View | `{tab, revision}` → bool | 화면이 그대로면 `true`, 다음 셸 출력에 `terminal-wake` 1회 |
| `terminal_input` | Manage | `{tab, input}` → — | `Text`·`Paste`·`Submit`·`Key`·`Click`·`Wheel`·`Resize`. 다른 기기가 5초 내 입력 중이면 `held` |
| `terminal_link` | Manage | `{tab, target}` → 미리보기 \| null | 현재 화면에 링크로 보이는 대상만 열기 |
| `terminal_close` | Manage | `{tab}` → — | 셸 종료 |

* **프레임:** `first`(세션 줄 번호), `shell_prompt`(OSC 133 프롬프트 표시 중), `mouse_start`, `rows[{runs[{text,width,fg,bg,style,link}], wrap}]`, `cursor`, `ended`.

### 3.3 워크스페이스·폴더 — `ui/services/workspaces.ts`

| 명령 | 권한 | 인자 → 결과 | 설명 |
| --- | --- | --- | --- |
| `workspace_layout` | View | — → `[revision, layout]` | 사이드바 배치. 탭 `kind: agent`(기본) \| `terminal`, 워커는 에이전트 탭 아래에만 |
| `save_workspace_layout` | Manage | `{layout, revision}` → revision | 리비전이 다르면 거절. 성공 시 `workspaces-changed` |
| `bookmarks` | View | — → `[revision, {web, local}]` | 미리보기 북마크(항목: `title`·`address`) |
| `save_bookmarks` | Manage | `{bookmarks, revision}` → revision | 리비전이 다르면 거절. 정규화 후 저장, 성공 시 `bookmarks-changed` |
| `host_folders` | Manage | `{path, offset}` → 폴더 페이지 | 원격 기기용 PC 폴더 탐색(하위 최대 100개) |
| `file_preview` | Manage | `{path, base}` → 미리보기 | 폴더 탭·주소창·북마크에서 고른 경로 읽기. 대화·터미널 언급 여부를 묻지 않음(링크는 `agent_link`·`terminal_link`가 언급된 대상만). 상대 경로는 `base` 기준, `base`가 없으면 절대 경로만. 웹 주소는 거절 |

### 3.4 Git — `ui/services/git.ts`

`git_overview {folder?}`·`git_files {root, layer}`·`git_patch {root, layer, file}`(View), `git_open {folder}`·`git_set_base {root, base}`·`git_switch {root, branch}`·`git_create_branch {root, branch, start}`·`git_stage {root, paths}`·`git_unstage {root, paths}`(paths 없음 = 전체)·`git_commit {root, message}`(Manage). 층(커밋·스테이징·작업 트리) 단위 변경 파일과 hunk, 기준·브랜치 관리, 스테이지·커밋.

### 3.5 스킬 굽기 — `ui/services/bake.ts`

`templates`·`graph_rules`·`seed_words`·`bake {project, id}`·`plan_export {data}`·`default_message_directory`·`load_layout {key}`·`load_preset {key}`(View), `save_layout {revision, key, layout}`·`save_preset {revision, key, preset}`(Manage, 성공 시 `layouts-changed`·`presets-changed`). `save_preset`은 `[버전, 게시 여부]`를 반환하고, 스키마 검증에 걸리면 `{code, at}`(걸린 노드·스크립트·연결)으로 거부한다. 원본은 형식이 맞으면 항상 저장하고, 진단 없이 bake될 때만 스킬 문서를 `published/<key>/`에 출판하며, 그 `SKILLs.yaml`이 `agent_entry_point`가 가리키는 엔트리다.

### 3.6 사용량·설정

| 명령 | 권한 | 설명 |
| --- | --- | --- |
| `quota_snapshot` · `quota_refresh {agent}` | View · Manage | 에이전트별 잔여 사용량 창 조회·재조회 |
| `usage_history` · `save_usage_history {history}` | View · Manage | 모델 사용 기록 |
| `settings` · `save_settings {changes}` | View · Manage | 사용자 설정 조회·변경(`settings-changed`). 키: `appearance.*`, `chat.historyLines`, `usage.showUsed`, `terminal.rows·fontSize·lineHeight` |

### 3.7 원격 접근·푸시

* **페어링(Public):** `pair_claim {code, name}`, `pair_collect`.
* **데스크톱 전용(Local):** `remote_status`·`remote_enable`·`remote_disable`·`remote_code`·`remote_requests`·`remote_approve {request, scope}`·`remote_deny {request}`·`remote_devices`·`remote_set_scope {device, scope}`·`remote_revoke {device}`·`remote_easy_enable`·`remote_easy_disable`·`remote_easy_link`·`remote_easy_site`.
* **푸시(View, 본인 기기):** `push_state`·`push_subscribe`·`push_unsubscribe`·`push_test`.

## 4. 이벤트

| 이벤트 | data | 권한 | 의미 |
| --- | --- | --- | --- |
| `agent-changed` | 탭 | View | 에이전트 세션 스냅샷 게시(최대 33 ms에 1회). 리더는 `agent_chat`으로 읽음 |
| `terminal-wake` | 탭 | View | 휴면 중인 터미널 탭에 새 출력 |
| `workspaces-changed` · `layouts-changed` · `presets-changed` | 리비전 | View | 저장된 배치·레이아웃·프리셋 변경 |
| `settings-changed` | 설정 뷰 | View | 설정 변경 |
| `remote-changed` | — | Local | 원격 접근 상태 변경 |

## 5. 네이티브 IPC (데스크톱만, `app/src/lib.rs`)

`local_session`(호스트 주소·시크릿), `quit_app`·`quit_cancelled`, `import_project`·`export_project`(`.loom` 사본 가져오기·내보내기)·`export_bundle`, `import_script`·`pick_script`·`run_script`, `import_documents`·`inspect_files`, `terminal_drop_text`(드롭 경로를 셸 규칙으로 인용), `workspace_pick_folder`, 웹 탭 자식 웹뷰 `web_open {id,url,bounds}`·`web_bounds`·`web_show {visible}`·`web_step {back|forward|reload}`·`web_close`(이벤트 `web-moved {id,url,title}`).

## 6. 앱 데이터 (`core/storage_io` `Record`)

`workspaces.json`, `settings.json`, `agent-options.json`(에이전트별 마지막 옵션·직접 입력 값), `agent-adapters.json`(사용자 추가 프로바이더), `layouts.json`, `model-usage.json`, `quota-view.json`, `git-view.json`, `window.json`, `remote.json`, `push.json`. 에이전트 세션은 `sessions/<탭>/`의 `meta.json`·`turns.jsonl`·`pending.json`, 출판된 스킬은 `published/<key>/`.

## 7. 에이전트에 보내는 것 (컨텍스트 주입 여부)

| 경로 | 보내는 내용 | 시점 |
| --- | --- | --- |
| `initialize` | 프로토콜 버전만(클라이언트 fs·terminal 기능 선언 없음) | 연결 시 1회 |
| `session/new` · `session/load` | 작업 폴더만(MCP 서버 없음, 시스템 프롬프트·`_meta` 없음) | 세션 시작·재개 |
| `session/set_config_option` | 고른 모델·effort 등 | 시작 직후·사용자가 바꿀 때 |
| `session/prompt` | 사용자 텍스트 + 첨부 파일 링크. 시작 때 역할을 골랐으면 **첫 메시지에만** `role: <역할>` 앞머리 | 보낼 때마다(그 외 덧붙임 없음) |
| 작업 폴더 파일 | `CLAUDE.md`·`AGENTS.md` 맨 위 엔트리 한 줄(약 130바이트, 가리키는 `SKILLs.yaml`은 약 1 KB) | 에이전트 시작 직전(`agent_entry_point`). 읽을지는 에이전트가 정함 |
