/* ToolsForAll — Batch 8 camera tools (Daily & Fun):
   Laser Eyes Camera, Eyebrow Tetris, Teach Your Own Gesture,
   Hand-Controlled 3D Lab.
   Local only: no token, no API key, no server inference, no uploads.
   The MediaPipe hand/face models are downloaded once (pinned CDN, only
   when the visitor presses Start camera on one of these pages) and run
   entirely on the visitor's device. Camera video stays on the device
   and is never uploaded, recorded or stored. Every tool also works
   fully with mouse, touch and keyboard, with no camera at all. All
   sounds are synthesised with WebAudio — there are no audio files. */
(function () {
  "use strict";

  var G = (typeof window !== "undefined") ? window
    : (typeof globalThis !== "undefined" ? globalThis : {});
  var R = (G.TFA && typeof G.TFA.register === "function")
    ? G.TFA.register : function () { /* headless test: logic still exposed */ };

  /* Pinned on-device model assets (loaded on demand, these pages only).
     Same pins as batch5-camera.js / batch6-camera1.js / batch7-camera1.js. */
  var MP_BUNDLE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
  var MP_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
  var HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
  var FACE_MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

  /* =====================================================================
     Pure logic (no DOM, no camera, no audio) — exposed as
     window.TFABatch8Camera so it can be unit-tested headlessly with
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
  function median(list) {
    if (!list || !list.length) return null;
    var s = list.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  /* Deterministic LCG so games/demo data are reproducible in tests. */
  function makeRng(seed) {
    var s = (isNum(seed) ? Math.floor(Math.abs(seed)) : 123456789) % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  /* ---------- hand landmarks: validity, pinch, normalisation ----------
     21 landmarks: 0 wrist · thumb 1-4 · index 5-8 · middle 9-12 ·
     ring 13-16 · pinky 17-20. */
  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
  ];
  function validHand(lm) {
    if (!lm || lm.length < 21) return false;
    for (var i = 0; i < 21; i++) {
      if (!lm[i] || !isNum(lm[i].x) || !isNum(lm[i].y)) return false;
    }
    return true;
  }
  /* Hand size reference: wrist -> middle-finger MCP. Scale-free ratios
     below divide by this, so camera distance does not matter. */
  function handScale(lm) {
    if (!validHand(lm)) return 0;
    return dist(lm[0], lm[9]);
  }
  /* Thumb-tip to index-tip gap in hand-scale units.
     Pinching ~0.1-0.35, open hand ~0.9+. */
  function pinchRatio(lm) {
    var s = handScale(lm);
    if (!s) return null;
    return dist(lm[4], lm[8]) / s;
  }
  function isPinching(lm, threshold) {
    var r = pinchRatio(lm);
    return r !== null && r < (isNum(threshold) ? threshold : 0.42);
  }
  function handCenter(lm) {
    if (!validHand(lm)) return null;
    var ids = [0, 5, 9, 13, 17], x = 0, y = 0;
    ids.forEach(function (i) { x += lm[i].x; y += lm[i].y; });
    return { x: x / ids.length, y: y / ids.length };
  }
  /* Normalise 21 landmarks into a flat 63-number feature vector:
     wrist becomes the origin, scale = wrist->middle-MCP distance, and
     the hand is rotated so wrist->middle-MCP points straight up.
     Translation, size and in-plane rotation therefore do not affect
     gesture matching. Returns null for invalid input. */
  function normalizeLandmarks(lm) {
    if (!validHand(lm)) return null;
    var scale = handScale(lm);
    if (scale < 1e-9) return null;
    var dx = lm[9].x - lm[0].x, dy = lm[9].y - lm[0].y;
    /* Rotation that maps (dx,dy) onto (0,-scale): angle of the axis
       relative to straight-up, then rotate every point by -angle. */
    var angle = Math.atan2(dy, dx) + Math.PI / 2;
    var cos = Math.cos(-angle), sin = Math.sin(-angle);
    var out = [];
    for (var i = 0; i < 21; i++) {
      var px = (lm[i].x - lm[0].x) / scale;
      var py = (lm[i].y - lm[0].y) / scale;
      out.push(px * cos - py * sin);
      out.push(px * sin + py * cos);
      out.push((isNum(lm[i].z) ? lm[i].z : 0) / scale);
    }
    return out;
  }
  function vectorDistance(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    var sum = 0;
    for (var i = 0; i < a.length; i++) {
      var d = a[i] - b[i];
      sum += d * d;
    }
    return Math.sqrt(sum);
  }

  /* ---------- KNN gesture classifier ----------
     samples: [{label, vector}] (vector = normalizeLandmarks output).
     Distance-weighted vote of the k nearest samples; confidence is the
     winning label's share of the total neighbour weight (0..1). */
  function knnClassify(samples, vector, k) {
    if (!samples || !samples.length || !vector || !vector.length) {
      return { label: null, confidence: 0, distance: null, neighbors: [] };
    }
    var scored = [];
    samples.forEach(function (s) {
      if (!s || !s.vector || s.vector.length !== vector.length) return;
      scored.push({ label: s.label, distance: vectorDistance(s.vector, vector) });
    });
    if (!scored.length) {
      return { label: null, confidence: 0, distance: null, neighbors: [] };
    }
    scored.sort(function (a, b) { return a.distance - b.distance; });
    var kk = clamp(Math.floor(isNum(k) ? k : 5), 1, scored.length);
    var neighbors = scored.slice(0, kk);
    var weights = {}, total = 0, best = null;
    neighbors.forEach(function (n) {
      var w = 1 / (n.distance + 0.05);
      weights[n.label] = (weights[n.label] || 0) + w;
      total += w;
      if (!best || weights[n.label] > weights[best]) best = n.label;
    });
    return {
      label: best,
      confidence: total > 0 ? weights[best] / total : 0,
      distance: neighbors[0].distance,
      neighbors: neighbors
    };
  }

  /* Synthetic hand poses (mouse/demo mode + preset training data).
     curls: [thumb,index,middle,ring,pinky], each 0 (straight) .. 1
     (fully curled). Returns 21 landmarks in normalised 0..1 space,
     fingers pointing up, wrist near the bottom. Each finger joint
     bends the segment direction toward the palm, so different curl
     patterns give clearly different landmark geometry. */
  function makeHandPose(curls) {
    var c = [0, 1, 2, 3, 4].map(function (i) {
      return clamp(isNum(curls && curls[i]) ? curls[i] : 0, 0, 1);
    });
    var lm = new Array(21);
    lm[0] = { x: 0.50, y: 0.86, z: 0 };
    /* finger: [mcpX, mcpY, startAngleDeg, segLens, firstLandmarkIndex] */
    var fingers = [
      [0.40, 0.70, -128, [0.11, 0.09, 0.08], 1],   /* thumb */
      [0.42, 0.56, -96, [0.13, 0.09, 0.07], 5],    /* index */
      [0.50, 0.53, -90, [0.14, 0.10, 0.07], 9],    /* middle */
      [0.58, 0.55, -84, [0.13, 0.09, 0.07], 13],   /* ring */
      [0.66, 0.59, -78, [0.10, 0.07, 0.06], 17]    /* pinky */
    ];
    fingers.forEach(function (f, fi) {
      var x = f[0], y = f[1];
      var angle = f[2] * Math.PI / 180;
      var bendPerJoint = (fi === 0 ? 0.55 : 0.95) * c[fi];
      lm[f[4]] = { x: x, y: y, z: 0 };
      for (var j = 0; j < 3; j++) {
        if (j > 0) angle += bendPerJoint;
        else angle += bendPerJoint * 0.35;
        x += Math.cos(angle) * f[3][j];
        y += Math.sin(angle) * f[3][j];
        lm[f[4] + 1 + j] = { x: x, y: y, z: c[fi] * 0.02 * (j + 1) };
      }
    });
    return lm;
  }
  var DEMO_POSES = [
    { name: "Open palm", emoji: "🖐️", tone: 523, curls: [0, 0, 0, 0, 0] },
    { name: "Fist", emoji: "✊", tone: 262, curls: [0.75, 1, 1, 1, 1] },
    { name: "Peace", emoji: "✌️", tone: 659, curls: [0.7, 0, 0, 1, 1] },
    { name: "Point", emoji: "☝️", tone: 784, curls: [0.7, 0, 1, 1, 1] },
    { name: "Thumbs up", emoji: "👍", tone: 880, curls: [0, 1, 1, 1, 1] },
    { name: "Rock on", emoji: "🤘", tone: 988, curls: [0.4, 0, 1, 1, 0] }
  ];
  /* Preset training set: several jittered variants of each demo pose,
     generated deterministically. Returns gesture objects in the same
     shape the Teach tool stores/exports. */
  function demoGestures(seed) {
    var rng = makeRng(isNum(seed) ? seed : 42);
    return DEMO_POSES.map(function (p) {
      var samples = [];
      for (var v = 0; v < 6; v++) {
        var curls = p.curls.map(function (curl) {
          return clamp(curl + (rng() - 0.5) * 0.16, 0, 1);
        });
        var vec = normalizeLandmarks(makeHandPose(curls));
        if (vec) samples.push(vec);
      }
      return { name: p.name, emoji: p.emoji, tone: p.tone, samples: samples };
    });
  }
  /* Flatten stored gestures into KNN samples labelled by gesture index. */
  function gesturesToSamples(gestures) {
    var out = [];
    (gestures || []).forEach(function (g, gi) {
      (g.samples || []).forEach(function (v) {
        out.push({ label: gi, vector: v });
      });
    });
    return out;
  }
  var MAX_GESTURES = 24, MAX_SAMPLES_PER_GESTURE = 240;
  function serializeGestures(gestures) {
    return JSON.stringify({
      app: "ToolsForAll Teach Your Own Gesture",
      version: 1,
      gestures: (gestures || []).map(function (g) {
        return {
          name: String(g.name || "Gesture").slice(0, 40),
          emoji: String(g.emoji || "✋").slice(0, 8),
          tone: isNum(g.tone) ? g.tone : 660,
          samples: (g.samples || []).map(function (v) {
            return v.map(function (n) { return Math.round(n * 10000) / 10000; });
          })
        };
      })
    }, null, 2);
  }
  /* Parse + validate imported training JSON. Throws Error with a clear
     message on anything malformed; never trusts counts or lengths. */
  function parseGesturesJSON(text) {
    var data;
    try { data = JSON.parse(text); }
    catch (e) { throw new Error("That file is not valid JSON."); }
    var list = Array.isArray(data) ? data : (data && data.gestures);
    if (!Array.isArray(list) || !list.length) {
      throw new Error("No gestures found in that file. Export from this tool first, then import that file.");
    }
    if (list.length > MAX_GESTURES) {
      throw new Error("Too many gestures in that file (max " + MAX_GESTURES + ").");
    }
    return list.map(function (g, gi) {
      if (!g || typeof g !== "object" || !Array.isArray(g.samples)) {
        throw new Error("Gesture " + (gi + 1) + " in that file is malformed.");
      }
      if (g.samples.length > MAX_SAMPLES_PER_GESTURE) {
        throw new Error("Gesture " + (gi + 1) + " has too many samples (max " +
          MAX_SAMPLES_PER_GESTURE + ").");
      }
      var samples = g.samples.map(function (v, vi) {
        if (!Array.isArray(v) || v.length !== 63 ||
            !v.every(function (n) { return isNum(n) && Math.abs(n) < 100; })) {
          throw new Error("Sample " + (vi + 1) + " of gesture " + (gi + 1) +
            " is not a valid 63-number hand vector.");
        }
        return v.slice();
      });
      return {
        name: String(g.name || ("Gesture " + (gi + 1))).slice(0, 40),
        emoji: String(g.emoji || "✋").slice(0, 8),
        tone: (isNum(g.tone) && g.tone >= 80 && g.tone <= 4000) ? g.tone : 660,
        samples: samples
      };
    });
  }

  /* ---------- face features for laser eyes + eyebrow control ----------
     MediaPipe face mesh indices:
       eye A corners 33/133 · eye B corners 362/263
       brows 105 / 334 · mouth corners 61/291 · inner lips 13/14
     Ratios are scale-free. tiltDeg is in mirrored (screen) space:
     positive = top of head tilted toward the viewer's right. */
  function eyeCenters(lm) {
    if (!lm || lm.length < 468) return null;
    var need = [33, 133, 362, 263];
    for (var i = 0; i < need.length; i++) {
      if (!lm[need[i]] || !isNum(lm[need[i]].x) || !isNum(lm[need[i]].y)) return null;
    }
    return [avgPt(lm[33], lm[133]), avgPt(lm[362], lm[263])];
  }
  function blendshapeScore(blendshapes, name) {
    if (!blendshapes) return null;
    /* Accept either the raw result array or a plain {name: score} map. */
    if (!Array.isArray(blendshapes)) {
      return isNum(blendshapes[name]) ? blendshapes[name] : null;
    }
    for (var i = 0; i < blendshapes.length; i++) {
      var c = blendshapes[i];
      if (c && c.categoryName === name && isNum(c.score)) return c.score;
    }
    return null;
  }
  function faceControlFeatures(lm, blendshapes) {
    var eyes = eyeCenters(lm);
    if (!eyes) return null;
    var need = [61, 291, 13, 14, 105, 334];
    for (var i = 0; i < need.length; i++) {
      if (!lm[need[i]] || !isNum(lm[need[i]].x) || !isNum(lm[need[i]].y)) return null;
    }
    var eyeD = dist(eyes[0], eyes[1]);
    var mouthW = dist(lm[61], lm[291]);
    if (eyeD < 1e-6 || mouthW < 1e-6) return null;

    /* Brow raise 0..1: blendshapes when available, else brow-to-eye
       gap in inter-eye units (neutral ~0.30, raised ~0.45+). */
    var browBlend = blendshapeScore(blendshapes, "browInnerUp");
    var browOuterL = blendshapeScore(blendshapes, "browOuterUpLeft");
    var browOuterR = blendshapeScore(blendshapes, "browOuterUpRight");
    var browRaise;
    if (browBlend !== null || browOuterL !== null || browOuterR !== null) {
      browRaise = clamp(Math.max(browBlend || 0,
        ((browOuterL || 0) + (browOuterR || 0)) / 2), 0, 1);
    } else {
      var browGap = ((eyes[0].y - lm[105].y) + (eyes[1].y - lm[334].y)) / 2 / eyeD;
      browRaise = clamp((browGap - 0.27) / 0.18, 0, 1);
    }
    /* Mouth open 0..1: jawOpen blendshape, else lip gap / mouth width
       (closed ~0, wide open ~0.45+). */
    var jaw = blendshapeScore(blendshapes, "jawOpen");
    var mouthRatio = dist(lm[13], lm[14]) / mouthW;
    var mouthOpen = jaw !== null ? clamp(jaw, 0, 1)
      : clamp(mouthRatio / 0.45, 0, 1);

    /* Head tilt in mirrored screen space: mirror x, order eyes
       left-to-right on screen, angle of the eye line. */
    var m0 = { x: 1 - eyes[0].x, y: eyes[0].y };
    var m1 = { x: 1 - eyes[1].x, y: eyes[1].y };
    var left = m0.x <= m1.x ? m0 : m1;
    var right = m0.x <= m1.x ? m1 : m0;
    var tiltDeg = Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI;

    return {
      eyes: eyes, browRaise: browRaise, mouthOpen: mouthOpen,
      mouthRatio: mouthRatio, tiltDeg: tiltDeg
    };
  }
  /* Median neutral-face calibration from collected feature samples. */
  function calibrateFace(samples) {
    var brow = [], mouth = [], tilt = [];
    (samples || []).forEach(function (s) {
      if (!s) return;
      if (isNum(s.browRaise)) brow.push(s.browRaise);
      if (isNum(s.mouthOpen)) mouth.push(s.mouthOpen);
      if (isNum(s.tiltDeg)) tilt.push(s.tiltDeg);
    });
    return {
      browBase: brow.length ? median(brow) : 0.15,
      mouthBase: mouth.length ? median(mouth) : 0.1,
      tiltBase: tilt.length ? median(tilt) : 0
    };
  }
  /* Edge-triggered face controls with hysteresis + cooldowns, so one
     long brow-raise = one rotate and one open mouth = one hard drop.
     Head tilt is level-triggered with a repeat interval (hold tilt to
     keep moving). update(features, nowMs) -> array of actions:
     "rotate" | "hardDrop" | "left" | "right" (screen directions). */
  function createFaceControlDetector(calibration) {
    var cal = calibration || calibrateFace([]);
    var browArmed = true, mouthArmed = true;
    var lastRotateAt = -1e9, lastDropAt = -1e9, lastMoveAt = -1e9, lastDir = 0;
    return {
      setCalibration: function (c) { cal = c || cal; },
      getCalibration: function () { return cal; },
      reset: function () {
        browArmed = true; mouthArmed = true;
        lastRotateAt = -1e9; lastDropAt = -1e9; lastMoveAt = -1e9; lastDir = 0;
      },
      update: function (f, nowMs) {
        var actions = [];
        if (!f) return actions;
        var browOn = Math.min(0.92, cal.browBase + 0.32);
        var browOff = Math.min(0.85, cal.browBase + 0.14);
        if (f.browRaise < browOff) browArmed = true;
        else if (browArmed && f.browRaise > browOn &&
                 nowMs - lastRotateAt >= 420) {
          actions.push("rotate");
          browArmed = false;
          lastRotateAt = nowMs;
        }
        var mouthOn = Math.min(0.92, cal.mouthBase + 0.38);
        var mouthOff = Math.min(0.85, cal.mouthBase + 0.16);
        if (f.mouthOpen < mouthOff) mouthArmed = true;
        else if (mouthArmed && f.mouthOpen > mouthOn &&
                 nowMs - lastDropAt >= 800) {
          actions.push("hardDrop");
          mouthArmed = false;
          lastDropAt = nowMs;
        }
        var tilt = f.tiltDeg - cal.tiltBase;
        var dir = tilt > 11 ? 1 : (tilt < -11 ? -1 : 0);
        if (dir !== 0) {
          var interval = dir === lastDir ? 210 : 0;
          if (nowMs - lastMoveAt >= interval) {
            actions.push(dir > 0 ? "right" : "left");
            lastMoveAt = nowMs;
            lastDir = dir;
          }
        } else {
          lastDir = 0;
        }
        return actions;
      }
    };
  }
  /* Face oval landmark loop (subset) for the X-ray skeleton overlay. */
  var FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361,
    288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172,
    58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];

  /* ---------- Tetris board logic (pure, deterministic with a seed) --- */
  var TETRIS_COLS = 10, TETRIS_ROWS = 20;
  var TETRIS_SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
    O: [[1, 1], [1, 1]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]]
  };
  var TETRIS_TYPES = ["I", "J", "L", "O", "S", "T", "Z"];
  var TETRIS_COLORS = {
    I: "#22d3ee", J: "#3b82f6", L: "#f97316", O: "#facc15",
    S: "#22c55e", T: "#a855f7", Z: "#ef4444"
  };
  function emptyBoard(cols, rows) {
    var board = [];
    for (var y = 0; y < (rows || TETRIS_ROWS); y++) {
      var row = [];
      for (var x = 0; x < (cols || TETRIS_COLS); x++) row.push(0);
      board.push(row);
    }
    return board;
  }
  function cloneMatrix(m) {
    return m.map(function (row) { return row.slice(); });
  }
  /* Clockwise rotation. */
  function rotateMatrix(m) {
    var n = m.length, out = [];
    for (var y = 0; y < n; y++) {
      var row = [];
      for (var x = 0; x < n; x++) row.push(m[n - 1 - x][y]);
      out.push(row);
    }
    return out;
  }
  function tetrisCollides(board, matrix, px, py) {
    for (var y = 0; y < matrix.length; y++) {
      for (var x = 0; x < matrix[y].length; x++) {
        if (!matrix[y][x]) continue;
        var bx = px + x, by = py + y;
        if (bx < 0 || bx >= board[0].length || by >= board.length) return true;
        if (by >= 0 && board[by][bx]) return true;
      }
    }
    return false;
  }
  /* Merge a piece into a copy of the board (input board untouched). */
  function tetrisMerge(board, piece) {
    var out = board.map(function (row) { return row.slice(); });
    piece.matrix.forEach(function (row, y) {
      row.forEach(function (cell, x) {
        if (!cell) return;
        var by = piece.y + y, bx = piece.x + x;
        if (by >= 0 && by < out.length && bx >= 0 && bx < out[0].length) {
          out[by][bx] = piece.type;
        }
      });
    });
    return out;
  }
  /* Remove full rows, pad the top. Returns {board, cleared}. */
  function tetrisClearLines(board) {
    var kept = board.filter(function (row) {
      return row.some(function (cell) { return !cell; });
    });
    var cleared = board.length - kept.length;
    while (kept.length < board.length) {
      kept.unshift(board[0].map(function () { return 0; }));
    }
    return { board: kept, cleared: cleared };
  }
  function tetrisScoreForLines(cleared, level) {
    var base = [0, 100, 300, 500, 800][clamp(cleared, 0, 4)] || 0;
    return base * Math.max(1, level || 1);
  }
  function tetrisLevelForLines(lines) {
    return Math.floor(Math.max(0, lines || 0) / 10) + 1;
  }
  /* Gravity interval (ms per row) for a level: 800ms down to 70ms. */
  function tetrisDropInterval(level) {
    return Math.max(70, Math.round(800 * Math.pow(0.82, Math.max(1, level) - 1)));
  }
  function shuffledBag(rng) {
    var bag = TETRIS_TYPES.slice();
    for (var i = bag.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = bag[i]; bag[i] = bag[j]; bag[j] = t;
    }
    return bag;
  }
  function spawnPiece(state) {
    while (state.queue.length < 7) {
      state.queue = state.queue.concat(shuffledBag(state.rng));
    }
    var type = state.queue.shift();
    var matrix = cloneMatrix(TETRIS_SHAPES[type]);
    var piece = {
      type: type, matrix: matrix,
      x: Math.floor((TETRIS_COLS - matrix.length) / 2),
      y: type === "I" ? -1 : 0
    };
    state.piece = piece;
    if (tetrisCollides(state.board, piece.matrix, piece.x, piece.y)) {
      state.gameOver = true;
    }
    return piece;
  }
  function createTetrisState(seed) {
    var state = {
      board: emptyBoard(), piece: null, queue: [],
      score: 0, lines: 0, level: 1, pieces: 0,
      gameOver: false, rng: makeRng(isNum(seed) ? seed : (Date.now() % 1000000000))
    };
    spawnPiece(state);
    return state;
  }
  function tetrisGhostY(state) {
    if (!state.piece) return 0;
    var y = state.piece.y;
    while (!tetrisCollides(state.board, state.piece.matrix, state.piece.x, y + 1)) y++;
    return y;
  }
  function lockPiece(state) {
    state.board = tetrisMerge(state.board, state.piece);
    state.pieces++;
    var res = tetrisClearLines(state.board);
    state.board = res.board;
    if (res.cleared) {
      state.score += tetrisScoreForLines(res.cleared, state.level);
      state.lines += res.cleared;
      state.level = tetrisLevelForLines(state.lines);
    }
    spawnPiece(state);
    return res.cleared;
  }
  /* Apply one action: "left" | "right" | "down" (soft drop, +1/cell) |
     "rotate" (with simple wall kicks) | "hardDrop" (+2/cell) |
     "tick" (gravity step). Returns {moved, locked, cleared}. */
  function tetrisAction(state, action) {
    var result = { moved: false, locked: false, cleared: 0 };
    if (!state || state.gameOver || !state.piece) return result;
    var p = state.piece;
    if (action === "left" || action === "right") {
      var dx = action === "left" ? -1 : 1;
      if (!tetrisCollides(state.board, p.matrix, p.x + dx, p.y)) {
        p.x += dx; result.moved = true;
      }
    } else if (action === "rotate") {
      var rotated = rotateMatrix(p.matrix);
      var kicks = [0, -1, 1, -2, 2];
      for (var i = 0; i < kicks.length; i++) {
        if (!tetrisCollides(state.board, rotated, p.x + kicks[i], p.y)) {
          p.matrix = rotated; p.x += kicks[i]; result.moved = true;
          break;
        }
      }
    } else if (action === "down" || action === "tick") {
      if (!tetrisCollides(state.board, p.matrix, p.x, p.y + 1)) {
        p.y++; result.moved = true;
        if (action === "down") state.score += 1;
      } else {
        result.cleared = lockPiece(state);
        result.locked = true;
      }
    } else if (action === "hardDrop") {
      var gy = tetrisGhostY(state);
      state.score += Math.max(0, gy - p.y) * 2;
      p.y = gy;
      result.moved = true;
      result.cleared = lockPiece(state);
      result.locked = true;
    }
    return result;
  }

  /* ---------- 3D projection + scene builders (pure) ----------
     Points are {x,y,z} in scene units (roughly -3..3). Camera:
     {rotX, rotY (radians), zoom, cx, cy, scale, fov}. Rotation is
     yaw (Y) then pitch (X); perspective divides by (fov - z). */
  function rotatePoint(p, rotX, rotY) {
    var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
    var x1 = p.x * cosY + p.z * sinY;
    var z1 = -p.x * sinY + p.z * cosY;
    var cosX = Math.cos(rotX), sinX = Math.sin(rotX);
    var y2 = p.y * cosX - z1 * sinX;
    var z2 = p.y * sinX + z1 * cosX;
    return { x: x1, y: y2, z: z2 };
  }
  function projectPoint(p, cam) {
    var r = rotatePoint(p, cam.rotX || 0, cam.rotY || 0);
    var fov = isNum(cam.fov) ? cam.fov : 7;
    var denom = Math.max(0.5, fov - r.z);
    var s = (cam.scale || 100) * (cam.zoom || 1) * fov / denom;
    return {
      x: (cam.cx || 0) + r.x * s,
      y: (cam.cy || 0) - r.y * s,
      z: r.z, scale: s, depth: r.z
    };
  }
  function circlePoints(center, radius, segments, tiltX, tiltZ) {
    var pts = [];
    var n = segments || 48;
    for (var i = 0; i <= n; i++) {
      var a = i / n * Math.PI * 2;
      var p = { x: Math.cos(a) * radius, y: 0, z: Math.sin(a) * radius };
      if (tiltZ) {
        var cz = Math.cos(tiltZ), sz = Math.sin(tiltZ);
        p = { x: p.x * cz - p.y * sz, y: p.x * sz + p.y * cz, z: p.z };
      }
      if (tiltX) {
        var cx = Math.cos(tiltX), sx = Math.sin(tiltX);
        p = { x: p.x, y: p.y * cx - p.z * sx, z: p.y * sx + p.z * cx };
      }
      pts.push({ x: p.x + center.x, y: p.y + center.y, z: p.z + center.z });
    }
    return pts;
  }
  var SCENES = [
    { id: "solar", name: "Solar System", emoji: "🪐",
      fact: "The Sun holds 99.86% of the solar system's mass. Jupiter is so big that all the other planets could fit inside it — twice over." },
    { id: "dna", name: "DNA Helix", emoji: "🧬",
      fact: "Your DNA is about 2 metres long in every cell, folded into a nucleus just 6 micrometres wide. The rungs pair A–T and G–C." },
    { id: "atom", name: "Atom", emoji: "⚛️",
      fact: "Atoms are mostly empty space. If the nucleus were a marble, the electrons would be orbiting a football stadium away." },
    { id: "solids", name: "Geometric Solids", emoji: "💎",
      fact: "There are exactly five Platonic solids — every face identical. The icosahedron (20 triangle faces) appears in virus shells and dice." }
  ];
  var PLANETS = [
    { name: "Mercury", orbit: 0.85, size: 0.07, color: "#b8a89a", speed: 1.60, fact: "A year on Mercury is 88 Earth days, but a single day-night cycle lasts 176." },
    { name: "Venus", orbit: 1.25, size: 0.11, color: "#e8c47a", speed: 1.17, fact: "Venus spins backwards, and its surface is hot enough to melt lead (465°C)." },
    { name: "Earth", orbit: 1.65, size: 0.12, color: "#4da3ff", speed: 1.00, fact: "Earth is the densest planet and the only one not named after a god." },
    { name: "Mars", orbit: 2.05, size: 0.09, color: "#ff7a4d", speed: 0.81, fact: "Mars hosts Olympus Mons, a volcano nearly three times Everest's height." },
    { name: "Jupiter", orbit: 2.55, size: 0.26, color: "#e0b48c", speed: 0.44, fact: "Jupiter's Great Red Spot is a storm wider than Earth, raging for centuries." },
    { name: "Saturn", orbit: 3.05, size: 0.22, color: "#f2d492", speed: 0.32, ring: true, fact: "Saturn's rings are 280,000 km wide yet only about 10 metres thick in places." }
  ];
  /* Build a scene as render primitives in 3D:
     {kind:"sphere", center, r, color, label?}
     {kind:"line", a, b, color, width?}
     {kind:"polyline", points, color, width?}
     {kind:"poly", points, color}  (translucent face)
     t = seconds (animation clock). Pure: same (id,t) -> same scene. */
  function buildScene(id, t) {
    var prims = [];
    var time = isNum(t) ? t : 0;
    if (id === "solar") {
      prims.push({ kind: "sphere", center: { x: 0, y: 0, z: 0 }, r: 0.42,
        color: "#ffd23f", label: "Sun", glow: true });
      PLANETS.forEach(function (p, i) {
        prims.push({ kind: "polyline",
          points: circlePoints({ x: 0, y: 0, z: 0 }, p.orbit, 64),
          color: "rgba(148,163,255,0.35)", width: 1 });
        var a = time * p.speed * 0.35 + i * 1.7;
        var c = { x: Math.cos(a) * p.orbit, y: 0, z: Math.sin(a) * p.orbit };
        prims.push({ kind: "sphere", center: c, r: p.size, color: p.color,
          label: p.name });
        if (p.ring) {
          prims.push({ kind: "polyline",
            points: circlePoints(c, p.size * 1.9, 48, 0.45, 0.25),
            color: "rgba(242,212,146,0.8)", width: 3 });
        }
      });
    } else if (id === "dna") {
      var pairs = [["#38bdf8", "#f472b6"], ["#a3e635", "#facc15"]];
      var steps = 42;
      for (var i = 0; i < steps; i++) {
        var f = i / (steps - 1);
        var y = -2.4 + f * 4.8;
        var a2 = f * Math.PI * 5 + time * 0.6;
        var pA = { x: Math.cos(a2) * 0.85, y: y, z: Math.sin(a2) * 0.85 };
        var pB = { x: Math.cos(a2 + Math.PI) * 0.85, y: y, z: Math.sin(a2 + Math.PI) * 0.85 };
        if (i % 2 === 0) {
          var cols = pairs[(i / 2) % 2];
          var mid = avgPt(pA, pB); mid.z = (pA.z + pB.z) / 2;
          prims.push({ kind: "line", a: pA, b: mid, color: cols[0], width: 4 });
          prims.push({ kind: "line", a: mid, b: pB, color: cols[1], width: 4 });
        }
        prims.push({ kind: "sphere", center: pA, r: 0.11, color: "#7dd3fc" });
        prims.push({ kind: "sphere", center: pB, r: 0.11, color: "#f9a8d4" });
        if (i === 0) {
          prims.push({ kind: "sphere", center: pA, r: 0.01, color: "#fff",
            label: "DNA double helix" });
        }
      }
    } else if (id === "atom") {
      var nucleus = [
        [0, 0, 0, "#ef4444"], [0.22, 0.12, 0.05, "#f8fafc"],
        [-0.2, 0.14, -0.04, "#ef4444"], [0.05, -0.22, 0.1, "#f8fafc"],
        [-0.12, -0.14, -0.14, "#ef4444"], [0.16, -0.05, -0.16, "#f8fafc"]
      ];
      nucleus.forEach(function (n) {
        prims.push({ kind: "sphere", center: { x: n[0], y: n[1], z: n[2] },
          r: 0.24, color: n[3] });
      });
      prims.push({ kind: "sphere", center: { x: 0, y: 0.75, z: 0 }, r: 0.01,
        color: "#fff", label: "Nucleus" });
      var orbits = [
        { r: 1.5, tiltX: 0.3, tiltZ: 0, color: "#38bdf8", speed: 1.4 },
        { r: 1.9, tiltX: 1.1, tiltZ: 0.7, color: "#a78bfa", speed: 1.0 },
        { r: 2.3, tiltX: -0.7, tiltZ: -0.9, color: "#34d399", speed: 0.75 }
      ];
      orbits.forEach(function (o, oi) {
        var pts = circlePoints({ x: 0, y: 0, z: 0 }, o.r, 72, o.tiltX, o.tiltZ);
        prims.push({ kind: "polyline", points: pts, color: o.color, width: 1.5 });
        for (var e = 0; e < 2; e++) {
          var idx = Math.floor(((time * o.speed * 0.12 + e * 0.5 + oi * 0.23) % 1) * 72);
          prims.push({ kind: "sphere", center: pts[idx], r: 0.11,
            color: o.color, glow: true, label: e === 0 && oi === 0 ? "Electron" : null });
        }
      });
    } else { /* solids */
      var solids = [
        { name: "Cube", offset: { x: -1.9, y: 0.9, z: 0 }, color: "#38bdf8",
          verts: [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
          edges: [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]],
          faces: [[0,1,2,3],[4,5,6,7],[0,1,5,4],[2,3,7,6],[1,2,6,5],[0,3,7,4]], s: 0.62 },
        { name: "Octahedron", offset: { x: 1.9, y: 0.9, z: 0 }, color: "#f472b6",
          verts: [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]],
          edges: [[0,2],[0,3],[0,4],[0,5],[1,2],[1,3],[1,4],[1,5],[2,4],[4,3],[3,5],[5,2]],
          faces: [[0,2,4],[0,4,3],[0,3,5],[0,5,2],[1,4,2],[1,3,4],[1,5,3],[1,2,5]], s: 0.85 },
        { name: "Tetrahedron", offset: { x: -1.9, y: -1.35, z: 0 }, color: "#a3e635",
          verts: [[1,1,1],[1,-1,-1],[-1,1,-1],[-1,-1,1]],
          edges: [[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]],
          faces: [[0,1,2],[0,3,1],[0,2,3],[1,3,2]], s: 0.72 },
        { name: "Pyramid", offset: { x: 1.9, y: -1.35, z: 0 }, color: "#facc15",
          verts: [[-1,-0.7,-1],[1,-0.7,-1],[1,-0.7,1],[-1,-0.7,1],[0,1,0]],
          edges: [[0,1],[1,2],[2,3],[3,0],[0,4],[1,4],[2,4],[3,4]],
          faces: [[0,1,4],[1,2,4],[2,3,4],[3,0,4],[0,3,2,1]], s: 0.78 }
      ];
      solids.forEach(function (sol) {
        var spin = time * 0.35;
        var pts = sol.verts.map(function (v) {
          var p = rotatePoint({ x: v[0] * sol.s, y: v[1] * sol.s, z: v[2] * sol.s },
            0.4, spin);
          return { x: p.x + sol.offset.x, y: p.y + sol.offset.y, z: p.z + sol.offset.z };
        });
        sol.faces.forEach(function (face) {
          prims.push({ kind: "poly",
            points: face.map(function (vi) { return pts[vi]; }),
            color: sol.color });
        });
        sol.edges.forEach(function (e) {
          prims.push({ kind: "line", a: pts[e[0]], b: pts[e[1]],
            color: sol.color, width: 2 });
        });
        prims.push({ kind: "sphere",
          center: { x: sol.offset.x, y: sol.offset.y - 1.05, z: sol.offset.z },
          r: 0.01, color: "#fff", label: sol.name });
      });
    }
    return prims;
  }
  function sceneById(id) {
    for (var i = 0; i < SCENES.length; i++) {
      if (SCENES[i].id === id) return SCENES[i];
    }
    return SCENES[0];
  }

  G.TFABatch8Camera = {
    clamp: clamp, dist: dist, median: median, makeRng: makeRng,
    HAND_CONNECTIONS: HAND_CONNECTIONS, FACE_OVAL: FACE_OVAL,
    validHand: validHand, handScale: handScale, pinchRatio: pinchRatio,
    isPinching: isPinching, handCenter: handCenter,
    normalizeLandmarks: normalizeLandmarks, vectorDistance: vectorDistance,
    knnClassify: knnClassify, makeHandPose: makeHandPose,
    DEMO_POSES: DEMO_POSES, demoGestures: demoGestures,
    gesturesToSamples: gesturesToSamples,
    serializeGestures: serializeGestures, parseGesturesJSON: parseGesturesJSON,
    eyeCenters: eyeCenters, blendshapeScore: blendshapeScore,
    faceControlFeatures: faceControlFeatures, calibrateFace: calibrateFace,
    createFaceControlDetector: createFaceControlDetector,
    TETRIS_COLS: TETRIS_COLS, TETRIS_ROWS: TETRIS_ROWS,
    TETRIS_SHAPES: TETRIS_SHAPES, TETRIS_TYPES: TETRIS_TYPES.slice(),
    TETRIS_COLORS: TETRIS_COLORS, emptyBoard: emptyBoard,
    rotateMatrix: rotateMatrix, tetrisCollides: tetrisCollides,
    tetrisMerge: tetrisMerge, tetrisClearLines: tetrisClearLines,
    tetrisScoreForLines: tetrisScoreForLines,
    tetrisLevelForLines: tetrisLevelForLines,
    tetrisDropInterval: tetrisDropInterval,
    createTetrisState: createTetrisState, tetrisGhostY: tetrisGhostY,
    tetrisAction: tetrisAction,
    rotatePoint: rotatePoint, projectPoint: projectPoint,
    circlePoints: circlePoints, SCENES: SCENES, PLANETS: PLANETS,
    buildScene: buildScene, sceneById: sceneById
  };

  /* ================= shared plumbing (batch6/7 pattern) ================= */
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

  /* Model kinds: "hand" (up to 2 hands), "face" (landmarks only),
     "faceBlend" (landmarks + blendshapes for brow/jaw control).
     One shared landmarker per kind; GPU delegate first, CPU fallback.
     Cache cleared on failure so pressing Start again retries cleanly. */
  var mpPromise = null;
  var modelCache = {};
  var modelDelegate = {};
  var forceCpu = {};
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
              baseOptions: baseOptions, runningMode: "VIDEO", numHands: 2,
              minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5,
              minTrackingConfidence: 0.5
            });
          }
          return mp.mod.FaceLandmarker.createFromOptions(mp.vision, {
            baseOptions: baseOptions, runningMode: "VIDEO", numFaces: 1,
            minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
            outputFaceBlendshapes: kind === "faceBlend",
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

  /* ---------- small UI helpers (48px+ touch targets) ---------- */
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
  function privacyNote(h, what, fallback) {
    return h.note("🔒 Private by design: the camera only starts when you press " +
      "Start camera, and video stays on this device — processed in your browser, " +
      "never uploaded, never recorded. The " + what + " model downloads once from " +
      "a pinned CDN; after that, tracking runs locally. Press Stop camera and the " +
      "camera light goes off. " + fallback);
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
  function makeStatus(h, initial) {
    var d = h.el("div", null, h.esc(initial));
    d.style.cssText = "text-align:center;font-weight:800;font-size:18px;margin:10px 0;line-height:1.5";
    d.setAttribute("aria-live", "polite");
    return d;
  }

  /* Responsive stage: mirrored video + one overlay canvas. Logical
     width fixed at 960; height follows camera aspect once it starts
     so landmark coordinates line up with the picture. */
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
    var canvas = h.canvas(STAGE_W, 720);
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "display:block;touch-action:none";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    wrap.append(video, canvas);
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
  function pointerPos(stage, e) {
    var b = stage.canvas.getBoundingClientRect();
    return {
      x: clamp((e.clientX - b.left) / b.width * stage.canvas.width, 0, stage.canvas.width),
      y: clamp((e.clientY - b.top) / b.height * stage.canvas.height, 0, stage.canvas.height)
    };
  }
  /* Mirrored landmark -> stage pixel coordinates. */
  function mx(stage, lm) { return (1 - lm.x) * stage.canvas.width; }
  function my(stage, lm) { return lm.y * stage.canvas.height; }

  /* Camera session for one or more model kinds at once (laser eyes
     needs face + hands in the same frame). hooks:
       onFrame({face, hands, blendshapes}), onStatus, onError,
       onStream, onRunning, onStop, onGone, onResize.
     start() never throws; stop() stops every track + cancels RAF.
     If the tool is navigated away from, the loop notices the stage is
     disconnected and stops the camera by itself. The camera only ever
     starts from an explicit Start camera button press. */
  function cameraSession(stage, kinds, hooks) {
    var stream = null, raf = null, running = false, starting = false;
    var token = 0, lastVideoTime = -1, detectErrors = 0, triedCpuRecovery = false;
    var what = kinds.indexOf("hand") >= 0 && kinds.length > 1
      ? "face + hand-tracking"
      : (kinds[0] === "hand" ? "hand-tracking" : "face-tracking");

    function stopTracks() {
      if (stream) stream.getTracks().forEach(function (t) {
        try { t.stop(); } catch (e) { /* ignore */ }
      });
      stream = null;
      try { stage.video.pause(); } catch (e) { /* ignore */ }
      stage.video.srcObject = null;
      stage.video.style.display = "none";
      stage.video.style.filter = "";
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
    function detect(models) {
      var out = { face: null, hands: [], blendshapes: null };
      var now = performance.now();
      kinds.forEach(function (kind) {
        var result = models[kind].detectForVideo(stage.video, now);
        if (kind === "hand") {
          out.hands = (result && result.landmarks) || [];
        } else {
          out.face = (result && result.faceLandmarks && result.faceLandmarks[0]) || null;
          if (kind === "faceBlend" && result && result.faceBlendshapes &&
              result.faceBlendshapes[0]) {
            out.blendshapes = result.faceBlendshapes[0].categories || null;
          }
        }
      });
      return out;
    }
    function loop(myToken, models) {
      if (!running || myToken !== token) return;
      if (!stage.wrap.isConnected) { stop(true); if (hooks.onGone) hooks.onGone(); return; }
      if (stage.video.readyState >= 2 && stage.video.currentTime !== lastVideoTime) {
        lastVideoTime = stage.video.currentTime;
        try {
          var frame = detect(models);
          detectErrors = 0;
          hooks.onFrame(frame);
        } catch (e) {
          detectErrors++;
          if (detectErrors > 20) {
            var anyGpu = kinds.some(function (k) { return modelDelegate[k] === "GPU"; });
            if (anyGpu && !triedCpuRecovery) {
              /* GPU delegate can fail at inference time on some devices:
                 rebuild every model on CPU once and keep going. */
              triedCpuRecovery = true;
              detectErrors = 0;
              kinds.forEach(function (k) { forceCpu[k] = true; invalidateModel(k); });
              hooks.onStatus("Graphics acceleration failed — switching the " +
                what + " model to CPU mode…");
              loadModels().then(function (cpuModels) {
                if (running && myToken === token) {
                  raf = requestAnimationFrame(function () { loop(myToken, cpuModels); });
                }
              }).catch(function (e2) {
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
      if (running && myToken === token) {
        raf = requestAnimationFrame(function () { loop(myToken, models); });
      }
    }
    function loadModels() {
      return Promise.all(kinds.map(function (kind) {
        return withTimeout(getModel(kind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG)
          .then(function (model) { return [kind, model]; });
      })).then(function (pairs) {
        var models = {};
        pairs.forEach(function (p) { models[p[0]] = p[1]; });
        return models;
      });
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
        /* play() can pend forever if the stream has not produced a
           frame yet; never let it block model loading. */
        try {
          await Promise.race([
            stage.video.play().catch(function () { /* autoplay attr covers it */ }),
            new Promise(function (resolve) { setTimeout(resolve, 2500); })
          ]);
        } catch (e) { /* autoplay attr covers it */ }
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
        var models;
        try {
          models = await loadModels();
        } catch (e) {
          if (e && e.tfaTimeout) kinds.forEach(invalidateModel);
          if (myToken === token) fail("⚠️ " + modelErrorText(e, what));
          return false;
        }
        if (myToken !== token || !stage.wrap.isConnected) { stopTracks(); return false; }
        running = true; starting = false; lastVideoTime = -1;
        if (hooks.onRunning) hooks.onRunning();
        raf = requestAnimationFrame(function () { loop(myToken, models); });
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

  /* Render loop independent of the camera. Stops itself (and calls
     onGone, e.g. to stop camera/audio/key handlers) once the stage has
     been in the page and then removed — visitor navigated away. */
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

  /* Tiny WebAudio beep kit: lazy context from a user gesture only. */
  function audioKit() {
    var kit = { ctx: null, enabled: true };
    kit.ensure = function () {
      if (!kit.enabled) return null;
      try {
        if (!kit.ctx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return null;
          kit.ctx = new AC();
        }
        if (kit.ctx.state === "suspended") kit.ctx.resume();
        return kit.ctx;
      } catch (e) { return null; }
    };
    kit.beep = function (freq, seconds, type, volume) {
      var ctx = kit.ensure();
      if (!ctx) return;
      try {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = type || "sine";
        osc.frequency.value = clamp(freq || 660, 40, 6000);
        var t0 = ctx.currentTime;
        var dur = seconds || 0.18;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(volume || 0.16, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(t0); osc.stop(t0 + dur + 0.05);
      } catch (e) { /* audio is decoration, never break the tool */ }
    };
    kit.close = function () {
      if (kit.ctx) { try { kit.ctx.close(); } catch (e) { /* ignore */ } kit.ctx = null; }
    };
    return kit;
  }

  /* Snapshot: composite (optional mirrored video + overlay canvas) or
     just the overlay over a dark backdrop, then download as PNG. The
     image is created locally from the current frame only. */
  function snapshotPNG(h, stage, filename, includeVideo, videoFilter) {
    var W = stage.canvas.width, H = stage.canvas.height;
    var out = h.canvas(W, H);
    var ctx = out.getContext("2d");
    var grad = ctx.createRadialGradient(W / 2, 0, 50, W / 2, H / 2, W);
    grad.addColorStop(0, "#1e293b");
    grad.addColorStop(1, "#0b1020");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    if (includeVideo && stage.video.videoWidth) {
      ctx.save();
      if (videoFilter) { try { ctx.filter = videoFilter; } catch (e) { /* ignore */ } }
      ctx.translate(W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(stage.video, 0, 0, W, H);
      ctx.restore();
    }
    ctx.drawImage(stage.canvas, 0, 0);
    return h.canvasBlob(out, "image/png").then(function (blob) {
      h.download(blob, filename);
      h.toast("Snapshot saved 📸");
    });
  }
  function drawHandSkeleton(ctx, stage, lm, color, dotColor) {
    if (!validHand(lm)) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    HAND_CONNECTIONS.forEach(function (pair) {
      ctx.beginPath();
      ctx.moveTo(mx(stage, lm[pair[0]]), my(stage, lm[pair[0]]));
      ctx.lineTo(mx(stage, lm[pair[1]]), my(stage, lm[pair[1]]));
      ctx.stroke();
    });
    ctx.fillStyle = dotColor || "#ffffff";
    lm.forEach(function (p) {
      ctx.beginPath();
      ctx.arc(mx(stage, p), my(stage, p), 5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }
  /* Skeleton from already-mirrored normalised points (demo hand). */
  function drawSkeletonPoints(ctx, stage, pts, color, dotColor) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    HAND_CONNECTIONS.forEach(function (pair) {
      ctx.beginPath();
      ctx.moveTo(pts[pair[0]].x * stage.canvas.width, pts[pair[0]].y * stage.canvas.height);
      ctx.lineTo(pts[pair[1]].x * stage.canvas.width, pts[pair[1]].y * stage.canvas.height);
      ctx.stroke();
    });
    ctx.fillStyle = dotColor || "#ffffff";
    pts.forEach(function (p) {
      ctx.beginPath();
      ctx.arc(p.x * stage.canvas.width, p.y * stage.canvas.height, 7, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  /* ================= 1. Laser Eyes Camera ================= */
  R("laser-eyes-camera", function (root, h) {
    var stage = makeStage(h, "Laser eyes stage. Beams shoot from the eyes to your fingertip or pointer.");
    var status = makeStatus(h, "👀 Move your mouse or finger on the stage — lasers follow. " +
      "Start the camera for real eye + fingertip tracking.");
    var face = null, hands = [];
    var pointer = { x: STAGE_W * 0.72, y: 300 };
    var pointerSeen = false;
    var color = "#ff2d2d";
    var beamWidth = 7;
    var xray = false;
    var sparks = [];
    var reduced = reducedMotion();

    var session = cameraSession(stage, ["face", "hand"], {
      onFrame: function (frame) {
        face = frame.face;
        hands = frame.hands || [];
      },
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        face = null; hands = [];
        status.textContent = t + " Mouse/touch lasers still work below.";
        buttons.sync();
      },
      onRunning: function () {
        status.textContent = "🔴 Tracking live! Point a fingertip — both eyes fire at it. " +
          "Raise a second hand for a second target.";
        buttons.sync();
      },
      onStop: function () {
        face = null; hands = [];
        status.textContent = "Camera stopped. Mouse/touch lasers still work — move on the stage.";
        buttons.sync();
      },
      onGone: function () { /* loop cleanup handles the rest */ }
    });
    var buttons = sessionButtons(h, stage, session);

    var colors = chipRow(h, [
      ["#ff2d2d", "🔴 Red"], ["#22d3ee", "🔵 Cyan"],
      ["#a855f7", "🟣 Violet"], ["#4ade80", "🟢 Green"]
    ], color, function (v) { color = v; }, "Laser colour");
    var xrayCheck = h.checkbox("🦴 X-ray mirror mode (dark invert + skeleton)", false);
    xrayCheck.wrap.style.cssText = "min-height:48px;display:flex;align-items:center;gap:8px;font-size:16px;font-weight:700";
    xrayCheck.input.addEventListener("change", function () {
      xray = xrayCheck.input.checked;
      stage.video.style.filter = xray
        ? "invert(1) hue-rotate(180deg) contrast(1.25) brightness(0.75)" : "";
      status.textContent = xray
        ? "🦴 X-ray mirror on — spooky! Lasers still track your fingertip."
        : "X-ray mirror off.";
    });
    var widthRange = h.range(3, 16, beamWidth, 1);
    widthRange.style.cssText = "flex:1 1 160px;min-height:48px";
    widthRange.setAttribute("aria-label", "Beam thickness");
    widthRange.addEventListener("input", function () { beamWidth = +widthRange.value; });

    function onPointer(e) {
      pointer = pointerPos(stage, e);
      pointerSeen = true;
    }
    stage.canvas.addEventListener("pointermove", onPointer);
    stage.canvas.addEventListener("pointerdown", onPointer);

    function drawBeam(ctx, from, to, now) {
      var flicker = reduced ? 1 : 0.82 + 0.18 * Math.sin(now / 31 + from.x);
      ctx.save();
      ctx.lineCap = "round";
      var passes = [
        { w: beamWidth * 3.2 * flicker, alpha: 0.16 },
        { w: beamWidth * 1.7 * flicker, alpha: 0.38 },
        { w: beamWidth * flicker, alpha: 0.95 },
        { w: Math.max(1.5, beamWidth * 0.38), alpha: 1, core: true }
      ];
      passes.forEach(function (pass) {
        ctx.globalAlpha = pass.alpha;
        ctx.strokeStyle = pass.core ? "#ffffff" : color;
        ctx.lineWidth = pass.w;
        ctx.shadowColor = color;
        ctx.shadowBlur = pass.core ? 0 : 22;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
      });
      ctx.restore();
    }
    function drawImpact(ctx, p, now) {
      ctx.save();
      var pulse = reduced ? 1 : 1 + 0.25 * Math.sin(now / 90);
      var grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 46 * pulse);
      grad.addColorStop(0, "rgba(255,255,255,0.95)");
      grad.addColorStop(0.35, color);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 46 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (!reduced && Math.random() < 0.7) {
        sparks.push({
          x: p.x, y: p.y,
          vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.7) * 260,
          life: 0.45
        });
        if (sparks.length > 90) sparks.splice(0, sparks.length - 90);
      }
    }
    function drawCartoonFace(ctx, W, H) {
      var cx = W * 0.38, cy = H * 0.46, r = Math.min(W, H) * 0.27;
      ctx.save();
      ctx.fillStyle = "rgba(251,191,36,0.92)";
      ctx.strokeStyle = "rgba(120,53,15,0.9)";
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(120,53,15,0.95)";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.18, r * 0.48, 0.25 * Math.PI, 0.75 * Math.PI);
      ctx.stroke();
      ctx.restore();
      return [
        { x: cx - r * 0.36, y: cy - r * 0.18 },
        { x: cx + r * 0.36, y: cy - r * 0.18 }
      ];
    }

    var loop = startLoop(stage, function (dt, now) {
      var ctx = stage.ctx, W = stage.canvas.width, H = stage.canvas.height;
      ctx.clearRect(0, 0, W, H);
      var camOn = session.hasStream();
      if (xray) {
        ctx.fillStyle = camOn ? "rgba(2,6,23,0.45)" : "rgba(2,6,23,0.88)";
        ctx.fillRect(0, 0, W, H);
      }
      var eyes = null;
      var centers = face ? eyeCenters(face) : null;
      if (centers) {
        eyes = centers.map(function (e) {
          return { x: (1 - e.x) * W, y: e.y * H };
        });
      }
      if (!eyes) eyes = drawCartoonFace(ctx, W, H);

      /* Targets: index fingertips of up to two tracked hands; the
         pointer is the fallback (and the whole game without camera). */
      var targets = [];
      hands.slice(0, 2).forEach(function (lm) {
        if (validHand(lm)) targets.push({ x: mx(stage, lm[8]), y: my(stage, lm[8]) });
      });
      if (!targets.length) targets = [pointer];

      if (xray) {
        if (face && face.length >= 468) {
          ctx.save();
          ctx.strokeStyle = "rgba(125,211,252,0.9)";
          ctx.lineWidth = 3;
          ctx.beginPath();
          FACE_OVAL.forEach(function (idx, i) {
            var p = face[idx];
            if (!p) return;
            var px = (1 - p.x) * W, py = p.y * H;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.stroke();
          ctx.fillStyle = "rgba(186,230,253,0.75)";
          for (var fi = 0; fi < face.length; fi += 6) {
            ctx.fillRect((1 - face[fi].x) * W - 1.5, face[fi].y * H - 1.5, 3, 3);
          }
          ctx.restore();
        }
        hands.forEach(function (lm) {
          drawHandSkeleton(ctx, stage, lm, "rgba(125,211,252,0.95)", "#e0f2fe");
        });
      }

      targets.forEach(function (target) {
        eyes.forEach(function (eye) { drawBeam(ctx, eye, target, now); });
        drawImpact(ctx, target, now);
      });
      /* Glowing eyes on top of the beams. */
      eyes.forEach(function (eye) {
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = 26;
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(eye.x, eye.y, 13, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(eye.x, eye.y, 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      /* Sparks. */
      sparks = sparks.filter(function (s) { return s.life > 0; });
      ctx.save();
      ctx.fillStyle = color;
      sparks.forEach(function (s) {
        s.life -= dt;
        s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 420 * dt;
        ctx.globalAlpha = clamp(s.life / 0.45, 0, 1);
        ctx.beginPath(); ctx.arc(s.x, s.y, 3, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();

      if (!camOn && !pointerSeen) {
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.font = "700 30px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("👆 Move your mouse / finger here", W / 2, H - 34);
        ctx.restore();
      }
    }, function () { session.stop(); loop.stop(); });

    root.append(
      h.note("Shoot glowing laser beams from your eyes straight to your fingertip. " +
        "Two hands = two targets. No camera? The beams follow your mouse or finger instead."),
      stage.wrap,
      status,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn,
        bigBtn(h, "📸 Snapshot PNG", function () {
          return snapshotPNG(h, stage, "laser-eyes.png", session.hasStream(),
            xray ? "invert(1) hue-rotate(180deg) contrast(1.25) brightness(0.75)" : null);
        }, "ghost")),
      sectionLabel(h, "Laser colour"),
      colors.wrap,
      h.field("Beam thickness", widthRange),
      actionsWrap(h, xrayCheck.wrap),
      sectionLabel(h, "How to play"),
      legendList(h, [
        "📷 Start camera, look at the screen, and point an index fingertip anywhere — both eyes fire at it.",
        "✌️ Raise both hands to split the beams between two fingertips.",
        "🦴 X-ray mirror mode darkens and inverts the picture with a glowing skeleton overlay.",
        "🖱️ No camera, no problem: beams follow your mouse or touch on the stage.",
        "📸 Snapshot saves the current frame as a PNG, made entirely on your device."
      ]),
      privacyNote(h, "face + hand-tracking",
        "No camera? The mouse/touch laser stage above works fully without one.")
    );
    buttons.sync();
  });

  /* ================= 2. Eyebrow Tetris ================= */
  R("eyebrow-tetris", function (root, h) {
    var CELL = 30;
    var stage = makeStage(h, "Eyebrow Tetris camera preview. Your face controls the falling blocks.");
    stage.wrap.style.maxWidth = "520px";
    var status = makeStatus(h, "🧱 Keyboard and touch always work. Start the camera to " +
      "play with your eyebrows, mouth and head tilt!");
    var boardCanvas = h.canvas(TETRIS_COLS * CELL, TETRIS_ROWS * CELL);
    boardCanvas.style.cssText = "width:min(88vw,320px);height:auto;display:block;" +
      "border-radius:12px;border:2px solid rgba(167,139,250,.6);" +
      "box-shadow:0 10px 34px rgba(124,58,237,.3);touch-action:none;background:#0b1020";
    boardCanvas.setAttribute("role", "img");
    boardCanvas.setAttribute("aria-label", "Tetris board, 10 by 20 blocks");
    var nextCanvas = h.canvas(4 * 26, 4 * 26);
    nextCanvas.style.cssText = "width:104px;height:104px;display:block;border-radius:10px;" +
      "border:1px solid rgba(148,163,255,.45);background:#0b1020";
    var scoreBox = h.resultBox();
    scoreBox.hidden = false;

    var state = createTetrisState();
    var paused = false;
    var dropAcc = 0;
    var audio = audioKit();
    var detector = createFaceControlDetector(calibrateFace([]));
    var face = null, blendshapes = null, lastFeatures = null;
    var calibrating = null; /* {samples:[], until:ms} */

    function refreshScore() {
      h.show(scoreBox, h.statsRow([
        ["Score", h.fmtNum(state.score, 0)],
        ["Lines", state.lines],
        ["Level", state.level],
        ["Pieces", state.pieces]
      ]));
      var stats = scoreBox.querySelector(".stats");
      if (stats) {
        stats.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px";
      }
    }
    function restart() {
      state = createTetrisState();
      paused = false;
      dropAcc = 0;
      detector.reset();
      refreshScore();
      status.textContent = "🧱 New game! " + (session.isRunning()
        ? "Brows up = rotate · mouth open = drop · tilt head = move."
        : "Arrows / buttons to play, or start the camera for face control.");
    }
    function doAction(action) {
      if (paused || state.gameOver) return;
      var before = state.lines;
      var res = tetrisAction(state, action);
      if (res.locked) {
        audio.beep(res.cleared ? 880 : 220, res.cleared ? 0.22 : 0.08,
          "triangle", 0.12);
        if (res.cleared === 4) status.textContent = "🎉 TETRIS! Four lines at once!";
        else if (res.cleared) {
          status.textContent = "✨ " + res.cleared + (res.cleared === 1 ? " line" : " lines") +
            " cleared! Score " + h.fmtNum(state.score, 0) + ".";
        }
      }
      if (state.lines !== before || res.locked) refreshScore();
      if (state.gameOver) {
        status.textContent = "🏁 Game over! Score " + h.fmtNum(state.score, 0) +
          " · " + state.lines + " lines · level " + state.level +
          ". Press Restart to play again.";
        audio.beep(196, 0.4, "sawtooth", 0.1);
        refreshScore();
      }
    }

    var session = cameraSession(stage, ["faceBlend"], {
      onFrame: function (frame) {
        face = frame.face;
        blendshapes = frame.blendshapes;
        lastFeatures = face ? faceControlFeatures(face, blendshapes) : null;
        if (calibrating && lastFeatures) {
          calibrating.samples.push(lastFeatures);
          if (performance.now() >= calibrating.until) {
            var cal = calibrateFace(calibrating.samples);
            detector.setCalibration(cal);
            calibrating = null;
            status.textContent = "✅ Calibrated to your neutral face. Now: raise brows " +
              "to rotate, open mouth to drop, tilt head to move!";
            audio.beep(1046, 0.15, "sine", 0.12);
          }
        } else if (lastFeatures && !paused && !state.gameOver) {
          detector.update(lastFeatures, performance.now()).forEach(doAction);
        }
      },
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        face = null; lastFeatures = null;
        status.textContent = t + " Keyboard and touch controls still work.";
        buttons.sync();
      },
      onRunning: function () {
        status.textContent = "📷 Face control live! Press 🎯 Calibrate with a relaxed " +
          "face, then raise your eyebrows to rotate.";
        buttons.sync();
      },
      onStop: function () {
        face = null; lastFeatures = null;
        status.textContent = "Camera stopped. Keyboard and touch controls still work.";
        buttons.sync();
      }
    });
    var buttons = sessionButtons(h, stage, session);

    function onKey(e) {
      if (!stage.wrap.isConnected) return;
      var tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      var map = {
        ArrowLeft: "left", ArrowRight: "right", ArrowDown: "down",
        ArrowUp: "rotate", " ": "hardDrop"
      };
      if (map[e.key]) {
        e.preventDefault();
        audio.ensure();
        doAction(map[e.key]);
      } else if (e.key === "p" || e.key === "P") {
        togglePause();
      } else if (e.key === "r" || e.key === "R") {
        restart();
      }
    }
    document.addEventListener("keydown", onKey);

    var pauseBtn = bigBtn(h, "⏸ Pause", function () { togglePause(); }, "ghost");
    function togglePause() {
      if (state.gameOver) return;
      paused = !paused;
      pauseBtn.textContent = paused ? "▶ Resume" : "⏸ Pause";
      status.textContent = paused ? "⏸ Paused. Press Resume (or P) to continue."
        : "▶ Go!";
    }
    /* Touch/keyboard control pad with hold-to-repeat. */
    function padBtn(label, action) {
      var b = bigBtn(h, label, function () { audio.ensure(); doAction(action); }, "ghost");
      b.style.minWidth = "64px";
      var timer = null, delay = null;
      function clearTimers() {
        if (timer) clearInterval(timer);
        if (delay) clearTimeout(delay);
        timer = delay = null;
      }
      b.addEventListener("pointerdown", function () {
        clearTimers();
        delay = setTimeout(function () {
          timer = setInterval(function () { doAction(action); }, 90);
        }, 320);
      });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (ev) {
        b.addEventListener(ev, clearTimers);
      });
      return b;
    }

    function drawCell(ctx, x, y, color, alpha, cell) {
      ctx.save();
      ctx.globalAlpha = alpha == null ? 1 : alpha;
      ctx.fillStyle = color;
      var px = x * cell, py = y * cell;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(px + 1.5, py + 1.5, cell - 3, cell - 3, 5);
      else ctx.rect(px + 1.5, py + 1.5, cell - 3, cell - 3);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(px + 4, py + 4, cell - 8, Math.max(3, cell * 0.22));
      ctx.restore();
    }
    function drawBoard() {
      var ctx = boardCanvas.getContext("2d");
      var W = boardCanvas.width, H = boardCanvas.height;
      ctx.fillStyle = "#0b1020";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(148,163,255,0.10)";
      ctx.lineWidth = 1;
      for (var gx = 1; gx < TETRIS_COLS; gx++) {
        ctx.beginPath(); ctx.moveTo(gx * CELL, 0); ctx.lineTo(gx * CELL, H); ctx.stroke();
      }
      for (var gy = 1; gy < TETRIS_ROWS; gy++) {
        ctx.beginPath(); ctx.moveTo(0, gy * CELL); ctx.lineTo(W, gy * CELL); ctx.stroke();
      }
      state.board.forEach(function (row, y) {
        row.forEach(function (cell, x) {
          if (cell) drawCell(ctx, x, y, TETRIS_COLORS[cell] || "#94a3b8", 1, CELL);
        });
      });
      if (state.piece && !state.gameOver) {
        var ghostY = tetrisGhostY(state);
        state.piece.matrix.forEach(function (row, y) {
          row.forEach(function (cell, x) {
            if (cell && ghostY + y >= 0) {
              drawCell(ctx, state.piece.x + x, ghostY + y,
                TETRIS_COLORS[state.piece.type], 0.22, CELL);
            }
          });
        });
        state.piece.matrix.forEach(function (row, y) {
          row.forEach(function (cell, x) {
            if (cell && state.piece.y + y >= 0) {
              drawCell(ctx, state.piece.x + x, state.piece.y + y,
                TETRIS_COLORS[state.piece.type], 1, CELL);
            }
          });
        });
      }
      if (paused || state.gameOver) {
        ctx.fillStyle = "rgba(2,6,23,0.72)";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#ffffff";
        ctx.font = "900 34px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(state.gameOver ? "🏁 GAME OVER" : "⏸ PAUSED", W / 2, H / 2 - 8);
        ctx.font = "700 20px system-ui, sans-serif";
        ctx.fillText("Score " + state.score, W / 2, H / 2 + 30);
      }
      /* Next piece. */
      var nctx = nextCanvas.getContext("2d");
      nctx.fillStyle = "#0b1020";
      nctx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
      var nextType = state.queue[0];
      if (nextType) {
        var m = TETRIS_SHAPES[nextType];
        var off = (4 - m.length) / 2;
        m.forEach(function (row, y) {
          row.forEach(function (cell, x) {
            if (cell) drawCell(nctx, x + off, y + off, TETRIS_COLORS[nextType], 1, 26);
          });
        });
      }
    }
    function drawFaceOverlay() {
      var ctx = stage.ctx, W = stage.canvas.width, H = stage.canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (!session.hasStream()) {
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.font = "700 34px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("🤨 Eyebrow control", W / 2, H / 2 - 46);
        ctx.font = "500 26px system-ui, sans-serif";
        ctx.fillText("Start the camera, or just play", W / 2, H / 2 + 2);
        ctx.fillText("with keys / touch buttons.", W / 2, H / 2 + 42);
        ctx.restore();
        return;
      }
      if (lastFeatures) {
        var cal = detector.getCalibration();
        var tilt = lastFeatures.tiltDeg - cal.tiltBase;
        var lines = [
          ["🤨 Brows", lastFeatures.browRaise, Math.min(0.92, cal.browBase + 0.32)],
          ["😮 Mouth", lastFeatures.mouthOpen, Math.min(0.92, cal.mouthBase + 0.38)]
        ];
        ctx.save();
        ctx.font = "700 25px system-ui, sans-serif";
        lines.forEach(function (line, i) {
          var y = 44 + i * 44;
          ctx.fillStyle = "rgba(2,6,23,0.62)";
          ctx.fillRect(16, y - 28, 430, 38);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "left";
          ctx.fillText(line[0], 28, y);
          ctx.fillStyle = "rgba(255,255,255,0.25)";
          ctx.fillRect(190, y - 20, 240, 16);
          ctx.fillStyle = line[1] > line[2] ? "#4ade80" : "#38bdf8";
          ctx.fillRect(190, y - 20, 240 * clamp(line[1], 0, 1), 16);
          ctx.fillStyle = "#facc15";
          ctx.fillRect(190 + 240 * clamp(line[2], 0, 1) - 2, y - 24, 4, 24);
        });
        ctx.fillStyle = "rgba(2,6,23,0.62)";
        ctx.fillRect(16, 116, 430, 38);
        ctx.fillStyle = "#ffffff";
        ctx.fillText("🧭 Tilt " + (tilt > 11 ? "▶ right" : tilt < -11 ? "◀ left" : "· centre") +
          " (" + Math.round(tilt) + "°)", 28, 144);
        ctx.restore();
      } else {
        ctx.save();
        ctx.fillStyle = "rgba(2,6,23,0.62)";
        ctx.fillRect(16, 16, 560, 44);
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 26px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("👀 Looking for your face…", 30, 46);
        ctx.restore();
      }
    }

    var loop = startLoop(stage, function (dt) {
      if (!paused && !state.gameOver) {
        dropAcc += dt * 1000;
        var interval = tetrisDropInterval(state.level);
        var guard = 0;
        while (dropAcc >= interval && guard++ < 5 && !state.gameOver) {
          dropAcc -= interval;
          doAction("tick");
        }
        if (guard >= 5) dropAcc = 0;
      }
      drawBoard();
      drawFaceOverlay();
    }, function () {
      session.stop();
      document.removeEventListener("keydown", onKey);
      audio.close();
      loop.stop();
    });

    var layout = h.el("div");
    layout.style.cssText = "display:flex;flex-wrap:wrap;gap:18px;justify-content:center;align-items:flex-start;margin:12px 0";
    var side = h.el("div");
    side.style.cssText = "display:flex;flex-direction:column;gap:10px;align-items:center;min-width:180px";
    side.append(sectionLabel(h, "Next"), nextCanvas, scoreBox);
    layout.append(boardCanvas, side);

    root.append(
      h.note("Classic falling blocks, controlled by your face: raise your eyebrows to " +
        "rotate, open your mouth to slam a piece down, tilt your head to move. " +
        "Keyboard and touch buttons always work too."),
      layout,
      actionsWrap(h,
        padBtn("◀", "left"), padBtn("⟳ Rotate", "rotate"),
        padBtn("▶", "right"), padBtn("▼", "down"),
        bigBtn(h, "⬇ Drop", function () { audio.ensure(); doAction("hardDrop"); })),
      actionsWrap(h, pauseBtn,
        bigBtn(h, "🔄 Restart", function () { audio.ensure(); restart(); }, "ghost")),
      status,
      stage.wrap,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn,
        bigBtn(h, "🎯 Calibrate neutral face", function () {
          if (!session.isRunning()) {
            throw new Error("Start the camera first, then calibrate with a relaxed face.");
          }
          calibrating = { samples: [], until: performance.now() + 1400 };
          status.textContent = "🎯 Calibrating — keep a relaxed, neutral face for a moment…";
        }, "ghost")),
      sectionLabel(h, "How to play"),
      legendList(h, [
        "🤨 Raise both eyebrows = rotate the piece.",
        "😮 Open your mouth wide = hard drop.",
        "🧭 Tilt your head left / right = move (hold the tilt to keep moving).",
        "⌨️ Keys: ← → move · ↑ rotate · ↓ soft drop · Space hard drop · P pause · R restart.",
        "🎯 Calibrate once with a relaxed face so the thresholds fit you. Clear 10 lines to level up — pieces fall faster!"
      ]),
      privacyNote(h, "face-tracking",
        "No camera? The full game works with keyboard and touch buttons.")
    );
    refreshScore();
    buttons.sync();
  });

  /* ================= 3. Teach Your Own Gesture ================= */
  R("teach-your-own-gesture", function (root, h) {
    var stage = makeStage(h, "Gesture training stage. Your hand skeleton and recognised gesture appear here.");
    var status = makeStatus(h, "✋ Load the demo gestures and try the pose buttons, " +
      "shape the slider hand, or start the camera and teach your own poses.");
    var meter = makeMeter(h, "Recognition: —");
    var bigResult = h.el("div", null, "🤔");
    bigResult.style.cssText = "text-align:center;font-size:76px;line-height:1.15;margin:4px 0";
    bigResult.setAttribute("aria-live", "polite");

    var gestures = [];
    var selected = 0;
    var hand = null;            /* latest camera hand landmarks */
    var sliderCurls = [0, 0, 0, 0, 0];
    var sliderPose = makeHandPose(sliderCurls);
    var usingSlider = true;     /* mouse fallback until camera runs */
    var audio = audioKit();
    var soundOn = true;
    var stableLabel = null, stableCount = 0, lastBeepAt = 0, lastBeepLabel = null;
    var burstLeft = 0, burstTimer = null;

    var nameInput = h.input("text", "", "Gesture name, e.g. Vulcan salute");
    nameInput.maxLength = 40;
    nameInput.style.cssText = "min-height:48px;font-size:16px";
    var emojiInput = h.input("text", "✋", "Emoji");
    emojiInput.maxLength = 8;
    emojiInput.style.cssText = "min-height:48px;font-size:20px;max-width:110px;text-align:center";
    var toneSelect = h.select([
      ["262", "🔔 Low C"], ["392", "🔔 G"], ["523", "🔔 C"],
      ["659", "🔔 E"], ["784", "🔔 High G"], ["1046", "🔔 High C"]
    ], "659");
    toneSelect.style.cssText = "min-height:48px;font-size:16px";
    var gestureList = h.el("div");
    gestureList.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;margin:12px 0";

    function currentPose() {
      return usingSlider ? sliderPose : hand;
    }
    function currentVector() {
      var pose = currentPose();
      return pose ? normalizeLandmarks(pose) : null;
    }
    function renderGestureList() {
      gestureList.innerHTML = "";
      if (!gestures.length) {
        var p = h.note("No gestures yet — add one below, or load the demo set.");
        gestureList.appendChild(p);
        return;
      }
      gestures.forEach(function (g, i) {
        var b = bigBtn(h, g.emoji + " " + g.name + " (" + g.samples.length + ")",
          function () { selected = i; renderGestureList(); },
          i === selected ? "primary" : "ghost");
        b.setAttribute("aria-pressed", i === selected ? "true" : "false");
        gestureList.appendChild(b);
      });
    }
    function addGesture(name, emoji, tone) {
      if (gestures.length >= MAX_GESTURES) {
        throw new Error("You can teach up to " + MAX_GESTURES + " gestures. Delete one first.");
      }
      gestures.push({
        name: (name || "").trim().slice(0, 40) || ("Gesture " + (gestures.length + 1)),
        emoji: (emoji || "✋").trim().slice(0, 8) || "✋",
        tone: isNum(tone) ? tone : 659,
        samples: []
      });
      selected = gestures.length - 1;
      renderGestureList();
      return gestures[selected];
    }
    function recordSample(silent) {
      if (!gestures.length) throw new Error("Add a gesture first, then record samples of your pose.");
      var g = gestures[selected];
      if (g.samples.length >= MAX_SAMPLES_PER_GESTURE) {
        throw new Error("“" + g.name + "” already has the maximum " +
          MAX_SAMPLES_PER_GESTURE + " samples.");
      }
      var vec = currentVector();
      if (!vec) {
        throw new Error(usingSlider
          ? "The slider hand is not ready — move a finger slider and retry."
          : "No hand detected. Hold your pose in view of the camera and retry.");
      }
      g.samples.push(vec);
      renderGestureList();
      if (!silent) {
        status.textContent = "✅ Sample " + g.samples.length + " saved for " +
          g.emoji + " " + g.name + ". Vary the pose slightly and record 5–10 samples " +
          "for reliable recognition.";
        audio.beep(880, 0.1, "sine", 0.1);
      }
      return g.samples.length;
    }
    function stopBurst() {
      burstLeft = 0;
      if (burstTimer) { clearInterval(burstTimer); burstTimer = null; }
    }

    var session = cameraSession(stage, ["hand"], {
      onFrame: function (frame) {
        hand = (frame.hands && frame.hands[0]) || null;
      },
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        hand = null; usingSlider = true; stopBurst();
        status.textContent = t + " The slider hand and demo poses still work below.";
        buttons.sync();
      },
      onRunning: function () {
        usingSlider = false;
        status.textContent = "📷 Camera live! Hold a pose and press Record sample. " +
          "Record several slightly different samples per gesture.";
        buttons.sync();
      },
      onStop: function () {
        hand = null; usingSlider = true; stopBurst();
        status.textContent = "Camera stopped — back to the slider hand. Your gestures are kept.";
        buttons.sync();
      }
    });
    var buttons = sessionButtons(h, stage, session);

    /* Finger-curl sliders: the full mouse fallback. Shaping this hand
       and recording samples teaches gestures with no camera at all. */
    var fingerNames = ["Thumb", "Index", "Middle", "Ring", "Pinky"];
    var sliderWrap = h.el("div");
    var sliderInputs = fingerNames.map(function (name, i) {
      var r = h.range(0, 100, 0, 1);
      r.style.cssText = "flex:1 1 160px;min-height:48px";
      r.setAttribute("aria-label", name + " curl");
      r.addEventListener("input", function () {
        sliderCurls[i] = +r.value / 100;
        sliderPose = makeHandPose(sliderCurls);
        if (!session.isRunning()) usingSlider = true;
      });
      sliderWrap.appendChild(h.field(name + " curl", r));
      return r;
    });
    function setSliderPose(curls) {
      sliderCurls = curls.slice();
      sliderPose = makeHandPose(sliderCurls);
      sliderInputs.forEach(function (r, i) { r.value = Math.round(sliderCurls[i] * 100); });
      if (!session.isRunning()) usingSlider = true;
    }
    var demoPoseBtns = DEMO_POSES.map(function (p) {
      return bigBtn(h, p.emoji + " " + p.name, function () {
        setSliderPose(p.curls);
        status.textContent = p.emoji + " Showing the “" + p.name + "” pose on the " +
          "slider hand. Watch the recognition result above the stage.";
      }, "ghost");
    });

    var soundCheck = h.checkbox("🔊 Play the gesture's tone when recognised", true);
    soundCheck.wrap.style.cssText = "min-height:48px;display:flex;align-items:center;gap:8px;font-size:16px;font-weight:700";
    soundCheck.input.addEventListener("change", function () {
      soundOn = soundCheck.input.checked;
      audio.enabled = soundOn;
      if (soundOn) audio.ensure();
    });

    var importDrop = h.fileDrop({
      label: "Import training JSON (exported from this tool)",
      accept: ".json,application/json",
      onFiles: async function (files) {
        var text = await h.readText(files[0]);
        gestures = parseGesturesJSON(text);
        selected = 0;
        renderGestureList();
        status.textContent = "📥 Imported " + gestures.length + " gesture(s) with " +
          gestures.reduce(function (n, g) { return n + g.samples.length; }, 0) +
          " samples. Show a pose to test recognition!";
        h.toast("Gestures imported 📥");
      }
    });

    var loop = startLoop(stage, function () {
      var ctx = stage.ctx, W = stage.canvas.width, H = stage.canvas.height;
      ctx.clearRect(0, 0, W, H);
      if (usingSlider) {
        ctx.save();
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.font = "700 26px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("🖱️ Slider hand (mouse mode) — shape it with the sliders below", W / 2, 42);
        ctx.restore();
        drawSkeletonPoints(ctx, stage, sliderPose, "rgba(56,189,248,0.95)", "#ffffff");
      } else if (hand) {
        drawHandSkeleton(ctx, stage, hand, "rgba(74,222,128,0.95)", "#ffffff");
        if (isPinching(hand)) {
          ctx.save();
          ctx.fillStyle = "rgba(255,255,255,0.9)";
          ctx.font = "700 26px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("🤏 Pinch detected", W / 2, 42);
          ctx.restore();
        }
      } else if (session.hasStream()) {
        ctx.save();
        ctx.fillStyle = "rgba(2,6,23,0.62)";
        ctx.fillRect(W / 2 - 300, 16, 600, 46);
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 26px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("✋ Show one hand to the camera…", W / 2, 48);
        ctx.restore();
      }

      /* Live KNN recognition (same path for camera + slider hand). */
      var samples = gesturesToSamples(gestures);
      var vec = currentVector();
      if (!samples.length) {
        meter.set(0, "Recognition: teach or load gestures first");
        bigResult.textContent = "🤔";
        return;
      }
      if (!vec) {
        meter.set(0, "Recognition: waiting for a hand…");
        return;
      }
      var res = knnClassify(samples, vec, 5);
      var g = res.label !== null ? gestures[res.label] : null;
      if (!g) {
        meter.set(0, "Recognition: no match yet");
        return;
      }
      var pct = Math.round(res.confidence * 100);
      meter.set(pct, "Recognition: " + g.emoji + " " + g.name + " — " + pct +
        "% confidence (distance " + res.distance.toFixed(2) + ")");
      bigResult.textContent = pct >= 45 ? g.emoji : "🤔";
      /* Beep once when a gesture becomes stable, not every frame. */
      if (res.label === stableLabel) stableCount++;
      else { stableLabel = res.label; stableCount = 1; }
      var now = performance.now();
      if (soundOn && pct >= 55 && stableCount >= 4 &&
          (lastBeepLabel !== res.label || now - lastBeepAt > 2500)) {
        audio.beep(g.tone, 0.22, "sine", 0.15);
        lastBeepAt = now;
        lastBeepLabel = res.label;
      }
    }, function () {
      session.stop();
      stopBurst();
      audio.close();
      loop.stop();
    });

    root.append(
      h.note("Invent your own hand gestures and teach the computer to recognise them — " +
        "a tiny K-nearest-neighbours classifier trains in your browser from the samples " +
        "you record. Map each gesture to an emoji and a musical tone."),
      bigResult,
      meter.wrap,
      stage.wrap,
      status,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn,
        bigBtn(h, "🎓 Load demo gestures", function () {
          gestures = demoGestures();
          selected = 0;
          renderGestureList();
          status.textContent = "🎓 Demo set loaded: 6 gestures with training samples. " +
            "Tap a pose button below (or show the pose on camera) and watch it recognise!";
          audio.ensure();
        }, "ghost")),
      sectionLabel(h, "Your gestures (tap to select)"),
      gestureList,
      h.row(
        h.field("New gesture name", nameInput),
        h.field("Emoji", emojiInput),
        h.field("Tone", toneSelect)
      ),
      actionsWrap(h,
        bigBtn(h, "➕ Add gesture", function () {
          var g = addGesture(nameInput.value, emojiInput.value, +toneSelect.value);
          nameInput.value = "";
          status.textContent = "➕ Added " + g.emoji + " " + g.name +
            ". Hold the pose and record samples of it.";
          audio.ensure();
        }),
        bigBtn(h, "🗑 Delete selected", function () {
          if (!gestures.length) throw new Error("No gesture to delete.");
          var removed = gestures.splice(selected, 1)[0];
          selected = Math.max(0, Math.min(selected, gestures.length - 1));
          renderGestureList();
          status.textContent = "🗑 Deleted " + removed.emoji + " " + removed.name + ".";
        }, "ghost")),
      actionsWrap(h,
        bigBtn(h, "⏺ Record sample", function () { audio.ensure(); recordSample(false); }),
        bigBtn(h, "⏺⏺ Record 10 (burst)", function () {
          if (!gestures.length) throw new Error("Add a gesture first, then record samples.");
          audio.ensure();
          stopBurst();
          burstLeft = 10;
          status.textContent = "⏺ Recording burst — slowly vary the pose a little…";
          burstTimer = setInterval(function () {
            if (!stage.wrap.isConnected || burstLeft <= 0) { stopBurst(); return; }
            try {
              recordSample(true);
              burstLeft--;
              if (burstLeft <= 0) {
                stopBurst();
                var g = gestures[selected];
                status.textContent = "✅ Burst done — " + g.emoji + " " + g.name +
                  " now has " + g.samples.length + " samples.";
                audio.beep(1046, 0.15, "sine", 0.12);
              }
            } catch (e) {
              stopBurst();
              status.textContent = "⚠️ " + e.message;
            }
          }, 160);
        }, "ghost"),
        bigBtn(h, "🧹 Clear samples", function () {
          if (!gestures.length) throw new Error("No gesture selected.");
          gestures[selected].samples = [];
          renderGestureList();
          status.textContent = "🧹 Samples cleared for " + gestures[selected].emoji +
            " " + gestures[selected].name + ".";
        }, "ghost")),
      actionsWrap(h, soundCheck.wrap),
      sectionLabel(h, "🖱️ No camera? Shape the slider hand"),
      h.note("These sliders curl each finger of the demo hand on the stage. You can " +
        "record samples from it and teach gestures entirely with the mouse."),
      sliderWrap,
      actionsWrap.apply(null, [h].concat(demoPoseBtns)),
      sectionLabel(h, "Save / share your training set"),
      actionsWrap(h,
        bigBtn(h, "⬇ Export training JSON", function () {
          if (!gestures.length) throw new Error("Teach at least one gesture before exporting.");
          h.downloadText(serializeGestures(gestures), "my-gestures.json", "application/json");
          h.toast("Training JSON saved ⬇");
        }, "ghost")),
      importDrop,
      sectionLabel(h, "How it works"),
      legendList(h, [
        "1️⃣ Add a gesture with a name, emoji and tone.",
        "2️⃣ Hold the pose (camera or slider hand) and record 5–15 samples, varying it slightly.",
        "3️⃣ Repeat for more gestures — distinct poses (fist vs peace vs point) work best.",
        "🎯 Recognition compares your hand's normalised landmarks against every sample (KNN, k=5) and shows its confidence.",
        "💾 Export the JSON to keep your gestures, import it on any device to restore them."
      ]),
      privacyNote(h, "hand-tracking",
        "No camera? The slider hand + demo poses above teach and test gestures with the mouse alone. " +
        "Training data only leaves this page if you export it yourself.")
    );
    renderGestureList();
    buttons.sync();
  });

  /* ================= 4. Hand-Controlled 3D Lab ================= */
  R("hand-controlled-3d-lab", function (root, h) {
    var stage = makeStage(h, "3D lab stage. Drag to rotate, scroll or pinch to zoom, or control it with your hand on camera.");
    var status = makeStatus(h, "🖱️ Drag to rotate · scroll / pinch to zoom. " +
      "Start the camera to grab and turn the scene with a pinch!");
    var factBox = h.resultBox();
    factBox.hidden = false;

    var sceneId = "solar";
    var rotX = 0.42, rotY = 0.6, zoom = 1;
    var autoRotate = !reducedMotion();
    var showLabels = true;
    var animT = 0;
    var hands = [];
    var pinchState = null;   /* {x,y} last mirrored pinch centre (1 hand) */
    var twoHandDist = null;  /* last inter-hand distance (2 hands) */
    var pointers = {};       /* pointerId -> {x,y} for drag/pinch */
    var lastPinchPx = null;

    function showFact() {
      var s = sceneById(sceneId);
      var extra = "";
      if (sceneId === "solar") {
        extra = "<br>" + PLANETS.map(function (p) {
          return "<strong>" + h.esc(p.name) + ":</strong> " + h.esc(p.fact);
        }).join("<br>");
      }
      h.show(factBox, "<strong>" + h.esc(s.emoji + " " + s.name) + "</strong> — " +
        h.esc(s.fact) + extra);
    }

    var session = cameraSession(stage, ["hand"], {
      onFrame: function (frame) { hands = frame.hands || []; },
      onStatus: function (t) { status.textContent = t; },
      onError: function (t) {
        hands = []; pinchState = null; twoHandDist = null;
        status.textContent = t + " Drag / scroll / pinch controls still work.";
        buttons.sync();
      },
      onRunning: function () {
        status.textContent = "📷 Hand control live! 🤏 Pinch and move to rotate. " +
          "Two hands: spread them apart to zoom in, together to zoom out.";
        buttons.sync();
      },
      onStop: function () {
        hands = []; pinchState = null; twoHandDist = null;
        status.textContent = "Camera stopped. Drag / scroll / pinch controls still work.";
        buttons.sync();
      }
    });
    var buttons = sessionButtons(h, stage, session);

    var scenes = chipRow(h, SCENES.map(function (s) {
      return [s.id, s.emoji + " " + s.name];
    }), sceneId, function (v) {
      sceneId = v;
      showFact();
      status.textContent = sceneById(v).emoji + " " + sceneById(v).name +
        " — drag to rotate, pinch or scroll to zoom.";
    }, "3D scene");
    var autoCheck = h.checkbox("🔄 Auto-rotate", autoRotate);
    autoCheck.wrap.style.cssText = "min-height:48px;display:flex;align-items:center;gap:8px;font-size:16px;font-weight:700";
    autoCheck.input.addEventListener("change", function () {
      autoRotate = autoCheck.input.checked;
    });
    var labelCheck = h.checkbox("🏷️ Labels", true);
    labelCheck.wrap.style.cssText = autoCheck.wrap.style.cssText;
    labelCheck.input.addEventListener("change", function () {
      showLabels = labelCheck.input.checked;
    });

    /* Pointer drag rotate + two-pointer pinch zoom (mouse/touch). */
    stage.canvas.addEventListener("pointerdown", function (e) {
      pointers[e.pointerId] = pointerPos(stage, e);
      try { stage.canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    stage.canvas.addEventListener("pointermove", function (e) {
      if (!pointers[e.pointerId]) return;
      var prev = pointers[e.pointerId];
      var pos = pointerPos(stage, e);
      pointers[e.pointerId] = pos;
      var ids = Object.keys(pointers);
      if (ids.length === 1) {
        rotY += (pos.x - prev.x) * 0.008;
        rotX = clamp(rotX + (pos.y - prev.y) * 0.008, -1.45, 1.45);
      } else if (ids.length === 2) {
        var a = pointers[ids[0]], b = pointers[ids[1]];
        var d = Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
        if (lastPinchPx && d > 0) {
          zoom = clamp(zoom * d / lastPinchPx, 0.35, 3.2);
        }
        lastPinchPx = d;
      }
    });
    function endPointer(e) {
      delete pointers[e.pointerId];
      if (Object.keys(pointers).length < 2) lastPinchPx = null;
    }
    stage.canvas.addEventListener("pointerup", endPointer);
    stage.canvas.addEventListener("pointercancel", endPointer);
    stage.canvas.addEventListener("wheel", function (e) {
      e.preventDefault();
      zoom = clamp(zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.35, 3.2);
    }, { passive: false });

    function applyHandControl() {
      var valid = hands.filter(validHand);
      if (valid.length >= 2) {
        /* Two hands: inter-hand distance drives zoom, midpoint drag
           rotates. Centres are mirrored to match the preview. */
        var c0 = handCenter(valid[0]), c1 = handCenter(valid[1]);
        var m0 = { x: 1 - c0.x, y: c0.y }, m1 = { x: 1 - c1.x, y: c1.y };
        var d = dist(m0, m1);
        if (twoHandDist && d > 0.02) {
          zoom = clamp(zoom * d / twoHandDist, 0.35, 3.2);
        }
        twoHandDist = d;
        var mid = avgPt(m0, m1);
        if (pinchState) {
          rotY += (mid.x - pinchState.x) * 3.2;
          rotX = clamp(rotX + (mid.y - pinchState.y) * 3.2, -1.45, 1.45);
        }
        pinchState = mid;
      } else if (valid.length === 1 && isPinching(valid[0])) {
        /* One pinching hand: pinch-drag rotates. */
        twoHandDist = null;
        var c = handCenter(valid[0]);
        var m = { x: 1 - c.x, y: c.y };
        if (pinchState) {
          rotY += (m.x - pinchState.x) * 4.2;
          rotX = clamp(rotX + (m.y - pinchState.y) * 4.2, -1.45, 1.45);
        }
        pinchState = m;
      } else {
        pinchState = null;
        twoHandDist = null;
      }
    }

    function drawScene() {
      var ctx = stage.ctx, W = stage.canvas.width, H = stage.canvas.height;
      ctx.clearRect(0, 0, W, H);
      var camOn = session.hasStream();
      /* Space backdrop; translucent while the camera is on so you can
         see your hand behind the scene. */
      ctx.save();
      ctx.globalAlpha = camOn ? 0.78 : 1;
      var grad = ctx.createRadialGradient(W / 2, H * 0.35, 60, W / 2, H / 2, W * 0.75);
      grad.addColorStop(0, "#172554");
      grad.addColorStop(0.55, "#0b1020");
      grad.addColorStop(1, "#020617");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      /* Deterministic starfield. */
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      var rng = makeRng(7);
      for (var i = 0; i < 130; i++) {
        var sx = rng() * W, sy = rng() * H, sr = rng() * 1.7 + 0.4;
        ctx.globalAlpha = 0.25 + rng() * 0.6;
        ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      var cam = {
        rotX: rotX, rotY: rotY, zoom: zoom,
        cx: W / 2, cy: H / 2, scale: Math.min(W, H) * 0.155, fov: 7.5
      };
      var prims = buildScene(sceneId, animT);
      /* Depth-sort: farthest first (smallest rotated z). */
      var decorated = prims.map(function (p) {
        var anchor = p.center || p.a || (p.points && p.points[0]) || { x: 0, y: 0, z: 0 };
        if (p.kind === "poly" || p.kind === "polyline") {
          var sum = 0;
          p.points.forEach(function (pt) { sum += rotatePoint(pt, rotX, rotY).z; });
          return { p: p, depth: sum / p.points.length };
        }
        return { p: p, depth: rotatePoint(anchor, rotX, rotY).z };
      });
      decorated.sort(function (a, b) { return a.depth - b.depth; });

      var labels = [];
      decorated.forEach(function (item) {
        var p = item.p;
        ctx.save();
        if (p.kind === "poly") {
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          p.points.forEach(function (pt, i) {
            var q = projectPoint(pt, cam);
            if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
          });
          ctx.closePath();
          ctx.fill();
        } else if (p.kind === "polyline") {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.width || 1.5;
          ctx.beginPath();
          p.points.forEach(function (pt, i) {
            var q = projectPoint(pt, cam);
            if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
          });
          ctx.stroke();
        } else if (p.kind === "line") {
          var qa = projectPoint(p.a, cam), qb = projectPoint(p.b, cam);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.width || 2;
          ctx.lineCap = "round";
          ctx.beginPath(); ctx.moveTo(qa.x, qa.y); ctx.lineTo(qb.x, qb.y); ctx.stroke();
        } else if (p.kind === "sphere") {
          var q = projectPoint(p.center, cam);
          var r = Math.max(0.5, p.r * q.scale);
          if (p.glow) {
            var glow = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * 3.2);
            glow.addColorStop(0, p.color);
            glow.addColorStop(1, "rgba(0,0,0,0)");
            ctx.globalAlpha = 0.55;
            ctx.fillStyle = glow;
            ctx.beginPath(); ctx.arc(q.x, q.y, r * 3.2, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 1;
          }
          if (r > 1.2) {
            var body = ctx.createRadialGradient(
              q.x - r * 0.35, q.y - r * 0.35, r * 0.1, q.x, q.y, r);
            body.addColorStop(0, "#ffffff");
            body.addColorStop(0.35, p.color);
            body.addColorStop(1, p.color);
            ctx.fillStyle = body;
            ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
          }
          if (showLabels && p.label) {
            labels.push({ text: p.label, x: q.x, y: q.y - r - 8 });
          }
        }
        ctx.restore();
      });
      if (showLabels) {
        ctx.save();
        ctx.font = "700 21px system-ui, sans-serif";
        ctx.textAlign = "center";
        labels.forEach(function (l) {
          ctx.fillStyle = "rgba(2,6,23,0.65)";
          var w = ctx.measureText(l.text).width + 16;
          ctx.fillRect(l.x - w / 2, l.y - 20, w, 28);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(l.text, l.x, l.y);
        });
        ctx.restore();
      }
      /* Hand cursors while camera control is active. */
      hands.filter(validHand).forEach(function (lm) {
        drawHandSkeleton(ctx, stage, lm,
          isPinching(lm) ? "rgba(74,222,128,0.95)" : "rgba(148,163,255,0.75)",
          "#ffffff");
        if (isPinching(lm)) {
          var tip = { x: (mx(stage, lm[4]) + mx(stage, lm[8])) / 2,
                      y: (my(stage, lm[4]) + my(stage, lm[8])) / 2 };
          ctx.save();
          ctx.strokeStyle = "#4ade80";
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(tip.x, tip.y, 26, 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        }
      });
      if (camOn && !hands.filter(validHand).length) {
        ctx.save();
        ctx.fillStyle = "rgba(2,6,23,0.65)";
        ctx.fillRect(W / 2 - 330, 16, 660, 46);
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 26px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("🤏 Show a hand and pinch to grab the scene", W / 2, 48);
        ctx.restore();
      }
    }

    var loop = startLoop(stage, function (dt) {
      if (autoRotate && !Object.keys(pointers).length && !pinchState) {
        rotY += dt * 0.25;
      }
      animT += dt;
      applyHandControl();
      drawScene();
    }, function () { session.stop(); loop.stop(); });

    root.append(
      h.note("Explore a solar system, a DNA helix, an atom and geometric solids in 3D — " +
        "rendered from scratch on canvas. Drag with mouse or finger, or start the camera " +
        "and turn the scene with a pinch of your hand."),
      scenes.wrap,
      stage.wrap,
      status,
      actionsWrap(h, buttons.startBtn, buttons.stopBtn,
        bigBtn(h, "🎯 Reset view", function () {
          rotX = 0.42; rotY = 0.6; zoom = 1;
        }, "ghost"),
        bigBtn(h, "📸 Snapshot PNG", function () {
          /* Scene only — the camera picture is never saved. */
          return snapshotPNG(h, stage, "3d-lab-" + sceneId + ".png", false, null);
        }, "ghost")),
      actionsWrap(h, autoCheck.wrap, labelCheck.wrap),
      factBox,
      sectionLabel(h, "How to control it"),
      legendList(h, [
        "🖱️ Drag on the scene to rotate · mouse wheel to zoom.",
        "📱 One finger drag rotates · two-finger pinch zooms.",
        "🤏 Camera: pinch thumb + index finger and move your hand to rotate.",
        "🙌 Camera: two hands — spread apart to zoom in, bring together to zoom out.",
        "📸 Snapshot saves the 3D scene as a PNG (never your camera picture)."
      ]),
      privacyNote(h, "hand-tracking",
        "No camera? Drag, scroll and pinch controls work fully without one.")
    );
    showFact();
    buttons.sync();
  });
})();
