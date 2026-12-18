#!/usr/bin/env node
"use strict";
/**
 * Downloads the official Node.js runtime that the desktop installers ship with, and verifies it against
 * nodejs.org's published SHA-256 sums. No dependencies.
 *
 *   node scripts/fetch-node.js                  → this machine's platform
 *   node scripts/fetch-node.js linux-x64        → win-x64 | linux-x64 | linux-arm64 | darwin-x64 | darwin-arm64
 *   NODE_VERSION=v24.12.0 node scripts/…        → a specific version (default: newest LTS)
 *
 * Output: vendor/node/<platform>/node(.exe), which the Tauri bundle copies to app/node/ (see tauri.<os>.conf.json).
 */
const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const os = require("node:os");

const here = `${process.platform === "win32" ? "win" : process.platform}-${process.arch}`;
const target = process.argv[2] || here;
const PLATFORMS = ["win-x64", "win-arm64", "linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"];
if (!PLATFORMS.includes(target)) {
  console.error(`Unknown platform "${target}". Use one of: ${PLATFORMS.join(", ")}`);
  process.exit(1);
}

const get = (url) =>
  new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": "devhub-build" } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return resolve(get(new URL(res.headers.location, url).href));
        if (res.statusCode !== 200) return reject(new Error(`${url}: HTTP ${res.statusCode}`));
        const chunks = [];
        let got = 0;
        const total = Number(res.headers["content-length"]) || 0;
        res.on("data", (c) => {
          chunks.push(c);
          got += c.length;
          if (total > 5e6 && process.stdout.isTTY) process.stdout.write(`\r  ${Math.round((got / total) * 100)}% of ${(total / 1e6).toFixed(1)} MB`);
        });
        res.on("end", () => {
          if (total > 5e6 && process.stdout.isTTY) process.stdout.write("\n");
          resolve(Buffer.concat(chunks));
        });
        res.on("error", reject);
      })
      .on("error", reject);
  });

(async () => {
  let version = process.env.NODE_VERSION;
  if (!version) {
    const index = JSON.parse(await get("https://nodejs.org/dist/index.json"));
    version = index.find((r) => r.lts).version; // newest LTS line
  }
  const isWin = target.startsWith("win");
  const outDir = path.join(__dirname, "..", "vendor", "node", target);
  const bin = path.join(outDir, isWin ? "node.exe" : "node");
  const stamp = path.join(outDir, "VERSION");
  // vendor/node/current: what the installer being built right now ships (tauri.<os>.conf.json points here)
  const stage = () => {
    const cur = path.join(__dirname, "..", "vendor", "node", "current");
    fs.rmSync(cur, { recursive: true, force: true });
    fs.mkdirSync(cur, { recursive: true });
    for (const f of fs.readdirSync(outDir)) fs.copyFileSync(path.join(outDir, f), path.join(cur, f));
    if (!isWin) fs.chmodSync(path.join(cur, "node"), 0o755);
  };
  if (fs.existsSync(bin) && fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === version) {
    stage();
    console.log(`Node ${version} for ${target} already in ${outDir}`);
    return;
  }

  const sums = String(await get(`https://nodejs.org/dist/${version}/SHASUMS256.txt`));
  // Windows: the bare node.exe is published on its own; others: the tarball (bin/node inside)
  const file = isWin ? `${target}/node.exe` : `node-${version}-${target}.tar.gz`;
  const expected = sums.split("\n").find((l) => l.trim().endsWith(`  ${file}`))?.split(/\s+/)[0];
  if (!expected) throw new Error(`No checksum for ${file} in Node ${version}`);

  console.log(`Downloading Node ${version} (${target}) from nodejs.org…`);
  const data = await get(`https://nodejs.org/dist/${version}/${file}`);
  const actual = crypto.createHash("sha256").update(data).digest("hex");
  if (actual !== expected) throw new Error(`Checksum mismatch for ${file}: expected ${expected}, got ${actual}`);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  if (isWin) fs.writeFileSync(bin, data);
  else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "devhub-node-"));
    const tgz = path.join(tmp, "node.tar.gz");
    fs.writeFileSync(tgz, data);
    execFileSync("tar", ["-xzf", tgz, "-C", tmp, `node-${version}-${target}/bin/node`, `node-${version}-${target}/LICENSE`]);
    fs.copyFileSync(path.join(tmp, `node-${version}-${target}`, "bin", "node"), bin);
    fs.copyFileSync(path.join(tmp, `node-${version}-${target}`, "LICENSE"), path.join(outDir, "LICENSE"));
    fs.chmodSync(bin, 0o755);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (isWin) {
    // Node's license travels with the binary
    const lic = await get(`https://raw.githubusercontent.com/nodejs/node/${version}/LICENSE`).catch(() => null);
    if (lic) fs.writeFileSync(path.join(outDir, "LICENSE"), lic);
  }
  fs.writeFileSync(stamp, version + "\n");
  stage();
  console.log(`Node ${version} for ${target} → ${bin} (sha256 verified)`);
})().catch((e) => {
  console.error(`fetch-node: ${e.message}`);
  process.exit(1);
});
