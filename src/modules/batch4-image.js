/* ToolsForAll — Batch 4 local "AI-style" image tools.
   No server inference, no tokens, no uploads: models are downloaded once
   (pinned CDN, only when one of these tool pages is used) and run entirely
   on the visitor's device. The photo itself never leaves the browser. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* Pinned on-device model assets (loaded on demand, these pages only). */
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
  var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";
  var SELFIE_MODEL = "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite";
  var TFJS = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.17.0/dist/tf.min.js";
  var COCO_SSD = "https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js";

  /* ---------- shared helpers (mirroring image2.js patterns) ---------- */
  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function sliderField(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      if (onInput) onInput(+r.value);
    });
    return { input: r, wrap: h.field(label, h.row(r, lab)) };
  }
  function previewCanvas(h, w, hh, maxW) {
    var c = h.canvas(w, hh);
    c.className = "preview-img";
    c.style.width = "100%"; c.style.height = "auto"; c.style.display = "block";
    if (maxW) { c.style.maxWidth = maxW + "px"; c.style.margin = "0 auto"; }
    return c;
  }
  function checkerboard(c) {
    c.style.background = "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 0 0/24px 24px";
    return c;
  }
  function placeholder(ctx, w, hh, c1, c2, text) {
    var g = ctx.createLinearGradient(0, 0, w, hh);
    g.addColorStop(0, c1 || "#667eea"); g.addColorStop(1, c2 || "#764ba2");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, hh);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    [[0.18, 0.24, 0.16], [0.85, 0.18, 0.11], [0.72, 0.82, 0.2], [0.3, 0.85, 0.09]].forEach(function (p) {
      ctx.beginPath(); ctx.arc(w * p[0], hh * p[1], Math.min(w, hh) * p[2], 0, Math.PI * 2); ctx.fill();
    });
    if (text) {
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.font = "700 " + Math.max(18, Math.min(40, w * 0.04)) + "px Arial, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(text, w / 2, hh / 2, w - 64);
    }
  }
  /* Single-image picker with file stats, same as image2.js. */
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
    return state;
  }
  /* Draw the upload onto a working canvas, downscaling very large photos so
     on-device processing stays fast and downloads stay a sensible size. */
  function workingCanvas(h, loaded, maxDim) {
    var scale = Math.min(1, maxDim / Math.max(loaded.w, loaded.h));
    var w = Math.max(1, Math.round(loaded.w * scale));
    var hh = Math.max(1, Math.round(loaded.h * scale));
    var c = h.canvas(w, hh);
    var ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(loaded.img, 0, 0, w, hh);
    return { canvas: c, w: w, h: hh, downscaled: scale < 1 };
  }
  function downscaleNote(work, loaded) {
    return work.downscaled
      ? "Large photo downscaled from " + loaded.w + " × " + loaded.h + " to " +
        work.w + " × " + work.h + " px for on-device processing — the download will be that size."
      : "";
  }
  function setStatus(h, box, msg) {
    h.show(box, "<p class='note'>" + h.esc(msg) + "</p>");
  }
  function withTimeout(promise, ms, msg) {
    return Promise.race([
      promise,
      new Promise(function (resolve, reject) {
        setTimeout(function () { reject(new Error(msg)); }, ms);
      })
    ]);
  }
  async function downloadCanvas(h, canvas, name, type, quality) {
    var blob = await h.canvasBlob(canvas, type || "image/png", quality);
    h.download(blob, name);
    return blob;
  }

  /* ---------- MediaPipe Tasks Vision (face detector + selfie segmenter) ---------- */
  var mpPromise = null;
  var modelCache = {};       /* key -> Promise<model>, cleared on failure so retry works */
  var forceCpu = {};         /* key -> true after a GPU failure, skip GPU next time */

  function loadMediaPipe() {
    if (!mpPromise) {
      mpPromise = (async function () {
        var mod = await import(MP_BUNDLE);
        var vision = await mod.FilesetResolver.forVisionTasks(MP_WASM);
        return { mod: mod, vision: vision };
      })().catch(function (e) { mpPromise = null; throw e; });
    }
    return mpPromise;
  }
  function getModel(key, createFn) {
    if (!modelCache[key]) {
      modelCache[key] = createFn().catch(function (e) {
        delete modelCache[key];
        throw e;
      });
    }
    return modelCache[key];
  }
  /* Try the GPU delegate first (faster), fall back to CPU (most compatible). */
  async function createWithFallback(key, make) {
    var mp = await loadMediaPipe();
    if (!forceCpu[key]) {
      try { return await make(mp, "GPU"); }
      catch (e) { forceCpu[key] = true; }
    }
    return make(mp, "CPU");
  }
  function getFaceDetector() {
    return getModel("face", function () {
      return createWithFallback("face", function (mp, delegate) {
        return mp.mod.FaceDetector.createFromOptions(mp.vision, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate: delegate },
          runningMode: "IMAGE",
          minDetectionConfidence: 0.5
        });
      });
    });
  }
  function getSegmenter() {
    return getModel("segmenter", function () {
      return createWithFallback("segmenter", function (mp, delegate) {
        return mp.mod.ImageSegmenter.createFromOptions(mp.vision, {
          baseOptions: { modelAssetPath: SELFIE_MODEL, delegate: delegate },
          runningMode: "IMAGE",
          outputCategoryMask: true,
          outputConfidenceMasks: true
        });
      });
    });
  }
  var MODEL_TIMEOUT = 90000;
  var MODEL_TIMEOUT_MSG = "The on-device model is taking too long to download. " +
    "Check your internet connection and press retry — your photo has not been uploaded anywhere.";

  /* ---------- 1. Face Blur (privacy) ---------- */
  R("face-blur-privacy", function (root, h) {
    var loaded = null, work = null, boxes = [], drag = null, runId = 0;
    var canvas = previewCanvas(h, 1000, 700);
    canvas.style.touchAction = "none";
    canvas.style.cursor = "crosshair";
    var status = h.resultBox();
    var style = h.select([["blur", "Blur"], ["pixelate", "Pixelate"], ["black", "Black box"]], "blur");
    var strength = sliderField(h, "Blur / pixel strength", 4, 60, 24, "", function (v) {
      boxes.forEach(function (b) { b.strength = v; });
      draw();
    });
    style.addEventListener("change", function () {
      boxes.forEach(function (b) { b.mode = style.value; });
      draw();
    });

    singleImage(root, h, function (l) {
      loaded = l; boxes = []; drag = null;
      work = workingCanvas(h, l, 2048);
      canvas.width = work.w; canvas.height = work.h;
      draw();
      detectFaces(); /* auto-try the on-device model; manual boxes work regardless */
    }, "Drop a photo here or click to choose");

    function applyBox(ctx, r) {
      var x = Math.round(clamp(r.x, 0, canvas.width));
      var y = Math.round(clamp(r.y, 0, canvas.height));
      var w = Math.round(clamp(r.w, 0, canvas.width - x));
      var hh = Math.round(clamp(r.h, 0, canvas.height - y));
      if (w < 2 || hh < 2) return;
      if (r.mode === "black") { ctx.fillStyle = "#000000"; ctx.fillRect(x, y, w, hh); return; }
      if (r.mode === "blur") {
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip();
        var filterOk = false;
        try {
          ctx.filter = "blur(" + Math.max(4, r.strength) + "px)";
          filterOk = !!ctx.filter && ctx.filter !== "none";
        } catch (e) { filterOk = false; }
        if (filterOk) ctx.drawImage(work.canvas, 0, 0);
        ctx.restore();
        if (filterOk) return;
        /* No canvas filter support: pixelate instead so the face is still hidden. */
      }
      var block = Math.max(4, r.strength);
      var sw = Math.max(1, Math.round(w / block)), sh = Math.max(1, Math.round(hh / block));
      var tmp = h.canvas(sw, sh);
      tmp.getContext("2d").drawImage(work.canvas, x, y, w, hh, 0, 0, sw, sh);
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, sw, sh, x, y, w, hh);
      ctx.restore();
    }
    function draw() {
      var ctx = canvas.getContext("2d");
      if (!work) {
        placeholder(ctx, canvas.width, canvas.height, "#334155", "#0f172a",
          "Upload a photo — faces are blurred automatically");
        return;
      }
      ctx.drawImage(work.canvas, 0, 0);
      boxes.forEach(function (r) { applyBox(ctx, r); });
      if (drag) {
        ctx.save();
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = Math.max(2, canvas.width / 400);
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
      if (!work) { h.toast("Choose a photo first.", true); return; }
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
        boxes.push({ x: drag.x, y: drag.y, w: drag.w, h: drag.h,
          mode: style.value, strength: +strength.input.value, auto: false });
        setStatus(h, status, boxes.length + " area(s) hidden. Drag to add more, or download when ready.");
      }
      drag = null; draw();
    }
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", function () { drag = null; draw(); });

    var detectBtn = h.btn("Detect faces again", function () {
      if (!work) throw new Error("Choose a photo first.");
      return detectFaces();
    }, "ghost");

    async function detectFaces() {
      var myRun = ++runId;
      detectBtn.textContent = "Detect faces again";
      var done = h.busy(detectBtn, "Detecting…");
      setStatus(h, status, "Loading on-device face model (first time only) and looking for faces… " +
        "You can already drag boxes over faces manually while it loads.");
      try {
        var found;
        try {
          found = await runDetection();
        } catch (e1) {
          /* GPU delegate can fail at inference time on some devices: retry once on CPU. */
          if (!forceCpu.face && (!e1 || e1.message !== MODEL_TIMEOUT_MSG)) {
            forceCpu.face = true;
            delete modelCache.face;
            found = await runDetection();
          } else throw e1;
        }
        if (myRun !== runId) return; /* a newer photo replaced this one */
        boxes = boxes.filter(function (b) { return !b.auto; }).concat(found);
        draw();
        var note = downscaleNote(work, loaded);
        if (found.length) {
          setStatus(h, status, "✅ Found and hid " + found.length + " face(s). " +
            "Check the preview — drag extra boxes over anything missed (side profiles, small or covered faces), " +
            "then download." + (note ? " " + note : ""));
        } else {
          setStatus(h, status, "No faces were detected automatically. No problem: drag a box over each " +
            "face yourself (mouse or touch) and it will be hidden the same way." + (note ? " " + note : ""));
        }
      } catch (e) {
        if (myRun !== runId) return;
        setStatus(h, status, "⚠️ Automatic face detection could not run (" +
          ((e && e.message) || "model failed to load") + "). Manual mode still works fully: " +
          "drag boxes over the faces yourself, then download. You can also press “Detect faces again” to retry.");
      } finally { done(); }
    }
    async function runDetection() {
      var detector = await withTimeout(getFaceDetector(), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
      var result = detector.detect(work.canvas);
      var detections = (result && result.detections) || [];
      return detections.map(function (d) {
        var bb = d.boundingBox || {};
        /* Expand the box so hairline, ears and chin are covered too. */
        var mx = (bb.width || 0) * 0.28, my = (bb.height || 0) * 0.32;
        var x = clamp((bb.originX || 0) - mx, 0, work.w);
        var y = clamp((bb.originY || 0) - my, 0, work.h);
        return {
          x: x, y: y,
          w: clamp((bb.width || 0) + mx * 2, 0, work.w - x),
          h: clamp((bb.height || 0) + my * 2, 0, work.h - y),
          mode: style.value, strength: +strength.input.value, auto: true
        };
      }).filter(function (b) { return b.w > 4 && b.h > 4; });
    }

    function requireReady() {
      if (!work) throw new Error("Choose a photo first.");
      if (!boxes.length) throw new Error("No areas hidden yet — wait for detection or drag a box over a face.");
      drag = null; draw();
    }
    draw();
    root.append(
      h.note("On-device model: face detection runs in your browser (MediaPipe). " +
        "The model downloads once; your photo is never uploaded."),
      h.row(h.field("Hide style", style), strength.wrap),
      canvas, status,
      h.note("Manual fallback always works: drag a rectangle over any face or private detail. " +
        "Changing the style or strength updates every box, so check the preview before sharing."),
      h.actions(
        detectBtn,
        h.btn("Undo last box", function () { boxes.pop(); draw(); }, "ghost"),
        h.btn("Clear all boxes", function () { boxes = []; draw(); }, "ghost"),
        h.btn("Download PNG", async function () {
          requireReady();
          await downloadCanvas(h, canvas, h.baseName(loaded.file.name) + "-faces-hidden.png");
        }),
        h.btn("Download JPG", async function () {
          requireReady();
          await downloadCanvas(h, canvas, h.baseName(loaded.file.name) + "-faces-hidden.jpg",
            "image/jpeg", 0.92);
        }, "ghost")));
  });

  /* ---------- 2. Background Remover (person segmentation) ---------- */
  R("background-remover", function (root, h) {
    var loaded = null, work = null, mask = null, runId = 0;
    /* mask = { conf: Float32Array (0..1 person confidence), w, h } */
    var canvas = checkerboard(previewCanvas(h, 1000, 700));
    var status = h.resultBox();
    var feather = sliderField(h, "Edge softness", 0, 100, 45, "%", function () { render(); });

    singleImage(root, h, function (l) {
      loaded = l; mask = null;
      work = workingCanvas(h, l, 2048);
      canvas.width = work.w; canvas.height = work.h;
      render();
      removeBackground();
    }, "Drop a portrait photo here or click to choose");

    var runBtn = h.btn("Remove background", function () {
      if (!work) throw new Error("Choose a photo first.");
      return removeBackground();
    });

    async function removeBackground() {
      var myRun = ++runId;
      runBtn.textContent = "Remove background";
      var done = h.busy(runBtn, "Working…");
      setStatus(h, status, "Loading on-device model (first time only) and separating the person " +
        "from the background… this can take a few seconds on a phone.");
      try {
        var found;
        try {
          found = await runSegmentation();
        } catch (e1) {
          if (!forceCpu.segmenter && (!e1 || e1.message !== MODEL_TIMEOUT_MSG)) {
            forceCpu.segmenter = true;
            delete modelCache.segmenter;
            found = await runSegmentation();
          } else throw e1;
        }
        if (myRun !== runId) return;
        mask = found;
        render();
        var note = downscaleNote(work, loaded);
        setStatus(h, status, "✅ Background removed. The chequered area is transparent. " +
          "Adjust edge softness if the outline looks too sharp or too fuzzy, then download the PNG." +
          (note ? " " + note : ""));
      } catch (e) {
        if (myRun !== runId) return;
        mask = null; render();
        setStatus(h, status, "⚠️ The on-device model could not run (" +
          ((e && e.message) || "model failed to load") + "). Nothing was uploaded. " +
          "Check your internet connection (the model downloads once) and press “Remove background” to retry. " +
          "A clear, well-lit portrait of one person works best.");
      } finally { done(); }
    }

    async function runSegmentation() {
      var segmenter = await withTimeout(getSegmenter(), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
      var result = segmenter.segment(work.canvas);
      try {
        return extractPersonMask(segmenter, result);
      } finally {
        try { if (result && result.categoryMask) result.categoryMask.close(); } catch (e) { /* ignore */ }
        try {
          ((result && result.confidenceMasks) || []).forEach(function (m) { m.close(); });
        } catch (e) { /* ignore */ }
      }
    }

    /* Work out which output channel is "person". The selfie model is binary;
       builds differ in whether they expose one foreground confidence mask or
       one mask per label (background, person), so consult the label list
       when available and fall back to those two known shapes. */
    function extractPersonMask(segmenter, result) {
      var personIndex = null;
      try {
        var labels = (typeof segmenter.getLabels === "function") ? segmenter.getLabels() : null;
        if (labels && labels.length) {
          labels.forEach(function (l, i) {
            var name = String((l && (l.label || l.displayName)) || "").toLowerCase();
            if (/person|foreground|selfie|human/.test(name)) {
              personIndex = (l && typeof l.index === "number") ? l.index : i;
            }
          });
        }
      } catch (e) { personIndex = null; }

      var confMasks = (result && result.confidenceMasks) || [];
      if (confMasks.length) {
        var idx = 0;
        if (personIndex != null && personIndex < confMasks.length) idx = personIndex;
        else if (confMasks.length === 2) idx = 1; /* [background, person] */
        var m = confMasks[idx];
        var data = m.getAsFloat32Array();
        return { conf: new Float32Array(data), w: m.width, h: m.height };
      }
      var cat = result && result.categoryMask;
      if (cat) {
        var raw = cat.getAsUint8Array();
        var want = (personIndex != null) ? personIndex : 1;
        var conf = new Float32Array(raw.length);
        for (var i = 0; i < raw.length; i++) conf[i] = (raw[i] === want) ? 1 : 0;
        return { conf: conf, w: cat.width, h: cat.height };
      }
      throw new Error("the model returned no mask for this photo");
    }

    function render() {
      var ctx = canvas.getContext("2d");
      if (!work) {
        placeholder(ctx, canvas.width, canvas.height, "#7c3aed", "#db2777",
          "Upload a portrait to remove its background");
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(work.canvas, 0, 0);
      if (!mask) return;
      /* Build an alpha mask at model resolution: smoothstep on the confidence
         feathers the edge, and scaling it up with smoothing softens further. */
      var soft = (+feather.input.value) / 100;         /* 0..1 */
      var lo = 0.5 - soft * 0.45, hi = 0.5 + soft * 0.45;
      var mc = h.canvas(mask.w, mask.h);
      var mctx = mc.getContext("2d");
      var imgData = mctx.createImageData(mask.w, mask.h);
      var px = imgData.data;
      for (var i = 0; i < mask.conf.length; i++) {
        var t = clamp((mask.conf[i] - lo) / Math.max(0.02, hi - lo), 0, 1);
        var a = t * t * (3 - 2 * t);                   /* smoothstep */
        var o = i * 4;
        px[o] = 255; px[o + 1] = 255; px[o + 2] = 255;
        px[o + 3] = Math.round(a * 255);
      }
      mctx.putImageData(imgData, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = "destination-in";
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      if (soft > 0.05) {
        try { ctx.filter = "blur(" + (soft * Math.max(1, canvas.width / 500)).toFixed(1) + "px)"; }
        catch (e) { /* older browser: smoothstep alone still feathers */ }
      }
      ctx.drawImage(mc, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }

    render();
    root.append(
      h.note("Best for people and portraits. Runs on your device (MediaPipe selfie segmentation): " +
        "the model downloads once, your photo is never uploaded. Busy group shots, pets and objects " +
        "may not separate cleanly."),
      feather.wrap, canvas, status,
      h.actions(
        runBtn,
        h.btn("Download transparent PNG", async function () {
          if (!work) throw new Error("Choose a photo first.");
          if (!mask) throw new Error("Remove the background first — if it failed, press “Remove background” to retry.");
          render();
          await downloadCanvas(h, canvas, h.baseName(loaded.file.name) + "-no-background.png");
        }),
        h.btn("Download on white (JPG)", async function () {
          if (!work) throw new Error("Choose a photo first.");
          if (!mask) throw new Error("Remove the background first — if it failed, press “Remove background” to retry.");
          render();
          var flat = h.canvas(canvas.width, canvas.height);
          var fctx = flat.getContext("2d");
          fctx.fillStyle = "#ffffff"; fctx.fillRect(0, 0, flat.width, flat.height);
          fctx.drawImage(canvas, 0, 0);
          await downloadCanvas(h, flat, h.baseName(loaded.file.name) + "-white-bg.jpg",
            "image/jpeg", 0.92);
        }, "ghost")));
  });

  /* ---------- 3. Photo to Sketch (pure canvas) ---------- */
  R("photo-to-sketch", function (root, h) {
    var loaded = null, work = null, rafPending = false;
    var canvas = previewCanvas(h, 1000, 700);
    var status = h.resultBox();
    var detail = sliderField(h, "Line softness (blur)", 1, 40, 12, "", schedule);
    var contrast = sliderField(h, "Contrast / line darkness", 40, 260, 130, "%", schedule);
    var invert = h.checkbox("Dark paper (invert — chalk style)", false);
    invert.input.addEventListener("change", schedule);

    singleImage(root, h, function (l) {
      loaded = l;
      work = workingCanvas(h, l, 1400);
      canvas.width = work.w; canvas.height = work.h;
      var note = downscaleNote(work, l);
      if (note) setStatus(h, status, note); else status.hidden = true;
      render();
    }, "Drop a photo here or click to choose");

    function schedule() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () { rafPending = false; render(); });
    }
    /* Separable sliding-window box blur over a grayscale Float32Array. */
    function boxBlur(src, w, hh, radius) {
      var tmp = new Float32Array(src.length), out = new Float32Array(src.length);
      var x, y, i, sum, count;
      for (y = 0; y < hh; y++) {
        sum = 0; count = 0;
        var rowOff = y * w;
        for (x = -radius; x <= radius; x++) {
          if (x >= 0 && x < w) { sum += src[rowOff + x]; count++; }
        }
        for (x = 0; x < w; x++) {
          tmp[rowOff + x] = sum / count;
          var xOut = x - radius, xIn = x + radius + 1;
          if (xOut >= 0) { sum -= src[rowOff + xOut]; count--; }
          if (xIn < w) { sum += src[rowOff + xIn]; count++; }
        }
      }
      for (x = 0; x < w; x++) {
        sum = 0; count = 0;
        for (y = -radius; y <= radius; y++) {
          if (y >= 0 && y < hh) { sum += tmp[y * w + x]; count++; }
        }
        for (y = 0; y < hh; y++) {
          out[y * w + x] = sum / count;
          var yOut = y - radius, yIn = y + radius + 1;
          if (yOut >= 0) { sum -= tmp[yOut * w + x]; count--; }
          if (yIn < hh) { sum += tmp[yIn * w + x]; count++; }
        }
      }
      return out;
    }
    function render() {
      var ctx = canvas.getContext("2d");
      if (!work) {
        placeholder(ctx, canvas.width, canvas.height, "#64748b", "#1e293b",
          "Upload a photo to turn it into a pencil sketch");
        return;
      }
      var w = work.w, hh = work.h;
      var src = work.canvas.getContext("2d").getImageData(0, 0, w, hh).data;
      var gray = new Float32Array(w * hh);
      for (var i = 0, p = 0; i < gray.length; i++, p += 4) {
        gray[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
      }
      /* Classic dodge blend: blur the inverted grayscale, then divide.
         Flat areas go white; edges stay as pencil lines. Two blur passes
         approximate a gaussian. */
      var inv = new Float32Array(gray.length);
      for (var j = 0; j < gray.length; j++) inv[j] = 255 - gray[j];
      var radius = Math.max(1, Math.round(+detail.input.value));
      var blurred = boxBlur(boxBlur(inv, w, hh, radius), w, hh, radius);
      var k = (+contrast.input.value) / 100;
      var out = ctx.createImageData(w, hh);
      var px = out.data;
      for (var n = 0, q = 0; n < gray.length; n++, q += 4) {
        var denom = 255 - blurred[n];
        var v = denom <= 0 ? 255 : clamp(gray[n] * 255 / denom, 0, 255);
        v = clamp(255 - (255 - v) * k, 0, 255);       /* deepen lines */
        if (invert.input.checked) v = 255 - v;
        px[q] = v; px[q + 1] = v; px[q + 2] = v; px[q + 3] = 255;
      }
      ctx.putImageData(out, 0, 0);
    }

    render();
    root.append(
      h.note("Pure canvas, no model and no upload: grayscale, inverted blur and a dodge blend " +
        "turn your photo into a pencil sketch right in the browser."),
      h.row(detail.wrap, contrast.wrap), invert.wrap, canvas, status,
      h.actions(h.btn("Download sketch PNG", async function () {
        if (!work) throw new Error("Choose a photo first.");
        render();
        await downloadCanvas(h, canvas, h.baseName(loaded.file.name) + "-sketch.png");
      })));
  });

  /* ---------- 4. Signature Extractor (pure canvas) ---------- */
  R("signature-extractor", function (root, h) {
    var loaded = null, work = null, rafPending = false, hasInk = false;
    var canvas = checkerboard(previewCanvas(h, 1000, 500));
    var status = h.resultBox();
    var sensitivity = sliderField(h, "Sensitivity (higher keeps fainter strokes)", 60, 245, 190, "", schedule);
    var ink = h.select([["black", "Black ink"], ["blue", "Blue ink"],
      ["original", "Original colours"]], "black");
    ink.addEventListener("change", schedule);
    var invert = h.checkbox("White ink on dark paper (invert)", false);
    var trim = h.checkbox("Trim empty margins", true);
    invert.input.addEventListener("change", schedule);
    trim.input.addEventListener("change", schedule);

    singleImage(root, h, function (l) {
      loaded = l;
      work = workingCanvas(h, l, 1800);
      render();
      var note = downscaleNote(work, l);
      if (note && hasInk) setStatus(h, status, note);
    }, "Drop a photo or scan of your signature here");

    function schedule() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(function () { rafPending = false; render(); });
    }
    function render() {
      var ctx = canvas.getContext("2d");
      if (!work) {
        canvas.width = 1000; canvas.height = 500;
        placeholder(ctx, canvas.width, canvas.height, "#0ea5e9", "#6366f1",
          "Upload a signature photo to extract it");
        return;
      }
      var w = work.w, hh = work.h;
      var src = work.canvas.getContext("2d").getImageData(0, 0, w, hh).data;
      var threshold = +sensitivity.input.value;
      var softEdge = 42; /* anti-alias band below the threshold */
      var inv = invert.input.checked;
      var inkRgb = ink.value === "blue" ? [29, 64, 175]
        : ink.value === "black" ? [17, 17, 17] : null;
      var full = h.canvas(w, hh);
      var fctx = full.getContext("2d");
      var out = fctx.createImageData(w, hh);
      var px = out.data;
      var minX = w, minY = hh, maxX = -1, maxY = -1;
      for (var y = 0; y < hh; y++) {
        for (var x = 0; x < w; x++) {
          var i = y * w + x, p = i * 4;
          var lum = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
          if (inv) lum = 255 - lum;
          /* Darker than threshold = ink; fade alpha across the soft band so
             stroke edges stay smooth instead of jagged. */
          var a = clamp((threshold - lum) / softEdge, 0, 1);
          /* Ignore the original alpha channel: paper photos are opaque. */
          px[p + 3] = Math.round(a * 255);
          if (inkRgb) {
            px[p] = inkRgb[0]; px[p + 1] = inkRgb[1]; px[p + 2] = inkRgb[2];
          } else if (inv) {
            px[p] = 255 - src[p]; px[p + 1] = 255 - src[p + 1]; px[p + 2] = 255 - src[p + 2];
          } else {
            px[p] = src[p]; px[p + 1] = src[p + 1]; px[p + 2] = src[p + 2];
          }
          if (a > 0.04) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      fctx.putImageData(out, 0, 0);
      hasInk = maxX >= 0;
      if (!hasInk) {
        canvas.width = w; canvas.height = hh;
        ctx.clearRect(0, 0, w, hh);
        setStatus(h, status, "No signature strokes found at this sensitivity. " +
          "Raise the sensitivity slider, or tick “invert” if the ink is lighter than the paper.");
        return;
      }
      if (trim.input.checked) {
        var pad = Math.max(8, Math.round(Math.max(w, hh) * 0.012));
        var tx = Math.max(0, minX - pad), ty = Math.max(0, minY - pad);
        var tw = Math.min(w, maxX + pad + 1) - tx;
        var th = Math.min(hh, maxY + pad + 1) - ty;
        canvas.width = tw; canvas.height = th;
        ctx.clearRect(0, 0, tw, th);
        ctx.drawImage(full, tx, ty, tw, th, 0, 0, tw, th);
      } else {
        canvas.width = w; canvas.height = hh;
        ctx.clearRect(0, 0, w, hh);
        ctx.drawImage(full, 0, 0);
      }
      status.hidden = true;
    }

    render();
    root.append(
      h.note("Turns a photo or scan of your signature into a transparent PNG you can paste " +
        "onto documents. The chequered area is see-through. Everything happens in your browser — " +
        "your signature is never uploaded."),
      h.row(sensitivity.wrap, h.field("Ink colour", ink)),
      h.row(invert.wrap, trim.wrap),
      canvas, status,
      h.note("Tip: photograph the signature flat, in good light, filling most of the frame. " +
        "If paper shadows appear, lower the sensitivity; if faint strokes vanish, raise it."),
      h.actions(
        h.btn("Download signature PNG", async function () {
          if (!work) throw new Error("Choose a signature photo first.");
          render();
          if (!hasInk) throw new Error("No signature strokes found — adjust the sensitivity slider first.");
          await downloadCanvas(h, canvas, "signature.png");
        }),
        h.btn("Download on white (JPG)", async function () {
          if (!work) throw new Error("Choose a signature photo first.");
          render();
          if (!hasInk) throw new Error("No signature strokes found — adjust the sensitivity slider first.");
          var flat = h.canvas(canvas.width, canvas.height);
          var fctx = flat.getContext("2d");
          fctx.fillStyle = "#ffffff"; fctx.fillRect(0, 0, flat.width, flat.height);
          fctx.drawImage(canvas, 0, 0);
          await downloadCanvas(h, flat, "signature-white.jpg", "image/jpeg", 0.92);
        }, "ghost")));
  });

  /* ---------- 5. Object Detector (COCO-SSD, on-device) ---------- */
  var cocoPromise = null;
  function loadCoco(h) {
    if (!cocoPromise) {
      cocoPromise = (async function () {
        await h.loadScript(TFJS);
        await h.loadScript(COCO_SSD);
        if (typeof cocoSsd === "undefined")
          throw new Error("object detection library failed to load");
        return cocoSsd.load({ base: "lite_mobilenet_v2" });
      })().catch(function (e) { cocoPromise = null; throw e; });
    }
    return cocoPromise;
  }

  R("object-detector", function (root, h) {
    var loaded = null, work = null, detections = null, runId = 0;
    var canvas = previewCanvas(h, 1000, 700);
    var status = h.resultBox();
    var results = h.resultBox();
    var minConf = sliderField(h, "Minimum confidence", 30, 90, 50, "%", function () { draw(); renderTable(); });
    var PALETTE = ["#4f46e5", "#dc2626", "#059669", "#d97706", "#0891b2", "#db2777",
      "#65a30d", "#7c3aed", "#ea580c", "#0d9488", "#b91c1c", "#2563eb"];

    singleImage(root, h, function (l) {
      loaded = l; detections = null;
      work = workingCanvas(h, l, 1600);
      canvas.width = work.w; canvas.height = work.h;
      draw(); results.hidden = true;
      detectObjects();
    }, "Drop a photo here or click to choose");

    var runBtn = h.btn("Detect objects", function () {
      if (!work) throw new Error("Choose a photo first.");
      return detectObjects();
    });

    async function detectObjects() {
      var myRun = ++runId;
      runBtn.textContent = "Detect objects";
      var done = h.busy(runBtn, "Detecting…");
      setStatus(h, status, "Downloading on-device model (first time only), then detecting objects " +
        "in your browser… your photo is not uploaded.");
      try {
        var model = await withTimeout(loadCoco(h), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
        var found = await model.detect(work.canvas, 30, 0.3);
        if (myRun !== runId) return;
        detections = (found || []).slice().sort(function (a, b) { return b.score - a.score; });
        draw(); renderTable();
        var shown = visible().length;
        var note = downscaleNote(work, loaded);
        setStatus(h, status, shown
          ? "✅ Found " + shown + " object(s) at " + minConf.input.value + "% confidence or above. " +
            "Lower the slider to see weaker guesses." + (note ? " " + note : "")
          : "No objects recognised at " + minConf.input.value + "% confidence. Try lowering the slider, " +
            "or a clearer photo — this model knows 80 everyday things (people, vehicles, animals, " +
            "furniture, food…) and can miss small or unusual items." + (note ? " " + note : ""));
      } catch (e) {
        if (myRun !== runId) return;
        detections = null; draw(); results.hidden = true;
        setStatus(h, status, "⚠️ The on-device model could not load or run (" +
          ((e && e.message) || "unknown error") + "). Nothing was uploaded. " +
          "Check your internet connection (the model downloads once) and press “Detect objects” to retry.");
      } finally { done(); }
    }

    function visible() {
      if (!detections) return [];
      var min = (+minConf.input.value) / 100;
      return detections.filter(function (d) { return d.score >= min; });
    }
    function colourFor(cls) {
      var hash = 0;
      var s = String(cls || "");
      for (var i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
      return PALETTE[hash % PALETTE.length];
    }
    function draw() {
      var ctx = canvas.getContext("2d");
      if (!work) {
        placeholder(ctx, canvas.width, canvas.height, "#065f46", "#0f766e",
          "Upload a photo to detect objects in it");
        return;
      }
      ctx.drawImage(work.canvas, 0, 0);
      var fs = clamp(canvas.width * 0.026, 14, 34);
      var lw = clamp(canvas.width / 320, 2, 6);
      visible().forEach(function (d) {
        var x = d.bbox[0], y = d.bbox[1], w = d.bbox[2], hh = d.bbox[3];
        var colour = colourFor(d.class);
        ctx.save();
        ctx.strokeStyle = colour; ctx.lineWidth = lw;
        ctx.strokeRect(x, y, w, hh);
        var label = String(d.class) + " " + Math.round(d.score * 100) + "%";
        ctx.font = "700 " + fs + "px Arial, sans-serif";
        var tw = ctx.measureText(label).width + fs * 0.7;
        var ly = y - fs * 1.35;
        if (ly < 0) ly = y + lw;
        ctx.fillStyle = colour;
        ctx.fillRect(clamp(x, 0, Math.max(0, canvas.width - tw)), ly, tw, fs * 1.35);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "left"; ctx.textBaseline = "middle";
        ctx.fillText(label, clamp(x, 0, Math.max(0, canvas.width - tw)) + fs * 0.35, ly + fs * 0.7);
        ctx.restore();
      });
    }
    function renderTable() {
      var rows = visible();
      if (!detections || !rows.length) { results.hidden = true; return; }
      h.show(results, "<h3>Detections</h3>" + h.table(
        ["#", "Object", "Confidence", "Box (x, y, width × height)"],
        rows.map(function (d, i) {
          return [String(i + 1), String(d.class), Math.round(d.score * 100) + "%",
            Math.round(d.bbox[0]) + ", " + Math.round(d.bbox[1]) + ", " +
            Math.round(d.bbox[2]) + " × " + Math.round(d.bbox[3]) + " px"];
        })));
    }

    draw();
    root.append(
      h.note("On-device model: COCO-SSD runs in your browser and recognises 80 everyday object " +
        "types. The model downloads once; your photo is never uploaded."),
      minConf.wrap, canvas, status, results,
      h.actions(
        runBtn,
        h.btn("Download annotated PNG", async function () {
          if (!work) throw new Error("Choose a photo first.");
          if (!detections) throw new Error("Detect objects first — if it failed, press “Detect objects” to retry.");
          draw();
          await downloadCanvas(h, canvas, h.baseName(loaded.file.name) + "-objects.png");
        }, "ghost")));
  });
})();
