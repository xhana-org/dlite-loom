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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(loom_file::Files::default())
        .invoke_handler(tauri::generate_handler![
            templates,
            bake,
            open_project,
            save_project
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
