# DliteLoom — 공식 ACP Rust SDK 기반 에이전트 통합 마이그레이션 계획서

> **상태:** Phase 4 완료 (Codex 프롬프트 실측·화면 수동 확인은 사용자 확인 대기) — Phase 5 착수 대기
> **참고 문서:** [acp-rust-sdk-reference.md](acp-rust-sdk-reference.md) (공식 ACP Rust SDK API·스키마 로컬 레퍼런스)
> **목적:** 모든 공식 지원 AI 에이전트를 공식 ACP(Agent Client Protocol) Rust SDK(`agent-client-protocol`) 기반으로 통합하고, 기존 PTY 파이프라인은 일반 터미널·로컬 셸 실행 전용으로 단순화한다.
> **운영 규칙:** 별도 지시에 따라 한 Phase씩 구현·검증하며, 완료된 체크박스를 갱신하고 현장 발견 사항에 맞춰 이 문서를 최신 상태로 유지한다.

---

## 1. 현황 조사 요약 및 제약 사항

### 1.1 공식 ACP 생태계 (조사 기준)

- **공식 Rust SDK:** `agent-client-protocol` (`features = ["process"]`, `AcpAgent` / `AcpAgentConfig`, `Client::v1()`, `ConnectionTo`) + `agent-client-protocol-schema`.
  - 표준 라이프사이클: `initialize` → `session/new` / `session/load` (capability `loadSession` 확인) → `session/prompt` → `session/cancel` / `session/request_permission` / `session/set_config_option`.
  - 표준 관측: `session/update` (`agent_message_chunk`, `tool_call`, `tool_call_update`, `plan`, `usage_update` 등) 및 `UsageUpdate` (`used`, `size`, `cost`, `_meta`) · 턴 토큰 메트릭 (`inputTokens`, `outputTokens`, `cachedReadTokens`, `cachedWriteTokens`, `thoughtTokens`).
- **공식 ACP Registry:** `agentclientprotocol/registry` (`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`). 에이전트별 배포 방식(네이티브 바이너리 / npm / GitHub Release)과 인증 방식 메타데이터 제공.

### 1.2 핵심 에이전트별 ACP 지원 및 제약

| 에이전트 | ACP 진입점 | 계정·구독·환경 보존 | 세션 재개 / 캐시 프리픽스 | 확인 필요 / 제약 사항 |
| --- | --- | --- | --- | --- |
| **Antigravity (`agy`)** | 네이티브 `agy acp` 내장 | 로컬 `agy` 로그인·프로젝트 설정·스킬·MCP 그대로 사용 | `session/load` 기반 네이티브 재개 (비침해) | `agy acp`의 `loadSession`·`set_config_option`·`usage_update` 실제 advertised capabilities 사전 프로빙 필요 |
| **Claude Code** | 공식 어댑터 `@agentclientprotocol/claude-agent-acp` | 로컬 Claude Code 구독 로그인 우선 상속(API 키 불필요), `CLAUDE.md`·스킬·MCP 보존 | 어댑터가 Claude 네이티브 세션 ID·재개 경로 사용 | Node/어댑터 실행 파일 준비·버전 호환성 관리, 어댑터가 `cachedReadTokens` 및 `effort` config option을 노출하는지 검증 필요 |
| **Codex** | 공식 어댑터 `@agentclientprotocol/codex-acp` | 로컬 Codex App Server·구독 인증·`AGENTS.md`·샌드박스·MCP 상속 | 어댑터가 Codex 네이티브 세션 재개 사용 | Windows 환경 stdio/서브프로세스 종료 안정성 및 `usage_update` 노출 범위 검증 필요 |
| **기타 레지스트리 에이전트** | ACP Registry 항목 (`gemini`, `opencode`, `goose` 등) | 각 에이전트 네이티브 인증·설정 유지 | `capabilities.loadSession` 유무에 따라 능력 기반 지원 | 모든 에이전트가 `usage_update`·`set_config_option`을 제공하지 않으므로 관측값/미지원 명시적 구분 필수 |

### 1.3 불변 원칙 (마이그레이션 전 구간 적용)

1. **캐시 프리픽스 비침해:** DliteLoom이 기본 시스템 프롬프트·도구를 임의 주입하거나, 재개 시 과거 대화를 프롬프트로 재주입·요약·재구성하지 않는다.
2. **네이티브 환경 보존:** 사용자의 기존 CLI 구독 로그인, 프로젝트 설정(`CLAUDE.md`/`AGENTS.md`), 스킬, MCP 서버 구성을 그대로 상속한다.
3. **사용자 제어 가능한 에이전트 파이프라인 (DliteLoom 철학):** ACP 통합으로 에이전트별 유지보수는 간결하게 유지하되, 세션 생명주기·프롬프트 큐·권한 승인·취소·모델/설정 전환·역할/스킬 진입점·향후 사용자 정의 노드/스크립트/멀티 에이전트 오케스트레이션을 사용자가 투명하게 제어할 수 있는 구조를 지향한다.
4. **터미널의 역할 축소:** 기존 TUI/터미널(`modules/terminal` + `TerminalSurface`)의 완성도는 살리되, 에이전트 실행기 역할은 ACP로 이관하고 **일반 로컬 명령어 입출력·셸 실행 전용 도구**로 축소한다.
5. **관측 정직성:** 어댑터가 제공하지 않는 Usage·Context·Cache Hit·만료 시각을 추정치로 채우지 않는다(관측값 / 미지원 구분).
6. **로컬 우선 및 기존 전송 유지:** `loom_host` + `Link`(WS/WebRTC) + 기존 `ChatView` UX와 원격 기기 동기화를 유지한다.

### 1.4 선행 작업분 정리 방침 (클린 스타트)

PTY 기반 에이전트 세션 영속화·JSONL 역공학 변경분은 커밋에 남기지 않고 모두 되돌려, 본 계획서([acp-migration-plan.md](acp-migration-plan.md))와 SDK 레퍼런스([acp-rust-sdk-reference.md](acp-rust-sdk-reference.md))만 남긴 깨끗한 상태에서 Phase 0을 시작한다.
선행 검증 과정에서 확보한 영속화·크래시 복구 불변식(Phase 2 참고)과 `core/storage_io` 원자적 파일 유틸리티는 Phase 1~2 구현 시 깔끔하게 다시 도입한다.

### 1.5 확정된 설계 결정

1. **탭 모델 (사용자 결정):** 사이드바 탭은 `Tab.kind: agent | terminal` 두 종류다.
   - **에이전트 탭:** ACP 세션 1개. 하위 워커 탭(`Tab.parent`)은 에이전트 탭 아래에만 붙는다. 기존 채팅 UI(`ChatView`·`Composer`·`StartPanel`·`ModelPicker`)를 보존·재사용한다.
   - **터미널 탭:** 에이전트 탭과 같은 트리 계층의 일반 셸. 프로젝트 루트에서 시작하고 명령어 입출력 인터페이스만 제공한다(채팅 보기·에이전트 실행·하위 워커 없음). 사용 가능하되 권장 경로는 아니다.
   - 한 세션을 채팅/터미널로 번갈아 보는 기존 토글은 제거한다.
2. **채팅 항목 타입 신설:** 기존 `ChatEntry`는 터미널 행(`rows`·`shape`·`line`·`heading`) 기반이라 ACP 구조화 이벤트에 맞지 않는다. 제네릭 봉투(`ChatHistory`·`ChatCursor`·`ChatUpdate`)만 재사용하고, 항목은 구조화 타입(`AgentEntry`: user·message·thought·tool_call·plan)을 `modules/agent_session` 안에 둔다(작성자가 그 모듈 하나뿐이므로 7-7). 행 기반 `ChatEntry`는 Phase 4에서 제거한다.
3. **폴링 → 이벤트 깨우기:** ACP는 푸시이므로 `agent-changed(tab)` 이벤트(33ms 병합)로 리더를 깨우고 리더는 `ChatCursor`로 델타를 읽는다. 16~50ms 화면 폴링은 터미널 탭에만 남는다(6-8).
4. **계약 형태:** SDK `process` 피처는 tokio가 아닌 `async-io`/`async-process` 기반이다. 계약은 `Link`·`PushTransport`처럼 `impl Future`만 반환하고, 이벤트는 모듈이 구현하는 sink 트레이트로 받으며, 권한 요청은 요청 id로 회신한다(4-8: 런타임 가정 없음).
5. **모델 목록 시점:** `configOptions`는 `session/new` 이후에만 알 수 있다. 시작 패널은 에이전트별 마지막 세션의 `configOptions` 캐시를 보여주고, 선택값은 `session/new` 직후 첫 프롬프트 전에 `set_config_option`으로 적용한다. 이것이 `agent-launch.json` 정적 카탈로그를 대체한다.
6. **Registry 원격 조회 연기:** Phase 1은 내장 엔트리(`agy`, `claude`, `codex`)와 사용자 지정 어댑터만 사용하고, 원격 `registry.json` 조회는 Phase 5에서 필요 시 도입한다(10-5).
7. **`Agent` 열거형 유지:** 쿼터(`QuotaSource`)의 에이전트 단일 목록으로 유지하고, ACP 엔트리는 문자열 키로 대응한다.

---

## 2. FSA v2 기준 구조 정련 (Keep / Add / Replace / Remove)

| 구분 | 대상 영역 | 책임 변화 |
| --- | --- | --- |
| **유지 (Keep)** | `core/contract` (`Link`, `Access`, `ChatTurn`/`ChatEntry`/`ChatCursor`, `QuotaSource`, `Repository`, `Settings`), `core/storage_io`, `core/policy`, `app/host`, `integrations/web_host`, `rtc_host`, `modules/workspace`, `remote_access`, `push`, `quota`, `git`, `skill_bake` | 기존 전송·권한·워크스페이스·원격·로컬 저장 경계 그대로 유지 |
| **단순화 유지 (Keep & Slim)** | `modules/terminal`, `integrations/local_shell`, `ui/screens/session/terminal/TerminalSurface.tsx` | **터미널 탭 전용 일반 명령어 입출력·로컬 셸 실행**으로 역할 축소(§1.5-1). 검증된 VT 그리드 렌더링(`alacritty_terminal`), `OSC 133`/`OSC 7`, 링크·드롭 인용·입력 큐만 유지하고 에이전트 실행/채팅 투영 책임은 모두 제거 |
| **신설 (Add)** | `integrations/acp_runtime` | 공식 `agent-client-protocol` SDK(`AcpAgent`/`AcpAgentConfig`) 래핑, stdio 프로세스 관리, 내장 어댑터 엔트리·Windows `PATHEXT` 실행 파일 해석 |
| **변경 (Change)** | `modules/workspace`, `ui/shell/sidebar` | `Tab.kind: agent \| terminal` 추가. 터미널 탭은 부모·자식 없음(정규화 시 강제), 워커는 에이전트 탭 아래에만 |
| **신설 (Add)** | `modules/agent_session` | 에이전트 세션 정체성, Warm/Cold 영속화(`turns.jsonl`/`meta.json`), 세션별 프롬프트 큐, 취소(`session/cancel`), 권한 승인 상태 머신, 공용 관측(`UsageUpdate`·컨텍스트·캐시·마지막 응답 시각), 구조화 `ChatStore` 발행 |
| **대체 후 제거 (Replace → Remove)** | `integrations/agent_sessions` (`AgentLogs`), `modules/terminal` 내 `launch.rs`·`display/startup.rs`·`display/chat.rs`·`reports.rs`·`persist.rs`·`assets/agent-launch.json`·`assets/terminal-patterns.json` | 에이전트별 JSONL 역공학, ANSI 화면 휴리스틱(메뉴·에코·스피너·접기), 타이핑 기반 `/model` 전환, `BRACKETED_PASTE` 보고서 백업/복원 로직을 ACP 표준 이벤트로 대체 후 제거 |

---

## 3. 단계별 마이그레이션 계획

### Phase 0: ACP SDK·어댑터 현장 프로빙 및 프로토콜 경계 확정

> **목적:** 구현 전 실제 설치 환경(Windows)에서 `agent-client-protocol` Rust SDK와 3대 에이전트(`agy acp`, `claude-agent-acp`, `codex-acp`)의 실제 capabilities·인증·세션 재개·관측 필드를 실측하여 가정 오류를 제거한다.

- [x] `agent-client-protocol` / `agent-client-protocol-schema` 최신 안정 버전 및 `process` feature(`AcpAgent`, `AcpAgentConfig`)의 Windows tokio 호환성 확인
- [x] `agy acp`, `@agentclientprotocol/claude-agent-acp`, `@agentclientprotocol/codex-acp`의 `initialize` 응답 실측 (`loadSession`, `promptCapabilities`, `mcpCapabilities`, `authMethods`)
- [x] 3대 에이전트에서 로컬 구독 인증 상속, 스킬 로드 여부 확인 (Codex는 인증 상속만 — `session/new` 성공)
- [x] `session/new` → `session/prompt` → 프로세스 종료 → `session/load` 왕복 시 캐시 프리픽스 비침해 및 히스토리 리플레이 이벤트 형식 확인 (agy·claude)
- [x] SDK 피처 `unstable_end_turn_token_usage`·`unstable_quota`·`unstable_session_options` 실측 (agy·claude)
- [x] `session/set_config_option`, 목록 외 모델명 수락/거절, `session/cancel`, `session/request_permission`, `UsageUpdate`/`cachedReadTokens` 매트릭스 기록 (agy·claude)
- [ ] Codex 프롬프트 의존 항목(프롬프트·재개·캐시·취소·권한·전환) — 사용량 회복 후 동일 프로브로 실행
- [x] 비정상 종료(호스트 강제 종료) 시 어댑터 고아 프로세스 — 호스트 강제 종료 후 `npx.cmd → cmd → node → node` 트리와 `agy`가 모두 stdin EOF로 스스로 종료(고아 0건). Job Object 불필요
- [x] 위 실측 결과를 바탕으로 이 계획서의 Phase 1~5 세부 항목 및 제약 조건 갱신

#### Phase 0 실측 결과 (2026-12-16, Windows 11, 프로브: SDK 기반 원시 JSON 기록)

**환경:** `agent-client-protocol 5.9.0` + `agent-client-protocol-schema 1.25.0`, `agy 1.5.31`, `claude-agent-acp 0.118.0`(Claude Code 2.1.348), `codex-acp 2.16.0`(codex-cli 0.177.4), `gemini-cli 0.73.0`.

| 항목 | Antigravity (`agy acp`) | Claude (`claude-agent-acp`) | Codex (`codex-acp`) |
| --- | --- | --- | --- |
| 기동 → `initialize` | 0.2s | 1.9s (npx 캐시 후), 첫 다운로드 13.8s | 7.9s (첫 다운로드) |
| `session/new` | 2.2s | 1.9s | 1.5s |
| 인증 상속 | 로컬 Google 로그인 그대로 | 로컬 구독 그대로(`authMethods` 비어 있음) | 로컬 ChatGPT 로그인 그대로 |
| `loadSession` | ✅ | ✅ | ✅ (advertised, 재개 미실측) |
| `session/load` 리플레이 | `user_message_chunk`/`agent_message_chunk`가 **load 응답 전에** 도착, 이후 `available_commands`·`usage_update`·`session_info_update` | 동일. 취소된 턴은 `user_message_chunk "[Request interrupted by user]"`로 리플레이됨 | 미실측 |
| 재개 후 캐시 | `cachedReadTokens` 7488 (보존) | `cachedReadTokens` 28727 / 29748 (보존) | 미실측 |
| `configOptions` | `model`·`thought_level`·`mode` | `model`·`effort`·`fast`·`mode` | `model`·`reasoning_effort`·`fast-mode`·`mode`·`collaboration_mode` |
| 목록 외 모델명 | 거절 `-32602 "Unknown model ID"` | 실재 ID(`claude-opus-5-5`)는 **수락**(별칭 `opus`로 해석), 미존재는 `-32602` | 미실측 |
| effort 범위 외 값 | `-32602` (모델별 허용 목록) | `-32602` | 미실측 |
| 전환 후 옵션 집합 | `config_option_update` 알림 + 응답에 전체 목록 | 응답에 전체 목록, **모델에 따라 옵션 집합이 바뀜**(sonnet 선택 시 `fast` 사라짐) | — |
| `session/cancel` | 즉시 `stopReason: cancelled` | 즉시 `cancelled` (응답 `usage`는 0, `_meta.quota.model_usage`에 실제 값) | 미실측 |
| `request_permission` | `default` 모드에서도 **요청 없이 실행** — 사용자 agy 권한 설정을 따름 | 요청 옵션 `allow_once`/`allow_always`/`reject_once`. 취소 시 도구 `failed` 후 턴 계속 | 미실측 |
| `usage_update` | `used`/`size`(1,048,576), `_meta.antigravity.turnUsage` | `used`/`size`, `cost`(USD). **`size`가 800k↔1M으로 흔들림** | 미실측 |
| 턴 토큰 (`PromptResponse.usage`) | ✅ input/output/thought/cachedRead/cachedWrite | ✅ input/output/cachedRead/cachedWrite (+`_meta.quota.model_usage` 모델별) | 미실측 |
| 계정 쿼터 | 없음 | `usage_update._meta._claude/rateLimit`에 5h·7d `utilization`·`resetsAt` | `agentCapabilities.quota` advertised, 미실측 |
| 네이티브 명령/스킬 | `available_commands_update` 14개(사용자 커스터마이즈 포함) | 58개(사용자 스킬·플러그인 포함) | 미실측 |
| 기타 | 도구 경로가 `/C:/...` 형태로 오기도 함 | 첫 `tool_call`의 `rawInput`이 비어 있고 `tool_call_update`로 채워짐 | `authMethods`: api-key·chat-gpt |

**Gemini CLI:** `initialize` 성공 후 `session/new`가 `-32000 Authentication required`(개인 티어 지원 종료 안내)로 거절 → 내장 엔트리에서 제외. 인증 필요 진단 경로의 실측 사례로 사용한다.

**설계에 반영한 결론**

1. **Windows 실행 파일 해석:** SDK `process`는 `.cmd`를 찾지 못한다(`npx` → `program not found`, `npx.cmd`는 성공). `acp_runtime`은 `PATHEXT` 기반으로 실행 파일을 직접 해석해 넘긴다.
2. **런타임:** SDK 프로세스 전송은 `async-io`/`async-process`이지만 tokio 런타임 안에서 문제없이 동작했다. 호스트는 tokio 유지.
3. **옵션은 `category`로 매핑:** effort의 id가 에이전트마다 다르다(`thought_level`/`effort`/`reasoning_effort`). UI·캐시는 `category`(`model`·`thought_level`·`mode`·`speed`)로 의미를 정하고 전송은 해당 옵션의 `id`로 한다. 옵션 집합은 모델 전환 때마다 응답 전체로 교체한다.
4. **사용자 직접 입력 모델명:** `set_config_option`으로 그대로 보내고 `-32602` 메시지를 그대로 안내한다(Claude는 목록 밖 실재 ID 수락 확인).
5. **리플레이 경계:** `load` 응답 전에 도착한 `user/agent_message_chunk`는 리플레이로 간주한다. 로컬 `turns.jsonl`이 있으면 버리고, 없으면 그것으로 시드한다.
6. **컨텍스트 창 표시:** `size`가 흔들리므로 마지막 값을 표시하되 턴 종료 시점 값을 기준으로 한다.
7. **권한:** 권한 요청 유무는 에이전트·사용자 설정에 달려 있다. UI는 요청이 올 때만 띄우고, 모드(`mode` 옵션)를 세션 헤더에 노출한다.
8. **계정 쿼터:** Claude는 `_claude/rateLimit`로 5h·7d를 준다. 기존 `modules/quota`를 유지하되, 세션 중에는 이 관측값을 보조 신호로 쓸 수 있다(Phase 5 검토).
9. **명령 팔레트:** `available_commands_update`로 네이티브 슬래시 명령·스킬 목록을 받으므로 Composer의 `/` 자동완성 근거로 쓴다(정적 목록 불필요).

> **Codex 보류:** 2026-12-16 기준 Codex 사용량 소진. 무비용 단계(`initialize`·`session/new`·`configOptions` 조회)만 실측하고, 프롬프트가 필요한 항목은 같은 프로브에 준비해 두었다가 사용량 회복 후 실행한다.

**검증 기준:** 3대 에이전트 각각에 대해 실측된 capabilities·제약 표가 이 문서에 기록되어 있고, 추측에 의존한 설계 항목이 0건일 것.

---

### Phase 1: `core/contract` 계약 정의 및 `integrations/acp_runtime` 구축

> **목적:** SDK 타입이 모듈로 누수되지 않도록 FSA 계약을 정의하고, 공식 ACP Rust SDK 기반 단일 런타임 어댑터와 Registry 해석기를 구축한다.

- [x] `core/contract`에 `#![no_std]`(alloc 없음) 에이전트 런타임 계약 추가: `AgentRuntime::connect`, `AgentHandle`(`new_session`·`load_session`·`prompt`·`cancel`·`set_option`·`answer`), `AgentSink`(모듈이 구현), `AgentUpdate`(Chunk·Tool·Plan·Usage·Options·Commands·Title·Permission·Ended), `AgentCapabilities`, `ConfigOption`/`ConfigValue`(`category`로 의미 구분), `TurnEnd`/`TurnUsage`/`StopReason`, `AgentError`(Missing·SignedOut·Refused·Ended·Failed). `impl Future` 반환만, 실행 런타임 가정 없음(§1.5-4)
  - 계약은 빌린 뷰(`&'a str`, `&'a [..]`)만 전달하고 소유·보관은 모듈이 한다. 뷰가 렌더링만 하는 값(도구 호출 내용·plan·비텍스트 블록)은 ACP 원문 JSON 문자열로 넘겨 SDK 타입 계층을 복제하지 않는다
  - `SessionMetrics`(누적 관측 상태)는 런타임이 아닌 모듈의 상태이므로 Phase 2에서 `agent_session`이 `Usage` 업데이트와 `TurnEnd.usage`로 조립한다
- [x] 구조화 채팅 항목 `AgentEntry` — 작성자가 `agent_session` 하나뿐이라 contract가 아닌 모듈 소유로 결정(7-7), Phase 2로 이동
- [x] `integrations/acp_runtime` 크레이트 신설 및 루트 `Cargo.toml` 등록 (SDK `=5.9.0`, `process`·`unstable_end_turn_token_usage`)
- [x] `AcpAgent` / `AcpAgentConfig` 기반 서브프로세스 기동·종료 및 `Client.v1()` 연결 태스크 구현. 핸들을 놓으면 연결이 닫히고 SDK가 프로세스를 정리. 별도 프로세스 트리 정리 코드 없음(Phase 0 강제 종료 실측)
- [x] 내장 기본 엔트리(`antigravity`=`agy acp`, `claude`=`claude-agent-acp`, `codex`=`codex-acp`) + 키 단위 사용자 지정 어댑터 교체·추가, `PATHEXT` 기반 실행 파일 해석. Gemini는 Phase 0 결과(개인 티어 거절)로 제외 (원격 Registry 조회는 Phase 5, §1.5-6)
- [x] 어댑터 미설치·실행 불가는 `Missing`, 인증 필요(-32000)는 `SignedOut(메시지)`, 거절(-32602)은 `Refused(메시지)`, 프로세스 종료는 `Ended`로 반환 (무단 자동 설치 없음: `npx` 경로는 사용자 지정 어댑터로만)
- [x] 에이전트 런타임 단위 테스트: SDK 에이전트 측으로 만든 인프로세스 모의 에이전트(실제 JSON-RPC 연결)로 `initialize`, `new_session`, `load_session`(리플레이 순서), `prompt`(스트리밍·도구 호출·usage), `cancel`(대기 권한 거절 포함), `request_permission`, `set_config_option`(수락·거절), 오류 매핑 검증. 실제 `agy acp`·`npx` 해석은 `#[ignore]` 실기 테스트

**검증 기준:** `cargo test -p loom_contract -p acp_runtime` 통과, 모의 ACP 서버 및 실제 `agy acp` 1회 핸드셰이크·세션 생성·취소 동작 확인, `modules/*`가 `agent-client-protocol` 크레이트에 직접 의존하지 않음.

> **검증 결과 (2026-12-16):** `cargo test -p loom_contract -p acp_runtime` 15건 통과(반복 실행 동일, 즉시 종료하는 어댑터 프로세스가 연결을 끝내는 경로 포함), `cargo test -p acp_runtime -- --ignored`로 실제 `agy acp` 핸드셰이크·세션 생성·턴 취소(`Cancelled`) 및 `npx` → `npx.cmd` 해석 통과, `cargo check --workspace`·`cargo clippy` 경고 0, `cargo tree -i agent-client-protocol` 의존자는 `acp_runtime` 하나.

---

### Phase 2: `modules/agent_session` 코어 엔진 및 Warm/Cold 세션 보존

> **목적:** PTY와 독립된 에이전트 세션 관리 모듈을 구축하고, 구조화 채팅 이력·프롬프트 큐·권한 승인·취소·관측 메트릭·Warm/Cold 영속화를 구현한다.

- [x] `modules/agent_session`(`loom_agent_session`) 크레이트 신설 — 의존성 `core/contract`·`core/policy`·`core/storage_io`(+ serde·tokio)만. 테스트도 계약만 구현한 가짜 런타임을 써서 SDK와 무관
- [x] 세션 정체성(탭 id)·Warm 실행 핸들(`Arc<Handle>`, 세션당 워커 태스크 1개)·외부 `session_id`(meta) 분리. 세션별 FIFO 프롬프트 큐(`MAX_QUEUE = 64`, 초과 `BUSY`), 상태 `starting | idle | running | awaiting_permission | cancelling | ended`(`starting`: 연결·세션 열기 중, 이때 보낸 프롬프트는 큐에서 대기)
- [x] 구조화 채팅 항목 `AgentEntry`(user·message·thought·content·tool·plan·end, 모듈 소유) — 메시지 조각은 같은 message id끼리 이어 붙이고, `tool`은 ACP 도구 호출 JSON 필드를 병합(갱신은 바뀐 필드만 덮어씀), `plan`은 최신으로 교체, `end`는 `StopReason`·턴 usage·소요 시간(`stop: None` = 중단됨)
- [x] `AgentUpdate::Usage`·`TurnEnd.usage`·프롬프트 송신/종료 시각으로 `Metrics` 조립
- [x] ACP 업데이트를 `ChatTurn<AgentEntry>` + `ChatStore`(`RwLock<Arc<Published>>`, `ChatCursor` 델타)로 직접 투영(ANSI/VT 파싱 제로). 변경은 33ms에 한 번 스냅샷 게시 후 `wake(tab)` 호출 — 이벤트 이름(`agent-changed`)·전송은 Phase 3 배선
- [x] 에이전트별 마지막 옵션 캐시(`agent-options.json`, `Sessions::cached_options`) 및 `start`의 `settings`를 `session/new` 직후·첫 프롬프트 전에 적용(거절은 `status.error`에 에이전트 메시지 그대로)
- [x] `session/request_permission` 대기(`awaiting_permission`, `answer`로 회신) 및 `cancel` 즉시 중단(대기 권한은 런타임이 일괄 거절, 큐의 프롬프트는 `unsent`로 반환)
- [x] 공용 관측 상태(`Metrics`: context `used`/`size`, cost, 직전 턴 usage(`cached_read` 포함), 송신·응답 시각과 소요 시간 — 미제공은 `None`). 모델·effort는 `status.options`의 `category`로 읽음
- [x] Cold 영속화: `<AppData>/sessions/<tab>/`에 `turns.jsonl`(턴 확정 시 추가, 보관 수의 2배+8 초과 시 컴팩션) + `meta.json`(원자적 교체: 에이전트 키·CWD·외부 `session_id`·`epoch`) + `pending.json`(진행 중 턴, 시작 시와 1초 간격). 다음 턴 id는 저장된 턴에서 계산하므로 `next_turn_id`는 저장하지 않음. 원자적 쓰기는 `core/storage_io::{replace, append_line}`
  - *필수 불변식:* ① `pending.json` 승격 시 `turns.jsonl`에 같은 `id`가 있으면 버림, 중복·찢어진 줄은 제거 후 파일 재작성 ② `close(tab)`은 세션 락 하에 영속화 핸들을 먼저 놓은 뒤 폴더 삭제 ③ 외부 `session_id`는 `valid_external_id`(영숫자·`-_.:`, 128자 이하) 통과 시에만 저장·로드 ④ 복원된 미완료 턴은 `end{stop: None}`으로 확정 턴이 되어 실행 중으로 보이지 않음
- [x] 콜드 복원 및 네이티브 재개: 로컬 턴이 있으면 `load` 리플레이의 대화 업데이트를 무시(`Skip`), 없으면 리플레이로 턴을 만들어 저장(`Seed`). `load` 실패(외부 세션 삭제 등) 시 새 세션으로 이어가고 이력은 유지(`status.resumed = false`)
- [x] 명시적 탭 삭제(`close`: 에이전트 종료 + 폴더 삭제) vs 앱 종료(`close_all`: 에이전트 종료, 진행 중 턴은 `pending.json`으로 남김) 분리. 종료된 에이전트는 `restore`로 재연결

**검증 기준:** `cargo test -p loom_agent_session` 통과 (Warm 재연결, Cold 복원 후 `session/load` 중복 없음, 프롬프트 큐 직렬화, 권한 승인/거부, `cancel`, 크래시/손상 복구, `close` vs `close_all` 회귀 테스트 포함).

> **검증 결과 (2026-12-16):** `cargo test -p loom_agent_session` 15건 통과(6회 반복 동일) — 설정 적용 후 순차 전송·겹침 없음, 첨부 파일, 커서 델타·epoch 교체, 권한 승인, 취소(실행 중·권한 대기 중)와 `unsent`, 설정 거절, 재시작 후 이력 복원·리플레이 중복 없음, 리플레이 시드, 잃어버린 세션의 새 세션 대체, 안전하지 않은 세션 id, 크래시 복구(중복·찢어진 줄·미완료 턴·이미 확정된 pending), `close` vs `close_all`, 종료 후 재연결, 어댑터 미설치. `loom_storage_io`(원자적 쓰기)·`acp_runtime`·`loom_contract` 테스트 통과, `cargo check --workspace`·clippy 경고 0, 실제 `AcpRuntime`이 `Sessions` 경계에 맞는지 별도 컴파일 확인.

---

### Phase 3: `app/host` 배선 및 `ui/` 에이전트 세션 전환 (이중 뷰 분리)

> **목적:** 기존 `Link`(WS/WebRTC) 프로토콜과 UI/UX를 유지하면서, 채팅 에이전트 세션을 `modules/agent_session`으로 전환하고 일반 터미널(`modules/terminal`)과 책임을 명확히 분리한다.

- [x] `app/host`에서 `modules/agent_session` + `integrations/acp_runtime` 조립(`Arc::new_cyclic`로 `agent-changed` 깨우기 연결, 종료 시 `close_all`) 및 권한 표 등록 — View: `agent_registry`·`agent_chat` / Manage: `agent_start`·`agent_resume`·`agent_prompt`·`agent_cancel`·`agent_permission`·`agent_set_config`·`agent_forget_choice`·`agent_add`·`agent_attach`·`agent_link`·`agent_close`
  - `agent_registry`: 에이전트별 설치 여부·설치 명령·사용자 추가 여부 + 에이전트별 마지막 옵션(직접 입력 값 포함)
  - `agent_add`: 사용자가 입력한 프로바이더 = ACP 어댑터 실행 파일 한 단어, `agent-adapters.json`에 저장하고 런타임에 즉시 반영
  - `agent_attach`: 첨부를 프로젝트 `.loom/attachments`에 저장하고 따옴표 없는 경로 반환(프롬프트의 파일 블록으로 전송)
  - `agent_link`: 해당 세션 대화에 실제로 나온 링크·경로만 연다(웹은 브라우저, 파일은 소스 미리보기) — 터미널 링크와 같은 원격 보안 성질
- [x] 세션 상태(`Status`: 상태·오류·옵션·명령·권한 요청·큐·`unsent`·`Metrics`)를 `agent_chat` 읽기 응답에 실어 보냄 — 바뀐 경우에만(`seq` 기준) 포함, 변경 알림은 `agent-changed(tab)` 이벤트(View 권한, 데스크톱·원격 동일)
- [x] `ui/screens/session/` 및 `modules/workspace` 탭 모델 정리:
  - `Tab.kind: agent | terminal`(없으면 agent). 워커는 에이전트 탭 아래에만, 터미널 탭은 부모·자식 없음(백엔드 정규화 + UI 순수 함수 모두). 사이드바에 "새 에이전트"·"새 터미널" 버튼, 탭 종류별 아이콘·삭제 문구. 채팅/터미널 토글 제거
  - 에이전트 탭(`AgentSession.tsx` + `state/useAgentChat.ts`·`agentContext.ts`·`agentRegistry.ts`)과 터미널 탭(`Session.tsx` + `state/useTerminalSession.ts`, 셸 입출력 전용)으로 분리. 채팅 리더는 폴링 없이 `agent-changed` 이벤트 + 커서 읽기
  - 구조화 항목 렌더러(`chat/Message.tsx`): 마크다운 본문(`markdown-it`, 원시 HTML 비활성, 링크는 호스트 경유), 생각(접힘), 도구 호출(상태·제목·위치·diff·출력·입력), plan, 이미지, 턴 끝(멈춘 이유·소요 시간·토큰·캐시), 새 세션 구분선
  - 기존 UX 재사용: `ChatView`(피드·접기 애니메이션·스크롤 고정·상태 표시줄), `Composer`(카드 입력창·첨부 메뉴·미리보기·IME·초안 유지), `StartPanel`(프로젝트·브랜치·역할·모델·시작), `ModelPicker`(3단 시트·단계별 직접 입력), 시작 메뉴 대화상자 디자인 → 권한 요청 대화상자(`PermissionDialog`)
  - 관측 표시: 상태·경과 시간·컨텍스트 사용률·캐시 적중률·마지막 응답 시각(상태 표시줄), 턴별 토큰은 턴 끝 줄
  - `ModelPicker`: 프로바이더(에이전트) | 모델 | effort를 ACP `configOptions`(`category` 기준)로 표시하고, 프로바이더·모델명·effort를 직접 입력 가능. 시작 설정은 종류(`model`·`thought_level`)로 넘겨 에이전트를 처음 실행할 때도 새 모델명을 바로 적용, 에이전트가 받아들인 값은 저장해 다음부터 목록에 표시(빼기 가능), 거절은 에이전트 메시지 그대로 표시
  - 역할(`role: ...`)은 사용자 선택 시 첫 메시지 앞에만, 스킬 진입점(`pointAgentEntry`)은 시작 직전에만 적용. 역할의 모델 노드 모델은 역할 선택 시 에이전트·모델·effort로 미리 선택
  - 어댑터 미설치: 시작 패널·대화 안내에 "터미널에서 설치" → 같은 워크스페이스에 터미널 탭을 열어 설치 명령을 셸 프롬프트가 뜨면 1회 실행(사용자가 누를 때만, 진행 과정이 보임)
  - 외부 세션 재개 실패: 모듈이 대화 기록에 `new_session` 표시 턴을 저장 → 피드에 "새 세션으로 시작했습니다 · 에이전트는 위 대화를 기억하지 못합니다" 구분선(재시작 후에도 같은 자리)
  - `TerminalSurface`는 터미널 탭의 일반 셸 입출력 전용
- [x] 기존 원격 접근·푸시·`workspaces.json` 호환: 명령·이벤트는 기존 `Link` 프로토콜과 권한 표를 그대로 사용(원격 기기 동일 경로), 푸시 변경 없음, `workspaces.json`은 `kind` 기본값으로 기존 탭을 에이전트 탭으로 읽음. 워커 보고(`QueueReport`)는 생산자가 없고 에이전트 간 관계는 메시지 기반 수평 구조이므로 이관하지 않음(보고 배너는 에이전트 탭에서 제거, 백엔드 잔여는 Phase 4에서 삭제)

**검증 기준:** `pnpm typecheck`, `pnpm test`, `pnpm build`, `cargo test -p loom_host` 통과. 데스크톱 및 원격 클라이언트에서 `agy`, `claude`, `codex` 세션 생성·대화·권한 승인·취소·모델 전환·앱 재시작 후 네이티브 재개 동작 확인.

> **검증 결과 (2026-12-16):** `pnpm typecheck`·`pnpm test`(60건)·`pnpm build` 통과, `cargo test -p loom_host -p loom_agent_session -p acp_runtime -p loom_workspace -p loom_contract -p loom_storage_io` 통과, `cargo check -p DliteLoom`·clippy(변경 크레이트 신규 경고 0). 헤드리스 호스트(`serve`) + WebSocket 클라이언트로 실제 경로 확인: `agy`·`claude` 세션 생성 → 대화 → 사용량·비용·캐시 관측 → 호스트 강제 종료 후 재시작 → `agent_resume`으로 네이티브 재개(이전 대화 기억, `cached_read` 12,555 / 17,584) / `claude` 첫 시작에 목록 밖 모델 ID를 종류로 지정해 적용·저장, 미존재 모델 거절 메시지 전달, 프로바이더 추가. **미확인:** 화면에서의 권한 승인·취소·모델 전환 조작과 원격 PWA 동작(사용자 확인), Codex 대화(사용량 소진).

---

### Phase 4: 레거시 에이전트 파이프라인 제거 및 `modules/terminal` 순수화

> **목적:** ACP 전환 완료 후 중복 경로·에이전트별 특수 처리·취약한 휴리스틱 코드를 완전히 제거해 최종 구조를 단순화한다.

- [x] `modules/terminal`에서 에이전트 전용 코드 제거: `launch.rs`, `display/startup.rs`, `display/chat.rs`, `display/archive.rs`, `display/cadence.rs`, `display/layout.rs`, `patterns.rs`, `reports.rs`, `assets/agent-launch.json`, `assets/terminal-patterns.json` 삭제(`persist.rs`는 이미 없음 — 채팅 이력 영속화는 `modules/agent_session` 단일 소유). 입력 종류에서 `Launch`·`Switch`·`StartupKey`·`QueueReport`·`SendReports`·`DismissBackup`·`Expand`·`ChatClick` 제거
- [x] `integrations/agent_sessions`(`AgentLogs`) 및 `core/contract`의 `AgentSessions`·`AgentRun`·`AgentTurn`·`AgentCall`, 행 기반 채팅 타입(`ChatEntryKind`·`ChatOrigin`·`ChatInput`·`ChatEntry`, `ChatUpdate.interaction`), `Agent::launchers`·`from_command` 제거, 루트 `Cargo.toml` 정리. 사용량 조회의 `agy` 실행명은 `agent_quota`가 자체 보유
- [x] `modules/terminal`을 순수 로컬 터미널 에뮬레이터로 정리: `alacritty_terminal` + `OSC 133`(`shell_prompt`)/`OSC 7`(링크 기준 폴더) + 리비전 `Frame` 델타 + 화면에 보이는 링크만 여는 `open_link` + 작성자 점유(`Hold`). 쓰기 채널은 바이트만 전달, 휴면은 리더의 리비전 기준. `loom_policy` 의존 제거
- [x] `app/host`·`ui/` 정리: `terminal_chat`·`terminal_activity`·`terminal_answered`·`terminal_attach`·`agent_catalog`·`save_agent_entry`·`save_agent_choice` 명령과 권한 표 항목, `terminal-patterns.json`·`agent-choices.json` 레코드, `local_shell::set_env`(에이전트 CLI용 환경 변수) 삭제. `terminal_frame`·`terminal_rest`는 `{ tab, revision }`. UI의 행 기반 채팅 보조 함수(`tableCells`·`needsGrid`·`proseContinuations`)와 `Row.aligned` 삭제

**검증 기준:** 워크스페이스 전체 `cargo test`, `cargo check -p DliteLoom`, `pnpm typecheck`, `pnpm test`, `pnpm build` 모두 통과. 코드베이스 내 에이전트별 로그 파서·ANSI 채팅 휴리스틱·중복 세션 관리 경로 0건.

> **검증 결과 (2026-12-16):** 워크스페이스 전체 `cargo test` 통과(`loom_terminal` 16건 포함), `cargo check -p DliteLoom` 통과, clippy 신규 경고 0(기존 `git_cli`·`links.rs` 경고 유지), `pnpm typecheck`·`pnpm test`(56건)·`pnpm build` 통과. 헤드리스 호스트 실측: 터미널 탭 시작 → 셸 프롬프트 표시(`shell_prompt`) → 명령 실행·출력 확인 → 변경 없는 읽기 `null` → 휴면 후 다음 출력에 `terminal-wake` 1회 → 삭제된 명령은 `UNKNOWN`. 코드베이스 내 에이전트별 로그 파서·ANSI 채팅 휴리스틱·중복 세션 경로 0건(`rg` 확인).

---

### Phase 5: 오케스트레이션·확장 경계 정련 및 문서 최종화

> **목적:** ACP 단일 기반 위에서 향후 멀티 에이전트 오케스트레이션(워커 보고·사용자 정의 노드·스크립트 실행)이 자연스럽게 연결되도록 최소 경계를 정리하고 아키텍처 문서를 현행화한다.

- [ ] 멀티 에이전트 워커 보고 및 후속 지시 전달을 `modules/agent_session`의 세션별 프롬프트 큐로 일원화 (PTY 초안 백업/복원 없이 안전 전달)
- [ ] `modules/skill_bake`의 역할·모델 카탈로그가 ACP Registry / `ConfigOption` 메타데이터와 정합되도록 연결 지점 정리
- [ ] 실제 운영 검증 체크리스트 수행 (일반 터미널 회귀, 3대 에이전트 Warm/Cold 복원, 외부 세션 삭제 시 폴백, 원격 기기 재동기화, 비정상 종료 복구)
- [ ] `docs/architecture.md`, `docs/terminal-pipeline.md` (및 필요 시 `docs/agent-session-pipeline.md`)를 최종 구현 기준으로 갱신

**검증 기준:** 모든 아키텍처 문서가 실제 코드·계약·크레이트 구성과 1:1 일치하며, 전체 테스트 및 릴리즈 체크 통과.

---

## 4. 리스크 및 대응 원칙

| 리스크 | 대응 원칙 |
| --- | --- |
| 어댑터(`claude-agent-acp`, `codex-acp`)가 CLI 최신 업데이트와 일시적 비호환 발생 | 공식 `agentclientprotocol/registry` 버전 추적 활용; Phase 4(레거시 제거)는 Phase 3에서 3대 에이전트 실사용 검증 완료 후에만 수행 |
| Windows에서 Node 기반 어댑터 서브프로세스 종료 시 고아 프로세스 잔존 | 실측(Phase 0): 정상 종료·호스트 강제 종료 모두 stdin EOF로 어댑터 트리가 스스로 종료. stdin EOF를 무시하는 어댑터가 확인될 때만 프로세스 트리 정리 추가 |
| 일부 에이전트가 `loadSession` 또는 `UsageUpdate` 미지원 | `AgentCapabilities` 기반 기능 분기. 미지원 시 DliteLoom 표시 이력·CWD만 복원하고 새 세션 시작, 관측값은 `None`(미제공)으로 정직하게 표시 |
| `session/load` 시 과거 턴 리플레이로 인한 이력 중복 또는 지연 | `modules/agent_session`이 `load` 응답 완료 전까지 리플레이 알림을 `Archive`에 중복 적재하지 않고, 이미 보관된 이력이 없는 경우에만 시드 |
