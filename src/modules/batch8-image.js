/* ToolsForAll — Batch 8 image tools.
   Exam photo/signature presets, on-device inpainting ("magic eraser") and
   3D depth parallax. Everything runs in the browser; photos are never
   uploaded. The only network call is the optional, pinned transformers.js
   CDN module + its model weights (downloaded once, cached by the browser)
   for depth estimation — with a labelled pseudo-depth fallback. */
(function () {
  "use strict";
  var R = window.TFA.register;
  var TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";

  /* ================= shared helpers ================= */
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name); }
  function previewCanvas(h, w, hh, maxW) {
    var c = h.canvas(w, hh);
    c.className = "preview-img";
    c.style.width = "100%"; c.style.height = "auto"; c.style.display = "block";
    if (maxW) { c.style.maxWidth = maxW + "px"; c.style.margin = "0 auto"; }
    return c;
  }
  function slider(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      if (onInput) onInput(+r.value);
    });
    return { input: r, wrap: h.field(label, h.row(r, lab)) };
  }
  function imagePicker(h, label, onLoad) {
    var state = { loaded: null };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: label || "Drop a photo here or click to choose",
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
    return { state: state, drop: drop, info: info };
  }
  function tick() { return new Promise(function (res) { setTimeout(res, 30); }); }
  function withTimeout(promise, ms, msg) {
    return Promise.race([promise, new Promise(function (_, rej) {
      setTimeout(function () { rej(new Error(msg)); }, ms);
    })]);
  }
  /* Dynamic import of the pinned transformers.js build (classic script, so
     no static import syntax). Only ever called with the constant above. */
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

  /* ================= pure logic: JPEG size targeting ================= */
  /* Binary-search JPEG quality so the encoded size lands in [minKB, maxKB].
     encode(quality) must return a Promise of {size, blob?} (size in bytes).
     If even max quality is below minKB, the caller pads (see padJpeg).
     Returns {quality, size, blob, inRange, paddedBytes}. */
  async function qualitySearch(encode, minKB, maxKB) {
    var minB = minKB * 1024, maxB = maxKB * 1024;
    var first = await encode(0.92);
    if (first.size >= minB && first.size <= maxB)
      return { quality: 0.92, size: first.size, blob: first.blob, inRange: true, paddedBytes: 0 };
    if (first.size < minB) {
      var hiQ = await encode(0.98);
      if (hiQ.size >= minB && hiQ.size <= maxB)
        return { quality: 0.98, size: hiQ.size, blob: hiQ.blob, inRange: true, paddedBytes: 0 };
      if (hiQ.size < minB)
        return { quality: 0.98, size: hiQ.size, blob: hiQ.blob, inRange: false, paddedBytes: Math.ceil(minB) - hiQ.size };
      /* 0.92 too small, 0.98 too big: search between them. */
      return searchBetween(encode, 0.92, 0.98, minB, maxB);
    }
    return searchBetween(encode, 0.05, 0.92, minB, maxB);
  }
  async function searchBetween(encode, lo, hi, minB, maxB) {
    var best = null; /* largest encode that is <= maxB */
    for (var i = 0; i < 14; i++) {
      var mid = (lo + hi) / 2;
      var r = await encode(mid);
      if (r.size > maxB) { hi = mid; }
      else {
        if (!best || r.size > best.size) best = { quality: mid, size: r.size, blob: r.blob };
        if (r.size >= minB) return { quality: mid, size: r.size, blob: r.blob, inRange: true, paddedBytes: 0 };
        lo = mid;
      }
      if (hi - lo < 0.004) break;
    }
    if (best) return { quality: best.quality, size: best.size, blob: best.blob, inRange: best.size >= minB, paddedBytes: Math.max(0, Math.ceil(minB) - best.size) };
    var smallest = await encode(0.05);
    return { quality: 0.05, size: smallest.size, blob: smallest.blob, inRange: false, paddedBytes: 0 };
  }
  /* Pad a JPEG to at least targetBytes by inserting valid COM (comment)
     segments right after the SOI marker. Decoders ignore COM segments, so
     the picture is unchanged but the file reaches a portal's minimum KB. */
  function padJpeg(bytes, targetBytes) {
    if (bytes.length >= targetBytes) return bytes;
    if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
    var need = targetBytes - bytes.length, chunks = [], added = 0;
    while (need > 0) {
      var payload = Math.min(need - 4, 65531);
      if (payload < 0) payload = 0;
      var segLen = payload + 2; /* length field includes itself */
      var seg = new Uint8Array(2 + segLen);
      seg[0] = 0xff; seg[1] = 0xfe; seg[2] = (segLen >> 8) & 255; seg[3] = segLen & 255;
      for (var i = 4; i < seg.length; i++) seg[i] = 0x20;
      chunks.push(seg); added += seg.length; need -= seg.length;
      if (seg.length === 4 && need > 0) break; /* safety, cannot progress */
    }
    var out = new Uint8Array(bytes.length + added);
    out.set(bytes.subarray(0, 2), 0);
    var pos = 2;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
    out.set(bytes.subarray(2), pos);
    return out;
  }

  /* ================= pure logic: inpainting ================= */
  /* Multi-scale diffusion inpainting on raw RGBA arrays.
     data: Uint8ClampedArray(w*h*4), mask: Uint8Array(w*h) (1 = erase).
     Returns a new RGBA array; unmasked pixels are copied unchanged.
     Coarse levels are filled first and upscaled as the initial guess for
     finer levels, then each level relaxes masked pixels toward the average
     of their neighbours (Telea/diffusion-style fill from the mask edges). */
  function inpaintPixels(data, w, hgt, mask) {
    var out = new Uint8ClampedArray(data);
    var anyMask = false, i;
    for (i = 0; i < mask.length; i++) if (mask[i]) { anyMask = true; break; }
    if (!anyMask) return out;
    /* Build pyramid down to <= 48 px on the long edge. */
    var levels = [{ data: new Float32Array(data), w: w, h: hgt, mask: mask }];
    while (Math.max(levels[levels.length - 1].w, levels[levels.length - 1].h) > 48) {
      var prev = levels[levels.length - 1];
      levels.push(downsampleLevel(prev.data, prev.w, prev.h, prev.mask));
    }
    /* Fill coarsest first, seeding each finer level from the coarser fill. */
    var filled = null;
    for (var li = levels.length - 1; li >= 0; li--) {
      var lv = levels[li];
      var init = filled ? upscaleInit(filled, lv.w, lv.h) : null;
      filled = diffusionFill(lv.data, lv.w, lv.h, lv.mask, init, li === 0 ? 90 : 140);
      filled.w = lv.w; filled.h = lv.h;
    }
    for (i = 0; i < w * hgt; i++) {
      if (!mask[i]) continue;
      out[i * 4] = filled[i * 4]; out[i * 4 + 1] = filled[i * 4 + 1];
      out[i * 4 + 2] = filled[i * 4 + 2]; out[i * 4 + 3] = 255;
    }
    return out;
  }
  function downsampleLevel(data, w, hgt, mask) {
    var nw = Math.max(1, Math.floor(w / 2)), nh = Math.max(1, Math.floor(hgt / 2));
    var nd = new Float32Array(nw * nh * 4), nm = new Uint8Array(nw * nh);
    for (var y = 0; y < nh; y++) for (var x = 0; x < nw; x++) {
      var sum = [0, 0, 0], cnt = 0, masked = 0, total = 0;
      for (var dy = 0; dy < 2; dy++) for (var dx = 0; dx < 2; dx++) {
        var sx = Math.min(w - 1, x * 2 + dx), sy = Math.min(hgt - 1, y * 2 + dy);
        var si = sy * w + sx; total++;
        if (mask[si]) masked++;
        else { sum[0] += data[si * 4]; sum[1] += data[si * 4 + 1]; sum[2] += data[si * 4 + 2]; cnt++; }
      }
      var di = y * nw + x;
      if (cnt) { nd[di * 4] = sum[0] / cnt; nd[di * 4 + 1] = sum[1] / cnt; nd[di * 4 + 2] = sum[2] / cnt; }
      nd[di * 4 + 3] = 255;
      nm[di] = masked === total ? 1 : 0; /* only fully-masked blocks stay masked */
    }
    return { data: nd, w: nw, h: nh, mask: nm };
  }
  function upscaleInit(filled, w, hgt) {
    var out = new Float32Array(w * hgt * 4);
    for (var y = 0; y < hgt; y++) for (var x = 0; x < w; x++) {
      var sx = Math.min(filled.w - 1, Math.floor(x * filled.w / w));
      var sy = Math.min(filled.h - 1, Math.floor(y * filled.h / hgt));
      var si = (sy * filled.w + sx) * 4, di = (y * w + x) * 4;
      out[di] = filled[si]; out[di + 1] = filled[si + 1]; out[di + 2] = filled[si + 2]; out[di + 3] = 255;
    }
    return out;
  }
  function diffusionFill(data, w, hgt, mask, init, iterations) {
    var cur = new Float32Array(data);
    var i, x, y;
    /* Seed masked pixels: coarse guess if given, else BFS nearest-known. */
    if (init) {
      for (i = 0; i < w * hgt; i++) if (mask[i]) {
        cur[i * 4] = init[i * 4]; cur[i * 4 + 1] = init[i * 4 + 1]; cur[i * 4 + 2] = init[i * 4 + 2];
      }
    } else {
      var known = new Uint8Array(w * hgt), queue = [];
      for (i = 0; i < w * hgt; i++) if (!mask[i]) { known[i] = 1; queue.push(i); }
      if (!queue.length) return cur; /* whole image masked: nothing to fill from */
      for (var qi = 0; qi < queue.length; qi++) {
        var p = queue[qi]; x = p % w; y = (p / w) | 0;
        var nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < hgt - 1 ? p + w : -1];
        for (var k = 0; k < 4; k++) {
          var q = nb[k];
          if (q >= 0 && !known[q]) {
            known[q] = 1; queue.push(q);
            cur[q * 4] = cur[p * 4]; cur[q * 4 + 1] = cur[p * 4 + 1]; cur[q * 4 + 2] = cur[p * 4 + 2];
          }
        }
      }
    }
    /* Relax: masked pixels move toward their 4-neighbour average. */
    var next = new Float32Array(cur);
    for (var it = 0; it < iterations; it++) {
      for (y = 0; y < hgt; y++) for (x = 0; x < w; x++) {
        i = y * w + x;
        if (!mask[i]) continue;
        var r = 0, g = 0, b = 0, n = 0, j;
        if (x > 0) { j = (i - 1) * 4; r += cur[j]; g += cur[j + 1]; b += cur[j + 2]; n++; }
        if (x < w - 1) { j = (i + 1) * 4; r += cur[j]; g += cur[j + 1]; b += cur[j + 2]; n++; }
        if (y > 0) { j = (i - w) * 4; r += cur[j]; g += cur[j + 1]; b += cur[j + 2]; n++; }
        if (y < hgt - 1) { j = (i + w) * 4; r += cur[j]; g += cur[j + 1]; b += cur[j + 2]; n++; }
        if (n) { next[i * 4] = r / n; next[i * 4 + 1] = g / n; next[i * 4 + 2] = b / n; }
      }
      var tmp = cur; cur = next; next = tmp;
    }
    return cur;
  }

  /* ================= pure logic: depth ================= */
  /* Pseudo-depth fallback: blurred luminance + vertical position (lower in
     frame = nearer) + centre bias. Returns Float32Array 0..1 (1 = near).
     This is an estimate from brightness, NOT a learned depth model. */
  function pseudoDepth(data, w, hgt) {
    var lum = new Float32Array(w * hgt), i, x, y;
    for (i = 0; i < w * hgt; i++)
      lum[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    for (var pass = 0; pass < 3; pass++) { /* cheap box blur */
      var src = new Float32Array(lum);
      for (y = 0; y < hgt; y++) for (x = 0; x < w; x++) {
        var s = 0, n = 0;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var sx = x + dx, sy = y + dy;
          if (sx >= 0 && sx < w && sy >= 0 && sy < hgt) { s += src[sy * w + sx]; n++; }
        }
        lum[y * w + x] = s / n;
      }
    }
    var out = new Float32Array(w * hgt);
    for (y = 0; y < hgt; y++) for (x = 0; x < w; x++) {
      i = y * w + x;
      var cx = 1 - Math.abs(x / w - 0.5) * 2, cy = 1 - Math.abs(y / hgt - 0.5) * 2;
      out[i] = clamp(0.45 * lum[i] + 0.35 * (y / hgt) + 0.2 * cx * cy, 0, 1);
    }
    return out;
  }
  /* Parallax warp: sample source shifted by (depth-0.5)*strength*(dx,dy).
     src: RGBA array, depth: Float32Array 0..1, both w*h. Returns RGBA. */
  function warpFrame(src, depth, w, hgt, dx, dy, strength) {
    var out = new Uint8ClampedArray(w * hgt * 4);
    var kx = dx * strength, ky = dy * strength;
    for (var y = 0; y < hgt; y++) for (var x = 0; x < w; x++) {
      var i = y * w + x, d = depth[i] - 0.5;
      var sx = clamp(Math.round(x - kx * d), 0, w - 1);
      var sy = clamp(Math.round(y - ky * d), 0, hgt - 1);
      var si = (sy * w + sx) * 4, di = i * 4;
      out[di] = src[si]; out[di + 1] = src[si + 1]; out[di + 2] = src[si + 2]; out[di + 3] = 255;
    }
    return out;
  }

  /* ================= 1. Exam photo & signature presets ================= */
  var PRESETS = {
    ssc:   { label: "SSC (CGL / CHSL / GD)", photo: [200, 230, 20, 50], sig: [140, 60, 10, 20] },
    upsc:  { label: "UPSC (Civil Services)", photo: [350, 350, 20, 300], sig: [350, 350, 20, 300] },
    neet:  { label: "NEET UG", photo: [200, 230, 10, 200], sig: [140, 60, 4, 30] },
    jee:   { label: "JEE Main", photo: [200, 230, 10, 200], sig: [140, 60, 4, 30] },
    ibps:  { label: "IBPS / SBI (banking)", photo: [200, 230, 20, 50], sig: [140, 60, 10, 20] },
    pan:   { label: "PAN card (NSDL / UTI)", photo: [213, 213, 10, 50], sig: [400, 200, 10, 50] },
    passport: { label: "Indian passport (2×2 inch)", photo: [600, 600, 10, 250], sig: [600, 200, 10, 100] }
  };

  R("exam-photo-signature-presets", function (root, h) {
    var photoPick = imagePicker(h, "Drop your photo here or click to choose", function () { render(); });
    var sigPick = imagePicker(h, "Drop your signature image here (optional)", function () { render(); });
    var presetSel = h.select(Object.keys(PRESETS).map(function (k) { return [k, PRESETS[k].label]; }), "ssc");
    function num(v) { var i = h.input("number", v); i.min = 1; i.style.maxWidth = "110px"; return i; }
    var pW = num(200), pH = num(230), pMin = num(20), pMax = num(50);
    var sW = num(140), sH = num(60), sMin = num(10), sMax = num(20);
    var nameIn = h.input("text", "", "e.g. SAMARTH KAPADIA");
    var dateIn = h.input("date", new Date().toISOString().slice(0, 10));
    var strip = h.checkbox("Add name + date-of-photo strip at the bottom (some exams require it)", false);
    var zoom = slider(h, "Photo zoom", 100, 220, 100, "%", function () { render(); });
    var yOff = slider(h, "Photo vertical position", -50, 50, 0, "", function () { render(); });
    var out = h.resultBox();
    var photoCanvas = previewCanvas(h, 200, 230, 220);
    var sigCanvas = previewCanvas(h, 140, 60, 280);
    var made = { photo: null, sig: null };

    function spec() {
      function read(a, b, c, d, what) {
        var v = [+a.value, +b.value, +c.value, +d.value];
        if (v.some(function (n) { return !isFinite(n) || n <= 0; }))
          throw new Error(what + " width, height and KB range must all be positive numbers.");
        if (v[2] >= v[3]) throw new Error(what + " minimum KB must be smaller than maximum KB.");
        if (v[0] > 4000 || v[1] > 4000) throw new Error(what + " dimensions look too large (max 4000 px).");
        return v;
      }
      return { photo: read(pW, pH, pMin, pMax, "Photo"), sig: read(sW, sH, sMin, sMax, "Signature") };
    }
    function applyPreset() {
      var p = PRESETS[presetSel.value];
      pW.value = p.photo[0]; pH.value = p.photo[1]; pMin.value = p.photo[2]; pMax.value = p.photo[3];
      sW.value = p.sig[0]; sH.value = p.sig[1]; sMin.value = p.sig[2]; sMax.value = p.sig[3];
      render();
    }
    function drawPhoto(ctx, w, hgt) {
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, hgt);
      if (!photoPick.state.loaded) {
        ctx.fillStyle = "#8a94a6"; ctx.font = "600 " + Math.max(11, w * 0.07) + "px sans-serif";
        ctx.textAlign = "center"; ctx.fillText("Your photo", w / 2, hgt / 2);
        return;
      }
      var img = photoPick.state.loaded.img;
      var stripH = strip.input.checked ? Math.round(hgt * 0.2) : 0;
      var boxH = hgt - stripH;
      var scale = Math.max(w / img.naturalWidth, boxH / img.naturalHeight) * (+zoom.input.value / 100);
      var dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      var dx = (w - dw) / 2;
      var dy = (boxH - dh) / 2 + (+yOff.input.value / 100) * Math.max(0, dh - boxH);
      dy = clamp(dy, boxH - dh, 0);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, boxH); ctx.clip();
      ctx.drawImage(img, dx, dy, dw, dh); ctx.restore();
      if (stripH) {
        ctx.fillStyle = "#ffffff"; ctx.fillRect(0, boxH, w, stripH);
        ctx.fillStyle = "#111111"; ctx.textAlign = "center";
        var name = (nameIn.value || "").trim().toUpperCase();
        var dateTxt = "";
        if (dateIn.value) {
          var d = new Date(dateIn.value + "T00:00:00");
          dateTxt = ("0" + d.getDate()).slice(-2) + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + d.getFullYear();
        }
        var lines = [name, dateTxt].filter(Boolean);
        if (!lines.length) lines = ["NAME", "DD-MM-YYYY"];
        var fs = Math.min(stripH / (lines.length + 0.6), w / 9);
        ctx.font = "700 " + fs + "px sans-serif";
        lines.forEach(function (ln, i) {
          var t = ln;
          while (ctx.measureText(t).width > w - 8 && t.length > 3) t = t.slice(0, -1);
          ctx.fillText(t, w / 2, boxH + stripH * (i + 1) / (lines.length + 0.35));
        });
      }
    }
    function drawSig(ctx, w, hgt) {
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, hgt);
      if (!sigPick.state.loaded) {
        ctx.fillStyle = "#8a94a6"; ctx.font = "600 " + Math.max(11, hgt * 0.22) + "px sans-serif";
        ctx.textAlign = "center"; ctx.fillText("Signature", w / 2, hgt / 2 + 4);
        return;
      }
      var img = sigPick.state.loaded.img;
      var scale = Math.min(w / img.naturalWidth, hgt / img.naturalHeight) * 0.94;
      var dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      ctx.drawImage(img, (w - dw) / 2, (hgt - dh) / 2, dw, dh);
    }
    function render() {
      var s;
      try { s = spec(); } catch (e) { return; }
      photoCanvas.width = s.photo[0]; photoCanvas.height = s.photo[1];
      drawPhoto(photoCanvas.getContext("2d"), s.photo[0], s.photo[1]);
      sigCanvas.width = s.sig[0]; sigCanvas.height = s.sig[1];
      drawSig(sigCanvas.getContext("2d"), s.sig[0], s.sig[1]);
      made.photo = made.sig = null;
    }
    async function makeJpeg(canvas, minKB, maxKB) {
      var res = await qualitySearch(async function (q) {
        var blob = await h.canvasBlob(canvas, "image/jpeg", q);
        return { size: blob.size, blob: blob };
      }, minKB, maxKB);
      var blob = res.blob, note = "";
      if (res.paddedBytes > 0) {
        var bytes = new Uint8Array(await blob.arrayBuffer());
        var padded = padJpeg(bytes, Math.ceil(minKB * 1024));
        blob = new Blob([padded], { type: "image/jpeg" });
        note = " (padded with a JPEG comment segment to reach the minimum KB — picture unchanged)";
      }
      return { blob: blob, size: blob.size, quality: res.quality, inRange: blob.size >= minKB * 1024 && blob.size <= maxKB * 1024, note: note };
    }
    var createBtn = h.btn("Create photo & signature JPGs", async function () {
      if (!photoPick.state.loaded) throw new Error("Choose your photo first.");
      var s = spec();
      if (strip.input.checked && !nameIn.value.trim() && !dateIn.value)
        throw new Error("Enter your name and/or the date of photo for the strip, or untick the strip option.");
      render();
      var done = h.busy(createBtn, "Sizing to KB range…");
      try {
        made.photo = await makeJpeg(photoCanvas, s.photo[2], s.photo[3]);
        made.sig = sigPick.state.loaded ? await makeJpeg(sigCanvas, s.sig[2], s.sig[3]) : null;
      } finally { done(); }
      function line(label, r, dims, range) {
        if (!r) return "<p><strong>" + label + ":</strong> no signature image chosen — skipped.</p>";
        return "<p><strong>" + label + ":</strong> " + dims[0] + " × " + dims[1] + " px · " +
          (r.size / 1024).toFixed(1) + " KB (target " + range[0] + "–" + range[1] + " KB) · JPEG quality " +
          Math.round(r.quality * 100) + "%" + h.esc(r.note) +
          (r.inRange ? " ✓ in range" : " ⚠ outside range — try a different crop/zoom or check the KB values") + "</p>";
      }
      h.show(out, line("Photo", made.photo, s.photo, [s.photo[2], s.photo[3]]) +
        line("Signature", made.sig, s.sig, [s.sig[2], s.sig[3]]));
      out.appendChild(h.actions(
        h.btn("Download photo JPG", function () {
          if (!made.photo) throw new Error("Create the JPGs first.");
          h.download(made.photo.blob, "exam-photo-" + presetSel.value + ".jpg");
        }),
        made.sig ? h.btn("Download signature JPG", function () {
          h.download(made.sig.blob, "exam-signature-" + presetSel.value + ".jpg");
        }, "ghost") : null
      ));
    });
    presetSel.addEventListener("change", applyPreset);
    [pW, pH, pMin, pMax, sW, sH, sMin, sMax, nameIn, dateIn].forEach(function (e) {
      e.addEventListener("input", render); e.addEventListener("change", render);
    });
    strip.input.addEventListener("change", render);

    root.append(
      h.note("⚠ Presets below are the commonly published values for each exam — they change between notifications. Always verify the exact pixel size and KB range against the current official notification/advertisement before uploading, and edit the numbers here if yours differ."),
      photoPick.drop, photoPick.info,
      sigPick.drop, sigPick.info,
      h.field("Exam preset", presetSel),
      h.row(h.field("Photo width (px)", pW), h.field("Photo height (px)", pH),
        h.field("Photo min KB", pMin), h.field("Photo max KB", pMax)),
      h.row(h.field("Signature width (px)", sW), h.field("Signature height (px)", sH),
        h.field("Signature min KB", sMin), h.field("Signature max KB", sMax)),
      strip.wrap,
      h.row(h.field("Name for strip", nameIn), h.field("Date of photo", dateIn)),
      zoom.wrap, yOff.wrap,
      h.row(h.field("Photo preview", photoCanvas), h.field("Signature preview", sigCanvas)),
      h.actions(createBtn),
      out,
      h.note("The photo is centre-cropped to the preset size; JPEG quality is binary-searched so the file lands inside the KB range. If the picture compresses below the minimum KB, a standard JPEG comment segment pads it up (the image itself is untouched). Signature is fitted whole on white. Nothing is uploaded.")
    );
    render();
  });

  /* ================= 2. Magic eraser (on-device inpainting) ================= */
  R("magic-eraser", function (root, h) {
    var MAX_EDGE = 1600;
    var state = { w: 0, h: 0, undo: [], result: null };
    var base = previewCanvas(h, 640, 400);
    var maskC = h.canvas(640, 400);
    maskC.style.cssText = "position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair";
    var wrap = h.el("div");
    wrap.style.cssText = "position:relative;line-height:0";
    wrap.append(base, maskC);
    var out = h.resultBox();
    var brush = slider(h, "Brush size", 6, 160, 48, " px");
    var painting = false, last = null;

    var pick = imagePicker(h, "Drop an image here or click to choose", function (loaded) {
      var scale = Math.min(1, MAX_EDGE / Math.max(loaded.w, loaded.h));
      state.w = Math.round(loaded.w * scale); state.h = Math.round(loaded.h * scale);
      base.width = state.w; base.height = state.h;
      maskC.width = state.w; maskC.height = state.h;
      base.getContext("2d").drawImage(loaded.img, 0, 0, state.w, state.h);
      maskC.getContext("2d").clearRect(0, 0, state.w, state.h);
      state.undo = []; state.result = null; out.hidden = true;
      if (scale < 1) h.toast("Working copy capped at " + MAX_EDGE + "px for speed (" + state.w + " × " + state.h + ").");
    });
    function pos(e) {
      var r = maskC.getBoundingClientRect();
      return { x: (e.clientX - r.left) * state.w / r.width, y: (e.clientY - r.top) * state.h / r.height };
    }
    function paint(p) {
      var ctx = maskC.getContext("2d");
      var dispScale = state.w / Math.max(1, maskC.getBoundingClientRect().width);
      ctx.strokeStyle = "rgba(255,45,85,0.55)"; ctx.fillStyle = "rgba(255,45,85,0.55)";
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = (+brush.input.value) * dispScale;
      ctx.beginPath();
      if (last) { ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); }
      else { ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill(); }
      last = p;
    }
    maskC.addEventListener("pointerdown", function (e) {
      if (!state.w) return;
      e.preventDefault(); maskC.setPointerCapture(e.pointerId);
      var snap = h.canvas(state.w, state.h);
      snap.getContext("2d").drawImage(maskC, 0, 0);
      state.undo.push(snap); if (state.undo.length > 12) state.undo.shift();
      painting = true; last = null; paint(pos(e));
    });
    maskC.addEventListener("pointermove", function (e) { if (painting) { e.preventDefault(); paint(pos(e)); } });
    ["pointerup", "pointercancel"].forEach(function (ev) {
      maskC.addEventListener(ev, function () { painting = false; last = null; });
    });

    var eraseBtn = h.btn("Erase painted area", async function () {
      if (!state.w) throw new Error("Choose an image first.");
      var mctx = maskC.getContext("2d");
      var mData = mctx.getImageData(0, 0, state.w, state.h).data;
      var mask = new Uint8Array(state.w * state.h), count = 0;
      for (var i = 0; i < mask.length; i++) if (mData[i * 4 + 3] > 40) { mask[i] = 1; count++; }
      if (!count) throw new Error("Paint over the object you want to remove first.");
      if (count > mask.length * 0.85) throw new Error("Almost the whole image is painted — leave some background around the object to fill from.");
      var done = h.busy(eraseBtn, "Inpainting on-device…");
      await tick();
      try {
        /* Fill at reduced resolution for speed, then upscale-blend. */
        var fillScale = Math.min(1, 720 / Math.max(state.w, state.h));
        var fw = Math.max(1, Math.round(state.w * fillScale)), fh = Math.max(1, Math.round(state.h * fillScale));
        var small = h.canvas(fw, fh), sctx = small.getContext("2d");
        sctx.drawImage(base, 0, 0, fw, fh);
        var sImg = sctx.getImageData(0, 0, fw, fh);
        var sMaskC = h.canvas(fw, fh), smctx = sMaskC.getContext("2d");
        smctx.drawImage(maskC, 0, 0, fw, fh);
        var smData = smctx.getImageData(0, 0, fw, fh).data;
        var sMask = new Uint8Array(fw * fh);
        for (i = 0; i < sMask.length; i++) if (smData[i * 4 + 3] > 40) sMask[i] = 1;
        var filled = inpaintPixels(sImg.data, fw, fh, sMask);
        sctx.putImageData(new ImageData(filled, fw, fh), 0, 0);
        /* Composite: original + upscaled fill clipped to a feathered mask. */
        var result = h.canvas(state.w, state.h), rctx = result.getContext("2d");
        rctx.drawImage(base, 0, 0);
        var fillFull = h.canvas(state.w, state.h), fctx = fillFull.getContext("2d");
        fctx.imageSmoothingEnabled = true;
        fctx.drawImage(small, 0, 0, state.w, state.h);
        fctx.globalCompositeOperation = "destination-in";
        try { fctx.filter = "blur(2px)"; } catch (e) { /* older browser: hard edge */ }
        fctx.drawImage(maskC, 0, 0);
        rctx.drawImage(fillFull, 0, 0);
        state.result = result;
        var before = previewCanvas(h, state.w, state.h);
        before.getContext("2d").drawImage(base, 0, 0);
        var after = previewCanvas(h, state.w, state.h);
        after.getContext("2d").drawImage(result, 0, 0);
        h.show(out, "<h3>Before / after</h3>");
        var cols = h.row(h.field("Before", before), h.field("After", after));
        out.appendChild(cols);
        out.appendChild(h.actions(h.btn("Download PNG", async function () {
          h.download(await h.canvasBlob(state.result, "image/png"), "magic-erased.png");
        })));
      } finally { done(); }
    });

    root.append(
      h.note("Paint over a small object, person or text and it is filled in from the surrounding pixels. This is genuine on-device inpainting (multi-scale diffusion fill from the mask edges) — not AI-generative: it works best on small objects over fairly plain backgrounds (sky, walls, sand, roads) and will smear on busy detail or large areas. Working resolution is capped at " + MAX_EDGE + "px for speed; nothing is uploaded."),
      pick.drop, pick.info,
      brush.wrap,
      wrap,
      h.actions(eraseBtn,
        h.btn("Undo brush stroke", function () {
          var snap = state.undo.pop();
          if (!snap) throw new Error("Nothing to undo.");
          var ctx = maskC.getContext("2d");
          ctx.clearRect(0, 0, state.w, state.h); ctx.drawImage(snap, 0, 0);
        }, "ghost"),
        h.btn("Clear paint", function () {
          if (state.w) maskC.getContext("2d").clearRect(0, 0, state.w, state.h);
        }, "ghost")),
      out
    );
  });

  /* ================= 3. 3D depth photo ================= */
  R("3d-depth-photo", function (root, h) {
    var MAX_EDGE = 1024, VIEW_EDGE = 640;
    var state = { w: 0, h: 0, src: null, depth: null, mode: "", tiltX: 0, tiltY: 0, orbit: false, raf: 0 };
    var view = previewCanvas(h, 640, 400, 720);
    var depthView = previewCanvas(h, 320, 200, 360);
    var out = h.resultBox();
    var strength = slider(h, "Depth strength", 0, 60, 26, " px", function () { draw(); });
    var tiltX = slider(h, "Tilt left/right", -100, 100, 0, "", function (v) { state.tiltX = v / 100; draw(); });
    var tiltY = slider(h, "Tilt up/down", -100, 100, 0, "", function (v) { state.tiltY = v / 100; draw(); });

    var pick = imagePicker(h, "Drop a photo here or click to choose", function (loaded) {
      var scale = Math.min(1, MAX_EDGE / Math.max(loaded.w, loaded.h));
      state.w = Math.round(loaded.w * scale); state.h = Math.round(loaded.h * scale);
      var c = h.canvas(state.w, state.h), ctx = c.getContext("2d");
      ctx.drawImage(loaded.img, 0, 0, state.w, state.h);
      state.srcCanvas = c;
      state.src = ctx.getImageData(0, 0, state.w, state.h).data;
      state.depth = null; state.mode = ""; state.viewSrc = null; state.viewSrcW = 0; out.hidden = true;
      view.width = state.w; view.height = state.h;
      view.getContext("2d").drawImage(c, 0, 0);
      h.toast("Photo loaded — now generate the depth map.");
    });
    function setDepth(depth, modeLabel) {
      state.depth = depth; state.mode = modeLabel; state.viewSrc = null; state.viewSrcW = 0;
      depthView.width = state.w; depthView.height = state.h;
      var img = new ImageData(state.w, state.h);
      for (var i = 0; i < depth.length; i++) {
        var v = Math.round(clamp(depth[i], 0, 1) * 255);
        img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
      }
      depthView.getContext("2d").putImageData(img, 0, 0);
      h.show(out, h.statsRow([["Depth source", modeLabel], ["Size", state.w + " × " + state.h + " px"]]) +
        "<p>Move your mouse (or finger) over the preview, use the tilt sliders, or press Auto-orbit. Brighter in the depth map = nearer.</p>");
      draw();
    }
    function draw() {
      if (!state.depth || !state.src) return;
      /* Render at view resolution for smooth interaction. */
      var vw = Math.min(state.w, VIEW_EDGE), vh = Math.round(state.h * vw / state.w);
      if (view.width !== vw || view.height !== vh) { view.width = vw; view.height = vh; }
      if (!state.viewSrc || state.viewSrcW !== vw) {
        var c = h.canvas(vw, vh), ctx = c.getContext("2d");
        ctx.drawImage(state.srcCanvas, 0, 0, vw, vh);
        state.viewSrc = ctx.getImageData(0, 0, vw, vh).data;
        var dc = h.canvas(vw, vh), dctx = dc.getContext("2d");
        dctx.drawImage(depthView, 0, 0, vw, vh);
        var dd = dctx.getImageData(0, 0, vw, vh).data;
        state.viewDepth = new Float32Array(vw * vh);
        for (var i = 0; i < vw * vh; i++) state.viewDepth[i] = dd[i * 4] / 255;
        state.viewSrcW = vw;
      }
      var frame = warpFrame(state.viewSrc, state.viewDepth, vw, vh,
        state.tiltX, state.tiltY, +strength.input.value);
      view.getContext("2d").putImageData(new ImageData(frame, vw, vh), 0, 0);
    }
    view.addEventListener("pointermove", function (e) {
      var r = view.getBoundingClientRect();
      state.tiltX = clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1);
      state.tiltY = clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1);
      tiltX.input.value = Math.round(state.tiltX * 100);
      tiltY.input.value = Math.round(state.tiltY * 100);
      draw();
    });
    var depthBtn = h.btn("Generate depth map", async function () {
      if (!state.src) throw new Error("Choose a photo first.");
      var done = h.busy(depthBtn, "Loading on-device model…");
      try {
        var mod = await withTimeout(loadTransformers(), 30000, "model library timed out");
        var estimator = await withTimeout(
          mod.pipeline("depth-estimation", "Xenova/depth-anything-small-hf", { quantized: true }),
          120000, "model download timed out");
        done(); done = h.busy(depthBtn, "Estimating depth…");
        var small = h.canvas(Math.min(state.w, 640), Math.round(state.h * Math.min(state.w, 640) / state.w));
        small.getContext("2d").drawImage(state.srcCanvas, 0, 0, small.width, small.height);
        var output = await withTimeout(estimator(small.toDataURL("image/jpeg", 0.9)), 120000, "depth estimation timed out");
        var raw = output && output.depth;
        if (!raw || !raw.data || !raw.width) throw new Error("unexpected model output");
        var dc = h.canvas(raw.width, raw.height), dctx = dc.getContext("2d");
        var dimg = new ImageData(raw.width, raw.height);
        for (var i = 0; i < raw.width * raw.height; i++) {
          var v = raw.data[i * (raw.channels || 1)];
          dimg.data[i * 4] = v; dimg.data[i * 4 + 1] = v; dimg.data[i * 4 + 2] = v; dimg.data[i * 4 + 3] = 255;
        }
        dctx.putImageData(dimg, 0, 0);
        var full = h.canvas(state.w, state.h), fctx = full.getContext("2d");
        fctx.drawImage(dc, 0, 0, state.w, state.h);
        var fd = fctx.getImageData(0, 0, state.w, state.h).data;
        var depth = new Float32Array(state.w * state.h);
        for (i = 0; i < depth.length; i++) depth[i] = fd[i * 4] / 255;
        setDepth(depth, "Depth Anything (on-device model)");
      } catch (e) {
        /* Honest fallback: brightness-based pseudo-depth. */
        setDepth(pseudoDepth(state.src, state.w, state.h),
          "Pseudo-depth fallback (brightness estimate — model unavailable: " + (e && e.message ? e.message : e) + ")");
        h.toast("Model unavailable — using labelled pseudo-depth instead.", true);
      } finally { done(); }
    });
    var orbitBtn = h.btn("Auto-orbit preview", function () {
      if (!state.depth) throw new Error("Generate the depth map first.");
      state.orbit = !state.orbit;
      orbitBtn.textContent = state.orbit ? "Stop orbit" : "Auto-orbit preview";
      var t0 = performance.now();
      function step(t) {
        if (!state.orbit) return;
        var a = (t - t0) / 1000 * Math.PI * 2 / 3;
        state.tiltX = Math.sin(a); state.tiltY = Math.cos(a) * 0.45;
        draw();
        state.raf = requestAnimationFrame(step);
      }
      if (state.orbit) state.raf = requestAnimationFrame(step);
      else { cancelAnimationFrame(state.raf); state.tiltX = state.tiltY = 0; draw(); }
    }, "ghost");
    var exportBtn = h.btn("Export orbit-loop video (WebM)", async function () {
      if (!state.depth) throw new Error("Generate the depth map first.");
      draw();
      var canRecord = typeof MediaRecorder !== "undefined" && view.captureStream;
      if (!canRecord) {
        /* Fallback: ZIP of PNG frames the user can stitch anywhere. */
        await h.loadScript(h.CDN.jszip);
        var zip = new window.JSZip();
        for (var f = 0; f < 24; f++) {
          var a = f / 24 * Math.PI * 2;
          state.tiltX = Math.sin(a); state.tiltY = Math.cos(a) * 0.45; draw();
          zip.file("frame-" + ("0" + f).slice(-2) + ".png", await h.canvasBlob(view, "image/png"));
        }
        state.tiltX = state.tiltY = 0; draw();
        h.download(await zip.generateAsync({ type: "blob" }), "3d-depth-frames.zip");
        h.toast("This browser cannot record WebM, so PNG frames were downloaded as a ZIP instead.");
        return;
      }
      var mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
        .filter(function (m) { return MediaRecorder.isTypeSupported(m); })[0];
      var stream = view.captureStream(30);
      var rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4000000 } : undefined);
      var chunks = [];
      rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
      var stopped = new Promise(function (res) { rec.onstop = res; });
      var done = h.busy(exportBtn, "Recording 3s orbit…");
      try {
        rec.start(200);
        var t0 = performance.now();
        await new Promise(function (resolve) {
          function step(t) {
            var a = (t - t0) / 3000 * Math.PI * 2;
            if (a >= Math.PI * 2) { resolve(); return; }
            state.tiltX = Math.sin(a); state.tiltY = Math.cos(a) * 0.45; draw();
            requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });
        rec.stop(); await stopped;
        h.download(new Blob(chunks, { type: "video/webm" }), "3d-depth-orbit.webm");
      } finally { done(); state.tiltX = state.tiltY = 0; draw(); }
    });

    root.append(
      h.note("Turns a flat photo into a parallax “3D” view. Depth is estimated on your device with the Depth Anything small model via transformers.js (the model downloads once — tens of MB — then is cached; your photo itself is never uploaded). If the model cannot load, a clearly labelled brightness-based pseudo-depth is used instead. Working size is capped at " + MAX_EDGE + "px."),
      pick.drop, pick.info,
      h.actions(depthBtn, orbitBtn, exportBtn,
        h.btn("Download depth-map PNG", async function () {
          if (!state.depth) throw new Error("Generate the depth map first.");
          h.download(await h.canvasBlob(depthView, "image/png"), "depth-map.png");
        }, "ghost")),
      strength.wrap, tiltX.wrap, tiltY.wrap,
      h.row(h.field("Parallax preview (move mouse/finger over it)", view),
        h.field("Depth map", depthView)),
      out
    );
  });

  window.TFABatch8Image = {
    PRESETS: PRESETS,
    qualitySearch: qualitySearch,
    padJpeg: padJpeg,
    inpaintPixels: inpaintPixels,
    pseudoDepth: pseudoDepth,
    warpFrame: warpFrame
  };
})();
