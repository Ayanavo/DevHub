"use strict";
const { spawn, execFile } = require("node:child_process");
const path = require("node:path");
const { getProjects, getProject, updateProject, settings } = require("./config");

// Adds the DevHub agent to pages the dev server serves itself (see inject-preload.js). Forward slashes:
// NODE_OPTIONS treats backslashes inside quotes as escapes.
const PRELOAD = path.join(__dirname, "inject-preload.js").replace(/\\/g, "/");
const { freePortPatch } = require("./ports");
const { tel, emit } = require("./store");
const { stripAnsi, isPortOpen, parseEnv } = require("./util");

const IS_WIN = process.platform === "win32";
const URL_IN_OUTPUT = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/i;

/**
 * Runtime state per project.
 * status: stopped | starting | running | stopping | crashed | external
 * "external" = something is serving the project's port but DevHub did not start it.
 */
const runtimes = new Map();

const rt = (projectId) => {
  let r = runtimes.get(projectId);
  if (!r) {
    r = { status: "stopped", pid: null, child: null, startedAt: null, readyAt: null, exitCode: null, detectedPort: null, restarts: [], cpu: null, mem: null, externalPid: null, wantStop: false };
    runtimes.set(projectId, r);
  }
  return r;
};

const effectivePort = (project) => project.port || rt(project.id).detectedPort;

const publicRuntime = (project) => {
  const r = rt(project.id);
  return {
    status: r.status,
    pid: r.pid || r.externalPid,
    startedAt: r.startedAt,
    readyAt: r.readyAt,
    exitCode: r.exitCode,
    port: effectivePort(project),
    cpu: r.cpu,
    mem: r.mem,
    restarts: r.restarts.length,
    managed: !!r.child,
    portBusy: !!r.portBusy,
  };
};

const setStatus = (project, status) => {
  const r = rt(project.id);
  if (r.status === status) return;
  r.status = status;
  emit("status", project.id, publicRuntime(project));
};

const logLine = (project, stream, text) => {
  const line = tel(project.id).addLog(stream, text);
  pendingLogs.push({ projectId: project.id, line });
  scheduleLogFlush();
};

// Batch log lines so a chatty dev server doesn't flood dashboards with one event per line.
let pendingLogs = [];
let flushTimer = null;
const scheduleLogFlush = () => {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    const byProject = new Map();
    for (const { projectId, line } of pendingLogs) {
      if (!byProject.has(projectId)) byProject.set(projectId, []);
      byProject.get(projectId).push(line);
    }
    pendingLogs = [];
    for (const [projectId, lines] of byProject) emit("logs", projectId, lines);
  }, 200);
};

const attachStream = (project, stream, name) => {
  let buf = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buf += chunk;
    const parts = buf.split(/\r?\n/);
    buf = parts.pop();
    for (const raw of parts) handleLine(project, name, raw);
    if (buf.length > 8000) {
      handleLine(project, name, buf);
      buf = "";
    }
  });
  stream.on("end", () => buf && handleLine(project, name, buf));
};

const handleLine = (project, stream, raw) => {
  const text = stripAnsi(raw).replace(/\r/g, "");
  if (!text.trim()) return;
  const r = rt(project.id);
  if (!project.port && !r.detectedPort) {
    const m = text.match(URL_IN_OUTPUT);
    if (m) {
      r.detectedPort = Number(m[1]);
      emit("status", project.id, publicRuntime(project));
    }
  }
  logLine(project, stream, text);
};

const start = async (projectId) => {
  let project = getProject(projectId);
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const r = rt(projectId);
  if (r.child || r.launching) return publicRuntime(project);
  if (r.status === "external") throw Object.assign(new Error(`${project.name} is already running outside DevHub on port ${effectivePort(project)} (PID ${r.externalPid || "?"})`), { status: 409 });

  // Port taken by another app (e.g. a second Angular project on 4200): move to the next free port.
  r.launching = true;
  try {
    const reserved = new Set(getProjects().filter((p) => p.id !== projectId).flatMap((p) => [p.proxyPort, rt(p.id).child ? effectivePort(p) : null]).filter(Boolean));
    const patch = await freePortPatch(project, reserved);
    if (patch) {
      project = updateProject(projectId, { port: patch.port, command: patch.command, env: patch.env });
      logLine(project, "sys", `Port ${patch.from} is in use by another app — using ${patch.port} instead (saved to this project).`);
      emit("projects", null, null);
    }
  } catch (err) {
    logLine(project, "sys", `Port check failed: ${err.message}`);
  } finally {
    r.launching = false;
  }
  if (r.child) return publicRuntime(project);

  r.wantStop = false;
  r.exitCode = null;
  r.readyAt = null;
  r.startedAt = Date.now();
  if (!project.port) r.detectedPort = null;

  const env = {
    ...process.env,
    BROWSER: "none", // CRA / Vite: don't pop a browser tab
    NG_CLI_ANALYTICS: "false",
    FORCE_COLOR: "0",
    NO_COLOR: "1",
    ...parseEnv(project.env),
  };
  if (project.port && !env.PORT) env.PORT = String(project.port);
  // Track pages opened on the dev server's own port too, not only through the monitoring proxy.
  if (project.kind !== "backend" && project.inject !== false) {
    env.NODE_OPTIONS = `${env.NODE_OPTIONS ? `${env.NODE_OPTIONS} ` : ""}--require "${PRELOAD}"`;
    env.DEVHUB_AGENT_PORT = String(settings.port);
    env.DEVHUB_AGENT_PROJECT = project.id;
  }

  logLine(project, "sys", `▶ ${project.command}   (in ${project.path})`);
  let child;
  try {
    child = spawn(project.command, { cwd: project.path, env, shell: true, windowsHide: true, detached: !IS_WIN, stdio: ["pipe", "pipe", "pipe"] });
  } catch (err) {
    logLine(project, "sys", `✖ Failed to start: ${err.message}`);
    setStatus(project, "crashed");
    throw err;
  }
  r.child = child;
  r.pid = child.pid;
  setStatus(project, "starting");
  attachStream(project, child.stdout, "out");
  attachStream(project, child.stderr, "err");

  child.on("error", (err) => logLine(project, "sys", `✖ ${err.message}`));
  child.on("exit", (code, signal) => {
    const wasStopping = r.wantStop;
    r.child = null;
    r.pid = null;
    r.exitCode = code;
    r.cpu = null;
    r.mem = null;
    logLine(project, "sys", `■ Process exited (${signal || `code ${code}`})`);
    if (wasStopping || code === 0) {
      setStatus(project, "stopped");
    } else {
      setStatus(project, "crashed");
      maybeAutoRestart(project);
    }
  });
  return publicRuntime(project);
};

const maybeAutoRestart = (project) => {
  const fresh = getProject(project.id);
  if (!fresh?.autoRestart) return;
  const r = rt(project.id);
  const now = Date.now();
  r.restarts = r.restarts.filter((t) => now - t < 120000);
  if (r.restarts.length >= 5) {
    logLine(fresh, "sys", "Auto-restart paused: crashed 5 times in 2 minutes.");
    return;
  }
  r.restarts.push(now);
  logLine(fresh, "sys", "↻ Auto-restarting in 2s…");
  setTimeout(() => {
    if (!rt(fresh.id).child && rt(fresh.id).status === "crashed") {
      start(fresh.id).catch(() => {});
    }
  }, 2000);
};

const killTree = (pid) =>
  new Promise((resolve) => {
    if (!pid) return resolve();
    if (IS_WIN) {
      execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve());
    } else {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        try {
          process.kill(pid, "SIGTERM");
        } catch {
          /* gone */
        }
      }
      setTimeout(() => {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          /* gone */
        }
        resolve();
      }, 4000);
    }
  });

const stop = async (projectId) => {
  const project = getProject(projectId);
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const r = rt(projectId);
  if (!r.child) {
    if (r.status === "crashed") setStatus(project, "stopped");
    return publicRuntime(project);
  }
  r.wantStop = true;
  setStatus(project, "stopping");
  logLine(project, "sys", "■ Stopping…");
  const child = r.child;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  await killTree(child.pid);
  await Promise.race([exited, new Promise((res) => setTimeout(res, 6000))]);
  if (r.child === child) {
    // exit event never came (orphaned shell); clean up ourselves
    r.child = null;
    r.pid = null;
    setStatus(project, "stopped");
  }
  return publicRuntime(project);
};

const restart = async (projectId) => {
  await stop(projectId);
  await new Promise((res) => setTimeout(res, 400));
  return start(projectId);
};

const forget = async (projectId) => {
  await stop(projectId).catch(() => {});
  runtimes.delete(projectId);
};

/** Watch ports: flips starting → running when the dev server answers, and spots externally started servers. */
const portWatch = async () => {
  await Promise.all(
    getProjects().map(async (project) => {
      const r = rt(project.id);
      const port = effectivePort(project);
      if (r.status === "stopping") return;
      const open = port ? await isPortOpen(port) : false;
      if (r.child) {
        if (open && r.status !== "running") {
          r.readyAt = Date.now();
          setStatus(project, "running");
          logLine(project, "sys", `✔ Ready on http://localhost:${port}`);
        } else if (!open && r.status === "running") {
          setStatus(project, "starting");
        }
      } else {
        // Not started by DevHub. Ask the workspace matcher whether this project's own process is serving;
        // without process data yet, fall back to "something answers on the port".
        const ext = externalResolver ? externalResolver(project) : undefined;
        const serving = ext === undefined ? open : !!ext;
        r.portBusy = !serving && open; // the port is used by a different app
        if (ext) {
          r.externalPid = ext.pid || r.externalPid;
          if (!project.port && ext.port) r.detectedPort = ext.port;
        }
        if (serving && (r.status === "stopped" || r.status === "crashed")) setStatus(project, "external");
        else if (!serving && r.status === "external") {
          r.externalPid = null;
          r.cpu = null;
          r.mem = null;
          setStatus(project, "stopped");
        }
      }
    }),
  );
};

let externalResolver = null;
const setExternalResolver = (fn) => (externalResolver = fn);
setInterval(() => portWatch().catch(() => {}), 1500).unref();

const stopAll = async () => Promise.all([...runtimes.entries()].filter(([, r]) => r.child).map(([projectId]) => stop(projectId).catch(() => {})));

module.exports = { rt, start, stop, restart, forget, stopAll, publicRuntime, effectivePort, runtimes, logLine, setExternalResolver };
