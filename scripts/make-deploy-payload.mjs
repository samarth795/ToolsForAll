#!/usr/bin/env node
/* Prepares Cloudflare Pages direct-upload payload chunks in /tmp/tfa-deploy/.
   Asset hash protocol matches wrangler: blake3(base64 + extension) hex[0:32]. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { blake3 } from "@noble/hashes/blake3.js";

const pub = new URL("../public", import.meta.url).pathname;
const outDir = "/tmp/tfa-deploy";
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const MIME = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", svg: "image/svg+xml", png: "image/png",
  xml: "application/xml", txt: "text/plain; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
};
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const assets = walk(pub).filter((f) => !relative(pub, f).startsWith("_")).map((file) => {
  const path = "/" + relative(pub, file);
  const bytes = readFileSync(file);
  const base64 = bytes.toString("base64");
  const ext = path.split(".").pop();
  const hash = Buffer.from(blake3(new TextEncoder().encode(base64 + ext))).toString("hex").slice(0, 32);
  return { path, hash, base64, contentType: MIME[ext] || "application/octet-stream", size: bytes.length };
});
const manifest = Object.fromEntries(assets.map((a) => [a.path, a.hash]));
const MAX = 420_000; // base64 chars per upload chunk
const chunks = [];
let cur = [], curSize = 0;
for (const a of assets) {
  if (curSize + a.base64.length > MAX && cur.length) { chunks.push(cur); cur = []; curSize = 0; }
  cur.push(a); curSize += a.base64.length;
}
if (cur.length) chunks.push(cur);
chunks.forEach((c, i) => writeFileSync(join(outDir, `chunk-${i}.json`), JSON.stringify(c)));
writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest));
writeFileSync(join(outDir, "hashes.json"), JSON.stringify(assets.map((a) => a.hash)));
const headers = assets.find((a) => a.path === "/_headers");
// Pages advanced mode: _worker.js travels as _worker.bundle in the deployment
// form, _headers as its own field — neither is a hashed asset.
import { copyFileSync, existsSync } from "node:fs";
if (existsSync(join(pub, "_worker.js"))) copyFileSync(join(pub, "_worker.js"), join(outDir, "_worker.js"));
if (existsSync(join(pub, "_headers"))) copyFileSync(join(pub, "_headers"), join(outDir, "_headers"));
console.log(`assets=${assets.length} totalKB=${Math.round(assets.reduce((s, a) => s + a.size, 0) / 1024)} chunks=${chunks.length} headersInManifest=${!!headers}`);
console.log("chunk sizes KB:", chunks.map((c) => Math.round(c.reduce((s, a) => s + a.base64.length, 0) / 1024)).join(", "));
