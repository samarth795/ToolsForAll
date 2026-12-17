/* ToolsForAll — Batch 6 camera tools (Daily & Fun).
   Local only: no token, no API key, no server inference, no uploads.
   Camera video is processed entirely on the visitor's device and is never
   uploaded or recorded. The two MediaPipe models below are downloaded once
   (pinned CDN, only when one of these tool pages is used) and then run in
   the browser, mirroring batch5-camera.js / batch5-camera2.js.
   Every tool also has a no-camera fallback (photo upload / manual capture /
   clickable guide), and the camera only ever starts from an explicit
   Start button press. */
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
  var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

  /* =====================================================================
     Pure logic (no DOM, no camera) — exposed as window.TFABatch6Camera2
     so it can be unit-tested headlessly with simulated landmarks.
     ===================================================================== */

  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function avgPt(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  /* ---------- smile scoring from face landmarks ----------
     MediaPipe face mesh indices used:
       61 / 291 mouth corners · 13 upper inner lip · 14 lower inner lip
       33/133 and 362/263 eye corners (eye centres = inter-eye scale)
     A smile widens the mouth relative to the eyes and lifts the mouth
     corners above the lip centre. Both cues are scale-free ratios, so
     distance from the camera does not matter. Mouth openness is reported
     but barely scored (talking opens the mouth without smiling).
     Returns { score: 0..100, widthRatio, cornerLift, openness } or null. */
  function smileScore(lm) {
    if (!lm || lm.length < 292) return null;
    var need = [61, 291, 13, 14, 33, 133, 362, 263];
    for (var i = 0; i < need.length; i++) {
      var p = lm[need[i]];
      if (!p || !isNum(p.x) || !isNum(p.y)) return null;
    }
    var eyeA = avgPt(lm[33], lm[133]);
    var eyeB = avgPt(lm[362], lm[263]);
    var eyeD = dist(eyeA, eyeB);
    var mouthW = dist(lm[61], lm[291]);
    if (eyeD < 1e-6 || mouthW < 1e-6) return null;
    var lipCentre = avgPt(lm[13], lm[14]);
    var cornerAvgY = (lm[61].y + lm[291].y) / 2;
    var widthRatio = mouthW / eyeD;                 /* ~0.8 neutral, ~1.05+ big smile */
    var cornerLift = (lipCentre.y - cornerAvgY) / mouthW; /* >0 corners lifted */
    var openness = dist(lm[13], lm[14]) / mouthW;
    var widthPart = clamp((widthRatio - 0.74) / 0.30, 0, 1);
    var liftPart = clamp((cornerLift + 0.01) / 0.14, 0, 1);
    var openPart = clamp(openness / 0.45, 0, 1);
    var score = Math.round(100 * clamp(
      widthPart * 0.52 + liftPart * 0.40 + openPart * 0.08, 0, 1));
    return {
      score: score,
      widthRatio: widthRatio,
      cornerLift: cornerLift,
      openness: openness
    };
  }

  /* ---------- ASL fingerspelling classifier (rule-based, approximate) ----------
     Landmarks: 21 points, MediaPipe order:
       0 wrist · thumb 1-4 (tip 4) · index 5-8 (tip 8) ·
       middle 9-12 (tip 12) · ring 13-16 (tip 16) · pinky 17-20 (tip 20)
     Assumes palm facing the camera, hand roughly upright (except G/H/P/Q,
     which are defined by pointing sideways/down). Every threshold is a
     ratio of hand size (wrist -> middle knuckle), so distance is free.
     This is a best-effort pattern match, NOT real sign-language
     recognition: lighting, angle and hand shape all affect it. Letters
     that need motion (J, Z) or a thumb hidden under curled fingers
     (E, M, N) are deliberately not claimed. */
  var ASL_SUPPORTED = ["A", "B", "C", "D", "F", "G", "H", "I", "K", "L",
    "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y"];
  var ASL_GUIDE = {
    A: "Fist, thumb resting up alongside your index finger.",
    B: "Four fingers straight up together, thumb folded across your palm.",
    C: "Curve all fingers and thumb like holding a cup, shaped as a C.",
    D: "Index finger up; middle finger curves down to touch your thumb tip.",
    E: "Fingers curled tight down, thumb tucked under them. (Guide only — too similar to S for the camera.)",
    F: "Index fingertip touches thumb tip in a circle; other three fingers up.",
    G: "Index finger pointing sideways, other fingers curled.",
    H: "Index and middle fingers together, pointing sideways.",
    I: "Pinky finger up, other fingers curled, thumb across the front.",
    J: "Like I, then draw a J in the air. (Guide only — it needs motion.)",
    K: "Index and middle up in a V, thumb tip touching the middle finger's base.",
    L: "Index up, thumb out sideways — an L shape.",
    M: "Fist with thumb tucked under three fingers. (Guide only — thumb is hidden.)",
    N: "Fist with thumb tucked under two fingers. (Guide only — thumb is hidden.)",
    O: "All fingertips curve round to meet your thumb tip, shaped as an O.",
    P: "Like K, but pointing down.",
    Q: "Like G, but pointing down.",
    R: "Index and middle up and crossed over each other.",
    S: "Fist, thumb lying across the front of your fingers.",
    T: "Fist, thumb tip poking up between index and middle fingers.",
    U: "Index and middle up, pressed together.",
    V: "Index and middle up, spread apart in a V.",
    W: "Index, middle and ring up spread; pinky held down by thumb.",
    X: "Index finger hooked like a claw, other fingers curled.",
    Y: "Thumb and pinky out, middle fingers curled.",
    Z: "Index finger draws a Z in the air. (Guide only — it needs motion.)"
  };

  function validHand(lm) {
    if (!lm || lm.length < 21) return false;
    for (var i = 0; i < 21; i++) {
      if (!lm[i] || !isNum(lm[i].x) || !isNum(lm[i].y)) return false;
    }
    return true;
  }
  /* Per-finger shape: straightness = |mcp->tip| / sum of segment lengths
     (1 = perfectly straight, lower = curled); reach = tip-vs-pip distance
     from the wrist (rotation-proof extension test, as in batch5-camera). */
  function fingerShape(lm, mcp, pip, dip, tip) {
    var seg = dist(lm[mcp], lm[pip]) + dist(lm[pip], lm[dip]) + dist(lm[dip], lm[tip]);
    var straight = seg > 1e-9 ? dist(lm[mcp], lm[tip]) / seg : 0;
    var pipD = dist(lm[pip], lm[0]);
    var reach = pipD > 1e-9 ? dist(lm[tip], lm[0]) / pipD : 0;
    return {
      straight: straight,
      reach: reach,
      extended: reach > 1.07 && straight > 0.82,
      semi: reach > 0.95 && straight > 0.55
    };
  }
  function aslFeatures(lm) {
    if (!validHand(lm)) return null;
    var size = dist(lm[0], lm[9]) || dist(lm[0], lm[5]);
    if (!size) return null;
    var f = {
      size: size,
      index: fingerShape(lm, 5, 6, 7, 8),
      middle: fingerShape(lm, 9, 10, 11, 12),
      ring: fingerShape(lm, 13, 14, 15, 16),
      pinky: fingerShape(lm, 17, 18, 19, 20),
      /* Thumb "out" when its tip is clearly farther from the pinky knuckle
         than its IP joint — folded across the palm points toward the pinky. */
      thumbOut: dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.05,
      thumbTip: lm[4],
      /* Normalised tip-to-tip / tip-to-knuckle gaps (divide by hand size). */
      gap: function (a, b) { return dist(lm[a], lm[b]) / size; }
    };
    f.up = {
      index: f.index.extended, middle: f.middle.extended,
      ring: f.ring.extended, pinky: f.pinky.extended
    };
    f.upCount = (f.up.index ? 1 : 0) + (f.up.middle ? 1 : 0) +
      (f.up.ring ? 1 : 0) + (f.up.pinky ? 1 : 0);
    /* Direction the index finger points (mcp -> tip), y down = +y. */
    var idxLen = Math.max(dist(lm[5], lm[8]), 1e-9);
    f.indexDir = { x: (lm[8].x - lm[5].x) / idxLen, y: (lm[8].y - lm[5].y) / idxLen };
    var midLen = Math.max(dist(lm[9], lm[12]), 1e-9);
    f.middleDir = { x: (lm[12].x - lm[9].x) / midLen, y: (lm[12].y - lm[9].y) / midLen };
    return f;
  }

  /* Returns { letter: "A".."Y" | "?", confidence: 0..1, features }.
     "?" means the hand shape did not match a supported letter well. */
  function classifyASL(lm) {
    var f = aslFeatures(lm);
    if (!f) return { letter: "?", confidence: 0, features: null };
    var up = f.up, size = f.size;
    function done(letter, conf) {
      return { letter: letter, confidence: clamp(conf, 0, 1), features: f };
    }
    var thumbToIndexTip = f.gap(4, 8);
    var thumbToMiddleTip = f.gap(4, 12);
    var avgStraight = (f.index.straight + f.middle.straight +
      f.ring.straight + f.pinky.straight) / 4;

    /* --- O: every fingertip curves in to meet the thumb tip --- */
    var tipsToThumb = [thumbToIndexTip, thumbToMiddleTip, f.gap(4, 16), f.gap(4, 20)];
    var maxTipGap = Math.max.apply(null, tipsToThumb);
    if (thumbToIndexTip < 0.42 && maxTipGap < 0.85 && avgStraight < 0.92 &&
        lm[8].y < lm[5].y - size * 0.02 &&
        !(up.middle && up.ring && up.pinky)) {
      return done("O", 0.9 - maxTipGap * 0.3);
    }
    /* --- F: index+thumb circle, other three fingers up --- */
    if (up.middle && up.ring && up.pinky && thumbToIndexTip < 0.38) {
      return done("F", 0.92 - thumbToIndexTip * 0.4);
    }
    /* --- four fingers up: straight = B, curved arc = C --- */
    if (f.upCount === 4) {
      if (avgStraight < 0.9 && f.thumbOut && thumbToIndexTip > 0.45) {
        return done("C", 0.75);
      }
      return done("B", avgStraight > 0.93 ? 0.9 : 0.7);
    }
    /* --- C with fingers too curved to count as "extended" --- */
    if (f.index.semi && f.middle.semi && f.ring.semi && f.pinky.semi &&
        avgStraight > 0.58 && avgStraight < 0.9 && f.thumbOut &&
        thumbToIndexTip > 0.5 && thumbToIndexTip < 1.6 &&
        lm[8].y < lm[5].y && lm[20].y < lm[17].y) {
      return done("C", 0.72);
    }
    /* --- W: three fingers up, pinky down --- */
    if (up.index && up.middle && up.ring && !up.pinky) return done("W", 0.88);
    /* --- two fingers up: index + middle --- */
    if (up.index && up.middle && !up.ring && !up.pinky) {
      var dirY = (f.indexDir.y + f.middleDir.y) / 2;
      var dirX = (Math.abs(f.indexDir.x) + Math.abs(f.middleDir.x)) / 2;
      if (dirY > 0.55) return done("P", 0.8);          /* pointing down */
      if (dirX > 0.72 && Math.abs(dirY) < 0.6) return done("H", 0.8); /* sideways */
      /* R: tips crossed — tip order flipped vs knuckle order. */
      var knuckleOrder = Math.sign(lm[9].x - lm[5].x) || 1;
      var tipOrder = Math.sign(lm[12].x - lm[8].x) || 1;
      if (knuckleOrder !== tipOrder && f.gap(8, 12) < 0.45) return done("R", 0.78);
      /* K: thumb tip up between the two fingers, touching middle base. */
      var thumbBetween = lm[4].x > Math.min(lm[5].x, lm[9].x) - size * 0.15 &&
        lm[4].x < Math.max(lm[5].x, lm[9].x) + size * 0.15;
      if (thumbBetween && lm[4].y < lm[9].y + size * 0.1 && f.gap(4, 10) < 0.55) {
        return done("K", 0.8);
      }
      var spread = f.gap(8, 12);
      return spread < 0.34 ? done("U", 0.86) : done("V", 0.86);
    }
    /* --- Y: thumb + pinky out, middle fingers curled --- */
    if (up.pinky && !up.index && !up.middle && !up.ring && f.thumbOut &&
        f.gap(4, 20) > 0.9) {
      return done("Y", 0.88);
    }
    /* --- I: pinky only --- */
    if (up.pinky && !up.index && !up.middle && !up.ring) return done("I", 0.88);
    /* --- index only (or index hooked): D / G / Q / L / X --- */
    if (!up.middle && !up.ring && !up.pinky && (up.index || f.index.semi)) {
      if (!up.index && f.index.straight < 0.85 && lm[8].y < lm[6].y + size * 0.2) {
        return done("X", 0.7);                          /* hooked index */
      }
      if (up.index) {
        if (f.indexDir.y > 0.55) return done("Q", 0.8); /* pointing down */
        if (Math.abs(f.indexDir.x) > 0.72 && Math.abs(f.indexDir.y) < 0.6) {
          return done("G", 0.8);                        /* pointing sideways */
        }
        /* L: thumb stuck out sideways, far from the index knuckle. */
        if (f.thumbOut && f.gap(4, 5) > 0.55 && Math.abs(lm[4].y - lm[5].y) < size * 0.55) {
          return done("L", 0.87);
        }
        /* D: thumb tip meets the curled middle fingertip. */
        if (thumbToMiddleTip < 0.5) return done("D", 0.87 - thumbToMiddleTip * 0.3);
        return done("D", 0.55); /* plain point-up: closest supported letter */
      }
    }
    /* --- fist family: A / S / T (no finger extended) --- */
    if (f.upCount === 0) {
      var thumbHigh = lm[4].y < lm[6].y - size * 0.05;   /* tip above index PIP */
      var thumbNearIndex = f.gap(4, 6) < 0.55;
      var thumbBetweenKnuckles =
        lm[4].x > Math.min(lm[5].x, lm[9].x) + size * 0.02 &&
        lm[4].x < Math.max(lm[5].x, lm[9].x) - size * 0.01 &&
        lm[4].y < lm[9].y + size * 0.05 && lm[4].y > lm[6].y - size * 0.45;
      if (thumbBetweenKnuckles) return done("T", 0.66);
      /* A: thumb up alongside the index finger — tip on the index side of
         the fist (not across toward the middle finger, as in S), above
         the index knuckle. Works for either hand. */
      var thumbOnIndexSide =
        (lm[4].x - lm[9].x) * (lm[5].x - lm[9].x) > 0 &&
        Math.abs(lm[4].x - lm[5].x) < size * 0.38;
      if (thumbOnIndexSide && lm[4].y < lm[5].y && (f.thumbOut || thumbHigh)) {
        return done("A", 0.8);
      }
      if (thumbHigh && thumbNearIndex) return done("A", 0.75);
      if (f.thumbOut && thumbHigh) return done("A", 0.68);
      /* Thumb lying across the front of the curled fingers = S. */
      return done("S", 0.72);
    }
    return done("?", 0.3);
  }

  G.TFABatch6Camera2 = {
    smileScore: smileScore,
    classifyASL: classifyASL,
    aslFeatures: aslFeatures,
    ASL_SUPPORTED: ASL_SUPPORTED.slice(),
    ASL_GUIDE: ASL_GUIDE
  };

  /* ================= shared camera + MediaPipe plumbing ================= */
  var REDUCED_MOTION = false;
  try {
    REDUCED_MOTION = !!(G.matchMedia &&
      G.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) { /* headless */ }

  function mediaError(e) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError"))
      return "Camera permission was denied. Click the camera icon in your browser's " +
        "address bar, allow camera access for this site, then press Start again.";
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError"))
      return "No camera was found on this device. Plug one in (or check it is not " +
        "disabled in system settings) and press Start again.";
    if (e && e.name === "NotReadableError")
      return "Your camera is busy — another app or tab may be using it. Close that " +
        "and press Start again.";
    if (e && e.name === "AbortError")
      return "Starting the camera was interrupted. Press Start to try again.";
    return "Could not start the camera" + (e && e.message ? ": " + e.message : ".");
  }
  function cameraUnavailableReason() {
    if (G.isSecureContext === false)
      return "Camera access needs a secure page (HTTPS or localhost). This page is " +
        "not in a secure context, so the browser will not share the camera here.";
    if (typeof navigator === "undefined" || !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia)
      return "This browser does not support camera access. Try a recent Chrome, " +
        "Edge, Firefox or Safari over HTTPS.";
    return null;
  }
  function withTimeout(promise, ms, msg) {
    return Promise.race([
      promise,
      new Promise(function (resolve, reject) {
        setTimeout(function () {
          var err = new Error(msg);
          err.tfaTimeout = true;
          reject(err);
        }, ms);
      })
    ]);
  }
  var MODEL_TIMEOUT = 90000;
  var MODEL_TIMEOUT_MSG = "The on-device model is taking too long to download. " +
    "Check your internet connection and press Start to retry — your camera video " +
    "has not been uploaded anywhere.";
  function modelErrorText(e, what) {
    if (e && e.tfaTimeout) return e.message;
    return "The " + what + " model could not load (" +
      ((e && e.message) || "unknown error") + "). It downloads once from a pinned " +
      "CDN — check your internet connection (an ad-blocker can block it too) and " +
      "press Start to retry. Your camera video was never uploaded.";
  }

  /* One shared landmarker per kind across these tools. GPU delegate first
     (faster), CPU fallback (most compatible). Cache cleared on failure so
     pressing Start again retries cleanly. */
  var mpPromise = null;
  var modelCache = {};   /* kind -> Promise<model> */
  var modelDelegate = {}; /* kind -> "GPU" | "CPU" */
  var forceCpu = {};      /* kind -> true after a GPU failure */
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
  function getModel(kind) {
    if (!modelCache[kind]) {
      modelCache[kind] = (async function () {
        var mp = await loadMediaPipe();
        function make(delegate) {
          var base = {
            baseOptions: {
              modelAssetPath: kind === "hand" ? HAND_MODEL : FACE_MODEL,
              delegate: delegate
            },
            runningMode: "VIDEO",
            minDetectionConfidence: 0.5,
            minPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5
          };
          if (kind === "hand") {
            return mp.mod.HandLandmarker.createFromOptions(mp.vision, {
              baseOptions: base.baseOptions, runningMode: "VIDEO", numHands: 1,
              minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5,
              minTrackingConfidence: 0.5
            });
          }
          return mp.mod.FaceLandmarker.createFromOptions(mp.vision, {
            baseOptions: base.baseOptions, runningMode: "VIDEO", numFaces: 1,
            minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
            outputFaceBlendshapes: false,
            outputFacialTransformationMatrixes: false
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
  function invalidateModel(kind) { delete modelCache[kind]; }

  /* ---------- small UI helpers (44px+ touch targets, shiny) ---------- */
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
  function chipRow(h, options, current, onPick) {
    /* options: [[value, label], …]; returns { wrap, set(value), get() } */
    var value = current;
    var btns = {};
    var wrap = actionsWrap(h);
    function paint() {
      options.forEach(function (o) {
        var b = btns[o[0]];
        var on = value === o[0];
        b.className = "btn " + (on ? "primary" : "ghost");
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.style.cssText = "min-height:48px;padding:10px 16px;font-size:15px;font-weight:700" +
          (on ? ";box-shadow:0 4px 16px rgba(124,58,237,.45)" : "");
      });
    }
    options.forEach(function (o) {
      var b = bigBtn(h, o[1], function () { value = o[0]; paint(); onPick(o[0]); }, "ghost");
      btns[o[0]] = b;
      wrap.appendChild(b);
    });
    paint();
    return {
      wrap: wrap,
      set: function (v) { value = v; paint(); },
      get: function () { return value; }
    };
  }
  function sliderField(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    r.style.cssText = "flex:1 1 180px;min-height:44px";
    r.setAttribute("aria-label", label);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    lab.style.cssText = "min-width:56px;font-weight:700";
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      if (onInput) onInput(+r.value);
    });
    return { input: r, wrap: h.field(label, h.row(r, lab)) };
  }
  function privacyNote(h, what) {
    return h.note("🔒 Private by design: the camera only starts when you press Start, " +
      "and video stays on this device — processed in your browser, never uploaded, " +
      "never recorded. The " + what + " model downloads once from a pinned CDN; " +
      "after that, tracking runs locally. Press Stop and the camera light goes off.");
  }
  function sectionLabel(h, text) {
    var p = h.el("p", null, h.esc(text));
    p.style.cssText = "font-weight:800;font-size:16px;margin:14px 0 2px";
    return p;
  }

  /* Responsive stage: mirrored video + overlay canvas + hint + centre badge
     (countdown / flash messages). Stage aspect follows the camera so
     landmark coordinates line up with the picture (no cover-crop drift). */
  function makeStage(h, ariaLabel) {
    var wrap = h.el("div");
    wrap.style.cssText = "position:relative;width:100%;max-width:760px;margin:12px auto;" +
      "aspect-ratio:4/3;background:radial-gradient(120% 120% at 50% 0%,#1e293b 0%,#0b1020 70%);" +
      "border-radius:16px;overflow:hidden;border:2px solid rgba(167,139,250,.55);" +
      "box-shadow:0 10px 34px rgba(124,58,237,.28)";
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("aria-label", ariaLabel);
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "object-fit:cover;transform:scaleX(-1);display:none";
    var photo = h.canvas(1280, 960);
    photo.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none";
    var overlay = h.canvas(1280, 960);
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "pointer-events:none";
    var hint = h.el("div", null, "📷 Camera preview will appear here");
    hint.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;" +
      "justify-content:center;color:#e5e7eb;font-size:17px;text-align:center;padding:20px";
    var badge = h.el("div");
    badge.setAttribute("aria-hidden", "true");
    badge.style.cssText = "position:absolute;inset:0;display:none;align-items:center;" +
      "justify-content:center;color:#ffffff;font-size:min(28vw,150px);font-weight:900;" +
      "text-shadow:0 4px 30px rgba(0,0,0,.7);pointer-events:none";
    var flash = h.el("div");
    flash.style.cssText = "position:absolute;inset:0;background:#ffffff;opacity:0;" +
      "pointer-events:none" + (REDUCED_MOTION ? "" : ";transition:opacity .45s");
    wrap.append(video, photo, overlay, hint, flash, badge);
    return { wrap: wrap, video: video, photo: photo, overlay: overlay,
             hint: hint, badge: badge, flash: flash };
  }
  function fitStageToVideo(stage) {
    var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
    if (!vw || !vh) return;
    stage.wrap.style.aspectRatio = vw + " / " + vh;
    stage.overlay.width = vw;
    stage.overlay.height = vh;
  }
  function clearOverlay(stage) {
    var ctx = stage.overlay.getContext("2d");
    ctx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
  }
  function showBadge(stage, text) {
    stage.badge.textContent = text || "";
    stage.badge.style.display = text ? "flex" : "none";
  }
  function flashStage(stage) {
    if (REDUCED_MOTION) return;
    stage.flash.style.transition = "none";
    stage.flash.style.opacity = "0.85";
    requestAnimationFrame(function () {
      stage.flash.style.transition = "opacity .45s";
      stage.flash.style.opacity = "0";
    });
  }
  /* Composite exactly what is on screen: mirrored video + overlay. */
  function snapshotCanvas(h, stage) {
    var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
    if (!vw || !vh) return null;
    var c = h.canvas(vw, vh);
    var ctx = c.getContext("2d");
    ctx.save();
    ctx.translate(vw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(stage.video, 0, 0, vw, vh);
    ctx.restore();
    ctx.drawImage(stage.overlay, 0, 0, vw, vh);
    return c;
  }

  /* Camera session: getUserMedia -> model -> RAF detect loop.
     hooks: onFrame(landmarksOrNull), onStatus(text), onError(message),
     onStream(), onStop(), onGone(). start() never throws — failures are
     reported via onError with a ready-to-show message. stop() stops every
     track + cancels RAF. If the tool is navigated away from, the loop
     notices the stage is disconnected and stops the camera by itself. */
  function cameraSession(stage, kind, hooks) {
    var stream = null, raf = null, running = false, starting = false;
    var token = 0, lastVideoTime = -1, detectErrors = 0, triedCpuRecovery = false;
    var what = kind === "hand" ? "hand-tracking" : "face-tracking";

    function stopTracks() {
      if (stream) stream.getTracks().forEach(function (t) {
        try { t.stop(); } catch (e) { /* ignore */ }
      });
      stream = null;
      try { stage.video.pause(); } catch (e) { /* ignore */ }
      stage.video.srcObject = null;
      stage.video.style.display = "none";
    }
    function stop(silent) {
      token++;
      running = false; starting = false;
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      stopTracks();
      clearOverlay(stage);
      showBadge(stage, "");
      if (!silent && hooks.onStop) hooks.onStop();
    }
    function fail(message) {
      stop(true);
      if (hooks.onError) hooks.onError(message);
    }
    function loop(myToken, landmarker) {
      if (!running || myToken !== token) return;
      if (!stage.wrap.isConnected) { stop(true); if (hooks.onGone) hooks.onGone(); return; }
      if (stage.video.readyState >= 2 && stage.video.currentTime !== lastVideoTime) {
        lastVideoTime = stage.video.currentTime;
        try {
          var result = landmarker.detectForVideo(stage.video, performance.now());
          detectErrors = 0;
          var lm = kind === "hand"
            ? (result && result.landmarks && result.landmarks[0])
            : (result && result.faceLandmarks && result.faceLandmarks[0]);
          hooks.onFrame(lm || null);
        } catch (e) {
          detectErrors++;
          if (detectErrors > 20) {
            /* GPU delegate can fail at inference time on some devices:
               rebuild on CPU once and keep going. */
            if (modelDelegate[kind] === "GPU" && !triedCpuRecovery) {
              triedCpuRecovery = true;
              forceCpu[kind] = true;
              invalidateModel(kind);
              detectErrors = 0;
              hooks.onStatus("Graphics acceleration failed — switching the " +
                what + " model to CPU mode…");
              withTimeout(getModel(kind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG)
                .then(function (cpu) {
                  if (running && myToken === token) {
                    raf = requestAnimationFrame(function () { loop(myToken, cpu); });
                  }
                })
                .catch(function (e2) {
                  if (myToken === token) fail("⚠️ " + modelErrorText(e2, what));
                });
              return;
            }
            fail("⚠️ " + what + " stopped working on this device. " +
              "Press Start to retry.");
            return;
          }
        }
      }
      if (running && myToken === token)
        raf = requestAnimationFrame(function () { loop(myToken, landmarker); });
    }
    async function start() {
      if (running || starting) return false;
      var unavailable = cameraUnavailableReason();
      if (unavailable) { fail("⚠️ " + unavailable); return false; }
      var myToken = ++token;
      starting = true;
      triedCpuRecovery = false;
      detectErrors = 0;
      hooks.onStatus("Waiting for camera permission…");
      try {
        var s;
        try {
          s = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          });
        } catch (e) {
          if (myToken === token) fail("⚠️ " + mediaError(e));
          return false;
        }
        if (myToken !== token || !stage.wrap.isConnected) {
          s.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
          return false;
        }
        stream = s;
        stage.video.srcObject = s;
        stage.video.style.display = "block";
        stage.photo.style.display = "none";
        stage.hint.style.display = "none";
        try { await stage.video.play(); } catch (e) { /* autoplay attr covers it */ }
        if (myToken !== token) return false;
        if (stage.video.videoWidth) { fitStageToVideo(stage); if (hooks.onStream) hooks.onStream(); }
        else stage.video.onloadedmetadata = function () {
          if (myToken === token) { fitStageToVideo(stage); if (hooks.onStream) hooks.onStream(); }
        };
        var track = s.getVideoTracks()[0];
        if (track) track.onended = function () {
          if (running && myToken === token) {
            fail("⚠️ The camera was disconnected or turned off. Press Start to retry.");
          }
        };
        hooks.onStatus("Camera is on. Loading the on-device " + what + " model " +
          "(first time only — it downloads once, your video is never uploaded)…");
        var landmarker;
        try {
          landmarker = await withTimeout(getModel(kind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
        } catch (e) {
          if (e && e.tfaTimeout) invalidateModel(kind); /* fresh attempt on retry */
          if (myToken === token) fail("⚠️ " + modelErrorText(e, what));
          return false;
        }
        if (myToken !== token || !stage.wrap.isConnected) { stopTracks(); return false; }
        running = true; starting = false; lastVideoTime = -1;
        if (hooks.onRunning) hooks.onRunning();
        raf = requestAnimationFrame(function () { loop(myToken, landmarker); });
        return true;
      } catch (e) {
        if (myToken === token) fail("⚠️ " + mediaError(e));
        return false;
      }
    }
    return {
      start: start,
      stop: function () { stop(false); },
      isRunning: function () { return running; },
      isStarting: function () { return starting; },
      hasStream: function () { return !!stream; }
    };
  }
  /* Start/Stop button pair wired to a session, with disabled-state sync. */
  function sessionButtons(h, session, extra) {
    var startBtn, stopBtn;
    function sync() {
      startBtn.disabled = session.isStarting() || session.hasStream();
      stopBtn.disabled = !session.hasStream() && !session.isStarting();
      if (extra) extra(session);
    }
    startBtn = bigBtn(h, "📷 Start camera", function () { session.start(); syncSoon(); });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () { session.stop(); sync(); }, "ghost");
    var syncTimer = null;
    function syncSoon() {
      /* start() is async; poll briefly so buttons track permission/model. */
      sync();
      if (syncTimer) clearInterval(syncTimer);
      var ticks = 0;
      syncTimer = setInterval(function () {
        sync();
        ticks++;
        if ((!session.isStarting() && ticks > 2) || ticks > 240) {
          clearInterval(syncTimer);
          syncTimer = null;
          sync();
        }
      }, 250);
    }
    return { startBtn: startBtn, stopBtn: stopBtn, sync: sync, syncSoon: syncSoon };
  }

  /* ================= face geometry + vector try-on drawing ================= */
  function faceGeom(lm, W, H) {
    function pt(i) { return { x: (1 - lm[i].x) * W, y: lm[i].y * H }; } /* mirrored */
    var eyeA = avgPt(pt(33), pt(133));
    var eyeB = avgPt(pt(362), pt(263));
    var eyeL = eyeA.x <= eyeB.x ? eyeA : eyeB;
    var eyeR = eyeA.x <= eyeB.x ? eyeB : eyeA;
    var cheekA = pt(234), cheekB = pt(454);
    return {
      eyeL: eyeL, eyeR: eyeR,
      centre: avgPt(eyeL, eyeR),
      d: Math.max(dist(eyeL, eyeR), 8),           /* inter-eye distance = scale unit */
      angle: Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x),
      forehead: pt(10), nose: pt(1), noseBase: pt(2),
      mouth: avgPt(pt(61), pt(291)), chin: pt(152),
      cheekL: cheekA.x <= cheekB.x ? cheekA : cheekB,
      cheekR: cheekA.x <= cheekB.x ? cheekB : cheekA
    };
  }
  /* Synthetic geometry for photo mode: centre + scale + tilt from sliders. */
  function manualGeom(cx, cy, d, angle) {
    var u = { x: Math.cos(angle), y: Math.sin(angle) };   /* along the eyes */
    var v = { x: -Math.sin(angle), y: Math.cos(angle) };  /* down the face */
    function at(along, down) {
      return { x: cx + u.x * along + v.x * down, y: cy + u.y * along + v.y * down };
    }
    return {
      eyeL: at(-d / 2, 0), eyeR: at(d / 2, 0), centre: { x: cx, y: cy },
      d: d, angle: angle,
      forehead: at(0, -1.25 * d), nose: at(0, 0.55 * d), noseBase: at(0, 0.72 * d),
      mouth: at(0, 1.08 * d), chin: at(0, 1.72 * d),
      cheekL: at(-1.18 * d, 0.38 * d), cheekR: at(1.18 * d, 0.38 * d)
    };
  }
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
  function starPath(ctx, cx, cy, rOuter, rInner, points) {
    ctx.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var r = i % 2 === 0 ? rOuter : rInner;
      var a = -Math.PI / 2 + i * Math.PI / points;
      var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  function shade(hex, amt) {
    /* amt -1..1: darken/lighten a #rrggbb colour. */
    var n = parseInt(hex.slice(1), 16);
    function ch(v) {
      v = amt < 0 ? v * (1 + amt) : v + (255 - v) * amt;
      return clamp(Math.round(v), 0, 255);
    }
    var r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
    return "rgb(" + r + "," + g + "," + b + ")";
  }
  var TRYON_COLOURS = {
    violet: "#7c3aed", pink: "#ec4899", teal: "#0d9488",
    gold: "#d97706", red: "#dc2626", black: "#111827"
  };

  function drawGlasses(ctx, g, style, colour) {
    var d = g.d;
    ctx.save();
    ctx.translate(g.centre.x, g.centre.y);
    ctx.rotate(g.angle);
    var lw = Math.max(3, d * 0.085);
    function temples(halfW, y) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = shade(colour, -0.15);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-halfW, y); ctx.lineTo(-halfW - d * 0.6, y - d * 0.14);
      ctx.moveTo(halfW, y); ctx.lineTo(halfW + d * 0.6, y - d * 0.14);
      ctx.stroke();
    }
    function bridge(y, gap) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = shade(colour, -0.15);
      ctx.beginPath();
      ctx.moveTo(-gap, y);
      ctx.quadraticCurveTo(0, y - d * 0.16, gap, y);
      ctx.stroke();
    }
    function shine(cx, w, hh) {
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.26, hh * 0.32);
      ctx.lineTo(cx + w * 0.08, -hh * 0.34);
      ctx.lineWidth = Math.max(2, d * 0.05);
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.stroke();
    }
    if (style === "classic") {
      var lw2 = d * 1.04, lh = d * 0.8;
      temples(d / 2 + lw2 / 2, -lh * 0.18);
      [-d / 2, d / 2].forEach(function (cx) {
        roundRectPath(ctx, cx - lw2 / 2, -lh / 2, lw2, lh, lh * 0.3);
        ctx.fillStyle = "rgba(186,230,253,0.25)";
        ctx.fill();
        ctx.lineWidth = lw;
        ctx.strokeStyle = colour;
        ctx.stroke();
        shine(cx, lw2, lh);
      });
      bridge(-lh * 0.14, Math.max(d / 2 - lw2 / 2, d * 0.06));
    } else if (style === "sunglasses") {
      var sw = d * 1.12, sh = d * 0.86;
      temples(d / 2 + sw / 2, -sh * 0.3);
      [-d / 2, d / 2].forEach(function (cx) {
        ctx.beginPath();
        ctx.moveTo(cx - sw / 2, -sh / 2);
        ctx.lineTo(cx + sw / 2, -sh / 2);
        ctx.quadraticCurveTo(cx + sw / 2, sh * 0.42, cx + sw * 0.24, sh / 2);
        ctx.lineTo(cx - sw * 0.24, sh / 2);
        ctx.quadraticCurveTo(cx - sw / 2, sh * 0.42, cx - sw / 2, -sh / 2);
        ctx.closePath();
        var grad = ctx.createLinearGradient(0, -sh / 2, 0, sh / 2);
        grad.addColorStop(0, "#1f2937");
        grad.addColorStop(0.55, "#030712");
        grad.addColorStop(1, shade(colour, -0.35));
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = lw * 0.8;
        ctx.strokeStyle = colour;
        ctx.stroke();
        shine(cx, sw, sh);
      });
      bridge(-sh * 0.34, Math.max(d / 2 - sw / 2, d * 0.05));
      ctx.fillStyle = colour;
      roundRectPath(ctx, -(d / 2 + sw / 2), -sh / 2 - lw * 0.7,
        d + sw, lw * 1.1, lw * 0.55);
      ctx.fill();
    } else if (style === "round") {
      var r = d * 0.56;
      temples(d / 2 + r, -r * 0.25);
      [-d / 2, d / 2].forEach(function (cx) {
        ctx.beginPath();
        ctx.arc(cx, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(254,243,199,0.22)";
        ctx.fill();
        ctx.lineWidth = Math.max(2.5, d * 0.055);
        ctx.strokeStyle = colour === "#111827" ? "#b45309" : colour;
        ctx.stroke();
        shine(cx, r * 1.5, r * 1.5);
      });
      bridge(-r * 0.35, Math.max(d / 2 - r, d * 0.04));
    } else if (style === "star") {
      var ro = d * 0.72;
      temples(d / 2 + ro * 0.8, -ro * 0.2);
      [-d / 2, d / 2].forEach(function (cx) {
        starPath(ctx, cx, 0, ro, ro * 0.52, 5);
        ctx.fillStyle = colour;
        ctx.globalAlpha = 0.82;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = Math.max(2.5, d * 0.06);
        ctx.strokeStyle = shade(colour, -0.35);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, 0, ro * 0.2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fill();
      });
      bridge(-ro * 0.25, d * 0.16);
    }
    ctx.restore();
  }

  function drawHat(ctx, g, style, colour) {
    var d = g.d;
    ctx.save();
    ctx.translate(g.forehead.x, g.forehead.y);
    ctx.rotate(g.angle);
    ctx.lineJoin = "round";
    if (style === "cap") {
      /* Brim first (in front of the forehead), then the dome. */
      ctx.beginPath();
      ctx.ellipse(0, d * 0.12, d * 1.5, d * 0.34, 0, 0, Math.PI * 2);
      ctx.fillStyle = shade(colour, -0.22);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, d * 0.04, d * 1.32, d * 0.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, -d * 0.05, d * 1.28, d * 1.02, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
      var grad = ctx.createLinearGradient(0, -d * 1.1, 0, 0);
      grad.addColorStop(0, shade(colour, 0.35));
      grad.addColorStop(1, colour);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = shade(colour, -0.3);
      ctx.lineWidth = Math.max(2, d * 0.035);
      [-0.62, 0, 0.62].forEach(function (fx) {
        ctx.beginPath();
        ctx.moveTo(fx * d, -d * 0.06);
        ctx.quadraticCurveTo(fx * d * 0.72, -d * 0.72, 0, -d * 1.04);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.arc(0, -d * 1.06, d * 0.13, 0, Math.PI * 2);
      ctx.fillStyle = shade(colour, -0.25);
      ctx.fill();
    } else if (style === "crown") {
      var baseY = -d * 0.18, bandH = d * 0.52, halfW = d * 1.22;
      var spikes = 5;
      ctx.beginPath();
      ctx.moveTo(-halfW, baseY);
      for (var i = 0; i < spikes; i++) {
        var x0 = -halfW + (2 * halfW * i) / spikes;
        var x1 = -halfW + (2 * halfW * (i + 1)) / spikes;
        var peak = baseY - bandH - d * (i === 2 ? 0.78 : 0.55);
        ctx.lineTo((x0 + x1) / 2, peak);
        ctx.lineTo(x1, baseY - bandH * 0.55);
      }
      ctx.lineTo(halfW, baseY);
      ctx.closePath();
      var gold = ctx.createLinearGradient(0, baseY - d * 1.4, 0, baseY);
      gold.addColorStop(0, "#fde68a");
      gold.addColorStop(0.6, "#f59e0b");
      gold.addColorStop(1, "#b45309");
      ctx.fillStyle = gold;
      ctx.fill();
      ctx.lineWidth = Math.max(2, d * 0.04);
      ctx.strokeStyle = "#92400e";
      ctx.stroke();
      for (var j = 0; j < spikes; j++) {
        var gx = -halfW + (2 * halfW * (j + 0.5)) / spikes;
        var gy = baseY - bandH - d * (j === 2 ? 0.82 : 0.59);
        ctx.beginPath();
        ctx.arc(gx, gy, d * 0.11, 0, Math.PI * 2);
        ctx.fillStyle = "#fff7ed";
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(gx, baseY - bandH * 0.32, d * 0.13, 0, Math.PI * 2);
        ctx.fillStyle = ["#dc2626", "#2563eb", "#16a34a", "#9333ea", "#db2777"][j];
        ctx.fill();
      }
      ctx.fillStyle = "rgba(146,64,14,0.55)";
      ctx.fillRect(-halfW, baseY - d * 0.09, halfW * 2, d * 0.09);
    } else if (style === "party") {
      var halfBase = d * 1.02, baseY2 = -d * 0.22, apexY = -d * 2.3;
      ctx.beginPath();
      ctx.moveTo(-halfBase, baseY2);
      ctx.lineTo(0, apexY);
      ctx.lineTo(halfBase, baseY2);
      ctx.closePath();
      ctx.save();
      ctx.clip();
      var stripes = ["#ec4899", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7"];
      var stripeH = (baseY2 - apexY) / stripes.length;
      stripes.forEach(function (c, i) {
        ctx.fillStyle = c;
        ctx.fillRect(-halfBase, apexY + i * stripeH, halfBase * 2, stripeH + 1);
      });
      ctx.restore();
      ctx.lineWidth = Math.max(2, d * 0.04);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, baseY2, halfBase * 1.08, d * 0.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#facc15";
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, apexY, d * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMask(ctx, g, style, colour) {
    var d = g.d;
    ctx.save();
    ctx.translate(g.centre.x, g.centre.y);
    ctx.rotate(g.angle);
    ctx.lineJoin = "round";
    if (style === "hero" || style === "masquerade") {
      var halfW = d * (style === "hero" ? 1.62 : 1.5);
      var top = -d * 0.62, bottom = d * 0.62;
      ctx.beginPath();
      if (style === "hero") {
        ctx.moveTo(-halfW, -d * 0.1);
        ctx.quadraticCurveTo(-halfW * 0.55, top, 0, top + d * 0.12);
        ctx.quadraticCurveTo(halfW * 0.55, top, halfW, -d * 0.1);
        ctx.quadraticCurveTo(halfW * 0.6, bottom, d * 0.28, bottom - d * 0.14);
        ctx.quadraticCurveTo(0, bottom + d * 0.16, -d * 0.28, bottom - d * 0.14);
        ctx.quadraticCurveTo(-halfW * 0.6, bottom, -halfW, -d * 0.1);
      } else {
        ctx.moveTo(-halfW, -d * 0.28);
        ctx.bezierCurveTo(-halfW * 0.7, top - d * 0.25, -d * 0.3, top, 0, top + d * 0.2);
        ctx.bezierCurveTo(d * 0.3, top, halfW * 0.7, top - d * 0.25, halfW, -d * 0.28);
        ctx.bezierCurveTo(halfW * 0.75, bottom, d * 0.35, bottom - d * 0.05, 0, bottom + d * 0.08);
        ctx.bezierCurveTo(-d * 0.35, bottom - d * 0.05, -halfW * 0.75, bottom, -halfW, -d * 0.28);
      }
      ctx.closePath();
      /* Eye holes punched with even-odd fill. */
      [-d / 2, d / 2].forEach(function (cx) {
        ctx.moveTo(cx + d * 0.34, 0);
        ctx.ellipse(cx, 0, d * 0.34, d * 0.24, 0, 0, Math.PI * 2);
      });
      var grad = ctx.createLinearGradient(0, top, 0, bottom);
      grad.addColorStop(0, shade(colour, 0.3));
      grad.addColorStop(1, shade(colour, -0.25));
      ctx.fillStyle = grad;
      ctx.fill("evenodd");
      ctx.lineWidth = Math.max(2, d * 0.045);
      ctx.strokeStyle = style === "masquerade" ? "#f59e0b" : shade(colour, -0.45);
      ctx.stroke();
      if (style === "hero") {
        starPath(ctx, 0, -d * 0.34, d * 0.17, d * 0.08, 5);
        ctx.fillStyle = "#facc15";
        ctx.fill();
      } else {
        ctx.fillStyle = "#fde68a";
        for (var i = -3; i <= 3; i++) {
          ctx.beginPath();
          ctx.arc(i * d * 0.38, top + d * 0.22 + Math.abs(i) * d * 0.045,
            d * 0.05, 0, Math.PI * 2);
          ctx.fill();
        }
        /* Feather plume on one side. */
        ctx.strokeStyle = shade(colour, 0.25);
        ctx.lineWidth = Math.max(3, d * 0.07);
        ctx.lineCap = "round";
        [-0.5, -0.15, 0.2].forEach(function (lean, k) {
          ctx.beginPath();
          ctx.moveTo(halfW * 0.82, top + d * 0.1);
          ctx.quadraticCurveTo(halfW * (0.95 + lean * 0.3),
            top - d * (0.55 + k * 0.14),
            halfW * (0.9 + lean), top - d * (0.95 + k * 0.18));
          ctx.stroke();
        });
      }
    }
    ctx.restore();
    if (style === "cat") {
      /* Ears + nose + whiskers, placed from real landmarks. */
      ctx.save();
      ctx.lineJoin = "round";
      var up = { x: Math.sin(g.angle), y: -Math.cos(g.angle) };
      [-1, 1].forEach(function (side) {
        var along = { x: Math.cos(g.angle) * side, y: Math.sin(g.angle) * side };
        var base = {
          x: g.forehead.x + along.x * d * 0.95 - up.x * d * 0.1,
          y: g.forehead.y + along.y * d * 0.95 - up.y * d * 0.1
        };
        var tip = { x: base.x + up.x * d * 0.95 + along.x * d * 0.18,
                    y: base.y + up.y * d * 0.95 + along.y * d * 0.18 };
        var inner = { x: base.x - along.x * d * 0.72, y: base.y - along.y * d * 0.72 };
        ctx.beginPath();
        ctx.moveTo(base.x, base.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.lineTo(inner.x, inner.y);
        ctx.closePath();
        ctx.fillStyle = colour;
        ctx.fill();
        ctx.lineWidth = Math.max(2, d * 0.04);
        ctx.strokeStyle = shade(colour, -0.35);
        ctx.stroke();
        var cIn = { x: (base.x + tip.x + inner.x) / 3, y: (base.y + tip.y + inner.y) / 3 };
        ctx.beginPath();
        ctx.moveTo(cIn.x + (base.x - cIn.x) * 0.55, cIn.y + (base.y - cIn.y) * 0.55);
        ctx.lineTo(cIn.x + (tip.x - cIn.x) * 0.55, cIn.y + (tip.y - cIn.y) * 0.55);
        ctx.lineTo(cIn.x + (inner.x - cIn.x) * 0.55, cIn.y + (inner.y - cIn.y) * 0.55);
        ctx.closePath();
        ctx.fillStyle = "#fbcfe8";
        ctx.fill();
      });
      /* Pink nose + whiskers. */
      ctx.beginPath();
      ctx.moveTo(g.nose.x - d * 0.16, g.nose.y - d * 0.05);
      ctx.lineTo(g.nose.x + d * 0.16, g.nose.y - d * 0.05);
      ctx.lineTo(g.nose.x, g.nose.y + d * 0.16);
      ctx.closePath();
      ctx.fillStyle = "#ec4899";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.92)";
      ctx.lineWidth = Math.max(2, d * 0.045);
      ctx.lineCap = "round";
      [-1, 1].forEach(function (side) {
        var cheek = side < 0 ? g.cheekL : g.cheekR;
        [-0.16, 0.02, 0.2].forEach(function (dy) {
          ctx.beginPath();
          ctx.moveTo(g.noseBase.x + side * d * 0.22, g.noseBase.y + dy * d * 0.5);
          ctx.quadraticCurveTo(
            (g.noseBase.x + cheek.x) / 2, g.noseBase.y + dy * d,
            cheek.x + side * d * 0.35, cheek.y + dy * d * 1.5);
          ctx.stroke();
        });
      });
      ctx.restore();
    }
  }
  function drawTryOn(ctx, g, sel) {
    var colour = TRYON_COLOURS[sel.colour] || TRYON_COLOURS.violet;
    if (sel.mask !== "none") drawMask(ctx, g, sel.mask, colour);
    if (sel.glasses !== "none") drawGlasses(ctx, g, sel.glasses, colour);
    if (sel.hat !== "none") drawHat(ctx, g, sel.hat, colour);
  }

  /* ================= 1. Virtual Try-On ================= */
  R("virtual-try-on", function (root, h) {
    var sel = { glasses: "sunglasses", hat: "none", mask: "none", colour: "violet" };
    var status = h.note("Pick glasses, a hat or a mask, then press Start camera — " +
      "they follow your face, scale and tilt included. No camera? Upload a photo " +
      "below and drag the look into place instead.");
    var stage = makeStage(h, "Mirrored camera preview with virtual try-on items");
    var photoMode = false;
    var lastGeom = null;
    var faceSeen = null;
    var buttons = null;
    var snapBtn;

    var manual = { x: 50, y: 42, size: 22, tilt: 0 };
    function redrawPhotoOverlay() {
      if (!photoMode) return;
      var W = stage.overlay.width, H = stage.overlay.height;
      var ctx = stage.overlay.getContext("2d");
      ctx.clearRect(0, 0, W, H);
      var d = (manual.size / 100) * W;
      lastGeom = manualGeom((manual.x / 100) * W, (manual.y / 100) * H, d,
        manual.tilt * Math.PI / 180);
      drawTryOn(ctx, lastGeom, sel);
    }
    function onSelChange() {
      if (photoMode) redrawPhotoOverlay();
      else if (lastGeom && !session.isRunning()) {
        var ctx = stage.overlay.getContext("2d");
        ctx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        drawTryOn(ctx, lastGeom, sel);
      }
    }
    var glassesRow = chipRow(h, [
      ["none", "🚫 None"], ["classic", "👓 Classic"], ["sunglasses", "🕶️ Sunglasses"],
      ["round", "⭕ Round"], ["star", "⭐ Star"]
    ], sel.glasses, function (v) { sel.glasses = v; onSelChange(); });
    var hatRow = chipRow(h, [
      ["none", "🚫 None"], ["cap", "🧢 Cap"], ["crown", "👑 Crown"], ["party", "🎉 Party hat"]
    ], sel.hat, function (v) { sel.hat = v; onSelChange(); });
    var maskRow = chipRow(h, [
      ["none", "🚫 None"], ["hero", "🦸 Hero mask"],
      ["masquerade", "🎭 Masquerade"], ["cat", "🐱 Cat face"]
    ], sel.mask, function (v) { sel.mask = v; onSelChange(); });
    var colourRow = chipRow(h, [
      ["violet", "🟣 Violet"], ["pink", "🩷 Pink"], ["teal", "🟢 Teal"],
      ["gold", "🟠 Gold"], ["red", "🔴 Red"], ["black", "⚫ Black"]
    ], sel.colour, function (v) { sel.colour = v; onSelChange(); });

    function setFaceStatus(seen) {
      if (faceSeen === seen) return;
      faceSeen = seen;
      status.textContent = seen
        ? "😀 Face found — your look is following you. Mix glasses, hat and mask, " +
          "change the colour, then press Snapshot to download a PNG."
        : "👀 No face found. Face the camera straight on, move into good light, " +
          "and keep your whole face in frame.";
    }
    var session = cameraSession(stage, "face", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        faceSeen = null;
        stage.hint.style.display = photoMode ? "none" : "flex";
        status.textContent = t + " Or upload a photo below and place the look by hand.";
        if (buttons) buttons.sync();
      },
      onStream: function () {
        photoMode = false;
        stage.wrap.style.touchAction = "";
      },
      onRunning: function () {
        faceSeen = null;
        setFaceStatus(false);
        if (buttons) buttons.sync();
      },
      onStop: function () {
        faceSeen = null;
        if (!photoMode) stage.hint.style.display = "flex";
        status.textContent = "Camera stopped. Nothing was recorded or uploaded — " +
          "snapshots download straight to your device.";
        if (buttons) buttons.sync();
      },
      onGone: function () { /* navigated away; tracks already stopped */ },
      onFrame: function (lm) {
        var ctx = stage.overlay.getContext("2d");
        ctx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        if (lm && lm.length >= 455) {
          lastGeom = faceGeom(lm, stage.overlay.width, stage.overlay.height);
          drawTryOn(ctx, lastGeom, sel);
          setFaceStatus(true);
        } else {
          lastGeom = null;
          setFaceStatus(false);
        }
      }
    });
    buttons = sessionButtons(h, session, function (s) {
      snapBtn.disabled = !(s.hasStream() || photoMode);
    });
    snapBtn = bigBtn(h, "📸 Snapshot PNG", async function () {
      var c = null;
      if (photoMode) {
        c = h.canvas(stage.photo.width, stage.photo.height);
        var ctx = c.getContext("2d");
        ctx.drawImage(stage.photo, 0, 0);
        ctx.drawImage(stage.overlay, 0, 0);
      } else {
        c = snapshotCanvas(h, stage);
      }
      if (!c) throw new Error("Start the camera (or upload a photo) first, then take a snapshot.");
      h.download(await h.canvasBlob(c), "virtual-try-on.png");
      h.toast("Snapshot downloaded");
    }, "ghost");
    buttons.sync();

    /* --- photo fallback: upload, drag, sliders --- */
    var xSlider = sliderField(h, "Move left / right", 5, 95, manual.x, "%", function (v) {
      manual.x = v; redrawPhotoOverlay();
    });
    var ySlider = sliderField(h, "Move up / down", 5, 95, manual.y, "%", function (v) {
      manual.y = v; redrawPhotoOverlay();
    });
    var sizeSlider = sliderField(h, "Size", 8, 45, manual.size, "%", function (v) {
      manual.size = v; redrawPhotoOverlay();
    });
    var tiltSlider = sliderField(h, "Tilt", -35, 35, manual.tilt, "°", function (v) {
      manual.tilt = v; redrawPhotoOverlay();
    });
    function setSlider(slider, v) {
      slider.input.value = v;
      slider.input.dispatchEvent(new Event("input"));
    }
    var drop = h.fileDrop({
      label: "No camera? Drop a face photo here or click to choose",
      accept: "image/*",
      onFiles: async function (files) {
        var loaded = await h.loadImage(files[0]);
        if (session.hasStream() || session.isStarting()) session.stop();
        var scale = Math.min(1, 1280 / Math.max(loaded.w, loaded.h));
        var W = Math.max(2, Math.round(loaded.w * scale));
        var H = Math.max(2, Math.round(loaded.h * scale));
        stage.photo.width = W; stage.photo.height = H;
        stage.overlay.width = W; stage.overlay.height = H;
        stage.photo.getContext("2d").drawImage(loaded.img, 0, 0, W, H);
        URL.revokeObjectURL(loaded.url);
        stage.wrap.style.aspectRatio = W + " / " + H;
        stage.photo.style.display = "block";
        stage.video.style.display = "none";
        stage.hint.style.display = "none";
        stage.wrap.style.touchAction = "none"; /* drag-to-position on touch */
        photoMode = true;
        redrawPhotoOverlay();
        buttons.sync();
        status.textContent = "🖼️ Photo loaded (it stays on this device). Drag on the " +
          "photo or use the sliders to line the look up with the eyes, then Snapshot.";
      }
    });
    /* Drag to position in photo mode. */
    var dragging = false;
    stage.wrap.addEventListener("pointerdown", function (e) {
      if (!photoMode) return;
      dragging = true;
      moveTo(e);
    });
    stage.wrap.addEventListener("pointermove", function (e) {
      if (dragging && photoMode) moveTo(e);
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) {
      stage.wrap.addEventListener(ev, function () { dragging = false; });
    });
    function moveTo(e) {
      var rect = stage.wrap.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      setSlider(xSlider, Math.round(clamp((e.clientX - rect.left) / rect.width, 0.05, 0.95) * 100));
      setSlider(ySlider, Math.round(clamp((e.clientY - rect.top) / rect.height, 0.05, 0.95) * 100));
    }

    root.append(
      privacyNote(h, "face-tracking"),
      sectionLabel(h, "🕶️ Glasses"), glassesRow.wrap,
      sectionLabel(h, "🎩 Hats"), hatRow.wrap,
      sectionLabel(h, "🎭 Masks"), maskRow.wrap,
      sectionLabel(h, "🎨 Colour"), colourRow.wrap,
      stage.wrap,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn, snapBtn),
      status,
      drop,
      xSlider.wrap, ySlider.wrap, sizeSlider.wrap, tiltSlider.wrap,
      h.note("Items are drawn from face landmarks and scale with your distance from " +
        "the camera. Best results: face the light and keep your whole face in frame. " +
        "In photo mode, line the centre of the glasses up with the eyes — size is the " +
        "eye-to-eye distance as a share of the photo width.")
    );
  });

  /* ================= 2. Smile Photo Booth ================= */
  var BOOTH_FILTERS = {
    none: { label: "✨ Natural", css: "none" },
    warm: { label: "🌅 Warm", css: "sepia(.35) saturate(1.25) contrast(1.05)" },
    cool: { label: "🧊 Cool", css: "saturate(1.1) hue-rotate(-12deg) brightness(1.04)" },
    vivid: { label: "🌈 Vivid", css: "saturate(1.55) contrast(1.1)" },
    bw: { label: "🎞️ Black & white", css: "grayscale(1) contrast(1.12)" }
  };
  /* Pixel-level filter for the captured photo, so the download matches the
     preview even where canvas ctx.filter is unsupported. */
  function applyBoothFilter(ctx, W, H, style) {
    if (style === "none") return;
    var img;
    try { img = ctx.getImageData(0, 0, W, H); } catch (e) { return; }
    var px = img.data;
    for (var i = 0; i < px.length; i += 4) {
      var r = px[i], g = px[i + 1], b = px[i + 2];
      var lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (style === "bw") {
        var v = clamp((lum - 128) * 1.12 + 128, 0, 255);
        px[i] = px[i + 1] = px[i + 2] = v;
      } else if (style === "warm") {
        px[i] = clamp(r * 1.13 + 8, 0, 255);
        px[i + 1] = clamp(g * 1.02 + 2, 0, 255);
        px[i + 2] = clamp(b * 0.8, 0, 255);
      } else if (style === "cool") {
        px[i] = clamp(r * 0.9, 0, 255);
        px[i + 1] = clamp(g * 1.0 + 3, 0, 255);
        px[i + 2] = clamp(b * 1.16 + 8, 0, 255);
      } else if (style === "vivid") {
        px[i] = clamp((lum + (r - lum) * 1.55 - 128) * 1.08 + 128, 0, 255);
        px[i + 1] = clamp((lum + (g - lum) * 1.55 - 128) * 1.08 + 128, 0, 255);
        px[i + 2] = clamp((lum + (b - lum) * 1.55 - 128) * 1.08 + 128, 0, 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  var BOOTH_FRAMES = {
    classic: { label: "🤍 Classic white", bg: "#ffffff", ink: "#111827", border: "#e5e7eb" },
    party: { label: "🎉 Party pink", bg: "#fdf2f8", ink: "#9d174d", border: "#ec4899" },
    film: { label: "🎬 Film strip", bg: "#111827", ink: "#f9fafb", border: "#111827" },
    rainbow: { label: "🌈 Rainbow", bg: "#fffbeb", ink: "#92400e", border: "#f59e0b" }
  };
  /* Compose the downloadable strip: shots stacked in the chosen frame. */
  function composeStrip(h, shots, frameKey) {
    var frame = BOOTH_FRAMES[frameKey] || BOOTH_FRAMES.classic;
    var W = 640, pad = frameKey === "film" ? 64 : 40, gap = 24;
    var photoW = W - pad * 2, photoH = Math.round(photoW * 0.75);
    var footer = 84;
    var count = Math.max(shots.length, 1);
    var H = pad + count * photoH + (count - 1) * gap + footer;
    var c = h.canvas(W, H);
    var ctx = c.getContext("2d");
    if (frameKey === "rainbow") {
      var grad = ctx.createLinearGradient(0, 0, W, H);
      ["#fca5a5", "#fdba74", "#fde68a", "#86efac", "#93c5fd", "#c4b5fd"]
        .forEach(function (col, i, arr) { grad.addColorStop(i / (arr.length - 1), col); });
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = frame.bg;
      roundRectPath(ctx, 14, 14, W - 28, H - 28, 22);
      ctx.fill();
    } else {
      ctx.fillStyle = frame.bg;
      ctx.fillRect(0, 0, W, H);
    }
    if (frameKey === "party") {
      var dotCols = ["#ec4899", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7"];
      for (var i = 0; i < 90; i++) {
        /* Deterministic confetti (same strip every redraw). */
        var x = (i * 173 + 41) % W, y = (i * 269 + 67) % H;
        ctx.fillStyle = dotCols[i % dotCols.length];
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.arc(x, y, 4 + (i % 3) * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (frameKey === "film") {
      ctx.fillStyle = "#f9fafb";
      for (var fy = 26; fy < H - 30; fy += 64) {
        [16, W - 44].forEach(function (fx) {
          roundRectPath(ctx, fx, fy, 28, 40, 6);
          ctx.fill();
        });
      }
    }
    for (var s = 0; s < count; s++) {
      var y0 = pad + s * (photoH + gap);
      ctx.save();
      roundRectPath(ctx, pad, y0, photoW, photoH, 14);
      ctx.clip();
      var shot = shots[s];
      if (shot) {
        /* Cover-crop the shot into the 4:3 slot. */
        var scale = Math.max(photoW / shot.width, photoH / shot.height);
        var dw = shot.width * scale, dh = shot.height * scale;
        ctx.drawImage(shot, pad + (photoW - dw) / 2, y0 + (photoH - dh) / 2, dw, dh);
      } else {
        ctx.fillStyle = "rgba(128,128,128,0.18)";
        ctx.fillRect(pad, y0, photoW, photoH);
        ctx.fillStyle = frame.ink;
        ctx.font = "800 44px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("📸 " + (s + 1), W / 2, y0 + photoH / 2 + 14);
      }
      ctx.restore();
      ctx.strokeStyle = frame.border;
      ctx.lineWidth = 3;
      roundRectPath(ctx, pad, y0, photoW, photoH, 14);
      ctx.stroke();
    }
    ctx.fillStyle = frame.ink;
    ctx.font = "800 34px system-ui, sans-serif";
    ctx.textAlign = "center";
    var today = new Date().toLocaleDateString("en-IN",
      { day: "numeric", month: "short", year: "numeric" });
    ctx.fillText("😊 Smile! · " + today, W / 2, H - 30);
    return c;
  }

  R("smile-photo-booth", function (root, h) {
    var filter = "none", frame = "classic";
    var shots = [];               /* canvases, up to 3 */
    var bestSmile = 0;
    var status = h.note("Press Start camera and smile — hold a big smile and the " +
      "booth counts down and takes the photo by itself. Three shots make your strip. " +
      "No face tracking? The manual Capture button and photo upload always work.");
    var stage = makeStage(h, "Mirrored camera preview for the smile photo booth");
    var buttons = null;
    var captureBtn, downloadBtn, clearBtn;

    /* Smile meter */
    var meterWrap = h.el("div");
    meterWrap.style.cssText = "max-width:760px;margin:10px auto";
    var meterLabel = h.el("div", null, "😶 Smile meter — start the camera");
    meterLabel.style.cssText = "font-weight:800;font-size:17px;margin-bottom:6px";
    meterLabel.setAttribute("role", "status");
    var meterTrack = h.el("div");
    meterTrack.style.cssText = "height:26px;border-radius:999px;overflow:hidden;" +
      "background:rgba(128,128,128,.25);border:1px solid rgba(128,128,128,.4)";
    var meterFill = h.el("div");
    meterFill.style.cssText = "height:100%;width:0%;border-radius:999px;" +
      "background:linear-gradient(90deg,#38bdf8,#22c55e,#facc15,#f97316)" +
      (REDUCED_MOTION ? "" : ";transition:width .15s");
    meterTrack.appendChild(meterFill);
    meterWrap.append(meterLabel, meterTrack);

    var stripPreview = h.canvas(640, 900);
    stripPreview.style.cssText = "width:min(340px,86vw);height:auto;display:block;" +
      "margin:12px auto;border-radius:14px;box-shadow:0 10px 34px rgba(0,0,0,.28)";
    stripPreview.setAttribute("aria-label", "Photo strip preview");
    var shotsLabel = h.note("Shots: 0 / 3");

    var autoCheck = h.checkbox("Auto-capture when I hold a smile", true);
    autoCheck.wrap.style.cssText = "display:flex;align-items:center;gap:10px;" +
      "min-height:48px;font-size:16px;font-weight:600;cursor:pointer";
    var threshold = sliderField(h, "Smile needed to trigger", 40, 85, 60, "%", null);

    function renderStrip() {
      var composed = composeStrip(h, shots.length ? shots : [null, null, null], frame);
      stripPreview.width = composed.width;
      stripPreview.height = composed.height;
      stripPreview.getContext("2d").drawImage(composed, 0, 0);
      shotsLabel.textContent = "Shots: " + shots.length + " / 3" +
        (bestSmile ? " · best smile so far: " + bestSmile + "%" : "") +
        (shots.length === 3 ? " — strip complete! Download it or clear to retake." : "");
      downloadBtn.disabled = shots.length === 0;
      clearBtn.disabled = shots.length === 0;
      captureBtn.disabled = !session.hasStream() || shots.length >= 3;
    }
    var filterRow = chipRow(h, Object.keys(BOOTH_FILTERS).map(function (k) {
      return [k, BOOTH_FILTERS[k].label];
    }), filter, function (v) {
      filter = v;
      stage.video.style.filter = BOOTH_FILTERS[v].css;
      status.textContent = "Filter: " + BOOTH_FILTERS[v].label.replace(/^\S+\s/, "") +
        " (applies to photos taken from now on).";
    });
    var frameRow = chipRow(h, Object.keys(BOOTH_FRAMES).map(function (k) {
      return [k, BOOTH_FRAMES[k].label];
    }), frame, function (v) {
      frame = v;
      stage.wrap.style.borderColor = BOOTH_FRAMES[v].border;
      renderStrip();
    });

    /* --- capture --- */
    function addShot(canvas, how) {
      if (shots.length >= 3) return false;
      shots.push(canvas);
      flashStage(stage);
      renderStrip();
      status.textContent = shots.length === 3
        ? "🎉 That's 3 shots — your photo strip is ready below. Download it, " +
          "or clear and retake."
        : "📸 Shot " + shots.length + " of 3 saved (" + how + "). " +
          (session.isRunning()
            ? "Relax your face, then smile again for the next one."
            : "Add " + (3 - shots.length) + " more, or download the strip as-is.");
      return true;
    }
    function captureFromCamera(how) {
      var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
      if (!vw || !vh) return false;
      var c = h.canvas(vw, vh);
      var ctx = c.getContext("2d");
      ctx.save();
      ctx.translate(vw, 0);
      ctx.scale(-1, 1);                    /* match the mirrored preview */
      ctx.drawImage(stage.video, 0, 0, vw, vh);
      ctx.restore();
      applyBoothFilter(ctx, vw, vh, filter);
      return addShot(c, how);
    }

    /* --- auto-capture state machine --- */
    var holdSince = null, countingDown = false, needRelax = false;
    var countdownTimers = [];
    function cancelCountdown() {
      countdownTimers.forEach(clearTimeout);
      countdownTimers = [];
      countingDown = false;
      holdSince = null;
      showBadge(stage, "");
    }
    function startCountdown() {
      countingDown = true;
      holdSince = null;
      [3, 2, 1].forEach(function (n, i) {
        countdownTimers.push(setTimeout(function () {
          if (stage.wrap.isConnected) showBadge(stage, String(n));
        }, i * 700));
      });
      countdownTimers.push(setTimeout(function () {
        countdownTimers = [];
        countingDown = false;
        showBadge(stage, "");
        if (!stage.wrap.isConnected || !session.isRunning()) return;
        if (captureFromCamera("auto-capture")) needRelax = true;
      }, 3 * 700));
    }
    function onSmile(score) {
      /* score: 0..100, or null when no face is visible */
      var thr = +threshold.input.value;
      if (score === null) {
        meterFill.style.width = "0%";
        meterLabel.textContent = "👀 No face found — face the camera in good light";
        holdSince = null;
        return;
      }
      if (score > bestSmile) bestSmile = score;
      meterFill.style.width = score + "%";
      var face = score >= thr ? "😁" : score >= thr - 20 ? "😊" : score >= 25 ? "🙂" : "😶";
      meterLabel.textContent = face + " Smile: " + score + "%" +
        (countingDown ? " — hold it…"
          : score >= thr ? " — that's the smile! Hold it…"
          : " — smile bigger (need " + thr + "%)");
      if (!autoCheck.input.checked || shots.length >= 3 || countingDown) return;
      if (needRelax) {
        if (score < thr - 15) needRelax = false;
        return;
      }
      if (score >= thr) {
        if (!holdSince) holdSince = performance.now();
        else if (performance.now() - holdSince >= 1200) startCountdown();
      } else {
        holdSince = null;
      }
    }

    var session = cameraSession(stage, "face", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        cancelCountdown();
        stage.hint.style.display = "flex";
        meterLabel.textContent = "😶 Smile meter — camera off";
        meterFill.style.width = "0%";
        status.textContent = t + " You can still add photos with the upload below.";
        if (buttons) buttons.sync();
        renderStrip();
      },
      onRunning: function () {
        needRelax = false;
        status.textContent = "😀 Camera on. Smile big and hold it — auto-capture " +
          "will count down. Or press Capture any time.";
        if (buttons) buttons.sync();
        renderStrip();
      },
      onStop: function () {
        cancelCountdown();
        stage.hint.style.display = "flex";
        meterLabel.textContent = "😶 Smile meter — camera off";
        meterFill.style.width = "0%";
        status.textContent = "Camera stopped. Nothing was recorded or uploaded — " +
          "your strip downloads straight to your device.";
        if (buttons) buttons.sync();
        renderStrip();
      },
      onGone: function () { cancelCountdown(); },
      onFrame: function (lm) {
        var ctx = stage.overlay.getContext("2d");
        ctx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        if (!lm || lm.length < 292) { onSmile(null); return; }
        var s = smileScore(lm);
        var score = s ? s.score : null;
        /* Dashed face guide: green when the smile is big enough. */
        var g = faceGeom(lm, stage.overlay.width, stage.overlay.height);
        var smiling = score !== null && score >= +threshold.input.value;
        ctx.save();
        ctx.strokeStyle = smiling ? "rgba(34,197,94,0.95)" : "rgba(167,139,250,0.8)";
        ctx.lineWidth = Math.max(3, g.d * 0.045);
        ctx.setLineDash([g.d * 0.16, g.d * 0.11]);
        ctx.beginPath();
        ctx.ellipse(g.centre.x, g.centre.y + g.d * 0.55,
          g.d * 1.5, g.d * 1.95, g.angle, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        onSmile(score);
      }
    });
    buttons = sessionButtons(h, session, function () { renderStrip(); });
    captureBtn = bigBtn(h, "📸 Capture now", function () {
      if (!session.hasStream())
        throw new Error("Start the camera first — or upload a photo below.");
      if (shots.length >= 3)
        throw new Error("Strip is full (3 shots). Download it or clear to retake.");
      cancelCountdown();
      captureFromCamera("manual capture");
      needRelax = true;
    });
    downloadBtn = bigBtn(h, "⬇️ Download strip PNG", async function () {
      if (!shots.length) throw new Error("Take at least one photo first.");
      var strip = composeStrip(h, shots, frame);
      h.download(await h.canvasBlob(strip), "smile-photo-strip.png");
      h.toast("Photo strip downloaded");
    }, "ghost");
    clearBtn = bigBtn(h, "🗑️ Clear shots", function () {
      shots = [];
      bestSmile = 0;
      needRelax = false;
      cancelCountdown();
      renderStrip();
      status.textContent = "Shots cleared. Smile again for a fresh strip!";
    }, "ghost");
    renderStrip();
    buttons.sync();

    var drop = h.fileDrop({
      label: "No camera? Drop photos here (up to 3) or click to choose",
      accept: "image/*",
      multiple: true,
      onFiles: async function (files) {
        var added = 0;
        for (var i = 0; i < files.length && shots.length < 3; i++) {
          var loaded = await h.loadImage(files[i]);
          var scale = Math.min(1, 1280 / Math.max(loaded.w, loaded.h));
          var W = Math.max(2, Math.round(loaded.w * scale));
          var H = Math.max(2, Math.round(loaded.h * scale));
          var c = h.canvas(W, H);
          var ctx = c.getContext("2d");
          ctx.drawImage(loaded.img, 0, 0, W, H);
          URL.revokeObjectURL(loaded.url);
          applyBoothFilter(ctx, W, H, filter);
          if (addShot(c, "uploaded photo")) added++;
        }
        if (!added) throw new Error("Strip is full (3 shots). Download it or clear to retake.");
      }
    });

    root.append(
      privacyNote(h, "face-tracking"),
      sectionLabel(h, "🎨 Filter"), filterRow.wrap,
      sectionLabel(h, "🖼️ Strip frame"), frameRow.wrap,
      stage.wrap,
      meterWrap,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn, captureBtn),
      autoCheck.wrap,
      threshold.wrap,
      status,
      drop,
      sectionLabel(h, "🎞️ Your photo strip"),
      stripPreview,
      shotsLabel,
      actionsWrap(h, downloadBtn, clearBtn),
      h.note("How smile detection works: the booth measures how wide your mouth is " +
        "compared with your eyes, and how much your mouth corners lift — both from " +
        "face landmarks on this device. Hold a smile above the trigger for about a " +
        "second and the countdown starts; relax between shots so each photo is fresh. " +
        "If auto-capture feels too eager or too shy, move the trigger slider.")
    );
  });

  /* ================= 3. Sign Language Alphabet (ASL fingerspelling) ================= */
  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17]
  ];
  function drawHandSkeleton(ctx, lm, W, H, colour) {
    var lw = clamp(W / 300, 2.5, 6);
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    HAND_CONNECTIONS.forEach(function (pair) {
      var a = lm[pair[0]], b = lm[pair[1]];
      ctx.beginPath();
      ctx.moveTo((1 - a.x) * W, a.y * H);
      ctx.lineTo((1 - b.x) * W, b.y * H);
      ctx.stroke();
    });
    ctx.fillStyle = "#ffffff";
    lm.forEach(function (p, i) {
      ctx.beginPath();
      ctx.arc((1 - p.x) * W, p.y * H,
        (i === 4 || i % 4 === 0) ? lw * 1.7 : lw * 1.15, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  R("sign-language-alphabet", function (root, h) {
    var status = h.note("Press Start camera, hold one hand up with your palm facing " +
      "the camera and fingers pointing up, and form a letter. Or tap any letter in " +
      "the guide below to learn how it is signed — no camera needed for that.");
    var stage = makeStage(h, "Mirrored camera preview with hand tracking for ASL practice");
    var buttons = null;

    /* Big detected-letter readout */
    var readout = h.el("div");
    readout.style.cssText = "max-width:760px;margin:12px auto;text-align:center;" +
      "border-radius:16px;padding:14px 16px;background:linear-gradient(135deg," +
      "rgba(124,58,237,.16),rgba(236,72,153,.14));border:1px solid rgba(167,139,250,.5)";
    var bigLetter = h.el("div", null, "—");
    bigLetter.setAttribute("role", "status");
    bigLetter.setAttribute("aria-label", "Detected letter");
    bigLetter.style.cssText = "font-size:min(26vw,120px);line-height:1.05;font-weight:900;" +
      "background:linear-gradient(90deg,#7c3aed,#ec4899,#f59e0b);" +
      "-webkit-background-clip:text;background-clip:text;color:transparent";
    function setBigLetter(text) {
      bigLetter.textContent = text;
      var isLetter = text !== "—";
      bigLetter.style.background = isLetter
        ? "linear-gradient(90deg,#7c3aed,#ec4899,#f59e0b)" : "none";
      bigLetter.style.webkitBackgroundClip = isLetter ? "text" : "";
      bigLetter.style.backgroundClip = isLetter ? "text" : "";
      bigLetter.style.color = isLetter ? "transparent" : "#9ca3af";
    }
    setBigLetter("—");
    var readoutSub = h.el("div", null, "Detected letter will appear here");
    readoutSub.style.cssText = "font-size:16px;font-weight:700";
    readout.append(bigLetter, readoutSub);

    /* Practice panel */
    var target = "A";
    var score = 0, streak = 0, practised = 0;
    var practiceBox = h.el("div");
    practiceBox.style.cssText = "max-width:760px;margin:12px auto;text-align:center;" +
      "border-radius:16px;padding:16px;border:2px dashed rgba(34,197,94,.65)";
    var targetLabel = h.el("div");
    targetLabel.style.cssText = "font-size:19px;font-weight:800";
    var targetDesc = h.el("div");
    targetDesc.style.cssText = "font-size:16px;margin:6px 0";
    var scoreLabel = h.el("div");
    scoreLabel.style.cssText = "font-size:16px;font-weight:700;margin-top:8px";
    var nextBtn = bigBtn(h, "🎲 New target letter", function () { pickTarget(); });
    var skipBtn = bigBtn(h, "⏭️ Skip", function () {
      streak = 0;
      pickTarget();
      renderPractice("Skipped — streak reset. Try this one:");
    }, "ghost");
    var manualBtn = bigBtn(h, "✓ I practised it (no camera)", function () {
      practised++;
      renderPractice("Nice — marked as practised by hand. New target:");
      pickTarget(true);
    }, "ghost");
    practiceBox.append(targetLabel, targetDesc,
      actionsWrap(h, nextBtn, skipBtn, manualBtn), scoreLabel);
    practiceBox.querySelector(".actions").style.justifyContent = "center";

    function renderPractice(prefix) {
      targetLabel.textContent = (prefix ? prefix + " " : "🎯 Practice target: ") + target;
      targetDesc.textContent = ASL_GUIDE[target];
      scoreLabel.textContent = "🏆 Camera-confirmed: " + score +
        " · 🔥 streak: " + streak + " · ✋ practised by hand: " + practised;
      paintGuide();
    }
    function pickTarget(keepMessage) {
      var pool = ASL_SUPPORTED.filter(function (l) { return l !== target; });
      target = pool[Math.floor(Math.random() * pool.length)];
      successLock = false;
      matchSince = null;
      if (!keepMessage) renderPractice();
      else renderPractice("Nice — marked as practised by hand. New target:");
    }

    /* Clickable A–Z guide (the no-camera fallback, and target picker). */
    var guideDetail = h.note("");
    var guideGrid = h.el("div");
    guideGrid.style.cssText = "display:grid;grid-template-columns:" +
      "repeat(auto-fill,minmax(68px,1fr));gap:10px;max-width:760px;margin:10px auto";
    var guideBtns = {};
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").forEach(function (letter) {
      var supported = ASL_SUPPORTED.indexOf(letter) !== -1;
      var b = h.el("button", "btn ghost");
      b.type = "button";
      b.style.cssText = "min-height:68px;padding:8px 4px;font-weight:900;" +
        "font-size:26px;line-height:1.15;border-radius:14px";
      b.innerHTML = h.esc(letter) +
        "<span style='display:block;font-size:10px;font-weight:700;white-space:nowrap'>" +
        (supported ? "📷 camera" : "📖 guide only") + "</span>";
      b.setAttribute("aria-label", "Letter " + letter + ". " + ASL_GUIDE[letter] +
        (supported ? " Tap to practise it with the camera." : ""));
      b.addEventListener("click", function () {
        guideDetail.textContent = letter + " — " + ASL_GUIDE[letter];
        if (supported) {
          target = letter;
          successLock = false;
          matchSince = null;
          renderPractice("🎯 Practice target:");
          status.textContent = session.isRunning()
            ? "Now sign " + letter + " to the camera and hold it steady."
            : "Target set to " + letter + ". Press Start camera to sign it, " +
              "or practise from the description and tap “I practised it”.";
        } else {
          status.textContent = letter + " is guide-only here — the camera cannot " +
            "check it honestly (see the note above). You can still learn the shape.";
        }
      });
      guideBtns[letter] = b;
      guideGrid.appendChild(b);
    });
    function paintGuide() {
      Object.keys(guideBtns).forEach(function (letter) {
        var b = guideBtns[letter];
        var isTarget = letter === target;
        b.className = "btn " + (isTarget ? "primary" : "ghost");
        b.style.boxShadow = isTarget ? "0 6px 20px rgba(124,58,237,.5)" : "";
        b.setAttribute("aria-pressed", isTarget ? "true" : "false");
      });
    }

    /* Detection smoothing: show the majority letter of recent frames, and
       require a steady hold before a practice success counts. */
    var history = [];
    var stableLetter = null;
    var matchSince = null;
    var successLock = false;
    var handSeen = null;
    function stableFromHistory() {
      if (history.length < 5) return null;
      var counts = {};
      history.forEach(function (l) { counts[l] = (counts[l] || 0) + 1; });
      var best = null, bestN = 0;
      Object.keys(counts).forEach(function (l) {
        if (counts[l] > bestN) { best = l; bestN = counts[l]; }
      });
      return bestN >= 5 ? best : null;
    }
    function onDetection(result) {
      history.push(result.letter);
      if (history.length > 9) history.shift();
      var stable = stableFromHistory();
      if (stable && stable !== stableLetter) {
        stableLetter = stable;
        matchSince = null;
        if (stable === "?") {
          setBigLetter("?");
          readoutSub.textContent = "Hand seen, but the shape does not match a " +
            "supported letter yet — check the guide below.";
        } else {
          setBigLetter(stable);
          readoutSub.textContent = stable + " — " + ASL_GUIDE[stable] +
            " (match strength ≈ " + Math.round(result.confidence * 100) + "%, rough)";
        }
      }
      if (stable && stable === target && !successLock) {
        if (!matchSince) matchSince = performance.now();
        else if (performance.now() - matchSince >= 800) {
          successLock = true;
          matchSince = null;
          score++;
          streak++;
          readoutSub.textContent = "🎉 Yes! That is " + target + ". Well signed!";
          status.textContent = "🎉 Correct — " + target + " confirmed. " +
            "Next target coming up…";
          renderPractice("🎉 Correct! Target was:");
          setTimeout(function () {
            if (stage.wrap.isConnected) pickTarget();
          }, 1400);
        }
      } else if (stable !== target) {
        matchSince = null;
      }
    }
    function setHandStatus(seen) {
      if (handSeen === seen) return;
      handSeen = seen;
      if (!seen) {
        history = [];
        stableLetter = null;
        matchSince = null;
        setBigLetter("—");
        readoutSub.textContent = "No hand seen — hold one hand up, palm facing " +
          "the camera, fingers up, about an arm's length away.";
        status.textContent = "👀 No hand found. Good light, a plain background and " +
          "your whole hand in frame help a lot.";
      } else {
        status.textContent = "✋ Hand found. Form the target letter (" + target +
          ") and hold it steady for a moment.";
      }
    }

    var session = cameraSession(stage, "hand", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        handSeen = null;
        stage.hint.style.display = "flex";
        setBigLetter("—");
        readoutSub.textContent = "Camera off — the guide below still works.";
        status.textContent = t + " The clickable letter guide below works without a camera.";
        if (buttons) buttons.sync();
      },
      onRunning: function () {
        handSeen = null;
        setHandStatus(false);
        if (buttons) buttons.sync();
      },
      onStop: function () {
        handSeen = null;
        history = [];
        stableLetter = null;
        stage.hint.style.display = "flex";
        setBigLetter("—");
        readoutSub.textContent = "Camera stopped — the guide below still works.";
        status.textContent = "Camera stopped. Nothing was recorded or uploaded.";
        if (buttons) buttons.sync();
      },
      onGone: function () { /* navigated away; tracks already stopped */ },
      onFrame: function (lm) {
        var ctx = stage.overlay.getContext("2d");
        ctx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
        if (!lm || lm.length < 21) { setHandStatus(false); return; }
        setHandStatus(true);
        var result = classifyASL(lm);
        var match = result.letter === target;
        drawHandSkeleton(ctx, lm, stage.overlay.width, stage.overlay.height,
          match ? "rgba(34,197,94,0.95)" : "rgba(56,189,248,0.9)");
        onDetection(result);
      }
    });
    buttons = sessionButtons(h, session, null);
    renderPractice();
    guideDetail.textContent = "Tap a letter to see how it is signed. " +
      "📷 = the camera can check it · 📖 = guide only.";
    buttons.sync();

    root.append(
      privacyNote(h, "hand-tracking"),
      h.note("⚠️ Honest labelling: this is an approximate practice aid, not real " +
        "sign-language recognition. It pattern-matches hand landmarks for " +
        ASL_SUPPORTED.length + " ASL fingerspelling letters (" +
        ASL_SUPPORTED.join(", ") + ") with your palm facing the camera. Lighting, " +
        "angle, distance and hand shape all affect accuracy, similar letters " +
        "(A/S/T, U/V/K) can be confused, and letters needing motion (J, Z) or a " +
        "hidden thumb (E, M, N) are guide-only. It is not a substitute for " +
        "learning from Deaf teachers and real sign language."),
      stage.wrap,
      readout,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn),
      status,
      practiceBox,
      sectionLabel(h, "🔤 Letter guide — tap a letter"),
      guideGrid,
      guideDetail,
      h.note("Tips: use one hand, palm flat to the camera, fingers pointing up " +
        "(except G, H, P, Q which point sideways or down), about an arm's length " +
        "away, with light on your hand and a plain background. Hold each letter " +
        "steady — the readout smooths out flicker, and practice success needs a " +
        "steady hold of about a second.")
    );
  });
})();
