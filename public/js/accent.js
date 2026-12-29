// Accent theme from any colour (Settings → Appearance → Accent colour). Classic script, loaded in <head> so the
// saved colour applies before the first paint. Saved in localStorage "accent" as "#rrggbb"; none = the default Ink.
//
// From the one colour it derives every accent variable app.css uses, for light and dark mode, keeping text readable:
// link/label text is moved toward black (light mode) or white (dark mode) until it has 4.5:1 contrast, text on
// solid accent picks white or ink, and the dark sidebar is tinted with a little of the colour.
(() => {
  // the old fixed themes, so a saved name keeps its colour
  const LEGACY = { violet: "#5b3fde", slate: "#475569", navy: "#1f4fd1", teal: "#0f766e", rose: "#be185d" };
  const VARS = ["--accent", "--accent-solid", "--accent-hover", "--accent-soft", "--accent-bright", "--on-accent", "--side-bg", "--side-hover", "--side-active", "--btn-glow"];

  const parse = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const contrast = (a, b) => {
    const [x, y] = [lum(a), lum(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  // the colour, moved toward `toward` only as far as needed to reach `min` contrast on `bg`
  const reach = (c, toward, bg, min) => {
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const m = mix(c, toward, t);
      if (contrast(m, bg) >= min) return m;
    }
    return toward;
  };
  const ld = (light, dark) => `light-dark(${hex(light)}, ${hex(dark)})`;

  const WHITE = [255, 255, 255];
  const BLACK = [0, 0, 0];
  const INK = [24, 24, 27];
  const LIGHT_BG = [246, 246, 245]; // --bg (light)
  const DARK_SURFACE = [18, 18, 20]; // --surface (dark)
  const LIGHT_SIDE = [241, 241, 239]; // --side-bg (light)
  const DARK_SIDE = [15, 15, 18]; // --side-bg (dark)
  const TILE = [9, 9, 11]; // bottom of the graphite button tile

  function normalize(v) {
    if (!v) return null;
    v = String(v).trim().toLowerCase();
    if (LEGACY[v]) return LEGACY[v];
    if (/^#[0-9a-f]{3}$/.test(v)) v = "#" + [...v.slice(1)].map((x) => x + x).join("");
    return /^#[0-9a-f]{6}$/.test(v) ? v : null;
  }

  function themeFor(color) {
    const c = parse(color);
    const whiteText = contrast(c, WHITE) >= contrast(c, INK);
    return {
      "--accent": ld(reach(c, BLACK, LIGHT_BG, 4.5), reach(c, WHITE, DARK_SURFACE, 4.5)),
      "--accent-solid": hex(c),
      "--accent-hover": hex(mix(c, BLACK, whiteText ? 0.16 : 0.1)),
      "--accent-soft": ld(mix(WHITE, c, 0.1), mix(DARK_SURFACE, c, 0.22)),
      "--accent-bright": hex(reach(c, WHITE, DARK_SURFACE, 6)),
      "--on-accent": whiteText ? "#ffffff" : hex(INK),
      "--side-bg": ld(mix(LIGHT_SIDE, c, 0.04), mix(DARK_SIDE, c, 0.12)),
      "--side-hover": ld(mix([231, 231, 228], c, 0.06), mix(DARK_SIDE, c, 0.2)),
      "--side-active": ld(WHITE, mix(DARK_SIDE, c, 0.28)),
      // glow inside primary buttons: bright enough to show on the graphite tile
      "--btn-glow": hex(reach(c, WHITE, TILE, 4)),
    };
  }

  /** Applies a colour ("#rrggbb", or an old theme name); null / invalid → the default Ink. Returns what was applied. */
  function apply(value) {
    const color = normalize(value);
    const root = document.documentElement;
    if (!color) {
      VARS.forEach((k) => root.style.removeProperty(k));
      delete root.dataset.accent;
      return null;
    }
    for (const [k, v] of Object.entries(themeFor(color))) root.style.setProperty(k, v);
    root.dataset.accent = color; // observers (custom cursors) watch this attribute
    return color;
  }

  /** Applies and remembers it in this browser (null → back to Ink). */
  function save(value) {
    const color = apply(value);
    try {
      if (color) localStorage.setItem("accent", color);
      else localStorage.removeItem("accent");
    } catch {
      /* applied for this page anyway */
    }
    return color;
  }

  window.devhubAccent = { apply, save, normalize, DEFAULT: "#18181b" };
  try {
    apply(localStorage.getItem("accent"));
  } catch {
    /* storage blocked: default theme */
  }
})();
