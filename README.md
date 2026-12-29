<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="128" height="128" alt="DevHub logo">

# DevHub

**Mission control for the dev servers on your machine.**

Start, stop and monitor every frontend and backend you run locally, see what your app is doing (API calls, pages, Web Vitals, errors) without touching its code, and control it all from your phone.

[![Latest release](https://img.shields.io/github/v/release/Ayanavo/DevHub?style=flat-square&color=34d399&label=release)](https://github.com/Ayanavo/DevHub/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/Ayanavo/DevHub/total?style=flat-square&color=34d399)](https://github.com/Ayanavo/DevHub/releases)
[![Build](https://img.shields.io/github/actions/workflow/status/Ayanavo/DevHub/desktop-build.yml?style=flat-square&label=build)](https://github.com/Ayanavo/DevHub/actions/workflows/desktop-build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
![Node ≥ 20](https://img.shields.io/badge/node-%E2%89%A5%2020-339933?style=flat-square&logo=node.js&logoColor=white)
![Zero dependencies](https://img.shields.io/badge/dependencies-0-success?style=flat-square)

[**Download**](#download) · [Features](#features) · [Quick start](#quick-start) · [Phone app](#phone-app-android--ios) · [How it works](#how-monitoring-works) · [API](#api)

<br>

<img src="docs/screenshots/overview-dark.png" alt="DevHub dashboard: six projects, four running, with CPU, memory, API calls per minute and errors for each" width="100%">

</div>

<br>

## Why DevHub?

If you work on more than one app, you know the routine: five terminals, three of them running `ng serve` on ports you can't remember, one crashed an hour ago, and the API call that's slow on `/checkout` is buried somewhere in DevTools.

DevHub puts all of it in one place:

- 🚀 **One dashboard for every dev server.** Angular, React, Vite, Next.js, Vue, Svelte, Ionic, plus ASP.NET Core, Node, Django / FastAPI / Flask and Spring Boot backends. Start, stop, restart, or *Start all* in one click.
- 🔍 **Zero-config monitoring.** Every `fetch` / XHR, route change, Web Vital and JS error from the running app, without adding a single line to your code.
- 📊 **Real process stats.** CPU and memory summed over the whole process tree (`npm → node → ng serve → workers`), not just the top process.
- 📱 **A remote in your pocket.** Restart a stuck dev server from the couch with the Android / iOS companion app.
- 🪶 **Tiny and private.** A Node server with **zero npm dependencies** and no build step. Everything stays on your machine, and it works offline.

## Features

### Every project at a glance

Scan a folder and DevHub finds every runnable project, guesses its framework, start command and port, and keeps them in one table: status, uptime, CPU and memory sparklines, API calls per minute and errors. Pin the ones you use most; they lead the sidebar, the search and the <kbd>1</kbd>–<kbd>9</kbd> shortcuts.

<img src="docs/screenshots/project-overview.png" alt="A project's overview: uptime, CPU, memory, API calls, latency, failures and errors, with CPU and memory charts, open pages, latest errors and API calls" width="100%">

### API calls, without opening DevTools

Every request your app makes: method, status, URL, duration, size, the page that made it, the request body, and the response body when it fails. Latency per call, grouped by endpoint with average and p95, filterable, pausable and exportable.

<img src="docs/screenshots/api-calls.png" alt="API calls tab: totals, average, p95, failures, a latency bar chart and a filterable list of requests" width="100%">

### Pages, routes and Web Vitals

Which pages are open right now (live tabs), views and render time per route, LCP / FCP / CLS / INP / TTFB, API calls and errors per route, and the full navigation history.

<img src="docs/screenshots/pages-routes.png" alt="Pages and routes tab in light mode: live tabs, a per-route table with render times and Web Vitals, and navigation history" width="100%">

<table>
<tr>
<td width="50%"><img src="docs/screenshots/performance.png" alt="Performance tab: Web Vitals, CPU and memory of the process tree, API latency and process count over time"></td>
<td width="50%"><img src="docs/screenshots/console.png" alt="Console tab: live stdout and stderr of the dev server with filter, follow and save"></td>
</tr>
<tr>
<td><b>Performance.</b> Web Vitals with good / needs improvement / poor, plus CPU, memory, process count and API latency over time.</td>
<td><b>Console.</b> Live stdout / stderr with filter, stream switch, follow and save. A built-in <b>Terminal</b> tab runs commands in the project folder.</td>
</tr>
</table>

### The whole workspace

**Workspace** lists every frontend and backend under your code folders, grouped by product so a frontend and its API sit together, and shows which are running and who started them. *Activate* registers and starts a project. If its port is taken, DevHub picks the next free one and passes it to the dev server, so you never get stuck at Angular's *"use another port?"* prompt.

<img src="docs/screenshots/workspace.png" alt="Workspace page in light mode: projects grouped by folder, with type, framework, port, active state and Activate / Deactivate buttons" width="100%">

### Make it yours

Light and dark mode, and an accent colour picked from **any colour**: links, highlights, the glow inside primary buttons and the dark sidebar are all generated from it, with text contrast kept readable.

<img src="docs/screenshots/accent-picker.png" alt="Settings with DevHub's own colour picker open: a saturation square, hue slider, hex field, eyedropper and preset swatches, with the dashboard themed violet" width="100%">

<details>
<summary><b>Light mode</b></summary>
<br>
<img src="docs/screenshots/overview-light.png" alt="DevHub dashboard in light mode" width="100%">
</details>

## Download

| Platform | Download |
| --- | --- |
| **Windows** (x64) | [DevHub_1.0.2_x64-setup.exe](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_x64-setup.exe) |
| **Linux** (x64) | [AppImage](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_amd64.AppImage) · [.deb](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_amd64.deb) · [.rpm](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub-1.0.2-1.x86_64.rpm) |
| **macOS** (Apple Silicon) | [DevHub_1.0.2_aarch64.dmg](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_aarch64.dmg) |
| **macOS** (Intel) | [DevHub_1.0.2_x64.dmg](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_x64.dmg) |
| **Android** | Coming soon ([build it yourself](#phone-app-android--ios)) |
| **iOS** | Coming soon |

All versions: [Releases](https://github.com/Ayanavo/DevHub/releases). The desktop apps need [Node.js 20+](https://nodejs.org) on PATH (see [Desktop app](#desktop-app)).

<div align="center">
<img src="docs/screenshots/installer.png" alt="The Windows installer: a dark DevHub header, one page with the install location and a desktop shortcut option, and a finish page with Launch DevHub now" width="85%">
<br><sub>The Windows installer installs for your user only, so no admin rights are needed.</sub>
</div>

## Quick start

No installer needed. All you need is Node.js 20+:

```bash
git clone https://github.com/Ayanavo/DevHub.git
cd DevHub
npm start
```

Open <http://localhost:4900> and add projects with **Scan folder** (finds every `package.json` with a `start` / `dev` script and suggests the command and port) or **Add project**.

| Command | What it does |
| --- | --- |
| `npm start` | Dashboard on `127.0.0.1:4900` (this machine only) |
| `npm run start:remote` | Also reachable from other devices on your network (token required) |
| `node server/index.js --port 4901` | Different port for this run |
| `npm run dev` | Restarts the server when `server/` or `agent/` change |

Stopping DevHub with <kbd>Ctrl</kbd>+<kbd>C</kbd> also stops every dev server it started. Dev servers you started yourself are detected as **Running (external)** and monitored, but never killed.

## Phone app (Android / iOS)

<img src="docs/screenshots/phone.png" alt="The phone app: the connect screen asking for the PC address and access token, and the DevHub dashboard on a phone" width="46%" align="right">

DevHub can't run on a phone (it's a Node server that starts your dev servers), so the phone app is a remote for a PC running DevHub:

1. On the PC: *Settings → Remote access* → turn on **Allow other devices on the network**.
2. On the phone: open DevHub, enter one of the PC's addresses (`http://192.168.1.20:4900`; the port defaults to 4900) and the **Access token**, or paste a whole link from Settings, which holds both. *Connect* checks the PC and opens its dashboard.
3. Next launch it goes straight to that PC. To switch, use **Change PC** in the dashboard's Settings, or press Back.

Phone and PC must be on the same network (or a VPN). Anything a remote browser can't do (adding projects, changing settings), the phone can't do either.

<br clear="right">

<details>
<summary><b>Building the phone app</b></summary>

It's the same Tauri project. The mobile code is `src-tauri/src/lib.rs` + `mobile.rs`, the connect page is `src-tauri/mobile-ui/`, and the overrides are in `tauri.android.conf.json` / `tauri.ios.conf.json`. The desktop app is untouched.

```powershell
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; $env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.1.12297006"
npx tauri android build --apk --debug   # → src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk
npx tauri android dev                   # run on a connected phone / emulator
```

On Windows, `tauri android build` needs **Developer Mode** (Settings → System → For developers) because it symlinks the Rust library into the Android project. Without it, run `powershell -ExecutionPolicy Bypass -File scripts\android-apk.ps1`, which copies the library in instead and runs Gradle (arm64 phones + x86_64 emulators; add `-Release` for a release build).

You need Android Studio's SDK + NDK and JDK 17. The Android project lives in `src-tauri\gen\android` (package `dev.devhub.companion`; plain `http://` is allowed because DevHub serves http on the LAN). A release APK must be signed with your own key (see [Tauri: Android signing](https://v2.tauri.app/distribute/sign/android/)).

iOS needs a Mac with Xcode: `npx tauri ios init`, then `npx tauri ios dev`. The GitHub Actions workflow builds an unsigned iOS Simulator app; installing on a real iPhone needs an Apple developer account for signing.

</details>

## Desktop app

The desktop app is built with [Tauri v2](https://v2.tauri.app/): the same dashboard in its own window, plus a tray icon.

- **Tray:** closing the window keeps DevHub (and your dev servers) running. The tray icon shows "2 of 5 running" and has Overview / Workspace / Settings, Full screen, Start all / Stop all, Open in browser, Options (Start with Windows, keep running when closed, notifications) and Quit. It shows a notification when a project is ready or crashes.
- **Quit** (tray menu) stops the dev servers DevHub started, just like <kbd>Ctrl</kbd>+<kbd>C</kbd>. If the app attached to a server you started yourself, that server keeps running.
- **Full screen:** press <kbd>F11</kbd>, use the button in the top bar, or *Full screen* in the tray menu. The app remembers it for the next launch.
- **Server:** the app starts `node server/index.js` hidden and shows the dashboard when it answers. If a DevHub server is already running on the port (e.g. from `npm start`), it attaches to that one instead.
- **One window:** launching it again brings the existing window forward. Links that leave the dashboard (the monitored app, Swagger, etc.) open in your default browser.
- **Data:** installed, it keeps its data in `%LOCALAPPDATA%\DevHub\data` on Windows. Run from inside the repo, it uses the repo's `data/` folder like `npm start`.

<details>
<summary><b>Building the desktop app</b></summary>

```powershell
npm install            # once: installs the Tauri CLI (dev dependency only; the server stays dependency-free)
npm run desktop:dev    # run the app from source (debug build)
npm run desktop:build  # → src-tauri\target\release\DevHub.exe + installer in src-tauri\target\release\bundle\nsis\
npm run desktop:icons  # redraw the icon set and installer art from scripts\make-icon.js
```

Building needs [Rust](https://rustup.rs) and, on Windows, the Visual Studio C++ build tools with a Windows SDK (see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)). The installer's custom window is `src-tauri/installer/installer.nsi`. Window size, full screen and tray options live in `%LOCALAPPDATA%\DevHub\desktop.json`, and the server log in `%LOCALAPPDATA%\DevHub\server.log`.

</details>

## Workspace detection

**Workspace** (sidebar → Monitor, or <kbd>g</kbd> <kbd>w</kbd>) lists every runnable project under the workspace folders (default: the folder DevHub lives in; change it in *Settings → Workspace folders*).

| Detected as | How | Start command |
| --- | --- | --- |
| Frontend | `package.json` with Angular, Ionic, React, Next, Vite, Vue, Svelte, Astro, React Native… | `npm start` / `npm run dev` (yarn / pnpm if their lock file is there) |
| Backend · ASP.NET Core | `*.csproj` with `Sdk="Microsoft.NET.Sdk.Web"`; port and Swagger path from `Properties/launchSettings.json` | `dotnet run --project "X.csproj" --launch-profile "http"` |
| Backend · Node | `package.json` with Express / NestJS / Fastify / Koa / hapi and no frontend framework | `npm run start:dev` / `dev` / `start` |
| Backend · Python | `manage.py` (Django), FastAPI or Flask in requirements | `python manage.py runserver`, `uvicorn main:app`, `flask run` |
| Backend · Java | Spring Boot `pom.xml` / `build.gradle` | `mvn spring-boot:run` / `gradlew bootRun` |

Class libraries (`.Domain`, `.Logic`, …) are skipped. Scanning is read-only: nothing is written into your project folders.

<details>
<summary><b>Active / not active, activating, pinning</b></summary>

**Active / not active.** A project is *active* when one of its own processes is listening on a port: a process whose command line or executable is inside the project folder (for a globally installed `ng serve`, its workers from the project's `node_modules`). Port numbers alone aren't trusted, because many Angular apps share 4200. Active projects show who started them: *by DevHub* or *external* (with PID).

**Activate** registers the project in DevHub (first time only) and starts it. If its port is already taken by a different app, DevHub picks the next free port, passes it to the dev server (`-- --port N` for Angular / Vite, `--urls` for .NET, `PORT=` for Node / CRA, …) and saves it to the project.
**Deactivate** stops a project DevHub started. A project started elsewhere (a terminal, Visual Studio) is stopped only after you confirm.

**Pinning.** Click the pin next to any project name, or use *Pin to the top* in its ⋮ menu or on the project page. Pinned projects come first in the sidebar, the Overview table, global search and the <kbd>1</kbd>–<kbd>9</kbd> shortcuts. Pins are stored by folder on the server, so they work for projects you haven't activated yet and look the same on every device.

</details>

<details>
<summary><b>Terminal</b></summary>

Every project page has a **Terminal** tab, and any Workspace project (registered or not) has *Open terminal* in its ⋮ menu. Commands run in the project folder through Command Prompt or PowerShell (pick in the toolbar), and the output streams live.

- One-click suggestions come from the folder: `npm install` and every `package.json` script, `dotnet restore/build/test` for .NET, `pip install -r requirements.txt`, and `git status/pull/log` inside a repo.
- `cd sub-folder` sticks for later commands (`cd` alone goes back to the project folder). `cls` / `clear` clears the output.
- A running command shows *running · 12s* with **Stop** (or <kbd>Ctrl</kbd>+<kbd>C</kbd> on an empty prompt), plus an input line for prompts like `Proceed? (y/n)`. Finished commands show the exit code and duration, with *Run again* and *Copy output*.
- <kbd>↑</kbd> / <kbd>↓</kbd> go through command history. <kbd>Ctrl</kbd>+<kbd>L</kbd> clears.
- It isn't a full terminal emulator: full-screen or arrow-key programs (vim, interactive menus) need **Open in Windows Terminal**.
- **This machine only.** Remote devices can't run commands, since a shell is full access to the PC.

</details>

## How monitoring works

Each project gets a **monitoring proxy** port (5200, 5201, …):

```
browser ──► http://localhost:5200  (DevHub proxy) ──► http://localhost:4200  (your dev server)
```

The proxy passes everything through untouched (including the HMR WebSocket) and adds one tag to HTML pages: `<script src="/__devhub/agent.js?p=…">`. That agent reports API calls, route changes, Web Vitals, errors and a heartbeat back to DevHub through the same origin, so there's no CORS setup and no code change.

**Opening the dev server port directly is tracked too**, as long as DevHub started the dev server: for Node dev servers (Angular, Vite, Next, CRA…), DevHub loads `server/inject-preload.js` into the process (`NODE_OPTIONS=--require`), which adds the agent tag to full HTML page loads. A dev server you started yourself can't be changed, so open it through the proxy URL (the **Open** button) instead. No proxy wanted? Turn it off in *Edit project* and add the tag from *Settings → Monitoring without the proxy* to the app's `index.html` (dev only).

> **Privacy.** Request bodies are captured, response bodies only for failed calls, and calls whose URL contains `login`, `auth`, `token`, `password`, `secret` or `otp` are never captured with bodies. Everything stays in `data/` on your machine. Add noisy URLs (polling, SignalR, health checks) to *Ignore API calls containing* per project.

## Remote access

*Settings → Remote access* (or `npm run start:remote`) makes DevHub listen on all interfaces. Other devices open the **Network** link shown in Settings (`http://<lan-ip>:4900/?token=…`); the token is stored as a cookie for 30 days. Regenerate the token to sign every device out.

Remote devices can view everything and start / stop / restart projects. Adding, editing and removing projects and changing settings is only allowed on the DevHub machine itself, because a project's start command is a shell command. Windows may ask to allow Node.js through the firewall the first time.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>K</kbd> | Search projects and pages |
| <kbd>g</kbd> <kbd>o</kbd> · <kbd>g</kbd> <kbd>w</kbd> · <kbd>g</kbd> <kbd>s</kbd> | Overview · Workspace · Settings |
| <kbd>1</kbd> – <kbd>9</kbd> | Jump to project 1–9 (pinned first) |
| <kbd>F11</kbd> | Full screen (desktop app) |

## API

All endpoints are JSON; non-local callers send `x-devhub-token`.

<details>
<summary><b>Endpoints</b></summary>

| Method | Path | |
| --- | --- | --- |
| GET | `/api/state` | settings, system stats, projects with runtime + summary |
| GET | `/api/events` | Server-Sent Events: status, logs, api, nav, vital, error, sessions, sample, summary, system |
| POST | `/api/projects` · PUT/DELETE `/api/projects/:id` | manage projects (local only) |
| POST | `/api/projects/:id/start` · `/stop` · `/restart` | control a dev server |
| POST | `/api/start-all` · `/api/stop-all` | control all |
| GET | `/api/projects/:id/logs` · `/api` · `/routes` · `/navs` · `/sessions` · `/errors` · `/metrics` | telemetry |
| POST | `/api/projects/:id/clear` `{kind}` | `logs`, `api`, `pages`, `errors`, `metrics` or `all` |
| POST | `/api/scan` `{dir}` | find projects in a folder (local only) |
| GET | `/api/workspace` · POST `/api/workspace/rescan` | every project in the workspace folders, with active state |
| POST | `/api/workspace/activate` `{path}` | register if needed, then start |
| POST | `/api/workspace/deactivate` `{path, force}` | stop; `force` is required for processes started outside DevHub |
| POST | `/api/pins` `{path, pinned}` | pin / unpin a project folder |
| GET | `/api/terminal?path=` · POST `/api/terminal/run` `{path, command, shell}` · `/input` `{path, runId, text}` · `/stop` · `/clear` · `/shell` · `/open-external` | terminal (local only) |
| PUT | `/api/settings` · POST `/api/settings/token` | settings (local only) |

</details>

## Project layout

```
server/
  index.js            HTTP server, REST API, Server-Sent Events, auth, static files
  process-manager.js  spawn / stop (whole tree) / auto-restart, port & readiness detection
  proc-stats.js       CPU + memory per process tree (one long-lived PowerShell on Windows, ps on macOS/Linux)
  proxy.js            per-project monitoring proxy with agent injection and WebSocket tunnelling
  store.js            in-memory ring buffers + persistence, route aggregation, live event bus
  scanner.js          finds projects and guesses framework, command and port
  config.js           settings.json / projects.json in data/
agent/devhub-agent.js in-page agent (fetch/XHR, routing, vitals, errors, heartbeat)
public/               dashboard (vanilla ES modules, no framework, no CDN)
src-tauri/            desktop app (Tauri v2, Rust): window, tray, full screen, server host, installer;
                      also the phone app (lib.rs, mobile.rs, mobile-ui/, gen/android)
scripts/              icon and installer art, Android build helper
docs/                 README screenshots and the social preview image
data/                 settings, projects, telemetry (git-ignored)
```

## Limits

- A Node backend started by hand as `node index.js` (relative path, no project files in its command line) can't be tied to its folder, so it shows as *not active* until DevHub starts it.
- Running a .NET backend with `dotnet run` builds it, which writes to its `bin/` and `obj/` folders as usual.
- Ports: if several projects use the same dev port (many Angular apps default to 4200), give each its own port in *Edit project* and in the start command (`ng serve --port 4201`) or `PORT=` env, or run one at a time.
- Render time is measured as "route change → DOM stops changing for 120 ms", so it includes data loading that updates the page.
- `performance.memory` (JS heap) is Chromium-only; Safari / Firefox show `–`. INP and long tasks also need a Chromium-based browser.

## Contributing

Issues and pull requests are welcome. The server has no dependencies and the dashboard has no build step, so getting started takes one command:

```bash
npm run dev     # restarts the server when server/ or agent/ change; reload the browser for public/ changes
npm run check   # syntax-check the server and agent
```

If DevHub saves you a few terminal tabs, a ⭐ helps other developers find it.

## License

[MIT](LICENSE)
