use super::{AutoSlot, Block};

pub type Templates = std::collections::BTreeMap<&'static str, Vec<Block>>;

fn text(id: &str, heading: &str, body: &str) -> Block {
    Block::Text {
        id: id.into(),
        heading: heading.into(),
        body: body.into(),
    }
}

fn auto(id: &str, slot: AutoSlot, heading: &str, description: &str) -> Block {
    Block::Auto {
        id: id.into(),
        slot,
        heading: heading.into(),
        description: description.into(),
    }
}

pub fn default_blocks(kind: &str, yaml: bool) -> Vec<Block> {
    if yaml || kind == "Entry" {
        return vec![
            text("b1", "rules", ""),
            auto("b2", AutoSlot::Roles, "roles", ""),
            auto("b3", AutoSlot::References, "documents", ""),
            auto("b4", AutoSlot::Communication, "communication", ""),
            auto("b5", AutoSlot::Instructions, "instructions", ""),
        ];
    }
    match kind {
        "Role" => vec![
            text("b1", "역할", ""),
            text("b2", "규칙", ""),
            auto("b3", AutoSlot::References, "사용 가능한 스킬", ""),
            auto("b4", AutoSlot::Communication, "통신", ""),
            auto("b5", AutoSlot::Models, "모델 규칙", ""),
            auto("b6", AutoSlot::Instructions, "지시 사항", ""),
        ],
        _ => vec![
            text("b1", "", ""),
            auto("b2", AutoSlot::References, "참조 문서", ""),
            auto("b3", AutoSlot::Communication, "통신", ""),
            auto("b4", AutoSlot::Instructions, "지시 사항", ""),
        ],
    }
}

pub fn templates() -> Templates {
    let mut map = Templates::new();
    for kind in ["Entry", "Role", "Agent", "Shared", "Skill", "SharedSkill"] {
        map.insert(kind, default_blocks(kind, kind == "Entry"));
    }
    map.insert("YamlEntry", default_blocks("Entry", true));
    map
}
