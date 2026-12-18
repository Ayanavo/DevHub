# DevHub

A local control center for the frontend dev servers you run on this machine (Angular, React, Vite, Next, Vue, Ionic…).

- **Start / stop / restart** any project, from this PC or from your phone on the same network
- **Process stats**: CPU and memory summed over the whole process tree (`npm → node → ng serve → workers`), uptime, time-to-ready
- **Console**: live stdout / stderr with filter, stream switch, follow, save
- **API call log**: every `fetch` / `XMLHttpRequest` the app makes — method, status, URL, duration, size, page, request body, response body for failures, grouped by endpoint with avg / p95
- **Pages & routes**: which pages are open right now (live tabs), per-route views, render time, LCP / FCP / CLS / INP / TTFB, API calls and errors per route, navigation history
- **Performance**: Web Vitals with good / needs-improvement / poor split, CPU, memory, process count and API latency over time
- **Errors**: uncaught errors, unhandled rejections, `console.error`, failed resources — grouped by message with stack traces

Zero dependencies (Node ≥ 20 only), no build step, works offline.

## Download

| Platform | Download |
| --- | --- |
| Windows (x64) | [DevHub_1.0.2_x64-setup.exe](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_x64-setup.exe) |
| Linux (x64) | [AppImage](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_amd64.AppImage) · [.deb](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_amd64.deb) · [.rpm](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub-1.0.2-1.x86_64.rpm) |
| macOS (Apple Silicon) | [DevHub_1.0.2_aarch64.dmg](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_aarch64.dmg) |
| macOS (Intel) | [DevHub_1.0.2_x64.dmg](https://github.com/Ayanavo/DevHub/releases/latest/download/DevHub_1.0.2_x64.dmg) |
| Android | Coming soon |
| iOS | Coming soon |

All versions: [Releases](https://github.com/Ayanavo/DevHub/releases). The desktop apps need Node.js 20+ on PATH (see [Desktop app](#desktop-app-tauri)).

## Run it

```powershell
cd D:\Apps\DevHub
npm start
```

Open <http://localhost:4900>. Add projects with **Scan folder** (finds every `package.json` with a `start` / `dev` script and suggests command + port) or **Add project**.

| Command | What it does |
| --- | --- |
| `npm start` | Dashboard on `127.0.0.1:4900` (this machine only) |
| `npm run start:remote` | Also reachable from other devices on your network (token required) |
| `node server/index.js --port 4901` | Different port for this run |
| `npm run dev` | Restarts the server when `server/` or `agent/` change |

### Desktop app (Tauri)

The desktop app is built with [Tauri v2](https://v2.tauri.app/): the same dashboard in its own window (WebView2, the Edge engine built into Windows 10/11), plus a tray icon.

```powershell
npm install            # once: installs the Tauri CLI (dev dependency only; the server stays dependency-free)
npm run desktop:dev    # run the app from source (debug build)
npm run desktop:build  # → src-tauri\target\release\DevHub.exe + installer in src-tauri\target\release\bundle\nsis\
npm run desktop:icons  # redraw the icon set from scripts\make-icon.js
```

Building needs [Rust](https://rustup.rs) and the Visual Studio C++ build tools with a Windows SDK (see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)).

- **Full screen:** press <kbd>F11</kbd>, click the full screen button in the top bar, or use *Full screen* in the tray menu; <kbd>F11</kbd> again leaves it. The app remembers full screen for the next launch. In a normal browser the same button uses the browser's full screen mode.
- **Installer:** the NSIS installer installs for the current user (no admin rights) and includes the server and dashboard. Node.js 20+ must be on PATH, or put a `node\node.exe` next to `DevHub.exe`.
- **Server:** the app starts `node server\index.js` hidden and shows the dashboard when it answers. If a DevHub server is already running on the port (e.g. from `npm start`), it attaches to that one instead.
- **Tray:** closing the window keeps DevHub (and your dev servers) running. The tray icon shows "2 of 5 running" and has Overview / Workspace / Settings, Full screen, Start all / Stop all, Open in browser, Options (Start with Windows, keep running when closed, notifications) and Quit. It shows a Windows notification when a project is ready or crashes.
- **Quit** (tray menu) stops the dev servers DevHub started, just like <kbd>Ctrl</kbd>+<kbd>C</kbd>. If the app attached to a server you started yourself, that server keeps running.
- **One window:** launching it again brings the existing window forward. Links that leave the dashboard (the monitored app, Swagger, etc.) open in your default browser.
- **Data:** run from inside the repo (`desktop:dev`, or the exe in `src-tauri\target\`), it uses the repo's `data\` folder like `npm start`. Installed, it keeps its data in `%LOCALAPPDATA%\DevHub\data`. Window size, full screen and tray options live in `%LOCALAPPDATA%\DevHub\desktop.json`, and the server log in `%LOCALAPPDATA%\DevHub\server.log`.

Source: `src-tauri\` (Rust); `src-tauri\ui\` is the loading / error page shown before the server answers. The icon is drawn by `scripts\make-icon.js`.

Stopping DevHub with <kbd>Ctrl</kbd>+<kbd>C</kbd> also stops every dev server it started. Dev servers you started yourself are detected as **Running (external)** and monitored, but never killed.

## Workspace: every project in D:\Apps

**Workspace** (sidebar → Monitor, or `g w`) lists every runnable project under the workspace folders (default: the folder DevHub lives in, `D:\Apps`; change it in *Settings → Workspace folders*), grouped by top-level folder so a product's frontend and backend sit together.

| Detected as | How | Start command |
| --- | --- | --- |
| Frontend | `package.json` with Angular, Ionic, React, Next, Vite, Vue, Svelte, Astro, React Native… | `npm start` / `npm run dev` (yarn / pnpm if their lock file is there) |
| Backend · ASP.NET Core | `*.csproj` with `Sdk="Microsoft.NET.Sdk.Web"`; port and Swagger path from `Properties/launchSettings.json` | `dotnet run --project "X.csproj" --launch-profile "http"` |
| Backend · Node | `package.json` with Express / NestJS / Fastify / Koa / hapi and no frontend framework | `npm run start:dev` / `dev` / `start` |
| Backend · Python | `manage.py` (Django), FastAPI or Flask in requirements | `python manage.py runserver`, `uvicorn main:app`, `flask run` |
| Backend · Java | Spring Boot `pom.xml` / `build.gradle` | `mvn spring-boot:run` / `gradlew bootRun` |

Class libraries (`.Domain`, `.Logic`, …) are skipped. Scanning is read-only: nothing is written into your project folders.

**Active / not active.** A project is *active* when one of its own processes is listening on a port — a process whose command line or executable is inside the project folder (for a globally installed `ng serve`, its workers from the project's `node_modules`). Port numbers alone aren't trusted, because many Angular apps share 4200. Active projects show who started them: *by DevHub* or *external* (with PID).

**Activate** registers the project in DevHub (first time only) and starts it. If its port is already taken by a different app, DevHub picks the next free port, passes it to the dev server (`-- --port N` for Angular / Vite, `--urls` for .NET, `PORT=` for Node / CRA, …) and saves it to the project, so you don't get stuck at Angular's "use another port?" prompt.
**Deactivate** stops a project DevHub started. A project started elsewhere (a terminal, Visual Studio) is stopped only after you confirm.

**Pinning.** Click the pin next to any project name (it shows on hover; pinned ones stay visible), or use *Pin to the top* in its ⋮ menu or on the project page. Pinned projects come first in the sidebar, the Overview table, global search and the `1`–`9` shortcuts. On Workspace they get their own *Pinned* group at the top, and every list has a *Pinned* filter. Pins are stored by folder on the server, so they work for projects you haven't activated yet and look the same on every device and in the desktop app.

## Terminal

Every project page has a **Terminal** tab, and any Workspace project (registered or not) has *Open terminal* in its ⋮ menu (a side drawer). Commands run in the project folder through Command Prompt or PowerShell (pick in the toolbar), and the output streams live.

- One-click suggestions come from the folder: `npm install` and every `package.json` script, `dotnet restore/build/test` for .NET, `pip install -r requirements.txt`, and `git status/pull/log` inside a repo.
- `cd sub-folder` sticks for later commands (`cd` alone goes back to the project folder). `cls` / `clear` clears the output.
- A running command shows *running · 12s* with **Stop** (or press <kbd>Ctrl</kbd>+<kbd>C</kbd> on an empty prompt), plus an input line for prompts like `Proceed? (y/n)`. Finished commands show the exit code and duration, with *Run again* and *Copy output*.
- <kbd>↑</kbd> / <kbd>↓</kbd> go through command history (saved in this browser). <kbd>Ctrl</kbd>+<kbd>L</kbd> clears.
- Not a full terminal emulator: full-screen or arrow-key programs (vim, interactive menus) need **Open in Windows Terminal**, which opens Windows Terminal (or PowerShell) in that folder.
- **This machine only.** Remote devices can't run commands, since a shell is full access to the PC. Running commands are stopped when DevHub quits. The last 25 commands per folder are kept in memory until DevHub restarts.

## How monitoring works

Each project gets a **monitoring proxy** port (5200, 5201, …):

```
browser ──► http://localhost:5200  (DevHub proxy) ──► http://localhost:4200  (your dev server)
```

The proxy passes everything through untouched (including the HMR WebSocket) and adds one tag to HTML pages:
`<script src="/__devhub/agent.js?p=…">`. That agent reports API calls, route changes, Web Vitals, errors and a heartbeat back to DevHub through the same origin, so there are no CORS or code changes. **Opening the dev server port directly is tracked too**, as long as DevHub started the dev server. For Node dev servers (Angular, Vite, Next, CRA…), DevHub loads `server/inject-preload.js` into the process (`NODE_OPTIONS=--require`), which adds `<script src="http://localhost:4900/agent.js?p=…">` to full HTML page loads. Scripts, styles, API responses and HMR traffic pass through untouched. A dev server you started yourself (shown as *Running (external)*) can't be changed, so open it through the proxy URL (the **Open** button) instead. Turn this off per project with *Track the dev server port too* in *Edit project*; it applies from the next start.

No proxy wanted? Turn it off in *Edit project* and add the tag from *Settings → Monitoring without the proxy* to the app's `index.html` (dev only).

Privacy: request bodies are captured, response bodies only for failed calls, and calls whose URL contains `login`, `auth`, `token`, `password`, `secret` or `otp` are never captured with bodies. Everything stays in `data/` on this machine. Add noisy URLs (polling, SignalR, health checks) to *Ignore API calls containing* per project.

## Remote access

*Settings → Remote access* (or `npm run start:remote`) makes DevHub listen on all interfaces. Other devices open the **Network** link shown in Settings / the console (`http://<lan-ip>:4900/?token=…`); the token is stored as a cookie for 30 days. Regenerate the token to sign every device out.

Remote devices can view everything and start / stop / restart projects. Adding, editing, removing projects and changing settings is only allowed on the DevHub machine itself, because a project's start command is a shell command. Windows may ask to allow Node.js through the firewall the first time.

### Phone app (Android / iOS)

DevHub can't run on a phone (it's a Node server that starts your dev servers), so the phone app is a remote for a PC running DevHub:

1. On the PC: *Settings → Remote access* → turn on **Allow other devices on the network**.
2. On the phone: open DevHub, enter one of the PC's addresses (`http://192.168.1.20:4900`; the port defaults to 4900) and the **Access token** — or paste a whole link from Settings, which holds both. *Connect* checks the PC and opens its dashboard.
3. Next launch it goes straight to that PC. To switch, use **Change PC** in the dashboard's Settings, or press Back.

Phone and PC must be on the same network (or a VPN). Everything a remote browser can't do (adding projects, settings) the phone can't either.

Building (same Tauri project; mobile code is `src-tauri/src/lib.rs` + `mobile.rs`, the connect page `src-tauri/mobile-ui/`, overrides in `tauri.android.conf.json` / `tauri.ios.conf.json`; the desktop app is untouched):

```powershell
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"; $env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.1.12297006"
npx tauri android build --apk --debug   # → src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk
npx tauri android dev                   # run on a connected phone / emulator
```

On Windows, `tauri android build` needs **Developer Mode** (Settings → System → For developers) because it symlinks the Rust library into the Android project. Without it, run `powershell -ExecutionPolicy Bypass -File scripts\android-apk.ps1`, which copies the library in instead and runs Gradle (arm64 phones + x86_64 emulators; add `-Release` for a release build).

Needs Android Studio's SDK + NDK and JDK 17. The Android project lives in `src-tauri\gen\android` (package `dev.devhub.companion`; plain `http://` is allowed because DevHub serves http on the LAN). A release APK must be signed with your own key (see [Tauri: Android signing](https://v2.tauri.app/distribute/sign/android/)).

iOS needs a Mac with Xcode: `npx tauri ios init`, then `npx tauri ios dev`. The GitHub Actions workflow builds an unsigned iOS Simulator app; installing on a real iPhone needs an Apple developer account for signing.

## Files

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
src-tauri/            desktop app (Tauri v2, Rust): window, tray, full screen, server host; also the phone app (lib.rs, mobile.rs, mobile-ui/, gen/android)
scripts/make-icon.js  draws the DevHub icon (source for the Tauri icon set)
data/                 settings, projects, telemetry (git-ignored)
```

## API

All endpoints are JSON; non-local callers send `x-devhub-token`.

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

## Limits

- A Node backend started by hand as `node index.js` (relative path, no project files in its command line) can't be tied to its folder, so it shows as *not active* until DevHub starts it.
- Running a .NET backend with `dotnet run` builds it, which writes to its `bin/` and `obj/` folders as usual.

- Ports: if several projects use the same dev port (many Angular apps default to 4200), give each its own port in *Edit project* and in the start command (`ng serve --port 4201`) or `PORT=` env, or run one at a time.
- Render time is measured as "route change → DOM stops changing for 120 ms", so it includes data loading that updates the page.
- `performance.memory` (JS heap) is Chromium-only; Safari / Firefox show `–`.
- INP / long tasks need a Chromium-based browser.
