// The app's IPC commands, listed once: `lib.rs` hands them to the handler and allows each to the
// window's page, `build.rs` declares them to Tauri's ACL. A command missing here is refused.

macro_rules! app_commands {
    ($($then:tt)*) => {
        $($then)*![
            local_session,
            quit_app,
            quit_cancelled,
            import_project,
            export_project,
            import_documents,
            terminal_drop_text,
            workspace_pick_folder,
            update::update_check,
            update::update_download,
            update::update_install,
            browser::web_sync,
            browser::web_step
        ]
    };
}

/// The commands' names as the ACL knows them: the function's own name, without its module.
macro_rules! command_names {
    ($($($part:ident)::+),* $(,)?) => {
        [$(command_names!(@last $($part)::+)),*]
    };
    (@last $last:ident) => { stringify!($last) };
    (@last $first:ident :: $($rest:ident)::+) => { command_names!(@last $($rest)::+) };
}
