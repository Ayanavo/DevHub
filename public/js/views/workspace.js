import { h, icon, cicon, fmt, throttle, toast, confirmDialog, pageHead, menuButton, copyText } from "../ui.js";
import { state, on, api, loadState, isPinned, sortPinned } from "../store.js";
import { pinButton, pinMenuItem } from "../pins.js";
import { fwMark, fwTile } from "../fw.js";
import { openTerminalDrawer } from "../terminal.js";

const STATE_LABEL = { active: "Active", inactive: "Not active", starting: "Starting…", stopping: "Stopping…", crashed: "Crashed" };
const STATE_CLASS = { active: "running", inactive: "", starting: "starting", stopping: "stopping", crashed: "crashed" };

export function mount({ el, head }) {
  const offs = [];
  let data = { items: [], roots: [], lastScanAt: 0 };
  let q = "";
  let stateFilter = "all";
  let kindFilter = "all";
  const busy = new Set(); // paths with a request in flight

  // ---------------- header
  const ph = pageHead(head, { icon: "folder", title: "Workspace", sub: "Scanning…", crumbs: [{ label: "Workspace" }] });
  const rescanBtn = h("button", { class: "btn", onclick: () => rescan() }, icon("restart"), h("span", { class: "label-hide" }, "Rescan"));
  ph.setActions(rescanBtn, state.local ? h("a", { class: "btn", href: "#/settings" }, icon("folder"), h("span", { class: "label-hide" }, "Folders")) : null);

  // ---------------- body
  const kpis = h("div", { class: "kpis" });
  const search = h("input", { class: "input", type: "search", placeholder: "Search by name, folder or framework…", "aria-label": "Search projects" });
  const seg = (label, opts, get, set) => {
    const el = h(
      "div",
      { class: "seg", role: "group", "aria-label": label },
      opts.map(([v, l]) => h("button", { type: "button", "aria-pressed": String(get() === v), dataset: { v } }, l)),
    );
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      set(b.dataset.v);
      el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      renderTable();
    });
    return el;
  };
  const stateSeg = seg(
    "Status",
    [
      ["all", "All"],
      ["active", "Active"],
      ["inactive", "Not active"],
      ["pinned", "Pinned"],
    ],
    () => stateFilter,
    (v) => (stateFilter = v),
  );
  const kindSeg = seg(
    "Type",
    [
      ["all", "All types"],
      ["frontend", "Frontend"],
      ["backend", "Backend"],
    ],
    () => kindFilter,
    (v) => (kindFilter = v),
  );
  const tableBox = h("div", { class: "table-card" });
  el.append(h("div", { class: "stack" }, kpis, h("section", { class: "panel" }, h("div", { class: "toolbar" }, h("div", { class: "search" }, icon("search"), search), stateSeg, kindSeg), tableBox)));

  const isActive = (i) => i.state === "active" || i.state === "starting";

  function renderHead() {
    const active = data.items.filter(isActive).length;
    ph.setSub(`${data.items.length} projects in ${data.roots.join(", ")} · ${active} active · ${data.items.length - active} not active${data.lastScanAt ? ` · scanned ${fmt.ago(data.lastScanAt)}` : ""}`);
    const fe = data.items.filter((i) => i.kind !== "backend");
    const be = data.items.filter((i) => i.kind === "backend");
    kpis.replaceChildren(
      kpi("layers", "Projects found", data.items.length, `${new Set(data.items.map((i) => i.group)).size} folders`),
      kpi("activity", "Active", h("span", { class: active ? "good" : "" }, active), `${data.items.filter((i) => i.managed).length} started by DevHub`),
      kpi("ban", "Not active", data.items.length - active, "Ready to activate"),
      kpi("monitor", "Frontend", fe.length, `${fe.filter(isActive).length} active`),
      kpi("memory", "Backend", be.length, `${be.filter(isActive).length} active`),
    );
  }
  const kpi = (ic, label, value, sub) => h("div", { class: "kpi" }, h("div", { class: "label" }, cicon(ic), label), h("div", { class: "value" }, value), h("div", { class: "sub" }, sub));

  const filtered = () =>
    data.items.filter((i) => {
      if (stateFilter === "active" && !isActive(i)) return false;
      if (stateFilter === "inactive" && isActive(i)) return false;
      if (stateFilter === "pinned" && !isPinned(i.path)) return false;
      if (kindFilter !== "all" && (i.kind || "frontend") !== kindFilter) return false;
      if (q && !`${i.name} ${i.rel} ${i.framework}`.toLowerCase().includes(q)) return false;
      return true;
    });

  const openUrl = (i) => {
    if (!isActive(i) || !i.port) return null;
    const host = location.hostname === "127.0.0.1" ? "localhost" : location.hostname;
    if (i.proxyPort && i.kind !== "backend") return `http://${host}:${i.proxyPort}${i.openPath || "/"}`;
    return `http://${host}:${i.port}${i.openPath || "/"}`;
  };

  function actionButton(i) {
    if (busy.has(i.path)) return h("button", { class: "btn sm", disabled: true }, icon("loader", "spin"), "Working…");
    if (i.state === "starting") return h("button", { class: "btn sm danger", onclick: (e) => (e.stopPropagation(), deactivate(i)) }, icon("stop"), "Cancel");
    if (i.state === "stopping") return h("button", { class: "btn sm", disabled: true }, icon("loader", "spin"), "Stopping…");
    if (i.state === "active") return h("button", { class: "btn sm danger", onclick: (e) => (e.stopPropagation(), deactivate(i)), title: i.external ? "Started outside DevHub — you'll be asked to confirm" : "" }, icon("stop"), "Deactivate");
    return h("button", { class: "btn sm success", onclick: (e) => (e.stopPropagation(), activate(i)) }, icon("play"), "Activate");
  }

  function rowMenu(i) {
    const url = openUrl(i);
    const items = [];
    if (url) items.push({ label: i.kind === "backend" ? `Open API (${i.openPath || "/"})` : "Open app", icon: "external", run: () => window.open(url, "_blank", "noopener") });
    if (i.registered) {
      items.push({ label: "Details", icon: "dashboard", run: () => (location.hash = `#/p/${i.id}`) }, { label: "Console", icon: "list", run: () => (location.hash = `#/p/${i.id}/console`) });
      if (state.local) items.push({ label: "Open folder", icon: "folder", run: () => api("POST", `/api/projects/${i.id}/open`, { target: "folder" }).catch((e) => toast(e.message, "bad")) }, { label: "Open in VS Code", icon: "code", run: () => api("POST", `/api/projects/${i.id}/open`, { target: "editor" }).catch((e) => toast(e.message, "bad")) });
    }
    items.unshift(pinMenuItem(i.path, i.name), "-");
    if (state.local) items.push({ label: "Open terminal", icon: "terminal", run: () => openTerminalDrawer(i.path, i.name) }, { label: "Open in Windows Terminal", icon: "external", run: () => api("POST", "/api/terminal/open-external", { path: i.path }).catch((e) => toast(e.message, "bad")) });
    items.push({ label: "Copy folder path", icon: "copy", run: () => copyText(i.path, "Path copied") }, { label: "Copy start command", icon: "terminal", run: () => copyText(i.command, "Command copied") });
    const trigger = h("button", { class: "btn ghost icon sm", "aria-label": `More actions for ${i.name}`, title: "More actions", onclick: (e) => e.stopPropagation() }, icon("more"));
    return menuButton(trigger, items);
  }

  function row(i) {
    const be = i.kind === "backend";
    const st = i.state;
    const who = i.managed ? "DevHub" : i.external ? "external" : "";
    return h(
      "tr",
      { class: i.registered ? "click" : "", onclick: (e) => i.registered && !e.target.closest("button, a, [popover]") && (location.hash = `#/p/${i.id}`) },
      h(
        "td",
        null,
        h(
          "div",
          { class: "item-cell" },
          fwMark(i.framework) ? fwTile(i) : h("span", { class: "row-tile", style: be ? { background: "var(--info-soft)", color: "var(--info)" } : { background: "var(--accent-soft)", color: "var(--accent)" } }, icon(be ? "memory" : "monitor")),
          h("div", { style: { minWidth: 0 } }, h("div", { class: "name-row" }, h("span", { class: "name ellipsis" }, i.name), pinButton(i.path, i.name)), h("div", { class: "sub mono", title: i.path }, i.rel)),
        ),
      ),
      h("td", null, h("span", { class: `pill ${be ? "info" : "accent"}` }, be ? "Backend" : "Frontend")),
      h("td", { class: "muted" }, i.framework || "–", !i.hasNodeModules ? h("div", { class: "ni", style: { fontSize: "11px" }, title: "Run npm install in this folder before activating" }, "npm install needed") : null),
      h("td", { class: "num" }, i.ports.length ? i.ports.map((p) => `:${p}`).join(" ") : i.port ? h("span", { class: "faint" }, `:${i.port}`) : h("span", { class: "faint" }, "auto")),
      h("td", null, h("span", { class: `state ${STATE_CLASS[st] || ""}` }, h("span", { class: `dot ${STATE_CLASS[st] || ""}` }), STATE_LABEL[st] || st), who ? h("div", { class: "faint", style: { fontSize: "11px", marginLeft: "14px" } }, who === "DevHub" ? `by DevHub${i.mem ? ` · ${fmt.bytes(i.mem)}` : ""}` : `external · PID ${i.pids.join(", ")}`) : null),
      h("td", { class: "r" }, h("div", { class: "row", style: { justifyContent: "flex-end", flexWrap: "nowrap", gap: "4px" } }, actionButton(i), rowMenu(i))),
    );
  }

  function renderTable() {
    if (!data.lastScanAt) return tableBox.replaceChildren(h("div", { class: "empty" }, h("div", { class: "icon-wrap" }, icon("loader", "spin")), h("h3", null, "Scanning workspace…")));
    const list = filtered();
    if (!list.length) return tableBox.replaceChildren(h("div", { class: "empty" }, data.items.length ? "No projects match these filters." : `No runnable projects found in ${data.roots.join(", ")}.`));
    // Pinned projects get their own group at the top (and aren't repeated in their folder group)
    const pinned = sortPinned(list.filter((i) => isPinned(i.path)));
    const groups = new Map();
    for (const i of list) {
      if (isPinned(i.path)) continue;
      if (!groups.has(i.group)) groups.set(i.group, []);
      groups.get(i.group).push(i);
    }
    const body = [];
    const groupRow = (ic, label, items, cls = "") => {
      const act = items.filter(isActive).length;
      return h("tr", { class: `group-row ${cls}` }, h("td", { colspan: 6 }, icon(ic), h("b", null, label), h("span", { class: "faint" }, ` · ${items.length} project${items.length > 1 ? "s" : ""}${act ? ` · ${act} active` : ""}`)));
    };
    if (pinned.length) {
      body.push(groupRow("pin", "Pinned", pinned, "pinned-group"));
      for (const i of pinned) body.push(row(i, true));
    }
    for (const [group, items] of [...groups].sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: "base" }))) {
      body.push(groupRow("folder", group, items));
      for (const i of items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "frontend" ? -1 : 1))) body.push(row(i));
    }
    tableBox.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h("table", { class: "t nowrap" }, h("thead", null, h("tr", null, h("th", null, "Project"), h("th", null, "Type"), h("th", null, "Framework"), h("th", null, "Port"), h("th", null, "Status"), h("th", { class: "r" }, "Actions"))), h("tbody", null, body)),
      ),
    );
  }

  // ---------------- actions
  async function activate(i) {
    busy.add(i.path);
    renderTable();
    try {
      const out = await api("POST", "/api/workspace/activate", { path: i.path });
      toast(h("span", null, `Starting ${i.name}… `, h("a", { href: `#/p/${out.id}/console` }, "Open console")), "info", 5000);
      if (!i.registered) loadState().catch(() => {});
    } catch (err) {
      toast(err.message, "bad", 6000);
    } finally {
      busy.delete(i.path);
      await load();
    }
  }

  async function deactivate(i) {
    let force = false;
    if (i.external) {
      const ok = await confirmDialog({
        title: `Stop ${i.name}?`,
        message: `It was started outside DevHub (PID ${i.pids.join(", ")}${i.ports.length ? `, port ${i.ports.join(", ")}` : ""}). DevHub will end that process and its children; the terminal it runs in will show that it exited.`,
        confirm: "Stop it",
        danger: true,
      });
      if (!ok) return;
      force = true;
    }
    busy.add(i.path);
    renderTable();
    try {
      await api("POST", "/api/workspace/deactivate", { path: i.path, force });
      toast(`Stopped ${i.name}`);
    } catch (err) {
      toast(err.message, "bad", 6000);
    } finally {
      busy.delete(i.path);
      await load();
    }
  }

  async function load() {
    try {
      data = await api("GET", "/api/workspace");
    } catch (err) {
      toast(err.message, "bad");
    }
    renderHead();
    renderTable();
  }

  async function rescan() {
    rescanBtn.disabled = true;
    try {
      data = await api("POST", "/api/workspace/rescan");
      toast(`Found ${data.items.length} projects`);
    } catch (err) {
      toast(err.message, "bad");
    } finally {
      rescanBtn.disabled = false;
    }
    renderHead();
    renderTable();
  }

  // ---------------- live updates (skip re-rendering mid-click or with a menu open)
  let pointerDown = false;
  tableBox.addEventListener("pointerdown", () => (pointerDown = true));
  const onUp = () => setTimeout(() => (pointerDown = false), 50);
  document.addEventListener("pointerup", onUp);
  const refresh = throttle(() => {
    if (pointerDown || tableBox.querySelector(":popover-open")) return refresh();
    load();
  }, 1200);
  search.addEventListener("input", () => {
    q = search.value.trim().toLowerCase();
    renderTable();
  });
  offs.push(on("workspace", refresh), on("status", refresh), on("projects", refresh), on("pins", () => renderTable()));
  const tick = setInterval(renderHead, 15000);
  renderTable();
  load();

  return {
    onState: refresh,
    destroy() {
      offs.forEach((o) => o());
      document.removeEventListener("pointerup", onUp);
      clearInterval(tick);
    },
  };
}
