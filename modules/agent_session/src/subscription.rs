//! The group addresses a logical tab. Only this boundary resolves its execution.
use super::{AgentRuntime, Path, Sessions, Seat, Activity, State, Status, Prompt, Origin, Refusal, lock};
use super::runtime_link::{Key, Peer, Request};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

#[derive(Serialize, Deserialize)]
pub(super) enum Control {
    Cancel,
    Permission(u64, Option<String>),
    Answer(String, Option<Vec<String>>),
}

#[derive(Serialize)]
#[serde(untagged)]
enum ChatReply {
    Local(Option<super::Reading>),
    Forwarded(Box<serde_json::value::RawValue>),
}

/// Small group-facing projection. A worker never supplies its own logical address.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct WorkerStatus {
    pub state: State,
    pub dormant: bool,
    pub activity: Activity,
    pub context: Option<(u64, u64)>,
    pub queued: usize,
    pub permissions: Vec<super::PermissionAsk>,
    pub questions: Vec<super::Questionnaire>,
}

impl WorkerStatus {
    pub fn of(status: &Status) -> Self {
        Self {
            state: status.state, dormant: status.dormant, activity: Activity::of(status),
            context: status.metrics.context, queued: status.queued.len(),
            permissions: status.permissions.clone(), questions: status.questions.clone(),
        }
    }
}

pub(super) fn worker_status(
    local: Option<&Status>,
    destinations: &std::sync::Mutex<std::collections::HashMap<String, super::runtime_link::Destination>>,
    tab: &str, seat: &Seat,
) -> Option<WorkerStatus> {
    if let Some(status) = local { return Some(WorkerStatus::of(status)); }
    lock(destinations).get(tab).filter(|d| d.binding == seat.binding)?.status.clone()
}

pub(super) struct Remote {
    pub peer: Arc<Peer>,
    pub key: Key,
}

impl Remote {
    fn call<T: serde::de::DeserializeOwned>(&self, request: Request) -> Result<T, &'static str> {
        self.peer.call(self.key.clone(), request).map_err(|e| e.code)
    }
}

impl<R> Sessions<R>
where R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// Only a local tab resolves to None. An unlinked seat is unavailable.
    fn remote(&self, tab: &str) -> Result<Option<Remote>, &'static str> {
        let groups = self.groups()?;
        let Some(seat) = groups.seat(tab) else { return Ok(None) };
        self.remote_seat(tab, &seat)
    }

    /// For what is done only to a seat that runs here.
    pub(super) fn runs_here(&self, tab: &str, seat: &Seat) -> Result<(), &'static str> {
        self.remote_seat(tab, seat)?.map_or(Ok(()), |_| Err("UNSUPPORTED"))
    }

    fn remote_seat(&self, tab: &str, seat: &Seat) -> Result<Option<Remote>, &'static str> {
        if seat.execution.runtime.id == self.groups()?.identity().id { return Ok(None); }
        let (peer, key) = self.destination(tab, seat)?;
        Ok(Some(Remote { peer, key }))
    }

    pub fn chat(&self, tab: &str, cursor: loom_contract::ChatCursor, window: Option<loom_contract::ChatWindow>) -> Result<impl Serialize, &'static str> {
        if let Some(shared) = self.get(tab) {
            return Ok(ChatReply::Local(Some(shared.store.read_window(cursor, window))));
        }
        match self.remote(tab)? {
            Some(remote) => remote.peer.call_raw(remote.key, Request::Read(cursor, window)).map(ChatReply::Forwarded).map_err(|e| e.code),
            None => Ok(ChatReply::Local(None)),
        }
    }

    /// Reading a tab attaches its saved conversation without starting an adapter.
    pub fn open_history(&self, tab: &str) -> bool {
        match self.remote(tab) {
            Ok(Some(_)) => true,
            Ok(None) => self.open_saved(tab, None, true),
            Err(_) => false,
        }
    }

    pub fn prepare(&self, tab: &str) {
        if let Some(shared) = self.get(tab) {
            shared.prepare();
        } else if let Ok(Some(remote)) = self.remote(tab) {
            let _ = remote.call::<()>(Request::Prepare);
        }
    }

    pub fn restore(&self, tab: &str) -> bool {
        match self.remote(tab) {
            Ok(Some(remote)) => remote.call(Request::Restart).unwrap_or(false),
            Ok(None) => self.open_saved(tab, None, false),
            Err(_) => false,
        }
    }

    pub(super) fn peek_seat(&self, tab: &str, seat: &Seat, lines: usize) -> Result<String, Refusal> {
        match self.remote_seat(tab, seat)? {
            Some(remote) => remote.call(Request::Peek(lines)).map_err(Into::into),
            None => Ok(self.preview(tab, &seat.address, &seat.role, lines)),
        }
    }

    pub fn cancel(&self, tab: &str) -> Result<(), &'static str> {
        self.control(tab, Control::Cancel)
    }

    pub fn answer(&self, tab: &str, request: u64, choice: Option<&str>) -> Result<(), &'static str> {
        self.control(tab, Control::Permission(request, choice.map(str::to_owned)))
    }

    pub fn answer_questions(&self, tab: &str, question: &str, answers: Option<Vec<String>>) -> Result<(), &'static str> {
        self.control(tab, Control::Answer(question.into(), answers))
    }

    fn control(&self, tab: &str, input: Control) -> Result<(), &'static str> {
        match self.remote(tab)? {
            Some(remote) => remote.call(Request::Control(input)),
            None => self.apply_control(tab, input),
        }
    }

    pub(super) fn apply_control(&self, tab: &str, input: Control) -> Result<(), &'static str> {
        match input {
            Control::Cancel => self.cancel_local(tab),
            Control::Permission(id, choice) => self.answer_local(tab, id, choice.as_deref()),
            Control::Answer(id, answers) => self.answer_questions_local(tab, &id, answers),
        }
    }

    pub fn prompt(&self, tab: &str, prompt: Prompt) -> Result<(), &'static str> {
        match self.remote(tab)? {
            Some(remote) => {
                if !prompt.files.is_empty() || !prompt.origin.is_user() { return Err("UNAVAILABLE"); }
                remote.call::<usize>(Request::Push(prompt.text, prompt.origin))?;
                self.user_wrote(tab);
                Ok(())
            }
            None => self.prompt_local(tab, prompt),
        }
    }

    pub(crate) fn route_letter(&self, tab: &str, binding: u64, prompt: Prompt) -> Result<usize, &'static str> {
        if !matches!(prompt.origin, Origin::Request { .. } | Origin::Response { .. }) { return Err("DENIED"); }
        let seat = self.groups()?.seat(tab).filter(|s| s.binding == binding).ok_or("ENDED")?;
        match self.remote_seat(tab, &seat)? {
            Some(remote) => {
                if !prompt.files.is_empty() { return Err("UNAVAILABLE"); }
                remote.call(Request::Push(prompt.text, prompt.origin))
            }
            None => self.push_bound(tab, binding, prompt),
        }
    }

    pub(super) fn push_bound(&self, tab: &str, binding: u64, prompt: Prompt) -> Result<usize, &'static str> {
        if !matches!(prompt.origin, Origin::User | Origin::Request { .. } | Origin::Response { .. }) { return Err("DENIED"); }
        if !prompt.origin.is_user() && !self.awake(tab) { return Err("ENDED"); }
        self.get(tab).ok_or("ENDED")?.push(prompt, Some(binding))
    }
}
