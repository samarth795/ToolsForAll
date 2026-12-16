/* ToolsForAll — PDF tools batch 3. All processing happens in the browser (pdf-lib). */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function ensureLib(h) { return h.loadScript(h.CDN.pdfLib).then(function () { return window.PDFLib; }); }
  function isPdf(file) { return /\.pdf$/i.test(file.name) || file.type === "application/pdf"; }

  /* Page sizes in PDF points (1 pt = 1/72 inch), portrait width x height. */
  var PAGE_SIZES = {
    a4: { label: "A4", w: 595.28, h: 841.89 },
    a5: { label: "A5", w: 419.53, h: 595.28 },
    letter: { label: "Letter", w: 612, h: 792 },
    legal: { label: "Legal", w: 612, h: 1008 }
  };

  /* ---------- Blank PDF Maker ---------- */
  R("blank-pdf-maker", function (root, h) {
    var count = h.input("number", 10, "Number of pages");
    count.min = 1; count.max = 500; count.step = 1;
    var size = h.select([
      ["a4", "A4 (210 × 297 mm)"], ["a5", "A5 (148 × 210 mm)"],
      ["letter", "Letter (8.5 × 11 in)"], ["legal", "Legal (8.5 × 14 in)"]
    ], "a4");
    var orient = h.select([["portrait", "Portrait"], ["landscape", "Landscape"]], "portrait");
    var bg = h.select([
      ["none", "Plain blank"], ["ruled", "Ruled lines (notebook)"],
      ["grid", "Grid (graph paper)"], ["dots", "Dot grid (bullet journal)"]
    ], "none");
    var spacing = h.select([
      ["18", "Narrow spacing"], ["24", "Medium spacing"], ["32", "Wide spacing"]
    ], "24");
    var out = h.resultBox();

    function syncSpacing() { spacing.disabled = bg.value === "none"; }
    bg.addEventListener("change", syncSpacing);
    syncSpacing();

    root.append(
      h.note("Create a blank PDF for printing, handwriting practice, sketching or as a notebook — " +
        "optionally with ruled lines, a grid or a dot grid drawn on every page. Made in your browser; nothing is uploaded."),
      h.row(h.field("Pages", count), h.field("Page size", size)),
      h.row(h.field("Orientation", orient), h.field("Background", bg)),
      h.field("Line / dot spacing", spacing, "Only used when a background pattern is chosen."),
      h.actions(h.btn("Create & download PDF", async function () {
        var pages = Math.floor(Number(count.value));
        if (!pages || pages < 1) throw new Error("Enter how many pages you want (at least 1).");
        if (pages > 500) throw new Error("That is a lot of pages — please keep it to 500 or fewer.");
        var spec = PAGE_SIZES[size.value] || PAGE_SIZES.a4;
        var w = spec.w, ph = spec.h;
        if (orient.value === "landscape") { var t = w; w = ph; ph = t; }
        var step = Number(spacing.value) || 24;
        var margin = 36;

        var PDFLib = await ensureLib(h);
        var doc = await PDFLib.PDFDocument.create();
        doc.setTitle("Blank " + spec.label + " PDF (" + pages + (pages === 1 ? " page" : " pages") + ")");
        doc.setProducer("ToolsForAll");
        var lineColor = PDFLib.rgb(0.72, 0.8, 0.88);
        var dotColor = PDFLib.rgb(0.55, 0.65, 0.75);

        for (var i = 0; i < pages; i++) {
          var page = doc.addPage([w, ph]);
          if (bg.value === "ruled" || bg.value === "grid") {
            for (var y = margin; y <= ph - margin + 0.5; y += step) {
              page.drawLine({
                start: { x: margin, y: y }, end: { x: w - margin, y: y },
                thickness: 0.6, color: lineColor
              });
            }
          }
          if (bg.value === "grid") {
            for (var x = margin; x <= w - margin + 0.5; x += step) {
              page.drawLine({
                start: { x: x, y: margin }, end: { x: x, y: ph - margin },
                thickness: 0.6, color: lineColor
              });
            }
          }
          if (bg.value === "dots") {
            for (var dy = margin; dy <= ph - margin + 0.5; dy += step) {
              for (var dx = margin; dx <= w - margin + 0.5; dx += step) {
                page.drawCircle({ x: dx, y: dy, size: 1.1, color: dotColor });
              }
            }
          }
        }

        var bytes = await doc.save({ useObjectStreams: true });
        var bgName = bg.value === "none" ? "blank" : bg.value;
        var name = bgName + "-" + size.value + "-" + orient.value + "-" + pages +
          (pages === 1 ? "page" : "pages") + ".pdf";
        h.download(new Blob([bytes], { type: "application/pdf" }), name);
        h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
          ["Saved as", name], ["Pages", pages],
          ["Page size", spec.label + " " + orient.value],
          ["Background", bg.options[bg.selectedIndex].text],
          ["File size", h.fmtBytes(bytes.length)]
        ]));
      })),
      out
    );
  });

  /* ---------- PDF Page Counter ---------- */
  function nearestSizeName(w, ph) {
    var keys = Object.keys(PAGE_SIZES);
    for (var i = 0; i < keys.length; i++) {
      var s = PAGE_SIZES[keys[i]];
      if (Math.abs(w - s.w) <= 3 && Math.abs(ph - s.h) <= 3) return s.label;
      if (Math.abs(w - s.h) <= 3 && Math.abs(ph - s.w) <= 3) return s.label + " landscape";
    }
    return "Custom";
  }
  function ptToMm(pt) { return (pt * 25.4 / 72).toFixed(1); }

  R("pdf-page-counter", function (root, h) {
    var out = h.resultBox();

    async function analyse(file) {
      if (!isPdf(file)) throw new Error("Please choose a PDF file.");
      var PDFLib = await ensureLib(h);
      var bytes = await h.readBuffer(file);
      var doc;
      try {
        doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
      } catch (e) {
        if (/encrypt/i.test(String((e && e.message) || e)))
          throw new Error("\"" + file.name + "\" is password-protected, so its pages cannot be counted here. " +
            "Unlock it first with the Unlock PDF tool, then try again.");
        throw new Error("Could not open \"" + file.name + "\". It may be damaged, incomplete, or not a real PDF.");
      }

      var pages = doc.getPages();
      if (!pages.length) throw new Error("\"" + file.name + "\" opened but contains no pages.");

      /* Group pages that share the same size, keeping page ranges readable. */
      var groups = [], byKey = {};
      pages.forEach(function (page, idx) {
        var sz = page.getSize();
        var w = Math.round(sz.width * 10) / 10, ph = Math.round(sz.height * 10) / 10;
        var key = w + "x" + ph;
        if (!byKey[key]) {
          byKey[key] = { w: w, h: ph, count: 0, first: idx + 1, last: idx + 1 };
          groups.push(byKey[key]);
        }
        byKey[key].count++;
        byKey[key].last = idx + 1;
      });

      var rows = groups.map(function (g) {
        var range = g.count === 1 ? "Page " + g.first
          : (g.last - g.first + 1 === g.count ? "Pages " + g.first + "–" + g.last : g.count + " pages");
        return [
          range,
          nearestSizeName(g.w, g.h),
          g.w.toFixed(1) + " × " + g.h.toFixed(1) + " pt",
          ptToMm(g.w) + " × " + ptToMm(g.h) + " mm",
          g.w > g.h ? "Landscape" : g.w < g.h ? "Portrait" : "Square"
        ];
      });

      var meta = [];
      function addMeta(label, value) {
        if (value == null) return;
        var s = value instanceof Date ? value.toLocaleString("en-IN") : String(value).trim();
        if (s) meta.push([label, s]);
      }
      try {
        addMeta("Title", doc.getTitle());
        addMeta("Author", doc.getAuthor());
        addMeta("Subject", doc.getSubject());
        addMeta("Keywords", doc.getKeywords());
        addMeta("Creator", doc.getCreator());
        addMeta("Producer", doc.getProducer());
        addMeta("Created", doc.getCreationDate());
        addMeta("Modified", doc.getModificationDate());
      } catch (e) { /* metadata is best-effort; page info above still stands */ }

      var html = "<h3>📄 " + h.esc(file.name) + "</h3>" + h.statsRow([
        ["Pages", pages.length],
        ["File size", h.fmtBytes(file.size)],
        ["Avg. per page", h.fmtBytes(Math.round(file.size / pages.length))],
        ["Page sizes", groups.length === 1 ? "All the same" : groups.length + " different sizes"]
      ]) + "<h3>Page sizes</h3>" +
        h.table(["Pages", "Looks like", "Size (points)", "Size (mm)", "Orientation"], rows);
      if (meta.length) {
        html += "<h3>Document info</h3>" + h.table(["Field", "Value"], meta);
      } else {
        html += "<p class='note'>This PDF has no title/author metadata saved in it.</p>";
      }
      html += "<p class='note'>Counted in your browser — the file was not uploaded anywhere.</p>";
      h.show(out, html);
    }

    var drop = h.fileDrop({
      label: "Drop a PDF here or click to choose", accept: "application/pdf,.pdf",
      onFiles: function (files) { return analyse(files[0]); }
    });
    root.append(
      h.note("Instantly count the pages in a PDF and see each page size and the document's " +
        "title/author info — handy before printing or uploading to a form with a page limit."),
      drop, out
    );
  });
})();
