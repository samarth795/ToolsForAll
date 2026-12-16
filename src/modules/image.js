/* ToolsForAll — Image tools. All processing happens in the browser via canvas. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name); }
  function extFor(mime) { return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg"; }
  function fmtSelect(h, value, includePng) {
    var opts = [["image/jpeg", "JPG"], ["image/webp", "WebP"]];
    if (includePng !== false) opts.splice(1, 0, ["image/png", "PNG"]);
    return h.select(opts, value || "image/jpeg");
  }
  function qualityField(h, value) {
    var q = h.range(10, 100, value || 85);
    var label = h.el("span", "hint", q.value + "%");
    q.addEventListener("input", function () { label.textContent = q.value + "%"; });
    return { input: q, wrap: h.field("Quality", h.row(q, label)) };
  }

  /* Single-image picker with preview. state.loaded = {img,url,w,h,file} */
  function singleImage(root, h, onLoad, label) {
    var state = { loaded: null };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: label || "Drop an image here or click to choose",
      accept: "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif",
      onFiles: async function (files) {
        var f = files[0];
        if (!isImage(f)) throw new Error("Please choose an image file (JPG, PNG, WebP…).");
        var loaded = await h.loadImage(f);
        state.loaded = loaded;
        h.show(info, h.statsRow([
          ["File", f.name], ["Dimensions", loaded.w + " × " + loaded.h + " px"],
          ["Size", h.fmtBytes(f.size)]
        ]));
        var prev = h.el("img", "preview");
        prev.src = loaded.url; prev.alt = "Your image";
        prev.style.maxHeight = "320px";
        info.appendChild(prev);
        if (onLoad) onLoad(loaded);
      }
    });
    root.append(drop, info);
    state.require = function () {
      if (!state.loaded) throw new Error("Choose an image first.");
      return state.loaded;
    };
    return state;
  }

  /* Multi-image picker with reorder/remove list (same pattern as PDF module). */
  function multiImages(root, h, label) {
    var files = [];
    var list = h.el("div");
    function render() {
      list.innerHTML = "";
      files.forEach(function (f, i) {
        var rowEl = h.el("div", "row");
        rowEl.style.alignItems = "center";
        var lab = h.el("div", null, "<strong>" + (i + 1) + ".</strong> " + h.esc(f.name) +
          " <span class='hint'>(" + h.fmtBytes(f.size) + ")</span>");
        lab.style.flex = "1";
        function mkBtn(txt, fn) { var b = h.btn(txt, fn, "ghost"); b.style.padding = "4px 10px"; return b; }
        rowEl.append(lab,
          mkBtn("↑", function () { if (i > 0) { files.splice(i - 1, 0, files.splice(i, 1)[0]); render(); } }),
          mkBtn("↓", function () { if (i < files.length - 1) { files.splice(i + 1, 0, files.splice(i, 1)[0]); render(); } }),
          mkBtn("✕", function () { files.splice(i, 1); render(); }));
        list.appendChild(rowEl);
      });
    }
    var drop = h.fileDrop({
      label: label || "Drop images here or click to choose", multiple: true,
      accept: "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif",
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) {
          if (!isImage(f)) throw new Error("\"" + f.name + "\" is not an image.");
          files.push(f);
        });
        render();
      }
    });
    root.append(drop, list);
    return {
      files: function () { return files; },
      require: function (min) {
        if (files.length < (min || 1)) throw new Error("Add at least " + (min || 1) + " image(s) first.");
        return files;
      },
      loadAll: async function () {
        var out = [];
        for (var i = 0; i < files.length; i++) out.push(await h.loadImage(files[i]));
        return out;
      }
    };
  }

  /* Draw img (or a source rect of it) onto a fresh canvas of w×hh. */
  function drawCanvas(h, img, w, hh, opts) {
    opts = opts || {};
    var c = h.canvas(w, hh), ctx = c.getContext("2d");
    if (opts.bg) { ctx.fillStyle = opts.bg; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.imageSmoothingEnabled = opts.smooth !== false;
    ctx.imageSmoothingQuality = "high";
    if (opts.src) ctx.drawImage(img, opts.src[0], opts.src[1], opts.src[2], opts.src[3], 0, 0, c.width, c.height);
    else ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }
  /* Centre-crop source rect of img matching target aspect. */
  function coverSrc(imgW, imgH, targetW, targetH) {
    var scale = Math.max(targetW / imgW, targetH / imgH);
    var sw = targetW / scale, sh = targetH / scale;
    return [(imgW - sw) / 2, (imgH - sh) / 2, sw, sh];
  }

  /* Show preview + stats + download button for a finished canvas/blob. */
  async function showResult(h, out, canvas, blob, filename, pairs) {
    if (!blob) blob = await h.canvasBlob(canvas, "image/png");
    h.show(out, "<h3>✅ Ready</h3>" + h.statsRow(pairs || []));
    var prev = h.el("img", "preview");
    prev.src = URL.createObjectURL(blob);
    prev.alt = "Result preview";
    prev.style.maxHeight = "420px";
    out.appendChild(prev);
    out.appendChild(h.actions(h.btn("Download " + filename, function () {
      h.download(blob, filename);
    })));
    return blob;
  }

  /* Pad a JPEG to at least minBytes with harmless comment (COM) segments.
     Many govt/exam forms reject files below a minimum KB as well as above a maximum. */
  async function padJpeg(blob, minBytes) {
    if (!minBytes || blob.size >= minBytes || blob.type !== "image/jpeg") return blob;
    var buf = new Uint8Array(await blob.arrayBuffer());
    if (buf[0] !== 0xFF || buf[1] !== 0xD8) return blob;
    var need = minBytes - blob.size, segments = [];
    while (need > 0) {
      var payload = Math.min(Math.max(need - 4, 0), 65531);
      var seg = new Uint8Array(payload + 4);
      seg[0] = 0xFF; seg[1] = 0xFE;
      var len = payload + 2;
      seg[2] = (len >> 8) & 0xFF; seg[3] = len & 0xFF;
      for (var i = 4; i < seg.length; i++) seg[i] = 0x20;
      segments.push(seg);
      need -= seg.length;
    }
    return new Blob([buf.slice(0, 2)].concat(segments, [buf.slice(2)]), { type: "image/jpeg" });
  }

  /* Binary-search JPEG/WebP quality (then scale down if needed) to land
     at or just under targetBytes. opts: {mime, minBytes, fixedSize} */
  async function fitToKB(h, canvas, targetBytes, opts) {
    opts = opts || {};
    var mime = opts.mime || "image/jpeg";
    var work = canvas, scale = 1;
    for (var attempt = 0; attempt < 14; attempt++) {
      var lo = 0.05, hi = 0.98, best = null, bestQ = null;
      for (var i = 0; i < 12; i++) {
        var q = (lo + hi) / 2;
        var blob = await h.canvasBlob(work, mime, q);
        if (blob.size <= targetBytes) { best = blob; bestQ = q; lo = q; }
        else hi = q;
      }
      if (best) {
        /* If even max quality is far under target, prefer the max-quality file. */
        var maxBlob = await h.canvasBlob(work, mime, 0.98);
        if (maxBlob.size <= targetBytes) { best = maxBlob; bestQ = 0.98; }
        best = await padJpeg(best, opts.minBytes || 0);
        return { blob: best, quality: bestQ, canvas: work, scale: scale, under: best.size <= targetBytes };
      }
      if (opts.fixedSize || Math.min(work.width, work.height) <= 40) {
        var smallest = await h.canvasBlob(work, mime, 0.05);
        return { blob: smallest, quality: 0.05, canvas: work, scale: scale, under: false };
      }
      scale *= 0.82;
      work = drawCanvas(h, canvas, Math.round(canvas.width * scale),
        Math.round(canvas.height * scale), { bg: "#ffffff" });
    }
    throw new Error("Could not reach that target size. Try a larger KB value.");
  }
  function kbResultPairs(h, origSize, result, targetKB) {
    var pairs = [["New size", h.fmtBytes(result.blob.size)],
      ["Target", "≤ " + targetKB + " KB"],
      ["Dimensions", result.canvas.width + " × " + result.canvas.height + " px"],
      ["Quality used", Math.round(result.quality * 100) + "%"]];
    if (origSize) pairs.unshift(["Original size", h.fmtBytes(origSize)]);
    if (!result.under) pairs.push(["Warning", "Still above target — image is very detailed"]);
    return pairs;
  }

  /* ---------- Compress Image ---------- */
  R("compress-image", function (root, h) {
    var st = singleImage(root, h);
    var fmt = fmtSelect(h, "image/jpeg");
    var q = qualityField(h, 75);
    var maxW = h.input("number", 0); maxW.min = 0;
    var out = h.resultBox();
    root.append(h.row(h.field("Output format", fmt), h.field("Max width px (0 = keep)", maxW)),
      q.wrap,
      h.note("JPG/WebP shrink a lot with lower quality. PNG is lossless, so quality does not change its size much."),
      h.actions(h.btn("Compress image", async function () {
        var loaded = st.require();
        var w = loaded.w, hh = loaded.h, cap = +maxW.value || 0;
        if (cap > 0 && w > cap) { hh = Math.round(hh * cap / w); w = cap; }
        var c = drawCanvas(h, loaded.img, w, hh,
          { bg: fmt.value === "image/jpeg" ? "#ffffff" : null });
        var blob = await h.canvasBlob(c, fmt.value, (+q.input.value) / 100);
        var saved = loaded.file.size - blob.size;
        var pct = loaded.file.size ? Math.round(saved / loaded.file.size * 100) : 0;
        await showResult(h, out, c, blob,
          h.baseName(loaded.file.name) + "-compressed." + extFor(fmt.value),
          [["Original", h.fmtBytes(loaded.file.size)], ["Compressed", h.fmtBytes(blob.size)],
           ["Saved", saved > 0 ? h.fmtBytes(saved) + " (" + pct + "%)" : "nothing — try lower quality"],
           ["Dimensions", w + " × " + hh + " px"]]);
      })), out);
  });

  /* ---------- Resize Image ---------- */
  R("resize-image", function (root, h) {
    var widthIn = h.input("number", ""); widthIn.min = 1;
    var heightIn = h.input("number", ""); heightIn.min = 1;
    var lock = h.checkbox("Keep aspect ratio", true);
    var st = singleImage(root, h, function (loaded) {
      widthIn.value = loaded.w; heightIn.value = loaded.h;
    });
    widthIn.addEventListener("input", function () {
      if (lock.input.checked && st.loaded && +widthIn.value > 0)
        heightIn.value = Math.max(1, Math.round(st.loaded.h * (+widthIn.value) / st.loaded.w));
    });
    heightIn.addEventListener("input", function () {
      if (lock.input.checked && st.loaded && +heightIn.value > 0)
        widthIn.value = Math.max(1, Math.round(st.loaded.w * (+heightIn.value) / st.loaded.h));
    });
    var pct = h.select([["", "— quick scale —"], ["25", "25%"], ["50", "50%"], ["75", "75%"],
      ["150", "150%"], ["200", "200%"]], "");
    pct.addEventListener("change", function () {
      if (!pct.value || !st.loaded) return;
      widthIn.value = Math.round(st.loaded.w * (+pct.value) / 100);
      heightIn.value = Math.round(st.loaded.h * (+pct.value) / 100);
    });
    var fmt = fmtSelect(h, "image/jpeg");
    var q = qualityField(h, 90);
    var out = h.resultBox();
    root.append(h.row(h.field("Width (px)", widthIn), h.field("Height (px)", heightIn),
        h.field("Quick scale", pct)),
      lock.wrap, h.row(h.field("Output format", fmt)), q.wrap,
      h.actions(h.btn("Resize image", async function () {
        var loaded = st.require();
        var w = Math.round(+widthIn.value), hh = Math.round(+heightIn.value);
        if (!w || !hh || w < 1 || hh < 1) throw new Error("Enter a valid width and height.");
        if (w > 12000 || hh > 12000) throw new Error("Maximum dimension is 12000 px.");
        var c = drawCanvas(h, loaded.img, w, hh,
          { bg: fmt.value === "image/jpeg" ? "#ffffff" : null });
        var blob = await h.canvasBlob(c, fmt.value, (+q.input.value) / 100);
        await showResult(h, out, c, blob,
          h.baseName(loaded.file.name) + "-" + w + "x" + hh + "." + extFor(fmt.value),
          [["Dimensions", w + " × " + hh + " px"], ["Size", h.fmtBytes(blob.size)]]);
      })), out);
  });

  /* ---------- Resize to exact KB / Photo for forms / Signature (shared) ---------- */
  function targetKbTool(cfg) {
    return function (root, h) {
      var st = singleImage(root, h, null, cfg.dropLabel);
      var preset = cfg.presets ? h.select(cfg.presets, cfg.presets[0][0]) : null;
      var widthIn = h.input("number", cfg.defaultW || ""); widthIn.min = 1;
      var heightIn = h.input("number", cfg.defaultH || ""); heightIn.min = 1;
      var targetKB = h.input("number", cfg.defaultKB); targetKB.min = 2;
      var minKB = h.input("number", cfg.defaultMinKB || 0); minKB.min = 0;
      function applyPreset() {
        if (!preset || preset.value === "custom") return;
        var parts = preset.value.split("x");
        widthIn.value = parts[0]; heightIn.value = parts[1];
        if (parts[2]) targetKB.value = parts[2];
        if (parts[3] != null) minKB.value = parts[3];
      }
      if (preset) { preset.addEventListener("change", applyPreset); applyPreset(); }
      var trim = cfg.trim ? h.checkbox("Auto-trim empty white margins first", true) : null;
      var out = h.resultBox();
      if (preset) root.appendChild(h.field(cfg.presetLabel || "Preset", preset));
      root.append(
        h.row(h.field("Width (px)", widthIn), h.field("Height (px)", heightIn)),
        h.row(h.field("Maximum size (KB)", targetKB),
          h.field("Minimum size (KB, 0 = none)", minKB)),
        trim ? trim.wrap : h.note(cfg.note || ""),
        h.actions(h.btn(cfg.button, async function () {
          var loaded = st.require();
          var target = Math.round(+targetKB.value);
          var min = Math.round(+minKB.value || 0);
          if (!target || target < 2) throw new Error("Enter a target size of at least 2 KB.");
          if (min >= target && min > 0) throw new Error("Minimum KB must be smaller than maximum KB.");
          var srcImg = loaded.img, srcW = loaded.w, srcH = loaded.h, srcRect = null;
          if (trim && trim.input.checked) {
            var probe = drawCanvas(h, loaded.img, loaded.w, loaded.h, { bg: "#ffffff" });
            var data = probe.getContext("2d").getImageData(0, 0, probe.width, probe.height).data;
            var minX = probe.width, minY = probe.height, maxX = -1, maxY = -1;
            for (var y = 0; y < probe.height; y++) for (var x = 0; x < probe.width; x++) {
              var p = (y * probe.width + x) * 4;
              if (data[p] < 235 || data[p + 1] < 235 || data[p + 2] < 235) {
                if (x < minX) minX = x; if (x > maxX) maxX = x;
                if (y < minY) minY = y; if (y > maxY) maxY = y;
              }
            }
            if (maxX >= 0) {
              var pad = 6;
              minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
              maxX = Math.min(probe.width - 1, maxX + pad);
              maxY = Math.min(probe.height - 1, maxY + pad);
              srcRect = [minX, minY, maxX - minX + 1, maxY - minY + 1];
              srcW = srcRect[2]; srcH = srcRect[3];
            }
          }
          var w = Math.round(+widthIn.value), hh = Math.round(+heightIn.value);
          var fixed = !!(w && hh);
          if (!fixed) { w = srcW; hh = srcH; }
          if (w > 8000 || hh > 8000) throw new Error("Maximum dimension is 8000 px.");
          var canvas;
          if (fixed && cfg.cover) {
            var cover = coverSrc(srcW, srcH, w, hh);
            if (srcRect) cover = [srcRect[0] + cover[0], srcRect[1] + cover[1], cover[2], cover[3]];
            canvas = drawCanvas(h, srcImg, w, hh, { bg: "#ffffff", src: cover });
          } else if (srcRect) {
            canvas = drawCanvas(h, srcImg, w, hh, { bg: "#ffffff", src: srcRect });
          } else {
            canvas = drawCanvas(h, srcImg, w, hh, { bg: "#ffffff" });
          }
          var result = await fitToKB(h, canvas, target * 1024,
            { mime: "image/jpeg", minBytes: min * 1024, fixedSize: fixed });
          var pairs = kbResultPairs(h, loaded.file.size, result, target);
          if (min > 0) pairs.push(["Minimum", min + " KB" +
            (result.blob.size >= min * 1024 ? " ✓" : " (not reached)")]);
          await showResult(h, out, result.canvas, result.blob,
            h.baseName(loaded.file.name) + "-" + target + "kb.jpg", pairs);
        })), out);
    };
  }
  R("resize-image-kb", targetKbTool({
    button: "Resize to target KB", defaultKB: 50, defaultMinKB: 0,
    note: "Leave width/height blank to keep the original dimensions — quality (and size if needed) is adjusted automatically to land just under your target. Set a minimum KB if a form also rejects files that are too small."
  }));
  R("photo-resize-form", targetKbTool({
    button: "Resize photo for form", defaultKB: 50, defaultMinKB: 20, cover: true,
    dropLabel: "Drop your photo here or click to choose",
    presetLabel: "Form photo preset",
    presets: [
      ["200x230x50x20", "Exam form photo — 200 × 230 px, 20–50 KB"],
      ["413x531x100x0", "Passport 3.5 × 4.5 cm @300 DPI — 413 × 531 px, ≤100 KB"],
      ["350x450x50x10", "350 × 450 px, 10–50 KB"],
      ["600x600x200x0", "Square profile — 600 × 600 px, ≤200 KB"],
      ["custom", "Custom size…"]
    ],
    note: "The photo is centre-cropped to the exact dimensions (no stretching), then compressed to fit the KB range."
  }));
  R("signature-resize", targetKbTool({
    button: "Resize signature", defaultKB: 20, defaultMinKB: 10, trim: true,
    dropLabel: "Drop your signature image here or click to choose",
    presetLabel: "Signature preset",
    presets: [
      ["300x100x20x10", "300 × 100 px, 10–20 KB (common)"],
      ["140x60x20x4", "140 × 60 px, 4–20 KB"],
      ["400x150x30x10", "400 × 150 px, 10–30 KB"],
      ["custom", "Custom size…"]
    ],
    note: "White background, exact dimensions, and file size inside your KB range — ready for exam/govt form uploads."
  }));

  /* ---------- Convert Image ---------- */
  R("convert-image", function (root, h) {
    var picker = multiImages(root, h, "Drop images here or click to choose (batch works too)");
    var fmt = fmtSelect(h, "image/png");
    var q = qualityField(h, 92);
    var out = h.resultBox();
    root.append(h.field("Convert to", fmt), q.wrap,
      h.actions(h.btn("Convert", async function () {
        var files = picker.require(1);
        var results = [];
        for (var i = 0; i < files.length; i++) {
          var loaded = await h.loadImage(files[i]);
          var c = drawCanvas(h, loaded.img, loaded.w, loaded.h,
            { bg: fmt.value === "image/jpeg" ? "#ffffff" : null });
          results.push({ name: h.baseName(files[i].name) + "." + extFor(fmt.value),
            blob: await h.canvasBlob(c, fmt.value, (+q.input.value) / 100), canvas: c });
        }
        if (results.length === 1) {
          await showResult(h, out, results[0].canvas, results[0].blob, results[0].name,
            [["Format", extFor(fmt.value).toUpperCase()], ["Size", h.fmtBytes(results[0].blob.size)]]);
        } else {
          await h.loadScript(h.CDN.jszip);
          var zip = new window.JSZip();
          results.forEach(function (r) { zip.file(r.name, r.blob); });
          var blob = await zip.generateAsync({ type: "blob" });
          h.download(blob, "converted-images.zip");
          h.show(out, "<h3>✅ Done — ZIP download started</h3>" + h.statsRow([
            ["Images converted", results.length], ["ZIP size", h.fmtBytes(blob.size)]]));
        }
      })), out);
  });

  /* ---------- HEIC to JPG ---------- */
  R("heic-to-jpg", function (root, h) {
    var files = [];
    var list = h.el("div");
    var drop = h.fileDrop({
      label: "Drop HEIC / HEIF photos here or click to choose", multiple: true,
      accept: ".heic,.heif,image/heic,image/heif",
      onFiles: function (newFiles) {
        newFiles.forEach(function (f) {
          if (!/\.(heic|heif)$/i.test(f.name) && !/heic|heif/.test(f.type))
            throw new Error("\"" + f.name + "\" does not look like a HEIC file.");
          files.push(f);
        });
        list.innerHTML = files.map(function (f, i) {
          return "<div class='row'><div style='flex:1'><strong>" + (i + 1) + ".</strong> " +
            h.esc(f.name) + " <span class='hint'>(" + h.fmtBytes(f.size) + ")</span></div></div>";
        }).join("");
      }
    });
    var q = qualityField(h, 90);
    var out = h.resultBox();
    root.append(drop, list, q.wrap,
      h.note("iPhone photos are converted right here in your browser. Large photos may take a few seconds each."),
      h.actions(h.btn("Convert to JPG", async function () {
        if (!files.length) throw new Error("Choose at least one HEIC photo first.");
        await h.loadScript(h.CDN.heic);
        var results = [];
        for (var i = 0; i < files.length; i++) {
          var converted;
          try {
            converted = await window.heic2any({ blob: files[i], toType: "image/jpeg",
              quality: (+q.input.value) / 100 });
          } catch (e) {
            throw new Error("Could not convert \"" + files[i].name + "\". It may not be a valid HEIC photo.");
          }
          var blob = Array.isArray(converted) ? converted[0] : converted;
          results.push({ name: h.baseName(files[i].name) + ".jpg", blob: blob });
        }
        if (results.length === 1) {
          h.download(results[0].blob, results[0].name);
          h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
            ["Saved as", results[0].name], ["Size", h.fmtBytes(results[0].blob.size)]]));
          var prev = h.el("img", "preview");
          prev.src = URL.createObjectURL(results[0].blob);
          prev.alt = "Converted photo"; prev.style.maxHeight = "420px";
          out.appendChild(prev);
        } else {
          await h.loadScript(h.CDN.jszip);
          var zip = new window.JSZip();
          results.forEach(function (r) { zip.file(r.name, r.blob); });
          var zblob = await zip.generateAsync({ type: "blob" });
          h.download(zblob, "heic-converted.zip");
          h.show(out, "<h3>✅ Done — ZIP download started</h3>" + h.statsRow([
            ["Photos converted", results.length], ["ZIP size", h.fmtBytes(zblob.size)]]));
        }
      })), out);
  });

  /* ---------- Crop Image ---------- */
  R("crop-image", function (root, h) {
    var preview = h.canvas(10, 10);
    preview.className = "draw"; preview.style.maxWidth = "100%"; preview.hidden = true;
    var st = singleImage(root, h, function () { update(); });
    function trimSlider(label) {
      var s = h.range(0, 45, 0);
      var val = h.el("span", "hint", "0%");
      s.addEventListener("input", function () { val.textContent = s.value + "%"; update(); });
      return { input: s, wrap: h.field(label, h.row(s, val)) };
    }
    var left = trimSlider("Trim left"), right = trimSlider("Trim right");
    var top = trimSlider("Trim top"), bottom = trimSlider("Trim bottom");
    var aspect = h.select([["free", "Free (use sliders)"], ["1:1", "Square 1:1"],
      ["4:3", "4:3"], ["3:4", "3:4 portrait"], ["16:9", "16:9 wide"],
      ["9:16", "9:16 story/reel"], ["35:45", "Passport 35:45"]], "free");
    var fmt = fmtSelect(h, "image/jpeg");
    var out = h.resultBox();
    function cropRect(loaded) {
      if (aspect.value !== "free") {
        var parts = aspect.value.split(":");
        return coverSrc(loaded.w, loaded.h, +parts[0], +parts[1]);
      }
      var x = loaded.w * (+left.input.value) / 100;
      var y = loaded.h * (+top.input.value) / 100;
      var w = loaded.w * (1 - (+left.input.value + +right.input.value) / 100);
      var hh = loaded.h * (1 - (+top.input.value + +bottom.input.value) / 100);
      return [x, y, Math.max(1, w), Math.max(1, hh)];
    }
    function update() {
      if (!st.loaded) return;
      var r = cropRect(st.loaded);
      var scale = Math.min(1, 720 / r[2]);
      preview.width = Math.round(r[2] * scale);
      preview.height = Math.round(r[3] * scale);
      preview.hidden = false;
      preview.getContext("2d").drawImage(st.loaded.img, r[0], r[1], r[2], r[3],
        0, 0, preview.width, preview.height);
    }
    aspect.addEventListener("change", update);
    root.append(h.field("Aspect ratio (centre crop)", aspect),
      h.row(left.wrap, right.wrap), h.row(top.wrap, bottom.wrap),
      h.field("Preview", preview), h.field("Output format", fmt),
      h.actions(h.btn("Crop & download-ready", async function () {
        var loaded = st.require();
        var r = cropRect(loaded);
        var w = Math.round(r[2]), hh = Math.round(r[3]);
        var c = drawCanvas(h, loaded.img, w, hh,
          { bg: fmt.value === "image/jpeg" ? "#ffffff" : null, src: r });
        var blob = await h.canvasBlob(c, fmt.value, 0.92);
        await showResult(h, out, c, blob,
          h.baseName(loaded.file.name) + "-cropped." + extFor(fmt.value),
          [["Cropped size", w + " × " + hh + " px"], ["File size", h.fmtBytes(blob.size)]]);
      })), out);
  });

  /* ---------- Rotate & Flip ---------- */
  R("rotate-flip-image", function (root, h) {
    var preview = h.canvas(10, 10);
    preview.className = "draw"; preview.style.maxWidth = "100%"; preview.hidden = true;
    var angle = h.select([["0", "No rotation"], ["90", "90° clockwise"],
      ["180", "180°"], ["270", "270° clockwise"]], "90");
    var custom = h.range(-45, 45, 0);
    var customLabel = h.el("span", "hint", "0°");
    var flipH = h.checkbox("Flip horizontally (mirror)", false);
    var flipV = h.checkbox("Flip vertically", false);
    var st = singleImage(root, h, function () { update(); });
    function render(fullRes) {
      var loaded = st.loaded;
      var deg = (+angle.value) + (+custom.value);
      var rad = deg * Math.PI / 180;
      var cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
      var outW = Math.round(loaded.w * cos + loaded.h * sin);
      var outH = Math.round(loaded.w * sin + loaded.h * cos);
      var scale = fullRes ? 1 : Math.min(1, 720 / Math.max(outW, outH));
      var c = fullRes ? h.canvas(outW, outH)
        : h.canvas(Math.max(1, outW * scale), Math.max(1, outH * scale));
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(rad);
      ctx.scale((flipH.input.checked ? -1 : 1) * scale, (flipV.input.checked ? -1 : 1) * scale);
      ctx.drawImage(loaded.img, -loaded.w / 2, -loaded.h / 2);
      return c;
    }
    function update() {
      if (!st.loaded) return;
      var c = render(false);
      preview.width = c.width; preview.height = c.height; preview.hidden = false;
      preview.getContext("2d").drawImage(c, 0, 0);
    }
    [angle, flipH.input, flipV.input].forEach(function (el) {
      el.addEventListener("change", update);
    });
    custom.addEventListener("input", function () {
      customLabel.textContent = custom.value + "°"; update();
    });
    var fmt = fmtSelect(h, "image/jpeg");
    var out = h.resultBox();
    root.append(h.field("Rotate", angle),
      h.field("Fine-tune angle (straighten)", h.row(custom, customLabel)),
      flipH.wrap, flipV.wrap, h.field("Preview", preview),
      h.field("Output format", fmt),
      h.actions(h.btn("Apply & prepare download", async function () {
        var loaded = st.require();
        var c = render(true);
        var blob = await h.canvasBlob(c, fmt.value, 0.92);
        await showResult(h, out, c, blob,
          h.baseName(loaded.file.name) + "-rotated." + extFor(fmt.value),
          [["Dimensions", c.width + " × " + c.height + " px"], ["Size", h.fmtBytes(blob.size)]]);
      })), out);
  });

  /* ---------- Filter engine: B&W / invert / pixelate / blur / sharpen / border / rounded ---------- */
  function filterTool(cfg) {
    return function (root, h) {
      var preview = h.canvas(10, 10);
      preview.className = "draw"; preview.style.maxWidth = "100%"; preview.hidden = true;
      var controls = cfg.controls(h);
      var current = null, timer = null;
      var st = singleImage(root, h, function () { schedule(); });
      function apply() {
        if (!st.loaded) return;
        current = cfg.apply(h, st.loaded, controls);
        var scale = Math.min(1, 720 / Math.max(current.width, current.height));
        preview.width = Math.max(1, Math.round(current.width * scale));
        preview.height = Math.max(1, Math.round(current.height * scale));
        preview.hidden = false;
        var ctx = preview.getContext("2d");
        ctx.clearRect(0, 0, preview.width, preview.height);
        ctx.drawImage(current, 0, 0, preview.width, preview.height);
      }
      function schedule() {
        clearTimeout(timer);
        timer = setTimeout(function () {
          try { apply(); } catch (e) { h.toast(e.message, true); }
        }, 140);
      }
      controls.watch.forEach(function (el) {
        el.addEventListener("input", schedule);
        el.addEventListener("change", schedule);
      });
      var fmt = fmtSelect(h, cfg.format || "image/jpeg");
      if (cfg.lockFormat) fmt.disabled = true;
      var out = h.resultBox();
      root.append(controls.wrap, h.field("Preview", preview),
        h.field("Output format" + (cfg.lockFormat ? " (PNG keeps transparency)" : ""), fmt),
        h.actions(h.btn(cfg.button, async function () {
          var loaded = st.require();
          if (!current) apply();
          var blob = await h.canvasBlob(current, fmt.value, 0.92);
          await showResult(h, out, current, blob,
            h.baseName(loaded.file.name) + cfg.suffix + "." + extFor(fmt.value),
            [["Dimensions", current.width + " × " + current.height + " px"],
             ["Size", h.fmtBytes(blob.size)]]);
        })), out);
      if (cfg.note) root.appendChild(h.note(cfg.note));
    };
  }
  function sliderControl(h, label, min, max, value, unit) {
    var s = h.range(min, max, value);
    var val = h.el("span", "hint", value + (unit || ""));
    s.addEventListener("input", function () { val.textContent = s.value + (unit || ""); });
    return { input: s, wrap: h.field(label, h.row(s, val)) };
  }
  function pixelTransform(h, loaded, fn) {
    var c = drawCanvas(h, loaded.img, loaded.w, loaded.h, {});
    var ctx = c.getContext("2d");
    var imgData = ctx.getImageData(0, 0, c.width, c.height);
    fn(imgData.data);
    ctx.putImageData(imgData, 0, 0);
    return c;
  }

  R("black-and-white", filterTool({
    button: "Prepare download", suffix: "-bw",
    controls: function (h) {
      var mode = h.select([["gray", "Grayscale (smooth tones)"],
        ["threshold", "Pure black & white (threshold)"]], "gray");
      var level = sliderControl(h, "Threshold level", 0, 255, 128);
      var wrap = h.el("div");
      wrap.append(h.field("Mode", mode), level.wrap);
      return { wrap: wrap, watch: [mode, level.input], mode: mode, level: level.input };
    },
    apply: function (h, loaded, c) {
      return pixelTransform(h, loaded, function (d) {
        for (var i = 0; i < d.length; i += 4) {
          var g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (c.mode.value === "threshold") g = g >= (+c.level.value) ? 255 : 0;
          d[i] = d[i + 1] = d[i + 2] = g;
        }
      });
    }
  }));

  R("invert-colors", filterTool({
    button: "Prepare download", suffix: "-inverted",
    controls: function (h) {
      var wrap = h.el("div");
      wrap.appendChild(h.note("Creates a photographic negative of your image."));
      return { wrap: wrap, watch: [] };
    },
    apply: function (h, loaded) {
      return pixelTransform(h, loaded, function (d) {
        for (var i = 0; i < d.length; i += 4) {
          d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2];
        }
      });
    }
  }));

  R("pixelate-image", filterTool({
    button: "Prepare download", suffix: "-pixelated",
    note: "Higher block size hides more detail — handy for faces, number plates and documents.",
    controls: function (h) {
      var block = sliderControl(h, "Block size (px)", 2, 80, 16, " px");
      return { wrap: block.wrap, watch: [block.input], block: block.input };
    },
    apply: function (h, loaded, c) {
      var b = Math.max(2, +c.block.value);
      var small = drawCanvas(h, loaded.img,
        Math.max(1, Math.round(loaded.w / b)), Math.max(1, Math.round(loaded.h / b)), {});
      return drawCanvas(h, small, loaded.w, loaded.h, { smooth: false });
    }
  }));

  R("blur-image", filterTool({
    button: "Prepare download", suffix: "-blurred",
    controls: function (h) {
      var radius = sliderControl(h, "Blur radius", 1, 40, 8, " px");
      return { wrap: radius.wrap, watch: [radius.input], radius: radius.input };
    },
    apply: function (h, loaded, c) {
      var r = +c.radius.value;
      var canvas = h.canvas(loaded.w, loaded.h);
      var ctx = canvas.getContext("2d");
      if ("filter" in ctx) {
        ctx.filter = "blur(" + r + "px)";
        /* Draw slightly oversized so blurred edges do not fade to transparent. */
        ctx.drawImage(loaded.img, -r, -r, loaded.w + 2 * r, loaded.h + 2 * r);
      } else { /* fallback: shrink then enlarge */
        var factor = Math.max(2, r);
        var small = drawCanvas(h, loaded.img,
          Math.max(1, Math.round(loaded.w / factor)),
          Math.max(1, Math.round(loaded.h / factor)), {});
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(small, 0, 0, loaded.w, loaded.h);
      }
      return canvas;
    }
  }));

  R("sharpen-image", filterTool({
    button: "Prepare download", suffix: "-sharpened",
    note: "A convolution sharpen filter. A little goes a long way — very high amounts create halos.",
    controls: function (h) {
      var amount = sliderControl(h, "Sharpen amount", 1, 10, 4);
      return { wrap: amount.wrap, watch: [amount.input], amount: amount.input };
    },
    apply: function (h, loaded, c) {
      var k = (+c.amount.value) / 4; /* centre weight = 1 + 4k */
      var src = drawCanvas(h, loaded.img, loaded.w, loaded.h, {});
      var sctx = src.getContext("2d");
      var srcData = sctx.getImageData(0, 0, src.width, src.height);
      var out = sctx.createImageData(src.width, src.height);
      var d = srcData.data, o = out.data, w = src.width, hh = src.height;
      o.set(d);
      for (var y = 1; y < hh - 1; y++) {
        for (var x = 1; x < w - 1; x++) {
          var i = (y * w + x) * 4;
          for (var ch = 0; ch < 3; ch++) {
            var v = d[i + ch] * (1 + 4 * k)
              - k * (d[i - 4 + ch] + d[i + 4 + ch] + d[i - w * 4 + ch] + d[i + w * 4 + ch]);
            o[i + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
          }
        }
      }
      var canvas = h.canvas(w, hh);
      canvas.getContext("2d").putImageData(out, 0, 0);
      return canvas;
    }
  }));

  R("add-border-image", filterTool({
    button: "Prepare download", suffix: "-border",
    controls: function (h) {
      var width = sliderControl(h, "Border width", 2, 200, 24, " px");
      var color = h.input("color", "#111827");
      var wrap = h.el("div");
      wrap.append(width.wrap, h.field("Border colour", color));
      return { wrap: wrap, watch: [width.input, color], width: width.input, color: color };
    },
    apply: function (h, loaded, c) {
      var b = +c.width.value;
      var canvas = h.canvas(loaded.w + 2 * b, loaded.h + 2 * b);
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = c.color.value;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(loaded.img, b, b);
      return canvas;
    }
  }));

  R("rounded-corners", filterTool({
    button: "Prepare download", suffix: "-rounded",
    format: "image/png", lockFormat: true,
    controls: function (h) {
      var radius = sliderControl(h, "Corner radius", 1, 50, 12, "% of shorter side");
      return { wrap: radius.wrap, watch: [radius.input], radius: radius.input };
    },
    apply: function (h, loaded, c) {
      var r = Math.min(loaded.w, loaded.h) * (+c.radius.value) / 100;
      var canvas = h.canvas(loaded.w, loaded.h);
      var ctx = canvas.getContext("2d");
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.arcTo(loaded.w, 0, loaded.w, loaded.h, r);
      ctx.arcTo(loaded.w, loaded.h, 0, loaded.h, r);
      ctx.arcTo(0, loaded.h, 0, 0, r);
      ctx.arcTo(0, 0, loaded.w, 0, r);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(loaded.img, 0, 0);
      return canvas;
    }
  }));

  /* ---------- Join Images ---------- */
  R("join-images", function (root, h) {
    var picker = multiImages(root, h, "Drop 2 or more images here or click to choose");
    var dir = h.select([["h", "Side by side (horizontal)"], ["v", "Stacked (vertical)"]], "h");
    var gap = h.input("number", 0); gap.min = 0; gap.max = 200;
    var bg = h.input("color", "#ffffff");
    var fmt = fmtSelect(h, "image/jpeg");
    var out = h.resultBox();
    root.append(h.row(h.field("Direction", dir), h.field("Gap (px)", gap),
        h.field("Gap/background colour", bg)),
      h.field("Output format", fmt),
      h.note("Images are scaled to a common height (side-by-side) or width (stacked) so edges line up neatly."),
      h.actions(h.btn("Join images", async function () {
        picker.require(2);
        var imgs = await picker.loadAll();
        var g = Math.max(0, +gap.value || 0), canvas, ctx, offset = g;
        if (dir.value === "h") {
          var targetH = Math.max.apply(null, imgs.map(function (i) { return i.h; }));
          var widths = imgs.map(function (i) { return Math.round(i.w * targetH / i.h); });
          var totalW = widths.reduce(function (a, b) { return a + b; }, 0) + g * (imgs.length + 1);
          canvas = h.canvas(totalW, targetH + 2 * g);
          ctx = canvas.getContext("2d");
          ctx.fillStyle = bg.value; ctx.fillRect(0, 0, canvas.width, canvas.height);
          imgs.forEach(function (im, i) {
            ctx.drawImage(im.img, offset, g, widths[i], targetH);
            offset += widths[i] + g;
          });
        } else {
          var targetW = Math.max.apply(null, imgs.map(function (i) { return i.w; }));
          var heights = imgs.map(function (i) { return Math.round(i.h * targetW / i.w); });
          var totalH = heights.reduce(function (a, b) { return a + b; }, 0) + g * (imgs.length + 1);
          canvas = h.canvas(targetW + 2 * g, totalH);
          ctx = canvas.getContext("2d");
          ctx.fillStyle = bg.value; ctx.fillRect(0, 0, canvas.width, canvas.height);
          imgs.forEach(function (im, i) {
            ctx.drawImage(im.img, g, offset, targetW, heights[i]);
            offset += heights[i] + g;
          });
        }
        var blob = await h.canvasBlob(canvas, fmt.value, 0.92);
        await showResult(h, out, canvas, blob, "joined." + extFor(fmt.value),
          [["Images joined", imgs.length],
           ["Dimensions", canvas.width + " × " + canvas.height + " px"],
           ["Size", h.fmtBytes(blob.size)]]);
      })), out);
  });

  /* ---------- Split Image ---------- */
  R("split-image", function (root, h) {
    var st = singleImage(root, h);
    var rows = h.input("number", 2); rows.min = 1; rows.max = 10;
    var cols = h.input("number", 2); cols.min = 1; cols.max = 10;
    var fmt = fmtSelect(h, "image/png");
    var out = h.resultBox();
    root.append(h.row(h.field("Rows", rows), h.field("Columns", cols),
        h.field("Output format", fmt)),
      h.note("Cuts the image into a grid of equal pieces (great for Instagram grid posts). Pieces download as one ZIP."),
      h.actions(h.btn("Split image", async function () {
        var loaded = st.require();
        var r = Math.round(+rows.value), c = Math.round(+cols.value);
        if (!r || !c || r < 1 || c < 1 || r > 10 || c > 10)
          throw new Error("Rows and columns must be between 1 and 10.");
        if (r === 1 && c === 1) throw new Error("Choose at least 2 rows or 2 columns.");
        var pieces = [];
        for (var y = 0; y < r; y++) for (var x = 0; x < c; x++) {
          var sx = Math.round(loaded.w * x / c), sy = Math.round(loaded.h * y / r);
          var sw = Math.round(loaded.w * (x + 1) / c) - sx;
          var sh = Math.round(loaded.h * (y + 1) / r) - sy;
          var canvas = drawCanvas(h, loaded.img, sw, sh,
            { bg: fmt.value === "image/jpeg" ? "#ffffff" : null, src: [sx, sy, sw, sh] });
          pieces.push({ name: h.baseName(loaded.file.name) + "-r" + (y + 1) + "c" + (x + 1) +
              "." + extFor(fmt.value),
            blob: await h.canvasBlob(canvas, fmt.value, 0.92) });
        }
        await h.loadScript(h.CDN.jszip);
        var zip = new window.JSZip();
        pieces.forEach(function (p) { zip.file(p.name, p.blob); });
        var blob = await zip.generateAsync({ type: "blob" });
        h.download(blob, h.baseName(loaded.file.name) + "-split.zip");
        h.show(out, "<h3>✅ Done — ZIP download started</h3>" + h.statsRow([
          ["Pieces", pieces.length], ["Grid", r + " × " + c],
          ["ZIP size", h.fmtBytes(blob.size)]]));
        var grid = h.el("div", "swatch-grid");
        pieces.forEach(function (p) {
          var card = h.el("div", "swatch");
          var im = h.el("img", "preview");
          im.src = URL.createObjectURL(p.blob); im.alt = p.name; im.style.width = "100%";
          card.append(im, h.el("div", "t", h.esc(p.name)));
          grid.appendChild(card);
        });
        out.appendChild(grid);
      })), out);
  });

  /* ---------- Collage Maker ---------- */
  R("collage-maker", function (root, h) {
    var picker = multiImages(root, h, "Drop your photos here or click to choose");
    var colsIn = h.input("number", 0); colsIn.min = 0; colsIn.max = 6;
    var gap = h.input("number", 12); gap.min = 0; gap.max = 80;
    var bg = h.input("color", "#ffffff");
    var cellAspect = h.select([["1", "Square cells"], ["1.333", "4:3 cells"],
      ["0.75", "3:4 portrait cells"], ["1.5", "3:2 cells"]], "1");
    var out = h.resultBox();
    root.append(h.row(h.field("Columns (0 = auto)", colsIn), h.field("Gap (px)", gap),
        h.field("Background", bg)),
      h.field("Cell shape", cellAspect),
      h.note("Each photo is centre-cropped to fill its cell — no stretching."),
      h.actions(h.btn("Make collage", async function () {
        picker.require(2);
        var imgs = await picker.loadAll();
        var cols = Math.round(+colsIn.value) || Math.ceil(Math.sqrt(imgs.length));
        cols = Math.min(6, Math.max(1, cols));
        var rows = Math.ceil(imgs.length / cols);
        var g = Math.max(0, +gap.value || 0);
        var cellW = 600, cellH = Math.round(cellW / (+cellAspect.value));
        var canvas = h.canvas(cols * cellW + g * (cols + 1), rows * cellH + g * (rows + 1));
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = bg.value; ctx.fillRect(0, 0, canvas.width, canvas.height);
        imgs.forEach(function (im, i) {
          var cx = g + (i % cols) * (cellW + g);
          var cy = g + Math.floor(i / cols) * (cellH + g);
          var src = coverSrc(im.w, im.h, cellW, cellH);
          ctx.drawImage(im.img, src[0], src[1], src[2], src[3], cx, cy, cellW, cellH);
        });
        var blob = await h.canvasBlob(canvas, "image/jpeg", 0.92);
        await showResult(h, out, canvas, blob, "collage.jpg",
          [["Photos", imgs.length], ["Grid", cols + " × " + rows],
           ["Dimensions", canvas.width + " × " + canvas.height + " px"],
           ["Size", h.fmtBytes(blob.size)]]);
      })), out);
  });

  /* ---------- Passport Photo ---------- */
  R("passport-photo", function (root, h) {
    var st = singleImage(root, h, null, "Drop a front-facing photo here or click to choose");
    var sheet = h.select([["landscape", "4 × 6 inch sheet, landscape (1800 × 1200 px)"],
      ["portrait", "4 × 6 inch sheet, portrait (1200 × 1800 px)"]], "landscape");
    var count = h.select([["4", "4 photos"], ["6", "6 photos"], ["8", "8 photos"]], "8");
    var cutLines = h.checkbox("Draw light cut lines around each photo", true);
    var out = h.resultBox();
    root.append(h.row(h.field("Print sheet", sheet), h.field("Copies", count)),
      cutLines.wrap,
      h.note("Each photo is 35 × 45 mm at 300 DPI (413 × 531 px), centre-cropped from your picture. " +
        "Use a photo where your face is centred with space above your head, on a plain background. " +
        "Print the sheet at 4×6 inches (100% scale, no “fit to page”) and cut along the lines."),
      h.actions(h.btn("Make passport sheet", async function () {
        var loaded = st.require();
        var PW = 413, PH = 531; /* 35x45mm @300dpi */
        var src = coverSrc(loaded.w, loaded.h, PW, PH);
        var single = drawCanvas(h, loaded.img, PW, PH, { bg: "#ffffff", src: src });
        var W = sheet.value === "landscape" ? 1800 : 1200;
        var H = sheet.value === "landscape" ? 1200 : 1800;
        var gap = 24, margin = 36;
        var cols = Math.floor((W - 2 * margin + gap) / (PW + gap));
        var rows = Math.floor((H - 2 * margin + gap) / (PH + gap));
        var maxFit = cols * rows;
        var n = Math.min(+count.value, maxFit);
        var canvas = h.canvas(W, H);
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
        var usedCols = Math.min(cols, n), usedRows = Math.ceil(n / cols);
        var startX = (W - (usedCols * PW + (usedCols - 1) * gap)) / 2;
        var startY = (H - (usedRows * PH + (usedRows - 1) * gap)) / 2;
        for (var i = 0; i < n; i++) {
          var x = startX + (i % cols) * (PW + gap);
          var y = startY + Math.floor(i / cols) * (PH + gap);
          ctx.drawImage(single, x, y);
          if (cutLines.input.checked) {
            ctx.strokeStyle = "#bbbbbb"; ctx.lineWidth = 2;
            ctx.strokeRect(x, y, PW, PH);
          }
        }
        var blob = await h.canvasBlob(canvas, "image/jpeg", 0.95);
        var pairs = [["Photos on sheet", n], ["Each photo", "35 × 45 mm (413 × 531 px)"],
          ["Sheet", W + " × " + H + " px @300 DPI"], ["Size", h.fmtBytes(blob.size)]];
        if (n < +count.value)
          pairs.push(["Note", "Only " + maxFit + " fit on this sheet — switch orientation for more"]);
        await showResult(h, out, canvas, blob, "passport-sheet-4x6.jpg", pairs);
        var singleBlob = await h.canvasBlob(single, "image/jpeg", 0.95);
        out.appendChild(h.actions(h.btn("Download single photo (413 × 531)", function () {
          h.download(singleBlob, "passport-photo.jpg");
        }, "ghost")));
      })), out);
  });

  /* ---------- Favicon Generator ---------- */
  function buildIco(pngs) { /* pngs: [{size, bytes:Uint8Array}] — PNG-embedded ICO */
    var header = 6 + 16 * pngs.length;
    var total = header + pngs.reduce(function (a, p) { return a + p.bytes.length; }, 0);
    var buf = new Uint8Array(total), view = new DataView(buf.buffer);
    view.setUint16(0, 0, true); view.setUint16(2, 1, true);
    view.setUint16(4, pngs.length, true);
    var offset = header;
    pngs.forEach(function (p, i) {
      var e = 6 + 16 * i;
      buf[e] = p.size >= 256 ? 0 : p.size;
      buf[e + 1] = p.size >= 256 ? 0 : p.size;
      buf[e + 2] = 0; buf[e + 3] = 0;
      view.setUint16(e + 4, 1, true);
      view.setUint16(e + 6, 32, true);
      view.setUint32(e + 8, p.bytes.length, true);
      view.setUint32(e + 12, offset, true);
      buf.set(p.bytes, offset);
      offset += p.bytes.length;
    });
    return new Blob([buf], { type: "image/x-icon" });
  }
  R("favicon-generator", function (root, h) {
    var st = singleImage(root, h, null, "Drop a square logo/image here or click to choose");
    var bg = h.select([["transparent", "Transparent (PNG)"], ["#ffffff", "White"],
      ["#111827", "Dark"]], "transparent");
    var out = h.resultBox();
    root.append(h.field("Background", bg),
      h.note("Creates favicon.ico (16/32/48) plus PNGs at 16, 32, 48, 180 (Apple touch), 192 and 512 px (Android/PWA), " +
        "with the HTML snippet to paste into your site's <head>. A square source image of at least 512 × 512 works best."),
      h.actions(h.btn("Generate favicons", async function () {
        var loaded = st.require();
        var sizes = [16, 32, 48, 180, 192, 512];
        var pngs = {};
        for (var i = 0; i < sizes.length; i++) {
          var s = sizes[i];
          var src = coverSrc(loaded.w, loaded.h, s, s);
          var c = drawCanvas(h, loaded.img, s, s,
            { bg: bg.value === "transparent" ? null : bg.value, src: src });
          pngs[s] = await h.canvasBlob(c, "image/png");
        }
        var icoParts = [];
        for (var j = 0; j < 3; j++) {
          var sz = [16, 32, 48][j];
          icoParts.push({ size: sz, bytes: new Uint8Array(await pngs[sz].arrayBuffer()) });
        }
        var ico = buildIco(icoParts);
        var snippet = [
          '<link rel="icon" href="/favicon.ico" sizes="any">',
          '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
          '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
          '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
          '<link rel="manifest" href="/site.webmanifest">'
        ].join("\n");
        var manifest = JSON.stringify({
          name: "My Website", short_name: "My Website",
          icons: [
            { src: "/android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "/android-chrome-512x512.png", sizes: "512x512", type: "image/png" }
          ],
          theme_color: "#ffffff", background_color: "#ffffff", display: "standalone"
        }, null, 2);
        await h.loadScript(h.CDN.jszip);
        var zip = new window.JSZip();
        zip.file("favicon.ico", ico);
        zip.file("favicon-16x16.png", pngs[16]);
        zip.file("favicon-32x32.png", pngs[32]);
        zip.file("favicon-48x48.png", pngs[48]);
        zip.file("apple-touch-icon.png", pngs[180]);
        zip.file("android-chrome-192x192.png", pngs[192]);
        zip.file("android-chrome-512x512.png", pngs[512]);
        zip.file("site.webmanifest", manifest);
        zip.file("how-to-use.txt",
          "1. Copy all files to your website's root folder.\n" +
          "2. Paste this into the <head> of your pages:\n\n" + snippet + "\n");
        var blob = await zip.generateAsync({ type: "blob" });
        h.download(blob, "favicons.zip");
        h.show(out, "<h3>✅ Done — ZIP download started</h3>" + h.statsRow([
          ["Files", "favicon.ico + 6 PNGs + manifest"], ["ZIP size", h.fmtBytes(blob.size)]]) +
          "<p class='note'>Paste this into your page &lt;head&gt;:</p><pre>" + h.esc(snippet) + "</pre>");
        var grid = h.el("div", "swatch-grid");
        sizes.forEach(function (s) {
          var card = h.el("div", "swatch");
          var im = h.el("img", "preview");
          im.src = URL.createObjectURL(pngs[s]); im.alt = s + "px favicon";
          im.style.width = Math.min(s, 96) + "px";
          im.style.imageRendering = s <= 48 ? "pixelated" : "auto";
          card.append(im, h.el("div", "t", s + " × " + s));
          grid.appendChild(card);
        });
        out.appendChild(grid);
        out.appendChild(h.actions(h.copyBtn(function () { return snippet; }, "Copy HTML snippet")));
      })), out);
  });

  /* ---------- Image Size Checker ---------- */
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  async function sniffImage(h, file) {
    var head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
    var hex = function (arr) { return arr.map(function (b) { return b.toString(16).padStart(2, "0"); }).join(""); };
    var sig = hex(Array.prototype.slice.call(head, 0, 12));
    var format = "Unknown";
    if (sig.indexOf("ffd8ff") === 0) format = "JPEG";
    else if (sig.indexOf("89504e47") === 0) format = "PNG";
    else if (sig.indexOf("47494638") === 0) format = "GIF";
    else if (sig.indexOf("52494646") === 0 && sig.indexOf("57454250") === 16) format = "WebP";
    else if (sig.indexOf("424d") === 0) format = "BMP";
    var dpi = null;
    if (format === "PNG") { /* look for pHYs chunk */
      for (var i = 8; i + 8 < head.length; i++) {
        if (head[i + 4] === 0x70 && head[i + 5] === 0x48 && head[i + 6] === 0x59 && head[i + 7] === 0x73) {
          var ppm = (head[i + 8] << 24) | (head[i + 9] << 16) | (head[i + 10] << 8) | head[i + 11];
          if (head[i + 16] === 1 && ppm > 0) dpi = Math.round(ppm * 0.0254);
          break;
        }
      }
    }
    if (format === "JPEG" && head.length > 18 &&
        head[2] === 0xFF && head[3] === 0xE0 && head[6] === 0x4A && head[7] === 0x46) {
      var unit = head[13], xd = (head[14] << 8) | head[15];
      if (xd > 0) dpi = unit === 2 ? Math.round(xd * 2.54) : xd;
    }
    return { format: format, dpi: dpi };
  }
  R("image-size-checker", function (root, h) {
    var out = h.resultBox();
    var drop = h.fileDrop({
      label: "Drop images here or click to choose", multiple: true,
      accept: "image/*",
      onFiles: async function (files) {
        var rows = [];
        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          var loaded = await h.loadImage(f);
          var info = await sniffImage(h, f);
          var g = gcd(loaded.w, loaded.h);
          rows.push([f.name, info.format, loaded.w + " × " + loaded.h + " px",
            (loaded.w / g) + ":" + (loaded.h / g),
            (loaded.w * loaded.h / 1e6).toFixed(2) + " MP",
            h.fmtBytes(f.size), info.dpi ? info.dpi + " DPI" : "—",
            loaded.w > loaded.h ? "Landscape" : loaded.w < loaded.h ? "Portrait" : "Square"]);
        }
        h.show(out, "<h3>Image details</h3>" + h.table(
          ["File", "Format", "Dimensions", "Aspect", "Megapixels", "File size", "Density", "Orientation"],
          rows));
      }
    });
    root.append(drop, out,
      h.note("Format is detected from the file's actual bytes, not just its name. Density (DPI) is shown only when the file stores it."));
  });

  /* ---------- Image to Text (OCR) ---------- */
  R("image-to-text-ocr", function (root, h) {
    var st = singleImage(root, h, null, "Drop an image with text here or click to choose");
    var status = h.note("");
    var result = h.textarea("Recognised text will appear here…", 12);
    var out = h.resultBox();
    root.append(
      h.note("Heads up: the first run downloads the OCR engine (a few MB) and takes a little while. " +
        "After that it is cached. Clear, straight, high-contrast English text works best."),
      h.actions(h.btn("Extract text (OCR)", async function () {
        var loaded = st.require();
        await h.loadScript(h.CDN.tesseract);
        status.textContent = "Starting OCR engine…";
        var res = await window.Tesseract.recognize(loaded.file, "eng", {
          logger: function (m) {
            if (m.status) {
              status.textContent = m.status.charAt(0).toUpperCase() + m.status.slice(1) +
                (typeof m.progress === "number" ? " — " + Math.round(m.progress * 100) + "%" : "") + "…";
            }
          }
        });
        var text = (res.data.text || "").trim();
        status.textContent = "";
        if (!text) throw new Error("No text could be recognised. Try a sharper, straighter image with bigger text.");
        result.value = text;
        h.show(out, h.statsRow([
          ["Words", h.fmtNum(text.split(/\s+/).filter(Boolean).length)],
          ["Characters", h.fmtNum(text.length)],
          ["Confidence", res.data.confidence != null ? Math.round(res.data.confidence) + "%" : "—"]
        ]));
      })),
      status, h.field("Recognised text", result),
      h.actions(
        h.copyBtn(function () {
          if (!result.value) throw new Error("Run OCR first.");
          return result.value;
        }, "Copy text"),
        h.btn("Download .txt", function () {
          if (!result.value) throw new Error("Run OCR first.");
          h.downloadText(result.value,
            h.baseName(st.require().file.name) + "-text.txt");
        }, "ghost")),
      out);
  });

  /* ---------- Upscale Image ---------- */
  R("upscale-image", function (root, h) {
    var st = singleImage(root, h);
    var factor = h.select([["2", "2× larger"], ["3", "3× larger"], ["4", "4× larger"]], "2");
    var smoothing = h.select([["smooth", "Smooth (photos)"],
      ["pixel", "Pixel-perfect (pixel art / logos)"]], "smooth");
    var fmt = fmtSelect(h, "image/png");
    var out = h.resultBox();
    root.append(h.row(h.field("Enlarge by", factor), h.field("Smoothing", smoothing),
        h.field("Output format", fmt)),
      h.note("Honest note: this is high-quality browser interpolation, not AI upscaling. " +
        "It makes the image bigger and smoother, but cannot invent detail that was never there."),
      h.actions(h.btn("Upscale image", async function () {
        var loaded = st.require();
        var f = +factor.value;
        var w = loaded.w * f, hh = loaded.h * f;
        if (w > 10000 || hh > 10000)
          throw new Error("That would make a " + w + " × " + hh + " px image — too large for the browser. Try a smaller factor.");
        var c = h.canvas(w, hh), ctx = c.getContext("2d");
        if (fmt.value === "image/jpeg") { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, hh); }
        ctx.imageSmoothingEnabled = smoothing.value === "smooth";
        ctx.imageSmoothingQuality = "high";
        /* Step up in stages for smoother results at 3×/4×. */
        var srcCanvas = drawCanvas(h, loaded.img, loaded.w, loaded.h, {});
        var curW = loaded.w, curH = loaded.h;
        while (curW * 2 < w) {
          var next = drawCanvas(h, srcCanvas, curW * 2, curH * 2,
            { smooth: smoothing.value === "smooth" });
          srcCanvas = next; curW *= 2; curH *= 2;
        }
        ctx.drawImage(srcCanvas, 0, 0, w, hh);
        var blob = await h.canvasBlob(c, fmt.value, 0.92);
        await showResult(h, out, c, blob,
          h.baseName(loaded.file.name) + "-" + f + "x." + extFor(fmt.value),
          [["Before", loaded.w + " × " + loaded.h + " px"],
           ["After", w + " × " + hh + " px"], ["Size", h.fmtBytes(blob.size)]]);
      })), out);
  });

  /* ---------- Colour helpers ---------- */
  function toHex(r, g, b) {
    return "#" + [r, g, b].map(function (v) {
      return Math.round(v).toString(16).padStart(2, "0");
    }).join("").toUpperCase();
  }
  function toHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return [0, 0, Math.round(l * 100)];
    var d = max - min;
    var s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    var hue;
    if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) hue = ((b - r) / d + 2) * 60;
    else hue = ((r - g) / d + 4) * 60;
    return [Math.round(hue), Math.round(s * 100), Math.round(l * 100)];
  }

  /* ---------- Colour Palette Extractor ---------- */
  R("color-palette-extractor", function (root, h) {
    var st = singleImage(root, h);
    var count = h.select([["5", "5 colours"], ["8", "8 colours"], ["12", "12 colours"]], "8");
    var out = h.resultBox();
    root.append(h.field("Palette size", count),
      h.actions(h.btn("Extract palette", function () {
        var loaded = st.require();
        var scale = Math.min(1, 220 / Math.max(loaded.w, loaded.h));
        var c = drawCanvas(h, loaded.img,
          Math.max(1, Math.round(loaded.w * scale)),
          Math.max(1, Math.round(loaded.h * scale)), {});
        var data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        var buckets = {}, total = 0;
        for (var i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          var key = (data[i] >> 4) + "," + (data[i + 1] >> 4) + "," + (data[i + 2] >> 4);
          var b = buckets[key] || (buckets[key] = { n: 0, r: 0, g: 0, b: 0 });
          b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
          total++;
        }
        if (!total) throw new Error("That image appears to be fully transparent.");
        var sorted = Object.keys(buckets).map(function (k) { return buckets[k]; })
          .sort(function (a, b) { return b.n - a.n; });
        /* Merge near-duplicate buckets so the palette stays varied. */
        var picked = [];
        for (var j = 0; j < sorted.length && picked.length < (+count.value); j++) {
          var bk = sorted[j];
          var avg = [bk.r / bk.n, bk.g / bk.n, bk.b / bk.n];
          var tooClose = picked.some(function (p) {
            return Math.abs(p.rgb[0] - avg[0]) + Math.abs(p.rgb[1] - avg[1]) +
              Math.abs(p.rgb[2] - avg[2]) < 60;
          });
          if (!tooClose) picked.push({ rgb: avg, share: bk.n / total * 100 });
        }
        h.show(out, "<h3>Dominant colours</h3><p class='note'>Click any swatch to copy its hex code.</p>");
        var grid = h.el("div", "swatch-grid");
        picked.forEach(function (p) {
          var hex = toHex(p.rgb[0], p.rgb[1], p.rgb[2]);
          var card = h.el("div", "swatch");
          var sw = h.el("div", "c");
          sw.style.background = hex;
          card.append(sw, h.el("div", "t",
            h.esc(hex) + "<br><span class='hint'>" + p.share.toFixed(1) + "% of image</span>"));
          card.title = "Copy " + hex;
          card.addEventListener("click", function () { h.copyText(hex); });
          grid.appendChild(card);
        });
        out.appendChild(grid);
        out.appendChild(h.actions(h.copyBtn(function () {
          return picked.map(function (p) { return toHex(p.rgb[0], p.rgb[1], p.rgb[2]); }).join(", ");
        }, "Copy whole palette")));
      })), out);
  });

  /* ---------- Colour Picker from Image ---------- */
  R("color-picker-image", function (root, h) {
    var canvas = h.canvas(10, 10);
    canvas.className = "draw";
    canvas.style.maxWidth = "100%";
    canvas.style.cursor = "crosshair";
    canvas.hidden = true;
    var pixels = null;
    var st = singleImage(root, h, function (loaded) {
      var scale = Math.min(1, 900 / Math.max(loaded.w, loaded.h));
      canvas.width = Math.max(1, Math.round(loaded.w * scale));
      canvas.height = Math.max(1, Math.round(loaded.h * scale));
      canvas.hidden = false;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(loaded.img, 0, 0, canvas.width, canvas.height);
      pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    });
    var out = h.resultBox();
    var history = [];
    function pick(clientX, clientY) {
      if (!pixels) return;
      var r = canvas.getBoundingClientRect();
      var x = Math.floor((clientX - r.left) * canvas.width / r.width);
      var y = Math.floor((clientY - r.top) * canvas.height / r.height);
      x = Math.min(canvas.width - 1, Math.max(0, x));
      y = Math.min(canvas.height - 1, Math.max(0, y));
      var i = (y * canvas.width + x) * 4;
      var rgb = [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]];
      var hex = toHex(rgb[0], rgb[1], rgb[2]);
      var hsl = toHsl(rgb[0], rgb[1], rgb[2]);
      history.unshift(hex);
      history = history.slice(0, 12);
      h.show(out, "<h3>Picked colour</h3>");
      var grid = h.el("div", "swatch-grid");
      var card = h.el("div", "swatch");
      var sw = h.el("div", "c"); sw.style.background = hex;
      card.append(sw, h.el("div", "t", h.esc(hex)));
      grid.appendChild(card);
      out.appendChild(grid);
      out.appendChild(h.el("div", null, h.table(["Format", "Value"], [
        ["HEX", hex],
        ["RGB", "rgb(" + rgb.join(", ") + ")"],
        ["HSL", "hsl(" + hsl[0] + ", " + hsl[1] + "%, " + hsl[2] + "%)"]
      ])));
      out.appendChild(h.actions(
        h.copyBtn(function () { return hex; }, "Copy HEX"),
        h.copyBtn(function () { return "rgb(" + rgb.join(", ") + ")"; }, "Copy RGB")));
      if (history.length > 1) {
        var histGrid = h.el("div", "swatch-grid");
        history.forEach(function (hx) {
          var c2 = h.el("div", "swatch");
          var s2 = h.el("div", "c"); s2.style.background = hx;
          c2.append(s2, h.el("div", "t", h.esc(hx)));
          c2.title = "Copy " + hx;
          c2.addEventListener("click", function () { h.copyText(hx); });
          histGrid.appendChild(c2);
        });
        out.appendChild(h.el("h3", null, "Recently picked"));
        out.appendChild(histGrid);
      }
    }
    canvas.addEventListener("click", function (e) { pick(e.clientX, e.clientY); });
    root.append(h.note("Click anywhere on the image to pick that exact colour."),
      h.field("Your image", canvas), out);
  });
})();
