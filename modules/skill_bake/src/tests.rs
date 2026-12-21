use super::*;
use crate::model::Kind;
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

/// The title and lead-in slot `slot` shows when its block has none of its own.
fn slot(slot: AutoSlot) -> &'static seed::SlotWords {
    seed::slot_words(slot).unwrap()
}

/// A loom written with plain words: every user-written string field becomes `{text}`.
fn loom(mut v: Value) -> Loom {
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
    for section in ["roles", "skills", "commands", "docs", "scripts"] {
        for node in v.get_mut(section).and_then(Value::as_object_mut).into_iter().flat_map(|s| s.values_mut()) {
            wrap(node);
        }
    }
    serde_json::from_value(v).unwrap()
}

fn texts(out: &Output, slot: &str) -> String {
    out.slots[slot].iter().map(|i| i.text.clone()).collect::<Vec<_>>().join("\n")
}

/// Looms kept in memory: `saved()` is every key's last save, `shipped()` the shipped loom.
fn memory_looms(
    saved: impl Fn() -> Option<Loom> + Send + Sync + 'static,
    shipped: impl Fn() -> Option<Loom> + Send + Sync + 'static,
    changed: impl Fn(&str, &[String]) + Send + Sync + 'static,
) -> ServedLooms {
    let matched: Arc<Mutex<Option<crate::Matched>>> = Arc::default();
    let kept = matched.clone();
    ServedLooms::new(
        LoomFiles {
            read: Box::new(move |_: &str| Ok(saved())),
            write: Box::new(|_: &str, _: &Loom| Ok(())),
            decode: Box::new(move |_: &str| shipped().ok_or("DECODE")),
            read_matched: Box::new(move |_: &str| Ok(matched.lock().unwrap().clone())),
            write_matched: Box::new(move |_: &str, m: &crate::Matched| { *kept.lock().unwrap() = Some(m.clone()); Ok(()) }),
        },
        changed,
    )
}

#[test]
fn bakes_markdown_from_blocks() {
    let p = loom(json!({
        "entry": {"blocks": [
            {"title": "Rules", "body": "- 단독 세션이면 하위 스킬을 읽지 않는다."},
            {"slot": "roles", "description": ""},
            {"slot": "references"},
            {"slot": "instructions"}
        ]},
        "roles": {"r": {"description": "작업 총괄", "blocks": [
            {"title": "역할", "body": "요청을 수행한다."},
            {"slot": "references", "title": "사용 가능한 스킬", "description": "필요한 스킬을 사용한다."},
            {"slot": "models", "title": "모델 규칙"}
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
    assert!(entry.text.contains(&phrases::phrases().entry_rule), "the entry rule comes from instruction-phrases.json");
    let roles = slot(AutoSlot::Roles);
    assert!(entry.text.contains(&format!("## {}\n\n{}\n\n- roles.r: 작업 총괄", roles.title, roles.description)), "an empty description falls back to the slot's");

    let role = bake(&p, "roles.r");
    assert!(role.issues.is_empty());
    assert!(role.text.starts_with("# roles.r\n\n## 역할\n\n요청을 수행한다."));
    assert!(!role.text.contains("## 사용 가능한 스킬") && !role.text.contains("## 모델 규칙"), "an empty slot is left out");
}

#[test]
fn graph_rules_answer_the_shared_cases() {
    let cases: Value = serde_json::from_str(include_str!("../graph-cases.json")).unwrap();
    let p: Loom = serde_json::from_value(cases["loom"].clone()).unwrap();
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
        assert_eq!(model::is_node_id(c["id"].as_str().unwrap()), c["expect"].as_bool().unwrap(), "id {c}");
    }
}

#[test]
fn saved_looms_follow_the_same_rules_and_name_where_they_break() {
    let cases: Value = serde_json::from_str(include_str!("../graph-cases.json")).unwrap();
    let broken = |change: &dyn Fn(&mut Value)| {
        let mut v = cases["loom"].clone();
        change(&mut v);
        serde_json::from_value::<Loom>(v).map_err(|_| ("SERDE", String::new())).and_then(|l| l.validate().map_err(|e| (e.code, e.at)))
    };
    let err = |code: &'static str, at: &str| Err((code, at.to_owned()));
    assert_eq!(broken(&|v| v["edges"].as_array_mut().unwrap().push(json!({"from": "roles.worker", "to": "roles.lead"}))), err("REFERENCE", "roles.worker → roles.lead"), "one edge a role pair");
    assert_eq!(broken(&|v| v["edges"][1]["targetPort"] = json!(12)), err("REFERENCE", "roles.lead → roles.worker"));
    assert_eq!(broken(&|v| v["edges"].as_array_mut().unwrap().push(json!({"from": "entry", "to": "roles.worker.commands"}))), err("REFERENCE", "entry → roles.worker.commands"), "a command list takes no edge");
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"].as_array_mut().unwrap().push(json!("scripts.x"))), err("REFERENCE", "roles.worker · scripts.x"), "a stack holds each node once");
    assert_eq!(broken(&|v| v["roles"]["worker"]["stack"] = json!(["skills.s"])), err("REFERENCE", "roles.worker"), "a role's own lists are stacked on it");
    assert_eq!(broken(&|v| v["docs"]["d"]["stack"] = json!(["scripts.x"])), err("REFERENCE", "docs.d · scripts.x"), "a docs node holds no stack");
    assert_eq!(broken(&|v| v["skills"]["s"]["stack"] = json!(["roles.lead.commands"])), err("REFERENCE", "skills.s · roles.lead.commands"));
    assert_eq!(broken(&|v| v["roles"]["worker"]["commands"] = json!(["open", "open"])), err("REFERENCE", "roles.worker · open"));
    assert_eq!(broken(&|v| v["roles"]["worker"]["modelPreferences"]["codex sol"] = json!({"text": ""})), err("FORMAT", "roles.worker · codex sol"));
    assert_eq!(broken(&|v| v["island"][0]["modelPreferences"] = json!({})), err("FORMAT", "island 1"), "a loose node is one list");
    assert_eq!(broken(&|v| v["skills"]["s"]["blocks"] = json!([{"path": "run.sh"}])), err("FORMAT", "skills.s"), "only a script holds a file");
    assert_eq!(broken(&|v| v["roles"]["Lead"] = json!({})), err("ID", "roles.Lead"));
    assert!(broken(&|v| v["serial"] = json!(0)).is_err(), "no field the loom does not have");
}

#[test]
fn the_default_loom_quotes_the_heads_the_host_writes() {
    use loom_contract::head::{LETTER, NOTICE, REPLY_TO, ROLE};
    for (lang, text) in PRESETS {
        for quote in [format!("`{REPLY_TO}`"), format!("[{LETTER} {NOTICE}]"), format!("`{ROLE}: ")] {
            assert!(text.contains(&quote), "default.{lang}.loom quotes {quote:?} as the host writes it");
        }
        let letters = format!("[{LETTER} ");
        for (at, _) in text.match_indices(&letters) {
            assert!(text[at..].starts_with(&format!("[{LETTER} {NOTICE}]")), "default.{lang}.loom quotes a letter head the host never writes");
        }
    }
}

#[test]
fn default_templates_produce_valid_blocks() {
    let auto = |kind: Kind, s: AutoSlot| default_blocks(kind).iter().any(|b| matches!(b, Block::Auto(a) if a.slot == s));
    assert!(auto(Kind::Entry, AutoSlot::References) && auto(Kind::Role, AutoSlot::Models) && auto(Kind::Skill, AutoSlot::Instructions));
    assert!(auto(Kind::Command, AutoSlot::Commands) && auto(Kind::Model, AutoSlot::Models), "a command list and model preferences bake as their one slot");
    for s in [AutoSlot::Roles, AutoSlot::References, AutoSlot::Commands, AutoSlot::Scripts, AutoSlot::Communication, AutoSlot::Models, AutoSlot::Instructions] {
        let words = seed::slot_words(s);
        assert!(words.is_some_and(|w| !w.title.trim().is_empty() && !w.description.trim().is_empty()), "slot {s:?} has its own title and lead-in");
    }
    let Block::Text(text) = &default_blocks(Kind::Role)[0] else { panic!() };
    assert_eq!(text.title.text, "Role", "a new node's blocks start titled in the words documents bake in");
}

#[test]
fn every_kind_with_a_section_is_read_by_its_path() {
    let p = loom(json!({
        "roles": {"r": {"stack": ["commands", "modelPreferences"], "commands": [], "modelPreferences": {}}},
        "skills": {"s": {}}, "commands": {"c": {}}, "docs": {"d": {}}, "scripts": {"x": {}}
    }));
    let kinds: Vec<(String, Kind)> = p.nodes().map(|n| (n.path, n.kind)).collect();
    assert_eq!(kinds, [
        ("entry".into(), Kind::Entry), ("roles.r".into(), Kind::Role), ("roles.r.commands".into(), Kind::Command),
        ("roles.r.modelPreferences".into(), Kind::Model), ("skills.s".into(), Kind::Skill), ("commands.c".into(), Kind::CommandDoc),
        ("docs.d".into(), Kind::Docs), ("scripts.x".into(), Kind::Script),
    ]);
    assert!(p.node("roles.r.other").is_none() && p.node("island.0").is_none() && p.node("skills").is_none());
}

#[test]
fn a_block_title_is_words_like_its_body() {
    let role = |block: Value| serde_json::from_value::<Loom>(json!({"entry": {}, "roles": {"n": {"blocks": [block]}}}));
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
    let p = loom(json!({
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
    let p = loom(json!({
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

#[test]
fn a_script_is_a_document_with_its_file_and_actions() {
    let p = loom(json!({
        "roles": {"r": {"stack": ["scripts.build"]}},
        "scripts": {
            "build": {"description": "빌드할 때", "blocks": [
                {"body": "빌드 스크립트"},
                {"path": "/opt/my tools/build.sh"},
                {"action": "Release", "command": "release", "flags": "--strip", "notes": "느리다"}
            ]},
            "guide": {"blocks": [{"path": "notes.md", "reference": true}]},
            "orphan": {"blocks": [{"action": "Run"}]}
        },
        "edges": [{"from": "entry", "to": "roles.r"}]
    }));
    p.validate().unwrap();
    let role = bake(&p, "roles.r");
    assert_eq!(texts(&role, "scripts"), "- `xhana read scripts.build`: 빌드할 때", "the role holds the way in and the description, nothing more");
    assert!(texts(&role, "instructions").is_empty());
    let build = bake(&p, "scripts.build");
    assert!(build.issues.is_empty());
    assert!(build.text.contains("빌드 스크립트\n\nScript: `/opt/my tools/build.sh`\n\n- Release: `\"/opt/my tools/build.sh\" release --strip` 느리다"), "{}", build.text);
    assert!(bake(&p, "scripts.guide").text.contains("Reference: `notes.md`"));
    assert_eq!(bake(&p, "scripts.orphan").issues.iter().map(|i| i.code).collect::<Vec<_>>(), ["SCRIPT_PATH"], "an action runs its script's file");
}

#[test]
fn a_seat_reads_only_what_its_role_is_attached_to_from_the_save_that_passed() {
    use loom_contract::SeatLoom;
    let project = |file: &str, guide: &str| loom(json!({
        "roles": {"lead": {"description": "이끈다", "stack": ["skills.s"]}, "worker": {"stack": ["skills.t"]}},
        "skills": {
            "guide": {"position": [0, 0], "description": {"text": "안내", "en": guide}, "blocks": [{"body": {"text": "안내", "en": guide}}]},
            "s": {"stack": ["docs.arch"]},
            "t": {"stack": ["scripts.run"]}
        },
        "docs": {"arch": {}},
        "scripts": {"run": {"blocks": [{"path": file}]}},
        "edges": [{"from": "entry", "to": "skills.guide"}, {"from": "entry", "to": "roles.lead"}, {"from": "entry", "to": "roles.worker"}]
    }));
    type Heard = Vec<(String, Vec<String>)>;
    let heard: Arc<Mutex<Heard>> = Arc::default();
    let hear = heard.clone();
    let looms = memory_looms(move || Some(project("run.sh", "Guide")), || None, move |key, ids| hear.lock().unwrap().push((key.to_owned(), ids.to_vec())));
    let ids: Vec<String> = looms.list("p", "roles.lead").unwrap();
    assert_eq!(ids, ["entry", "roles.lead", "skills.guide", "skills.s", "docs.arch"], "the entry and what it reads, the role, its skills and their documents");
    assert!(looms.read("p", "roles.lead", "docs.arch").is_ok());
    assert_eq!(looms.read("p", "roles.lead", "skills.t"), Err("UNKNOWN_ID"), "another role's skill is not named");
    assert_eq!(looms.list("p", "roles.nobody").map(|_| ()), Err("UNAVAILABLE"));

    // A save that does not pass leaves seats on the one before, and says nothing to them about why.
    assert!(looms.serve("p", &project("", "Guide")).is_err(), "a script with no file");
    assert!(looms.read("p", "roles.worker", "scripts.run").is_ok());
    let fresh = memory_looms(move || Some(project("", "Guide")), || None, |_, _| {});
    assert_eq!(fresh.list("p", "roles.lead").map(|_| ()), Err("UNAVAILABLE"));

    // Words with no English bake from their text, and the app learns which nodes hold them.
    let untranslated = looms.serve("p", &project("run.sh", "Guide")).unwrap();
    assert!(untranslated.contains(&"roles.lead".to_owned()) && !untranslated.contains(&"skills.guide".to_owned()), "{untranslated:?}");
    assert_eq!(heard.lock().unwrap().as_slice(), [("p".to_owned(), vec![])], "the same documents again change nothing a seat read");
    // A save that bakes a document otherwise names it, and the entry that lists it.
    looms.serve("p", &project("run.sh", "Guidance")).unwrap();
    assert_eq!(heard.lock().unwrap().last(), Some(&("p".to_owned(), vec!["entry".to_owned(), "skills.guide".to_owned()])));
}

#[test]
fn the_wiring_lists_each_roles_peers_and_their_turnarounds() {
    let data = |edges: Value, settings: Value| loom(json!({
        "roles": {
            "orchestrator": {},
            "modeling": {"settings": settings, "stack": ["modelPreferences"], "modelPreferences": {
                "claude/opus/high": {"text": "모델링", "en": "modeling"}, "codex/sol": {"text": ""}
            }},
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
    // An edge joins both roles, whichever way it points; a role always reaches its own kind.
    assert_eq!(json!({"peers": w.peers, "notify": w.notify, "models": w.models, "seats": w.seats}), json!({"peers": {
        "roles.orchestrator": {"roles.orchestrator": 5, "roles.modeling": 5},
        "roles.modeling": {"roles.modeling": 3, "roles.orchestrator": 5, "roles.editing": 8},
        "roles.editing": {"roles.editing": 5, "roles.modeling": 8}
    }, "notify": [], "models": {
        // The models a role prefers, in the user's order, with the memo as the user wrote it.
        "roles.modeling": [{"key": "claude/opus/high", "when": "모델링"}, {"key": "codex/sol"}]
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
    let role = |description: Value| serde_json::from_value::<Loom>(json!({"entry": {}, "roles": {"r": {"description": description}}}));
    let baked = |l: &Loom| l.node("roles.r").unwrap().description().baked().to_owned();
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
fn a_role_reads_the_model_preferences_of_every_role_it_can_open() {
    let p = loom(json!({
        "roles": {
            "lead": {"stack": ["modelPreferences"], "modelPreferences": {"claude/opus": {"text": "큰 작업", "en": "big work"}}, "blocks": [{"slot": "models"}]},
            "worker": {"stack": ["modelPreferences"], "modelPreferences": {"codex/sol/high": {"text": ""}}, "blocks": [{"slot": "models"}]},
            "alone": {"blocks": [{"slot": "models"}]}
        },
        "edges": [{"from": "roles.worker", "to": "roles.lead"}]
    }));
    p.validate().unwrap();
    let listed = |path: &str| bake(&p, path).slots.get("models").map(|_| texts(&bake(&p, path), "models")).unwrap_or_default();
    // Which way the edge points does not matter: both roles can open each other, and each can open itself.
    assert_eq!(listed("roles.lead"), "- `xhana read roles.lead.modelPreferences`\n- `xhana read roles.worker.modelPreferences`");
    assert_eq!(listed("roles.worker"), "- `xhana read roles.worker.modelPreferences`\n- `xhana read roles.lead.modelPreferences`");
    assert_eq!(listed("roles.alone"), "", "a role wired to no one opens only itself, and it prefers no model");
    let models = bake(&p, "roles.lead.modelPreferences");
    assert!(models.text.contains("- `claude/opus`: big work"), "the preferences bake as their own document: {}", models.text);
}

#[test]
fn a_command_list_is_read_from_its_role_and_reads_its_command_documents() {
    let p = loom(json!({
        "roles": {
            "lead": {"stack": ["commands"], "commands": ["open", "send"]},
            "worker": {"stack": ["commands"], "commands": ["send"]}
        },
        "commands": {"open": {"description": "How to open"}, "send": {}, "unused": {}},
        "island": [{"position": [0, 0], "commands": ["unused"]}],
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    p.validate().unwrap();
    use loom_contract::SeatLoom;
    let looms = memory_looms(|| None, || None, |_, _| {});
    looms.serve("p", &p).unwrap();
    let ids = |role: &str| looms.list("p", role).unwrap();
    assert_eq!(ids("roles.lead"), ["entry", "roles.lead", "roles.lead.commands", "commands.open", "commands.send"]);
    assert_eq!(ids("roles.worker"), ["roles.worker", "roles.worker.commands", "commands.send"]);
    assert_eq!(looms.read("p", "roles.lead", "commands.unused"), Err("UNKNOWN_ID"), "a list on no role is read by no one");
    let lead = bake(&p, "roles.lead");
    assert_eq!(texts(&lead, "commands"), "- `xhana read roles.lead.commands`", "the role holds the way in to its list");
    let list = bake(&p, "roles.lead.commands");
    assert!(list.text.contains(&format!("## {}\n\n{}\n\n- `xhana read commands.open`: How to open\n- `xhana read commands.send`",
        slot(AutoSlot::Commands).title, slot(AutoSlot::Commands).description)), "{}", list.text);
    assert_eq!(bake(&p, "commands.open").read.as_deref(), Some("xhana read commands.open"));
    assert_eq!(bake(&p, "commands.unused").read, None);
    assert!(bake(&p, "commands.unused").issues.is_empty(), "a document no list reads still previews");
}

#[test]
fn the_loom_passes_between_the_editor_and_the_host_as_it_is_written() {
    let written = json!({
        "entry": {},
        "roles": {
            "zeta": {"stack": ["modelPreferences"], "modelPreferences": {"z/a": {"text": ""}, "a/z": {"text": "m"}}},
            "alpha": {}
        },
        "skills": {}, "commands": {}, "docs": {}, "scripts": {}
    });
    let sent = serde_json::to_value(serde_json::from_value::<Loom>(written.clone()).unwrap()).unwrap();
    assert_eq!(sent, written, "the same keys, nesting and order: no conversion stands between them");
    assert_eq!(serde_json::to_string(&sent).unwrap(), serde_json::to_string(&written).unwrap(), "in the order the user wrote");
}

/// A loom whose command documents are `docs`, every one read by the lead.
fn shared_loom(docs: &[&str]) -> Loom {
    let held: serde_json::Map<String, Value> = docs.iter().map(|id| (id.to_string(), json!({}))).collect();
    loom(json!({
        "roles": {"lead": {"stack": ["commands"], "commands": docs}},
        "commands": held,
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }))
}

fn command_docs_of(l: &Loom) -> Vec<String> {
    l.commands.keys().cloned().collect()
}

#[test]
fn a_loom_never_saved_opens_as_the_shipped_one_and_a_saved_one_as_saved() {
    let fresh = memory_looms(|| None, || Some(shared_loom(&["open"])), |_, _| {});
    assert_eq!(command_docs_of(&fresh.open("p").unwrap().1), ["open"]);
    let saved = memory_looms(|| Some(shared_loom(&["mine"])), || Some(shared_loom(&["open"])), |_, _| {});
    let (revision, opened) = saved.open("p").unwrap();
    assert_eq!(command_docs_of(&opened), ["mine"]);
    assert_eq!(saved.save("p", revision + 1, &shared_loom(&["mine"])), Err(Refused::Store("STALE")));
}

#[test]
fn a_save_keeps_the_shipped_command_documents_its_last_save_held() {
    let looms = memory_looms(|| Some(shared_loom(&["open", "mine"])), || Some(shared_loom(&["open"])), |_, _| {});
    assert_eq!(looms.fixed_docs(), ["open"]);
    let (revision, _) = looms.open("p").unwrap();
    let refused = looms.save("p", revision, &shared_loom(&["mine"]));
    assert!(matches!(refused, Err(Refused::Invalid(ref e)) if e.code == "FIXED_DOC"), "{refused:?}");
    let (_, served) = looms.save("p", revision, &shared_loom(&["open"])).unwrap();
    assert!(served.is_some(), "a user's own document may go");
    let never = memory_looms(|| None, || Some(shared_loom(&["open"])), |_, _| {});
    let (fresh, _) = never.open("q").unwrap();
    assert!(never.save("q", fresh, &shared_loom(&["mine"])).is_ok(), "a loom never saved holds nothing to keep: an import");
}

#[test]
fn bake_names_the_command_seats_read_a_node_by_only_when_a_role_reads_it() {
    let p = loom(json!({
        "roles": {"lead": {"stack": ["commands", "modelPreferences"], "commands": ["open"], "modelPreferences": {"claude/opus": {"text": ""}}}},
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
    assert_eq!(read("roles.lead.modelPreferences").as_deref(), Some("xhana read roles.lead.modelPreferences"));
    assert_eq!(read("commands.unused"), None, "a command document no list reads");
    assert_eq!(read("docs.loose"), None, "a docs node nothing holds keeps its place and is read by no one");
}

#[test]
fn words_whose_text_moved_past_their_english_bake_from_the_text_until_translated_again() {
    use loom_contract::SeatLoom;
    let project = |text: &str, en: &str| loom(json!({
        "roles": {"lead": {"blocks": [{"body": {"text": text, "en": en}}]}},
        "edges": [{"from": "entry", "to": "roles.lead"}]
    }));
    let looms = memory_looms(|| None, move || Some(project("", "")), |_, _| {});
    let read = |looms: &ServedLooms| looms.read("p", "roles.lead", "roles.lead").unwrap();
    let revision = std::cell::Cell::new(looms.open("p").unwrap().0);
    let save = |looms: &ServedLooms, p: &Loom| {
        let (next, untranslated) = looms.save("p", revision.get(), p).unwrap();
        revision.set(next);
        untranslated.unwrap()
    };

    assert_eq!(save(&looms, &project("안녕", "Hello")), Vec::<String>::new());
    assert!(read(&looms).contains("Hello"));
    // The editor previews unsaved edits as seats will read them.
    let preview = |p: &Loom| looms.preview("p", p, "roles.lead").unwrap().text;
    assert!(preview(&project("안녕하세요", "Hello")).contains("안녕하세요"));
    assert!(preview(&project("안녕하세요", "Hi there")).contains("Hi there"));
    // The text moves on: it bakes in place of the English, and says so, save after save.
    for _ in 0..2 {
        assert_eq!(save(&looms, &project("안녕하세요", "Hello")), ["roles.lead"]);
        assert!(read(&looms).contains("안녕하세요") && !read(&looms).contains("Hello"));
    }
    // Back to the text it was translated from, the English holds again.
    assert_eq!(save(&looms, &project("안녕", "Hello")), Vec::<String>::new());
    // A new English is a new translation of the text it stands with.
    assert_eq!(save(&looms, &project("안녕하세요", "Hello there")), Vec::<String>::new());
    assert!(read(&looms).contains("Hello there"));
}

#[test]
fn read_alone_opens_on_the_first_document_and_lists_what_it_does_not_name() {
    use loom_contract::SeatLoom;
    let opening = |entry: Value| {
        let looms = memory_looms(|| None, move || Some(loom(json!({
            "entry": entry,
            "roles": {"lead": {"description": "Leads.", "stack": ["skills.plan"]}, "aide": {"description": "Aids."}},
            "skills": {"plan": {"description": "Plans."}},
            "edges": [{"from": "entry", "to": "roles.lead"}, {"from": "entry", "to": "roles.aide"}]
        }))), |_, _| {});
        assert_eq!(looms.list("p", "roles.lead").unwrap()[0], "entry");
        let text = looms.opening("p", "roles.lead").unwrap();
        let entry = looms.read("p", "roles.lead", "entry").unwrap();
        assert!(text.starts_with(&entry), "{text}");
        text[entry.len()..].to_owned()
    };
    let more = |paths: &str| format!("\n## {}\n\n{paths}\n", phrases::phrases().more_to_read);
    // An entry that shows the roles it enters names this one; only the role's skill is left to list.
    assert_eq!(opening(json!({"blocks": [{"slot": "roles"}]})), more("skills.plan"));
    // Named only in a slot the entry does not show is not named: the role is listed too.
    assert_eq!(opening(json!({"blocks": [{"slot": "references"}]})), more("roles.lead\nskills.plan"));
}
