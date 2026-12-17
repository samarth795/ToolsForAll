/* ToolsForAll — Batch 5 camera / hand-gesture tools.
   Local only: no token, no API key, no server inference, no uploads.
   The MediaPipe hand model is downloaded once (pinned CDN, only when one
   of these pages is used) and runs entirely on the visitor's device.
   Camera video stays on the device and is never uploaded, recorded or
   stored. Air Canvas also works fully with mouse / touch, no camera. */
(function () {
  "use strict";

  var G = (typeof window !== "undefined") ? window
    : (typeof globalThis !== "undefined" ? globalThis : {});
  var R = (G.TFA && typeof G.TFA.register === "function")
    ? G.TFA.register : function () { /* headless test: logic still exposed */ };

  /* Pinned on-device model assets (loaded on demand, these pages only). */
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
  var HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

  /* =====================================================================
     Pure gesture logic (no DOM, no camera) — exposed as
     window.TFAAirCanvas so it can be unit-tested with simulated hands.

     Landmarks: array of 21 {x, y, z} in MediaPipe order:
       0 wrist · thumb 1-4 (tip 4) · index 5-8 (tip 8) ·
       middle 9-12 (tip 12) · ring 13-16 (tip 16) · pinky 17-20 (tip 20)
     Coordinates may be normalised (0..1) or pixels; every threshold is a
     ratio of hand size, so scale does not matter.

     fingerStates(landmarks)
       -> [thumb, index, middle, ring, pinky] booleans, with named
          properties (.thumb … .pinky) and .count (0-5) attached, so both
          states[1] and states.index work.
       A finger is "extended" when its tip is clearly farther from the
       wrist than its PIP joint (rotation-proof, unlike a y comparison).
       The thumb is "extended" when its tip is clearly farther from the
       pinky knuckle (17) than its IP joint (3) — a thumb folded across
       the palm points *toward* the pinky, an out/up thumb points away.

     classifyGesture(landmarks)
       -> "pinch" | "open-palm" | "fist" | "peace" | "thumbs-up" |
          "pointing" | "unknown"
       Pinch is checked first: thumb tip (4) within PINCH_RATIO × hand
       size (wrist→middle knuckle) of index tip (8). One exception: a
       plain fist (all four fingers curled, thumb folded) whose thumb
       merely rests near the curled index tip is not a pinch — but tips
       actually touching (ratio < 0.18) always count, so a precision
       pinch with the other fingers curled still registers. Then, by which
       fingers are extended: 4 fingers = open-palm; index+middle =
       peace; index only = pointing; thumb only = thumbs-up; none =
       fist; anything else (or invalid input) = unknown.

     createDrawState([options]) -> fresh draw state:
       { colorIndex, color, brushWidth, mode, drawing, erasing, paused,
         points, strokes, erasePoints, erasedCount, lastGesture,
         lastPoint, currentStroke, lastAction, colorChanged }

     applyGesture(state, gesture, [point]) -> state (mutated in place)
       point = {x, y, width?, radius?} in any consistent coordinate space.
       - "pinch":     draws — appends point to state.points and to the
                      current stroke (a new stroke starts when pinch is
                      entered from another gesture). mode "drawing".
       - "open-palm": erases — mode "erasing"; with a point, drawn points
                      within point.radius (default 0.09 in normalised
                      coords, 70 in pixel coords) are removed from
                      state.points / strokes and counted in erasedCount.
       - "fist":      pauses — mode "paused", adds no points, ends stroke.
       - "peace":     cycles colorIndex by one, once per entry: holding
                      peace (repeated calls) does not cycle again; the
                      gesture must change away and back to cycle again.
                      state.colorChanged is true only on the cycling call.
       - "thumbs-up" / "pointing" / "unknown" / anything else: idle,
                      adds no points, ends the current stroke.
     ===================================================================== */

  var COLORS = ["#22d3ee", "#f472b6", "#facc15", "#4ade80",
    "#a78bfa", "#fb923c", "#f87171", "#ffffff"];
  var COLOR_NAMES = ["Cyan", "Pink", "Yellow", "Green",
    "Violet", "Orange", "Red", "White"];
  /* Brush colour packs (Air Canvas). Neon is the original palette, so the
     default behaviour — including peace-sign cycling — is unchanged. */
  var COLOR_PACKS = {
    neon: { label: "✨ Neon", colors: COLORS, names: COLOR_NAMES },
    pastel: {
      label: "🌸 Pastel",
      colors: ["#f9a8d4", "#fdba74", "#fde68a", "#6ee7b7",
        "#7dd3fc", "#c4b5fd", "#fca5a5", "#fef3c7"],
      names: ["Pastel Pink", "Peach", "Butter", "Mint",
        "Sky", "Lavender", "Rose", "Cream"]
    },
    india: {
      label: "🇮🇳 India",
      colors: ["#ff9933", "#ffb703", "#e11d63", "#14b8a6",
        "#16a34a", "#2563eb", "#d946ef", "#ffffff"],
      names: ["Saffron", "Marigold", "Rose", "Peacock",
        "India Green", "Ashoka Blue", "Magenta", "White"]
    },
    mono: {
      label: "⬛ Mono",
      colors: ["#ffffff", "#e5e7eb", "#d1d5db", "#9ca3af",
        "#6b7280", "#4b5563", "#374151", "#000000"],
      names: ["White", "Mist", "Silver", "Grey",
        "Slate", "Charcoal", "Graphite", "Black"]
    }
  };
  var activePack = "neon";
  function packColors() { return COLOR_PACKS[activePack].colors; }
  function packNames() { return COLOR_PACKS[activePack].names; }
  function setColorPack(name) {
    if (COLOR_PACKS[name]) activePack = name;
    return activePack;
  }
  var PINCH_RATIO = 0.38; /* thumb-tip↔index-tip distance / hand size */

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function validLandmarks(lm) {
    if (!lm || lm.length < 21) return false;
    for (var i = 0; i < 21; i++) {
      if (!lm[i] || !isNum(lm[i].x) || !isNum(lm[i].y)) return false;
    }
    return true;
  }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  /* Hand size = wrist (0) to middle knuckle (9): a stable scale reference. */
  function handSize(lm) {
    if (!validLandmarks(lm)) return 0;
    return dist(lm[0], lm[9]) || dist(lm[0], lm[5]) || 0;
  }
  function pinchRatio(lm) {
    var size = handSize(lm);
    if (!size) return Infinity;
    return dist(lm[4], lm[8]) / size;
  }

  function fingerStates(lm) {
    var states = [false, false, false, false, false];
    if (validLandmarks(lm)) {
      /* Thumb: tip (4) vs IP joint (3), measured from pinky knuckle (17). */
      states[0] = dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.05;
      /* Fingers: tip vs PIP joint, measured from the wrist (0).
         index 8/6 · middle 12/10 · ring 16/14 · pinky 20/18 */
      var tips = [8, 12, 16, 20], pips = [6, 10, 14, 18];
      for (var i = 0; i < 4; i++) {
        states[i + 1] = dist(lm[tips[i]], lm[0]) > dist(lm[pips[i]], lm[0]) * 1.07;
      }
    }
    states.thumb = states[0];
    states.index = states[1];
    states.middle = states[2];
    states.ring = states[3];
    states.pinky = states[4];
    states.count = states.filter(Boolean).length;
    return states;
  }

  function classifyGesture(lm) {
    if (!validLandmarks(lm) || !handSize(lm)) return "unknown";
    var s = fingerStates(lm);
    var thumb = s[0], index = s[1], middle = s[2], ring = s[3], pinky = s[4];
    var fingersUp = (index ? 1 : 0) + (middle ? 1 : 0) + (ring ? 1 : 0) + (pinky ? 1 : 0);

    /* Pinch first — but a plain fist (nothing extended) whose folded thumb
       merely rests near the curled index tip is not a pinch. Tips actually
       touching (very small ratio) always count: precision pinch. */
    var ratio = pinchRatio(lm);
    if (ratio < PINCH_RATIO && (ratio < 0.18 || fingersUp > 0 || thumb)) return "pinch";
    if (fingersUp === 4) return "open-palm";
    if (index && middle && !ring && !pinky) return "peace";
    if (index && !middle && !ring && !pinky) return "pointing";
    if (thumb && fingersUp === 0) return "thumbs-up";
    if (!thumb && fingersUp === 0) return "fist";
    return "unknown";
  }

  function createDrawState(options) {
    var opts = options || {};
    var colorIndex = ((opts.colorIndex || 0) % packColors().length + packColors().length) % packColors().length;
    return {
      colorIndex: colorIndex,
      color: packColors()[colorIndex],
      brushWidth: isNum(opts.brushWidth) ? opts.brushWidth : 8,
      mode: "idle",            /* idle | drawing | erasing | paused */
      drawing: false,
      erasing: false,
      paused: false,
      points: [],              /* every drawn point, flat */
      strokes: [],             /* [{colorIndex, color, points:[…]}] */
      erasePoints: [],
      erasedCount: 0,
      lastGesture: null,
      lastPoint: null,
      currentStroke: null,
      lastAction: null,        /* draw | erase | pause | colour | idle */
      colorChanged: false
    };
  }

  function normaliseGesture(gesture) {
    var g = String(gesture || "unknown").toLowerCase().replace(/[_\s]+/g, "-");
    if (g === "open" || g === "palm" || g === "hands-up" || g === "hand-up") g = "open-palm";
    if (g === "thumbsup" || g === "thumb-up") g = "thumbs-up";
    return g;
  }
  function validPoint(p) { return !!p && isNum(p.x) && isNum(p.y); }

  function applyGesture(state, gesture, point) {
    if (!state || typeof state !== "object") state = createDrawState();
    if (!Array.isArray(state.points)) state.points = [];
    if (!Array.isArray(state.strokes)) state.strokes = [];
    if (!Array.isArray(state.erasePoints)) state.erasePoints = [];
    if (!isNum(state.colorIndex)) state.colorIndex = 0;
    state.colorIndex = ((state.colorIndex % packColors().length) + packColors().length) % packColors().length;
    state.color = packColors()[state.colorIndex];
    state.colorChanged = false;

    var g = normaliseGesture(gesture);
    var entered = state.lastGesture !== g; /* first frame of this gesture */

    if (g === "pinch") {
      state.mode = "drawing"; state.drawing = true;
      state.erasing = false; state.paused = false;
      state.lastAction = "draw";
      if (validPoint(point)) {
        if (entered || !state.currentStroke) {
          state.currentStroke = {
            colorIndex: state.colorIndex, color: state.color, points: []
          };
          state.strokes.push(state.currentStroke);
        }
        var p = {
          x: point.x, y: point.y,
          width: isNum(point.width) ? point.width : (state.brushWidth || 8),
          colorIndex: state.colorIndex, color: state.color
        };
        state.currentStroke.points.push(p);
        state.points.push(p);
        state.lastPoint = p;
      }
    } else if (g === "open-palm") {
      state.mode = "erasing"; state.erasing = true;
      state.drawing = false; state.paused = false;
      state.currentStroke = null;
      state.lastAction = "erase";
      if (validPoint(point)) {
        var radius = isNum(point.radius) ? point.radius
          : (isNum(point.eraseRadius) ? point.eraseRadius
            : (Math.abs(point.x) <= 1.5 && Math.abs(point.y) <= 1.5 ? 0.09 : 70));
        state.erasePoints.push({ x: point.x, y: point.y, radius: radius });
        var before = state.points.length;
        state.points = state.points.filter(function (pt) { return dist(pt, point) > radius; });
        state.strokes.forEach(function (stroke) {
          stroke.points = stroke.points.filter(function (pt) { return dist(pt, point) > radius; });
        });
        state.strokes = state.strokes.filter(function (stroke) { return stroke.points.length; });
        state.erasedCount = (state.erasedCount || 0) + (before - state.points.length);
        state.lastPoint = { x: point.x, y: point.y };
      }
    } else if (g === "fist") {
      state.mode = "paused"; state.paused = true;
      state.drawing = false; state.erasing = false;
      state.currentStroke = null; state.lastPoint = null;
      state.lastAction = "pause";
    } else if (g === "peace") {
      state.mode = "idle";
      state.drawing = false; state.erasing = false; state.paused = false;
      state.currentStroke = null; state.lastPoint = null;
      state.lastAction = "colour";
      if (entered) { /* holding peace must not cycle repeatedly */
        state.colorIndex = (state.colorIndex + 1) % packColors().length;
        state.color = packColors()[state.colorIndex];
        state.colorChanged = true;
      }
    } else { /* thumbs-up, pointing, unknown, anything else: idle */
      state.mode = "idle";
      state.drawing = false; state.erasing = false; state.paused = false;
      state.currentStroke = null; state.lastPoint = null;
      state.lastAction = "idle";
    }
    state.lastGesture = g;
    state.gesture = g;
    return state;
  }

  G.TFAAirCanvas = {
    classifyGesture: classifyGesture,
    fingerStates: fingerStates,
    createDrawState: createDrawState,
    applyGesture: applyGesture,
    handSize: handSize,
    pinchRatio: pinchRatio,
    COLORS: COLORS.slice(),
    COLOR_NAMES: COLOR_NAMES.slice(),
    COLOR_PACKS: COLOR_PACKS,
    setColorPack: setColorPack,
    getColorPack: function () { return activePack; },
    PINCH_RATIO: PINCH_RATIO
  };

  /* ================= shared camera + MediaPipe plumbing ================= */
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function reducedMotion() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
    catch (e) { return false; }
  }
  function mediaError(e) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError"))
      return "Camera permission was denied. Click the camera icon in your browser's address bar, allow access for this site, then press Start again.";
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError"))
      return "No camera was found on this device. Plug one in (or check it is not disabled) and press Start again.";
    if (e && e.name === "NotReadableError")
      return "Your camera is busy — another app or tab may be using it. Close that and press Start again.";
    return "Could not start the camera" + (e && e.message ? ": " + e.message : ".");
  }
  function cameraUnavailableReason() {
    if (typeof window !== "undefined" && window.isSecureContext === false)
      return "Camera access needs a secure page (HTTPS or localhost). This page is not in a secure context, so the browser will not share the camera here.";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      return "This browser does not support camera access. Try Chrome, Edge, Firefox or Safari over HTTPS.";
    return null;
  }
  function withTimeout(promise, ms, msg) {
    return Promise.race([
      promise,
      new Promise(function (resolve, reject) {
        setTimeout(function () { reject(new Error(msg)); }, ms);
      })
    ]);
  }

  /* One shared HandLandmarker for both tools. GPU delegate first (faster),
     CPU fallback (most compatible) — same pattern as batch4-image.js.
     Cache is cleared on failure so pressing Start again retries cleanly. */
  var landmarkerPromise = null;
  var landmarkerDelegate = null;
  var forceCpu = false;
  function loadHandLandmarker() {
    if (!landmarkerPromise) {
      landmarkerPromise = (async function () {
        var mod = await import(MP_BUNDLE);
        var vision = await mod.FilesetResolver.forVisionTasks(MP_WASM);
        function make(delegate) {
          return mod.HandLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: HAND_MODEL, delegate: delegate },
            runningMode: "VIDEO",
            numHands: 1,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5
          });
        }
        if (!forceCpu) {
          try {
            var gpu = await make("GPU");
            landmarkerDelegate = "GPU";
            return gpu;
          } catch (e) { forceCpu = true; /* fall through to CPU */ }
        }
        var cpu = await make("CPU");
        landmarkerDelegate = "CPU";
        return cpu;
      })().catch(function (e) { landmarkerPromise = null; throw e; });
    }
    return landmarkerPromise;
  }
  var MODEL_TIMEOUT = 90000;
  var MODEL_TIMEOUT_MSG = "The on-device hand model is taking too long to download. " +
    "Check your internet connection and press Start to retry — your camera video has not been uploaded anywhere.";

  /* Hand skeleton connections (MediaPipe 21-point topology). */
  var CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],           /* thumb */
    [0, 5], [5, 6], [6, 7], [7, 8],           /* index */
    [5, 9], [9, 10], [10, 11], [11, 12],      /* middle */
    [9, 13], [13, 14], [14, 15], [15, 16],    /* ring */
    [13, 17], [17, 18], [18, 19], [19, 20],   /* pinky */
    [0, 17]
  ];
  /* Draw the skeleton mirrored (selfie view) onto an overlay canvas. */
  function drawSkeleton(ctx, lm, w, hgt, colour) {
    if (!lm) return;
    var lw = clamp(w / 320, 2, 5);
    ctx.save();
    ctx.strokeStyle = colour || "rgba(34,211,238,0.9)";
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    CONNECTIONS.forEach(function (pair) {
      var a = lm[pair[0]], b = lm[pair[1]];
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo((1 - a.x) * w, a.y * hgt);
      ctx.lineTo((1 - b.x) * w, b.y * hgt);
      ctx.stroke();
    });
    ctx.fillStyle = "#ffffff";
    lm.forEach(function (p, i) {
      ctx.beginPath();
      ctx.arc((1 - p.x) * w, p.y * hgt, (i === 4 || i === 8) ? lw * 1.9 : lw * 1.25, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  /* A responsive stage: mirrored video with canvases stacked on top.
     The stage aspect ratio follows the camera once it starts, so the
     landmark coordinates line up with the picture (no cover-crop drift). */
  function makeStage(h, withDrawing) {
    var wrap = h.el("div");
    wrap.style.cssText = "position:relative;width:100%;max-width:900px;margin:0 auto;" +
      "aspect-ratio:4/3;background:radial-gradient(120% 120% at 50% 0%,#1e293b 0%,#0b1020 70%);" +
      "border-radius:14px;overflow:hidden;border:1px solid rgba(128,128,128,.4)";
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.setAttribute("aria-label", "Camera preview (mirrored). Video stays on this device.");
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" +
      "transform:scaleX(-1);opacity:.55;display:none";
    wrap.appendChild(video);
    var drawing = null;
    if (withDrawing) {
      drawing = h.canvas(1280, 960);
      drawing.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
      wrap.appendChild(drawing);
    }
    var overlay = h.canvas(1280, 960);
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
    wrap.appendChild(overlay);
    return { wrap: wrap, video: video, drawing: drawing, overlay: overlay };
  }
  /* Resize stage + canvases to the camera's aspect, preserving any artwork. */
  function fitStageToVideo(h, stage) {
    var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
    if (!vw || !vh) return;
    var W = 1280, H = Math.max(240, Math.round(W * vh / vw));
    stage.wrap.style.aspectRatio = vw + " / " + vh;
    if (stage.drawing && (stage.drawing.width !== W || stage.drawing.height !== H)) {
      var keep = h.canvas(stage.drawing.width, stage.drawing.height);
      keep.getContext("2d").drawImage(stage.drawing, 0, 0);
      stage.drawing.width = W; stage.drawing.height = H;
      stage.drawing.getContext("2d").drawImage(keep, 0, 0, W, H);
    }
    stage.overlay.width = W; stage.overlay.height = H;
  }

  /* Camera session: getUserMedia -> model -> RAF detect loop.
     onFrame(landmarksOrNull) per video frame; onStatus(text) for progress.
     start() rejects with err.tfaKind = "camera" | "model" so the page can
     word the failure correctly. stop() stops every track + cancels RAF.
     If the tool is navigated away from, the loop notices the stage is
     disconnected and stops the camera by itself. */
  function cameraSession(stage, hooks) {
    var stream = null, raf = null, running = false, starting = false;
    var token = 0, lastVideoTime = -1, triedCpuRecovery = false;

    function stopTracks() {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
      stage.video.srcObject = null;
      stage.video.style.display = "none";
    }
    function stop() {
      token++;
      running = false; starting = false;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      stopTracks();
    }
    async function loop(myToken, landmarker) {
      if (!running || myToken !== token) return;
      if (!stage.wrap.isConnected) { stop(); if (hooks.onGone) hooks.onGone(); return; }
      try {
        if (stage.video.readyState >= 2 && stage.video.currentTime !== lastVideoTime) {
          lastVideoTime = stage.video.currentTime;
          var result = landmarker.detectForVideo(stage.video, performance.now());
          var lm = (result && result.landmarks && result.landmarks[0]) || null;
          hooks.onFrame(lm);
        }
      } catch (e) {
        /* GPU delegate can fail at inference time on some devices:
           rebuild on CPU once and keep going. */
        if (landmarkerDelegate === "GPU" && !triedCpuRecovery) {
          triedCpuRecovery = true;
          forceCpu = true;
          landmarkerPromise = null;
          hooks.onStatus("Graphics acceleration failed — switching the hand model to CPU mode…");
          try {
            var cpu = await withTimeout(loadHandLandmarker(), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
            if (running && myToken === token) raf = requestAnimationFrame(function () { loop(myToken, cpu); });
            return;
          } catch (e2) { /* fall through to error below */ }
        }
        stop();
        hooks.onError(e, "model");
        return;
      }
      if (running && myToken === token)
        raf = requestAnimationFrame(function () { loop(myToken, landmarker); });
    }
    async function start() {
      var unavailable = cameraUnavailableReason();
      if (unavailable) {
        var err = new Error(unavailable);
        err.tfaKind = "camera";
        throw err;
      }
      var myToken = ++token;
      starting = true;
      try {
        hooks.onStatus("Waiting for camera permission…");
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" },
            audio: false
          });
        } catch (e) { e.tfaKind = "camera"; throw e; }
        if (myToken !== token) { stopTracks(); return false; } /* stopped while waiting */
        stage.video.srcObject = stream;
        stage.video.style.display = "block";
        try { await stage.video.play(); } catch (e) { /* autoplay attr covers it */ }
        if (stage.video.videoWidth) hooks.onStream();
        else stage.video.onloadedmetadata = function () { if (myToken === token) hooks.onStream(); };
        var track = stream.getVideoTracks()[0];
        if (track) track.onended = function () {
          if (running && myToken === token) {
            stop();
            hooks.onError(new Error("The camera was disconnected or turned off."), "camera");
          }
        };
        hooks.onStatus("Camera on. Loading the on-device hand model (first time only — " +
          "it downloads once, then runs in your browser)…");
        var landmarker;
        try {
          landmarker = await withTimeout(loadHandLandmarker(), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
        } catch (e) { e.tfaKind = "model"; throw e; }
        if (myToken !== token) { stopTracks(); return false; }
        running = true; starting = false; lastVideoTime = -1;
        raf = requestAnimationFrame(function () { loop(myToken, landmarker); });
        return true;
      } catch (e) {
        starting = false;
        if (myToken === token) stopTracks();
        throw e;
      }
    }
    return {
      start: start,
      stop: stop,
      isRunning: function () { return running; },
      isStarting: function () { return starting; }
    };
  }

  function bigBtn(h, label, fn, cls) {
    var b = h.btn(label, fn, cls);
    b.style.minHeight = "48px";
    b.style.padding = "10px 18px";
    b.style.fontSize = "16px";
    return b;
  }
  function legendList(h, items) {
    var ul = h.el("ul");
    ul.style.cssText = "margin:8px 0;padding-left:22px;line-height:1.9;font-size:16px";
    items.forEach(function (text) {
      var li = h.el("li");
      li.textContent = text;
      ul.appendChild(li);
    });
    return ul;
  }
  var PRIVACY_NOTE = "Privacy: your camera video stays on this device. Hand tracking runs " +
    "in your browser (MediaPipe) — the model downloads once, but video is never uploaded, " +
    "recorded or stored. Press Stop and the camera light should turn off.";

  /* ================= 1. Air Canvas ================= */
  R("air-canvas", function (root, h) {
    var state = createDrawState({ brushWidth: 8 });
    var stage = makeStage(h, true);
    var dctx = stage.drawing.getContext("2d");
    var octx = stage.overlay.getContext("2d");
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var modeLabel = h.el("div");
    modeLabel.style.cssText = "text-align:center;font-size:20px;font-weight:700;margin:10px 0 2px";
    modeLabel.setAttribute("aria-live", "polite");

    var history = [];               /* PNG snapshots for undo (capped) */
    var eraseToggle = false;        /* touch/mouse eraser */
    var pointerDown = false, pointerPrev = null;
    var committed = "unknown";      /* stabilised hand gesture */
    var candidate = "unknown", candidateFrames = 0;
    var handPrev = null, handSmooth = null, lastPeaceAt = 0;
    var skeleton = h.checkbox("Show hand skeleton overlay", true);
    var symmetryMode = "off";       /* off | mirror (2-way) | kaleidoscope (4-way) */
    setColorPack("neon");           /* every visit starts on the Neon pack */

    function setMode(text) { if (modeLabel.textContent !== text) modeLabel.textContent = text; }
    function idleModeText() {
      return session.isRunning()
        ? "✋ Show your hand — pinch to paint"
        : "🎨 Draw with touch or mouse, or start the camera to paint in the air";
    }

    /* ---- palette + brush ---- */
    var paletteWrap = h.el("div");
    paletteWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center";
    paletteWrap.setAttribute("role", "group");
    paletteWrap.setAttribute("aria-label", "Brush colour");
    var paletteBtns = COLORS.map(function (hex, i) {
      var b = h.el("button");
      b.type = "button";
      b.setAttribute("aria-label", "Colour " + COLOR_NAMES[i]);
      b.title = COLOR_NAMES[i];
      b.style.cssText = "width:48px;height:48px;border-radius:50%;cursor:pointer;padding:0;" +
        "background:" + hex + ";border:3px solid rgba(128,128,128,.5)";
      b.addEventListener("click", function () {
        state.colorIndex = i;
        state.color = packColors()[i];
        eraseToggle = false;
        syncPalette();
        h.toast("Colour: " + packNames()[i]);
      });
      paletteWrap.appendChild(b);
      return b;
    });
    function syncPalette() {
      paletteBtns.forEach(function (b, i) {
        var active = i === state.colorIndex && !eraseToggle;
        b.setAttribute("aria-pressed", active ? "true" : "false");
        b.style.borderColor = active ? "#2563eb" : "rgba(128,128,128,.5)";
        b.style.boxShadow = active ? "0 0 0 3px rgba(37,99,235,.45)" : "none";
      });
      eraseBtn.setAttribute("aria-pressed", eraseToggle ? "true" : "false");
      eraseBtn.textContent = eraseToggle ? "🧽 Erasing (tap to draw)" : "🧽 Eraser";
    }
    var brush = h.range(2, 28, 8, 1);
    brush.setAttribute("aria-label", "Brush size");
    brush.style.minHeight = "48px";
    var brushVal = h.el("span", "hint", "8");
    brush.style.flex = "1"; brush.style.minWidth = "0"; brushVal.style.flex = "none";
    brush.addEventListener("input", function () {
      state.brushWidth = +brush.value;
      brushVal.textContent = brush.value;
    });

    /* ---- colour pack, symmetry, watermark controls ---- */
    function refreshPalette() {
      paletteBtns.forEach(function (b, i) {
        b.style.background = packColors()[i];
        b.setAttribute("aria-label", "Colour " + packNames()[i]);
        b.title = packNames()[i];
      });
      state.color = packColors()[state.colorIndex];
      syncPalette();
    }
    var packSelect = h.select(Object.keys(COLOR_PACKS).map(function (key) {
      return [key, COLOR_PACKS[key].label];
    }), "neon");
    packSelect.setAttribute("aria-label", "Brush colour pack");
    packSelect.style.minHeight = "48px";
    packSelect.addEventListener("change", function () {
      setColorPack(packSelect.value);
      eraseToggle = false;
      refreshPalette();
      h.toast(COLOR_PACKS[activePack].label + " pack — now painting in " +
        packNames()[state.colorIndex]);
    });
    var symmetrySelect = h.select([
      ["off", "Off"],
      ["mirror", "🪞 Mirror — 2-way"],
      ["kaleidoscope", "❄️ Kaleidoscope — 4-way"]
    ], "off");
    symmetrySelect.setAttribute("aria-label", "Symmetry mode");
    symmetrySelect.style.minHeight = "48px";
    symmetrySelect.addEventListener("change", function () {
      symmetryMode = symmetrySelect.value;
      h.toast(symmetryMode === "off" ? "Symmetry off"
        : symmetryMode === "mirror"
          ? "Mirror on — your drawing is reflected left ↔ right"
          : "Kaleidoscope on — your drawing is reflected 4 ways");
    });
    var watermark = h.checkbox(
      "Add “Made with ToolsForAll” strip to saved PNG", true);

    /* ---- drawing primitives ---- */
    function pushHistory() {
      try {
        history.push(stage.drawing.toDataURL("image/png"));
        if (history.length > 12) history.shift();
      } catch (e) { /* canvas tainted/blocked: undo just unavailable */ }
    }
    function drawSegmentRaw(from, to, width, colour, erase) {
      dctx.save();
      dctx.lineCap = "round";
      dctx.lineJoin = "round";
      dctx.lineWidth = Math.max(1, width);
      if (erase) {
        dctx.globalCompositeOperation = "destination-out";
        dctx.strokeStyle = "rgba(0,0,0,1)";
        dctx.shadowBlur = 0;
      } else {
        dctx.globalCompositeOperation = "source-over";
        dctx.strokeStyle = colour;
        dctx.shadowColor = colour;
        dctx.shadowBlur = reducedMotion() ? width * 0.9 : width * 1.8;
      }
      dctx.beginPath();
      dctx.moveTo(from.x, from.y);
      dctx.lineTo(to.x, to.y);
      dctx.stroke();
      /* Glowing ribbon head so single taps / slow moves still shine. */
      if (!erase) {
        dctx.fillStyle = colour;
        dctx.beginPath();
        dctx.arc(to.x, to.y, Math.max(1, width / 2), 0, Math.PI * 2);
        dctx.fill();
      }
      dctx.restore();
    }
    /* Symmetry: every segment (hand pinch, open-palm erase, mouse/touch
       draw + erase) is replayed mirrored. Mirror = left↔right (2-way);
       kaleidoscope adds top↔bottom (4-way). */
    function symmetryTransforms() {
      var W = stage.drawing.width, H = stage.drawing.height;
      var list = [function (p) { return { x: p.x, y: p.y }; }];
      if (symmetryMode === "mirror" || symmetryMode === "kaleidoscope")
        list.push(function (p) { return { x: W - p.x, y: p.y }; });
      if (symmetryMode === "kaleidoscope") {
        list.push(function (p) { return { x: p.x, y: H - p.y }; });
        list.push(function (p) { return { x: W - p.x, y: H - p.y }; });
      }
      return list;
    }
    function drawSegment(from, to, width, colour, erase) {
      symmetryTransforms().forEach(function (t) {
        drawSegmentRaw(t(from), t(to), width, colour, erase);
      });
    }
    function clearOverlay() {
      octx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
    }
    function drawCursor(point, gesture) {
      var r = gesture === "open-palm" ? state.brushWidth * 2.2
        : Math.max(10, state.brushWidth * 1.1);
      octx.save();
      octx.strokeStyle = gesture === "fist" ? "rgba(248,113,113,.95)"
        : gesture === "open-palm" ? "rgba(255,255,255,.9)" : state.color;
      octx.lineWidth = 3;
      octx.fillStyle = octx.strokeStyle;
      symmetryTransforms().forEach(function (t) { /* mirrored cursors too */
        var p = t(point);
        octx.beginPath();
        octx.arc(p.x, p.y, r, 0, Math.PI * 2);
        octx.stroke();
        octx.beginPath();
        octx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        octx.fill();
      });
      octx.restore();
    }

    /* ---- hand frames ---- */
    function commitGesture(raw, lm) {
      /* Sticky pinch: once painting, a slightly-open pinch keeps painting
         until it clearly opens — stops the ribbon stuttering. */
      if (committed === "pinch" && raw !== "pinch" && lm &&
          pinchRatio(lm) < PINCH_RATIO + 0.14 &&
          raw !== "fist" && raw !== "open-palm") raw = "pinch";
      if (raw === candidate) candidateFrames++;
      else { candidate = raw; candidateFrames = 1; }
      var needed = raw === "pinch" ? 2 : 3;
      if (candidateFrames >= needed && committed !== candidate) {
        var previous = committed;
        committed = candidate;
        if ((committed === "pinch" || committed === "open-palm") &&
            previous !== committed) pushHistory();
        if (committed !== "pinch" && committed !== "open-palm") {
          handPrev = null;
          applyGesture(state, committed);
          if (committed === "peace") {
            var now = Date.now();
            if (now - lastPeaceAt < 800) {
              /* Flicker back into peace: undo the extra colour cycle. */
              state.colorIndex = (state.colorIndex + packColors().length - 1) % packColors().length;
              state.color = packColors()[state.colorIndex];
            } else lastPeaceAt = now;
            syncPalette();
            setMode("✌️ Peace — colour changed to " + packNames()[state.colorIndex]);
          } else if (committed === "fist") setMode("✊ Fist — paused");
          else if (committed === "unknown") setMode(idleModeText());
          else setMode("✋ " + committed.replace("-", " ") + " — pinch to paint");
        }
      }
      return committed;
    }
    function onHandFrame(lm) {
      clearOverlay();
      if (!lm) {
        commitGesture("unknown", null);
        handPrev = null; handSmooth = null;
        if (committed === "unknown") setMode(idleModeText());
        return;
      }
      if (skeleton.input.checked)
        drawSkeleton(octx, lm, stage.overlay.width, stage.overlay.height);
      var gesture = commitGesture(classifyGesture(lm), lm);
      var W = stage.drawing.width, H = stage.drawing.height;

      if (gesture === "pinch") {
        /* Paint from the midpoint of thumb tip (4) and index tip (8),
           mirrored for selfie view. Width/glow grow with a tighter pinch
           and with hand size (a depth proxy: closer hand = bigger). */
        var rawPoint = {
          x: (1 - (lm[4].x + lm[8].x) / 2) * W,
          y: ((lm[4].y + lm[8].y) / 2) * H
        };
        handSmooth = handSmooth
          ? { x: handSmooth.x + (rawPoint.x - handSmooth.x) * 0.45,
              y: handSmooth.y + (rawPoint.y - handSmooth.y) * 0.45 }
          : rawPoint;
        var depthScale = clamp(handSize(lm) / 0.2, 0.6, 1.8);
        var pinchScale = clamp(1.6 - pinchRatio(lm) * 1.8, 0.7, 1.6);
        var width = clamp(state.brushWidth * depthScale * pinchScale, 2, 64);
        var point = { x: handSmooth.x, y: handSmooth.y, width: width };
        if (!handPrev || dist(handPrev, point) >= 2) {
          applyGesture(state, "pinch", point);
          drawSegment(handPrev || point, point,
            handPrev ? (handPrev.width + width) / 2 : width, state.color, false);
          handPrev = point;
        }
        drawCursor(point, gesture);
        setMode("🤏 Pinching — painting in " + packNames()[state.colorIndex]);
      } else if (gesture === "open-palm") {
        var palm = { x: (1 - lm[9].x) * W, y: lm[9].y * H };
        var eraseWidth = clamp(state.brushWidth * 4.5, 24, 120);
        applyGesture(state, "open-palm",
          { x: palm.x, y: palm.y, radius: eraseWidth / 2 });
        drawSegment(handPrev || palm, palm, eraseWidth, null, true);
        handPrev = { x: palm.x, y: palm.y, width: eraseWidth };
        handSmooth = null;
        drawCursor(palm, gesture);
        setMode("🖐️ Open palm — erasing");
      } else {
        handPrev = null; handSmooth = null;
        var focus = { x: (1 - lm[8].x) * W, y: lm[8].y * H };
        drawCursor(focus, gesture);
      }
    }

    /* ---- touch / mouse fallback (always works, camera or not) ---- */
    function pointerPos(e) {
      var b = stage.overlay.getBoundingClientRect();
      return {
        x: clamp((e.clientX - b.left) / b.width * stage.drawing.width, 0, stage.drawing.width),
        y: clamp((e.clientY - b.top) / b.height * stage.drawing.height, 0, stage.drawing.height)
      };
    }
    stage.overlay.style.cursor = "crosshair";
    stage.overlay.setAttribute("aria-label",
      "Drawing canvas. Draw with mouse or touch, or use the colour, eraser, undo, clear and save buttons.");
    stage.overlay.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { stage.overlay.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      pushHistory();
      pointerDown = true;
      var p = pointerPos(e);
      var width = eraseToggle ? clamp(state.brushWidth * 4.5, 24, 120)
        : state.brushWidth * (e.pressure > 0 ? 0.6 + e.pressure : 1);
      pointerPrev = { x: p.x, y: p.y, width: width };
      if (eraseToggle) applyGesture(state, "open-palm", { x: p.x, y: p.y, radius: width / 2 });
      else applyGesture(state, "pinch", { x: p.x, y: p.y, width: width });
      drawSegment(p, p, width, state.color, eraseToggle);
    });
    stage.overlay.addEventListener("pointermove", function (e) {
      if (!pointerDown) return;
      e.preventDefault();
      var p = pointerPos(e);
      var width = eraseToggle ? clamp(state.brushWidth * 4.5, 24, 120)
        : state.brushWidth * (e.pressure > 0 ? 0.6 + e.pressure : 1);
      var point = { x: p.x, y: p.y, width: width };
      if (dist(pointerPrev, point) < 1.5) return;
      if (eraseToggle) applyGesture(state, "open-palm", { x: p.x, y: p.y, radius: width / 2 });
      else applyGesture(state, "pinch", point);
      drawSegment(pointerPrev, point, (pointerPrev.width + width) / 2, state.color, eraseToggle);
      pointerPrev = point;
    });
    function endPointer() {
      if (!pointerDown) return;
      pointerDown = false; pointerPrev = null;
      if (!session.isRunning()) applyGesture(state, "unknown");
    }
    stage.overlay.addEventListener("pointerup", endPointer);
    stage.overlay.addEventListener("pointercancel", endPointer);

    /* ---- camera session + buttons ---- */
    var startBtn, stopBtn, eraseBtn;
    var session = cameraSession(stage, {
      onFrame: onHandFrame,
      onStream: function () { fitStageToVideo(h, stage); },
      onStatus: function (text) { status.textContent = text; },
      onError: function (e, kind) {
        startBtn.disabled = false; stopBtn.disabled = true;
        clearOverlay();
        committed = "unknown"; candidate = "unknown"; candidateFrames = 0;
        handPrev = null; handSmooth = null;
        setMode(idleModeText());
        status.textContent = "⚠️ " + (kind === "model"
          ? "Hand tracking stopped (" + ((e && e.message) || "model error") +
            "). Touch/mouse drawing still works — press Start camera to retry."
          : mediaError(e) + " Touch/mouse drawing still works.");
      },
      onGone: function () { /* navigated away: camera already stopped */ }
    });

    startBtn = bigBtn(h, "📷 Start camera", async function () {
      startBtn.disabled = true;
      try {
        var ok = await session.start();
        if (!ok) { startBtn.disabled = false; return; }
        stopBtn.disabled = false;
        status.textContent = "📷 Camera on — pinch thumb and index finger together to paint. " +
          "Your video stays on this device and is never uploaded.";
        setMode(idleModeText());
      } catch (e) {
        startBtn.disabled = false; stopBtn.disabled = true;
        clearOverlay();
        status.textContent = "⚠️ " + (e.tfaKind === "model"
          ? "The on-device hand model could not load (" + (e.message || "network error") +
            "). Check your internet connection (the model downloads once) and press Start camera to retry. " +
            "Touch/mouse drawing still works fully."
          : mediaError(e) + " No problem — touch/mouse drawing below works fully without a camera.");
        setMode(idleModeText());
      }
    });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () {
      session.stop();
      startBtn.disabled = false; stopBtn.disabled = true;
      clearOverlay();
      committed = "unknown"; candidate = "unknown"; candidateFrames = 0;
      handPrev = null; handSmooth = null;
      applyGesture(state, "unknown");
      status.textContent = "Camera stopped. Nothing was recorded or uploaded. " +
        "Keep drawing with touch/mouse, or save your artwork.";
      setMode(idleModeText());
    }, "ghost");
    stopBtn.disabled = true;

    eraseBtn = bigBtn(h, "🧽 Eraser", function () {
      eraseToggle = !eraseToggle;
      syncPalette();
      h.toast(eraseToggle ? "Eraser on — drag over the drawing to erase"
        : "Drawing in " + packNames()[state.colorIndex]);
    }, "ghost");

    var undoBtn = bigBtn(h, "↩ Undo", function () {
      var snapshot = history.pop();
      if (!snapshot) { h.toast("Nothing to undo yet."); return; }
      var img = new Image();
      img.onload = function () {
        dctx.save();
        dctx.globalCompositeOperation = "source-over";
        dctx.shadowBlur = 0;
        dctx.clearRect(0, 0, stage.drawing.width, stage.drawing.height);
        dctx.drawImage(img, 0, 0, stage.drawing.width, stage.drawing.height);
        dctx.restore();
      };
      img.src = snapshot;
    }, "ghost");
    var clearBtn = bigBtn(h, "🗑 Clear", function () {
      pushHistory(); /* clear is undoable */
      dctx.clearRect(0, 0, stage.drawing.width, stage.drawing.height);
      state.points = []; state.strokes = []; state.currentStroke = null;
      h.toast("Canvas cleared — Undo brings it back.");
    }, "ghost");
    var saveBtn = bigBtn(h, "⬇ Save PNG", async function () {
      /* Watermark (default on): a small footer strip is added below the
         artwork on the exported PNG only — the on-screen canvas and the
         drawing itself are never touched. */
      var strip = watermark.input.checked
        ? Math.max(40, Math.round(stage.drawing.height * 0.05)) : 0;
      var out = h.canvas(stage.drawing.width, stage.drawing.height + strip);
      var ctx = out.getContext("2d");
      var grad = ctx.createRadialGradient(
        out.width / 2, 0, 80, out.width / 2, out.height / 2, out.width * 0.85);
      grad.addColorStop(0, "#1e293b");
      grad.addColorStop(1, "#0b1020");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(stage.drawing, 0, 0);
      if (strip) {
        var y = stage.drawing.height;
        ctx.fillStyle = "rgba(11,16,32,.92)";
        ctx.fillRect(0, y, out.width, strip);
        var line = ctx.createLinearGradient(0, 0, out.width, 0);
        line.addColorStop(0, "#22d3ee");
        line.addColorStop(0.5, "#0b7a5c");
        line.addColorStop(1, "#f472b6");
        ctx.fillStyle = line;
        ctx.fillRect(0, y, out.width, Math.max(2, Math.round(strip * 0.06)));
        ctx.fillStyle = "#e2e8f0";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = "600 " + Math.round(strip * 0.42) + "px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
        ctx.fillText("🧰 Made with ToolsForAll • toolsforall.pages.dev",
          out.width / 2, y + strip / 2 + 1);
      }
      var blob = await h.canvasBlob(out);
      h.download(blob, "air-canvas.png");
      h.toast("Saved air-canvas.png" + (strip ? " with ToolsForAll strip" : ""));
    });

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " Touch/mouse drawing works fully without a camera."
      : "Press Start camera and allow access to paint in the air — or just draw " +
        "with touch/mouse right away, no camera needed.";
    setMode(idleModeText());
    syncPalette();

    root.append(
      h.note("Paint glowing ribbons in the air with your hand — or draw with touch/mouse. " +
        "Everything runs on your device."),
      h.actions(startBtn, stopBtn),
      modeLabel,
      stage.wrap,
      status,
      h.row(h.field("Brush colour pack", packSelect),
        h.field("Symmetry", symmetrySelect,
          "Mirror reflects left ↔ right; kaleidoscope reflects 4 ways. Works for hand, mouse and touch.")),
      h.field("Colour (or show a peace sign ✌️ to cycle)", paletteWrap),
      h.row(h.field("Brush size", h.row(brush, brushVal)), skeleton.wrap, watermark.wrap),
      h.actions(eraseBtn, undoBtn, clearBtn, saveBtn),
      h.el("h3", null, "Gesture guide"),
      legendList(h, [
        "🤏 Pinch (thumb + index fingertips together) — draw a glowing ribbon. Tighter pinch and a closer hand make it thicker and brighter.",
        "🖐️ Open palm — erase where your palm moves.",
        "✊ Fist — pause (lift the pen without drawing).",
        "✌️ Peace sign — switch to the next colour (show it again for the next one).",
        "🎨 Colour packs — Neon, Pastel, India and Mono change the whole palette; peace-sign cycling stays inside the pack you picked.",
        "🪞 Symmetry — Mirror reflects your drawing left ↔ right, Kaleidoscope reflects it 4 ways, for hand and mouse/touch alike. Great for mandalas and rangoli.",
        "🧰 Saved PNGs get a small “Made with ToolsForAll” strip at the bottom by default — untick it above if you want the artwork alone.",
        "No camera? Draw with touch or mouse on the canvas; use the colour buttons, brush slider, eraser, undo, clear and Save PNG — everything works by keyboard and touch too."
      ]),
      h.note("Tips: good light on your hand helps tracking; keep your whole hand in frame, " +
        "about an arm's length away. " + PRIVACY_NOTE)
    );
  });

  /* ================= 2. Hand Gesture Detector ================= */
  var GESTURE_LABELS = {
    "open-palm": "🖐️ Open palm / hands up",
    "fist": "✊ Fist",
    "peace": "✌️ Peace sign",
    "thumbs-up": "👍 Thumbs up",
    "pointing": "☝️ Pointing",
    "pinch": "🤏 Pinch",
    "unknown": "🤔 No clear gesture"
  };
  var FINGER_NAMES = ["Thumb", "Index", "Middle", "Ring", "Pinky"];

  R("hand-gesture-detector", function (root, h) {
    var stage = makeStage(h, false);
    stage.overlay.style.pointerEvents = "none";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var bigLabel = h.el("div");
    bigLabel.style.cssText = "text-align:center;font-size:34px;font-weight:800;margin:14px 0 4px;min-height:44px";
    bigLabel.setAttribute("aria-live", "polite");
    bigLabel.textContent = "✋ Start the camera and show your hand";
    var detail = h.resultBox();
    var chips = h.el("div");
    chips.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:8px 0";
    var chipEls = FINGER_NAMES.map(function (name) {
      var chip = h.el("span");
      chip.style.cssText = "min-height:44px;display:inline-flex;align-items:center;padding:8px 14px;" +
        "border-radius:999px;border:1px solid rgba(128,128,128,.5);font-size:15px;font-weight:600";
      chip.textContent = name + ": —";
      chips.appendChild(chip);
      return chip;
    });

    var committed = null;       /* stabilised gesture label key, or "none" */
    var candidate = null, candidateFrames = 0;
    var lastCount = -1, lastStatesKey = "";

    function showState(gestureKey, states) {
      var label = gestureKey === "none" ? "🫥 No hand detected" : GESTURE_LABELS[gestureKey];
      if (bigLabel.textContent !== label) bigLabel.textContent = label;
      var count = states ? states.count : 0;
      if (count !== lastCount || gestureKey !== showState._lastKey) {
        lastCount = count; showState._lastKey = gestureKey;
        h.show(detail, h.statsRow([
          ["Gesture", gestureKey === "none" ? "None" : GESTURE_LABELS[gestureKey].replace(/^\S+\s/, "")],
          ["Fingers extended", gestureKey === "none" ? "—" : count + " of 5"],
          ["Hand detected", gestureKey === "none" ? "No" : "Yes"]
        ]));
      }
      var key = states ? states.map(function (s) { return s ? "1" : "0"; }).join("") : "-----";
      if (key !== lastStatesKey) {
        lastStatesKey = key;
        chipEls.forEach(function (chip, i) {
          if (!states) {
            chip.textContent = FINGER_NAMES[i] + ": —";
            chip.style.background = "transparent";
          } else {
            chip.textContent = FINGER_NAMES[i] + ": " + (states[i] ? "extended" : "folded");
            chip.style.background = states[i] ? "rgba(34,197,94,.25)" : "rgba(128,128,128,.15)";
          }
        });
      }
    }
    function onHandFrame(lm) {
      var octx = stage.overlay.getContext("2d");
      octx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
      var raw = lm ? classifyGesture(lm) : "none";
      if (raw === candidate) candidateFrames++;
      else { candidate = raw; candidateFrames = 1; }
      if (candidateFrames >= 3) committed = candidate;
      if (lm) drawSkeleton(octx, lm, stage.overlay.width, stage.overlay.height);
      /* Finger count/states are live; the headline gesture is stabilised
         over a few frames so it does not flicker between labels. */
      showState(committed || raw, lm ? fingerStates(lm) : null);
    }
    function resetDisplay(message) {
      committed = null; candidate = null; candidateFrames = 0;
      lastCount = -1; lastStatesKey = "";
      var octx = stage.overlay.getContext("2d");
      octx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
      bigLabel.textContent = message;
      detail.hidden = true;
      chipEls.forEach(function (chip, i) {
        chip.textContent = FINGER_NAMES[i] + ": —";
        chip.style.background = "transparent";
      });
    }

    var startBtn, stopBtn;
    var session = cameraSession(stage, {
      onFrame: onHandFrame,
      onStream: function () { fitStageToVideo(h, stage); },
      onStatus: function (text) { status.textContent = text; },
      onError: function (e, kind) {
        startBtn.disabled = false; stopBtn.disabled = true;
        resetDisplay("✋ Start the camera and show your hand");
        status.textContent = "⚠️ " + (kind === "model"
          ? "Hand tracking stopped (" + ((e && e.message) || "model error") +
            "). Press Start camera to retry."
          : mediaError(e));
      },
      onGone: function () { /* navigated away: camera already stopped */ }
    });

    startBtn = bigBtn(h, "📷 Start camera", async function () {
      startBtn.disabled = true;
      try {
        var ok = await session.start();
        if (!ok) { startBtn.disabled = false; return; }
        stopBtn.disabled = false;
        status.textContent = "📷 Camera on — hold one hand up in frame and try the gestures below. " +
          "Your video stays on this device and is never uploaded.";
      } catch (e) {
        startBtn.disabled = false; stopBtn.disabled = true;
        resetDisplay("✋ Start the camera and show your hand");
        status.textContent = "⚠️ " + (e.tfaKind === "model"
          ? "The on-device hand model could not load (" + (e.message || "network error") +
            "). Check your internet connection (the model downloads once) and press Start camera to retry."
          : mediaError(e));
      }
    });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () {
      session.stop();
      startBtn.disabled = false; stopBtn.disabled = true;
      resetDisplay("✋ Start the camera and show your hand");
      status.textContent = "Camera stopped. Nothing was recorded or uploaded.";
    }, "ghost");
    stopBtn.disabled = true;

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable
      : "Press Start camera and allow access, then show one hand to the camera.";

    root.append(
      h.note("See what gesture your hand is making, live — open palm, fist, peace, " +
        "thumbs up, pointing or pinch — with a finger counter. Runs on your device."),
      h.actions(startBtn, stopBtn),
      bigLabel,
      stage.wrap,
      status,
      detail,
      chips,
      h.el("h3", null, "Try these gestures"),
      legendList(h, [
        "🖐️ Open palm — all fingers spread (hands up).",
        "✊ Fist — all fingers folded.",
        "✌️ Peace — index and middle up, ring and pinky folded.",
        "👍 Thumbs up — thumb up, fingers folded.",
        "☝️ Pointing — only the index finger extended.",
        "🤏 Pinch — thumb and index fingertips touching."
      ]),
      h.note("This is a best-effort reading from hand landmarks, not a guarantee: " +
        "good light, your whole hand in frame and fingers clearly separated give the " +
        "steadiest results. " + PRIVACY_NOTE)
    );
  });
})();
