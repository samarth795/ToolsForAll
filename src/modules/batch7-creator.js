/* ToolsForAll — Batch 7 creator tools.
   Festival posters, marriage biodata, WhatsApp stickers, LinkedIn carousels,
   YouTube thumbnails and a photo-to-cartoon canvas filter.
   Everything is drawn on canvas in the browser; photos are never uploaded.
   The only network call is the pinned JSZip CDN (carousel ZIP export),
   loaded on demand via h.loadScript(h.CDN.jszip). */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ================= shared helpers ================= */
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function isImage(f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name); }
  function slugName(s, fallback) {
    var out = String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return out || fallback;
  }
  function previewCanvas(h, w, hh, maxW) {
    var c = h.canvas(w, hh);
    c.className = "preview-img";
    c.style.width = "100%"; c.style.height = "auto"; c.style.display = "block";
    if (maxW) { c.style.maxWidth = maxW + "px"; c.style.margin = "0 auto"; }
    return c;
  }
  function slider(h, label, min, max, value, unit, onInput, step) {
    var r = h.range(min, max, value, step || 1);
    var lab = h.el("span", "hint", r.value + (unit || ""));
    r.addEventListener("input", function () {
      lab.textContent = r.value + (unit || "");
      if (onInput) onInput(+r.value);
    });
    return { input: r, wrap: h.field(label, h.row(r, lab)) };
  }
  function onAny(els, fn) {
    els.forEach(function (e) {
      if (!e) return;
      e.addEventListener("input", fn);
      e.addEventListener("change", fn);
    });
  }
  function debounce(fn, ms) {
    var t = null;
    return function () { clearTimeout(t); t = setTimeout(fn, ms || 150); };
  }
  /* Image picker: returns {state, drop, info}; caller appends drop + info. */
  function imagePicker(h, label, onLoad) {
    var state = { loaded: null };
    var info = h.resultBox();
    var drop = h.fileDrop({
      label: label || "Drop a photo here or click to choose",
      accept: "image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif",
      onFiles: async function (files) {
        var f = files[0];
        if (!isImage(f)) throw new Error("Please choose an image file (JPG, PNG, WebP…).");
        var loaded = await h.loadImage(f);
        state.loaded = loaded;
        h.show(info, h.statsRow([
          ["File", f.name], ["Dimensions", loaded.w + " × " + loaded.h + " px"],
          ["Size", h.fmtBytes(f.size)]
        ]));
        if (onLoad) onLoad(loaded);
      }
    });
    return { state: state, drop: drop, info: info };
  }
  async function downloadCanvas(h, canvas, name, type, quality) {
    var blob = await h.canvasBlob(canvas, type || "image/png", quality);
    /* Some browsers silently fall back to PNG for WebP — name the file honestly. */
    if (blob.type && name.indexOf(".") > -1) {
      var ext = blob.type === "image/webp" ? ".webp" : blob.type === "image/jpeg" ? ".jpg" : ".png";
      name = name.replace(/\.[^.]+$/, ext);
    }
    h.download(blob, name);
    return blob;
  }
  function rr(ctx, x, y, w, hh, r) {
    r = Math.min(r, w / 2, hh / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + hh, r);
    ctx.arcTo(x + w, y + hh, x, y + hh, r);
    ctx.arcTo(x, y + hh, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  /* Draw img covering the box; zoom >= 1, offX/offY in -50..50 shift the crop. */
  function drawCover(ctx, img, x, y, w, hh, zoom, offX, offY) {
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var scale = Math.max(w / iw, hh / ih) * (zoom || 1);
    var dw = iw * scale, dh = ih * scale;
    var dx = x + (w - dw) / 2 + ((offX || 0) / 100) * Math.max(0, dw - w);
    var dy = y + (hh - dh) / 2 + ((offY || 0) / 100) * Math.max(0, dh - hh);
    dx = clamp(dx, x + w - dw, x);
    dy = clamp(dy, y + hh - dh, y);
    ctx.drawImage(img, dx, dy, dw, dh);
  }
  function wrapLines(ctx, text, maxW) {
    var out = [];
    String(text || "").split("\n").forEach(function (para) {
      var words = para.trim().split(/\s+/).filter(Boolean);
      if (!words.length) return;
      var line = "";
      words.forEach(function (word) {
        var test = line ? line + " " + word : word;
        if (ctx.measureText(test).width <= maxW || !line) {
          /* Break a single over-long word by characters. */
          while (ctx.measureText(test).width > maxW && test.length > 1) {
            var cut = test.length - 1;
            while (cut > 1 && ctx.measureText(test.slice(0, cut)).width > maxW) cut--;
            out.push(test.slice(0, cut));
            test = test.slice(cut);
          }
          line = test;
        } else { out.push(line); line = word; }
      });
      if (line) out.push(line);
    });
    return out;
  }
  /* Largest font (start..min) whose wrapped text fits maxW and maxLines. */
  function fitText(ctx, text, maxW, start, min, weight, family, maxLines) {
    var size = start, lines = [];
    while (size >= min) {
      ctx.font = weight + " " + size + "px " + family;
      lines = wrapLines(ctx, text, maxW);
      if (lines.length <= (maxLines || 99)) break;
      size -= Math.max(2, Math.round(start * 0.06));
    }
    ctx.font = weight + " " + size + "px " + family;
    return { size: size, lines: wrapLines(ctx, text, maxW) };
  }
  function drawLines(ctx, lines, x, y, lineH, align) {
    ctx.textAlign = align || "center";
    ctx.textBaseline = "top";
    lines.forEach(function (line, i) { ctx.fillText(line, x, y + i * lineH); });
    return y + lines.length * lineH;
  }
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var SANS = "Arial, Helvetica, sans-serif";
  var SERIF = "Georgia, 'Times New Roman', serif";
  var ROUND = "'Trebuchet MS', Verdana, sans-serif";

  /* ================= 1. festival-poster-maker ================= */
  var FESTIVALS = {
    sankranti: { label: "Makar Sankranti", emoji: "🪁", deco: "🪁☀️🌾", head: "Happy Makar Sankranti",
      greet: "May your life soar as high as the kites in the sky. Til-gul ghya, god god bola!",
      c1: "#f59e0b", c2: "#dc2626", accent: "#fff7ed", ink: "#ffffff", sub: "#ffedd5" },
    republic: { label: "Republic Day", emoji: "🇮🇳", deco: "🇮🇳🧡🤍💚", head: "Happy Republic Day",
      greet: "Proud to be Indian. Jai Hind! Wishing you a day filled with pride and patriotism.",
      c1: "#f97316", c2: "#15803d", accent: "#ffffff", ink: "#ffffff", sub: "#fef9c3" },
    holi: { label: "Holi", emoji: "🎨", deco: "🎨💜💛💙", head: "Happy Holi",
      greet: "May your life be filled with colours of joy, love and laughter. Bura na mano, Holi hai!",
      c1: "#db2777", c2: "#7c3aed", accent: "#fde68a", ink: "#ffffff", sub: "#fce7f3" },
    diwali: { label: "Diwali", emoji: "🪔", deco: "🪔✨🎆", head: "Happy Diwali",
      greet: "May the festival of lights fill your home with happiness, prosperity and good health.",
      c1: "#7c2d12", c2: "#b45309", accent: "#fbbf24", ink: "#fffbeb", sub: "#fde68a" },
    eid: { label: "Eid", emoji: "🌙", deco: "🌙⭐🕌", head: "Eid Mubarak",
      greet: "May Allah bless you and your family with peace, happiness and prosperity. Eid Mubarak!",
      c1: "#064e3b", c2: "#0f766e", accent: "#fbbf24", ink: "#ffffff", sub: "#ccfbf1" },
    christmas: { label: "Christmas", emoji: "🎄", deco: "🎄🎅❄️", head: "Merry Christmas",
      greet: "Wishing you a season of joy, warmth and togetherness. Merry Christmas to you and your family!",
      c1: "#7f1d1d", c2: "#166534", accent: "#fbbf24", ink: "#ffffff", sub: "#fee2e2" },
    newyear: { label: "New Year", emoji: "🎆", deco: "🎆🥂✨", head: "Happy New Year",
      greet: "Cheers to new beginnings, bigger dreams and a wonderful year ahead!",
      c1: "#1e3a8a", c2: "#6d28d9", accent: "#fbbf24", ink: "#ffffff", sub: "#dbeafe" },
    rakhi: { label: "Raksha Bandhan", emoji: "🎀", deco: "🎀💝🌸", head: "Happy Raksha Bandhan",
      greet: "To the bond that protects, teases and loves the most — Happy Raksha Bandhan!",
      c1: "#be185d", c2: "#9d174d", accent: "#fde68a", ink: "#ffffff", sub: "#fce7f3" }
  };

  R("festival-poster-maker", function (root, h) {
    var presetSel = h.select(Object.keys(FESTIVALS).map(function (k) { return [k, FESTIVALS[k].label]; }), "diwali");
    var sizeSel = h.select([["poster", "Poster — 1080 × 1350 (WhatsApp / Instagram post)"],
      ["dp", "Square DP — 1080 × 1080 (profile picture)"],
      ["story", "Story / Status — 1080 × 1920"]], "poster");
    var headIn = h.input("text", FESTIVALS.diwali.head);
    var greetIn = h.textarea("Your greeting message…", 3); greetIn.value = FESTIVALS.diwali.greet;
    var nameIn = h.input("text", "", "e.g. Sharma Family / Riya Sharma");
    var tagIn = h.input("text", "", "e.g. Sharma Electronics, Pune (optional)");
    var fontSel = h.select([["sans", "Bold Sans"], ["serif", "Elegant Serif"], ["round", "Friendly Rounded"]], "sans");
    var dirty = { head: false, greet: false };
    headIn.addEventListener("input", function () { dirty.head = true; });
    greetIn.addEventListener("input", function () { dirty.greet = true; });

    var canvas = previewCanvas(h, 1080, 1350, 460);
    var picker = imagePicker(h, "Add your photo (optional) — drop or click", function () { draw(); });
    var removePhoto = h.btn("Remove photo", function () {
      picker.state.loaded = null; picker.info.hidden = true; draw();
    }, "ghost");

    function draw() {
      var p = FESTIVALS[presetSel.value];
      var dims = sizeSel.value === "dp" ? [1080, 1080] : sizeSel.value === "story" ? [1080, 1920] : [1080, 1350];
      var W = dims[0], H = dims[1], u = W / 1080;
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
      var ctx = canvas.getContext("2d");
      var family = fontSel.value === "serif" ? SERIF : fontSel.value === "round" ? ROUND : SANS;

      var g = ctx.createLinearGradient(0, 0, W * 0.3, H);
      g.addColorStop(0, p.c1); g.addColorStop(1, p.c2);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

      /* Confetti dots + soft glow circles (seeded, stable between redraws). */
      var rnd = mulberry(presetSel.value.length * 977 + W);
      for (var i = 0; i < 90; i++) {
        ctx.globalAlpha = 0.10 + rnd() * 0.25;
        ctx.fillStyle = rnd() > 0.5 ? "#ffffff" : p.accent;
        ctx.beginPath();
        ctx.arc(rnd() * W, rnd() * H, (2 + rnd() * 7) * u, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.12; ctx.fillStyle = "#ffffff";
      [[0.08, 0.10, 0.20], [0.95, 0.22, 0.15], [0.88, 0.92, 0.22], [0.05, 0.85, 0.13]].forEach(function (c) {
        ctx.beginPath(); ctx.arc(W * c[0], H * c[1], W * c[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;

      /* Double frame. */
      ctx.strokeStyle = p.accent; ctx.lineWidth = 5 * u;
      rr(ctx, 34 * u, 34 * u, W - 68 * u, H - 68 * u, 36 * u); ctx.stroke();
      ctx.globalAlpha = 0.55; ctx.lineWidth = 2 * u;
      rr(ctx, 52 * u, 52 * u, W - 104 * u, H - 104 * u, 28 * u); ctx.stroke();
      ctx.globalAlpha = 1;

      /* Decoration strip. */
      ctx.font = Math.round(44 * u) + "px " + SANS;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(p.deco, W / 2, H * 0.075);

      /* Photo medallion or big emoji. */
      var cy = H * 0.27, rad = Math.min(W * 0.185, H * 0.155);
      ctx.beginPath(); ctx.arc(W / 2, cy, rad + 12 * u, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.22)"; ctx.fill();
      ctx.lineWidth = 6 * u; ctx.strokeStyle = p.accent; ctx.stroke();
      if (picker.state.loaded) {
        ctx.save();
        ctx.beginPath(); ctx.arc(W / 2, cy, rad, 0, Math.PI * 2); ctx.clip();
        drawCover(ctx, picker.state.loaded.img, W / 2 - rad, cy - rad, rad * 2, rad * 2, 1, 0, -10);
        ctx.restore();
        ctx.font = Math.round(rad * 0.52) + "px " + SANS;
        ctx.fillText(p.emoji, W / 2 + rad * 0.82, cy + rad * 0.82);
      } else {
        ctx.font = Math.round(rad * 1.25) + "px " + SANS;
        ctx.fillText(p.emoji, W / 2, cy + rad * 0.06);
      }

      /* Headline + greeting. */
      var y = cy + rad + H * 0.045;
      var head = fitText(ctx, headIn.value.trim() || p.head, W - 170 * u, 96 * u, 44 * u, "800", family, 3);
      ctx.fillStyle = p.ink;
      ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 10 * u; ctx.shadowOffsetY = 4 * u;
      y = drawLines(ctx, head.lines, W / 2, y, head.size * 1.12, "center");
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

      ctx.fillStyle = p.accent;
      rr(ctx, W / 2 - 90 * u, y + 14 * u, 180 * u, 7 * u, 4 * u); ctx.fill();
      y += 46 * u;

      var greet = fitText(ctx, greetIn.value.trim(), W - 230 * u, 42 * u, 28 * u, "500", family, 5);
      ctx.fillStyle = p.sub;
      if (greetIn.value.trim()) y = drawLines(ctx, greet.lines, W / 2, y, greet.size * 1.35, "center");

      /* Name pill at the bottom. */
      var name = nameIn.value.trim(), tag = tagIn.value.trim();
      if (name || tag) {
        var pillH = (tag && name ? 132 : 92) * u;
        var pillW = Math.min(W - 200 * u, Math.max(430 * u,
          Math.max(name.length, tag.length) * 27 * u + 110 * u));
        var py = H - pillH - 78 * u;
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        rr(ctx, (W - pillW) / 2, py, pillW, pillH, pillH / 2); ctx.fill();
        ctx.strokeStyle = p.accent; ctx.lineWidth = 3 * u; ctx.stroke();
        ctx.textBaseline = "middle";
        if (name) {
          var nf = fitText(ctx, name, pillW - 90 * u, 46 * u, 28 * u, "700", family, 1);
          ctx.fillStyle = "#ffffff";
          ctx.fillText(nf.lines[0] || name, W / 2, py + (tag ? pillH * 0.34 : pillH / 2));
        }
        if (tag) {
          var tf = fitText(ctx, tag, pillW - 90 * u, 32 * u, 22 * u, "500", family, 1);
          ctx.fillStyle = p.sub;
          ctx.fillText(tf.lines[0] || tag, W / 2, py + (name ? pillH * 0.72 : pillH / 2));
        }
      }
    }

    presetSel.addEventListener("change", function () {
      var p = FESTIVALS[presetSel.value];
      if (!dirty.head) headIn.value = p.head;
      if (!dirty.greet) greetIn.value = p.greet;
      draw();
    });
    onAny([sizeSel, headIn, greetIn, nameIn, tagIn, fontSel], draw);

    root.append(
      h.row(h.field("Festival", presetSel), h.field("Size", sizeSel)),
      h.field("Headline", headIn),
      h.field("Greeting message", greetIn),
      h.row(h.field("Your name / family name", nameIn), h.field("Business / tagline (optional)", tagIn)),
      h.field("Font style", fontSel),
      picker.drop, picker.info,
      canvas,
      h.actions(
        h.btn("Download PNG", function () {
          draw();
          return downloadCanvas(h, canvas,
            slugName(FESTIVALS[presetSel.value].label, "festival") + "-" + sizeSel.value + ".png");
        }),
        removePhoto
      ),
      h.note("Tip: the square DP size works as a WhatsApp/Instagram profile picture; Story size fits WhatsApp Status. Your photo stays on this device — nothing is uploaded.")
    );
    draw();
  });

  /* ================= 2. marriage-biodata-maker ================= */
  var BIODATA_TEMPLATES = {
    royal: { label: "Royal Maroon & Gold", bg: "#fffaf2", panel: "#fdf3e3", accent: "#7f1d2d", gold: "#b8860b", ink: "#3f2a1d", muted: "#8a6d4f" },
    teal: { label: "Elegant Teal", bg: "#f4fbf9", panel: "#e6f4f0", accent: "#0f766e", gold: "#c19a3d", ink: "#1f3330", muted: "#5f7a74" },
    cream: { label: "Classic Cream", bg: "#fffdf5", panel: "#faf3dd", accent: "#8a5a13", gold: "#b8860b", ink: "#3d2f16", muted: "#8a7a55" },
    navy: { label: "Modern Navy", bg: "#f7f9ff", panel: "#e8eeff", accent: "#1e3a8a", gold: "#b8860b", ink: "#1e293b", muted: "#64748b" }
  };

  R("marriage-biodata-maker", function (root, h) {
    function F(label, ph, type) {
      var i = h.input(type || "text", "", ph || "");
      return { label: label, input: i, wrap: h.field(label, i) };
    }
    var tplSel = h.select(Object.keys(BIODATA_TEMPLATES).map(function (k) {
      return [k, BIODATA_TEMPLATES[k].label];
    }), "royal");
    var headerIn = h.input("text", "|| Shree Ganeshaya Namah ||");
    var name = F("Full name *", "e.g. Aarav Sharma");
    var dob = F("Date of birth", "", "date");
    var birthTime = F("Time of birth", "e.g. 10:30 AM");
    var birthPlace = F("Place of birth", "e.g. Pune, Maharashtra");
    var height = F("Height", "e.g. 5 ft 9 in (175 cm)");
    var weight = F("Weight", "e.g. 68 kg");
    var blood = F("Blood group", "e.g. B+");
    var religion = F("Religion", "e.g. Hindu");
    var caste = F("Caste / community (optional)", "");
    var motherTongue = F("Mother tongue", "e.g. Marathi");
    var marital = F("Marital status", "e.g. Never married");
    var gotra = F("Gotra (optional)", "");
    var education = F("Education", "e.g. B.E. Computer Engineering, Pune University");
    var occupation = F("Occupation", "e.g. Software Engineer at TCS");
    var income = F("Annual income", "e.g. ₹12–15 lakh");
    var father = F("Father's name & occupation", "e.g. Rajesh Sharma — Bank Manager");
    var mother = F("Mother's name & occupation", "e.g. Sunita Sharma — Teacher");
    var siblings = F("Siblings", "e.g. 1 younger sister (married)");
    var nativePlace = F("Native place", "e.g. Nashik");
    var city = F("Current city", "e.g. Pune");
    var address = F("Address (optional)", "Area, city, PIN");
    var phone = F("Phone / WhatsApp", "e.g. +91 98XXX XXXXX");
    var email = F("Email", "you@example.com", "email");
    var about = h.textarea("A few lines about yourself — hobbies, interests, lifestyle…", 3);
    var expectation = h.textarea("What you are looking for in a partner (optional)…", 2);
    var allFields = [name, dob, birthTime, birthPlace, height, weight, blood, religion, caste,
      motherTongue, marital, gotra, education, occupation, income, father, mother, siblings,
      nativePlace, city, address, phone, email];

    var canvas = previewCanvas(h, 1240, 1754, 520);
    var picker = imagePicker(h, "Add your photo — drop or click", function () { draw(); });
    var status = h.resultBox();

    function val(f) { return f.input.value.trim(); }
    function prettyDob(v) {
      if (!v) return "";
      var d = new Date(v + "T00:00:00");
      if (isNaN(d)) return v;
      return d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    }
    function sections() {
      function rows(pairs) {
        return pairs.filter(function (p) { return p[1]; });
      }
      return [
        ["Personal Details", rows([
          ["Date of Birth", prettyDob(val(dob))], ["Time of Birth", val(birthTime)],
          ["Place of Birth", val(birthPlace)], ["Height", val(height)], ["Weight", val(weight)],
          ["Blood Group", val(blood)], ["Religion", val(religion)],
          ["Caste / Community", val(caste)], ["Gotra", val(gotra)],
          ["Mother Tongue", val(motherTongue)], ["Marital Status", val(marital)]
        ])],
        ["Education & Career", rows([
          ["Education", val(education)], ["Occupation", val(occupation)],
          ["Annual Income", val(income)]
        ])],
        ["Family Details", rows([
          ["Father", val(father)], ["Mother", val(mother)], ["Siblings", val(siblings)],
          ["Native Place", val(nativePlace)]
        ])],
        ["Contact Details", rows([
          ["Current City", val(city)], ["Address", val(address)],
          ["Phone / WhatsApp", val(phone)], ["Email", val(email)]
        ])]
      ].filter(function (s) { return s[1].length; });
    }

    function draw() {
      var t = BIODATA_TEMPLATES[tplSel.value];
      var W = 1240, H = 1754;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = t.bg; ctx.fillRect(0, 0, W, H);
      /* Ornate double border with corner dots. */
      ctx.strokeStyle = t.accent; ctx.lineWidth = 6;
      rr(ctx, 36, 36, W - 72, H - 72, 26); ctx.stroke();
      ctx.strokeStyle = t.gold; ctx.lineWidth = 2.5;
      rr(ctx, 56, 56, W - 112, H - 112, 20); ctx.stroke();
      ctx.fillStyle = t.gold;
      [[56, 56], [W - 56, 56], [56, H - 56], [W - 56, H - 56]].forEach(function (c) {
        ctx.beginPath(); ctx.arc(c[0], c[1], 13, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(c[0], c[1], 5, 0, Math.PI * 2);
        ctx.fillStyle = t.bg; ctx.fill(); ctx.fillStyle = t.gold;
      });

      ctx.textAlign = "center"; ctx.textBaseline = "top";
      var y = 92;
      if (headerIn.value.trim()) {
        ctx.fillStyle = t.muted;
        ctx.font = "italic 500 34px " + SERIF;
        ctx.fillText(headerIn.value.trim(), W / 2, y, W - 240);
        y += 58;
      }
      ctx.fillStyle = t.accent;
      ctx.font = "800 84px " + SERIF;
      ctx.fillText("B I O D A T A", W / 2, y);
      y += 108;
      /* Divider flourish. */
      ctx.strokeStyle = t.gold; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(W / 2 - 260, y); ctx.lineTo(W / 2 - 34, y);
      ctx.moveTo(W / 2 + 34, y); ctx.lineTo(W / 2 + 260, y); ctx.stroke();
      ctx.save(); ctx.translate(W / 2, y); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = t.gold; ctx.fillRect(-11, -11, 22, 22); ctx.restore();
      y += 34;

      /* Photo + name block. */
      var hasPhoto = !!picker.state.loaded;
      if (hasPhoto) {
        var pw = 300, ph = 360, px = (W - pw) / 2;
        ctx.save();
        rr(ctx, px, y, pw, ph, 22); ctx.clip();
        drawCover(ctx, picker.state.loaded.img, px, y, pw, ph, 1, 0, -12);
        ctx.restore();
        ctx.strokeStyle = t.gold; ctx.lineWidth = 5;
        rr(ctx, px, y, pw, ph, 22); ctx.stroke();
        y += ph + 30;
      }
      var displayName = val(name) || "Your Name";
      var nf = fitText(ctx, displayName, W - 260, 66, 38, "800", SERIF, 2);
      ctx.fillStyle = t.accent;
      y = drawLines(ctx, nf.lines, W / 2, y, nf.size * 1.15, "center") + 8;
      var sub = [val(occupation), val(city)].filter(Boolean).join("  •  ");
      if (sub) {
        var sf = fitText(ctx, sub, W - 300, 34, 24, "500", SANS, 2);
        ctx.fillStyle = t.muted;
        y = drawLines(ctx, sf.lines, W / 2, y, sf.size * 1.3, "center") + 6;
      }
      y += 22;

      /* Measure sections, then scale to fit the page. */
      var secs = sections();
      var aboutText = about.value.trim(), expectText = expectation.value.trim();
      var labelW = 360, valueX = 120 + labelW + 30, valueW = W - valueX - 120;
      function measure(scale) {
        var total = 0;
        ctx.font = "500 " + Math.round(31 * scale) + "px " + SANS;
        secs.forEach(function (s) {
          total += 66 * scale;
          s[1].forEach(function (r) {
            total += Math.max(1, wrapLines(ctx, r[1], valueW).length) * 42 * scale + 8 * scale;
          });
          total += 18 * scale;
        });
        if (aboutText) {
          ctx.font = "400 " + Math.round(31 * scale) + "px " + SANS;
          total += 66 * scale + wrapLines(ctx, aboutText, W - 240).length * 44 * scale + 18 * scale;
        }
        if (expectText) {
          ctx.font = "400 " + Math.round(31 * scale) + "px " + SANS;
          total += 66 * scale + wrapLines(ctx, expectText, W - 240).length * 44 * scale + 18 * scale;
        }
        return total;
      }
      var available = H - 120 - y;
      var scale = 1;
      while (scale > 0.55 && measure(scale) > available) scale -= 0.05;

      function sectionHead(title, yy) {
        ctx.fillStyle = t.panel;
        rr(ctx, 110, yy, W - 220, 56 * scale, 12); ctx.fill();
        ctx.fillStyle = t.accent;
        ctx.font = "700 " + Math.round(33 * scale) + "px " + SERIF;
        ctx.textAlign = "left"; ctx.textBaseline = "middle";
        ctx.fillText(title.toUpperCase(), 140, yy + 29 * scale);
        ctx.textBaseline = "top";
        return yy + 66 * scale;
      }
      secs.forEach(function (s) {
        y = sectionHead(s[0], y);
        s[1].forEach(function (r) {
          ctx.font = "700 " + Math.round(30 * scale) + "px " + SANS;
          ctx.fillStyle = t.accent; ctx.textAlign = "left";
          ctx.fillText(r[0], 140, y + 4 * scale, labelW - 10);
          ctx.font = "500 " + Math.round(31 * scale) + "px " + SANS;
          ctx.fillStyle = t.ink;
          var lines = wrapLines(ctx, r[1], valueW);
          drawLines(ctx, lines, valueX, y + 4 * scale, 42 * scale, "left");
          y += Math.max(1, lines.length) * 42 * scale + 8 * scale;
          ctx.strokeStyle = t.panel; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(140, y - 4 * scale); ctx.lineTo(W - 140, y - 4 * scale); ctx.stroke();
        });
        y += 18 * scale;
      });
      [["About Me", aboutText], ["Partner Preference", expectText]].forEach(function (pair) {
        if (!pair[1]) return;
        y = sectionHead(pair[0], y);
        ctx.font = "400 " + Math.round(31 * scale) + "px " + SANS;
        ctx.fillStyle = t.ink;
        var lines = wrapLines(ctx, pair[1], W - 280);
        y = drawLines(ctx, lines, 140, y + 4 * scale, 44 * scale, "left") + 18 * scale;
      });

      if (!secs.length && !aboutText) {
        ctx.fillStyle = t.muted; ctx.textAlign = "center";
        ctx.font = "500 34px " + SANS;
        ctx.fillText("Fill the form below — your biodata appears here live.", W / 2, y + 30, W - 280);
      }
      ctx.fillStyle = t.muted; ctx.textAlign = "center";
      ctx.font = "400 24px " + SANS;
      ctx.fillText("Made free with ToolsForAll", W / 2, H - 104);
    }

    var drawSoon = debounce(draw, 120);
    onAny(allFields.map(function (f) { return f.input; }).concat([tplSel, headerIn, about, expectation]), drawSoon);

    var sampleBtn = h.btn("Fill sample data", function () {
      var sample = {
        name: "Aarav Sharma", birthTime: "10:30 AM", birthPlace: "Pune, Maharashtra",
        height: "5 ft 9 in (175 cm)", weight: "68 kg", blood: "B+", religion: "Hindu",
        motherTongue: "Marathi", marital: "Never married",
        education: "B.E. Computer Engineering, Savitribai Phule Pune University",
        occupation: "Software Engineer, Pune", income: "₹14 lakh per annum",
        father: "Rajesh Sharma — Retired Bank Manager", mother: "Sunita Sharma — School Teacher",
        siblings: "1 younger sister (working, unmarried)", nativePlace: "Nashik",
        city: "Pune", phone: "+91 98XXX XXXXX", email: "aarav@example.com"
      };
      var byKey = { name: name, birthTime: birthTime, birthPlace: birthPlace, height: height,
        weight: weight, blood: blood, religion: religion, motherTongue: motherTongue,
        marital: marital, education: education, occupation: occupation, income: income,
        father: father, mother: mother, siblings: siblings, nativePlace: nativePlace,
        city: city, phone: phone, email: email };
      Object.keys(sample).forEach(function (k) { byKey[k].input.value = sample[k]; });
      dob.input.value = "1998-05-14";
      about.value = "I enjoy trekking in the Sahyadris, old Hindi songs and cooking on Sundays. Family comes first, and I am looking to settle in Pune.";
      expectation.value = "A caring, educated partner who values family and is open to building a life together in Pune.";
      draw();
      h.toast("Sample filled — replace it with your own details");
    }, "ghost");

    function requireName() {
      if (!val(name)) throw new Error("Please enter the full name first.");
    }
    var pngBtn = h.btn("Download PNG", function () {
      requireName(); draw();
      return downloadCanvas(h, canvas, slugName(val(name), "biodata") + "-biodata.png");
    });
    var printBtn = h.btn("Print / Save as PDF", async function () {
      requireName(); draw();
      var blob = await h.canvasBlob(canvas, "image/png");
      var url = URL.createObjectURL(blob);
      var frame = document.createElement("iframe");
      frame.style.position = "fixed"; frame.style.right = "0"; frame.style.bottom = "0";
      frame.style.width = "0"; frame.style.height = "0"; frame.style.border = "0";
      document.body.appendChild(frame);
      var doc = frame.contentWindow.document;
      doc.open();
      doc.write("<html><head><title>Biodata</title><style>@page{size:A4;margin:0}" +
        "html,body{margin:0;padding:0}img{width:100vw;height:100vh;object-fit:contain}</style></head>" +
        "<body><img src='" + url + "'></body></html>");
      doc.close();
      var img = doc.querySelector("img");
      function go() {
        try { frame.contentWindow.focus(); frame.contentWindow.print(); }
        catch (e) { h.toast("Print was blocked — download the PNG and print that instead.", true); }
        setTimeout(function () { frame.remove(); URL.revokeObjectURL(url); }, 60000);
      }
      if (img.complete) go(); else img.onload = go;
      h.show(status, "<p class='note'>In the print dialog, choose “Save as PDF” to get a PDF file, or pick your printer. The page is A4-sized.</p>");
    }, "ghost");
    var removePhoto = h.btn("Remove photo", function () {
      picker.state.loaded = null; picker.info.hidden = true; draw();
    }, "ghost");

    root.append(
      h.note("🔒 Private by design: everything you type and your photo stay in this browser only — nothing is uploaded or saved anywhere. Still, double-check phone/email before sharing the file."),
      h.row(h.field("Template", tplSel), h.field("Header line (optional)", headerIn)),
      picker.drop, picker.info,
      h.el("h3", null, "Personal details"),
      name.wrap,
      h.row(dob.wrap, birthTime.wrap), birthPlace.wrap,
      h.row(height.wrap, weight.wrap), h.row(blood.wrap, marital.wrap),
      h.row(religion.wrap, caste.wrap), h.row(gotra.wrap, motherTongue.wrap),
      h.el("h3", null, "Education & career"),
      education.wrap, h.row(occupation.wrap, income.wrap),
      h.el("h3", null, "Family details"),
      father.wrap, mother.wrap, h.row(siblings.wrap, nativePlace.wrap),
      h.el("h3", null, "Contact details"),
      h.row(city.wrap, phone.wrap), h.row(email.wrap, address.wrap),
      h.field("About me", about),
      h.field("Partner preference (optional)", expectation),
      canvas, status,
      h.actions(pngBtn, printBtn, sampleBtn, removePhoto),
      h.note("Empty fields are left out automatically. Long details shrink the text slightly so everything fits one A4 page.")
    );
    draw();
  });

  /* ================= 3. whatsapp-sticker-maker ================= */
  R("whatsapp-sticker-maker", function (root, h) {
    var zoom = slider(h, "Zoom", 100, 300, 100, "%", function () { draw(); });
    var panX = slider(h, "Move left / right", -50, 50, 0, "", function () { draw(); });
    var panY = slider(h, "Move up / down", -50, 50, 0, "", function () { draw(); });
    var removeBg = h.checkbox("Remove plain background (best on a solid colour wall/background)", false);
    var tolerance = slider(h, "Background tolerance", 5, 140, 45, "", function () { drawSoon(); });
    var border = h.checkbox("White sticker border around the cut-out", true);
    var borderW = slider(h, "Border thickness", 0, 20, 9, " px", function () { draw(); });
    var textIn = h.input("text", "", "e.g. Good Morning! / LOL / Thank you");
    var textPos = h.select([["bottom", "Bottom"], ["top", "Top"]], "bottom");
    var textColor = h.input("color", "#ffffff");
    var outlineColor = h.input("color", "#111827");

    var canvas = previewCanvas(h, 512, 512, 380);
    canvas.style.background = "repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 0 0/24px 24px";
    var picker = imagePicker(h, "Drop a photo for your sticker or click to choose", function () { draw(); });
    var status = h.resultBox();

    function cutOut(src) {
      /* Sample the four corners; pixels close to that colour become transparent. */
      var ctx = src.getContext("2d");
      var data = ctx.getImageData(0, 0, 512, 512);
      var px = data.data;
      function corner(cx, cy) {
        var r = 0, g = 0, b = 0, n = 0;
        for (var yy = cy; yy < cy + 10; yy++) for (var xx = cx; xx < cx + 10; xx++) {
          var i = (yy * 512 + xx) * 4;
          r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
        }
        return [r / n, g / n, b / n];
      }
      var corners = [corner(0, 0), corner(502, 0), corner(0, 502), corner(502, 502)];
      var bg = [0, 1, 2].map(function (k) {
        return (corners[0][k] + corners[1][k] + corners[2][k] + corners[3][k]) / 4;
      });
      var tol = +tolerance.input.value, feather = 22;
      for (var i = 0; i < px.length; i += 4) {
        var dr = px[i] - bg[0], dg = px[i + 1] - bg[1], db = px[i + 2] - bg[2];
        var dist = Math.sqrt(dr * dr + dg * dg + db * db);
        if (dist < tol - feather) px[i + 3] = 0;
        else if (dist < tol + feather) {
          px[i + 3] = Math.round(px[i + 3] * ((dist - (tol - feather)) / (2 * feather)));
        }
      }
      ctx.putImageData(data, 0, 0);
      return src;
    }

    function draw() {
      var ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, 512, 512);
      var work = h.canvas(512, 512);
      var wctx = work.getContext("2d");
      if (picker.state.loaded) {
        var pad = removeBg.input.checked && border.input.checked ? +borderW.input.value + 6 : 0;
        wctx.save();
        wctx.beginPath(); wctx.rect(pad, pad, 512 - pad * 2, 512 - pad * 2); wctx.clip();
        drawCover(wctx, picker.state.loaded.img, pad, pad, 512 - pad * 2, 512 - pad * 2,
          +zoom.input.value / 100, +panX.input.value, +panY.input.value);
        wctx.restore();
        if (removeBg.input.checked) cutOut(work);
      } else {
        var g = wctx.createLinearGradient(0, 0, 512, 512);
        g.addColorStop(0, "#25d366"); g.addColorStop(1, "#128c7e");
        wctx.fillStyle = g;
        rr(wctx, 26, 26, 460, 460, 90); wctx.fill();
        wctx.font = "170px " + SANS; wctx.textAlign = "center"; wctx.textBaseline = "middle";
        wctx.fillText("😄", 256, 215);
        wctx.fillStyle = "#ffffff"; wctx.font = "700 40px " + SANS;
        wctx.fillText("Upload a photo", 256, 370);
        wctx.font = "500 30px " + SANS;
        wctx.fillText("to make your sticker", 256, 415);
      }

      /* White silhouette border behind a cut-out. */
      if (picker.state.loaded && removeBg.input.checked && border.input.checked && +borderW.input.value > 0) {
        var sil = h.canvas(512, 512);
        var sctx = sil.getContext("2d");
        sctx.drawImage(work, 0, 0);
        sctx.globalCompositeOperation = "source-in";
        sctx.fillStyle = "#ffffff"; sctx.fillRect(0, 0, 512, 512);
        var bw = +borderW.input.value;
        for (var a = 0; a < 16; a++) {
          var ang = (a / 16) * Math.PI * 2;
          ctx.drawImage(sil, Math.cos(ang) * bw, Math.sin(ang) * bw);
        }
      }
      ctx.drawImage(work, 0, 0);

      var text = textIn.value.trim();
      if (text) {
        var fit = fitText(ctx, text, 452, 64, 30, "800", SANS, 2);
        var lineH = fit.size * 1.12;
        var y = textPos.value === "top" ? 26 : 512 - 26 - fit.lines.length * lineH;
        ctx.textAlign = "center"; ctx.textBaseline = "top";
        ctx.lineJoin = "round";
        fit.lines.forEach(function (line, i) {
          ctx.font = "800 " + fit.size + "px " + SANS;
          ctx.strokeStyle = outlineColor.value;
          ctx.lineWidth = Math.max(6, fit.size / 5);
          ctx.strokeText(line, 256, y + i * lineH);
          ctx.fillStyle = textColor.value;
          ctx.fillText(line, 256, y + i * lineH);
        });
      }
    }
    var drawSoon = debounce(draw, 140);
    onAny([textIn, textPos, textColor, outlineColor], draw);
    removeBg.input.addEventListener("change", draw);
    border.input.addEventListener("change", draw);

    function exportSticker(type) {
      if (!picker.state.loaded) throw new Error("Upload a photo first, then export your sticker.");
      draw();
      return downloadCanvas(h, canvas,
        "whatsapp-sticker-512." + (type === "image/webp" ? "webp" : "png"), type, 0.92)
        .then(function (blob) {
          h.show(status, "<p class='note'>Downloaded a 512 × 512 " +
            h.esc(blob.type === "image/webp" ? "WebP" : "PNG") + " sticker (" + h.fmtBytes(blob.size) +
            "). WhatsApp stickers must be under 100 KB — if yours is bigger, export again after removing the background, or use the PNG in a sticker-maker app that compresses it.</p>");
        });
    }

    root.append(
      picker.drop, picker.info,
      zoom.wrap, h.row(panX.wrap, panY.wrap),
      removeBg.wrap, tolerance.wrap,
      h.note("Background removal works by colour: it erases pixels similar to the corners. It works best when the subject is in front of a plain, single-colour background and does not touch the edges. Raise tolerance if bits of background remain; lower it if parts of the subject disappear."),
      border.wrap, borderW.wrap,
      h.field("Sticker text (optional)", textIn),
      h.row(h.field("Text position", textPos),
        h.field("Text colour", textColor), h.field("Outline colour", outlineColor)),
      canvas, status,
      h.actions(
        h.btn("Download WebP sticker (512 × 512)", function () { return exportSticker("image/webp"); }),
        h.btn("Download PNG", function () { return exportSticker("image/png"); }, "ghost")
      ),
      h.el("h3", null, "How to add it in WhatsApp"),
      h.note("1) Download the WebP above.  2) In WhatsApp, open any chat and tap the emoji icon, then the sticker icon.  3) On recent WhatsApp versions tap “Create” / the + and pick your downloaded image — it is added to your stickers.  4) If your WhatsApp has no Create option, use a free “sticker maker” app from your app store: import the downloaded file, add it to a pack, then tap “Add to WhatsApp”. Sending the file as a normal photo will not turn it into a sticker.")
    );
    draw();
  });

  /* ================= 4. linkedin-carousel-maker ================= */
  var CAROUSEL_THEMES = {
    navy: { label: "Navy & Gold", bg: "#0b1f4b", bg2: "#123a8a", fg: "#ffffff", muted: "#bfdbfe", accent: "#fbbf24" },
    light: { label: "Clean Light", bg: "#ffffff", bg2: "#eef2ff", fg: "#111827", muted: "#475569", accent: "#2563eb" },
    teal: { label: "Teal Fresh", bg: "#042f2e", bg2: "#0f766e", fg: "#ffffff", muted: "#99f6e4", accent: "#fde68a" },
    plum: { label: "Plum Bold", bg: "#3b0764", bg2: "#7e22ce", fg: "#ffffff", muted: "#e9d5ff", accent: "#f472b6" },
    sunset: { label: "Sunset", bg: "#7c2d12", bg2: "#ea580c", fg: "#ffffff", muted: "#ffedd5", accent: "#fde68a" }
  };
  var CAROUSEL_SAMPLE = [
    "5 lessons from my first year in tech",
    "Swipe to read them all →",
    "---",
    "1. Done beats perfect",
    "Shipping something real teaches you more than polishing in private. Launch, learn, improve.",
    "---",
    "2. Ask questions early",
    "Nobody expects you to know everything. A 5-minute question can save a 5-day detour.",
    "---",
    "3. Write things down",
    "Your future self is your most important teammate. Document decisions, not just code.",
    "---",
    "What would you add?",
    "Share your biggest lesson in the comments — and follow for more posts like this."
  ].join("\n");

  R("linkedin-carousel-maker", function (root, h) {
    var slidesIn = h.textarea("Write your slides…", 16);
    slidesIn.value = CAROUSEL_SAMPLE;
    var themeSel = h.select(Object.keys(CAROUSEL_THEMES).map(function (k) {
      return [k, CAROUSEL_THEMES[k].label];
    }), "navy");
    var authorIn = h.input("text", "", "e.g. Riya Sharma");
    var handleIn = h.input("text", "", "e.g. @riya-sharma • Software Engineer");
    var fontScale = slider(h, "Text size", 80, 125, 100, "%", function () { refresh(); });
    var showNums = h.checkbox("Show slide numbers", true);
    var showSwipe = h.checkbox("Show “Swipe →” hint (except last slide)", true);

    var canvas = previewCanvas(h, 1080, 1350, 440);
    var thumbs = h.el("div");
    thumbs.style.display = "flex"; thumbs.style.flexWrap = "wrap";
    thumbs.style.gap = "8px"; thumbs.style.margin = "10px 0";
    var status = h.el("p", "note", "");
    var current = 0;

    function parseSlides() {
      var chunks = slidesIn.value.split(/\n[ \t]*---[ \t]*\n/);
      var slides = chunks.map(function (chunk) {
        var lines = chunk.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
        return { head: lines[0] || "", body: lines.slice(1).join("\n") };
      }).filter(function (s) { return s.head || s.body; });
      return slides.slice(0, 20);
    }

    function renderSlide(ctx, slide, idx, total) {
      var t = CAROUSEL_THEMES[themeSel.value];
      var W = 1080, H = 1350, fs = +fontScale.input.value / 100;
      var g = ctx.createLinearGradient(0, 0, W * 0.4, H);
      g.addColorStop(0, t.bg); g.addColorStop(1, t.bg2);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 0.10; ctx.fillStyle = "#ffffff";
      [[0.92, 0.06, 0.24], [0.04, 0.94, 0.20], [0.95, 0.82, 0.10]].forEach(function (c) {
        ctx.beginPath(); ctx.arc(W * c[0], H * c[1], W * c[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.fillStyle = t.accent; ctx.fillRect(0, 0, W, 16);

      /* Author header. */
      var author = authorIn.value.trim(), handle = handleIn.value.trim();
      var y = 84;
      if (author || handle) {
        ctx.beginPath(); ctx.arc(118, y + 34, 38, 0, Math.PI * 2);
        ctx.fillStyle = t.accent; ctx.fill();
        ctx.fillStyle = t.bg; ctx.font = "800 38px " + SANS;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText((author || "Y").charAt(0).toUpperCase(), 118, y + 37);
        ctx.textAlign = "left"; ctx.textBaseline = "top";
        if (author) {
          ctx.fillStyle = t.fg; ctx.font = "700 38px " + SANS;
          ctx.fillText(author, 178, y, W - 300);
        }
        if (handle) {
          ctx.fillStyle = t.muted; ctx.font = "500 30px " + SANS;
          ctx.fillText(handle, 178, y + 48, W - 300);
        }
        y += 128;
      } else y += 40;

      /* Heading + body, auto-shrunk to fit above the footer. */
      var maxW = W - 176, footerY = H - 190;
      var head = fitText(ctx, slide.head, maxW, Math.round(88 * fs), 40, "800", SANS, 5);
      var body = slide.body
        ? fitText(ctx, slide.body, maxW, Math.round(44 * fs), 28, "500", SANS, 10)
        : { size: 0, lines: [] };
      var guard = 0;
      while (y + head.lines.length * head.size * 1.14 + 44 +
             body.lines.length * body.size * 1.42 > footerY && guard++ < 14) {
        if (body.size > 28) body = fitText(ctx, slide.body, maxW, body.size - 3, 26, "500", SANS, 12);
        else if (head.size > 38) head = fitText(ctx, slide.head, maxW, head.size - 5, 36, "800", SANS, 6);
        else break;
      }
      /* Vertically centre the text block between header and footer. */
      var contentH = 42 + head.lines.length * head.size * 1.14 +
        (body.lines.length ? 40 + body.lines.length * body.size * 1.42 : 0);
      y = Math.max(y, y + ((footerY - y) - contentH) / 2);
      ctx.fillStyle = t.accent;
      rr(ctx, 88, y, 96, 10, 5); ctx.fill();
      y += 42;
      ctx.fillStyle = t.fg;
      ctx.font = "800 " + head.size + "px " + SANS;
      y = drawLines(ctx, head.lines, 88, y, head.size * 1.14, "left");
      if (body.lines.length) {
        y += 40;
        ctx.fillStyle = t.muted;
        ctx.font = "500 " + body.size + "px " + SANS;
        drawLines(ctx, body.lines, 88, y, body.size * 1.42, "left");
      }

      /* Footer: progress bar, number pill, swipe hint. */
      ctx.fillStyle = "rgba(127,140,170,0.35)";
      rr(ctx, 88, H - 118, W - 176, 10, 5); ctx.fill();
      ctx.fillStyle = t.accent;
      rr(ctx, 88, H - 118, (W - 176) * ((idx + 1) / Math.max(1, total)), 10, 5); ctx.fill();
      ctx.textBaseline = "middle";
      if (showNums.input.checked) {
        ctx.font = "700 32px " + SANS;
        var label = (idx + 1) + " / " + total;
        var pw = ctx.measureText(label).width + 52;
        ctx.fillStyle = t.accent;
        rr(ctx, 88, H - 92, pw, 56, 28); ctx.fill();
        ctx.fillStyle = t.bg; ctx.textAlign = "center";
        ctx.fillText(label, 88 + pw / 2, H - 62);
      }
      if (showSwipe.input.checked && idx < total - 1) {
        ctx.fillStyle = t.fg; ctx.font = "700 34px " + SANS; ctx.textAlign = "right";
        ctx.fillText("Swipe →", W - 88, H - 62);
      } else if (idx === total - 1 && total > 1) {
        ctx.fillStyle = t.muted; ctx.font = "600 30px " + SANS; ctx.textAlign = "right";
        ctx.fillText(author ? "Follow " + author : "Thanks for reading", W - 88, H - 62, 560);
      }
    }

    function refresh() {
      var slides = parseSlides();
      if (!slides.length) slides = [{ head: "Write your first slide", body: "Separate slides with a line containing only ---" }];
      current = clamp(current, 0, slides.length - 1);
      renderSlide(canvas.getContext("2d"), slides[current], current, slides.length);
      status.textContent = "Slide " + (current + 1) + " of " + slides.length +
        "  •  1080 × 1350 px each (LinkedIn portrait carousel size)" +
        (slides.length >= 20 ? "  •  20-slide limit reached" : "");
      /* Thumbnails. */
      thumbs.innerHTML = "";
      slides.forEach(function (slide, i) {
        var full = h.canvas(1080, 1350);
        renderSlide(full.getContext("2d"), slide, i, slides.length);
        var th = h.canvas(108, 135);
        th.style.width = "72px"; th.style.height = "90px"; th.style.cursor = "pointer";
        th.style.borderRadius = "8px";
        th.style.border = i === current ? "3px solid #2563eb" : "1px solid #cbd5e1";
        th.title = "Slide " + (i + 1);
        th.getContext("2d").drawImage(full, 0, 0, 108, 135);
        th.addEventListener("click", function () { current = i; refresh(); });
        thumbs.appendChild(th);
      });
    }
    var refreshSoon = debounce(refresh, 220);
    onAny([slidesIn, themeSel, authorIn, handleIn], refreshSoon);
    showNums.input.addEventListener("change", refresh);
    showSwipe.input.addEventListener("change", refresh);

    var prevBtn = h.btn("← Prev", function () { current--; refresh(); }, "ghost");
    var nextBtn = h.btn("Next →", function () { current++; refresh(); }, "ghost");
    var oneBtn = h.btn("Download this slide PNG", function () {
      var slides = parseSlides();
      if (!slides.length) throw new Error("Write at least one slide first.");
      var c = h.canvas(1080, 1350);
      renderSlide(c.getContext("2d"), slides[current], current, slides.length);
      return downloadCanvas(h, c, "linkedin-slide-" + (current + 1) + ".png");
    }, "ghost");
    var zipBtn = h.btn("Download all slides (ZIP)", async function () {
      var slides = parseSlides();
      if (!slides.length) throw new Error("Write at least one slide first.");
      if (typeof JSZip === "undefined") await h.loadScript(h.CDN.jszip);
      if (typeof JSZip === "undefined") throw new Error("ZIP library could not load. Check your connection and retry.");
      var zip = new JSZip();
      for (var i = 0; i < slides.length; i++) {
        var c = h.canvas(1080, 1350);
        renderSlide(c.getContext("2d"), slides[i], i, slides.length);
        var blob = await h.canvasBlob(c, "image/png");
        zip.file("slide-" + String(i + 1).padStart(2, "0") + ".png", blob);
      }
      var out = await zip.generateAsync({ type: "blob" });
      h.download(out, "linkedin-carousel.zip");
      h.toast("ZIP ready — " + slides.length + " slides. Upload them in order as a LinkedIn document/carousel post.");
    });

    root.append(
      h.field("Slides — first line of each slide is the heading; separate slides with a line containing only ---", slidesIn),
      h.row(h.field("Theme", themeSel), h.field("Your name", authorIn)),
      h.field("Handle / role line (optional)", handleIn),
      fontScale.wrap, showNums.wrap, showSwipe.wrap,
      canvas, thumbs, status,
      h.actions(prevBtn, nextBtn, oneBtn, zipBtn),
      h.note("Posting tip: on LinkedIn choose “Add a document”, upload the slide images in order (or convert the ZIP to one PDF), give it a title, and your carousel is ready. Keep headings short — big text gets more swipes.")
    );
    refresh();
  });

  /* ================= 5. youtube-thumbnail-maker ================= */
  var YT_THEMES = {
    red: { label: "Red / Yellow (classic click)", c1: "#7f1d1d", c2: "#dc2626", accent: "#facc15", ink: "#ffffff" },
    blue: { label: "Blue / Cyan", c1: "#0c1a4b", c2: "#2563eb", accent: "#22d3ee", ink: "#ffffff" },
    black: { label: "Black / Yellow", c1: "#030712", c2: "#1f2937", accent: "#facc15", ink: "#ffffff" },
    purple: { label: "Purple / Pink", c1: "#3b0764", c2: "#9333ea", accent: "#f472b6", ink: "#ffffff" },
    green: { label: "Green / Black", c1: "#052e16", c2: "#16a34a", accent: "#fef08a", ink: "#ffffff" }
  };

  R("youtube-thumbnail-maker", function (root, h) {
    var themeSel = h.select(Object.keys(YT_THEMES).map(function (k) { return [k, YT_THEMES[k].label]; }), "red");
    var titleIn = h.textarea("Big thumbnail text (2–4 words per line works best)…", 3);
    titleIn.value = "I TRIED IT\nFOR 30 DAYS!";
    var badgeIn = h.input("text", "NEW VIDEO", "Badge text, e.g. NEW / ₹0 / PART 2");
    var posSel = h.select([["left", "Text left, emoji right"], ["right", "Text right, emoji left"],
      ["center", "Text centre"]], "left");
    var textSize = slider(h, "Text size", 70, 170, 118, " px", function () { draw(); });
    var darken = slider(h, "Photo darkening (for readable text)", 0, 85, 45, "%", function () { draw(); });
    var zoom = slider(h, "Photo zoom", 100, 220, 100, "%", function () { draw(); });
    var panX = slider(h, "Photo move left / right", -50, 50, 0, "", function () { draw(); });
    var emojiSel = h.select([["🔥", "🔥 Fire"], ["😱", "😱 Shocked"], ["🚀", "🚀 Rocket"],
      ["💰", "💰 Money"], ["👀", "👀 Eyes"], ["⚡", "⚡ Lightning"], ["🎯", "🎯 Target"],
      ["❌", "❌ Cross"], ["✅", "✅ Tick"], ["🤯", "🤯 Mind blown"], ["", "No emoji"]], "🔥");
    var customEmoji = h.input("text", "", "…or type any emoji");
    var shapeSel = h.select([["burst", "Starburst sticker"], ["circle", "Circle sticker"],
      ["arrow", "Big arrow"], ["none", "No sticker shape"]], "burst");
    var altLines = h.checkbox("Alternate lines in accent colour", true);
    var borderChk = h.checkbox("Accent border frame", true);

    var canvas = previewCanvas(h, 1280, 720, 640);
    var mini = previewCanvas(h, 320, 180, 320);
    var picker = imagePicker(h, "Add a background / face photo (optional) — drop or click", function () { draw(); });
    var removePhoto = h.btn("Remove photo", function () {
      picker.state.loaded = null; picker.info.hidden = true; draw();
    }, "ghost");

    function starburst(ctx, cx, cy, r, points) {
      ctx.beginPath();
      for (var i = 0; i < points * 2; i++) {
        var ang = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
        var rad = i % 2 === 0 ? r : r * 0.78;
        var x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }

    function draw() {
      var t = YT_THEMES[themeSel.value];
      var W = 1280, H = 720;
      var ctx = canvas.getContext("2d");
      var g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, t.c1); g.addColorStop(1, t.c2);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      if (picker.state.loaded) {
        drawCover(ctx, picker.state.loaded.img, 0, 0, W, H,
          +zoom.input.value / 100, +panX.input.value, 0);
        ctx.fillStyle = "rgba(0,0,0," + (+darken.input.value / 100) + ")";
        ctx.fillRect(0, 0, W, H);
        /* Extra gradient behind the text side. */
        var side = posSel.value === "right" ? 1 : 0;
        var sg = ctx.createLinearGradient(side ? W : 0, 0, side ? W * 0.25 : W * 0.75, 0);
        sg.addColorStop(0, "rgba(0,0,0,0.55)"); sg.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
      } else {
        ctx.globalAlpha = 0.14; ctx.fillStyle = "#ffffff";
        [[0.88, 0.15, 0.22], [0.06, 0.9, 0.18], [0.7, 0.95, 0.12]].forEach(function (c) {
          ctx.beginPath(); ctx.arc(W * c[0], H * c[1], W * c[2] * 0.6, 0, Math.PI * 2); ctx.fill();
        });
        ctx.globalAlpha = 1;
      }

      var pos = posSel.value;
      var textW = pos === "center" ? W - 200 : 760;
      var textX = pos === "left" ? 64 : pos === "right" ? W - 64 : W / 2;
      var align = pos === "left" ? "left" : pos === "right" ? "right" : "center";

      /* Emoji sticker on the opposite side. */
      var emoji = customEmoji.value.trim() || emojiSel.value;
      if (emoji && shapeSel.value !== "none" && pos !== "center") {
        var cx = pos === "left" ? W - 245 : 245, cy = H * 0.54, r = 168;
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(-0.10);
        ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 10;
        ctx.fillStyle = t.accent;
        if (shapeSel.value === "burst") { starburst(ctx, 0, 0, r, 14); ctx.fill(); }
        else if (shapeSel.value === "circle") { ctx.beginPath(); ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2); ctx.fill(); }
        else { /* arrow pointing at the text */
          var dir = pos === "left" ? -1 : 1;
          ctx.beginPath();
          ctx.moveTo(dir * r, 0); ctx.lineTo(dir * r * 0.15, -r * 0.72);
          ctx.lineTo(dir * r * 0.15, -r * 0.30); ctx.lineTo(-dir * r * 0.85, -r * 0.30);
          ctx.lineTo(-dir * r * 0.85, r * 0.30); ctx.lineTo(dir * r * 0.15, r * 0.30);
          ctx.lineTo(dir * r * 0.15, r * 0.72); ctx.closePath(); ctx.fill();
        }
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.font = "150px " + SANS; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(emoji, 0, 8);
        ctx.restore();
      } else if (emoji && pos === "center") {
        ctx.font = "110px " + SANS; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(emoji, W / 2, 118);
      }

      /* Badge pill. */
      var badge = badgeIn.value.trim();
      if (badge) {
        ctx.save();
        ctx.font = "800 44px " + SANS;
        var bw = Math.min(560, ctx.measureText(badge.toUpperCase()).width + 64);
        var bx = pos === "right" ? W - 64 - bw : 64;
        if (pos === "center") bx = (W - bw) / 2;
        ctx.translate(bx + bw / 2, 78); ctx.rotate(-0.035);
        ctx.fillStyle = t.accent;
        rr(ctx, -bw / 2, -38, bw, 76, 38); ctx.fill();
        ctx.fillStyle = "#111827"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(badge.toUpperCase(), 0, 3, bw - 40);
        ctx.restore();
      }

      /* Headline: honour the user's line breaks, shrink to fit. */
      var raw = titleIn.value.trim() || "YOUR TITLE HERE";
      var fit = fitText(ctx, raw.toUpperCase(), textW, +textSize.input.value, 44, "900", SANS, 4);
      var lineH = fit.size * 1.08;
      var startY = (H - fit.lines.length * lineH) / 2 + (badge ? 36 : 0);
      ctx.textAlign = align; ctx.textBaseline = "top"; ctx.lineJoin = "round";
      fit.lines.forEach(function (line, i) {
        ctx.font = "900 " + fit.size + "px " + SANS;
        ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 7; ctx.shadowOffsetY = 7;
        ctx.strokeStyle = "#000000";
        ctx.lineWidth = Math.max(8, fit.size / 7);
        ctx.strokeText(line, textX, startY + i * lineH);
        ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
        ctx.fillStyle = altLines.input.checked && i % 2 === 1 ? t.accent : t.ink;
        ctx.fillText(line, textX, startY + i * lineH);
      });

      if (borderChk.input.checked) {
        ctx.strokeStyle = t.accent; ctx.lineWidth = 14;
        ctx.strokeRect(7, 7, W - 14, H - 14);
      }
      mini.getContext("2d").drawImage(canvas, 0, 0, 320, 180);
    }
    onAny([themeSel, titleIn, badgeIn, posSel, emojiSel, customEmoji, shapeSel], draw);
    altLines.input.addEventListener("change", draw);
    borderChk.input.addEventListener("change", draw);

    root.append(
      picker.drop, picker.info,
      h.field("Thumbnail text", titleIn),
      h.row(h.field("Theme", themeSel), h.field("Badge", badgeIn)),
      h.row(h.field("Layout", posSel), h.field("Emoji sticker", emojiSel)),
      h.row(h.field("Custom emoji (optional)", customEmoji), h.field("Sticker shape", shapeSel)),
      textSize.wrap, darken.wrap, h.row(zoom.wrap, panX.wrap),
      altLines.wrap, borderChk.wrap,
      canvas,
      h.el("p", "note", "Small-size check — this is roughly how it looks in the YouTube feed. If you can't read it here, use fewer, bigger words:"),
      mini,
      h.actions(
        h.btn("Download thumbnail PNG (1280 × 720)", function () {
          draw();
          return downloadCanvas(h, canvas, "youtube-thumbnail-1280x720.png");
        }),
        removePhoto
      ),
      h.note("1280 × 720 is YouTube's recommended thumbnail size (16:9, under 2 MB). This is a maker — to just resize an existing thumbnail image, use the YouTube Thumbnail Resizer tool instead.")
    );
    draw();
  });

  /* ================= 6. photo-to-cartoon ================= */
  R("photo-to-cartoon", function (root, h) {
    var intensity = slider(h, "Cartoon intensity (colour flattening)", 0, 100, 60, "%", function () { processSoon(); });
    var edge = slider(h, "Outline strength", 0, 100, 65, "%", function () { processSoon(); });
    var saturation = slider(h, "Colour pop (saturation)", 50, 200, 135, "%", function () { processSoon(); });
    var smooth = slider(h, "Smoothness (removes photo detail)", 0, 100, 45, "%", function () { processSoon(); });
    var thickness = slider(h, "Outline thickness", 1, 3, 1, " px", function () { processSoon(); });

    var canvas = previewCanvas(h, 960, 720, 640);
    var original = previewCanvas(h, 320, 240, 320);
    var status = h.resultBox();
    var source = null; /* working canvas of the uploaded photo (or sample scene) */

    function sampleScene() {
      var c = h.canvas(960, 720), ctx = c.getContext("2d");
      var sky = ctx.createLinearGradient(0, 0, 0, 720);
      sky.addColorStop(0, "#7dd3fc"); sky.addColorStop(0.65, "#e0f2fe"); sky.addColorStop(1, "#fef9c3");
      ctx.fillStyle = sky; ctx.fillRect(0, 0, 960, 720);
      ctx.fillStyle = "#fde047"; ctx.beginPath(); ctx.arc(810, 130, 74, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      [[210, 120], [300, 100], [560, 150]].forEach(function (p) {
        ctx.beginPath();
        ctx.ellipse(p[0], p[1], 95, 38, 0, 0, Math.PI * 2);
        ctx.ellipse(p[0] + 60, p[1] + 8, 70, 30, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = "#86efac";
      ctx.beginPath(); ctx.moveTo(0, 720); ctx.lineTo(0, 500);
      ctx.quadraticCurveTo(320, 380, 620, 520); ctx.quadraticCurveTo(820, 600, 960, 540);
      ctx.lineTo(960, 720); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#4ade80"; ctx.fillRect(0, 620, 960, 100);
      /* House */
      ctx.fillStyle = "#fef3c7"; ctx.fillRect(330, 430, 260, 200);
      ctx.fillStyle = "#dc2626";
      ctx.beginPath(); ctx.moveTo(300, 435); ctx.lineTo(460, 315); ctx.lineTo(620, 435); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#92400e"; ctx.fillRect(425, 520, 70, 110);
      ctx.fillStyle = "#38bdf8"; ctx.fillRect(360, 470, 55, 55); ctx.fillRect(505, 470, 55, 55);
      /* Tree */
      ctx.fillStyle = "#92400e"; ctx.fillRect(735, 500, 34, 130);
      ctx.fillStyle = "#16a34a";
      [[752, 430, 95], [690, 480, 65], [815, 480, 65]].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = "#ef4444";
      [[720, 410], [785, 455], [745, 490], [700, 465]].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0], p[1], 13, 0, Math.PI * 2); ctx.fill();
      });
      return c;
    }

    function setSource(c, note) {
      source = c;
      canvas.width = c.width; canvas.height = c.height;
      original.width = c.width; original.height = c.height;
      original.getContext("2d").drawImage(c, 0, 0);
      if (note) h.show(status, "<p class='note'>" + h.esc(note) + "</p>");
      process();
    }

    var picker = imagePicker(h, "Drop a photo to cartoonify or click to choose", function (loaded) {
      var scale = Math.min(1, 1200 / Math.max(loaded.w, loaded.h));
      var w = Math.max(1, Math.round(loaded.w * scale));
      var hh = Math.max(1, Math.round(loaded.h * scale));
      var c = h.canvas(w, hh);
      var ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(loaded.img, 0, 0, w, hh);
      setSource(c, scale < 1
        ? "Large photo downscaled from " + loaded.w + " × " + loaded.h + " to " + w + " × " + hh +
          " px so the filter runs fast on your device — the download will be that size."
        : "Photo loaded at " + w + " × " + hh + " px. Adjust the sliders to taste.");
    });

    function process() {
      if (!source) return;
      var W = source.width, H = source.height;
      /* 1) Smooth: shrink then stretch back up to melt fine detail. */
      var factor = 1 - (+smooth.input.value / 100) * 0.78;
      var small = h.canvas(Math.max(8, Math.round(W * factor)), Math.max(8, Math.round(H * factor)));
      var sctx = small.getContext("2d");
      sctx.imageSmoothingEnabled = true; sctx.imageSmoothingQuality = "high";
      sctx.drawImage(source, 0, 0, small.width, small.height);
      var flat = h.canvas(W, H);
      var fctx = flat.getContext("2d");
      fctx.imageSmoothingEnabled = true; fctx.imageSmoothingQuality = "high";
      fctx.drawImage(small, 0, 0, W, H);
      /* A second shrink pass at high smoothness for a painterly melt. */
      if (+smooth.input.value > 55) {
        sctx.clearRect(0, 0, small.width, small.height);
        sctx.drawImage(flat, 0, 0, small.width, small.height);
        fctx.drawImage(small, 0, 0, W, H);
      }

      /* 2) Posterize + saturation, and build a grayscale copy for edges. */
      var img = fctx.getImageData(0, 0, W, H);
      var px = img.data;
      var gray = new Float32Array(W * H);
      var levels = Math.max(3, Math.round(14 - (+intensity.input.value / 100) * 10));
      var step = 255 / (levels - 1);
      var sat = +saturation.input.value / 100;
      for (var i = 0, p = 0; i < px.length; i += 4, p++) {
        var r = px[i], g = px[i + 1], b = px[i + 2];
        var lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = clamp(lum + (r - lum) * sat, 0, 255);
        g = clamp(lum + (g - lum) * sat, 0, 255);
        b = clamp(lum + (b - lum) * sat, 0, 255);
        px[i] = Math.round(r / step) * step;
        px[i + 1] = Math.round(g / step) * step;
        px[i + 2] = Math.round(b / step) * step;
        /* Edges from the posterized image are crisper than from the photo. */
        gray[p] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      }
      fctx.putImageData(img, 0, 0);

      /* 3) Sobel edge outlines. */
      var ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(flat, 0, 0);
      var strength = +edge.input.value;
      if (strength > 0) {
        var edgeCanvas = h.canvas(W, H);
        var ectx = edgeCanvas.getContext("2d");
        var eimg = ectx.createImageData(W, H);
        var ep = eimg.data;
        var threshold = 125 - strength * 1.15;
        for (var yy = 1; yy < H - 1; yy++) {
          for (var xx = 1; xx < W - 1; xx++) {
            var idx = yy * W + xx;
            var gx = -gray[idx - W - 1] - 2 * gray[idx - 1] - gray[idx + W - 1]
                     + gray[idx - W + 1] + 2 * gray[idx + 1] + gray[idx + W + 1];
            var gy = -gray[idx - W - 1] - 2 * gray[idx - W] - gray[idx - W + 1]
                     + gray[idx + W - 1] + 2 * gray[idx + W] + gray[idx + W + 1];
            var mag = Math.sqrt(gx * gx + gy * gy) / 4;
            if (mag > threshold) {
              var o = idx * 4;
              ep[o] = 24; ep[o + 1] = 20; ep[o + 2] = 28;
              ep[o + 3] = Math.round(clamp((mag - threshold) / 55, 0, 1) * Math.min(255, 95 + strength * 1.6));
            }
          }
        }
        ectx.putImageData(eimg, 0, 0);
        var th = +thickness.input.value;
        ctx.drawImage(edgeCanvas, 0, 0);
        if (th >= 2) {
          [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (d) {
            ctx.globalAlpha = 0.55; ctx.drawImage(edgeCanvas, d[0], d[1]);
          });
          ctx.globalAlpha = 1;
        }
        if (th >= 3) {
          [[-1, -1], [1, -1], [-1, 1], [1, 1], [-2, 0], [2, 0], [0, -2], [0, 2]].forEach(function (d) {
            ctx.globalAlpha = 0.35; ctx.drawImage(edgeCanvas, d[0], d[1]);
          });
          ctx.globalAlpha = 1;
        }
      }
    }
    var processSoon = debounce(process, 130);

    function preset(name, vals) {
      return h.btn(name, function () {
        var sliders = [intensity, edge, saturation, smooth, thickness];
        sliders.forEach(function (s, i) {
          s.input.value = vals[i];
          s.input.dispatchEvent(new Event("input"));
        });
        process();
      }, "ghost");
    }

    root.append(
      h.note("Honest label: this is a classic canvas filter (colour flattening + drawn outlines), not AI. It works best on clear photos with strong shapes — portraits, pets, buildings and objects. Your photo never leaves this device."),
      picker.drop, picker.info,
      h.actions(preset("Mild", [35, 40, 115, 25, 1]),
        preset("Classic cartoon", [60, 65, 135, 45, 1]),
        preset("Bold comic", [85, 90, 160, 65, 2])),
      intensity.wrap, edge.wrap, saturation.wrap, smooth.wrap, thickness.wrap,
      canvas, status,
      h.el("p", "note", "Original (for comparison):"),
      original,
      h.actions(
        h.btn("Download cartoon PNG", function () {
          process();
          return downloadCanvas(h, canvas, "cartoon-photo.png");
        }),
        h.btn("Download JPG", function () {
          process();
          return downloadCanvas(h, canvas, "cartoon-photo.jpg", "image/jpeg", 0.92);
        }, "ghost")
      )
    );
    setSource(sampleScene(), "Showing a sample scene so you can try the sliders — upload your own photo to cartoonify it.");
  });
})();
