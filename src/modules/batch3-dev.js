/* ToolsForAll — Developer tools, batch 3. Browser-only, no network calls. */
(function () {
  "use strict";
  var R = window.TFA.register;
  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function mono(h, ph, rows) { var t = h.textarea(ph, rows || 10); t.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; t.style.fontSize = "13.5px"; return t; }
  function mkOut(h, rows) { var o = mono(h, "Result will appear here…", rows || 10); o.readOnly = true; return o; }
  function fld(h, label, val, ph, type) { var i = h.input(type || "text", val == null ? "" : val, ph || ""); return { wrap: h.field(label, i), input: i }; }
  /* shared converter shell: input -> convert() -> output, live, with error box */
  function converter(root, h, opts) {
    var inp = mono(h, opts.placeholder, 11); inp.value = opts.sample || "";
    var out = mkOut(h, 11);
    var err = h.resultBox();
    function run() {
      if (!inp.value.trim()) { out.value = ""; err.hidden = true; return; }
      try { out.value = opts.convert(inp.value); err.hidden = true; }
      catch (e) { out.value = ""; h.show(err, "<p class='note' style='color:#b91c1c'>⚠️ " + h.esc(e.message || String(e)) + "</p>"); }
    }
    root.append(h.field(opts.inLabel, inp),
      h.actions(
        h.btn(opts.button, run),
        h.copyBtn(function () { if (!out.value) throw new Error("Nothing to copy yet — fix the input first."); return out.value; }, "Copy result"),
        h.btn("Download " + opts.ext, function () {
          if (!out.value) throw new Error("Nothing to download yet — fix the input first.");
          h.downloadText(out.value, opts.file, opts.mime);
        }, "ghost"),
        h.btn("Clear", function () { inp.value = ""; run(); inp.focus(); }, "ghost")),
      h.field(opts.outLabel, out), err, h.note(opts.note));
    inp.addEventListener("input", run);
    run();
  }

  /* ================= YAML subset parser =================
     Supports: nested maps by indentation, lists (incl. list-of-maps),
     scalars (string/number/bool/null), single/double quoted strings,
     inline flow [a, b] and {a: b}, comments, literal | / folded > blocks,
     --- document start. Anchors/aliases/tags/merge keys -> clear error. */
  function yamlError(msg, line) { return new Error("Line " + line + ": " + msg); }
  function stripComment(s) {
    var sq = false, dq = false, i, c;
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (dq) { if (c === "\\") i++; else if (c === '"') dq = false; }
      else if (sq) { if (c === "'") { if (s[i + 1] === "'") i++; else sq = false; } }
      else if (c === '"') dq = true;
      else if (c === "'") sq = true;
      else if (c === "#" && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).replace(/\s+$/, "");
    }
    return s.replace(/\s+$/, "");
  }
  function parseDoubleQuoted(s, line) {
    var out = "", i = 1, c;
    while (i < s.length) {
      c = s[i];
      if (c === '"') return { value: out, rest: s.slice(i + 1) };
      if (c === "\\") {
        var n = s[i + 1], map = { n: "\n", t: "\t", r: "\r", "0": "\0", "\\": "\\", '"': '"', "/": "/", b: "\b", f: "\f", " ": " " };
        if (n === "u") { var hex = s.slice(i + 2, i + 6); if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw yamlError("bad \\u escape in quoted string.", line); out += String.fromCharCode(parseInt(hex, 16)); i += 6; continue; }
        if (n === "x") { var hx = s.slice(i + 2, i + 4); if (!/^[0-9a-fA-F]{2}$/.test(hx)) throw yamlError("bad \\x escape in quoted string.", line); out += String.fromCharCode(parseInt(hx, 16)); i += 4; continue; }
        if (!(n in map)) throw yamlError("unsupported escape \\" + (n || "") + " in quoted string.", line);
        out += map[n]; i += 2; continue;
      }
      out += c; i++;
    }
    throw yamlError("unterminated double-quoted string (multi-line quoted strings are not supported).", line);
  }
  function parseSingleQuoted(s, line) {
    var out = "", i = 1;
    while (i < s.length) {
      if (s[i] === "'") {
        if (s[i + 1] === "'") { out += "'"; i += 2; continue; }
        return { value: out, rest: s.slice(i + 1) };
      }
      out += s[i]; i++;
    }
    throw yamlError("unterminated single-quoted string (multi-line quoted strings are not supported).", line);
  }
  function typedScalar(s, line) {
    if (s === "" || s === "~" || /^(null|Null|NULL)$/.test(s)) return null;
    if (/^(true|True|TRUE|yes|Yes|YES|on|On|ON)$/.test(s)) return true;
    if (/^(false|False|FALSE|no|No|NO|off|Off|OFF)$/.test(s)) return false;
    if (/^[+-]?(\d[\d_]*)$/.test(s)) return parseInt(s.replace(/_/g, ""), 10);
    if (/^0x[0-9a-fA-F_]+$/.test(s)) return parseInt(s.replace(/_/g, ""), 16);
    if (/^0o[0-7_]+$/.test(s)) return parseInt(s.slice(2).replace(/_/g, ""), 8);
    if (/^[+-]?(\d[\d_]*)?\.\d+([eE][+-]?\d+)?$/.test(s) || /^[+-]?\d[\d_]*(\.\d*)?[eE][+-]?\d+$/.test(s)) return parseFloat(s.replace(/_/g, ""));
    if (/^(\.inf|\.Inf|\.INF)$/.test(s)) return Infinity;
    if (/^-(\.inf|\.Inf|\.INF)$/.test(s)) return -Infinity;
    if (/^(\.nan|\.NaN|\.NAN)$/.test(s)) return NaN;
    if (/^(&|\*|!)/.test(s)) throw yamlError("anchors (&name), aliases (*name) and tags (!tag) are not supported by this converter.", line);
    return s;
  }
  /* flow values: [a, b], {k: v}, quoted, plain */
  function parseFlow(s, line) {
    var pos = 0;
    function skip() { while (pos < s.length && /\s/.test(s[pos])) pos++; }
    function value() {
      skip();
      var c = s[pos];
      if (c === "[") {
        pos++; var arr = []; skip();
        if (s[pos] === "]") { pos++; return arr; }
        while (true) {
          arr.push(value()); skip();
          if (s[pos] === ",") { pos++; continue; }
          if (s[pos] === "]") { pos++; return arr; }
          throw yamlError("expected ',' or ']' in inline list.", line);
        }
      }
      if (c === "{") {
        pos++; var obj = {}; skip();
        if (s[pos] === "}") { pos++; return obj; }
        while (true) {
          skip();
          var k;
          if (s[pos] === '"') { var dq = parseDoubleQuoted(s.slice(pos), line); k = dq.value; pos += s.length - pos - dq.rest.length; }
          else if (s[pos] === "'") { var sq2 = parseSingleQuoted(s.slice(pos), line); k = sq2.value; pos += s.length - pos - sq2.rest.length; }
          else {
            var start = pos;
            while (pos < s.length && s[pos] !== ":" && s[pos] !== "," && s[pos] !== "}") pos++;
            k = s.slice(start, pos).trim();
            if (!k) throw yamlError("missing key in inline map {…}.", line);
            if (k === "<<") throw yamlError("merge keys (<<) are not supported by this converter.", line);
          }
          skip();
          if (s[pos] !== ":") throw yamlError("expected ':' after key '" + k + "' in inline map.", line);
          pos++;
          obj[k] = value(); skip();
          if (s[pos] === ",") { pos++; continue; }
          if (s[pos] === "}") { pos++; return obj; }
          throw yamlError("expected ',' or '}' in inline map.", line);
        }
      }
      if (c === '"') { var d = parseDoubleQuoted(s.slice(pos), line); pos += s.length - pos - d.rest.length; return d.value; }
      if (c === "'") { var q = parseSingleQuoted(s.slice(pos), line); pos += s.length - pos - q.rest.length; return q.value; }
      var st = pos;
      while (pos < s.length && s[pos] !== "," && s[pos] !== "]" && s[pos] !== "}") pos++;
      var plain = s.slice(st, pos).trim();
      if (plain === "") throw yamlError("missing value in inline collection.", line);
      return typedScalar(plain, line);
    }
    var v = value(); skip();
    if (pos < s.length) throw yamlError("unexpected '" + s.slice(pos) + "' after value.", line);
    return v;
  }
  function parseInlineValue(s, line) {
    s = s.trim();
    if (s === "") return null;
    if (/^(&|\*|!)/.test(s)) throw yamlError("anchors (&name), aliases (*name) and tags (!tag) are not supported by this converter.", line);
    if (s[0] === "[" || s[0] === "{") return parseFlow(s, line);
    if (s[0] === '"') { var d = parseDoubleQuoted(s, line); if (d.rest.trim()) throw yamlError("unexpected text after quoted string: '" + d.rest.trim() + "'.", line); return d.value; }
    if (s[0] === "'") { var q = parseSingleQuoted(s, line); if (q.rest.trim()) throw yamlError("unexpected text after quoted string: '" + q.rest.trim() + "'.", line); return q.value; }
    if (/:\s/.test(s) || /:$/.test(s)) throw yamlError("plain value '" + s + "' contains a colon — wrap it in quotes, e.g. \"" + s + "\".", line);
    return typedScalar(s, line);
  }
  /* index of ": " / trailing ":" that splits key from value, or -1 */
  function keyColon(s) {
    if (s[0] === "[" || s[0] === "{") return -1;
    var sq = false, dq = false, depth = 0, i, c;
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (dq) { if (c === "\\") i++; else if (c === '"') dq = false; continue; }
      if (sq) { if (c === "'") sq = false; continue; }
      if (c === '"') dq = true;
      else if (c === "'") sq = true;
      else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (c === ":" && depth === 0 && (i === s.length - 1 || /\s/.test(s[i + 1]))) return i;
    }
    return -1;
  }
  function parseKey(s, line) {
    s = s.trim();
    if (s === "<<") throw yamlError("merge keys (<<) are not supported by this converter.", line);
    if (s[0] === '"') { var d = parseDoubleQuoted(s, line); if (d.rest.trim()) throw yamlError("bad quoted key.", line); return d.value; }
    if (s[0] === "'") { var q = parseSingleQuoted(s, line); if (q.rest.trim()) throw yamlError("bad quoted key.", line); return q.value; }
    if (/^(&|\*|!|\?)/.test(s)) throw yamlError("complex keys, anchors and tags are not supported by this converter.", line);
    if (!s) throw yamlError("missing key before ':'.", line);
    return s;
  }
  function isListItem(content) { return content === "-" || content.indexOf("- ") === 0; }
  function parseYaml(text) {
    var rawLines = String(text).replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
    var lines = []; /* significant lines: {indent, content, no} ; raw kept for block scalars */
    rawLines.forEach(function (raw, idx) {
      if (/^\t/.test(raw) || /^ +\t/.test(raw)) throw yamlError("tabs cannot be used for indentation in YAML — use spaces.", idx + 1);
      var noComment = stripComment(raw);
      if (noComment.trim() === "") return;
      var indent = noComment.length - noComment.replace(/^ +/, "").length;
      lines.push({ indent: indent, content: noComment.slice(indent), no: idx + 1, rawIdx: idx });
    });
    if (!lines.length) throw new Error("Paste some YAML first.");
    if (lines[0].content === "---") lines.shift();
    else if (/^%/.test(lines[0].content)) throw yamlError("YAML directives (%YAML …) are not supported by this converter.", lines[0].no);
    if (lines.length && lines[lines.length - 1].content === "...") lines.pop();
    if (!lines.length) throw new Error("Paste some YAML first.");
    lines.forEach(function (l) {
      if (l.content === "---") throw yamlError("multiple YAML documents (---) are not supported — convert one document at a time.", l.no);
    });

    function blockScalar(header, keyLine, parentIndent, nextIdx) {
      /* header like |, >, |-, >+, |2 … ; consume raw lines after nextIdx's line */
      var m = /^([|>])([+-]?)(\d?)\s*$/.exec(header);
      if (!m) throw yamlError("unsupported block scalar header '" + header + "'.", keyLine.no);
      var folded = m[1] === ">", chomp = m[2];
      var startRaw = keyLine.rawIdx + 1, collected = [], blockIndent = m[3] ? parentIndent + parseInt(m[3], 10) : null;
      var i = startRaw;
      for (; i < rawLines.length; i++) {
        var raw = rawLines[i];
        if (raw.trim() === "") { collected.push(""); continue; }
        var ind = raw.length - raw.replace(/^ +/, "").length;
        if (blockIndent === null) {
          if (ind <= parentIndent) break;
          blockIndent = ind;
        }
        if (ind < blockIndent) break;
        collected.push(raw.slice(blockIndent));
      }
      /* drop trailing blank lines collected past the block */
      while (collected.length && collected[collected.length - 1] === "") collected.pop();
      var consumedUntilRaw = i; /* first raw line not in block */
      var body;
      if (folded) {
        body = "";
        collected.forEach(function (line, idx) {
          if (line === "") body += "\n";
          else if (idx > 0 && collected[idx - 1] !== "") body += " " + line;
          else body += line;
        });
      } else body = collected.join("\n");
      if (chomp !== "-" && body !== "") body += "\n";
      /* advance significant-line index past lines inside the block */
      var j = nextIdx;
      while (j < lines.length && lines[j].rawIdx < consumedUntilRaw) j++;
      return { value: body, next: j };
    }

    function parseBlock(i, indent) {
      var first = lines[i];
      if (isListItem(first.content)) return parseList(i, indent);
      if (keyColon(first.content) >= 0) return parseMap(i, indent);
      /* plain / quoted / flow scalar, possibly folded over deeper lines */
      var val = parseInlineValue(first.content, first.no);
      i++;
      if (typeof val === "string" && first.content[0] !== '"' && first.content[0] !== "'") {
        while (i < lines.length && lines[i].indent > indent) { val += " " + lines[i].content.trim(); i++; }
      } else if (i < lines.length && lines[i].indent > indent) {
        throw yamlError("unexpected indentation after a scalar value.", lines[i].no);
      }
      return { value: val, next: i };
    }
    function parseMap(i, indent) {
      var obj = {};
      while (i < lines.length) {
        var l = lines[i];
        if (l.indent < indent) break;
        if (l.indent > indent) throw yamlError("unexpected indentation — check the spaces before '" + l.content + "'.", l.no);
        if (isListItem(l.content)) break;
        var ci = keyColon(l.content);
        if (ci < 0) throw yamlError("expected 'key: value' but found '" + l.content + "'.", l.no);
        var key = parseKey(l.content.slice(0, ci), l.no);
        var rest = l.content.slice(ci + 1).trim();
        i++;
        if (rest === "") {
          if (i < lines.length && lines[i].indent > indent) {
            var sub = parseBlock(i, lines[i].indent); obj[key] = sub.value; i = sub.next;
          } else if (i < lines.length && lines[i].indent === indent && isListItem(lines[i].content)) {
            var lst = parseList(i, indent); obj[key] = lst.value; i = lst.next;
          } else obj[key] = null;
        } else if (/^[|>]/.test(rest)) {
          var bs = blockScalar(rest, l, indent, i); obj[key] = bs.value; i = bs.next;
        } else {
          obj[key] = parseInlineValue(rest, l.no);
          if (typeof obj[key] === "string" && rest[0] !== '"' && rest[0] !== "'" && rest[0] !== "[" && rest[0] !== "{") {
            while (i < lines.length && lines[i].indent > indent) { obj[key] += " " + lines[i].content.trim(); i++; }
          } else if (i < lines.length && lines[i].indent > indent) {
            throw yamlError("unexpected indentation after value of '" + key + "'.", lines[i].no);
          }
        }
      }
      return { value: obj, next: i };
    }
    function parseList(i, indent) {
      var arr = [];
      while (i < lines.length) {
        var l = lines[i];
        if (l.indent < indent) break;
        if (l.indent > indent) throw yamlError("unexpected indentation in list — check the spaces before '" + l.content + "'.", l.no);
        if (!isListItem(l.content)) break;
        var rest = l.content === "-" ? "" : l.content.slice(2);
        var extraSpaces = rest.length - rest.replace(/^ +/, "").length;
        rest = rest.trim();
        var virtual = indent + 2 + extraSpaces;
        if (rest === "") {
          i++;
          if (i < lines.length && lines[i].indent > indent) {
            var sub = parseBlock(i, lines[i].indent); arr.push(sub.value); i = sub.next;
          } else arr.push(null);
        } else if (/^[|>]/.test(rest)) {
          var bs = blockScalar(rest, l, indent, i + 1); arr.push(bs.value); i = bs.next;
        } else if (keyColon(rest) >= 0 || isListItem(rest)) {
          /* rewrite "- key: v" as a line at the virtual indent, then parse that block */
          lines[i] = { indent: virtual, content: rest, no: l.no, rawIdx: l.rawIdx };
          var blk = parseBlock(i, virtual); arr.push(blk.value); i = blk.next;
        } else {
          arr.push(parseInlineValue(rest, l.no));
          i++;
          if (typeof arr[arr.length - 1] === "string" && rest[0] !== '"' && rest[0] !== "'") {
            while (i < lines.length && lines[i].indent > indent) { arr[arr.length - 1] += " " + lines[i].content.trim(); i++; }
          } else if (i < lines.length && lines[i].indent > indent) {
            throw yamlError("unexpected indentation after list item.", lines[i].no);
          }
        }
      }
      return { value: arr, next: i };
    }
    var result = parseBlock(0, lines[0].indent);
    if (result.next < lines.length) {
      throw yamlError("could not parse '" + lines[result.next].content + "' — check indentation (use consistent spaces).", lines[result.next].no);
    }
    return result.value;
  }

  /* ================= JSON -> YAML emitter ================= */
  function yamlScalar(v) {
    if (v === null || v === undefined) return "null";
    if (typeof v === "boolean" || typeof v === "number") return String(v);
    var s = String(v);
    var needsQuote = s === "" || s !== s.trim() || /[\n\r\t]/.test(s) ||
      /^(true|false|null|yes|no|on|off|~)$/i.test(s) ||
      /^[+-]?(\d|\.\d)/.test(s) && !isNaN(Number(s)) ||
      /^\d{4}-\d{2}-\d{2}/.test(s) ||
      /^[-?:,[\]{}#&*!|>'"%@`]/.test(s) || /:\s/.test(s) || /:$/.test(s) || /\s#/.test(s) ||
      /[\[\]{},]/.test(s);
    return needsQuote ? JSON.stringify(s) : s;
  }
  function isPlainObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function emitYaml(v, indent) {
    var pad = new Array(indent + 1).join("  "), lines = [], i, keys;
    if (Array.isArray(v)) {
      if (!v.length) return [pad + "[]"];
      v.forEach(function (item) {
        if (isPlainObj(item) && Object.keys(item).length) {
          var sub = emitYaml(item, indent + 1);
          sub[0] = pad + "- " + sub[0].slice((indent + 1) * 2);
          lines = lines.concat(sub);
        } else if (Array.isArray(item) && item.length) {
          var sub2 = emitYaml(item, indent + 1);
          sub2[0] = pad + "- " + sub2[0].slice((indent + 1) * 2);
          lines = lines.concat(sub2);
        } else if (isPlainObj(item)) lines.push(pad + "- {}");
        else if (Array.isArray(item)) lines.push(pad + "- []");
        else lines.push(pad + "- " + yamlScalar(item));
      });
      return lines;
    }
    if (isPlainObj(v)) {
      keys = Object.keys(v);
      if (!keys.length) return [pad + "{}"];
      keys.forEach(function (k) {
        var val = v[k], key = yamlScalar(k);
        if (Array.isArray(val) && val.length) {
          lines.push(pad + key + ":");
          lines = lines.concat(emitYaml(val, indent + 1));
        } else if (isPlainObj(val) && Object.keys(val).length) {
          lines.push(pad + key + ":");
          lines = lines.concat(emitYaml(val, indent + 1));
        } else if (Array.isArray(val)) lines.push(pad + key + ": []");
        else if (isPlainObj(val)) lines.push(pad + key + ": {}");
        else lines.push(pad + key + ": " + yamlScalar(val));
      });
      return lines;
    }
    return [pad + yamlScalar(v)];
  }

  /* ---------------- yaml-to-json ---------------- */
  R("yaml-to-json", function (root, h) {
    converter(root, h, {
      inLabel: "YAML input", outLabel: "JSON output", button: "Convert to JSON",
      placeholder: "Paste YAML here…", ext: ".json", file: "converted.json", mime: "application/json;charset=utf-8",
      sample: "name: ToolsForAll\nfree: true\ntools: 222\ntags: [pdf, image, dev]\nowner:\n  name: Samarth\n  city: Pune\nfeatures:\n  - name: No uploads\n    detail: Files stay in your browser\n  - name: Fast\n    detail: Works on mobile\nnotes: null",
      note: "Supports nested maps, lists, list-of-maps, quoted strings, inline [a, b] / {a: b}, comments and | / > block text. Anchors (&a), aliases (*a), tags and merge keys (<<) are not supported and will show a clear error with the line number. yes/no/on/off become true/false; dates stay as strings.",
      convert: function (text) { return JSON.stringify(parseYaml(text), null, 2); }
    });
  });

  /* ---------------- json-to-yaml ---------------- */
  R("json-to-yaml", function (root, h) {
    converter(root, h, {
      inLabel: "JSON input", outLabel: "YAML output", button: "Convert to YAML",
      placeholder: "Paste JSON here…", ext: ".yaml", file: "converted.yaml", mime: "text/yaml;charset=utf-8",
      sample: "{\n  \"name\": \"ToolsForAll\",\n  \"free\": true,\n  \"tools\": 222,\n  \"tags\": [\"pdf\", \"image\", \"dev\"],\n  \"owner\": { \"name\": \"Samarth\", \"city\": \"Pune\" },\n  \"features\": [\n    { \"name\": \"No uploads\", \"detail\": \"Files stay in your browser\" },\n    { \"name\": \"Fast\", \"detail\": \"Works on mobile\" }\n  ],\n  \"notes\": null\n}",
      note: "Strings are quoted only when YAML would otherwise misread them (for example \"yes\", \"123\" or text containing a colon). Nested objects and lists are indented with 2 spaces.",
      convert: function (text) {
        var v;
        try { v = JSON.parse(text); }
        catch (e) { throw new Error("Invalid JSON: " + e.message + " — check for trailing commas, single quotes or unquoted keys."); }
        return emitYaml(v, 0).join("\n") + "\n";
      }
    });
  });

  /* ---------------- xml-to-json ---------------- */
  function xmlNode(node) {
    var obj = {}, hasAttrs = false, i, child;
    if (node.attributes) {
      for (i = 0; i < node.attributes.length; i++) {
        obj["@" + node.attributes[i].name] = node.attributes[i].value; hasAttrs = true;
      }
    }
    var textParts = [], hasChildren = false;
    for (i = 0; i < node.childNodes.length; i++) {
      child = node.childNodes[i];
      if (child.nodeType === 1) {
        hasChildren = true;
        var val = xmlNode(child);
        if (Object.prototype.hasOwnProperty.call(obj, child.nodeName)) {
          if (!Array.isArray(obj[child.nodeName])) obj[child.nodeName] = [obj[child.nodeName]];
          obj[child.nodeName].push(val);
        } else obj[child.nodeName] = val;
      } else if (child.nodeType === 3 || child.nodeType === 4) {
        if (child.nodeValue.trim() !== "") textParts.push(child.nodeValue.trim());
      }
      /* comments and processing instructions are ignored */
    }
    var text = textParts.join(" ");
    if (!hasAttrs && !hasChildren) return text === "" ? null : text;
    if (text !== "") obj["#text"] = text;
    return obj;
  }
  R("xml-to-json", function (root, h) {
    converter(root, h, {
      inLabel: "XML input", outLabel: "JSON output", button: "Convert to JSON",
      placeholder: "Paste XML here…", ext: ".json", file: "converted.json", mime: "application/json;charset=utf-8",
      sample: "<catalog>\n  <book id=\"bk101\" lang=\"en\">\n    <title>XML Developer Guide</title>\n    <price>499</price>\n  </book>\n  <book id=\"bk102\" lang=\"en\">\n    <title>Midnight Rain</title>\n    <price>299</price>\n  </book>\n</catalog>",
      note: "Attributes become \"@name\", mixed text becomes \"#text\", and repeated tags become arrays. Values stay as strings (\"499\"), so nothing is silently changed. Comments are ignored.",
      convert: function (text) {
        var doc = new DOMParser().parseFromString(text, "text/xml");
        var errNode = doc.getElementsByTagName("parsererror")[0];
        if (errNode || !doc.documentElement) {
          var detail = errNode ? errNode.textContent.replace(/\s+/g, " ").trim().slice(0, 220) : "no root element found";
          throw new Error("Invalid XML: " + detail);
        }
        var out = {};
        out[doc.documentElement.nodeName] = xmlNode(doc.documentElement);
        return JSON.stringify(out, null, 2);
      }
    });
  });

  /* ---------------- markdown-table-generator ---------------- */
  R("markdown-table-generator", function (root, h) {
    var colsIn = h.input("number", 3); colsIn.min = 1; colsIn.max = 10;
    var rowsIn = h.input("number", 3); rowsIn.min = 1; rowsIn.max = 30;
    var gridWrap = h.el("div"); gridWrap.style.overflowX = "auto";
    var out = mkOut(h, 8);
    var prev = h.resultBox();
    var headers = ["Name", "City", "Score"];
    var aligns = ["left", "left", "center"];
    var cells = [["Priya", "Pune", "92"], ["Rahul", "Mumbai", "85"], ["Ananya", "Delhi", "97"]];
    function clamp(n, lo, hi, dflt) { n = parseInt(n, 10); return isNaN(n) ? dflt : Math.max(lo, Math.min(hi, n)); }
    function cellInput(val, bold) {
      var i = h.input("text", val || "");
      i.style.minWidth = "110px"; i.style.width = "100%";
      if (bold) i.style.fontWeight = "700";
      i.addEventListener("input", update);
      return i;
    }
    var headerInputs = [], alignSelects = [], cellInputs = [];
    function buildGrid() {
      var cols = clamp(colsIn.value, 1, 10, 3), rows = clamp(rowsIn.value, 1, 30, 3);
      colsIn.value = cols; rowsIn.value = rows;
      while (headers.length < cols) { headers.push("Column " + (headers.length + 1)); aligns.push("left"); }
      while (cells.length < rows) cells.push([]);
      gridWrap.innerHTML = "";
      var table = h.el("table");
      table.style.cssText = "border-collapse:collapse;width:100%";
      function tr() { return h.el("tr"); }
      function td(child) { var d = h.el("td"); d.style.cssText = "padding:3px;vertical-align:top"; d.appendChild(child); return d; }
      var alignRow = tr(); headerInputs = []; alignSelects = []; cellInputs = [];
      for (var c = 0; c < cols; c++) {
        (function (c) {
          var sel = h.select([["left", "← Left"], ["center", "↔ Center"], ["right", "→ Right"]], aligns[c] || "left");
          sel.setAttribute("aria-label", "Alignment for column " + (c + 1));
          sel.addEventListener("change", function () { aligns[c] = sel.value; update(); });
          alignSelects.push(sel); alignRow.appendChild(td(sel));
        })(c);
      }
      table.appendChild(alignRow);
      var headRow = tr();
      for (var c2 = 0; c2 < cols; c2++) {
        var hi = cellInput(headers[c2], true);
        hi.setAttribute("aria-label", "Header " + (c2 + 1));
        headerInputs.push(hi); headRow.appendChild(td(hi));
      }
      table.appendChild(headRow);
      for (var r = 0; r < rows; r++) {
        var rowEl = tr(), rowInputs = [];
        for (var c3 = 0; c3 < cols; c3++) {
          var ci = cellInput((cells[r] || [])[c3]);
          ci.setAttribute("aria-label", "Row " + (r + 1) + " column " + (c3 + 1));
          rowInputs.push(ci); rowEl.appendChild(td(ci));
        }
        cellInputs.push(rowInputs); table.appendChild(rowEl);
      }
      gridWrap.appendChild(table);
      update();
    }
    function readState() {
      headers = headerInputs.map(function (i) { return i.value; });
      aligns = alignSelects.map(function (s) { return s.value; });
      cells = cellInputs.map(function (row) { return row.map(function (i) { return i.value; }); });
    }
    function mdCell(s) { return String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim() || " "; }
    function markdown() {
      var sep = aligns.map(function (a) { return a === "center" ? ":---:" : a === "right" ? "---:" : ":---"; });
      var lines = ["| " + headers.map(mdCell).join(" | ") + " |", "| " + sep.join(" | ") + " |"];
      cells.forEach(function (row) { lines.push("| " + row.map(mdCell).join(" | ") + " |"); });
      return lines.join("\n");
    }
    function update() {
      readState();
      out.value = markdown();
      var html = "<div class='table-wrap'><table><thead><tr>" +
        headers.map(function (x, i) { return "<th style='text-align:" + aligns[i] + "'>" + h.esc(x) + "</th>"; }).join("") +
        "</tr></thead><tbody>" +
        cells.map(function (row) {
          return "<tr>" + row.map(function (x, i) { return "<td style='text-align:" + aligns[i] + "'>" + h.esc(x) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
      h.show(prev, html);
    }
    colsIn.addEventListener("change", function () { readState(); buildGrid(); });
    rowsIn.addEventListener("change", function () { readState(); buildGrid(); });
    root.append(h.row(h.field("Columns (1–10)", colsIn), h.field("Data rows (1–30)", rowsIn)),
      h.field("Alignment, headers and cells", gridWrap),
      h.field("Markdown", out),
      h.actions(
        h.copyBtn(function () { return out.value; }, "Copy Markdown"),
        h.btn("Download .md", function () { h.downloadText(out.value + "\n", "table.md", "text/markdown;charset=utf-8"); }, "ghost")),
      h.note("Type in the grid — Markdown and the preview update live. Pipes (|) inside cells are escaped automatically. Paste the Markdown into GitHub, Notion, Obsidian or any README."), prev);
    buildGrid();
  });

  /* ---------------- utm-link-builder ---------------- */
  R("utm-link-builder", function (root, h) {
    var base = fld(h, "Website URL", "https://toolsforall.pages.dev", "https://example.com/page");
    var source = fld(h, "Campaign source *", "linkedin", "e.g. linkedin, google, newsletter");
    var medium = fld(h, "Campaign medium *", "social", "e.g. social, cpc, email");
    var campaign = fld(h, "Campaign name *", "launch-dec", "e.g. launch-dec, diwali-sale");
    var term = fld(h, "Campaign term (optional)", "", "Paid keywords, e.g. free pdf tools");
    var content = fld(h, "Campaign content (optional)", "", "To tell two links apart, e.g. top-button");
    var out = mono(h, "Your UTM link will appear here…", 3); out.readOnly = true;
    var err = h.resultBox();
    var openLink = h.el("a", "btn ghost", "Open link ↗");
    openLink.target = "_blank"; openLink.rel = "noopener noreferrer";
    function build() {
      var raw = base.input.value.trim();
      if (!raw) throw new Error("Enter your website URL first.");
      if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = "https://" + raw;
      var url;
      try { url = new URL(raw); }
      catch (e) { throw new Error("That URL does not look valid. Example: https://example.com/page"); }
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http:// and https:// links can be tagged.");
      if (!url.hostname || url.hostname.indexOf(".") < 0 && url.hostname !== "localhost") throw new Error("That URL is missing a domain. Example: https://example.com/page");
      [["utm_source", source], ["utm_medium", medium], ["utm_campaign", campaign], ["utm_term", term], ["utm_content", content]]
        .forEach(function (p) {
          var v = p[1].input.value.trim();
          if (v) url.searchParams.set(p[0], v); else url.searchParams.delete(p[0]);
        });
      return url.toString();
    }
    function update() {
      try {
        out.value = build(); err.hidden = true;
        openLink.href = out.value; openLink.style.display = "";
        var missing = [];
        if (!source.input.value.trim()) missing.push("source");
        if (!medium.input.value.trim()) missing.push("medium");
        if (!campaign.input.value.trim()) missing.push("campaign name");
        if (missing.length) h.show(err, "<p class='note'>Tip: add campaign " + h.esc(missing.join(", ")) + " so analytics can group this traffic properly.</p>");
      } catch (e) {
        out.value = ""; openLink.style.display = "none";
        h.show(err, "<p class='note' style='color:#b91c1c'>⚠️ " + h.esc(e.message) + "</p>");
      }
    }
    root.append(base.wrap,
      h.row(source.wrap, medium.wrap), h.row(campaign.wrap, term.wrap), content.wrap,
      h.field("Your UTM link", out),
      h.actions(
        h.copyBtn(function () { if (!out.value) throw new Error("Fix the URL above first."); return out.value; }, "Copy UTM link"),
        openLink),
      err,
      h.note("Existing query parameters and #anchors in your URL are preserved; old utm_* values are replaced. Values are URL-encoded automatically. Use lowercase without spaces (use - or _) so reports stay clean."));
    on([base.input, source.input, medium.input, campaign.input, term.input, content.input], update);
    update();
  });

  /* ---------------- browser-info ---------------- */
  R("browser-info", function (root, h) {
    var box = h.resultBox();
    var lastText = "";
    function collect() {
      var nav = window.navigator, scr = window.screen || {};
      var rows = [];
      function add(k, v) { if (v !== undefined && v !== null && v !== "") rows.push([k, String(v)]); }
      add("User agent", nav.userAgent);
      if (nav.userAgentData) {
        add("Browser brands", (nav.userAgentData.brands || []).map(function (b) { return b.brand + " " + b.version; }).join(", "));
        add("Platform (hint)", nav.userAgentData.platform);
        add("Mobile device", nav.userAgentData.mobile ? "Yes" : "No");
      }
      add("Platform", nav.platform);
      add("Language", nav.language);
      add("All languages", (nav.languages || []).join(", "));
      try { add("Timezone", Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) { /* old browser */ }
      add("Screen size", scr.width + " × " + scr.height + " px");
      add("Available screen", scr.availWidth + " × " + scr.availHeight + " px");
      add("Browser viewport", window.innerWidth + " × " + window.innerHeight + " px");
      add("Device pixel ratio", window.devicePixelRatio);
      add("Colour depth", scr.colorDepth ? scr.colorDepth + "-bit" : "");
      add("Screen orientation", scr.orientation && scr.orientation.type);
      add("Touch points", nav.maxTouchPoints);
      add("Cookies enabled", nav.cookieEnabled ? "Yes" : "No");
      add("Online", nav.onLine ? "Yes — online" : "No — offline");
      add("CPU cores (approx.)", nav.hardwareConcurrency);
      add("Device memory (approx.)", nav.deviceMemory ? nav.deviceMemory + " GB" : "");
      if (window.matchMedia) add("Prefers dark mode", window.matchMedia("(prefers-color-scheme: dark)").matches ? "Yes" : "No");
      return rows;
    }
    function render(rows) {
      lastText = rows.map(function (r) { return r[0] + ": " + r[1]; }).join("\n");
      h.show(box, h.table(["Item", "Value"], rows));
    }
    function update() {
      var rows = collect();
      render(rows);
      var nav = window.navigator;
      if (nav.userAgentData && nav.userAgentData.getHighEntropyValues) {
        nav.userAgentData.getHighEntropyValues(["platformVersion", "model", "fullVersionList"]).then(function (v) {
          var extra = [];
          if (v.fullVersionList && v.fullVersionList.length) extra.push(["Browser versions", v.fullVersionList.map(function (b) { return b.brand + " " + b.version; }).join(", ")]);
          if (v.platformVersion) extra.push(["Platform version", v.platformVersion]);
          if (v.model) extra.push(["Device model", v.model]);
          if (extra.length) render(rows.concat(extra));
        }).catch(function () { /* hints unavailable — base info already shown */ });
      }
    }
    root.append(
      h.actions(
        h.btn("Refresh info", update),
        h.copyBtn(function () { return lastText; }, "Copy all info")),
      h.note("Everything above is read locally from your browser — nothing is sent anywhere. Your IP address is intentionally not shown: finding it would need a call to an external server, and this tool makes no network calls at all."),
      box);
    window.addEventListener("resize", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    update();
  });
})();
