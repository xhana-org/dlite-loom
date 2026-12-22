//! Which program speaks ACP for each agent, how it is installed, and finding it on this computer.
//! Nothing is installed here: an adapter not on PATH is `Missing`, and its install command is
//! for the user to run (the app runs it in a terminal tab when asked).

use crate::rules::{self, CommandRules};
use loom_contract::{Agent, Runtime};
use std::path::{Path, PathBuf};

/// An agent: its key, its product name, the command line that starts its ACP adapter, the
/// command line that installs the adapter (empty when the app has none to give), and where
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
    /// What its own model IDs start with (`claude-`): a model ID typed with no agent picked is asked
    /// of this one. None: they have no start of their own.
    pub models: Option<&'static str>,
    /// Whether the model picker shows it before the user turns it on or off.
    pub shown: bool,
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

/// The agents the app knows. Shown from the start: Antigravity, which speaks ACP itself, and Claude
/// Code and Codex through their official adapters from npm. The rest speak ACP themselves and wait
/// to be turned on: each one's own documentation has the command and says its models come as
/// session options, which is where the model picker reads them.
pub fn builtin() -> Vec<Adapter> {
    let words = |line: &[&str]| line.iter().map(|s| (*s).to_owned()).collect();
    let adapter = |key: &str, name: &str, models: Option<&'static str>, command: &[&str], install: &[&str]| Adapter {
        key: key.to_owned(),
        name: name.to_owned(),
        command: words(command),
        install: words(install),
        rules: None,
        accounts: None,
        models,
        shown: false,
    };
    let first = |agent: Agent, models: &'static str, command: &[&str], install: &[&str]| Adapter { shown: true, ..adapter(agent.key(), agent.name(), Some(models), command, install) };
    vec![
        // Its terminal sandbox (on in `auto` mode) blocks loopback, so `xhana` needs its rule. It
        // keeps one sign-in for the whole computer, in the system key store.
        Adapter { rules: Some(&rules::ANTIGRAVITY), ..first(Agent::Antigravity, "gemini-", &["agy", "acp"], &[]) },
        Adapter { accounts: Some(&CLAUDE_ACCOUNTS), ..first(Agent::Claude, "claude-", &["claude-agent-acp"], &["npm", "install", "-g", "@agentclientprotocol/claude-agent-acp"]) },
        Adapter { accounts: Some(&CODEX_ACCOUNTS), ..first(Agent::Codex, "gpt-", &["codex-acp"], &["npm", "install", "-g", "@agentclientprotocol/codex-acp"]) },
        // https://opencode.ai/docs/cli/acp/
        adapter("opencode", "OpenCode", None, &["opencode", "acp"], &["npm", "install", "-g", "@opencode/cli"]),
        // https://docs.grok.com/build/cli/headless-scripting#acp
        adapter("grok", "Grok Build", Some("grok-"), &["grok", "agent", "stdio"], &[]),
        // https://moonshotai.github.io/kimi-code/en/reference/kimi-acp.html
        adapter("kimi", "Kimi Code", None, &["kimi", "acp"], &["npm", "install", "-g", "@moonshot-ai/kimi-code"]),
        // https://kiro.dev/docs/cli/acp/
        adapter("kiro", "Kiro CLI", None, &["kiro-cli", "acp"], &[]),
        // https://docs.mistral.ai/vibe/code/use-vibe-in-other-ides
        adapter("vibe", "Mistral Vibe", None, &["vibe-acp"], &[]),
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
