import { h, icon, openDialog, toast, confirmDialog } from "./ui.js";
import { api, state, loadState } from "./store.js";
import { folderAutocomplete, throttle } from "./folder-autocomplete.js";

const COLORS = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899", "#22c55e", "#3b82f6", "#ef4444", "#a855f7", "#06b6d4", "#84cc16"];

/** Labelled field; `ic` puts an icon inside the input (single-line inputs only). */
function field(label, input, { hint, ic, full = false, req = false, after } = {}) {
  const id = `f-${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  const control = ic ? h("div", { class: "with-icon" }, icon(ic), input) : input;
  return h(
    "div",
    { class: `field ${full ? "full" : ""}` },
    h("label", { for: id }, label, req ? h("span", { class: "req", "aria-hidden": "true" }, "*") : null),
    after ? h("div", { class: "with-btn" }, control, after) : control,
    hint ? h("span", { class: "hint" }, icon("info"), hint) : null,
  );
}

const section = (ic, label) => h("div", { class: "form-section" }, icon(ic), label);

function check(name, title, desc, checked) {
  return h("label", { class: "check" }, h("input", { type: "checkbox", name, checked: !!checked }), h("div", null, h("b", null, title), h("span", null, desc)));
}

/** Add or edit a project. Returns the saved project or null. */
export async function projectDialog(existing = null, preset = {}) {
  const p = { proxy: true, openPath: "/", color: COLORS[state.projects.length % COLORS.length], ...preset, ...(existing || {}) };
  const errorEl = h("div", { class: "form-error", role: "alert" });
  const inputs = {
    name: h("input", { class: "input", name: "name", required: true, value: p.name || "", placeholder: "SBL Manufacturing", autocomplete: "off" }),
    path: h("input", { class: "input", name: "path", required: true, value: p.path || "", placeholder: "D:\\Apps\\my-app", autocomplete: "off", spellcheck: false }),
    command: h("input", { class: "input mono", name: "command", required: true, value: p.command || "npm start", spellcheck: false }),
    port: h("input", { class: "input", name: "port", type: "number", min: 1, max: 65535, value: p.port || "", placeholder: "auto-detect" }),
    proxyPort: h("input", { class: "input", name: "proxyPort", type: "number", min: 1024, max: 65535, value: p.proxyPort || "", placeholder: "auto" }),
    kind: h("select", { class: "input select", name: "kind" }, h("option", { value: "frontend", selected: (p.kind || "frontend") === "frontend" }, "Frontend (web app)"), h("option", { value: "backend", selected: p.kind === "backend" }, "Backend (API / server)")),
    framework: h("input", { class: "input", name: "framework", value: p.framework || "", placeholder: "Angular, React, Vite…" }),
    openPath: h("input", { class: "input mono", name: "openPath", value: p.openPath || "/", spellcheck: false }),
    env: h("textarea", { class: "input", name: "env", rows: 3, placeholder: "NODE_OPTIONS=--max-old-space-size=4096", spellcheck: false }, p.env || ""),
    apiIgnore: h("textarea", { class: "input", name: "apiIgnore", rows: 2, placeholder: "One URL fragment per line, e.g. /signalr\n/health", spellcheck: false }, p.apiIgnore || ""),
  };

  const detectBtn = h("button", { type: "button", class: "btn", title: "Read package.json in this folder and fill the fields" }, icon("scan"), "Detect");
  detectBtn.addEventListener("click", async () => {
    const dir = inputs.path.value.trim();
    if (!dir) return inputs.path.focus();
    detectBtn.disabled = true;
    try {
      const found = await api("POST", "/api/scan", { dir });
      const hit = found.find((f) => f.path.toLowerCase() === dir.replace(/[\\/]+$/, "").toLowerCase()) || found[0];
      if (!hit) {
        errorEl.textContent = "No package.json with a start / dev script in that folder.";
        return;
      }
      errorEl.textContent = "";
      if (!inputs.name.value) inputs.name.value = hit.name;
      inputs.command.value = hit.command;
      inputs.port.value = hit.port || "";
      inputs.framework.value = hit.framework;
      inputs.kind.value = hit.kind || "frontend";
      if (hit.kind === "backend") proxyBox.querySelector("input").checked = false;
      if (hit.openPath && hit.openPath !== "/") inputs.openPath.value = hit.openPath;
      syncProxy();
      if (hit.path !== dir) inputs.path.value = hit.path;
      toast(`Detected ${hit.framework} · ${hit.command} · port ${hit.port}`, "info");
    } catch (err) {
      errorEl.textContent = err.message;
    } finally {
      detectBtn.disabled = false;
    }
  });

  const colorPicker = h(
    "div",
    { class: "colors", role: "radiogroup", "aria-label": "Accent color" },
    COLORS.map((c) => h("label", { style: { background: c, color: c }, title: c }, h("input", { type: "radio", name: "color", value: c, checked: p.color === c, "aria-label": c }))),
  );

  const proxyBox = check("proxy", "Monitoring proxy", "Serves the app on its own port with the DevHub agent injected — captures API calls, routes, vitals and errors with zero code changes.", p.proxy);
  const injectBox = check("inject", "Track the dev server port too", "Pages opened on the dev server's own port (e.g. localhost:4200) are recorded as well. Applies to Node dev servers DevHub starts; restart the project after changing it.", p.inject !== false);
  const syncProxy = () => (inputs.proxyPort.disabled = !proxyBox.querySelector("input").checked);
  proxyBox.querySelector("input").addEventListener("change", syncProxy);
  syncProxy();

  const body = h(
    "div",
    { class: "form" },
    section("folder", "Project"),
    field("Project folder", inputs.path, { ic: "folder", req: true, full: true, after: detectBtn, hint: "Absolute path to the folder with package.json. Detect fills in the rest." }),
    field("Display name", inputs.name, { ic: "box", req: true }),
    field("Framework", inputs.framework, { ic: "layers" }),
    field("Type", inputs.kind, { full: true, hint: "Backends skip the browser agent: no API-call, page or error tabs." }),

    section("terminal", "Run"),
    field("Start command", inputs.command, { ic: "terminal", req: true, full: true, hint: "Runs in the project folder through your shell." }),
    field("Dev server port", inputs.port, { ic: "hash", hint: "Empty = detect from console output." }),
    field("Open path", inputs.openPath, { ic: "route", hint: "Page the Open buttons go to." }),
    h("div", { class: "field full" }, h("div", { class: "row", style: { gap: "10px", alignItems: "stretch", flexWrap: "nowrap" } }, check("autoStart", "Start with DevHub", "Launch when DevHub starts", p.autoStart), check("autoRestart", "Restart on crash", "Up to 5 times in 2 minutes", p.autoRestart))),

    section("activity", "Monitoring"),
    h("div", { class: "field full" }, proxyBox),
    h("div", { class: "field full" }, injectBox),
    field("Proxy port", inputs.proxyPort, { ic: "hash", hint: "Monitored URL: http://localhost:<proxy port>" }),
    h("div", { class: "field" }),
    field("Ignore API calls containing", inputs.apiIgnore, { full: true, hint: "Hide noisy calls (polling, SignalR, health checks) from the API log." }),

    section("code", "Environment"),
    field("Environment variables", inputs.env, { full: true, hint: "KEY=value, one per line, added to the dev server's environment." }),

    section("grid", "Appearance"),
    h("div", { class: "field full" }, h("span", { class: "lbl" }, "Accent color"), colorPicker),
    h("div", { class: "field full" }, errorEl),
  );

  // Folder suggestions on the Project folder field; Enter runs Detect. Put the combobox where field() placed the input.
  {
    const holder = inputs.path.parentNode;
    const next = inputs.path.nextSibling;
    const pathAc = folderAutocomplete(inputs.path, { onEnter: (dir) => (dir ? detectBtn.click() : inputs.path.focus()) });
    holder.insertBefore(pathAc.el, next);
  }

  let saved = null;
  const submitBtn = h("button", { class: "btn primary", value: "save" }, icon(existing ? "check" : "plus"), existing ? "Save changes" : "Add project");
  const actions = [];
  if (existing) {
    actions.push(
      h(
        "button",
        {
          type: "button",
          class: "btn danger",
          onclick: async (e) => {
            const dlg = e.target.closest("dialog");
            if (!(await confirmDialog({ title: `Remove ${existing.name}?`, message: "DevHub stops the dev server (if it started it) and deletes this project's logs and telemetry. Your project files are not touched.", confirm: "Remove", danger: true }))) return;
            try {
              await api("DELETE", `/api/projects/${existing.id}`);
              toast(`Removed ${existing.name}`);
              saved = { removed: true };
              dlg.close("removed");
              await loadState();
              location.hash = "#/";
            } catch (err) {
              errorEl.textContent = err.message;
            }
          },
        },
        icon("trash"),
        "Remove",
      ),
      h("span", { class: "spacer" }),
    );
  }
  actions.push(h("button", { class: "btn", value: "cancel", formnovalidate: true }, "Cancel"), submitBtn);

  await openDialog({
    title: existing ? `Edit ${existing.name}` : "Add project",
    subtitle: existing ? "Change how DevHub runs and monitors this project" : "Register a local frontend project so DevHub can run and monitor it",
    headIcon: existing ? "edit" : "box",
    drawer: true,
    body,
    actions,
    onOpen(dlg) {
      (existing ? inputs.name : inputs.path).focus();
      const form = dlg.querySelector("form");
      form.addEventListener("submit", async (e) => {
        if (e.submitter?.value !== "save") return;
        e.preventDefault();
        const fd = new FormData(form);
        const payload = {
          name: fd.get("name"),
          path: fd.get("path"),
          command: fd.get("command"),
          port: fd.get("port"),
          proxyPort: fd.get("proxyPort"),
          proxy: fd.has("proxy"),
          inject: fd.has("inject"),
          framework: fd.get("framework"),
          openPath: fd.get("openPath"),
          env: fd.get("env"),
          apiIgnore: fd.get("apiIgnore"),
          autoStart: fd.has("autoStart"),
          autoRestart: fd.has("autoRestart"),
          color: fd.get("color") || p.color,
          kind: fd.get("kind"),
        };
        submitBtn.disabled = true;
        try {
          saved = existing ? await api("PUT", `/api/projects/${existing.id}`, payload) : await api("POST", "/api/projects", payload);
          toast(existing ? "Project saved" : `Added ${saved.name}`);
          dlg.close("save");
          await loadState();
        } catch (err) {
          errorEl.textContent = err.message;
        } finally {
          submitBtn.disabled = false;
        }
      });
    },
  });
  return saved;
}

/** Scan a folder for frontend projects and add the selected ones in one go. */
export async function scanDialog() {
  const remembered = (() => {
    try {
      return localStorage.getItem("devhub-scan-dir") || "";
    } catch {
      return "";
    }
  })();
  const dirInput = h("input", { class: "input", id: "scan-dir", name: "dir", value: remembered, placeholder: "D:\\Apps", spellcheck: false, autocomplete: "off" });
  const results = h("div", { class: "scan-list", hidden: true });
  const status = h("div", { class: "hint", style: { margin: "8px 0" } });
  const addBtn = h("button", { class: "btn primary", value: "add", disabled: true }, "Add selected");
  let found = [];

  const updateAdd = () => {
    const n = results.querySelectorAll("input:checked").length;
    addBtn.disabled = !n;
    addBtn.textContent = n ? `Add ${n} project${n > 1 ? "s" : ""}` : "Add selected";
  };

  // Only the newest scan may touch the list: a newer one aborts the older request, and a late answer is dropped.
  let ac = null; // folder autocomplete, set below
  let scanSeq = 0;
  let scanCtrl = null;
  let lastScanned = "";
  const norm = (d) => d.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

  const run = async (dir) => {
    if (!dir) return dirInput.focus();
    try {
      localStorage.setItem("devhub-scan-dir", dir);
    } catch {
      /* ignore */
    }
    scanCtrl?.abort();
    scanCtrl = new AbortController();
    const mine = ++scanSeq;
    lastScanned = norm(dir);
    status.textContent = "Scanning…";
    ac?.setBusy(true);
    try {
      const list = await api("POST", "/api/scan", { dir }, { signal: scanCtrl.signal });
      if (mine !== scanSeq) return;
      found = list;
      results.replaceChildren(
        ...found.map((f, i) =>
          h(
            "label",
            { class: `scan-item ${f.registered ? "disabled" : ""}` },
            h("input", { type: "checkbox", value: i, disabled: f.registered, onchange: updateAdd }),
            h(
              "div",
              { class: "grow" },
              h("div", { class: "row", style: { gap: "6px" } }, h("b", null, f.name), h("span", { class: "chip" }, f.framework), f.registered ? h("span", { class: "chip" }, "Already added") : null, !f.hasNodeModules ? h("span", { class: "chip", title: "Run npm install first" }, "no node_modules") : null),
              h("div", { class: "hint ellipsis mono" }, f.path),
            ),
            h("div", { class: "num muted", style: { textAlign: "right", fontSize: "12px" } }, h("div", { class: "mono" }, f.command), `port ${f.port}`),
          ),
        ),
      );
      results.hidden = !found.length;
      status.textContent = found.length ? `Found ${found.length} project${found.length > 1 ? "s" : ""}. Tick the ones to add.` : "No projects with a start / dev script found (searched 2 levels deep).";
      updateAdd();
    } catch (err) {
      if (mine !== scanSeq || err.name === "AbortError") return;
      found = [];
      results.replaceChildren();
      results.hidden = true;
      updateAdd();
      status.textContent = err.message === "Folder not found" ? `Folder not found: ${dir}` : err.message;
    } finally {
      if (mine === scanSeq) ac?.setBusy(false);
    }
  };

  // A fast run of folder changes starts at most one scan per second; the latest one always runs.
  const scanThrottled = throttle(run, 1000);
  const requestScan = (dir, { force = false } = {}) => {
    if (!dir || (!force && norm(dir) === lastScanned)) return;
    scanThrottled(dir);
  };

  ac = folderAutocomplete(dirInput, {
    onFolder: (dir) => requestScan(dir),
    onEnter: (dir) => (dir ? requestScan(dir, { force: true }) : dirInput.focus()),
  });

  await openDialog({
    title: "Scan folder for projects",
    subtitle: "Find package.json files with a start / dev script and add them in one go",
    headIcon: "scan",
    drawer: true,
    body: h("div", null, h("div", { class: "field" }, h("label", { for: "scan-dir" }, "Folder"), ac.el, h("span", { class: "hint" }, "Type or pick a folder: it is scanned for package.json files with a start / dev script, with suggested command and port.")), status, results),
    actions: [h("button", { class: "btn", value: "cancel" }, "Cancel"), addBtn],
    onOpen(dlg) {
      dirInput.focus();
      dirInput.setSelectionRange(dirInput.value.length, dirInput.value.length); // keep typing at the end of the remembered path
      if (remembered) requestScan(remembered);
      dlg.querySelector("form").addEventListener("submit", async (e) => {
        if (e.submitter?.value !== "add") return;
        e.preventDefault();
        addBtn.disabled = true;
        const picks = [...results.querySelectorAll("input:checked")].map((i) => found[+i.value]);
        let ok = 0;
        for (const f of picks) {
          try {
            await api("POST", "/api/projects", { name: f.name, path: f.path, command: f.command, port: f.port, framework: f.framework, kind: f.kind, proxy: !!f.proxy, openPath: f.openPath || "/" });
            ok++;
          } catch (err) {
            toast(`${f.name}: ${err.message}`, "bad", 5000);
          }
        }
        if (ok) toast(`Added ${ok} project${ok > 1 ? "s" : ""}`);
        await loadState();
        dlg.close("add");
      });
    },
  });
}
