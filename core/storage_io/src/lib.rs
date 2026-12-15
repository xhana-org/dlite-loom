use std::path::{Path, PathBuf};

pub enum Record {
    ModelUsage,
    Layouts,
    Presets,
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
            Record::Presets => "presets.json",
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
}

pub fn default_report_directory() -> PathBuf {
    std::env::var_os("TEMP").map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(std::env::temp_dir)
        .join("xhana.dliteloom")
}
