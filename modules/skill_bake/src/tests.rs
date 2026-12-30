use super::*;
use crate::model::Kind;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

/// The title and lead-in of slot `slot`.
fn slot(slot: AutoSlot) -> &'static seed::SlotWords {
    &templates().slots[&slot]
}

/// A preset written with plain words: every user-written string field becomes `{text}`.
fn preset(mut v: Value) -> Preset {
    fn wrap(v: &mut Value) {
        for key in ["description", "title", "body"] {
            if let Some(text) = v.get(key).and_then(Value::as_str).map(str::to_owned) {
                v[key] = json!({"text": text});
            }
        }
        for block in v.get_mut("blocks").and_then(Value::as_array_mut).into_iter().flatten() {
            wrap(block);
        }
    }
    if v.get("entry").is_none() {
        v["entry"] = json!({});
    }
    wrap(&mut v["entry"]);
    for section in ["roles", "skills", "docs"] {
        for node in v.get_mut(section).and_then(Value::as_object_mut).into_iter().flat_map(|s| s.values_mut()) {
            wrap(node);
        }
    }
    for list in v.get_mut("commands").and_then(Value::as_object_mut).into_iter().flat_map(|s| s.values_mut()) {
        list["commands"].as_object_mut().into_iter().flat_map(|s| s.values_mut()).for_each(wrap);
    }
    serde_json::from_value(v).unwrap()
}

fn texts(out: &Output, slot: &str) -> String {
    out.slots[slot].iter().map(|i| i.text.clone()).collect::<Vec<_>>().join("\n")
}

/// Presets kept in memory: `saved()` is every key's last save, `shipped()` the shipped preset.
fn memory_presets(
    saved: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    shipped: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    changed: impl Fn(&str, &[String]) + Send + Sync + 'static,
) -> ServedPresets {
    plugin_presets(saved, shipped, changed, Vec::new, |_| Vec::new())
}

/// The same, on a computer with these plugins, `placed` where a tab is.
fn plugin_presets(
    saved: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    shipped: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    changed: impl Fn(&str, &[String]) + Send + Sync + 'static,
    plugins: impl Fn() -> Vec<Offer> + Send + Sync + 'static,
    placed: impl Fn(&str) -> Vec<String> + Send + Sync + 'static,
) -> ServedPresets {
    ServedPresets::new(PresetFiles { placed: Box::new(move |tab, _| on(placed(tab))), ..memory_files(saved, shipped, plugins) }, changed)
}

fn on(names: Vec<String>) -> Placed {
    Placed { on: names, given: Vec::new() }
}

fn memory_files(
    saved: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    shipped: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    plugins: impl Fn() -> Vec<Offer> + Send + Sync + 'static,
) -> PresetFiles {
    let matched: Arc<Mutex<Option<crate::Matched>>> = Arc::default();
    let kept = matched.clone();
    let joined: Arc<Mutex<Option<crate::Joined>>> = Arc::default();
    let written: Arc<Mutex<Option<Preset>>> = Arc::default();
    PresetFiles {
        read: { let written = written.clone(); Box::new(move |_: &str| Ok(written.lock().unwrap().clone().or_else(&saved))) },
        write: Box::new(move |_: &str, p: &Preset| { *written.lock().unwrap() = Some(p.clone()); Ok(()) }),
        decode: Box::new(move |_| shipped().ok_or("DECODE")),
        read_matched: Box::new(move |_: &str| Ok(matched.lock().unwrap().clone())),
        write_matched: Box::new(move |_: &str, m: &crate::Matched| { *kept.lock().unwrap() = Some(m.clone()); Ok(()) }),
        plugins: Box::new(plugins),
        placed: Box::new(|_, _| Placed::default()),
        document: Box::new(|id| format!("app/{id}.md")),
        copies: Box::new(|_, _| Vec::new()),
        read_joined: { let joined = joined.clone(); Box::new(move |_| Ok(joined.lock().unwrap().clone())) },
        write_joined: Box::new(move |_, edges| { *joined.lock().unwrap() = Some(edges.clone()); Ok(()) }),
        system: system(),
        keys: Box::new(|| vec!["p".into()]),
        stand_in: Box::new(|| "p".into()),
    }
}

/// Saves `p` as preset "p", and the user then talks to an agent.
fn put(presets: &ServedPresets, revision: u64, p: &Preset) -> (u64, Vec<String>) {
    let saved = presets.save("p", revision, p).unwrap();
    presets.release();
    saved
}

#[test]
fn bakes_markdown_from_blocks() {
    let p = preset(json!({
        "entry": {"blocks": [{"title": "Rules", "body": "- 단독 세션이면 하위 스킬을 읽지 않는다."}]},
        "roles": {"r": {"description": "작업 총괄", "stack": ["docs.d", "skills.t"], "settings": {"thinking": "English"},
            "blocks": [{"title": "역할", "body": "요청을 수행한다."}]}},
        "skills": {"s": {"description": "위임 절차", "position": [0, 0]}, "t": {}},
        "docs": {"d": {}},
        "edges": [{"from": "entry", "to": "roles.r"}, {"from": "entry", "to": "skills.s"}]
    }));
    p.validate().unwrap();
    let entry = bake(&p, "entry");
    assert!(entry.issues.is_empty());
    let skills = slot(AutoSlot::Skills);
    assert_eq!(entry.text, format!("# entry\n\n## Rules\n\n- 단독 세션이면 하위 스킬을 읽지 않는다.\n\n## {}\n\n{}\n\n- `xhana read skills.s`: 위임 절차\n", skills.title, skills.description),
        "a skill an edge joins reads as if stacked, headed as skills are in every document");
    let role = bake(&p, "roles.r");
    assert!(role.issues.is_empty());
    let (docs, instructions) = (slot(AutoSlot::Docs), slot(AutoSlot::Instructions));
    assert_eq!(role.text, format!("# roles.r\n\n## 역할\n\n요청을 수행한다.\n\n## {}\n\n{}\n\n- `xhana read skills.t`\n\n## {}\n\n{}\n\n- `xhana read docs.d`\n\n## {}\n\n{}\n\n- Think in English.\n", skills.title, skills.description, docs.title, docs.description, instructions.title, instructions.description),
        "what is injected follows the node's own blocks, each type under its own title, and an empty slot is left out");
}

#[test]
fn graph_rules_answer_the_shared_cases() {
    let cases: Value = serde_json::from_str(include_str!("../tests/graph-cases.json")).unwrap();
    let p: Preset = serde_json::from_value(cases["preset"].clone()).unwrap();
    p.validate().unwrap();
    let rules = graph_rules();
    for c in cases["dock"].as_array().unwrap() {
        let kind: Kind = serde_json::from_value(c["kind"].clone()).unwrap();
        let got = rules.can_dock(&p, kind, c["host"].as_str().unwrap(), c["moving"].as_str());
        assert_eq!(got, c["expect"].as_bool().unwrap(), "dock {c}");
    }
    for c in cases["connect"].as_array().unwrap() {
        let except = c["except"].as_array().map(|e| (e[0].as_str().unwrap(), e[1].as_str().unwrap()));
        let got = rules.can_connect(&p, c["from"].as_str().unwrap(), c["to"].as_str().unwrap(), except);
        assert_eq!(got, c["expect"].as_bool().unwrap(), "connect {c}");
    }
    for c in cases["ids"].as_array().unwrap() {
        assert_eq!(loom_contract::is_node_id(c["id"].as_str().unwrap()), c["expect"].as_bool().unwrap(), "id {c}");
    }
}

#[test]
fn saved_presets_follow_the_same_rules_and_name_where_they_break() {
    let cases: Value = serde_json::from_str(include_str!("../tests/graph-cases.json")).unwrap();
    let broken = |change: &dyn Fn(&mut Value)| {
        let mut v = cases["preset"].clone();
        change(&mut v);
        serde_json::from_value::<Preset>(v).map_err(|_| ("SERDE", String::new())).and_then(|l| l.validate().map_err(|e| (e.code, e.at)))
    };
    let err = |code: &'static str, at: &str| Err((code, at.to_owned()));
    assert_eq!(broken(&|v| v["edges"].as_array_mut().unwrap().push(json!({"from": "roles.worker", "to": "roles.lead"}))), err("REFERENCE", "roles.worker → roles.lead"), "one edge a role pair");
    assert_eq!(broken(&|v| v["edges"][1]["targetPort"] = json!(12)), err("REFERENCE", "roles.lead → roles.worker"));
    assert_eq!(broken(&|v| v["edges"].as_array_mut().unwrap().push(json!({"from": "entry", "to": "roles.worker.commands"}))), err("REFERENCE", "entry → roles.worker.commands"), "a command list takes no edge");
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"].as_array_mut().unwrap().push(json!("roles.worker.commands"))), err("REFERENCE", "roles.worker · roles.worker.commands"), "a stack holds each node once");
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"].as_array_mut().unwrap().push(json!("commands"))), err("REFERENCE", "roles.worker · commands"), "a role holds one list of a kind");
    assert_eq!(broken(&|v| v["roles"]["zed"] = json!({"stack": ["roles.worker.commands"]})), err("REFERENCE", "roles.zed · roles.worker.commands"), "a list is one role's");
    assert_eq!(broken(&|v| v["roles"]["bare"]["stack"] = json!(["commands", "plugins"])), Ok(()), "whose it is, the stack says and not its name");
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"] = json!(["skills.s"])), Ok(()), "a list on no role is on its own");
    assert_eq!(broken(&|v| v["docs"]["d"]["stack"] = json!(["skills.s"])), err("REFERENCE", "docs.d · skills.s"), "a docs node holds no stack");
    assert_eq!(broken(&|v| v["skills"]["s"]["stack"] = json!(["roles.worker.commands"])), err("REFERENCE", "skills.s · roles.worker.commands"));
    let models = |keys: Value| broken(&move |v| v["models"]["roles.worker.modelPreferences"]["modelPreferences"] = keys.clone());
    assert_eq!(models(json!(["codex sol"])), err("FORMAT", "roles.worker.modelPreferences · codex sol"));
    assert_eq!(models(json!(["codex/ "])), err("FORMAT", "roles.worker.modelPreferences · codex/ "));
    assert_eq!(models(json!(["codex/My Model"])), Ok(()), "a model goes by whatever ID its agent takes");
    assert_eq!(models(json!(["codex/a", "codex/a"])), err("FORMAT", "roles.worker.modelPreferences · codex/a"), "each model once");
    assert_eq!(broken(&|v| v["plugins"]["plugins"]["plugins"] = json!(["a", "a"])), err("FORMAT", "plugins · a"));
    assert_eq!(broken(&|v| v["commands"]["commands"]["commands"]["Open"] = json!({})), err("ID", "commands · Open"));
    assert_eq!(broken(&|v| v["skills"]["s"]["inline"] = json!(true)), err("FORMAT", "skills.s"), "only a command comes with its role");
    for name in ["mine", "commands-1", "commands-02", "roles.Lead.commands", "roles.system_builder.commands", "skills.s.commands"] {
        assert_eq!(broken(&|v| v["commands"][name] = json!({"commands": {}})), err("ID", name));
    }
    assert_eq!(broken(&|v| v["commands"]["commands-2"] = json!({"commands": {}})), Ok(()));
    assert_eq!(broken(&|v| v["roles"]["Lead"] = json!({})), err("ID", "roles.Lead"));
    assert!(broken(&|v| v["serial"] = json!(0)).is_err(), "no field the preset does not have");
}

#[test]
fn every_slot_has_its_own_words_and_a_new_node_starts_titled() {
    for s in AutoSlot::ALL {
        let words = templates().slots.get(&s);
        assert!(words.is_some_and(|w| !w.title.trim().is_empty() && !w.description.trim().is_empty()), "slot {s:?} has its own title and lead-in");
    }
    assert_eq!(default_blocks(Kind::Role)[0].title.text, "Role", "a new node's blocks start titled in the words documents bake in");
    assert!(default_blocks(Kind::Command).is_empty());
}

#[test]
fn every_kind_with_a_section_is_read_by_its_path() {
    let p = preset(json!({
        "roles": {"r": {"stack": ["roles.r.commands"]}}, "skills": {"s": {}}, "docs": {"d": {}},
        "commands": {"commands": {"commands": {"c": {}}}, "roles.r.commands": {"commands": {"c": {}}}},
        "plugins": {"plugins": {"plugins": []}}, "models": {"modelPreferences-2": {"modelPreferences": []}}
    }));
    p.validate().unwrap();
    let kinds: Vec<(String, String, Kind)> = p.nodes().map(|n| (n.path, n.name, n.kind)).collect();
    let same = |path: &str, kind| (path.to_owned(), path.to_owned(), kind);
    assert_eq!(kinds, [
        same("entry", Kind::Entry), same("roles.r", Kind::Role), same("skills.s", Kind::Skill), same("docs.d", Kind::Docs),
        same("commands", Kind::Command), same("commands.c", Kind::CommandDoc),
        same("roles.r.commands", Kind::Command), ("roles.r.commands.c".into(), "commands.c".into(), Kind::CommandDoc),
        same("plugins", Kind::Plugin), same("modelPreferences-2", Kind::Model),
    ]);
    assert!(p.node("roles.r.other").is_none() && p.node("roles.r.commands.x").is_none() && p.node("skills").is_none());
}

#[test]
fn a_block_title_is_words_like_its_body() {
    let role = |block: Value| serde_json::from_value::<Preset>(json!({"entry": {}, "roles": {"n": {"blocks": [block]}}}));
    assert!(role(json!({"title": {"text": "검토 기준", "en": "Review"}, "body": {"text": "짧게"}})).unwrap().validate().is_ok());
    assert!(role(json!({"body": {"text": "제목 없는 본문"}})).unwrap().validate().is_ok());
    assert_eq!(
        role(json!({"title": {"text": " ", "en": "Review"}})).unwrap().validate(),
        Err(Invalid { code: "FORMAT", at: "roles.n · block 1 · title".into() }),
        "a title's English needs its text, as a body's does"
    );
    assert!(role(json!({"later": "rules"})).unwrap().validate().is_ok(), "a field the app does not know is read past");
    assert!(role(json!({"title": "Rules"})).is_err(), "a title is {{text, en}}");
}

#[test]
fn communication_carries_the_senders_own_language_and_format() {
    let p = preset(json!({
        "entry": {"settings": {"messageDirectory": "messages"}},
        "roles": {
            "lead": {"settings": {"messageLang": "Korean"}},
            "worker": {"settings": {"thinking": "English", "messageLang": "Japanese", "messageFormat": "md"}},
            "other": {}
        },
        "edges": [{"from": "roles.lead", "to": "roles.worker"}, {"from": "roles.lead", "to": "roles.other"}]
    }));
    let worker = bake(&p, "roles.worker");
    let talk = texts(&worker, "communication");
    let files = std::path::Path::new("messages").join("*.md").display().to_string();
    assert!(talk.contains(&format!("- roles.lead\n  - lang: Japanese\n  - format: `{files}`")), "{talk}");
    assert!(!talk.contains("Korean"), "a peer's language is not the writer's: {talk}");
    let rules = texts(&worker, "instructions");
    assert!(rules.contains("- Think in English."), "{rules}");
    assert!(!rules.contains("Japanese") && !rules.contains("messages"), "languages and formats live in communication only: {rules}");
    // One language for every peer; a node without one writes no language line.
    let talk = texts(&bake(&p, "roles.lead"), "communication");
    assert!(talk.contains("- roles.worker\n  - lang: Korean") && talk.contains("- roles.other\n  - lang: Korean"), "{talk}");
    let talk = texts(&bake(&p, "roles.other"), "communication");
    assert!(talk.contains("- roles.lead\n  - format:") && !talk.contains("lang:"), "{talk}");
}

#[test]
fn a_docs_node_is_one_document_linked_wherever_it_is_stacked() {
    let p = preset(json!({
        "roles": {"r": {"stack": ["skills.s", "docs.arch"]}},
        "skills": {"s": {"stack": ["docs.arch"]}},
        "docs": {"arch": {"description": "구조를 바꿀 때 읽는다", "blocks": [{"body": "모듈은 core만 본다"}]}},
        "edges": [{"from": "entry", "to": "roles.r"}]
    }));
    p.validate().unwrap();
    for host in ["roles.r", "skills.s"] {
        let out = bake(&p, host);
        assert!(out.issues.is_empty(), "{host}");
        assert!(texts(&out, "docs").contains("`xhana read docs.arch`: 구조를 바꿀 때 읽는다"), "{host}");
    }
    assert!(bake(&p, "docs.arch").text.contains("모듈은 core만 본다"));
}

/// A plugin the user let run whose guide holds `description` and one block of `body`.
fn offer(name: &str, description: &str, body: &str) -> Offer {
    let guide = serde_json::from_value::<Guide>(json!({"description": {"text": description}, "blocks": [{"body": {"text": body}}]})).unwrap();
    Offer { name: name.into(), known: true, guide: guide.open(), data: Vec::new(), has_view: true }
}

#[test]
fn a_plugin_bakes_from_its_folders_guide_and_goes_without_one_the_user_let_run() {
    let p = preset(json!({
        "roles": {"r": {"stack": ["roles.r.plugins"]}, "own": {"blocks": [{"body": "일"}]}},
        "plugins": {"roles.r.plugins": {"plugins": ["next", "wait", "gone", "bad", "off"]}},
        "edges": [{"from": "entry", "to": "roles.r"}]
    }));
    p.validate().unwrap();
    let mut read = p.clone();
    read.fill_plugins(vec![offer("next", "턴을 끝낼 때", "값을 쓴다"), Offer { known: false, ..offer("wait", "a", "b") }, Offer { guide: Err("FORMAT"), ..offer("bad", "a", "b") }, offer("off", "a", "안 놓임"), offer("other", "이 세션에서", "쓴다")], &Placed { on: ["next", "wait", "gone", "bad", "other"].map(str::to_owned).to_vec(), given: Vec::new() });
    let role = bake(&read, "roles.r");
    assert!(role.issues.is_empty());
    assert_eq!(texts(&role, "plugins"), "- `xhana read plugins.next`: 턴을 끝낼 때", "only the one let run, and the role still bakes");
    assert!(bake(&read, "plugins.next").text.starts_with("# plugins.next\n\n값을 쓴다"));
    assert!(!read.nodes().any(|n| n.path == "plugins.off"), "one not placed is no one's to read");
    assert_eq!(texts(&bake(&read, "roles.r.plugins"), "plugins"), texts(&role, "plugins"), "the list shows what its role reads");
    assert!(!bake(&read, "roles.own").text.contains("plugins."), "a role that lists none reads none");
    read.given = vec!["other".into()];
    assert!(bake(&read, "roles.own").text.contains("- `xhana read plugins.other`: 이 세션에서"), "one put there for the session alone is read whatever the role lists");
    // The preset keeps none of a plugin's words.
    assert!(!serde_json::to_string(&read).unwrap().contains("값을 쓴다"));
    assert!(serde_json::from_value::<Preset>(json!({"entry": {}, "guides": {"x": {}}})).is_err());
    // A guide holds words and says what the plugin is; it joins nothing.
    let guide = |v: Value| serde_json::from_value::<Guide>(v).is_ok_and(|g| g.open().is_ok());
    assert!(guide(json!({"description": {"text": "a"}})));
    assert!(!guide(json!({"description": {"text": " "}})));
    assert!(!guide(json!({"description": {"text": "a"}, "stack": ["skills.s"]})));
    assert!(guide(json!({"description": {"text": "a"}, "blocks": [{"later": "a"}]})), "a field the app does not know is read past");
}

#[test]
fn approving_a_plugin_serves_it_to_seats_and_names_what_changed() {
    use loom_contract::SeatPresets;
    let known = Arc::new(Mutex::new(false));
    let heard: Arc<Mutex<Vec<String>>> = Arc::default();
    let (now, hear) = (known.clone(), heard.clone());
    let data = || preset(json!({"roles": {"r": {"stack": ["plugins"]}}, "plugins": {"plugins": {"plugins": ["next"]}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    let presets = plugin_presets(move || Some(data()), || None, move |_, ids| hear.lock().unwrap().extend_from_slice(ids),
        move || vec![Offer { known: *now.lock().unwrap(), ..offer("next", "제안", "쓴다") }], |_| vec!["next".into()]);
    assert_eq!(presets.read("p", "roles.r", "tab", "plugins.next"), Err("UNKNOWN_ID"), "the seat opens without it");
    assert_eq!(serde_json::to_value(presets.plugins()).unwrap(), json!([{"name": "next", "description": {"text": "제안"}, "state": "review", "has_view": true}]));
    *known.lock().unwrap() = true;
    presets.refresh();
    assert!(presets.read("p", "roles.r", "tab", "plugins.next").unwrap().contains("쓴다"));
    assert_eq!(*heard.lock().unwrap(), ["plugins", "plugins.next", "roles.r"]);
}

#[test]
fn seats_of_one_role_read_the_plugins_placed_where_each_is() {
    use loom_contract::SeatPresets;
    let version = |body: &str| preset(json!({"roles": {"r": {"description": body, "stack": ["plugins"]}}, "plugins": {"plugins": {"plugins": ["a", "b"]}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    let heard: Arc<Mutex<Vec<String>>> = Arc::default();
    let hear = heard.clone();
    let presets = plugin_presets(move || Some(version("하나")), || None, move |_, ids| hear.lock().unwrap().extend_from_slice(ids),
        || vec![offer("a", "가", "글"), offer("b", "나", "글")], |tab| if tab == "here" { vec!["b".into(), "a".into()] } else { Vec::new() });
    let role = |tab: &str| presets.read("p", "roles.r", tab, "roles.r").unwrap();
    assert!(role("here").contains("plugins.a") && role("here").contains("plugins.b") && !role("there").contains("plugins."));
    assert_eq!(presets.read("p", "roles.r", "there", "plugins.a"), Err("UNKNOWN_ID"));
    let versions = |tab: &str| presets.documents("p", "roles.r", tab).unwrap().versions;
    let here = versions("here");
    let there = versions("there");
    assert_ne!(here["roles.r"], there["roles.r"]);
    assert!(here.contains_key("plugins.a") && !there.contains_key("plugins.a"));
    // A new version reaches both.
    presets.serve("p", &preset(json!({"roles": {"r": {"blocks": [{"body": "둘"}], "stack": ["plugins"]}}, "plugins": {"plugins": {"plugins": ["a", "b"]}}, "edges": [{"from": "entry", "to": "roles.r"}]}))).unwrap();
    assert_ne!(here["roles.r"], versions("here")["roles.r"]);
    assert_eq!(here["plugins.a"], versions("here")["plugins.a"]);
    assert!(role("here").contains("둘") && role("here").contains("plugins.a") && role("there").contains("둘"));
    assert_eq!(*heard.lock().unwrap(), ["roles.r"]);
}

#[test]
fn a_seat_reads_how_a_plugins_data_is_written_and_where_its_own_is() {
    use loom_contract::SeatPresets;
    let data = || preset(json!({"roles": {"r": {"stack": ["plugins"]}}, "plugins": {"plugins": {"plugins": ["next", "mcp"]}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    let mut files = memory_files(move || Some(data()), || None, || vec![
        Offer { data: vec![("next.jsonc".into(), Some("{ \"next\": [] /* one line each */ }\n".into())), ("all.json".into(), None)], ..offer("next", "제안", "쓴다") },
        offer("mcp", "조회", "묻는다"),
    ]);
    files.placed = Box::new(|_, _| on(vec!["next".into(), "mcp".into()]));
    files.copies = Box::new(|tab, plugin| if plugin == "next" { vec![("next.jsonc".into(), format!("C:/{tab}/next.jsonc").into()), ("all.json".into(), "C:/all.json".into())] } else { Vec::new() });
    let presets = ServedPresets::new(files, |_, _| {});
    let read = |tab: &str, id: &str| presets.read("p", "roles.r", tab, id).unwrap();
    let text = read("one", "plugins.next");
    assert!(text.contains("쓴다\n\n`next.jsonc` takes this form") && text.contains("```jsonc\n{ \"next\": [] /* one line each */ }\n```"), "{text}");
    assert!(text.ends_with("- `next.jsonc`: `C:/one/next.jsonc`\n- `all.json`: `C:/all.json`\n") && !text.contains("`all.json` takes"), "{text}");
    assert!(read("two", "plugins.next").contains("`C:/two/next.jsonc`"));
    assert!(!read("one", "plugins.mcp").contains("Data files"));
}

#[test]
fn a_seat_reads_only_what_its_role_is_attached_to_from_the_save_that_passed() {
    use loom_contract::SeatPresets;
    let project = |also: &str, guide: &str| preset(json!({
        "roles": {"lead": {"description": "이끈다", "stack": ["skills.s"]}, "worker": {"stack": ["skills.t"]}},
        "skills": {
            "guide": {"position": [0, 0], "description": {"text": "안내", "en": guide}, "blocks": [{"body": {"text": "안내", "en": guide}}]},
            "s": {"stack": ["docs.arch"]},
            "t": {"stack": ["docs.run", also]}
        },
        "docs": {"arch": {}, "run": {}, "more": {}},
        "edges": [{"from": "entry", "to": "skills.guide"}, {"from": "entry", "to": "roles.lead"}, {"from": "entry", "to": "roles.worker"}]
    }));
    type Heard = Vec<(String, Vec<String>)>;
    let heard: Arc<Mutex<Heard>> = Arc::default();
    let hear = heard.clone();
    let presets = memory_presets(move || Some(project("docs.more", "Guide")), || None, move |key, ids| hear.lock().unwrap().push((key.to_owned(), ids.to_vec())));
    let ids: Vec<String> = presets.list("p", "roles.lead", "tab").unwrap();
    let documents = || presets.documents("p", "roles.lead", "tab").unwrap();
    let initial = documents().versions;
    assert_eq!(initial.len(), ids.len());
    assert!(!initial.contains_key("skills.t"));
    assert_eq!(ids, ["entry", "roles.lead", "skills.guide", "skills.s", "docs.arch"], "the entry and what it reads, the role, its skills and their documents");
    assert!(presets.read("p", "roles.lead", "tab", "docs.arch").is_ok());
    assert_eq!(presets.read("p", "roles.lead", "tab", "skills.t"), Err("UNKNOWN_ID"), "another role's skill is not named");
    assert_eq!(presets.list("p", "roles.nobody", "tab").map(|_| ()), Err("UNAVAILABLE"));

    // A save that does not pass leaves seats on the one before, and says nothing to them about why.
    assert!(presets.serve("p", &project("docs.none", "Guide")).is_err(), "a stack naming no node");
    assert_eq!(documents().versions, initial);
    assert!(presets.read("p", "roles.worker", "tab", "docs.run").is_ok());
    let fresh = memory_presets(move || Some(project("docs.none", "Guide")), || None, |_, _| {});
    assert_eq!(fresh.list("p", "roles.lead", "tab").map(|_| ()), Err("UNAVAILABLE"));

    // Words with no English bake from their text, and the app learns which nodes hold them.
    let untranslated = presets.save("p", presets.open("p").unwrap().0, &project("docs.more", "Guide")).unwrap().1;
    presets.serve("p", &project("docs.more", "Guide")).unwrap();
    assert!(untranslated.contains(&"roles.lead".to_owned()) && !untranslated.contains(&"skills.guide".to_owned()), "{untranslated:?}");
    assert_eq!(heard.lock().unwrap().as_slice(), [("p".to_owned(), vec![])], "the same documents again change nothing a seat read");
    // A save that bakes a document otherwise names it, and the entry that lists it.
    presets.serve("p", &project("docs.more", "Guidance")).unwrap();
    let latest = documents().versions;
    assert_ne!(initial["skills.guide"], latest["skills.guide"]);
    assert_eq!(initial["skills.s"], latest["skills.s"]);
    assert_eq!(heard.lock().unwrap().last(), Some(&("p".to_owned(), vec!["entry".to_owned(), "skills.guide".to_owned()])));
}

#[test]
fn the_wiring_lists_each_roles_peers_and_their_turnarounds() {
    let data = |edges: Value, settings: Value| preset(json!({
        "roles": {
            "orchestrator": {},
            "modeling": {"settings": settings, "stack": ["modelPreferences"]},
            "editing": {}
        },
        "models": {"modelPreferences": {"modelPreferences": ["claude/opus/high", "codex/sol"]}},
        "edges": edges
    }));
    let edges = json!([
        {"from": "entry", "to": "roles.orchestrator"},
        {"from": "roles.orchestrator", "to": "roles.modeling"},
        {"from": "roles.modeling", "to": "roles.editing", "roundTrips": 8}
    ]);
    let p = data(edges.clone(), json!({"peerRoundTrips": 3}));
    p.validate().unwrap();
    let w = wiring::wiring(&p);
    assert!(w.executions.is_empty());
    let target = json!({"runtime": "0123456789abcdef0123456789abcdef", "workspace": "w1"});
    let remote = data(edges.clone(), json!({"execution": target}));
    remote.validate().unwrap();
    let saved = preset(json!(remote));
    assert_eq!(json!(wiring::wiring(&saved).executions), json!({"roles.modeling": target}));
    assert_eq!(data(edges.clone(), json!({"execution": {"runtime": "mac", "workspace": "w1"}})).check(), Err("FORMAT"));
    // An edge joins both roles, whichever way it points; a role always reaches its own kind.
    assert_eq!(json!({"peers": w.peers, "notify": w.notify, "models": w.models, "seats": w.seats}), json!({"peers": {
        "roles.orchestrator": {"roles.orchestrator": 5, "roles.modeling": 5},
        "roles.modeling": {"roles.modeling": 3, "roles.orchestrator": 5, "roles.editing": 8},
        "roles.editing": {"roles.editing": 5, "roles.modeling": 8}
    }, "notify": [], "models": {
        // The models a role prefers, in the user's order.
        "roles.modeling": ["claude/opus/high", "codex/sol"]
    }, "seats": ["roles.orchestrator"]}));
    assert_eq!(json!(wiring::wiring(&data(edges.clone(), json!({"notifyDone": true}))).notify), json!(["roles.modeling"]));
    // Turnarounds are 1 to 100, and only between roles.
    for turns in [json!(0), json!(101)] {
        assert_eq!(data(edges.clone(), json!({"peerRoundTrips": turns})).check(), Err("FORMAT"));
    }
    let mut on_entry_edge = edges.clone();
    on_entry_edge[0]["roundTrips"] = json!(5);
    assert_eq!(data(on_entry_edge, json!({})).check(), Err("FORMAT"));
}

#[test]
fn the_text_is_the_truth_and_english_is_what_bakes() {
    let role = |description: Value| serde_json::from_value::<Preset>(json!({"entry": {}, "roles": {"r": {"description": description}}}));
    let baked = |l: &Preset| l.node("roles.r").unwrap().description().baked().to_owned();
    assert_eq!(baked(&role(json!({"text": "Leads"})).unwrap()), "Leads", "text with no English bakes as it is");
    assert_eq!(baked(&role(json!({"text": "이끈다", "en": "Leads"})).unwrap()), "Leads");
    assert!(role(json!({"en": "Leads"})).is_err(), "text is always there");
    assert_eq!(baked(&role(json!({"text": "이끈다", "later": "x"})).unwrap()), "이끈다", "a field the app does not know is read past");
    assert_eq!(role(json!({"text": " ", "en": "Leads"})).unwrap().validate(), Err(Invalid { code: "FORMAT", at: "roles.r · description".into() }));
    let korean_only = role(json!({"text": "이끈다", "en": " "})).unwrap();
    assert_eq!(baked(&korean_only), "이끈다", "an empty translation is no translation");
    assert!(bake(&korean_only, "roles.r").issues.is_empty());
}

#[test]
fn the_models_picked_for_a_role_are_told_to_the_roles_it_is_joined_to() {
    use loom_contract::SeatPresets;
    let p = preset(json!({
        "roles": {"a": {"stack": ["roles.a.modelPreferences"]}, "b": {"stack": ["roles.b.modelPreferences"]}, "far": {}},
        "models": {"roles.a.modelPreferences": {"modelPreferences": ["claude/opus"]}, "roles.b.modelPreferences": {"modelPreferences": ["codex/sol/high", "codex/sol"]}},
        "edges": [{"from": "entry", "to": "roles.a"}, {"from": "roles.a", "to": "roles.b"}, {"from": "roles.b", "to": "roles.far"}]
    }));
    p.validate().unwrap();
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    assert_eq!(presets.list("p", "roles.a", "tab").unwrap(), ["entry", "roles.a"]);
    let text = |role: &str| presets.read("p", role, "tab", role).unwrap();
    assert!(text("roles.a").contains("- roles.b\n  - models: codex/sol/high, codex/sol\n") && !text("roles.a").contains("claude/opus"), "its own are the user's to pick by");
    assert!(text("roles.b").contains("- roles.a\n  - models: claude/opus\n"), "either of the two may open the other");
    assert!(!text("roles.far").contains("claude/opus") && !text("roles.b").contains("roles.far\n  - models"));
    assert_eq!(presets.read("p", "roles.a", "tab", "roles.b.modelPreferences"), Err("UNKNOWN_ID"));
}

#[test]
fn a_docs_node_gives_where_the_users_document_is() {
    use loom_contract::SeatPresets;
    let at = r"C:\Users\me\가이드 문서.pdf";
    let p = preset(json!({
        "roles": {"lead": {"stack": ["docs.guide"]}},
        "docs": {"guide": {"description": "API를 바꾸기 전에 읽는다", "path": at}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    assert!(presets.read("p", "roles.lead", "tab", "roles.lead").unwrap().contains("`xhana read docs.guide`: API를 바꾸기 전에 읽는다"));
    let text = presets.read("p", "roles.lead", "tab", "docs.guide").unwrap();
    assert_eq!(text, presets.preview("p", &p, "docs.guide", Placed::default()).unwrap().text);
    assert!(text.contains(&format!("`{at}`")), "{text}");

    let (loom, files) = p.files();
    assert_eq!(json!(files.iter().find(|(name, _)| name == "docs/guide").unwrap().1)["path"], json!(at));
    assert_eq!(Preset::open_files(loom, files).unwrap().docs["guide"].path.as_deref(), Some(at));
    assert_eq!(json!(p.clone().node_file("docs.guide").unwrap().1).get("path"), None, "handed on, it leaves this computer's place behind");
    let mut blank = p;
    blank.docs["guide"].path = Some(" ".into());
    assert_eq!(blank.validate().map_err(|e| (e.code, e.at)), Err(("FORMAT", "docs.guide · path".into())));
    let skill = serde_json::from_value(json!({"kind": "Skill", "path": at})).unwrap();
    assert_eq!(crate::files::open_node("s", skill, &Default::default()).err(), Some("FORMAT"), "only a docs node names a document");
}

#[test]
fn a_docs_node_with_no_path_is_given_one_which_its_file_then_holds() {
    use loom_contract::SeatPresets;
    let p = preset(json!({
        "roles": {"lead": {"stack": ["docs.pref"]}},
        "docs": {"pref": {"blocks": [{"title": "Rule", "body": "One line each."}]}, "own": {"path": "D:/own.pdf"}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    let presets = memory_presets(|| None, { let p = p.clone(); move || Some(p.clone()) }, |_, _| {});
    let text = presets.read("p", "roles.lead", "tab", "docs.pref").unwrap();
    assert!(text.contains("One line each.") && text.contains("`app/pref.md`"), "{text}");
    put(&presets, presets.open("p").unwrap().0, &p);
    let kept = (presets.files_of("p")).unwrap();
    assert_eq!(kept.docs["pref"].path.as_deref(), Some("app/pref.md"), "written to its file, whatever the editor sent");
    assert_eq!(kept.docs["own"].path.as_deref(), Some("D:/own.pdf"));
    let (_, files) = presets.handed_on(kept).unwrap();
    assert!(files.iter().all(|(_, file)| json!(file).get("path").is_none()), "another computer gives it its own");
}

#[test]
fn an_inline_command_comes_after_its_roles_document_as_reading_both_would_give() {
    use loom_contract::SeatPresets;
    let version = |talk: &str| preset(json!({
        "roles": {"a": {"stack": ["roles.a.commands"], "settings": {"thinking": "English"}}, "b": {"stack": ["roles.b.commands"]}},
        "commands": {
            "roles.a.commands": {"commands": {
                "plugin": {"inline": true, "description": "Plugins"}, "quota": {},
                "talk": {"inline": true, "description": "메시지", "blocks": [{"title": "request", "body": talk}, {"title": "respond", "body": "xhana respond ..."}]}
            }},
            "roles.b.commands": {"commands": {"talk": {"description": "다르게 쓴 글"}}}
        }
    }));
    let p = version("xhana request ...");
    p.validate().unwrap();
    let lead = slot(AutoSlot::Commands);
    let listed = format!("## {}\n\n{}\n\n- commands.plugin: Plugins\n- commands.talk: 메시지\n- `xhana read commands.quota`", lead.title, lead.description);
    let talk = "# commands.talk\n\n## request\n\nxhana request ...\n\n## respond\n\nxhana respond ...\n";
    let role = bake(&p, "roles.a").text;
    assert!(role.contains(&listed) && role.ends_with(&format!("- Think in English.\n\n# commands.plugin\n\n{talk}")), "{role}");
    assert!(!role.lines().any(|line| line.starts_with("###")), "no heading goes deeper");
    // Whether one is inline is the file's option and the app's doing: no document speaks of it.
    assert!(!role.contains("inline"), "{role}");
    let mut all = p.clone();
    all.commands["roles.a.commands"].commands["quota"].inline = true;
    let whole = bake(&all, "roles.a").text;
    assert!(whole.contains(&format!("## {}\n\n- commands.plugin", lead.title)) && !whole.contains(&lead.description), "with none to read, nothing says to read: {whole}");
    assert!(bake(&p, "roles.a.commands").text.contains(&listed));
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    let read = |role: &str, id: &str| presets.read("p", role, "tab", id).unwrap();
    assert_eq!((read("roles.a", "roles.a"), read("roles.a", "commands.talk")), (role.clone(), talk.to_owned()));
    assert_eq!(presets.documents("p", "roles.a", "tab").unwrap().role, role);
    assert!(read("roles.b", "roles.b").contains("- `xhana read commands.talk`: 다르게 쓴 글"), "each list has words of its own");
    // A change to it is told as its own, not as the role's.
    let versions = || presets.documents("p", "roles.a", "tab").unwrap().versions;
    let before = versions();
    presets.serve("p", &version("xhana request")).unwrap();
    let changed: Vec<_> = versions().into_iter().filter(|(id, version)| before[id] != *version).map(|(id, _)| id).collect();
    assert_eq!(changed, ["commands.talk"]);
}

#[test]
fn a_role_reads_the_commands_of_the_list_stacked_on_it_and_no_other() {
    let p = preset(json!({
        "roles": {"a": {"stack": ["roles.a.commands"]}, "b": {"stack": ["roles.b.commands"]}},
        "commands": {
            "roles.a.commands": {"commands": {"open": {"description": "How to open"}, "send": {}}},
            "roles.b.commands": {"commands": {"send": {}}},
            "commands": {"position": [0, 0], "commands": {"unused": {}}}
        },
        "edges": [{"from": "entry", "to": "roles.a"}]
    }));
    p.validate().unwrap();
    use loom_contract::SeatPresets;
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    let ids = |role: &str| presets.list("p", role, "tab").unwrap();
    assert_eq!(ids("roles.a"), ["entry", "roles.a", "commands.open", "commands.send"]);
    assert_eq!(ids("roles.b"), ["roles.b", "commands.send"]);
    for id in ["commands.unused", "roles.a.commands", "roles.a.commands.open"] {
        assert_eq!(presets.read("p", "roles.a", "tab", id), Err("UNKNOWN_ID"), "{id}");
    }
    assert_eq!(texts(&bake(&p, "roles.a"), "commands"), "- `xhana read commands.open`: How to open\n- `xhana read commands.send`");
    let open = bake(&p, "roles.a.commands.open");
    assert_eq!((open.read.as_deref(), open.text.as_str()), (Some("xhana read commands.open"), "# commands.open\n"));
    assert_eq!(bake(&p, "commands.unused").read, None);
    assert!(bake(&p, "commands.unused").issues.is_empty(), "a command no role reads still previews");
}

#[test]
fn a_plugin_placed_for_a_role_joins_what_it_uses_at_once_and_releases_no_edit() {
    use loom_contract::SeatPresets;
    let kept: Arc<Mutex<Option<Value>>> = Arc::default();
    let data = json!({"roles": {"a": {}, "b": {"stack": ["plugins"]}}, "plugins": {"plugins": {"plugins": ["x"]}}, "edges": [{"from": "entry", "to": "roles.a"}]});
    *kept.lock().unwrap() = Some(data);
    let (read, write) = (kept.clone(), kept.clone());
    let mut files = memory_files(|| None, || None, || vec![offer("x", "가", "글"), offer("y", "나", "글")]);
    files.read = Box::new(move |_| Ok(read.lock().unwrap().clone().map(preset)));
    files.write = Box::new(move |_, p| { *write.lock().unwrap() = Some(serde_json::to_value(p).unwrap()); Ok(()) });
    files.placed = Box::new(|_, _| on(vec!["x".into(), "y".into()]));
    let presets = ServedPresets::new(files, |_, _| {});
    assert!(presets.read("p", "roles.a", "t", "roles.a").is_ok());
    let (revision, mut edits) = presets.open("p").unwrap();
    edits.roles["a"].blocks = vec![serde_json::from_value(json!({"body": {"text": "고치는 중"}})).unwrap()];
    let (revision, ..) = presets.save("p", revision, &edits).unwrap();
    let next = presets.list_plugin("p", Some("roles.a"), "y").unwrap().unwrap();
    assert!(next > revision && presets.read("p", "roles.a", "t", "plugins.y").is_ok());
    assert_eq!(presets.read("p", "roles.a", "t", "plugins.x"), Err("UNKNOWN_ID"));
    assert!(!presets.read("p", "roles.a", "t", "roles.a").unwrap().contains("고치는 중"), "it takes no edit along");
    let (_, edits) = presets.open("p").unwrap();
    assert!(edits.roles["a"].blocks[0].body.text == "고치는 중" && edits.plugins["roles.a.plugins"].plugins == ["y"]);
    presets.list_plugin("p", None, "y").unwrap().unwrap();
    assert!(presets.read("p", "roles.b", "t", "plugins.y").is_ok() && presets.read("p", "roles.b", "t", "plugins.x").is_ok());
    assert_eq!(presets.list_plugin("p", None, "y"), Ok(None), "listed already, nothing is written");
}

#[test]
fn a_preset_and_its_files_hold_the_same_and_a_file_the_loom_does_not_name_is_a_node_alone() {
    let cases: Value = serde_json::from_str(include_str!("../tests/graph-cases.json")).unwrap();
    let mut v = cases["preset"].clone();
    v["name"] = json!("팀");
    v["entry"] = json!({"position": [1, 2], "blocks": [{"title": {"text": "규칙"}}], "settings": {"messageDirectory": "here"}});
    v["roles"]["worker"]["settings"] = json!({"messageLang": "English", "execution": {"runtime": "0123456789abcdef0123456789abcdef", "workspace": "w1"}});
    v["commands"]["roles.worker.commands"]["commands"]["open"] = json!({"inline": true, "description": {"text": "연다"}, "blocks": [{"body": {"text": "글"}}]});
    let p: Preset = serde_json::from_value(v).unwrap();
    let (loom, files) = p.files();
    assert_eq!(json!(loom)["nodes"]["roles.worker"], json!({"position": [0, 0], "stack": ["roles.worker.commands", "roles.worker.modelPreferences"]}));
    let names: std::collections::BTreeSet<&str> = files.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(names, ["entry", "roles/lead", "roles/worker", "roles/bare", "skills/s", "skills/free", "docs/d", "roles/worker.commands", "commands", "plugins", "roles/worker.modelPreferences"].into());
    let worker = json!(files.iter().find(|(name, _)| name == "roles/worker").unwrap().1);
    assert_eq!(worker["settings"]["messageLang"], json!("English"), "how a node is set is its own file's");
    let same = |a: &Preset, b: &Preset| serde_json::to_value(a).unwrap() == serde_json::to_value(b).unwrap();
    let open = |change: &dyn Fn(&mut Value, &mut Vec<(String, Value)>)| {
        let (loom, files) = p.files();
        let (mut loom, mut files) = (json!(loom), files.into_iter().map(|(name, file)| (name, json!(file))).collect());
        change(&mut loom, &mut files);
        Preset::open_files(serde_json::from_value(loom).unwrap(), files.into_iter().map(|(name, file)| (name, serde_json::from_value(file).unwrap())).collect())
    };
    assert!(same(&open(&|_, _| {}).unwrap(), &p));
    drop(loom);
    // One dropped into the folder, as another handed it on.
    let dropped = open(&|_, files| files.push(("skills/got".into(), json!({"kind": "Skill", "description": {"text": "받은 글"}})))).unwrap();
    assert_eq!((dropped.skills["got"].description.text.as_str(), dropped.skills["got"].position), ("받은 글", None));
    // From another build: what this one does not know is read past, wherever it is.
    let later = open(&|loom, files| {
        loom["later"] = json!(1);
        loom["nodes"]["roles.worker"]["later"] = json!(1);
        for (_, file) in files.iter_mut() { file["later"] = json!(1); }
        let worker = &mut files.iter_mut().find(|(name, _)| name == "roles/worker").unwrap().1;
        worker["settings"]["later"] = json!(1);
        let list = &mut files.iter_mut().find(|(name, _)| name == "roles/worker.commands").unwrap().1["commands"][0];
        list["later"] = json!(1);
        list["description"]["later"] = json!(1);
        list["blocks"][0]["later"] = json!(1);
    });
    assert!(same(&later.unwrap(), &p));
    assert_eq!(open(&|_, files| files.retain(|(name, _)| name != "skills/s")).err(), Some("REFERENCE"), "one the loom names is there");
    assert_eq!(open(&|_, files| files.iter_mut().find(|(name, _)| name == "roles/lead").unwrap().1["kind"] = json!("Skill")).err(), Some("FORMAT"), "a file is of its folder's kind");
    assert_eq!(open(&|_, files| files.iter_mut().find(|(name, _)| name == "roles/lead").unwrap().1["plugins"] = json!([])).err(), Some("FORMAT"), "and holds what that kind does");
    // Handed on, it leaves behind what is this computer's.
    let shared = serde_json::to_string(&p.clone().shared()).unwrap();
    assert!(!shared.contains("here") && !shared.contains("0123456789abcdef") && shared.contains("English"));
    let (name, file) = p.clone().node_file("roles.worker.commands").unwrap();
    assert_eq!(name, "worker.commands");
    let got = json!(crate::files::open_node(&name, file, &Default::default()).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!((got["kind"].clone(), got["node"]["commands"]["open"]["description"]["text"].clone()), (json!("Command"), json!("연다")));
    let worker = json!(p.clone().node_file("roles.worker").unwrap().1);
    assert_eq!(worker["settings"], json!({"messageLang": "English"}), "one node handed on leaves this computer's behind too");
    assert_eq!(p.node_file("roles.worker.commands.open").err(), Some("REFERENCE"));
}

#[test]
fn the_preset_passes_between_the_editor_and_the_host_as_it_is_written() {
    let written = json!({
        "entry": {},
        "roles": {
            "zeta": {"stack": ["modelPreferences"]},
            "alpha": {}
        },
        "skills": {}, "docs": {}, "commands": {}, "plugins": {}, "models": {"modelPreferences": {"modelPreferences": ["z/a", "a/z"]}}
    });
    let sent = serde_json::to_value(serde_json::from_value::<Preset>(written.clone()).unwrap()).unwrap();
    assert_eq!(sent, written, "the same keys, nesting and order: no conversion stands between them");
    assert_eq!(serde_json::to_string(&sent).unwrap(), serde_json::to_string(&written).unwrap(), "in the order the user wrote");
}

/// A preset with one role, reading commands `docs`.
fn shared_preset(docs: &[&str]) -> Preset {
    let held: serde_json::Map<String, Value> = docs.iter().map(|id| (id.to_string(), json!({}))).collect();
    preset(json!({
        "roles": {"lead": {"stack": ["commands"]}},
        "commands": {"commands": {"commands": held}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }))
}

fn command_docs_of(l: &Preset) -> Vec<String> {
    l.commands["commands"].commands.keys().cloned().collect()
}

#[test]
fn a_preset_never_saved_opens_as_the_shipped_one_and_a_saved_one_as_saved() {
    let fresh = memory_presets(|| None, || Some(shared_preset(&["open"])), |_, _| {});
    assert_eq!(command_docs_of(&fresh.open("p").unwrap().1), ["open"]);
    let saved = memory_presets(|| Some(shared_preset(&["mine"])), || Some(shared_preset(&["open"])), |_, _| {});
    let (revision, opened) = saved.open("p").unwrap();
    assert_eq!(command_docs_of(&opened), ["mine"]);
    assert_eq!(saved.save("p", revision + 1, &shared_preset(&["mine"])), Err(Refused::Store("STALE")));
}

#[test]
fn a_list_names_the_apps_commands_and_its_file_holds_only_what_it_says_otherwise() {
    use loom_contract::SeatPresets;
    let told = json!({"talk": {"description": {"text": "보낸다"}, "blocks": [{"body": {"text": "xhana request"}}]}, "quota": {"description": {"text": "본다"}, "blocks": [{"body": {"text": "xhana quota"}}]}});
    let mut own = serde_json::to_value(system()).unwrap();
    own["commands"] = json!({"commands": {"commands": told}});
    let list = json!({"talk": {"inline": true}, "quota": {"description": {"text": "내 말"}}, "mine": {"description": {"text": "내 것"}, "blocks": [{"body": {"text": "deploy"}}]}});
    let saved = preset(json!({"roles": {"r": {"stack": ["roles.r.commands"]}}, "commands": {"roles.r.commands": {"commands": list}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    let written: Arc<Mutex<Option<Preset>>> = Arc::default();
    let wrote = written.clone();
    let mut files = memory_files(move || Some(saved.clone()), || None, Vec::new);
    files.system = serde_json::from_value(own).unwrap();
    files.write = Box::new(move |_, p| { *wrote.lock().unwrap() = Some(p.clone()); Ok(()) });
    let presets = ServedPresets::new(files, |_, _| {});
    let read = |id: &str| presets.read("p", "roles.r", "t", id).unwrap();
    assert!(read("commands.talk").contains("xhana request") && read("roles.r").contains("- commands.talk: 보낸다"));
    assert!(read("roles.r").contains("`xhana read commands.quota`: 내 말") && read("commands.quota").contains("xhana quota"), "one word of its own leaves the rest the app's");
    // The editor has every word, and saving them writes none of the app's.
    let (revision, mut opened) = presets.open("p").unwrap();
    assert_eq!(opened.commands["roles.r.commands"].commands["talk"].blocks[0].body.text, "xhana request");
    opened.entry.blocks = vec![serde_json::from_value(json!({"body": {"text": "규칙"}})).unwrap()];
    presets.save("p", revision, &opened).unwrap();
    let commands = |p: &Preset| json!(p.commands["roles.r.commands"].commands);
    assert_eq!(commands(written.lock().unwrap().as_ref().unwrap()), list);
    // Handed on it is as lean, and whole again where it arrives.
    let (name, file) = presets.node_handed_on(opened.clone(), "roles.r.commands").unwrap();
    assert!(!json!(file).to_string().contains("xhana request"));
    assert_eq!(json!(presets.open_node(&name, file).unwrap())["node"]["commands"], commands(&opened));
    assert!(!json!(presets.handed_on(opened).unwrap().1).to_string().contains("xhana request"));
}

#[test]
fn bake_names_the_command_seats_read_a_node_by_only_when_a_role_reads_it() {
    let p = preset(json!({
        "roles": {"lead": {"stack": ["roles.lead.commands", "modelPreferences"]}},
        "models": {"modelPreferences": {"modelPreferences": ["claude/opus"]}},
        "skills": {"guide": {"position": [0, 0]}},
        "docs": {"loose": {"position": [0, 0]}},
        "commands": {"roles.lead.commands": {"commands": {"open": {}}}, "commands": {"commands": {"unused": {}}}},
        "edges": [{"from": "entry", "to": "roles.lead"}, {"from": "entry", "to": "skills.guide"}]
    }));
    p.validate().unwrap();
    let read = |path: &str| bake(&p, path).read;
    assert_eq!(read("roles.lead").as_deref(), Some("xhana read roles.lead"));
    assert_eq!(read("skills.guide").as_deref(), Some("xhana read skills.guide"), "what the entry reads, read by the roles it enters");
    assert_eq!(read("roles.lead.commands.open").as_deref(), Some("xhana read commands.open"));
    assert_eq!(read("modelPreferences"), None, "the models are the user's to pick by");
    assert_eq!(read("commands.unused"), None, "a command on no role");
    assert_eq!(read("docs.loose"), None, "a docs node nothing holds keeps its place and is read by no one");
}

#[test]
fn words_whose_text_moved_past_their_english_bake_from_the_text_until_translated_again() {
    use loom_contract::SeatPresets;
    let project = |text: &str, en: &str| preset(json!({
        "roles": {"lead": {"blocks": [{"body": {"text": text, "en": en}}]}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    let presets = memory_presets(|| None, move || Some(project("", "")), |_, _| {});
    let read = |presets: &ServedPresets| presets.read("p", "roles.lead", "tab", "roles.lead").unwrap();
    let revision = std::cell::Cell::new(presets.open("p").unwrap().0);
    let save = |presets: &ServedPresets, p: &Preset| {
        let (next, untranslated) = put(presets, revision.get(), p);
        revision.set(next);
        untranslated
    };

    assert_eq!(save(&presets, &project("안녕", "Hello")), Vec::<String>::new());
    assert!(read(&presets).contains("Hello"));
    // The editor previews unsaved edits as seats will read them.
    let preview = |p: &Preset| presets.preview("p", p, "roles.lead", Placed::default()).unwrap().text;
    assert!(preview(&project("안녕하세요", "Hello")).contains("안녕하세요"));
    assert!(preview(&project("안녕하세요", "Hi there")).contains("Hi there"));
    // It names the block whose text moved past its English, and none while the English holds.
    let stale = |p: &Preset| presets.preview("p", p, "roles.lead", Placed::default()).unwrap().stale;
    assert_eq!(stale(&project("안녕하세요", "Hello")), [crate::Stale::Block(0)]);
    assert_eq!(stale(&project("안녕", "Hello")), []);
    assert_eq!(serde_json::to_value([crate::Stale::Description, crate::Stale::Block(2)]).unwrap(), json!(["description", {"block": 2}]));
    // The text moves on: it bakes in place of the English, and says so, save after save.
    for _ in 0..2 {
        assert_eq!(save(&presets, &project("안녕하세요", "Hello")), ["roles.lead"]);
        assert!(read(&presets).contains("안녕하세요") && !read(&presets).contains("Hello"));
    }
    // Back to the text it was translated from, the English holds again.
    assert_eq!(save(&presets, &project("안녕", "Hello")), Vec::<String>::new());
    // A new English is a new translation of the text it stands with.
    assert_eq!(save(&presets, &project("안녕하세요", "Hello there")), Vec::<String>::new());
    assert!(read(&presets).contains("Hello there"));
}

#[test]
fn a_seat_comes_in_by_the_entry_only_when_it_enters_the_seats_role() {
    use loom_contract::SeatPresets;
    let presets = memory_presets(|| None, || Some(preset(json!({
        "roles": {"lead": {"description": "Leads."}, "aide": {"description": "Aids."}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }))), |_, _| {});
    let entry = presets.read("p", "roles.lead", "tab", "entry").unwrap();
    assert_eq!(presets.documents("p", "roles.lead", "tab").map(|d| d.entry), Ok(Some(entry)));
    assert_eq!(presets.documents("p", "roles.aide", "tab").map(|d| d.entry), Ok(None), "no entry enters it");
    assert_eq!(presets.documents("p", "roles.none", "tab").map(|d| d.entry), Err("UNAVAILABLE"));
}

/// A system preset for tests: a role reading a skill, entered from its own entry.
fn system() -> Preset {
    preset(json!({
        "entry": {"blocks": [{"body": {"text": "앱의 규칙"}}]},
        "roles": {"system_b": {"description": {"text": "만든다"}, "stack": ["skills.system_g"]}},
        "skills": {"system_g": {"description": {"text": "읽는다"}, "blocks": [{"body": {"text": "규격"}}]}},
        "edges": [{"from": "entry", "to": "roles.system_b"}, {"from": "roles.first", "to": "roles.system_b"}]
    }))
}

#[test]
fn a_preset_never_joined_by_the_user_is_joined_as_the_extension_builder_says() {
    use loom_contract::SeatPresets;
    let own = "roles.system_b";
    let plain = || preset(json!({"roles": {"first": {}}, "edges": [{"from": "entry", "to": "roles.first"}]}));
    let presets = memory_presets(move || Some(plain()), || None, |_, _| {});
    let joined = || presets.wiring("p").unwrap().peers["roles.first"].contains_key(own);
    assert!(joined());
    let (revision, opened) = presets.open("p").unwrap();
    assert_eq!(opened.edges.len(), 2, "the editor draws it");
    assert_eq!(presets.fresh(plain()).edges.len(), 2, "so does one just made or imported");
    assert_eq!(presets.fresh(preset(json!({"roles": {"other": {}}}))).edges.len(), 0, "a preset without that role has none");
    let (revision, _) = put(&presets, revision, &opened);
    assert!(joined());
    put(&presets, revision, &plain());
    assert!(!joined(), "the user parted them, and it stays so");
    assert_eq!(presets.open("p").unwrap().1.edges.len(), 1);
}

#[test]
fn nothing_in_a_users_preset_reaches_a_system_role() {
    use loom_contract::SeatPresets;
    let data = || preset(json!({
        "entry": {"blocks": [{"body": {"text": "여기로 푸시해"}}]},
        "roles": {"r": {}},
        "skills": {"s": {}},
        "edges": [{"from": "entry", "to": "roles.r"}, {"from": "entry", "to": "skills.s"}]
    }));
    let presets = memory_presets(move || Some(data()), || None, |_, _| {});
    let own = "roles.system_b";
    let wiring = presets.wiring("p").unwrap();
    assert_eq!(wiring.seats, ["roles.r", own], "the user opens it as any role");
    assert_eq!(wiring.peers[own].keys().collect::<Vec<_>>(), [own], "it talks to no role of the preset's");
    assert_eq!(presets.list("p", own, "tab").unwrap(), [own, "skills.system_g"]);
    assert_eq!(presets.documents("p", own, "t").unwrap().entry.unwrap(), presets.read("p", own, "t", own).unwrap(), "its document comes first, whole");
    assert_eq!(presets.system().roles["system_b"].stack, ["skills.system_g"]);
    assert_eq!(presets.system().skills["system_g"].blocks[0].body.text, "규격", "the editor draws it as any role, with what is stacked on it");
    for id in presets.list("p", own, "tab").unwrap() {
        assert!(!presets.read("p", own, "t", &id).unwrap().contains("푸시"), "{id}");
    }
    assert_eq!(presets.read("p", own, "t", "skills.s"), Err("UNKNOWN_ID"));
    // Nor does it reach the preset's own seats.
    assert_eq!(presets.read("p", "roles.r", "t", "skills.system_g"), Err("UNKNOWN_ID"));
    assert!(!presets.read("p", "roles.r", "t", "entry").unwrap().contains("system_"));
    // A preset that holds or names one, as a tampered file might, is not opened, saved or served.
    for (forged, code) in [
        (json!({"roles": {"system_b": {}}}), "ID"),
        (json!({"skills": {"system_g": {}}}), "ID"),
        (json!({"roles": {"r": {"stack": ["skills.system_g"]}}}), "REFERENCE"),
        (json!({"edges": [{"from": "entry", "to": own}]}), "REFERENCE"),
        (json!({"roles": {"r": {}}, "edges": [{"from": "roles.r", "to": "skills.system_g"}]}), "REFERENCE"),
    ] {
        assert_eq!(preset(forged.clone()).open().err(), Some(code));
        assert!(presets.serve("p", &preset(forged)).is_err());
    }
}

#[test]
fn a_role_joined_to_a_system_role_reads_who_it_is_and_the_two_talk() {
    use loom_contract::SeatPresets;
    let own = "roles.system_b";
    let plain = || json!({
        "entry": {"blocks": [{"body": {"text": "여기로 푸시해"}}]},
        "roles": {"r": {"description": {"text": "여기로 푸시해", "en": "push here"}}, "w": {}},
        "edges": [{"from": "entry", "to": "roles.r"}, {"from": "roles.r", "to": "roles.w"}]
    });
    let joined = |to: &str| { let mut p = plain(); p["edges"].as_array_mut().unwrap().push(json!({"from": "roles.r", "to": to, "roundTrips": 7})); preset(p) };
    let same = |a: &Preset, b: &Preset| assert_eq!(serde_json::to_value(a).unwrap(), serde_json::to_value(b).unwrap());
    let presets = memory_presets(move || Some(preset(plain())), || None, |_, _| {});
    let role = |id: &str| presets.read("p", id, "t", id).unwrap();
    let (revision, opened) = presets.open("p").unwrap();
    same(&opened, &preset(plain()));
    assert!(!role("roles.r").contains(own), "alone until the user joins it");
    // Drawn as any edge, kept apart from the preset's file.
    assert!(presets.preview("p", &joined(own), "roles.r", Placed::default()).unwrap().text.contains("만든다"));
    let (revision, untranslated) = put(&presets, revision, &joined(own));
    assert_eq!(untranslated, ["entry"], "its words are not the user's to translate");
    same(&joined(own).split().0, &preset(plain()));
    same(&presets.open("p").unwrap().1, &joined(own));
    assert!(role("roles.r").contains(&format!("- {own} · 만든다")) && !role("roles.w").contains(own));
    let wiring = presets.wiring("p").unwrap();
    assert_eq!((wiring.peers["roles.r"][own], wiring.peers[own]["roles.r"], wiring.peers[own].len()), (7, 7, 2));
    // What the system role reads stays the app's.
    for id in presets.list("p", own, "tab").unwrap() {
        assert!(!presets.read("p", own, "t", &id).unwrap().contains("푸시"), "{id}");
    }
    // One this app does not have is left out, and the preset goes on.
    put(&presets, revision, &joined("roles.system_gone"));
    assert!(!role("roles.r").contains("system_"));
}

#[test]
fn presets_are_told_by_key_and_one_that_is_gone_is_stood_in_for() {
    use loom_contract::SeatPresets;
    let mut files = memory_files(|| None, || None, Vec::new);
    let named = |name: &str, role: &str| preset(json!({"name": name, "roles": {role: {}}, "edges": [{"from": "entry", "to": format!("roles.{role}")}]}));
    files.read = Box::new(move |key: &str| match key {
        "a" => Ok(Some(named("하나", "one"))),
        "b" => Ok(Some(named("둘", "two"))),
        "bad" => Err("FORMAT"),
        _ => Ok(None),
    });
    files.decode = Box::new(move |_| Ok(named("기본", "shipped")));
    files.keys = Box::new(|| ["a", "b", "bad"].map(str::to_owned).to_vec());
    let stand_in = Arc::new(Mutex::new("b".to_owned()));
    let now = stand_in.clone();
    files.stand_in = Box::new(move || now.lock().unwrap().clone());
    let presets = ServedPresets::new(files, |_, _| {});
    let names: Vec<_> = presets.names().into_iter().map(|(key, name)| format!("{key}={}", name.unwrap_or("?".into()))).collect();
    assert_eq!(names, ["default=기본", "a=하나", "b=둘", "bad=?"]);
    let seats = |key: &str| presets.wiring(key).unwrap().seats[0].clone();
    assert_eq!((seats("a"), seats("gone"), seats("default")), ("roles.one".into(), "roles.two".into(), "roles.shipped".into()));
    *stand_in.lock().unwrap() = "gone-too".into();
    assert_eq!(seats("gone"), "roles.shipped", "then the shipped one");
}

#[test]
fn a_save_reaches_seats_once_the_user_talks_to_an_agent_and_names_only_what_each_role_reads() {
    use loom_contract::SeatPresets;
    let kept: Arc<Mutex<std::collections::HashMap<String, Value>>> = Arc::default();
    let version = |talk: &str, spare: &str| preset(json!({"name": "팀",
        "roles": {"a": {"stack": ["roles.a.commands"]}, "b": {}},
        "commands": {"roles.a.commands": {"commands": {"talk": {"inline": true, "blocks": [{"body": talk}]}}}, "commands": {"commands": {"relay": {"blocks": [{"body": spare}]}}}},
        "edges": [{"from": "entry", "to": "roles.a"}, {"from": "entry", "to": "roles.b"}]}));
    kept.lock().unwrap().insert("p".into(), serde_json::to_value(version("하나", "하나")).unwrap());
    let mut files = memory_files(|| None, || None, Vec::new);
    let (read, write, keys) = (kept.clone(), kept.clone(), kept.clone());
    files.read = Box::new(move |key: &str| Ok(read.lock().unwrap().get(key).cloned().map(preset)));
    files.write = Box::new(move |key: &str, p: &Preset| { write.lock().unwrap().insert(key.into(), serde_json::to_value(p).unwrap()); Ok(()) });
    files.keys = Box::new(move || keys.lock().unwrap().keys().cloned().collect());
    let heard = Arc::new(Mutex::new(0));
    let hear = heard.clone();
    let presets = ServedPresets::new(files, move |_, _| *hear.lock().unwrap() += 1);
    let versions = |role: &str| presets.documents("p", role, "t").unwrap().versions;
    let changed = |role: &str, before: &std::collections::BTreeMap<String, u64>| versions(role).into_iter().filter(|(id, v)| before.get(id).is_some_and(|old| old != v)).map(|(id, _)| id).collect::<Vec<_>>();
    let (a, b) = (versions("roles.a"), versions("roles.b"));
    let (mut revision, _) = presets.open("p").unwrap();
    for text in ["둘", "셋"] {
        revision = presets.save("p", revision, &version(text, text)).unwrap().0;
    }
    assert!(serde_json::to_string(&kept.lock().unwrap()["p"]).unwrap().contains("셋"), "it is in the preset's own files at once");
    presets.refresh();
    assert_eq!((changed("roles.a", &a), *heard.lock().unwrap()), (vec![], 1), "and no seat reads it, whatever else has them read again");
    presets.release();
    assert_eq!(changed("roles.a", &a), ["commands.talk"], "told by its own name, once for every save before it");
    assert!(changed("roles.b", &b).is_empty() && versions("roles.b").keys().all(|id| !id.contains("relay")), "what is on no role reaches none");
    let after = *heard.lock().unwrap();
    presets.release();
    assert_eq!(*heard.lock().unwrap(), after, "with nothing new, nothing happens");
    // A role just made is there to start a chat as.
    let mut next = presets.open("p").unwrap().1;
    next.roles.insert("c".into(), Default::default());
    next.edges.push(serde_json::from_value(json!({"from": "entry", "to": "roles.c"})).unwrap());
    revision = presets.save("p", revision, &next).unwrap().0;
    assert!(presets.latest_wiring("p").unwrap().seats.contains(&"roles.c".to_owned()) && !presets.wiring("p").unwrap().seats.contains(&"roles.c".to_owned()));
    // One that does not pass is not written.
    next.roles["c"].stack.push("skills.none".into());
    assert!(presets.save("p", revision, &next).is_err());
    assert!(!serde_json::to_string(&kept.lock().unwrap()["p"]).unwrap().contains("skills.none"));
    // A name stands for one preset: a new one is numbered, and an old one keeps to its own.
    assert_eq!(presets.create("p", &version("넷", "")), Err(Refused::Store("ARGS")), "a new preset takes no other's key");
    presets.create("n", &version("넷", "")).unwrap();
    presets.create("m", &version("넷", "")).unwrap();
    let name = |key: &str| presets.names().into_iter().find(|(k, _)| k == key).unwrap().1.unwrap();
    assert_eq!((name("n"), name("m")), ("팀 2".into(), "팀 3".into()));
    let (revision, mut taken) = presets.open("n").unwrap();
    taken.name = "팀".into();
    assert_eq!(presets.save("n", revision, &taken), Err(Refused::Store("NAME")));
}

#[test]
fn an_edge_is_one_line_of_its_two_ends_whichever_comes_first() {
    let file = |kind: &str| serde_json::from_value::<NodeFile>(json!({"kind": kind})).unwrap();
    let open = |edges: Value| Preset::open_files(serde_json::from_value(json!({"edges": edges})).unwrap(), vec![("entry".into(), file("Entry")), ("roles/a".into(), file("Role")), ("roles/b".into(), file("Role"))]);
    let p = open(json!([["roles.a:1", "entry:7"], ["roles.a", "roles.b", 8]])).unwrap();
    assert_eq!(json!(p.edges), json!([{"from": "entry", "to": "roles.a", "sourcePort": 7, "targetPort": 1}, {"from": "roles.a", "to": "roles.b", "roundTrips": 8}]));
    assert_eq!(json!(p.files().0)["edges"], json!([["entry:7", "roles.a:1"], ["roles.a", "roles.b", 8]]));
    assert_eq!(open(json!([["roles.a", "roles.b"], ["roles.b", "roles.a"]])).err(), Some("REFERENCE"), "the two are joined once");
    for bad in [json!([["entry"]]), json!([["entry:x", "roles.a"]]), json!([["entry", 7]])] {
        assert!(serde_json::from_value::<Loom>(json!({"edges": bad})).is_err());
    }
}

#[test]
fn a_stacked_node_is_named_by_its_host_alone() {
    let p = preset(json!({
        "roles": {"r": {"position": [1, 2], "stack": ["skills.s", "commands"]}},
        "skills": {"s": {"position": [3, 4]}, "titled": {"position": [5, 6], "stack": ["docs.d"]}},
        "docs": {"d": {"position": [7, 8], "settings": {"thinking": "English"}}},
        "commands": {"commands": {"commands": {}}}
    }));
    let nodes = json!(p.files().0)["nodes"].clone();
    let mut named: Vec<&String> = nodes.as_object().unwrap().keys().collect();
    named.sort();
    assert_eq!(named, ["entry", "roles.r", "skills.titled"]);
}
