# ToolsForAll module contract

Static site. Tool metadata lives in `src/registry.json` (slug, name, cat, desc, icon, popular).
Each module file in `src/modules/` registers mount functions:

```js
(function () {
  var R = window.TFA.register;
  R("word-counter", function (root, h) {
    var ta = h.textarea("Type or paste text…", 8);
    var out = h.resultBox();
    root.append(h.field("Your text", ta), out);
    ta.addEventListener("input", function () { h.show(out, h.statsRow([["Words", 3]])); });
  });
})();
```

Rules:
- Vanilla JS, ES2019 max (async/await, optional chaining OK; no modules/imports). Wrap file in IIFE.
- Every slug assigned to you MUST be registered exactly once, and must genuinely work. No placeholders.
- Files are processed in the browser only. Never upload user files anywhere. The only network calls allowed: pinned CDN libraries via `h.loadScript(h.CDN.x)` and, for currency converter only, the frankfurter.app rates API.
- Use helpers from `h` (see `src/core.js`): esc, el, field, input, textarea, select, checkbox, range, btn, actions, row, resultBox, show, note, toast, download, downloadText, copyText, copyBtn, fileDrop, loadScript, CDN, fmtBytes, fmtNum, inr, canvas, loadImage, canvasBlob, baseName, readText, readBuffer, busy, statsRow, table, parseCsv, toCsv.
- `h.btn(label, fn)` catches sync/async errors and toasts them — throw `new Error("clear message")` for bad input.
- Escape ALL user-derived strings inserted via innerHTML with `h.esc()`. Prefer textContent where easy.
- Live-update on input where natural (calculators, counters); explicit button for file processing/downloads.
- Downloads: `h.download(blob, "name.ext")`.
- CDN globals: PDFLib (pdfLib), pdfjsLib (pdfJs; set `pdfjsLib.GlobalWorkerOptions.workerSrc = h.CDN.pdfJsWorker`), exifr, piexif, qrcode (qrcode-generator: `var q=qrcode(0,"M");q.addData(text);q.make();q.createSvgTag({cellSize:6,margin:8,scalable:true})`), JsBarcode, heic2any, XLSX, JSZip, Tesseract, marked.
- Batch-2 CDN: pdfLibEnc (@cantoo/pdf-lib, also global PDFLib, encrypt/password load), ffmpeg (FFmpegWASM.FFmpeg) + ffmpegUtil (FFmpegUtil.toBlobURL/fetchFile; core from @ffmpeg/core@0.12.10 jsdelivr umd), gif (GIF; workerScript via Blob URL from h.CDN.gifWorker text), jsqr (jsQR), zxing (ZXing), mammoth (mammoth.extractRawText). Dictionary tool may fetch dictionaryapi.dev (labelled); no other network calls.
- Keep each tool compact but complete: sensible defaults, sample-friendly, clear result + download/copy where relevant.
- Indian context where relevant (₹, Indian number format via h.inr/h.fmtNum, GST slabs, CGPA x9.5).
- After writing, run `node --check <file>` and fix syntax errors.
- Do not edit files outside your assigned module files.
