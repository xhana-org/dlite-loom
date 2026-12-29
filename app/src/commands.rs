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
            import_node,
            export_node,
            import_documents,
            terminal_drop_text,
            workspace_pick_folder,
            update::update_check,
            update::update_download,
            update::update_install,
            browser::web_sync,
            browser::web_step,
            webview_cache::clear_web_cache,
            known_desktops::desktop_list,
            known_desktops::desktop_add,
            known_desktops::desktop_spend,
            known_desktops::desktop_set_runtime,
            known_desktops::desktop_link_key,
            known_desktops::desktop_public_key,
            known_desktops::desktop_approved,
            known_desktops::desktop_sign,
            known_desktops::desktop_unpaired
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
