"use strict";
/**
 * Per-folder command runner ("terminal") for any project folder.
 * Each command runs through a shell in the folder (cmd.exe or PowerShell on Windows, $SHELL elsewhere),
 * streams its output live, accepts input on stdin and can be stopped. Not a full TTY: programs that need
 * an interactive console (vim, arrow-key menus) won't work — use "Open in Windows Terminal" for those.
 * Local-only: the HTTP routes refuse requests from other devices.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { emit } = require("./store");
const { stripAnsi, id, readJson } = require("./util");

const IS_WIN = process.platform === "win32";
const MAX_RUNS_PER_FOLDER = 25;
const MAX_LINES_PER_RUN = 4000;
const MAX_ACTIVE = 12;

const sessions = new Map(); // key -> { key, root, cwd, shell, runs: [] }
const keyOf = (dir) => path.resolve(String(dir || "")).toLowerCase().replace(/[\\/]+$/, "");

const availableShells = (() => {
  if (!IS_WIN) return [{ id: "sh", label: process.env.SHELL ? path.basename(process.env.SHELL) : "sh" }];
  const list = [
    { id: "cmd", label: "Command Prompt" },
    { id: "powershell", label: "Windows PowerShell" },
  ];
  const pwsh = (process.env.PATH || "").split(path.delimiter).some((p) => fs.existsSync(path.join(p, "pwsh.exe")));
  if (pwsh) list.push({ id: "pwsh", label: "PowerShell 7" });
  return list;
})();

const session = (dir) => {
  const root = path.resolve(String(dir || ""));
  if (!dir || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw Object.assign(new Error("Folder not found"), { status: 404 });
  const key = keyOf(root);
  let s = sessions.get(key);
  if (!s) {
    s = { key, root, cwd: root, shell: availableShells[0].id, runs: [] };
    sessions.set(key, s);
  }
  return s;
};

const publicRun = (r, withOutput = false) => ({
  id: r.id,
  cmd: r.cmd,
  cwd: r.cwd,
  shell: r.shell,
  status: r.status,
  exitCode: r.exitCode,
  startedAt: r.startedAt,
  endedAt: r.endedAt,
  pid: r.child?.pid ?? null,
  truncated: r.truncated || false,
  lines: withOutput ? r.lines : undefined,
});

const view = (s) => ({ key: s.key, root: s.root, cwd: s.cwd, shell: s.shell, shells: availableShells, runs: s.runs.map((r) => publicRun(r, true)), suggestions: suggestions(s.root) });

/** One-click commands from the folder's own files (npm scripts, dotnet, git…). */
const suggestions = (dir) => {
  const out = [];
  const has = (f) => fs.existsSync(path.join(dir, f));
  try {
    if (has("package.json")) {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
      const runner = has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
      out.push(`${runner} install`);
      // skip pass-through scripts like "ng": "ng" (useless without arguments)
      for (const name of Object.keys(pkg.scripts || {}).filter((n) => String(pkg.scripts[n]).trim() !== n).slice(0, 14)) out.push(name === "start" || name === "test" ? `${runner} ${name}` : `${runner} run ${name}`);
      out.push(`${runner} outdated`);
    }
    const csproj = fs.readdirSync(dir).find((f) => f.endsWith(".csproj") || f.endsWith(".sln"));
    if (csproj) out.push("dotnet restore", "dotnet build", "dotnet test", "dotnet list package --outdated");
    if (has("requirements.txt")) out.push(IS_WIN ? "python -m pip install -r requirements.txt" : "python3 -m pip install -r requirements.txt");
    if (has("pom.xml")) out.push("mvn -q package");
  } catch {
    /* unreadable folder: no suggestions */
  }
  // git works from any folder inside a repo
  let d = dir;
  for (let i = 0; i < 6 && d; i++) {
    if (fs.existsSync(path.join(d, ".git"))) {
      out.push("git status", "git pull", "git log --oneline -15", "git branch --show-current");
      break;
    }
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return [...new Set(out)];
};

// ---- output batching (one event per run every 120 ms instead of one per line)
const pending = new Map(); // runId -> { key, lines }
let flushTimer = null;
const queueLines = (s, r, lines) => {
  const p = pending.get(r.id) || { key: s.key, runId: r.id, lines: [] };
  p.lines.push(...lines);
  pending.set(r.id, p);
  if (!flushTimer)
    flushTimer = setTimeout(() => {
      flushTimer = null;
      for (const p of pending.values()) emit("term", null, { key: p.key, runId: p.runId, lines: p.lines });
      pending.clear();
    }, 120);
};

const addLines = (s, r, stream, text) => {
  const lines = text
    .split(/\r?\n/)
    .map((l) => stripAnsi(l).replace(/\r/g, ""))
    .map((m) => ({ t: Date.now(), s: stream, m }));
  if (!lines.length) return;
  r.lines.push(...lines);
  if (r.lines.length > MAX_LINES_PER_RUN) {
    r.lines.splice(0, r.lines.length - MAX_LINES_PER_RUN);
    r.truncated = true;
  }
  queueLines(s, r, lines);
};

const attach = (s, r, stream, name) => {
  let buf = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buf += chunk;
    const idx = buf.lastIndexOf("\n");
    if (idx >= 0) {
      addLines(s, r, name, buf.slice(0, idx));
      buf = buf.slice(idx + 1);
    }
    if (buf.length > 4000) {
      addLines(s, r, name, buf);
      buf = "";
    }
  });
  // flush a trailing prompt without newline ("Proceed? (y/n)") after a short pause
  let idle = null;
  stream.on("data", () => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (buf) {
        addLines(s, r, name, buf);
        buf = "";
      }
    }, 400);
  });
  stream.on("end", () => {
    clearTimeout(idle);
    if (buf) addLines(s, r, name, buf);
  });
};

const status = (s, r) => emit("term-status", null, { key: s.key, run: publicRun(r) });

const shellCommand = (shell, cmd) => {
  if (!IS_WIN) return [process.env.SHELL || "/bin/sh", ["-lc", cmd]];
  if (shell === "powershell") return ["powershell.exe", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", cmd]];
  if (shell === "pwsh") return ["pwsh.exe", ["-NoLogo", "-NoProfile", "-Command", cmd]];
  return [process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${cmd}"`]];
};

const run = (dir, cmd, shell) => {
  const s = session(dir);
  const command = String(cmd || "").trim();
  if (!command) throw Object.assign(new Error("Type a command"), { status: 400 });
  if (command.length > 4000) throw Object.assign(new Error("Command is too long"), { status: 400 });
  if (shell && availableShells.some((x) => x.id === shell)) s.shell = shell;

  const r = { id: id(10), cmd: command, cwd: s.cwd, shell: s.shell, status: "running", exitCode: null, startedAt: Date.now(), endedAt: null, lines: [], child: null };
  s.runs.push(r);
  if (s.runs.length > MAX_RUNS_PER_FOLDER) s.runs.splice(0, s.runs.length - MAX_RUNS_PER_FOLDER);

  // built-ins: change folder / clear, handled here so they persist between commands
  const cd = command.match(/^(?:cd|chdir|Set-Location|sl)(?:\s+\/d)?\s*(.*)$/i);
  if (cd) {
    const arg = cd[1].trim().replace(/^["']|["']$/g, "");
    const target = !arg ? s.root : arg === "~" ? s.root : path.resolve(s.cwd, arg);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      s.cwd = target;
      addLines(s, r, "sys", target);
      finish(s, r, 0);
    } else {
      addLines(s, r, "err", `The folder doesn't exist: ${target}`);
      finish(s, r, 1);
    }
    return publicRun(r);
  }
  if (/^(cls|clear|Clear-Host)$/i.test(command)) {
    s.runs = [];
    emit("term-cleared", null, { key: s.key });
    return publicRun({ ...r, status: "exited", exitCode: 0 });
  }

  const active = [...sessions.values()].reduce((n, x) => n + x.runs.filter((y) => y.status === "running").length, 0);
  if (active > MAX_ACTIVE) {
    s.runs.pop();
    throw Object.assign(new Error(`Too many commands running (${MAX_ACTIVE}). Stop one first.`), { status: 429 });
  }

  const [file, args] = shellCommand(s.shell, command);
  let child;
  try {
    child = spawn(file, args, {
      cwd: s.cwd,
      env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1", NG_CLI_ANALYTICS: "false", BROWSER: "none", DOTNET_CLI_TELEMETRY_OPTOUT: "1" },
      windowsHide: true,
      windowsVerbatimArguments: IS_WIN && file.toLowerCase().endsWith("cmd.exe"),
      detached: !IS_WIN,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (err) {
    addLines(s, r, "err", err.message);
    finish(s, r, -1);
    return publicRun(r);
  }
  r.child = child;
  status(s, r);
  attach(s, r, child.stdout, "out");
  attach(s, r, child.stderr, "err");
  child.stdin.on("error", () => {}); // writing after exit
  child.on("error", (err) => addLines(s, r, "err", err.message));
  child.on("exit", (code, signal) => finish(s, r, code, signal));
  return publicRun(r);
};

function finish(s, r, code, signal) {
  if (r.status !== "running") return;
  r.status = r.killed ? "stopped" : "exited";
  r.exitCode = code;
  r.endedAt = Date.now();
  r.child = null;
  if (signal && !r.killed) addLines(s, r, "sys", `(ended by ${signal})`);
  status(s, r);
}

const findRun = (dir, runId) => {
  const s = session(dir);
  const r = s.runs.find((x) => x.id === runId);
  if (!r) throw Object.assign(new Error("Command not found"), { status: 404 });
  return { s, r };
};

const input = (dir, runId, text) => {
  const { s, r } = findRun(dir, runId);
  if (r.status !== "running" || !r.child) throw Object.assign(new Error("That command has finished"), { status: 409 });
  const line = String(text ?? "");
  addLines(s, r, "in", line);
  r.child.stdin.write(`${line}${IS_WIN ? "\r\n" : "\n"}`);
  return { ok: true };
};

const stop = (dir, runId) =>
  new Promise((resolve) => {
    const { s, r } = findRun(dir, runId);
    if (r.status !== "running" || !r.child) return resolve(publicRun(r));
    r.killed = true;
    addLines(s, r, "sys", "Stopping…");
    const pid = r.child.pid;
    if (IS_WIN) execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve(publicRun(r)));
    else {
      try {
        process.kill(-pid, "SIGINT");
      } catch {
        r.child?.kill("SIGINT");
      }
      setTimeout(() => {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          /* gone */
        }
        resolve(publicRun(r));
      }, 3000);
    }
  });

const clear = (dir) => {
  const s = session(dir);
  s.runs = s.runs.filter((r) => r.status === "running");
  emit("term-cleared", null, { key: s.key });
  return view(s);
};

const setShell = (dir, shell) => {
  const s = session(dir);
  if (!availableShells.some((x) => x.id === shell)) throw Object.assign(new Error("Unknown shell"), { status: 400 });
  s.shell = shell;
  return view(s);
};

/** Open the system terminal (Windows Terminal if installed, else PowerShell) in the folder. */
const openExternal = (dir) => {
  const s = session(dir);
  const cwd = s.cwd;
  if (IS_WIN) {
    const wt = (process.env.PATH || "").split(path.delimiter).map((p) => path.join(p, "wt.exe")).find((p) => fs.existsSync(p)) || path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WindowsApps", "wt.exe");
    if (fs.existsSync(wt)) spawn(wt, ["-d", cwd], { detached: true, stdio: "ignore", windowsHide: false }).unref();
    else spawn("cmd.exe", ["/c", "start", '""', "powershell.exe", "-NoExit", "-Command", `Set-Location -LiteralPath '${cwd.replace(/'/g, "''")}'`], { detached: true, stdio: "ignore", windowsVerbatimArguments: false }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", ["-a", "Terminal", cwd], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("x-terminal-emulator", [], { cwd, detached: true, stdio: "ignore" }).unref();
  }
  return { ok: true, cwd };
};

const stopAll = () =>
  Promise.all(
    [...sessions.values()].flatMap((s) => s.runs.filter((r) => r.status === "running").map((r) => stop(s.root, r.id).catch(() => {}))),
  );

module.exports = { session, view, run, input, stop, clear, setShell, openExternal, stopAll, readJson };
