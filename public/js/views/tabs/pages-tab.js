import { h, icon, fmt, rate, throttle, toast } from "../../ui.js";
import { api, on } from "../../store.js";
import { browserName } from "./overview-tab.js";

const VITAL_COLS = ["LCP", "FCP", "CLS", "INP", "TTFB"];

export function mount(el, id) {
  const offs = [];
  let sortKey = "lastSeen";
  let sortDir = -1;
  let routes = [];

  const sessionsBox = h("div", { class: "table-wrap" });
  const routesBox = h("div", { class: "table-wrap" });
  const navBox = h("div", { class: "table-wrap", style: { "--table-max": "420px" } });
  const routeSearch = h("input", { class: "input", type: "search", placeholder: "Filter routes…", "aria-label": "Filter routes" });

  el.append(
    h(
      "div",
      { class: "stack" },
      h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("users"), "Open pages (live)"), h("span", { class: "spacer" }), h("span", { class: "faint", style: { fontSize: "12px" } }, "Tabs that sent a heartbeat in the last 15 s")), sessionsBox),
      h(
        "section",
        { class: "panel" },
        h(
          "div",
          { class: "panel-head" },
          h("h2", null, icon("route"), "Routes"),
          h("span", { class: "spacer" }),
          h("div", { class: "search" }, icon("search"), routeSearch),
          h(
            "button",
            {
              class: "btn sm",
              onclick: async () => {
                await api("POST", `/api/projects/${id}/clear`, { kind: "pages" });
                toast("Page data cleared");
                load();
              },
            },
            icon("ban"),
            "Clear",
          ),
        ),
        h("div", { class: "faint", style: { padding: "10px 16px 0", fontSize: "12px" } }, "Numbers in IDs are grouped as :id. Render = time from route change until the DOM stops changing. Vitals are p75 (the value 75% of visits beat)."),
        routesBox,
      ),
      h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("list"), "Navigation history")), navBox),
    ),
  );

  async function renderSessions() {
    const list = await api("GET", `/api/projects/${id}/sessions`).catch(() => []);
    if (!list.length) return sessionsBox.replaceChildren(h("div", { class: "empty" }, "No open pages. Open the app through its monitored URL to see live tabs here."));
    sessionsBox.replaceChildren(
      h(
        "table",
        { class: "t" },
        h("thead", null, h("tr", null, h("th", null, ""), h("th", null, "Current page"), h("th", null, "Browser"), h("th", { class: "r" }, "On page"), h("th", { class: "r" }, "Session"), h("th", { class: "r" }, "JS heap"), h("th", { class: "r" }, "DOM nodes"), h("th", { class: "r" }, "FPS"), h("th", { class: "r" }, "Long tasks"), h("th", { class: "r" }, "API"), h("th", { class: "r" }, "Errors"))),
        h(
          "tbody",
          null,
          list.map((s) =>
            h(
              "tr",
              null,
              h("td", null, h("span", { class: `dot ${s.visible === false ? "" : "live"}`, title: s.visible === false ? "In background" : "Visible" })),
              h("td", { class: "mono", style: { fontSize: "12px", wordBreak: "break-all" } }, s.url || s.route),
              h("td", { class: "muted", title: s.ua }, browserName(s.ua), s.ip && !/127\.0\.0\.1|::1/.test(s.ip) ? h("div", { class: "faint", style: { fontSize: "11px" } }, s.ip.replace("::ffff:", "")) : null),
              h("td", { class: "r num" }, fmt.duration(Date.now() - (s.routeSince || s.startedAt))),
              h("td", { class: "r num muted" }, fmt.duration(Date.now() - s.startedAt)),
              h("td", { class: "r num" }, s.heap ? fmt.bytes(s.heap) : "–"),
              h("td", { class: `r num ${s.dom > 3000 ? "ni" : ""}` }, s.dom ? fmt.num(s.dom) : "–"),
              h("td", { class: `r num ${s.fps && s.fps < 30 ? "poor" : ""}` }, s.fps ?? "–"),
              h("td", { class: `r num ${s.longTasks ? "ni" : "faint"}`, title: `${fmt.ms(s.longTaskMs)} blocked` }, s.longTasks || 0),
              h("td", { class: "r num" }, s.apiCalls || 0),
              h("td", { class: `r num ${s.errors ? "poor" : "faint"}` }, s.errors || 0),
            ),
          ),
        ),
      ),
    );
  }

  function renderRoutes() {
    const q = routeSearch.value.trim().toLowerCase();
    const list = routes.filter((r) => !q || r.route.toLowerCase().includes(q));
    if (!list.length) return routesBox.replaceChildren(h("div", { class: "empty" }, routes.length ? "No routes match." : "No page views recorded yet."));
    const val = (r, k) => (VITAL_COLS.includes(k) ? (r.vitals[k]?.p75 ?? -1) : (r[k] ?? -1));
    list.sort((a, b) => (val(a, sortKey) > val(b, sortKey) ? 1 : val(a, sortKey) < val(b, sortKey) ? -1 : 0) * sortDir);
    const th = (key, label, right = true, title = "") =>
      h(
        "th",
        { class: right ? "r" : "", style: { cursor: "var(--cur-pointer)" }, title, "aria-sort": sortKey === key ? (sortDir > 0 ? "ascending" : "descending") : null, onclick: () => ((sortDir = sortKey === key ? -sortDir : -1), (sortKey = key), renderRoutes()) },
        label,
        sortKey === key ? (sortDir > 0 ? " ↑" : " ↓") : "",
      );
    routesBox.replaceChildren(
      h(
        "table",
        { class: "t" },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            th("route", "Route", false),
            th("active", "Live"),
            th("views", "Views"),
            th("renderAvg", "Render avg"),
            th("renderP75", "Render p75"),
            th("LCP", "LCP", true, "Largest Contentful Paint (first page load)"),
            th("FCP", "FCP", true, "First Contentful Paint"),
            th("CLS", "CLS", true, "Cumulative Layout Shift while on the route"),
            th("INP", "INP", true, "Slowest interaction while on the route"),
            th("TTFB", "TTFB", true, "Time to first byte (page load)"),
            th("apiCount", "API calls"),
            th("apiAvg", "API avg"),
            th("errors", "Errors"),
            th("lastSeen", "Last visit"),
          ),
        ),
        h(
          "tbody",
          null,
          list.map((r) =>
            h(
              "tr",
              null,
              h("td", { class: "mono", style: { fontSize: "12px" } }, r.route),
              h("td", { class: "r num" }, r.active ? h("span", { class: "pill running" }, r.active) : h("span", { class: "faint" }, "0")),
              h("td", { class: "r num" }, r.views),
              h("td", { class: `r num ${rate("RENDER", r.renderAvg)}` }, fmt.ms(r.renderAvg)),
              h("td", { class: `r num ${rate("RENDER", r.renderP75)}` }, fmt.ms(r.renderP75)),
              VITAL_COLS.map((k) => h("td", { class: `r num ${rate(k, r.vitals[k]?.p75)}`, title: r.vitals[k] ? `${r.vitals[k].n} samples` : "" }, fmt.vital(k, r.vitals[k]?.p75))),
              h("td", { class: "r num" }, r.apiCount, r.apiErrors ? h("span", { class: "poor", style: { fontSize: "11px" } }, ` (${r.apiErrors} ✖)`) : null),
              h("td", { class: `r num ${rate("API", r.apiAvg)}` }, fmt.ms(r.apiAvg)),
              h("td", { class: `r num ${r.errors ? "poor" : "faint"}` }, r.errors),
              h("td", { class: "r num muted", style: { whiteSpace: "nowrap" } }, fmt.ago(r.lastSeen)),
            ),
          ),
        ),
      ),
    );
  }

  async function renderNavs() {
    const navs = await api("GET", `/api/projects/${id}/navs`).catch(() => []);
    if (!navs.length) return navBox.replaceChildren(h("div", { class: "empty" }, "No navigations yet."));
    navBox.replaceChildren(
      h(
        "table",
        { class: "t" },
        h("thead", null, h("tr", null, h("th", null, "Time"), h("th", null, "Type"), h("th", null, "From"), h("th", null, ""), h("th", null, "To"), h("th", { class: "r" }, "Render"))),
        h(
          "tbody",
          null,
          navs
            .slice(-200)
            .reverse()
            .map((n) =>
              h(
                "tr",
                null,
                h("td", { class: "num muted", style: { whiteSpace: "nowrap" } }, fmt.time(n.t)),
                h("td", null, h("span", { class: "chip" }, n.type === "load" ? "full load" : n.type)),
                h("td", { class: "mono muted", style: { fontSize: "12px" } }, n.type === "load" ? "—" : n.from),
                h("td", { class: "faint" }, "→"),
                h("td", { class: "mono", style: { fontSize: "12px" }, title: n.raw }, n.route),
                h("td", { class: `r num ${rate(n.type === "load" ? "DCL" : "RENDER", n.dur)}` }, fmt.ms(n.dur)),
              ),
            ),
        ),
      ),
    );
  }

  async function load() {
    routes = await api("GET", `/api/projects/${id}/routes`).catch(() => []);
    renderRoutes();
    renderNavs();
    renderSessions();
  }

  routeSearch.addEventListener("input", renderRoutes);
  const refresh = throttle(load, 2500);
  const refreshSessions = throttle(renderSessions, 1200);
  const mine = (fn) => (e) => e.projectId === id && fn(e);
  offs.push(on("nav", mine(refresh)), on("vital", mine(refresh)), on("sessions", mine(refreshSessions)), on("cleared", mine(load)));
  const tick = setInterval(refreshSessions, 5000);
  load();

  return {
    destroy() {
      offs.forEach((o) => o());
      clearInterval(tick);
    },
  };
}
