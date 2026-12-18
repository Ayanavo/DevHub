import { h, icon, cicon, fmt, statusLabel, menuButton, toast, confirmDialog, copyText, pageHead } from "../ui.js";
import { state, on, api, project, control, proxyUrl, directUrl, isUp } from "../store.js";
import { projectDialog } from "../dialogs.js";
import { pinButton } from "../pins.js";
import { fwMark, fwTile } from "../fw.js";
import { shareBanner, shareMenuItems, startShare, shareOf, isShared } from "../share.js";
import * as overviewTab from "./tabs/overview-tab.js";
import * as consoleTab from "./tabs/console-tab.js";
import * as apiTab from "./tabs/api-tab.js";
import * as pagesTab from "./tabs/pages-tab.js";
import * as perfTab from "./tabs/perf-tab.js";
import * as errorsTab from "./tabs/errors-tab.js";
import * as terminalTab from "./tabs/terminal-tab.js";

const TABS = [
  { id: "overview", label: "Overview", icon: "dashboard", mod: overviewTab },
  { id: "console", label: "Console", icon: "list", mod: consoleTab },
  { id: "terminal", label: "Terminal", icon: "terminal", mod: terminalTab },
  { id: "api", label: "API calls", icon: "activity", mod: apiTab, fe: true, count: (p) => p.summary?.apiTotal },
  { id: "pages", label: "Pages & routes", icon: "route", mod: pagesTab, fe: true, count: (p) => p.summary?.activeSessions, live: true },
  { id: "performance", label: "Performance", icon: "gauge", mod: perfTab },
  { id: "errors", label: "Errors", icon: "alert", mod: errorsTab, fe: true, count: (p) => p.summary?.errorTotal, bad: true },
];

export function mount({ el, head, params }) {
  const id = params.id;
  const p = () => project(id);
  const offs = [];
  // API / page / error data comes from the in-browser agent, so backends only get Overview, Console and Performance
  const tabs = () => TABS.filter((t) => !(t.fe && p()?.kind === "backend"));
  let tabId = tabs().some((t) => t.id === params.tab) ? params.tab : "overview";
  let tabInstance = null;

  const ph = pageHead(head, { icon: p().kind === "backend" ? "memory" : "monitor", title: p().name, crumbs: [{ label: "Projects", href: "#/" }, { label: p().name }] });
  if (fwMark(p().framework)) ph.tile.replaceWith((ph.tile = fwTile(p(), { size: "lg" })));

  const tabsEl = h("nav", { class: "tabs", "aria-label": "Project sections" });
  const body = h("div");
  const warnEl = h("div");
  const shareEl = h("div");
  el.append(shareEl, warnEl, tabsEl, body);

  // Frontend dev server started outside DevHub: pages on its own port carry no agent, so nothing is recorded.
  function renderWarn() {
    const proj = p();
    const r = proj?.runtime;
    if (!proj || proj.kind === "backend" || r.status !== "external") return warnEl.replaceChildren();
    const proxy = proxyUrl(proj);
    warnEl.replaceChildren(
      h(
        "div",
        { class: "notice warn untracked-banner" },
        icon("alert"),
        h(
          "div",
          { style: { flex: 1, minWidth: 0 } },
          h("b", null, `Not tracked: ${proj.name} on :${r.port} was started outside DevHub`),
          h("p", null, `This dev server is running from another terminal (PID ${r.pid || "?"}), so pages opened on http://${location.hostname}:${r.port} send nothing to DevHub. API calls, routes and errors from those tabs don't show up here.`),
          h("p", null, proxy ? "To track it, open the app through the monitoring proxy, or stop it in its terminal and press Start here." : "To track it, stop it in its terminal and press Start here, or turn on the monitoring proxy in Edit project."),
        ),
        proxy ? h("a", { class: "btn sm primary", href: proxy, target: "_blank", rel: "noopener", style: { flex: "none", alignSelf: "center" } }, icon("external"), `Open via :${proj.proxyPort}`) : null,
      ),
    );
  }

  function renderHeader() {
    const proj = p();
    if (!proj) return;
    renderWarn();
    shareEl.replaceChildren(shareBanner(proj) || "");
    const r = proj.runtime;
    ph.setTitle(proj.name);
    if (!fwMark(proj.framework)) {
      ph.tile.style.background = `color-mix(in srgb, ${proj.color} 15%, transparent)`;
      ph.tile.style.color = proj.color;
    }
    ph.setExtra(h("span", { class: `pill ${r.status}` }, statusLabel[r.status] || r.status));
    ph.setSub(h("span", { class: "mono", title: proj.path }, proj.path), r.port ? ` · :${r.port}` : "", proj.proxy && proj.proxyPort ? ` · monitored on :${proj.proxyPort}` : "", r.pid ? ` · PID ${r.pid}` : "");
    const managed = r.managed || ["starting", "running", "stopping"].includes(r.status);
    const proxy = proxyUrl(proj);
    const direct = directUrl(proj);
    const more = h("button", { class: "btn icon", "aria-label": "More actions", title: "More actions" }, icon("more"));
    const moreItems = [];
    if (direct && isUp(proj)) moreItems.push({ label: `Open directly (:${r.port})`, icon: "external", run: () => window.open(direct, "_blank", "noopener") });
    if (proxy) moreItems.push({ label: "Copy monitored URL", icon: "copy", run: () => copyText(proxy) });
    if (state.local) {
      moreItems.push({ label: "Open folder", icon: "folder", run: () => api("POST", `/api/projects/${id}/open`, { target: "folder" }).catch((e) => toast(e.message, "bad")) });
      moreItems.push({ label: "Open in VS Code", icon: "code", run: () => api("POST", `/api/projects/${id}/open`, { target: "editor" }).catch((e) => toast(e.message, "bad")) });
      moreItems.push({ label: "Open in Windows Terminal", icon: "terminal", run: () => api("POST", "/api/terminal/open-external", { path: proj.path }).catch((e) => toast(e.message, "bad")) });
      moreItems.push("-", ...shareMenuItems(proj));
    }
    moreItems.push("-");
    moreItems.push({
      label: "Clear all telemetry",
      icon: "ban",
      danger: true,
      run: async () => {
        if (!(await confirmDialog({ title: "Clear telemetry?", message: `Deletes all captured API calls, page data, errors, metrics and logs for ${proj.name}.`, confirm: "Clear", danger: true }))) return;
        await api("POST", `/api/projects/${id}/clear`, { kind: "all" });
        toast("Telemetry cleared");
      },
    });

    const buttons = [
      r.status === "external"
        ? h("span", { class: "pill external", title: "Started outside DevHub" }, "External process")
        : managed
          ? h("button", { class: "btn danger", disabled: r.status === "stopping", onclick: () => control(id, "stop") }, icon("stop"), h("span", { class: "label-hide" }, r.status === "stopping" ? "Stopping…" : "Stop"))
          : h("button", { class: "btn success", onclick: () => control(id, "start") }, icon("play"), h("span", { class: "label-hide" }, "Start")),
      managed && r.status !== "stopping" ? h("button", { class: "btn", onclick: () => control(id, "restart") }, icon("restart"), h("span", { class: "label-hide" }, "Restart")) : null,
      proxy && isUp(proj) ? h("a", { class: "btn primary", href: proxy, target: "_blank", rel: "noopener", title: "Opens through the monitoring proxy so API calls, routes and vitals are recorded" }, icon("activity"), h("span", { class: "label-hide" }, "Open app")) : null,
      state.local && !isShared(proj) ? h("button", { class: "btn", title: "Open this app from any network on a public https link", onclick: () => startShare(proj) }, icon("globe"), h("span", { class: "label-hide" }, "Share")) : null,
      isShared(proj) ? h("span", { class: "pill share-pill", title: shareOf(proj)?.url || "Opening public link…" }, icon("globe"), shareOf(proj)?.status === "starting" ? "Sharing…" : "Public") : null,
      pinButton(proj.path, proj.name, { size: "" }),
      state.local ? h("button", { class: "btn icon", "aria-label": "Edit project", title: "Edit project", onclick: () => projectDialog(proj) }, icon("edit")) : null,
      menuButton(more, moreItems),
    ];
    if (!head.querySelector(":popover-open")) ph.setActions(buttons); // keep an open "more" menu open
  }

  function renderTabs() {
    const proj = p();
    if (!proj) return;
    tabsEl.replaceChildren(
      ...tabs().map((t) => {
        const n = t.count?.(proj);
        return h(
          "a",
          { href: `#/p/${id}/${t.id}`, "aria-current": t.id === tabId ? "page" : null },
          cicon(t.icon),
          t.label,
          n ? h("span", { class: `count ${t.bad ? "bad" : ""}` }, t.live ? `${n} live` : n > 999 ? `${(n / 1000).toFixed(1)}k` : n) : null,
        );
      }),
    );
  }

  function showTab(next) {
    tabId = tabs().some((t) => t.id === next) ? next : "overview";
    tabInstance?.destroy?.();
    body.replaceChildren();
    tabInstance = TABS.find((t) => t.id === tabId).mod.mount(body, id);
    renderTabs();
  }

  renderHeader();
  showTab(tabId);
  offs.push(
    on("status", (e) => e.projectId === id && renderHeader()),
    on("summary", (e) => e.projectId === id && renderTabs()),
    on("pins", () => renderHeader()),
  );
  const tick = setInterval(renderHeader, 10000);

  return {
    setTab(t) {
      if (t !== tabId) showTab(t);
    },
    onState() {
      renderHeader();
      renderTabs();
      tabInstance?.onState?.();
    },
    destroy() {
      offs.forEach((off) => off());
      clearInterval(tick);
      tabInstance?.destroy?.();
    },
  };
}

export { fmt };
