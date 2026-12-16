/* ToolsForAll — File tools batch 2. Everything is processed in the browser; nothing is uploaded. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function safeName(name, fallback) {
    var base = String(name || "").replace(/\\/g, "/").split("/").pop() || "";
    base = base.replace(/[<>:"|?*\u0000-\u001f]/g, "_").replace(/^\.+/, "").trim();
    return base || fallback || "file";
  }
  function dedupeName(name, used) {
    if (!used[name.toLowerCase()]) { used[name.toLowerCase()] = 1; return name; }
    var dot = name.lastIndexOf(".");
    var stem = dot > 0 ? name.slice(0, dot) : name;
    var ext = dot > 0 ? name.slice(dot) : "";
    var i = 2, candidate;
    do { candidate = stem + " (" + i + ")" + ext; i++; } while (used[candidate.toLowerCase()]);
    used[candidate.toLowerCase()] = 1;
    return candidate;
  }
  function zipLib(h) { return h.loadScript(h.CDN.jszip).then(function () { return window.JSZip; }); }

  /* ---------------- zip-maker ---------------- */
  R("zip-maker", function (root, h) {
    var files = [];
    var listBox = h.resultBox(), box = h.resultBox();
    var zipName = h.input("text", "archive", "ZIP file name");
    var level = h.select([
      ["6", "Normal compression (recommended)"], ["1", "Fastest (larger ZIP)"],
      ["9", "Maximum compression (slower)"], ["0", "No compression (store only)"]
    ], "6");

    function renderList() {
      if (!files.length) { listBox.hidden = true; box.hidden = true; return; }
      var total = files.reduce(function (s, f) { return s + f.size; }, 0);
      listBox.innerHTML = "";
      listBox.hidden = false;
      var head = h.el("h3", null, "Files to zip (" + files.length + " · " + h.esc(h.fmtBytes(total)) + ")");
      listBox.appendChild(head);
      files.forEach(function (f, idx) {
        var rowEl = h.el("div");
        rowEl.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid var(--line,#e5e7eb)";
        var label = h.el("span");
        label.textContent = "📄 " + f.name + "  ·  " + h.fmtBytes(f.size);
        label.style.overflowWrap = "anywhere";
        var remove = h.btn("Remove", function () { files.splice(idx, 1); renderList(); }, "ghost");
        rowEl.append(label, remove);
        listBox.appendChild(rowEl);
      });
    }
    root.append(
      h.fileDrop({
        label: "Drop files here or click to choose (you can add more in batches)",
        multiple: true,
        onFiles: function (picked) {
          var total = files.concat(picked).reduce(function (s, f) { return s + f.size; }, 0);
          if (files.length + picked.length > 500) throw new Error("Maximum 500 files in one ZIP here. Split them into smaller batches.");
          if (total > 250 * 1024 * 1024) throw new Error("Total size is over 250 MB — too large to zip safely in a browser tab. Split it into smaller ZIPs.");
          files = files.concat(picked);
          renderList();
          h.toast(picked.length + " file(s) added");
        }
      }),
      listBox,
      h.row(h.field("ZIP file name", zipName), h.field("Compression", level)),
      h.actions(
        h.btn("Create & download ZIP", async function () {
          if (!files.length) throw new Error("Add at least one file first.");
          var JSZip = await zipLib(h);
          var zip = new JSZip(), used = {}, renamed = 0;
          var original = 0;
          files.forEach(function (f) {
            var name = safeName(f.name, "file");
            var unique = dedupeName(name, used);
            if (unique !== name) renamed++;
            zip.file(unique, f);
            original += f.size;
          });
          var lvl = +level.value;
          var blob = await zip.generateAsync(
            lvl === 0
              ? { type: "blob", compression: "STORE" }
              : { type: "blob", compression: "DEFLATE", compressionOptions: { level: lvl } },
            function (meta) {
              h.show(box, "<p class='note'>Zipping… " + Math.round(meta.percent) + "%</p>");
            }
          );
          var name = safeName(zipName.value.trim() || "archive", "archive").replace(/\.zip$/i, "") + ".zip";
          h.download(blob, name);
          var saved = original ? Math.max(0, Math.round((1 - blob.size / original) * 100)) : 0;
          h.show(box, "<h3>✅ " + h.esc(name) + " downloaded</h3>" + h.statsRow([
            ["Files inside", files.length],
            ["Original size", h.fmtBytes(original)],
            ["ZIP size", h.fmtBytes(blob.size)],
            ["Space saved", saved + "%"]
          ]) + (renamed ? "<p class='note'>" + renamed + " duplicate file name(s) were renamed inside the ZIP (e.g. “photo (2).jpg”) so nothing was overwritten.</p>" : ""));
        }),
        h.btn("Clear all", function () { files = []; renderList(); }, "ghost")
      ),
      box,
      h.note("Photos, videos and already-compressed files (JPG, MP4, ZIP, PDF) barely shrink further — documents and text compress the most. Files never leave your device.")
    );
  });

  /* ---------------- unzip-extractor ---------------- */
  R("unzip-extractor", function (root, h) {
    var box = h.resultBox(), listBox = h.resultBox();
    var entries = [], zipBase = "extracted";

    function entrySize(entry) {
      var d = entry && entry._data;
      return d && typeof d.uncompressedSize === "number" ? d.uncompressedSize : null;
    }
    root.append(
      h.fileDrop({
        label: "Drop a .zip file here or click to choose",
        accept: ".zip,application/zip,application/x-zip-compressed",
        onFiles: async function (picked) {
          var file = picked[0];
          if (!/\.zip$/i.test(file.name) && file.type.indexOf("zip") === -1) {
            throw new Error("That does not look like a ZIP file. Choose a file ending in .zip (RAR/7z are not supported).");
          }
          if (file.size > 250 * 1024 * 1024) throw new Error("That ZIP is over 250 MB — too large to extract safely in a browser tab.");
          h.show(box, "<p class='note'>Reading " + h.esc(file.name) + "…</p>");
          var JSZip = await zipLib(h);
          var zip;
          try {
            zip = await JSZip.loadAsync(file);
          } catch (e) {
            throw new Error("Could not open that ZIP — it may be corrupted, password-protected, or not really a ZIP file.");
          }
          var all = Object.keys(zip.files).map(function (k) { return zip.files[k]; });
          entries = all.filter(function (e) { return !e.dir; });
          var folders = all.length - entries.length;
          if (!entries.length) throw new Error("That ZIP contains no files (only empty folders).");
          if (entries.length > 1000) throw new Error("That ZIP has " + entries.length + " files — over the 1,000-file limit here. Extract it with your computer's built-in tool instead.");
          var total = 0, known = true;
          entries.forEach(function (e) {
            var s = entrySize(e);
            if (s == null) known = false; else total += s;
          });
          if (known && total > 500 * 1024 * 1024) {
            throw new Error("Files inside add up to " + h.fmtBytes(total) + " uncompressed — over the 500 MB safety limit for browser extraction.");
          }
          zipBase = h.baseName(file.name) || "extracted";
          h.show(box, "<h3>📦 " + h.esc(file.name) + "</h3>" + h.statsRow([
            ["Files inside", entries.length],
            ["Folders", folders],
            ["Uncompressed size", known ? h.fmtBytes(total) : "—"],
            ["ZIP size", h.fmtBytes(file.size)]
          ]));
          listBox.innerHTML = "";
          listBox.hidden = false;
          var head = h.el("h3", null, "Download files individually");
          listBox.appendChild(head);
          entries.forEach(function (entry) {
            var rowEl = h.el("div");
            rowEl.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid var(--line,#e5e7eb)";
            var s = entrySize(entry);
            var label = h.el("span");
            label.textContent = "📄 " + entry.name + (s != null ? "  ·  " + h.fmtBytes(s) : "");
            label.style.overflowWrap = "anywhere";
            var dl = h.btn("Download", async function () {
              if (s != null && s > 200 * 1024 * 1024) throw new Error("That single file is " + h.fmtBytes(s) + " — over the 200 MB per-file browser limit.");
              var blob;
              try { blob = await entry.async("blob"); }
              catch (e) { throw new Error("Could not extract “" + entry.name + "” — it may be password-protected or corrupted."); }
              /* Basename only: a crafted name like ../../x can never escape the download folder. */
              h.download(blob, safeName(entry.name, "file"));
            }, "ghost");
            rowEl.append(label, dl);
            listBox.appendChild(rowEl);
          });
          var allBtn = h.btn("Download all as one ZIP (clean file names)", async function () {
            var JSZip2 = await zipLib(h);
            var out = new JSZip2(), used = {};
            for (var i = 0; i < entries.length; i++) {
              var blob;
              try { blob = await entries[i].async("blob"); }
              catch (e) { throw new Error("Could not extract “" + entries[i].name + "” — it may be password-protected or corrupted."); }
              out.file(dedupeName(safeName(entries[i].name, "file"), used), blob);
            }
            h.download(await out.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } }),
              safeName(zipBase, "extracted") + "-extracted.zip");
          });
          var wrap = h.actions(allBtn);
          wrap.style.marginTop = "14px";
          listBox.appendChild(wrap);
        }
      }),
      box, listBox,
      h.note("Safety: folder paths inside the ZIP are stripped before downloading, so a malicious ZIP cannot place files outside your downloads folder. Password-protected ZIPs cannot be opened here. Nothing is uploaded.")
    );
  });

  /* ---------------- epub-to-pdf ---------------- */
  R("epub-to-pdf", function (root, h) {
    var box = h.resultBox();

    function resolvePath(baseDir, href) {
      var clean = decodeURIComponent(String(href || "").split("#")[0]);
      var parts = (baseDir ? baseDir.split("/") : []).concat(clean.split("/"));
      var out = [];
      parts.forEach(function (p) {
        if (!p || p === ".") return;
        if (p === "..") out.pop(); else out.push(p);
      });
      return out.join("/");
    }
    function xmlText(doc, localName) {
      var els = doc.getElementsByTagName("*");
      for (var i = 0; i < els.length; i++) {
        var ln = els[i].localName || els[i].tagName.split(":").pop();
        if (ln === localName && els[i].textContent.trim()) return els[i].textContent.trim();
      }
      return "";
    }
    function chapterBlocks(html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      Array.prototype.slice.call(doc.querySelectorAll("script,style,nav,svg,img")).forEach(function (n) { n.remove(); });
      var title = "";
      var hEl = doc.querySelector("h1,h2,h3");
      if (hEl) title = hEl.textContent.replace(/\s+/g, " ").trim();
      if (!title && doc.title) title = doc.title.trim();
      var blocks = [];
      var nodes = doc.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,td");
      Array.prototype.slice.call(nodes).forEach(function (n) {
        /* Skip containers whose block children will be picked up separately. */
        if (n.querySelector("p,li,blockquote")) return;
        var t = n.textContent.replace(/[ \t]+/g, " ").trim();
        if (t) blocks.push({ text: t, heading: /^H[1-6]$/.test(n.tagName) });
      });
      if (!blocks.length && doc.body) {
        doc.body.textContent.split(/\n+/).forEach(function (line) {
          var t = line.replace(/\s+/g, " ").trim();
          if (t) blocks.push({ text: t, heading: false });
        });
      }
      return { title: title, blocks: blocks };
    }
    /* pdf-lib standard fonts only support WinAnsi — map common punctuation, replace the rest. */
    function winAnsi(t) {
      var map = {
        "‘": "'", "’": "'", "‚": ",", "“": '"', "”": '"', "„": '"',
        "–": "-", "—": "-", "…": "...", "•": "-", " ": " ",
        "′": "'", "″": '"', "₹": "Rs. ", "✓": "-", "→": "->", "←": "<-"
      };
      return String(t).split("").map(function (c) {
        if (map[c]) return map[c];
        var code = c.charCodeAt(0);
        if (code === 9) return " ";
        if (code < 32) return "";
        if (code <= 126) return c;
        if (code >= 160 && code <= 255) return c; /* Latin-1 letters etc. */
        return "?";
      }).join("");
    }

    root.append(
      h.fileDrop({
        label: "Drop an .epub ebook here or click to choose",
        accept: ".epub,application/epub+zip",
        onFiles: async function (picked) {
          var file = picked[0];
          if (!/\.epub$/i.test(file.name)) throw new Error("Choose an .epub file. Other ebook formats (MOBI, AZW) are not supported.");
          if (file.size > 100 * 1024 * 1024) throw new Error("That EPUB is over 100 MB — too large to convert safely in a browser tab.");
          h.show(box, "<p class='note'>Opening ebook…</p>");
          var JSZip = await zipLib(h);
          var zip;
          try { zip = await JSZip.loadAsync(file); }
          catch (e) { throw new Error("Could not open that EPUB — it may be corrupted or DRM-protected."); }

          var opfPath = "";
          var container = zip.file("META-INF/container.xml");
          if (container) {
            var cDoc = new DOMParser().parseFromString(await container.async("text"), "application/xml");
            var rootfile = cDoc.getElementsByTagName("rootfile")[0];
            if (rootfile) opfPath = rootfile.getAttribute("full-path") || "";
          }
          if (!opfPath || !zip.file(opfPath)) {
            var opfNames = Object.keys(zip.files).filter(function (n) { return /\.opf$/i.test(n); });
            if (!opfNames.length) throw new Error("This EPUB has no package file (.opf) — it may be corrupted or DRM-protected.");
            opfPath = opfNames[0];
          }
          var opfDir = opfPath.indexOf("/") >= 0 ? opfPath.slice(0, opfPath.lastIndexOf("/")) : "";
          var opf = new DOMParser().parseFromString(await zip.file(opfPath).async("text"), "application/xml");
          var bookTitle = xmlText(opf, "title") || h.baseName(file.name);
          var author = xmlText(opf, "creator");

          var manifest = {};
          Array.prototype.slice.call(opf.getElementsByTagName("item")).forEach(function (item) {
            manifest[item.getAttribute("id")] = {
              href: item.getAttribute("href") || "",
              type: item.getAttribute("media-type") || ""
            };
          });
          var spine = Array.prototype.slice.call(opf.getElementsByTagName("itemref"))
            .filter(function (r) { return r.getAttribute("linear") !== "no"; })
            .map(function (r) { return manifest[r.getAttribute("idref")]; })
            .filter(function (m) { return m && /html|xml/.test(m.type + m.href); });
          if (!spine.length) throw new Error("No readable chapters were found in this EPUB's spine.");
          if (spine.length > 500) throw new Error("This EPUB has " + spine.length + " chapters — over the 500-chapter limit here.");

          var chapters = [], totalChars = 0, skipped = 0;
          for (var i = 0; i < spine.length; i++) {
            var path = resolvePath(opfDir, spine[i].href);
            var entry = zip.file(path) || zip.file(decodeURIComponent(path));
            if (!entry) { skipped++; continue; }
            var parsed = chapterBlocks(await entry.async("text"));
            if (!parsed.blocks.length) { skipped++; continue; }
            totalChars += parsed.blocks.reduce(function (s, b) { return s + b.text.length; }, 0);
            if (totalChars > 1500000) {
              throw new Error("This book's text is very large (over 1.5 million characters) — too big to typeset reliably in a browser tab.");
            }
            chapters.push(parsed);
            if (i % 10 === 0) h.show(box, "<p class='note'>Reading chapters… " + (i + 1) + " of " + spine.length + "</p>");
          }
          if (!chapters.length) throw new Error("No chapter text could be extracted — this EPUB may be image-only or DRM-protected.");

          h.show(box, "<p class='note'>Typesetting PDF (" + chapters.length + " chapters)…</p>");
          await h.loadScript(h.CDN.pdfLib);
          var PDFLib = window.PDFLib;
          var doc = await PDFLib.PDFDocument.create();
          doc.setTitle(winAnsi(bookTitle));
          if (author) doc.setAuthor(winAnsi(author));
          var font = await doc.embedFont(PDFLib.StandardFonts.TimesRoman);
          var bold = await doc.embedFont(PDFLib.StandardFonts.TimesRomanBold);
          var PW = 595.28, PH = 841.89, M = 56, WIDTH = PW - M * 2;

          function wrap(text, f, size, maxW) {
            var lines = [];
            winAnsi(text).split(/\s+/).filter(Boolean).forEach(function (word) {
              var cur = lines.length ? lines[lines.length - 1] : null;
              var trial = cur ? cur + " " + word : word;
              if (cur && f.widthOfTextAtSize(trial, size) <= maxW) { lines[lines.length - 1] = trial; return; }
              while (f.widthOfTextAtSize(word, size) > maxW && word.length > 1) {
                var cut = word.length - 1;
                while (cut > 1 && f.widthOfTextAtSize(word.slice(0, cut), size) > maxW) cut--;
                lines.push(word.slice(0, cut));
                word = word.slice(cut);
              }
              lines.push(word);
            });
            return lines.length ? lines : [""];
          }

          /* Title page */
          var page = doc.addPage([PW, PH]);
          var y = PH - 220;
          wrap(bookTitle, bold, 26, WIDTH).forEach(function (line) {
            var w = bold.widthOfTextAtSize(line, 26);
            page.drawText(line, { x: (PW - w) / 2, y: y, size: 26, font: bold, color: PDFLib.rgb(0.1, 0.1, 0.15) });
            y -= 34;
          });
          if (author) {
            y -= 16;
            wrap("by " + author, font, 15, WIDTH).forEach(function (line) {
              var w = font.widthOfTextAtSize(line, 15);
              page.drawText(line, { x: (PW - w) / 2, y: y, size: 15, font: font, color: PDFLib.rgb(0.35, 0.35, 0.4) });
              y -= 22;
            });
          }
          var noteLines = wrap("Basic text edition converted with ToolsForAll — original layout, images and styling are not preserved.", font, 10.5, WIDTH - 80);
          y = 120;
          noteLines.forEach(function (line) {
            var w = font.widthOfTextAtSize(line, 10.5);
            page.drawText(line, { x: (PW - w) / 2, y: y, size: 10.5, font: font, color: PDFLib.rgb(0.5, 0.5, 0.55) });
            y -= 15;
          });

          chapters.forEach(function (ch, ci) {
            page = doc.addPage([PW, PH]);
            y = PH - M - 6;
            function ensure(space) {
              if (y - space < M) { page = doc.addPage([PW, PH]); y = PH - M - 6; }
            }
            var heading = ch.title || ("Chapter " + (ci + 1));
            /* Avoid repeating the heading when it is also the first block. */
            var blocks = ch.blocks.slice();
            if (blocks.length && blocks[0].heading &&
                blocks[0].text.toLowerCase() === heading.toLowerCase()) blocks.shift();
            wrap(heading, bold, 17, WIDTH).forEach(function (line) {
              ensure(24);
              page.drawText(line, { x: M, y: y, size: 17, font: bold, color: PDFLib.rgb(0.1, 0.1, 0.15) });
              y -= 24;
            });
            y -= 10;
            blocks.forEach(function (b) {
              var f = b.heading ? bold : font;
              var size = b.heading ? 13.5 : 11.5;
              var leading = b.heading ? 19 : 16.5;
              if (b.heading) y -= 6;
              wrap(b.text, f, size, WIDTH).forEach(function (line) {
                ensure(leading);
                if (line) page.drawText(line, { x: M, y: y, size: size, font: f, color: PDFLib.rgb(0.12, 0.12, 0.14) });
                y -= leading;
              });
              y -= b.heading ? 4 : 7;
            });
          });

          var bytes = await doc.save();
          var outName = safeName(h.baseName(file.name), "book") + ".pdf";
          h.download(new Blob([bytes], { type: "application/pdf" }), outName);
          h.show(box, "<h3>✅ " + h.esc(outName) + " downloaded</h3>" + h.statsRow([
            ["Book", bookTitle],
            ["Chapters", chapters.length],
            ["PDF pages", doc.getPageCount()],
            ["Words (approx.)", h.fmtNum(Math.round(totalChars / 5.5), 0)]
          ]) + (skipped ? "<p class='note'>" + skipped + " spine item(s) had no extractable text and were skipped.</p>" : ""));
        }
      }),
      box,
      h.note("Honest note: this makes a clean, basic text edition — chapter text in reading order with a title page. Original layout, images, fonts and styling are not preserved, and characters outside Latin scripts (e.g. Devanagari, Chinese) cannot be typeset with the built-in PDF fonts and appear as “?”. DRM-protected ebooks cannot be converted. Your book never leaves your device.")
    );
  });

  /* ---------------- docx-to-txt ---------------- */
  R("docx-to-txt", function (root, h) {
    var out = h.textarea("Extracted text will appear here…", 12);
    out.readOnly = true;
    var box = h.resultBox(), outName = "document.txt";
    root.append(
      h.fileDrop({
        label: "Drop a Word .docx file here or click to choose",
        accept: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        onFiles: async function (picked) {
          var file = picked[0];
          if (/\.doc$/i.test(file.name)) throw new Error("That is an old .doc file. Open it in Word and Save As .docx first, then convert here.");
          if (!/\.docx$/i.test(file.name)) throw new Error("Choose a Word .docx file.");
          if (file.size > 50 * 1024 * 1024) throw new Error("That document is over 50 MB — too large to convert safely in a browser tab.");
          h.show(box, "<p class='note'>Reading " + h.esc(file.name) + "…</p>");
          await h.loadScript(h.CDN.mammoth);
          var result;
          try {
            result = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
          } catch (e) {
            throw new Error("Could not read that .docx — it may be corrupted or password-protected.");
          }
          var text = (result.value || "").replace(/\n{3,}/g, "\n\n").trim();
          if (!text) throw new Error("No text was found in that document (it may contain only images).");
          out.value = text;
          outName = safeName(h.baseName(file.name), "document") + ".txt";
          var warnings = (result.messages || []).length;
          h.show(box, h.statsRow([
            ["Words", h.fmtNum(text.split(/\s+/).length, 0)],
            ["Characters", h.fmtNum(text.length, 0)],
            ["Lines", h.fmtNum(text.split("\n").length, 0)],
            ["File", file.name]
          ]) + (warnings ? "<p class='note'>" + warnings + " formatting element(s) could not be represented as plain text and were simplified.</p>" : ""));
        }
      }),
      h.field("Plain text", out),
      h.actions(
        h.copyBtn(function () { if (!out.value) throw new Error("Convert a .docx file first."); return out.value; }, "Copy text"),
        h.btn("Download .txt", function () {
          if (!out.value) throw new Error("Convert a .docx file first.");
          h.downloadText(out.value, outName);
        }, "ghost")
      ),
      box,
      h.note("Only the words are kept — fonts, colours, tables layout and images are dropped, which is exactly what plain text is for. Your document is never uploaded.")
    );
  });

  /* ---------------- txt-to-docx ---------------- */
  R("txt-to-docx", function (root, h) {
    var title = h.input("text", "", "Optional title / heading (shown bold at the top)");
    var inp = h.textarea("Type or paste your text here. Blank line = new paragraph…", 12);
    inp.value = "This document was created with ToolsForAll.\n\nType or paste any text, give it a title if you like, choose a font and size, and download a real Word .docx file that opens in Microsoft Word, Google Docs and LibreOffice.\n\nEach line becomes a paragraph, so lists and notes keep their shape.";
    var fontSel = h.select([
      ["Calibri", "Calibri"], ["Arial", "Arial"], ["Times New Roman", "Times New Roman"],
      ["Georgia", "Georgia"], ["Verdana", "Verdana"], ["Courier New", "Courier New"]
    ], "Calibri");
    var sizeSel = h.select([
      ["11", "11 pt"], ["12", "12 pt (standard)"], ["14", "14 pt"], ["16", "16 pt"], ["10", "10 pt"]
    ], "12");
    var box = h.resultBox();

    function xmlEsc(s) {
      return String(s)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
    }
    function paragraph(text, opts) {
      opts = opts || {};
      var sz = Math.round((opts.size || 12) * 2); /* half-points */
      var pPr = "<w:pPr>";
      if (opts.align) pPr += "<w:jc w:val=\"" + opts.align + "\"/>";
      pPr += "<w:spacing w:after=\"" + (opts.after != null ? opts.after : 160) +
        "\" w:line=\"276\" w:lineRule=\"auto\"/></w:pPr>";
      if (!text) return "<w:p>" + pPr + "</w:p>";
      var rPr = "<w:rPr><w:rFonts w:ascii=\"" + xmlEsc(fontSel.value) + "\" w:hAnsi=\"" + xmlEsc(fontSel.value) +
        "\" w:cs=\"" + xmlEsc(fontSel.value) + "\"/>" +
        (opts.bold ? "<w:b/><w:bCs/>" : "") +
        "<w:sz w:val=\"" + sz + "\"/><w:szCs w:val=\"" + sz + "\"/></w:rPr>";
      return "<w:p>" + pPr + "<w:r>" + rPr +
        "<w:t xml:space=\"preserve\">" + xmlEsc(text.replace(/\t/g, "    ")) + "</w:t></w:r></w:p>";
    }

    root.append(
      h.fileDrop({
        label: "Optional: drop a .txt file to load its text",
        accept: ".txt,text/plain",
        onFiles: async function (picked) {
          var file = picked[0];
          if (file.size > 5 * 1024 * 1024) throw new Error("That text file is over 5 MB — paste a smaller portion instead.");
          inp.value = await file.text();
          if (!title.value) title.value = h.baseName(file.name).replace(/[-_]+/g, " ");
          h.toast("Loaded " + file.name);
        }
      }),
      h.field("Title (optional)", title),
      h.field("Your text", inp),
      h.row(h.field("Font", fontSel), h.field("Font size", sizeSel)),
      h.actions(h.btn("Create & download .docx", async function () {
        var text = inp.value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
        if (!text.trim() && !title.value.trim()) throw new Error("Type some text (or a title) first.");
        if (text.length > 500000) throw new Error("That is over 500,000 characters — split it into smaller documents.");
        var bodySize = +sizeSel.value;
        var paras = [];
        if (title.value.trim()) {
          paras.push(paragraph(title.value.trim(), { size: 20, bold: true, align: "center", after: 320 }));
        }
        text.split("\n").forEach(function (line) {
          paras.push(paragraph(line, { size: bodySize }));
        });

        var contentTypes =
          "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n" +
          "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">" +
          "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>" +
          "<Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
          "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>" +
          "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>" +
          "</Types>";
        var rels =
          "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n" +
          "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
          "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>" +
          "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>" +
          "</Relationships>";
        var now = new Date().toISOString();
        var core =
          "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n" +
          "<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" " +
          "xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" " +
          "xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">" +
          "<dc:title>" + xmlEsc(title.value.trim() || "Document") + "</dc:title>" +
          "<dc:creator>ToolsForAll</dc:creator>" +
          "<dcterms:created xsi:type=\"dcterms:W3CDTF\">" + now + "</dcterms:created>" +
          "<dcterms:modified xsi:type=\"dcterms:W3CDTF\">" + now + "</dcterms:modified>" +
          "</cp:coreProperties>";
        var documentXml =
          "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n" +
          "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">" +
          "<w:body>" + paras.join("") +
          "<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/>" +
          "<w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/>" +
          "<w:cols w:space=\"720\"/><w:docGrid w:linePitch=\"360\"/></w:sectPr>" +
          "</w:body></w:document>";

        var JSZip = await zipLib(h);
        var zip = new JSZip();
        zip.file("[Content_Types].xml", contentTypes);
        zip.file("_rels/.rels", rels);
        zip.file("word/document.xml", documentXml);
        zip.file("docProps/core.xml", core);
        var blob = await zip.generateAsync({
          type: "blob",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          compression: "DEFLATE", compressionOptions: { level: 6 }
        });
        var name = safeName((title.value.trim() || "document").replace(/\s+/g, "-"), "document")
          .replace(/\.docx$/i, "") + ".docx";
        h.download(blob, name);
        var words = text.trim() ? text.trim().split(/\s+/).length : 0;
        h.show(box, "<h3>✅ " + h.esc(name) + " downloaded</h3>" + h.statsRow([
          ["Paragraphs", paras.length],
          ["Words", h.fmtNum(words, 0)],
          ["Font", fontSel.value + " " + bodySize + " pt"],
          ["File size", h.fmtBytes(blob.size)]
        ]));
      })),
      box,
      h.note("Creates a genuine Word document (Office Open XML) in your browser — it opens in Microsoft Word, Google Docs and LibreOffice Writer. A4 page, 2.54 cm margins.")
    );
  });

  /* ---------------- file-size-converter ---------------- */
  R("file-size-converter", function (root, h) {
    var UNITS = [
      ["bit", "bits (b)", 1 / 8],
      ["B", "Bytes (B)", 1],
      ["KB", "Kilobytes (KB) — 1,000 B", 1e3],
      ["MB", "Megabytes (MB) — 1,000 KB", 1e6],
      ["GB", "Gigabytes (GB) — 1,000 MB", 1e9],
      ["TB", "Terabytes (TB) — 1,000 GB", 1e12],
      ["PB", "Petabytes (PB) — 1,000 TB", 1e15],
      ["KiB", "Kibibytes (KiB) — 1,024 B", 1024],
      ["MiB", "Mebibytes (MiB) — 1,024 KiB", 1048576],
      ["GiB", "Gibibytes (GiB) — 1,024 MiB", 1073741824],
      ["TiB", "Tebibytes (TiB) — 1,024 GiB", 1099511627776],
      ["PiB", "Pebibytes (PiB) — 1,024 TiB", 1125899906842624]
    ];
    function factor(code) {
      for (var i = 0; i < UNITS.length; i++) if (UNITS[i][0] === code) return UNITS[i][2];
      return 1;
    }
    function fmtVal(n) {
      if (n === 0) return "0";
      if (!isFinite(n)) return "—";
      var abs = Math.abs(n);
      if (abs >= 0.01 && abs < 1e15) {
        return Number(n.toPrecision(10)).toLocaleString("en-IN", { maximumFractionDigits: 6 });
      }
      return n.toExponential(4).replace("e+", " × 10^").replace("e-", " × 10^-");
    }
    var value = h.input("number", 1); value.min = 0; value.step = "any";
    var from = h.select(UNITS.map(function (u) { return [u[0], u[1]]; }), "GB");
    var to = h.select(UNITS.map(function (u) { return [u[0], u[1]]; }), "MB");
    var box = h.resultBox(), tableBox = h.resultBox();

    function upd() {
      var v = parseFloat(value.value);
      if (value.value === "" || isNaN(v)) {
        h.show(box, "<p class='note'>Enter a size to convert.</p>");
        tableBox.hidden = true;
        return;
      }
      if (v < 0) {
        h.show(box, "<p class='note'>⚠️ File size cannot be negative.</p>");
        tableBox.hidden = true;
        return;
      }
      var bytes = v * factor(from.value);
      var result = bytes / factor(to.value);
      h.show(box,
        "<div style='font-size:24px;font-weight:700'>" + h.esc(fmtVal(v)) + " " + h.esc(from.value) +
        " = " + h.esc(fmtVal(result)) + " " + h.esc(to.value) + "</div>" +
        h.statsRow([
          ["In bytes", fmtVal(bytes) + " B"],
          ["In bits", fmtVal(bytes * 8) + " bits"],
          ["Human readable", bytes >= 1024 ? h.fmtBytes(bytes) : fmtVal(bytes) + " B"]
        ]));
      h.show(tableBox, "<h3>Same size in every unit</h3>" + h.table(
        ["Unit", "Value"],
        UNITS.map(function (u) { return [u[1], fmtVal(bytes / u[2]) + " " + u[0]]; })
      ));
    }
    root.append(
      h.row(h.field("Size", value), h.field("From", from), h.field("To", to)),
      h.actions(h.btn("⇄ Swap units", function () {
        var t = from.value; from.value = to.value; to.value = t; upd();
      }, "ghost")),
      box, tableBox,
      h.note("Storage makers use decimal units (1 KB = 1,000 bytes, 1 GB = 1,000 MB) while Windows reports binary units (1 KiB = 1,024 bytes, 1 GiB = 1,024 MiB) — that is why a “500 GB” drive shows about 465 GiB. Internet speeds are in bits: 100 Mbps ≈ 12.5 MB/s.")
    );
    on([value, from, to], upd);
    upd();
  });
})();
