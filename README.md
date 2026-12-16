# ToolsForAll — free online tools for everyone

279 free small tools in one website: PDF, image, image metadata (EXIF) & privacy,
text, developer, Excel/CSV, office & business (resume, invoice, rent receipt,
salary slip, GST), calculators, generators, daily/fun and social-media tools.
For students, office/corporate users, job seekers, business owners, developers
and the general public. Explicitly not Salesforce-specific.

**Privacy:** every tool runs in the browser. Files are never uploaded to a
server. The only network calls are pinned CDN libraries (pdf-lib, pdf.js,
exifr, SheetJS, Tesseract.js, ffmpeg.wasm engine for video tools, …) loaded
on demand, the currency converter's ECB reference-rate API (frankfurter.app)
and the dictionary tool's word lookup (dictionaryapi.dev), both labelled in
their tools. The only server code is the coffee endpoint (`src/worker.js`,
Pages advanced mode): it reads Samarth's UPI id from the `UPI_ID` Cloudflare
secret env var and returns the payment redirect/QR on user action. The UPI id
is never in frontend code or in this (public) repo.

**Coffee setup (one-time):** Cloudflare dashboard → Workers & Pages →
toolsforall → Settings → Variables and Secrets → add secret `UPI_ID`.
Until then the coffee button shows a graceful "being set up" message.

## Structure

```
src/registry.json        tool registry (slug, name, category, desc, icon) — source of truth
scripts/make-registry.py edit the tool list here, regenerates registry.json
src/core.js              shared UI helpers + mount registry (window.TFA)
src/home.js              home search / category filter / favourites / recent
src/style.css            site styles
src/modules/*.js         tool implementations by category (pdf, image, metadata,
                         text, dev, data, office, calc, gen, daily, social,
                         media, files + batch-2 *2.js modules)
src/coffee.js            Buy Me a Coffee modal (amounts 49/99/199/custom)
src/worker.js            Pages worker: /api/coffee-pay + /api/coffee-qr (env.UPI_ID secret)
scripts/build.mjs        generates public/ — home + one SEO page per tool
public/                  generated static site (deploy this)
test/run-tests.mjs       Playwright verification + screenshots
screenshots/             desktop/mobile home + tool screenshots
CONTRACT.md              module contract for adding tools
```

## Commands

```bash
npm install
npm run build     # generate public/
npm test          # serve public/ locally, verify all tools + functional samples
```

## Adding a tool

1. Add a line in `scripts/make-registry.py`, run it.
2. Register the mount in the matching `src/modules/*.js` (see CONTRACT.md).
3. `npm run build && npm test`, then redeploy `public/`.

## Deployment

Static site on Cloudflare Pages (free tier), project `toolsforall`,
live at https://toolsforall.pages.dev (provisional name — rename in
`scripts/build.mjs` SITE const + Pages project). Source of truth:
GitHub repo `samarth795/ToolsForAll`, branch `main`.
No backend, no database, no secrets in the frontend. Feedback is a mailto link.

Cloudflare Pages git build settings (for auto-deploy on push):
- Framework preset: None
- Build command: `node scripts/build.mjs`
- Build output directory: `public`
- Root directory: `/` (repo root)
- Production branch: `main`

`public/` is generated output and is not committed. `src/og-image.png` is
stored as `src/og-image.png.b64` in git; the build decodes it.

## Phase 2 (needs server/AI — not claimed on the site)

PDF ↔ Word/Excel with fidelity, AI writing/image tools, background remover,
video transcription, link shortener. Batch 2 (279 tools) added general PDF,
image, video/audio, text, file, calculator, daily, developer and office
tools, all browser-only, plus animated/shiny motion and coffee support.

Made by [Samarth Kapadia](https://www.linkedin.com/in/samarth-kapadia-811807327/).


Cloudflare Web Analytics counts page views only (no cookies/personal data, never file contents); visible only to Samarth in the Cloudflare dashboard.
