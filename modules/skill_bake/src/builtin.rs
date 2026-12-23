//! The roles the app itself ships, apart from every user loom. Each reads one document of the
//! `builtin` folder, placed ahead of its first prompt, and is wired to no other seat. A debug build
//! reads the folder as it is now; a release carries it.
use crate::serve::Served;
use crate::wiring::LoomWiring;
use std::collections::HashMap;

/// Each role's key and the document injected into its seats.
const ROLES: &[(&str, &str)] = &[
    ("builtin.security-review", "security-review.md"),
];

#[derive(rust_embed::Embed)]
#[folder = "builtin"]
struct Documents;

/// A role whose document is missing is left out, so no seat opens on it.
pub(crate) fn roles() -> Served {
    let mut served = Served { texts: Default::default(), reads: HashMap::new(), entries: HashMap::new(), wiring: LoomWiring::default() };
    for (role, file) in ROLES {
        let Some(text) = Documents::get(file).and_then(|f| String::from_utf8(f.data.into_owned()).ok()) else { continue };
        served.texts.insert(role.to_string(), text);
        served.reads.insert(role.to_string(), vec![role.to_string()]);
        served.entries.insert(role.to_string(), role.to_string());
    }
    served
}

#[cfg(test)]
#[test]
fn every_shipped_role_has_its_document_and_reaches_no_seat() {
    let served = roles();
    for (role, file) in ROLES {
        assert!(served.texts.get(*role).is_some_and(|text| !text.trim().is_empty()), "{file}");
    }
    assert!(served.wiring.peers.is_empty() && served.wiring.seats.is_empty());
}
