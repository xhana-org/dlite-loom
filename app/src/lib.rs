#[tauri::command]
fn templates() -> skill_bake::Templates {
    skill_bake::templates()
}

#[tauri::command]
async fn bake(project: skill_bake::Project, id: String) -> skill_bake::Output {
    skill_bake::bake(&project, &id)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![templates, bake])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
