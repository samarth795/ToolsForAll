/* ToolsForAll core: registry of mounts + shared UI helpers. No uploads anywhere. */
(function () {
  "use strict";
  var mounts = {};
  var scriptCache = {};

  var CDN = {
    pdfLib: "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js",
    pdfJs: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
    pdfJsWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
    exifr: "https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/full.umd.js",
    piexif: "https://cdn.jsdelivr.net/npm/piexifjs@1.0.6/piexif.js",
    qrcode: "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js",
    jsbarcode: "https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js",
    heic: "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js",
    xlsx: "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
    jszip: "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
    tesseract: "https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js",
    marked: "https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js",
    pdfLibEnc: "https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js",
    ffmpeg: "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/umd/ffmpeg.min.js",
    ffmpegUtil: "https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/umd/index.min.js",
    gif: "https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.js",
    gifWorker: "https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.worker.js",
    jsqr: "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js",
    zxing: "https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js",
    mammoth: "https://cdn.jsdelivr.net/npm/mammoth@1.9.0/mammoth.browser.min.js"
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function field(label, control, hint) {
    var w = el("div", "field");
    if (label) w.appendChild(el("label", null, esc(label)));
    w.appendChild(control);
    if (hint) w.appendChild(el("div", "hint", esc(hint)));
    return w;
  }
  function input(type, value, placeholder) {
    var i = el("input", "input");
    i.type = type || "text";
    if (value != null) i.value = value;
    if (placeholder) i.placeholder = placeholder;
    return i;
  }
  function textarea(placeholder, rows) {
    var t = el("textarea", "input");
    t.placeholder = placeholder || "";
    t.rows = rows || 8;
    t.spellcheck = false;
    return t;
  }
  function select(options, value) {
    var s = el("select", "input");
    options.forEach(function (o) {
      var opt = el("option", null, esc(o[1]));
      opt.value = o[0];
      if (String(o[0]) === String(value)) opt.selected = true;
      s.appendChild(opt);
    });
    return s;
  }
  function checkbox(label, checked) {
    var w = el("label", "check");
    var i = el("input");
    i.type = "checkbox";
    i.checked = !!checked;
    w.appendChild(i);
    w.appendChild(el("span", null, esc(label)));
    return { wrap: w, input: i };
  }
  function range(min, max, value, step) {
    var r = el("input", "range");
    r.type = "range"; r.min = min; r.max = max; r.value = value; r.step = step || 1;
    return r;
  }
  function btn(label, fn, cls) {
    var b = el("button", "btn " + (cls || "primary"), esc(label));
    b.type = "button";
    b.addEventListener("click", function () {
      try {
        var r = fn();
        if (r && r.catch) r.catch(function (e) { toast(errMsg(e), true); });
      } catch (e) { toast(errMsg(e), true); }
    });
    return b;
  }
  function actions() {
    var w = el("div", "actions");
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) w.appendChild(arguments[i]);
    return w;
  }
  function row() {
    var w = el("div", "row");
    for (var i = 0; i < arguments.length; i++) if (arguments[i]) w.appendChild(arguments[i]);
    return w;
  }
  function resultBox() {
    var d = el("div", "result");
    d.hidden = true;
    return d;
  }
  function show(box, html) { box.innerHTML = html; box.hidden = false; return box; }
  function note(text) { return el("p", "note", esc(text)); }
  function errMsg(e) { return (e && e.message) ? e.message : String(e); }
  var toastTimer;
  function toast(msg, isErr) {
    var t = document.getElementById("toast");
    if (!t) { t = el("div"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg;
    t.className = isErr ? "show err" : "show";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ""; }, 3600);
  }
  function download(blob, name) {
    var a = el("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function downloadText(text, name, type) {
    download(new Blob([text], { type: type || "text/plain;charset=utf-8" }), name);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { toast("Copied to clipboard"); });
    }
    var t = textarea("", 2); t.value = text; document.body.appendChild(t);
    t.select(); document.execCommand("copy"); t.remove(); toast("Copied to clipboard");
    return Promise.resolve();
  }
  function copyBtn(getText, label) {
    return btn(label || "Copy result", function () { return copyText(getText()); }, "ghost");
  }
  function fileDrop(opts) {
    var w = el("div", "drop");
    w.tabIndex = 0;
    w.innerHTML = "<div class='drop-icon'>📁</div><div><strong>" + esc(opts.label || "Drop file here or click to choose") +
      "</strong></div><div class='hint'>Processed in your browser — nothing is uploaded.</div>";
    var inp = el("input");
    inp.type = "file";
    if (opts.accept) inp.accept = opts.accept;
    inp.multiple = !!opts.multiple;
    inp.hidden = true;
    w.appendChild(inp);
    function handle(files) {
      if (!files || !files.length) return;
      try {
        var r = opts.onFiles(Array.prototype.slice.call(files));
        if (r && r.catch) r.catch(function (e) { toast(errMsg(e), true); });
      } catch (e) { toast(errMsg(e), true); }
    }
    w.addEventListener("click", function () { inp.click(); });
    w.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") inp.click(); });
    inp.addEventListener("change", function () { handle(inp.files); inp.value = ""; });
    ["dragenter", "dragover"].forEach(function (ev) {
      w.addEventListener(ev, function (e) { e.preventDefault(); w.classList.add("over"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      w.addEventListener(ev, function (e) { e.preventDefault(); w.classList.remove("over"); });
    });
    w.addEventListener("drop", function (e) { handle(e.dataTransfer.files); });
    return w;
  }
  function loadScript(src) {
    if (scriptCache[src]) return scriptCache[src];
    scriptCache[src] = new Promise(function (resolve, reject) {
      var s = el("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { delete scriptCache[src]; reject(new Error("Could not load library. Check your internet connection and retry.")); };
      document.head.appendChild(s);
    });
    return scriptCache[src];
  }
  function fmtBytes(n) {
    if (n == null || isNaN(n)) return "—";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / 1048576).toFixed(2) + " MB";
  }
  function fmtNum(n, digits) {
    if (n == null || isNaN(n)) return "—";
    return Number(n).toLocaleString("en-IN", {
      minimumFractionDigits: digits || 0, maximumFractionDigits: digits == null ? 2 : digits
    });
  }
  function inr(n) { return "₹" + fmtNum(n, 0); }
  function canvas(w, hgt) {
    var c = el("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(hgt));
    return c;
  }
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url, w: img.naturalWidth, h: img.naturalHeight, file: file }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("Could not read that image. Try JPG, PNG or WebP.")); };
      img.src = url;
    });
  }
  function canvasBlob(c, type, quality) {
    return new Promise(function (resolve, reject) {
      c.toBlob(function (b) { b ? resolve(b) : reject(new Error("Image export failed in this browser.")); },
        type || "image/png", quality);
    });
  }
  function baseName(name) { return String(name || "file").replace(/\.[^.]+$/, ""); }
  function readText(file) { return file.text(); }
  function readBuffer(file) { return file.arrayBuffer(); }
  function busy(btnEl, label) {
    var old = btnEl.textContent;
    btnEl.disabled = true; btnEl.textContent = label || "Working…";
    return function () { btnEl.disabled = false; btnEl.textContent = old; };
  }
  function stat(label, value) {
    return "<div class='stat'><div class='stat-v'>" + esc(value) + "</div><div class='stat-l'>" + esc(label) + "</div></div>";
  }
  function statsRow(pairs) {
    return "<div class='stats'>" + pairs.map(function (p) { return stat(p[0], p[1]); }).join("") + "</div>";
  }
  function table(headers, rows) {
    var h = "<div class='table-wrap'><table><thead><tr>" + headers.map(function (x) { return "<th>" + esc(x) + "</th>"; }).join("") + "</tr></thead><tbody>";
    rows.forEach(function (r) {
      h += "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>";
    });
    return h + "</tbody></table></div>";
  }
  function parseCsv(text) {
    var rows = [], row = [], cur = "", q = false, i, c;
    text = String(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cur); cur = ""; }
      else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
      else cur += c;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || (r[0] || "").trim() !== ""; });
  }
  function toCsv(rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        c = c == null ? "" : String(c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(",");
    }).join("\n");
  }

  var h = {
    esc: esc, el: el, field: field, input: input, textarea: textarea, select: select,
    checkbox: checkbox, range: range, btn: btn, actions: actions, row: row,
    resultBox: resultBox, show: show, note: note, toast: toast, download: download,
    downloadText: downloadText, copyText: copyText, copyBtn: copyBtn, fileDrop: fileDrop,
    loadScript: loadScript, CDN: CDN, fmtBytes: fmtBytes, fmtNum: fmtNum, inr: inr,
    canvas: canvas, loadImage: loadImage, canvasBlob: canvasBlob, baseName: baseName,
    readText: readText, readBuffer: readBuffer, busy: busy, stat: stat, statsRow: statsRow,
    table: table, parseCsv: parseCsv, toCsv: toCsv
  };

  window.TFA = {
    mounts: mounts,
    h: h,
    register: function (slug, fn) { mounts[slug] = fn; },
    mountTool: function (slug, container) {
      var fn = mounts[slug];
      if (!fn) { container.innerHTML = "<p class='note'>This tool failed to load. Please refresh.</p>"; return; }
      container.innerHTML = "";
      try { fn(container, h); }
      catch (e) { container.innerHTML = "<p class='note'>Something went wrong loading this tool: " + esc(errMsg(e)) + "</p>"; }
      try {
        var recent = JSON.parse(localStorage.getItem("tfa-recent") || "[]").filter(function (s) { return s !== slug; });
        recent.unshift(slug);
        localStorage.setItem("tfa-recent", JSON.stringify(recent.slice(0, 8)));
      } catch (e) { /* private mode */ }
    }
  };
})();
