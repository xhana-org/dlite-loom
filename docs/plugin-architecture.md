# 플러그인 구조 (앱 개발용)

앱의 플러그인 기능을 고치는 에이전트가 읽는다. 플러그인에 관한 구조와 불변 조건은 이 문서에만 적고, 다른 문서는 여기를 가리킨다.

| 하려는 일 | 읽을 문서 |
|---|---|
| 앱의 플러그인 기능을 고친다 | 이 문서 |
| 플러그인을 만든다. 파일 형식, 크기 한도, 화면 API를 본다 | [`extension_builder.toml`](../modules/skill_bake/extension_builder.toml)의 `skills.system_plugin-authoring` (공개) |
| 프리셋 파일(`.toml`)을 쓴다 | 같은 파일의 `skills.system_preset-authoring` (공개) |
| 받은 플러그인을 검토한다 | [`builtin/security-review.md`](../modules/skill_bake/builtin/security-review.md) (비공개, 앱에 컴파일) |

작성자에게 보이는 규격이 바뀌면 공개 문서를 같은 변경에서 고친다. 여기에는 옮겨 적지 않는다.

## 1. 흐름

```
plugins/<이름>/
  index.html ──plugin_view──────────────────────────▶ 격리된 프레임
  collect.*  ──Collectors──▶ data.jsonc ─┐
  data.jsonc ────────────────────────────┤ Followed ──plugin-changed──▶ plugin_data ──▶ loom:data
  seat_values(탭)/<이름>.jsonc ──────────┘
        ▲ 쓴다
     에이전트 ◀── xhana read plugins.<이름> ◀── ServedPresets ◀── fill_plugins ◀── guides() ◀── plugin.toml, data.jsonc
                                                                                 ▲ 승인된 것만
```

## 2. 종류 분기

종류를 저장하는 칸은 없다. 파일로 판정하며, 판정 함수는 `package.rs`에만 있다.

| `plugin.toml` | `collect.*` | `seated(dir)` | `guides()`의 `Values` | 화면이 읽는 파일 | 스킬빌더 |
|---|---|---|---|---|---|
| 없음 | 상관없음 | `false` | 목록에 없음 | 패키지의 파일 | 나오지 않는다 |
| 있음 | 있음 | `false` | `Program(경로)` | 패키지의 파일 | 고를 수 있다 |
| 있음 | 없음 | `true` | `Seat(견본 전체)`. `data.jsonc`가 없으면 `None` | 세션의 파일, 없으면 패키지의 견본 | 고를 수 있다 |

세션의 파일은 `file == "data.jsonc"`이고 `session`이 있을 때만 읽는다(`Source::own`).

## 3. 코드의 자리

| 일 | 자리 |
|---|---|
| 이름 규칙 | `core/contract` `is_node_id`. 폴더, 노드 id, 데이터 파일 이름이 함께 쓴다 |
| 설치 폴더, 세션 파일의 자리 | `core/storage_io` `AppData::plugins`, `seat_values(탭)` |
| 목록, HTML, 사용법, 스냅샷 | `modules/plugins/src/lib.rs` `list` `view` `guides` `data` |
| 종류 판정, 지문, 검토 요청문 | `modules/plugins/src/package.rs` `collector` `seated` `inspect` `Approval` `review` |
| 수집기 수명과 승인 대기 | `modules/plugins/src/collector.rs` `Collectors` `Held` |
| 파일 구독 | `modules/plugins/src/subscription.rs` `Watches` `Followed` `Source` |
| 설치 폴더가 있는지, 생기고 사라지는 것 듣기 | `modules/plugins/src/folders.rs` `removed` `watch_folders`, 앱의 처리는 `app/host/src/commands.rs` `plugins_changed` |
| 앱에 든 플러그인 | `modules/plugins/src/bundled.rs` `install`, 내용은 `modules/plugins/bundled/` |
| 놓인 플러그인을 역할의 문서로 넣기, 세션 파일 놓기 | `modules/skill_bake/src/plugins.rs` `fill_plugins` `seat_file` |
| 앱이 붙이는 문장 | `modules/skill_bake/instruction-phrases.json` `plugin*` |
| 두 모듈 잇기, 승인 기록 | `app/host/src/lib.rs` `preset_files`, `app/host/src/commands.rs` `plugin_*` `approve_plugin` |
| 스크립트 실행 | `integrations/script_process` |
| 프레임, 값 구독, 수집기 상태 | `ui/screens/session/preview/PluginView.tsx` `plugin-frame.html`, `state/pluginSubscription.ts` `pluginCollectors.ts` `jsonc.ts` |
| **무엇이 어느 세션에 놓였나** | `modules/workspace/src/pins.rs` `Pins::shown`(`pins.json`, 모든 기기가 공유). 화면, 에이전트가 읽는 문서, 스킬 화면의 체크가 모두 여기서 나온다. 화면은 같은 판정을 `ui/shared/state/pinRules.ts`로 하고, `modules/workspace/tests/pin-cases.json`이 둘을 맞춘다 |
| 기록을 세션에 잇기, 처음 놓인 핀 | `app/host/src/pins.rs` `placed` → `PresetFiles::placed`, `change` → `pins-changed`와 `Sessions::reread_by` |
| 화면의 핀 | `ui/shared/state/pins.ts`가 기록 하나를 읽고 저장한다. 그리기는 `ui/screens/session/state/views.ts` `showPins`, `viewList.ts` `pinned`. 자리 이름은 `viewList.test.mjs`가 어긋남을 막는다 |
| 에이전트가 놓기 | `app/host/src/xhana.rs` `place`(말을 값으로, 답을 말로) → `Pins::grant` |
| 고정한 자리의 크기 | `ui/screens/session/state/dockSizes.ts` |
| 역할의 체크 목록, 읽기 전용 문서 | `ui/shared/state/pins.ts` `pluginsOf` `turnPlugin`, `ui/screens/skillBake/inspector/PluginDocs.tsx`, `document/PluginPage.tsx` |

## 4. 명령과 이벤트

따로 적지 않은 것은 `Manage` 권한이다.

| 이름 | 인자 → 결과 |
|---|---|
| `plugin_list` | → `{directory, names}` |
| `plugin_view` | `{name}` → HTML |
| `plugin_follow`, `plugin_unfollow` | `{name, file, session}` |
| `plugin_data` | `{name, file, session, revision?}` → `{revision, text}`, 그대로면 `null` |
| `plugin_open` | `{name, start}` → 상태 |
| `plugin_run` | `{name, approve?}` → 상태. `approve`는 사용자가 승인한 지문 |
| `plugin_stop`, `plugin_close` | `{name}` |
| `plugin_review` | `{name}` → 검토 요청문 |
| `preset_plugins` | → `{name, description, state, reports}[]`. `state`는 `ready`·`review`·`broken`, `reports`는 세션마다 에이전트가 값을 쓰는지 |
| `agent_place_plugin`, `agent_unplace_plugin` | `{plugin, place?, scope?, role?}`. `place`가 없으면 끈다. 권한은 `Agent` |
| `pins`, `save_pins` | → `[버전, Pin[]]`, `{revision, pins}`. 권한은 `View`, `Manage`. 바뀌면 `pins-changed` |
| 이벤트 `plugin-changed` | `{name, file, session}`. 읽기 전까지 한 번만 |
| 이벤트 `plugin-state` | `{name, state}`. `static`·`review`·`running`·`stopped` |

## 5. 승인

기록은 `plugin-approvals.json`: `{ <이름>: { code, words[] } }`, 모두 SHA-256.

| 대상 | 지문 |
|---|---|
| `index.html`, `*.tmp` | 없음. 화면은 격리되어 있다 |
| `plugin.toml` | 전체를 `words`에 |
| `data.jsonc`, `seated`일 때 | 전체를 `words`에 |
| 최상위의 그 밖의 `*.jsonc` | 주석마다 `words`에. 사라지거나 옮긴 주석은 묻지 않는다 |
| 나머지 모든 파일 | 이름과 내용을 `code` 하나에 |

- `inspect`가 먼저 거절하는 것: 위 표의 앞 네 줄도 아니고 `CODE` 확장자(`ps1` `sh` `py` `mjs` `js`)도 아닌 파일, NUL이 든 스크립트(`PLUGIN_FILE`), 크기 초과(`PLUGIN_CODE_LARGE`). 승인과 실행이 모두 막힌다. 한도는 검토 에이전트가 끝까지 훑을 수 있는 크기로 정했다.
- 승인하지 않은 것이 하나라도 있으면 수집기는 돌지 않는다.
- 승인을 기록하면 `ServedPresets::refresh`가 프리셋을 다시 굽고, 글이 바뀐 좌석은 기존 "바뀐 문서" 알림을 받는다. 폴더 안의 글이 바뀐 것은 감시하지 않는다.
- 폴더가 사라지면 승인 기록도 지운다(앱을 켤 때도). 같은 내용을 다시 넣어도 다시 묻는다.

## 6. 불변 조건

1. 에이전트에게 가는 플러그인의 글은 승인된 것뿐이다.
2. `skill_bake`와 `plugins`는 서로를 모른다. 앱이 `PresetFiles::plugins`로 잇는다.
3. 플러그인이 놓인 세션만 그것을 보여 주고 읽는다. 원본은 `Pins` 하나다: `Pin { side, scope, role, on, weight, view }`에서 범위와 역할이 그 세션과 맞는 것 중 가장 좁은 핀이 켜져 있으면 놓인 것이다. 네 종류가 같은 규칙을 따르고, 프리셋 파일에는 아무것도 적지 않는다.
4. 없거나 승인되지 않았거나 깨진 플러그인은 역할의 문서에서 그 항목만 빠진다. 역할은 열린다. 이유는 편집기에만 보인다.
5. 프리셋은 (키, 놓인 플러그인)마다 한 벌 굽는다. 같은 조합의 좌석은 같은 글을 읽고, 다른 것은 읽을 때 붙이는 파일 경로 한 줄뿐이다.
6. 세션 파일은 `xhana read` 때 없을 때만 견본으로 만든다. 있는 값은 덮어쓰지 않는다.
7. 세션 파일은 앱 데이터가 아니라 메시지 폴더 아래에 둔다. Codex 샌드박스가 앱 데이터 쓰기를 막는다. 세션을 삭제하면 함께 지운다.
8. 프레임은 앱의 명령을 부를 수 없다. 값은 앱에서 프레임으로만 간다.
9. 세션이 바뀌어도 고정한 프레임은 다시 열지 않는다. 구독만 바꾼다.
10. 수집기는 그 플러그인을 쥔 연결이 하나라도 있는 동안만 돈다. 놓으면 하위 프로세스까지 끝난다.
11. 앱에 든 플러그인은 한 번만 설치하고 그때만 승인으로 적는다. 설치한 이름은 `bundled-plugins.json`에 남아, 사용자가 지우면 돌아오지 않는다. 있는 폴더는 사용자의 것이다.
12. **쓰기는 프리셋 파일, 보기는 핀이다.** 서로를 저장하지 않는다. 화면을 닫아도 에이전트는 값을 쓴다.
13. 에이전트가 값을 쓰는 플러그인(`reports`)을 모든 세션이나 워크스페이스에 고정하면, 보고 있는 세션의 역할이 쓸 때만 보이고 아니면 자리를 비운다. 그 세션에만 고정했거나 승인 전이면 늘 보인다. 수집기형은 역할을 보지 않는다.
14. **좁은 핀이 이긴다**(세션 < 워크스페이스 < 전체, 역할 하나 < 모든 역할). 같은 플러그인은 가장 좁은 핀 하나만 듣고, 그것이 꺼져 있으면 꺼진 것이다. `sidebar_right` 말고는 한 자리에 하나만 보인다. 에이전트가 놓을 때 가리거나 가려질 것이 있으면 `PLACE_TAKEN`으로 거절한다.
15. **마지막 말이 남는다.** 핀을 놓거나 끄면 그 대상 안에 따로 있던 같은 플러그인의 핀은 지워진다(`put`, `besides`). 끈 핀은 `on: false`로 자리를 남긴다.
16. 에이전트가 쓰는 플러그인은 역할을 정해 놓는다. 에이전트가 말하지 않으면 `WHICH_ROLE`, 사용자가 끌어 놓으면 그 세션의 역할이다. 시스템 역할은 플러그인을 읽지 않는다.
17. **설치 폴더가 유일한 기준이다.** 사용자는 폴더를 손으로 지운다. 폴더가 없는 플러그인의 핀은 `pins.json`에만 남고 화면, 자리 판정, 에이전트의 문서 어디에도 없다(`app/host/src/pins.rs` `present`). 다시 설치하면 있던 자리로 돌아온다. 폴더가 생기거나 사라지면 프리셋을 다시 굽고 `pins-changed`를 보낸다.

한도: 감시 32개, 변경 신호는 125ms 동안 합친다.

## 7. 바꿀 때 함께 고칠 곳

| 바꾸는 것 | 함께 |
|---|---|
| `plugin.toml`의 칸 | `Guide`, `GUIDE_VERSION`, 공개 문서 6절, 보안 검토 문서의 `plugin.toml` 절 |
| 프레임이 주는 이벤트, 색, 제약 | `plugin-frame.html`, 공개 문서 4절 |
| 고정 자리의 처음 크기나 한도 | `dockSizes.ts`, 공개 문서 4절의 크기 표, `bundled/`의 `@media` |
| 크기 한도, 수집기 이름 | `package.rs`나 `lib.rs`, 공개 문서 3절과 7절 |
| 승인 대상 | `package.rs`, 이 문서 5절, 공개 문서 8절, 보안 검토 문서 |
| `bundled/next-task` | 공개 문서 6절의 예제(테스트가 글자까지 비교한다) |

테스트: `cargo test -p loom_plugins -p skill_bake -p loom_host`. 공개 문서의 예제는 `app/host/src/commands.rs`의 `the_system_skills_…`가 실제 파서로 연다.
