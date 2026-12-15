use super::*;
use serde_json::{Value, json};

#[test]
fn bakes_markdown_and_yaml_from_blocks() {
    let project: Project = serde_json::from_value(json!({
        "nodes": [
            {
                "id": "e", "kind": "Entry", "name": "기본 파이프라인", "path": "SKILLs.yaml", "yaml": true, "model": "", "stack": [],
                "blocks": [
                    {"id": "b1", "kind": "text", "heading": "rules", "body": "- 단독 세션이면 하위 스킬을 읽지 않는다."},
                    {"id": "b2", "kind": "auto", "slot": "roles", "heading": "roles", "description": ""},
                    {"id": "b3", "kind": "auto", "slot": "references", "heading": "documents", "description": ""},
                    {"id": "b4", "kind": "auto", "slot": "instructions", "heading": "instructions", "description": ""}
                ],
                "docked": ["s"]
            },
            {
                "id": "r", "kind": "Role", "name": "오케스트레이터", "key": "orchestrator", "description": "작업 총괄", "path": "role/RoleOrchestrator.md", "model": "", "stack": [],
                "blocks": [
                    {"id": "b1", "kind": "text", "heading": "역할", "body": "요청을 수행한다."},
                    {"id": "b2", "kind": "auto", "slot": "references", "heading": "사용 가능한 스킬", "description": "필요한 스킬을 사용한다."},
                    {"id": "b3", "kind": "auto", "slot": "models", "heading": "모델 규칙", "description": ""}
                ]
            },
            {
                "id": "s", "kind": "Skill", "name": "작업 위임", "description": "위임 절차", "path": "skills/delegate.md", "model": "", "stack": []
            }
        ],
        "edges": [
            {"id": "1", "from": "e", "to": "r", "request": "English", "response": "Korean", "reference": true, "communicate": false, "messages": []}
        ],
        "scripts": []
    })).unwrap();

    let entry = bake(&project, "e");
    assert!(entry.issues.is_empty());
    assert!(entry.text.contains("rules:\n  - 단독 세션이면 하위 스킬을 읽지 않는다."));
    assert!(entry.text.contains("roles:\n  \"orchestrator\":"));
    assert!(entry.text.contains("documents:\n  - name: \"작업 위임\""));
    assert!(entry.text.contains("instructions:"));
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
    let mut data = shared_case_document();
    data["project"]["nodes"][2]["docked"] = json!(["m", "m2"]);
    assert_eq!(serde_json::from_value::<Document>(data).unwrap().validate(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"].as_array_mut().unwrap().push(json!({"id":"4","from":"worker","to":"lead",
        "request":"English","response":"English","messages":[]}));
    assert_eq!(serde_json::from_value::<Document>(data).unwrap().validate(), Err("REFERENCE"));
    let mut data = shared_case_document();
    data["project"]["edges"][2]["targetPort"] = json!(12);
    assert_eq!(serde_json::from_value::<Document>(data).unwrap().validate(), Err("REFERENCE"));
}

#[test]
fn default_templates_produce_valid_blocks() {
    let map = templates();
    assert!(map["Entry"].iter().any(|b| matches!(b, Block::Auto { slot: AutoSlot::Roles, .. })));
    assert!(map["Role"].iter().any(|b| matches!(b, Block::Auto { slot: AutoSlot::Models, .. })));
    assert!(map["Skill"].iter().any(|b| matches!(b, Block::Auto { slot: AutoSlot::Instructions, .. })));
}
