import { h, icon, cicon, clear, statusLabel, fmt, menuButton } from "./ui.js";
import { state, on, loadState, connect, project, sortPinned, isPinned } from "./store.js";
import { projectDialog, scanDialog } from "./dialogs.js";
import { fwGlyph } from "./fw.js";
import { initCursors } from "./cursors.js";
import * as overview from "./views/overview.js";
import * as projectView from "./views/project.js";
import * as settingsView from "./views/settings.js";
import * as workspaceView from "./views/workspace.js";

const $ = (id) => document.getElementById(id);
const appEl = document.querySelector(".app");
const viewEl = $("view");
const topbar = $("topbar");
let current = null;
let currentKey = "";
let navFilter = "";

// ---------------------------------------------------------------- router (#/, #/p/:id/:tab, #/settings)
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (parts[0] === "p" && parts[1]) return { name: "project", id: parts[1], tab: parts[2] || "overview" };
  if (parts[0] === "settings") return { name: "settings" };
  if (parts[0] === "workspace") return { name: "workspace" };
  return { name: "overview" };
}

function render() {
  if (!state.ready) return;
  const r = parseHash();
  const key = r.name === "project" ? `project:${r.id}` : r.name;
  appEl.classList.remove("nav-open");
  renderNav(r);
  if (key === currentKey && current?.setTab && r.tab) {
    current.setTab(r.tab);
    markEntering();
    return;
  }
  current?.destroy?.();
  clear(viewEl);
  currentKey = key;
  const head = h("header", { class: "page-head" });
  const body = h("div");
  viewEl.append(head, body);
  const ctx = { el: body, head, params: r };
  if (r.name === "project") {
    if (!project(r.id)) {
      location.hash = "#/";
      return;
    }
    current = projectView.mount(ctx);
  } else if (r.name === "settings") current = settingsView.mount(ctx);
  else if (r.name === "workspace") current = workspaceView.mount(ctx);
  else current = overview.mount(ctx);
  document.getElementById("view").scrollTo(0, 0);
  markEntering();
}

// ---------------------------------------------------------------- motion
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let enterTimer = null;
/** Cards, panels and rows of a freshly opened page or tab fade in once (CSS: .content.entering). Live refreshes later do not animate. */
function markEntering() {
  if (reducedMotion.matches) return;
  viewEl.classList.remove("entering");
  void viewEl.offsetWidth; // restart the animations
  viewEl.classList.add("entering");
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => viewEl.classList.remove("entering"), 900);
}
/** Route changes cross-fade the content area (View Transitions; instant where unsupported or with reduced motion). */
function navigate() {
  // a drawer or dialog belongs to the page it was opened on
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  if (!document.startViewTransition || reducedMotion.matches || !state.ready) return render();
  document.startViewTransition(render);
}

// ---------------------------------------------------------------- top bar (global search, alerts, theme, host)
function renderTopbar() {
  const input = h("input", { type: "search", placeholder: "Search projects and pages…", "aria-label": "Search projects and pages", autocomplete: "off", role: "combobox", "aria-expanded": "false", "aria-controls": "search-results" });
  const results = h("div", { class: "search-results", id: "search-results", role: "listbox", hidden: true });
  let active = 0;
  let items = [];

  const candidates = () => {
    const out = [
      { label: "Overview", sub: "Dashboard", href: "#/", icon: "dashboard" },
      { label: "Workspace", sub: "All projects in the workspace folders", href: "#/workspace", icon: "folder" },
      { label: "Settings", sub: "Remote access, token, theme", href: "#/settings", icon: "settings" },
    ];
    for (const p of sortPinned(state.projects)) {
      out.push({ label: p.name, sub: `${statusLabel[p.runtime.status]}${p.runtime.port ? ` · :${p.runtime.port}` : ""}`, href: `#/p/${p.id}`, icon: "box", color: p.color });
      for (const [tab, name] of [
        ["console", "Console"],
        ["api", "API calls"],
        ["pages", "Pages & routes"],
        ["performance", "Performance"],
        ["errors", "Errors"],
      ])
        out.push({ label: `${p.name} › ${name}`, sub: "", href: `#/p/${p.id}/${tab}`, icon: "chevron", quiet: true });
    }
    return out;
  };
  const show = () => {
    const q = input.value.trim().toLowerCase();
    items = candidates().filter((c) => (q ? c.label.toLowerCase().includes(q) : !c.quiet)).slice(0, 12);
    active = 0;
    results.replaceChildren(
      ...(items.length
        ? items.map((c, i) =>
            h(
              "a",
              { href: c.href, role: "option", class: i === active ? "active" : "", onmousedown: (e) => e.preventDefault(), onclick: () => close() },
              c.color ? h("span", { class: "dot", style: { background: c.color } }) : icon(c.icon),
              c.label,
              c.sub ? h("span", { class: "sub" }, c.sub) : null,
            ),
          )
        : [h("div", { class: "none" }, "No matches")]),
    );
    results.hidden = false;
    input.setAttribute("aria-expanded", "true");
  };
  const close = () => {
    results.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.value = "";
    input.blur();
  };
  input.addEventListener("focus", show);
  input.addEventListener("input", show);
  input.addEventListener("blur", () => setTimeout(() => (results.hidden = true), 120));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") return close();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % Math.max(1, items.length);
      [...results.children].forEach((el, i) => el.classList.toggle("active", i === active));
      results.children[active]?.scrollIntoView({ block: "nearest" });
    }
    if (e.key === "Enter" && items[active]) {
      e.preventDefault();
      location.hash = items[active].href;
      close();
    }
  });

  const bell = h("button", { class: "btn ghost icon", "aria-label": "Alerts", title: "Alerts" }, icon("bell"));
  const bellWrap = h("span");
  const renderBell = () => {
    const crashed = state.projects.filter((p) => p.runtime.status === "crashed");
    const errs = state.projects.filter((p) => p.summary?.errorTotal);
    bell.querySelector(".badge")?.remove();
    const n = crashed.length + errs.length;
    if (n) bell.append(h("span", { class: "badge" }, n));
    const itemsList = [
      ...crashed.map((p) => ({ label: `${p.name} crashed — open console`, icon: "alert", danger: true, run: () => (location.hash = `#/p/${p.id}/console`) })),
      ...errs.map((p) => ({ label: `${p.name}: ${p.summary.errorTotal} JS error${p.summary.errorTotal > 1 ? "s" : ""}`, icon: "alert", run: () => (location.hash = `#/p/${p.id}/errors`) })),
    ];
    bellWrap.replaceChildren(menuButton(bell, itemsList.length ? itemsList : [{ label: "No alerts — all good", icon: "check", run: () => {} }]));
  };

  const themeBtn = h(
    "button",
    { class: "btn ghost icon theme-toggle", onclick: toggleTheme, title: "Toggle light / dark" },
    h("span", { class: "to-dark" }, icon("moon"), h("span", { class: "sr-only" }, "Switch to dark theme")),
    h("span", { class: "to-light" }, icon("sun"), h("span", { class: "sr-only" }, "Switch to light theme")),
  );
  const helpBtn = h("a", { class: "btn ghost icon", href: "#/settings", title: "Help & shortcuts", "aria-label": "Help and shortcuts" }, icon("help"));

  // Full screen: the desktop app (Tauri) toggles its window; a browser uses the Fullscreen API. F11 works in both.
  const desktop = window.devhubDesktop;
  const fsBtn = h("button", { class: "btn ghost icon", onclick: () => (desktop ? desktop.toggleFullscreen() : document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})) });
  const renderFs = (on) => {
    fsBtn.replaceChildren(icon(on ? "minimize" : "maximize"));
    fsBtn.title = on ? "Exit full screen (F11)" : "Full screen (F11)";
    fsBtn.setAttribute("aria-label", on ? "Exit full screen" : "Full screen");
  };
  renderFs(false);
  if (desktop) {
    desktop.isFullscreen().then(renderFs, () => {});
    window.addEventListener("devhub-fullscreen", (e) => renderFs(!!e.detail));
  } else {
    document.addEventListener("fullscreenchange", () => renderFs(!!document.fullscreenElement));
  }

  const host = state.system.host || "localhost";
  topbar.replaceChildren(
    h("button", { class: "btn ghost icon menu-btn", "aria-label": "Open navigation", onclick: () => appEl.classList.toggle("nav-open") }, icon("menu")),
    h("div", { class: "top-search" }, icon("search"), input, h("kbd", null, "Ctrl K"), results),
    h("div", { class: "spacer" }),
    h("div", { class: "top-icons" }, themeBtn, fsBtn, bellWrap, helpBtn),
    h("div", { class: "host-chip", title: state.system.platform || "" }, h("span", { class: "avatar" }, host[0].toUpperCase()), h("div", { class: "host-text" }, h("b", null, host), h("small", null, state.local ? "This machine" : "Remote session"))),
  );
  renderBell();
  on("status", renderBell);
  on("summary", renderBell);
  on("state", renderBell);

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      input.focus();
    }
  });
}

// ---------------------------------------------------------------- sidebar
function renderNav(r = parseHash()) {
  const show = (label) => !navFilter || label.toLowerCase().includes(navFilter);
  $("nav").replaceChildren(
    ...[
      show("Overview") ? h("a", { href: "#/", "aria-current": r.name === "overview" ? "page" : null }, cicon("dashboard"), "Overview") : null,
      show("Workspace") ? h("a", { href: "#/workspace", "aria-current": r.name === "workspace" ? "page" : null }, cicon("folder"), "Workspace") : null,
    ].filter(Boolean),
  );
  $("nav-admin").replaceChildren(...(show("Settings") ? [h("a", { href: "#/settings", "aria-current": r.name === "settings" ? "page" : null }, cicon("settings"), "Settings")] : []));
  $("sidebar-actions").replaceChildren(
    ...(state.local
      ? [
          h("button", { class: "btn ghost icon sm", title: "Scan folder for projects", "aria-label": "Scan folder for projects", onclick: () => scanDialog() }, icon("scan")),
          h("button", { class: "btn ghost icon sm", title: "Add project", "aria-label": "Add project", onclick: () => projectDialog() }, icon("plus")),
        ]
      : []),
  );
  renderProjectNav(r);
  renderFoot();
}

function renderProjectNav(r = parseHash()) {
  const list = $("project-nav");
  const projects = sortPinned(state.projects).filter((p) => !navFilter || p.name.toLowerCase().includes(navFilter));
  if (!projects.length) {
    list.replaceChildren(h("div", { class: "empty-nav" }, state.projects.length ? "No matches" : "No projects yet"));
    return;
  }
  list.replaceChildren(
    ...projects.map((p) =>
      h(
        "a",
        { href: `#/p/${p.id}`, "aria-current": r.name === "project" && r.id === p.id ? "page" : null, title: `${p.name} — ${statusLabel[p.runtime.status] || p.runtime.status}` },
        h("span", { class: "nav-fw" }, fwGlyph(p) || h("span", { class: "nav-letter" }, (p.name.match(/[A-Za-z0-9]/)?.[0] || "?").toUpperCase()), h("span", { class: `dot ${p.runtime.status}` })),
        h("span", { class: "name" }, p.name),
        isPinned(p.path) ? h("span", { class: "meta pin-mark", title: "Pinned" }, icon("pin")) : null,
        h("span", { class: "meta" }, p.runtime.port ? `:${p.runtime.port}` : ""),
      ),
    ),
  );
}

function renderFoot() {
  const foot = $("sidebar-foot");
  foot.replaceChildren(
    h("div", { class: "conn", title: state.connected ? "Live updates connected" : "Reconnecting…" }, h("span", { class: `dot ${state.connected ? "live" : "off"}` }), h("span", { class: "ellipsis" }, state.connected ? "Live updates on" : "Reconnecting…")),
    h("span", { style: { fontSize: "11px" } }, state.version ? `v${state.version}` : ""),
  );
}

// Two-state quick toggle: flip what you see; store only when it differs from the OS preference.
function toggleTheme() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const systemDark = matchMedia("(prefers-color-scheme: dark)").matches;
  const rendered = meta.content === "dark" || (meta.content !== "light" && systemDark) ? "dark" : "light";
  const target = rendered === "dark" ? "light" : "dark";
  const matchesSystem = (target === "dark") === systemDark;
  try {
    if (matchesSystem) localStorage.removeItem("color-scheme");
    else localStorage.setItem("color-scheme", target);
  } catch {
    /* still apply for this page */
  }
  meta.content = matchesSystem ? "light dark" : target;
  window.dispatchEvent(new Event("themechange"));
}
window.addEventListener("storage", (e) => {
  if (e.key === "color-scheme") document.querySelector('meta[name="color-scheme"]').content = e.newValue ?? "light dark";
  if (e.key === "accent") {
    if (e.newValue) document.documentElement.dataset.accent = e.newValue;
    else delete document.documentElement.dataset.accent;
  }
});

// ---------------------------------------------------------------- live chrome updates
on("status", () => renderProjectNav());
on("pins", () => renderProjectNav());
on("connection", () => renderFoot());
on("state", () => {
  renderNav();
  const r = parseHash();
  if (r.name === "project" && !project(r.id)) location.hash = "#/";
  else current?.onState?.();
});

setInterval(() => {
  const up = state.projects.filter((p) => p.runtime.status === "running" || p.runtime.status === "external").length;
  document.title = state.projects.length ? `DevHub · ${up}/${state.projects.length} running` : "DevHub";
}, 2000);

window.addEventListener("hashchange", navigate);
document.addEventListener("click", (e) => {
  if (e.target.closest(".sidebar a")) appEl.classList.remove("nav-open");
  else if (document.querySelector(".app.nav-open") && !e.target.closest(".sidebar") && !e.target.closest(".menu-btn")) appEl.classList.remove("nav-open");
});

const sideSearch = $("side-search");
sideSearch.addEventListener("input", () => {
  navFilter = sideSearch.value.trim().toLowerCase();
  renderNav();
});
sideSearch.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    sideSearch.value = "";
    navFilter = "";
    renderNav();
    sideSearch.blur();
  }
  if (e.key === "Enter") document.querySelector("#sidebar .nav a, #project-nav a")?.click();
});

// ---------------------------------------------------------------- desktop shell: behave like an app, not a web page
if (window.devhubDesktop) {
  // no browser context menu on the app chrome; keep it where it is useful (text fields, selected text, code, links to copy)
  document.addEventListener("contextmenu", (e) => {
    const t = e.target;
    const editable = t.closest?.("input, textarea, [contenteditable], .xterm");
    const hasSelection = String(getSelection()).trim().length > 0;
    if (!editable && !hasSelection) e.preventDefault();
  });
  // browser-only shortcuts that make no sense in the app: print, view source, save page, downloads, find-next bar, caret browsing
  document.addEventListener(
    "keydown",
    (e) => {
      const k = e.key.toLowerCase();
      if (((e.ctrlKey || e.metaKey) && !e.altKey && ["p", "u", "s", "j", "g"].includes(k) && !e.target.closest?.(".xterm")) || e.key === "F7") e.preventDefault();
    },
    true,
  );
  // dropping a file on the window must not navigate away from the app
  for (const type of ["dragover", "drop"]) window.addEventListener(type, (e) => e.target.closest?.("input, textarea") || e.preventDefault());
}

// keyboard: / filter nav, g+o overview, g+s settings, 1-9 jump to project
let gPressed = 0;
document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
  if (e.key === "/") {
    e.preventDefault();
    if (matchMedia("(max-width: 900px)").matches) appEl.classList.add("nav-open");
    sideSearch.focus();
  } else if (e.key === "g") gPressed = Date.now();
  else if (Date.now() - gPressed < 800 && e.key === "o") location.hash = "#/";
  else if (Date.now() - gPressed < 800 && e.key === "s") location.hash = "#/settings";
  else if (Date.now() - gPressed < 800 && e.key === "w") location.hash = "#/workspace";
  else if (/^[1-9]$/.test(e.key) && sortPinned(state.projects)[+e.key - 1]) location.hash = `#/p/${sortPinned(state.projects)[+e.key - 1].id}`; // same order as the sidebar
});

// ---------------------------------------------------------------- boot
initCursors();

(async function boot() {
  viewEl.replaceChildren(h("div", { class: "empty hero-empty" }, h("div", { class: "icon-wrap" }, icon("loader", "spin")), h("h3", null, "Loading DevHub…")));
  try {
    await loadState();
  } catch (err) {
    viewEl.replaceChildren(h("div", { class: "empty hero-empty" }, h("div", { class: "icon-wrap" }, icon("alert")), h("h3", null, "Can't reach the DevHub server"), h("p", null, err.message)));
    setTimeout(boot, 3000);
    return;
  }
  $("brand-version").textContent = `v${state.version} · ${state.projects.length} project${state.projects.length === 1 ? "" : "s"}`;
  renderTopbar();
  connect();
  render();
  on("state", () => ($("brand-version").textContent = `v${state.version} · ${state.projects.length} project${state.projects.length === 1 ? "" : "s"}`));
})();

export { fmt };
