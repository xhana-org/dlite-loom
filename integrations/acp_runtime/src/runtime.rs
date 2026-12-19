//! Where an adapter runs, and so how its process starts and how its `xhana` reaches the host. Every
//! difference between [`Runtime`]s is one row of [`row`]; the rest of a start is shared
//! (`AcpRuntime::agent_as`).

use loom_contract::Runtime;

/// How `xhana` in a runtime reaches the host. A runtime whose processes cannot reach this
/// computer's loopback (a container) names its own way here.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Reach {
    Loopback,
}

/// One runtime's differences.
pub(crate) struct Row {
    /// Whether this computer can start it.
    pub(crate) here: bool,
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

/// The runtime table.
pub(crate) const fn row(runtime: Runtime) -> Row {
    match runtime {
        Runtime::Native => Row { here: true, wrap: &[], env: &[], shim: false, reach: Reach::Loopback },
        // Its `xhana` hands every call to `xhana.exe`, a Windows process, so it reaches the host as
        // a native one does (WSL interop must be on, and WSL puts Windows' PATH after its own).
        Runtime::Wsl => Row { here: cfg!(windows), wrap: &["wsl.exe", "--"], env: &[("WSLENV", WSLENV)], shim: true, reach: Reach::Loopback },
    }
}

/// Whether this computer can start adapters in `runtime`.
pub fn offered(runtime: Runtime) -> bool {
    row(runtime).here
}

/// The shim WSL's `xhana` is: a POSIX script beside nothing else, handing its words to `xhana.exe`.
pub(crate) const SHIM: &str = "#!/bin/sh\nexec xhana.exe \"$@\"\n";
