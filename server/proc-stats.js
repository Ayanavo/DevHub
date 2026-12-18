"use strict";
const os = require("node:os");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { getProjects, settings } = require("./config");
const { rt, effectivePort } = require("./process-manager");
const { tel, emit } = require("./store");

const IS_WIN = process.platform === "win32";
const CORES = os.cpus().length || 1;

let system = { cpu: 0, memUsed: 0, memTotal: os.totalmem(), load: os.loadavg(), cores: CORES, uptime: os.uptime(), platform: `${os.type()} ${os.release()}`, host: os.hostname() };
let prevCpu = null;

const sampleSystemCpu = () => {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    for (const v of Object.values(c.times)) total += v;
    idle += c.times.idle;
  }
  let pct = 0;
  if (prevCpu) {
    const dt = total - prevCpu.total;
    pct = dt > 0 ? (1 - (idle - prevCpu.idle) / dt) * 100 : 0;
  }
  prevCpu = { idle, total };
  return Math.max(0, Math.min(100, pct));
};

/**
 * One process snapshot → per-project CPU% and memory, summed over the whole process tree
 * (npm → node → ng serve → esbuild workers…), since the shell PID alone is meaningless.
 */
const prevProcCpu = new Map(); // pid -> { cpuTime(ms), at }

let snapshot = null;
const snapshotListeners = new Set();
const onSnapshot = (fn) => snapshotListeners.add(fn);
const getSnapshot = () => snapshot;

const applySnapshot = (procs, listenPairs) => {
  const now = Date.now();
  const listeners = new Map();
  for (const [port, pid] of listenPairs) if (!listeners.has(port)) listeners.set(port, pid);
  const children = new Map();
  const byPid = new Map();
  for (const p of procs) {
    byPid.set(p.pid, p);
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(p.pid);
  }
  const treeOf = (root) => {
    const out = [];
    const stack = [root];
    const seen = new Set();
    while (stack.length) {
      const pid = stack.pop();
      if (seen.has(pid) || !byPid.has(pid)) continue;
      seen.add(pid);
      out.push(byPid.get(pid));
      for (const c of children.get(pid) || []) stack.push(c);
    }
    return out;
  };

  const cpuPct = (p) => {
    if (p.pcpu != null) return p.pcpu; // ps already gives %
    const prev = prevProcCpu.get(p.pid);
    prevProcCpu.set(p.pid, { cpuTime: p.cpuMs, at: now });
    if (!prev || now <= prev.at) return 0;
    return Math.max(0, ((p.cpuMs - prev.cpuTime) / (now - prev.at) / CORES) * 100);
  };

  const live = new Set(procs.map((p) => p.pid));
  for (const pid of prevProcCpu.keys()) if (!live.has(pid)) prevProcCpu.delete(pid);

  for (const project of getProjects()) {
    const r = rt(project.id);
    let root = r.pid;
    if (!root && r.status === "external") {
      root = r.externalPid || listeners.get(effectivePort(project)) || null;
      r.externalPid = root;
    }
    if (!root) continue;
    const tree = treeOf(root);
    if (!tree.length) continue;
    let cpu = 0;
    let mem = 0;
    for (const p of tree) {
      cpu += cpuPct(p);
      mem += p.mem;
    }
    r.cpu = Math.round(cpu * 10) / 10;
    r.mem = mem;
    const sample = { t: now, cpu: r.cpu, mem, procs: tree.length };
    tel(project.id).addSample(sample);
    emit("sample", project.id, sample);
  }

  snapshot = { t: now, procs, byPid, children, listen: listenPairs };
  for (const fn of snapshotListeners) {
    try {
      fn(snapshot);
    } catch (err) {
      console.error("[devhub] snapshot listener:", err.message);
    }
  }
};

const tickSystem = () => {
  system = {
    ...system,
    cpu: Math.round(sampleSystemCpu() * 10) / 10,
    memUsed: os.totalmem() - os.freemem(),
    memTotal: os.totalmem(),
    load: os.loadavg(),
    uptime: os.uptime(),
  };
  emit("system", null, system);
};

// ---------- Windows: one long-lived PowerShell that streams a JSON snapshot each interval ----------
let ps = null;
const startWindowsSampler = () => {
  const interval = Math.max(2, Number(settings.statsIntervalSec) || 4);
  // PowerShell single-quoted literals: 'D:\Apps\' (quote doubled inside)
  // path.resolve turns "D:/Apps" into "D:\Apps" — executable paths are compared as Windows paths
  const rootsLiteral = (settings.workspaceRoots || []).map((r) => `'${path.resolve(String(r)).replace(/[\\/]+$/, "").replace(/'/g, "''")}\\'`).join(",") || "'?'";
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$roots = @(${rootsLiteral})
while ($true) {
  if (-not (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue)) { exit }  # DevHub was killed: don't linger
  $p = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime,Name,CommandLine,ExecutablePath |
    ForEach-Object {
      # command line only for dev runtimes and programs under the workspace folders (used to tell which project a process belongs to)
      $exe = [string]$_.ExecutablePath
      $keep = ($_.Name -match '^(node|dotnet|python[0-9.]*|pythonw|java|javaw|uvicorn|flask)[.]exe$')
      if (-not $keep -and $exe) { foreach ($r in $roots) { if ($exe.StartsWith($r, [StringComparison]::OrdinalIgnoreCase)) { $keep = $true; break } } }
      $base = @($_.ProcessId, $_.ParentProcessId, [int64]$_.WorkingSetSize, [int64](($_.KernelModeTime + $_.UserModeTime) / 10000), [string]$_.Name)
      if ($keep) { ,($base + @([string]$_.CommandLine, $exe)) } else { ,($base + @('', '')) }
    }
  $l = Get-NetTCPConnection -State Listen | ForEach-Object { ,@($_.LocalPort, $_.OwningProcess) }
  Write-Output ('@@' + (ConvertTo-Json -Compress -Depth 3 @{ p = @($p); l = @($l) }))
  Start-Sleep -Seconds ${interval}
}`;
  // -EncodedCommand (UTF-16LE base64): a multi-line loop piped through stdin would be run line by line and never loop
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  let buf = "";
  ps.stdout.setEncoding("utf8");
  ps.stdout.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("@@")) continue;
      try {
        const data = JSON.parse(line.slice(2));
        const procs = (data.p || []).map(([pid, ppid, mem, cpuMs, name, cmd, exe]) => ({ pid, ppid, mem, cpuMs, name: name || "", cmd: cmd || "", exe: exe || "" }));
        applySnapshot(procs, data.l || []);
      } catch {
        /* partial line; skip */
      }
    }
  });
  ps.on("exit", () => {
    ps = null;
    setTimeout(startWindowsSampler, 5000).unref();
  });
};

// ---------- macOS / Linux: ps (+ lsof for listening ports, optional) ----------
const unixTick = () => {
  execFile("ps", ["-A", "-ww", "-o", "pid=,ppid=,rss=,pcpu=,args="], { maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
    if (err) return;
    const procs = out
      .trim()
      .split("\n")
      .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s*(.*)$/))
      .filter(Boolean)
      .map(([, pid, ppid, rss, pcpu, args]) => ({ pid: +pid, ppid: +ppid, mem: +rss * 1024, pcpu: +pcpu, name: (args.split(" ")[0] || "").split("/").pop(), cmd: args, exe: "" }));
    execFile("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"], { maxBuffer: 4 * 1024 * 1024 }, (_e, lsofOut = "") => {
      const pairs = [];
      let pid = null;
      for (const line of String(lsofOut).split("\n")) {
        if (line.startsWith("p")) pid = +line.slice(1);
        else if (line.startsWith("n")) {
          const port = +line.split(":").pop();
          if (port) pairs.push([port, pid]);
        }
      }
      applySnapshot(procs, pairs);
    });
  });
};

const startSampling = () => {
  sampleSystemCpu();
  setInterval(tickSystem, 2000).unref();
  if (IS_WIN) startWindowsSampler();
  else setInterval(unixTick, Math.max(2, Number(settings.statsIntervalSec) || 4) * 1000).unref();
};

const stopSampling = () => {
  if (ps) {
    ps.removeAllListeners("exit");
    ps.kill();
  }
};

const getSystem = () => system;

/** Rebuild the PowerShell sampler (it bakes in the workspace folders); the exit handler starts a fresh one. */
const restartSampler = () => {
  if (ps) ps.kill();
};

module.exports = { startSampling, stopSampling, getSystem, getSnapshot, onSnapshot, restartSampler };
