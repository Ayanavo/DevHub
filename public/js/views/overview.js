import { h, icon, cicon, fmt, statusLabel, throttle, rate, confirmDialog, toast, pageHead, menuButton, copyText } from "../ui.js";
import { state, on, api, control, proxyUrl, directUrl, isUp, isBusy, isPinned, sortPinned } from "../store.js";
import { pinButton, pinMenuItem } from "../pins.js";
import { sparkline } from "../charts.js";
import { shareBadge, shareMenuItems } from "../share.js";
import { fwTile } from "../fw.js";
import { projectDialog, scanDialog } from "../dialogs.js";

const pref = (k, d) => {
  try {
    return localStorage.getItem(k) || d;
  } catch {
    return d;
  }
};
const savePref = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

const isManaged = (r) => r.managed || ["starting", "running", "stopping"].includes(r.status);

// A frontend dev server started outside DevHub (e.g. ng serve in an editor terminal) has no agent on its own port.
const untracked = (p) => p.kind !== "backend" && p.runtime.status === "external";
const untrackedTip = (p) =>
  `API calls on :${p.runtime.port} aren't recorded, because DevHub didn't start this dev server. ${proxyUrl(p) ? `Open the app through ${proxyUrl(p)}, or stop` : "Stop"} it in its terminal and start it from DevHub.`;

export function mount({ el, head }) {
  const offs = [];
  let view = pref("devhub-overview-view", matchMedia("(max-width: 700px)").matches ? "cards" : "table");
  let q = "";
  let statusFilter = "all";

  // ---------------- page header
  const ph = pageHead(head, { icon: "dashboard", title: "Overview", crumbs: [{ label: "Projects" }] });
  const renderHead = () => {
    const up = state.projects.filter(isUp).length;
    ph.setSub(state.projects.length ? `Total ${state.projects.length} project${state.projects.length > 1 ? "s" : ""} · ${up} running` : "No projects yet");
    ph.setActions(
      state.projects.length
        ? [
            h(
              "button",
              {
                class: "btn",
                onclick: async () => {
                  try {
                    await api("POST", "/api/start-all");
                    toast("Starting all projects…", "info");
                  } catch (err) {
                    toast(err.message, "bad");
                  }
                },
              },
              icon("play"),
              h("span", { class: "label-hide" }, "Start all"),
            ),
            h(
              "button",
              {
                class: "btn",
                onclick: async () => {
                  if (!(await confirmDialog({ title: "Stop all dev servers?", message: "Every dev server DevHub started will be stopped. Servers started outside DevHub keep running.", confirm: "Stop all", danger: true }))) return;
                  await api("POST", "/api/stop-all").catch((err) => toast(err.message, "bad"));
                  toast("Stopped all managed dev servers");
                },
              },
              icon("stop"),
              h("span", { class: "label-hide" }, "Stop all"),
            ),
          ]
        : null,
      state.local ? h("button", { class: "btn", onclick: () => scanDialog() }, icon("scan"), h("span", { class: "label-hide" }, "Scan folder")) : null,
      state.local ? h("button", { class: "btn primary", onclick: () => projectDialog() }, icon("plus"), h("span", { class: "label-hide" }, "Add project")) : null,
    );
  };

  // ---------------- body
  const kpis = h("div", { class: "kpis" });
  const listPanel = h("section", { class: "panel" });
  const searchInput = h("input", { class: "input", type: "search", placeholder: "Search projects…", "aria-label": "Search projects" });
  const statusSeg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Status filter" },
    [
      ["all", "All"],
      ["up", "Running"],
      ["down", "Stopped"],
      ["pinned", "Pinned"],
    ].map(([v, l]) => h("button", { type: "button", "aria-pressed": String(v === statusFilter), dataset: { v } }, l)),
  );
  const viewSeg = h(
    "div",
    { class: "seg", role: "group", "aria-label": "Layout" },
    h("button", { type: "button", "aria-pressed": String(view === "table"), dataset: { v: "table" }, title: "Table", "aria-label": "Table view" }, icon("list")),
    h("button", { type: "button", "aria-pressed": String(view === "cards"), dataset: { v: "cards" }, title: "Cards", "aria-label": "Card view" }, icon("grid")),
  );
  const listBody = h("div");
  listPanel.append(listBody);
  // search and filters sit on their own row, outside the table card
  const listBar = h("div", { class: "toolbar bare" }, h("div", { class: "search" }, icon("search"), searchInput), statusSeg, h("span", { class: "spacer" }), viewSeg);
  el.append(h("div", { class: "stack" }, kpis, h("div", { class: "list-block" }, listBar, listPanel)));

  function renderKpis() {
    const s = state.system;
    const ps = state.projects;
    const up = ps.filter(isUp).length;
    const apiPerMin = ps.reduce((a, p) => a + (p.summary?.apiPerMin || 0), 0);
    const errors = ps.reduce((a, p) => a + (p.summary?.errorTotal || 0), 0);
    const apiErr = ps.reduce((a, p) => a + (p.summary?.apiErrors || 0), 0);
    const sessions = ps.reduce((a, p) => a + (p.summary?.activeSessions || 0), 0);
    const devMem = ps.reduce((a, p) => a + (p.runtime.mem || 0), 0);
    const memPct = s.memTotal ? (s.memUsed / s.memTotal) * 100 : 0;
    kpis.replaceChildren(
      kpi("cpu", "System CPU", fmt.pct(s.cpu), `${s.cores || "?"} cores`, s.cpu),
      kpi("memory", "System memory", fmt.bytes(s.memUsed), `of ${fmt.bytes(s.memTotal)} · dev ${fmt.bytes(devMem)}`, memPct),
      kpi("layers", "Dev servers up", h("span", null, up, h("small", null, `/ ${ps.length}`)), `${ps.filter((p) => p.runtime.status === "crashed").length} crashed`),
      kpi("activity", "API calls / min", fmt.num(apiPerMin), `${fmt.num(apiErr)} failed in total`),
      kpi("users", "Open pages", fmt.num(sessions), "Live tabs reporting"),
      kpi("alert", "JS errors", h("span", { class: errors ? "poor" : "" }, fmt.num(errors)), "Across all projects"),
    );
  }
  function kpi(ic, label, value, sub, meterPct) {
    return h(
      "div",
      { class: "kpi" },
      h("div", { class: "label" }, cicon(ic), label),
      h("div", { class: "value" }, value),
      meterPct != null ? h("div", { class: "meter", "aria-hidden": "true" }, h("i", { style: { width: `${Math.min(100, meterPct)}%`, background: meterPct > 85 ? "#ef4444" : meterPct > 65 ? "#f59e0b" : "" } })) : null,
      h("div", { class: "sub" }, sub),
    );
  }

  const filtered = () =>
    state.projects.filter((p) => {
      if (q && !`${p.name} ${p.path} ${p.framework || ""}`.toLowerCase().includes(q)) return false;
      if (statusFilter === "up" && !isUp(p) && p.runtime.status !== "starting") return false;
      if (statusFilter === "down" && (isUp(p) || p.runtime.status === "starting")) return false;
      if (statusFilter === "pinned" && !isPinned(p.path)) return false;
      return true;
    });

  function mainButton(p, small = true) {
    const r = p.runtime;
    if (r.status === "external") return h("span", { class: "chip", title: `Started outside DevHub — stop it where it was started. ${untracked(p) ? untrackedTip(p) : ""}` }, "External");
    if (isManaged(r)) return h("button", { class: `btn ${small ? "sm" : ""} danger`, disabled: r.status === "stopping", onclick: (e) => (e.stopPropagation(), control(p.id, "stop")) }, icon("stop"), r.status === "stopping" ? "Stopping…" : "Stop");
    return h("button", { class: `btn ${small ? "sm" : ""} success`, onclick: (e) => (e.stopPropagation(), control(p.id, "start")) }, icon("play"), "Start");
  }

  function rowMenu(p) {
    const r = p.runtime;
    const proxy = proxyUrl(p);
    const direct = directUrl(p);
    const items = [pinMenuItem(p.path, p.name), "-", { label: "Open details", icon: "dashboard", run: () => (location.hash = `#/p/${p.id}`) }, { label: "Console", icon: "list", run: () => (location.hash = `#/p/${p.id}/console`) }, { label: "Terminal", icon: "terminal", run: () => (location.hash = `#/p/${p.id}/terminal`) }, { label: "API calls", icon: "activity", run: () => (location.hash = `#/p/${p.id}/api`) }];
    if (isManaged(r) && r.status !== "stopping") items.push({ label: "Restart", icon: "restart", run: () => control(p.id, "restart") });
    if (proxy && isUp(p)) items.push("-", { label: "Open monitored app", icon: "external", run: () => window.open(proxy, "_blank", "noopener") });
    if (direct && isUp(p)) items.push({ label: `Open directly (:${r.port})`, icon: "globe", run: () => window.open(direct, "_blank", "noopener") });
    if (proxy) items.push({ label: "Copy monitored URL", icon: "copy", run: () => copyText(proxy) });
    if (state.local) items.push("-", ...shareMenuItems(p));
    if (state.local) items.push("-", { label: "Edit project", icon: "edit", run: () => projectDialog(p) });
    const trigger = h("button", { class: "btn ghost icon sm", "aria-label": `Actions for ${p.name}`, title: "Actions", onclick: (e) => e.stopPropagation() }, icon("more"));
    return menuButton(trigger, items);
  }

  function renderTable(list) {
    const rows = list.map((p) => {
      const r = p.runtime;
      const s = p.summary || {};
      const samples = state.samples.get(p.id) || [];
      const up = isUp(p);
      return h(
        "tr",
        { class: "click", tabindex: 0, onclick: (e) => !e.target.closest("button, a, [popover]") && (location.hash = `#/p/${p.id}`), onkeydown: (e) => e.key === "Enter" && e.target === e.currentTarget && (location.hash = `#/p/${p.id}`) },
        h(
          "td",
          null,
          h(
            "div",
            { class: "item-cell" },
            fwTile(p),
            h("div", { style: { minWidth: 0 } }, h("div", { class: "name-row" }, h("span", { class: "name ellipsis" }, p.name), pinButton(p.path, p.name)), h("div", { class: "sub mono", title: p.path }, p.path)),
          ),
        ),
        h("td", { class: "col-opt" }, p.framework ? h("span", { class: "pill accent" }, p.framework) : h("span", { class: "faint" }, "–")),
        h("td", { class: "num" }, h("div", { class: "row", style: { gap: "6px", flexWrap: "nowrap" } }, r.port ? `:${r.port}` : h("span", { class: "faint" }, "auto"), shareBadge(p)), p.proxy && p.proxyPort ? h("div", { class: "faint", style: { fontSize: "11px" } }, `monitor :${p.proxyPort}`) : null),
        h("td", null, h("span", { class: `state ${r.status}` }, h("span", { class: `dot ${r.status}` }), statusLabel[r.status] || r.status), up && (r.readyAt || r.startedAt) ? h("div", { class: "faint", style: { fontSize: "11px", marginLeft: "14px" } }, `up ${fmt.duration(Date.now() - (r.readyAt || r.startedAt))}`) : untracked(p) ? h("div", { class: "untracked", title: untrackedTip(p) }, icon("alert"), `Not tracked on :${r.port}`) : null),
        h("td", { class: "r num" }, h("div", { class: "cpu-cell" }, sparkline(samples.slice(-40).map((x) => x.cpu), p.color, "CPU history"), h("span", null, fmt.pct(r.cpu)))),
        h("td", { class: "r num" }, fmt.bytes(r.mem)),
        h("td", { class: "r num" }, fmt.num(s.apiPerMin || 0), s.apiAvg != null ? h("div", { class: rate("API", s.apiAvg), style: { fontSize: "11px" } }, `avg ${fmt.ms(s.apiAvg)}`) : null),
        h("td", { class: "r num col-opt" }, fmt.num(s.activeSessions || 0)),
        h("td", { class: `r num ${s.errorTotal ? "poor" : "faint"}` }, fmt.num(s.errorTotal || 0)),
        h("td", { class: "r" }, h("div", { class: "row", style: { justifyContent: "flex-end", flexWrap: "nowrap", gap: "4px" } }, mainButton(p), rowMenu(p))),
      );
    });
    listBody.replaceChildren(
      h(
        "div",
        { class: "table-card" },
        h(
          "div",
          { class: "table-wrap" },
          h(
            "table",
            { class: "t nowrap" },
            h("thead", null, h("tr", null, h("th", null, "Project"), h("th", { class: "col-opt" }, "Framework"), h("th", null, "Port"), h("th", null, "Status"), h("th", { class: "r" }, "CPU"), h("th", { class: "r" }, "Memory"), h("th", { class: "r" }, "API / min"), h("th", { class: "r col-opt" }, "Pages"), h("th", { class: "r" }, "Errors"), h("th", { class: "r" }, "Actions"))),
            h("tbody", null, rows),
          ),
        ),
      ),
    );
  }

  function card(p) {
    const r = p.runtime;
    const s = p.summary || {};
    const samples = state.samples.get(p.id) || [];
    const up = isUp(p);
    const proxy = proxyUrl(p);
    return h(
      "article",
      { class: "pcard", style: { "--pc": p.color } },
      h(
        "div",
        { class: "pcard-head" },
        h("div", { class: "title-wrap" }, fwTile(p), h("div", { class: "title" }, h("h3", null, h("a", { href: `#/p/${p.id}` }, p.name)), h("div", { class: "path", title: p.path }, h("bdi", null, p.path)))),
        h("div", { class: "row", style: { gap: "6px", flexWrap: "nowrap" } }, h("span", { class: `pill ${r.status}` }, statusLabel[r.status] || r.status), pinButton(p.path, p.name), rowMenu(p)),
      ),
      h("div", { class: "pcard-links muted" }, p.framework ? h("span", null, p.framework) : null, r.port ? h("span", { class: "num" }, `· :${r.port}`) : null, shareBadge(p), h("span", null, up && r.startedAt ? `· up ${fmt.duration(Date.now() - (r.readyAt || r.startedAt))}` : r.status === "external" ? "· external process" : "· idle"), untracked(p) ? h("span", { class: "untracked", style: { marginLeft: "auto" }, title: untrackedTip(p) }, icon("alert"), "Not tracked") : null),
      r.proxyError ? h("div", { class: "err-line" }, r.proxyError) : null,
      h(
        "div",
        { class: "pcard-stats" },
        h("div", { class: "mini" }, h("div", { class: "l" }, h("span", null, "CPU"), h("span", null, fmt.pct(r.cpu))), sparkline(samples.map((x) => x.cpu), p.color, "CPU history")),
        h("div", { class: "mini" }, h("div", { class: "l" }, h("span", null, "Memory"), h("span", null, fmt.bytes(r.mem))), sparkline(samples.map((x) => x.mem), p.color, "Memory history")),
        h("div", { class: "mini" }, h("div", { class: "l" }, "API calls / min"), h("div", { class: "v" }, fmt.num(s.apiPerMin || 0), h("span", { class: `${rate("API", s.apiAvg)}`, style: { fontSize: "11px", fontWeight: 500, marginLeft: "6px" } }, s.apiAvg != null ? `avg ${fmt.ms(s.apiAvg)}` : ""))),
        h("div", { class: "mini" }, h("div", { class: "l" }, "Pages · errors"), h("div", { class: "v" }, fmt.num(s.activeSessions || 0), h("span", { class: "faint", style: { margin: "0 5px" } }, "·"), h("span", { class: s.errorTotal ? "poor" : "" }, fmt.num(s.errorTotal || 0)))),
      ),
      h("div", { class: "pcard-foot" }, mainButton(p), h("span", { class: "spacer" }), proxy && up ? h("a", { class: "btn sm", href: proxy, target: "_blank", rel: "noopener", title: "Open through the monitoring proxy" }, icon("external"), "Open") : null, h("a", { class: "btn sm ghost", href: `#/p/${p.id}` }, "Details", icon("chevron"))),
    );
  }

  function renderList() {
    if (!state.projects.length) {
      listBody.replaceChildren(
        h(
          "div",
          { class: "empty hero-empty" },
          h("div", { class: "icon-wrap" }, icon("layers")),
          h("h3", null, "No projects yet"),
          h("p", null, "Add the frontend projects you run locally. DevHub starts and stops them, tracks CPU and memory, and records API calls, routes and page performance through a monitoring proxy."),
          state.local ? h("div", { class: "row" }, h("button", { class: "btn", onclick: () => scanDialog() }, icon("scan"), "Scan a folder"), h("button", { class: "btn primary", onclick: () => projectDialog() }, icon("plus"), "Add project")) : h("p", { class: "faint" }, "Projects can only be added from the DevHub machine."),
        ),
      );
      return;
    }
    const list = sortPinned(filtered());
    if (!list.length) return listBody.replaceChildren(h("div", { class: "empty" }, "No projects match."));
    if (view === "cards") listBody.replaceChildren(h("div", { class: "cards", style: { padding: "12px" } }, list.map(card)));
    else renderTable(list);
  }

  // Rebuilding rows between pointerdown and click swallows the click, and would close an open row menu.
  let pointerDown = false;
  listBody.addEventListener("pointerdown", () => (pointerDown = true));
  const onUp = () => setTimeout(() => (pointerDown = false), 50);
  document.addEventListener("pointerup", onUp);
  const refreshList = throttle(() => {
    if (pointerDown || listBody.querySelector(":popover-open")) return refreshList();
    renderList();
  }, 2500);
  const refreshTop = throttle(() => {
    renderKpis();
    renderHead();
  }, 1000);
  const refresh = () => {
    refreshTop();
    refreshList();
  };

  searchInput.addEventListener("input", () => {
    q = searchInput.value.trim().toLowerCase();
    renderList();
  });
  statusSeg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    statusFilter = b.dataset.v;
    statusSeg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderList();
  });
  viewSeg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    view = b.dataset.v;
    savePref("devhub-overview-view", view);
    viewSeg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderList();
  });

  renderHead();
  renderKpis();
  renderList();
  for (const t of ["status", "sample", "summary", "samples"]) offs.push(on(t, refresh));
  offs.push(on("pins", () => renderList())); // re-order right away
  offs.push(on("system", refreshTop));
  const tick = setInterval(refresh, 5000);

  return {
    onState: refresh,
    destroy() {
      offs.forEach((off) => off());
      document.removeEventListener("pointerup", onUp);
      clearInterval(tick);
    },
  };
}

export { isBusy };
