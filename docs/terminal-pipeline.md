# DliteLoom 터미널 → UI 파이프라인 명세

> **규칙:** 현재 코드의 실제 구현 기준만 기술. 로드맵, 폐기된 설계, 서사적 부연 설명 제외. 아래의 모든 경로, 타입, 상수 및 불변 조건은 소스를 기준으로 검증됨.

---

## 1. 명시적 불변 조건 및 경계

- **단일 세션, 이중 뷰:** 사이드바 `tab` ID당 하나의 `Session<LocalShell>`이 `ChatView`와 `TerminalSurface`를 모두 담당.
- **프론트엔드 VT 파싱 제로:** `ui/`는 ANSI/VT 바이트를 파싱하지 않으며, 터미널 그리드를 유지하거나 블록을 분류하지 않음. 모든 `Row`, `Run`, `Block`, `Activity`, `Turn`, `Frame` 구조체는 `modules/terminal`에서 생성.
- **통합 전송 계약:** 데스크톱(`app/` WebView), Private Connect(`integrations/tailscale`), Easy Connect(`integrations/rtc_host` + `integrations/nostr_signal`) 모두 `loom_contract::Link` 위에서 동일한 JSON 프로토콜(`PROTOCOL_VERSION = 2`) 사용.
- **Tauri IPC 범위 (`app/src/lib.rs`):** `local_session`(인메모리 시크릿), 창/트레이 생명주기, OS 네이티브 헬퍼(`terminal_drop_text` 경로 따옴표 처리)로 제한. 터미널 프레임과 입력은 Tauri IPC를 절대 거치지 않음.
- **미구현 기능 제외:** `.tape` 녹화/재생기 없음, 바이너리 와이어 프로토콜 없음, xterm.js/캔버스 에뮬레이터 없음, `Append/ReplaceActive/Reset` enum 없음.

---

## 2. 기술 스택 및 책임 영역 매핑

| 계층 | 경로 / 크레이트 | 의존성 및 버전 | 책임 |
| --- | --- | --- | --- |
| 계약 (Contract) | `core/contract` (`loom_contract`, `#![no_std]`) | `serde` (선택) | `Shell`, `Agent`, `AgentSessions`, `Link`, `Reach`, `Scope`, `Principal`, `Access`, `Chat*` 프로토콜 타입 |
| 정책 (Policy) | `core/policy` (`loom_policy`) | `serde_json` | `terminal.columns` (`90`, `60..=320`), `terminal.rows` (`70`, `12..=120`), `chat.historyLines` (`5000`, `500..=100_000`), `terminal.fontSize` (`14`), `terminal.lineHeight` (`160`) |
| PTY | `integrations/local_shell` | `portable-pty = "0.9"` | `LocalShell` (`Shell` 구현체), OS 셸 통합 훅 (`OSC 133`/`OSC 7`), `quote_paths` |
| 터미널 엔진 | `modules/terminal` (`loom_terminal`) | `alacritty_terminal = "0.26"`, `regex = "1"`, `unicode-width = "0.2"`, `serde` (`rc`) | `Console<P>`, `Engine`, `shell_marks::Scanner`, `Replies`, `Input::encode`, `Frame`, `ChatCadence`, `Archive`, `ChatStore`, `Startup`, `launch::Queue`, `reports::Reports` |
| 에이전트 로그 | `integrations/agent_sessions` | `serde_json` | `AgentLogs` (`AgentSessions` 구현체) — 모델/추론 강도(effort)/도구 호출 조회를 위해 Claude/Codex JSONL 로그 읽기 |
| 컴포지션 루트 | `app/host` (`loom_host`) | `tokio = "1"`, `rust-embed = "8"`, `sha2 = "0.10"` | `Core`, `Hub` (`Service` 구현체), `access()` 권한 테이블, `commands::run` (`spawn_blocking`), `DEFAULT_PORT = 47831` (`+9`회 재시도) |
| HTTP/WS 릴레이 | `integrations/web_host` | `axum = "0.8"` (`http1`, `ws`, `json`), `tokio = "1"` | 루프백 `127.0.0.1` 서버 (`/ws`, `/api/version`, 정적 UI), `Host`/`Origin` 검증, `Link` 세션 루프, 이벤트 브로드캐스트 |
| WebRTC P2P | `integrations/rtc_host` | `webrtc` (`webrtc-rs`), `bytes` | 순서 보장/신뢰성 있는 DataChannel `"loom"`을 `Link`로 사용, 16 KiB-1 바이너리 청킹, STUN 전용 (TURN 없음) |
| 데스크톱 셸 | `app/` | `tauri = "2"` | `loom_host` 시작, 트레이 상주, `local_session` IPC, `terminal_drop_text` |
| 프론트엔드 | `ui/` | `solid-js = "^2.0.5"`, `@solidjs/web = "^2.0.5"`, `typescript = "^7.0.2"`, `vite = "^8.4.2"`, `@vanilla-extract/css = "^1.21.3"` | `services/host.ts`, `services/terminal.ts`, `screens/terminal/*` |

---

## 3. 엔드투엔드 데이터 흐름

```text
[출력]
CLI/Shell ─► OS PTY (ConPTY / Unix PTY)
  ─► Reader OS 스레드 ([u8; 16384])
  ─► Engine::feed (Mutex<Engine>):
       1. shell_marks::Scanner::scan  ──► OSC 133;A/B/C/D 및 OSC 7 제거 ─► ShellState
       2. vte::ansi::Processor::advance(&mut Term, bytes)
            └─ EventListener (Replies): PtyWrite / ColorRequest / TextAreaSizeRequest
                 ─► 블로킹 tx.send() ─► Writer OS 스레드 ─► MasterPty writer
       3. dirty = true, output_at = now, wake.take() ─► host.publish("terminal-wake", tab)
  ─► 클라이언트 폴링 (terminal_chat | terminal_frame) ─► app/host::commands::run (spawn_blocking)
  ─► Console::capture (Mutex<Session>):
       1. Engine::flush_sync() (만료/종료된 ?2026h 동기화 업데이트 플러시)
       2. !dirty && !reports.busy && queue.is_empty && !log.changed && !view_changed 시 패스트 패스(Fast-path) 스킵
       3. Frame::capture_for(&term) ─► Run 병합 ─► layout::mark_columns ─► links::annotate
            ─► scrolled() (Frame.first) ─► chat::project (Blocks + Activity)
       4. Startup::observe / present + Reports::advance + launch::Queue::next
       5. ChatCadence::changed / take (PartialEq 중복 제거 + 33ms 배칭 + AtomicU64 revision)
       6. 터미널 모드: Frame::terminal_update(revision, base) ─► 선행 동일 행(prefix) 제거된 행 반환
          채팅 모드:   Archive::place_inputs + Archive::publish ─► ChatStore RwLock<Arc<Published>> 교체
                      ChatStore::read(ChatCursor) ─► 델타 턴 + 선택적 tail + 선택적 interaction
  ─► web_host Link (WebSocket /ws | rtc_host DataChannel "loom") ─► JSON 응답
  ─► ui/services/host.ts ─► useTerminalSession.ts ─► ChatView.tsx | TerminalSurface.tsx

[입력]
Composer.tsx / TerminalSurface.tsx
  ─► imeInput.ts (조합 가드 + 30ms 종료 키 재전송)
  ─► inputQueue.ts (Promise 직렬화, 일반 Text 병합 ≤ 4096자, pending < 64)
  ─► host.ts call("terminal_input", { tab, input })
  ─► Console::input_with_catalog:
       1. Hold::take(Writer, 5s) — Desktop vs Device(id) 경합 중재 (Resize 제외)
       2. Input::encode(*term.mode()) — Bracketed Paste, Kitty u-mode, SGR/UTF8/X10 Mouse, App Cursor
       3. tx.try_send((bytes, Option<Submission>, Option<receipt>)) ─► 가득 찬 경우 Err("busy")
  ─► Writer OS 스레드 ─► writer.write_all + flush ─► WriteLog::entries.push(Submission)
```

---

## 4. PTY 및 셸 통합 (`integrations/local_shell`)

- **크기:** `PtySize { cols, rows, pixel_width: cols * 8, pixel_height: rows * 22 }`. `Console`에서 범위 제한(clamp): `cols: 10..=320`, `rows: 3..=120`.
- **환경 변수:** `TERM=xterm-256color` + `loom_terminal::shell_env()` (호스트 환경에 미설정된 경우에만 적용. 예: `modules/terminal/assets/agent-launch.json`의 `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`).
- **CWD:** 요청된 `directory`가 `is_dir()`이면 해당 경로 사용, 아니면 `std::env::home_dir()`.
- **셸 훅 (`integration.rs`):**
  - Windows: `powershell.exe -NoLogo -NoExit -EncodedCommand <UTF-16LE Base64>`로 `function global:prompt`를 래핑(`$?` 보존을 위해 원본 프롬프트를 먼저 실행하고, `OSC 133;A`, `OSC 7;file://localhost/<path>`, 프롬프트 텍스트, `OSC 133;B` 출력).
  - Unix bash: `$?`를 보존하면서 `PROMPT_COMMAND` 앞에 `OSC 133;A` + `OSC 7` 추가.
  - Unix zsh: `ZDOTDIR`를 `~/.cache/dlite-loom/zsh` 래퍼로 지정하여 사용자 `LOOM_ZDOTDIR`를 로드(source)하고 `ZDOTDIR`를 복원한 뒤 `precmd_functions`에 `__loom_precmd` 추가.
  - Unix fish 4+: 네이티브 OSC 133 / OSC 7 사용.
  - 폴백(Fallback): 마크가 수신되지 않으면(`ShellState.seen == false`), `modules/terminal`이 프롬프트 텍스트 휴리스틱으로 폴백.
- **종료 (Drop):** `LocalShell::drop`에서 `child.kill()` + `child.wait()` 호출.

---

## 5. VT 엔진, 마크 스캐닝 및 프레임 프로젝션 (`modules/terminal`)

### 5.1 `shell_marks::Scanner` (`shell_marks.rs`)
- `alacritty_terminal`로 넘어가기 **전에** `OSC 133;A` (`Mark::Prompt`), `OSC 133;B` (`Mark::Input`), `OSC 133;C|D` (`Mark::Command`), `OSC 7;file://...` (`Mark::Directory`)를 제거(그렇지 않으면 `alacritty_terminal`이 이를 버림).
- 그 외 모든 이스케이프 시퀀스는 유지 (`OSC 0` 타이틀, `OSC 8` 하이퍼링크 포함).
- 읽기 경계에 걸쳐 분할된 시퀀스는 `Scanner.carry`에 최대 `LIMIT = 4096` 바이트까지 버퍼링하며, `LIMIT`를 초과한 미종료 시퀀스는 일반 출력으로 플러시.

### 5.2 `Frame::capture_for` (`display.rs`)
- `-(history as i32)..screen_lines as i32` 범위를 순회.
- `Flags::WRAPLINE`이 설정되지 않은 경우, 행 끝의 스타일 없는 기본 배경 공백을 제거(trim).
- `(fg, bg, flags - WRAPLINE, hyperlink)`가 동일한 연속 셀을 `Run { text, width, fg, bg, style, link }`로 병합:
  - `fg`/`bg`: `term.colors()` → `display::palette()`를 통해 `#rrggbb`로 해석 (`Flags::INVERSE` 시 전경/배경 반전).
  - `style: u16` 비트마스크: `1=BOLD`, `2=ITALIC`, `4=ALL_UNDERLINES`, `8=DIM`, `16=STRIKEOUT`.
  - `Flags::WIDE_CHAR`는 `width += 2`를 더하고 `WIDE_CHAR_SPACER`/`LEADING_WIDE_CHAR_SPACER`를 건너뛰며, 전각 문자를 자연스럽게 별도 `Run`으로 분리.
- `layout::mark_columns` (`display/layout.rs`): 괘선 문자(`U+2500..=U+259F`)가 있거나 `"  "`로 구분된 `unicode-width` 컬럼 경계를 인접 행과 공유하는 경우 `Row.aligned = true` 설정.
- `links::annotate` (`display/links.rs`): `OSC 8` 및 정규식으로 매칭된 URL/파일 경로 기준으로 `Run`을 분할하며, 상대 경로는 `Directory` (OSC 7 또는 PowerShell `PS <path>>` 폴백) 기준으로 해석.
- `scrolled()` (`display.rs`): `SHIFT_WINDOW = 32` 비교를 통해 밀려난 스크롤백 행 수를 계산하여 단조 증가하는 `Frame.first` 유지.

### 5.3 블록 및 활동 분류 (`display/chat.rs`, `display/startup.rs`, `patterns.rs`)
- **에코 매칭 (`echoes`):** `WriteLog` 항목(`Submission`: 공백 제외 문자 수 + 해시 + `Before` 스냅샷)을 아래에서 위로 매칭하며, TUI가 재포맷한 에코의 경우 `rendered()` (영숫자 접두사 ≥50% 일치)로 폴백.
- **`Block.kind` → `ChatEntryKind`:**
  - `input` (`turn: Some`인 경우) → `user`
  - `stack` (접기 가능한 그룹, `heading_end < end`) → `fold`
  - `note` (1줄 단축 요약) → `note`
  - `progress` (점자 스피너 / 진행 바 / `%`) → `status`
  - `flow` / `surface` / `fixed` / `choice` → `agent`
  - `gap` / `prompt` / `status` / `candidate` / `input(turn: None)` → `None` (동결된 엔트리에서 제외)
- **`Activity.state`:** `"idle" | "prompt" | "editing" | "progress" | "group" | "output" | "surface" | "choice" | "ended"`.
- **`Startup` (`display/startup.rs`):** 첫 사용자 입력 전까지 대화 이전 실행 출력을 게이팅(`from_turn`, `Before::fresh`); 대화형 메뉴나 이진 `[y/n]` 프롬프트를 감지하여 `startup_menu: Some(menu_revision)`이 붙은 말미 `choice` 블록으로 처리.
- **패턴 설정:** `modules/terminal/assets/terminal-patterns.json` (앱 데이터 경로에 `terminal-patterns.json`으로 시드되며 `OnceLock`으로 1회 로드; 사용자의 잘못된 수정 사항은 파일을 덮어쓰지 않고 번들 기본값으로 폴백).

### 5.4 오케스트레이션 헬퍼
- **`launch::Queue` (`launch.rs`):** 세션 내 `/model` / `/effort` 전환(`Input::Switch`) 및 후속 프롬프트를 대기열에 적재. 전환에는 빈 에디터 상태 + `QUIET = 1500ms` 화면 정지 필요; 대기 중인 프롬프트는 `GAP = 700ms` 간격으로 전송; `WAIT = 90s` 타임아웃(`Startup::asking()` 중에는 일시 정지) 초과 시 미전달 프롬프트를 `Frame.unsent { seq, texts }`로 이동.
- **`reports::Reports` (`reports.rs`):** 워커 보고(`QueueReport`, 최대 `64`개 / `60 KiB`)를 대기열에 적재. `SendReports`는 4초 제한 시간의 상태 머신(`Clearing` → `Writing` → `Restoring` → `Checking`)을 실행하며, 작성 중이던 에디터 초안을 백업·삭제하고 `[워커 완료보고]`를 제출한 뒤 복원하기 위해 `BRACKETED_PASTE` 필요.
- **`Console::follow` / `Console::activity`:** 활성 모델/추론 강도를 확인하기 위해 세션 락 외부에서 `FOLLOW = 2s`마다 `AgentLogs` 폴링; 온디맨드 `terminal_activity(tab, turn)` 호출 시 `Vec<AgentCall>` 반환.

---

## 6. 릴레이, 캐싱 및 델타 프로토콜

### 6.1 `ChatCadence` (`display/cadence.rs`)
- `old != Some(next)` (전체 `Frame` `PartialEq`) 비교로 동일한 프레임은 송출하지 않음.
- 전역 `AtomicU64` `revision` 증가.
- 채팅 모드에서는 `immediate` 조건(`interact()`, `view_changed`, `ended`, `reports` 변경, 또는 채팅/터미널 모드 전환)이 아닌 한 송출 주기를 `INTERVAL = 33ms`로 쓰로틀링.

### 6.2 터미널 모드 델타 (`terminal_frame`)
- 요청: `terminal_frame { tab, chat: false, revision: u64 }`.
- `revision != 0 && revision == cadence.revision`인 경우: `Frame::terminal_update`가 앞에서부터 동일한 행 수 `prefix`를 계산해 `rows[..prefix]`를 제거하고 `TerminalUpdate { revision, prefix, frame }` 반환.
- 클라이언트 (`useTerminalSession.ts`): `next.rows = base.rows.slice(0, update.prefix).concat(update.frame.rows)`.

### 6.3 채팅 모드 스냅샷 및 커서 (`terminal_chat`, `display/archive.rs`)
- **Writer (`Archive`):**
  - `place_inputs`: CLI가 에코를 숨기거나 지운 경우 `WriteLog` + `Before::fresh`를 사용해 0행 `input` 블록 삽입.
  - 닫힌 턴(이후 제출된 입력의 에코나 응답이 확인된 시점)을 불변 `Arc<Turn>`으로 동결해 `VecDeque<Arc<Turn>>`에 저장하며, `lines > chat.historyLines` 초과 시 앞에서부터 퇴거(최소 1개 턴 유지).
  - 스크롤백 없는 전체 화면 리페인트 시 턴이 닫힐 때 이전 턴이 유실되지 않도록 `Archive.reply: Option<Arc<Frame>>` (tail과 공유) 유지.
  - `ChatStore(RwLock<Arc<Published>>)`의 `Arc<Published>`를 원자적으로 교체.
- **Reader (`ChatStore::read(ChatCursor { epoch, turn, tail })`):**
  - 짧은 읽기 락 하에 `Arc<Published>` 복제; PTY나 캡처를 블로킹하지 않음.
  - `ChatView { history: { epoch, first, turns }, seq, tail, interaction }` 반환.
  - 이미 보유한 턴(`turn + 1 ..`) 생략, `cursor.tail >= content_seq`일 때 `tail` 생략, 메뉴 탐색 시 `tail`이 재전송되지 않도록 `interaction` (`choice` 메뉴 오버레이) 분리.

### 6.4 와이어 프로토콜 (`integrations/web_host`, `integrations/rtc_host`)
- **핸드셰이크:**
  - 클라이언트 → `{"t":"hello","protocol":2,"credential":string|null}` (타임아웃 `HELLO_WAIT = 10s`)
  - 호스트 → `{"t":"welcome","versions":{"app":s,"protocol":2,"asset":s},"principal":...,"rejected":bool}` 또는 `{"t":"incompatible","versions":...}` + 종료 코드 `4009`
- **RPC 및 이벤트:**
  - 클라이언트 → `{"t":"call","id":n,"name":s,"args":{...}}`
  - 호스트 → `{"t":"reply","id":n,"ok":...}` | `{"t":"reply","id":n,"err":...}`
  - 호스트 → `{"t":"event","name":"terminal-wake"|"settings-changed","data":...}`
- **권한 테이블 (`app/host/src/lib.rs`):**
  - `Scope::View`: `terminal_frame`, `terminal_chat`, `terminal_activity`, `terminal_rest`
  - `Scope::Manage`: `terminal_start`, `terminal_input`, `terminal_close`, `terminal_answered`, `terminal_link`, `terminal_attach`
- **종료 코드 (Close Codes):** `4001` (`CLOSE_REVOKED`), `4008` (`CLOSE_SLOW` / 재동기화), `4009` (`CLOSE_INCOMPATIBLE`), `1001` (종료), `1008` (잘못된 hello), `1013` (혼잡/busy).
- **WebRTC 프레이밍 (`rtc_host`):** `0x01`(후속 청크 있음) 또는 `0x00`(최종 청크)을 접두사로 붙인 `PIECE = 16383` 바이트 바이너리 청크. 종료 프레임은 `{"t":"closed","code":N}`으로 전송.

---

## 7. 입력 인코딩 및 중재 (`modules/terminal/src/input.rs`, `lib.rs`)

- **쓰기 점유 (Write Hold):** `Hold`는 가장 최근의 `Writer::Desktop | Writer::Device(id)`에게 `HOLD = 5s` 동안 독점 입력 권한을 부여하며, 경합하는 다른 작성자는 `Err("held")` 수신. `Input::Resize`는 `Hold`를 우회.
- **실시간 `TermMode` 기준 인코딩:**
  - `Text`/`Paste`/`Submit`: `len > 65536`이거나 `\n`, `\r`, `\t` 이외의 제어 문자가 포함되면 거부(`Err("unsafe")`); `!BRACKETED_PASTE` 상태에서 멀티라인 입력 거부(`Err("multiline")`); `BRACKETED_PASTE` 상태에서는 `\x1b[200~...\x1b[201~`로 감쌈(`Text` 및 ASCII 숫자로만 구성된 `Submit` 제외); `Submit`은 `\r` 또는 `\x1b[13u` (`REPORT_ALL_KEYS_AS_ESC`) 추가.
  - `Key`: `APP_CURSOR` (`O` vs `[`), Kitty `DISAMBIGUATE_ESC_CODES` / `REPORT_ALL_KEYS_AS_ESC` (`\x1b[<code>;<mod>u`), Shift+Tab (`\x1b[Z`), Ctrl/Alt 바이트 지원.
  - `Click` / `Wheel`: `MOUSE_MODE` (`SGR_MOUSE` `\x1b[<btn;x;yM/m`, `UTF8_MOUSE`, 또는 X10) 필요; `Wheel`은 `ALT_SCREEN | ALTERNATE_SCROLL` 하에서 `ArrowUp`/`ArrowDown`으로 폴백.
  - `ChatClick { y, offset, text }`: `display::click_column`이 실시간 그리드 셀 기준으로 UTF-16 텍스트 오프셋을 1-based `(x, y)` 좌표로 매핑.
- **원자적 커밋:** Writer OS 스레드가 `write_all` + `flush`를 순차 실행하여(사용자 입력과 `Replies` VT 응답 간 뒤섞임 방지) 완료 후 `WriteLog`에 `Submission` 추가.

---

## 8. 프론트엔드 폴링, IME 및 DOM 렌더링 (`ui/screens/terminal/`)

- **적응형 폴링 (`session/useTerminalSession.ts`):**
  - 사용자 입력 후 `400ms` 동안 `16ms` (`fastUntil`), 화면 표시 중 `50ms`, 숨김 상태에서 루프 `300ms` / 읽기 `HIDDEN_READ_MS = 1000ms`.
  - **휴면 / 깨우기 (Rest / Wake):** 숨김 탭이 `!reported && !agentRunning && !reportsSending` 상태면 `terminal_rest` 호출; `true` 반환 시 `terminal-wake` 이벤트 수신 또는 탭 활성화 전까지 폴링 중단.
  - **선택 시 일시 정지:** 사용자가 `<textarea>`/`<input>` 외부에서 비어 있지 않은(non-collapsed) 텍스트 선택을 유지하는 동안 `isSelectingOutput()`이 DOM 프레임 업데이트를 건너뜀.
- **IME 및 입력 큐 (`surface/imeInput.ts`, `session/inputQueue.ts`):**
  - `composing || e.isComposing || e.keyCode === 229`인 동안 `keydown` 차단; 종료 키(`Enter`, `Tab`, `Escape`, 방향키)를 `e.code` 기준으로 기록해 두었다가 조합 종료 후 `keydown`이 발생하지 않으면 `30ms` 뒤 재전송.
  - 비동기 `terminal_input` 호출 직렬화; 연속된 일반 `Text` 청크를 최대 `4096`자까지 병합; `pending >= 64` 시 거부.
- **렌더링:**
  - `ChatView.tsx` + `Message.tsx`: `archived`는 `turn.id`를 키로, `conversation`은 `entryKey(owner, index)`를 키로 사용. `flow`는 `proseContinuations`로 리플로우; `aligned` 행은 `compactTable` 또는 `FitSheet`로 렌더링; `stack`은 `<details>` + Web Animations API로 접기/펼치기; `note` 클릭 시 `terminal_activity`로 `AgentCall[]` 로드.
  - `TerminalSurface.tsx` + `Line.tsx`: `FitSheet` 내 고정 폭(monospace) 그리드; `--cursor-row`/`--cursor-column`으로 커서 표시; 비-ASCII `Run`은 `Intl.Segmenter`로 분할해 명시적 1셀(`narrow`) / 2셀(`wide`) 박스로 배치; 숨겨진 `<textarea>`가 IME 후보 창과 `preedit` 오버레이를 위해 커서를 추적.

---

## 9. 전체 버퍼, 큐 및 제한 사항 테이블

| 컴포넌트 | 버퍼 / 구조체 | 상한 / 용량 | 오버플로우 / 퇴거 정책 | 동시성 / 락 |
| --- | --- | --- | --- | --- |
| `Console` | 세션 맵 | `MAX_SESSIONS = 64` | `Err("sessions")`로 거부 | `Mutex<HashMap<String, Arc<Mutex<Session>>>>` (조회 전용) |
| Reader 스레드 | 읽기 청크 버퍼 | `[0u8; 16384]` (16 KiB) | 즉시 `Engine::feed`로 소비 | 세션당 전용 OS 스레드 |
| `shell_marks::Scanner` | `carry` | `LIMIT = 4096` B | 상한 초과 시 일반 출력으로 플러시 | `Mutex<Engine>` 내부 |
| `alacritty_terminal::Term` | 활성 그리드 + 스크롤백 | `10..=320` × `3..=120` + `HISTORY_LIMIT = 512`행 | 링 퇴거; `Frame.first`로 추적 (`SHIFT_WINDOW = 32`) | `Arc<Mutex<Engine>>` |
| PTY Writer 채널 | `sync_channel<WriteRequest>` | `64`개 항목 | 사용자 입력: `try_send` → `Err("busy")`; `Replies`: 블로킹 `send` | 세션당 전용 OS 스레드 |
| `WriteLog` | `entries` | `HISTORY_LIMIT = 512` (텍스트 ≤ `65536` B) | 인덱스 `0` 제거 (가장 오래된 FIFO) | `Arc<Mutex<WriteLog>>` |
| `Archive` / `ChatStore` | `turns` (`VecDeque<Arc<Turn>>`) | `chat.historyLines` (기본 `5000`, `500..=100_000`) | 가장 오래된 턴 `pop_front` (최소 1개 턴 유지) | 단일 작성자 (`Mutex<Session>`) + `RwLock<Arc<Published>>` 교체 |
| `Archive` | `reply` 백업 | `1`개 `Arc<Frame>` | 다음 응답 게시 시 교체 | `Mutex<Session>` 내부 |
| `Startup` | `signals` | ≤ 활성 화면 행 수 | 스크롤 시 `rotate_left`, 활성 슬라이스 크기로 조정 | `Mutex<Session>` 내부 |
| `launch::Queue` | `items` (`VecDeque<Line>`) | 개수 무제한, `WAIT = 90s` TTL | 타임아웃/셸 프롬프트 시 비움; 프롬프트는 `Frame.unsent`로 이동 | `Mutex<Session>` 내부 |
| `reports::Reports` | `queue` | `64`개 항목, 총 `60 KiB` | `Err("busy")`로 거부; 4초 배치 데드라인 초과 → `interrupted` | `Mutex<Session>` 내부 |
| `web_host` | 연결당 송신 큐 (`mpsc`) | `SEND_QUEUE = 256` 프레임 | `try_send` 에러 → `CLOSE_SLOW (4008)`로 연결 해제 | 연결당 Tokio 태스크 |
| `web_host` | 전역 연결 / 동시 처리 / 메시지 | `64`개 연결, 연결당 `32`개 호출 (`Semaphore`), `16 MiB` 메시지 | `503`/`1013`, `Err("BUSY")`, 프레임 거부 | `Mutex<Vec<Conn>>` + `Semaphore` |
| `rtc_host` | 피어 / 청크 / 수신함 | `MAX_PEERS = 16` (키당 1개), `PIECE = 16383` B, `INBOX = 64`, `16 MiB` 재조립 | 새 offer가 동일 키 교체; 오버플로우 시 드롭 | 피어당 Tokio 태스크 |
| `ui` (`inputQueue`) | 대기 중인 RPC 쓰기 / 텍스트 병합 | `pending < 64`, 병합 ≤ `4096`자 | `"busy"` 에러로 거부 | JS 단일 스레드 Promise 체인 |