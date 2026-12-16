/* ToolsForAll — PDF tools batch 2. All processing happens in the browser
   (pdf-lib, @cantoo/pdf-lib for encryption, pdf.js for rendering/text). */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function ensureLib(h) { return h.loadScript(h.CDN.pdfLib).then(function () { return window.PDFLib; }); }
  function ensureEnc(h) { return h.loadScript(h.CDN.pdfLibEnc).then(function () { return window.PDFLib; }); }
  function ensureJs(h) {
    return h.loadScript(h.CDN.pdfJs).then(function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = h.CDN.pdfJsWorker;
      return window.pdfjsLib;
    });
  }
  function isPdf(file) { return /\.pdf$/i.test(file.name) || file.type === "application/pdf"; }
  function pdfBlob(bytes) { return new Blob([bytes], { type: "application/pdf" }); }

  /* Load with pdf-lib, refusing encrypted files with a clear message. */
  async function loadDoc(h, file) {
    var PDFLib = await ensureLib(h);
    var bytes = await h.readBuffer(file);
    try {
      return { PDFLib: PDFLib, doc: await PDFLib.PDFDocument.load(bytes) };
    } catch (e) {
      if (/encrypt/i.test(String(e && e.message || e)))
        throw new Error("\"" + file.name + "\" is password-protected. Unlock it first with the Unlock PDF tool, then try again.");
      throw new Error("Could not open \"" + file.name + "\". It may be damaged or not a real PDF.");
    }
  }
  async function openJs(h, file) {
    var pdfjsLib = await ensureJs(h);
    var bytes = await h.readBuffer(file);
    try {
      return await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
    } catch (e) {
      if (e && (e.name === "PasswordException" || /password/i.test(String(e.message || ""))))
        throw new Error("\"" + file.name + "\" is password-protected. Unlock it first with the Unlock PDF tool, then try again.");
      throw new Error("Could not open \"" + file.name + "\". It may be damaged or not a real PDF.");
    }
  }

  /* Single-PDF picker that does NOT try to parse the file (safe for encrypted PDFs). */
  function pdfPicker(root, h, label) {
    var state = { file: null };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: label || "Drop a PDF here or click to choose", accept: "application/pdf,.pdf",
      onFiles: function (files) {
        var f = files[0];
        if (!isPdf(f)) throw new Error("Please choose a PDF file.");
        state.file = f;
        h.show(info, h.statsRow([["File", f.name], ["Size", h.fmtBytes(f.size)]]));
        if (state.onPick) state.onPick(f);
      }
    });
    root.append(drop, info);
    state.require = function (what) {
      if (!state.file) throw new Error("Choose " + (what || "a PDF file") + " first.");
      return state.file;
    };
    return state;
  }

  function doneStats(h, out, name, pages, origSize, newSize, extra) {
    var pairs = [["Saved as", name]];
    if (pages != null) pairs.push(["Pages", pages]);
    pairs.push(["New size", h.fmtBytes(newSize)]);
    if (origSize) pairs.push(["Original size", h.fmtBytes(origSize)]);
    h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow(pairs) +
      (extra ? "<p class='note'>" + h.esc(extra) + "</p>" : ""));
  }

  /* StandardFonts are WinAnsi-only: map common symbols, drop the rest. */
  function safeText(s) {
    return String(s == null ? "" : s)
      .replace(/₹/g, "Rs. ").replace(/[“”]/g, "\"").replace(/[‘’]/g, "'")
      .replace(/—/g, "-").replace(/–/g, "-").replace(/…/g, "...")
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
  }
  var POSITIONS = [
    ["bottom-right", "Bottom right"], ["bottom-center", "Bottom centre"], ["bottom-left", "Bottom left"],
    ["top-right", "Top right"], ["top-center", "Top centre"], ["top-left", "Top left"]
  ];
  /* Draw one line of text at a named position. opts: size, margin, bg (white box behind). */
  function drawAt(PDFLib, page, text, font, pos, opts) {
    opts = opts || {};
    var fs = opts.size || 11, margin = opts.margin == null ? 32 : opts.margin;
    var w = page.getWidth(), hh = page.getHeight();
    var tw = font.widthOfTextAtSize(text, fs);
    var x = pos.indexOf("left") > -1 ? margin
      : pos.indexOf("right") > -1 ? w - margin - tw : (w - tw) / 2;
    var y = pos.indexOf("top") === 0 ? hh - margin - fs : margin;
    x = Math.max(4, Math.min(x, Math.max(4, w - tw - 4)));
    y = Math.max(4, Math.min(y, Math.max(4, hh - fs - 4)));
    if (opts.bg) {
      page.drawRectangle({
        x: x - 5, y: y - 4, width: tw + 10, height: fs + 8,
        color: PDFLib.rgb(1, 1, 1), opacity: 0.88
      });
    }
    page.drawText(text, {
      x: x, y: y, size: fs, font: font,
      color: opts.color || PDFLib.rgb(0.15, 0.15, 0.15)
    });
  }

  /* Rebuild a PDF from rendered page images (true flatten / redaction / grayscale).
     onCanvas(pageIndex, canvas, ctx) may modify each rendered page. */
  async function rasterRebuild(h, pdf, opts) {
    opts = opts || {};
    var PDFLib = await ensureLib(h);
    var outDoc = await PDFLib.PDFDocument.create();
    var scale = (opts.dpi || 150) / 72, q = opts.quality || 0.88;
    for (var i = 1; i <= pdf.numPages; i++) {
      var page = await pdf.getPage(i);
      var vp1 = page.getViewport({ scale: 1 });
      var vp = page.getViewport({ scale: scale });
      var c = h.canvas(vp.width, vp.height);
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      if (opts.onCanvas) opts.onCanvas(i - 1, c, ctx);
      var jpg = await h.canvasBlob(c, "image/jpeg", q);
      var img = await outDoc.embedJpg(await jpg.arrayBuffer());
      var p = outDoc.addPage([vp1.width, vp1.height]);
      p.drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      if (opts.onProgress) opts.onProgress(i, pdf.numPages);
    }
    return outDoc.save({ useObjectStreams: true });
  }
  function dpiSelect(def) {
    return [["100", "100 DPI — smaller file"], ["150", "150 DPI — good balance"],
      ["200", "200 DPI — sharper, larger"], ["300", "300 DPI — print quality, large"]];
  }

  /* ---------- Protect PDF ---------- */
  R("protect-pdf", function (root, h) {
    var st = pdfPicker(root, h, "Drop the PDF to protect here or click to choose");
    var pw = h.input("password", "", "Password needed to open the PDF");
    var pw2 = h.input("password", "", "Type the same password again");
    var owner = h.input("password", "", "Optional — leave blank to reuse the open password");
    var allowPrint = h.checkbox("Allow printing", true);
    var allowCopy = h.checkbox("Allow copying text & images", false);
    var allowEdit = h.checkbox("Allow editing, comments & form filling", false);
    var out = h.resultBox();
    root.append(
      h.note("Real AES-256 encryption, applied in your browser — the file and password are never uploaded. " +
        "There is no recovery if you forget the password, so keep it somewhere safe."),
      h.field("Open password", pw),
      h.field("Confirm open password", pw2),
      h.field("Owner password (optional)", owner,
        "Controls the permissions below. Permissions only bite when the owner password is different from the open password."),
      allowPrint.wrap, allowCopy.wrap, allowEdit.wrap,
      h.actions(h.btn("Protect & download", async function () {
        var file = st.require();
        if (!pw.value) throw new Error("Enter a password to protect the PDF with.");
        if (pw.value.length < 4) throw new Error("Use a password of at least 4 characters — longer is much safer.");
        if (pw.value !== pw2.value) throw new Error("The two passwords do not match. Type the same password in both boxes.");
        var PDFLib = await ensureEnc(h);
        var bytes = await h.readBuffer(file);
        var doc;
        try {
          doc = await PDFLib.PDFDocument.load(bytes);
        } catch (e) {
          if (/encrypt|password/i.test(String(e && e.message || e)))
            throw new Error("This PDF is already password-protected. Unlock it first, then protect it with the new password.");
          throw new Error("Could not open \"" + file.name + "\". It may be damaged or not a real PDF.");
        }
        if (doc.isEncrypted)
          throw new Error("This PDF is already password-protected. Unlock it first, then protect it with the new password.");
        doc.encrypt({
          userPassword: pw.value,
          ownerPassword: owner.value || pw.value,
          algorithm: "AES-256",
          permissions: {
            printing: allowPrint.input.checked ? "highResolution" : undefined,
            modifying: allowEdit.input.checked,
            copying: allowCopy.input.checked,
            annotating: allowEdit.input.checked,
            fillingForms: allowEdit.input.checked,
            contentAccessibility: true,
            documentAssembly: allowEdit.input.checked
          }
        });
        var outBytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-protected.pdf";
        h.download(pdfBlob(outBytes), name);
        doneStats(h, out, name, doc.getPageCount(), file.size, outBytes.length,
          "Anyone opening this file will now be asked for the open password. Test it before deleting the original.");
      })), out);
  });

  /* ---------- Unlock PDF ---------- */
  R("unlock-pdf", function (root, h) {
    var st = pdfPicker(root, h, "Drop the password-protected PDF here or click to choose");
    var pw = h.input("password", "", "The PDF's current password");
    var out = h.resultBox();
    root.append(
      h.note("Removes the password from a PDF you know the password for, entirely in your browser. " +
        "It cannot guess or crack an unknown password."),
      h.field("Current password", pw, "Leave blank only if the PDF opens without one but restricts printing/copying."),
      h.actions(h.btn("Unlock & download", async function () {
        var file = st.require();
        var PDFLib = await ensureEnc(h);
        var bytes = await h.readBuffer(file);
        var doc;
        try {
          doc = await PDFLib.PDFDocument.load(bytes, { password: pw.value });
        } catch (e) {
          if (/password|encrypt|decrypt/i.test(String(e && e.message || e)))
            throw new Error("Wrong password — that password does not open this PDF. Check Caps Lock and try again.");
          throw new Error("Could not open \"" + file.name + "\". It may be damaged or not a real PDF.");
        }
        var wasEncrypted = !!doc.isEncrypted;
        /* Copy pages into a fresh document: re-saving the loaded doc keeps encryption. */
        var fresh = await PDFLib.PDFDocument.create();
        var copied = await fresh.copyPages(doc, doc.getPageIndices());
        copied.forEach(function (p) { fresh.addPage(p); });
        var outBytes = await fresh.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-unlocked.pdf";
        h.download(pdfBlob(outBytes), name);
        doneStats(h, out, name, fresh.getPageCount(), file.size, outBytes.length,
          wasEncrypted ? "Password removed — this copy opens without a password."
            : "This PDF was not encrypted; you got a clean copy with no restrictions.");
      })), out);
  });

  /* ---------- Compare PDF ---------- */
  function normWords(text) {
    return String(text || "").toLowerCase().replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  }
  async function pageTexts(h, file) {
    var pdf = await openJs(h, file);
    var texts = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var page = await pdf.getPage(i);
      var tc = await page.getTextContent();
      texts.push(tc.items.map(function (it) { return it.str; }).join(" "));
    }
    return { pages: pdf.numPages, texts: texts };
  }
  R("compare-pdf", function (root, h) {
    var a = pdfPicker(root, h, "Drop the FIRST PDF (A) here or click to choose");
    var b = pdfPicker(root, h, "Drop the SECOND PDF (B) here or click to choose");
    var out = h.resultBox();
    root.append(
      h.note("Compares page count, file size and the text of every page. Scanned/image-only pages have no text, " +
        "so they can only be compared by page count and size."),
      h.actions(h.btn("Compare PDFs", async function () {
        var fa = a.require("the first PDF (A)"), fb = b.require("the second PDF (B)");
        var bufA = new Uint8Array(await h.readBuffer(fa));
        var bufB = new Uint8Array(await h.readBuffer(fb));
        var identicalBytes = bufA.length === bufB.length &&
          bufA.every(function (v, i) { return v === bufB[i]; });
        var ra = await pageTexts(h, fa), rb = await pageTexts(h, fb);
        var maxPages = Math.max(ra.pages, rb.pages);
        var rows = [], samePages = 0, diffPages = [], totalWordsA = 0, totalWordsB = 0;
        for (var i = 0; i < maxPages; i++) {
          var wa = i < ra.pages ? normWords(ra.texts[i]) : [];
          var wb = i < rb.pages ? normWords(rb.texts[i]) : [];
          totalWordsA += wa.length; totalWordsB += wb.length;
          var status, sim;
          if (i >= ra.pages) { status = "Only in B"; sim = "—"; }
          else if (i >= rb.pages) { status = "Only in A"; sim = "—"; }
          else if (wa.join(" ") === wb.join(" ")) { status = "✅ Same text"; sim = "100%"; samePages++; }
          else {
            status = "❌ Different";
            var counts = {};
            wa.forEach(function (w) { counts[w] = (counts[w] || 0) + 1; });
            var common = 0;
            wb.forEach(function (w) { if (counts[w] > 0) { counts[w]--; common++; } });
            var denom = Math.max(wa.length, wb.length);
            sim = denom ? Math.round(100 * common / denom) + "%" : "100%";
            var onlyA = [], onlyB = [], seenA = {}, seenB = {};
            var setB = {}, setA = {};
            wa.forEach(function (w) { setA[w] = 1; });
            wb.forEach(function (w) { setB[w] = 1; });
            wa.forEach(function (w) { if (!setB[w] && !seenA[w]) { seenA[w] = 1; onlyA.push(w); } });
            wb.forEach(function (w) { if (!setA[w] && !seenB[w]) { seenB[w] = 1; onlyB.push(w); } });
            diffPages.push({ page: i + 1, onlyA: onlyA.slice(0, 25), onlyB: onlyB.slice(0, 25) });
          }
          rows.push([i + 1, status, i < ra.pages ? wa.length : "—", i < rb.pages ? wb.length : "—", sim]);
        }
        var verdict = identicalBytes
          ? "🟢 Identical files — byte for byte the same PDF."
          : (ra.pages === rb.pages && diffPages.length === 0 && totalWordsA === totalWordsB)
            ? "🟢 Same content — every page has identical text (the files themselves differ, e.g. metadata or compression)."
            : "🔴 Different — " + diffPages.length + " page(s) have different text" +
              (ra.pages !== rb.pages ? " and the page counts differ" : "") + ".";
        var html = "<h3>" + h.esc(verdict) + "</h3>" + h.statsRow([
          ["A: " + fa.name, ra.pages + " pages · " + h.fmtBytes(fa.size)],
          ["B: " + fb.name, rb.pages + " pages · " + h.fmtBytes(fb.size)],
          ["Pages with same text", samePages + " / " + maxPages],
          ["Total words A / B", totalWordsA + " / " + totalWordsB]
        ]) + h.table(["Page", "Result", "Words in A", "Words in B", "Text similarity"], rows);
        diffPages.slice(0, 5).forEach(function (d) {
          html += "<p class='note'><strong>Page " + d.page + "</strong>" +
            (d.onlyA.length ? "<br>Only in A: " + h.esc(d.onlyA.join(", ")) : "") +
            (d.onlyB.length ? "<br>Only in B: " + h.esc(d.onlyB.join(", ")) : "") + "</p>";
        });
        if (diffPages.length > 5)
          html += "<p class='note'>…and " + (diffPages.length - 5) + " more differing page(s), see the table above.</p>";
        h.show(out, html);
      })), out);
  });

  /* ---------- Redact PDF ---------- */
  R("redact-pdf", function (root, h) {
    var st = pdfPicker(root, h);
    var rects = h.textarea("One rectangle per line: page,x%,y%,width%,height%", 6);
    rects.value = "# Example: black out a strip near the top of page 1\n1,10,8,80,10";
    var fill = h.select([["black", "Black"], ["white", "White"], ["gray", "Grey"]], "black");
    var dpi = h.select(dpiSelect(), "200");
    var out = h.resultBox();
    root.append(
      h.note("True redaction: every page is rebuilt as an image with the boxes burned in, so the hidden text is " +
        "really gone — not just covered. The trade-off: text in the result is no longer selectable or searchable. " +
        "Coordinates are percentages of the page, measured from the top-left corner."),
      h.field("Areas to black out", rects,
        "Format per line: page,x%,y%,width%,height% — e.g. 2,15,40,60,12 blacks out part of page 2. Lines starting with # are ignored."),
      h.row(h.field("Box colour", fill), h.field("Resolution", dpi)),
      h.actions(h.btn("Redact & download", async function () {
        var file = st.require();
        var parsed = [];
        rects.value.split(/\r?\n/).forEach(function (line, ln) {
          line = line.trim();
          if (!line || line.charAt(0) === "#") return;
          var parts = line.split(/[,\s]+/).filter(Boolean).map(Number);
          if (parts.length !== 5 || parts.some(isNaN))
            throw new Error("Line " + (ln + 1) + " (\"" + line + "\") is not page,x%,y%,width%,height% with numbers.");
          var pg = Math.round(parts[0]);
          if (pg < 1) throw new Error("Line " + (ln + 1) + ": page number must be 1 or more.");
          if (parts[1] < 0 || parts[2] < 0 || parts[1] > 100 || parts[2] > 100 ||
              parts[3] <= 0 || parts[4] <= 0 || parts[3] > 100 || parts[4] > 100)
            throw new Error("Line " + (ln + 1) + ": x/y must be 0–100 and width/height 1–100 (percent of the page).");
          parsed.push({ page: pg - 1, x: parts[1], y: parts[2], w: parts[3], hh: parts[4] });
        });
        if (!parsed.length) throw new Error("Add at least one rectangle line, e.g. 1,10,8,80,10");
        var pdf = await openJs(h, file);
        parsed.forEach(function (r) {
          if (r.page >= pdf.numPages)
            throw new Error("Rectangle refers to page " + (r.page + 1) + " but this PDF has only " + pdf.numPages + " page(s).");
        });
        var colors = { black: "#000000", white: "#ffffff", gray: "#808080" };
        var bytes = await rasterRebuild(h, pdf, {
          dpi: +dpi.value,
          onCanvas: function (idx, c, ctx) {
            ctx.fillStyle = colors[fill.value];
            parsed.forEach(function (r) {
              if (r.page !== idx) return;
              ctx.fillRect(r.x / 100 * c.width, r.y / 100 * c.height,
                Math.min(r.w, 100 - r.x) / 100 * c.width, Math.min(r.hh, 100 - r.y) / 100 * c.height);
            });
          }
        });
        var name = h.baseName(file.name) + "-redacted.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, pdf.numPages, file.size, bytes.length,
          parsed.length + " area(s) permanently blacked out. Open the result and try selecting text under a box — there is none.");
      })), out);
  });

  /* ---------- Flatten PDF ---------- */
  R("flatten-pdf", function (root, h) {
    var st = pdfPicker(root, h);
    var mode = h.select([
      ["form", "Form fields only — text stays selectable (recommended)"],
      ["all", "Everything — render pages as images, annotations baked in too"]
    ], "form");
    var strip = h.checkbox("Also remove remaining comments/annotations", true);
    var dpi = h.select(dpiSelect(), "200");
    var dpiField = h.field("Resolution", dpi);
    function sync() {
      var all = mode.value === "all";
      dpiField.style.display = all ? "" : "none";
      strip.wrap.style.display = all ? "none" : "";
    }
    mode.addEventListener("change", sync); sync();
    var out = h.resultBox();
    root.append(
      h.note("Flattening bakes filled form fields into the page so they can't be edited or accidentally cleared. " +
        "“Everything” mode also bakes in annotations and stamps, but turns all text into images."),
      h.field("How to flatten", mode), dpiField, strip.wrap,
      h.actions(h.btn("Flatten & download", async function () {
        var file = st.require();
        var name = h.baseName(file.name) + "-flattened.pdf";
        if (mode.value === "all") {
          var pdf = await openJs(h, file);
          var imgBytes = await rasterRebuild(h, pdf, { dpi: +dpi.value });
          h.download(pdfBlob(imgBytes), name);
          doneStats(h, out, name, pdf.numPages, file.size, imgBytes.length,
            "All pages rendered as images — form fields and annotations are now part of the page picture.");
          return;
        }
        var loaded = await loadDoc(h, file);
        var PDFLib = loaded.PDFLib, doc = loaded.doc;
        var form = doc.getForm();
        var fields = form.getFields();
        var flattened = 0;
        if (fields.length) {
          try {
            var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
            form.updateFieldAppearances(font);
          } catch (e) { /* appearances may already be fine */ }
          form.flatten();
          flattened = fields.length;
        }
        var annotPages = 0;
        if (strip.input.checked) {
          var annotsName = PDFLib.PDFName.of("Annots");
          doc.getPages().forEach(function (page) {
            if (page.node.get(annotsName)) { annotPages++; page.node.delete(annotsName); }
          });
        }
        var bytes = await doc.save({ useObjectStreams: true });
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, doc.getPageCount(), file.size, bytes.length,
          flattened
            ? flattened + " form field(s) flattened into the page" +
              (annotPages ? "; annotations removed from " + annotPages + " page(s)." : ".")
            : "No form fields found in this PDF — you got a clean copy" +
              (annotPages ? " with annotations removed from " + annotPages + " page(s)." : "."));
      })), out);
  });

  /* ---------- PDF Header & Footer ---------- */
  R("pdf-header-footer", function (root, h) {
    var st = pdfPicker(root, h);
    var header = h.input("text", "", "e.g. My Company — Confidential");
    var footer = h.input("text", "Page {page} of {pages}", "e.g. Page {page} of {pages}");
    var align = h.select([["center", "Centre"], ["left", "Left"], ["right", "Right"]], "center");
    var size = h.input("number", 10); size.min = 6; size.max = 28;
    var margin = h.input("number", 28); margin.min = 8; margin.max = 120;
    var skipFirst = h.checkbox("Skip the first page (cover page)", false);
    var line = h.checkbox("Draw a thin line under the header / above the footer", false);
    var out = h.resultBox();
    root.append(
      h.note("Placeholders you can use in either text: {page} = this page, {pages} = total pages, " +
        "{date} = today's date, {filename} = original file name."),
      h.field("Header text (top of every page)", header),
      h.field("Footer text (bottom of every page)", footer),
      h.row(h.field("Alignment", align), h.field("Font size (pt)", size), h.field("Margin (pt)", margin)),
      skipFirst.wrap, line.wrap,
      h.actions(h.btn("Add header & footer", async function () {
        var file = st.require();
        if (!header.value.trim() && !footer.value.trim())
          throw new Error("Enter a header, a footer, or both.");
        var loaded = await loadDoc(h, file);
        var PDFLib = loaded.PDFLib, doc = loaded.doc;
        var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        var total = doc.getPageCount();
        var fs = Math.min(28, Math.max(6, +size.value || 10));
        var mg = Math.min(120, Math.max(8, +margin.value || 28));
        var today = new Date().toLocaleDateString("en-IN",
          { day: "2-digit", month: "short", year: "numeric" });
        function fill(tpl, i) {
          return safeText(tpl.replace(/\{page\}/g, String(i + 1))
            .replace(/\{pages\}/g, String(total))
            .replace(/\{date\}/g, today)
            .replace(/\{filename\}/g, h.baseName(file.name))).trim();
        }
        doc.getPages().forEach(function (page, i) {
          if (i === 0 && skipFirst.input.checked) return;
          var w = page.getWidth(), hh = page.getHeight();
          var ht = fill(header.value, i), ft = fill(footer.value, i);
          if (ht) drawAt(PDFLib, page, ht, font, "top-" + align.value, { size: fs, margin: mg });
          if (ft) drawAt(PDFLib, page, ft, font, "bottom-" + align.value, { size: fs, margin: mg });
          if (line.input.checked) {
            var grey = PDFLib.rgb(0.7, 0.7, 0.7);
            if (ht) page.drawLine({ start: { x: mg, y: hh - mg - fs - 6 },
              end: { x: w - mg, y: hh - mg - fs - 6 }, thickness: 0.6, color: grey });
            if (ft) page.drawLine({ start: { x: mg, y: mg + fs + 6 },
              end: { x: w - mg, y: mg + fs + 6 }, thickness: 0.6, color: grey });
          }
        });
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-header-footer.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, total, file.size, bytes.length);
      })), out);
  });

  /* ---------- Bates Numbering ---------- */
  R("bates-numbering", function (root, h) {
    var st = pdfPicker(root, h);
    var prefix = h.input("text", "CASE-", "e.g. CASE- or ABC");
    var start = h.input("number", 1); start.min = 0;
    var digits = h.input("number", 6); digits.min = 1; digits.max = 12;
    var pos = h.select(POSITIONS, "bottom-right");
    var size = h.input("number", 10); size.min = 6; size.max = 28;
    var bg = h.checkbox("White box behind the number (readable over any content)", true);
    var preview = h.resultBox();
    var out = h.resultBox();
    function fmt(n) {
      var s = String(n), d = Math.min(12, Math.max(1, +digits.value || 6));
      while (s.length < d) s = "0" + s;
      return prefix.value + s;
    }
    function updatePreview() {
      var s = Math.max(0, Math.floor(+start.value || 0));
      h.show(preview, h.statsRow([
        ["First page gets", fmt(s) || "(blank)"], ["Second page gets", fmt(s + 1)],
        ["Tenth page gets", fmt(s + 9)]
      ]));
    }
    [prefix, start, digits].forEach(function (el) { el.addEventListener("input", updatePreview); });
    updatePreview();
    root.append(
      h.note("Stamps a unique sequential number on every page — the standard for legal bundles and exhibits."),
      h.row(h.field("Prefix", prefix), h.field("Start number", start), h.field("Digits (zero-padded)", digits)),
      preview,
      h.row(h.field("Position", pos), h.field("Font size (pt)", size)),
      bg.wrap,
      h.actions(h.btn("Add Bates numbers", async function () {
        var file = st.require();
        var loaded = await loadDoc(h, file);
        var PDFLib = loaded.PDFLib, doc = loaded.doc;
        var font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
        var s = Math.max(0, Math.floor(+start.value || 0));
        var fs = Math.min(28, Math.max(6, +size.value || 10));
        doc.getPages().forEach(function (page, i) {
          var label = safeText(fmt(s + i)).trim();
          if (!label) throw new Error("The Bates label is empty — add a prefix or digits.");
          drawAt(PDFLib, page, label, font, pos.value,
            { size: fs, margin: 28, bg: bg.input.checked, color: PDFLib.rgb(0, 0, 0) });
        });
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-bates.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, doc.getPageCount(), file.size, bytes.length,
          "Numbered " + fmt(s) + " to " + fmt(s + doc.getPageCount() - 1) + ".");
      })), out);
  });

  /* ---------- N-Up PDF ---------- */
  R("n-up-pdf", function (root, h) {
    var st = pdfPicker(root, h);
    var per = h.select([["2", "2 pages per sheet"], ["4", "4 pages per sheet"],
      ["6", "6 pages per sheet"], ["9", "9 pages per sheet"]], "4");
    var sheet = h.select([["a4", "A4"], ["letter", "US Letter"]], "a4");
    var orient = h.select([["auto", "Orientation: automatic"], ["portrait", "Portrait"],
      ["landscape", "Landscape"]], "auto");
    var margin = h.input("number", 24); margin.min = 0; margin.max = 100;
    var border = h.checkbox("Draw a border around each page", true);
    var out = h.resultBox();
    root.append(
      h.note("Shrinks several pages onto one sheet for printing handouts. Pages keep their shape and stay sharp (vector, not images)."),
      h.row(h.field("Layout", per), h.field("Sheet size", sheet)),
      h.row(h.field("Orientation", orient), h.field("Margin (pt)", margin)),
      border.wrap,
      h.actions(h.btn("Create N-up PDF", async function () {
        var file = st.require();
        var PDFLib = await ensureLib(h);
        var srcBytes = await h.readBuffer(file);
        var src;
        try { src = await PDFLib.PDFDocument.load(srcBytes); }
        catch (e) {
          if (/encrypt/i.test(String(e && e.message || e)))
            throw new Error("This PDF is password-protected. Unlock it first with the Unlock PDF tool.");
          throw new Error("Could not open \"" + file.name + "\". It may be damaged or not a real PDF.");
        }
        var total = src.getPageCount();
        var n = +per.value;
        var landscape = orient.value === "landscape" ||
          (orient.value === "auto" && (n === 2 || n === 6));
        var grids = { 2: [2, 1], 4: [2, 2], 6: [3, 2], 9: [3, 3] };
        var cols = grids[n][0], rows = grids[n][1];
        if (!landscape && n === 2) { cols = 1; rows = 2; }
        if (!landscape && n === 6) { cols = 2; rows = 3; }
        if (landscape && n === 9) { cols = 3; rows = 3; }
        var dims = sheet.value === "letter" ? [612, 792] : [595.28, 841.89];
        var sheetW = landscape ? dims[1] : dims[0];
        var sheetH = landscape ? dims[0] : dims[1];
        var mg = Math.min(100, Math.max(0, +margin.value || 0));
        var gap = 12;
        var cellW = (sheetW - 2 * mg - gap * (cols - 1)) / cols;
        var cellH = (sheetH - 2 * mg - gap * (rows - 1)) / rows;
        if (cellW < 40 || cellH < 40) throw new Error("Margin is too large for this sheet — reduce it.");
        var outDoc = await PDFLib.PDFDocument.create();
        var embedded = await outDoc.embedPdf(srcBytes, src.getPageIndices());
        var sheets = Math.ceil(total / n);
        for (var sIdx = 0; sIdx < sheets; sIdx++) {
          var page = outDoc.addPage([sheetW, sheetH]);
          for (var k = 0; k < n; k++) {
            var idx = sIdx * n + k;
            if (idx >= total) break;
            var col = k % cols, rowIdx = Math.floor(k / cols);
            var cellX = mg + col * (cellW + gap);
            var cellY = sheetH - mg - (rowIdx + 1) * cellH - rowIdx * gap;
            var ep = embedded[idx];
            var scale = Math.min(cellW / ep.width, cellH / ep.height);
            var dw = ep.width * scale, dh = ep.height * scale;
            var dx = cellX + (cellW - dw) / 2, dy = cellY + (cellH - dh) / 2;
            page.drawPage(ep, { x: dx, y: dy, width: dw, height: dh });
            if (border.input.checked)
              page.drawRectangle({ x: dx, y: dy, width: dw, height: dh,
                borderColor: PDFLib.rgb(0.75, 0.75, 0.75), borderWidth: 0.6 });
          }
        }
        var bytes = await outDoc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-" + n + "up.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, sheets, file.size, bytes.length,
          total + " pages placed " + n + " per sheet on " + sheets + " sheet(s).");
      })), out);
  });

  /* ---------- Split PDF by Size ---------- */
  R("split-pdf-by-size", function (root, h) {
    var st = pdfPicker(root, h);
    var target = h.input("number", 5); target.min = 0.01; target.step = "any";
    var unit = h.select([["mb", "MB"], ["kb", "KB"]], "mb");
    var out = h.resultBox();
    root.append(
      h.note("Splits a large PDF into parts that each stay under your size limit — handy for email/portal upload limits. " +
        "If one single page is bigger than the limit, it becomes its own part and is flagged."),
      h.row(h.field("Maximum size per part", target), h.field("Unit", unit)),
      h.actions(h.btn("Split by size", async function () {
        var file = st.require();
        var limit = (+target.value) * (unit.value === "mb" ? 1048576 : 1024);
        if (!limit || limit < 10240)
          throw new Error("Enter a size limit of at least 10 KB.");
        var loaded = await loadDoc(h, file);
        var PDFLib = loaded.PDFLib, doc = loaded.doc;
        var total = doc.getPageCount();

        async function buildPart(indices) {
          var part = await PDFLib.PDFDocument.create();
          var copied = await part.copyPages(doc, indices);
          copied.forEach(function (p) { part.addPage(p); });
          return part.save({ useObjectStreams: true });
        }
        /* 1) Estimate each page's cost from a single-page save. */
        var overhead = 2048, costs = [];
        for (var i = 0; i < total; i++) {
          var single = await buildPart([i]);
          costs.push(Math.max(512, single.length - overhead));
        }
        /* 2) Greedy-pack pages by estimate. */
        var groups = [], cur = [], curEst = overhead;
        for (var j = 0; j < total; j++) {
          if (cur.length && curEst + costs[j] > limit) { groups.push(cur); cur = []; curEst = overhead; }
          cur.push(j); curEst += costs[j];
        }
        if (cur.length) groups.push(cur);
        /* 3) Verify actual sizes; halve any over-limit group (always terminates). */
        var verified = [];
        var queue = groups.slice();
        var guard = 0;
        while (queue.length) {
          if (++guard > total * 4 + 100) throw new Error("Splitting took too many steps — try a larger size limit.");
          var g = queue.shift();
          var bytesG = await buildPart(g);
          if (bytesG.length <= limit || g.length === 1) verified.push({ idx: g, bytes: bytesG });
          else {
            var half = Math.floor(g.length / 2);
            queue.unshift(g.slice(half));
            queue.unshift(g.slice(0, half));
          }
        }
        verified.sort(function (x, y) { return x.idx[0] - y.idx[0]; });
        /* 4) Merge neighbours that actually fit together (estimates can be pessimistic). */
        var merged = [], mGuard = 0;
        for (var m = 0; m < verified.length; m++) {
          var curPart = verified[m];
          while (m + 1 < verified.length && ++mGuard <= total * 2 + 50) {
            var joinedIdx = curPart.idx.concat(verified[m + 1].idx);
            var joinedBytes = await buildPart(joinedIdx);
            if (joinedBytes.length <= limit) {
              curPart = { idx: joinedIdx, bytes: joinedBytes }; m++;
            } else break;
          }
          merged.push(curPart);
        }
        var base = h.baseName(file.name);
        var rows = merged.map(function (p, pi) {
          return ["Part " + (pi + 1),
            "Pages " + (p.idx[0] + 1) + (p.idx.length > 1 ? "–" + (p.idx[p.idx.length - 1] + 1) : ""),
            h.fmtBytes(p.bytes.length),
            p.bytes.length > limit ? "⚠️ Over limit (single large page)" : "✅ Under limit"];
        });
        if (merged.length === 1) {
          h.download(pdfBlob(merged[0].bytes), base + "-part-1.pdf");
          h.show(out, "<h3>✅ Already under the limit — one file downloaded</h3>" +
            h.table(["Part", "Pages", "Size", "Status"], rows));
          return;
        }
        await h.loadScript(h.CDN.jszip);
        var zip = new window.JSZip();
        merged.forEach(function (p, pi) { zip.file(base + "-part-" + (pi + 1) + ".pdf", p.bytes); });
        var blob = await zip.generateAsync({ type: "blob" });
        h.download(blob, base + "-split-by-size.zip");
        h.show(out, "<h3>✅ Done — ZIP with " + merged.length + " parts downloaded</h3>" +
          h.statsRow([["Parts", merged.length], ["Limit per part", h.fmtBytes(limit)],
            ["ZIP size", h.fmtBytes(blob.size)]]) +
          h.table(["Part", "Pages", "Size", "Status"], rows));
      })), out);
  });

  /* ---------- Alternate & Mix PDF ---------- */
  R("alternate-mix-pdf", function (root, h) {
    var a = pdfPicker(root, h, "Drop the FIRST PDF (A — e.g. odd pages) here");
    var b = pdfPicker(root, h, "Drop the SECOND PDF (B — e.g. even pages) here");
    var reverseB = h.checkbox("Reverse the second PDF first (typical for duplex scans: evens come out backwards)", false);
    var startB = h.checkbox("Start with the second PDF (B1, A1, B2, A2…)", false);
    var out = h.resultBox();
    root.append(
      h.note("Interleaves two PDFs page by page: A1, B1, A2, B2… Perfect for recombining odd/even scans from a single-sided scanner. " +
        "Leftover pages are appended at the end."),
      reverseB.wrap, startB.wrap,
      h.actions(h.btn("Mix PDFs", async function () {
        var fa = a.require("the first PDF (A)"), fb = b.require("the second PDF (B)");
        var la = await loadDoc(h, fa), lb = await loadDoc(h, fb);
        var PDFLib = la.PDFLib;
        var outDoc = await PDFLib.PDFDocument.create();
        var pagesA = await outDoc.copyPages(la.doc, la.doc.getPageIndices());
        var pagesB = await outDoc.copyPages(lb.doc, lb.doc.getPageIndices());
        if (reverseB.input.checked) pagesB.reverse();
        var first = startB.input.checked ? pagesB : pagesA;
        var second = startB.input.checked ? pagesA : pagesB;
        var order = [], i;
        for (i = 0; i < Math.max(first.length, second.length); i++) {
          if (i < first.length) order.push(first[i]);
          if (i < second.length) order.push(second[i]);
        }
        order.forEach(function (p) { outDoc.addPage(p); });
        var bytes = await outDoc.save({ useObjectStreams: true });
        h.download(pdfBlob(bytes), "mixed.pdf");
        var seq = [];
        for (i = 0; i < Math.min(6, order.length); i++) {
          var fromFirst = i % 2 === 0;
          var label = (startB.input.checked ? (fromFirst ? "B" : "A") : (fromFirst ? "A" : "B")) +
            (Math.floor(i / 2) + 1);
          seq.push(label);
        }
        doneStats(h, out, "mixed.pdf", order.length, fa.size + fb.size, bytes.length,
          "Order starts " + seq.join(", ") + (order.length > 6 ? ", …" : "") +
          " (" + pagesA.length + " pages from A, " + pagesB.length + " from B).");
      })), out);
  });

  /* ---------- Grayscale PDF ---------- */
  R("grayscale-pdf", function (root, h) {
    var st = pdfPicker(root, h);
    var mode = h.select([["gray", "Grayscale (shades of grey)"],
      ["bw", "Pure black & white (threshold)"]], "gray");
    var threshold = h.range(60, 220, 160);
    var tLabel = h.el("span", "hint", "160");
    threshold.addEventListener("input", function () { tLabel.textContent = threshold.value; });
    var tField = h.field("Threshold (higher = more black)", h.row(threshold, tLabel));
    function sync() { tField.style.display = mode.value === "bw" ? "" : "none"; }
    mode.addEventListener("change", sync); sync();
    var dpi = h.select(dpiSelect(), "150");
    var out = h.resultBox();
    root.append(
      h.note("Converts colour pages to grey/black-and-white for cheaper printing. Pages are rebuilt as images, " +
        "so text will no longer be selectable in the result."),
      h.field("Mode", mode), tField, h.field("Resolution", dpi),
      h.actions(h.btn("Convert & download", async function () {
        var file = st.require();
        var pdf = await openJs(h, file);
        var bw = mode.value === "bw", th = +threshold.value;
        var bytes = await rasterRebuild(h, pdf, {
          dpi: +dpi.value,
          onCanvas: function (idx, c, ctx) {
            var img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
            for (var i = 0; i < d.length; i += 4) {
              var lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
              var v = bw ? (lum < th ? 0 : 255) : lum;
              d[i] = d[i + 1] = d[i + 2] = v;
            }
            ctx.putImageData(img, 0, 0);
          }
        });
        var name = h.baseName(file.name) + (bw ? "-bw.pdf" : "-grayscale.pdf");
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, pdf.numPages, file.size, bytes.length);
      })), out);
  });

  /* ---------- HTML to PDF ---------- */
  R("html-to-pdf", function (root, h) {
    var ta = h.textarea("Paste HTML here…", 12);
    ta.value = "<h1 style=\"color:#1a56db\">Quarterly Report</h1>\n" +
      "<p>This PDF was made from <strong>HTML</strong> right in the browser — nothing was uploaded.</p>\n" +
      "<table>\n<tr><th>Item</th><th>Amount</th></tr>\n" +
      "<tr><td>Sales</td><td>Rs. 1,25,000</td></tr>\n" +
      "<tr><td>Expenses</td><td>Rs. 48,500</td></tr>\n</table>\n" +
      "<p style=\"color:#555\">Tip: put &lt;!-- pagebreak --&gt; in your HTML to start a new page.</p>";
    var pageSize = h.select([["a4", "A4"], ["letter", "US Letter"]], "a4");
    var orient = h.select([["portrait", "Portrait"], ["landscape", "Landscape"]], "portrait");
    var marginMm = h.input("number", 15); marginMm.min = 0; marginMm.max = 50;
    var preview = h.el("iframe");
    preview.setAttribute("sandbox", "");
    preview.style.cssText = "width:100%;height:340px;border:1px solid #ccc;border-radius:8px;background:#fff";
    preview.title = "HTML preview";
    var out = h.resultBox();
    var timer = null;
    function updatePreview() {
      clearTimeout(timer);
      timer = setTimeout(function () { preview.srcdoc = ta.value; }, 250);
    }
    ta.addEventListener("input", updatePreview);
    preview.srcdoc = ta.value;

    var BASE_CSS = "*{box-sizing:border-box}body{margin:0}" +
      "img{max-width:100%}table{border-collapse:collapse}" +
      "th,td{border:1px solid #bbb;padding:6px 10px;text-align:left}";

    /* Parse one HTML chunk, strip scripts/unrenderables, return pieces. */
    function parseChunk(html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      var styles = [];
      doc.querySelectorAll("style").forEach(function (s) { styles.push(s.textContent); });
      doc.querySelectorAll("script,iframe,object,embed,link,meta,title,base").forEach(function (n) { n.remove(); });
      doc.querySelectorAll("*").forEach(function (n) {
        Array.prototype.slice.call(n.attributes || []).forEach(function (at) {
          if (/^on/i.test(at.name) || (/^(href|src)$/i.test(at.name) && /^\s*javascript:/i.test(at.value)))
            n.removeAttribute(at.name);
        });
      });
      return { doc: doc, styles: styles.join("\n"), bodyHtml: doc.body ? doc.body.innerHTML : "" };
    }
    /* Measure rendered height at an exact pixel width in a hidden, script-less iframe. */
    function measureHeight(parsed, widthPx) {
      return new Promise(function (resolve, reject) {
        var fr = h.el("iframe");
        fr.setAttribute("sandbox", "allow-same-origin");
        fr.style.cssText = "position:absolute;left:-10000px;top:0;width:" + widthPx +
          "px;height:600px;border:0;visibility:hidden";
        var done = false;
        function finish() {
          if (done) return; done = true;
          try {
            var d = fr.contentDocument;
            var wrap = d && d.getElementById("tfa-wrap");
            var height = wrap ? Math.ceil(wrap.getBoundingClientRect().height) : 0;
            fr.remove();
            if (!height) reject(new Error("That HTML rendered to an empty page — add some visible content."));
            else resolve(height);
          } catch (e) { fr.remove(); reject(e); }
        }
        fr.addEventListener("load", function () { setTimeout(finish, 80); });
        setTimeout(finish, 4000);
        document.body.appendChild(fr);
        fr.srcdoc = "<!doctype html><html><head><meta charset=\"utf-8\"><style>" +
          BASE_CSS + parsed.styles.replace(/<\/style/gi, "<\\/style") +
          "</style></head><body><div id=\"tfa-wrap\" style=\"width:" + widthPx +
          "px;background:#fff;color:#111;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;padding:2px\">" +
          parsed.bodyHtml + "</div></body></html>";
      });
    }
    /* Render one chunk to a canvas via SVG foreignObject. */
    async function renderChunk(parsed, widthPx, heightPx) {
      var doc = parsed.doc;
      var container = doc.createElement("div");
      container.setAttribute("style", "width:" + widthPx + "px;height:" + heightPx +
        "px;background:#ffffff;color:#111111;font-family:Arial,Helvetica,sans-serif;" +
        "font-size:16px;line-height:1.5;padding:2px;overflow:hidden");
      var styleEl = doc.createElement("style");
      styleEl.textContent = BASE_CSS + parsed.styles;
      container.appendChild(styleEl);
      while (doc.body && doc.body.firstChild) container.appendChild(doc.body.firstChild);
      var xhtml = new XMLSerializer().serializeToString(container);
      if (xhtml.indexOf("xmlns=") === -1)
        xhtml = xhtml.replace(/^<div/, "<div xmlns=\"http://www.w3.org/1999/xhtml\"");
      var svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"" + widthPx +
        "\" height=\"" + heightPx + "\"><foreignObject width=\"100%\" height=\"100%\">" +
        xhtml + "</foreignObject></svg>";
      /* Data URI, not a blob URL: blob-URL SVGs with foreignObject taint the canvas in Chrome. */
      var url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      try {
        var img = await new Promise(function (resolve, reject) {
          var im = new Image();
          im.onload = function () { resolve(im); };
          im.onerror = function () {
            reject(new Error("Could not render that HTML. External images/CSS/fonts and scripts are not supported — " +
              "use inline styles and data: images, and check the markup is valid."));
          };
          im.src = url;
        });
        var scaleF = Math.min(2, 14000 / Math.max(1, heightPx), 8000 / Math.max(1, widthPx));
        if (scaleF < 0.5)
          throw new Error("That HTML is very long. Split it with <!-- pagebreak --> markers into smaller pages.");
        var c = h.canvas(widthPx * scaleF, heightPx * scaleF);
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return { canvas: c, scale: scaleF };
      } finally { /* data URI: nothing to revoke */ }
    }

    root.append(
      h.note("Renders your HTML/CSS in the browser and saves it as PDF pages. Works best with inline styles or a <style> block; " +
        "scripts, external stylesheets/fonts and external images cannot be rendered. " +
        "Insert <!-- pagebreak --> to force a new page. Text becomes part of the page image."),
      h.field("HTML code", ta),
      h.field("Live preview", preview),
      h.row(h.field("Page size", pageSize), h.field("Orientation", orient),
        h.field("Margin (mm)", marginMm)),
      h.actions(h.btn("Convert to PDF", async function () {
        var html = ta.value.trim();
        if (!html) throw new Error("Paste or type some HTML first.");
        var PDFLib = await ensureLib(h);
        var dimsPt = pageSize.value === "letter" ? [612, 792] : [595.28, 841.89];
        var landscape = orient.value === "landscape";
        var pageW = landscape ? dimsPt[1] : dimsPt[0];
        var pageH = landscape ? dimsPt[0] : dimsPt[1];
        var mgPt = Math.min(50, Math.max(0, +marginMm.value || 0)) * 72 / 25.4;
        var contentWPt = pageW - 2 * mgPt, contentHPt = pageH - 2 * mgPt;
        if (contentWPt < 100 || contentHPt < 100) throw new Error("Margin is too large for this page size.");
        var pxPerPt = 96 / 72;
        var widthPx = Math.round(contentWPt * pxPerPt);
        var pageContentPx = contentHPt * pxPerPt;
        var chunks = html.split(/<!--\s*pagebreak\s*-->/i).filter(function (s) { return s.trim(); });
        if (!chunks.length) throw new Error("Paste or type some HTML first.");
        var outDoc = await PDFLib.PDFDocument.create();
        for (var ci = 0; ci < chunks.length; ci++) {
          var parsed = parseChunk(chunks[ci]);
          if (!parsed.bodyHtml.replace(/<[^>]*>/g, "").trim() &&
              !/<(img|table|hr|svg)/i.test(parsed.bodyHtml))
            throw new Error("Section " + (ci + 1) + " has no visible content.");
          var heightPx = await measureHeight(parsed, widthPx);
          var rendered = await renderChunk(parsed, widthPx, heightPx);
          var c = rendered.canvas, sf = rendered.scale;
          var slicePx = Math.max(50, Math.floor(pageContentPx * sf));
          var slices = Math.ceil(c.height / slicePx);
          for (var si = 0; si < slices; si++) {
            var sliceH = Math.min(slicePx, c.height - si * slicePx);
            var sc = h.canvas(c.width, sliceH);
            var sctx = sc.getContext("2d");
            sctx.fillStyle = "#ffffff"; sctx.fillRect(0, 0, sc.width, sc.height);
            sctx.drawImage(c, 0, si * slicePx, c.width, sliceH, 0, 0, c.width, sliceH);
            var jpg = await h.canvasBlob(sc, "image/jpeg", 0.92);
            var img = await outDoc.embedJpg(await jpg.arrayBuffer());
            var p = outDoc.addPage([pageW, pageH]);
            var drawH = contentWPt * (sliceH / c.width);
            p.drawImage(img, { x: mgPt, y: pageH - mgPt - drawH, width: contentWPt, height: drawH });
          }
        }
        var bytes = await outDoc.save({ useObjectStreams: true });
        h.download(pdfBlob(bytes), "html-to-pdf.pdf");
        doneStats(h, out, "html-to-pdf.pdf", outDoc.getPageCount(), null, bytes.length);
      })), out);
  });

  /* ---------- Scan to PDF ---------- */
  R("scan-to-pdf", function (root, h) {
    var shots = []; /* {canvas} in capture order */
    var stream = null;
    var video = h.el("video");
    video.setAttribute("playsinline", "");
    video.muted = true;
    video.style.cssText = "width:100%;max-height:420px;background:#111;border-radius:8px;display:none";
    var list = h.el("div");
    var status = h.note("Start the camera, frame each page, and tap Capture. Or add photos of documents below — either way, nothing leaves your device.");
    var out = h.resultBox();
    var pageSize = h.select([["a4", "A4 page"], ["letter", "US Letter page"],
      ["fit", "Page fits each photo exactly"]], "a4");

    function renderList() {
      list.innerHTML = "";
      shots.forEach(function (s, i) {
        var rowEl = h.el("div", "row");
        rowEl.style.alignItems = "center";
        var thumb = h.canvas(72, Math.max(20, 72 * s.canvas.height / s.canvas.width));
        thumb.getContext("2d").drawImage(s.canvas, 0, 0, thumb.width, thumb.height);
        thumb.style.cssText = "border:1px solid #ccc;border-radius:4px";
        var label = h.el("div", null, "<strong>Page " + (i + 1) + "</strong> <span class='hint'>" +
          s.canvas.width + "×" + s.canvas.height + "</span>");
        label.style.flex = "1";
        function mkBtn(txt, fn) {
          var b = h.btn(txt, fn, "ghost"); b.style.padding = "4px 10px"; return b;
        }
        rowEl.append(thumb, label,
          mkBtn("↑", function () { if (i > 0) { shots.splice(i - 1, 0, shots.splice(i, 1)[0]); renderList(); } }),
          mkBtn("↓", function () { if (i < shots.length - 1) { shots.splice(i + 1, 0, shots.splice(i, 1)[0]); renderList(); } }),
          mkBtn("✕", function () { shots.splice(i, 1); renderList(); }));
        list.appendChild(rowEl);
      });
    }
    function stopCamera() {
      if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
      video.style.display = "none";
      video.srcObject = null;
    }
    var startBtn = h.btn("📷 Start camera", async function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw new Error("This browser does not support camera access here. Add document photos below instead.");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false
        });
      } catch (e) {
        throw new Error("Camera permission was denied or no camera was found. " +
          "Allow camera access in your browser settings, or add document photos below instead.");
      }
      video.srcObject = stream;
      video.style.display = "";
      await video.play();
      status.textContent = "Camera on — frame the page and tap Capture page. Repeat for every page.";
    });
    var captureBtn = h.btn("Capture page", function () {
      if (!stream || !video.videoWidth)
        throw new Error("Start the camera first, then capture.");
      var c = h.canvas(video.videoWidth, video.videoHeight);
      c.getContext("2d").drawImage(video, 0, 0);
      shots.push({ canvas: c });
      renderList();
      h.toast("Page " + shots.length + " captured");
    });
    var stopBtn = h.btn("Stop camera", function () {
      stopCamera();
      status.textContent = "Camera stopped. Your captured pages are kept below.";
    }, "ghost");
    var drop = h.fileDrop({
      label: "…or drop document photos here / click to add (JPG, PNG, WebP)",
      accept: "image/*", multiple: true,
      onFiles: async function (files) {
        for (var i = 0; i < files.length; i++) {
          var loaded = await h.loadImage(files[i]);
          var c = h.canvas(loaded.w, loaded.h);
          c.getContext("2d").drawImage(loaded.img, 0, 0);
          URL.revokeObjectURL(loaded.url);
          shots.push({ canvas: c });
        }
        renderList();
        h.toast(shots.length + " page(s) ready");
      }
    });
    root.append(status, video,
      h.actions(startBtn, captureBtn, stopBtn),
      drop, list,
      h.field("Page size", pageSize),
      h.actions(h.btn("Create PDF from scans", async function () {
        if (!shots.length)
          throw new Error("Capture at least one page with the camera, or add a document photo.");
        var PDFLib = await ensureLib(h);
        var outDoc = await PDFLib.PDFDocument.create();
        var dims = pageSize.value === "letter" ? [612, 792] : [595.28, 841.89];
        for (var i = 0; i < shots.length; i++) {
          var c = shots[i].canvas;
          var jpg = await h.canvasBlob(c, "image/jpeg", 0.9);
          var img = await outDoc.embedJpg(await jpg.arrayBuffer());
          if (pageSize.value === "fit") {
            var pw = Math.min(1190, Math.max(200, c.width * 72 / 150));
            var ph = pw * c.height / c.width;
            var fp = outDoc.addPage([pw, ph]);
            fp.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
          } else {
            var landscape = c.width > c.height;
            var pageW = landscape ? dims[1] : dims[0];
            var pageH = landscape ? dims[0] : dims[1];
            var mg = 24;
            var scale = Math.min((pageW - 2 * mg) / c.width, (pageH - 2 * mg) / c.height);
            var dw = c.width * scale, dh = c.height * scale;
            var p = outDoc.addPage([pageW, pageH]);
            p.drawImage(img, { x: (pageW - dw) / 2, y: (pageH - dh) / 2, width: dw, height: dh });
          }
        }
        var bytes = await outDoc.save({ useObjectStreams: true });
        h.download(pdfBlob(bytes), "scanned.pdf");
        doneStats(h, out, "scanned.pdf", shots.length, null, bytes.length,
          "Tip: check every page is readable before deleting the photos.");
      })), out);
  });

  /* ---------- Fill PDF Form ---------- */
  R("fill-pdf-form", function (root, h) {
    var st = pdfPicker(root, h, "Drop a fillable PDF form here or click to choose");
    var fieldsBox = h.el("div");
    var flatten = h.checkbox("Flatten after filling (values can't be edited afterwards)", false);
    var out = h.resultBox();
    var loaded = null; /* {PDFLib, doc, file, controls:[{field, kind, el}]} */

    function fieldKind(PDFLib, f) {
      if (PDFLib.PDFTextField && f instanceof PDFLib.PDFTextField) return "text";
      if (PDFLib.PDFCheckBox && f instanceof PDFLib.PDFCheckBox) return "checkbox";
      if (PDFLib.PDFDropdown && f instanceof PDFLib.PDFDropdown) return "dropdown";
      if (PDFLib.PDFRadioGroup && f instanceof PDFLib.PDFRadioGroup) return "radio";
      if (PDFLib.PDFOptionList && f instanceof PDFLib.PDFOptionList) return "optionlist";
      if (PDFLib.PDFButton && f instanceof PDFLib.PDFButton) return "button";
      if (typeof f.getText === "function" && typeof f.setText === "function") return "text";
      if (typeof f.isChecked === "function") return "checkbox";
      return "other";
    }
    st.onPick = async function (file) {
      fieldsBox.innerHTML = "";
      loaded = null;
      var res = await loadDoc(h, file);
      var form = res.doc.getForm();
      var fields = form.getFields();
      if (!fields.length) {
        fieldsBox.appendChild(h.note(
          "⚠️ No fillable form fields found in this PDF. It may be a flat/scanned form — " +
          "print it, or use a PDF editor to type over it. Nothing to fill here."));
        loaded = { PDFLib: res.PDFLib, doc: res.doc, file: file, controls: [] };
        return;
      }
      var controls = [];
      fields.forEach(function (f) {
        var kind = fieldKind(res.PDFLib, f);
        var name = f.getName();
        var readOnly = false;
        try { readOnly = typeof f.isReadOnly === "function" && f.isReadOnly(); } catch (e) { /* ignore */ }
        var control = null;
        if (kind === "text") {
          var multiline = false;
          try { multiline = typeof f.isMultiline === "function" && f.isMultiline(); } catch (e) { /* ignore */ }
          if (multiline) { control = h.textarea(name, 4); }
          else control = h.input("text", "", name);
          control.value = f.getText() || "";
        } else if (kind === "checkbox") {
          var cb = h.checkbox(name + (readOnly ? " (read-only)" : ""), f.isChecked());
          control = cb.input;
          controls.push({ field: f, kind: kind, el: control, readOnly: readOnly });
          fieldsBox.appendChild(cb.wrap);
          return;
        } else if (kind === "dropdown" || kind === "optionlist") {
          var opts = [["", "— choose —"]].concat(f.getOptions().map(function (o) { return [o, o]; }));
          var selected = [];
          try { selected = f.getSelected() || []; } catch (e) { /* ignore */ }
          control = h.select(opts, selected[0] || "");
        } else if (kind === "radio") {
          var opts2 = [["", "— choose —"]].concat(f.getOptions().map(function (o) { return [o, o]; }));
          var sel = "";
          try { sel = f.getSelected() || ""; } catch (e) { /* ignore */ }
          control = h.select(opts2, sel);
        } else {
          fieldsBox.appendChild(h.note("Field \"" + name + "\" (" + kind + ") can't be filled here and will be left as-is."));
          return;
        }
        if (readOnly) control.disabled = true;
        controls.push({ field: f, kind: kind, el: control, readOnly: readOnly });
        fieldsBox.appendChild(h.field(name + (readOnly ? " (read-only)" : ""), control));
      });
      loaded = { PDFLib: res.PDFLib, doc: res.doc, file: file, controls: controls };
      h.toast(fields.length + " form field(s) found — fill them in below");
    };

    root.append(
      h.note("Pick a fillable PDF and its fields appear below. Fill them in, then download — everything stays in your browser."),
      fieldsBox, flatten.wrap,
      h.actions(h.btn("Fill & download PDF", async function () {
        var file = st.require();
        if (!loaded || loaded.file !== file)
          throw new Error("Still reading the form — wait a moment and try again.");
        if (!loaded.controls.length)
          throw new Error("This PDF has no fillable fields to fill (see the note above).");
        var PDFLib = loaded.PDFLib, doc = loaded.doc;
        var filled = 0;
        loaded.controls.forEach(function (c) {
          if (c.readOnly) return;
          if (c.kind === "text") {
            c.field.setText(c.el.value);
            if (c.el.value.trim()) filled++;
          } else if (c.kind === "checkbox") {
            if (c.el.checked) { c.field.check(); filled++; } else c.field.uncheck();
          } else if (c.kind === "dropdown" || c.kind === "optionlist" || c.kind === "radio") {
            if (c.el.value) { c.field.select(c.el.value); filled++; }
          }
        });
        var form = doc.getForm();
        try {
          var font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
          form.updateFieldAppearances(font);
        } catch (e) { /* non-Latin text etc: keep existing appearances */ }
        if (flatten.input.checked) form.flatten();
        var bytes = await doc.save({ useObjectStreams: true });
        var name = h.baseName(file.name) + "-filled.pdf";
        h.download(pdfBlob(bytes), name);
        doneStats(h, out, name, doc.getPageCount(), file.size, bytes.length,
          filled + " field(s) filled" + (flatten.input.checked ? " and flattened." : "."));
        /* The in-memory doc is now filled/flattened; force a re-pick for another round. */
        loaded = null;
        fieldsBox.innerHTML = "";
        fieldsBox.appendChild(h.note("Done. Choose the PDF again if you want to fill it differently."));
      })), out);
  });
})();
