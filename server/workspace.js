"use strict";
/**
 * Workspace = every runnable project found under the workspace folders (default D:\Apps),
 * whether or not it's registered in DevHub, with live "active" status.
 *
 * Active means: a dev-runtime process whose command line or executable path is inside the
 * project folder is LISTENING on a TCP port (itself or a child). Port alone is not enough —
 * several Angular apps share 4200 — and editor helpers (tsserver, eslint) never listen.
 */
const path = require("node:path");
const { execFile } = require("node:child_process");
const config = require("./config");
const { scan } = require("./scanner");
const stats = require("./proc-stats");
const pm = require("./process-manager");
const { emit } = require("./store");

const IS_WIN = process.platform === "win32";
let discovered = [];
let lastScanAt = 0;
let scanning = null;
let lastSignature = "";

const norm = (p) => path.resolve(p).toLowerCase().replace(/[\\/]+$/, "");
const BOUNDARY = new Set(["\\", "/", '"', "'", " ", undefined]);

/** True when `text` mentions folder `dir` as a whole path segment (so "...35" doesn't match "...35(bkp)"). */
const mentions = (text, dir) => {
  if (!text) return false;
  const hay = text.toLowerCase();
  let i = hay.indexOf(dir);
  while (i >= 0) {
    if (BOUNDARY.has(hay[i + dir.length])) return true;
    i = hay.indexOf(dir, i + 1);
  }
  return false;
};

/** Which processes in the snapshot belong to which known project folder (longest folder wins). */
const assign = (snapshot, dirs) => {
  const byDir = new Map(dirs.map((d) => [d, []]));
  if (!snapshot) return byDir;
  const sorted = dirs.slice().sort((a, b) => b.length - a.length);
  const owner = new Map(); // pid -> dir
  for (const proc of snapshot.procs) {
    if (!proc.cmd && !proc.exe) continue;
    if (proc.pid === process.pid) continue;
    const dir = sorted.find((d) => mentions(proc.cmd, d) || mentions(proc.exe, d));
    if (dir) owner.set(proc.pid, dir);
  }
  // A globally installed CLI (e.g. `ng serve` from %AppData%\npm) has no project path in its own command line,
  // but its workers do (esbuild, sass from the project's node_modules). Give such runtime parents to that project —
  // unless their children point at more than one project (process managers like concurrently).
  const RUNTIME = /^(node|dotnet|python[0-9.]*|pythonw|java|javaw)(\.exe)?$/i;
  const parentDirs = new Map(); // pid -> Set(dir)
  for (const [pid, dir] of owner) {
    let cur = snapshot.byPid.get(pid);
    for (let depth = 0; depth < 4 && cur; depth++) {
      const parent = snapshot.byPid.get(cur.ppid);
      if (!parent || parent.pid === process.pid || !RUNTIME.test(parent.name || "")) break;
      if (owner.has(parent.pid) && owner.get(parent.pid) !== dir) break;
      if (!owner.has(parent.pid)) {
        if (!parentDirs.has(parent.pid)) parentDirs.set(parent.pid, new Set());
        parentDirs.get(parent.pid).add(dir);
      }
      cur = parent;
    }
  }
  for (const [pid, set] of parentDirs) if (set.size === 1) owner.set(pid, [...set][0]);
  for (const [pid, dir] of owner) byDir.get(dir).push(snapshot.byPid.get(pid));
  return byDir;
};

/** For one folder's processes: listening ports (own or descendants) and the top-level PIDs to stop. */
const describe = (procs, snapshot) => {
  if (!procs.length || !snapshot) return { active: false, ports: [], pids: [], rootPids: [] };
  const pidSet = new Set(procs.map((p) => p.pid));
  const tree = new Set();
  const stack = [...pidSet];
  while (stack.length) {
    const pid = stack.pop();
    if (tree.has(pid)) continue;
    tree.add(pid);
    for (const c of snapshot.children.get(pid) || []) stack.push(c);
  }
  const ports = [...new Set(snapshot.listen.filter(([, pid]) => tree.has(pid)).map(([port]) => port))].sort((a, b) => a - b);
  const rootPids = procs.filter((p) => !pidSet.has(p.ppid)).map((p) => p.pid);
  return { active: ports.length > 0, ports, pids: [...pidSet], rootPids };
};

const registeredByDir = () => new Map(config.getProjects().map((p) => [norm(p.path), p]));

/** Status of every discovered project (plus registered ones outside the workspace folders). */
const list = () => {
  const reg = registeredByDir();
  const items = discovered.map((d) => ({ ...d, dir: norm(d.path) }));
  for (const [dir, p] of reg) {
    if (!items.some((i) => i.dir === dir)) items.push({ kind: p.kind || "frontend", name: p.name, path: p.path, command: p.command, framework: p.framework || "", port: p.port, rel: p.path, group: "Outside workspace folders", dir, proxy: p.proxy, openPath: p.openPath });
  }
  const snapshot = stats.getSnapshot();
  const owned = assign(snapshot, items.map((i) => i.dir));
  return items.map((i) => {
    const p = reg.get(i.dir);
    const r = p ? pm.publicRuntime(p) : null;
    const proc = describe(owned.get(i.dir) || [], snapshot);
    const managed = !!r?.managed;
    let state = proc.active ? "active" : "inactive";
    if (r && ["starting", "stopping"].includes(r.status)) state = r.status;
    else if (r && r.status === "running") state = "active";
    else if (r && r.status === "crashed" && !proc.active) state = "crashed";
    return {
      id: p?.id || null,
      registered: !!p,
      pinned: config.isPinned(i.path),
      kind: p?.kind || i.kind,
      name: p?.name || i.name,
      path: i.path,
      rel: i.rel,
      group: i.group,
      framework: p?.framework || i.framework,
      command: p?.command || i.command,
      port: (managed && r.port) || proc.ports[0] || p?.port || i.port || null,
      ports: proc.ports,
      openPath: p?.openPath || i.openPath || "/",
      proxyPort: p?.proxy ? p.proxyPort : null,
      hasNodeModules: i.hasNodeModules !== false,
      state, // active | inactive | starting | stopping | crashed
      managed,
      external: proc.active && !managed,
      pids: proc.rootPids,
      cpu: r?.cpu ?? null,
      mem: r?.mem ?? null,
    };
  });
};

const rescan = async () => {
  if (scanning) return scanning;
  scanning = (async () => {
    const out = [];
    const seen = new Set();
    for (const root of config.settings.workspaceRoots || []) {
      try {
        for (const item of scan(root, config.settings.workspaceDepth || 5)) {
          const key = norm(item.path);
          if (!seen.has(key)) {
            seen.add(key);
            out.push(item);
          }
        }
      } catch (err) {
        console.error(`[devhub] workspace scan ${root}: ${err.message}`);
      }
    }
    discovered = out;
    lastScanAt = Date.now();
    return out;
  })();
  try {
    return await scanning;
  } finally {
    scanning = null;
  }
};

const view = () => ({ roots: config.settings.workspaceRoots, lastScanAt, scanning: !!scanning, items: list() });

// Push a compact update whenever the active set changes (checked on every process snapshot).
stats.onSnapshot(() => {
  if (!discovered.length) return;
  const items = list();
  const sig = items.map((i) => `${i.path}|${i.state}|${i.ports.join(",")}|${i.managed}`).join(";");
  if (sig === lastSignature) return;
  lastSignature = sig;
  emit("workspace", null, { items: items.map(({ path: p, state, ports, port, managed, external, pids, id, registered }) => ({ path: p, state, ports, port, managed, external, pids, id, registered })) });
});

/** Used by the process manager so a registered project counts as "external" only when its own process listens. */
const resolveExternal = (project) => {
  const snapshot = stats.getSnapshot();
  if (!snapshot) return undefined; // no data yet: caller falls back to port checks
  const dir = norm(project.path);
  const dirs = [...new Set([dir, ...discovered.map((d) => norm(d.path)), ...config.getProjects().map((p) => norm(p.path))])];
  const info = describe(assign(snapshot, dirs).get(dir) || [], snapshot);
  if (!info.active) return null;
  const port = project.port && info.ports.includes(project.port) ? project.port : info.ports[0];
  return { pid: info.rootPids[0] || info.pids[0], port };
};

const findItem = (p) => list().find((i) => norm(i.path) === norm(p || ""));

/** Register (if needed) and start one project. */
const activate = async (projectPath) => {
  const item = findItem(projectPath);
  if (!item) throw Object.assign(new Error("Project not found in the workspace — rescan first"), { status: 404 });
  if (item.state === "active" && !item.managed) throw Object.assign(new Error(`${item.name} is already running outside DevHub${item.ports.length ? ` on port ${item.ports.join(", ")}` : ""}`), { status: 409 });
  let id = item.id;
  if (!id) {
    const d = discovered.find((x) => norm(x.path) === norm(projectPath));
    const p = config.addProject({ name: d.name, path: d.path, command: d.command, port: d.port, framework: d.framework, kind: d.kind, proxy: !!d.proxy, openPath: d.openPath || "/" });
    id = p.id;
  }
  const runtime = await pm.start(id);
  return { id, runtime };
};

/** Stop one project. External processes (started outside DevHub) are only stopped with force. */
const deactivate = async (projectPath, force = false) => {
  const item = findItem(projectPath);
  if (!item) throw Object.assign(new Error("Project not found"), { status: 404 });
  if (item.managed) return { stopped: true, runtime: await pm.stop(item.id) };
  if (!item.external) return { stopped: false };
  if (!force) throw Object.assign(new Error("This project was started outside DevHub. Confirm to stop its processes."), { status: 409, code: "external" });
  await Promise.all(item.pids.map((pid) => killTree(pid)));
  return { stopped: true, killed: item.pids };
};

const killTree = (pid) =>
  new Promise((resolve) => {
    if (IS_WIN) execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve());
    else {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        /* gone */
      }
      resolve();
    }
  });

module.exports = { rescan, view, list, activate, deactivate, resolveExternal };
