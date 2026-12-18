// Dependency-free SVG charts. Each returns an <svg> element sized by viewBox, so it scales with its container.

const NS = "http://www.w3.org/2000/svg";
const svgEl = (markup, viewBox, cls = "chart", label = "") => {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", viewBox);
  s.setAttribute("preserveAspectRatio", cls === "spark" ? "none" : "xMidYMid meet");
  s.setAttribute("class", cls);
  s.setAttribute("role", "img");
  if (label) s.setAttribute("aria-label", label);
  s.innerHTML = markup;
  return s;
};

export function sparkline(values, color = "var(--accent-solid)", label = "") {
  const W = 120;
  const H = 26;
  const vals = values.filter((v) => Number.isFinite(v));
  if (vals.length < 2) return svgEl(`<line x1="0" y1="${H - 1}" x2="${W}" y2="${H - 1}" stroke="var(--border-strong)" stroke-dasharray="3 3"/>`, `0 0 ${W} ${H}`, "spark", label);
  const max = Math.max(...vals) || 1;
  const min = Math.min(...vals, 0);
  const span = max - min || 1;
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, H - 2 - ((v - min) / span) * (H - 4)]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  return svgEl(
    `<path d="${line}L${W},${H}L0,${H}Z" fill="${color}" opacity=".14"/><path d="${line}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`,
    `0 0 ${W} ${H}`,
    "spark",
    label,
  );
}

/**
 * Time-series area chart.
 * points: [{t, v}] · format: value → label for the y axis
 */
export function areaChart(points, { color = "var(--accent-solid)", height = 180, format = (v) => v, max: fixedMax, label = "", width = 600 } = {}) {
  const W = Math.max(280, Math.round(width));
  const H = height;
  const pad = { l: 44, r: 8, t: 10, b: 22 };
  const wrap = document.createElement("div");
  wrap.style.position = "relative";
  if (points.length < 2) {
    wrap.append(svgEl(`<text x="${W / 2}" y="${H / 2}" text-anchor="middle">Waiting for samples…</text>`, `0 0 ${W} ${H}`, "chart", label));
    return wrap;
  }
  const t0 = points[0].t;
  const t1 = points.at(-1).t;
  const max = fixedMax ?? niceMax(Math.max(...points.map((p) => p.v)) * 1.1);
  const x = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - Math.min(v, max) / (max || 1)) * (H - pad.t - pad.b);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  let grid = "";
  for (let i = 0; i <= 3; i++) {
    const v = (max / 3) * i;
    const yy = y(v);
    grid += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/><text x="${pad.l - 6}" y="${yy + 3}" text-anchor="end">${format(v)}</text>`;
  }
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const t = t0 + ((t1 - t0) / ticks) * i;
    grid += `<text x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === ticks ? "end" : "middle"}">${new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</text>`;
  }
  const gid = `g${Math.random().toString(36).slice(2, 7)}`;
  const svg = svgEl(
    `<defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".28"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
     ${grid}
     <path d="${line}L${x(t1)},${y(0)}L${x(t0)},${y(0)}Z" fill="url(#${gid})"/>
     <path d="${line}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
     <line class="cursor" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}" stroke="var(--border-strong)" visibility="hidden"/>
     <circle class="cursor-dot" r="3.5" fill="${color}" visibility="hidden"/>`,
    `0 0 ${W} ${H}`,
    "chart",
    label,
  );
  svg.style.height = `${H}px`;
  wrap.append(svg);

  // hover readout
  const tip = document.createElement("div");
  Object.assign(tip.style, { position: "absolute", top: "0", pointerEvents: "none", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "6px", padding: "3px 7px", fontSize: "11.5px", boxShadow: "var(--shadow)", display: "none", whiteSpace: "nowrap" });
  wrap.append(tip);
  const cursor = svg.querySelector(".cursor");
  const dot = svg.querySelector(".cursor-dot");
  svg.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((px - pad.l) / (W - pad.l - pad.r)) * (t1 - t0);
    let best = points[0];
    for (const p of points) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    const cx = x(best.t);
    cursor.setAttribute("x1", cx);
    cursor.setAttribute("x2", cx);
    dot.setAttribute("cx", cx);
    dot.setAttribute("cy", y(best.v));
    dot.setAttribute("transform", `scale(1 1)`);
    cursor.setAttribute("visibility", "visible");
    dot.setAttribute("visibility", "visible");
    tip.style.display = "block";
    tip.textContent = `${new Date(best.t).toLocaleTimeString([], { hour12: false })} · ${format(best.v)}`;
    const left = (cx / W) * r.width;
    tip.style.left = `${Math.min(r.width - tip.offsetWidth, Math.max(0, left - tip.offsetWidth / 2))}px`;
  });
  svg.addEventListener("pointerleave", () => {
    cursor.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    tip.style.display = "none";
  });
  return wrap;
}

/** One bar per API call (most recent on the right), colored by outcome and speed. */
export function latencyBars(calls, { height = 150, width = 600 } = {}) {
  const W = Math.max(280, Math.round(width));
  const H = height;
  const pad = { l: 44, r: 6, t: 8, b: 8 };
  if (!calls.length) return svgEl(`<text x="${W / 2}" y="${H / 2}" text-anchor="middle">No API calls captured yet</text>`, `0 0 ${W} ${H}`, "chart");
  const max = niceMax(Math.max(...calls.map((c) => c.dur)) * 1.05);
  const bw = Math.min(14, (W - pad.l - pad.r) / calls.length); // few calls → slim bars, newest on the right
  const x0 = W - pad.r - bw * calls.length;
  let out = "";
  for (let i = 0; i <= 3; i++) {
    const v = (max / 3) * i;
    const yy = pad.t + (1 - v / max) * (H - pad.t - pad.b);
    out += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/><text x="${pad.l - 6}" y="${yy + 3}" text-anchor="end">${v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`}</text>`;
  }
  calls.forEach((c, i) => {
    const hgt = Math.max(1.5, (c.dur / max) * (H - pad.t - pad.b));
    const color = !c.ok ? "#ef4444" : c.dur > 1000 ? "#f59e0b" : c.dur > 300 ? "#eab308" : "#22c55e";
    out += `<rect x="${(x0 + i * bw + bw * 0.15).toFixed(2)}" y="${(H - pad.b - hgt).toFixed(2)}" width="${Math.max(0.8, bw * 0.7).toFixed(2)}" height="${hgt.toFixed(2)}" rx="1" fill="${color}" opacity=".85"><title>${c.method} ${escapeXml(c.url)}\n${c.status} · ${Math.round(c.dur)} ms</title></rect>`;
  });
  const s = svgEl(out, `0 0 ${W} ${H}`, "chart", "API latency per call");
  s.style.height = `${H}px`;
  return s;
}

function niceMax(v) {
  if (!v || v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

const escapeXml = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
