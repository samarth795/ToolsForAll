/* ToolsForAll — Batch 7 camera tools (Daily & Fun):
   face-shape-finder · finger-math-kids · neon-skeleton-trails ·
   match-the-pose · study-focus-tracker.
   Local only: no token, no API key, no server inference, no uploads.
   Camera video is processed entirely on the visitor's device and is
   never uploaded. (Neon Trails can record a short clip of its own
   canvas, but only when the visitor presses Record, and the file is
   downloaded straight to their device.) The MediaPipe models below
   are downloaded once (pinned CDN, only when one of these tool pages
   is used) and then run in the browser, mirroring batch6-camera2.js /
   batch6-camera3.js. Every tool also has a no-camera fallback, and
   the camera only ever starts from an explicit Start button press. */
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
  var POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

  /* =====================================================================
     Pure logic (no DOM, no camera) — exposed as window.TFABatch7Camera2
     so it can be unit-tested headlessly with simulated landmarks.
     ===================================================================== */
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function validPoint(p) { return !!p && isNum(p.x) && isNum(p.y); }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  /* 1 when value is inside [lo,hi], fading to 0 over `soft` outside it. */
  function bandScore(v, lo, hi, soft) {
    if (!isNum(v)) return 0;
    if (v >= lo && v <= hi) return 1;
    var d = v < lo ? lo - v : v - hi;
    return clamp(1 - d / (soft || 0.3), 0, 1);
  }

  /* ---------- face shape from landmark ratios ----------
     MediaPipe face mesh indices: 10 forehead top · 152 chin ·
     54/284 forehead sides · 234/454 cheekbones (widest) ·
     172/397 jaw corners. All widths are ratios of cheekbone width,
     so camera distance does not matter. Classification is a nearest-
     prototype match in ratio space — an approximate style guide,
     never an exact measurement: hair, angle, lens and expression
     all move the numbers. */
  var FACE_SHAPES = {
    oval:    { label: "Oval",    len: 1.36, fore: 0.88, jaw: 0.76,
      blurb: "Balanced proportions: gently curved jaw, forehead a touch wider than the jaw, length about 1.4× the cheek width.",
      hair: "Almost anything works — long layers, bobs, fringes, slicked-back styles. Keep some volume at the sides so the face does not look longer.",
      glasses: "Most frames suit you. Keep the frame about as wide as your cheekbones; walnut, rectangular and soft cat-eye shapes are easy wins." },
    round:   { label: "Round",   len: 1.06, fore: 0.92, jaw: 0.86,
      blurb: "Soft curves everywhere: length close to width, full cheeks, no sharp jaw angles.",
      hair: "Add height on top and keep sides flatter — a quiff, top volume, long layers past the chin, or an off-centre parting lengthens the face.",
      glasses: "Angular, rectangular or slightly upswept frames add definition. Avoid small round frames that echo the curves." },
    square:  { label: "Square",  len: 1.10, fore: 0.96, jaw: 0.96,
      blurb: "Strong, straight jaw about as wide as the forehead, with length close to width.",
      hair: "Soft layers, waves and side-swept fringes soften the jawline. A little height on top balances the width.",
      glasses: "Round, oval or rimless frames soften angles. Avoid boxy frames that mirror the jaw." },
    heart:   { label: "Heart",   len: 1.26, fore: 0.99, jaw: 0.62,
      blurb: "Widest at the forehead, tapering to a narrow, sometimes pointed chin.",
      hair: "Volume around the jaw balances the forehead — chin-length bobs, layers that flick out at the ends, side parts. Avoid lots of height on top.",
      glasses: "Bottom-heavy or rimless-bottom frames, aviators and light colours add width low on the face. Avoid heavy top bars." },
    diamond: { label: "Diamond", len: 1.30, fore: 0.78, jaw: 0.70,
      blurb: "Cheekbones are clearly the widest point, with a narrower forehead and jaw.",
      hair: "Fringes and volume at the forehead and jaw balance the cheeks — side-swept fringe, chin-length layers, tucked-behind-ears styles show off cheekbones.",
      glasses: "Oval, cat-eye or frames with a strong brow line widen the top of the face. Keep frames no wider than the cheekbones." },
    oblong:  { label: "Oblong",  len: 1.56, fore: 0.86, jaw: 0.80,
      blurb: "Noticeably longer than wide, with forehead, cheeks and jaw of similar width.",
      hair: "Width at the sides helps — waves, curls, layers starting at cheek level, and a fringe shorten the look. Avoid flat, very long straight styles.",
      glasses: "Tall, deep frames (oversized, aviator, wayfarer) break up length. Avoid narrow frames that add more horizontal lines." }
  };
  function classifyFaceShape(m) {
    /* m: { len, fore, jaw } ratios vs cheekbone width. */
    if (!m || !isNum(m.len) || !isNum(m.fore) || !isNum(m.jaw)) return null;
    var scored = Object.keys(FACE_SHAPES).map(function (key) {
      var p = FACE_SHAPES[key];
      var d = Math.sqrt(
        Math.pow((m.len - p.len) * 1.15, 2) +
        Math.pow((m.fore - p.fore) * 1.0, 2) +
        Math.pow((m.jaw - p.jaw) * 1.0, 2));
      return { key: key, distance: d };
    }).sort(function (a, b) { return a.distance - b.distance; });
    var best = scored[0], second = scored[1];
    /* Match strength 0..100: closeness to the prototype, softened when
       the runner-up is nearly as close (genuinely in-between faces). */
    var strength = clamp(100 - best.distance * 190, 5, 98);
    var margin = second.distance - best.distance;
    if (margin < 0.05) strength = Math.min(strength, 62);
    return {
      shape: best.key, label: FACE_SHAPES[best.key].label,
      strength: Math.round(strength),
      runnerUp: second.key, runnerUpLabel: FACE_SHAPES[second.key].label,
      closeCall: margin < 0.07,
      ratios: { len: m.len, fore: m.fore, jaw: m.jaw }
    };
  }
  function faceShapeFromLandmarks(lm) {
    if (!lm || lm.length < 455) return null;
    var need = [10, 152, 54, 284, 234, 454, 172, 397];
    for (var i = 0; i < need.length; i++) if (!validPoint(lm[need[i]])) return null;
    var cheek = dist(lm[234], lm[454]);
    if (cheek < 0.02) return null;
    return classifyFaceShape({
      len: dist(lm[10], lm[152]) / cheek,
      fore: dist(lm[54], lm[284]) / cheek,
      jaw: dist(lm[172], lm[397]) / cheek
    });
  }
  /* Manual measurements (any unit — cm, inches, slider units). */
  function faceShapeFromMeasurements(len, fore, cheek, jaw) {
    if (![len, fore, cheek, jaw].every(function (v) { return isNum(v) && v > 0; }))
      return null;
    return classifyFaceShape({ len: len / cheek, fore: fore / cheek, jaw: jaw / cheek });
  }

  /* ---------- finger counting (kids' maths) ----------
     Hand landmarks (21): 0 wrist · thumb 1-4 · index 5-8 ·
     middle 9-12 · ring 13-16 · pinky 17-20.
     A finger counts as up when its tip reaches clearly further from
     the wrist than its middle joint AND the finger is fairly straight
     (rotation-proof, same test as batch6-camera2). The thumb counts
     when it sticks out away from the pinky side of the palm and is
     fairly straight — folded across the palm points at the pinky. */
  function validHand(lm) {
    if (!lm || lm.length < 21) return false;
    for (var i = 0; i < 21; i++) if (!validPoint(lm[i])) return false;
    return true;
  }
  function fingerUp(lm, mcp, pip, dip, tip) {
    var seg = dist(lm[mcp], lm[pip]) + dist(lm[pip], lm[dip]) + dist(lm[dip], lm[tip]);
    if (seg < 1e-9) return false;
    var straight = dist(lm[mcp], lm[tip]) / seg;
    var pipD = dist(lm[pip], lm[0]);
    var reach = pipD > 1e-9 ? dist(lm[tip], lm[0]) / pipD : 0;
    return reach > 1.07 && straight > 0.82;
  }
  function thumbUp(lm) {
    var size = dist(lm[0], lm[9]) || dist(lm[0], lm[5]);
    if (!size) return false;
    var seg = dist(lm[1], lm[2]) + dist(lm[2], lm[3]) + dist(lm[3], lm[4]);
    var straight = seg > 1e-9 ? dist(lm[1], lm[4]) / seg : 0;
    var out = dist(lm[4], lm[17]) > dist(lm[3], lm[17]) * 1.08;
    var far = dist(lm[4], lm[17]) / size > 0.72;
    return out && far && straight > 0.72;
  }
  /* Returns { count 0..5, fingers: {thumb,index,middle,ring,pinky} } or null. */
  function countFingers(lm) {
    if (!validHand(lm)) return null;
    var f = {
      thumb: thumbUp(lm),
      index: fingerUp(lm, 5, 6, 7, 8),
      middle: fingerUp(lm, 9, 10, 11, 12),
      ring: fingerUp(lm, 13, 14, 15, 16),
      pinky: fingerUp(lm, 17, 18, 19, 20)
    };
    var n = 0;
    Object.keys(f).forEach(function (k) { if (f[k]) n++; });
    return { count: n, fingers: f };
  }
  /* hands: array of landmark arrays (1 or 2). Returns total 0..10,
     per-hand counts, or null when no hand is usable. */
  function countHands(hands) {
    if (!hands || !hands.length) return null;
    var per = [], total = 0;
    for (var i = 0; i < Math.min(hands.length, 2); i++) {
      var c = countFingers(hands[i]);
      if (c) { per.push(c.count); total += c.count; }
    }
    if (!per.length) return null;
    return { total: total, perHand: per, handsSeen: per.length };
  }

  /* Kids' question generator. level: "easy" (answers 0..5, one hand),
     "ten" (addition answers to 10, two hands), "takeaway"
     (subtraction, answers 0..10). rng injectable for tests. */
  function makeMathQuestion(level, rng) {
    var rand = typeof rng === "function" ? rng : Math.random;
    function ri(max) { return Math.floor(rand() * (max + 1)); }
    var a, b, op, answer;
    if (level === "takeaway") {
      a = 2 + ri(8);            /* 2..10 */
      b = ri(a);                /* 0..a, answer never negative */
      if (b === 0 && rand() < 0.7) b = 1 + ri(a - 1);
      op = "−"; answer = a - b;
    } else if (level === "ten") {
      a = ri(9); b = ri(10 - a);
      if (a === 0 && b === 0) b = 3;
      op = "+"; answer = a + b;
    } else {
      a = ri(5); b = ri(5 - a);
      if (a === 0 && b === 0) b = 2;
      op = "+"; answer = a + b;
    }
    return { a: a, b: b, op: op, answer: answer,
             text: a + " " + op + " " + b + " = ?" };
  }

  /* ---------- match-the-pose scoring ----------
     Pose landmarks (33): 0 nose · 7/8 ears · 11/12 shoulders ·
     13/14 elbows · 15/16 wrists · 23/24 hips · 25/26 knees ·
     27/28 ankles. Everything is measured in shoulder-widths from
     the shoulder midpoint, mirrored so "your left" matches the
     screen. Each pose is a list of soft band checks; the score is
     their mean, so partial credit guides the player. */
  function poseFrame(lm) {
    if (!lm || lm.length < 29) return null;
    if (!validPoint(lm[11]) || !validPoint(lm[12])) return null;
    var sw = dist(lm[11], lm[12]);
    if (sw < 0.03) return null;
    var c = mid(lm[11], lm[12]);
    /* Mirrored, shoulder-centred coordinates in shoulder-widths. */
    function rel(i) {
      if (!validPoint(lm[i])) return null;
      return { x: ((1 - lm[i].x) - (1 - c.x)) / sw, y: (lm[i].y - c.y) / sw };
    }
    return {
      sw: sw, centre: c,
      nose: rel(0), earL: rel(7), earR: rel(8),
      shL: rel(11), shR: rel(12), elL: rel(13), elR: rel(14),
      wrL: rel(15), wrR: rel(16), hipL: rel(23), hipR: rel(24),
      kneeL: rel(25), kneeR: rel(26), ankL: rel(27), ankR: rel(28)
    };
  }
  /* Which screen side a landmark pair member sits on: after mirroring,
     the person's own left hand appears on the right of the screen.
     Pose checks below are symmetric (both arms / either arm), so the
     labels only matter for hints — use screen sides. */
  var POSES = [
    { id: "arms-up", name: "Arms Up", emoji: "🙌",
      how: "Stretch both arms straight up to the sky, like reaching for a star.",
      guide: { wrL: [-0.45, -1.7], wrR: [0.45, -1.7], elL: [-0.5, -0.9], elR: [0.5, -0.9], ankL: [-0.3, 2.6], ankR: [0.3, 2.6] } },
    { id: "t-pose", name: "T-Pose", emoji: "✈️",
      how: "Hold both arms straight out sideways, level with your shoulders — make a letter T.",
      guide: { wrL: [-1.7, 0], wrR: [1.7, 0], elL: [-1.05, 0], elR: [1.05, 0], ankL: [-0.3, 2.6], ankR: [0.3, 2.6] } },
    { id: "one-arm-up", name: "One Arm Up", emoji: "☝️",
      how: "One arm stretched straight up, the other resting down by your side.",
      guide: { wrL: [-0.45, -1.7], wrR: [0.65, 1.15], elL: [-0.5, -0.9], elR: [0.6, 0.6], ankL: [-0.3, 2.6], ankR: [0.3, 2.6] } },
    { id: "star", name: "Star Jump Pose", emoji: "⭐",
      how: "Arms up and out in a big V, legs wide apart — be a star! (Step back so your legs are in frame.)",
      guide: { wrL: [-1.35, -1.35], wrR: [1.35, -1.35], elL: [-0.9, -0.7], elR: [0.9, -0.7], ankL: [-0.95, 2.6], ankR: [0.95, 2.6] } },
    { id: "hands-on-head", name: "Hands on Head", emoji: "🙆",
      how: "Put both hands on top of your head, elbows pointing out sideways.",
      guide: { wrL: [-0.18, -0.95], wrR: [0.18, -0.95], elL: [-1.05, -0.45], elR: [1.05, -0.45], ankL: [-0.3, 2.6], ankR: [0.3, 2.6] } },
    { id: "arms-down", name: "Relax — Arms Down", emoji: "🧍",
      how: "Stand tall and let both arms hang relaxed by your sides.",
      guide: { wrL: [-0.65, 1.15], wrR: [0.65, 1.15], elL: [-0.6, 0.6], elR: [0.6, 0.6], ankL: [-0.3, 2.6], ankR: [0.3, 2.6] } }
  ];
  function poseById(id) {
    for (var i = 0; i < POSES.length; i++) if (POSES[i].id === id) return POSES[i];
    return POSES[0];
  }
  /* Returns { score 0..100, hint } or null when shoulders unseen. */
  function poseMatch(lm, poseId) {
    var f = poseFrame(lm);
    if (!f || !f.wrL || !f.wrR) return null;
    var wrists = [f.wrL, f.wrR], elbows = [f.elL, f.elR];
    function armUp(w) { return bandScore(w.y, -2.4, -0.85, 0.7) * bandScore(Math.abs(w.x), 0, 0.95, 0.6); }
    function armSide(w) { return bandScore(Math.abs(w.x), 1.05, 2.2, 0.7) * bandScore(w.y, -0.38, 0.38, 0.55); }
    function armDown(w) { return bandScore(w.y, 0.75, 1.9, 0.6) * bandScore(Math.abs(w.x), 0.25, 1.0, 0.55); }
    function armDiagUp(w) { return bandScore(Math.abs(w.x), 0.85, 2.0, 0.65) * bandScore(w.y, -2.2, -0.65, 0.65); }
    var parts = [], hint = "";
    if (poseId === "arms-up") {
      parts = [armUp(wrists[0]), armUp(wrists[1])];
      hint = Math.min(parts[0], parts[1]) < 0.6 ? "Reach both hands higher, above your head." : "";
    } else if (poseId === "t-pose") {
      parts = [armSide(wrists[0]), armSide(wrists[1])];
      hint = Math.min(parts[0], parts[1]) < 0.6 ? "Arms straight out sideways, level with your shoulders." : "";
    } else if (poseId === "one-arm-up") {
      var comboA = (armUp(wrists[0]) + armDown(wrists[1])) / 2;
      var comboB = (armUp(wrists[1]) + armDown(wrists[0])) / 2;
      parts = [Math.max(comboA, comboB)];
      hint = parts[0] < 0.6 ? "One hand high, the other down by your side." : "";
    } else if (poseId === "star") {
      parts = [armDiagUp(wrists[0]), armDiagUp(wrists[1])];
      if (f.ankL && f.ankR) {
        var spread = Math.abs(f.ankL.x - f.ankR.x);
        parts.push(bandScore(spread, 1.15, 3.2, 0.8));
        if (parts[2] < 0.5) hint = "Jump your feet wider apart.";
      } else {
        hint = "Step back so your legs are in frame for full marks.";
      }
      if (!hint && Math.min(parts[0], parts[1]) < 0.6)
        hint = "Arms up and out in a big V.";
    } else if (poseId === "hands-on-head") {
      var headY = f.nose ? f.nose.y - 0.42 : -0.95;
      function onHead(w) {
        return bandScore(Math.abs(w.x), 0, 0.55, 0.45) *
               bandScore(w.y, headY - 0.55, headY + 0.35, 0.5);
      }
      parts = [onHead(wrists[0]), onHead(wrists[1])];
      if (elbows[0] && elbows[1])
        parts.push((bandScore(Math.abs(elbows[0].x), 0.65, 1.8, 0.6) +
                    bandScore(Math.abs(elbows[1].x), 0.65, 1.8, 0.6)) / 2);
      hint = Math.min(parts[0], parts[1]) < 0.6 ? "Both hands on top of your head." : "";
    } else { /* arms-down */
      parts = [armDown(wrists[0]), armDown(wrists[1])];
      hint = Math.min(parts[0], parts[1]) < 0.6 ? "Let both arms hang by your sides." : "";
    }
    var mean = parts.reduce(function (s, v) { return s + v; }, 0) / parts.length;
    /* Weakest limb drags the score: matching with one arm is not half a pose. */
    var weakest = Math.min.apply(null, parts);
    var score = Math.round(clamp((mean * 0.65 + weakest * 0.35) * 100, 0, 100));
    return { score: score, hint: score >= 80 ? "" : hint };
  }

  /* ---------- study focus: presence + looking-away estimate ----------
     Face mesh: 1 nose tip · 33/133 + 362/263 eye corners ·
     234/454 cheekbones · 10 forehead · 152 chin.
     yawProxy: nose offset from cheek midpoint / cheek width
     (grows when the head turns sideways). pitchProxy: nose height
     between eye line and chin (grows when looking down).
     This estimates head direction only — it cannot tell whether
     you are actually concentrating, and it is labelled that way. */
  function focusState(lm) {
    if (!lm || lm.length < 455) return { state: "away", reason: "no-face" };
    var need = [1, 33, 133, 362, 263, 234, 454, 152];
    for (var i = 0; i < need.length; i++)
      if (!validPoint(lm[need[i]])) return { state: "away", reason: "no-face" };
    var cheekW = dist(lm[234], lm[454]);
    if (cheekW < 0.03) return { state: "away", reason: "too-far" };
    var cheekMid = mid(lm[234], lm[454]);
    var yaw = Math.abs(lm[1].x - cheekMid.x) / cheekW;
    var eyeY = (lm[33].y + lm[362].y) / 2;
    var chinY = lm[152].y;
    var pitch = chinY > eyeY ? (lm[1].y - eyeY) / (chinY - eyeY) : 0.5;
    if (yaw > 0.21) return { state: "looking-away", reason: "turned", yaw: yaw, pitch: pitch };
    if (pitch > 0.72) return { state: "looking-away", reason: "down", yaw: yaw, pitch: pitch };
    if (pitch < 0.18) return { state: "looking-away", reason: "up", yaw: yaw, pitch: pitch };
    return { state: "focused", reason: "facing-screen", yaw: yaw, pitch: pitch };
  }
  /* Distraction-episode tracker (pure, clock injected for tests):
     an episode counts once, only after `graceMs` continuously away,
     and rearms after `rearmMs` continuously focused. */
  function makeDistractionTracker(graceMs, rearmMs) {
    var awaySince = null, focusedSince = null, counted = false, count = 0;
    return {
      update: function (state, now) {
        if (state === "focused") {
          awaySince = null;
          if (focusedSince == null) focusedSince = now;
          if (counted && now - focusedSince >= (rearmMs || 3000)) counted = false;
        } else {
          focusedSince = null;
          if (awaySince == null) awaySince = now;
          if (!counted && now - awaySince >= (graceMs || 4000)) {
            counted = true; count++;
            return { distracted: true, count: count };
          }
        }
        return { distracted: false, count: count };
      },
      reset: function () { awaySince = null; focusedSince = null; counted = false; count = 0; },
      count: function () { return count; }
    };
  }

  /* Neon colour themes: [core, glow, trail hues]. */
  var NEON_THEMES = {
    cyber:  { label: "🌃 Cyber",  core: "#22d3ee", glow: "#0ea5e9", hues: [187, 265, 320] },
    sunset: { label: "🌇 Sunset", core: "#fb923c", glow: "#f43f5e", hues: [18, 340, 45] },
    matrix: { label: "🟢 Matrix", core: "#4ade80", glow: "#16a34a", hues: [130, 160, 95] },
    candy:  { label: "🍬 Candy",  core: "#f472b6", glow: "#a855f7", hues: [320, 265, 200] },
    gold:   { label: "✨ Gold",   core: "#facc15", glow: "#f59e0b", hues: [48, 36, 58] }
  };

  G.TFABatch7Camera2 = {
    FACE_SHAPES: FACE_SHAPES,
    classifyFaceShape: classifyFaceShape,
    faceShapeFromLandmarks: faceShapeFromLandmarks,
    faceShapeFromMeasurements: faceShapeFromMeasurements,
    countFingers: countFingers,
    countHands: countHands,
    makeMathQuestion: makeMathQuestion,
    POSES: POSES,
    poseMatch: poseMatch,
    focusState: focusState,
    makeDistractionTracker: makeDistractionTracker,
    NEON_THEMES: NEON_THEMES
  };

  /* ================= shared camera + MediaPipe plumbing =================
     Same pattern as batch6-camera2.js / batch6-camera3.js, generalised
     over hand (1 or 2 hands), face and pose-lite landmarkers. */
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
  function kindLabel(kind) {
    return kind === "face" ? "face-tracking"
      : kind === "pose" ? "pose-tracking" : "hand-tracking";
  }

  /* One shared landmarker per kind across these tools. GPU delegate
     first (faster), CPU fallback (most compatible). Cache cleared on
     failure so pressing Start again retries cleanly.
     kind: "hand1" | "hand2" | "face" | "pose". */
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
          if (kind === "face") {
            return mp.mod.FaceLandmarker.createFromOptions(mp.vision, {
              baseOptions: { modelAssetPath: FACE_MODEL, delegate: delegate },
              runningMode: "VIDEO", numFaces: 1,
              minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5,
              minTrackingConfidence: 0.5,
              outputFaceBlendshapes: false,
              outputFacialTransformationMatrixes: false
            });
          }
          if (kind === "pose") {
            return mp.mod.PoseLandmarker.createFromOptions(mp.vision, {
              baseOptions: { modelAssetPath: POSE_MODEL, delegate: delegate },
              runningMode: "VIDEO", numPoses: 1,
              minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5,
              minTrackingConfidence: 0.5,
              outputSegmentationMasks: false
            });
          }
          return mp.mod.HandLandmarker.createFromOptions(mp.vision, {
            baseOptions: { modelAssetPath: HAND_MODEL, delegate: delegate },
            runningMode: "VIDEO", numHands: kind === "hand2" ? 2 : 1,
            minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5,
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
    var value = current, btns = {};
    var wrap = actionsWrap(h);
    function paint() {
      options.forEach(function (o) {
        var b = btns[o[0]], on = value === o[0];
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
    return { wrap: wrap,
             set: function (v) { value = v; paint(); },
             get: function () { return value; } };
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
    return { input: r, label: lab, wrap: h.field(label, h.row(r, lab)) };
  }
  function privacyNote(h, what, extra) {
    return h.note("🔒 Private by design: the camera only starts when you press Start, " +
      "and video stays on this device — processed in your browser, never uploaded" +
      (extra ? "" : ", never recorded") + ". The " + what + " model downloads once " +
      "from a pinned CDN; after that, tracking runs locally. Press Stop and the " +
      "camera light goes off." + (extra || ""));
  }
  function sectionLabel(h, text) {
    var p = h.el("p", null, h.esc(text));
    p.style.cssText = "font-weight:800;font-size:16px;margin:14px 0 2px";
    return p;
  }
  function bigDisplay(h, initial, size) {
    var d = h.el("div");
    d.style.cssText = "text-align:center;font-size:" + (size || 44) +
      "px;font-weight:800;line-height:1.15;margin:12px 0 2px;min-height:52px";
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
    wrap.style.cssText = "max-width:760px;margin:8px auto";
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
      "background:linear-gradient(90deg,#22d3ee,#4ade80);transition:width .2s ease";
    track.appendChild(fill);
    wrap.appendChild(track);
    return { wrap: wrap, set: function (pct, gradient) {
      var p = clamp(pct, 0, 100);
      fill.style.width = p + "%";
      if (gradient) fill.style.background = gradient;
      track.setAttribute("aria-valuenow", String(Math.round(p)));
    } };
  }
  function fmtClock(totalSeconds) {
    var s = Math.max(0, Math.floor(totalSeconds));
    var m = Math.floor(s / 60), r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }
  /* Short beep via WebAudio, unlocked only from a user gesture. */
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
        } catch (e) { /* visual feedback still shows */ }
      }
    };
  }

  /* Responsive stage: mirrored video + optional drawing (trail) layer
     + overlay canvas + hint + centre badge. Stage aspect follows the
     camera so landmark coordinates line up (no cover-crop drift). */
  function makeStage(h, ariaLabel, opts) {
    opts = opts || {};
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
      "object-fit:cover;transform:scaleX(-1);display:none" +
      (opts.videoOpacity != null ? ";opacity:" + opts.videoOpacity : "");
    var photo = h.canvas(1280, 960);
    photo.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none";
    var drawing = null;
    if (opts.drawing) {
      drawing = h.canvas(1280, 960);
      drawing.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    }
    var overlay = h.canvas(1280, 960);
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;" +
      "pointer-events:" + (opts.pointer ? "auto;touch-action:none" : "none");
    var hint = h.el("div", null, "📷 Camera preview will appear here");
    hint.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;" +
      "justify-content:center;color:#e5e7eb;font-size:17px;text-align:center;padding:20px;" +
      "pointer-events:none";
    var badge = h.el("div");
    badge.setAttribute("aria-hidden", "true");
    badge.style.cssText = "position:absolute;inset:0;display:none;align-items:center;" +
      "justify-content:center;color:#ffffff;font-size:min(28vw,150px);font-weight:900;" +
      "text-shadow:0 4px 30px rgba(0,0,0,.7);pointer-events:none";
    wrap.append(video, photo);
    if (drawing) wrap.appendChild(drawing);
    wrap.append(overlay, hint, badge);
    return { wrap: wrap, video: video, photo: photo, drawing: drawing,
             overlay: overlay, hint: hint, badge: badge };
  }
  function fitStageToVideo(stage) {
    var vw = stage.video.videoWidth, vh = stage.video.videoHeight;
    if (!vw || !vh) return;
    var W = 1280, H = Math.max(240, Math.round(W * vh / vw));
    stage.wrap.style.aspectRatio = vw + " / " + vh;
    stage.overlay.width = W; stage.overlay.height = H;
    if (stage.drawing) { stage.drawing.width = W; stage.drawing.height = H; }
  }
  function clearOverlay(stage) {
    var ctx = stage.overlay.getContext("2d");
    ctx.clearRect(0, 0, stage.overlay.width, stage.overlay.height);
  }
  function showBadge(stage, text) {
    stage.badge.textContent = text || "";
    stage.badge.style.display = text ? "flex" : "none";
  }

  /* Camera session: getUserMedia -> model -> RAF detect loop.
     kind: "hand1"|"hand2"|"face"|"pose" (settable before Start).
     hooks: onFrame(data) — hands: array of landmark arrays;
     face/pose: one landmark array or null. onStatus, onError,
     onStream, onRunning, onStop, onGone. start() never throws.
     stop() stops every track + cancels RAF. Navigating away stops
     the camera by itself (disconnected-stage check). */
  function cameraSession(stage, kind, hooks) {
    var stream = null, raf = null, running = false, starting = false;
    var token = 0, lastVideoTime = -1, detectErrors = 0, triedCpuRecovery = false;
    var curKind = kind;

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
    function extract(result) {
      if (curKind === "face")
        return (result && result.faceLandmarks && result.faceLandmarks[0]) || null;
      if (curKind === "pose")
        return (result && result.landmarks && result.landmarks[0]) || null;
      return (result && result.landmarks) || [];
    }
    function loop(myToken, landmarker) {
      if (!running || myToken !== token) return;
      if (!stage.wrap.isConnected) { stop(true); if (hooks.onGone) hooks.onGone(); return; }
      if (stage.video.readyState >= 2 && stage.video.currentTime !== lastVideoTime) {
        lastVideoTime = stage.video.currentTime;
        try {
          var result = landmarker.detectForVideo(stage.video, performance.now());
          detectErrors = 0;
          hooks.onFrame(extract(result));
        } catch (e) {
          detectErrors++;
          if (detectErrors > 20) {
            /* GPU delegate can fail at inference time: rebuild on CPU once. */
            if (modelDelegate[curKind] === "GPU" && !triedCpuRecovery) {
              triedCpuRecovery = true;
              forceCpu[curKind] = true;
              invalidateModel(curKind);
              detectErrors = 0;
              hooks.onStatus("Graphics acceleration failed — switching the " +
                kindLabel(curKind) + " model to CPU mode…");
              withTimeout(getModel(curKind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG)
                .then(function (cpu) {
                  if (running && myToken === token)
                    raf = requestAnimationFrame(function () { loop(myToken, cpu); });
                })
                .catch(function (e2) {
                  if (myToken === token) fail("⚠️ " + modelErrorText(e2, kindLabel(curKind)));
                });
              return;
            }
            fail("⚠️ " + kindLabel(curKind) + " stopped working on this device. " +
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
          if (running && myToken === token)
            fail("⚠️ The camera was disconnected or turned off. Press Start to retry.");
        };
        hooks.onStatus("Camera is on. Loading the on-device " + kindLabel(curKind) +
          " model (first time only — it downloads once, your video is never uploaded)…");
        var landmarker;
        try {
          landmarker = await withTimeout(getModel(curKind), MODEL_TIMEOUT, MODEL_TIMEOUT_MSG);
        } catch (e) {
          if (e && e.tfaTimeout) invalidateModel(curKind);
          if (myToken === token) fail("⚠️ " + modelErrorText(e, kindLabel(curKind)));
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
      setKind: function (k) { if (!running && !starting) curKind = k; },
      isRunning: function () { return running; },
      isStarting: function () { return starting; },
      hasStream: function () { return !!stream; }
    };
  }
  /* Start/Stop button pair wired to a session, with disabled-state sync. */
  function sessionButtons(h, session, extra) {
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
        sync(); ticks++;
        if ((!session.isStarting() && ticks > 2) || ticks > 240) {
          clearInterval(syncTimer); syncTimer = null; sync();
        }
      }, 250);
    }
    startBtn = bigBtn(h, "📷 Start camera", function () { session.start(); syncSoon(); });
    stopBtn = bigBtn(h, "⏹ Stop camera", function () { session.stop(); sync(); }, "ghost");
    return { startBtn: startBtn, stopBtn: stopBtn, sync: sync, syncSoon: syncSoon };
  }

  /* Mirrored skeleton drawing (selfie view). */
  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15],
    [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
  ];
  var POSE_CONNECTIONS = [
    [7, 8], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]
  ];
  function drawSkeleton(ctx, lm, connections, W, H, colour, lineWidth, glow) {
    if (!lm) return;
    var lw = lineWidth || clamp(W / 320, 2, 5);
    ctx.save();
    ctx.strokeStyle = colour;
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (glow && !REDUCED_MOTION) { ctx.shadowColor = colour; ctx.shadowBlur = 14; }
    connections.forEach(function (pair) {
      var a = lm[pair[0]], b = lm[pair[1]];
      if (!validPoint(a) || !validPoint(b)) return;
      ctx.beginPath();
      ctx.moveTo((1 - a.x) * W, a.y * H);
      ctx.lineTo((1 - b.x) * W, b.y * H);
      ctx.stroke();
    });
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffffff";
    var seen = {};
    connections.forEach(function (pair) {
      pair.forEach(function (i) {
        if (seen[i] || !validPoint(lm[i])) return;
        seen[i] = true;
        ctx.beginPath();
        ctx.arc((1 - lm[i].x) * W, lm[i].y * H, lw * 1.15, 0, Math.PI * 2);
        ctx.fill();
      });
    });
    ctx.restore();
  }
  function drawFaceDots(ctx, lm, W, H, colour) {
    if (!lm) return;
    ctx.save();
    ctx.fillStyle = colour;
    for (var i = 0; i < lm.length; i += 4) {
      if (!validPoint(lm[i])) continue;
      ctx.beginPath();
      ctx.arc((1 - lm[i].x) * W, lm[i].y * H, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /* ================= 1. Face Shape Finder ================= */
  R("face-shape-finder", function (root, h) {
    var stage = makeStage(h, "Camera preview (mirrored) for face shape estimation. Video stays on this device.");
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var display = bigDisplay(h, "🪞 Your face shape: —", 38);
    var verdict = subDisplay(h, "Start the camera and look straight at it — or use the photo + sliders below.");
    var result = h.resultBox();
    var photoMode = false;
    var smoothed = null;        /* EMA of ratios */
    var samples = [];           /* recent ratio samples for capture */
    var captured = null;

    function showResult(res, source) {
      if (!res) { result.hidden = true; return; }
      var info = FACE_SHAPES[res.shape];
      display.textContent = "🪞 " + res.label + " face" +
        (res.closeCall ? " (close to " + res.runnerUpLabel + ")" : "");
      verdict.textContent = "Approximate match strength " + res.strength +
        "% — a style guide, not an exact measurement (" + source + ").";
      h.show(result,
        h.statsRow([
          ["Shape", res.label],
          ["Match strength", res.strength + "%"],
          ["Runner-up", res.runnerUpLabel],
          ["Length ÷ cheeks", res.ratios.len.toFixed(2)],
          ["Forehead ÷ cheeks", res.ratios.fore.toFixed(2)],
          ["Jaw ÷ cheeks", res.ratios.jaw.toFixed(2)]
        ]) +
        "<p>" + h.esc(info.blurb) + "</p>" +
        "<p><strong>💇 Hairstyles:</strong> " + h.esc(info.hair) + "</p>" +
        "<p><strong>👓 Glasses:</strong> " + h.esc(info.glasses) + "</p>" +
        "<p class='hint'>Faces sit between shapes, and hair, camera angle and " +
        "lens distance all move these ratios — treat this as a friendly starting " +
        "point for trying styles, not a label.</p>");
    }
    function drawFaceGuide(lm) {
      var ctx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      ctx.clearRect(0, 0, W, H);
      if (!lm) return;
      drawFaceDots(ctx, lm, W, H, "rgba(167,139,250,0.55)");
      /* Measurement lines: forehead / cheeks / jaw widths + length. */
      ctx.save();
      ctx.lineWidth = 3; ctx.lineCap = "round";
      function line(a, b, colour) {
        ctx.strokeStyle = colour;
        ctx.beginPath();
        ctx.moveTo((1 - lm[a].x) * W, lm[a].y * H);
        ctx.lineTo((1 - lm[b].x) * W, lm[b].y * H);
        ctx.stroke();
      }
      line(54, 284, "rgba(34,211,238,0.95)");
      line(234, 454, "rgba(74,222,128,0.95)");
      line(172, 397, "rgba(251,191,36,0.95)");
      line(10, 152, "rgba(244,114,182,0.8)");
      ctx.restore();
    }
    function onFaceFrame(lm) {
      var res = lm ? faceShapeFromLandmarks(lm) : null;
      drawFaceGuide(lm);
      if (!res) {
        verdict.textContent = "🫥 Face not clear yet — look straight at the camera, " +
          "hair off your forehead and jaw, in good light.";
        return;
      }
      var r = res.ratios;
      if (!smoothed) smoothed = { len: r.len, fore: r.fore, jaw: r.jaw };
      else ["len", "fore", "jaw"].forEach(function (k) {
        smoothed[k] += (r[k] - smoothed[k]) * 0.18;
      });
      samples.push({ len: smoothed.len, fore: smoothed.fore, jaw: smoothed.jaw });
      if (samples.length > 90) samples.shift();
      captureBtn.disabled = samples.length < 15;
      if (!captured) showResult(classifyFaceShape(smoothed), "live camera, updating");
    }
    var session = cameraSession(stage, "face", {
      onFrame: onFaceFrame,
      onStream: function () { photoMode = false; },
      onStatus: function (t) { status.textContent = t; },
      onError: function (msg) {
        status.textContent = msg + " The photo + measurement sliders below work without a camera.";
        verdict.textContent = "No camera? Upload a photo and use the sliders below.";
        btns.sync();
      },
      onStop: function () {
        smoothed = null; samples = []; captureBtn.disabled = true;
        if (!photoMode) stage.hint.style.display = "flex";
        status.textContent = "Camera stopped. Nothing was recorded or uploaded.";
        btns.sync();
      },
      onGone: function () { /* navigated away */ }
    });
    var btns = sessionButtons(h, session);
    var captureBtn = bigBtn(h, "📌 Capture this result", function () {
      if (samples.length < 15) {
        h.toast("Hold still facing the camera for a moment first.", true);
        return;
      }
      var avg = { len: 0, fore: 0, jaw: 0 };
      samples.forEach(function (s) {
        avg.len += s.len; avg.fore += s.fore; avg.jaw += s.jaw;
      });
      ["len", "fore", "jaw"].forEach(function (k) { avg[k] /= samples.length; });
      captured = classifyFaceShape(avg);
      showResult(captured, "captured from " + samples.length + " camera frames");
      h.toast("Result captured — " + captured.label + " face (approximate).");
    });
    captureBtn.disabled = true;
    var liveBtn = bigBtn(h, "↺ Back to live", function () {
      captured = null;
      verdict.textContent = "Live again — look straight at the camera.";
    }, "ghost");

    /* ---- fallback: photo + manual measurement sliders ---- */
    var meas = { len: 19, fore: 13, cheek: 14, jaw: 11 };
    var guide = { x: 50, y: 46, size: 34 };
    function manualResult() {
      return faceShapeFromMeasurements(meas.len, meas.fore, meas.cheek, meas.jaw);
    }
    function drawManualGuide() {
      var ctx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      ctx.clearRect(0, 0, W, H);
      if (!photoMode) return;
      var cx = guide.x / 100 * W, cy = guide.y / 100 * H;
      var cheekPx = guide.size / 100 * W;
      var lenPx = cheekPx * (meas.len / meas.cheek);
      ctx.save();
      ctx.strokeStyle = "rgba(167,139,250,0.9)";
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, cheekPx / 2, lenPx / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      function widthLine(fracY, widthRatio, colour) {
        var y = cy + fracY * lenPx, half = cheekPx * widthRatio / 2;
        ctx.strokeStyle = colour;
        ctx.beginPath(); ctx.moveTo(cx - half, y); ctx.lineTo(cx + half, y); ctx.stroke();
      }
      widthLine(-0.32, meas.fore / meas.cheek, "rgba(34,211,238,0.95)");
      widthLine(-0.05, 1, "rgba(74,222,128,0.95)");
      widthLine(0.34, meas.jaw / meas.cheek, "rgba(251,191,36,0.95)");
      ctx.restore();
    }
    function refreshManual() {
      drawManualGuide();
      if (!session.hasStream())
        showResult(manualResult(), "your slider measurements");
    }
    var sliders = [
      sliderField(h, "Face length (hairline to chin)", 10, 26, meas.len, " cm",
        function (v) { meas.len = v; refreshManual(); }, 0.5),
      sliderField(h, "Forehead width", 8, 20, meas.fore, " cm",
        function (v) { meas.fore = v; refreshManual(); }, 0.5),
      sliderField(h, "Cheekbone width (widest point)", 8, 20, meas.cheek, " cm",
        function (v) { meas.cheek = v; refreshManual(); }, 0.5),
      sliderField(h, "Jaw width (corner to corner)", 6, 20, meas.jaw, " cm",
        function (v) { meas.jaw = v; refreshManual(); }, 0.5)
    ];
    var guideSliders = [
      sliderField(h, "Guide left ↔ right", 15, 85, guide.x, "%",
        function (v) { guide.x = v; drawManualGuide(); }),
      sliderField(h, "Guide up ↕ down", 15, 85, guide.y, "%",
        function (v) { guide.y = v; drawManualGuide(); }),
      sliderField(h, "Guide size (cheek width)", 12, 70, guide.size, "%",
        function (v) { guide.size = v; drawManualGuide(); })
    ];
    var drop = h.fileDrop({
      label: "No camera? Drop a straight-on face photo here or click to choose",
      accept: "image/*",
      onFiles: async function (files) {
        var loaded = await h.loadImage(files[0]);
        var W = 960, H = Math.max(320, Math.round(W * loaded.h / loaded.w));
        stage.photo.width = W; stage.photo.height = H;
        stage.overlay.width = W; stage.overlay.height = H;
        stage.wrap.style.aspectRatio = W + " / " + H;
        stage.photo.getContext("2d").drawImage(loaded.img, 0, 0, W, H);
        stage.photo.style.display = "block";
        stage.hint.style.display = "none";
        photoMode = true;
        status.textContent = "Photo loaded (it stays on this device). Line the dashed " +
          "guide up with your face, then set the four measurement sliders — a tape " +
          "measure in front of a mirror works too, no photo needed.";
        refreshManual();
      }
    });

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " The photo + sliders below still work."
      : "Press Start camera, look straight ahead with hair off your forehead " +
        "and jaw, then Capture. Or skip the camera and use the sliders below.";
    showResult(manualResult(), "example slider measurements — adjust them to yours");
    btns.sync();

    root.append(
      h.note("Find your approximate face shape — oval, round, square, heart, " +
        "diamond or oblong — from face proportions, with hairstyle and glasses " +
        "ideas for each. It is a friendly style guide, not an exact measurement."),
      actionsWrap(h, btns.startBtn, btns.stopBtn, captureBtn, liveBtn),
      display, verdict, stage.wrap, status, result,
      sectionLabel(h, "No camera? Photo + your own measurements"),
      h.note("Upload a straight-on photo as a visual guide (processed only in " +
        "your browser), or measure with a tape: length from hairline to chin, " +
        "forehead, cheekbones and jaw widths. Cyan = forehead, green = " +
        "cheekbones, yellow = jaw, pink = length."),
      drop,
      sliders[0].wrap, sliders[1].wrap, sliders[2].wrap, sliders[3].wrap,
      guideSliders[0].wrap, guideSliders[1].wrap, guideSliders[2].wrap,
      privacyNote(h, "face-tracking")
    );
  });

  /* ================= 2. Finger Math for Kids ================= */
  R("finger-math-kids", function (root, h) {
    var stage = makeStage(h, "Camera preview (mirrored) for counting fingers. Video stays on this device.");
    stage.hint.textContent = "✋ Show your fingers here!";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var questionEl = bigDisplay(h, "3 + 2 = ?", 64);
    var feedback = subDisplay(h, "Show the answer on your fingers — or tap a number below!");
    var starsEl = bigDisplay(h, "☆ ☆ ☆ ☆ ☆", 34);
    var holdBar = progressBar(h, "Hold your fingers steady");
    var stats = h.resultBox();
    var beeper = makeBeeper();

    var level = "easy";
    var question = makeMathQuestion(level);
    var score = 0, answered = 0, correct = 0, streak = 0, bestStreak = 0;
    var stars = 0;                 /* 0..5, one per correct answer, then a celebration */
    var holdSince = null, holdValue = null, locked = false;
    var seenCount = null;

    function paintStats() {
      starsEl.textContent = "★★★★★".slice(0, stars) + "☆☆☆☆☆".slice(0, 5 - stars) +
        (stars >= 5 ? "  🎉" : "");
      h.show(stats, h.statsRow([
        ["Score", score],
        ["Correct", correct + " / " + answered],
        ["Streak", streak + " 🔥"],
        ["Best streak", bestStreak],
        ["Fingers I see", seenCount == null ? "—" : seenCount]
      ]));
    }
    function newQuestion() {
      var q, guard = 0;
      do { q = makeMathQuestion(level); guard++; }
      while (q.text === question.text && guard < 12);
      question = q;
      questionEl.textContent = q.text;
      holdSince = null; holdValue = null; locked = false;
      holdBar.set(0);
      feedback.textContent = level === "easy"
        ? "Show the answer on one hand — hold it steady! ✋"
        : "Show the answer on your fingers (two hands for big numbers) — hold steady! 🙌";
    }
    function celebrate() {
      showBadge(stage, "⭐");
      beeper.beep(784, 160);
      setTimeout(function () { beeper.beep(988, 160); }, 170);
      setTimeout(function () { beeper.beep(1319, 260); }, 340);
      setTimeout(function () { showBadge(stage, ""); }, 1100);
    }
    function acceptAnswer(value, viaTap) {
      if (locked) return;
      if (value === question.answer) {
        locked = true;
        answered++; correct++; streak++;
        bestStreak = Math.max(bestStreak, streak);
        score += 10 + Math.min(streak - 1, 5) * 2;
        stars = Math.min(5, stars + 1);
        feedback.textContent = "🎉 Yes! " + question.a + " " + question.op + " " +
          question.b + " = " + question.answer + ". Super counting!";
        celebrate();
        paintStats();
        setTimeout(function () {
          if (!stage.wrap.isConnected) return;
          if (stars >= 5) {
            feedback.textContent = "🏆 Five stars — maths superstar! Keep going for more.";
            stars = 0;
          }
          newQuestion();
          paintStats();
        }, 1600);
      } else if (viaTap) {
        streak = 0;
        feedback.textContent = "🙂 Good try! Count again — what is " +
          question.a + " " + question.op + " " + question.b + "?";
        beeper.beep(392, 160);
        paintStats();
      }
      /* Camera miscounts are never punished: wrong finger counts just
         do not fill the hold bar. */
    }
    function onHandsFrame(hands) {
      var ctx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      ctx.clearRect(0, 0, W, H);
      (hands || []).forEach(function (lm) {
        drawSkeleton(ctx, lm, HAND_CONNECTIONS, W, H, "rgba(74,222,128,0.95)", null, true);
      });
      var counted = countHands(hands);
      seenCount = counted ? counted.total : null;
      if (locked) { paintStatsSoon(); return; }
      if (!counted) {
        holdSince = null; holdValue = null;
        holdBar.set(0);
        feedback.textContent = "🫥 I can't see a hand — hold it up in the light, palm to the camera.";
        paintStatsSoon();
        return;
      }
      var now = Date.now();
      if (counted.total === question.answer) {
        if (holdValue !== counted.total) { holdValue = counted.total; holdSince = now; }
        var held = now - holdSince;
        holdBar.set(held / 900 * 100, "linear-gradient(90deg,#facc15,#4ade80)");
        feedback.textContent = "✋ I see " + counted.total + " — hold it steady…";
        if (held >= 900) acceptAnswer(counted.total, false);
      } else {
        holdSince = null; holdValue = null;
        holdBar.set(0);
        feedback.textContent = "✋ I see " + counted.total + " finger" +
          (counted.total === 1 ? "" : "s") + ". The answer needs " +
          (counted.total < question.answer ? "more" : "fewer") + "!";
      }
      paintStatsSoon();
    }
    var lastPaint = 0;
    function paintStatsSoon() {
      var now = Date.now();
      if (now - lastPaint > 400) { lastPaint = now; paintStats(); }
    }
    var session = cameraSession(stage, "hand2", {
      onFrame: onHandsFrame,
      onStatus: function (t) { status.textContent = t; },
      onError: function (msg) {
        status.textContent = msg + " No problem — tap the answer numbers below instead.";
        seenCount = null; paintStats(); btns.sync();
      },
      onStop: function () {
        seenCount = null; holdBar.set(0);
        stage.hint.style.display = "flex";
        status.textContent = "Camera stopped. Tapping answers still works!";
        paintStats(); btns.sync();
      },
      onGone: function () { /* navigated away */ }
    });
    var btns = sessionButtons(h, session);
    /* Unlock audio from the Start tap (kids love the ding). */
    btns.startBtn.addEventListener("click", function () { beeper.unlock(); });

    var levelChips = chipRow(h, [
      ["easy", "🌱 Easy · to 5"],
      ["ten", "🌳 Adding · to 10"],
      ["takeaway", "🍎 Taking away"]
    ], level, function (v) {
      level = v;
      feedback.textContent = v === "easy"
        ? "Easy mode: answers up to 5 — one hand is enough!"
        : v === "ten"
          ? "Adding to 10: you might need both hands!"
          : "Taking away: start big, count down!";
      newQuestion();
    });

    /* Tap-number fallback (also great for practising without a camera). */
    var pad = h.el("div");
    pad.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:10px 0";
    for (var n = 0; n <= 10; n++) {
      (function (value) {
        var b = bigBtn(h, String(value), function () {
          beeper.unlock();
          acceptAnswer(value, true);
        }, "ghost");
        b.style.cssText = "min-width:64px;min-height:64px;font-size:26px;font-weight:800;" +
          "border-radius:16px";
        b.setAttribute("aria-label", "Answer " + value);
        pad.appendChild(b);
      })(n);
    }
    var skipBtn = bigBtn(h, "⏭ Skip question", function () {
      if (locked) return;
      answered++; streak = 0;
      feedback.textContent = "The answer was " + question.answer + ". Here's a new one!";
      paintStats();
      setTimeout(newQuestion, 900);
    }, "ghost");
    var resetBtn = bigBtn(h, "↺ New game", function () {
      score = 0; answered = 0; correct = 0; streak = 0; bestStreak = 0; stars = 0;
      newQuestion(); paintStats();
      feedback.textContent = "New game! Show the answer on your fingers — or tap a number.";
    }, "ghost");

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " Tapping the numbers below works just as well."
      : "Grown-ups: press Start camera and allow access. Kids: show the " +
        "answer on your fingers and hold steady until the bar fills!";
    questionEl.textContent = question.text;
    paintStats();
    btns.sync();

    root.append(
      h.note("Maths with your fingers! Read the question, show the answer " +
        "on your hands (both hands for answers up to 10), hold steady, and " +
        "collect stars. No camera? Tap the answer instead."),
      levelChips.wrap,
      questionEl, feedback, starsEl, holdBar.wrap,
      actionsWrap(h, btns.startBtn, btns.stopBtn, skipBtn, resetBtn),
      stage.wrap, status, stats,
      sectionLabel(h, "👆 Or tap the answer"),
      pad,
      h.note("Tips: palm facing the camera, fingers spread, good light. " +
        "Fold fingers you are not counting right down. Finger counting is " +
        "approximate — if it miscounts, wiggle and try again, or tap."),
      privacyNote(h, "hand-tracking")
    );
  });

  /* ================= 3. Neon Skeleton Trails ================= */
  R("neon-skeleton-trails", function (root, h) {
    var stage = makeStage(h,
      "Camera preview (mirrored) with neon skeleton trails. Video stays on this device.",
      { drawing: true, pointer: true, videoOpacity: 0.38 });
    stage.hint.textContent = "🌌 Press Start, then wave your hands — or draw here with mouse / touch!";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var display = bigDisplay(h, "🌌 Neon Skeleton Trails", 34);
    var verdict = subDisplay(h, "Wave your hands to paint light trails. Snapshot or record your art!");

    var mode = "hand";            /* hand | pose | mouse */
    var themeKey = "cyber";
    var fade = 0.10;              /* trail fade per frame (slider) */
    var hueShift = 0;
    var prevTips = {};            /* emitter id -> {x,y} in canvas px */
    var mouseDown = false, mousePrev = null;
    var recording = null;         /* { recorder, chunks, raf, timer } */

    function theme() { return NEON_THEMES[themeKey]; }
    function trailCtx() { return stage.drawing.getContext("2d"); }
    function fadeTrails() {
      var c = stage.drawing, ctx = trailCtx();
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0," + fade + ")";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.restore();
    }
    function clearTrails() {
      var c = stage.drawing;
      trailCtx().clearRect(0, 0, c.width, c.height);
      prevTips = {};
    }
    function emitTrail(id, x, y, hue) {
      var prev = prevTips[id];
      prevTips[id] = { x: x, y: y };
      if (!prev) return;
      var jump = Math.hypot(x - prev.x, y - prev.y);
      if (jump < 2 || jump > stage.drawing.width * 0.45) return;
      var ctx = trailCtx();
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.globalCompositeOperation = "lighter";
      /* Wide soft halo, then a bright core — cheap neon. */
      ctx.strokeStyle = "hsla(" + hue + ",100%,60%,0.35)";
      ctx.lineWidth = 16;
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.strokeStyle = "hsla(" + hue + ",100%,72%,0.9)";
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); ctx.stroke();
      ctx.restore();
    }
    function onFrame(data) {
      var ctx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      ctx.clearRect(0, 0, W, H);
      fadeTrails();
      hueShift = (hueShift + 1.2) % 360;
      var hues = theme().hues;
      if (mode === "hand") {
        var hands = data || [];
        if (!hands.length) {
          verdict.textContent = "🫥 Show a hand to the camera and wave!";
          prevTips = {};
          return;
        }
        verdict.textContent = "✨ Painting with " + hands.length +
          (hands.length === 1 ? " hand" : " hands") + " — move slowly for ribbons, fast for sparks!";
        hands.forEach(function (lm, hi) {
          drawSkeleton(ctx, lm, HAND_CONNECTIONS, W, H, theme().core,
            clamp(W / 220, 3, 7), true);
          [4, 8, 12, 16, 20].forEach(function (tip, ti) {
            if (!validPoint(lm[tip])) return;
            emitTrail("h" + hi + "t" + tip,
              (1 - lm[tip].x) * W, lm[tip].y * H,
              (hues[ti % hues.length] + hueShift * 0.35) % 360);
          });
        });
      } else if (mode === "pose") {
        var lm2 = data;
        if (!lm2) {
          verdict.textContent = "🫥 Step back so your head, shoulders and arms are in frame.";
          prevTips = {};
          return;
        }
        verdict.textContent = "💃 Dance! Your wrists and ankles paint the trails.";
        drawSkeleton(ctx, lm2, POSE_CONNECTIONS, W, H, theme().core,
          clamp(W / 200, 3, 8), true);
        [15, 16, 27, 28].forEach(function (idx, ti) {
          if (!validPoint(lm2[idx])) return;
          emitTrail("p" + idx, (1 - lm2[idx].x) * W, lm2[idx].y * H,
            (hues[ti % hues.length] + hueShift * 0.35) % 360);
        });
      }
    }
    var session = cameraSession(stage, "hand2", {
      onFrame: onFrame,
      onStream: function () { clearTrails(); },
      onStatus: function (t) { status.textContent = t; },
      onError: function (msg) {
        status.textContent = msg + " You can still draw trails with mouse / touch on the stage.";
        verdict.textContent = "🎨 Mouse mode: press and drag on the dark stage to paint.";
        btns.sync();
      },
      onStop: function () {
        clearOverlay(stage);
        stage.hint.style.display = "flex";
        status.textContent = "Camera stopped. Your trails stay — snapshot them, " +
          "clear them, or keep drawing with mouse / touch.";
        verdict.textContent = "🎨 Draw with mouse / touch, or Start the camera again.";
        btns.sync();
      },
      onGone: function () { stopRecording(true); }
    });
    var btns = sessionButtons(h, session);

    var modeChips = chipRow(h, [
      ["hand", "✋ Hands"],
      ["pose", "🧍 Whole body"],
      ["mouse", "🖱️ Mouse / touch"]
    ], mode, function (v) {
      var wasRunning = session.hasStream() || session.isStarting();
      if (wasRunning) session.stop();
      mode = v;
      clearTrails(); clearOverlay(stage);
      if (v === "mouse") {
        session.setKind("hand2");
        verdict.textContent = "🎨 Press and drag on the stage to paint neon trails.";
        status.textContent = "Mouse / touch mode — no camera needed.";
      } else {
        session.setKind(v === "pose" ? "pose" : "hand2");
        verdict.textContent = v === "pose"
          ? "🧍 Whole-body mode: step back, then press Start camera."
          : "✋ Hand mode: press Start camera and wave.";
        status.textContent = wasRunning
          ? "Mode changed — press Start camera to continue in the new mode."
          : status.textContent;
      }
      btns.sync();
    });
    var themeChips = chipRow(h,
      Object.keys(NEON_THEMES).map(function (k) { return [k, NEON_THEMES[k].label]; }),
      themeKey, function (v) { themeKey = v; });
    var fadeSlider = sliderField(h, "Trail length", 2, 30, 10, "",
      function (v) { fade = v / 100; });
    fadeSlider.label.textContent = "longer ⟵ ⟶ shorter";

    /* Mouse / touch painting — always available, camera or not. */
    function stagePoint(e) {
      var rect = stage.overlay.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) / rect.width * stage.overlay.width,
        y: (e.clientY - rect.top) / rect.height * stage.overlay.height
      };
    }
    stage.overlay.addEventListener("pointerdown", function (e) {
      mouseDown = true;
      mousePrev = stagePoint(e);
      try { stage.overlay.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (mode !== "mouse" && !session.hasStream()) {
        mode = "mouse"; modeChips.set("mouse");
        verdict.textContent = "🎨 Painting with mouse / touch. Start the camera for hand trails.";
      }
      e.preventDefault();
    });
    stage.overlay.addEventListener("pointermove", function (e) {
      if (!mouseDown) return;
      var p = stagePoint(e);
      hueShift = (hueShift + 2) % 360;
      prevTips.mouse = mousePrev;
      emitTrail("mouse", p.x, p.y, (theme().hues[0] + hueShift) % 360);
      mousePrev = p;
      if (!session.isRunning()) fadeTrailsSoft();
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ev) {
      stage.overlay.addEventListener(ev, function () {
        mouseDown = false; mousePrev = null; delete prevTips.mouse;
      });
    });
    /* In mouse-only mode there is no frame loop fading trails; fade a
       little on each move so old paint still melts away. */
    function fadeTrailsSoft() {
      var c = stage.drawing, ctx = trailCtx();
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0," + (fade * 0.35) + ")";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.restore();
    }

    /* Composite exactly the artwork: dark backdrop + dim mirrored
       video (if on) + trails + skeleton overlay. */
    function compose(target) {
      var W = stage.overlay.width, H = stage.overlay.height;
      var c = target || h.canvas(W, H);
      if (c.width !== W) c.width = W;
      if (c.height !== H) c.height = H;
      var ctx = c.getContext("2d");
      var grad = ctx.createRadialGradient(W / 2, 0, 10, W / 2, H / 2, W * 0.75);
      grad.addColorStop(0, "#1e293b");
      grad.addColorStop(1, "#05060f");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      if (session.hasStream() && stage.video.videoWidth) {
        ctx.save();
        ctx.globalAlpha = 0.38;
        ctx.translate(W, 0); ctx.scale(-1, 1);
        ctx.drawImage(stage.video, 0, 0, W, H);
        ctx.restore();
      }
      ctx.drawImage(stage.drawing, 0, 0);
      ctx.drawImage(stage.overlay, 0, 0);
      return c;
    }
    var snapBtn = bigBtn(h, "📸 Snapshot PNG", async function () {
      var blob = await h.canvasBlob(compose(), "image/png");
      h.download(blob, "neon-skeleton-trails.png");
      h.toast("Snapshot saved 📸");
    });
    var clearBtn = bigBtn(h, "🧹 Clear trails", function () {
      clearTrails();
      h.toast("Canvas cleared — paint something new!");
    }, "ghost");

    /* Short WebM recording of the composite canvas (max 10 s).
       Only ever starts from this button; the file downloads to the
       visitor's device and is never uploaded. */
    var recordBtn;
    function stopRecording(silent) {
      if (!recording) return;
      var rec = recording;
      recording = null;
      if (rec.raf) cancelAnimationFrame(rec.raf);
      if (rec.timer) clearTimeout(rec.timer);
      try { if (rec.recorder.state !== "inactive") rec.recorder.stop(); }
      catch (e) { /* already stopped */ }
      recordBtn.textContent = "⏺ Record 10s video";
      if (!silent) verdict.textContent = "⏹ Recording stopped — saving your video…";
    }
    recordBtn = bigBtn(h, "⏺ Record 10s video", function () {
      if (recording) { stopRecording(false); return; }
      if (typeof MediaRecorder === "undefined" ||
          !HTMLCanvasElement.prototype.captureStream)
        throw new Error("Video recording is not supported in this browser. " +
          "Snapshot PNG still works!");
      var canvas = compose();
      var stream = canvas.captureStream(30);
      var mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
        .filter(function (m) {
          try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; }
        })[0];
      if (!mime) throw new Error("WebM recording is not supported in this browser. " +
        "Snapshot PNG still works!");
      var recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4000000 });
      var chunks = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onstop = function () {
        stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* ignore */ } });
        if (!chunks.length) {
          verdict.textContent = "Recording came out empty — wave a little longer and retry.";
          return;
        }
        h.download(new Blob(chunks, { type: "video/webm" }), "neon-skeleton-trails.webm");
        verdict.textContent = "🎬 Video saved to your device (WebM, up to 10 seconds).";
        h.toast("Video saved 🎬");
      };
      recording = { recorder: recorder, chunks: chunks, raf: null, timer: null };
      recorder.start(250);
      recordBtn.textContent = "⏹ Stop recording";
      verdict.textContent = "⏺ Recording… paint something amazing! (stops itself at 10s)";
      (function pump() {
        if (!recording) return;
        if (!stage.wrap.isConnected) { stopRecording(true); return; }
        compose(canvas);
        recording.raf = requestAnimationFrame(pump);
      })();
      recording.timer = setTimeout(function () { stopRecording(false); }, 10000);
    }, "ghost");

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " Mouse / touch painting below still works."
      : "Press Start camera and wave your hands — fingertips paint neon " +
        "ribbons. Or just drag on the stage with mouse / touch.";
    btns.sync();

    root.append(
      h.note("Turn your hands (or whole body) into a neon light show: a " +
        "glowing skeleton with light trails streaming from your fingertips. " +
        "Pick a colour theme, snapshot the art, or record a 10-second clip."),
      sectionLabel(h, "Tracking mode"), modeChips.wrap,
      sectionLabel(h, "Colour theme"), themeChips.wrap,
      display, verdict,
      actionsWrap(h, btns.startBtn, btns.stopBtn, snapBtn, recordBtn, clearBtn),
      stage.wrap, status,
      fadeSlider.wrap,
      h.note("Recording note: Record captures only this tool's canvas " +
        "(dim video + neon art) for up to 10 seconds and downloads the " +
        "WebM straight to your device — nothing is uploaded, and nothing " +
        "records unless you press the button."),
      privacyNote(h, "hand/pose-tracking",
        " The only recording anywhere is the clip you explicitly start above.")
    );
  });

  /* ================= 4. Match the Pose ================= */
  R("match-the-pose", function (root, h) {
    var stage = makeStage(h, "Camera preview (mirrored) for pose matching. Video stays on this device.");
    stage.hint.textContent = "🧍 Step back so your arms fit in frame, then Start!";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var display = bigDisplay(h, "🎯 Match the Pose", 38);
    var verdict = subDisplay(h, "Copy the pose and hold it — score 80+ to pass the round!");
    var scoreBar = progressBar(h, "Pose match score");
    var stats = h.resultBox();
    var beeper = makeBeeper();

    /* Target silhouette guide (stick figure) on its own small canvas. */
    var guideCanvas = h.canvas(300, 360);
    guideCanvas.style.cssText = "width:150px;height:180px;display:block;margin:6px auto;" +
      "background:radial-gradient(120% 120% at 50% 0%,#1e293b 0%,#0b1020 70%);" +
      "border-radius:14px;border:2px solid rgba(167,139,250,.55)";
    guideCanvas.setAttribute("role", "img");
    function drawGuide(pose) {
      var ctx = guideCanvas.getContext("2d");
      var W = guideCanvas.width, H = guideCanvas.height;
      ctx.clearRect(0, 0, W, H);
      var cx = W / 2, cy = 118, unit = 52; /* shoulder width px */
      function pt(p) { return { x: cx + p[0] * unit, y: cy + p[1] * unit }; }
      var g = pose.guide;
      var shL = pt([-0.5, 0]), shR = pt([0.5, 0]);
      var hipL = pt([-0.32, 1.05]), hipR = pt([0.32, 1.05]);
      ctx.save();
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 9;
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (!REDUCED_MOTION) { ctx.shadowColor = "#22d3ee"; ctx.shadowBlur = 14; }
      function limb(a, b, c) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y);
        ctx.stroke();
      }
      limb(shL, pt(g.elL), pt(g.wrL));
      limb(shR, pt(g.elR), pt(g.wrR));
      limb(hipL, pt([(g.ankL[0] + -0.32) / 2, 1.85]), pt(g.ankL));
      limb(hipR, pt([(g.ankR[0] + 0.32) / 2, 1.85]), pt(g.ankR));
      ctx.beginPath(); ctx.moveTo(shL.x, shL.y); ctx.lineTo(shR.x, shR.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 1.05 * unit); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(hipL.x, hipL.y); ctx.lineTo(hipR.x, hipR.y); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fde68a";
      ctx.beginPath(); ctx.arc(cx, cy - 0.62 * unit, 0.34 * unit, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      [pt(g.wrL), pt(g.wrR)].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
      guideCanvas.setAttribute("aria-label", "Target pose silhouette: " + pose.name + ". " + pose.how);
    }

    var practicePose = POSES[0];
    var game = null;   /* { queue, round, total, results, roundStart, holdSince } */
    var lastScore = null, lastPaint = 0;

    function currentPose() {
      return game ? poseById(game.queue[game.round]) : practicePose;
    }
    function paintStats() {
      h.show(stats, h.statsRow([
        ["Mode", game ? "Round " + (game.round + 1) + " / " + game.queue.length : "Practice"],
        ["Match score", lastScore == null ? "—" : lastScore + " / 100"],
        ["Game score", game ? game.total : "—"],
        ["Passed", game ? game.results.filter(Boolean).length + " poses" : "—"]
      ]));
    }
    function setTarget(pose, announce) {
      drawGuide(pose);
      display.textContent = pose.emoji + " " + pose.name;
      verdict.textContent = announce || pose.how;
      scoreBar.set(0);
      lastScore = null;
      if (game) { game.roundStart = Date.now(); game.holdSince = null; }
      paintStats();
    }
    function finishGame() {
      var passed = game.results.filter(Boolean).length;
      var stars = passed >= 5 ? "⭐⭐⭐" : passed >= 4 ? "⭐⭐" : passed >= 2 ? "⭐" : "💪";
      display.textContent = stars + " Game over — " + game.total + " points!";
      verdict.textContent = "You matched " + passed + " of " + game.queue.length +
        " poses. " + (passed >= 4 ? "Pose master!" : "Play again and beat it!");
      showBadge(stage, stars);
      setTimeout(function () { showBadge(stage, ""); }, 2200);
      beeper.beep(784, 160);
      setTimeout(function () { beeper.beep(1047, 280); }, 190);
      game = null;
      selfCheckBtn.disabled = true;
      paintStats();
    }
    function passRound(score, selfChecked) {
      if (!game || game.transitioning) return;
      game.transitioning = true;
      var seconds = Math.max(1, Math.round((Date.now() - game.roundStart) / 1000));
      var points = selfChecked ? 50 : Math.max(20, score - Math.max(0, seconds - 6) * 2);
      game.total += points;
      game.results.push(true);
      verdict.textContent = "✅ Matched! +" + points + " points (" + seconds + "s)" +
        (selfChecked ? " — self-checked." : ".");
      showBadge(stage, "✅");
      beeper.beep(988, 200);
      setTimeout(function () { showBadge(stage, ""); }, 900);
      game.round++;
      if (game.round >= game.queue.length) { paintStats(); setTimeout(finishGame, 700); }
      else setTimeout(function () {
        if (game) { game.transitioning = false; setTarget(currentPose(),
          "Round " + (game.round + 1) + ": " + currentPose().how); }
      }, 1100);
      paintStats();
    }
    function onPoseFrame(lm) {
      var ctx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      ctx.clearRect(0, 0, W, H);
      var pose = currentPose();
      var m = lm ? poseMatch(lm, pose.id) : null;
      if (!lm || !m) {
        lastScore = null;
        scoreBar.set(0);
        verdict.textContent = "🫥 I need your head, shoulders and both arms in frame — step back a little.";
        if (game) game.holdSince = null;
        paintStatsSoon();
        return;
      }
      var good = m.score >= 80;
      drawSkeleton(ctx, lm, POSE_CONNECTIONS, W, H,
        good ? "rgba(74,222,128,0.95)" : m.score >= 55
          ? "rgba(251,191,36,0.95)" : "rgba(34,211,238,0.95)",
        clamp(W / 220, 3, 7), true);
      lastScore = m.score;
      scoreBar.set(m.score, good
        ? "linear-gradient(90deg,#4ade80,#22d3ee)"
        : "linear-gradient(90deg,#f59e0b,#facc15)");
      if (game) {
        if (good) {
          if (!game.holdSince) game.holdSince = Date.now();
          var held = Date.now() - game.holdSince;
          verdict.textContent = "🔥 " + m.score + "/100 — hold it… " +
            Math.max(0, Math.ceil((1500 - held) / 1000)) + "…";
          if (held >= 1500) { game.holdSince = null; passRound(m.score, false); }
        } else {
          game.holdSince = null;
          verdict.textContent = "Score " + m.score + "/100. " +
            (m.hint || "Nearly there — adjust a little!");
        }
      } else {
        verdict.textContent = good
          ? "🎉 " + m.score + "/100 — that's the pose! Try a 5-round game."
          : "Score " + m.score + "/100. " + (m.hint || "Nearly there!");
      }
      paintStatsSoon();
    }
    function paintStatsSoon() {
      var now = Date.now();
      if (now - lastPaint > 400) { lastPaint = now; paintStats(); }
    }
    var session = cameraSession(stage, "pose", {
      onFrame: onPoseFrame,
      onStatus: function (t) { status.textContent = t; },
      onError: function (msg) {
        status.textContent = msg + " The pose guide below still works — " +
          "practise the shapes and self-check rounds.";
        btns.sync();
      },
      onStop: function () {
        lastScore = null; scoreBar.set(0);
        stage.hint.style.display = "flex";
        status.textContent = "Camera stopped. Use the guide + self-check, or Start again.";
        paintStats(); btns.sync();
      },
      onGone: function () { /* navigated away */ }
    });
    var btns = sessionButtons(h, session);
    btns.startBtn.addEventListener("click", function () { beeper.unlock(); });

    var gameBtn = bigBtn(h, "🎮 Play 5 rounds", function () {
      beeper.unlock();
      var ids = POSES.map(function (p) { return p.id; });
      for (var i = ids.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var t = ids[i]; ids[i] = ids[j]; ids[j] = t;
      }
      game = { queue: ids.slice(0, 5), round: 0, total: 0, results: [],
               roundStart: Date.now(), holdSince: null };
      selfCheckBtn.disabled = false;
      setTarget(currentPose(),
        "Round 1 of 5: " + currentPose().how +
        (session.hasStream() ? " Hold 80+ to pass!" : " (Camera off — self-check when you've done it.)"));
      h.toast("Game on — match 5 poses!");
    });
    var skipBtn = bigBtn(h, "⏭ Skip pose", function () {
      if (!game) { h.toast("Start a 5-round game first.", true); return; }
      if (game.transitioning) return;
      game.results.push(false);
      game.round++;
      if (game.round >= game.queue.length) finishGame();
      else setTarget(currentPose(), "Skipped. Round " + (game.round + 1) + ": " + currentPose().how);
    }, "ghost");
    /* No-camera fallback: honest self-check. */
    var selfCheckBtn = bigBtn(h, "✋ I did it! (self-check)", function () {
      if (!game) { h.toast("Start a 5-round game first.", true); return; }
      if (session.isRunning()) {
        h.toast("Camera is scoring you — hold the pose to pass!", true);
        return;
      }
      passRound(50, true);
    }, "ghost");
    selfCheckBtn.disabled = true;

    /* Clickable pose guide (fallback + practice picker). */
    var guideRow = h.el("div");
    guideRow.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:10px 0";
    POSES.forEach(function (pose) {
      var b = bigBtn(h, pose.emoji + " " + pose.name, function () {
        if (game) { h.toast("Finish or skip the current round first.", true); return; }
        practicePose = pose;
        setTarget(pose, "Practice: " + pose.how);
      }, "ghost");
      guideRow.appendChild(b);
    });

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " Practise with the guide and self-check rounds below."
      : "Press Start camera, step back so your arms fit, then copy the " +
        "silhouette. Faster matches earn more points!";
    setTarget(practicePose);
    btns.sync();

    root.append(
      h.note("Copy the target pose and hold it while the camera scores your " +
        "match from body landmarks. Practise one pose, or play 5 rounds " +
        "against the clock. Scoring is approximate — good light and your " +
        "whole upper body in frame help most."),
      guideCanvas, display, verdict, scoreBar.wrap,
      actionsWrap(h, btns.startBtn, btns.stopBtn, gameBtn, skipBtn, selfCheckBtn),
      stage.wrap, status, stats,
      sectionLabel(h, "🤸 Pose guide — tap to practise"),
      guideRow,
      h.note("No camera? Tap a pose, copy the silhouette in real life, then " +
        "play 5 rounds with the honest self-check button (50 points a pose)."),
      privacyNote(h, "pose-tracking")
    );
  });

  /* ================= 5. Study Focus Tracker ================= */
  R("study-focus-tracker", function (root, h) {
    var stage = makeStage(h, "Camera preview (mirrored) for focus tracking. Video stays on this device.");
    stage.hint.textContent = "📚 Your study buddy will sit here";
    var status = h.note("");
    status.setAttribute("aria-live", "polite");
    var clock = bigDisplay(h, "25:00", 64);
    var verdict = subDisplay(h, "Pick a session length, then start. Camera optional but helpful.");
    var focusBar = progressBar(h, "Session progress");
    var stats = h.resultBox();
    var beeper = makeBeeper();
    var beepToggle = h.checkbox("🔔 Gentle nudge sound", false);
    beepToggle.wrap.style.cssText = "display:inline-flex;align-items:center;gap:10px;" +
      "min-height:52px;padding:6px 10px;cursor:pointer;font-size:16px;font-weight:600";
    beepToggle.input.style.cssText = "width:24px;height:24px;cursor:pointer";
    beepToggle.input.addEventListener("change", function () {
      if (beepToggle.input.checked) { beeper.unlock(); beeper.beep(880, 120); }
    });

    var minutes = 25;
    var phase = "idle";          /* idle | focus | break | done */
    var pausedPhase = null;
    var endsAt = 0, remaining = minutes * 60, timer = null;
    var tracker = makeDistractionTracker(4000, 3000);
    var manualDistractions = 0;
    var focusedSec = 0, trackedSec = 0, lastFrameAt = null;
    var lastState = null, sessionsDone = 0, totalFocusMin = 0;
    var lastPaint = 0;

    function distractions() { return tracker.count() + manualDistractions; }
    function focusPct() {
      return trackedSec > 5 ? Math.round(focusedSec / trackedSec * 100) : null;
    }
    function paint() {
      clock.textContent = phase === "done" ? "🎉 Done!" : fmtClock(remaining);
      var total = (phase === "break" ? 5 : minutes) * 60;
      focusBar.set(total ? (1 - remaining / total) * 100 : 0,
        phase === "break"
          ? "linear-gradient(90deg,#38bdf8,#818cf8)"
          : "linear-gradient(90deg,#4ade80,#22d3ee)");
      var pct = focusPct();
      h.show(stats, h.statsRow([
        ["Phase", phase === "focus" ? "📚 Focusing"
          : phase === "break" ? "☕ Break"
          : phase === "done" ? "🎉 Complete" : "Ready"],
        ["Facing screen", pct == null ? "— (camera off)" : pct + "%"],
        ["Distractions", distractions()],
        ["Sessions done", sessionsDone],
        ["Total focus", totalFocusMin + " min"]
      ]));
      startBtn.textContent = phase === "focus" || phase === "break"
        ? "⏸ Pause session"
        : (remaining < minutes * 60 && phase === "idle" ? "▶ Resume session"
           : "▶ Start focus session");
      distractBtn.disabled = phase !== "focus";
    }
    function stopTimer() {
      if (timer) { clearInterval(timer); timer = null; }
    }
    function summaryText() {
      var pct = focusPct();
      return "Session complete! 🎉 " + minutes + " minutes, " +
        distractions() + " distraction" + (distractions() === 1 ? "" : "s") +
        (pct == null ? " (camera was off, so no facing-screen estimate)."
                     : ", facing the screen about " + pct + "% of tracked time.") +
        " Take a 5-minute break — stand, stretch, look far away.";
    }
    function tick() {
      if (!stage.wrap.isConnected) { stopTimer(); return; }
      remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      if (remaining <= 0) {
        stopTimer();
        if (phase === "focus") {
          sessionsDone++;
          totalFocusMin += minutes;
          phase = "break";
          remaining = 5 * 60;
          endsAt = Date.now() + remaining * 1000;
          verdict.textContent = summaryText();
          beeper.beep(880, 200);
          setTimeout(function () { beeper.beep(1174, 300); }, 260);
          h.toast("Focus session complete — break time! ☕");
          timer = setInterval(tick, 250);
        } else if (phase === "break") {
          phase = "done";
          remaining = minutes * 60;
          verdict.textContent = "Break over — ready for another round? " +
            "Press Start when you are. 💪";
          beeper.beep(1047, 260);
        }
      }
      paint();
    }
    var startBtn = bigBtn(h, "▶ Start focus session", function () {
      beeper.unlock();
      if (phase === "focus" || phase === "break") {
        pausedPhase = phase;
        stopTimer();
        verdict.textContent = "⏸ Paused at " + fmtClock(remaining) +
          ". Press Resume when you're back.";
        phase = "idle";
        paint();
        return;
      }
      if (phase === "done" || remaining >= minutes * 60 || remaining <= 0) {
        remaining = minutes * 60;
        tracker.reset();
        manualDistractions = 0;
        focusedSec = 0; trackedSec = 0; lastFrameAt = null; lastState = null;
      }
      phase = pausedPhase === "break" ? "break" : "focus";
      pausedPhase = null;
      endsAt = Date.now() + remaining * 1000;
      stopTimer();
      timer = setInterval(tick, 250);
      verdict.textContent = phase === "break"
        ? "☕ Back to your break — relax those eyes."
        : session.isRunning()
        ? "📚 Focusing… I'll quietly note if you look away for a while."
        : "📚 Focusing (timer only). Start the camera for look-away tracking, " +
          "or tap “I got distracted” honestly.";
      paint();
    });
    var resetBtn = bigBtn(h, "↺ Reset", function () {
      stopTimer();
      phase = "idle"; pausedPhase = null;
      remaining = minutes * 60;
      tracker.reset();
      manualDistractions = 0;
      focusedSec = 0; trackedSec = 0; lastFrameAt = null; lastState = null;
      verdict.textContent = "Reset. Pick a length and start when ready.";
      paint();
    }, "ghost");
    var distractBtn = bigBtn(h, "🙈 I got distracted", function () {
      manualDistractions++;
      verdict.textContent = "Noted — no judgement. Back to it! 💪 (" +
        distractions() + " so far)";
      paint();
    }, "ghost");

    var lengthChips = chipRow(h, [
      [10, "⚡ 10 min"], [25, "🍅 25 min"], [45, "📖 45 min"], [60, "🏆 60 min"]
    ], minutes, function (v) {
      minutes = v;
      if (phase === "idle" || phase === "done") {
        remaining = minutes * 60;
        phase = "idle";
        paint();
      }
    });

    function onFaceFrame(lm) {
      var ctx = stage.overlay.getContext("2d");
      var W = stage.overlay.width, H = stage.overlay.height;
      ctx.clearRect(0, 0, W, H);
      var fs = focusState(lm);
      if (lm) drawFaceDots(ctx, lm, W, H,
        fs.state === "focused" ? "rgba(74,222,128,0.6)" : "rgba(251,191,36,0.7)");
      var now = Date.now();
      if (phase === "focus") {
        var dt = lastFrameAt ? Math.min(1, (now - lastFrameAt) / 1000) : 0;
        trackedSec += dt;
        if (fs.state === "focused") focusedSec += dt;
        var ev = tracker.update(fs.state, now);
        if (ev.distracted) {
          verdict.textContent = "👀 Looked away a while — distraction #" +
            distractions() + " noted. Eyes back, you've got this!";
          if (beepToggle.input.checked) beeper.beep(660, 180);
        } else if (fs.state === "focused" && lastState !== "focused") {
          verdict.textContent = "📚 Welcome back — focusing.";
        } else if (fs.state === "away" && lastState !== "away") {
          verdict.textContent = "🫥 I can't see your face — still studying?";
        } else if (fs.state === "looking-away" && lastState === "focused") {
          verdict.textContent = "👀 Looking away… (brief glances don't count)";
        }
      }
      lastState = fs.state;
      lastFrameAt = now;
      if (now - lastPaint > 600) { lastPaint = now; paint(); }
    }
    var session = cameraSession(stage, "face", {
      onFrame: onFaceFrame,
      onStatus: function (t) { status.textContent = t; },
      onError: function (msg) {
        status.textContent = msg + " The pomodoro timer below works without a camera.";
        lastFrameAt = null;
        btns.sync(); paint();
      },
      onStop: function () {
        lastFrameAt = null; lastState = null;
        stage.hint.style.display = "flex";
        status.textContent = "Camera stopped. Timer keeps running — tap " +
          "“I got distracted” to log distractions manually.";
        btns.sync(); paint();
      },
      onGone: function () { stopTimer(); }
    });
    var btns = sessionButtons(h, session);

    var unavailable = cameraUnavailableReason();
    status.textContent = unavailable
      ? "⚠️ " + unavailable + " The pomodoro timer below works without a camera."
      : "Optional but helpful: Start camera so the tracker can notice " +
        "look-aways. Then start your focus session.";
    paint();
    btns.sync();

    root.append(
      h.note("A pomodoro-style study timer with a gentle camera buddy: it " +
        "notices when your face leaves or turns away for several seconds " +
        "and counts it as a distraction. Honest label: it estimates head " +
        "direction only — it cannot tell whether you are truly " +
        "concentrating, and brief glances never count."),
      sectionLabel(h, "Session length"), lengthChips.wrap,
      clock, verdict, focusBar.wrap,
      actionsWrap(h, startBtn, resetBtn, distractBtn),
      actionsWrap(h, btns.startBtn, btns.stopBtn, beepToggle.wrap),
      stage.wrap, status, stats,
      h.note("No camera? The timer, break cycle and the honest “I got " +
        "distracted” button work on their own. Tip: phone face-down, " +
        "water nearby, one clear goal per session."),
      privacyNote(h, "face-tracking")
    );
  });
})();
