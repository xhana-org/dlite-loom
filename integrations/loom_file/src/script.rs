use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub fn pick_script() -> Option<PathBuf> {
    rfd::FileDialog::new()
        .add_filter("Scripts", &["ps1", "py", "js", "mjs", "cjs", "sh", "bash"])
        .pick_file()
}

pub fn import_script() -> Result<Option<(String, String, String)>, &'static str> {
    use std::io::Read;
    let Some(path) = pick_script() else { return Ok(None) };
    let file = std::fs::File::open(&path).map_err(|_| "READ")?;
    let mut body = String::new();
    const LIMIT: u64 = 2 * 1024 * 1024;
    file.take(LIMIT + 1).read_to_string(&mut body).map_err(|_| "FORMAT")?;
    if body.len() as u64 > LIMIT || body.contains('\0') {
        return Err("FORMAT");
    }
    let name = path.file_name().and_then(|s| s.to_str()).ok_or("PATH")?.to_owned();
    Ok(Some((path.to_string_lossy().into_owned(),name,body)))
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
        .set_title("로컬 스크립트 실행")
        .set_description(format!("신뢰하는 파일과 인자만 실행하세요.\n{command:?}"))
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
