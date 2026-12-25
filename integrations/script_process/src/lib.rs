//! Runs a plugin's script in the background and ends it with everything it started.
use loom_contract::{ScriptEnd, ScriptLaunch};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread::{Builder, JoinHandle, spawn};

#[derive(Clone, Copy)]
pub struct ScriptProcess;

/// `run` as the system's own shell reads it: what it starts, and how, is for whoever wrote it to say.
fn shell(run: &str) -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new("cmd.exe");
        // The console's encoding is that of the letters.
        command.raw_arg(format!("/D /S /C \"chcp 65001 <nul >nul & {run}\""));
        command
    }
    #[cfg(unix)]
    {
        let mut command = Command::new("sh");
        command.args(["-c", run]);
        command
    }
}

impl ScriptLaunch<Path> for ScriptProcess {
    type Text = String;
    type Guard = tree::Guard;

    fn launch(&self, folder: &Path, run: &str, env: &[(String, String)], input: Option<&str>, ended: impl FnOnce(ScriptEnd<String>) + Send + 'static) -> Result<Self::Guard, &'static str> {
        let pipe = || if input.is_some() { Stdio::piped() } else { Stdio::null() };
        let mut command = shell(run);
        command.current_dir(folder)
            // Letters are UTF-8, whatever the system's own encoding is.
            .env("PYTHONUTF8", "1")
            .envs(env.iter().map(|(name, value)| (name, value)))
            .stdin(pipe()).stdout(pipe()).stderr(pipe());
        let (mut child, guard, reaped) = tree::spawn(command).map_err(|_| "PLUGIN_RUN")?;
        // Each pipe on its own thread: one left full would hold the script up.
        if let Some((mut stdin, input)) = child.stdin.take().zip(input.map(str::to_owned)) {
            spawn(move || { let _ = stdin.write_all(input.as_bytes()); });
        }
        let (out, err) = (child.stdout.take().map(all_of), child.stderr.take().map(all_of));
        Builder::new().name("plugin-script".into()).spawn(move || {
            let said = |pipe: Option<JoinHandle<String>>| pipe.and_then(|pipe| pipe.join().ok()).unwrap_or_default();
            let (out, err) = (said(out), said(err));
            let code = child.wait().ok().and_then(|status| status.code());
            reaped();
            ended(ScriptEnd { code, out, err });
        }).map_err(|_| "PLUGIN_RUN")?;
        Ok(guard)
    }
}

/// All a pipe gives, once it closes.
fn all_of(mut pipe: impl Read + Send + 'static) -> JoinHandle<String> {
    spawn(move || {
        let mut bytes = Vec::new();
        let _ = pipe.read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).into_owned()
    })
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
