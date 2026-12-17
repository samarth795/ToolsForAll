/* ToolsForAll — Batch 6 camera games (Daily & Fun):
   Hand Fruit Ninja, Bubble Pop, Air Drum Kit, Gesture DJ.
   Local only: no token, no API key, no server inference, no uploads.
   The MediaPipe hand model is downloaded once (pinned CDN, only when the
   visitor presses Start camera on one of these pages) and runs entirely
   on the visitor's device. Camera video stays on the device and is never
   uploaded, recorded or stored. Every game also works fully with mouse,
   touch and (for drums) keyboard, with no camera at all. All sounds are
   synthesised with WebAudio — there are no audio files. */
(function () {
  "use strict";

  var G = (typeof window !== "undefined") ? window
    : (typeof globalThis !== "undefined" ? globalThis : {});
  var R = (G.TFA && typeof G.TFA.register === "function")
    ? G.TFA.register : function () { /* headless test: logic still exposed */ };

  /* Pinned on-device model assets (loaded on demand, these pages only).
     Same pins as batch5-camera.js / batch5-camera2.js. */
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
  var HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

  /* =====================================================================
     Pure logic (no DOM, no camera, no audio) — exposed as
     window.TFABatch6Camera so it can be unit-tested headlessly.
     Coordinates are canvas pixels unless a name says otherwise.
     ===================================================================== */
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  /* Shortest distance from point p to segment a-b. */
  function segPointDist(a, b, p) {
    var vx = b.x - a.x, vy = b.y - a.y;
    var len2 = vx * vx + vy * vy;
    var t = len2 ? ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2 : 0;
    t = clamp(t, 0, 1);
    var dx = p.x - (a.x + vx * t), dy = p.y - (a.y + vy * t);
    return Math.sqrt(dx * dx + dy * dy);
  }
  /* Does the swipe segment a-b pass through circle (c, r)? */
  function segCircleHit(a, b, c, r) { return segPointDist(a, b, c) <= r; }
  function pointInCircle(p, c, r) { return dist(p, c) <= r; }

  /* Combo: slicing several fruit in quick succession earns bonus points.
     combo = fruit sliced inside the current combo window (1 = no combo). */
  function comboBonus(combo) {
    if (!combo || combo < 3) return 0;
    return (combo - 2) * 2; /* 3 in a row +2, 4 → +4, 5 → +6 … */
  }
  /* Bubble value: small bubbles are harder, golden ones are a treat. */
  function bubbleScore(radius, golden) {
    if (golden) return 5;
    if (radius < 26) return 3;
    if (radius < 40) return 2;
    return 1;
  }
  /* Drum pads are rectangles {id,x,y,w,h} in normalised 0..1 space. */
  function drumPadAt(pads, nx, ny) {
    for (var i = 0; i < pads.length; i++) {
      var p = pads[i];
      if (nx >= p.x && nx <= p.x + p.w && ny >= p.y && ny <= p.y + p.h) return p;
    }
    return null;
  }
  /* A hand drum hit = fingertip newly inside the pad AND moving down
     (or moving fast in any direction, for sideways swipes) — merely
     resting a finger on a pad must not machine-gun it.
     vy / speed are in normalised stage-heights per second. */
  function isDrumHit(wasInside, vy, speed) {
    if (wasInside) return false;
    return vy > 0.55 || speed > 1.6;
  }
  /* Gesture DJ mappings. Hand height: ny 0 = top of frame (bright),
     1 = bottom (muffled). Cutoff is exponential, like real filter knobs. */
  function cutoffFromHeight(ny) {
    var t = 1 - clamp(ny, 0, 1);
    return Math.round(180 * Math.pow(9000 / 180, t));
  }
  function heightFromCutoff(hz) {
    var t = Math.log(clamp(hz, 180, 9000) / 180) / Math.log(9000 / 180);
    return 1 - t;
  }
  /* Hand x (mirrored selfie view, 0 = left edge) → tempo. */
  function tempoFromX(nx) { return Math.round(84 + clamp(nx, 0, 1) * 60); } /* 84–144 BPM */
  function xFromTempo(bpm) { return clamp((bpm - 84) / 60, 0, 1); }
  /* Pinch = thumb tip (4) close to index tip (8), scaled by hand size
     (wrist 0 → middle knuckle 9) so distance from camera doesn't matter. */
  function pinchRatio(lm) {
    if (!lm || lm.length < 21 || !lm[0] || !lm[4] || !lm[8] || !lm[9]) return Infinity;
    var size = dist(lm[0], lm[9]);
    if (!size) return Infinity;
    return dist(lm[4], lm[8]) / size;
  }
  function isPinch(lm) { return pinchRatio(lm) < 0.36; }
  /* MIDI note → frequency (A4 = 69 = 440 Hz). */
  function noteFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
  /* One physics step for a tossed fruit / rising bubble (mutates obj). */
  function stepBody(obj, dt, gravity) {
    obj.vy += gravity * dt;
    obj.x += obj.vx * dt;
    obj.y += obj.vy * dt;
    obj.rot = (obj.rot || 0) + (obj.vr || 0) * dt;
    return obj;
  }

  G.TFABatch6Camera = {
    clamp: clamp, lerp: lerp, dist: dist,
    segPointDist: segPointDist, segCircleHit: segCircleHit,
    pointInCircle: pointInCircle, comboBonus: comboBonus,
    bubbleScore: bubbleScore, drumPadAt: drumPadAt, isDrumHit: isDrumHit,
    cutoffFromHeight: cutoffFromHeight, heightFromCutoff: heightFromCutoff,
    tempoFromX: tempoFromX, xFromTempo: xFromTempo,
    pinchRatio: pinchRatio, isPinch: isPinch,
    noteFreq: noteFreq, stepBody: stepBody
  };

  /* ================= shared plumbing (batch5 pattern) ================= */
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function reducedMotion() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
    catch (e) { return false; }
  }
  function mediaError(e) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError"))
      return "Camera permission was denied. Click the camera icon in your browser's address bar, allow access for this site, then press Start camera again.";
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError"))
      return "No camera was found on this device. Plug one in (or check it is not disabled) and press Start camera again.";
    if (e && e.name === "NotReadableError")
      return "Your camera is busy — another app or tab may be using it. Close that and press Start camera again.";
    return "Could not start the camera" + (e && e.message ? ": " + e.message : ".");
  }
  function cameraUnavailableReason() {
    if (typeof window !== "undefined" && window.isSecureContext === false)
      return "Camera access needs a secure page (HTTPS or localhost). This page is not in a secure context, so the browser will not share the camera here.";
    if (typeof navigator === "undefined" || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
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

  /* One shared HandLandmarker for all four tools. GPU delegate first
     (faster), CPU fallback (most compatible). Cache clears on failure so
     pressing Start again retries cleanly. */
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
    "Check your internet connection and press Start camera to retry — your camera video has not been uploaded anywhere.";

  /* A responsive stage: mirrored video with one game canvas stacked on
     top. Logical width is fixed at 960; height follows the camera aspect
     once it starts so landmark coordinates line up with the picture. */
  var STAGE_W = 960;
  function makeStage(h, label) {
    var wrap = h.el("div");
    wrap.style.cssText = "position:relative;width:100%;max-width:900px;margin:0 auto;" +
      "aspect-ratio:4/3;background:radial-gradient(120% 120% at 50% 0%,#1e293b 0%,#0b1020 70%);" +
      "border-radius:14px;overflow:hidden;border:1px solid rgba(128,128,128,.4)";
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.setAttribute("aria-label", "Camera preview (mirrored). Video stays on this device.");
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" +
      "transform:scaleX(-1);opacity:.5;display:none";
    wrap.appendChild(video);
    var canvas = h.canvas(STAGE_W, 720);
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    wrap.appendChild(canvas);
    return { wrap: wrap, video: video, canvas: canvas, ctx: canvas.getContext("2d") };
  }
  function fitStageToVideo(stage, onResize) {
    var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
    if (!vw || !vh) return;
    var H = clamp(Math.round(STAGE_W * vh / vw), 360, 960);
    stage.wrap.style.aspectRatio = vw + " / " + vh;
    if (stage.canvas.height !== H) {
      var oldH = stage.canvas.height;
      stage.canvas.height = H;
      if (onResize) onResize(oldH, H);
    }
  }

  /* Camera session: getUserMedia -> model -> RAF detect loop.
     onFrame(landmarksOrNull) per video frame; onStatus(text) for progress.
     start() rejects with err.tfaKind = "camera" | "model". stop() stops
     every track + cancels RAF. If the tool is navigated away from, the
     loop notices the stage is disconnected and stops the camera itself.
     The camera only ever starts from an explicit Start button press. */
  function cameraSession(stage, hooks) {
    var stream = null, raf = null, running = false, starting = false;
    var token = 0, lastVideoTime = -1, triedCpuRecovery = false;

    function stopTracks() {
      if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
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
  function sliderField(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    r.style.minHeight = "48px";
    r.style.flex = "1";
    r.setAttribute("aria-label", label);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    lab.style.minWidth = "64px";
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      onInput(+r.value);
    });
    var wrap = h.field(label, h.row(r, lab));
    return {
      wrap: wrap, input: r,
      set: function (v) { r.value = v; lab.textContent = r.value + (unit || ""); }
    };
  }
  var PRIVACY_NOTE = "Privacy: your camera video stays on this device. Hand tracking runs " +
    "in your browser (MediaPipe) — the model downloads once, but video is never uploaded, " +
    "recorded or stored. Press Stop camera and the camera light should turn off.";

  /* Start/Stop camera buttons + status line, wired to a session.
     opts: { onFrame(lm), onResize(oldH,newH), readyMsg, fallbackMsg,
             onStarted(), onStopped() } */
  function cameraControls(h, stage, opts) {
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var startBtn, stopBtn;
    var session = cameraSession(stage, {
      onFrame: opts.onFrame,
      onStream: function () { fitStageToVideo(stage, opts.onResize); },
      onStatus: function (text) { status.textContent = text; },
      onError: function (e, kind) {
        startBtn.disabled = false; stopBtn.disabled = true;
        if (opts.onStopped) opts.onStopped();
        status.textContent = "⚠️ " + (kind === "model"
          ? "Hand tracking stopped (" + ((e && e.message) || "model error") +
            "). " + opts.fallbackMsg + " Press Start camera to retry."
          : mediaError(e) + " " + opts.fallbackMsg);
      },
      onGone: function () { /* navigated away: camera already stopped */ }
    });
    startBtn = bigBtn(h, "📷 Start camera", async function () {
      startBtn.disabled = true;
      try {
        var ok = await session.start();
        if (!ok) { startBtn.disabled = false; return; }
        stopBtn.disabled = false;
        status.textContent = opts.readyMsg;
        if (opts.onStarted) opts.onStarted();
      } catch (e) {
        startBtn.disabled = false; stopBtn.disabled = true;
        if (opts.onStopped) opts.onStopped();
        status.textContent = "⚠️ " + (e.tfaKind === "model"
          ? "The on-device hand model could not load (" + (e.message || "network error") +
            "). The model downloads once from a CDN — if your network or an ad-blocker blocks it, " +
            "allow cdn.jsdelivr.net and storage.googleapis.com, then press Start camera to retry. " +
            opts.fallbackMsg
          : mediaError(e) + " " + opts.fallbackMsg);
      }
    });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () {
      session.stop();
      startBtn.disabled = false; stopBtn.disabled = true;
      if (opts.onStopped) opts.onStopped();
      status.textContent = "Camera stopped. Nothing was recorded or uploaded. " + opts.fallbackMsg;
    }, "ghost");
    stopBtn.disabled = true;
    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " " + opts.fallbackMsg
      : "Press Start camera and allow access to play with your hand — or play right away " +
        "with mouse/touch, no camera needed. Video never leaves this device.";
    return {
      actions: h.actions(startBtn, stopBtn),
      status: status,
      session: session,
      startBtn: startBtn,
      stopBtn: stopBtn,
      setStatus: function (t) { status.textContent = t; }
    };
  }

  /* Smoothed index-fingertip tracker. update(lm, W, H) mirrors x for
     selfie view and reports velocity in px/sec. Returns null-ish state
     (seen=false) when no hand is in frame. */
  function handTracker() {
    var t = {
      seen: false, point: null, prev: null, vel: { x: 0, y: 0 },
      speed: 0, pinch: false, pinchRatio: Infinity, lastAt: 0,
      reset: function () {
        t.seen = false; t.point = null; t.prev = null;
        t.vel = { x: 0, y: 0 }; t.speed = 0;
        t.pinch = false; t.pinchRatio = Infinity; t.lastAt = 0;
      },
      update: function (lm, W, H) {
        if (!lm || !lm[8]) { t.reset(); return t; }
        var now = performance.now();
        var raw = { x: (1 - lm[8].x) * W, y: lm[8].y * H };
        t.prev = t.point;
        t.point = t.point
          ? { x: t.point.x + (raw.x - t.point.x) * 0.55,
              y: t.point.y + (raw.y - t.point.y) * 0.55 }
          : raw;
        var dt = t.lastAt ? clamp((now - t.lastAt) / 1000, 0.008, 0.25) : 0.016;
        if (t.prev) {
          t.vel = { x: (t.point.x - t.prev.x) / dt, y: (t.point.y - t.prev.y) / dt };
          t.speed = Math.sqrt(t.vel.x * t.vel.x + t.vel.y * t.vel.y);
        } else { t.vel = { x: 0, y: 0 }; t.speed = 0; }
        t.lastAt = now;
        t.seen = true;
        t.pinchRatio = pinchRatio(lm);
        t.pinch = t.pinchRatio < 0.36;
        return t;
      }
    };
    return t;
  }

  /* Game/render loop, independent of the camera. Stops itself (and calls
     onGone, e.g. to stop camera + audio) once the stage has been in the
     page and then removed — i.e. the visitor navigated away. */
  function startLoop(stage, frame, onGone) {
    var raf = null, last = performance.now(), wasConnected = false, stopped = false;
    function tick(now) {
      if (stopped) return;
      if (stage.wrap.isConnected) wasConnected = true;
      else if (wasConnected) {
        stopped = true;
        if (onGone) onGone();
        return;
      }
      var dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      frame(dt, now);
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);
    return {
      stop: function () { stopped = true; if (raf) cancelAnimationFrame(raf); }
    };
  }

  function pointerPos(stage, e) {
    var b = stage.canvas.getBoundingClientRect();
    return {
      x: clamp((e.clientX - b.left) / b.width * stage.canvas.width, 0, stage.canvas.width),
      y: clamp((e.clientY - b.top) / b.height * stage.canvas.height, 0, stage.canvas.height)
    };
  }

  /* ---- tiny WebAudio kit: lazy context (autoplay policy), shared
     master gain + noise buffer, synthesised blips. Created only from a
     user gesture (button press / tap), never on page load. ---- */
  function audioKit() {
    var kit = { ctx: null, master: null, noiseBuf: null, volume: 0.8 };
    kit.ensure = function () {
      if (!kit.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error("WebAudio is not supported in this browser, so sound is unavailable — the game still works silently.");
        kit.ctx = new AC();
        kit.master = kit.ctx.createGain();
        kit.master.gain.value = kit.volume;
        kit.master.connect(kit.ctx.destination);
        var len = kit.ctx.sampleRate;
        kit.noiseBuf = kit.ctx.createBuffer(1, len, kit.ctx.sampleRate);
        var data = kit.noiseBuf.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (kit.ctx.state === "suspended") kit.ctx.resume().catch(function () { /* ignore */ });
      return kit.ctx;
    };
    kit.setVolume = function (v) {
      kit.volume = clamp(v, 0, 1);
      if (kit.master) kit.master.gain.setTargetAtTime(kit.volume, kit.ctx.currentTime, 0.03);
    };
    kit.close = function () {
      if (kit.ctx) { kit.ctx.close().catch(function () { /* ignore */ }); kit.ctx = null; kit.master = null; }
    };
    /* Filtered noise burst (splats, pops, hats, snares…). */
    kit.noise = function (when, dur, filterType, freq, gain, dest) {
      var ctx = kit.ctx, t = when || ctx.currentTime;
      var src = ctx.createBufferSource();
      src.buffer = kit.noiseBuf;
      src.loop = true;
      var f = ctx.createBiquadFilter();
      f.type = filterType || "bandpass";
      f.frequency.value = freq || 1200;
      var g = ctx.createGain();
      g.gain.setValueAtTime(gain || 0.3, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(dest || kit.master);
      src.start(t); src.stop(t + dur + 0.05);
    };
    /* Pitched blip with optional pitch drop (kicks, toms, plucks…). */
    kit.tone = function (when, dur, type, freqFrom, freqTo, gain, dest) {
      var ctx = kit.ctx, t = when || ctx.currentTime;
      var osc = ctx.createOscillator();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freqFrom, t);
      if (freqTo && freqTo !== freqFrom)
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + dur);
      var g = ctx.createGain();
      g.gain.setValueAtTime(gain || 0.3, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g); g.connect(dest || kit.master);
      osc.start(t); osc.stop(t + dur + 0.05);
    };
    return kit;
  }

  /* ---- shiny canvas drawing helpers ---- */
  function roundRect(ctx, x, y, w, hgt, r) {
    r = Math.min(r, w / 2, hgt / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + hgt, r);
    ctx.arcTo(x + w, y + hgt, x, y + hgt, r);
    ctx.arcTo(x, y + hgt, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawBackdrop(ctx, W, H, cameraOn, hueA, hueB) {
    if (cameraOn) {
      /* Dim the selfie video a touch more so game objects pop. */
      ctx.fillStyle = "rgba(5,8,20,0.35)";
      ctx.fillRect(0, 0, W, H);
      return;
    }
    var grad = ctx.createRadialGradient(W / 2, -H * 0.2, 60, W / 2, H / 2, W * 0.85);
    grad.addColorStop(0, hueA || "#243b6b");
    grad.addColorStop(0.55, "#141c38");
    grad.addColorStop(1, hueB || "#0b1020");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    /* Soft sparkles, static positions so they don't shimmer distractingly. */
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    for (var i = 0; i < 46; i++) {
      var sx = ((i * 197.3) % 1) * W, sy = ((i * 311.7) % 1) * H;
      var sr = 1 + ((i * 37) % 3);
      ctx.globalAlpha = 0.12 + ((i * 53) % 40) / 100;
      ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function drawPanel(ctx, W, H, title, lines) {
    ctx.save();
    ctx.fillStyle = "rgba(6,10,24,0.62)";
    ctx.fillRect(0, 0, W, H);
    var pw = Math.min(W * 0.86, 640), ph = 150 + lines.length * 38;
    var px = (W - pw) / 2, py = (H - ph) / 2;
    var grad = ctx.createLinearGradient(px, py, px, py + ph);
    grad.addColorStop(0, "rgba(56,72,140,0.95)");
    grad.addColorStop(1, "rgba(20,26,56,0.95)");
    roundRect(ctx, px, py, pw, ph, 22);
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = "rgba(147,197,253,0.75)";
    ctx.lineWidth = 2; ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 " + Math.round(clamp(W * 0.052, 30, 52)) + "px system-ui, sans-serif";
    ctx.fillText(title, W / 2, py + 72);
    ctx.font = "500 " + Math.round(clamp(W * 0.026, 17, 25)) + "px system-ui, sans-serif";
    ctx.fillStyle = "#dbeafe";
    lines.forEach(function (line, i) { ctx.fillText(line, W / 2, py + 122 + i * 38); });
    ctx.restore();
  }
  function hudPill(ctx, x, y, text, align) {
    ctx.save();
    ctx.font = "700 26px system-ui, sans-serif";
    var w = ctx.measureText(text).width + 34;
    var px = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    roundRect(ctx, px, y, w, 44, 22);
    ctx.fillStyle = "rgba(8,12,28,0.72)"; ctx.fill();
    ctx.strokeStyle = "rgba(147,197,253,0.55)"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, px + w / 2, y + 23);
    ctx.restore();
    return w;
  }
  function drawFingertip(ctx, point, colour) {
    ctx.save();
    var grad = ctx.createRadialGradient(point.x, point.y, 2, point.x, point.y, 30);
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(0.35, colour || "rgba(34,211,238,0.85)");
    grad.addColorStop(1, "rgba(34,211,238,0)");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(point.x, point.y, 30, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(point.x, point.y, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  function spawnParticles(list, x, y, colour, count, speed) {
    var n = reducedMotion() ? Math.ceil(count / 3) : count;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, s = rand(speed * 0.25, speed);
      list.push({
        x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.25,
        r: rand(2.5, 6.5), life: rand(0.35, 0.8), age: 0, colour: colour
      });
    }
  }
  function stepParticles(ctx, list, dt, gravity) {
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.age += dt;
      if (p.age >= p.life) { list.splice(i, 1); continue; }
      p.vy += (gravity || 500) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.save();
      ctx.globalAlpha = 1 - p.age / p.life;
      ctx.fillStyle = p.colour;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  function scaleY(list, ratio, fields) {
    list.forEach(function (o) {
      fields.forEach(function (f) { if (typeof o[f] === "number") o[f] *= ratio; });
    });
  }

  /* ================= 1. Hand Fruit Ninja ================= */
  var FRUITS = [
    { emoji: "🍉", colour: "#f43f5e", points: 1 },
    { emoji: "🍎", colour: "#ef4444", points: 1 },
    { emoji: "🍊", colour: "#fb923c", points: 1 },
    { emoji: "🍋", colour: "#facc15", points: 1 },
    { emoji: "🍇", colour: "#a78bfa", points: 2 },
    { emoji: "🥝", colour: "#4ade80", points: 2 },
    { emoji: "🍓", colour: "#fb7185", points: 2 },
    { emoji: "🍍", colour: "#fbbf24", points: 3 },
    { emoji: "🥭", colour: "#f59e0b", points: 3 }
  ];

  R("hand-fruit-ninja", function (root, h) {
    var stage = makeStage(h, "Fruit Ninja game canvas. Slice flying fruit by swiping " +
      "with your hand, mouse or touch. Avoid bombs. Use the Start game button to play.");
    var ctx = stage.ctx;
    var hand = handTracker();
    var kit = audioKit();
    var soundOn = true;

    var state = "idle"; /* idle | playing | over */
    var score = 0, best = 0, lives = 3, sliced = 0;
    var combo = 0, comboTimer = 0, bestCombo = 0;
    var fruits = [], halves = [], particles = [], popups = [], trail = [];
    var spawnIn = 0, elapsed = 0, flash = 0, shake = 0;
    var bladePrev = null;      /* last blade point (hand or pointer) */
    var pointer = null, pointerDown = false;

    var speedSel = h.select(
      [["chill", "Chill — slower fruit"], ["normal", "Normal"], ["turbo", "Turbo — fast!"]],
      "normal");
    speedSel.style.minHeight = "48px";
    speedSel.setAttribute("aria-label", "Game speed");
    function speedScale() {
      return speedSel.value === "chill" ? 0.78 : speedSel.value === "turbo" ? 1.3 : 1;
    }

    function sfx(kind) {
      if (!soundOn || !kit.ctx) return;
      try {
        if (kind === "slice") {
          kit.noise(0, 0.16, "bandpass", rand(1600, 2600), 0.22);
          kit.tone(0, 0.12, "triangle", rand(700, 1000), 300, 0.1);
        } else if (kind === "bomb") {
          kit.noise(0, 0.55, "lowpass", 420, 0.55);
          kit.tone(0, 0.5, "sine", 130, 38, 0.55);
        } else if (kind === "miss") {
          kit.tone(0, 0.22, "sine", 220, 110, 0.16);
        } else if (kind === "combo") {
          kit.tone(0, 0.14, "triangle", 880, 1320, 0.16);
        }
      } catch (e) { /* sound is a bonus, never break the game */ }
    }

    function spawnFruit() {
      var W = stage.canvas.width, H = stage.canvas.height;
      var bomb = Math.random() < 0.13;
      var kind = bomb ? null : pick(FRUITS);
      var r = bomb ? rand(34, 42) : rand(36, 54);
      var x = rand(W * 0.12, W * 0.88);
      /* Aim the toss so the fruit arcs up into the top half, then falls. */
      var upTime = rand(0.85, 1.25) / speedScale();
      var gravity = 1150 * speedScale();
      fruits.push({
        x: x, y: H + r + 10,
        vx: (W / 2 - x) * rand(0.08, 0.3) + rand(-60, 60),
        vy: -(gravity * upTime) - rand(60, 220),
        r: r, rot: rand(-0.4, 0.4), vr: rand(-2.2, 2.2),
        bomb: bomb, emoji: bomb ? "💣" : kind.emoji,
        colour: bomb ? "#f87171" : kind.colour,
        points: bomb ? 0 : kind.points, sliced: false
      });
    }

    function addPopup(x, y, text, colour, big) {
      popups.push({ x: x, y: y, text: text, colour: colour, age: 0, big: !!big });
    }

    function sliceFruit(f, bladeVx) {
      f.sliced = true;
      spawnParticles(particles, f.x, f.y, f.colour, 26, 340);
      if (f.bomb) {
        lives--;
        combo = 0; comboTimer = 0;
        flash = reducedMotion() ? 0.25 : 0.55;
        shake = reducedMotion() ? 0 : 14;
        addPopup(f.x, f.y, "💥 BOMB! −1 life", "#fca5a5", true);
        sfx("bomb");
        if (lives <= 0) gameOver();
        return;
      }
      sliced++;
      combo = comboTimer > 0 ? combo + 1 : 1;
      comboTimer = 0.65;
      bestCombo = Math.max(bestCombo, combo);
      var bonus = comboBonus(combo);
      score += f.points + bonus;
      /* Two halves fly apart, tinted with the fruit colour. */
      [-1, 1].forEach(function (side) {
        halves.push({
          x: f.x, y: f.y, vx: f.vx * 0.4 + side * rand(90, 190) + bladeVx * 0.08,
          vy: f.vy * 0.35 - rand(40, 140), r: f.r, rot: f.rot,
          vr: side * rand(3, 7), emoji: f.emoji, colour: f.colour, age: 0
        });
      });
      addPopup(f.x, f.y - f.r, "+" + f.points, "#ffffff", false);
      if (bonus > 0) {
        addPopup(f.x, f.y - f.r - 40, "🔥 Combo x" + combo + "  +" + bonus, "#fde68a", true);
        sfx("combo");
      }
      sfx("slice");
    }

    /* Blade segment from prev→curr; needs real swipe speed so resting a
       finger/mouse on a fruit does not slice it. */
    function bladeMove(curr, dt) {
      var now = performance.now();
      trail.push({ x: curr.x, y: curr.y, at: now });
      while (trail.length && now - trail[0].at > 130) trail.shift();
      if (state !== "playing" || !bladePrev) { bladePrev = curr; return; }
      var moved = dist(bladePrev, curr);
      var speed = dt > 0 ? moved / dt : 0;
      if (moved > 4 && speed > 260) {
        var bladeVx = dt > 0 ? (curr.x - bladePrev.x) / dt : 0;
        fruits.forEach(function (f) {
          if (!f.sliced && segCircleHit(bladePrev, curr, f, f.r * 0.92)) sliceFruit(f, bladeVx);
        });
        fruits = fruits.filter(function (f) { return !f.sliced; });
      }
      bladePrev = curr;
    }

    function startGame() {
      try { kit.ensure(); } catch (e) { h.toast(e.message, true); }
      state = "playing";
      score = 0; lives = 3; sliced = 0;
      combo = 0; comboTimer = 0; bestCombo = 0;
      fruits = []; halves = []; particles = []; popups = []; trail = [];
      spawnIn = 0.25; elapsed = 0; flash = 0; shake = 0;
      bladePrev = null;
      startBtn.textContent = "↻ Restart game";
      announce("Game started. Slice the fruit, avoid the bombs. You have 3 lives.");
    }
    function gameOver() {
      state = "over";
      best = Math.max(best, score);
      startBtn.textContent = "▶ Play again";
      announce("Game over. Score " + score + ", " + sliced + " fruit sliced, best combo x" +
        Math.max(1, bestCombo) + ". Press Play again to restart.");
    }
    var live = h.el("div");
    live.setAttribute("aria-live", "polite");
    live.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden";
    function announce(t) { live.textContent = t; }

    var startBtn = bigBtn(h, "▶ Start game", startGame);
    var soundBtn = bigBtn(h, "🔊 Sound on", function () {
      soundOn = !soundOn;
      soundBtn.textContent = soundOn ? "🔊 Sound on" : "🔇 Sound off";
      soundBtn.setAttribute("aria-pressed", soundOn ? "true" : "false");
    }, "ghost");
    soundBtn.setAttribute("aria-pressed", "true");

    var cam = cameraControls(h, stage, {
      onFrame: function (lm) {
        hand.update(lm, stage.canvas.width, stage.canvas.height);
      },
      onResize: function (oldH, newH) {
        var ratio = newH / oldH;
        scaleY(fruits, ratio, ["y", "vy"]);
        scaleY(halves, ratio, ["y", "vy"]);
        scaleY(particles, ratio, ["y", "vy"]);
        scaleY(popups, ratio, ["y"]);
        bladePrev = null;
      },
      readyMsg: "📷 Camera on — wave your index finger like a sword to slice! " +
        "Your video stays on this device and is never uploaded.",
      fallbackMsg: "Mouse/touch slicing works fully without a camera.",
      onStopped: function () { hand.reset(); if (!pointer) bladePrev = null; }
    });

    /* Pointer blade: mouse hover slices (classic feel), touch/pen slice
       while dragging. */
    stage.canvas.style.cursor = "crosshair";
    var lastPointerAt = 0;
    function onPointer(e, isDown) {
      var p = pointerPos(stage, e);
      var now = performance.now();
      var dt = lastPointerAt ? clamp((now - lastPointerAt) / 1000, 0.004, 0.1) : 0.016;
      lastPointerAt = now;
      pointer = p;
      if (isDown || e.pointerType === "mouse" || pointerDown) {
        if (hand.seen) { /* hand is the blade right now */ return; }
        bladeMove(p, dt);
      }
    }
    stage.canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { stage.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      pointerDown = true;
      bladePrev = null;
      onPointer(e, true);
    });
    stage.canvas.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") e.preventDefault();
      onPointer(e, false);
    });
    function endPointer() { pointerDown = false; pointer = null; if (!hand.seen) bladePrev = null; }
    stage.canvas.addEventListener("pointerup", endPointer);
    stage.canvas.addEventListener("pointercancel", endPointer);
    stage.canvas.addEventListener("pointerleave", endPointer);

    function drawFruit(f) {
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(reducedMotion() ? f.rot * 0.4 : f.rot);
      if (f.bomb) {
        var pulse = reducedMotion() ? 0 : Math.sin(performance.now() / 130) * 6;
        var g = ctx.createRadialGradient(0, 0, f.r * 0.4, 0, 0, f.r + 22 + pulse);
        g.addColorStop(0, "rgba(248,113,113,0.55)");
        g.addColorStop(1, "rgba(248,113,113,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, f.r + 22 + pulse, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.shadowColor = f.colour;
        ctx.shadowBlur = 22;
      }
      ctx.font = Math.round(f.r * 1.9) + "px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(f.emoji, 0, 4);
      ctx.restore();
    }

    function frame(dt) {
      var W = stage.canvas.width, H = stage.canvas.height;
      var cameraOn = cam.session.isRunning();

      /* Hand blade (takes priority over the pointer). */
      if (hand.seen && hand.point) bladeMove(hand.point, dt || 0.016);
      else if (!pointer) bladePrev = null;

      if (state === "playing") {
        elapsed += dt;
        comboTimer -= dt;
        if (comboTimer <= 0) combo = 0;
        spawnIn -= dt;
        if (spawnIn <= 0) {
          var burst = 1 + (Math.random() < clamp(elapsed / 70, 0, 0.55) ? 1 : 0) +
            (Math.random() < clamp((elapsed - 35) / 90, 0, 0.3) ? 1 : 0);
          for (var i = 0; i < burst; i++) spawnFruit();
          spawnIn = rand(0.75, 1.25) / speedScale() / (1 + elapsed / 110);
        }
        var gravity = 1150 * speedScale();
        for (var j = fruits.length - 1; j >= 0; j--) {
          var f = fruits[j];
          stepBody(f, dt, gravity);
          if (f.y - f.r > H + 30 && f.vy > 0) {
            fruits.splice(j, 1);
            if (!f.bomb) {
              lives--;
              combo = 0; comboTimer = 0;
              addPopup(clamp(f.x, 90, W - 90), H - 70, "Missed! −1 life", "#fca5a5", true);
              sfx("miss");
              if (lives <= 0) gameOver();
            }
          }
        }
      }

      ctx.save();
      if (shake > 0) {
        ctx.translate(rand(-shake, shake), rand(-shake, shake));
        shake = Math.max(0, shake - dt * 46);
      }
      drawBackdrop(ctx, W, H, cameraOn, "#3b2a63", "#120b24");

      /* Halves + particles + fruit */
      halves = halves.filter(function (hf) { return hf.y - hf.r < H + 60; });
      halves.forEach(function (hf) {
        stepBody(hf, dt, 1150 * speedScale());
        ctx.save();
        ctx.translate(hf.x, hf.y);
        ctx.rotate(hf.rot);
        ctx.globalAlpha = 0.92;
        ctx.font = Math.round(hf.r * 1.9) + "px system-ui, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        /* Clip to one side so it reads as a sliced half. */
        ctx.beginPath();
        ctx.rect(hf.vr > 0 ? 0 : -hf.r * 1.2, -hf.r * 1.2, hf.r * 1.2, hf.r * 2.4);
        ctx.clip();
        ctx.fillText(hf.emoji, 0, 4);
        ctx.restore();
      });
      fruits.forEach(drawFruit);
      stepParticles(ctx, particles, dt, 620);

      /* Blade trail — a glowing ribbon that fades fast. */
      if (trail.length > 1) {
        ctx.save();
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        for (var k = 1; k < trail.length; k++) {
          var t = k / trail.length;
          ctx.strokeStyle = "rgba(125,249,255," + (0.15 + t * 0.8) + ")";
          ctx.lineWidth = 2 + t * 9;
          ctx.shadowColor = "#22d3ee";
          ctx.shadowBlur = reducedMotion() ? 4 : 16;
          ctx.beginPath();
          ctx.moveTo(trail[k - 1].x, trail[k - 1].y);
          ctx.lineTo(trail[k].x, trail[k].y);
          ctx.stroke();
        }
        ctx.restore();
        var nowMs = performance.now();
        while (trail.length && nowMs - trail[0].at > 130) trail.shift();
      }
      if (hand.seen && hand.point) drawFingertip(ctx, hand.point);

      /* Popups */
      popups = popups.filter(function (p) { return p.age < 1; });
      popups.forEach(function (p) {
        p.age += dt;
        p.y -= 46 * dt;
        ctx.save();
        ctx.globalAlpha = 1 - p.age;
        ctx.font = (p.big ? "800 34px" : "800 28px") + " system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.shadowColor = "rgba(0,0,0,0.7)"; ctx.shadowBlur = 6;
        ctx.fillStyle = p.colour;
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      });

      if (flash > 0) {
        ctx.fillStyle = "rgba(239,68,68," + (flash * 0.5) + ")";
        ctx.fillRect(-30, -30, W + 60, H + 60);
        flash = Math.max(0, flash - dt * 1.6);
      }
      ctx.restore();

      /* HUD */
      hudPill(ctx, 16, 14, "⭐ Score " + score, "left");
      hudPill(ctx, W - 16, 14, "❤️".repeat(Math.max(0, lives)) + "🖤".repeat(Math.max(0, 3 - lives)), "right");
      if (combo >= 2 && state === "playing")
        hudPill(ctx, W / 2, 14, "🔥 Combo x" + combo, "center");

      if (state === "idle") {
        drawPanel(ctx, W, H, "🍉 Hand Fruit Ninja", [
          "Fruit flies up — swipe through it to slice!",
          "Hand: wave your index finger like a sword.",
          "No camera? Swipe with mouse or touch.",
          "Avoid the bombs 💣 and don't drop fruit — 3 lives.",
          "Press ▶ Start game below."
        ]);
      } else if (state === "over") {
        drawPanel(ctx, W, H, "🏁 Game Over", [
          "Score: " + score + (score >= best && score > 0 ? "  🏆 Best!" : "   Best: " + best),
          "Fruit sliced: " + sliced + "   Best combo: x" + Math.max(1, bestCombo),
          "Press ▶ Play again below."
        ]);
      }
    }

    startLoop(stage, frame, function () {
      cam.session.stop();
      kit.close();
    });

    root.append(
      h.note("Slice flying fruit with your hand — or with mouse/touch swipes, no camera needed. " +
        "Combos earn bonus points; bombs and dropped fruit cost a life."),
      cam.actions,
      h.actions(startBtn, soundBtn),
      stage.wrap,
      cam.status,
      live,
      h.field("Game speed", speedSel),
      h.el("h3", null, "How to play"),
      legendList(h, [
        "📷 With camera: press Start camera, then swipe your index fingertip through the fruit — fast swipes slice, a still finger does not.",
        "🖱️ Without camera: move the mouse across the game, or drag on touch screens. The game is fully playable either way.",
        "🔥 Slice several fruit in quick succession for combo bonus points.",
        "💣 Never slice a bomb, and don't let fruit fall past the bottom — each costs one of your 3 lives."
      ]),
      h.note("Tips: good light on your hand helps tracking; keep your hand in frame about an " +
        "arm's length away and make big, confident swipes. " + PRIVACY_NOTE)
    );
  });

  /* ================= 2. Bubble Pop ================= */
  var BUBBLE_COLOURS = ["#38bdf8", "#f472b6", "#a78bfa", "#4ade80", "#fbbf24", "#fb7185", "#2dd4bf"];

  R("bubble-pop", function (root, h) {
    var stage = makeStage(h, "Bubble Pop game canvas. Pop rising bubbles by touching them " +
      "with your fingertip, mouse or touch before the 60 second timer runs out.");
    var ctx = stage.ctx;
    var hand = handTracker();
    var kit = audioKit();
    var soundOn = true;
    var GAME_SECONDS = 60;

    var state = "idle"; /* idle | playing | paused | over */
    var score = 0, best = 0, popped = 0, goldenPopped = 0, escaped = 0;
    var streak = 0, streakTimer = 0, bestStreak = 0;
    var timeLeft = GAME_SECONDS, lastWholeSecond = GAME_SECONDS;
    var bubbles = [], particles = [], rings = [], popups = [];
    var spawnIn = 0, ambientIn = 0;
    var pointer = null, pointerDown = false;

    function sfx(kind, golden) {
      if (!soundOn || !kit.ctx) return;
      try {
        if (kind === "pop") {
          kit.tone(0, 0.14, "sine", golden ? 980 : rand(520, 760), golden ? 1560 : 220, 0.22);
          kit.noise(0, 0.07, "highpass", 2400, 0.1);
        } else if (kind === "tick") {
          kit.tone(0, 0.09, "square", 1046, 1046, 0.07);
        } else if (kind === "end") {
          [523, 659, 784, 1046].forEach(function (f, i) {
            kit.tone(kit.ctx.currentTime + i * 0.13, 0.24, "triangle", f, f, 0.18);
          });
        }
      } catch (e) { /* sound is a bonus */ }
    }

    function spawnBubble(ambient) {
      var W = stage.canvas.width, H = stage.canvas.height;
      var golden = !ambient && Math.random() < 0.07;
      var r = golden ? rand(24, 34) : rand(22, 58);
      var speedUp = state === "playing" ? 1 + (GAME_SECONDS - timeLeft) / 75 : 1;
      bubbles.push({
        x: rand(r + 8, W - r - 8), y: H + r + 12, r: r,
        vy: -rand(85, 165) * speedUp * (reducedMotion() ? 0.65 : 1) * (ambient ? 0.55 : 1),
        wobblePhase: rand(0, Math.PI * 2),
        wobbleAmp: rand(10, 34), wobbleSpeed: rand(1.2, 2.6),
        colour: golden ? "#fde047" : pick(BUBBLE_COLOURS),
        golden: golden, ambient: !!ambient, age: 0, bornX: 0
      });
      var b = bubbles[bubbles.length - 1];
      b.bornX = b.x;
    }

    function popBubble(b) {
      var points = bubbleScore(b.r, b.golden);
      streak = streakTimer > 0 ? streak + 1 : 1;
      streakTimer = 1.1;
      bestStreak = Math.max(bestStreak, streak);
      var streakBonus = streak >= 5 && streak % 5 === 0 ? 5 : 0;
      score += points + streakBonus;
      popped++;
      if (b.golden) goldenPopped++;
      spawnParticles(particles, b.x, b.y, b.colour, b.golden ? 34 : 18, 260);
      rings.push({ x: b.x, y: b.y, r: b.r * 0.7, age: 0, colour: b.colour });
      popups.push({
        x: b.x, y: b.y - b.r - 6, age: 0,
        text: (b.golden ? "🌟 +" : "+") + points + (streakBonus ? "  🔥 streak +" + streakBonus : ""),
        colour: b.golden ? "#fde68a" : "#ffffff"
      });
      sfx("pop", b.golden);
    }

    /* Touch test for one point (fingertip / pointer). Pops every bubble
       the point is inside — sweeping through a cluster feels great. */
    function touchAt(point) {
      if (state !== "playing" || !point) return;
      for (var i = bubbles.length - 1; i >= 0; i--) {
        var b = bubbles[i];
        if (!b.ambient && pointInCircle(point, b, b.r + 6)) {
          bubbles.splice(i, 1);
          popBubble(b);
        }
      }
    }

    var live = h.el("div");
    live.setAttribute("aria-live", "polite");
    live.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden";
    function announce(t) { live.textContent = t; }

    function startGame() {
      try { kit.ensure(); } catch (e) { h.toast(e.message, true); }
      state = "playing";
      score = 0; popped = 0; goldenPopped = 0; escaped = 0;
      streak = 0; streakTimer = 0; bestStreak = 0;
      timeLeft = GAME_SECONDS; lastWholeSecond = GAME_SECONDS;
      bubbles = []; particles = []; rings = []; popups = [];
      spawnIn = 0.1;
      startBtn.textContent = "↻ Restart";
      pauseBtn.disabled = false;
      pauseBtn.textContent = "⏸ Pause";
      announce("Game started. Pop as many bubbles as you can in 60 seconds. Golden bubbles are worth 5.");
    }
    function endGame() {
      state = "over";
      best = Math.max(best, score);
      pauseBtn.disabled = true;
      startBtn.textContent = "▶ Play again";
      sfx("end");
      announce("Time up. Score " + score + ", " + popped + " bubbles popped. Press Play again to restart.");
    }

    var startBtn = bigBtn(h, "▶ Start game (60s)", startGame);
    var pauseBtn = bigBtn(h, "⏸ Pause", function () {
      if (state === "playing") {
        state = "paused";
        pauseBtn.textContent = "▶ Resume";
        announce("Paused with " + Math.ceil(timeLeft) + " seconds left.");
      } else if (state === "paused") {
        state = "playing";
        pauseBtn.textContent = "⏸ Pause";
      }
    }, "ghost");
    pauseBtn.disabled = true;
    var soundBtn = bigBtn(h, "🔊 Sound on", function () {
      soundOn = !soundOn;
      soundBtn.textContent = soundOn ? "🔊 Sound on" : "🔇 Sound off";
      soundBtn.setAttribute("aria-pressed", soundOn ? "true" : "false");
    }, "ghost");
    soundBtn.setAttribute("aria-pressed", "true");

    var cam = cameraControls(h, stage, {
      onFrame: function (lm) {
        hand.update(lm, stage.canvas.width, stage.canvas.height);
        if (hand.seen) touchAt(hand.point);
      },
      onResize: function (oldH, newH) {
        var ratio = newH / oldH;
        scaleY(bubbles, ratio, ["y", "vy"]);
        scaleY(particles, ratio, ["y", "vy"]);
        scaleY(rings, ratio, ["y"]);
        scaleY(popups, ratio, ["y"]);
      },
      readyMsg: "📷 Camera on — touch bubbles with your index fingertip to pop them! " +
        "Your video stays on this device and is never uploaded.",
      fallbackMsg: "Mouse/touch popping works fully without a camera.",
      onStopped: function () { hand.reset(); }
    });

    stage.canvas.style.cursor = "pointer";
    stage.canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      try { stage.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      pointerDown = true;
      pointer = pointerPos(stage, e);
      touchAt(pointer);
    });
    stage.canvas.addEventListener("pointermove", function (e) {
      pointer = pointerPos(stage, e);
      /* Mouse pops on hover-sweep; touch/pen pop while dragging. */
      if (e.pointerType === "mouse" || pointerDown) {
        if (e.pointerType !== "mouse") e.preventDefault();
        touchAt(pointer);
      }
    });
    function endPointer() { pointerDown = false; }
    stage.canvas.addEventListener("pointerup", endPointer);
    stage.canvas.addEventListener("pointercancel", endPointer);
    stage.canvas.addEventListener("pointerleave", function () { pointer = null; endPointer(); });

    function drawBubble(b) {
      ctx.save();
      var grad = ctx.createRadialGradient(
        b.x - b.r * 0.35, b.y - b.r * 0.4, b.r * 0.1, b.x, b.y, b.r);
      grad.addColorStop(0, "rgba(255,255,255,0.85)");
      grad.addColorStop(0.35, b.colour + "55");
      grad.addColorStop(0.85, b.colour + "33");
      grad.addColorStop(1, b.colour + "88");
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = b.golden ? "rgba(253,224,71,0.95)" : "rgba(255,255,255,0.65)";
      ctx.lineWidth = b.golden ? 3.5 : 2;
      if (b.golden) { ctx.shadowColor = "#facc15"; ctx.shadowBlur = reducedMotion() ? 6 : 22; }
      ctx.stroke();
      /* Shiny highlight */
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.beginPath();
      ctx.ellipse(b.x - b.r * 0.38, b.y - b.r * 0.45, b.r * 0.2, b.r * 0.11, -0.6, 0, Math.PI * 2);
      ctx.fill();
      if (b.golden) {
        ctx.font = Math.round(b.r * 0.95) + "px system-ui, sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("⭐", b.x, b.y + 2);
      }
      ctx.restore();
    }

    function frame(dt) {
      var W = stage.canvas.width, H = stage.canvas.height;
      var cameraOn = cam.session.isRunning();
      var playing = state === "playing";

      if (playing) {
        timeLeft -= dt;
        streakTimer -= dt;
        if (streakTimer <= 0) streak = 0;
        var whole = Math.ceil(timeLeft);
        if (whole !== lastWholeSecond) {
          lastWholeSecond = whole;
          if (whole <= 5 && whole > 0) sfx("tick");
        }
        if (timeLeft <= 0) { timeLeft = 0; endGame(); }
        spawnIn -= dt;
        if (spawnIn <= 0) {
          spawnBubble(false);
          if (Math.random() < 0.35) spawnBubble(false);
          spawnIn = rand(0.38, 0.8) * (reducedMotion() ? 1.35 : 1);
        }
      } else if (state === "idle" || state === "over") {
        ambientIn -= dt;
        if (ambientIn <= 0 && bubbles.length < (reducedMotion() ? 5 : 11)) {
          spawnBubble(true);
          ambientIn = rand(0.5, 1.1);
        }
      }

      if (state !== "paused") {
        for (var i = bubbles.length - 1; i >= 0; i--) {
          var b = bubbles[i];
          b.age += dt;
          b.y += b.vy * dt;
          b.x = clamp(b.bornX + Math.sin(b.wobblePhase + b.age * b.wobbleSpeed) * b.wobbleAmp,
            b.r * 0.6, W - b.r * 0.6);
          if (b.y + b.r < -16) {
            bubbles.splice(i, 1);
            if (playing && !b.ambient) { escaped++; streak = 0; streakTimer = 0; }
          }
        }
      }
      /* A held fingertip / pointer keeps popping as bubbles drift into it. */
      if (playing) {
        if (hand.seen) touchAt(hand.point);
        else if (pointer && pointerDown) touchAt(pointer);
      }

      drawBackdrop(ctx, W, H, cameraOn, "#155e75", "#082f3a");
      bubbles.forEach(drawBubble);
      rings = rings.filter(function (r) { return r.age < 0.32; });
      rings.forEach(function (r) {
        r.age += dt;
        ctx.save();
        ctx.globalAlpha = 1 - r.age / 0.32;
        ctx.strokeStyle = r.colour;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r + r.age * 190, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      });
      stepParticles(ctx, particles, dt, 240);
      popups = popups.filter(function (p) { return p.age < 0.9; });
      popups.forEach(function (p) {
        p.age += dt;
        p.y -= 52 * dt;
        ctx.save();
        ctx.globalAlpha = 1 - p.age / 0.9;
        ctx.font = "800 28px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.shadowColor = "rgba(0,0,0,0.7)"; ctx.shadowBlur = 6;
        ctx.fillStyle = p.colour;
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
      });
      if (hand.seen && hand.point) drawFingertip(ctx, hand.point, "rgba(56,189,248,0.85)");

      /* HUD: score, timer pill + timer bar, streak */
      hudPill(ctx, 16, 14, "⭐ Score " + score, "left");
      var secs = Math.ceil(timeLeft);
      hudPill(ctx, W - 16, 14, "⏱ " + secs + "s", "right");
      if (streak >= 3 && playing) hudPill(ctx, W / 2, 14, "🔥 Streak x" + streak, "center");
      if (playing || state === "paused") {
        var bw = W - 32, frac = clamp(timeLeft / GAME_SECONDS, 0, 1);
        roundRect(ctx, 16, 66, bw, 12, 6);
        ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fill();
        if (frac > 0) {
          var tg = ctx.createLinearGradient(16, 0, 16 + bw, 0);
          tg.addColorStop(0, secs <= 5 ? "#ef4444" : "#38bdf8");
          tg.addColorStop(1, secs <= 5 ? "#f97316" : "#a78bfa");
          roundRect(ctx, 16, 66, Math.max(12, bw * frac), 12, 6);
          ctx.fillStyle = tg; ctx.fill();
        }
      }

      if (state === "idle") {
        drawPanel(ctx, W, H, "🫧 Bubble Pop", [
          "Pop as many bubbles as you can in 60 seconds!",
          "Hand: touch bubbles with your index fingertip.",
          "No camera? Click, tap or sweep with the mouse.",
          "Small bubbles score more. Golden ⭐ = 5 points!",
          "Press ▶ Start game below."
        ]);
      } else if (state === "paused") {
        drawPanel(ctx, W, H, "⏸ Paused", [
          Math.ceil(timeLeft) + " seconds left · Score " + score,
          "Press ▶ Resume below to keep popping."
        ]);
      } else if (state === "over") {
        drawPanel(ctx, W, H, "⏰ Time Up!", [
          "Score: " + score + (score >= best && score > 0 ? "  🏆 Best!" : "   Best: " + best),
          "Popped: " + popped + "   Golden: " + goldenPopped + "   Best streak: x" + Math.max(1, bestStreak),
          "Press ▶ Play again below."
        ]);
      }
    }

    startLoop(stage, frame, function () {
      cam.session.stop();
      kit.close();
    });

    root.append(
      h.note("Pop rising bubbles with your fingertip — or with mouse/touch, no camera needed. " +
        "You have 60 seconds; small bubbles and golden stars score the most."),
      cam.actions,
      h.actions(startBtn, pauseBtn, soundBtn),
      stage.wrap,
      cam.status,
      live,
      h.el("h3", null, "How to play"),
      legendList(h, [
        "📷 With camera: press Start camera and touch each bubble with your index fingertip — sweeping through a cluster pops them all.",
        "🖱️ Without camera: click or tap bubbles, sweep the mouse through them, or drag on touch screens.",
        "⭐ Golden star bubbles are worth 5 points. Smaller bubbles are worth 2–3, big ones 1.",
        "🔥 Pop quickly in a row to build a streak — every 5th streak pop earns a +5 bonus. A bubble escaping off the top breaks your streak."
      ]),
      h.note("Tips: good light on your hand helps tracking; keep your hand in frame about an " +
        "arm's length away. " + PRIVACY_NOTE)
    );
  });

  /* ================= 3. Air Drum Kit ================= */
  /* Pad layout in normalised stage space (x, y, w, h). */
  var DRUM_PADS = [
    { id: "hihat",  name: "Hi-Hat", emoji: "🎩", key: "a", colour: "#facc15",
      x: 0.035, y: 0.10, w: 0.27, h: 0.30 },
    { id: "cymbal", name: "Cymbal", emoji: "💥", key: "g", colour: "#fbbf24",
      x: 0.695, y: 0.10, w: 0.27, h: 0.30 },
    { id: "snare",  name: "Snare",  emoji: "🥁", key: "s", colour: "#38bdf8",
      x: 0.035, y: 0.46, w: 0.27, h: 0.34 },
    { id: "tom",    name: "Tom",    emoji: "🪘", key: "f", colour: "#a78bfa",
      x: 0.695, y: 0.46, w: 0.27, h: 0.34 },
    { id: "kick",   name: "Kick",   emoji: "🦶", key: "d", colour: "#fb7185",
      x: 0.345, y: 0.42, w: 0.31, h: 0.50 }
  ];

  R("air-drum-kit", function (root, h) {
    var stage = makeStage(h, "Air drum kit canvas with five pads: hi-hat, cymbal, snare, " +
      "tom and kick. Hit pads with your hand, by clicking or tapping, or with keys A S D F G.");
    var ctx = stage.ctx;
    var hand = handTracker();
    var kit = audioKit();
    var pads = DRUM_PADS.map(function (p) {
      return {
        id: p.id, name: p.name, emoji: p.emoji, key: p.key, colour: p.colour,
        x: p.x, y: p.y, w: p.w, h: p.h,
        flash: 0, lastHitAt: 0, hits: 0, handInside: false
      };
    });
    var particles = [], ripples = [];
    var totalHits = 0, lastHitName = "";
    var demoTimer = null, demoStep = 0;

    var lastHit = h.note("No hits yet — tap a pad, press A S D F G, or start the camera and drum in the air.");
    lastHit.setAttribute("aria-live", "polite");
    lastHit.style.fontSize = "17px";
    lastHit.style.fontWeight = "600";

    function padRect(p) {
      var W = stage.canvas.width, H = stage.canvas.height;
      return { x: p.x * W, y: p.y * H, w: p.w * W, h: p.h * H };
    }

    /* Synthesised drums — no audio files. Each voice is oscillators +
       filtered noise with fast pitch/gain envelopes. */
    function playDrum(id, velocity) {
      kit.ensure();
      var v = clamp(velocity == null ? 0.9 : velocity, 0.25, 1);
      var t = kit.ctx.currentTime;
      if (id === "kick") {
        kit.tone(t, 0.28, "sine", 150, 42, 0.95 * v);
        kit.noise(t, 0.03, "highpass", 3000, 0.12 * v);
      } else if (id === "snare") {
        kit.noise(t, 0.17, "bandpass", 1900, 0.55 * v);
        kit.tone(t, 0.11, "triangle", 196, 150, 0.4 * v);
      } else if (id === "hihat") {
        kit.noise(t, 0.055, "highpass", 7800, 0.32 * v);
      } else if (id === "tom") {
        kit.tone(t, 0.34, "sine", 165, 82, 0.8 * v);
        kit.noise(t, 0.04, "bandpass", 900, 0.1 * v);
      } else if (id === "cymbal") {
        kit.noise(t, 1.1, "highpass", 6200, 0.4 * v);
        kit.noise(t, 0.5, "bandpass", 9200, 0.22 * v);
        [5230, 7410, 9870].forEach(function (f) {
          kit.tone(t, 0.7, "square", f, f * 0.97, 0.035 * v);
        });
      }
    }

    function hitPad(pad, velocity, source) {
      var now = performance.now();
      if (now - pad.lastHitAt < 90) return; /* debounce double-triggers */
      pad.lastHitAt = now;
      pad.flash = 1;
      pad.hits++;
      totalHits++;
      lastHitName = pad.name;
      try { playDrum(pad.id, velocity); }
      catch (e) { h.toast(e.message, true); }
      var r = padRect(pad);
      var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      ripples.push({ x: cx, y: cy, age: 0, colour: pad.colour, maxR: Math.min(r.w, r.h) * 0.62 });
      spawnParticles(particles, cx, cy, pad.colour, 14, 230);
      lastHit.textContent = pad.emoji + " " + pad.name + "!" +
        (source === "hand" ? " (hand)" : source === "key" ? " (key " + pad.key.toUpperCase() + ")" : "") +
        "  ·  " + totalHits + " hits total";
      syncPadButtons();
    }
    function padById(id) {
      for (var i = 0; i < pads.length; i++) if (pads[i].id === id) return pads[i];
      return null;
    }

    /* Hand hits: fingertip enters a pad moving downward (a drumming
       strike) or swiping fast. Resting inside a pad does not retrigger;
       lift out and strike again. */
    function onHand(lm) {
      hand.update(lm, stage.canvas.width, stage.canvas.height);
      var W = stage.canvas.width, H = stage.canvas.height;
      if (!hand.seen || !hand.point) {
        pads.forEach(function (p) { p.handInside = false; });
        return;
      }
      var nx = hand.point.x / W, ny = hand.point.y / H;
      var vyNorm = hand.vel.y / H;      /* stage-heights per second */
      var speedNorm = hand.speed / H;
      var inside = drumPadAt(pads, nx, ny);
      pads.forEach(function (p) {
        var isIn = inside === p;
        if (isIn && isDrumHit(p.handInside, vyNorm, speedNorm)) {
          var velocity = clamp(0.45 + Math.max(vyNorm, speedNorm * 0.6) * 0.45, 0.45, 1);
          hitPad(p, velocity, "hand");
        }
        p.handInside = isIn;
      });
    }

    var cam = cameraControls(h, stage, {
      onFrame: onHand,
      onResize: function () { /* pads are normalised: nothing to scale */ },
      readyMsg: "📷 Camera on — strike down into a pad with your index fingertip to hit it! " +
        "Your video stays on this device and is never uploaded.",
      fallbackMsg: "Clicking/tapping pads and keys A S D F G work fully without a camera.",
      onStarted: function () {
        /* The Start-camera click is a user gesture: unlock audio now so
           the first hand strike is heard immediately. */
        try { kit.ensure(); } catch (e) { /* reported on first hit */ }
      },
      onStopped: function () {
        hand.reset();
        pads.forEach(function (p) { p.handInside = false; });
      }
    });

    /* Pointer hits */
    stage.canvas.style.cursor = "pointer";
    stage.canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var p = pointerPos(stage, e);
      var pad = drumPadAt(pads, p.x / stage.canvas.width, p.y / stage.canvas.height);
      if (pad) hitPad(pad, 0.95, "pointer");
    });

    /* Keyboard hits (A S D F G). Listener removes itself once the tool
       has been navigated away from. */
    var wasConnected = false;
    function onKey(e) {
      if (stage.wrap.isConnected) wasConnected = true;
      else if (wasConnected) {
        document.removeEventListener("keydown", onKey);
        return;
      }
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      var key = String(e.key || "").toLowerCase();
      for (var i = 0; i < pads.length; i++) {
        if (pads[i].key === key) {
          e.preventDefault();
          hitPad(pads[i], 0.95, "key");
          return;
        }
      }
    }
    document.addEventListener("keydown", onKey);

    /* Accessible DOM pad buttons under the canvas (also great on phones). */
    var padBtns = {};
    var padBtnRow = h.el("div");
    padBtnRow.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:10px 0";
    padBtnRow.setAttribute("role", "group");
    padBtnRow.setAttribute("aria-label", "Drum pads");
    ["hihat", "snare", "kick", "tom", "cymbal"].forEach(function (id) {
      var pad = padById(id);
      var b = bigBtn(h, pad.emoji + " " + pad.name + " (" + pad.key.toUpperCase() + ")", function () {
        hitPad(pad, 0.95, "pointer");
      }, "ghost");
      b.style.flex = "1 1 120px";
      b.setAttribute("aria-label", "Hit " + pad.name + " drum, keyboard key " + pad.key.toUpperCase());
      padBtns[id] = b;
      padBtnRow.appendChild(b);
    });
    function syncPadButtons() {
      pads.forEach(function (p) {
        var b = padBtns[p.id];
        if (b) b.textContent = p.emoji + " " + p.name + " (" + p.key.toUpperCase() + ")" +
          (p.hits ? " ×" + p.hits : "");
      });
    }

    var volume = sliderField(h, "Volume", 0, 100, 80, "%", function (v) {
      kit.setVolume(v / 100);
    });
    kit.setVolume(0.8);

    /* Demo groove: two bars of a simple beat so visitors hear the kit. */
    var DEMO = [
      ["kick", "hihat"], ["hihat"], ["snare", "hihat"], ["hihat"],
      ["kick", "hihat"], ["hihat", "tom"], ["snare", "hihat"], ["hihat", "cymbal"],
      ["kick", "hihat"], ["hihat"], ["snare", "hihat"], ["hihat"],
      ["kick", "kick"], ["tom"], ["snare", "tom"], ["cymbal"]
    ];
    var demoBtn = bigBtn(h, "▶ Demo beat", function () {
      if (demoTimer) { stopDemo(); return; }
      try { kit.ensure(); } catch (e) { h.toast(e.message, true); return; }
      demoStep = 0;
      demoBtn.textContent = "⏹ Stop demo";
      demoTimer = setInterval(function () {
        if (!stage.wrap.isConnected && wasConnected) { stopDemo(); return; }
        DEMO[demoStep % DEMO.length].forEach(function (id) {
          hitPad(padById(id), id === "hihat" ? 0.55 : 0.9, "demo");
        });
        demoStep++;
        if (demoStep >= DEMO.length * 2) stopDemo();
      }, 300);
    }, "ghost");
    function stopDemo() {
      if (demoTimer) clearInterval(demoTimer);
      demoTimer = null;
      demoBtn.textContent = "▶ Demo beat";
    }

    function drawPad(pad, dt) {
      var r = padRect(pad);
      pad.flash = Math.max(0, pad.flash - dt * 4.5);
      var lift = pad.flash * 6;
      ctx.save();
      /* Glow + body */
      ctx.shadowColor = pad.colour;
      ctx.shadowBlur = 10 + pad.flash * 42;
      var grad = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
      grad.addColorStop(0, pad.flash > 0.05 ? "#ffffff" : pad.colour);
      grad.addColorStop(0.35, pad.colour);
      grad.addColorStop(1, "rgba(10,14,32,0.92)");
      roundRect(ctx, r.x + 4, r.y + 4 - lift, r.w - 8, r.h - 8, 26);
      ctx.fillStyle = grad;
      ctx.globalAlpha = cameraOnAlpha();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
      ctx.strokeStyle = pad.handInside ? "#ffffff" : "rgba(255,255,255,0.55)";
      ctx.lineWidth = pad.handInside ? 4 : 2;
      ctx.stroke();
      /* Shiny top highlight */
      var shine = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h * 0.5);
      shine.addColorStop(0, "rgba(255,255,255,0.5)");
      shine.addColorStop(1, "rgba(255,255,255,0)");
      roundRect(ctx, r.x + 10, r.y + 8 - lift, r.w - 20, r.h * 0.42, 20);
      ctx.fillStyle = shine;
      ctx.fill();
      /* Labels */
      var cx = r.x + r.w / 2, cy = r.y + r.h / 2 - lift;
      ctx.textAlign = "center";
      ctx.font = Math.round(clamp(r.h * 0.34, 34, 74)) + "px system-ui, sans-serif";
      ctx.fillText(pad.emoji, cx, cy - r.h * 0.08);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(0,0,0,0.75)"; ctx.shadowBlur = 6;
      ctx.font = "800 " + Math.round(clamp(r.w * 0.13, 20, 34)) + "px system-ui, sans-serif";
      ctx.fillText(pad.name, cx, cy + r.h * 0.22);
      ctx.font = "600 17px system-ui, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillText("key " + pad.key.toUpperCase() + (pad.hits ? "  ·  ×" + pad.hits : ""), cx, cy + r.h * 0.36);
      ctx.restore();
    }
    function cameraOnAlpha() { return cam.session.isRunning() ? 0.82 : 1; }

    function frame(dt) {
      var W = stage.canvas.width, H = stage.canvas.height;
      drawBackdrop(ctx, W, H, cam.session.isRunning(), "#312e63", "#0d0a26");
      pads.forEach(function (p) { drawPad(p, dt); });
      ripples = ripples.filter(function (r) { return r.age < 0.45; });
      ripples.forEach(function (r) {
        r.age += dt;
        ctx.save();
        ctx.globalAlpha = 1 - r.age / 0.45;
        ctx.strokeStyle = r.colour;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(r.x, r.y, 18 + (r.maxR - 18) * (r.age / 0.45), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      });
      stepParticles(ctx, particles, dt, 420);
      if (hand.seen && hand.point) drawFingertip(ctx, hand.point, "rgba(251,191,36,0.9)");
      hudPill(ctx, W / 2, 12, totalHits
        ? "🥁 " + totalHits + " hits" + (lastHitName ? " · last: " + lastHitName : "")
        : "🥁 Strike a pad!", "center");
    }

    startLoop(stage, frame, function () {
      cam.session.stop();
      stopDemo();
      document.removeEventListener("keydown", onKey);
      kit.close();
    });

    root.append(
      h.note("A five-piece drum kit in the air — kick, snare, hi-hat, tom and cymbal, " +
        "all synthesised live (no audio files). Drum with your hand, click/tap the pads, " +
        "or use keys A S D F G."),
      cam.actions,
      stage.wrap,
      cam.status,
      lastHit,
      padBtnRow,
      h.row(volume.wrap, h.actions(demoBtn)),
      h.el("h3", null, "How to play"),
      legendList(h, [
        "📷 With camera: press Start camera, then strike downward into a pad with your index fingertip — like hitting a real drum. Faster strikes are louder. Lift your finger out of the pad before the next hit.",
        "🖱️ Without camera: click or tap the pads (or the buttons under the kit), or press A = Hi-Hat, S = Snare, D = Kick, F = Tom, G = Cymbal.",
        "▶ Demo beat plays a short groove so you can hear every drum."
      ]),
      h.note("Tips: good light on your hand helps tracking; sit about an arm's length away " +
        "with your whole hand in frame. Sound starts after your first tap or button press " +
        "(browser autoplay rules). " + PRIVACY_NOTE)
    );
  });

  /* ================= 4. Gesture DJ ================= */
  var DJ_VIBES = {
    house: {
      label: "🏠 House", tempo: 124,
      kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14],
      bass: [0, null, 12, null, 0, null, 12, null, 0, null, 12, null, 0, 10, 12, null],
      melody: [null, null, 4, null, null, 3, null, null, null, null, 4, null, 5, null, 3, null]
    },
    funk: {
      label: "🕺 Funk", tempo: 104,
      kick: [0, 7, 10], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14],
      bass: [0, null, null, 0, null, null, 10, null, 0, null, 12, null, null, 10, null, 7],
      melody: [4, null, null, 3, null, null, 2, null, null, 4, null, null, 3, null, 1, null]
    },
    chill: {
      label: "🌙 Chill", tempo: 92,
      kick: [0, 10], snare: [8], hat: [4, 12],
      bass: [0, null, null, null, null, null, 7, null, null, null, 0, null, null, null, 10, null],
      melody: [null, null, 2, null, null, null, 4, null, null, 3, null, null, null, null, 1, null]
    }
  };
  var DJ_ROOTS = [45, 41, 48, 43];              /* A2 · F2 · C3 · G2 */
  var DJ_CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
  var DJ_SCALE = [69, 72, 74, 76, 79, 81];      /* A minor pentatonic-ish */

  R("gesture-dj", function (root, h) {
    var stage = makeStage(h, "Gesture DJ visualiser. Move your hand up and down to change " +
      "the filter brightness, left and right for tempo, and pinch to play or pause. " +
      "Sliders below do the same without a camera.");
    var ctx = stage.ctx;
    var hand = handTracker();
    var kit = audioKit();
    kit.setVolume(0.85);

    var vibe = "house";
    var tempo = DJ_VIBES.house.tempo;
    var cutoff = 3200;
    var echo = 0.32;
    var playing = false, audioReady = false;
    var step = 0, nextStepTime = 0, schedTimer = null;
    var stepQueue = [];       /* {step, bar, time} for the visualiser */
    var visualStep = -1, visualBar = 0, beatPulse = 0;
    var pinchArmed = true, lastPinchToggle = 0, pinchHintShown = false;
    var graph = null;         /* {filter, delay, feedback, wet} */
    var bars = [];
    for (var bi = 0; bi < 36; bi++) bars.push(0);

    var readout = h.note("Press ▶ Start audio to hear the loop. Then move your hand: " +
      "up/down = filter brightness, left/right = tempo, pinch = play/pause. " +
      "The sliders do exactly the same without a camera.");
    readout.setAttribute("aria-live", "polite");
    readout.style.fontSize = "17px";
    readout.style.fontWeight = "600";
    var lastReadoutAt = 0;
    function refreshReadout(force) {
      var now = performance.now();
      if (!force && now - lastReadoutAt < 180) return;
      lastReadoutAt = now;
      readout.textContent = (playing ? "▶ Playing" : audioReady ? "⏸ Paused" : "🎧 Ready") +
        " · " + DJ_VIBES[vibe].label + " · Tempo " + tempo + " BPM · Filter " +
        (cutoff >= 1000 ? (cutoff / 1000).toFixed(1) + " kHz" : cutoff + " Hz") +
        " · Echo " + Math.round(echo * 100) + "%" +
        (hand.seen ? " · ✋ hand controlling" : "");
    }

    /* Audio graph: master → filter → dry → speakers, with a feedback
       echo tapped off the filter. Built once, on the Start press. */
    function buildGraph() {
      kit.ensure();
      if (graph) return;
      var ac = kit.ctx;
      kit.master.disconnect();
      var filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      filter.Q.value = 6;
      var dry = ac.createGain(); dry.gain.value = 0.9;
      var delay = ac.createDelay(2);
      delay.delayTime.value = 60 / tempo * 0.75; /* dotted eighth */
      var feedback = ac.createGain(); feedback.gain.value = 0.38;
      var wet = ac.createGain(); wet.gain.value = echo;
      kit.master.connect(filter);
      filter.connect(dry); dry.connect(ac.destination);
      filter.connect(delay);
      delay.connect(feedback); feedback.connect(delay);
      delay.connect(wet); wet.connect(ac.destination);
      graph = { filter: filter, delay: delay, feedback: feedback, wet: wet };
      audioReady = true;
    }
    function applyParams() {
      if (!graph) return;
      var t = kit.ctx.currentTime;
      graph.filter.frequency.setTargetAtTime(cutoff, t, 0.05);
      graph.delay.delayTime.setTargetAtTime(60 / tempo * 0.75, t, 0.08);
      graph.wet.gain.setTargetAtTime(echo, t, 0.05);
    }

    /* --- synthesised instruments (all routed through the filter) --- */
    function kickAt(t) {
      kit.tone(t, 0.26, "sine", 145, 44, 0.95);
      kit.noise(t, 0.03, "highpass", 3000, 0.1);
    }
    function snareAt(t) {
      kit.noise(t, 0.16, "bandpass", 1900, 0.42);
      kit.tone(t, 0.1, "triangle", 196, 150, 0.3);
    }
    function hatAt(t, open) {
      kit.noise(t, open ? 0.22 : 0.05, "highpass", 8000, open ? 0.2 : 0.16);
    }
    function bassAt(t, midi, dur) {
      var f = noteFreq(midi);
      kit.tone(t, dur, "sawtooth", f, f, 0.16);
      kit.tone(t, dur, "sine", f, f, 0.3);
    }
    function pluckAt(t, midi) {
      var f = noteFreq(midi);
      kit.tone(t, 0.34, "triangle", f, f, 0.24);
      kit.tone(t, 0.18, "sine", f * 2, f * 2, 0.07);
    }
    function padAt(t, midis, dur) {
      var ac = kit.ctx;
      midis.forEach(function (midi) {
        [-6, 6].forEach(function (cents) {
          var osc = ac.createOscillator();
          osc.type = "sawtooth";
          osc.frequency.value = noteFreq(midi);
          osc.detune.value = cents;
          var g = ac.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.028, t + dur * 0.3);
          g.gain.linearRampToValueAtTime(0, t + dur);
          osc.connect(g); g.connect(kit.master);
          osc.start(t); osc.stop(t + dur + 0.05);
        });
      });
    }

    function scheduleStep(s, t) {
      var v = DJ_VIBES[vibe];
      var bar = Math.floor(s / 16) % 4;
      var i = s % 16;
      var stepDur = 60 / tempo / 4;
      if (v.kick.indexOf(i) >= 0) kickAt(t);
      if (v.snare.indexOf(i) >= 0) snareAt(t);
      if (v.hat.indexOf(i) >= 0) hatAt(t, i === 14);
      else if (vibe === "house" && i % 2 === 1) hatAt(t, false);
      var bassNote = v.bass[i];
      if (bassNote != null) bassAt(t, DJ_ROOTS[bar] + bassNote, stepDur * 1.8);
      var mel = v.melody[i];
      if (mel != null) pluckAt(t, DJ_SCALE[clamp(mel, 0, DJ_SCALE.length - 1)]);
      if (i === 0) padAt(t, DJ_CHORDS[bar], stepDur * 16);
      stepQueue.push({ step: i, bar: bar, time: t });
      if (stepQueue.length > 64) stepQueue.shift();
    }
    function schedulerTick() {
      if (!playing || !kit.ctx) return;
      while (nextStepTime < kit.ctx.currentTime + 0.14) {
        scheduleStep(step, nextStepTime);
        nextStepTime += 60 / tempo / 4;
        step++;
      }
    }
    function setPlaying(on) {
      if (on) {
        buildGraph();
        applyParams();
        if (!playing) {
          playing = true;
          stepQueue = [];
          nextStepTime = kit.ctx.currentTime + 0.06;
          schedTimer = setInterval(schedulerTick, 25);
          schedulerTick();
        }
      } else {
        playing = false;
        if (schedTimer) clearInterval(schedTimer);
        schedTimer = null;
      }
      startBtn.textContent = playing ? "⏸ Pause" : "▶ Start audio";
      startBtn.setAttribute("aria-pressed", playing ? "true" : "false");
      refreshReadout(true);
    }

    var startBtn = bigBtn(h, "▶ Start audio", function () {
      try { setPlaying(!playing); }
      catch (e) { h.toast(e.message, true); }
    });
    startBtn.setAttribute("aria-pressed", "false");

    /* Sliders = the no-camera fallback, and they mirror hand control. */
    var tempoSlider = sliderField(h, "Tempo (hand left ↔ right)", 84, 144, tempo, " BPM",
      function (v) { tempo = v; applyParams(); refreshReadout(); });
    var filterSlider = sliderField(h, "Filter brightness (hand down ↕ up)", 180, 9000, cutoff, " Hz",
      function (v) { cutoff = v; applyParams(); refreshReadout(); }, 10);
    var echoSlider = sliderField(h, "Echo", 0, 70, Math.round(echo * 100), "%",
      function (v) { echo = v / 100; applyParams(); refreshReadout(); });
    var volumeSlider = sliderField(h, "Volume", 0, 100, 85, "%",
      function (v) { kit.setVolume(v / 100); });

    var vibeBtns = {};
    var vibeRow = h.el("div");
    vibeRow.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:8px 0";
    vibeRow.setAttribute("role", "group");
    vibeRow.setAttribute("aria-label", "Music style");
    Object.keys(DJ_VIBES).forEach(function (key) {
      var b = bigBtn(h, DJ_VIBES[key].label, function () {
        vibe = key;
        tempo = DJ_VIBES[key].tempo;
        tempoSlider.set(tempo);
        applyParams();
        syncVibes();
        refreshReadout(true);
      }, "ghost");
      b.style.flex = "1 1 120px";
      vibeBtns[key] = b;
      vibeRow.appendChild(b);
    });
    function syncVibes() {
      Object.keys(vibeBtns).forEach(function (key) {
        var active = key === vibe;
        vibeBtns[key].setAttribute("aria-pressed", active ? "true" : "false");
        vibeBtns[key].style.outline = active ? "3px solid rgba(56,189,248,0.8)" : "none";
      });
    }
    syncVibes();

    function onHand(lm) {
      hand.update(lm, stage.canvas.width, stage.canvas.height);
      if (!hand.seen || !hand.point) { pinchArmed = true; return; }
      var nx = hand.point.x / stage.canvas.width;
      var ny = hand.point.y / stage.canvas.height;
      /* Smooth toward the hand so the music glides instead of jittering. */
      var targetCutoff = cutoffFromHeight(ny);
      var targetTempo = tempoFromX(nx);
      cutoff = Math.round(cutoff + (targetCutoff - cutoff) * 0.35);
      tempo = Math.round(tempo + (targetTempo - tempo) * 0.25);
      filterSlider.set(cutoff);
      tempoSlider.set(tempo);
      applyParams();
      refreshReadout();

      /* Pinch toggles play/pause — edge-triggered, must release first. */
      if (hand.pinchRatio > 0.52) pinchArmed = true;
      var now = performance.now();
      if (hand.pinch && pinchArmed && now - lastPinchToggle > 800) {
        pinchArmed = false;
        lastPinchToggle = now;
        if (!audioReady) {
          if (!pinchHintShown) {
            pinchHintShown = true;
            cam.setStatus("🤏 Pinch seen! Press ▶ Start audio once first (browser autoplay " +
              "rules), then pinch to play/pause hands-free.");
          }
        } else {
          try { setPlaying(!playing); } catch (e) { h.toast(e.message, true); }
        }
      }
    }

    var cam = cameraControls(h, stage, {
      onFrame: onHand,
      onResize: function () { /* normalised hand control: nothing to scale */ },
      readyMsg: "📷 Camera on — hand up/down = brightness, left/right = tempo, pinch = play/pause. " +
        "Your video stays on this device and is never uploaded.",
      fallbackMsg: "The sliders below control everything without a camera.",
      onStopped: function () { hand.reset(); pinchArmed = true; }
    });

    function frame(dt) {
      var W = stage.canvas.width, H = stage.canvas.height;
      var cameraOn = cam.session.isRunning();

      /* Advance the visual step to whatever is sounding right now. */
      if (playing && kit.ctx) {
        while (stepQueue.length && stepQueue[0].time <= kit.ctx.currentTime) {
          var ev = stepQueue.shift();
          visualStep = ev.step;
          visualBar = ev.bar;
          if (ev.step % 4 === 0) beatPulse = 1;
        }
      }
      beatPulse = Math.max(0, beatPulse - dt * 3.2);

      drawBackdrop(ctx, W, H, cameraOn, "#3b1d63", "#100826");

      /* Spectrum-style bars: height follows filter brightness + beat. */
      var bright = 1 - heightFromCutoff(cutoff); /* 0 muffled … 1 bright */
      var bw = W / bars.length;
      for (var i = 0; i < bars.length; i++) {
        var wave = playing
          ? (0.35 + 0.65 * Math.abs(Math.sin(i * 0.7 + performance.now() / 240 + visualStep))) *
            (0.25 + bright * 0.95) * (0.55 + beatPulse * 0.7)
          : 0.06 + bright * 0.1;
        bars[i] += (clamp(wave, 0, 1.15) - bars[i]) * clamp(dt * 14, 0, 1);
        var bh = bars[i] * H * 0.52;
        var hue = 265 - bright * 90 - i * 1.6;
        var grad = ctx.createLinearGradient(0, H - bh, 0, H);
        grad.addColorStop(0, "hsla(" + hue + ",95%,72%,0.95)");
        grad.addColorStop(1, "hsla(" + (hue + 50) + ",95%,45%,0.25)");
        ctx.fillStyle = grad;
        roundRect(ctx, i * bw + 3, H - bh, bw - 6, bh, 7);
        ctx.fill();
      }

      /* Beat dots: 16 steps, current one lit. */
      var dotY = 96, dotGap = Math.min(44, (W - 120) / 15);
      var dotX0 = W / 2 - dotGap * 7.5;
      for (var d = 0; d < 16; d++) {
        var isNow = playing && d === visualStep;
        ctx.save();
        ctx.beginPath();
        ctx.arc(dotX0 + d * dotGap, dotY, isNow ? 13 : d % 4 === 0 ? 8 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = isNow ? "#ffffff"
          : d % 4 === 0 ? "rgba(251,191,36,0.9)" : "rgba(255,255,255,0.35)";
        if (isNow) { ctx.shadowColor = "#38bdf8"; ctx.shadowBlur = 22; }
        ctx.fill();
        ctx.restore();
      }

      /* Centre disc that pulses on the beat. */
      var cx = W / 2, cy = H * 0.42;
      var discR = Math.min(W, H) * (0.13 + beatPulse * 0.018);
      ctx.save();
      var disc = ctx.createRadialGradient(cx - discR * 0.4, cy - discR * 0.4, discR * 0.1, cx, cy, discR);
      disc.addColorStop(0, "#f0abfc");
      disc.addColorStop(0.55, "#8b5cf6");
      disc.addColorStop(1, "#312e81");
      ctx.shadowColor = "#a78bfa";
      ctx.shadowBlur = reducedMotion() ? 10 : 34 + beatPulse * 30;
      ctx.fillStyle = disc;
      ctx.beginPath(); ctx.arc(cx, cy, discR, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#0b1020";
      ctx.beginPath(); ctx.arc(cx, cy, discR * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.font = Math.round(discR * 0.62) + "px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(playing ? "🎧" : "🎵", cx, cy - discR * 0.02);
      ctx.restore();

      /* Hand control crosshair + guides. */
      if (hand.seen && hand.point) {
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(hand.point.x, 0); ctx.lineTo(hand.point.x, H);
        ctx.moveTo(0, hand.point.y); ctx.lineTo(W, hand.point.y);
        ctx.stroke();
        ctx.restore();
        drawFingertip(ctx, hand.point, hand.pinch ? "rgba(74,222,128,0.95)" : "rgba(240,171,252,0.9)");
        hudPill(ctx, clamp(hand.point.x, 110, W - 110), clamp(hand.point.y - 74, 8, H - 60),
          tempo + " BPM · " + (cutoff >= 1000 ? (cutoff / 1000).toFixed(1) + " kHz" : cutoff + " Hz"),
          "center");
      }

      hudPill(ctx, 16, 14, DJ_VIBES[vibe].label, "left");
      hudPill(ctx, W - 16, 14, playing ? "▶ " + tempo + " BPM" : "⏸ " + tempo + " BPM", "right");
      if (!audioReady) {
        drawPanel(ctx, W, H, "🎧 Gesture DJ", [
          "A live loop — beat, bass, chords and melody,",
          "synthesised in your browser. No audio files.",
          "Press ▶ Start audio below, then conduct it:",
          "✋ hand up = brighter · hand right = faster",
          "🤏 pinch = play / pause · sliders work too"
        ]);
      }
    }

    startLoop(stage, frame, function () {
      cam.session.stop();
      setPlaying(false);
      kit.close();
    });
    refreshReadout(true);

    root.append(
      h.note("Conduct a live electronic loop with your hand — height controls the filter, " +
        "side-to-side controls tempo, pinch plays/pauses. Sliders do it all without a camera. " +
        "Every sound is synthesised live; there are no audio files."),
      h.actions(startBtn),
      cam.actions,
      stage.wrap,
      cam.status,
      readout,
      vibeRow,
      tempoSlider.wrap,
      filterSlider.wrap,
      h.row(echoSlider.wrap, volumeSlider.wrap),
      h.el("h3", null, "How to play"),
      legendList(h, [
        "▶ Press Start audio first (browsers block sound until you tap something). Pick House, Funk or Chill.",
        "📷 With camera: press Start camera and move one hand — up/down sweeps the filter from muffled to bright, left/right changes tempo from 84 to 144 BPM, and a pinch (thumb + index fingertips together) toggles play/pause. Release the pinch before pinching again.",
        "🖱️ Without camera: drag the tempo, filter and echo sliders while it plays — same controls, same loop."
      ]),
      h.note("Tips: good light on your hand helps tracking; keep your hand in frame about an " +
        "arm's length away and move smoothly — the music glides after your hand. " + PRIVACY_NOTE)
    );
  });
})();
