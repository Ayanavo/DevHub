// DevHub colour picker: a swatch button that opens a popover with a saturation/brightness square, a hue slider,
// a hex field, the browser's eyedropper where there is one, and preset swatches. Mouse, touch and keyboard
// (arrow keys move the handles, Shift moves them further). Used for the accent colour in Settings → Appearance.
import { h, icon } from "./ui.js";

let seq = 0;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const toHex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const fromHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** hsv (h 0–360, s/v 0–1) → "#rrggbb" */
function hsvToHex(hue, s, v) {
  const f = (n) => {
    const k = (n + hue / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex(f(5), f(3), f(1));
}
/** "#rrggbb" → [h, s, v]; keeps `keepHue` for greys, where hue is undefined */
function hexToHsv(hex, keepHue = 0) {
  const [r, g, b] = fromHex(hex).map((x) => x / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let hue = keepHue;
  if (d) {
    if (max === r) hue = 60 * (((g - b) / d) % 6);
    else if (max === g) hue = 60 * ((b - r) / d + 2);
    else hue = 60 * ((r - g) / d + 4);
    if (hue < 0) hue += 360;
  }
  return [hue, max ? d / max : 0, max];
}
const normHex = (v) => {
  v = String(v || "").trim().toLowerCase();
  if (!v.startsWith("#")) v = "#" + v;
  if (/^#[0-9a-f]{3}$/.test(v)) v = "#" + [...v.slice(1)].map((x) => x + x).join("");
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
};

/**
 * @param {object} o
 * @param {string} o.value      starting colour "#rrggbb"
 * @param {Array<[string,string]>} [o.presets]  [label, "#rrggbb"] swatches
 * @param {(hex:string)=>void} [o.onInput]   while dragging / typing
 * @param {(hex:string)=>void} [o.onChange]  when a choice is settled (drag released, swatch, valid hex, eyedropper)
 * @param {string} [o.label]    accessible name of the button
 * @returns {{ el: HTMLElement, set(hex:string): void }}
 */
export function colorPicker({ value = "#18181b", presets = [], onInput = () => {}, onChange = () => {}, label = "Pick a colour" } = {}) {
  const id = `cpick-${++seq}`;
  let [hue, sat, val] = hexToHsv(value);
  let hex = normHex(value) || "#18181b";

  const trigger = h("button", { type: "button", class: "cpick-trigger", "aria-label": label, "aria-haspopup": "dialog", popovertarget: id }, h("span", { class: "cpick-chip" }));

  const svThumb = h("span", { class: "cpick-thumb" });
  const sv = h("div", { class: "cpick-sv", tabindex: 0, role: "slider", "aria-label": "Saturation and brightness" }, svThumb);
  const hueThumb = h("span", { class: "cpick-thumb" });
  const hueBar = h("div", { class: "cpick-hue", tabindex: 0, role: "slider", "aria-label": "Hue", "aria-valuemin": 0, "aria-valuemax": 360 }, hueThumb);
  const preview = h("span", { class: "cpick-preview" });
  const field = h("input", { class: "input mono cpick-hex", maxlength: 7, spellcheck: false, autocomplete: "off", "aria-label": "Hex colour" });
  const dropper =
    "EyeDropper" in window
      ? h("button", { type: "button", class: "btn sm icon cpick-dropper", title: "Pick a colour from the screen", "aria-label": "Pick a colour from the screen" }, icon("eyedropper"))
      : null;
  const swatches = presets.length
    ? h(
        "div",
        { class: "cpick-presets", role: "group", "aria-label": "Presets" },
        presets.map(([name, c]) => h("button", { type: "button", class: "cpick-preset", title: `${name} ${c}`, "aria-label": name, style: { "--c": c }, dataset: { c } })),
      )
    : null;

  const panel = h(
    "div",
    { class: "cpick-panel", id, popover: "auto", role: "dialog", "aria-label": label },
    sv,
    hueBar,
    h("div", { class: "cpick-row" }, preview, field, dropper),
    swatches,
  );

  // --------------------------------------------------------------- render
  function paint({ keepField = false } = {}) {
    panel.style.setProperty("--hue", `hsl(${hue} 100% 50%)`);
    panel.style.setProperty("--c", hex);
    trigger.style.setProperty("--c", hex);
    svThumb.style.left = `${sat * 100}%`;
    svThumb.style.top = `${(1 - val) * 100}%`;
    hueThumb.style.left = `${(hue / 360) * 100}%`;
    sv.setAttribute("aria-valuetext", `saturation ${Math.round(sat * 100)}%, brightness ${Math.round(val * 100)}%`);
    hueBar.setAttribute("aria-valuenow", Math.round(hue));
    if (!keepField) {
      field.value = hex;
      field.classList.remove("bad");
    }
    swatches?.querySelectorAll(".cpick-preset").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === hex)));
  }
  function fromHsv(settle) {
    hex = hsvToHex(hue, sat, val);
    paint();
    onInput(hex);
    if (settle) onChange(hex);
  }
  function setHex(c, settle = true, keepField = false) {
    hex = c;
    [hue, sat, val] = hexToHsv(c, hue);
    paint({ keepField });
    onInput(hex);
    if (settle) onChange(hex);
  }

  // --------------------------------------------------------------- dragging
  function drag(area, move) {
    area.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      area.focus();
      area.setPointerCapture(e.pointerId);
      const at = (ev) => {
        const r = area.getBoundingClientRect();
        move(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1));
        fromHsv(false);
      };
      at(e);
      const up = () => {
        area.removeEventListener("pointermove", at);
        area.removeEventListener("pointerup", up);
        area.removeEventListener("pointercancel", up);
        onChange(hex);
      };
      area.addEventListener("pointermove", at);
      area.addEventListener("pointerup", up);
      area.addEventListener("pointercancel", up);
    });
  }
  drag(sv, (x, y) => {
    sat = x;
    val = 1 - y;
  });
  drag(hueBar, (x) => {
    hue = x * 360;
  });

  // --------------------------------------------------------------- keyboard
  const keys = (area, step) =>
    area.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!d) return;
      e.preventDefault();
      step(d[0] * (e.shiftKey ? 10 : 1), d[1] * (e.shiftKey ? 10 : 1));
      fromHsv(true);
    });
  keys(sv, (dx, dy) => {
    sat = clamp(sat + dx / 100, 0, 1);
    val = clamp(val + dy / 100, 0, 1);
  });
  keys(hueBar, (dx, dy) => {
    hue = clamp(hue + dx + dy, 0, 360);
  });

  // --------------------------------------------------------------- hex, eyedropper, presets
  field.addEventListener("input", () => {
    const c = normHex(field.value);
    field.classList.toggle("bad", !!field.value && !c);
    if (c) setHex(c, true, true);
  });
  field.addEventListener("blur", () => paint());
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") panel.hidePopover();
  });
  dropper?.addEventListener("click", async () => {
    try {
      const { sRGBHex } = await new window.EyeDropper().open();
      const c = normHex(sRGBHex);
      if (c) setHex(c);
    } catch {
      /* cancelled with Esc */
    }
  });
  swatches?.addEventListener("click", (e) => {
    const b = e.target.closest(".cpick-preset");
    if (b) setHex(b.dataset.c);
  });

  // --------------------------------------------------------------- placement: under the button, kept on screen
  panel.addEventListener("toggle", (e) => {
    trigger.setAttribute("aria-expanded", String(e.newState === "open"));
    if (e.newState !== "open") return;
    const r = trigger.getBoundingClientRect();
    const w = panel.offsetWidth;
    const ht = panel.offsetHeight;
    panel.style.left = `${clamp(r.left, 8, window.innerWidth - w - 8)}px`;
    panel.style.top = `${r.bottom + ht + 12 > window.innerHeight ? Math.max(8, r.top - ht - 8) : r.bottom + 8}px`;
    sv.focus({ preventScroll: true });
  });

  paint();
  return {
    el: h("span", { class: "cpick" }, trigger, panel),
    /** show a colour without reporting it (e.g. after a reset elsewhere) */
    set(c) {
      const n = normHex(c);
      if (!n) return;
      hex = n;
      [hue, sat, val] = hexToHsv(n, hue);
      paint();
    },
  };
}
