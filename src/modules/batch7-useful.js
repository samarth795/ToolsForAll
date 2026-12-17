/* ToolsForAll batch 7: useful everyday tools. Everything runs locally in the
   browser; the only network use is pinned CDN libraries via h.loadScript. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    return Math.floor(sec / 60) + ":" + ("0" + (sec % 60)).slice(-2);
  }

  /* ================= 1. name-picker ================= */
  R("name-picker", function (root, h) {
    var ta = h.textarea("One name per line (or comma-separated)\nAarav\nPriya\nRohan\nSneha\nVikram\nAnanya", 8);
    ta.value = "Aarav\nPriya\nRohan\nSneha\nVikram\nAnanya\nKabir\nMeera";
    var mode = h.select([["single", "Pick one winner"], ["elimination", "Elimination — last one standing wins"]], "single");
    var removeWinner = h.checkbox("Remove winner from the list after picking", false);
    var stage = h.el("div", null, "");
    stage.style.cssText = "text-align:center;padding:28px 12px;border:2px dashed var(--border,#ccc);border-radius:16px;margin:14px 0;min-height:96px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px";
    var stageLabel = h.el("div", "hint", "Press Pick and watch the names fly…");
    var stageName = h.el("div", null, "🎲");
    stageName.style.cssText = "font-size:clamp(28px,6vw,44px);font-weight:800;line-height:1.15;word-break:break-word";
    stage.append(stageLabel, stageName);
    var chips = h.el("div", null, "");
    chips.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:8px 0";
    var out = h.resultBox();
    var remaining = [], history = [], winner = "", running = false, elimStarted = false;

    function parseNames() {
      var seen = {}, list = [];
      ta.value.split(/[\n,;]+/).forEach(function (s) {
        s = s.trim();
        if (s && !seen[s.toLowerCase()]) { seen[s.toLowerCase()] = 1; list.push(s); }
      });
      return list;
    }
    function renderChips() {
      chips.innerHTML = "";
      remaining.forEach(function (n) {
        var c = h.el("span", null, h.esc(n));
        c.style.cssText = "padding:4px 12px;border-radius:999px;background:var(--surface,#f0f0f0);border:1px solid var(--border,#ddd);font-size:14px" +
          (n === winner ? ";font-weight:800;outline:2px solid currentColor" : "");
        chips.appendChild(c);
      });
    }
    function reset(fromText) {
      if (fromText) remaining = parseNames();
      winner = ""; elimStarted = false;
      stageLabel.textContent = remaining.length + " name" + (remaining.length === 1 ? "" : "s") + " in the hat";
      stageName.textContent = "🎲";
      renderChips();
    }
    function animate(pool, done) {
      running = true;
      var steps = 0, total = 22;
      (function tick() {
        stageName.textContent = pool[Math.floor(Math.random() * pool.length)];
        steps++;
        if (steps >= total) { running = false; done(); return; }
        setTimeout(tick, 40 + Math.pow(steps / total, 2) * 200);
      })();
    }
    function pick() {
      if (running) return;
      if (!elimStarted || mode.value === "single") remaining = parseNames();
      if (remaining.length < 2) throw new Error("Add at least 2 different names (one per line).");
      winner = "";
      if (mode.value === "single") {
        stageLabel.textContent = "Picking…";
        animate(remaining, function () {
          winner = remaining[Math.floor(Math.random() * remaining.length)];
          stageName.textContent = "🏆 " + winner;
          stageLabel.textContent = "Winner!";
          history.unshift("🏆 " + winner);
          if (removeWinner.input.checked) {
            remaining = remaining.filter(function (n) { return n !== winner; });
            ta.value = remaining.join("\n");
          }
          renderChips(); showHistory();
        });
      } else {
        elimStarted = true;
        stageLabel.textContent = remaining.length + " remaining — eliminating one…";
        animate(remaining, function () {
          var idx = Math.floor(Math.random() * remaining.length);
          var outName = remaining[idx];
          remaining.splice(idx, 1);
          if (remaining.length === 1) {
            winner = remaining[0];
            stageName.textContent = "🏆 " + winner;
            stageLabel.textContent = outName + " is out — last one standing wins!";
            history.unshift("🏆 " + winner + " (elimination winner)");
            elimStarted = false;
          } else {
            stageName.textContent = "❌ " + outName;
            stageLabel.textContent = outName + " is out · " + remaining.length + " remaining — pick again";
            history.unshift("❌ " + outName + " eliminated (" + remaining.length + " left)");
          }
          renderChips(); showHistory();
        });
      }
    }
    function showHistory() {
      if (!history.length) { out.hidden = true; return; }
      h.show(out, "<strong>History</strong><br>" + history.map(h.esc).join("<br>"));
    }
    ta.addEventListener("input", function () { if (!running) reset(true); });
    mode.addEventListener("change", function () { reset(true); });
    root.append(
      h.note("A fair random name picker for classrooms, teams, giveaways and family decisions. Unlike the spin wheel, this works straight from your list — and elimination mode knocks names out one by one until a single winner remains."),
      h.field("Names", ta, "One per line or comma-separated. Duplicates are removed automatically."),
      h.row(h.field("Mode", mode), h.field("", removeWinner.wrap)),
      h.actions(
        h.btn("🎲 Pick", pick),
        h.btn("🔀 Shuffle list", function () {
          var list = shuffle(parseNames());
          if (list.length < 2) throw new Error("Add at least 2 names first.");
          ta.value = list.join("\n"); reset(true); h.toast("List shuffled");
        }, "ghost"),
        h.btn("↺ Reset", function () { history = []; out.hidden = true; reset(true); }, "ghost"),
        h.copyBtn(function () {
          if (!winner) throw new Error("Pick a winner first.");
          return winner;
        }, "Copy winner"),
        h.copyBtn(function () {
          if (!history.length) throw new Error("Nothing picked yet.");
          return history.slice().reverse().join("\n");
        }, "Copy history")
      ),
      stage, chips, out
    );
    reset(true);
  });

  /* ================= 2. photo-jigsaw-puzzle ================= */
  R("photo-jigsaw-puzzle", function (root, h) {
    var sizeSel = h.select([["3", "3 × 3 (easy)"], ["4", "4 × 4 (medium)"], ["5", "5 × 5 (hard)"]], "4");
    var board = h.el("div", null, "");
    board.style.cssText = "display:grid;gap:3px;max-width:520px;margin:14px auto;width:100%";
    var status = h.el("p", "note", "Upload a photo (or use the sample picture), then tap two tiles — or drag one onto another — to swap them.");
    var preview = h.el("img", null, "");
    preview.style.cssText = "max-width:160px;border-radius:10px;display:none;margin:8px auto";
    preview.alt = "Original photo preview";
    var out = h.resultBox();
    var imgUrl = "", order = [], n = 4, moves = 0, startedAt = 0, timer = null, elapsed = 0, selected = -1, solved = false;

    function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
    function tickStatus() {
      if (!document.contains(board)) { stopTimer(); return; }
      if (startedAt && !solved) elapsed = (Date.now() - startedAt) / 1000;
      status.textContent = "Moves: " + moves + " · Time: " + fmtTime(elapsed) +
        (solved ? " · 🎉 Solved!" : " · Tap two tiles (or drag) to swap");
    }
    function isSolved() { return order.every(function (v, i) { return v === i; }); }
    function render() {
      board.innerHTML = "";
      board.style.gridTemplateColumns = "repeat(" + n + ",1fr)";
      order.forEach(function (tile, pos) {
        var d = h.el("div", null, "");
        var tx = tile % n, ty = Math.floor(tile / n);
        d.style.cssText = "aspect-ratio:1;border-radius:6px;cursor:pointer;background-image:url(" + imgUrl + ");" +
          "background-size:" + (n * 100) + "% " + (n * 100) + "%;background-position:" +
          (n === 1 ? 0 : tx * 100 / (n - 1)) + "% " + (n === 1 ? 0 : ty * 100 / (n - 1)) + "%;" +
          (pos === selected ? "outline:3px solid #f59e0b;outline-offset:-3px;" : "outline:1px solid rgba(0,0,0,.15);outline-offset:-1px;");
        d.draggable = true;
        d.title = "Tile " + (tile + 1);
        d.addEventListener("click", function () { tap(pos); });
        d.addEventListener("dragstart", function (e) { e.dataTransfer.setData("text/plain", String(pos)); });
        d.addEventListener("dragover", function (e) { e.preventDefault(); });
        d.addEventListener("drop", function (e) {
          e.preventDefault();
          var from = parseInt(e.dataTransfer.getData("text/plain"), 10);
          if (!isNaN(from) && from !== pos) swap(from, pos);
        });
        board.appendChild(d);
      });
      tickStatus();
    }
    function swap(a, b) {
      if (solved) return;
      if (!startedAt) {
        startedAt = Date.now();
        stopTimer(); timer = setInterval(tickStatus, 500);
      }
      var t = order[a]; order[a] = order[b]; order[b] = t;
      moves++; selected = -1;
      if (isSolved()) {
        solved = true; elapsed = (Date.now() - startedAt) / 1000; stopTimer();
        h.show(out, h.statsRow([["🎉 Solved in", fmtTime(elapsed)], ["Moves", moves], ["Grid", n + " × " + n]]) +
          "<p class='note'>Well done! Shuffle to play again, or try a bigger grid.</p>");
      }
      render();
    }
    function tap(pos) {
      if (solved) return;
      if (selected === -1) { selected = pos; render(); }
      else if (selected === pos) { selected = -1; render(); }
      else swap(selected, pos);
    }
    function newGame() {
      if (!imgUrl) throw new Error("Upload a photo or use the sample picture first.");
      n = parseInt(sizeSel.value, 10);
      order = [];
      for (var i = 0; i < n * n; i++) order.push(i);
      do { shuffle(order); } while (isSolved());
      moves = 0; elapsed = 0; startedAt = 0; selected = -1; solved = false;
      stopTimer(); out.hidden = true;
      render();
    }
    function setImage(url) {
      if (imgUrl && imgUrl.indexOf("blob:") === 0) URL.revokeObjectURL(imgUrl);
      imgUrl = url; preview.src = url; newGame();
    }
    var drop = h.fileDrop({
      label: "Drop a photo here or click to choose", accept: "image/*",
      onFiles: function (files) {
        return h.loadImage(files[0]).then(function (r) { setImage(r.url); });
      }
    });
    root.append(
      h.note("Turn any photo into a swap puzzle — family pictures, pets, travel shots. Your photo never leaves this browser tab."),
      drop,
      h.row(h.field("Grid size", sizeSel)),
      h.actions(
        h.btn("🔀 Shuffle / new game", newGame),
        h.btn("🖼 Use sample picture", function () {
          var c = h.canvas(600, 600), x = c.getContext("2d");
          var g = x.createLinearGradient(0, 0, 600, 600);
          g.addColorStop(0, "#f59e0b"); g.addColorStop(0.5, "#ec4899"); g.addColorStop(1, "#6366f1");
          x.fillStyle = g; x.fillRect(0, 0, 600, 600);
          x.fillStyle = "rgba(255,255,255,.9)";
          x.beginPath(); x.arc(450, 140, 70, 0, 7); x.fill();
          x.fillStyle = "#14532d";
          x.beginPath(); x.moveTo(0, 600); x.lineTo(200, 300); x.lineTo(400, 600); x.fill();
          x.fillStyle = "#166534";
          x.beginPath(); x.moveTo(220, 600); x.lineTo(430, 340); x.lineTo(600, 600); x.fill();
          x.fillStyle = "#fff"; x.font = "bold 54px sans-serif"; x.textAlign = "center";
          x.fillText("ToolsForAll", 300, 110);
          setImage(c.toDataURL("image/png"));
        }, "ghost"),
        h.btn("👀 Peek at original", function () {
          if (!imgUrl) throw new Error("Upload a photo first.");
          preview.style.display = preview.style.display === "block" ? "none" : "block";
        }, "ghost"),
        h.btn("🏳 Solve it for me", function () {
          if (!order.length) throw new Error("Start a game first.");
          order = order.map(function (_, i) { return i; });
          solved = true; stopTimer(); selected = -1; render();
          h.show(out, "<p class='note'>Solved for you after " + moves + " moves. Shuffle to try again!</p>");
        }, "ghost")
      ),
      status, preview, board, out
    );
    sizeSel.addEventListener("change", function () { if (imgUrl) newGame(); });
  });

  /* ================= 3. excel-compare-sheets ================= */
  function cellText(v) {
    if (v == null) return "";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v).trim();
  }
  function cellsEqual(a, b) {
    var x = cellText(a), y = cellText(b);
    if (x === y) return true;
    if (x !== "" && y !== "" && !isNaN(Number(x)) && !isNaN(Number(y))) return Number(x) === Number(y);
    return false;
  }
  function colLetter(i) {
    var s = "";
    i++;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  /* Pure compare logic (also used by tests). rows are arrays of arrays. */
  function compareSheets(rowsA, rowsB, opts) {
    opts = opts || {};
    var header = opts.header !== false;
    var headA = header && rowsA.length ? rowsA[0].map(cellText) : [];
    var headB = header && rowsB.length ? rowsB[0].map(cellText) : [];
    var dataA = header ? rowsA.slice(1) : rowsA;
    var dataB = header ? rowsB.slice(1) : rowsB;
    var diffs = [], summary = { rowsA: dataA.length, rowsB: dataB.length, changed: 0, added: 0, removed: 0, compared: 0 };
    function colName(i) { return headA[i] || headB[i] || colLetter(i); }
    if (opts.mode === "key") {
      var keyIdx = opts.keyIndex || 0;
      var width = Math.max(headA.length, headB.length,
        dataA.reduce(function (m, r) { return Math.max(m, r.length); }, 0),
        dataB.reduce(function (m, r) { return Math.max(m, r.length); }, 0));
      var mapA = {}, mapB = {}, orderKeys = [];
      dataA.forEach(function (r) {
        var k = cellText(r[keyIdx]);
        if (k === "") return;
        if (!(k in mapA)) orderKeys.push(k);
        mapA[k] = r;
      });
      dataB.forEach(function (r) {
        var k = cellText(r[keyIdx]);
        if (k === "") return;
        if (!(k in mapA) && !(k in mapB)) orderKeys.push(k);
        mapB[k] = r;
      });
      orderKeys.forEach(function (k) {
        var ra = mapA[k], rb = mapB[k];
        if (ra && !rb) {
          summary.removed++;
          diffs.push({ type: "Only in A (removed)", key: k, column: "—", a: ra.map(cellText).join(" | "), b: "" });
        } else if (!ra && rb) {
          summary.added++;
          diffs.push({ type: "Only in B (added)", key: k, column: "—", a: "", b: rb.map(cellText).join(" | ") });
        } else {
          for (var c = 0; c < width; c++) {
            if (c === keyIdx) continue;
            summary.compared++;
            if (!cellsEqual(ra[c], rb[c])) {
              summary.changed++;
              diffs.push({ type: "Changed", key: k, column: colName(c), a: cellText(ra[c]), b: cellText(rb[c]) });
            }
          }
        }
      });
    } else {
      var maxR = Math.max(dataA.length, dataB.length);
      var maxC = Math.max(
        dataA.reduce(function (m, r) { return Math.max(m, r.length); }, 0),
        dataB.reduce(function (m, r) { return Math.max(m, r.length); }, 0));
      for (var r = 0; r < maxR; r++) {
        for (var c2 = 0; c2 < maxC; c2++) {
          summary.compared++;
          var va = dataA[r] ? dataA[r][c2] : "", vb = dataB[r] ? dataB[r][c2] : "";
          if (!cellsEqual(va, vb)) {
            summary.changed++;
            diffs.push({
              type: !dataA[r] ? "Only in B (added)" : (!dataB[r] ? "Only in A (removed)" : "Changed"),
              key: "Row " + (r + (header ? 2 : 1)), column: colName(c2),
              a: cellText(va), b: cellText(vb)
            });
          }
        }
      }
    }
    return { diffs: diffs, summary: summary };
  }

  R("excel-compare-sheets", function (root, h) {
    var files = { A: null, B: null };       // {name, sheets:{name:rows}, sheetNames:[]}
    var sheetSel = { A: h.select([["", "— upload file A first —"]], ""), B: h.select([["", "— upload file B first —"]], "") };
    var mode = h.select([["key", "By key column (match rows by ID / code / name)"], ["cell", "Cell-by-cell (same position)"]], "key");
    var keySel = h.select([["0", "Column A"]], "0");
    var headerChk = h.checkbox("First row is a header", true);
    var out = h.resultBox();
    var lastDiffs = null, lastNames = ["A", "B"];

    function loadFile(which, file) {
      return h.loadScript(h.CDN.xlsx).then(function () { return h.readBuffer(file); }).then(function (buf) {
        var wb = XLSX.read(new Uint8Array(buf), { type: "array", cellDates: true });
        var sheets = {};
        wb.SheetNames.forEach(function (name) {
          var rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: "", raw: true });
          sheets[name] = rows.filter(function (r) { return r.some(function (c) { return cellText(c) !== ""; }); });
        });
        files[which] = { name: file.name, sheets: sheets, sheetNames: wb.SheetNames };
        sheetSel[which].innerHTML = "";
        wb.SheetNames.forEach(function (name) {
          var o = h.el("option", null, h.esc(name + " (" + sheets[name].length + " rows)"));
          o.value = name; sheetSel[which].appendChild(o);
        });
        refreshKeys();
        h.toast("Loaded " + file.name);
      });
    }
    function currentRows(which) {
      if (!files[which]) return null;
      return files[which].sheets[sheetSel[which].value] || files[which].sheets[files[which].sheetNames[0]];
    }
    function refreshKeys() {
      var rows = currentRows("A") || currentRows("B");
      keySel.innerHTML = "";
      var width = rows && rows.length ? Math.max.apply(null, rows.slice(0, 20).map(function (r) { return r.length; })) : 1;
      for (var i = 0; i < width; i++) {
        var label = headerChk.input.checked && rows && rows[0] && cellText(rows[0][i])
          ? colLetter(i) + " — " + cellText(rows[0][i]) : "Column " + colLetter(i);
        var o = h.el("option", null, h.esc(label));
        o.value = String(i); keySel.appendChild(o);
      }
    }
    function compare() {
      var a = currentRows("A"), b = currentRows("B");
      if (!a || !b) throw new Error("Upload both files first (Excel .xlsx/.xls or CSV).");
      if (!a.length || !b.length) throw new Error("One of the selected sheets is empty.");
      var res = compareSheets(a, b, {
        header: headerChk.input.checked, mode: mode.value,
        keyIndex: parseInt(keySel.value, 10) || 0
      });
      lastDiffs = res.diffs;
      lastNames = [files.A.name, files.B.name];
      var s = res.summary;
      var html = h.statsRow([
        ["Rows in A", s.rowsA], ["Rows in B", s.rowsB],
        ["Changed cells", s.changed], ["Only in B", s.added], ["Only in A", s.removed]
      ]);
      if (!res.diffs.length) {
        html += "<p class='note'>✅ No differences found — the two sheets match" +
          (mode.value === "key" ? " for every key." : " cell by cell.") + "</p>";
      } else {
        var shown = res.diffs.slice(0, 500);
        html += h.table(["Type", mode.value === "key" ? "Key" : "Row", "Column", "In A: " + files.A.name, "In B: " + files.B.name],
          shown.map(function (d) { return [d.type, d.key, d.column, d.a, d.b]; }));
        if (res.diffs.length > shown.length)
          html += "<p class='note'>Showing first 500 of " + res.diffs.length + " differences — download the CSV for the full list.</p>";
      }
      h.show(out, html);
    }
    var dropA = h.fileDrop({
      label: "File A — drop Excel/CSV here or click", accept: ".xlsx,.xls,.csv,.ods",
      onFiles: function (f) { return loadFile("A", f[0]); }
    });
    var dropB = h.fileDrop({
      label: "File B — drop Excel/CSV here or click", accept: ".xlsx,.xls,.csv,.ods",
      onFiles: function (f) { return loadFile("B", f[0]); }
    });
    [sheetSel.A, sheetSel.B, headerChk.input].forEach(function (el) {
      el.addEventListener("change", refreshKeys);
    });
    root.append(
      h.note("Compare two Excel or CSV files — price lists, stock sheets, marks, attendance — and see exactly what changed. Match rows by a key column (product code, roll number, employee ID) even if the order changed, or compare cell-by-cell. Files are read only in your browser."),
      h.row(h.field("File A (old / original)", dropA), h.field("File B (new / updated)", dropB)),
      h.row(h.field("Sheet in A", sheetSel.A), h.field("Sheet in B", sheetSel.B)),
      h.row(h.field("Compare mode", mode), h.field("Key column (for key mode)", keySel)),
      h.field("", headerChk.wrap),
      h.actions(
        h.btn("🔍 Compare sheets", compare),
        h.btn("⬇ Download differences (CSV)", function () {
          if (!lastDiffs) throw new Error("Compare the sheets first.");
          var rows = [["Type", "Key / Row", "Column", "In A (" + lastNames[0] + ")", "In B (" + lastNames[1] + ")"]]
            .concat(lastDiffs.map(function (d) { return [d.type, d.key, d.column, d.a, d.b]; }));
          h.downloadText(h.toCsv(rows), "sheet-differences.csv", "text/csv;charset=utf-8");
        }, "ghost")
      ),
      out
    );
  });

  /* ================= 4. kruti-dev-to-unicode ================= */
  /* Kruti Dev 010 stores Hindi as Latin keystrokes drawn by the font.
     Multi-key glyphs first (longest match), then single keys. The ि sign
     (f) is typed BEFORE its consonant cluster and the reph र् (Z) AFTER
     its syllable, so both are parked in placeholders and re-ordered. */
  var KRUTI_MULTI = {
    "vks": "ओ", "vkS": "औ", "vk": "आ", "bZ": "ई", ",s": "ऐ",
    "ks": "ो", "kS": "ौ",
    "[k": "ख", "?k": "घ", ".k": "ण", "Fk": "थ", "/k": "ध",
    "Hk": "भ", "'k": "श", "\"k": "ष", "{k": "क्ष"
  };
  var KRUTI_SINGLE = {
    "d": "क", "x": "ग", "p": "च", "N": "छ", "t": "ज", ">": "झ",
    "V": "ट", "B": "ठ", "M": "ड", "<": "ढ", "r": "त", "n": "द",
    "u": "न", "i": "प", "Q": "फ", "c": "ब", "e": "म", ";": "य",
    "j": "र", "y": "ल", "o": "व", "l": "स", "g": "ह",
    "D": "क्", "[": "ख्", "X": "ग्", "?": "घ्", "P": "च्", "T": "ज्",
    ".": "ण्", "R": "त्", "F": "थ्", "/": "ध्", "U": "न्", "I": "प्",
    "C": "ब्", "H": "भ्", "E": "म्", "Y": "ल्", "O": "व्",
    "'": "श्", "\"": "ष्", "L": "स्", "{": "क्ष्",
    "=": "त्र", "K": "ज्ञ", "J": "श्र", "Ù": "त्त", "|": "द्य",
    "}": "द्व", ")": "द्ध", "ñ": "कृ", "³": "ङ",
    "v": "अ", "b": "इ", "m": "उ", "Å": "ऊ", "_": "ऋ", ",": "ए",
    "k": "ा", "h": "ी", "q": "ु", "w": "ू", "`": "ृ", "s": "े",
    "S": "ै", "a": "ं", "¡": "ँ", "z": "्र", "ª": "्र", "~": "्",
    "+": "़", "A": "।", "]": ",", "-": "."
  };
  var I_PLACE = "\uE000", REPH_PLACE = "\uE001";
  var CONS = "[\\u0915-\\u0939]";
  var CLUSTER = "(?:" + CONS + "\\u093C?\\u094D)*" + CONS + "\\u093C?";
  var SIGNS = "[\\u0900-\\u0903\\u093E-\\u094C]*";

  function krutiToUnicode(input) {
    var s = String(input == null ? "" : input), out = "", i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (ch === "f") { out += I_PLACE; i++; continue; }
      if (ch === "Z") { out += REPH_PLACE; i++; continue; }
      var matched = false;
      for (var len = 3; len >= 2; len--) {
        var sub = s.substr(i, len);
        if (KRUTI_MULTI[sub]) { out += KRUTI_MULTI[sub]; i += len; matched = true; break; }
      }
      if (matched) continue;
      out += KRUTI_SINGLE[ch] != null ? KRUTI_SINGLE[ch] : ch;
      i++;
    }
    /* half letter + vowel sign (e.g. स् + ा) means the full letter + sign */
    out = out.replace(new RegExp("(" + CONS + ")\\u094D([\\u093E-\\u094C])", "g"), "$1$2");
    /* reph: move र् before the syllable it was typed after (ि may lead it) */
    var rephRe = new RegExp("(" + I_PLACE + "?" + CLUSTER + SIGNS + ")" + REPH_PLACE, "g");
    var prev;
    do { prev = out; out = out.replace(rephRe, "र्$1"); } while (out !== prev);
    out = out.split(REPH_PLACE).join("र्");
    /* ि: move after the whole consonant cluster it was typed before */
    var iRe = new RegExp(I_PLACE + "(" + CLUSTER + ")", "g");
    do { prev = out; out = out.replace(iRe, "$1ि"); } while (out !== prev);
    out = out.split(I_PLACE).join("ि");
    /* colon / % directly after a Devanagari letter is the visarga ः */
    out = out.replace(/([ऀ-ॿ])[:%]/g, "$1ः");
    return out;
  }

  var UNICODE_TO_KRUTI = {
    "क": "d", "ख": "[k", "ग": "x", "घ": "?k", "ङ": "³", "च": "p", "छ": "N",
    "ज": "t", "झ": ">", "ट": "V", "ठ": "B", "ड": "M", "ढ": "<", "ण": ".k",
    "त": "r", "थ": "Fk", "द": "n", "ध": "/k", "न": "u", "प": "i", "फ": "Q",
    "ब": "c", "भ": "Hk", "म": "e", "य": ";", "र": "j", "ल": "y", "व": "o",
    "श": "'k", "ष": "\"k", "स": "l", "ह": "g",
    "आ": "vk", "इ": "b", "ई": "bZ", "उ": "m", "ऊ": "Å", "ऋ": "_",
    "ए": ",", "ऐ": ",s", "ओ": "vks", "औ": "vkS", "अ": "v", "ॐ": "vkse~",
    "ा": "k", "ि": "f", "ी": "h", "ु": "q", "ू": "w", "ृ": "`", "े": "s",
    "ै": "S", "ो": "ks", "ौ": "kS", "ं": "a", "ँ": "¡", "ः": "%", "़": "+",
    "्": "~", "।": "A", "॥": "AA",
    "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
    "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
    ",": "]", ".": "-"
  };
  var HALF_TO_KRUTI = [
    ["क्ष्", "{"], ["क्", "D"], ["ख्", "["], ["ग्", "X"], ["घ्", "?"],
    ["च्", "P"], ["ज्", "T"], ["ण्", "."], ["त्", "R"], ["थ्", "F"],
    ["ध्", "/"], ["न्", "U"], ["प्", "I"], ["ब्", "C"], ["भ्", "H"],
    ["म्", "E"], ["ल्", "Y"], ["व्", "O"], ["श्", "'"], ["ष्", "\""], ["स्", "L"]
  ];
  function unicodeToKruti(input) {
    var s = String(input == null ? "" : input);
    s = s.replace(/ट्र/g, "Vª").replace(/ड्र/g, "Mª").replace(/ढ्र/g, "<ª");
    /* ि goes before its cluster, reph र् after its syllable */
    s = s.replace(new RegExp("(" + CLUSTER + ")\\u093F", "g"), "f$1");
    s = s.replace(new RegExp("\\u0930\\u094D(f?" + CLUSTER + SIGNS + ")", "g"), "$1Z");
    s = s.replace(/क्ष/g, "{k").replace(/ज्ञ/g, "K").replace(/श्र/g, "J")
      .replace(/त्र/g, "=").replace(/त्त/g, "Ù").replace(/द्य/g, "|")
      .replace(/द्व/g, "}").replace(/द्ध/g, ")").replace(/कृ/g, "ñ");
    s = s.replace(/्र/g, "z"); /* ra-phala before half forms: प्र = iz, not Ij */
    HALF_TO_KRUTI.forEach(function (p) { s = s.split(p[0]).join(p[1]); });
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      out += UNICODE_TO_KRUTI[ch] != null ? UNICODE_TO_KRUTI[ch] : ch;
    }
    return out;
  }

  R("kruti-dev-to-unicode", function (root, h) {
    var dir = h.select([
      ["k2u", "Kruti Dev 010 → Unicode Hindi (Mangal)"],
      ["u2k", "Unicode Hindi → Kruti Dev 010 (best effort)"]
    ], "k2u");
    var inp = h.textarea("Paste Kruti Dev text here — it looks like English letters, e.g. Hkkjr", 7);
    var outTa = h.textarea("Converted text appears here…", 7);
    outTa.readOnly = true;
    var note = h.el("p", "note", "");
    function convert() {
      var v = inp.value;
      outTa.value = !v ? "" : (dir.value === "k2u" ? krutiToUnicode(v) : unicodeToKruti(v));
      note.textContent = dir.value === "k2u"
        ? "The result is standard Unicode Hindi — it displays in Mangal / Nirmala UI / Noto Sans Devanagari on any phone or computer, and is searchable."
        : "Best-effort reverse conversion: paste the result into Word and set the font to Kruti Dev 010 to see Hindi. Without that font installed it will look like English letters — that is normal. Always proofread names and numbers.";
    }
    inp.addEventListener("input", convert);
    dir.addEventListener("change", convert);
    root.append(
      h.note("Old government, court and typing-test documents typed in the Kruti Dev 010 font look like gibberish (Hkkjr) without the font. Convert them to proper Unicode Hindi here — including the tricky ि matra, reph (र्), half letters and conjuncts like क्ष, त्र, ज्ञ, श्र. Everything runs in your browser."),
      h.field("Direction", dir),
      h.row(h.field("Input", inp), h.field("Converted", outTa)),
      h.actions(
        h.btn("✨ Load sample", function () {
          if (dir.value === "k2u") inp.value = "Hkkjr ,d fo'kky ns'k gSA fgUnh gekjh jktHkk\"kk gSA iz/kkuea=h us dgk fd f'k{kk vkSj d`f\"k ds {ks= esa egRoiw.kZ fu.kZ; fy, x, gSaA";
          else inp.value = "भारत एक विशाल देश है। हिन्दी हमारी राजभाषा है। प्रधानमंत्री ने कहा कि शिक्षा और कृषि के क्षेत्र में महत्वपूर्ण निर्णय लिए गए हैं।";
          convert();
        }, "ghost"),
        h.copyBtn(function () {
          if (!outTa.value) throw new Error("Nothing to copy yet — paste some text first.");
          return outTa.value;
        }, "Copy result"),
        h.btn("⇄ Use result as input", function () {
          if (!outTa.value) throw new Error("Convert something first.");
          inp.value = outTa.value;
          dir.value = dir.value === "k2u" ? "u2k" : "k2u";
          convert();
        }, "ghost"),
        h.btn("⬇ Download .txt", function () {
          if (!outTa.value) throw new Error("Nothing to download yet.");
          h.downloadText(outTa.value, dir.value === "k2u" ? "unicode-hindi.txt" : "kruti-dev.txt");
        }, "ghost")
      ),
      note
    );
    convert();
  });

  /* ================= 5. aadhaar-mask-maker ================= */
  R("aadhaar-mask-maker", function (root, h) {
    var wrap = h.el("div", null, "");
    wrap.style.cssText = "position:relative;max-width:720px;margin:14px auto;display:none;touch-action:none;user-select:none";
    var img = h.el("img", null, "");
    img.style.cssText = "width:100%;display:block;border-radius:10px";
    img.alt = "Your Aadhaar card image (shown only on this device)";
    img.draggable = false;
    wrap.appendChild(img);
    var out = h.resultBox();
    var boxes = [];        // {x,y,w,h} as fractions of image size
    var selected = -1, natural = { w: 0, h: 0 }, objectUrl = "";

    var warn = h.el("div", null, "");
    warn.style.cssText = "border:2px solid #dc2626;border-radius:12px;padding:12px 14px;margin:10px 0;line-height:1.55";
    warn.innerHTML = "🔒 <strong>100% private — your Aadhaar image is never uploaded, stored or read by this site.</strong> " +
      "Masking happens entirely inside your browser tab; close the tab and the image is gone. This tool does not scan or record your Aadhaar number. " +
      "UIDAI advises sharing a <strong>masked Aadhaar</strong> (only the last 4 digits visible) wherever it is accepted. " +
      "<strong>Always open the downloaded file and verify the first 8 digits are fully covered before sharing it with anyone.</strong>";

    function renderBoxes() {
      Array.prototype.slice.call(wrap.querySelectorAll(".mask-box")).forEach(function (e) { e.remove(); });
      boxes.forEach(function (b, i) {
        var d = h.el("div", "mask-box", i === selected ? "✕ drag · corner resizes" : "");
        d.style.cssText = "position:absolute;background:#000;color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;" +
          "cursor:move;border-radius:3px;box-sizing:border-box;" +
          (i === selected ? "outline:2px solid #f59e0b;" : "outline:1px solid rgba(255,255,255,.6);") +
          "left:" + b.x * 100 + "%;top:" + b.y * 100 + "%;width:" + b.w * 100 + "%;height:" + b.h * 100 + "%";
        var handle = h.el("div", null, "");
        handle.style.cssText = "position:absolute;right:-8px;bottom:-8px;width:18px;height:18px;border-radius:50%;background:#f59e0b;cursor:nwse-resize;border:2px solid #fff";
        d.appendChild(handle);
        d.addEventListener("pointerdown", function (e) {
          e.preventDefault();
          selected = i; renderBoxes();
          var resizing = e.target === handle;
          var rect = wrap.getBoundingClientRect();
          var startX = e.clientX, startY = e.clientY, orig = { x: b.x, y: b.y, w: b.w, h: b.h };
          function move(ev) {
            var dx = (ev.clientX - startX) / rect.width, dy = (ev.clientY - startY) / rect.height;
            if (resizing) {
              b.w = Math.min(1 - b.x, Math.max(0.03, orig.w + dx));
              b.h = Math.min(1 - b.y, Math.max(0.02, orig.h + dy));
            } else {
              b.x = Math.min(1 - b.w, Math.max(0, orig.x + dx));
              b.y = Math.min(1 - b.h, Math.max(0, orig.y + dy));
            }
            renderBoxes();
          }
          function up() {
            document.removeEventListener("pointermove", move);
            document.removeEventListener("pointerup", up);
          }
          document.addEventListener("pointermove", move);
          document.addEventListener("pointerup", up);
        });
        wrap.appendChild(d);
      });
    }
    function addBox(x, y, w, ht) {
      boxes.push({ x: x, y: y, w: w, h: ht });
      selected = boxes.length - 1;
      renderBoxes();
    }
    function setImage(url, w, ht) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = url.indexOf("blob:") === 0 ? url : "";
      natural = { w: w, h: ht };
      img.src = url;
      wrap.style.display = "block";
      boxes = []; selected = -1;
      /* starter guides roughly where the number sits on most cards — user must adjust */
      addBox(0.08, 0.72, 0.34, 0.09);
      addBox(0.44, 0.72, 0.20, 0.09);
      selected = -1; renderBoxes();
      h.show(out, "<p class='note'>Two black mask boxes are placed as a starting guide. <strong>Drag them exactly over the first 8 digits</strong> of your Aadhaar number (leave only the last 4 visible), resize with the orange corner dot, and add extra boxes for anything else you want to hide — for example the QR code, address or date of birth.</p>");
    }
    var drop = h.fileDrop({
      label: "Drop your Aadhaar card image or PDF here, or click to choose",
      accept: "image/*,application/pdf",
      onFiles: function (files) {
        var file = files[0];
        if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) {
          return h.loadScript(h.CDN.pdfJs).then(function () {
            pdfjsLib.GlobalWorkerOptions.workerSrc = h.CDN.pdfJsWorker;
            return h.readBuffer(file);
          }).then(function (buf) {
            return pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
          }).then(function (pdf) {
            return pdf.getPage(1);
          }).then(function (page) {
            var vp = page.getViewport({ scale: 2.5 });
            var c = h.canvas(vp.width, vp.height);
            return page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise.then(function () {
              setImage(c.toDataURL("image/png"), c.width, c.height);
              h.toast("First page of the PDF loaded — now position the mask boxes");
            });
          });
        }
        return h.loadImage(file).then(function (r) { setImage(r.url, r.w, r.h); });
      }
    });
    function downloadMasked() {
      if (!natural.w) throw new Error("Upload your Aadhaar image or PDF first.");
      if (!boxes.length) throw new Error("Add at least one mask box over the first 8 digits.");
      var c = h.canvas(natural.w, natural.h), x = c.getContext("2d");
      var image = new Image();
      return new Promise(function (resolve, reject) {
        image.onload = function () {
          x.drawImage(image, 0, 0, natural.w, natural.h);
          x.fillStyle = "#000";
          boxes.forEach(function (b) {
            /* paint slightly larger than shown so no digit edge peeks out */
            var padX = natural.w * 0.004, padY = natural.h * 0.004;
            x.fillRect(b.x * natural.w - padX, b.y * natural.h - padY,
              b.w * natural.w + padX * 2, b.h * natural.h + padY * 2);
          });
          h.canvasBlob(c, "image/png").then(function (blob) {
            h.download(blob, "masked-aadhaar.png");
            h.show(out, "<p class='note'>⬇ Downloaded <strong>masked-aadhaar.png</strong>. <strong>Open it and check carefully</strong> that the first 8 digits (and anything else you masked) are completely blacked out before sharing. The mask is flattened into the image — it cannot be peeled off.</p>");
            resolve();
          }, reject);
        };
        image.onerror = function () { reject(new Error("Could not read the image for export. Try uploading it again.")); };
        image.src = img.src;
      });
    }
    root.append(
      warn, drop, wrap,
      h.actions(
        h.btn("➕ Add mask box", function () {
          if (!natural.w) throw new Error("Upload your Aadhaar image or PDF first.");
          addBox(0.3, 0.4, 0.3, 0.09);
        }, "ghost"),
        h.btn("🗑 Delete selected box", function () {
          if (selected < 0 || !boxes[selected]) throw new Error("Tap a mask box to select it first.");
          boxes.splice(selected, 1); selected = -1; renderBoxes();
        }, "ghost"),
        h.btn("⬇ Download masked image", downloadMasked),
        h.btn("🧹 Clear image from this page", function () {
          boxes = []; selected = -1; natural = { w: 0, h: 0 };
          img.removeAttribute("src"); wrap.style.display = "none"; out.hidden = true;
          if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = ""; }
          h.toast("Image cleared from this page");
        }, "ghost")
      ),
      out,
      h.note("Tip: a straight, well-lit photo works best. If your card photo is tilted, the boxes still work — make them a little taller so every digit is fully covered. Never share your full Aadhaar number or OTP with anyone.")
    );
  });

  /* ================= 6. know-me-quiz-maker ================= */
  function encodeQuiz(quiz) {
    var json = JSON.stringify(quiz);
    var b64 = btoa(unescape(encodeURIComponent(json)));
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decodeQuiz(code) {
    var b64 = String(code || "").trim().replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var quiz = JSON.parse(decodeURIComponent(escape(atob(b64))));
    if (!quiz || !Array.isArray(quiz.qs) || !quiz.qs.length || quiz.qs.length > 20)
      throw new Error("That quiz link looks invalid.");
    quiz.qs.forEach(function (q) {
      if (!q || typeof q.q !== "string" || !Array.isArray(q.opts) || q.opts.length < 2 || q.opts.length > 4 ||
        typeof q.a !== "number" || q.a < 0 || q.a >= q.opts.length)
        throw new Error("That quiz link looks invalid.");
    });
    quiz.t = String(quiz.t || "How well do you know me?");
    quiz.n = String(quiz.n || "");
    return quiz;
  }

  R("know-me-quiz-maker", function (root, h) {
    var container = h.el("div", null, "");
    root.append(
      h.note("Make a “How well do you know me?” quiz and share it as a link — on WhatsApp, Instagram, anywhere. The questions travel inside the link itself, so there is no account and nothing is stored on a server. Friends open the link, answer, and get their score instantly."),
      container
    );

    function quizFromHash() {
      var m = /[#&]q=([A-Za-z0-9\-_]+)/.exec(location.hash || "");
      if (!m) return null;
      try { return decodeQuiz(m[1]); } catch (e) { return null; }
    }

    function showCreator() {
      container.innerHTML = "";
      var nameInp = h.input("text", "", "Your name, e.g. Priya");
      var titleInp = h.input("text", "How well do you know me? 😄", "");
      var qWrap = h.el("div", null, "");
      var linkInp = h.input("text", "", "Your shareable quiz link will appear here");
      linkInp.readOnly = true;
      var out = h.resultBox();
      var blocks = [];

      function addQuestion(qText, opts, answer) {
        if (blocks.length >= 20) throw new Error("Maximum 20 questions per quiz.");
        var box = h.el("div", null, "");
        box.style.cssText = "border:1px solid var(--border,#ddd);border-radius:12px;padding:12px;margin:10px 0";
        var qInp = h.input("text", qText || "", "Question, e.g. What is my favourite food?");
        var optInps = [], radios = [];
        var radioName = "kmq-" + Math.random().toString(36).slice(2, 9);
        for (var i = 0; i < 4; i++) {
          var row = h.el("div", null, "");
          row.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:6px";
          var radio = h.el("input"); radio.type = "radio"; radio.name = radioName;
          radio.checked = (answer || 0) === i;
          radio.title = "Mark as the correct answer";
          var opt = h.input("text", (opts && opts[i]) || "", "Option " + (i + 1) + (i > 1 ? " (optional)" : ""));
          opt.style.flex = "1";
          row.append(radio, opt, h.el("span", "hint", i === 0 ? "← tick the correct one" : ""));
          optInps.push(opt); radios.push(radio);
          box.appendChild(row);
        }
        var removeBtn = h.btn("Remove question", function () {
          blocks = blocks.filter(function (b) { return b.box !== box; });
          box.remove(); renumber();
        }, "ghost");
        var head = h.el("div", null, "");
        head.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px";
        var headLabel = h.el("strong", null, "");
        head.append(headLabel, removeBtn);
        box.insertBefore(head, box.firstChild);
        box.insertBefore(h.field("", qInp), box.children[1]);
        var block = { box: box, qInp: qInp, optInps: optInps, radios: radios, headLabel: headLabel };
        blocks.push(block);
        qWrap.appendChild(box);
        renumber();
      }
      function renumber() {
        blocks.forEach(function (b, i) { b.headLabel.textContent = "Question " + (i + 1); });
      }
      function buildQuiz() {
        var qs = [];
        blocks.forEach(function (b, i) {
          var q = b.qInp.value.trim();
          var opts = [], answer = -1;
          b.optInps.forEach(function (o, j) {
            var v = o.value.trim();
            if (v) { if (b.radios[j].checked) answer = opts.length; opts.push(v); }
          });
          if (!q && !opts.length) return;
          if (!q) throw new Error("Question " + (i + 1) + " is blank.");
          if (opts.length < 2) throw new Error("Question " + (i + 1) + " needs at least 2 options.");
          if (answer < 0) throw new Error("Tick the correct answer for question " + (i + 1) + ".");
          qs.push({ q: q, opts: opts, a: answer });
        });
        if (!qs.length) throw new Error("Add at least one question.");
        return { t: titleInp.value.trim() || "How well do you know me?", n: nameInp.value.trim(), qs: qs };
      }
      function makeLink() {
        var quiz = buildQuiz();
        var base = location.href.split("#")[0];
        linkInp.value = base + "#q=" + encodeQuiz(quiz);
        h.show(out, "<p class='note'>✅ Your quiz link is ready — copy it and share it anywhere. Anyone opening it lands on this page and plays instantly. (The answers are encoded inside the link, so it is for fun — don't put secrets in it!)</p>");
        return linkInp.value;
      }
      addQuestion("What is my favourite food?", ["Pizza", "Biryani", "Masala dosa", "Burger"], 1);
      addQuestion("Which city do I want to visit most?", ["Goa", "Manali", "Jaipur", "Kerala"], 0);
      addQuestion("What do I do first in the morning?", ["Check my phone", "Chai / coffee", "Go for a walk", "Sleep again 😴"], 1);

      var pasteInp = h.input("text", "", "Paste a quiz link someone sent you…");
      container.append(
        h.row(h.field("Your name", nameInp), h.field("Quiz title", titleInp)),
        qWrap,
        h.actions(
          h.btn("➕ Add question", function () { addQuestion("", [], 0); }, "ghost"),
          h.btn("🔗 Create shareable link", makeLink),
          h.copyBtn(function () { return linkInp.value || makeLink(); }, "Copy link"),
          h.btn("▶ Preview / play it myself", function () {
            var quiz = buildQuiz();
            showTaker(quiz);
          }, "ghost")
        ),
        h.field("Your quiz link", linkInp),
        out,
        h.field("Got a quiz link from a friend?", pasteInp),
        h.actions(h.btn("Open that quiz", function () {
          var m = /[#&]q=([A-Za-z0-9\-_]+)/.exec(pasteInp.value) || [null, pasteInp.value.trim()];
          showTaker(decodeQuiz(m[1]));
        }, "ghost"))
      );
    }

    function showTaker(quiz) {
      container.innerHTML = "";
      var title = h.el("h3", null, h.esc(quiz.t));
      var sub = h.el("p", "note", quiz.n
        ? "Answer " + quiz.qs.length + " questions about " + quiz.n + " and see how well you really know them!"
        : "Answer " + quiz.qs.length + " questions and see your score!");
      var form = h.el("div", null, "");
      var chosen = quiz.qs.map(function () { return -1; });
      quiz.qs.forEach(function (q, qi) {
        var box = h.el("div", null, "");
        box.style.cssText = "border:1px solid var(--border,#ddd);border-radius:12px;padding:12px;margin:10px 0";
        box.appendChild(h.el("strong", null, h.esc((qi + 1) + ". " + q.q)));
        q.opts.forEach(function (opt, oi) {
          var label = h.el("label", "check", "");
          label.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:8px;cursor:pointer";
          var radio = h.el("input"); radio.type = "radio"; radio.name = "kmq-take-" + qi;
          radio.addEventListener("change", function () { chosen[qi] = oi; });
          label.append(radio, h.el("span", null, h.esc(opt)));
          box.appendChild(label);
        });
        form.appendChild(box);
      });
      var out = h.resultBox();
      var scoreText = "";
      container.append(title, sub, form,
        h.actions(
          h.btn("🏆 See my score", function () {
            var unanswered = chosen.filter(function (c) { return c < 0; }).length;
            if (unanswered) throw new Error("Answer all questions first (" + unanswered + " left).");
            var score = 0;
            var lines = quiz.qs.map(function (q, qi) {
              var ok = chosen[qi] === q.a;
              if (ok) score++;
              return (ok ? "✅ " : "❌ ") + h.esc(q.q) + "<br><span class='hint'>Your answer: " +
                h.esc(q.opts[chosen[qi]]) + (ok ? "" : " · Correct: " + h.esc(q.opts[q.a])) + "</span>";
            });
            var pct = Math.round(score / quiz.qs.length * 100);
            var verdict = pct === 100 ? "Perfect! You know them inside out 🎉"
              : pct >= 70 ? "Great friend level! 😄"
              : pct >= 40 ? "Not bad — time for a long chai and catch-up ☕"
              : "Hmm… do you two even talk? 😂";
            scoreText = "I scored " + score + "/" + quiz.qs.length + " (" + pct + "%) on \"" + quiz.t + "\"" +
              (quiz.n ? " about " + quiz.n : "") + "! Can you beat me?";
            h.show(out, h.statsRow([["Your score", score + " / " + quiz.qs.length], ["Percentage", pct + "%"]]) +
              "<p><strong>" + h.esc(verdict) + "</strong></p><p>" + lines.join("<br><br>") + "</p>");
            out.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }),
          h.copyBtn(function () {
            if (!scoreText) throw new Error("Finish the quiz to get your score first.");
            return scoreText;
          }, "Copy my score to share"),
          h.btn("✨ Make my own quiz", function () {
            try { history.replaceState(null, "", location.href.split("#")[0]); } catch (e) { /* ignore */ }
            showCreator();
          }, "ghost")
        ),
        out
      );
    }

    var fromLink = quizFromHash();
    if (fromLink) showTaker(fromLink); else showCreator();
  });

  /* ================= 7. hindi-typing-test ================= */
  var HINDI_PASSAGES = [
    "भारत एक विशाल देश है। यहाँ अनेक भाषाएँ बोली जाती हैं और हर राज्य की अपनी संस्कृति है।",
    "सुबह की सैर सेहत के लिए बहुत अच्छी होती है। ताज़ी हवा और हल्की धूप मन को प्रसन्न रखती है।",
    "विद्या सबसे बड़ा धन है। जो मनुष्य पढ़ना लिखना सीख लेता है, उसके लिए सफलता के द्वार खुल जाते हैं।",
    "हमारे गाँव में एक पुराना बरगद का पेड़ है। गर्मियों में बच्चे उसकी छाँव में खेलते हैं और बुज़ुर्ग बैठकर बातें करते हैं।",
    "समय का सदुपयोग करना चाहिए। जो काम आज करना है, उसे कल पर नहीं टालना चाहिए, क्योंकि बीता समय कभी लौटकर नहीं आता।",
    "दिल्ली भारत की राजधानी है। यहाँ लाल किला, कुतुब मीनार और इंडिया गेट जैसे प्रसिद्ध स्थान हैं, जिन्हें देखने देश विदेश से लोग आते हैं।",
    "माँ के हाथ के खाने का स्वाद ही अलग होता है। घर की बनी दाल, रोटी और सब्ज़ी में प्रेम और अपनापन घुला होता है।",
    "किताबें हमारी सबसे अच्छी मित्र होती हैं। वे हमें ज्ञान देती हैं, कल्पना को पंख देती हैं और अकेलेपन में साथ निभाती हैं।",
    "बारिश के मौसम में चारों ओर हरियाली छा जाती है। किसान खेतों में बीज बोते हैं और अच्छी फ़सल की आशा करते हैं।",
    "स्वास्थ्य ही सबसे बड़ी संपत्ति है। संतुलित भोजन, नियमित व्यायाम और पर्याप्त नींद से शरीर स्वस्थ और मन शांत रहता है।",
    "प्रधानमंत्री ने कहा कि शिक्षा और कृषि के क्षेत्र में महत्वपूर्ण निर्णय लिए गए हैं, जिनसे किसानों और विद्यार्थियों को लाभ होगा।",
    "रेलगाड़ी धीरे धीरे स्टेशन से चली। खिड़की के बाहर खेत, नदियाँ और छोटे छोटे गाँव पीछे छूटते जा रहे थे।"
  ];
  R("hindi-typing-test", function (root, h) {
    var durSel = h.select([["30", "30 seconds"], ["60", "1 minute"], ["120", "2 minutes"]], "60");
    var passageEl = h.el("div", null, "");
    passageEl.style.cssText = "font-size:21px;line-height:1.9;border:1px solid var(--border,#ddd);border-radius:12px;padding:16px;margin:12px 0";
    var inp = h.textarea("यहाँ टाइप करना शुरू करें… (टाइमर पहले अक्षर से शुरू होगा)", 4);
    inp.lang = "hi";
    var status = h.el("p", "note", "Choose a duration, then start typing the passage above in Hindi (Devanagari).");
    var out = h.resultBox();
    var target = "", startedAt = 0, timer = null, finished = false, duration = 60;

    function chars(s) { return Array.from(s); }
    function newPassage() {
      var pool = shuffle(HINDI_PASSAGES.slice());
      target = pool.slice(0, 3).join(" ");
      startedAt = 0; finished = false; inp.value = ""; inp.disabled = false;
      duration = parseInt(durSel.value, 10);
      if (timer) { clearInterval(timer); timer = null; }
      out.hidden = true;
      renderPassage();
      status.textContent = "⏱ " + duration + " seconds · Start typing — the timer begins with your first character. Tip: use a Hindi (Devanagari) keyboard or Google Hindi Input.";
    }
    function renderPassage() {
      var typed = chars(inp.value), tgt = chars(target), html = "";
      tgt.forEach(function (ch, i) {
        if (i < typed.length) {
          html += "<span style='color:" + (typed[i] === ch ? "#16a34a" : "#dc2626") +
            (typed[i] === ch ? "" : ";background:rgba(220,38,38,.12)") + "'>" + h.esc(ch) + "</span>";
        } else if (i === typed.length) {
          html += "<span style='background:rgba(245,158,11,.35);border-radius:3px'>" + h.esc(ch) + "</span>";
        } else html += h.esc(ch);
      });
      passageEl.innerHTML = html;
    }
    function finish() {
      if (finished) return;
      finished = true;
      if (timer) { clearInterval(timer); timer = null; }
      inp.disabled = true;
      var typed = chars(inp.value), tgt = chars(target);
      var correct = 0;
      typed.forEach(function (ch, i) { if (ch === tgt[i]) correct++; });
      var minutes = duration / 60;
      var wpm = Math.round((correct / 5) / minutes);
      var grossWpm = Math.round((typed.length / 5) / minutes);
      var accuracy = typed.length ? Math.round(correct / typed.length * 100) : 0;
      var verdict = wpm >= 35 ? "Excellent — exam-ready speed! 🏆"
        : wpm >= 25 ? "Very good Hindi typing speed 👍"
        : wpm >= 15 ? "Good progress — keep practising daily 🙂"
        : "Keep going — accuracy first, speed will follow 🌱";
      h.show(out, h.statsRow([
        ["Net speed", wpm + " WPM"], ["Gross speed", grossWpm + " WPM"],
        ["Accuracy", accuracy + "%"], ["Correct characters", correct + " / " + typed.length]
      ]) + "<p><strong>" + h.esc(verdict) + "</strong></p>" +
        "<p class='note'>Net WPM counts only correct characters (5 characters = 1 word), the way Hindi typing tests in SSC, court and CPCT-style exams usually measure it.</p>");
      status.textContent = "⏰ Time up! Press “New passage” to try again.";
    }
    inp.addEventListener("input", function () {
      if (finished) return;
      if (!startedAt && inp.value) {
        startedAt = Date.now();
        duration = parseInt(durSel.value, 10);
        timer = setInterval(function () {
          if (!document.contains(passageEl)) { clearInterval(timer); timer = null; return; }
          var left = duration - (Date.now() - startedAt) / 1000;
          if (left <= 0) finish();
          else status.textContent = "⏱ " + Math.ceil(left) + " seconds left · " + chars(inp.value).length + " characters typed";
        }, 250);
      }
      /* keep enough passage ahead of fast typists */
      if (chars(inp.value).length > chars(target).length - 40) {
        target += " " + HINDI_PASSAGES[Math.floor(Math.random() * HINDI_PASSAGES.length)];
      }
      renderPassage();
    });
    durSel.addEventListener("change", newPassage);
    root.append(
      h.note("Test your Hindi (Devanagari) typing speed for SSC, court, CPCT and other government typing tests — or just for fun. Green letters are correct, red are mistakes."),
      h.row(h.field("Duration", durSel)),
      passageEl,
      h.field("Type here", inp),
      h.actions(
        h.btn("↺ New passage / restart", newPassage),
        h.btn("⏹ Finish now", function () {
          if (!startedAt) throw new Error("Start typing first.");
          duration = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          finish();
        }, "ghost")
      ),
      status, out
    );
    newPassage();
  });

  /* exposed for sanity tests */
  window.TFA.batch7Useful = {
    krutiToUnicode: krutiToUnicode,
    unicodeToKruti: unicodeToKruti,
    compareSheets: compareSheets,
    encodeQuiz: encodeQuiz,
    decodeQuiz: decodeQuiz
  };
})();
