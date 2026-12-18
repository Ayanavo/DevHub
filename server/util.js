"use strict";
const crypto = require("node:crypto");
const net = require("node:net");

/** Fixed-size ring buffer: O(1) push, oldest entries drop off. */
class Ring {
  constructor(size) {
    this.size = size;
    this.items = [];
  }
  push(item) {
    this.items.push(item);
    if (this.items.length > this.size) this.items.splice(0, this.items.length - this.size);
    return item;
  }
  toArray() {
    return this.items;
  }
  last(n) {
    return n >= this.items.length ? this.items.slice() : this.items.slice(this.items.length - n);
  }
  since(t, key = "t") {
    // items are time-ordered, so binary search for the first item newer than t
    let lo = 0;
    let hi = this.items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.items[mid][key] > t) hi = mid;
      else lo = mid + 1;
    }
    return this.items.slice(lo);
  }
  clear() {
    this.items = [];
  }
  load(arr) {
    this.items = Array.isArray(arr) ? arr.slice(-this.size) : [];
  }
  get length() {
    return this.items.length;
  }
}

const id = (len = 8) => crypto.randomBytes(len).toString("base64url").slice(0, len);

// eslint-disable-next-line no-control-regex
const ANSI = /[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[a-zA-Z\d]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-ntqry=><~]))/g;
const stripAnsi = (s) => s.replace(ANSI, "");

const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
};

const avg = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** "/orders/123/edit?x=1#y" -> "/orders/:id/edit" so stats group per page, not per record. */
const normalizeRoute = (input) => {
  if (!input) return "/";
  let path = String(input);
  try {
    if (/^https?:/i.test(path)) path = new URL(path).pathname;
  } catch {
    /* keep as-is */
  }
  path = path.split("?")[0].split("#")[0] || "/";
  const segs = path.split("/").map((s) => {
    if (!s) return s;
    if (/^\d+$/.test(s)) return ":id";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return ":id";
    if (/^[0-9a-f]{16,}$/i.test(s)) return ":id";
    return s;
  });
  let out = segs.join("/");
  if (out.length > 1 && out.endsWith("/")) out = out.slice(0, -1);
  return out || "/";
};

/** Resolves true when something accepts TCP connections on the port (IPv4 or IPv6 localhost). */
const isPortOpen = (port, timeout = 600) =>
  new Promise((resolve) => {
    if (!port) return resolve(false);
    const socket = net.connect({ port, host: "localhost", autoSelectFamily: true, timeout });
    const done = (v) => {
      socket.destroy();
      resolve(v);
    };
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });

const isPortFree = (port, host = "0.0.0.0") =>
  new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });

const readBody = (req, limit = 2 * 1024 * 1024) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const readJson = async (req, limit) => {
  const raw = await readBody(req, limit);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Invalid JSON body"), { status: 400 });
  }
};

const sendJson = (res, status, data, extraHeaders = {}) => {
  const body = JSON.stringify(data);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
  res.end(body);
};

const parseEnv = (text) => {
  const env = {};
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return env;
};

module.exports = { Ring, id, stripAnsi, percentile, avg, normalizeRoute, isPortOpen, isPortFree, readBody, readJson, sendJson, parseEnv };
