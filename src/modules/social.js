(function () {
  "use strict";
  var R = window.TFA.register;
  function coverDraw(h, img, W, H, zoom, offX, offY) {
    var c = h.canvas(W, H), x = c.getContext("2d");
    var scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * (zoom || 1);
    var w = img.naturalWidth * scale, hh = img.naturalHeight * scale;
    var dx = (W - w) / 2 + (offX || 0) * (w - W) / 2;
    var dy = (H - hh) / 2 + (offY || 0) * (hh - H) / 2;
    x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
    x.drawImage(img, dx, dy, w, hh);
    return c;
  }
  function preview(h, out, canvas, caption) {
    canvas.style.maxWidth = "100%"; canvas.style.border = "1px solid #ddd";
    out.innerHTML = ""; out.appendChild(canvas);
    if (caption) out.appendChild(h.note(caption));
    out.hidden = false;
  }
  function resizer(root, h, sizes, defaultSize, noteText, circleGuide) {
    var size = h.select(sizes.map(function (s) { return [s[0] + "x" + s[1], s[2] + " (" + s[0] + "×" + s[1] + ")"]; }), defaultSize);
    var zoom = h.range(100, 300, 100); var offX = h.range(-100, 100, 0); var offY = h.range(-100, 100, 0);
    var format = h.select([["image/jpeg", "JPG"], ["image/png", "PNG"]], "image/jpeg");
    var loaded = null, out = h.resultBox();
    function dims() { var p = size.value.split("x"); return [+p[0], +p[1]]; }
    function render() {
      if (!loaded) return;
      var d = dims();
      var c = coverDraw(h, loaded.img, d[0], d[1], +zoom.value / 100, +offX.value / 100, +offY.value / 100);
      if (circleGuide) {
        var x = c.getContext("2d");
        x.strokeStyle = "rgba(255,255,255,0.9)"; x.lineWidth = Math.max(3, d[0] / 200);
        x.setLineDash([18, 12]);
        x.beginPath(); x.arc(d[0] / 2, d[1] / 2, Math.min(d[0], d[1]) / 2 - 6, 0, Math.PI * 2); x.stroke();
        x.setLineDash([]);
      }
      preview(h, out, c, "Preview at exact export size " + d[0] + "×" + d[1] + (circleGuide ? " — dashed circle shows the round crop most platforms apply (guide only, not in the download)." : "."));
    }
    root.append(
      h.fileDrop({ label: "Drop your image here or click to choose", accept: "image/*", onFiles: function (files) {
        return h.loadImage(files[0]).then(function (l) { loaded = l; render(); h.toast("Image loaded: " + l.w + "×" + l.h); });
      } }),
      h.row(h.field("Output size", size), h.field("Format", format)),
      h.row(h.field("Zoom", zoom), h.field("Move ↔", offX), h.field("Move ↕", offY)),
      h.actions(h.btn("Download resized image", function () {
        if (!loaded) throw new Error("Choose an image first.");
        var d = dims();
        var c = coverDraw(h, loaded.img, d[0], d[1], +zoom.value / 100, +offX.value / 100, +offY.value / 100);
        var ext = format.value === "image/png" ? "png" : "jpg";
        return h.canvasBlob(c, format.value, 0.92).then(function (b) {
          h.download(b, h.baseName(loaded.file.name) + "-" + d[0] + "x" + d[1] + "." + ext);
        });
      })),
      out, h.note(noteText));
    [size, zoom, offX, offY].forEach(function (i) { i.addEventListener("input", render); i.addEventListener("change", render); });
  }

  R("instagram-resizer", function (root, h) {
    resizer(root, h, [[1080, 1080, "Square post"], [1080, 1350, "Portrait post (best reach)"], [1080, 566, "Landscape post"],
      [1080, 1920, "Story / Reel cover"], [1080, 608, "Link / ad"]], "1080x1350",
      "Image is centre-cropped to fill the frame (no stretching, no black bars). Use Zoom and Move to frame your subject. Nothing is uploaded.");
  });

  R("profile-picture-resizer", function (root, h) {
    resizer(root, h, [[400, 400, "Standard profile"], [800, 800, "High-res profile"], [1024, 1024, "Extra large"]], "800x800",
      "Keep your face inside the dashed circle — WhatsApp, Instagram, LinkedIn and X all crop profile photos to a circle. The guide circle is not part of the downloaded file.", true);
  });

  /* ---------- OG image ---------- */
  function textTool(root, h, W, H, opts) {
    var title = h.input("text", opts.defaultTitle, "Big headline text");
    var sub = h.input("text", "", "Smaller sub-text (optional)");
    var fontSize = h.range(opts.minFont, opts.maxFont, opts.defaultFont);
    var textColor = h.input("color", "#ffffff");
    var bgColor = h.input("color", opts.defaultBg);
    var align = h.select([["left", "Left"], ["center", "Centre"]], opts.defaultAlign);
    var loaded = null, out = h.resultBox();
    function wrapText(x, text, maxW) {
      var words = text.split(/\s+/).filter(Boolean), lines = [], line = "";
      words.forEach(function (w) {
        var test = line ? line + " " + w : w;
        if (x.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
      });
      if (line) lines.push(line);
      return lines;
    }
    function render() {
      var c = h.canvas(W, H), x = c.getContext("2d");
      if (loaded) {
        var bg = coverDraw(h, loaded.img, W, H, 1, 0, 0);
        x.drawImage(bg, 0, 0);
        x.fillStyle = "rgba(0,0,0,0.45)"; x.fillRect(0, 0, W, H);
      } else {
        var grad = x.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, bgColor.value); grad.addColorStop(1, shade(bgColor.value, -45));
        x.fillStyle = grad; x.fillRect(0, 0, W, H);
      }
      var pad = Math.round(W * 0.07), maxW = W - pad * 2;
      x.fillStyle = textColor.value; x.textAlign = align.value;
      var tx = align.value === "center" ? W / 2 : pad;
      x.font = "bold " + fontSize.value + "px Arial, sans-serif";
      var lines = wrapText(x, title.value || opts.defaultTitle, maxW);
      var lineH = +fontSize.value * 1.15;
      var totalH = lines.length * lineH + (sub.value ? +fontSize.value * 0.65 : 0);
      var y = (H - totalH) / 2 + +fontSize.value * 0.85;
      x.shadowColor = "rgba(0,0,0,0.55)"; x.shadowBlur = 12; x.shadowOffsetY = 3;
      lines.forEach(function (l) { x.fillText(l, tx, y); y += lineH; });
      if (sub.value) {
        x.font = Math.round(+fontSize.value * 0.42) + "px Arial, sans-serif";
        x.globalAlpha = 0.92;
        wrapText(x, sub.value, maxW).forEach(function (l) { x.fillText(l, tx, y + +fontSize.value * 0.25); y += +fontSize.value * 0.55; });
        x.globalAlpha = 1;
      }
      x.shadowBlur = 0; x.shadowOffsetY = 0;
      preview(h, out, c, "Exact size " + W + "×" + H + " px.");
      return c;
    }
    function shade(hex, amt) {
      var n = parseInt(hex.slice(1), 16);
      var r = Math.max(0, Math.min(255, (n >> 16) + amt)), g = Math.max(0, Math.min(255, (n >> 8 & 255) + amt)), b = Math.max(0, Math.min(255, (n & 255) + amt));
      return "#" + ((r << 16) | (g << 8) | b).toString(16).padStart(6, "0");
    }
    root.append(
      h.fileDrop({ label: "Optional: drop a background image", accept: "image/*", onFiles: function (files) {
        return h.loadImage(files[0]).then(function (l) { loaded = l; render(); });
      } }),
      h.field("Headline", title), h.field("Sub-text", sub),
      h.row(h.field("Font size", fontSize), h.field("Text colour", textColor), h.field("Background colour", bgColor), h.field("Alignment", align)),
      h.actions(
        h.btn("Download PNG (" + W + "×" + H + ")", function () {
          return h.canvasBlob(render()).then(function (b) { h.download(b, opts.fileName); });
        }),
        h.btn("Remove background image", function () { loaded = null; render(); }, "ghost")
      ),
      out, h.note(opts.note));
    [title, sub, fontSize, textColor, bgColor, align].forEach(function (i) { i.addEventListener("input", render); i.addEventListener("change", render); });
    render();
  }

  R("og-image-generator", function (root, h) {
    textTool(root, h, 1200, 630, {
      defaultTitle: "Your Headline Here", minFont: 36, maxFont: 120, defaultFont: 72,
      defaultBg: "#4f46e5", defaultAlign: "left", fileName: "og-image-1200x630.png",
      note: "1200×630 is the size Facebook, LinkedIn, X and WhatsApp use for link previews (og:image). Add a background photo or use a colour gradient, then download and reference it in your page's og:image meta tag."
    });
  });

  R("youtube-thumbnail", function (root, h) {
    textTool(root, h, 1280, 720, {
      defaultTitle: "WATCH THIS!", minFont: 48, maxFont: 200, defaultFont: 120,
      defaultBg: "#dc2626", defaultAlign: "center", fileName: "youtube-thumbnail-1280x720.png",
      note: "1280×720 (16:9) is YouTube's recommended thumbnail size. Keep text to 3–5 big words — most viewers see it tiny on a phone. A surprised face on a photo background usually beats plain colour."
    });
  });
})();
