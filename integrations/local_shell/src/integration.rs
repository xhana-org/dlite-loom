//! Shell integration: the shell marks its prompt (OSC 133;A, and 133;B where the prompt
//! can be wrapped), says how the command before it ended (OSC 133;D) and reports its working directory (OSC 7), so the terminal module
//! reads those marks instead of guessing from the prompt's text. A shell or prompt that
//! replaces these hooks simply sends no marks, and the module falls back to the text.

use portable_pty::CommandBuilder;

/// PowerShell, the one Windows brings and the newer one alike.
pub fn powershell(cmd: &mut CommandBuilder) {
    cmd.args(["-NoLogo", "-NoExit", "-EncodedCommand", &powershell_prompt()]);
}

/// The prompt wrapper for `-EncodedCommand` (UTF-16LE, base64). It runs after the user's profile, so
/// it wraps whatever prompt the profile set.
fn powershell_prompt() -> String {
    // The last command's `$?` is put back for the original prompt, which may show it.
    let script = concat!(
        "$global:__LoomPrompt=$function:prompt;",
        "function global:prompt{",
        "$ok=$?;if(!$ok){Write-Error 'failed' -ErrorAction Ignore};",
        "$p=(& $global:__LoomPrompt) -join '';",
        "$e=[char]27;$b=[char]7;",
        "$l=$executionContext.SessionState.Path.CurrentLocation;",
        "$m=\"$e]133;D;$([int]!$ok)$b$e]133;A$b\";",
        "if($l.Provider.Name -eq 'FileSystem'){",
        "$m+=\"$e]7;file://localhost\"+($l.ProviderPath -replace '\\\\','/' -replace '^(?!/)','/')+$b};",
        "\"$m$p$e]133;B$b\"}",
    );
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    base64(&bytes)
}

fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, &b)| n | (b as u32) << (16 - 8 * i));
        for i in 0..4 {
            out.push(if i <= chunk.len() {
                TABLE[(n >> (18 - 6 * i) & 63) as usize] as char
            } else {
                '='
            });
        }
    }
    out
}

/// bash, as a login shell with the user's own startup files; only a prompt hook is added.
pub fn bash(cmd: &mut CommandBuilder) {
    cmd.arg("-l");
    bash_prompt(cmd);
}

fn bash_prompt(cmd: &mut CommandBuilder) {
    // Read before the user's PROMPT_COMMAND, restoring `$?` for it and for PS1.
    let marks = r#"__loom_s=$?; printf '\e]133;D;%s\a\e]133;A\a\e]7;file://%s%s\a' "$__loom_s" "$HOSTNAME" "$PWD"; (exit $__loom_s)"#;
    let value = match std::env::var("PROMPT_COMMAND") {
        Ok(existing) if !existing.is_empty() => format!("{marks}; {existing}"),
        _ => marks.to_owned(),
    };
    cmd.env("PROMPT_COMMAND", value);
}

/// zsh, as a login shell with the user's own startup files; only a prompt hook is added.
pub fn zsh(cmd: &mut CommandBuilder) {
    cmd.arg("-l");
    let user = std::env::var("ZDOTDIR").ok().or_else(|| std::env::home_dir().map(|h| h.display().to_string()));
    if let Some((dir, user)) = zsh_dir().zip(user) {
        cmd.env("LOOM_ZDOTDIR", user);
        cmd.env("ZDOTDIR", dir);
    }
}

/// fish 4 sends OSC 133 and OSC 7 by itself.
pub fn fish(cmd: &mut CommandBuilder) {
    cmd.arg("-l");
}

/// cmd has only its prompt's text to say anything with, so it never says that a command failed.
pub fn cmd(cmd: &mut CommandBuilder) {
    let prompt = cmd.get_env("PROMPT").and_then(|p| p.to_str()).unwrap_or("$P$G").to_owned();
    cmd.env("PROMPT", format!(r"$e]133;D$e\$e]133;A$e\$e]7;file://localhost/$P$e\{prompt}$e]133;B$e\"));
}

// zsh reads its startup files from ZDOTDIR. These ones load the user's own files from
// their real ZDOTDIR, add the prompt hook, and hand ZDOTDIR back.
fn zsh_dir() -> Option<std::path::PathBuf> {
    let dir = std::env::home_dir()?.join(".cache/dlite-loom/zsh");
    std::fs::create_dir_all(&dir).ok()?;
    let user = |name: &str| format!("[ -f \"$LOOM_ZDOTDIR/{name}\" ] && . \"$LOOM_ZDOTDIR/{name}\"\n");
    let files = [
        (
            ".zshenv",
            format!(
                "__loom_dir=$ZDOTDIR\nZDOTDIR=$LOOM_ZDOTDIR\n{}LOOM_ZDOTDIR=$ZDOTDIR\nZDOTDIR=$__loom_dir\nunset __loom_dir\n",
                user(".zshenv")
            ),
        ),
        (".zprofile", user(".zprofile")),
        (
            ".zshrc",
            format!(
                "{}ZDOTDIR=$LOOM_ZDOTDIR\nunset LOOM_ZDOTDIR\n__loom_precmd() {{ local s=$?; printf '\\e]133;D;%s\\a\\e]133;A\\a\\e]7;file://%s%s\\a' \"$s\" \"$HOST\" \"$PWD\"; return $s }}\nprecmd_functions+=(__loom_precmd)\n",
                user(".zshrc")
            ),
        ),
    ];
    for (name, text) in files {
        let path = dir.join(name);
        if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
            std::fs::write(&path, text).ok()?;
        }
    }
    Some(dir)
}

#[test]
fn powershell_script_is_base64_utf16() {
    assert_eq!(base64(b"Man"), "TWFu");
    assert_eq!(base64(b"Ma"), "TWE=");
    assert_eq!(base64(b"M"), "TQ==");
    assert!(powershell_prompt().starts_with("JABnAGwAbwBiAGEAbAA6AF8AXwBMAG8AbwBtAFAAcgBvAG0AcAB0AD0A"));
}

#[cfg(unix)]
#[test]
fn bash_prompts_send_marks_and_keep_the_exit_status() {
    use std::io::{Read, Write};
    use std::{sync::mpsc::sync_channel, thread, time::Duration};
    let Ok(bash) = std::process::Command::new("bash").arg("--version").output() else {
        return;
    };
    assert!(bash.status.success());
    let pair = portable_pty::native_pty_system()
        .openpty(portable_pty::PtySize { cols: 80, rows: 24, pixel_width: 0, pixel_height: 0 })
        .unwrap();
    let mut cmd = CommandBuilder::new("bash");
    cmd.args(["--norc", "--noprofile", "-i"]);
    cmd.env("PS1", "[$?] ");
    cmd.cwd("/tmp");
    bash_prompt(&mut cmd);
    let mut reader = pair.master.try_clone_reader().unwrap();
    let mut writer = pair.master.take_writer().unwrap();
    let mut child = pair.slave.spawn_command(cmd).unwrap();
    let (tx, rx) = sync_channel(1);
    thread::spawn(move || {
        let mut output = Vec::new();
        let mut buf = [0; 4096];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 {
                break;
            }
            output.extend_from_slice(&buf[..n]);
            if output.windows(4).any(|w| w == b"[3] ") {
                break;
            }
        }
        let _ = tx.send(output);
    });
    writer.write_all(b"(exit 3)\r").unwrap();
    let output = rx.recv_timeout(Duration::from_secs(10)).unwrap();
    let _ = child.kill();
    let text = String::from_utf8_lossy(&output);
    assert!(text.contains("\x1b]133;D;3\x07\x1b]133;A\x07"), "{text:?}");
    assert!(text.contains("/tmp\x07"), "{text:?}");
    assert!(text.contains("[3] "), "{text:?}");
}
