//! Where things live.
//!  In-repo:   DevHub.exe run from inside the DevHub folder (`tauri dev`, src-tauri\target\…) → the repo's
//!             own server and data\ folder (same as `npm start`)
//!  Installed: the server ships as bundle resources (…\app\server\index.js) → data in %LOCALAPPDATA%\DevHub\data

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub struct AppPaths {
    /// %LOCALAPPDATA%\DevHub: desktop.json, server.log, (installed) data\
    pub local_dir: PathBuf,
    pub exe_dir: PathBuf,
    /// Folder that contains server\index.js.
    pub app_root: Option<PathBuf>,
    /// Value for DEVHUB_DATA, or None to let the server use its default (repo\data).
    pub data_dir: Option<PathBuf>,
}

static PATHS: OnceLock<AppPaths> = OnceLock::new();

pub fn init(resource_dir: Option<PathBuf>) -> &'static AppPaths {
    PATHS.get_or_init(|| {
        let local_dir = local_base().join("DevHub");
        let exe_dir = env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .unwrap_or_else(|| PathBuf::from("."));

        let repo = find_repo_root(&exe_dir);
        let packaged = resource_dir
            .map(|r| strip_verbatim(&r).join("app"))
            .filter(|a| a.join("server").join("index.js").is_file());
        let (app_root, data_dir) = match (repo, packaged) {
            (Some(repo), _) => (Some(repo), None),
            (None, Some(app)) => (Some(app), Some(local_dir.join("data"))),
            (None, None) => (None, None),
        };
        AppPaths { local_dir, exe_dir, app_root, data_dir }
    })
}

pub fn get() -> &'static AppPaths {
    PATHS.get().expect("paths::init not called")
}

/// Tauri returns the resource dir as `\\?\C:\…`; Node can't load a script from such a path
/// (`EISDIR: lstat 'C:'`), so turn it back into a plain `C:\…` path.
fn strip_verbatim(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    match s.strip_prefix(r"\\?\UNC\") {
        Some(rest) => PathBuf::from(format!(r"\\{rest}")),
        None => s.strip_prefix(r"\\?\").map(PathBuf::from).unwrap_or_else(|| p.to_path_buf()),
    }
}

fn find_repo_root(exe_dir: &Path) -> Option<PathBuf> {
    exe_dir
        .ancestors()
        .take(8)
        .find(|d| d.join("server").join("index.js").is_file() && d.join("package.json").is_file())
        .map(Path::to_path_buf)
}

impl AppPaths {
    pub fn log_file(&self) -> PathBuf {
        self.local_dir.join("server.log")
    }

    pub fn effective_data_dir(&self) -> PathBuf {
        self.data_dir
            .clone()
            .unwrap_or_else(|| self.app_root.clone().unwrap_or_else(|| self.exe_dir.clone()).join("data"))
    }

    /// First installed run: copy projects and settings from a DevHub folder near the exe so nothing is lost.
    pub fn migrate_data_if_needed(&self) {
        let Some(data_dir) = &self.data_dir else { return };
        if data_dir.exists() {
            return;
        }
        for dir in self.exe_dir.ancestors().take(5) {
            let candidate = dir.join("data");
            if candidate.join("projects.json").is_file() && &candidate != data_dir {
                let _ = copy_dir(&candidate, data_dir);
                return;
            }
        }
    }

    /// Dashboard port saved by the server (Settings → Dashboard port), default 4900.
    pub fn read_port(&self) -> u16 {
        fs::read_to_string(self.effective_data_dir().join("settings.json"))
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.get("port").and_then(|p| p.as_u64()))
            .filter(|p| (1..65536).contains(p))
            .map(|p| p as u16)
            .unwrap_or(4900)
    }

    /// Node.js: the runtime bundled with the installer (app/node), then PATH, then the usual install folders.
    /// Apps started from the Dock / a desktop launcher get a minimal PATH, hence the explicit folders.
    pub fn find_node(&self) -> Option<PathBuf> {
        let exe = if cfg!(windows) { "node.exe" } else { "node" };
        let mut candidates = Vec::new();
        if let Some(app) = &self.app_root {
            candidates.push(app.join("node").join(exe));
        }
        candidates.push(self.exe_dir.join("node").join(exe));
        if let Some(path) = env::var_os("PATH") {
            candidates.extend(env::split_paths(&path).map(|p| p.join(exe)));
        }
        if cfg!(windows) {
            if let Some(pf) = env::var_os("ProgramFiles") {
                candidates.push(PathBuf::from(pf).join("nodejs").join(exe));
            }
        } else {
            for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
                candidates.push(PathBuf::from(dir).join(exe));
            }
            if let Some(home) = env::var_os("HOME") {
                let home = PathBuf::from(home);
                candidates.push(home.join(".volta").join("bin").join(exe));
                // nvm: newest installed version
                if let Ok(rd) = fs::read_dir(home.join(".nvm").join("versions").join("node")) {
                    let mut v: Vec<PathBuf> = rd.flatten().map(|e| e.path().join("bin").join(exe)).collect();
                    v.sort();
                    candidates.extend(v.into_iter().rev());
                }
            }
        }
        candidates.into_iter().find(|p| p.is_file())
    }
}

/// Per-user app data root: %LOCALAPPDATA% on Windows, ~/Library/Application Support on macOS, $XDG_DATA_HOME
/// (or ~/.local/share) on Linux.
fn local_base() -> PathBuf {
    let home = || env::var_os("HOME").map(PathBuf::from);
    let found = if cfg!(windows) {
        env::var_os("LOCALAPPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        home().map(|h| h.join("Library").join("Application Support"))
    } else {
        env::var_os("XDG_DATA_HOME").map(PathBuf::from).or_else(|| home().map(|h| h.join(".local").join("share")))
    };
    found.unwrap_or_else(env::temp_dir)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}
