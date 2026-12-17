#!/usr/bin/env node
/* Generates the static site in public/ from src/registry.json + src/modules/*.js.
   One SEO-friendly page per tool: /tools/<slug>/ */
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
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
  "PDF": ["pdf.js", "pdf2.js", "batch3-pdf.js", "batch6-useful2.js"], "Image": ["image.js", "image2.js", "batch3-image.js", "batch4-image.js", "batch6-useful2.js", "batch7-creator.js"],
  "Metadata & Privacy": ["metadata.js", "batch4-privacy.js", "batch6-useful2.js", "batch7-useful.js"], "Text": ["text.js", "text2.js", "batch3-text.js", "batch4-text.js", "batch6-useful2.js", "batch7-useful.js"],
  "Developer": ["dev.js", "dev2.js", "batch3-dev.js", "batch6-useful2.js"], "Excel & Data": ["data.js", "batch3-data.js", "batch7-useful.js"],
  "Office & Business": ["office.js", "office2.js", "batch3-office.js", "batch4-office.js", "batch6-useful1.js", "batch7-creator.js"], "Calculators": ["calc.js", "calc2.js", "batch3-calc.js", "batch4-calc.js", "batch6-useful1.js", "batch7-splitbill.js"],
  "Generators": ["gen.js", "batch4-text.js", "batch6-useful1.js"], "Daily & Fun": ["daily.js", "daily2.js", "batch3-daily.js", "batch5-camera.js", "batch5-camera2.js", "batch6-camera1.js", "batch6-camera2.js", "batch6-camera3.js", "batch7-camera1.js", "batch7-camera2.js", "batch7-useful.js"],
  "Social Media": ["social.js", "batch3-social.js", "batch7-creator.js"], "Video & Audio": ["media.js"], "File Tools": ["files.js", "batch3-files.js"],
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
if (existsSync(join(root, "src/og-image.png"))) cpSync(join(root, "src/og-image.png"), join(pub, "assets/og-image.png"));
else if (existsSync(join(root, "src/og-image.png.b64")))
  writeFileSync(join(pub, "assets/og-image.png"),
    Buffer.from(readFileSync(join(root, "src/og-image.png.b64"), "utf8").replace(/\s/g, ""), "base64"));

function head(title, desc, path) {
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
<link rel="stylesheet" href="/assets/style.css">
</head>`;
}
const header = `<body>
<header class="site"><div class="wrap header-in">
<a class="logo" href="/"><span class="logo-mark">🧰</span>Tools<em>ForAll</em></a>
<nav class="main"><a href="/#tools">All tools</a><a class="nav-popular" href="/#popular">Start here</a><a href="mailto:${SITE.email}">Feedback</a></nav>
</div></header>`;
const footer = `<footer class="site"><div class="wrap">
<div class="foot-grid">
<div><h4>🧰 ${SITE.name}</h4><p>${tools.length} free online tools for students, office work, business and daily life. Files are processed in your browser — they are never uploaded to a server.</p></div>
<div><h4>Popular categories</h4><ul>${cats.slice(0, 6).map((c) => `<li><a href="/#tools" data-cat-link="${esc(c)}">${esc(c)} tools</a></li>`).join("")}</ul></div>
<div><h4>About</h4><ul><li><a href="mailto:${SITE.email}">Send feedback</a></li><li><a href="${SITE.linkedin}" target="_blank" rel="noopener">Creator on LinkedIn</a></li></ul></div>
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

// ---- home ----
const popular = tools.filter((t) => t.popular);
const home = `${head(`${SITE.name} — ${tools.length} Free Online Tools for Everyone`, `Free PDF, image, metadata, text, developer, office and calculator tools. ${tools.length} tools, no sign-up, files processed privately in your browser.`, "/")}
${header}
<div class="hero"><div class="wrap">
<h1>${tools.length} free tools, <em>for everyone</em></h1>
<p>PDF converter, image tools, metadata remover, resume &amp; invoice makers, calculators and much more — for students, office, business and daily life.</p>
<div class="search-box"><span class="s-icon">🔍</span><input id="search" type="search" placeholder="Search ${tools.length} tools… try “compress pdf”" aria-label="Search tools" autocomplete="off"></div>
<div class="trust"><span class="trust-hero">🔒 Files never leave your browser</span><span>🆓 100% free</span><span>🚫 No sign-up</span><span>📱 Works on mobile</span></div>
<div class="hero-coffee"><button class="coffee-btn coffee-btn-hero" type="button" data-coffee><span class="steam-wrap" aria-hidden="true"><i class="steam st1"></i><i class="steam st2"></i><i class="steam st3"></i></span><span>☕ Buy me a coffee</span></button></div>
</div></div>
<main class="wrap" id="tools">
<div class="cat-bar" id="cat-bar">
<button class="cat-chip active" data-cat="All">All tools (${tools.length})</button>
${cats.map((c) => `<button class="cat-chip" data-cat="${esc(c)}">${esc(c)} (${tools.filter((t) => t.cat === c).length})</button>`).join("\n")}
<button class="cat-chip" data-cat="__fav">★ Favourites</button>
</div>
<section class="block" id="recent-block" hidden><h2>Recently used</h2><p class="sub">Jump back into your last tools.</p><div class="grid" id="recent-grid"></div></section>
<section class="block" id="popular"><h2>⭐ Start here</h2><p class="sub">Hand-picked everyday tools — a good place to begin.</p><div class="grid" id="popular-grid">
${popular.map(card).join("\n")}
</div></section>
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

// ---- sitemap / robots / headers / manifest ----
const urls = ["/", ...tools.map((t) => `/tools/${t.slug}/`)];
write(join(pub, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map((u) => `<url><loc>${SITE.origin}${u}</loc></url>`).join("\n") + "\n</urlset>\n");
write(join(pub, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE.origin}/sitemap.xml\n`);
write(join(pub, "_headers"), `/assets/*
  Cache-Control: public, max-age=3600
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`);
write(join(pub, "manifest.webmanifest"), JSON.stringify({
  name: SITE.name, short_name: SITE.name, start_url: "/", display: "standalone",
  background_color: "#ffffff", theme_color: "#0b7a5c",
  icons: [{ src: "/assets/favicon.svg", sizes: "any", type: "image/svg+xml" }],
}, null, 1));

console.log(`Built ${tools.length} tools, ${cats.length} categories -> public/`);
for (const c of cats) console.log(" ", c, tools.filter((t) => t.cat === c).length);
