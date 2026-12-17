/* ToolsForAll — Batch 6 camera tools (Daily & Fun):
   posture-corrector · pushup-squat-counter · shape-painter-3d.
   Local only: no token, no API key, no server inference, no uploads.
   The MediaPipe hand/pose models are downloaded once (pinned CDN, only
   when one of these pages is used) and run entirely on the visitor's
   device. Camera video stays on the device and is never uploaded,
   recorded or stored. Every tool also works without a camera:
   posture has a stretch timer, the rep counter has tap-to-count, and
   the shape painter is fully usable with mouse / touch. */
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
  var POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

  /* =====================================================================
     Pure logic (no DOM, no camera) — exposed as window.TFABatch6Camera
     so it can be unit-tested headlessly with simulated landmarks.

     Pose landmarks (MediaPipe, 33 points): 0 nose · 7/8 ears ·
     11/12 shoulders · 13/14 elbows · 15/16 wrists · 23/24 hips ·
     25/26 knees · 27/28 ankles. Coordinates normalised 0..1.
     Hand landmarks (21 points): 0 wrist · thumb tip 4 · index tip 8 ·
     middle knuckle 9 — same scheme as batch5-camera.js.
     ===================================================================== */
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function validPoint(p) { return !!p && isNum(p.x) && isNum(p.y); }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  /* Angle at vertex b between points a-b-c, in degrees (0..180).
     Returns null for missing/degenerate input. */
  function angleDeg(a, b, c) {
    if (!validPoint(a) || !validPoint(b) || !validPoint(c)) return null;
    var v1x = a.x - b.x, v1y = a.y - b.y;
    var v2x = c.x - b.x, v2y = c.y - b.y;
    var m1 = Math.sqrt(v1x * v1x + v1y * v1y);
    var m2 = Math.sqrt(v2x * v2x + v2y * v2y);
    if (!m1 || !m2) return null;
    var cos = clamp((v1x * v2x + v1y * v2y) / (m1 * m2), -1, 1);
    return Math.acos(cos) * 180 / Math.PI;
  }

  /* ---------- posture metrics + score ---------- */
  /* All metrics are ratios of shoulder width, so camera distance does
     not matter. gap = ear height above shoulders (shrinks when the head
     drops/rolls forward); tilt = shoulder slope; earOffset = head
     sideways shift vs shoulders; lean = shoulder width / hip width
     (grows when leaning toward the camera). null when shoulders/ears
     are not usable. */
  function postureMetrics(lm) {
    if (!lm || lm.length < 25) return null;
    var ls = lm[11], rs = lm[12];
    if (!validPoint(ls) || !validPoint(rs)) return null;
    var sw = dist(ls, rs);
    if (sw < 0.02) return null;
    var earMid = null;
    if (validPoint(lm[7]) && validPoint(lm[8])) earMid = mid(lm[7], lm[8]);
    else if (validPoint(lm[0])) earMid = { x: lm[0].x, y: lm[0].y };
    if (!earMid) return null;
    var shoulderMid = mid(ls, rs);
    var hipMid = null, lean = null;
    if (validPoint(lm[23]) && validPoint(lm[24])) {
      var hw = dist(lm[23], lm[24]);
      hipMid = mid(lm[23], lm[24]);
      if (hw > 0.02) lean = sw / hw;
    }
    return {
      shoulderWidth: sw,
      gap: (shoulderMid.y - earMid.y) / sw,
      tilt: (ls.y - rs.y) / sw,
      earOffset: (earMid.x - shoulderMid.x) / sw,
      lean: lean,
      shoulderMid: shoulderMid,
      earMid: earMid,
      hipMid: hipMid
    };
  }
  var DEFAULT_BASELINE = { gap: 0.38, tilt: 0, earOffset: 0, lean: 1.35 };
  /* 0..100 score vs a calibrated (or generic) good-posture baseline.
     Wellness heuristic only — not a medical measurement. */
  function postureScore(m, baseline) {
    if (!m) return null;
    var base = baseline || DEFAULT_BASELINE;
    var penalty = 0;
    var gapShrink = base.gap - m.gap;               /* head dropped forward */
    if (gapShrink > 0.03) penalty += Math.min(45, (gapShrink - 0.03) * 220);
    var tiltDev = Math.abs(m.tilt - (base.tilt || 0));
    if (tiltDev > 0.04) penalty += Math.min(25, (tiltDev - 0.04) * 160);
    var earDev = Math.abs(m.earOffset - (base.earOffset || 0));
    if (earDev > 0.08) penalty += Math.min(20, (earDev - 0.08) * 120);
    if (isNum(m.lean) && isNum(base.lean)) {
      var leanDev = m.lean - base.lean;             /* leaning toward camera */
      if (leanDev > 0.08) penalty += Math.min(30, (leanDev - 0.08) * 90);
    }
    return Math.round(clamp(100 - penalty, 0, 100));
  }

  /* ---------- rep counting state machine ---------- */
  /* push-up: elbow angle (shoulder-elbow-wrist); squat: knee angle
     (hip-knee-ankle). A rep counts on returning to "up" after reaching
     "down" from "up" — starting mid-rep never counts a phantom rep.
     Hysteresis (separate down/up thresholds) + a minimum phase dwell
     stop jitter at a threshold from double-counting. */
  var REP_CONFIG = {
    "pushup": { down: 100, up: 150, deep: 85, kcalPerRep: 0.45, label: "Push-ups" },
    "squat": { down: 105, up: 155, deep: 90, kcalPerRep: 0.35, label: "Squats" }
  };
  function createRepCounter(mode) {
    var m = REP_CONFIG[mode] ? mode : "pushup";
    return {
      mode: m, phase: "unknown", reps: 0, minAngle: 180,
      fromUp: false, lastChange: 0, lastRepDepth: null,
      lastQuality: null, event: null
    };
  }
  function updateRepCounter(state, angle, now) {
    if (!state || typeof state !== "object") state = createRepCounter("pushup");
    state.event = null;
    if (!isNum(angle)) return state;
    var cfg = REP_CONFIG[state.mode] || REP_CONFIG.pushup;
    var t = isNum(now) ? now : Date.now();
    var dwellOk = !state.lastChange || (t - state.lastChange) >= 250;
    if (state.phase === "down" && angle < state.minAngle) state.minAngle = angle;
    if (!dwellOk) return state;
    if (state.phase === "unknown") {
      if (angle >= cfg.up) { state.phase = "up"; state.lastChange = t; state.event = "up"; }
      else if (angle <= cfg.down) {
        state.phase = "down"; state.fromUp = false;
        state.minAngle = angle; state.lastChange = t; state.event = "down";
      }
    } else if (state.phase === "up" && angle <= cfg.down) {
      state.phase = "down"; state.fromUp = true;
      state.minAngle = angle; state.lastChange = t; state.event = "down";
    } else if (state.phase === "down" && angle >= cfg.up) {
      state.phase = "up"; state.lastChange = t; state.event = "up";
      if (state.fromUp) {
        state.reps++;
        state.lastRepDepth = Math.round(state.minAngle);
        state.lastQuality = state.minAngle <= cfg.deep ? "deep"
          : (state.minAngle <= cfg.down - 5 ? "good" : "shallow");
        state.event = "rep";
      }
      state.fromUp = false;
      state.minAngle = 180;
    }
    return state;
  }
  function depthFeedback(mode, angle, phase) {
    var cfg = REP_CONFIG[mode] || REP_CONFIG.pushup;
    if (!isNum(angle)) return "Step into frame so your whole body is visible.";
    if (phase === "down")
      return angle <= cfg.deep ? "Great depth — now push back up!"
        : "Good, that counts — press back up to finish the rep.";
    if (angle < cfg.up && angle > cfg.down)
      return mode === "squat" ? "Keep going down — hips back, chest up."
        : "Lower a bit more — chest toward the floor.";
    return mode === "squat" ? "Ready — sit back and down."
      : "Ready — lower your body in one straight line.";
  }
  /* Rough estimate only: scales linearly with body weight around 70 kg. */
  function estimateKcal(mode, reps, weightKg) {
    var cfg = REP_CONFIG[mode] || REP_CONFIG.pushup;
    var w = isNum(weightKg) && weightKg > 0 ? clamp(weightKg, 30, 200) : 70;
    return Math.round(reps * cfg.kcalPerRep * (w / 70) * 10) / 10;
  }

  /* ---------- hand gestures (same scheme as batch5-camera.js) ---------- */
  function validHand(lm) {
    if (!lm || lm.length < 21) return false;
    for (var i = 0; i < 21; i++) if (!validPoint(lm[i])) return false;
    return true;
  }
  function handSize(lm) {
    if (!validHand(lm)) return 0;
    return dist(lm[0], lm[9]) || dist(lm[0], lm[5]) || 0;
  }
  function pinchRatio(lm) {
    var size = handSize(lm);
    return size ? dist(lm[4], lm[8]) / size : Infinity;
  }
  var PINCH_RATIO = 0.38;
  function fingerStates(lm) {
    var states = [false, false, false, false, false];
    if (validHand(lm)) {
      states[0] = dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.05;
      var tips = [8, 12, 16, 20], pips = [6, 10, 14, 18];
      for (var i = 0; i < 4; i++)
        states[i + 1] = dist(lm[tips[i]], lm[0]) > dist(lm[pips[i]], lm[0]) * 1.07;
    }
    states.thumb = states[0]; states.index = states[1];
    states.middle = states[2]; states.ring = states[3];
    states.pinky = states[4];
    states.count = states.filter(Boolean).length;
    return states;
  }
  function classifyGesture(lm) {
    if (!validHand(lm) || !handSize(lm)) return "unknown";
    var s = fingerStates(lm);
    var fingersUp = (s[1] ? 1 : 0) + (s[2] ? 1 : 0) + (s[3] ? 1 : 0) + (s[4] ? 1 : 0);
    var ratio = pinchRatio(lm);
    if (ratio < PINCH_RATIO && (ratio < 0.18 || fingersUp > 0 || s[0])) return "pinch";
    if (fingersUp === 4) return "open-palm";
    if (s[1] && s[2] && !s[3] && !s[4]) return "peace";
    if (s[1] && !s[2] && !s[3] && !s[4]) return "pointing";
    if (s[0] && fingersUp === 0) return "thumbs-up";
    if (!s[0] && fingersUp === 0) return "fist";
    return "unknown";
  }

  /* ---------- 3D shape maths ---------- */
  function hexToRgb(hex) {
    var n = parseInt(String(hex).replace("#", ""), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function shadeColor(hex, factor) {
    var c = hexToRgb(hex);
    function ch(v) { return Math.round(clamp(v * factor, 0, 255)); }
    return "rgb(" + ch(c.r) + "," + ch(c.g) + "," + ch(c.b) + ")";
  }
  /* Rotate {x,y,z} by rotX (pitch), rotY (yaw), rotZ (roll), radians.
     Canvas coords: x right, y down, z toward the viewer. */
  function rotatePoint(p, rotX, rotY, rotZ) {
    var cx = Math.cos(rotX), sx = Math.sin(rotX);
    var cy = Math.cos(rotY), sy = Math.sin(rotY);
    var cz = Math.cos(rotZ), sz = Math.sin(rotZ);
    var y1 = p.y * cx - p.z * sx, z1 = p.y * sx + p.z * cx;
    var x2 = p.x * cy + z1 * sy, z2 = -p.x * sy + z1 * cy;
    return { x: x2 * cz - y1 * sz, y: x2 * sz + y1 * cz, z: z2 };
  }

  G.TFABatch6Camera = {
    angleDeg: angleDeg,
    postureMetrics: postureMetrics,
    postureScore: postureScore,
    DEFAULT_BASELINE: DEFAULT_BASELINE,
    createRepCounter: createRepCounter,
    updateRepCounter: updateRepCounter,
    depthFeedback: depthFeedback,
    estimateKcal: estimateKcal,
    REP_CONFIG: REP_CONFIG,
    classifyGesture: classifyGesture,
    fingerStates: fingerStates,
    pinchRatio: pinchRatio,
    shadeColor: shadeColor,
    rotatePoint: rotatePoint
  };

  /* ================= shared camera + MediaPipe plumbing =================
     Same pattern as batch5-camera.js / batch5-camera2.js, generalised
     over the hand and pose landmarkers. */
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
    if (e && e.name === "AbortError")
      return "Starting the camera was interrupted. Press Start to try again.";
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
  var MODEL_TIMEOUT = 90000;
  var MODEL_TIMEOUT_MSG = "The on-device model is taking too long to download. " +
    "Check your internet connection and press Start to retry — your camera video " +
    "has not been uploaded anywhere.";
  function modelErrorText(e, what) {
    return "The on-device " + what + " model could not load (" +
      ((e && e.message) || "network error") + "). It downloads once from a CDN, " +
      "so check your internet connection (or a firewall/ad-blocker may be blocking " +
      "the download), then press Start camera to retry.";
  }

  /* One shared MediaPipe bundle; one cached landmarker per kind.
     GPU delegate first (faster), CPU fallback (most compatible).
     Caches are cleared on failure so pressing Start again retries. */
  var mpPromise = null;
  var modelCache = {};       /* kind -> Promise<landmarker> */
  var modelDelegate = {};    /* kind -> "GPU" | "CPU" once created */
  var forceCpu = {};         /* kind -> true after a GPU failure */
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
  function loadLandmarker(kind) {
    if (!modelCache[kind]) {
      modelCache[kind] = (async function () {
        var mp = await loadMediaPipe();
        function make(delegate) {
          if (kind === "pose") {
            return mp.mod.PoseLandmarker.createFromOptions(mp.vision, {
              baseOptions: { modelAssetPath: POSE_MODEL, delegate: delegate },
              runningMode: "VIDEO",
              numPoses: 1,
              minPoseDetectionConfidence: 0.5,
              minPosePresenceConfidence: 0.5,
              minTrackingConfidence: 0.5,
              outputSegmentationMasks: false
            });
          }
          return mp.mod.HandLandmarker.createFromOptions(mp.vision, {
            baseOptions: { modelAssetPath: HAND_MODEL, delegate: delegate },
            runningMode: "VIDEO",
            numHands: 1,
            minHandDetectionConfidence: 0.5,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5
          });
        }
        if (!forceCpu[kind]) {
          try {
            var gpu = await make("GPU");
            modelDelegate[kind] = "GPU";
            return gpu;
          } catch (e) { forceCpu[kind] = true; /* fall through to CPU */ }
        }
        var cpu = await make("CPU");
        modelDelegate[kind] = "CPU";
        return cpu;
      })().catch(function (e) { delete modelCache[kind]; throw e; });
    }
    return modelCache[kind];
  }

  /* Responsive stage: mirrored video with canvases stacked on top.
     The stage aspect ratio follows the camera once it starts, so the
     landmark coordinates line up with the picture (no cover-crop drift). */
  function makeStage(h, withDrawing, videoOpacity) {
    var wrap = h.el("div");
    wrap.style.cssText = "position:relative;width:100%;max-width:900px;margin:0 auto;" +
      "aspect-ratio:4/3;background:radial-gradient(120% 120% at 50% 0%,#1e293b 0%,#0b1020 70%);" +
      "border-radius:14px;overflow:hidden;border:1px solid rgba(128,128,128,.4)";
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("aria-label", "Camera preview (mirrored). Video stays on this device.");
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" +
      "transform:scaleX(-1);opacity:" + (videoOpacity == null ? 0.55 : videoOpacity) + ";display:none";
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
  function fitStageToVideo(stage) {
    var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
    if (!vw || !vh) return;
    var W = 1280, H = Math.max(240, Math.round(W * vh / vw));
    stage.wrap.style.aspectRatio = vw + " / " + vh;
    if (stage.drawing) { stage.drawing.width = W; stage.drawing.height = H; }
    stage.overlay.width = W; stage.overlay.height = H;
  }

  /* Camera session: getUserMedia -> model -> RAF detect loop.
     kind = "hand" | "pose"; onFrame(landmarksOrNull) per video frame;
     onStatus(text) for progress. start() rejects with err.tfaKind =
     "camera" | "model" so the page can word the failure correctly.
     stop() stops every track + cancels RAF. If the tool is navigated
     away from, the loop notices the stage is disconnected and stops
     the camera by itself. Camera only ever starts from start(), which
     the tools call only from an explicit Start button. */
  function cameraSession(stage, kind, hooks) {
    var stream = null, raf = null, running = false, starting = false;
    var token = 0, lastVideoTime = -1, triedCpuRecovery = false;
    var modelName = kind === "pose" ? "pose" : "hand";

    function stopTracks() {
      if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
      stream = null;
      try { stage.video.pause(); } catch (e) { /* ignore */ }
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
        if (modelDelegate[kind] === "GPU" && !triedCpuRecovery) {
          triedCpuRecovery = true;
          forceCpu[kind] = true;
          delete modelCache[kind];
          hooks.onStatus("Graphics acceleration failed — switching the " +
            modelName + " model to CPU mode…");
          try {
            var cpu = await withTimeout(loadLandmarker(kind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
            if (running && myToken === token)
              raf = requestAnimationFrame(function () { loop(myToken, cpu); });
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
        hooks.onStatus("Camera on. Loading the on-device " + modelName +
          " model (first time only — it downloads once, then runs in your browser)…");
        var landmarker;
        try {
          landmarker = await withTimeout(loadLandmarker(kind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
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

  /* Skeleton overlays, drawn mirrored (selfie view). */
  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15],
    [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
  ];
  var POSE_CONNECTIONS = [
    [7, 8], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]
  ];
  function drawSkeleton(ctx, lm, connections, w, hgt, colour, highlight) {
    if (!lm) return;
    var lw = clamp(w / 320, 2, 5);
    ctx.save();
    ctx.strokeStyle = colour || "rgba(34,211,238,0.9)";
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = reducedMotion() ? 0 : 8;
    connections.forEach(function (pair) {
      var a = lm[pair[0]], b = lm[pair[1]];
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo((1 - a.x) * w, a.y * hgt);
      ctx.lineTo((1 - b.x) * w, b.y * hgt);
      ctx.stroke();
    });
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    lm.forEach(function (p, i) {
      if (!validPoint(p)) return;
      if (connections === POSE_CONNECTIONS && i > 28) return;
      ctx.beginPath();
      ctx.arc((1 - p.x) * w, p.y * hgt,
        (highlight && highlight.indexOf(i) >= 0) ? lw * 2 : lw * 1.25, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  /* ---------- small UI helpers (44px+ touch targets throughout) ---------- */
  function bigBtn(h, label, fn, cls) {
    var b = h.btn(label, fn, cls);
    b.style.minHeight = "52px";
    b.style.padding = "12px 20px";
    b.style.fontSize = "16px";
    b.style.fontWeight = "700";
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
  function bigDisplay(h, initial) {
    var d = h.el("div");
    d.style.cssText = "text-align:center;font-size:44px;font-weight:800;line-height:1.15;" +
      "margin:12px 0 2px;min-height:52px";
    d.setAttribute("aria-live", "polite");
    d.textContent = initial;
    return d;
  }
  function subDisplay(h, initial) {
    var d = h.el("div");
    d.style.cssText = "text-align:center;font-size:18px;font-weight:600;margin:2px 0 10px;min-height:26px";
    d.setAttribute("aria-live", "polite");
    d.textContent = initial || "";
    return d;
  }
  function progressBar(h, label) {
    var wrap = h.el("div");
    wrap.style.cssText = "max-width:900px;margin:8px auto";
    var track = h.el("div");
    track.style.cssText = "height:18px;border-radius:999px;overflow:hidden;" +
      "background:rgba(128,128,128,.25);border:1px solid rgba(128,128,128,.4)";
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", label);
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");
    var fill = h.el("div");
    fill.style.cssText = "height:100%;width:0%;border-radius:999px;" +
      "background:linear-gradient(90deg,#22d3ee,#4ade80);transition:width .25s ease";
    track.appendChild(fill);
    wrap.appendChild(track);
    return {
      wrap: wrap,
      set: function (pct, gradient) {
        var p = clamp(pct, 0, 100);
        fill.style.width = p + "%";
        if (gradient) fill.style.background = gradient;
        track.setAttribute("aria-valuenow", String(Math.round(p)));
      }
    };
  }
  function styleControl(el) {
    el.style.minHeight = "52px";
    el.style.fontSize = "16px";
    el.style.padding = "8px 12px";
    return el;
  }
  function styleCheckbox(cb) {
    cb.wrap.style.cssText = "display:inline-flex;align-items:center;gap:10px;" +
      "min-height:52px;padding:6px 10px;cursor:pointer;font-size:16px;font-weight:600";
    cb.input.style.cssText = "width:24px;height:24px;flex:0 0 auto;cursor:pointer";
    return cb;
  }
  function fmtClock(totalSeconds) {
    var s = Math.max(0, Math.floor(totalSeconds));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  /* Short beep via WebAudio. Context is created/resumed only from a
     user gesture (toggle/button), never on page load. */
  function makeBeeper() {
    var ctx = null;
    return {
      unlock: function () {
        try {
          if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
          if (ctx.state === "suspended") ctx.resume();
        } catch (e) { ctx = null; }
      },
      beep: function (freq, ms) {
        if (!ctx) return;
        try {
          var osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.value = freq || 880;
          gain.gain.setValueAtTime(0.12, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ms || 180) / 1000);
          osc.connect(gain); gain.connect(ctx.destination);
          osc.start(); osc.stop(ctx.currentTime + (ms || 180) / 1000);
        } catch (e) { /* audio unavailable: visual warning still shows */ }
      }
    };
  }
  var PRIVACY_NOTE = "Privacy: your camera video stays on this device. Tracking runs " +
    "in your browser (MediaPipe) — the model downloads once, but video is never " +
    "uploaded, recorded or stored. Press Stop and the camera light should turn off.";

  /* ================= 1. Posture Corrector ================= */
  var STRETCHES = [
    { id: "neck-side", name: "Neck side stretch", seconds: 30,
      how: "Sit tall. Gently tilt your right ear toward your right shoulder until you feel a mild stretch on the left side of your neck. Hold, breathing slowly. Repeat on the other side." },
    { id: "chin-tuck", name: "Chin tucks", seconds: 30,
      how: "Sit tall and look straight ahead. Gently draw your chin straight back (like making a double chin) without tilting your head down. Hold 3 seconds, release, and repeat." },
    { id: "shoulder-rolls", name: "Shoulder rolls", seconds: 30,
      how: "Lift both shoulders up toward your ears, roll them back and let them drop. Repeat slowly in big circles, then reverse direction halfway through." },
    { id: "chest-opener", name: "Chest opener", seconds: 30,
      how: "Clasp your hands behind your back, straighten your arms gently and lift your chest. Keep your chin level and breathe. Stop if anything pinches." },
    { id: "look-away", name: "20-20-20 eye break", seconds: 20,
      how: "Look at something about 20 feet (6 metres) away for 20 seconds. Blink slowly a few times and let your shoulders drop." }
  ];

  R("posture-corrector", function (root, h) {
    var stage = makeStage(h, false, 0.6);
    stage.overlay.style.pointerEvents = "none";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var scoreDisplay = bigDisplay(h, "🧍 Posture score: —");
    var verdict = subDisplay(h, "Start the camera, sit tall, then calibrate.");
    var scoreBar = progressBar(h, "Posture score");
    var stats = h.resultBox();
    var beeper = makeBeeper();
    var beepToggle = styleCheckbox(h.checkbox("🔔 Beep when I slouch", false));
    beepToggle.input.addEventListener("change", function () {
      if (beepToggle.input.checked) { beeper.unlock(); beeper.beep(880, 120); }
    });
    var sensitivity = styleControl(h.select([
      ["gentle", "Gentle (warn below 62)"],
      ["normal", "Normal (warn below 70)"],
      ["strict", "Strict (warn below 78)"]
    ], "normal"));
    sensitivity.setAttribute("aria-label", "Slouch warning sensitivity");
    function slouchThreshold() {
      return sensitivity.value === "gentle" ? 62
        : (sensitivity.value === "strict" ? 78 : 70);
    }

    var baseline = null;          /* calibrated metrics, or null = generic */
    var smoothed = null;          /* EMA of postureMetrics */
    var lastScore = null;
    var sessionStart = null;      /* ms, first tracked frame */
    var trackedSeconds = 0, goodSeconds = 0;
    var streak = 0, bestStreak = 0;
    var slouchSince = null, lastBeepAt = 0, lastFrameAt = null;
    var lastStatsAt = 0;

    function resetSession() {
      smoothed = null; lastScore = null; sessionStart = null;
      trackedSeconds = 0; goodSeconds = 0; streak = 0; bestStreak = 0;
      slouchSince = null; lastFrameAt = null;
    }
    function showStats() {
      var pct = trackedSeconds > 2
        ? Math.round(goodSeconds / trackedSeconds * 100) + "%" : "—";
      h.show(stats, h.statsRow([
        ["Score", lastScore == null ? "—" : lastScore + " / 100"],
        ["Session", sessionStart ? fmtClock(trackedSeconds) : "0:00"],
        ["Good-posture streak", fmtClock(streak)],
        ["Best streak", fmtClock(bestStreak)],
        ["Time sitting well", pct],
        ["Baseline", baseline ? "Calibrated to you" : "Generic — calibrate for accuracy"]
      ]));
    }
    function setScoreUI(score) {
      if (score == null) {
        scoreDisplay.textContent = "🧍 Posture score: —";
        scoreBar.set(0);
        return;
      }
      var warn = score < slouchThreshold();
      scoreDisplay.textContent = (warn ? "⚠️ " : "✅ ") + "Posture score: " + score;
      scoreDisplay.style.color = warn ? "#dc2626" : "";
      scoreBar.set(score, warn
        ? "linear-gradient(90deg,#f87171,#fb923c)"
        : "linear-gradient(90deg,#22d3ee,#4ade80)");
      stage.wrap.style.boxShadow = warn && !reducedMotion()
        ? "0 0 0 4px rgba(220,38,38,.65), 0 0 34px rgba(220,38,38,.45)" : "none";
    }

    function onPoseFrame(lm) {
      var octx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      octx.clearRect(0, 0, W, H);
      var now = Date.now();
      var m = lm ? postureMetrics(lm) : null;
      if (!m) {
        lastFrameAt = null; slouchSince = null; lastScore = null;
        setScoreUI(null);
        verdict.textContent = session.isRunning()
          ? "🫥 I can't see your head and shoulders — face the camera, a little further back, in good light."
          : verdict.textContent;
        calibrateBtn.disabled = true;
        if (now - lastStatsAt > 500) { lastStatsAt = now; showStats(); }
        return;
      }
      drawSkeleton(octx, lm, POSE_CONNECTIONS, W, H,
        lastScore != null && lastScore < slouchThreshold()
          ? "rgba(248,113,113,0.95)" : "rgba(74,222,128,0.95)",
        [7, 8, 11, 12]);
      /* Smooth the ratios so the score does not jitter frame to frame. */
      if (!smoothed) smoothed = m;
      else {
        ["gap", "tilt", "earOffset"].forEach(function (k) {
          smoothed[k] += (m[k] - smoothed[k]) * 0.25;
        });
        smoothed.lean = (isNum(m.lean) && isNum(smoothed.lean))
          ? smoothed.lean + (m.lean - smoothed.lean) * 0.25 : m.lean;
        smoothed.shoulderMid = m.shoulderMid;
        smoothed.earMid = m.earMid;
      }
      var score = postureScore(smoothed, baseline);
      lastScore = score;
      calibrateBtn.disabled = false;
      if (!sessionStart) sessionStart = now;
      var dt = lastFrameAt ? Math.min(1, (now - lastFrameAt) / 1000) : 0;
      lastFrameAt = now;
      trackedSeconds += dt;
      var warn = score < slouchThreshold();
      if (!warn) {
        goodSeconds += dt;
        streak += dt;
        if (streak > bestStreak) bestStreak = streak;
        slouchSince = null;
        verdict.textContent = baseline
          ? "✅ Sitting well — keep it up. Streak: " + fmtClock(streak)
          : "✅ Looking upright (generic baseline — press Calibrate sitting tall for a score tuned to you).";
      } else {
        if (!slouchSince) slouchSince = now;
        var slouchFor = (now - slouchSince) / 1000;
        if (slouchFor >= 2.5) {
          streak = 0;
          verdict.textContent = "⚠️ Slouching — sit tall, shoulders back and down, chin level, screen at eye height.";
          if (beepToggle.input.checked && now - lastBeepAt >= 8000) {
            lastBeepAt = now;
            beeper.beep(660, 220);
          }
        } else {
          verdict.textContent = "🙂 Drifting a little — straighten up to keep your streak.";
        }
      }
      setScoreUI(score);
      if (now - lastStatsAt > 500) { lastStatsAt = now; showStats(); }
    }

    var startBtn, stopBtn, calibrateBtn;
    var session = cameraSession(stage, "pose", {
      onFrame: onPoseFrame,
      onStream: function () { fitStageToVideo(stage); },
      onStatus: function (text) { status.textContent = text; },
      onError: function (e, kind) {
        startBtn.disabled = false; stopBtn.disabled = true;
        calibrateBtn.disabled = true;
        stage.overlay.getContext("2d")
          .clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        lastScore = null; setScoreUI(null);
        verdict.textContent = "Camera off — the stretch timer below still works.";
        status.textContent = "⚠️ " + (kind === "model"
          ? "Pose tracking stopped (" + ((e && e.message) || "model error") +
            "). Press Start camera to retry, or use the stretch timer below."
          : mediaError(e) + " The stretch timer below works without a camera.");
        showStats();
      },
      onGone: function () { /* navigated away: camera already stopped */ }
    });

    startBtn = bigBtn(h, "📷 Start camera", async function () {
      startBtn.disabled = true;
      beeper.unlock();
      try {
        var ok = await session.start();
        if (!ok) { startBtn.disabled = false; return; }
        stopBtn.disabled = false;
        status.textContent = "📷 Camera on — sit tall the way you want to sit, " +
          "then press Calibrate. Your video stays on this device.";
        verdict.textContent = "Sit tall, face the camera…";
      } catch (e) {
        startBtn.disabled = false; stopBtn.disabled = true;
        status.textContent = "⚠️ " + (e.tfaKind === "model"
          ? modelErrorText(e, "pose") + " The stretch timer below works without a camera."
          : mediaError(e) + " No problem — use the stretch timer below instead.");
        verdict.textContent = "No camera? The stretch timer below still helps.";
      }
    });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () {
      session.stop();
      startBtn.disabled = false; stopBtn.disabled = true;
      calibrateBtn.disabled = true;
      stage.overlay.getContext("2d")
        .clearRect(0, 0, stage.overlay.width, stage.overlay.height);
      stage.wrap.style.boxShadow = "none";
      lastScore = null; lastFrameAt = null; slouchSince = null;
      setScoreUI(null);
      verdict.textContent = "Camera stopped. Nothing was recorded or uploaded.";
      status.textContent = "Session kept above — press Start camera to continue, " +
        "or reset the session below.";
      showStats();
    }, "ghost");
    stopBtn.disabled = true;

    calibrateBtn = bigBtn(h, "🎯 Calibrate good posture", function () {
      if (!smoothed) {
        h.toast("Start the camera and sit in frame first, then calibrate.", true);
        return;
      }
      baseline = {
        gap: smoothed.gap, tilt: smoothed.tilt,
        earOffset: smoothed.earOffset, lean: smoothed.lean
      };
      streak = 0; slouchSince = null;
      status.textContent = "🎯 Calibrated to your good posture. Now relax into your " +
        "normal working position — the score drops and warns if you slouch. " +
        "Re-calibrate any time you move the camera or chair.";
      h.toast("Calibrated — sit well!");
      showStats();
    });
    calibrateBtn.disabled = true;

    var resetBtn = bigBtn(h, "↺ Reset session", function () {
      resetSession();
      setScoreUI(null);
      verdict.textContent = session.isRunning()
        ? "Session reset — sit tall and calibrate." : "Session reset.";
      showStats();
    }, "ghost");

    /* ---- no-camera fallback: guided stretch timer (always available) ---- */
    var stretchSelect = styleControl(h.select(STRETCHES.map(function (s) {
      return [s.id, s.name + " (" + s.seconds + "s)"];
    }), STRETCHES[0].id));
    stretchSelect.setAttribute("aria-label", "Choose a stretch");
    var stretchHow = h.note(STRETCHES[0].how);
    var stretchDisplay = bigDisplay(h, fmtClock(STRETCHES[0].seconds));
    stretchDisplay.style.fontSize = "38px";
    var stretchBar = progressBar(h, "Stretch progress");
    var stretchLeft = STRETCHES[0].seconds, stretchTotal = STRETCHES[0].seconds;
    var stretchRunning = false, stretchTimer = null, stretchEndsAt = 0;
    function currentStretch() {
      for (var i = 0; i < STRETCHES.length; i++)
        if (STRETCHES[i].id === stretchSelect.value) return STRETCHES[i];
      return STRETCHES[0];
    }
    function paintStretch() {
      stretchDisplay.textContent = stretchLeft <= 0
        ? "✅ Done — shake it out!" : "⏱ " + fmtClock(stretchLeft);
      stretchBar.set(stretchTotal ? (1 - stretchLeft / stretchTotal) * 100 : 0);
      stretchStartBtn.textContent = stretchRunning ? "⏸ Pause stretch"
        : (stretchLeft < stretchTotal && stretchLeft > 0 ? "▶ Resume stretch" : "▶ Start stretch");
    }
    function stopStretchTimer() {
      stretchRunning = false;
      if (stretchTimer) { clearInterval(stretchTimer); stretchTimer = null; }
    }
    var stretchStartBtn = bigBtn(h, "▶ Start stretch", function () {
      beeper.unlock();
      if (stretchRunning) { stopStretchTimer(); paintStretch(); return; }
      if (stretchLeft <= 0) { stretchLeft = stretchTotal; }
      stretchRunning = true;
      stretchEndsAt = Date.now() + stretchLeft * 1000;
      stretchTimer = setInterval(function () {
        if (!stage.wrap.isConnected) { stopStretchTimer(); return; }
        stretchLeft = Math.max(0, Math.ceil((stretchEndsAt - Date.now()) / 1000));
        if (stretchLeft <= 0) {
          stopStretchTimer();
          beeper.beep(880, 200);
          setTimeout(function () { beeper.beep(1174, 260); }, 240);
          h.toast("Stretch done — nice work!");
        }
        paintStretch();
      }, 250);
      paintStretch();
    });
    var stretchResetBtn = bigBtn(h, "↺ Reset stretch", function () {
      stopStretchTimer();
      stretchTotal = currentStretch().seconds;
      stretchLeft = stretchTotal;
      paintStretch();
    }, "ghost");
    stretchSelect.addEventListener("change", function () {
      stopStretchTimer();
      stretchHow.textContent = currentStretch().how;
      stretchTotal = currentStretch().seconds;
      stretchLeft = stretchTotal;
      paintStretch();
    });

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " The stretch timer below works without a camera."
      : "Press Start camera and allow access. Sit tall, calibrate once, then work — " +
        "the score warns you when you drift into a slouch.";
    showStats();
    paintStretch();

    root.append(
      h.note("A friendly posture nudge while you work: calibrate your good sitting " +
        "posture once, then get a live score and a warning when your head and " +
        "shoulders drift forward or down. A wellness aid, not a medical device — " +
        "it estimates posture from camera landmarks and can be wrong."),
      h.actions(startBtn, stopBtn, calibrateBtn, resetBtn),
      scoreDisplay,
      verdict,
      scoreBar.wrap,
      stage.wrap,
      status,
      stats,
      h.row(h.field("Warning sensitivity", sensitivity), beepToggle.wrap),
      h.el("h3", null, "No camera? Guided stretch timer"),
      h.note("Works with or without the camera — a short stretch every 30–45 minutes " +
        "helps more than any single perfect posture."),
      h.field("Stretch", stretchSelect),
      stretchHow,
      stretchDisplay,
      stretchBar.wrap,
      h.actions(stretchStartBtn, stretchResetBtn),
      h.el("h3", null, "Desk setup tips"),
      legendList(h, [
        "Screen top at about eye level, an arm's length away, so your chin stays level.",
        "Feet flat on the floor, knees near 90°, lower back supported.",
        "Shoulders back and down, elbows near 90° at keyboard height.",
        "Stand up and move every 30–45 minutes; try the 20-20-20 eye break above.",
        "Persistent neck or back pain is a job for a doctor or physio, not an app."
      ]),
      h.note("How it works: pose landmarks (ears, shoulders, hips) are compared with " +
        "your calibrated baseline; head drop, shoulder tilt and leaning toward the " +
        "camera lower the score. Good light and your head + shoulders in frame give " +
        "the steadiest reading. " + PRIVACY_NOTE)
    );
  });

  /* ================= 2. Push-up & Squat Counter ================= */
  /* Joint angle for the chosen exercise, from the side the camera sees
     best (higher landmark visibility). Push-up: shoulder-elbow-wrist.
     Squat: hip-knee-ankle. Returns degrees or null. */
  function exerciseAngle(lm, mode) {
    if (!lm || lm.length < 29) return null;
    var triples = mode === "squat"
      ? [[23, 25, 27], [24, 26, 28]]
      : [[11, 13, 15], [12, 14, 16]];
    var best = null, bestVis = -1;
    triples.forEach(function (t) {
      var ang = angleDeg(lm[t[0]], lm[t[1]], lm[t[2]]);
      if (ang == null) return;
      var vis = 0;
      t.forEach(function (i) {
        vis += isNum(lm[i].visibility) ? lm[i].visibility : 0.5;
      });
      if (vis > bestVis) { bestVis = vis; best = ang; }
    });
    return best;
  }

  R("pushup-squat-counter", function (root, h) {
    var stage = makeStage(h, false, 0.6);
    stage.overlay.style.pointerEvents = "none";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var countDisplay = bigDisplay(h, "0");
    countDisplay.style.fontSize = "84px";
    countDisplay.style.minHeight = "96px";
    var feedback = subDisplay(h, "Choose push-ups or squats, then start the camera — or tap-count below.");
    var depthBar = progressBar(h, "Rep depth");
    var stats = h.resultBox();
    var beeper = makeBeeper();
    var beepToggle = styleCheckbox(h.checkbox("🔔 Beep on each rep", false));
    beepToggle.input.addEventListener("change", function () {
      if (beepToggle.input.checked) { beeper.unlock(); beeper.beep(880, 120); }
    });

    var mode = "pushup";
    var counter = createRepCounter(mode);
    var totalReps = 0, repsInSet = 0, setsDone = 0;
    var smoothedAngle = null, lastAngle = null;
    var lastStatsAt = 0;

    var targetSelect = styleControl(h.select([
      ["5", "5 reps per set"], ["8", "8 reps per set"],
      ["10", "10 reps per set"], ["12", "12 reps per set"],
      ["15", "15 reps per set"], ["20", "20 reps per set"]
    ], "10"));
    targetSelect.setAttribute("aria-label", "Reps per set");
    var weightInput = styleControl(h.input("number", "70", "70"));
    weightInput.min = "30"; weightInput.max = "200"; weightInput.step = "1";
    weightInput.setAttribute("aria-label", "Your weight in kilograms, for the calorie estimate");
    weightInput.style.maxWidth = "130px";
    weightInput.addEventListener("input", showStats);

    function target() { return parseInt(targetSelect.value, 10) || 10; }
    function showStats() {
      var kcal = estimateKcal(mode, totalReps, parseFloat(weightInput.value));
      h.show(stats, h.statsRow([
        ["Exercise", REP_CONFIG[mode].label],
        ["Total reps", String(totalReps)],
        ["This set", repsInSet + " / " + target()],
        ["Sets done", String(setsDone)],
        ["Joint angle", lastAngle == null ? "—" : Math.round(lastAngle) + "°"],
        ["Calories (approx.)", "≈ " + kcal + " kcal"]
      ]));
    }
    function paintCount() {
      countDisplay.textContent = String(totalReps);
      showStats();
    }
    /* Single path for camera-counted and tap-counted reps, so sets and
       totals always agree. */
    function addRep(source, quality) {
      totalReps++;
      repsInSet++;
      if (beepToggle.input.checked) beeper.beep(988, 140);
      if (repsInSet >= target()) {
        setsDone++;
        repsInSet = 0;
        feedback.textContent = "🎉 Set " + setsDone + " complete! Rest, shake it out, " +
          "then go again when ready.";
        if (beepToggle.input.checked) {
          setTimeout(function () { beeper.beep(1318, 220); }, 180);
        }
        h.toast("Set " + setsDone + " complete — nice work!");
      } else if (source === "camera") {
        feedback.textContent = (quality === "deep" ? "💪 Deep rep! "
          : quality === "good" ? "✅ Good rep! " : "✅ Counted — try to go a little deeper. ") +
          repsInSet + " of " + target() + " in this set.";
      } else {
        feedback.textContent = "👆 Tap-counted. " + repsInSet + " of " + target() + " in this set.";
      }
      paintCount();
    }
    function resetAll(keepMode) {
      counter = createRepCounter(mode);
      totalReps = 0; repsInSet = 0; setsDone = 0;
      smoothedAngle = null; lastAngle = null;
      depthBar.set(0);
      paintCount();
      if (!keepMode) feedback.textContent = "Reset. " +
        (session.isRunning() ? depthFeedback(mode, null, "unknown")
          : "Start the camera or tap-count below.");
    }

    function onPoseFrame(lm) {
      var octx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      octx.clearRect(0, 0, W, H);
      var now = Date.now();
      var angle = lm ? exerciseAngle(lm, mode) : null;
      if (angle == null) {
        smoothedAngle = null; lastAngle = null;
        depthBar.set(0);
        feedback.textContent = "🫥 I can't see your whole body — move back so head to " +
          (mode === "squat" ? "feet" : "heels") + " is in frame, side-on to the camera.";
        if (now - lastStatsAt > 500) { lastStatsAt = now; showStats(); }
        return;
      }
      drawSkeleton(octx, lm, POSE_CONNECTIONS, W, H, "rgba(34,211,238,0.95)",
        mode === "squat" ? [23, 24, 25, 26, 27, 28] : [11, 12, 13, 14, 15, 16]);
      smoothedAngle = smoothedAngle == null ? angle
        : smoothedAngle + (angle - smoothedAngle) * 0.4;
      lastAngle = smoothedAngle;
      var before = counter.reps;
      updateRepCounter(counter, smoothedAngle, now);
      /* Depth bar: 180° (straight) = empty, 60° (deep) = full. */
      var depthPct = clamp((180 - smoothedAngle) / 120 * 100, 0, 100);
      depthBar.set(depthPct, counter.phase === "down"
        ? "linear-gradient(90deg,#4ade80,#22d3ee)"
        : "linear-gradient(90deg,#facc15,#fb923c)");
      if (counter.reps > before) {
        addRep("camera", counter.lastQuality);
      } else if (counter.event === "down") {
        feedback.textContent = depthFeedback(mode, smoothedAngle, "down");
      } else if (now - lastStatsAt > 400) {
        /* Refresh coaching text a few times a second, not every frame. */
        if (!/Set \d+ complete/.test(feedback.textContent))
          feedback.textContent = depthFeedback(mode, smoothedAngle, counter.phase) +
            "  (" + Math.round(smoothedAngle) + "°)";
      }
      if (now - lastStatsAt > 500) { lastStatsAt = now; showStats(); }
    }

    var startBtn, stopBtn;
    var session = cameraSession(stage, "pose", {
      onFrame: onPoseFrame,
      onStream: function () { fitStageToVideo(stage); },
      onStatus: function (text) { status.textContent = text; },
      onError: function (e, kind) {
        startBtn.disabled = false; stopBtn.disabled = true;
        stage.overlay.getContext("2d")
          .clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        lastAngle = null; depthBar.set(0);
        feedback.textContent = "Camera off — tap-count below still works.";
        status.textContent = "⚠️ " + (kind === "model"
          ? "Pose tracking stopped (" + ((e && e.message) || "model error") +
            "). Press Start camera to retry, or tap-count below."
          : mediaError(e) + " Tap-count below works without a camera.");
        showStats();
      },
      onGone: function () { /* navigated away: camera already stopped */ }
    });

    startBtn = bigBtn(h, "📷 Start camera", async function () {
      startBtn.disabled = true;
      beeper.unlock();
      try {
        var ok = await session.start();
        if (!ok) { startBtn.disabled = false; return; }
        stopBtn.disabled = false;
        status.textContent = "📷 Camera on — prop the phone side-on, a few steps back, " +
          "so your whole body fits in frame. Your video stays on this device.";
        feedback.textContent = mode === "squat"
          ? "Stand side-on, feet shoulder-width apart — then squat."
          : "Get into push-up position side-on to the camera — then lower down.";
      } catch (e) {
        startBtn.disabled = false; stopBtn.disabled = true;
        status.textContent = "⚠️ " + (e.tfaKind === "model"
          ? modelErrorText(e, "pose") + " Tap-count below works without a camera."
          : mediaError(e) + " No problem — tap-count below instead.");
        feedback.textContent = "No camera? Tap the big +1 button for each rep.";
      }
    });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () {
      session.stop();
      startBtn.disabled = false; stopBtn.disabled = true;
      stage.overlay.getContext("2d")
        .clearRect(0, 0, stage.overlay.width, stage.overlay.height);
      lastAngle = null; smoothedAngle = null; depthBar.set(0);
      feedback.textContent = "Camera stopped — your count is kept. Tap-count or restart any time.";
      status.textContent = "Camera stopped. Nothing was recorded or uploaded.";
      showStats();
    }, "ghost");
    stopBtn.disabled = true;

    /* Exercise switch (resets the count so sets stay meaningful). */
    var pushupBtn = bigBtn(h, "💪 Push-ups", function () { setMode("pushup"); });
    var squatBtn = bigBtn(h, "🦵 Squats", function () { setMode("squat"); }, "ghost");
    function setMode(next) {
      if (next === mode) return;
      mode = next;
      pushupBtn.className = "btn " + (mode === "pushup" ? "primary" : "ghost");
      squatBtn.className = "btn " + (mode === "squat" ? "primary" : "ghost");
      pushupBtn.setAttribute("aria-pressed", mode === "pushup" ? "true" : "false");
      squatBtn.setAttribute("aria-pressed", mode === "squat" ? "true" : "false");
      resetAll(true);
      feedback.textContent = REP_CONFIG[mode].label + " selected. " +
        (session.isRunning()
          ? (mode === "squat" ? "Stand side-on and squat." : "Push-up position, side-on — lower down.")
          : "Start the camera or tap-count below.");
      showFormTips();
    }
    pushupBtn.setAttribute("aria-pressed", "true");
    squatBtn.setAttribute("aria-pressed", "false");

    var resetBtn = bigBtn(h, "↺ Reset count", function () { resetAll(false); }, "ghost");

    /* ---- no-camera fallback: tap-to-count + rest timer ---- */
    var tapBtn = bigBtn(h, "👆 +1 rep (tap count)", function () {
      beeper.unlock();
      addRep("tap", null);
    });
    tapBtn.style.minHeight = "72px";
    tapBtn.style.fontSize = "20px";
    tapBtn.style.flex = "1 1 220px";
    var undoBtn = bigBtn(h, "−1 Undo rep", function () {
      if (!totalReps) { h.toast("Nothing to undo yet."); return; }
      totalReps--;
      if (repsInSet > 0) repsInSet--;
      else if (setsDone > 0) { setsDone--; repsInSet = target() - 1; }
      feedback.textContent = "Undone. " + repsInSet + " of " + target() + " in this set.";
      paintCount();
    }, "ghost");

    var restDisplay = subDisplay(h, "");
    var restTimer = null, restEndsAt = 0;
    var restBtn = bigBtn(h, "⏱ Start 60s rest", function () {
      beeper.unlock();
      if (restTimer) {
        clearInterval(restTimer); restTimer = null;
        restDisplay.textContent = "";
        restBtn.textContent = "⏱ Start 60s rest";
        return;
      }
      restEndsAt = Date.now() + 60000;
      restBtn.textContent = "⏹ Cancel rest";
      restDisplay.textContent = "😮‍💨 Rest: 1:00 — breathe, shake it out.";
      restTimer = setInterval(function () {
        if (!stage.wrap.isConnected) { clearInterval(restTimer); restTimer = null; return; }
        var left = Math.ceil((restEndsAt - Date.now()) / 1000);
        if (left <= 0) {
          clearInterval(restTimer); restTimer = null;
          restBtn.textContent = "⏱ Start 60s rest";
          restDisplay.textContent = "🔔 Rest over — next set when you're ready!";
          beeper.beep(880, 200);
          setTimeout(function () { beeper.beep(1174, 260); }, 240);
        } else {
          restDisplay.textContent = "😮‍💨 Rest: " + fmtClock(left) + " — breathe, shake it out.";
        }
      }, 250);
    }, "ghost");

    var formTips = h.el("div");
    function showFormTips() {
      formTips.innerHTML = "";
      var title = h.el("h3", null, mode === "squat" ? "Squat form tips" : "Push-up form tips");
      formTips.appendChild(title);
      formTips.appendChild(legendList(h, mode === "squat" ? [
        "Feet about shoulder-width, toes slightly out; whole foot stays planted.",
        "Sit hips back and down like into a chair; chest up, back flat.",
        "Knees track over toes — don't let them cave inward.",
        "Go as deep as comfortable (thighs near parallel is plenty), then drive through your heels to stand."
      ] : [
        "Hands under shoulders, body in one straight line from head to heels.",
        "Lower until elbows bend to about 90° (upper arms near parallel to the floor).",
        "Keep elbows about 45° from your body, not flared straight out.",
        "Too hard? Drop to your knees or do wall push-ups — good form beats big numbers."
      ]));
    }
    showFormTips();

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " Tap-count below works without a camera."
      : "Press Start camera, prop the phone side-on a few steps back, and exercise — " +
        "reps are counted from your joint angles. Or tap-count below, no camera needed.";
    paintCount();

    root.append(
      h.note("Counts your push-ups or squats from camera pose tracking, with depth " +
        "feedback, sets and a rough calorie estimate. Everything runs on your device."),
      h.actions(pushupBtn, squatBtn),
      h.actions(startBtn, stopBtn, resetBtn),
      countDisplay,
      feedback,
      depthBar.wrap,
      stage.wrap,
      status,
      stats,
      h.row(h.field("Set size", targetSelect),
        h.field("Your weight (kg, for calories)", weightInput),
        beepToggle.wrap),
      h.el("h3", null, "No camera? Tap to count"),
      h.actions(tapBtn, undoBtn, restBtn),
      restDisplay,
      formTips,
      h.note("Safety: warm up first, use a form you can control, and stop if you feel " +
        "sharp pain, dizziness or chest pain. This is a counter, not a coach or a " +
        "medical device — depth feedback is an estimate from camera landmarks. " +
        "Calories are approximate (they vary with body weight, depth and speed). " +
        PRIVACY_NOTE)
    );
  });

  /* ================= 3. 3D Shape Painter ================= */
  var SHAPE_TYPES = ["cube", "sphere", "pyramid", "torus"];
  var SHAPE_NAMES = { cube: "Cube", sphere: "Sphere", pyramid: "Pyramid", torus: "Torus" };
  var SHAPE_COLORS = ["#22d3ee", "#f472b6", "#facc15", "#4ade80",
    "#a78bfa", "#fb923c", "#f87171", "#38bdf8"];
  var SHAPE_COLOR_NAMES = ["Cyan", "Pink", "Yellow", "Green",
    "Violet", "Orange", "Red", "Sky blue"];

  /* Unit meshes (roughly radius 1) for the faceted shapes. */
  function cubeMesh() {
    var faces = [
      [0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7],
      [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]
    ];
    /* Front face (z=+0.78) verts 0-3, back face (z=-0.78) verts 4-7. */
    var v = [
      { x: -0.78, y: -0.78, z: 0.78 }, { x: 0.78, y: -0.78, z: 0.78 },
      { x: 0.78, y: 0.78, z: 0.78 }, { x: -0.78, y: 0.78, z: 0.78 },
      { x: -0.78, y: -0.78, z: -0.78 }, { x: 0.78, y: -0.78, z: -0.78 },
      { x: 0.78, y: 0.78, z: -0.78 }, { x: -0.78, y: 0.78, z: -0.78 }
    ];
    return { verts: v, faces: faces };
  }
  function pyramidMesh() {
    return {
      verts: [
        { x: 0, y: -1.05, z: 0 },
        { x: -0.9, y: 0.72, z: 0.9 }, { x: 0.9, y: 0.72, z: 0.9 },
        { x: 0.9, y: 0.72, z: -0.9 }, { x: -0.9, y: 0.72, z: -0.9 }
      ],
      faces: [[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4], [1, 2, 3, 4]]
    };
  }
  function torusMesh() {
    var verts = [], faces = [], ring = 26, tube = 13, R = 0.68, r = 0.34;
    for (var i = 0; i < ring; i++) {
      var u = i / ring * Math.PI * 2;
      for (var j = 0; j < tube; j++) {
        var v = j / tube * Math.PI * 2;
        verts.push({
          x: (R + r * Math.cos(v)) * Math.cos(u),
          y: (R + r * Math.cos(v)) * Math.sin(u),
          z: r * Math.sin(v)
        });
      }
    }
    for (var a = 0; a < ring; a++) {
      for (var b = 0; b < tube; b++) {
        var a2 = (a + 1) % ring, b2 = (b + 1) % tube;
        faces.push([a * tube + b, a2 * tube + b, a2 * tube + b2, a * tube + b2]);
      }
    }
    return { verts: verts, faces: faces };
  }
  var MESHES = { cube: cubeMesh(), pyramid: pyramidMesh(), torus: torusMesh() };

  R("shape-painter-3d", function (root, h) {
    var stage = makeStage(h, true, 0.35);
    var dctx = stage.drawing.getContext("2d");
    var octx = stage.overlay.getContext("2d");
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var modeLabel = subDisplay(h, "Drag shapes with mouse/touch, or start the camera and use your hand.");
    modeLabel.style.fontSize = "20px";
    modeLabel.style.fontWeight = "700";

    /* Shape positions/sizes are fractions of canvas width/height so the
       scene survives stage resizes (camera aspect, rotation, export). */
    var spawnCount = 0;
    function makeShape(type, x, y, size, colorIndex) {
      return {
        type: type, x: x, y: y, size: size,
        colorIndex: colorIndex % SHAPE_COLORS.length,
        rotX: -0.45, rotY: 0.6, rotZ: 0
      };
    }
    var shapes = [
      makeShape("cube", 0.36, 0.52, 0.155, 0),
      makeShape("sphere", 0.64, 0.52, 0.135, 1)
    ];
    shapes[1].rotX = 0.25; shapes[1].rotY = -0.5;
    var selected = shapes[0];
    var autoSpin = styleCheckbox(h.checkbox("✨ Gentle auto-spin", !reducedMotion()));

    /* ---------- rendering ---------- */
    function drawBackground(ctx, W, H) {
      var grad = ctx.createRadialGradient(W / 2, 0, 60, W / 2, H / 2, W * 0.85);
      grad.addColorStop(0, "#243b63");
      grad.addColorStop(0.55, "#141c38");
      grad.addColorStop(1, "#0b1020");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      var step = Math.max(36, W / 22);
      for (var gx = step / 2; gx < W; gx += step)
        for (var gy = step / 2; gy < H; gy += step) {
          ctx.beginPath();
          ctx.arc(gx, gy, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
    }
    function drawMeshShape(ctx, shape, cx, cy, sizePx) {
      var mesh = MESHES[shape.type];
      var base = SHAPE_COLORS[shape.colorIndex];
      var projected = mesh.verts.map(function (v) {
        var r = rotatePoint(v, shape.rotX, shape.rotY, shape.rotZ);
        var p = 5 / (5 - r.z); /* perspective: nearer = bigger */
        return { x: cx + r.x * sizePx * p, y: cy + r.y * sizePx * p, z: r.z, r: r };
      });
      var faces = mesh.faces.map(function (face) {
        var zSum = 0;
        face.forEach(function (i) { zSum += projected[i].z; });
        /* Face normal from the first three rotated verts, for shading. */
        var a = projected[face[0]].r, b = projected[face[1]].r, c = projected[face[2]].r;
        var ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
        var vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
        var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        /* Light from upper-left-front. abs() keeps stylised shading
           correct regardless of face winding. */
        var dot = Math.abs((nx / nl) * -0.45 + (ny / nl) * -0.65 + (nz / nl) * 0.62);
        return { face: face, z: zSum / face.length, shade: 0.42 + 0.78 * dot };
      });
      faces.sort(function (f1, f2) { return f1.z - f2.z; }); /* painter's algorithm */
      ctx.save();
      ctx.lineJoin = "round";
      faces.forEach(function (f) {
        ctx.beginPath();
        f.face.forEach(function (vi, k) {
          var p = projected[vi];
          if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
        ctx.fillStyle = shadeColor(base, f.shade);
        ctx.shadowColor = base;
        ctx.shadowBlur = reducedMotion() ? 0 : sizePx * 0.10;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = Math.max(1, sizePx / 90);
        ctx.stroke();
      });
      ctx.restore();
    }
    function drawSphere(ctx, shape, cx, cy, sizePx) {
      var base = SHAPE_COLORS[shape.colorIndex];
      var r = sizePx * 0.98;
      /* Highlight travels with rotation, selling the 3D turn. */
      var hx = cx + Math.sin(shape.rotY) * r * 0.45 - r * 0.25;
      var hy = cy + Math.sin(shape.rotX) * r * 0.45 - r * 0.35;
      ctx.save();
      var grad = ctx.createRadialGradient(hx, hy, r * 0.08, cx, cy, r * 1.15);
      grad.addColorStop(0, shadeColor(base, 1.65));
      grad.addColorStop(0.45, shadeColor(base, 1.0));
      grad.addColorStop(1, shadeColor(base, 0.32));
      ctx.shadowColor = base;
      ctx.shadowBlur = reducedMotion() ? 0 : sizePx * 0.16;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      /* Latitude/longitude rings that squash as the sphere pitches. */
      ctx.clip();
      ctx.strokeStyle = "rgba(255,255,255,0.4)";
      ctx.lineWidth = Math.max(1, sizePx / 80);
      [-0.55, 0, 0.55].forEach(function (f) {
        ctx.beginPath();
        ctx.ellipse(cx, cy + f * r, r * Math.sqrt(1 - f * f),
          Math.max(2, r * 0.32 * Math.abs(Math.cos(shape.rotX))), 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      [-0.55, 0, 0.55].forEach(function (f) {
        ctx.beginPath();
        ctx.ellipse(cx + f * r, cy, Math.max(2, r * 0.32 * Math.abs(Math.cos(shape.rotY))),
          r * Math.sqrt(1 - f * f), 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.beginPath();
      ctx.arc(hx, hy, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    function renderScene(ctx, W, H, forExport) {
      drawBackground(ctx, W, H);
      shapes.forEach(function (shape) {
        var cx = shape.x * W, cy = shape.y * H, sizePx = shape.size * W;
        /* Soft floor shadow under each shape. */
        ctx.save();
        ctx.fillStyle = "rgba(0,0,0,0.38)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + sizePx * 1.18, sizePx * 0.95, sizePx * 0.20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (shape.type === "sphere") drawSphere(ctx, shape, cx, cy, sizePx);
        else drawMeshShape(ctx, shape, cx, cy, sizePx);
        if (!forExport && shape === selected) {
          ctx.save();
          ctx.strokeStyle = "rgba(255,255,255,0.85)";
          ctx.lineWidth = 2.5;
          ctx.setLineDash([9, 7]);
          ctx.beginPath();
          ctx.arc(cx, cy, sizePx * 1.28, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "#ffffff";
          ctx.font = "700 " + Math.max(15, W / 52) + "px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(SHAPE_NAMES[shape.type] + " · " +
            SHAPE_COLOR_NAMES[shape.colorIndex], cx, cy + sizePx * 1.28 + 26);
          ctx.restore();
        }
      });
    }
    var rafId = null, everConnected = false, lastTick = 0;
    function renderLoop(now) {
      if (stage.wrap.isConnected) everConnected = true;
      else if (everConnected) { rafId = null; return; } /* navigated away */
      var dt = lastTick ? Math.min(0.05, (now - lastTick) / 1000) : 0;
      lastTick = now;
      if (autoSpin.input.checked && !dragging && !handPinching) {
        shapes.forEach(function (s) {
          s.rotY += dt * (s === selected ? 0.55 : 0.32);
          s.rotX += Math.sin(now / 1600 + s.x * 6) * dt * 0.10;
        });
      }
      renderScene(dctx, stage.drawing.width, stage.drawing.height, false);
      rafId = requestAnimationFrame(renderLoop);
    }

    /* ---------- shape actions (buttons = keyboard/touch path) ---------- */
    var sizeSlider = h.range(60, 300, 155, 5);
    sizeSlider.style.minHeight = "52px";
    sizeSlider.style.flex = "1 1 180px";
    sizeSlider.setAttribute("aria-label", "Selected shape size");
    sizeSlider.addEventListener("input", function () {
      if (selected) selected.size = (+sizeSlider.value) / 1000;
    });
    function syncSizeSlider() {
      if (selected) sizeSlider.value = String(Math.round(selected.size * 1000));
    }
    function announce() {
      if (!selected) { modeLabel.textContent = "No shapes — press Add shape."; return; }
      modeLabel.textContent = "✨ " + SHAPE_NAMES[selected.type] + " · " +
        SHAPE_COLOR_NAMES[selected.colorIndex] + " selected (" + shapes.length +
        (shapes.length === 1 ? " shape" : " shapes") + ")";
      syncSizeSlider();
    }
    function addShape() {
      if (shapes.length >= 12) {
        h.toast("That's 12 shapes — delete one before adding more.", true);
        return;
      }
      spawnCount++;
      var type = SHAPE_TYPES[spawnCount % SHAPE_TYPES.length];
      var x = 0.24 + (spawnCount % 4) * 0.17;
      var y = 0.36 + (spawnCount % 3) * 0.16;
      var shape = makeShape(type, x, y, 0.14, spawnCount + 2);
      shapes.push(shape);
      selected = shape;
      announce();
      h.toast("Added a " + SHAPE_COLOR_NAMES[shape.colorIndex].toLowerCase() +
        " " + SHAPE_NAMES[type].toLowerCase());
    }
    function cycleShapeType() {
      if (!selected) { addShape(); return; }
      var i = SHAPE_TYPES.indexOf(selected.type);
      selected.type = SHAPE_TYPES[(i + 1) % SHAPE_TYPES.length];
      announce();
    }
    function cycleColour() {
      if (!selected) { addShape(); return; }
      selected.colorIndex = (selected.colorIndex + 1) % SHAPE_COLORS.length;
      announce();
    }

    /* ---------- mouse / touch (fully usable without a camera) ---------- */
    var dragging = null;      /* {shape, dx, dy} moving, or {rotate:true, x, y} */
    function pointerNorm(e) {
      var b = stage.overlay.getBoundingClientRect();
      return {
        x: clamp((e.clientX - b.left) / b.width, 0, 1),
        y: clamp((e.clientY - b.top) / b.height, 0, 1),
        px: (e.clientX - b.left) / b.width * stage.overlay.width,
        py: (e.clientY - b.top) / b.height * stage.overlay.height
      };
    }
    function shapeAt(p) {
      var W = stage.overlay.width, H = stage.overlay.height;
      for (var i = shapes.length - 1; i >= 0; i--) {
        var s = shapes[i];
        var dx = p.px - s.x * W, dy = p.py - s.y * H;
        if (Math.sqrt(dx * dx + dy * dy) <= s.size * W * 1.25) return s;
      }
      return null;
    }
    stage.overlay.style.cursor = "grab";
    stage.overlay.tabIndex = 0;
    stage.overlay.setAttribute("aria-label",
      "3D shape canvas. Drag a shape to move it, drag empty space to rotate the " +
      "selected shape, scroll to resize. Arrow keys move the selected shape; " +
      "bracket keys rotate it. Buttons below do everything too.");
    stage.overlay.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { stage.overlay.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      var p = pointerNorm(e);
      var hit = shapeAt(p);
      if (hit) {
        selected = hit;
        dragging = { shape: hit, dx: hit.x - p.x, dy: hit.y - p.y };
        announce();
      } else {
        dragging = { rotate: true, x: p.px, y: p.py };
      }
      stage.overlay.style.cursor = "grabbing";
    });
    stage.overlay.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      e.preventDefault();
      var p = pointerNorm(e);
      if (dragging.shape) {
        dragging.shape.x = clamp(p.x + dragging.dx, 0.05, 0.95);
        dragging.shape.y = clamp(p.y + dragging.dy, 0.08, 0.92);
      } else if (dragging.rotate && selected) {
        selected.rotY += (p.px - dragging.x) * 0.012;
        selected.rotX = clamp(selected.rotX + (p.py - dragging.y) * 0.012, -1.5, 1.5);
        dragging.x = p.px; dragging.y = p.py;
      }
    });
    function endDrag() {
      dragging = null;
      stage.overlay.style.cursor = "grab";
    }
    stage.overlay.addEventListener("pointerup", endDrag);
    stage.overlay.addEventListener("pointercancel", endDrag);
    stage.overlay.addEventListener("wheel", function (e) {
      if (!selected) return;
      e.preventDefault();
      selected.size = clamp(selected.size * (e.deltaY < 0 ? 1.08 : 0.93), 0.05, 0.32);
      syncSizeSlider();
    }, { passive: false });
    stage.overlay.addEventListener("keydown", function (e) {
      if (!selected) return;
      var step = e.shiftKey ? 0.04 : 0.015, used = true;
      if (e.key === "ArrowLeft") selected.x = clamp(selected.x - step, 0.05, 0.95);
      else if (e.key === "ArrowRight") selected.x = clamp(selected.x + step, 0.05, 0.95);
      else if (e.key === "ArrowUp") selected.y = clamp(selected.y - step, 0.08, 0.92);
      else if (e.key === "ArrowDown") selected.y = clamp(selected.y + step, 0.08, 0.92);
      else if (e.key === "[") selected.rotY -= 0.18;
      else if (e.key === "]") selected.rotY += 0.18;
      else if (e.key === "+" || e.key === "=") selected.size = clamp(selected.size * 1.1, 0.05, 0.32);
      else if (e.key === "-") selected.size = clamp(selected.size * 0.9, 0.05, 0.32);
      else used = false;
      if (used) { e.preventDefault(); syncSizeSlider(); }
    });

    /* ---------- hand control ---------- */
    var committed = "unknown", candidate = "unknown", candidateFrames = 0;
    var handPinching = false, grabbed = null, pinchSmooth = null;
    var lastCycleAt = 0;
    function commitGesture(raw, lm) {
      if (committed === "pinch" && raw !== "pinch" && lm &&
          pinchRatio(lm) < PINCH_RATIO + 0.14 &&
          raw !== "fist" && raw !== "open-palm" && raw !== "peace") raw = "pinch";
      if (raw === candidate) candidateFrames++;
      else { candidate = raw; candidateFrames = 1; }
      var needed = raw === "pinch" ? 2 : 3;
      var entered = null;
      if (candidateFrames >= needed && committed !== candidate) {
        committed = candidate;
        entered = committed;
      }
      return entered;
    }
    function onHandFrame(lm) {
      var W = stage.overlay.width, H = stage.overlay.height;
      octx.clearRect(0, 0, W, H);
      if (!lm) {
        commitGesture("unknown", null);
        handPinching = false; grabbed = null; pinchSmooth = null;
        if (session.isRunning())
          modeLabel.textContent = "✋ Show your hand — pinch a shape to grab it";
        return;
      }
      drawSkeleton(octx, lm, HAND_CONNECTIONS, W, H, "rgba(34,211,238,0.85)", [4, 8]);
      var entered = commitGesture(classifyGesture(lm), lm);
      var now = Date.now();
      /* Mirrored hand centre + pinch point, in normalised stage coords. */
      var centre = { x: 1 - lm[9].x, y: lm[9].y };
      var pinchPoint = { x: 1 - (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 };
      /* Hand tilt: wrist (0) -> middle knuckle (9); upright hand = no roll. */
      var tilt = Math.atan2(lm[9].y - lm[0].y, (1 - lm[9].x) - (1 - lm[0].x)) + Math.PI / 2;
      if (tilt > Math.PI) tilt -= Math.PI * 2;

      if (entered === "peace" && now - lastCycleAt > 900) {
        lastCycleAt = now;
        cycleShapeType();
        modeLabel.textContent = "✌️ Peace — shape is now a " +
          SHAPE_NAMES[selected.type].toLowerCase();
      } else if (entered === "open-palm" && now - lastCycleAt > 900) {
        lastCycleAt = now;
        cycleColour();
        modeLabel.textContent = "🖐️ Open palm — colour is now " +
          SHAPE_COLOR_NAMES[selected.colorIndex].toLowerCase();
      }

      if (committed === "pinch") {
        if (!handPinching) {
          handPinching = true;
          pinchSmooth = pinchPoint;
          var hit = shapeAt({
            px: pinchPoint.x * W, py: pinchPoint.y * H
          });
          grabbed = hit || selected;
          if (grabbed) selected = grabbed;
          announce();
        }
        pinchSmooth = {
          x: pinchSmooth.x + (pinchPoint.x - pinchSmooth.x) * 0.45,
          y: pinchSmooth.y + (pinchPoint.y - pinchSmooth.y) * 0.45
        };
        if (grabbed) {
          grabbed.x = clamp(pinchSmooth.x, 0.05, 0.95);
          grabbed.y = clamp(pinchSmooth.y, 0.08, 0.92);
          grabbed.rotZ = clamp(tilt, -1.2, 1.2);
        }
        modeLabel.textContent = "🤏 Pinching — moving the " +
          (grabbed ? SHAPE_NAMES[grabbed.type].toLowerCase() : "shape") +
          ". Tilt your hand to roll it.";
      } else {
        handPinching = false; grabbed = null; pinchSmooth = null;
        if (selected && committed !== "unknown" && committed !== "fist") {
          /* Hand position steers the turn: left/right = yaw, up/down = pitch. */
          var targetY = (centre.x - 0.5) * 2.6;
          var targetX = clamp((centre.y - 0.5) * 2.0, -1.3, 1.3);
          selected.rotY += (targetY - selected.rotY) * 0.08;
          selected.rotX += (targetX - selected.rotX) * 0.08;
          selected.rotZ += (clamp(tilt, -1.2, 1.2) - selected.rotZ) * 0.08;
          if (committed === "pointing" || committed === "thumbs-up")
            modeLabel.textContent = "🖐️ Move your hand around to rotate the " +
              SHAPE_NAMES[selected.type].toLowerCase() + " — pinch to grab it";
        } else if (committed === "fist") {
          modeLabel.textContent = "✊ Fist — holding still";
        }
      }
      /* Pinch cursor. */
      octx.save();
      octx.strokeStyle = committed === "pinch" ? "#4ade80" : "rgba(255,255,255,0.9)";
      octx.lineWidth = 3;
      octx.beginPath();
      octx.arc(pinchPoint.x * W, pinchPoint.y * H,
        committed === "pinch" ? 16 : 11, 0, Math.PI * 2);
      octx.stroke();
      octx.restore();
    }

    var startBtn, stopBtn;
    var session = cameraSession(stage, "hand", {
      onFrame: onHandFrame,
      onStream: function () { fitStageToVideo(stage); },
      onStatus: function (text) { status.textContent = text; },
      onError: function (e, kind) {
        startBtn.disabled = false; stopBtn.disabled = true;
        octx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        committed = "unknown"; candidate = "unknown"; candidateFrames = 0;
        handPinching = false; grabbed = null;
        announce();
        status.textContent = "⚠️ " + (kind === "model"
          ? "Hand tracking stopped (" + ((e && e.message) || "model error") +
            "). Mouse/touch still works fully — press Start camera to retry."
          : mediaError(e) + " Mouse/touch still works fully.");
      },
      onGone: function () { /* navigated away: camera already stopped */ }
    });

    startBtn = bigBtn(h, "📷 Start camera", async function () {
      startBtn.disabled = true;
      try {
        var ok = await session.start();
        if (!ok) { startBtn.disabled = false; return; }
        stopBtn.disabled = false;
        status.textContent = "📷 Camera on — pinch to grab a shape, peace sign changes " +
          "the shape, open palm changes the colour. Your video stays on this device.";
        modeLabel.textContent = "✋ Show your hand — pinch a shape to grab it";
      } catch (e) {
        startBtn.disabled = false; stopBtn.disabled = true;
        octx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        status.textContent = "⚠️ " + (e.tfaKind === "model"
          ? modelErrorText(e, "hand") + " Mouse/touch works fully without a camera."
          : mediaError(e) + " No problem — mouse/touch below works fully.");
        announce();
      }
    });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () {
      session.stop();
      startBtn.disabled = false; stopBtn.disabled = true;
      octx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
      committed = "unknown"; candidate = "unknown"; candidateFrames = 0;
      handPinching = false; grabbed = null;
      status.textContent = "Camera stopped. Nothing was recorded or uploaded. " +
        "Keep arranging shapes with mouse/touch, or save your scene.";
      announce();
    }, "ghost");
    stopBtn.disabled = true;

    var addBtn = bigBtn(h, "➕ Add shape", addShape);
    var cycleShapeBtn = bigBtn(h, "🔀 Change shape", cycleShapeType, "ghost");
    var colourBtn = bigBtn(h, "🎨 Change colour", cycleColour, "ghost");
    var deleteBtn = bigBtn(h, "🗑 Delete selected", function () {
      if (!selected) { h.toast("No shape selected."); return; }
      shapes = shapes.filter(function (s) { return s !== selected; });
      selected = shapes.length ? shapes[shapes.length - 1] : null;
      announce();
      h.toast(selected ? "Deleted — " + shapes.length + " shape(s) left."
        : "All shapes deleted. Press Add shape to start again.");
    }, "ghost");
    var clearBtn = bigBtn(h, "🧹 Clear all", function () {
      shapes = [];
      selected = null;
      announce();
    }, "ghost");
    var saveBtn = bigBtn(h, "⬇ Save PNG", async function () {
      if (!shapes.length) { h.toast("Add a shape first, then save.", true); return; }
      var out = h.canvas(1280, 960);
      renderScene(out.getContext("2d"), 1280, 960, true);
      var blob = await h.canvasBlob(out);
      h.download(blob, "shape-painter-3d.png");
      h.toast("Saved shape-painter-3d.png");
    });

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " Mouse/touch works fully without a camera."
      : "Press Start camera and allow access to move shapes with your hand — or " +
        "just drag them with mouse/touch right away, no camera needed.";
    announce();

    root.append(
      h.note("Spawn shiny 3D shapes — cube, sphere, pyramid and torus — and arrange " +
        "them with your hand, mouse or touch. Save your scene as a PNG."),
      h.actions(startBtn, stopBtn),
      modeLabel,
      stage.wrap,
      status,
      h.actions(addBtn, cycleShapeBtn, colourBtn, deleteBtn, clearBtn, saveBtn),
      h.row(h.field("Selected shape size", sizeSlider), autoSpin.wrap),
      h.el("h3", null, "Gesture guide"),
      legendList(h, [
        "🤏 Pinch (thumb + index together) — grab the nearest shape and move it; tilt your hand to roll it.",
        "🖐️ Move your open hand around — the selected shape turns to follow (left/right and up/down).",
        "✌️ Peace sign — change the selected shape (cube → sphere → pyramid → torus).",
        "🖐️ Open palm (show it fresh) — change the selected shape's colour.",
        "✊ Fist — hold still.",
        "No camera? Drag a shape to move it, drag empty space to rotate, scroll or use the slider to resize, arrow keys move and [ ] rotate the selected shape."
      ]),
      h.note("Tips: good light on your hand helps tracking; keep your whole hand in " +
        "frame, about an arm's length away. Shapes are drawn with real 3D rotation, " +
        "perspective and shading on the canvas. " + PRIVACY_NOTE)
    );
    rafId = requestAnimationFrame(renderLoop);
  });
})();
