/* ToolsForAll — Image tools batch 3. All processing happens in the browser via canvas. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  var MAX_SIDE = 6000; /* cap full-size processing so phones do not run out of memory */
  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name); }

  /* Single-image picker. state.loaded = {img,url,w,h,file}; onLoad fires per pick. */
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

  /* Draw the loaded image onto a fresh canvas, longest side capped at maxSide. */
  function drawScaled(h, loaded, maxSide, bg) {
    var scale = Math.min(1, maxSide / Math.max(loaded.w, loaded.h));
    var w = Math.max(1, Math.round(loaded.w * scale));
    var hh = Math.max(1, Math.round(loaded.h * scale));
    var c = h.canvas(w, hh), ctx = c.getContext("2d");
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, hh); }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(loaded.img, 0, 0, w, hh);
    return { canvas: c, ctx: ctx, scaled: scale < 1 };
  }
  function stylePreview(canvas) {
    canvas.style.maxWidth = "100%";
    canvas.style.height = "auto";
    canvas.style.borderRadius = "10px";
    canvas.style.border = "1px solid var(--line)";
    canvas.style.display = "block";
    return canvas;
  }
  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  /* ---------- Photo Filters ---------- */
  function filterPixel(type, r, g, b, x, y, w, hh) {
    if (type === "sepia") {
      return [
        0.393 * r + 0.769 * g + 0.189 * b,
        0.349 * r + 0.686 * g + 0.168 * b,
        0.272 * r + 0.534 * g + 0.131 * b
      ];
    }
    if (type === "vintage") {
      /* Faded warm film look: lifted blacks, softer contrast, gentle vignette. */
      var sr = 0.42 * r + 0.62 * g + 0.16 * b;
      var sg = 0.36 * r + 0.58 * g + 0.14 * b;
      var sb = 0.26 * r + 0.44 * g + 0.22 * b;
      var dx = (x / w - 0.5) * 2, dy = (y / hh - 0.5) * 2;
      var vignette = 1 - 0.28 * Math.min(1, (dx * dx + dy * dy) / 2);
      return [
        (sr * 0.82 + 34) * vignette,
        (sg * 0.82 + 28) * vignette,
        (sb * 0.82 + 20) * vignette
      ];
    }
    if (type === "cool") {
      return [r * 0.88, g * 1.02 + 4, b * 1.16 + 10];
    }
    if (type === "warm") {
      return [r * 1.14 + 8, g * 1.03 + 2, b * 0.84];
    }
    return [r, g, b];
  }
  function applyFilter(ctx, w, hh, type, intensity) {
    if (type === "none" || intensity <= 0) return;
    var imgData = ctx.getImageData(0, 0, w, hh);
    var d = imgData.data, t = intensity;
    for (var y = 0; y < hh; y++) {
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        var f = filterPixel(type, d[i], d[i + 1], d[i + 2], x, y, w, hh);
        d[i] = clamp255(d[i] + (f[0] - d[i]) * t);
        d[i + 1] = clamp255(d[i + 1] + (f[1] - d[i + 1]) * t);
        d[i + 2] = clamp255(d[i + 2] + (f[2] - d[i + 2]) * t);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  R("photo-filters", function (root, h) {
    var filter = h.select([
      ["sepia", "Sepia — old photo brown"], ["vintage", "Vintage — faded film"],
      ["cool", "Cool — blue tint"], ["warm", "Warm — golden tint"], ["none", "None — original"]
    ], "sepia");
    var intensity = h.range(0, 100, 100);
    var intensityLabel = h.el("span", "hint", "100%");
    var format = h.select([["image/jpeg", "JPG"], ["image/png", "PNG"]], "image/jpeg");
    var previewBox = h.resultBox();
    var out = h.resultBox();
    var previewCanvas = null;

    function renderPreview() {
      if (!st.loaded) return;
      var drawn = drawScaled(h, st.loaded, 1000);
      applyFilter(drawn.ctx, drawn.canvas.width, drawn.canvas.height,
        filter.value, Number(intensity.value) / 100);
      previewCanvas = stylePreview(drawn.canvas);
      previewBox.innerHTML = "";
      previewBox.hidden = false;
      previewBox.appendChild(h.el("h3", null, "Preview"));
      previewBox.appendChild(previewCanvas);
    }
    var st = singleImage(root, h, function () { out.hidden = true; renderPreview(); },
      "Drop a photo here or click to choose");
    filter.addEventListener("change", renderPreview);
    intensity.addEventListener("input", function () {
      intensityLabel.textContent = intensity.value + "%";
      renderPreview();
    });

    root.append(
      h.note("Give a photo a sepia, vintage, cool or warm look and control how strong it is. " +
        "The preview updates live; the download is made at full size. Your photo never leaves your browser."),
      h.row(h.field("Filter", filter), h.field("Download format", format)),
      h.field("Intensity", h.row(intensity, intensityLabel), "0% is the original photo, 100% is the full effect."),
      previewBox,
      h.actions(h.btn("Download filtered photo", async function () {
        var loaded = st.require();
        var isJpg = format.value === "image/jpeg";
        var drawn = drawScaled(h, loaded, MAX_SIDE, isJpg ? "#ffffff" : null);
        applyFilter(drawn.ctx, drawn.canvas.width, drawn.canvas.height,
          filter.value, Number(intensity.value) / 100);
        var blob = await h.canvasBlob(drawn.canvas, format.value, isJpg ? 0.92 : undefined);
        var name = h.baseName(loaded.file.name) + "-" + filter.value + (isJpg ? ".jpg" : ".png");
        h.download(blob, name);
        h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
          ["Saved as", name],
          ["Dimensions", drawn.canvas.width + " × " + drawn.canvas.height + " px"],
          ["Size", h.fmtBytes(blob.size)]
        ]) + (drawn.scaled
          ? "<p class='note'>Your photo was very large, so the download was capped at " + MAX_SIDE +
            " px on the longest side to keep your browser happy.</p>"
          : ""));
      })),
      out
    );
  });

  /* ---------- Aspect Ratio Calculator ---------- */
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  var COMMON_RATIOS = [
    [1, 1, "Square — Instagram post"], [4, 3, "Classic photo / old TV"],
    [3, 2, "DSLR photo"], [16, 10, "Laptop screen"], [16, 9, "Widescreen video / YouTube"],
    [21, 9, "Ultrawide / cinema"], [239, 100, "Cinema 2.39:1"],
    [5, 4, "Print 8×10"], [3, 4, "Portrait photo"], [2, 3, "Portrait DSLR"],
    [9, 16, "Reels / Shorts / phone wallpaper"], [4, 5, "Instagram portrait post"]
  ];

  R("aspect-ratio-calculator", function (root, h) {
    var width = h.input("number", 1920, "Width");
    var height = h.input("number", 1080, "Height");
    width.min = 0; height.min = 0; width.step = "any"; height.step = "any";
    var preset = h.select(
      [["", "Pick a preset…"]].concat(COMMON_RATIOS.map(function (r) {
        return [r[0] + ":" + r[1], (r[0] === 239 ? "2.39:1" : r[0] + ":" + r[1]) + " — " + r[2]];
      })), "");
    var targetW = h.input("number", "", "New width");
    var targetH = h.input("number", "", "New height");
    targetW.min = 0; targetH.min = 0; targetW.step = "any"; targetH.step = "any";
    var out = h.resultBox();
    var lastEdited = null; /* "w" or "h" — which target the user typed in last */

    function ratio() {
      var w = Number(width.value), hh = Number(height.value);
      if (!w || !hh || w <= 0 || hh <= 0) return null;
      return { w: w, h: hh };
    }
    function fmtDim(n) {
      return (Math.round(n * 100) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
    }

    function render() {
      var r = ratio();
      if (!r) {
        h.show(out, "<p class='note'>Enter a width and height above (both bigger than 0) to see the ratio.</p>");
        return;
      }
      /* Simplified ratio: exact for whole numbers, scaled-up for decimals. */
      var scale = 1;
      while ((r.w * scale) % 1 !== 0 || (r.h * scale) % 1 !== 0) {
        scale *= 10;
        if (scale > 10000) break;
      }
      var iw = Math.round(r.w * scale), ih = Math.round(r.h * scale);
      var g = gcd(iw, ih) || 1;
      var simple = (iw / g) + ":" + (ih / g);
      if (iw / g > 1000 || ih / g > 1000) simple = fmtDim(r.w / r.h) + ":1 (approx.)";

      var mine = r.w / r.h, best = null, bestOff = Infinity;
      COMMON_RATIOS.forEach(function (c) {
        var off = Math.abs(c[0] / c[1] - mine) / mine;
        if (off < bestOff) { bestOff = off; best = c; }
      });
      var bestName = best[0] === 239 ? "2.39:1" : best[0] + ":" + best[1];
      var matchText = bestOff < 0.005
        ? "Exactly " + bestName + " — " + best[2]
        : "Closest common ratio: " + bestName + " (" + best[2] + "), " +
          (bestOff * 100).toFixed(1) + "% off";

      /* Keep the target pair in sync with whichever side was typed last. */
      var tw = Number(targetW.value), th = Number(targetH.value), targetText = "";
      if (lastEdited === "w" && tw > 0) {
        var exactH = tw * r.h / r.w;
        targetH.value = Math.round(exactH);
        targetText = fmtDim(tw) + " × " + Math.round(exactH) + " keeps this ratio (exact height " + fmtDim(exactH) + ").";
      } else if (lastEdited === "h" && th > 0) {
        var exactW = th * r.w / r.h;
        targetW.value = Math.round(exactW);
        targetText = Math.round(exactW) + " × " + fmtDim(th) + " keeps this ratio (exact width " + fmtDim(exactW) + ").";
      }

      h.show(out, h.statsRow([
        ["Simplified ratio", simple],
        ["Decimal ratio", fmtDim(mine) + ":1"],
        ["Orientation", r.w > r.h ? "Landscape" : r.w < r.h ? "Portrait" : "Square"],
        ["Megapixels", fmtDim(r.w * r.h / 1000000) + " MP"]
      ]) + "<p class='note'>" + h.esc(matchText) + "</p>" +
        (targetText ? "<p class='note'>" + h.esc(targetText) + "</p>"
          : "<p class='note'>Type a new width or height below and the other side is worked out for you.</p>"));
    }

    [width, height].forEach(function (inp) { inp.addEventListener("input", render); });
    targetW.addEventListener("input", function () { lastEdited = "w"; render(); });
    targetH.addEventListener("input", function () { lastEdited = "h"; render(); });
    preset.addEventListener("change", function () {
      if (!preset.value) return;
      var parts = preset.value.split(":");
      width.value = parts[0] === "239" ? 2390 : Number(parts[0]) * 100;
      height.value = parts[0] === "239" ? 1000 : Number(parts[1]) * 100;
      render();
    });

    root.append(
      h.note("Work out the aspect ratio of any size — a photo, a video, a screen — and resize it " +
        "without stretching. Everything updates as you type."),
      h.row(h.field("Width", width), h.field("Height", height)),
      h.field("Or start from a common ratio", preset),
      out,
      h.row(h.field("New width → height", targetW, "Type a width, get the matching height."),
        h.field("New height → width", targetH, "Type a height, get the matching width."))
    );
    render();
  });

  /* ---------- Make Image Transparent ---------- */
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return { r: 255, g: 255, b: 255 };
    var n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgbToHex(r, g, b) {
    return "#" + [r, g, b].map(function (v) {
      return Math.round(clamp255(v)).toString(16).padStart(2, "0");
    }).join("");
  }
  /* Fade alpha for pixels near the chosen colour: fully gone within the
     tolerance, feathered across the feather band beyond it. */
  function removeColour(ctx, w, hh, colour, tolerance, feather) {
    var imgData = ctx.getImageData(0, 0, w, hh);
    var d = imgData.data;
    var maxDist = 441.67; /* sqrt(3 * 255^2) */
    var inner = tolerance / 100 * maxDist;
    var band = Math.max(0.001, feather / 100 * maxDist);
    var outer = inner + band;
    for (var i = 0; i < d.length; i += 4) {
      var dr = d[i] - colour.r, dg = d[i + 1] - colour.g, db = d[i + 2] - colour.b;
      var dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist <= inner) d[i + 3] = 0;
      else if (dist < outer) d[i + 3] = Math.round(d[i + 3] * (dist - inner) / band);
    }
    ctx.putImageData(imgData, 0, 0);
  }

  R("make-image-transparent", function (root, h) {
    var colour = h.input("color", "#ffffff");
    colour.style.height = "44px";
    var tolerance = h.range(0, 80, 28);
    var toleranceLabel = h.el("span", "hint", "28");
    var feather = h.range(0, 40, 8);
    var featherLabel = h.el("span", "hint", "8");
    var previewBox = h.resultBox();
    var out = h.resultBox();
    var previewCanvas = null, previewData = null;

    function renderPreview() {
      if (!st.loaded) return;
      var drawn = drawScaled(h, st.loaded, 1000);
      /* Keep the untouched pixels so a click can pick the background colour. */
      previewData = drawn.ctx.getImageData(0, 0, drawn.canvas.width, drawn.canvas.height);
      removeColour(drawn.ctx, drawn.canvas.width, drawn.canvas.height,
        hexToRgb(colour.value), Number(tolerance.value), Number(feather.value));
      previewCanvas = stylePreview(drawn.canvas);
      previewCanvas.style.background =
        "repeating-conic-gradient(#cfd8dc 0% 25%, #ffffff 0% 50%) 0 0 / 20px 20px";
      previewCanvas.style.cursor = "crosshair";
      previewCanvas.title = "Click the background to pick its colour";
      previewCanvas.addEventListener("click", function (e) {
        if (!previewData) return;
        var rect = previewCanvas.getBoundingClientRect();
        var x = Math.floor((e.clientX - rect.left) / rect.width * previewCanvas.width);
        var y = Math.floor((e.clientY - rect.top) / rect.height * previewCanvas.height);
        if (x < 0 || y < 0 || x >= previewCanvas.width || y >= previewCanvas.height) return;
        var i = (y * previewCanvas.width + x) * 4;
        colour.value = rgbToHex(previewData.data[i], previewData.data[i + 1], previewData.data[i + 2]);
        renderPreview();
        h.toast("Background colour picked: " + colour.value);
      });
      previewBox.innerHTML = "";
      previewBox.hidden = false;
      previewBox.appendChild(h.el("h3", null, "Preview (checkerboard = transparent)"));
      previewBox.appendChild(previewCanvas);
      previewBox.appendChild(h.note("Tip: click on the background in the preview to pick its exact colour."));
    }
    var st = singleImage(root, h, function () { out.hidden = true; renderPreview(); },
      "Drop an image here or click to choose");
    colour.addEventListener("input", renderPreview);
    tolerance.addEventListener("input", function () {
      toleranceLabel.textContent = tolerance.value;
      renderPreview();
    });
    feather.addEventListener("input", function () {
      featherLabel.textContent = feather.value;
      renderPreview();
    });

    root.append(
      h.note("Remove a plain white (or any solid-colour) background from a logo, product photo or signature " +
        "and download a PNG with real transparency. Works best when the background is one solid colour. " +
        "Your image never leaves your browser."),
      h.field("Background colour to remove", colour,
        "Defaults to white. Or click the background in the preview to pick it."),
      h.field("Tolerance", h.row(tolerance, toleranceLabel),
        "Higher removes more near-matching shades — raise it if a halo remains, lower it if parts of the subject vanish."),
      h.field("Edge feather", h.row(feather, featherLabel),
        "Softens the cut-out edge so it blends smoothly onto other backgrounds."),
      previewBox,
      h.actions(h.btn("Download transparent PNG", async function () {
        var loaded = st.require();
        var drawn = drawScaled(h, loaded, MAX_SIDE);
        removeColour(drawn.ctx, drawn.canvas.width, drawn.canvas.height,
          hexToRgb(colour.value), Number(tolerance.value), Number(feather.value));
        var blob = await h.canvasBlob(drawn.canvas, "image/png");
        var name = h.baseName(loaded.file.name) + "-transparent.png";
        h.download(blob, name);
        h.show(out, "<h3>✅ Done — download started</h3>" + h.statsRow([
          ["Saved as", name],
          ["Dimensions", drawn.canvas.width + " × " + drawn.canvas.height + " px"],
          ["Size", h.fmtBytes(blob.size)]
        ]) + (drawn.scaled
          ? "<p class='note'>Your image was very large, so the download was capped at " + MAX_SIDE +
            " px on the longest side to keep your browser happy.</p>"
          : ""));
      })),
      out
    );
  });
})();
