/* ToolsForAll — Batch 8 PDF tools.
   PDF → Word/tables-to-Excel and retrieval-only "chat with PDF".
   Text is extracted in the browser with pdf.js; files are never uploaded.
   Network calls: pinned pdf.js / JSZip / SheetJS CDNs via h.loadScript,
   plus the optional pinned transformers.js module + MiniLM weights for
   embeddings (downloaded once, cached) with a labelled TF-IDF fallback. */
(function () {
  "use strict";
  var R = window.TFA.register;
  var TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";

  function isPdf(f) { return /\.pdf$/i.test(f.name) || f.type === "application/pdf"; }
  function ensureJs(h) {
    return h.loadScript(h.CDN.pdfJs).then(function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = h.CDN.pdfJsWorker;
      return window.pdfjsLib;
    });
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
  function pdfPicker(h, onFile) {
    var state = { file: null };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: "Drop a PDF here or click to choose", accept: "application/pdf,.pdf",
      onFiles: function (files) {
        var f = files[0];
        if (!isPdf(f)) throw new Error("Please choose a PDF file.");
        state.file = f;
        h.show(info, h.statsRow([["File", f.name], ["Size", h.fmtBytes(f.size)]]));
        if (onFile) onFile(f);
      }
    });
    state.require = function () {
      if (!state.file) throw new Error("Choose a PDF file first.");
      return state.file;
    };
    return { state: state, drop: drop, info: info };
  }
  function tick() { return new Promise(function (res) { setTimeout(res, 30); }); }
  function withTimeout(promise, ms, msg) {
    return Promise.race([promise, new Promise(function (_, rej) {
      setTimeout(function () { rej(new Error(msg)); }, ms);
    })]);
  }
  var transformersPromise = null;
  function loadTransformers() {
    if (!transformersPromise) {
      var dynImport = new Function("u", "return import(u)");
      transformersPromise = dynImport(TRANSFORMERS_URL).then(function (mod) {
        if (mod.env) { mod.env.allowLocalModels = false; mod.env.useBrowserCache = true; }
        return mod;
      });
      transformersPromise.catch(function () { transformersPromise = null; });
    }
    return transformersPromise;
  }

  /* ================= pure logic: lines & tables ================= */
  /* Group pdf.js text items into lines by y-coordinate.
     items: [{str, x, y, width, height}] (PDF coords, y up).
     Returns [{y, text, cells:[string]}] top-to-bottom. Items on a line are
     split into cells where the horizontal gap is wide (> ~1.6 char widths
     or > 14pt), which is how table columns show up in a text layer. */
  function groupLines(items) {
    var clean = items.filter(function (it) { return it && typeof it.str === "string" && it.str.trim() !== ""; });
    clean.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var lines = [];
    clean.forEach(function (it) {
      var tol = Math.max(2, (it.height || 10) * 0.55);
      var line = null;
      for (var i = lines.length - 1; i >= 0 && i >= lines.length - 4; i--) {
        if (Math.abs(lines[i].y - it.y) <= tol) { line = lines[i]; break; }
      }
      if (!line) { line = { y: it.y, items: [] }; lines.push(line); }
      line.items.push(it);
    });
    return lines.map(function (line) {
      var its = line.items.slice().sort(function (a, b) { return a.x - b.x; });
      var cells = [], cur = "", prevEnd = null, prevH = 10;
      its.forEach(function (it) {
        var gap = prevEnd == null ? 0 : it.x - prevEnd;
        var threshold = Math.max(14, prevH * 1.6);
        if (prevEnd != null && gap > threshold) { cells.push(cur.trim()); cur = it.str; }
        else if (prevEnd != null && gap > prevH * 0.18 && !/\s$/.test(cur) && !/^\s/.test(it.str)) cur += " " + it.str;
        else cur += it.str;
        prevEnd = it.x + (it.width || 0);
        prevH = it.height || prevH;
      });
      if (cur.trim()) cells.push(cur.trim());
      cells = cells.filter(Boolean);
      return { y: line.y, text: cells.join("  "), cells: cells };
    }).filter(function (l) { return l.text; });
  }
  /* Table-like rows: lines with 2+ cells. Consecutive such lines form a
     table block; single stray rows are kept only if they look tabular
     (3+ cells). Returns array of row-arrays padded to equal width. */
  function detectTables(pagesLines) {
    var tables = [];
    pagesLines.forEach(function (lines) {
      var block = [];
      function flush() {
        if (block.length >= 2 || (block.length === 1 && block[0].length >= 3)) tables.push(block);
        block = [];
      }
      lines.forEach(function (l) {
        if (l.cells.length >= 2) block.push(l.cells.slice());
        else flush();
      });
      flush();
    });
    return tables.map(function (rows) {
      var width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
      return rows.map(function (r) {
        var out = r.slice();
        while (out.length < width) out.push("");
        return out.map(cellValue);
      });
    });
  }
  /* Numbers (incl. Indian commas, ₹, %) become real numbers for Excel. */
  function cellValue(s) {
    var t = String(s).trim();
    var m = t.match(/^[₹$]?\s*(-?[\d,]+(?:\.\d+)?)\s*(%)?$/);
    if (m && /\d/.test(m[1])) {
      var n = parseFloat(m[1].replace(/,/g, ""));
      if (isFinite(n)) return m[2] ? n / 100 : n;
    }
    return t;
  }

  /* ================= pure logic: DOCX (OOXML) ================= */
  function xmlEsc(s) {
    return String(s == null ? "" : s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  }
  /* pagesLines: [[{text}], ...] -> word/document.xml string. */
  function buildDocumentXml(pagesLines) {
    var body = [];
    pagesLines.forEach(function (lines, pi) {
      if (pi > 0) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      lines.forEach(function (l) {
        body.push('<w:p><w:r><w:t xml:space="preserve">' + xmlEsc(l.text) + "</w:t></w:r></w:p>");
      });
    });
    if (!body.length) body.push("<w:p/>");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      "<w:body>" + body.join("") +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>' +
      "</w:body></w:document>";
  }
  var DOCX_CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    "</Types>";
  var DOCX_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    "</Relationships>";

  /* ================= pure logic: chunking + TF-IDF ================= */
  function chunkPages(pagesText, size, overlap) {
    size = size || 600; overlap = overlap == null ? 100 : overlap;
    var chunks = [];
    pagesText.forEach(function (text, pi) {
      var clean = String(text || "").replace(/\s+/g, " ").trim();
      if (!clean) return;
      var start = 0;
      while (start < clean.length) {
        var end = Math.min(clean.length, start + size);
        if (end < clean.length) {
          var cut = clean.lastIndexOf(". ", end);
          if (cut > start + size * 0.5) end = cut + 1;
        }
        chunks.push({ text: clean.slice(start, end).trim(), page: pi + 1 });
        if (end >= clean.length) break;
        start = Math.max(start + 1, end - overlap);
      }
    });
    return chunks;
  }
  var STOP = {};
  ("the a an and or of to in is are was were for on with as by at from this that it be " +
   "has have had not but what which who whom when where why how do does did can could " +
   "should would will shall may might i you he she we they me him her us them my your his its our their")
    .split(" ").forEach(function (w) { STOP[w] = 1; });
  function tokenize(s) {
    return String(s || "").toLowerCase().match(/[a-z0-9][a-z0-9\-]*/g) || [];
  }
  function termFreq(tokens) {
    var tf = {}, total = 0;
    tokens.forEach(function (t) {
      if (STOP[t] || t.length < 2) return;
      tf[t] = (tf[t] || 0) + 1; total++;
    });
    Object.keys(tf).forEach(function (t) { tf[t] = tf[t] / Math.max(1, total); });
    return tf;
  }
  /* Rank chunks against a query by TF-IDF cosine. chunks: [{text, page}].
     Returns [{chunk, score}] best first, score 0..1. */
  function tfidfRank(chunks, query, topN) {
    var docs = chunks.map(function (c) { return termFreq(tokenize(c.text)); });
    var df = {};
    docs.forEach(function (tf) {
      Object.keys(tf).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
    });
    var N = Math.max(1, chunks.length);
    function vec(tf) {
      var v = {}, norm = 0;
      Object.keys(tf).forEach(function (t) {
        var idf = Math.log(1 + N / (1 + (df[t] || 0)));
        v[t] = tf[t] * idf; norm += v[t] * v[t];
      });
      norm = Math.sqrt(norm) || 1;
      Object.keys(v).forEach(function (t) { v[t] /= norm; });
      return v;
    }
    var qv = vec(termFreq(tokenize(query)));
    var scored = chunks.map(function (c, i) {
      var dv = vec(docs[i]), dot = 0;
      Object.keys(qv).forEach(function (t) { if (dv[t]) dot += qv[t] * dv[t]; });
      return { chunk: c, index: i, score: dot };
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    return scored.slice(0, topN || 5);
  }
  function cosine(a, b) {
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return dot / ((Math.sqrt(na) || 1) * (Math.sqrt(nb) || 1));
  }

  /* Extract per-page lines + text with pdf.js. */
  async function extractPdf(h, file, onProgress) {
    var pdf = await openJs(h, file);
    var pagesLines = [], pagesText = [];
    for (var p = 1; p <= pdf.numPages; p++) {
      var page = await pdf.getPage(p);
      var tc = await page.getTextContent();
      var items = tc.items.filter(function (it) { return "str" in it; }).map(function (it) {
        return {
          str: it.str, x: it.transform[4], y: it.transform[5],
          width: it.width || 0, height: Math.hypot(it.transform[0], it.transform[1]) || it.height || 10
        };
      });
      var lines = groupLines(items);
      pagesLines.push(lines);
      pagesText.push(lines.map(function (l) { return l.text; }).join("\n"));
      if (onProgress) onProgress(p, pdf.numPages);
    }
    return { numPages: pdf.numPages, pagesLines: pagesLines, pagesText: pagesText };
  }

  /* ================= 4. PDF to Word + tables to Excel ================= */
  R("pdf-to-word-tables-excel", function (root, h) {
    var state = { extracted: null, tables: [] };
    var pick = pdfPicker(h, function () { state.extracted = null; out.hidden = true; });
    var out = h.resultBox();
    var preview = h.textarea("Extracted text preview will appear here…", 12);
    preview.readOnly = true;

    var extractBtn = h.btn("Extract text & tables", async function () {
      var file = pick.state.require();
      var done = h.busy(extractBtn, "Reading PDF…");
      try {
        state.extracted = await extractPdf(h, file, function (p, total) {
          extractBtn.textContent = "Reading page " + p + " of " + total + "…";
        });
      } finally { done(); }
      var ex = state.extracted;
      var totalLines = ex.pagesLines.reduce(function (n, ls) { return n + ls.length; }, 0);
      if (!totalLines)
        throw new Error("No text found in this PDF. It is probably a scanned image — convert pages to JPG and use the OCR (Image to Text) tool instead.");
      state.tables = detectTables(ex.pagesLines);
      var tableRows = state.tables.reduce(function (n, t) { return n + t.length; }, 0);
      preview.value = ex.pagesText.map(function (t, i) {
        return "— Page " + (i + 1) + " —\n" + t;
      }).join("\n\n").slice(0, 20000);
      h.show(out, h.statsRow([
        ["Pages", ex.numPages], ["Text lines", totalLines],
        ["Table blocks found", state.tables.length], ["Table rows", tableRows]
      ]) + (state.tables.length
        ? "<p>Table-like rows (several columns on one line) were detected and will go into the Excel file, numbers converted to real numbers.</p>"
        : "<p>No table-like rows detected — the Excel download will contain the plain text lines instead.</p>"));
      out.appendChild(h.actions(
        h.btn("Download Word (.docx)", async function () {
          await h.loadScript(h.CDN.jszip);
          var zip = new window.JSZip();
          zip.file("[Content_Types].xml", DOCX_CONTENT_TYPES);
          zip.folder("_rels").file(".rels", DOCX_RELS);
          zip.folder("word").file("document.xml", buildDocumentXml(state.extracted.pagesLines));
          var blob = await zip.generateAsync({
            type: "blob",
            mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          });
          h.download(blob, h.baseName(pick.state.file.name) + ".docx");
        }),
        h.btn("Download tables (.xlsx)", async function () {
          await h.loadScript(h.CDN.xlsx);
          var XLSX = window.XLSX;
          var wb = XLSX.utils.book_new();
          if (state.tables.length) {
            state.tables.forEach(function (rows, i) {
              XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows),
                ("Table " + (i + 1)).slice(0, 31));
            });
          }
          var textRows = [];
          state.extracted.pagesLines.forEach(function (lines, pi) {
            lines.forEach(function (l) { textRows.push([pi + 1, l.text]); });
          });
          XLSX.utils.book_append_sheet(wb,
            XLSX.utils.aoa_to_sheet([["Page", "Text"]].concat(textRows)), "All text");
          var buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
          h.download(new Blob([buf], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          }), h.baseName(pick.state.file.name) + "-tables.xlsx");
        }, "ghost"),
        h.copyBtn(function () { return preview.value; }, "Copy preview text")
      ));
    });

    root.append(
      h.note("Best for text-based PDFs (reports, invoices, statements, e-books). Text is grouped into lines by position and written to a real .docx; rows with several columns are detected as tables and exported to Excel. Honest limit: original layout, fonts, images and column formatting are NOT preserved — think “editable text + table values”, not a visual clone. Scanned PDFs have no text layer and need OCR first. Nothing is uploaded."),
      pick.drop, pick.info,
      h.actions(extractBtn),
      h.field("Preview (first pages)", preview),
      out
    );
  });

  /* ================= 5. Chat with PDF (retrieval only) ================= */
  R("chat-with-pdf", function (root, h) {
    var state = { chunks: [], embeddings: null, embedder: null, mode: "", pages: 0, lastAnswer: "" };
    var pick = pdfPicker(h, function () {
      state.chunks = []; state.embeddings = null; state.mode = ""; out.hidden = true;
    });
    var out = h.resultBox();
    var status = h.resultBox();
    var qIn = h.input("text", "", "Ask a question about this PDF…");
    var samples = ["What is this document about?", "What are the key dates mentioned?",
      "Summarise the main points", "What amounts or prices are mentioned?"];

    var indexBtn = h.btn("Read & index PDF", async function () {
      var file = pick.state.require();
      var done = h.busy(indexBtn, "Extracting text…");
      try {
        var ex = await extractPdf(h, file, function (p, total) {
          indexBtn.textContent = "Reading page " + p + " of " + total + "…";
        });
        state.pages = ex.numPages;
        state.chunks = chunkPages(ex.pagesText, 600, 100);
        if (!state.chunks.length)
          throw new Error("No text found in this PDF. It is probably a scanned image — OCR it first, then come back.");
        state.embeddings = null; state.embedder = null;
        if (state.chunks.length <= 300) {
          indexBtn.textContent = "Trying on-device embeddings model…";
          try {
            var mod = await withTimeout(loadTransformers(), 30000, "model library timed out");
            var embedder = await withTimeout(
              mod.pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", { quantized: true }),
              120000, "model download timed out");
            indexBtn.textContent = "Embedding " + state.chunks.length + " passages…";
            var texts = state.chunks.map(function (c) { return c.text; });
            var tensor = await withTimeout(
              embedder(texts, { pooling: "mean", normalize: true }), 180000, "embedding timed out");
            var dims = tensor.dims, dim = dims[dims.length - 1];
            if (!tensor.data || tensor.data.length !== state.chunks.length * dim)
              throw new Error("unexpected embedding output");
            state.embeddings = [];
            for (var i = 0; i < state.chunks.length; i++)
              state.embeddings.push(tensor.data.subarray(i * dim, (i + 1) * dim));
            state.embedder = embedder;
            state.mode = "Semantic embeddings (MiniLM, on-device)";
          } catch (e) {
            state.mode = "TF-IDF keyword ranking (embeddings model unavailable: " +
              (e && e.message ? e.message : e) + ")";
          }
        } else {
          state.mode = "TF-IDF keyword ranking (document too large for in-browser embeddings)";
        }
      } finally { done(); }
      h.show(status, h.statsRow([
        ["Pages", state.pages], ["Passages indexed", state.chunks.length], ["Search mode", state.mode]
      ]) + "<p>Now ask a question below. Answers are the most relevant passages from the PDF itself, with page numbers — nothing is generated or invented.</p>");
    });

    async function ask() {
      if (!state.chunks.length) throw new Error("Read & index the PDF first.");
      var q = qIn.value.trim();
      if (!q) throw new Error("Type a question first.");
      var results;
      if (state.embeddings && state.embedder) {
        var qt = await state.embedder(q, { pooling: "mean", normalize: true });
        var qv = qt.data;
        results = state.chunks.map(function (c, i) {
          return { chunk: c, index: i, score: cosine(qv, state.embeddings[i]) };
        }).sort(function (a, b) { return b.score - a.score; }).slice(0, 5);
      } else {
        results = tfidfRank(state.chunks, q, 5);
      }
      results = results.filter(function (r) { return r.score > 0.01; });
      if (!results.length) {
        h.show(out, "<p>No passage in this PDF matches that question. Try different words — retrieval can only find what is actually in the document.</p>");
        state.lastAnswer = "";
        return;
      }
      state.lastAnswer = "Q: " + q + "\n\n" + results.map(function (r, i) {
        return (i + 1) + ". (Page " + r.chunk.page + ", relevance " + Math.round(r.score * 100) + "%) " + r.chunk.text;
      }).join("\n\n");
      h.show(out, "<h3>Most relevant passages</h3>" + results.map(function (r, i) {
        return "<p><strong>" + (i + 1) + ". Page " + r.chunk.page + "</strong> · relevance " +
          Math.round(r.score * 100) + "%<br>" + h.esc(r.chunk.text) + "</p>";
      }).join(""));
      out.appendChild(h.actions(h.copyBtn(function () {
        if (!state.lastAnswer) throw new Error("Ask a question first.");
        return state.lastAnswer;
      }, "Copy answer")));
    }
    var askBtn = h.btn("Ask", ask);
    qIn.addEventListener("keydown", function (e) {
      if (e.key === "Enter") askBtn.click();
    });
    var sampleRow = h.actions.apply(null, samples.map(function (s) {
      return h.btn(s, function () { qIn.value = s; qIn.focus(); }, "ghost");
    }));

    root.append(
      h.note("Retrieval-only Q&A: your question is matched against passages from the PDF and the best-matching passages are shown with page numbers. There is no generative AI writing answers, so it cannot hallucinate — but it also cannot summarise beyond what the passages say. Semantic search uses the MiniLM embeddings model on-device (downloads once, tens of MB, then cached); if it cannot load, labelled TF-IDF keyword ranking is used. The PDF itself is never uploaded."),
      pick.drop, pick.info,
      h.actions(indexBtn),
      status,
      h.field("Your question", qIn),
      sampleRow,
      h.actions(askBtn),
      out
    );
  });

  window.TFABatch8Pdf = {
    groupLines: groupLines,
    detectTables: detectTables,
    cellValue: cellValue,
    xmlEsc: xmlEsc,
    buildDocumentXml: buildDocumentXml,
    chunkPages: chunkPages,
    tokenize: tokenize,
    tfidfRank: tfidfRank,
    cosine: cosine
  };
})();
