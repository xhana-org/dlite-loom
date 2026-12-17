# xhana 에이전트 간 통신 구현 계획서

> 이 문서는 구현 계획이다. 구현이 끝나면 확정 내용은 `architecture.md`·`features.md`로 옮기고 이 문서는 삭제한다(10-1, 10-2).

---

## 1. 목표

에이전트 A가 자기 셸에서 `xhana`로 B에게 **요청**하고, B가 같은 방법으로 A에게 **응답**한다. 전달 수단은 기존 프롬프트 큐다. 위임·질문·상호 검토·교차 검증·반론·재검증은 모두 이 두 동사와 사용자가 그린 통신 관계 안에서 이루어진다.

DliteLoom은 문서로 라우팅되는 시스템이다. 에이전트가 무엇을 언제 누구에게 보낼지는 스킬 문서와 에이전트의 판단이 정하고, 시스템은 컨텍스트에 거의 개입하지 않는다. 시스템이 하는 일은 네 가지뿐이다.
- 세션 첫 요청에 진입 줄을 한 번 넣는다.
- 편지에 최소한의 머리말을 붙인다.
- 관계 밖으로 나가는 편지를 막는다.
- 사람 입력 없이 워커 둘이 주고받는 왕복 횟수를 그래프에 정한 한도로 제한한다.

만들지 않는 것:
- 동기 대기
- 스크립트 래핑(스크립트는 문서를 보고 셸에서 직접 실행)
- 요청 추적 상태
- 시스템 통지
- 별도 큐
- 오케스트레이션 엔진

## 2. 원리

1. **편지는 프롬프트다.** 요청과 응답은 대상 세션의 기존 큐에 출처가 붙은 프롬프트로 들어간다. 큐, 턴, 기록, 영속화, `agent-changed` 관측, 취소는 모두 기존 경로를 쓴다.
2. **좌석은 세션의 속성이다.** 프리셋, 역할, 그룹, 주소는 세션을 시작할 때 정해져 `agent_session`의 `Meta`에 저장된다.
3. **배선은 게시된 통신 관계다.** 그래프의 통신 엣지는 두 역할이 서로 대화한다는 뜻이다(방향은 문서 내용에만 쓰임). 같은 그룹 안에서는 통신 관계로 이어진 역할끼리, 그리고 같은 역할끼리 서로 요청하고 응답할 수 있다.
4. **CLI는 카탈로그 호출기다.** 명령 계약은 상수 하나로 중앙에 두고, CLI는 그 계약을 따라 호스트 명령 하나를 호출한다. 기능은 그 명령을 맡은 모듈에 있다.

## 3. 통신 계약

### 3.1 명령

```
xhana request <address> [--file PATH]... [MESSAGE | -]
xhana respond <address> [--file PATH]... [MESSAGE | -]
xhana peers
xhana read <address> [-n N]
xhana open <role> --agent KEY --model ID [--effort ID]
xhana close <address>
```

| 명령 | 결과 |
|---|---|
| `request X` | X의 큐에 `request`를 넣는다 |
| `respond X` | X의 큐에 `response`를 넣는다 |
| `peers` | 내 주소와 역할, 그리고 대화할 수 있는 좌석의 주소·역할·상태(`idle`·`running`·대기 수), 워커 상대마다 남은 왕복 횟수(§3.6) |
| `read X -n N` | X의 상태 한 줄과 대화 기록 마지막 N줄(기본 20, 최대 200) |
| `open R` | 내 그룹에 역할 R의 새 좌석(워커 탭)을 만들고 세션을 시작한 뒤 주소를 반환한다 |
| `close X` | 내 그룹의 좌석 X를 닫는다(세션 종료 + 탭 제거) |

* **허용 조건:** 상대 좌석 또는 새 좌석의 역할이 내 역할의 통신 상대이거나 내 역할과 같아야 하고, 같은 그룹이어야 한다. `request`·`respond`·`read`·`open`·`close` 모두 같은 규칙이다.
  * `open`·`close`의 대상에서 그룹 루트(사용자가 연 탭)는 제외한다.
  * 자기 자신을 닫는 것은 허용하지 않는다.
* **본문 입력:** `MESSAGE`가 `-`이거나 비어 있으면 stdin에서 읽는다.
* **파일 첨부:** `--file`은 경로만 넘긴다(ACP 리소스 링크라서 복사 없음).
* **비동기:** 큐 적재가 확정되면 바로 반환한다.
* **오류 코드:**

| 코드 | 의미 |
|---|---|
| `ARGS` | 필수 인자 누락·형식 오류(`open`의 `--agent`·`--model` 등) |
| `NO_SEAT` | 세션 밖에서 실행됨 |
| `UNKNOWN_ADDRESS` | 그룹 안에 그 주소가 없음 |
| `UNWIRED` | 통신 관계가 없음 |
| `LIMIT` | 워커 쌍 왕복 한도 도달(§3.6). 안내 메시지를 함께 출력 |
| `FULL` | 워크스페이스 탭 한도(16) 또는 과일 주소 소진으로 `open` 불가 |
| `BUSY` | 대상 큐가 가득 참(64건) |
| `ENDED` | 대상 세션이 끝남 |
| `OFFLINE` | 호스트에 연결할 수 없음 |
| `OUTDATED` | 프로토콜 버전이 다름 |

각 코드는 종료 코드와 1:1로 대응한다.

요청과 응답은 **받는 쪽에게 보여 주는 의미 표시**다. 시스템은 둘을 짝짓지 않는다. 응답할지, 몇 번 할지, 반론을 새 요청으로 열지는 에이전트가 정한다.

### 3.2 받는 쪽이 보는 머리말

```
[xhana request]
Your address: plum
Reply to: kiwi
---
<본문>
```

```
[xhana response]
Your address: kiwi
From: plum
---
<본문>
```

* 본문은 손대지 않는다. 언어와 형식은 에이전트가 역할의 통신 설정을 보고 따른다.
* 대화 기록에는 머리말 대신 구조화된 출처(`origin`)를 저장하고, UI는 이를 배지로 보여 준다.

### 3.3 세션 첫 요청

세션의 첫 요청(사용자 입력이든 편지든)에 다음 머리말을 **한 번만** 붙인다.

```
**BEFORE YOU OPERATE, MUST READ THIS SKILL FIRST** <앱 데이터>/published/<preset>/SKILLs.yaml
role: modeling
Your address: kiwi
```

* 진입 줄과 `role` 줄의 형식은 `skill_bake`가 만든다(현재 `agent_docs.rs`의 표식을 그대로 씀). `Your address` 줄은 `agent_session`이 붙인다.
* 작업 폴더의 `CLAUDE.md`·`AGENTS.md`에 진입 줄을 쓰는 방식(`agent_entry_point`, `point_agent_docs`)은 삭제한다.
  * 진입 경로가 세션마다 정해지므로, 같은 폴더에 다른 프리셋을 쓰는 그룹이 있어도 서로 섞이지 않는다.

### 3.4 좌석 열기·닫기

* **`open R`:** 사용자가 사이드바에서 워커 탭을 추가하고 시작하는 것과 같은 결과를 호스트가 대신 만든다.
  1. 호스트가 배치에 그룹 루트의 자식 탭을 추가한다. 이때 `loom_workspace`의 순수 함수를 쓰고, 이름은 역할 이름이다.
  2. 배치를 기존 리비전 커밋으로 저장하고 `workspaces-changed`를 알린다.
  3. `agent_start{preset, role, group, agent, settings}`로 세션을 시작한다. 모델 선택은 에이전트가 한다. 사용자가 역할 모델 노드에 정의한 선택지는 bake된 문서(`models` 블록)에 이미 적혀 있다. 시스템은 인자를 매핑만 한다.
     * `--agent` → 에이전트 키 (필수)
     * `--model` → `settings{option: "model"}` (필수)
     * `--effort` → `settings{option: "thought_level"}` (선택. 문서의 모델 선택지에 effort가 비어 있으면 에이전트 기본값이라는 기존 의미를 따른다)
     * 시스템은 기본값이나 직전 모델로 대신 채우지 않는다. 원하지 않는 모델로 시작될 수 있기 때문이다. 필수 인자가 빠지면 `ARGS`로 거부한다.
     * 에이전트가 받아들이지 않는 값은 기존 `set_option` 거절 경로(세션 `error`)를 그대로 따른다.
  4. 새 주소를 반환한다. 반환 시점에 세션은 이미 큐를 받을 수 있으므로 바로 `request`할 수 있다.
* **`close X`:** 사용자가 탭을 닫는 것과 같다. 세션을 닫고(`agents.close`, 세션 폴더 삭제) 배치에서 탭을 제거한다. 주소는 반환된다.
* **배치 충돌:** UI에 저장하지 않은 배치 편집이 있으면 UI의 다음 저장이 `STALE`이 되고, 기존 흐름대로 최신 배치를 다시 읽는다.

### 3.5 기록 읽기

* `read X -n N`은 `agent_session`이 가진 X의 스냅샷(확정 턴 + 진행 중 턴)에서 마지막 N줄을 텍스트로 만든다.
* 출력 형식:
  * 첫 줄은 상태(`running`·`idle`·`awaiting_permission`, 대기 수)다.
  * 이어서 항목을 한 줄 접두어로 구분한다.
    * 사용자 입력·편지: `> [user]`, `> [request from kiwi]`
    * 에이전트 본문·생각: 그대로
    * 도구: `· tool: <제목> (<상태>)`
    * 턴 끝: `— end (<이유>)`
  * 도구 입출력 원문과 이미지는 넣지 않는다.
* 줄 수 계산은 채팅 보관 한도(`chat.historyLines`)와 같은 방식을 쓴다.

### 3.6 루프 방어: 워커 쌍 왕복 한도

사용자 실수로 워커끼리 끝없이 주고받는 것을 막는 장치다.

* **적용 대상:** 양쪽 모두 워커(그룹 루트가 아닌 좌석)인 쌍에만 적용한다. 한쪽이 그룹 루트(사용자가 연 에이전트 탭)이면 제한하지 않는다.
* **세는 방법:** 쌍마다 마지막으로 보낸 쪽을 기억한다. 방향이 바뀌는 송신(`request`·`respond`)만 1회로 센다.
  * 예: A→B 다음의 B→A가 1회, 그다음 A→B가 2회다.
  * 같은 방향으로 이어서 보내는 송신은 세지 않으므로 단방향은 무제한이다.
* **한도:** 기본 5회, 최대 100회. 쌍의 한도는 그래프에서 정한다(§4).
* **초기화:** 사용자가 그 그룹의 어느 좌석에든 직접 입력하면 그룹의 모든 쌍 횟수를 0으로 돌린다.
* **도달 시:** 송신을 큐에 넣지 않는다. 송신자에게 `LIMIT` 코드와 다음 메시지를 CLI 출력으로 돌려준다.
  > `mango`와 대화 한도에 도달했습니다. 사용자에게 보고하거나 다음 작업을 진행하세요.
  * 에이전트가 이 출력을 보고 다음 행동을 정한다.
  * 별도 통지나 UI 상태는 두지 않는다.
* **저장:** 횟수는 메모리에만 둔다(`agent_session`의 그룹 상태). 앱을 재시작하면 0부터 시작한다.

인과 추적이나 요청 짝짓기 없이 "사람 입력 없이 워커 둘이 주고받는 횟수"만 제한한다.

## 4. 배선

* **통신 관계의 출처:** 그래프의 통신 엣지 하나는 두 역할이 서로 대화한다는 통신 규격이다. 그래프 규칙은 바꾸지 않는다. bake가 통신 슬롯을 만들 때 양쪽 노드 모두에 상대를 넣는 것과 같은 의미다(`slots.rs`).
* **게시:** 프리셋이 진단 없이 게시될 때 `skill_bake`가 SKILL 문서와 같은 폴더에 `published/<key>/xhana.json`을 함께 쓴다. 이 파일은 프로젝트(프리셋)의 역할(에이전트) 이름 사이 통신 관계와 왕복 한도를 담은 CLI 설정이다. 문서가 알려 주는 상대와 실제로 강제하는 상대가 항상 같은 베이크 결과에서 나온다.

```json
{ "peers": {
    "orchestrator": { "modeling": 5, "editing": 5 },
    "modeling":     { "orchestrator": 5, "editing": 8, "modeling": 5 },
    "editing":      { "orchestrator": 5, "modeling": 8, "editing": 5 } } }
```

* **표의 형식:** 역할 → { 통신 상대 역할: 워커 쌍 왕복 한도 }. 엣지는 양쪽 노드에 같은 값으로 펼친다.
* **같은 역할끼리의 통신:** 표에 자기 역할 항목이 항상 있다. 값은 Role 노드의 속성에서 온다.
  * 역할 이름은 사용자가 정한다(`modeling`, `video-edit` 등).
  * 같은 역할 좌석이 여럿이면 다중 검증, 테스트 하네스, PR 교차 리뷰처럼 서로 연속으로 통신할 수 있다.
* **한도 지정:** 사용자가 그래프에서 정한다.
  * Role↔Role 통신 엣지에 `roundTrips` 속성을 둔다(1~100, 비면 5).
  * 같은 역할끼리의 한도는 Role 노드에 `peerRoundTrips` 속성으로 둔다(1~100, 비면 5). 그래프에는 자기 엣지가 없기 때문이다.
  * 인스펙터에서 엣지를 고르면 이 값을 편집한다.
  * 범위를 벗어난 값은 저장할 때 스키마 위반으로 거부한다(기존 `FORMAT` 경로).
* **한도가 문서에 쓰이는지:** 이 값은 강제 규칙일 뿐 문서 본문에는 쓰지 않는다. 에이전트는 한도에 도달했을 때 받는 메시지로 안다.
* `Wiring` 스키마는 `core/contract`에 두고, 소유자는 `skill_bake`다.

## 5. 좌석: 프리셋·역할·그룹·주소

| 속성 | 정하는 시점 | 값 |
|---|---|---|
| `preset` | `agent_start{preset}` | 진입 경로와 관계표를 읽을 프리셋 키 |
| `role` | `agent_start{role}` | 프리셋의 Role 키. 없으면 단독 세션이라 통신하지 않음 |
| `group` | `agent_start{group}` | 루트 에이전트 탭 ID. 워커 탭은 부모 탭 ID. 탭의 부모는 생성 후 바뀌지 않음(`workspaces.ts`) |
| `address` | 세션을 처음 시작할 때 `agent_session`이 배정 | 과일 이름 하나 |

**주소 규칙**
* **왜 과일 이름인가:** 해시 같은 ID는 토큰 비용이 크다. 대신 토큰 1개짜리 과일 이름 16개를 데이터로 내장한다: `apple` `pear` `plum` `fig` `lime` `lemon` `peach` `grape` `mango` `melon` `kiwi` `cherry` `berry` `olive` `orange` `banana`.
* **유일성 범위:** 주소는 그룹 안에서만 유일하면 된다. 통신이 그룹 안에서만 일어나고 주소 해석도 발신자 그룹 안에서 하기 때문이다. 그룹은 워크스페이스당 탭 한도(16)를 넘지 않으므로 이름 16개로 충분하다.
* **배정:** 그룹에서 아직 쓰지 않은 첫 이름을 준다. 값은 `meta.json`에 저장되어 재시작 후에도 유지되고, 세션이 닫히면 반환된다.
* **그룹 구성:** 같은 워크스페이스에 루트 탭이 여럿이면 각각 독립 그룹이 된다.

## 6. 출처

* `Prompt`와 대화 기록의 `AgentEntry::User`에 `origin: User | Request{from} | Response{from}`를 추가한다. 기록 형식은 호환 처리 없이 바꾼다.
* **취소:** 큐에 남은 편지는 사용자 입력처럼 `unsent`로 돌아오고, 이때 `origin`도 함께 돌아온다. UI가 출처를 표시하고, 사용자가 다시 보낼지 버릴지 정한다.

## 7. 식별

* **자격 정보 발급:** `agent_session`이 연결 세대마다 무작위 자격 정보를 만든다. 메모리에만 두고, 세션이 끝나면 폐기한다.
* **어댑터 전달:** `AgentRuntime::connect(key, caller, sink)`로 넘기면 `acp_runtime`이 어댑터 환경 변수로 옮긴다.
  * `XHANA_SESSION`: 자격 정보
  * `XHANA_HOST`: `127.0.0.1:<port>`
  * `XHANA_BIN`: CLI 절대 경로
  * `PATH`: 앞에 사이드카 폴더를 붙인 값
* **판정 순서:** `Hub::authenticate`는 로컬 시크릿 → `agents.caller(credential)` → 기기 토큰 순으로 확인한다. 에이전트로 판정되면 `Principal::Agent{tab}`가 된다.
* **권한 범위:** `Access::Agent`로는 카탈로그에 있는 명령만 통과한다. 에이전트 연결에는 이벤트를 보내지 않는다.
* **Origin 헤더:** `web_host`는 Origin이 없는 연결을 `Reach::Local`에서만 받는다. 브라우저는 항상 Origin을 보내므로 기존 방어는 그대로 유지된다.

## 8. 책임 경계

| 구성 요소 | 바뀌는 것 |
|---|---|
| `core/contract` | `Principal::Agent`·`Access::Agent`, `connect(caller)`, `Wiring` 스키마, CLI 카탈로그 상수(동사 → 호스트 명령·인자 형태·오류 코드), 프로토콜 버전 상수(`web_host`에서 이동) |
| `modules/agent_session` | 좌석(`preset`·`role`·`group`·`address`), 과일 주소 목록, 자격 정보, 출처가 붙은 큐와 기록, 첫 요청 머리말 부착, 편지 머리말 렌더링, 워커 쌍 왕복 횟수(그룹별 메모리, 사용자 입력 시 초기화, 한도는 관계표에서 읽음), `request`·`respond`·`peers`·`read` 구현과 `open`·`close`의 허용 판정(관계표는 `storage_io` 경로로 읽음, 6-5) |
| `modules/workspace` | 그룹 루트 아래 자식 탭 추가·제거 순수 함수(현재 UI `workspaces.ts`의 `addTab`·탭 제거와 같은 규칙) |
| `modules/skill_bake` | `xhana.json` 게시, 진입 줄·`role` 줄 생성(`agent_docs.rs`는 문서 쓰기를 지우고 줄 생성만 남김), 통신 슬롯 문구를 `xhana` 사용법으로 교체(파일 포맷은 본문을 `messageDirectory`에 쓰고 `--file`로 전달) |
| `integrations/acp_runtime` | `caller`와 정적 값(호스트 주소·CLI 폴더)을 환경 변수로 |
| `integrations/web_host` | Origin 없는 로컬 연결 허용, `client` 기능 추가(동기 WS 클라이언트. 프로토콜 소유자가 양쪽 끝을 모두 가짐) |
| `app/host` | 카탈로그 명령을 `Access::Agent`로 등록하고 `agent_session`에 위임, `open`·`close`는 허용 판정 → 배치 커밋(`workspace`) → 세션 시작·종료 순으로 배선, 자격 정보 판정 위임, `agent_start` 때 `skill_bake`의 머리말을 세션에 전달(6-6), `cli_dir`·포트를 `AcpRuntime`에 주입, `agent_entry_point` 삭제 |
| `app/xhana` (신규) | 카탈로그 기반 범용 인자 해석 → `web_host::client` 호출 1회 → 출력. 동사별 코드 없음 |
| `app` (Tauri) | `externalBin` 추가, `current_exe` 옆 경로를 `cli_dir`로 전달 |
| `ui` | 프리셋·역할·그룹을 `agent_start`로 전달, `role:` 접두어와 `pointAgentEntry` 삭제, 주소 칩, 편지 출처 배지, `unsent` 출처 표시 |

**통신을 `agent_session`에 두는 이유:** 편지는 이 모듈이 소유한 세션 사이를 오가는 프롬프트다. 주소·그룹·역할도 이 모듈의 상태다. 이 모듈이 외부에서 읽는 것은 게시된 관계표 하나뿐이다.

**협업 사례 표 추가분**

| 채널 | 연결 | 내용 |
|---|---|---|
| 6-5 | `agent_session → Wiring(skill_bake)` | 게시된 관계표 읽기 |
| 6-6 | `app → agent_session` | `agent_request`·`agent_respond`·`agent_peers`·`agent_read`, `caller` 판정, 첫 요청 머리말 |
| 6-6 | `app → agent_session + loom_workspace` | `agent_open`·`agent_close_seat`: 허용 판정, 배치 커밋과 `workspaces-changed`, 세션 시작·종료 |
| 6-1 | `agent_session → AgentRuntime ← acp_runtime` | `connect(caller)` |

## 9. 데이터 흐름

```
kiwi(modeling) 셸: xhana request plum "이 리깅 결과를 교차 검증해 줘" --file D:\…\rig.md
 → app/xhana: 카탈로그로 인자 해석 → web_host::client
     WS hello{credential=$XHANA_SESSION} → call{agent_request, {to, text, files}}
 → web_host: Principal::Agent{tab_K}, Access::Agent ✓
 → app/host → agents.request(tab_K, "plum", text, files)
 → agent_session:
     K 좌석 → 같은 group 안의 주소 plum → tab_P 좌석   (없으면 UNKNOWN_ADDRESS)
     P.role == K.role  또는  Wiring(K.preset).peers[K.role] ∋ P.role   (아니면 UNWIRED)
     prompt(tab_P, Prompt{origin: Request{from: kiwi}, text, files})    (기존 큐·BUSY·ENDED)
 ← reply ok → CLI 종료 0
 tab_P 워커: [첫 요청이면 진입 머리말] + 편지 머리말 + 본문 → ACP prompt → 기존 기록·agent-changed
```

`respond`는 머리말 종류만 다르고 나머지는 같다. 직렬화는 CLI의 JSON 1회와 ACP 1회뿐이다.

## 10. 사이드카

* **크레이트:** `app/xhana`. 의존성은 `loom_contract`와 `web_host`(`client` 기능만, tokio·axum 제외)다.
* **번들링:** Tauri `bundle.externalBin: ["binaries/xhana"]`를 쓴다.
  * `infra/sidecar.mjs`가 `cargo build -p xhana`를 실행하고, 결과물을 `app/binaries/xhana-<host triple>[.exe]`로 복사한다.
  * 이 스크립트를 `beforeDevCommand`·`beforeBuildCommand` 앞에 연결한다.
  * `app/binaries/`는 git에서 제외한다.
* **배포와 업데이트:** 설치 후 메인 실행 파일 옆에 놓이므로 앱과 함께 업데이트된다. 버전이 어긋나면 `hello` 프로토콜 검사에서 `OUTDATED`로 끝난다.
* **헤드리스 실행:** `serve` 예제는 `LOOM_CLI_DIR`로 CLI 경로를 받는다.

## 11. 구현 단계

| 단계 | 내용 | 검증 |
|---|---|---|
| **1. 좌석과 출처** | `agent_start{preset, role, group}`, 과일 주소 배정, 첫 요청 머리말(진입 줄·`role`·주소), `agent_entry_point`·`point_agent_docs`·`pointAgentEntry` 삭제, `origin`(큐·기록·`unsent`), UI 역할 접두어 삭제·주소 칩·출처 배지 | `cargo test -p loom_agent_session -p skill_bake`, `pnpm test` |
| **2. 관계표** | `Wiring` 스키마, 엣지 `roundTrips`·Role `peerRoundTrips`(`.loom` 스키마, 인스펙터 편집, 범위 검증), 게시 시 `xhana.json` 쓰기, 통신 슬롯 문구 교체 | `cargo test -p skill_bake`, `pnpm test` |
| **3. 통신과 CLI** | 식별(§7), 카탈로그, `request`·`respond`·`peers`·`read`·`open`·`close`, 워커 쌍 왕복 한도, `workspace` 탭 추가·제거 함수, `web_host` client, `app/xhana`, 사이드카 빌드 | `cargo test -p web_host -p loom_host -p loom_agent_session -p loom_workspace`(방향 전환 계수·단방향 무제한·루트 쌍 제외·사용자 입력 초기화·`LIMIT` 메시지, 루트·자기 닫기 거부, 탭 한도), 헤드리스 `serve` + `xhana` 통합 테스트, 실제 claude·agy·codex 그룹으로 `open` → 요청·응답 왕복(같은 역할끼리 교차 검증 포함) → `read` → `close` |
| **4. 문서** | `architecture.md`(계약 표·사례 표), `features.md`(명령·CLI·§7 "에이전트에 보내는 것"), `INDEX.md` 갱신, 이 계획서 삭제 | 문서와 코드 대조 |

## 12. 검증 기록

| 항목 | 결과 |
|---|---|
| Codex 샌드박스(Windows `elevated`, `:workspace`·`:read-only`)에서 `127.0.0.1` 접속 | 통과. 2026-12-17, `codex sandbox`로 `/api/version` 200 확인 |
| Codex 샌드박스 안의 환경 변수 상속 | 통과. `XHANA_SESSION` 전달 확인 |
| 과일 이름 16개가 각 에이전트 모델에서 토큰 1개인지 | 1단계에서 토큰 계산으로 확인하고, 아닌 이름은 교체 |
| 실제 어댑터 도구 셸(claude·codex·agy)이 `PATH`·`XHANA_*`를 유지하는지 | 3단계 통합 확인에서 판단 |
| `pnpm tauri dev`에서 `externalBin`이 제자리에 놓이는지 | 3단계에서 판단 |
