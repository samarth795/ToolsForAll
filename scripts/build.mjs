#!/usr/bin/env node
/* Generates the static site in public/ from src/registry.json + src/modules/*.js.
   One SEO-friendly page per tool: /tools/<slug>/ */
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = {
  name: "ToolsForAll",
  tagline: "Free online tools for everyone",
  origin: "https://toolsforall.pages.dev", // provisional; rename here + redeploy
  linkedin: "https://www.linkedin.com/in/samarth-kapadia-811807327/",
  email: "samarthkapadia39@gmail.com",
};
const CAT_MODULE = {
  "PDF": ["pdf.js", "pdf2.js", "batch3-pdf.js", "batch6-useful2.js", "batch8-pdf.js"], "Image": ["image.js", "image2.js", "batch3-image.js", "batch4-image.js", "batch6-useful2.js", "batch7-creator.js", "batch8-image.js"],
  "Metadata & Privacy": ["metadata.js", "batch4-privacy.js", "batch6-useful2.js", "batch7-useful.js"], "Text": ["text.js", "text2.js", "batch3-text.js", "batch4-text.js", "batch6-useful2.js", "batch7-useful.js", "batch8-text.js"],
  "Developer": ["dev.js", "dev2.js", "batch3-dev.js", "batch6-useful2.js"], "Excel & Data": ["data.js", "batch3-data.js", "batch7-useful.js", "batch8-data.js"],
  "Office & Business": ["office.js", "office2.js", "batch3-office.js", "batch4-office.js", "batch6-useful1.js", "batch7-creator.js", "batch8-office.js"], "Calculators": ["calc.js", "calc2.js", "batch3-calc.js", "batch4-calc.js", "batch6-useful1.js", "batch7-splitbill.js", "batch8-calc.js"],
  "Generators": ["gen.js", "batch4-text.js", "batch6-useful1.js"], "Daily & Fun": ["daily.js", "daily2.js", "batch3-daily.js", "batch5-camera.js", "batch5-camera2.js", "batch6-camera1.js", "batch6-camera2.js", "batch6-camera3.js", "batch7-camera1.js", "batch7-camera2.js", "batch7-useful.js", "batch8-camera.js", "batch8-game.js"],
  "Social Media": ["social.js", "batch3-social.js", "batch7-creator.js"], "Video & Audio": ["media.js", "batch8-media.js", "batch9-voice.js"], "File Tools": ["files.js", "batch3-files.js"],
};
const CAT_COLOR = {
  "PDF": ["#dc2626", "#fdecec"], "Image": ["#2563eb", "#e8effe"],
  "Metadata & Privacy": ["#0f766e", "#e6f4f1"], "Text": ["#b45309", "#fdf3e3"],
  "Developer": ["#334155", "#edf1f5"], "Excel & Data": ["#15803d", "#e8f6ec"],
  "Office & Business": ["#be185d", "#fdeef4"], "Calculators": ["#0369a1", "#e8f3fa"],
  "Generators": ["#c2410c", "#fdefe8"], "Daily & Fun": ["#4d7c0f", "#f2f7e4"],
  "Social Media": ["#db2777", "#fdeef5"], "Video & Audio": ["#7c3aed", "#f1eafd"],
  "File Tools": ["#a16207", "#faf3d7"],
};

const tools = JSON.parse(readFileSync(join(root, "src/registry.json"), "utf8"));
const cats = [...new Set(tools.map((t) => t.cat))];
const pub = join(root, "public");
rmSync(pub, { recursive: true, force: true });
mkdirSync(join(pub, "assets/modules"), { recursive: true });
mkdirSync(join(pub, "tools"), { recursive: true });

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const write = (p, content) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, content); };

// assets
cpSync(join(root, "src/core.js"), join(pub, "assets/core.js"));
cpSync(join(root, "src/style.css"), join(pub, "assets/style.css"));
cpSync(join(root, "src/home.js"), join(pub, "assets/home.js"));
write(join(pub, "assets/coffee.js"), readFileSync(join(root, "src/coffee.js"), "utf8") + "\n" + readFileSync(join(root, "src/feedback.js"), "utf8"));
cpSync(join(root, "src/worker.js"), join(pub, "_worker.js"));
for (const f of new Set(Object.values(CAT_MODULE).flat())) {
  const src = join(root, "src/modules", f);
  if (!existsSync(src)) throw new Error("Missing module " + f);
  cpSync(src, join(pub, "assets/modules", f));
}
write(join(pub, "assets/favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0b7a5c"/><text x="32" y="44" font-size="34" text-anchor="middle">🧰</text></svg>`);
/* PWA icons: tiny built-in PNG encoder (no deps) — brand-green tile, white T.
   Chrome installability needs real 192/512 PNGs; an SVG alone is not enough. */
function pngIcon(size) {
  const crcTable = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const inT = (x, y) => { // T inside maskable safe zone (central ~60%)
    const u = x / size, v = y / size;
    return (v > 0.28 && v < 0.42 && u > 0.26 && u < 0.74) || (u > 0.43 && u < 0.57 && v >= 0.42 && v < 0.74);
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * (size * 4 + 1) + 1 + x * 4, white = inT(x, y);
    raw[o] = white ? 255 : 11; raw[o + 1] = white ? 255 : 122; raw[o + 2] = white ? 255 : 92; raw[o + 3] = 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
writeFileSync(join(pub, "assets/icon-192.png"), pngIcon(192));
writeFileSync(join(pub, "assets/icon-512.png"), pngIcon(512));
/* Service worker: versioned cache name includes tool count + content hash. */
const swVersion = "toolsforall-" + tools.length + "-" + createHash("sha256")
  .update(readFileSync(join(root, "src/registry.json")))
  .update(readFileSync(join(root, "src/home.js")))
  .update(readFileSync(join(root, "src/style.css")))
  .update(readFileSync(join(root, "src/core.js"))).digest("hex").slice(0, 8);
write(join(pub, "sw.js"),
  readFileSync(join(root, "src/sw.js"), "utf8").replaceAll("__TFA_CACHE_VERSION__", swVersion));
if (existsSync(join(root, "src/og-image.png"))) cpSync(join(root, "src/og-image.png"), join(pub, "assets/og-image.png"));
else if (existsSync(join(root, "src/og-image.png.b64")))
  writeFileSync(join(pub, "assets/og-image.png"),
    Buffer.from(readFileSync(join(root, "src/og-image.png.b64"), "utf8").replace(/\s/g, ""), "base64"));

function head(title, desc, path, extra = "") {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE.origin}${path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE.name}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE.origin}${path}">
<meta property="og:image" content="${SITE.origin}/assets/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" id="tfa-theme-color" content="#0b7a5c">
<meta name="color-scheme" content="light dark">
<script>/* theme before first paint: saved choice, else system preference */
(function(){var t=null;try{t=localStorage.getItem("tfa-theme")}catch(e){}
if(t!=="dark"&&t!=="light")t=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";
document.documentElement.setAttribute("data-theme",t);
document.documentElement.style.colorScheme=t;
var m=document.getElementById("tfa-theme-color");if(m)m.setAttribute("content",t==="dark"?"#0b1520":"#0b7a5c");})();</script>
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${SITE.name}">
<link rel="apple-touch-icon" href="/assets/icon-192.png">
<link rel="stylesheet" href="/assets/style.css">
<style>
/* growth features (guides / next-steps / share) — same shiny design tokens */
.next-steps{margin:26px 0 4px}.next-steps h2{font-size:20px;margin:0 0 4px}
.next-steps .sub{color:var(--muted);margin:0 0 12px}
.next-chips{display:flex;flex-wrap:wrap;gap:9px}
.next-chip{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 15px;background:var(--card);
border:1.5px solid var(--line);border-radius:999px;font-weight:650;color:var(--ink);box-shadow:var(--shadow);
transition:border-color .15s,transform .12s,box-shadow .15s}
.next-chip:hover{border-color:var(--brand);text-decoration:none;transform:translateY(-1px);
box-shadow:0 6px 18px rgba(11,122,92,.16)}
.next-chip .next-cat{font-size:11.5px;font-weight:700;color:var(--brand-dark);background:var(--brand-soft);
border-radius:999px;padding:2px 8px}
.next-chip:focus-visible,.guide-card:focus-visible{outline:3px solid var(--brand);outline-offset:2px}
.guide-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(258px,1fr));gap:14px;margin:16px 0 30px}
.guide-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:18px;
box-shadow:var(--shadow);color:var(--ink);display:block;transition:transform .12s,border-color .12s}
.guide-card:hover{text-decoration:none;transform:translateY(-2px);border-color:var(--brand)}
.guide-card h3{margin:8px 0 6px;font-size:17px}.guide-card p{color:var(--muted);margin:0;font-size:14.5px}
.guide-emoji{font-size:26px}
.guide-body{max-width:780px}.guide-body h1{font-size:clamp(26px,4.5vw,38px);letter-spacing:-.02em;margin:10px 0 8px}
.guide-body h2{font-size:22px;margin:30px 0 8px}.guide-body p,.guide-body li{color:var(--body-soft)}
.guide-body ol,.guide-body ul{padding-left:22px}.guide-body li{margin:6px 0}
.guide-faq details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:13px 16px;margin:9px 0}
.guide-faq summary{font-weight:700;cursor:pointer;min-height:28px}
.guide-faq details p{margin:8px 0 2px;color:var(--muted)}
.guide-tools{display:flex;flex-wrap:wrap;gap:9px;margin:12px 0 4px}
.share-box{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);
padding:18px;margin:16px 0;word-break:break-word}
.share-box .shared-text{white-space:pre-wrap;background:var(--surface-2);border-radius:10px;padding:12px 14px;margin:10px 0}
@media(prefers-reduced-motion:reduce){.next-chip,.guide-card{transition:none}}
</style>
${extra}
</head>`;
}
const header = `<body>
<header class="site"><div class="wrap header-in">
<a class="logo" href="/"><span class="logo-mark">🧰</span>Tools<em>ForAll</em></a>
<nav class="main"><a href="/#tools">All tools</a><a class="nav-popular" href="/#popular">Start here</a><a href="/guides/">Guides</a><a href="mailto:${SITE.email}">Feedback</a><button class="theme-toggle" type="button" data-theme-toggle aria-label="Switch to dark mode" aria-pressed="false" title="Dark / light mode"><span class="theme-icon-moon" aria-hidden="true">🌙</span><span class="theme-icon-sun" aria-hidden="true">☀️</span></button></nav>
</div></header>`;
const footer = `<footer class="site"><div class="wrap">
<div class="foot-grid">
<div><h4>🧰 ${SITE.name}</h4><p>${tools.length} free online tools for students, office work, business and daily life. Files are processed in your browser — they are never uploaded to a server.</p></div>
<div><h4>Popular categories</h4><ul>${cats.slice(0, 6).map((c) => `<li><a href="/#tools" data-cat-link="${esc(c)}">${esc(c)} tools</a></li>`).join("")}</ul></div>
<div><h4>About</h4><ul><li><a href="/guides/">Guides &amp; how-tos</a></li><li><a href="mailto:${SITE.email}">Send feedback</a></li><li><a href="${SITE.linkedin}" target="_blank" rel="noopener">Creator on LinkedIn</a></li></ul></div>
</div>
<div class="coffee-strip"><button class="coffee-btn" type="button" data-coffee><span class="steam-wrap" aria-hidden="true"><i class="steam st1"></i><i class="steam st2"></i><i class="steam st3"></i></span><span>☕ Buy me a coffee</span></button><p>ToolsForAll is free forever. If a tool saved your day, a coffee keeps new tools coming.</p></div>
<div class="foot-bottom"><span>Made by <a href="${SITE.linkedin}" target="_blank" rel="noopener">Samarth Kapadia</a></span><span>Free forever · No sign-up · Private by design</span></div>
</div></footer>`;

function card(t) {
  const [fg, bg] = CAT_COLOR[t.cat];
  return `<div class="tool-card" data-slug="${t.slug}" data-cat="${esc(t.cat)}" data-search="${esc((t.name + " " + t.desc + " " + t.cat).toLowerCase())}">
<button class="fav-btn" data-fav="${t.slug}" aria-pressed="false" aria-label="Save ${esc(t.name)} to favourites" title="Favourite">★</button>
<div class="tool-icon" style="background:${bg};color:${fg}">${esc(t.icon)}</div>
<h3><a class="stretched" href="/tools/${t.slug}/">${esc(t.name)}</a></h3><p>${esc(t.desc)}</p></div>`;
}


// ---- seasonal SEO guides (unique copy; link existing + batch8 tool slugs) ----
const GUIDES = [
  { slug: "compress-photo-50kb", emoji: "🗜️", title: "How to Compress a Photo to 50KB (or Any Exact Size)",
    desc: "Shrink a JPG photo to under 50KB for exam, job and government forms — free, in your browser, without losing your face to blur.",
    intro: ["Almost every Indian exam and job form — SSC, banking, railways, state PSCs — rejects photos above a strict size like 50KB, 20KB or 100KB. The trick is not just lowering quality until it looks bad: you resize the dimensions first, then tune JPEG quality so the file lands just under the limit with the face still sharp.",
      "ToolsForAll does this entirely in your browser. Your photo is never uploaded, which matters when the photo is going on an identity document."],
    steps: ["Open Resize Image to Exact KB and drop your photo in.", "Type your target — for a 50KB limit, aim for 45–48KB so rounding never pushes you over.", "If the form also fixes dimensions (commonly around 200×230 or 350×450 pixels), set those first in Resize Image, then compress.", "Download the JPG and check the file size before uploading it to the form."],
    tips: ["Start from the original camera photo, not a WhatsApp-forwarded copy — recompressing an already-compressed photo blurs faster.", "A plain, light background compresses far better than a busy room behind you.", "If the result looks soft, reduce dimensions less and quality more: faces survive quality loss better than pixel loss."],
    tools: ["resize-image-kb", "compress-image", "exam-photo-signature-presets", "photo-resize-form"],
    faq: [["Why does the form reject my 51KB photo?", "Portals check the exact byte size, not the rounded KB your file manager shows. Aim a few KB under the stated limit."],
      ["JPG or PNG for forms?", "Almost always JPG — a PNG photo is usually 5–10× larger at the same dimensions and will blow the limit."],
      ["Will compressing make my photo blurry?", "At 50KB with sensible dimensions (around 350×450) a face stays clearly recognisable. Problems start when people compress a full 4000px photo straight to 20KB."]] },
  { slug: "ssc-photo-signature-size", emoji: "📝", title: "SSC Photo & Signature Size: Exact KB and Dimensions",
    desc: "SSC CGL, CHSL, GD and MTS photo and signature requirements explained, with free tools to hit the exact size in one go.",
    intro: ["SSC forms are famous for rejecting uploads at the last step. The usual pattern across SSC exams: a recent passport-style photo in JPG, roughly 20–50KB, and a signature in JPG around 10–20KB, both within fixed pixel dimensions stated in that year's notification. Always confirm the numbers in your specific notification — they do change — then match them exactly.",
      "The fastest route is the exam preset tool: pick the SSC preset and it produces photo and signature files at the right dimensions and KB together, instead of you juggling two separate resizers."],
    steps: ["Check your notification for the exact photo/signature KB range and dimensions.", "Open Exam Photo & Signature Presets and choose the SSC preset (adjust KB if your notification differs).", "Add a straight-on photo with a light background and a signature signed in black or blue ink on white paper.", "Download both JPGs and verify each file size sits inside the allowed range before submitting."],
    tips: ["Sign on plain white paper, photograph it straight, and crop tight — grey shadows waste KB and can fail the signature check.", "Do not wear a cap or dark glasses in the photo; SSC instructions require a clear face and ears visible where possible.", "Keep the same photo for admit card and document verification stages — mismatched photos cause delays."],
    tools: ["exam-photo-signature-presets", "signature-resize", "photo-resize-form", "resize-image-kb"],
    faq: [["What if my signature is under the minimum KB?", "Too-small files can also be rejected. The preset pads quality up so the file lands inside the range, not just under the maximum."],
      ["Can I use a phone photo for SSC?", "Yes, if it is sharp, front-facing and evenly lit. The tools handle the resizing; the camera just needs a clean original."],
      ["Photo with name and date printed on it?", "Some SSC notifications ask for the photo to carry the date it was taken. Read your notification — if required, use a recent photo and follow that instruction exactly."]] },
  { slug: "upsc-photo-size", emoji: "🎓", title: "UPSC Photo & Signature Size for the Application Form",
    desc: "UPSC CSE photo and signature upload rules explained in plain words, plus free browser tools to prepare both files correctly.",
    intro: ["The UPSC online application asks for a JPG photograph and signature within a stated KB range and pixel dimensions (recent cycles have used a wider range than SSC, commonly tens to a few hundred KB — your year's notification is the authority). Because the range is wider, quality is rarely the problem; wrong dimensions and sideways signatures are.",
      "Prepare both files before you start the form. The application session times out, and hunting for a resizer mid-form is how mistakes happen."],
    steps: ["Note the exact KB range and dimensions from the current UPSC notification/instructions PDF.", "Open Exam Photo & Signature Presets, pick the UPSC-style preset and adjust the target KB to sit mid-range.", "Use a recent, front-facing photo on a light background; sign in black ink on white paper for the signature.", "Download, check both file sizes, and only then begin the application form."],
    tips: ["Mid-range KB is safest: very small files look poor when printed on the admit card, very large ones risk rejection.", "Scan or photograph the signature straight-on — a tilted signature can look like someone else's.", "Keep a backup folder with the exact uploaded files; you may need identical copies later in the process."],
    tools: ["exam-photo-signature-presets", "photo-resize-form", "signature-resize", "compress-image"],
    faq: [["Does UPSC accept a photo with spectacles?", "If you normally wear them, a photo with clear (non-tinted) glasses is generally fine, as long as your eyes are clearly visible without glare."],
      ["My photo is 500KB. Is that a problem?", "If it is above the range in your notification, yes — compress it down into range rather than hoping the portal resizes it for you."],
      ["Can I change the photo after submitting?", "Usually not easily. Treat the upload as final and double-check the preview the portal shows you."]] },
  { slug: "passport-photo-size", emoji: "🛂", title: "Passport Photo Size: India, US, UK & Visa Sizes Explained",
    desc: "Correct passport and visa photo dimensions for India (2×2 inch), US, UK and Schengen — make a print-ready sheet free in your browser.",
    intro: ["'Passport size' means different things in different countries. Indian passport applications commonly use a 2×2 inch (51×51mm) photo with a white background, the US uses the same 2×2 inch square, the UK asks for 35×45mm, and Schengen visas use 35×45mm with strict face proportions. Using the wrong one is a classic reason for a returned application.",
      "The Passport Photo Maker crops your photo to the size you pick and tiles copies onto a printable sheet, so one home print gives you a full set — no studio visit, and your photo never leaves your device."],
    steps: ["Pick your country/document size in Passport Photo Maker.", "Upload a front-facing photo with a plain light background and even lighting.", "Adjust the crop so your head fills the guide area the way the tool shows.", "Download the sheet and print it at 100% scale (not 'fit to page') on photo paper, then cut along the guides."],
    tips: ["White or very light background, no shadows behind the head — this is the rule most home photos break.", "Neutral expression, mouth closed, both eyes open, no hair covering the face.", "Print at exactly 100%: 'fit to page' silently shrinks the photo below the required millimetres."],
    tools: ["passport-photo", "exam-photo-signature-presets", "crop-image", "resize-image"],
    faq: [["Can I take a passport photo on my phone?", "Yes — stand facing a window in daylight, plain wall behind you, phone at eye level. The tool handles size and layout."],
      ["How recent must the photo be?", "Most authorities want a photo from the last six months that looks like you now."],
      ["Why was my photo rejected for background?", "Cream walls, shadows and patterned backgrounds are the top causes. A plain white sheet behind you fixes most of it."]] },
  { slug: "whatsapp-status-video-split", emoji: "💬", title: "How to Split a Long Video for WhatsApp Status",
    desc: "Cut a long video into status-length parts that play in order — free, in your browser, no watermark and no upload.",
    intro: ["WhatsApp Status only accepts short clips (commonly 30 seconds per status, with longer limits rolling out in some regions), so a one-minute birthday or travel video gets chopped awkwardly or refused. Splitting it yourself into equal parts keeps the story in order: part 1, part 2, part 3, each uploading cleanly.",
      "The Reels Reframer & Status Splitter does the cutting locally in your browser and can also reframe landscape video to the vertical 9:16 status shape with a blurred background instead of black bars."],
    steps: ["Open Reels Reframer & Status Splitter and add your video.", "Choose the status length you want per part (30 seconds is the safe default).", "Pick vertical 9:16 reframing if your video is landscape.", "Download the parts and upload them to Status in numbered order."],
    tips: ["Upload parts back-to-back so they appear in sequence for viewers.", "If a part still fails, shorten it slightly — a clip a fraction over the limit gets trimmed by WhatsApp at a random point.", "Vertical video fills the phone screen; landscape with black bars looks tiny on Status."],
    tools: ["reels-reframer-status-splitter", "trim-video", "video-compressor-target-size", "whatsapp-link-generator"],
    faq: [["Does splitting reduce quality?", "Each part is re-encoded once at good quality. Starting from the original file (not a forwarded copy) keeps it sharp."],
      ["Can I split a video for Instagram Reels too?", "Yes — reframe to 9:16 and split to the length you need; the same tool covers both."],
      ["Is my video uploaded anywhere?", "No. The cutting happens in your browser; the file stays on your device."]] },
  { slug: "compress-video-for-whatsapp", emoji: "🎬", title: "How to Compress a Video for WhatsApp (Without It Looking Terrible)",
    desc: "Make a big video small enough to send quickly on WhatsApp — target an exact size, keep faces clear, all in your browser.",
    intro: ["A two-minute 4K phone video can be several hundred MB. Sending that on mobile data is slow, expensive, and WhatsApp will recompress it anyway — usually badly. Compressing it yourself first, to a size you choose, gives you control: smaller file, faster upload, and quality you approved before sending.",
      "The Video Compressor (Target Size) works backwards from the size you want — tell it 'about 15MB' and it picks the bitrate to land there, instead of making you guess quality sliders."],
    steps: ["Open Video Compressor (Target Size) and add your video.", "Enter the size you want, or pick a preset for WhatsApp sending.", "If the video is 4K, dropping to 720p usually halves the size with no visible loss on a phone screen.", "Download the compressed MP4 and send that file instead of the original."],
    tips: ["Resolution is the biggest lever: 4K → 720p beats any quality slider for phone viewing.", "For Status, length matters more than size — split long videos first, then compress.", "Send the original only when the receiver truly needs print/archive quality; for watching, compressed is identical on a phone."],
    tools: ["video-compressor-target-size", "reels-reframer-status-splitter", "trim-video", "compress-image"],
    faq: [["What size should I target for WhatsApp?", "For quick sending on mobile data, 10–20MB for a couple of minutes of video looks good and uploads fast. Smaller is fine for short clips."],
      ["MP4 or MOV?", "MP4 plays everywhere, including WhatsApp on Android and iPhone. Convert MOV screen recordings to MP4 before sending."],
      ["Will compressing twice ruin it?", "Each re-encode loses a little. Compress once from the original rather than forwarding an already-compressed copy."]] },
];
const toolBySlug = Object.fromEntries(tools.map((t) => [t.slug, t]));
const prettifySlug = (slug) => slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
function guideToolChips(g) {
  return `<div class="guide-tools">` + g.tools.map((slug) => {
    const t = toolBySlug[slug];
    const name = t ? t.name : prettifySlug(slug), icon = t ? t.icon : "🧰", cat = t ? t.cat : "New";
    return `<a class="next-chip" href="/tools/${slug}/">${esc(icon)} ${esc(name)}<span class="next-cat">${esc(cat)}</span></a>`;
  }).join("") + `</div>`;
}
function guideCard(g) {
  return `<a class="guide-card" href="/guides/${g.slug}/"><span class="guide-emoji" aria-hidden="true">${g.emoji}</span><h3>${esc(g.title)}</h3><p>${esc(g.desc)}</p></a>`;
}

/* Workflow chaining: after finishing a tool, the useful next step is usually
   in another category (PDF -> image/text, Image -> metadata/social, ...). */
const NEXT_PREF = {
  "PDF": ["resize-image-kb", "image-to-text-ocr", "exif-remover", "word-counter"],
  "Image": ["exif-remover", "instagram-resizer", "jpg-to-pdf", "qr-generator"],
  "Metadata & Privacy": ["compress-image", "compress-pdf", "photo-censor", "qr-generator"],
  "Text": ["qr-generator", "pdf-to-text", "whatsapp-link-generator", "compress-image"],
  "Developer": ["qr-generator", "case-converter", "compress-image", "word-counter"],
  "Excel & Data": ["compress-pdf", "qr-generator", "word-counter", "jpg-to-pdf"],
  "Office & Business": ["jpg-to-pdf", "qr-generator", "compress-image", "whatsapp-link-generator"],
  "Calculators": ["qr-generator", "word-counter", "compress-pdf", "whatsapp-link-generator"],
  "Generators": ["whatsapp-link-generator", "compress-image", "case-converter", "exif-remover"],
  "Daily & Fun": ["instagram-resizer", "compress-image", "qr-generator", "whatsapp-link-generator"],
  "Social Media": ["compress-image", "exif-remover", "qr-generator", "trim-video"],
  "Video & Audio": ["compress-image", "whatsapp-link-generator", "qr-generator", "instagram-resizer"],
  "File Tools": ["compress-pdf", "compress-image", "exif-remover", "qr-generator"],
};
function nextSteps(t) {
  const pref = (NEXT_PREF[t.cat] || []).map((slug) => toolBySlug[slug])
    .filter((x) => x && x.cat !== t.cat && x.slug !== t.slug);
  const rot = pref.length ? [...t.slug].reduce((a, c) => a + c.charCodeAt(0), 0) % pref.length : 0;
  const picks = [...pref.slice(rot), ...pref.slice(0, rot)].slice(0, 3);
  for (const x of tools) { // fallback: popular tools from other categories
    if (picks.length >= 3) break;
    if (x.popular && x.cat !== t.cat && x.slug !== t.slug && !picks.includes(x)) picks.push(x);
  }
  if (!picks.length) return "";
  return `<section class="next-steps" aria-label="Next steps"><h2>➡️ Next steps</h2>
<p class="sub">Often useful right after ${esc(t.name)} — from other categories:</p>
<div class="next-chips">${picks.map((x) =>
    `<a class="next-chip" href="/tools/${x.slug}/">${esc(x.icon)} ${esc(x.name)}<span class="next-cat">${esc(x.cat)}</span></a>`).join("")}
</div></section>`;
}

// ---- home ----
const popular = tools.filter((t) => t.popular);
const home = `${head(`${SITE.name} — ${tools.length} Free Online Tools for Everyone`, `Free PDF, image, metadata, text, developer, office and calculator tools. ${tools.length} tools, no sign-up, files processed privately in your browser.`, "/")}
${header}
<div class="hero"><div class="wrap">
<h1 data-tool-count="${tools.length}">${tools.length} free tools, <em>for everyone</em></h1>
<p data-i18n="heroSub">PDF converter, image tools, metadata remover, resume &amp; invoice makers, calculators and much more — for students, office, business and daily life.</p>
<div class="search-box"><span class="s-icon">🔍</span><input id="search" type="search" data-tool-count="${tools.length}" placeholder="Search ${tools.length} tools… try “compress pdf”" aria-label="Search tools" autocomplete="off"></div>
<div class="trust"><span class="trust-hero">🔒 Files never leave your browser</span><span>🆓 100% free</span><span>🚫 No sign-up</span><span>📱 Works on mobile</span></div>
<div class="hero-coffee"><button class="coffee-btn coffee-btn-hero" type="button" data-coffee><span class="steam-wrap" aria-hidden="true"><i class="steam st1"></i><i class="steam st2"></i><i class="steam st3"></i></span><span>☕ Buy me a coffee</span></button></div>
</div></div>
<main class="wrap" id="tools">
<div class="cat-bar" id="cat-bar">
<button class="cat-chip active" data-cat="All">All tools (${tools.length})</button>
${cats.map((c) => `<button class="cat-chip" data-cat="${esc(c)}">${esc(c)} (${tools.filter((t) => t.cat === c).length})</button>`).join("\n")}
<button class="cat-chip" data-cat="__fav">★ Favourites</button>
</div>
<section class="block" id="recent-block" hidden><h2 data-i18n="recent">Recently used</h2><p class="sub" data-i18n="recentSub">Jump back into your last tools.</p><div class="grid" id="recent-grid"></div></section>
<section class="block" id="popular"><h2 data-i18n="startHere">⭐ Start here</h2><p class="sub" data-i18n="startHereSub">Hand-picked everyday tools — a good place to begin.</p><div class="grid" id="popular-grid">
${popular.map(card).join("\n")}
</div></section>
<section class="block" id="guides-block"><h2 data-i18n="guides">📚 Guides</h2><p class="sub" data-i18n="guidesSub">Step-by-step help for exam photos, WhatsApp video and other everyday headaches.</p>
<div class="guide-grid">${GUIDES.map(guideCard).join("\n")}</div></section>
${cats.map((c) => `<section class="block cat-section" data-cat-section="${esc(c)}"><h2>${esc(c)} tools</h2><p class="sub">${tools.filter((t) => t.cat === c).length} free ${esc(c.toLowerCase())} tools, processed in your browser.</p><div class="grid">
${tools.filter((t) => t.cat === c).map(card).join("\n")}
</div></section>`).join("\n")}
<div class="empty" id="no-results" hidden>No tools match your search. Try “pdf”, “image”, “qr” or “calculator”.<br><br><a href="mailto:${SITE.email}?subject=Tool%20request">Request a tool →</a></div>
</main>
${footer}
<script src="/assets/home.js"></script>
<script src="/assets/coffee.js"></script>
</body></html>`;
write(join(pub, "index.html"), home);

// ---- tool pages ----
for (const t of tools) {
  const [fg, bg] = CAT_COLOR[t.cat];
  const related = tools.filter((x) => x.cat === t.cat && x.slug !== t.slug).slice(0, 4);
  const title = `${t.name} Online Free — ${SITE.name}`;
  const desc = `${t.desc}. Free, no sign-up, processed privately in your browser.`;
  const page = `${head(title, desc, `/tools/${t.slug}/`)}
${header}
<main class="wrap">
<div class="crumbs"><a href="/">Home</a> › <a href="/#tools">${esc(t.cat)} tools</a> › ${esc(t.name)}</div>
<div class="tool-head">
<div class="tool-icon" style="background:${bg};color:${fg}">${esc(t.icon)}</div>
<div><h1>${esc(t.name)}</h1><p>${esc(t.desc)}.</p>
<span class="privacy-line">🔒 Private — your files are processed in your browser, never uploaded</span></div>
</div>
<div class="tool-panel" id="tool-root"><p class="note">Loading tool…</p></div>
${nextSteps(t)}
<section class="related"><h2>More ${esc(t.cat)} tools</h2><div class="grid">
${related.map(card).join("\n")}
</div></section>
</main>
${footer}
<script src="/assets/core.js"></script>
${CAT_MODULE[t.cat].map((f) => `<script src="/assets/modules/${f}"></script>`).join("\n")}
<script>window.TFA.mountTool(${JSON.stringify(t.slug)}, document.getElementById("tool-root"));</script>
<script src="/assets/home.js"></script>
<script src="/assets/coffee.js"></script>
</body></html>`;
  write(join(pub, "tools", t.slug, "index.html"), page);
}


// ---- guides index + guide pages ----
write(join(pub, "guides", "index.html"), `${head(`Guides & How-Tos — ${SITE.name}`,
  "Step-by-step guides: compress a photo to 50KB, SSC and UPSC photo sizes, passport photo sizes, WhatsApp status splitting and video compression.", "/guides/")}
${header}
<main class="wrap">
<div class="crumbs"><a href="/">Home</a> › Guides</div>
<div class="guide-body"><h1>📚 Guides &amp; how-tos</h1>
<p>Short, practical guides for the jobs people actually get stuck on — exam form photos, passport sizes, WhatsApp video limits. Every guide links to the free tool that does the job in your browser.</p></div>
<div class="guide-grid">${GUIDES.map(guideCard).join("\n")}</div>
</main>
${footer}
<script src="/assets/home.js"></script>
<script src="/assets/coffee.js"></script>
</body></html>`);
for (const g of GUIDES) {
  const faqLd = JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: g.faq.map(([q, a]) => ({ "@type": "Question", name: q,
      acceptedAnswer: { "@type": "Answer", text: a } })) }).replace(/</g, "\\u003c");
  const others = GUIDES.filter((x) => x.slug !== g.slug).slice(0, 3);
  write(join(pub, "guides", g.slug, "index.html"), `${head(`${g.title} — ${SITE.name}`, g.desc,
    `/guides/${g.slug}/`, `<script type="application/ld+json">${faqLd}</script>`)}
${header}
<main class="wrap">
<div class="crumbs"><a href="/">Home</a> › <a href="/guides/">Guides</a> › ${esc(g.title)}</div>
<article class="guide-body">
<h1>${g.emoji} ${esc(g.title)}</h1>
${g.intro.map((para) => `<p>${esc(para)}</p>`).join("\n")}
<h2>Use these free tools</h2>
${guideToolChips(g)}
<p class="sub">🔒 All of them run in your browser — your files are never uploaded.</p>
<h2>Step by step</h2>
<ol>${g.steps.map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
<h2>Tips that save a rejection</h2>
<ul>${g.tips.map((tip) => `<li>${esc(tip)}</li>`).join("")}</ul>
<h2 class="guide-faq-title">Common questions</h2>
<div class="guide-faq">${g.faq.map(([q, a]) =>
  `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n")}</div>
</article>
<section class="block"><h2>More guides</h2><div class="guide-grid">${others.map(guideCard).join("\n")}</div></section>
</main>
${footer}
<script src="/assets/home.js"></script>
<script src="/assets/coffee.js"></script>
</body></html>`);
}

// ---- /share/ landing (PWA share_target; params rendered via textContent) ----
write(join(pub, "share", "index.html"), `${head(`Shared with ${SITE.name}`,
  "You shared something to ToolsForAll. Turn it into a QR code, clean up the text, or make a WhatsApp link — free and private.",
  "/share/", `<meta name="robots" content="noindex">`)}
${header}
<main class="wrap">
<div class="guide-body">
<h1>📥 Shared with ToolsForAll</h1>
<p>Thanks! Here is what you shared. Pick what to do with it — everything below runs in your browser, and the shared text is shown only on this device.</p>
<div class="share-box" id="share-box" aria-live="polite">
<p class="sub" id="share-empty">Nothing was shared yet. Install ToolsForAll, then use your phone's Share button and choose ToolsForAll — the link or text will land here.</p>
<div id="share-content" hidden>
<strong id="share-title"></strong>
<div class="shared-text" id="share-text"></div>
<p id="share-url-wrap" hidden>Link: <a id="share-url" href="#" rel="noopener noreferrer"></a></p>
</div>
</div>
<h2>What next?</h2>
<div class="guide-tools">
<a class="next-chip" href="/tools/qr-generator/">🔳 Make a QR code<span class="next-cat">Generators</span></a>
<a class="next-chip" href="/tools/word-counter/">🔤 Count / clean text<span class="next-cat">Text</span></a>
<a class="next-chip" href="/tools/case-converter/">Aa Fix capitalisation<span class="next-cat">Text</span></a>
<a class="next-chip" href="/tools/whatsapp-link-generator/">💬 WhatsApp link<span class="next-cat">Social Media</span></a>
</div>
<p><button class="next-chip" type="button" id="share-copy">📋 Copy shared text</button>
<a class="next-chip" href="/#tools">🧰 Browse all tools</a></p>
<p class="sub">Tip: copy the shared text first, then paste it into the tool you open.</p>
</div>
</main>
${footer}
<script>
(function () {
  var q = new URLSearchParams(location.search);
  var title = (q.get("title") || "").slice(0, 500);
  var text = (q.get("text") || "").slice(0, 5000);
  var url = (q.get("url") || "").slice(0, 2000);
  /* some apps put the link inside text instead of url */
  if (!url) { var m = text.match(/https?:\/\/[^\\s]+/); if (m) url = m[0]; }
  var combined = [title, text, url].filter(Boolean).join("\\n");
  if (combined) {
    document.getElementById("share-empty").hidden = true;
    document.getElementById("share-content").hidden = false;
    document.getElementById("share-title").textContent = title || "Shared content";
    document.getElementById("share-text").textContent = text || url;
    if (/^https?:\/\//i.test(url)) {
      var a = document.getElementById("share-url");
      a.href = url; a.textContent = url;
      document.getElementById("share-url-wrap").hidden = false;
    }
  }
  var btn = document.getElementById("share-copy");
  btn.addEventListener("click", function () {
    if (!combined) { btn.textContent = "Nothing to copy yet"; return; }
    function done() { btn.textContent = "✅ Copied — now paste it into a tool"; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(combined).then(done, function () { btn.textContent = "Copy failed — long-press the text above"; });
    } else {
      var ta = document.createElement("textarea");
      ta.value = combined; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { btn.textContent = "Copy failed — long-press the text above"; }
      ta.remove();
    }
  });
})();
</script>
<script src="/assets/home.js"></script>
<script src="/assets/coffee.js"></script>
</body></html>`);

// ---- sitemap / robots / headers / manifest ----
const urls = ["/", "/guides/", ...GUIDES.map((g) => `/guides/${g.slug}/`), ...tools.map((t) => `/tools/${t.slug}/`)];
write(join(pub, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map((u) => `<url><loc>${SITE.origin}${u}</loc></url>`).join("\n") + "\n</urlset>\n");
write(join(pub, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE.origin}/sitemap.xml\n`);
write(join(pub, "_headers"), `/assets/*
  Cache-Control: public, max-age=3600
/sw.js
  Cache-Control: no-cache
  Service-Worker-Allowed: /
/manifest.webmanifest
  Cache-Control: public, max-age=3600
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`);
write(join(pub, "manifest.webmanifest"), JSON.stringify({
  name: SITE.name + " — " + SITE.tagline, short_name: SITE.name,
  description: tools.length + " free online tools for everyone. Files are processed in your browser, never uploaded.",
  id: "/", start_url: "/?source=pwa", scope: "/", display: "standalone",
  orientation: "any", lang: "en", dir: "ltr",
  background_color: "#f7f9fb", theme_color: "#0b7a5c",
  categories: ["utilities", "productivity", "education"],
  icons: [
    { src: "/assets/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/assets/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/assets/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    { src: "/assets/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
  ],
  shortcuts: [
    { name: "Compress PDF", url: "/tools/compress-pdf/", icons: [{ src: "/assets/icon-192.png", sizes: "192x192" }] },
    { name: "Compress Image", url: "/tools/compress-image/", icons: [{ src: "/assets/icon-192.png", sizes: "192x192" }] },
    { name: "Guides", url: "/guides/", icons: [{ src: "/assets/icon-192.png", sizes: "192x192" }] },
  ],
  share_target: {
    action: "/share/", method: "GET", enctype: "application/x-www-form-urlencoded",
    params: { title: "title", text: "text", url: "url" },
  },
}, null, 1));

console.log(`Built ${tools.length} tools, ${cats.length} categories, ${GUIDES.length} guides, SW ${swVersion} -> public/`);
for (const c of cats) console.log(" ", c, tools.filter((t) => t.cat === c).length);
