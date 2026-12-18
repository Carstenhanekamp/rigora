// No console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod editor;
mod menu;
mod secret;
mod tray;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|_app| {
            #[cfg(target_os = "macos")]
            {
                menu::mac::install(_app.handle())?;
                tray::mac::install(_app.handle())?;
            }
            Ok(())
        })
        // macOS keeps an app running when its window closes: the window hides, so the menu bar item stays fed.
        .on_window_event(|_window, _event| {
            #[cfg(target_os = "macos")]
            if let ("main", tauri::WindowEvent::CloseRequested { api, .. }) = (_window.label(), _event) {
                api.prevent_close();
                let _ = _window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![editor::open_in_editor, editor::open_url, editor::open_claude, menu::menu_state, secret::secret_get, secret::secret_set, secret::secret_delete, tray::tray_state, tray::tray_snapshot, tray::tray_hide, tray::tray_open, tray::tray_size])
        .build(tauri::generate_context!())
        .expect("error while running Rigora")
        .run(|_app, _event| {
            // A click on the Dock icon shows the hidden window again.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                tray::mac::open(_app, None);
            }
        });
}
