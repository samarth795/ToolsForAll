/* ToolsForAll — Developer tools, batch 2. Browser-only. */
(function () {
  "use strict";
  var R = window.TFA.register;
  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function mono(h, ph, rows) { var t = h.textarea(ph, rows || 9); t.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; t.style.fontSize = "13.5px"; return t; }
  function mkOut(h, rows) { var o = mono(h, "Result will appear here…", rows || 8); o.readOnly = true; return o; }
  function hexToRgb(hex) {
    var m = String(hex).trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(m)) m = m.split("").map(function (c) { return c + c; }).join("");
    if (!/^[0-9a-f]{6}$/i.test(m)) return null;
    return { r: parseInt(m.slice(0, 2), 16), g: parseInt(m.slice(2, 4), 16), b: parseInt(m.slice(4, 6), 16) };
  }
  function rgbToHex(r, g, b) {
    return "#" + [r, g, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"); }).join("").toUpperCase();
  }
  function mix(a, b, t) { return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t }; }
  /* labelled range slider with live value */
  function slider(h, label, min, max, val, unit, step) {
    var r = h.range(min, max, val, step || 1);
    var v = h.el("span", "hint", " " + val + (unit || ""));
    var wrap = h.field(label, r);
    wrap.querySelector("label").appendChild(v);
    r.addEventListener("input", function () { v.textContent = " " + r.value + (unit || ""); });
    return { wrap: wrap, input: r };
  }
  function colorField(h, label, val) {
    var c = h.input("color", val); c.style.height = "44px"; c.style.padding = "4px";
    var t = h.input("text", val.toUpperCase());
    c.addEventListener("input", function () { t.value = c.value.toUpperCase(); });
    t.addEventListener("input", function () { var rgb = hexToRgb(t.value); if (rgb) c.value = rgbToHex(rgb.r, rgb.g, rgb.b).toLowerCase(); });
    return { wrap: h.field(label, h.row(c, t)), color: c, text: t,
      rgb: function () { return hexToRgb(t.value) || hexToRgb(c.value); },
      hex: function () { var rgb = this.rgb(); return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : c.value.toUpperCase(); },
      set: function (hex) { c.value = hex.toLowerCase(); t.value = hex.toUpperCase(); } };
  }
  function rr(x, px, py, w, ht, rad) {
    rad = Math.min(rad, w / 2, ht / 2);
    x.beginPath();
    x.moveTo(px + rad, py); x.arcTo(px + w, py, px + w, py + ht, rad); x.arcTo(px + w, py + ht, px, py + ht, rad);
    x.arcTo(px, py + ht, px, py, rad); x.arcTo(px, py, px + w, py, rad); x.closePath();
  }

  /* ---------------- code-to-image ---------------- */
  R("code-to-image", function (root, h) {
    var sample = "// ToolsForAll — share beautiful code\nfunction greet(name) {\n  const msg = \"Hello, \" + name + \"!\";\n  for (let i = 0; i < 3; i++) {\n    console.log(msg, i * 42);\n  }\n  return true;\n}\n\ngreet(\"World\");";
    var code = mono(h, "Paste your code here…", 11); code.value = sample;
    var title = h.input("text", "untitled.js");
    var theme = h.select([["dark", "Dark"], ["light", "Light"], ["brand", "Brand (indigo gradient)"]], "dark");
    var pad = slider(h, "Padding", 16, 96, 48, "px");
    var rad = slider(h, "Corner radius", 0, 32, 14, "px");
    var fs = slider(h, "Font size", 12, 28, 16, "px");
    var dots = h.checkbox("Window dots", true);
    var nums = h.checkbox("Line numbers", true);
    var prev = h.el("div", "result");
    var THEMES = {
      dark: { outer: ["#312e81", "#0f172a"], win: "#1e1e2e", text: "#e2e8f0", kw: "#c084fc", str: "#86efac", com: "#64748b", num: "#fbbf24", title: "#94a3b8", ln: "#475569" },
      light: { outer: ["#e0e7ff", "#f8fafc"], win: "#ffffff", text: "#1e293b", kw: "#7c3aed", str: "#15803d", com: "#94a3b8", num: "#b45309", title: "#64748b", ln: "#cbd5e1" },
      brand: { outer: ["#4f46e5", "#db2777"], win: "#17122b", text: "#f5f3ff", kw: "#f9a8d4", str: "#6ee7b7", com: "#8b85b8", num: "#fde68a", title: "#c4b5fd", ln: "#5b5480" }
    };
    var TOKEN = /(\/\/.*$|\/\*[\s\S]*?\*\/|#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\b(const|let|var|function|return|if|else|elif|for|while|class|import|from|export|new|await|async|def|print|public|private|static|void|int|float|bool|true|false|null|undefined|None|True|False|this|self|try|catch|throw|switch|case|break|continue|typeof|in|of)\b|\b(\d+(?:\.\d+)?)\b/g;
    function drawLine(x, line, px, py, th, charW) {
      var pos = 0, m; TOKEN.lastIndex = 0;
      function seg(text, color) {
        if (!text) return;
        x.fillStyle = color; x.fillText(text, px + pos * charW, py); pos += text.length;
      }
      while ((m = TOKEN.exec(line)) !== null) {
        if (m.index > pos) seg(line.slice(pos, m.index), th.text);
        seg(m[0], m[1] ? th.com : m[2] ? th.str : m[3] ? th.kw : th.num);
        if (m[0].length === 0) TOKEN.lastIndex++;
      }
      if (pos < line.length) seg(line.slice(pos), th.text);
    }
    function draw() {
      var th = THEMES[theme.value], fontSize = +fs.input.value, padding = +pad.input.value, radius = +rad.input.value;
      var lines = code.value.replace(/\t/g, "  ").split("\n");
      var meas = h.canvas(10, 10).getContext("2d");
      meas.font = fontSize + "px ui-monospace,Menlo,Consolas,monospace";
      var charW = meas.measureText("M").width;
      var maxChars = lines.reduce(function (a, l) { return Math.max(a, l.length); }, 1);
      var lnW = nums.input.checked ? charW * (String(lines.length).length + 2) : 0;
      var codeW = Math.min(maxChars * charW, 2600);
      var lineH = Math.round(fontSize * 1.55);
      var headerH = dots.input.checked || title.value ? 44 : 16;
      var winW = codeW + lnW + 56, winH = headerH + lines.length * lineH + 36;
      var W = winW + padding * 2, H = winH + padding * 2;
      var scale = 2; /* retina-sharp export */
      var c = h.canvas(W * scale, H * scale), x = c.getContext("2d");
      x.scale(scale, scale);
      var g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, th.outer[0]); g.addColorStop(1, th.outer[1]);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      x.save(); x.shadowColor = "rgba(0,0,0,0.35)"; x.shadowBlur = 36; x.shadowOffsetY = 14;
      rr(x, padding, padding, winW, winH, radius); x.fillStyle = th.win; x.fill(); x.restore();
      if (dots.input.checked) {
        ["#ff5f57", "#febc2e", "#28c840"].forEach(function (col, i) {
          x.beginPath(); x.arc(padding + 26 + i * 24, padding + 24, 7, 0, Math.PI * 2); x.fillStyle = col; x.fill();
        });
      }
      if (title.value.trim()) {
        x.fillStyle = th.title; x.font = "13px Arial"; x.textAlign = "center";
        x.fillText(title.value.trim(), padding + winW / 2, padding + 29, winW - 160); x.textAlign = "left";
      }
      x.font = fontSize + "px ui-monospace,Menlo,Consolas,monospace";
      x.textBaseline = "alphabetic";
      lines.forEach(function (line, i) {
        var py = padding + headerH + 14 + i * lineH + fontSize;
        if (nums.input.checked) {
          x.fillStyle = th.ln; x.textAlign = "right";
          x.fillText(String(i + 1), padding + 24 + lnW - charW * 1.4, py); x.textAlign = "left";
        }
        drawLine(x, line, padding + 28 + lnW, py, th, charW);
      });
      c._cssW = W; c._cssH = H;
      return c;
    }
    function update() {
      if (!code.value.trim()) { h.show(prev, "<p class='note'>Paste some code to preview.</p>"); return; }
      var c = draw(); c.style.maxWidth = "100%"; c.style.height = "auto"; c.style.borderRadius = "8px";
      prev.innerHTML = ""; prev.appendChild(c); prev.hidden = false;
    }
    root.append(h.field("Your code", code),
      h.row(h.field("Window title (optional)", title), h.field("Theme", theme)),
      h.row(pad.wrap, rad.wrap, fs.wrap),
      h.row(dots.wrap, nums.wrap),
      h.actions(h.btn("Download PNG (2× retina)", function () {
        if (!code.value.trim()) throw new Error("Paste some code first.");
        return h.canvasBlob(draw()).then(function (b) { h.download(b, "code.png"); });
      })),
      h.note("Syntax tinting is automatic (keywords, strings, comments, numbers). Very long lines are clipped at the window edge — wrap them for best results. Live preview below."), prev);
    on([code, title, theme, pad.input, rad.input, fs.input, dots.input, nums.input], update);
    update();
  });

  /* ---------------- css-glassmorphism ---------------- */
  R("css-glassmorphism", function (root, h) {
    var blur = slider(h, "Blur", 0, 30, 12, "px");
    var op = slider(h, "Glass opacity", 0, 60, 18, "%");
    var bord = slider(h, "Border opacity", 0, 80, 35, "%");
    var rad = slider(h, "Corner radius", 0, 48, 20, "px");
    var BGS = {
      sunset: "linear-gradient(135deg,#f97316,#db2777 55%,#7c3aed)",
      ocean: "linear-gradient(135deg,#0ea5e9,#2563eb 55%,#1e3a8a)",
      forest: "linear-gradient(135deg,#22c55e,#0d9488 55%,#134e4a)",
      grape: "linear-gradient(135deg,#a855f7,#6366f1 55%,#312e81)",
      peach: "linear-gradient(135deg,#fde68a,#fca5a5 55%,#f472b6)"
    };
    var bg = h.select([["sunset", "Sunset"], ["ocean", "Ocean"], ["forest", "Forest"], ["grape", "Grape"], ["peach", "Peach"]], "sunset");
    var prev = h.el("div", "result"); prev.style.padding = "0"; prev.style.overflow = "hidden";
    var out = mkOut(h, 9);
    function css() {
      return ".glass {\n  background: rgba(255, 255, 255, " + (+op.input.value / 100).toFixed(2) + ");\n" +
        "  backdrop-filter: blur(" + blur.input.value + "px);\n  -webkit-backdrop-filter: blur(" + blur.input.value + "px);\n" +
        "  border: 1px solid rgba(255, 255, 255, " + (+bord.input.value / 100).toFixed(2) + ");\n" +
        "  border-radius: " + rad.input.value + "px;\n  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.18);\n}";
    }
    function update() {
      out.value = css();
      prev.innerHTML = "";
      var stage = h.el("div"); stage.style.cssText = "background:" + BGS[bg.value] + ";padding:44px 20px;display:flex;justify-content:center";
      var card = h.el("div");
      card.style.cssText = "background:rgba(255,255,255," + (+op.input.value / 100) + ");backdrop-filter:blur(" + blur.input.value + "px);-webkit-backdrop-filter:blur(" + blur.input.value + "px);" +
        "border:1px solid rgba(255,255,255," + (+bord.input.value / 100) + ");border-radius:" + rad.input.value + "px;box-shadow:0 8px 32px rgba(0,0,0,.18);" +
        "padding:26px 34px;color:#fff;text-align:center;max-width:340px";
      card.innerHTML = "<div style='font-size:22px;font-weight:700'>Glass Card</div><div style='opacity:.9;margin-top:6px'>Frosted-glass effect with backdrop blur. Works best over a colourful background.</div>";
      stage.appendChild(card); prev.appendChild(stage); prev.hidden = false;
    }
    root.append(h.row(blur.wrap, op.wrap), h.row(bord.wrap, rad.wrap), h.field("Background (preview only)", bg),
      prev, h.field("CSS", out),
      h.actions(h.copyBtn(function () { return out.value; }, "Copy CSS")),
      h.note("Apply the .glass class to any element sitting over a photo or gradient. backdrop-filter is supported in all modern browsers."));
    on([blur.input, op.input, bord.input, rad.input, bg], update);
    update();
  });

  /* ---------------- css-clip-path ---------------- */
  R("css-clip-path", function (root, h) {
    var PRESETS = {
      triangle: "polygon(50% 0%, 0% 100%, 100% 100%)",
      hexagon: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)",
      star: "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)",
      arrow: "polygon(0% 20%, 60% 20%, 60% 0%, 100% 50%, 60% 100%, 60% 80%, 0% 80%)",
      circle: "circle(50% at 50% 50%)",
      diamond: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
      custom: null
    };
    var shape = h.select([["triangle", "Triangle"], ["hexagon", "Hexagon"], ["star", "Star"], ["arrow", "Arrow"], ["circle", "Circle"], ["diamond", "Diamond"], ["custom", "Custom polygon…"]], "hexagon");
    var count = h.select([["4", "4 points"], ["5", "5 points"], ["6", "6 points"]], "5");
    var defaults = [[50, 0], [100, 38], [81, 100], [19, 100], [0, 38], [50, 50]];
    var ptsWrap = h.el("div"); var pts = [];
    var prev = h.el("div", "result");
    var out = mkOut(h, 3);
    function buildPoints() {
      ptsWrap.innerHTML = ""; pts = [];
      var n = +count.value;
      for (var i = 0; i < n; i++) {
        var xs = slider(h, "Point " + (i + 1) + " X", 0, 100, defaults[i][0], "%");
        var ys = slider(h, "Point " + (i + 1) + " Y", 0, 100, defaults[i][1], "%");
        pts.push({ x: xs.input, y: ys.input });
        ptsWrap.appendChild(h.row(xs.wrap, ys.wrap));
        on([xs.input, ys.input], update);
      }
    }
    function clip() {
      if (shape.value !== "custom") return PRESETS[shape.value];
      return "polygon(" + pts.map(function (p) { return p.x.value + "% " + p.y.value + "%"; }).join(", ") + ")";
    }
    function update() {
      var isCustom = shape.value === "custom";
      ptsWrap.style.display = isCustom ? "" : "none";
      count.parentNode.style.display = isCustom ? "" : "none";
      var c = clip();
      out.value = "clip-path: " + c + ";";
      prev.innerHTML = "";
      var stage = h.el("div"); stage.style.cssText = "display:flex;justify-content:center;padding:18px;background:repeating-conic-gradient(#e5e7eb 0% 25%,#f8fafc 0% 50%) 0 0/24px 24px;border-radius:8px";
      var box = h.el("div");
      box.style.cssText = "width:min(300px,80vw);height:260px;background:linear-gradient(135deg,#4f46e5,#db2777);clip-path:" + c;
      stage.appendChild(box); prev.appendChild(stage); prev.hidden = false;
    }
    root.append(h.row(h.field("Shape", shape), h.field("Custom points", count)), ptsWrap, prev,
      h.field("CSS", out), h.actions(h.copyBtn(function () { return out.value; }, "Copy CSS")),
      h.note("Percentages are relative to the element's own size, so the shape scales responsively. Works on images, divs and buttons."));
    buildPoints();
    count.addEventListener("change", function () { buildPoints(); update(); });
    shape.addEventListener("change", update);
    update();
  });

  /* ---------------- css-loader-generator ---------------- */
  R("css-loader-generator", function (root, h) {
    var uid = "tfa" + Math.random().toString(36).slice(2, 8);
    var type = h.select([["spinner", "Spinner (border ring)"], ["ring", "Ring (dual arc)"], ["dots", "Bouncing dots"], ["bars", "Equaliser bars"], ["pulse", "Pulse circle"]], "spinner");
    var col = colorField(h, "Colour", "#4f46e5");
    var size = slider(h, "Size", 24, 96, 48, "px");
    var speed = slider(h, "Speed (duration)", 4, 30, 10, "×0.1s");
    var styleEl = h.el("style");
    var prev = h.el("div", "result"); prev.style.textAlign = "center"; prev.style.padding = "34px 12px";
    var out = mkOut(h, 12);
    function gen() {
      var c = col.hex(), s = +size.input.value, d = (+speed.input.value / 10).toFixed(1) + "s", k = uid, html, css;
      if (type.value === "spinner") {
        html = '<div class="' + k + '"></div>';
        css = "." + k + " {\n  width: " + s + "px; height: " + s + "px;\n  border: " + Math.max(3, Math.round(s / 8)) + "px solid " + c + "33;\n  border-top-color: " + c + ";\n  border-radius: 50%;\n  animation: " + k + "-spin " + d + " linear infinite;\n}\n@keyframes " + k + "-spin { to { transform: rotate(360deg); } }";
      } else if (type.value === "ring") {
        html = '<div class="' + k + '"></div>';
        css = "." + k + " {\n  width: " + s + "px; height: " + s + "px;\n  border: " + Math.max(3, Math.round(s / 9)) + "px solid transparent;\n  border-top-color: " + c + ";\n  border-bottom-color: " + c + ";\n  border-radius: 50%;\n  animation: " + k + "-spin " + d + " linear infinite;\n}\n@keyframes " + k + "-spin { to { transform: rotate(360deg); } }";
      } else if (type.value === "dots") {
        var ds = Math.max(8, Math.round(s / 3.4));
        html = '<div class="' + k + '"><span></span><span></span><span></span></div>';
        css = "." + k + " { display: inline-flex; gap: " + Math.round(ds / 1.6) + "px; }\n" +
          "." + k + " span {\n  width: " + ds + "px; height: " + ds + "px;\n  background: " + c + "; border-radius: 50%;\n  animation: " + k + "-bounce " + d + " ease-in-out infinite;\n}\n" +
          "." + k + " span:nth-child(2) { animation-delay: 0.15s; }\n." + k + " span:nth-child(3) { animation-delay: 0.3s; }\n" +
          "@keyframes " + k + "-bounce {\n  0%, 80%, 100% { transform: translateY(0); opacity: .45; }\n  40% { transform: translateY(-" + Math.round(ds * 0.9) + "px); opacity: 1; }\n}";
      } else if (type.value === "bars") {
        var bw = Math.max(5, Math.round(s / 8));
        html = '<div class="' + k + '"><span></span><span></span><span></span><span></span><span></span></div>';
        css = "." + k + " { display: inline-flex; align-items: flex-end; gap: " + Math.round(bw * 0.8) + "px; height: " + s + "px; }\n" +
          "." + k + " span {\n  width: " + bw + "px; height: 100%;\n  background: " + c + "; border-radius: " + Math.round(bw / 2) + "px;\n  transform-origin: bottom;\n  animation: " + k + "-bars " + d + " ease-in-out infinite;\n}\n" +
          [0.1, 0.2, 0.3, 0.4].map(function (dl, i) { return "." + k + " span:nth-child(" + (i + 2) + ") { animation-delay: " + dl + "s; }"; }).join("\n") + "\n" +
          "@keyframes " + k + "-bars {\n  0%, 100% { transform: scaleY(0.25); }\n  50% { transform: scaleY(1); }\n}";
      } else {
        html = '<div class="' + k + '"></div>';
        css = "." + k + " {\n  width: " + s + "px; height: " + s + "px;\n  background: " + c + "; border-radius: 50%;\n  animation: " + k + "-pulse " + d + " ease-in-out infinite;\n}\n" +
          "@keyframes " + k + "-pulse {\n  0%, 100% { transform: scale(0.55); opacity: .45; }\n  50% { transform: scale(1); opacity: 1; }\n}";
      }
      return { html: html, css: css };
    }
    function update() {
      var g = gen();
      styleEl.textContent = g.css;
      prev.innerHTML = g.html;
      prev.firstChild.style.margin = "0 auto";
      prev.hidden = false;
      out.value = "<!-- HTML -->\n" + g.html + "\n\n/* CSS */\n" + g.css;
    }
    root.append(styleEl, h.row(h.field("Loader type", type), col.wrap), h.row(size.wrap, speed.wrap), prev,
      h.field("HTML + CSS", out),
      h.actions(h.copyBtn(function () { return out.value; }, "Copy HTML + CSS")),
      h.note("Pure CSS, no JavaScript or images. Class names are uniquely scoped so they won't clash with your site's styles."));
    on([type, col.color, col.text, size.input, speed.input], update);
    update();
  });

  /* ---------------- color-mixer ---------------- */
  R("color-mixer", function (root, h) {
    var a = colorField(h, "Colour A", "#2563eb");
    var b = colorField(h, "Colour B", "#f59e0b");
    var ratio = slider(h, "Mix ratio (% of colour B)", 0, 100, 50, "%");
    var out = h.resultBox();
    var strip = h.el("div", "result");
    function update() {
      var ra = a.rgb(), rb = b.rgb();
      if (!ra || !rb) { h.show(out, "<p class='note'>Enter valid hex colours like #2563EB.</p>"); strip.hidden = true; return; }
      var m = mix(ra, rb, +ratio.input.value / 100), hex = rgbToHex(m.r, m.g, m.b);
      h.show(out,
        "<div style='display:flex;align-items:center;gap:16px;flex-wrap:wrap'>" +
        "<div style='width:84px;height:84px;border-radius:14px;border:1px solid #ddd;background:" + hex + "'></div>" +
        "<div><div style='font-size:26px;font-weight:700'>" + hex + "</div>" +
        "<div class='note'>rgb(" + Math.round(m.r) + ", " + Math.round(m.g) + ", " + Math.round(m.b) + ") · " +
        (100 - ratio.input.value) + "% A + " + ratio.input.value + "% B</div></div></div>");
      strip.innerHTML = "<p class='note' style='margin-top:0'>Gradient steps — click any step to copy its hex:</p>";
      var rowEl = h.el("div"); rowEl.style.cssText = "display:flex;border-radius:10px;overflow:hidden;border:1px solid #ddd";
      for (var i = 0; i <= 10; i++) {
        (function (i) {
          var s = mix(ra, rb, i / 10), sh = rgbToHex(s.r, s.g, s.b);
          var cell = h.el("button"); cell.type = "button"; cell.title = sh + " — click to copy";
          cell.style.cssText = "flex:1;height:56px;border:0;cursor:pointer;background:" + sh + ";padding:0";
          cell.setAttribute("aria-label", "Copy " + sh);
          cell.addEventListener("click", function () { h.copyText(sh); });
          rowEl.appendChild(cell);
        })(i);
      }
      strip.appendChild(rowEl);
      var labels = h.el("div"); labels.style.cssText = "display:flex;justify-content:space-between;font-size:12px;margin-top:5px";
      labels.innerHTML = "<span>" + h.esc(a.hex()) + "</span><span>" + h.esc(b.hex()) + "</span>";
      strip.appendChild(labels); strip.hidden = false;
    }
    root.append(h.row(a.wrap, b.wrap), ratio.wrap, out, strip,
      h.actions(h.copyBtn(function () {
        var ra = a.rgb(), rb = b.rgb();
        if (!ra || !rb) throw new Error("Enter valid hex colours first.");
        var m = mix(ra, rb, +ratio.input.value / 100);
        return rgbToHex(m.r, m.g, m.b);
      }, "Copy mixed hex"),
      h.btn("Swap colours", function () { var t = a.hex(); a.set(b.hex()); b.set(t); update(); }, "ghost")));
    on([a.color, a.text, b.color, b.text, ratio.input], update);
    update();
  });

  /* ---------------- contrast-checker ---------------- */
  R("contrast-checker", function (root, h) {
    var fg = colorField(h, "Text colour", "#4f46e5");
    var bg = colorField(h, "Background colour", "#ffffff");
    var out = h.resultBox();
    function lum(rgb) {
      function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
      return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b);
    }
    function ratioOf(x, y) {
      var l1 = lum(x), l2 = lum(y);
      if (l1 < l2) { var t = l1; l1 = l2; l2 = t; }
      return (l1 + 0.05) / (l2 + 0.05);
    }
    function adjust(rgb, bgRgb, dir) {
      /* dir -1 darken toward black, +1 lighten toward white; find first passing AA normal */
      for (var i = 1; i <= 40; i++) {
        var t = i / 40, target = dir < 0 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
        var cand = mix(rgb, target, t);
        if (ratioOf(cand, bgRgb) >= 4.5) return rgbToHex(cand.r, cand.g, cand.b);
      }
      return null;
    }
    function badge(ok) { return ok ? "✅ Pass" : "❌ Fail"; }
    function update() {
      var f = fg.rgb(), b = bg.rgb();
      if (!f || !b) { h.show(out, "<p class='note'>Enter valid hex colours like #4F46E5.</p>"); return; }
      var ratio = ratioOf(f, b);
      var html = h.statsRow([["Contrast ratio", ratio.toFixed(2) + " : 1"],
        ["AA normal text (4.5)", badge(ratio >= 4.5)], ["AA large text (3.0)", badge(ratio >= 3)],
        ["AAA normal (7.0)", badge(ratio >= 7)], ["AAA large (4.5)", badge(ratio >= 4.5)]]);
      html += "<div style='margin-top:14px;border:1px solid #ddd;border-radius:12px;padding:20px;background:" + bg.hex() + ";color:" + fg.hex() + "'>" +
        "<div style='font-size:26px;font-weight:700'>Large heading text</div>" +
        "<p style='margin:8px 0 0'>Normal body text at 16px. The quick brown fox jumps over the lazy dog. Readable text needs a ratio of at least 4.5:1 (WCAG AA).</p></div>";
      if (ratio < 4.5) {
        var dark = adjust(f, b, -1), light = adjust(f, b, 1);
        html += "<p class='note'>Suggestions to reach AA (4.5:1) — click to apply to the text colour:</p><div class='actions' id='tfa-contrast-sug'>";
        if (dark) html += "<button type='button' class='btn ghost' data-hex='" + dark + "'><span style='display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;margin-right:6px;background:" + dark + "'></span>Darken to " + dark + "</button>";
        if (light) html += "<button type='button' class='btn ghost' data-hex='" + light + "'><span style='display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;margin-right:6px;background:" + light + "'></span>Lighten to " + light + "</button>";
        html += "</div>";
      } else {
        html += "<p class='note'>✅ This combination passes WCAG AA for normal text" + (ratio >= 7 ? " and AAA too." : ".") + "</p>";
      }
      h.show(out, html);
      Array.prototype.forEach.call(out.querySelectorAll("[data-hex]"), function (btnEl) {
        btnEl.addEventListener("click", function () { fg.set(btnEl.getAttribute("data-hex")); update(); });
      });
    }
    root.append(h.row(fg.wrap, bg.wrap),
      h.actions(h.btn("⇄ Swap colours", function () { var t = fg.hex(); fg.set(bg.hex()); bg.set(t); update(); }, "ghost")),
      out, h.note("WCAG 2.1: AA needs 4.5:1 for normal text and 3:1 for large text (18pt+, or 14pt+ bold). AAA needs 7:1 / 4.5:1."));
    on([fg.color, fg.text, bg.color, bg.text], update);
    update();
  });

  /* ---------------- meta-tag-generator ---------------- */
  R("meta-tag-generator", function (root, h) {
    function fld(label, val, ph) { var i = h.input("text", val, ph); return { wrap: h.field(label, i), input: i }; }
    var title = fld("Page title", "ToolsForAll — 200+ Free Online Tools", "Your page title");
    var descI = h.textarea("Short description shown in search results…", 3);
    descI.value = "Free online tools for everyone: PDF, image, text, developer and office tools that run in your browser. No sign-up, no uploads.";
    var url = fld("Page URL", "https://toolsforall.pages.dev/", "https://example.com/page");
    var img = fld("Social image URL (og:image)", "", "https://example.com/og-image.jpg (1200×630 recommended)");
    var author = fld("Author (optional)", "", "Your name");
    var kw = fld("Keywords (optional, comma separated)", "", "free tools, pdf converter, image tools");
    var tw = fld("Twitter / X handle (optional)", "", "@yourhandle");
    var counts = h.resultBox();
    var out = mkOut(h, 16);
    function attr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
    function guide(n, lo, hi) { return n === 0 ? "— missing" : n < lo ? "⚠️ a bit short" : n > hi ? "⚠️ may get cut off" : "✅ good length"; }
    function update() {
      var t = title.input.value.trim(), d = descI.value.trim(), u = url.input.value.trim(),
          im = img.input.value.trim(), au = author.input.value.trim(), k = kw.input.value.trim(),
          handle = tw.input.value.trim().replace(/^@/, "");
      var lines = [];
      if (t) lines.push("<title>" + attr(t) + "</title>");
      if (d) lines.push('<meta name="description" content="' + attr(d) + '">');
      if (k) lines.push('<meta name="keywords" content="' + attr(k) + '">');
      if (au) lines.push('<meta name="author" content="' + attr(au) + '">');
      if (u) lines.push('<link rel="canonical" href="' + attr(u) + '">');
      lines.push("", "<!-- Open Graph (Facebook, WhatsApp, LinkedIn) -->", '<meta property="og:type" content="website">');
      if (t) lines.push('<meta property="og:title" content="' + attr(t) + '">');
      if (d) lines.push('<meta property="og:description" content="' + attr(d) + '">');
      if (u) lines.push('<meta property="og:url" content="' + attr(u) + '">');
      if (im) lines.push('<meta property="og:image" content="' + attr(im) + '">');
      lines.push("", "<!-- Twitter / X -->",
        '<meta name="twitter:card" content="' + (im ? "summary_large_image" : "summary") + '">');
      if (handle) lines.push('<meta name="twitter:site" content="@' + attr(handle) + '">');
      if (t) lines.push('<meta name="twitter:title" content="' + attr(t) + '">');
      if (d) lines.push('<meta name="twitter:description" content="' + attr(d) + '">');
      if (im) lines.push('<meta name="twitter:image" content="' + attr(im) + '">');
      out.value = lines.join("\n");
      h.show(counts, h.statsRow([
        ["Title", t.length + " chars · " + guide(t.length, 30, 60)],
        ["Description", d.length + " chars · " + guide(d.length, 70, 160)]
      ]) + "<p class='note'>Aim for a 30–60 character title and 70–160 character description so Google doesn't truncate them. og:image works best at 1200×630 px.</p>");
    }
    root.append(title.wrap, h.field("Meta description", descI),
      h.row(url.wrap, img.wrap), h.row(author.wrap, kw.wrap), tw.wrap, counts,
      h.field("Generated tags — paste inside <head>", out),
      h.actions(h.copyBtn(function () { if (!out.value) throw new Error("Fill in a title first."); return out.value; }, "Copy tags"),
        h.btn("Download .html snippet", function () { h.downloadText(out.value, "meta-tags.html", "text/html"); }, "ghost")));
    on([title.input, descI, url.input, img.input, author.input, kw.input, tw.input], update);
    update();
  });

  /* ---------------- json-tree-viewer ---------------- */
  R("json-tree-viewer", function (root, h) {
    var sample = JSON.stringify({ name: "ToolsForAll", tools: 222, free: true, categories: ["Developer", "Office", "PDF"], owner: { name: "Samarth", city: "India" }, rating: 4.9, note: null }, null, 2);
    var inp = mono(h, "Paste JSON here…", 9); inp.value = sample;
    var search = h.input("text", "", "Search keys / values…");
    var stats = h.resultBox();
    var tree = h.el("div", "result");
    tree.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace";
    tree.style.fontSize = "13.5px"; tree.style.overflowX = "auto";
    var parsed = null, hasParsed = false;
    function measure(v, depth, acc) {
      acc.nodes++; acc.maxDepth = Math.max(acc.maxDepth, depth);
      if (v && typeof v === "object") Object.keys(v).forEach(function (k) { measure(v[k], depth + 1, acc); });
    }
    function matches(key, v, q) {
      if (!q) return false;
      if (key != null && String(key).toLowerCase().indexOf(q) >= 0) return true;
      if (v == null || typeof v !== "object") return String(v).toLowerCase().indexOf(q) >= 0;
      return false;
    }
    function subtreeMatches(key, v, q) {
      if (matches(key, v, q)) return true;
      if (v && typeof v === "object") return Object.keys(v).some(function (k) { return subtreeMatches(k, v[k], q); });
      return false;
    }
    function leaf(key, v, q) {
      var span = h.el("span");
      if (key != null) {
        var ks = h.el("span"); ks.textContent = JSON.stringify(String(key)) + ": ";
        ks.style.color = "#7c3aed"; ks.style.fontWeight = "600";
        if (matches(key, null, q)) ks.style.background = "#fde68a";
        span.appendChild(ks);
      }
      var vs = h.el("span");
      vs.textContent = typeof v === "string" ? JSON.stringify(v) : String(v);
      vs.style.color = typeof v === "string" ? "#15803d" : typeof v === "number" ? "#b45309" : "#2563eb";
      if (matches(null, v, q)) vs.style.background = "#fde68a";
      span.appendChild(vs);
      return span;
    }
    function node(key, v, q, depth) {
      var wrap = h.el("div"); wrap.style.marginLeft = depth ? "18px" : "0";
      if (!v || typeof v !== "object") { wrap.appendChild(leaf(key, v, q)); return wrap; }
      var isArr = Array.isArray(v), keys = Object.keys(v);
      var det = h.el("details");
      det.open = q ? subtreeMatches(key, v, q) : depth < 2;
      var sum = h.el("summary"); sum.style.cursor = "pointer";
      if (key != null) {
        var ks = h.el("span"); ks.textContent = JSON.stringify(String(key)) + ": ";
        ks.style.color = "#7c3aed"; ks.style.fontWeight = "600";
        if (matches(key, null, q)) ks.style.background = "#fde68a";
        sum.appendChild(ks);
      }
      var meta = h.el("span"); meta.style.color = "#64748b";
      meta.textContent = isArr ? "[ " + keys.length + " items ]" : "{ " + keys.length + " keys }";
      sum.appendChild(meta);
      det.appendChild(sum);
      var cap = 500;
      keys.slice(0, cap).forEach(function (k) { det.appendChild(node(isArr ? null : k, v[k], q, depth + 1)); });
      if (keys.length > cap) {
        var more = h.el("div", "note", "…and " + (keys.length - cap) + " more (truncated for speed)");
        more.style.marginLeft = "18px"; det.appendChild(more);
      }
      wrap.appendChild(det);
      return wrap;
    }
    function render() {
      if (!hasParsed) return;
      var q = search.value.trim().toLowerCase();
      tree.innerHTML = "";
      tree.appendChild(node(null, parsed, q, 0));
      tree.hidden = false;
    }
    function run() {
      var text = inp.value;
      if (!text.trim()) { hasParsed = false; stats.hidden = true; tree.hidden = true; return; }
      try { parsed = JSON.parse(text); hasParsed = true; }
      catch (e) {
        hasParsed = false; tree.hidden = true;
        var posM = /position (\d+)/i.exec(e.message), extra = "";
        if (posM) {
          var pos = Math.min(+posM[1], text.length);
          var before = text.slice(0, pos);
          extra = " Error near line " + (before.split("\n").length) + ", column " + (pos - before.lastIndexOf("\n")) +
            ": …" + text.slice(Math.max(0, pos - 20), pos + 20).replace(/\n/g, "⏎") + "…";
        }
        h.show(stats, "<p class='note'>⚠️ Invalid JSON: " + h.esc(e.message) + h.esc(extra) + "</p>");
        return;
      }
      var acc = { nodes: 0, maxDepth: 0 }; measure(parsed, 0, acc);
      var type = Array.isArray(parsed) ? "Array" : parsed === null ? "null" : typeof parsed === "object" ? "Object" : typeof parsed;
      h.show(stats, h.statsRow([["Root type", type], ["Total nodes", acc.nodes], ["Max depth", acc.maxDepth + 1],
        ["Size", h.fmtBytes(new Blob([text]).size)]]));
      render();
    }
    var drop = h.fileDrop({ label: "Drop a .json file here or click to choose", accept: ".json,application/json,text/plain",
      onFiles: function (files) {
        return h.readText(files[0]).then(function (t) { inp.value = t; run(); h.toast("Loaded " + files[0].name); });
      } });
    root.append(drop, h.field("JSON input", inp),
      h.row(h.field("Search (highlights + auto-expands matches)", search)),
      h.actions(
        h.btn("Expand all", function () { Array.prototype.forEach.call(tree.querySelectorAll("details"), function (d) { d.open = true; }); }, "ghost"),
        h.btn("Collapse all", function () { Array.prototype.forEach.call(tree.querySelectorAll("details"), function (d) { d.open = false; }); }, "ghost"),
        h.btn("Load sample", function () { inp.value = sample; run(); }, "ghost")),
      stats, tree);
    inp.addEventListener("input", run);
    search.addEventListener("input", render);
    run();
  });
})();
