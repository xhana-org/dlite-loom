#[tauri::command]
fn templates() -> skill_bake::Templates {
    skill_bake::templates()
}

#[tauri::command]
async fn bake(project: skill_bake::Project, id: String) -> skill_bake::Output {
    skill_bake::bake(&project, &id)
}

#[tauri::command]
async fn open_project(
    files: tauri::State<'_, loom_file::Files>,
) -> Result<Option<loom_file::Selection<skill_bake::Document>>, &'static str> {
    files.open(skill_bake::VERSION, skill_bake::Document::validate)
}

#[tauri::command]
async fn save_project(
    files: tauri::State<'_, loom_file::Files>,
    token: Option<String>,
    data: skill_bake::Document,
) -> Result<Option<loom_file::Selection<()>>, &'static str> {
    files.save(
        token,
        data,
        skill_bake::VERSION,
        skill_bake::Document::validate,
    )
}

#[tauri::command]
async fn plan_export(data: skill_bake::Document) -> skill_bake::ExportPlan {
    skill_bake::plan_export(&data)
}

#[tauri::command]
async fn export_bundle(
    data: skill_bake::Document,
) -> Result<Option<std::path::PathBuf>, &'static str> {
    skill_bake::export_bundle(&data, loom_file::write_bundle)
}

#[tauri::command]
async fn inspect_files(
    paths: Vec<std::path::PathBuf>,
    registered: Vec<(String, std::path::PathBuf)>,
) -> Vec<skill_bake::External> {
    skill_bake::inspect_files(paths, registered, loom_file::NativeFiles)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(loom_file::Files::default())
        .invoke_handler(tauri::generate_handler![
            inspect_files,
            templates,
            bake,
            open_project,
            save_project,
            plan_export,
            export_bundle
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
