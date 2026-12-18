// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! DevHub desktop (Tauri v2): the dashboard in its own window, a tray icon, and the Node server
//! hosted in the background. Closing the window keeps DevHub running in the tray.

mod paths;
mod server;
mod settings;

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::ipc::CapabilityBuilder;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::NewWindowResponse;
use tauri::window::Color;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, RunEvent, Theme, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as _};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

use server::Server;
use settings::DesktopSettings;

const MAIN: &str = "main";
const TRAY: &str = "main";

/// Runs on every page in the window (local status page and the dashboard): F11 toggles full screen,
/// the window title follows the page title, and `window.devhubDesktop` lets the dashboard show its own button.
const INIT_SCRIPT: &str = r#"
(() => {
  if (window.top !== window || window.devhubDesktop) return;
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args || {});
  window.devhubDesktop = {
    toggleFullscreen: () => invoke("toggle_fullscreen"),
    isFullscreen: () => invoke("is_fullscreen"),
  };
  addEventListener("keydown", (e) => {
    if (e.key === "F11" && !e.repeat) { e.preventDefault(); invoke("toggle_fullscreen").catch(() => {}); }
  }, true);
  const syncTitle = () => invoke("set_title", { title: document.title || "DevHub" }).catch(() => {});
  addEventListener("DOMContentLoaded", () => {
    syncTitle();
    const t = document.querySelector("title");
    if (t) new MutationObserver(syncTitle).observe(t, { childList: true, characterData: true, subtree: true });
  });
})();
"#;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusInfo {
    title: String,
    detail: String,
    is_error: bool,
}

struct TrayItems {
    status: MenuItem<Wry>,
    fullscreen: CheckMenuItem<Wry>,
    start_with_windows: CheckMenuItem<Wry>,
    close_to_tray: CheckMenuItem<Wry>,
    notifications: CheckMenuItem<Wry>,
    quit: MenuItem<Wry>,
}

struct Shell {
    server: Server,
    settings: Mutex<DesktopSettings>,
    status: Mutex<StatusInfo>,
    app_url: Mutex<Option<Url>>,
    tray: Mutex<Option<TrayItems>>,
    last_status: Mutex<HashMap<String, String>>,
    capability_ports: Mutex<HashSet<u16>>,
    ready: AtomicBool,
    starting: AtomicBool,
    quitting: AtomicBool,
}

fn shell(app: &AppHandle) -> &Shell {
    app.state::<Shell>().inner()
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN)
}

// ---------------------------------------------------------------- commands (called from the pages)

#[tauri::command]
fn status_get(app: AppHandle) -> StatusInfo {
    shell(&app).status.lock().unwrap().clone()
}

#[tauri::command]
fn retry(app: AppHandle) {
    start_server(app);
}

#[tauri::command]
fn open_log(app: AppHandle) {
    let log = paths::get().log_file();
    if log.is_file() {
        let _ = app.opener().open_path(log.to_string_lossy(), None::<&str>);
    } else {
        notify(&app, "No server log yet.", true);
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    quit(&app);
}

#[tauri::command]
fn toggle_fullscreen(app: AppHandle) -> bool {
    let on = !main_window(&app).and_then(|w| w.is_fullscreen().ok()).unwrap_or(false);
    set_fullscreen(&app, on);
    on
}

#[tauri::command]
fn is_fullscreen(app: AppHandle) -> bool {
    main_window(&app).and_then(|w| w.is_fullscreen().ok()).unwrap_or(false)
}

#[tauri::command]
fn set_title(app: AppHandle, title: String) {
    if let Some(w) = main_window(&app) {
        let t = title.trim();
        let _ = w.set_title(if t.is_empty() || t.starts_with("data:") { "DevHub" } else { t });
    }
}

// ---------------------------------------------------------------- full screen

fn set_fullscreen(app: &AppHandle, on: bool) {
    let Some(win) = main_window(app) else { return };
    if on {
        save_bounds(app); // remember the normal size before it's replaced by the screen size
    }
    let _ = win.set_fullscreen(on);
    {
        let mut s = shell(app).settings.lock().unwrap();
        s.fullscreen = on;
        s.save();
    }
    if let Some(t) = shell(app).tray.lock().unwrap().as_ref() {
        let _ = t.fullscreen.set_checked(on);
    }
    let _ = win.eval(format!("window.dispatchEvent(new CustomEvent('devhub-fullscreen', {{ detail: {on} }}))"));
}

// ---------------------------------------------------------------- window

fn build_window(app: &AppHandle, start_minimized: bool) -> tauri::Result<WebviewWindow> {
    let nav_app = app.clone();
    let popup_app = app.clone();
    let win = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()))
        .title("DevHub")
        .inner_size(1360.0, 860.0)
        .min_inner_size(760.0, 520.0)
        .visible(false)
        .initialization_script(INIT_SCRIPT)
        // leaving the dashboard origin → default browser
        .on_navigation(move |url| {
            if is_inside_app(&nav_app, url) {
                return true;
            }
            let _ = nav_app.opener().open_url(url.as_str(), None::<&str>);
            false
        })
        // target=_blank links (monitored app, Swagger…) → default browser
        .on_new_window(move |url, _features| {
            let _ = popup_app.opener().open_url(url.as_str(), None::<&str>);
            NewWindowResponse::Deny
        })
        .build()?;

    *shell(app).app_url.lock().unwrap() = win.url().ok();
    let dark = matches!(win.theme(), Ok(Theme::Dark));
    let _ = win.set_background_color(Some(if dark { Color(14, 16, 24, 255) } else { Color(245, 246, 250, 255) }));

    restore_bounds(app, &win);
    if !start_minimized {
        let _ = win.show();
        let _ = win.set_focus();
    }
    Ok(win)
}

fn is_inside_app(app: &AppHandle, url: &Url) -> bool {
    match url.scheme() {
        "about" | "data" | "blob" | "tauri" => true,
        "http" | "https" => {
            let host = url.host_str().unwrap_or("");
            if host == "tauri.localhost" {
                return true;
            }
            (host == "localhost" || host == "127.0.0.1") && url.port_or_known_default() == Some(shell(app).server.port())
        }
        _ => false,
    }
}

fn restore_bounds(app: &AppHandle, win: &WebviewWindow) {
    let s = shell(app).settings.lock().unwrap().clone();
    let monitors = win.available_monitors().unwrap_or_default();
    let on_screen = s.x >= 0
        && monitors.iter().any(|m| {
            let (p, z) = (m.position(), m.size());
            s.x < p.x + z.width as i32 && s.x + 200 > p.x && s.y < p.y + z.height as i32 && s.y + 100 > p.y
        });
    if s.width >= 400 && s.height >= 300 {
        let _ = win.set_size(PhysicalSize::new(s.width, s.height));
    }
    if on_screen {
        let _ = win.set_position(PhysicalPosition::new(s.x, s.y));
    } else {
        let _ = win.center();
    }
    if s.maximized {
        let _ = win.maximize();
    }
    if s.fullscreen {
        let _ = win.set_fullscreen(true);
    }
}

fn save_bounds(app: &AppHandle) {
    let Some(win) = main_window(app) else { return };
    let mut s = shell(app).settings.lock().unwrap();
    let fullscreen = win.is_fullscreen().unwrap_or(false);
    let maximized = win.is_maximized().unwrap_or(false);
    let minimized = win.is_minimized().unwrap_or(false);
    if !fullscreen {
        s.maximized = maximized;
    }
    if !fullscreen && !maximized && !minimized {
        if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
            if size.width > 0 && size.height > 0 {
                (s.x, s.y, s.width, s.height) = (pos.x, pos.y, size.width, size.height);
            }
        }
    }
    s.save();
}

fn show_window(app: &AppHandle, hash: &str) {
    let Some(win) = main_window(app) else { return };
    let _ = win.show();
    let _ = win.unminimize();
    let _ = win.set_focus();
    if !hash.is_empty() && shell(app).ready.load(Ordering::Relaxed) {
        navigate_dashboard(app, hash);
    }
}

/// Dashboard, optionally at a view (`#/workspace`); switches views without a reload when it's already open.
fn navigate_dashboard(app: &AppHandle, hash: &str) {
    let Some(win) = main_window(app) else { return };
    let base = shell(app).server.base_url();
    let on_dashboard = win.url().map(|u| u.as_str().starts_with(&base)).unwrap_or(false);
    if on_dashboard {
        if !hash.is_empty() {
            let h = serde_json::to_string(hash.trim_start_matches('#')).unwrap_or_default();
            let _ = win.eval(format!("location.hash = {h}"));
        }
        return;
    }
    if let Ok(url) = Url::parse(&format!("{base}{hash}")) {
        let _ = win.navigate(url);
    }
}

/// Local loading / error page.
fn set_status(app: &AppHandle, title: &str, detail: &str, is_error: bool) {
    let info = StatusInfo { title: title.into(), detail: detail.into(), is_error };
    *shell(app).status.lock().unwrap() = info.clone();
    let Some(win) = main_window(app) else { return };
    let app_url = shell(app).app_url.lock().unwrap().clone();
    let current = win.url().ok();
    let on_status_page = matches!((&current, &app_url), (Some(c), Some(a)) if c.host_str() == a.host_str() && c.scheme() == a.scheme());
    if on_status_page {
        let json = serde_json::to_string(&info).unwrap_or_default();
        let _ = win.eval(format!("window.setStatus && window.setStatus({json})"));
    } else if let Some(url) = app_url {
        let _ = win.navigate(url); // the page asks for the status when it loads
    }
}

// ---------------------------------------------------------------- server lifecycle

fn start_server(app: AppHandle) {
    thread::spawn(move || {
        let sh = shell(&app);
        if sh.starting.swap(true, Ordering::SeqCst) {
            return;
        }
        sh.ready.store(false, Ordering::SeqCst);
        set_tray_status(&app, "Starting…");
        set_status(&app, "Starting DevHub…", "Bringing up the local server.", false);
        let result = sh.server.start(|msg| set_status(&app, "Starting DevHub…", msg, false));
        match result {
            Ok(()) => {
                allow_dashboard_ipc(&app, sh.server.port());
                sh.ready.store(true, Ordering::SeqCst);
                navigate_dashboard(&app, "");
                update_quit_label(&app);
                poll(&app);
            }
            Err(e) => {
                set_tooltip(&app, "DevHub — couldn't start");
                set_tray_status(&app, "Server not running");
                set_status(&app, "DevHub couldn't start", &e, true);
                show_window(&app, "");
            }
        }
        sh.starting.store(false, Ordering::SeqCst);
    });
}

/// The dashboard is a remote origin to Tauri; let it call this app's commands (full screen, title).
fn allow_dashboard_ipc(app: &AppHandle, port: u16) {
    if !shell(app).capability_ports.lock().unwrap().insert(port) {
        return;
    }
    let cap = CapabilityBuilder::new(format!("dashboard-{port}"))
        .remote(format!("http://localhost:{port}/*"))
        .remote(format!("http://127.0.0.1:{port}/*"))
        .window(MAIN)
        .permission("allow-toggle-fullscreen")
        .permission("allow-is-fullscreen")
        .permission("allow-set-title");
    if let Err(e) = app.add_capability(cap) {
        eprintln!("couldn't allow dashboard IPC: {e}");
    }
}

/// Live status: tray tooltip + "2 of 5 running", notifications on ready / crash, server exit.
fn poll(app: &AppHandle) {
    let sh = shell(app);
    if !sh.ready.load(Ordering::Relaxed) || sh.quitting.load(Ordering::Relaxed) {
        return;
    }
    if sh.server.spawned() {
        if sh.server.exit_code().is_some() {
            sh.ready.store(false, Ordering::SeqCst);
            set_tooltip(app, "DevHub — server stopped");
            set_tray_status(app, "Server not running");
            set_status(app, "The DevHub server stopped", &sh.server.last_output(), true);
            show_window(app, "");
            return;
        }
    }
    let Some(state) = sh.server.get_state() else { return };
    let Some(projects) = state.get("projects").and_then(|p| p.as_array()) else { return };
    let (mut running, mut crashed) = (0, 0);
    let mut last = sh.last_status.lock().unwrap();
    for p in projects {
        let id = p.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        let name = p.get("name").and_then(|v| v.as_str()).unwrap_or(&id).to_string();
        let status = p.pointer("/runtime/status").and_then(|v| v.as_str()).unwrap_or("stopped").to_string();
        if status == "running" || status == "external" {
            running += 1;
        }
        if status == "crashed" {
            crashed += 1;
        }
        if let Some(prev) = last.get(&id) {
            if *prev != status {
                if status == "crashed" {
                    notify(app, &format!("{name} crashed. Open DevHub to see its console."), false);
                } else if status == "running" && prev == "starting" {
                    notify(app, &format!("{name} is ready."), false);
                }
            }
        }
        last.insert(id, status);
    }
    drop(last);
    let text = if projects.is_empty() {
        "no projects yet".to_string()
    } else {
        format!(
            "{running} of {} running{}",
            projects.len(),
            if crashed > 0 { format!(", {crashed} crashed") } else { String::new() }
        )
    };
    set_tooltip(app, &format!("DevHub — {text}"));
    let mut cap = text.clone();
    cap[..1].make_ascii_uppercase();
    set_tray_status(app, &format!("{cap} · port {}", sh.server.port()));
}

fn quit(app: &AppHandle) {
    let sh = shell(app);
    if sh.quitting.swap(true, Ordering::SeqCst) {
        return;
    }
    save_bounds(app);
    let app = app.clone();
    thread::spawn(move || {
        let sh = shell(&app);
        if sh.server.spawned() {
            set_tooltip(&app, "DevHub — stopping…");
            if let Some(w) = main_window(&app) {
                let _ = w.hide();
            }
            sh.server.stop();
        }
        app.exit(0);
    });
}

// ---------------------------------------------------------------- tray

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let settings = shell(app).settings.lock().unwrap().clone();
    let autostart = app.autolaunch().is_enabled().unwrap_or(false);

    let open = MenuItem::with_id(app, "open", "Open DevHub", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "status", "Starting…", false, None::<&str>)?;
    let overview = MenuItem::with_id(app, "overview", "Overview", true, None::<&str>)?;
    let workspace = MenuItem::with_id(app, "workspace", "Workspace — all projects", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?;
    let fullscreen = CheckMenuItem::with_id(app, "fullscreen", "Full screen", true, settings.fullscreen, Some("F11"))?;
    let start_all = MenuItem::with_id(app, "start-all", "Start all projects", true, None::<&str>)?;
    let stop_all = MenuItem::with_id(app, "stop-all", "Stop all projects", true, None::<&str>)?;
    let browser = MenuItem::with_id(app, "browser", "Open in browser", true, None::<&str>)?;
    let data = MenuItem::with_id(app, "data", "Open data folder", true, None::<&str>)?;
    let start_with_windows = CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, autostart, None::<&str>)?;
    let close_to_tray = CheckMenuItem::with_id(app, "close-to-tray", "Keep running when the window is closed", true, settings.close_to_tray, None::<&str>)?;
    let notifications = CheckMenuItem::with_id(app, "notifications", "Notify when a project starts or crashes", true, settings.notifications, None::<&str>)?;
    let options = Submenu::with_items(app, "Options", true, &[&start_with_windows, &close_to_tray, &notifications])?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit DevHub", true, None::<&str>)?;
    let sep = || PredefinedMenuItem::separator(app);

    let menu = Menu::with_items(
        app,
        &[
            &open, &status, &sep()?,
            &overview, &workspace, &settings_item, &fullscreen, &sep()?,
            &start_all, &stop_all, &sep()?,
            &browser, &data, &options, &sep()?,
            &quit_item,
        ],
    )?;

    *shell(app).tray.lock().unwrap() = Some(TrayItems {
        status,
        fullscreen,
        start_with_windows,
        close_to_tray,
        notifications,
        quit: quit_item,
    });

    let mut builder = TrayIconBuilder::with_id(TRAY)
        .tooltip("DevHub — starting…")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| on_tray_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_window(tray.app_handle(), "");
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

fn on_tray_menu(app: &AppHandle, id: &str) {
    let sh = shell(app);
    match id {
        "open" => show_window(app, ""),
        "overview" => show_window(app, "#/"),
        "workspace" => show_window(app, "#/workspace"),
        "settings" => show_window(app, "#/settings"),
        "fullscreen" => {
            show_window(app, "");
            toggle_fullscreen(app.clone());
        }
        "start-all" => run_api(app, "api/start-all", "Starting all projects…"),
        "stop-all" => run_api(app, "api/stop-all", "Stopped the projects DevHub started."),
        "browser" => {
            let _ = app.opener().open_url(sh.server.base_url(), None::<&str>);
        }
        "data" => {
            let dir = paths::get().effective_data_dir();
            let _ = app.opener().open_path(dir.to_string_lossy(), None::<&str>);
        }
        "autostart" => {
            let al = app.autolaunch();
            let want = !al.is_enabled().unwrap_or(false);
            let res = if want { al.enable() } else { al.disable() };
            if let Err(e) = res {
                notify(app, &format!("Couldn't change Start with Windows: {e}"), true);
            }
            if let Some(t) = sh.tray.lock().unwrap().as_ref() {
                let _ = t.start_with_windows.set_checked(al.is_enabled().unwrap_or(false));
            }
        }
        "close-to-tray" | "notifications" => {
            let tray = sh.tray.lock().unwrap();
            let Some(t) = tray.as_ref() else { return };
            let mut s = sh.settings.lock().unwrap();
            s.close_to_tray = t.close_to_tray.is_checked().unwrap_or(s.close_to_tray);
            s.notifications = t.notifications.is_checked().unwrap_or(s.notifications);
            s.save();
        }
        "quit" => quit(app),
        _ => {}
    }
}

fn run_api(app: &AppHandle, path: &'static str, ok: &'static str) {
    if !shell(app).ready.load(Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        match shell(&app).server.post(path) {
            Ok(()) => notify(&app, ok, true),
            Err(e) => notify(&app, &e, true),
        }
        poll(&app);
    });
}

fn update_quit_label(app: &AppHandle) {
    let sh = shell(app);
    let label = if sh.server.spawned() || !sh.ready.load(Ordering::Relaxed) {
        "Quit DevHub (stops the projects it started)"
    } else {
        "Quit DevHub (the server keeps running — started outside the app)"
    };
    if let Some(t) = sh.tray.lock().unwrap().as_ref() {
        let _ = t.quit.set_text(label);
    }
}

fn set_tray_status(app: &AppHandle, text: &str) {
    if let Some(t) = shell(app).tray.lock().unwrap().as_ref() {
        let _ = t.status.set_text(text);
    }
}

fn set_tooltip(app: &AppHandle, text: &str) {
    if let Some(tray) = app.tray_by_id(TRAY) {
        let t: String = text.chars().take(127).collect();
        let _ = tray.set_tooltip(Some(t));
    }
}

/// Windows notification. Skipped while the window is in front, unless `force`.
fn notify(app: &AppHandle, message: &str, force: bool) {
    if !force {
        if !shell(app).settings.lock().unwrap().notifications {
            return;
        }
        if let Some(w) = main_window(app) {
            if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
                return;
            }
        }
    }
    let _ = app.notification().builder().title("DevHub").body(message).show();
}

// ---------------------------------------------------------------- main

fn main() {
    let start_minimized = std::env::args().any(|a| a.eq_ignore_ascii_case("--minimized"));

    let app = tauri::Builder::default()
        // one DevHub per user: a second launch brings the first window forward
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_window(app, "")))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            status_get,
            retry,
            open_log,
            quit_app,
            toggle_fullscreen,
            is_fullscreen,
            set_title
        ])
        .setup(move |app| {
            paths::init(app.path().resource_dir().ok());
            app.manage(Shell {
                server: Server::new(),
                settings: Mutex::new(DesktopSettings::load()),
                status: Mutex::new(StatusInfo {
                    title: "Starting DevHub…".into(),
                    detail: "Bringing up the local server.".into(),
                    is_error: false,
                }),
                app_url: Mutex::new(None),
                tray: Mutex::new(None),
                last_status: Mutex::new(HashMap::new()),
                capability_ports: Mutex::new(HashSet::new()),
                ready: AtomicBool::new(false),
                starting: AtomicBool::new(false),
                quitting: AtomicBool::new(false),
            });
            let handle = app.handle().clone();
            build_tray(&handle)?;
            build_window(&handle, start_minimized)?;
            start_server(handle.clone());

            let poller = handle.clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(4));
                if shell(&poller).quitting.load(Ordering::Relaxed) {
                    break;
                }
                poll(&poller);
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let sh = shell(app);
                if sh.quitting.load(Ordering::Relaxed) {
                    return;
                }
                api.prevent_close();
                save_bounds(app);
                if sh.settings.lock().unwrap().close_to_tray {
                    let _ = window.hide();
                    let first_time = {
                        let mut s = sh.settings.lock().unwrap();
                        let first = !s.tray_hint_shown;
                        s.tray_hint_shown = true;
                        s.save();
                        first
                    };
                    if first_time {
                        notify(app, "DevHub is still running in the tray. Right-click the icon for options or to quit.", true);
                    }
                } else {
                    quit(app);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building DevHub");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            // last resort (e.g. Windows shutting down): stop the server we started
            let sh = shell(app);
            if sh.server.spawned() {
                sh.server.stop();
            }
        }
    });
}
