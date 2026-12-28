//! The window's way to the desktops this one reaches (`loom_known_desktops`): only it gets their keys,
//! over IPC. The key store may wait for the user, so nothing here runs on the main thread.

use crate::Host;
use loom_known_desktops::{Desktop, KnownDesktops};
use tauri::State;

type Answer<T> = Result<T, &'static str>;

async fn ask<T: Send + 'static>(host: State<'_, Host>, ask: impl FnOnce(&KnownDesktops) -> Answer<T> + Send + 'static) -> Answer<T> {
    let desktops = host.running.known_desktops();
    tauri::async_runtime::spawn_blocking(move || ask(&desktops)).await.map_err(|_| "KEY_STORE")?
}

#[tauri::command]
pub async fn desktop_list(host: State<'_, Host>) -> Answer<Vec<Desktop>> {
    ask(host, |d| Ok(d.list())).await
}

#[tauri::command]
pub async fn desktop_add(host: State<'_, Host>, id: String, relays: Vec<String>, ticket: Option<String>) -> Answer<()> {
    ask(host, |d| d.add(id, relays, ticket)).await
}

#[tauri::command]
pub async fn desktop_spend(host: State<'_, Host>, id: String, ticket: String) -> Answer<()> {
    ask(host, move |d| d.spend(&id, &ticket)).await
}

#[tauri::command]
pub async fn desktop_set_runtime(host: State<'_, Host>, id: String, runtime: String) -> Answer<()> {
    ask(host, move |d| d.set_runtime(&id, runtime)).await
}

#[tauri::command]
pub async fn desktop_link_key(host: State<'_, Host>, id: String) -> Answer<String> {
    ask(host, move |d| d.link_key(&id)).await
}

#[tauri::command]
pub async fn desktop_public_key(host: State<'_, Host>, id: String) -> Answer<String> {
    ask(host, move |d| d.public_key(&id)).await
}

#[tauri::command]
pub async fn desktop_approved(host: State<'_, Host>, id: String, device: String) -> Answer<()> {
    ask(host, move |d| d.approved(&id, device)).await
}

#[tauri::command]
pub async fn desktop_sign(host: State<'_, Host>, id: String, challenge: String) -> Answer<Option<String>> {
    ask(host, move |d| d.sign(&id, &challenge)).await
}

#[tauri::command]
pub async fn desktop_unpaired(host: State<'_, Host>, id: String) -> Answer<()> {
    ask(host, move |d| d.unpaired(&id)).await
}
