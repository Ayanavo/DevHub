//! Runs the DevHub Node server for the window. If a DevHub server is already answering on the
//! configured port (e.g. started with `npm start`), the app attaches to it instead of starting a second one.

use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::paths;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct Server {
    port: AtomicU16,
    child: Mutex<Option<Child>>,
    tail: Arc<Mutex<VecDeque<String>>>,
    http: ureq::Agent,
}

impl Server {
    pub fn new() -> Self {
        Self {
            port: AtomicU16::new(4900),
            child: Mutex::new(None),
            tail: Arc::new(Mutex::new(VecDeque::new())),
            http: ureq::AgentBuilder::new().timeout(Duration::from_secs(3)).build(),
        }
    }

    pub fn port(&self) -> u16 {
        self.port.load(Ordering::Relaxed)
    }

    pub fn base_url(&self) -> String {
        format!("http://localhost:{}/", self.port())
    }

    /// True when this app started the server (so Quit should stop it).
    pub fn spawned(&self) -> bool {
        self.child.lock().unwrap().is_some()
    }

    pub fn last_output(&self) -> String {
        self.tail.lock().unwrap().iter().cloned().collect::<Vec<_>>().join("\n")
    }

    pub fn is_devhub_answering(&self) -> bool {
        self.get_state()
            .map(|v| v.get("version").is_some() && v.get("projects").is_some())
            .unwrap_or(false)
    }

    pub fn get_state(&self) -> Option<serde_json::Value> {
        self.http
            .get(&format!("{}api/state", self.base_url()))
            .call()
            .ok()?
            .into_json()
            .ok()
    }

    /// POST to the API; Err carries the server's error message.
    pub fn post(&self, path: &str) -> Result<(), String> {
        match self.http.post(&format!("{}{}", self.base_url(), path)).send_json(serde_json::json!({})) {
            Ok(_) => Ok(()),
            Err(ureq::Error::Status(code, res)) => Err(res
                .into_json::<serde_json::Value>()
                .ok()
                .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_owned))
                .unwrap_or_else(|| format!("HTTP {code}"))),
            Err(e) => Err(e.to_string()),
        }
    }

    /// Starts (or attaches to) the server and blocks until it answers. `status` reports progress.
    pub fn start(&self, status: impl Fn(&str)) -> Result<(), String> {
        let p = paths::get();
        let root = p
            .app_root
            .clone()
            .ok_or("Couldn't find the DevHub server files (app\\server\\index.js) next to DevHub.exe.")?;
        p.migrate_data_if_needed();
        self.port.store(p.read_port(), Ordering::Relaxed);

        status("Looking for a running DevHub server…");
        if self.is_devhub_answering() {
            return Ok(()); // attach
        }

        let node = p.find_node().ok_or(
            "Node.js was not found: the copy that ships with DevHub is missing. Reinstall DevHub, or install Node.js 20 or newer from https://nodejs.org and start DevHub again.",
        )?;
        status("Starting the DevHub server…");

        let _ = fs::create_dir_all(&p.local_dir);
        rotate_log(&p.log_file());
        let log = OpenOptions::new().create(true).append(true).open(p.log_file()).ok();
        let log = Arc::new(Mutex::new(log));
        if let Some(f) = log.lock().unwrap().as_mut() {
            let _ = writeln!(f, "---- DevHub desktop starting server ({}) ----", node.display());
        }
        self.tail.lock().unwrap().clear();

        let mut cmd = Command::new(&node);
        cmd.arg(root.join("server").join("index.js"))
            .current_dir(&root)
            .env("DEVHUB_DESKTOP", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if let Some(data) = &p.data_dir {
            cmd.env("DEVHUB_DATA", data);
        }
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd.spawn().map_err(|e| format!("Couldn't start {}: {e}", node.display()))?;
        if let Some(out) = child.stdout.take() {
            pump(out, self.tail.clone(), log.clone());
        }
        if let Some(err) = child.stderr.take() {
            pump(err, self.tail.clone(), log.clone());
        }
        *self.child.lock().unwrap() = Some(child);

        let deadline = Instant::now() + Duration::from_secs(30);
        while Instant::now() < deadline {
            if let Some(code) = self.exit_code() {
                *self.child.lock().unwrap() = None;
                return Err(format!(
                    "The DevHub server stopped while starting (exit code {code}).\n\n{}",
                    self.last_output()
                ));
            }
            if self.is_devhub_answering() {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(300));
        }
        Err(format!(
            "The DevHub server didn't answer on port {} within 30 seconds.\n\n{}",
            self.port(),
            self.last_output()
        ))
    }

    /// Some(code) once the server this app started has exited.
    pub fn exit_code(&self) -> Option<i32> {
        let mut guard = self.child.lock().unwrap();
        let child = guard.as_mut()?;
        match child.try_wait() {
            Ok(Some(status)) => Some(status.code().unwrap_or(-1)),
            _ => None,
        }
    }

    /// Graceful stop (saves telemetry, stops the dev servers DevHub started); only for a server this app started.
    pub fn stop(&self) {
        if !self.spawned() || self.exit_code().is_some() {
            *self.child.lock().unwrap() = None;
            return;
        }
        let _ = self.post("api/shutdown");
        let deadline = Instant::now() + Duration::from_secs(12);
        while Instant::now() < deadline {
            if self.exit_code().is_some() {
                *self.child.lock().unwrap() = None;
                return;
            }
            thread::sleep(Duration::from_millis(200));
        }
        if let Some(mut child) = self.child.lock().unwrap().take() {
            // kill the whole tree (node → dev servers)
            #[cfg(windows)]
            {
                let mut kill = Command::new("taskkill");
                kill.args(["/PID", &child.id().to_string(), "/T", "/F"]);
                kill.creation_flags(CREATE_NO_WINDOW);
                let _ = kill.status();
            }
            #[cfg(unix)]
            {
                // children first (dev servers started by the DevHub server), then the server itself
                let _ = Command::new("pkill").args(["-KILL", "-P", &child.id().to_string()]).status();
            }
            let _ = child.kill();
        }
    }
}

fn pump(stream: impl Read + Send + 'static, tail: Arc<Mutex<VecDeque<String>>>, log: Arc<Mutex<Option<File>>>) {
    thread::spawn(move || {
        for line in BufReader::new(stream).lines() {
            let Ok(line) = line else { break };
            if let Some(f) = log.lock().unwrap().as_mut() {
                let _ = writeln!(f, "{line}");
            }
            let mut t = tail.lock().unwrap();
            t.push_back(line);
            while t.len() > 40 {
                t.pop_front();
            }
        }
    });
}

fn rotate_log(file: &std::path::Path) {
    if fs::metadata(file).map(|m| m.len() > 5 * 1024 * 1024).unwrap_or(false) {
        let _ = fs::rename(file, file.with_extension("log.old"));
    }
}
