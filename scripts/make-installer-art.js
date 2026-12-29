#!/usr/bin/env node
"use strict";
/**
 * Draws the artwork for the Windows installer (NSIS), no dependencies:
 *   src-tauri/installer/header.bmp   176×176  the mark on the installer's dark header colour (#0F0F12);
 *                                             the custom installer window (src-tauri/installer/installer.nsi) shows it at 44px
 *   src-tauri/installer/sidebar.bmp  164×314  graphite panel with the mark, for MUI's welcome/finish pages
 *                                             (not used by the custom installer window; kept for the stock template)
 * Run: node scripts/make-installer-art.js   (part of `npm run desktop:icons`)
 */
const fs = require("node:fs");
const path = require("node:path");
const { render } = require("./make-icon");

/** Mark as { size, at(x, y) → [r, g, b, a] } */
function mark(size) {
  const raw = render(size, true);
  const stride = size * 4 + 1;
  return { size, at: (x, y) => { const o = y * stride + 1 + x * 4; return [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]]; } };
}

/** 24-bit bottom-up BMP from a pixel function. */
function bmp(w, h, pixel) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const buf = Buffer.alloc(54 + row * h);
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(buf.length, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(w, 18);
  buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(row * h, 34);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      const o = 54 + (h - 1 - y) * row + x * 3;
      buf[o] = b; buf[o + 1] = g; buf[o + 2] = r;
    }
  }
  return buf;
}
const lerp = (a, b, t) => a + (b - a) * t;
const over = (bg, fg, a) => bg.map((v, i) => Math.round(lerp(v, fg[i], a)));

function sidebar() {
  const W = 164, H = 314, m = mark(76), mx = Math.round((W - 76) / 2), my = 64;
  return bmp(W, H, (x, y) => {
    const t = y / H;
    let c = [lerp(34, 9, t), lerp(34, 9, t), lerp(40, 11, t)];
    // halftone dots, strongest toward the bottom-right corner
    const gx = (x % 7) - 3, gy = (y % 7) - 3;
    const glow = Math.max(0, 1 - Math.hypot((W - x) / W, (H - y) / (H * 0.75)) / 1.05);
    const dot = Math.max(0, 1 - Math.hypot(gx, gy) / 1.25);
    c = over(c, [255, 255, 255], dot * glow * 0.42);
    // soft emerald glow behind the mark
    const d = Math.hypot(x - W / 2, y - (my + 38)) / 78;
    if (d < 1) c = over(c, [52, 211, 153], (1 - d) ** 2 * 0.16);
    if (x >= mx && x < mx + 76 && y >= my && y < my + 76) {
      const [r, g, b, a] = m.at(x - mx, y - my);
      c = over(c, [r, g, b], a / 255);
    }
    // emerald hairline at the right edge
    if (x === W - 1) c = over(c, [52, 211, 153], 0.5 * (1 - Math.abs(t - 0.5) * 2));
    return c.map(Math.round);
  });
}

function header() {
  const S = 176, m = mark(S), bg = [15, 15, 18];
  return bmp(S, S, (x, y) => {
    const [r, g, b, a] = m.at(x, y);
    return over(bg, [r, g, b], a / 255);
  });
}

const dir = path.join(__dirname, "..", "src-tauri", "installer");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "sidebar.bmp"), sidebar());
fs.writeFileSync(path.join(dir, "header.bmp"), header());
console.log(`wrote ${dir}\\sidebar.bmp and header.bmp`);
