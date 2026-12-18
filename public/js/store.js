// Client state + server connection (REST for commands, Server-Sent Events for live updates).
import { toast } from "./ui.js";

export async function api(method, url, body, { signal } = {}) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
    signal,
  });
  if (res.status === 401) {
    location.reload();
    throw new Error("Access token required");
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

const listeners = new Map();
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
function fire(type, payload) {
  for (const fn of listeners.get(type) || []) {
    try {
      fn(payload);
    } catch (err) {
      console.error(err);
    }
  }
}

export const state = {
  ready: false,
  connected: false,
  local: true,
  version: "",
  settings: {},
  system: {},
  projects: [],
  samples: new Map(), // projectId -> last ~90 {t,cpu,mem}
};

export const project = (id) => state.projects.find((p) => p.id === id);

export async function loadState() {
  const data = await api("GET", "/api/state");
  state.local = data.local;
  state.version = data.version;
  state.settings = data.settings;
  state.system = data.system;
  state.projects = data.projects;
  state.ready = true;
  fire("state", state);
  // seed sparklines in the background so the first paint doesn't wait on N metric requests
  Promise.all(
    state.projects.map(async (p) => {
      if (state.samples.has(p.id)) return;
      try {
        const m = await api("GET", `/api/projects/${p.id}/metrics`);
        state.samples.set(p.id, m.samples.slice(-90));
      } catch {
        /* ignore */
      }
    }),
  ).then(() => fire("samples", null));
}

let es = null;
let reloadTimer = null;
export function connect() {
  es?.close();
  es = new EventSource("/api/events");
  es.onopen = () => {
    const wasDown = state.ready && !state.connected;
    state.connected = true;
    fire("connection", true);
    if (wasDown) loadState().catch(() => {});
  };
  es.onerror = () => {
    if (state.connected) {
      state.connected = false;
      fire("connection", false);
    }
  };
  es.onmessage = (msg) => {
    let evt;
    try {
      evt = JSON.parse(msg.data);
    } catch {
      return;
    }
    const p = evt.projectId ? project(evt.projectId) : null;
    switch (evt.type) {
      case "status":
        if (p) {
          const prev = p.runtime.status;
          Object.assign(p.runtime, evt.data);
          if (prev !== evt.data.status) {
            if (evt.data.status === "running" && prev === "starting") toast(`${p.name} is ready on :${evt.data.port}`);
            if (evt.data.status === "crashed") toast(`${p.name} crashed (exit ${evt.data.exitCode ?? "?"})`, "bad", 5000);
          }
        }
        break;
      case "sample":
        if (p) {
          p.runtime.cpu = evt.data.cpu;
          p.runtime.mem = evt.data.mem;
          const arr = state.samples.get(p.id) || [];
          arr.push(evt.data);
          if (arr.length > 90) arr.splice(0, arr.length - 90);
          state.samples.set(p.id, arr);
        }
        break;
      case "summary":
        if (p) p.summary = evt.data;
        break;
      case "share":
        if (p) {
          p.runtime.share = evt.data;
          fire("status", evt); // views already re-render project chrome on status
        }
        break;
      case "system":
        state.system = evt.data;
        break;
      case "pins":
        state.settings.pinned = evt.data.pinned;
        for (const p of state.projects) p.pinned = isPinned(p.path);
        break;
      case "projects":
        clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => loadState().catch(() => {}), 50);
        break;
      default:
        break;
    }
    fire(evt.type, evt);
    fire("*", evt);
  };
}

/** Wraps a start/stop/restart call with consistent feedback. */
export async function control(projectId, action) {
  const p = project(projectId);
  try {
    await api("POST", `/api/projects/${projectId}/${action}`);
    if (action === "start") toast(`Starting ${p?.name}…`, "info");
    if (action === "stop") toast(`Stopped ${p?.name}`);
    if (action === "restart") toast(`Restarting ${p?.name}…`, "info");
  } catch (err) {
    toast(err.message, "bad", 5000);
  }
}

export const proxyUrl = (p) => (p.proxy && p.proxyPort ? `http://${location.hostname}:${p.proxyPort}${p.openPath || "/"}` : null);
export const directUrl = (p) => (p.runtime.port ? `http://${location.hostname === "localhost" || location.hostname === "127.0.0.1" ? "localhost" : location.hostname}:${p.runtime.port}${p.openPath || "/"}` : null);
export const isUp = (p) => p.runtime.status === "running" || p.runtime.status === "external";
export const isBusy = (p) => p.runtime.status === "starting" || p.runtime.status === "stopping";

// ---------------------------------------------------------------- pins (by folder path, shared by every view and device)
// must match the server's key: absolute Windows path, backslashes, no trailing slash, lower-case
const pinKey = (p) =>
  String(p || "")
    .replace(/\//g, "\\")
    .replace(/\\+$/, "")
    .toLowerCase();
export const isPinned = (path) => (state.settings.pinned || []).includes(pinKey(path));
/** Pinned first (in pin order, newest first), then the original order. */
export const sortPinned = (items, getPath = (x) => x.path) => {
  const order = state.settings.pinned || [];
  const rank = (x) => {
    const i = order.indexOf(pinKey(getPath(x)));
    return i < 0 ? Infinity : i;
  };
  return items
    .map((x, i) => [x, i])
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([x]) => x);
};
export async function togglePin(path, name = "Project") {
  const next = !isPinned(path);
  try {
    const res = await api("POST", "/api/pins", { path, pinned: next });
    state.settings.pinned = res.pinned;
    for (const p of state.projects) p.pinned = isPinned(p.path);
    fire("pins", { data: res });
    toast(next ? `Pinned ${name}` : `Unpinned ${name}`);
  } catch (err) {
    toast(err.message, "bad");
  }
}
