//! Puts each account's usage, as last read, in `usage.json` for the plugins the user makes of it. The app's own
//! bar goes by the meter and reads nothing here.
use crate::Core;
use loom_contract::Account;
use loom_quota::Report;
use loom_storage_io::Record;
use serde_json::{Value, json};
use std::sync::Arc;
use tokio::sync::Notify;

/// Writes the file each time it would say otherwise, in the background.
pub(crate) fn export(core: &Arc<Core>) {
    // One host timer regardless of how many screens are connected.
    let poll = core.poll.clone();
    let weak = Arc::downgrade(core);
    core.runtime.spawn(async move {
        while let Some(core) = weak.upgrade() {
            let Ok(delay) = tokio::task::spawn_blocking(move || {
                core.quota.poll(core.agents.metered(), core.activity.active())
            }).await else { return };
            let _ = tokio::time::timeout(delay, poll.notified()).await;
        }
    });
    let news = Arc::new(Notify::new());
    let read = news.clone();
    core.quota.watch(move || read.notify_one());
    // Which accounts are followed and how the user reads usage are settings.
    let set = news.clone();
    let poll = core.poll.clone();
    loom_policy::store().subscribe(move |_| {
        set.notify_one();
        poll.notify_one();
    });
    let weak = Arc::downgrade(core);
    core.runtime.spawn(async move {
        let mut kept = None;
        loop {
            news.notified().await;
            let Some(core) = weak.upgrade() else { return };
            core.publish("quota-changed", loom_contract::Access::Device(loom_contract::Scope::View), Value::Null);
            let last = kept.take();
            kept = tokio::task::spawn_blocking(move || write(&core, last)).await.ok().flatten();
        }
    });
}

/// Writes what there is to say unless `last` said it, and answers what the file says now.
fn write(core: &Core, last: Option<Value>) -> Option<Value> {
    let reports = core.quota.last(core.agents.metered());
    let names = core.agents.providers();
    let name = |key: &str| names.iter().find(|p| p.key == key).map_or(key.to_owned(), |p| p.name.clone());
    let now = said(&reports, name, loom_policy::store().current().usage.show_used);
    if now.is_none() || now == last {
        return last;
    }
    match core.data().access(Record::Usage, |path| local_files::write_app_json(path, &now)) {
        Ok(()) => now,
        Err(why) => {
            eprintln!("[quota] usage.json was not written: {why}");
            last
        }
    }
}

/// What the file says: none before any account was read, which leaves the last run's.
fn said(reports: &[Report], name: impl Fn(&str) -> String, show_used: bool) -> Option<Value> {
    reports.iter().any(|r| r.fetched_at.is_some()).then(|| json!({
        "show_used": show_used,
        "accounts": reports.iter().map(|report| {
            let mut account = json!(report);
            account["name"] = match Account::from_key(&report.account) {
                Some(Account { agent, n: 0 }) => name(agent),
                Some(Account { agent, n }) => format!("{}:{n}", name(agent)),
                None => report.account.clone(),
            }.into();
            account
        }).collect::<Vec<_>>(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use loom_quota::Window;

    #[test]
    fn says_each_account_by_its_name_once_one_was_read() {
        let report = |account: &str, fetched_at| Report {
            account: account.into(), manual: false, fetched_at, error: None,
            windows: vec![Window { label: "five_hour".into(), scope: None, used_pct: 40.0, resets_at: Some(9), summary: true }],
        };
        let name = |key: &str| if key == "claude" { "Claude".to_owned() } else { key.to_owned() };
        assert_eq!(said(&[report("claude", None)], name, true), None);
        let all = said(&[report("claude", Some(5)), report("claude:1", None)], name, false).unwrap();
        assert_eq!(all, json!({ "show_used": false, "accounts": [
            { "name": "Claude", "account": "claude", "manual": false, "fetched_at": 5, "error": null,
              "windows": [{ "label": "five_hour", "scope": null, "used_pct": 40.0, "resets_at": 9, "summary": true }] },
            { "name": "Claude:1", "account": "claude:1", "manual": false, "fetched_at": null, "error": null,
              "windows": [{ "label": "five_hour", "scope": null, "used_pct": 40.0, "resets_at": 9, "summary": true }] },
        ] }));
    }

    #[test]
    fn a_plugin_reaches_the_file_from_its_folder() {
        let dir = tempfile::tempdir().unwrap();
        let data = loom_storage_io::AppData(dir.path().to_path_buf());
        let folder = data.plugins().join("bar");
        std::fs::create_dir_all(&folder).unwrap();
        data.access(Record::Usage, |path| std::fs::write(path, "{}")).unwrap();
        // As the plugin guide has it.
        assert!(include_str!("../../../modules/skill_bake/system_context/default_preset.ko/skills/plugin-authoring.toml").contains("`../../usage.json`"));
        std::fs::write(folder.join("plugin.toml"), "[[data]]\nfile = \"../../usage.json\"\n").unwrap();
        let copies = crate::plugins::shelf(&data).copies("bar", &loom_plugins::At::default());
        assert_eq!(std::fs::read_to_string(&copies[0].path).unwrap(), "{}");
    }
}
