"use strict";
/**
 * Per-project monitoring proxy.
 *   http://localhost:<proxyPort>  →  http://localhost:<devPort>
 * HTML responses get one <script src="/__devhub/agent.js"> tag injected, which reports
 * API calls, route changes, Web Vitals and errors back to DevHub. Nothing in the
 * project itself has to change. HMR WebSockets are tunnelled through untouched.
 */
const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const { getProjects, getProject, settings, ROOT } = require("./config");
const { effectivePort, rt } = require("./process-manager");
const { tel } = require("./store");
const { readJson } = require("./util");

const AGENT_FILE = path.join(ROOT, "agent", "devhub-agent.js");
const servers = new Map(); // projectId -> { server, port, host }

const agentSource = () => fs.readFileSync(AGENT_FILE, "utf8");

const HOP_HEADERS = ["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer"];

const injectTag = (html, projectId) => {
  const tag = `<script src="/__devhub/agent.js?p=${encodeURIComponent(projectId)}"></script>`;
  if (html.includes("/__devhub/agent.js") || html.includes("/agent.js?p=")) return html; // the dev server already added it (inject-preload.js)
  const m = html.match(/<head[^>]*>/i);
  if (m) return html.replace(m[0], `${m[0]}${tag}`);
  return tag + html;
};

const offlinePage = (project, port) => `<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">
<meta http-equiv="refresh" content="2"><title>${project.name} – waiting</title>
<style>body{font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0;background:light-dark(#f6f7fb,#0d0f14);color:light-dark(#1d2230,#e6e8ef)}
.c{text-align:center;max-width:420px}.d{width:10px;height:10px;border-radius:50%;background:#f59e0b;display:inline-block;margin-right:8px;animation:p 1s infinite alternate}
@keyframes p{to{opacity:.3}}small{opacity:.6}</style></head><body><div class="c"><h2><span class="d"></span>${project.name} is not responding</h2>
<p>Nothing is answering on port ${port || "?"} yet. Start it from DevHub — this page reloads by itself.</p><small>DevHub monitoring proxy</small></div></body></html>`;

const handleRequest = (projectId) => async (req, res) => {
  const project = getProject(projectId);
  if (!project) {
    res.writeHead(410).end("Project removed");
    return;
  }

  if (req.url.startsWith("/__devhub/agent.js")) {
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" });
    res.end(agentSource());
    return;
  }
  if (req.url.startsWith("/__devhub/collect")) {
    try {
      const body = await readJson(req, 1024 * 1024);
      tel(projectId).ingest(body.events, { ip: req.socket.remoteAddress, via: "proxy", apiIgnore: project.apiIgnore });
      res.writeHead(204).end();
    } catch (err) {
      res.writeHead(err.status || 400).end();
    }
    return;
  }

  const port = effectivePort(project);
  if (!port) {
    res.writeHead(503, { "Content-Type": "text/html; charset=utf-8" }).end(offlinePage(project, port));
    return;
  }

  const wantsHtml = req.method === "GET" && /text\/html/.test(req.headers.accept || "");
  const headers = { ...req.headers, host: `localhost:${port}` };
  if (wantsHtml) delete headers["accept-encoding"]; // need plain text to inject into
  for (const h of HOP_HEADERS) if (h !== "connection") delete headers[h];

  const upstream = http.request({ host: "localhost", port, method: req.method, path: req.url, headers, autoSelectFamily: true }, (up) => {
    const type = up.headers["content-type"] || "";
    const outHeaders = { ...up.headers };
    for (const h of HOP_HEADERS) delete outHeaders[h];
    // Point redirects that name the dev port back at the proxy
    if (outHeaders.location) outHeaders.location = outHeaders.location.replace(new RegExp(`(//(?:localhost|127\\.0\\.0\\.1)):${port}\\b`), `$1:${servers.get(projectId)?.port}`);

    if (wantsHtml && /text\/html/i.test(type) && !up.headers["content-encoding"] && up.statusCode !== 304) {
      const chunks = [];
      up.on("data", (c) => chunks.push(c));
      up.on("end", () => {
        const html = injectTag(Buffer.concat(chunks).toString("utf8"), projectId);
        delete outHeaders["content-length"];
        delete outHeaders["content-security-policy"]; // dev only: a strict CSP would block the agent's same-origin beacon in rare setups
        outHeaders["content-length"] = Buffer.byteLength(html);
        res.writeHead(up.statusCode, outHeaders);
        res.end(html);
      });
      return;
    }
    res.writeHead(up.statusCode, outHeaders);
    up.pipe(res);
  });

  upstream.on("error", () => {
    if (res.headersSent) return res.destroy();
    const body = wantsHtml ? offlinePage(project, port) : JSON.stringify({ error: "Dev server not reachable", port });
    res.writeHead(502, { "Content-Type": wantsHtml ? "text/html; charset=utf-8" : "application/json" }).end(body);
  });
  req.pipe(upstream);
};

/** Raw TCP tunnel for WebSocket upgrades (Vite / webpack HMR).
 *  Upgraded sockets leave the HTTP server's connection tracking, so each proxy keeps its own set to destroy on close;
 *  otherwise one open live-reload socket keeps server.close() (and DevHub's shutdown) waiting forever. */
const handleUpgrade = (projectId, tunnels) => (req, socket, head) => {
  const project = getProject(projectId);
  const port = project && effectivePort(project);
  if (!port) return socket.destroy();
  const upstream = net.connect({ port, host: "localhost", autoSelectFamily: true }, () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i];
      const value = name.toLowerCase() === "host" ? `localhost:${port}` : req.rawHeaders[i + 1];
      lines.push(`${name}: ${value}`);
    }
    upstream.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const kill = () => {
    upstream.destroy();
    socket.destroy();
  };
  tunnels.add(kill);
  socket.once("close", () => tunnels.delete(kill));
  upstream.on("error", kill);
  socket.on("error", kill);
};

const listenHost = () => (settings.remote ? "0.0.0.0" : "127.0.0.1");

const openProxy = (project) =>
  new Promise((resolve) => {
    const server = http.createServer(handleRequest(project.id));
    const tunnels = new Set();
    server.on("upgrade", handleUpgrade(project.id, tunnels));
    server.keepAliveTimeout = 5000;
    server.once("error", (err) => {
      rt(project.id).proxyError = err.code === "EADDRINUSE" ? `Proxy port ${project.proxyPort} is in use` : err.message;
      resolve(null);
    });
    server.listen(project.proxyPort, listenHost(), () => {
      rt(project.id).proxyError = null;
      servers.set(project.id, { server, tunnels, port: project.proxyPort, host: listenHost() });
      resolve(server);
    });
  });

const closeProxy = (projectId) =>
  new Promise((resolve) => {
    const entry = servers.get(projectId);
    servers.delete(projectId);
    if (!entry) return resolve();
    for (const kill of entry.tunnels) kill();
    entry.tunnels.clear();
    entry.server.closeAllConnections?.();
    entry.server.close(() => resolve());
    setTimeout(resolve, 2000).unref(); // never let one stuck socket block a restart or shutdown
  });

/** Bring proxies in line with the current project list (called on boot and after every edit). */
const syncProxies = async () => {
  const projects = getProjects();
  const wanted = new Map(projects.filter((p) => p.proxy && p.proxyPort).map((p) => [p.id, p]));
  for (const [projectId, entry] of [...servers]) {
    const p = wanted.get(projectId);
    if (!p || p.proxyPort !== entry.port || entry.host !== listenHost()) await closeProxy(projectId);
  }
  for (const p of wanted.values()) if (!servers.has(p.id)) await openProxy(p);
  for (const p of projects) if (!wanted.has(p.id)) rt(p.id).proxyError = null;
};

const proxyInfo = (projectId) => {
  const entry = servers.get(projectId);
  return { proxyActive: !!entry, proxyError: rt(projectId).proxyError || null };
};

const closeAll = () => Promise.all([...servers.keys()].map(closeProxy));

module.exports = { syncProxies, proxyInfo, closeAll, injectTag, agentSource };
