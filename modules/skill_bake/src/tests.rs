use super::*;
use std::sync::{Arc, Mutex};
use serde_json::{Value, json};

/// The title and lead-in slot `slot` shows when its block has none of its own.
fn slot(slot: AutoSlot) -> &'static seed::SlotWords {
    seed::slot_words(slot).unwrap()
}

/// A fixture written with plain words: every user-written field is `{text}`.
fn loom(mut v: Value) -> Value {
    fn wrap(v: &mut Value, key: &str) {
        if let Some(text) = v.get(key).and_then(Value::as_str).map(str::to_owned) {
            v[key] = json!({"text": text});
        }
    }
    let project = if v.get("project").is_some() { &mut v["project"] } else { &mut v };
    for node in project.get_mut("nodes").and_then(Value::as_array_mut).into_iter().flatten() {
        wrap(node, "description");
        for block in node.get_mut("blocks").and_then(Value::as_array_mut).into_iter().flatten() {
            wrap(block, "title");
            wrap(block, "body");
            wrap(block, "description");
        }
    }
    v
}

fn from<T: serde::de::DeserializeOwned>(v: Value) -> serde_json::Result<T> {
    serde_json::from_value(loom(v))
}

/// Looms kept in memory: `saved()` is every key's last save, `shipped()` the shipped loom.
fn memory_looms(
    saved: impl Fn() -> Option<Document> + Send + Sync + 'static,
    shipped: impl Fn() -> Option<Document> + Send + Sync + 'static,
    changed: impl Fn(&str, &[String]) + Send + Sync + 'static,
) -> crate::ServedLooms<&'static str> {
    crate::ServedLooms::new(
        crate::LoomFiles {
            read: Box::new(move |_: &str| Ok(saved())),
            write: Box::new(|_: &str, _: &Document| Ok(())),
            decode: Box::new(move |_: &str| shipped().ok_or("DECODE")),
        },
        changed,
    )
}

#[test]
fn bakes_markdown_from_blocks() {
    let project: Project = from(json!({
        "nodes": [
            {
                "id": "e", "kind": "Entry", "stack": [],
                "blocks": [
                    {"title": "Rules", "body": "- 단독 세션이면 하위 스킬을 읽지 않는다."},
                    {"slot": "roles", "description": ""},
                    {"slot": "references"},
                    {"slot": "instructions"}
                ],
                "docked": ["s"]
            },
            {
                "id": "r", "kind": "Role", "description": "작업 총괄", "stack": [],
                "blocks": [
                    {"title": "역할", "body": "요청을 수행한다."},
                    {"slot": "references", "title": "사용 가능한 스킬", "description": "필요한 스킬을 사용한다."},
                    {"slot": "models", "title": "모델 규칙"}
                ]
            },
            {
                "id": "s", "kind": "Skill", "description": "위임 절차", "stack": []
            }
        ],
        "edges": [
            {"from": "e", "to": "r"}
        ],
        "scripts": []
    })).unwrap();

    let entry = bake(&project, "e");
    assert!(entry.issues.is_empty());
    // A text block's title is words like its body; an auto block with none shows its slot's own.
    assert!(entry.text.starts_with("# e\n\n## Rules\n\n- 단독 세션이면 하위 스킬을 읽지 않는다."));
    let references = slot(AutoSlot::References);
    assert!(entry.text.contains(&format!("## {}\n\n{}\n\n- `xhana read s`: 위임 절차", references.title, references.description)));
    assert!(entry.text.contains(&format!("## {}", slot(AutoSlot::Instructions).title)));
    assert!(entry.text.contains(&phrases::phrases().entry_rule), "the entry rule comes from instruction-phrases.json");
    let roles = slot(AutoSlot::Roles);
    assert!(entry.text.contains(&format!("## {}\n\n{}\n\n- r: 작업 총괄", roles.title, roles.description)), "an empty description falls back to the slot's");
    assert_eq!(entry.slots["roles"].len(), 1);
    assert_eq!(entry.slots["references"].len(), 1);

    let role = bake(&project, "r");
    assert!(role.issues.is_empty());
    assert!(role.text.starts_with("# r\n\n## 역할\n\n요청을 수행한다."));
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
        let except = c["except"].as_array().map(|e| (e[0].as_str().unwrap(), e[1].as_str().unwrap()));
        let got = rules.can_connect(&p, c["from"].as_str().unwrap(), c["to"].as_str().unwrap(), except);
        assert_eq!(got, c["expect"].as_bool().unwrap(), "connect {c}");
    }
    for c in cases["ids"].as_array().unwrap() {
        assert_eq!(crate::model::is_node_id(c["id"].as_str().unwrap()), c["expect"].as_bool().unwrap(), "id {c}");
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
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"from":"worker","to":"lead"}));
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"][1]["targetPort"] = json!(12);
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"from":"lead","to":"m2"}));
    assert_eq!(from::<Document>(data).unwrap().check(), Err("REFERENCE"), "a model node takes no edge: it belongs to the role it stacks on");
}

#[test]
fn a_document_enters_the_next_by_the_command_that_reads_it() {
    let doc: Document = from(json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "stack": []},
                {"id": "r1", "kind": "Role", "stack": [], "docked": ["delegate"]},
                {"id": "r2", "kind": "Role", "stack": [], "docked": ["report"]},
                {"id": "delegate", "kind": "Skill", "stack": []},
                {"id": "report", "kind": "Skill", "stack": []}
            ],
            "edges": [
                {"from": "e", "to": "r1"},
                {"from": "e", "to": "r2"}
            ],
            "scripts": []
        },
        "positions": {
            "e": {"x": 0, "y": 0}, "r1": {"x": 0, "y": 0}, "r2": {"x": 0, "y": 0},
            "delegate": {"x": 0, "y": 0}, "report": {"x": 0, "y": 0}
        },
        "serial": 10
    })).unwrap();

    let r1 = bake(&doc.project, "r1").text;
    assert!(r1.contains("`xhana read delegate`"), "a document is entered by the command that reads it: {r1}");
    let role_ref = bake(&doc.project, "e").slots["roles"].iter().map(|i| i.text.clone()).collect::<Vec<_>>().join("\n");
    assert_eq!(role_ref, "- r1\n- r2", "a role is named by its id, its document read only by its seats");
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
    assert!(default_blocks("Entry").iter().any(|b| matches!(b, Block::Auto(a) if a.slot == AutoSlot::References)));
    assert!(default_blocks("Role").iter().any(|b| matches!(b, Block::Auto(a) if a.slot == AutoSlot::Models)));
    assert!(default_blocks("Skill").iter().any(|b| matches!(b, Block::Auto(a) if a.slot == AutoSlot::Instructions)));
    for s in [AutoSlot::Roles, AutoSlot::References, AutoSlot::Commands, AutoSlot::Scripts, AutoSlot::Communication, AutoSlot::Models, AutoSlot::Instructions] {
        let words = seed::slot_words(s);
        assert!(words.is_some_and(|w| !w.title.trim().is_empty() && !w.description.trim().is_empty()), "slot {s:?} has its own title and lead-in");
    }
    let Block::Text(text) = &default_blocks("Role")[0] else { panic!() };
    assert_eq!(text.title.text, "Role", "a new node's blocks start titled in the words documents bake in");
}

#[test]
fn a_block_title_is_words_like_its_body() {
    let doc = |block: Value| -> serde_json::Result<Document> {
        serde_json::from_value(json!({
            "project": {"nodes": [{"id": "n", "kind": "Role", "stack": [], "blocks": [block]}], "edges": [], "scripts": []},
            "positions": {"n": {"x": 0, "y": 0}},
            "serial": 0
        }))
    };
    assert!(doc(json!({"title": {"text": "검토 기준", "en": "Review"}, "body": {"text": "짧게"}})).unwrap().validate().is_ok());
    assert!(doc(json!({"body": {"text": "제목 없는 본문"}})).unwrap().validate().is_ok());
    assert_eq!(
        doc(json!({"title": {"text": " ", "en": "Review"}})).unwrap().validate(),
        Err(Invalid { code: "FORMAT", at: "n · block 1 · title".into() }),
        "a title's English needs its text, as a body's does"
    );
    assert!(doc(json!({"heading": "rules"})).is_err(), "no heading keys: a title is words");
    assert!(doc(json!({"title": "Rules"})).is_err(), "a title is {{text, en}}");
}

#[test]
fn communication_carries_the_senders_own_language_and_format() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "lead", "kind": "Role", "stack": [
                {"kind": "MessageLang", "value": "Korean"}
            ]},
            {"id": "worker", "kind": "Role", "stack": [
                {"kind": "Thinking", "value": "English"},
                {"kind": "MessageLang", "value": "Japanese"},
                {"kind": "MessageFormat", "value": "md"}
            ]},
            {"id": "other", "kind": "Role", "stack": []}
        ],
        "edges": [
            {"from": "lead", "to": "worker"},
            {"from": "lead", "to": "other"}
        ],
        "scripts": [],
        "messageDirectory": "messages"
    })).unwrap();
    let texts = |out: &Output, slot: &str| out.slots[slot].iter().map(|i| i.text.clone()).collect::<Vec<_>>().join("\n");

    let worker = bake(&project, "worker");
    let talk = texts(&worker, "communication");
    let files = std::path::Path::new("messages").join("*.md").display().to_string();
    assert!(talk.contains(&format!("- lead\n  - lang: Japanese\n  - format: `{files}`")), "{talk}");
    assert!(!talk.contains("Korean"), "a peer's language is not the writer's: {talk}");
    let rules = texts(&worker, "instructions");
    assert!(rules.contains("- Think in English."), "{rules}");
    assert!(!rules.contains("Japanese") && !rules.contains("messages"), "languages and formats live in communication only: {rules}");

    // One language for every peer; a node without one writes no language line.
    let talk = texts(&bake(&project, "lead"), "communication");
    assert!(talk.contains("- worker\n  - lang: Korean") && talk.contains("- other\n  - lang: Korean"), "{talk}");
    let talk = texts(&bake(&project, "other"), "communication");
    assert!(talk.contains("- lead\n  - format:") && !talk.contains("lang:"), "{talk}");
}

#[test]
fn a_docs_node_holds_its_words_and_is_read_by_its_id() {
    let doc: Document = from(json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "stack": []},
                {"id": "r", "kind": "Role", "stack": [], "docked": ["s", "arch"]},
                {"id": "s", "kind": "Skill", "stack": [], "docked": ["arch"]},
                {"id": "arch", "kind": "Docs", "description": "구조를 바꿀 때 읽는다", "stack": [],
                 "blocks": [{"body": {"text": "모듈은 core만 본다"}}]}
            ],
            "edges": [{"from": "e", "to": "r"}],
            "scripts": []
        },
        "positions": {"e": {"x": 0, "y": 0}, "r": {"x": 0, "y": 0}, "s": {"x": 0, "y": 0}, "arch": {"x": 0, "y": 0}},
        "serial": 1
    })).unwrap();
    doc.validate().unwrap();
    for host in ["r", "s"] {
        let out = bake(&doc.project, host);
        assert!(out.issues.is_empty(), "{host}");
        let refs: Vec<_> = out.slots["references"].iter().map(|i| i.text.clone()).collect();
        assert!(refs.iter().any(|t| t.contains("`xhana read arch`: 구조를 바꿀 때 읽는다")), "{host}: {refs:?}");
    }
    assert!(bake(&doc.project, "arch").text.contains("모듈은 core만 본다"));
}

#[test]
fn a_seat_reads_only_what_its_role_is_attached_to_from_the_save_that_passed() {
    use loom_contract::SeatLoom;
    let project = |script: &str, guide: &str| json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "stack": [], "docked": ["guide"]},
                {"id": "guide", "kind": "Skill", "description": {"text": "안내", "en": guide}, "stack": [],
                 "blocks": [{"body": {"text": "안내", "en": guide}}]},
                {"id": "lead", "kind": "Role", "description": "이끈다", "stack": [], "docked": ["s"]},
                {"id": "worker", "kind": "Role", "stack": [], "docked": ["t"]},
                {"id": "s", "kind": "Skill", "stack": [], "docked": ["arch"]},
                {"id": "t", "kind": "Skill", "stack": [{"kind": "Script", "value": script}]},
                {"id": "arch", "kind": "Docs", "stack": []}
            ],
            "edges": [{"from": "e", "to": "lead"}, {"from": "e", "to": "worker"}],
            "scripts": [{"id": "run", "path": "run.sh"}]
        },
        "positions": {},
        "serial": 1
    });
    let heard: Arc<Mutex<Vec<(String, Vec<String>)>>> = Arc::default();
    let hear = heard.clone();
    let looms = memory_looms(move || from(project("run", "Guide")).ok(), || None, move |key, ids| hear.lock().unwrap().push((key.to_owned(), ids.to_vec())));
    let ids: Vec<String> = looms.list("p", "lead").unwrap().into_iter().map(|d| d.id).collect();
    assert_eq!(ids, ["e", "guide", "lead", "s", "arch"], "the entry, what it stacks, the role, its skills and their documents");
    assert!(looms.read("p", "lead", "arch").is_ok());
    assert_eq!(looms.read("p", "lead", "t"), Err("UNKNOWN_ID"), "another role's skill is not named");
    assert_eq!(looms.list("p", "nobody").map(|_| ()), Err("UNAVAILABLE"));

    // A save that does not pass leaves seats on the one before, and says nothing to them about why.
    let broken: Document = from(project("gone", "Guide")).unwrap();
    assert!(looms.serve("p", &broken).is_err(), "a skill running a script that is not there");
    assert!(looms.read("p", "worker", "t").is_ok());
    let fresh = memory_looms(move || from(project("gone", "Guide")).ok(), || None, |_, _| {});
    assert_eq!(fresh.list("p", "lead").map(|_| ()), Err("UNAVAILABLE"));

    // Words with no English bake from their text, and the app learns which nodes hold them.
    let untranslated = looms.serve("p", &from(project("run", "Guide")).unwrap()).unwrap();
    assert!(untranslated.contains(&"lead".to_owned()) && !untranslated.contains(&"guide".to_owned()), "{untranslated:?}");
    assert_eq!(heard.lock().unwrap().as_slice(), [("p".to_owned(), vec![])], "the same documents again change nothing a seat read");

    // A save that bakes a document otherwise names it, and the entry that lists it.
    looms.serve("p", &from(project("run", "Guidance")).unwrap()).unwrap();
    assert_eq!(heard.lock().unwrap().last(), Some(&("p".to_owned(), vec!["e".to_owned(), "guide".to_owned()])));
    let wiring = looms.wiring("p").unwrap();
    assert_eq!(wiring.seats.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(), ["lead", "worker"]);

    // A script is listed under the custom scripts, never among the instructions.
    let report = bake(&from::<Document>(project("run", "Guide")).unwrap().project, "t");
    assert_eq!(report.slots["scripts"].iter().map(|i| i.text.as_str()).collect::<Vec<_>>(), ["- Script: `run.sh`"]);
    assert!(report.slots["instructions"].is_empty());
    assert!(report.text.contains(&format!("## {}\n\n{}\n\n- Script: `run.sh`",
        slot(AutoSlot::Scripts).title, slot(AutoSlot::Scripts).description)), "{}", report.text);
}

#[test]
fn schema_errors_name_where_they_are() {
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"from":"worker","to":"lead"}));
    let err = from::<Document>(data).unwrap().validate().unwrap_err();
    assert_eq!((err.code, err.at.as_str()), ("REFERENCE", "worker → lead"));
    let mut data = shared_case_document();
    data["project"]["nodes"][2]["docked"] = json!(["m", "m2"]);
    let err = from::<Document>(data).unwrap().validate().unwrap_err();
    assert_eq!((err.code, err.at.as_str()), ("REFERENCE", "worker · m2"));
}

#[test]
fn the_wiring_lists_each_roles_peers_and_their_turnarounds() {
    let doc = |edges: serde_json::Value, worker_turns: serde_json::Value| -> Document {
        let mut worker = json!({"id": "modeling", "kind": "Role", "stack": [], "docked": ["m"]});
        if !worker_turns.is_null() {
            worker["peerRoundTrips"] = worker_turns;
        }
        from(json!({
            "project": {
                "nodes": [
                    {"id": "e", "kind": "Entry", "stack": []},
                    {"id": "orchestrator", "kind": "Role", "stack": []},
                    worker,
                    {"id": "editing", "kind": "Role", "stack": []},
                    {"id": "s", "kind": "Skill", "stack": []},
                    {"id": "m", "kind": "Model", "stack": [],
                     "models": [{"key": "claude/opus/high", "when": {"text": "모델링", "en": "modeling"}}, {"key": "codex/sol"}]}
                ],
                "edges": edges,
                "scripts": []
            },
            "positions": {"e": {"x": 0, "y": 0}, "orchestrator": {"x": 0, "y": 0}, "modeling": {"x": 0, "y": 0}, "editing": {"x": 0, "y": 0}, "s": {"x": 0, "y": 0}},
            "serial": 20
        })).unwrap()
    };
    let edges = json!([
        {"from": "e", "to": "orchestrator"},
        {"from": "orchestrator", "to": "modeling"},
        {"from": "modeling", "to": "editing", "roundTrips": 8}
    ]);
    let data = doc(edges.clone(), json!(3));
    data.validate().unwrap();
    let w = crate::wiring::wiring(&data.project);
    let wiring = json!({"peers": w.peers, "notify": w.notify, "models": w.models, "seats": w.seats});
    // An edge joins both roles, whichever way it points; a role always reaches its own kind.
    assert_eq!(wiring, json!({"peers": {
        "orchestrator": {"orchestrator": 5, "modeling": 5},
        "modeling": {"modeling": 3, "orchestrator": 5, "editing": 8},
        "editing": {"editing": 5, "modeling": 8}
    }, "notify": [], "models": {
        // The models checked for a role, with the memo as the user wrote it: the user picks from them.
        "modeling": [{"key": "claude/opus/high", "when": "모델링"}, {"key": "codex/sol"}]
    }, "seats": [{"key": "orchestrator", "name": "orchestrator"}]}));

    // A role that notifies when a turn ends is listed under `notify`; no other kind may say so.
    let mut data = serde_json::to_value(doc(edges.clone(), serde_json::Value::Null)).unwrap();
    data["project"]["nodes"][2]["notifyDone"] = json!(true);
    let notifying: Document = from(data.clone()).unwrap();
    assert_eq!(json!(crate::wiring::wiring(&notifying.project).notify), json!(["modeling"]));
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
    let doc = |description: Value| -> Document {
        serde_json::from_value(json!({"project": {"nodes": [{"id": "r", "kind": "Role", "description": description}]}, "serial": 0}))
            .unwrap()
    };
    let plain = doc(json!({"text": "Leads"}));
    plain.validate().unwrap();
    assert_eq!(plain.project.nodes[0].description.baked(), "Leads", "text with no English bakes as it is");
    let korean = doc(json!({"text": "이끈다", "en": "Leads"}));
    korean.validate().unwrap();
    assert_eq!(korean.project.nodes[0].description.baked(), "Leads");
    for shape in [json!({"en": "Leads"}), json!({"text": "이끈다", "ko": "이끈다"})] {
        let file = json!({"project": {"nodes": [{"id": "r", "kind": "Role", "description": shape}]}, "serial": 0});
        assert!(serde_json::from_value::<Document>(file).is_err(), "text is always there, and the keys are text and en only");
    }
    // An English translation needs a text to translate.
    assert_eq!(doc(json!({"text": " ", "en": "Leads"})).validate(), Err(Invalid { code: "FORMAT", at: "r · description".into() }));
    // A text with no English bakes as it is, whatever language it is in.
    let korean_only = doc(json!({"text": "이끈다", "en": " "}));
    assert_eq!(korean_only.project.nodes[0].description.baked(), "이끈다", "an empty translation is no translation");
    assert!(bake(&korean_only.project, "r").issues.is_empty());
}

#[test]
fn a_file_writes_definitions_edges_and_nodes_and_reads_every_field_back() {
    // Every field a node has, so a field the file drops or misreads fails here.
    let doc: Document = serde_json::from_value(json!({
        "project": {
            "messageDirectory": "msgs",
            "nodes": [
                {"id": "entry", "kind": "Entry", 
                 "stack": [], "docked": ["s1"]},
                {"id": "s1", "kind": "Command", "stack": [], "picks": ["d1"]},
                {"id": "lead", "kind": "Role",                  "description": {"text": "이끈다", "en": "Leads"},
                 "blocks": [
                     {"title": {"text": "검토", "en": "Review"}, "body": {"text": "본문", "en": "Body"}, "note": "memo"},
                     {"slot": "roles", "title": {"text": "고를 역할"}, "description": {"text": "역할"}}
                 ],
                 "stack": [
                     {"kind": "MessageLang", "value": "Korean"},
                     {"kind": "Script", "value": "sc", "action": "a1"}
                 ],
                 "docked": ["s2", "m", "arch"], "peerRoundTrips": 3, "notifyDone": true},
                {"id": "s2", "kind": "Command", "stack": [], "picks": ["d2", "d1"]},
                {"id": "m", "kind": "Model", "stack": [],
                 "models": [{"key": "claude/opus/high", "when": {"text": "어려울 때", "en": "when hard"}}, {"key": "codex/sol"}]},
                {"id": "arch", "kind": "Docs", "stack": []},
                {"id": "worker", "kind": "Role", "stack": [], "docked": ["arch", "s3"]},
                {"id": "s3", "kind": "Command", "stack": [], "picks": ["d2"]}
            ],
            "edges": [{"from": "lead", "to": "worker", "roundTrips": 3, "sourcePort": 1, "targetPort": 2}],
            "scripts": [{"id": "sc", "path": "run.sh", "reference": false,
                         "actions": [{"id": "a1", "name": "Run", "command": "go", "notes": "n", "flags": "-x", "args": "a"}]}],
            "commands": [
                {"id": "d1", "kind": "Command", "description": {"text": "여는 법"}, "stack": [],
                 "blocks": [{"title": {"text": "사용법", "en": "Usage"}, "body": {"text": "xhana open"}}]},
                {"id": "d2", "kind": "Command", "stack": []}
            ]
        },
        "positions": {"entry": {"x": 160.0, "y": 0.0}, "lead": {"x": 0.5, "y": 184.0}, "s3": {"x": 9.0, "y": 9.0}},
        "serial": 9
    }))
    .unwrap();
    doc.validate().unwrap();
    let file = serde_json::to_value(doc.file()).unwrap();
    let keys: Vec<&str> = file.as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(keys, ["serial", "messageDirectory", "definitions", "edges", "nodes", "commands", "scripts"]);
    assert_eq!(
        file["definitions"],
        json!([
            {"id": "entry", "kind": "Entry", "x": 160.0, "y": 0.0, "stacked": [{"id": "s1", "kind": "Command"}]},
            {"id": "lead", "kind": "Role", "x": 0.5, "y": 184.0,
             "stacked": [{"id": "s2", "kind": "Command"}, {"id": "m", "kind": "Model"}, {"id": "arch", "kind": "Docs"}]},
            {"id": "worker", "kind": "Role", "stacked": ["arch", {"id": "s3", "kind": "Command"}]}
        ]),
        "free nodes with their places, each with what stacks on it in order; a shared node named again by its id"
    );
    assert_eq!(file["edges"], json!([{"from": "lead", "to": "worker", "sourcePort": 1, "targetPort": 2, "roundTrips": 3}]));
    assert_eq!(file["nodes"]["s2"], json!({"picks": ["d2", "d1"]}), "a command node lists the documents it reads");
    assert_eq!(
        file["commands"],
        json!([
            {"id": "d1", "description": {"text": "여는 법"},
             "blocks": [{"title": {"text": "사용법", "en": "Usage"}, "body": {"text": "xhana open"}}]},
            {"id": "d2"}
        ]),
        "a document keeps its id and its words"
    );
    assert!(file["nodes"].get("worker").is_none(), "an empty field is left out, and a node with none has no body");
    assert_eq!(file["nodes"]["m"], json!({"models": [{"key": "claude/opus/high", "when": {"text": "어려울 때", "en": "when hard"}}, {"key": "codex/sol"}]}));
    let back = serde_json::from_value::<LoomFile>(file.clone()).unwrap().into_document().unwrap();
    assert_eq!(serde_json::to_value(back.file()).unwrap(), file);
    let mut sent = serde_json::to_value(&doc).unwrap();
    sent["positions"].as_object_mut().unwrap().remove("s3");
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
    assert_eq!(broken(|f| f["nodes"]["ghost"] = json!({"notifyDone": true})), Some("REFERENCE"), "content for a node no definition names");
    fn stack_on_worker(f: &mut Value, slot: Value) {
        f["definitions"][2]["stacked"].as_array_mut().unwrap().push(slot);
    }
    assert_eq!(broken(|f| stack_on_worker(f, json!("ghost"))), Some("REFERENCE"), "an id names a node defined before it");
    assert_eq!(broken(|f| stack_on_worker(f, json!("s2"))), Some("FORMAT"), "only a shared node is named again: a command node sits on one host");
    assert_eq!(broken(|f| stack_on_worker(f, json!({"id": "arch", "kind": "Docs"}))), Some("ID"), "a node is defined once");
    assert_eq!(broken(|f| f["nodes"]["s3"]["picks"] = json!(["ghost"])), Some("REFERENCE"));
    assert_eq!(broken(|f| f["nodes"]["s3"]["picks"] = json!(["d2", "d2"])), Some("REFERENCE"));
    assert_eq!(broken(|f| f["nodes"]["lead"]["picks"] = json!(["d1"])), Some("REFERENCE"), "only a command node picks");
    assert_eq!(broken(|f| f["commands"][0]["kind"] = json!("Skill")), Some("FORMAT"), "a document's kind is never written");
    assert_eq!(broken(|f| f["commands"][1]["id"] = json!("d1")), Some("ID"));
    assert_eq!(broken(|f| f["commands"][0]["picks"] = json!(["d1"])), Some("FORMAT"), "a document holds only its words");
    assert_eq!(
        broken(|f| f["definitions"].as_array_mut().unwrap().push(json!({"id": "s4", "kind": "Command", "x": 1, "y": 1}))),
        None,
        "command nodes are many, and one may stand free"
    );
    assert_eq!(broken(|f| f["nodes"]["lead"]["docked"] = json!(["s"])), Some("FORMAT"), "stacking is written in definitions, never in a node");
    assert_eq!(broken(|f| f["nodes"]["lead"]["name"] = json!({"text": "리드"})), Some("FORMAT"), "a node's id is its name");
    assert_eq!(broken(|f| f["nodes"]["lead"]["key"] = json!("lead")), Some("FORMAT"), "a role is addressed by its id");
    assert_eq!(broken(|f| f["edges"][0]["id"] = json!("e1")), Some("SCHEMA"), "an edge is known by its ends");
    assert_eq!(
        broken(|f| f["nodes"]["lead"]["blocks"].as_array_mut().unwrap().push(json!({"slot": "roles"}))),
        Some("FORMAT"),
        "one block a slot"
    );
    assert_eq!(
        broken(|f| f["nodes"]["lead"]["blocks"].as_array_mut().unwrap().push(json!({"title": {"text": "검토"}}))),
        None,
        "a user's titles may repeat"
    );
    assert_eq!(broken(|f| f["nodes"]["lead"]["blocks"][0]["id"] = json!("b1")), Some("FORMAT"), "a block holds no id");
    assert_eq!(
        broken(|f| f["definitions"].as_array_mut().unwrap().push(json!({"id": "Lead_2", "kind": "Skill", "x": 1, "y": 1}))),
        Some("ID"),
        "an id breaking the node id rule"
    );
    assert_eq!(broken(|f| f["nodes"]["lead"]["kind"] = json!("Ghost")), Some("FORMAT"), "the definition says what a node is");
    assert_eq!(broken(|f| f["nodes"]["lead"]["colour"] = json!("red")), Some("FORMAT"), "a field no node has");
    assert_eq!(broken(|f| f["definitions"][2]["x"] = json!(1)), Some("FORMAT"), "a place half written");
    assert_eq!(
        broken(|f| { f["definitions"][0]["stacked"][0]["x"] = json!(1); f["definitions"][0]["stacked"][0]["y"] = json!(1) }),
        Some("FORMAT"),
        "a stacked node has no place"
    );
    assert_eq!(broken(|f| f["layout"] = json!({})), Some("SCHEMA"));
    let mut with_body = file.clone();
    with_body["scripts"][0]["body"] = json!("echo");
    let kept = serde_json::from_value::<LoomFile>(with_body).unwrap().into_document().unwrap();
    assert_eq!(serde_json::to_value(kept.file()).unwrap(), file, "a script is a path on disk; content in the file is dropped");
    assert_eq!(broken(|f| f["nodes"]["entry"]["path"] = json!("start.yaml")), Some("FORMAT"), "where a node is written is never stored");
    assert_eq!(broken(|f| f["nodes"]["entry"]["format"] = json!("markdown")), Some("FORMAT"), "every document is Markdown");
    assert_eq!(broken(|f| f["nodes"]["lead"]["models"] = json!([{"key": "claude/opus"}])), Some("FORMAT"), "only a model node lists models");
    assert_eq!(broken(|f| f["nodes"]["m"]["models"][1]["key"] = json!("claude/opus/high")), Some("FORMAT"), "a key once");
    assert_eq!(broken(|f| f["nodes"]["m"]["models"][1]["key"] = json!("opus")), Some("FORMAT"), "a key names its agent");
    assert_eq!(broken(|f| f["nodes"]["m"]["models"][0]["when"] = json!({"text": "", "en": "x"})), Some("FORMAT"), "a memo's text is its truth");
}

#[test]
fn a_role_document_lists_the_models_of_every_role_it_can_open() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "lead", "kind": "Role", "docked": ["lm"],
             "blocks": [{"slot": "models"}]},
            {"id": "worker", "kind": "Role", "docked": ["wm"],
             "blocks": [{"slot": "models"}]},
            {"id": "alone", "kind": "Role", 
             "blocks": [{"slot": "models"}]},
            {"id": "lm", "kind": "Model", "models": [{"key": "claude/opus", "when": {"text": "큰 작업", "en": "big work"}}]},
            {"id": "wm", "kind": "Model", "models": [{"key": "codex/sol/high"}]}
        ],
        "edges": [{"from": "worker", "to": "lead"}]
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
fn the_wiring_seats_a_new_chat_as_the_roles_the_entry_opens() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "orchestrator", "kind": "Role", "docked": ["model", "skill"]},
            {"id": "model", "kind": "Model", "models": [
                {"key": "claude/claude-opus-5-5/high", "when": {"text": "주력", "en": "main"}},
                {"key": "codex/gpt-6.2-sol"}
            ]},
            {"id": "reviewer", "kind": "Role"},
            {"id": "skill", "kind": "Skill"},
            {"id": "entry", "kind": "Entry"},
            {"id": "unlinked", "kind": "Role"}
        ],
        "edges": [{"from": "entry", "to": "orchestrator"}, {"from": "entry", "to": "reviewer"}, {"from": "orchestrator", "to": "unlinked"}]
    }))
    .unwrap();
    let w = crate::wiring::wiring(&project);
    let wiring = json!({"seats": w.seats, "models": w.models});
    assert_eq!(
        wiring["seats"],
        json!([{"key": "orchestrator", "name": "orchestrator"}, {"key": "reviewer", "name": "reviewer"}]),
        "each role the entry opens, by its id"
    );
    assert_eq!(
        wiring["models"]["orchestrator"],
        json!([{"key": "claude/claude-opus-5-5/high", "when": "주력"}, {"key": "codex/gpt-6.2-sol"}]),
        "the memo as the user wrote it, for the user to read"
    );
}

#[test]
fn the_kind_table_says_which_nodes_are_documents() {
    let rules = graph_rules();
    for kind in ["Entry", "Role", "Skill", "Command", "Docs"] {
        assert!(rules.is_document(kind), "{kind}");
    }
    assert!(!rules.is_document("Model") && !rules.is_document("Script"), "a model or a script is no document");
}

#[test]
fn each_command_document_a_command_node_picks_bakes_into_its_hosts_commands() {
    let doc: Document = from(json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "stack": []},
                {"id": "lead", "kind": "Role", "stack": [], "docked": ["sl"]},
                {"id": "worker", "kind": "Role", "stack": [], "docked": ["sw"]},
                {"id": "sl", "kind": "Command", "stack": [], "picks": ["open", "send"]},
                {"id": "sw", "kind": "Command", "stack": [], "picks": ["send"]}
            ],
            "edges": [{"from": "e", "to": "lead"}],
            "scripts": [],
            "commands": [
                {"id": "open", "kind": "Command", "description": {"text": "How to open"}, "stack": []},
                {"id": "send", "kind": "Command", "stack": []},
                {"id": "unused", "kind": "Command", "stack": []}
            ]
        },
        "positions": {"e": {"x": 0, "y": 0}, "lead": {"x": 0, "y": 0}, "worker": {"x": 0, "y": 0}},
        "serial": 1
    }))
    .unwrap();
    doc.validate().unwrap();
    use loom_contract::SeatLoom;
    let looms = memory_looms(|| None, || None, |_, _| {});
    looms.serve("p", &doc).unwrap();
    let ids = |role: &str| looms.list("p", role).unwrap().into_iter().map(|d| d.id).collect::<Vec<_>>();
    assert_eq!(ids("lead"), ["e", "lead", "open", "send"]);
    assert_eq!(ids("worker"), ["worker", "send"]);
    assert_eq!(looms.read("p", "lead", "unused"), Err("UNKNOWN_ID"), "a document no host picked is read by no one");
    let lead = bake(&doc.project, "lead");
    let listed: Vec<Option<&str>> = lead.slots["commands"].iter().map(|i| i.target.as_deref()).collect();
    assert_eq!(listed, [Some("open"), Some("send")], "the lead lists what it picked, in its order");
    assert!(lead.slots["references"].is_empty(), "commands are listed apart from skills");
    assert!(lead.text.contains(&format!("## {}\n\n{}\n\n- `xhana read open`: How to open",
        slot(AutoSlot::Commands).title, slot(AutoSlot::Commands).description)), "{}", lead.text);
    assert!(bake(&doc.project, "unused").issues.is_empty(), "an unpicked document still previews");
}

/// A loom whose command documents are `docs`, every one picked by the lead's command node.
fn shared_loom(docs: &[&str]) -> Document {
    let held: Vec<Value> = docs.iter().map(|id| json!({"id": id, "kind": "Command", "stack": []})).collect();
    from(json!({
        "project": {
            "nodes": [
                {"id": "e", "kind": "Entry", "stack": []},
                {"id": "lead", "kind": "Role", "stack": [], "docked": ["s"]},
                {"id": "s", "kind": "Command", "stack": [], "picks": docs}
            ],
            "edges": [{"from": "e", "to": "lead"}],
            "scripts": [],
            "commands": held
        },
        "positions": {"e": {"x": 0, "y": 0}, "lead": {"x": 0, "y": 0}},
        "serial": 1
    }))
    .unwrap()
}

#[test]
fn a_loom_never_saved_opens_as_the_shipped_one_and_a_saved_one_as_saved() {
    let fresh = memory_looms(|| None, || Some(shared_loom(&["open"])), |_, _| {});
    let (_, opened) = fresh.open("p").unwrap();
    assert_eq!(command_docs_of(&opened), ["open"]);
    let saved = memory_looms(|| Some(shared_loom(&["mine"])), || Some(shared_loom(&["open"])), |_, _| {});
    let (revision, opened) = saved.open("p").unwrap();
    assert_eq!(command_docs_of(&opened), ["mine"]);
    assert_eq!(saved.save("p", revision + 1, &shared_loom(&["mine"])), Err(crate::Refused::Store("STALE")));
}

#[test]
fn a_save_keeps_the_shipped_command_documents_its_last_save_held() {
    let looms = memory_looms(|| Some(shared_loom(&["open", "mine"])), || Some(shared_loom(&["open"])), |_, _| {});
    assert_eq!(looms.fixed_docs(), ["open"]);
    let (revision, _) = looms.open("p").unwrap();
    let refused = looms.save("p", revision, &shared_loom(&["mine"]));
    assert!(matches!(refused, Err(crate::Refused::Invalid(ref e)) if e.code == "FIXED_DOC"), "{refused:?}");
    let (_, served) = looms.save("p", revision, &shared_loom(&["open"])).unwrap();
    assert!(served.is_some(), "a user's own document may go");
    let never = crate::ServedLooms::<&'static str>::new(
        crate::LoomFiles {
            read: Box::new(|_: &str| Ok(None)),
            write: Box::new(|_: &str, _: &Document| Ok(())),
            decode: Box::new(|_: &str| Ok(shared_loom(&["open"]))),
        },
        |_, _| {},
    );
    let (fresh, _) = never.open("q").unwrap();
    assert!(never.save("q", fresh, &shared_loom(&["mine"])).is_ok(), "a loom never saved holds nothing to keep: an import");
}

fn command_docs_of(d: &Document) -> Vec<String> {
    d.project.commands.iter().map(|d| d.id.clone()).collect()
}

#[test]
fn bake_names_the_command_seats_read_a_node_by_only_when_a_role_reads_it() {
    let project: Project = from(json!({
        "nodes": [
            {"id": "e", "kind": "Entry", "stack": [], "docked": ["guide"]},
            {"id": "lead", "kind": "Role", "stack": [], "docked": ["s", "m"]},
            {"id": "guide", "kind": "Skill", "stack": []},
            {"id": "loose", "kind": "Docs", "stack": []},
            {"id": "m", "kind": "Model", "stack": []},
            {"id": "s", "kind": "Command", "stack": [], "picks": ["open"]}
        ],
        "edges": [{"from": "e", "to": "lead"}],
        "scripts": [],
        "commands": [
            {"id": "open", "kind": "Command", "stack": []},
            {"id": "unused", "kind": "Command", "stack": []}
        ]
    }))
    .unwrap();
    let read = |id: &str| bake(&project, id).read;
    assert_eq!(read("lead").as_deref(), Some("xhana read lead"));
    assert_eq!(read("guide").as_deref(), Some("xhana read guide"), "what the entry stacks, read by the roles it references");
    assert_eq!(read("open").as_deref(), Some("xhana read open"), "a command document a host picks");
    assert_eq!(read("unused"), None, "a command document no host picks");
    assert_eq!(read("loose"), None, "a docs node no host stacks");
    assert_eq!(read("m"), None, "a model node is no document");
}
