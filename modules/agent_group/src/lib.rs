//! Group seats exist independently of running agents and saved conversations.

use loom_contract::{GroupSeats, Seat, Seating, SeatPresets, BRIEF, head::READ};
use loom_storage_io::{AppData, Record, replace};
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
type Wiring = loom_contract::Wiring<BTreeMap<String, Links>, std::collections::BTreeSet<String>, BTreeMap<String, Vec<String>>, Vec<String>, PathBuf>;

pub struct Groups<P> {
    path: PathBuf,
    seats: Mutex<Seats>,
    presets: P,
}

impl<P> Groups<P> {
    pub fn open(data: &AppData, presets: P) -> io::Result<Self> {
        let path = data.access(Record::GroupSeats, |p| p.to_owned());
        let seats = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(e) if e.kind() == io::ErrorKind::NotFound => Seats::new(),
            Err(e) => return Err(e),
        };
        Ok(Self { path, seats: Mutex::new(seats), presets })
    }
}

impl<P: SeatPresets<Text = String, Docs = Vec<String>, Wiring = Wiring>> GroupSeats for Groups<P> {
    type Text = String;
    type Members = Vec<(String, Seat<String>)>;
    type Docs = Vec<String>;
    type Wiring = Wiring;
    type Links = Links;

    fn links(&self, preset: &str, role: &str) -> Links {
        let mut links = self.presets.wiring(preset).and_then(|mut w| w.peers.remove(role)).unwrap_or_default();
        for limit in links.values_mut() { *limit = (*limit).min(loom_contract::MAX_ROUND_TRIPS); }
        links
    }

    fn assign(&self, tab: &str, seating: Option<Seating<String>>) -> Result<Option<Seat<String>>, &'static str> {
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
            let seat = Seat { preset: s.preset, role: s.role, group: s.group, address, binding: fastrand::u64(..) };
            next.insert(tab.to_owned(), seat.clone());
            Some(seat)
        } else { None };
        replace(&self.path, &serde_json::to_vec(&next).map_err(|_| "WRITE")?).map_err(|_| "WRITE")?;
        *seats = next;
        Ok(assigned)
    }

    fn seat(&self, tab: &str) -> Option<Seat<String>> {
        self.seats.lock().unwrap().get(tab).cloned()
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

    fn brief(&self, tab: &str, binding: u64) -> Option<String> {
        let me = self.seat(tab).filter(|s| s.binding == binding)?;
        let entry = self.presets.entry(&me.preset, &me.role).ok().flatten()
            .map(|text| format!("{text}\n")).unwrap_or_default();
        if me.is_builtin() { return Some(format!("{entry}\n")); }
        let header = BRIEF.replace("{role}", &me.role).replace("{address}", &me.address);
        let role = self.presets.read(&me.preset, &me.role, tab, &me.role)
            .unwrap_or_else(|_| format!("Read your role before acting: `{READ} {}`\n", me.role));
        Some(format!("{header}\n\n{entry}{role}\n"))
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
        fn entry(&self, _: &str, _: &str) -> Result<Option<String>, &'static str> { Ok(Some(self.0.into())) }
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
        assert_eq!(owner.brief("w", worker.binding).unwrap(), format!("{header}\n\nowner\nowner w worker\n"));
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
