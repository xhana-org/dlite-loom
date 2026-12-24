use super::{Path, PathBuf, Result, fs};
use base64::Engine;

/// The largest file a device may attach; base64 in a JSON call still fits the host's 16 MiB message.
pub const ATTACHMENT_LIMIT: usize = 10 << 20;

/// Saves a file sent from a device under `folder/.dliteloom/attachments`, a folder that ignores itself
/// in git, and returns where it went. `data` is base64; `name` keeps only its safe characters.
pub fn save_attachment(folder: &Path, name: &str, data: &str) -> Result<PathBuf> {
    if !folder.is_dir() {
        return Err("FOLDER");
    }
    if data.len() > ATTACHMENT_LIMIT.div_ceil(3) * 4 {
        return Err("SIZE");
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "FORMAT")?;
    let dir = folder.join(".dliteloom").join("attachments");
    fs::create_dir_all(&dir).map_err(|_| "WRITE")?;
    let ignore = dir.join(".gitignore");
    if !ignore.exists() {
        fs::write(&ignore, "*\n").map_err(|_| "WRITE")?;
    }
    let base = safe_name(name);
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or_default();
    for n in 0..100u32 {
        let path = dir.join(if n == 0 { format!("{stamp}-{base}") } else { format!("{stamp}-{n}-{base}") });
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                use std::io::Write;
                return match file.write_all(&bytes) {
                    Ok(()) => Ok(path),
                    Err(_) => {
                        let _ = fs::remove_file(&path);
                        Err("WRITE")
                    }
                };
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("WRITE"),
        }
    }
    Err("WRITE")
}

/// Letters, digits, `.`, `-` and `_` of the last path part, never starting with a dot.
fn safe_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let kept: String = last
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .take(80)
        .collect();
    let kept = kept.trim_start_matches('.');
    if kept.is_empty() { "file".to_owned() } else { kept.to_owned() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_inside_the_folder() {
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name("C:\\x\\사진 1.jpg"), "사진_1.jpg");
        assert_eq!(safe_name(".."), "file");
        assert_eq!(safe_name(".env"), "env");
    }

    #[test]
    fn saves_and_ignores_itself() {
        let folder = tempfile::tempdir().unwrap();
        let path = save_attachment(folder.path(), "a b.txt", "aGk=").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"hi");
        assert!(path.starts_with(folder.path().join(".dliteloom").join("attachments")));
        assert_eq!(fs::read_to_string(path.with_file_name(".gitignore")).unwrap(), "*\n");
        assert_ne!(save_attachment(folder.path(), "a b.txt", "aGk=").unwrap(), path);
        assert_eq!(save_attachment(folder.path(), "x", "!!"), Err("FORMAT"));
    }
}
