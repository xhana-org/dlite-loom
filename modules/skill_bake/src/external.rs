use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct External {
    path: PathBuf,
    exists: bool,
    reference: bool,
    reuse: Option<String>,
}

fn key(path: &Path) -> PathBuf {
    #[cfg(windows)]
    return PathBuf::from(path.to_string_lossy().replace('/', "\\").to_lowercase());
    #[cfg(not(windows))]
    path.to_owned()
}

pub fn inspect_files(
    paths: Vec<PathBuf>,
    registered: Vec<(String, PathBuf)>,
    probe: impl loom_contract::FileProbe<Path>,
) -> Vec<External> {
    let registry: std::collections::HashMap<_, _> = registered
        .into_iter()
        .map(|(id, path)| (key(&path), id))
        .collect();
    let mut seen = std::collections::HashSet::new();
    paths
        .into_iter()
        .filter_map(|path| {
            let identity = key(&path);
            if !seen.insert(identity.clone()) {
                return None;
            }
            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase();
            let reference = !matches!(
                ext.as_str(),
                "ps1"
                    | "psm1"
                    | "bat"
                    | "cmd"
                    | "sh"
                    | "bash"
                    | "zsh"
                    | "py"
                    | "pyw"
                    | "js"
                    | "mjs"
                    | "cjs"
                    | "ts"
                    | "rb"
                    | "pl"
                    | "lua"
                    | "vbs"
                    | "exe"
            );
            Some(External {
                exists: path.is_absolute() && probe.is_file(&path),
                reuse: registry.get(&identity).cloned(),
                reference,
                path,
            })
        })
        .collect()
}

pub fn run_local(
    path: PathBuf,
    fields: Vec<String>,
    execute: impl FnOnce(&Path, &str, &[String]) -> Result<Option<i32>, &'static str>,
) -> Result<Option<i32>, &'static str> {
    if !path.is_absolute() || fields.len() > 3 {
        return Err("SCRIPT_PATH");
    }
    let interpreter = match path.extension().and_then(|s| s.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
        "ps1" => if cfg!(windows) { "powershell.exe" } else { "pwsh" },
        "py" => if cfg!(windows) { "python" } else { "python3" },
        "js" | "mjs" | "cjs" => "node",
        "sh" => "sh",
        "bash" => "bash",
        _ => return Err("SCRIPT_TYPE"),
    };
    let mut args = Vec::new();
    for field in fields {
        args.extend(shlex::split(&field).ok_or("SCRIPT_ARGS")?);
    }
    execute(&path, interpreter, &args)
}
