/* ToolsForAll batch 8 (Daily & Fun): Shabd — a Hindi/Gujarati daily word game.
   Curated 4-akshar words (grapheme clusters, so matras/conjuncts stay together),
   6 guesses, deterministic daily word, practice mode, emoji-grid sharing. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* [Hindi (Devanagari), Gujarati, English meaning] — every word is exactly
     4 grapheme clusters in both scripts (verified in tests). */
  var ENTRIES = [
    ["विद्यालय", "વિદ્યાલય", "school"], ["समाचार", "સમાચાર", "news"], ["परिवार", "પરિવાર", "family"],
    ["दूधवाला", "દૂધવાળો", "milkman"], ["स्वतंत्रता", "સ્વતંત્રતા", "freedom"], ["भारतीय", "ભારતીય", "Indian"],
    ["गुजराती", "ગુજરાતી", "Gujarati"], ["महाराष्ट्र", "મહારાષ્ટ્ર", "Maharashtra"], ["राजस्थान", "રાજસ્થાન", "Rajasthan"],
    ["कर्नाटक", "કર્ણાટક", "Karnataka"], ["तरकारी", "શાકભાજી", "vegetables"], ["दरवाजा", "દરવાજો", "door"],
    ["मोहब्बत", "મોહબ્બત", "love"], ["अध्यापक", "અધ્યાપક", "teacher"], ["अस्पताल", "હોસ્પિટલ", "hospital"],
    ["समझना", "સમજવું", "to understand"], ["नफरत", "નફરત", "hatred"], ["परतंत्र", "પરતંત્ર", "dependent"],
    ["असफल", "અસફળ", "unsuccessful"], ["सोमवार", "સોમવાર", "Monday"], ["बुधवार", "બુધવાર", "Wednesday"],
    ["गुरुवार", "ગુરુવાર", "Thursday"], ["शुक्रवार", "શુક્રવાર", "Friday"], ["शनिवार", "શનિવાર", "Saturday"],
    ["रविवार", "રવિવાર", "Sunday"], ["जनवरी", "જાન્યુઆરી", "January"], ["फरवरी", "ફેબ્રુઆરી", "February"],
    ["सितंबर", "સપ્ટેમ્બર", "September"], ["अक्टूबर", "ઓક્ટોબર", "October"], ["नवंबर", "નવેમ્બર", "November"],
    ["दिसंबर", "ડિસેમ્બર", "December"], ["सरकार", "સરકાર", "government"], ["अखबार", "અખબાર", "newspaper"],
    ["नमस्कार", "નમસ્કાર", "greeting"], ["उपकार", "ઉપકાર", "favour"], ["अधिकार", "અધિકાર", "right"],
    ["व्यवहार", "વ્યવહાર", "behaviour"], ["रोजगार", "રોજગાર", "employment"], ["मजेदार", "મજેદાર", "fun"],
    ["शानदार", "શાનદાર", "splendid"], ["फलवाला", "ફળવાળો", "fruit seller"], ["सब्जीवाला", "શાકવાળો", "vegetable seller"],
    ["रिक्शावाला", "રિક્ષાવાળો", "rickshaw driver"], ["नागपुर", "નાગપુર", "Nagpur"], ["कानपुर", "કાનપુર", "Kanpur"],
    ["जयपुर", "જયપુર", "Jaipur"], ["जोधपुर", "જોધપુર", "Jodhpur"], ["रायपुर", "રાયપુર", "Raipur"],
    ["लखनऊ", "લખનઉ", "Lucknow"], ["कोलकाता", "કોલકાતા", "Kolkata"], ["बेंगलुरु", "બેંગલુરુ", "Bengaluru"],
    ["वडोदरा", "વડોદરા", "Vadodara"], ["राजकोट", "રાજકોટ", "Rajkot"], ["तरबूज", "તરબૂચ", "watermelon"],
    ["अनानास", "અનાનાસ", "pineapple"], ["नारियल", "નારિયેળ", "coconut"], ["अखरोट", "અખરોટ", "walnut"],
    ["गिलहरी", "ખિસકોલી", "squirrel"], ["मधुमक्खी", "મધમાખી", "honeybee"], ["कबूतर", "કબૂતર", "pigeon"],
    ["आंदोलन", "આંદોલન", "movement"], ["हड़ताल", "હડતાળ", "strike"], ["अदालत", "અદાલત", "court"],
    ["परिणाम", "પરિણામ", "result"], ["इतिहास", "ઇતિહાસ", "history"], ["उपन्यास", "ઉપન્યાસ", "novel"],
    ["निकलना", "નીકળવું", "to come out"], ["पहुंचना", "પહોંચવું", "to reach"], ["पहनना", "પહેરવું", "to wear"],
    ["उतारना", "ઉતારવું", "to take off"], ["खरीदना", "ખરીદવું", "to buy"], ["पकड़ना", "પકડવું", "to catch"],
    ["बिगाड़ना", "બગાડવું", "to spoil"], ["सुधारना", "સુધારવું", "to improve"], ["बदलना", "બદલવું", "to change"],
    ["विचारना", "વિચારવું", "to think"], ["वफादार", "વફાદાર", "loyal"], ["बहादुर", "બહાદુર", "brave"],
    ["बुद्धिमान", "બુદ્ધિમાન", "wise"], ["मेहनती", "મહેનતી", "hardworking"], ["अहंकारी", "અહંકારી", "arrogant"],
    ["डरपोक", "ડરપોક", "cowardly"], ["नमकीन", "નમકીન", "salty"], ["शलजम", "શલગમ", "turnip"],
    ["चुकंदर", "બીટરૂટ", "beetroot"], ["जूनागढ़", "જૂનાગઢ", "Junagadh"], ["नडियाद", "નડિયાદ", "Nadiad"],
    ["मेहसाणा", "મહેસાણા", "Mehsana"], ["सोमनाथ", "સોમનાથ", "Somnath"], ["शामलाजी", "શામળાજી", "Shamlaji"],
    ["पावागढ़", "પાવાગઢ", "Pavagadh"]
  ];
  var LANGS = {
    hi: { label: "हिंदी (Hindi)", idx: 0, script: /[\u0900-\u097F]/, scriptName: "Devanagari" },
    gu: { label: "ગુજરાતી (Gujarati)", idx: 1, script: /[\u0A80-\u0AFF]/, scriptName: "Gujarati" }
  };

  /* Split into grapheme clusters (akshar): matras, nukta, anusvara and
     virama conjuncts stay attached to their base letter. */
  function graphemes(str) {
    var s = String(str || "").trim();
    if (!s) return [];
    if (typeof Intl !== "undefined" && Intl.Segmenter) {
      try {
        var seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
        return Array.from(seg.segment(s), function (p) { return p.segment; })
          .filter(function (g) { return g.trim() !== ""; });
      } catch (e) { /* fall through */ }
    }
    var out = [], chars = Array.from(s);
    chars.forEach(function (ch) {
      var isMark = /[\u0900-\u0903\u093A-\u094F\u0951-\u0957\u0962\u0963\u0A81-\u0A83\u0ABC-\u0ACF\u0AE2\u0AE3\u200C\u200D]/.test(ch);
      var prevEndsVirama = out.length && /[\u094D\u0ACD]$/.test(out[out.length - 1]);
      if (out.length && (isMark || prevEndsVirama)) out[out.length - 1] += ch;
      else if (ch.trim() !== "") out.push(ch);
    });
    return out;
  }

  function wordsFor(lang) {
    var idx = LANGS[lang].idx;
    return ENTRIES.map(function (e) { return e[idx]; });
  }
  function entryFor(lang, word) {
    var idx = LANGS[lang].idx;
    for (var i = 0; i < ENTRIES.length; i++) if (ENTRIES[i][idx] === word) return ENTRIES[i];
    return null;
  }
  function hashStr(s) {
    var h1 = 2166136261;
    for (var i = 0; i < s.length; i++) { h1 ^= s.charCodeAt(i); h1 = Math.imul(h1, 16777619); }
    return h1 >>> 0;
  }
  function dateKey(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }
  /* Same word for everyone on the same local date, per language. */
  function dailyWord(lang, dateStr) {
    var list = wordsFor(lang);
    return list[hashStr("shabd-" + lang + "-" + (dateStr || dateKey())) % list.length];
  }
  /* Two-pass scoring so repeated akshars are counted correctly. */
  function scoreGuess(guess, answer) {
    var g = graphemes(guess), a = graphemes(answer), res = [], left = {}, i;
    for (i = 0; i < a.length; i++) {
      if (g[i] === a[i]) res[i] = "correct";
      else { res[i] = "absent"; left[a[i]] = (left[a[i]] || 0) + 1; }
    }
    for (i = 0; i < a.length; i++) {
      if (res[i] === "correct") continue;
      if (left[g[i]] > 0) { res[i] = "present"; left[g[i]]--; }
    }
    return res;
  }
  function emojiGrid(guesses, answer) {
    var map = { correct: "🟩", present: "🟨", absent: "⬛" };
    return guesses.map(function (g) {
      return scoreGuess(g, answer).map(function (s) { return map[s]; }).join("");
    }).join("\n");
  }

  R("daily-word-game", function (root, h) {
    var lang = "hi", mode = "daily", answer = "", guesses = [], finished = false, hintShown = false;
    var langSel = h.select([["hi", "हिंदी — Hindi"], ["gu", "ગુજરાતી — Gujarati"]], "hi");
    var modeSel = h.select([["daily", "📅 Today's word"], ["practice", "🎲 Practice (random word)"]], "daily");
    var board = h.el("div", null, "");
    board.style.cssText = "display:grid;grid-template-columns:repeat(4,1fr);gap:8px;max-width:340px;margin:14px auto";
    var status = h.el("p", "note", "");
    status.style.textAlign = "center";
    var input = h.input("text", "", "यहाँ शब्द लिखिए…");
    input.setAttribute("autocomplete", "off");
    input.style.cssText = "font-size:22px;text-align:center";
    var out = h.resultBox();
    var examples = h.el("div", null, "");
    examples.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:8px 0";

    function storageKey() { return "tfa-shabd-" + lang + "-" + dateKey(); }
    function save() {
      if (mode !== "daily") return;
      try { localStorage.setItem(storageKey(), JSON.stringify(guesses)); } catch (e) { /* private mode */ }
    }
    function loadSaved() {
      try {
        var v = JSON.parse(localStorage.getItem(storageKey()) || "[]");
        return Array.isArray(v) ? v.filter(function (g) { return graphemes(g).length === 4; }).slice(0, 6) : [];
      } catch (e) { return []; }
    }
    function tile(text, state) {
      var d = h.el("div", null, h.esc(text || ""));
      var bg = state === "correct" ? "#16a34a" : state === "present" ? "#eab308" :
        state === "absent" ? "#6b7280" : "transparent";
      var fg = state ? "#fff" : "inherit";
      d.style.cssText = "aspect-ratio:1;display:flex;align-items:center;justify-content:center;" +
        "font-size:clamp(22px,7vw,34px);font-weight:800;border:2px solid var(--border,#bbb);" +
        "border-radius:12px;background:" + bg + ";color:" + fg + ";min-height:56px";
      return d;
    }
    function render() {
      board.innerHTML = "";
      for (var r = 0; r < 6; r++) {
        var g = guesses[r], parts = g ? graphemes(g) : [], scores = g ? scoreGuess(g, answer) : [];
        for (var c = 0; c < 4; c++) board.appendChild(tile(parts[c] || "", scores[c] || ""));
      }
      var left = 6 - guesses.length;
      if (finished) {
        var e = entryFor(lang, answer);
        var won = guesses.length && guesses[guesses.length - 1] === answer;
        status.textContent = (won ? "🎉 सही! You got it in " + guesses.length + " guess" +
          (guesses.length === 1 ? "" : "es") + "!" : "खेल खत्म — the word was " + answer + ".") +
          (e ? "  " + answer + " = “" + e[2] + "”." : "");
        h.show(out, "<strong>Share your result</strong><pre style='font-size:20px;line-height:1.35;margin:8px 0'>" +
          h.esc(shareText()) + "</pre>");
      } else {
        out.hidden = true;
        status.textContent = (mode === "daily" ? "📅 Today's " + LANGS[lang].label + " word (" + dateKey() + ") · " :
          "🎲 Practice word · ") + left + " guess" + (left === 1 ? "" : "es") + " left. " +
          "🟩 right akshar, right place · 🟨 in the word, wrong place · ⬛ not in the word.";
      }
      /* On-screen hint examples: real words from the list (never the answer). */
      examples.innerHTML = "";
      var list = wordsFor(lang).filter(function (w) { return w !== answer; });
      var seed = hashStr("examples-" + lang + "-" + answer);
      for (var i = 0; i < 3; i++) {
        var w = list[(seed + i * 17) % list.length];
        (function (w) {
          var b = h.btn(w, function () { input.value = w; input.focus(); }, "ghost");
          b.title = "Tap to put this example word in the box";
          examples.appendChild(b);
        })(w);
      }
    }
    function shareText() {
      var won = guesses.length && guesses[guesses.length - 1] === answer;
      return "Shabd " + LANGS[lang].label + " " + (mode === "daily" ? dateKey() : "practice") +
        " — " + (won ? guesses.length : "X") + "/6\n" + emojiGrid(guesses, answer);
    }
    function newGame() {
      lang = langSel.value; mode = modeSel.value;
      answer = mode === "daily" ? dailyWord(lang)
        : wordsFor(lang)[Math.floor(Math.random() * wordsFor(lang).length)];
      guesses = mode === "daily" ? loadSaved() : [];
      finished = guesses.length >= 6 ||
        (guesses.length > 0 && guesses[guesses.length - 1] === answer);
      hintShown = false;
      input.value = "";
      input.placeholder = lang === "hi" ? "यहाँ 4-अक्षर शब्द लिखिए…" : "અહીં 4-અક્ષર શબ્દ લખો…";
      render();
    }
    function submit() {
      if (finished) throw new Error("This game is finished — start a practice game or come back tomorrow.");
      var g = input.value.trim();
      if (!g) throw new Error("Type a word first.");
      if (!LANGS[lang].script.test(g)) {
        throw new Error("Please type in " + LANGS[lang].scriptName + " script" +
          (lang === "hi" ? " (हिंदी keyboard)." : " (ગુજરાતી keyboard).") +
          " Switch your phone keyboard language if needed.");
      }
      var parts = graphemes(g);
      if (parts.length !== 4) {
        throw new Error("“" + g + "” has " + parts.length + " akshar (" + parts.join(" · ") +
          "). The word you need has exactly 4 akshar — matras and conjuncts count with their letter.");
      }
      if (guesses.indexOf(g) > -1) throw new Error("You already tried “" + g + "”.");
      guesses.push(g);
      input.value = "";
      if (g === answer || guesses.length >= 6) finished = true;
      save(); render();
      if (!finished) input.focus();
    }
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); try { submit(); } catch (err) { h.toast(err.message, true); } } });
    langSel.addEventListener("change", newGame);
    modeSel.addEventListener("change", newGame);

    root.append(
      h.note("Shabd — guess the 4-akshar Hindi or Gujarati word in 6 tries. Everyone gets the same " +
        "word each day (per language); practice mode gives random words. Words are everyday vocabulary " +
        "from a curated list of " + ENTRIES.length + " per language — city names, weekdays, food, " +
        "feelings and more. Guesses just need 4 akshar in the right script; they do not have to be " +
        "in our list, so a clever guess is never rejected for being “not in the dictionary”."),
      h.row(h.field("Language", langSel), h.field("Mode", modeSel)),
      board, status,
      h.field("Your guess", input, "Type with your Hindi/Gujarati keyboard, then press Guess (or Enter). " +
        "Example words below are real answers from the list — tap one to try it as a guess."),
      examples,
      h.actions(
        h.btn("Guess", submit),
        h.btn("💡 Hint: meaning", function () {
          var e = entryFor(lang, answer);
          if (!e) throw new Error("No hint available for this word.");
          hintShown = true;
          h.toast("Hint: it means “" + e[2] + "” in English.");
          status.textContent = "💡 Hint: the word means “" + e[2] + "” in English. " +
            (6 - guesses.length) + " guess(es) left.";
        }, "ghost"),
        h.btn("🎲 New practice word", function () { modeSel.value = "practice"; newGame(); }, "ghost"),
        h.copyBtn(function () {
          if (!guesses.length) throw new Error("Make at least one guess first.");
          return shareText();
        }, "Copy emoji result")
      ),
      out,
      h.note("How akshar counting works: कि, द्या, स्ते are each ONE akshar (the matra/conjunct travels " +
        "with its letter), so विद्यालय = वि · द्या · ल · य. Your daily progress is saved only in this " +
        "browser, so refreshing will not lose today's game.")
    );
    newGame();
  });

  window.TFABatch8Game = {
    entries: ENTRIES, graphemes: graphemes, wordsFor: wordsFor,
    dailyWord: dailyWord, scoreGuess: scoreGuess, emojiGrid: emojiGrid, dateKey: dateKey
  };
})();
