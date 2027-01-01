//! The ACP registry: the public list of agents that speak ACP, each with its icon and how it is
//! started. Read only when asked; nothing of it is kept here.

use serde_json::Value;
use std::time::Duration;

const INDEX: &str = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";
/// What npm says of one version of a package; its programs are among it.
const NPM: &str = "https://registry.npmjs.org";
const TIMEOUT: Duration = Duration::from_secs(20);
/// An icon is a small one-colour SVG; anything larger is not one.
const ICON_MAX: usize = 64 * 1024;

/// One agent listed there.
#[derive(Clone, PartialEq, Debug)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    /// The command line that fetches and starts it, and what its environment gets; None when it
    /// comes only as a download.
    pub launch: Option<Launch>,
    /// The command line of its download for this system, by the program's bare name: what starts it
    /// once the user has installed it.
    pub download: Option<Launch>,
    /// The maker's page.
    pub page: Option<String>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Launch {
    pub command: Vec<String>,
    pub env: Vec<(String, String)>,
}

#[derive(Clone)]
pub struct Registry(reqwest::Client);

impl Registry {
    pub fn new() -> Option<Self> {
        reqwest::Client::builder().timeout(TIMEOUT).build().ok().map(Self)
    }

    /// Every agent listed; None when the list could not be read.
    pub async fn entries(&self) -> Option<Vec<Entry>> {
        parse(&self.get(INDEX).await?)
    }

    /// The SVG at an entry's `icon`.
    pub async fn icon(&self, url: &str) -> Option<String> {
        let svg = self.get(url).await?;
        (svg.len() <= ICON_MAX && svg.contains("<svg")).then_some(svg)
    }

    /// The programs the npm package that `launch` fetches puts on PATH when it is installed; empty
    /// when it is no npm package, or npm did not say.
    pub async fn programs(&self, launch: &Launch) -> Vec<String> {
        let [runner, _, package, ..] = launch.command.as_slice() else { return Vec::new() };
        if runner != "npx" {
            return Vec::new();
        }
        let (name, version) = versioned(package);
        let about = self.get(&format!("{NPM}/{name}/{version}")).await;
        about.and_then(|about| serde_json::from_str(&about).ok()).map(|about| bins(name, &about)).unwrap_or_default()
    }

    async fn get(&self, url: &str) -> Option<String> {
        self.0.get(url).send().await.ok()?.error_for_status().ok()?.text().await.ok()
    }
}

/// `@scope/name@1.2` as its name and version.
fn versioned(package: &str) -> (&str, &str) {
    match package.rsplit_once('@') {
        Some((name, version)) if !name.is_empty() => (name, version),
        _ => (package, "latest"),
    }
}

/// `bin` is a file, for a program named like the package, or a file for each name.
fn bins(package: &str, about: &Value) -> Vec<String> {
    match &about["bin"] {
        Value::String(_) => vec![package.rsplit('/').next().unwrap_or(package).to_owned()],
        Value::Object(files) => files.keys().cloned().collect(),
        _ => Vec::new(),
    }
}

/// An entry it cannot read is left out; the rest stand.
fn parse(index: &str) -> Option<Vec<Entry>> {
    let index: Value = serde_json::from_str(index).ok()?;
    Some(index["agents"].as_array()?.iter().filter_map(entry).collect())
}

fn entry(agent: &Value) -> Option<Entry> {
    let id = agent["id"].as_str()?;
    // It becomes an agent key, the first part of model keys (`/`) and account keys (`:`).
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) {
        return None;
    }
    let ways = &agent["distribution"];
    Some(Entry {
        id: id.to_owned(),
        name: agent["name"].as_str()?.to_owned(),
        icon: agent["icon"].as_str().filter(|url| url.starts_with("https://")).map(str::to_owned),
        launch: launch(&["npx", "-y"], &ways["npx"]).or_else(|| launch(&["uvx"], &ways["uvx"])),
        download: download(&ways["binary"][system()]),
        page: ["website", "repository"].iter().find_map(|k| agent[k].as_str().filter(|url| url.starts_with("https://"))).map(str::to_owned),
    })
}

/// This system as the registry names it.
fn system() -> String {
    let os = if cfg!(target_os = "macos") { "darwin" } else { std::env::consts::OS };
    format!("{os}-{}", std::env::consts::ARCH)
}

/// `cmd` is a file inside the download: what is installed from it goes by the file's name.
fn download(way: &Value) -> Option<Launch> {
    let file = way["cmd"].as_str()?.rsplit(['/', '\\']).next()?;
    let program = [".exe", ".cmd", ".bat"].iter().find_map(|end| file.strip_suffix(end)).unwrap_or(file);
    (!program.is_empty()).then(|| started(&[program], way))
}

fn launch(runner: &[&str], way: &Value) -> Option<Launch> {
    let package = way["package"].as_str()?;
    Some(started(&[runner, &[package]].concat(), way))
}

fn started(program: &[&str], way: &Value) -> Launch {
    let args = way["args"].as_array().into_iter().flatten().filter_map(Value::as_str);
    Launch {
        command: program.iter().copied().chain(args).map(str::to_owned).collect(),
        env: way["env"].as_object().into_iter().flatten()
            .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned()))).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_entry_says_how_it_starts_and_an_unreadable_one_is_left_out() {
        let entries = parse(r#"{ "version": "1.0.0", "agents": [
            { "id": "gemini", "name": "Gemini CLI", "icon": "https://x/gemini.svg", "later": 1,
              "distribution": { "npx": { "package": "@google/gemini-cli@1", "args": ["--acp"], "env": { "A": "1" } } } },
            { "id": "fast", "name": "Fast", "distribution": { "uvx": { "package": "fast==1" } } },
            { "id": "amp", "name": "Amp", "distribution": { "binary": { "linux-x86_64": { "cmd": "amp" } } } },
            { "id": "a/b", "name": "Bad" },
            { "name": "No id" }
        ] }"#).unwrap();
        let line = |at: usize| entries[at].launch.as_ref().map(|l| l.command.join(" "));
        assert_eq!(entries.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["gemini", "fast", "amp"]);
        assert_eq!(line(0).as_deref(), Some("npx -y @google/gemini-cli@1 --acp"));
        assert_eq!(entries[0].launch.as_ref().unwrap().env, [("A".to_owned(), "1".to_owned())]);
        assert_eq!(line(1).as_deref(), Some("uvx fast==1"));
        assert_eq!(line(2), None);
        assert_eq!(entries[2].page, None);
        assert_eq!(parse("not json"), None);
    }

    #[test]
    fn a_download_starts_by_its_bare_name_on_this_system_alone() {
        let agent = |system: &str| serde_json::json!({ "id": "devin", "name": "Devin", "website": "http://no", "repository": "https://devin",
            "distribution": { "binary": { system: { "cmd": "./bin\\devin.exe", "args": ["acp"], "env": { "A": "1" } } } } });
        let here = entry(&agent(&system())).unwrap();
        assert_eq!(here.download, Some(Launch { command: vec!["devin".into(), "acp".into()], env: vec![("A".into(), "1".into())] }));
        assert_eq!(here.page.as_deref(), Some("https://devin"));
        assert_eq!(entry(&agent("plan9-mips")).unwrap().download, None);
    }

    #[test]
    fn a_package_says_its_programs() {
        assert_eq!(versioned("@google/gemini-cli@0.7.1"), ("@google/gemini-cli", "0.7.1"));
        assert_eq!(versioned("@google/gemini-cli"), ("@google/gemini-cli", "latest"));
        assert_eq!(bins("@a/b", &serde_json::json!({ "bin": "x.js" })), ["b"]);
        assert_eq!(bins("@a/b", &serde_json::json!({ "bin": { "one": "x.js", "two": "y.js" } })), ["one", "two"]);
        assert!(bins("b", &serde_json::json!({})).is_empty());
    }

    #[tokio::test]
    #[ignore = "reads the live registry"]
    async fn the_live_registry_reads() {
        let registry = Registry::new().unwrap();
        let entries = registry.entries().await.unwrap();
        assert!(entries.iter().filter(|e| e.launch.is_some()).count() > 10);
        let gemini = entries.iter().find(|e| e.id == "gemini").unwrap();
        assert_eq!(registry.programs(gemini.launch.as_ref().unwrap()).await, ["gemini"]);
        assert!(registry.icon(entries[0].icon.as_ref().unwrap()).await.is_some());
    }
}
