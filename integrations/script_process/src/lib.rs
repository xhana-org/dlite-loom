//! Runs a plugin's collector script in the background and ends it with everything it started.
use loom_contract::CollectorLaunch;
use std::path::Path;
use std::process::{Command, Stdio};

#[derive(Clone, Copy)]
pub struct ScriptProcess;

fn command(script: &Path) -> Option<Command> {
    let python = if cfg!(windows) { "python" } else { "python3" };
    let mut command = match script.extension()?.to_str()? {
        "ps1" => {
            let mut c = Command::new(if cfg!(windows) { "powershell.exe" } else { "pwsh" });
            c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"]);
            c
        }
        "py" => Command::new(python),
        "js" | "mjs" => Command::new("node"),
        "sh" => Command::new("sh"),
        _ => return None,
    };
    command.arg(script).current_dir(script.parent()?)
        // A bytecode cache would change the folder the user approved.
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    Some(command)
}

impl CollectorLaunch<Path> for ScriptProcess {
    type Guard = tree::Guard;

    fn launch(&self, script: &Path, ended: impl FnOnce(Option<i32>) + Send + 'static) -> Result<Self::Guard, &'static str> {
        let (child, guard, reaped) = tree::spawn(command(script).ok_or("PLUGIN_RUN")?).map_err(|_| "PLUGIN_RUN")?;
        let mut child = child;
        std::thread::Builder::new().name("plugin-collector".into()).spawn(move || {
            let code = child.wait().ok().and_then(|status| status.code());
            reaped();
            ended(code);
        }).map_err(|_| "PLUGIN_RUN")?;
        Ok(guard)
    }
}

#[cfg(windows)]
mod tree {
    use std::io::{Error, Result};
    use std::os::windows::{io::{AsRawHandle, FromRawHandle, OwnedHandle}, process::CommandExt};
    use std::process::{Child, Command};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JobObjectExtendedLimitInformation, SetInformationJobObject,
    };

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    /// The only handle of the job the script runs in. The system ends the job's processes when it
    /// closes, also when the app itself is ended.
    pub struct Guard(#[allow(dead_code)] OwnedHandle);

    pub fn spawn(mut command: Command) -> Result<(Child, Guard, impl FnOnce() + Send + 'static)> {
        // SAFETY: null attributes and name are allowed; the handle is checked and owned from here on.
        let job = unsafe {
            let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if raw.is_null() { return Err(Error::last_os_error()); }
            OwnedHandle::from_raw_handle(raw)
        };
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // SAFETY: the pointer and size describe `limits`, which outlives the call.
        let set = unsafe {
            SetInformationJobObject(job.as_raw_handle(), JobObjectExtendedLimitInformation,
                (&raw const limits).cast(), size_of_val(&limits) as u32)
        };
        if set == 0 { return Err(Error::last_os_error()); }
        let mut child = command.creation_flags(CREATE_NO_WINDOW).spawn()?;
        // SAFETY: both handles are open.
        if unsafe { AssignProcessToJobObject(job.as_raw_handle(), child.as_raw_handle()) } == 0 {
            let error = Error::last_os_error();
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
        Ok((child, Guard(job), || {}))
    }
}

#[cfg(unix)]
mod tree {
    use std::io::Result;
    use std::os::unix::process::CommandExt;
    use std::process::{Child, Command};
    use std::sync::{Arc, Mutex, PoisonError};

    /// The script's process group, until its leader has been reaped: the id may be reused after that.
    pub struct Guard(Arc<Mutex<Option<i32>>>);

    fn end(group: &Mutex<Option<i32>>) {
        if let Some(id) = group.lock().unwrap_or_else(PoisonError::into_inner).take() {
            // SAFETY: signals a group this process created.
            unsafe { libc::kill(-id, libc::SIGKILL); }
        }
    }

    impl Drop for Guard {
        fn drop(&mut self) {
            end(&self.0);
        }
    }

    pub fn spawn(mut command: Command) -> Result<(Child, Guard, impl FnOnce() + Send + 'static)> {
        let child = command.process_group(0).spawn()?;
        let group = Arc::new(Mutex::new(Some(child.id() as i32)));
        let guard = Guard(group.clone());
        Ok((child, guard, move || end(&group)))
    }
}
