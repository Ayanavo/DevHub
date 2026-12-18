//! Window and tray preferences in %LOCALAPPDATA%\DevHub\desktop.json
//! (PascalCase field names, so files written by earlier DevHub builds still load).

use serde::{Deserialize, Serialize};
use std::fs;

use crate::paths;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase", default)]
pub struct DesktopSettings {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
    pub fullscreen: bool,
    pub close_to_tray: bool,
    pub notifications: bool,
    pub tray_hint_shown: bool,
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            x: -1,
            y: -1,
            width: 1360,
            height: 860,
            maximized: false,
            fullscreen: false,
            close_to_tray: true,
            notifications: true,
            tray_hint_shown: false,
        }
    }
}

impl DesktopSettings {
    fn file() -> std::path::PathBuf {
        paths::get().local_dir.join("desktop.json")
    }

    pub fn load() -> Self {
        fs::read_to_string(Self::file())
            .ok()
            .and_then(|s| serde_json::from_str(s.trim_start_matches('\u{feff}')).ok())
            .unwrap_or_default()
    }

    pub fn save(&self) {
        let _ = fs::create_dir_all(&paths::get().local_dir);
        if let Ok(json) = serde_json::to_string_pretty(self) {
            let _ = fs::write(Self::file(), json);
        }
    }
}
