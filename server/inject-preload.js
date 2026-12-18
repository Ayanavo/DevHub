"use strict";
/**
 * Loaded into the Node dev servers DevHub starts (NODE_OPTIONS=--require …), so pages opened on the
 * dev server's own port (http://localhost:4200) are tracked too, not only pages opened through the
 * monitoring proxy. It adds one tag to full HTML page loads:
 *   <script src="http://<host>:<devhub port>/agent.js?p=<project>"></script>
 * The agent then reports to DevHub's /ingest endpoint. Scripts, styles, API responses and HMR traffic are
 * never touched, and nothing is written to the project. Dev only: DevHub sets this for frontend projects.
 *
 * Env (set by DevHub's process manager): DEVHUB_AGENT_PORT, DEVHUB_AGENT_PROJECT.
 */
(() => {
  const port = process.env.DEVHUB_AGENT_PORT;
  const project = process.env.DEVHUB_AGENT_PROJECT;
  if (!port || !project || global.__devhubPreload) return;
  global.__devhubPreload = true;

  const http = require("node:http");
  const https = require("node:https");

  // Hostname the browser used (localhost, or the PC's LAN IP from a phone) so the agent loads from the same machine.
  const hostOf = (req) => {
    const host = String(req.headers.host || "localhost");
    const m = host.match(/^\[[^\]]+\]|^[^:]+/);
    return m ? m[0] : "localhost";
  };
  const tagFor = (req) => `<script src="http://${hostOf(req)}:${port}/agent.js?p=${encodeURIComponent(project)}"></script>`;

  const inject = (html, tag) => {
    if (html.includes("/agent.js?p=")) return html; // already there (proxy, or added by hand)
    const m = html.match(/<head[^>]*>/i);
    if (m) return html.replace(m[0], m[0] + tag);
    if (/<html[\s>]/i.test(html) || /<!doctype html/i.test(html)) return tag + html;
    return html; // a fragment, not a page
  };

  const toBuffer = (chunk, encoding) => (Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk instanceof Uint8Array ? chunk : String(chunk), typeof encoding === "string" ? encoding : "utf8"));

  /** Buffers an HTML response, then sends it with the tag added. Anything else streams through unchanged. */
  const wrap = (req, res) => {
    const { write, end } = res;
    let mode = null; // null = undecided, "html" = buffering, "pass" = untouched
    const chunks = [];

    // writeHead(status, headers) would send the headers right away; fold it into setHeader so the length can still change.
    res.writeHead = function (status, reason, headers) {
      if (typeof reason === "object" && reason !== null) [headers, reason] = [reason, undefined];
      this.statusCode = status;
      if (typeof reason === "string") this.statusMessage = reason;
      if (Array.isArray(headers)) {
        for (let i = 0; i + 1 < headers.length; i += 2) this.setHeader(headers[i], headers[i + 1]);
      } else if (headers) {
        for (const [k, v] of Object.entries(headers)) if (v !== undefined) this.setHeader(k, v);
      }
      return this;
    };

    const decide = () => {
      if (mode) return;
      const type = String(res.getHeader("content-type") || "");
      const encoded = res.getHeader("content-encoding");
      mode = res.statusCode === 200 && /text\/html/i.test(type) && !encoded ? "html" : "pass";
      // Node's own write/end send the headers through this.writeHead(), so the real one must be back from here on.
      delete res.writeHead;
    };

    res.write = function (chunk, encoding, cb) {
      decide();
      if (mode === "pass") return write.apply(this, arguments);
      if (chunk != null) chunks.push(toBuffer(chunk, encoding));
      const done = typeof encoding === "function" ? encoding : cb;
      if (typeof done === "function") process.nextTick(done);
      return true;
    };

    res.end = function (chunk, encoding, cb) {
      decide();
      if (mode === "pass") return end.apply(this, arguments);
      if (typeof chunk === "function") [cb, chunk] = [chunk, undefined];
      else if (typeof encoding === "function") [cb, encoding] = [encoding, undefined];
      if (chunk != null) chunks.push(toBuffer(chunk, encoding));
      let body = Buffer.concat(chunks);
      try {
        body = Buffer.from(inject(body.toString("utf8"), tagFor(req)), "utf8");
      } catch {
        /* send the page unchanged */
      }
      if (!this.headersSent) {
        this.removeHeader("content-length");
        this.setHeader("content-length", body.length);
      }
      return end.call(this, body, cb);
    };
  };

  const patch = (Server) => {
    const emit = Server.prototype.emit;
    Server.prototype.emit = function (event, req, res) {
      if (event === "request" && req && res && req.method === "GET" && /text\/html/.test(req.headers.accept || "")) {
        delete req.headers["accept-encoding"]; // ask for plain HTML so the tag can be added
        try {
          wrap(req, res);
        } catch {
          /* never break the dev server */
        }
      }
      return emit.apply(this, arguments);
    };
  };
  patch(http.Server);
  if (https.Server.prototype.emit !== http.Server.prototype.emit) patch(https.Server);
})();
