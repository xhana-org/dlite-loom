//! What has to be on this computer before an agent can be installed or started: the program that
//! fetches it. Two of them cover every agent that comes as a package.

use crate::adapters::{Adapter, find};
use std::ffi::OsStr;

/// A program the computer lacks: its name, the line that installs it (None: this computer has
/// nothing that could run one), and the maker's page on installing it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Need {
    pub name: &'static str,
    pub line: Option<&'static str>,
    pub page: &'static str,
}

/// What is missing for `program` to start; None when it is on `path`, or is not one of the two.
pub fn need(program: &str, path: &OsStr) -> Option<Need> {
    let need = match program {
        "npx" | "npm" => Need { name: "Node.js", line: node(path), page: "https://nodejs.org/en/download" },
        "uvx" | "uv" => Need {
            name: "uv",
            line: Some(if cfg!(windows) { "irm https://astral.sh/uv/install.ps1 | iex" } else { "curl -LsSf https://astral.sh/uv/install.sh | sh" }),
            page: "https://docs.astral.sh/uv/getting-started/installation/",
        },
        _ => return None,
    };
    find(program, path).is_none().then_some(need)
}

/// Node.js comes from the system's own package manager, where there is one that needs no `sudo`.
fn node(path: &OsStr) -> Option<&'static str> {
    let (manager, line) = if cfg!(windows) { ("winget", "winget install --id OpenJS.NodeJS.LTS -e") } else { ("brew", "brew install node") };
    find(manager, path).map(|_| line)
}

impl Adapter {
    /// What is missing to install it, or to start one that is fetched at its start.
    pub fn need(&self, path: &OsStr) -> Option<Need> {
        if self.installed(path) {
            return None;
        }
        match self.install {
            Some(install) => need(install.line(path).split(' ').next()?, path),
            None => need(self.command.first()?, path),
        }
    }
}
