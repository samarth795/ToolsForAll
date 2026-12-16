/* ToolsForAll — File tools batch 3. All processing happens in the browser;
   files are never uploaded. ZIPs are built locally with JSZip. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function zipLib(h) { return h.loadScript(h.CDN.jszip).then(function () { return window.JSZip; }); }
  function extOf(name) {
    var m = /\.([^.]+)$/.exec(String(name || ""));
    return m ? m[1] : "";
  }
  function stemOf(name) { return extOf(name) ? String(name).slice(0, -(extOf(name).length + 1)) : String(name || ""); }
  function totalSize(files) {
    return files.reduce(function (s, f) { return s + f.size; }, 0);
  }
  function sanitizeName(name) {
    return String(name).replace(/[\\/:*?"<>|]/g, "-").replace(/[\x00-\x1f]/g, "")
      .replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  }
  /* Make names unique within a set: "a.txt", "a (2).txt", "a (3).txt"… */
  function dedupeNames(names) {
    var used = {}, out = [];
    names.forEach(function (name) {
      var candidate = name, n = 2;
      while (used[candidate.toLowerCase()]) {
        var ext = extOf(name);
        candidate = stemOf(name) + " (" + n + ")" + (ext ? "." + ext : "");
        n++;
      }
      used[candidate.toLowerCase()] = true;
      out.push(candidate);
    });
    return out;
  }
  /* Small removable file list (same pattern as the image/PDF modules). */
  function fileList(h, files, render, opts) {
    opts = opts || {};
    var list = h.el("div");
    function draw() {
      list.innerHTML = "";
      files.forEach(function (f, i) {
        var rowEl = h.el("div", "row");
        rowEl.style.alignItems = "center";
        var lab = h.el("div", null, "<strong>" + (i + 1) + ".</strong> " + h.esc(f.name) +
          " <span class='hint'>(" + h.fmtBytes(f.size) + ")</span>");
        lab.style.flex = "1";
        rowEl.appendChild(lab);
        function mkBtn(txt, fn) { var b = h.btn(txt, fn, "ghost"); b.style.padding = "4px 10px"; return b; }
        if (opts.reorder) {
          rowEl.append(
            mkBtn("↑", function () { if (i > 0) { files.splice(i - 1, 0, files.splice(i, 1)[0]); draw(); render(); } }),
            mkBtn("↓", function () { if (i < files.length - 1) { files.splice(i + 1, 0, files.splice(i, 1)[0]); draw(); render(); } })
          );
        }
        rowEl.appendChild(mkBtn("✕", function () { files.splice(i, 1); draw(); render(); }));
        list.appendChild(rowEl);
      });
      if (files.length) {
        list.appendChild(h.note(files.length + (files.length === 1 ? " file" : " files") +
          " · " + h.fmtBytes(totalSize(files)) + " total"));
      }
    }
    return { el: list, draw: draw };
  }

  /* ---------- Bulk File Renamer ---------- */
  R("bulk-file-renamer", function (root, h) {
    var files = [];
    var pattern = h.input("text", "{name}", "{name}-{n:3}");
    var startAt = h.input("number", 1, "1");
    startAt.min = 0; startAt.step = 1;
    var prefix = h.input("text", "", "e.g. holiday-");
    var suffix = h.input("text", "", "e.g. -final");
    var find = h.input("text", "", "Text to find in the name");
    var replace = h.input("text", "", "Replace it with");
    var caseSel = h.select([
      ["none", "Keep case as-is"], ["lower", "lowercase"], ["upper", "UPPERCASE"],
      ["title", "Title Case Each Word"], ["sentence", "Sentence case"]
    ], "none");
    var preview = h.resultBox();
    var out = h.resultBox();

    function applyCase(s) {
      if (caseSel.value === "lower") return s.toLowerCase();
      if (caseSel.value === "upper") return s.toUpperCase();
      if (caseSel.value === "title")
        return s.toLowerCase().replace(/(^|[\s\-_]+)([a-z])/g, function (m, sep, c) { return sep + c.toUpperCase(); });
      if (caseSel.value === "sentence") {
        var low = s.toLowerCase();
        return low.charAt(0).toUpperCase() + low.slice(1);
      }
      return s;
    }

    function newNames() {
      var pat = pattern.value.trim() || "{name}";
      var start = Math.floor(Number(startAt.value));
      if (isNaN(start) || start < 0) start = 1;
      var d = new Date();
      var dateStr = d.getFullYear() + "-" +
        String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      var names = files.map(function (f, i) {
        var ext = extOf(f.name);
        var num = start + i;
        var hasExtToken = /\{ext\}/.test(pat);
        var expanded = pat
          .replace(/\{n:0*(\d+)\}/g, function (m, width) {
            return String(num).padStart(Math.min(Number(width) || 1, 10), "0");
          })
          .replace(/\{n\}/g, String(num))
          .replace(/\{date\}/g, dateStr)
          .replace(/\{name\}/g, stemOf(f.name))
          .replace(/\{ext\}/g, ext);
        /* Split into stem + extension so prefix/suffix/case never touch the extension. */
        var stem, finalExt;
        if (hasExtToken) {
          finalExt = extOf(expanded);
          stem = finalExt ? stemOf(expanded) : expanded;
        } else {
          stem = expanded;
          finalExt = ext;
        }
        if (find.value) stem = stem.split(find.value).join(replace.value);
        stem = applyCase(stem);
        stem = sanitizeName(prefix.value + stem + suffix.value);
        if (!stem) stem = "file-" + num;
        return stem + (finalExt ? "." + finalExt : "");
      });
      return dedupeNames(names);
    }

    function renderPreview() {
      if (!files.length) { preview.hidden = true; return; }
      var names = newNames();
      var changed = names.filter(function (n, i) { return n !== files[i].name; }).length;
      var dupes = names.filter(function (n, i) { return / \(\d+\)(\.[^.]+)?$/.test(n) && n !== files[i].name; }).length;
      var shown = Math.min(files.length, 200);
      var html = "<h3>Preview — " + changed + " of " + files.length + " names will change</h3>" +
        "<div class='table-wrap'><table><thead><tr><th>#</th><th>Current name</th><th>New name</th><th></th></tr></thead><tbody>";
      for (var i = 0; i < shown; i++) {
        html += "<tr><td>" + (i + 1) + "</td><td>" + h.esc(files[i].name) + "</td><td>" +
          h.esc(names[i]) + "</td><td><button type='button' class='btn ghost' data-remove='" + i +
          "' style='padding:2px 10px'>✕</button></td></tr>";
      }
      html += "</tbody></table></div>";
      if (files.length > shown)
        html += "<p class='note'>Showing the first " + shown + " of " + files.length + " files — all of them will be renamed.</p>";
      if (dupes)
        html += "<p class='note'>Some new names clashed, so \" (2)\", \" (3)\"… was added to keep every name unique.</p>";
      h.show(preview, html);
    }
    preview.addEventListener("click", function (e) {
      var idx = e.target && e.target.getAttribute && e.target.getAttribute("data-remove");
      if (idx != null) { files.splice(Number(idx), 1); renderPreview(); }
    });
    [pattern, startAt, prefix, suffix, find, replace].forEach(function (inp) {
      inp.addEventListener("input", renderPreview);
    });
    caseSel.addEventListener("change", renderPreview);

    var drop = h.fileDrop({
      label: "Drop files here or click to choose", multiple: true,
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) { files.push(f); });
        renderPreview();
      }
    });

    root.append(
      h.note("Rename many files at once with a pattern, then download them as a ZIP. " +
        "Pattern tokens: {name} original name · {n} number · {n:3} number padded to 3 digits (001) · " +
        "{date} today (YYYY-MM-DD) · {ext} extension. If you leave {ext} out, the original extension is kept. " +
        "Everything happens in your browser — files are never uploaded."),
      drop,
      h.field("Name pattern", pattern, "Examples: photo-{n:3}  ·  {date}-{name}  ·  invoice-{n}"),
      h.row(h.field("Start numbering at", startAt), h.field("Case", caseSel)),
      h.row(h.field("Prefix (added at the start)", prefix), h.field("Suffix (added before the extension)", suffix)),
      h.row(h.field("Find in name", find), h.field("Replace with", replace)),
      preview,
      h.actions(
        h.btn("Download renamed files (ZIP)", async function () {
          if (!files.length) throw new Error("Add some files first.");
          if (totalSize(files) > 1024 * 1024 * 1024)
            throw new Error("Those files total over 1 GB — too much to zip safely in a browser tab. Rename them in smaller batches.");
          var JSZip = await zipLib(h);
          var names = newNames();
          var zip = new JSZip();
          files.forEach(function (f, i) { zip.file(names[i], f); });
          var blob = await zip.generateAsync({ type: "blob" });
          h.download(blob, "renamed-files.zip");
          h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
            ["Files renamed", files.length], ["ZIP size", h.fmtBytes(blob.size)],
            ["Saved as", "renamed-files.zip"]
          ]) + "<p class='note'>Unzip it to get your files with their new names. Your originals are untouched.</p>");
        }),
        h.btn("Clear file list", function () { files = []; renderPreview(); out.hidden = true; }, "ghost")
      ),
      out
    );
  });

  /* ---------- Duplicate File Finder ---------- */
  R("duplicate-file-finder", function (root, h) {
    var MAX_TOTAL = 500 * 1024 * 1024, MAX_FILES = 1000;
    var files = [];
    var out = h.resultBox();
    var list = fileList(h, files, function () { out.hidden = true; });

    var drop = h.fileDrop({
      label: "Drop files here or click to choose", multiple: true,
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) { files.push(f); });
        list.draw();
      }
    });

    function toHex(buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return b.toString(16).padStart(2, "0");
      }).join("");
    }

    root.append(
      h.note("Find exact copies hiding in a folder of downloads, photos or documents. Each file is " +
        "fingerprinted with SHA-256 and identical fingerprints are grouped together. " +
        "Your files never leave your browser — nothing is uploaded, ever."),
      drop, list.el,
      h.actions(
        h.btn("Find duplicates", async function () {
          if (files.length < 2) throw new Error("Add at least 2 files to compare.");
          if (files.length > MAX_FILES)
            throw new Error("That is over " + MAX_FILES + " files — please check them in smaller batches.");
          if (totalSize(files) > MAX_TOTAL)
            throw new Error("Those files total " + h.fmtBytes(totalSize(files)) +
              " — over the 500 MB in-browser limit. Check a smaller batch at a time.");
          if (!window.crypto || !crypto.subtle)
            throw new Error("This browser does not support the SHA-256 fingerprinting this tool needs. Try a recent Chrome, Edge, Firefox or Safari.");

          /* Only files with the same size can be identical — hash just those. */
          var bySize = {};
          files.forEach(function (f) {
            var key = String(f.size);
            if (!bySize[key]) bySize[key] = [];
            bySize[key].push(f);
          });
          var candidates = [];
          Object.keys(bySize).forEach(function (key) {
            if (bySize[key].length > 1) candidates = candidates.concat(bySize[key]);
          });

          var byHash = {}, order = [];
          for (var i = 0; i < candidates.length; i++) {
            h.show(out, "<p class='note'>Fingerprinting file " + (i + 1) + " of " + candidates.length +
              " (" + h.esc(candidates[i].name) + ")…</p>");
            var digest = await crypto.subtle.digest("SHA-256", await candidates[i].arrayBuffer());
            var hash = toHex(digest);
            if (!byHash[hash]) { byHash[hash] = []; order.push(hash); }
            byHash[hash].push(candidates[i]);
          }

          var groups = order.map(function (hash) { return { hash: hash, files: byHash[hash] }; })
            .filter(function (g) { return g.files.length > 1; })
            .sort(function (a, b) {
              return b.files[0].size * (b.files.length - 1) - a.files[0].size * (a.files.length - 1);
            });

          if (!groups.length) {
            h.show(out, "<h3>✅ No duplicates found</h3>" + h.statsRow([
              ["Files checked", files.length], ["Total size", h.fmtBytes(totalSize(files))]
            ]) + "<p class='note'>Every file you added is unique — nothing to clean up here.</p>");
            return;
          }

          var extraCopies = 0, wasted = 0, rows = [];
          groups.forEach(function (g, gi) {
            extraCopies += g.files.length - 1;
            wasted += g.files[0].size * (g.files.length - 1);
            g.files.forEach(function (f, fi) {
              rows.push([
                "Group " + (gi + 1),
                f.name + (fi === 0 ? "  (keep this one)" : "  (extra copy)"),
                h.fmtBytes(f.size),
                g.hash.slice(0, 12) + "…"
              ]);
            });
          });

          h.show(out, "<h3>🔍 " + groups.length + (groups.length === 1 ? " duplicate group" : " duplicate groups") + " found</h3>" +
            h.statsRow([
              ["Files checked", files.length],
              ["Extra copies", extraCopies],
              ["Space you can reclaim", h.fmtBytes(wasted)]
            ]) +
            h.table(["Group", "File", "Size", "SHA-256 fingerprint"], rows) +
            "<p class='note'>Files in the same group are byte-for-byte identical, even if their names differ. " +
            "Deleting the extra copies frees about " + h.fmtBytes(wasted) + ". This tool only reports — it never deletes anything.</p>");
        }),
        h.btn("Clear file list", function () { files.length = 0; list.draw(); out.hidden = true; }, "ghost")
      ),
      out
    );
  });

  /* ---------- Split / Join File ---------- */
  R("split-join-file", function (root, h) {
    var mode = h.select([["split", "Split one big file into parts"], ["join", "Join parts back into the original"]], "split");
    var out = h.resultBox();

    /* ----- split ----- */
    var splitFile = null;
    var splitInfo = h.resultBox();
    var partSize = h.input("number", 10, "10");
    partSize.min = 0.01; partSize.step = "any";
    var splitDrop = h.fileDrop({
      label: "Drop the big file here or click to choose",
      onFiles: function (files) {
        splitFile = files[0];
        h.show(splitInfo, h.statsRow([
          ["File", splitFile.name], ["Size", h.fmtBytes(splitFile.size)]
        ]));
      }
    });
    var splitBox = h.el("div");
    splitBox.append(
      splitDrop, splitInfo,
      h.field("Size of each part (MB)", partSize,
        "For example 10 makes 10 MB parts — handy for email or upload limits. Decimals like 0.5 work too."),
      h.actions(h.btn("Split & download ZIP of parts", async function () {
        if (!splitFile) throw new Error("Choose the file you want to split first.");
        var mb = Number(partSize.value);
        if (!mb || mb <= 0) throw new Error("Enter a part size in MB, for example 10.");
        var partBytes = Math.max(1024, Math.floor(mb * 1024 * 1024));
        var count = Math.ceil(splitFile.size / partBytes);
        if (count < 2)
          throw new Error("\"" + splitFile.name + "\" is " + h.fmtBytes(splitFile.size) +
            " — already smaller than one " + mb + " MB part, so there is nothing to split. Choose a smaller part size.");
        if (count > 999)
          throw new Error("That would make " + count + " parts — too many. Choose a bigger part size (999 parts max).");
        if (splitFile.size > 2 * 1024 * 1024 * 1024)
          throw new Error("That file is over 2 GB — too big to split safely in a browser tab.");

        var JSZip = await zipLib(h);
        var zip = new JSZip();
        var partNames = [];
        for (var i = 0; i < count; i++) {
          var partName = splitFile.name + ".part" + String(i + 1).padStart(3, "0");
          partNames.push(partName);
          zip.file(partName, splitFile.slice(i * partBytes, Math.min(splitFile.size, (i + 1) * partBytes)));
        }
        zip.file("README.txt",
          "Split file: " + splitFile.name + "\r\n" +
          "Original size: " + splitFile.size + " bytes (" + h.fmtBytes(splitFile.size) + ")\r\n" +
          "Parts: " + count + " × up to " + mb + " MB\r\n" +
          "Split on: " + new Date().toLocaleString("en-IN") + " with ToolsForAll\r\n\r\n" +
          "To rebuild the original file:\r\n" +
          "1. Keep ALL of these part files together:\r\n" +
          partNames.map(function (n) { return "   - " + n; }).join("\r\n") + "\r\n" +
          "2. Open the Split / Join File tool on ToolsForAll, choose \"Join parts\",\r\n" +
          "   add every .part file, and download the rebuilt original.\r\n" +
          "Missing even one part means the file cannot be rebuilt.\r\n");
        var blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
        var zipName = stemOf(splitFile.name) + "-parts.zip";
        h.download(blob, zipName);
        h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
          ["Saved as", zipName], ["Parts", count],
          ["Each part", "up to " + mb + " MB"], ["Original size", h.fmtBytes(splitFile.size)]
        ]) + "<p class='note'>The ZIP contains " + count + " .part files plus a README. " +
          "Send or store all the parts together — every one is needed to rebuild the original.</p>");
      }))
    );

    /* ----- join ----- */
    var partFiles = [];
    var joinList = h.el("div");
    function partNumber(name) {
      var m = /\.part(\d+)$/i.exec(name);
      return m ? Number(m[1]) : null;
    }
    function sortedParts() {
      return partFiles.slice().sort(function (a, b) {
        var na = partNumber(a.name), nb = partNumber(b.name);
        if (na != null && nb != null) return na - nb;
        return a.name.localeCompare(b.name, undefined, { numeric: true });
      });
    }
    function renderJoinList() {
      joinList.innerHTML = "";
      if (!partFiles.length) return;
      var sorted = sortedParts();
      var rows = sorted.map(function (f, i) {
        var n = partNumber(f.name);
        return [String(i + 1), f.name, n == null ? "—" : "Part " + n, h.fmtBytes(f.size)];
      });
      var wrap = h.el("div", null,
        "<h3>Parts in join order</h3>" + h.table(["#", "File", "Part", "Size"], rows) +
        "<p class='note'>" + partFiles.length + " parts · " + h.fmtBytes(totalSize(partFiles)) +
        " total when joined.</p>");
      joinList.appendChild(wrap);
    }
    var joinDrop = h.fileDrop({
      label: "Drop all the .part files here or click to choose", multiple: true,
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) { partFiles.push(f); });
        renderJoinList();
      }
    });
    var joinBox = h.el("div");
    joinBox.hidden = true;
    joinBox.append(
      joinDrop, joinList,
      h.actions(
        h.btn("Join & download original", function () {
          if (partFiles.length < 2) throw new Error("Add at least 2 part files to join.");
          var sorted = sortedParts();
          var numbered = sorted.map(function (f) { return partNumber(f.name); });
          if (numbered.every(function (n) { return n != null; })) {
            var seen = {}, missing = [];
            numbered.forEach(function (n) {
              if (seen[n]) throw new Error("Part " + n + " was added twice. Remove the duplicate and try again.");
              seen[n] = true;
            });
            for (var n = 1; n <= Math.max.apply(null, numbered); n++) {
              if (!seen[n]) missing.push(n);
            }
            if (missing.length)
              throw new Error("Missing part" + (missing.length === 1 ? "" : "s") + " " + missing.join(", ") +
                " — every part is needed to rebuild the file. Add the missing part(s) and try again.");
            if (!seen[1]) throw new Error("Part 1 is missing — the file cannot be rebuilt without it.");
          }
          var firstBase = sorted[0].name.replace(/\.part\d+$/i, "");
          var sameBase = sorted.every(function (f) {
            return f.name.replace(/\.part\d+$/i, "") === firstBase;
          });
          var outName = sanitizeName(sameBase && firstBase ? firstBase : "joined-file") || "joined-file";
          var blob = new Blob(sorted, { type: "application/octet-stream" });
          h.download(blob, outName);
          h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
            ["Saved as", outName], ["Parts joined", sorted.length],
            ["Rebuilt size", h.fmtBytes(blob.size)]
          ]) + "<p class='note'>If the rebuilt file will not open, a part may be damaged or from a different split — " +
            "re-download the parts and join again.</p>");
        }),
        h.btn("Clear part list", function () { partFiles = []; renderJoinList(); out.hidden = true; }, "ghost")
      )
    );

    mode.addEventListener("change", function () {
      splitBox.hidden = mode.value !== "split";
      joinBox.hidden = mode.value !== "join";
      out.hidden = true;
    });

    root.append(
      h.note("Split a big file into smaller parts for email or upload limits, or join .part files " +
        "back into the original. Splitting and joining happen in your browser — nothing is uploaded."),
      h.field("What do you want to do?", mode),
      splitBox, joinBox, out
    );
  });

  /* ---------- Text File Merger ---------- */
  R("text-file-merger", function (root, h) {
    var MAX_TOTAL = 100 * 1024 * 1024;
    var files = [];
    var separator = h.select([
      ["blank", "Blank line between files"],
      ["line", "Line of dashes (---) between files"],
      ["equals", "Line of equals (===) between files"],
      ["newline", "Just a new line"],
      ["none", "Nothing — join directly"]
    ], "blank");
    var headings = h.checkbox("Add each file's name as a heading", true);
    var out = h.resultBox();
    var mergedText = "";
    var list = fileList(h, files, function () { out.hidden = true; }, { reorder: true });

    function isTextFile(f) {
      return /\.(txt|md|markdown|csv|log|text)$/i.test(f.name) ||
        /^text\//.test(f.type) || f.type === "application/csv";
    }
    var drop = h.fileDrop({
      label: "Drop .txt / .md / .csv files here or click to choose", multiple: true,
      accept: ".txt,.md,.markdown,.csv,.log,text/plain,text/markdown,text/csv",
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) {
          if (!isTextFile(f))
            throw new Error("\"" + f.name + "\" does not look like a text file. This tool merges .txt, .md and .csv files.");
          files.push(f);
        });
        list.draw();
      }
    });

    var sepText = {
      blank: "\n\n", line: "\n\n---\n\n", equals: "\n\n====================\n\n",
      newline: "\n", none: ""
    };

    root.append(
      h.note("Combine several text, Markdown or CSV files into one — class notes, log files, exported lists. " +
        "Use the ↑ ↓ buttons to set the order. Files are read in your browser only; nothing is uploaded."),
      drop, list.el,
      h.field("Separator between files", separator),
      headings.wrap,
      h.actions(h.btn("Merge files", async function () {
        if (files.length < 2) throw new Error("Add at least 2 text files to merge.");
        if (totalSize(files) > MAX_TOTAL)
          throw new Error("Those files total " + h.fmtBytes(totalSize(files)) +
            " — over the 100 MB in-browser limit for merging text.");
        var parts = [];
        for (var i = 0; i < files.length; i++) {
          var text = await h.readText(files[i]);
          text = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\s+$/, "");
          parts.push(headings.input.checked
            ? "===== " + files[i].name + " =====\n\n" + text
            : text);
        }
        mergedText = parts.join(sepText[separator.value]) + "\n";
        var lines = mergedText.split("\n").length - 1;
        var previewText = mergedText.length > 20000
          ? mergedText.slice(0, 20000) + "\n… (preview trimmed — the download has everything)"
          : mergedText;
        h.show(out, "<h3>✅ Merged " + files.length + " files</h3>" + h.statsRow([
          ["Files", files.length],
          ["Lines", h.fmtNum(lines)],
          ["Characters", h.fmtNum(mergedText.length)],
          ["Size", h.fmtBytes(new Blob([mergedText]).size)]
        ]) + "<pre>" + h.esc(previewText) + "</pre>");
        out.appendChild(h.actions(
          h.btn("Download merged.txt", function () {
            if (!mergedText) throw new Error("Merge the files first.");
            h.downloadText(mergedText, "merged.txt");
          }),
          h.copyBtn(function () {
            if (!mergedText) throw new Error("Merge the files first.");
            return mergedText;
          }, "Copy merged text")
        ));
      })),
      out
    );
  });
})();
