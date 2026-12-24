//! The roles the app itself ships, apart from every user preset. Each reads one document of the
//! `builtin` folder, compiled into the app and placed ahead of its first prompt, and is wired to no
//! other seat.
use crate::serve::Served;
use crate::wiring::PresetWiring;
use std::collections::HashMap;

/// Each role's key and the document injected into its seats.
const ROLES: &[(&str, &str)] = &[
    ("builtin.security-review", include_str!("../builtin/security-review.md")),
];

pub(crate) fn roles() -> Served {
    let mut served = Served { texts: Default::default(), reads: HashMap::new(), entries: HashMap::new(), wiring: PresetWiring::default(), written: Default::default() };
    for (role, text) in ROLES {
        served.texts.insert(role.to_string(), text.to_string());
        served.reads.insert(role.to_string(), vec![role.to_string()]);
        served.entries.insert(role.to_string(), role.to_string());
    }
    served
}

#[cfg(test)]
#[test]
fn every_shipped_role_has_its_document_and_reaches_no_seat() {
    let served = roles();
    for (role, _) in ROLES {
        assert!(served.texts.get(*role).is_some_and(|text| !text.trim().is_empty()), "{role}");
    }
    assert!(served.wiring.peers.is_empty() && served.wiring.seats.is_empty());
}
