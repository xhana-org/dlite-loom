use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub fn pick_script() -> Option<PathBuf> {
    rfd::FileDialog::new()
        .add_filter("Scripts", &["ps1", "py", "js", "mjs", "cjs", "sh", "bash"])
        .pick_file()
}

pub fn confirm_and_run(
    path: &Path,
    interpreter: &str,
    args: &[String],
) -> Result<Option<i32>, &'static str> {
    let mut command = Command::new(interpreter);
    if matches!(interpreter, "powershell.exe" | "pwsh") {
        command.args(["-NoProfile", "-NonInteractive", "-File"]);
    }
    command.arg(path).args(args).stdin(Stdio::null());
    let accepted = rfd::MessageDialog::new()
        .set_title("Run local script")
        .set_description(format!("Only run files and arguments you trust.\n{command:?}"))
        .set_buttons(rfd::MessageButtons::OkCancel)
        .set_level(rfd::MessageLevel::Warning)
        .show();
    if accepted != rfd::MessageDialogResult::Ok {
        return Ok(None);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.status().map(|s| Some(s.code().unwrap_or(-1))).map_err(|_| "SCRIPT_RUN")
}
