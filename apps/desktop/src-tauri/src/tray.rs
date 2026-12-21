// Rigora in the macOS menu bar (plan 0066, decision 0097). The main window sends what runs (`tray_state`); this
// sets the item's icon and title and passes the snapshot on to the panel, a small window of its own that is made
// hidden at startup so a click shows it at once. macOS only, as the menu bar (decision 0063); elsewhere the
// commands do nothing.
use tauri::AppHandle;

#[tauri::command]
pub fn tray_state(app: AppHandle, title: String, look: String, animate: bool, snapshot: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return mac::update(&app, &title, &look, animate, snapshot).map_err(|e| e.to_string());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, title, look, animate, snapshot);
        Ok(())
    }
}

// The panel asks for the last snapshot when it starts; after that it gets each one as a `tray` event.
#[tauri::command]
pub fn tray_snapshot(app: AppHandle) -> String {
    #[cfg(target_os = "macos")]
    return mac::snapshot(&app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        String::new()
    }
}

#[tauri::command]
pub fn tray_hide(app: AppHandle) {
    #[cfg(target_os = "macos")]
    mac::hide(&app);
    let _ = app;
}

// Open Rigora, and with `menu` also run that menu action there (Claude tasks opens Issues).
#[tauri::command]
pub fn tray_open(app: AppHandle, menu: Option<String>) {
    #[cfg(target_os = "macos")]
    mac::open(&app, menu);
    let _ = app;
}

// The panel is as tall as its content.
#[tauri::command]
pub fn tray_size(app: AppHandle, height: f64) {
    #[cfg(target_os = "macos")]
    mac::size(&app, height);
    let _ = (app, height);
}

#[cfg(target_os = "macos")]
pub mod mac {
    use std::f64::consts::TAU;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use tauri::image::Image;
    use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
    use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Rect, WebviewUrl, WebviewWindowBuilder, WindowEvent};

    const PANEL: &str = "tray";
    const WIDTH: f64 = 360.0;
    const PX: u32 = 36; // 18 pt at 2x
    const FRAMES: usize = 8;
    const TICK: Duration = Duration::from_millis(120);
    // The "Claude is working" ring of the tokens: blue, purple, pink, orange.
    const RING: [[f64; 3]; 5] = [[51., 146., 255.], [168., 85., 247.], [236., 72., 153.], [251., 146., 60.], [51., 146., 255.]];

    pub struct Tray {
        icon: TrayIcon,
        frames: Vec<Image<'static>>,
        snapshot: Mutex<String>,
        hidden_at: Mutex<Option<Instant>>,
        spinning: AtomicBool,
        generation: AtomicU64, // a new spin ends the thread of the one before
    }

    pub fn install(app: &AppHandle) -> tauri::Result<()> {
        let panel = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::default())
            .title("Rigora activity")
            .inner_size(WIDTH, 120.0)
            .decorations(false)
            .transparent(true)
            .shadow(true)
            .resizable(false)
            .visible(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .build()?;
        let handle = app.clone();
        panel.on_window_event(move |e| {
            if let WindowEvent::Focused(false) = e {
                hide(&handle);
            }
        });
        let icon = TrayIconBuilder::with_id("rigora")
            .icon_templated(ring(None))
            .tooltip("Rigora")
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click { rect, button: MouseButton::Left, button_state: MouseButtonState::Down, .. } = event {
                    toggle(tray.app_handle(), rect);
                }
            })
            .build(app)?;
        app.manage(Tray {
            icon,
            frames: (0..FRAMES).map(|f| ring(Some(f))).collect(),
            snapshot: Mutex::new(String::new()),
            hidden_at: Mutex::new(None),
            spinning: AtomicBool::new(false),
            generation: AtomicU64::new(0),
        });
        Ok(())
    }

    pub fn update(app: &AppHandle, title: &str, look: &str, animate: bool, snapshot: String) -> tauri::Result<()> {
        let t = app.state::<Tray>();
        t.icon.set_title((!title.is_empty()).then_some(title))?;
        if look == "busy" && animate {
            spin(app);
        } else {
            stop(&t);
            match look {
                "busy" => t.icon.set_icon(Some(t.frames[0].clone()))?,
                "attention" => t.icon.set_icon(Some(dot([251., 146., 60.])))?,
                "done" => t.icon.set_icon(Some(dot([34., 197., 94.])))?,
                _ => t.icon.set_icon_templated(Some(ring(None)))?, // black, so macOS draws it white on a dark bar
            }
        }
        *t.snapshot.lock().unwrap() = snapshot.clone();
        app.emit_to(PANEL, "tray", snapshot)
    }

    pub fn snapshot(app: &AppHandle) -> String {
        app.state::<Tray>().snapshot.lock().unwrap().clone()
    }

    fn toggle(app: &AppHandle, rect: Rect) {
        let Some(panel) = app.get_webview_window(PANEL) else { return };
        if panel.is_visible().unwrap_or(false) {
            return hide(app);
        }
        // A click on the item while the panel is open first takes its focus, which hides it; don't open it again.
        if app.state::<Tray>().hidden_at.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(300)) {
            return;
        }
        let scale = panel.scale_factor().unwrap_or(2.0);
        let (at, item) = (rect.position.to_physical::<f64>(scale), rect.size.to_physical::<f64>(scale));
        let width = WIDTH * scale;
        let mut x = at.x;
        // Under the item, but not past the right edge of its screen.
        if let Ok(Some(m)) = panel.monitor_from_point(at.x, at.y) {
            x = x.min(m.position().x as f64 + m.size().width as f64 - width - 8.0 * scale);
        }
        let _ = panel.set_position(PhysicalPosition::new(x, at.y + item.height + 4.0 * scale));
        let _ = panel.show();
        let _ = panel.set_focus();
    }

    pub fn hide(app: &AppHandle) {
        if let Some(panel) = app.get_webview_window(PANEL) {
            if panel.is_visible().unwrap_or(false) {
                let _ = panel.hide();
                *app.state::<Tray>().hidden_at.lock().unwrap() = Some(Instant::now());
            }
        }
    }

    pub fn open(app: &AppHandle, menu: Option<String>) {
        hide(app);
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
        }
        if let Some(id) = menu {
            let _ = app.emit_to("main", "menu", id);
        }
    }

    pub fn size(app: &AppHandle, height: f64) {
        if let Some(panel) = app.get_webview_window(PANEL) {
            let _ = panel.set_size(LogicalSize::new(WIDTH, height.clamp(80.0, 640.0)));
        }
    }

    // Turns the ring by swapping frames; stops when the look changes or Reduce Motion is on.
    fn spin(app: &AppHandle) {
        let t = app.state::<Tray>();
        if t.spinning.swap(true, SeqCst) {
            return;
        }
        let generation = t.generation.fetch_add(1, SeqCst) + 1;
        let app = app.clone();
        std::thread::spawn(move || {
            let t = app.state::<Tray>();
            for f in (0..FRAMES).cycle() {
                if t.generation.load(SeqCst) != generation {
                    break;
                }
                let _ = t.icon.set_icon(Some(t.frames[f].clone()));
                std::thread::sleep(TICK);
            }
        });
    }

    fn stop(t: &Tray) {
        if t.spinning.swap(false, SeqCst) {
            t.generation.fetch_add(1, SeqCst);
        }
    }

    // A ring, drawn here so there are no icon files to keep in step: `None` is the black template (idle), a frame
    // number the coloured ring turned by that many eighths.
    fn ring(frame: Option<usize>) -> Image<'static> {
        paint(|dx, dy, d, n| {
            let alpha = ((n * 0.40 - d).min(d - n * 0.27) + 0.5).clamp(0.0, 1.0);
            let Some(f) = frame else { return ([0., 0., 0.], alpha) };
            let t = (dy.atan2(dx) / TAU + 0.25 - f as f64 / FRAMES as f64).rem_euclid(1.0) * 4.0;
            let (i, k) = (t.floor() as usize, t.fract());
            let c = |j: usize| RING[i][j] + (RING[i + 1][j] - RING[i][j]) * k;
            ([c(0), c(1), c(2)], alpha)
        })
    }

    fn dot(rgb: [f64; 3]) -> Image<'static> {
        paint(|_, _, d, n| (rgb, (n * 0.24 - d + 0.5).clamp(0.0, 1.0)))
    }

    // f(dx, dy, distance from centre, size) -> (rgb, alpha), with a half-pixel soft edge.
    fn paint(f: impl Fn(f64, f64, f64, f64) -> ([f64; 3], f64)) -> Image<'static> {
        let n = PX as f64;
        let mut px = vec![0u8; (PX * PX * 4) as usize];
        for y in 0..PX {
            for x in 0..PX {
                let (dx, dy) = (x as f64 + 0.5 - n / 2.0, y as f64 + 0.5 - n / 2.0);
                let (rgb, a) = f(dx, dy, (dx * dx + dy * dy).sqrt(), n);
                let i = ((y * PX + x) * 4) as usize;
                px[i..i + 4].copy_from_slice(&[rgb[0] as u8, rgb[1] as u8, rgb[2] as u8, (a * 255.0) as u8]);
            }
        }
        Image::new_owned(px, PX, PX)
    }
}
