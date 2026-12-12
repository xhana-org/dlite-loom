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
            .contains("[Review](review.md) · Send in EN, receive in KO")
    );
    assert!(bake(&p, "b").text.contains("Send in KO, receive in EN"));
    assert!(a.text.contains("First\n- Script: `check`"));
    p.nodes[0].stack.reverse();
    p.nodes[1].path = "new.md".into();
    p.scripts[0].path = "changed".into();
    p.edges[0].response = "FR".into();
    let text = bake(&p, "a").text;
    assert!(text.contains("Script: `changed`\n- First"));
    assert!(text.contains("new.md) · Send in EN, receive in FR"));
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
    assert!(text.contains("[Cite](cite.md)"), "{text}");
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

