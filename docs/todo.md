# TODO

### UI 계층 수정 (사이드바)
에이전트 생성 + 버튼 누르면 사이드바가 닫힘, 생성됐는지 확인이 불가. 안닫히게

### UI 계층 수정 (터미널 화면)
터미널탭에서 스와이프 사이드바 안먹음
터미널탭에서 왼쪽 스와이프로 최근 사용한 명령어 보기 기능
터미널 탭에서 입력창 따로 만들기
자동추천


### UI 계층 수정 (설정화면)
한도리셋알림 몇개 켜져있는지 설정창에 보여주기

### 스킬노드
노드 프로퍼티 디자인 개선
json깨진것 바로잡기, 코드가 진실이고 json이 못따라온것

도큐멘트 라우팅 기능, 도큐먼트 노드 추가

필독 태그

### xhana 마무리 — 질문(askuser) · 알림 · 브랜치 좌석

> 다른 세션이 이어서 구현하기 위한 인계 문서다. 규칙은 `CLAUDE.md`(메타)와 `docs/architecture.md`(인스턴스)가 정본이고, 여기는 이번 건의 방향·뼈대·결정만 담는다. 끝나면 확정 내용을 `architecture.md`·`features.md`로 옮기고 이 절은 지운다(10-1, 10-2). 작업 예약·완료 알림의 상세는 `docs/xhana-next.md`.

#### 1. 앱 철학 (사용자에게 받은 방향)

* **점진적 문서 공개가 핵심이다.** AI의 컨텍스트를 아끼는 것이 이 앱의 존재 이유다. 스킬 베이크가 노드로 라우팅한 문서로 CLI 명령을 공개하고, 필요한 정보는 필요한 에이전트만 받는다.
* **주입은 아주 작다.** 좌석 주소는 터미널 해시가 아니라 짧은 과일 이름이다. 시스템이 에이전트에게 넣는 글은 진입 머리말과 편지 머리말뿐이다.
* **CLI 명령은 원소다.** "AI가 복잡하게 할 일을 한 줄로 처리해 준다." 수직 계층이 없다: 워커든 오케스트레이터든 자기에게 공개된 스킬의 명령을 쓸 뿐이다.
* **앱은 명령에 연결된 기능을 부르고, 보여주거나 예약한다.** 과설계가 필요 없고 있을 수도 없는 구조다. CLI에 더할 것은 질문·알림·브랜치 좌석으로 끝이다.
* **미출시 앱이다.** 마이그레이션·호환 코드를 넣지 않는다.

#### 2. 배선 명세 — 방향마다 타입 하나, 경로 하나

타입을 하나로 묶어 두면 공통 배선은 길게(한 번 만들고 모두가 지난다), 기능별 분기는 짧게(타입에 변형 하나, 표에 행 하나) 간다. 아래가 지금 코드의 모양이다. 새 기능은 이 모양 안에서 얹는다.

| 방향 | 유일한 타입 | 유일한 경로 | 새 기능이 더하는 것 |
|---|---|---|---|
| 에이전트 → 시스템 | `XhanaVerb`(명령 표 `XHANA`, 거절 표 `XHANA_ERRORS`, `core/contract`) | CLI 공통 파서 → host 호출 → `app/host/src/xhana.rs`의 갈래 하나 → **`Sessions` 메서드 하나** | 표에 행 하나, 갈래에 한 줄, 인자 구조체 하나(일치 테스트 `every_command_in_the_table_reads_into_its_arguments`에 한 줄) |
| 시스템 → 에이전트(글) | `Origin`(`agent_session/src/entry.rs`) | `Inner::brief`(진입 머리말) + `Inner::frame`(편지 머리말), 둘 다 `agent_session/src/lib.rs` | `Origin` 변형 하나와 `kind`·`from`·`label`에 한 줄씩 |
| 시스템 → 사용자 · 다른 모듈 | `SessionFact`(`core/contract`, 소유 `agent_session`) | `Sessions::new`의 `hear(tab, fact)` 하나 → app이 `push.hear(fact)`에 잇는다(`app/host/src/lib.rs`) | 변형 하나, 내보내는 곳 한 곳, `Push::hear`의 match 한 줄 |
| 좌석 자리(동기 질의) | 계약 `SeatPlaces`(`core/contract`, 소유·구현 `loom_workspace::Seats`) | `Sessions::set_places`로 앱이 한 번 주입(6-1). `open_seat`·`close_seat`만 쓴다 | 메서드 인자 하나(브랜치) |
| 시스템 → 에이전트(설정) | ACP 세션 설정(`mode` 등, policy) | 세션이 열릴 때 `agent_session` | — |
| 사용자 → 에이전트 | 프롬프트, 질문 답, 권한 답 | UI 명령 → `agent_session` | — |

규칙:
* **갈래 하나 = 모듈 호출 하나.** `xhana.rs`·`commands.rs`의 갈래는 인자를 타입으로 읽고, 모듈 메서드 하나를 부르고, 답을 그대로 돌려준다. 여러 모듈을 차례로 부르거나, 실패하면 되돌리거나, 조건으로 고르는 순간 그 일은 모듈의 것이다(5-2).
* **에이전트에게 가는 글은 한 곳에서 만든다.** 진입 머리말(`ENTRY_MARK` + 게시된 진입 경로, `role`, `Your address`)과 편지 머리말(`[xhana <kind>]`, `Your address`, `<label>: <from>`)을 `agent_session`이 데이터로 만든다. `peek`의 출처 표시(`<kind> from <from>`)와 UI 배지도 같은 종류 낱말(`Origin`의 직렬화 `kind`)을 쓴다.
* **사실과 변경 신호는 다르다.** `wake(tab)`은 "다시 읽어라"(33 ms마다 올 수 있는 고빈도 신호), `SessionFact`는 "이 일이 있었다"(저빈도, 6-8)다. 둘을 섞지 않는다.
* **해석은 듣는 쪽이 한다.** `agent_session`은 사실만 내보낸다. 어떤 Note를 언제 보낼지는 push가 정한다. app은 잇기만 한다.
* **동기로 답이 필요한 것은 계약, 일어난 일은 사실.** 좌석 탭이 생겨야 세션을 열 수 있으므로 자리는 계약(`SeatPlaces`)으로 묻고, 실패하면 `open_seat` 안에서 되돌린다. 알림처럼 몰라도 진행되는 것만 사실로 보낸다.
* **사람이 결정할 일은 사람 쪽으로만 간다.** 권한 요청과 질문지는 세션 상태(UI)와 `WaitingOnUser` 사실(push)로만 나간다. 편지로 에이전트에게 보내지 않는다.
* **권한 요청에는 사람만 답한다.** 앱이 자동으로 승인하지 않고, 에이전트가 다른 에이전트의 권한 요청에 답하는 명령도 없다. 답을 덜 묻게 하는 것은 에이전트 자체의 `mode`(설정 `agents.permissionMode`)의 몫이다.

`SessionFact`:

| 사실 | 언제 | push | 코드 |
|---|---|---|---|
| `Limited { resets_at }` | 사용량 한도로 멈춤(멈출 때 한 번, 좌석이든 아니든) | `QuotaReset`을 해제 시각에(토글·방해 금지 적용, 같은 시각은 한 번) | 있음 |
| `TurnDone { notify }` | 턴 정상 종료. `notify` = 좌석 역할의 `notifyDone`(xhana-next §4.2) | `TaskComplete` | 추가할 것 |
| `WaitingOnUser` | 권한 요청이나 질문지가 생겨 사람 답을 기다리기 시작할 때(상태가 바뀔 때 한 번) | Note `waiting`(토글 `notifications.waitingOnUser`, 기본 켬) | 추가할 것 |

#### 3. 기능을 배선에 얹기

세 기능 모두 새 경로가 없다. 2절의 타입에 변형·행을 더할 뿐이다.

| 기능 | 에이전트 → 시스템 | 시스템 → 에이전트 | 시스템 → 사용자 | 좌석 자리 |
|---|---|---|---|---|
| 질문 `askuser` | `XHANA` 행 하나: `xhana askuser [YAML \| -]` → `asked: q2` | `Origin::Answer { question }` | 세션 상태의 대기 질문지(UI 질문창) + `WaitingOnUser` | — |
| 알림 | — | — | `SessionFact` 변형 두 개 + push의 Note | — |
| 브랜치 좌석 | `open`에 `--branch` 인자 하나 | — | — | `SeatPlaces::place(group, role, branch)` |

##### 3.1 질문 — `xhana askuser`

* 받는 쪽은 사용자뿐이다. 좌석끼리 묻는 것은 `request`·`respond`로 한다.
* AI는 스키마에 맞춘 YAML을 명령의 메시지로 넣는다(`-`면 stdin, 기존 `ArgForm::Message`). CLI는 전달만 하고, 해석·검증·보관은 `agent_session`이 한다. 앱은 우리 스키마로 질문창을 조립해 보여줄 뿐 내용을 해석하지 않는다.
* 질문지는 단계(`steps`)로 되어 있고, 단계마다 질문 · 방향 · 제안을 담는다. **직접 입력은 AI가 정하지 않는다:** 모든 단계에 우리 GUI가 "직접 쓰기"를 붙인다.

```yaml
title: 배포 전 확인              # 선택
steps:
  - question: 어느 브랜치에 병합할까요?
    direction: 이번 주 릴리스라 main 직접 병합은 피하고 싶어요   # 선택. 묻는 이유, AI가 기우는 쪽
    suggestions:                 # 선택. 없으면 직접 쓰기만
      - label: release/1.2
        detail: 지금 안정화 중인 브랜치   # 선택
      - label: main
  - question: 마이그레이션 노트를 같이 쓸까요?
    suggestions:
      - label: 예
      - label: 아니요
```

* 답 편지: 머리말(`[xhana answer]`, `Your address`, `Question: q2`) 뒤에 단계마다 `1. <질문> → <고른 제안 또는 직접 쓴 글>`. 답하지 않고 닫으면 `declined` 한 줄. 머리말의 `Question: q2`는 `Origin::label`/`from`과 같은 모양으로 `frame`에 한 줄 더하면 된다.
* 막고 기다리지 않는다. 에이전트 도구에는 실행 시간 한도가 있고, 사용자는 몇 시간 뒤에 답할 수 있다. 답은 편지로 다음 턴을 연다.
* 한도를 둔다(6-9): 단계 수, 단계당 제안 수, 글자 수. 넘으면 `ARGS`.
* 좌석 세션만 쓴다. 대기 질문지는 세션 저장에 포함한다.
* 정할 것: YAML 파서 크레이트, 한도 값.

##### 3.2 알림

* 2절의 `SessionFact` 표 그대로. `TurnDone`은 `Inner::finish`가 `EndTurn`을 볼 때, `WaitingOnUser`는 `AgentUpdate::Permission`(그리고 질문지)이 상태를 `AwaitingPermission`으로 바꿀 때 내보낸다. 내보내는 모양은 `Shared::report_stop`의 `Limited`와 같다.
* 토글·방해 금지 시간은 push가 policy에서 읽는다(`Push::at`). 알림에는 코드만 싣는다(도구 제목·질문 문구는 잠금 화면에 싣지 않는다). 문구는 `public/sw.js`.
* `waitingOnUser` 기본 켬: 파이프라인이 사람 때문에 멈췄다는 유일한 신호이고, 대기가 시작될 때 한 번만 간다. 턴마다 가는 `taskComplete`(기본 끔)와 다르다.
* 루트 에이전트에게 가는 중단 보고(`report_stop`, `[xhana notice]`)는 오류·종료를 알리는 편지로, push 알림과 별개다. 권한 대기는 루트에게 보내지 않는다(루트는 `peers`·`peek`로 상태를 본다).

##### 3.3 브랜치 좌석 — `xhana open … --branch`

* `SeatPlaces::place`에 `branch: Option<&str>`를 더한다. `Seats`가 그 워크스페이스 폴더에서 worktree를 마련한다. git 명령은 `core/contract`의 git 계약에 worktree 메서드를 더하고 `integrations/git_cli`가 구현, 앱이 `Seats`에 주입한다(모듈끼리 이름으로 부르지 않는다).
* 위치는 저장소 밖 형제 폴더 `<저장소>.worktrees/<브랜치>`(브랜치의 `/`는 `-`로). 저장소 안이면 검색·빌드가 사본을 같이 보고, 앱 데이터 폴더면 찾기 어렵고 앱 데이터와 함께 사라진다.
* 있으면 쓰고 없으면 만든다: 그 브랜치의 worktree가 있으면 그 폴더, 브랜치만 있으면 `git worktree add <폴더> <브랜치>`, 둘 다 없으면 저장소 HEAD에서 새 브랜치. 다른 곳에 체크아웃된 브랜치는 git의 거절을 그대로 돌려준다.
* 좌석을 닫아도 worktree는 지우지 않는다(`SeatPlaces::remove`는 탭만 뺀다). UI에서 사용자가 지울 때만 `git worktree remove`(강제 옵션 없음).
* 병합은 CLI 일이 아니다.
