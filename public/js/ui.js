import { colorIcon, hasColorIcon } from "./cicons.js";
// Small DOM toolkit: h() builder, icons, formatters, toasts, confirm dialog, popover menus.

export function h(tag, props, ...children) {
  const el = tag === "svg" || tag === "path" ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "style" && typeof v === "object") for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "html") el.innerHTML = v;
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (k in el && typeof v !== "string" && k !== "list") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const clear = (el) => {
  while (el.firstChild) el.firstChild.remove();
  return el;
};

// Lucide-style 24×24 stroke icons (ISC-licensed shapes, inlined so DevHub works offline)
const ICONS = {
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  stop: '<rect width="14" height="14" x="5" y="5" rx="2"/>',
  restart: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  settings: '<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
  dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  edit: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  eyedropper: '<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  cpu: '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  memory: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  zap: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>',
  scrollDown: '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>',
  wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  list: '<path d="M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13"/>',
  bell: '<path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
  box: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
};

/** Colour icon when one exists (navigation, headers, cards, tabs, menus), else the line icon. */
export function cicon(name, cls = "") {
  return colorIcon(name, ICONS[name], cls) || icon(name, cls);
}

export function icon(name, cls = "") {
  const span = document.createElement("span");
  span.innerHTML = `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
  return span.firstChild;
}

// ---------------------------------------------------------------- formatters
export const fmt = {
  bytes(n) {
    if (n == null || !Number.isFinite(n)) return "–";
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) {
      n /= 1024;
      i++;
    }
    return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`;
  },
  ms(n) {
    if (n == null || !Number.isFinite(n)) return "–";
    if (n >= 10000) return `${(n / 1000).toFixed(1)} s`;
    if (n >= 1000) return `${(n / 1000).toFixed(2)} s`;
    return `${Math.round(n)} ms`;
  },
  pct(n, digits = 1) {
    return n == null || !Number.isFinite(n) ? "–" : `${n.toFixed(digits)}%`;
  },
  num(n) {
    return n == null ? "–" : Number(n).toLocaleString();
  },
  time(t) {
    return t ? new Date(t).toLocaleTimeString([], { hour12: false }) : "–";
  },
  timeMs(t) {
    if (!t) return "–";
    const d = new Date(t);
    return `${d.toLocaleTimeString([], { hour12: false })}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  },
  ago(t) {
    if (!t) return "never";
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 5) return "just now";
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  },
  duration(ms) {
    if (!ms || ms < 0) return "–";
    const s = Math.floor(ms / 1000);
    const d = Math.floor(s / 86400);
    const hh = Math.floor((s % 86400) / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    if (d) return `${d}d ${hh}h`;
    if (hh) return `${hh}h ${mm}m`;
    if (mm) return `${mm}m ${ss}s`;
    return `${ss}s`;
  },
  vital(name, v) {
    if (v == null) return "–";
    return name === "CLS" ? v.toFixed(3) : fmt.ms(v);
  },
};

// Web Vitals thresholds (good / poor), plus DevHub's own for render and API latency
export const THRESHOLDS = {
  TTFB: [800, 1800],
  FCP: [1800, 3000],
  LCP: [2500, 4000],
  CLS: [0.1, 0.25],
  INP: [200, 500],
  DCL: [2000, 4000],
  LOAD: [3000, 6000],
  RENDER: [300, 1000],
  API: [300, 1000],
};
export const rate = (name, v) => {
  const t = THRESHOLDS[name];
  if (!t || v == null) return "";
  return v <= t[0] ? "good" : v <= t[1] ? "ni" : "poor";
};

export const statusLabel = {
  running: "Running",
  starting: "Starting",
  stopping: "Stopping",
  stopped: "Stopped",
  crashed: "Crashed",
  external: "Running (external)",
};

export const statusClass = (code) => (code === 0 ? "s0" : `s${String(code)[0]}`);

export function splitUrl(u) {
  try {
    const url = new URL(u);
    return { host: url.host, path: url.pathname + url.search };
  } catch {
    return { host: "", path: u };
  }
}

// ---------------------------------------------------------------- page header
/**
 * Breadcrumb + icon tile + title + subtitle + actions. Returns setters so views can
 * refresh parts of it on live updates without rebuilding the header.
 */
export function pageHead(el, { icon: ic, title, sub = "", crumbs = [], tileStyle }) {
  const titleEl = h("span", { class: "t" }, title);
  const extraEl = h("span", { style: { display: "contents" } });
  const subEl = h("div", { class: "sub" }, sub);
  const actionsEl = h("div", { class: "actions" });
  const tile = h("span", { class: hasColorIcon(ic) ? "tile color" : "tile", "aria-hidden": "true", style: tileStyle }, cicon(ic));
  const nav = h(
    "nav",
    { class: "crumbs", "aria-label": "Breadcrumb" },
    [{ label: "Overview", href: "#/" }, ...crumbs].map((c, i, all) => [i ? icon("chevron") : null, i < all.length - 1 && c.href ? h("a", { href: c.href }, c.label) : h("span", { "aria-current": i === all.length - 1 ? "page" : null }, c.label)]),
  );
  el.replaceChildren(h("div", { class: "head-main" }, nav, h("div", { class: "title-row" }, tile, h("div", { style: { minWidth: 0 } }, h("h1", null, titleEl, extraEl), subEl))), actionsEl);
  return {
    tile,
    setTitle: (t) => (titleEl.textContent = t),
    setSub: (...nodes) => subEl.replaceChildren(...nodes.filter((n) => n != null && n !== false)),
    setExtra: (...nodes) => extraEl.replaceChildren(...nodes.filter((n) => n != null && n !== false)),
    setActions: (...nodes) => actionsEl.replaceChildren(...nodes.flat().filter((n) => n != null && n !== false)),
  };
}

// ---------------------------------------------------------------- toasts
export function toast(message, kind = "ok", ms = 3200) {
  const el = h("div", { class: `toast ${kind}` }, icon(kind === "bad" ? "alert" : kind === "info" ? "info" : "check"), h("div", null, message));
  document.getElementById("toasts").append(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 250);
  }, ms);
}

export async function copyText(text, label = "Copied to clipboard") {
  try {
    await navigator.clipboard.writeText(text);
    toast(label);
  } catch {
    // http:// on a LAN IP is not a secure context → no Clipboard API
    const ta = h("textarea", { style: { position: "fixed", opacity: "0" } }, text);
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast(label);
  }
}

// ---------------------------------------------------------------- dialogs
/** Opens a native modal <dialog>; resolves with the button value ("" when dismissed). */
export function openDialog({ title, subtitle, headIcon, body, actions = [], wide = false, drawer = false, closedby = "closerequest", onOpen }) {
  return new Promise((resolve) => {
    const titleId = `dlg-${Math.random().toString(36).slice(2, 8)}`;
    const dlg = h(
      "dialog",
      { class: [wide ? "wide" : "", drawer ? "drawer" : ""].join(" ").trim(), "aria-labelledby": titleId, closedby },
      h(
        "form",
        { method: "dialog" },
        h(
          "div",
          { class: "dlg-head" },
          headIcon ? h("span", { class: "head-icon", "aria-hidden": "true" }, icon(headIcon)) : null,
          h("div", { style: { flex: 1, minWidth: 0 } }, h("h1", { id: titleId }, title), subtitle ? h("div", { class: "dlg-sub" }, subtitle) : null),
          h("button", { type: "button", class: `btn ghost icon ${drawer ? "" : "sm"}`, "aria-label": "Close", onclick: () => dlg.close("") }, icon("x")),
        ),
        h("div", { class: "dlg-body" }, body),
        actions.length ? h("div", { class: "dlg-foot" }, actions) : null,
      ),
    );
    dlg.addEventListener("close", () => {
      const v = dlg.returnValue;
      dlg.returnValue = "";
      dlg.remove();
      resolve(v);
    });
    // Enter in a text field means "primary action", not whichever submit button comes first in the DOM (Cancel)
    dlg.querySelector("form").addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.defaultPrevented || e.target.tagName !== "INPUT" || ["checkbox", "radio"].includes(e.target.type)) return;
      e.preventDefault();
      const primary = dlg.querySelector(".dlg-foot .btn.primary:not(:disabled)");
      if (primary) primary.click();
    });
    document.body.append(dlg);
    dlg.showModal();
    onOpen?.(dlg);
  });
}

export async function confirmDialog({ title, message, confirm = "Confirm", danger = false }) {
  const v = await openDialog({
    title,
    body: h("p", { style: { margin: "0 0 4px", color: "var(--muted)" } }, message),
    actions: [h("button", { class: "btn", value: "cancel", autofocus: true }, "Cancel"), h("button", { class: `btn ${danger ? "danger solid" : "primary"}`, value: "ok" }, confirm)],
  });
  return v === "ok";
}

// ---------------------------------------------------------------- popover menu
let menuSeq = 0;
export function menuButton(trigger, items) {
  const id = `menu-${++menuSeq}`;
  const menu = h(
    "div",
    { class: "menu", id, popover: "auto", role: "menu" },
    items.map((it) =>
      it === "-"
        ? h("hr")
        : h(
            "button",
            {
              type: "button",
              role: "menuitem",
              class: it.danger ? "danger" : "",
              onclick: () => {
                menu.hidePopover();
                it.run();
              },
            },
            it.icon ? cicon(it.icon) : null,
            it.label,
          ),
    ),
  );
  trigger.setAttribute("popovertarget", id);
  trigger.setAttribute("aria-haspopup", "menu");
  menu.addEventListener("toggle", (e) => {
    if (e.newState !== "open") return;
    const r = trigger.getBoundingClientRect();
    const w = menu.offsetWidth;
    const hgt = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
    menu.style.top = `${r.bottom + hgt + 12 > window.innerHeight ? Math.max(8, r.top - hgt - 6) : r.bottom + 6}px`;
  });
  return h("span", null, trigger, menu);
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

/** Run fn at most once per animation frame / interval — keeps live tables cheap. */
export function throttle(fn, ms = 250) {
  let pending = false;
  let last = 0;
  return () => {
    if (pending) return;
    pending = true;
    const wait = Math.max(0, ms - (Date.now() - last));
    setTimeout(() => {
      pending = false;
      last = Date.now();
      fn();
    }, wait);
  };
}

export function download(filename, text, type = "application/json") {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}
