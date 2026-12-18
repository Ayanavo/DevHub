// Custom cursors tinted with the current accent (Settings → Appearance) and colour scheme.
// Built as SVG data URIs and published as the --cur-* CSS variables that app.css uses; the files in /cursors are the
// fallback until this runs. Rebuilt whenever the accent or light/dark mode changes.

const SIZE = 22; // rendered cursor size in px (drawn on a 32-unit canvas)
const k = SIZE / 32;
const hs = (x, y) => `${Math.round(x * k)} ${Math.round(y * k)}`; // hotspot in rendered px

const ARROW = "M4.8 4.8 26.4 12.2 20.2 18.4 14.6 26.8z";
const IBEAM = "M12 6h2.5c.8 0 1.5.3 2 .8.5-.5 1.2-.8 2-.8H21M16.5 6.8v18.4M12 26h2.5c.8 0 1.5-.3 2-.8.5.5 1.2.8 2 .8H21M14 16h5";
const DBL = "M4 16l4.5-4.5V14h15v-2.5L28 16l-4.5 4.5V18h-15v2.5z";

const probe = () => {
  let el = document.getElementById("cursor-probe");
  if (!el) {
    el = document.createElement("span");
    el.id = "cursor-probe";
    el.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;color:var(--accent);pointer-events:none";
    document.body.append(el);
  }
  return getComputedStyle(el).color;
};
const rgb = (s) => (s.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
const hex = ([r, g, b]) => "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

function build() {
  const base = rgb(probe());
  const light = lum(base) > 0.6; // e.g. Ink in dark mode: near-white accent
  const top = hex(light ? base : mix(base, [255, 255, 255], 0.38));
  const bottom = hex(light ? mix(base, [0, 0, 0], 0.12) : base);
  const edge = light ? "#18181b" : "#ffffff";
  const ink = light ? "#18181b" : "#ffffff";
  const defs = `<defs><filter id="s" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000" flood-opacity=".35"/></filter><linearGradient id="g" x1="0" y1="0" x2="1" y2=".35"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>`;
  const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 32 32">${defs}<g filter="url(#s)">${body}</g></svg>`;
  const arrow = (extra = "") =>
    svg(
      `<path d="${ARROW}" fill="${edge}" stroke="${edge}" stroke-width="5.4" stroke-linejoin="round"/>` +
        `<path d="${ARROW}" fill="url(#g)" stroke="url(#g)" stroke-width="3" stroke-linejoin="round"/>` +
        `<path d="M7.4 7.6 20.5 12.6" stroke="#fff" stroke-opacity="${light ? 0.7 : 0.35}" stroke-width="1.1" stroke-linecap="round"/>${extra}`,
    );
  const badge = (inner, fill) => `<circle cx="24" cy="24" r="5.8" fill="${fill}" stroke="${edge}" stroke-width="1.6"/>${inner}`;
  const url = (s, hot, fallback) => `url("data:image/svg+xml,${encodeURIComponent(s)}") ${hot}, ${fallback}`;

  const set = {
    "--cur-default": url(arrow(), hs(3, 3), "default"),
    "--cur-pointer": url(arrow(`<circle cx="15.6" cy="14.6" r="2.2" fill="${ink}"/>`), hs(3, 3), "pointer"),
    "--cur-not-allowed": url(arrow(badge(`<path d="M21 24h6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`, "#ef4444")), hs(3, 3), "not-allowed"),
    "--cur-progress": url(arrow(badge(`<path d="M24 20.6a3.4 3.4 0 1 1-3.4 3.4" fill="none" stroke="${top}" stroke-width="2" stroke-linecap="round"/>`, light ? "#f4f4f5" : "#111114")), hs(3, 3), "progress"),
    "--cur-text": url(svg(`<path d="${IBEAM}" fill="none" stroke="${edge}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/><path d="${IBEAM}" fill="none" stroke="url(#g)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`), hs(16, 16), "text"),
    "--cur-col-resize": url(svg(`<path d="${DBL}" fill="${edge}" stroke="${edge}" stroke-width="3.6" stroke-linejoin="round"/><path d="${DBL}" fill="url(#g)" stroke="url(#g)" stroke-width=".8" stroke-linejoin="round"/>`), hs(16, 16), "col-resize"),
    "--cur-row-resize": url(svg(`<g transform="rotate(90 16 16)"><path d="${DBL}" fill="${edge}" stroke="${edge}" stroke-width="3.6" stroke-linejoin="round"/><path d="${DBL}" fill="url(#g)" stroke="url(#g)" stroke-width=".8" stroke-linejoin="round"/></g>`), hs(16, 16), "row-resize"),
  };
  const root = document.documentElement.style;
  for (const [k2, v] of Object.entries(set)) root.setProperty(k2, v);
}

let queued = false;
const rebuild = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    try {
      build();
    } catch (e) {
      console.warn("[devhub] cursors:", e.message); // the file cursors stay in place
    }
  });
};

export function initCursors() {
  rebuild();
  // accent: <html data-accent>; light/dark: <meta name="color-scheme"> (toggle) or the OS setting
  new MutationObserver(rebuild).observe(document.documentElement, { attributes: true, attributeFilter: ["data-accent"] });
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) new MutationObserver(rebuild).observe(meta, { attributes: true, attributeFilter: ["content"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", rebuild);
  window.addEventListener("themechange", rebuild);
}
