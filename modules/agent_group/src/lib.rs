//! Group seats exist independently of running agents and saved conversations.

mod dialogue;
use loom_contract::{Correspondent, LetterRoute, TurnLimit, GroupSeats, Seat, Seating, SeatPresets, BRIEF};
use loom_storage_io::{AppData, Record, preserve_invalid, replace};
use loom_contract::{RuntimeIdentity, SessionRef};
use std::{collections::BTreeMap, io, path::PathBuf, sync::Mutex};

/// Short, group-local names keep peer references in prompts cheap.
pub const ADDRESSES: [&str; 32] = [
    "apple", "pear", "lime", "lemon", "peach", "grape",
    "mango", "melon", "kiwi", "cherry", "berry", "olive", "orange", "banana",
    "corn", "carrot", "potato", "onion", "garlic", "tomato", "coconut",
    "bread", "cheese", "cookie", "peanut", "waffle", "blowfish", "octopus",
    "shark", "pepper", "donut", "avocado",
];

type Seats = BTreeMap<String, Seat<String>>;
type Links = BTreeMap<String, u8>;
type Wiring = loom_contract::Wiring<BTreeMap<String, Links>, std::collections::BTreeSet<String>, BTreeMap<String, Vec<String>>, Vec<String>, PathBuf, BTreeMap<String, loom_contract::ExecutionTarget<String>>>;

pub struct Groups<P> {
    identity: RuntimeIdentity<String>,
    path: PathBuf,
    seats: Mutex<Seats>,
    dialogue: Mutex<dialogue::Dialogue>,
    presets: P,
}

fn runtime_id(path: &std::path::Path) -> io::Result<String> {
    match std::fs::read(path) {
        Ok(bytes) => {
            if let Ok(text) = std::str::from_utf8(&bytes) {
                let id = text.trim();
                if id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit()) {
                    return Ok(id.to_owned());
                }
            }
            preserve_invalid(path, &bytes)?;
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => {}
        Err(e) => return Err(e),
    }
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| io::Error::other("runtime-id"))?;
    let id = format!("{:032x}", u128::from_le_bytes(bytes));
    replace(path, id.as_bytes())?;
    Ok(id)
}

impl<P> Groups<P> {
    pub fn open(data: &AppData, presets: P) -> io::Result<Self> {
        let id = data.access(Record::RuntimeId, runtime_id)?;
        let identity = RuntimeIdentity { id, platform: std::env::consts::OS.to_owned() };
        let path = data.access(Record::GroupSeats, |p| p.to_owned());
        let seats = match std::fs::read(&path) {
            Ok(bytes) => match serde_json::from_slice(&bytes) {
                Ok(seats) => seats,
                Err(_) => {
                    preserve_invalid(&path, &bytes)?;
                    replace(&path, b"{}")?;
                    Seats::new()
                }
            },
            Err(e) if e.kind() == io::ErrorKind::NotFound => Seats::new(),
            Err(e) => return Err(e),
        };
        Ok(Self { identity, path, seats: Mutex::new(seats), dialogue: Mutex::default(), presets })
    }
}

impl<P: SeatPresets<Text = String, Docs = Vec<String>, Wiring = Wiring>> GroupSeats for Groups<P> {
    type Text = String;
    type Reply = dialogue::Reply;

    fn expect(&self, route: &LetterRoute<String>, reply: Self::Reply) -> Result<String, &'static str> {
        let seats = self.seats.lock().unwrap();
        for end in [&route.from, &route.to] {
            if let Correspondent::Seat { tab, binding } = end
                && seats.get(tab).is_none_or(|s| s.binding != *binding) {
                return Err("ENDED");
            }
        }
        self.dialogue.lock().unwrap().expect(route, reply)
    }

    fn answer(&self, ticket: &str, route: &LetterRoute<String>, said: Result<String, String>) -> bool {
        self.dialogue.lock().unwrap().answer(ticket, route, said)
    }

    fn cancel_wait(&self, ticket: &str) { self.dialogue.lock().unwrap().cancel(ticket); }
    fn cancel_waits_for(&self, tab: &str, binding: u64) { self.dialogue.lock().unwrap().cancel_for(tab, binding); }

    fn begin_turn(&self, limit: &TurnLimit<String>) -> Result<u64, &'static str> {
        self.dialogue.lock().unwrap().begin(limit)
    }

    fn end_turn(&self, limit: &TurnLimit<String>, reservation: u64, sent: bool) {
        self.dialogue.lock().unwrap().end(limit, reservation, sent);
    }

    fn reset_turns(&self, group: &str) { self.dialogue.lock().unwrap().reset(group); }
    type Members = Vec<(String, Seat<String>)>;
    type Docs = Vec<String>;
    type Wiring = Wiring;
    type Links = Links;

    fn links(&self, preset: &str, role: &str) -> Links {
        let mut links = self.presets.wiring(preset).and_then(|mut w| w.peers.remove(role)).unwrap_or_default();
        for limit in links.values_mut() { *limit = (*limit).min(loom_contract::MAX_ROUND_TRIPS); }
        links
    }

    fn identity(&self) -> &RuntimeIdentity<String> { &self.identity }

    fn place(&self, tab: &str, seating: Option<Seating<String>>, execution: Option<SessionRef<String>>) -> Result<Option<Seat<String>>, &'static str> {
        if let Some(s) = &seating {
            self.presets.list(&s.preset, &s.role, tab)?;
        }
        let mut seats = self.seats.lock().unwrap();
        if seating.is_none() && !seats.contains_key(tab) { return Ok(None); }
        let mut next = seats.clone();
        let previous = next.remove(tab);
        let assigned = if let Some(s) = seating {
            let address = previous.filter(|old| old.group == s.group).map(|old| old.address).or_else(|| {
                let mut free = ADDRESSES.to_vec();
                for other in next.values().filter(|other| other.group == s.group) {
                    free.retain(|name| *name != other.address);
                }
                fastrand::choice(free).map(str::to_owned)
            }).ok_or("FULL")?;
            let execution = execution.unwrap_or_else(|| SessionRef { runtime: self.identity.clone(), tab: tab.into() });
            if next.values().any(|s| s.execution.runtime.id == execution.runtime.id && s.execution.tab == execution.tab) {
                return Err("BUSY");
            }
            let seat = Seat { preset: s.preset, role: s.role, group: s.group, address, binding: fastrand::u64(..), execution };
            next.insert(tab.to_owned(), seat.clone());
            Some(seat)
        } else { None };
        replace(&self.path, &serde_json::to_vec(&next).map_err(|_| "WRITE")?).map_err(|_| "WRITE")?;
        if let Some(old) = seats.get(tab) { self.dialogue.lock().unwrap().detach(tab, old); }
        *seats = next;
        Ok(assigned)
    }

    fn seat(&self, tab: &str) -> Option<Seat<String>> {
        self.seats.lock().unwrap().get(tab).cloned()
    }

    fn remote_seats(&self) -> Self::Members {
        self.seats.lock().unwrap().iter().filter(|(_, s)| s.execution.runtime.id != self.identity.id)
            .map(|(tab, seat)| (tab.clone(), seat.clone())).collect()
    }

    fn members(&self, group: &str) -> Self::Members {
        self.seats.lock().unwrap().iter().filter(|(_, s)| s.group == group)
            .map(|(tab, seat)| (tab.clone(), seat.clone())).collect()
    }

    fn list(&self, tab: &str) -> Result<Vec<String>, &'static str> {
        let me = self.seat(tab).ok_or("NO_SEAT")?;
        self.presets.list(&me.preset, &me.role, tab)
    }

    fn read(&self, tab: &str, binding: u64, ids: &[String]) -> Result<String, (&'static str, Option<String>)> {
        let me = self.seat(tab).filter(|s| s.binding == binding).ok_or(("NO_SEAT", None))?;
        let texts = ids.iter().map(|id| id.trim()).filter(|id| !id.is_empty())
            .map(|id| self.presets.read(&me.preset, &me.role, tab, id).map_err(|code| (code, Some(id.to_owned()))))
            .collect::<Result<Vec<_>, _>>()?;
        if texts.is_empty() { return Err(("ARGS", None)); }
        Ok(texts.join("\n"))
    }

    type Versions = P::Versions;

    fn brief(&self, tab: &str, binding: u64) -> Option<(String, Self::Versions)> {
        let me = self.seat(tab).filter(|s| s.binding == binding)?;
        let docs = self.presets.documents(&me.preset, &me.role, tab).ok()?;
        let entry = docs.entry.map(|text| format!("{text}\n")).unwrap_or_default();
        if me.is_builtin() { return Some((format!("{entry}\n"), docs.versions)); }
        let mut header = BRIEF.replace("{role}", &me.role).replace("{address}", &me.address);
        let execution = &me.execution.runtime;
        if execution.id != self.identity.id {
            header.push_str(&format!("\nExecution: {}@{:.8}. Group: {}@{:.8}. Files are local. xhana uses the group.",
                execution.platform, execution.id, self.identity.platform, self.identity.id));
        }
        Some((format!("{header}\n\n{entry}{}\n", docs.role), docs.versions))
    }

    fn wiring(&self, preset: &str) -> Option<P::Wiring> { self.presets.wiring(preset) }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Presets(&'static str);

    impl SeatPresets for Presets {
        type Text = String;
        type Docs = Vec<String>;
        type Wiring = Wiring;
        fn list(&self, _: &str, role: &str, _: &str) -> Result<Vec<String>, &'static str> {
            if role == "unready" { return Err("UNAVAILABLE"); }
            Ok(vec![role.to_owned(), "guide".into()])
        }
        fn read(&self, preset: &str, role: &str, tab: &str, id: &str) -> Result<String, &'static str> {
            self.list(preset, role, tab)?.iter().any(|d| d == id)
                .then(|| format!("{} {tab} {id}", self.0)).ok_or("UNKNOWN_ID")
        }
        type Versions = ();
        fn documents(&self, preset: &str, role: &str, tab: &str) -> Result<loom_contract::RoleDocuments<String, ()>, &'static str> {
            Ok(loom_contract::RoleDocuments { entry: Some(self.0.into()), role: self.read(preset, role, tab, role)?, versions: () })
        }
        fn wiring(&self, _: &str) -> Option<Wiring> {
            let mut w = Wiring::default();
            w.peers.insert("worker".into(), [("root".into(), 255)].into());
            Some(w)
        }
    }

    fn data() -> AppData {
        AppData(std::env::temp_dir().join(format!("loom-group-{}", fastrand::u64(..))))
    }

    fn seat(role: &str) -> Option<Seating<String>> {
        Some(Seating { preset: "default".into(), role: role.into(), group: "g".into() })
    }

    #[test]
    fn owner_resolves_brief_and_reads_without_any_running_process() {
        let a = data();
        let b = data();
        let owner = Groups::open(&a, Presets("owner")).unwrap();
        let other = Groups::open(&b, Presets("other")).unwrap();
        let worker = owner.assign("w", seat("worker")).unwrap().unwrap();
        let root = other.assign("w", seat("root")).unwrap().unwrap();
        assert_eq!(owner.links("default", "worker")["root"], loom_contract::MAX_ROUND_TRIPS);
        assert!(owner.links("default", "root").is_empty());
        let ids = ["guide".into()];
        assert_eq!(other.read("w", root.binding, &ids).unwrap(), "other w guide");
        assert_eq!(owner.read("w", worker.binding, &ids).unwrap(), "owner w guide");
        assert_eq!(owner.read("w", worker.binding, &["worker".into(), "guide".into()]).unwrap(), "owner w worker\nowner w guide");
        assert_eq!(owner.read("w", worker.binding, &["guide".into(), "root".into()]), Err(("UNKNOWN_ID", Some("root".into()))));
        assert_eq!(owner.read("w", worker.binding, &[]), Err(("ARGS", None)));
        let header = BRIEF.replace("{role}", "worker").replace("{address}", &worker.address);
        assert_eq!(owner.brief("w", worker.binding).unwrap().0, format!("{header}\n\nowner\nowner w worker\n"));
        assert_eq!(owner.assign("w", seat("unready")), Err("UNAVAILABLE"));
        assert_eq!(owner.seat("w"), Some(worker.clone()));
        let next = owner.assign("w", seat("root")).unwrap().unwrap();
        assert_eq!(next.address, worker.address);
        assert!(owner.brief("w", worker.binding).is_none());
        assert_eq!(owner.read("w", worker.binding, &ids), Err(("NO_SEAT", None)));
        assert_eq!(owner.read("w", root.binding, &ids), Err(("NO_SEAT", None)));
        owner.assign("w", None).unwrap();
        assert_eq!(owner.read("w", worker.binding, &ids), Err(("NO_SEAT", None)));
        for folder in [a, b] { std::fs::remove_dir_all(folder.0).unwrap(); }
    }

    #[test]
    fn only_the_bound_peer_can_reply_to_the_original_sender_once() {
        let dir = data();
        let groups = Groups::open(&dir, Presets("owner")).unwrap();
        let place = |tab: &str| Correspondent::Seat {
            tab: tab.into(), binding: groups.assign(tab, seat("worker")).unwrap().unwrap().binding,
        };
        let (a, b, c) = (place("a"), place("b"), place("c"));
        let ask = LetterRoute { from: a.clone(), to: b.clone() };
        let back = LetterRoute { from: b.clone(), to: a.clone() };
        let (sender, receiver) = std::sync::mpsc::sync_channel(1);
        let ticket = groups.expect(&ask, sender).unwrap();
        let answer = |route: &LetterRoute<String>| groups.answer(&ticket, route, Ok("done".into()));
        assert!(!answer(&LetterRoute { from: b.clone(), to: c.clone() }));
        assert!(!answer(&LetterRoute { from: c, to: a }));
        assert!(answer(&back));
        assert!(!answer(&back));
        assert_eq!(receiver.recv().unwrap().unwrap(), "done");
        let (sender, receiver) = std::sync::mpsc::sync_channel(1);
        let ticket = groups.expect(&ask, sender).unwrap();
        let replacement = place("b");
        assert_eq!(receiver.try_recv(), Err(std::sync::mpsc::TryRecvError::Disconnected));
        assert!(!groups.answer(&ticket, &back, Ok("stale".into())));
        assert!(!groups.answer(&ticket, &LetterRoute { from: replacement, to: back.to }, Ok("new".into())));
        assert_eq!(groups.expect(&ask, std::sync::mpsc::sync_channel(1).0), Err("ENDED"));
        std::fs::remove_dir_all(dir.0).unwrap();
    }

    #[test]
    fn same_platform_and_tab_on_different_runtimes_keep_distinct_addresses_across_restart() {
        let dir = data();
        let groups = Groups::open(&dir, Presets("a")).unwrap();
        let other = data();
        let remote = Groups::open(&other, Presets("b")).unwrap();
        assert_ne!(groups.identity().id, remote.identity().id);
        let target = SessionRef { runtime: remote.identity().clone(), tab: "saved".into() };
        groups.place("linked", seat("worker"), Some(target.clone())).unwrap();
        let linked = groups.seat("linked").unwrap();
        let brief = groups.brief("linked", linked.binding).unwrap().0;
        assert!(brief.contains(&remote.identity().id[..8]) && brief.contains(&groups.identity().id[..8]));
        assert_eq!(groups.place("duplicate", seat("worker"), Some(target.clone())), Err("BUSY"));
        groups.assign("saved", seat("worker")).unwrap();
        assert_eq!(groups.members("g").len(), 2);
        let reopened = Groups::open(&dir, Presets("a")).unwrap();
        assert_eq!(reopened.identity(), groups.identity());
        assert_eq!(reopened.seat("linked").unwrap().execution, target);
        std::fs::remove_dir_all(other.0).unwrap();
        assert!(reopened.seat("saved").is_some());
        std::fs::remove_dir_all(dir.0).unwrap();
    }

    #[test]
    fn damaged_records_are_preserved_and_recovery_survives_restart() {
        let dir = data();
        std::fs::create_dir_all(&dir.0).unwrap();
        let id = dir.0.join("runtime-id");
        let seats = dir.0.join("group-seats.json");
        std::fs::write(&id, [0xff]).unwrap();
        std::fs::write(&seats, "{").unwrap();
        let opened = Groups::open(&dir, Presets("a")).unwrap();
        assert_eq!(std::fs::read(dir.0.join("runtime-id.corrupt-0")).unwrap(), [0xff]);
        assert_eq!(std::fs::read(dir.0.join("group-seats.json.corrupt-0")).unwrap(), b"{");
        assert_eq!(opened.identity().id.len(), 32);
        assert!(opened.members("g").is_empty());
        std::fs::write(&id, format!("{}\r\n", opened.identity().id)).unwrap();
        std::fs::write(&seats, "[]").unwrap();
        let next = Groups::open(&dir, Presets("a")).unwrap();
        assert_eq!(next.identity(), opened.identity());
        assert_eq!(std::fs::read(dir.0.join("group-seats.json.corrupt-1")).unwrap(), b"[]");
        next.assign("tab", seat("worker")).unwrap();
        let reopened = Groups::open(&dir, Presets("a")).unwrap();
        assert_eq!(reopened.seat("tab"), next.seat("tab"));
        std::fs::remove_dir_all(dir.0).unwrap();
    }

    #[test]
    fn read_errors_are_not_treated_as_corruption() {
        let dir = data();
        std::fs::create_dir_all(dir.0.join("runtime-id")).unwrap();
        assert!(Groups::open(&dir, Presets("a")).is_err());
        assert!(!dir.0.join("runtime-id.corrupt-0").exists());
        std::fs::remove_dir_all(dir.0).unwrap();
    }

    #[test]
    fn saved_seats_reserve_names_until_released() {
        let dir = data();
        let groups = Groups::open(&dir, Presets("a")).unwrap();
        for i in 0..ADDRESSES.len() { groups.assign(&i.to_string(), seat("worker")).unwrap(); }
        let groups = Groups::open(&dir, Presets("a")).unwrap();
        let names: std::collections::BTreeSet<_> = groups.members("g").into_iter().map(|(_, s)| s.address).collect();
        assert_eq!(names, ADDRESSES.map(str::to_owned).into());
        assert_eq!(groups.assign("full", seat("worker")), Err("FULL"));
        let first = groups.seat("0").unwrap();
        groups.assign("0", None).unwrap();
        assert_eq!(groups.assign("free", seat("worker")).unwrap().unwrap().address, first.address);
        std::fs::remove_dir_all(dir.0).unwrap();
    }
}
