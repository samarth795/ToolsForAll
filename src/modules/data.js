/* ToolsForAll — Excel & Data tools. Browser-only (SheetJS via CDN). */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function loadXlsx(h) { return h.loadScript(h.CDN.xlsx); }
  function downloadXlsx(h, rows, filename, sheetName) {
    var ws = XLSX.utils.aoa_to_sheet(rows);
    /* auto column widths (capped) */
    var widths = [];
    rows.slice(0, 200).forEach(function (r) {
      r.forEach(function (c, i) { widths[i] = Math.min(48, Math.max(widths[i] || 10, String(c == null ? "" : c).length + 2)); });
    });
    ws["!cols"] = widths.map(function (w) { return { wch: w }; });
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (sheetName || "Sheet1").slice(0, 31) || "Sheet1");
    var buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    h.download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
  }
  function preview(h, rows, limit) {
    if (!rows.length) return "<p class='note'>No rows.</p>";
    var head = rows[0].map(function (c, i) { return c === "" || c == null ? "Column " + (i + 1) : String(c); });
    var body = rows.slice(1, 1 + (limit || 10)).map(function (r) {
      return head.map(function (_, i) { return r[i] == null ? "" : String(r[i]); });
    });
    var more = rows.length - 1 - body.length;
    return h.table(head, body) + (more > 0 ? "<p class='note'>…and " + h.fmtNum(more, 0) + " more row(s).</p>" : "");
  }
  function inferCell(v) {
    if (typeof v !== "string") return v;
    var t = v.trim();
    if (/^-?\d+(\.\d+)?$/.test(t) && !/^0\d/.test(t)) return Number(t);
    if (/^(true|false)$/i.test(t)) return t.toLowerCase() === "true";
    return v;
  }
  function stats(h, rows) {
    return h.statsRow([["Rows (incl. header)", h.fmtNum(rows.length, 0)],
      ["Data rows", h.fmtNum(Math.max(0, rows.length - 1), 0)],
      ["Columns", rows.length ? rows[0].length : 0]]);
  }
  /* Shared Excel-file picker: drop -> sheet select -> callback(rows, sheetName, fileName) */
  function excelPicker(root, h, onSheet) {
    var state = { wb: null, name: "" };
    var sheetSel = h.select([["", "— choose a file first —"]], "");
    var sheetField = h.field("Sheet", sheetSel); sheetField.hidden = true;
    function emit() {
      if (!state.wb) return;
      var ws = state.wb.Sheets[sheetSel.value];
      var rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
      rows = rows.filter(function (r) { return r.some(function (c) { return c !== "" && c != null; }); });
      onSheet(rows, sheetSel.value, state.name, ws);
    }
    var drop = h.fileDrop({ label: "Drop an Excel file (.xlsx, .xls, .ods) or click to choose",
      accept: ".xlsx,.xls,.ods,.csv", onFiles: async function (files) {
        await loadXlsx(h);
        var f = files[0];
        state.wb = XLSX.read(await h.readBuffer(f), { type: "array", cellDates: true });
        state.name = f.name;
        sheetSel.innerHTML = "";
        state.wb.SheetNames.forEach(function (n) {
          var o = h.el("option", null, h.esc(n)); o.value = n; sheetSel.appendChild(o);
        });
        sheetField.hidden = state.wb.SheetNames.length < 2;
        h.toast("Loaded " + f.name);
        emit();
      } });
    sheetSel.addEventListener("change", emit);
    root.append(drop, sheetField);
    return state;
  }
  /* Shared CSV source: paste textarea + file drop, callback(text, fileName) */
  function csvSource(root, h, label, onText) {
    var ta = h.textarea("…or paste CSV data here\nname,city,score\nAsha,Pune,91", 7);
    ta.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; ta.style.fontSize = "13.5px";
    var drop = h.fileDrop({ label: label || "Drop a CSV file or click to choose", accept: ".csv,.txt,.tsv",
      onFiles: async function (files) {
        var f = files[0], text = await h.readText(f);
        ta.value = text.length > 200000 ? text.slice(0, 200000) : text;
        onText(text, f.name);
      } });
    var timer;
    ta.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () { onText(ta.value, "pasted.csv"); }, 250);
    });
    root.append(drop, h.field("CSV data", ta));
    return ta;
  }

  /* ---------------- csv-to-excel ---------------- */
  R("csv-to-excel", function (root, h) {
    var rows = [], fileName = "data", box = h.resultBox();
    var sheetName = h.input("text", "Sheet1");
    var infer = h.checkbox("Convert numbers & dates to real Excel values", true);
    csvSource(root, h, "Drop a CSV file to convert to Excel", function (text, name) {
      rows = h.parseCsv(text); fileName = h.baseName(name) || "data";
      if (!rows.length) { box.hidden = true; return; }
      h.show(box, stats(h, rows) + preview(h, rows));
    });
    root.append(h.row(h.field("Sheet name", sheetName)), h.row(infer.wrap),
      h.actions(h.btn("Download Excel (.xlsx)", async function () {
        if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
        await loadXlsx(h);
        var out = infer.input.checked ? rows.map(function (r, i) { return i === 0 ? r : r.map(inferCell); }) : rows;
        downloadXlsx(h, out, fileName + ".xlsx", sheetName.value.trim() || "Sheet1");
        h.toast("Excel file downloaded");
      })), box);
  });

  /* ---------------- excel-to-csv ---------------- */
  R("excel-to-csv", function (root, h) {
    var rows = [], fileName = "data", sheet = "Sheet1", box = h.resultBox();
    excelPicker(root, h, function (r, sheetName, name) {
      rows = r; sheet = sheetName; fileName = h.baseName(name) || "data";
      if (!rows.length) { h.show(box, "<p class='note'>That sheet looks empty.</p>"); return; }
      h.show(box, stats(h, rows) + preview(h, rows));
    });
    root.append(h.actions(
      h.btn("Download CSV", function () {
        if (!rows.length) throw new Error("Choose an Excel file first.");
        h.downloadText(h.toCsv(rows), fileName + "-" + sheet + ".csv", "text/csv;charset=utf-8");
      }),
      h.copyBtn(function () { if (!rows.length) throw new Error("Choose an Excel file first."); return h.toCsv(rows); }, "Copy CSV")),
      box);
  });

  /* ---------------- merge-csv ---------------- */
  R("merge-csv", function (root, h) {
    var files = [], box = h.resultBox();
    var mode = h.select([["same-header", "Files share the same header — keep it once"],
      ["keep-all", "Keep every row exactly as-is"], ["no-header", "Files have no header row"]], "same-header");
    var addSource = h.checkbox("Add a “source_file” column", false);
    function merged() {
      var out = [];
      files.forEach(function (f, idx) {
        var rows = h.parseCsv(f.text);
        if (!rows.length) return;
        var start = (mode.value === "same-header" && idx > 0) ? 1 : 0;
        for (var i = start; i < rows.length; i++) {
          var r = rows[i].slice();
          if (addSource.input.checked) r.push(i === 0 && idx === 0 && mode.value !== "no-header" ? "source_file" : f.name);
          out.push(r);
        }
      });
      return out;
    }
    function render() {
      if (!files.length) { box.hidden = true; return; }
      var m = merged();
      h.show(box, h.table(["File", "Rows"], files.map(function (f) { return [f.name, h.parseCsv(f.text).length]; })) +
        stats(h, m) + preview(h, m));
    }
    var drop = h.fileDrop({ label: "Drop multiple CSV files (or click to choose several)", accept: ".csv,.txt", multiple: true,
      onFiles: async function (list) {
        for (var i = 0; i < list.length; i++) files.push({ name: list[i].name, text: await h.readText(list[i]) });
        render();
      } });
    root.append(drop, h.row(h.field("Header handling", mode)), h.row(addSource.wrap),
      h.actions(h.btn("Download merged CSV", function () {
          if (!files.length) throw new Error("Add at least one CSV file first.");
          h.downloadText(h.toCsv(merged()), "merged.csv", "text/csv;charset=utf-8");
        }),
        h.btn("Clear files", function () { files = []; render(); }, "danger")),
      box);
    on([mode, addSource.input], render);
  });

  /* ---------------- split-csv ---------------- */
  R("split-csv", function (root, h) {
    var rows = [], fileName = "data", box = h.resultBox();
    var perFile = h.input("number", 1000); perFile.min = 1;
    var header = h.checkbox("First row is a header — repeat it in every file", true);
    function parts() {
      var n = Math.max(1, parseInt(perFile.value, 10) || 1000);
      var head = header.input.checked && rows.length ? rows[0] : null;
      var data = head ? rows.slice(1) : rows, out = [];
      for (var i = 0; i < data.length; i += n) out.push((head ? [head] : []).concat(data.slice(i, i + n)));
      return out;
    }
    function render() {
      if (!rows.length) { box.hidden = true; return; }
      var p = parts();
      h.show(box, h.statsRow([["Total rows", h.fmtNum(rows.length, 0)], ["Files created", p.length],
        ["Rows per file", h.fmtNum(parseInt(perFile.value, 10) || 1000, 0)]]) + preview(h, rows, 5));
    }
    csvSource(root, h, "Drop a big CSV file to split", function (text, name) {
      rows = h.parseCsv(text); fileName = h.baseName(name) || "data"; render();
    });
    root.append(h.row(h.field("Data rows per file", perFile)), h.row(header.wrap),
      h.actions(h.btn("Download ZIP of CSV files", async function () {
        if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
        var p = parts();
        if (p.length === 1) { h.downloadText(h.toCsv(p[0]), fileName + "-part-1.csv", "text/csv;charset=utf-8"); return; }
        await h.loadScript(h.CDN.jszip);
        var zip = new JSZip(), pad = String(p.length).length;
        p.forEach(function (part, i) {
          zip.file(fileName + "-part-" + String(i + 1).padStart(pad, "0") + ".csv", h.toCsv(part));
        });
        var blob = await zip.generateAsync({ type: "blob" });
        h.download(blob, fileName + "-split.zip");
        h.toast("ZIP with " + p.length + " CSV files downloaded");
      })), box);
    on([perFile, header.input], render);
  });

  /* ---------------- csv-remove-duplicates ---------------- */
  R("csv-remove-duplicates", function (root, h) {
    var rows = [], fileName = "data", box = h.resultBox();
    var column = h.select([["__all__", "Entire row"]], "__all__");
    var cs = h.checkbox("Case-sensitive", false), trim = h.checkbox("Ignore surrounding spaces", true);
    function deduped() {
      if (!rows.length) return [];
      var head = rows[0], data = rows.slice(1), seen = {}, out = [head], col = column.value;
      data.forEach(function (r) {
        var keyCells = col === "__all__" ? r : [r[+col] == null ? "" : r[+col]];
        var key = keyCells.map(function (c) {
          var s = String(c == null ? "" : c);
          if (trim.input.checked) s = s.trim();
          return cs.input.checked ? s : s.toLowerCase();
        }).join("\u0001");
        if (!seen[key]) { seen[key] = 1; out.push(r); }
      });
      return out;
    }
    function render() {
      if (!rows.length) { box.hidden = true; return; }
      var out = deduped();
      h.show(box, h.statsRow([["Original data rows", h.fmtNum(rows.length - 1, 0)],
        ["After de-duplication", h.fmtNum(out.length - 1, 0)],
        ["Duplicates removed", h.fmtNum(rows.length - out.length, 0)]]) + preview(h, out));
    }
    csvSource(root, h, "Drop a CSV file", function (text, name) {
      rows = h.parseCsv(text); fileName = h.baseName(name) || "data";
      column.innerHTML = "";
      var all = h.el("option", null, "Entire row"); all.value = "__all__"; column.appendChild(all);
      (rows[0] || []).forEach(function (c, i) {
        var o = h.el("option", null, h.esc("Column: " + (c || ("Column " + (i + 1))))); o.value = String(i); column.appendChild(o);
      });
      render();
    });
    root.append(h.row(h.field("Duplicates based on", column)), h.row(cs.wrap, trim.wrap),
      h.actions(h.btn("Download cleaned CSV", function () {
        if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
        h.downloadText(h.toCsv(deduped()), fileName + "-deduped.csv", "text/csv;charset=utf-8");
      })), box);
    on([column, cs.input, trim.input], render);
  });

  /* ---------------- csv-viewer ---------------- */
  R("csv-viewer", function (root, h) {
    var rows = [], fileName = "data", box = h.resultBox();
    var search = h.input("search", "", "Filter rows…");
    var LIMIT = 500;
    function collect() {
      /* read edits back from the DOM into rows (only rendered rows) */
      Array.prototype.forEach.call(box.querySelectorAll("tbody tr[data-i]"), function (tr) {
        var i = +tr.getAttribute("data-i");
        Array.prototype.forEach.call(tr.querySelectorAll("td[data-j]"), function (td) {
          rows[i][+td.getAttribute("data-j")] = td.textContent;
        });
      });
    }
    function render() {
      if (!rows.length) { box.hidden = true; return; }
      var q = search.value.trim().toLowerCase();
      var head = rows[0], shown = 0, bodyHtml = "";
      for (var i = 1; i < rows.length && shown < LIMIT; i++) {
        if (q && rows[i].join(" ").toLowerCase().indexOf(q) < 0) continue;
        bodyHtml += "<tr data-i='" + i + "'>" + head.map(function (_, j) {
          return "<td data-j='" + j + "' contenteditable='true' spellcheck='false'>" + h.esc(rows[i][j] == null ? "" : rows[i][j]) + "</td>";
        }).join("") + "<td><button type='button' class='btn danger' data-del='" + i + "' style='padding:4px 10px;font-size:13px'>✕</button></td></tr>";
        shown++;
      }
      h.show(box, h.statsRow([["Data rows", h.fmtNum(rows.length - 1, 0)], ["Columns", head.length],
          ["Rows shown", shown + (rows.length - 1 > shown ? " (first " + LIMIT + " — filter to see others; all rows are kept for download)" : "")]]) +
        "<p class='note'>Click any cell to edit it. Header row is not editable here.</p>" +
        "<div class='table-wrap'><table><thead><tr>" +
        head.map(function (c, j) { return "<th>" + h.esc(c || ("Column " + (j + 1))) + "</th>"; }).join("") +
        "<th></th></tr></thead><tbody>" + bodyHtml + "</tbody></table></div>");
      Array.prototype.forEach.call(box.querySelectorAll("[data-del]"), function (b) {
        b.addEventListener("click", function () { collect(); rows.splice(+b.getAttribute("data-del"), 1); render(); });
      });
    }
    csvSource(root, h, "Drop a CSV file to view & edit", function (text, name) {
      rows = h.parseCsv(text); fileName = h.baseName(name) || "data";
      if (rows.length) { var w = rows[0].length; rows.forEach(function (r) { while (r.length < w) r.push(""); }); }
      render();
    });
    var timer;
    search.addEventListener("input", function () { collect(); clearTimeout(timer); timer = setTimeout(render, 200); });
    root.append(h.field("Search / filter", search),
      h.actions(
        h.btn("Download edited CSV", function () {
          if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
          collect();
          h.downloadText(h.toCsv(rows), fileName + "-edited.csv", "text/csv;charset=utf-8");
        }),
        h.btn("＋ Add row", function () {
          if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
          collect(); rows.push(rows[0].map(function () { return ""; })); search.value = ""; render();
        }, "ghost"),
        h.btn("＋ Add column", function () {
          if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
          collect();
          rows[0].push("column" + (rows[0].length + 1));
          for (var i = 1; i < rows.length; i++) rows[i].push("");
          render();
        }, "ghost")),
      box);
  });

  /* ---------------- excel-to-json ---------------- */
  R("excel-to-json", function (root, h) {
    var rows = [], fileName = "data", sheet = "Sheet1", box = h.resultBox();
    var out = h.textarea("JSON will appear here…", 12); out.readOnly = true;
    out.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; out.style.fontSize = "13px";
    var header = h.checkbox("First row is header (array of objects)", true),
        pretty = h.checkbox("Pretty print", true);
    function render() {
      if (!rows.length) { out.value = ""; box.hidden = true; return; }
      var result;
      if (header.input.checked) {
        var keys = rows[0].map(function (k, i) { return String(k).trim() || ("column" + (i + 1)); });
        result = rows.slice(1).map(function (r) {
          var o = {};
          keys.forEach(function (k, i) {
            var v = r[i] == null ? "" : r[i];
            o[k] = v instanceof Date ? v.toISOString() : v;
          });
          return o;
        });
      } else {
        result = rows.map(function (r) { return r.map(function (v) { return v instanceof Date ? v.toISOString() : v; }); });
      }
      out.value = JSON.stringify(result, null, pretty.input.checked ? 2 : 0);
      h.show(box, stats(h, rows) + preview(h, rows, 5));
    }
    excelPicker(root, h, function (r, sheetName, name) {
      rows = r; sheet = sheetName; fileName = h.baseName(name) || "data"; render();
    });
    root.append(h.row(header.wrap, pretty.wrap), h.field("JSON output", out),
      h.actions(h.copyBtn(function () { if (!out.value) throw new Error("Choose an Excel file first."); return out.value; }, "Copy JSON"),
        h.btn("Download .json", function () {
          if (!out.value) throw new Error("Choose an Excel file first.");
          h.downloadText(out.value, fileName + "-" + sheet + ".json", "application/json");
        }, "ghost")),
      box);
    on([header.input, pretty.input], render);
  });

  /* ---------------- json-to-excel ---------------- */
  R("json-to-excel", function (root, h) {
    var ta = h.textarea('Paste a JSON array of objects…\n[{"name":"Asha","city":"Pune","score":91},{"name":"Ravi","city":"Delhi","score":85}]', 9);
    ta.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; ta.style.fontSize = "13.5px";
    var rows = [], fileName = "data", box = h.resultBox();
    var sheetName = h.input("text", "Sheet1");
    var flatten = h.checkbox("Flatten nested objects (address.city)", true);
    function flattenObj(o, prefix, out) {
      Object.keys(o).forEach(function (k) {
        var key = prefix ? prefix + "." + k : k, v = o[k];
        if (v && typeof v === "object" && !Array.isArray(v) && flatten.input.checked) flattenObj(v, key, out);
        else out[key] = (v && typeof v === "object") ? JSON.stringify(v) : v;
      });
      return out;
    }
    function render() {
      rows = [];
      if (!ta.value.trim()) { box.hidden = true; return; }
      try {
        var v = JSON.parse(ta.value);
        if (!Array.isArray(v)) v = [v];
        if (!v.length) throw new Error("The JSON array is empty.");
        if (v.every(function (x) { return Array.isArray(x); })) rows = v;
        else {
          var flat = v.map(function (o) {
            return (o && typeof o === "object" && !Array.isArray(o)) ? flattenObj(o, "", {}) : { value: o };
          });
          var keys = [];
          flat.forEach(function (o) { Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
          rows = [keys].concat(flat.map(function (o) { return keys.map(function (k) { return o[k] == null ? "" : o[k]; }); }));
        }
        h.show(box, stats(h, rows) + preview(h, rows));
      } catch (e) { h.show(box, "<p class='note'>⚠️ " + h.esc(e.message.indexOf("JSON") >= 0 || e instanceof SyntaxError ? "Invalid JSON: " + e.message : e.message) + "</p>"); }
    }
    var drop = h.fileDrop({ label: "Drop a .json file or click to choose", accept: ".json,.txt",
      onFiles: async function (files) {
        ta.value = await h.readText(files[0]); fileName = h.baseName(files[0].name) || "data"; render();
      } });
    var timer;
    ta.addEventListener("input", function () { clearTimeout(timer); timer = setTimeout(render, 250); });
    root.append(drop, h.field("JSON data", ta),
      h.row(h.field("Sheet name", sheetName)), h.row(flatten.wrap),
      h.actions(h.btn("Download Excel (.xlsx)", async function () {
        render();
        if (!rows.length) throw new Error("Paste valid JSON (an array of objects) first.");
        await loadXlsx(h);
        downloadXlsx(h, rows, fileName + ".xlsx", sheetName.value.trim() || "Sheet1");
        h.toast("Excel file downloaded");
      })), box);
    flatten.input.addEventListener("change", render);
  });
})();
