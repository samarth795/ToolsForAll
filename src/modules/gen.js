(function () {
  "use strict";
  var R = window.TFA.register;
  function randInt(max) { // crypto, unbiased-ish
    var a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % max;
  }
  function pick(arr) { return arr[randInt(arr.length)]; }

  /* ---------- QR shared ---------- */
  function qrTool(root, h, buildPayload, fieldsHtml, noteText) {
    var out = h.resultBox(); var svg = "", payload = "";
    function render() {
      payload = buildPayload();
      if (!payload) { out.hidden = true; svg = ""; return Promise.resolve(); }
      return h.loadScript(h.CDN.qrcode).then(function () {
        var q = qrcode(0, "M"); q.addData(payload); q.make();
        svg = q.createSvgTag({ cellSize: 8, margin: 16, scalable: true });
        h.show(out, "<div style='max-width:320px;margin:0 auto;background:#fff;padding:8px'>" + svg + "</div>" +
          "<p class='note' style='word-break:break-all'>" + h.esc(payload) + "</p>");
      }).catch(function (e) {
        h.show(out, "<p class='note'>⚠️ " + h.esc(e.message || "Could not generate QR — the text may be too long.") + "</p>");
      });
    }
    root.appendChild(fieldsHtml);
    root.appendChild(h.actions(
      h.btn("Download PNG", function () {
        if (!svg) throw new Error("Enter details first so a QR code is generated.");
        var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        var img = new Image();
        return new Promise(function (resolve, reject) {
          img.onload = function () {
            var c = h.canvas(1024, 1024), x = c.getContext("2d");
            x.fillStyle = "#fff"; x.fillRect(0, 0, 1024, 1024); x.drawImage(img, 0, 0, 1024, 1024);
            URL.revokeObjectURL(url);
            h.canvasBlob(c).then(function (b) { h.download(b, "qr-code.png"); resolve(); }, reject);
          };
          img.onerror = function () { reject(new Error("PNG export failed — try the SVG download.")); };
          img.src = url;
        });
      }),
      h.btn("Download SVG", function () {
        if (!svg) throw new Error("Enter details first so a QR code is generated.");
        h.downloadText(svg, "qr-code.svg", "image/svg+xml");
      }, "ghost"),
      h.copyBtn(function () { if (!payload) throw new Error("Nothing to copy yet."); return payload; }, "Copy payload")
    ));
    root.appendChild(out);
    if (noteText) root.appendChild(h.note(noteText));
    return render;
  }
  function watch(inputs, fn) { inputs.forEach(function (i) { i.addEventListener("input", fn); i.addEventListener("change", fn); }); }

  R("qr-generator", function (root, h) {
    var text = h.textarea("Type text or paste a URL…", 4);
    var wrap = h.el("div"); wrap.appendChild(h.field("Text or URL", text));
    var render = qrTool(root, h, function () { return text.value.trim(); }, wrap,
      "Generated entirely in your browser. Works for URLs, text, phone numbers (tel:+91…) and email (mailto:…).");
    watch([text], render);
  });

  R("wifi-qr", function (root, h) {
    var ssid = h.input("text", "", "e.g. HomeWiFi"), pass = h.input("text", "", "Wi-Fi password");
    var sec = h.select([["WPA", "WPA / WPA2 / WPA3"], ["WEP", "WEP (old)"], ["nopass", "No password (open)"]], "WPA");
    var hidden = h.checkbox("Hidden network (SSID not broadcast)", false);
    var wrap = h.el("div");
    wrap.append(h.row(h.field("Network name (SSID)", ssid), h.field("Security", sec)), h.field("Password", pass), hidden.wrap);
    function escWifi(s) { return String(s).replace(/([\\;,":])/g, "\\$1"); }
    var render = qrTool(root, h, function () {
      if (!ssid.value.trim()) return "";
      if (sec.value === "nopass") return "WIFI:T:nopass;S:" + escWifi(ssid.value.trim()) + (hidden.input.checked ? ";H:true" : "") + ";;";
      if (!pass.value) return "";
      return "WIFI:T:" + sec.value + ";S:" + escWifi(ssid.value.trim()) + ";P:" + escWifi(pass.value) + (hidden.input.checked ? ";H:true" : "") + ";;";
    }, wrap, "Guests scan this with their phone camera to join your Wi-Fi — no typing the password. Print it for your home, café or office. The password never leaves your browser.");
    watch([ssid, pass, sec, hidden.input], render);
  });

  R("upi-qr", function (root, h) {
    var upi = h.input("text", "", "yourname@okbank"), name = h.input("text", "", "Name shown in payment apps");
    var amount = h.input("number", "", "Leave blank for any amount"); amount.min = 0; amount.step = "any";
    var noteIn = h.input("text", "", "e.g. Payment for order #12");
    var wrap = h.el("div");
    wrap.append(h.row(h.field("Your UPI ID", upi), h.field("Payee name", name)),
      h.row(h.field("Amount (₹, optional)", amount), h.field("Note (optional)", noteIn)));
    var render = qrTool(root, h, function () {
      var id = upi.value.trim();
      if (!id) return "";
      if (!/^[\w.\-]{2,}@[a-zA-Z]{2,}/.test(id)) return "";
      var p = "upi://pay?pa=" + encodeURIComponent(id) + "&pn=" + encodeURIComponent(name.value.trim() || id.split("@")[0]) + "&cu=INR";
      if (parseFloat(amount.value) > 0) p += "&am=" + parseFloat(amount.value).toFixed(2);
      if (noteIn.value.trim()) p += "&tn=" + encodeURIComponent(noteIn.value.trim());
      return p;
    }, wrap, "Enter your own UPI ID — it is only encoded into the QR in your browser, never sent anywhere. Always test-scan with your own app before printing for customers.");
    watch([upi, name, amount, noteIn], render);
  });

  /* ---------- Barcode ---------- */
  R("barcode-generator", function (root, h) {
    var text = h.input("text", "123456789012", "Barcode value");
    var fmt = h.select([["CODE128", "CODE128 (any text)"], ["EAN13", "EAN-13 (12–13 digits)"], ["CODE39", "CODE39 (A–Z, 0–9, - . $ / + % space)"], ["UPC", "UPC-A (11–12 digits)"]], "CODE128");
    var out = h.resultBox(); var svgEl = null;
    function render() {
      var v = text.value.trim();
      if (!v) { out.hidden = true; return; }
      h.loadScript(h.CDN.jsbarcode).then(function () {
        svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        try {
          JsBarcode(svgEl, v, { format: fmt.value, width: 2.4, height: 110, displayValue: true, margin: 16, background: "#ffffff" });
        } catch (e) {
          h.show(out, "<p class='note'>⚠️ Invalid value for " + h.esc(fmt.value) + ": " + h.esc(e.message || "check the format requirements.") + "</p>");
          svgEl = null; return;
        }
        out.innerHTML = "<div style='background:#fff;padding:8px;text-align:center'></div>";
        out.firstChild.appendChild(svgEl); out.hidden = false;
      }).catch(function (e) { h.show(out, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>"); });
    }
    root.append(h.row(h.field("Value", text), h.field("Format", fmt)),
      h.actions(
        h.btn("Download PNG", function () {
          if (!svgEl) throw new Error("Generate a valid barcode first.");
          var str = new XMLSerializer().serializeToString(svgEl);
          var url = URL.createObjectURL(new Blob([str], { type: "image/svg+xml" }));
          var img = new Image();
          return new Promise(function (resolve, reject) {
            img.onload = function () {
              var c = h.canvas(img.naturalWidth * 3 || 1200, img.naturalHeight * 3 || 450), x = c.getContext("2d");
              x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
              URL.revokeObjectURL(url);
              h.canvasBlob(c).then(function (b) { h.download(b, "barcode.png"); resolve(); }, reject);
            };
            img.onerror = function () { reject(new Error("PNG export failed — try SVG.")); };
            img.src = url;
          });
        }),
        h.btn("Download SVG", function () {
          if (!svgEl) throw new Error("Generate a valid barcode first.");
          h.downloadText(new XMLSerializer().serializeToString(svgEl), "barcode.svg", "image/svg+xml");
        }, "ghost")
      ), out, h.note("EAN-13/UPC check digits are calculated automatically if you enter one digit fewer."));
    watch([text, fmt], render); render();
  });

  /* ---------- Password generator ---------- */
  R("password-generator", function (root, h) {
    var len = h.range(6, 64, 16); var lenLabel = h.el("span", null, "16");
    var upper = h.checkbox("Uppercase A–Z", true), lower = h.checkbox("Lowercase a–z", true);
    var digits = h.checkbox("Numbers 0–9", true), symbols = h.checkbox("Symbols !@#$…", true);
    var amb = h.checkbox("Exclude ambiguous (0 O 1 l I)", false);
    var out = h.resultBox(); var current = "";
    function gen() {
      var sets = [];
      if (upper.input.checked) sets.push("ABCDEFGHJKLMNPQRSTUVWXYZ" + (amb.input.checked ? "" : "IO"));
      if (lower.input.checked) sets.push("abcdefghijkmnopqrstuvwxyz" + (amb.input.checked ? "" : "l"));
      if (digits.input.checked) sets.push("23456789" + (amb.input.checked ? "" : "01"));
      if (symbols.input.checked) sets.push("!@#$%^&*()-_=+[]{};:,.<>?");
      if (!sets.length) throw new Error("Tick at least one character type.");
      var n = parseInt(len.value, 10), all = sets.join(""), chars = [];
      sets.forEach(function (s) { chars.push(s[randInt(s.length)]); }); // guarantee each class
      while (chars.length < n) chars.push(all[randInt(all.length)]);
      for (var i = chars.length - 1; i > 0; i--) { var j = randInt(i + 1), t = chars[i]; chars[i] = chars[j]; chars[j] = t; }
      current = chars.slice(0, n).join("");
      var entropy = Math.round(n * Math.log2(all.length));
      h.show(out, "<p style='font-size:20px;word-break:break-all'><code>" + h.esc(current) + "</code></p>" +
        "<p class='note'>≈ " + entropy + " bits of entropy · generated with crypto.getRandomValues, never leaves your browser.</p>");
    }
    len.addEventListener("input", function () { lenLabel.textContent = len.value; });
    root.append(h.field("Length", h.row(len, lenLabel)), upper.wrap, lower.wrap, digits.wrap, symbols.wrap, amb.wrap,
      h.actions(h.btn("Generate password", gen), h.copyBtn(function () { if (!current) throw new Error("Generate a password first."); return current; }, "Copy")),
      out);
    gen();
  });

  /* ---------- Password strength ---------- */
  R("password-strength", function (root, h) {
    var inp = h.input("password", "", "Type a password to test (stays in your browser)");
    var showCb = h.checkbox("Show password", false);
    var out = h.resultBox();
    showCb.input.addEventListener("change", function () { inp.type = showCb.input.checked ? "text" : "password"; });
    function update() {
      var p = inp.value;
      if (!p) { out.hidden = true; return; }
      var pool = 0;
      var has = { lower: /[a-z]/.test(p), upper: /[A-Z]/.test(p), digit: /[0-9]/.test(p), symbol: /[^A-Za-z0-9]/.test(p) };
      if (has.lower) pool += 26; if (has.upper) pool += 26; if (has.digit) pool += 10; if (has.symbol) pool += 33;
      var entropy = pool ? p.length * Math.log2(pool) : 0;
      var common = ["password", "123456", "qwerty", "india", "admin", "letmein", "welcome", "iloveyou", "abc123", "12345678"];
      var isCommon = common.some(function (c) { return p.toLowerCase().indexOf(c) >= 0; });
      if (isCommon) entropy = Math.min(entropy, 18);
      if (/(.)\1{2,}/.test(p)) entropy -= 8;
      if (/(012|123|234|345|456|567|678|789|abc|qwe)/i.test(p)) entropy -= 8;
      entropy = Math.max(0, Math.round(entropy));
      var label = entropy < 28 ? "Very weak 🔴" : entropy < 45 ? "Weak 🟠" : entropy < 65 ? "Fair 🟡" : entropy < 90 ? "Strong 🟢" : "Excellent 💪";
      var checks = [
        ["At least 12 characters", p.length >= 12], ["Uppercase letter", has.upper], ["Lowercase letter", has.lower],
        ["Number", has.digit], ["Symbol", has.symbol], ["No common word/pattern", !isCommon],
        ["No repeated/sequential runs", !/(.)\1{2,}/.test(p) && !/(012|123|234|345|456|567|678|789|abc|qwe)/i.test(p)]
      ];
      h.show(out, h.statsRow([["Strength", label], ["Entropy ≈", entropy + " bits"], ["Length", p.length]]) +
        h.table(["Check", "Result"], checks.map(function (c) { return [c[0], c[1] ? "✓" : "✗"]; })) +
        "<p class='note'>Estimate only, computed locally — your password is never sent anywhere. Length beats complexity: a 4-word passphrase is both strong and memorable.</p>");
    }
    root.append(h.field("Password", inp), showCb.wrap, out);
    watch([inp], update);
  });

  /* ---------- Username generator ---------- */
  R("username-generator", function (root, h) {
    var base = h.input("text", "", "Your name or keyword (optional)");
    var style = h.select([["cool", "Cool / gamer"], ["pro", "Professional"], ["cute", "Cute / friendly"]], "cool");
    var out = h.resultBox(); var list = [];
    var ADJ = { cool: ["Shadow", "Turbo", "Pixel", "Neon", "Blaze", "Storm", "Iron", "Cyber", "Rogue", "Hyper", "Quantum", "Velocity"],
      pro: ["The", "Real", "Official", "Pro", "Expert", "Consult", "Studio", "Works"],
      cute: ["Sunny", "Panda", "Mango", "Bubbles", "Peachy", "Mochi", "Cocoa", "Waffle", "Pudding", "Kitty"] };
    var NOUN = { cool: ["Falcon", "Wolf", "Ninja", "Rider", "Hunter", "Viper", "Phoenix", "Ghost", "Titan", "Cobra"],
      pro: ["Solutions", "Digital", "Labs", "Group", "Partners", "Advisory", "Media", "Tech"],
      cute: ["Bear", "Bunny", "Cupcake", "Star", "Moon", "Cloud", "Berry", "Puff"] };
    function gen() {
      var b = base.value.trim().replace(/[^a-zA-Z0-9]/g, "");
      list = [];
      for (var i = 0; i < 12; i++) {
        var core = b ? (randInt(2) ? pick(ADJ[style.value]) + capitalize(b) : capitalize(b) + pick(NOUN[style.value]))
                     : pick(ADJ[style.value]) + pick(NOUN[style.value]);
        var sep = pick(["", "", "_", "."]);
        var name = sep ? core.replace(/([a-z])([A-Z])/, "$1" + sep + "$2") : core;
        if (randInt(3) === 0) name += randInt(900) + 10;
        list.push(style.value === "pro" ? name.toLowerCase() : name);
      }
      list = list.filter(function (v, i) { return list.indexOf(v) === i; });
      h.show(out, h.table(["Username ideas (tap Copy all, or copy one below)"], list.map(function (n) { return [n]; })));
    }
    function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
    root.append(h.row(h.field("Base name / keyword", base), h.field("Style", style)),
      h.actions(h.btn("Generate usernames", gen), h.copyBtn(function () { return list.join("\n"); }, "Copy all")), out,
      h.note("Availability isn't checked — try your favourites on the platform you want."));
    gen();
  });

  /* ---------- Fake data ---------- */
  R("fake-data", function (root, h) {
    var count = h.input("number", "10"); count.min = 1; count.max = 500;
    var out = h.resultBox(); var rows = [];
    var FIRST = ["Aarav", "Priya", "Rahul", "Sneha", "Vikram", "Ananya", "Arjun", "Kavita", "Rohan", "Meera", "Karan", "Divya", "Aditya", "Pooja", "Nikhil", "Shruti", "Manish", "Ritu", "Sanjay", "Neha", "Varun", "Ishita", "Akash", "Tanvi", "Rajesh", "Simran", "Deepak", "Aishwarya", "Harsh", "Naina"];
    var LAST = ["Sharma", "Patel", "Kapadia", "Iyer", "Reddy", "Khan", "Gupta", "Mehta", "Nair", "Singh", "Joshi", "Rao", "Verma", "Desai", "Pillai", "Chopra", "Malhotra", "Kulkarni", "Agarwal", "Bose"];
    var CITY = [["Mumbai", "Maharashtra", "400001"], ["Delhi", "Delhi", "110001"], ["Bengaluru", "Karnataka", "560001"], ["Pune", "Maharashtra", "411001"], ["Hyderabad", "Telangana", "500001"], ["Chennai", "Tamil Nadu", "600001"], ["Ahmedabad", "Gujarat", "380001"], ["Kolkata", "West Bengal", "700001"], ["Jaipur", "Rajasthan", "302001"], ["Lucknow", "Uttar Pradesh", "226001"], ["Kochi", "Kerala", "682001"], ["Indore", "Madhya Pradesh", "452001"], ["Surat", "Gujarat", "395001"], ["Chandigarh", "Chandigarh", "160001"], ["Coimbatore", "Tamil Nadu", "641001"]];
    var COMPANY = ["TechNova", "CloudKraft", "FinEdge", "DataWiz", "AppSprint", "WebNest", "InfoBridge", "SoftPeak", "DigitalKart", "CodeMantra"];
    function gen() {
      var n = Math.min(500, Math.max(1, parseInt(count.value, 10) || 10));
      rows = [["Name", "Email", "Phone", "City", "State", "PIN", "Company"]];
      for (var i = 0; i < n; i++) {
        var f = pick(FIRST), l = pick(LAST), c = pick(CITY);
        var phone = "+91 " + (6 + randInt(4)) + String(100000000 + randInt(900000000)).slice(0, 9);
        rows.push([f + " " + l, (f + "." + l + randInt(99)).toLowerCase() + "@example.com", phone, c[0], c[1], c[2], pick(COMPANY) + " " + pick(["Pvt Ltd", "LLP", "Technologies", "Solutions"])]);
      }
      h.show(out, h.table(rows[0], rows.slice(1, 26)) + (n > 25 ? "<p class='note'>Showing first 25 of " + n + " rows — download the CSV for all.</p>" : ""));
    }
    root.append(h.field("How many people? (max 500)", count),
      h.actions(h.btn("Generate fake data", gen),
        h.btn("Download CSV", function () { if (rows.length < 2) throw new Error("Generate data first."); h.downloadText(h.toCsv(rows), "fake-data.csv", "text/csv;charset=utf-8"); }, "ghost")),
      out, h.note("Completely fictional test data with example.com emails — safe for demos, testing and spreadsheets."));
    gen();
  });

  /* ---------- Hashtag generator ---------- */
  R("hashtag-generator", function (root, h) {
    var topic = h.input("text", "", "e.g. street food mumbai");
    var platform = h.select([["instagram", "Instagram (up to 30)"], ["linkedin", "LinkedIn (3–5 focused)"], ["twitter", "X / Twitter (2–3)"]], "instagram");
    var out = h.resultBox(); var tags = [];
    var BANK = {
      food: ["foodie", "foodporn", "instafood", "foodphotography", "yummy", "delicious", "foodlover", "streetfood", "foodblogger", "tasty"],
      travel: ["travel", "wanderlust", "travelgram", "instatravel", "explore", "travelphotography", "vacation", "adventure", "travelindia", "holiday"],
      fitness: ["fitness", "gym", "workout", "fitfam", "health", "training", "fitnessmotivation", "gymlife", "strong", "yoga"],
      business: ["business", "entrepreneur", "startup", "marketing", "smallbusiness", "success", "growth", "leadership", "innovation", "sales"],
      tech: ["tech", "technology", "coding", "developer", "programming", "software", "ai", "innovation", "webdev", "saas"],
      fashion: ["fashion", "style", "ootd", "fashionblogger", "instafashion", "trendy", "outfit", "beauty", "shopping"],
      photography: ["photography", "photooftheday", "photographer", "picoftheday", "nature", "portrait", "canon", "nikon", "instagood"],
      india: ["india", "indian", "desi", "mumbai", "delhi", "bangalore", "incredibleindia", "indianblogger"]
    };
    var GENERIC = ["instagood", "love", "viral", "trending", "explorepage", "follow", "like4like", "picoftheday", "instadaily", "happy"];
    function gen() {
      var words = topic.value.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(Boolean);
      if (!words.length) throw new Error("Enter a topic or a few keywords first.");
      var set = {};
      set[words.join("")] = 1;
      words.forEach(function (w) { if (w.length > 2) set[w] = 1; });
      Object.keys(BANK).forEach(function (key) {
        if (words.join(" ").indexOf(key) >= 0 || words.some(function (w) { return BANK[key].indexOf(w) >= 0; })) {
          BANK[key].forEach(function (t) { set[t] = 1; });
        }
      });
      words.forEach(function (w) { ["love", "life", "daily", "gram", "lovers"].forEach(function (s) { if (w.length > 3) set[w + s] = 1; }); });
      GENERIC.forEach(function (t) { set[t] = 1; });
      var limit = platform.value === "instagram" ? 30 : platform.value === "linkedin" ? 5 : 3;
      tags = Object.keys(set).slice(0, limit).map(function (t) { return "#" + t; });
      h.show(out, "<p style='font-size:16px;line-height:1.9'>" + tags.map(function (t) { return h.esc(t); }).join(" ") + "</p>" +
        "<p class='note'>" + tags.length + " hashtags. Mix big + niche tags, and rotate them between posts instead of pasting the same block every time.</p>");
    }
    root.append(h.row(h.field("Topic / keywords", topic), h.field("Platform", platform)),
      h.actions(h.btn("Generate hashtags", gen), h.copyBtn(function () { if (!tags.length) throw new Error("Generate hashtags first."); return tags.join(" "); }, "Copy hashtags")), out);
  });

  /* ---------- Colour palette ---------- */
  R("color-palette", function (root, h) {
    var base = h.input("color", "#4f46e5");
    var scheme = h.select([["analogous", "Analogous"], ["complementary", "Complementary"], ["triadic", "Triadic"], ["monochrome", "Monochrome"], ["pastel", "Pastel"]], "analogous");
    var out = h.resultBox(); var palette = [];
    function hexToHsl(hex) {
      var r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
      var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, hue = 0, s = 0;
      if (max !== min) {
        var d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)); else if (max === g) hue = (b - r) / d + 2; else hue = (r - g) / d + 4;
        hue *= 60;
      }
      return [hue, s * 100, l * 100];
    }
    function hslToHex(hue, s, l) {
      hue = ((hue % 360) + 360) % 360; s /= 100; l /= 100;
      var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((hue / 60) % 2 - 1)), m = l - c / 2, rgb;
      if (hue < 60) rgb = [c, x, 0]; else if (hue < 120) rgb = [x, c, 0]; else if (hue < 180) rgb = [0, c, x];
      else if (hue < 240) rgb = [0, x, c]; else if (hue < 300) rgb = [x, 0, c]; else rgb = [c, 0, x];
      return "#" + rgb.map(function (v) { return Math.round((v + m) * 255).toString(16).padStart(2, "0"); }).join("").toUpperCase();
    }
    function gen() {
      var hsl = hexToHsl(base.value), hue = hsl[0], s = Math.max(35, hsl[1]), l = hsl[2];
      var defs;
      if (scheme.value === "analogous") defs = [[-40, s, l], [-20, s, l], [0, s, l], [20, s, l], [40, s, l]];
      else if (scheme.value === "complementary") defs = [[0, s, Math.max(25, l - 15)], [0, s, l], [0, s, Math.min(80, l + 20)], [180, s, l], [180, s, Math.min(80, l + 20)]];
      else if (scheme.value === "triadic") defs = [[0, s, l], [120, s, l], [240, s, l], [0, s, Math.min(82, l + 25)], [120, s, Math.max(22, l - 18)]];
      else if (scheme.value === "monochrome") defs = [[0, s, 18], [0, s, 35], [0, s, 52], [0, s, 70], [0, s, 88]];
      else defs = [[-30, 65, 82], [0, 70, 80], [40, 65, 84], [120, 55, 82], [200, 60, 83]];
      palette = defs.map(function (d) { return hslToHex(hue + d[0], d[1], d[2]); });
      h.show(out, "<div class='swatch-grid'>" + palette.map(function (hex) {
        return "<div class='swatch' style='background:" + hex + "'><span>" + hex + "</span></div>";
      }).join("") + "</div><p class='note'>Click “Copy palette” for CSS variables. Tap a swatch colour code to copy it individually below.</p>" +
        h.table(["HEX", "RGB"], palette.map(function (hex) {
          return [hex, [1, 3, 5].map(function (i) { return parseInt(hex.slice(i, i + 2), 16); }).join(", ")];
        })));
    }
    root.append(h.row(h.field("Base colour", base), h.field("Scheme", scheme)),
      h.actions(h.btn("Generate palette", gen),
        h.btn("🎲 Random base", function () { base.value = hslToHex(randInt(360), 65, 55); gen(); }, "ghost"),
        h.copyBtn(function () { return palette.map(function (hex, i) { return "--color-" + (i + 1) + ": " + hex + ";"; }).join("\n"); }, "Copy as CSS")),
      out);
    watch([base, scheme], gen); gen();
  });
})();
