//! The accounts of each agent on this computer: which are here, where each signs in from, and whether one
//! is at its usage limit. Going on with another ([`crate::handoff`]) and going on by itself at the limit
//! ([`crate::relay`]) ask here, and keep no account of their own.

use crate::{ResetCell, Sessions, lock};
use loom_contract::{Account, AgentRuntime};
use loom_storage_io::AppData;
use std::path::{Path, PathBuf};

/// The folder account `n` of `agent` signs in from: None for the agent's own; `NO_ACCOUNT` when
/// this computer has no such account.
pub(crate) fn account_home(root: &Path, agent: &str, n: u8) -> Result<Option<PathBuf>, &'static str> {
    let home = AppData(root.to_path_buf()).account_home(Account { agent, n });
    if home.as_ref().is_none_or(|home| home.is_dir()) { Ok(home) } else { Err("NO_ACCOUNT") }
}

/// Whether account `n` of `agent` is at its usage limit now, as its usage reads (it may read it
/// afresh, so never under a session's lock). False when nothing says so.
pub(crate) fn at_limit(reset_of: &ResetCell, agent: &str, n: u8) -> bool {
    let lookup = lock(reset_of).clone();
    lookup.is_some_and(|reset_of| reset_of(&Account { agent, n }.to_string()).is_some())
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// One more account of `agent`, when its adapter can be pointed at one: a folder of its own
    /// to sign in to. `NO_ACCOUNT` for an agent with its own sign-in only.
    pub fn add_account<'a>(&self, agent: &'a str) -> Result<Account<&'a str>, &'static str> {
        self.providers().iter().find(|p| p.key == agent && p.login.is_some()).ok_or("NO_ACCOUNT")?;
        AppData(self.root.clone()).add_account(agent).ok_or("WRITE")
    }

    /// Removes the account `key` and the sign-in and agent sessions kept in its folder. Never an
    /// agent's own or one not here (`NO_ACCOUNT`), nor the one its agent's new sessions open on
    /// (`DEFAULT`), nor one a session is on, open or saved (`IN_USE`).
    pub fn remove_account(&self, key: &str) -> Result<(), &'static str> {
        let account = Account::from_key(key).filter(|a| a.n > 0).ok_or("NO_ACCOUNT")?;
        let agent = account.agent;
        account_home(&self.root, agent, account.n)?;
        if loom_policy::store().account(agent) == account.n {
            return Err("DEFAULT");
        }
        if self.metas().iter().any(|m| m.agent == agent && m.account == account.n) {
            return Err("IN_USE");
        }
        AppData(self.root.clone()).remove_account(account).map_err(|_| "WRITE")
    }

    /// What a shell gets so that the account `key`'s agent CLI, started where that agent's
    /// adapter runs, signs in there: nothing for an agent's own. None for an account not on this
    /// computer.
    pub fn account_env(&self, key: &str) -> Option<Vec<(String, String)>> {
        let account = Account::from_key(key)?;
        let agent = account.agent;
        let mut env = Vec::new();
        let Some(home) = account_home(&self.root, agent, account.n).ok()? else { return Some(env) };
        self.runtime.account_env(agent, &home, |name, value| env.push((name.to_owned(), value.to_owned())))
            .then_some(env)
    }
}
