/* ToolsForAll — Office & Business tools, batch 2. Canvas makers, browser-only. */
(function () {
  "use strict";
  var R = window.TFA.register;
  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function fld(h, label, val, ph, type) { var i = h.input(type || "text", val == null ? "" : val, ph || ""); return { wrap: h.field(label, i), input: i }; }
  function area(h, label, val, rows, ph) { var t = h.textarea(ph || "", rows || 3); t.value = val || ""; return { wrap: h.field(label, t), input: t }; }
  function preview(h) {
    var d = h.el("div", "result"); d.style.textAlign = "center";
    return d;
  }
  function showCanvas(box, c, maxH) {
    c.style.maxWidth = "100%"; c.style.height = "auto";
    if (maxH) c.style.maxHeight = maxH + "px";
    c.style.border = "1px solid #e5e7eb"; c.style.borderRadius = "8px";
    c.style.background = "repeating-conic-gradient(#eef2f7 0% 25%,#fff 0% 50%) 0 0/22px 22px";
    box.innerHTML = ""; box.appendChild(c); box.hidden = false;
  }
  function rr(x, px, py, w, ht, rad) {
    rad = Math.min(rad, w / 2, ht / 2);
    x.beginPath();
    x.moveTo(px + rad, py); x.arcTo(px + w, py, px + w, py + ht, rad); x.arcTo(px + w, py + ht, px, py + ht, rad);
    x.arcTo(px, py + ht, px, py, rad); x.arcTo(px, py, px + w, py, rad); x.closePath();
  }
  /* wrap text to maxWidth; returns array of lines (honours manual \n) */
  function wrap(x, text, maxWidth) {
    var lines = [];
    String(text || "").split("\n").forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(""); return; }
      var line = words[0];
      for (var i = 1; i < words.length; i++) {
        if (x.measureText(line + " " + words[i]).width <= maxWidth) line += " " + words[i];
        else { lines.push(line); line = words[i]; }
      }
      lines.push(line);
    });
    return lines;
  }
  /* draw centred wrapped text; returns y after the block */
  function drawWrapped(x, text, cx, y, maxWidth, lineHeight) {
    var prevAlign = x.textAlign; x.textAlign = "center";
    wrap(x, text, maxWidth).forEach(function (line) { x.fillText(line, cx, y); y += lineHeight; });
    x.textAlign = prevAlign;
    return y;
  }
  /* shrink font size until text fits maxWidth on one line; sets x.font, returns size */
  function fitFont(x, text, weight, family, startSize, maxWidth, minSize) {
    var size = startSize;
    x.font = weight + " " + size + "px " + family;
    while (size > (minSize || 18) && x.measureText(text).width > maxWidth) {
      size -= 2; x.font = weight + " " + size + "px " + family;
    }
    return size;
  }
  function todayLabel() {
    return new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  }

  /* ---------------- logo-maker ---------------- */
  R("logo-maker", function (root, h) {
    var ICONS = ["🚀", "⭐", "💡", "🎯", "🔥", "🌿", "☕", "🎨", "💻", "📱", "🏠", "🍔", "✂️", "💪", "🎓", "❤️", "⚡", "🌍", "🎵", "📚", "🛠️", "👑", "🦁", "🌸"];
    var SCHEMES = {
      indigo: { bg: "#ffffff", fg: "#1e1b4b", accent: "#4f46e5", sub: "#64748b" },
      dark: { bg: "#111827", fg: "#f9fafb", accent: "#f59e0b", sub: "#9ca3af" },
      forest: { bg: "#f0fdf4", fg: "#14532d", accent: "#16a34a", sub: "#4d7c5f" },
      rose: { bg: "#fff1f2", fg: "#881337", accent: "#e11d48", sub: "#9f5b6e" },
      ocean: { bg: "#eff6ff", fg: "#1e3a8a", accent: "#0284c7", sub: "#5b7ba5" },
      mono: { bg: "#ffffff", fg: "#111111", accent: "#111111", sub: "#666666" }
    };
    var name = fld(h, "Business name", "Sharma Studio", "Your business name");
    var tagline = fld(h, "Tagline (optional)", "Design that grows your brand", "Short tagline");
    var scheme = h.select([["indigo", "Indigo on white"], ["dark", "Amber on dark"], ["forest", "Forest green"], ["rose", "Rose"], ["ocean", "Ocean blue"], ["mono", "Black & white"]], "indigo");
    var layout = h.select([["top", "Icon on top"], ["left", "Icon on left"]], "top");
    var font = h.select([["Arial, Helvetica, sans-serif", "Modern (sans)"], ["Georgia, 'Times New Roman', serif", "Classic (serif)"], ["'Courier New', monospace", "Typewriter (mono)"], ["Verdana, Geneva, sans-serif", "Rounded feel (Verdana)"]], "Arial, Helvetica, sans-serif");
    var transparent = h.checkbox("Transparent background (PNG)", false);
    var icon = "🚀";
    var grid = h.el("div"); grid.style.cssText = "display:flex;flex-wrap:wrap;gap:6px";
    var prev = preview(h);
    function draw() {
      var s = SCHEMES[scheme.value], c = h.canvas(1024, 1024), x = c.getContext("2d");
      if (!transparent.input.checked) { x.fillStyle = s.bg; x.fillRect(0, 0, 1024, 1024); }
      var nm = name.input.value.trim() || "Your Business";
      var tg = tagline.input.value.trim();
      x.textBaseline = "middle";
      if (layout.value === "top") {
        x.textAlign = "center";
        x.beginPath(); x.arc(512, 340, 150, 0, Math.PI * 2);
        x.fillStyle = s.accent; x.globalAlpha = transparent.input.checked ? 0.14 : 0.12; x.fill(); x.globalAlpha = 1;
        x.font = "190px 'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif";
        x.fillText(icon, 512, 352);
        var size = fitFont(x, nm, "bold", font.value, 96, 880, 30);
        x.fillStyle = s.fg; x.fillText(nm, 512, 600);
        x.fillStyle = s.accent; x.fillRect(512 - 70, 600 + size * 0.72, 140, 7);
        if (tg) {
          fitFont(x, tg, "normal", font.value, 40, 840, 20);
          x.fillStyle = s.sub; x.fillText(tg, 512, 600 + size * 0.72 + 62);
        }
      } else {
        x.beginPath(); x.arc(250, 512, 160, 0, Math.PI * 2);
        x.fillStyle = s.accent; x.globalAlpha = 0.12; x.fill(); x.globalAlpha = 1;
        x.textAlign = "center";
        x.font = "200px 'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif";
        x.fillText(icon, 250, 526);
        x.textAlign = "left";
        var size2 = fitFont(x, nm, "bold", font.value, 88, 560, 28);
        x.fillStyle = s.fg;
        var lines = wrap(x, nm, 560);
        var startY = 512 - (lines.length - 1) * size2 * 0.6 - (tg ? 34 : 0);
        lines.forEach(function (line, i) { x.fillText(line, 460, startY + i * size2 * 1.2); });
        if (tg) {
          fitFont(x, tg, "normal", font.value, 36, 540, 18);
          x.fillStyle = s.sub;
          drawWrappedLeft(x, tg, 460, startY + lines.length * size2 * 1.2 + 16, 540, 46);
        }
      }
      return c;
    }
    function drawWrappedLeft(x, text, px, y, maxWidth, lineHeight) {
      x.textAlign = "left";
      wrap(x, text, maxWidth).forEach(function (line) { x.fillText(line, px, y); y += lineHeight; });
    }
    function update() { showCanvas(prev, draw(), 440); }
    ICONS.forEach(function (ic) {
      var b = h.el("button"); b.type = "button"; b.textContent = ic;
      b.style.cssText = "font-size:24px;padding:7px 10px;border-radius:10px;cursor:pointer;background:var(--surface,#f8fafc);border:2px solid " + (ic === icon ? "#4f46e5" : "#e5e7eb");
      b.setAttribute("aria-label", "Use icon " + ic);
      b.addEventListener("click", function () {
        icon = ic;
        Array.prototype.forEach.call(grid.children, function (el) { el.style.borderColor = "#e5e7eb"; });
        b.style.borderColor = "#4f46e5";
        update();
      });
      grid.appendChild(b);
    });
    root.append(h.row(name.wrap, tagline.wrap), h.field("Icon", grid),
      h.row(h.field("Colour scheme", scheme), h.field("Layout", layout), h.field("Font style", font)),
      transparent.wrap,
      h.actions(h.btn("Download PNG (1024×1024)", function () {
        if (!name.input.value.trim()) throw new Error("Enter your business name first.");
        return h.canvasBlob(draw()).then(function (b) { h.download(b, "logo.png"); });
      })),
      h.note("Square 1024×1024 PNG — good for profile pictures, websites and WhatsApp Business. Tick transparent background to place it over any colour."), prev);
    on([name.input, tagline.input, scheme, layout, font, transparent.input], update);
    update();
  });

  /* ---------------- poster-maker ---------------- */
  R("poster-maker", function (root, h) {
    var SCHEMES = {
      indigo: { bg: ["#312e81", "#4f46e5"], fg: "#ffffff", accent: "#fbbf24", sub: "#c7d2fe" },
      sunset: { bg: ["#9a3412", "#db2777"], fg: "#ffffff", accent: "#fde68a", sub: "#fecdd3" },
      forest: { bg: ["#052e16", "#166534"], fg: "#f0fdf4", accent: "#facc15", sub: "#bbf7d0" },
      paper: { bg: ["#fffbeb", "#fef3c7"], fg: "#451a03", accent: "#b45309", sub: "#92400e" },
      ocean: { bg: ["#082f49", "#0369a1"], fg: "#f0f9ff", accent: "#38bdf8", sub: "#bae6fd" }
    };
    var headline = fld(h, "Headline", "Grand Opening Sale!", "Big headline");
    var sub = area(h, "Subtext", "Up to 50% OFF on everything\nFree gifts for the first 100 customers", 3);
    var when = fld(h, "Date / time line", "Sunday, 21 December · 10 AM onwards");
    var venue = fld(h, "Venue / contact line", "MG Road, Pune · Call 98765 43210");
    var scheme = h.select([["indigo", "Indigo night"], ["sunset", "Sunset"], ["forest", "Forest"], ["paper", "Warm paper"], ["ocean", "Ocean"]], "indigo");
    var prev = preview(h);
    function draw() {
      var s = SCHEMES[scheme.value], W = 1240, H = 1754, c = h.canvas(W, H), x = c.getContext("2d");
      var g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, s.bg[0]); g.addColorStop(1, s.bg[1]);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      /* decorative circles */
      x.globalAlpha = 0.14; x.fillStyle = s.accent;
      [[W - 90, 130, 260], [40, H - 180, 320], [W - 190, H - 90, 170], [120, 300, 90]].forEach(function (o) {
        x.beginPath(); x.arc(o[0], o[1], o[2], 0, Math.PI * 2); x.fill();
      });
      x.globalAlpha = 1;
      x.strokeStyle = s.accent; x.lineWidth = 6; rr(x, 46, 46, W - 92, H - 92, 36); x.stroke();
      x.textAlign = "center"; x.textBaseline = "alphabetic";
      var y = 330;
      x.fillStyle = s.accent; x.font = "bold 44px Arial";
      x.fillText("★  ★  ★", W / 2, y); y += 90;
      var hl = headline.input.value.trim() || "Your Headline";
      var size = fitFont(x, hl, "bold", "Arial, Helvetica, sans-serif", 150, W - 220, 54);
      x.fillStyle = s.fg;
      y = drawWrapped(x, hl, W / 2, y + size * 0.4, W - 220, size * 1.14) + 30;
      x.fillStyle = s.accent; x.fillRect(W / 2 - 110, y, 220, 9); y += 110;
      if (sub.input.value.trim()) {
        x.fillStyle = s.sub; x.font = "52px Arial";
        y = drawWrapped(x, sub.input.value.trim(), W / 2, y, W - 260, 72) + 60;
      }
      /* bottom info band */
      var bandY = H - 430;
      x.fillStyle = s.accent; rr(x, 110, bandY, W - 220, 270, 30); x.globalAlpha = 0.16; x.fill(); x.globalAlpha = 1;
      x.strokeStyle = s.accent; x.lineWidth = 3; rr(x, 110, bandY, W - 220, 270, 30); x.stroke();
      var by = bandY + 96;
      if (when.input.value.trim()) {
        fitFont(x, when.input.value.trim(), "bold", "Arial", 54, W - 320, 28);
        x.fillStyle = s.fg; x.fillText(when.input.value.trim(), W / 2, by); by += 84;
      }
      if (venue.input.value.trim()) {
        fitFont(x, venue.input.value.trim(), "normal", "Arial", 46, W - 320, 26);
        x.fillStyle = s.sub; x.fillText(venue.input.value.trim(), W / 2, by);
      }
      return c;
    }
    function update() { showCanvas(prev, draw(), 560); }
    root.append(headline.wrap, sub.wrap, h.row(when.wrap, venue.wrap), h.field("Template", scheme),
      h.actions(h.btn("Download PNG (A4 · 1240×1754)", function () {
        if (!headline.input.value.trim()) throw new Error("Enter a headline first.");
        return h.canvasBlob(draw()).then(function (b) { h.download(b, "poster.png"); });
      })),
      h.note("A4 portrait at 150 DPI — prints cleanly on A4/A5 and works for WhatsApp / Instagram sharing. Headline auto-shrinks to fit."), prev);
    on([headline.input, sub.input, when.input, venue.input, scheme], update);
    update();
  });

  /* ---------------- invitation-maker ---------------- */
  R("invitation-maker", function (root, h) {
    var TYPES = {
      birthday: { title: "Birthday Party!", icon: "🎂", invite: "You are invited to celebrate the birthday of", names: "Aarav turns 10!", sub: "Cake, games, music and lots of fun. Bring your smile!" },
      wedding: { title: "Wedding Invitation", icon: "💍", invite: "Together with their families,\nwe request the honour of your presence at the wedding of", names: "Priya & Rahul", sub: "Dinner and celebrations to follow." },
      housewarming: { title: "Housewarming", icon: "🏠", invite: "We are delighted to invite you to the housewarming ceremony of our new home", names: "The Sharma Family", sub: "Please join us for pooja, lunch and blessings." },
      custom: { title: "You're Invited!", icon: "✉️", invite: "You are warmly invited to", names: "Our Special Event", sub: "We would love to celebrate with you." }
    };
    var SCHEMES = {
      royal: { bg: ["#fffbeb", "#fef3c7"], fg: "#451a03", accent: "#b45309", sub: "#92400e" },
      blush: { bg: ["#fff1f2", "#ffe4e6"], fg: "#881337", accent: "#e11d48", sub: "#9f1239" },
      indigo: { bg: ["#eef2ff", "#e0e7ff"], fg: "#312e81", accent: "#4f46e5", sub: "#4338ca" },
      mint: { bg: ["#ecfdf5", "#d1fae5"], fg: "#064e3b", accent: "#059669", sub: "#065f46" },
      night: { bg: ["#111827", "#1f2937"], fg: "#f9fafb", accent: "#f59e0b", sub: "#d1d5db" }
    };
    var type = h.select([["birthday", "🎂 Birthday"], ["wedding", "💍 Wedding"], ["housewarming", "🏠 Housewarming"], ["custom", "✉️ Custom event"]], "birthday");
    var scheme = h.select([["royal", "Royal gold"], ["blush", "Blush pink"], ["indigo", "Indigo"], ["mint", "Mint"], ["night", "Night gold"]], "royal");
    var names = fld(h, "Names / occasion", TYPES.birthday.names);
    var when = fld(h, "Date & time", "Saturday, 27 December 2026 · 6:00 PM");
    var venue = fld(h, "Venue", "Green Lawns, Baner, Pune");
    var rsvp = fld(h, "RSVP (optional)", "RSVP: 98765 43210");
    var prev = preview(h);
    function draw() {
      var t = TYPES[type.value], s = SCHEMES[scheme.value], W = 1240, H = 1754, c = h.canvas(W, H), x = c.getContext("2d");
      var g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, s.bg[0]); g.addColorStop(1, s.bg[1]);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.strokeStyle = s.accent; x.lineWidth = 5; rr(x, 44, 44, W - 88, H - 88, 34); x.stroke();
      x.lineWidth = 2; rr(x, 68, 68, W - 136, H - 136, 26); x.stroke();
      /* corner dots */
      x.fillStyle = s.accent;
      [[110, 110], [W - 110, 110], [110, H - 110], [W - 110, H - 110]].forEach(function (p) {
        x.beginPath(); x.arc(p[0], p[1], 13, 0, Math.PI * 2); x.fill();
      });
      x.textAlign = "center";
      var y = 300;
      x.font = "150px 'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif";
      x.fillText(t.icon, W / 2, y); y += 130;
      fitFont(x, t.title, "bold", "Georgia, 'Times New Roman', serif", 88, W - 240, 40);
      x.fillStyle = s.accent; x.fillText(t.title, W / 2, y); y += 96;
      x.fillStyle = s.sub; x.font = "italic 44px Georgia, serif";
      y = drawWrapped(x, t.invite, W / 2, y, W - 300, 60) + 36;
      var nm = names.input.value.trim() || "Your Names";
      var size = fitFont(x, nm, "bold", "Georgia, 'Times New Roman', serif", 104, W - 240, 42);
      x.fillStyle = s.fg;
      y = drawWrapped(x, nm, W / 2, y + size * 0.5, W - 240, size * 1.16) + 26;
      x.fillStyle = s.accent; x.font = "40px Arial"; x.fillText("— ◆ —", W / 2, y); y += 104;
      x.fillStyle = s.sub; x.font = "46px Georgia, serif";
      y = drawWrapped(x, t.sub, W / 2, y, W - 320, 62) + 74;
      if (when.input.value.trim()) {
        fitFont(x, when.input.value.trim(), "bold", "Arial", 52, W - 300, 28);
        x.fillStyle = s.fg; x.fillText("🗓  " + when.input.value.trim(), W / 2, y); y += 86;
      }
      if (venue.input.value.trim()) {
        x.fillStyle = s.sub; x.font = "46px Arial";
        y = drawWrapped(x, "📍 " + venue.input.value.trim(), W / 2, y, W - 320, 60) + 30;
      }
      if (rsvp.input.value.trim()) {
        fitFont(x, rsvp.input.value.trim(), "normal", "Arial", 42, W - 320, 24);
        x.fillStyle = s.accent; x.fillText(rsvp.input.value.trim(), W / 2, H - 190);
      }
      return c;
    }
    function update() { showCanvas(prev, draw(), 560); }
    type.addEventListener("change", function () {
      names.input.value = TYPES[type.value].names;
      update();
    });
    root.append(h.row(h.field("Event type", type), h.field("Template", scheme)),
      names.wrap, h.row(when.wrap, venue.wrap), rsvp.wrap,
      h.actions(h.btn("Download PNG (A4 · 1240×1754)", function () {
        if (!names.input.value.trim()) throw new Error("Enter the names / occasion first.");
        return h.canvasBlob(draw()).then(function (b) { h.download(b, "invitation.png"); });
      })),
      h.note("Share the PNG on WhatsApp or print on A4/A5. Changing event type resets the names line to a sample — edit it after choosing."), prev);
    on([names.input, when.input, venue.input, rsvp.input, scheme], update);
    update();
  });

  /* ---------------- certificate-maker ---------------- */
  R("certificate-maker", function (root, h) {
    var SCHEMES = {
      gold: { bg: "#fffdf5", fg: "#1c1917", accent: "#b45309", sub: "#57534e", seal: "#b45309" },
      indigo: { bg: "#f8faff", fg: "#1e1b4b", accent: "#4f46e5", sub: "#475569", seal: "#4f46e5" },
      emerald: { bg: "#f7fdf9", fg: "#052e16", accent: "#047857", sub: "#3f6212", seal: "#047857" },
      maroon: { bg: "#fff8f8", fg: "#450a0a", accent: "#991b1b", sub: "#7f1d1d", seal: "#991b1b" }
    };
    var recipient = fld(h, "Recipient name", "Priya Sharma");
    var achievement = area(h, "Achievement / course", "for successfully completing the Salesforce Administrator course with distinction", 2);
    var issuer = fld(h, "Issued by (organisation)", "ToolsForAll Academy");
    var date = fld(h, "Date", todayLabel());
    var sign = fld(h, "Signature name", "Samarth Kapadia, Director");
    var scheme = h.select([["gold", "Classic gold"], ["indigo", "Indigo"], ["emerald", "Emerald"], ["maroon", "Maroon"]], "gold");
    var prev = preview(h);
    function draw() {
      var s = SCHEMES[scheme.value], W = 1754, H = 1240, c = h.canvas(W, H), x = c.getContext("2d");
      x.fillStyle = s.bg; x.fillRect(0, 0, W, H);
      x.strokeStyle = s.accent; x.lineWidth = 10; x.strokeRect(40, 40, W - 80, H - 80);
      x.lineWidth = 3; x.strokeRect(66, 66, W - 132, H - 132);
      /* corner ornaments */
      x.fillStyle = s.accent;
      [[66, 66], [W - 66, 66], [66, H - 66], [W - 66, H - 66]].forEach(function (p) {
        x.save(); x.translate(p[0], p[1]); x.rotate(Math.PI / 4); x.fillRect(-17, -17, 34, 34); x.restore();
      });
      x.textAlign = "center";
      var y = 240;
      x.fillStyle = s.accent; x.font = "bold 46px Arial";
      x.fillText("✦  C E R T I F I C A T E  ✦", W / 2, y); y += 92;
      fitFont(x, "Certificate of Achievement", "bold", "Georgia, 'Times New Roman', serif", 96, W - 360, 48);
      x.fillStyle = s.fg; x.fillText("Certificate of Achievement", W / 2, y); y += 96;
      x.fillStyle = s.sub; x.font = "italic 44px Georgia, serif";
      x.fillText("This certificate is proudly presented to", W / 2, y); y += 118;
      var nm = recipient.input.value.trim() || "Recipient Name";
      var size = fitFont(x, nm, "bold", "Georgia, 'Times New Roman', serif", 110, W - 380, 44);
      x.fillStyle = s.accent; x.fillText(nm, W / 2, y);
      x.strokeStyle = s.accent; x.lineWidth = 3;
      var nameW = Math.min(x.measureText(nm).width + 120, W - 360);
      x.beginPath(); x.moveTo(W / 2 - nameW / 2, y + 34); x.lineTo(W / 2 + nameW / 2, y + 34); x.stroke();
      y += 130;
      if (achievement.input.value.trim()) {
        x.fillStyle = s.sub; x.font = "46px Georgia, serif";
        y = drawWrapped(x, achievement.input.value.trim(), W / 2, y, W - 480, 62) + 20;
      }
      /* footer: date | seal | signature */
      var fy = H - 250;
      x.fillStyle = s.fg;
      fitFont(x, date.input.value.trim() || "—", "bold", "Arial", 42, 420, 24);
      x.fillText(date.input.value.trim() || "—", 330, fy);
      x.strokeStyle = s.sub; x.lineWidth = 2;
      x.beginPath(); x.moveTo(150, fy + 26); x.lineTo(510, fy + 26); x.stroke();
      x.fillStyle = s.sub; x.font = "34px Arial"; x.fillText("Date", 330, fy + 76);
      /* seal */
      x.beginPath(); x.arc(W / 2, fy - 10, 86, 0, Math.PI * 2);
      x.fillStyle = s.seal; x.globalAlpha = 0.14; x.fill(); x.globalAlpha = 1;
      x.lineWidth = 5; x.strokeStyle = s.seal; x.stroke();
      x.beginPath(); x.arc(W / 2, fy - 10, 66, 0, Math.PI * 2); x.lineWidth = 2; x.stroke();
      x.fillStyle = s.seal; x.font = "64px Arial"; x.fillText("★", W / 2, fy + 14);
      /* signature */
      var sig = sign.input.value.trim();
      if (sig) {
        fitFont(x, sig, "italic bold", "Georgia, serif", 48, 440, 24);
        x.fillStyle = s.fg; x.fillText(sig, W - 330, fy);
      }
      x.strokeStyle = s.sub; x.lineWidth = 2;
      x.beginPath(); x.moveTo(W - 510, fy + 26); x.lineTo(W - 150, fy + 26); x.stroke();
      x.fillStyle = s.sub; x.font = "34px Arial"; x.fillText("Signature", W - 330, fy + 76);
      if (issuer.input.value.trim()) {
        fitFont(x, issuer.input.value.trim(), "bold", "Arial", 40, W - 500, 22);
        x.fillStyle = s.accent; x.fillText(issuer.input.value.trim(), W / 2, H - 118);
      }
      return c;
    }
    function update() { showCanvas(prev, draw(), 480); }
    root.append(h.row(recipient.wrap, issuer.wrap), achievement.wrap,
      h.row(date.wrap, sign.wrap), h.field("Border style", scheme),
      h.actions(
        h.btn("Download PNG (A4 landscape)", function () {
          if (!recipient.input.value.trim()) throw new Error("Enter the recipient's name first.");
          return h.canvasBlob(draw()).then(function (b) { h.download(b, "certificate.png"); });
        }),
        h.btn("Download PDF", function () {
          if (!recipient.input.value.trim()) throw new Error("Enter the recipient's name first.");
          return h.loadScript(h.CDN.pdfLib).then(function () {
            return h.canvasBlob(draw());
          }).then(function (blob) {
            return blob.arrayBuffer();
          }).then(function (buf) {
            return PDFLib.PDFDocument.create().then(function (doc) {
              return doc.embedPng(buf).then(function (img) {
                var page = doc.addPage([841.89, 595.28]); /* A4 landscape, points */
                page.drawImage(img, { x: 0, y: 0, width: 841.89, height: 595.28 });
                return doc.save();
              });
            });
          }).then(function (bytes) {
            h.download(new Blob([bytes], { type: "application/pdf" }), "certificate.pdf");
          });
        }, "ghost")),
      h.note("A4 landscape (1754×1240). PDF is print-ready A4; PNG is best for sharing online."), prev);
    on([recipient.input, achievement.input, issuer.input, date.input, sign.input, scheme], update);
    update();
  });
})();
