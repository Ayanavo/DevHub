//! DevHub companion for Android / iOS. DevHub itself can't run on a phone (it's a Node server that
//! spawns local dev servers), so the phone app is a thin remote client: it asks for the address and
//! access token of a PC running DevHub with Remote access on, then shows that PC's dashboard.
//! The desktop app is `main.rs`; on desktop this library is empty.

#[cfg(mobile)]
mod mobile;

#[cfg(mobile)]
#[tauri::mobile_entry_point]
pub fn run() {
    mobile::run();
}
