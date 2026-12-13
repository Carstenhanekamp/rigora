// No console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod editor;
mod secrets;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![editor::open_in_editor, editor::open_url, secrets::secret_get, secrets::secret_set, secrets::secret_delete])
        .run(tauri::generate_context!())
        .expect("error while running Rigora");
}
