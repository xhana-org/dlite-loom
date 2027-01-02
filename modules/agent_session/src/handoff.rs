//! Going on with a conversation under another account: a new agent session there that gets the last turns
//! of the one before. One way for both who ask, the user's switch of account and a relay ([`crate::relay`]).

use crate::accounts::{account_home, at_limit};
use crate::entry::{self, AgentEntry, Turn};
use crate::saved::Meta;
use crate::{Cache, EFFORT, Inner, MODEL, Opening, OptionInfo, Origin, Prompt, Sessions, Setting, Shared, State, WAKE, is_option};
use loom_contract::{AgentError, AgentRuntime, head::HANDOFF};
use std::path::Path;
use std::sync::{Arc, MutexGuard};

/// The most lines a handed-over conversation runs to: the newest turns that fit, whole.
pub(crate) const HANDOFF_LINES: usize = 8000;

/// What fills a refusal's `{detail}` that this module gives: the handoff's line limit.
pub(crate) fn refusal_detail(code: &str) -> Option<String> {
    (code == "TOO_LONG").then(|| HANDOFF_LINES.to_string())
}

/// Where a conversation goes on: an account of any agent, and the settings it opens on there; None keeps
/// the session's own, as on the same agent with nothing picked.
#[derive(Clone, PartialEq, Debug)]
pub(crate) struct Hop {
    pub agent: String,
    pub n: u8,
    pub settings: Option<Vec<Setting>>,
}

impl Hop {
    /// The settings the session opens on after the hop: its own with nothing picked; on the same
    /// agent its own with the picked model and effort in place of its own; on another agent the
    /// picked ones alone, its own being that agent's.
    pub(crate) fn settings_from(&self, meta: &Meta, options: &[OptionInfo]) -> Vec<Setting> {
        let Some(picked) = &self.settings else { return meta.settings.clone() };
        if self.agent != meta.agent {
            return picked.clone();
        }
        let is_model = |id: &str| [MODEL, EFFORT].iter().any(|name| id == *name || options.iter().any(|o| o.id == id && is_option(o, name)));
        meta.settings.iter().filter(|s| !is_model(&s.option)).cloned().chain(picked.iter().cloned()).collect()
    }
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// Has `tab`'s session go on with account `n` of its agent (0: the agent's own): a new agent
    /// session there that keeps the conversation shown, on the same settings. Only between turns:
    /// a turn under way is the account's own work (`RUNNING`). `NO_ACCOUNT` when this computer has
    /// no such account for its agent.
    pub fn switch_account(&self, tab: &str, n: u8) -> Result<(), &'static str> {
        if self.get(tab).is_none() && !self.restore(tab) {
            return Err("NO_SESSION");
        }
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let agent = shared.lock().meta.agent.clone();
        account_home(&self.root, &agent, n)?;
        let spent = at_limit(&self.reset_of, &agent, n);
        let inner = shared.lock();
        if inner.closed {
            return Err("NO_SESSION");
        }
        if inner.meta.account == n {
            return Ok(());
        }
        if matches!(inner.state, State::Running | State::AwaitingPermission | State::Cancelling) {
            return Err("RUNNING");
        }
        let turns = loom_policy::store().handoff_turns();
        let hop = Hop { agent, n, settings: None };
        inner.can_go_over(&self.root, &hop, turns, spent)?;
        self.go_over(&shared, inner, &hop, turns);
        Ok(())
    }

    /// Ends the worker of a session between turns and starts the next where `hop` goes: under the one lock
    /// its caller checked it with.
    pub(crate) fn go_over(&self, shared: &Arc<Shared<R::Handle>>, mut inner: MutexGuard<'_, Inner<R::Handle>>, hop: &Hop, turns: u32) {
        inner.stop_worker();
        let (generation, opening) = inner.switch_to(hop, turns, &self.cache);
        drop(inner);
        self.spawn(shared, generation, opening);
    }
}

impl<H> Inner<H> {
    /// Starts the session over where `hop` goes, keeping its conversation: a new agent session on
    /// that account, of another agent too, opened on the settings it had or those `hop` brings, its
    /// first prompt led by the last `turns` turns. The next worker's generation and opening. Its
    /// worker, if any, is the caller's to end: a worker that switches its own session goes on as
    /// the next one.
    pub(crate) fn switch_to(&mut self, hop: &Hop, turns: u32, cache: &Cache) -> (u64, Opening) {
        // Stopped at its usage limit: the new session goes on from there once it has the conversation.
        if matches!(self.error, Some(AgentError::RateLimited { .. })) && self.queue.is_empty() {
            self.queue.push_back(Prompt { text: WAKE.to_owned(), files: Vec::new(), origin: Origin::Resume });
        }
        self.release();
        self.generation += 1;
        self.state = State::Starting;
        self.error = None;
        self.capabilities = None;
        self.resumed = None;
        self.identity_changed = true;
        self.meta.settings = hop.settings_from(&self.meta, &self.options);
        if self.meta.agent != hop.agent {
            self.meta.agent = hop.agent.clone();
            self.meta.compacts = false;
            self.options = cache.of(&hop.agent);
        }
        self.meta.account = hop.n;
        self.meta.session = None;
        self.meta.briefed = false;
        self.meta.system_brief = false;
        self.meta.handoff = if self.history.turns.is_empty() { 0 } else { turns };
        self.save_meta();
        (self.generation, Opening::Resume(None, self.meta.settings.clone()))
    }

    /// Whether it can go on where `hop` goes, handing over its last `turns` turns: the account is
    /// on this computer (`NO_ACCOUNT`), another agent has a model to run on (`NO_MODEL`), the
    /// account is not at its limit too (`spent`, `EXHAUSTED`: two used-up accounts never hand a
    /// session back and forth), and the turns fit (`TOO_LONG`). Asked before anything changes.
    pub(crate) fn can_go_over(&self, root: &Path, hop: &Hop, turns: u32, spent: bool) -> Result<(), &'static str> {
        account_home(root, &hop.agent, hop.n)?;
        if hop.agent != self.meta.agent && hop.settings.is_none() {
            return Err("NO_MODEL");
        }
        if spent {
            return Err("EXHAUSTED");
        }
        self.last_turns(turns).map(drop).ok_or("TOO_LONG")
    }

    /// In the first prompt of a new agent session that goes on with this conversation, until a turn
    /// with it is answered (`meta.handoff` is cleared then): its
    /// last `meta.handoff` turns as [`entry::HANDOFF`] writes them, as many whole ones as fit in
    /// [`HANDOFF_LINES`]. The markers where agent
    /// sessions began anew are not turns of it.
    pub(crate) fn handoff(&mut self) -> String {
        if self.meta.handoff == 0 {
            return String::new();
        }
        match self.last_turns(self.meta.handoff) {
            Some((lines, kept, of)) if kept > 0 => format!("{HANDOFF}\n\nLast {kept} of {of} turns:\n{}\n\n", lines.join("\n")),
            _ => String::new(),
        }
    }

    /// The newest whole turns of its conversation, at most `asked`, that fit in [`HANDOFF_LINES`]
    /// together: their lines, how many, and of how many there are. `None` when the newest alone runs
    /// past them: never part of a turn, and one with no turn that fits is not handed over (`TOO_LONG`).
    pub(crate) fn last_turns(&self, asked: u32) -> Option<(Vec<String>, usize, usize)> {
        let turns: Vec<&Turn> = self.history.turns.iter().map(|t| &**t)
            .filter(|t| !matches!(t.entries[..], [AgentEntry::NewSession])).collect();
        let mut kept: Vec<Vec<String>> = Vec::new();
        let mut total = 0;
        for turn in turns.iter().rev().take(asked as usize) {
            let mut lines = Vec::new();
            entry::transcript(turn, entry::HANDOFF, &mut lines);
            if total + lines.len() > HANDOFF_LINES {
                break;
            }
            total += lines.len();
            kept.push(lines);
        }
        if kept.is_empty() && !turns.is_empty() && asked > 0 {
            return None;
        }
        Some((kept.iter().rev().flatten().cloned().collect(), kept.len(), turns.len()))
    }
}
