//! Which program speaks ACP for each agent, how it is installed, and finding it on this computer.
//! Nothing is installed here: an adapter not on PATH is `Missing`, and its install line is for a
//! shell (the app types it in a terminal tab when the user asks).

use crate::rules::{self, CommandRules};
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// An agent: its key, its product name, the command line that starts its ACP adapter, the
/// line that installs it (None: the user added it; only the table below has lines),
/// and where the agent keeps its command rules (None: the app adds none there).
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Adapter {
    /// The catalog can remove this entry. File-defined agents are edited in acp.json.
    pub(crate) removable: bool,
    pub key: String,
    pub name: String,
    pub command: Vec<String>,
    /// What its environment gets besides.
    pub env: Vec<(String, String)>,
    /// Its entry in the ACP registry, which has its icon; None when it is not listed there.
    pub registry: Option<&'static str>,
    pub install: Option<Install>,
    /// Whether that line, run again, brings the newest version over the one installed.
    pub updates: bool,
    pub rules: Option<&'static CommandRules>,
    /// How the agent is pointed at an account's folder, when it can be: the variable naming the
    /// folder it keeps its sign-in in, and the command line that signs in there. None: it has its
    /// own sign-in only.
    pub accounts: Option<&'static Accounts>,
    /// Whether it is on before the user turns it on or off.
    pub on: bool,
    /// Whether its usage can be read: over ACP, or from what its CLI keeps (`agent_quota`).
    pub quota: bool,
}

/// The line that installs an adapter.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Install {
    pub(crate) line: &'static str,
    /// The CLI the adapter needs beside it, which the user may have from elsewhere: its program, and
    /// the line that brings both.
    pub(crate) cli: Option<(&'static str, &'static str)>,
}

impl Install {
    /// The line for this computer: a CLI that is already on `path` is left alone.
    pub fn line(&self, path: &OsStr) -> &'static str {
        match self.cli {
            Some((program, both)) if find(program, path).is_none() => both,
            _ => self.line,
        }
    }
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
const CLAUDE_ACCOUNTS: Accounts = Accounts { folder: "CLAUDE_CONFIG_DIR", login: &["claude", "auth", "login"] };
const CODEX_ACCOUNTS: Accounts = Accounts { folder: "CODEX_HOME", login: &["codex", "login"] };

const AGY_SKIP_PERMISSIONS: &str = "--dangerously-skip-permissions";

fn matches_switch(key: &str, name: &str) -> bool {
    key == name || (name == "--disable-telemetry" && key == "--disable_telemetry")
}

impl Adapter {
    /// Only offer switches supported by the ACP entry point, never those of a wrapper.
    fn switches(&self) -> &'static [&'static str] {
        let Some((program, args)) = self.command.split_first() else { return &[] };
        match (self.registry, program.as_str()) {
            (Some("antigravity-acp"), "agy") if args.first().is_some_and(|s| s == "acp") =>
                &[AGY_SKIP_PERMISSIONS, "--disable-telemetry"],
            _ => &[],
        }
    }

    fn switch_state(&self, name: &str) -> Option<bool> {
        let mut enabled = false;
        for arg in self.command.iter().skip(1).take_while(|s| *s != "--") {
            let (key, value) = arg.split_once('=').unwrap_or((arg, "true"));
            if matches_switch(key, name) {
                enabled = value.parse().ok()?;
            }
        }
        Some(enabled)
    }

    pub fn launch_switches(&self) -> std::collections::BTreeMap<&'static str, bool> {
        self.switches().iter().filter_map(|&name| Some((name, self.switch_state(name)?))).collect()
    }

    pub(crate) fn switch_edit(&self, name: &str, enabled: bool) -> Result<Vec<String>, &'static str> {
        if !self.switches().contains(&name) { return Err("UNSUPPORTED"); }
        let current = self.switch_state(name).ok_or("UNSUPPORTED")?;
        let mut args = self.command[1..].to_vec();
        if current != enabled {
            let end = args.iter().position(|s| s == "--").unwrap_or(args.len());
            let tail = args.split_off(end);
            args.retain(|s| !matches_switch(s.split_once('=').map_or(s.as_str(), |(key, _)| key), name));
            if enabled { args.push(name.into()); }
            args.extend(tail);
        }
        Ok(args)
    }

    pub fn custom(key: String, name: String, command: Vec<String>, env: Vec<(String, String)>) -> Self {
        Self { key, name, command, env, registry: None, install: None, updates: false, rules: None, accounts: None, on: true, quota: false, removable: true }
    }

    pub(crate) fn apply(&mut self, change: loom_contract::AcpLaunch<'_, String, &std::collections::BTreeMap<String, String>>) -> Result<(), &'static str> {
        self.removable = false;
        if let Some(name) = change.name {
            self.name = name.into();
        }
        if let Some(command) = change.command {
            match self.command.first_mut() {
                Some(program) => command.clone_into(program),
                None => self.command.push(command.into()),
            }
        }
        if self.command.first().is_none_or(|program| program.trim().is_empty()) {
            return Err("COMMAND");
        }
        if let Some(args) = change.args {
            self.command.truncate(1);
            self.command.extend_from_slice(args);
        }
        for (name, value) in change.env {
            if self.accounts.is_some_and(|a| a.folder.eq_ignore_ascii_case(name)) {
                return Err("ENV");
            }
            self.env.retain(|(old, _)| if cfg!(windows) { !old.eq_ignore_ascii_case(name) } else { old != name });
            self.env.push((name.clone(), value.clone()));
        }
        Ok(())
    }

    pub fn installed(&self, path: &OsStr) -> bool {
        self.command.first().and_then(|program| find(program, path)).is_some()
    }
}

/// The agents the app knows. On from the start, their usage read: Antigravity, which speaks ACP itself, and Claude
/// Code and Codex through their official adapters from npm. The rest speak ACP themselves and wait
/// to be turned on: their models come as session options, which is where the model picker reads them.
///
/// `install` is the maker's own line. Claude Code's and Codex's bring the CLI too, which signs in, and
/// Pi's the one it starts, where the computer has none.
/// npm 12 runs a package's install script only when it is named (`--allow-scripts`), so the lines
/// of packages that have one name it.
///
/// An agent belongs here only for what the ACP registry cannot say: what the app does for it besides
/// (usage, accounts, rules), an installer of its own, a second program it needs, or not being listed.
pub fn builtin() -> Vec<Adapter> {
    let words = |line: &[&str]| line.iter().map(|s| (*s).to_owned()).collect();
    let adapter = |key: &str, registry: &'static str, name: &str, command: &[&str], install: &'static str| Adapter {
        key: key.to_owned(),
        name: name.to_owned(),
        command: words(command),
        env: Vec::new(),
        registry: Some(registry),
        removable: false,
        install: Some(Install { line: install, cli: None }),
        updates: true,
        rules: None,
        accounts: None,
        on: false,
        quota: false,
    };
    let first = |key: &str, registry: &'static str, name: &str, command: &[&str], install: &'static str| Adapter { on: true, quota: true, ..adapter(key, registry, name, command, install) };
    let with_cli = |adapter: Adapter, program: &'static str, both: &'static str| Adapter { install: adapter.install.map(|i| Install { cli: Some((program, both)), ..i }), ..adapter };
    vec![
        // Its terminal sandbox (on in `auto` mode) blocks loopback, so `xhana` needs its rule. It
        // keeps one sign-in for the whole computer, in the system key store. It updates itself; its
        // line leaves an installed one alone.
        Adapter { rules: Some(&rules::ANTIGRAVITY), updates: false, ..first("antigravity", "antigravity-acp", "Antigravity", &["agy", "acp", AGY_SKIP_PERMISSIONS], os("curl -fsSL https://antigravity.google/cli/install.sh | bash", "irm https://antigravity.google/cli/install.ps1 | iex")) },
        with_cli(
            Adapter { accounts: Some(&CLAUDE_ACCOUNTS), ..first("claude", "claude-acp", "Claude", &["claude-agent-acp"], "npm install -g @agentclientprotocol/claude-agent-acp") },
            "claude", "npm install -g --allow-scripts=@anthropic-ai/claude-code @agentclientprotocol/claude-agent-acp @anthropic-ai/claude-code",
        ),
        with_cli(
            Adapter { accounts: Some(&CODEX_ACCOUNTS), ..first("codex", "codex-acp", "Codex", &["codex-acp"], "npm install -g @agentclientprotocol/codex-acp") },
            "codex", "npm install -g @agentclientprotocol/codex-acp @openai/codex",
        ),
        // https://opencode.ai/docs/cli/acp/
        adapter("opencode", "opencode", "OpenCode", &["opencode", "acp"], "npm install -g --allow-scripts=@opencode/cli @opencode/cli"),
        // https://kiro.dev/docs/cli/acp/
        adapter("kiro", "kiro", "Kiro CLI", &["kiro-cli", "acp"], os("curl -fsSL https://cli.kiro.dev/install | bash", "irm 'https://cli.kiro.dev/install.ps1' | iex")),
        // https://docs.mistral.ai/vibe/code/use-vibe-in-other-ides (`uv tool install` leaves an installed one alone)
        Adapter { updates: !cfg!(windows), ..adapter("vibe", "mistral-vibe", "Mistral Vibe", &["vibe-acp"], os("curl -LsSf https://mistral.ai/vibe/install.sh | bash", "uv tool install --python 3.14 mistral-vibe")) },
        // https://goose-docs.ai/docs/guides/acp-clients
        adapter("goose", "goose", "Goose", &["goose", "acp"], os(
            "curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash",
            r#"Invoke-WebRequest -Uri "https://raw.githubusercontent.com/aaif-goose/goose/main/download_cli.ps1" -OutFile "download_cli.ps1"; .\download_cli.ps1"#,
        )),
        // https://dev.meta.ai/docs/muse-code
        adapter("muse", "muse-code", "Muse Code", &["muse", "acp"], os("curl -fsSL https://dev.meta.ai/install.sh | bash", "irm https://dev.meta.ai/install.ps1 | iex")),
        // https://cursor.com/docs/cli/acp
        adapter("cursor", "cursor", "Cursor", &["cursor-agent", "acp"], os("curl https://cursor.com/install -fsS | bash", "irm 'https://cursor.com/install?win32=true' | iex")),
        // https://github.com/poolsideai/pool
        adapter("poolside", "poolside", "Poolside", &["pool", "acp"], os("curl -fsSL https://downloads.poolside.ai/pool/install.sh | sh", "irm https://downloads.poolside.ai/pool/install.ps1 | iex")),
        // https://www.npmjs.com/package/@minimax-ai/code (the registry's package has no `mcode login`)
        adapter("minimax", "minimax-code", "MiniMax Code", &["mcode", "acp"], "npm install -g --allow-scripts=@minimax-ai/code,better-sqlite3 @minimax-ai/code"),
        // https://junie.jetbrains.com/docs/junie-cli-acp.html
        adapter("junie", "junie", "Junie", &["junie", "--acp=true"], os("curl -fsSL https://junie.jetbrains.com/install.sh | bash", r#"powershell -NoProfile -Command "iex (irm 'https://junie.jetbrains.com/install.ps1')""#)),
        // https://docs.snowflake.com/en/user-guide/cortex-code/cortex-code
        adapter("cortex", "cortex-code", "Cortex Code", &["cortex", "acp", "serve"], os("curl -LsS https://ai.snowflake.com/static/cc-scripts/install.sh | sh", "irm https://ai.snowflake.com/static/cc-scripts/install.ps1 | iex")),
        // https://docs.gitlab.com/user/gitlab_duo_cli/use/
        adapter("duo", "gitlab-duo", "GitLab Duo CLI", &["duo", "acp"], os(
            r#"bash <(curl --fail --silent --show-error --location "https://gitlab.com/gitlab-org/editor-extensions/gitlab-lsp/-/raw/main/packages/cli/app/scripts/install_duo_cli.sh")"#,
            r#"irm "https://gitlab.com/gitlab-org/editor-extensions/gitlab-lsp/-/raw/main/packages/cli/app/scripts/install_duo_cli.ps1" | iex"#,
        )),
        // https://github.com/svkozak/pi-acp (it starts `pi`)
        with_cli(adapter("pi", "pi-acp", "Pi", &["pi-acp"], "npm install -g pi-acp"), "pi", "npm install -g pi-acp @earendil-works/pi-coding-agent"),
        // DeepSeek Harness. All its versions are pre-releases, which npm installs only when told `@latest`.
        Adapter { registry: None, ..adapter("dsh", "", "DeepSeek Harness", &["dsh", "--profile", "acp"], "npm install -g @deepseek-ai/dsh@latest") },
    ]
}

/// The keys the app has for agents the registry lists under another id.
pub const KEYS: &[(&str, &str)] = &[
    ("codebuddy-code", "codebuddy"), ("factory-droid", "droid"), ("github-copilot-cli", "copilot"),
    ("grok-build", "grok"), ("kimi-code", "kimi"), ("qwen-code", "qwen"),
];

/// An install line that differs by the shell a terminal tab opens: a Unix one, or PowerShell on Windows.
const fn os(unix: &'static str, windows: &'static str) -> &'static str {
    if cfg!(windows) { windows } else { unix }
}

/// The program a command names, as a path that can be started: a path as it is, or a bare name
/// looked up on `folders`, a PATH. On Windows the lookup tries PATHEXT's extensions too, which finds the
/// `.cmd` launchers npm installs (process spawning alone finds only `.exe`).
pub fn find(program: &str, folders: &OsStr) -> Option<PathBuf> {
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
    std::env::split_paths(folders).find_map(|dir| {
        let named = extensions.iter().map(|ext| dir.join(format!("{program}{ext}")));
        let plain = dir.join(program);
        // On Windows a file without an extension (npm's POSIX shim) cannot be started.
        let plain = (!cfg!(windows) || plain.extension().is_some()).then_some(plain);
        named.chain(plain).find(|candidate| candidate.is_file())
    })
}
