// Native menu bar on macOS (plan 0040, board MacMenubalk, decision 0063). macOS draws the bar; Rigora only
// supplies the menus and their shortcuts. A click on one of our own items sends one `menu` event with the
// item's id, and App.tsx (menu.ts) runs the same action as the shortcut or button. Windows and Linux keep
// the window without a menu bar, with the shortcuts in JS.
use tauri::AppHandle;

// The frontend calls this when the open project or the recent list changes.
#[tauri::command]
pub fn menu_state(app: AppHandle, project: bool, recent: Vec<(String, String)>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return mac::update(&app, project, &recent).map_err(|e| e.to_string());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, project, recent);
        Ok(())
    }
}

#[cfg(target_os = "macos")]
pub mod mac {
    use tauri::menu::{MenuBuilder, MenuItem, MenuItemBuilder, Submenu, SubmenuBuilder};
    use tauri::{AppHandle, Emitter, Manager, Wry};

    // Greyed out while no project is open.
    const NEEDS_PROJECT: &[&str] = &["feature", "editor", "screen:overview", "screen:issues", "screen:git", "screen:findability", "claude", "reindex", "scan", "deploy"];

    struct Handles {
        project: Vec<MenuItem<Wry>>,
        recent: Submenu<Wry>,
    }

    pub fn install(app: &AppHandle) -> tauri::Result<()> {
        let mut project = Vec::new();
        let mut item = |id: &str, text: &str, key: &str| -> tauri::Result<MenuItem<Wry>> {
            let needs = NEEDS_PROJECT.contains(&id);
            let mut b = MenuItemBuilder::with_id(id, text).enabled(!needs);
            if !key.is_empty() {
                b = b.accelerator(key);
            }
            let it = b.build(app)?;
            if needs {
                project.push(it.clone());
            }
            Ok(it)
        };
        let recent = SubmenuBuilder::new(app, "Recente projecten").enabled(false).build()?;
        let theme = SubmenuBuilder::new(app, "Thema")
            .item(&item("theme:light", "Licht", "")?)
            .item(&item("theme:dark", "Donker", "")?)
            .item(&item("theme:system", "Systeem", "")?)
            .build()?;
        let menu = MenuBuilder::new(app)
            .item(
                &SubmenuBuilder::new(app, "Rigora")
                    .about_with_text("Over Rigora", None)
                    .separator()
                    .item(&item("settings", "Instellingen…", "Cmd+,")?)
                    .separator()
                    .services_with_text("Diensten")
                    .separator()
                    .hide_with_text("Verberg Rigora")
                    .hide_others_with_text("Verberg andere")
                    .show_all_with_text("Toon alles")
                    .separator()
                    .quit_with_text("Stop Rigora")
                    .build()?,
            )
            .item(
                &SubmenuBuilder::new(app, "Archief")
                    .item(&item("feature", "Nieuwe feature", "Cmd+N")?)
                    .separator()
                    .item(&item("open", "Project openen…", "Cmd+O")?)
                    .item(&recent)
                    .separator()
                    .item(&item("editor", "Openen in editor", "Cmd+E")?)
                    .separator()
                    .close_window_with_text("Sluit venster")
                    .build()?,
            )
            // Needed on macOS: without these the webview gets no copy and paste.
            .item(
                &SubmenuBuilder::new(app, "Wijzig")
                    .undo_with_text("Herstel")
                    .redo_with_text("Opnieuw")
                    .separator()
                    .cut_with_text("Knip")
                    .copy_with_text("Kopieer")
                    .paste_with_text("Plak")
                    .select_all_with_text("Selecteer alles")
                    .build()?,
            )
            .item(
                &SubmenuBuilder::new(app, "Weergave")
                    .item(&item("screen:overview", "Overzicht", "Cmd+1")?)
                    .item(&item("screen:issues", "Issues", "Cmd+2")?)
                    .item(&item("screen:git", "Git en omgevingen", "Cmd+3")?)
                    .item(&item("screen:findability", "Vindbaarheid", "Cmd+4")?)
                    .separator()
                    .item(&theme)
                    .separator()
                    .fullscreen_with_text("Volledig scherm")
                    .build()?,
            )
            .item(
                &SubmenuBuilder::new(app, "Project")
                    .item(&item("project", "Project wisselen", "Cmd+P")?)
                    .item(&item("search", "Zoeken", "Cmd+K")?)
                    .separator()
                    .item(&item("claude", "Naar Claude", "Shift+Cmd+C")?)
                    .item(&item("reindex", "Opnieuw indexeren", "Shift+Cmd+I")?)
                    .item(&item("scan", "Beveiligingsscan starten", "")?)
                    .item(&item("deploy", "Uitrollen naar staging…", "")?)
                    .build()?,
            )
            .item(
                &SubmenuBuilder::new(app, "Venster")
                    .minimize_with_text("Minimaliseer")
                    .maximize_with_text("Zoom")
                    .separator()
                    .bring_all_to_front_with_text("Breng alles naar voren")
                    .build()?,
            )
            .item(
                &SubmenuBuilder::new(app, "Help")
                    .item(&item("docs", "Documentatie", "")?)
                    .item(&item("shortcuts", "Sneltoetsen", "Cmd+/")?)
                    .separator()
                    .item(&item("report", "Probleem melden…", "")?)
                    .build()?,
            )
            .build()?;
        app.set_menu(menu)?;
        app.manage(Handles { project, recent });
        // Predefined items (copy, hide, quit…) are handled by macOS; any other id is ignored by the frontend.
        app.on_menu_event(|app, event| {
            let _ = app.emit("menu", event.id().0.as_str());
        });
        Ok(())
    }

    pub fn update(app: &AppHandle, project: bool, recent: &[(String, String)]) -> tauri::Result<()> {
        let h = app.state::<Handles>();
        for item in &h.project {
            item.set_enabled(project)?;
        }
        while h.recent.remove_at(0)?.is_some() {}
        for (path, name) in recent {
            h.recent.append(&MenuItem::with_id(app, format!("recent:{path}"), name, true, None::<&str>)?)?;
        }
        h.recent.set_enabled(!recent.is_empty())
    }
}
