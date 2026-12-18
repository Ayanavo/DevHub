"use strict";
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, spawn } = require("node:child_process");

const config = require("./config");
const { settings, getProjects, getProject } = config;
const store = require("./store");
const pm = require("./process-manager");
const stats = require("./proc-stats");
const proxy = require("./proxy");
const { scan, listDirs } = require("./scanner");
const workspace = require("./workspace");
const terminal = require("./terminal");
const tunnel = require("./tunnel");
pm.setExternalResolver(workspace.resolveExternal);
const { readJson, sendJson } = require("./util");

const PUBLIC_DIR = path.join(config.ROOT, "public");
const VERSION = require("../package.json").version;

// CLI flags override saved settings for this run only: --port 4901 --remote
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const flagValue = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
if (flagValue("port")) settings.port = Number(flagValue("port"));
if (flag("remote")) settings.remote = true;

// ---------------------------------------------------------------- auth
const isLocal = (req) => {
  const a = req.socket.remoteAddress || "";
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
};
const cookieToken = (req) => {
  const m = (req.headers.cookie || "").match(/(?:^|;\s*)devhub_token=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};
const isAuthorized = (req, url) => isLocal(req) || [req.headers["x-devhub-token"], cookieToken(req), url.searchParams.get("token")].includes(settings.token);

const lanAddresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i.address);

// ---------------------------------------------------------------- views
const projectView = (p) => ({
  ...p,
  pinned: config.isPinned(p.path),
  runtime: { ...pm.publicRuntime(p), ...proxy.proxyInfo(p.id), share: tunnel.info(p.id) },
  summary: store.tel(p.id).summary(),
});

const stateView = (req) => ({
  version: VERSION,
  local: isLocal(req),
  settings: {
    port: settings.port,
    remote: settings.remote,
    proxyBasePort: settings.proxyBasePort,
    statsIntervalSec: settings.statsIntervalSec,
    retainApiCalls: settings.retainApiCalls,
    retainLogLines: settings.retainLogLines,
    token: isLocal(req) ? settings.token : undefined,
    lan: lanAddresses(),
    dataDir: isLocal(req) ? config.DATA_DIR : undefined,
    workspaceRoots: settings.workspaceRoots,
    pinned: settings.pinned || [],
  },
  system: stats.getSystem(),
  projects: getProjects().map(projectView),
});

// ---------------------------------------------------------------- SSE
const clients = new Set();
store.bus.on("event", (evt) => {
  const payload = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of clients) res.write(payload);
});
setInterval(() => {
  for (const res of clients) res.write(": ping\n\n");
}, 20000).unref();

// Periodic per-project summaries so cards stay fresh without the client recomputing everything
setInterval(() => {
  if (!clients.size) return;
  for (const p of getProjects()) store.emit("summary", p.id, store.tel(p.id).summary());
}, 3000).unref();

// ---------------------------------------------------------------- routing
const routes = [];
const route = (method, pattern, handler, opts = {}) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)"))}$`);
  routes.push({ method, re, keys, handler, ...opts });
};

const needProject = (params) => {
  const p = getProject(params.id);
  if (!p) throw Object.assign(new Error("Project not found"), { status: 404 });
  return p;
};
const localOnly = (req) => {
  if (!isLocal(req)) throw Object.assign(new Error("Only allowed from the DevHub machine itself"), { status: 403 });
};

route("GET", "/api/state", (req) => stateView(req));
route("GET", "/api/system", () => stats.getSystem());

route("POST", "/api/projects", async (req) => {
  localOnly(req);
  const p = config.addProject(await readJson(req));
  await proxy.syncProxies();
  store.emit("projects", null, null);
  return projectView(p);
});
route("PUT", "/api/projects/:id", async (req, params) => {
  localOnly(req);
  const before = needProject(params);
  const portChanged = before.port;
  const p = config.updateProject(params.id, await readJson(req));
  if (portChanged !== p.port) pm.rt(p.id).detectedPort = null;
  await proxy.syncProxies();
  store.emit("projects", null, null);
  return projectView(p);
});
route("DELETE", "/api/projects/:id", async (req, params) => {
  localOnly(req);
  needProject(params);
  await tunnel.unshare(params.id);
  await pm.forget(params.id);
  config.removeProject(params.id);
  store.dropTelemetry(params.id);
  await proxy.syncProxies();
  store.emit("projects", null, null);
  return { ok: true };
});

route("POST", "/api/projects/:id/start", (req, params) => (needProject(params), pm.start(params.id)));
route("POST", "/api/projects/:id/stop", (req, params) => (needProject(params), pm.stop(params.id)));
// Public link (tunnel). Only from this PC: it puts the app on the internet.
route("GET", "/api/share/providers", (req) => (localOnly(req), tunnel.providersView()));
route("POST", "/api/projects/:id/share", (req, params) => (localOnly(req), needProject(params), tunnel.share(params.id)));
route("POST", "/api/projects/:id/unshare", (req, params) => (localOnly(req), needProject(params), tunnel.unshare(params.id)));
route("POST", "/api/projects/:id/restart", (req, params) => (needProject(params), pm.restart(params.id)));
route("POST", "/api/start-all", async () => {
  const results = [];
  for (const p of getProjects()) {
    try {
      results.push({ id: p.id, ...(await pm.start(p.id)) });
    } catch (err) {
      results.push({ id: p.id, error: err.message });
    }
  }
  return results;
});

// ---------------------------------------------------------------- workspace (every project under the workspace folders)
route("GET", "/api/workspace", async () => {
  if (!workspace.view().lastScanAt) await workspace.rescan();
  return workspace.view();
});
route("POST", "/api/workspace/rescan", async () => {
  await workspace.rescan();
  return workspace.view();
});
route("POST", "/api/workspace/activate", async (req) => {
  const { path: projectPath } = await readJson(req);
  const out = await workspace.activate(projectPath);
  store.emit("projects", null, null);
  return out;
});
// Pin / unpin any project folder (registered or only found in the workspace)
// ---------------------------------------------------------------- terminal (run commands in a project folder; this machine only)
route("GET", "/api/terminal", (req, params, url) => (localOnly(req), terminal.view(terminal.session(url.searchParams.get("path")))));
route("POST", "/api/terminal/run", async (req) => {
  localOnly(req);
  const b = await readJson(req);
  return terminal.run(b.path, b.command, b.shell);
});
route("POST", "/api/terminal/input", async (req) => {
  localOnly(req);
  const b = await readJson(req);
  return terminal.input(b.path, b.runId, b.text);
});
route("POST", "/api/terminal/stop", async (req) => {
  localOnly(req);
  const b = await readJson(req);
  return terminal.stop(b.path, b.runId);
});
route("POST", "/api/terminal/clear", async (req) => (localOnly(req), terminal.clear((await readJson(req)).path)));
route("POST", "/api/terminal/shell", async (req) => {
  localOnly(req);
  const b = await readJson(req);
  return terminal.setShell(b.path, b.shell);
});
route("POST", "/api/terminal/open-external", async (req) => (localOnly(req), terminal.openExternal((await readJson(req)).path)));

route("POST", "/api/pins", async (req) => {
  const { path: projectPath, pinned } = await readJson(req);
  if (!projectPath) throw Object.assign(new Error("path is required"), { status: 400 });
  const list = config.setPinned(projectPath, !!pinned);
  store.emit("pins", null, { pinned: list });
  return { pinned: list };
});
route("POST", "/api/workspace/deactivate", async (req) => {
  const { path: projectPath, force } = await readJson(req);
  return workspace.deactivate(projectPath, !!force);
});
route("POST", "/api/stop-all", async () => (await pm.stopAll(), { ok: true }));

route("GET", "/api/projects/:id/logs", (req, params, url) => {
  needProject(params);
  const t = store.tel(params.id);
  const since = Number(url.searchParams.get("since")) || 0;
  return since ? t.logs.since(since) : t.logs.last(Number(url.searchParams.get("limit")) || 1500);
});
route("GET", "/api/projects/:id/api", (req, params, url) => (needProject(params), store.tel(params.id).api.last(Number(url.searchParams.get("limit")) || 1000)));
route("GET", "/api/projects/:id/errors", (req, params) => (needProject(params), store.tel(params.id).errors.last(500)));
route("GET", "/api/projects/:id/routes", (req, params) => (needProject(params), store.tel(params.id).routeStats()));
route("GET", "/api/projects/:id/navs", (req, params) => (needProject(params), store.tel(params.id).navs.last(500)));
route("GET", "/api/projects/:id/sessions", (req, params) => (needProject(params), store.tel(params.id).activeSessions()));
route("GET", "/api/projects/:id/metrics", (req, params) => {
  needProject(params);
  const t = store.tel(params.id);
  return { samples: t.samples.toArray(), vitals: t.vitals.last(1500), summary: t.summary() };
});
route("POST", "/api/projects/:id/clear", async (req, params) => {
  needProject(params);
  const { kind } = await readJson(req);
  store.tel(params.id).clear(kind);
  store.emit("cleared", params.id, { kind: kind || "all" });
  return { ok: true };
});
route("POST", "/api/projects/:id/open", async (req, params) => {
  localOnly(req);
  const p = needProject(params);
  const { target } = await readJson(req);
  if (target === "editor") {
    spawn("code", [p.path], { shell: true, detached: true, stdio: "ignore", windowsHide: true }).unref();
  } else {
    const cmd = process.platform === "win32" ? "explorer" : process.platform === "darwin" ? "open" : "xdg-open";
    execFile(cmd, [p.path], () => {});
  }
  return { ok: true };
});

route("POST", "/api/scan", async (req) => {
  localOnly(req);
  const { dir } = await readJson(req);
  const known = new Set(getProjects().map((p) => path.resolve(p.path).toLowerCase()));
  return scan(dir).map((c) => ({ ...c, registered: known.has(path.resolve(c.path).toLowerCase()) }));
});

// Folder autocomplete for the scan dialog: subfolders of the typed path that start with its last segment
route("POST", "/api/dirs", async (req) => {
  localOnly(req);
  const { path: input } = await readJson(req);
  return listDirs(input);
});

route("PUT", "/api/settings", async (req) => {
  localOnly(req);
  const body = await readJson(req);
  const prev = { port: settings.port, remote: settings.remote };
  const patch = {};
  if ("remote" in body) patch.remote = !!body.remote;
  if ("port" in body) patch.port = Math.min(65535, Math.max(1024, Number(body.port) || 4900));
  if ("proxyBasePort" in body) patch.proxyBasePort = Math.min(65000, Math.max(1024, Number(body.proxyBasePort) || 5200));
  if (Array.isArray(body.workspaceRoots)) {
    const wanted = body.workspaceRoots.map((r) => String(r).trim()).filter(Boolean);
    const missing = wanted.filter((r) => !fs.existsSync(r) || !fs.statSync(r).isDirectory());
    if (!wanted.length || missing.length) throw Object.assign(new Error(missing.length ? `Folder not found: ${missing.join(", ")}` : "Add at least one folder"), { status: 400 });
    patch.workspaceRoots = wanted.map((r) => path.resolve(r)).slice(0, 10);
  }
  if ("statsIntervalSec" in body) patch.statsIntervalSec = Math.min(60, Math.max(2, Number(body.statsIntervalSec) || 4));
  config.saveSettings(patch);
  if (patch.workspaceRoots) {
    workspace.rescan().catch(() => {});
    stats.restartSampler();
  }
  const rebind = prev.port !== settings.port || prev.remote !== settings.remote;
  if (rebind) setTimeout(() => listen().then(() => proxy.syncProxies()), 300);
  return { ok: true, rebind, url: `http://localhost:${settings.port}` };
});
route("POST", "/api/settings/token", (req) => (localOnly(req), { token: config.regenerateToken() }));

// Graceful stop for the desktop app (Windows can't send Ctrl+C to a hidden child process).
// Same as Ctrl+C: saves telemetry and stops the dev servers DevHub started.
route("POST", "/api/shutdown", (req) => {
  localOnly(req);
  setTimeout(() => shutdown("desktop app quit"), 50);
  return { ok: true };
});

// SSE stream
route("GET", "/api/events", (req, params, url, res) => {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.write(`retry: 2000\ndata: ${JSON.stringify({ type: "hello", t: Date.now() })}\n\n`);
  clients.add(res);
  req.on("close", () => clients.delete(res));
  return undefined;
}, { raw: true });

// Agent for projects that include the script by hand instead of using the proxy
route("GET", "/agent.js", (req, params, url, res) => {
  res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "Access-Control-Allow-Origin": "*" });
  res.end(proxy.agentSource());
}, { raw: true, public: true });
route("POST", "/ingest/:id", async (req, params, url, res) => {
  const p = getProject(params.id);
  if (!p) {
    res.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end();
    return;
  }
  try {
    const body = await readJson(req, 1024 * 1024);
    store.tel(p.id).ingest(body.events, { ip: req.socket.remoteAddress, via: "script", apiIgnore: p.apiIgnore });
    res.writeHead(204, { "Access-Control-Allow-Origin": "*" }).end();
  } catch (err) {
    res.writeHead(err.status || 400, { "Access-Control-Allow-Origin": "*" }).end();
  }
}, { raw: true, public: true });

// ---------------------------------------------------------------- static files
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const serveStatic = (req, res, url) => {
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return res.writeHead(403).end();
  fs.stat(file, (err, st) => {
    const target = !err && st.isFile() ? file : path.join(PUBLIC_DIR, "index.html");
    const ext = path.extname(target);
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": ext === ".html" ? "no-cache" : "no-cache" });
    fs.createReadStream(target).pipe(res);
  });
};

const loginPage = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>DevHub – sign in</title>
<style>body{font:15px system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:light-dark(#f4f5f9,#0b0d12);color:light-dark(#1b1f2a,#e7e9f0)}
form{background:light-dark(#fff,#141821);padding:28px;border-radius:14px;width:min(360px,calc(100vw - 32px));box-shadow:0 10px 40px #0002;box-sizing:border-box}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid light-dark(#d5d9e2,#2a3040);background:transparent;color:inherit;font:inherit;margin:12px 0}
button{width:100%;padding:10px;border:0;border-radius:8px;background:#6366f1;color:#fff;font:600 15px system-ui;cursor:pointer}p{opacity:.7;font-size:13px;margin:4px 0 0}</style></head>
<body><form method="get" action="/"><h2 style="margin:0">DevHub</h2><p>Enter the access token shown in DevHub → Settings on the host machine.</p><input name="token" type="password" placeholder="Access token" autocomplete="current-password" required autofocus><button>Open dashboard</button></form></body></html>`;

// ---------------------------------------------------------------- server
const handler = async (req, res) => {
  const url = new URL(req.url, "http://devhub.local");

  if (req.method === "OPTIONS" && url.pathname.startsWith("/ingest/")) {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" }).end();
    return;
  }

  const match = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
  if (!(match && match.public) && !isAuthorized(req, url)) {
    if (url.pathname.startsWith("/api/")) return sendJson(res, 401, { error: "Access token required" });
    res.writeHead(401, { "Content-Type": "text/html; charset=utf-8" }).end(loginPage);
    return;
  }
  // First visit with ?token=… → remember it in a cookie and drop it from the address bar.
  // Lax, not Strict: a link opened from another app (chat, the DevHub phone app) is a cross-site navigation,
  // and a Strict cookie wouldn't be sent after this redirect. Every GET is read-only; changes are POSTs.
  if (url.searchParams.get("token") === settings.token && !isLocal(req)) {
    res.writeHead(302, { "Set-Cookie": `devhub_token=${encodeURIComponent(settings.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`, Location: url.pathname }).end();
    return;
  }

  if (!match) {
    if (url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "Not found" });
    return serveStatic(req, res, url);
  }
  const m = url.pathname.match(match.re);
  const params = Object.fromEntries(match.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
  try {
    const out = await match.handler(req, params, url, res);
    if (!match.raw) sendJson(res, 200, out ?? { ok: true });
  } catch (err) {
    if (!res.headersSent) sendJson(res, err.status || 500, { error: err.message || "Server error" });
    if (!err.status) console.error("[devhub]", err);
  }
};

let server = null;
const listen = () =>
  new Promise((resolve, reject) => {
    const next = http.createServer(handler);
    next.keepAliveTimeout = 5000;
    const host = settings.remote ? "0.0.0.0" : "127.0.0.1";
    const startNew = () => {
      next.once("error", (err) => {
        console.error(`[devhub] cannot listen on ${host}:${settings.port}: ${err.message}`);
        reject(err);
      });
      next.listen(settings.port, host, () => {
        server = next;
        printBanner(host);
        resolve();
      });
    };
    if (server) {
      for (const res of clients) res.end();
      clients.clear();
      server.closeAllConnections?.();
      server.close(startNew);
    } else startNew();
  });

const printBanner = (host) => {
  const lines = [`\n  DevHub ${VERSION} is running`, `  ➜ Local:   http://localhost:${settings.port}`];
  if (host === "0.0.0.0") {
    for (const ip of lanAddresses()) lines.push(`  ➜ Network: http://${ip}:${settings.port}/?token=${settings.token}`);
  } else lines.push("  ➜ Network: off (enable Remote access in Settings or start with --remote)");
  console.log(lines.join("\n") + "\n");
};

const boot = async () => {
  await listen();
  await proxy.syncProxies();
  stats.startSampling();
  workspace.rescan().catch(() => {});
  for (const p of getProjects()) {
    if (p.autoStart) {
      pm.start(p.id).catch((err) => console.error(`[devhub] auto-start ${p.name}: ${err.message}`));
    }
  }
};

let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[devhub] ${signal}: stopping managed dev servers…`);
  // Last resort: whatever hangs below, the process still exits (the desktop app waits for the port to free up).
  setTimeout(() => {
    console.error("[devhub] shutdown took too long; exiting anyway");
    process.exit(0);
  }, 15000);
  const within = (ms, p) => Promise.race([Promise.resolve(p).catch((e) => console.error("[devhub] shutdown:", e.message)), new Promise((r) => setTimeout(r, ms))]);
  try {
    store.saveAll();
  } catch (e) {
    console.error("[devhub] shutdown: save failed:", e.message);
  }
  stats.stopSampling();
  await within(8000, Promise.all([pm.stopAll(), terminal.stopAll()]));
  await within(3000, tunnel.stopAll());
  await within(3000, proxy.closeAll());
  console.log("[devhub] stopped");
  process.exit(0);
};
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGHUP", () => shutdown("SIGHUP"));

boot().catch((err) => {
  console.error(err);
  process.exit(1);
});
