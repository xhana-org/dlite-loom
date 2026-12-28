//! The owner alone assigns seats. A link carries one authenticated device's execution requests.
use super::{AgentRuntime, Change, Path, Prompt, Refusal, Sessions, lock, Activity, Seat};
use crate::talk::{OpenSeat, Party};
use crate::runtime_link::{Destination, Grant, Key, Peer, Request, Encoded, Reply};
use loom_contract::{Membership, SessionRef, RuntimeIdentity, Link};
use serde_json::Value;
use std::sync::{Arc, atomic::Ordering};

#[derive(serde::Serialize, serde::Deserialize)]
pub enum GroupCommand {
    Read(Vec<String>),
    Peers,
    PrepareQuestions(Vec<crate::AskStep>),
    Request { to: String, text: String, files: Vec<String>, wait: Option<u64> },
    Respond { to: String, text: String, files: Vec<String> },
}

type Answer = Result<Value, Refusal>;

use crate::subscription::WorkerStatus;


pub(crate) struct Assignment {
    pub following: bool,
    wake_queued: Arc<std::sync::atomic::AtomicBool>,
    pub binding: u64,
    pub membership: Membership<String>,
    pub brief: String,
    pub versions: super::DocumentVersions,
    pub peer: Arc<Peer>,
}

impl Assignment {
    fn key(&self) -> Key { Key { tab: self.membership.seat.clone(), binding: self.binding } }
    pub fn notify(&self, event: Request) {
        if let Request::Changed(change, None, None) = &event && *change == Change::default() {
            self.peer.wake(&self.wake_queued, || self.key());
        } else {
            self.peer.notify(self.key(), event);
        }
    }
}

impl<R> Sessions<R>
where R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    pub fn identity(&self) -> Result<RuntimeIdentity<String>, &'static str> {
        Ok(self.groups()?.identity().clone())
    }

    pub async fn serve_runtime(self: Arc<Self>, link: impl Link<Text=String>, remote: RuntimeIdentity<String>, device: Option<String>, until: impl Future<Output = ()>) {
        if !remote.is_plain() || self.identity().is_ok_and(|me| me.id == remote.id) { return; }
        let sessions = self.clone();
        super::runtime_link::serve(link, remote, device, until, |peer| {
            if peer.device.is_some() { return; }
            if !self.execution_targets().is_ok_and(|targets| targets.contains(&peer.identity.id)) {
                peer.stop();
                return;
            }
            let Ok(groups) = self.groups() else { peer.stop(); return };
            let saved = groups.remote_seats();
            if let Some(old) = lock(&self.executors).insert(peer.identity.id.clone(), peer.clone()) { old.stop(); }
            let owner = self.clone();
            self.rt.spawn_blocking(move || {
                for (tab, seat) in saved.into_iter().filter(|(_, s)| s.execution.runtime.id == peer.identity.id) {
                    let _ = owner.connect(&tab, &seat, &peer, None);
                }
                peer.settled.store(true, Ordering::Release);
            });
        }, move |peer, key, request, reply| sessions.receive(peer, key, request, reply), |peer| {
            if peer.device.is_none() {
                let mut peers = lock(&self.executors);
                if peers.get(&peer.identity.id).is_some_and(|p| Arc::ptr_eq(p, peer)) { peers.remove(&peer.identity.id); }
                drop(peers);
                let tabs: Vec<_> = lock(&self.destinations).iter().filter(|(_, d)| Arc::ptr_eq(&d.peer, peer)).map(|(t,_)| t.clone()).collect();
                for tab in tabs { self.disconnect_link(&tab, peer); }
            }
        }).await
    }

    pub fn connected(&self, runtime: &str) -> bool { lock(&self.executors).contains_key(runtime) }

    /// A page can bootstrap missing links. A connected runtime needs no page subscription.
    pub fn missing_executions(&self) -> Result<std::collections::BTreeSet<String>, &'static str> {
        let mut targets = self.execution_targets()?;
        for id in lock(&self.executors).keys() { targets.remove(id); }
        Ok(targets)
    }

    pub(super) fn release_unused_executors(&self) {
        if lock(&self.executors).is_empty() { return; }
        let Ok(targets) = self.execution_targets() else { return };
        for (id, peer) in lock(&self.executors).iter() {
            if !targets.contains(id) { peer.stop(); }
        }
    }

    pub(super) fn execution_targets(&self) -> Result<std::collections::BTreeSet<String>, &'static str> {
        let groups = self.groups()?;
        let mut targets: std::collections::BTreeSet<_> = groups.remote_seats().into_iter()
            .map(|(_, seat)| seat.execution.runtime.id).collect();
        let presets: std::collections::BTreeSet<_> = self.seated().into_iter().map(|(_, p, _)| p).collect();
        for preset in presets {
            if let Some(wiring) = groups.wiring(&preset) {
                targets.extend(wiring.executions.into_values().map(|e| e.runtime));
            }
        }
        Ok(targets)
    }

    pub(super) fn open_worker_on(&self, preset: String, group: String, worker: OpenSeat, target: loom_contract::ExecutionTarget<String>) -> Result<String, Refusal> {
        let peer = lock(&self.executors).get(&target.runtime).cloned().ok_or("NOT_CONNECTED")?;
        let places = lock(&self.places).clone().ok_or("FULL")?;
        let groups = self.groups()?;
        let logical = places.place(&group)?.tab;
        let seating = super::Seating { preset, group, role: worker.role };
        let execution = SessionRef { runtime: peer.identity.clone(), tab: format!("r-{logical}") };
        let seat = match groups.place(&logical, Some(seating), Some(execution)) {
            Ok(Some(seat)) => seat,
            other => {
                places.remove(&logical);
                return Err(other.err().unwrap_or("NO_SEAT").into());
            }
        };
        match self.connect(&logical, &seat, &peer, Some((&target.workspace, worker.model, worker.branch))) {
            Ok(()) => Ok(seat.address),
            // The execution may already have committed: its seat stays, and Start is never replayed.
            Err(error) if error.code == "START_UNCONFIRMED" =>
                Err(Refusal { peer: Some(seat.address), ..error }),
            Err(error) => {
                groups.assign(&logical, None)?;
                places.remove(&logical);
                Err(error)
            }
        }
    }

    pub(super) fn grant(&self, tab: &str, seat: &Seat) -> Result<Grant, Refusal> {
        let groups = self.groups()?;
        let membership = Membership { owner: self.identity()?, group: seat.group.clone(), seat: tab.into(),
            role: seat.role.clone(), address: seat.address.clone() };
        let (brief, versions) = groups.brief(tab, seat.binding).ok_or("UNAVAILABLE")?;
        Ok(Grant { membership, brief, versions })
    }

    fn connect(&self, tab: &str, seat: &Seat, peer: &Arc<Peer>, start: Option<(&str, String, Option<String>)>) -> Result<(), Refusal> {
        {
            let peers = lock(&self.executors);
            if !peers.get(&seat.execution.runtime.id).is_some_and(|p| Arc::ptr_eq(p, peer)) { return Err("NOT_CONNECTED".into()); }
            let mut routes = lock(&self.destinations);
            if routes.get(tab).is_some_and(|d| Arc::ptr_eq(&d.peer, peer)) { return Err("BUSY".into()); }
            routes.insert(tab.into(), Destination { binding: seat.binding, peer: peer.clone(), agent: None, status: None, document_refresh: 0 });
        }
        let grant = self.grant(tab, seat).inspect_err(|_| self.disconnect_link(tab, peer))?;
        let request = match start {
            Some((workspace, model, branch)) => Request::Start { grant, workspace: workspace.into(), model, branch },
            None => Request::Resume(grant),
        };
        let key = Key { tab: seat.execution.tab.clone(), binding: seat.binding };
        let unknown = if matches!(request, Request::Start { .. }) { "START_UNCONFIRMED" } else { "UNAVAILABLE" };
        let (agent, title, status): (String, Option<String>, WorkerStatus) = peer.call(key, request)
            // Without a receipt the other side may have the seat all the same, and tells of it once it does.
            .inspect_err(|error| if error.code != unknown { self.disconnect_link(tab, peer) })?;
        let (activity, refresh) = {
            let mut routes = lock(&self.destinations);
            let d = routes.get_mut(tab).filter(|d| Arc::ptr_eq(&d.peer, peer)).ok_or(unknown)?;
            d.agent.get_or_insert((agent, title));
            (d.status.get_or_insert(status).activity, d.document_refresh != 0)
        };
        if refresh { self.refresh_assignment(tab, seat); }
        self.wake_root(tab);
        {
            let readers = lock(&self.readers);
            if readers.contains_key(tab) { self.follow_remote(tab, true); }
        }
        (self.wake)(tab, Change { identity: true, activity: Some(activity) });
        Ok(())
    }

    pub(super) fn refresh_assignment(&self, tab: &str, seat: &Seat) {
        let (peer, revision) = {
            let mut routes = lock(&self.destinations);
            let Some(d) = routes.get_mut(tab).filter(|d| d.binding == seat.binding) else { return };
            d.document_refresh += 1;
            // Connect will fetch the latest snapshot once the execution has accepted the seat.
            if d.agent.is_none() { return; }
            (d.peer.clone(), d.document_refresh)
        };
        let Ok(grant) = self.grant(tab, seat) else { return };
        let routes = lock(&self.destinations);
        if routes.get(tab).is_some_and(|d| d.binding == seat.binding && Arc::ptr_eq(&d.peer, &peer) && d.document_refresh == revision) {
            let key = Key { tab: seat.execution.tab.clone(), binding: seat.binding };
            peer.notify(key, Request::Refresh(grant));
        }
    }

    fn wake_root(&self, tab: &str) {
        if let Ok(groups) = self.groups() && let Some(seat) = groups.seat(tab)
            && !seat.is_root(tab) && let Some(root) = self.get(&seat.group) {
            root.workers_changed();
        }
    }

    fn disconnect_link(&self, tab: &str, peer: &Arc<Peer>) {
        {
            let mut routes = lock(&self.destinations);
            let Some(current) = routes.get(tab).filter(|d| Arc::ptr_eq(&d.peer, peer)) else { return };
            if let Ok(groups) = self.groups() { groups.cancel_waits_for(tab, current.binding); }
            routes.remove(tab);
        }
        self.wake_root(tab);
        (self.wake)(tab, Change { identity: true, activity: Some(Activity::default()) });
    }

    pub(super) fn destination(&self, tab: &str, seat: &Seat) -> Result<(Arc<Peer>, Key), &'static str> {
        let routes = lock(&self.destinations);
        let Some(d) = routes.get(tab).filter(|d| d.binding == seat.binding) else {
            drop(routes);
            // As the link ping has it. A computer that is linked and was asked for the seat, and has none, has lost it.
            let settled = lock(&self.executors).get(&seat.execution.runtime.id).is_some_and(|p| p.settled.load(Ordering::Acquire));
            return Err(if settled { "ENDED" } else { "NOT_CONNECTED" });
        };
        Ok((d.peer.clone(), Key { tab: seat.execution.tab.clone(), binding: seat.binding }))
    }

    pub fn follow(self: &Arc<Self>, readers: &super::ChatReaders, tab: String) -> Result<(), &'static str> {
        readers.subscribe(tab.clone(), || {
            let owner = Arc::downgrade(self);
            let mut counts = lock(&self.readers);
            let count = counts.entry(tab.clone()).or_default();
            *count += 1;
            if *count == 1 { self.follow_remote(&tab, true); }
            Some(Box::new(move || {
                let Some(owner) = owner.upgrade() else { return };
                let mut counts = lock(&owner.readers);
                if let Some(n) = counts.get_mut(&tab) {
                    *n -= 1;
                    if *n == 0 {
                        counts.remove(&tab);
                        owner.follow_remote(&tab, false);
                    }
                }
            }))
        })
    }

    pub(super) fn follow_remote(&self, tab: &str, on: bool) {
        if let Ok(groups) = self.groups() && let Some(seat) = groups.seat(tab)
            && let Ok((peer, key)) = self.destination(tab, &seat) {
            peer.notify(key, Request::Follow(on));
        }
    }

    fn receive(&self, peer: &Arc<Peer>, key: Key, request: Request, reply: Reply) -> Encoded {
        let Key { tab, binding } = key;
        if peer.device.is_none() {
            {
                let mut routes = lock(&self.destinations);
                let d = routes.get_mut(&tab).filter(|d| d.binding == binding && Arc::ptr_eq(&d.peer, peer)).ok_or("NO_SEAT")?;
                if let Request::Changed(change, agent, status) = request {
                    let refresh = status.as_ref().is_some_and(|s| s.activity.waiting || d.status.as_ref().is_some_and(|s| s.activity.waiting));
                    if status.is_some() { d.status = status; }
                    let late = d.agent.is_none() && agent.is_some() && d.document_refresh != 0;
                    if agent.is_some() { d.agent = agent; }
                    drop(routes);
                    if late && let Some(seat) = self.groups()?.seat(&tab) { self.refresh_assignment(&tab, &seat); }
                    if refresh { self.wake_root(&tab); }

                    (self.wake)(&tab, change);
                    return reply.ok(());
                }
            }
            match request {
                Request::Group(GroupCommand::Request { ref files, .. } | GroupCommand::Respond { ref files, .. })
                    if !files.is_empty() => return Err("UNAVAILABLE".into()),
                Request::Group(command) => return reply.ok(self.run_group(&tab, binding, command)?),
                Request::Stopped(why) => {
                    if let Some(seat) = self.groups()?.seat(&tab).filter(|s| s.binding == binding && !s.is_root(&tab))
                        && let Some(root) = self.get(&seat.group) {
                        root.worker_stopped(seat.address, why);
                    }
                }
                Request::Closed => self.disconnect_link(&tab, peer),
                Request::UserWrote => self.user_wrote(&tab),
                _ => return Err("DENIED".into()),
            }
            return reply.ok(());
        }

        if !tab.starts_with("r-") || tab.len() > 64 || !tab.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            return Err("ARGS".into());
        }
        let assignment = |grant: Grant| -> Result<Assignment, Refusal> {
            if grant.membership.owner != peer.identity || tab != format!("r-{}", grant.membership.seat) { return Err("DENIED".into()); }
            Ok(Assignment { following: false, wake_queued: Arc::default(), binding, membership: grant.membership, brief: grant.brief, versions: grant.versions, peer: peer.clone() })
        };
        match request {
            Request::Start { grant, workspace, model, branch } => {
                let assignment = assignment(grant)?;
                let seat = assignment.key();
                let (agent, model, effort) = self.split_model_key(model.trim()).ok_or("ARGS")?;
                let places = lock(&self.places).clone().ok_or("FULL")?;
                let target = places.execution(&workspace, &tab)?;
                let opened = self.seat_folder(target.folder, branch.as_deref().map(str::trim).filter(|b| !b.is_empty()))
                    .and_then(|folder| Ok(self.launch(&tab, &agent, folder.as_deref(), super::model_settings(model, effort), super::Placement::Assigned(assignment))?));
                if let Err(error) = opened {
                    places.remove(&tab);
                    // The owner may have stopped waiting for the reply.
                    peer.notify(seat, Request::Closed);
                    return Err(error);
                }
            }
            Request::Resume(grant) => {
                let a = assignment(grant)?;
                if let Some(shared) = self.get(&tab) {
                    let mut inner = shared.lock();
                    if inner.closed || inner.meta.binding != Some(binding) || inner.meta.membership.as_ref() != Some(&a.membership)
                        || inner.meta.owner_device != peer.device { return Err("NO_SEAT".into()); }
                    inner.sync_documents(a.versions.clone());
                    inner.assignment = Some(a);
                } else if !self.open_saved(&tab, Some(a), true) { return Err("NO_SEAT".into()); }
            }
            other => {
                let shared = self.get(&tab).ok_or("NO_SEAT")?;
                let mut inner = shared.lock();
                let a = inner.assignment.as_mut().filter(|a| a.binding == binding && Arc::ptr_eq(&a.peer, peer)).ok_or("NO_SEAT")?;
                if let Request::Follow(on) = other {
                    a.following = on;
                    return reply.ok(());
                }
                if let Request::Refresh(grant) = other {
                    if grant.membership != a.membership { return Err("DENIED".into()); }
                    a.versions = grant.versions.clone();
                    a.brief = grant.brief;
                    inner.sync_documents(grant.versions);
                    return reply.ok(());
                }
                drop(inner);
                return match other {
                    Request::Push(text, origin) => reply.ok(self.push_bound(&tab, binding, Prompt { text, origin, files: vec![] })?),
                    Request::Read(cursor, window) => reply.ok(shared.store.read_window(cursor, window)),
                    Request::Prepare => reply.ok(shared.prepare()),
                    Request::Restart => reply.ok(self.open_saved(&tab, None, false)),
                    Request::Peek(lines) => {
                        let member = shared.lock().meta.membership.clone().ok_or("NO_SEAT")?;
                        reply.ok(self.preview(&tab, &member.address, &member.role, lines))
                    }
                    Request::Control(input) => reply.ok(self.apply_control(&tab, input)?),
                    _ => Err("DENIED".into()),
                };
            }
        }
        let shared = self.get(&tab).ok_or("NO_SEAT")?;
        let status = WorkerStatus::of(&shared.store.status());
        let inner = shared.lock();
        reply.ok((&inner.meta.agent, &inner.meta.title, status))
    }


    pub fn session_ref(&self, tab: &str) -> Option<SessionRef<String>> {
        let groups = self.groups().ok()?;
        if let Some(seat) = groups.seat(tab) { return Some(seat.execution); }
        (self.get(tab).is_some() || self.dir(tab).exists()).then(|| SessionRef { runtime: groups.identity().clone(), tab: tab.into() })
    }

    /// The local process authenticated to its own runtime. Only group verbs can leave it.
    fn group_owner(&self, tab: &str, binding: u64) -> Result<Option<(Arc<Peer>, Key)>, Refusal> {
        let shared = self.get(tab).ok_or("NO_SEAT")?;
        let inner = shared.lock();
        if inner.closed || inner.caller.is_none() || inner.meta.binding != Some(binding) { return Err("NO_SEAT".into()); }
        if let Some(a) = &inner.assignment { return Ok(Some((a.peer.clone(), a.key()))); }
        drop(inner);
        if self.groups()?.seat(tab).is_none_or(|s| s.binding != binding) { return Err("NO_SEAT".into()); }
        Ok(None)
    }

    /// Commands that require a seat owned here must not operate on a borrowed membership.
    pub fn check_binding(&self, tab: &str, binding: u64) -> Result<(), &'static str> {
        match self.group_owner(tab, binding) {
            Ok(None) => Ok(()),
            _ => Err("NO_SEAT"),
        }
    }

    pub(super) fn question_steps(&self, tab: &str, binding: u64, asked: Vec<crate::AskStep>) -> Result<Vec<crate::Step>, Refusal> {
        match self.group_owner(tab, binding)? {
            Some((peer, key)) => {
                peer.call(key, Request::Group(GroupCommand::PrepareQuestions(asked)))
            }
            None => self.prepare_questions(tab, asked),
        }
    }

    pub fn group_command(&self, tab: &str, binding: u64, command: GroupCommand) -> Answer {
        if let Some((peer, key)) = self.group_owner(tab, binding)? {
            match &command {
                GroupCommand::Request { files, .. } | GroupCommand::Respond { files, .. } if !files.is_empty() =>
                    return Err("UNAVAILABLE".into()),
                _ => return peer.call(key, Request::Group(command)),
            }
        }
        self.run_group(tab, binding, command)
    }

    fn run_group(&self, tab: &str, binding: u64, command: GroupCommand) -> Answer {
        if self.groups()?.seat(tab).is_none_or(|s| s.binding != binding) { return Err("NO_SEAT".into()); }
        let party = Party::Seat(tab.to_owned());
        match command {
            GroupCommand::PrepareQuestions(asked) => serde_json::to_value(self.prepare_questions(tab, asked)?).map_err(|_| "ARGS".into()),
            GroupCommand::Read(ids) => self.read_doc(tab, binding, &ids),
            GroupCommand::Peers => self.peers(tab).map(|roster| Value::String(roster.text())),
            GroupCommand::Request { to, text, files, wait } =>
                self.request(&party, &to, text, files, wait).map(Value::String),
            GroupCommand::Respond { to, text, files } =>
                self.respond(&party, &to, Ok(text), files).map(Value::String),
        }
    }

}
