//! Which program speaks ACP for each agent, and finding it on this computer. Nothing is installed
//! here: an adapter that is not on PATH is `Missing`, and the user installs it.

use loom_contract::Agent;
use std::path::{Path, PathBuf};

/// An agent key and the command line that starts its ACP adapter.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Adapter {
    pub key: String,
    pub command: Vec<String>,
}

/// The agents that come with the app: Antigravity speaks ACP itself; Claude Code and Codex
/// through their official adapters (`npm i -g @agentclientprotocol/claude-agent-acp`,
/// `@agentclientprotocol/codex-acp`).
pub fn builtin() -> Vec<Adapter> {
    let adapter = |agent: Agent, command: &[&str]| Adapter {
        key: agent.key().to_owned(),
        command: command.iter().map(|s| (*s).to_owned()).collect(),
    };
    vec![
        adapter(Agent::Antigravity, &["agy", "acp"]),
        adapter(Agent::Claude, &["claude-agent-acp"]),
        adapter(Agent::Codex, &["codex-acp"]),
    ]
}

/// The program a command names, as a path that can be started: a path as it is, or a bare name
/// looked up on PATH. On Windows the lookup tries PATHEXT's extensions too, which finds the
/// `.cmd` launchers npm installs (process spawning alone finds only `.exe`).
pub fn find(program: &str) -> Option<PathBuf> {
    let path = Path::new(program);
    if path.is_absolute() || path.components().count() > 1 {
        return path.is_file().then(|| path.to_path_buf());
    }
    let extensions: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
            .split(';').filter(|e| !e.is_empty()).map(str::to_owned).collect()
    } else {
        Vec::new()
    };
    std::env::split_paths(&std::env::var_os("PATH")?).find_map(|dir| {
        let named = extensions.iter().map(|ext| dir.join(format!("{program}{ext}")));
        let plain = dir.join(program);
        // On Windows a file without an extension (npm's POSIX shim) cannot be started.
        let plain = (!cfg!(windows) || plain.extension().is_some()).then_some(plain);
        named.chain(plain).find(|candidate| candidate.is_file())
    })
}
