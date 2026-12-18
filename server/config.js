"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { id } = require("./util");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = process.env.DEVHUB_DATA || path.join(ROOT, "data");
const TELEMETRY_DIR = path.join(DATA_DIR, "telemetry");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const PROJECTS_FILE = path.join(DATA_DIR, "projects.json");

fs.mkdirSync(TELEMETRY_DIR, { recursive: true });

const readJsonFile = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};

/** Write to a temp file then rename, so a crash mid-write never corrupts the file. */
const writeJsonFile = (file, data) => {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
};

const DEFAULT_SETTINGS = {
  port: 4900,
  remote: false, // false = listen on 127.0.0.1 only; true = all interfaces, token required for other devices
  proxyBasePort: 5200,
  statsIntervalSec: 4,
  retainApiCalls: 3000,
  retainLogLines: 3000,
  workspaceRoots: [path.dirname(ROOT)], // folders the Workspace page scans (default: the folder DevHub lives in)
  workspaceDepth: 5,
  pinned: [], // project folders pinned to the top (lower-case absolute paths)
};

const settings = { ...DEFAULT_SETTINGS, ...readJsonFile(SETTINGS_FILE, {}) };
if (!settings.token) settings.token = crypto.randomBytes(18).toString("base64url");
writeJsonFile(SETTINGS_FILE, settings);

const saveSettings = (patch) => {
  for (const key of Object.keys(DEFAULT_SETTINGS)) if (key in patch) settings[key] = patch[key];
  writeJsonFile(SETTINGS_FILE, settings);
  return settings;
};

const regenerateToken = () => {
  settings.token = crypto.randomBytes(18).toString("base64url");
  writeJsonFile(SETTINGS_FILE, settings);
  return settings.token;
};

const COLORS = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899", "#22c55e", "#3b82f6", "#ef4444", "#a855f7", "#06b6d4", "#84cc16"];

let projects = readJsonFile(PROJECTS_FILE, []);

const saveProjects = () => writeJsonFile(PROJECTS_FILE, projects);

const toInt = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 && n < 65536 ? n : null;
};

const sanitizeProject = (input, existing = {}) => {
  const p = { ...existing };
  if ("name" in input) p.name = String(input.name || "").trim().slice(0, 80);
  if ("path" in input) p.path = String(input.path || "").trim();
  if ("command" in input) p.command = String(input.command || "").trim();
  if ("port" in input) p.port = toInt(input.port);
  if ("proxyPort" in input) p.proxyPort = toInt(input.proxyPort);
  if ("proxy" in input) p.proxy = !!input.proxy;
  if ("inject" in input) p.inject = !!input.inject;
  if ("framework" in input) p.framework = String(input.framework || "").slice(0, 40);
  if ("env" in input) p.env = String(input.env || "").slice(0, 8000);
  if ("autoStart" in input) p.autoStart = !!input.autoStart;
  if ("autoRestart" in input) p.autoRestart = !!input.autoRestart;
  if ("color" in input && /^#[0-9a-f]{6}$/i.test(input.color)) p.color = input.color;
  if ("openPath" in input) p.openPath = String(input.openPath || "/").trim() || "/";
  if ("apiIgnore" in input) p.apiIgnore = String(input.apiIgnore || "").slice(0, 2000);
  if ("kind" in input) p.kind = input.kind === "backend" ? "backend" : "frontend";
  return p;
};

const nextProxyPort = () => {
  const used = new Set(projects.flatMap((p) => [p.proxyPort, p.port]).filter(Boolean));
  let port = settings.proxyBasePort;
  while (used.has(port) || port === settings.port) port++;
  return port;
};

const addProject = (input) => {
  const p = sanitizeProject(input, {
    id: id(8),
    proxy: true,
    inject: true,
    autoStart: false,
    autoRestart: false,
    openPath: "/",
    env: "",
    apiIgnore: "",
    color: COLORS[projects.length % COLORS.length],
    kind: "frontend",
    createdAt: Date.now(),
  });
  if (!p.name) throw Object.assign(new Error("Name is required"), { status: 400 });
  if (!p.path || !fs.existsSync(p.path)) throw Object.assign(new Error("Project folder does not exist"), { status: 400 });
  if (!p.command) throw Object.assign(new Error("Start command is required"), { status: 400 });
  if (p.proxy && !p.proxyPort) p.proxyPort = nextProxyPort();
  projects.push(p);
  saveProjects();
  return p;
};

const updateProject = (projectId, input) => {
  const idx = projects.findIndex((p) => p.id === projectId);
  if (idx < 0) throw Object.assign(new Error("Project not found"), { status: 404 });
  const p = sanitizeProject(input, projects[idx]);
  if (!p.name) throw Object.assign(new Error("Name is required"), { status: 400 });
  if (!p.path || !fs.existsSync(p.path)) throw Object.assign(new Error("Project folder does not exist"), { status: 400 });
  if (!p.command) throw Object.assign(new Error("Start command is required"), { status: 400 });
  if (p.proxy && !p.proxyPort) p.proxyPort = nextProxyPort();
  projects[idx] = p;
  saveProjects();
  return p;
};

const removeProject = (projectId) => {
  projects = projects.filter((p) => p.id !== projectId);
  saveProjects();
  try {
    fs.rmSync(path.join(TELEMETRY_DIR, `${projectId}.json`), { force: true });
  } catch {
    /* ignore */
  }
};

const pinKey = (p) => path.resolve(String(p || "")).toLowerCase().replace(/[\\/]+$/, "");
const isPinned = (p) => (settings.pinned || []).includes(pinKey(p));
const setPinned = (p, on) => {
  const key = pinKey(p);
  const list = (settings.pinned || []).filter((k) => k !== key);
  if (on) list.unshift(key); // newest pin first
  settings.pinned = list.slice(0, 200);
  writeJsonFile(SETTINGS_FILE, settings);
  return settings.pinned;
};

const getProjects = () => projects;
const getProject = (projectId) => projects.find((p) => p.id === projectId);

module.exports = {
  ROOT,
  DATA_DIR,
  TELEMETRY_DIR,
  settings,
  saveSettings,
  regenerateToken,
  getProjects,
  getProject,
  addProject,
  updateProject,
  removeProject,
  nextProxyPort,
  readJsonFile,
  writeJsonFile,
  pinKey,
  isPinned,
  setPinned,
};
