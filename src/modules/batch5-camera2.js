/* ToolsForAll — Batch 5 camera tools.
   Local only: no token, no API key, no server. Camera video is processed
   entirely on the visitor's device and is never uploaded or recorded.
   The two MediaPipe models below are downloaded once (pinned CDN, only when
   those tool pages are used) and run in the browser, mirroring batch4-image.js. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* Pinned on-device model assets (loaded on demand, these pages only). */
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
  var HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

  var REDUCED_MOTION = !!(window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  /* ---------- shared helpers ---------- */
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function mediaError(e, device) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError"))
      return "Permission denied. Click the camera icon in your browser's address bar, " +
        "allow camera access for this site, then press Start again.";
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError"))
      return "No " + device + " was found on this device. Plug one in (or check it is " +
        "not disabled in system settings) and try again.";
    if (e && e.name === "NotReadableError")
      return "Your " + device + " is busy — another app or tab may be using it. " +
        "Close that and try again.";
    if (e && e.name === "AbortError")
      return "Starting the " + device + " was interrupted. Press Start to try again.";
    return "Could not start the " + device + (e && e.message ? ": " + e.message : ".");
  }
  function bigBtn(h, label, fn, cls) {
    var b = h.btn(label, fn, cls);
    b.style.cssText = "min-height:52px;padding:12px 20px;font-size:16px;font-weight:700";
    return b;
  }
  function actionsWrap(h) {
    var w = h.actions.apply(null, Array.prototype.slice.call(arguments, 1));
    w.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:12px 0";
    return w;
  }
  function sliderField(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    r.style.cssText = "flex:1 1 180px;min-height:44px";
    r.setAttribute("aria-label", label);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    lab.style.cssText = "min-width:52px;font-weight:700";
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      if (onInput) onInput(+r.value);
    });
    var wrap = h.field(label, h.row(r, lab));
    return { input: r, wrap: wrap };
  }
  function makeVideo(h) {
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.setAttribute("playsinline", "");
    return video;
  }
  function ensureCameraSupport() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      throw new Error("This browser does not support camera access. Try a recent Chrome, " +
        "Edge, Firefox or Safari" + (window.isSecureContext === false
          ? " — camera access also needs a secure (HTTPS) page." : "."));
  }
  function getCameraStream() {
    ensureCameraSupport();
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
  }
  function stopStream(stream, video) {
    if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
    if (video) { try { video.pause(); } catch (e) { /* ignore */ } video.srcObject = null; }
  }
  function withTimeout(promise, ms, msg) {
    return Promise.race([
      promise,
      new Promise(function (resolve, reject) {
        setTimeout(function () { reject(new Error(msg)); }, ms);
      })
    ]);
  }
  var MODEL_TIMEOUT = 90000;
  var MODEL_TIMEOUT_MSG = "The on-device model is taking too long to download. " +
    "Check your internet connection and press Start to retry — your camera video " +
    "has not been uploaded anywhere.";

  /* ---------- MediaPipe Tasks Vision (hand + face landmarkers) ---------- */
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
  function getHandLandmarker() {
    return getModel("hand", function () {
      return createWithFallback("hand", function (mp, delegate) {
        return mp.mod.HandLandmarker.createFromOptions(mp.vision, {
          baseOptions: { modelAssetPath: HAND_MODEL, delegate: delegate },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5
        });
      });
    });
  }
  function getFaceLandmarker() {
    return getModel("faceLandmarks", function () {
      return createWithFallback("faceLandmarks", function (mp, delegate) {
        return mp.mod.FaceLandmarker.createFromOptions(mp.vision, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate: delegate },
          runningMode: "VIDEO",
          numFaces: 1,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false
        });
      });
    });
  }

  /* ================= 1. Air Piano ================= */
  R("air-piano", function (root, h) {
    /* One octave C4–B4 plus C5, chromatic order. whiteBefore = index of the
       white key immediately left of a black key. */
    var NOTES = [
      { name: "C4", midi: 60, black: false, white: 0 },
      { name: "C#4", midi: 61, black: true, whiteBefore: 0 },
      { name: "D4", midi: 62, black: false, white: 1 },
      { name: "D#4", midi: 63, black: true, whiteBefore: 1 },
      { name: "E4", midi: 64, black: false, white: 2 },
      { name: "F4", midi: 65, black: false, white: 3 },
      { name: "F#4", midi: 66, black: true, whiteBefore: 3 },
      { name: "G4", midi: 67, black: false, white: 4 },
      { name: "G#4", midi: 68, black: true, whiteBefore: 4 },
      { name: "A4", midi: 69, black: false, white: 5 },
      { name: "A#4", midi: 70, black: true, whiteBefore: 5 },
      { name: "B4", midi: 71, black: false, white: 6 },
      { name: "C5", midi: 72, black: false, white: 7 }
    ];
    var WHITE_COUNT = 8;
    var noteByName = {};
    NOTES.forEach(function (n) {
      n.freq = 440 * Math.pow(2, (n.midi - 69) / 12);
      noteByName[n.name] = n;
    });

    var audioCtx = null, masterGain = null, activeOscs = [];
    var heldNotes = {};        /* name -> true while a finger/mouse holds the key */
    var flashNotes = {};       /* name -> token, brief highlight after any trigger */
    var hoverNote = null;      /* note under the fingertip cursor */
    var keyEls = {};

    var status = h.note("🎹 The piano works right now by touch or click. " +
      "Press Start camera to also play in the air: move your index fingertip over a key " +
      "and pinch (thumb to index finger) to play it; open the pinch to play again.");
    var lastNote = h.note("No note played yet.");
    var volume = sliderField(h, "Volume", 0, 100, 70, "%", function (v) {
      if (masterGain) masterGain.gain.value = (v / 100) * 0.9;
    });

    /* --- piano keyboard --- */
    var pianoWrap = h.el("div");
    pianoWrap.style.cssText = "position:relative;width:100%;max-width:860px;margin:12px auto;" +
      "height:min(54vw,300px);min-height:200px;border-radius:14px;" +
      "box-shadow:0 6px 24px rgba(0,0,0,.25);touch-action:manipulation;user-select:none;" +
      "-webkit-user-select:none";
    pianoWrap.setAttribute("aria-label", "Piano keyboard, C4 to C5");

    function paintKeys() {
      NOTES.forEach(function (n) {
        var el = keyEls[n.name];
        if (!el) return;
        var active = !!(heldNotes[n.name] || flashNotes[n.name]);
        var hover = hoverNote === n.name && !active;
        if (n.black) {
          el.style.background = active ? "#7c3aed" : hover ? "#374151" : "#111827";
          el.style.color = "#ffffff";
        } else {
          el.style.background = active ? "#f59e0b" : hover ? "#dbeafe" : "#ffffff";
          el.style.color = "#111827";
        }
        el.style.transform = active && !REDUCED_MOTION ? "translateY(2px)" : "";
      });
    }
    function flash(name) {
      var token = Date.now() + Math.random();
      flashNotes[name] = token;
      paintKeys();
      setTimeout(function () {
        if (flashNotes[name] === token) { delete flashNotes[name]; paintKeys(); }
      }, 500);
    }

    NOTES.forEach(function (n) {
      var key = h.el("button");
      key.type = "button";
      key.setAttribute("aria-label", "Play note " + n.name);
      var label = h.el("span", null, h.esc(n.name));
      label.style.pointerEvents = "none";
      key.appendChild(label);
      var base = "position:absolute;top:0;display:flex;align-items:flex-end;justify-content:center;" +
        "cursor:pointer;font:inherit;font-weight:700;padding:0 2px 10px;margin:0;" +
        (REDUCED_MOTION ? "" : "transition:background .08s,transform .08s;");
      if (n.black) {
        key.style.cssText = base + "left:calc(" + ((n.whiteBefore + 1) * 100 / WHITE_COUNT) +
          "% - 3.6%);width:7.2%;height:62%;z-index:2;border:1px solid #000;" +
          "border-radius:0 0 8px 8px;font-size:11px;box-shadow:0 4px 8px rgba(0,0,0,.4)";
      } else {
        key.style.cssText = base + "left:" + (n.white * 100 / WHITE_COUNT) + "%;width:" +
          (100 / WHITE_COUNT) + "%;height:100%;z-index:1;border:1px solid rgba(0,0,0,.35);" +
          "border-radius:0 0 10px 10px;font-size:15px";
      }
      key.addEventListener("pointerdown", function (e) {
        e.preventDefault();
        try { key.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        heldNotes[n.name] = true;
        playNote(n.name);
        paintKeys();
      });
      function release() {
        if (heldNotes[n.name]) { delete heldNotes[n.name]; paintKeys(); }
      }
      key.addEventListener("pointerup", release);
      key.addEventListener("pointercancel", release);
      key.addEventListener("pointerleave", release);
      key.addEventListener("click", function (e) {
        /* Keyboard activation (Enter/Space) has detail 0; pointer clicks already played. */
        if (e.detail === 0) playNote(n.name);
      });
      keyEls[n.name] = key;
      pianoWrap.appendChild(key);
    });

    /* Fingertip cursor floating over the piano zones. */
    var cursor = h.el("div");
    cursor.style.cssText = "position:absolute;z-index:3;width:30px;height:30px;border-radius:50%;" +
      "background:#2563eb;border:3px solid #ffffff;box-shadow:0 2px 10px rgba(0,0,0,.45);" +
      "pointer-events:none;display:none;transform:translate(-50%,-50%)" +
      (REDUCED_MOTION ? "" : ";transition:left .05s linear,top .05s linear,background .1s");
    cursor.setAttribute("aria-hidden", "true");
    pianoWrap.appendChild(cursor);

    /* --- audio --- */
    function ensureAudio() {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error("This browser does not support WebAudio, so notes cannot play.");
        audioCtx = new AC();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = (+volume.input.value / 100) * 0.9;
        masterGain.connect(audioCtx.destination);
      }
      if (audioCtx.state === "suspended") audioCtx.resume().catch(function () { /* ignore */ });
      return audioCtx;
    }
    function closeAudio() {
      activeOscs.slice().forEach(function (entry) {
        try { entry.osc.stop(); } catch (e) { /* already stopped */ }
        try { entry.osc.disconnect(); entry.gain.disconnect(); } catch (e) { /* ignore */ }
      });
      activeOscs = [];
      if (audioCtx) { audioCtx.close().catch(function () { /* ignore */ }); audioCtx = null; masterGain = null; }
    }
    function playNote(name) {
      var n = noteByName[name];
      if (!n) return;
      try {
        var ctx = ensureAudio();
        var now = ctx.currentTime;
        var gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.9, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
        gain.connect(masterGain);
        var osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.value = n.freq;
        osc.connect(gain);
        /* A quiet octave harmonic makes the tone a little more piano-like. */
        var harmGain = ctx.createGain();
        harmGain.gain.value = 0.18;
        harmGain.connect(gain);
        var harm = ctx.createOscillator();
        harm.type = "sine";
        harm.frequency.value = n.freq * 2;
        harm.connect(harmGain);
        var entry = { osc: osc, gain: gain };
        activeOscs.push(entry);
        osc.onended = function () {
          activeOscs = activeOscs.filter(function (x) { return x !== entry; });
          try { osc.disconnect(); harm.disconnect(); harmGain.disconnect(); gain.disconnect(); }
          catch (e) { /* ignore */ }
        };
        osc.start(now); harm.start(now);
        osc.stop(now + 1.55); harm.stop(now + 1.55);
      } catch (e) {
        h.toast((e && e.message) || "Audio could not start in this browser.", true);
        return;
      }
      flash(name);
      lastNote.textContent = "♪ " + n.name + " — " + h.fmtNum(n.freq, 1) + " Hz";
    }

    /* --- camera + hand tracking --- */
    var video = makeVideo(h);
    video.style.cssText = "width:100%;max-width:320px;aspect-ratio:4/3;background:#111827;" +
      "border-radius:12px;object-fit:cover;transform:scaleX(-1);display:block;margin:0 auto";
    video.setAttribute("aria-label", "Mirrored camera preview for hand tracking");
    var stream = null, landmarker = null, raf = null, runId = 0, starting = false;
    var pinched = false, lastVideoTime = -1, detectErrors = 0, handSeen = null;
    var startBtn, stopBtn;

    function updateButtons() {
      startBtn.disabled = starting || !!stream;
      stopBtn.disabled = !stream && !starting;
    }
    function setHandStatus(seen) {
      if (handSeen === seen) return;
      handSeen = seen;
      status.textContent = seen
        ? "✋ Hand found. Move your index fingertip over a key and pinch thumb-to-index to play it. " +
          "Open the pinch fully before pinching again for the next note."
        : "👀 No hand seen yet. Hold one hand up in front of the camera, palm facing it, " +
          "in good light — the blue dot will follow your index fingertip over the piano.";
    }
    function zoneFromPoint(x, y) {
      /* Black keys occupy the top 62% and win when the fingertip is over one. */
      if (y < 0.62) {
        for (var i = 0; i < NOTES.length; i++) {
          var n = NOTES[i];
          if (!n.black) continue;
          var centre = (n.whiteBefore + 1) / WHITE_COUNT;
          if (Math.abs(x - centre) <= 0.036) return n.name;
        }
      }
      var whiteIndex = clamp(Math.floor(x * WHITE_COUNT), 0, WHITE_COUNT - 1);
      for (var j = 0; j < NOTES.length; j++) {
        if (!NOTES[j].black && NOTES[j].white === whiteIndex) return NOTES[j].name;
      }
      return "C4";
    }
    function handleHand(result) {
      var lm = result && result.landmarks && result.landmarks[0];
      if (!lm || lm.length < 10) {
        cursor.style.display = "none";
        hoverNote = null; pinched = false;
        paintKeys();
        setHandStatus(false);
        return;
      }
      setHandStatus(true);
      var tip = lm[8], thumb = lm[4];               /* index fingertip, thumb tip */
      var x = clamp(1 - tip.x, 0.01, 0.99);         /* mirror to match the preview */
      var y = clamp(tip.y, 0.02, 0.98);
      var zone = zoneFromPoint(x, y);
      if (zone !== hoverNote) { hoverNote = zone; paintKeys(); }
      cursor.style.display = "block";
      cursor.style.left = (x * 100) + "%";
      cursor.style.top = (y * 100) + "%";
      /* Pinch = thumb–index distance relative to hand size (wrist to middle knuckle),
         so it works near or far from the camera. Hysteresis stops double-triggers. */
      var handSize = Math.max(dist(lm[0], lm[9]), 0.001);
      var ratio = dist(thumb, tip) / handSize;
      if (!pinched && ratio < 0.32) {
        pinched = true;
        playNote(zone);
      } else if (pinched && ratio > 0.45) {
        pinched = false;
      }
      cursor.style.background = pinched ? "#dc2626" : "#2563eb";
      cursor.style.width = cursor.style.height = pinched ? "22px" : "30px";
    }
    function loop(myRun) {
      if (myRun !== runId || !stream || !landmarker) return;
      if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
          handleHand(landmarker.detectForVideo(video, performance.now()));
          detectErrors = 0;
        } catch (e) {
          detectErrors++;
          if (detectErrors > 30) {
            if (!forceCpu.hand) {
              forceCpu.hand = true;
              delete modelCache.hand;
            }
            stopCamera("⚠️ Hand tracking stopped working on this device. " +
              "The touch/click piano still works — press Start camera to retry.");
            return;
          }
        }
      }
      raf = requestAnimationFrame(function () { loop(myRun); });
    }
    function cleanupCamera() {
      runId++;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      stopStream(stream, video);
      stream = null; landmarker = null; starting = false;
      pinched = false; hoverNote = null; handSeen = null; lastVideoTime = -1; detectErrors = 0;
      cursor.style.display = "none";
      paintKeys();
      updateButtons();
    }
    function stopCamera(msg) {
      cleanupCamera();
      closeAudio();   /* touch piano recreates audio on the next tap */
      status.textContent = msg || "Camera stopped. Nothing was recorded or uploaded. " +
        "The piano still works by touch or click.";
    }
    async function startCamera() {
      if (stream || starting) return;
      var myRun = ++runId;
      starting = true;
      updateButtons();
      status.textContent = "Waiting for camera permission…";
      try {
        var s = await getCameraStream();
        if (myRun !== runId) { stopStream(s, null); return; }
        stream = s;
        video.srcObject = s;
        await video.play();
        if (myRun !== runId) return;
        status.textContent = "Camera is on. Loading the on-device hand model " +
          "(first time only — it downloads once, your video is never uploaded)…";
        landmarker = await withTimeout(getHandLandmarker(), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
        if (myRun !== runId) return;
        starting = false;
        handSeen = null;
        updateButtons();
        setHandStatus(false);
        loop(myRun);
      } catch (e) {
        if (myRun !== runId) return;
        var isModelError = stream && e && e.name !== "NotAllowedError" &&
          e.name !== "NotFoundError" && e.name !== "NotReadableError" &&
          e.name !== "OverconstrainedError" && e.name !== "SecurityError";
        cleanupCamera();
        status.textContent = "⚠️ " + (isModelError
          ? "The hand-tracking model could not load (" + ((e && e.message) || "unknown error") +
            "). Check your internet connection and press Start camera to retry. " +
            "The touch/click piano still works."
          : mediaError(e, "camera") + " The touch/click piano still works.");
      }
    }
    startBtn = bigBtn(h, "📷 Start camera", startCamera);
    stopBtn = bigBtn(h, "⏹ Stop camera", function () { stopCamera(); }, "ghost");
    updateButtons();
    paintKeys();

    root.append(
      h.note("🔒 Private by design: the camera stays on this device. Video is processed " +
        "in your browser only — never uploaded, never recorded. The hand model downloads " +
        "once from a pinned CDN; after that, tracking runs locally."),
      pianoWrap,
      lastNote,
      volume.wrap,
      actionsWrap(h, startBtn, stopBtn),
      video,
      status,
      h.note("Tip: sit about an arm's length from the camera with your whole hand in frame. " +
        "The top of the camera view maps to the black keys, the bottom to the white keys. " +
        "You can also tap the keys, or Tab to a key and press Enter.")
    );
  });

  /* ================= 2. Face Filter Camera ================= */
  R("face-filter-camera", function (root, h) {
    var FILTERS = [
      ["none", "🚫 None"],
      ["glasses", "🕶️ Glasses"],
      ["hat", "🎉 Party hat"],
      ["moustache", "🥸 Moustache"]
    ];
    var filter = "glasses";
    var filterBtns = {};

    var status = h.note("Press Start camera, allow access, and pick a filter. " +
      "Filters follow your face — tilt your head and they tilt with you.");
    var stage = h.el("div");
    stage.style.cssText = "position:relative;width:100%;max-width:760px;margin:12px auto;" +
      "aspect-ratio:4/3;background:#111827;border-radius:16px;overflow:hidden";
    var video = makeVideo(h);
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" +
      "transform:scaleX(-1)";
    video.setAttribute("aria-label", "Mirrored camera preview with face filter");
    var overlay = h.canvas(1280, 960);
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    var stageHint = h.el("div", null, "📷 Camera preview will appear here");
    stageHint.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;" +
      "justify-content:center;color:#e5e7eb;font-size:17px;text-align:center;padding:20px";
    stage.append(video, overlay, stageHint);

    var stream = null, landmarker = null, raf = null, runId = 0, starting = false;
    var lastVideoTime = -1, detectErrors = 0, faceSeen = null;
    var startBtn, stopBtn, snapBtn;

    function updateButtons() {
      startBtn.disabled = starting || !!stream;
      stopBtn.disabled = !stream && !starting;
      snapBtn.disabled = !stream;
    }
    function paintFilterBtns() {
      FILTERS.forEach(function (f) {
        var b = filterBtns[f[0]];
        var on = filter === f[0];
        b.className = "btn " + (on ? "primary" : "ghost");
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
    }
    var filterRow = actionsWrap(h);
    FILTERS.forEach(function (f) {
      var b = bigBtn(h, f[1], function () {
        filter = f[0];
        paintFilterBtns();
        if (!stream) status.textContent = "Filter set to “" + f[1].replace(/^\S+\s/, "") +
          "”. Press Start camera to see it on your face.";
      }, "ghost");
      filterBtns[f[0]] = b;
      filterRow.appendChild(b);
    });
    paintFilterBtns();

    /* --- filter drawing (simple vector shapes from landmarks) --- */
    function pt(lm, i, W, H) { return { x: (1 - lm[i].x) * W, y: lm[i].y * H }; }
    function avg(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
    function roundRectPath(ctx, x, y, w, hh, r) {
      r = Math.min(r, w / 2, hh / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r);
      ctx.lineTo(x + w, y + hh - r); ctx.arcTo(x + w, y + hh, x + w - r, y + hh, r);
      ctx.lineTo(x + r, y + hh); ctx.arcTo(x, y + hh, x, y + hh - r, r);
      ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r);
      ctx.closePath();
    }
    function drawGlasses(ctx, eyeL, eyeR, d, angle) {
      var c = avg(eyeL, eyeR);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(angle);
      var lensW = d * 1.02, lensH = d * 0.78, lw = Math.max(3, d * 0.09);
      [-d / 2, d / 2].forEach(function (cx) {
        roundRectPath(ctx, cx - lensW / 2, -lensH / 2, lensW, lensH, lensH * 0.32);
        ctx.fillStyle = "rgba(56,189,248,0.28)";
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = "#111827";
        ctx.stroke();
        /* shine */
        ctx.beginPath();
        ctx.moveTo(cx - lensW * 0.28, lensH * 0.3);
        ctx.lineTo(cx + lensW * 0.05, -lensH * 0.32);
        ctx.lineWidth = Math.max(2, d * 0.05);
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.stroke();
      });
      /* bridge + temples */
      ctx.lineWidth = lw;
      ctx.strokeStyle = "#111827";
      ctx.beginPath();
      ctx.moveTo(-d / 2 + lensW / 2, -lensH * 0.12);
      ctx.quadraticCurveTo(0, -lensH * 0.34, d / 2 - lensW / 2, -lensH * 0.12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-d / 2 - lensW / 2, -lensH * 0.18);
      ctx.lineTo(-d / 2 - lensW / 2 - d * 0.55, -lensH * 0.3);
      ctx.moveTo(d / 2 + lensW / 2, -lensH * 0.18);
      ctx.lineTo(d / 2 + lensW / 2 + d * 0.55, -lensH * 0.3);
      ctx.stroke();
      ctx.restore();
    }
    function drawHat(ctx, forehead, d, angle) {
      ctx.save();
      ctx.translate(forehead.x, forehead.y);
      ctx.rotate(angle);
      var halfBase = d * 1.05, baseY = -d * 0.28, apexY = -d * 2.35;
      /* cone with stripes */
      ctx.beginPath();
      ctx.moveTo(-halfBase, baseY);
      ctx.lineTo(0, apexY);
      ctx.lineTo(halfBase, baseY);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      var stripes = ["#ec4899", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7"];
      var stripeH = (baseY - apexY) / stripes.length;
      stripes.forEach(function (colour, i) {
        ctx.fillStyle = colour;
        ctx.fillRect(-halfBase, apexY + i * stripeH, halfBase * 2, stripeH + 1);
      });
      ctx.restore();
      ctx.lineWidth = Math.max(2, d * 0.04);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.stroke();
      /* brim + pompom */
      ctx.beginPath();
      ctx.ellipse(0, baseY, halfBase * 1.08, d * 0.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#facc15";
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, apexY, d * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    function drawMoustache(ctx, centre, d, angle, mouthW) {
      var halfW = Math.max(mouthW * 0.72, d * 0.78);
      ctx.save();
      ctx.translate(centre.x, centre.y);
      ctx.rotate(angle);
      ctx.fillStyle = "#3f2d20";
      [-1, 1].forEach(function (side) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.beginPath();
        ctx.moveTo(0, -d * 0.06);
        ctx.bezierCurveTo(halfW * 0.35, -d * 0.3, halfW * 0.85, -d * 0.26, halfW, d * 0.08);
        ctx.bezierCurveTo(halfW * 0.8, d * 0.3, halfW * 0.3, d * 0.26, 0, d * 0.14);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();
    }
    function drawFilter(lm) {
      var W = overlay.width, H = overlay.height;
      var ctx = overlay.getContext("2d");
      ctx.clearRect(0, 0, W, H);
      if (filter === "none" || !lm || lm.length < 292) return;
      /* Eye centres from eye-corner landmarks; mirrored x to match the preview. */
      var eyeA = avg(pt(lm, 33, W, H), pt(lm, 133, W, H));
      var eyeB = avg(pt(lm, 362, W, H), pt(lm, 263, W, H));
      var eyeL = eyeA.x <= eyeB.x ? eyeA : eyeB;
      var eyeR = eyeA.x <= eyeB.x ? eyeB : eyeA;
      var d = Math.max(dist(eyeL, eyeR), 8);        /* inter-eye distance = scale unit */
      var angle = Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x);
      if (filter === "glasses") {
        drawGlasses(ctx, eyeL, eyeR, d, angle);
      } else if (filter === "hat") {
        drawHat(ctx, pt(lm, 10, W, H), d, angle);   /* 10 = top of forehead */
      } else if (filter === "moustache") {
        var noseBottom = pt(lm, 2, W, H);
        var mouthTop = pt(lm, 13, W, H);
        var centre = avg(noseBottom, mouthTop);
        var mouthW = dist(pt(lm, 61, W, H), pt(lm, 291, W, H));
        drawMoustache(ctx, centre, d, angle, mouthW);
      }
    }
    function setFaceStatus(seen) {
      if (faceSeen === seen) return;
      faceSeen = seen;
      status.textContent = seen
        ? "😀 Face found — the filter is following you. Switch filters any time, " +
          "then press Snapshot to download a PNG."
        : "👀 No face found. Face the camera straight on, move into good light, " +
          "and keep your whole face in frame.";
    }
    function loop(myRun) {
      if (myRun !== runId || !stream || !landmarker) return;
      if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
          var result = landmarker.detectForVideo(video, performance.now());
          detectErrors = 0;
          var lm = result && result.faceLandmarks && result.faceLandmarks[0];
          if (lm) { drawFilter(lm); setFaceStatus(true); }
          else {
            overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
            setFaceStatus(false);
          }
        } catch (e) {
          detectErrors++;
          if (detectErrors > 30) {
            if (!forceCpu.faceLandmarks) {
              forceCpu.faceLandmarks = true;
              delete modelCache.faceLandmarks;
            }
            stopCamera("⚠️ Face tracking stopped working on this device. " +
              "Press Start camera to retry.");
            return;
          }
        }
      }
      raf = requestAnimationFrame(function () { loop(myRun); });
    }
    function cleanupCamera() {
      runId++;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      stopStream(stream, video);
      stream = null; landmarker = null; starting = false;
      faceSeen = null; lastVideoTime = -1; detectErrors = 0;
      overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
      stageHint.style.display = "flex";
      updateButtons();
    }
    function stopCamera(msg) {
      cleanupCamera();
      status.textContent = msg || "Camera stopped. Nothing was recorded or uploaded — " +
        "snapshots download straight to your device.";
    }
    async function startCamera() {
      if (stream || starting) return;
      var myRun = ++runId;
      starting = true;
      updateButtons();
      status.textContent = "Waiting for camera permission…";
      try {
        var s = await getCameraStream();
        if (myRun !== runId) { stopStream(s, null); return; }
        stream = s;
        video.srcObject = s;
        stageHint.style.display = "none";
        await video.play();
        if (myRun !== runId) return;
        if (video.videoWidth && video.videoHeight) {
          overlay.width = video.videoWidth;
          overlay.height = video.videoHeight;
          stage.style.aspectRatio = video.videoWidth + " / " + video.videoHeight;
        }
        status.textContent = "Camera is on. Loading the on-device face model " +
          "(first time only — it downloads once, your video is never uploaded)…";
        landmarker = await withTimeout(getFaceLandmarker(), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
        if (myRun !== runId) return;
        starting = false;
        faceSeen = null;
        updateButtons();
        setFaceStatus(false);
        loop(myRun);
      } catch (e) {
        if (myRun !== runId) return;
        var isModelError = stream && e && e.name !== "NotAllowedError" &&
          e.name !== "NotFoundError" && e.name !== "NotReadableError" &&
          e.name !== "OverconstrainedError" && e.name !== "SecurityError";
        cleanupCamera();
        status.textContent = "⚠️ " + (isModelError
          ? "The face-tracking model could not load (" + ((e && e.message) || "unknown error") +
            "). Check your internet connection and press Start camera to retry."
          : mediaError(e, "camera"));
      }
    }
    startBtn = bigBtn(h, "📷 Start camera", startCamera);
    stopBtn = bigBtn(h, "⏹ Stop camera", function () { stopCamera(); }, "ghost");
    snapBtn = bigBtn(h, "📸 Snapshot PNG", async function () {
      if (!stream || !video.videoWidth) throw new Error("Start the camera first, then take a snapshot.");
      var c = h.canvas(video.videoWidth, video.videoHeight);
      var ctx = c.getContext("2d");
      /* Composite exactly what is on screen: mirrored video + filter overlay. */
      ctx.save();
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, c.width, c.height);
      ctx.restore();
      ctx.drawImage(overlay, 0, 0, c.width, c.height);
      var blob = await h.canvasBlob(c);
      h.download(blob, "face-filter.png");
      h.toast("Snapshot downloaded");
    }, "ghost");
    updateButtons();

    root.append(
      h.note("🔒 Private by design: the camera stays on this device. Video is processed " +
        "in your browser only — never uploaded, never recorded. The face model downloads " +
        "once from a pinned CDN; after that, tracking runs locally."),
      filterRow,
      stage,
      actionsWrap(h, startBtn, stopBtn, snapBtn),
      status,
      h.note("Filters are drawn from face landmarks and scale with your distance from the " +
        "camera. Best results: face the light, keep your face centred, and remove anything " +
        "covering your eyes or forehead for the glasses and hat.")
    );
  });

  /* ================= 3. Motion Detector Camera ================= */
  R("motion-detector-camera", function (root, h) {
    var PROC_W = 160, PROC_H = 120;   /* downscaled frame for differencing */
    var status = h.note("Press Start camera and allow access, then wave or walk past — " +
      "the motion meter reacts instantly.");
    var stage = h.el("div");
    stage.style.cssText = "position:relative;width:100%;max-width:760px;margin:12px auto;" +
      "aspect-ratio:4/3;background:#111827;border-radius:16px;overflow:hidden";
    var video = makeVideo(h);
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" +
      "transform:scaleX(-1)";
    video.setAttribute("aria-label", "Mirrored camera preview for motion detection");
    var stageHint = h.el("div", null, "📷 Camera preview will appear here");
    stageHint.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;" +
      "justify-content:center;color:#e5e7eb;font-size:17px;text-align:center;padding:20px";
    stage.append(video, stageHint);

    var pill = h.el("div", null, "⏸ Stopped");
    pill.setAttribute("role", "status");
    pill.style.cssText = "display:inline-block;min-height:52px;line-height:52px;padding:0 22px;" +
      "border-radius:999px;font-size:18px;font-weight:800;background:rgba(128,128,128,.25)" +
      (REDUCED_MOTION ? "" : ";transition:background .15s,color .15s");

    var stats = h.resultBox();
    var historyCanvas = h.canvas(720, 160);
    historyCanvas.style.cssText = "width:100%;max-width:760px;height:auto;display:block;margin:8px auto;" +
      "border:1px solid rgba(128,128,128,.4);border-radius:12px";
    historyCanvas.setAttribute("aria-label", "Motion history graph");

    var autoSnap = h.checkbox(
      "Auto-snapshot on motion (downloads a PNG, at most once every 5 seconds)", false);

    var stream = null, raf = null, runId = 0, starting = false;
    var prevGray = null, motionPct = 0, history = [];
    var lastProcessAt = 0, lastUiAt = 0, wasAbove = false, lastAutoAt = 0;
    var procCanvas = h.canvas(PROC_W, PROC_H);
    var startBtn, stopBtn, snapBtn;

    var sensitivity = sliderField(h, "Sensitivity", 5, 95, 55, "%", function () {
      renderStats();
      drawHistory();
    });
    function pixelThreshold() {
      /* Higher sensitivity = smaller brightness change counts as movement. */
      return Math.round(72 - (+sensitivity.input.value) * 0.62);
    }
    function triggerPct() {
      /* Higher sensitivity = smaller share of the frame must move to trigger. */
      return clamp(4.5 - (+sensitivity.input.value) * 0.035, 0.8, 4.5);
    }
    function isMotion() { return motionPct >= triggerPct(); }

    function updateButtons() {
      startBtn.disabled = starting || !!stream;
      stopBtn.disabled = !stream && !starting;
      snapBtn.disabled = !stream;
    }
    function renderStats() {
      h.show(stats, h.statsRow([
        ["Motion now", h.fmtNum(motionPct, 1) + "% of frame"],
        ["Trigger threshold", h.fmtNum(triggerPct(), 1) + "%"],
        ["Sensitivity", sensitivity.input.value + "%"],
        ["Status", !stream ? "Stopped" : isMotion() ? "🔴 Motion detected" : "🟢 Quiet"]
      ]));
      if (!stream) {
        pill.textContent = "⏸ Stopped";
        pill.style.background = "rgba(128,128,128,.25)";
        pill.style.color = "inherit";
      } else if (isMotion()) {
        pill.textContent = "🔴 Motion detected — " + h.fmtNum(motionPct, 1) + "%";
        pill.style.background = "#dc2626";
        pill.style.color = "#ffffff";
      } else {
        pill.textContent = "🟢 Quiet — " + h.fmtNum(motionPct, 1) + "%";
        pill.style.background = "#16a34a";
        pill.style.color = "#ffffff";
      }
    }
    function drawHistory() {
      var ctx = historyCanvas.getContext("2d");
      var W = historyCanvas.width, H = historyCanvas.height;
      ctx.clearRect(0, 0, W, H);
      var trigger = triggerPct();
      var maxV = Math.max(10, trigger * 2);
      history.forEach(function (v) { if (v > maxV) maxV = v; });
      var padTop = 26, padBottom = 8, plotH = H - padTop - padBottom;
      /* threshold line */
      var ty = padTop + plotH - (trigger / maxV) * plotH;
      ctx.save();
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(0, ty);
      ctx.lineTo(W, ty);
      ctx.stroke();
      ctx.restore();
      /* bars, oldest to newest */
      var slots = 60;
      var barW = W / slots;
      history.forEach(function (v, i) {
        var bh = Math.max(2, (v / maxV) * plotH);
        ctx.fillStyle = v >= trigger ? "#dc2626" : "#22c55e";
        ctx.fillRect(i * barW + 1, padTop + plotH - bh, Math.max(2, barW - 2), bh);
      });
      ctx.fillStyle = "#6b7280";
      ctx.font = "600 17px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Motion history (last ~15 seconds)", 10, 19);
      ctx.textAlign = "right";
      ctx.fillStyle = "#dc2626";
      ctx.fillText("trigger " + h.fmtNum(trigger, 1) + "%", W - 10, Math.max(19, ty - 6));
    }
    async function takeSnapshot(auto) {
      if (!stream || !video.videoWidth) {
        if (!auto) throw new Error("Start the camera first, then take a snapshot.");
        return;
      }
      var c = h.canvas(video.videoWidth, video.videoHeight);
      var ctx = c.getContext("2d");
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);   /* match the mirrored preview */
      ctx.drawImage(video, 0, 0, c.width, c.height);
      var blob = await h.canvasBlob(c);
      var stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      h.download(blob, (auto ? "motion-snapshot-" : "camera-snapshot-") + stamp + ".png");
      if (auto) h.toast("📸 Motion snapshot downloaded");
    }
    function processFrame(now) {
      var ctx = procCanvas.getContext("2d", { willReadFrequently: true });
      ctx.save();
      ctx.translate(PROC_W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, PROC_W, PROC_H);
      ctx.restore();
      var data;
      try {
        data = ctx.getImageData(0, 0, PROC_W, PROC_H).data;
      } catch (e) {
        return;   /* frame not readable yet */
      }
      var gray = new Uint8ClampedArray(PROC_W * PROC_H);
      for (var i = 0, p = 0; i < gray.length; i++, p += 4) {
        gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      }
      if (prevGray) {
        var thr = pixelThreshold();
        var changed = 0;
        for (var j = 0; j < gray.length; j++) {
          if (Math.abs(gray[j] - prevGray[j]) > thr) changed++;
        }
        motionPct = changed / gray.length * 100;
      } else {
        motionPct = 0;
      }
      prevGray = gray;

      var above = isMotion();
      if (above && !wasAbove && autoSnap.input.checked && now - lastAutoAt >= 5000) {
        lastAutoAt = now;
        takeSnapshot(true).catch(function () { /* download blocked: stay quiet */ });
      }
      wasAbove = above;

      if (now - lastUiAt >= 250) {
        lastUiAt = now;
        history.push(motionPct);
        if (history.length > 60) history.shift();
        renderStats();
        drawHistory();
      }
    }
    function loop(myRun) {
      if (myRun !== runId || !stream) return;
      var now = performance.now();
      if (video.readyState >= 2 && now - lastProcessAt >= 90) {
        lastProcessAt = now;
        processFrame(now);
      }
      raf = requestAnimationFrame(function () { loop(myRun); });
    }
    function cleanupCamera() {
      runId++;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      stopStream(stream, video);
      stream = null; starting = false;
      prevGray = null; motionPct = 0; wasAbove = false;
      stageHint.style.display = "flex";
      renderStats();
      drawHistory();
      updateButtons();
    }
    function stopCamera(msg) {
      cleanupCamera();
      status.textContent = msg || "Camera stopped. Nothing was recorded or uploaded — " +
        "motion was measured frame-by-frame in your browser and then discarded.";
    }
    async function startCamera() {
      if (stream || starting) return;
      var myRun = ++runId;
      starting = true;
      updateButtons();
      status.textContent = "Waiting for camera permission…";
      try {
        var s = await getCameraStream();
        if (myRun !== runId) { stopStream(s, null); return; }
        stream = s;
        video.srcObject = s;
        stageHint.style.display = "none";
        await video.play();
        if (myRun !== runId) return;
        if (video.videoWidth && video.videoHeight)
          stage.style.aspectRatio = video.videoWidth + " / " + video.videoHeight;
        starting = false;
        prevGray = null; motionPct = 0; history = []; wasAbove = false;
        lastProcessAt = 0; lastUiAt = 0;
        updateButtons();
        renderStats();
        drawHistory();
        status.textContent = "👁️ Watching for motion. Wave, walk past, or move an object. " +
          "Raise sensitivity for small movements; lower it if light changes or a fan " +
          "keeps triggering it.";
        loop(myRun);
      } catch (e) {
        if (myRun !== runId) return;
        cleanupCamera();
        status.textContent = "⚠️ " + mediaError(e, "camera");
      }
    }
    startBtn = bigBtn(h, "📷 Start camera", startCamera);
    stopBtn = bigBtn(h, "⏹ Stop camera", function () { stopCamera(); }, "ghost");
    snapBtn = bigBtn(h, "📸 Snapshot PNG", function () { return takeSnapshot(false); }, "ghost");
    updateButtons();
    renderStats();
    drawHistory();

    root.append(
      h.note("🔒 Private by design: nothing is recorded or uploaded. Each camera frame is " +
        "compared with the previous one right here in your browser and immediately discarded. " +
        "No model, no server, no account — snapshots only download when you ask (or when " +
        "auto-snapshot is on and motion triggers)."),
      stage,
      actionsWrap(h, startBtn, stopBtn, snapBtn),
      pill,
      sensitivity.wrap,
      autoSnap.wrap,
      stats,
      historyCanvas,
      status,
      h.note("How it works: the video is shrunk to " + PROC_W + "×" + PROC_H + " pixels and " +
        "each frame is compared with the one before; “motion %” is the share of pixels that " +
        "changed a lot. Sudden light changes (a lamp switching, clouds) can look like motion — " +
        "lower the sensitivity if that happens. Keep this tab visible while monitoring; " +
        "browsers pause camera processing in background tabs.")
    );
  });
})();
