/* ToolsForAll — Batch 7 camera games (Daily & Fun):
   Rock Paper Scissors, Don't Smile Challenge, Emoji Mimic Challenge,
   Flappy Face.
   Local only: no token, no API key, no server inference, no uploads.
   The MediaPipe hand/face models are downloaded once (pinned CDN, only
   when the visitor presses Start camera on one of these pages) and run
   entirely on the visitor's device. Camera video stays on the device and
   is never uploaded, recorded or stored. Every game also works fully
   with mouse, touch and keyboard, with no camera at all. All sounds are
   synthesised with WebAudio — there are no audio files. */
(function () {
  "use strict";

  var G = (typeof window !== "undefined") ? window
    : (typeof globalThis !== "undefined" ? globalThis : {});
  var R = (G.TFA && typeof G.TFA.register === "function")
    ? G.TFA.register : function () { /* headless test: logic still exposed */ };

  /* Pinned on-device model assets (loaded on demand, these pages only).
     Same pins as batch5-camera.js / batch6-camera1.js / batch6-camera2.js. */
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
  var HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

  /* =====================================================================
     Pure logic (no DOM, no camera, no audio) — exposed as
     window.TFABatch7Camera1 so it can be unit-tested headlessly with
     simulated landmarks. Landmark coordinates are normalised 0..1
     (MediaPipe style) unless a name says otherwise.
     ===================================================================== */
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function avgPt(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  /* Exponential smoothing: prev may be null (first sample wins). */
  function ema(prev, value, alpha) {
    if (!isNum(value)) return prev;
    if (!isNum(prev)) return value;
    return prev + (value - prev) * clamp(alpha, 0, 1);
  }
  function median(list) {
    if (!list || !list.length) return null;
    var s = list.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  /* Seconds -> "1:23.4" (or "23.4s" under a minute when short=true). */
  function formatTime(seconds, short) {
    var s = Math.max(0, isNum(seconds) ? seconds : 0);
    var m = Math.floor(s / 60);
    var rest = s - m * 60;
    var restText = (rest < 10 && m > 0 ? "0" : "") + rest.toFixed(1);
    if (m > 0) return m + ":" + restText;
    return short ? rest.toFixed(1) + "s" : "0:" + restText;
  }

  /* ---------- hand shape (shared finger test, as batch6-camera2) ----------
     21 landmarks: 0 wrist · thumb 1-4 · index 5-8 · middle 9-12 ·
     ring 13-16 · pinky 17-20. A finger is "extended" when its tip is
     clearly farther from the wrist than its PIP joint AND the finger is
     fairly straight — both ratios, so hand size / camera distance and
     hand rotation do not matter. */
  function validHand(lm) {
    if (!lm || lm.length < 21) return false;
    for (var i = 0; i < 21; i++) {
      if (!lm[i] || !isNum(lm[i].x) || !isNum(lm[i].y)) return false;
    }
    return true;
  }
  function fingerShape(lm, mcp, pip, dip, tip) {
    var seg = dist(lm[mcp], lm[pip]) + dist(lm[pip], lm[dip]) + dist(lm[dip], lm[tip]);
    var straight = seg > 1e-9 ? dist(lm[mcp], lm[tip]) / seg : 0;
    var pipD = dist(lm[pip], lm[0]);
    var reach = pipD > 1e-9 ? dist(lm[tip], lm[0]) / pipD : 0;
    return {
      straight: straight, reach: reach,
      extended: reach > 1.07 && straight > 0.82,
      semi: reach > 0.95 && straight > 0.55
    };
  }
  function handFingers(lm) {
    if (!validHand(lm)) return null;
    var f = {
      index: fingerShape(lm, 5, 6, 7, 8),
      middle: fingerShape(lm, 9, 10, 11, 12),
      ring: fingerShape(lm, 13, 14, 15, 16),
      pinky: fingerShape(lm, 17, 18, 19, 20)
    };
    f.up = {
      index: f.index.extended, middle: f.middle.extended,
      ring: f.ring.extended, pinky: f.pinky.extended
    };
    f.upCount = (f.up.index ? 1 : 0) + (f.up.middle ? 1 : 0) +
      (f.up.ring ? 1 : 0) + (f.up.pinky ? 1 : 0);
    return f;
  }

  /* ---------- Rock Paper Scissors ----------
     fist (no finger extended) = rock · open hand (3-4 fingers) = paper ·
     index+middle only = scissors. Anything else (pointing, pinky only…)
     is null = "not a move yet", never a guessed move. The thumb is
     ignored: people hold it differently in all three shapes. */
  var RPS_MOVES = ["rock", "paper", "scissors"];
  var RPS_EMOJI = { rock: "✊", paper: "✋", scissors: "✌️" };
  var RPS_LABEL = { rock: "Rock", paper: "Paper", scissors: "Scissors" };
  function classifyRPS(lm) {
    var f = handFingers(lm);
    if (!f) return { move: null, confidence: 0, fingers: null };
    var up = f.up;
    function done(move, conf) {
      return { move: move, confidence: clamp(conf, 0, 1), fingers: f };
    }
    if (up.index && up.middle && !up.ring && !up.pinky) {
      var margin = Math.min(f.index.reach, f.middle.reach) - 1.07;
      return done("scissors", 0.78 + clamp(margin, 0, 0.25));
    }
    if (f.upCount >= 3) return done("paper", f.upCount === 4 ? 0.92 : 0.8);
    if (f.upCount === 0) {
      /* A half-open hand (fingers semi-extended) is not a fist yet. */
      var semiCount = (f.index.semi ? 1 : 0) + (f.middle.semi ? 1 : 0) +
        (f.ring.semi ? 1 : 0) + (f.pinky.semi ? 1 : 0);
      if (semiCount >= 3) return done(null, 0.3);
      return done("rock", semiCount === 0 ? 0.9 : 0.72);
    }
    return done(null, 0.35);
  }
  /* "win" | "lose" | "draw" from the player's point of view. */
  function rpsWinner(player, cpu) {
    if (RPS_MOVES.indexOf(player) < 0 || RPS_MOVES.indexOf(cpu) < 0) return null;
    if (player === cpu) return "draw";
    var beats = { rock: "scissors", scissors: "paper", paper: "rock" };
    return beats[player] === cpu ? "win" : "lose";
  }
  /* randValue in [0,1) -> a move. Fair uniform pick. */
  function rpsCpuPick(randValue) {
    var i = Math.floor(clamp(isNum(randValue) ? randValue : 0, 0, 0.999999) * 3);
    return RPS_MOVES[i];
  }
  /* Best-of match: target = round wins needed (best of 5 -> 3).
     target 0 = endless. Returns "you" | "cpu" | null (still playing). */
  function rpsMatchWinner(you, cpu, target) {
    if (!target || target < 1) return null;
    if (you >= target && you > cpu) return "you";
    if (cpu >= target && cpu > you) return "cpu";
    return null;
  }
  /* At "Shoot!" the move is the most frequent non-null gesture seen in
     the last windowMs (ties: the most recent). samples: [{move, at}]. */
  function pickStableGesture(samples, now, windowMs) {
    var counts = {}, lastAt = {}, best = null;
    (samples || []).forEach(function (s) {
      if (!s || RPS_MOVES.indexOf(s.move) < 0) return;
      if (now - s.at > windowMs || s.at > now) return;
      counts[s.move] = (counts[s.move] || 0) + 1;
      lastAt[s.move] = Math.max(lastAt[s.move] || 0, s.at);
    });
    RPS_MOVES.forEach(function (m) {
      if (!counts[m]) return;
      if (!best || counts[m] > counts[best] ||
          (counts[m] === counts[best] && lastAt[m] > lastAt[best])) best = m;
    });
    return best;
  }

  /* ---------- face features ----------
     MediaPipe face mesh indices used:
       61 / 291 mouth corners · 13 upper inner lip · 14 lower inner lip
       eye A corners 33/133, lids 159/145 · eye B corners 362/263, lids 386/374
       brows 105 (A side) / 334 (B side) · forehead 10 · chin 152
     Every feature is a scale-free ratio, so distance from the camera
     does not matter. Smile scoring matches batch6-camera2 smileScore. */
  function faceFeatures(lm) {
    if (!lm || lm.length < 468) return null;
    var need = [61, 291, 13, 14, 33, 133, 159, 145, 362, 263, 386, 374, 105, 334];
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
    var widthRatio = mouthW / eyeD;                  /* ~0.8 neutral, ~1.05+ big smile */
    var cornerLift = (lipCentre.y - cornerAvgY) / mouthW;
    var openness = dist(lm[13], lm[14]) / mouthW;    /* 0 closed, ~0.45 wide open */
    var widthPart = clamp((widthRatio - 0.74) / 0.30, 0, 1);
    var liftPart = clamp((cornerLift + 0.01) / 0.14, 0, 1);
    var openPart = clamp(openness / 0.45, 0, 1);
    var smile = Math.round(100 * clamp(
      widthPart * 0.52 + liftPart * 0.40 + openPart * 0.08, 0, 1));

    /* Eye aspect ratio: lid gap / eye width. Open ~0.28, closed < 0.13. */
    function ear(corner1, corner2, lidTop, lidBottom) {
      var w = dist(lm[corner1], lm[corner2]);
      return w > 1e-6 ? dist(lm[lidTop], lm[lidBottom]) / w : 0;
    }
    var earA = ear(33, 133, 159, 145);
    var earB = ear(362, 263, 386, 374);

    /* Brow raise: brow-to-eye vertical gap in inter-eye units.
       Neutral ~0.30, raised ~0.45+. */
    var browGap = ((eyeA.y - lm[105].y) + (eyeB.y - lm[334].y)) / 2 / eyeD;
    var browRaise = clamp((browGap - 0.27) / 0.18, 0, 1);

    return {
      smile: smile,                 /* 0..100 */
      widthRatio: widthRatio,
      cornerLift: cornerLift,
      mouthOpen: openness,          /* ratio, 0..~0.6 */
      mouthOpenScore: openPart,     /* 0..1 */
      earA: earA, earB: earB,
      earAvg: (earA + earB) / 2,
      earMin: Math.min(earA, earB),
      earMax: Math.max(earA, earB),
      browGap: browGap,
      browRaise: browRaise          /* 0..1 */
    };
  }
  function smileScore(lm) {
    var f = faceFeatures(lm);
    return f ? f.smile : null;
  }

  /* ---------- Emoji Mimic expressions ----------
     Each target scores 0..100 from faceFeatures. Scores reward the
     defining cue and lightly penalise the opposite cue, so e.g. a big
     smile does not also max out "brows" or "mouth open". */
  var EXPRESSIONS = [
    { id: "smile", emoji: "😄", label: "Big smile",
      hint: "Smile as wide as you can — show those teeth!" },
    { id: "surprise", emoji: "😲", label: "Surprised",
      hint: "Brows up, eyes wide, mouth open — you just saw a ghost!" },
    { id: "wink", emoji: "😉", label: "Wink",
      hint: "Close ONE eye and keep the other open. A little smile helps." },
    { id: "mouth-open", emoji: "😮", label: "Mouth wide open",
      hint: "Drop your jaw — biggest O mouth you can make." },
    { id: "brows", emoji: "🤨", label: "Brows up",
      hint: "Raise both eyebrows high, mouth closed, very suspicious." }
  ];
  function expressionById(id) {
    for (var i = 0; i < EXPRESSIONS.length; i++) {
      if (EXPRESSIONS[i].id === id) return EXPRESSIONS[i];
    }
    return null;
  }
  function expressionScore(f, id) {
    if (!f) return null;
    var eyesWide = clamp((f.earAvg - 0.24) / 0.14, 0, 1);
    var mouthClosed = 1 - clamp(f.mouthOpen / 0.22, 0, 1);
    var score;
    if (id === "smile") {
      score = f.smile;
    } else if (id === "surprise") {
      score = 100 * clamp(f.browRaise * 0.38 + f.mouthOpenScore * 0.42 +
        eyesWide * 0.20, 0, 1);
    } else if (id === "wink") {
      /* One eye shut (<0.15), the other open (>0.20). */
      var shut = clamp((0.17 - f.earMin) / 0.09, 0, 1);
      var open = clamp((f.earMax - 0.17) / 0.10, 0, 1);
      var bothShutPenalty = f.earMax < 0.15 ? 0.25 : 1;
      /* Multiplicative: an open eye alone (neutral face) scores ~0. */
      score = 100 * clamp(shut * (0.7 + 0.3 * open), 0, 1) * bothShutPenalty;
      if (f.smile >= 35) score = Math.min(100, score + 6);
    } else if (id === "mouth-open") {
      score = 100 * clamp(f.mouthOpenScore * 0.92 +
        clamp(f.mouthOpen / 0.55, 0, 1) * 0.08, 0, 1);
    } else if (id === "brows") {
      score = 100 * clamp(f.browRaise * 0.82 + mouthClosed * 0.18, 0, 1);
    } else {
      return null;
    }
    return Math.round(clamp(score, 0, 100));
  }
  /* Round points: best match % + small early-lock bonus (max +10). */
  function mimicRoundPoints(bestMatch, secondsLeft) {
    var bonus = clamp(Math.round((isNum(secondsLeft) ? secondsLeft : 0) * 2), 0, 10);
    return clamp(Math.round(bestMatch || 0), 0, 100) + bonus;
  }
  function mimicGrade(total, rounds) {
    if (!rounds) return "—";
    var pct = total / (rounds * 110) * 100;
    if (pct >= 85) return "🏆 Emoji twin!";
    if (pct >= 70) return "🌟 Expression star";
    if (pct >= 50) return "😊 Face gymnast";
    if (pct >= 30) return "🙂 Warming up";
    return "😶 Poker face champion";
  }
  /* Shuffled target sequence with no immediate repeats (randFn -> [0,1)). */
  function mimicSequence(rounds, randFn) {
    var rand = typeof randFn === "function" ? randFn : Math.random;
    var seq = [], last = null, guard = 0;
    while (seq.length < rounds && guard++ < rounds * 40) {
      var pick = EXPRESSIONS[Math.floor(clamp(rand(), 0, 0.999999) *
        EXPRESSIONS.length)].id;
      if (pick === last && EXPRESSIONS.length > 1) continue;
      seq.push(pick);
      last = pick;
    }
    while (seq.length < rounds) seq.push(EXPRESSIONS[seq.length % EXPRESSIONS.length].id);
    return seq;
  }

  /* ---------- Don't Smile ----------
     A breach = smoothed smile at/above threshold held for holdMs, so a
     single noisy frame (or a blink of the tracker) cannot end the game.
     update(score, nowMs) -> true exactly once, on the breaching frame. */
  function createBreachDetector(threshold, holdMs) {
    var since = null, breached = false;
    return {
      update: function (score, nowMs) {
        if (breached) return false;
        if (!isNum(score) || score < threshold) { since = null; return false; }
        if (since === null) since = nowMs;
        if (nowMs - since >= holdMs) { breached = true; return true; }
        return false;
      },
      reset: function () { since = null; breached = false; },
      danger: function (score) {
        return isNum(score) && score >= threshold - 15 && score < threshold;
      }
    };
  }
  /* Effective threshold after neutral-face calibration: never below the
     player's slider, always comfortably above their resting face. */
  function calibratedThreshold(sliderValue, baseline) {
    var base = isNum(baseline) ? baseline + 22 : 0;
    return Math.round(clamp(Math.max(sliderValue || 50, base), 35, 85));
  }
  function dontSmileRank(seconds) {
    if (seconds >= 90) return "🗿 Statue. Absolute statue.";
    if (seconds >= 60) return "🧊 Ice cold — barely a twitch.";
    if (seconds >= 40) return "😤 Serious poker face.";
    if (seconds >= 25) return "😐 Strong effort!";
    if (seconds >= 12) return "🙂 The giggles got you.";
    return "😂 Instant giggles!";
  }

  /* ---------- Flappy Face ----------
     Bird physics in canvas pixels; gravity/flap scale with stage height
     so the game feels the same at any camera aspect. */
  function flapPhysics(H) {
    return {
      gravity: 2.05 * H,       /* px/s^2 */
      flapVel: -0.64 * H,      /* px/s */
      maxFall: 1.05 * H        /* px/s */
    };
  }
  function stepBird(bird, dt, H) {
    var p = flapPhysics(H);
    bird.vy = Math.min(bird.vy + p.gravity * dt, p.maxFall);
    bird.y += bird.vy * dt;
    return bird;
  }
  function flapBird(bird, H) {
    bird.vy = flapPhysics(H).flapVel;
    return bird;
  }
  /* Pipe: {x, w, gapY (centre), gapH, scored}. Bird is a circle. */
  function birdHitsPipe(birdX, birdY, r, pipe, H) {
    if (birdY - r <= 0 || birdY + r >= H) return true;
    if (birdX + r < pipe.x || birdX - r > pipe.x + pipe.w) return false;
    var gapTop = pipe.gapY - pipe.gapH / 2;
    var gapBottom = pipe.gapY + pipe.gapH / 2;
    return birdY - r < gapTop || birdY + r > gapBottom;
  }
  function pipePassed(birdX, pipe) {
    return !pipe.scored && pipe.x + pipe.w < birdX;
  }
  /* Next pipe gap centre, kept reachable: within [margin, H-margin] and
     not an impossible jump from the previous gap. randValue in [0,1). */
  function nextGapY(prevGapY, H, gapH, randValue) {
    var margin = gapH / 2 + H * 0.06;
    var lo = margin, hi = Math.max(lo, H - margin);
    var y = lo + clamp(isNum(randValue) ? randValue : 0.5, 0, 1) * (hi - lo);
    if (isNum(prevGapY)) {
      var maxJump = H * 0.42;
      y = clamp(y, prevGapY - maxJump, prevGapY + maxJump);
      y = clamp(y, lo, hi);
    }
    return y;
  }
  /* Edge-triggered flap from face features, with re-arm hysteresis and
     a cooldown so one long blink / open mouth = exactly one flap.
     mode: "blink" | "mouth" | "either". update(f, nowMs) -> bool. */
  function createFlapDetector(mode) {
    var blinkArmed = true, mouthArmed = true, lastFlapAt = -1e9;
    return {
      update: function (f, nowMs) {
        if (!f) return false;
        var wantBlink = mode === "blink" || mode === "either";
        var wantMouth = mode === "mouth" || mode === "either";
        var trigger = false;
        if (wantBlink) {
          if (f.earAvg > 0.22) blinkArmed = true;
          else if (blinkArmed && f.earAvg < 0.155) { trigger = true; blinkArmed = false; }
        }
        if (wantMouth) {
          if (f.mouthOpen < 0.18) mouthArmed = true;
          else if (mouthArmed && f.mouthOpen > 0.30) { trigger = true; mouthArmed = false; }
        }
        if (trigger && nowMs - lastFlapAt >= 240) {
          lastFlapAt = nowMs;
          return true;
        }
        return false;
      },
      reset: function () {
        blinkArmed = true; mouthArmed = true; lastFlapAt = -1e9;
      }
    };
  }

  G.TFABatch7Camera1 = {
    clamp: clamp, dist: dist, ema: ema, median: median,
    formatTime: formatTime,
    validHand: validHand, fingerShape: fingerShape, handFingers: handFingers,
    classifyRPS: classifyRPS, rpsWinner: rpsWinner, rpsCpuPick: rpsCpuPick,
    rpsMatchWinner: rpsMatchWinner, pickStableGesture: pickStableGesture,
    RPS_MOVES: RPS_MOVES.slice(), RPS_EMOJI: RPS_EMOJI, RPS_LABEL: RPS_LABEL,
    faceFeatures: faceFeatures, smileScore: smileScore,
    EXPRESSIONS: EXPRESSIONS, expressionById: expressionById,
    expressionScore: expressionScore, mimicRoundPoints: mimicRoundPoints,
    mimicGrade: mimicGrade, mimicSequence: mimicSequence,
    createBreachDetector: createBreachDetector,
    calibratedThreshold: calibratedThreshold, dontSmileRank: dontSmileRank,
    flapPhysics: flapPhysics, stepBird: stepBird, flapBird: flapBird,
    birdHitsPipe: birdHitsPipe, pipePassed: pipePassed, nextGapY: nextGapY,
    createFlapDetector: createFlapDetector
  };

  /* ================= shared plumbing (batch6 pattern) ================= */
  function rand(lo, hi) { return lo + Math.random() * (hi - lo); }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function reducedMotion() {
    try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
    catch (e) { return false; }
  }
  function mediaError(e) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError"))
      return "Camera permission was denied. Click the camera icon in your browser's " +
        "address bar, allow camera access for this site, then press Start camera again.";
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError"))
      return "No camera was found on this device. Plug one in (or check it is not " +
        "disabled in system settings) and press Start camera again.";
    if (e && e.name === "NotReadableError")
      return "Your camera is busy — another app or tab may be using it. Close that " +
        "and press Start camera again.";
    if (e && e.name === "AbortError")
      return "Starting the camera was interrupted. Press Start camera to try again.";
    return "Could not start the camera" + (e && e.message ? ": " + e.message : ".");
  }
  function cameraUnavailableReason() {
    if (typeof window !== "undefined" && window.isSecureContext === false)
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
    "Check your internet connection and press Start camera to retry — your camera " +
    "video has not been uploaded anywhere.";
  function modelErrorText(e, what) {
    if (e && e.tfaTimeout) return e.message;
    return "The " + what + " model could not load (" +
      ((e && e.message) || "unknown error") + "). It downloads once from a pinned " +
      "CDN — check your internet connection (an ad-blocker can block it too; allow " +
      "cdn.jsdelivr.net and storage.googleapis.com) and press Start camera to retry. " +
      "Your camera video was never uploaded.";
  }

  /* One shared landmarker per kind across these tools. GPU delegate first
     (faster), CPU fallback (most compatible). Cache cleared on failure so
     pressing Start again retries cleanly. */
  var mpPromise = null;
  var modelCache = {};    /* kind -> Promise<model> */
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
          var baseOptions = {
            modelAssetPath: kind === "hand" ? HAND_MODEL : FACE_MODEL,
            delegate: delegate
          };
          if (kind === "hand") {
            return mp.mod.HandLandmarker.createFromOptions(mp.vision, {
              baseOptions: baseOptions, runningMode: "VIDEO", numHands: 1,
              minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5,
              minTrackingConfidence: 0.5
            });
          }
          return mp.mod.FaceLandmarker.createFromOptions(mp.vision, {
            baseOptions: baseOptions, runningMode: "VIDEO", numFaces: 1,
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

  /* ---------- small UI helpers (48px+ touch targets, shiny) ---------- */
  function bigBtn(h, label, fn, cls) {
    var b = h.btn(label, fn, cls);
    b.style.cssText = "min-height:48px;padding:10px 18px;font-size:16px;font-weight:700";
    return b;
  }
  function actionsWrap(h) {
    var w = h.actions.apply(null, Array.prototype.slice.call(arguments, 1));
    w.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:12px 0";
    return w;
  }
  function chipRow(h, options, current, onPick, ariaLabel) {
    var value = current;
    var btns = {};
    var wrap = actionsWrap(h);
    if (ariaLabel) wrap.setAttribute("aria-label", ariaLabel);
    function paint() {
      options.forEach(function (o) {
        var b = btns[o[0]];
        var on = String(value) === String(o[0]);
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
    r.style.cssText = "flex:1 1 180px;min-height:48px";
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
    return h.note("🔒 Private by design: the camera only starts when you press " +
      "Start camera, and video stays on this device — processed in your browser, " +
      "never uploaded, never recorded. The " + what + " model downloads once from " +
      "a pinned CDN; after that, tracking runs locally. Press Stop camera and the " +
      "camera light goes off. No camera? Every game below also works without one.");
  }
  function sectionLabel(h, text) {
    var p = h.el("p", null, h.esc(text));
    p.style.cssText = "font-weight:800;font-size:16px;margin:14px 0 2px";
    return p;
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
  /* Label + gradient bar meter (smile / match %). set(pct, labelText). */
  function makeMeter(h, initialLabel) {
    var wrap = h.el("div");
    wrap.style.cssText = "max-width:900px;margin:10px auto";
    var label = h.el("div", null, h.esc(initialLabel));
    label.style.cssText = "font-weight:800;font-size:17px;margin-bottom:6px";
    label.setAttribute("role", "status");
    var track = h.el("div");
    track.style.cssText = "height:26px;border-radius:999px;overflow:hidden;" +
      "background:rgba(128,128,128,.25);border:1px solid rgba(128,128,128,.4)";
    var fill = h.el("div");
    fill.style.cssText = "height:100%;width:0%;border-radius:999px;" +
      "background:linear-gradient(90deg,#38bdf8,#22c55e,#facc15,#f97316)" +
      (reducedMotion() ? "" : ";transition:width .15s");
    track.appendChild(fill);
    wrap.append(label, track);
    return {
      wrap: wrap,
      set: function (pct, text) {
        fill.style.width = clamp(pct || 0, 0, 100) + "%";
        if (text != null) label.textContent = text;
      }
    };
  }
  /* Big centred scoreboard line, announced politely on change. */
  function makeScoreboard(h, initial) {
    var d = h.el("div", null, h.esc(initial));
    d.style.cssText = "text-align:center;font-weight:900;font-size:22px;margin:10px 0";
    d.setAttribute("aria-live", "polite");
    return d;
  }

  /* Responsive stage: mirrored video + optional uploaded photo + one game
     canvas stacked on top. Logical width is fixed at 960; height follows
     the camera aspect once it starts so landmark coordinates line up with
     the picture. */
  var STAGE_W = 960;
  function makeStage(h, label) {
    var wrap = h.el("div");
    wrap.style.cssText = "position:relative;width:100%;max-width:900px;margin:12px auto;" +
      "aspect-ratio:4/3;background:radial-gradient(120% 120% at 50% 0%,#1e293b 0%,#0b1020 70%);" +
      "border-radius:16px;overflow:hidden;border:2px solid rgba(167,139,250,.55);" +
      "box-shadow:0 10px 34px rgba(124,58,237,.28)";
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("aria-label", "Camera preview (mirrored). Video stays on this device.");
    video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "object-fit:cover;transform:scaleX(-1);display:none";
    var photo = h.el("img");
    photo.alt = "Your uploaded photo (shown only on this device)";
    photo.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "object-fit:cover;display:none";
    var canvas = h.canvas(STAGE_W, 720);
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "display:block;touch-action:none";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    wrap.append(video, photo, canvas);
    return { wrap: wrap, video: video, photo: photo, canvas: canvas,
             ctx: canvas.getContext("2d") };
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
     hooks: onFrame(landmarksOrNull), onStatus(text), onError(message),
     onStream(), onRunning(), onStop(), onGone(). start() never throws —
     failures are reported via onError with a ready-to-show message.
     stop() stops every track + cancels RAF. If the tool is navigated
     away from, the loop notices the stage is disconnected and stops the
     camera by itself. The camera only ever starts from an explicit
     Start camera button press. */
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
              "Press Start camera to retry.");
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
        try { await stage.video.play(); } catch (e) { /* autoplay attr covers it */ }
        if (myToken !== token) return false;
        if (stage.video.videoWidth) {
          fitStageToVideo(stage, hooks.onResize);
          if (hooks.onStream) hooks.onStream();
        } else {
          stage.video.onloadedmetadata = function () {
            if (myToken === token) {
              fitStageToVideo(stage, hooks.onResize);
              if (hooks.onStream) hooks.onStream();
            }
          };
        }
        var track = s.getVideoTracks()[0];
        if (track) track.onended = function () {
          if (running && myToken === token) {
            fail("⚠️ The camera was disconnected or turned off. Press Start camera to retry.");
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
  /* Start/Stop button pair wired to a session, with disabled-state sync.
     The sync poll stops itself once the stage leaves the page. */
  function sessionButtons(h, stage, session, extra) {
    var startBtn, stopBtn, syncTimer = null;
    function sync() {
      startBtn.disabled = session.isStarting() || session.hasStream();
      stopBtn.disabled = !session.hasStream() && !session.isStarting();
      if (extra) extra(session);
    }
    function syncSoon() {
      sync();
      if (syncTimer) clearInterval(syncTimer);
      var ticks = 0;
      syncTimer = setInterval(function () {
        ticks++;
        if (!stage.wrap.isConnected || ticks > 240 ||
            (!session.isStarting() && ticks > 2)) {
          clearInterval(syncTimer);
          syncTimer = null;
        }
        sync();
      }, 250);
    }
    startBtn = bigBtn(h, "📷 Start camera", function () { session.start(); syncSoon(); });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () { session.stop(); sync(); }, "ghost");
    return { startBtn: startBtn, stopBtn: stopBtn, sync: sync, syncSoon: syncSoon };
  }

  /* Game/render loop, independent of the camera. Stops itself (and calls
     onGone, e.g. to stop camera + audio + key handlers) once the stage
     has been in the page and then removed — the visitor navigated away. */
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

  /* ---- tiny WebAudio kit: lazy context (autoplay policy), synthesised
     blips only. Created from a user gesture, never on page load. ---- */
  function audioKit() {
    var kit = { ctx: null, master: null, volume: 0.7, enabled: true };
    kit.ensure = function () {
      if (!kit.enabled) return null;
      try {
        if (!kit.ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          kit.ctx = new AC();
          kit.master = kit.ctx.createGain();
          kit.master.gain.value = kit.volume;
          kit.master.connect(kit.ctx.destination);
        }
        if (kit.ctx.state === "suspended") kit.ctx.resume().catch(function () { /* ignore */ });
        return kit.ctx;
      } catch (e) { return null; }
    };
    kit.close = function () {
      if (kit.ctx) { kit.ctx.close().catch(function () { /* ignore */ }); kit.ctx = null; kit.master = null; }
    };
    kit.tone = function (dur, type, freqFrom, freqTo, gain, delay) {
      if (!kit.ensure()) return;
      var ctx = kit.ctx, t = ctx.currentTime + (delay || 0);
      var osc = ctx.createOscillator();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freqFrom, t);
      if (freqTo && freqTo !== freqFrom)
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + dur);
      var g = ctx.createGain();
      g.gain.setValueAtTime(gain || 0.25, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g); g.connect(kit.master);
      osc.start(t); osc.stop(t + dur + 0.05);
    };
    kit.jingle = function (notes, type) {
      notes.forEach(function (freq, i) {
        kit.tone(0.16, type || "triangle", freq, freq, 0.22, i * 0.11);
      });
    };
    return kit;
  }
  function soundToggle(h, kit) {
    var c = h.checkbox("🔊 Sound on", true);
    c.wrap.style.cssText = "display:flex;align-items:center;gap:10px;" +
      "min-height:48px;font-size:16px;font-weight:600;cursor:pointer";
    c.input.style.cssText = "width:24px;height:24px";
    c.input.addEventListener("change", function () { kit.enabled = c.input.checked; });
    return c.wrap;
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
      ctx.fillStyle = "rgba(5,8,20,0.38)"; /* dim selfie so game pops */
      ctx.fillRect(0, 0, W, H);
      return;
    }
    var grad = ctx.createRadialGradient(W / 2, -H * 0.2, 60, W / 2, H / 2, W * 0.85);
    grad.addColorStop(0, hueA || "#243b6b");
    grad.addColorStop(0.55, "#141c38");
    grad.addColorStop(1, hueB || "#0b1020");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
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
    ctx.fillStyle = "rgba(6,10,24,0.55)";
    ctx.fillRect(0, 0, W, H);
    var pw = Math.min(W * 0.88, 680), ph = 150 + lines.length * 38;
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
    var titleSize = Math.round(clamp(W * 0.052, 30, 52));
    ctx.font = "800 " + titleSize + "px system-ui, sans-serif";
    while (titleSize > 20 && ctx.measureText(title).width > pw - 44) {
      titleSize -= 2;
      ctx.font = "800 " + titleSize + "px system-ui, sans-serif";
    }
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
  function stepParticles(ctx, list, dt) {
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.age += dt;
      if (p.age >= p.life) { list.splice(i, 1); continue; }
      p.vy += 500 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.save();
      ctx.globalAlpha = 1 - p.age / p.life;
      ctx.fillStyle = p.colour;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15],
    [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
  ];
  function drawHandSkeleton(ctx, lm, W, H, colour) {
    if (!lm) return;
    var lw = clamp(W / 300, 2.5, 6);
    ctx.save();
    ctx.strokeStyle = colour || "rgba(34,211,238,0.9)";
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    HAND_CONNECTIONS.forEach(function (pair) {
      var a = lm[pair[0]], b = lm[pair[1]];
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo((1 - a.x) * W, a.y * H); /* mirrored selfie view */
      ctx.lineTo((1 - b.x) * W, b.y * H);
      ctx.stroke();
    });
    ctx.fillStyle = "#ffffff";
    lm.forEach(function (p) {
      ctx.beginPath();
      ctx.arc((1 - p.x) * W, p.y * H, lw * 1.3, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }
  /* Dashed face guide ellipse from landmarks (mirrored). */
  function drawFaceGuide(ctx, lm, W, H, colour) {
    if (!lm || lm.length < 468) return;
    function pt(i) { return { x: (1 - lm[i].x) * W, y: lm[i].y * H }; }
    var eyeA = avgPt(pt(33), pt(133));
    var eyeB = avgPt(pt(362), pt(263));
    var centre = avgPt(eyeA, eyeB);
    var d = Math.max(dist(eyeA, eyeB), 8);
    var angle = Math.atan2(eyeB.y - eyeA.y, eyeB.x - eyeA.x);
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    ctx.save();
    ctx.strokeStyle = colour || "rgba(167,139,250,0.85)";
    ctx.lineWidth = Math.max(3, d * 0.045);
    ctx.setLineDash([d * 0.16, d * 0.11]);
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y + d * 0.55, d * 1.5, d * 1.95, angle, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /* ================= 1. Rock Paper Scissors ================= */
  R("rock-paper-scissors", function (root, h) {
    var stage = makeStage(h, "Rock Paper Scissors game. Show a fist for rock, " +
      "an open hand for paper, or two fingers for scissors when the countdown " +
      "says Shoot, or tap the Rock, Paper and Scissors buttons below.");
    var ctx = stage.ctx;
    var kit = audioKit();
    var status = h.note("Press Start camera and play with your hand — ✊ fist is " +
      "rock, ✋ open hand is paper, ✌️ two fingers is scissors. No camera? Tap a " +
      "move button below; the game is fully playable either way.");
    var scoreboard = makeScoreboard(h, "You 0 — 0 Computer");
    var result = h.resultBox();
    var buttons = null;

    var target = 3;               /* first to 3 = best of 5 */
    var you = 0, cpu = 0, draws = 0, round = 0, streak = 0, bestStreak = 0;
    var matchesWon = 0, matchesLost = 0;
    var state = "idle";           /* idle | counting | reveal | matchover */
    var countEndsAt = 0, lastCountShown = 0;
    var lockedMove = null;        /* mouse/keyboard choice for this round */
    var gestureSamples = [];      /* {move, at} during countdown */
    var liveGesture = null, liveLandmarks = null, handSeenAt = 0;
    var reveal = null;            /* {player, cpu, outcome} */
    var revealUntil = 0;
    var particles = [];
    var cameraOn = false;

    function scoreText() {
      var match = target ? " · first to " + target : " · endless";
      return "You " + you + " — " + cpu + " Computer · draws " + draws + match +
        (streak > 1 ? " · 🔥 streak " + streak : "");
    }
    function refreshScore() { scoreboard.textContent = scoreText(); }

    function startRound(move) {
      if (state === "counting") {
        if (move) { lockedMove = move; status.textContent =
          "Locked in: " + RPS_EMOJI[move] + " " + RPS_LABEL[move] +
          " — you can still change it until Shoot!"; }
        return;
      }
      if (state === "matchover") resetMatch();
      lockedMove = move || null;
      gestureSamples = [];
      reveal = null;
      state = "counting";
      countEndsAt = performance.now() + 2400; /* 3 · 2 · 1 · Shoot */
      lastCountShown = 4;
      result.hidden = true;
      status.textContent = lockedMove
        ? "Locked in: " + RPS_EMOJI[lockedMove] + " " + RPS_LABEL[lockedMove] +
          " — change it any time before Shoot!"
        : (cameraOn
          ? "Get ready… show your move on Shoot! ✊ ✋ ✌️"
          : "Get ready… tap Rock, Paper or Scissors before Shoot!");
      playBtn.disabled = true;
    }
    function shoot(now) {
      var player = lockedMove ||
        pickStableGesture(gestureSamples, now, 800) || liveGesture;
      if (!player) {
        state = "idle";
        playBtn.disabled = false;
        status.textContent = "🤷 No move spotted — hold ✊, ✋ or ✌️ steady in " +
          "view of the camera, or tap a move button. That round doesn't count.";
        kit.tone(0.25, "sine", 220, 160, 0.2);
        return;
      }
      var cpuMove = rpsCpuPick(Math.random());
      var outcome = rpsWinner(player, cpuMove);
      round++;
      if (outcome === "win") {
        you++; streak++; bestStreak = Math.max(bestStreak, streak);
        kit.jingle([523, 659, 784]);
        spawnParticles(particles, stage.canvas.width * 0.28,
          stage.canvas.height * 0.45, "#4ade80", 34, 340);
      } else if (outcome === "lose") {
        cpu++; streak = 0;
        kit.jingle([392, 330, 262]);
      } else {
        draws++;
        kit.tone(0.2, "triangle", 440, 440, 0.2);
      }
      reveal = { player: player, cpu: cpuMove, outcome: outcome };
      state = "reveal";
      revealUntil = now + 2200;
      playBtn.disabled = false;
      refreshScore();
      var winner = rpsMatchWinner(you, cpu, target);
      if (winner) {
        state = "matchover";
        if (winner === "you") { matchesWon++; kit.jingle([523, 659, 784, 1047]); }
        else matchesLost++;
        status.textContent = winner === "you"
          ? "🏆 You win the match " + you + "–" + cpu + "! Press Play again for a rematch."
          : "🤖 Computer wins the match " + cpu + "–" + you +
            ". Press Play again — revenge awaits.";
        playBtn.textContent = "🔁 Play again";
        h.show(result, h.statsRow([
          ["Final score", you + " – " + cpu],
          ["Rounds", String(round)],
          ["Draws", String(draws)],
          ["Best streak", String(bestStreak)],
          ["Matches won", matchesWon + " / " + (matchesWon + matchesLost)]
        ]));
      } else {
        status.textContent = outcome === "win"
          ? "🎉 " + RPS_LABEL[player] + " beats " + RPS_LABEL[cpuMove] + " — you win the round!"
          : outcome === "lose"
            ? "😅 " + RPS_LABEL[cpuMove] + " beats " + RPS_LABEL[player] + " — computer takes it."
            : "🤝 Both threw " + RPS_LABEL[player] + " — draw! Go again.";
      }
    }
    function resetMatch() {
      you = 0; cpu = 0; draws = 0; round = 0; streak = 0; bestStreak = 0;
      reveal = null; lockedMove = null; gestureSamples = [];
      state = "idle";
      playBtn.textContent = "▶️ Play round";
      playBtn.disabled = false;
      result.hidden = true;
      refreshScore();
    }

    var session = cameraSession(stage, "hand", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        cameraOn = false; liveGesture = null; liveLandmarks = null;
        status.textContent = t + " You can still play fully with the move buttons below.";
        if (buttons) buttons.sync();
      },
      onRunning: function () {
        cameraOn = true;
        status.textContent = "📷 Camera on. Press Play round, then show ✊ rock, " +
          "✋ paper or ✌️ scissors on Shoot!";
        if (buttons) buttons.sync();
      },
      onStop: function () {
        cameraOn = false; liveGesture = null; liveLandmarks = null;
        status.textContent = "Camera stopped. Nothing was recorded or uploaded — " +
          "the move buttons below still play the full game.";
        if (buttons) buttons.sync();
      },
      onGone: function () { cameraOn = false; },
      onFrame: function (lm) {
        liveLandmarks = lm;
        if (lm) {
          handSeenAt = performance.now();
          var c = classifyRPS(lm);
          liveGesture = c.move;
          if (state === "counting" && c.move) {
            gestureSamples.push({ move: c.move, at: performance.now() });
            if (gestureSamples.length > 120) gestureSamples.shift();
          }
        } else {
          liveGesture = null;
        }
      }
    });
    buttons = sessionButtons(h, stage, session);

    var playBtn = bigBtn(h, "▶️ Play round", function () {
      kit.ensure();
      startRound(null);
    });
    var moveBtns = RPS_MOVES.map(function (move) {
      return bigBtn(h, RPS_EMOJI[move] + " " + RPS_LABEL[move], function () {
        kit.ensure();
        startRound(move);
      }, "ghost");
    });
    var resetBtn = bigBtn(h, "↺ Reset match", function () {
      resetMatch();
      status.textContent = "Match reset. Press Play round or tap a move to start.";
    }, "ghost");
    var matchChips = chipRow(h, [
      [2, "Best of 3"], [3, "Best of 5"], [4, "Best of 7"], [0, "Endless"]
    ], target, function (v) {
      target = +v;
      resetMatch();
      status.textContent = target
        ? "New match: first to " + target + " round wins. Press Play round!"
        : "Endless mode — play as many rounds as you like.";
    }, "Match length");

    function onKey(e) {
      if (!stage.wrap.isConnected) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      var k = (e.key || "").toLowerCase();
      var move = k === "r" || k === "1" ? "rock"
        : k === "p" || k === "2" ? "paper"
        : k === "s" || k === "3" ? "scissors" : null;
      if (move) { kit.ensure(); startRound(move); }
      else if (k === " " && state !== "counting") {
        e.preventDefault();
        kit.ensure();
        startRound(null);
      }
    }
    document.addEventListener("keydown", onKey);

    function drawMoveCard(W, H, cx, emoji, label, colour, bounce) {
      var cw = Math.min(W * 0.34, 300), ch = cw * 1.08;
      var x = cx - cw / 2, y = H * 0.52 - ch / 2 + bounce;
      ctx.save();
      var grad = ctx.createLinearGradient(x, y, x, y + ch);
      grad.addColorStop(0, "rgba(56,72,140,0.92)");
      grad.addColorStop(1, "rgba(20,26,56,0.92)");
      roundRect(ctx, x, y, cw, ch, 24);
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = colour; ctx.lineWidth = 3; ctx.stroke();
      ctx.textAlign = "center";
      ctx.font = Math.round(cw * 0.52) + "px system-ui, sans-serif";
      ctx.fillText(emoji, cx, y + ch * 0.62);
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 " + Math.round(clamp(W * 0.03, 20, 30)) + "px system-ui, sans-serif";
      ctx.fillText(label, cx, y + ch * 0.88);
      ctx.restore();
    }
    function frame(dt, now) {
      var W = stage.canvas.width, H = stage.canvas.height;
      drawBackdrop(ctx, W, H, cameraOn, "#312e81", "#0b1020");
      if (cameraOn && liveLandmarks) drawHandSkeleton(ctx, liveLandmarks, W, H);
      hudPill(ctx, 16, 14, "🫵 You " + you, "left");
      hudPill(ctx, W - 16, 14, "🤖 " + cpu + " CPU", "right");
      if (target) hudPill(ctx, W / 2, 14, "First to " + target, "center");

      if (state === "counting") {
        var left = countEndsAt - now;
        var shown = left > 1600 ? 3 : left > 800 ? 2 : left > 0 ? 1 : 0;
        if (shown !== lastCountShown && shown > 0) {
          lastCountShown = shown;
          kit.tone(0.12, "triangle", 520 + (3 - shown) * 90, 520 + (3 - shown) * 90, 0.2);
        }
        if (left <= 0) { shoot(now); }
        else {
          var bounce = reducedMotion() ? 0 : Math.abs(Math.sin(now / 160)) * -26;
          var preview = lockedMove || liveGesture || "rock";
          drawMoveCard(W, H, W * 0.28, RPS_EMOJI[preview],
            lockedMove ? "You: " + RPS_LABEL[lockedMove]
              : liveGesture ? "You: " + RPS_LABEL[liveGesture]
              : cameraOn ? "Show your move…" : "Tap a move…",
            "#22d3ee", bounce);
          drawMoveCard(W, H, W * 0.72, "✊", "Computer…", "#f472b6", bounce);
          ctx.save();
          ctx.textAlign = "center";
          ctx.fillStyle = "#ffffff";
          ctx.font = "900 " + Math.round(clamp(W * 0.16, 70, 150)) + "px system-ui, sans-serif";
          ctx.shadowColor = "rgba(0,0,0,.65)"; ctx.shadowBlur = 24;
          ctx.fillText(String(shown), W / 2, H * 0.30);
          ctx.restore();
        }
      } else if (reveal && (state === "reveal" || state === "matchover")) {
        var winCol = reveal.outcome === "win" ? "#4ade80"
          : reveal.outcome === "lose" ? "#f87171" : "#facc15";
        drawMoveCard(W, H, W * 0.28, RPS_EMOJI[reveal.player],
          "You: " + RPS_LABEL[reveal.player], winCol, 0);
        drawMoveCard(W, H, W * 0.72, RPS_EMOJI[reveal.cpu],
          "CPU: " + RPS_LABEL[reveal.cpu],
          reveal.outcome === "lose" ? "#f87171" : "#f472b6", 0);
        ctx.save();
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffffff";
        ctx.font = "900 " + Math.round(clamp(W * 0.07, 38, 68)) + "px system-ui, sans-serif";
        ctx.shadowColor = "rgba(0,0,0,.65)"; ctx.shadowBlur = 20;
        ctx.fillText(reveal.outcome === "win" ? "🎉 You win!"
          : reveal.outcome === "lose" ? "🤖 CPU wins" : "🤝 Draw!", W / 2, H * 0.20);
        ctx.restore();
        if (state === "reveal" && now > revealUntil) {
          state = "idle";
          status.textContent = "Press Play round for the next throw — or tap a move.";
        }
      } else {
        drawPanel(ctx, W, H, "✊ ✋ ✌️ Rock Paper Scissors", [
          cameraOn
            ? (liveGesture
              ? "I see " + RPS_EMOJI[liveGesture] + " " + RPS_LABEL[liveGesture] +
                " — press Play round!"
              : "Show a hand: fist, open palm, or two fingers.")
            : "Play with your hand on camera,",
          cameraOn ? "Your move locks in on Shoot!" : "or tap Rock / Paper / Scissors below.",
          target ? "First to " + target + " round wins takes the match." : "Endless rounds — chase a streak!"
        ]);
      }
      if (cameraOn && state !== "counting" && now - handSeenAt > 1500 &&
          state === "idle") {
        hudPill(ctx, W / 2, H - 60, "👀 No hand found — hold it up in good light", "center");
      }
      stepParticles(ctx, particles, dt);
    }
    var loop = startLoop(stage, frame, function () {
      session.stop();
      kit.close();
      document.removeEventListener("keydown", onKey);
    });
    void loop;
    refreshScore();
    buttons.sync();

    root.append(
      privacyNote(h, "hand-tracking"),
      legendList(h, [
        "✊ Fist = Rock · ✋ Open hand = Paper · ✌️ Index + middle fingers = Scissors",
        "Press Play round: 3… 2… 1… Shoot! Your gesture at Shoot is your move.",
        "No camera? Tap a move button (or press R / P / S) — same countdown, same game.",
        "Rock crushes scissors, scissors cut paper, paper covers rock. Draws replay."
      ]),
      sectionLabel(h, "🏆 Match length"),
      matchChips.wrap,
      stage.wrap,
      scoreboard,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn, playBtn),
      actionsWrap(h, moveBtns[0], moveBtns[1], moveBtns[2], resetBtn),
      soundToggle(h, kit),
      status,
      result,
      h.note("How hand detection works: the game counts which fingers are extended " +
        "from hand landmarks tracked on this device — no finger up is a fist (rock), " +
        "three or four up is an open hand (paper), and index + middle only is " +
        "scissors. Hold the shape steady through Shoot; the most frequent gesture " +
        "in the last moment counts, so a small wobble won't ruin your throw. The " +
        "computer picks uniformly at random — no mind-reading, promise.")
    );
  });

  /* ================= 2. Don't Smile Challenge ================= */
  var FUNNY_PROMPTS = [
    { emoji: "🤡", text: "A clown just slipped on a banana peel. Not funny. NOT funny." },
    { emoji: "🦄", text: "Imagine a unicorn trying to use a revolving door." },
    { emoji: "🍌", text: "Someone just said “banana” in a very serious meeting." },
    { emoji: "🐸", text: "A frog in a tiny suit is late for its job interview." },
    { emoji: "🧦", text: "Your socks are mismatched. On purpose. Forever." },
    { emoji: "🦆", text: "A duck walked into a library and asked for bread. Again." },
    { emoji: "🎈", text: "That balloon animal is judging you. Silently." },
    { emoji: "🥒", text: "A cucumber just got promoted over you at work." },
    { emoji: "🐙", text: "An octopus is trying to put on eight socks at once." },
    { emoji: "🍕", text: "The last pizza slice just slid cheese-first onto the floor." },
    { emoji: "🦖", text: "A T-rex is trying to do push-ups. Think about it." },
    { emoji: "🪿", text: "A goose has your house keys and it knows it." },
    { emoji: "🧀", text: "Someone microwaved fish in the office. Again." },
    { emoji: "🐌", text: "A snail just overtook you. It waved." },
    { emoji: "🎤", text: "Your shower singing was just broadcast to the whole street." },
    { emoji: "🦩", text: "A flamingo is standing on one leg at a job interview." }
  ];
  R("dont-smile-challenge", function (root, h) {
    var stage = makeStage(h, "Don't Smile Challenge. Keep a straight face while " +
      "funny prompts appear. The camera measures your smile on this device; " +
      "smile too much and the game ends. Or play the labelled no-camera hold mode.");
    var ctx = stage.ctx;
    var kit = audioKit();
    var status = h.note("Press Start camera, then Start challenge: keep a straight " +
      "face while the silly prompts roll in. Smile past the line and it's game over. " +
      "No camera? Use the clearly labelled hold-button practice mode below.");
    var scoreboard = makeScoreboard(h, "⏱️ 0.0s · best 0.0s");
    var meter = makeMeter(h, "😶 Smile meter — start the camera");
    var result = h.resultBox();
    var buttons = null;

    var state = "idle"; /* idle | ready | playing | over */
    var mode = "camera"; /* camera | hold */
    var cameraOn = false;
    var liveFeatures = null, faceSeenAt = 0;
    var smoothedSmile = null;
    var readyEndsAt = 0, baselineSamples = [], baseline = null;
    var effectiveThreshold = 50;
    var startedAt = 0, elapsed = 0, best = 0, bestMode = "";
    var prompt = FUNNY_PROMPTS[0], promptChangesAt = 0, promptIndex = 0;
    var detector = createBreachDetector(effectiveThreshold, 350);
    var particles = [];
    var holding = false, holdStarted = false;

    var thresholdSlider = sliderField(h, "Smile line (game over above this)",
      35, 80, 50, "%", function () {
        if (state !== "playing") {
          effectiveThreshold = calibratedThreshold(+thresholdSlider.input.value, baseline);
        }
      });

    function refreshScore() {
      scoreboard.textContent = "⏱️ " + formatTime(elapsed, true) +
        " · best " + formatTime(best, true) +
        (bestMode ? " (" + bestMode + ")" : "") +
        (state === "playing" ? " · smile line " + effectiveThreshold + "%" : "");
    }
    function nextPrompt(now) {
      promptIndex = (promptIndex + 1 + Math.floor(Math.random() * 3)) % FUNNY_PROMPTS.length;
      prompt = FUNNY_PROMPTS[promptIndex];
      /* Prompts speed up the longer you survive: 4.5s -> 2.2s. */
      var interval = clamp(4500 - elapsed * 45, 2200, 4500);
      promptChangesAt = now + interval;
      kit.tone(0.09, "triangle", 660 + Math.random() * 220, 880, 0.08);
    }
    function beginPlaying(now) {
      state = "playing";
      startedAt = now;
      elapsed = 0;
      detector = createBreachDetector(effectiveThreshold, 350);
      promptIndex = Math.floor(Math.random() * FUNNY_PROMPTS.length);
      prompt = FUNNY_PROMPTS[promptIndex];
      promptChangesAt = now + 4500;
      startBtn.disabled = true;
      holdBtn.disabled = mode !== "hold";
      result.hidden = true;
      status.textContent = mode === "camera"
        ? "😐 Straight face… smile line is " + effectiveThreshold +
          "%. Don't. Smile."
        : "🖐️ Hold mode: keep holding the button and don't laugh. " +
          "Letting go = you smiled!";
      refreshScore();
    }
    function gameOver(now, reason) {
      state = "over";
      elapsed = Math.max(0, (now - startedAt) / 1000);
      var isBest = elapsed > best;
      if (isBest) { best = elapsed; bestMode = mode === "camera" ? "camera" : "hold mode"; }
      startBtn.disabled = false;
      holdBtn.disabled = false;
      holding = false;
      holdBtn.textContent = "🖐️ Hold here — don't let go! (no-camera mode)";
      kit.jingle([784, 659, 523, 392]);
      spawnParticles(particles, stage.canvas.width / 2,
        stage.canvas.height * 0.4, "#facc15", 36, 360);
      status.textContent = reason + " You lasted " + formatTime(elapsed, true) +
        (isBest ? " — new best! 🎉" : ". Best: " + formatTime(best, true) + ".");
      h.show(result, h.statsRow([
        ["You lasted", formatTime(elapsed, true)],
        ["Best", formatTime(best, true) + (bestMode ? " (" + bestMode + ")" : "")],
        ["Mode", mode === "camera" ? "📷 Camera smile detection" : "🖐️ Hold-button practice"],
        ["Verdict", dontSmileRank(elapsed)]
      ]));
      refreshScore();
    }
    function startChallenge() {
      kit.ensure();
      if (!cameraOn) {
        status.textContent = "⚠️ Start the camera first (button above), let it see " +
          "your face, then press Start challenge. Or play the hold-button mode below.";
        kit.tone(0.2, "sine", 220, 180, 0.18);
        return;
      }
      mode = "camera";
      state = "ready";
      baselineSamples = [];
      baseline = null;
      smoothedSmile = null;
      readyEndsAt = performance.now() + 3000;
      startBtn.disabled = true;
      result.hidden = true;
      status.textContent = "😶 Get ready — relax your face so the game can learn " +
        "your resting expression (3 seconds)…";
    }

    var session = cameraSession(stage, "face", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        cameraOn = false; liveFeatures = null;
        if (state === "playing" && mode === "camera") {
          gameOver(performance.now(), "📷 Camera stopped mid-game.");
        }
        if (state === "ready") { state = "idle"; startBtn.disabled = false; }
        status.textContent = t + " The hold-button practice mode below still works.";
        meter.set(0, "😶 Smile meter — camera off");
        if (buttons) buttons.sync();
      },
      onRunning: function () {
        cameraOn = true;
        status.textContent = "📷 Camera on. Face the camera, then press " +
          "Start challenge and keep that face straight!";
        if (buttons) buttons.sync();
      },
      onStop: function () {
        cameraOn = false; liveFeatures = null;
        if (state === "playing" && mode === "camera") {
          gameOver(performance.now(), "📷 Camera stopped mid-game.");
        }
        if (state === "ready") { state = "idle"; startBtn.disabled = false; }
        status.textContent = "Camera stopped. Nothing was recorded or uploaded. " +
          "The hold-button practice mode below still works.";
        meter.set(0, "😶 Smile meter — camera off");
        if (buttons) buttons.sync();
      },
      onGone: function () { cameraOn = false; },
      onFrame: function (lm) {
        liveFeatures = lm ? faceFeatures(lm) : null;
        if (liveFeatures) faceSeenAt = performance.now();
        stage._lm = lm;
      }
    });
    buttons = sessionButtons(h, stage, session);

    var startBtn = bigBtn(h, "😐 Start challenge (camera)", startChallenge);
    var holdBtn = bigBtn(h, "🖐️ Hold here — don't let go! (no-camera mode)",
      function () { /* press-and-hold handled below; click alone does nothing */ },
      "ghost");
    holdBtn.style.cssText += ";width:100%;font-size:18px;touch-action:none;" +
      "user-select:none;-webkit-user-select:none";
    function holdStart(e) {
      if (e && e.preventDefault) e.preventDefault();
      kit.ensure();
      if (state === "playing" && mode === "hold") { holding = true; return; }
      if (state === "playing" || state === "ready") return;
      mode = "hold";
      holding = true;
      holdStarted = true;
      effectiveThreshold = +thresholdSlider.input.value;
      holdBtn.textContent = "😬 Holding… don't laugh, don't let go!";
      beginPlaying(performance.now());
    }
    function holdEnd() {
      if (state === "playing" && mode === "hold" && holding) {
        holding = false;
        gameOver(performance.now(), "😂 You let go — that counts as a smile!");
      }
      holding = false;
    }
    holdBtn.addEventListener("pointerdown", holdStart);
    holdBtn.addEventListener("pointerup", holdEnd);
    holdBtn.addEventListener("pointerleave", holdEnd);
    holdBtn.addEventListener("pointercancel", holdEnd);
    holdBtn.addEventListener("keydown", function (e) {
      if ((e.key === " " || e.key === "Enter") && !e.repeat) holdStart(e);
    });
    holdBtn.addEventListener("keyup", function (e) {
      if (e.key === " " || e.key === "Enter") holdEnd();
    });
    holdBtn.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    function frame(dt, now) {
      var W = stage.canvas.width, H = stage.canvas.height;
      drawBackdrop(ctx, W, H, cameraOn, "#4a044e", "#0b1020");
      if (cameraOn && stage._lm) {
        var danger = state === "playing" && mode === "camera" &&
          smoothedSmile !== null && detector.danger(smoothedSmile);
        drawFaceGuide(ctx, stage._lm, W, H,
          danger ? "rgba(248,113,113,0.95)" : "rgba(167,139,250,0.8)");
      }

      /* Smile smoothing + meter (camera mode). */
      if (cameraOn) {
        if (liveFeatures) {
          smoothedSmile = ema(smoothedSmile, liveFeatures.smile, 0.35);
          var pct = Math.round(smoothedSmile);
          meter.set(pct, (pct >= effectiveThreshold ? "😁" :
            pct >= effectiveThreshold - 15 ? "😬" : pct >= 25 ? "🙂" : "😶") +
            " Smile: " + pct + "% · line at " + effectiveThreshold + "%" +
            (state === "playing" && mode === "camera" && pct >= effectiveThreshold
              ? " — TOO MUCH!" : ""));
        } else if (now - faceSeenAt > 600) {
          meter.set(0, "👀 No face found — face the camera in good light");
          smoothedSmile = null;
        }
      }

      if (state === "ready") {
        if (liveFeatures) baselineSamples.push(liveFeatures.smile);
        var leftMs = readyEndsAt - now;
        if (leftMs <= 0) {
          baseline = median(baselineSamples);
          effectiveThreshold = calibratedThreshold(
            +thresholdSlider.input.value, baseline);
          beginPlaying(now);
        } else {
          drawPanel(ctx, W, H, "😶 Relax your face…", [
            "Learning your resting expression",
            "Starting in " + Math.ceil(leftMs / 1000) + "…",
            baselineSamples.length
              ? "Resting smile so far: " + Math.round(median(baselineSamples) || 0) + "%"
              : "Face the camera in good light"
          ]);
        }
      } else if (state === "playing") {
        elapsed = (now - startedAt) / 1000;
        if (now >= promptChangesAt) nextPrompt(now);
        if (mode === "camera") {
          if (smoothedSmile !== null &&
              detector.update(smoothedSmile, now)) {
            gameOver(now, "😂 You smiled (" + Math.round(smoothedSmile) +
              "% — over the " + effectiveThreshold + "% line)!");
          }
        }
        /* Prompt card. */
        var wobble = reducedMotion() ? 0 : Math.sin(now / 280) * 6;
        ctx.save();
        ctx.textAlign = "center";
        ctx.font = Math.round(clamp(W * 0.17, 80, 160)) + "px system-ui, sans-serif";
        ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 22;
        ctx.fillText(prompt.emoji, W / 2, H * 0.42 + wobble);
        ctx.shadowBlur = 0;
        var pw = Math.min(W * 0.88, 760);
        roundRect(ctx, (W - pw) / 2, H * 0.52, pw, 92, 18);
        ctx.fillStyle = "rgba(8,12,28,0.78)"; ctx.fill();
        ctx.strokeStyle = "rgba(250,204,21,0.6)"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 " + Math.round(clamp(W * 0.028, 18, 27)) + "px system-ui, sans-serif";
        wrapText(ctx, prompt.text, W / 2, H * 0.52 + 38, pw - 48, 32);
        ctx.restore();
        hudPill(ctx, W / 2, 14, "⏱️ " + formatTime(elapsed, true), "center");
        if (mode === "hold") {
          hudPill(ctx, W / 2, H - 60, "🖐️ Hold mode — letting go = smiling", "center");
        } else if (!liveFeatures && now - faceSeenAt > 1200) {
          hudPill(ctx, W / 2, H - 60, "👀 Face lost — come back into frame!", "center");
        }
        refreshScore();
      } else if (state === "over") {
        drawPanel(ctx, W, H, "😂 Game over!", [
          "You lasted " + formatTime(elapsed, true),
          dontSmileRank(elapsed),
          mode === "camera"
            ? "Press Start challenge to try again."
            : "Hold the button again to retry."
        ]);
      } else {
        drawPanel(ctx, W, H, "😐 Don't Smile!", [
          "Funny prompts will try to crack you.",
          cameraOn ? "Press Start challenge when ready."
            : "Start the camera — or use hold mode below.",
          best ? "Best so far: " + formatTime(best, true) : "How long can you last?"
        ]);
      }
      stepParticles(ctx, particles, dt);
    }
    function wrapText(c, text, cx, y, maxWidth, lineHeight) {
      var words = text.split(" "), line = "", lines = [];
      words.forEach(function (word) {
        var test = line ? line + " " + word : word;
        if (c.measureText(test).width > maxWidth && line) {
          lines.push(line); line = word;
        } else line = test;
      });
      if (line) lines.push(line);
      lines.slice(0, 2).forEach(function (l, i) { c.fillText(l, cx, y + i * lineHeight); });
    }
    var loop = startLoop(stage, frame, function () {
      session.stop();
      kit.close();
    });
    void loop;
    void holdStarted;
    refreshScore();
    buttons.sync();

    root.append(
      privacyNote(h, "face-tracking"),
      legendList(h, [
        "📷 Camera mode: your smile is measured on-device; cross the smile line and it's over.",
        "First 3 seconds calibrate your resting face, so a naturally smiley face isn't punished.",
        "🖐️ No-camera hold mode (practice): press and hold the big button — letting go counts as smiling. It cannot detect a real smile; it just times your nerve.",
        "Prompts get faster the longer you survive. Best time is kept for this visit only."
      ]),
      stage.wrap,
      scoreboard,
      meter.wrap,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn, startBtn),
      thresholdSlider.wrap,
      sectionLabel(h, "🖐️ No-camera practice mode"),
      holdBtn,
      soundToggle(h, kit),
      status,
      result,
      h.note("How smile detection works: mouth width versus eye distance plus how " +
        "much your mouth corners lift, from face landmarks on this device. The " +
        "score is smoothed and must stay over the line for a moment, so one noisy " +
        "frame won't end your run — but a real grin will. If it feels too strict " +
        "or too easy, move the smile-line slider before starting.")
    );
  });

  /* ================= 3. Emoji Mimic Challenge ================= */
  R("emoji-mimic-challenge", function (root, h) {
    var stage = makeStage(h, "Emoji Mimic Challenge. Copy the target emoji " +
      "expression with your face; the camera scores the match on this device. " +
      "Or upload a photo and score yourself with the buttons below.");
    var ctx = stage.ctx;
    var kit = audioKit();
    var status = h.note("Press Start camera, then Start game: copy each emoji " +
      "with your face before the timer runs out. Your best match each round " +
      "counts. No camera? Upload a photo and score yourself below.");
    var scoreboard = makeScoreboard(h, "🎭 Ready when you are");
    var meter = makeMeter(h, "🎯 Match meter — start the camera");
    var result = h.resultBox();
    var buttons = null;

    var ROUND_SECONDS = 7;
    var totalRounds = 8;
    var state = "idle"; /* idle | playing | between | over */
    var cameraOn = false;
    var liveFeatures = null, faceSeenAt = 0;
    var sequence = [], roundIndex = 0, scores = [];
    var roundEndsAt = 0, betweenUntil = 0;
    var smoothedMatch = null, bestMatch = 0, holdSince = null;
    var lastRound = null; /* {expr, points, best, how} */
    var photoUrl = null;
    var particles = [];

    function currentExpr() {
      return expressionById(sequence[roundIndex]) || EXPRESSIONS[0];
    }
    function totalScore() {
      return scores.reduce(function (a, b) { return a + b; }, 0);
    }
    function refreshScore() {
      scoreboard.textContent = state === "idle"
        ? "🎭 " + totalRounds + " rounds · copy the emoji!"
        : "Round " + Math.min(roundIndex + 1, totalRounds) + " / " + totalRounds +
          " · score " + totalScore();
    }
    function startGame() {
      kit.ensure();
      sequence = mimicSequence(totalRounds, Math.random);
      roundIndex = 0;
      scores = [];
      lastRound = null;
      result.hidden = true;
      startRound(performance.now());
      status.textContent = cameraOn
        ? "🎭 Copy the emoji! Hold a great match to lock it in early."
        : "🎭 No camera scoring — make the face, then tap a self-score button " +
          "(or upload a photo first).";
    }
    function startRound(now) {
      state = "playing";
      roundEndsAt = now + ROUND_SECONDS * 1000;
      smoothedMatch = null;
      bestMatch = 0;
      holdSince = null;
      lockBtn.disabled = false;
      refreshScore();
    }
    function finishRound(now, points, how) {
      var expr = currentExpr();
      scores.push(points);
      lastRound = { expr: expr, points: points, best: bestMatch, how: how };
      if (points >= 70) {
        kit.jingle([659, 784, 988]);
        spawnParticles(particles, stage.canvas.width / 2,
          stage.canvas.height * 0.38, "#4ade80", 30, 330);
      } else if (points >= 40) {
        kit.jingle([523, 659]);
      } else {
        kit.tone(0.25, "sine", 330, 240, 0.18);
      }
      roundIndex++;
      lockBtn.disabled = true;
      refreshScore();
      if (roundIndex >= totalRounds) {
        state = "over";
        var total = totalScore();
        status.textContent = "🏁 Game over! You scored " + total + " / " +
          (totalRounds * 110) + " — " + mimicGrade(total, totalRounds) +
          " Press Start game to play again.";
        h.show(result, h.statsRow([
          ["Total score", total + " / " + (totalRounds * 110)],
          ["Grade", mimicGrade(total, totalRounds)],
          ["Best round", String(Math.max.apply(null, scores.concat([0])))],
          ["Rounds", scores.join(" · ")]
        ]));
      } else {
        state = "between";
        betweenUntil = now + 1600;
        status.textContent = expr.emoji + " " + expr.label + ": +" + points +
          " points (" + how + "). Next emoji coming up…";
      }
    }
    function lockIn(now, how) {
      if (state !== "playing") return;
      var secondsLeft = Math.max(0, (roundEndsAt - now) / 1000);
      finishRound(now, mimicRoundPoints(bestMatch, secondsLeft), how);
    }

    var session = cameraSession(stage, "face", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        cameraOn = false; liveFeatures = null;
        status.textContent = t + " You can still play with a photo + self-score below.";
        meter.set(0, "🎯 Match meter — camera off");
        if (buttons) buttons.sync();
      },
      onRunning: function () {
        cameraOn = true;
        status.textContent = "📷 Camera on. Press Start game and copy the emoji!";
        if (buttons) buttons.sync();
      },
      onStop: function () {
        cameraOn = false; liveFeatures = null;
        status.textContent = "Camera stopped. Nothing was recorded or uploaded. " +
          "Photo + self-score mode below still works.";
        meter.set(0, "🎯 Match meter — camera off");
        if (buttons) buttons.sync();
      },
      onGone: function () { cameraOn = false; },
      onFrame: function (lm) {
        liveFeatures = lm ? faceFeatures(lm) : null;
        if (liveFeatures) faceSeenAt = performance.now();
        stage._lm = lm;
      }
    });
    buttons = sessionButtons(h, stage, session);

    var startBtn = bigBtn(h, "▶️ Start game", startGame);
    var lockBtn = bigBtn(h, "🔒 Lock in my face", function () {
      kit.ensure();
      if (state !== "playing") throw new Error("Start the game first.");
      if (!cameraOn) throw new Error("No camera scoring right now — use a " +
        "self-score button below, or start the camera.");
      lockIn(performance.now(), "locked in at " + Math.round(bestMatch) + "% match");
    }, "ghost");
    lockBtn.disabled = true;
    var roundsChips = chipRow(h, [
      [5, "5 rounds"], [8, "8 rounds"], [12, "12 rounds"]
    ], totalRounds, function (v) {
      totalRounds = +v;
      if (state === "idle" || state === "over") {
        state = "idle";
        refreshScore();
      }
      status.textContent = totalRounds + " rounds per game from the next start.";
    }, "Number of rounds");

    /* Manual self-score fallback (labelled honestly). */
    var selfScoreBtns = [
      [25, "😬 Not quite · 25"], [50, "🙂 Halfway · 50"],
      [75, "😀 Nailed it · 75"], [100, "🤩 Emoji twin · 100"]
    ].map(function (pair) {
      return bigBtn(h, pair[1], function () {
        kit.ensure();
        if (state !== "playing") throw new Error("Press Start game first, " +
          "make the face, then score yourself.");
        bestMatch = pair[0];
        finishRound(performance.now(), pair[0],
          "self-scored — honour system!");
      }, "ghost");
    });
    var drop = h.fileDrop({
      label: "No camera? Drop a selfie here or click to choose",
      accept: "image/*",
      onFiles: async function (files) {
        var loaded = await h.loadImage(files[0]);
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        photoUrl = loaded.url;
        stage.photo.src = photoUrl;
        stage.photo.style.display = "block";
        status.textContent = "🖼️ Photo loaded (it stays on this device). Press " +
          "Start game, compare your photo with each emoji, and score yourself " +
          "honestly with the buttons below.";
      }
    });

    function frame(dt, now) {
      var W = stage.canvas.width, H = stage.canvas.height;
      var photoOn = stage.photo.style.display === "block";
      drawBackdrop(ctx, W, H, cameraOn || photoOn, "#134e4a", "#0b1020");
      if (cameraOn && stage._lm) {
        var good = smoothedMatch !== null && smoothedMatch >= 70;
        drawFaceGuide(ctx, stage._lm, W, H,
          good ? "rgba(74,222,128,0.95)" : "rgba(167,139,250,0.8)");
      }

      /* Live match scoring. */
      if (cameraOn) {
        if (liveFeatures && state === "playing") {
          var raw = expressionScore(liveFeatures, currentExpr().id);
          smoothedMatch = ema(smoothedMatch, raw, 0.4);
          if (smoothedMatch > bestMatch) bestMatch = smoothedMatch;
          meter.set(smoothedMatch, "🎯 Match: " + Math.round(smoothedMatch) +
            "% · best this round " + Math.round(bestMatch) + "%" +
            (smoothedMatch >= 85 ? " — hold it!" : ""));
          /* Hold a great match to lock in early with a time bonus. */
          if (smoothedMatch >= 85) {
            if (!holdSince) holdSince = now;
            else if (now - holdSince >= 600) {
              holdSince = null;
              lockIn(now, "held a " + Math.round(bestMatch) + "% match");
            }
          } else holdSince = null;
        } else if (liveFeatures) {
          var preview = expressionScore(liveFeatures,
            state === "idle" ? "smile" : currentExpr().id);
          meter.set(preview, state === "idle"
            ? "😄 Smile preview: " + preview + "% — press Start game!"
            : "🎯 Match meter ready");
        } else if (now - faceSeenAt > 600) {
          meter.set(0, "👀 No face found — face the camera in good light");
          smoothedMatch = null;
          holdSince = null;
        }
      }

      if (state === "playing") {
        var expr = currentExpr();
        var secondsLeft = Math.max(0, (roundEndsAt - now) / 1000);
        if (secondsLeft <= 0) {
          if (cameraOn) {
            finishRound(now, mimicRoundPoints(bestMatch, 0),
              "time up — best match " + Math.round(bestMatch) + "%");
          } else {
            bestMatch = 0;
            finishRound(now, 0, "time up — no self-score tapped");
          }
        } else {
          var bob = reducedMotion() ? 0 : Math.sin(now / 300) * 7;
          ctx.save();
          ctx.textAlign = "center";
          ctx.font = Math.round(clamp(W * 0.20, 90, 190)) + "px system-ui, sans-serif";
          ctx.shadowColor = "rgba(0,0,0,.6)"; ctx.shadowBlur = 24;
          ctx.fillText(expr.emoji, W / 2, H * 0.40 + bob);
          ctx.shadowBlur = 0;
          ctx.fillStyle = "#ffffff";
          ctx.font = "900 " + Math.round(clamp(W * 0.045, 28, 44)) + "px system-ui, sans-serif";
          ctx.fillText(expr.label, W / 2, H * 0.56);
          ctx.font = "600 " + Math.round(clamp(W * 0.026, 17, 25)) + "px system-ui, sans-serif";
          ctx.fillStyle = "#dbeafe";
          ctx.fillText(expr.hint, W / 2, H * 0.56 + 40);
          /* Timer bar. */
          var tw = Math.min(W * 0.8, 700);
          roundRect(ctx, (W - tw) / 2, H * 0.80, tw, 20, 10);
          ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.fill();
          roundRect(ctx, (W - tw) / 2, H * 0.80,
            tw * clamp(secondsLeft / ROUND_SECONDS, 0, 1), 20, 10);
          ctx.fillStyle = secondsLeft < 2 ? "#f87171" : "#4ade80"; ctx.fill();
          ctx.restore();
          hudPill(ctx, 16, 14,
            "Round " + (roundIndex + 1) + "/" + totalRounds, "left");
          hudPill(ctx, W - 16, 14, "⭐ " + totalScore(), "right");
          if (cameraOn && bestMatch > 0) {
            hudPill(ctx, W / 2, H - 60,
              "Best match " + Math.round(bestMatch) + "%", "center");
          }
        }
      } else if (state === "between") {
        if (now >= betweenUntil) startRound(now);
        else if (lastRound) {
          drawPanel(ctx, W, H,
            lastRound.expr.emoji + " +" + lastRound.points + " points", [
              lastRound.expr.label + " — " + lastRound.how,
              "Score so far: " + totalScore(),
              "Next emoji in a moment…"
            ]);
        }
      } else if (state === "over") {
        drawPanel(ctx, W, H, "🏁 " + totalScore() + " / " + (totalRounds * 110), [
          mimicGrade(totalScore(), totalRounds),
          "Rounds: " + scores.join(" · "),
          "Press Start game to play again."
        ]);
      } else {
        drawPanel(ctx, W, H, "🎭 Emoji Mimic", [
          "😄 😲 😉 😮 🤨 — copy the emoji!",
          cameraOn ? "Press Start game when ready."
            : "Start the camera — or use photo + self-score.",
          totalRounds + " rounds · best match counts · lock in early for bonus"
        ]);
      }
      stepParticles(ctx, particles, dt);
    }
    var loop = startLoop(stage, frame, function () {
      session.stop();
      kit.close();
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    });
    void loop;
    refreshScore();
    buttons.sync();

    root.append(
      privacyNote(h, "face-tracking"),
      legendList(h, [
        "😄 Big smile · 😲 Surprised · 😉 Wink · 😮 Mouth wide open · 🤨 Brows up",
        "You get 7 seconds per emoji; your best match % that round is your score.",
        "Hold 85%+ for a moment (or press Lock in) to finish early and earn a time bonus.",
        "No camera? Upload a selfie and use the self-score buttons — honour system, no uploads."
      ]),
      sectionLabel(h, "🎲 Rounds"),
      roundsChips.wrap,
      stage.wrap,
      scoreboard,
      meter.wrap,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn, startBtn, lockBtn),
      drop,
      sectionLabel(h, "🙋 Self-score (no-camera mode)"),
      actionsWrap(h, selfScoreBtns[0], selfScoreBtns[1], selfScoreBtns[2], selfScoreBtns[3]),
      soundToggle(h, kit),
      status,
      result,
      h.note("How match scoring works: smile width/lift, mouth openness, eye " +
        "openness (one eye shut = wink, both wide = surprise) and brow height are " +
        "measured from face landmarks on this device and combined per emoji. It is " +
        "a playful approximation — lighting and glasses can nudge the score, so " +
        "exaggerate! Your best smoothed match counts, so one lucky frame won't " +
        "carry you, and one wobble won't sink you.")
    );
  });

  /* ================= 4. Flappy Face ================= */
  var FLAPPY_LEVELS = {
    chill: { label: "😌 Chill", speed: 210, gap: 0.36 },
    normal: { label: "🐦 Normal", speed: 265, gap: 0.31 },
    turbo: { label: "🚀 Turbo", speed: 335, gap: 0.27 }
  };
  R("flappy-face", function (root, h) {
    var stage = makeStage(h, "Flappy Face game canvas. Blink or open your mouth " +
      "to flap through the pipes, or press Space, click or tap. Use the Start " +
      "game button to play.");
    var ctx = stage.ctx;
    var kit = audioKit();
    var status = h.note("Press Start camera and flap by blinking or opening your " +
      "mouth — or just press Space / click / tap, no camera needed. Dodge the pipes!");
    var scoreboard = makeScoreboard(h, "🐦 Score 0 · best 0");
    var meter = makeMeter(h, "👁️ Face flap meter — start the camera");
    var result = h.resultBox();
    var buttons = null;

    var level = "normal";
    var flapMode = "either"; /* blink | mouth | either */
    var detector = createFlapDetector(flapMode);
    var state = "idle"; /* idle | playing | paused | over */
    var cameraOn = false;
    var liveFeatures = null, faceSeenAt = 0, lastFaceFlapAt = 0;
    var bird = { y: 360, vy: 0 };
    var pipes = [], particles = [], clouds = [];
    var score = 0, best = 0, distance = 0;
    var spawnIn = 0, shake = 0, flapFlash = 0;
    for (var ci = 0; ci < 7; ci++) {
      clouds.push({ x: Math.random() * STAGE_W, y: rand(30, 220), s: rand(0.6, 1.4) });
    }

    function birdX() { return stage.canvas.width * 0.26; }
    function birdR() { return clamp(stage.canvas.height * 0.042, 20, 36); }
    function refreshScore() {
      scoreboard.textContent = "🐦 Score " + score + " · best " + best +
        " · " + FLAPPY_LEVELS[level].label +
        (cameraOn ? " · flap: " + flapMode : " · Space/click/tap");
    }
    function resetGame() {
      var H = stage.canvas.height;
      bird = { y: H * 0.45, vy: 0 };
      pipes = [];
      score = 0;
      distance = 0;
      spawnIn = 0.9;
      shake = 0;
      detector.reset();
      refreshScore();
    }
    function startGame() {
      kit.ensure();
      resetGame();
      state = "playing";
      result.hidden = true;
      startBtn.textContent = "🔁 Restart";
      pauseBtn.disabled = false;
      pauseBtn.textContent = "⏸️ Pause";
      status.textContent = cameraOn
        ? "🐦 Flap with " + (flapMode === "blink" ? "a blink 👁️"
            : flapMode === "mouth" ? "an open mouth 😮" : "a blink 👁️ or open mouth 😮") +
          " — Space/click works too!"
        : "🐦 Space, click or tap to flap. Mind the pipes!";
      flap("start");
    }
    function gameOver() {
      state = "over";
      shake = reducedMotion() ? 0 : 12;
      pauseBtn.disabled = true;
      var isBest = score > best;
      if (isBest) best = score;
      kit.jingle([392, 330, 262, 196]);
      spawnParticles(particles, birdX(), bird.y, "#facc15", 30, 320);
      status.textContent = "💥 Bonk! Score " + score +
        (isBest && score > 0 ? " — new best! 🎉" : ". Best: " + best + ".") +
        " Press Restart (or Space) to fly again.";
      h.show(result, h.statsRow([
        ["Score", String(score)],
        ["Best", String(best)],
        ["Level", FLAPPY_LEVELS[level].label],
        ["Verdict", score >= 20 ? "🏆 Sky legend" : score >= 12 ? "🌟 Smooth flyer"
          : score >= 6 ? "🐦 Getting the hang of it" : score >= 1 ? "🙂 First flight!"
          : "🥚 Still hatching"]
      ]));
      refreshScore();
    }
    function flap(source) {
      if (state === "idle" || state === "over") {
        if (source !== "face") startGame();
        return;
      }
      if (state !== "playing") return;
      flapBird(bird, stage.canvas.height);
      flapFlash = 1;
      if (source === "face") lastFaceFlapAt = performance.now();
      kit.tone(0.09, "triangle", 520, 880, 0.14);
      spawnParticles(particles, birdX() - birdR(), bird.y + birdR() * 0.6,
        "rgba(186,230,253,0.9)", 5, 130);
    }
    function togglePause() {
      if (state === "playing") {
        state = "paused";
        pauseBtn.textContent = "▶️ Resume";
        status.textContent = "⏸️ Paused. Press Resume (or P) to keep flying.";
      } else if (state === "paused") {
        state = "playing";
        pauseBtn.textContent = "⏸️ Pause";
        status.textContent = "🐦 Flying again!";
      }
    }

    var session = cameraSession(stage, "face", {
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        cameraOn = false; liveFeatures = null;
        status.textContent = t + " Space / click / tap still flies the bird.";
        meter.set(0, "👁️ Face flap meter — camera off");
        if (buttons) buttons.sync();
        refreshScore();
      },
      onRunning: function () {
        cameraOn = true;
        detector.reset();
        status.textContent = "📷 Camera on. Blink or open your mouth to test " +
          "the flap meter, then press Start game!";
        if (buttons) buttons.sync();
        refreshScore();
      },
      onStop: function () {
        cameraOn = false; liveFeatures = null;
        status.textContent = "Camera stopped. Nothing was recorded or uploaded. " +
          "Space / click / tap still flies the bird.";
        meter.set(0, "👁️ Face flap meter — camera off");
        if (buttons) buttons.sync();
        refreshScore();
      },
      onGone: function () { cameraOn = false; },
      onResize: function (oldH, newH) {
        var ratio = newH / oldH;
        bird.y *= ratio;
        pipes.forEach(function (p) { p.gapY *= ratio; p.gapH *= ratio; });
      },
      onFrame: function (lm) {
        liveFeatures = lm ? faceFeatures(lm) : null;
        if (liveFeatures) faceSeenAt = performance.now();
        stage._lm = lm;
        if (liveFeatures && detector.update(liveFeatures, performance.now())) {
          flap("face");
        }
      }
    });
    buttons = sessionButtons(h, stage, session);

    var startBtn = bigBtn(h, "▶️ Start game", startGame);
    var pauseBtn = bigBtn(h, "⏸️ Pause", togglePause, "ghost");
    pauseBtn.disabled = true;
    var flapBtn = bigBtn(h, "🐦 Flap! (Space)", function () {
      kit.ensure();
      flap("button");
    }, "ghost");
    var levelChips = chipRow(h, [
      ["chill", FLAPPY_LEVELS.chill.label],
      ["normal", FLAPPY_LEVELS.normal.label],
      ["turbo", FLAPPY_LEVELS.turbo.label]
    ], level, function (v) {
      level = v;
      refreshScore();
      status.textContent = "Level: " + FLAPPY_LEVELS[level].label +
        " — applies from the next pipe / restart.";
    }, "Difficulty");
    var modeChips = chipRow(h, [
      ["blink", "👁️ Blink"], ["mouth", "😮 Mouth open"], ["either", "👁️😮 Either"]
    ], flapMode, function (v) {
      flapMode = v;
      detector = createFlapDetector(flapMode);
      refreshScore();
      status.textContent = "Face flap: " + flapMode +
        ". One blink / mouth-open = one flap; relax your face to re-arm.";
    }, "Face flap control");

    stage.canvas.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      kit.ensure();
      flap("tap");
    });
    function onKey(e) {
      if (!stage.wrap.isConnected) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.code === "Space" || e.key === " " || e.key === "ArrowUp") {
        e.preventDefault();
        if (!e.repeat) { kit.ensure(); flap("key"); }
      } else if ((e.key || "").toLowerCase() === "p") {
        togglePause();
      }
    }
    document.addEventListener("keydown", onKey);

    function drawBird(W, H, now) {
      var x = birdX(), r = birdR();
      var tilt = state === "playing" || state === "over"
        ? clamp(bird.vy / (H * 1.1), -0.45, 0.9)
        : (reducedMotion() ? 0 : Math.sin(now / 320) * 0.08);
      ctx.save();
      ctx.translate(x, bird.y);
      ctx.rotate(tilt);
      if (flapFlash > 0) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (1.5 + (1 - flapFlash) * 0.7), 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(125,211,252," + (flapFlash * 0.8) + ")";
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      var grad = ctx.createRadialGradient(-r * 0.3, -r * 0.4, r * 0.2, 0, 0, r * 1.15);
      grad.addColorStop(0, "#fef08a");
      grad.addColorStop(0.6, "#facc15");
      grad.addColorStop(1, "#f59e0b");
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = "rgba(146,64,14,0.7)"; ctx.lineWidth = 2; ctx.stroke();
      /* Wing. */
      var wing = reducedMotion() ? 0 : Math.sin(now / 90) * r * 0.18;
      ctx.beginPath();
      ctx.ellipse(-r * 0.25, r * 0.25 + wing * 0.4, r * 0.55, r * 0.34, -0.5, 0, Math.PI * 2);
      ctx.fillStyle = "#fb923c"; ctx.fill();
      /* Belly + eye + beak. */
      ctx.beginPath();
      ctx.ellipse(r * 0.25, r * 0.45, r * 0.5, r * 0.38, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,251,235,0.9)"; ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.38, -r * 0.28, r * 0.30, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff"; ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.46, -r * 0.28, r * 0.15, 0, Math.PI * 2);
      ctx.fillStyle = "#111827"; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(r * 0.78, -r * 0.05);
      ctx.lineTo(r * 1.35, r * 0.12);
      ctx.lineTo(r * 0.72, r * 0.38);
      ctx.closePath();
      ctx.fillStyle = "#f97316"; ctx.fill();
      ctx.restore();
    }
    function drawPipe(pipe, H) {
      var gapTop = pipe.gapY - pipe.gapH / 2;
      var gapBottom = pipe.gapY + pipe.gapH / 2;
      var lip = 30;
      function column(y, height, isTop) {
        if (height <= 0) return;
        var grad = ctx.createLinearGradient(pipe.x, 0, pipe.x + pipe.w, 0);
        grad.addColorStop(0, "#166534");
        grad.addColorStop(0.35, "#22c55e");
        grad.addColorStop(0.65, "#4ade80");
        grad.addColorStop(1, "#14532d");
        ctx.fillStyle = grad;
        ctx.fillRect(pipe.x, y, pipe.w, height);
        ctx.strokeStyle = "rgba(5,46,22,0.8)";
        ctx.lineWidth = 2;
        ctx.strokeRect(pipe.x, y, pipe.w, height);
        var lipY = isTop ? y + height - lip : y;
        ctx.fillStyle = grad;
        roundRect(ctx, pipe.x - 5, lipY, pipe.w + 10, lip, 7);
        ctx.fill(); ctx.stroke();
      }
      column(0, gapTop, true);
      column(gapBottom, H - gapBottom, false);
    }
    function frame(dt, now) {
      var W = stage.canvas.width, H = stage.canvas.height;
      var cfg = FLAPPY_LEVELS[level];
      var speed = cfg.speed * (1 + Math.min(score, 30) * 0.012);

      /* Face meter (also proves blink/mouth detection before starting). */
      if (cameraOn) {
        if (liveFeatures) {
          var eyePct = clamp(liveFeatures.earAvg / 0.35, 0, 1) * 100;
          var mouthPct = clamp(liveFeatures.mouthOpen / 0.45, 0, 1) * 100;
          var showPct = flapMode === "mouth" ? mouthPct
            : flapMode === "blink" ? 100 - eyePct : Math.max(100 - eyePct, mouthPct);
          meter.set(showPct,
            "👁️ Eyes " + (liveFeatures.earAvg < 0.155 ? "closed (blink!)" : "open") +
            " · 😮 mouth " + Math.round(liveFeatures.mouthOpenScore * 100) + "% open" +
            (now - lastFaceFlapAt < 700 ? " · 🐦 FLAP!" : ""));
        } else if (now - faceSeenAt > 600) {
          meter.set(0, "👀 No face found — face the camera in good light");
        }
      }

      if (state === "playing") {
        stepBird(bird, dt, H);
        distance += speed * dt;
        spawnIn -= dt;
        if (spawnIn <= 0) {
          var gapH = H * cfg.gap;
          var prev = pipes.length ? pipes[pipes.length - 1].gapY : null;
          pipes.push({
            x: W + 40, w: clamp(W * 0.085, 64, 92),
            gapY: nextGapY(prev, H, gapH, Math.random()),
            gapH: gapH, scored: false
          });
          spawnIn = clamp(W * 0.42, 330, 430) / speed;
        }
        for (var i = pipes.length - 1; i >= 0; i--) {
          var pipe = pipes[i];
          pipe.x -= speed * dt;
          if (pipePassed(birdX(), pipe)) {
            pipe.scored = true;
            score++;
            kit.jingle([880, 1175]);
            spawnParticles(particles, birdX(), bird.y - birdR(),
              "#4ade80", 12, 200);
            refreshScore();
          }
          if (pipe.x + pipe.w < -30) pipes.splice(i, 1);
        }
        var hit = bird.y - birdR() <= 0 || bird.y + birdR() >= H;
        if (!hit) {
          for (var j = 0; j < pipes.length; j++) {
            if (birdHitsPipe(birdX(), bird.y, birdR() * 0.88, pipes[j], H)) {
              hit = true; break;
            }
          }
        }
        if (hit) {
          bird.y = clamp(bird.y, birdR(), H - birdR());
          gameOver();
        }
      } else if (state === "idle") {
        bird.y = H * 0.45 + (reducedMotion() ? 0 : Math.sin(now / 380) * 14);
      }
      flapFlash = Math.max(0, flapFlash - dt * 3.2);
      shake = Math.max(0, shake - dt * 40);

      ctx.save();
      if (shake > 0) {
        ctx.translate(rand(-shake, shake) * 0.4, rand(-shake, shake) * 0.4);
      }
      if (cameraOn) {
        drawBackdrop(ctx, W, H, true);
      } else {
        var sky = ctx.createLinearGradient(0, 0, 0, H);
        sky.addColorStop(0, "#0ea5e9");
        sky.addColorStop(0.55, "#38bdf8");
        sky.addColorStop(1, "#bae6fd");
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.fillStyle = "rgba(254,240,138,0.95)";
        ctx.beginPath(); ctx.arc(W * 0.88, H * 0.14, 44, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        clouds.forEach(function (c) {
          if (state === "playing" && !reducedMotion()) {
            c.x -= speed * 0.16 * c.s * dt;
            if (c.x < -140) { c.x = W + 60; c.y = rand(30, H * 0.35); }
          }
          ctx.beginPath();
          ctx.ellipse(c.x, c.y, 52 * c.s, 24 * c.s, 0, 0, Math.PI * 2);
          ctx.ellipse(c.x + 38 * c.s, c.y + 6, 38 * c.s, 19 * c.s, 0, 0, Math.PI * 2);
          ctx.ellipse(c.x - 40 * c.s, c.y + 8, 34 * c.s, 17 * c.s, 0, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
      if (cameraOn && stage._lm) {
        drawFaceGuide(ctx, stage._lm, W, H, "rgba(167,139,250,0.55)");
      }
      pipes.forEach(function (pipe) { drawPipe(pipe, H); });
      /* Ground strip. */
      ctx.fillStyle = cameraOn ? "rgba(21,101,52,0.85)" : "#22c55e";
      ctx.fillRect(0, H - 14, W, 14);
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      var stripeOff = reducedMotion() ? 0 : -(distance % 48);
      for (var sx = stripeOff; sx < W; sx += 48) ctx.fillRect(sx, H - 14, 24, 5);
      drawBird(W, H, now);
      ctx.restore();

      hudPill(ctx, 16, 14, "🐦 " + score, "left");
      hudPill(ctx, W - 16, 14, "Best " + best, "right");
      if (state === "idle") {
        drawPanel(ctx, W, H, "🐦 Flappy Face", [
          cameraOn ? "Blink or open your mouth to flap!"
            : "Space, click or tap to flap.",
          "Thread the bird through the pipe gaps.",
          "Press Start game when ready."
        ]);
      } else if (state === "paused") {
        drawPanel(ctx, W, H, "⏸️ Paused", [
          "Score " + score + " — take a breath.",
          "Press Resume or P to continue."
        ]);
      } else if (state === "over") {
        drawPanel(ctx, W, H, "💥 Score " + score, [
          score >= best && score > 0 ? "New best! 🎉" : "Best: " + best,
          "Press Restart or Space to fly again."
        ]);
      } else if (cameraOn && !liveFeatures && now - faceSeenAt > 1200) {
        hudPill(ctx, W / 2, H - 60,
          "👀 Face lost — Space/click still flaps", "center");
      }
      stepParticles(ctx, particles, dt);
    }
    var loop = startLoop(stage, frame, function () {
      session.stop();
      kit.close();
      document.removeEventListener("keydown", onKey);
    });
    void loop;
    resetGame();
    buttons.sync();

    root.append(
      privacyNote(h, "face-tracking"),
      legendList(h, [
        "👁️ Blink or 😮 open your mouth to flap (choose below) — one gesture, one flap.",
        "⌨️ No camera? Space / ↑ / click / tap flies exactly the same game. P pauses.",
        "Each pipe you clear is +1; the bird speeds up a little as your score grows.",
        "Tip: small, quick blinks beat big dramatic ones. Relax your face between flaps."
      ]),
      sectionLabel(h, "🎚️ Difficulty"),
      levelChips.wrap,
      sectionLabel(h, "🎭 Face flap control"),
      modeChips.wrap,
      stage.wrap,
      scoreboard,
      meter.wrap,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn, startBtn, pauseBtn, flapBtn),
      soundToggle(h, kit),
      status,
      result,
      h.note("How face flapping works: eye openness (lid gap versus eye width) " +
        "and mouth openness are measured from face landmarks on this device. A " +
        "flap fires on the closing/opening edge only, with a short cooldown, so " +
        "holding your eyes shut won't machine-gun flaps — open them again to " +
        "re-arm. If blinking feels unreliable in your lighting, switch to mouth " +
        "mode, or just use Space; the pipes don't care how you flap.")
    );
  });
})();
