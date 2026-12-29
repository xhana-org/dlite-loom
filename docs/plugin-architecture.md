# 플러그인 구조 (앱 개발용)

앱의 플러그인 기능을 고치는 에이전트가 읽는다. 플러그인에 관한 구조와 불변 조건은 이 문서에만 적고, 다른 문서는 여기를 가리킨다.

| 하려는 일 | 읽을 문서 |
|---|---|
| 앱의 플러그인 기능을 고친다 | 이 문서 |
| 플러그인을 만든다. manifest, 화면 API, 스크립트 통신을 본다 | [`skills/system_plugin-authoring.toml`](../modules/skill_bake/embedded/system_preset/skills/system_plugin-authoring.toml) |
| 프리셋(`.loom`과 노드 `.toml`)을 쓴다 | [`skills/system_skill-authoring.toml`](../modules/skill_bake/embedded/system_preset/skills/system_skill-authoring.toml) |
| 받은 플러그인을 검토한다 | [`roles/system_security-review.toml`](../modules/skill_bake/embedded/system_preset/roles/system_security-review.toml) |

작성자에게 보이는 규격이 바뀌면 위 문서를 같은 변경에서 고친다. 여기에는 옮겨 적지 않는다.

## 1. 개념

| 개념 | 정하는 것 | 코드 |
|---|---|---|
| manifest (`plugin.toml`) | 플러그인이 무엇인지: 스크립트, 데이터, 에이전트용 사용법 | `modules/plugins/src/manifest.rs` |
| 플러그인 노드 | 어느 역할이 쓰는지: 역할에 쌓은 노드가 이름을 적는다 | `modules/skill_bake/src/model.rs` `PluginList` |
| 핀 | 어디에 켜고 보여 주는지: 범위, 화면을 볼 역할, 선택적인 화면 자리 | `modules/workspace/src/pins.rs` |
| 데이터 | 읽고 쓰고 구독하는 파일. 쓰는 쪽을 구분하지 않는다 | `modules/plugins/src/data.rs` |
| 참여자 | 주소가 있고 `request`·`respond`·`--wait`를 쓰는 주체: 좌석과 플러그인 | `modules/agent_session/src/talk.rs` `Party` |

```
index.html ──plugin_view──▶ 격리된 프레임 ──loom:save──▶ plugin_save ──▶ 데이터 파일
데이터 파일 ──Followed──▶ plugin-changed ──▶ plugin_data ──▶ loom:data
스크립트 ◀──Scripts(while)── 핀, 열린 세션, 열린 화면
좌석 ──request plugins.x──▶ PluginDesk ──▶ call 실행 또는 receive 대기열 ──respond──▶ 좌석
에이전트 ◀── xhana read plugins.x ◀── fill_plugins ◀── guides() ◀── plugin.toml
```

## 2. 코드의 자리

| 일 | 자리 |
|---|---|
| 목록, 화면, 사용법, `.env`, 검토 요청문 | `modules/plugins/src/lib.rs` `Shelf` |
| 데이터 파일의 실제 경로 | `modules/plugins/src/data.rs` `place`. 읽기, 저장, 구독, 에이전트 안내가 모두 이것을 쓴다. 폴더는 `core/storage_io` `seat_values`, `workspace_values` |
| 파일 구독 | `modules/plugins/src/subscription.rs` |
| 스크립트 수명, 편지 대기열 | `modules/plugins/src/scripts.rs` `Scripts`. 조건은 `wanted`가 판단하고, 켜고 끄는 일은 `settle`만 한다. 앱은 `World`로 지금의 상태를 읽는 법을 넣어 준다 |
| 설치, 수정, 삭제 듣기 | `modules/plugins/src/folders.rs` |
| 앱에 든 플러그인 | `modules/plugins/src/bundled.rs`, `bundled/` |
| 사용법을 역할의 문서로 넣기, 노드에 이름 더하기 | `modules/skill_bake/src/plugins.rs`, 문구는 `instruction-phrases.json` `plugin*` |
| 누가 누구에게 쓸 수 있는지 | `modules/agent_session/src/talk.rs` `line`. 그 뒤의 횟수, 전달, 기다리기(`Waiting`)는 모두에게 같다 |
| 열린 세션, 소유 세션, 화면 없는 플러그인의 자리 | `modules/workspace/src/pins.rs` `open`, `owner`, `grant` |
| 잇기: 확인 기록, 스크립트가 따를 상태 | `app/host/src/plugins.rs`, 핀은 `app/host/src/pins.rs` |
| 에이전트와 스크립트의 명령 | `app/host/src/xhana.rs` `run`, `place` |
| 스크립트 실행 | `integrations/script_process` `launch`. 명령 한 줄을 셸에 넘긴다 |
| 화면 | `ui/screens/session/preview/PluginView.tsx` `plugin-frame.html`, `state/pluginScripts.ts` `pluginSubscription.ts` |
| `loom:open`의 주소 | `state/views.ts` `openAddress`. 앱의 창과 화면(`app/<이름>`)은 `MainShell.tsx`의 `setAppWindows` 표 하나 |
| 사용량 내보내기 | `app/host/src/usage.rs`. `loom_quota::Meter`가 읽을 때마다 `usage.json`에 쓴다. 앱의 사용량 바는 이 파일을 읽지 않는다 |
| 핀의 화면 쪽 판정 | `ui/shared/state/pinRules.ts`. `modules/workspace/tests/pin-cases.json`이 Rust와 맞춘다 |
| 시스템 내장 뷰 선언 | `ui/screens/session/state/systemViews.ts` `SYSTEM_VIEWS` (주소·제목·핀 끄기 유지·기본 핀·런처 항목 단일 선언). 행위 모듈은 각자 소유(`DiffTimeline.tsx`, `StatusBar.tsx`) |

## 3. 명령과 이벤트

따로 적지 않은 것은 `Manage` 권한이다. `at`은 `session`, `workspace`(없으면 `null`)다.

| 이름 | 인자 → 결과 |
|---|---|
| `plugin_list` | → `{directory, names}` |
| `plugin_view` | `{name}` → `{html, data}`. 화면이 없으면 `html`이 `null` |
| `plugin_follow`, `plugin_unfollow` | `{name, file, ...at}` |
| `plugin_data` | `{name, file, ...at, revision?}` → `{revision, text}`, 그대로면 `null` |
| `plugin_save` | `{name, file, ...at, text}`. 글을 그대로 쓴다. 선언되지 않은 파일은 `PLUGIN_UNDECLARED` |
| `plugin_state` | `{name}` → `{known, problem, scripts: [{run, while, running, code, failed}]}` |
| `plugin_open`, `plugin_close` | `{name}`. 이 연결이 화면을 열고 닫는다 |
| `plugin_run` | `{name}` → 상태. 확인한 것으로 적고, 멈추거나 끝난 스크립트를 다시 켠다 |
| `plugin_stop`, `plugin_review` | `{name}` |
| `preset_plugins` | → `{name, description, state, has_view}[]`. `state`는 `ready`·`review`·`broken` |
| `agent_place_plugin`, `agent_unplace_plugin` | `{plugin, place?, scope?, role?}`. 권한은 `Agent` |
| `agent_request`, `agent_respond`, `agent_receive` | 스크립트도 쓴다(`Principal::Plugin`). 그 밖의 `xhana` 명령은 `DENIED` |
| 이벤트 `plugin-changed`, `plugin-state` | `{name, file, ...at}` 읽기 전까지 한 번만, `{name, state}` |

## 4. 불변 조건

1. **폴더가 유일한 기준이다.** `index.html`이나 `plugin.toml`이 있으면 플러그인이다. 폴더의 다른 내용은 보지 않는다.
2. **확인은 플러그인마다 한 번이다.** 이름만 `known-plugins.json`에 적고, 폴더가 사라지면 지운다. 확인 전에는 스크립트가 돌지 않고 에이전트가 읽지 않는다. 확인 뒤의 수정은 묻지 않는다.
3. 에이전트용인지는 manifest의 `description`이, 어느 역할이 쓰는지는 프리셋의 플러그인 노드가, 어디에 켜졌는지는 핀이 정한다. 노드에 있고 핀이 켜진 곳에서만 읽으며, 세션 하나에 놓은 것은 노드에 없어도 그 세션이 읽는다. 역할을 말하고 놓으면 노드에도 더해진다. 좌석이 플러그인에 요청할 수 있는지도 그 좌석이 `plugins.<이름>` 문서를 읽는지로 판단한다.
4. 플러그인은 호스트에 하나이고 스크립트마다 프로세스도 하나다. `call`만 요청마다 뜨며, 다른 프로세스와 같은 목록에서 관리한다. 앱은 실행 시간과 출력을 판정하지 않고, 종료 코드가 0이 아닐 때만 실패로 전한다.
5. 스크립트는 `while`의 조건이 맞는 동안만 돈다. 핀, 배치, 세션 신분, 열린 화면, 폴더가 바뀌면 `soon`으로 다시 계산한다. **상태는 적용하는 잠금 안에서 읽는다**: 늦게 읽은 쪽이 늦게 적용되므로 옛 상태가 이기지 않는다. 세션은 사이드바에 탭이 있으면 열린 것이다.
6. 스스로 끝났거나 사용자가 멈춘 스크립트는 사용자가 실행할 때까지 다시 켜지 않는다. manifest가 고치는 중에 깨져도 도는 것은 계속 돈다.
7. 스크립트의 신분은 프로세스마다 새로 만들고, 프로세스가 끝나면 통하지 않는다.
8. **스크립트가 먼저 쓰는 곳은 소유 세션뿐이다.** 그 세션 하나에 놓은 핀 가운데 `since`가 가장 늦은 것이 소유자다(`Pins::owner`). 응답은 받은 `replyTo`로 간다.
9. **기다리기는 전달 계층에 한 번만 있다.** 표(`#` 뒤)가 맞고 요청받은 쪽이 보낸 응답만 기다리는 호출에 간다. 늦거나 맞지 않으면 보통 편지다. 좌석의 주소가 함께 있어 앱을 다시 켠 뒤에도 도착한다.
10. 스크립트가 소유 세션에 쓰는 횟수는 사용자가 그곳에 쓸 때까지 100번이다.
11. 데이터의 `session`·`workspace` 사본은 메시지 폴더 아래에 둔다. 에이전트의 샌드박스가 앱 데이터에 쓰지 못한다. 세션이나 워크스페이스를 지우면 함께 지운다. 있는 값은 견본으로 덮어쓰지 않는다.
12. 프레임은 앱의 명령을 부를 수 없다. 저장 요청은 앱이 받아 선언된 파일에만 쓴다. `loom:open`은 주소를 사용자에게 열어 보일 뿐 내용을 플러그인에 돌려주지 않고, 사용자가 프레임을 누른 직후에만 받는다(주소에 값을 실어 내보내지 못하게). sandbox와 CSP는 풀지 않는다.
13. `sidebar_right`, `footer`, `background`는 여러 개가 함께 있는 자리다. 화면이 없는 플러그인은 어디에 놓아도 여기에 선다.
14. **좁은 핀이 이긴다**(세션 < 워크스페이스 < 전체, 역할 하나 < 모든 역할). 여러 개가 함께 있는 자리(13) 말고는 하나만 보인다. 에이전트가 놓을 때 가리거나 가려질 것이 있으면 `PLACE_TAKEN`이다.
15. **마지막 말이 남는다.** 핀을 놓거나 끄면 그 대상 안에 따로 있던 같은 플러그인의 핀은 지워진다. 끈 핀은 자리를 남긴다.
16. 폴더가 없는 플러그인의 핀은 `pins.json`에만 남고, 다시 설치하면 있던 자리로 돌아온다.
17. `skill_bake`, `plugins`, `agent_session`은 서로를 모른다. 앱이 `PresetFiles`와 `PluginDesk`로 잇는다.
18. **하단바(`footer`)는 `ui/shell/footer/StatusBar.tsx`가 그린다.** 왼쪽·오른쪽은 자리가 아니라 사용자가 끌어 놓아 정하는 핀의 `end`다. 사용량은 `view.kind`가 `usage`인 핀이다. 기록에 없으면 왼쪽 맨 앞에 보이고, 숨기면 꺼진 핀으로 남는다. 지울 수 없다. 숨겨도 조회와 `usage.json`은 계속된다.
19. 앱에 든 플러그인은 한 번만 설치한다. 사용자가 지우면 돌아오지 않는다.
20. **시스템 내장 뷰(`RT Diff`·`usage` 등)** 는 `systemViews.ts`의 `SYSTEM_VIEWS` 한 곳에서 선언하고, 주소 해석(`previewAddress.ts`)·제목(`previewView.ts`)·핀 끄기 유지(`viewList.ts`)·기본 핀(`views.ts`)·런처(`LauncherView.tsx`)가 공통 배선으로 구독한다. 사용자 플러그인(`plugin/*`) 네임스페이스와 섞지 않으며, `RT Diff`는 폴더당 폴링 1회를 공유(`DiffTimeline.tsx`)하고 화면별 스크롤·`Clear`와 핀 스코프별 폴더(`SessionStage.tsx` `pinHome`)는 독립 유지한다.
21. **전역 프리뷰와 2계층 핀 메뉴**: 프리뷰는 앱 전역 단일 인스턴스(`globalPreviews`)로 동작하며(홈 `LauncherView` · 새 탭 안내 · 탭 본문 `ViewBody` 3스크린 분리, 사이드바가 있을 때 오버레이), 탭을 처음 핀하면 항상 현재 세션(`session`)으로 시작한다. 핀 메뉴(`items.ts` `PIN_ITEM_SPECS`)는 에이전트 세션(단독 세션=`standalone` 포함)에 2계층 서브메뉴(`모든 워크스페이스`·`현재 워크스페이스` ▸ `모든 역할` / `{역할} 역할군에만 고정`, `현재 화면에만 고정`)를, 터미널(`terminal`)에는 전용 3항목(`모든 터미널`·`현재 워크스페이스`·`현재 터미널`)을 제공한다.

한도: 대기 편지 64통. 화면과 데이터의 크기는 전송 통로(16 MiB)만 제한한다.

## 5. 바꿀 때 함께 고칠 곳

| 바꾸는 것 | 함께 |
|---|---|
| `plugin.toml`의 칸 | `manifest.rs`, 플러그인 빌드법 5절, 보안 검토의 `plugin.toml` 절 |
| `usage.json`의 형식 | `loom_quota::Report`, `app/host/src/usage.rs`, 플러그인 빌드법 4절 |
| `app/<이름>` | `setAppWindows` 표, 플러그인 빌드법 3절 |
| 프레임의 이벤트, 색 | `plugin-frame.html`, 플러그인 빌드법 3절 |
| 고정 자리의 처음 크기 | `dockSizes.ts`, 플러그인 빌드법의 크기 표, `bundled/`의 `@media` |
| `session`·`workspace`·`all` | `loom_contract::Span`. 핀의 범위와 데이터의 `per`가 함께 쓴다 |
| `xhana` 명령 | `loom_contract::XHANA`, 스킬 빌드법 3절, 플러그인 빌드법 6절, 기본 프리셋의 명령 문서(빌더도 `talk`·`askuser`·`plugin`은 이것을 읽는다) |
| 자리의 이름 | `Side`, `NO_PLACE` 문구, 스킬 빌드법, 플러그인 빌드법, 기본 프리셋의 `commands.plugin`(빌더도 이것을 읽는다) |

테스트: `cargo test -p loom_plugins -p skill_bake -p loom_agent_session -p loom_host`. `the_builders_guides_say_what_the_app_takes`가 문서의 명령 표와 manifest 예제를 실제 앱과 맞춘다.
