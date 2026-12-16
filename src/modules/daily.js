(function () {
  "use strict";
  var R = window.TFA.register;
  function randInt(max) { var a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max; }
  function beep(times) {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      for (var i = 0; i < (times || 3); i++) {
        (function (i) {
          var o = ctx.createOscillator(), g = ctx.createGain();
          o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
          var t = ctx.currentTime + i * 0.35;
          g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
          o.start(t); o.stop(t + 0.32);
        })(i);
      }
    } catch (e) { /* audio unavailable */ }
  }
  function fmtClock(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
    function p(n) { return String(n).padStart(2, "0"); }
    return (hh ? p(hh) + ":" : "") + p(mm) + ":" + p(ss);
  }
  function bigDisplay(h, text) {
    var d = h.el("div", "big-display", h.esc(text)); return d;
  }

  /* ---------- Pomodoro ---------- */
  R("pomodoro", function (root, h) {
    var workIn = h.input("number", "25"); workIn.min = 1; workIn.max = 180;
    var breakIn = h.input("number", "5"); breakIn.min = 1; breakIn.max = 60;
    var longIn = h.input("number", "15"); longIn.min = 1; longIn.max = 60;
    var display = bigDisplay(h, "25:00"), status = h.note("Ready — press Start to focus.");
    var phase = "work", cycle = 0, remaining = 25 * 60000, endAt = 0, timer = null, running = false;
    function phaseMs() { return (phase === "work" ? +workIn.value : phase === "long" ? +longIn.value : +breakIn.value) * 60000; }
    function label() { return phase === "work" ? "🍅 Focus" : phase === "long" ? "🌴 Long break" : "☕ Break"; }
    function render() { display.textContent = fmtClock(remaining); status.textContent = label() + " · Completed focus sessions: " + cycle + (running ? " · running…" : " · paused"); }
    function tick() {
      remaining = endAt - Date.now();
      if (remaining <= 0) {
        beep(3);
        if (phase === "work") { cycle++; phase = cycle % 4 === 0 ? "long" : "break"; }
        else phase = "work";
        remaining = phaseMs(); endAt = Date.now() + remaining;
        h.toast(label() + " time!");
      }
      render();
    }
    function startPause() {
      if (running) { clearInterval(timer); running = false; remaining = Math.max(0, endAt - Date.now()); }
      else { if (remaining <= 0) remaining = phaseMs(); endAt = Date.now() + remaining; timer = setInterval(tick, 250); running = true; }
      render();
    }
    function reset() { clearInterval(timer); running = false; phase = "work"; cycle = 0; remaining = phaseMs(); render(); }
    root.append(h.row(h.field("Focus (min)", workIn), h.field("Break (min)", breakIn), h.field("Long break (min)", longIn)),
      display, status,
      h.actions(h.btn("▶ Start / Pause", startPause), h.btn("Reset", reset, "ghost"),
        h.btn("Skip phase", function () { remaining = 0; if (running) { endAt = Date.now(); tick(); } else { if (phase === "work") { cycle++; phase = cycle % 4 === 0 ? "long" : "break"; } else phase = "work"; remaining = phaseMs(); render(); } }, "ghost")),
      h.note("Classic Pomodoro: 25 min focus, 5 min break, longer break after 4 sessions. A beep sounds at each switch — keep this tab open."));
    [workIn, breakIn, longIn].forEach(function (i) { i.addEventListener("change", function () { if (!running) { remaining = phaseMs(); render(); } }); });
    render();
  });

  /* ---------- Stopwatch ---------- */
  R("stopwatch", function (root, h) {
    var display = bigDisplay(h, "00:00.0"), lapsBox = h.resultBox();
    var startAt = 0, elapsed = 0, timer = null, running = false, laps = [];
    function fmt(ms) {
      var s = ms / 1000, mm = Math.floor(s / 60), ss = Math.floor(s % 60), tenth = Math.floor(ms % 1000 / 100);
      return String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0") + "." + tenth;
    }
    function render() { display.textContent = fmt(elapsed + (running ? Date.now() - startAt : 0)); }
    function renderLaps() {
      if (!laps.length) { lapsBox.hidden = true; return; }
      h.show(lapsBox, h.table(["Lap", "Lap time", "Total"], laps.map(function (l, i) {
        return [i + 1, fmt(l - (laps[i - 1] || 0)), fmt(l)];
      }).reverse()));
    }
    root.append(display, h.actions(
      h.btn("▶ Start / Pause", function () {
        if (running) { elapsed += Date.now() - startAt; clearInterval(timer); running = false; }
        else { startAt = Date.now(); timer = setInterval(render, 50); running = true; }
        render();
      }),
      h.btn("Lap", function () { laps.push(elapsed + (running ? Date.now() - startAt : 0)); renderLaps(); }, "ghost"),
      h.btn("Reset", function () { clearInterval(timer); running = false; elapsed = 0; laps = []; render(); renderLaps(); }, "ghost")
    ), lapsBox);
    render();
  });

  /* ---------- Countdown ---------- */
  R("countdown-timer", function (root, h) {
    var mins = h.input("number", "10"); mins.min = 0; mins.step = "any";
    var secs = h.input("number", "0"); secs.min = 0; secs.max = 59;
    var display = bigDisplay(h, "10:00"), status = h.note("Set a time and press Start.");
    var remaining = 600000, endAt = 0, timer = null, running = false;
    function setFromInputs() { remaining = ((+mins.value || 0) * 60 + (+secs.value || 0)) * 1000; }
    function render() { display.textContent = fmtClock(remaining); }
    function tick() {
      remaining = endAt - Date.now();
      if (remaining <= 0) {
        remaining = 0; clearInterval(timer); running = false; beep(5);
        status.textContent = "⏰ Time's up!"; h.toast("⏰ Countdown finished!");
      }
      render();
    }
    root.append(h.row(h.field("Minutes", mins), h.field("Seconds", secs)), display, status,
      h.actions(
        h.btn("▶ Start / Pause", function () {
          if (running) { clearInterval(timer); running = false; remaining = Math.max(0, endAt - Date.now()); status.textContent = "Paused."; }
          else {
            if (remaining <= 0) setFromInputs();
            if (remaining <= 0) throw new Error("Set a countdown longer than 0 seconds.");
            endAt = Date.now() + remaining; timer = setInterval(tick, 200); running = true; status.textContent = "Counting down…";
          }
          render();
        }),
        h.btn("Reset", function () { clearInterval(timer); running = false; setFromInputs(); status.textContent = "Ready."; render(); }, "ghost"),
        h.btn("+1 min", function () { remaining += 60000; if (running) endAt += 60000; render(); }, "ghost")
      ),
      h.note("A beep sounds when time is up. Keep this tab open — browsers may throttle timers in background tabs."));
    [mins, secs].forEach(function (i) { i.addEventListener("change", function () { if (!running) { setFromInputs(); render(); } }); });
    render();
  });

  /* ---------- To-do ---------- */
  R("todo-list", function (root, h) {
    var KEY = "tfa-todo";
    var input = h.input("text", "", "Add a task and press Enter…");
    var listEl = h.el("div"), stats = h.note("");
    var tasks = [];
    try { tasks = JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { tasks = []; }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(tasks)); } catch (e) { /* private mode */ } }
    function render() {
      listEl.innerHTML = "";
      if (!tasks.length) listEl.appendChild(h.note("No tasks yet — add your first one above. 🎉"));
      tasks.forEach(function (t, i) {
        var cb = h.checkbox("", t.done);
        var label = h.el("span", null, h.esc(t.text));
        if (t.done) label.style.textDecoration = "line-through";
        label.style.flex = "1";
        cb.input.addEventListener("change", function () { t.done = cb.input.checked; save(); render(); });
        var del = h.btn("✕", function () { tasks.splice(i, 1); save(); render(); }, "ghost");
        var r = h.row(cb.wrap, label, del); r.style.alignItems = "center";
        listEl.appendChild(r);
      });
      var done = tasks.filter(function (t) { return t.done; }).length;
      stats.textContent = tasks.length ? done + " of " + tasks.length + " done" : "";
    }
    function add() {
      var v = input.value.trim(); if (!v) throw new Error("Type a task first.");
      tasks.push({ text: v, done: false }); input.value = ""; save(); render();
    }
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { try { add(); } catch (err) { h.toast(err.message, true); } } });
    root.append(h.row(h.field("New task", input)), h.actions(h.btn("Add task", add),
      h.btn("Clear completed", function () { tasks = tasks.filter(function (t) { return !t.done; }); save(); render(); }, "ghost")),
      stats, listEl, h.note("Saved automatically in this browser (localStorage) — your list is here when you come back."));
    render();
  });

  /* ---------- Notepad ---------- */
  R("notepad", function (root, h) {
    var KEY = "tfa-notepad";
    var ta = h.textarea("Start typing… your notes save automatically in this browser.", 16);
    try { ta.value = localStorage.getItem(KEY) || ""; } catch (e) { ta.value = ""; }
    var stats = h.note("");
    function render() {
      var words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
      stats.textContent = words + " words · " + ta.value.length + " characters · saved locally";
    }
    ta.addEventListener("input", function () {
      try { localStorage.setItem(KEY, ta.value); } catch (e) { /* private mode */ }
      render();
    });
    root.append(ta, stats, h.actions(
      h.btn("Download .txt", function () { h.downloadText(ta.value, "notes.txt"); }),
      h.copyBtn(function () { return ta.value; }, "Copy all"),
      h.btn("Clear", function () { ta.value = ""; try { localStorage.removeItem(KEY); } catch (e) {} render(); }, "ghost")
    ), h.note("Notes live only in this browser's local storage — clearing browser data deletes them, so download anything important."));
    render();
  });

  /* ---------- Time zones ---------- */
  var ZONES = ["Asia/Kolkata", "UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Moscow", "Africa/Cairo", "Africa/Lagos", "Asia/Dubai", "Asia/Karachi", "Asia/Dhaka", "Asia/Bangkok", "Asia/Singapore", "Asia/Shanghai", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland"];
  function zoneOptions() { return ZONES.map(function (z) { return [z, z.replace(/_/g, " ")]; }); }
  function fmtInZone(date, zone) {
    return new Intl.DateTimeFormat("en-IN", { timeZone: zone, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }).format(date);
  }
  R("timezone-converter", function (root, h) {
    var now = new Date();
    var dt = h.input("datetime-local", new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
    var from = h.select(zoneOptions(), "Asia/Kolkata"), to = h.select(zoneOptions(), "America/New_York");
    var out = h.resultBox();
    function update() {
      if (!dt.value) { out.hidden = true; return; }
      // Interpret the entered wall-clock time as being in the "from" zone:
      // find UTC instant whose formatting in `from` matches the input.
      var target = dt.value; // YYYY-MM-DDTHH:mm
      var guess = new Date(target + ":00Z").getTime();
      for (var i = 0; i < 3; i++) {
        var parts = new Intl.DateTimeFormat("en-CA", { timeZone: from.value, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(guess));
        var m = {}; parts.forEach(function (p) { m[p.type] = p.value; });
        var shown = m.year + "-" + m.month + "-" + m.day + "T" + (m.hour === "24" ? "00" : m.hour) + ":" + m.minute;
        var diff = new Date(target + ":00Z").getTime() - new Date(shown + ":00Z").getTime();
        if (!diff) break;
        guess += diff;
      }
      var instant = new Date(guess);
      h.show(out, h.table(["Zone", "Time"], [
        [from.value.replace(/_/g, " "), fmtInZone(instant, from.value)],
        [to.value.replace(/_/g, " "), fmtInZone(instant, to.value)],
        ["UTC", fmtInZone(instant, "UTC")],
        ["Your device", instant.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })]
      ]));
    }
    root.append(h.field("Date & time", dt), h.row(h.field("From zone", from), h.field("To zone", to)),
      h.actions(h.btn("Use current time", function () {
        var n = new Date(); dt.value = new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 16); update();
      }, "ghost")), out);
    [dt, from, to].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    update();
  });

  R("world-clock", function (root, h) {
    var cities = [["Mumbai / Delhi", "Asia/Kolkata"], ["Dubai", "Asia/Dubai"], ["London", "Europe/London"], ["Paris / Berlin", "Europe/Paris"],
      ["New York", "America/New_York"], ["Chicago", "America/Chicago"], ["Los Angeles", "America/Los_Angeles"], ["São Paulo", "America/Sao_Paulo"],
      ["Singapore", "Asia/Singapore"], ["Shanghai", "Asia/Shanghai"], ["Tokyo", "Asia/Tokyo"], ["Sydney", "Australia/Sydney"], ["Auckland", "Pacific/Auckland"], ["UTC", "UTC"]];
    var out = h.resultBox();
    function render() {
      var now = new Date();
      h.show(out, h.table(["City", "Time now", "Date"], cities.map(function (c) {
        return [c[0],
          new Intl.DateTimeFormat("en-IN", { timeZone: c[1], hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true }).format(now),
          new Intl.DateTimeFormat("en-IN", { timeZone: c[1], weekday: "short", day: "numeric", month: "short" }).format(now)];
      })));
    }
    root.append(out, h.note("Updates every second using your device clock and the IANA time-zone database (daylight saving handled automatically)."));
    render();
    var timer = setInterval(function () { if (!document.body.contains(out)) { clearInterval(timer); return; } render(); }, 1000);
  });

  /* ---------- Spin wheel ---------- */
  R("spin-wheel", function (root, h) {
    var names = h.textarea("One name per line…", 6);
    names.value = "Aarav\nPriya\nRahul\nSneha\nVikram\nAnanya";
    var canvas = h.canvas(440, 440); canvas.style.maxWidth = "100%"; canvas.style.display = "block"; canvas.style.margin = "0 auto";
    var out = h.resultBox();
    var COLORS = ["#4f46e5", "#db2777", "#059669", "#d97706", "#0284c7", "#7c3aed", "#dc2626", "#0d9488", "#ca8a04", "#9333ea"];
    var angle = 0, spinning = false;
    function entries() { return names.value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean); }
    function draw() {
      var list = entries(), x = canvas.getContext("2d"), cx = 220, cy = 220, r = 205;
      x.clearRect(0, 0, 440, 440);
      if (!list.length) { x.fillStyle = "#888"; x.font = "18px Arial"; x.textAlign = "center"; x.fillText("Add names to build the wheel", cx, cy); return; }
      var slice = Math.PI * 2 / list.length;
      list.forEach(function (name, i) {
        var a0 = angle + i * slice;
        x.beginPath(); x.moveTo(cx, cy); x.arc(cx, cy, r, a0, a0 + slice); x.closePath();
        x.fillStyle = COLORS[i % COLORS.length]; x.fill();
        x.strokeStyle = "#fff"; x.lineWidth = 2; x.stroke();
        x.save(); x.translate(cx, cy); x.rotate(a0 + slice / 2);
        x.fillStyle = "#fff"; x.font = "bold 16px Arial"; x.textAlign = "right";
        x.fillText(name.slice(0, 18), r - 14, 6); x.restore();
      });
      x.beginPath(); x.arc(cx, cy, 34, 0, Math.PI * 2); x.fillStyle = "#fff"; x.fill();
      x.fillStyle = "#1a1a2e"; x.font = "bold 15px Arial"; x.textAlign = "center"; x.fillText("SPIN", cx, cy + 5);
      // pointer at top
      x.beginPath(); x.moveTo(cx - 14, 2); x.lineTo(cx + 14, 2); x.lineTo(cx, 34); x.closePath();
      x.fillStyle = "#1a1a2e"; x.fill();
    }
    function spin() {
      var list = entries();
      if (list.length < 2) throw new Error("Add at least 2 names (one per line).");
      if (spinning) return;
      spinning = true; out.hidden = true;
      var target = angle + Math.PI * 2 * (5 + randInt(4)) + (randInt(3600) / 3600) * Math.PI * 2;
      var start = angle, t0 = performance.now(), dur = 4200;
      function frame(t) {
        var p = Math.min(1, (t - t0) / dur), ease = 1 - Math.pow(1 - p, 3);
        angle = start + (target - start) * ease; draw();
        if (p < 1) requestAnimationFrame(frame);
        else {
          spinning = false;
          var slice = Math.PI * 2 / list.length;
          var pointer = ((Math.PI * 1.5 - angle) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          var winner = list[Math.floor(pointer / slice) % list.length];
          h.show(out, "<p style='font-size:24px;text-align:center'>🎉 Winner: <strong>" + h.esc(winner) + "</strong></p>");
          beep(2);
        }
      }
      requestAnimationFrame(frame);
    }
    root.append(h.field("Names / options (one per line)", names), canvas,
      h.actions(h.btn("🎡 Spin the wheel", spin)), out);
    names.addEventListener("input", draw);
    draw();
  });

  /* ---------- Coin flip ---------- */
  R("coin-flip", function (root, h) {
    var display = bigDisplay(h, "🪙"); var out = h.resultBox();
    var heads = 0, tails = 0;
    function flip() {
      var isHeads = randInt(2) === 0;
      display.textContent = "…";
      setTimeout(function () {
        display.textContent = isHeads ? "👑 Heads" : "🪙 Tails";
        if (isHeads) heads++; else tails++;
        h.show(out, h.statsRow([["Heads", heads], ["Tails", tails], ["Total flips", heads + tails],
          ["Heads %", Math.round(heads / (heads + tails) * 100) + "%"]]));
      }, 350);
    }
    root.append(display, h.actions(h.btn("Flip coin", flip),
      h.btn("Reset score", function () { heads = 0; tails = 0; out.hidden = true; display.textContent = "🪙"; }, "ghost")), out,
      h.note("Uses crypto-grade randomness — a fair 50/50 every flip."));
  });

  /* ---------- Dice ---------- */
  R("dice-roller", function (root, h) {
    var count = h.select([[1, "1 die"], [2, "2 dice"], [3, "3 dice"], [4, "4 dice"], [5, "5 dice"], [6, "6 dice"]], 2);
    var sides = h.select([[4, "d4"], [6, "d6 (standard)"], [8, "d8"], [10, "d10"], [12, "d12"], [20, "d20"], [100, "d100"]], 6);
    var display = bigDisplay(h, "🎲"); var out = h.resultBox();
    var FACES = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
    function roll() {
      var n = +count.value, s = +sides.value, rolls = [];
      for (var i = 0; i < n; i++) rolls.push(randInt(s) + 1);
      display.textContent = s === 6 ? rolls.map(function (r) { return FACES[r]; }).join(" ") : rolls.join(" · ");
      h.show(out, h.statsRow([["Rolls", rolls.join(", ")], ["Total", rolls.reduce(function (a, b) { return a + b; }, 0)],
        ["Highest", Math.max.apply(null, rolls)], ["Lowest", Math.min.apply(null, rolls)]]));
    }
    root.append(h.row(h.field("Dice", count), h.field("Sides", sides)), display,
      h.actions(h.btn("🎲 Roll dice", roll)), out);
    roll();
  });

  /* ---------- Team generator ---------- */
  R("team-generator", function (root, h) {
    var names = h.textarea("One player per line…", 8);
    names.value = "Aarav\nPriya\nRahul\nSneha\nVikram\nAnanya\nArjun\nKavita\nRohan\nMeera\nKaran\nDivya";
    var teams = h.input("number", "2"); teams.min = 2; teams.max = 20;
    var out = h.resultBox(); var lastText = "";
    function gen() {
      var list = names.value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
      var n = parseInt(teams.value, 10);
      if (list.length < 2) throw new Error("Add at least 2 players, one per line.");
      if (!(n >= 2) || n > list.length) throw new Error("Number of teams must be between 2 and " + list.length + ".");
      for (var i = list.length - 1; i > 0; i--) { var j = randInt(i + 1), t = list[i]; list[i] = list[j]; list[j] = t; }
      var groups = Array.from({ length: n }, function () { return []; });
      list.forEach(function (name, i) { groups[i % n].push(name); });
      lastText = groups.map(function (g, i) { return "Team " + (i + 1) + ": " + g.join(", "); }).join("\n");
      h.show(out, h.table(["Team", "Players (" + list.length + " total)"], groups.map(function (g, i) {
        return ["Team " + (i + 1) + " (" + g.length + ")", g.join(", ")];
      })));
    }
    root.append(h.field("Players (one per line)", names), h.field("Number of teams", teams),
      h.actions(h.btn("Generate teams", gen), h.copyBtn(function () { if (!lastText) throw new Error("Generate teams first."); return lastText; }, "Copy teams")), out,
      h.note("Players are shuffled with crypto-grade randomness and dealt evenly, so team sizes differ by at most one."));
    gen();
  });

  /* ---------- Random number ---------- */
  R("random-number", function (root, h) {
    var min = h.input("number", "1"), max = h.input("number", "100"), count = h.input("number", "1");
    count.min = 1; count.max = 1000;
    var unique = h.checkbox("Unique numbers (no repeats)", false);
    var display = bigDisplay(h, "?"); var out = h.resultBox(); var last = "";
    function gen() {
      var lo = Math.ceil(+min.value), hi = Math.floor(+max.value), n = Math.min(1000, Math.max(1, parseInt(count.value, 10) || 1));
      if (isNaN(lo) || isNaN(hi)) throw new Error("Enter valid minimum and maximum numbers.");
      if (hi < lo) throw new Error("Maximum must be greater than or equal to minimum.");
      var range = hi - lo + 1;
      if (unique.input.checked && n > range) throw new Error("Cannot pick " + n + " unique numbers from a range of " + range + ".");
      var results = [], seen = {};
      while (results.length < n) {
        var v = lo + randInt(range);
        if (unique.input.checked && seen[v]) continue;
        seen[v] = 1; results.push(v);
      }
      last = results.join(", ");
      display.textContent = n === 1 ? String(results[0]) : results.slice(0, 12).join("  ") + (n > 12 ? " …" : "");
      h.show(out, "<p style='font-size:17px;word-break:break-word'>" + h.esc(last) + "</p>" +
        h.statsRow([["Count", n], ["Sum", results.reduce(function (a, b) { return a + b; }, 0)],
          ["Average", Math.round(results.reduce(function (a, b) { return a + b; }, 0) / n * 100) / 100]]));
    }
    root.append(h.row(h.field("Minimum", min), h.field("Maximum", max), h.field("How many?", count)), unique.wrap,
      display, h.actions(h.btn("Generate", gen), h.copyBtn(function () { if (!last) throw new Error("Generate first."); return last; }, "Copy numbers")), out,
      h.note("Crypto-grade randomness (crypto.getRandomValues) — fair for draws, games and picking winners."));
    gen();
  });
})();
