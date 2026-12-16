# DliteLoom — 공식 ACP Rust SDK 기반 에이전트 통합 마이그레이션 계획서

> **상태:** 초안 (Phase 0 착수 전)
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

---

## 2. FSA v2 기준 구조 정련 (Keep / Add / Replace / Remove)

| 구분 | 대상 영역 | 책임 변화 |
| --- | --- | --- |
| **유지 (Keep)** | `core/contract` (`Link`, `Access`, `ChatTurn`/`ChatEntry`/`ChatCursor`, `QuotaSource`, `Repository`, `Settings`), `core/storage_io`, `core/policy`, `app/host`, `integrations/web_host`, `rtc_host`, `modules/workspace`, `remote_access`, `push`, `quota`, `git`, `skill_bake` | 기존 전송·권한·워크스페이스·원격·로컬 저장 경계 그대로 유지 |
| **단순화 유지 (Keep & Slim)** | `modules/terminal`, `integrations/local_shell`, `ui/screens/session/terminal/TerminalSurface.tsx` | **일반 명령어 입출력·로컬 셸 실행 전용**으로 역할 축소. 검증된 VT 그리드 렌더링(`alacritty_terminal`), `OSC 133`/`OSC 7`, 링크·드롭 인용·입력 큐만 유지하고 에이전트 실행/채팅 투영 책임은 모두 제거 |
| **신설 (Add)** | `integrations/acp_runtime` | 공식 `agent-client-protocol` SDK(`AcpAgent`/`AcpAgentConfig`) 래핑, stdio 프로세스 관리, ACP Registry 조회·어댑터 해석 |
| **신설 (Add)** | `modules/agent_session` | 에이전트 세션 정체성, Warm/Cold 영속화(`turns.jsonl`/`meta.json`), 세션별 프롬프트 큐, 취소(`session/cancel`), 권한 승인 상태 머신, 공용 관측(`UsageUpdate`·컨텍스트·캐시·마지막 응답 시각), 구조화 `ChatStore` 발행 |
| **대체 후 제거 (Replace → Remove)** | `integrations/agent_sessions` (`AgentLogs`), `modules/terminal` 내 `launch.rs`·`display/startup.rs`·`display/chat.rs`·`reports.rs`·`persist.rs`·`assets/agent-launch.json`·`assets/terminal-patterns.json` | 에이전트별 JSONL 역공학, ANSI 화면 휴리스틱(메뉴·에코·스피너·접기), 타이핑 기반 `/model` 전환, `BRACKETED_PASTE` 보고서 백업/복원 로직을 ACP 표준 이벤트로 대체 후 제거 |

---

## 3. 단계별 마이그레이션 계획

### Phase 0: ACP SDK·어댑터 현장 프로빙 및 프로토콜 경계 확정

> **목적:** 구현 전 실제 설치 환경(Windows)에서 `agent-client-protocol` Rust SDK와 3대 에이전트(`agy acp`, `claude-agent-acp`, `codex-acp`)의 실제 capabilities·인증·세션 재개·관측 필드를 실측하여 가정 오류를 제거한다.

- [ ] `agent-client-protocol` / `agent-client-protocol-schema` 최신 안정 버전 및 `process` feature(`AcpAgent`, `AcpAgentConfig`)의 Windows tokio 호환성 확인
- [ ] `agy acp`, `@agentclientprotocol/claude-agent-acp`, `@agentclientprotocol/codex-acp`의 `initialize` 응답 실측 (`loadSession`, `promptCapabilities`, `mcpCapabilities`, `authMethods`)
- [ ] 3대 에이전트에서 로컬 구독 인증 상속, 프로젝트 `CLAUDE.md`/`AGENTS.md`·스킬·MCP 로드 여부 확인
- [ ] `session/new` → `session/prompt` → 프로세스 종료 → `session/load` 왕복 시 캐시 프리픽스 비침해 및 히스토리 리플레이 이벤트 형식 확인
- [ ] `session/set_config_option`(모델·effort 전환), **목록 외 사용자 직접 입력 모델명 수락/거절 동작**, `session/cancel`, `session/request_permission`, `UsageUpdate`/`cachedReadTokens` 실제 지원 매트릭스 기록 (미지원 항목 명시)
- [ ] 위 실측 결과를 바탕으로 이 계획서의 Phase 1~5 세부 항목 및 제약 조건 갱신

**검증 기준:** 3대 에이전트 각각에 대해 실측된 capabilities·제약 표가 이 문서에 기록되어 있고, 추측에 의존한 설계 항목이 0건일 것.

---

### Phase 1: `core/contract` 계약 정의 및 `integrations/acp_runtime` 구축

> **목적:** SDK 타입이 모듈로 누수되지 않도록 FSA 계약을 정의하고, 공식 ACP Rust SDK 기반 단일 런타임 어댑터와 Registry 해석기를 구축한다.

- [ ] `core/contract`에 `#![no_std]` 에이전트 런타임 계약 추가 (`AgentRuntime`, `AgentHandle`, `AgentCapabilities`, `AgentEvent`, `PermissionPrompt`/`PermissionDecision`, `ConfigOption`, `SessionMetrics` — Context/Usage/Cache/LastResponseTime)
- [ ] `integrations/acp_runtime` 크레이트 신설 및 루트 `Cargo.toml` 등록
- [ ] `AcpAgent` / `AcpAgentConfig` 기반 서브프로세스 기동·종료(Windows 프로세스 트리 정리 포함) 및 `Client::v1()` 이벤트 루프 구현
- [ ] ACP Registry (`registry.json`) 로컬 캐시 로드 및 내장 기본 엔트리(`agy`, `claude`, `codex`) + 사용자/레지스트리 어댑터 실행 경로 해석 구현
- [ ] 어댑터 미설치·실행 불가·인증 필요 상태를 명확한 진단 코드로 반환 (무단 자동 설치 금지, 사용자 온보딩 안내 가능)
- [ ] 에이전트 런타임 단위 테스트(모의 ACP stdio 서버 대상 `initialize`, `new_session`, `load_session`, `prompt`, `cancel`, `request_permission`, `usage_update`) 작성

**검증 기준:** `cargo test -p loom_contract -p acp_runtime` 통과, 모의 ACP 서버 및 실제 `agy acp` 1회 핸드셰이크·세션 생성·취소 동작 확인, `modules/*`가 `agent-client-protocol` 크레이트에 직접 의존하지 않음.

---

### Phase 2: `modules/agent_session` 코어 엔진 및 Warm/Cold 세션 보존

> **목적:** PTY와 독립된 에이전트 세션 관리 모듈을 구축하고, 구조화 채팅 이력·프롬프트 큐·권한 승인·취소·관측 메트릭·Warm/Cold 영속화를 구현한다.

- [ ] `modules/agent_session` 크레이트 신설 (의존성: `core/contract`, `core/policy`, `core/storage_io`만 허용)
- [ ] 세션 정체성·Warm 실행 핸들·외부 `session_id` 분리 모델 구현 (세션별 FIFO 프롬프트 큐, 실행 상태 머신 `idle | running | awaiting_permission | cancelling | ended`)
- [ ] ACP `session/update` 스트림을 기존 `ChatTurn`/`ChatEntry`/`AgentCall` + `ChatStore`(`RwLock<Arc<Published>>`, `ChatCursor` 델타)로 직접 투영 (ANSI/VT 파싱 제로)
- [ ] `session/request_permission` 승인/거부 상태 머신 및 `session/cancel` 즉시 중단 경로 구현
- [ ] 공용 관측 상태(`SessionMetrics`: 모델, config options, context `used`/`size`, token usage, `cached_read_tokens`, 마지막 응답 시각·소요 시간 — 미제공 항목은 `None`) 수집
- [ ] Cold 영속화 구현: `<AppData>/sessions/<tab>/`에 `turns.jsonl`(증분 추가·컴팩션) + `meta.json`(원자적 교체, 외부 `session_id`·어댑터 키·CWD·`epoch`·`next_turn_id`) 저장 및 크래시 복구
  - *필수 불변식:* ① `pending_turn` 승격 시 `turns.jsonl`의 `id`·`seq`와 중복 제거(크래시 멱등성) ② `close(tab)` 시 디렉터리 삭제 전 세션 락 하에 영속화 핸들 선제 해제(백그라운드 저장-삭제 경합 차단) ③ 외부 `session_id`는 `valid_external_id` 검증 통과 시에만 저장·로드 ④ 복원된 미완료 턴은 읽기 전용으로 승격해 실행 중 상태로 오인되지 않도록 처리
- [ ] 콜드 복원 및 네이티브 재개(`session/load`): `loadSession` 리플레이 이벤트가 기존 `Archive` 턴과 중복 적재되지 않도록 `replaying` 구간 경계 처리
- [ ] 명시적 탭 삭제(`close`) vs 앱 종료(`close_all`) 생명주기 분리 및 삭제-저장 경합 차단

**검증 기준:** `cargo test -p loom_agent_session` 통과 (Warm 재연결, Cold 복원 후 `session/load` 중복 없음, 프롬프트 큐 직렬화, 권한 승인/거부, `cancel`, 크래시/손상 복구, `close` vs `close_all` 회귀 테스트 포함).

---

### Phase 3: `app/host` 배선 및 `ui/` 에이전트 세션 전환 (이중 뷰 분리)

> **목적:** 기존 `Link`(WS/WebRTC) 프로토콜과 UI/UX를 유지하면서, 채팅 에이전트 세션을 `modules/agent_session`으로 전환하고 일반 터미널(`modules/terminal`)과 책임을 명확히 분리한다.

- [ ] `app/host`에서 `modules/agent_session` + `integrations/acp_runtime` 조립 및 권한 테이블(`access()`)에 에이전트 세션 명령 등록 (`agent_start`, `agent_resume`, `agent_prompt`, `agent_cancel`, `agent_permission`, `agent_set_config`, `agent_chat`, `agent_close`, `agent_registry` 등)
- [ ] 세션 단위 관측 메트릭(`SessionMetrics`) 및 권한 요청 이벤트를 기존 `Link` 델타/이벤트 채널로 노출 (데스크톱·원격 PWA 동일 동작)
- [ ] `ui/screens/session/` 및 `modules/workspace` 탭 모델 정리:
  - 에이전트 탭(`modules/agent_session`, ACP)과 일반 로컬 터미널 탭(`modules/terminal`, 명령어 입출력 전용)의 구분 방식 확정 (예: `Tab.kind: "agent" | "terminal"` 또는 독립 터미널 전환)
  - 기존 `ChatView`·`Message`·`Composer`·`StartPanel`·`ModelPicker` UX를 유지하면서 ACP 구조화 턴·도구 호출(실시간 상태·결과 포함)·권한 승인 UI·취소 버튼·관측 표시(Context/Usage/Cache Hit/마지막 응답 시각) 연결
  - `ModelPicker`는 ACP `configOptions` 동적 목록을 기본 표시하되, 신규/프리뷰 모델명의 **사용자 직접 입력**을 유지(`session/set_config_option` 전송 후 수락 시 저장, 거절 시 오류 안내)
  - 역할(`role: ...`)·스킬 진입점(`pointAgentEntry`)은 기존처럼 사용자 선택 시에만 명시적으로 적용(숨은 시스템 프롬프트 주입 금지)
  - `TerminalSurface`는 일반 로컬 명령어 입출력 전용으로 유지
- [ ] 기존 원격 접근(`web_host`/`rtc_host`), 푸시 알림, `workspaces.json` 탭 배치, 워커 보고(`QueueReport`)와의 호환 동작 확인

**검증 기준:** `pnpm typecheck`, `pnpm test`, `pnpm build`, `cargo test -p loom_host` 통과. 데스크톱 및 원격 클라이언트에서 `agy`, `claude`, `codex` 세션 생성·대화·권한 승인·취소·모델 전환·앱 재시작 후 네이티브 재개 동작 확인.

---

### Phase 4: 레거시 에이전트 파이프라인 제거 및 `modules/terminal` 순수화

> **목적:** ACP 전환 완료 후 중복 경로·에이전트별 특수 처리·취약한 휴리스틱 코드를 완전히 제거해 최종 구조를 단순화한다.

- [ ] `modules/terminal`에서 에이전트 전용 코드 제거:
  - `launch.rs` (CLI 플래그 조립·`/model` 전환 큐)
  - `display/startup.rs` (TUI 시작 메뉴·이진 프롬프트 휴리스틱)
  - `display/chat.rs` (ANSI 에코·스피너·접기 블록 분류)
  - `display/archive.rs` 및 `persist.rs` (채팅 이력 보관/영속화는 `modules/agent_session` 단일 소유)
  - `reports.rs` (`BRACKETED_PASTE` 초안 백업/복원 상태 머신 → `modules/agent_session` 프롬프트 큐로 통합)
  - `assets/agent-launch.json`, `assets/terminal-patterns.json`
- [ ] `integrations/agent_sessions` (`AgentLogs` JSONL 역공학 크레이트) 및 관련 `core/contract::AgentSessions` 계약 제거, 루트 `Cargo.toml` 정리
- [ ] `modules/terminal`을 순수 로컬 터미널 에뮬레이터(`alacritty_terminal` + `OSC 133`/`OSC 7` + `Frame` 델타 + `terminal_link` + `terminal_drop_text`)로 정리
- [ ] `app/host` 및 `ui/`에서 제거된 레거시 명령·임시 분기·미사용 타입 정리

**검증 기준:** 워크스페이스 전체 `cargo test`, `cargo check -p DliteLoom`, `pnpm typecheck`, `pnpm test`, `pnpm build` 모두 통과. 코드베이스 내 에이전트별 로그 파서·ANSI 채팅 휴리스틱·중복 세션 관리 경로 0건.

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
| Windows에서 Node 기반 어댑터 서브프로세스 종료 시 고아 프로세스 잔존 | `integrations/acp_runtime`에서 Windows Job Object 또는 명시적 프로세스 트리 종료 적용 (Phase 1에서 검증) |
| 일부 에이전트가 `loadSession` 또는 `UsageUpdate` 미지원 | `AgentCapabilities` 기반 기능 분기. 미지원 시 DliteLoom 표시 이력·CWD만 복원하고 새 세션 시작, 관측값은 `None`(미제공)으로 정직하게 표시 |
| `session/load` 시 과거 턴 리플레이로 인한 이력 중복 또는 지연 | `modules/agent_session`이 `load` 응답 완료 전까지 리플레이 알림을 `Archive`에 중복 적재하지 않고, 이미 보관된 이력이 없는 경우에만 시드 |
