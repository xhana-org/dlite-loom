# DliteLoom 터미널 → UI 파이프라인 명세

> **규칙:** 현재 코드의 실제 구현 기준만 기술. 아래의 모든 경로, 타입, 상수 및 불변 조건은 소스를 기준으로 검증됨. 에이전트 대화는 ACP(`modules/agent_session`)가 맡으며 이 문서의 범위가 아니다.

---

## 1. 명시적 불변 조건 및 경계

- **터미널 탭 = 셸 하나:** 사이드바 `kind: terminal` 탭 ID당 하나의 `Session<LocalShell>`. 에이전트를 인식하거나 화면을 대화로 해석하지 않는다.
- **프론트엔드 VT 파싱 제로:** `ui/`는 ANSI/VT 바이트를 파싱하지 않으며 터미널 그리드를 유지하지 않는다. `Row`·`Run`·`Frame`은 `modules/terminal`이 생성.
- **통합 전송 계약:** 데스크톱(`app/` WebView), Private Connect(`integrations/tailscale`), Easy Connect(`integrations/rtc_host` + `integrations/nostr_signal`) 모두 `loom_contract::Link` 위에서 같은 JSON 프로토콜(`PROTOCOL_VERSION = 2`) 사용.
- **Tauri IPC 범위:** `local_session`, 창/트레이 생명주기, OS 네이티브 헬퍼(`terminal_drop_text` 경로 인용)로 한정. 터미널 프레임과 입력은 Tauri IPC를 거치지 않는다.

---

## 2. 책임 영역

| 계층 | 경로 / 크레이트 | 의존성 | 책임 |
| --- | --- | --- | --- |
| 계약 | `core/contract` (`loom_contract`) | — | `Shell` (PTY 열기·크기 조절) |
| 정책 | `core/policy` | `serde_json` | `terminal.columns` (`90`, `60..=320`), `terminal.rows` (`70`, `12..=120`), `terminal.fontSize` (`14`), `terminal.lineHeight` (`160`) |
| PTY | `integrations/local_shell` | `portable-pty = "0.9"` | `LocalShell` (`Shell` 구현체), 셸 통합 훅(`OSC 133`/`OSC 7`), `quote_paths` |
| 터미널 엔진 | `modules/terminal` (`loom_terminal`) | `alacritty_terminal = "0.26"`, `regex = "1"`, `unicode-width = "0.2"` | `Console<P>`, `Engine`, `shell_marks::Scanner`, `Replies`, `Input::encode`, `Frame`, `links::annotate`, `Hold` |
| 컴포지션 루트 | `app/host` (`loom_host`) | `tokio`, `axum`(via `web_host`) | `terminal_*` 명령, `terminal-wake` 이벤트, 권한 표 |
| 프론트엔드 | `ui/` | `solid-js` | `services/terminal.ts`, `screens/session/Session.tsx`·`state/useTerminalSession.ts`·`terminal/TerminalSurface.tsx`·`grid/*` |

---

## 3. 데이터 흐름

```text
[출력]
Shell ─► OS PTY (ConPTY / Unix PTY)
  ─► Reader OS 스레드 ([u8; 16384])
  ─► Engine::feed (Mutex<Engine>): Scanner가 OSC 133/7 분리 → ShellState(seen·at_prompt·directory),
     나머지 바이트 → alacritty Processor → Term; dirty = true; 예약된 wake 1회 실행
  ─► terminal_frame(tab, revision) ─► Console::terminal_update
       Console::capture: dirty일 때만 Frame::capture(행·런·링크·커서) → 이전 프레임과 다르면 새 revision
       리더 revision == 현재 → null / 같은 화면 기반 → 앞쪽 동일 행 prefix 생략 / 그 외 → 전체
  ─► 클라이언트: rows = base.slice(0, prefix).concat(frame.rows)

[입력]
UI ─► terminal_input(tab, Input) ─► Console::input: 종료 확인 → Resize는 즉시 적용
  → Hold(다른 작성자 5초 내 입력 시 held) → 마우스 좌표 검사 → Input::encode(TermMode)
  → sync_channel(64) try_send (busy) → Writer OS 스레드 write_all + flush
```

---

## 4. PTY 및 셸 통합 (`integrations/local_shell`)

- **크기:** `PtySize { cols, rows, pixel_width: cols * 8, pixel_height: rows * 22 }`. `Console`에서 범위 제한(clamp): `cols: 10..=320`, `rows: 3..=120`.
- **환경 변수:** `TERM=xterm-256color`.
- **CWD:** 요청된 `directory`가 `is_dir()`이면 해당 경로 사용, 아니면 `std::env::home_dir()`.
- **셸 훅 (`integration.rs`):**
  - Windows: `powershell.exe -NoLogo -NoExit -EncodedCommand <UTF-16LE Base64>`로 `function global:prompt`를 래핑(`$?` 보존을 위해 원본 프롬프트를 먼저 실행하고, `OSC 133;A`, `OSC 7;file://localhost/<path>`, 프롬프트 텍스트, `OSC 133;B` 출력).
  - Unix bash: `$?`를 보존하면서 `PROMPT_COMMAND` 앞에 `OSC 133;A` + `OSC 7` 추가.
  - Unix zsh: `ZDOTDIR`를 `~/.cache/dlite-loom/zsh` 래퍼로 지정하여 사용자 `LOOM_ZDOTDIR`를 로드(source)하고 `ZDOTDIR`를 복원한 뒤 `precmd_functions`에 `__loom_precmd` 추가.
  - Unix fish 4+: 네이티브 OSC 133 / OSC 7 사용.
  - 마크가 오지 않는 셸(`ShellState.seen == false`): `shell_prompt`는 항상 false, 링크 기준 폴더는 PowerShell `PS <path>>` 프롬프트에서만 읽음.
- **종료 (Drop):** `LocalShell::drop`에서 `child.kill()` + `child.wait()` 호출.

---

---

## 5. VT 엔진과 프레임 (`modules/terminal`)

### 5.1 `shell_marks::Scanner` (`shell_marks.rs`)
- `alacritty_terminal`로 넘어가기 **전에** `OSC 133;A` (`Mark::Prompt`), `OSC 133;B` (`Mark::Input`), `OSC 133;C|D` (`Mark::Command`), `OSC 7;file://...` (`Mark::Directory`)를 제거(그렇지 않으면 `alacritty_terminal`이 이를 버림).
- 그 외 모든 이스케이프 시퀀스는 유지 (`OSC 0` 타이틀, `OSC 8` 하이퍼링크 포함).
- 읽기 경계에 걸쳐 분할된 시퀀스는 `Scanner.carry`에 최대 `LIMIT = 4096` 바이트까지 버퍼링하며, `LIMIT`를 초과한 미종료 시퀀스는 일반 출력으로 플러시.

### 5.2 `Frame::capture` (`display.rs`)
- `-(history as i32)..screen_lines as i32` 범위를 순회. `Flags::WRAPLINE`이 없는 행은 끝의 스타일 없는 기본 배경 공백을 제거.
- `(fg, bg, flags - WRAPLINE, hyperlink)`가 같은 연속 셀을 `Run { text, width, fg, bg, style, link }`로 병합:
  - `fg`/`bg`: `term.colors()` → `display::palette()`로 `#rrggbb` (`Flags::INVERSE` 시 반전).
  - `style: u16`: `1=BOLD`, `2=ITALIC`, `4=ALL_UNDERLINES`, `8=DIM`, `16=STRIKEOUT`.
  - `WIDE_CHAR`는 `width += 2`, 스페이서 셀은 건너뜀.
- `links::annotate` (`display/links.rs`): `OSC 8` 및 정규식으로 찾은 URL·파일 경로 기준으로 `Run`을 분할. 상대 경로는 `Directory`(OSC 7, 없으면 PowerShell `PS <path>>` 프롬프트) 기준으로 해석. `javascript:` 등 허용 외 스킴 제외.
- `scrolled()`: `SHIFT_WINDOW = 32` 행 비교로 밀려난 스크롤백 수를 계산해 단조 증가하는 `Frame.first` 유지.
- `Frame.shell_prompt`: 셸이 마크한 프롬프트가 떠 있고 명령이 실행 중이 아님(입력 Enter 시 즉시 false, 다음 `OSC 133;A`에서 true). 터미널 탭에 명령을 한 번 입력할 때(어댑터 설치) 이 값을 기다린다.
- `mouse_start`: 프로그램이 마우스를 받는 동안 좌표 기준 행.

---

## 6. 델타 프로토콜과 전송

### 6.1 리비전 델타 (`terminal_frame`, `terminal_rest`)
- 캡처는 `dirty`일 때만 수행하고, 직전 프레임과 다를 때만 전역 `AtomicU64`에서 새 `revision`을 받는다.
- `terminal_frame { tab, revision }`: `revision == 현재`면 `null`, 리더가 가진 프레임이 직전 리비전이면 `TerminalUpdate { revision, prefix, frame }`(앞쪽 동일 행 생략), 그 외(0 포함)는 전체 화면.
- `terminal_rest { tab, revision }`: 새 출력·미종료 동기화 갱신이 없고 화면이 리더의 리비전 그대로면 `true`를 반환하고 다음 출력(또는 셸 종료) 때 `terminal-wake`(data: 탭)를 1회 발행. 다른 리더가 먼저 캡처해 리비전이 앞서 있으면 `false`.

### 6.2 와이어 프로토콜 (`integrations/web_host`, `integrations/rtc_host`)
- **핸드셰이크:**
  - 클라이언트 → `{"t":"hello","protocol":2,"credential":string|null}` (타임아웃 `HELLO_WAIT = 10s`)
  - 호스트 → `{"t":"welcome","versions":{"app":s,"protocol":2,"asset":s},"principal":...,"rejected":bool}` 또는 `{"t":"incompatible","versions":...}` + 종료 코드 `4009`
- **RPC 및 이벤트:**
  - 클라이언트 → `{"t":"call","id":n,"name":s,"args":{...}}`
  - 호스트 → `{"t":"reply","id":n,"ok":...}` | `{"t":"reply","id":n,"err":...}`
  - 호스트 → `{"t":"event","name":"terminal-wake"|"settings-changed","data":...}`
- **권한 테이블 (`app/host/src/lib.rs`):**
  - `Scope::View`: `terminal_frame`, `terminal_rest`
  - `Scope::Manage`: `terminal_start`, `terminal_input`, `terminal_close`, `terminal_link`
- **종료 코드 (Close Codes):** `4001` (`CLOSE_REVOKED`), `4008` (`CLOSE_SLOW` / 재동기화), `4009` (`CLOSE_INCOMPATIBLE`), `1001` (종료), `1008` (잘못된 hello), `1013` (혼잡/busy).
- **WebRTC 프레이밍 (`rtc_host`):** `0x01`(후속 청크 있음) 또는 `0x00`(최종 청크)을 접두사로 붙인 `PIECE = 16383` 바이트 바이너리 청크. 종료 프레임은 `{"t":"closed","code":N}`으로 전송.

---

## 7. 입력 인코딩 및 중재 (`input.rs`, `lib.rs`)

- **쓰기 점유 (`Hold`):** 가장 최근의 `Writer::Desktop | Writer::Device(id)`에게 `HOLD = 5s` 동안 입력 권한을 주며, 다른 작성자는 `Err("held")`. `Input::Resize`는 점유와 무관.
- **실시간 `TermMode` 기준 인코딩:**
  - `Text`/`Paste`/`Submit`: `len > 65536`이거나 `\n`, `\r`, `\t` 이외의 제어 문자가 포함되면 거부(`Err("unsafe")`); `!BRACKETED_PASTE` 상태에서 멀티라인 입력 거부(`Err("multiline")`); `BRACKETED_PASTE` 상태에서는 `\x1b[200~...\x1b[201~`로 감쌈(`Text` 및 ASCII 숫자로만 구성된 `Submit` 제외); `Submit`은 `\r` 또는 `\x1b[13u` (`REPORT_ALL_KEYS_AS_ESC`) 추가.
  - `Key`: `APP_CURSOR` (`O` vs `[`), Kitty `DISAMBIGUATE_ESC_CODES` / `REPORT_ALL_KEYS_AS_ESC` (`\x1b[<code>;<mod>u`), Shift+Tab (`\x1b[Z`), Ctrl/Alt 바이트 지원.
  - `Click` / `Wheel`: `MOUSE_MODE` (`SGR_MOUSE` `\x1b[<btn;x;yM/m`, `UTF8_MOUSE`, 또는 X10) 필요; `Wheel`은 `ALT_SCREEN | ALTERNATE_SCROLL` 하에서 `ArrowUp`/`ArrowDown`으로 폴백.
- **순서 보장:** Writer OS 스레드 하나가 사용자 입력과 `Replies`(VT 응답)를 `write_all` + `flush`로 순차 기록.

---

## 8. 프론트엔드 (`ui/screens/session/`)

- **적응형 폴링 (`state/useTerminalSession.ts`):** 입력 후 `400ms` 동안 `16ms`, 표시 중 `50ms`, 숨김 상태 루프 `300ms` / 읽기 `HIDDEN_READ_MS = 1000ms`. 숨김 탭은 `terminal_rest`가 `true`면 `terminal-wake` 또는 탭 활성화까지 읽기를 멈춤. 출력 텍스트를 선택하는 동안은 화면 갱신을 건너뜀.
- **IME 및 입력 큐 (`imeInput.ts`, `state/inputQueue.ts`):**
  - `composing || e.isComposing || e.keyCode === 229`인 동안 `keydown` 차단; 종료 키(`Enter`, `Tab`, `Escape`, 방향키)를 `e.code` 기준으로 기록해 두었다가 조합 종료 후 `keydown`이 발생하지 않으면 `30ms` 뒤 재전송.
  - 비동기 `terminal_input` 호출 직렬화; 연속된 일반 `Text` 청크를 최대 `4096`자까지 병합; `pending >= 64` 시 거부.
- **렌더링 (`terminal/TerminalSurface.tsx` + `grid/Line.tsx`·`FitSheet.tsx`):** 고정폭 그리드, `--cursor-row`/`--cursor-column` 커서, 비 ASCII 런은 `Intl.Segmenter`로 1셀/2셀 박스 배치, 숨은 `<textarea>`가 IME 후보 창과 preedit를 위해 커서를 따라감. 모바일은 열 전체를 화면 폭에 맞춰 축소(`fitScale`)하고 포인터 좌표를 셀로 환산(`terminalCell`).

---

## 9. 버퍼·큐·제한

| 컴포넌트 | 버퍼 / 구조체 | 상한 / 용량 | 오버플로우 / 퇴거 정책 | 동시성 / 락 |
| --- | --- | --- | --- | --- |
| `Console` | 세션 맵 | `MAX_SESSIONS = 64` | `Err("sessions")`로 거부 | `Mutex<HashMap<String, Arc<Mutex<Session>>>>` (조회 전용) |
| Reader 스레드 | 읽기 청크 버퍼 | `[0u8; 16384]` (16 KiB) | 즉시 `Engine::feed`로 소비 | 세션당 전용 OS 스레드 |
| `shell_marks::Scanner` | `carry` | `LIMIT = 4096` B | 상한 초과 시 일반 출력으로 플러시 | `Mutex<Engine>` 내부 |
| `alacritty_terminal::Term` | 활성 그리드 + 스크롤백 | `10..=320` × `3..=120` + `HISTORY_LIMIT = 512`행 | 링 퇴거; `Frame.first`로 추적 (`SHIFT_WINDOW = 32`) | `Arc<Mutex<Engine>>` |
| PTY Writer 채널 | `sync_channel<Vec<u8>>` | `64`개 항목 | 사용자 입력: `try_send` → `Err("busy")`; `Replies`: 블로킹 `send` | 세션당 전용 OS 스레드 |
| `web_host` | 연결당 송신 큐 (`mpsc`) | `SEND_QUEUE = 256` 프레임 | `try_send` 에러 → `CLOSE_SLOW (4008)`로 연결 해제 | 연결당 Tokio 태스크 |
| `web_host` | 전역 연결 / 동시 처리 / 메시지 | `64`개 연결, 연결당 `32`개 호출 (`Semaphore`), `16 MiB` 메시지 | `503`/`1013`, `Err("BUSY")`, 프레임 거부 | `Mutex<Vec<Conn>>` + `Semaphore` |
| `rtc_host` | 피어 / 청크 / 수신함 | `MAX_PEERS = 16` (키당 1개), `PIECE = 16383` B, `INBOX = 64`, `16 MiB` 재조립 | 새 offer가 동일 키 교체; 오버플로우 시 드롭 | 피어당 Tokio 태스크 |
| `ui` (`inputQueue`) | 대기 중인 RPC 쓰기 / 텍스트 병합 | `pending < 64`, 병합 ≤ `4096`자 | `"busy"` 에러로 거부 | JS 단일 스레드 Promise 체인 |
