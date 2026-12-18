#!/usr/bin/env node
"use strict";
/**
 * Draws the DevHub mark (graphite rounded square, white hub-shaped D, emerald node). No dependencies.
 *   node scripts/make-icon.js [out.png] [size]  → one PNG, default src-tauri/app-icon.png at 1024 px
 *                                                 (`npm run desktop:icons` turns it into the Tauri icon set)
 *   node scripts/make-icon.js out.ico            → multi-size .ico (16–256 px, PNG-compressed entries)
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

// Mark: graphite rounded square, a white "D" drawn as a hub (stem + bowl) with a live emerald node at its centre.
const TOP = [44, 44, 50];
const BOTTOM = [9, 9, 11];
const INK = [250, 250, 250];
const NODE = [52, 211, 153];

function render(size, asRaw = false) {
  const ss = size >= 512 ? 2 : 4; // supersampling for smooth edges
  const S = size * ss;
  const acc = new Float32Array(size * size * 4);
  const k = S / 32; // design space is 32 units (same as favicon.svg)
  const rr = 7; // corner radius in units
  const sdRound = (u, v) => {
    const qx = Math.abs(u - 16) - (16 - rr);
    const qy = Math.abs(v - 16) - (16 - rr);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
  };
  const seg = (u, v, x1, y1, x2, y2) => {
    const dx = x2 - x1, dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((u - x1) * dx + (v - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(u - (x1 + t * dx), v - (y1 + t * dy));
  };
  const half = size <= 16 ? 1.7 : size <= 32 ? 1.5 : 1.3;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / k, v = (y + 0.5) / k;
      const sd = sdRound(u, v);
      if (sd > 0) continue;
      const t = v / 32;
      let c = [0, 1, 2].map((j) => TOP[j] + (BOTTOM[j] - TOP[j]) * t);
      // soft top-edge highlight
      if (sd > -0.7 && v < 16) c = c.map((ch) => ch + (255 - ch) * 0.14 * (1 - v / 16));
      const dNode = Math.hypot(u - 16, v - 16);
      let dD = Math.min(seg(u, v, 10, 8.5, 10, 23.5), seg(u, v, 10, 8.5, 15.5, 8.5), seg(u, v, 10, 23.5, 15.5, 23.5));
      if (u >= 15.5) dD = Math.min(dD, Math.abs(Math.hypot(u - 15.5, v - 16) - 7.5));
      if (dNode <= 2.4) c = NODE;
      else if (dD <= half) c = INK;
      const i = (Math.floor(y / ss) * size + Math.floor(x / ss)) * 4;
      acc[i] += c[0]; acc[i + 1] += c[1]; acc[i + 2] += c[2]; acc[i + 3] += 1;
    }
  }
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const n = ss * ss;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // PNG filter: none
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const cnt = Math.max(1, acc[i + 3]);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = Math.round(acc[i] / cnt);
      raw[o + 1] = Math.round(acc[i + 1] / cnt);
      raw[o + 2] = Math.round(acc[i + 2] / cnt);
      raw[o + 3] = Math.round((acc[i + 3] / n) * 255);
    }
  }
  return asRaw ? raw : png(size, raw); // raw: rows of [filter byte, RGBA…]
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size;
    dir[o + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, o + 4); // planes
    dir.writeUInt16LE(32, o + 6); // bpp
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...images.map((im) => im.data)]);
}

module.exports = { render };
if (require.main !== module) return;

const out = path.resolve(process.argv[2] || path.join(__dirname, "..", "src-tauri", "app-icon.png"));
fs.mkdirSync(path.dirname(out), { recursive: true });
// node scripts/make-icon.js out.png [size]  → one large PNG (source for `tauri icon`)
if (out.endsWith(".png")) {
  const size = Number(process.argv[3]) || 1024;
  fs.writeFileSync(out, render(size));
  console.log(`wrote ${out} (${size}px)`);
  process.exit(0);
}
const images = [16, 20, 24, 32, 40, 48, 64, 128, 256].map((size) => ({ size, data: render(size) }));
fs.writeFileSync(out, ico(images));
fs.writeFileSync(out.replace(/\.ico$/, "-256.png"), images.at(-1).data);
console.log(`wrote ${out} (${images.length} sizes)`);
