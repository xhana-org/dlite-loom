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
