//! Relay: where a session goes on by itself when its account stops at its usage limit. What is its own is
//! when and where to; the accounts are [`crate::accounts`]' and going on there is [`crate::handoff`]'s.

use crate::accounts::at_limit;
use crate::entry::History;
use crate::handoff::Hop;
use crate::saved::Meta;
use crate::{Inner, OptionInfo, Opening, Origin, Prompt, Sessions, Setting, Shared, State, Ties, WAKE, lock, model_settings, spawn, split_rest, talk};
use loom_contract::{Account, AgentError, AgentRuntime};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

/// A relay at the usage limit as set for one session: where it goes on, as a relay target word
/// (`read_target`; None: nowhere), and how many of its last turns the new agent session
/// there gets (None: the settings').
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
pub(crate) struct Relay {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turns: Option<u32>,
}

/// What became of a session whose turn ended.
pub(crate) enum Relayed {
    /// It goes on in a new tab, this one left as it stopped.
    Beside,
    /// It goes on here: its next worker, none when the session moved on meanwhile.
    Here(Option<(u64, Opening)>),
    /// It stays. Why the relay set for it could not run, when one was due.
    Stays(Option<&'static str>),
}

/// A relay target as written (`agents.relayTarget`, `xhana relay`): an account key, then the model
/// and effort picked to run on there as the rest of a model key of that account's agent
/// (`codex:1/gpt-5/high`). The account and the picked model's settings; None when the first part
/// is no account key.
pub(crate) fn read_target<'a>(word: &'a str, options: &BTreeMap<String, Vec<OptionInfo>>) -> Option<(Account<&'a str>, Option<Vec<Setting>>)> {
    let (account, rest) = word.trim().split_once('/').map_or((word.trim(), None), |(a, r)| (a, Some(r)));
    let account = Account::from_key(account)?;
    let picked = rest.and_then(|rest| split_rest(account.agent, rest, options)).map(|(m, e)| model_settings(m, e));
    Some((account, picked))
}

/// Where a relayed session goes on (`agents.relaySession`).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Continuation {
    /// In its own tab: the tab's next agent session is on the other account.
    Here,
    /// In a new tab beside it, the old tab left as it stopped, its agent session still its own.
    Beside,
}

impl Continuation {
    fn chosen() -> Self {
        if loom_policy::store().relay_session() == loom_policy::RELAY_NEW { Continuation::Beside } else { Continuation::Here }
    }
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// Sets where `tab`'s session goes on when its account stops at its usage limit. One stopped
    /// there now goes on at once: true when it did, else why it could not (`NO_ACCOUNT`,
    /// `NO_MODEL`, `EXHAUSTED`, `TOO_LONG`), the relay kept as set.
    pub(crate) fn set_relay(&self, tab: &str, relay: Relay) -> Result<bool, &'static str> {
        if self.get(tab).is_none() && !self.restore(tab) {
            return Err("NO_SESSION");
        }
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let target = relay.target.as_deref().and_then(|word| read_target(word, &BTreeMap::new())).map(|(a, _)| a);
        let spent = target.is_some_and(|a| at_limit(&self.reset_of, a.agent, a.n));
        let mut inner = shared.lock();
        if inner.closed {
            return Err("NO_SESSION");
        }
        inner.meta.relay = Some(relay);
        inner.save_meta();
        let Some((hop, turns)) = inner.due_relay(&shared.ties, spent).transpose()? else {
            drop(inner);
            shared.changed();
            return Ok(false);
        };
        self.go_over(&shared, inner, &hop, turns);
        Ok(true)
    }
}

impl<H> Inner<H> {
    /// Where it would go on at its usage limit, and how many turns it hands over, as its group's
    /// root set it, else as the settings say. Another agent runs on the model picked with the
    /// account, else on the first model its role's model node checks on that agent; none found
    /// leaves the hop without settings (`NO_MODEL`). None with relay off here, or no target but
    /// the account it is on.
    fn relay_target(&self, ties: &Ties<H>) -> Option<(Hop, u32)> {
        let store = loom_policy::store();
        if !store.relay() {
            return None;
        }
        let set = self.meta.relay.as_ref();
        let word = match set {
            Some(relay) => relay.target.clone(),
            None => store.relay_target(&self.meta.agent),
        }?;
        let options = ties.cache.all();
        let (account, picked) = read_target(&word, &options)?;
        let agent = account.agent;
        if agent == self.meta.agent && account.n == self.meta.account {
            return None;
        }
        let role_model = || {
            let seat = self.meta.seat.as_ref()?;
            let mut wiring = talk::wiring(&ties.groups, &seat.preset)?;
            wiring.models.remove(&seat.role)?.into_iter().find_map(|m| {
                let rest = m.strip_prefix(agent)?.strip_prefix('/')?;
                split_rest(agent, rest, &options).map(|(model, effort)| model_settings(model, effort))
            })
        };
        let settings = picked.or_else(|| if agent == self.meta.agent { None } else { role_model() });
        let turns = set.and_then(|r| r.turns).unwrap_or_else(|| store.handoff_turns());
        Some((Hop { agent: agent.to_owned(), n: account.n, settings }, turns))
    }

    /// The relay due now, its account stopped at its usage limit between turns: where it goes on,
    /// or why it cannot. `spent`: whether the account it goes to is at its limit too, read before.
    fn due_relay(&self, ties: &Ties<H>, spent: bool) -> Option<Result<(Hop, u32), &'static str>> {
        let (hop, turns) = self.relay_target(ties).filter(|_| self.limited())?;
        Some(self.can_go_over(&ties.root, &hop, turns, spent).map(|()| (hop, turns)))
    }

    /// Stopped at its usage limit, between turns.
    fn limited(&self) -> bool {
        matches!(self.error, Some(AgentError::RateLimited { .. })) && self.state == State::Idle
    }
}

/// After a turn of worker `generation`: a session stopped at its usage limit goes on with the account set
/// for it, here or in a new tab beside this one. A seat goes on here: its group talks to it. One whose
/// relay cannot run stays as with none.
pub(crate) async fn at_stop<R>(runtime: &Arc<R>, shared: &Arc<Shared<R::Handle>>, generation: u64) -> Relayed
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    // Whether the account it would go to is at its limit too: its usage read with no lock held.
    let target = shared.with(generation, |i| i.relay_target(&shared.ties).filter(|_| i.limited()).map(|(hop, _)| (hop.agent, hop.n))).flatten();
    let spent = match target {
        Some((agent, n)) => {
            let reset_of = shared.ties.reset_of.clone();
            tokio::task::spawn_blocking(move || at_limit(&reset_of, &agent, n)).await.unwrap_or(false)
        }
        None => false,
    };
    let due = shared.with(generation, |i| {
        i.due_relay(&shared.ties, spent).map(|due| due.map(|(hop, turns)| (hop, turns, i.meta.binding.is_none() && Continuation::chosen() == Continuation::Beside)))
    }).flatten();
    match due {
        Some(Ok((hop, turns, true))) if fork(runtime, shared, &hop, turns) => Relayed::Beside,
        // No room for a new tab: it goes on here all the same.
        Some(Ok((hop, turns, _))) => {
            let next = shared.with(generation, |i| i.switch_to(&hop, turns, &shared.ties.cache));
            shared.changed();
            Relayed::Here(next)
        }
        Some(Err(code)) => Relayed::Stays(Some(code)),
        None => Relayed::Stays(None),
    }
}

/// Opens a new tab beside `shared`'s that goes on with its conversation: a new agent session where
/// `hop` goes, given its last `turns` turns, woken to go on. `shared` stays as it stopped. False
/// when the sidebar has no room for the tab.
pub(crate) fn fork<R>(runtime: &Arc<R>, shared: &Arc<Shared<R::Handle>>, hop: &Hop, turns: u32) -> bool
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    let Some(places) = lock(&shared.ties.places).clone() else { return false };
    let Some(tabs) = shared.ties.tabs.upgrade() else { return false };
    let Ok(tab) = places.new_tab(&shared.tab) else { return false };
    let (meta, turns) = {
        let mut inner = shared.lock();
        inner.save_meta();
        let settings = hop.settings_from(&inner.meta, &inner.options);
        let meta = Meta { agent: hop.agent.clone(), account: hop.n, settings, relay: None, session: None, epoch: 0, briefed: false, system_brief: false, handoff: turns, questions: Vec::new(), asked: 0, context: None, compacts: false, ..inner.meta.clone() };
        (meta, inner.history.turns.iter().map(|t| (**t).clone()).collect::<Vec<_>>())
    };
    let opening = Opening::Resume(None, meta.settings.clone());
    let agent = meta.agent.clone();
    let next = shared.sibling(&tab, meta, History::restore(0, turns));
    let generation = {
        let mut guard = next.lock();
        let inner = &mut *guard;
        if let Some(saved) = &mut inner.saved {
            let result = saved.rewrite(inner.history.turns.iter().map(|t| &**t)).and_then(|()| saved.meta(&inner.meta));
            inner.saving(result);
        }
        inner.options = shared.ties.cache.of(&agent);
        inner.queue.push_back(Prompt { text: WAKE.to_owned(), files: Vec::new(), origin: Origin::Resume });
        inner.generation
    };
    lock(&tabs).insert(tab, next.clone());
    spawn(runtime, &next, generation, opening);
    true
}
