/* ToolsForAll batch 6 — QR/barcode scanners, HTML→Markdown, subnet calculator,
   file hash compare, batch EXIF cleaner, WhatsApp chat analyzer, PDF word
   counter, image→ASCII art. Everything runs locally in the browser; the only
   network use is pinned CDN libraries loaded via h.loadScript. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /*__PURE_START__ (pure helpers — no DOM/window, sanity-tested headlessly) */

  /* ---------- HTML → Markdown (own converter, no library) ---------- */
  var NAMED_ENTITIES = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®",
    trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’",
    ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", times: "×", divide: "÷",
    deg: "°", plusmn: "±", middot: "·", bull: "•", euro: "€", pound: "£",
    yen: "¥", cent: "¢", rupee: "₹", sect: "§", para: "¶", dagger: "†",
    Dagger: "‡", permil: "‰", prime: "′", Prime: "″", larr: "←", uarr: "↑",
    rarr: "→", darr: "↓", harr: "↔", check: "✓", cross: "✗", star: "★",
    hearts: "♥", alpha: "α", beta: "β", pi: "π", omega: "ω", infin: "∞",
    ne: "≠", le: "≤", ge: "≥", approx: "≈", minus: "−", lowast: "∗"
  };
  function decodeEntities(s) {
    return String(s == null ? "" : s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, function (m, body) {
      if (body.charAt(0) === "#") {
        var code = body.charAt(1) === "x" || body.charAt(1) === "X"
          ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (isNaN(code) || code < 1 || code > 0x10FFFF) return m;
        try { return String.fromCodePoint(code); } catch (e) { return m; }
      }
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : m;
    });
  }
  var VOID_TAGS = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1,
    link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1 };
  var AUTO_CLOSE = {
    li: ["li"], p: ["p"], tr: ["tr", "td", "th"], td: ["td", "th"], th: ["td", "th"],
    dt: ["dt", "dd"], dd: ["dt", "dd"], option: ["option"],
    thead: ["thead", "tbody", "tfoot", "tr", "td", "th"],
    tbody: ["thead", "tbody", "tfoot", "tr", "td", "th"],
    tfoot: ["thead", "tbody", "tfoot", "tr", "td", "th"]
  };
  function parseAttrs(s) {
    var attrs = {}, re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g, m;
    while ((m = re.exec(s)) !== null) {
      var v = m[2] != null ? m[2] : (m[3] != null ? m[3] : (m[4] != null ? m[4] : ""));
      attrs[m[1].toLowerCase()] = decodeEntities(v);
    }
    return attrs;
  }
  function parseHtmlTree(html) {
    var src = String(html || "");
    var bodyM = src.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i);
    if (bodyM) src = bodyM[1];
    else src = src.replace(/<head\b[^>]*>[\s\S]*?(?:<\/head\s*>|$)/i, "");
    var root = { tag: "#root", attrs: {}, children: [] };
    var stack = [root], skipTag = null;
    var tokenRe = /<!--[\s\S]*?-->|<![^>]*>|<\?[\s\S]*?\?>|<\/?[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g, m;
    while ((m = tokenRe.exec(src)) !== null) {
      var tok = m[0];
      if (skipTag) {
        if (new RegExp("^<\\/" + skipTag + "\\s*>$", "i").test(tok)) skipTag = null;
        continue;
      }
      if (tok.charAt(0) !== "<" || tok === "<") {
        stack[stack.length - 1].children.push({ tag: "#text", text: decodeEntities(tok), attrs: {}, children: [] });
        continue;
      }
      if (/^<!--/.test(tok) || /^<!/.test(tok) || /^<\?/.test(tok)) continue;
      var closeM = tok.match(/^<\/\s*([a-zA-Z][a-zA-Z0-9-]*)\s*>$/);
      if (closeM) {
        var ctag = closeM[1].toLowerCase();
        for (var i = stack.length - 1; i > 0; i--) {
          if (stack[i].tag === ctag) { stack.length = i; break; }
        }
        continue;
      }
      var openM = tok.match(/^<\s*([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)\/?>$/);
      if (!openM) continue;
      var tag = openM[1].toLowerCase();
      if (tag === "script" || tag === "style" || tag === "noscript" || tag === "svg" ||
          tag === "iframe" || tag === "object" || tag === "embed" || tag === "canvas") {
        if (!/\/\s*>$/.test(tok)) skipTag = tag;
        continue;
      }
      var closes = AUTO_CLOSE[tag];
      if (closes) {
        while (stack.length > 1 && closes.indexOf(stack[stack.length - 1].tag) >= 0) stack.pop();
      }
      var node = { tag: tag, attrs: parseAttrs(openM[2] || ""), children: [] };
      stack[stack.length - 1].children.push(node);
      if (!VOID_TAGS[tag] && !/\/\s*>$/.test(tok)) stack.push(node);
    }
    return root;
  }
  function escapeMdText(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/([`*_[\]|])/g, "\\$1")
      .replace(/</g, "\\<");
  }
  function safeUrl(url) {
    var u = String(url || "").trim();
    if (!u || /^(javascript|vbscript|data\s*:\s*text\/html)/i.test(u)) return "";
    return u.replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
  }
  function wrapInline(marker, inner) {
    var lead = /^\s/.test(inner) ? " " : "", trail = /\s$/.test(inner) ? " " : "";
    var core = inner.trim();
    if (!core) return inner;
    return lead + marker + core + marker + trail;
  }
  function rawText(node) {
    if (node.tag === "#text") return node.text;
    if (node.tag === "br") return "\n";
    return node.children.map(rawText).join("");
  }
  function inlineMd(node) {
    var tag = node.tag, inner, href, src;
    if (tag === "#text") return escapeMdText(node.text.replace(/\s+/g, " "));
    if (tag === "br") return "  \n";
    if (tag === "wbr") return "";
    if (tag === "img") {
      src = safeUrl(node.attrs.src || node.attrs["data-src"] || "");
      var alt = escapeMdText(String(node.attrs.alt || "").replace(/\s+/g, " ").trim());
      if (!src) return alt;
      var title = node.attrs.title ? ' "' + String(node.attrs.title).replace(/"/g, '\\"') + '"' : "";
      return "![" + alt + "](" + src + title + ")";
    }
    if (tag === "input" || tag === "select" || tag === "textarea" || tag === "button") return "";
    if (tag === "code" || tag === "kbd" || tag === "samp") {
      var code = rawText(node).replace(/\s+/g, " ").trim();
      if (!code) return "";
      var fence = code.indexOf("`") >= 0 ? "``" : "`";
      return fence + (fence === "``" ? " " + code + " " : code) + fence;
    }
    inner = node.children.map(inlineMd).join("");
    if (tag === "strong" || tag === "b") return wrapInline("**", inner);
    if (tag === "em" || tag === "i") return wrapInline("*", inner);
    if (tag === "s" || tag === "del" || tag === "strike") return wrapInline("~~", inner);
    if (tag === "a") {
      href = safeUrl(node.attrs.href || "");
      var text = inner.trim();
      if (!href) return inner;
      if (!text) text = escapeMdText(href);
      if (text === escapeMdText(href) && /^https?:\/\//i.test(href)) return "<" + href + ">";
      var t = node.attrs.title ? ' "' + String(node.attrs.title).replace(/"/g, '\\"') + '"' : "";
      return "[" + text + "](" + href + t + ")";
    }
    return inner;
  }
  function inlineChildren(node) { return node.children.map(inlineMd).join(""); }
  var BLOCK_TAGS = { p: 1, div: 1, section: 1, article: 1, main: 1, header: 1, footer: 1,
    nav: 1, aside: 1, figure: 1, figcaption: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    ul: 1, ol: 1, li: 1, blockquote: 1, pre: 1, table: 1, hr: 1, dl: 1, dt: 1, dd: 1,
    form: 1, fieldset: 1, address: 1, details: 1, summary: 1, hgroup: 1, search: 1 };
  function listMd(node, depth) {
    var ordered = node.tag === "ol";
    var start = parseInt(node.attrs.start, 10);
    var n = isNaN(start) ? 1 : start, lines = [];
    node.children.forEach(function (li) {
      if (li.tag !== "li") return;
      var marker = ordered ? (n++) + ". " : "- ";
      var nested = [], rest = [], checkbox = null;
      li.children.forEach(function (c) {
        if (c.tag === "ul" || c.tag === "ol") nested.push(c);
        else if (c.tag === "input" && /checkbox/i.test(c.attrs.type || ""))
          checkbox = ("checked" in c.attrs) ? "[x] " : "[ ] ";
        else rest.push(c);
      });
      var content = blocksMd(rest).join("\n\n").trim();
      if (!content && !nested.length) content = "";
      var first = marker + (checkbox || "") + content.split("\n")[0];
      lines.push(first);
      content.split("\n").slice(1).forEach(function (l) { lines.push(l ? "  " + l : ""); });
      nested.forEach(function (sub) {
        listMd(sub, depth + 1).split("\n").forEach(function (l) { lines.push("  " + l); });
      });
    });
    return lines.join("\n");
  }
  function tableMd(node) {
    var rows = [];
    function collect(n, inHead) {
      n.children.forEach(function (c) {
        if (c.tag === "tr") {
          var cells = c.children.filter(function (x) { return x.tag === "td" || x.tag === "th"; });
          if (cells.length) rows.push({ head: inHead || cells.some(function (x) { return x.tag === "th"; }), cells: cells });
        } else if (c.tag === "thead") collect(c, true);
        else if (c.tag === "tbody" || c.tag === "tfoot") collect(c, false);
      });
    }
    collect(node, false);
    if (!rows.length) return "";
    var width = Math.max.apply(null, rows.map(function (r) { return r.cells.length; }));
    function cellText(c) {
      return inlineChildren(c).replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim();
    }
    function alignOf(c) {
      var a = String(c.attrs.align || "").toLowerCase();
      if (!a) { var sm = String(c.attrs.style || "").match(/text-align\s*:\s*(left|center|right)/i); if (sm) a = sm[1].toLowerCase(); }
      return a === "center" ? ":---:" : (a === "right" ? "---:" : (a === "left" ? ":---" : "---"));
    }
    var header, body;
    if (rows[0].head) { header = rows[0]; body = rows.slice(1); }
    else {
      header = { cells: [] };
      for (var i = 0; i < width; i++) header.cells.push({ tag: "th", attrs: {}, children: [{ tag: "#text", text: "Column " + (i + 1), attrs: {}, children: [] }] });
      body = rows;
    }
    function rowLine(cells) {
      var out = [];
      for (var j = 0; j < width; j++) out.push(cells[j] ? cellText(cells[j]) : "");
      return "| " + out.join(" | ") + " |";
    }
    var aligns = [];
    for (var k = 0; k < width; k++) aligns.push(header.cells[k] ? alignOf(header.cells[k]) : "---");
    var lines = [rowLine(header.cells), "| " + aligns.join(" | ") + " |"];
    body.forEach(function (r) { lines.push(rowLine(r.cells)); });
    return lines.join("\n");
  }
  function blockMd(node) {
    var tag = node.tag, inner;
    if (/^h[1-6]$/.test(tag)) {
      inner = inlineChildren(node).replace(/\s+/g, " ").trim().replace(/#+$/, "").trim();
      return inner ? new Array(+tag.charAt(1) + 1).join("#") + " " + inner : "";
    }
    if (tag === "hr") return "---";
    if (tag === "pre") {
      var code = rawText(node).replace(/^\n+/, "").replace(/\s+$/, "");
      var langM = String(node.attrs.class || "").match(/language-([\w-]+)/) ||
        (node.children[0] && String(node.children[0].attrs.class || "").match(/language-([\w-]+)/));
      var ticks = code.match(/`+/g), longest = 0;
      if (ticks) ticks.forEach(function (t) { longest = Math.max(longest, t.length); });
      var fence = new Array(Math.max(3, longest + 1) + 1).join("`");
      return fence + (langM ? langM[1] : "") + "\n" + code + "\n" + fence;
    }
    if (tag === "blockquote") {
      inner = blocksMd(node.children).join("\n\n").trim();
      if (!inner) return "";
      return inner.split("\n").map(function (l) { return l ? "> " + l : ">"; }).join("\n");
    }
    if (tag === "ul" || tag === "ol") return listMd(node, 0);
    if (tag === "table") return tableMd(node);
    if (tag === "figcaption") {
      inner = inlineChildren(node).replace(/\s+/g, " ").trim();
      return inner ? "*" + inner + "*" : "";
    }
    if (tag === "summary") {
      inner = inlineChildren(node).replace(/\s+/g, " ").trim();
      return inner ? "**" + inner + "**" : "";
    }
    if (tag === "dt") {
      inner = inlineChildren(node).replace(/\s+/g, " ").trim();
      return inner ? "**" + inner + "**" : "";
    }
    if (tag === "dd") {
      inner = blocksMd(node.children).join("\n\n").trim();
      return inner ? ":   " + inner.replace(/\n/g, "\n    ") : "";
    }
    if (tag === "p" || tag === "address" || tag === "li") {
      /* A lone image/link paragraph stays as-is; mixed block children recurse. */
      if (node.children.some(function (c) { return BLOCK_TAGS[c.tag]; }))
        return blocksMd(node.children).join("\n\n");
      inner = inlineChildren(node).trim();
      return inner.replace(/[ \t]+\n/g, "  \n");
    }
    /* Generic containers: div, section, article, figure, form, details, … */
    return blocksMd(node.children).join("\n\n");
  }
  function blocksMd(children) {
    var blocks = [], buf = [];
    function flush() {
      var t = buf.join("").trim();
      buf = [];
      if (t) blocks.push(t);
    }
    (children || []).forEach(function (node) {
      if (BLOCK_TAGS[node.tag]) {
        flush();
        var b = blockMd(node).trim();
        if (b) blocks.push(b);
      } else {
        buf.push(inlineMd(node));
      }
    });
    flush();
    return blocks;
  }
  function htmlToMarkdown(html) {
    if (!String(html || "").trim()) return "";
    var tree = parseHtmlTree(html);
    var md = blocksMd(tree.children).join("\n\n")
      .replace(/\n{3,}/g, "\n\n").trim();
    return md ? md + "\n" : "";
  }

  /* ---------- IPv4 subnet maths ---------- */
  function parseIpv4(str) {
    var parts = String(str || "").trim().split(".");
    if (parts.length !== 4) throw new Error("Enter a valid IPv4 address, e.g. 192.168.1.10");
    var n = 0;
    for (var i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i]) || +parts[i] > 255)
        throw new Error("“" + parts[i] + "” is not a valid octet (0–255).");
      n = n * 256 + (+parts[i]);
    }
    return n >>> 0;
  }
  function ipToStr(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
  }
  function ipBinary(n) {
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].map(function (o) {
      var b = o.toString(2);
      return new Array(9 - b.length).join("0") + b;
    }).join(".");
  }
  function subnetCalc(ipStr, prefix) {
    var ip = parseIpv4(ipStr);
    prefix = Math.round(Number(prefix));
    if (isNaN(prefix) || prefix < 0 || prefix > 32)
      throw new Error("CIDR prefix must be between /0 and /32.");
    var mask = prefix === 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) >>> 0;
    var network = (ip & mask) >>> 0;
    var broadcast = (network | (~mask >>> 0)) >>> 0;
    var total = Math.pow(2, 32 - prefix);
    var usable = prefix <= 30 ? total - 2 : (prefix === 31 ? 2 : 1);
    var first = prefix <= 30 ? (network + 1) >>> 0 : network;
    var last = prefix <= 30 ? (broadcast - 1) >>> 0 : broadcast;
    var a = (ip >>> 24) & 255, b = (ip >>> 16) & 255;
    var cls = a < 128 ? "A" : a < 192 ? "B" : a < 224 ? "C" : a < 240 ? "D (multicast)" : "E (reserved)";
    var type = "Public";
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) type = "Private (RFC 1918)";
    else if (a === 127) type = "Loopback";
    else if (a === 169 && b === 254) type = "Link-local (APIPA)";
    else if (a >= 224 && a < 240) type = "Multicast";
    else if (a === 100 && b >= 64 && b <= 127) type = "CGNAT shared address space";
    else if (a === 0) type = "“This network” (0.0.0.0/8)";
    else if (ip === 0xFFFFFFFF) type = "Limited broadcast";
    return {
      ip: ipToStr(ip), prefix: prefix, cidr: ipToStr(network) + "/" + prefix,
      mask: ipToStr(mask), wildcard: ipToStr((~mask) >>> 0),
      network: ipToStr(network), broadcast: ipToStr(broadcast),
      firstHost: ipToStr(first), lastHost: ipToStr(last),
      total: total, usable: usable, hostBits: 32 - prefix,
      ipClass: cls, type: type,
      binary: { ip: ipBinary(ip), mask: ipBinary(mask), network: ipBinary(network), broadcast: ipBinary(broadcast) }
    };
  }

  /* ---------- WhatsApp chat export parsing (local counts only) ---------- */
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function countEmoji(s) {
    var m = String(s).match(/\p{Extended_Pictographic}/gu);
    return m ? m.length : 0;
  }
  function formatHour(h24) {
    var suffix = h24 < 12 ? "AM" : "PM", h = h24 % 12;
    return (h === 0 ? 12 : h) + " " + suffix;
  }
  function parseWhatsApp(text) {
    var lines = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    var iosRe = /^\[(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?\]\s?(.*)$/;
    var androidRe = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?\s+-\s+(.*)$/;
    var messages = [], system = 0, last = null;
    lines.forEach(function (line) {
      var m = line.match(iosRe) || line.match(androidRe);
      if (!m) {
        if (last) last.text += "\n" + line;
        return;
      }
      var d1 = +m[1], d2 = +m[2], year = +m[3];
      if (year < 100) year += 2000;
      var day, month;
      if (d1 > 12) { day = d1; month = d2; }
      else if (d2 > 12) { month = d1; day = d2; }
      else { day = d1; month = d2; } /* ambiguous: assume DD/MM (Indian exports) */
      var hour = +m[4], min = +m[5], ampm = m[7] ? m[7].toLowerCase() : "";
      if (ampm === "pm" && hour < 12) hour += 12;
      if (ampm === "am" && hour === 12) hour = 0;
      var rest = m[8] || "";
      var colon = rest.indexOf(": ");
      var head = colon >= 0 ? rest.slice(0, colon) : rest;
      var isSystem = colon < 0 ||
        /\b(created (the )?group|changed the subject|changed this group'?s icon|security code changed|end-to-end encrypted|joined using|was added|messages and calls are)\b/i.test(head) ||
        /\b(added|removed|left)$/i.test(head.trim());
      if (isSystem) { system++; last = null; return; }
      var name = head.replace(/^~\s*/, "").trim();
      if (!name || name.length > 80) { system++; last = null; return; }
      last = {
        name: name, text: rest.slice(colon + 2), hour: hour, minute: min,
        dateKey: year + "-" + (month < 10 ? "0" : "") + month + "-" + (day < 10 ? "0" : "") + day,
        dateLabel: day + " " + (MONTHS[month - 1] || month) + " " + year
      };
      messages.push(last);
    });
    if (!messages.length)
      throw new Error("No chat messages found. Paste or upload a WhatsApp exported chat (.txt) — in WhatsApp: chat → ⋮ → More → Export chat → Without media.");
    var people = {}, days = {}, hours = new Array(24).fill(0);
    var totalWords = 0, totalChars = 0, emoji = 0, media = 0, deleted = 0;
    messages.forEach(function (msg) {
      var p = people[msg.name] || (people[msg.name] =
        { name: msg.name, count: 0, words: 0, chars: 0, emoji: 0, media: 0 });
      var words = (msg.text.match(/\S+/g) || []).length;
      var em = countEmoji(msg.text);
      var isMedia = /^<?(media|image|video|audio|document|sticker|gif) omitted>?\.?$/i.test(msg.text.trim()) ||
        /<Media omitted>/i.test(msg.text);
      if (isMedia) { media++; p.media++; }
      if (/^(this message was deleted|you deleted this message)\.?$/i.test(msg.text.trim())) deleted++;
      p.count++; p.words += words; p.chars += msg.text.length; p.emoji += em;
      totalWords += words; totalChars += msg.text.length; emoji += em;
      var d = days[msg.dateKey] || (days[msg.dateKey] = { key: msg.dateKey, label: msg.dateLabel, count: 0 });
      d.count++;
      if (msg.hour >= 0 && msg.hour < 24) hours[msg.hour]++;
    });
    var participants = Object.keys(people).map(function (k) {
      var p = people[k];
      p.share = messages.length ? (p.count / messages.length) * 100 : 0;
      p.avgChars = p.count ? p.chars / p.count : 0;
      return p;
    }).sort(function (x, y) { return y.count - x.count; });
    var topDays = Object.keys(days).map(function (k) { return days[k]; })
      .sort(function (x, y) { return y.count - x.count || (x.key < y.key ? -1 : 1); }).slice(0, 5);
    var busiestHour = 0;
    hours.forEach(function (c, i) { if (c > hours[busiestHour]) busiestHour = i; });
    return {
      total: messages.length, system: system, participants: participants,
      daysActive: Object.keys(days).length, topDays: topDays, busiestDay: topDays[0],
      hourCounts: hours, busiestHour: busiestHour, busiestHourLabel: formatHour(busiestHour),
      busiestHourCount: hours[busiestHour],
      totalWords: totalWords, totalChars: totalChars,
      avgChars: totalChars / messages.length, avgWords: totalWords / messages.length,
      emoji: emoji, media: media, deleted: deleted,
      firstLabel: messages[0].dateLabel, lastLabel: messages[messages.length - 1].dateLabel
    };
  }
  /*__PURE_END__ */

  /* ---------- shared UI helpers ---------- */
  function readDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error("Could not read “" + file.name + "”.")); };
      r.readAsDataURL(file);
    });
  }
  function dataUrlToBlob(dataUrl, type) {
    var bin = atob(String(dataUrl).split(",")[1] || "");
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: type || "application/octet-stream" });
  }
  /* Draw a loaded image onto a canvas, capped at maxDim, optionally rotated. */
  function imageCanvas(h, loaded, maxDim, rotateDeg) {
    var scale = Math.min(1, maxDim / Math.max(loaded.w, loaded.h));
    var w = Math.max(1, Math.round(loaded.w * scale)), hh = Math.max(1, Math.round(loaded.h * scale));
    var swap = rotateDeg === 90 || rotateDeg === 270;
    var c = h.canvas(swap ? hh : w, swap ? w : hh), x = c.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2);
    x.rotate((rotateDeg || 0) * Math.PI / 180);
    x.drawImage(loaded.img, -w / 2, -hh / 2, w, hh);
    return c;
  }
  function previewEl(h, url, alt) {
    var img = h.el("img");
    img.src = url; img.alt = alt || "Uploaded image preview";
    img.style.cssText = "max-width:100%;max-height:260px;border-radius:8px;display:block;margin:8px 0";
    return img;
  }
  function isHttpUrl(s) {
    var t = String(s || "").trim();
    if (/^www\.[^\s]+$/i.test(t)) t = "https://" + t;
    if (!/^https?:\/\/[^\s]+$/i.test(t)) return "";
    try { var u = new URL(t); return (u.protocol === "http:" || u.protocol === "https:") ? u.href : ""; }
    catch (e) { return ""; }
  }

  /* ---------- 1. QR code scanner ---------- */
  R("qr-code-scanner", function (root, h) {
    var out = h.resultBox(), decoded = "";
    root.append(h.fileDrop({
      label: "Drop an image containing a QR code (screenshot or photo)",
      accept: "image/*",
      onFiles: async function (files) {
        var file = files[0];
        h.show(out, "<p class='note'>Scanning “" + h.esc(file.name) + "” locally…</p>");
        await h.loadScript(h.CDN.jsqr);
        if (typeof window.jsQR !== "function") throw new Error("QR library failed to load. Check your connection and retry.");
        var loaded = await h.loadImage(file);
        var found = null, sizes = [2000, 1200, 700], rotations = [0, 90, 180, 270];
        outer:
        for (var si = 0; si < sizes.length; si++) {
          for (var ri = 0; ri < rotations.length; ri++) {
            if (si > 0 && ri > 0) continue; /* rotations only at full size */
            var c = imageCanvas(h, loaded, sizes[si], rotations[ri]);
            var ctx = c.getContext("2d");
            var data = ctx.getImageData(0, 0, c.width, c.height);
            found = window.jsQR(data.data, c.width, c.height, { inversionAttempts: "attemptBoth" });
            if (found && found.data) break outer;
          }
        }
        out.innerHTML = "";
        out.hidden = false;
        out.appendChild(previewEl(h, loaded.url, "Image you uploaded for QR scanning"));
        if (!found || !found.data) {
          decoded = "";
          out.appendChild(h.el("p", null,
            "❌ <strong>No QR code found</strong> in this image. Try a sharper, straighter screenshot, crop closer to the code, or increase contrast — glare and heavy blur are the usual culprits."));
          return;
        }
        decoded = found.data;
        var url = isHttpUrl(decoded);
        var info = h.el("div");
        info.innerHTML = h.statsRow([["File", file.name], ["Type", url ? "Link (URL)" : "Text"]]) +
          "<p><strong>Decoded content:</strong></p><pre style='white-space:pre-wrap;word-break:break-all'>" +
          h.esc(decoded) + "</pre>" +
          (url ? "<p class='note'>⚠️ Check the destination above before opening — QR codes can point anywhere. The link only opens if you tap the button.</p>" : "");
        out.appendChild(info);
        var btns = [h.copyBtn(function () { return decoded; }, "Copy decoded text")];
        if (url) btns.push(h.btn("Open link (external) ↗", function () {
          window.open(url, "_blank", "noopener");
        }, "ghost"));
        out.appendChild(h.actions.apply(null, btns));
      }
    }), out,
    h.note("Decoded entirely in your browser with jsQR — the image is never uploaded, and links never open on their own."));
  });

  /* ---------- 2. Barcode scanner ---------- */
  R("barcode-scanner", function (root, h) {
    var out = h.resultBox(), decoded = "";
    function tryDecode(ZXing, canvas) {
      var ctx = canvas.getContext("2d");
      var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var pixels = new Int32Array(canvas.width * canvas.height);
      for (var i = 0, j = 0; i < pixels.length; i++, j += 4) {
        pixels[i] = (255 << 24) | (img.data[j] << 16) | (img.data[j + 1] << 8) | img.data[j + 2];
      }
      var source = new ZXing.RGBLuminanceSource(pixels, canvas.width, canvas.height);
      var hints = new Map();
      hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
      var reader = new ZXing.MultiFormatReader();
      reader.setHints(hints);
      var binarizers = [ZXing.HybridBinarizer, ZXing.GlobalHistogramBinarizer];
      for (var b = 0; b < binarizers.length; b++) {
        try {
          var bitmap = new ZXing.BinaryBitmap(new binarizers[b](source));
          var result = reader.decode(bitmap);
          if (result && result.getText()) return result;
        } catch (e) { /* not found with this binarizer — try the next */ }
        try { reader.reset(); } catch (e2) { /* older builds */ }
      }
      return null;
    }
    root.append(h.fileDrop({
      label: "Drop an image of a barcode (EAN, UPC, Code 128, Code 39, ITF, Data Matrix…)",
      accept: "image/*",
      onFiles: async function (files) {
        var file = files[0];
        h.show(out, "<p class='note'>Scanning “" + h.esc(file.name) + "” locally…</p>");
        await h.loadScript(h.CDN.zxing);
        var ZXing = window.ZXing;
        if (!ZXing || !ZXing.MultiFormatReader) throw new Error("Barcode library failed to load. Check your connection and retry.");
        var loaded = await h.loadImage(file);
        var result = null, sizes = [2000, 1200, 700], rotations = [0, 90, 180, 270];
        outer:
        for (var si = 0; si < sizes.length; si++) {
          for (var ri = 0; ri < rotations.length; ri++) {
            if (si > 0 && ri > 0) continue;
            result = tryDecode(ZXing, imageCanvas(h, loaded, sizes[si], rotations[ri]));
            if (result) break outer;
          }
        }
        out.innerHTML = "";
        out.hidden = false;
        out.appendChild(previewEl(h, loaded.url, "Image you uploaded for barcode scanning"));
        if (!result) {
          decoded = "";
          out.appendChild(h.el("p", null,
            "❌ <strong>No barcode found</strong> in this image. Make sure the whole barcode (including the quiet white margins) is visible, in focus and not cut off, then try again."));
          return;
        }
        decoded = result.getText();
        var format = "Unknown";
        try { format = ZXing.BarcodeFormat[result.getBarcodeFormat()] || String(result.getBarcodeFormat()); }
        catch (e) { /* keep Unknown */ }
        var info = h.el("div");
        info.innerHTML = h.statsRow([["File", file.name], ["Format", format], ["Length", decoded.length + " characters"]]) +
          "<p><strong>Decoded value:</strong></p><pre style='white-space:pre-wrap;word-break:break-all;font-size:1.15em'>" +
          h.esc(decoded) + "</pre>";
        out.appendChild(info);
        out.appendChild(h.actions(h.copyBtn(function () { return decoded; }, "Copy barcode value")));
      }
    }), out,
    h.note("Decoded entirely in your browser with ZXing — the image is never uploaded. For QR codes, use the QR Code Scanner."));
  });

  /* ---------- 3. HTML to Markdown ---------- */
  R("html-to-markdown", function (root, h) {
    var input = h.textarea("Paste HTML here, e.g. <h1>Title</h1><p>Hello <strong>world</strong></p>", 10);
    var output = h.textarea("Markdown will appear here…", 10);
    var out = h.resultBox();
    function convert() {
      var md = htmlToMarkdown(input.value);
      output.value = md;
      if (!input.value.trim()) { out.hidden = true; return; }
      h.show(out, h.statsRow([
        ["HTML characters", h.fmtNum(input.value.length, 0)],
        ["Markdown characters", h.fmtNum(md.length, 0)],
        ["Words", h.fmtNum((md.match(/\S+/g) || []).length, 0)]
      ]));
    }
    input.addEventListener("input", convert);
    root.append(
      h.field("Your HTML", input, "Headings, links, images, lists, bold/italic, code, blockquotes and tables are converted. Scripts and styles are dropped."),
      h.actions(
        h.btn("Load sample HTML", function () {
          input.value = "<h2>Release notes</h2>\n<p>We shipped <strong>fast search</strong> and <em>dark mode</em>. Read the <a href=\"https://example.com/docs\">docs</a>.</p>\n<ul><li>First item</li><li>Second item<ul><li>Nested point</li></ul></li></ul>\n<table><thead><tr><th>Plan</th><th align=\"right\">Price</th></tr></thead><tbody><tr><td>Free</td><td>₹0</td></tr><tr><td>Pro</td><td>₹499</td></tr></tbody></table>\n<pre><code class=\"language-js\">console.log(\"hello\");</code></pre>";
          convert();
        }, "ghost"),
        h.btn("Clear", function () { input.value = ""; convert(); }, "ghost")
      ),
      h.field("Markdown output", output),
      h.actions(
        h.copyBtn(function () {
          if (!output.value) throw new Error("Paste some HTML first.");
          return output.value;
        }, "Copy Markdown"),
        h.btn("Download .md file", function () {
          if (!output.value) throw new Error("Paste some HTML first.");
          h.downloadText(output.value, "converted.md", "text/markdown;charset=utf-8");
        })
      ),
      out,
      h.note("Converted locally with a built-in converter — your HTML never leaves this page. You can also edit the Markdown before copying.")
    );
  });

  /* ---------- 4. Subnet calculator ---------- */
  R("subnet-calculator", function (root, h) {
    var ipInput = h.input("text", "192.168.1.10", "e.g. 192.168.1.10 or 10.0.0.5/8");
    var prefixRange = h.range(0, 32, 24, 1);
    var prefixInput = h.input("number", "24");
    prefixInput.min = 0; prefixInput.max = 32; prefixInput.style.maxWidth = "90px";
    var out = h.resultBox();
    var lastSummary = "";
    function render() {
      try {
        var raw = ipInput.value.trim();
        var slash = raw.indexOf("/");
        if (slash >= 0) {
          var p = raw.slice(slash + 1).trim();
          if (/^\d{1,2}$/.test(p)) { prefixRange.value = p; prefixInput.value = p; }
          raw = raw.slice(0, slash).trim();
        }
        var r = subnetCalc(raw, Number(prefixInput.value));
        lastSummary = [
          "IP address: " + r.ip + "/" + r.prefix,
          "Network: " + r.cidr,
          "Subnet mask: " + r.mask,
          "Wildcard mask: " + r.wildcard,
          "Broadcast: " + r.broadcast,
          "Host range: " + r.firstHost + " – " + r.lastHost,
          "Total addresses: " + r.total,
          "Usable hosts: " + r.usable,
          "Type: " + r.type + " (Class " + r.ipClass + ")"
        ].join("\n");
        h.show(out,
          h.statsRow([
            ["Network (CIDR)", r.cidr],
            ["Usable hosts", h.fmtNum(r.usable, 0)],
            ["Total addresses", h.fmtNum(r.total, 0)],
            ["Type", r.type]
          ]) +
          h.table(["Field", "Value"], [
            ["IP address", r.ip + " /" + r.prefix],
            ["Subnet mask", r.mask],
            ["Wildcard mask", r.wildcard],
            ["Network address", r.network],
            ["Broadcast address", r.broadcast],
            ["First usable host", r.firstHost],
            ["Last usable host", r.lastHost],
            ["Host bits", String(r.hostBits)],
            ["IP class (legacy)", r.ipClass],
            ["Address type", r.type]
          ]) +
          (r.prefix === 31 ? "<p class='note'>/31 is a point-to-point link (RFC 3021): both addresses are usable, there is no broadcast.</p>" : "") +
          (r.prefix === 32 ? "<p class='note'>/32 is a single host route — just this one address.</p>" : "") +
          "<h3 style='margin:14px 0 6px'>Binary view</h3><pre style='overflow-x:auto'>" +
          h.esc("IP        " + r.binary.ip + "\nMask      " + r.binary.mask +
            "\nNetwork   " + r.binary.network + "\nBroadcast " + r.binary.broadcast) +
          "</pre><p class='note'>The first " + r.prefix + " bits are the network part; the remaining " +
          r.hostBits + " bits identify hosts.</p>");
      } catch (e) {
        lastSummary = "";
        h.show(out, "<p class='note'>⚠️ " + h.esc(e.message || e) + "</p>");
      }
    }
    ipInput.addEventListener("input", render);
    prefixRange.addEventListener("input", function () { prefixInput.value = prefixRange.value; render(); });
    prefixInput.addEventListener("input", function () {
      var v = Number(prefixInput.value);
      if (v >= 0 && v <= 32) prefixRange.value = v;
      render();
    });
    root.append(
      h.field("IPv4 address (CIDR suffix optional)", ipInput),
      h.row(
        h.field("CIDR prefix /0 – /32", prefixRange),
        h.field("Prefix", prefixInput)
      ),
      h.actions(h.copyBtn(function () {
        if (!lastSummary) throw new Error("Enter a valid IP address first.");
        return lastSummary;
      }, "Copy summary")),
      out,
      h.note("Common sizes: /24 = 254 usable hosts (home Wi-Fi), /16 = 65,534, /30 = 2 (router links), /32 = 1 host.")
    );
    render();
  });

  /* ---------- 5. File hash compare ---------- */
  R("file-hash-compare", function (root, h) {
    var slots = [null, null]; /* {file, hash} */
    var out = h.resultBox();
    async function sha256Hex(file) {
      if (!window.crypto || !crypto.subtle || !crypto.subtle.digest)
        throw new Error("SHA-256 needs a secure context (https or localhost) in this browser.");
      var buf = await h.readBuffer(file);
      var digest = await crypto.subtle.digest("SHA-256", buf);
      return Array.prototype.map.call(new Uint8Array(digest), function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("");
    }
    function render() {
      if (!slots[0] && !slots[1]) { out.hidden = true; return; }
      var rows = slots.map(function (s, i) {
        if (!s) return ["File " + (i === 0 ? "A" : "B"), "— not chosen yet —", "—", "—"];
        return ["File " + (i === 0 ? "A" : "B"), s.file.name, h.fmtBytes(s.file.size),
          s.hash || "hashing…"];
      });
      var verdict = "";
      if (slots[0] && slots[1] && slots[0].hash && slots[1].hash) {
        verdict = slots[0].hash === slots[1].hash
          ? "<p style='font-size:1.1em'>✅ <strong>Identical files</strong> — both SHA-256 hashes match exactly, so every byte is the same (even if the names differ).</p>"
          : "<p style='font-size:1.1em'>❌ <strong>Different files</strong> — the SHA-256 hashes do not match, so the contents differ somewhere" +
            (slots[0].file.size === slots[1].file.size ? ", even though the sizes are equal." : ".") + "</p>";
      } else if (slots[0] || slots[1]) {
        verdict = "<p class='note'>Choose the second file to see the verdict.</p>";
      }
      h.show(out, verdict + h.table(["Slot", "Name", "Size", "SHA-256"], rows));
      var btns = [];
      slots.forEach(function (s, i) {
        if (s && s.hash) btns.push(h.copyBtn(function () { return s.hash; },
          "Copy hash " + (i === 0 ? "A" : "B")));
      });
      if (btns.length) out.appendChild(h.actions.apply(null, btns));
    }
    async function setSlot(i, file) {
      slots[i] = { file: file, hash: "" };
      render();
      try {
        slots[i].hash = await sha256Hex(file);
      } catch (e) {
        slots[i] = null;
        render();
        throw e;
      }
      render();
    }
    function dropFor(i, label) {
      return h.fileDrop({
        label: label, accept: "*/*", multiple: true,
        onFiles: async function (files) {
          if (files.length >= 2 && i === 0) {
            await Promise.all([setSlot(0, files[0]), setSlot(1, files[1])]);
            if (files.length > 2) h.toast("Only the first two files were compared.");
          } else {
            await setSlot(i, files[0]);
          }
        }
      });
    }
    root.append(
      h.row(dropFor(0, "Drop file A here (or drop both files here)"),
            dropFor(1, "Drop file B here")),
      h.actions(h.btn("Clear both", function () {
        slots = [null, null]; render();
      }, "ghost")),
      out,
      h.note("Hashes are computed locally with the Web Crypto API — files are never uploaded. Handy for checking a download against a published SHA-256, or confirming two copies are truly identical. Very large files are read into memory, so multi-GB files may be slow.")
    );
  });

  /* ---------- 6. Image metadata batch cleaner ---------- */
  R("image-metadata-batch-cleaner", function (root, h) {
    var files = [], out = h.resultBox();
    function isJpeg(f) { return /jpe?g/i.test(f.type) || /\.jpe?g$/i.test(f.name); }
    function countExif(piexif, dataUrl) {
      try {
        var exif = piexif.load(dataUrl), n = 0;
        ["0th", "Exif", "GPS", "Interop", "1st"].forEach(function (k) {
          if (exif[k]) n += Object.keys(exif[k]).length;
        });
        if (exif.thumbnail) n += 1;
        return n;
      } catch (e) { return 0; }
    }
    root.append(
      h.fileDrop({
        label: "Drop multiple JPEG photos to strip their EXIF metadata",
        accept: "image/jpeg,.jpg,.jpeg", multiple: true,
        onFiles: function (chosen) {
          files = chosen;
          var jpgs = files.filter(isJpeg).length;
          h.show(out, h.statsRow([
            ["Files chosen", files.length],
            ["JPEGs to clean", jpgs],
            ["Skipped (not JPEG)", files.length - jpgs],
            ["Total size", h.fmtBytes(files.reduce(function (s, f) { return s + f.size; }, 0))]
          ]) + h.table(["File", "Size", "Status"], files.map(function (f) {
            return [f.name, h.fmtBytes(f.size), isJpeg(f) ? "Ready" : "Skipped — JPEG only"];
          })) + "<p>Tap <strong>Clean &amp; download ZIP</strong> to remove EXIF (GPS, camera, dates, thumbnail) from every JPEG at once. Pixels and quality are untouched.</p>");
        }
      }),
      h.actions(h.btn("Clean & download ZIP", async function () {
        if (!files.length) throw new Error("Choose some JPEG photos first.");
        var jpgs = files.filter(isJpeg);
        if (!jpgs.length) throw new Error("None of the chosen files is a JPEG. EXIF batch cleaning here supports JPEG only.");
        await Promise.all([h.loadScript(h.CDN.piexif), h.loadScript(h.CDN.jszip)]);
        if (!window.piexif || !window.JSZip) throw new Error("Libraries failed to load. Check your connection and retry.");
        var zip = new window.JSZip(), used = {}, rows = [], cleaned = 0, failed = 0;
        var totalBefore = 0, totalAfter = 0;
        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          if (!isJpeg(f)) { rows.push([f.name, h.fmtBytes(f.size), "—", "Skipped — not a JPEG"]); continue; }
          try {
            var dataUrl = await readDataUrl(f);
            var fields = countExif(window.piexif, dataUrl);
            var cleanUrl = window.piexif.remove(dataUrl);
            var blob = dataUrlToBlob(cleanUrl, "image/jpeg");
            var name = h.baseName(f.name) + "-clean.jpg";
            if (used[name]) { var k = 2; while (used[h.baseName(f.name) + "-clean-" + k + ".jpg"]) k++; name = h.baseName(f.name) + "-clean-" + k + ".jpg"; }
            used[name] = 1;
            zip.file(name, blob);
            cleaned++; totalBefore += f.size; totalAfter += blob.size;
            rows.push([f.name, h.fmtBytes(f.size), h.fmtBytes(blob.size),
              "✅ Cleaned (" + fields + " EXIF field" + (fields === 1 ? "" : "s") + " removed)"]);
          } catch (e) {
            failed++;
            rows.push([f.name, h.fmtBytes(f.size), "—", "❌ Failed: " + (e.message || e)]);
          }
          h.show(out, "<p class='note'>Cleaning " + (i + 1) + " of " + files.length + "…</p>" +
            h.table(["File", "Before", "After", "Status"], rows));
        }
        if (!cleaned) throw new Error("No photos could be cleaned. They may be damaged or not real JPEGs.");
        var zipBlob = await zip.generateAsync({ type: "blob", compression: "STORE" });
        h.download(zipBlob, "cleaned-photos.zip");
        h.show(out, h.statsRow([
          ["Cleaned", cleaned],
          ["Failed / skipped", failed + (files.length - jpgs.length)],
          ["Size before", h.fmtBytes(totalBefore)],
          ["Size after", h.fmtBytes(totalAfter)]
        ]) + h.table(["File", "Before", "After", "Status"], rows) +
        "<p>✅ <strong>cleaned-photos.zip downloaded.</strong> EXIF segments (including GPS and thumbnails) were removed without re-encoding, so image quality is identical. Verify any photo with the EXIF Viewer.</p>");
      })),
      out,
      h.note("JPEG only — PNG/WebP rarely carry EXIF; use the single-photo EXIF Remover for those. Everything happens in your browser; photos are never uploaded.")
    );
  });

  /* ---------- 7. WhatsApp chat analyzer ---------- */
  R("whatsapp-chat-analyzer", function (root, h) {
    var input = h.textarea("Paste your exported WhatsApp chat text here…", 9);
    var out = h.resultBox();
    function analyze() {
      var text = input.value;
      if (!text.trim()) throw new Error("Paste an exported chat, or upload the .txt file first.");
      if (text.length > 20 * 1024 * 1024) throw new Error("That export is over 20 MB of text — trim it to a smaller date range and retry.");
      var s = parseWhatsApp(text);
      var rows = s.participants.map(function (p) {
        return [p.name, h.fmtNum(p.count, 0), p.share.toFixed(1) + "%",
          h.fmtNum(p.words, 0), Math.round(p.avgChars) + " chars",
          h.fmtNum(p.emoji, 0), h.fmtNum(p.media, 0)];
      });
      h.show(out,
        h.statsRow([
          ["Total messages", h.fmtNum(s.total, 0)],
          ["People", s.participants.length],
          ["Days active", h.fmtNum(s.daysActive, 0)],
          ["Total words", h.fmtNum(s.totalWords, 0)],
          ["Avg message", Math.round(s.avgChars) + " chars"],
          ["Emojis", h.fmtNum(s.emoji, 0)],
          ["Media shared", h.fmtNum(s.media, 0)],
          ["Deleted", h.fmtNum(s.deleted, 0)]
        ]) +
        "<p>📅 <strong>" + h.esc(s.firstLabel) + " → " + h.esc(s.lastLabel) + "</strong> · " +
        "Busiest day: <strong>" + h.esc(s.busiestDay.label) + "</strong> (" + h.fmtNum(s.busiestDay.count, 0) + " messages) · " +
        "Busiest hour: <strong>" + h.esc(s.busiestHourLabel) + "</strong> (" + h.fmtNum(s.busiestHourCount, 0) + " messages)" +
        (s.system ? " · " + h.fmtNum(s.system, 0) + " system notices ignored" : "") + "</p>" +
        "<h3 style='margin:14px 0 6px'>Messages per person</h3>" +
        h.table(["Person", "Messages", "Share", "Words", "Avg length", "Emojis", "Media"], rows) +
        "<h3 style='margin:14px 0 6px'>Busiest days</h3>" +
        h.table(["Day", "Messages"], s.topDays.map(function (d) { return [d.label, h.fmtNum(d.count, 0)]; })) +
        "<p class='note'>Emoji counts count each pictograph symbol, so combined emoji (families, flags, skin tones) may count as more than one. Ambiguous dates are read as DD/MM, as in Indian exports.</p>");
    }
    root.append(
      h.note("🔒 Private by design: your chat is counted locally in this browser tab only. Nothing is uploaded, stored or sent anywhere — close the tab and it's gone."),
      h.fileDrop({
        label: "Drop the exported chat .txt file (or paste below)",
        accept: ".txt,text/plain",
        onFiles: async function (files) {
          var f = files[0];
          if (f.size > 20 * 1024 * 1024) throw new Error("That file is over 20 MB — export a smaller chat and retry.");
          input.value = await h.readText(f);
          analyze();
        }
      }),
      h.field("…or paste the chat export", input,
        "In WhatsApp: open chat → ⋮ → More → Export chat → Without media. Android and iPhone formats are both supported."),
      h.actions(
        h.btn("Analyze chat", analyze),
        h.btn("Load sample chat", function () {
          input.value = [
            "12/05/2024, 9:02 am - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.",
            "12/05/2024, 9:03 am - Priya: Good morning! ☀️ Ready for the trip?",
            "12/05/2024, 9:04 am - Rahul: Almost 😄 packing now",
            "12/05/2024, 9:05 am - Priya: Don't forget the charger",
            "12/05/2024, 9:05 am - Priya: And snacks 🍫🍪",
            "12/05/2024, 9:07 am - Rahul: <Media omitted>",
            "13/05/2024, 8:15 pm - Rahul: Reached! The view is amazing 🌄",
            "13/05/2024, 8:16 pm - Priya: Send photos 📸",
            "13/05/2024, 8:17 pm - Priya: <Media omitted>"
          ].join("\n");
          analyze();
        }, "ghost"),
        h.btn("Clear", function () { input.value = ""; out.hidden = true; }, "ghost")
      ),
      out
    );
  });

  /* ---------- 8. PDF word counter ---------- */
  R("pdf-word-counter", function (root, h) {
    var out = h.resultBox(), extracted = "", summary = "";
    var excludeStop = h.checkbox("Exclude common words (the, and, of…) from top words", true);
    var STOP = ("the of and a an in is it you that he was for on are as with his they i at be this have from or one had by words but not what all were we when your can said there use each which she do how their if will up other about out many then them these so some her would make like him into time has look two more write go see number no way could people my than first water been call who oil its now find long down day did get come made may part over new sound take only little work know place year live me back give most very after thing our just name good sentence man think say great where help through much before line right too mean old any same tell boy follow came want show also around form three small set put end does another well large must big even such because turn here why ask went men read need land different home us move try kind hand picture again change off play spell air away animal house point page letter mother answer found study still learn should world high every near add food between own below country plant last school father keep tree never start city earth eye light thought head under story saw left few while along might close something seem next hard open example begin life always those both paper together got group often run am is are was were be been being have has had do does did will would shall should can could may might must to from in on at by with about into through after over between out against during without before under around among").split(" ");
    var stopSet = {};
    STOP.forEach(function (w) { stopSet[w] = 1; });
    function readingTime(words, wpm) {
      var mins = words / wpm;
      if (mins < 1) return "under 1 min";
      if (mins < 60) return Math.round(mins) + " min";
      return Math.floor(mins / 60) + " h " + Math.round(mins % 60) + " min";
    }
    root.append(
      h.fileDrop({
        label: "Drop a PDF to count its words",
        accept: "application/pdf,.pdf",
        onFiles: async function (files) {
          var file = files[0];
          if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf")
            throw new Error("Please choose a PDF file.");
          h.show(out, "<p class='note'>Reading “" + h.esc(file.name) + "” locally…</p>");
          await h.loadScript(h.CDN.pdfJs);
          var pdfjsLib = window.pdfjsLib;
          if (!pdfjsLib) throw new Error("PDF library failed to load. Check your connection and retry.");
          pdfjsLib.GlobalWorkerOptions.workerSrc = h.CDN.pdfJsWorker;
          var bytes = await h.readBuffer(file);
          var doc;
          try {
            doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
          } catch (e) {
            if (e && e.name === "PasswordException")
              throw new Error("This PDF is password-protected. Remove the password first, then try again.");
            throw new Error("Could not open this PDF. It may be damaged.");
          }
          var pages = doc.numPages, pageTexts = [];
          for (var p = 1; p <= pages; p++) {
            var page = await doc.getPage(p);
            var tc = await page.getTextContent();
            var line = "";
            tc.items.forEach(function (item) {
              line += item.str + (item.hasEOL ? "\n" : " ");
            });
            pageTexts.push(line.trim());
            if (p % 10 === 0 || p === pages)
              h.show(out, "<p class='note'>Extracting text… page " + p + " of " + pages + "</p>");
          }
          try { await doc.destroy(); } catch (e) { /* ignore */ }
          extracted = pageTexts.join("\n\n");
          var words = extracted.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
          if (!words.length) {
            summary = "";
            h.show(out, h.statsRow([["File", file.name], ["Pages", pages], ["Words", 0]]) +
              "<p>⚠️ <strong>No selectable text found.</strong> This looks like a scanned/image PDF — run it through an OCR tool first, then count again.</p>");
            return;
          }
          var counts = {};
          words.forEach(function (w) {
            var key = w.toLowerCase();
            counts[key] = (counts[key] || 0) + 1;
          });
          var top = Object.keys(counts)
            .filter(function (w) { return w.length >= 3 && (!excludeStop.input.checked || !stopSet[w]); })
            .sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); })
            .slice(0, 20);
          var chars = extracted.length;
          var charsNoSpace = extracted.replace(/\s/g, "").length;
          summary = file.name + ": " + words.length + " words, " + pages + " pages, " +
            chars + " characters, reading time about " + readingTime(words.length, 200) + ".";
          h.show(out,
            h.statsRow([
              ["Words", h.fmtNum(words.length, 0)],
              ["Pages", pages],
              ["Characters", h.fmtNum(chars, 0)],
              ["Characters (no spaces)", h.fmtNum(charsNoSpace, 0)],
              ["Avg words / page", h.fmtNum(Math.round(words.length / pages), 0)],
              ["Reading time (200 wpm)", readingTime(words.length, 200)],
              ["Speaking time (130 wpm)", readingTime(words.length, 130)],
              ["Unique words", h.fmtNum(Object.keys(counts).length, 0)]
            ]) +
            (top.length
              ? "<h3 style='margin:14px 0 6px'>Top words</h3>" + h.table(
                  ["Word", "Count", "Share"],
                  top.map(function (w) {
                    return [w, h.fmtNum(counts[w], 0), (counts[w] / words.length * 100).toFixed(2) + "%"];
                  }))
              : "<p class='note'>No words long enough for a top-words list.</p>"));
          out.appendChild(h.actions(
            h.copyBtn(function () { return summary; }, "Copy summary"),
            h.btn("Download extracted text (.txt)", function () {
              h.downloadText(extracted, h.baseName(file.name) + "-text.txt");
            }, "ghost")
          ));
        }
      }),
      excludeStop.wrap,
      out,
      h.note("Text is extracted in your browser with pdf.js — the PDF is never uploaded. Scanned PDFs without a text layer need OCR first.")
    );
  });

  /* ---------- 9. Image to ASCII art ---------- */
  R("image-to-ascii-art", function (root, h) {
    var CHARSETS = {
      detailed: "$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,\"^`'. ",
      simple: "@%#*+=-:. ",
      blocks: "█▓▒░ ",
      binary: "10",
      letters: "MNHQ$OC?7>!:-;. "
    };
    var loaded = null, art = "";
    var widthRange = h.range(30, 220, 100, 2);
    var widthLabel = h.el("span", "hint", "100 characters wide");
    var charsetSel = h.select([
      ["detailed", "Detailed (70 shades)"],
      ["simple", "Simple (@%#*+=-:.)"],
      ["blocks", "Blocks (█▓▒░)"],
      ["letters", "Letters"],
      ["binary", "Binary (1 / 0)"]
    ], "detailed");
    var invert = h.checkbox("Invert (for dark backgrounds)", false);
    var contrastRange = h.range(-50, 50, 0, 1);
    var out = h.resultBox();
    function generate() {
      if (!loaded) return;
      var targetW = Number(widthRange.value);
      widthLabel.textContent = targetW + " characters wide";
      /* Terminal characters are about twice as tall as wide. */
      var targetH = Math.max(1, Math.round(targetW * (loaded.h / loaded.w) * 0.5));
      var c = h.canvas(targetW, targetH), x = c.getContext("2d");
      x.fillStyle = "#ffffff";
      x.fillRect(0, 0, targetW, targetH);
      x.drawImage(loaded.img, 0, 0, targetW, targetH);
      var data = x.getImageData(0, 0, targetW, targetH).data;
      var chars = CHARSETS[charsetSel.value] || CHARSETS.detailed;
      var contrast = Number(contrastRange.value) / 100; /* -0.5 … 0.5 */
      var lines = [];
      for (var yy = 0; yy < targetH; yy++) {
        var line = "";
        for (var xx = 0; xx < targetW; xx++) {
          var i = (yy * targetW + xx) * 4;
          var lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
          lum = Math.min(1, Math.max(0, (lum - 0.5) * (1 + contrast) + 0.5));
          var idx = Math.round(lum * (chars.length - 1));
          if (!invert.input.checked) idx = chars.length - 1 - idx;
          line += chars.charAt(idx);
        }
        lines.push(line.replace(/\s+$/, ""));
      }
      art = lines.join("\n");
      out.innerHTML = "";
      out.hidden = false;
      var head = h.el("div");
      head.innerHTML = h.statsRow([
        ["Image", loaded.file.name],
        ["Art size", targetW + " × " + targetH + " characters"],
        ["Characters used", h.fmtNum(art.replace(/\n/g, "").length, 0)]
      ]);
      out.appendChild(head);
      var pre = h.el("pre");
      pre.textContent = art;
      pre.style.cssText = "overflow:auto;line-height:1;font-size:7px;letter-spacing:0;" +
        (invert.input.checked ? "background:#111;color:#eee;padding:10px;border-radius:8px" : "");
      out.appendChild(pre);
    }
    [widthRange, contrastRange].forEach(function (r) { r.addEventListener("input", generate); });
    charsetSel.addEventListener("change", generate);
    invert.input.addEventListener("change", generate);
    root.append(
      h.fileDrop({
        label: "Drop an image to turn into ASCII art",
        accept: "image/*",
        onFiles: async function (files) {
          loaded = await h.loadImage(files[0]);
          generate();
        }
      }),
      h.row(
        h.field("Width", widthRange),
        h.field("Character set", charsetSel)
      ),
      widthLabel,
      h.field("Contrast", contrastRange),
      invert.wrap,
      h.actions(
        h.copyBtn(function () {
          if (!art) throw new Error("Choose an image first.");
          return art;
        }, "Copy ASCII art"),
        h.btn("Download .txt", function () {
          if (!art) throw new Error("Choose an image first.");
          h.downloadText(art + "\n", h.baseName(loaded.file.name) + "-ascii.txt");
        })
      ),
      out,
      h.note("Best with bold, high-contrast images and logos. Paste into a monospace font (code editor, terminal, README) so the proportions line up. Processed locally — nothing is uploaded.")
    );
  });
})();
