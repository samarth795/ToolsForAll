/* ToolsForAll — Text tools batch 2. Browser-only (dictionary lookup excepted, labelled in UI). */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function mkOut(h, rows) { var o = h.textarea("Result will appear here…", rows || 8); o.readOnly = true; return o; }

  /* ---------------- speech-to-text ---------------- */
  R("speech-to-text", function (root, h) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      root.append(
        h.note("🎙️ Speech-to-text is not supported in this browser. Please open this page in Google Chrome or Microsoft Edge on desktop/Android — Firefox and Safari do not provide the Web Speech recognition API this tool uses."),
        h.note("Your microphone is never accessed by this page in an unsupported browser, and nothing is recorded or uploaded by ToolsForAll.")
      );
      return;
    }
    var lang = h.select([
      ["en-IN", "English (India)"], ["en-US", "English (US)"], ["en-GB", "English (UK)"],
      ["hi-IN", "Hindi (हिन्दी)"], ["bn-IN", "Bengali (বাংলা)"], ["ta-IN", "Tamil (தமிழ்)"],
      ["te-IN", "Telugu (తెలుగు)"], ["mr-IN", "Marathi (मराठी)"], ["gu-IN", "Gujarati (ગુજરાતી)"],
      ["kn-IN", "Kannada (ಕನ್ನಡ)"], ["ml-IN", "Malayalam (മലയാളം)"], ["pa-IN", "Punjabi (ਪੰਜਾਬੀ)"],
      ["ur-IN", "Urdu (اردو)"], ["es-ES", "Spanish"], ["fr-FR", "French"], ["de-DE", "German"], ["ja-JP", "Japanese"]
    ], "en-IN");
    var out = h.textarea("Press Start and speak — your words will appear here. You can also type or edit here…", 10);
    var interim = h.resultBox(), box = h.resultBox();
    var rec = null, listening = false, wantListening = false, restartTimer = null;

    function status(msg) { h.show(box, "<p class='note'>" + h.esc(msg) + "</p>"); }
    function stats() {
      var t = out.value.trim();
      return t ? " · " + h.fmtNum(t.split(/\s+/).length, 0) + " words, " + h.fmtNum(out.value.length, 0) + " characters" : "";
    }
    function makeRec() {
      var r = new SR();
      r.lang = lang.value;
      r.continuous = true;
      r.interimResults = true;
      r.maxAlternatives = 1;
      r.onresult = function (ev) {
        var live = "";
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var res = ev.results[i];
          if (res.isFinal) {
            var text = res[0].transcript.trim();
            if (text) {
              var cur = out.value;
              out.value = cur + (cur && !/[\s\n]$/.test(cur) ? " " : "") + text;
            }
          } else {
            live += res[0].transcript;
          }
        }
        if (live.trim()) h.show(interim, "<p class='note'>Listening… <em>" + h.esc(live.trim()) + "</em></p>");
        else interim.hidden = true;
        status("🎙️ Listening in " + lang.options[lang.selectedIndex].text + " — speak now." + stats());
      };
      r.onerror = function (ev) {
        var msgs = {
          "not-allowed": "Microphone permission was denied. Allow microphone access for this site in your browser settings, then press Start again.",
          "service-not-allowed": "Speech recognition is blocked by the browser. Try Chrome or Edge and allow the microphone.",
          "audio-capture": "No microphone was found. Connect a microphone and try again.",
          "network": "The browser's speech service could not be reached. Check your internet connection and try again.",
          "language-not-supported": "That language is not supported by your browser's speech service. Pick another language.",
          "no-speech": "No speech was heard — still listening, try speaking closer to the microphone.",
          "aborted": "Listening stopped."
        };
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed" ||
            ev.error === "audio-capture" || ev.error === "language-not-supported") {
          wantListening = false;
        }
        if (ev.error !== "aborted") status("⚠️ " + (msgs[ev.error] || ("Speech error: " + ev.error)));
      };
      r.onend = function () {
        listening = false;
        interim.hidden = true;
        /* Chrome ends sessions after pauses even in continuous mode — restart while user wants it. */
        if (wantListening) {
          restartTimer = setTimeout(function () { if (wantListening) startRec(); }, 250);
        } else {
          startBtn.textContent = "🎙️ Start listening";
          if (out.value.trim()) status("Stopped." + stats());
        }
      };
      return r;
    }
    function startRec() {
      if (listening) return;
      try {
        rec = makeRec();
        rec.start();
        listening = true;
        startBtn.textContent = "⏹ Stop listening";
        status("🎙️ Listening in " + lang.options[lang.selectedIndex].text + " — speak now. Allow the microphone if your browser asks.");
      } catch (e) {
        wantListening = false;
        status("⚠️ Could not start the microphone: " + e.message);
      }
    }
    var startBtn = h.btn("🎙️ Start listening", function () {
      if (wantListening) {
        wantListening = false;
        clearTimeout(restartTimer);
        if (rec) { try { rec.stop(); } catch (e) { /* already stopped */ } }
        startBtn.textContent = "🎙️ Start listening";
        status("Stopped." + stats());
      } else {
        wantListening = true;
        startRec();
      }
    });
    lang.addEventListener("change", function () {
      if (wantListening) {
        if (rec) { try { rec.stop(); } catch (e) { /* onend restarts with new language */ } }
        status("Language changed — restarting listening…");
      }
    });
    root.append(
      h.row(h.field("Spoken language", lang)),
      h.actions(startBtn,
        h.copyBtn(function () { if (!out.value.trim()) throw new Error("Nothing to copy yet — speak or type something first."); return out.value; }, "Copy transcript"),
        h.btn("Download .txt", function () {
          if (!out.value.trim()) throw new Error("Nothing to download yet — speak or type something first.");
          h.downloadText(out.value, "transcript.txt");
        }, "ghost"),
        h.btn("Clear", function () { out.value = ""; interim.hidden = true; status("Cleared."); }, "ghost")),
      interim,
      h.field("Transcript (editable)", out),
      box,
      h.note("Works best in Chrome or Edge. Note: speech recognition is provided by your browser — Chrome sends audio to Google's speech service to transcribe it. ToolsForAll itself records and uploads nothing.")
    );
    status("Ready. Choose your language, press Start, and allow microphone access if asked.");
  });

  /* ---------------- text-to-handwriting ---------------- */
  R("text-to-handwriting", function (root, h) {
    var PAGE_W = 1240, PAGE_H = 1754; /* A4 ratio at ~150 dpi */
    var MARGIN_X = 150, RIGHT = 80, TOP = 150, BOTTOM = 110;
    var inp = h.textarea("Type or paste the text to write by hand…", 9);
    inp.value = "Dear Friend,\n\nHandwritten notes still feel special. Type anything here — a letter, homework, or class notes — and it will be written out on notebook paper, ready to download as a PNG or PDF.\n\nTry changing the ink colour, size and line spacing to make it your own.\n\nWith best wishes,\nToolsForAll";
    var styleSel = h.select([
      ["casual", "Casual handwriting"], ["script", "Cursive / script"], ["print", "Neat print"]
    ], "casual");
    var inkSel = h.select([
      ["#1d3a9e", "Blue ink"], ["#1a1a2e", "Black ink"], ["#b91c1c", "Red ink"],
      ["#166534", "Green ink"], ["#6d28d9", "Purple ink"]
    ], "#1d3a9e");
    var inkCustom = h.input("color", "#1d3a9e");
    var size = h.range(22, 52, 34, 1), spacing = h.range(1.25, 2.3, 1.7, 0.05);
    var sizeL = h.el("span", "hint", "34 px"), spacingL = h.el("span", "hint", "1.70×");
    var preview = h.el("div"), box = h.resultBox();
    var pages = []; /* canvases */
    var FONTS = {
      casual: "'Segoe Print','Bradley Hand','Comic Sans MS','Chalkboard SE',cursive",
      script: "'Segoe Script','Brush Script MT','Apple Chancery','Lucida Handwriting',cursive",
      print: "'Comic Sans MS','Chalkboard SE','Segoe Print',cursive"
    };

    function wrapLines(ctx, text, maxW) {
      var lines = [];
      text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").forEach(function (para) {
        if (!para.trim()) { lines.push(""); return; }
        var words = para.split(/\s+/).filter(Boolean), cur = "";
        words.forEach(function (word) {
          var trial = cur ? cur + " " + word : word;
          if (ctx.measureText(trial).width <= maxW) { cur = trial; return; }
          if (cur) lines.push(cur);
          /* Break very long words character by character. */
          while (ctx.measureText(word).width > maxW && word.length > 1) {
            var cut = word.length - 1;
            while (cut > 1 && ctx.measureText(word.slice(0, cut)).width > maxW) cut--;
            lines.push(word.slice(0, cut));
            word = word.slice(cut);
          }
          cur = word;
        });
        if (cur) lines.push(cur);
      });
      return lines;
    }

    function render() {
      var text = inp.value;
      if (text.length > 20000) {
        h.show(box, "<p class='note'>⚠️ That is a lot of text (" + h.fmtNum(text.length, 0) +
          " characters). Please keep it under 20,000 characters so the pages stay readable.</p>");
        return;
      }
      var fontPx = +size.value, lineH = Math.round(fontPx * (+spacing.value));
      var maxW = PAGE_W - MARGIN_X - RIGHT;
      var measure = h.canvas(10, 10).getContext("2d");
      measure.font = fontPx + "px " + FONTS[styleSel.value];
      var lines = wrapLines(measure, text, maxW);
      var perPage = Math.max(1, Math.floor((PAGE_H - TOP - BOTTOM) / lineH));
      var pageCount = Math.max(1, Math.ceil(lines.length / perPage));
      if (pageCount > 30) {
        h.show(box, "<p class='note'>⚠️ This would need " + pageCount + " pages. Shorten the text or reduce the size/spacing (max 30 pages).</p>");
        return;
      }
      pages = [];
      preview.innerHTML = "";
      for (var p = 0; p < pageCount; p++) {
        var c = h.canvas(PAGE_W, PAGE_H);
        c.className = "preview-img";
        c.style.display = "block";
        c.style.margin = "0 auto 16px";
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fffdf5";
        ctx.fillRect(0, 0, PAGE_W, PAGE_H);
        /* Ruled lines + red margin + punched holes */
        ctx.strokeStyle = "#bcd3f2"; ctx.lineWidth = 2;
        for (var y = TOP; y <= PAGE_H - BOTTOM + lineH; y += lineH) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(PAGE_W, y); ctx.stroke();
        }
        ctx.strokeStyle = "#f3a6a6"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(MARGIN_X - 34, 0); ctx.lineTo(MARGIN_X - 34, PAGE_H); ctx.stroke();
        ctx.fillStyle = "#eef1f6"; ctx.strokeStyle = "#d5dbe6"; ctx.lineWidth = 2;
        [0.18, 0.5, 0.82].forEach(function (f) {
          ctx.beginPath(); ctx.arc(52, PAGE_H * f, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        });
        ctx.fillStyle = inkCustom.value;
        ctx.font = fontPx + "px " + FONTS[styleSel.value];
        ctx.textBaseline = "alphabetic";
        var slice = lines.slice(p * perPage, (p + 1) * perPage);
        slice.forEach(function (line, i) {
          if (!line) return;
          /* Tiny deterministic wobble so it does not look machine-perfect. */
          var seed = (p * 131 + i * 17 + line.length) % 7;
          var jitterY = (seed - 3) * 0.7;
          ctx.save();
          ctx.translate(MARGIN_X, TOP + i * lineH - lineH * 0.22 + jitterY);
          ctx.rotate((seed - 3) * 0.0007);
          ctx.fillText(line, 0, 0);
          ctx.restore();
        });
        ctx.fillStyle = "#9aa5b5";
        ctx.font = "26px sans-serif";
        ctx.textAlign = "right";
        ctx.fillText("Page " + (p + 1) + " of " + pageCount, PAGE_W - 60, PAGE_H - 48);
        ctx.textAlign = "left";
        pages.push(c);
        preview.appendChild(c);
      }
      h.show(box, h.statsRow([
        ["Pages", pageCount], ["Lines", lines.length],
        ["Characters", h.fmtNum(text.length, 0)], ["Words", text.trim() ? h.fmtNum(text.trim().split(/\s+/).length, 0) : 0]
      ]));
    }
    var timer;
    function deb() { clearTimeout(timer); timer = setTimeout(render, 200); }

    root.append(
      h.field("Your text", inp),
      h.row(h.field("Handwriting style", styleSel), h.field("Ink colour", inkSel), h.field("Custom ink", inkCustom)),
      h.row(h.field("Text size", size), h.field("Line spacing", spacing)),
      h.row(sizeL, spacingL),
      h.actions(
        h.btn("Download PNG", async function () {
          if (!pages.length) throw new Error("Write some text first.");
          if (pages.length === 1) {
            h.download(await h.canvasBlob(pages[0], "image/png"), "handwriting.png");
            return;
          }
          await h.loadScript(h.CDN.jszip);
          var zip = new window.JSZip();
          for (var i = 0; i < pages.length; i++) {
            zip.file("handwriting-page-" + (i + 1) + ".png", await h.canvasBlob(pages[i], "image/png"));
          }
          h.download(await zip.generateAsync({ type: "blob" }), "handwriting-pages.zip");
          h.toast(pages.length + " page images downloaded as a ZIP");
        }),
        h.btn("Download PDF", async function () {
          if (!pages.length) throw new Error("Write some text first.");
          await h.loadScript(h.CDN.pdfLib);
          var PDFLib = window.PDFLib;
          var doc = await PDFLib.PDFDocument.create();
          for (var i = 0; i < pages.length; i++) {
            var png = await h.canvasBlob(pages[i], "image/png");
            var img = await doc.embedPng(await png.arrayBuffer());
            var page = doc.addPage([595.28, 841.89]); /* A4 */
            page.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
          }
          h.download(new Blob([await doc.save()], { type: "application/pdf" }), "handwriting.pdf");
        }, "ghost")
      ),
      box,
      h.field("Preview", preview),
      h.note("Uses handwriting fonts already on your device (no fonts are downloaded), so the exact look varies between Windows, Mac, Android and iPhone. With several pages, PNG download gives you a ZIP with one image per page.")
    );
    inkSel.addEventListener("change", function () { inkCustom.value = inkSel.value; render(); });
    inkCustom.addEventListener("input", deb);
    size.addEventListener("input", function () { sizeL.textContent = size.value + " px"; deb(); });
    spacing.addEventListener("input", function () { spacingL.textContent = (+spacing.value).toFixed(2) + "×"; deb(); });
    on([inp, styleSel], deb);
    render();
  });

  /* ---------------- bionic-reading ---------------- */
  R("bionic-reading", function (root, h) {
    var inp = h.textarea("Paste the text you want to read faster…", 9);
    inp.value = "Bionic reading bolds the first part of each word so your eyes can glide from one fixation point to the next. Many readers find long articles, notes and study material easier to scan this way. Paste any text here and adjust the fixation slider until it feels comfortable.";
    var fixation = h.range(10, 80, 40, 5);
    var fixL = h.el("span", "hint", "40% of each word bolded");
    var preview = h.resultBox(), box = h.resultBox();

    function convert(text, pct, forHtml) {
      /* Returns escaped HTML (preview / copy-HTML share the same markup). */
      return text.replace(/\r\n/g, "\n").split("\n").map(function (line) {
        return line.split(/(\s+)/).map(function (tok) {
          if (!tok || /^\s+$/.test(tok)) return tok;
          var m = tok.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'’-]+)([^\p{L}\p{N}]*)$/u);
          if (!m) return h.esc(tok);
          var chars = Array.from(m[2]);
          var n = Math.max(1, Math.ceil(chars.length * pct / 100));
          if (chars.length === 1) n = 1;
          return h.esc(m[1]) + "<strong>" + h.esc(chars.slice(0, n).join("")) + "</strong>" +
            h.esc(chars.slice(n).join("")) + h.esc(m[3]);
        }).join("");
      }).join(forHtml ? "</p>\n<p>" : "<br>");
    }
    function upd() {
      var pct = +fixation.value;
      fixL.textContent = pct + "% of each word bolded";
      var t = inp.value;
      if (!t.trim()) { preview.hidden = true; box.hidden = true; return; }
      h.show(preview, "<div style='font-size:18px;line-height:1.75'>" + convert(t, pct, false) + "</div>");
      h.show(box, h.statsRow([
        ["Words", h.fmtNum(t.trim().split(/\s+/).length, 0)],
        ["Characters", h.fmtNum(t.length, 0)],
        ["Est. reading time", Math.max(1, Math.round(t.trim().split(/\s+/).length / 200 * 60)) + " sec"]
      ]));
    }
    root.append(
      h.field("Your text", inp),
      h.row(h.field("Fixation strength", fixation)),
      h.row(fixL),
      h.actions(
        h.copyBtn(function () {
          if (!inp.value.trim()) throw new Error("Add some text first.");
          return "<p>" + convert(inp.value, +fixation.value, true) + "</p>";
        }, "Copy as HTML"),
        h.btn("Download .html", function () {
          if (!inp.value.trim()) throw new Error("Add some text first.");
          h.downloadText("<!DOCTYPE html>\n<html><head><meta charset='utf-8'><title>Bionic reading</title></head>" +
            "<body style='font-family:Georgia,serif;font-size:19px;line-height:1.75;max-width:720px;margin:40px auto;padding:0 20px'>" +
            "<p>" + convert(inp.value, +fixation.value, true) + "</p></body></html>", "bionic-reading.html", "text/html;charset=utf-8");
        }, "ghost")
      ),
      preview, box,
      h.note("Tip: 30–50% fixation suits most readers. “Copy as HTML” pastes into blogs, Notion-style editors and web pages with the bolding kept.")
    );
    on([inp, fixation], upd);
    upd();
  });

  /* ---------------- fancy-font-generator ---------------- */
  R("fancy-font-generator", function (root, h) {
    function rangeMap(upper, lower, digit, exceptions) {
      var map = {}, i;
      if (upper != null) for (i = 0; i < 26; i++) map[String.fromCharCode(65 + i)] = String.fromCodePoint(upper + i);
      if (lower != null) for (i = 0; i < 26; i++) map[String.fromCharCode(97 + i)] = String.fromCodePoint(lower + i);
      if (digit != null) for (i = 0; i < 10; i++) map[String(i)] = String.fromCodePoint(digit + i);
      if (exceptions) Object.keys(exceptions).forEach(function (k) { map[k] = exceptions[k]; });
      return function (t) {
        return Array.from(t).map(function (c) { return map[c] || c; }).join("");
      };
    }
    function combining(mark) {
      return function (t) {
        return Array.from(t).map(function (c) { return /\s/.test(c) ? c : c + mark; }).join("");
      };
    }
    var circled = rangeMap(0x24B6, 0x24D0, null, { "0": "⓪" });
    (function () { /* circled digits 1-9 start at ① */
      var base = circled;
      circled = function (t) {
        return Array.from(base(t)).map(function (c) {
          return (c >= "1" && c <= "9") ? String.fromCodePoint(0x2460 + (+c) - 1) : c;
        }).join("");
      };
    })();
    var smallCapsMap = {
      a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ", j: "ᴊ", k: "ᴋ",
      l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ꞯ", r: "ʀ", s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ",
      w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ"
    };
    var upsideMap = {
      a: "ɐ", b: "q", c: "ɔ", d: "p", e: "ǝ", f: "ɟ", g: "ƃ", h: "ɥ", i: "ᴉ", j: "ɾ", k: "ʞ",
      l: "˥", m: "ɯ", n: "u", o: "o", p: "d", q: "b", r: "ɹ", s: "s", t: "ʇ", u: "n", v: "ʌ",
      w: "ʍ", x: "x", y: "ʎ", z: "z",
      A: "∀", B: "𐐒", C: "Ɔ", D: "ᗡ", E: "Ǝ", F: "Ⅎ", G: "⅁", H: "H", I: "I", J: "ſ", K: "ʞ",
      L: "˥", M: "W", N: "N", O: "O", P: "Ԁ", Q: "Ό", R: "ᴚ", S: "S", T: "⊥", U: "∩", V: "Λ",
      W: "M", X: "X", Y: "⅄", Z: "Z",
      "0": "0", "1": "Ɩ", "2": "Ƨ", "3": "Ɛ", "4": "ㄣ", "5": "Ƽ", "6": "9", "7": "ㄥ", "8": "8", "9": "6",
      ".": "˙", ",": "'", "?": "¿", "!": "¡", "'": ",", '"': "„", "(": ")", ")": "(", "[": "]", "]": "[", "&": "⅋"
    };
    var STYLES = [
      ["Bold", rangeMap(0x1D400, 0x1D41A, 0x1D7CE)],
      ["Italic", rangeMap(0x1D434, 0x1D44E, null, { h: "ℎ" })],
      ["Bold Italic", rangeMap(0x1D468, 0x1D482, null)],
      ["Script / Cursive", rangeMap(0x1D49C, 0x1D4B6, null,
        { B: "ℬ", E: "ℰ", F: "ℱ", H: "ℋ", I: "ℐ", L: "ℒ", M: "ℳ", R: "ℛ", e: "ℯ", g: "ℊ", o: "ℴ" })],
      ["Bold Script", rangeMap(0x1D4D0, 0x1D4EA, null)],
      ["Fraktur / Gothic", rangeMap(0x1D504, 0x1D51E, null,
        { C: "ℭ", H: "ℌ", I: "ℑ", R: "ℜ", Z: "ℨ" })],
      ["Bold Fraktur", rangeMap(0x1D56C, 0x1D586, null)],
      ["Double-Struck", rangeMap(0x1D538, 0x1D552, 0x1D7D8,
        { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" })],
      ["Sans-Serif", rangeMap(0x1D5A0, 0x1D5BA, 0x1D7E2)],
      ["Sans Bold", rangeMap(0x1D5D4, 0x1D5EE, 0x1D7EC)],
      ["Sans Italic", rangeMap(0x1D608, 0x1D622, null)],
      ["Monospace / Typewriter", rangeMap(0x1D670, 0x1D68A, 0x1D7F6)],
      ["Circled", circled],
      ["Squared", rangeMap(0x1F130, 0x1F130, null)],
      ["Negative Circled", rangeMap(0x1F150, 0x1F150, null)],
      ["Negative Squared", rangeMap(0x1F170, 0x1F170, null)],
      ["Fullwidth", rangeMap(0xFF21, 0xFF41, 0xFF10)],
      ["Small Caps", function (t) {
        return Array.from(t).map(function (c) { return smallCapsMap[c.toLowerCase()] || c; }).join("");
      }],
      ["Upside Down", function (t) {
        return Array.from(t).reverse().map(function (c) { return upsideMap[c] || c; }).join("");
      }],
      ["Strikethrough", combining("̶")],
      ["Underline", combining("̲")]
    ];

    var inp = h.textarea("Type your name, bio or caption…", 3);
    inp.value = "Hello World 123";
    var list = h.el("div"), box = h.resultBox();
    var rows = STYLES.map(function (style) {
      var wrap = h.el("div", "result");
      wrap.style.marginTop = "12px";
      wrap.style.padding = "14px 18px";
      var label = h.el("div", "hint", h.esc(style[0]));
      var out = h.el("div");
      out.style.fontSize = "20px";
      out.style.margin = "6px 0 10px";
      out.style.overflowWrap = "anywhere";
      var copy = h.btn("Copy", function () {
        if (!out.textContent) throw new Error("Type some text first.");
        return h.copyText(out.textContent);
      }, "ghost");
      wrap.append(label, out, copy);
      list.appendChild(wrap);
      return { fn: style[1], out: out };
    });
    function upd() {
      var t = inp.value;
      var shown = t.slice(0, 500);
      rows.forEach(function (r) { r.out.textContent = shown ? r.fn(shown) : "—"; });
      if (t.length > 500) {
        h.show(box, "<p class='note'>⚠️ Showing the first 500 characters — fancy text works best for names, bios and captions.</p>");
      } else box.hidden = true;
    }
    root.append(
      h.field("Your text", inp), box, list,
      h.note("These are Unicode characters, not fonts — paste them into Instagram, WhatsApp, X, Facebook or YouTube bios and captions. Characters a style does not have (like some symbols or non-English letters) are kept as-is, and a few older apps may show boxes for the rarer styles.")
    );
    inp.addEventListener("input", upd);
    upd();
  });

  /* ---------------- text-repeater ---------------- */
  R("text-repeater", function (root, h) {
    var MAX_CHARS = 200000;
    var inp = h.textarea("Text or emoji to repeat… e.g. Happy Birthday! 🎂", 3);
    inp.value = "Happy Birthday! 🎂";
    var count = h.input("number", 10); count.min = 1; count.max = 10000; count.step = 1;
    var sep = h.select([
      [" ", "Space"], ["\n", "New line"], ["", "No separator"], [", ", "Comma + space"], [",", "Comma"]
    ], " ");
    var out = mkOut(h, 9), box = h.resultBox();
    var current = "", error = "";
    function upd() {
      var text = inp.value;
      var n = Math.floor(+count.value);
      error = ""; current = "";
      if (!text) { out.value = ""; box.hidden = true; return; }
      if (!isFinite(n) || n < 1) { error = "Enter how many times to repeat (1 or more)."; }
      else if (n > 10000) { error = "Maximum 10,000 repetitions — lower the count."; }
      else {
        var total = text.length * n + sep.value.length * (n - 1);
        if (total > MAX_CHARS) {
          error = "That would make " + h.fmtNum(total, 0) + " characters — over the " +
            h.fmtNum(MAX_CHARS, 0) + " character limit. Reduce the count or shorten the text.";
        } else {
          current = new Array(n).fill(text).join(sep.value);
        }
      }
      out.value = current;
      if (error) h.show(box, "<p class='note'>⚠️ " + h.esc(error) + "</p>");
      else h.show(box, h.statsRow([
        ["Repetitions", h.fmtNum(n, 0)],
        ["Total characters", h.fmtNum(Array.from(current).length, 0)],
        ["Words", h.fmtNum(current.trim() ? current.trim().split(/\s+/).length : 0, 0)]
      ]));
    }
    var presets = ["😀", "❤️", "🔥", "⭐", "🙏", "🎉"].map(function (e) {
      return h.btn(e, function () { inp.value = e; upd(); }, "ghost");
    });
    root.append(
      h.field("Text / emoji", inp),
      h.actions.apply(null, presets),
      h.row(h.field("Repeat how many times?", count), h.field("Separator", sep)),
      h.field("Repeated text", out),
      h.actions(
        h.copyBtn(function () { if (error) throw new Error(error); if (!current) throw new Error("Add some text first."); return current; }),
        h.btn("Download .txt", function () {
          if (error) throw new Error(error);
          if (!current) throw new Error("Add some text first.");
          h.downloadText(current, "repeated-text.txt");
        }, "ghost")),
      box
    );
    on([inp, count, sep], upd);
    upd();
  });

  /* ---------------- dictionary ---------------- */
  R("dictionary", function (root, h) {
    var inp = h.input("text", "", "Type an English word… e.g. serendipity");
    inp.autocomplete = "off";
    var box = h.resultBox();
    var plainText = "";
    var busyBtn = null;

    function audioUrl(phonetics) {
      for (var i = 0; i < (phonetics || []).length; i++) {
        var a = phonetics[i] && phonetics[i].audio;
        if (a) {
          if (a.indexOf("//") === 0) a = "https:" + a;
          if (/^https:\/\//.test(a)) return a;
        }
      }
      return "";
    }
    function render(entries, word) {
      var html = "", plain = [];
      entries.forEach(function (entry) {
        var phonetic = entry.phonetic || "";
        if (!phonetic && entry.phonetics) {
          for (var i = 0; i < entry.phonetics.length; i++) {
            if (entry.phonetics[i].text) { phonetic = entry.phonetics[i].text; break; }
          }
        }
        var audio = audioUrl(entry.phonetics);
        html += "<h3 style='font-size:26px;margin-bottom:2px'>" + h.esc(entry.word || word) + "</h3>";
        plain.push((entry.word || word) + (phonetic ? " " + phonetic : ""));
        if (phonetic) html += "<p class='note' style='margin:0 0 8px'>" + h.esc(phonetic) + "</p>";
        if (audio) html += "<p><audio controls preload='none' src='" + h.esc(audio) + "'></audio></p>";
        (entry.meanings || []).forEach(function (meaning) {
          html += "<h4 style='margin:16px 0 6px'>" + h.esc(meaning.partOfSpeech || "") + "</h4><ol style='margin:0;padding-left:22px'>";
          plain.push("\n" + (meaning.partOfSpeech || ""));
          (meaning.definitions || []).slice(0, 8).forEach(function (def, idx) {
            html += "<li style='margin-bottom:8px'>" + h.esc(def.definition || "");
            plain.push((idx + 1) + ". " + (def.definition || ""));
            if (def.example) {
              html += "<br><em class='note'>“" + h.esc(def.example) + "”</em>";
              plain.push("   Example: " + def.example);
            }
            var syns = (def.synonyms || []).slice(0, 8);
            if (syns.length) {
              html += "<br><span class='hint'>Synonyms: " + h.esc(syns.join(", ")) + "</span>";
              plain.push("   Synonyms: " + syns.join(", "));
            }
            html += "</li>";
          });
          html += "</ol>";
          var mSyn = (meaning.synonyms || []).slice(0, 12);
          var mAnt = (meaning.antonyms || []).slice(0, 12);
          if (mSyn.length) { html += "<p class='hint'>Synonyms: " + h.esc(mSyn.join(", ")) + "</p>"; plain.push("Synonyms: " + mSyn.join(", ")); }
          if (mAnt.length) { html += "<p class='hint'>Antonyms: " + h.esc(mAnt.join(", ")) + "</p>"; plain.push("Antonyms: " + mAnt.join(", ")); }
        });
        if (entry.sourceUrls && entry.sourceUrls.length) {
          html += "<p class='hint'>Source: " + h.esc(entry.sourceUrls.join(", ")) + "</p>";
        }
      });
      plainText = plain.join("\n");
      h.show(box, html);
    }
    async function lookup(word) {
      word = String(word || inp.value).trim().toLowerCase();
      if (!word) throw new Error("Type a word to look up.");
      if (/\s/.test(word)) throw new Error("Look up one word at a time (no spaces).");
      if (!/^[a-z][a-z'-]*$/.test(word)) throw new Error("Please enter an English word using letters only.");
      inp.value = word;
      var done = busyBtn ? h.busy(busyBtn, "Looking up…") : function () {};
      h.show(box, "<p class='note'>Looking up “" + h.esc(word) + "”…</p>");
      try {
        var resp;
        try {
          resp = await fetch("https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(word));
        } catch (e) {
          throw new Error("Could not reach the dictionary service. Check your internet connection and try again.");
        }
        if (resp.status === 404) {
          plainText = "";
          h.show(box, "<p class='note'>😕 No definition found for “" + h.esc(word) +
            "”. Check the spelling, or try the base form of the word (e.g. “run” instead of “running”).</p>");
          return;
        }
        if (!resp.ok) throw new Error("Dictionary service returned an error (" + resp.status + "). Please try again in a moment.");
        var data = await resp.json();
        if (!Array.isArray(data) || !data.length) throw new Error("No definition found for “" + word + "”.");
        render(data, word);
      } finally { done(); }
    }
    busyBtn = h.btn("🔍 Look up", function () { return lookup(); });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        lookup().catch(function (err) { h.toast(err.message, true); });
      }
    });
    var samples = ["serendipity", "ephemeral", "ubiquitous", "resilience"].map(function (w) {
      return h.btn(w, function () { return lookup(w); }, "ghost");
    });
    root.append(
      h.field("English word", inp),
      h.actions(busyBtn,
        h.copyBtn(function () { if (!plainText) throw new Error("Look up a word first."); return plainText; }, "Copy definitions")),
      h.actions.apply(null, samples),
      box,
      h.note("Definitions come from the free Dictionary API (dictionaryapi.dev). This is the one text tool that uses the network: only the single word you look up is sent to that service — nothing else you type on this site leaves your browser.")
    );
  });
})();
