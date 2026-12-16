/* ToolsForAll — Image tools batch 2. All processing in the browser via canvas. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(f.name); }
  function extFor(mime) { return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg"; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* Slider with live value label. */
  function sliderField(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      if (onInput) onInput(+r.value);
    });
    return { input: r, wrap: h.field(label, h.row(r, lab)) };
  }
  function colorField(h, label, value, onInput) {
    var c = h.input("color", value);
    c.style.width = "64px"; c.style.height = "44px"; c.style.padding = "4px";
    if (onInput) c.addEventListener("input", onInput);
    return { input: c, wrap: h.field(label, c) };
  }
  /* Preview canvas that scales to container width. */
  function previewCanvas(h, w, hh, maxW) {
    var c = h.canvas(w, hh);
    c.className = "preview-img";
    c.style.width = "100%"; c.style.height = "auto"; c.style.display = "block";
    if (maxW) { c.style.maxWidth = maxW + "px"; c.style.margin = "0 auto"; }
    return c;
  }
  /* Single-image picker; canvas preview is the caller's job. */
  function singleImage(root, h, onLoad, label, accept) {
    var state = { loaded: null };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: label || "Drop an image here or click to choose",
      accept: accept || "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif",
      onFiles: async function (files) {
        var f = files[0];
        if (!isImage(f)) throw new Error("Please choose an image file (JPG, PNG, WebP…).");
        var loaded = await h.loadImage(f);
        state.loaded = loaded;
        h.show(info, h.statsRow([
          ["File", f.name], ["Dimensions", loaded.w + " × " + loaded.h + " px"],
          ["Size", h.fmtBytes(f.size)]
        ]));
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
  /* Multi-image picker with reorder/remove list. */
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
      }
    };
  }
  /* Gradient placeholder so previews look alive before an upload. */
  function placeholder(ctx, w, hh, c1, c2) {
    var g = ctx.createLinearGradient(0, 0, w, hh);
    g.addColorStop(0, c1 || "#667eea"); g.addColorStop(1, c2 || "#764ba2");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, hh);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    [[0.18, 0.24, 0.16], [0.85, 0.18, 0.11], [0.72, 0.82, 0.2], [0.3, 0.85, 0.09]].forEach(function (p) {
      ctx.beginPath(); ctx.arc(w * p[0], hh * p[1], Math.min(w, hh) * p[2], 0, Math.PI * 2); ctx.fill();
    });
  }
  function roundedPath(ctx, x, y, w, hh, r) {
    r = Math.min(r, w / 2, hh / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + hh, r);
    ctx.arcTo(x + w, y + hh, x, y + hh, r);
    ctx.arcTo(x, y + hh, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  /* Word-wrap text to maxW using ctx's current font. Returns lines. */
  function wrapLines(ctx, text, maxW) {
    var lines = [];
    String(text).split("\n").forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(""); return; }
      var cur = words[0];
      for (var i = 1; i < words.length; i++) {
        if (ctx.measureText(cur + " " + words[i]).width <= maxW) cur += " " + words[i];
        else { lines.push(cur); cur = words[i]; }
      }
      lines.push(cur);
    });
    return lines;
  }
  async function downloadCanvas(h, canvas, name, type, quality) {
    var blob = await h.canvasBlob(canvas, type || "image/png", quality);
    h.download(blob, name);
    return blob;
  }
  /* Render at full size off-screen, download it. render(ctx, w, h) draws. */
  async function exportRender(h, w, hh, render, name) {
    var c = h.canvas(w, hh);
    render(c.getContext("2d"), c.width, c.height);
    return downloadCanvas(h, c, name, "image/png");
  }

  /* ---------- Meme Generator ---------- */
  R("meme-generator", function (root, h) {
    var loaded = null;
    var top = h.input("text", "WHEN THE CODE WORKS");
    var bottom = h.input("text", "ON THE FIRST TRY");
    var canvas = previewCanvas(h, 1000, 750);
    var size = sliderField(h, "Font size", 4, 16, 9, "% of width", draw);
    var outline = sliderField(h, "Outline thickness", 0, 20, 8, "", draw);
    var textCol = colorField(h, "Text colour", "#ffffff", draw);
    var outCol = colorField(h, "Outline colour", "#000000", draw);
    var st = singleImage(root, h, function (l) {
      loaded = l;
      var scale = Math.min(1, 1600 / Math.max(l.w, l.h));
      canvas.width = Math.max(1, Math.round(l.w * scale));
      canvas.height = Math.max(1, Math.round(l.h * scale));
      draw();
    }, "Drop a meme image here or click to choose (optional)");
    [top, bottom].forEach(function (i) { i.addEventListener("input", draw); });

    function render(ctx, w, hh) {
      if (loaded) ctx.drawImage(loaded.img, 0, 0, w, hh);
      else placeholder(ctx, w, hh, "#f59e0b", "#ef4444");
      var fs = Math.max(10, w * (+size.input.value) / 100);
      ctx.font = "900 " + fs + "px Impact, 'Arial Black', Arial, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      ctx.lineJoin = "round"; ctx.miterLimit = 2;
      ctx.fillStyle = textCol.input.value;
      ctx.strokeStyle = outCol.input.value;
      ctx.lineWidth = fs * (+outline.input.value) / 40;
      var pad = w * 0.04, lh = fs * 1.08;
      function block(text, fromTop) {
        if (!text.trim()) return;
        var lines = wrapLines(ctx, text.toUpperCase(), w - pad * 2);
        lines.forEach(function (line, i) {
          var y = fromTop ? pad * 0.6 + i * lh
            : hh - pad * 0.6 - (lines.length - i) * lh;
          if (ctx.lineWidth > 0) ctx.strokeText(line, w / 2, y);
          ctx.fillText(line, w / 2, y);
        });
      }
      block(top.value, true);
      block(bottom.value, false);
    }
    function draw() { render(canvas.getContext("2d"), canvas.width, canvas.height); }
    draw();
    root.append(
      h.row(h.field("Top text", top), h.field("Bottom text", bottom)),
      h.row(size.wrap, outline.wrap, textCol.wrap, outCol.wrap),
      canvas,
      h.note("No image? The gradient works as a blank meme canvas. Upload a photo to use it instead."),
      h.actions(h.btn("Download meme PNG", async function () {
        var w = loaded ? loaded.w : 1000, hh = loaded ? loaded.h : 750;
        await exportRender(h, w, hh, render, "meme.png");
      })));
  });

  /* ---------- Chart Maker ---------- */
  R("chart-maker", function (root, h) {
    var data = h.textarea("Label, value — one per line", 7);
    data.value = "Jan, 42\nFeb, 58\nMar, 51\nApr, 73\nMay, 66\nJun, 89";
    var type = h.select([["bar", "Bar chart"], ["line", "Line chart"], ["pie", "Pie chart"]], "bar");
    var title = h.input("text", "Monthly signups");
    var col = colorField(h, "Chart colour", "#4f46e5", draw);
    var canvas = previewCanvas(h, 1200, 800);
    var PALETTE = ["#4f46e5", "#f59e0b", "#10b981", "#ef4444", "#06b6d4", "#ec4899",
      "#84cc16", "#f97316", "#8b5cf6", "#14b8a6", "#eab308", "#6366f1"];

    function parse() {
      var rows = [];
      data.value.split("\n").forEach(function (line) {
        line = line.trim();
        if (!line) return;
        var idx = line.lastIndexOf(",");
        if (idx < 0) idx = line.lastIndexOf(":");
        if (idx < 0) throw new Error("Each line needs \"Label, value\" — check: \"" + line + "\"");
        var label = line.slice(0, idx).trim();
        var val = parseFloat(line.slice(idx + 1).replace(/[₹$,\s]/g, ""));
        if (!label || isNaN(val)) throw new Error("Could not read value in line: \"" + line + "\"");
        rows.push({ label: label, value: val });
      });
      if (!rows.length) throw new Error("Add at least one \"Label, value\" line.");
      if (rows.length > 60) throw new Error("Keep it to 60 rows or fewer so labels stay readable.");
      return rows;
    }
    function niceMax(v) {
      if (v <= 0) return 1;
      var p = Math.pow(10, Math.floor(Math.log10(v)));
      var n = v / p;
      return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
    }
    function fmtVal(v) {
      return Math.abs(v) >= 1000 ? h.fmtNum(v, 0) : String(Math.round(v * 100) / 100);
    }
    function render(ctx, w, hh) {
      var rows;
      try { rows = parse(); } catch (e) {
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, hh);
        ctx.fillStyle = "#b91c1c"; ctx.font = "600 30px Arial, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        wrapLines(ctx, e.message, w - 160).forEach(function (l, i) {
          ctx.fillText(l, w / 2, hh / 2 + (i - 0.5) * 40);
        });
        return;
      }
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, hh);
      var topPad = title.value.trim() ? 96 : 40;
      if (title.value.trim()) {
        ctx.fillStyle = "#111827"; ctx.font = "700 40px Arial, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(title.value.trim(), w / 2, 52, w - 80);
      }
      if (type.value === "pie") return drawPie(ctx, w, hh, rows, topPad);
      drawAxes(ctx, w, hh, rows, topPad);
    }
    function drawAxes(ctx, w, hh, rows, topPad) {
      var L = 110, Rr = 40, B = 92, T = topPad;
      var pw = w - L - Rr, ph = hh - T - B;
      var vals = rows.map(function (r) { return r.value; });
      var max = niceMax(Math.max.apply(null, vals.concat([0])));
      var min = Math.min.apply(null, vals.concat([0]));
      min = min < 0 ? -niceMax(-min) : 0;
      function Y(v) { return T + ph - (v - min) / (max - min) * ph; }
      ctx.font = "24px Arial, sans-serif"; ctx.textBaseline = "middle";
      for (var i = 0; i <= 5; i++) {
        var v = min + (max - min) * i / 5, y = Y(v);
        ctx.strokeStyle = v === 0 ? "#9ca3af" : "#e5e7eb"; ctx.lineWidth = v === 0 ? 2 : 1;
        ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke();
        ctx.fillStyle = "#6b7280"; ctx.textAlign = "right";
        ctx.fillText(fmtVal(v), L - 14, y);
      }
      var slot = pw / rows.length;
      ctx.textAlign = "center";
      if (type.value === "bar") {
        var bw = Math.min(slot * 0.62, 110);
        rows.forEach(function (r, i) {
          var x = L + slot * i + (slot - bw) / 2;
          var y0 = Y(Math.max(0, min)), y1 = Y(r.value);
          ctx.fillStyle = col.input.value;
          roundedPath(ctx, x, Math.min(y0, y1), bw, Math.max(2, Math.abs(y1 - y0)), 6);
          ctx.fill();
          ctx.fillStyle = "#111827"; ctx.font = "600 24px Arial, sans-serif";
          ctx.fillText(fmtVal(r.value), x + bw / 2, r.value >= 0 ? y1 - 20 : y1 + 20);
        });
      } else {
        var pts = rows.map(function (r, i) {
          return [L + slot * (i + 0.5), Y(r.value)];
        });
        ctx.beginPath();
        pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
        ctx.lineTo(pts[pts.length - 1][0], Y(Math.max(0, min)));
        ctx.lineTo(pts[0][0], Y(Math.max(0, min))); ctx.closePath();
        ctx.globalAlpha = 0.14; ctx.fillStyle = col.input.value; ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        pts.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); });
        ctx.strokeStyle = col.input.value; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.stroke();
        pts.forEach(function (p, i) {
          ctx.beginPath(); ctx.arc(p[0], p[1], 7, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff"; ctx.fill();
          ctx.strokeStyle = col.input.value; ctx.lineWidth = 4; ctx.stroke();
          ctx.fillStyle = "#111827"; ctx.font = "600 24px Arial, sans-serif";
          ctx.fillText(fmtVal(rows[i].value), p[0], p[1] - 26);
        });
      }
      ctx.fillStyle = "#374151"; ctx.font = "24px Arial, sans-serif";
      var rotate = rows.length > 8 || rows.some(function (r) { return r.label.length > 10; });
      rows.forEach(function (r, i) {
        var x = L + slot * (i + 0.5), y = T + ph + 34;
        var label = r.label.length > 16 ? r.label.slice(0, 15) + "…" : r.label;
        if (rotate) {
          ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 5);
          ctx.textAlign = "right"; ctx.fillText(label, 0, 0); ctx.restore();
        } else { ctx.textAlign = "center"; ctx.fillText(label, x, y); }
      });
    }
    function drawPie(ctx, w, hh, rows, topPad) {
      var total = rows.reduce(function (s, r) { return s + r.value; }, 0);
      if (total <= 0 || rows.some(function (r) { return r.value < 0; })) {
        ctx.fillStyle = "#b91c1c"; ctx.font = "600 30px Arial, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("Pie charts need positive values.", w / 2, hh / 2);
        return;
      }
      var cx = w * 0.36, cy = topPad + (hh - topPad) / 2;
      var rad = Math.min(w * 0.3, (hh - topPad) / 2 - 30);
      var a = -Math.PI / 2;
      rows.forEach(function (r, i) {
        var sweep = r.value / total * Math.PI * 2;
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, rad, a, a + sweep); ctx.closePath();
        ctx.fillStyle = i === 0 ? col.input.value : PALETTE[i % PALETTE.length];
        ctx.fill();
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 3; ctx.stroke();
        if (r.value / total > 0.045) {
          var mid = a + sweep / 2;
          ctx.fillStyle = "#ffffff"; ctx.font = "700 26px Arial, sans-serif";
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(Math.round(r.value / total * 100) + "%",
            cx + Math.cos(mid) * rad * 0.68, cy + Math.sin(mid) * rad * 0.68);
        }
        a += sweep;
      });
      var lx = w * 0.68, ly = cy - rows.length * 21;
      ctx.textAlign = "left"; ctx.textBaseline = "middle";
      rows.forEach(function (r, i) {
        var y = ly + i * 42;
        ctx.fillStyle = i === 0 ? col.input.value : PALETTE[i % PALETTE.length];
        roundedPath(ctx, lx, y - 13, 26, 26, 6); ctx.fill();
        ctx.fillStyle = "#111827"; ctx.font = "26px Arial, sans-serif";
        var label = (r.label.length > 18 ? r.label.slice(0, 17) + "…" : r.label) +
          " — " + fmtVal(r.value) + " (" + Math.round(r.value / total * 100) + "%)";
        ctx.fillText(label, lx + 40, y, w - lx - 60);
      });
    }
    function draw() { render(canvas.getContext("2d"), canvas.width, canvas.height); }
    [data, title].forEach(function (i) { i.addEventListener("input", draw); });
    type.addEventListener("change", draw);
    draw();
    root.append(
      h.field("Data (one \"Label, value\" per line)", data),
      h.row(h.field("Chart type", type), h.field("Title", title), col.wrap),
      canvas,
      h.actions(h.btn("Download chart PNG", async function () {
        parse(); /* throws a clear error on bad data */
        await exportRender(h, 1600, 1067, render, "chart.png");
      })));
  });

  /* ---------- Circle Crop ---------- */
  R("circle-crop", function (root, h) {
    var loaded = null;
    var canvas = previewCanvas(h, 512, 512, 420);
    canvas.style.background = "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 0 0/24px 24px";
    var zoom = sliderField(h, "Zoom", 100, 300, 100, "%", draw);
    var offX = sliderField(h, "Move left / right", -50, 50, 0, "%", draw);
    var offY = sliderField(h, "Move up / down", -50, 50, 0, "%", draw);
    var outSize = h.select([["256", "256 × 256"], ["512", "512 × 512"],
      ["1024", "1024 × 1024"], ["2048", "2048 × 2048"]], "1024");
    singleImage(root, h, function (l) { loaded = l; draw(); });

    function render(ctx, size) {
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
      if (!loaded) {
        placeholder(ctx, size, size, "#06b6d4", "#3b82f6");
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.font = "700 " + size * 0.07 + "px Arial, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("Your photo here", size / 2, size / 2);
      } else {
        var scale = Math.max(size / loaded.w, size / loaded.h) * (+zoom.input.value) / 100;
        var dw = loaded.w * scale, dh = loaded.h * scale;
        var dx = (size - dw) / 2 + (+offX.input.value) / 100 * size;
        var dy = (size - dh) / 2 + (+offY.input.value) / 100 * size;
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
        ctx.drawImage(loaded.img, dx, dy, dw, dh);
      }
      ctx.restore();
    }
    function draw() { render(canvas.getContext("2d"), canvas.width); }
    draw();
    root.append(h.row(zoom.wrap, h.field("Output size", outSize)),
      h.row(offX.wrap, offY.wrap), canvas,
      h.note("The corners stay transparent — perfect for profile pictures. The chequered area is see-through."),
      h.actions(h.btn("Download circle PNG", async function () {
        if (!loaded) throw new Error("Choose an image first.");
        var size = +outSize.value;
        await exportRender(h, size, size, function (ctx) { render(ctx, size); },
          h.baseName(loaded.file.name) + "-circle.png");
      })));
  });

  /* ---------- Photo Censor ---------- */
  R("photo-censor", function (root, h) {
    var loaded = null, rects = [], drag = null;
    var canvas = previewCanvas(h, 1000, 700);
    canvas.style.touchAction = "none";
    canvas.style.cursor = "crosshair";
    var mode = h.select([["pixelate", "Pixelate"], ["blur", "Blur"], ["black", "Black box"]], "pixelate");
    var strength = sliderField(h, "Pixel / blur strength", 4, 40, 14, "", draw);
    singleImage(root, h, function (l) {
      loaded = l; rects = [];
      var scale = Math.min(1, 1600 / Math.max(l.w, l.h));
      canvas.width = Math.max(1, Math.round(l.w * scale));
      canvas.height = Math.max(1, Math.round(l.h * scale));
      draw();
    });

    function applyRect(ctx, r) {
      var x = Math.round(r.x), y = Math.round(r.y);
      var w = Math.round(r.w), hh = Math.round(r.h);
      if (w < 2 || hh < 2) return;
      if (r.mode === "black") { ctx.fillStyle = "#000000"; ctx.fillRect(x, y, w, hh); return; }
      if (r.mode === "blur") {
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip();
        try { ctx.filter = "blur(" + r.strength + "px)"; } catch (e) { /* older browser */ }
        var filterWorks = ctx.filter && ctx.filter !== "none";
        ctx.drawImage(loaded.img, 0, 0, canvas.width, canvas.height);
        ctx.restore();
        if (!filterWorks) pixelate(ctx, x, y, w, hh, r.strength);
        return;
      }
      pixelate(ctx, x, y, w, hh, r.strength);
    }
    function pixelate(ctx, x, y, w, hh, block) {
      var sw = Math.max(1, Math.round(w / block)), sh = Math.max(1, Math.round(hh / block));
      var tmp = h.canvas(sw, sh), tctx = tmp.getContext("2d");
      tctx.drawImage(canvas, x, y, w, hh, 0, 0, sw, sh);
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, sw, sh, x, y, w, hh);
      ctx.restore();
    }
    function draw() {
      var ctx = canvas.getContext("2d");
      if (!loaded) {
        placeholder(ctx, canvas.width, canvas.height, "#475569", "#0f172a");
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.font = "700 40px Arial, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("Upload a photo, then drag boxes over faces or text", canvas.width / 2, canvas.height / 2, canvas.width - 80);
        return;
      }
      ctx.drawImage(loaded.img, 0, 0, canvas.width, canvas.height);
      rects.forEach(function (r) { applyRect(ctx, r); });
      if (drag) {
        ctx.save();
        ctx.strokeStyle = "#ef4444"; ctx.lineWidth = Math.max(2, canvas.width / 400);
        ctx.setLineDash([10, 7]);
        ctx.strokeRect(drag.x, drag.y, drag.w, drag.h);
        ctx.restore();
      }
    }
    function pos(e) {
      var b = canvas.getBoundingClientRect();
      return {
        x: clamp((e.clientX - b.left) / b.width * canvas.width, 0, canvas.width),
        y: clamp((e.clientY - b.top) / b.height * canvas.height, 0, canvas.height)
      };
    }
    canvas.addEventListener("pointerdown", function (e) {
      if (!loaded) { h.toast("Choose an image first.", true); return; }
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      var p = pos(e);
      drag = { x0: p.x, y0: p.y, x: p.x, y: p.y, w: 0, h: 0 };
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var p = pos(e);
      drag.x = Math.min(drag.x0, p.x); drag.y = Math.min(drag.y0, p.y);
      drag.w = Math.abs(p.x - drag.x0); drag.h = Math.abs(p.y - drag.y0);
      draw();
    });
    function endDrag() {
      if (!drag) return;
      if (drag.w > 6 && drag.h > 6) {
        rects.push({ x: drag.x, y: drag.y, w: drag.w, h: drag.h,
          mode: mode.value, strength: +strength.input.value });
      }
      drag = null; draw();
    }
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", function () { drag = null; draw(); });
    draw();
    root.append(h.row(h.field("Censor style", mode), strength.wrap), canvas,
      h.note("Drag a rectangle over anything private — faces, number plates, addresses. Works with mouse or touch. Each box keeps the style selected when you drew it."),
      h.actions(
        h.btn("Undo last box", function () { rects.pop(); draw(); }, "ghost"),
        h.btn("Clear all", function () { rects = []; draw(); }, "ghost"),
        h.btn("Download censored PNG", async function () {
          if (!loaded) throw new Error("Choose an image first.");
          if (!rects.length) throw new Error("Drag at least one box over the area to hide.");
          drag = null; draw();
          await downloadCanvas(h, canvas, h.baseName(loaded.file.name) + "-censored.png");
        })));
  });

  /* ---------- Watermark Image ---------- */
  R("watermark-image", function (root, h) {
    var loaded = null;
    var text = h.input("text", "© Your Name");
    var canvas = previewCanvas(h, 1000, 700);
    var posSel = h.select([
      ["br", "Bottom right"], ["bl", "Bottom left"], ["tr", "Top right"], ["tl", "Top left"],
      ["center", "Centre"], ["tiled", "Tiled across image"]
    ], "br");
    var opacity = sliderField(h, "Opacity", 5, 100, 55, "%", draw);
    var size = sliderField(h, "Text size", 2, 14, 5, "% of width", draw);
    var rotation = sliderField(h, "Rotation", -45, 45, 0, "°", draw);
    var col = colorField(h, "Colour", "#ffffff", draw);
    singleImage(root, h, function (l) {
      loaded = l;
      var scale = Math.min(1, 1200 / Math.max(l.w, l.h));
      canvas.width = Math.max(1, Math.round(l.w * scale));
      canvas.height = Math.max(1, Math.round(l.h * scale));
      draw();
    });
    text.addEventListener("input", draw);
    posSel.addEventListener("change", draw);

    function render(ctx, w, hh) {
      if (loaded) ctx.drawImage(loaded.img, 0, 0, w, hh);
      else placeholder(ctx, w, hh, "#0ea5e9", "#6366f1");
      var t = text.value.trim();
      if (!t) return;
      var fs = Math.max(10, w * (+size.input.value) / 100);
      ctx.font = "700 " + fs + "px Arial, sans-serif";
      ctx.fillStyle = col.input.value;
      ctx.globalAlpha = (+opacity.input.value) / 100;
      ctx.textBaseline = "middle";
      var tw = ctx.measureText(t).width, pad = w * 0.03, rot = (+rotation.input.value) * Math.PI / 180;
      function stamp(cx, cy) {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
        ctx.textAlign = "center";
        ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = fs * 0.12;
        ctx.fillText(t, 0, 0);
        ctx.restore();
      }
      if (posSel.value === "tiled") {
        var stepX = tw + fs * 2.2, stepY = fs * 3.4;
        for (var y = stepY / 2; y < hh + stepY; y += stepY)
          for (var x = stepX / 2; x < w + stepX; x += stepX) stamp(x, y);
      } else {
        var cx = posSel.value === "center" ? w / 2
          : (posSel.value.charAt(1) === "l" ? pad + tw / 2 : w - pad - tw / 2);
        var cy = posSel.value === "center" ? hh / 2
          : (posSel.value.charAt(0) === "t" ? pad + fs / 2 : hh - pad - fs / 2);
        stamp(cx, cy);
      }
      ctx.globalAlpha = 1;
    }
    function draw() { render(canvas.getContext("2d"), canvas.width, canvas.height); }
    draw();
    root.append(h.field("Watermark text", text),
      h.row(h.field("Position", posSel), col.wrap),
      h.row(opacity.wrap, size.wrap, rotation.wrap), canvas,
      h.actions(h.btn("Download watermarked PNG", async function () {
        if (!loaded) throw new Error("Choose an image first.");
        if (!text.value.trim()) throw new Error("Enter watermark text.");
        await exportRender(h, loaded.w, loaded.h, render,
          h.baseName(loaded.file.name) + "-watermarked.png");
      })));
  });

  /* ---------- Add Text to Image ---------- */
  R("add-text-image", function (root, h) {
    var loaded = null;
    var text = h.textarea("Your text (Enter for a new line)", 2);
    text.value = "Hello from ToolsForAll!";
    var canvas = previewCanvas(h, 1000, 700);
    var size = sliderField(h, "Font size", 2, 18, 7, "% of width", draw);
    var posX = sliderField(h, "Horizontal position", 0, 100, 50, "%", draw);
    var posY = sliderField(h, "Vertical position", 0, 100, 82, "%", draw);
    var col = colorField(h, "Text colour", "#ffffff", draw);
    var bold = h.checkbox("Bold", true);
    var pill = h.checkbox("Background pill behind text", true);
    var font = h.select([["Arial, sans-serif", "Sans"], ["Georgia, serif", "Serif"],
      ["'Courier New', monospace", "Mono"], ["Impact, 'Arial Black', sans-serif", "Impact"]],
      "Arial, sans-serif");
    singleImage(root, h, function (l) {
      loaded = l;
      var scale = Math.min(1, 1200 / Math.max(l.w, l.h));
      canvas.width = Math.max(1, Math.round(l.w * scale));
      canvas.height = Math.max(1, Math.round(l.h * scale));
      draw();
    });
    text.addEventListener("input", draw);
    font.addEventListener("change", draw);
    [bold.input, pill.input].forEach(function (i) { i.addEventListener("change", draw); });

    function render(ctx, w, hh) {
      if (loaded) ctx.drawImage(loaded.img, 0, 0, w, hh);
      else placeholder(ctx, w, hh, "#ec4899", "#f59e0b");
      var t = text.value;
      if (!t.trim()) return;
      var fs = Math.max(10, w * (+size.input.value) / 100);
      ctx.font = (bold.input.checked ? "700 " : "") + fs + "px " + font.value;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      var lines = wrapLines(ctx, t, w * 0.92);
      var lh = fs * 1.22, blockH = lines.length * lh;
      var blockW = Math.max.apply(null, lines.map(function (l) {
        return ctx.measureText(l).width;
      }));
      var cx = w * (+posX.input.value) / 100, cy = hh * (+posY.input.value) / 100;
      if (pill.input.checked) {
        ctx.fillStyle = "rgba(0,0,0,0.55)";
        roundedPath(ctx, cx - blockW / 2 - fs * 0.55, cy - blockH / 2 - fs * 0.32,
          blockW + fs * 1.1, blockH + fs * 0.64, fs * 0.45);
        ctx.fill();
      } else {
        ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = fs * 0.16;
      }
      ctx.fillStyle = col.input.value;
      lines.forEach(function (line, i) {
        ctx.fillText(line, cx, cy - blockH / 2 + lh * (i + 0.5));
      });
      ctx.shadowBlur = 0;
    }
    function draw() { render(canvas.getContext("2d"), canvas.width, canvas.height); }
    draw();
    root.append(h.field("Text", text),
      h.row(h.field("Font", font), col.wrap),
      h.row(size.wrap, posX.wrap, posY.wrap),
      h.row(bold.wrap, pill.wrap), canvas,
      h.actions(h.btn("Download PNG", async function () {
        if (!text.value.trim()) throw new Error("Enter some text first.");
        var w = loaded ? loaded.w : 1000, hh = loaded ? loaded.h : 700;
        await exportRender(h, w, hh, render,
          (loaded ? h.baseName(loaded.file.name) : "image") + "-text.png");
      })));
  });

  /* ---------- GIF Maker ---------- */
  R("gif-maker", function (root, h) {
    var multi = multiImages(root, h, "Drop 2 or more images here or click to choose");
    var delay = h.input("number", 400); delay.min = 20; delay.max = 10000; delay.step = 20;
    var widthIn = h.input("number", 480); widthIn.min = 64; widthIn.max = 1280;
    var out = h.resultBox();
    root.append(
      h.row(h.field("Delay per frame (ms)", delay), h.field("GIF width (px)", widthIn)),
      h.note("Frames play in list order — use ↑ ↓ to reorder. All frames are centre-cropped to the first image's shape."),
      h.actions(h.btn("Make GIF", async function () {
        var files = multi.require(2);
        if (files.length > 40) throw new Error("Keep it to 40 frames or fewer — GIFs get huge fast.");
        var ms = clamp(Math.round(+delay.value) || 400, 20, 10000);
        var W = clamp(Math.round(+widthIn.value) || 480, 64, 1280);
        h.show(out, "<p class='note'>Loading GIF encoder…</p>");
        await h.loadScript(h.CDN.gif);
        if (typeof GIF === "undefined") throw new Error("GIF encoder failed to load. Check your connection and retry.");
        /* gif.js spawns a Web Worker; a cross-origin worker URL is blocked,
           so fetch the worker script and hand it over as a same-origin Blob. */
        var workerUrl;
        try {
          var resp = await fetch(h.CDN.gifWorker);
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          workerUrl = URL.createObjectURL(new Blob([await resp.text()],
            { type: "application/javascript" }));
        } catch (e) {
          throw new Error("Could not load the GIF worker script. Check your internet connection and retry.");
        }
        var loadedImgs = [];
        for (var i = 0; i < files.length; i++) loadedImgs.push(await h.loadImage(files[i]));
        var H = Math.max(1, Math.round(W * loadedImgs[0].h / loadedImgs[0].w));
        var gif = new GIF({ workers: 2, quality: 10, width: W, height: H,
          workerScript: workerUrl, background: "#ffffff" });
        loadedImgs.forEach(function (l) {
          var c = h.canvas(W, H), ctx = c.getContext("2d");
          ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
          var scale = Math.max(W / l.w, H / l.h);
          var dw = l.w * scale, dh = l.h * scale;
          ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
          ctx.drawImage(l.img, (W - dw) / 2, (H - dh) / 2, dw, dh);
          gif.addFrame(c, { copy: true, delay: ms });
        });
        var blob = await new Promise(function (resolve, reject) {
          var timer = setTimeout(function () {
            reject(new Error("GIF encoding timed out. Try fewer frames or a smaller width."));
          }, 90000);
          gif.on("progress", function (p) {
            h.show(out, "<p class='note'>Encoding GIF… " + Math.round(p * 100) + "%</p>");
          });
          gif.on("finished", function (b) { clearTimeout(timer); resolve(b); });
          try { gif.render(); } catch (e) { clearTimeout(timer); reject(e); }
        }).finally(function () { URL.revokeObjectURL(workerUrl); });
        h.show(out, "<h3>✅ GIF ready</h3>" + h.statsRow([
          ["Frames", files.length], ["Size", h.fmtBytes(blob.size)],
          ["Dimensions", W + " × " + H + " px"], ["Delay", ms + " ms/frame"]
        ]));
        var prev = h.el("img", "preview-img");
        prev.src = URL.createObjectURL(blob); prev.alt = "Your GIF";
        prev.style.maxWidth = "100%";
        out.appendChild(prev);
        out.appendChild(h.actions(h.btn("Download GIF", function () {
          h.download(blob, "animation.gif");
        })));
      })), out);
  });

  /* ---------- SVG to PNG ---------- */
  R("svg-to-png", function (root, h) {
    var code = h.textarea("…or paste SVG code here", 6);
    code.value = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 200\">" +
      "<circle cx=\"100\" cy=\"100\" r=\"80\" fill=\"#4f46e5\"/>" +
      "<text x=\"100\" y=\"112\" font-size=\"34\" fill=\"#ffffff\" text-anchor=\"middle\" font-family=\"Arial\">SVG</text></svg>";
    var widthIn = h.input("number", 1024); widthIn.min = 1; widthIn.max = 8000;
    var heightIn = h.input("number", 1024); heightIn.min = 1; heightIn.max = 8000;
    var bg = h.select([["transparent", "Transparent"], ["#ffffff", "White"],
      ["#000000", "Black"]], "transparent");
    var canvas = previewCanvas(h, 512, 512, 480);
    canvas.style.background = "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 0 0/24px 24px";
    var fileName = "image";

    var drop = h.fileDrop({
      label: "Drop an .svg file here or click to choose", accept: ".svg,image/svg+xml",
      onFiles: async function (files) {
        var f = files[0];
        if (!/\.svg$/i.test(f.name) && f.type !== "image/svg+xml")
          throw new Error("Please choose an .svg file.");
        fileName = h.baseName(f.name);
        code.value = await h.readText(f);
        suggestSize();
        await render();
      }
    });
    function suggestSize() {
      var m = code.value.match(/viewBox\s*=\s*["']\s*[\d.+-]+\s+[\d.+-]+\s+([\d.]+)\s+([\d.]+)/);
      var wm = code.value.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/);
      var hm = code.value.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/);
      var w = wm ? +wm[1] : m ? +m[1] : 0, hh = hm ? +hm[1] : m ? +m[2] : 0;
      if (w > 0 && hh > 0) {
        var scale = 1024 / Math.max(w, hh);
        widthIn.value = Math.max(1, Math.round(w * scale));
        heightIn.value = Math.max(1, Math.round(hh * scale));
      }
    }
    function sanitize(svg) {
      return svg
        .replace(/<\?xml[\s\S]*?\?>/g, "")
        .replace(/<!DOCTYPE[\s\S]*?>/g, "")
        .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
        .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "")
        .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "")
        .replace(/(href|xlink:href)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, "$1=$2#$2");
    }
    async function render() {
      var raw = code.value.trim();
      if (!/<svg[\s>]/i.test(raw)) throw new Error("That does not look like SVG code — it should contain an <svg> tag.");
      var W = clamp(Math.round(+widthIn.value) || 1024, 1, 8000);
      var H = clamp(Math.round(+heightIn.value) || 1024, 1, 8000);
      var svg = sanitize(raw);
      if (!/xmlns\s*=/.test(svg)) svg = svg.replace(/<svg/i, "<svg xmlns=\"http://www.w3.org/2000/svg\"");
      /* Force intrinsic size so every browser rasterises at full resolution. */
      svg = svg.replace(/<svg([^>]*)>/i, function (m, attrs) {
        attrs = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
        return "<svg" + attrs + " width=\"" + W + "\" height=\"" + H + "\">";
      });
      var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      try {
        var img = await new Promise(function (resolve, reject) {
          var i = new Image();
          i.onload = function () { resolve(i); };
          i.onerror = function () { reject(new Error("Could not render that SVG. Check the code for errors.")); };
          i.src = url;
        });
        canvas.width = W; canvas.height = H;
        var ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, W, H);
        if (bg.value !== "transparent") { ctx.fillStyle = bg.value; ctx.fillRect(0, 0, W, H); }
        ctx.drawImage(img, 0, 0, W, H);
      } finally { URL.revokeObjectURL(url); }
    }
    var debounce;
    code.addEventListener("input", function () {
      clearTimeout(debounce);
      debounce = setTimeout(function () { render().catch(function () { /* mid-typing */ }); }, 500);
    });
    [widthIn, heightIn].forEach(function (i) {
      i.addEventListener("change", function () { render().catch(function (e) { h.toast(e.message, true); }); });
    });
    bg.addEventListener("change", function () { render().catch(function (e) { h.toast(e.message, true); }); });
    render().catch(function () { /* sample always renders */ });
    root.append(drop, h.field("SVG code", code),
      h.row(h.field("Width (px)", widthIn), h.field("Height (px)", heightIn),
        h.field("Background", bg)),
      canvas,
      h.note("Scripts inside the SVG are stripped before rendering, for safety."),
      h.actions(h.btn("Download PNG", async function () {
        await render();
        await downloadCanvas(h, canvas, fileName + ".png");
      })));
  });

  /* ---------- Image to Base64 ---------- */
  R("image-to-base64", function (root, h) {
    var out = h.resultBox();
    var drop = h.fileDrop({
      label: "Drop an image here or click to choose",
      accept: "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif,image/svg+xml,.svg",
      onFiles: async function (files) {
        var f = files[0];
        if (!isImage(f)) throw new Error("Please choose an image file.");
        var dataUri = await new Promise(function (resolve, reject) {
          var r = new FileReader();
          r.onload = function () { resolve(r.result); };
          r.onerror = function () { reject(new Error("Could not read that file.")); };
          r.readAsDataURL(f);
        });
        var b64 = dataUri.slice(dataUri.indexOf(",") + 1);
        var dims = "—";
        try { var l = await h.loadImage(f); dims = l.w + " × " + l.h + " px"; }
        catch (e) { /* e.g. SVG without intrinsic size */ }
        var overhead = f.size ? Math.round((dataUri.length - f.size) / f.size * 100) : 0;
        h.show(out, "<h3>✅ Encoded</h3>" + h.statsRow([
          ["File", f.name], ["Type", f.type || "image"],
          ["Dimensions", dims], ["File size", h.fmtBytes(f.size)],
          ["Data URI length", h.fmtNum(dataUri.length, 0) + " chars"],
          ["Overhead", "+" + overhead + "%"]
        ]));
        var prev = h.el("img", "preview-img");
        prev.src = dataUri; prev.alt = "Your image";
        prev.style.maxWidth = "320px"; prev.style.display = "block";
        out.appendChild(prev);
        var uriBox = h.textarea("", 5); uriBox.value = dataUri; uriBox.readOnly = true;
        var css = "background-image: url(\"" + dataUri + "\");";
        var cssBox = h.textarea("", 3); cssBox.value = css; cssBox.readOnly = true;
        out.append(
          h.field("Data URI (paste into HTML src or CSS)", uriBox),
          h.actions(
            h.copyBtn(function () { return dataUri; }, "Copy data URI"),
            h.copyBtn(function () { return b64; }, "Copy Base64 only"),
            h.btn("Download .txt", function () {
              h.downloadText(dataUri, h.baseName(f.name) + "-base64.txt");
            }, "ghost")),
          h.field("CSS snippet", cssBox),
          h.actions(h.copyBtn(function () { return css; }, "Copy CSS")));
        if (f.size > 512 * 1024)
          out.appendChild(h.note("Heads up: this file is over 512 KB. Base64 in HTML/CSS makes pages slow — a normal image file is usually better at this size."));
      }
    });
    root.append(drop,
      h.note("Turns an image into text you can embed directly in HTML or CSS — handy for small icons and logos. Nothing is uploaded."),
      out);
  });

  /* ---------- Bulk Resize Images ---------- */
  R("bulk-resize-images", function (root, h) {
    var multi = multiImages(root, h, "Drop multiple images here or click to choose");
    var modeSel = h.select([["dims", "Fit within max width / height"],
      ["kb", "Each file under a target KB"]], "dims");
    var maxW = h.input("number", 1200); maxW.min = 1; maxW.max = 12000;
    var maxH = h.input("number", 1200); maxH.min = 1; maxH.max = 12000;
    var targetKB = h.input("number", 200); targetKB.min = 5; targetKB.max = 20000;
    var fmt = h.select([["image/jpeg", "JPG"], ["image/png", "PNG"], ["image/webp", "WebP"]], "image/jpeg");
    var quality = sliderField(h, "Quality (JPG/WebP)", 10, 100, 85, "%");
    var dimsRow = h.row(h.field("Max width (px)", maxW), h.field("Max height (px)", maxH));
    var kbRow = h.row(h.field("Target size per file (KB)", targetKB));
    kbRow.style.display = "none";
    modeSel.addEventListener("change", function () {
      dimsRow.style.display = modeSel.value === "dims" ? "" : "none";
      kbRow.style.display = modeSel.value === "kb" ? "" : "none";
    });
    var out = h.resultBox();

    function drawTo(hh, img, w, hgt, bgFill) {
      var c = hh.canvas(w, hgt), ctx = c.getContext("2d");
      if (bgFill) { ctx.fillStyle = bgFill; ctx.fillRect(0, 0, w, hgt); }
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, hgt);
      return c;
    }
    /* Shrink one canvas under targetBytes: quality search, then scale down. */
    async function fitKB(canvas, targetBytes, mime) {
      var work = canvas, scale = 1;
      for (var attempt = 0; attempt < 16; attempt++) {
        if (mime === "image/png") {
          var png = await h.canvasBlob(work, mime);
          if (png.size <= targetBytes || Math.min(work.width, work.height) <= 32)
            return { blob: png, canvas: work, under: png.size <= targetBytes };
        } else {
          var lo = 0.05, hi = 0.98, best = null;
          for (var i = 0; i < 11; i++) {
            var q = (lo + hi) / 2;
            var b = await h.canvasBlob(work, mime, q);
            if (b.size <= targetBytes) { best = b; lo = q; } else hi = q;
          }
          if (best) {
            var maxB = await h.canvasBlob(work, mime, 0.98);
            if (maxB.size <= targetBytes) best = maxB;
            return { blob: best, canvas: work, under: true };
          }
          if (Math.min(work.width, work.height) <= 32) {
            var small = await h.canvasBlob(work, mime, 0.05);
            return { blob: small, canvas: work, under: small.size <= targetBytes };
          }
        }
        scale *= 0.82;
        work = drawTo(h, canvas, Math.max(1, Math.round(canvas.width * scale)),
          Math.max(1, Math.round(canvas.height * scale)),
          mime === "image/jpeg" ? "#ffffff" : null);
      }
      throw new Error("Could not reach that target size. Try a larger KB value.");
    }

    root.append(h.field("Resize mode", modeSel), dimsRow, kbRow,
      h.row(h.field("Output format", fmt)), quality.wrap,
      h.note("Images are never enlarged in max-size mode. Results download together as one ZIP."),
      h.actions(h.btn("Resize all & download ZIP", async function () {
        var files = multi.require(1);
        var mime = fmt.value, ext = extFor(mime);
        var mw = clamp(Math.round(+maxW.value) || 1200, 1, 12000);
        var mh = clamp(Math.round(+maxH.value) || 1200, 1, 12000);
        var kb = clamp(Math.round(+targetKB.value) || 200, 5, 20000);
        h.show(out, "<p class='note'>Loading ZIP library…</p>");
        await h.loadScript(h.CDN.jszip);
        if (typeof JSZip === "undefined") throw new Error("ZIP library failed to load. Check your connection and retry.");
        var zip = new JSZip(), used = {}, lines = [], totalIn = 0, totalOut = 0;
        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          h.show(out, "<p class='note'>Processing " + (i + 1) + " of " + files.length +
            ": " + h.esc(f.name) + "…</p>");
          var l = await h.loadImage(f);
          var blob, ow, oh, warn = "";
          if (modeSel.value === "dims") {
            var s = Math.min(1, mw / l.w, mh / l.h);
            ow = Math.max(1, Math.round(l.w * s)); oh = Math.max(1, Math.round(l.h * s));
            var c1 = drawTo(h, l.img, ow, oh, mime === "image/jpeg" ? "#ffffff" : null);
            blob = await h.canvasBlob(c1, mime, (+quality.input.value) / 100);
          } else {
            var c2 = drawTo(h, l.img, l.w, l.h, mime === "image/jpeg" ? "#ffffff" : null);
            var fit = await fitKB(c2, kb * 1024, mime);
            blob = fit.blob; ow = fit.canvas.width; oh = fit.canvas.height;
            if (!fit.under) warn = " (still above " + kb + " KB)";
          }
          var name = h.baseName(f.name) + "-resized." + ext;
          if (used[name]) name = h.baseName(f.name) + "-resized-" + (i + 1) + "." + ext;
          used[name] = true;
          zip.file(name, blob);
          totalIn += f.size; totalOut += blob.size;
          lines.push([name, ow + " × " + oh, h.fmtBytes(f.size) + " → " + h.fmtBytes(blob.size) + warn]);
        }
        h.show(out, "<p class='note'>Zipping " + files.length + " image(s)…</p>");
        var zipBlob = await zip.generateAsync({ type: "blob" });
        h.show(out, "<h3>✅ Done</h3>" + h.statsRow([
          ["Images", files.length], ["Before", h.fmtBytes(totalIn)],
          ["After", h.fmtBytes(totalOut)], ["ZIP size", h.fmtBytes(zipBlob.size)]
        ]) + h.table(["File", "Dimensions", "Size"], lines));
        out.appendChild(h.actions(h.btn("Download ZIP again", function () {
          h.download(zipBlob, "resized-images.zip");
        }, "ghost")));
        h.download(zipBlob, "resized-images.zip");
      })), out);
  });

  /* ---------- Change Image DPI ---------- */
  /* Rewrites only the density metadata (JPEG JFIF APP0 / PNG pHYs chunk);
     pixels are untouched, so print size changes but quality does not. */
  var CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++)
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function readDpi(buf) {
    /* Returns {kind:"jpeg"|"png", dpi:number|null} or null if neither. */
    if (buf.length > 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
      var i = 2;
      while (i + 4 <= buf.length) {
        if (buf[i] !== 0xFF) break;
        var marker = buf[i + 1];
        if (marker === 0xDA || marker === 0xD9) break; /* start of scan / end */
        var len = (buf[i + 2] << 8) | buf[i + 3];
        if (len < 2 || i + 2 + len > buf.length) break;
        if (marker === 0xE0 && len >= 16 &&
            buf[i + 4] === 0x4A && buf[i + 5] === 0x46 && buf[i + 6] === 0x49 &&
            buf[i + 7] === 0x46 && buf[i + 8] === 0) {
          var units = buf[i + 11];
          var xd = (buf[i + 12] << 8) | buf[i + 13];
          if (units === 1 && xd > 0) return { kind: "jpeg", dpi: xd };
          if (units === 2 && xd > 0) return { kind: "jpeg", dpi: Math.round(xd * 2.54) };
          return { kind: "jpeg", dpi: null };
        }
        i += 2 + len;
      }
      return { kind: "jpeg", dpi: null };
    }
    var PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
    if (buf.length > 8 && PNG_SIG.every(function (b, i) { return buf[i] === b; })) {
      var j = 8;
      while (j + 12 <= buf.length) {
        var clen = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
        var type = String.fromCharCode(buf[j + 4], buf[j + 5], buf[j + 6], buf[j + 7]);
        if (type === "pHYs" && clen >= 9 && j + 12 + clen <= buf.length) {
          var ppu = ((buf[j + 8] << 24) | (buf[j + 9] << 16) |
            (buf[j + 10] << 8) | buf[j + 11]) >>> 0;
          var unit = buf[j + 16];
          if (unit === 1 && ppu > 0) return { kind: "png", dpi: Math.round(ppu * 0.0254) };
          return { kind: "png", dpi: null };
        }
        if (type === "IEND" || type === "IDAT") break;
        j += 12 + clen;
      }
      return { kind: "png", dpi: null };
    }
    return null;
  }
  function writeDpi(buf, dpi) {
    var info = readDpi(buf);
    if (!info) throw new Error("Only JPG and PNG files carry DPI metadata. Convert the image to JPG or PNG first.");
    if (info.kind === "jpeg") {
      var i = 2;
      while (i + 4 <= buf.length) {
        if (buf[i] !== 0xFF) break;
        var marker = buf[i + 1];
        if (marker === 0xDA || marker === 0xD9) break;
        var len = (buf[i + 2] << 8) | buf[i + 3];
        if (len < 2 || i + 2 + len > buf.length) break;
        if (marker === 0xE0 && len >= 16 &&
            buf[i + 4] === 0x4A && buf[i + 5] === 0x46 && buf[i + 6] === 0x49 &&
            buf[i + 7] === 0x46 && buf[i + 8] === 0) {
          var outJ = new Uint8Array(buf);
          outJ[i + 11] = 1; /* units: dots per inch */
          outJ[i + 12] = (dpi >> 8) & 0xFF; outJ[i + 13] = dpi & 0xFF;
          outJ[i + 14] = (dpi >> 8) & 0xFF; outJ[i + 15] = dpi & 0xFF;
          return outJ;
        }
        i += 2 + len;
      }
      /* No JFIF header yet — insert a minimal APP0 segment after the SOI. */
      var seg = new Uint8Array([0xFF, 0xE0, 0x00, 0x10,
        0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01,
        (dpi >> 8) & 0xFF, dpi & 0xFF, (dpi >> 8) & 0xFF, dpi & 0xFF, 0x00, 0x00]);
      var joined = new Uint8Array(buf.length + seg.length);
      joined.set(buf.slice(0, 2), 0);
      joined.set(seg, 2);
      joined.set(buf.slice(2), 2 + seg.length);
      return joined;
    }
    /* PNG: patch or insert the pHYs chunk (pixels-per-metre + unit=1). */
    var ppm = Math.round(dpi / 0.0254);
    var j = 8, ihdrEnd = -1;
    while (j + 12 <= buf.length) {
      var clen = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
      var type = String.fromCharCode(buf[j + 4], buf[j + 5], buf[j + 6], buf[j + 7]);
      if (j + 12 + clen > buf.length) break;
      if (type === "IHDR") ihdrEnd = j + 12 + clen;
      if (type === "pHYs" && clen >= 9) {
        var outP = new Uint8Array(buf);
        var d = j + 8; /* data start */
        outP[d] = (ppm >>> 24) & 0xFF; outP[d + 1] = (ppm >>> 16) & 0xFF;
        outP[d + 2] = (ppm >>> 8) & 0xFF; outP[d + 3] = ppm & 0xFF;
        outP[d + 4] = (ppm >>> 24) & 0xFF; outP[d + 5] = (ppm >>> 16) & 0xFF;
        outP[d + 6] = (ppm >>> 8) & 0xFF; outP[d + 7] = ppm & 0xFF;
        outP[d + 8] = 1;
        var crc = crc32(outP.slice(j + 4, j + 8 + clen));
        var cp = j + 8 + clen;
        outP[cp] = (crc >>> 24) & 0xFF; outP[cp + 1] = (crc >>> 16) & 0xFF;
        outP[cp + 2] = (crc >>> 8) & 0xFF; outP[cp + 3] = crc & 0xFF;
        return outP;
      }
      if (type === "IDAT" || type === "IEND") break;
      j += 12 + clen;
    }
    if (ihdrEnd < 0) throw new Error("That PNG looks damaged (no IHDR chunk).");
    var chunk = new Uint8Array(21); /* len + type + 9 data + crc */
    chunk[3] = 9;
    chunk[4] = 0x70; chunk[5] = 0x48; chunk[6] = 0x59; chunk[7] = 0x73; /* pHYs */
    chunk[8] = (ppm >>> 24) & 0xFF; chunk[9] = (ppm >>> 16) & 0xFF;
    chunk[10] = (ppm >>> 8) & 0xFF; chunk[11] = ppm & 0xFF;
    chunk[12] = (ppm >>> 24) & 0xFF; chunk[13] = (ppm >>> 16) & 0xFF;
    chunk[14] = (ppm >>> 8) & 0xFF; chunk[15] = ppm & 0xFF;
    chunk[16] = 1;
    var crc2 = crc32(chunk.slice(4, 17));
    chunk[17] = (crc2 >>> 24) & 0xFF; chunk[18] = (crc2 >>> 16) & 0xFF;
    chunk[19] = (crc2 >>> 8) & 0xFF; chunk[20] = crc2 & 0xFF;
    var out2 = new Uint8Array(buf.length + chunk.length);
    out2.set(buf.slice(0, ihdrEnd), 0);
    out2.set(chunk, ihdrEnd);
    out2.set(buf.slice(ihdrEnd), ihdrEnd + chunk.length);
    return out2;
  }

  R("change-image-dpi", function (root, h) {
    var file = null, buf = null, info = null, dims = null;
    var infoBox = h.resultBox(), out = h.resultBox();
    var preset = h.select([["72", "72 DPI — screen"], ["150", "150 DPI — draft print"],
      ["200", "200 DPI"], ["300", "300 DPI — print / exam forms"], ["custom", "Custom…"]], "300");
    var custom = h.input("number", 300); custom.min = 1; custom.max = 2400;
    custom.disabled = true;
    preset.addEventListener("change", function () {
      custom.disabled = preset.value !== "custom";
      if (!custom.disabled) custom.focus();
    });
    var drop = h.fileDrop({
      label: "Drop a JPG or PNG here or click to choose",
      accept: "image/jpeg,image/png,.jpg,.jpeg,.png",
      onFiles: async function (files) {
        file = files[0];
        buf = new Uint8Array(await h.readBuffer(file));
        info = readDpi(buf);
        if (!info) throw new Error("Only JPG and PNG files carry DPI metadata. Convert the image to JPG or PNG first.");
        dims = null;
        try { var l = await h.loadImage(file); dims = [l.w, l.h]; } catch (e) { /* still editable */ }
        var pairs = [["File", file.name], ["Format", info.kind.toUpperCase()],
          ["Current DPI", info.dpi ? info.dpi + " DPI" : "not set (apps assume 72)"],
          ["Size", h.fmtBytes(file.size)]];
        if (dims) {
          pairs.push(["Pixels", dims[0] + " × " + dims[1] + " px"]);
          if (info.dpi) pairs.push(["Print size now",
            (dims[0] / info.dpi).toFixed(2) + " × " + (dims[1] / info.dpi).toFixed(2) + " inch"]);
        }
        h.show(infoBox, h.statsRow(pairs));
        out.hidden = true;
      }
    });
    root.append(drop, infoBox,
      h.row(h.field("New DPI", preset), h.field("Custom DPI", custom)),
      h.note("Only the DPI metadata changes — pixels and quality stay exactly the same, so the print size changes but the image does not get sharper. Note: a few apps read EXIF resolution instead of this value."),
      h.actions(h.btn("Set DPI & download", function () {
        if (!file || !buf) throw new Error("Choose a JPG or PNG first.");
        var dpi = preset.value === "custom" ? Math.round(+custom.value) : +preset.value;
        if (!dpi || dpi < 1 || dpi > 2400) throw new Error("Enter a DPI between 1 and 2400.");
        var outBuf = writeDpi(buf, dpi);
        var check = readDpi(outBuf);
        var blob = new Blob([outBuf],
          { type: info.kind === "png" ? "image/png" : "image/jpeg" });
        var name = h.baseName(file.name) + "-" + dpi + "dpi." +
          (info.kind === "png" ? "png" : "jpg");
        var pairs = [["DPI before", info.dpi ? info.dpi + " DPI" : "not set"],
          ["DPI after", (check && check.dpi ? check.dpi : dpi) + " DPI"],
          ["File size", h.fmtBytes(blob.size)]];
        if (dims) pairs.push(["Print size now",
          (dims[0] / dpi).toFixed(2) + " × " + (dims[1] / dpi).toFixed(2) + " inch"]);
        h.show(out, "<h3>✅ DPI updated</h3>" + h.statsRow(pairs));
        h.download(blob, name);
      })), out);
  });

  /* ---------- Screenshot Beautifier ---------- */
  R("screenshot-beautifier", function (root, h) {
    var loaded = null;
    var GRADIENTS = [
      ["Sunset", "#f59e0b", "#ef4444"], ["Ocean", "#06b6d4", "#3b82f6"],
      ["Grape", "#8b5cf6", "#ec4899"], ["Mint", "#34d399", "#0ea5e9"],
      ["Peach", "#fda4af", "#fbbf24"], ["Midnight", "#1e293b", "#475569"],
      ["Forest", "#166534", "#84cc16"], ["Candy", "#f472b6", "#a78bfa"]
    ];
    var preset = h.select(GRADIENTS.map(function (g, i) { return [String(i), g[0]]; }), "1");
    var canvas = previewCanvas(h, 1100, 760);
    var padding = sliderField(h, "Padding", 2, 30, 10, "%", draw);
    var radius = sliderField(h, "Corner radius", 0, 60, 18, "px", draw);
    var shadow = sliderField(h, "Shadow strength", 0, 100, 55, "%", draw);
    var angle = h.select([["diag", "Diagonal"], ["vert", "Top to bottom"],
      ["horiz", "Left to right"]], "diag");
    singleImage(root, h, function (l) { loaded = l; draw(); },
      "Drop a screenshot here or click to choose");
    preset.addEventListener("change", draw);
    angle.addEventListener("change", draw);

    function dims() {
      var iw = loaded ? loaded.w : 880, ih = loaded ? loaded.h : 560;
      var pad = Math.round(iw * (+padding.input.value) / 100);
      return { iw: iw, ih: ih, pad: pad, w: iw + pad * 2, h: ih + pad * 2 };
    }
    function render(ctx, w, hh, d) {
      var g = GRADIENTS[+preset.value] || GRADIENTS[0];
      var grad = angle.value === "vert" ? ctx.createLinearGradient(0, 0, 0, hh)
        : angle.value === "horiz" ? ctx.createLinearGradient(0, 0, w, 0)
        : ctx.createLinearGradient(0, 0, w, hh);
      grad.addColorStop(0, g[1]); grad.addColorStop(1, g[2]);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, w, hh);
      var s = w / d.w; /* render scale vs natural size */
      var x = d.pad * s, y = d.pad * s, iw = d.iw * s, ih = d.ih * s;
      var r = (+radius.input.value) * s;
      var sh = (+shadow.input.value) / 100;
      if (sh > 0) {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0," + (0.45 * sh) + ")";
        ctx.shadowBlur = 60 * sh * s;
        ctx.shadowOffsetY = 24 * sh * s;
        ctx.fillStyle = "#ffffff";
        roundedPath(ctx, x, y, iw, ih, r); ctx.fill();
        ctx.restore();
      }
      ctx.save();
      roundedPath(ctx, x, y, iw, ih, r); ctx.clip();
      if (loaded) {
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
        ctx.drawImage(loaded.img, x, y, iw, ih);
      } else {
        /* Fake app window so the preview shows the effect pre-upload. */
        ctx.fillStyle = "#ffffff"; ctx.fillRect(x, y, iw, ih);
        ctx.fillStyle = "#f1f5f9"; ctx.fillRect(x, y, iw, ih * 0.11);
        ["#ef4444", "#f59e0b", "#22c55e"].forEach(function (c, i) {
          ctx.beginPath();
          ctx.arc(x + iw * 0.045 + i * iw * 0.045, y + ih * 0.055, ih * 0.022, 0, Math.PI * 2);
          ctx.fillStyle = c; ctx.fill();
        });
        ctx.fillStyle = "#e2e8f0";
        [0.78, 0.62, 0.7, 0.45].forEach(function (fw, i) {
          roundedPath(ctx, x + iw * 0.07, y + ih * (0.22 + i * 0.16),
            iw * fw, ih * 0.07, ih * 0.035);
          ctx.fill();
        });
        ctx.fillStyle = "#64748b";
        ctx.font = "600 " + Math.max(12, ih * 0.045) + "px Arial, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("Your screenshot here", x + iw / 2, y + ih * 0.92);
      }
      ctx.restore();
    }
    function draw() {
      var d = dims();
      var scale = Math.min(1, 1100 / d.w);
      canvas.width = Math.max(1, Math.round(d.w * scale));
      canvas.height = Math.max(1, Math.round(d.h * scale));
      render(canvas.getContext("2d"), canvas.width, canvas.height, d);
    }
    draw();
    root.append(h.row(h.field("Gradient", preset), h.field("Direction", angle)),
      h.row(padding.wrap, radius.wrap, shadow.wrap), canvas,
      h.note("Great for LinkedIn, Product Hunt and app-store posts. Download is full resolution."),
      h.actions(h.btn("Download beautified PNG", async function () {
        if (!loaded) throw new Error("Choose a screenshot first.");
        var d = dims();
        await exportRender(h, d.w, d.h, function (ctx, w, hh) { render(ctx, w, hh, d); },
          h.baseName(loaded.file.name) + "-beautified.png");
      })));
  });
})();
