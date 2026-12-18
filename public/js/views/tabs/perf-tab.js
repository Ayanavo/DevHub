import { h, icon, fmt, rate, throttle, THRESHOLDS } from "../../ui.js";
import { api, on, project } from "../../store.js";
import { areaChart } from "../../charts.js";

const VITALS = [
  ["LCP", "Largest Contentful Paint", "When the main content shows up"],
  ["FCP", "First Contentful Paint", "First text or image painted"],
  ["INP", "Interaction to Next Paint", "Slowest click / key response per route"],
  ["CLS", "Cumulative Layout Shift", "How much the layout jumps"],
  ["TTFB", "Time to First Byte", "Dev server response time"],
  ["DCL", "DOM Content Loaded", "HTML parsed and scripts run"],
  ["LOAD", "Page load", "All resources finished"],
];

const p75 = (arr) => {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(0.75 * s.length) - 1)];
};

export function mount(el, id) {
  const offs = [];
  let samples = [];
  let vitals = [];
  let calls = [];

  const vitalsGrid = h("div", { class: "kpis", style: { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))" } });
  const cpuBox = h("div", { class: "panel-body" });
  const memBox = h("div", { class: "panel-body" });
  const apiBox = h("div", { class: "panel-body" });
  const procBox = h("div", { class: "panel-body" });

  el.append(
    h(
      "div",
      { class: "stack" },
      h("section", null, h("div", { class: "row", style: { marginBottom: "10px" } }, h("h2", { style: { margin: 0, fontSize: "13px", fontWeight: 600 } }, "Web Vitals"), h("span", { class: "faint", style: { fontSize: "12px" } }, "p75 of the last 1,500 samples across all routes — per-route numbers are under Pages & routes")), vitalsGrid),
      h("div", { class: "grid cols-2" }, panel("cpu", "CPU (process tree)", cpuBox), panel("memory", "Memory (working set)", memBox)),
      h("div", { class: "grid cols-2" }, panel("activity", "API latency p75 per minute", apiBox), panel("layers", "Processes in tree", procBox)),
    ),
  );

  function panel(ic, title, body) {
    return h("section", { class: "panel" }, h("div", { class: "panel-head" }, h("h2", null, icon(ic), title)), body);
  }

  function renderVitals() {
    const by = {};
    for (const v of vitals) (by[v.name] ||= []).push(v.value);
    vitalsGrid.replaceChildren(
      ...VITALS.map(([k, name, desc]) => {
        const vals = by[k] || [];
        const val = p75(vals);
        const [g, p] = THRESHOLDS[k];
        const good = vals.filter((v) => v <= g).length;
        const poor = vals.filter((v) => v > p).length;
        const ni = vals.length - good - poor;
        const pc = (n) => (vals.length ? (n / vals.length) * 100 : 0);
        return h(
          "div",
          { class: "vital", title: `${name}: good ≤ ${k === "CLS" ? g : fmt.ms(g)}, poor > ${k === "CLS" ? p : fmt.ms(p)}` },
          h("div", { class: "top" }, h("span", { class: "name" }, k), h("span", { class: "faint", style: { fontSize: "11px" } }, vals.length ? `${vals.length} samples` : "no data")),
          h("div", { class: `val ${rate(k, val)}` }, fmt.vital(k, val)),
          h("div", { class: "dist", "aria-label": `${pc(good).toFixed(0)}% good, ${pc(ni).toFixed(0)}% needs improvement, ${pc(poor).toFixed(0)}% poor` }, h("i", { style: { width: `${pc(good)}%` } }), h("i", { style: { width: `${pc(ni)}%` } }), h("i", { style: { width: `${pc(poor)}%` } })),
          h("div", { class: "desc" }, desc),
        );
      }),
    );
  }

  function renderCharts() {
    const color = project(id)?.color;
    const w = (box) => box.clientWidth - 32;
    cpuBox.replaceChildren(areaChart(samples.map((x) => ({ t: x.t, v: x.cpu })), { color, height: 200, format: (v) => `${v.toFixed(0)}%`, width: w(cpuBox), label: "CPU over time" }));
    memBox.replaceChildren(areaChart(samples.map((x) => ({ t: x.t, v: x.mem })), { color: "#14b8a6", height: 200, format: fmt.bytes, width: w(memBox), label: "Memory over time" }));
    procBox.replaceChildren(areaChart(samples.map((x) => ({ t: x.t, v: x.procs || 0 })), { color: "#a855f7", height: 200, format: (v) => v.toFixed(0), width: w(procBox), label: "Process count" }));
    // bucket API calls per minute → p75
    const buckets = new Map();
    for (const c of calls) {
      const m = Math.floor(c.t / 60000) * 60000;
      if (!buckets.has(m)) buckets.set(m, []);
      buckets.get(m).push(c.dur);
    }
    const pts = [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([t, d]) => ({ t, v: p75(d) }));
    apiBox.replaceChildren(pts.length >= 2 ? areaChart(pts, { color: "#f59e0b", height: 200, format: (v) => fmt.ms(v), width: w(apiBox), label: "API latency per minute" }) : h("div", { class: "empty" }, "Needs API calls from at least two different minutes."));
  }

  async function load() {
    const [m, a] = await Promise.all([api("GET", `/api/projects/${id}/metrics`), api("GET", `/api/projects/${id}/api?limit=3000`)]).catch(() => [{ samples: [], vitals: [] }, []]);
    samples = m.samples || [];
    vitals = m.vitals || [];
    calls = a || [];
    renderVitals();
    renderCharts();
  }

  const refreshCharts = throttle(renderCharts, 3000);
  const refreshVitals = throttle(renderVitals, 1500);
  const mine = (fn) => (e) => e.projectId === id && fn(e);
  offs.push(
    on(
      "sample",
      mine((e) => {
        samples.push(e.data);
        if (samples.length > 900) samples.shift();
        refreshCharts();
      }),
    ),
    on(
      "vital",
      mine((e) => {
        vitals.push(e.data);
        refreshVitals();
      }),
    ),
    on(
      "api",
      mine((e) => {
        calls.push(e.data);
        refreshCharts();
      }),
    ),
    on("cleared", mine(load)),
  );
  const ro = new ResizeObserver(refreshCharts);
  ro.observe(el);
  load();

  return {
    destroy() {
      offs.forEach((o) => o());
      ro.disconnect();
    },
  };
}
