//! The ACP registry: the public list of agents that speak ACP, each with its icon and how it is
//! started. Read only when asked; nothing of it is kept here.

use serde_json::Value;
use std::time::Duration;

const INDEX: &str = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";
const TIMEOUT: Duration = Duration::from_secs(20);
/// An icon is a small one-colour SVG; anything larger is not one.
const ICON_MAX: usize = 64 * 1024;

/// One agent listed there.
#[derive(Clone, PartialEq, Debug)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    /// The command line that starts it and what its environment gets; None when it comes only as
    /// a download for each system.
    pub launch: Option<Launch>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Launch {
    pub command: Vec<String>,
    pub env: Vec<(String, String)>,
}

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

    async fn get(&self, url: &str) -> Option<String> {
        self.0.get(url).send().await.ok()?.error_for_status().ok()?.text().await.ok()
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
    })
}

fn launch(runner: &[&str], way: &Value) -> Option<Launch> {
    let package = way["package"].as_str()?;
    let args = way["args"].as_array().into_iter().flatten().filter_map(Value::as_str);
    Some(Launch {
        command: runner.iter().copied().chain([package]).chain(args).map(str::to_owned).collect(),
        env: way["env"].as_object().into_iter().flatten()
            .filter_map(|(name, value)| Some((name.clone(), value.as_str()?.to_owned()))).collect(),
    })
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
        assert_eq!(parse("not json"), None);
    }

    #[tokio::test]
    #[ignore = "reads the live registry"]
    async fn the_live_registry_reads() {
        let registry = Registry::new().unwrap();
        let entries = registry.entries().await.unwrap();
        assert!(entries.iter().filter(|e| e.launch.is_some()).count() > 10);
        assert!(registry.icon(entries[0].icon.as_ref().unwrap()).await.is_some());
    }
}
