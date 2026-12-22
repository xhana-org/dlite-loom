//! Where an adapter runs, and so how its process starts and how what it is handed reaches it. Every
//! difference between [`Runtime`]s is one row of [`row`]; the rest of a start is shared
//! (`AcpRuntime::agent_as`, `launch_env`).

use loom_contract::Runtime;

/// One runtime's differences.
pub(crate) struct Row {
    /// Whether this computer can start it.
    pub(crate) here: bool,
    /// Words put before the adapter's command line.
    pub(crate) wrap: &'static [&'static str],
    /// The `:`-separated list naming which of the variables set for the adapter cross into the
    /// runtime, a path marked `/p` so it arrives as the runtime's own; None when all of them do.
    pub(crate) forward: Option<&'static str>,
    /// Whether `xhana` there is the shim that calls `xhana.exe`.
    pub(crate) shim: bool,
}

/// The runtime table.
pub(crate) const fn row(runtime: Runtime) -> Row {
    match runtime {
        Runtime::Native => Row { here: true, wrap: &[], forward: None, shim: false },
        // WSL passes on only the Windows variables `WSLENV` names, both ways, so `xhana.exe` started
        // from WSL gets them back. Its `xhana` hands every call to `xhana.exe`, a Windows process, so
        // it reaches the host as a native one does (WSL interop must be on, and WSL puts Windows'
        // PATH after its own).
        Runtime::Wsl => Row { here: cfg!(windows), wrap: &["wsl.exe", "--"], forward: Some("WSLENV"), shim: true },
    }
}

/// Whether this computer can start adapters in `runtime`.
pub(crate) fn offered(runtime: Runtime) -> bool {
    row(runtime).here
}

/// The shim WSL's `xhana` is: a POSIX script beside nothing else, handing its words to `xhana.exe`.
pub(crate) const SHIM: &str = "#!/bin/sh\nexec xhana.exe \"$@\"\n";
