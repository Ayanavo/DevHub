import { h, icon, fmt, rate, statusClass, splitUrl, debounce, throttle, download, toast, openDialog, copyText } from "../../ui.js";
import { api, on, project } from "../../store.js";
import { latencyBars } from "../../charts.js";

const STATUS_TEXT = { 200: "OK", 201: "Created", 202: "Accepted", 204: "No Content", 301: "Moved Permanently", 302: "Found", 304: "Not Modified", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 415: "Unsupported Media Type", 422: "Unprocessable Content", 429: "Too Many Requests", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout" };

const LIMIT = 3000;

const endpointKey = (c) => {
  const u = splitUrl(c.url);
  const path = u.path
    .split("?")[0]
    .split("/")
    .map((s) => (/^\d+$/.test(s) || /^[0-9a-f-]{20,}$/i.test(s) ? ":id" : s))
    .join("/");
  return { key: `${c.method} ${u.host}${path}`, host: u.host, path };
};
const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};

export function mount(el, id) {
  const offs = [];
  let calls = [];
  let mode = "calls";
  let paused = false;
  let buffered = [];
  const f = { q: "", scope: "all", method: "", status: "", route: "" };

  const search = h("input", { class: "input", type: "search", placeholder: "Search URL, status, payload…", "aria-label": "Search API calls" });
  const scopeSel = h("select", { class: "select", "aria-label": "Search in", title: "Where the search looks" }, [["all", "Everywhere"], ["url", "URL only"], ["req", "Request payload"], ["res", "Response body"]].map(([v, l]) => h("option", { value: v }, l)));
  const methodSel = h("select", { class: "select", "aria-label": "Method" }, ["", "GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => h("option", { value: m }, m || "All methods")));
  const statusSel = h(
    "select",
    { class: "select", "aria-label": "Status" },
    [
      ["", "All statuses"],
      ["ok", "Successful"],
      ["fail", "Failed (4xx, 5xx, network)"],
      ["2", "2xx"],
      ["3", "3xx"],
      ["4", "4xx"],
      ["5", "5xx"],
      ["0", "Network error"],
      ["slow", "Slow (> 1 s)"],
    ].map(([v, l]) => h("option", { value: v }, l)),
  );
  const routeSel = h("select", { class: "select", "aria-label": "Page" }, h("option", { value: "" }, "All pages"));
  const modeSeg = h("div", { class: "seg", role: "group", "aria-label": "View" }, h("button", { type: "button", "aria-pressed": "true", dataset: { m: "calls" } }, "Calls"), h("button", { type: "button", "aria-pressed": "false", dataset: { m: "endpoints" } }, "Endpoints"));
  const pauseBtn = h("button", { class: "btn sm", title: "Pause the live feed" }, icon("pause"), "Pause");
  const stats = h("div", { class: "kpis" });
  const chartBox = h("div", { class: "panel-body" });
  const tableBox = h("div", { class: "table-wrap", style: { "--table-max": "calc(100vh - 260px)" } });
  const countEl = h("span", { class: "faint num", style: { fontSize: "12px" } });

  el.append(
    h(
      "div",
      { class: "stack" },
      stats,
      h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon("activity"), "Latency per call"), h("span", { class: "spacer" }), h("div", { class: "legend" }, h("span", null, h("i", { style: { background: "#22c55e" } }), "< 300 ms"), h("span", null, h("i", { style: { background: "#eab308" } }), "300 ms – 1 s"), h("span", null, h("i", { style: { background: "#f59e0b" } }), "> 1 s"), h("span", null, h("i", { style: { background: "#ef4444" } }), "failed"))), chartBox),
      h(
        "section",
        { class: "panel" },
        h(
          "div",
          { class: "toolbar" },
          h("div", { class: "search" }, icon("search"), search),
          scopeSel,
          methodSel,
          statusSel,
          routeSel,
          modeSeg,
          h("span", { class: "spacer" }),
          countEl,
          pauseBtn,
          h("button", { class: "btn sm", onclick: () => download(`${project(id)?.name || id}-api-calls.json`, JSON.stringify(filtered(), null, 2)) }, icon("download"), "Export"),
          h(
            "button",
            {
              class: "btn sm",
              onclick: async () => {
                await api("POST", `/api/projects/${id}/clear`, { kind: "api" });
                calls = [];
                renderAll();
                toast("API log cleared");
              },
            },
            icon("ban"),
            "Clear",
          ),
        ),
        tableBox,
      ),
    ),
  );

  // text the list search looks at, by scope
  function searchText(c) {
    if (f.scope === "url") return c.url;
    if (f.scope === "req") return c.req || "";
    if (f.scope === "res") return c.res || "";
    return `${c.url} ${c.status} ${c.method} ${c.req || ""} ${c.res || ""} ${c.err || ""}`;
  }
  // where a body matched: a short excerpt with the hit highlighted, shown under the URL
  function matchSnippet(c) {
    const q = f.q.toLowerCase();
    if (!q || f.scope === "url" || c.url.toLowerCase().includes(q)) return null;
    for (const [label, text, key] of [["Payload", c.req, "req"], ["Response", c.res, "res"]]) {
      if (!text || (f.scope !== "all" && f.scope !== key)) continue;
      const i = text.toLowerCase().indexOf(q);
      if (i < 0) continue;
      const from = Math.max(0, i - 28);
      const to = Math.min(text.length, i + q.length + 40);
      const clip = (t) => t.replace(/\s+/g, " ");
      return h("div", { class: "match-snip" }, h("span", { class: "lbl" }, label), from ? "…" : "", clip(text.slice(from, i)), h("mark", null, clip(text.slice(i, i + q.length))), clip(text.slice(i + q.length, to)), to < text.length ? "…" : "");
    }
    return null;
  }

  function filtered() {
    const q = f.q.toLowerCase();
    return calls.filter((c) => {
      if (f.method && c.method !== f.method) return false;
      if (f.route && c.route !== f.route) return false;
      if (f.status) {
        if (f.status === "ok" && !c.ok) return false;
        if (f.status === "fail" && c.ok) return false;
        if (f.status === "slow" && c.dur <= 1000) return false;
        if (/^\d$/.test(f.status) && String(c.status || 0)[0] !== f.status) return false;
      }
      if (q && !searchText(c).toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderStats(list) {
    const durs = list.map((c) => c.dur);
    const failed = list.filter((c) => !c.ok).length;
    const slowest = list.reduce((m, c) => (!m || c.dur > m.dur ? c : m), null);
    const bytes = list.reduce((a, c) => a + (c.size || 0), 0);
    stats.replaceChildren(
      box("Calls", fmt.num(list.length), list.length !== calls.length ? `of ${fmt.num(calls.length)} captured` : "captured (newest kept)"),
      box("Average", h("span", { class: rate("API", avg(durs)) }, fmt.ms(avg(durs))), `median ${fmt.ms(pct(durs, 50))}`),
      box("p95", h("span", { class: rate("API", pct(durs, 95)) }, fmt.ms(pct(durs, 95))), `p99 ${fmt.ms(pct(durs, 99))}`),
      box("Failed", h("span", { class: failed ? "poor" : "" }, fmt.num(failed)), list.length ? `${((failed / list.length) * 100).toFixed(1)}% of calls` : ""),
      box("Slowest", fmt.ms(slowest?.dur), slowest ? splitUrl(slowest.url).path : ""),
      box("Transferred", fmt.bytes(bytes), "by Content-Length"),
    );
  }
  const box = (label, value, sub) => h("div", { class: "kpi" }, h("div", { class: "label" }, label), h("div", { class: "value" }, value), h("div", { class: "sub", title: typeof sub === "string" ? sub : "" }, sub || " "));
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  function renderTable(list) {
    countEl.textContent = paused && buffered.length ? `${buffered.length} new while paused` : "";
    if (!list.length) {
      tableBox.replaceChildren(h("div", { class: "empty" }, h("div", { class: "icon-wrap" }, icon("activity")), h("h3", null, calls.length ? "No calls match these filters" : "No API calls yet"), h("p", null, calls.length ? "Clear a filter to see more." : "Open the app through its monitored URL; every fetch / XHR it makes appears here live.")));
      return;
    }
    if (mode === "endpoints") return renderEndpoints(list);
    const rows = list.slice(-600).reverse();
    const max = Math.max(...rows.map((c) => c.dur), 1);
    tableBox.replaceChildren(
      h(
        "table",
        { class: "t" },
        h("thead", null, h("tr", null, h("th", null, "Time"), h("th", null, "Method"), h("th", null, "Status"), h("th", null, "URL"), h("th", null, "Page"), h("th", { class: "r" }, "Size"), h("th", { class: "r" }, "Duration"))),
        h(
          "tbody",
          null,
          rows.map((c) => {
            const u = splitUrl(c.url);
            const cls = c.ok ? rate("API", c.dur) : "poor";
            return h(
              "tr",
              { class: `click ${c._fresh ? "fresh" : ""}`, onclick: () => detail(c), tabindex: 0, onkeydown: (e) => e.key === "Enter" && detail(c) },
              h("td", { class: "num muted", style: { whiteSpace: "nowrap" } }, fmt.timeMs(c.t)),
              h("td", null, h("span", { class: `method ${c.method}` }, c.method)),
              h("td", null, h("span", { class: `status ${statusClass(c.status)}`, title: c.err || "" }, c.status || "ERR")),
              h("td", { class: "url", title: c.url }, h("span", { class: "host" }, u.host), u.path, matchSnippet(c)),
              h("td", { class: "mono muted ellipsis", style: { maxWidth: "180px", fontSize: "12px" }, title: c.route }, c.route),
              h("td", { class: "r num muted" }, c.size ? fmt.bytes(c.size) : "–"),
              h("td", { class: `r num ${cls}` }, h("div", { class: "durbar" }, h("i", { style: { width: `${Math.max(2, (c.dur / max) * 70)}px` } }), fmt.ms(c.dur))),
            );
          }),
        ),
      ),
    );
    calls.forEach((c) => delete c._fresh);
  }

  function renderEndpoints(list) {
    const groups = new Map();
    for (const c of list) {
      const { key, host, path } = endpointKey(c);
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { key, method: c.method, host, path, durs: [], failed: 0, last: 0, statuses: new Map() }));
      g.durs.push(c.dur);
      if (!c.ok) g.failed++;
      g.last = Math.max(g.last, c.t);
      g.statuses.set(c.status, (g.statuses.get(c.status) || 0) + 1);
    }
    const rows = [...groups.values()].sort((a, b) => b.durs.length - a.durs.length);
    tableBox.replaceChildren(
      h(
        "table",
        { class: "t" },
        h("thead", null, h("tr", null, h("th", null, "Method"), h("th", null, "Endpoint"), h("th", { class: "r" }, "Calls"), h("th", { class: "r" }, "Avg"), h("th", { class: "r" }, "p95"), h("th", { class: "r" }, "Max"), h("th", { class: "r" }, "Failed"), h("th", null, "Statuses"), h("th", { class: "r" }, "Last"))),
        h(
          "tbody",
          null,
          rows.map((g) =>
            h(
              "tr",
              {
                class: "click",
                title: "Show these calls",
                onclick: () => {
                  search.value = g.path;
                  f.q = g.path;
                  methodSel.value = g.method;
                  f.method = g.method;
                  setMode("calls");
                },
              },
              h("td", null, h("span", { class: `method ${g.method}` }, g.method)),
              h("td", { class: "url", title: g.key }, h("span", { class: "host" }, g.host), g.path),
              h("td", { class: "r num" }, g.durs.length),
              h("td", { class: `r num ${rate("API", avg(g.durs))}` }, fmt.ms(avg(g.durs))),
              h("td", { class: `r num ${rate("API", pct(g.durs, 95))}` }, fmt.ms(pct(g.durs, 95))),
              h("td", { class: "r num muted" }, fmt.ms(Math.max(...g.durs))),
              h("td", { class: `r num ${g.failed ? "poor" : "faint"}` }, g.failed),
              h("td", null, h("div", { class: "row", style: { gap: "4px" } }, [...g.statuses].map(([s, n]) => h("span", { class: `status ${statusClass(s)}`, style: { fontSize: "11px" } }, `${s || "ERR"}×${n}`)))),
              h("td", { class: "r num muted", style: { whiteSpace: "nowrap" } }, fmt.ago(g.last)),
            ),
          ),
        ),
      ),
    );
  }

  function renderRoutes() {
    const routes = [...new Set(calls.map((c) => c.route))].sort();
    const cur = routeSel.value;
    routeSel.replaceChildren(h("option", { value: "" }, "All pages"), ...routes.map((r) => h("option", { value: r }, r)));
    routeSel.value = routes.includes(cur) ? cur : "";
  }

  function renderChart(list) {
    chartBox.replaceChildren(latencyBars(list.slice(-160), { height: 140, width: chartBox.clientWidth - 32 }));
  }

  function renderAll() {
    const list = filtered();
    renderStats(list);
    renderChart(list);
    renderTable(list);
  }

  function detail(c) {
    const u = splitUrl(c.url);
    let url;
    try {
      url = new URL(c.url);
    } catch {
      url = null;
    }
    const params = url ? [...url.searchParams.entries()] : [];
    const fetchSnippet = `await fetch(${JSON.stringify(c.url)}, { method: "${c.method}"${c.req ? `, headers: { "Content-Type": "application/json" }, body: ${JSON.stringify(c.req)}` : ""} });`;
    const pretty = (s) => {
      try {
        return JSON.stringify(JSON.parse(s), null, 2);
      } catch {
        return s;
      }
    };
    const isJson = (s, ct) => /json/i.test(ct || "") || /^\s*[[{]/.test(s || "");
    const copyBtn = (label, text) => h("button", { type: "button", class: "btn sm ghost icon", "aria-label": label, title: label, onclick: () => copyText(text) }, icon("copy"));
    const section = (title, extra, ...body) => h("section", { class: "call-sec" }, h("div", { class: "call-sec-head" }, h("h3", null, title), extra || null), ...body);

    // why a response body may be missing
    const noBody = () => {
      if (c.status === 0) return "The request didn't get a response (network error, CORS or aborted).";
      if (c.status === 204 || c.status === 304) return `${c.status} ${STATUS_TEXT[c.status]}: the server sent no body.`;
      if (/login|logout|auth|token|password|passwd|secret|otp/i.test(c.url)) return "Not captured: the URL looks like a sign-in or token call, so DevHub never records its bodies.";
      if (c.resTrimmed) return "Not kept anymore: DevHub keeps full response bodies for the newest 300 calls.";
      if (c.ct && !/json|text\/|xml|javascript|graphql|problem/i.test(c.ct)) return `Not captured: the response is ${c.ct.split(";")[0]}, not text.`;
      return "No body was recorded for this call. Calls from before this DevHub update only kept bodies when they failed.";
    };
    const resText = c.res != null ? (isJson(c.res, c.ct) ? pretty(c.res) : c.res) : null;
    const reqText = c.req ? pretty(c.req) : null;

    // ---- find in payload / response: highlights every hit, Enter / ↑↓ step through them
    const boxes = []; // { el, text }
    const searchBox = (cls, text, btn) => {
      const el = h("div", { class: cls }, text, btn);
      boxes.push({ el, text, btn });
      return el;
    };
    const findInput = h("input", { class: "input", type: "search", placeholder: "Find in payload and response…", "aria-label": "Find in payload and response" });
    const findCount = h("span", { class: "find-count" });
    let hits = [];
    let at = -1;
    const go = (i) => {
      if (!hits.length) return;
      hits[at]?.classList.remove("cur");
      at = (i + hits.length) % hits.length;
      hits[at].classList.add("cur");
      hits[at].scrollIntoView({ block: "center", behavior: "smooth" });
      findCount.textContent = `${at + 1} / ${hits.length}`;
    };
    const runFind = () => {
      const q = findInput.value;
      const ql = q.toLowerCase();
      hits = [];
      at = -1;
      for (const b of boxes) {
        if (!q) {
          b.el.replaceChildren(b.text, b.btn);
          continue;
        }
        const parts = [];
        const low = b.text.toLowerCase();
        let from = 0;
        for (let i = low.indexOf(ql); i >= 0; i = low.indexOf(ql, i + ql.length)) {
          parts.push(b.text.slice(from, i));
          const m = h("mark", null, b.text.slice(i, i + q.length));
          hits.push(m);
          parts.push(m);
          from = i + q.length;
        }
        parts.push(b.text.slice(from));
        b.el.replaceChildren(...parts, b.btn);
      }
      findCount.textContent = q ? (hits.length ? "" : "No matches") : "";
      findCount.classList.toggle("none", !!q && !hits.length);
      if (hits.length) go(0);
    };
    findInput.addEventListener("input", debounce(runFind, 120));
    findInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === "ArrowDown") (e.preventDefault(), go(at + (e.shiftKey ? -1 : 1)));
      else if (e.key === "ArrowUp") (e.preventDefault(), go(at - 1));
    });
    const navBtn = (dir, label) => h("button", { type: "button", class: "btn sm ghost icon", "aria-label": label, title: label, onclick: () => go(at + dir) }, icon("chevron", dir < 0 ? "up" : "down"));
    const findBar = reqText || resText ? h("div", { class: "find-bar" }, icon("search"), findInput, findCount, navBtn(-1, "Previous match"), navBtn(1, "Next match")) : null;

    openDialog({
      title: h("span", { class: "call-title" }, h("span", { class: `method lg ${c.method}` }, c.method), h("span", { class: "mono ellipsis", title: c.url }, u.path)),
      subtitle: `${new Date(c.t).toLocaleString()} · on page ${c.route}`,
      drawer: true,
      closedby: "any",
      onOpen(dlg) {
        // carry the list search into the drawer when it looked inside bodies
        if (findBar && f.q && f.scope !== "url") {
          findInput.value = f.q;
          runFind();
        }
        if (findBar) requestAnimationFrame(() => findInput.focus({ preventScroll: true }));
        dlg.addEventListener("keydown", (e) => {
          if (findBar && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
            e.preventDefault();
            findInput.focus();
            findInput.select();
          }
        });
      },
      body: h(
        "div",
        { class: "stack call-detail", style: { gap: "14px" } },
        findBar,
        h(
          "div",
          { class: "call-summary" },
          h("div", null, h("span", { class: "k" }, "Method"), h("span", { class: `method ${c.method}` }, c.method)),
          h("div", null, h("span", { class: "k" }, "Status"), h("span", { class: `status ${statusClass(c.status)}` }, c.status ? `${c.status} ${STATUS_TEXT[c.status] || ""}`.trim() : "Failed")),
          h("div", null, h("span", { class: "k" }, "Duration"), h("b", { class: c.ok ? rate("API", c.dur) : "poor" }, fmt.ms(c.dur))),
          h("div", null, h("span", { class: "k" }, "Size"), h("b", null, c.size ? fmt.bytes(c.size) : c.resLen ? `${fmt.bytes(c.resLen)}*` : "–")),
        ),
        c.err ? h("div", { class: "notice warn" }, icon("alert"), h("div", null, h("b", null, "Error"), h("p", null, c.err))) : null,

        section(
          "Request",
          null,
          h("dl", { class: "kv" }, h("dt", null, "URL"), h("dd", { class: "mono", style: { wordBreak: "break-all" } }, c.url), h("dt", null, "Host"), h("dd", { class: "mono" }, u.host || "–"), h("dt", null, "Transport"), h("dd", null, c.type === "xhr" ? "XMLHttpRequest (Angular HttpClient default)" : "fetch")),
          params.length ? h("table", { class: "t params" }, h("thead", null, h("tr", null, h("th", null, "Query parameter"), h("th", null, "Value"))), h("tbody", null, params.map(([k, v]) => h("tr", null, h("td", { class: "mono" }, k), h("td", { class: "mono" }, v))))) : null,
          reqText ? h("div", { class: "field" }, h("span", { class: "lbl" }, "Body"), searchBox("codebox", reqText, copyBtn("Copy request body", c.req))) : h("p", { class: "faint small" }, "No request body."),
        ),

        section(
          "Response",
          h("span", { class: "faint small mono" }, [c.ct ? c.ct.split(";")[0] : null, c.resLen ? fmt.bytes(c.resLen) : null].filter(Boolean).join(" · ")),
          resText != null
            ? h(
                "div",
                { class: "field" },
                searchBox("codebox response", resText || "(empty body)", copyBtn("Copy response body", c.res)),
                c.resCut ? h("p", { class: "faint small" }, `Showing the first ${fmt.num(c.res.length)} of ${fmt.num(c.resLen)} characters.`) : null,
              )
            : h("p", { class: "faint small" }, noBody()),
        ),

        section("Replay with fetch", null, h("div", { class: "codebox" }, fetchSnippet, copyBtn("Copy fetch snippet", fetchSnippet))),
        h("p", { class: "faint small", style: { margin: 0 } }, "Request and response bodies are kept for text and JSON calls (up to 16 KB each, full responses for the newest 300 calls). Calls to URLs containing login, auth, token, password, secret or otp are never captured with bodies."),
      ),
    });
  }

  const setMode = (m) => {
    mode = m;
    modeSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === m)));
    renderAll();
  };
  modeSeg.addEventListener("click", (e) => e.target.closest("button") && setMode(e.target.closest("button").dataset.m));
  search.addEventListener(
    "input",
    debounce(() => {
      f.q = search.value.trim();
      renderAll();
    }, 150),
  );
  scopeSel.addEventListener("change", () => ((f.scope = scopeSel.value), renderAll()));
  methodSel.addEventListener("change", () => ((f.method = methodSel.value), renderAll()));
  statusSel.addEventListener("change", () => ((f.status = statusSel.value), renderAll()));
  routeSel.addEventListener("change", () => ((f.route = routeSel.value), renderAll()));
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.replaceChildren(icon(paused ? "play" : "pause"), paused ? "Resume" : "Pause");
    pauseBtn.classList.toggle("on", paused);
    if (!paused && buffered.length) {
      calls.push(...buffered);
      buffered = [];
      if (calls.length > LIMIT) calls = calls.slice(-LIMIT);
      renderRoutes();
      renderAll();
    } else renderTable(filtered());
  });

  let pointerDown = false;
  tableBox.addEventListener("pointerdown", () => (pointerDown = true));
  const onUp = () => setTimeout(() => (pointerDown = false), 50);
  document.addEventListener("pointerup", onUp);
  offs.push(() => document.removeEventListener("pointerup", onUp));
  const refresh = throttle(() => {
    if (pointerDown) return refresh(); // rebuilding rows mid-click would swallow the click
    renderRoutes();
    renderAll();
  }, 700);

  api("GET", `/api/projects/${id}/api?limit=${LIMIT}`)
    .then((data) => {
      calls = data || [];
      renderRoutes();
      renderAll();
    })
    .catch(() => renderAll());

  offs.push(
    on("api", (e) => {
      if (e.projectId !== id) return;
      e.data._fresh = true;
      if (paused) {
        buffered.push(e.data);
        countEl.textContent = `${buffered.length} new while paused`;
        return;
      }
      calls.push(e.data);
      if (calls.length > LIMIT) calls.shift();
      refresh();
    }),
    on("cleared", (e) => {
      if (e.projectId === id && (e.data.kind === "api" || e.data.kind === "all")) {
        calls = [];
        renderAll();
      }
    }),
  );
  const ro = new ResizeObserver(throttle(() => renderChart(filtered()), 500));
  ro.observe(chartBox);

  return {
    destroy() {
      offs.forEach((o) => o());
      ro.disconnect();
    },
  };
}
