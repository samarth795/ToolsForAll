# ToolsForAll — free online tools for everyone

146 free small tools in one website: PDF, image, image metadata (EXIF) & privacy,
text, developer, Excel/CSV, office & business (resume, invoice, rent receipt,
salary slip, GST), calculators, generators, daily/fun and social-media tools.
For students, office/corporate users, job seekers, business owners, developers
and the general public. Explicitly not Salesforce-specific.

**Privacy:** every tool runs in the browser. Files are never uploaded to a
server. The only network calls are pinned CDN libraries (pdf-lib, pdf.js,
exifr, SheetJS, Tesseract.js, …) loaded on demand, and the currency converter's
ECB reference-rate API (frankfurter.app), labelled in the tool.

## Structure

```
src/registry.json        tool registry (slug, name, category, desc, icon) — source of truth
scripts/make-registry.py edit the tool list here, regenerates registry.json
src/core.js              shared UI helpers + mount registry (window.TFA)
src/home.js              home search / category filter / favourites / recent
src/style.css            site styles
src/modules/*.js         tool implementations by category (pdf, image, metadata,
                         text, dev, data, office, calc, gen, daily, social)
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

## Phase 2 (not in v1, needs server/AI — not claimed on the site)

PDF ↔ Word/Excel with fidelity, AI writing/image tools, background remover,
video conversion/transcription, link shortener.

Made by [Samarth Kapadia](https://www.linkedin.com/in/samarth-kapadia-811807327/).
