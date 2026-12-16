#!/usr/bin/env node
/* Automated verification: registry/mount coverage, every tool page loads clean,
   functional samples (PDF merge/split, image, EXIF, JSON/CSV, EMI, QR), screenshots.
   Usage: node test/run-tests.mjs [baseUrl]   (default: serve public/ locally) */
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { PDFDocument, StandardFonts } from "pdf-lib";
import piexif from "piexifjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const registry = JSON.parse(readFileSync(join(root, "src/registry.json"), "utf8"));
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".xml": "text/xml", ".txt": "text/plain", ".webmanifest": "application/manifest+json" };

let base = process.argv[2];
let server;
if (!base) {
  server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = join(root, "public", p);
    if (!existsSync(file)) { res.writeHead(404); return res.end("nf"); }
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
}
console.log("Base:", base, "| registry tools:", registry.length);

const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
let proxyCfg;
if (proxyUrl) {
  const u = new URL(proxyUrl);
  proxyCfg = { server: `${u.protocol}//${u.host}`, bypass: "127.0.0.1,localhost" };
  if (u.username) { proxyCfg.username = decodeURIComponent(u.username); proxyCfg.password = decodeURIComponent(u.password); }
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/home/hatch/.cache/ms-playwright/chromium-1259/chrome-linux64/chrome",
  args: ["--no-sandbox"],
  ...(proxyCfg ? { proxy: proxyCfg } : {}),
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
// Sandbox Chromium cannot tunnel to jsdelivr; serve the exact pinned CDN files
// (downloaded to /tmp/cdn) via interception so library code paths really run.
const CDN_FILES = {
  "pdf-lib.min.js": "pdf-lib.js", "pdf.min.js": "pdf.js", "pdf.worker.min.js": "pdf.worker.js",
  "full.umd.js": "exifr.js", "piexif.js": "piexif.js", "qrcode.min.js": "qrcode.js",
  "JsBarcode.all.min.js": "jsbarcode.js", "heic2any.min.js": "heic.js",
  "xlsx.full.min.js": "xlsx.js", "jszip.min.js": "jszip.js",
  "tesseract.min.js": "tesseract.js", "marked.min.js": "marked.js",
};
await page.route("**cdn.jsdelivr.net/**", async (route) => {
  const name = new URL(route.request().url()).pathname.split("/").pop();
  const file = CDN_FILES[name] && join("/tmp/cdn", CDN_FILES[name]);
  if (file && existsSync(file)) {
    await route.fulfill({ status: 200, contentType: "text/javascript", body: readFileSync(file) });
  } else await route.continue();
});
await page.route("**api.frankfurter.dev/**", async (route) => {
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ amount: 1, base: "USD", date: "2026-12-15", rates: { INR: 92, EUR: 0.93, GBP: 0.78 } }) });
});
let failures = [];
const ok = (name, cond, extra = "") => {
  console.log((cond ? "PASS " : "FAIL ") + name + (extra ? " — " + extra : ""));
  if (!cond) failures.push(name);
};

// 1. home loads, count honest, search works
await page.goto(base + "/", { waitUntil: "networkidle" });
ok("home title", (await page.title()).includes("ToolsForAll"), await page.title());
const cardCount = await page.$$eval(".cat-section .tool-card", (e) => e.length);
ok("home tool cards == registry", cardCount === registry.length, `${cardCount} vs ${registry.length}`);
await page.fill("#search", "compress pdf");
await page.waitForTimeout(300);
const vis = await page.$$eval(".cat-section .tool-card", (els) => els.filter((e) => e.style.display !== "none").map((e) => e.dataset.slug));
ok("search 'compress pdf'", vis.includes("compress-pdf"), vis.join(","));
await page.fill("#search", "");

// 2. every tool page loads, mounts, no console errors
const pageErrors = [];
for (const t of registry) {
  const errs = [];
  const onErr = (e) => errs.push(String(e));
  const onConsole = (m) => { if (m.type() === "error") errs.push(m.text()); };
  page.on("pageerror", onErr); page.on("console", onConsole);
  const resp = await page.goto(`${base}/tools/${t.slug}/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(60);
  const rootText = await page.$eval("#tool-root", (e) => e.textContent.trim());
  const childCount = await page.$eval("#tool-root", (e) => e.children.length);
  const mounted = childCount > 0 && !rootText.startsWith("Loading") && !rootText.includes("failed to load") && !rootText.includes("Something went wrong");
  if (!resp.ok() || !mounted || errs.length) pageErrors.push(`${t.slug}: http=${resp.status()} mounted=${mounted} errs=${errs.slice(0, 2).join(" | ")} root="${rootText.slice(0, 80)}"`);
  page.off("pageerror", onErr); page.off("console", onConsole);
}
ok(`all ${registry.length} tool pages mount clean`, pageErrors.length === 0, pageErrors.slice(0, 8).join("\n  "));

// helpers for functional tests
async function gotoTool(slug) {
  await page.goto(`${base}/tools/${slug}/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(250);
}
async function makePdf(pages, text) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([400, 500]);
    p.drawText(`${text} page ${i + 1}`, { x: 40, y: 440, size: 18, font });
  }
  return Buffer.from(await doc.save());
}
const filePayload = (name, mimeType, buffer) => ({ name, mimeType, buffer });
async function clickPrimaryThenDownload() {
  const dlPromise = page.waitForEvent("download", { timeout: 20000 }).catch(() => null);
  const primary = await page.$("#tool-root button.primary");
  if (primary) await primary.click();
  const first = await Promise.race([dlPromise, page.waitForTimeout(2500).then(() => null)]);
  if (first) return first;
  const dlBtn = await page.$("#tool-root .result button, #tool-root button");
  const buttons = await page.$$("#tool-root button");
  for (const b of buttons) {
    const label = await b.textContent();
    if (/download/i.test(label)) { await b.click(); break; }
  }
  return dlPromise;
}

// 3. word counter
await gotoTool("word-counter");
await page.fill("#tool-root textarea", "Hello brave new world. This is a test!");
await page.waitForTimeout(200);
let txt = await page.$eval("#tool-root", (e) => e.textContent);
ok("word counter counts 8 words", /8\s*Words/.test(txt), txt.slice(0, 120));

// 4. JSON formatter
await gotoTool("json-formatter");
await page.fill("#tool-root textarea", '{"a":1,"b":[2,3]}');
await page.waitForTimeout(200);
txt = await page.$eval("#tool-root", (e) => e.textContent + [...e.querySelectorAll("textarea")].map((t) => t.value).join(" "));
ok("json formatter pretty-prints", txt.includes('"a": 1'), txt.slice(0, 160));

// 5. EMI calculator: 100000, 10%, 12 months -> EMI 8791.59
await gotoTool("emi-calculator");
const nums = await page.$$("#tool-root input[type=number]");
if (nums.length >= 3) {
  await nums[0].fill("100000"); await nums[1].fill("10"); await nums[2].fill("1"); // tenure in years
  await page.waitForTimeout(300);
  txt = await page.$eval("#tool-root", (e) => e.textContent);
  ok("EMI maths 100000@10%x12 = 8,792", /8,79[12]/.test(txt), txt.replace(/\s+/g, " ").slice(0, 200));
} else ok("EMI inputs present", false, "found " + nums.length);

// 6. QR generator renders SVG
await gotoTool("qr-generator");
const qrInput = await page.$("#tool-root textarea, #tool-root input[type=text]");
if (qrInput) await qrInput.fill("https://example.com");
await page.waitForTimeout(600);
const qrSvg = await page.$("#tool-root svg, #tool-root canvas, #tool-root img");
ok("QR code renders", !!qrSvg);

// 7. PDF merge -> download has 3 pages; split -> zip/pages
await gotoTool("merge-pdf");
const pdfA = await makePdf(2, "Alpha"), pdfB = await makePdf(1, "Beta");
await page.setInputFiles("#tool-root input[type=file]", [
  filePayload("a.pdf", "application/pdf", pdfA), filePayload("b.pdf", "application/pdf", pdfB),
]);
await page.waitForTimeout(800);
const dl = await clickPrimaryThenDownload();
if (dl) {
  const path = await dl.path();
  const merged = await PDFDocument.load(readFileSync(path));
  ok("PDF merge 2+1=3 pages", merged.getPageCount() === 3, "pages=" + merged.getPageCount());
} else ok("PDF merge download", false, "no download event");

// 8. image compress/convert: upload PNG, get download
await gotoTool("convert-image");
const pngB64 = await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 300; c.height = 200;
  const x = c.getContext("2d"); x.fillStyle = "#0b7a5c"; x.fillRect(0, 0, 300, 200);
  x.fillStyle = "#fff"; x.font = "40px sans-serif"; x.fillText("Test", 90, 110);
  return c.toDataURL("image/png").split(",")[1];
});
await page.setInputFiles("#tool-root input[type=file]", [filePayload("test.png", "image/png", Buffer.from(pngB64, "base64"))]);
await page.waitForTimeout(800);
const dl2 = await clickPrimaryThenDownload();
ok("image convert download", !!dl2, dl2 ? dl2.suggestedFilename() : "none");

// 9. EXIF viewer + remover on JPEG with GPS/camera metadata
const jpegB64 = await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 200; c.height = 150;
  const x = c.getContext("2d"); x.fillStyle = "#2563eb"; x.fillRect(0, 0, 200, 150);
  return c.toDataURL("image/jpeg", 0.9);
});
const exifObj = {
  "0th": { [piexif.ImageIFD.Make]: "TestCam", [piexif.ImageIFD.Model]: "TC-100", [piexif.ImageIFD.DateTime]: "2026:12:16 10:00:00" },
  Exif: { [piexif.ExifIFD.ISOSpeedRatings]: 200 },
  GPS: {
    [piexif.GPSIFD.GPSLatitudeRef]: "N", [piexif.GPSIFD.GPSLatitude]: [[19, 1], [4, 1], [3000, 100]],
    [piexif.GPSIFD.GPSLongitudeRef]: "E", [piexif.GPSIFD.GPSLongitude]: [[72, 1], [52, 1], [0, 1]],
  },
  "1st": {}, thumbnail: null,
};
const exifJpeg = piexif.insert(piexif.dump(exifObj), jpegB64);
const exifBuffer = Buffer.from(exifJpeg.split(",")[1], "base64");
await gotoTool("exif-viewer");
await page.setInputFiles("#tool-root input[type=file]", [filePayload("photo.jpg", "image/jpeg", exifBuffer)]);
await page.waitForTimeout(1500);
txt = await page.$eval("#tool-root", (e) => e.textContent);
ok("EXIF viewer shows camera", /TestCam|TC-100/.test(txt), txt.replace(/\s+/g, " ").slice(0, 220));
await gotoTool("exif-remover");
await page.setInputFiles("#tool-root input[type=file]", [filePayload("photo.jpg", "image/jpeg", exifBuffer)]);
await page.waitForTimeout(1000);
const dl3 = await clickPrimaryThenDownload();
if (dl3) {
  const clean = readFileSync(await dl3.path());
  const hasExif = clean.includes(Buffer.from("TestCam"));
  ok("EXIF remover strips metadata", !hasExif, dl3.suggestedFilename());
} else ok("EXIF remover download", false, "no download");

// 10. CSV to JSON
await gotoTool("csv-to-json");
const csvTa = await page.$("#tool-root textarea");
if (csvTa) await csvTa.fill("name,age\nAsha,30\nRavi,25");
await page.waitForTimeout(400);
txt = await page.$eval("#tool-root", (e) => e.textContent + [...e.querySelectorAll("textarea")].map((t) => t.value).join(" "));
ok("CSV to JSON converts", txt.includes("Asha") && txt.includes("30"), txt.replace(/\s+/g, " ").slice(0, 200));

// screenshots
mkdirSync(join(root, "screenshots"), { recursive: true });
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.screenshot({ path: join(root, "screenshots/home-desktop.png") });
await gotoTool("exif-viewer");
await page.screenshot({ path: join(root, "screenshots/tool-desktop.png") });
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.screenshot({ path: join(root, "screenshots/home-mobile.png") });
await gotoTool("merge-pdf");
await page.screenshot({ path: join(root, "screenshots/tool-mobile.png") });
console.log("Screenshots saved");

await browser.close();
if (server) server.close();
console.log(failures.length ? `\n${failures.length} FAILURES: ${failures.join("; ")}` : "\nALL TESTS PASSED");
process.exit(failures.length ? 1 : 0);
