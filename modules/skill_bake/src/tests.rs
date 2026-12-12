use super::*;

fn example() -> Project {
    serde_json::from_value(json!({
        "nodes":[
            {"id":"a","kind":"Entry","name":"Start","path":"start.md","model":"","stack":[{"id":"1","kind":"Rule","value":"First"},{"id":"2","kind":"Script","value":"s"}]},
            {"id":"b","kind":"Role","name":"Review","path":"review.md","model":"","stack":[]}
        ],
        "edges":[{"id":"3","from":"a","to":"b","request":"EN","response":"KO"}],
        "scripts":[{"id":"s","path":"check"}]
    })).unwrap()
}

#[test]
fn directions_order_and_references() {
    let mut p = example();
    let a = bake(&p, "a");
    assert!(a.issues.is_empty());
    assert_eq!(a.text, bake(&p, "a").text);
    assert!(
        a.text
            .contains("- Review · Send in EN, receive in KO")
    );
    assert!(bake(&p, "b").text.contains("Send in KO, receive in EN"));
    assert!(a.text.contains("First\n- Script: `check`"));
    p.nodes[0].stack.reverse();
    p.nodes[1].path = "new.md".into();
    p.scripts[0].path = "changed".into();
    p.edges[0].response = "FR".into();
    let text = bake(&p, "a").text;
    assert!(text.contains("Script: `changed`\n- First"));
    assert!(text.contains("- Review · Send in EN, receive in FR"));
    assert!(bake(&p, "b").text.contains("Send in FR, receive in EN"));
    p.scripts.clear();
    p.nodes.pop();
    let out = bake(&p, "a");
    assert_eq!(out.issues[0].code, "EDGE");
    assert_eq!(out.issues[1].code, "SCRIPT");
}

#[test]
fn nested_overrides_and_locations() {
    let mut p = example();
    p.nodes[0].body =
        Some("{{#each links}}{{#if outgoing}}{{this.name}}{{/if}}{{/each}}\n한 {{missing}}".into());
    let out = bake(&p, "a");
    assert_eq!(out.text, "Review\n한 ");
    let issue = &out.issues[0];
    assert_eq!((issue.code, issue.line, issue.column), ("UNRESOLVED", 2, 3));
    p.edges.clear();
    assert_eq!(bake(&p, "a").text, "\n한 ");
    p.nodes[0].body = Some("{{#if feature}}{{/each}}".into());
    assert_eq!(bake(&p, "a").issues[0].code, "SYNTAX");
    p.nodes[0].body = Some(String::new());
    assert_eq!(bake(&p, "a").text, "");
    p.nodes[0].body = None;
    assert_eq!(bake(&p, "a").text.matches("Communication").count(), 0);
}

#[test]
fn skill_script_action_round_trip() {
    let mut p = example();
    p.nodes[0].kind = "SharedSkill".into();
    p.scripts[0].path = "my tools/task.ps1".into();
    p.scripts[0].actions = serde_json::from_value(json!([
        {"id":"build","name":"Build","command":"build","flags":"--format json","args":"input.md"},
        {"id":"clean","name":"Clean","flags":"--clean","args":""}
    ])).unwrap();
    p.nodes[0].stack[1].action = Some("build".into());
    let saved: Project = serde_json::from_value(serde_json::to_value(p).unwrap()).unwrap();
    let output = bake(&saved, "a");
    assert!(output.issues.is_empty());
    assert!(output.text.contains(r#"Build: `"my tools/task.ps1" build --format json input.md`"#));
    assert!(!output.text.contains("--clean"));
    assert!(output.bindings.iter().any(|s| s.contains("--format json")));
}

#[test]
fn canvas_positions_and_target_ports_round_trip() {
    let mut data = json!({
        "project": example(), "serial": 3,
        "positions": {"a":{"x":-42,"y":-88},"b":{"x":0,"y":0}}
    });
    data["project"]["edges"][0]["targetPort"] = json!(11);
    data["project"]["edges"][0]["sourcePort"] = json!(0);
    let doc: Document = serde_json::from_value(data).unwrap();
    doc.validate().unwrap();
    let saved = serde_json::to_value(doc).unwrap();
    assert_eq!(saved["positions"]["a"]["x"], -42.0);
    assert_eq!(saved["project"]["edges"][0]["targetPort"], 11);
    assert_eq!(saved["project"]["edges"][0]["sourcePort"], 0);
}

#[test]
fn stacked_skills_become_role_references() {
    let mut data = json!({"project": example(), "serial": 9,
        "positions": {"a":{"x":0,"y":0},"b":{"x":0,"y":0},"k":{"x":0,"y":0},"c":{"x":0,"y":0}}});
    data["project"]["nodes"].as_array_mut().unwrap().extend([
        json!({"id":"k","kind":"SharedSkill","name":"Cite","path":"cite.md","model":"","stack":[]}),
        json!({"id":"c","kind":"Role","name":"Critic","path":"critic.md","model":"","stack":[],"docked":["k"]}),
    ]);
    data["project"]["nodes"][1]["docked"] = json!(["k"]);
    let doc: Document = serde_json::from_value(data.clone()).unwrap();
    doc.validate().unwrap();
    let text = bake(&doc.project, "b").text;
    assert!(text.contains("## Available skills\n- Cite (cite.md)\n"), "{text}");
    data["project"]["nodes"][2]["kind"] = json!("Skill");
    let doc: Document = serde_json::from_value(data.clone()).unwrap();
    assert_eq!(doc.validate(), Err("REFERENCE"));
    data["project"]["nodes"][2]["kind"] = json!("SharedSkill");
    data["project"]["nodes"][0]["docked"] = json!(["k"]);
    let doc: Document = serde_json::from_value(data).unwrap();
    assert_eq!(doc.validate(), Err("REFERENCE"));
}

#[test]
fn chosen_models_reach_the_sender_only() {
    let mut data = json!({"project": example(), "serial": 9,
        "positions": {"a":{"x":0,"y":0},"b":{"x":0,"y":0},"m":{"x":0,"y":0}}});
    data["project"]["nodes"][0]["kind"] = json!("Role");
    data["project"]["nodes"][1]["docked"] = json!(["m"]);
    data["project"]["nodes"].as_array_mut().unwrap().push(json!({
        "id":"m","kind":"Model","name":"Model","path":"","model":"","stack":[],
        "choices":[{"provider":"claude","model":"claude-opus-5-5","effort":"high","when":"Hard bugs"},
                   {"provider":"codex","model":"gpt-6.2-sol","effort":"high"},
                   {"provider":"codex","model":"gpt-6.2-sol","effort":"medium","when":"Kept","off":true}]}));
    data["project"]["catalog"] = json!([{"name":"codex","models":[{"name":"gpt-6.2-sol",
        "efforts":[{"name":"high","when":"반례 찾기"},{"name":"medium"}]}]}]);
    let doc: Document = serde_json::from_value(data).unwrap();
    doc.validate().unwrap();
    let sender = bake(&doc.project, "a").text;
    assert!(sender.contains("## Model rules\n- Review · `claude/claude-opus-5-5/high`: Hard bugs\n"), "{sender}");
    assert!(sender.contains("- Review · `codex/gpt-6.2-sol/high`: 반례 찾기\n"));
    assert!(!sender.contains("Kept"));
    assert!(!bake(&doc.project, "b").text.contains("Model rules"));
    let saved = serde_json::to_value(&doc).unwrap();
    assert_eq!(saved["project"]["catalog"][0]["models"][0]["efforts"][0]["when"], "반례 찾기");
    assert_eq!(saved["project"]["nodes"][2]["choices"][2]["off"], true);
    let plan = serde_json::to_value(plan_export(&doc)).unwrap();
    assert!(plan["entries"].as_array().unwrap().iter().all(|e| e["id"] != "m"));
    let mut project = doc.project;
    project.nodes[0].kind = "Entry".into();
    project.edges[0].communicate = true;
    assert!(!bake(&project, "a").text.contains("Model rules"));
    project.nodes[0].yaml = true;
    project.nodes[0].body = None;
    assert!(!bake(&project, "a").text.contains("models"));
}


#[test]
fn graph_rules_answer_the_shared_cases() {
    let cases: Value = serde_json::from_str(include_str!("../graph-cases.json")).unwrap();
    let p: Project = serde_json::from_value(cases["project"].clone()).unwrap();
    let rules = graph_rules();
    for n in &p.nodes {
        let expected = cases["orchestrators"].as_array().unwrap().iter().any(|id| id == n.id.as_str());
        assert_eq!(rules.is_orchestrator(&p, &n.id), expected, "orchestrator {}", n.id);
    }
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
    let valid: Document = serde_json::from_value(shared_case_document()).unwrap();
    valid.validate().unwrap();
    // A second model on one role.
    let mut data = shared_case_document();
    data["project"]["nodes"][2]["docked"] = json!(["m", "m2"]);
    assert_eq!(serde_json::from_value::<Document>(data).unwrap().validate(), Err("REFERENCE"));
    // Both directions between two roles.
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"id":"4","from":"worker","to":"lead",
        "request":"English","response":"English","messages":[]}));
    assert_eq!(serde_json::from_value::<Document>(data).unwrap().validate(), Err("REFERENCE"));
    // Ports past the ones a card draws.
    let mut data = shared_case_document();
    data["project"]["edges"][2]["targetPort"] = json!(12);
    assert_eq!(serde_json::from_value::<Document>(data).unwrap().validate(), Err("REFERENCE"));
}

#[test]
fn every_document_gets_the_same_generated_sections() {
    let defaults = templates();
    let seeded = seed_document("# Guide\n", "guide.md", false);
    // A node made from a file and a node made in the editor end the same way.
    assert!(defaults["Skill"].ends_with(&seeded["# Guide\n".len()..]), "{seeded}");
    assert!(seeded.contains("\n## Available skills\n"));
    let keys = |src: &str| template::source_blocks(src).into_iter().filter_map(|b| b.key).collect::<Vec<_>>();
    assert_eq!(keys(&seeded), ["references", "links", "models", "stack"]);
    let placed = seed_document("Body\n{{#if models}}{{#each models}}{{name}}{{/each}}{{/if}}\n", "a.md", false);
    assert_eq!(keys(&placed), ["models", "references", "links", "stack"]);
    let yaml = seed_document("name: x\r\n", "Tool.YML", false);
    assert_eq!(keys(&yaml), ["references", "links", "stack"]);
    assert!(template::source_blocks(&yaml).iter().filter_map(|b| b.prompt.as_ref()).all(|p| p.yaml));
}

#[test]
fn bundled_paseo_documents_replace_their_own_tails() {
    let worker = include_str!("../../../ui/assets/paseo/RoleWorker.md");
    let body = seed_document(worker, "RoleWorker.md", true);
    assert!(!body.contains("- paseo/worker-ask.yaml"));
    assert_eq!(body.matches("## Available skills").count(), 1);
    let lead = include_str!("../../../ui/assets/paseo/RoleOrchestrator.md");
    let body = seed_document(lead, "RoleOrchestrator.md", true);
    let keys: Vec<_> = template::source_blocks(&body).into_iter().filter_map(|b| b.key).collect();
    assert_eq!(keys.iter().filter(|k| *k == "models").count(), 1);
    let entry = include_str!("../../../ui/assets/paseo/SKILLs.yaml");
    let body = seed_document(entry, "SKILLs.yaml", true);
    assert!(body.contains("\nroles:{{yaml.roles}}\n") && !body.contains("orchestrator:\n"));
    assert_eq!(seed_document("no roles", "SKILLs.yaml", true), "no roles");
    // The same files imported by hand keep every line.
    assert!(seed_document(worker, "RoleWorker.md", false).starts_with(worker));
}

#[test]
fn source_blocks_cover_the_source_in_utf16_units() {
    let src = "한글 {{name}}\nroles:{{yaml.roles}}\nrest {{#if stack}}\n## 지시\n{{#each stack}}- {{text}}\n{{/each}}{{/if}}";
    let blocks = template::source_blocks(src);
    let units: Vec<u16> = src.encode_utf16().collect();
    let text = |s: usize, e: usize| String::from_utf16(&units[s..e]).unwrap();
    assert_eq!(blocks.first().unwrap().start, 0);
    assert_eq!(blocks.last().unwrap().end, units.len());
    assert!(blocks.windows(2).all(|w| w[0].end == w[1].start));
    let roles = blocks.iter().find(|b| b.key.as_deref() == Some("yaml.roles")).unwrap();
    assert_eq!(text(roles.start, roles.end), "roles:{{yaml.roles}}\n");
    let prompt = roles.prompt.as_ref().unwrap();
    assert_eq!((text(prompt.start, prompt.end).as_str(), prompt.yaml), ("roles:", true));
    let stack = blocks.iter().find(|b| b.key.as_deref() == Some("stack")).unwrap();
    let prompt = stack.prompt.as_ref().unwrap();
    assert_eq!((text(prompt.start, prompt.end).as_str(), prompt.yaml), ("## 지시", false));
    assert!(blocks.iter().find(|b| b.key.as_deref() == Some("name")).unwrap().prompt.is_none());
    // A broken template stays editable as plain text.
    let broken = template::source_blocks("a {{#if x}} b");
    assert_eq!((broken.len(), broken[0].key.is_none()), (1, true));
    // The keyed blocks line up with the rendered bindings.
    let mut p = example();
    p.nodes[1].body = Some(seed_document("# R\n", "r.md", false));
    let out = bake(&p, "b");
    assert_eq!(out.blocks.iter().filter(|b| b.key.is_some()).count(), out.bindings.len());
}

#[test]
fn the_entry_answers_a_request_without_a_role_itself() {
    let mut p = example();
    let entry = bake(&p, "a").text;
    assert!(entry.contains(&format!("## Instructions\n- {}\n- First", routing::ENTRY_RULE)), "{entry}");
    assert!(!bake(&p, "b").text.contains(routing::ENTRY_RULE));
    p.nodes[0].yaml = true;
    p.nodes[0].path = "start.yaml".into();
    p.nodes[0].body = None;
    let yaml = bake(&p, "a").text;
    assert!(yaml.contains(&format!("instructions:\n  - \"{}\"", routing::ENTRY_RULE)), "{yaml}");
}
