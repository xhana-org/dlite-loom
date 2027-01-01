//! The folders programs are found in, as a PATH. The app's own is the one it started with; a program
//! installed since may be in a folder only a new terminal gets.

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;

/// The app's own PATH, and after it the folders installers use, in case the user's shell did not say.
pub fn path_at_start() -> OsString {
    let own = std::env::var_os("PATH").unwrap_or_default();
    joined(std::env::split_paths(&own).chain(usual())).unwrap_or(own)
}

/// The PATH a new terminal gets now, and after it what `known` has besides: nothing found before is
/// lost, even when the shell does not answer. Starts the login shell on Unix, which can take seconds.
pub fn path_now(known: &OsStr) -> OsString {
    let Some(new) = terminal_path() else { return known.to_owned() };
    joined(std::env::split_paths(&new).chain(std::env::split_paths(known))).unwrap_or_else(|| known.to_owned())
}

#[cfg(unix)]
fn terminal_path() -> Option<OsString> {
    crate::environment::login_environment()?.into_iter().find_map(|(name, value)| (name == "PATH").then_some(value))
}

/// Windows keeps it in the registry, which is read for each new terminal.
#[cfg(windows)]
fn terminal_path() -> Option<OsString> {
    portable_pty::CommandBuilder::new_default_prog().get_env("PATH").map(OsStr::to_owned)
}

/// Homebrew's folders (Apple silicon, Intel) and the one of a user's own programs.
#[cfg(unix)]
fn usual() -> Vec<PathBuf> {
    let own = std::env::home_dir().map(|home| home.join(".local/bin"));
    ["/opt/homebrew/bin", "/usr/local/bin"].into_iter().map(PathBuf::from).chain(own).collect()
}

/// Installers there write their folder to the registry.
#[cfg(windows)]
fn usual() -> Vec<PathBuf> {
    Vec::new()
}

/// Each folder once, where it comes first.
fn joined(folders: impl Iterator<Item = PathBuf>) -> Option<OsString> {
    let mut once = Vec::new();
    for folder in folders {
        if !folder.as_os_str().is_empty() && !once.contains(&folder) {
            once.push(folder);
        }
    }
    std::env::join_paths(once).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_folder_is_kept_once_in_the_order_it_comes() {
        let folders = ["/new", "/both", "", "/both", "/old", "/new"].map(PathBuf::from);
        let path = joined(folders.into_iter()).unwrap();
        assert_eq!(std::env::split_paths(&path).collect::<Vec<_>>(), ["/new", "/both", "/old"].map(PathBuf::from));
    }

    #[test]
    fn what_was_known_stays_when_the_path_is_read_again() {
        let known = std::env::join_paths(["/only/known"]).unwrap();
        assert!(std::env::split_paths(&path_now(&known)).any(|folder| folder == PathBuf::from("/only/known")));
    }
}
