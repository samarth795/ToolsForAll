/* ToolsForAll — PDF tools. All processing happens in the browser (pdf-lib + pdf.js). */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function ensureLib(h) { return h.loadScript(h.CDN.pdfLib).then(function () { return window.PDFLib; }); }
  function ensureJs(h) {
    return h.loadScript(h.CDN.pdfJs).then(function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = h.CDN.pdfJsWorker;
      return window.pdfjsLib;
    });
  }
  function isPdf(file) { return /\.pdf$/i.test(file.name) || file.type === "application/pdf"; }

  /* Parse "1-3,5" into 0-based page indices. allowDup keeps order + repeats (rearrange). */
  function parsePages(str, total, allowDup) {
    str = String(str || "").trim();
    if (!str) throw new Error("Enter page numbers, e.g. 1-3, 5");
    var out = [], seen = {};
    str.split(",").forEach(function (part) {
      part = part.trim();
      if (!part) return;
      var m = part.match(/^(\d+)\s*-\s*(\d+)$/), a, b, i, step;
      if (m) { a = +m[1]; b = +m[2]; }
      else if (/^\d+$/.test(part)) { a = b = +part; }
      else throw new Error("Could not understand \"" + part + "\". Use numbers and ranges like 1-3, 5");
      if (a < 1 || a > total || b < 1 || b > total)
        throw new Error("Pages must be between 1 and " + total + " (this PDF has " + total + " pages).");
      step = a <= b ? 1 : -1;
      for (i = a; step > 0 ? i <= b : i >= b; i += step) {
        if (allowDup || !seen[i]) { out.push(i - 1); seen[i] = 1; }
      }
    });
    if (!out.length) throw new Error("No valid pages given.");
    return out;
  }

  async function loadDoc(h, file) {
    var PDFLib = await ensureLib(h);
    var bytes = await h.readBuffer(file);
    try {
      return await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    } catch (e) {
      throw new Error("Could not open \"" + file.name + "\". It may be password-protected or damaged.");
    }
  }
  async function openJs(h, file) {
    var pdfjsLib = await ensureJs(h);
    var bytes = await h.readBuffer(file);
    try {
      return await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
    } catch (e) {
      throw new Error("Could not open \"" + file.name + "\". It may be password-protected or damaged.");
    }
  }
  function pdfBlob(bytes) { return new Blob([bytes], { type: "application/pdf" }); }

  /* Single-PDF picker: appends drop zone + info box, returns state object. */
  function singlePdf(root, h, onReady) {
    var state = { file: null, pages: 0 };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: "Drop a PDF here or click to choose", accept: "application/pdf,.pdf",
      onFiles: async function (files) {
        var f = files[0];
        if (!isPdf(f)) throw new Error("Please choose a PDF file.");
        state.file = f;
        var doc = await loadDoc(h, f);
        state.pages = doc.getPageCount();
        h.show(info, h.statsRow([
          ["File", f.name], ["Pages", state.pages], ["Size", h.fmtBytes(f.size)]
        ]));
        if (onReady) onReady(state);
      }
    });
    root.append(drop, info);
    state.require = function () {
      if (!state.file) throw new Error("Choose a PDF file first.");
      return state.file;
    };
    return state;
  }

  /* Multi-file picker with reorder/remove list. renderItem(file) -> label text. */
  function multiFiles(root, h, opts) {
    var files = [];
    var list = h.el("div");
    function render() {
      list.innerHTML = "";
      files.forEach(function (f, i) {
        var rowEl = h.el("div", "row");
        rowEl.style.alignItems = "center";
        var label = h.el("div", null, "<strong>" + (i + 1) + ".</strong> " + h.esc(f.name) +
          " <span class='hint'>(" + h.fmtBytes(f.size) + ")</span>");
        label.style.flex = "1";
        function mkBtn(txt, fn) {
          var b = h.btn(txt, fn, "ghost"); b.style.padding = "4px 10px"; return b;
        }
        rowEl.append(label,
          mkBtn("↑", function () { if (i > 0) { files.splice(i - 1, 0, files.splice(i, 1)[0]); render(); } }),
          mkBtn("↓", function () { if (i < files.length - 1) { files.splice(i + 1, 0, files.splice(i, 1)[0]); render(); } }),
          mkBtn("✕", function () { files.splice(i, 1); render(); }));
        list.appendChild(rowEl);
      });
      if (opts.onChange) opts.onChange(files);
    }
    var drop = h.fileDrop({
      label: opts.label, accept: opts.accept, multiple: true,
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) {
          if (opts.filter && !opts.filter(f)) throw new Error("\"" + f.name + "\" is not a supported file here.");
          files.push(f);
        });
        render();
      }
    });
    root.append(drop, list);
    return {
      files: function () { return files; },
      require: function (min) {
        if (files.length < (min || 1)) throw new Error("Add at least " + (min || 1) + " file(s) first.");
        return files;
      }
    };
  }

  async function copyPages(h, srcDoc, indices) {
    var PDFLib = await ensureLib(h);
    var out = await PDFLib.PDFDocument.create();
    var copied = await out.copyPages(srcDoc, indices);
    copied.forEach(function (p) { out.addPage(p); });
    return out;
  }
  function doneStats(h, out, name, pages, origSize, newSize) {
    var pairs = [["Saved as", name], ["Pages", pages], ["New size", h.fmtBytes(newSize)]];
    if (origSize) pairs.push(["Original size", h.fmtBytes(origSize)]);
    h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow(pairs));
  }

  /* ---------- Merge PDF ---------- */
  R("merge-pdf", function (root, h) {
    var picker = multiFiles(root, h, {
      label: "Drop PDF files here or click to choose (add as many as you like)",
      accept: "application/pdf,.pdf", filter: isPdf
    });
    var out = h.resultBox();
    root.append(
      h.note("Files are merged in the order shown. Use ↑ ↓ to reorder, ✕ to remove."),
      h.actions(h.btn("Merge PDFs", async function () {
        var files = picker.require(2);
        var PDFLib = await ensureLib(h);
        var merged = await PDFLib.PDFDocument.create();
        var total = 0;
        for (var i = 0; i < files.length; i++) {
          var doc = await loadDoc(h, files[i]);
          var copied = await merged.copyPages(doc, doc.getPageIndices());
          copied.forEach(function (p) { merged.addPage(p); });
          total += doc.getPageCount();
        }
        var bytes = await merged.save({ useObjectStreams: true });
        h.download(pdfBlob(bytes), "merged.pdf");
        doneStats(h, out, "merged.pdf", total, null, bytes.length);
      })), out);
  });

  /* ---------- Split PDF ---------- */
  R("split-pdf", function (root, h) {
    var st = singlePdf(root, h);
    var mode = h.select([
      ["each", "Every page as a separate PDF (ZIP)"],
      ["ranges", "Each range as a separate PDF (ZIP), e.g. 1-3, 4-6"],
      ["one", "One PDF with only the pages I choose"]
    ], "each");
    var ranges = h.input("text", "", "e.g. 1-3, 5");
    var rangesField = h.field("Page ranges", ranges, "Not needed for “every page” mode.");
    function sync() { rangesField.style.display = mode.value === "each" ? "none" : ""; }
    mode.addEventListener("change", sync); sync();
    var out = h.resultBox();
    root.append(h.field("How to split", mode), rangesField,
      h.actions(h.btn("Split PDF", async function () {
        var file = st.require();
        var doc = await loadDoc(h, file);
        var total = doc.getPageCount(), base = h.baseName(file.name);
        if (mode.value === "one") {
          var idx = parsePages(ranges.value, total);
          var one = await copyPages(h, doc, idx);
          var b1 = await one.save({ useObjectStreams: true });
          h.download(pdfBlob(b1), base + "-pages.pdf");
          doneStats(h, out, base + "-pages.pdf", idx.length, file.size, b1.length);
          return;
        }
        await h.loadScript(h.CDN.jszip);
        var zip = new window.JSZip();
        var groups = [], names = [];
        if (mode.value === "each") {
          for (var i = 0; i < total; i++) { groups.push([i]); names.push(base + "-page-" + (i + 1) + ".pdf"); }
        } else {
          var parts = ranges.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
          if (!parts.length) throw new Error("Enter ranges like 1-3, 4-6");
          parts.forEach(function (part, j) {
            groups.push(parsePages(part, total));
            names.push(base + "-part-" + (j + 1) + ".pdf");
          });
        }
        for (var g = 0; g < groups.length; g++) {
          var partDoc = await copyPages(h, doc, groups[g]);
          zip.file(names[g], await partDoc.save({ useObjectStreams: true }));
        }
        var blob = await zip.generateAsync({ type: "blob" });
        h.download(blob, base + "-split.zip");
        h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
          ["Files created", groups.length], ["ZIP size", h.fmtBytes(blob.size)]
        ]));
      })), out);
  });

  /* ---------- Compress PDF ---------- */
  R("compress-pdf", function (root, h) {
    var st = singlePdf(root, h);
    var mode = h.select([
      ["raster", "Strong compression — pages become JPEG images (best for scanned PDFs)"],
      ["lossless", "Light compression — re-save only, text stays selectable"]
    ], "raster");
    var quality = h.range(30, 95, 70);
    var qLabel = h.el("span", "hint", "70%");
    quality.addEventListener("input", function () { qLabel.textContent = quality.value + "%"; });
    var dpi = h.select([["72", "72 DPI — smallest, screen only"], ["100", "100 DPI — good balance"],
      ["150", "150 DPI — sharper, larger"], ["200", "200 DPI — print quality"]], "100");
    var rasterOpts = h.el("div");
    rasterOpts.append(h.field("Image quality", h.row(quality, qLabel)), h.field("Resolution", dpi));
    function sync() { rasterOpts.style.display = mode.value === "raster" ? "" : "none"; }
    mode.addEventListener("change", sync); sync();
    var out = h.resultBox();
    root.append(
      h.note("Honest note: browsers cannot do the deep optimisation of desktop tools. " +
        "Strong mode re-renders each page as a JPEG — great for scans/photos, but text will no longer be selectable or searchable."),
      h.field("Compression mode", mode), rasterOpts,
      h.actions(h.btn("Compress PDF", async function () {
        var file = st.require();
        var bytes;
        if (mode.value === "lossless") {
          var doc = await loadDoc(h, file);
          bytes = await doc.save({ useObjectStreams: true });
        } else {
          var PDFLib = await ensureLib(h);
          var pdf = await openJs(h, file);
          var outDoc = await PDFLib.PDFDocument.create();
          var scale = (+dpi.value) / 72, q = (+quality.value) / 100;
          for (var i = 1; i <= pdf.numPages; i++) {
            var page = await pdf.getPage(i);
            var vp1 = page.getViewport({ scale: 1 });
            var vp = page.getViewport({ scale: scale });
            var c = h.canvas(vp.width, vp.height);
            var ctx = c.getContext("2d");
            ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
            await page.render({ canvasContext: ctx, viewport: vp }).promise;
            var jpg = await h.canvasBlob(c, "image/jpeg", q);
            var img = await outDoc.embedJpg(await jpg.arrayBuffer());
            var p = outDoc.addPage([vp1.width, vp1.height]);
            p.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
          }
          bytes = await outDoc.save({ useObjectStreams: true });
        }
        var name = h.baseName(file.name) + "-compressed.pdf";
        var saved = file.size - bytes.length;
        var pct = file.size ? Math.round((saved / file.size) * 100) : 0;
        var pairs = [["Original", h.fmtBytes(file.size)], ["Compressed", h.fmtBytes(bytes.length)],
          ["Saved", saved > 0 ? h.fmtBytes(saved) + " (" + pct + "%)" : "nothing — result is bigger"]];
        if (saved > 0) {
          h.download(pdfBlob(bytes), name);
          h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow(pairs));
        } else {
          h.show(out, "<h3>⚠️ This PDF is already well compressed</h3>" + h.statsRow(pairs) +
            "<p class='note'>Try Strong mode with lower quality/resolution, or download this result anyway:</p>");
          out.appendChild(h.actions(h.btn("Download anyway", function () {
            h.download(pdfBlob(bytes), name);
          }, "ghost")));
        }
      })), out);
  });

  /* ---------- JPG / PNG to PDF ---------- */
  R("jpg-to-pdf", function (root, h) {
    var picker = multiFiles(root, h, {
      label: "Drop JPG / PNG images here or click to choose",
      accept: "image/jpeg,image/png,image/webp,image/gif,image/bmp",
      filter: function (f) { return /^image\//.test(f.type); }
    });
    var pageSize = h.select([["a4", "A4"], ["letter", "Letter"], ["fit", "Fit each image (no margins)"]], "a4");
    var orient = h.select([["auto", "Auto (match image)"], ["portrait", "Portrait"], ["landscape", "Landscape"]], "auto");
    var margin = h.input("number", 10); margin.min = 0; margin.max = 60;
    var out = h.resultBox();
    root.append(h.row(h.field("Page size", pageSize), h.field("Orientation", orient),
        h.field("Margin (mm)", margin)),
      h.note("One image per page, in the order shown. Use ↑ ↓ to reorder."),
      h.actions(h.btn("Create PDF", async function () {
        var files = picker.require(1);
        var PDFLib = await ensureLib(h);
        var doc = await PDFLib.PDFDocument.create();
        var mm = 72 / 25.4, m = Math.max(0, +margin.value || 0) * mm;
        for (var i = 0; i < files.length; i++) {
          var f = files[i], img;
          if (f.type === "image/png") img = await doc.embedPng(await h.readBuffer(f));
          else if (f.type === "image/jpeg") img = await doc.embedJpg(await h.readBuffer(f));
          else { /* webp/gif/bmp -> convert via canvas */
            var loaded = await h.loadImage(f);
            var c = h.canvas(loaded.w, loaded.h);
            var cx = c.getContext("2d");
            cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
            cx.drawImage(loaded.img, 0, 0);
            img = await doc.embedJpg(await (await h.canvasBlob(c, "image/jpeg", 0.92)).arrayBuffer());
          }
          var pw, ph;
          if (pageSize.value === "fit") { pw = img.width * 0.75; ph = img.height * 0.75; m = 0; }
          else {
            var dims = pageSize.value === "letter" ? [612, 792] : [595.28, 841.89];
            var landscape = orient.value === "landscape" ||
              (orient.value === "auto" && img.width > img.height);
            pw = landscape ? dims[1] : dims[0];
            ph = landscape ? dims[0] : dims[1];
          }
          var availW = Math.max(10, pw - 2 * m), availH = Math.max(10, ph - 2 * m);
          var s = Math.min(availW / img.width, availH / img.height);
          var w = img.width * s, hh = img.height * s;
          var page = doc.addPage([pw, ph]);
          page.drawImage(img, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh });
        }
        var bytes = await doc.save({ useObjectStreams: true });
        h.download(pdfBlob(bytes), "images.pdf");
        doneStats(h, out, "images.pdf", files.length, null, bytes.length);
      })), out);
  });

  /* ---------- PDF to JPG ---------- */
  R("pdf-to-jpg", function (root, h) {
    var st = singlePdf(root, h);
    var dpi = h.select([["72", "72 DPI — small"], ["150", "150 DPI — recommended"],
      ["200", "200 DPI — sharp"], ["300", "300 DPI — print, large files"]], "150");
    var fmt = h.select([["image/jpeg", "JPG"], ["image/png", "PNG"]], "image/jpeg");
    var quality = h.range(50, 100, 90);
    var qLabel = h.el("span", "hint", "90%");
    quality.addEventListener("input", function () { qLabel.textContent = quality.value + "%"; });
    var pagesIn = h.input("text", "", "Blank = all pages, or e.g. 1-3, 5");
    var out = h.resultBox();
    root.append(h.row(h.field("Resolution", dpi), h.field("Format", fmt)),
      h.field("JPG quality", h.row(quality, qLabel)),
      h.field("Pages", pagesIn),
      h.actions(h.btn("Convert to images", async function () {
        var file = st.require();
        var pdf = await openJs(h, file);
        var idx = pagesIn.value.trim() ? parsePages(pagesIn.value, pdf.numPages)
          : pdf.numPages ? Array.from({ length: pdf.numPages }, function (_, i) { return i; }) : [];
        var ext = fmt.value === "image/png" ? "png" : "jpg";
        var base = h.baseName(file.name), blobs = [];
        for (var k = 0; k < idx.length; k++) {
          var page = await pdf.getPage(idx[k] + 1);
          var vp = page.getViewport({ scale: (+dpi.value) / 72 });
          var c = h.canvas(vp.width, vp.height);
          var ctx = c.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          blobs.push({ name: base + "-page-" + (idx[k] + 1) + "." + ext,
            blob: await h.canvasBlob(c, fmt.value, (+quality.value) / 100) });
        }
        if (blobs.length === 1) {
          h.download(blobs[0].blob, blobs[0].name);
        } else {
          await h.loadScript(h.CDN.jszip);
          var zip = new window.JSZip();
          blobs.forEach(function (b) { zip.file(b.name, b.blob); });
          h.download(await zip.generateAsync({ type: "blob" }), base + "-images.zip");
        }
        var totalSize = blobs.reduce(function (a, b) { return a + b.blob.size; }, 0);
        h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
          ["Images", blobs.length], ["Total size", h.fmtBytes(totalSize)],
          ["Delivered as", blobs.length === 1 ? ext.toUpperCase() : "ZIP"]
        ]));
        var prev = h.el("img", "preview");
        prev.src = URL.createObjectURL(blobs[0].blob);
        prev.alt = "First converted page";
        out.appendChild(prev);
      })), out);
  });

  /* ---------- PDF to Text / Markdown (shared) ---------- */
  function extractLines(page) {
    return page.getTextContent().then(function (tc) {
      var lines = [], cur = null;
      tc.items.forEach(function (item) {
        if (!("str" in item)) return;
        var y = Math.round(item.transform[5]);
        var size = Math.hypot(item.transform[0], item.transform[1]) || item.height || 0;
        if (!cur || Math.abs(cur.y - y) > 2) {
          cur = { y: y, size: size, text: item.str };
          lines.push(cur);
        } else {
          if (cur.text && !/\s$/.test(cur.text) && !/^\s/.test(item.str)) cur.text += " ";
          cur.text += item.str;
          cur.size = Math.max(cur.size, size);
        }
        if (item.hasEOL) cur = null;
      });
      return lines.map(function (l) { return { text: l.text.replace(/\s+/g, " ").trim(), size: l.size }; })
        .filter(function (l) { return l.text; });
    });
  }
  function textTool(markdown) {
    return function (root, h) {
      var st = singlePdf(root, h);
      var result = h.textarea(markdown ? "Extracted Markdown will appear here…" : "Extracted text will appear here…", 14);
      var out = h.resultBox();
      root.append(
        h.note("Works on PDFs that contain real text. Scanned/image-only PDFs have no text layer — use Image to Text (OCR) on page images for those."),
        h.actions(h.btn(markdown ? "Extract Markdown" : "Extract text", async function () {
          var file = st.require();
          var pdf = await openJs(h, file);
          var allLines = [], pageTexts = [];
          for (var i = 1; i <= pdf.numPages; i++) {
            var lines = await extractLines(await pdf.getPage(i));
            allLines = allLines.concat(lines);
            pageTexts.push(lines);
          }
          if (!allLines.length)
            throw new Error("No text found in this PDF. It is probably a scanned image — convert pages to JPG and use the OCR tool.");
          var text;
          if (!markdown) {
            text = pageTexts.map(function (ls) {
              return ls.map(function (l) { return l.text; }).join("\n");
            }).join("\n\n");
          } else {
            var sizes = allLines.map(function (l) { return l.size; }).sort(function (a, b) { return a - b; });
            var median = sizes[Math.floor(sizes.length / 2)] || 12;
            text = pageTexts.map(function (ls) {
              return ls.map(function (l) {
                var t = l.text;
                if (/^[•·▪-]\s+/.test(t)) return "- " + t.replace(/^[•·▪-]\s+/, "");
                if (t.length <= 90 && !/[.!?:;,]$/.test(t) && l.size >= median * 1.6) return "# " + t;
                if (t.length <= 90 && !/[.!?:;,]$/.test(t) && l.size >= median * 1.25) return "## " + t;
                return t;
              }).join("\n\n");
            }).join("\n\n---\n\n");
          }
          result.value = text;
          var words = text.split(/\s+/).filter(Boolean).length;
          h.show(out, h.statsRow([["Pages", pdf.numPages], ["Words", h.fmtNum(words)],
            ["Characters", h.fmtNum(text.length)]]));
        })),
        h.field(markdown ? "Markdown" : "Text", result),
        h.actions(
          h.copyBtn(function () {
            if (!result.value) throw new Error("Extract the text first.");
            return result.value;
          }, "Copy"),
          h.btn("Download ." + (markdown ? "md" : "txt"), function () {
            if (!result.value) throw new Error("Extract the text first.");
            h.downloadText(result.value,
              h.baseName(st.require().name) + (markdown ? ".md" : ".txt"),
              markdown ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8");
          }, "ghost")),
        out);
    };
  }
  R("pdf-to-text", textTool(false));
  R("pdf-to-markdown", textTool(true));

  /* ---------- Rotate / Delete / Extract / Rearrange (shared page-op engine) ---------- */
  function pageOpTool(cfg) {
    return function (root, h) {
      var st = singlePdf(root, h, function (s) {
        if (cfg.onReady) cfg.onReady(s);
      });
      var controls = cfg.controls ? cfg.controls(h) : null;
      var out = h.resultBox();
      if (controls) root.appendChild(controls.wrap);
      root.append(h.actions(h.btn(cfg.button, async function () {
        var file = st.require();
        var PDFLib = await ensureLib(h);
        var doc = await loadDoc(h, file);
        var total = doc.getPageCount();
        var resultDoc = await cfg.run(h, PDFLib, doc, total, controls);
        var bytes = await resultDoc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + cfg.suffix;
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, resultDoc.getPageCount(), file.size, bytes.length);
      })), out);
      if (cfg.note) root.appendChild(h.note(cfg.note));
    };
  }
  function pagesField(h, label, placeholder) {
    var inp = h.input("text", "", placeholder);
    return { input: inp, wrap: h.field(label, inp, "Use ranges like 1-3, 5, 8-10") };
  }

  R("rotate-pdf", pageOpTool({
    button: "Rotate & download", suffix: "-rotated.pdf",
    controls: function (h) {
      var angle = h.select([["90", "90° clockwise"], ["180", "180°"], ["270", "270° clockwise (90° anti-clockwise)"]], "90");
      var pages = h.input("text", "", "Blank = all pages, or e.g. 1, 3-5");
      var wrap = h.el("div");
      wrap.append(h.field("Rotate by", angle), h.field("Pages", pages));
      return { wrap: wrap, angle: angle, pages: pages };
    },
    run: async function (h, PDFLib, doc, total, c) {
      var idx = c.pages.value.trim() ? parsePages(c.pages.value, total)
        : doc.getPageIndices();
      idx.forEach(function (i) {
        var p = doc.getPage(i);
        p.setRotation(PDFLib.degrees((p.getRotation().angle + (+c.angle.value)) % 360));
      });
      return doc;
    }
  }));

  R("delete-pdf-pages", pageOpTool({
    button: "Delete pages & download", suffix: "-trimmed.pdf",
    controls: function (h) { return pagesField(h, "Pages to DELETE", "e.g. 2, 5-7"); },
    run: async function (h, PDFLib, doc, total, c) {
      var del = parsePages(c.input.value, total);
      var keep = doc.getPageIndices().filter(function (i) { return del.indexOf(i) === -1; });
      if (!keep.length) throw new Error("That would delete every page. Keep at least one page.");
      return copyPages(h, doc, keep);
    }
  }));

  R("extract-pdf-pages", pageOpTool({
    button: "Extract pages & download", suffix: "-extracted.pdf",
    controls: function (h) { return pagesField(h, "Pages to KEEP", "e.g. 1-3, 5"); },
    run: async function (h, PDFLib, doc, total, c) {
      return copyPages(h, doc, parsePages(c.input.value, total));
    }
  }));

  (function () {
    var orderInput = null, knownPages = 0;
    R("rearrange-pdf", pageOpTool({
      button: "Rearrange & download", suffix: "-rearranged.pdf",
      note: "Tip: you may repeat a page to duplicate it, or leave pages out to drop them. Ranges can run backwards, e.g. 5-1 reverses pages 5 to 1.",
      controls: function (h) {
        var f = pagesField(h, "New page order", "e.g. 3, 1, 2, 4-6");
        orderInput = f.input;
        var rev = h.btn("Fill: reverse all pages", function () {
          if (!knownPages) throw new Error("Choose a PDF first.");
          orderInput.value = knownPages + "-1";
        }, "ghost");
        f.wrap.appendChild(h.actions(rev));
        return f;
      },
      onReady: function (s) {
        knownPages = s.pages;
        if (orderInput) orderInput.placeholder = "This PDF has " + s.pages + " pages — e.g. " +
          (s.pages > 2 ? "3, 1, 2" : "2, 1");
      },
      run: async function (h, PDFLib, doc, total, c) {
        return copyPages(h, doc, parsePages(c.input.value, total, true));
      }
    }));
  })();

  /* ---------- Add Page Numbers ---------- */
  R("add-page-numbers", function (root, h) {
    var st = singlePdf(root, h);
    var pos = h.select([
      ["bottom-center", "Bottom centre"], ["bottom-right", "Bottom right"], ["bottom-left", "Bottom left"],
      ["top-center", "Top centre"], ["top-right", "Top right"], ["top-left", "Top left"]
    ], "bottom-center");
    var format = h.select([["n", "1, 2, 3…"], ["page-n", "Page 1, Page 2…"], ["n-of", "1 / 10, 2 / 10…"]], "n");
    var start = h.input("number", 1); start.min = 0;
    var size = h.input("number", 11); size.min = 6; size.max = 36;
    var skipFirst = h.checkbox("Skip the first page (cover page)", false);
    var out = h.resultBox();
    root.append(h.row(h.field("Position", pos), h.field("Format", format)),
      h.row(h.field("Start numbering at", start), h.field("Font size (pt)", size)),
      skipFirst.wrap,
      h.actions(h.btn("Add numbers & download", async function () {
        var file = st.require();
        var PDFLib = await ensureLib(h);
        var doc = await loadDoc(h, file);
        var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        var total = doc.getPageCount(), startAt = Math.max(0, +start.value || 0);
        var fs = Math.min(36, Math.max(6, +size.value || 11));
        doc.getPages().forEach(function (page, i) {
          if (i === 0 && skipFirst.input.checked) return;
          var n = startAt + i;
          var label = format.value === "page-n" ? "Page " + n
            : format.value === "n-of" ? n + " / " + (startAt + total - 1) : String(n);
          var w = page.getWidth(), hh = page.getHeight();
          var tw = font.widthOfTextAtSize(label, fs), margin = 32;
          var x = pos.value.indexOf("left") > -1 ? margin
            : pos.value.indexOf("right") > -1 ? w - margin - tw : (w - tw) / 2;
          var y = pos.value.indexOf("top") === 0 ? hh - margin - fs : margin;
          page.drawText(label, { x: x, y: y, size: fs, font: font,
            color: PDFLib.rgb(0.25, 0.25, 0.25) });
        });
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-numbered.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, total, file.size, bytes.length);
      })), out);
  });

  /* ---------- Add Watermark ---------- */
  R("add-watermark-pdf", function (root, h) {
    var st = singlePdf(root, h);
    var text = h.input("text", "CONFIDENTIAL", "Watermark text");
    var size = h.input("number", 54); size.min = 10; size.max = 160;
    var opacity = h.range(5, 80, 22);
    var oLabel = h.el("span", "hint", "22%");
    opacity.addEventListener("input", function () { oLabel.textContent = opacity.value + "%"; });
    var angle = h.select([["45", "Diagonal 45°"], ["0", "Horizontal"], ["-45", "Diagonal -45°"]], "45");
    var color = h.select([["gray", "Grey"], ["red", "Red"], ["blue", "Blue"], ["black", "Black"]], "gray");
    var tile = h.checkbox("Repeat in a 3 × 3 grid across each page", false);
    var out = h.resultBox();
    root.append(h.field("Watermark text", text),
      h.row(h.field("Font size (pt)", size), h.field("Angle", angle), h.field("Colour", color)),
      h.field("Opacity", h.row(opacity, oLabel)), tile.wrap,
      h.actions(h.btn("Add watermark & download", async function () {
        var file = st.require();
        var label = text.value.trim();
        if (!label) throw new Error("Enter watermark text.");
        var PDFLib = await ensureLib(h);
        var doc = await loadDoc(h, file);
        var font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
        var colors = { gray: [0.55, 0.55, 0.55], red: [0.85, 0.15, 0.15],
          blue: [0.15, 0.3, 0.85], black: [0, 0, 0] };
        var rgb = colors[color.value];
        var fs = Math.min(160, Math.max(10, +size.value || 54));
        var rad = (+angle.value) * Math.PI / 180;
        doc.getPages().forEach(function (page) {
          var w = page.getWidth(), hh = page.getHeight();
          var tw = font.widthOfTextAtSize(label, fs);
          var spots = tile.input.checked
            ? [0.22, 0.5, 0.78].reduce(function (acc, fx) {
                return acc.concat([0.22, 0.5, 0.78].map(function (fy) { return [w * fx, hh * fy]; }));
              }, [])
            : [[w / 2, hh / 2]];
          spots.forEach(function (spot) {
            /* Position so the rotated text is centred on the spot. */
            var ox = (tw / 2) * Math.cos(rad) - (fs / 3) * Math.sin(rad);
            var oy = (tw / 2) * Math.sin(rad) + (fs / 3) * Math.cos(rad);
            page.drawText(label, {
              x: spot[0] - ox, y: spot[1] - oy, size: fs, font: font,
              color: PDFLib.rgb(rgb[0], rgb[1], rgb[2]),
              opacity: (+opacity.value) / 100, rotate: PDFLib.degrees(+angle.value)
            });
          });
        });
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-watermarked.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, doc.getPageCount(), file.size, bytes.length);
      })), out);
  });

  /* ---------- Extract Images from PDF ---------- */
  function imageObjectToCanvas(h, img) {
    var w = img.width, hh = img.height, data = img.data;
    if (!w || !hh || !data) return null;
    var c = h.canvas(w, hh), ctx = c.getContext("2d");
    var out = ctx.createImageData(w, hh), d = out.data, i, p;
    if (data.length >= w * hh * 4) {           /* RGBA */
      d.set(data.subarray ? data.subarray(0, w * hh * 4) : data.slice(0, w * hh * 4));
    } else if (data.length >= w * hh * 3) {    /* RGB */
      for (i = 0, p = 0; i < w * hh; i++, p += 3) {
        d[i * 4] = data[p]; d[i * 4 + 1] = data[p + 1]; d[i * 4 + 2] = data[p + 2]; d[i * 4 + 3] = 255;
      }
    } else if (data.length >= w * hh) {        /* grayscale 8-bit */
      for (i = 0; i < w * hh; i++) {
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = data[i]; d[i * 4 + 3] = 255;
      }
    } else {                                   /* 1-bit packed */
      var rowBytes = Math.ceil(w / 8);
      for (var y = 0; y < hh; y++) for (var x = 0; x < w; x++) {
        var byte = data[y * rowBytes + (x >> 3)] || 0;
        var bit = (byte >> (7 - (x & 7))) & 1;
        i = y * w + x;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = bit ? 0 : 255; d[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    return c;
  }
  R("extract-images-pdf", function (root, h) {
    var st = singlePdf(root, h);
    var out = h.resultBox();
    root.append(
      h.note("Pulls out the actual embedded photos/graphics (not page screenshots). Vector drawings and text are not images, so some PDFs contain none."),
      h.actions(h.btn("Extract images", async function () {
        var file = st.require();
        var pdfjsLib = await ensureJs(h);
        var pdf = await openJs(h, file);
        var OPS = pdfjsLib.OPS, found = [], seen = {};
        for (var pn = 1; pn <= pdf.numPages; pn++) {
          var page = await pdf.getPage(pn);
          var ops = await page.getOperatorList();
          for (var i = 0; i < ops.fnArray.length; i++) {
            var fn = ops.fnArray[i], args = ops.argsArray[i];
            if (fn === OPS.paintInlineImageXObject || fn === OPS.paintInlineImageXObjectGroup) {
              var inline = fn === OPS.paintInlineImageXObject ? [args[0]] : (args[0] || []);
              for (var j = 0; j < inline.length; j++) {
                var ic = imageObjectToCanvas(h, inline[j]);
                if (ic) found.push({ canvas: ic, page: pn });
              }
            } else if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject) {
              var id = args[0];
              if (seen[id]) continue;
              seen[id] = 1;
              var imgObj = await new Promise(function (resolve) {
                var timer = setTimeout(function () { resolve(null); }, 5000);
                try {
                  var store = String(id).indexOf("g_") === 0 ? page.commonObjs : page.objs;
                  store.get(id, function (obj) { clearTimeout(timer); resolve(obj); });
                } catch (e) { clearTimeout(timer); resolve(null); }
              });
              if (imgObj) {
                var c2 = imageObjectToCanvas(h, imgObj);
                if (c2 && c2.width > 1 && c2.height > 1) found.push({ canvas: c2, page: pn });
              }
            }
          }
        }
        if (!found.length) {
          h.show(out, "<h3>No embedded images found</h3><p class='note'>This PDF's pages are likely " +
            "text/vector only, or its images are stored as masks we cannot rebuild. " +
            "Use PDF to JPG to save whole pages as images instead.</p>");
          return;
        }
        var blobs = [];
        for (var k = 0; k < found.length; k++) {
          blobs.push({ name: "image-" + (k + 1) + "-page-" + found[k].page + ".png",
            blob: await h.canvasBlob(found[k].canvas, "image/png"),
            w: found[k].canvas.width, hh: found[k].canvas.height });
        }
        h.show(out, "<h3>Found " + blobs.length + " image(s)</h3>");
        var grid = h.el("div", "swatch-grid");
        blobs.forEach(function (b) {
          var card = h.el("div", "swatch");
          var im = h.el("img", "preview");
          im.src = URL.createObjectURL(b.blob);
          im.alt = b.name;
          im.style.width = "100%";
          var cap = h.el("div", "t", h.esc(b.w + "×" + b.hh + " · " + h.fmtBytes(b.blob.size)));
          var dl = h.btn("Download", function () { h.download(b.blob, b.name); }, "ghost");
          dl.style.margin = "0 8px 8px";
          card.append(im, cap, dl);
          grid.appendChild(card);
        });
        out.appendChild(grid);
        if (blobs.length > 1) {
          out.appendChild(h.actions(h.btn("Download all as ZIP", async function () {
            await h.loadScript(h.CDN.jszip);
            var zip = new window.JSZip();
            blobs.forEach(function (b) { zip.file(b.name, b.blob); });
            h.download(await zip.generateAsync({ type: "blob" }),
              h.baseName(file.name) + "-images.zip");
          })));
        }
      })), out);
  });

  /* ---------- Text to PDF ---------- */
  function winAnsiSafe(s) {
    return String(s)
      .replace(/₹/g, "Rs. ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-").replace(/…/g, "...").replace(/•/g, "-")
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
  }
  R("text-to-pdf", function (root, h) {
    var title = h.input("text", "", "Optional title");
    var ta = h.textarea("Type or paste your text here…\n\nBlank lines start new paragraphs.", 12);
    var fontSel = h.select([["Helvetica", "Sans-serif (Helvetica)"], ["TimesRoman", "Serif (Times)"],
      ["Courier", "Monospace (Courier)"]], "Helvetica");
    var size = h.input("number", 12); size.min = 8; size.max = 24;
    var pageSize = h.select([["a4", "A4"], ["letter", "Letter"]], "a4");
    var numbers = h.checkbox("Add page numbers", true);
    var out = h.resultBox();
    root.append(h.field("Title", title), h.field("Your text", ta),
      h.row(h.field("Font", fontSel), h.field("Font size (pt)", size), h.field("Page size", pageSize)),
      numbers.wrap,
      h.note("Standard PDF fonts support Latin text. Characters like ₹ are converted (₹ → Rs.) so nothing breaks."),
      h.actions(h.btn("Create PDF", async function () {
        var raw = ta.value;
        if (!raw.trim() && !title.value.trim()) throw new Error("Type some text first.");
        var PDFLib = await ensureLib(h);
        var doc = await PDFLib.PDFDocument.create();
        var font = await doc.embedFont(PDFLib.StandardFonts[fontSel.value]);
        var bold = await doc.embedFont(PDFLib.StandardFonts[fontSel.value + "Bold"] ||
          PDFLib.StandardFonts.HelveticaBold);
        var dims = pageSize.value === "letter" ? [612, 792] : [595.28, 841.89];
        var margin = 56, fs = Math.min(24, Math.max(8, +size.value || 12));
        var lineH = fs * 1.45, maxW = dims[0] - margin * 2;
        function wrap(text, f, s) {
          var lines = [];
          text.split("\n").forEach(function (para) {
            if (!para.trim()) { lines.push(""); return; }
            var words = para.split(/\s+/), cur = "";
            words.forEach(function (word) {
              var trial = cur ? cur + " " + word : word;
              if (f.widthOfTextAtSize(trial, s) > maxW && cur) { lines.push(cur); cur = word; }
              else cur = trial;
              while (f.widthOfTextAtSize(cur, s) > maxW && cur.length > 1) {
                var cut = cur.length - 1;
                while (cut > 1 && f.widthOfTextAtSize(cur.slice(0, cut), s) > maxW) cut--;
                lines.push(cur.slice(0, cut)); cur = cur.slice(cut);
              }
            });
            if (cur) lines.push(cur);
          });
          return lines;
        }
        var page = doc.addPage(dims), y = dims[1] - margin;
        function newPage() { page = doc.addPage(dims); y = dims[1] - margin; }
        if (title.value.trim()) {
          wrap(winAnsiSafe(title.value.trim()), bold, fs + 7).forEach(function (line) {
            if (y < margin + lineH) newPage();
            page.drawText(line, { x: margin, y: y, size: fs + 7, font: bold });
            y -= (fs + 7) * 1.35;
          });
          y -= fs * 0.8;
        }
        wrap(winAnsiSafe(raw), font, fs).forEach(function (line) {
          if (y < margin) newPage();
          if (line) page.drawText(line, { x: margin, y: y, size: fs, font: font });
          y -= lineH;
        });
        if (numbers.input.checked) {
          var pages = doc.getPages();
          pages.forEach(function (p, i) {
            var label = (i + 1) + " / " + pages.length;
            p.drawText(label, { x: (dims[0] - font.widthOfTextAtSize(label, 10)) / 2,
              y: 30, size: 10, font: font, color: PDFLib.rgb(0.4, 0.4, 0.4) });
          });
        }
        var bytes = await doc.save({ useObjectStreams: true });
        var name = (h.baseName(title.value.trim()) || "document").replace(/[^\w\- ]+/g, "").trim() || "document";
        h.download(pdfBlob(bytes), name + ".pdf");
        doneStats(h, out, name + ".pdf", doc.getPageCount(), null, bytes.length);
      })), out);
  });

  /* ---------- Crop PDF ---------- */
  R("crop-pdf", function (root, h) {
    var st = singlePdf(root, h);
    function pctInput(v) { var i = h.input("number", v); i.min = 0; i.max = 45; i.step = 0.5; return i; }
    var left = pctInput(5), right = pctInput(5), top = pctInput(5), bottom = pctInput(5);
    var pagesIn = h.input("text", "", "Blank = all pages, or e.g. 1-3");
    var out = h.resultBox();
    root.append(
      h.note("Trims a percentage off each edge of every selected page (sets the crop box). Nothing is re-rendered, so quality is unchanged."),
      h.row(h.field("Trim left %", left), h.field("Trim right %", right)),
      h.row(h.field("Trim top %", top), h.field("Trim bottom %", bottom)),
      h.field("Pages", pagesIn),
      h.actions(h.btn("Crop & download", async function () {
        var file = st.require();
        var L = +left.value || 0, Rr = +right.value || 0, T = +top.value || 0, B = +bottom.value || 0;
        if ([L, Rr, T, B].some(function (v) { return v < 0 || v > 45; }))
          throw new Error("Each trim must be between 0% and 45%.");
        if (L + Rr >= 95 || T + B >= 95) throw new Error("That would crop away almost the whole page.");
        if (!L && !Rr && !T && !B) throw new Error("Enter at least one trim percentage above 0.");
        var doc = await loadDoc(h, file);
        var idx = pagesIn.value.trim() ? parsePages(pagesIn.value, doc.getPageCount())
          : doc.getPageIndices();
        idx.forEach(function (i) {
          var page = doc.getPage(i);
          var box = page.getCropBox();
          var nx = box.x + box.width * L / 100;
          var ny = box.y + box.height * B / 100;
          var nw = box.width * (1 - (L + Rr) / 100);
          var nh = box.height * (1 - (T + B) / 100);
          page.setCropBox(nx, ny, nw, nh);
          page.setMediaBox(nx, ny, nw, nh);
        });
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-cropped.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, doc.getPageCount(), file.size, bytes.length);
      })), out);
  });

  /* ---------- Sign PDF ---------- */
  R("sign-pdf", function (root, h) {
    var st = singlePdf(root, h);
    var sigState = { file: null };
    var canvas = h.canvas(560, 200);
    canvas.className = "draw";
    canvas.style.width = "100%";
    var ctx = canvas.getContext("2d");
    ctx.lineWidth = 2.6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#1a2a6c";
    var drawing = false, hasInk = false, last = null;
    function posOf(e) {
      var r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * canvas.width / r.width,
               y: (e.clientY - r.top) * canvas.height / r.height };
    }
    canvas.addEventListener("pointerdown", function (e) {
      drawing = true; last = posOf(e); canvas.setPointerCapture(e.pointerId);
      ctx.beginPath(); ctx.moveTo(last.x, last.y);
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drawing) return;
      var p = posOf(e);
      ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p; hasInk = true;
    });
    ["pointerup", "pointercancel"].forEach(function (ev) {
      canvas.addEventListener(ev, function () { drawing = false; });
    });
    var penColor = h.select([["#1a2a6c", "Blue ink"], ["#111111", "Black ink"]], "#1a2a6c");
    penColor.addEventListener("change", function () { ctx.strokeStyle = penColor.value; });
    var clearBtn = h.btn("Clear signature", function () {
      ctx.clearRect(0, 0, canvas.width, canvas.height); hasInk = false;
    }, "ghost");
    var sigDrop = h.fileDrop({
      label: "…or upload a signature image (PNG with transparency works best)",
      accept: "image/png,image/jpeg",
      onFiles: function (files) {
        sigState.file = files[0];
        h.toast("Signature image ready: " + files[0].name);
      }
    });
    var pageNo = h.input("number", 1); pageNo.min = 1;
    var lastPage = h.checkbox("Put it on the last page instead", true);
    var position = h.select([
      ["bottom-right", "Bottom right"], ["bottom-left", "Bottom left"], ["bottom-center", "Bottom centre"],
      ["top-right", "Top right"], ["top-left", "Top left"], ["center", "Centre of page"]
    ], "bottom-right");
    var widthPct = h.range(10, 60, 28);
    var wLabel = h.el("span", "hint", "28% of page width");
    widthPct.addEventListener("input", function () { wLabel.textContent = widthPct.value + "% of page width"; });
    var out = h.resultBox();
    root.append(
      h.field("Draw your signature", canvas),
      h.row(h.field("Pen", penColor), h.actions(clearBtn)),
      sigDrop,
      h.row(h.field("Page number", pageNo), h.field("Position", position)),
      lastPage.wrap,
      h.field("Signature width", h.row(widthPct, wLabel)),
      h.note("This stamps a picture of your signature onto the PDF. It is not a cryptographic digital signature."),
      h.actions(h.btn("Sign & download", async function () {
        var file = st.require();
        if (!sigState.file && !hasInk)
          throw new Error("Draw your signature in the box (or upload a signature image) first.");
        var PDFLib = await ensureLib(h);
        var doc = await loadDoc(h, file);
        var total = doc.getPageCount();
        var target = lastPage.input.checked ? total : Math.round(+pageNo.value || 1);
        if (target < 1 || target > total)
          throw new Error("Page must be between 1 and " + total + ".");
        var img;
        if (sigState.file) {
          img = sigState.file.type === "image/png"
            ? await doc.embedPng(await h.readBuffer(sigState.file))
            : await doc.embedJpg(await h.readBuffer(sigState.file));
        } else {
          /* Trim empty space around the drawn signature before stamping. */
          var data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          var minX = canvas.width, minY = canvas.height, maxX = 0, maxY = 0;
          for (var y = 0; y < canvas.height; y++) for (var x = 0; x < canvas.width; x++) {
            if (data[(y * canvas.width + x) * 4 + 3] > 10) {
              if (x < minX) minX = x; if (x > maxX) maxX = x;
              if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
          }
          var pad = 8;
          minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
          maxX = Math.min(canvas.width, maxX + pad); maxY = Math.min(canvas.height, maxY + pad);
          var trimmed = h.canvas(maxX - minX, maxY - minY);
          trimmed.getContext("2d").drawImage(canvas, minX, minY, maxX - minX, maxY - minY,
            0, 0, maxX - minX, maxY - minY);
          img = await doc.embedPng(await (await h.canvasBlob(trimmed, "image/png")).arrayBuffer());
        }
        var page = doc.getPage(target - 1);
        var pw = page.getWidth(), ph = page.getHeight(), margin = 40;
        var w = pw * (+widthPct.value) / 100;
        var hh = w * img.height / img.width;
        var x = position.value.indexOf("left") > -1 ? margin
          : position.value.indexOf("right") > -1 ? pw - margin - w : (pw - w) / 2;
        var yy = position.value === "center" ? (ph - hh) / 2
          : position.value.indexOf("top") === 0 ? ph - margin - hh : margin;
        page.drawImage(img, { x: x, y: yy, width: w, height: hh });
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-signed.pdf";
        h.download(pdfBlob(bytes), name);
        h.show(out, "<h3>✅ Signed — download started</h3>" + h.statsRow([
          ["Saved as", name], ["Signed page", target + " of " + total],
          ["New size", h.fmtBytes(bytes.length)]
        ]));
      })), out);
  });
})();
