use super::*;
use crate::model::Kind;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

/// The title and lead-in slot `slot` shows when its block has none of its own.
fn slot(slot: AutoSlot) -> &'static seed::SlotWords {
    seed::slot_words(slot).unwrap()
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
    for section in ["roles", "skills", "commands", "docs"] {
        for node in v.get_mut(section).and_then(Value::as_object_mut).into_iter().flat_map(|s| s.values_mut()) {
            wrap(node);
        }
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
    ServedPresets::new(PresetFiles { placed: Box::new(move |tab, _| placed(tab)), ..memory_files(saved, shipped, plugins) }, changed)
}

/// Where the presets kept in memory have a docs node's records.
fn record(id: &str) -> std::path::PathBuf {
    let dir = format!("loom-records-{}-{:?}", std::process::id(), std::thread::current().id());
    std::env::temp_dir().join(dir).join(format!("{id}.md"))
}

fn memory_files(
    saved: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    shipped: impl Fn() -> Option<Preset> + Send + Sync + 'static,
    plugins: impl Fn() -> Vec<Offer> + Send + Sync + 'static,
) -> PresetFiles {
    let matched: Arc<Mutex<Option<crate::Matched>>> = Arc::default();
    let kept = matched.clone();
    let joined: Arc<Mutex<Option<crate::Joined>>> = Arc::default();
    let draft: Arc<Mutex<Option<crate::Draft>>> = Arc::default();
    PresetFiles {
        read: Box::new(move |_: &str| Ok(saved())),
        write: Box::new(|_: &str, _: &Preset| Ok(())),
        decode: Box::new(move |_: &str| shipped().ok_or("DECODE")),
        read_matched: Box::new(move |_: &str| Ok(matched.lock().unwrap().clone())),
        write_matched: Box::new(move |_: &str, m: &crate::Matched| { *kept.lock().unwrap() = Some(m.clone()); Ok(()) }),
        plugins: Box::new(plugins),
        placed: Box::new(|_, _| Vec::new()),
        copies: Box::new(|_, _| Vec::new()),
        record: Box::new(record),
        read_joined: { let joined = joined.clone(); Box::new(move |_| Ok(joined.lock().unwrap().clone())) },
        write_joined: Box::new(move |_, edges| { *joined.lock().unwrap() = Some(edges.clone()); Ok(()) }),
        system: system(),
        read_draft: { let draft = draft.clone(); Box::new(move |_| Ok(draft.lock().unwrap().clone())) },
        write_draft: Box::new(move |_, edits| { *draft.lock().unwrap() = edits.cloned(); Ok(()) }),
        keys: Box::new(|| vec!["p".into()]),
        stand_in: Box::new(|| "p".into()),
    }
}

/// Saves `p` as the edits of preset "p" and finishes them, as the user does.
fn put(presets: &ServedPresets, revision: u64, p: &Preset) -> (u64, Vec<String>) {
    let (revision, untranslated, edited) = presets.save("p", revision, p).unwrap();
    (if edited { presets.finish("p", revision, None).unwrap() } else { revision }, untranslated.unwrap())
}

#[test]
fn bakes_markdown_from_blocks() {
    let p = preset(json!({
        "entry": {"blocks": [
            {"title": "Rules", "body": "- 단독 세션이면 하위 스킬을 읽지 않는다."},
            {"slot": "roles", "description": ""},
            {"slot": "references"},
            {"slot": "instructions"}
        ]},
        "roles": {"r": {"description": "작업 총괄", "blocks": [
            {"title": "역할", "body": "요청을 수행한다."},
            {"slot": "references", "title": "사용 가능한 스킬", "description": "필요한 스킬을 사용한다."}
        ]}},
        "skills": {"s": {"description": "위임 절차", "position": [0, 0]}},
        "edges": [{"from": "entry", "to": "roles.r"}, {"from": "entry", "to": "skills.s"}]
    }));
    p.validate().unwrap();
    let entry = bake(&p, "entry");
    assert!(entry.issues.is_empty());
    // A text block's title is words like its body; an auto block with none shows its slot's own.
    assert!(entry.text.starts_with("# entry\n\n## Rules\n\n- 단독 세션이면 하위 스킬을 읽지 않는다."));
    let references = slot(AutoSlot::References);
    assert!(entry.text.contains(&format!("## {}\n\n{}\n\n- `xhana read skills.s`: 위임 절차", references.title, references.description)), "a skill an edge joins reads as if stacked: {}", entry.text);
    assert!(!entry.text.contains(&format!("## {}", slot(AutoSlot::Instructions).title)), "the entry carries no instruction of the app's own");
    let roles = slot(AutoSlot::Roles);
    assert!(entry.text.contains(&format!("## {}\n\n{}\n\n- roles.r: 작업 총괄", roles.title, roles.description)), "an empty description falls back to the slot's");

    let role = bake(&p, "roles.r");
    assert!(role.issues.is_empty());
    assert!(role.text.starts_with("# roles.r\n\n## 역할\n\n요청을 수행한다."));
    assert!(!role.text.contains("## 사용 가능한 스킬"), "an empty slot is left out");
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
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"].as_array_mut().unwrap().push(json!("commands"))), err("REFERENCE", "roles.worker · commands"), "a stack holds each node once");
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"] = json!(["skills.s"])), err("REFERENCE", "roles.worker"), "a role's own lists are stacked on it");
    assert_eq!(broken(&|v| v["docs"]["d"]["stack"] = json!(["skills.s"])), err("REFERENCE", "docs.d · skills.s"), "a docs node holds no stack");
    assert_eq!(broken(&|v| v["skills"]["s"]["stack"] = json!(["roles.lead.commands"])), err("REFERENCE", "skills.s · roles.lead.commands"));
    assert_eq!(broken(&|v| v["roles"]["worker"]["commands"] = json!(["open", "open"])), err("REFERENCE", "roles.worker · open"));
    assert_eq!(broken(&|v| v["roles"]["worker"]["modelPreferences"] = json!(["codex sol"])), err("FORMAT", "roles.worker · codex sol"));
    assert_eq!(broken(&|v| v["roles"]["worker"]["modelPreferences"] = json!(["codex/ "])), err("FORMAT", "roles.worker · codex/ "));
    assert_eq!(broken(&|v| v["roles"]["worker"]["modelPreferences"] = json!(["codex/My Model"])), Ok(()), "a model goes by whatever ID its agent takes");
    assert_eq!(broken(&|v| v["roles"]["worker"]["modelPreferences"] = json!(["codex/a", "codex/a"])), err("FORMAT", "roles.worker · codex/a"), "each model once");
    assert_eq!(broken(&|v| v["island"][0]["modelPreferences"] = json!([])), err("FORMAT", "island 1"), "a loose node is one list");
    assert_eq!(broken(&|v| v["roles"]["Lead"] = json!({})), err("ID", "roles.Lead"));
    assert!(broken(&|v| v["serial"] = json!(0)).is_err(), "no field the preset does not have");
}

#[test]
fn default_templates_produce_valid_blocks() {
    let auto = |kind: Kind, s: AutoSlot| default_blocks(kind).iter().any(|b| matches!(b, Block::Auto(a) if a.slot == s));
    assert!(auto(Kind::Entry, AutoSlot::References) && auto(Kind::Role, AutoSlot::Communication) && auto(Kind::Skill, AutoSlot::Instructions));
    assert!(auto(Kind::Command, AutoSlot::Commands), "a command list bakes as its one slot");
    for s in [AutoSlot::Roles, AutoSlot::References, AutoSlot::Commands, AutoSlot::Plugins, AutoSlot::Communication, AutoSlot::Instructions] {
        let words = seed::slot_words(s);
        assert!(words.is_some_and(|w| !w.title.trim().is_empty() && !w.description.trim().is_empty()), "slot {s:?} has its own title and lead-in");
    }
    let Block::Text(text) = &default_blocks(Kind::Role)[0] else { panic!() };
    assert_eq!(text.title.text, "Role", "a new node's blocks start titled in the words documents bake in");
}

#[test]
fn every_kind_with_a_section_is_read_by_its_path() {
    let p = preset(json!({
        "roles": {"r": {"stack": ["commands", "modelPreferences"], "commands": [], "modelPreferences": []}},
        "skills": {"s": {}}, "commands": {"c": {}}, "docs": {"d": {}}
    }));
    let kinds: Vec<(String, Kind)> = p.nodes().map(|n| (n.path, n.kind)).collect();
    assert_eq!(kinds, [
        ("entry".into(), Kind::Entry), ("roles.r".into(), Kind::Role), ("roles.r.commands".into(), Kind::Command),
        ("roles.r.modelPreferences".into(), Kind::Model), ("skills.s".into(), Kind::Skill), ("commands.c".into(), Kind::CommandDoc),
        ("docs.d".into(), Kind::Docs),
    ]);
    assert!(p.node("roles.r.other").is_none() && p.node("island.0").is_none() && p.node("skills").is_none());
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
    assert!(role(json!({"heading": "rules"})).is_err(), "no heading keys: a title is words");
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
        assert!(texts(&out, "references").contains("`xhana read docs.arch`: 구조를 바꿀 때 읽는다"), "{host}");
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
        "roles": {"r": {}, "own": {"blocks": [{"body": "일"}]}},
        "edges": [{"from": "entry", "to": "roles.r"}]
    }));
    p.validate().unwrap();
    let mut read = p.clone();
    read.fill_plugins(vec![offer("next", "턴을 끝낼 때", "값을 쓴다"), Offer { known: false, ..offer("wait", "a", "b") }, Offer { guide: Err("FORMAT"), ..offer("bad", "a", "b") }, offer("off", "a", "안 놓임")], &["next", "wait", "gone", "bad"].map(str::to_owned));
    let role = bake(&read, "roles.r");
    assert!(role.issues.is_empty());
    assert_eq!(texts(&role, "plugins"), "- `xhana read plugins.next`: 턴을 끝낼 때", "only the one let run, and the role still bakes");
    assert!(bake(&read, "plugins.next").text.starts_with("# plugins.next\n\n값을 쓴다"));
    assert!(!read.nodes().any(|n| n.path == "plugins.off"), "one not placed is no one's to read");
    assert!(bake(&read, "roles.own").text.contains("xhana read plugins.next"), "a role with blocks of its own gets the one that lists them");
    // The preset keeps none of a plugin's words.
    assert!(!serde_json::to_string(&read).unwrap().contains("값을 쓴다"));
    assert!(serde_json::from_value::<Preset>(json!({"entry": {}, "plugins": {"x": {}}})).is_err());
    // A guide holds words and says what the plugin is; it joins nothing.
    let guide = |v: Value| serde_json::from_value::<Guide>(v).is_ok_and(|g| g.open().is_ok());
    assert!(guide(json!({"description": {"text": "a"}})));
    assert!(!guide(json!({"description": {"text": " "}})));
    assert!(!guide(json!({"description": {"text": "a"}, "stack": ["skills.s"]})));
    assert!(!guide(json!({"description": {"text": "a"}, "blocks": [{"slot": "roles"}]})));
}

#[test]
fn approving_a_plugin_serves_it_to_seats_and_names_what_changed() {
    use loom_contract::SeatPresets;
    let known = Arc::new(Mutex::new(false));
    let heard: Arc<Mutex<Vec<String>>> = Arc::default();
    let (now, hear) = (known.clone(), heard.clone());
    let data = || preset(json!({"roles": {"r": {}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    let presets = plugin_presets(move || Some(data()), || None, move |_, ids| hear.lock().unwrap().extend_from_slice(ids),
        move || vec![Offer { known: *now.lock().unwrap(), ..offer("next", "제안", "쓴다") }], |_| vec!["next".into()]);
    assert_eq!(presets.read("p", "roles.r", "tab", "plugins.next"), Err("UNKNOWN_ID"), "the seat opens without it");
    assert_eq!(serde_json::to_value(presets.plugins()).unwrap(), json!([{"name": "next", "description": {"text": "제안"}, "state": "review", "has_view": true}]));
    *known.lock().unwrap() = true;
    presets.refresh();
    assert!(presets.read("p", "roles.r", "tab", "plugins.next").unwrap().contains("쓴다"));
    assert_eq!(*heard.lock().unwrap(), ["plugins.next", "roles.r"]);
}

#[test]
fn seats_of_one_role_read_the_plugins_placed_where_each_is() {
    use loom_contract::SeatPresets;
    let version = |body: &str| preset(json!({"roles": {"r": {"description": body}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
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
    presets.serve("p", &preset(json!({"roles": {"r": {"blocks": [{"body": "둘"}]}}, "edges": [{"from": "entry", "to": "roles.r"}]}))).unwrap();
    assert_ne!(here["roles.r"], versions("here")["roles.r"]);
    assert_eq!(here["plugins.a"], versions("here")["plugins.a"]);
    assert!(role("here").contains("둘") && role("here").contains("plugins.a") && role("there").contains("둘"));
    assert_eq!(*heard.lock().unwrap(), ["roles.r"]);
}

#[test]
fn a_seat_reads_how_a_plugins_data_is_written_and_where_its_own_is() {
    use loom_contract::SeatPresets;
    let data = || preset(json!({"roles": {"r": {}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    let mut files = memory_files(move || Some(data()), || None, || vec![
        Offer { data: vec![("next.jsonc".into(), Some("{ \"next\": [] /* one line each */ }\n".into())), ("all.json".into(), None)], ..offer("next", "제안", "쓴다") },
        offer("mcp", "조회", "묻는다"),
    ]);
    files.placed = Box::new(|_, _| vec!["next".into(), "mcp".into()]);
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
    let untranslated = presets.save("p", presets.open("p").unwrap().0, &project("docs.more", "Guide")).unwrap().1.unwrap();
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
            "modeling": {"settings": settings, "stack": ["modelPreferences"], "modelPreferences": ["claude/opus/high", "codex/sol"]},
            "editing": {}
        },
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
    for shape in [json!({"en": "Leads"}), json!({"text": "이끈다", "ko": "이끈다"})] {
        assert!(role(shape).is_err(), "text is always there, and the keys are text and en only");
    }
    assert_eq!(role(json!({"text": " ", "en": "Leads"})).unwrap().validate(), Err(Invalid { code: "FORMAT", at: "roles.r · description".into() }));
    let korean_only = role(json!({"text": "이끈다", "en": " "})).unwrap();
    assert_eq!(baked(&korean_only), "이끈다", "an empty translation is no translation");
    assert!(bake(&korean_only, "roles.r").issues.is_empty());
}

#[test]
fn no_seat_reads_the_models_a_role_prefers() {
    use loom_contract::SeatPresets;
    let p = preset(json!({
        "roles": {
            "lead": {"stack": ["modelPreferences"], "modelPreferences": ["claude/opus"]},
            "worker": {"stack": ["modelPreferences"], "modelPreferences": ["codex/sol/high"]}
        },
        "edges": [{"from": "entry", "to": "roles.lead"}, {"from": "roles.lead", "to": "roles.worker"}]
    }));
    p.validate().unwrap();
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    assert_eq!(presets.list("p", "roles.lead", "tab").unwrap(), ["entry", "roles.lead"]);
    let text = presets.read("p", "roles.lead", "tab", "roles.lead").unwrap();
    assert!(!text.contains("claude/opus") && !text.contains("codex/sol") && !text.contains("modelPreferences"), "{text}");
    for role in ["roles.lead", "roles.worker"] {
        assert_eq!(presets.read("p", "roles.lead", "tab", &format!("{role}.modelPreferences")), Err("UNKNOWN_ID"));
    }
}

#[test]
fn a_docs_node_names_the_file_its_records_are_in_and_reading_it_puts_the_file_there() {
    use loom_contract::SeatPresets;
    let p = preset(json!({
        "roles": {"lead": {"stack": ["docs.pref"]}},
        "docs": {"pref": {"description": "What the user likes", "blocks": [{"title": "Rule", "body": "One line each."}]}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    let file = record("pref");
    let _ = std::fs::remove_file(&file);
    let shown = presets.preview("p", &p, "docs.pref", Vec::new()).unwrap().text;
    assert!(presets.documents("p", "roles.lead", "tab").unwrap().versions.contains_key("docs.pref"));
    assert!(!file.exists(), "looking at it in the editor writes nothing");
    let text = presets.read("p", "roles.lead", "tab", "docs.pref").unwrap();
    assert_eq!(text, shown);
    assert!(text.contains("One line each.") && text.contains(&format!("`{}`", file.display())), "{text}");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "");
    std::fs::write(&file, "kept").unwrap();
    assert_eq!(presets.read("p", "roles.lead", "tab", "docs.pref").unwrap(), text, "what is written there stays there and is not read out");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "kept");
    std::fs::remove_dir_all(file.parent().unwrap()).unwrap();
}

#[test]
fn inline_commands_are_scoped_to_a_list_and_keep_all_usage_blocks() {
    let mut p = preset(json!({
        "roles": {
            "lead": {"stack":["commands"], "commands":["quota","talk","manage","plugin"], "inlineCommands":["plugin","talk"]},
            "worker": {"stack":["commands"], "commands":["talk"]}
        },
        "commands": {"talk":{"description":"메시지", "blocks":[
            {"title":"request","body":"xhana request ..."}, {"title":"respond","body":"xhana respond ..."}
        ]}, "manage":{}, "quota":{}, "plugin":{"description":"Plugins"}}
    }));
    p.validate().unwrap();
    for path in ["roles.lead", "roles.lead.commands"] {
        let text = bake(&p, path).text;
        assert!(text.contains("### Ready to use\n\n#### commands.talk\n\n메시지\n\n##### request\n\nxhana request ...\n\n##### respond\n\nxhana respond ..."), "{text}");
        assert!(text.contains("xhana respond ...\n\n#### commands.plugin\n\nPlugins\n\n### Read before first use\n\n- `xhana read commands.quota`\n- `xhana read commands.manage`"), "{text}");
        assert!(!text.contains("xhana read commands.talk"));
        assert!(text.contains("xhana read commands.manage"));
    }
    assert!(bake(&p, "roles.worker").text.contains("xhana read commands.talk"));
    p.roles["lead"].inline_commands.push("missing".into());
    assert!(p.validate().is_err());
}

#[test]
fn a_role_lists_its_command_documents_and_a_list_previews_them() {
    let p = preset(json!({
        "roles": {
            "lead": {"stack": ["commands"], "commands": ["open", "send"]},
            "worker": {"stack": ["commands"], "commands": ["send"]}
        },
        "commands": {"open": {"description": "How to open"}, "send": {}, "unused": {}},
        "island": [{"position": [0, 0], "commands": ["unused"]}],
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    p.validate().unwrap();
    use loom_contract::SeatPresets;
    let presets = memory_presets(|| None, || None, |_, _| {});
    presets.serve("p", &p).unwrap();
    let ids = |role: &str| presets.list("p", role, "tab").unwrap();
    assert_eq!(ids("roles.lead"), ["entry", "roles.lead", "commands.open", "commands.send"]);
    assert_eq!(ids("roles.worker"), ["roles.worker", "commands.send"]);
    assert_eq!(presets.read("p", "roles.lead", "tab", "commands.unused"), Err("UNKNOWN_ID"), "a list on no role is read by no one");
    let lead = bake(&p, "roles.lead");
    assert_eq!(texts(&lead, "commands"), "### Read before first use\n\n- `xhana read commands.open`: How to open\n- `xhana read commands.send`");
    assert_eq!(presets.read("p", "roles.lead", "tab", "roles.lead.commands"), Err("UNKNOWN_ID"), "the list itself is no document a seat reads");
    let list = bake(&p, "roles.lead.commands");
    assert!(list.text.contains(&format!("## {}\n\n{}\n\n### Read before first use\n\n- `xhana read commands.open`: How to open\n- `xhana read commands.send`",
        slot(AutoSlot::Commands).title, slot(AutoSlot::Commands).description)), "{}", list.text);
    assert_eq!(bake(&p, "commands.open").read.as_deref(), Some("xhana read commands.open"));
    assert_eq!(bake(&p, "commands.unused").read, None);
    assert!(bake(&p, "commands.unused").issues.is_empty(), "a document no list reads still previews");
}

#[test]
fn the_preset_passes_between_the_editor_and_the_host_as_it_is_written() {
    let written = json!({
        "entry": {},
        "roles": {
            "zeta": {"stack": ["modelPreferences"], "modelPreferences": ["z/a", "a/z"]},
            "alpha": {}
        },
        "skills": {}, "commands": {}, "docs": {}
    });
    let sent = serde_json::to_value(serde_json::from_value::<Preset>(written.clone()).unwrap()).unwrap();
    assert_eq!(sent, written, "the same keys, nesting and order: no conversion stands between them");
    assert_eq!(serde_json::to_string(&sent).unwrap(), serde_json::to_string(&written).unwrap(), "in the order the user wrote");
}

/// A preset whose command documents are `docs`, every one read by the lead.
fn shared_preset(docs: &[&str]) -> Preset {
    let held: serde_json::Map<String, Value> = docs.iter().map(|id| (id.to_string(), json!({}))).collect();
    preset(json!({
        "roles": {"lead": {"stack": ["commands"], "commands": docs}},
        "commands": held,
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }))
}

fn command_docs_of(l: &Preset) -> Vec<String> {
    l.commands.keys().cloned().collect()
}

#[test]
fn a_preset_never_saved_opens_as_the_shipped_one_and_a_saved_one_as_saved() {
    let fresh = memory_presets(|| None, || Some(shared_preset(&["open"])), |_, _| {});
    assert_eq!(command_docs_of(&fresh.open("p").unwrap().1), ["open"]);
    let saved = memory_presets(|| Some(shared_preset(&["mine"])), || Some(shared_preset(&["open"])), |_, _| {});
    let (revision, opened, _) = saved.open("p").unwrap();
    assert_eq!(command_docs_of(&opened), ["mine"]);
    assert_eq!(saved.save("p", revision + 1, &shared_preset(&["mine"])), Err(Refused::Store("STALE")));
}

#[test]
fn a_save_keeps_the_shipped_command_documents_its_last_save_held() {
    let presets = memory_presets(|| Some(shared_preset(&["open", "mine"])), || Some(shared_preset(&["open"])), |_, _| {});
    assert_eq!(presets.fixed_docs(), ["open"]);
    let (revision, ..) = presets.open("p").unwrap();
    let refused = presets.save("p", revision, &shared_preset(&["mine"]));
    assert!(matches!(refused, Err(Refused::Invalid(ref e)) if e.code == "FIXED_DOC"), "{refused:?}");
    let (_, served, _) = presets.save("p", revision, &shared_preset(&["open"])).unwrap();
    assert!(served.is_some(), "a user's own document may go");
    let never = memory_presets(|| None, || Some(shared_preset(&["open"])), |_, _| {});
    let (fresh, ..) = never.open("q").unwrap();
    assert!(never.save("q", fresh, &shared_preset(&["mine"])).is_ok(), "a preset never saved holds nothing to keep: an import");
}

#[test]
fn bake_names_the_command_seats_read_a_node_by_only_when_a_role_reads_it() {
    let p = preset(json!({
        "roles": {"lead": {"stack": ["commands", "modelPreferences"], "commands": ["open"], "modelPreferences": ["claude/opus"]}},
        "skills": {"guide": {"position": [0, 0]}},
        "docs": {"loose": {"position": [0, 0]}},
        "commands": {"open": {}, "unused": {}},
        "edges": [{"from": "entry", "to": "roles.lead"}, {"from": "entry", "to": "skills.guide"}]
    }));
    p.validate().unwrap();
    let read = |path: &str| bake(&p, path).read;
    assert_eq!(read("roles.lead").as_deref(), Some("xhana read roles.lead"));
    assert_eq!(read("skills.guide").as_deref(), Some("xhana read skills.guide"), "what the entry reads, read by the roles it enters");
    assert_eq!(read("commands.open").as_deref(), Some("xhana read commands.open"));
    assert_eq!(read("roles.lead.modelPreferences"), None, "the models are the user's to pick by");
    assert_eq!(read("commands.unused"), None, "a command document no list reads");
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
    let preview = |p: &Preset| presets.preview("p", p, "roles.lead", Vec::new()).unwrap().text;
    assert!(preview(&project("안녕하세요", "Hello")).contains("안녕하세요"));
    assert!(preview(&project("안녕하세요", "Hi there")).contains("Hi there"));
    // It names the block whose text moved past its English, and none while the English holds.
    let stale = |p: &Preset| presets.preview("p", p, "roles.lead", Vec::new()).unwrap().stale;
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
    let (revision, opened, _) = presets.open("p").unwrap();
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
        "entry": {"blocks": [{"body": {"text": "여기로 푸시해"}}, {"slot": "roles"}]},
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
    assert!(presets.system().roles["system_b"].stack.is_empty() && presets.system().skills.is_empty(), "the editor draws the role alone");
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
    let (revision, opened, _) = presets.open("p").unwrap();
    same(&opened, &preset(plain()));
    assert!(!role("roles.r").contains(own), "alone until the user joins it");
    // Drawn as any edge, kept apart from the preset's file.
    assert!(presets.preview("p", &joined(own), "roles.r", Vec::new()).unwrap().text.contains("만든다"));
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
    files.decode = Box::new(move |_: &str| Ok(named("기본", "shipped")));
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
fn edits_reach_seats_only_once_finished_there_or_as_a_preset_of_their_own() {
    use loom_contract::SeatPresets;
    let kept: Arc<Mutex<std::collections::HashMap<String, Value>>> = Arc::default();
    let version = |body: &str| preset(json!({"name": "팀", "roles": {"r": {"blocks": [{"body": body}]}}, "edges": [{"from": "entry", "to": "roles.r"}]}));
    kept.lock().unwrap().insert("p".into(), serde_json::to_value(version("하나")).unwrap());
    let mut files = memory_files(|| None, || None, Vec::new);
    let (read, write, keys) = (kept.clone(), kept.clone(), kept.clone());
    files.read = Box::new(move |key: &str| Ok(read.lock().unwrap().get(key).cloned().map(preset)));
    files.write = Box::new(move |key: &str, p: &Preset| { write.lock().unwrap().insert(key.into(), serde_json::to_value(p).unwrap()); Ok(()) });
    files.keys = Box::new(move || keys.lock().unwrap().keys().cloned().collect());
    let presets = ServedPresets::new(files, |_, _| {});
    let seat = |key: &str| presets.read(key, "roles.r", "t", "roles.r").unwrap();
    let (revision, _, edited) = presets.open("p").unwrap();
    assert!(!edited);
    let (revision, _, edited) = presets.save("p", revision, &version("둘")).unwrap();
    assert!(edited && seat("p").contains("하나"), "kept, and read by no seat");
    assert!(presets.open("p").unwrap().2 && serde_json::to_string(&presets.open("p").unwrap().1).unwrap().contains("둘"), "the editor goes on with it");
    let next = presets.finish("p", revision, Some(("q", "팀 사본"))).unwrap();
    assert!(seat("q").contains("둘") && seat("p").contains("하나"), "a preset of its own, the first as it was");
    assert_eq!(kept.lock().unwrap()["q"]["name"], json!("팀 사본"));
    assert!(!presets.open("p").unwrap().2);
    assert_eq!(presets.finish("p", next, None), Err(Refused::Store("ARGS")), "nothing to finish");
    let same = presets.open("p").unwrap().1;
    let (revision, _, edited) = presets.save("p", next, &same).unwrap();
    assert!(!edited, "edits that come back are none");
    let (revision, ..) = presets.save("p", revision, &version("셋")).unwrap();
    presets.finish("p", revision, None).unwrap();
    assert!(seat("p").contains("셋") && !presets.open("p").unwrap().2);
    assert_eq!(presets.create("q", &version("넷")), Err(Refused::Store("ARGS")), "a new preset takes no other's key");
    // A name stands for one preset: a new one is numbered, and an old one keeps to its own.
    presets.create("n", &version("넷")).unwrap();
    presets.create("m", &version("넷")).unwrap();
    let name = |key: &str| presets.names().into_iter().find(|(k, _)| k == key).unwrap().1.unwrap();
    assert_eq!((seat("n").contains("넷"), name("n"), name("m")), (true, "팀 2".into(), "팀 3".into()));
    let mut taken = presets.open("n").unwrap().1;
    taken.name = "팀".into();
    let (revision, ..) = presets.save("n", presets.open("n").unwrap().0, &taken).unwrap();
    assert_eq!(presets.finish("n", revision, None), Err(Refused::Store("NAME")));
    assert_eq!(name("n"), "팀 2");
}
