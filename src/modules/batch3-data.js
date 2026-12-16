/* ToolsForAll — Batch 3 CSV/data tools. Browser-only, nothing uploaded. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }

  /* Shared CSV source: paste textarea + file drop, callback(text, fileName).
     Mirrors the pattern in data.js so the pages look and behave the same. */
  function csvSource(root, h, label, onText) {
    var ta = h.textarea("…or paste CSV data here\nname,city,score\nAsha,Pune,91", 7);
    ta.style.fontFamily = "ui-monospace,Menlo,Consolas,monospace"; ta.style.fontSize = "13.5px";
    var drop = h.fileDrop({ label: label || "Drop a CSV file or click to choose", accept: ".csv,.txt,.tsv",
      onFiles: async function (files) {
        var f = files[0], text = await h.readText(f);
        ta.value = text.length > 200000 ? text.slice(0, 200000) : text;
        if (text.length > 200000) h.toast("Large file loaded in full — the paste box only shows the first part.");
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
  function widthOf(rows) {
    return rows.reduce(function (w, r) { return Math.max(w, r.length); }, 0);
  }
  /* Preview treating rows[0] as the header, capped, with a "more rows" note. */
  function preview(h, rows, limit) {
    if (!rows.length) return "<p class='note'>No rows.</p>";
    var w = widthOf(rows);
    var head = [];
    for (var j = 0; j < w; j++) {
      var c = rows[0][j];
      head.push(c === "" || c == null ? "Column " + (j + 1) : String(c));
    }
    var body = rows.slice(1, 1 + (limit || 10)).map(function (r) {
      return head.map(function (_, i) { return r[i] == null ? "" : String(r[i]); });
    });
    var more = rows.length - 1 - body.length;
    return h.table(head, body) + (more > 0 ? "<p class='note'>Preview shows the first " + body.length +
      " data row(s) — …and " + h.fmtNum(more, 0) + " more row(s) are included in the download.</p>" : "");
  }

  /* ---------------- csv-column-extractor ---------------- */
  R("csv-column-extractor", function (root, h) {
    var rows = [], fileName = "data", box = h.resultBox();
    var header = h.checkbox("First row is a header", true);
    var colWrap = h.el("div");
    var checks = []; /* [{index, input}] in column order */
    var selected = {}; /* index -> true/false, preserved across header toggle */

    function colLabel(j) {
      if (!header.input.checked) return "Column " + (j + 1);
      var name = rows.length && rows[0][j] != null ? String(rows[0][j]).trim() : "";
      if (!name) return "Column " + (j + 1);
      /* Disambiguate duplicate header names so users can tell columns apart. */
      var dup = rows[0].filter(function (c) { return String(c == null ? "" : c).trim() === name; }).length > 1;
      return dup ? name + " (column " + (j + 1) + ")" : name;
    }
    function selectedIdx() {
      return checks.filter(function (c) { return c.input.checked; }).map(function (c) { return c.index; });
    }
    function extracted() {
      var idx = selectedIdx();
      return rows.map(function (r) {
        return idx.map(function (j) { return r[j] == null ? "" : r[j]; });
      });
    }
    function buildChecks() {
      colWrap.innerHTML = "";
      checks = [];
      if (!rows.length) {
        colWrap.appendChild(h.note("Add CSV data above and its columns will appear here as checkboxes."));
        return;
      }
      var w = widthOf(rows), wraps = [];
      for (var j = 0; j < w; j++) {
        (function (j) {
          var cb = h.checkbox(colLabel(j), selected[j] !== false);
          cb.input.addEventListener("change", function () { selected[j] = cb.input.checked; render(); });
          checks.push({ index: j, input: cb.input });
          wraps.push(cb.wrap);
        })(j);
      }
      colWrap.appendChild(h.row.apply(null, wraps));
    }
    function render() {
      if (!rows.length) { box.hidden = true; return; }
      var idx = selectedIdx(), w = widthOf(rows);
      var stats = h.statsRow([["Rows (incl. header)", h.fmtNum(rows.length, 0)],
        ["Columns in file", h.fmtNum(w, 0)], ["Columns selected", h.fmtNum(idx.length, 0)]]);
      if (!idx.length) {
        h.show(box, stats + "<p class='note'>⚠️ No columns selected — tick at least one column to preview and download.</p>");
        return;
      }
      var out = extracted(), html;
      if (header.input.checked) {
        html = preview(h, out, 10);
      } else {
        var head = idx.map(function (j) { return colLabel(j); });
        var body = out.slice(0, 10).map(function (r) {
          return head.map(function (_, i) { return r[i] == null ? "" : String(r[i]); });
        });
        var more = out.length - body.length;
        html = h.table(head, body) + (more > 0 ? "<p class='note'>Preview shows the first " + body.length +
          " row(s) — …and " + h.fmtNum(more, 0) + " more row(s) are included in the download.</p>" : "");
      }
      h.show(box, stats + html);
    }
    function needOutput() {
      if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
      if (!selectedIdx().length) throw new Error("Select at least one column first.");
      return h.toCsv(extracted());
    }
    csvSource(root, h, "Drop a CSV file to extract columns from", function (text, name) {
      rows = h.parseCsv(text); fileName = h.baseName(name) || "data";
      selected = {}; /* new data: every column selected by default */
      buildChecks();
      render();
    });
    root.append(
      h.row(header.wrap),
      h.field("Columns to keep", colWrap, "Tick the columns you want in the downloaded CSV. All are selected by default."),
      h.actions(
        h.btn("Select all", function () {
          if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
          checks.forEach(function (c) { c.input.checked = true; selected[c.index] = true; });
          render();
        }, "ghost"),
        h.btn("Select none", function () {
          if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
          checks.forEach(function (c) { c.input.checked = false; selected[c.index] = false; });
          render();
        }, "ghost")),
      h.actions(
        h.btn("Download CSV with selected columns", function () {
          h.downloadText(needOutput(), fileName + "-columns.csv", "text/csv;charset=utf-8");
          h.toast("CSV downloaded");
        }),
        h.copyBtn(needOutput, "Copy CSV")),
      box
    );
    header.input.addEventListener("change", function () { buildChecks(); render(); });
    buildChecks();
  });

  /* ---------------- transpose-csv ---------------- */
  R("transpose-csv", function (root, h) {
    var rows = [], fileName = "data", box = h.resultBox();
    var PREVIEW_ROWS = 20, PREVIEW_COLS = 20;

    function transposed() {
      var w = widthOf(rows), out = [];
      for (var j = 0; j < w; j++) {
        var r = [];
        for (var i = 0; i < rows.length; i++) r.push(rows[i][j] == null ? "" : rows[i][j]);
        out.push(r);
      }
      return out;
    }
    function render() {
      if (!rows.length) { box.hidden = true; return; }
      var out = transposed();
      var w = widthOf(rows);
      var ragged = rows.filter(function (r) { return r.length < w; }).length;
      var head = (out[0] || []).slice(0, PREVIEW_COLS).map(function (c, i) {
        return c === "" || c == null ? "Column " + (i + 1) : String(c);
      });
      var body = out.slice(1, PREVIEW_ROWS).map(function (r) {
        return head.map(function (_, i) { return r[i] == null ? "" : String(r[i]); });
      });
      var notes = "";
      if (out.length > PREVIEW_ROWS || (out[0] || []).length > PREVIEW_COLS) {
        notes += "<p class='note'>Preview is capped at the first " + Math.min(PREVIEW_ROWS, out.length) +
          " row(s) and " + Math.min(PREVIEW_COLS, (out[0] || []).length) +
          " column(s) of the transposed result — the download contains everything (" +
          h.fmtNum(out.length, 0) + " rows × " + h.fmtNum((out[0] || []).length, 0) + " columns).</p>";
      }
      if (ragged) {
        notes += "<p class='note'>" + h.fmtNum(ragged, 0) + " row(s) in your CSV were shorter than the widest row (" +
          h.fmtNum(w, 0) + " columns) and were padded with empty cells before transposing.</p>";
      }
      h.show(box,
        h.statsRow([["Original rows", h.fmtNum(rows.length, 0)], ["Original columns", h.fmtNum(w, 0)],
          ["Transposed rows", h.fmtNum(out.length, 0)],
          ["Transposed columns", h.fmtNum((out[0] || []).length, 0)]]) +
        (out.length ? h.table(head, body) : "<p class='note'>Nothing to transpose.</p>") + notes);
    }
    function needOutput() {
      if (!rows.length) throw new Error("Add a CSV file or paste CSV data first.");
      return h.toCsv(transposed());
    }
    csvSource(root, h, "Drop a CSV file to transpose", function (text, name) {
      rows = h.parseCsv(text); fileName = h.baseName(name) || "data";
      render();
    });
    root.append(
      h.actions(
        h.btn("Download transposed CSV", function () {
          h.downloadText(needOutput(), fileName + "-transposed.csv", "text/csv;charset=utf-8");
          h.toast("Transposed CSV downloaded");
        }),
        h.copyBtn(needOutput, "Copy CSV")),
      box,
      h.note("Transposing swaps rows and columns: your first column becomes the first row, and so on. Short (ragged) rows are padded with empty cells so nothing is lost.")
    );
  });
})();
