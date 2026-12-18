"use strict";
/**
 * Finds runnable projects under a folder and suggests name, kind, command and port.
 *   frontend: Angular, React, Vite, Next, Vue, Ionic, React Native…
 *   backend:  ASP.NET Core (Sdk.Web), Node APIs (Express / Nest / Fastify / Koa), Django, FastAPI, Flask, Spring Boot
 * Read-only: it never writes into the folders it scans.
 */
const fs = require("node:fs");
const path = require("node:path");

const SKIP_DIRS = new Set(["node_modules", ".git", ".svn", ".vs", ".vscode", ".idea", "dist", "build", ".angular", ".next", ".nuxt", "coverage", "out", "www", "platforms", "plugins", "android", "ios", "bin", "obj", "packages", "target", "__pycache__", "venv", ".venv", "env", "TestResults"]);

const FRONTEND = [
  { key: "@ionic/angular", name: "Ionic", port: 8100, portFlag: "--port" },
  { key: "@ionic/react", name: "Ionic", port: 8100, portFlag: "--port" },
  { key: "@angular/core", name: "Angular", port: 4200, portFlag: "--port" },
  { key: "next", name: "Next.js", port: 3000, portFlag: "-p" },
  { key: "nuxt", name: "Nuxt", port: 3000, portFlag: "--port" },
  { key: "@sveltejs/kit", name: "SvelteKit", port: 5173, portFlag: "--port" },
  { key: "@remix-run/dev", name: "Remix", port: 5173, portFlag: "--port" },
  { key: "astro", name: "Astro", port: 4321, portFlag: "--port" },
  { key: "expo", name: "Expo", port: 8081, portFlag: "--port", noHtml: true },
  { key: "react-native", name: "React Native", port: 8081, portFlag: "--port", noHtml: true },
  { key: "react-scripts", name: "React (CRA)", port: 3000, portEnv: "PORT" },
  { key: "@vue/cli-service", name: "Vue CLI", port: 8080, portFlag: "--port" },
  { key: "vite", name: "Vite", port: 5173, portFlag: "--port" },
  { key: "webpack-dev-server", name: "Webpack", port: 8080, portFlag: "--port" },
  { key: "react", name: "React", port: 3000, portEnv: "PORT" },
  { key: "vue", name: "Vue", port: 5173, portFlag: "--port" },
  { key: "jquery", name: "jQuery", port: 8080, portFlag: "--port" },
];
const NODE_BACKEND = [
  { key: "@nestjs/core", name: "NestJS" },
  { key: "fastify", name: "Fastify" },
  { key: "koa", name: "Koa" },
  { key: "@hapi/hapi", name: "hapi" },
  { key: "express", name: "Express" },
];

const SELF = path.resolve(__dirname, "..").toLowerCase();

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch {
    return null;
  }
};
const readText = (file) => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};
const exists = (dir, f) => fs.existsSync(path.join(dir, f));

// ---------------------------------------------------------------- Node (frontend or API)
const detectNodePort = (dir, script, fallback) => {
  const m = String(script || "").match(/(?:--port[ =]|-p\s+|PORT=)(\d{2,5})/);
  if (m) return Number(m[1]);
  const angular = readJson(path.join(dir, "angular.json"));
  if (angular?.projects) {
    for (const proj of Object.values(angular.projects)) {
      const port = proj?.architect?.serve?.options?.port;
      if (port) return Number(port);
    }
  }
  const vite = ["vite.config.ts", "vite.config.js", "vite.config.mjs"].find((f) => exists(dir, f));
  if (vite) {
    const vm = readText(path.join(dir, vite)).match(/port\s*:\s*(\d{2,5})/);
    if (vm) return Number(vm[1]);
  }
  const envPort = readText(path.join(dir, ".env")).match(/^\s*PORT\s*=\s*(\d{2,5})/m);
  if (envPort) return Number(envPort[1]);
  return fallback;
};

const inspectNode = (dir) => {
  const pkg = readJson(path.join(dir, "package.json"));
  if (!pkg?.scripts) return null;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const fe = FRONTEND.find((f) => deps[f.key]);
  const be = !fe ? NODE_BACKEND.find((f) => deps[f.key]) : null;
  const scriptName = (be ? ["start:dev", "dev", "start", "serve"] : ["start", "dev", "serve"]).find((s) => pkg.scripts[s]);
  if (!scriptName) return null;
  const script = pkg.scripts[scriptName];
  const runner = exists(dir, "pnpm-lock.yaml") ? "pnpm" : exists(dir, "yarn.lock") ? "yarn" : "npm";
  const command = scriptName === "start" ? `${runner} start` : `${runner} run ${scriptName}`;
  const info = fe || be || { name: "Node", port: 3000 };
  return {
    kind: be ? "backend" : "frontend",
    name: pkg.name && !/^[.@]/.test(pkg.name) ? pkg.name : path.basename(dir),
    path: dir,
    command,
    script,
    framework: info.name,
    port: detectNodePort(dir, script, info.port || 3000),
    portFlag: be ? null : info.portFlag || null,
    portEnv: be ? "PORT" : info.portEnv || null,
    proxy: !be && !info.noHtml,
    openPath: "/",
    hasNodeModules: exists(dir, "node_modules"),
    runtime: "node",
  };
};

// ---------------------------------------------------------------- ASP.NET Core
const inspectDotnet = (dir) => {
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".csproj"));
  } catch {
    return null;
  }
  if (!files.length) return null;
  const base = path.basename(dir).toLowerCase();
  const pick = files.find((f) => f.slice(0, -7).toLowerCase() === base) || files.find((f) => !/backup|copy|\s-\s/i.test(f)) || files[0];
  const xml = readText(path.join(dir, pick));
  if (!/Sdk\s*=\s*"Microsoft\.NET\.Sdk\.Web"/i.test(xml)) return { library: true };
  const launch = readJson(path.join(dir, "Properties", "launchSettings.json"));
  const profiles = Object.entries(launch?.profiles || {}).filter(([, p]) => p?.commandName === "Project");
  const httpProfile = profiles.find(([name, p]) => /(^|;)http:\/\//.test(p.applicationUrl || "") && /^http$/i.test(name)) || profiles.find(([, p]) => /http:\/\//.test(p.applicationUrl || "")) || profiles[0];
  let port = 5000;
  let openPath = "/";
  let profileName = null;
  if (httpProfile) {
    const [name, prof] = httpProfile;
    profileName = name;
    const urls = String(prof.applicationUrl || "").split(";");
    const httpUrl = urls.find((u) => u.startsWith("http://")) || urls[0];
    const m = httpUrl && httpUrl.match(/:(\d{2,5})/);
    if (m) port = Number(m[1]);
    if (prof.launchUrl) openPath = `/${String(prof.launchUrl).replace(/^\/+/, "")}`;
  } else if (/Swashbuckle/i.test(xml)) openPath = "/swagger";
  const tfm = (xml.match(/<TargetFramework>([^<]+)</i) || [])[1] || "";
  const command = `dotnet run --project "${pick}"${profileName ? ` --launch-profile "${profileName}"` : ""}`;
  return {
    kind: "backend",
    name: pick.slice(0, -7),
    path: dir,
    command,
    script: command,
    framework: `ASP.NET Core${tfm ? ` (${tfm})` : ""}`,
    port,
    portUrls: true, // change port with --urls
    proxy: false,
    openPath,
    hasNodeModules: true,
    runtime: "dotnet",
  };
};

// ---------------------------------------------------------------- Python
const inspectPython = (dir) => {
  const reqs = (readText(path.join(dir, "requirements.txt")) + readText(path.join(dir, "pyproject.toml"))).toLowerCase();
  const py = process.platform === "win32" ? "python" : "python3";
  if (exists(dir, "manage.py")) return { kind: "backend", name: path.basename(dir), path: dir, command: `${py} manage.py runserver 8000`, script: "manage.py runserver", framework: "Django", port: 8000, portArgDjango: true, proxy: false, openPath: "/", hasNodeModules: true, runtime: "python" };
  if (/fastapi/.test(reqs)) {
    const entry = ["main.py", "app.py", "app/main.py"].find((f) => exists(dir, f));
    if (entry) {
      const mod = entry.replace(/\.py$/, "").replace(/\//g, ".");
      return { kind: "backend", name: path.basename(dir), path: dir, command: `uvicorn ${mod}:app --reload --port 8000`, script: "uvicorn", framework: "FastAPI", port: 8000, portFlag: "--port", proxy: false, openPath: "/docs", hasNodeModules: true, runtime: "python" };
    }
  }
  if (/flask/.test(reqs) && exists(dir, "app.py")) return { kind: "backend", name: path.basename(dir), path: dir, command: "flask run --port 5000", script: "flask run", framework: "Flask", port: 5000, portFlag: "--port", proxy: false, openPath: "/", hasNodeModules: true, runtime: "python" };
  return null;
};

// ---------------------------------------------------------------- Spring Boot
const inspectJava = (dir) => {
  const pom = readText(path.join(dir, "pom.xml"));
  const gradle = readText(path.join(dir, "build.gradle")) + readText(path.join(dir, "build.gradle.kts"));
  const isBoot = /spring-boot/.test(pom) || (/org\.springframework\.boot/.test(gradle) && !/com\.android/.test(gradle));
  if (!isBoot) return null;
  const props = readText(path.join(dir, "src/main/resources/application.properties"));
  const yml = readText(path.join(dir, "src/main/resources/application.yml"));
  const port = Number((props.match(/server\.port\s*=\s*(\d+)/) || yml.match(/port:\s*(\d+)/) || [])[1]) || 8080;
  const win = process.platform === "win32";
  const command = pom ? (exists(dir, "mvnw.cmd") || exists(dir, "mvnw") ? `${win ? "mvnw.cmd" : "./mvnw"} spring-boot:run` : "mvn spring-boot:run") : `${win ? "gradlew.bat" : "./gradlew"} bootRun`;
  return { kind: "backend", name: path.basename(dir), path: dir, command, script: command, framework: "Spring Boot", port, portEnv: "SERVER_PORT", proxy: false, openPath: "/", hasNodeModules: true, runtime: "java" };
};

/** Returns a project description, { library: true } for a non-runnable project folder, or null. */
const inspect = (dir) => inspectDotnet(dir) || inspectNode(dir) || inspectPython(dir) || inspectJava(dir);

const scan = (root, maxDepth = 2) => {
  if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw Object.assign(new Error("Folder not found"), { status: 400 });
  const absRoot = path.resolve(root);
  const found = [];
  const walk = (dir, depth) => {
    if (path.resolve(dir).toLowerCase() === SELF) return;
    const hit = inspect(dir);
    if (hit?.library) return; // class library folder: nothing runnable below
    if (hit) {
      const rel = path.relative(absRoot, dir) || path.basename(dir);
      found.push({ ...hit, folder: path.basename(dir), rel, group: rel.split(path.sep)[0] || path.basename(dir) });
      return; // don't descend into a project
    }
    if (depth >= maxDepth) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) walk(path.join(dir, e.name), depth + 1);
  };
  walk(absRoot, 0);
  return found.slice(0, 500);
};

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Folder suggestions for a path being typed: "D:\Ap" lists the folders in D:\ that start with "Ap",
 * "D:\Apps\" lists everything in D:\Apps. An empty input lists the drives (Windows) or "/".
 * Never throws: a missing or unreadable folder just gives no suggestions.
 */
const listDirs = (input, limit = 50) => {
  const raw = String(input || "").trim();
  const win = process.platform === "win32";
  if (!raw) {
    const roots = win ? [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => `${l}:\\`).filter(isDir) : ["/"];
    return { exists: false, entries: roots.map((p) => ({ name: p, path: p })) };
  }
  // "D" or "D:" → the drive root
  const text = win && /^[a-z]:?$/i.test(raw) ? `${raw[0]}:\\` : raw;
  const exists = path.isAbsolute(text) && isDir(text);
  const endsWithSep = /[\\/]$/.test(text);
  const parent = endsWithSep ? text : path.dirname(text);
  const prefix = endsWithSep ? "" : path.basename(text).toLowerCase();
  if (!path.isAbsolute(parent) || !isDir(parent)) return { exists, entries: [] };
  let dirents = [];
  try {
    dirents = fs.readdirSync(parent, { withFileTypes: true });
  } catch {
    return { exists, entries: [] };
  }
  const entries = dirents
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("$") && !SKIP_DIRS.has(e.name) && e.name.toLowerCase().startsWith(prefix))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }))
    .slice(0, limit)
    .map((e) => {
      const full = path.join(parent, e.name);
      return { name: e.name, path: full, project: fs.existsSync(path.join(full, "package.json")) };
    });
  return { exists, entries };
};

module.exports = { scan, inspect, listDirs };
