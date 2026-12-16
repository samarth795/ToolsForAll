(function () {
  "use strict";
  var R = window.TFA.register;
  function store(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ } }
  function isoDate(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function mediaError(e, device) {
    if (e && (e.name === "NotAllowedError" || e.name === "SecurityError"))
      return "Permission denied. Click the camera/microphone icon in your browser's address bar, allow access for this site, then try again.";
    if (e && (e.name === "NotFoundError" || e.name === "OverconstrainedError"))
      return "No " + device + " was found on this device. Plug one in (or check it is not disabled) and try again.";
    if (e && e.name === "NotReadableError")
      return "Your " + device + " is busy — another app or tab may be using it. Close that and try again.";
    return "Could not start the " + device + (e && e.message ? ": " + e.message : ".");
  }

  /* ================= Calendar maker ================= */
  R("calendar-maker", function (root, h) {
    var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    var now = new Date();
    var monthSel = h.select(MONTHS.map(function (m, i) { return [i, m]; }), now.getMonth());
    var yearIn = h.input("number", now.getFullYear()); yearIn.min = 1900; yearIn.max = 2100; yearIn.step = "1";
    var startSel = h.select([["mon", "Week starts Monday"], ["sun", "Week starts Sunday"]], "mon");
    var gridBox = h.el("div");
    var notes = store("tfa-calendar-notes", {});
    var selected = null;
    var noteArea = h.textarea("Click a date, type a note (birthday, deadline…), then Save note.", 2);
    var selectedLabel = h.note("No date selected — click any date in the calendar.");

    function view() { return { y: Math.min(2100, Math.max(1900, parseInt(yearIn.value, 10) || now.getFullYear())), m: parseInt(monthSel.value, 10) }; }
    function render() {
      var v = view(), y = v.y, m = v.m;
      var first = new Date(y, m, 1), daysInMonth = new Date(y, m + 1, 0).getDate();
      var lead = startSel.value === "mon" ? (first.getDay() + 6) % 7 : first.getDay();
      var dayNames = startSel.value === "mon" ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      var todayIso = isoDate(now);
      gridBox.innerHTML = "";
      var title = h.el("h3", null, h.esc(MONTHS[m] + " " + y));
      title.style.cssText = "text-align:center;font-size:22px;margin:10px 0";
      var grid = h.el("div");
      grid.style.cssText = "display:grid;grid-template-columns:repeat(7,1fr);gap:4px";
      dayNames.forEach(function (d) {
        var hd = h.el("div", null, "<strong>" + h.esc(d) + "</strong>");
        hd.style.cssText = "text-align:center;padding:6px 0;opacity:.75";
        grid.appendChild(hd);
      });
      for (var i = 0; i < lead; i++) grid.appendChild(h.el("div"));
      for (var day = 1; day <= daysInMonth; day++) {
        (function (day) {
          var iso = isoDate(new Date(y, m, day));
          var cell = h.el("button");
          cell.type = "button";
          var isToday = iso === todayIso, isSel = iso === selected;
          var dow = new Date(y, m, day).getDay();
          cell.style.cssText = "min-height:64px;text-align:left;vertical-align:top;padding:6px;border-radius:8px;cursor:pointer;" +
            "border:2px solid " + (isSel ? "#2563eb" : isToday ? "#f59e0b" : "rgba(128,128,128,.35)") + ";" +
            "background:" + (isToday ? "rgba(245,158,11,.18)" : "transparent") + ";color:inherit;font:inherit";
          cell.innerHTML = "<strong" + (dow === 0 ? " style='color:#dc2626'" : "") + ">" + day + "</strong>" +
            (isToday ? " <span style='font-size:11px'>today</span>" : "") +
            (notes[iso] ? "<div style='font-size:12px;margin-top:3px;overflow:hidden'>" + h.esc(notes[iso]) + "</div>" : "");
          cell.addEventListener("click", function () {
            selected = iso;
            selectedLabel.textContent = "Selected: " + new Date(y, m, day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
            noteArea.value = notes[iso] || "";
            render();
          });
          grid.appendChild(cell);
        })(day);
      }
      gridBox.append(title, grid);
    }
    function shiftMonth(delta) {
      var v = view(), d = new Date(v.y, v.m + delta, 1);
      monthSel.value = d.getMonth(); yearIn.value = d.getFullYear(); render();
    }
    function downloadPng() {
      var v = view(), y = v.y, m = v.m;
      var first = new Date(y, m, 1), daysInMonth = new Date(y, m + 1, 0).getDate();
      var lead = startSel.value === "mon" ? (first.getDay() + 6) % 7 : first.getDay();
      var dayNames = startSel.value === "mon" ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      var weeks = Math.ceil((lead + daysInMonth) / 7);
      var W = 1400, cellW = W / 7, cellH = 130, headH = 150;
      var c = h.canvas(W, headH + weeks * cellH + 20), ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = "#111827"; ctx.textAlign = "center";
      ctx.font = "bold 54px system-ui, sans-serif";
      ctx.fillText(MONTHS[m] + " " + y, W / 2, 80);
      ctx.font = "bold 28px system-ui, sans-serif";
      dayNames.forEach(function (d, i) { ctx.fillText(d, cellW * i + cellW / 2, 132); });
      ctx.textAlign = "left";
      var todayIso = isoDate(now);
      for (var day = 1; day <= daysInMonth; day++) {
        var idx = lead + day - 1, col = idx % 7, rowI = Math.floor(idx / 7);
        var x = col * cellW, yy = headH + rowI * cellH;
        var iso = isoDate(new Date(y, m, day));
        if (iso === todayIso) { ctx.fillStyle = "#fef3c7"; ctx.fillRect(x + 3, yy + 3, cellW - 6, cellH - 6); }
        ctx.strokeStyle = "#d1d5db"; ctx.lineWidth = 2; ctx.strokeRect(x + 3, yy + 3, cellW - 6, cellH - 6);
        ctx.fillStyle = new Date(y, m, day).getDay() === 0 ? "#dc2626" : "#111827";
        ctx.font = "bold 34px system-ui, sans-serif";
        ctx.fillText(String(day), x + 14, yy + 44);
        if (notes[iso]) {
          ctx.fillStyle = "#374151"; ctx.font = "22px system-ui, sans-serif";
          var words = String(notes[iso]).split(/\s+/), line = "", ly = yy + 78, lines = 0;
          words.forEach(function (w) {
            if (ctx.measureText(line + " " + w).width > cellW - 24 && line) {
              if (lines < 2) ctx.fillText(line, x + 14, ly);
              ly += 28; lines++; line = w;
            } else line = line ? line + " " + w : w;
          });
          if (line && lines < 2) ctx.fillText(line, x + 14, ly);
        }
      }
      return h.canvasBlob(c).then(function (blob) { h.download(blob, "calendar-" + y + "-" + String(m + 1).padStart(2, "0") + ".png"); });
    }
    root.append(
      h.row(h.field("Month", monthSel), h.field("Year", yearIn), h.field("Layout", startSel)),
      h.actions(
        h.btn("◀ Previous month", function () { shiftMonth(-1); }, "ghost"),
        h.btn("Today", function () { monthSel.value = now.getMonth(); yearIn.value = now.getFullYear(); render(); }, "ghost"),
        h.btn("Next month ▶", function () { shiftMonth(1); }, "ghost"),
        h.btn("⬇ Download PNG", downloadPng),
        h.btn("🖨 Print", function () { window.print(); }, "ghost")
      ),
      gridBox, selectedLabel, h.field("Note for selected date", noteArea),
      h.actions(
        h.btn("Save note", function () {
          if (!selected) throw new Error("Click a date in the calendar first.");
          var text = noteArea.value.trim();
          if (text) notes[selected] = text; else delete notes[selected];
          save("tfa-calendar-notes", notes); render(); h.toast(text ? "Note saved on this device" : "Note removed");
        }),
        h.btn("Delete note", function () {
          if (!selected) throw new Error("Click a date in the calendar first.");
          delete notes[selected]; noteArea.value = ""; save("tfa-calendar-notes", notes); render();
        }, "ghost")
      ),
      h.note("Notes are saved only in this browser (localStorage) and appear in the downloaded PNG. Sundays are marked red; today is highlighted.")
    );
    [monthSel, yearIn, startSel].forEach(function (i) { i.addEventListener("input", render); i.addEventListener("change", render); });
    render();
  });

  /* ================= Habit tracker ================= */
  R("habit-tracker", function (root, h) {
    var habits = store("tfa-habits", null);
    if (!Array.isArray(habits)) {
      habits = [
        { id: "h1", name: "Exercise 30 minutes", done: {} },
        { id: "h2", name: "Read 10 pages", done: {} },
        { id: "h3", name: "No junk food", done: {} }
      ];
    }
    var weekOffset = 0;
    var newHabit = h.input("text", "", "e.g. Meditate 10 minutes");
    var box = h.el("div"), summary = h.resultBox();
    function mondayOf(offset) {
      var d = new Date(); d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
      return d;
    }
    function streak(habit) {
      var d = new Date(); d.setHours(0, 0, 0, 0);
      if (!habit.done[isoDate(d)]) d.setDate(d.getDate() - 1); /* today not done yet: streak can end yesterday */
      var count = 0;
      while (habit.done[isoDate(d)]) { count++; d.setDate(d.getDate() - 1); if (count > 3650) break; }
      return count;
    }
    function render() {
      var monday = mondayOf(weekOffset), todayIso = isoDate(new Date());
      var days = [];
      for (var i = 0; i < 7; i++) { var d = new Date(monday); d.setDate(monday.getDate() + i); days.push(d); }
      box.innerHTML = "";
      var head = h.el("div");
      head.style.cssText = "display:grid;grid-template-columns:minmax(120px,2fr) repeat(7,1fr) auto;gap:4px;align-items:center;font-weight:600";
      head.appendChild(h.el("div", null, weekOffset === 0 ? "This week" : "Week of " + monday.toLocaleDateString("en-IN", { day: "numeric", month: "short" })));
      days.forEach(function (d) {
        var c = h.el("div", null, h.esc(d.toLocaleDateString("en-IN", { weekday: "narrow" }) + " " + d.getDate()));
        c.style.cssText = "text-align:center" + (isoDate(d) === todayIso ? ";color:#d97706" : "");
        head.appendChild(c);
      });
      head.appendChild(h.el("div", null, ""));
      box.appendChild(head);
      var totalPossible = 0, totalDone = 0;
      habits.forEach(function (habit) {
        var rowEl = h.el("div");
        rowEl.style.cssText = "display:grid;grid-template-columns:minmax(120px,2fr) repeat(7,1fr) auto;gap:4px;align-items:center;padding:6px 0;border-top:1px solid rgba(128,128,128,.3)";
        var nameCell = h.el("div");
        nameCell.innerHTML = "<strong>" + h.esc(habit.name) + "</strong><div class='hint'>🔥 " + streak(habit) + " day streak</div>";
        rowEl.appendChild(nameCell);
        days.forEach(function (d) {
          var iso = isoDate(d), future = iso > todayIso;
          var cell = h.el("label");
          cell.style.cssText = "display:flex;justify-content:center;align-items:center;min-height:44px;cursor:" + (future ? "not-allowed" : "pointer") + (future ? ";opacity:.35" : "");
          var cb = h.el("input"); cb.type = "checkbox"; cb.checked = !!habit.done[iso]; cb.disabled = future;
          cb.style.cssText = "width:24px;height:24px;cursor:inherit";
          cb.setAttribute("aria-label", habit.name + " on " + iso);
          cb.addEventListener("change", function () {
            if (cb.checked) habit.done[iso] = true; else delete habit.done[iso];
            save("tfa-habits", habits); render();
          });
          cell.appendChild(cb); rowEl.appendChild(cell);
          if (!future) { totalPossible++; if (habit.done[iso]) totalDone++; }
        });
        var del = h.btn("✕", function () {
          habits = habits.filter(function (x) { return x.id !== habit.id; });
          save("tfa-habits", habits); render();
        }, "ghost");
        del.style.minHeight = "44px"; del.setAttribute("aria-label", "Delete habit " + habit.name);
        rowEl.appendChild(del);
        box.appendChild(rowEl);
      });
      if (!habits.length) box.appendChild(h.note("No habits yet — add your first one above. Small daily wins beat big occasional efforts."));
      var pct = totalPossible ? Math.round(totalDone / totalPossible * 100) : 0;
      h.show(summary, h.statsRow([
        ["This week's completion", pct + "% (" + totalDone + "/" + totalPossible + ")"],
        ["Habits tracked", habits.length],
        ["Best current streak", habits.length ? Math.max.apply(null, habits.map(streak)) + " days 🔥" : "—"]
      ]));
    }
    function addHabit() {
      var name = newHabit.value.trim();
      if (!name) throw new Error("Type a habit name first.");
      if (habits.length >= 20) throw new Error("That is plenty — focus on at most 20 habits.");
      habits.push({ id: "h" + Date.now(), name: name, done: {} });
      newHabit.value = ""; save("tfa-habits", habits); render();
    }
    newHabit.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); try { addHabit(); } catch (err) { h.toast(err.message, true); } } });
    root.append(
      h.row(h.field("New habit", newHabit), h.btn("＋ Add habit", addHabit)),
      h.actions(
        h.btn("◀ Previous week", function () { weekOffset--; render(); }, "ghost"),
        h.btn("This week", function () { weekOffset = 0; render(); }, "ghost"),
        h.btn("Next week ▶", function () { if (weekOffset < 0) { weekOffset++; render(); } }, "ghost")
      ),
      box, summary,
      h.note("Tick each day you complete a habit. Everything is saved only in this browser (localStorage) — no account, nothing uploaded. Future days cannot be ticked in advance.")
    );
    render();
  });

  /* ================= Flashcard maker ================= */
  R("flashcard-maker", function (root, h) {
    var SAMPLE = "Capital of France | Paris\nH₂O | Water\nLargest planet | Jupiter\nSpeed of light | ~3,00,000 km/s\nPhotosynthesis | Plants making food from sunlight, water and CO₂";
    var deckText = h.textarea("One card per line:  front | back", 6);
    deckText.value = store("tfa-flashcard-deck", SAMPLE);
    var cards = [], order = [], idx = 0, flipped = false, known = {}, dontKnow = {};
    var studyBox = h.el("div"), status = h.note("");
    var cardInner, cardFront, cardBack;
    function parseDeck() {
      cards = deckText.value.split("\n").map(function (line) {
        var parts = line.split("|");
        if (parts.length < 2) return null;
        var front = parts[0].trim(), back = parts.slice(1).join("|").trim();
        return front && back ? { front: front, back: back } : null;
      }).filter(Boolean);
      order = cards.map(function (_, i) { return i; });
      idx = 0; flipped = false; known = {}; dontKnow = {};
    }
    function buildCard() {
      studyBox.innerHTML = "";
      var outer = h.el("div");
      outer.style.cssText = "perspective:900px;max-width:560px;margin:12px auto;cursor:pointer";
      outer.tabIndex = 0;
      outer.setAttribute("role", "button");
      outer.setAttribute("aria-label", "Flashcard — click or press Space to flip");
      cardInner = h.el("div");
      cardInner.style.cssText = "position:relative;height:230px;transition:transform .5s;transform-style:preserve-3d";
      function face(bg) {
        var f = h.el("div");
        f.style.cssText = "position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;" +
          "padding:20px;text-align:center;border-radius:16px;backface-visibility:hidden;-webkit-backface-visibility:hidden;" +
          "background:" + bg + ";color:#fff;font-size:24px;font-weight:600;overflow:auto";
        return f;
      }
      cardFront = face("linear-gradient(135deg,#2563eb,#1d4ed8)");
      cardBack = face("linear-gradient(135deg,#059669,#047857)");
      cardBack.style.transform = "rotateY(180deg)";
      cardInner.append(cardFront, cardBack);
      outer.appendChild(cardInner);
      outer.addEventListener("click", flip);
      outer.addEventListener("keydown", function (e) {
        if (e.key === " " || e.key === "Enter") { e.preventDefault(); flip(); }
        if (e.key === "ArrowRight") move(1);
        if (e.key === "ArrowLeft") move(-1);
      });
      studyBox.appendChild(outer);
    }
    function render() {
      if (!cards.length) {
        studyBox.innerHTML = "";
        status.textContent = "Add at least one card above (front | back per line), then press Start studying.";
        return;
      }
      if (!cardInner || !studyBox.firstChild) buildCard();
      var card = cards[order[idx]];
      cardFront.innerHTML = h.esc(card.front) + "<div style='font-size:13px;font-weight:400;opacity:.85;margin-top:14px'>Click to flip</div>";
      cardBack.innerHTML = h.esc(card.back) + "<div style='font-size:13px;font-weight:400;opacity:.85;margin-top:14px'>Click to flip back</div>";
      cardInner.style.transform = flipped ? "rotateY(180deg)" : "";
      var k = Object.keys(known).length, dk = Object.keys(dontKnow).length;
      status.textContent = "Card " + (idx + 1) + " of " + cards.length + " · ✅ Know: " + k + " · ❌ Still learning: " + dk +
        (k + dk >= cards.length ? " · Round complete — shuffle and go again, or edit the deck." : "");
    }
    function flip() { if (cards.length) { flipped = !flipped; render(); } }
    function move(delta) {
      if (!cards.length) return;
      idx = (idx + delta + cards.length) % cards.length; flipped = false; render();
    }
    function mark(isKnown) {
      if (!cards.length) return;
      var id = order[idx];
      if (isKnown) { known[id] = true; delete dontKnow[id]; } else { dontKnow[id] = true; delete known[id]; }
      if (idx < cards.length - 1) { idx++; flipped = false; }
      render();
    }
    root.append(
      h.field("Your deck — one card per line: front | back", deckText),
      h.actions(
        h.btn("▶ Start studying", function () {
          parseDeck();
          if (!cards.length) throw new Error("No valid cards found. Use one 'front | back' per line.");
          save("tfa-flashcard-deck", deckText.value);
          buildCard(); render();
          h.toast(cards.length + " cards ready — click the card to flip");
        }),
        h.btn("🔀 Shuffle", function () {
          if (!cards.length) throw new Error("Start studying first.");
          for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = order[i]; order[i] = order[j]; order[j] = t; }
          idx = 0; flipped = false; render();
        }, "ghost"),
        h.btn("Load sample deck", function () { deckText.value = SAMPLE; }, "ghost")
      ),
      studyBox, status,
      h.actions(
        h.btn("◀ Previous", function () { move(-1); }, "ghost"),
        h.btn("Flip card", flip, "ghost"),
        h.btn("Next ▶", function () { move(1); }, "ghost"),
        h.btn("❌ Don't know", function () { mark(false); }, "ghost"),
        h.btn("✅ I know this", function () { mark(true); })
      ),
      h.note("Your deck text is saved in this browser only. Tip: paste from your notes or a spreadsheet — as long as each line has a | between question and answer.")
    );
    parseDeck(); buildCard(); render();
  });

  /* ================= Typing speed test ================= */
  R("typing-speed-test", function (root, h) {
    var TEXTS = [
      "The quick brown fox jumps over the lazy dog while the sun rises slowly over the quiet hills and the birds begin their morning songs in the tall green trees near the river.",
      "Learning to type faster takes daily practice and patience. Keep your eyes on the screen, sit up straight, and let your fingers learn the keys without looking down at the keyboard.",
      "India is a land of many languages, festivals and flavours. From the mountains of Kashmir to the beaches of Kerala, every region has its own food, music and traditions to celebrate.",
      "Good code is simple to read and easy to change. Write small functions, name things clearly, and test your work often so that small mistakes never grow into big problems later."
    ];
    var durSel = h.select([["30", "30 seconds"], ["60", "60 seconds"], ["15", "15 seconds"]], "60");
    var textIdx = 0, target = TEXTS[0], startedAt = 0, timer = null, finished = false;
    var display = h.el("div");
    display.style.cssText = "font-size:20px;line-height:1.7;padding:16px;border:1px solid rgba(128,128,128,.4);border-radius:12px;font-family:ui-monospace,monospace;word-break:break-word";
    var input = h.textarea("Start typing here — the timer starts on your first keystroke…", 3);
    var live = h.resultBox(), finalBox = h.resultBox();
    function stats() {
      var typed = input.value, correct = 0;
      for (var i = 0; i < typed.length && i < target.length; i++) if (typed[i] === target[i]) correct++;
      var mins = startedAt ? Math.max((Date.now() - startedAt) / 60000, 1 / 600) : 0;
      return {
        typed: typed.length, correct: correct,
        accuracy: typed.length ? correct / typed.length * 100 : 100,
        grossWpm: mins ? (typed.length / 5) / mins : 0,
        netWpm: mins ? (correct / 5) / mins : 0
      };
    }
    function renderText() {
      var typed = input.value, html = "";
      for (var i = 0; i < target.length; i++) {
        var ch = h.esc(target[i]);
        if (i < typed.length) html += "<span style='color:" + (typed[i] === target[i] ? "#16a34a" : "#dc2626") + (typed[i] === target[i] ? "" : ";background:rgba(220,38,38,.15)") + "'>" + ch + "</span>";
        else if (i === typed.length) html += "<span style='background:rgba(37,99,235,.3);border-radius:3px'>" + ch + "</span>";
        else html += "<span style='opacity:.65'>" + ch + "</span>";
      }
      display.innerHTML = html;
    }
    function renderLive() {
      var s = stats(), dur = parseInt(durSel.value, 10);
      var left = startedAt ? Math.max(0, dur - (Date.now() - startedAt) / 1000) : dur;
      h.show(live, h.statsRow([
        ["Time left", Math.ceil(left) + "s"],
        ["Speed (net WPM)", Math.round(s.netWpm)],
        ["Accuracy", h.fmtNum(s.accuracy, 1) + "%"],
        ["Characters", s.correct + " correct / " + s.typed + " typed"]
      ]));
    }
    function finish(reason) {
      if (finished) return;
      finished = true; clearInterval(timer); input.disabled = true;
      var s = stats();
      var level = s.netWpm >= 60 ? "Excellent — professional typist territory! 🏆" :
        s.netWpm >= 40 ? "Great speed — faster than most people. 🎉" :
        s.netWpm >= 25 ? "Good going — a little daily practice will push you past 40 WPM." :
        "Keep practising — accuracy first, speed follows. 💪";
      h.show(finalBox, "<h3 style='margin:6px 0'>🏁 " + h.esc(reason) + "</h3>" + h.statsRow([
        ["Net speed", Math.round(s.netWpm) + " WPM"],
        ["Gross speed", Math.round(s.grossWpm) + " WPM"],
        ["Accuracy", h.fmtNum(s.accuracy, 1) + "%"],
        ["Correct characters", s.correct]
      ]) + "<p style='font-size:16px'>" + h.esc(level) + "</p>" +
        "<p class='note'>WPM = (characters ÷ 5) ÷ minutes. Net WPM counts only correct characters; average typing speed is around 40 WPM.</p>");
      renderLive();
    }
    function reset(newText) {
      clearInterval(timer); startedAt = 0; finished = false;
      if (newText) { textIdx = (textIdx + 1) % TEXTS.length; target = TEXTS[textIdx]; }
      input.value = ""; input.disabled = false;
      finalBox.hidden = true;
      renderText(); renderLive();
    }
    input.addEventListener("input", function () {
      if (finished) return;
      if (!startedAt && input.value.length) {
        startedAt = Date.now();
        timer = setInterval(function () {
          renderLive();
          if ((Date.now() - startedAt) / 1000 >= parseInt(durSel.value, 10)) finish("Time up!");
        }, 200);
      }
      renderText(); renderLive();
      if (input.value.length >= target.length) finish("Text completed!");
    });
    input.addEventListener("paste", function (e) { e.preventDefault(); h.toast("Pasting is disabled — type it yourself! ⌨️", true); });
    root.append(
      h.row(h.field("Duration", durSel),
        h.actions(h.btn("↻ Restart", function () { reset(false); input.focus(); }, "ghost"),
          h.btn("New text", function () { reset(true); input.focus(); }, "ghost"))),
      display, h.field("Type here", input), live, finalBox,
      h.note("Green characters are correct, red ones are mistakes. The clock starts on your first keystroke, so take a breath and begin when ready.")
    );
    durSel.addEventListener("change", function () { reset(false); });
    reset(false);
  });

  /* ================= Microphone test ================= */
  R("mic-test", function (root, h) {
    var stream = null, ctx = null, raf = null, peak = 0;
    var canvas = h.canvas(720, 140);
    canvas.style.cssText = "width:100%;max-width:720px;height:140px;border:1px solid rgba(128,128,128,.4);border-radius:12px;background:rgba(128,128,128,.08)";
    var status = h.note("Press Start and allow microphone access. Speak normally — the bar should move into the green/yellow zone.");
    var info = h.resultBox();
    var startBtn, stopBtn;
    function draw(level) {
      var c = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
      c.clearRect(0, 0, W, H);
      var grad = c.createLinearGradient(0, 0, W, 0);
      grad.addColorStop(0, "#22c55e"); grad.addColorStop(0.7, "#eab308"); grad.addColorStop(0.9, "#ef4444"); grad.addColorStop(1, "#dc2626");
      c.fillStyle = "rgba(128,128,128,.25)"; c.fillRect(20, 45, W - 40, 34);
      c.fillStyle = grad; c.fillRect(20, 45, (W - 40) * Math.min(1, level), 34);
      c.fillStyle = "#dc2626";
      c.fillRect(20 + (W - 40) * Math.min(1, peak) - 2, 38, 4, 48);
      c.fillStyle = "#6b7280"; c.font = "20px system-ui, sans-serif"; c.textAlign = "left";
      c.fillText("Level " + Math.round(level * 100) + "%   Peak " + Math.round(peak * 100) + "%", 20, 115);
      c.fillText("quiet", 20, 32); c.textAlign = "right"; c.fillText("loud / clipping", W - 20, 32);
    }
    function stop() {
      if (raf) cancelAnimationFrame(raf); raf = null;
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
      if (ctx) { ctx.close().catch(function () {}); ctx = null; }
      startBtn.disabled = false; stopBtn.disabled = true;
      status.textContent = "Microphone stopped. Nothing was recorded or uploaded — the level meter runs entirely in your browser.";
      draw(0);
    }
    function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw new Error("This browser does not support microphone access. Try Chrome, Edge, Firefox or Safari over HTTPS.");
      startBtn.disabled = true;
      status.textContent = "Waiting for microphone permission…";
      return navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        stream = s; peak = 0;
        var track = s.getAudioTracks()[0];
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        var source = ctx.createMediaStreamSource(s);
        var analyser = ctx.createAnalyser(); analyser.fftSize = 2048;
        source.connect(analyser);
        var data = new Uint8Array(analyser.fftSize);
        stopBtn.disabled = false;
        status.textContent = "🎤 Listening… speak, clap or tap the mic. Press Stop when done.";
        h.show(info, h.statsRow([
          ["Microphone", (track && track.label) || "Default microphone"],
          ["Status", "Working ✅"]
        ]) + "<p class='note'>If the bar barely moves, check the mic is not muted and is selected as the input device in your system settings. If it constantly hits red, move a little further away — your audio is clipping.</p>");
        (function loop() {
          if (!stream) return;
          analyser.getByteTimeDomainData(data);
          var sum = 0;
          for (var i = 0; i < data.length; i++) { var v = (data[i] - 128) / 128; sum += v * v; }
          var rms = Math.sqrt(sum / data.length);
          var level = Math.min(1, rms * 3.5);
          if (level > peak) peak = level;
          draw(level);
          raf = requestAnimationFrame(loop);
        })();
      }).catch(function (e) {
        startBtn.disabled = false;
        status.textContent = "⚠️ " + mediaError(e, "microphone");
        h.show(info, "<p class='note'>⚠️ " + h.esc(mediaError(e, "microphone")) + "</p>");
      });
    }
    startBtn = h.btn("🎤 Start mic test", start);
    stopBtn = h.btn("⏹ Stop", stop, "ghost"); stopBtn.disabled = true;
    root.append(h.actions(startBtn, stopBtn), canvas, status, info,
      h.note("Privacy: your audio never leaves this device. The meter only measures volume in your browser; nothing is recorded, stored or uploaded."));
    draw(0);
  });

  /* ================= Webcam test ================= */
  R("webcam-test", function (root, h) {
    var stream = null, rafId = null, frames = 0, fpsStart = 0, fps = 0;
    var video = h.el("video");
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.style.cssText = "width:100%;max-width:720px;aspect-ratio:16/9;background:#111;border-radius:12px;object-fit:cover";
    var mirror = h.checkbox("Mirror preview (like a selfie camera)", true);
    var status = h.note("Press Start camera and allow access. You should see yourself — check the picture is clear, well-lit and centred.");
    var info = h.resultBox();
    var startBtn, stopBtn, snapBtn;
    function applyMirror() { video.style.transform = mirror.input.checked ? "scaleX(-1)" : ""; }
    function stop() {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null; video.srcObject = null;
      if (rafId && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(rafId);
      rafId = null;
      startBtn.disabled = false; stopBtn.disabled = true; snapBtn.disabled = true;
      status.textContent = "Camera stopped. Nothing was recorded or uploaded.";
    }
    function renderInfo(track) {
      var settings = track && track.getSettings ? track.getSettings() : {};
      h.show(info, h.statsRow([
        ["Camera", (track && track.label) || "Default camera"],
        ["Resolution", video.videoWidth ? video.videoWidth + " × " + video.videoHeight : "—"],
        ["Frame rate", fps ? Math.round(fps) + " fps" : (settings.frameRate ? Math.round(settings.frameRate) + " fps" : "—")],
        ["Status", "Working ✅"]
      ]) + "<p class='note'>Blurry picture? Wipe the lens and face a window or light source. Grainy in low light is normal for most webcams.</p>");
    }
    function start() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw new Error("This browser does not support camera access. Try Chrome, Edge, Firefox or Safari over HTTPS.");
      startBtn.disabled = true;
      status.textContent = "Waiting for camera permission…";
      return navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
        .then(function (s) {
          stream = s; video.srcObject = s;
          stopBtn.disabled = false; snapBtn.disabled = false;
          status.textContent = "📷 Camera is on. Press Stop when done — the light on your webcam should turn off.";
          var track = s.getVideoTracks()[0];
          video.onloadedmetadata = function () { renderInfo(track); };
          if (video.requestVideoFrameCallback) {
            frames = 0; fpsStart = performance.now();
            var countFrame = function () {
              if (!stream) return;
              frames++;
              var elapsed = (performance.now() - fpsStart) / 1000;
              if (elapsed >= 1) { fps = frames / elapsed; frames = 0; fpsStart = performance.now(); renderInfo(track); }
              rafId = video.requestVideoFrameCallback(countFrame);
            };
            rafId = video.requestVideoFrameCallback(countFrame);
          }
        })
        .catch(function (e) {
          startBtn.disabled = false;
          status.textContent = "⚠️ " + mediaError(e, "camera");
          h.show(info, "<p class='note'>⚠️ " + h.esc(mediaError(e, "camera")) + "</p>");
        });
    }
    startBtn = h.btn("📷 Start camera", start);
    stopBtn = h.btn("⏹ Stop", stop, "ghost"); stopBtn.disabled = true;
    snapBtn = h.btn("📸 Download snapshot", function () {
      if (!stream || !video.videoWidth) throw new Error("Start the camera first.");
      var c = h.canvas(video.videoWidth, video.videoHeight), ctx = c.getContext("2d");
      if (mirror.input.checked) { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
      ctx.drawImage(video, 0, 0);
      return h.canvasBlob(c).then(function (blob) { h.download(blob, "webcam-snapshot.png"); });
    }, "ghost");
    snapBtn.disabled = true;
    mirror.input.addEventListener("change", applyMirror);
    applyMirror();
    root.append(h.actions(startBtn, stopBtn, snapBtn), video, mirror.wrap, status, info,
      h.note("Privacy: the video stays on this device. Nothing is recorded, stored or uploaded — snapshots download straight to your device."));
  });

  /* ================= Keyboard test ================= */
  R("keyboard-test", function (root, h) {
    /* [code, label, width units] */
    var ROWS = [
      [["Escape", "Esc", 1], ["F1", "F1", 1], ["F2", "F2", 1], ["F3", "F3", 1], ["F4", "F4", 1], ["F5", "F5", 1], ["F6", "F6", 1], ["F7", "F7", 1], ["F8", "F8", 1], ["F9", "F9", 1], ["F10", "F10", 1], ["F11", "F11", 1], ["F12", "F12", 1]],
      [["Backquote", "`", 1], ["Digit1", "1", 1], ["Digit2", "2", 1], ["Digit3", "3", 1], ["Digit4", "4", 1], ["Digit5", "5", 1], ["Digit6", "6", 1], ["Digit7", "7", 1], ["Digit8", "8", 1], ["Digit9", "9", 1], ["Digit0", "0", 1], ["Minus", "-", 1], ["Equal", "=", 1], ["Backspace", "⌫ Bksp", 2]],
      [["Tab", "Tab", 1.5], ["KeyQ", "Q", 1], ["KeyW", "W", 1], ["KeyE", "E", 1], ["KeyR", "R", 1], ["KeyT", "T", 1], ["KeyY", "Y", 1], ["KeyU", "U", 1], ["KeyI", "I", 1], ["KeyO", "O", 1], ["KeyP", "P", 1], ["BracketLeft", "[", 1], ["BracketRight", "]", 1], ["Backslash", "\\", 1.5]],
      [["CapsLock", "Caps", 1.75], ["KeyA", "A", 1], ["KeyS", "S", 1], ["KeyD", "D", 1], ["KeyF", "F", 1], ["KeyG", "G", 1], ["KeyH", "H", 1], ["KeyJ", "J", 1], ["KeyK", "K", 1], ["KeyL", "L", 1], ["Semicolon", ";", 1], ["Quote", "'", 1], ["Enter", "Enter ⏎", 2.25]],
      [["ShiftLeft", "⇧ Shift", 2.25], ["KeyZ", "Z", 1], ["KeyX", "X", 1], ["KeyC", "C", 1], ["KeyV", "V", 1], ["KeyB", "B", 1], ["KeyN", "N", 1], ["KeyM", "M", 1], ["Comma", ",", 1], ["Period", ".", 1], ["Slash", "/", 1], ["ShiftRight", "Shift ⇧", 2.75]],
      [["ControlLeft", "Ctrl", 1.25], ["MetaLeft", "Win/⌘", 1.25], ["AltLeft", "Alt", 1.25], ["Space", "Space", 6.25], ["AltRight", "Alt", 1.25], ["MetaRight", "Win/⌘", 1.25], ["ContextMenu", "Menu", 1.25], ["ControlRight", "Ctrl", 1.25]],
      [["ArrowLeft", "◀", 1], ["ArrowUp", "▲", 1], ["ArrowDown", "▼", 1], ["ArrowRight", "▶", 1], ["Home", "Home", 1], ["End", "End", 1], ["PageUp", "PgUp", 1], ["PageDown", "PgDn", 1], ["Insert", "Ins", 1], ["Delete", "Del", 1]]
    ];
    var keyEls = {}, tested = {}, total = 0;
    var board = h.el("div");
    board.tabIndex = 0;
    board.setAttribute("aria-label", "Keyboard test area — click here, then press keys");
    board.style.cssText = "outline:none;border:2px dashed rgba(128,128,128,.5);border-radius:14px;padding:12px;overflow-x:auto";
    ROWS.forEach(function (rowDef) {
      var rowEl = h.el("div");
      rowEl.style.cssText = "display:flex;gap:5px;margin-bottom:5px;min-width:640px";
      rowDef.forEach(function (k) {
        total++;
        var el = h.el("div", null, h.esc(k[1]));
        el.style.cssText = "flex:" + k[2] + " 1 0;min-height:46px;display:flex;align-items:center;justify-content:center;" +
          "border:1px solid rgba(128,128,128,.55);border-bottom-width:3px;border-radius:8px;font-size:13px;font-weight:600;" +
          "user-select:none;text-align:center;padding:2px;transition:background .08s";
        keyEls[k[0]] = el;
        rowEl.appendChild(el);
      });
      board.appendChild(rowEl);
    });
    var status = h.resultBox();
    function renderStatus(last) {
      var count = Object.keys(tested).length;
      h.show(status, h.statsRow([
        ["Last key", last ? last.key : "—"],
        ["Key code", last ? last.code : "—"],
        ["Keys tested", count + " / " + total],
        ["Coverage", Math.round(count / total * 100) + "%"]
      ]) + (count === total ? "<p style='font-size:16px'>🎉 Every key on this layout responded — your keyboard looks fully working!</p>" : ""));
    }
    function paint(code, state) {
      var el = keyEls[code]; if (!el) return;
      if (state === "down") { el.style.background = "#2563eb"; el.style.color = "#fff"; }
      else if (tested[code]) { el.style.background = "rgba(34,197,94,.35)"; el.style.color = "inherit"; }
      else { el.style.background = ""; el.style.color = "inherit"; }
    }
    board.addEventListener("keydown", function (e) {
      if (["Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Tab", "Slash", "Backspace"].indexOf(e.code) >= 0 || e.key === "'")
        e.preventDefault();
      tested[e.code] = true;
      paint(e.code, "down");
      renderStatus({ key: e.key === " " ? "Space" : e.key, code: e.code });
    });
    board.addEventListener("keyup", function (e) { paint(e.code, "up"); });
    board.addEventListener("click", function () { board.focus(); });
    board.addEventListener("focus", function () { board.style.borderColor = "#2563eb"; });
    board.addEventListener("blur", function () { board.style.borderColor = "rgba(128,128,128,.5)"; });
    root.append(
      h.note("👉 Click inside the dashed box first, then press every key on your keyboard. Keys turn blue while pressed and stay green once tested."),
      board, status,
      h.actions(h.btn("↻ Reset test", function () {
        tested = {};
        Object.keys(keyEls).forEach(function (code) { paint(code, "up"); });
        renderStatus(null); board.focus();
      }, "ghost")),
      h.note("Some keys (like the Windows/Command key, Fn, or F-keys your laptop reserves for brightness/volume) may be captured by your operating system and not reach the browser — that does not mean they are broken. Numpad keys register as their own codes and are not shown on this layout.")
    );
    renderStatus(null);
  });

  /* ================= Dead pixel test ================= */
  R("dead-pixel-test", function (root, h) {
    var COLORS = [
      ["#000000", "Black — look for bright dots that should not be there"],
      ["#ffffff", "White — look for dark or coloured dots"],
      ["#ff0000", "Red — every pixel should be pure red"],
      ["#00ff00", "Green — every pixel should be pure green"],
      ["#0000ff", "Blue — every pixel should be pure blue"],
      ["#808080", "Grey — look for uneven patches or stuck pixels"]
    ];
    var idx = 0, overlay = null, labelTimer = null;
    var status = h.note("Ready. The test fills your whole screen with solid colours, one at a time.");
    function showColor() {
      if (!overlay) return;
      overlay.style.background = COLORS[idx][0];
      var label = overlay.querySelector("[data-label]");
      label.textContent = (idx + 1) + "/" + COLORS.length + " · " + COLORS[idx][1] + " · Click / Space = next · Esc = exit";
      label.style.opacity = "1";
      clearTimeout(labelTimer);
      labelTimer = setTimeout(function () { label.style.opacity = "0"; }, 2200);
    }
    function advance() { idx = (idx + 1) % COLORS.length; showColor(); }
    function cleanup() {
      if (!overlay) return;
      overlay.remove(); overlay = null;
      document.removeEventListener("keydown", onKey);
      status.textContent = "Test finished. If every screen looked perfectly uniform, your display has no dead or stuck pixels. 🎉";
    }
    function exit() {
      if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
      cleanup();
    }
    function onKey(e) {
      if (!overlay) return;
      if (e.key === " " || e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); advance(); }
      else if (e.key === "ArrowLeft") { idx = (idx - 1 + COLORS.length) % COLORS.length; showColor(); }
      else if (e.key === "Escape") exit();
    }
    function start() {
      idx = 0;
      overlay = h.el("div");
      overlay.style.cssText = "position:fixed;inset:0;z-index:99999;cursor:pointer";
      var label = h.el("div");
      label.setAttribute("data-label", "1");
      label.style.cssText = "position:absolute;left:0;right:0;bottom:22px;text-align:center;font-size:15px;" +
        "color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.9),0 0 12px rgba(0,0,0,.7);transition:opacity .6s;pointer-events:none;padding:0 16px";
      var close = h.el("button", null, "✕ Exit");
      close.type = "button";
      close.style.cssText = "position:absolute;top:14px;right:14px;min-height:44px;padding:8px 16px;border-radius:10px;" +
        "border:1px solid rgba(255,255,255,.6);background:rgba(0,0,0,.45);color:#fff;font-size:15px;cursor:pointer";
      close.addEventListener("click", function (e) { e.stopPropagation(); exit(); });
      overlay.append(label, close);
      overlay.addEventListener("click", advance);
      document.body.appendChild(overlay);
      document.addEventListener("keydown", onKey);
      document.addEventListener("fullscreenchange", function onFs() {
        if (!document.fullscreenElement) { document.removeEventListener("fullscreenchange", onFs); cleanup(); }
      });
      if (overlay.requestFullscreen) overlay.requestFullscreen().catch(function () { /* overlay still covers screen */ });
      showColor();
    }
    root.append(
      h.el("h3", null, "How it works"),
      h.note("1. Clean your screen first so dust is not mistaken for a dead pixel.  2. Press Start — the screen fills with solid black, then white, red, green, blue and grey.  3. Click (or press Space / →) to move to the next colour; ← goes back.  4. Scan slowly, especially corners and edges. A dead pixel stays black on every colour; a stuck pixel glows one colour (often red, green or blue) on the others.  5. Press Esc or the Exit button to finish."),
      h.actions(h.btn("▶ Start fullscreen test", start)),
      status,
      h.note("Found one? A stuck pixel sometimes recovers with gentle pressure (screen off, soft cloth — never press hard) or a pixel-refresh video. A truly dead pixel on a new device is usually covered by warranty — check the manufacturer's dead-pixel policy, as many allow a few before replacement.")
    );
  });
})();
