/* ToolsForAll — Batch 3 text tools. Browser-only, nothing uploaded. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function mkOut(h, rows) { var o = h.textarea("Result will appear here…", rows || 8); o.readOnly = true; return o; }
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms || 200); }; }

  var STOP = {};
  ("a,about,above,after,again,against,all,am,an,and,any,are,as,at,be,because,been,before,being,below,between,both,but,by," +
   "could,did,do,does,doing,down,during,each,few,for,from,further,had,has,have,having,he,her,here,hers,herself,him,himself,his,how," +
   "i,if,in,into,is,it,its,itself,just,me,more,most,my,myself,no,nor,not,now,of,off,on,once,only,or,other,our,ours,ourselves,out,over,own," +
   "same,she,should,so,some,such,than,that,the,their,theirs,them,themselves,then,there,these,they,this,those,through,to,too,under,until,up," +
   "very,was,we,were,what,when,where,which,while,who,whom,why,will,with,you,your,yours,yourself,yourselves," +
   "also,can,one,two,first,may,might,must,shall,would,per,via,etc,eg,ie").split(",")
    .forEach(function (w) { STOP[w] = 1; });

  function wordsOf(text) {
    var m = String(text || "").toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu);
    return m || [];
  }

  /* ---------------- reading-time-calculator ---------------- */
  R("reading-time-calculator", function (root, h) {
    var ta = h.textarea("Paste the article, script or speech text here…", 10);
    var readWpm = h.input("number", 200); readWpm.min = 1; readWpm.max = 2000; readWpm.step = 5;
    var speakWpm = h.input("number", 130); speakWpm.min = 1; speakWpm.max = 1000; speakWpm.step = 5;
    var box = h.resultBox(), summary = "";

    function fmtDur(sec) {
      sec = Math.round(sec);
      if (sec < 60) return sec + " sec";
      var m = Math.floor(sec / 60), s = sec % 60;
      if (m < 60) return m + " min" + (s ? " " + s + " sec" : "");
      var hr = Math.floor(m / 60); m = m % 60;
      return hr + " hr" + (m ? " " + m + " min" : "") + (s ? " " + s + " sec" : "");
    }
    function render() {
      var text = ta.value;
      if (!text.trim()) { summary = ""; box.hidden = true; return; }
      var rw = parseFloat(readWpm.value), sw = parseFloat(speakWpm.value);
      if (!(rw > 0) || !(sw > 0)) {
        summary = "";
        h.show(box, "<p class='note'>⚠️ Reading and speaking speed must both be more than 0 words per minute.</p>");
        return;
      }
      var words = text.trim().split(/\s+/).filter(Boolean).length;
      var chars = Array.from(text).length;
      var charsNoSpace = Array.from(text.replace(/\s/g, "")).length;
      var sentences = text.split(/[.!?]+/).filter(function (s) { return /[\p{L}\p{N}]/u.test(s); }).length;
      var paragraphs = text.split(/\n\s*\n/).filter(function (p) { return p.trim(); }).length;
      var readSec = words / rw * 60, speakSec = words / sw * 60;
      summary = "Words: " + words + "\nCharacters: " + chars + " (" + charsNoSpace + " without spaces)\n" +
        "Sentences: " + sentences + "\nParagraphs: " + paragraphs + "\n" +
        "Reading time (" + rw + " wpm): " + fmtDur(readSec) + "\n" +
        "Speaking time (" + sw + " wpm): " + fmtDur(speakSec);
      h.show(box,
        h.statsRow([["Reading time", fmtDur(readSec)], ["Speaking time", fmtDur(speakSec)],
          ["Words", h.fmtNum(words, 0)], ["Characters", h.fmtNum(chars, 0)],
          ["Chars (no spaces)", h.fmtNum(charsNoSpace, 0)], ["Sentences", h.fmtNum(sentences, 0)],
          ["Paragraphs", h.fmtNum(paragraphs, 0)]]) +
        "<p class='note'>At " + h.esc(rw) + " wpm reading and " + h.esc(sw) + " wpm speaking. " +
        "Average adult silent reading is about 200–250 wpm; comfortable speaking is about 120–150 wpm.</p>");
    }
    root.append(
      h.field("Your text", ta),
      h.row(h.field("Reading speed (words/min)", readWpm), h.field("Speaking speed (words/min)", speakWpm)),
      h.actions(h.copyBtn(function () {
        if (!summary) throw new Error("Paste some text first.");
        return summary;
      }, "Copy summary")),
      box,
      h.note("Tip: for a presentation or video script, use the speaking time. For a blog post or article, use the reading time.")
    );
    on([ta, readWpm, speakWpm], debounce(render, 120));
    render();
  });

  /* ---------------- word-frequency-counter ---------------- */
  R("word-frequency-counter", function (root, h) {
    var ta = h.textarea("Paste text to analyse word frequency…", 10);
    var ignoreStop = h.checkbox("Ignore common stop words (the, and, of…)", true);
    var minLen = h.input("number", 1); minLen.min = 1; minLen.max = 30;
    var topN = h.input("number", 50); topN.min = 1; topN.max = 1000;
    var box = h.resultBox();

    function compute() {
      var all = wordsOf(ta.value);
      var min = Math.max(1, parseInt(minLen.value, 10) || 1);
      var counts = {}, counted = 0;
      all.forEach(function (w) {
        if (Array.from(w).length < min) return;
        if (ignoreStop.input.checked && STOP[w]) return;
        counts[w] = (counts[w] || 0) + 1; counted++;
      });
      var rows = Object.keys(counts).map(function (w) { return [w, counts[w]]; });
      rows.sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0); });
      var n = Math.min(1000, Math.max(1, parseInt(topN.value, 10) || 50));
      return { total: all.length, counted: counted, unique: rows.length, rows: rows.slice(0, n), shown: Math.min(n, rows.length) };
    }
    function csv() {
      var r = compute();
      if (!r.rows.length) throw new Error("Paste some text first — no words match the current filters.");
      return h.toCsv([["word", "count", "percent"]].concat(r.rows.map(function (row) {
        return [row[0], row[1], (row[1] / r.counted * 100).toFixed(2)];
      })));
    }
    function render() {
      if (!ta.value.trim()) { box.hidden = true; return; }
      var r = compute();
      if (!r.rows.length) {
        h.show(box, "<p class='note'>No words match — try lowering the minimum word length or turning off stop-word filtering.</p>");
        return;
      }
      h.show(box,
        h.statsRow([["Total words", h.fmtNum(r.total, 0)], ["Counted words", h.fmtNum(r.counted, 0)],
          ["Unique words", h.fmtNum(r.unique, 0)], ["Showing top", h.fmtNum(r.shown, 0)]]) +
        h.table(["#", "Word", "Count", "% of counted words"], r.rows.map(function (row, i) {
          return [i + 1, row[0], h.fmtNum(row[1], 0), (row[1] / r.counted * 100).toFixed(2) + "%"];
        })));
    }
    root.append(
      h.field("Your text", ta),
      h.row(h.field("Minimum word length", minLen), h.field("Show top N words", topN)),
      h.row(ignoreStop.wrap),
      h.actions(
        h.copyBtn(csv, "Copy as CSV"),
        h.btn("Download CSV", function () { h.downloadText(csv(), "word-frequency.csv", "text/csv;charset=utf-8"); }, "ghost")),
      box,
      h.note("Counting is case-insensitive — “India”, “INDIA” and “india” are counted as the same word.")
    );
    on([ta, minLen, topN, ignoreStop.input], debounce(render, 150));
    render();
  });

  /* ---------------- text-summariser ---------------- */
  R("text-summariser", function (root, h) {
    var ta = h.textarea("Paste a long article or passage to summarise…", 11);
    var mode = h.select([["sentences", "Number of sentences"], ["percent", "Percent of original"]], "sentences");
    var amount = h.input("number", 3); amount.min = 1;
    var out = mkOut(h, 8);
    var box = h.resultBox();

    function splitSentences(text) {
      var protectedText = String(text)
        .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|approx|fig|no)\./gi, "$1\u0001")
        .replace(/(\d)\.(\d)/g, "$1\u0001$2");
      var parts = protectedText.match(/[^.!?\n]+(?:[.!?]+["'”’)]*)?/g) || [];
      return parts.map(function (s) { return s.replace(/\u0001/g, ".").trim(); })
        .filter(function (s) { return /[\p{L}\p{N}]/u.test(s); });
    }
    function summarise() {
      var sentences = splitSentences(ta.value);
      if (!ta.value.trim()) return null;
      if (sentences.length < 2) return { error: "Please paste at least two sentences — there is nothing to shorten yet." };
      var amt = parseFloat(amount.value);
      if (!(amt > 0)) return { error: "Summary length must be more than 0." };
      var k = mode.value === "percent"
        ? Math.ceil(sentences.length * Math.min(100, amt) / 100)
        : Math.round(amt);
      k = Math.max(1, Math.min(sentences.length, k));
      var freq = {};
      sentences.forEach(function (s) {
        wordsOf(s).forEach(function (w) { if (!STOP[w]) freq[w] = (freq[w] || 0) + 1; });
      });
      var scored = sentences.map(function (s, i) {
        var ws = wordsOf(s).filter(function (w) { return !STOP[w]; });
        var score = ws.reduce(function (sum, w) { return sum + (freq[w] || 0); }, 0);
        /* Divide by sqrt(length) so long sentences don't win just by being long. */
        return { i: i, s: s, score: score / Math.sqrt(Math.max(1, ws.length)) };
      });
      var chosen = scored.slice().sort(function (a, b) { return b.score - a.score || a.i - b.i; })
        .slice(0, k).sort(function (a, b) { return a.i - b.i; });
      return { sentences: sentences, chosen: chosen, text: chosen.map(function (c) { return c.s; }).join(" ") };
    }
    function render() {
      var r = summarise();
      if (!r) { out.value = ""; box.hidden = true; return; }
      if (r.error) { out.value = ""; h.show(box, "<p class='note'>⚠️ " + h.esc(r.error) + "</p>"); return; }
      out.value = r.text;
      var origWords = wordsOf(ta.value).length, sumWords = wordsOf(r.text).length;
      var cut = origWords ? Math.round((1 - sumWords / origWords) * 100) : 0;
      h.show(box, h.statsRow([["Original sentences", h.fmtNum(r.sentences.length, 0)],
        ["Summary sentences", h.fmtNum(r.chosen.length, 0)],
        ["Original words", h.fmtNum(origWords, 0)], ["Summary words", h.fmtNum(sumWords, 0)],
        ["Shorter by", cut + "%"]]));
    }
    mode.addEventListener("change", function () {
      amount.value = mode.value === "percent" ? 25 : 3;
      amount.max = mode.value === "percent" ? 100 : "";
      render();
    });
    root.append(
      h.note("Extractive summary, not AI: this tool scores your original sentences by word frequency and keeps the highest-scoring ones, in their original order. It does not rewrite text or understand meaning, so always read the summary before using it."),
      h.field("Text to summarise", ta),
      h.row(h.field("Summary length by", mode),
        h.field("Length", amount, "Sentences, or percent of the original sentences (1–100).")),
      h.actions(
        h.btn("Summarise", function () {
          if (!ta.value.trim()) throw new Error("Paste some text to summarise first.");
          render();
          if (!out.value) throw new Error("Could not summarise that text — paste at least two sentences.");
        }),
        h.copyBtn(function () { if (!out.value) throw new Error("Summarise some text first."); return out.value; }, "Copy summary"),
        h.btn("Download .txt", function () {
          if (!out.value) throw new Error("Summarise some text first.");
          h.downloadText(out.value, "summary.txt");
        }, "ghost")),
      h.field("Summary", out),
      box
    );
    on([ta, amount], debounce(render, 200));
    render();
  });

  /* ---------------- morse-code-translator ---------------- */
  R("morse-code-translator", function (root, h) {
    var MAP = {
      A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..",
      J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.",
      S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
      "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-", "5": ".....",
      "6": "-....", "7": "--...", "8": "---..", "9": "----.",
      ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.",
      "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-",
      "+": ".-.-.", "-": "-....-", "_": "..--.-", "\"": ".-..-.", "$": "...-..-", "@": ".--.-."
    };
    var REV = {};
    Object.keys(MAP).forEach(function (k) { REV[MAP[k]] = k; });

    var dir = h.select([["to-morse", "Text → Morse code"], ["to-text", "Morse code → Text"]], "to-morse");
    var inp = h.textarea("Type text here… e.g. SOS help", 6);
    var out = mkOut(h, 6);
    out.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace";
    var box = h.resultBox();
    var audio = { ctx: null, osc: null, timer: null, playing: false };
    var playBtn = null;

    function textToMorse(text) {
      var skipped = [];
      var lines = String(text).toUpperCase().split("\n").map(function (line) {
        return line.trim().split(/\s+/).filter(Boolean).map(function (word) {
          return Array.from(word).map(function (ch) {
            if (MAP[ch]) return MAP[ch];
            if (skipped.indexOf(ch) < 0) skipped.push(ch);
            return null;
          }).filter(Boolean).join(" ");
        }).filter(Boolean).join(" / ");
      });
      return { text: lines.join("\n").trim(), skipped: skipped };
    }
    function normaliseMorse(text) {
      return String(text).replace(/[•·]/g, ".").replace(/[−–—]/g, "-");
    }
    function morseToText(text) {
      var invalid = [];
      var lines = normaliseMorse(text).split("\n").map(function (line) {
        var tokens = line.trim().split(/\s+/).filter(Boolean);
        var s = "";
        tokens.forEach(function (tok) {
          if (tok === "/") { s += " "; return; }
          if (REV[tok]) s += REV[tok];
          else { if (invalid.indexOf(tok) < 0) invalid.push(tok); s += "�"; }
        });
        return s.trim();
      });
      return { text: lines.join("\n").trim(), invalid: invalid };
    }
    function currentMorse() {
      return dir.value === "to-morse" ? out.value : normaliseMorse(inp.value).trim();
    }
    function render() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      if (dir.value === "to-morse") {
        var r = textToMorse(inp.value);
        out.value = r.text;
        if (r.skipped.length) {
          h.show(box, "<p class='note'>⚠️ These characters have no Morse code and were skipped: " +
            h.esc(r.skipped.join(" ")) + "</p>");
        } else box.hidden = true;
      } else {
        var r2 = morseToText(inp.value);
        out.value = r2.text;
        if (r2.invalid.length) {
          h.show(box, "<p class='note'>⚠️ Not valid Morse code (shown as �): " +
            h.esc(r2.invalid.slice(0, 12).join("  ")) +
            (r2.invalid.length > 12 ? " …and more" : "") +
            ". Separate letters with a space and words with / .</p>");
        } else box.hidden = true;
      }
    }
    function stopPlay(msg) {
      if (audio.timer) clearTimeout(audio.timer);
      if (audio.osc) { try { audio.osc.stop(); } catch (e) { /* already stopped */ } try { audio.osc.disconnect(); } catch (e) { /* ignore */ } }
      if (audio.ctx) { try { audio.ctx.close(); } catch (e) { /* ignore */ } }
      audio = { ctx: null, osc: null, timer: null, playing: false };
      if (playBtn) playBtn.textContent = "▶ Play beeps";
      if (msg) h.show(box, "<p class='note'>" + h.esc(msg) + "</p>");
    }
    function play() {
      if (audio.playing) { stopPlay("Stopped."); return; }
      render();
      var morse = currentMorse();
      if (!morse) throw new Error("Enter some text or Morse code first.");
      var check = morseToText(morse);
      if (check.invalid.length) throw new Error("Fix the invalid Morse code first: " + check.invalid.slice(0, 6).join("  "));
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("Audio playback is not supported in this browser.");
      var unit = 0.09, words = morse.split(/\s*\/\s*|\n+/).filter(function (w) { return w.trim(); });
      /* Estimate duration first so very long messages don't beep forever. */
      var units = 0;
      words.forEach(function (word, wi) {
        word.trim().split(/\s+/).forEach(function (letter, li, letters) {
          Array.from(letter).forEach(function (sym, si) {
            units += sym === "." ? 1 : 3;
            if (si < letter.length - 1) units += 1;
          });
          if (li < letters.length - 1) units += 3;
        });
        if (wi < words.length - 1) units += 7;
      });
      if (units * unit > 120) throw new Error("That message would take over 2 minutes to beep. Please shorten it to play it.");
      var ctx = new AC();
      if (ctx.resume) ctx.resume();
      var osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = 620; gain.gain.value = 0;
      osc.connect(gain); gain.connect(ctx.destination);
      var t = ctx.currentTime + 0.06;
      words.forEach(function (word, wi) {
        word.trim().split(/\s+/).forEach(function (letter, li, letters) {
          Array.from(letter).forEach(function (sym, si) {
            var dur = (sym === "." ? 1 : 3) * unit;
            gain.gain.setValueAtTime(0, t);
            gain.gain.linearRampToValueAtTime(0.16, t + 0.006);
            gain.gain.setValueAtTime(0.16, Math.max(t + 0.006, t + dur - 0.006));
            gain.gain.linearRampToValueAtTime(0, t + dur);
            t += dur;
            if (si < letter.length - 1) t += unit;
          });
          if (li < letters.length - 1) t += 3 * unit;
        });
        if (wi < words.length - 1) t += 7 * unit;
      });
      osc.start();
      osc.stop(t + 0.1);
      audio = { ctx: ctx, osc: osc, timer: null, playing: true };
      if (playBtn) playBtn.textContent = "⏹ Stop beeps";
      h.show(box, "<p class='note'>🔊 Playing Morse beeps — about " + Math.max(1, Math.round(units * unit)) + " seconds. Press Stop beeps to stop.</p>");
      audio.timer = setTimeout(function () { stopPlay("Finished playing."); }, (t - ctx.currentTime) * 1000 + 200);
    }
    playBtn = h.btn("▶ Play beeps", play, "ghost");
    dir.addEventListener("change", function () {
      stopPlay();
      inp.placeholder = dir.value === "to-morse" ? "Type text here… e.g. SOS help" : "Paste Morse code here… e.g. ... --- ... / .... . .-.. .--.";
      render();
    });
    root.append(
      h.row(h.field("Direction", dir)),
      h.field("Input", inp),
      h.actions(
        h.btn("⇄ Swap", function () {
          if (!out.value) throw new Error("Nothing to swap yet — enter something first.");
          stopPlay();
          inp.value = out.value;
          dir.value = dir.value === "to-morse" ? "to-text" : "to-morse";
          render();
        }, "ghost"),
        playBtn,
        h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet."); return out.value; }, "Copy result")),
      h.field("Result", out),
      box,
      h.note("Letters A–Z, digits 0–9 and common punctuation (. , ? ' ! / ( ) & : ; = + - _ \" $ @) are supported. In Morse, letters are separated by a space and words by / — for example SOS is ... --- ...")
    );
    inp.addEventListener("input", debounce(render, 120));
    render();
  });

  /* ---------------- text-binary-converter ---------------- */
  R("text-binary-converter", function (root, h) {
    var dir = h.select([["to-binary", "Text → Binary"], ["to-text", "Binary → Text"]], "to-binary");
    var spaces = h.checkbox("Space between each byte (8 bits)", true);
    var inp = h.textarea("Type text here… e.g. Hello 👋", 7);
    var out = mkOut(h, 7);
    out.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; out.style.fontSize = "13.5px";
    var box = h.resultBox();

    function textToBinary(text) {
      var bytes = new TextEncoder().encode(text);
      var parts = Array.prototype.map.call(bytes, function (b) {
        return b.toString(2).padStart(8, "0");
      });
      return { text: parts.join(spaces.input.checked ? " " : ""), bytes: bytes.length };
    }
    function binaryToText(text) {
      var compact = String(text).replace(/\s+/g, "");
      if (!compact) return { text: "", bytes: 0 };
      var bad = compact.match(/[^01]/g);
      if (bad) {
        var uniq = [];
        bad.forEach(function (c) { if (uniq.indexOf(c) < 0) uniq.push(c); });
        throw new Error("Invalid binary: only 0 and 1 are allowed. Found: " + uniq.slice(0, 10).join(" "));
      }
      if (compact.length % 8 !== 0) {
        throw new Error("Invalid binary: " + compact.length + " bits is not a whole number of bytes. " +
          "The bit count must be a multiple of 8 (each character byte is 8 bits).");
      }
      var bytes = new Uint8Array(compact.length / 8);
      for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(compact.substr(i * 8, 8), 2);
      try {
        return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), bytes: bytes.length };
      } catch (e) {
        throw new Error("Those bytes are not valid UTF-8 text. Check the binary — it may be incomplete or not text data.");
      }
    }
    function render() {
      if (!inp.value) { out.value = ""; box.hidden = true; return; }
      try {
        var r = dir.value === "to-binary" ? textToBinary(inp.value) : binaryToText(inp.value);
        out.value = r.text;
        h.show(box, h.statsRow([["Bytes", h.fmtNum(r.bytes, 0)], ["Bits", h.fmtNum(r.bytes * 8, 0)],
          ["Characters", h.fmtNum(Array.from(dir.value === "to-binary" ? inp.value : r.text).length, 0)]]));
      } catch (e) {
        out.value = "";
        h.show(box, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>");
      }
    }
    dir.addEventListener("change", function () {
      inp.placeholder = dir.value === "to-binary"
        ? "Type text here… e.g. Hello 👋"
        : "Paste binary here… e.g. 01001000 01101001";
      render();
    });
    root.append(
      h.row(h.field("Direction", dir)),
      h.row(spaces.wrap),
      h.field("Input", inp),
      h.actions(
        h.btn("⇄ Swap", function () {
          if (!out.value) throw new Error("Nothing to swap yet — enter something valid first.");
          inp.value = out.value;
          dir.value = dir.value === "to-binary" ? "to-text" : "to-binary";
          render();
        }, "ghost"),
        h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet."); return out.value; }, "Copy result"),
        h.btn("Download .txt", function () {
          if (!out.value) throw new Error("Nothing to download yet.");
          h.downloadText(out.value, dir.value === "to-binary" ? "binary.txt" : "text.txt");
        }, "ghost")),
      h.field("Result", out),
      box,
      h.note("Text is encoded as UTF-8 bytes, so Hindi, emoji and other Unicode characters convert correctly (they use more than one byte each). When decoding, spaces between bytes are optional.")
    );
    on([inp, spaces.input], debounce(render, 120));
    render();
  });
})();
