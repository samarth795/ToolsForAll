/* ToolsForAll — Text tools. Browser-only. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function mkOut(h, rows) { var o = h.textarea("Result will appear here…", rows || 8); o.readOnly = true; return o; }
  function outActions(h, out, name) {
    return h.actions(
      h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet — add some text first."); return out.value; }),
      h.btn("Download .txt", function () { if (!out.value) throw new Error("Nothing to download yet."); h.downloadText(out.value, name || "result.txt"); }, "ghost")
    );
  }
  function linesOf(t) { return t.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n"); }

  /* ---------------- word-counter ---------------- */
  R("word-counter", function (root, h) {
    var ta = h.textarea("Type or paste your text here…", 10);
    var box = h.resultBox(); var top = h.resultBox();
    root.append(h.field("Your text", ta), box, top);
    function upd() {
      var t = ta.value;
      var words = t.trim() ? t.trim().split(/\s+/) : [];
      var sentences = (t.match(/[^.!?…]+[.!?…]+/g) || []).length || (t.trim() ? 1 : 0);
      var paras = t.trim() ? t.trim().split(/\n\s*\n/).filter(function (p) { return p.trim(); }).length : 0;
      var readMin = words.length / 200, speakMin = words.length / 130;
      function fmt(m) { if (!m) return "0 sec"; if (m < 1) return Math.max(1, Math.round(m * 60)) + " sec"; return m.toFixed(1).replace(/\.0$/, "") + " min"; }
      var longest = words.reduce(function (a, w) { return w.length > a.length ? w : a; }, "");
      h.show(box, h.statsRow([
        ["Words", h.fmtNum(words.length, 0)], ["Characters", h.fmtNum(t.length, 0)],
        ["Chars (no spaces)", h.fmtNum(t.replace(/\s/g, "").length, 0)],
        ["Sentences", h.fmtNum(sentences, 0)], ["Paragraphs", h.fmtNum(paras, 0)],
        ["Lines", h.fmtNum(t ? linesOf(t).length : 0, 0)],
        ["Reading time", fmt(readMin)], ["Speaking time", fmt(speakMin)],
        ["Avg word length", words.length ? (words.join("").length / words.length).toFixed(1) : "0"],
        ["Longest word", longest || "—"]
      ]));
      var freq = {};
      words.forEach(function (w) { var k = w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""); if (k.length > 2) freq[k] = (freq[k] || 0) + 1; });
      var topWords = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 10);
      if (topWords.length && words.length > 9) {
        h.show(top, "<h3>Most used words</h3>" + h.table(["Word", "Count", "Density"],
          topWords.map(function (w) { return [w, freq[w], (freq[w] / words.length * 100).toFixed(1) + "%"]; })));
      } else top.hidden = true;
    }
    ta.addEventListener("input", upd); upd();
  });

  /* ---------------- case-converter ---------------- */
  R("case-converter", function (root, h) {
    var inp = h.textarea("Type or paste text to convert…", 7), out = mkOut(h, 7);
    var mode = "title";
    function words(t) { return t.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []; }
    function cap(w) { return w ? w[0].toUpperCase() + w.slice(1) : w; }
    var conv = {
      upper: function (t) { return t.toUpperCase(); },
      lower: function (t) { return t.toLowerCase(); },
      title: function (t) { return t.toLowerCase().replace(/(^|[\s(\["'/-])(\p{L})/gu, function (m, a, b) { return a + b.toUpperCase(); }); },
      sentence: function (t) { return t.toLowerCase().replace(/(^\s*\p{L}|[.!?]\s+\p{L})/gu, function (m) { return m.toUpperCase(); }); },
      capitalize: function (t) { return t.toLowerCase().replace(/(^|\s)(\S)/g, function (m, a, b) { return a + b.toUpperCase(); }); },
      camel: function (t) { return words(t).map(function (w, i) { return i ? cap(w) : w; }).join(""); },
      pascal: function (t) { return words(t).map(cap).join(""); },
      snake: function (t) { return words(t).join("_"); },
      kebab: function (t) { return words(t).join("-"); },
      constant: function (t) { return words(t).join("_").toUpperCase(); },
      alternating: function (t) { var i = 0; return t.replace(/\p{L}/gu, function (c) { return (i++ % 2) ? c.toUpperCase() : c.toLowerCase(); }); },
      inverse: function (t) { return t.replace(/\p{L}/gu, function (c) { return c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase(); }); }
    };
    var labels = [["upper", "UPPERCASE"], ["lower", "lowercase"], ["title", "Title Case"], ["sentence", "Sentence case"],
      ["capitalize", "Capitalize Each Word"], ["camel", "camelCase"], ["pascal", "PascalCase"], ["snake", "snake_case"],
      ["kebab", "kebab-case"], ["constant", "CONSTANT_CASE"], ["alternating", "aLtErNaTiNg"], ["inverse", "InVeRsE"]];
    var btns = labels.map(function (p) {
      return h.btn(p[1], function () { mode = p[0]; upd(); }, p[0] === mode ? "primary" : "ghost");
    });
    function upd() {
      out.value = inp.value ? conv[mode](inp.value) : "";
      btns.forEach(function (b, i) { b.className = "btn " + (labels[i][0] === mode ? "primary" : "ghost"); });
    }
    root.append(h.field("Your text", inp), h.actions.apply(null, btns), h.field("Converted text", out), outActions(h, out, "converted.txt"));
    inp.addEventListener("input", upd); upd();
  });

  /* ---------------- remove-duplicate-lines ---------------- */
  R("remove-duplicate-lines", function (root, h) {
    var inp = h.textarea("Paste your list — one item per line…", 9), out = mkOut(h, 9), box = h.resultBox();
    var cs = h.checkbox("Case-sensitive", false), trim = h.checkbox("Trim spaces on each line", true),
        empty = h.checkbox("Remove empty lines", true), keepLast = h.checkbox("Keep last occurrence", false);
    function upd() {
      var ls = linesOf(inp.value);
      if (trim.input.checked) ls = ls.map(function (l) { return l.trim(); });
      if (empty.input.checked) ls = ls.filter(function (l) { return l !== ""; });
      var seen = {}, res = [];
      var seq = keepLast.input.checked ? ls.slice().reverse() : ls;
      seq.forEach(function (l) { var k = cs.input.checked ? l : l.toLowerCase(); if (!seen[k]) { seen[k] = 1; res.push(l); } });
      if (keepLast.input.checked) res.reverse();
      out.value = res.join("\n");
      h.show(box, h.statsRow([["Original lines", ls.length], ["Unique lines", res.length], ["Duplicates removed", ls.length - res.length]]));
    }
    root.append(h.field("Your list", inp), h.row(cs.wrap, trim.wrap, empty.wrap, keepLast.wrap),
      h.field("Without duplicates", out), outActions(h, out, "unique-lines.txt"), box);
    on([inp, cs.input, trim.input, empty.input, keepLast.input], upd); upd();
  });

  /* ---------------- sort-lines ---------------- */
  R("sort-lines", function (root, h) {
    var inp = h.textarea("Paste lines to sort — one per line…", 9), out = mkOut(h, 9);
    var mode = h.select([["az", "A → Z"], ["za", "Z → A"], ["len-asc", "Shortest first"], ["len-desc", "Longest first"],
      ["num-asc", "Numbers: low → high"], ["num-desc", "Numbers: high → low"], ["reverse", "Reverse order"], ["shuffle", "Shuffle (random)"]], "az");
    var ci = h.checkbox("Ignore case", true), empty = h.checkbox("Remove empty lines", true), dedupe = h.checkbox("Remove duplicates", false);
    function upd() {
      var ls = linesOf(inp.value).map(function (l) { return l.trim(); });
      if (empty.input.checked) ls = ls.filter(Boolean);
      if (dedupe.input.checked) ls = ls.filter(function (l, i) { return ls.indexOf(l) === i; });
      var coll = new Intl.Collator(undefined, { sensitivity: ci.input.checked ? "base" : "variant", numeric: true });
      var m = mode.value;
      if (m === "az") ls.sort(coll.compare);
      else if (m === "za") ls.sort(function (a, b) { return coll.compare(b, a); });
      else if (m === "len-asc") ls.sort(function (a, b) { return a.length - b.length || coll.compare(a, b); });
      else if (m === "len-desc") ls.sort(function (a, b) { return b.length - a.length || coll.compare(a, b); });
      else if (m === "num-asc" || m === "num-desc") ls.sort(function (a, b) {
        var na = parseFloat(a.replace(/[^0-9.\-]/g, "")), nb = parseFloat(b.replace(/[^0-9.\-]/g, ""));
        if (isNaN(na) && isNaN(nb)) return coll.compare(a, b);
        if (isNaN(na)) return 1; if (isNaN(nb)) return -1;
        return m === "num-asc" ? na - nb : nb - na;
      });
      else if (m === "reverse") ls.reverse();
      else if (m === "shuffle") for (var i = ls.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = ls[i]; ls[i] = ls[j]; ls[j] = t; }
      out.value = ls.join("\n");
    }
    var reshuffle = h.btn("Sort again", upd, "ghost");
    root.append(h.field("Your lines", inp), h.row(h.field("Sort by", mode)),
      h.row(ci.wrap, empty.wrap, dedupe.wrap), h.field("Sorted lines", out),
      h.actions(h.copyBtn(function () { return out.value; }), reshuffle,
        h.btn("Download .txt", function () { h.downloadText(out.value, "sorted.txt"); }, "ghost")));
    on([inp, mode, ci.input, empty.input, dedupe.input], upd); upd();
  });

  /* ---------------- remove-extra-spaces ---------------- */
  R("remove-extra-spaces", function (root, h) {
    var inp = h.textarea("Paste messy text with  double   spaces…", 9), out = mkOut(h, 9), box = h.resultBox();
    var collapse = h.checkbox("Collapse multiple spaces to one", true),
        trimLines = h.checkbox("Trim each line", true),
        blank = h.checkbox("Remove blank lines", false),
        tabs = h.checkbox("Convert tabs to spaces", true),
        punct = h.checkbox("Fix space before punctuation (word . → word.)", true);
    function upd() {
      var t = inp.value, before = t.length;
      if (tabs.input.checked) t = t.replace(/\t/g, " ");
      var ls = linesOf(t);
      if (collapse.input.checked) ls = ls.map(function (l) { return l.replace(/ {2,}/g, " "); });
      if (trimLines.input.checked) ls = ls.map(function (l) { return l.trim(); });
      if (blank.input.checked) ls = ls.filter(function (l) { return l.trim() !== ""; });
      t = ls.join("\n");
      if (punct.input.checked) t = t.replace(/ +([.,!?;:%)\]])/g, "$1").replace(/([(\[]) +/g, "$1");
      out.value = t;
      h.show(box, h.statsRow([["Characters before", before], ["Characters after", t.length], ["Characters removed", Math.max(0, before - t.length)]]));
    }
    root.append(h.field("Your text", inp), h.row(collapse.wrap, trimLines.wrap, blank.wrap, tabs.wrap, punct.wrap),
      h.field("Cleaned text", out), outActions(h, out, "cleaned.txt"), box);
    on([inp, collapse.input, trimLines.input, blank.input, tabs.input, punct.input], upd); upd();
  });

  /* ---------------- find-and-replace ---------------- */
  R("find-and-replace", function (root, h) {
    var inp = h.textarea("Paste your text…", 8), out = mkOut(h, 8), box = h.resultBox();
    var find = h.input("text", "", "Find…"), repl = h.input("text", "", "Replace with…");
    var regex = h.checkbox("Use regular expression", false), cs = h.checkbox("Case-sensitive", false),
        whole = h.checkbox("Whole words only", false);
    function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    function upd() {
      if (!find.value) { out.value = inp.value; box.hidden = true; return; }
      try {
        var pat = regex.input.checked ? find.value : escRe(find.value);
        if (whole.input.checked) pat = "\\b(?:" + pat + ")\\b";
        var re = new RegExp(pat, "g" + (cs.input.checked ? "" : "i"));
        var matches = inp.value.match(re);
        out.value = inp.value.replace(re, repl.value);
        h.show(box, h.statsRow([["Matches found", matches ? matches.length : 0]]));
      } catch (e) {
        out.value = "";
        h.show(box, "<p class='note'>⚠️ Invalid pattern: " + h.esc(e.message) + "</p>");
      }
    }
    root.append(h.field("Your text", inp),
      h.row(h.field("Find", find), h.field("Replace with", repl, regex.input.checked ? "" : "Tip: leave empty to delete matches")),
      h.row(regex.wrap, cs.wrap, whole.wrap), h.field("Result", out), outActions(h, out, "replaced.txt"), box);
    on([inp, find, repl, regex.input, cs.input, whole.input], upd); upd();
  });

  /* ---------------- text-diff ---------------- */
  R("text-diff", function (root, h) {
    var a = h.textarea("Original text…", 9), b = h.textarea("Changed text…", 9), box = h.resultBox();
    var ignWs = h.checkbox("Ignore extra whitespace", false), ignCase = h.checkbox("Ignore case", false);
    function norm(s) { var x = s; if (ignWs.input.checked) x = x.trim().replace(/\s+/g, " "); if (ignCase.input.checked) x = x.toLowerCase(); return x; }
    function diff() {
      var A = linesOf(a.value), B = linesOf(b.value);
      if (!a.value && !b.value) { box.hidden = true; return; }
      if (A.length * B.length > 4000000) { h.show(box, "<p class='note'>⚠️ Texts are too large to compare line-by-line here (keep each under ~2,000 lines).</p>"); return; }
      var n = A.length, m = B.length, dp = [], i, j;
      for (i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
      for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--)
        dp[i][j] = norm(A[i]) === norm(B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      var html = "", add = 0, del = 0, same = 0; i = 0; j = 0;
      while (i < n && j < m) {
        if (norm(A[i]) === norm(B[j])) { html += "<div>" + (h.esc(A[i]) || "&nbsp;") + "</div>"; same++; i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { html += "<div class='diff-del'>− " + (h.esc(A[i]) || "&nbsp;") + "</div>"; del++; i++; }
        else { html += "<div class='diff-add'>+ " + (h.esc(B[j]) || "&nbsp;") + "</div>"; add++; j++; }
      }
      while (i < n) { html += "<div class='diff-del'>− " + (h.esc(A[i++]) || "&nbsp;") + "</div>"; del++; }
      while (j < m) { html += "<div class='diff-add'>+ " + (h.esc(B[j++]) || "&nbsp;") + "</div>"; add++; }
      var pct = (n + m) ? Math.round(same * 2 / (n + m) * 100) : 100;
      h.show(box, h.statsRow([["Lines added", add], ["Lines removed", del], ["Unchanged", same], ["Similarity", pct + "%"]]) +
        "<pre style='font-family:inherit'>" + html + "</pre>");
    }
    var timer;
    function deb() { clearTimeout(timer); timer = setTimeout(diff, 250); }
    root.append(h.row(h.field("Original text", a), h.field("Changed text", b)),
      h.row(ignWs.wrap, ignCase.wrap), h.actions(h.btn("Compare", diff)), box);
    on([a, b], deb); on([ignWs.input, ignCase.input], diff);
  });

  /* ---------------- lorem-ipsum ---------------- */
  R("lorem-ipsum", function (root, h) {
    var WORDS = ("lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum perspiciatis unde omnis iste natus error voluptatem accusantium doloremque laudantium totam rem aperiam eaque ipsa quae ab illo inventore veritatis quasi architecto beatae vitae dicta explicabo nemo enim ipsam voluptatem quia voluptas aspernatur odit aut fugit consequuntur magni dolores eos ratione sequi nesciunt neque porro quisquam numquam eius modi tempora incidunt magnam quaerat").split(" ");
    var count = h.input("number", 3); count.min = 1; count.max = 100;
    var type = h.select([["paragraphs", "Paragraphs"], ["sentences", "Sentences"], ["words", "Words"]], "paragraphs");
    var start = h.checkbox("Start with “Lorem ipsum dolor sit amet…”", true);
    var out = mkOut(h, 10), box = h.resultBox();
    function rnd(n) { return Math.floor(Math.random() * n); }
    function sentence(first) {
      var len = 6 + rnd(10), ws = [];
      for (var i = 0; i < len; i++) ws.push(WORDS[rnd(WORDS.length)]);
      if (first && start.input.checked) ws = ["lorem", "ipsum", "dolor", "sit", "amet"].concat(ws.slice(5));
      var s = ws.join(" "); if (rnd(3) === 0 && len > 8) s = ws.slice(0, 4).join(" ") + ", " + ws.slice(4).join(" ");
      return s[0].toUpperCase() + s.slice(1) + ".";
    }
    function gen() {
      var n = Math.max(1, Math.min(500, parseInt(count.value, 10) || 1)), parts = [], i, j;
      if (type.value === "words") {
        var ws = []; for (i = 0; i < n; i++) ws.push(WORDS[rnd(WORDS.length)]);
        if (start.input.checked && n >= 5) ws.splice(0, 5, "lorem", "ipsum", "dolor", "sit", "amet");
        out.value = ws.join(" ");
      } else if (type.value === "sentences") {
        for (i = 0; i < n; i++) parts.push(sentence(i === 0));
        out.value = parts.join(" ");
      } else {
        for (i = 0; i < n; i++) { var ss = []; var k = 3 + rnd(4); for (j = 0; j < k; j++) ss.push(sentence(i === 0 && j === 0)); parts.push(ss.join(" ")); }
        out.value = parts.join("\n\n");
      }
      h.show(box, h.statsRow([["Words", out.value.trim().split(/\s+/).length], ["Characters", out.value.length]]));
    }
    root.append(h.row(h.field("How many?", count), h.field("Generate", type)), h.row(start.wrap),
      h.actions(h.btn("Generate", gen)), h.field("Placeholder text", out), outActions(h, out, "lorem-ipsum.txt"), box);
    on([count, type, start.input], gen); gen();
  });

  /* ---------------- slug-generator ---------------- */
  R("slug-generator", function (root, h) {
    var inp = h.textarea("Enter a title — or one title per line…\ne.g. 10 Best Cafés in Mumbai (2026 Guide!)", 6), out = mkOut(h, 6);
    var sep = h.select([["-", "Hyphen  my-post-title"], ["_", "Underscore  my_post_title"]], "-");
    var maxLen = h.input("number", 0); maxLen.min = 0; maxLen.placeholder = "0 = no limit";
    var stop = h.checkbox("Remove stop words (the, a, and, of…)", false);
    var STOP = { the: 1, a: 1, an: 1, and: 1, or: 1, of: 1, to: 1, in: 1, on: 1, for: 1, with: 1, is: 1, are: 1, at: 1, by: 1, from: 1, as: 1, it: 1, its: 1, this: 1, that: 1, be: 1, you: 1, your: 1, how: 1, what: 1, why: 1, when: 1 };
    function slug(t) {
      var s = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
      var ws = s ? s.split(" ") : [];
      if (stop.input.checked && ws.length > 1) { var f = ws.filter(function (w) { return !STOP[w]; }); if (f.length) ws = f; }
      s = ws.join(sep.value);
      var max = parseInt(maxLen.value, 10) || 0;
      if (max > 0 && s.length > max) { s = s.slice(0, max); var cut = s.lastIndexOf(sep.value); if (cut > 0) s = s.slice(0, cut); }
      return s;
    }
    function upd() { out.value = linesOf(inp.value).map(slug).join("\n"); }
    root.append(h.field("Title(s)", inp),
      h.row(h.field("Separator", sep), h.field("Max length (characters)", maxLen)),
      h.row(stop.wrap), h.field("URL slug(s)", out), outActions(h, out, "slugs.txt"));
    on([inp, sep, maxLen, stop.input], upd); upd();
  });

  /* ---------------- reverse-text ---------------- */
  R("reverse-text", function (root, h) {
    var inp = h.textarea("Type or paste text to reverse…", 8), out = mkOut(h, 8);
    var mode = h.select([["chars", "Reverse all characters"], ["words", "Reverse word order"],
      ["each-word", "Reverse each word"], ["lines", "Reverse line order"], ["sentences", "Reverse sentence order"]], "chars");
    function upd() {
      var t = inp.value, m = mode.value;
      if (m === "chars") out.value = Array.from(t).reverse().join("");
      else if (m === "words") out.value = t.split(/(\s+)/).reverse().join("");
      else if (m === "each-word") out.value = t.replace(/\S+/g, function (w) { return Array.from(w).reverse().join(""); });
      else if (m === "lines") out.value = linesOf(t).reverse().join("\n");
      else out.value = (t.match(/[^.!?]+[.!?]*\s*/g) || []).map(function (s) { return s.trim(); }).filter(Boolean).reverse().join(" ");
    }
    root.append(h.field("Your text", inp), h.row(h.field("Reverse by", mode)),
      h.field("Reversed text", out), outActions(h, out, "reversed.txt"));
    on([inp, mode], upd); upd();
  });

  /* ---------------- remove-line-breaks ---------------- */
  R("remove-line-breaks", function (root, h) {
    var inp = h.textarea("Paste text copied from a PDF or email with\nbroken lines like this…", 9), out = mkOut(h, 9);
    var keepPara = h.checkbox("Keep paragraph breaks (blank lines)", true),
        hyphen = h.checkbox("Join hyphenated words (exam-\nple → example)", true),
        collapse = h.checkbox("Collapse extra spaces", true);
    var joiner = h.select([[" ", "Replace breaks with a space"], ["", "Remove breaks completely"], [", ", "Replace breaks with comma + space"]], " ");
    function upd() {
      var t = inp.value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      if (hyphen.input.checked) t = t.replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2");
      if (keepPara.input.checked) {
        t = t.split(/\n\s*\n/).map(function (p) { return p.split("\n").map(function (l) { return l.trim(); }).filter(Boolean).join(joiner.value); }).join("\n\n");
      } else {
        t = t.split("\n").map(function (l) { return l.trim(); }).filter(Boolean).join(joiner.value);
      }
      if (collapse.input.checked) t = t.replace(/ {2,}/g, " ");
      out.value = t;
    }
    root.append(h.field("Your text", inp), h.row(h.field("Line breaks", joiner)),
      h.row(keepPara.wrap, hyphen.wrap, collapse.wrap), h.field("Joined text", out), outActions(h, out, "joined.txt"));
    on([inp, joiner, keepPara.input, hyphen.input, collapse.input], upd); upd();
  });

  /* ---------------- text-to-speech ---------------- */
  R("text-to-speech", function (root, h) {
    if (!("speechSynthesis" in window)) {
      root.append(h.note("Sorry — your browser does not support text-to-speech. Try Chrome, Edge or Safari."));
      return;
    }
    var inp = h.textarea("Type or paste the text you want to hear…", 8);
    inp.value = "Hello! Welcome to ToolsForAll. Type anything here and I will read it aloud for you.";
    var voice = h.select([["", "Default voice"]], ""), box = h.resultBox();
    var rate = h.range(0.5, 2, 1, 0.1), pitch = h.range(0, 2, 1, 0.1), vol = h.range(0, 1, 1, 0.1);
    var rateL = h.el("span", "hint", "1.0×"), pitchL = h.el("span", "hint", "1.0"), volL = h.el("span", "hint", "100%");
    function loadVoices() {
      var vs = speechSynthesis.getVoices(); if (!vs.length) return;
      var cur = voice.value; voice.innerHTML = "";
      var def = h.el("option", null, "Default voice"); def.value = ""; voice.appendChild(def);
      vs.forEach(function (v, i) {
        var o = h.el("option", null, h.esc(v.name + " (" + v.lang + ")")); o.value = String(i);
        voice.appendChild(o);
      });
      voice.value = cur;
    }
    loadVoices(); speechSynthesis.addEventListener("voiceschanged", loadVoices);
    var pauseBtn;
    function status(msg) { h.show(box, "<p class='note'>" + h.esc(msg) + "</p>"); }
    function play() {
      var t = inp.value.trim();
      if (!t) throw new Error("Type some text first.");
      speechSynthesis.cancel();
      /* Chunk long text at sentence boundaries — some browsers cut off long utterances. */
      var chunks = t.match(/[^.!?\n]+[.!?\n]*/g) || [t], buf = "", parts = [];
      chunks.forEach(function (c) { if ((buf + c).length > 220) { if (buf) parts.push(buf); buf = c; } else buf += c; });
      if (buf.trim()) parts.push(buf);
      var vs = speechSynthesis.getVoices();
      parts.forEach(function (p, idx) {
        var u = new SpeechSynthesisUtterance(p.trim());
        if (voice.value !== "" && vs[+voice.value]) u.voice = vs[+voice.value];
        u.rate = +rate.value; u.pitch = +pitch.value; u.volume = +vol.value;
        if (idx === parts.length - 1) u.onend = function () { status("Finished reading."); pauseBtn.textContent = "⏸ Pause"; };
        u.onerror = function (e) { if (e.error !== "canceled" && e.error !== "interrupted") status("Speech error: " + e.error); };
        speechSynthesis.speak(u);
      });
      pauseBtn.textContent = "⏸ Pause";
      status("Reading aloud… (" + t.split(/\s+/).length + " words)");
    }
    pauseBtn = h.btn("⏸ Pause", function () {
      if (speechSynthesis.paused) { speechSynthesis.resume(); pauseBtn.textContent = "⏸ Pause"; status("Reading aloud…"); }
      else if (speechSynthesis.speaking) { speechSynthesis.pause(); pauseBtn.textContent = "▶ Resume"; status("Paused."); }
      else h.toast("Nothing is playing right now.");
    }, "ghost");
    root.append(h.field("Text to read aloud", inp), h.field("Voice", voice),
      h.row(h.field("Speed", rate), h.field("Pitch", pitch), h.field("Volume", vol)),
      h.row(rateL, pitchL, volL),
      h.actions(h.btn("▶ Play", play), pauseBtn,
        h.btn("⏹ Stop", function () { speechSynthesis.cancel(); pauseBtn.textContent = "⏸ Pause"; status("Stopped."); }, "danger")),
      box);
    rate.addEventListener("input", function () { rateL.textContent = (+rate.value).toFixed(1) + "×"; });
    pitch.addEventListener("input", function () { pitchL.textContent = (+pitch.value).toFixed(1); });
    vol.addEventListener("input", function () { volL.textContent = Math.round(vol.value * 100) + "%"; });
  });

  /* ---------------- extract-emails-urls ---------------- */
  R("extract-emails-urls", function (root, h) {
    var inp = h.textarea("Paste any text — a webpage copy, document or email thread…", 9);
    var emails = mkOut(h, 6), urls = mkOut(h, 6), box = h.resultBox();
    var dedupe = h.checkbox("Remove duplicates", true), sort = h.checkbox("Sort A–Z", true);
    function clean(list, lower) {
      var r = list.map(function (x) { return lower ? x.toLowerCase() : x; });
      if (dedupe.input.checked) r = r.filter(function (x, i) { return r.indexOf(x) === i; });
      if (sort.input.checked) r.sort();
      return r;
    }
    function upd() {
      var t = inp.value;
      var em = clean(t.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [], true);
      var ur = clean((t.match(/(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi) || [])
        .map(function (u) { return u.replace(/[.,;:!?]+$/, ""); }), false);
      emails.value = em.join("\n"); urls.value = ur.join("\n");
      h.show(box, h.statsRow([["Emails found", em.length], ["URLs found", ur.length]]));
    }
    root.append(h.field("Your text", inp), h.row(dedupe.wrap, sort.wrap), box,
      h.field("Email addresses", emails),
      h.actions(h.copyBtn(function () { if (!emails.value) throw new Error("No emails found."); return emails.value; }, "Copy emails"),
        h.btn("Download emails .txt", function () { if (!emails.value) throw new Error("No emails found."); h.downloadText(emails.value, "emails.txt"); }, "ghost")),
      h.field("URLs", urls),
      h.actions(h.copyBtn(function () { if (!urls.value) throw new Error("No URLs found."); return urls.value; }, "Copy URLs"),
        h.btn("Download URLs .txt", function () { if (!urls.value) throw new Error("No URLs found."); h.downloadText(urls.value, "urls.txt"); }, "ghost")));
    on([inp, dedupe.input, sort.input], upd); upd();
  });
})();
