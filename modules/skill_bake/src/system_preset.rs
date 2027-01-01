//! What the app keeps to itself, outside any preset a user holds; a new build brings its own:
//! - `embedded/commands.toml`: every `xhana` command and all it takes to use it, for command lists to pick from.
//! - `embedded/system_preset/`: the app's own roles and what they read: the extension builder and the security review.
//!   The builder joins the copy of every preset that bakes: the entry enters it, and each role whose settings say so
//!   talks with it.
use crate::model::{Doc, Edge, Preset, TextBlock, Words};
use indexmap::IndexMap;
use serde::{Deserialize, Deserializer, de::Error};

/// Every `xhana` command the app has.
pub const SHIPPED_COMMANDS: &str = include_str!("../embedded/commands.toml");
/// The app's own nodes, as files by their places.
pub const SYSTEM_PRESET: crate::Shipped = shipped!["embedded/system_preset":
    "pipeline.loom",
    "roles/system_builder.toml",
    "roles/system_builder.commands.toml",
    "skills/system_plugin-authoring.toml",
    "skills/system_skill-authoring.toml",
    "roles/system_security-review.toml",
];
/// The builtin role path for security review.
pub const SECURITY_REVIEW_ROLE: &str = "roles.system_security-review";
/// The extension builder, in every preset.
pub const BUILDER_ROLE: &str = "roles.system_builder";

/// Whether `path` names an app-only builtin node. No id of a user's preset holds a `_`, so none can pass for one.
pub(crate) fn is_system(path: &str) -> bool {
    path.split_once('.').is_some_and(|(_, id)| id.starts_with("system_"))
}

/// Every command the app has, by id, in [`SHIPPED_COMMANDS`]' order.
#[derive(Clone, Default)]
pub struct ShippedCommands(pub(crate) IndexMap<String, Doc>);

impl<'de> Deserialize<'de> for ShippedCommands {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct File {
            commands: Vec<Told>,
        }
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Told {
            id: String,
            description: Words,
            #[serde(default)]
            blocks: Vec<TextBlock>,
        }
        let mut all = IndexMap::new();
        for Told { id, description, blocks } in File::deserialize(deserializer)?.commands {
            if all.insert(id, Doc { description, blocks, ..Doc::default() }).is_some() {
                return Err(D::Error::custom("FORMAT"));
            }
        }
        Ok(Self(all))
    }
}

impl Preset {
    /// Gives the copy that bakes the app's commands, for its lists to pick from.
    pub(crate) fn fill_commands(&mut self, commands: &IndexMap<String, Doc>) {
        self.catalog = commands.clone();
    }

    /// Joins the app's builder of `system` to the copy that bakes, with what it reads: the entry enters it, and each
    /// role whose settings say so talks with it.
    pub(crate) fn join_builder(&mut self, system: &Preset) {
        let Some((id, builder)) = BUILDER_ROLE.split_once('.').and_then(|(_, id)| Some((id, system.roles.get(id)?))) else { return };
        for path in &builder.stack {
            if let Some(list) = system.commands.get(path) {
                self.commands.insert(path.clone(), list.clone());
            } else if let Some((id, doc)) = path.strip_prefix("skills.").and_then(|id| Some((id, system.skills.get(id)?))) {
                self.skills.insert(id.to_owned(), doc.clone());
            }
        }
        self.roles.insert(id.to_owned(), builder.clone());
        let talking: Vec<String> = self.roles().filter(|(_, role)| role.settings.builder).map(|(path, _)| path).collect();
        let edge = |from: String| Edge { from, to: BUILDER_ROLE.to_owned(), source_port: None, target_port: None, round_trips: None };
        self.edges.extend(std::iter::once("entry".to_owned()).chain(talking).map(edge));
    }
}
