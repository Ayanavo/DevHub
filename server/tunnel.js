"use strict";
/**
 * Public links ("Share"): exposes a project on an https URL that opens from any network, through a tunnel CLI
 * already installed on this PC. Nothing is downloaded.
 *
 *   cloudflared  — preferred when installed: a free quick tunnel per project (https://<random>.trycloudflare.com),
 *                  no account needed, several projects at once.
 *   ngrok        — uses the account configured in ngrok.yml. One agent process is kept for DevHub and tunnels are
 *                  added / removed through its local API. A free ngrok account has a single dev domain, so only
 *                  one project can be shared at a time: sharing another replaces it.
 *
 * Frontends are shared through their monitoring proxy when it is on, so the dev server's host check is satisfied and
 * visitors' API calls, routes and errors are still recorded. Everything else is shared on its own port with the Host
 * header rewritten to localhost.
 */
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { DATA_DIR, getProject } = require("./config");
const { effectivePort } = require("./process-manager");
const { proxyInfo } = require("./proxy");
const { emit } = require("./store");

const IS_WIN = process.platform === "win32";
const NGROK_API_PORT = 4049; // DevHub's own ngrok agent API, so it never clashes with an ngrok you run yourself on 4040
const shares = new Map(); // projectId -> { status, url, provider, target, startedAt, error, child? }

// ---------------------------------------------------------------- helpers
const run = (cmd, args, timeout = 8000) =>
  new Promise((resolve) => execFile(cmd, args, { windowsHide: true, timeout }, (err, stdout, stderr) => resolve({ err, out: `${stdout || ""}${stderr || ""}` })));

const which = async (name) => {
  const { err, out } = await run(IS_WIN ? "where" : "which", [name]);
  if (err) return null;
  return out.split(/\r?\n/).map((s) => s.trim()).find((s) => s && (!IS_WIN || /\.exe$/i.test(s))) || null;
};

/** Which loopback address answers on this port (dev servers often listen on ::1 only). */
const loopbackFor = (port) =>
  new Promise((resolve) => {
    const tryHost = (hosts) => {
      if (!hosts.length) return resolve(null);
      const s = net.connect({ host: hosts[0], port, timeout: 800 });
      s.once("connect", () => (s.destroy(), resolve(hosts[0])));
      s.once("error", () => (s.destroy(), tryHost(hosts.slice(1))));
      s.once("timeout", () => (s.destroy(), tryHost(hosts.slice(1))));
    };
    tryHost(["127.0.0.1", "::1"]);
  });
const hostPort = (host, port) => (host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`);

const publicInfo = (s) => (s ? { status: s.status, url: s.url || null, provider: s.provider, target: s.target, startedAt: s.startedAt, error: s.error || null, note: s.note || null } : null);
const info = (projectId) => publicInfo(shares.get(projectId));
const update = (projectId, patch) => {
  const s = shares.get(projectId);
  if (!s) return;
  Object.assign(s, patch);
  emit("share", projectId, publicInfo(s));
};
const drop = (projectId, note) => {
  shares.delete(projectId);
  emit("share", projectId, note ? { status: "stopped", note } : null);
};

// ---------------------------------------------------------------- providers
let providerCache = null;
const providers = async (fresh = false) => {
  if (providerCache && !fresh) return providerCache;
  const [cloudflared, ngrok] = await Promise.all([which("cloudflared"), which("ngrok")]);
  const list = [];
  if (cloudflared) list.push({ id: "cloudflared", name: "Cloudflare quick tunnel", bin: cloudflared, ready: true, multi: true });
  if (ngrok) {
    const { out } = await run(ngrok, ["config", "check"]);
    const m = out.match(/Valid configuration file at (.+)/i);
    const cfg = m ? m[1].trim() : null;
    const hasToken = cfg && fs.existsSync(cfg) && /authtoken:\s*\S+/.test(fs.readFileSync(cfg, "utf8"));
    list.push({ id: "ngrok", name: "ngrok", bin: ngrok, config: cfg, ready: !!hasToken, multi: false, problem: hasToken ? null : "ngrok has no account token yet. Run: ngrok config add-authtoken <your token>" });
  }
  providerCache = list;
  return list;
};
const pickProvider = async () => {
  const list = await providers();
  return list.find((p) => p.ready) || null;
};
const providersView = async () => {
  const list = await providers(true);
  const active = list.find((p) => p.ready);
  return {
    available: !!active,
    provider: active ? { id: active.id, name: active.name, multi: active.multi } : null,
    problem: active ? null : list.find((p) => p.problem)?.problem || "No tunnel tool found. Install cloudflared (winget install Cloudflare.cloudflared) or ngrok, then try again.",
  };
};

// ---------------------------------------------------------------- ngrok (one agent, tunnels via its local API)
let ngrokAgent = null; // { child, ready: Promise, lastError }
const ngrokApi = async (method, p, body) => {
  const res = await fetch(`http://127.0.0.1:${NGROK_API_PORT}${p}`, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  if (!res.ok) throw new Error(friendlyNgrok([data?.msg, data?.details?.err].filter(Boolean).join(": ") || text) || `ngrok API ${res.status}`);
  return data;
};
const friendlyNgrok = (msg) => {
  const m = String(msg || "");
  if (/ERR_NGROK_108|simultaneous ngrok agent sessions/i.test(m)) return "ngrok is already running somewhere else on your account (another terminal or PC). Stop that ngrok, then share again.";
  if (/ERR_NGROK_4018|authtoken/i.test(m)) return "ngrok needs an account token. Run: ngrok config add-authtoken <your token>";
  if (/ERR_NGROK_334|already online/i.test(m)) return "Your ngrok domain is already in use by another ngrok session. Stop it, then share again.";
  return m.replace(/\s+/g, " ").trim().slice(0, 300);
};

const startNgrokAgent = (prov) => {
  if (ngrokAgent) return ngrokAgent.ready;
  const extra = path.join(DATA_DIR, "ngrok-devhub.yml");
  fs.writeFileSync(extra, `version: "3"\nagent:\n  web_addr: 127.0.0.1:${NGROK_API_PORT}\n`);
  const args = ["start", "--none", "--log", "stdout", "--log-format", "json"];
  if (prov.config) args.push("--config", prov.config);
  args.push("--config", extra);
  const child = spawn(prov.bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const agent = { child, lastError: null };
  const onLine = (line) => {
    try {
      const j = JSON.parse(line);
      if ((j.lvl === "eror" || j.lvl === "crit") && (j.err || j.msg)) agent.lastError = friendlyNgrok(j.err || j.msg);
      if (j.msg === "client session established") agent.session = true; // tunnels can only be added after this
    } catch {
      if (/ERR_NGROK/.test(line)) agent.lastError = friendlyNgrok(line);
    }
  };
  let buf = "";
  const logFile = path.join(DATA_DIR, "ngrok.log"); // ngrok's own log for troubleshooting, overwritten each start
  fs.writeFileSync(logFile, "");
  const feed = (c) => {
    fs.appendFile(logFile, c, () => {});
    buf += c;
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    lines.forEach(onLine);
  };
  child.stdout.on("data", feed);
  child.stderr.on("data", feed);
  child.on("exit", () => {
    if (ngrokAgent === agent) ngrokAgent = null;
    for (const [id, s] of shares) if (s.provider === "ngrok") update(id, { status: "error", url: null, error: agent.lastError || "ngrok stopped." });
  });
  child.on("error", (err) => (agent.lastError = err.message));
  agent.ready = (async () => {
    for (let i = 0; i < 80; i++) {
      if (agent.lastError) throw new Error(agent.lastError);
      if (child.exitCode !== null) throw new Error(agent.lastError || "ngrok exited right away.");
      if (agent.session) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(agent.lastError || "ngrok couldn't connect to its service in time. Check the internet connection.");
  })();
  ngrokAgent = agent;
  return agent.ready.catch((err) => {
    try {
      child.kill();
    } catch {
      /* gone */
    }
    if (ngrokAgent === agent) ngrokAgent = null;
    throw err;
  });
};
const stopNgrokAgentIfIdle = () => {
  if (!ngrokAgent || [...shares.values()].some((s) => s.provider === "ngrok" && (s.status === "online" || s.status === "starting"))) return;
  try {
    ngrokAgent.child.kill();
  } catch {
    /* gone */
  }
  ngrokAgent = null;
};
const tunnelName = (projectId) => `devhub-${projectId}`;

const shareNgrok = async (projectId, prov, addr) => {
  // A free account has one domain: replace whatever else DevHub is sharing through ngrok.
  for (const [id, s] of [...shares]) {
    if (id === projectId || s.provider !== "ngrok") continue;
    await ngrokApi("DELETE", `/api/tunnels/${tunnelName(id)}`).catch(() => {});
    const other = getProject(id);
    drop(id, `Replaced by ${getProject(projectId)?.name || "another project"} (ngrok shares one project at a time)`);
    if (other) console.log(`[devhub] share: ${other.name} replaced`);
  }
  await startNgrokAgent(prov);
  await ngrokApi("DELETE", `/api/tunnels/${tunnelName(projectId)}`).catch(() => {});
  const name = tunnelName(projectId);
  // Right after start the agent has no session with ngrok yet and answers "not yet ready": keep trying for ~20s.
  for (let i = 0; i < 80; i++) {
    if (ngrokAgent?.lastError) throw new Error(ngrokAgent.lastError);
    if (!ngrokAgent) throw new Error("ngrok stopped.");
    try {
      const t = await ngrokApi("POST", "/api/tunnels", { name, proto: "http", addr, host_header: "rewrite", inspect: false });
      if (t?.public_url) return t.public_url;
    } catch (err) {
      if (/already exists/i.test(err.message)) {
        const t = await ngrokApi("GET", `/api/tunnels/${name}`).catch(() => null);
        if (t?.public_url) return t.public_url;
      } else if (!/not yet ready/i.test(err.message)) throw new Error(ngrokAgent?.lastError || err.message);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("ngrok didn't open the link in time.");
};

// ---------------------------------------------------------------- cloudflared (one process per project)
const shareCloudflared = (projectId, prov, addr, hostHeader) =>
  new Promise((resolve, reject) => {
    const child = spawn(prov.bin, ["tunnel", "--no-autoupdate", "--url", `http://${addr}`, "--http-host-header", hostHeader], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const s = shares.get(projectId);
    if (s) s.child = child;
    let done = false;
    let tail = "";
    const timer = setTimeout(() => finish(new Error("cloudflared didn't report a link in time.")), 30000);
    const finish = (err, url) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) {
        try {
          child.kill();
        } catch {
          /* gone */
        }
        reject(err);
      } else resolve(url);
    };
    const feed = (c) => {
      const text = String(c);
      tail = (tail + text).slice(-2000);
      const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m) finish(null, m[0]);
    };
    child.stdout.on("data", feed);
    child.stderr.on("data", feed);
    child.on("error", (err) => finish(err));
    child.on("exit", (code) => {
      finish(new Error(`cloudflared exited (${code}). ${tail.split(/\r?\n/).filter((l) => /ERR|error/i.test(l)).pop() || ""}`.trim()));
      if (shares.get(projectId)?.child === child) update(projectId, { status: "error", url: null, error: "The tunnel closed." });
    });
  });

// ---------------------------------------------------------------- public API
/** Picks what to expose for a project: the monitoring proxy for frontends when it is on, else the project's own port. */
const targetFor = async (project) => {
  if (project.kind !== "backend" && project.proxy && project.proxyPort && proxyInfo(project.id).proxyActive) {
    return { port: project.proxyPort, host: "127.0.0.1", label: `monitoring proxy :${project.proxyPort}`, viaProxy: true };
  }
  const port = effectivePort(project);
  if (!port) throw Object.assign(new Error("This project has no port yet. Start it first, or set its port in Edit project."), { status: 409 });
  const host = await loopbackFor(port);
  if (!host) throw Object.assign(new Error(`Nothing is answering on port ${port}. Start the project first.`), { status: 409 });
  return { port, host, label: `port :${port}`, viaProxy: false };
};

const share = async (projectId) => {
  const project = getProject(projectId);
  if (!project) throw Object.assign(new Error("Project not found"), { status: 404 });
  const prov = await pickProvider();
  if (!prov) throw Object.assign(new Error((await providersView()).problem), { status: 409 });
  const existing = shares.get(projectId);
  if (existing && (existing.status === "online" || existing.status === "starting")) return publicInfo(existing);
  if (existing) await unshare(projectId, { quiet: true });

  const target = await targetFor(project);
  const addr = hostPort(target.host, target.port);
  shares.set(projectId, { status: "starting", url: null, provider: prov.id, target: target.label, startedAt: Date.now(), error: null });
  emit("share", projectId, info(projectId));
  try {
    const url = prov.id === "ngrok" ? await shareNgrok(projectId, prov, addr) : await shareCloudflared(projectId, prov, addr, `localhost:${target.port}`);
    update(projectId, { status: "online", url });
    console.log(`[devhub] share: ${project.name} → ${url} (${prov.id}, ${target.label})`);
  } catch (err) {
    update(projectId, { status: "error", url: null, error: err.message });
    if (prov.id === "ngrok") stopNgrokAgentIfIdle();
    throw Object.assign(new Error(err.message), { status: 502 });
  }
  return info(projectId);
};

const unshare = async (projectId, { quiet } = {}) => {
  const s = shares.get(projectId);
  if (!s) return null;
  if (s.provider === "ngrok" && ngrokAgent) await ngrokApi("DELETE", `/api/tunnels/${tunnelName(projectId)}`).catch(() => {});
  if (s.child) {
    try {
      s.child.kill();
    } catch {
      /* gone */
    }
  }
  shares.delete(projectId);
  if (!quiet) emit("share", projectId, null);
  stopNgrokAgentIfIdle();
  return null;
};

const stopAll = async () => {
  for (const id of [...shares.keys()]) await unshare(id, { quiet: true });
  stopNgrokAgentIfIdle();
};

module.exports = { share, unshare, info, stopAll, providersView };
