# xhana 다음 단계 명세 — 작업 예약 · 완료 알림

> 기준: 브랜치 `xhana-comm` @ `2d2a851` (2026-12-17). 이 문서는 이어서 구현하기 위한 명세다. 구현이 끝나면 확정 내용을 `architecture.md`·`features.md`로 옮기고 이 문서는 삭제한다(10-1, 10-2). 같은 이유로 끝난 계획서 `docs/xhana-plan.md`도 삭제 대상이다.

---

## 1. 지금 있는 것

| 영역 | 현재 | 위치 |
|---|---|---|
| 좌석 | 세션의 `preset`·`role`·`group`·과일 주소. 첫 요청에 진입 줄·`role`·`Your address` 한 번 | `modules/agent_session` (`saved.rs`, `lib.rs`) |
| 편지 | 출처가 붙은 프롬프트(`Origin`: user·request·response·command·notice). 받는 쪽 머리말은 `[xhana …]`·`Your address`·`Reply to`/`From` | `entry.rs`, `lib.rs`의 `frame` |
| 명령 표 | `XHANA`·`XHANA_ERRORS` 하나를 CLI와 호스트가 공유 | `core/contract` |
| 명령 | `peers`·`request`·`respond`·`peek`·`open`·`close`·`compact`·`resume` | `agent_session/src/talk.rs`, `app/host/src/xhana.rs` |
| 재개 예약 | `xhana resume`(UI 자동 재개도 같음): 멈춘 좌석을 한도 해제 시각(또는 N분 뒤)에 **깨우기만** 한다. 멈춘 프롬프트는 이미 대화에 있으므로 `WAKE` 한 줄(출처 `resume`)만 넣는다. 메모리, 세션당 하나 | `Sessions::schedule_retry` |
| 중단 보고 | 워커 좌석이 멈추면 루트 큐에 `[xhana notice]` 즉시 | `Shared::report_stop` |
| 관계표 | `published/<key>/xhana.json`: 역할 → {상대 역할: 워커 쌍 왕복 한도} | `skill_bake/src/wiring.rs`, 계약 `Wiring` |
| 알림 | Web Push 파이프라인. `Note::{Test, QuotaReset, TaskComplete}`, 설정 `notifications.{quotaReset, taskComplete, quietHours, quietStart, quietEnd, tzOffset}`, 페이로드는 코드만(`{"kind": …}`), 문구는 `public/sw.js` | `modules/push`, `core/policy` |

**확인된 공백:** `Note::TaskComplete`와 설정 `notifications.taskComplete`는 있지만 **보내는 곳이 없다**(`push.notify(TaskComplete)` 호출 없음). 아래 B가 이 자리를 채운다.

---

## 2. 원칙

1. **시스템이 관측할 수 있는 것은 시스템이 처리한다.** 완료 알림은 에이전트가 보내지 않는다. 에이전트용 알림 명령은 만들지 않는다.
2. **스킬은 필요할 때만 읽힌다.** 알림 설정은 사용자·그래프의 몫이라 에이전트 문서가 다루지 않는다. 예컨대 `resume`에는 알림 인자가 없으므로 "재개 예약" 스킬은 알림 문서를 읽을 일이 없다.
3. **반복되는 것은 저장하고 시스템이 굴린다.** 정기 작업이 한 번 걸리면 오케스트레이터가 매번 명령하지 않아도 돈다.
4. **같은 지시를 매번 주입하지 않는다.** 첫 실행과 이후 실행의 프롬프트를 나눈다.
5. **정기 알림은 따로 두지 않는다.** 정기 작업이 끝날 때 완료 알림 한 번이면 된다. 알림만 따로 필요한 경우는 1회성뿐이다.

---

## 3. 기능 A — 작업 예약 (`xhana schedule`)

### 3.1 명령

```
xhana schedule <address> (--at <TIME> | --every <N>m|h|d [--start <TIME>])
               --first <PROMPT> [--then <PROMPT>] [--notify]
xhana jobs
xhana unschedule <job>
```

| 인자 | 뜻 |
|---|---|
| `<address>` | 작업을 받을 좌석(자기 자신 포함) |
| `--at TIME` | 1회. `09:00`(다음으로 오는 그 시각) 또는 `2026-12-18 09:00` |
| `--every N{m,h,d}` | 반복 주기. `--start TIME`이 없으면 지금부터 한 주기 뒤 |
| `--first PROMPT` | 첫 실행에 보내는 프롬프트(작업 전체 지시). `-`면 stdin |
| `--then PROMPT` | 두 번째부터 보내는 짧은 프롬프트(예: "오늘 분량 진행"). 없으면 `--first`를 다시 보낸다 |
| `--notify` | 실행이 끝날 때마다 완료 알림 1회(§4의 시스템 알림. 사용자의 전역 설정·방해 금지 시간은 그대로 적용) |

* 시각은 사용자 설정 `notifications.tzOffset`의 현지 시각으로 해석한다.
* 결과: `job: j3`, `next: 2026-12-18 09:00 (in 14 h 20 min)`.
* `jobs`: 내 그룹의 예약(`job`·대상 주소·규칙·다음 실행·`notify`). `unschedule`: 취소.
* 명령 표에 필요한 것: 값 없는 스위치(`--notify`)를 위한 `ArgForm::Switch`. 나머지는 기존 `Flag`·`Word`로 된다.

### 3.2 받는 쪽

* 출처 `Origin::Scheduled { job, run }`. 프레임:
  ```
  [xhana scheduled]
  Your address: pear
  Job: j3 (run 4)
  ---
  오늘 분량 진행
  ```
* 첫 요청이면 진입 머리말이 앞에 붙는다(기존 규칙 그대로).
* UI 배지: "예약 작업 j3".

### 3.3 실행 규칙

* **쌓이지 않는다:** 같은 작업의 이전 실행이 아직 큐에 있거나 진행 중이면 이번 회차는 건너뛰고 다음 시각으로 넘긴다.
* **멈춘 좌석:** 끝난 좌석은 되살린 뒤 보낸다(`awake`). 사용량 한도에 걸리면 기존 중단 보고와 `resume`이 처리한다.
* **좌석이 사라짐:** 대상 탭이 닫히면 그 작업도 지운다.
* **앱이 꺼져 있던 동안**(결정 필요 D-3): 제안 — 지난 1회성은 켜질 때 한 번 실행, 반복은 놓친 회차 중 한 번만 실행하고 다음 미래 시각으로.

### 3.4 구조

| 구성 | 위치 | 책임 |
|---|---|---|
| `modules/agenda` (신규, 이름 가칭) | 모듈 | 예약 목록의 단일 작성자(`agenda.json`, `storage_io` `Record::Agenda`), 다음 시각 계산, 타이머 루프 하나, 회차·건너뛰기·놓친 회차 규칙 |
| 계약 `SeatQueue` (소유 `agent_session`) | `core/contract` | `resolve(group, address) → tab`, `deliver(tab, text, origin) → Result`, `busy_with(tab, job) → bool`. `agent_session`이 구현, app이 주입(6-1) |
| `agent_session` | 모듈 | `SeatQueue` 구현(지금 `talk.rs`의 `awake`·`enqueue`를 계약으로 노출), `Origin::Scheduled`, 프레임 |
| `app/host/src/xhana.rs` | 배선 | `agent_schedule`·`agent_jobs`·`agent_unschedule` → `agenda` |
| UI | 화면 | 그룹의 예약 목록·취소(`Manage` 명령 `agenda_list`·`agenda_cancel`) |

* `core/scheduler`(FSA의 "처리 용량 허가")와는 다른 것이다. 이름을 겹치지 않는다.
* `agenda`는 무엇을 할지 판단하지 않는다. 저장된 시각에 저장된 프롬프트를 넣을 뿐이다(8-9의 워크플로 모듈과 같은 자리).

저장 레코드(안):

```json
{ "id": "j3", "group": "<root tab>", "tab": "<target tab>", "address": "pear",
  "rule": { "every_s": 86400, "next_at": 1766019600 } ,
  "first": "…", "then": "…", "notify": true,
  "runs": 3, "by": "apple", "created_at": 1765940000 }
```

### 3.5 권한

* 같은 그룹 안에서만. 대상은 자기 자신이거나, 관계표상 대화할 수 있는 좌석(기존 `request`와 같은 규칙).
* 루트 전용으로 좁힐지는 결정 필요(D-1).

### 3.6 스킬

* 오케스트레이터용 "작업 예약" 스킬 하나: 명령 세 줄 + 규칙("사용자가 요청한 반복·시각만 건다", "`--first`에 전체 지시, `--then`에 이어갈 한 줄").
* 워커가 자기 정기 작업을 걸 수 있게 할지에 따라(D-1) 워커 스킬에도 붙인다.
* 알림 문서는 따로 없다. `--notify`는 이 스킬 안의 인자 한 줄로 끝난다.

---

## 4. 기능 B — 역할별 작업 완료 알림

### 4.1 동작

* 좌석 세션의 턴이 정상 종료(`EndTurn`)하면, 그 역할의 완료 알림이 켜져 있을 때 시스템이 `Note::TaskComplete`를 보낸다.
* 전역 `notifications.taskComplete`가 꺼져 있거나 방해 금지 시간이면 보내지 않는다(기존 `Push::notify` 규칙).
* 예약 작업의 `--notify`는 역할 설정과 무관하게 그 실행에 한 번 보낸다.
* 에이전트는 알림을 보내지 않는다. 에이전트용 알림 명령도, 알림 스킬도 없다.

### 4.2 설정 위치

* Role 노드 속성 `notifyDone: bool`(기본값은 결정 필요 D-4). 인스펙터 토글.
* 베이크 때 `xhana.json`에 함께 굽는다. `Wiring`에 `notify: { role: bool }` 필드 추가(가산 변경).
* 좌석 없는 세션은 역할이 없으므로 전역 설정만 따른다(결정 필요 D-5).

### 4.3 흐름

```
agent_session  턴 종료(EndTurn) ─┐  (좌석의 role 알림 켜짐, 또는 Scheduled{notify} 실행)
                                 └─ 세션 사실 콜백 TurnDone{tab, role, address}
app (6-6 배선)  ─▶ push.notify(TaskComplete) (전역 토글·방해 금지 적용)
public/sw.js    ─▶ "pear(worker) 작업이 완료되었어요"   ← 페이로드에 역할·주소를 실을지 D-6
```

* `agent_session`은 `push`를 모른다. 지금 `wake(tab)` 콜백처럼 세션 사실을 콜백으로 내보내고 app이 연결한다. 콜백의 모양은 `todo.md`의 "세션 사실"(`SessionFact`) 하나로 정한다.
* 같은 콜백이 A의 `notify` 실행에도 쓰인다.

---

## 5. 1회성 알림

* 정기 알림은 만들지 않는다(§2-5).
* 1회성 알림의 쓰임: "3시에 알려줘" 같은 사용자 요청. 제안 — `xhana schedule <자기 주소> --at 15:00 --notify --first "<할 일>"`로 충분한지, 프롬프트 없는 알림 전용 예약(`--notify`만)이 필요한지 결정(D-7).
* 알림 문구에 사용자가 쓴 내용을 실으면 잠금 화면 노출 정책(현재: 코드만 보내고 문구는 서비스 워커가 만든다)과 충돌한다. 내용 없이 "예약한 알림 시각이에요"만 보낼지 함께 정한다.

---

## 6. 궁극 방향 (이번 범위 밖)

* 복잡한 반복 작업은 에이전트가 스스로 스크립트로 만들고 `.loom`을 수정해 노드(Script)로 붙인다. 그러면 정기 작업의 `--then`은 "스크립트 실행" 한 줄이 된다.
* 선행 조건:
  * `.loom` 쓰기는 지금 UI의 `save_preset`(스키마 검증·리비전·게시)만 거친다. 에이전트가 파일을 직접 고치면 검증과 게시를 건너뛴다. 에이전트용 프리셋 편집 경로(명령 또는 파일 감시 + 검증)가 필요하다.
  * 게시된 문서(`published/<key>/`)가 바뀌면 이미 진입 머리말을 받은 세션은 다시 읽지 않는다. 다시 읽힐 시점을 정해야 한다.

### 6.1 아이디어: 스킬 빌더 세션

* 스킬을 만드는 노드나 "스킬 만들기" 스킬은 두지 않는다. 대신 앱에 **스킬 빌더 세션**을 내장한다: 에이전트가 사용자와 대화하며, 우리가 정한 고정 규칙에 맞는 스킬·역할 문서와 그래프를 만들어 낸다.
* 필요한 지식(블록 템플릿·제목 키, 그래프 규칙, 통신·모델 슬롯, `xhana` 명령 표, 관계표·왕복 한도)은 이미 코드에 데이터로 있다(`block-templates.json`, `graph-rules.json`, `locales/`, `XHANA`). 빌더의 지식 문서는 이 데이터에서 **생성**해 진입 머리말처럼 넣는다. 손으로 쓴 사본을 두지 않는다(단일 출처).
* 결과는 반드시 검증 경로로 들어간다(`.loom` 스키마 검증 → 저장 → 게시). §6의 "에이전트용 프리셋 편집 경로"가 이 기능과 같은 선행 조건이다.
* 범위: 별도 단계. 작업 예약·완료 알림 이후.

---

## 7. 구현 단계

| 단계 | 내용 | 검증 |
|---|---|---|
| 1. 완료 알림 | 세션 사실 콜백(`TurnDone`), app → `push.notify(TaskComplete)`, Role `notifyDone`(스키마·인스펙터·검증), `Wiring.notify` | `cargo test -p loom_agent_session -p skill_bake -p loom_push`, `pnpm test` |
| 2. 예약 모듈 | `modules/agenda`(레코드·다음 시각·건너뛰기·놓친 회차·저장), 계약 `SeatQueue`, `Origin::Scheduled`·프레임 | `cargo test -p loom_agenda`(가짜 시계·가짜 `SeatQueue`) |
| 3. 명령 | `schedule`·`jobs`·`unschedule`, `ArgForm::Switch`, 호스트 배선, UI 목록·취소 | `cargo test -p loom_host -p web_host --features client`, 헤드리스 `serve` + `xhana` |
| 4. 스킬·문서 | "작업 예약" 스킬 JSON, `architecture.md`·`features.md`·`INDEX.md`, 이 문서 삭제 | 문서와 코드 대조 |

---

## 8. 결정 필요

| # | 사안 | 제안 |
|---|---|---|
| D-1 | 예약을 걸 수 있는 좌석 | 그룹 안 누구나, 대상은 자기 자신 또는 대화 가능한 좌석. 워커가 남에게 거는 것까지 막으려면 루트 전용 |
| D-2 | 반복 규칙 표현 | `--every N{m,h,d}` + `--start`. 요일·크론식은 필요해질 때 |
| D-3 | 앱이 꺼져 있던 동안 놓친 회차 | 1회성은 켜질 때 한 번, 반복은 한 번만 따라잡고 다음 미래 시각으로 |
| D-4 | Role `notifyDone` 기본값 | 끔(사용자가 켠 역할만 알림). 루트 역할만 기본 켬도 가능 |
| D-5 | 좌석 없는 세션의 완료 알림 | 전역 설정만 따름 |
| D-6 | 알림 페이로드에 역할·주소 | 코드 + 역할 키·주소(사용자 내용 아님)까지는 허용 |
| D-7 | 1회성 알림 | 예약 작업 + `--notify`로 처리, 알림 전용 예약은 만들지 않음 |
| D-8 | 실행 회차의 대화 기록 | 일반 턴과 같이 쌓임(보관 한도 `chat.historyLines`로 자연 정리) |

---

## 9. 실기 확인이 남은 항목 (이번 단계에서 이어받음)

* 실제 claude·agy·codex 도구 셸에 `PATH`·`XHANA_*`가 유지되는지.
* 어댑터가 `compact` 명령을 광고하는지, ACP로 보낸 `/compact`가 명령으로 실행되는지.
* 사용량 한도 오류에 `resets_at`이 실려 오는지(없으면 `resume`은 `--in`이 필요).
* 과일 이름 16개가 각 모델에서 토큰 1개인지.
