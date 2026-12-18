"use strict";
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { Ring, normalizeRoute, percentile, avg } = require("./util");
const { TELEMETRY_DIR, settings, readJsonFile, writeJsonFile } = require("./config");

/** Every live update goes through this bus; the SSE endpoint fans it out to dashboards. */
const bus = new EventEmitter();
bus.setMaxListeners(100);
const emit = (type, projectId, data) => bus.emit("event", { type, projectId, data, t: Date.now() });

const SESSION_TTL = 15000;

const RES_MAX = 16000; // characters of a response body kept per call (the agent caps at the same size)
const RES_KEEP = 300; // calls that keep their full response body

class Telemetry {
  constructor(projectId) {
    this.projectId = projectId;
    this.logs = new Ring(settings.retainLogLines);
    this.api = new Ring(settings.retainApiCalls);
    this.errors = new Ring(500);
    this.navs = new Ring(2000);
    this.vitals = new Ring(3000);
    this.samples = new Ring(900); // ~1h at 4s
    this.sessions = new Map();
    this.counters = { apiTotal: 0, apiErrors: 0, navTotal: 0, errorTotal: 0 };
    this.dirty = false;
    this.file = path.join(TELEMETRY_DIR, `${projectId}.json`);
    this.load();
  }

  load() {
    const data = readJsonFile(this.file, null);
    if (!data) return;
    this.api.load(data.api);
    this.errors.load(data.errors);
    this.navs.load(data.navs);
    this.vitals.load(data.vitals);
    this.samples.load(data.samples);
    this.logs.load(data.logs);
    Object.assign(this.counters, data.counters || {});
  }

  save() {
    if (!this.dirty) return;
    this.dirty = false;
    writeJsonFile(this.file, {
      api: this.api.toArray(),
      errors: this.errors.toArray(),
      navs: this.navs.toArray(),
      vitals: this.vitals.toArray(),
      samples: this.samples.toArray(),
      logs: this.logs.last(800),
      counters: this.counters,
    });
  }

  clear(kind) {
    const all = !kind || kind === "all";
    if (all || kind === "logs") this.logs.clear();
    if (all || kind === "api") {
      this.api.clear();
      this.counters.apiTotal = 0;
      this.counters.apiErrors = 0;
    }
    if (all || kind === "errors") {
      this.errors.clear();
      this.counters.errorTotal = 0;
    }
    if (all || kind === "pages") {
      this.navs.clear();
      this.vitals.clear();
      this.counters.navTotal = 0;
    }
    if (all || kind === "metrics") this.samples.clear();
    this.dirty = true;
  }

  addLog(stream, text) {
    const line = { t: Date.now(), s: stream, m: text };
    this.logs.push(line);
    return line;
  }

  addSample(sample) {
    this.samples.push(sample);
    this.dirty = true;
  }

  activeSessions() {
    const now = Date.now();
    const out = [];
    for (const [sid, s] of this.sessions) {
      if (now - s.lastSeen > SESSION_TTL) this.sessions.delete(sid);
      else out.push(s);
    }
    return out.sort((a, b) => b.lastSeen - a.lastSeen);
  }

  /** Accepts a batch of events from the in-page agent. */
  ingest(events, meta = {}) {
    if (!Array.isArray(events)) return 0;
    const ignore = meta.apiIgnore ? meta.apiIgnore.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean) : [];
    let n = 0;
    for (const e of events.slice(0, 500)) {
      if (!e || typeof e !== "object") continue;
      const t = Number(e.t) || Date.now();
      const sid = String(e.sid || "anon").slice(0, 40);
      const route = normalizeRoute(e.route);
      this.touchSession(sid, e, route, meta);
      switch (e.k) {
        case "api": {
          const url = String(e.url || "").slice(0, 2000);
          if (ignore.some((p) => url.includes(p))) break;
          const status = Number(e.status) || 0;
          const ok = status >= 200 && status < 400;
          const call = {
            t,
            sid,
            route,
            method: String(e.method || "GET").toUpperCase().slice(0, 10),
            url,
            status,
            ok,
            dur: Math.max(0, Math.round(Number(e.dur) || 0)),
            size: Number(e.size) || 0,
            type: e.type === "xhr" ? "xhr" : "fetch",
            err: e.err ? String(e.err).slice(0, 300) : undefined,
            req: e.req ? String(e.req).slice(0, 4000) : undefined,
            res: e.res != null && e.res !== "" ? String(e.res).slice(0, RES_MAX) : undefined,
            resLen: Number(e.resLen) || undefined,
            resCut: e.resCut ? true : undefined,
            ct: e.ct ? String(e.ct).slice(0, 120) : undefined,
          };
          this.api.push(call);
          // Full response bodies only for the newest calls; older ones keep a short excerpt of failures only.
          const items = this.api.items;
          const old = items[items.length - 1 - RES_KEEP];
          if (old?.res && !old.resTrimmed) {
            if (old.ok) delete old.res;
            else if (old.res.length > 2000) old.res = old.res.slice(0, 2000);
            old.resTrimmed = true;
          }
          this.counters.apiTotal++;
          if (!ok) this.counters.apiErrors++;
          emit("api", this.projectId, call);
          n++;
          break;
        }
        case "nav": {
          const nav = {
            t,
            sid,
            route,
            raw: String(e.to || "").slice(0, 500),
            from: normalizeRoute(e.from),
            type: String(e.type || "push").slice(0, 10),
            dur: Math.max(0, Math.round(Number(e.dur) || 0)),
          };
          this.navs.push(nav);
          this.counters.navTotal++;
          emit("nav", this.projectId, nav);
          n++;
          break;
        }
        case "vital": {
          const name = String(e.name || "").toUpperCase().slice(0, 12);
          const value = Number(e.value);
          if (!name || !Number.isFinite(value)) break;
          const v = { t, sid, route, name, value: Math.round(value * 1000) / 1000 };
          this.vitals.push(v);
          emit("vital", this.projectId, v);
          n++;
          break;
        }
        case "err": {
          const err = {
            t,
            sid,
            route,
            kind: String(e.kind || "error").slice(0, 12),
            msg: String(e.msg || "Unknown error").slice(0, 1000),
            stack: e.stack ? String(e.stack).slice(0, 4000) : undefined,
            src: e.src ? String(e.src).slice(0, 300) : undefined,
          };
          this.errors.push(err);
          this.counters.errorTotal++;
          emit("error", this.projectId, err);
          n++;
          break;
        }
        case "end":
          this.sessions.delete(sid);
          emit("sessions", this.projectId, this.activeSessions());
          break;
        default:
          break;
      }
    }
    if (n) this.dirty = true;
    return n;
  }

  touchSession(sid, e, route, meta) {
    let s = this.sessions.get(sid);
    const isNew = !s;
    if (!s) {
      s = { sid, startedAt: Date.now(), ua: "", ip: meta.ip || "", via: meta.via || "agent", apiCalls: 0, errors: 0, longTasks: 0, longTaskMs: 0 };
      this.sessions.set(sid, s);
    }
    s.lastSeen = Date.now();
    if (e.route) {
      if (s.route !== route) s.routeSince = Date.now();
      s.route = route;
      s.url = String(e.route).slice(0, 500);
    }
    if (e.ua) s.ua = String(e.ua).slice(0, 300);
    if (e.k === "api") s.apiCalls++;
    if (e.k === "err") s.errors++;
    if (e.k === "hb") {
      if (Number.isFinite(e.heap)) s.heap = e.heap;
      if (Number.isFinite(e.dom)) s.dom = e.dom;
      s.visible = e.vis !== false;
      s.longTasks += Number(e.lt) || 0;
      s.longTaskMs += Number(e.ltms) || 0;
      if (Number.isFinite(e.fps)) s.fps = e.fps;
    }
    if (isNew || e.k === "hb" || e.k === "nav") emit("sessions", this.projectId, this.activeSessions());
  }

  /** Per-route performance table, built from the retained navigations, vitals and API calls. */
  routeStats() {
    const map = new Map();
    const get = (route) => {
      let r = map.get(route);
      if (!r) {
        r = { route, views: 0, render: [], api: [], apiErrors: 0, errors: 0, vitals: {}, lastSeen: 0 };
        map.set(route, r);
      }
      return r;
    };
    for (const n of this.navs.toArray()) {
      const r = get(n.route);
      r.views++;
      if (n.dur) r.render.push(n.dur);
      r.lastSeen = Math.max(r.lastSeen, n.t);
    }
    for (const v of this.vitals.toArray()) {
      const r = get(v.route);
      (r.vitals[v.name] ||= []).push(v.value);
      r.lastSeen = Math.max(r.lastSeen, v.t);
    }
    for (const c of this.api.toArray()) {
      const r = get(c.route);
      r.api.push(c.dur);
      if (!c.ok) r.apiErrors++;
    }
    for (const e of this.errors.toArray()) get(e.route).errors++;
    const active = new Map();
    for (const s of this.activeSessions()) active.set(s.route, (active.get(s.route) || 0) + 1);

    return [...map.values()]
      .map((r) => {
        const vitals = {};
        for (const [name, values] of Object.entries(r.vitals)) vitals[name] = { p75: percentile(values, 75), n: values.length };
        return {
          route: r.route,
          views: r.views,
          renderAvg: avg(r.render),
          renderP75: percentile(r.render, 75),
          apiCount: r.api.length,
          apiAvg: avg(r.api),
          apiErrors: r.apiErrors,
          errors: r.errors,
          vitals,
          active: active.get(r.route) || 0,
          lastSeen: r.lastSeen,
        };
      })
      .sort((a, b) => b.lastSeen - a.lastSeen);
  }

  summary() {
    const now = Date.now();
    const lastMin = this.api.since(now - 60000);
    const recent = this.api.last(500);
    const vitalsP75 = {};
    const byName = {};
    for (const v of this.vitals.last(1500)) (byName[v.name] ||= []).push(v.value);
    for (const [k, vals] of Object.entries(byName)) vitalsP75[k] = percentile(vals, 75);
    return {
      apiTotal: this.counters.apiTotal,
      apiErrors: this.counters.apiErrors,
      apiPerMin: lastMin.length,
      apiAvg: avg(recent.map((c) => c.dur)),
      apiP95: percentile(
        recent.map((c) => c.dur),
        95,
      ),
      errorTotal: this.counters.errorTotal,
      navTotal: this.counters.navTotal,
      activeSessions: this.activeSessions().length,
      vitals: vitalsP75,
      lastActivity: Math.max(this.api.toArray().at(-1)?.t || 0, this.navs.toArray().at(-1)?.t || 0),
    };
  }
}

const telemetry = new Map();
const tel = (projectId) => {
  let t = telemetry.get(projectId);
  if (!t) {
    t = new Telemetry(projectId);
    telemetry.set(projectId, t);
  }
  return t;
};
const dropTelemetry = (projectId) => telemetry.delete(projectId);
const saveAll = () => {
  for (const t of telemetry.values()) {
    try {
      t.save();
    } catch (err) {
      console.error(`[devhub] could not save telemetry for ${t.projectId}:`, err.message);
    }
  }
};
setInterval(saveAll, 15000).unref();

module.exports = { bus, emit, tel, dropTelemetry, saveAll };
