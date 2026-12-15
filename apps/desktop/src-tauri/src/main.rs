// No console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod editor;
mod menu;
mod secret;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            menu::mac::install(_app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![editor::open_in_editor, editor::open_url, editor::open_claude, menu::menu_state, secret::secret_get, secret::secret_set, secret::secret_delete])
        .run(tauri::generate_context!())
        .expect("error while running Rigora");
}
