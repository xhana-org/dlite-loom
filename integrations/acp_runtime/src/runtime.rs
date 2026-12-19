//! Where an adapter runs, and so how its process starts and how its `xhana` reaches the host. Every
//! difference between operating-system boundaries is one row of [`RUNTIMES`]; the rest of a start
//! is shared (`AcpRuntime::agent_as`).

use serde::{Deserialize, Serialize};

/// Where an adapter's process runs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Runtime {
    /// On this computer, as any other program.
    #[default]
    Native,
    /// In WSL, started from Windows. Its `xhana` hands every call to `xhana.exe`, a Windows process,
    /// so it reaches the host as a native one does (WSL interop must be on).
    Wsl,
}

/// How `xhana` in a runtime reaches the host. A runtime whose processes cannot reach this
/// computer's loopback (a container) names its own way here.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Reach {
    Loopback,
}

/// One runtime's differences.
pub(crate) struct Row {
    /// Words put before the adapter's command line.
    pub(crate) wrap: &'static [&'static str],
    /// `:`-separated lists to extend besides the `xhana` variables, as name and the items added.
    pub(crate) env: &'static [(&'static str, &'static str)],
    /// Whether `xhana` there is the shim that calls `xhana.exe`.
    pub(crate) shim: bool,
    pub(crate) reach: Reach,
}

/// WSL passes on only the Windows variables `WSLENV` names, both ways, so `xhana.exe` started from
/// WSL gets them back; `/p` turns the program's path into WSL's. The names are `loom_contract`'s.
pub(crate) const WSLENV: &str = "XHANA_SESSION:XHANA_HOST:XHANA_BIN/p";

pub(crate) const RUNTIMES: &[(Runtime, Row)] = &[
    (Runtime::Native, Row { wrap: &[], env: &[], shim: false, reach: Reach::Loopback }),
    (Runtime::Wsl, Row { wrap: &["wsl.exe", "--"], env: &[("WSLENV", WSLENV)], shim: true, reach: Reach::Loopback }),
];

impl Runtime {
    pub(crate) fn row(self) -> &'static Row {
        &RUNTIMES.iter().find(|(r, _)| *r == self).expect("every runtime has a row").1
    }
}

/// The shim WSL's `xhana` is: a POSIX script beside nothing else, handing its words to `xhana.exe`.
pub(crate) const SHIM: &str = "#!/bin/sh\nexec xhana.exe \"$@\"\n";
