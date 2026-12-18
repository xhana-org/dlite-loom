use super::*;
use serde_json::{Value, json};

/// A fixture written with plain words: every user-written field is `{text}`.
fn loom(mut v: Value) -> Value {
    fn wrap(v: &mut Value, key: &str) {
        if let Some(text) = v.get(key).and_then(Value::as_str).map(str::to_owned) {
            v[key] = json!({"text": text});
        }
    }
    let project = if v.get("project").is_some() { &mut v["project"] } else { &mut v };
    for node in project.get_mut("nodes").and_then(Value::as_array_mut).into_iter().flatten() {
        wrap(node, "name");
        wrap(node, "description");
        for block in node.get_mut("blocks").and_then(Value::as_array_mut).into_iter().flatten() {
            wrap(block, "body");
            wrap(block, "description");
        }
    }
    v
}

fn from<T: serde::de::DeserializeOwned>(v: Value) -> serde_json::Result<T> {
    serde_json::from_value(loom(v))
}

#[test]
fn bakes_markdown_and_yaml_from_blocks() {
    let project: Project = from(json!({
        "nodes": [
            {
                "id": "e", "kind": "Entry", "name": "기본 파이프라인", "path": "SKILLs.yaml", "stack": [],
                "blocks": [
                    {"id": "b1", "kind": "text", "heading": "rules", "body": "- 단독 세션이면 하위 스킬을 읽지 않는다."},
                    {"id": "b2", "kind": "auto", "slot": "roles", "heading": "roles", "description": ""},
                    {"id": "b3", "kind": "auto", "slot": "references", "heading": "references", "description": ""},
                    {"id": "b4", "kind": "auto", "slot": "instructions", "heading": "instructions", "description": ""}
                ],
                "docked": ["s"]
            },
            {
                "id": "r", "kind": "Role", "name": "오케스트레이터", "key": "orchestrator", "description": "작업 총괄", "path": "role/RoleOrchestrator.md", "stack": [],
                "blocks": [
                    {"id": "b1", "kind": "text", "heading": "역할", "body": "요청을 수행한다."},
                    {"id": "b2", "kind": "auto", "slot": "references", "heading": "사용 가능한 스킬", "description": "필요한 스킬을 사용한다."},
                    {"id": "b3", "kind": "auto", "slot": "models", "heading": "모델 규칙", "description": ""}
                ]
            },
            {
                "id": "s", "kind": "Skill", "name": "작업 위임", "description": "위임 절차", "path": "skills/delegate.md", "stack": []
            }
        ],
        "edges": [
            {"id": "1", "from": "e", "to": "r"}
        ],
        "scripts": []
    })).unwrap();

    let entry = bake(&project, "e");
    assert!(entry.issues.is_empty());
    // Headings are keys; the document shows the locale's words for them.
    let word = |key: &str| locale().headings[key].clone();
    assert!(entry.text.contains(&format!("{}:\n  - 단독 세션이면 하위 스킬을 읽지 않는다.", word("rules"))));
    assert!(entry.text.contains(&format!("{}:\n  \"orchestrator\":", word("roles"))));
    assert!(entry.text.contains(&format!("{}:\n  - name: \"작업 위임\"", word("references"))));
    assert!(entry.text.contains(&format!("{}:", word("instructions"))));
    assert!(entry.text.contains(&phrases::phrases().entry_rule), "the entry rule comes from instruction-phrases.json");
    let roles_lead = &locale().slot_descriptions["roles"];
    assert!(entry.text.contains(&format!("# {roles_lead}\n{}:", word("roles"))), "an empty description falls back to the slot's");
    assert_eq!(entry.slots["roles"].len(), 1);
    assert_eq!(entry.slots["references"].len(), 1);

    let role = bake(&project, "r");
    assert!(role.issues.is_empty());
    assert!(role.text.starts_with("# 오케스트레이터\n\n## 역할\n\n요청을 수행한다."));
    assert!(!role.text.contains("## 사용 가능한 스킬"));
    assert!(!role.text.contains("## 모델 규칙"));
}

#[test]
fn graph_rules_answer_the_shared_cases() {
    let cases: Value = serde_json::from_str(include_str!("../graph-cases.json")).unwrap();
    let p: Project = from(cases["project"].clone()).unwrap();
    let rules = graph_rules();
    for c in cases["dock"].as_array().unwrap() {
        let got = rules.can_dock(&p, c["kind"].as_str().unwrap(), c["host"].as_str().unwrap(), c["moving"].as_str());
        assert_eq!(got, c["expect"].as_bool().unwrap(), "dock {c}");
    }
    for c in cases["connect"].as_array().unwrap() {
        let got = rules.can_connect(&p, c["from"].as_str().unwrap(), c["to"].as_str().unwrap(), c["except"].as_str());
        assert_eq!(got, c["expect"].as_bool().unwrap(), "connect {c}");
    }
}

fn shared_case_document() -> Value {
    let cases: Value = serde_json::from_str(include_str!("../graph-cases.json")).unwrap();
    let positions: serde_json::Map<String, Value> = cases["project"]["nodes"].as_array().unwrap().iter()
        .map(|n| (n["id"].as_str().unwrap().to_owned(), json!({"x":0,"y":0}))).collect();
    json!({"project": cases["project"], "positions": positions, "serial": 9})
}

#[test]
fn saved_graphs_follow_the_same_rules() {
    let valid: Document = from(shared_case_document()).unwrap();
    valid.validate().unwrap();
    let mut data = shared_case_document();
    data["project"]["nodes"][2]["docked"] = json!(["m", "m2"]);
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"id":"4","from":"worker","to":"lead"}));
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"][1]["targetPort"] = json!(12);
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"id":"4","from":"lead","to":"m2"}));
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"), "a model node takes no edge: it belongs to the role it stacks on");
}

#[test]
fn publish_entries_isolates_skills_per_host_and_omits_project_file() {
    let doc: Document = from(json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "name": "기본", "path": "SKILLs.yaml", "stack": []},
                {"id": "r1", "kind": "Role", "name": "오케스트레이터", "key": "orchestrator", "path": "role/RoleOrchestrator.md", "stack": [], "docked": ["s1"]},
                {"id": "r2", "kind": "Role", "name": "워커", "key": "worker", "path": "role/RoleWorker.md", "stack": [], "docked": ["s2"]},
                {"id": "s1", "kind": "Skill", "name": "위임", "path": "skills/delegate.md", "stack": []},
                {"id": "s2", "kind": "Skill", "name": "보고", "path": "skills/report.yaml", "stack": []}
            ],
            "edges": [
                {"id": "1", "from": "e", "to": "r1"},
                {"id": "2", "from": "e", "to": "r2"}
            ],
            "scripts": []
        },
        "positions": {
            "e": {"x": 0, "y": 0}, "r1": {"x": 0, "y": 0}, "r2": {"x": 0, "y": 0},
            "s1": {"x": 0, "y": 0}, "s2": {"x": 0, "y": 0}
        },
        "serial": 10
    })).unwrap();

    let files = publish_entries(&doc).unwrap();
    let paths: Vec<String> = files.iter().map(|f| f.relative.display().to_string().replace('\\', "/")).collect();
    assert!(paths.contains(&"orchestrator-skills/delegate.md".to_owned()));
    assert!(paths.contains(&"worker-skills/report.yaml".to_owned()));
    assert!(!paths.iter().any(|p| p.ends_with(".loom")));
    assert_eq!(paths.iter().filter(|p| p.ends_with(".json")).collect::<Vec<_>>(), ["xhana.json"]);
    let r1 = String::from_utf8(files.iter().find(|f| f.relative.ends_with("RoleOrchestrator.md")).unwrap().bytes.clone()).unwrap();
    assert!(r1.contains("orchestrator-skills/delegate.md"));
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
    assert!(default_blocks("Entry").iter().any(|b| matches!(b, Block::Auto { slot: AutoSlot::Roles, .. })));
    assert!(default_blocks("Role").iter().any(|b| matches!(b, Block::Auto { slot: AutoSlot::Models, .. })));
    assert!(default_blocks("Skill").iter().any(|b| matches!(b, Block::Auto { slot: AutoSlot::Instructions, .. })));
    let raw: serde_json::Value = serde_json::from_str(include_str!("../block-templates.json")).unwrap();
    for key in raw["layouts"].as_object().unwrap().values().flat_map(|l| l.as_array().unwrap()).map(|b| b["heading"].as_str().unwrap()) {
        assert!(seed::is_heading_key(key), "layout heading {key:?} is not a declared key");
    }
    for (lang, locale) in locales() {
        let words = &locale.headings;
        for key in &templates().headings {
            assert!(words.contains_key(key), "heading key {key:?} has no words in {lang}");
        }
        for slot in [AutoSlot::Roles, AutoSlot::References, AutoSlot::Communication, AutoSlot::Models, AutoSlot::Instructions] {
            assert!(words.contains_key(slot.as_str()), "slot {slot:?} has no heading in {lang}");
            assert!(locale.slot_descriptions.contains_key(slot.as_str()), "slot {slot:?} has no lead-in in {lang}");
        }
    }
    let Block::Text { heading, .. } = &default_blocks("Role")[0] else { panic!() };
    assert_eq!(heading, "role", "templates carry heading keys, not words");
}

#[test]
fn app_made_headings_must_be_keys_while_custom_headings_hold_words() {
    let doc = |heading: &str, custom: bool| -> Document {
        from(json!({
            "project": {
                "nodes": [{"id": "n", "kind": "Role", "name": "n", "path": "n.md", "stack": [],
                    "blocks": [{"id": "b1", "kind": "text", "heading": heading, "body": "", "custom": custom}]}],
                "edges": [], "scripts": []
            },
            "positions": {"n": {"x": 0, "y": 0}},
            "serial": 0
        })).unwrap()
    };
    assert!(doc("rules", false).validate().is_ok());
    assert!(doc("", false).validate().is_ok());
    assert_eq!(doc("Release notes", false).check().err(), Some("FORMAT"), "words in an app-made heading break the schema");
    assert!(doc("Release notes", true).validate().is_ok());
}

#[test]
fn communication_carries_the_senders_own_language_and_format() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "lead", "kind": "Role", "name": "Lead", "key": "lead", "path": "lead.md", "stack": [
                {"id": "l", "kind": "MessageLang", "value": "Korean"}
            ]},
            {"id": "worker", "kind": "Role", "name": "Worker", "path": "worker.md", "stack": [
                {"id": "t", "kind": "Thinking", "value": "English"},
                {"id": "w", "kind": "MessageLang", "value": "Japanese"},
                {"id": "r", "kind": "MessageFormat", "value": "md"}
            ]},
            {"id": "other", "kind": "Role", "name": "Other", "path": "o.md", "stack": []}
        ],
        "edges": [
            {"id": "1", "from": "lead", "to": "worker"},
            {"id": "2", "from": "lead", "to": "other"}
        ],
        "scripts": [],
        "messageDirectory": "messages"
    })).unwrap();
    let texts = |out: &Output, slot: &str| out.slots[slot].iter().map(|i| i.text.clone()).collect::<Vec<_>>().join("\n");

    let worker = bake(&project, "worker");
    let talk = texts(&worker, "communication");
    let files = std::path::Path::new("messages").join("*.md").display().to_string();
    assert!(talk.contains(&format!("- Lead (lead)\n  - lang: Japanese\n  - format: `{files}`")), "{talk}");
    assert!(!talk.contains("Korean"), "a peer's language is not the writer's: {talk}");
    let rules = texts(&worker, "instructions");
    assert!(rules.contains("- Think in English."), "{rules}");
    assert!(!rules.contains("Japanese") && !rules.contains("messages"), "languages and formats live in communication only: {rules}");

    // One language for every peer; a node without one writes no language line.
    let talk = texts(&bake(&project, "lead"), "communication");
    assert!(talk.contains("- Worker\n  - lang: Korean") && talk.contains("- Other\n  - lang: Korean"), "{talk}");
    let talk = texts(&bake(&project, "other"), "communication");
    assert!(talk.contains("- Lead (lead)\n  - format:") && !talk.contains("lang:"), "{talk}");
}

#[test]
fn docked_docs_pass_their_project_path_to_the_host_and_write_nothing() {
    let doc: Document = from(json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "name": "기본", "path": "SKILLs.yaml", "stack": []},
                {"id": "r", "kind": "Role", "name": "워커", "key": "worker", "path": "role/RoleWorker.md", "stack": [], "docked": ["s", "d"]},
                {"id": "s", "kind": "Skill", "name": "보고", "path": "skills/report.md", "stack": [], "docked": ["d"]},
                {"id": "d", "kind": "Docs", "name": "아키텍처", "description": "구조를 바꿀 때 읽는다", "path": "docs\\architecture.md", "stack": []}
            ],
            "edges": [{"id": "1", "from": "e", "to": "r"}],
            "scripts": []
        },
        "positions": {"e": {"x": 0, "y": 0}, "r": {"x": 0, "y": 0}, "s": {"x": 0, "y": 0}, "d": {"x": 0, "y": 0}},
        "serial": 1
    })).unwrap();
    doc.validate().unwrap();
    for host in ["r", "s"] {
        let out = bake(&doc.project, host);
        assert!(out.issues.is_empty(), "{host}");
        let refs: Vec<_> = out.slots["references"].iter().map(|i| i.text.clone()).collect();
        assert!(refs.iter().any(|t| t.contains("아키텍처") && t.contains("docs/architecture.md")), "{host}: {refs:?}");
    }
    let files = publish_entries(&doc).unwrap();
    assert!(!files.iter().any(|f| f.relative.ends_with("architecture.md")), "a docs node has no file of its own");

    for path in ["", "/abs/a.md", "../out.md", "docs/../../x.md"] {
        let mut data = serde_json::to_value(&doc).unwrap();
        data["project"]["nodes"][3]["path"] = json!(path);
        let doc: Document = from(data).unwrap();
        assert_eq!(bake(&doc.project, "r").issues.first().map(|i| i.code), Some("DOCS_PATH"), "{path:?}");
    }
}

#[test]
fn schema_errors_name_where_they_are() {
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"id":"4","from":"worker","to":"lead"}));
    let err = from::<Document>(data).unwrap().validate().unwrap_err();
    assert_eq!((err.code, err.at.as_str()), ("REFERENCE", "Worker → Lead"));
    let mut data = shared_case_document();
    data["project"]["nodes"][2]["docked"] = json!(["m", "m2"]);
    let err = from::<Document>(data).unwrap().validate().unwrap_err();
    assert_eq!((err.code, err.at.as_str()), ("REFERENCE", "Worker · Model 2"));
}

#[test]
fn the_wiring_lists_each_roles_peers_and_their_turnarounds() {
    let doc = |edges: serde_json::Value, worker_turns: serde_json::Value| -> Document {
        let mut worker = json!({"id": "w", "kind": "Role", "name": "모델링", "key": "modeling", "path": "w.md", "stack": [], "docked": ["m"]});
        if !worker_turns.is_null() {
            worker["peerRoundTrips"] = worker_turns;
        }
        from(json!({
            "project": {
                "nodes": [
                    {"id": "e", "kind": "Entry", "name": "기본", "path": "SKILLs.yaml", "stack": []},
                    {"id": "o", "kind": "Role", "name": "오케스트레이터", "key": "orchestrator", "path": "o.md", "stack": []},
                    worker,
                    {"id": "v", "kind": "Role", "name": "영상편집", "key": "editing", "path": "v.md", "stack": []},
                    {"id": "s", "kind": "Skill", "name": "공용", "path": "s.md", "stack": []},
                    {"id": "m", "kind": "Model", "name": "", "path": "", "stack": [],
                     "models": [{"key": "claude/opus/high", "when": {"text": "모델링", "en": "modeling"}}, {"key": "codex/sol"}]}
                ],
                "edges": edges,
                "scripts": []
            },
            "positions": {"e": {"x": 0, "y": 0}, "o": {"x": 0, "y": 0}, "w": {"x": 0, "y": 0}, "v": {"x": 0, "y": 0}, "s": {"x": 0, "y": 0}},
            "serial": 20
        })).unwrap()
    };
    let edges = json!([
        {"id": "1", "from": "e", "to": "o"},
        {"id": "2", "from": "o", "to": "w"},
        {"id": "3", "from": "w", "to": "v", "roundTrips": 8}
    ]);
    let data = doc(edges.clone(), json!(3));
    data.validate().unwrap();
    let files = publish_entries(&data).unwrap();
    let wiring = files.iter().find(|f| f.relative == std::path::Path::new("xhana.json")).unwrap();
    let wiring: serde_json::Value = serde_json::from_slice(&wiring.bytes).unwrap();
    // An edge joins both roles, whichever way it points; a role always reaches its own kind.
    assert_eq!(wiring, json!({"peers": {
        "orchestrator": {"orchestrator": 5, "modeling": 5},
        "modeling": {"modeling": 3, "orchestrator": 5, "editing": 8},
        "editing": {"editing": 5, "modeling": 8}
    }, "notify": [], "models": {
        // The models checked for a role, with the memo as the user wrote it: the user picks from them.
        "modeling": [{"key": "claude/opus/high", "when": "모델링"}, {"key": "codex/sol"}]
    }}));

    // A role that notifies when a turn ends is listed under `notify`; no other kind may say so.
    let mut data = serde_json::to_value(doc(edges.clone(), serde_json::Value::Null)).unwrap();
    data["project"]["nodes"][2]["notifyDone"] = json!(true);
    let notifying: Document = from(data.clone()).unwrap();
    let files = publish_entries(&notifying).unwrap();
    let wiring = files.iter().find(|f| f.relative == std::path::Path::new("xhana.json")).unwrap();
    let wiring: serde_json::Value = serde_json::from_slice(&wiring.bytes).unwrap();
    assert_eq!(wiring["notify"], json!(["modeling"]));
    data["project"]["nodes"][4]["notifyDone"] = json!(true);
    assert_eq!(from::<Document>(data).unwrap().check(), Err("FORMAT"));

    // Turnarounds are 1 to 100, and only between roles.
    for turns in [json!(0), json!(101)] {
        assert_eq!(doc(edges.clone(), turns).check(), Err("FORMAT"));
    }
    let mut on_entry_edge = edges.clone();
    on_entry_edge[0]["roundTrips"] = json!(5);
    assert_eq!(doc(on_entry_edge, serde_json::Value::Null).check(), Err("FORMAT"));
}

#[test]
fn the_text_is_the_truth_and_english_is_what_bakes() {
    let doc = |name: Value| -> Document {
        serde_json::from_value(json!({"project": {"nodes": [{"id": "r", "kind": "Role", "path": "r.md", "name": name}]}, "serial": 0}))
            .unwrap()
    };
    let plain = doc(json!({"text": "Lead"}));
    plain.validate().unwrap();
    assert_eq!(bake(&plain.project, "r").issues.len(), 0);
    assert_eq!(plain.project.nodes[0].role_key(), "Lead", "text with no English bakes as it is");
    let korean = doc(json!({"text": "리드", "en": "Lead"}));
    korean.validate().unwrap();
    assert_eq!((korean.project.nodes[0].role_key(), korean.project.nodes[0].label().as_str()), ("Lead", "리드"));
    for shape in [json!({"en": "Lead"}), json!({"text": "리드", "ko": "리드"})] {
        let file = json!({"project": {"nodes": [{"id": "r", "kind": "Role", "path": "r.md", "name": shape}]}, "serial": 0});
        assert!(serde_json::from_value::<Document>(file).is_err(), "text is always there, and the keys are text and en only");
    }
    // An English translation needs a text to translate.
    assert_eq!(doc(json!({"text": " ", "en": "Lead"})).validate(), Err(Invalid { code: "FORMAT", at: "r · name".into() }));
    // A text with no English bakes and publishes as it is, whatever language it is in.
    let korean_only = doc(json!({"text": "리드", "en": " "}));
    assert_eq!(korean_only.project.nodes[0].role_key(), "리드", "an empty translation is no translation");
    assert!(bake(&korean_only.project, "r").issues.is_empty());
    assert!(publish_entries(&korean_only).is_ok());
}

#[test]
fn a_file_writes_definitions_edges_and_nodes_and_reads_every_field_back() {
    // Every field a node has, so a field the file drops or misreads fails here.
    let doc: Document = serde_json::from_value(json!({
        "project": {
            "messageDirectory": "msgs",
            "nodes": [
                {"id": "entry", "kind": "Entry", "name": {"text": "시작", "en": "Start"}, "path": "SKILLs.yaml",
                 "stack": [], "docked": ["s"]},
                {"id": "lead", "kind": "Role", "name": {"text": "리드", "en": "Lead"}, "key": "lead",
                 "description": {"text": "이끈다", "en": "Leads"}, "path": "lead.md",
                 "blocks": [
                     {"kind": "text", "id": "b1", "heading": "Mine", "body": {"text": "본문", "en": "Body"}, "note": "memo", "custom": true},
                     {"kind": "auto", "id": "b2", "slot": "roles", "heading": "roles", "description": {"text": "역할"}}
                 ],
                 "stack": [
                     {"id": "i1", "kind": "MessageLang", "value": "Korean"},
                     {"id": "i2", "kind": "Script", "value": "sc", "action": "a1"}
                 ],
                 "docked": ["s", "m"], "peerRoundTrips": 3, "notifyDone": true},
                {"id": "worker", "kind": "Role", "name": {"text": "워커"}, "path": "worker.md", "stack": [], "docked": ["s"]},
                {"id": "s", "kind": "SharedSkill", "name": {"text": "공유"}, "path": "s.md", "stack": []},
                {"id": "m", "kind": "Model", "name": {"text": ""}, "path": "", "stack": [],
                 "models": [{"key": "claude/opus/high", "when": {"text": "어려울 때", "en": "when hard"}}, {"key": "codex/sol"}]}
            ],
            "edges": [{"id": "e1", "from": "lead", "to": "worker", "roundTrips": 3, "sourcePort": 1, "targetPort": 2}],
            "scripts": [{"id": "sc", "path": "run.sh", "reference": false, "body": "echo",
                         "actions": [{"id": "a1", "name": "Run", "command": "go", "notes": "n", "flags": "-x", "args": "a"}]}]
        },
        "positions": {"entry": {"x": 160.0, "y": 0.0}, "lead": {"x": 0.5, "y": 184.0}, "s": {"x": 9.0, "y": 9.0}},
        "serial": 9
    }))
    .unwrap();
    doc.validate().unwrap();
    let file = serde_json::to_value(doc.file()).unwrap();
    let keys: Vec<&str> = file.as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(keys, ["serial", "messageDirectory", "definitions", "edges", "nodes", "scripts"]);
    assert_eq!(file["definitions"][1], json!({"id": "lead", "kind": "Role", "name": {"text": "리드", "en": "Lead"}, "x": 0.5, "y": 184.0}));
    assert_eq!(file["definitions"][3], json!({"id": "s", "kind": "SharedSkill", "name": {"text": "공유"}}), "a stacked node sits on its host");
    assert_eq!(file["definitions"][4], json!({"id": "m", "kind": "Model"}));
    assert_eq!(
        file["edges"]["stacked"],
        json!([{"node": "s", "host": "entry"}, {"node": "s", "host": "lead"}, {"node": "m", "host": "lead"}, {"node": "s", "host": "worker"}]),
        "a line for each host a node is stacked on"
    );
    assert_eq!(file["nodes"]["worker"], json!({"path": "worker.md"}), "an empty field is left out");
    assert_eq!(file["nodes"]["m"], json!({"models": [{"key": "claude/opus/high", "when": {"text": "어려울 때", "en": "when hard"}}, {"key": "codex/sol"}]}));
    let back = serde_json::from_value::<LoomFile>(file.clone()).unwrap().into_document().unwrap();
    assert_eq!(serde_json::to_value(back.file()).unwrap(), file);
    let mut sent = serde_json::to_value(&doc).unwrap();
    sent["positions"].as_object_mut().unwrap().remove("s");
    assert_eq!(serde_json::to_value(&back).unwrap(), sent, "every field comes back, less the stacked node's place");

    let broken = |edit: fn(&mut Value)| {
        let mut f = file.clone();
        edit(&mut f);
        serde_json::from_value::<LoomFile>(f)
            .map_err(|_| "SCHEMA")
            .and_then(|f| f.into_document().map_err(|e| e.code))
            .and_then(|d| d.validate().map_err(|e| e.code))
            .err()
    };
    assert_eq!(broken(|f| f["nodes"]["ghost"] = json!({"key": "x"})), Some("REFERENCE"), "content for a node no definition names");
    assert_eq!(broken(|f| f["edges"]["stacked"][0]["host"] = json!("ghost")), Some("REFERENCE"));
    assert_eq!(broken(|f| f["nodes"]["lead"]["docked"] = json!(["s"])), Some("FORMAT"), "stacking is written in edges, never in a node");
    assert_eq!(broken(|f| f["nodes"]["lead"]["kind"] = json!("Ghost")), Some("FORMAT"), "the definition says what a node is");
    assert_eq!(broken(|f| f["nodes"]["lead"]["colour"] = json!("red")), Some("FORMAT"), "a field no node has");
    assert_eq!(broken(|f| f["definitions"][3]["x"] = json!(1)), Some("FORMAT"), "a place half written");
    assert_eq!(broken(|f| { f["definitions"][3]["x"] = json!(1); f["definitions"][3]["y"] = json!(1) }), Some("FORMAT"), "a stacked node has no place");
    assert_eq!(broken(|f| f["layout"] = json!({})), Some("SCHEMA"));
    assert_eq!(broken(|f| f["nodes"]["entry"]["path"] = json!("start.yaml")), Some("FORMAT"), "the entry is published under one name");
    assert_eq!(broken(|f| f["nodes"]["lead"]["models"] = json!([{"key": "claude/opus"}])), Some("FORMAT"), "only a model node lists models");
    assert_eq!(broken(|f| f["nodes"]["m"]["models"][1]["key"] = json!("claude/opus/high")), Some("FORMAT"), "a key once");
    assert_eq!(broken(|f| f["nodes"]["m"]["models"][1]["key"] = json!("opus")), Some("FORMAT"), "a key names its agent");
    assert_eq!(broken(|f| f["nodes"]["m"]["models"][0]["when"] = json!({"text": "", "en": "x"})), Some("FORMAT"), "a memo's text is its truth");
}

#[test]
fn a_role_document_lists_the_models_of_every_role_it_can_open() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "lead", "kind": "Role", "name": "Lead", "key": "lead", "path": "lead.md", "docked": ["lm"],
             "blocks": [{"id": "m", "kind": "auto", "slot": "models", "heading": "models"}]},
            {"id": "worker", "kind": "Role", "name": "Worker", "key": "worker", "path": "worker.md", "docked": ["wm"],
             "blocks": [{"id": "m", "kind": "auto", "slot": "models", "heading": "models"}]},
            {"id": "alone", "kind": "Role", "name": "Alone", "key": "alone", "path": "alone.md",
             "blocks": [{"id": "m", "kind": "auto", "slot": "models", "heading": "models"}]},
            {"id": "lm", "kind": "Model", "models": [{"key": "claude/opus", "when": {"text": "큰 작업", "en": "big work"}}]},
            {"id": "wm", "kind": "Model", "models": [{"key": "codex/sol/high"}]}
        ],
        "edges": [{"id": "1", "from": "worker", "to": "lead"}]
    })).unwrap();
    let listed = |id: &str| {
        let out = bake(&project, id);
        out.slots.get("models").into_iter().flatten().map(|i| i.text.clone()).collect::<Vec<_>>().join("\n")
    };
    // Which way the edge points does not matter: both roles can open each other, and each can open itself.
    for id in ["lead", "worker"] {
        let models = listed(id);
        assert!(models.contains("`claude/opus`: big work") && models.contains("`codex/sol/high`"), "{id}: {models}");
    }
    assert_eq!(listed("alone"), "", "a role wired to no one opens only itself, and it has no models");
}

#[test]
fn a_new_chat_offers_the_roles_joined_to_the_entry_with_their_checked_models() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "1", "kind": "Role", "name": "Orchestrator", "key": "orchestrator", "docked": ["2", "5"]},
            {"id": "2", "kind": "Model", "models": [
                {"key": "claude/claude-opus-5-5/high", "when": {"text": "주력", "en": "main"}},
                {"key": "codex/gpt-6.2-sol"}
            ]},
            {"id": "3", "kind": "Role", "name": {"text": "검토", "en": "reviewer"}, "key": " "},
            {"id": "4", "kind": "Role", "name": "Again", "key": "orchestrator"},
            {"id": "5", "kind": "Skill", "name": "s"},
            {"id": "7", "kind": "Entry", "name": "Entry"},
            {"id": "8", "kind": "Role", "name": "Unlinked", "key": "unlinked"}
        ],
        "edges": [{"id": "a", "from": "7", "to": "1"}, {"id": "b", "from": "3", "to": "7"}, {"id": "c", "from": "7", "to": "4"}, {"id": "d", "from": "1", "to": "8"}]
    }))
    .unwrap();
    let roles = chat_roles(&project);
    let named: Vec<(&str, &str)> = roles.iter().map(|r| (r.key.as_str(), r.name.as_str())).collect();
    assert_eq!(named, [("orchestrator", "Orchestrator"), ("reviewer", "검토")], "the key the wiring uses, the name the user wrote");
    assert_eq!(
        serde_json::to_value(&roles[0].models).unwrap(),
        json!([{"key": "claude/claude-opus-5-5/high", "when": "주력"}, {"key": "codex/gpt-6.2-sol"}]),
        "the memo as the user wrote it, for the user to read"
    );
    assert!(roles[1].models.is_empty());
}

#[test]
fn each_kind_names_its_path_in_the_form_the_rules_give() {
    let doc = |kind: &str, path: &str| -> Document {
        serde_json::from_value(json!({"project": {"nodes": [{"id": "n", "kind": kind, "path": path, "name": {"text": "n"}}]}, "serial": 0}))
            .unwrap()
    };
    for (kind, path, fits) in [
        ("Entry", loom_contract::ENTRY_FILE, true),
        ("Entry", "entry.yaml", false),
        ("Role", "r.md", true),
        ("Role", "", false),
        ("Docs", "docs/guide.md", true),
        ("Model", "", true),
        ("Model", "m.md", false),
        ("Script", "run.sh", false),
        ("Agent", "a.md", false),
    ] {
        assert_eq!(doc(kind, path).check().is_ok(), fits, "{kind} at {path:?}");
    }
}
