//! The shells the app knows, in one table: how each starts so that it marks its prompt, and how it
//! reads a path. Any other program opens too, the way a terminal opens it, only without the marks.

use crate::integration;
use portable_pty::CommandBuilder;
use std::env::consts::EXE_SUFFIX;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

pub struct Known {
    names: &'static [&'static str],
    /// Its arguments and environment.
    start: fn(&mut CommandBuilder),
    quote: fn(&str) -> String,
}

const SHELLS: &[Known] = &[
    Known { names: &["pwsh", "powershell"], start: integration::powershell, quote: quote_powershell },
    Known { names: &["bash"], start: integration::bash, quote: quote_posix },
    Known { names: &["zsh"], start: integration::zsh, quote: quote_posix },
    Known { names: &["fish"], start: integration::fish, quote: quote_posix },
    Known { names: &["cmd"], start: integration::cmd, quote: quote_cmd },
];

fn known(program: &Path) -> Option<&'static Known> {
    let name = program.file_stem()?.to_str()?;
    SHELLS.iter().find(|shell| shell.names.iter().any(|n| n.eq_ignore_ascii_case(name)))
}

/// Short display name of a resolved shell program (e.g. "pwsh", "powershell", "bash", "zsh").
pub fn display_name(program: &Path) -> String {
    let stem = program.file_stem().and_then(OsStr::to_str).unwrap_or("");
    if known(program).is_some() {
        stem.to_ascii_lowercase()
    } else {
        stem.to_owned()
    }
}

/// The program `shell` names, by its name or its path; when it is empty, the one this computer opens by
/// itself. None: there is no such program. Names are looked up on the PATH a new terminal gets, which
/// on Windows is the registry's now, not the one the app started with.
pub fn find(shell: &str) -> Option<PathBuf> {
    let environment = CommandBuilder::new_default_prog();
    let path = environment.get_env("PATH").unwrap_or_default();
    if shell.is_empty() { automatic(&environment, path) } else { on_path(shell, path) }
}

/// The user's login shell.
#[cfg(unix)]
fn automatic(environment: &CommandBuilder, _: &OsStr) -> Option<PathBuf> {
    Some(environment.get_shell().into())
}

/// Windows keeps no such choice of the user's: the newer PowerShell where it is installed, else its own.
#[cfg(windows)]
fn automatic(_: &CommandBuilder, path: &OsStr) -> Option<PathBuf> {
    ["pwsh", "powershell"].iter().find_map(|name| on_path(name, path))
}

fn on_path(shell: &str, path: &OsStr) -> Option<PathBuf> {
    // A path copied in Windows' Explorer comes in quotes.
    let shell = shell.trim_matches('"');
    // Joining an absolute path gives that path.
    std::env::split_paths(path)
        .flat_map(|dir| [dir.join(format!("{shell}{EXE_SUFFIX}")), dir.join(shell)])
        .find(|program| program.is_file())
}

/// The command that opens `program` as a terminal's shell.
pub fn command(program: &Path) -> CommandBuilder {
    let mut cmd = match known(program) {
        Some(shell) => {
            let mut cmd = CommandBuilder::new(program);
            (shell.start)(&mut cmd);
            cmd
        }
        // Starts what SHELL names, as a login shell.
        None if cfg!(unix) => CommandBuilder::new_default_prog(),
        None => CommandBuilder::new(program),
    };
    if cfg!(unix) {
        cmd.env("SHELL", program);
    }
    cmd
}

/// How the shell that `shell` names reads a path typed into it.
pub fn quoting(shell: &str) -> fn(&str) -> String {
    let other = if cfg!(windows) { quote_cmd } else { quote_posix };
    find(shell).as_deref().and_then(known).map_or(other, |shell| shell.quote)
}

/// `words` as the shell that `shell` names reads them: the program, then what it is given.
pub fn command_line(shell: &str, words: &[String]) -> String {
    match find(shell).as_deref().and_then(known) {
        Some(shell) => line(shell, words),
        None => words.iter().map(|word| quoting(shell)(word)).collect::<Vec<_>>().join(" "),
    }
}

fn line(shell: &Known, words: &[String]) -> String {
    let line = words.iter().map(|word| (shell.quote)(word)).collect::<Vec<_>>().join(" ");
    // PowerShell reads a quoted word at the start as text, not as a program.
    if shell.names.contains(&"pwsh") && line.starts_with(['"', '\'']) { format!("& {line}") } else { line }
}

/// Whether no shell reads anything into `text`, whose characters may be `also` too.
fn plain(text: &str, also: &[char]) -> bool {
    text.chars().all(|c| c.is_alphanumeric() || matches!(c, '/' | '.' | '_' | '-' | '+' | ':' | '%') || also.contains(&c))
}

fn quote_powershell(text: &str) -> String {
    // It reads a bare `,` as an array and `@` as splatting.
    if plain(text, &['\\', '=']) {
        text.to_owned()
    } else if text.contains(['$', '`']) {
        // Double quotes expand these; single quotes are literal.
        format!("'{}'", text.replace('\'', "''"))
    } else {
        format!("\"{text}\"")
    }
}

/// POSIX shells and fish both read 'a'\''b' as a'b.
pub(crate) fn quote_posix(text: &str) -> String {
    if plain(text, &[',', '@', '=']) { text.to_owned() } else { format!("'{}'", text.replace('\'', r"'\''")) }
}

/// A file name on Windows holds no `"`.
fn quote_cmd(text: &str) -> String {
    if plain(text, &['\\']) { text.to_owned() } else { format!("\"{text}\"") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_shell_gets_a_path_quoted_only_when_needed() {
        for (name, path, typed) in [
            ("pwsh", r"C:\Users\me\a.rs", r"C:\Users\me\a.rs"),
            ("powershell.exe", r"C:\My Files\a.png", r#""C:\My Files\a.png""#),
            ("PowerShell.EXE", r"C:\cost $5\it's.txt", r"'C:\cost $5\it''s.txt'"),
            ("pwsh", r"C:\a,b@c.txt", r#""C:\a,b@c.txt""#),
            ("bash", "/home/me/문서/a@b.md", "/home/me/문서/a@b.md"),
            ("zsh", "/tmp/my file.png", "'/tmp/my file.png'"),
            ("fish", "/tmp/it's $HOME", r"'/tmp/it'\''s $HOME'"),
            // Bare, bash would drop the backslashes.
            ("bash.exe", r"C:\Users\me\a.rs", r"'C:\Users\me\a.rs'"),
            ("cmd.exe", r"C:\Users\me\a.rs", r"C:\Users\me\a.rs"),
            ("cmd", r"C:\a & b\x=1.txt", r#""C:\a & b\x=1.txt""#),
        ] {
            assert_eq!((known(Path::new(name)).unwrap().quote)(path), typed, "{name}");
        }
    }

    #[test]
    fn a_command_line_starts_its_program_in_each_shell() {
        let words = [r"C:\My Tools\a.exe", "-y", "@a/b@1"].map(str::to_owned);
        for (name, typed) in [
            ("pwsh", r#"& "C:\My Tools\a.exe" -y "@a/b@1""#),
            ("cmd", r#""C:\My Tools\a.exe" -y "@a/b@1""#),
            ("bash", r"'C:\My Tools\a.exe' -y @a/b@1"),
        ] {
            assert_eq!(line(known(Path::new(name)).unwrap(), &words), typed, "{name}");
        }
        assert_eq!(line(known(Path::new("pwsh")).unwrap(), &words[1..]), r#"-y "@a/b@1""#);
    }

    #[test]
    fn a_shell_is_found_by_name_or_path_and_a_missing_one_is_not_replaced() {
        let folder = std::env::temp_dir().join(format!("local shell {}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let program = folder.join(format!("myshell{EXE_SUFFIX}"));
        std::fs::write(&program, "").unwrap();
        let path = std::env::join_paths([Path::new("/nowhere"), &folder]).unwrap();
        assert_eq!(on_path("myshell", &path).as_ref(), Some(&program));
        let whole = program.to_str().unwrap();
        assert_eq!(on_path(whole, "/nowhere".as_ref()).as_ref(), Some(&program));
        assert_eq!(on_path(&format!("\"{whole}\""), "/nowhere".as_ref()).as_ref(), Some(&program));
        assert_eq!(on_path("othershell", &path), None);
        std::fs::remove_dir_all(&folder).unwrap();
        assert_eq!(find("no-such-shell-anywhere"), None);
        assert!(find("").is_some_and(|program| program.is_file()));
    }
}
