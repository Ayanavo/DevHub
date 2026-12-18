// Colour icons in the modern desktop "app tile" style: a vivid gradient squircle with a soft gloss and inner edge,
// holding a crisp white line glyph from the app's own icon set (ui.js ICONS), so they match the rest of the UI.
// Used for navigation, page heads, KPI cards, tabs and menus; buttons keep plain glyphs.

const TINTS = {
  dashboard: ["#60a5fa", "#2563eb"],
  folder: ["#fcc934", "#f08c00"],
  settings: ["#a3b1c6", "#4b5a70"],
  cpu: ["#3ddc97", "#05976a"],
  memory: ["#b197fc", "#7048e8"],
  layers: ["#3bc9db", "#0c8599"],
  activity: ["#ff8fa3", "#e0315b"],
  users: ["#8c9cff", "#4c4fdc"],
  alert: ["#ffa94d", "#e8590c"],
  ban: ["#ff8787", "#d9302f"],
  monitor: ["#4dc3ff", "#0b7bd1"],
  list: ["#38d9a9", "#0c9479"],
  terminal: ["#5c5f66", "#1a1b1e"],
  route: ["#e599f7", "#ae3ec9"],
  gauge: ["#69db7c", "#2b9a3e"],
  zap: ["#ffd43b", "#f76707"],
  external: ["#4dc3ff", "#0b7bd1"],
  copy: ["#8c9cff", "#4c4fdc"],
  code: ["#5c9dff", "#1c4fd8"],
  trash: ["#ff8787", "#d9302f"],
  globe: ["#3bc9db", "#0c8599"],
  edit: ["#fcc934", "#f08c00"],
  share: ["#4dc3ff", "#0b7bd1"],
  key: ["#ffd43b", "#f76707"],
  download: ["#3ddc97", "#05976a"],
  restart: ["#8c9cff", "#4c4fdc"],
};

// rounded "squircle" (continuous corners) in a 24-unit box
const SQUIRCLE = "M12 1.2c7.9 0 10.8 2.9 10.8 10.8S19.9 22.8 12 22.8 1.2 19.9 1.2 12 4.1 1.2 12 1.2z";

let injected = false;
function inject() {
  if (injected || typeof document === "undefined") return;
  injected = true;
  const grads = Object.entries(TINTS)
    .map(([n, [a, b]]) => `<linearGradient id="cs-${n}" x1="0" y1="0" x2=".6" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`)
    .join("");
  const gloss = `<linearGradient id="cs-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
  const holder = document.createElement("div");
  holder.innerHTML = `<svg width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true" focusable="false"><defs>${grads}${gloss}</defs></svg>`;
  document.body.prepend(holder.firstChild);
}

export const hasColorIcon = (name) => name in TINTS;

/** An app-tile icon as <svg class="ci">, or null when the name has no tint. `glyph` is the line icon's inner SVG. */
export function colorIcon(name, glyph, cls = "") {
  if (!TINTS[name] || !glyph) return null;
  inject();
  const g = `<g transform="translate(5.6 5.6) scale(.533)" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">`;
  const span = document.createElement("span");
  span.innerHTML =
    `<svg class="ci ${cls}" viewBox="0 0 24 24" aria-hidden="true">` +
    `<path d="${SQUIRCLE}" fill="url(#cs-${name})"/>` +
    `<path d="${SQUIRCLE}" fill="url(#cs-gloss)"/>` +
    `<path d="${SQUIRCLE}" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width=".7"/>` +
    `${g.replace("<g ", '<g stroke="#000" stroke-opacity=".18" ').replace("translate(5.6 5.6)", "translate(5.6 6.1)")}${glyph}</g>` +
    `${g.replace("<g ", '<g stroke="#fff" ')}${glyph}</g>` +
    `</svg>`;
  return span.firstChild;
}
