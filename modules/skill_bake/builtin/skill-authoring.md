# 스킬 빌드법 (프리셋 `.toml` 작성 가이드)

사용자 스킬 프리셋(`.toml`) 제작·수정 가이드. 스키마에 없는 필드가 하나라도 있으면 앱이 파일 전체를 거부한다.

## 1. 입출력 및 주의사항

- UTF-8 단일 `.toml` 파일, 형식 버전 `version = 12`.
- 기존 프리셋 수정 시 스킬 화면 ⋯ 메뉴의 **.toml 내보내기** 파일에서 시작하고, 요청과 무관한 부분은 그대로 둔다.
- 적용은 사용자가 **.toml 가져오기**로 수행한다(기존 프리셋 유지, 워크스페이스 적용은 사용자가 선택).
- `system_` 접두사 노드는 앱 내장 전용이므로 프리셋 파일에 작성하거나 참조하면 거부된다.
- 앱 데이터 폴더의 프리셋 파일을 직접 수정하지 않는다(앱 메모리 상태가 덮어씀).

## 2. 노드 종류와 배치 기준

에이전트는 `.toml` 원문이 아니라 앱이 Markdown으로 변환한 문서를 `xhana read <경로>`로 읽는다.  
상위 문서에는 하위 노드의 **경로와 `description` 한 줄만** 실리므로, `description`에는 반드시 **언제 읽어야 하는지** 적는다. 연결되지 않은 노드는 에이전트에게 노출되지 않는다.

| 내용 | 위치 |
|---|---|
| 모든 역할 공통 규칙 | `entry.blocks` |
| 특정 역할의 상시 책임·규칙 | `roles.<id>.blocks` |
| 조건부·공유 작업 절차 | `skills.<id>` + 역할 `stack` |
| 참고 정보·영속 기록 문서 | `docs.<id>` + 역할/스킬 `stack` (기록 파일 경로는 앱이 자동 첨부) |
| `xhana` 명령 가이드 | `commands.<id>` + 역할 `commands` |
| 역할 간 대화 허용 / 사용자 진입 역할 | `[[edges]]` (`roles ↔ roles`, `entry → roles`) |
| 모델 추천 순서 | `roles.<id>.modelPreferences` |
| 플러그인 | `.toml`에 적지 않음. 역할에 `{ slot = "plugins" }`만 두고 `xhana place-plugin`으로 연결 |

사용자가 제공하지 않은 기준·역할·CLI 규칙은 지어내지 않고 먼저 묻는다.

## 3. 스키마 (`version = 12`)

`?`는 생략 가능. 빈 값(`""`, `[]`, `false`)은 적지 않고 필드를 생략한다.

```
Preset = {
  version: 12                        # 필수, 최상단
  name?: string                      # 표시 이름 (최대 48자)
  entry: Entry                       # 필수
  roles?:    { <id>: Role }          # [roles.<id>]
  skills?:   { <id>: Skill }         # [skills.<id>]
  commands?: { <id>: Document }      # [commands.<id>] (position 미사용)
  docs?:     { <id>: Document }      # [docs.<id>]
  island?:   Loose[]                 # [[island]] (미연결 보존용, 신규 생성 금지)
  edges?:    Edge[]                  # [[edges]]
}

id    = ^[a-z][a-z0-9-]{0,63}$       # 섹션 내 유일
Point = [int x, int y]
Words = { text: string, en?: string }

Entry    = { position?: Point, blocks?: Block[], settings?: EntrySettings }
Role     = { position?: Point, description?: Words, stack?: string[], commands?: id[],
             blocks?: Block[], settings?: RoleSettings, modelPreferences?: ModelKey[] }
Skill    = { position?: Point, description?: Words, stack?: string[], blocks?: Block[], settings?: DocSettings }
Document = { position?: Point, description?: Words, blocks?: Block[], settings?: DocSettings }

DocSettings   = { thinking?: string, rules?: string[] }
EntrySettings = DocSettings + { messageDirectory?: string }
RoleSettings  = DocSettings + { messageLang?: string, messageFormat?: string,
                                notifyDone?: bool, peerRoundTrips?: 1..100 }

Block     = TextBlock | AutoBlock
TextBlock = { title?: Words, body?: Words }
AutoBlock = { slot: Slot, title?: Words, description?: Words }
Slot      = "roles" | "references" | "commands" | "plugins" | "communication" | "instructions"

Edge  = { from: Path, to: Path, sourcePort?: 0..11, targetPort?: 0..11, roundTrips?: 1..100 }
Loose = { position: Point } + { commands: id[] } | { modelPreferences: ModelKey[] }
```

### 주요 설정 필드
- `text` / `en`: `en`이 있으면 에이전트는 `en`을 읽는다. `text`를 수정했으면 `en`도 함께 갱신하거나 삭제한다(`text` 없이 `en` 단독 불가).
- `thinking`: 추론 언어(예: `"English"`). `rules`: `instructions` 슬롯에 출력될 규칙 목록.
- `messageDirectory`: 에이전트 간 파일 교환 폴더(생략 시 앱 임시 폴더).
- `messageLang` / `messageFormat`: 대화 언어 및 형식(`md`(기본), `yaml`, `txt`, `json`, `inline`).
- `notifyDone`: `true`면 턴 종료 시 사용자 알림(사용자 대면 역할만 사용).
- `peerRoundTrips` / `roundTrips`: 워커 간 발화 전환 한도(기본 5). 질의응답 K회 허용은 `2K - 1`. 사용자 직접 세션은 무제한.
- `ModelKey`: `"에이전트/모델"` 또는 `"에이전트/모델/강도"`(예: `"claude/opus/high"`). 사용자가 주거나 기존 파일에 있던 키만 사용한다.

## 4. 관계 (`stack` / `[[edges]]`) 및 자동 블록

### `stack`
- 역할: `skills.<id>`, `docs.<id>`, `"commands"`, `"modelPreferences"`
- 스킬: `docs.<id>`
- 역할에 `commands` 필드가 있으면 `stack`에도 `"commands"`가 있어야 한다(`modelPreferences`도 동일). 역할의 `commands`에는 경로가 아니라 `id`만 적는다.

### `[[edges]]`

| `from` | `to` | 의미 |
|---|---|---|
| `entry` | `roles.<id>` | 사용자가 직접 세션을 열 수 있는 역할 |
| `roles.<id>` | `roles.<id>` | 상호 대화·생성 허용 (두 역할 사이 1개만, 위임하는 쪽이 `from`) |
| `entry` / `roles` / `skills` | `skills`(스킬→스킬 불가) / `docs` | `stack`과 동일 (`entry`는 `stack`이 없으므로 edge로 연결) |

- `roundTrips`는 역할↔역할에만 사용. 자기 참조 및 이미 `stack`에 넣은 중복 연결 금지.

### 자동 블록 (`slot`)
**`blocks`를 직접 작성하면 기본 자동 블록이 비활성화된다.** 누락된 `slot`은 에이전트에게 전달되지 않으므로 아래 필수 슬롯을 항상 포함한다(내용이 비면 자동 생략됨).

| 노드 | 필수 `slot` |
|---|---|
| `entry` | `references`, `instructions` (`roles`는 필요 시) |
| `roles` | `references`, `commands`, `plugins`, `communication`, `instructions` |
| `skills` | `references`, `instructions` |
| `commands`, `docs` | `instructions` |

- 동일 `slot` 중복 금지. 자동 블록이 채우는 목록을 본문에 수동으로 중복 기재하지 않는다.

## 5. 앱이 지원하는 `xhana` 명령

사용자 프리셋에서 명령 문서(`[commands.<id>]`)를 작성할 때 참고하는 앱 지원 명령 목록이다. 없는 명령이나 플래그를 만들지 않는다. (`xhana read`는 앱이 자동 안내하므로 별도 명령 문서를 만들지 않는다.)

| 명령 | 설명 |
|---|---|
| `xhana peers` | 대화 가능한 좌석과 상태 조회 |
| `xhana create <역할 경로> --model <모델 키> [--branch <브랜치>]` | 새 워커 생성 후 주소 반환 |
| `xhana request <주소> [--wait <초>] [--file <파일>]... [메시지 \| -]` | 작업·질문 전송 (`--wait`는 응답을 그 시간까지 기다려 바로 출력, 늦은 응답은 새 메시지로 도착). 플러그인은 `plugins.<이름>` |
| `xhana respond <주소> [--file <파일>]... [메시지 \| -]` | 요청 응답 (`Reply to` 주소 사용) |
| `xhana peek <주소> [-n <줄 수>]` | 워커 최근 활동 조회 |
| `xhana compact <주소>` | 컨텍스트 압축 |
| `xhana resume <주소> [--in <분>]` | 중단된 워커 재개 예약 |
| `xhana relay <주소> <계정>[/<모델>[/<강도>]] [--turn <수>] \| off` | 한도 도달 시 계정 릴레이 |
| `xhana close <주소>` / `xhana delete <주소>` | 워커 종료 / 종료 및 기록 삭제 |
| `xhana quota` | 에이전트별 잔여 사용량 |
| `xhana askuser --question "<질문>" [--suggest "<답>"...] [--why "<이유>"]` | 사용자 의사결정 요청 |
| `xhana askuser --model <역할 경로>` | 해당 역할에 사용할 모델 키 질의 |
| `xhana place-plugin <플러그인> <자리> [--scope <범위>] [--role <역할 경로>]` | 플러그인 배치. 자리는 `header` `composer` `sidebar_right` `footer` `background`, 범위는 `session` `workspace` `all` |
| `xhana unplace-plugin <플러그인> [--scope <범위>] [--role <역할 경로>]` | 플러그인 해제 |

- 워커 주소는 런타임에 부여되므로 `.toml`에 적지 않는다.
- 기존 내보내기 파일의 내장 명령 문서는 삭제하지 않고, 필요 없는 역할의 `commands` 목록에서만 제외한다.

## 6. 좌표 및 수정 절차

- `position`: `[x, y]` px 좌표(역할·진입점·edge 연결 노드에 사용, 생략 시 자동 배치). 카드 간격 가로 185, 세로 150 이상(스택 항목당 +34).
- `sourcePort` / `targetPort`: `0~2`(위), `3~5`(오른쪽), `6~8`(아래), `9~11`(왼쪽). 신규 edge는 생략.
- 이름 변경·삭제 시 모든 `stack`, `commands`, `edges` 참조를 함께 갱신한다.

## 7. 검증 체크리스트

가져오기 시 앱이 검사하는 오류 코드:
- `VERSION`: 첫 줄 `version = 12`
- `FORMAT`: TOML 문법, 스키마 외 필드, `text` 없는 `en`, 중복 `slot`, 범위 초과 횟수, `/` 없는 모델 키
- `ID`: `^[a-z][a-z0-9-]{0,63}$` 규칙
- `REFERENCE`: 존재하지 않는 대상 참조, 허용되지 않은 조합, `commands`/`modelPreferences`와 `stack` 불일치, 중복, 포트 범위(0~11)
- `FIXED_DOC`: 기존 내장 명령 문서 삭제 여부

직접 확인:
- [ ] 사용자가 열 역할마다 `entry` 연결 존재
- [ ] 모든 신규 노드가 `stack` 또는 `[[edges]]`로 연결됨
- [ ] `blocks`를 쓴 노드에 필수 자동 블록(`slot`)이 모두 포함됨
- [ ] 모든 노드에 "언제 읽는지" 드러나는 `description` 존재

완료 후 **파일 경로, 변경 내용, 미확인 사항, `.toml 가져오기` 안내**만 간결하게 전달한다.
