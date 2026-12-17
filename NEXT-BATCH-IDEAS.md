# ToolsForAll — Next Batch Ideas (Batch scan 2026-12-17)

Live: 328 tools. Samarth approves a batch of 10–20 before building. All picks below are checked against the 328-tool registry and CLAUDE-IDEAS-2026-12-17.md — no duplicates. Browser-only, no API/token cost unless flagged.

## Ranked batch (18)

1. **Auto Captions & Subtitle Generator** — Upload audio/video, Whisper-tiny (transformers.js, ~40 MB one-time) transcribes on-device, exports SRT/VTT/TXT + styled caption preview. *Why:* creators' #1 search; TinyWow/competitors push AI transcription; privacy hook. *Feasibility:* yes, honest Hindi quality label. *Build:* M–H.
2. **Exam Photo + Signature Preset Pack** — One-tap SSC/UPSC/NEET/JEE/IBPS/PAN presets: exact px + KB range + name/date-of-photo strip, dated/verified labels. *Why:* India's biggest form-season searches; rival Indian sites are built entirely around this. *Feasibility:* yes, extends existing resize engine. *Build:* E–M.
3. **PDF to Word (basic) + PDF Tables to Excel** — pdf.js text extraction into DOCX; simple table detection into XLSX, honestly labelled "best for text PDFs". *Why:* iLovePDF/Smallpdf/Sejda's top search; their OCR/layout versions are paywalled. *Feasibility:* basic yes; high-fidelity needs paid server (flagged below). *Build:* M.
4. **Magic Eraser / Object Remover** — Paint over an object/person, LaMa inpainting ONNX (~37 MB) fills background. *Why:* TinyWow's AI image push; huge "remove object from photo" demand, before/after shares. *Feasibility:* yes, desktop-fast/phone-slower label. *Build:* M–H.
5. **Audio Noise Remover** — RNNoise WASM (~5 MB) cleans voice recordings/videos. *Why:* teachers, podcasters, meeting recordings; instant before/after. *Feasibility:* yes. *Build:* M.
6. **Reels Reframer + WhatsApp Status Splitter** — Convert video to 9:16/1:1/4:5 with blurred fill or face-centered crop; split long video into status-length chunks. *Why:* every creator repurposes video; WhatsApp status is India-massive. *Feasibility:* ffmpeg.wasm/WebCodecs, cap length on phones. *Build:* M.
7. **Video Compressor to Target Size** — Compress MP4 to 10/16/25/50 MB for WhatsApp/email. *Why:* top everyday video search; competitors upload to servers. *Feasibility:* ffmpeg.wasm, honest speed/size caps. *Build:* M.
8. **Laser Eyes / X-Ray Mirror Camera** — Face+hand tracking effect: laser beams from eyes to fingertips, skull/brain overlay follows head. *Why:* trending MediaPipe demos; pure screen-record viral like Air Canvas. *Feasibility:* yes, MediaPipe. *Build:* M.
9. **Eyebrow Tetris / Face-Controlled Game** — Raise eyebrows to rotate, open mouth to drop; or blink/mouth runner. *Why:* funny to watch = shares. *Feasibility:* yes, blendshapes. *Build:* M.
10. **Teach-Your-Own Gesture** — Record custom hand poses, train KNN in-browser, map to emoji/sound/key, export JSON. *Why:* maker/dev community shares; feeds other camera tools. *Feasibility:* yes. *Build:* M.
11. **Hand-Controlled 3D Lab** — Pinch to rotate/zoom solar system, DNA, atoms, solids (three.js). *Why:* teachers screen-share; student wow moment. *Feasibility:* yes. *Build:* M.
12. **Chat with Your PDF (lite)** — Chunk + MiniLM embeddings (~23 MB), returns best passages with page numbers. *Why:* high-volume search; retrieval version works on phones, no upload. *Feasibility:* yes, label retrieval-only. *Build:* M–H.
13. **Offline Translator (English ↔ Hindi)** — opus-mt small models, works offline after first load. *Why:* students/small business; no limits/sign-up. *Feasibility:* yes, moderate quality labelled. *Build:* M.
14. **3D Depth Photo** — Depth Anything small → parallax orbit GIF/MP4 export. *Why:* impressive, low competition, Reels-friendly. *Feasibility:* yes. *Build:* M.
15. **Hindi / Gujarati Daily Word Game** — Wordle-style daily puzzle, emoji-grid share, no trademarked name. *Why:* daily habit, little regional competition. *Feasibility:* yes, needs curated word lists. *Build:* M.
16. **Excel Power Pack** — Merge many sheets, dedupe, VLOOKUP-style join, split by column to ZIP, SQL playground for CSV (DuckDB-WASM). *Why:* real office pain; "compare/merge Excel" searches. *Feasibility:* yes (SheetJS already used). *Build:* M.
17. **Shop Standee & Link Kit** — Printable UPI "Scan & Pay" standee, review-link QR, QR with logo, vCard QR bundle for shopkeepers. *Why:* small businesses share on WhatsApp. *Feasibility:* yes. *Build:* E–M.
18. **Math Solver (typed)** — Equation keyboard + CAS (nerdamer) for algebra/derivatives/integrals with steps where possible. *Why:* JEE/college daily use. *Feasibility:* yes; photo OCR phase 2. *Build:* M–H.

## Site-growth features (3)
- **PWA + Android Share Target** — installable; share a photo/PDF from gallery straight into a tool. Repeat visits.
- **Seasonal SEO landing pages + Hindi UI** — preset pages ("compress photo to 50 KB", SSC/UPSC) ahead of form/festival seasons; Hindi first, hreflang.
- **Workflow chaining + share cards** — "Send result to…" between tools; branded result cards/watermark toggle on exports so every output advertises the site.

## Needs paid server / cost decision (not in batch)
High-fidelity PDF↔Word/Excel/PowerPoint layout conversion, AI writing/grammar at quality, AI image generation, vocal remover/old-photo restorer at full quality (heavy desktop models), accounts/leaderboards/dynamic QR. Roughly $5–15/mo VPS or per-use API — Samarth decision needed.

## Sources scanned
TinyWow/10015.io/iLovePDF/Sejda/Smallpdf comparisons, Indian form-tool sites (exact-KB/exam presets), transformers.js/ONNX browser-AI benchmarks (Whisper, LaMa, RNNoise, Swin2SR model sizes/licences), MediaPipe demo galleries (laser eyes, eyebrow Tetris, hand games), creator caption/shorts tool trends.
