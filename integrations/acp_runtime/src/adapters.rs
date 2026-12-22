//! Which program speaks ACP for each agent, how it is installed, and finding it on this computer.
//! Nothing is installed here: an adapter not on PATH is `Missing`, and its install command is
//! for the user to run (the app runs it in a terminal tab when asked).

use crate::rules::{self, CommandRules};
use loom_contract::{Agent, Runtime};
use std::path::{Path, PathBuf};

/// An agent: its key, its product name, the command line that starts its ACP adapter, the
/// command line that installs the adapter (empty when it comes with the agent itself), and where
/// the agent keeps its command rules (None: the app adds none there).
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Adapter {
    pub key: String,
    pub name: String,
    pub command: Vec<String>,
    pub install: Vec<String>,
    pub rules: Option<&'static CommandRules>,
    /// How the agent is pointed at an account's folder, when it can be: the variable naming the
    /// folder it keeps its sign-in in, and the command line that signs in there. None: it has its
    /// own sign-in only.
    pub accounts: Option<&'static Accounts>,
}

/// How an agent takes more than one account.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Accounts {
    /// The variable its CLI reads the folder of its sign-in, settings and sessions from.
    pub folder: &'static str,
    /// What signs in, typed in a terminal whose environment points at the folder.
    pub login: &'static [&'static str],
}

/// Claude Code keeps everything of a sign-in under its account folder. Signing in is a command of its
/// own: `claude` alone opens on a sign-in that has run out without asking for a new one.
const CLAUDE_ACCOUNTS: Accounts = Accounts { folder: folder_of(Agent::Claude), login: &["claude", "auth", "login"] };
const CODEX_ACCOUNTS: Accounts = Accounts { folder: folder_of(Agent::Codex), login: &["codex", "login"] };

/// The account folder variable of an agent that has one ([`Agent::account_folder`]).
const fn folder_of(agent: Agent) -> &'static str {
    match agent.account_folder() {
        Some(var) => var,
        None => panic!("an agent with one sign-in has no account folder"),
    }
}

impl Adapter {
    /// The command line this computer starts: the adapter's, wrapped as `runtime` starts it.
    pub(crate) fn line(&self, runtime: Runtime) -> Vec<String> {
        crate::runtime::row(runtime).wrap.iter().map(|w| (*w).to_owned()).chain(self.command.iter().cloned()).collect()
    }

    /// The command line that signs in to an account of it, wrapped as `runtime` starts it.
    pub fn login(&self, runtime: Runtime) -> Option<Vec<String>> {
        let login = self.accounts?.login.iter().map(|w| (*w).to_owned());
        Some(crate::runtime::row(runtime).wrap.iter().map(|w| (*w).to_owned()).chain(login).collect())
    }

    /// Whether the program that starts it in `runtime` is on this computer now.
    pub fn installed(&self, runtime: Runtime) -> bool {
        crate::runtime::offered(runtime) && self.line(runtime).first().and_then(|program| find(program)).is_some()
    }
}

/// The agents that come with the app: Antigravity speaks ACP itself; Claude Code and Codex
/// through their official adapters from npm.
pub fn builtin() -> Vec<Adapter> {
    let words = |line: &[&str]| line.iter().map(|s| (*s).to_owned()).collect();
    let adapter = |agent: Agent, command: &[&str], install: &[&str], rules: Option<&'static CommandRules>, accounts: Option<&'static Accounts>| Adapter {
        key: agent.key().to_owned(),
        name: agent.name().to_owned(),
        command: words(command),
        install: words(install),
        rules,
        accounts,
    };
    vec![
        // Its terminal sandbox (on in `auto` mode) blocks loopback, so `xhana` needs its rule. It
        // keeps one sign-in for the whole computer, in the system key store.
        adapter(Agent::Antigravity, &["agy", "acp"], &[], Some(&rules::ANTIGRAVITY), None),
        adapter(Agent::Claude, &["claude-agent-acp"], &["npm", "install", "-g", "@agentclientprotocol/claude-agent-acp"], None, Some(&CLAUDE_ACCOUNTS)),
        adapter(Agent::Codex, &["codex-acp"], &["npm", "install", "-g", "@agentclientprotocol/codex-acp"], None, Some(&CODEX_ACCOUNTS)),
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
