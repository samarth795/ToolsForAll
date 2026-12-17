/* ToolsForAll batch 8 (Text): English <-> Hindi translator.
   Instant built-in phrase/word dictionary works immediately and offline.
   Optional AI mode downloads a pinned Transformers.js + OPUS-MT model into
   the browser (first use needs internet; text itself is never uploaded). */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* [english, hindi] — phrases first in lookup (longest match wins). */
  var PAIRS = [
    ["good morning", "सुप्रभात"], ["good afternoon", "नमस्कार"], ["good evening", "शुभ संध्या"],
    ["good night", "शुभ रात्रि"], ["thank you very much", "बहुत-बहुत धन्यवाद"], ["thank you", "धन्यवाद"],
    ["how are you", "आप कैसे हैं"], ["i am fine", "मैं ठीक हूँ"], ["what is your name", "आपका नाम क्या है"],
    ["my name is", "मेरा नाम है"], ["where are you from", "आप कहाँ से हैं"], ["i am from india", "मैं भारत से हूँ"],
    ["nice to meet you", "आपसे मिलकर खुशी हुई"], ["see you later", "फिर मिलेंगे"], ["see you tomorrow", "कल मिलेंगे"],
    ["please help me", "कृपया मेरी मदद कीजिए"], ["can you help me", "क्या आप मेरी मदद कर सकते हैं"],
    ["i need help", "मुझे मदद चाहिए"], ["i don't understand", "मैं समझ नहीं पा रहा हूँ"],
    ["i do not understand", "मैं समझ नहीं पा रहा हूँ"], ["do you speak english", "क्या आप अंग्रेज़ी बोलते हैं"],
    ["do you speak hindi", "क्या आप हिंदी बोलते हैं"], ["speak slowly please", "कृपया धीरे बोलिए"],
    ["please repeat", "कृपया दोहराइए"], ["how much is this", "यह कितने का है"], ["how much", "कितना"],
    ["too expensive", "बहुत महँगा है"], ["please give discount", "कृपया छूट दीजिए"],
    ["where is the station", "स्टेशन कहाँ है"], ["where is the hospital", "अस्पताल कहाँ है"],
    ["where is the toilet", "शौचालय कहाँ है"], ["i am lost", "मैं रास्ता भटक गया हूँ"],
    ["call the police", "पुलिस को बुलाइए"], ["call an ambulance", "एम्बुलेंस बुलाइए"],
    ["i need a doctor", "मुझे डॉक्टर चाहिए"], ["i am hungry", "मुझे भूख लगी है"],
    ["i am thirsty", "मुझे प्यास लगी है"], ["i am tired", "मैं थक गया हूँ"], ["i am happy", "मैं खुश हूँ"],
    ["i love india", "मुझे भारत से प्यार है"], ["i love you", "मैं तुमसे प्यार करता हूँ"],
    ["happy birthday", "जन्मदिन मुबारक"], ["congratulations", "बधाई हो"], ["best of luck", "शुभकामनाएँ"],
    ["welcome to india", "भारत में आपका स्वागत है"], ["have a nice day", "आपका दिन शुभ हो"],
    ["take care", "अपना ध्यान रखिए"], ["excuse me", "माफ़ कीजिए"], ["i am sorry", "मुझे खेद है"],
    ["no problem", "कोई बात नहीं"], ["of course", "बिल्कुल"], ["maybe later", "शायद बाद में"],
    ["right now", "अभी"], ["as soon as possible", "जितनी जल्दी हो सके"],
    ["what time is it", "समय क्या हुआ है"], ["today is monday", "आज सोमवार है"],
    ["i want water", "मुझे पानी चाहिए"], ["please give me water", "कृपया मुझे पानी दीजिए"],
    ["one cup of tea", "एक कप चाय"], ["the bill please", "कृपया बिल दीजिए"],
    ["keep the change", "बाकी पैसे रख लीजिए"], ["stop here please", "कृपया यहाँ रोकिए"],
    ["go straight", "सीधे जाइए"], ["turn left", "बाएँ मुड़िए"], ["turn right", "दाएँ मुड़िए"],
    ["near here", "यहाँ के पास"], ["far away", "बहुत दूर"], ["very good", "बहुत अच्छा"],
    ["very bad", "बहुत बुरा"], ["very nice", "बहुत बढ़िया"], ["well done", "शाबाश"],
    /* everyday words */
    ["hello", "नमस्ते"], ["hi", "नमस्ते"], ["bye", "अलविदा"], ["goodbye", "अलविदा"],
    ["yes", "हाँ"], ["no", "नहीं"], ["please", "कृपया"], ["sorry", "माफ़ कीजिए"],
    ["welcome", "स्वागत है"], ["thanks", "धन्यवाद"], ["friend", "दोस्त"], ["family", "परिवार"],
    ["mother", "माँ"], ["father", "पिता"], ["brother", "भाई"], ["sister", "बहन"],
    ["son", "बेटा"], ["daughter", "बेटी"], ["child", "बच्चा"], ["man", "आदमी"], ["woman", "औरत"],
    ["boy", "लड़का"], ["girl", "लड़की"], ["teacher", "शिक्षक"], ["student", "विद्यार्थी"],
    ["doctor", "डॉक्टर"], ["farmer", "किसान"], ["shopkeeper", "दुकानदार"], ["police", "पुलिस"],
    ["home", "घर"], ["house", "घर"], ["school", "स्कूल"], ["hospital", "अस्पताल"],
    ["market", "बाज़ार"], ["shop", "दुकान"], ["station", "स्टेशन"], ["airport", "हवाई अड्डा"],
    ["hotel", "होटल"], ["restaurant", "रेस्तरां"], ["temple", "मंदिर"], ["mosque", "मस्जिद"],
    ["church", "गिरजाघर"], ["village", "गाँव"], ["city", "शहर"], ["country", "देश"],
    ["india", "भारत"], ["delhi", "दिल्ली"], ["mumbai", "मुंबई"], ["road", "सड़क"],
    ["river", "नदी"], ["mountain", "पहाड़"], ["sea", "समुद्र"], ["forest", "जंगल"],
    ["tree", "पेड़"], ["flower", "फूल"], ["sun", "सूरज"], ["moon", "चाँद"], ["star", "तारा"],
    ["rain", "बारिश"], ["wind", "हवा"], ["fire", "आग"], ["earth", "धरती"], ["sky", "आकाश"],
    ["water", "पानी"], ["food", "खाना"], ["tea", "चाय"], ["coffee", "कॉफ़ी"], ["milk", "दूध"],
    ["rice", "चावल"], ["bread", "रोटी"], ["vegetable", "सब्ज़ी"], ["fruit", "फल"],
    ["mango", "आम"], ["banana", "केला"], ["apple", "सेब"], ["sugar", "चीनी"], ["salt", "नमक"],
    ["money", "पैसा"], ["price", "कीमत"], ["ticket", "टिकट"], ["train", "ट्रेन"], ["bus", "बस"],
    ["car", "गाड़ी"], ["bicycle", "साइकिल"], ["phone", "फ़ोन"], ["book", "किताब"],
    ["pen", "कलम"], ["paper", "कागज़"], ["table", "मेज़"], ["chair", "कुर्सी"], ["door", "दरवाज़ा"],
    ["window", "खिड़की"], ["room", "कमरा"], ["key", "चाबी"], ["bag", "बैग"], ["clothes", "कपड़े"],
    ["time", "समय"], ["day", "दिन"], ["night", "रात"], ["morning", "सुबह"], ["evening", "शाम"],
    ["today", "आज"], ["tomorrow", "कल"], ["yesterday", "कल"], ["week", "सप्ताह"], ["month", "महीना"],
    ["year", "साल"], ["hour", "घंटा"], ["minute", "मिनट"], ["monday", "सोमवार"], ["tuesday", "मंगलवार"],
    ["wednesday", "बुधवार"], ["thursday", "गुरुवार"], ["friday", "शुक्रवार"], ["saturday", "शनिवार"],
    ["sunday", "रविवार"], ["love", "प्यार"], ["happiness", "खुशी"], ["peace", "शांति"],
    ["truth", "सच"], ["work", "काम"], ["job", "नौकरी"], ["business", "व्यवसाय"],
    ["language", "भाषा"], ["hindi", "हिंदी"], ["english", "अंग्रेज़ी"], ["name", "नाम"],
    ["address", "पता"], ["number", "नंबर"], ["question", "सवाल"], ["answer", "जवाब"],
    ["help", "मदद"], ["problem", "समस्या"], ["idea", "विचार"], ["story", "कहानी"],
    ["song", "गीत"], ["movie", "फ़िल्म"], ["game", "खेल"], ["weather", "मौसम"],
    ["hot", "गरम"], ["cold", "ठंडा"], ["big", "बड़ा"], ["small", "छोटा"], ["new", "नया"],
    ["old", "पुराना"], ["good", "अच्छा"], ["bad", "बुरा"], ["beautiful", "सुंदर"],
    ["happy", "खुश"], ["sad", "उदास"], ["fast", "तेज़"], ["slow", "धीमा"], ["easy", "आसान"],
    ["difficult", "कठिन"], ["important", "महत्वपूर्ण"], ["free", "मुफ़्त"], ["cheap", "सस्ता"],
    ["expensive", "महँगा"], ["near", "पास"], ["far", "दूर"], ["left", "बायाँ"], ["right", "दायाँ"],
    ["up", "ऊपर"], ["down", "नीचे"], ["inside", "अंदर"], ["outside", "बाहर"],
    ["one", "एक"], ["two", "दो"], ["three", "तीन"], ["four", "चार"], ["five", "पाँच"],
    ["six", "छह"], ["seven", "सात"], ["eight", "आठ"], ["nine", "नौ"], ["ten", "दस"],
    ["hundred", "सौ"], ["thousand", "हज़ार"], ["i", "मैं"], ["you", "आप"], ["we", "हम"],
    ["they", "वे"], ["he", "वह"], ["she", "वह"], ["this", "यह"], ["that", "वह"],
    ["what", "क्या"], ["where", "कहाँ"], ["when", "कब"], ["why", "क्यों"], ["who", "कौन"],
    ["how", "कैसे"], ["and", "और"], ["or", "या"], ["but", "लेकिन"], ["because", "क्योंकि"],
    ["with", "के साथ"], ["without", "के बिना"], ["for", "के लिए"], ["from", "से"], ["to", "को"],
    ["in", "में"], ["on", "पर"], ["is", "है"], ["are", "हैं"], ["was", "था"], ["want", "चाहता हूँ"],
    ["need", "चाहिए"], ["like", "पसंद"], ["go", "जाना"], ["come", "आना"], ["eat", "खाना"],
    ["drink", "पीना"], ["sleep", "सोना"], ["speak", "बोलना"], ["listen", "सुनना"],
    ["read", "पढ़ना"], ["write", "लिखना"], ["learn", "सीखना"], ["teach", "सिखाना"],
    ["buy", "खरीदना"], ["sell", "बेचना"], ["give", "देना"], ["take", "लेना"], ["see", "देखना"],
    ["know", "जानना"], ["think", "सोचना"], ["understand", "समझना"], ["wait", "इंतज़ार"],
    ["stop", "रुकिए"], ["open", "खोलिए"], ["close", "बंद कीजिए"], ["start", "शुरू"], ["finish", "खत्म"]
  ];

  function norm(s) {
    return String(s || "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim()
      .replace(/^[.,!?;:"()]+|[.,!?;:"()]+$/g, "");
  }
  var EN2HI = {}, HI2EN = {}, PHRASES_EN = [], PHRASES_HI = [];
  PAIRS.forEach(function (p) {
    if (!EN2HI[p[0]]) EN2HI[p[0]] = p[1];
    if (!HI2EN[p[1]]) HI2EN[p[1]] = p[0];
    if (p[0].indexOf(" ") > -1) PHRASES_EN.push(p);
    if (p[1].indexOf(" ") > -1) PHRASES_HI.push([p[1], p[0]]);
  });
  PHRASES_EN.sort(function (a, b) { return b[0].length - a[0].length; });
  PHRASES_HI.sort(function (a, b) { return b[0].length - a[0].length; });

  /* Dictionary translation: longest-phrase match first, then word by word.
     Unknown words are kept as-is and counted, never silently dropped. */
  function dictionaryTranslate(text, dir) {
    var src = String(text || "");
    if (!src.trim()) return { text: "", known: 0, total: 0, coverage: 0, unknown: [] };
    var phrases = dir === "hi-en" ? PHRASES_HI : PHRASES_EN;
    var dict = dir === "hi-en" ? HI2EN : EN2HI;
    var known = 0, total = 0, unknown = [];
    /* Work sentence by sentence so punctuation survives. */
    var out = src.split(/(\n+)/).map(function (chunk) {
      if (/^\n+$/.test(chunk)) return chunk;
      return chunk.split(/([.!?।]+)/).map(function (part) {
        if (/^[.!?।]+$/.test(part)) return part;
        var work = dir === "hi-en" ? part : part.toLowerCase().replace(/[’‘]/g, "'");
        var held = [];
        phrases.forEach(function (p) {
          var needle = p[0], idx = 0;
          while (true) {
            var at = work.indexOf(needle, idx);
            if (at < 0) break;
            var before = at === 0 ? " " : work[at - 1];
            var after = work[at + needle.length] || " ";
            var boundary = dir === "hi-en"
              ? (/[\s,;:]/.test(before) && /[\s,;:]/.test(after))
              : (!/[a-z']/.test(before) && !/[a-z']/.test(after));
            if (!boundary) { idx = at + needle.length; continue; }
            var token = "\u0001" + held.length + "\u0002";
            held.push(p[1]);
            work = work.slice(0, at) + token + work.slice(at + needle.length);
            idx = at + token.length;
            known += needle.split(/\s+/).length; total += needle.split(/\s+/).length;
          }
        });
        var pieces = work.split(/(\s+|[,;:()"]+)/).map(function (tok) {
          if (!tok || /^(\s+|[,;:()"]+)$/.test(tok)) return tok;
          if (/^\u0001\d+\u0002$/.test(tok)) return tok;
          /* a held token may be glued to punctuation-split fragments */
          var m = tok.match(/^(\u0001\d+\u0002)(.*)$/);
          if (m) {
            var rest = m[2] ? translateToken(m[2]) : "";
            return m[1] + rest;
          }
          return translateToken(tok);
        });
        function translateToken(tok) {
          var key = dir === "hi-en" ? tok.trim() : norm(tok);
          if (!key) return tok;
          if (/^\d+([.,]\d+)?$/.test(key)) { total++; known++; return tok; }
          total++;
          if (dict[key]) { known++; return dict[key]; }
          if (unknown.indexOf(tok) < 0 && unknown.length < 20) unknown.push(tok);
          return tok; /* keep unknown word visible */
        }
        var joined = pieces.join("").replace(/\u0001(\d+)\u0002/g, function (_, i) { return held[+i]; });
        return joined.replace(/\s+([,;:])/g, "$1").replace(/^\s+/, function (s) { return s; });
      }).join("");
    }).join("");
    return { text: out.trim(), known: known, total: total,
      coverage: total ? Math.round(100 * known / total) : 0, unknown: unknown };
  }

  var TRANSFORMERS_CDN = "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2";
  var MODELS = { "en-hi": "Xenova/opus-mt-en-hi", "hi-en": "Xenova/opus-mt-hi-en" };
  var pipes = {}; /* dir -> Promise<pipeline> */

  function loadPipeline(dir, onProgress) {
    if (pipes[dir]) return pipes[dir];
    pipes[dir] = import(TRANSFORMERS_CDN).then(function (mod) {
      if (mod.env) { mod.env.allowLocalModels = false; }
      return mod.pipeline("translation", MODELS[dir], {
        quantized: true,
        progress_callback: function (p) {
          if (!onProgress || !p) return;
          if (p.status === "progress" && p.total) {
            onProgress("Downloading model file " + (p.file || "") + " — " +
              Math.round(100 * (p.loaded || 0) / p.total) + "%");
          } else if (p.status === "ready") onProgress("Model ready.");
          else if (p.status === "initiate") onProgress("Starting download of " + (p.file || "model") + "…");
        }
      });
    }).catch(function (e) { delete pipes[dir]; throw e; });
    return pipes[dir];
  }

  function speak(text, lang, h) {
    if (!("speechSynthesis" in window)) throw new Error("Speech is not available in this browser.");
    if (!text.trim()) throw new Error("Nothing to speak yet.");
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text.slice(0, 600));
    u.lang = lang; u.rate = 0.92;
    var voices = window.speechSynthesis.getVoices() || [];
    var v = voices.filter(function (x) { return x.lang && x.lang.toLowerCase().indexOf(lang.slice(0, 2)) === 0; })[0];
    if (v) u.voice = v;
    else if (lang === "hi-IN") h.toast("No Hindi voice found on this device — using the default voice.");
    window.speechSynthesis.speak(u);
  }

  R("offline-translator-en-hi", function (root, h) {
    var dir = "en-hi", mode = "dictionary", lastOut = "";
    var dirLabel = h.el("div", null, "");
    dirLabel.style.cssText = "font-weight:800;font-size:18px;text-align:center;margin:6px 0";
    var input = h.textarea("Type or paste text…  e.g. Good morning, how are you? Thank you very much.", 6);
    input.value = "Good morning, how are you? Thank you very much.";
    var output = h.textarea("Translation appears here…", 6);
    output.readOnly = true;
    var status = h.el("p", "note", "");
    var outBox = h.resultBox();

    function langs() {
      return dir === "en-hi"
        ? { from: "English", to: "Hindi (हिंदी)", fromLang: "en-IN", toLang: "hi-IN" }
        : { from: "Hindi (हिंदी)", to: "English", fromLang: "hi-IN", toLang: "en-IN" };
    }
    function paintDir() {
      var l = langs();
      dirLabel.textContent = l.from + "  →  " + l.to;
      input.placeholder = dir === "en-hi"
        ? "Type English… e.g. Where is the station? Please help me."
        : "हिंदी में लिखिए… जैसे: सुप्रभात, आप कैसे हैं? धन्यवाद।";
    }
    function runDictionary() {
      mode = "dictionary";
      var r = dictionaryTranslate(input.value, dir);
      lastOut = r.text; output.value = r.text;
      if (!input.value.trim()) { outBox.hidden = true; status.textContent = ""; return; }
      status.textContent = "Mode: 📖 Instant dictionary (built-in, works offline, no download). " +
        "It knows " + PAIRS.length + " common phrases/words and matched " + r.known + " of " + r.total +
        " word(s) (" + r.coverage + "%). Unknown words are left as-is" +
        (r.unknown.length ? ": " + r.unknown.join(", ") : "") +
        ". Word order can sound rough — use the AI model below for full sentences.";
      h.show(outBox, h.statsRow([["Mode", "Dictionary (offline)"], ["Matched", r.coverage + "%"],
        ["Words", r.known + " / " + r.total]]));
    }
    async function runModel() {
      if (!input.value.trim()) throw new Error("Type some text first.");
      if (input.value.length > 3000) throw new Error("Please keep AI translation under 3,000 characters at a time.");
      status.textContent = "Mode: 🤖 AI model (" + MODELS[dir] + "). First use downloads the model " +
        "(roughly 110 MB, give or take) from the internet into your browser cache — this can take a " +
        "while on slow connections. After that it can work offline while the cache lasts. Your text " +
        "is translated on this device and is never uploaded.";
      var pipe = await loadPipeline(dir, function (msg) { status.textContent = "🤖 " + msg; });
      status.textContent = "🤖 Translating on your device…";
      /* Chunk on sentence boundaries; OPUS-MT handles short sentences best. */
      var chunks = input.value.match(/[^.!?।\n]+[.!?।]?|\n+/g) || [input.value];
      var results = [];
      for (var i = 0; i < chunks.length; i++) {
        var c = chunks[i];
        if (!c.trim()) { results.push(c); continue; }
        var res = await pipe(c.trim(), { max_new_tokens: 256 });
        var t = Array.isArray(res) ? (res[0] && res[0].translation_text) : res && res.translation_text;
        if (!t) throw new Error("The model returned no translation. Try shorter sentences.");
        results.push(t);
      }
      mode = "model";
      lastOut = results.join(" ").replace(/\s+([.!?।])/g, "$1").trim();
      output.value = lastOut;
      status.textContent = "Mode: 🤖 AI model (" + MODELS[dir] + ", running in your browser). " +
        "Quality is decent for everyday sentences but it can make mistakes with names, idioms and " +
        "formal/legal/medical text — please double-check anything important.";
      h.show(outBox, h.statsRow([["Mode", "AI model (on-device)"], ["Model", MODELS[dir]],
        ["Characters", input.value.length]]));
    }

    var timer;
    input.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(runDictionary, 200);
    });
    root.append(
      h.note("English ⇄ Hindi translation that runs in your browser. The instant dictionary works " +
        "immediately and offline for common phrases and words. For full sentences, the optional AI " +
        "model (OPUS-MT via Transformers.js) downloads once — roughly 110 MB per direction — then " +
        "translates on your device. Nothing you type is uploaded."),
      dirLabel,
      h.actions(
        h.btn("⇄ Swap direction", function () {
          dir = dir === "en-hi" ? "hi-en" : "en-hi";
          var t = input.value; input.value = output.value || t; output.value = "";
          paintDir(); runDictionary();
        }, "ghost"),
        h.btn("📖 Instant dictionary", runDictionary, "ghost"),
        h.btn("🤖 Translate with AI model (downloads ~110 MB first time)", function () { return runModel(); })
      ),
      h.field("Your text", input),
      h.actions(
        h.btn("🔊 Speak input", function () { speak(input.value, langs().fromLang, h); }, "ghost"),
        h.btn("🔊 Speak translation", function () { speak(output.value, langs().toLang, h); }, "ghost"),
        h.copyBtn(function () {
          if (!output.value.trim()) throw new Error("Translate something first.");
          return output.value;
        }, "Copy translation"),
        h.btn("Clear", function () {
          input.value = ""; output.value = ""; lastOut = "";
          outBox.hidden = true; status.textContent = "";
          if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        }, "ghost")
      ),
      h.field("Translation", output),
      status, outBox,
      h.note("Try: “Where is the hospital? I need help.” · “एक कप चाय, कृपया बिल दीजिए।” " +
        "Dictionary mode is honest about what it does not know; the AI model is better at grammar " +
        "but is a small open model, not a human translator.")
    );
    paintDir();
    runDictionary();
  });

  window.TFABatch8Text = {
    dictionaryTranslate: dictionaryTranslate,
    pairs: PAIRS,
    models: MODELS,
    transformersCdn: TRANSFORMERS_CDN
  };
})();
