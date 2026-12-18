import { h, icon, cicon, fmt, rate, statusClass, splitUrl, throttle, copyText } from "../../ui.js";
import { api, on, project, state, proxyUrl } from "../../store.js";
import { areaChart } from "../../charts.js";

export function mount(el, id) {
  const offs = [];
  let samples = [];
  let calls = [];
  let errors = [];

  const kpis = h("div", { class: "kpis" });
  const cpuBox = h("div", { class: "panel-body" });
  const memBox = h("div", { class: "panel-body" });
  const hint = h("div");
  const sessionsList = h("div", { class: "list" });
  const recentCalls = h("div", { class: "table-wrap" });
  const recentErrors = h("div", { class: "list" });

  el.append(
    h(
      "div",
      { class: "stack" },
      kpis,
      hint,
      h("div", { class: "grid cols-2" }, h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("cpu"), "CPU"), h("span", { class: "spacer" }), h("span", { class: "faint" }, "process tree")), cpuBox), h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("memory"), "Memory"), h("span", { class: "spacer" }), h("span", { class: "faint" }, "working set")), memBox)),
      h(
        "div",
        { class: "grid cols-2" },
        h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("users"), "Open pages"), h("span", { class: "spacer" }), h("a", { href: `#/p/${id}/pages` }, "All routes →")), sessionsList),
        h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("alert"), "Latest errors"), h("span", { class: "spacer" }), h("a", { href: `#/p/${id}/errors` }, "All errors →")), recentErrors),
      ),
      h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("activity"), "Latest API calls"), h("span", { class: "spacer" }), h("a", { href: `#/p/${id}/api` }, "API log →")), recentCalls),
    ),
  );

  function renderKpis() {
    const p = project(id);
    if (!p) return;
    const r = p.runtime;
    const s = p.summary || {};
    const errRate = s.apiTotal ? (s.apiErrors / s.apiTotal) * 100 : null;
    const up = r.status === "running" || r.status === "external";
    kpis.replaceChildren(
      kpiBox("zap", "Uptime", up && (r.readyAt || r.startedAt) ? fmt.duration(Date.now() - (r.readyAt || r.startedAt)) : "–", r.startedAt && r.readyAt ? `ready in ${fmt.ms(r.readyAt - r.startedAt)}` : r.status),
      kpiBox("cpu", "CPU", fmt.pct(r.cpu), `${samples.at(-1)?.procs ?? "–"} processes`),
      kpiBox("memory", "Memory", fmt.bytes(r.mem), samples.length ? `peak ${fmt.bytes(Math.max(...samples.map((x) => x.mem)))}` : ""),
      kpiBox("activity", "API calls", fmt.num(s.apiTotal || 0), `${s.apiPerMin || 0} in the last minute`),
      kpiBox("gauge", "API latency", h("span", { class: rate("API", s.apiAvg) }, fmt.ms(s.apiAvg)), `p95 ${fmt.ms(s.apiP95)}`),
      kpiBox("ban", "API failures", h("span", { class: errRate > 5 ? "poor" : errRate > 0 ? "ni" : "" }, errRate == null ? "–" : fmt.pct(errRate)), `${fmt.num(s.apiErrors || 0)} failed calls`),
      kpiBox("alert", "JS errors", h("span", { class: s.errorTotal ? "poor" : "" }, fmt.num(s.errorTotal || 0)), `${fmt.num(s.navTotal || 0)} page views`),
    );
  }

  function kpiBox(ic, label, value, sub) {
    return h("div", { class: "kpi" }, h("div", { class: "label" }, cicon(ic), label), h("div", { class: "value" }, value), h("div", { class: "sub" }, sub || " "));
  }

  function renderHint() {
    const p = project(id);
    if (!p) return;
    const s = p.summary || {};
    if (s.apiTotal || s.navTotal || s.activeSessions) return hint.replaceChildren();
    const proxy = proxyUrl(p);
    const snippet = `<script src="http://localhost:${state.settings.port}/agent.js?p=${p.id}"></script>`;
    hint.replaceChildren(
      h(
        "div",
        { class: "notice" },
        icon("info"),
        h(
          "div",
          { style: { minWidth: 0, flex: 1 } },
          h("b", null, "No page data yet"),
          proxy
            ? h("p", null, "Open the app through its monitored URL — ", h("a", { href: proxy, target: "_blank", rel: "noopener" }, proxy), " — and DevHub records API calls, route changes, Web Vitals and errors. No code changes needed.")
            : h("p", null, "The monitoring proxy is off for this project. Turn it on in Edit project, or add this tag to the app's index.html (dev only):"),
          !proxy ? h("div", { class: "codebox", style: { marginTop: "8px" } }, snippet, h("button", { class: "btn sm ghost icon", "aria-label": "Copy snippet", onclick: () => copyText(snippet) }, icon("copy"))) : null,
        ),
      ),
    );
  }

  function renderCharts() {
    const pts = samples.slice(-450);
    cpuBox.replaceChildren(areaChart(pts.map((x) => ({ t: x.t, v: x.cpu })), { color: project(id)?.color, height: 170, format: (v) => `${v.toFixed(0)}%`, width: cpuBox.clientWidth - 32, label: "CPU over time" }));
    memBox.replaceChildren(areaChart(pts.map((x) => ({ t: x.t, v: x.mem })), { color: "#14b8a6", height: 170, format: (v) => fmt.bytes(v), width: memBox.clientWidth - 32, label: "Memory over time" }));
  }

  async function renderSessions() {
    const list = await api("GET", `/api/projects/${id}/sessions`).catch(() => []);
    sessionsList.replaceChildren(
      ...(list.length
        ? list.slice(0, 8).map((s) =>
            h(
              "div",
              { class: "item" },
              h("span", { class: `dot ${s.visible === false ? "" : "live"}`, title: s.visible === false ? "Tab in background" : "Visible" }),
              h("div", { class: "grow" }, h("div", { class: "mono ellipsis" }, s.url || s.route), h("div", { class: "faint", style: { fontSize: "12px" } }, `${browserName(s.ua)} · on page ${fmt.duration(Date.now() - (s.routeSince || s.startedAt))}`)),
              h("div", { class: "num muted", style: { fontSize: "12px", textAlign: "right" } }, s.heap ? fmt.bytes(s.heap) : "", s.fps ? h("div", null, `${s.fps} fps`) : null),
            ),
          )
        : [h("div", { class: "empty" }, "No open pages right now.")]),
    );
  }

  function renderCalls() {
    const last = calls.slice(-10).reverse();
    if (!last.length) return recentCalls.replaceChildren(h("div", { class: "empty" }, "No API calls captured yet."));
    recentCalls.replaceChildren(
      h(
        "table",
        { class: "t" },
        h("thead", null, h("tr", null, h("th", null, "Time"), h("th", null, "Method"), h("th", null, "Status"), h("th", null, "URL"), h("th", { class: "r" }, "Duration"))),
        h(
          "tbody",
          null,
          last.map((c) => {
            const u = splitUrl(c.url);
            return h(
              "tr",
              { class: "click", onclick: () => (location.hash = `#/p/${id}/api`) },
              h("td", { class: "num muted" }, fmt.time(c.t)),
              h("td", null, h("span", { class: `method ${c.method}` }, c.method)),
              h("td", null, h("span", { class: `status ${statusClass(c.status)}` }, c.status || "ERR")),
              h("td", { class: "url", title: c.url }, h("span", { class: "host" }, u.host), u.path),
              h("td", { class: `r num ${c.ok ? rate("API", c.dur) : "poor"}` }, fmt.ms(c.dur)),
            );
          }),
        ),
      ),
    );
  }

  function renderErrors() {
    const last = errors.slice(-6).reverse();
    recentErrors.replaceChildren(
      ...(last.length
        ? last.map((e) => h("div", { class: "item" }, h("span", { class: "chip" }, e.kind), h("div", { class: "grow" }, h("div", { class: "mono ellipsis poor", title: e.msg }, e.msg), h("div", { class: "faint", style: { fontSize: "12px" } }, `${e.route} · ${fmt.ago(e.t)}`))))
        : [h("div", { class: "empty" }, "No errors. Nice.")]),
    );
  }

  const refreshKpis = throttle(() => {
    renderKpis();
    renderHint();
  }, 800);
  const refreshCharts = throttle(renderCharts, 2000);
  const refreshSessions = throttle(renderSessions, 1500);
  const refreshCalls = throttle(renderCalls, 600);

  (async () => {
    const [m, a, e] = await Promise.all([api("GET", `/api/projects/${id}/metrics`), api("GET", `/api/projects/${id}/api?limit=50`), api("GET", `/api/projects/${id}/errors`)]).catch(() => [{ samples: [] }, [], []]);
    samples = m.samples || [];
    calls = a || [];
    errors = e || [];
    renderKpis();
    renderHint();
    renderCharts();
    renderCalls();
    renderErrors();
    renderSessions();
  })();

  const mine = (fn) => (e) => e.projectId === id && fn(e);
  offs.push(
    on("status", mine(refreshKpis)),
    on("summary", mine(refreshKpis)),
    on(
      "sample",
      mine((e) => {
        samples.push(e.data);
        if (samples.length > 900) samples.shift();
        refreshKpis();
        refreshCharts();
      }),
    ),
    on(
      "api",
      mine((e) => {
        calls.push(e.data);
        if (calls.length > 50) calls.shift();
        refreshCalls();
      }),
    ),
    on(
      "error",
      mine((e) => {
        errors.push(e.data);
        renderErrors();
      }),
    ),
    on("sessions", mine(refreshSessions)),
    on(
      "cleared",
      mine(() => {
        samples = [];
        calls = [];
        errors = [];
        renderCharts();
        renderCalls();
        renderErrors();
      }),
    ),
  );
  const ro = new ResizeObserver(refreshCharts);
  ro.observe(el);
  const tick = setInterval(() => {
    refreshKpis();
    refreshSessions();
  }, 5000);

  return {
    destroy() {
      offs.forEach((o) => o());
      ro.disconnect();
      clearInterval(tick);
    },
  };
}

export function browserName(ua = "") {
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/Chrome\//.test(ua)) return /Mobile/.test(ua) ? "Chrome mobile" : "Chrome";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Safari\//.test(ua)) return /Mobile/.test(ua) ? "Safari iOS" : "Safari";
  return ua ? "Browser" : "Unknown";
}
