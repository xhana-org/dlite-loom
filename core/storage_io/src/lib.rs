use std::path::{Path, PathBuf};

pub enum Record {
    ModelUsage,
    Layouts,
    Window,
    TerminalPatterns,
    QuotaView,
    AgentChoices,
    GitView,
    Workspaces,
    Settings,
    Remote,
    Push,
}

pub struct AppData(pub PathBuf);

impl AppData {
    pub fn access<T>(&self, record: Record, operation: impl FnOnce(&Path) -> T) -> T {
        let name = match record {
            Record::TerminalPatterns => "terminal-patterns.json",
            Record::Layouts => "layouts.json",
            Record::ModelUsage => "model-usage.json",
            Record::Window => "window.json",
            Record::QuotaView => "quota-view.json",
            Record::AgentChoices => "agent-choices.json",
            Record::GitView => "git-view.json",
            Record::Workspaces => "workspaces.json",
            Record::Settings => "settings.json",
            Record::Remote => "remote.json",
            Record::Push => "push.json",
        };
        operation(&self.0.join(name))
    }

    fn safe_name(key: &str) -> String {
        let cleaned: String = key
            .trim()
            .chars()
            .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
            .collect();
        if cleaned.is_empty() { "default".to_owned() } else { cleaned }
    }

    pub fn preset_source(&self, key: &str) -> PathBuf {
        self.0.join("sources").join("presets").join(format!("{}.json", Self::safe_name(key)))
    }

    pub fn preset_published(&self, key: &str) -> PathBuf {
        self.0.join("published").join(Self::safe_name(key))
    }

    pub fn published_entry(&self, key: &str) -> PathBuf {
        self.preset_published(key).join("SKILLs.yaml")
    }
}

pub fn default_report_directory() -> PathBuf {
    std::env::var_os("TEMP").map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(std::env::temp_dir)
        .join("xhana.dliteloom")
}
