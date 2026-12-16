/* ToolsForAll — Developer tools. Browser-only. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function mkOut(h, rows) { var o = h.textarea("Result will appear here…", rows || 9); o.readOnly = true; o.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; o.style.fontSize = "13.5px"; return o; }
  function mono(h, ph, rows) { var t = h.textarea(ph, rows || 9); t.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; t.style.fontSize = "13.5px"; return t; }
  function outActions(h, out, name, label) {
    return h.actions(
      h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet."); return out.value; }, label || "Copy result"),
      h.btn("Download", function () { if (!out.value) throw new Error("Nothing to download yet."); h.downloadText(out.value, name || "result.txt"); }, "ghost"));
  }
  function savings(h, box, before, after) {
    var pct = before ? Math.round((1 - after / before) * 100) : 0;
    h.show(box, h.statsRow([["Original size", h.fmtBytes(before)], ["New size", h.fmtBytes(after)], ["Saved", pct + "%"]]));
  }
  function parseJson(t) {
    try { return JSON.parse(t); }
    catch (e) { throw new Error("Invalid JSON: " + e.message); }
  }
  /* colour helpers */
  function hexToRgb(hex) {
    var m = String(hex).trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(m)) m = m.split("").map(function (c) { return c + c; }).join("");
    if (!/^[0-9a-f]{6}$/i.test(m)) return null;
    return { r: parseInt(m.slice(0, 2), 16), g: parseInt(m.slice(2, 4), 16), b: parseInt(m.slice(4, 6), 16) };
  }
  function rgbToHex(r, g, b) {
    return "#" + [r, g, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"); }).join("").toUpperCase();
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, h = 0, s = 0, d = mx - mn;
    if (d) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360; s /= 100; l /= 100;
    if (!s) { var v = Math.round(l * 255); return { r: v, g: v, b: v }; }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    function f(t) { if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
    return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255) };
  }

  /* ---------------- json-formatter ---------------- */
  R("json-formatter", function (root, h) {
    var inp = mono(h, 'Paste JSON here…\n{"name":"Asha","skills":["JS","SQL"],"active":true}', 10), out = mkOut(h, 10), box = h.resultBox();
    var indent = h.select([["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"], ["0", "Minified (one line)"]], "2");
    function run() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      try {
        var v = parseJson(inp.value);
        var sp = indent.value === "tab" ? "\t" : +indent.value;
        out.value = JSON.stringify(v, null, sp);
        var type = Array.isArray(v) ? "Array · " + v.length + " items" : (v === null ? "null" : typeof v === "object" ? "Object · " + Object.keys(v).length + " keys" : typeof v);
        h.show(box, "<p class='note'>✅ Valid JSON — " + h.esc(type) + " · " + h.fmtBytes(new Blob([out.value]).size) + "</p>");
      } catch (e) { out.value = ""; h.show(box, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("JSON input", inp), h.row(h.field("Indentation", indent)),
      h.field("Formatted JSON", out),
      h.actions(h.btn("Format / Validate", run), h.copyBtn(function () { if (!out.value) throw new Error("Format some JSON first."); return out.value; }),
        h.btn("Download .json", function () { if (!out.value) throw new Error("Format some JSON first."); h.downloadText(out.value, "formatted.json", "application/json"); }, "ghost"),
        h.btn("Minify", function () { indent.value = "0"; run(); }, "ghost")),
      box);
    on([inp, indent], run);
  });

  /* ---------------- json-to-csv ---------------- */
  R("json-to-csv", function (root, h) {
    var inp = mono(h, 'Paste a JSON array of objects…\n[{"name":"Asha","city":"Pune","score":91},{"name":"Ravi","city":"Delhi","score":85}]', 9),
        out = mkOut(h, 9), box = h.resultBox();
    function run() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      try {
        var v = parseJson(inp.value);
        if (!Array.isArray(v)) v = [v];
        if (!v.length) throw new Error("The JSON array is empty.");
        var rows;
        if (v.every(function (x) { return Array.isArray(x); })) rows = v;
        else {
          var keys = [];
          v.forEach(function (o) {
            if (o && typeof o === "object" && !Array.isArray(o)) Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
          });
          if (!keys.length) throw new Error("Expected an array of objects, e.g. [{\"name\":\"Asha\"}].");
          rows = [keys].concat(v.map(function (o) {
            return keys.map(function (k) {
              var val = o ? o[k] : "";
              return (val && typeof val === "object") ? JSON.stringify(val) : (val == null ? "" : val);
            });
          }));
        }
        out.value = h.toCsv(rows);
        h.show(box, h.statsRow([["Rows (incl. header)", rows.length], ["Columns", rows[0].length]]));
      } catch (e) { out.value = ""; h.show(box, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("JSON input", inp), h.field("CSV output", out),
      h.actions(h.btn("Convert", run), h.copyBtn(function () { if (!out.value) throw new Error("Convert some JSON first."); return out.value; }, "Copy CSV"),
        h.btn("Download .csv", function () { if (!out.value) throw new Error("Convert some JSON first."); h.downloadText(out.value, "data.csv", "text/csv"); }, "ghost")),
      box);
    inp.addEventListener("input", run);
  });

  /* ---------------- csv-to-json ---------------- */
  R("csv-to-json", function (root, h) {
    var inp = mono(h, "Paste CSV here…\nname,city,score\nAsha,Pune,91\nRavi,Delhi,85", 9), out = mkOut(h, 9), box = h.resultBox();
    var header = h.checkbox("First row is header", true), types = h.checkbox("Convert numbers & booleans", true),
        pretty = h.checkbox("Pretty print", true);
    function conv(v) {
      if (!types.input.checked) return v;
      if (/^-?\d+(\.\d+)?$/.test(v.trim()) && v.trim() !== "") return Number(v);
      if (/^(true|false)$/i.test(v.trim())) return v.trim().toLowerCase() === "true";
      if (/^null$/i.test(v.trim())) return null;
      return v;
    }
    function run() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      var rows = h.parseCsv(inp.value);
      if (!rows.length) { out.value = ""; return; }
      var result;
      if (header.input.checked) {
        var keys = rows[0].map(function (k, i) { return k.trim() || ("column" + (i + 1)); });
        result = rows.slice(1).map(function (r) {
          var o = {}; keys.forEach(function (k, i) { o[k] = conv(r[i] == null ? "" : r[i]); }); return o;
        });
      } else result = rows.map(function (r) { return r.map(conv); });
      out.value = JSON.stringify(result, null, pretty.input.checked ? 2 : 0);
      h.show(box, h.statsRow([["Records", result.length], ["Columns", rows[0].length]]));
    }
    root.append(h.field("CSV input", inp), h.row(header.wrap, types.wrap, pretty.wrap),
      h.field("JSON output", out),
      h.actions(h.btn("Convert", run), h.copyBtn(function () { if (!out.value) throw new Error("Convert some CSV first."); return out.value; }, "Copy JSON"),
        h.btn("Download .json", function () { if (!out.value) throw new Error("Convert some CSV first."); h.downloadText(out.value, "data.json", "application/json"); }, "ghost")),
      box);
    on([inp, header.input, types.input, pretty.input], run);
  });

  /* ---------------- xml-formatter ---------------- */
  R("xml-formatter", function (root, h) {
    var inp = mono(h, 'Paste XML here…\n<users><user id="1"><name>Asha</name><city>Pune</city></user></users>', 10), out = mkOut(h, 10), box = h.resultBox();
    function pretty(node, depth) {
      var pad = "  ".repeat(depth), s = "";
      if (node.nodeType === 9) { /* document */
        Array.prototype.forEach.call(node.childNodes, function (c) { s += pretty(c, depth); });
        return s;
      }
      if (node.nodeType === 7) return pad + "<?" + node.target + " " + node.data + "?>\n";
      if (node.nodeType === 8) return pad + "<!--" + node.data + "-->\n";
      if (node.nodeType === 10) return pad + "<!DOCTYPE " + node.name + ">\n";
      if (node.nodeType === 3 || node.nodeType === 4) return node.data.trim() ? pad + node.data.trim() + "\n" : "";
      if (node.nodeType !== 1) return "";
      var attrs = "";
      Array.prototype.forEach.call(node.attributes, function (a) { attrs += " " + a.name + '="' + a.value.replace(/"/g, "&quot;") + '"'; });
      var kids = Array.prototype.slice.call(node.childNodes).filter(function (c) { return c.nodeType !== 3 || c.data.trim(); });
      if (!kids.length) return pad + "<" + node.tagName + attrs + "/>\n";
      if (kids.length === 1 && (kids[0].nodeType === 3 || kids[0].nodeType === 4))
        return pad + "<" + node.tagName + attrs + ">" + kids[0].data.trim() + "</" + node.tagName + ">\n";
      s = pad + "<" + node.tagName + attrs + ">\n";
      kids.forEach(function (c) { s += pretty(c, depth + 1); });
      return s + pad + "</" + node.tagName + ">\n";
    }
    function parse() {
      var doc = new DOMParser().parseFromString(inp.value, "text/xml");
      var err = doc.querySelector("parsererror");
      if (err) throw new Error("Invalid XML: " + err.textContent.replace(/\s+/g, " ").trim().slice(0, 220));
      return doc;
    }
    function run() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      try { out.value = pretty(parse(), 0).trim(); h.show(box, "<p class='note'>✅ Valid XML</p>"); }
      catch (e) { out.value = ""; h.show(box, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("XML input", inp), h.field("Formatted XML", out),
      h.actions(h.btn("Format / Validate", run),
        h.btn("Minify", function () { parse(); out.value = inp.value.replace(/>\s+</g, "><").trim(); }, "ghost"),
        h.copyBtn(function () { if (!out.value) throw new Error("Format some XML first."); return out.value; }),
        h.btn("Download .xml", function () { if (!out.value) throw new Error("Format some XML first."); h.downloadText(out.value, "formatted.xml", "application/xml"); }, "ghost")),
      box);
    inp.addEventListener("input", run);
  });

  /* ---------------- sql-formatter ---------------- */
  R("sql-formatter", function (root, h) {
    var inp = mono(h, "Paste SQL here…\nselect id, name from users where city='Pune' and age>18 order by name;", 9), out = mkOut(h, 11);
    var upper = h.checkbox("UPPERCASE keywords", true);
    var KEYWORDS = ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET", "INSERT INTO", "VALUES",
      "UPDATE", "SET", "DELETE FROM", "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "LEFT JOIN", "RIGHT JOIN", "INNER JOIN",
      "OUTER JOIN", "FULL JOIN", "CROSS JOIN", "JOIN", "ON", "UNION ALL", "UNION", "AND", "OR", "NOT", "IN", "IS", "NULL",
      "LIKE", "BETWEEN", "EXISTS", "CASE", "WHEN", "THEN", "ELSE", "END", "AS", "DISTINCT", "COUNT", "SUM", "AVG", "MAX", "MIN", "PRIMARY KEY", "REFERENCES", "RETURNING", "WITH"];
    function format(sql) {
      /* protect string literals */
      var strings = [];
      var s = sql.replace(/'(?:[^']|'')*'/g, function (m) { strings.push(m); return "\u0001" + (strings.length - 1) + "\u0002"; });
      s = s.replace(/\s+/g, " ").trim();
      var major = ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "LIMIT", "OFFSET", "INSERT INTO", "VALUES",
        "UPDATE", "SET", "DELETE FROM", "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "LEFT JOIN", "RIGHT JOIN", "INNER JOIN",
        "OUTER JOIN", "FULL JOIN", "CROSS JOIN", "JOIN", "UNION ALL", "UNION", "RETURNING", "WITH"];
      major.forEach(function (k) {
        s = s.replace(new RegExp("\\s*\\b" + k.replace(/ /g, "\\s+") + "\\b\\s*", "gi"), "\n" + k + " ");
      });
      s = s.replace(/\s+\b(AND|OR)\b\s+/gi, "\n  $1 ");
      s = s.replace(/,\s*/g, ",\n  ");
      s = s.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s*;\s*/g, ";\n");
      if (upper.input.checked) {
        KEYWORDS.forEach(function (k) {
          s = s.replace(new RegExp("\\b" + k.replace(/ /g, "\\s+") + "\\b", "gi"), k);
        });
      } else {
        s = s.replace(/^(SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|OFFSET|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN|UNION|WITH)\b/gim,
          function (m) { return m.toLowerCase(); });
      }
      s = s.split("\n").map(function (l) { return l.replace(/\s+$/, ""); }).filter(function (l, i, a) { return l.trim() || (i && a[i - 1].trim()); }).join("\n").trim();
      return s.replace(/\u0001(\d+)\u0002/g, function (m, i) { return strings[+i]; });
    }
    function run() { out.value = inp.value.trim() ? format(inp.value) : ""; }
    root.append(h.field("SQL input", inp), h.row(upper.wrap), h.field("Formatted SQL", out),
      h.actions(h.btn("Format SQL", run), h.copyBtn(function () { if (!out.value) throw new Error("Format some SQL first."); return out.value; }),
        h.btn("Download .sql", function () { if (!out.value) throw new Error("Format some SQL first."); h.downloadText(out.value, "query.sql"); }, "ghost")));
    on([inp, upper.input], run);
  });

  /* ---------------- base64 ---------------- */
  R("base64", function (root, h) {
    var inp = mono(h, "Type or paste text…", 7), out = mkOut(h, 7), box = h.resultBox();
    var mode = h.select([["encode", "Encode → Base64"], ["decode", "Decode Base64 → text"]], "encode");
    var urlSafe = h.checkbox("URL-safe output (- and _ instead of + and /)", false);
    function b64encode(str) {
      var bytes = new TextEncoder().encode(str), bin = "";
      bytes.forEach(function (b) { bin += String.fromCharCode(b); });
      var s = btoa(bin);
      return urlSafe.input.checked ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s;
    }
    function b64decode(str) {
      var s = str.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      var bin = atob(s), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    function run() {
      if (!inp.value) { out.value = ""; box.hidden = true; return; }
      try {
        out.value = mode.value === "encode" ? b64encode(inp.value) : b64decode(inp.value);
        box.hidden = true;
      } catch (e) { out.value = ""; h.show(box, "<p class='note'>⚠️ That doesn't look like valid Base64. Check for missing or extra characters.</p>"); }
    }
    var drop = h.fileDrop({ label: "…or drop any file to encode it as Base64", onFiles: async function (files) {
      var f = files[0], buf = new Uint8Array(await h.readBuffer(f)), bin = "";
      for (var i = 0; i < buf.length; i += 32768) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
      var s = btoa(bin);
      out.value = urlSafe.input.checked ? s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : s;
      h.show(box, h.statsRow([["File", f.name], ["File size", h.fmtBytes(f.size)], ["Base64 length", h.fmtNum(out.value.length, 0) + " chars"]]));
    } });
    root.append(h.row(h.field("Mode", mode)), h.row(urlSafe.wrap),
      h.field("Input", inp), drop, h.field("Result", out),
      h.actions(h.btn("Swap ⇅", function () {
          inp.value = out.value; mode.value = mode.value === "encode" ? "decode" : "encode"; run();
        }, "ghost"),
        h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet."); return out.value; }),
        h.btn("Download result", function () { if (!out.value) throw new Error("Nothing to download yet."); h.downloadText(out.value, "base64.txt"); }, "ghost")),
      box);
    on([inp, mode, urlSafe.input], run);
  });

  /* ---------------- url-encode ---------------- */
  R("url-encode", function (root, h) {
    var inp = mono(h, "Type or paste a URL or text…\ne.g. https://example.com/search?q=hello world&lang=हिंदी", 6), out = mkOut(h, 6), box = h.resultBox();
    var mode = h.select([["encode", "Encode"], ["decode", "Decode"]], "encode");
    var kind = h.select([["component", "Component (encodeURIComponent — for query values)"], ["uri", "Full URL (encodeURI — keeps : / ? & =)"]], "component");
    function run() {
      if (!inp.value) { out.value = ""; box.hidden = true; return; }
      try {
        if (mode.value === "encode") out.value = kind.value === "component" ? encodeURIComponent(inp.value) : encodeURI(inp.value);
        else out.value = kind.value === "component" ? decodeURIComponent(inp.value.replace(/\+/g, " ")) : decodeURI(inp.value);
        box.hidden = true;
      } catch (e) { out.value = ""; h.show(box, "<p class='note'>⚠️ Could not decode — the text contains an invalid % escape sequence.</p>"); }
    }
    root.append(h.row(h.field("Mode", mode), h.field("Type", kind)),
      h.field("Input", inp), h.field("Result", out),
      h.actions(h.btn("Swap ⇅", function () { inp.value = out.value; mode.value = mode.value === "encode" ? "decode" : "encode"; run(); }, "ghost"),
        h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet."); return out.value; })),
      box);
    on([inp, mode, kind], run);
  });

  /* ---------------- jwt-decoder ---------------- */
  R("jwt-decoder", function (root, h) {
    var inp = mono(h, "Paste a JWT (eyJhbGciOi…) — it is decoded locally, never sent anywhere.", 5), box = h.resultBox();
    function b64url(s) {
      s = s.replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      var bin = atob(s), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    function fmtTs(sec) {
      var d = new Date(sec * 1000);
      return d.toLocaleString("en-IN") + " (" + d.toISOString() + ")";
    }
    function run() {
      var t = inp.value.trim().replace(/^Bearer\s+/i, "");
      if (!t) { box.hidden = true; return; }
      var parts = t.split(".");
      if (parts.length !== 3) { h.show(box, "<p class='note'>⚠️ A JWT has 3 parts separated by dots (header.payload.signature). This has " + parts.length + ".</p>"); return; }
      try {
        var header = JSON.parse(b64url(parts[0])), payload = JSON.parse(b64url(parts[1]));
        var rows = [];
        if (header.alg) rows.push(["Algorithm", header.alg]);
        if (header.typ) rows.push(["Type", header.typ]);
        ["iss", "sub", "aud", "jti"].forEach(function (k) { if (payload[k] != null) rows.push([k, String(payload[k])]); });
        if (payload.iat) rows.push(["Issued at (iat)", fmtTs(payload.iat)]);
        if (payload.nbf) rows.push(["Not before (nbf)", fmtTs(payload.nbf)]);
        var status = "";
        if (payload.exp) {
          var exp = payload.exp * 1000, now = Date.now();
          rows.push(["Expires (exp)", fmtTs(payload.exp)]);
          status = exp > now
            ? "<p class='note'>✅ Not expired — expires in " + Math.round((exp - now) / 60000) + " minute(s).</p>"
            : "<p class='note'>⛔ Expired " + Math.round((now - exp) / 60000) + " minute(s) ago.</p>";
        }
        h.show(box, status +
          (rows.length ? h.table(["Claim", "Value"], rows) : "") +
          "<h3 style='margin-top:14px'>Header</h3><pre>" + h.esc(JSON.stringify(header, null, 2)) + "</pre>" +
          "<h3>Payload</h3><pre>" + h.esc(JSON.stringify(payload, null, 2)) + "</pre>" +
          "<p class='note'>Signature is shown for reference only — this tool does not (and cannot, without the secret) verify it. Never share real tokens publicly.</p>" +
          "<pre>" + h.esc(parts[2]) + "</pre>");
      } catch (e) { h.show(box, "<p class='note'>⚠️ Could not decode this token: " + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("JWT token", inp), box);
    inp.addEventListener("input", run);
  });

  /* ---------------- uuid-generator ---------------- */
  R("uuid-generator", function (root, h) {
    var count = h.input("number", 5); count.min = 1; count.max = 1000;
    var upper = h.checkbox("UPPERCASE", false), hyphens = h.checkbox("Include hyphens", true), braces = h.checkbox("Wrap in {braces}", false);
    var out = mkOut(h, 10);
    function uuid() {
      if (crypto.randomUUID) return crypto.randomUUID();
      var b = new Uint8Array(16); crypto.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      var hex = Array.prototype.map.call(b, function (x) { return x.toString(16).padStart(2, "0"); }).join("");
      return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
    }
    function gen() {
      var n = Math.max(1, Math.min(1000, parseInt(count.value, 10) || 1)), list = [];
      for (var i = 0; i < n; i++) {
        var u = uuid();
        if (!hyphens.input.checked) u = u.replace(/-/g, "");
        if (upper.input.checked) u = u.toUpperCase();
        if (braces.input.checked) u = "{" + u + "}";
        list.push(u);
      }
      out.value = list.join("\n");
    }
    root.append(h.row(h.field("How many UUIDs?", count)), h.row(upper.wrap, hyphens.wrap, braces.wrap),
      h.actions(h.btn("Generate new UUIDs", gen)),
      h.field("UUID v4 values", out), outActions(h, out, "uuids.txt", "Copy all"));
    on([count, upper.input, hyphens.input, braces.input], gen); gen();
  });

  /* ---------------- hash-generator ---------------- */
  R("hash-generator", function (root, h) {
    var inp = mono(h, "Type or paste text to hash…", 5), box = h.resultBox();
    var ALGOS = ["SHA-1", "SHA-256", "SHA-384", "SHA-512"];
    function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join(""); }
    async function hashAll(bytes, label) {
      if (!crypto.subtle) throw new Error("Web Crypto is unavailable here — open this page over HTTPS or localhost.");
      var rows = [];
      for (var i = 0; i < ALGOS.length; i++) rows.push([ALGOS[i], hex(await crypto.subtle.digest(ALGOS[i], bytes))]);
      h.show(box, (label ? "<p class='note'>" + h.esc(label) + "</p>" : "") +
        rows.map(function (r) {
          return "<div class='field'><label>" + r[0] + "</label><pre style='margin:0'>" + h.esc(r[1]) + "</pre></div>";
        }).join("") +
        "<p class='note'>Click a hash to copy it. Note: MD5 is not offered — browsers' Web Crypto API does not provide it, and MD5 is unsafe for passwords anyway. For passwords use bcrypt/argon2 on your server.</p>");
      Array.prototype.forEach.call(box.querySelectorAll("pre"), function (pre, idx) {
        pre.style.cursor = "pointer"; pre.title = "Click to copy";
        pre.addEventListener("click", function () { h.copyText(rows[idx][1]); });
      });
    }
    var timer;
    function run() {
      clearTimeout(timer);
      if (!inp.value) { box.hidden = true; return; }
      timer = setTimeout(function () {
        hashAll(new TextEncoder().encode(inp.value)).catch(function (e) { h.toast(e.message, true); });
      }, 200);
    }
    var drop = h.fileDrop({ label: "…or drop a file to hash it", onFiles: async function (files) {
      await hashAll(await h.readBuffer(files[0]), files[0].name + " · " + h.fmtBytes(files[0].size));
    } });
    root.append(h.field("Text to hash", inp), drop, box);
    inp.addEventListener("input", run);
  });

  /* ---------------- regex-tester ---------------- */
  R("regex-tester", function (root, h) {
    var pat = h.input("text", "\\b\\w+@\\w+\\.\\w+\\b", "Regular expression…");
    pat.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace";
    var text = mono(h, "Test text…", 7);
    text.value = "Contact asha@example.com or ravi@test.in for details. Order #12345 shipped on 2026-12-16.";
    var flagDefs = [["g", "g — global (all matches)"], ["i", "i — ignore case"], ["m", "m — multiline ^ $"], ["s", "s — dot matches newline"], ["u", "u — unicode"]];
    var flags = flagDefs.map(function (f) { var c = h.checkbox(f[1], f[0] === "g"); c.flag = f[0]; return c; });
    var box = h.resultBox();
    function run() {
      if (!pat.value) { box.hidden = true; return; }
      var fl = flags.filter(function (f) { return f.input.checked; }).map(function (f) { return f.flag; }).join("");
      var re;
      try { re = new RegExp(pat.value, fl); }
      catch (e) { h.show(box, "<p class='note'>⚠️ Invalid regex: " + h.esc(e.message) + "</p>"); return; }
      var t = text.value, matches = [], m, guard = 0;
      if (fl.indexOf("g") >= 0) {
        while ((m = re.exec(t)) && guard++ < 1000) { matches.push(m); if (m[0] === "") re.lastIndex++; }
      } else { m = re.exec(t); if (m) matches.push(m); }
      /* highlighted preview */
      var html = "", pos = 0;
      matches.forEach(function (mm) {
        html += h.esc(t.slice(pos, mm.index)) + "<mark style='background:#ffe58a;border-radius:3px;padding:0 1px'>" + h.esc(mm[0]) + "</mark>";
        pos = mm.index + mm[0].length;
      });
      html += h.esc(t.slice(pos));
      var rows = matches.slice(0, 100).map(function (mm, i) {
        var groups = [];
        for (var g = 1; g < mm.length; g++) groups.push("$" + g + " = " + (mm[g] == null ? "(none)" : mm[g]));
        if (mm.groups) Object.keys(mm.groups).forEach(function (k) { groups.push(k + " = " + mm.groups[k]); });
        return ["#" + (i + 1), mm[0], String(mm.index), groups.join(" · ") || "—"];
      });
      h.show(box, h.statsRow([["Matches", matches.length], ["Flags", fl || "(none)"]]) +
        "<h3>Highlighted</h3><pre>" + (html || "<span class='note'>No text</span>") + "</pre>" +
        (matches.length ? "<h3>Matches &amp; groups</h3>" + h.table(["#", "Match", "Index", "Capture groups"], rows)
          : "<p class='note'>No matches found.</p>"));
    }
    root.append(h.field("Pattern", pat), h.row.apply(null, flags.map(function (f) { return f.wrap; })),
      h.field("Test text", text), box);
    on([pat, text].concat(flags.map(function (f) { return f.input; })), run); run();
  });

  /* ---------------- hex-rgb ---------------- */
  R("hex-rgb", function (root, h) {
    var picker = h.input("color", "#1a9e6b"); picker.style.height = "52px"; picker.style.padding = "4px";
    var hexIn = h.input("text", "#1A9E6B"), rgbIn = h.input("text", "rgb(26, 158, 107)"), hslIn = h.input("text", "hsl(155, 72%, 36%)");
    var preview = h.el("div"); preview.style.cssText = "height:110px;border-radius:14px;border:1px solid var(--line);margin-bottom:16px";
    var box = h.resultBox(), current = { r: 26, g: 158, b: 107 };
    function render(source) {
      var rgb = current, hsl = rgbToHsl(rgb.r, rgb.g, rgb.b), hex = rgbToHex(rgb.r, rgb.g, rgb.b);
      preview.style.background = hex;
      if (source !== "picker") picker.value = hex.toLowerCase();
      if (source !== "hex") hexIn.value = hex;
      if (source !== "rgb") rgbIn.value = "rgb(" + rgb.r + ", " + rgb.g + ", " + rgb.b + ")";
      if (source !== "hsl") hslIn.value = "hsl(" + hsl.h + ", " + hsl.s + "%, " + hsl.l + "%)";
      var lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
      h.show(box, "<div class='kv'>" +
        "<dt>HEX</dt><dd>" + hex + "</dd><dt>RGB</dt><dd>" + rgb.r + ", " + rgb.g + ", " + rgb.b + "</dd>" +
        "<dt>HSL</dt><dd>" + hsl.h + "°, " + hsl.s + "%, " + hsl.l + "%</dd>" +
        "<dt>CSS</dt><dd>background: " + hex + ";</dd>" +
        "<dt>Text on this colour</dt><dd>" + (lum > 0.6 ? "Use dark text" : "Use white text") + "</dd></div>" +
        "<p class='note' style='margin-top:10px'>Click any value box above to copy it — or use the copy buttons below.</p>");
    }
    picker.addEventListener("input", function () { var c = hexToRgb(picker.value); if (c) { current = c; render("picker"); } });
    hexIn.addEventListener("input", function () { var c = hexToRgb(hexIn.value); if (c) { current = c; render("hex"); } });
    rgbIn.addEventListener("input", function () {
      var m = rgbIn.value.match(/(\d{1,3})\D+(\d{1,3})\D+(\d{1,3})/);
      if (m) { current = { r: Math.min(255, +m[1]), g: Math.min(255, +m[2]), b: Math.min(255, +m[3]) }; render("rgb"); }
    });
    hslIn.addEventListener("input", function () {
      var m = hslIn.value.match(/(\d{1,3})\D+(\d{1,3})\D+(\d{1,3})/);
      if (m) { current = hslToRgb(+m[1], Math.min(100, +m[2]), Math.min(100, +m[3])); render("hsl"); }
    });
    root.append(preview, h.row(h.field("Pick a colour", picker), h.field("HEX", hexIn)),
      h.row(h.field("RGB", rgbIn), h.field("HSL", hslIn)), box,
      h.actions(h.copyBtn(function () { return rgbToHex(current.r, current.g, current.b); }, "Copy HEX"),
        h.copyBtn(function () { return rgbIn.value; }, "Copy RGB"),
        h.copyBtn(function () { return hslIn.value; }, "Copy HSL")));
    render();
  });

  /* ---------------- css-minifier ---------------- */
  R("css-minifier", function (root, h) {
    var inp = mono(h, "Paste CSS here…", 10), out = mkOut(h, 8), box = h.resultBox();
    function minify(css) {
      /* remove comments, respecting strings */
      var s = "", i = 0, q = null;
      while (i < css.length) {
        var c = css[i], n = css[i + 1];
        if (q) { s += c; if (c === "\\") { s += n || ""; i += 2; continue; } if (c === q) q = null; i++; }
        else if (c === '"' || c === "'") { q = c; s += c; i++; }
        else if (c === "/" && n === "*") { var end = css.indexOf("*/", i + 2); i = end < 0 ? css.length : end + 2; }
        else { s += c; i++; }
      }
      return s.replace(/\s+/g, " ")
        .replace(/\s*([{}:;,>+~])\s*/g, "$1")
        .replace(/;}/g, "}")
        .replace(/:\s*0(px|em|rem|%|vh|vw|s|ms)\b/g, ":0")
        .replace(/([:(,])0\.(\d)/g, "$1.$2")
        .trim();
    }
    function run() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      out.value = minify(inp.value);
      savings(h, box, new Blob([inp.value]).size, new Blob([out.value]).size);
    }
    root.append(h.field("CSS input", inp), h.field("Minified CSS", out),
      h.actions(h.btn("Minify CSS", run), h.copyBtn(function () { if (!out.value) throw new Error("Minify some CSS first."); return out.value; }),
        h.btn("Download .css", function () { if (!out.value) throw new Error("Minify some CSS first."); h.downloadText(out.value, "style.min.css", "text/css"); }, "ghost")),
      box, h.note("Basic safe minification: comments and needless whitespace are removed; strings are preserved. Spaces inside calc() are kept because CSS requires them."));
    inp.addEventListener("input", run);
  });

  /* ---------------- js-minifier ---------------- */
  R("js-minifier", function (root, h) {
    var inp = mono(h, "Paste JavaScript here…", 10), out = mkOut(h, 8), box = h.resultBox();
    /* Small tokenizer: keeps strings, template literals and regexes intact. */
    function tokenize(src) {
      var tokens = [], i = 0, prev = null, sawNl = false;
      function push(t) { t.nl = sawNl; sawNl = false; prev = t; tokens.push(t); }
      function isWord(c) { return /[A-Za-z0-9_$]/.test(c); }
      function regexAllowed() {
        if (!prev) return true;
        if (prev.type === "word") return /^(return|typeof|instanceof|in|of|new|delete|void|case|do|else|yield|await)$/.test(prev.value);
        return prev.type === "punct" && prev.value !== ")" && prev.value !== "]" && prev.value !== "}";
      }
      while (i < src.length) {
        var c = src[i], n = src[i + 1] || "";
        if (/\s/.test(c)) { if (c === "\n") sawNl = true; i++; continue; }
        if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
        if (c === "/" && n === "*") { var e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
        if (c === '"' || c === "'") {
          var j = i + 1;
          while (j < src.length && src[j] !== c) { if (src[j] === "\\") j++; j++; }
          push({ type: "string", value: src.slice(i, j + 1) }); i = j + 1; continue;
        }
        if (c === "`") {
          var k = i + 1, depth = 0;
          while (k < src.length) {
            if (src[k] === "\\") { k += 2; continue; }
            if (src[k] === "$" && src[k + 1] === "{") { depth++; k += 2; continue; }
            if (src[k] === "}" && depth > 0) { depth--; k++; continue; }
            if (src[k] === "`" && depth === 0) { k++; break; }
            k++;
          }
          push({ type: "string", value: src.slice(i, k) }); i = k; continue;
        }
        if (c === "/" && regexAllowed()) {
          var r = i + 1, inClass = false, ok = false;
          while (r < src.length && src[r] !== "\n") {
            if (src[r] === "\\") { r += 2; continue; }
            if (src[r] === "[") inClass = true;
            else if (src[r] === "]") inClass = false;
            else if (src[r] === "/" && !inClass) { ok = true; r++; break; }
            r++;
          }
          if (ok) {
            while (r < src.length && /[a-z]/i.test(src[r])) r++;
            push({ type: "string", value: src.slice(i, r) }); i = r; continue;
          }
        }
        if (isWord(c)) {
          var w = i; while (w < src.length && isWord(src[w])) w++;
          push({ type: "word", value: src.slice(i, w) }); i = w; continue;
        }
        var three = src.slice(i, i + 3), two = src.slice(i, i + 2);
        var p = /^(===|!==|\.\.\.|\*\*=|<<=|>>=|&&=|\|\|=|\?\?=)$/.test(three) ? three
          : /^(==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|\*\*|=>|<<|>>|\?\?|\?\.)$/.test(two) ? two : c;
        push({ type: "punct", value: p }); i += p.length;
      }
      return tokens;
    }
    function minify(src) {
      var tokens = tokenize(src), s = "";
      tokens.forEach(function (t, idx) {
        if (idx) {
          var a = tokens[idx - 1].value, b = t.value;
          /* preserve automatic-semicolon cases: return\n x,  a\n ++b */
          if (t.nl && b !== ";" && b !== "}" &&
              (/^(return|throw|break|continue|yield)$/.test(a) ||
               ((b === "++" || b === "--") && (tokens[idx - 1].type === "word" || a === ")" || a === "]")))) s += ";";
          var last = a[a.length - 1], first = b[0];
          if (/[A-Za-z0-9_$]/.test(last) && /[A-Za-z0-9_$]/.test(first)) s += " ";
          else if ((last === "+" && first === "+") || (last === "-" && first === "-")) s += " ";
          else if (last === "/" && (first === "/" || first === "*")) s += " ";
          else if (/[A-Za-z0-9_$]/.test(last) && (first === '"' || first === "'" || first === "`" || first === "/")) s += " ";
        }
        s += t.value;
      });
      return s;
    }
    function run() {
      if (!inp.value.trim()) { out.value = ""; box.hidden = true; return; }
      out.value = minify(inp.value);
      var warn = "";
      try { new Function(out.value); }
      catch (e) { warn = "<p class='note'>⚠️ Heads up: the minified code does not parse as a classic script — modules and top-level return also trigger this (" + h.esc(e.message) + "). This is a basic minifier — check the original for syntax errors or tricky automatic-semicolon cases, and test before shipping.</p>"; }
      savings(h, box, new Blob([inp.value]).size, new Blob([out.value]).size);
      if (warn) box.innerHTML += warn;
    }
    root.append(h.field("JavaScript input", inp), h.field("Minified JavaScript", out),
      h.actions(h.btn("Minify JS", run), h.copyBtn(function () { if (!out.value) throw new Error("Minify some JavaScript first."); return out.value; }),
        h.btn("Download .js", function () { if (!out.value) throw new Error("Minify some JavaScript first."); h.downloadText(out.value, "script.min.js", "text/javascript"); }, "ghost")),
      box, h.note("Basic minifier: comments and whitespace are removed with a small tokenizer that preserves strings, template literals and regexes. It does not rename variables or drop semicolons — always test the output."));
    inp.addEventListener("input", run);
  });

  /* ---------------- html-formatter ---------------- */
  R("html-formatter", function (root, h) {
    var inp = mono(h, 'Paste HTML here…\n<div class="card"><h2>Hello</h2><p>World</p></div>', 10), out = mkOut(h, 12);
    var VOID = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1 };
    var INLINE = { a: 1, abbr: 1, b: 1, bdi: 1, bdo: 1, br: 1, cite: 1, code: 1, data: 1, dfn: 1, em: 1, i: 1, kbd: 1, mark: 1, q: 1, s: 1, samp: 1, small: 1, span: 1, strong: 1, sub: 1, sup: 1, time: 1, u: 1, var: 1, wbr: 1 };
    function format(html) {
      var tokens = html.match(/<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+/gi) || [];
      var lines = [], depth = 0, buf = "";
      function flush() { if (buf.trim()) lines.push("  ".repeat(depth) + buf.trim()); buf = ""; }
      tokens.forEach(function (tok) {
        if (tok[0] !== "<") { buf += tok.replace(/\s+/g, " "); return; }
        var close = /^<\//.test(tok);
        var nameM = tok.match(/^<\/?([a-zA-Z][a-zA-Z0-9-]*)/);
        var name = nameM ? nameM[1].toLowerCase() : "";
        var selfClose = /\/>$/.test(tok) || VOID[name];
        if (INLINE[name] && !/^<!--/.test(tok)) { buf += tok; return; }
        if (close) { flush(); depth = Math.max(0, depth - 1); lines.push("  ".repeat(depth) + tok); }
        else {
          /* keep short text-only elements on one line: handled by buf flush order below */
          flush(); lines.push("  ".repeat(depth) + tok);
          if (!selfClose && name && !/^<!/.test(tok)) depth++;
        }
      });
      flush();
      /* merge <tag> text </tag> triples into one line when short */
      var merged = [];
      for (var i = 0; i < lines.length; i++) {
        if (i + 2 < lines.length && /^<([a-zA-Z][\w-]*)(\s[^>]*)?>$/.test(lines[i].trim()) &&
            !/^</.test(lines[i + 1].trim()) &&
            lines[i + 2].trim() === "</" + lines[i].trim().match(/^<([\w-]+)/)[1] + ">" &&
            lines[i].trim().length + lines[i + 1].trim().length < 90) {
          merged.push(lines[i] + lines[i + 1].trim() + lines[i + 2].trim()); i += 2;
        } else merged.push(lines[i]);
      }
      return merged.join("\n");
    }
    function run() { out.value = inp.value.trim() ? format(inp.value) : ""; }
    root.append(h.field("HTML input", inp), h.field("Formatted HTML", out),
      h.actions(h.btn("Format HTML", run),
        h.btn("Minify", function () {
          if (!inp.value.trim()) throw new Error("Paste some HTML first.");
          out.value = inp.value.replace(/<!--[\s\S]*?-->/g, "").replace(/>\s+</g, "><").replace(/\s{2,}/g, " ").trim();
        }, "ghost"),
        h.copyBtn(function () { if (!out.value) throw new Error("Format some HTML first."); return out.value; }),
        h.btn("Download .html", function () { if (!out.value) throw new Error("Format some HTML first."); h.downloadText(out.value, "formatted.html", "text/html"); }, "ghost")));
    inp.addEventListener("input", run);
  });

  /* ---------------- cron-generator ---------------- */
  R("cron-generator", function (root, h) {
    var FIELDS = [
      { label: "Minute (0–59)", min: 0, max: 59 }, { label: "Hour (0–23)", min: 0, max: 23 },
      { label: "Day of month (1–31)", min: 1, max: 31 }, { label: "Month (1–12)", min: 1, max: 12 },
      { label: "Day of week (0–6, Sun=0)", min: 0, max: 7 }
    ];
    var PRESETS = [["* * * * *", "Every minute"], ["*/5 * * * *", "Every 5 minutes"], ["*/15 * * * *", "Every 15 minutes"],
      ["0 * * * *", "Every hour"], ["0 9 * * *", "Every day at 9:00 AM"], ["0 9 * * 1-5", "Weekdays at 9:00 AM"],
      ["0 0 * * 0", "Every Sunday at midnight"], ["0 0 1 * *", "1st of every month at midnight"],
      ["30 2 * * *", "Every day at 2:30 AM"], ["0 */6 * * *", "Every 6 hours"], ["custom", "Custom (edit fields below)"]];
    var preset = h.select(PRESETS.map(function (p) { return [p[0], p[1]]; }), "0 9 * * 1-5");
    var inputs = FIELDS.map(function () { var i = h.input("text", "*"); i.style.textAlign = "center"; i.style.fontFamily = "ui-monospace,monospace"; return i; });
    var expr = h.input("text", ""); expr.readOnly = true;
    expr.style.cssText = "font-family:ui-monospace,monospace;font-size:20px;font-weight:700;text-align:center";
    var box = h.resultBox();
    var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    var MONTHS = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    function parseField(s, f) {
      s = s.trim();
      if (!s) throw new Error(f.label + " is empty.");
      var vals = {};
      s.split(",").forEach(function (part) {
        var step = 1, range = part;
        if (part.indexOf("/") >= 0) {
          var bits = part.split("/"); range = bits[0]; step = parseInt(bits[1], 10);
          if (!step || step < 1) throw new Error("Bad step in “" + part + "” for " + f.label + ".");
        }
        var lo, hi;
        if (range === "*") { lo = f.min; hi = f.max === 7 ? 6 : f.max; }
        else if (/^\d+-\d+$/.test(range)) { lo = +range.split("-")[0]; hi = +range.split("-")[1]; }
        else if (/^\d+$/.test(range)) { lo = hi = +range; }
        else throw new Error("Cannot understand “" + part + "” in " + f.label + ". Use *, */5, 9, 1-5 or 1,15.");
        if (lo < f.min || hi > f.max || lo > hi) throw new Error("“" + part + "” is out of range for " + f.label + ".");
        for (var v = lo; v <= hi; v += step) vals[v === 7 ? 0 : v] = 1;
      });
      return vals;
    }
    function describe(parts) {
      var min = parts[0], hr = parts[1], dom = parts[2], mon = parts[3], dow = parts[4], out = [];
      function timeStr() {
        if (/^\d+$/.test(min) && /^\d+$/.test(hr)) {
          var H = +hr, ap = H >= 12 ? "PM" : "AM", h12 = H % 12 || 12;
          return "at " + h12 + ":" + String(min).padStart(2, "0") + " " + ap;
        }
        return null;
      }
      if (min === "*" && hr === "*") out.push("Every minute");
      else if (/^\*\/\d+$/.test(min) && hr === "*") out.push("Every " + min.slice(2) + " minutes");
      else if (min === "0" && hr === "*") out.push("Every hour, on the hour");
      else if (/^\d+$/.test(min) && /^\*\/\d+$/.test(hr)) out.push("Every " + hr.slice(2) + " hours at minute " + min);
      else if (timeStr()) out.push(timeStr());
      else out.push("At minute " + min + ", hour " + hr);
      if (dow !== "*") {
        if (dow === "1-5") out.push("Monday to Friday");
        else if (/^\d$/.test(dow)) out.push("on " + DAYS[+dow % 7] + "s");
        else out.push("on day-of-week " + dow);
      }
      if (dom !== "*") out.push("on day " + dom + " of the month");
      if (mon !== "*") out.push(/^\d+$/.test(mon) ? "in " + MONTHS[+mon] : "in month(s) " + mon);
      if (dom === "*" && dow === "*" && mon === "*" && timeStr()) out.push("every day");
      return out.join(", ").replace(/^./, function (c) { return c.toUpperCase(); }) + ".";
    }
    function nextRuns(sets, parts) {
      var runs = [], d = new Date(); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
      var domStar = parts[2] === "*", dowStar = parts[4] === "*";
      for (var i = 0; i < 600000 && runs.length < 5; i++) {
        var domOk = !!sets[2][d.getDate()], dowOk = !!sets[4][d.getDay()];
        var dayOk = domStar && dowStar ? true : domStar ? dowOk : dowStar ? domOk : (domOk || dowOk);
        if (sets[0][d.getMinutes()] && sets[1][d.getHours()] && sets[3][d.getMonth() + 1] && dayOk) runs.push(new Date(d));
        d.setMinutes(d.getMinutes() + 1);
      }
      return runs;
    }
    function run() {
      var parts = inputs.map(function (i) { return i.value.trim() || "*"; });
      expr.value = parts.join(" ");
      try {
        var sets = parts.map(function (p, i) { return parseField(p, FIELDS[i]); });
        var runs = nextRuns(sets, parts);
        h.show(box, "<h3>" + h.esc(describe(parts)) + "</h3>" +
          (runs.length ? "<p class='note'><strong>Next runs</strong> (your local time):</p>" +
            h.table(["#", "Date & time"], runs.map(function (r, i) { return [i + 1, r.toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })]; }))
            : "<p class='note'>No run found in the next year — check the combination (e.g. Feb 31 never happens).</p>"));
      } catch (e) { h.show(box, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>"); }
    }
    preset.addEventListener("change", function () {
      if (preset.value === "custom") return;
      preset.value.split(" ").forEach(function (p, i) { inputs[i].value = p; });
      run();
    });
    inputs.forEach(function (i) { i.addEventListener("input", function () { preset.value = "custom"; run(); }); });
    root.append(h.field("Preset", preset),
      h.row.apply(null, FIELDS.map(function (f, i) { return h.field(f.label, inputs[i]); })),
      h.note("Each field accepts: * (every), */5 (every 5), 9 (specific), 1-5 (range), 1,15 (list)."),
      h.field("Cron expression", expr),
      h.actions(h.copyBtn(function () { return expr.value; }, "Copy expression")), box);
    preset.value.split(" ").forEach(function (p, i) { inputs[i].value = p; });
    run();
  });

  /* ---------------- timestamp-converter ---------------- */
  R("timestamp-converter", function (root, h) {
    var nowBox = h.resultBox(), tsIn = h.input("text", "", "e.g. 1765866600 or 1765866600000"),
        dateIn = h.input("datetime-local", ""), box1 = h.resultBox(), box2 = h.resultBox();
    function rel(d) {
      var diff = Date.now() - d.getTime(), abs = Math.abs(diff), past = diff > 0;
      var units = [[31557600000, "year"], [2592000000, "month"], [86400000, "day"], [3600000, "hour"], [60000, "minute"], [1000, "second"]];
      for (var i = 0; i < units.length; i++) if (abs >= units[i][0]) {
        var n = Math.round(abs / units[i][0]);
        return n + " " + units[i][1] + (n > 1 ? "s" : "") + (past ? " ago" : " from now");
      }
      return "just now";
    }
    function showDate(box, d, extra) {
      h.show(box, "<div class='kv'>" +
        "<dt>Local time</dt><dd>" + h.esc(d.toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })) + "</dd>" +
        "<dt>India (IST)</dt><dd>" + h.esc(d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })) + "</dd>" +
        "<dt>UTC / ISO 8601</dt><dd>" + h.esc(d.toISOString()) + "</dd>" +
        "<dt>Unix seconds</dt><dd>" + Math.floor(d.getTime() / 1000) + "</dd>" +
        "<dt>Unix milliseconds</dt><dd>" + d.getTime() + "</dd>" +
        "<dt>Relative</dt><dd>" + h.esc(rel(d)) + "</dd>" + (extra || "") + "</div>");
    }
    function tick() {
      var d = new Date();
      h.show(nowBox, "<div class='big-display'>" + Math.floor(d.getTime() / 1000) + "</div>" +
        "<p class='note' style='text-align:center'>Current Unix timestamp (seconds) · " + h.esc(d.toLocaleString("en-IN")) + "</p>");
    }
    tick(); var iv = setInterval(function () { if (!document.body.contains(nowBox)) { clearInterval(iv); return; } tick(); }, 1000);
    function fromTs() {
      var v = tsIn.value.trim(); if (!v) { box1.hidden = true; return; }
      if (!/^-?\d+(\.\d+)?$/.test(v)) { h.show(box1, "<p class='note'>⚠️ Enter a numeric timestamp, e.g. 1765866600.</p>"); return; }
      var n = parseFloat(v), ms = Math.abs(n) < 1e12 ? n * 1000 : n;
      var d = new Date(ms);
      if (isNaN(d)) { h.show(box1, "<p class='note'>⚠️ That timestamp is out of range.</p>"); return; }
      showDate(box1, d, "<dt>Interpreted as</dt><dd>" + (Math.abs(n) < 1e12 ? "seconds" : "milliseconds") + "</dd>");
    }
    function fromDate() {
      if (!dateIn.value) { box2.hidden = true; return; }
      var d = new Date(dateIn.value);
      if (isNaN(d)) return;
      showDate(box2, d);
    }
    root.append(h.field("Right now", nowBox),
      h.field("Timestamp → date", tsIn, "Seconds or milliseconds — detected automatically"), box1,
      h.actions(h.btn("Use current timestamp", function () { tsIn.value = Math.floor(Date.now() / 1000); fromTs(); }, "ghost")),
      h.field("Date & time → timestamp", dateIn), box2);
    tsIn.addEventListener("input", fromTs); dateIn.addEventListener("input", fromDate);
  });

  /* ---------------- markdown-to-html ---------------- */
  R("markdown-to-html", function (root, h) {
    var inp = mono(h, "Write Markdown here…", 12), out = mkOut(h, 10), preview = h.resultBox();
    inp.value = "# Hello Markdown\n\nWrite **bold**, *italic*, `code` and [links](https://example.com).\n\n- Bullet one\n- Bullet two\n\n> A quote for good measure.\n\n| Name | City |\n|---|---|\n| Asha | Pune |";
    var ready = null;
    function sanitize(html) {
      var doc = new DOMParser().parseFromString(html, "text/html");
      doc.querySelectorAll("script,iframe,object,embed,link,meta,form").forEach(function (n) { n.remove(); });
      doc.querySelectorAll("*").forEach(function (n) {
        Array.prototype.slice.call(n.attributes).forEach(function (a) {
          if (/^on/i.test(a.name) || ((a.name === "href" || a.name === "src") && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
        });
      });
      return doc.body.innerHTML;
    }
    async function run() {
      if (!ready) ready = h.loadScript(h.CDN.marked);
      await ready;
      var html = sanitize(window.marked.parse(inp.value));
      out.value = html.trim();
      h.show(preview, "<h3>Preview</h3><div>" + html + "</div>");
    }
    var timer;
    root.append(h.field("Markdown", inp), preview, h.field("HTML output", out),
      h.actions(h.copyBtn(function () { if (!out.value) throw new Error("Write some Markdown first."); return out.value; }, "Copy HTML"),
        h.btn("Download .html", function () {
          if (!out.value) throw new Error("Write some Markdown first.");
          h.downloadText("<!DOCTYPE html>\n<html><head><meta charset='utf-8'><title>Document</title></head><body>\n" + out.value + "\n</body></html>", "document.html", "text/html");
        }, "ghost"),
        h.btn("Download .md", function () { h.downloadText(inp.value, "document.md", "text/markdown"); }, "ghost")));
    inp.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(function () { run().catch(function (e) { h.toast(e.message, true); }); }, 250); });
    run().catch(function (e) { h.show(preview, "<p class='note'>⚠️ " + h.esc(e.message) + "</p>"); });
  });

  /* ---------------- color-shades ---------------- */
  R("color-shades", function (root, h) {
    var picker = h.input("color", "#1a9e6b"); picker.style.height = "52px"; picker.style.padding = "4px";
    var hexIn = h.input("text", "#1A9E6B");
    var steps = h.select([["5", "5 steps"], ["7", "7 steps"], ["9", "9 steps"], ["11", "11 steps"]], "7");
    var box = h.resultBox();
    function swatches(list) {
      return "<div class='swatch-grid'>" + list.map(function (c) {
        return "<div class='swatch' data-hex='" + c + "' title='Click to copy'><div class='c' style='background:" + c + "'></div><div class='t'>" + c + "</div></div>";
      }).join("") + "</div>";
    }
    function run() {
      var rgb = hexToRgb(hexIn.value);
      if (!rgb) { h.show(box, "<p class='note'>⚠️ Enter a valid HEX colour like #1A9E6B.</p>"); return; }
      picker.value = rgbToHex(rgb.r, rgb.g, rgb.b).toLowerCase();
      var hsl = rgbToHsl(rgb.r, rgb.g, rgb.b), n = +steps.value, tints = [], shades = [], tones = [], i, f;
      for (i = 1; i <= n; i++) { f = i / (n + 1);
        tints.push(rgbToHex(rgb.r + (255 - rgb.r) * f, rgb.g + (255 - rgb.g) * f, rgb.b + (255 - rgb.b) * f));
        shades.push(rgbToHex(rgb.r * (1 - f), rgb.g * (1 - f), rgb.b * (1 - f)));
        var grey = (rgb.r + rgb.g + rgb.b) / 3;
        tones.push(rgbToHex(rgb.r + (grey - rgb.r) * f, rgb.g + (grey - rgb.g) * f, rgb.b + (grey - rgb.b) * f));
      }
      var palette = [];
      for (i = 0; i < n; i++) { var c = hslToRgb(hsl.h, hsl.s, 12 + (76 * i / (n - 1 || 1))); palette.push(rgbToHex(c.r, c.g, c.b)); }
      h.show(box, "<h3>Base " + rgbToHex(rgb.r, rgb.g, rgb.b) + "</h3>" + swatches([rgbToHex(rgb.r, rgb.g, rgb.b)]) +
        "<h3 style='margin-top:16px'>Tints (add white)</h3>" + swatches(tints) +
        "<h3 style='margin-top:16px'>Shades (add black)</h3>" + swatches(shades) +
        "<h3 style='margin-top:16px'>Tones (add grey)</h3>" + swatches(tones) +
        "<h3 style='margin-top:16px'>Light → dark scale</h3>" + swatches(palette) +
        "<p class='note' style='margin-top:10px'>Click any swatch to copy its HEX code.</p>");
      Array.prototype.forEach.call(box.querySelectorAll(".swatch"), function (s) {
        s.addEventListener("click", function () { h.copyText(s.getAttribute("data-hex")); });
      });
    }
    picker.addEventListener("input", function () { hexIn.value = picker.value.toUpperCase(); run(); });
    root.append(h.row(h.field("Pick a colour", picker), h.field("HEX", hexIn), h.field("Steps", steps)), box);
    on([hexIn, steps], run); run();
  });

  /* ---------------- gradient-generator ---------------- */
  R("gradient-generator", function (root, h) {
    var c1 = h.input("color", "#1a9e6b"), c2 = h.input("color", "#2563eb"), c3 = h.input("color", "#f59e0b");
    [c1, c2, c3].forEach(function (c) { c.style.height = "48px"; c.style.padding = "4px"; });
    var use3 = h.checkbox("Add a third colour", false);
    var type = h.select([["linear", "Linear"], ["radial", "Radial (circle)"], ["conic", "Conic"]], "linear");
    var angle = h.range(0, 360, 90), angleL = h.el("span", "hint", "90°");
    var preview = h.el("div"); preview.style.cssText = "height:190px;border-radius:16px;border:1px solid var(--line);margin-bottom:16px";
    var css = mkOut(h, 3);
    function run() {
      var stops = use3.input.checked ? c1.value + ", " + c3.value + ", " + c2.value : c1.value + ", " + c2.value;
      var g = type.value === "linear" ? "linear-gradient(" + angle.value + "deg, " + stops + ")"
        : type.value === "radial" ? "radial-gradient(circle, " + stops + ")"
        : "conic-gradient(from " + angle.value + "deg, " + stops + ")";
      preview.style.background = g;
      css.value = "background: " + g + ";";
      angleL.textContent = angle.value + "°";
    }
    function randHex() { return "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0"); }
    root.append(preview,
      h.row(h.field("Colour 1", c1), h.field("Colour 2", c2), h.field("Colour 3", c3)),
      h.row(use3.wrap), h.row(h.field("Type", type), h.field("Angle", angle)), angleL,
      h.field("CSS", css),
      h.actions(h.copyBtn(function () { return css.value; }, "Copy CSS"),
        h.btn("🎲 Random colours", function () { c1.value = randHex(); c2.value = randHex(); c3.value = randHex(); run(); }, "ghost")));
    on([c1, c2, c3, use3.input, type, angle], run); run();
  });

  /* ---------------- box-shadow-generator ---------------- */
  R("box-shadow-generator", function (root, h) {
    var stage = h.el("div"); stage.style.cssText = "background:#eef3f7;border:1px solid var(--line);border-radius:16px;padding:56px 20px;display:grid;place-items:center;margin-bottom:16px";
    var demo = h.el("div", null, "Shadow preview");
    demo.style.cssText = "background:#fff;border-radius:14px;padding:34px 44px;font-weight:700";
    stage.appendChild(demo);
    var x = h.range(-50, 50, 0), y = h.range(-50, 50, 10), blur = h.range(0, 100, 24), spread = h.range(-30, 50, 0), opacity = h.range(0, 100, 18);
    var color = h.input("color", "#0f2a3d"); color.style.height = "44px"; color.style.padding = "4px";
    var inset = h.checkbox("Inset (inner shadow)", false);
    var labels = {};
    [["x", x], ["y", y], ["blur", blur], ["spread", spread], ["opacity", opacity]].forEach(function (p) { labels[p[0]] = h.el("span", "hint", ""); });
    var css = mkOut(h, 3);
    function run() {
      var rgb = hexToRgb(color.value) || { r: 0, g: 0, b: 0 };
      var rgba = "rgba(" + rgb.r + ", " + rgb.g + ", " + rgb.b + ", " + (opacity.value / 100).toFixed(2) + ")";
      var val = (inset.input.checked ? "inset " : "") + x.value + "px " + y.value + "px " + blur.value + "px " + spread.value + "px " + rgba;
      demo.style.boxShadow = val;
      css.value = "box-shadow: " + val + ";";
      labels.x.textContent = x.value + "px"; labels.y.textContent = y.value + "px";
      labels.blur.textContent = blur.value + "px"; labels.spread.textContent = spread.value + "px";
      labels.opacity.textContent = opacity.value + "%";
    }
    function preset(px, py, pb, ps, po) { x.value = px; y.value = py; blur.value = pb; spread.value = ps; opacity.value = po; inset.input.checked = false; run(); }
    root.append(stage,
      h.row(h.field("Horizontal offset", x), h.field("Vertical offset", y)),
      h.row(labels.x, labels.y),
      h.row(h.field("Blur radius", blur), h.field("Spread radius", spread)),
      h.row(labels.blur, labels.spread),
      h.row(h.field("Shadow colour", color), h.field("Opacity", opacity)), labels.opacity,
      h.row(inset.wrap), h.field("CSS", css),
      h.actions(h.copyBtn(function () { return css.value; }, "Copy CSS"),
        h.btn("Soft card", function () { preset(0, 10, 24, 0, 18); }, "ghost"),
        h.btn("Floating", function () { preset(0, 24, 48, -12, 28); }, "ghost"),
        h.btn("Hard offset", function () { preset(8, 8, 0, 0, 90); }, "ghost")));
    on([x, y, blur, spread, opacity, color, inset.input], run); run();
  });

  /* ---------------- html-entities ---------------- */
  R("html-entities", function (root, h) {
    var inp = mono(h, 'Type text with special characters…\n<price> ₹500 & "offers" © 2026</price>', 7), out = mkOut(h, 7);
    var mode = h.select([["encode", "Encode → entities"], ["decode", "Decode entities → text"]], "encode");
    var style = h.select([["named", "Named (&amp; &copy; &lt;)"], ["decimal", "Decimal (&#38; &#169;)"], ["hex", "Hexadecimal (&#x26; &#xA9;)"]], "named");
    var NAMED = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;", "\u00A0": "&nbsp;",
      "©": "&copy;", "®": "&reg;", "™": "&trade;", "₹": "&#8377;", "€": "&euro;", "£": "&pound;", "¥": "&yen;",
      "°": "&deg;", "±": "&plusmn;", "×": "&times;", "÷": "&divide;", "–": "&ndash;", "—": "&mdash;",
      "‘": "&lsquo;", "’": "&rsquo;", "“": "&ldquo;", "”": "&rdquo;", "…": "&hellip;", "←": "&larr;", "→": "&rarr;", "✓": "&check;", "★": "&starf;", "♥": "&hearts;" };
    function encode(t) {
      return Array.from(t).map(function (ch) {
        var code = ch.codePointAt(0);
        if (style.value === "decimal") return code > 127 || "&<>\"'".indexOf(ch) >= 0 ? "&#" + code + ";" : ch;
        if (style.value === "hex") return code > 127 || "&<>\"'".indexOf(ch) >= 0 ? "&#x" + code.toString(16).toUpperCase() + ";" : ch;
        if (NAMED[ch]) return NAMED[ch];
        return code > 127 ? "&#" + code + ";" : ch;
      }).join("");
    }
    function decode(t) {
      var ta = document.createElement("textarea"); ta.innerHTML = t; return ta.value;
    }
    function run() { out.value = !inp.value ? "" : mode.value === "encode" ? encode(inp.value) : decode(inp.value); }
    var ref = h.resultBox();
    var common = [["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"], ['"', "&quot;"], ["'", "&apos;"], ["©", "&copy;"],
      ["®", "&reg;"], ["™", "&trade;"], ["₹", "&#8377;"], ["°", "&deg;"], ["—", "&mdash;"], ["–", "&ndash;"],
      ["…", "&hellip;"], ["→", "&rarr;"], ["✓", "&check;"], ["★", "&starf;"], ["non-breaking space", "&nbsp;"]];
    h.show(ref, "<h3>Common entities (click a row to copy)</h3>" + h.table(["Character", "Entity"], common));
    Array.prototype.forEach.call(ref.querySelectorAll("tbody tr"), function (tr, i) {
      tr.style.cursor = "pointer";
      tr.addEventListener("click", function () { h.copyText(common[i][1]); });
    });
    root.append(h.row(h.field("Mode", mode), h.field("Entity style", style)),
      h.field("Input", inp), h.field("Result", out),
      h.actions(h.btn("Swap ⇅", function () { inp.value = out.value; mode.value = mode.value === "encode" ? "decode" : "encode"; run(); }, "ghost"),
        h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet."); return out.value; })),
      ref);
    on([inp, mode, style], run);
  });
})();
