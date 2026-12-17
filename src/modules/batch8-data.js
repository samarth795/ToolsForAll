/* ToolsForAll batch 8 (Excel & Data): Excel Power Pack.
   Merge / dedupe / join (VLOOKUP-style) / split-by-column across multiple
   XLSX & CSV files. Everything is parsed and built in the browser. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function cellStr(v) { return v == null ? "" : String(v); }
  function headersOf(rows) {
    if (!rows.length) return [];
    var w = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0), out = [];
    for (var i = 0; i < w; i++) {
      var v = cellStr(rows[0][i]).trim();
      out.push(v || ("Column " + (i + 1)));
    }
    return out;
  }
  function normKey(v, caseSensitive) {
    var s = cellStr(v).trim();
    return caseSensitive ? s : s.toLowerCase();
  }

  /* Merge tables aligning columns by header name (union of headers).
     tables: [{name, rows}] with header row first. */
  function mergeTables(tables, addSource) {
    var headers = [], seen = {};
    tables.forEach(function (t) {
      headersOf(t.rows).forEach(function (hd) {
        var k = hd.toLowerCase();
        if (!seen[k]) { seen[k] = hd; headers.push(hd); }
      });
    });
    if (addSource) headers.push("source_table");
    var out = [headers];
    tables.forEach(function (t) {
      var th = headersOf(t.rows).map(function (x) { return x.toLowerCase(); });
      t.rows.slice(1).forEach(function (r) {
        if (!r.some(function (c) { return cellStr(c).trim() !== ""; })) return;
        var row = headers.map(function (hd) {
          if (hd === "source_table" && addSource) return t.name;
          var i = th.indexOf(hd.toLowerCase());
          return i < 0 ? "" : (r[i] == null ? "" : r[i]);
        });
        out.push(row);
      });
    });
    return out;
  }

  /* Remove duplicate data rows. colIdx = -1 means whole row. */
  function dedupeRows(rows, colIdx, opts) {
    opts = opts || {};
    if (!rows.length) return { rows: [], removed: 0 };
    var seen = {}, out = [rows[0].slice()], removed = 0;
    rows.slice(1).forEach(function (r) {
      var key = colIdx < 0
        ? r.map(function (c) { return normKey(c, opts.caseSensitive); }).join("\u0001")
        : normKey(r[colIdx], opts.caseSensitive);
      if (key.replace(/\u0001/g, "").trim() === "" && opts.keepBlanks) { out.push(r.slice()); return; }
      if (seen[key]) { removed++; return; }
      seen[key] = 1; out.push(r.slice());
    });
    return { rows: out, removed: removed };
  }

  /* VLOOKUP-style join: for each left row, find first right row with matching
     key and append its other columns. joinType: "left" | "inner". */
  function joinTables(left, right, leftKey, rightKey, joinType, opts) {
    opts = opts || {};
    var lh = headersOf(left), rh = headersOf(right);
    var rightCols = [];
    rh.forEach(function (hd, i) { if (i !== rightKey) rightCols.push(i); });
    var outHeaders = lh.slice();
    rightCols.forEach(function (i) {
      var name = rh[i];
      if (outHeaders.some(function (x) { return x.toLowerCase() === name.toLowerCase(); })) name += " (joined)";
      outHeaders.push(name);
    });
    var index = {}, dupKeys = 0;
    right.slice(1).forEach(function (r) {
      var k = normKey(r[rightKey], opts.caseSensitive);
      if (k === "") return;
      if (index[k]) { dupKeys++; return; } /* first match wins, like VLOOKUP */
      index[k] = r;
    });
    var out = [outHeaders], matched = 0, unmatched = 0;
    left.slice(1).forEach(function (r) {
      if (!r.some(function (c) { return cellStr(c).trim() !== ""; })) return;
      var hit = index[normKey(r[leftKey], opts.caseSensitive)];
      if (hit) matched++; else unmatched++;
      if (!hit && joinType === "inner") return;
      var row = lh.map(function (_, i) { return r[i] == null ? "" : r[i]; });
      rightCols.forEach(function (i) { row.push(hit && hit[i] != null ? hit[i] : ""); });
      out.push(row);
    });
    return { rows: out, matched: matched, unmatched: unmatched, duplicateRightKeys: dupKeys };
  }

  /* Split into one table per distinct value of a column. */
  function splitByColumn(rows, colIdx, opts) {
    opts = opts || {};
    if (!rows.length) return [];
    var groups = {}, order = [];
    rows.slice(1).forEach(function (r) {
      if (!r.some(function (c) { return cellStr(c).trim() !== ""; })) return;
      var raw = cellStr(r[colIdx]).trim();
      var value = raw === "" ? "(blank)" : raw;
      var k = normKey(value, opts.caseSensitive);
      if (!groups[k]) { groups[k] = { value: value, rows: [rows[0].slice()] }; order.push(k); }
      groups[k].rows.push(r.slice());
    });
    return order.map(function (k) { return groups[k]; });
  }

  function safeFileName(s) {
    return (String(s || "part").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "-")
      .replace(/^-+|-+$/g, "").slice(0, 60)) || "part";
  }

  R("excel-power-pack", function (root, h) {
    var tables = []; /* [{name, rows}] */
    var result = null; /* {rows, label} or {groups, label} */
    var op = h.select([
      ["merge", "1 · Merge all tables into one"],
      ["dedupe", "2 · Remove duplicate rows"],
      ["join", "3 · Join two tables on a key column (VLOOKUP-style)"],
      ["split", "4 · Split by column value → ZIP of files"]
    ], "merge");
    var primarySel = h.select([["", "— add files first —"]], "");
    var secondSel = h.select([["", "— add files first —"]], "");
    var colSel = h.select([["-1", "Entire row"]], "-1");
    var rightColSel = h.select([["0", "Column 1"]], "0");
    var joinType = h.select([["left", "Keep all rows from table A (left join)"],
      ["inner", "Only rows that match (inner join)"]], "left");
    var addSource = h.checkbox("Add a source_table column when merging", false);
    var caseSensitive = h.checkbox("Case-sensitive matching (\"Pune\" ≠ \"pune\")", false);
    var splitFormat = h.select([["csv", "ZIP of CSV files"], ["xlsx", "ZIP of Excel (.xlsx) files"]], "csv");
    var tableList = h.el("div", null, "");
    var controls = h.el("div", null, "");
    var out = h.resultBox();

    function preview(rows, limit) {
      if (!rows.length) return "<p class='note'>No rows.</p>";
      var head = headersOf(rows);
      var body = rows.slice(1, 1 + (limit || 10)).map(function (r) {
        return head.map(function (_, i) { return cellStr(r[i]); });
      });
      var more = rows.length - 1 - body.length;
      return h.table(head, body) + (more > 0 ? "<p class='note'>Preview: first " + body.length +
        " data row(s) — " + h.fmtNum(more, 0) + " more in the download.</p>" : "");
    }
    function fillTableSelects() {
      [primarySel, secondSel].forEach(function (sel, which) {
        var prev = sel.value;
        sel.innerHTML = "";
        if (!tables.length) {
          var o = h.el("option", null, "— add files first —"); o.value = ""; sel.appendChild(o);
          return;
        }
        tables.forEach(function (t, i) {
          var opt = h.el("option", null, h.esc(t.name + " (" + Math.max(0, t.rows.length - 1) + " rows)"));
          opt.value = String(i); sel.appendChild(opt);
        });
        sel.value = tables[prev] ? prev : String(which === 1 && tables.length > 1 ? 1 : 0);
      });
      fillColumnSelects();
    }
    function fillColumnSelects() {
      var p = tables[+primarySel.value], s = tables[+secondSel.value];
      var prevCol = colSel.value, prevRight = rightColSel.value;
      colSel.innerHTML = ""; rightColSel.innerHTML = "";
      if (op.value === "dedupe") {
        var all = h.el("option", null, "Entire row"); all.value = "-1"; colSel.appendChild(all);
      }
      if (p) headersOf(p.rows).forEach(function (hd, i) {
        var o = h.el("option", null, h.esc(hd)); o.value = String(i); colSel.appendChild(o);
      });
      if (s) headersOf(s.rows).forEach(function (hd, i) {
        var o = h.el("option", null, h.esc(hd)); o.value = String(i); rightColSel.appendChild(o);
      });
      if ([].some.call(colSel.options, function (o) { return o.value === prevCol; })) colSel.value = prevCol;
      else if (op.value !== "dedupe" && colSel.options.length) colSel.selectedIndex = 0;
      if ([].some.call(rightColSel.options, function (o) { return o.value === prevRight; })) rightColSel.value = prevRight;
      /* Join: auto-pick the first header name both tables share as the key,
         so the common case (customer_id in both) works without hunting. */
      if (op.value === "join" && p && s) {
        var ph = headersOf(p.rows), sh = headersOf(s.rows), found = false;
        for (var i = 0; i < ph.length && !found; i++) {
          for (var j = 0; j < sh.length; j++) {
            if (ph[i].toLowerCase() === sh[j].toLowerCase()) {
              colSel.value = String(i); rightColSel.value = String(j); found = true; break;
            }
          }
        }
      }
      paintControls();
    }
    function paintControls() {
      controls.innerHTML = "";
      var fields = [];
      if (op.value === "merge") {
        fields.push(h.row(addSource.wrap));
        controls.append(h.note("Step 2: merge stacks every loaded table, aligning columns by header " +
          "name. Columns a table does not have are left blank."), fields[0]);
      } else if (op.value === "dedupe") {
        controls.append(
          h.note("Step 2: pick a table and what counts as a duplicate. The first copy is kept."),
          h.row(h.field("Table", primarySel), h.field("Duplicate means same…", colSel)),
          h.row(caseSensitive.wrap));
      } else if (op.value === "join") {
        controls.append(
          h.note("Step 2: like VLOOKUP — each row of table A looks up its key in table B and pulls " +
            "across B's other columns. If B has duplicate keys, the first match wins."),
          h.row(h.field("Table A (main)", primarySel), h.field("Key column in A", colSel)),
          h.row(h.field("Table B (lookup)", secondSel), h.field("Key column in B", rightColSel)),
          h.row(h.field("Rows with no match", joinType)),
          h.row(caseSensitive.wrap));
      } else {
        controls.append(
          h.note("Step 2: one output file per distinct value in the chosen column " +
            "(e.g. one file per city, per class, per status)."),
          h.row(h.field("Table", primarySel), h.field("Split by column", colSel)),
          h.row(h.field("Output", splitFormat)),
          h.row(caseSensitive.wrap));
      }
    }
    function paintTables() {
      if (!tables.length) {
        tableList.innerHTML = "<p class='note'>No tables yet. Add XLSX/CSV files above, or load the sample data.</p>";
        return;
      }
      tableList.innerHTML = h.table(["Table", "Data rows", "Columns"],
        tables.map(function (t) {
          return [t.name, Math.max(0, t.rows.length - 1), headersOf(t.rows).join(", ")];
        }));
    }
    function needTables(n) {
      if (tables.length < n) throw new Error("Add at least " + n + " table(s) first (drop files or load sample data).");
    }
    function run() {
      var cs = caseSensitive.input.checked;
      if (op.value === "merge") {
        needTables(1);
        var rows = mergeTables(tables, addSource.input.checked);
        result = { rows: rows, label: "merged" };
        h.show(out, h.statsRow([["Tables merged", tables.length],
          ["Data rows", h.fmtNum(rows.length - 1, 0)], ["Columns", headersOf(rows).length]]) + preview(rows));
      } else if (op.value === "dedupe") {
        needTables(1);
        var t = tables[+primarySel.value];
        var d = dedupeRows(t.rows, +colSel.value, { caseSensitive: cs });
        result = { rows: d.rows, label: safeFileName(t.name) + "-deduped" };
        h.show(out, h.statsRow([["Rows before", Math.max(0, t.rows.length - 1)],
          ["Duplicates removed", d.removed], ["Rows after", Math.max(0, d.rows.length - 1)]]) + preview(d.rows));
      } else if (op.value === "join") {
        needTables(2);
        if (primarySel.value === secondSel.value) throw new Error("Pick two different tables for the join.");
        var a = tables[+primarySel.value], b = tables[+secondSel.value];
        var j = joinTables(a.rows, b.rows, +colSel.value, +rightColSel.value, joinType.value,
          { caseSensitive: cs });
        result = { rows: j.rows, label: "joined" };
        h.show(out, h.statsRow([["Matched", j.matched], ["No match", j.unmatched],
          ["Duplicate keys in B (ignored)", j.duplicateRightKeys],
          ["Result rows", Math.max(0, j.rows.length - 1)]]) + preview(j.rows) +
          (j.unmatched ? "<p class='note'>⚠️ " + j.unmatched + " row(s) found no match in table B" +
            (joinType.value === "left" ? " — their joined columns are blank." : " — they were dropped.") + "</p>" : ""));
      } else {
        needTables(1);
        var st = tables[+primarySel.value];
        var groups = splitByColumn(st.rows, +colSel.value, { caseSensitive: cs });
        if (!groups.length) throw new Error("That table has no data rows to split.");
        if (groups.length > 200) throw new Error("That column has " + groups.length +
          " distinct values — too many files. Pick a column with fewer values (max 200).");
        result = { groups: groups, label: safeFileName(st.name) + "-split" };
        h.show(out, h.statsRow([["Files in ZIP", groups.length],
          ["Total data rows", groups.reduce(function (n, g) { return n + g.rows.length - 1; }, 0)]]) +
          h.table(["File", "Data rows"], groups.slice(0, 30).map(function (g) {
            return [safeFileName(g.value) + "." + splitFormat.value, g.rows.length - 1];
          })) + (groups.length > 30 ? "<p class='note'>…and " + (groups.length - 30) + " more file(s).</p>" : "") +
          "<p class='note'>Preview of the first file (" + h.esc(groups[0].value) + "):</p>" + preview(groups[0].rows, 5));
      }
    }
    function xlsxBlob(rows) {
      var ws = XLSX.utils.aoa_to_sheet(rows);
      var widths = [];
      rows.slice(0, 200).forEach(function (r) {
        r.forEach(function (c, i) {
          widths[i] = Math.min(48, Math.max(widths[i] || 10, cellStr(c).length + 2));
        });
      });
      ws["!cols"] = widths.map(function (w) { return { wch: w }; });
      var wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
      var buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    }
    async function downloadResult(format) {
      if (!result) { run(); }
      if (result.groups) {
        await h.loadScript(h.CDN.jszip);
        if (splitFormat.value === "xlsx") await h.loadScript(h.CDN.xlsx);
        var zip = new JSZip(), used = {};
        for (var i = 0; i < result.groups.length; i++) {
          var g = result.groups[i];
          var base = safeFileName(g.value), name = base, n = 2;
          while (used[name]) name = base + "-" + (n++);
          used[name] = 1;
          if (splitFormat.value === "xlsx") zip.file(name + ".xlsx", xlsxBlob(g.rows));
          else zip.file(name + ".csv", "\uFEFF" + h.toCsv(g.rows));
        }
        h.download(await zip.generateAsync({ type: "blob" }), result.label + ".zip");
        h.toast("ZIP with " + result.groups.length + " file(s) downloaded");
        return;
      }
      if (format === "xlsx") {
        await h.loadScript(h.CDN.xlsx);
        h.download(xlsxBlob(result.rows), result.label + ".xlsx");
      } else {
        h.downloadText("\uFEFF" + h.toCsv(result.rows), result.label + ".csv", "text/csv;charset=utf-8");
      }
      h.toast("Downloaded " + result.label + "." + format);
    }

    var drop = h.fileDrop({
      label: "Step 1 · Drop XLSX / CSV files here (several at once) or click to choose",
      accept: ".xlsx,.xls,.ods,.csv,.tsv", multiple: true,
      onFiles: async function (files) {
        await h.loadScript(h.CDN.xlsx);
        for (var i = 0; i < files.length; i++) {
          var f = files[i];
          if (/\.csv$|\.tsv$/i.test(f.name)) {
            var text = await h.readText(f);
            if (/\.tsv$/i.test(f.name)) text = text.split("\n").map(function (l) {
              return l.split("\t").map(function (c) { return /[",]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(",");
            }).join("\n");
            var rows = h.parseCsv(text.replace(/^\uFEFF/, ""));
            if (rows.length) tables.push({ name: h.baseName(f.name), rows: rows });
          } else {
            var wb = XLSX.read(new Uint8Array(await h.readBuffer(f)), { type: "array", cellDates: true });
            wb.SheetNames.forEach(function (sheetName) {
              var r = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: "", raw: true })
                .filter(function (row) { return row.some(function (c) { return cellStr(c).trim() !== ""; }); })
                .map(function (row) {
                  return row.map(function (c) {
                    return c instanceof Date ? c.toISOString().slice(0, 10) : c;
                  });
                });
              if (r.length) tables.push({
                name: h.baseName(f.name) + (wb.SheetNames.length > 1 ? " — " + sheetName : ""), rows: r
              });
            });
          }
        }
        result = null; out.hidden = true;
        fillTableSelects(); paintTables();
        h.toast(tables.length + " table(s) loaded");
      }
    });

    [op].forEach(function (el) { el.addEventListener("change", function () { result = null; fillColumnSelects(); }); });
    primarySel.addEventListener("change", fillColumnSelects);
    secondSel.addEventListener("change", fillColumnSelects);
    [addSource.input, caseSensitive.input, joinType, splitFormat, colSel, rightColSel].forEach(function (el) {
      el.addEventListener("change", function () { result = null; });
    });

    root.append(
      h.note("Four spreadsheet chores in one place: merge many files/sheets, remove duplicates, " +
        "join two tables on a key column (VLOOKUP-style), and split one table into a ZIP of files " +
        "by column value. The first row of each table is treated as its header. Files are read in " +
        "your browser only — nothing is uploaded."),
      drop,
      h.actions(
        h.btn("Load sample data (orders + customers)", function () {
          tables = [
            { name: "orders", rows: [
              ["order_id", "customer_id", "city", "amount"],
              [101, "C1", "Pune", 499], [102, "C2", "Delhi", 1299], [103, "C1", "Pune", 250],
              [104, "C3", "Pune", 899], [105, "C9", "Mumbai", 150], [102, "C2", "Delhi", 1299]] },
            { name: "customers", rows: [
              ["customer_id", "customer_name", "phone"],
              ["C1", "Asha Patil", "98XXXXXX01"], ["C2", "Rohan Mehta", "98XXXXXX02"],
              ["C3", "Sneha Iyer", "98XXXXXX03"]] }
          ];
          result = null; out.hidden = true;
          fillTableSelects(); paintTables();
          h.toast("Sample loaded — try Join on customer_id, Dedupe, or Split by city.");
        }, "ghost"),
        h.btn("Clear all tables", function () {
          tables = []; result = null; out.hidden = true;
          fillTableSelects(); paintTables();
        }, "ghost")
      ),
      tableList,
      h.field("Operation", op),
      controls,
      h.actions(
        h.btn("▶ Run & preview", run),
        h.btn("Download CSV / ZIP", function () { return downloadResult("csv"); }, "ghost"),
        h.btn("Download Excel (.xlsx)", function () {
          if (result && result.groups) throw new Error("Split results download as a ZIP — use the CSV/ZIP button (choose XLSX inside the ZIP above).");
          return downloadResult("xlsx");
        }, "ghost"),
        h.copyBtn(function () {
          if (!result) run();
          if (result.groups) throw new Error("Split results are multiple files — download the ZIP instead.");
          return h.toCsv(result.rows);
        }, "Copy result as CSV")
      ),
      out,
      h.note("Notes: merging aligns columns by header name, so column order may differ between files " +
        "safely. Join keys are compared as trimmed text (numbers and text match). Dates from Excel " +
        "are written as YYYY-MM-DD. Very large files (100k+ rows) may be slow in the browser.")
    );
    fillTableSelects(); paintTables();
  });

  window.TFABatch8Data = {
    mergeTables: mergeTables, dedupeRows: dedupeRows, joinTables: joinTables,
    splitByColumn: splitByColumn, headersOf: headersOf, safeFileName: safeFileName
  };
})();
