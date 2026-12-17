/* ToolsForAll batch 9 — Voice Translator (Indian Girl Voice).
   Speak (Web Speech recognition, en-IN / hi-IN) or type, and the site speaks
   it back in an Indian female voice from the device's own speechSynthesis
   voices. No audio is recorded or uploaded by ToolsForAll; recognition may
   use the browser's speech service (labelled in the UI). */
(function () {
  "use strict";
  var R = window.TFA.register;

  R("voice-translator-indian-girl", function (root, h) {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    var canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

    var PRESETS = [
      { id: "sweet", name: "🌸 Sweet", pitch: 1.25, rate: 0.98, volume: 1,
        sample: "Hello! I am your sweet Indian voice. Type anything and I will say it for you." },
      { id: "natural", name: "🙂 Natural", pitch: 1.05, rate: 1.0, volume: 1,
        sample: "Hi there, this is my natural voice. Speak or type, and I will repeat it back." },
      { id: "soft", name: "🤍 Soft", pitch: 1.12, rate: 0.88, volume: 0.9,
        sample: "Hello, this is the soft voice. Slow, gentle and easy to listen to." },
      { id: "cheerful", name: "🎉 Cheerful", pitch: 1.35, rate: 1.08, volume: 1,
        sample: "Hey hey! This is the cheerful voice. Let us make it fun and full of energy!" },
      { id: "mature", name: "🌷 Mature", pitch: 0.88, rate: 0.94, volume: 1,
        sample: "Hello, this is the mature voice. Calm, clear and confident." }
    ];
    /* Device voice names that are known Indian female voices, plus generic
       female markers. Male Indian voices are excluded explicitly. */
    var FEMALE_HINTS = ["heera", "kalpana", "veena", "lekha", "neerja", "swara",
      "priya", "ananya", "aarohi", "kavya", "pallavi", "shreya", "divya",
      "pooja", "riya", "female", "woman", "girl"];
    var MALE_HINTS = ["prabhat", "madhur", "rishi", "hemant", "valluvar",
      "male", " man", "boy"];

    var savedPreset = "sweet", savedLang = "en-IN";
    try {
      savedPreset = localStorage.getItem("tfa-voice-preset") || savedPreset;
      savedLang = localStorage.getItem("tfa-voice-lang") || savedLang;
    } catch (e) { /* ignore */ }
    if (!PRESETS.some(function (p) { return p.id === savedPreset; })) savedPreset = "sweet";
    if (savedLang !== "hi-IN") savedLang = "en-IN";
    var preset = PRESETS.filter(function (p) { return p.id === savedPreset; })[0];

    /* ---------- scoped styles (dark-safe via site variables) ---------- */
    var style = document.createElement("style");
    style.textContent =
      ".vt-wrap{text-align:center}" +
      ".vt-mic{width:104px;height:104px;border-radius:50%;border:none;cursor:pointer;font-size:46px;" +
      "color:#fff;background:radial-gradient(circle at 32% 28%,#1db98c,#0b7a5c 62%,#08614a);" +
      "box-shadow:0 10px 28px rgba(11,122,92,.4);transition:transform .15s ease,box-shadow .2s ease;font-family:inherit}" +
      ".vt-mic:hover{transform:translateY(-2px) scale(1.03);box-shadow:0 14px 34px rgba(11,122,92,.5)}" +
      ".vt-mic:active{transform:scale(.96)}" +
      ".vt-mic:disabled{opacity:.5;cursor:not-allowed;transform:none}" +
      ".vt-mic.listening{background:radial-gradient(circle at 32% 28%,#f87171,#dc2626 62%,#991b1b);" +
      "box-shadow:0 0 0 0 rgba(220,38,38,.55);animation:vt-pulse 1.4s ease-out infinite}" +
      "@keyframes vt-pulse{0%{box-shadow:0 0 0 0 rgba(220,38,38,.55)}100%{box-shadow:0 0 0 26px rgba(220,38,38,0)}}" +
      ".vt-mic-label{font-weight:700;margin:12px 0 2px}" +
      ".vt-status{min-height:24px;color:var(--muted);font-size:14.5px;margin:4px 0 14px}" +
      ".vt-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:11px;margin:6px 0 4px;text-align:left}" +
      ".vt-preset{border:1.5px solid var(--line);background:var(--card);color:var(--ink);border-radius:14px;" +
      "padding:13px 14px;cursor:pointer;font-family:inherit;text-align:left;transition:border-color .15s,transform .12s,box-shadow .15s}" +
      ".vt-preset:hover{border-color:var(--brand);transform:translateY(-1px)}" +
      ".vt-preset.selected{border-color:var(--brand);background:var(--brand-soft);box-shadow:0 4px 16px rgba(11,122,92,.18)}" +
      ".vt-preset .vt-p-name{display:block;font-weight:800;font-size:16px;margin-bottom:8px}" +
      ".vt-preview{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:6px 13px;border-radius:999px;" +
      "border:1.5px solid var(--brand-soft-border);background:var(--brand-soft);color:var(--brand-dark);" +
      "font:700 13.5px inherit;cursor:pointer}" +
      ".vt-preview:hover{border-color:var(--brand)}" +
      ".vt-voice-info{font-size:13.5px;color:var(--muted);margin-top:10px}" +
      ".vt-voice-info.warn{color:var(--danger);font-weight:600}" +
      "@media(prefers-reduced-motion:reduce){.vt-mic,.vt-preset{transition:none}.vt-mic.listening{animation:none}" +
      ".vt-mic:hover,.vt-preset:hover{transform:none}}";
    root.appendChild(style);

    /* ---------- UI ---------- */
    var wrap = h.el("div", "vt-wrap");
    var micBtn = h.el("button", "vt-mic", "🎙️");
    micBtn.type = "button";
    micBtn.setAttribute("aria-label", "Tap and speak — the site will say it back in an Indian girl voice");
    var micLabel = h.el("p", "vt-mic-label", "Tap the mic and speak");
    var status = h.el("p", "vt-status", "…or type below and press Speak.");
    status.setAttribute("aria-live", "polite");

    var langSel = h.select([["en-IN", "English (India)"], ["hi-IN", "Hindi (हिन्दी)"]], savedLang);
    var text = h.textarea("Type something here… e.g. Hello, how are you today?", 4);
    text.spellcheck = true;

    var presetGrid = h.el("div", "vt-presets");
    presetGrid.setAttribute("role", "radiogroup");
    presetGrid.setAttribute("aria-label", "Choose a voice");
    var presetCards = {};
    PRESETS.forEach(function (p) {
      var card = h.el("button", "vt-preset");
      card.type = "button";
      card.setAttribute("role", "radio");
      var name = h.el("span", "vt-p-name", h.esc(p.name));
      var preview = h.el("span", "vt-preview", "▶ Preview");
      preview.setAttribute("aria-label", "Preview the " + p.name.replace(/^\S+\s/, "") + " voice");
      card.appendChild(name);
      card.appendChild(preview);
      card.addEventListener("click", function (e) {
        selectPreset(p, true);
        if (e.target === preview || preview.contains(e.target)) speak(p.sample, p);
      });
      presetCards[p.id] = card;
      presetGrid.appendChild(card);
    });

    var voiceInfo = h.el("p", "vt-voice-info", "Checking the voices on your device…");
    voiceInfo.setAttribute("aria-live", "polite");

    function setStatus(msg) { status.textContent = msg; }

    function selectPreset(p, save) {
      preset = p;
      PRESETS.forEach(function (x) {
        var card = presetCards[x.id];
        card.classList.toggle("selected", x.id === p.id);
        card.setAttribute("aria-checked", x.id === p.id ? "true" : "false");
      });
      if (save) { try { localStorage.setItem("tfa-voice-preset", p.id); } catch (e) { /* ignore */ } }
      paintVoiceInfo();
    }

    /* ---------- voice picking: Indian female first, honest fallback ---------- */
    function normLang(v) { return (v.lang || "").replace("_", "-").toLowerCase(); }
    function isIndian(v) { return /^(en|hi)-in$/.test(normLang(v)); }
    function isFemale(v) {
      var n = " " + (v.name || "").toLowerCase() + " ";
      if (MALE_HINTS.some(function (m) { return n.indexOf(m) !== -1; })) return false;
      if (FEMALE_HINTS.some(function (f) { return n.indexOf(f) !== -1; })) return true;
      /* Chrome's Hindi voice ("Google हिन्दी") is female but unnamed as such. */
      if (normLang(v) === "hi-in" && n.indexOf("google") !== -1) return true;
      return false;
    }
    function isMale(v) {
      var n = " " + (v.name || "").toLowerCase() + " ";
      return MALE_HINTS.some(function (m) { return n.indexOf(m) !== -1; });
    }
    /* Returns {voice, kind} — kind: indian-female | indian | fallback | none.
       Presets spread across multiple Indian female voices when available. */
    function pickVoice(forPreset, wantLang) {
      if (!canSpeak) return { voice: null, kind: "none" };
      var voices = window.speechSynthesis.getVoices() || [];
      if (!voices.length) return { voice: null, kind: "none" };
      var idx = PRESETS.indexOf(forPreset);
      function spread(list) {
        var sameLang = list.filter(function (v) { return normLang(v) === wantLang.toLowerCase(); });
        var pool = sameLang.length ? sameLang : list;
        return pool[idx % pool.length];
      }
      var indianFemale = voices.filter(function (v) { return isIndian(v) && isFemale(v); });
      if (indianFemale.length) return { voice: spread(indianFemale), kind: "indian-female" };
      var indianUnknown = voices.filter(function (v) { return isIndian(v) && !isMale(v); });
      if (indianUnknown.length) return { voice: spread(indianUnknown), kind: "indian" };
      var femaleAny = voices.filter(function (v) {
        return isFemale(v) && /^(en|hi)-/.test(normLang(v));
      });
      if (femaleAny.length) return { voice: spread(femaleAny), kind: "fallback" };
      return { voice: voices.filter(function (v) { return v.default; })[0] || voices[0], kind: "fallback" };
    }
    function paintVoiceInfo() {
      if (!canSpeak) {
        voiceInfo.textContent = "⚠️ This browser cannot speak aloud — try Chrome, Edge or Safari.";
        voiceInfo.classList.add("warn");
        return;
      }
      var picked = pickVoice(preset, langSel.value);
      if (!picked.voice) {
        voiceInfo.textContent = "Checking the voices on your device…";
        voiceInfo.classList.remove("warn");
        return;
      }
      var label = picked.voice.name + " (" + picked.voice.lang + ")";
      if (picked.kind === "indian-female") {
        voiceInfo.textContent = "🇮🇳 Indian girl voice on your device: " + label;
        voiceInfo.classList.remove("warn");
      } else if (picked.kind === "indian") {
        voiceInfo.textContent = "🇮🇳 Indian voice on your device: " + label +
          " (your device does not label its gender — the " +
          preset.name.replace(/^\S+\s/, "") + " style is applied on top).";
        voiceInfo.classList.remove("warn");
      } else {
        voiceInfo.textContent = "⚠️ No Indian girl voice found on this device, so the closest " +
          "fallback voice is used instead: " + label +
          ". For a real Indian voice, try Microsoft Edge or Chrome, or add an " +
          "English (India) / Hindi voice in your device settings.";
        voiceInfo.classList.add("warn");
      }
    }

    /* ---------- speaking back ---------- */
    function speak(rawText, forPreset) {
      var t = (rawText || "").trim();
      if (!t) { setStatus("Type something first, or tap the mic and speak."); return; }
      if (!canSpeak) { setStatus("⚠️ This browser cannot speak aloud — try Chrome, Edge or Safari."); return; }
      var p = forPreset || preset;
      /* Devanagari text is spoken as Hindi even if English is selected. */
      var wantLang = /[ऀ-ॿ]/.test(t) ? "hi-IN" : langSel.value;
      var picked = pickVoice(p, wantLang);
      window.speechSynthesis.cancel();
      /* Chunk long text at sentence boundaries — some browsers cut off
         long utterances (same approach as the Text to Speech tool). */
      var chunks = t.match(/[^.!?\n]+[.!?\n]*/g) || [t], buf = "", parts = [];
      chunks.forEach(function (c) {
        if ((buf + c).length > 220) { if (buf) parts.push(buf); buf = c; } else buf += c;
      });
      if (buf.trim()) parts.push(buf);
      parts.forEach(function (part, i) {
        var u = new SpeechSynthesisUtterance(part.trim());
        if (picked.voice) { u.voice = picked.voice; u.lang = picked.voice.lang; }
        else u.lang = wantLang;
        u.pitch = p.pitch; u.rate = p.rate; u.volume = p.volume;
        if (i === 0) u.onstart = function () { setStatus("🔊 Speaking in the " + p.name.replace(/^\S+\s/, "") + " voice…"); };
        if (i === parts.length - 1) {
          u.onend = function () { setStatus("Done. Tap the mic or press Speak to hear it again."); };
        }
        u.onerror = function (e) {
          if (e.error !== "canceled" && e.error !== "interrupted") {
            setStatus("Speech error: " + e.error + ". Please try again.");
          }
        };
        window.speechSynthesis.speak(u);
      });
    }

    /* ---------- listening (mic only on tap) ---------- */
    var rec = null, listening = false;
    function stopListening() {
      if (rec) { try { rec.stop(); } catch (e) { /* ignore */ } }
    }
    function startListening() {
      if (!SR) return;
      if (canSpeak) window.speechSynthesis.cancel();
      rec = new SR();
      rec.lang = langSel.value;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      var finalText = "";
      rec.onstart = function () {
        listening = true;
        micBtn.classList.add("listening");
        micBtn.textContent = "⏹️";
        micLabel.textContent = "Listening… tap to stop";
        setStatus("🎙️ Listening in " + (langSel.value === "hi-IN" ? "Hindi" : "English (India)") + " — speak now.");
      };
      rec.onresult = function (ev) {
        var interim = "";
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          if (ev.results[i].isFinal) finalText += ev.results[i][0].transcript;
          else interim += ev.results[i][0].transcript;
        }
        if (interim.trim()) setStatus("🎙️ Hearing you…");
        if (finalText.trim()) text.value = finalText.trim();
      };
      rec.onerror = function (ev) {
        var msgs = {
          "not-allowed": "Microphone permission was blocked. Allow mic access for this site in your browser, then tap the mic again — or just type below.",
          "service-not-allowed": "Microphone permission was blocked. Allow mic access for this site in your browser, then tap the mic again — or just type below.",
          "no-speech": "I did not hear anything. Tap the mic and speak a little closer.",
          "audio-capture": "No microphone was found on this device. You can still type below and press Speak.",
          "network": "Speech recognition needs an internet connection in this browser. Check your connection, or type below instead.",
          "language-not-supported": "This browser does not support recognition for that language. Try the other language, or type below."
        };
        if (ev.error !== "aborted") setStatus("⚠️ " + (msgs[ev.error] || ("Recognition error: " + ev.error + ". You can still type below.")));
      };
      rec.onend = function () {
        listening = false;
        micBtn.classList.remove("listening");
        micBtn.textContent = "🎙️";
        micLabel.textContent = "Tap the mic and speak";
        if (finalText.trim()) speak(finalText);
      };
      try { rec.start(); }
      catch (e) { setStatus("⚠️ Could not start the microphone. You can still type below and press Speak."); }
    }
    micBtn.addEventListener("click", function () {
      if (listening) stopListening();
      else startListening();
    });

    var speakBtn = h.btn("🔊 Speak", function () { speak(text.value); });
    var stopBtn = h.btn("⏹ Stop", function () {
      if (canSpeak) window.speechSynthesis.cancel();
      stopListening();
      setStatus("Stopped.");
    }, "ghost");

    langSel.addEventListener("change", function () {
      try { localStorage.setItem("tfa-voice-lang", langSel.value); } catch (e) { /* ignore */ }
      paintVoiceInfo();
    });
    text.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") speak(text.value);
    });

    wrap.appendChild(micBtn);
    wrap.appendChild(micLabel);
    wrap.appendChild(status);
    root.append(
      wrap,
      h.field("I will speak in", langSel,
        "Also sets the language the mic listens for: English (India) or Hindi."),
      h.field("…or type here", text, "Press Speak (or Ctrl+Enter) and hear it in the voice below."),
      h.actions(speakBtn, stopBtn),
      h.field("Choose her voice", presetGrid,
        "Tap a voice to select it, ▶ Preview to hear a sample. Your choice is remembered on this device."),
      voiceInfo,
      h.note("🎙️ The mic starts only when you tap it — never on its own. Speech recognition may use " +
        "your browser's speech service (in Chrome/Edge, your voice is sent to that service to turn it " +
        "into text); ToolsForAll itself records and uploads nothing. Speaking back uses voices already " +
        "on your device, so it is free and works offline once voices are installed."),
      h.note(SR
        ? "Tip: speaking works best in Chrome or Edge. If the mic does not respond, check the browser's microphone permission for this site."
        : "⚠️ Voice input is not supported in this browser — please open this page in Google Chrome or Microsoft Edge to speak. Typing and the Speak button still work here.")
    );
    if (!SR) {
      micBtn.disabled = true;
      micLabel.textContent = "Mic needs Chrome or Edge — typing works here";
    }
    selectPreset(preset, false);
    paintVoiceInfo();
    if (canSpeak) {
      /* Voices often load asynchronously; repaint when they arrive. */
      window.speechSynthesis.addEventListener("voiceschanged", paintVoiceInfo);
      if (window.speechSynthesis.getVoices().length) paintVoiceInfo();
      setTimeout(function () {
        if (!window.speechSynthesis.getVoices().length) {
          voiceInfo.textContent = "⚠️ No speaking voices found on this device yet. " +
            "Try Microsoft Edge or Chrome, or add an English (India) / Hindi voice " +
            "in your device settings, then reload this page.";
          voiceInfo.classList.add("warn");
        }
      }, 1800);
    }
  });
})();
