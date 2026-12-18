//! Mobile companion: a local connect page (`mobile-ui/index.html`) that checks the PC with [`probe`]
//! and then loads the PC's dashboard in the same webview ([`open_dashboard`]), signed in with `?token=`
//! like any remote browser.

use std::time::Duration;

use serde::Serialize;
use tauri::{Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Origin of the bundled connect page.
#[cfg(target_os = "android")]
const LOCAL_ORIGIN: &str = "http://tauri.localhost";
#[cfg(not(target_os = "android"))]
const LOCAL_ORIGIN: &str = "tauri://localhost";

/// Runs on every page. On the PC's dashboard it adds `window.devhubMobile`, which the dashboard uses
/// to offer "Change PC" (Settings); `changePc` goes back to the connect page without auto-connecting.
const INIT_SCRIPT: &str = r#"
(() => {
  if (window.top !== window || window.devhubMobile || location.origin === "__LOCAL__") return;
  window.devhubMobile = {
    changePc: () => { location.href = "__LOCAL__/index.html#change"; },
  };
})();
"#;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    /// "ok", "token" (reachable, token rejected), "unreachable" or "error"
    result: &'static str,
    message: String,
    version: Option<String>,
}

/// Checks that `base` is a DevHub server and that it accepts `token` (GET /api/state).
#[tauri::command]
async fn probe(base: String, token: String) -> Probe {
    tauri::async_runtime::spawn_blocking(move || probe_blocking(&base, &token))
        .await
        .unwrap_or_else(|e| Probe { result: "error", message: e.to_string(), version: None })
}

fn probe_blocking(base: &str, token: &str) -> Probe {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .redirects(0)
        .build();
    let url = format!("{}/api/state", base.trim_end_matches('/'));
    match agent.get(&url).set("x-devhub-token", token).call() {
        Ok(resp) => {
            let json: serde_json::Value = resp.into_json().unwrap_or_default();
            match json.get("version").and_then(|v| v.as_str()) {
                Some(v) => Probe { result: "ok", message: String::new(), version: Some(v.to_string()) },
                None => Probe { result: "error", message: "That address answered, but it isn't DevHub.".into(), version: None },
            }
        }
        Err(ureq::Error::Status(401, _)) => Probe { result: "token", message: "DevHub rejected the access token.".into(), version: None },
        Err(ureq::Error::Status(code, _)) => Probe { result: "error", message: format!("The server answered with HTTP {code}. Is this DevHub's address?"), version: None },
        Err(ureq::Error::Transport(t)) => Probe { result: "unreachable", message: t.to_string(), version: None },
    }
}

/// Opens the PC's dashboard (`<base>/?token=…`). The server answers with its sign-in cookie, which is
/// `SameSite=Lax` so that it's kept although this navigation starts on the app's own origin.
#[tauri::command]
fn open_dashboard(window: WebviewWindow, url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only http:// and https:// addresses are supported.".into());
    }
    window.navigate(url).map_err(|e| e.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![probe, open_dashboard])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .initialization_script(&INIT_SCRIPT.replace("__LOCAL__", LOCAL_ORIGIN))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the DevHub companion");
}
