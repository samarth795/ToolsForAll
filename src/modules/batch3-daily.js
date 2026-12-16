(function () {
  "use strict";
  var R = window.TFA.register;

  /* ================= Metronome =================
     Scheduling: the standard WebAudio lookahead pattern. A 25 ms timer only
     *schedules* clicks up to 0.12 s ahead on the audio clock
     (ctx.currentTime), so the audible tempo does not drift with timer jitter
     the way a plain setInterval click would. A requestAnimationFrame loop
     lights the beat dots from the same queue of scheduled beats. */
  R("metronome", function (root, h) {
    var bpm = 120, beatsPerBar = 4, playing = false;
    var ctx = null, timerId = null, rafId = null;
    var currentBeat = 0, nextNoteTime = 0, drawQueue = [];
    var taps = [];

    var bpmNumber = h.input("number", "120");
    bpmNumber.min = "30"; bpmNumber.max = "240"; bpmNumber.step = "1";
    bpmNumber.setAttribute("aria-label", "Tempo in beats per minute");
    var bpmRange = h.range(30, 240, 120, 1);
    bpmRange.setAttribute("aria-label", "Tempo slider");
    bpmRange.style.cssText = "width:100%;min-height:44px";
    var beatsSel = h.select(
      [["1", "1 beat per bar (no accent pattern)"], ["2", "2 beats per bar"], ["3", "3 beats per bar (waltz)"],
       ["4", "4 beats per bar (most songs)"], ["5", "5 beats per bar"], ["6", "6 beats per bar"],
       ["7", "7 beats per bar"], ["8", "8 beats per bar"]], "4");
    var tempoLabel = h.note("");
    var dotsBox = h.el("div");
    dotsBox.style.cssText = "display:flex;gap:12px;justify-content:center;align-items:center;flex-wrap:wrap;margin:18px 0;min-height:44px";
    var beatLabel = h.el("div");
    beatLabel.style.cssText = "text-align:center;font-size:18px;font-weight:600;min-height:26px";
    beatLabel.textContent = "Press Start to begin";

    function tempoName(v) {
      if (v < 45) return "Grave — very slow";
      if (v < 60) return "Largo — slow and broad";
      if (v < 76) return "Adagio — slow";
      if (v < 108) return "Andante — walking pace";
      if (v < 120) return "Moderato — moderate";
      if (v < 156) return "Allegro — fast and bright";
      if (v < 176) return "Vivace — lively";
      if (v < 200) return "Presto — very fast";
      return "Prestissimo — extremely fast";
    }
    function renderTempoLabel() {
      tempoLabel.textContent = bpm + " BPM · " + tempoName(bpm) + " · one beat every " +
        h.fmtNum(60 / bpm) + " seconds";
    }
    function buildDots() {
      dotsBox.innerHTML = "";
      for (var i = 0; i < beatsPerBar; i++) {
        var dot = h.el("div", null, h.esc(String(i + 1)));
        dot.setAttribute("data-beat", String(i));
        dot.style.cssText = "width:" + (i === 0 && beatsPerBar > 1 ? "44px" : "38px") +
          ";height:" + (i === 0 && beatsPerBar > 1 ? "44px" : "38px") +
          ";border-radius:50%;border:2px solid rgba(128,128,128,.55);display:flex;align-items:center;" +
          "justify-content:center;font-weight:700;font-size:15px;transition:background .07s,transform .07s;user-select:none";
        dotsBox.appendChild(dot);
      }
    }
    function paintBeat(beat) {
      var dots = dotsBox.children;
      for (var i = 0; i < dots.length; i++) {
        var active = i === beat;
        dots[i].style.background = active ? (i === 0 && beatsPerBar > 1 ? "#dc2626" : "#2563eb") : "";
        dots[i].style.color = active ? "#fff" : "inherit";
        dots[i].style.transform = active ? "scale(1.18)" : "";
      }
      beatLabel.textContent = "Beat " + (beat + 1) + " of " + beatsPerBar + (beat === 0 && beatsPerBar > 1 ? " (accent)" : "");
    }
    function clearDots() {
      var dots = dotsBox.children;
      for (var i = 0; i < dots.length; i++) {
        dots[i].style.background = ""; dots[i].style.color = "inherit"; dots[i].style.transform = "";
      }
    }
    function setBpm(value, fromTap) {
      var v = Math.round(Number(value));
      if (isNaN(v)) return;
      bpm = Math.min(240, Math.max(30, v));
      bpmNumber.value = bpm;
      bpmRange.value = bpm;
      renderTempoLabel();
      if (fromTap) h.toast("Tap tempo: " + bpm + " BPM");
    }

    function scheduleClick(beat, time) {
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      var accent = beat === 0 && beatsPerBar > 1;
      osc.type = "sine";
      osc.frequency.value = accent ? 1568 : 1046; /* G6 accent, C6 normal */
      gain.gain.setValueAtTime(accent ? 0.6 : 0.4, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.06);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(time); osc.stop(time + 0.07);
      drawQueue.push({ beat: beat, time: time });
    }
    function scheduler() {
      while (nextNoteTime < ctx.currentTime + 0.12) {
        scheduleClick(currentBeat, nextNoteTime);
        nextNoteTime += 60 / bpm; /* reads current BPM, so slider changes apply within ~0.1 s */
        currentBeat = (currentBeat + 1) % beatsPerBar;
      }
    }
    function drawLoop() {
      if (!playing) return;
      var now = ctx.currentTime, due = null;
      while (drawQueue.length && drawQueue[0].time <= now) due = drawQueue.shift();
      if (due) paintBeat(due.beat);
      rafId = requestAnimationFrame(drawLoop);
    }

    var startBtn, stopBtn;
    function start() {
      if (playing) return Promise.resolve();
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("This browser does not support WebAudio, so the metronome cannot play. Try Chrome, Edge, Firefox or Safari.");
      ctx = new AC();
      return ctx.resume().then(function () {
        playing = true;
        currentBeat = 0; drawQueue = [];
        nextNoteTime = ctx.currentTime + 0.06;
        scheduler();
        timerId = setInterval(scheduler, 25);
        rafId = requestAnimationFrame(drawLoop);
        startBtn.disabled = true; stopBtn.disabled = false;
        beatLabel.textContent = "Playing…";
      }).catch(function (e) {
        if (ctx) { ctx.close().catch(function () {}); ctx = null; }
        throw new Error("Could not start audio" + (e && e.message ? ": " + e.message : ".") + " Tap Start again.");
      });
    }
    function stop() {
      playing = false;
      if (timerId) clearInterval(timerId);
      timerId = null;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
      drawQueue = [];
      if (ctx) { ctx.close().catch(function () {}); ctx = null; }
      startBtn.disabled = false; stopBtn.disabled = true;
      clearDots();
      beatLabel.textContent = "Stopped — press Start to play again";
    }
    startBtn = h.btn("▶ Start", start);
    stopBtn = h.btn("⏹ Stop", stop, "ghost");
    stopBtn.disabled = true;
    [startBtn, stopBtn].forEach(function (b) { b.style.minHeight = "48px"; b.style.fontSize = "17px"; });

    var tapBtn = h.btn("👆 Tap tempo", function () {
      var now = performance.now();
      if (taps.length && now - taps[taps.length - 1] > 2000) taps = []; /* pause = start a fresh measurement */
      taps.push(now);
      taps = taps.slice(-6);
      if (taps.length >= 2) {
        var intervals = [];
        for (var i = 1; i < taps.length; i++) intervals.push(taps[i] - taps[i - 1]);
        var avg = intervals.reduce(function (a, b) { return a + b; }, 0) / intervals.length;
        setBpm(60000 / avg, taps.length >= 4);
      } else {
        h.toast("Keep tapping in time with the beat…");
      }
    }, "ghost");
    tapBtn.style.minHeight = "48px"; tapBtn.style.fontSize = "17px";

    bpmRange.addEventListener("input", function () { setBpm(bpmRange.value); });
    bpmNumber.addEventListener("input", function () {
      if (bpmNumber.value.trim() === "") return;
      var v = Number(bpmNumber.value);
      if (!isNaN(v) && v >= 30 && v <= 240) { bpm = Math.round(v); bpmRange.value = bpm; renderTempoLabel(); }
    });
    bpmNumber.addEventListener("change", function () { setBpm(bpmNumber.value); });
    beatsSel.addEventListener("change", function () {
      beatsPerBar = parseInt(beatsSel.value, 10) || 4;
      currentBeat = currentBeat % beatsPerBar;
      drawQueue = drawQueue.filter(function (q) { return q.beat < beatsPerBar; });
      buildDots();
      if (!playing) beatLabel.textContent = "Press Start to begin";
    });

    var nudgeRow = h.actions(
      h.btn("−5", function () { setBpm(bpm - 5); }, "ghost"),
      h.btn("−1", function () { setBpm(bpm - 1); }, "ghost"),
      h.btn("+1", function () { setBpm(bpm + 1); }, "ghost"),
      h.btn("+5", function () { setBpm(bpm + 5); }, "ghost")
    );
    root.append(
      h.row(h.field("Tempo (BPM)", bpmNumber, "30–240 beats per minute"), h.field("Beats per bar", beatsSel)),
      bpmRange,
      tempoLabel,
      dotsBox,
      beatLabel,
      h.actions(startBtn, stopBtn, tapBtn),
      nudgeRow,
      h.note("Beat 1 of each bar is accented (higher, louder click and a red dot). Drag the slider or type a tempo while it plays — the change applies almost immediately. " +
        "Tap tempo: tap the button in time with a song (at least 4 taps for a steady reading) and the BPM is set for you. " +
        "Clicks are scheduled on the audio clock slightly ahead of time, so the tempo stays steady instead of drifting like a simple timer. Press Stop before leaving the page.")
    );
    buildDots();
    renderTempoLabel();
  });
})();
