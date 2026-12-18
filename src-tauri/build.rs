fn main() {
    // Declaring the app's commands generates `allow-<command>` permissions. Tauri requires them for
    // calls from a remote origin (the dashboard at http://localhost:<port>), and capabilities pick
    // which page may call what.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "status_get",
        "retry",
        "open_log",
        "quit_app",
        "toggle_fullscreen",
        "is_fullscreen",
        "set_title",
        "probe", // mobile companion (src/mobile.rs)
        "open_dashboard",
    ])))
    .expect("failed to run tauri-build");
}
