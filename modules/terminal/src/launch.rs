//! Starting an agent CLI with the provider, model and effort picked in chat, and switching a
//! running one with its own commands. The built-in list is `assets/agent-launch.json`; users add
//! providers and models themselves (`CustomAgents`), so a new model needs no app update.
use loom_contract::Agent;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, VecDeque},
    sync::OnceLock,
    time::{Duration, Instant},
};

const BUNDLED: &str = include_str!("../assets/agent-launch.json");
const MAX_PROVIDERS: usize = 32;
const MAX_MODELS: usize = 64;
const MAX_EFFORTS: usize = 32;
const MAX_RECENT: usize = 16;
/// A custom provider takes its model the way most agent CLIs do; its effort is unknown.
const CUSTOM_MODEL_ARGS: [&str; 2] = ["--model", "{}"];

#[derive(Deserialize)]
struct Bundled {
    version: u32,
    agents: Vec<AgentData>,
}

#[derive(Deserialize)]
struct AgentData {
    key: String,
    /// Arguments every launch from the picker gets, before the model and effort.
    #[serde(default)]
    args: Vec<String>,
    /// Environment the shell starts with, so the agent behaves the same when typed by hand.
    #[serde(default)]
    env: std::collections::BTreeMap<String, String>,
    /// Launch arguments; `{}` is replaced by the value.
    #[serde(default)]
    model: Vec<String>,
    #[serde(default)]
    effort: Vec<String>,
    /// The CLI's own in-session command; `{}` is replaced by the value.
    #[serde(default)]
    switch_model: Option<String>,
    #[serde(default)]
    switch_effort: Option<String>,
    /// The CLI's key that shows the details of its tool calls (what was read, what ran), as
    /// `ctrl+<letter>`. The same key hides them again.
    #[serde(default)]
    expand: Option<String>,
    /// Effort levels for a model that does not list its own (custom models included).
    #[serde(default)]
    efforts: Vec<String>,
    #[serde(default)]
    models: Vec<ModelData>,
}

#[derive(Deserialize)]
struct ModelData {
    id: String,
    #[serde(default)]
    efforts: Option<Vec<String>>,
}

impl AgentData {
    fn efforts_of(&self, model: &str) -> &[String] {
        if self.effort.is_empty() {
            return &[];
        }
        self.models
            .iter()
            .find(|m| m.id == model)
            .and_then(|m| m.efforts.as_deref())
            .unwrap_or(&self.efforts)
    }
    fn valid(&self) -> bool {
        let template = |args: &[String]| args.iter().all(|a| !a.is_empty() && a.len() <= 128);
        let name = |k: &str| !k.is_empty() && k.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
        template(&self.model)
            && self.expand.as_deref().is_none_or(|key| key_of(key).is_some())
            && template(&self.effort)
            && template(&self.args)
            && self.env.iter().all(|(k, v)| name(k) && v.len() <= 128 && !v.contains('\0'))
            && self.efforts.iter().all(|e| plain(e))
            && self.models.iter().all(|m| {
                plain(&m.id) && m.efforts.as_ref().is_none_or(|list| list.iter().all(|e| plain(e)))
            })
    }
}

fn bundled() -> &'static [(Agent, AgentData)] {
    static DATA: OnceLock<Vec<(Agent, AgentData)>> = OnceLock::new();
    DATA.get_or_init(|| {
        let Ok(file) = serde_json::from_str::<Bundled>(BUNDLED) else {
            return Vec::new();
        };
        if file.version != 1 {
            return Vec::new();
        }
        file.agents
            .into_iter()
            .filter(AgentData::valid)
            .filter_map(|data| Some((Agent::from_key(&data.key)?, data)))
            .collect()
    })
}

/// Environment variables declared by the bundled agents for the local shell.
pub fn shell_env() -> Vec<(String, String)> {
    bundled()
        .iter()
        .flat_map(|(_, data)| data.env.iter().map(|(k, v)| (k.clone(), v.clone())))
        .collect()
}

fn key_of(key: &str) -> Option<crate::Input> {
    let letter = key.strip_prefix("ctrl+")?;
    (letter.len() == 1 && letter.bytes().all(|b| b.is_ascii_lowercase())).then(|| crate::Input::Key {
        key: letter.to_owned(),
        shift: false,
        ctrl: true,
        alt: false,
    })
}

/// The key that shows a running agent's tool details, when its launch entry names one.
pub(crate) fn expand_key(provider: &str) -> Option<crate::Input> {
    builtin(provider)?.expand.as_deref().and_then(key_of)
}

fn builtin(key: &str) -> Option<&'static AgentData> {
    let agent = Agent::from_key(key)?;
    bundled().iter().find(|(a, _)| *a == agent).map(|(_, data)| data)
}

/// A value that goes onto a command line as one word in every shell the terminal starts
/// (PowerShell, POSIX shells, fish) without quoting, and never reads as a flag.
pub(crate) fn plain(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && !value.starts_with('-')
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ':' | '/'))
}

fn fill<'a>(template: impl IntoIterator<Item = &'a str>, value: &str) -> impl Iterator<Item = String> {
    template.into_iter().map(move |part| part.replace("{}", value))
}

/// What the user picked in chat. Empty `model` or `effort` leaves it to the CLI's own setting.
#[derive(Clone, Default, Debug, PartialEq, Serialize, Deserialize)]
pub struct Choice {
    pub provider: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub effort: String,
}

impl Choice {
    /// Checks the choice and returns the command line that starts it.
    pub(crate) fn command(&self) -> super::Result<String> {
        self.command_with(None)
    }

    pub(crate) fn command_with(&self, custom: Option<&CustomAgents>) -> super::Result<String> {
        let mut words: Vec<String> = Vec::new();
        if !self.model.is_empty() && !plain(&self.model) {
            return Err("choice");
        }
        match builtin(&self.provider) {
            Some(data) => {
                let agent = Agent::from_key(&self.provider).ok_or("choice")?;
                words.push(agent.launchers()[0].to_owned());
                words.extend(data.args.iter().cloned());
                if !self.model.is_empty() {
                    words.extend(fill(data.model.iter().map(String::as_str), &self.model));
                }
                if !self.effort.is_empty() {
                    if self.model.is_empty() || data.effort.is_empty() || !plain(&self.effort)
                        || !(data.efforts_of(&self.model).contains(&self.effort)
                            || custom.is_some_and(|saved| saved.levels(&self.provider, &self.model).contains(&self.effort)))
                    {
                        return Err("choice");
                    }
                    words.extend(fill(data.effort.iter().map(String::as_str), &self.effort));
                }
            }
            None => {
                if !custom_command(&self.provider) || !self.effort.is_empty() {
                    return Err("choice");
                }
                words.push(self.provider.clone());
                if !self.model.is_empty() {
                    words.extend(fill(CUSTOM_MODEL_ARGS, &self.model));
                }
            }
        }
        Ok(words.join(" "))
    }

    /// The in-session commands that turn a running `self` into `next`, or `None` when the CLI
    /// cannot make every part of that change itself.
    #[cfg(test)]
    pub(crate) fn switches(&self, next: &Choice) -> Option<Vec<String>> {
        Some(self.switch_lines(next)?.into_iter().map(|line| line.text).collect())
    }

    /// The same commands, each with the choice the agent runs once that command is in.
    pub(crate) fn switch_lines(&self, next: &Choice) -> Option<Vec<Line>> {
        if self.provider != next.provider {
            return None;
        }
        let data = builtin(&next.provider)?;
        let mut lines = Vec::new();
        let mut now = self.clone();
        if self.model != next.model {
            if !plain(&next.model) {
                return None;
            }
            now.model.clone_from(&next.model);
            lines.push(Line::switch(data.switch_model.as_deref()?.replace("{}", &next.model), &now));
        }
        if self.effort != next.effort {
            if !plain(&next.effort) {
                return None;
            }
            now.effort.clone_from(&next.effort);
            lines.push(Line::switch(data.switch_effort.as_deref()?.replace("{}", &next.effort), &now));
        }
        Some(lines)
    }
}

/// A command the user names as their own provider: one plain word that is not a built-in agent.
fn custom_command(command: &str) -> bool {
    plain(command) && Agent::from_key(command).is_none() && Agent::from_command(command).is_none()
}

/// Providers and models the user typed in, and the last choice; saved in the app data folder.
#[derive(Default, Serialize, Deserialize)]
pub struct CustomAgents {
    #[serde(default)]
    providers: Vec<String>,
    /// Extra models per provider key (a built-in agent's key or a custom command).
    #[serde(default)]
    models: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    efforts: BTreeMap<String, BTreeMap<String, Vec<String>>>,
    /// Choices agents were started with, most recent first.
    #[serde(default)]
    recent: Vec<Choice>,
}

/// A provider (`model: None`) or a model for a provider, as typed in chat.
#[derive(Deserialize)]
pub struct CustomEntry {
    pub provider: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
}

impl CustomAgents {
    fn levels(&self, provider: &str, model: &str) -> &[String] {
        self.efforts.get(provider).and_then(|models| models.get(model)).map(Vec::as_slice).unwrap_or_default()
    }

    fn has_provider(&self, key: &str) -> bool {
        builtin(key).is_some() || self.providers.iter().any(|p| p == key)
    }

    pub fn add(&mut self, entry: &CustomEntry) -> super::Result<()> {
        let key = entry.provider.trim();
        let effort = entry.effort.as_deref().map(str::trim);
        if effort.is_some() && entry.model.is_none() {
            return Err("choice");
        }
        match entry.model.as_deref().map(str::trim) {
            None => {
                if self.has_provider(key) {
                    return Ok(());
                }
                if !custom_command(key) {
                    return Err("choice");
                }
                if self.providers.len() >= MAX_PROVIDERS {
                    return Err("busy");
                }
                self.providers.push(key.to_owned());
            }
            Some(model) => {
                if !self.has_provider(key) || !plain(model) {
                    return Err("choice");
                }
                if let Some(level) = effort {
                    let data = builtin(key).ok_or("choice")?;
                    if !plain(level) || data.effort.is_empty() {
                        return Err("choice");
                    }
                    let levels = self.levels(key, model);
                    if levels.iter().any(|e| e == level) {
                        return Ok(());
                    }
                    if levels.len() >= MAX_EFFORTS {
                        return Err("busy");
                    }
                }
                let list = self.models.entry(key.to_owned()).or_default();
                if !list.iter().any(|m| m == model) {
                    if list.len() >= MAX_MODELS {
                        return Err("busy");
                    }
                    list.push(model.to_owned());
                }
                if let Some(level) = effort {
                    self.efforts.entry(key.to_owned()).or_default()
                        .entry(model.to_owned()).or_default().push(level.to_owned());
                }
            }
        }
        Ok(())
    }

    pub fn remove(&mut self, entry: &CustomEntry) {
        match entry.model.as_deref() {
            None => {
                self.providers.retain(|p| *p != entry.provider);
                self.models.remove(&entry.provider);
                self.efforts.remove(&entry.provider);
            }
            Some(model) => {
                if let Some(models) = self.efforts.get_mut(&entry.provider) {
                    if let Some(level) = &entry.effort {
                        if let Some(levels) = models.get_mut(model) {
                            levels.retain(|e| e != level);
                        }
                        return;
                    }
                    models.remove(model);
                }
                if let Some(list) = self.models.get_mut(&entry.provider) {
                    list.retain(|m| m != model);
                    if list.is_empty() {
                        self.models.remove(&entry.provider);
                    }
                }
            }
        }
        let saved = std::mem::take(&mut self.recent);
        self.recent = saved.into_iter().filter(|c| self.usable(c)).collect();
    }

    fn usable(&self, choice: &Choice) -> bool {
        self.has_provider(&choice.provider) && choice.command_with(Some(self)).is_ok()
    }

    /// Puts a choice an agent was started with at the head of the recent list.
    pub fn choose(&mut self, choice: Choice) -> super::Result<()> {
        if !self.usable(&choice) {
            return Err("choice");
        }
        self.recent.retain(|c| *c != choice);
        self.recent.insert(0, choice);
        self.recent.truncate(MAX_RECENT);
        Ok(())
    }

    /// The dropdown data: built-in agents first, then custom providers, each with built-in
    /// models first and custom ones after.
    pub fn catalog(&self) -> Catalog {
        let extra = |key: &str, efforts: &[String]| -> Vec<Model> {
            self.models
                .get(key)
                .into_iter()
                .flatten()
                .filter(|id| plain(id) && !builtin(key).is_some_and(|d| d.models.iter().any(|m| m.id == **id)))
                .map(|id| Model {
                    id: id.clone(),
                    efforts: efforts.to_vec(),
                    custom_efforts: Vec::new(),
                    custom: true,
                })
                .collect()
        };
        let mut providers: Vec<Provider> = bundled()
            .iter()
            .map(|(agent, data)| {
                let mut models: Vec<Model> = data
                    .models
                    .iter()
                    .map(|m| Model {
                        id: m.id.clone(),
                        efforts: data.efforts_of(&m.id).to_vec(),
                        custom: false,
                        custom_efforts: Vec::new(),
                    })
                    .collect();
                let common = if data.effort.is_empty() { &[][..] } else { &data.efforts[..] };
                models.extend(extra(agent.key(), common));
                Provider {
                    key: agent.key().to_owned(),
                    name: agent.name().to_owned(),
                    custom: false,
                    effort: !data.effort.is_empty(),
                    efforts: common.to_vec(),
                    switch_model: data.switch_model.is_some(),
                    switch_effort: data.switch_effort.is_some(),
                    models,
                }
            })
            .collect();
        providers.extend(self.providers.iter().filter(|p| custom_command(p)).map(|key| Provider {
            key: key.clone(),
            name: key.clone(),
            custom: true,
            effort: false,
            efforts: Vec::new(),
            switch_model: false,
            switch_effort: false,
            models: extra(key, &[]),
        }));
        for provider in &mut providers {
            for model in &mut provider.models {
                model.custom |= self.models.get(&provider.key).is_some_and(|ids| ids.contains(&model.id));
                for level in self.levels(&provider.key, &model.id) {
                    if provider.effort && plain(level) && !model.efforts.contains(level) {
                        model.efforts.push(level.clone());
                        model.custom_efforts.push(level.clone());
                    }
                }
            }
        }
        let recent = self.recent.iter().filter(|c| self.usable(c)).cloned().collect();
        Catalog { providers, recent }
    }
}

#[derive(Serialize)]
pub struct Catalog {
    providers: Vec<Provider>,
    /// Choices agents were started with, most recent first.
    recent: Vec<Choice>,
}

#[derive(Serialize)]
struct Provider {
    key: String,
    name: String,
    custom: bool,
    /// Whether the CLI takes an effort level at all.
    effort: bool,
    /// Effort levels for a model the list does not name (one the running agent reported).
    efforts: Vec<String>,
    /// Whether a running session can change model or effort with its own command.
    switch_model: bool,
    switch_effort: bool,
    models: Vec<Model>,
}

#[derive(Serialize)]
struct Model {
    id: String,
    custom_efforts: Vec<String>,
    efforts: Vec<String>,
    custom: bool,
}

/// A line waiting for the agent's editor.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Line {
    pub text: String,
    /// For a switch command, the choice the agent runs once it is in; `None` for a prompt.
    pub then: Option<Choice>,
}

impl Line {
    pub fn prompt(text: String) -> Self {
        Self { text, then: None }
    }
    fn switch(text: String, then: &Choice) -> Self {
        Self { text, then: Some(then.clone()) }
    }
}

/// Lines waiting for the agent's editor: the first prompt after a launch, or the switch
/// commands and the prompt for a running session. A prompt goes once the editor is empty; a
/// switch command also waits until the screen has been still for `QUIET`, so it never lands in
/// the middle of the agent's work.
#[derive(Default)]
pub(crate) struct Queue {
    items: VecDeque<Line>,
    not_before: Option<Instant>,
    deadline: Option<Instant>,
    /// Prompts the queue gave up on, for the user to send again.
    lost: Vec<String>,
}

/// Time to let the agent take the previous line before the next one is typed.
const GAP: Duration = Duration::from_millis(700);
/// How long the queue waits for an empty editor before it gives up (a CLI that failed to start).
const WAIT: Duration = Duration::from_secs(90);
/// How long the screen stays unchanged before a switch command counts the agent as idle. Agents
/// redraw a spinner or a timer at least every second while they work.
pub(crate) const QUIET: Duration = Duration::from_millis(1500);

/// What the agent's screen allows right now.
#[derive(Clone, Copy)]
pub(crate) struct Ready {
    pub editor_empty: bool,
    /// No output for `QUIET`.
    pub quiet: bool,
    /// The agent shows a menu that waits for the user (trust the folder, update); its time
    /// does not count toward `WAIT`.
    pub asking: bool,
}

impl Queue {
    /// Switch commands picked while the agent works: they wait as long as the work takes.
    pub fn wait(&mut self, items: Vec<Line>, now: Instant) {
        self.items = items.into();
        self.not_before = Some(now);
        self.deadline = None;
    }
    /// Adds a prompt after the lines already waiting. The user is waiting on it, so the queue
    /// gives up after `WAIT` (handing it back) rather than wait on the agent forever.
    pub fn push(&mut self, line: Line, now: Instant) {
        self.items.push_back(line);
        self.deadline.get_or_insert(now + WAIT);
    }
    /// Drops the waiting lines; the prompts among them are kept for `take_lost`.
    pub fn clear(&mut self) {
        let lost = std::mem::take(&mut self.lost);
        let items = std::mem::take(&mut self.items);
        *self = Self { lost, ..Self::default() };
        self.lost.extend(items.into_iter().filter(|line| line.then.is_none()).map(|line| line.text));
    }
    /// Prompts dropped since the last call: the agent never showed an empty editor in time,
    /// exited first, or the line could not be written.
    pub fn take_lost(&mut self) -> Vec<String> {
        std::mem::take(&mut self.lost)
    }
    /// Restore an undelivered head before the remaining prompts, in submission order.
    pub fn failed(&mut self, head: Line) {
        self.items.push_front(head);
        self.clear();
    }
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }
    pub fn has_prompt(&self) -> bool {
        self.items.iter().any(|line| line.then.is_none())
    }
    pub fn switching(&self) -> bool {
        self.items.iter().any(|line| line.then.is_some())
    }
    /// The next line, once the agent's editor shows empty (and, for a switch, the screen is still).
    pub fn next(&mut self, ready: Ready, now: Instant) -> Option<Line> {
        let head = self.items.front()?;
        if ready.asking {
            self.deadline = self.deadline.map(|_| now + WAIT);
            return None;
        }
        if self.deadline.is_some_and(|d| now >= d) {
            self.clear();
            return None;
        }
        // A switch waits for a still screen so it never lands in the middle of the agent's work;
        // once the user sent a prompt behind it, the empty editor is enough.
        if !ready.editor_empty
            || head.then.is_some() && !ready.quiet && !self.has_prompt()
            || self.not_before.is_some_and(|t| now < t)
        {
            return None;
        }
        self.not_before = Some(now + GAP);
        let line = self.items.pop_front();
        // The next line gets its own wait; an empty queue keeps none for a later send.
        self.deadline = (!self.items.is_empty()).then_some(now + WAIT);
        line
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn choice(provider: &str, model: &str, effort: &str) -> Choice {
        Choice {
            provider: provider.into(),
            model: model.into(),
            effort: effort.into(),
        }
    }

    #[test]
    fn the_bundled_list_covers_every_agent() {
        assert_eq!(bundled().len(), Agent::ALL.len());
        for agent in Agent::ALL {
            assert!(builtin(agent.key()).is_some(), "{}", agent.key());
        }
    }

    #[test]
    fn a_choice_becomes_the_cli_flags() {
        assert_eq!(choice("claude", "", "").command().unwrap(), "claude");
        assert_eq!(
            choice("claude", "opus", "high").command().unwrap(),
            "claude --model opus --effort high"
        );
        assert_eq!(
            choice("codex", "gpt-6.2-sol", "xhigh").command().unwrap(),
            "codex --model gpt-6.2-sol -c model_reasoning_effort=xhigh"
        );
        assert_eq!(
            choice("antigravity", "gemini-pro-orchestrator", "").command().unwrap(),
            "agy --model gemini-pro-orchestrator"
        );
        // A model typed by the user goes to the flag as it is.
        assert_eq!(
            choice("claude", "claude-opus-6", "max").command().unwrap(),
            "claude --model claude-opus-6 --effort max"
        );
        assert_eq!(choice("gemini", "pro-3", "").command().unwrap(), "gemini --model pro-3");
    }

    #[test]
    fn claude_runs_inline_and_codex_uses_its_own_screen_settings() {
        assert!(shell_env().contains(&("CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN".into(), "1".into())));
        assert_eq!(choice("codex", "", "").command().unwrap(), "codex");
    }

    #[test]
    fn unsafe_or_unknown_values_are_refused() {
        for bad in [
            choice("claude", "opus; rm -rf ~", ""),
            choice("claude", "--dangerously-skip-permissions", ""),
            choice("claude", "opus $(x)", ""),
            choice("claude", "", "high"),
            choice("claude", "opus", "turbo"),
            choice("codex", "gpt-6.2-sol", "max"),
            choice("gemini", "pro", "high"),
            choice("claude.exe", "", ""),
            choice("", "", ""),
        ] {
            assert!(bad.command().is_err(), "{bad:?}");
        }
        assert!(choice("codex", "gpt-6-luna", "max").command().is_ok());
    }

    #[test]
    fn a_running_session_switches_with_its_own_commands() {
        let running = choice("claude", "opus", "high");
        assert_eq!(
            running.switches(&choice("claude", "sonnet", "low")).unwrap(),
            ["/model sonnet", "/effort low"]
        );
        assert_eq!(running.switches(&running).unwrap(), Vec::<String>::new());
        // Back to the CLI's own default, another provider, or no switch command: next launch.
        assert!(running.switches(&choice("claude", "", "")).is_none());
        assert!(running.switches(&choice("codex", "gpt-6.2-sol", "")).is_none());
        let agy = choice("antigravity", "a", "low");
        assert!(agy.switches(&choice("antigravity", "b", "low")).is_none());
        assert_eq!(agy.switches(&choice("antigravity", "a", "max")).unwrap(), ["/effort max"]);
        assert_eq!(
            choice("codex", "gpt-6.2-sol", "low")
                .switches(&choice("codex", "gpt-6.2-sol", "high"))
                .unwrap(),
            ["/model --reasoning=high"]
        );
    }

    #[test]
    fn custom_effort_only_applies_to_its_saved_model() {
        let mut saved = CustomAgents::default();
        let mut entry = CustomEntry { provider: "codex".into(), model: Some("future".into()), effort: Some("ultra".into()) };
        saved.add(&entry).unwrap();
        saved.add(&entry).unwrap();
        let mut saved: CustomAgents = serde_json::from_str(&serde_json::to_string(&saved).unwrap()).unwrap();
        let picked = choice("codex", "future", "ultra");
        assert!(picked.command_with(Some(&saved)).unwrap().contains("model_reasoning_effort=ultra"));
        assert!(choice("codex", "other", "ultra").command_with(Some(&saved)).is_err());
        assert_eq!(saved.levels("codex", "future"), ["ultra"]);
        saved.remove(&entry);
        assert!(picked.command_with(Some(&saved)).is_err());
        entry.effort = Some("x; y".into());
        assert!(saved.add(&entry).is_err());
    }

    #[test]
    fn custom_entries_join_the_catalog_and_survive_a_round_trip() {
        let mut custom = CustomAgents::default();
        custom.add(&CustomEntry { effort: None, provider: "claude".into(), model: Some("claude-opus-6".into()) }).unwrap();
        custom.add(&CustomEntry { effort: None, provider: "claude".into(), model: Some("opus".into()) }).unwrap();
        custom.add(&CustomEntry { effort: None, provider: "gemini".into(), model: None }).unwrap();
        custom.add(&CustomEntry { effort: None, provider: "gemini".into(), model: Some("pro-3".into()) }).unwrap();
        assert!(custom.add(&CustomEntry { effort: None, provider: "codex.cmd".into(), model: None }).is_err());
        assert!(custom.add(&CustomEntry { effort: None, provider: "nope".into(), model: Some("m".into()) }).is_err());
        assert!(custom.add(&CustomEntry { effort: None, provider: "rm -rf".into(), model: None }).is_err());
        custom.choose(choice("claude", "opus", "")).unwrap();
        custom.choose(choice("gemini", "pro-3", "")).unwrap();
        custom.choose(choice("claude", "opus", "")).unwrap();
        assert!(custom.choose(choice("claude", "opus", "turbo")).is_err());

        let saved = serde_json::to_string(&custom).unwrap();
        let custom: CustomAgents = serde_json::from_str(&saved).unwrap();
        let catalog = serde_json::to_value(custom.catalog()).unwrap();
        let providers = catalog["providers"].as_array().unwrap();
        assert_eq!(providers.len(), Agent::ALL.len() + 1);
        let claude = &providers[0]["models"];
        let ids: Vec<_> = claude.as_array().unwrap().iter().map(|m| m["id"].as_str().unwrap()).collect();
        assert_eq!(ids, ["fable", "opus", "sonnet", "haiku", "claude-opus-6"]);
        assert_eq!(claude[4]["efforts"].as_array().unwrap().len(), 5);
        assert_eq!(providers[3]["key"], "gemini");
        assert_eq!(providers[3]["effort"], false);
        let recent: Vec<_> = catalog["recent"].as_array().unwrap().iter().map(|c| c["provider"].as_str().unwrap()).collect();
        assert_eq!(recent, ["claude", "gemini"]);

        let mut custom = custom;
        custom.remove(&CustomEntry { effort: None, provider: "gemini".into(), model: None });
        let catalog = serde_json::to_value(custom.catalog()).unwrap();
        assert_eq!(catalog["providers"].as_array().unwrap().len(), Agent::ALL.len());
        assert_eq!(catalog["recent"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn the_queue_types_one_line_per_empty_editor() {
        let start = Instant::now();
        let ready = |editor_empty, quiet| Ready { editor_empty, quiet, asking: false };
        let text = |line: Option<Line>| line.map(|l| l.text);
        let mut queue = Queue::default();
        let sonnet = choice("claude", "sonnet", "");
        queue.wait(choice("claude", "opus", "").switch_lines(&sonnet).unwrap(), start);
        // A switch alone waits for a still screen with an empty editor.
        assert_eq!(queue.next(ready(true, false), start), None);
        assert_eq!(queue.next(ready(false, true), start), None);
        let first = queue.next(ready(true, true), start).unwrap();
        assert_eq!((first.text.as_str(), first.then), ("/model sonnet", Some(sonnet)));
        // A send goes once the editor is empty again, a gap after the line before it.
        queue.push(Line::prompt("hello".into()), start);
        assert_eq!(queue.next(ready(true, true), start), None);
        assert_eq!(text(queue.next(ready(true, false), start + GAP)).as_deref(), Some("hello"));
        assert!(queue.is_empty());
        queue.push(Line::prompt("late".into()), start);
        assert_eq!(queue.next(ready(false, true), start + WAIT), None);
        assert!(queue.is_empty());
        assert_eq!(queue.take_lost(), ["late"]);
        assert!(queue.take_lost().is_empty());
    }

    #[test]
    fn a_menu_before_the_conversation_does_not_use_up_the_wait() {
        let start = Instant::now();
        let mut queue = Queue::default();
        queue.push(Line::prompt("hello".into()), start);
        let asking = Ready { editor_empty: false, quiet: true, asking: true };
        // The user reads the trust question for longer than the wait; the send stays.
        assert_eq!(queue.next(asking, start + WAIT * 2), None);
        let empty = Ready { editor_empty: true, quiet: false, asking: false };
        assert_eq!(queue.next(empty, start + WAIT * 2 + GAP).map(|l| l.text).as_deref(), Some("hello"));
        assert!(queue.take_lost().is_empty());
    }

    #[test]
    fn a_send_behind_a_switch_never_waits_forever() {
        let start = Instant::now();
        let mut queue = Queue::default();
        let lines = choice("claude", "sonnet", "").switch_lines(&choice("claude", "opus", "")).unwrap();
        queue.wait(lines, start);
        queue.push(Line::prompt("hello".into()), start);
        // The agent never shows an empty editor (a picker it opened, say): the send comes back.
        let stuck = Ready { editor_empty: false, quiet: true, asking: false };
        assert_eq!(queue.next(stuck, start + WAIT), None);
        assert!(queue.is_empty());
        assert_eq!(queue.take_lost(), ["hello"]);
    }

    #[test]
    fn a_switch_picked_during_work_waits_until_the_work_ends_or_a_send() {
        let start = Instant::now();
        let mut queue = Queue::default();
        let target = choice("claude", "opus", "max");
        let lines = choice("claude", "sonnet", "low").switch_lines(&target).unwrap();
        assert_eq!(
            lines.iter().map(|l| l.then.clone().unwrap()).collect::<Vec<_>>(),
            [choice("claude", "opus", "low"), target.clone()]
        );
        queue.wait(lines, start);
        assert!(queue.switching() && !queue.has_prompt());
        let busy = Ready { editor_empty: true, quiet: false, asking: false };
        assert_eq!(queue.next(busy, start + WAIT * 3), None);
        // Once the user sends, an empty editor is enough: the agent takes input again.
        queue.push(Line::prompt("next".into()), start + WAIT * 3);
        assert!(queue.has_prompt());
        assert_eq!(queue.next(busy, start + WAIT * 3).map(|l| l.text).as_deref(), Some("/model opus"));
    }
}
