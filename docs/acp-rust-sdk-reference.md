# ACP Rust SDK 레퍼런스 (`agent-client-protocol`)

> **용도:** DliteLoom의 ACP 통합 구현 중 외부 웹사이트 탐색 없이 참조하는 로컬 기술 명세.
> **범위:** DliteLoom 1차 목표(메시지+첨부 전달, 세션 생성·재개, 모델/설정 전환, Context Window·Usage·Cache Hit 관측, 권한·취소)와 향후 확장 기능으로 구분하여 기록한다.
> **주의:** 실제 크레이트 도입 시(Phase 0) `Cargo.toml`에 핀한 버전의 정확한 필드명·시그니처를 컴파일러 및 `cargo doc`으로 최종 확인하고 이 문서에 반영한다.

---

## 1. 크레이트 구성 및 의존성

- **런타임 크레이트:** `agent-client-protocol` (서브프로세스 전송 시 `features = ["process"]` 필수)
- **스키마 크레이트:** `agent-client-protocol-schema` (`v1` 기본, 초안 `v2`는 `unstable_protocol_v2` 피처)
- **배치 경계 (FSA 5-1, 5-3):** 이 크레이트는 **`integrations/acp_runtime` 내부에서만 의존**한다. `core/contract` 및 `modules/*`에 SDK 타입을 노출하지 않는다.

```toml
[dependencies]
agent-client-protocol = { version = "=5.9.0", features = ["process", "unstable_end_turn_token_usage", "unstable_session_options"] }  # schema 1.25.0
```

---

## 2. 1차 핵심 사용 영역 (DliteLoom 필수 기능)

### 2.1 프로세스 기동 및 클라이언트 핸드셰이크

- **`AcpAgentConfig`:** 실행 파일 경로, 인자(`args`), 환경변수(`env`)만 구성한다(작업 폴더 필드 없음 — 세션 작업 폴더는 `session/new`·`session/load`의 `cwd`로 전달). 클라이언트 핸들러는 `Client.v1().on_receive_*`로 등록.
- **Windows 실행 파일:** `process` 전송은 `.cmd`를 PATH에서 찾지 못한다(`npx` → `program not found`). `PATHEXT`로 해석한 전체 경로를 넘긴다(`acp_runtime::find`).
- **종료:** 연결을 닫으면 stdin을 닫고 유예 후 종료, 연결을 drop하면 즉시 kill(Windows는 직계 자식만). 실측상 어댑터 트리는 stdin EOF로 스스로 종료한다.
- **테스트:** `Agent.v1()` 빌더는 `ConnectTo<Client>`이므로 프로세스 없이 `connect_with`의 전송으로 바로 넘겨 인프로세스 모의 에이전트를 만들 수 있다. 핸들러 안에서 상대에게 요청을 보내고 기다릴 때는 `cx.spawn`으로 디스패치 루프 밖에서 기다린다(안에서 `block_task`하면 교착).
- **`AcpAgent`:** 네이티브 서브프로세스를 stdio JSON-RPC 전송 계층으로 래핑 (`AcpAgent::from_args([...])` 또는 `AcpAgentConfig` 기반 생성).
- **연결 패턴 (`Client::v1()`):**

```rust
use agent_client_protocol::{AcpAgent, Client, Result};
use agent_client_protocol::schema::{ProtocolVersion, v1::InitializeRequest};

let agent = AcpAgent::from_args(["agy", "acp"])?;
Client.v1()
    .name("dlite-loom")
    .connect_with(agent, async |cx| {
        let init = cx
            .send_request(InitializeRequest::new(ProtocolVersion::V1))
            .block_task()
            .await?;
        // init.agent_capabilities (load_session 등) 확인
        Ok(())
    })
    .await?;
```

### 2.2 세션 생성 및 네이티브 재개 (`session/new`, `session/load`)

| 메서드 | 용도 | 비고 |
| --- | --- | --- |
| `session/new` | 새 세션 생성 (`cwd`, 선택적 `mcpServers`) | 응답으로 결정적 `session_id` 즉시 반환 |
| `session/load` | 기존 `session_id` + 절대 경로 `cwd`로 네이티브 재개 | `initialize` 응답의 `loadSession` capability가 `true`일 때만 사용 |

- **`ConnectionTo::load_session(session_id, cwd)`:**
  - `LoadSessionBuilder`는 `session/load` 요청을 보내기 **전에** 세션 라우팅을 먼저 등록해, 에이전트가 보내는 과거 히스토리 리플레이(`session/update`)를 안전하게 수신한다.
  - `.block_task().start_session().await` (동기 대기) 또는 `.on_session_start(...)` (비동기 콜백) 선택 가능.
  - **DliteLoom 중복 방지 규칙:** `start_session()` 완료 전까지 도착하는 리플레이 업데이트는 이미 `Archive`에 복원된 이력이 있으면 중복 적재하지 않는다.

### 2.3 메시지 + 추가 정보 전달 (`session/prompt`)

- **`PromptRequest` (`session/prompt`):** `session_id` + `prompt: Vec<ContentBlock>` (빈 배열 금지).
- **`ContentBlock` 변형 (추가 정보 포함 전달):**
  - `Text`: 일반 텍스트 메시지 (역할 접두사 `role: ...` 등 포함)
  - `Image`: 이미지 첨부(base64/MIME) — 기존 `Composer` 스크린샷/이미지 첨부와 자연스럽게 매핑
  - `ResourceLink` / `Resource`: 로컬 파일 경로·코드 스니펫·문서 참조 첨부
  - `_meta`: 프로토콜 확장 메타데이터 맵 (필요 시 DliteLoom 내부 추적 태그 전달용, 에이전트가 이해하지 못하면 무시됨)
- **`PromptResponse`:** 프롬프트 수락/완료 응답. 실제 본문·사고·도구 호출·사용량은 비동기 `session/update` 알림으로 스트리밍됨.

### 2.4 스트리밍 출력 관측 (`session/update` → `SessionUpdate`)

에이전트가 턴을 처리하는 동안 `SessionUpdate` 알림을 순차 스트리밍한다.

| 업데이트 종류 | 내용 | DliteLoom 매핑 |
| --- | --- | --- |
| `AgentMessageChunk` | 에이전트 응답 텍스트 청크 | `ChatEntryKind::Agent` |
| `AgentThoughtChunk` | 추론(Thinking) 청크 | 접기/상태 표시 (선택) |
| `ToolCall` / `ToolCallUpdate` | 도구 이름·인자·진행 상태·출력·diff | `ChatEntryKind::Fold` / `AgentCall` |
| `Plan` | 에이전트 작업 계획/단계 목록 | 구조화 진행 표시 |
| `ConfigOptionUpdate` / `CurrentModeUpdate` | 활성 모델·effort·모드 변경 알림 | 세션 헤더 모델/모드 상태 |
| `UsageUpdate` | 컨텍스트 창·비용·토큰 사용량 | 공용 관측 `SessionMetrics` |

### 2.5 공용 관측: Context Window · Usage · Cache Hit · Usage Limit

| 관측 항목 | ACP 제공 여부 및 스키마 필드 | DliteLoom 처리 원칙 |
| --- | --- | --- |
| **Context Window** | **제공 (`UsageUpdate`)**: `used`(현재 컨텍스트 점유 토큰), `size`(최대 컨텍스트 창 크기) | `used / size` 직접 표시; 미제공 어댑터는 `None` |
| **Token Usage** | **제공 (턴 응답 / Usage 레코드)**: `inputTokens`, `outputTokens`, `thoughtTokens`, `cost` | 누적 및 직전 턴별 기록; 미제공 시 `None` |
| **Cache Hit** | **제공 (어댑터별 선택)**: `cachedReadTokens`, `cachedWriteTokens` | `cachedReadTokens` 기반 관측값 표시 (미제공 시 추정 금지) |
| **마지막 응답 시각 / 소요 시간** | 클라이언트 자체 측정 | `session/prompt` 전송 시각과 턴 완료(`PromptResponse`/마지막 청크) 시각 차이로 정확히 측정 |
| **Usage Limit (5시간/주간 쿼터 잔량)** | ACP `quota/status`·`quota/status_update` (초안, `unstable_quota`) | 지원을 알린 에이전트는 ACP로 읽고, 알릴 게 없으면 `integrations/agent_quota`가 읽을 줄 아는 에이전트만 CLI가 둔 정보로 읽는다 |

### 2.6 모델·Effort 전환 및 사용자 직접 입력 (`session/set_config_option`)

- **`SetSessionConfigOptionRequest` (`session/set_config_option`):**
  - 에이전트가 세션 생성/갱신 시 내려준 `configOptions`(예: `model`, `thought_level`/`effort`, `mode`) 중 선택 값을 변경.
  - 알 수 없는 ID나 허용되지 않는 값이면 JSON-RPC 오류 `-32602` (`Invalid params`) 반환.
- **사용자 직접 입력 모델명 지원 전략:**
  - `value` 필드는 문자열이므로, 목록에 없는 신규 모델명을 사용자가 직접 입력해도 그대로 전송 가능.
  - 어댑터가 수락하면 적용 후 최근 목록에 저장, `-32602` 등으로 거절하면 어댑터 오류를 그대로 사용자에게 안내.
  - 필요 시 `AcpAgentConfig`의 시작 `args`/`env` 오버라이드(예: `--model <id>`)를 보조 경로로 검토(Phase 0 실측 후 결정).

### 2.7 작업 취소 및 권한 관리 (`session/cancel`, `session/request_permission`)

- **`CancelNotification` (`session/cancel`):** 응답을 기다리지 않는 JSON-RPC Notification. 현재 실행 중인 포그라운드 턴을 즉시 중단 요청.
- **`RequestPermissionRequest` (`session/request_permission`):**
  - 에이전트가 파일 수정·셸 명령·민감 도구 실행 전 클라이언트에 보내는 역방향 요청.
  - 클라이언트는 선택지(`PermissionOption`: 1회 허용, 항상 허용, 거부 등)를 UI에 표시하고 `RequestPermissionResponse`로 회신.
  - 원격 클라이언트(PWA)에서도 동일한 `Link` RPC로 승인/거부 가능.

---

## 3. 향후 확장 영역 (구현 중 또는 이후 필요 시 활용)

지금 당장 구현하지 않지만, DliteLoom의 파이프라인 제어·멀티 에이전트 오케스트레이션 확장 시 ACP SDK에서 바로 활용할 수 있는 기능 목록이다.

1. **클라이언트 측 도구·리소스 위임 (Host Capabilities):**
   - `fs/read_text_file`, `fs/write_text_file`: 에이전트의 파일 I/O를 DliteLoom 호스트가 중재(읽기 전용 샌드박스, 변경 전 diff 미리보기, 사용자 정의 승인 정책 적용 가능).
   - `terminal/create` · `terminal/output` · `terminal/wait_for_exit` · `terminal/kill` · `terminal/release`: 에이전트가 실행하는 셸 명령을 DliteLoom의 `modules/terminal`로 위임해 사용자가 터미널 뷰에서 실시간 관찰·중단 가능.
2. **MCP 서버 동적 주입 (`mcpServers`):**
   - `session/new` / `session/load` 시 DliteLoom 프로젝트별·사용자 정의 노드별 MCP 서버 목록을 전달 가능. (단, 기본값은 빈 목록으로 두어 사용자의 네이티브 MCP 환경을 침해하지 않음.)
3. **세션 분기 (`session/fork`) 및 목록 조회 (`session/list`):**
   - 프로토콜 확장/v2에서 대화 분기(A/B 실험, 서브태스크 분기) 및 에이전트 로컬 세션 목록 조회 지원 여부 확인 가능.
4. **에이전트 인증 흐름 (`authenticate`):**
   - `initialize` 응답의 `authMethods`를 활용해 미로그인 사용자에게 앱 내 인증 안내/트리거 제공.
5. **ACP Registry 자동 탐색 (`registry.json`):**
   - 공식 인덱스(`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`)를 로컬 캐시로 읽어 Gemini CLI, OpenCode, Goose 등 신규 ACP 에이전트를 앱 코드 수정 없이 카탈로그에 노출.
6. **프로토콜 확장 (`_meta`):**
   - 표준 스키마에 없는 공급자별 세부 메트릭(예: 캐시 만료 TTL, 모델별 세부 비용)이 어댑터의 `_meta` 필드로 내려오는 경우, 별도 해킹 없이 선택적 관측값으로 읽을 수 있음.
