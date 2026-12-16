(function () {
  "use strict";
  var R = window.TFA.register;
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function need(v, label) { if (!(num(v) > 0)) throw new Error("Enter a value greater than 0 for " + label + "."); return num(v); }
  function clampNonNeg(v, label) { var n = num(v); if (n < 0) throw new Error(label + " cannot be negative."); return n; }

  /* Generic live calculator (same pattern as calc.js): defs = [[key,label,type,value,options?,hint?]] */
  function calc(root, h, defs, compute, extra) {
    var inputs = {}, wraps = [];
    defs.forEach(function (d) {
      var inp;
      if (d[2] === "select") inp = h.select(d[4], d[3]);
      else { inp = h.input(d[2] || "number", d[3]); if (d[2] === "number" || !d[2]) inp.step = "any"; }
      inputs[d[0]] = inp; wraps.push(h.field(d[1], inp, d[5]));
    });
    var out = h.resultBox();
    function update() {
      var vals = {}; Object.keys(inputs).forEach(function (k) { vals[k] = inputs[k].value; });
      try { h.show(out, compute(vals, h)); }
      catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    Object.keys(inputs).forEach(function (k) { inputs[k].addEventListener("input", update); inputs[k].addEventListener("change", update); });
    for (var i = 0; i < wraps.length; i += 3) root.appendChild(h.row.apply(null, wraps.slice(i, i + 3)));
    root.appendChild(out);
    if (extra) root.appendChild(h.note(extra));
    update();
    return inputs;
  }

  /* ---------- Indian income tax engine, FY 2025-26 (AY 2026-27), resident individual, salary income ---------- */
  var SLABS = {
    "new": [[400000, 0], [800000, 0.05], [1200000, 0.10], [1600000, 0.15], [2000000, 0.20], [2400000, 0.25], [Infinity, 0.30]],
    "old": [[250000, 0], [500000, 0.05], [1000000, 0.20], [Infinity, 0.30]]
  };
  /* Returns {taxable, slabTax, rebate, taxAfterRebate, cess, total, rows:[[range,rate,taxableInSlab,tax],...]} */
  function incomeTax(taxable, regime) {
    taxable = Math.max(0, Math.round(taxable));
    var slabs = SLABS[regime], prev = 0, slabTax = 0, rows = [];
    slabs.forEach(function (s) {
      var top = s[0], rate = s[1];
      var inSlab = Math.max(0, Math.min(taxable, top) - prev);
      var t = inSlab * rate;
      slabTax += t;
      if (inSlab > 0 || prev < taxable) {
        rows.push([
          (prev === 0 ? "Up to " : "") + (top === Infinity ? "Above ₹" + prev.toLocaleString("en-IN") : "₹" + (prev === 0 ? "" : prev.toLocaleString("en-IN") + " – ") + "₹" + top.toLocaleString("en-IN")),
          (rate * 100) + "%", inSlab, t
        ]);
      }
      prev = top;
    });
    var rebate = 0, tax = slabTax;
    if (regime === "new") {
      if (taxable <= 1200000) { rebate = Math.min(slabTax, 60000); tax = slabTax - rebate; }
      else tax = Math.min(slabTax, taxable - 1200000); /* marginal relief just above ₹12 lakh */
    } else {
      if (taxable <= 500000) { rebate = Math.min(slabTax, 12500); tax = slabTax - rebate; }
    }
    var cess = tax * 0.04;
    return { taxable: taxable, slabTax: slabTax, rebate: rebate, taxAfterRebate: tax, cess: cess, total: Math.round(tax + cess), rows: rows };
  }
  function taxTable(h, res, title) {
    var rows = res.rows.map(function (r) { return [r[0], r[1], h.inr(r[2]), h.inr(r[3])]; });
    rows.push(["Tax before rebate / relief", "", "", h.inr(res.slabTax)]);
    if (res.rebate > 0) rows.push(["Less: Section 87A rebate", "", "", "−" + h.inr(res.rebate)]);
    else if (res.taxAfterRebate < res.slabTax) rows.push(["Less: marginal relief", "", "", "−" + h.inr(res.slabTax - res.taxAfterRebate)]);
    rows.push(["Add: health & education cess (4%)", "", "", h.inr(res.cess)]);
    rows.push(["Total tax payable", "", "", h.inr(res.total)]);
    return "<h3 style='margin:14px 0 6px'>" + h.esc(title) + " — taxable income " + h.inr(res.taxable) + "</h3>" +
      h.table(["Slab", "Rate", "Income in slab", "Tax"], rows);
  }

  /* ================= Scientific calculator =================
     Safe evaluator: tokenizer + recursive-descent parser. No eval / Function. */
  function tokenize(src) {
    var s = String(src).replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-")
      .replace(/π/g, " pi ").replace(/√/g, " sqrt ").replace(/²/g, "^2").replace(/,/g, "");
    var tokens = [], i = 0;
    while (i < s.length) {
      var c = s[i];
      if (c === " " || c === "\t") { i++; continue; }
      if (/[0-9.]/.test(c)) {
        var m = s.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
        if (!m) throw new Error("Invalid number.");
        tokens.push({ t: "num", v: parseFloat(m[0]) }); i += m[0].length; continue;
      }
      if (/[a-zA-Z]/.test(c)) {
        var w = s.slice(i).match(/^[a-zA-Z]+/)[0].toLowerCase();
        tokens.push({ t: "name", v: w }); i += w.length; continue;
      }
      if ("+-*/^%!()".indexOf(c) >= 0) { tokens.push({ t: c }); i++; continue; }
      throw new Error("Unexpected character: " + c);
    }
    return tokens;
  }
  function evaluateExpr(src, degMode, ans) {
    var tokens = tokenize(src), pos = 0;
    if (!tokens.length) throw new Error("Enter an expression.");
    function peek() { return tokens[pos]; }
    function next() { return tokens[pos++]; }
    function expect(t) { var tok = next(); if (!tok || tok.t !== t) throw new Error("Expected '" + t + "'."); }
    function toRad(x) { return degMode ? x * Math.PI / 180 : x; }
    function fromRad(x) { return degMode ? x * 180 / Math.PI : x; }
    var FUNCS = {
      sin: function (x) { return Math.sin(toRad(x)); }, cos: function (x) { return Math.cos(toRad(x)); },
      tan: function (x) { return Math.tan(toRad(x)); },
      asin: function (x) { return fromRad(Math.asin(x)); }, acos: function (x) { return fromRad(Math.acos(x)); },
      atan: function (x) { return fromRad(Math.atan(x)); },
      ln: function (x) { if (x <= 0) throw new Error("ln needs a positive number."); return Math.log(x); },
      log: function (x) { if (x <= 0) throw new Error("log needs a positive number."); return Math.log10(x); },
      sqrt: function (x) { if (x < 0) throw new Error("Cannot take square root of a negative number."); return Math.sqrt(x); },
      abs: Math.abs, exp: Math.exp
    };
    function factorial(x) {
      if (x < 0 || Math.floor(x) !== x) throw new Error("Factorial needs a whole number ≥ 0.");
      if (x > 170) throw new Error("Factorial too large (max 170!).");
      var r = 1; for (var i = 2; i <= x; i++) r *= i; return r;
    }
    function parseExpr() {
      var v = parseTerm();
      while (peek() && (peek().t === "+" || peek().t === "-")) { var op = next().t; var r = parseTerm(); v = op === "+" ? v + r : v - r; }
      return v;
    }
    function parseTerm() {
      var v = parseUnary();
      for (;;) {
        var tok = peek(); if (!tok) break;
        if (tok.t === "*" || tok.t === "/") {
          next(); var r = parseUnary();
          if (tok.t === "/") { if (r === 0) throw new Error("Division by zero."); v = v / r; } else v = v * r;
        } else if (tok.t === "num" || tok.t === "(" || tok.t === "name") {
          v = v * parseUnary(); /* implicit multiplication: 2π, 2(3+1), 3sin(30) */
        } else break;
      }
      return v;
    }
    function parseUnary() {
      var tok = peek();
      if (tok && tok.t === "-") { next(); return -parseUnary(); }
      if (tok && tok.t === "+") { next(); return parseUnary(); }
      return parsePower();
    }
    function parsePower() {
      var base = parsePostfix();
      if (peek() && peek().t === "^") { next(); return Math.pow(base, parseUnary()); }
      return base;
    }
    function parsePostfix() {
      var v = parsePrimary();
      for (;;) {
        var tok = peek(); if (!tok) break;
        if (tok.t === "!") { next(); v = factorial(v); }
        else if (tok.t === "%") { next(); v = v / 100; }
        else break;
      }
      return v;
    }
    function parsePrimary() {
      var tok = next();
      if (!tok) throw new Error("Expression ends unexpectedly.");
      if (tok.t === "num") return tok.v;
      if (tok.t === "(") { var v = parseExpr(); expect(")"); return v; }
      if (tok.t === "name") {
        if (tok.v === "pi") return Math.PI;
        if (tok.v === "e") return Math.E;
        if (tok.v === "ans") return ans;
        if (FUNCS[tok.v]) {
          var arg;
          if (peek() && peek().t === "(") { next(); arg = parseExpr(); expect(")"); }
          else arg = parsePostfix();
          return FUNCS[tok.v](arg);
        }
        throw new Error("Unknown name: " + tok.v);
      }
      throw new Error("Unexpected '" + tok.t + "'.");
    }
    var result = parseExpr();
    if (pos < tokens.length) throw new Error("Could not understand the full expression.");
    if (typeof result !== "number" || isNaN(result)) throw new Error("Result is not a number — check the expression.");
    if (!isFinite(result)) throw new Error("Result is too large.");
    return result;
  }
  function fmtResult(x) {
    if (x === 0) return "0";
    var ax = Math.abs(x);
    if (ax >= 1e15 || ax < 1e-9) return x.toExponential(8).replace(/\.?0+e/, "e");
    return String(parseFloat(x.toPrecision(12)));
  }

  R("scientific-calculator", function (root, h) {
    var degMode = true, inv = false, ans = 0, history = [];
    var display = h.input("text", "", "e.g. sin(30) + 2^10");
    display.style.cssText = "font-size:24px;text-align:right;min-height:56px;font-variant-numeric:tabular-nums";
    display.setAttribute("aria-label", "Expression");
    display.autocomplete = "off";
    var preview = h.el("div", "hint", "");
    preview.style.cssText = "text-align:right;font-size:16px;min-height:22px";
    var histBox = h.el("div");
    var trigBtns = {};

    function insert(text) {
      var start = display.selectionStart == null ? display.value.length : display.selectionStart;
      var end = display.selectionEnd == null ? display.value.length : display.selectionEnd;
      display.value = display.value.slice(0, start) + text + display.value.slice(end);
      var caret = start + text.length;
      display.focus();
      try { display.setSelectionRange(caret, caret); } catch (e) { /* noop */ }
      updatePreview();
    }
    function updatePreview() {
      var expr = display.value.trim();
      if (!expr) { preview.textContent = (degMode ? "DEG" : "RAD") + " · Ans = " + fmtResult(ans); return; }
      try { preview.textContent = "= " + fmtResult(evaluateExpr(expr, degMode, ans)); }
      catch (e) { preview.textContent = ""; }
    }
    function equals() {
      var expr = display.value.trim();
      if (!expr) return;
      try {
        var r = evaluateExpr(expr, degMode, ans);
        ans = r;
        history.unshift({ expr: expr, result: fmtResult(r) });
        history = history.slice(0, 12);
        display.value = fmtResult(r);
        renderHistory(); updatePreview();
      } catch (e) { h.toast(e.message, true); preview.textContent = "⚠️ " + e.message; }
    }
    function renderHistory() {
      histBox.innerHTML = "";
      if (!history.length) return;
      histBox.appendChild(h.el("h3", null, "History (tap to reuse)"));
      history.forEach(function (item) {
        var b = h.el("button", "btn ghost", h.esc(item.expr) + " = <strong>" + h.esc(item.result) + "</strong>");
        b.type = "button";
        b.style.cssText = "display:block;width:100%;text-align:right;min-height:44px;margin:4px 0;font-variant-numeric:tabular-nums";
        b.addEventListener("click", function () { display.value = item.result; display.focus(); updatePreview(); });
        histBox.appendChild(b);
      });
    }
    function keyBtn(label, action, bold) {
      var b = h.el("button", "btn " + (bold ? "primary" : "ghost"), h.esc(label));
      b.type = "button";
      b.style.cssText = "min-height:48px;font-size:17px;padding:6px 2px";
      b.addEventListener("click", function () { try { action(b); } catch (e) { h.toast(e.message, true); } });
      return b;
    }
    var grid = h.el("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:10px";
    var degBtn = keyBtn("DEG", function (b) { degMode = !degMode; b.textContent = degMode ? "DEG" : "RAD"; updatePreview(); display.focus(); });
    var invBtn = keyBtn("INV", function (b) {
      inv = !inv;
      b.style.outline = inv ? "2px solid currentColor" : "";
      trigBtns.sin.textContent = inv ? "sin⁻¹" : "sin";
      trigBtns.cos.textContent = inv ? "cos⁻¹" : "cos";
      trigBtns.tan.textContent = inv ? "tan⁻¹" : "tan";
      display.focus();
    });
    function trig(name) { return function () { insert((inv ? "a" + name : name) + "("); }; }
    trigBtns.sin = keyBtn("sin", trig("sin"));
    trigBtns.cos = keyBtn("cos", trig("cos"));
    trigBtns.tan = keyBtn("tan", trig("tan"));
    [
      degBtn, invBtn,
      keyBtn("AC", function () { display.value = ""; display.focus(); updatePreview(); }),
      keyBtn("⌫", function () {
        var s = display.selectionStart, e = display.selectionEnd;
        if (s == null || s === display.value.length && s === e) display.value = display.value.slice(0, -1);
        else if (s === e && s > 0) { display.value = display.value.slice(0, s - 1) + display.value.slice(e); }
        else display.value = display.value.slice(0, s) + display.value.slice(e);
        display.focus(); updatePreview();
      }),
      keyBtn("÷", function () { insert("÷"); }),
      trigBtns.sin, trigBtns.cos, trigBtns.tan,
      keyBtn("ln", function () { insert("ln("); }),
      keyBtn("log", function () { insert("log("); }),
      keyBtn("√", function () { insert("√("); }),
      keyBtn("x^y", function () { insert("^"); }),
      keyBtn("π", function () { insert("π"); }),
      keyBtn("e", function () { insert("e"); }),
      keyBtn("x!", function () { insert("!"); }),
      keyBtn("(", function () { insert("("); }),
      keyBtn(")", function () { insert(")"); }),
      keyBtn("%", function () { insert("%"); }),
      keyBtn("Ans", function () { insert("Ans"); }),
      keyBtn("×", function () { insert("×"); }),
      keyBtn("7", function () { insert("7"); }), keyBtn("8", function () { insert("8"); }),
      keyBtn("9", function () { insert("9"); }),
      keyBtn("−", function () { insert("-"); }),
      keyBtn("+", function () { insert("+"); }),
      keyBtn("4", function () { insert("4"); }), keyBtn("5", function () { insert("5"); }),
      keyBtn("6", function () { insert("6"); }),
      keyBtn(".", function () { insert("."); }),
      keyBtn("±", function () { display.value = display.value.trim() ? "-(" + display.value + ")" : "-"; display.focus(); updatePreview(); }),
      keyBtn("1", function () { insert("1"); }), keyBtn("2", function () { insert("2"); }),
      keyBtn("3", function () { insert("3"); }),
      keyBtn("0", function () { insert("0"); }),
      keyBtn("=", equals, true)
    ].forEach(function (b) { grid.appendChild(b); });

    display.addEventListener("input", updatePreview);
    display.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === "=") { ev.preventDefault(); equals(); }
      else if (ev.key === "Escape") { display.value = ""; updatePreview(); }
    });
    root.append(display, preview, grid, histBox,
      h.note("Type with your keyboard too — Enter calculates, Esc clears. Supports sin/cos/tan (INV for inverse), ln, log₁₀, √, powers (2^10), factorial (5!), % , π, e, Ans and implicit multiplication like 2π or 3(4+1). DEG/RAD switches angle units."));
    updatePreview();
  });

  /* ================= Mortgage / home loan ================= */
  R("mortgage-calculator", function (root, h) {
    calc(root, h, [
      ["price", "Home price (₹)", "number", "6000000"],
      ["down", "Down payment (₹)", "number", "1200000", null, "20% of ₹60 lakh"],
      ["rate", "Interest rate (% / year)", "number", "8.5"],
      ["years", "Loan term (years)", "number", "20"],
      ["taxYr", "Property tax (₹ / year, optional)", "number", "0"],
      ["insYr", "Home insurance (₹ / year, optional)", "number", "0"],
      ["maint", "Maintenance / society (₹ / month, optional)", "number", "0"]
    ], function (v) {
      var price = need(v.price, "home price"), down = clampNonNeg(v.down, "Down payment");
      var annual = clampNonNeg(v.rate, "Interest rate"), yrs = need(v.years, "loan term");
      if (down >= price) throw new Error("Down payment must be less than the home price — otherwise no loan is needed.");
      if (yrs > 50) throw new Error("Loan term looks too long (max 50 years).");
      var loan = price - down, n = Math.round(yrs * 12), r = annual / 1200;
      var emi = r === 0 ? loan / n : loan * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
      var extras = num(v.taxYr) / 12 + num(v.insYr) / 12 + num(v.maint);
      var bal = loan, totalInt = 0, rows = [];
      for (var y = 1; y <= Math.ceil(n / 12); y++) {
        var pPaid = 0, iPaid = 0;
        for (var m = 0; m < 12 && bal > 0.005; m++) {
          var interest = bal * r, principal = Math.min(bal, emi - interest);
          bal -= principal; pPaid += principal; iPaid += interest; totalInt += interest;
        }
        rows.push(["Year " + y, h.inr(pPaid), h.inr(iPaid), h.inr(Math.max(0, bal))]);
      }
      return h.statsRow([
        ["Monthly EMI (principal + interest)", h.inr(emi)],
        ["Total monthly outgo" + (extras ? " (incl. tax/insurance/maintenance)" : ""), h.inr(emi + extras)],
        ["Loan amount", h.inr(loan) + " (" + h.fmtNum(loan / price * 100, 0) + "% of price)"],
        ["Down payment", h.inr(down) + " (" + h.fmtNum(down / price * 100, 0) + "%)"],
        ["Total interest over " + yrs + " yrs", h.inr(totalInt)],
        ["Total cost of home (price + interest)", h.inr(price + totalInt)]
      ]) + "<h3 style='margin:14px 0 6px'>Year-by-year amortisation</h3>" +
        h.table(["Year", "Principal paid", "Interest paid", "Balance left"], rows) +
        "<p class='note'>Reducing-balance EMI at a fixed rate. Floating-rate loans, processing fees, stamp duty and registration are extra — banks also cap EMI at roughly 40–50% of your monthly income.</p>";
    });
  });

  /* ================= Income tax (India, old vs new) ================= */
  R("income-tax-calculator", function (root, h) {
    calc(root, h, [
      ["gross", "Gross annual salary (₹)", "number", "1500000", null, "Before any deductions"],
      ["ded80c", "80C etc. deductions — old regime only (₹)", "number", "150000", null, "PPF, ELSS, LIC… (80C capped at ₹1.5 lakh)"],
      ["dedOther", "Other deductions — old regime only (₹)", "number", "25000", null, "80D health insurance, NPS 80CCD(1B), home-loan interest u/s 24(b)…"],
      ["hra", "HRA exemption — old regime only (₹)", "number", "0", null, "Exempt part of HRA, if you pay rent (0 if unsure)"],
      ["otherIncome", "Other income (₹)", "number", "0", null, "Interest, rental etc. (not capital gains)"]
    ], function (v) {
      var gross = clampNonNeg(v.gross, "Gross salary"), other = clampNonNeg(v.otherIncome, "Other income");
      var d80c = Math.min(clampNonNeg(v.ded80c, "80C deductions"), 150000);
      var dedOther = clampNonNeg(v.dedOther, "Other deductions"), hra = clampNonNeg(v.hra, "HRA exemption");
      /* New regime: standard deduction ₹75,000, no 80C/HRA. Old: ₹50,000 + deductions. */
      var newRes = incomeTax(Math.max(0, gross - 75000) + other, "new");
      var oldRes = incomeTax(Math.max(0, gross - 50000 - d80c - dedOther - hra) + other, "old");
      var better = newRes.total <= oldRes.total ? "New regime" : "Old regime";
      var saving = Math.abs(newRes.total - oldRes.total);
      var best = Math.min(newRes.total, oldRes.total);
      return h.statsRow([
        ["New regime tax", h.inr(newRes.total)],
        ["Old regime tax", h.inr(oldRes.total)],
        ["Better for you", better + (saving ? " (saves " + h.inr(saving) + ")" : "")],
        ["Approx. monthly TDS (better regime)", h.inr(best / 12)],
        ["Effective tax rate", gross + other ? h.fmtNum(best / (gross + other) * 100) + "%" : "—"]
      ]) +
        taxTable(h, newRes, "🆕 New regime (default)") +
        taxTable(h, oldRes, "📜 Old regime") +
        "<p class='note'><strong>Estimate only — please check the official slabs / consult a CA before filing.</strong> " +
        "Assumptions (FY 2025-26, resident individual, salary income): new-regime slabs 0–4L nil, 4–8L 5%, 8–12L 10%, 12–16L 15%, 16–20L 20%, 20–24L 25%, above 24L 30%, with ₹75,000 standard deduction and Section 87A rebate up to ₹60,000 for taxable income up to ₹12 lakh (marginal relief just above it). " +
        "Old-regime slabs 0–2.5L nil, 2.5–5L 5%, 5–10L 20%, above 10L 30%, with ₹50,000 standard deduction and 87A rebate up to ₹12,500 up to ₹5 lakh taxable. " +
        "4% health &amp; education cess added in both. Not included: surcharge above ₹50 lakh, capital-gains special rates, senior-citizen slabs, professional tax, and employer PF/NPS exemptions. 80C is capped at ₹1.5 lakh here; HRA exemption is taken as entered.</p>";
    });
  });

  /* ================= Salary / CTC to in-hand ================= */
  R("salary-calculator", function (root, h) {
    calc(root, h, [
      ["ctc", "Annual CTC (₹)", "number", "1200000"],
      ["basicPct", "Basic salary (% of CTC)", "number", "40"],
      ["hraPct", "HRA (% of basic)", "select", "50", [["50", "50% (metro city)"], ["40", "40% (non-metro)"], ["0", "No HRA"]]],
      ["pfCap", "PF calculation", "select", "cap", [["cap", "12% of basic, capped at ₹15,000 wage (₹1,800/mo)"], ["full", "12% of full basic (no cap)"], ["none", "No PF"]]],
      ["pt", "Professional tax (₹ / month)", "select", "200", [["200", "₹200 (Maharashtra / Karnataka etc.)"], ["150", "₹150"], ["110", "₹110"], ["0", "None / not applicable"]]]
    ], function (v) {
      var ctc = need(v.ctc, "CTC"), basicPct = num(v.basicPct);
      if (basicPct <= 0 || basicPct > 100) throw new Error("Basic salary should be between 1% and 100% of CTC (40–50% is typical).");
      var basic = ctc * basicPct / 100;
      var hra = basic * num(v.hraPct) / 100;
      var pfWage = v.pfCap === "cap" ? Math.min(basic, 15000 * 12) : basic;
      var pfEach = v.pfCap === "none" ? 0 : pfWage * 0.12; /* employee = employer */
      var gratuity = basic * 0.0481; /* 15/26 × basic/12 ≈ 4.81% of basic */
      var special = ctc - basic - hra - pfEach - gratuity;
      if (special < 0) throw new Error("Basic % is too high for this CTC — basic + HRA + employer PF + gratuity already exceed the CTC. Try a lower basic %.");
      var gross = basic + hra + special; /* what is actually paid out before deductions */
      var ptYear = num(v.pt) * 12;
      var taxRes = incomeTax(Math.max(0, gross - 75000), "new");
      var inHandYear = gross - pfEach - ptYear - taxRes.total;
      function row2(label, yearly) { return [label, h.inr(yearly / 12), h.inr(yearly)]; }
      return h.statsRow([
        ["In-hand salary (per month)", h.inr(inHandYear / 12)],
        ["In-hand salary (per year)", h.inr(inHandYear)],
        ["Gross salary (per month)", h.inr(gross / 12)],
        ["Income tax (new regime, per year)", h.inr(taxRes.total)]
      ]) + "<h3 style='margin:14px 0 6px'>Breakdown</h3>" +
        h.table(["Component", "Per month", "Per year"], [
          row2("Basic salary", basic), row2("HRA", hra), row2("Special allowance (balancing figure)", special),
          row2("Gross salary", gross),
          row2("Less: employee PF (12%)", -pfEach), row2("Less: professional tax", -ptYear),
          row2("Less: income tax (TDS, new regime)", -taxRes.total),
          row2("= In-hand salary", inHandYear),
          row2("Employer PF (part of CTC, not in gross)", pfEach),
          row2("Gratuity provision (part of CTC, paid later)", gratuity),
          row2("Total CTC", ctc)
        ]) +
        "<p class='note'><strong>Estimate with standard assumptions — your payslip may differ.</strong> Basic is taken as the % of CTC you entered; HRA as % of basic; special allowance is the balancing figure so everything adds up to CTC. " +
        "PF is 12% each from employee and employer" + (v.pfCap === "cap" ? ", capped at the ₹15,000/month wage ceiling (₹1,800/month each)" : "") + "; gratuity provision is 4.81% of basic. " +
        "Income tax uses FY 2025-26 new-regime slabs with ₹75,000 standard deduction and 87A rebate — no HRA exemption or 80C in the new regime. Bonuses, variable pay, ESOPs, NPS, meal cards, insurance premiums and leave encashment are not included; if your CTC includes them, in-hand will be lower.</p>";
    });
  });

  /* ================= Percentage change (+ reverse) ================= */
  R("percentage-change", function (root, h) {
    var mode = h.select([["change", "Percentage change (old → new)"], ["reverse", "Apply a % increase / decrease"]], "change");
    var oldV = h.input("number", "200"); oldV.step = "any";
    var newV = h.input("number", "260"); newV.step = "any";
    var baseV = h.input("number", "200"); baseV.step = "any";
    var pctV = h.input("number", "30"); pctV.step = "any";
    var dir = h.select([["inc", "Increase by"], ["dec", "Decrease by"]], "inc");
    var out = h.resultBox();
    var changeFields = h.row(h.field("Old value", oldV), h.field("New value", newV));
    var reverseFields = h.row(h.field("Starting value", baseV), h.field("Change", dir), h.field("Percent (%)", pctV));
    function update() {
      changeFields.style.display = mode.value === "change" ? "" : "none";
      reverseFields.style.display = mode.value === "reverse" ? "" : "none";
      try {
        if (mode.value === "change") {
          var o = num(oldV.value), n = num(newV.value);
          if (o === 0) throw new Error("Old value cannot be 0 — percentage change from zero is undefined.");
          var diff = n - o, pct = diff / Math.abs(o) * 100;
          var word = diff > 0 ? "📈 Increase" : diff < 0 ? "📉 Decrease" : "No change";
          h.show(out, h.statsRow([
            ["Percentage change", (pct > 0 ? "+" : "") + h.fmtNum(pct) + "%"],
            ["Direction", word],
            ["Difference", (diff > 0 ? "+" : "") + h.fmtNum(diff)],
            ["New value is", h.fmtNum(n / o * 100) + "% of the old value"]
          ]) + "<p class='note'>Formula: (new − old) ÷ |old| × 100. Going back the other way (" + h.esc(h.fmtNum(n)) + " → " + h.esc(h.fmtNum(o)) + ") is " +
            (n === 0 ? "undefined (division by zero)" : h.esc(h.fmtNum((o - n) / Math.abs(n) * 100)) + "%") + " — percentage change is not symmetric.</p>");
        } else {
          var base = num(baseV.value), p = clampNonNeg(pctV.value, "Percent");
          var result = dir.value === "inc" ? base * (1 + p / 100) : base * (1 - p / 100);
          h.show(out, h.statsRow([
            ["Result", h.fmtNum(result)],
            [dir.value === "inc" ? "Amount added" : "Amount removed", h.fmtNum(Math.abs(result - base))],
            ["Calculation", h.fmtNum(base) + " × " + h.fmtNum(dir.value === "inc" ? 1 + p / 100 : 1 - p / 100, 4)]
          ]) + (dir.value === "dec" && p > 100 ? "<p class='note'>⚠️ Decreasing by more than 100% takes the value below zero.</p>" : ""));
        }
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("Calculation", mode), changeFields, reverseFields, out);
    [mode, oldV, newV, baseV, pctV, dir].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    update();
  });

  /* ================= Fraction calculator ================= */
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { var t = a % b; a = b; b = t; } return a || 1; }
  R("fraction-calculator", function (root, h) {
    function fracInputs(whole, n, d) {
      var w = h.input("number", whole); w.step = "1"; w.style.maxWidth = "80px"; w.setAttribute("aria-label", "Whole number part");
      var numI = h.input("number", n); numI.step = "1"; numI.setAttribute("aria-label", "Numerator");
      var denI = h.input("number", d); denI.step = "1"; denI.setAttribute("aria-label", "Denominator");
      var stack = h.el("div");
      stack.style.cssText = "display:flex;flex-direction:column;gap:4px;min-width:90px";
      var bar = h.el("div"); bar.style.cssText = "border-top:2px solid currentColor";
      stack.append(numI, bar, denI);
      var wrap = h.el("div"); wrap.style.cssText = "display:flex;align-items:center;gap:8px";
      wrap.append(w, stack);
      return { wrap: wrap, whole: w, n: numI, d: denI };
    }
    var a = fracInputs("0", "3", "4"), b = fracInputs("0", "5", "6");
    var op = h.select([["+", "＋ Add"], ["-", "− Subtract"], ["*", "× Multiply"], ["/", "÷ Divide"]], "+");
    op.style.cssText = "min-height:44px;font-size:18px;text-align:center";
    var out = h.resultBox();
    function readFrac(f, label) {
      var w = num(f.whole.value), n = num(f.n.value), d = num(f.d.value);
      if (!Number.isInteger(w) || !Number.isInteger(n) || !Number.isInteger(d)) throw new Error(label + ": use whole numbers only.");
      if (d === 0) throw new Error(label + ": denominator cannot be 0.");
      var sign = (w < 0 || (w === 0 && n < 0)) ? -1 : 1;
      return { n: sign * (Math.abs(w) * Math.abs(d) + Math.abs(n)), d: Math.abs(d) * (d < 0 ? -1 : 1) };
    }
    function fmtFrac(n, d) { return d === 1 ? String(n) : n + "/" + d; }
    function update() {
      try {
        var fa = readFrac(a, "First fraction"), fb = readFrac(b, "Second fraction");
        var n, d;
        if (op.value === "+") { n = fa.n * fb.d + fb.n * fa.d; d = fa.d * fb.d; }
        else if (op.value === "-") { n = fa.n * fb.d - fb.n * fa.d; d = fa.d * fb.d; }
        else if (op.value === "*") { n = fa.n * fb.n; d = fa.d * fb.d; }
        else { if (fb.n === 0) throw new Error("Cannot divide by a fraction that equals zero."); n = fa.n * fb.d; d = fa.d * fb.n; }
        if (d < 0) { d = -d; n = -n; }
        var g = gcd(n, d), sn = n / g, sd = d / g;
        var whole = Math.trunc(sn / sd), rem = Math.abs(sn % sd);
        var mixed = rem === 0 ? String(whole) : (whole === 0 ? fmtFrac(sn, sd) : whole + " " + rem + "/" + sd);
        var opSym = { "+": "+", "-": "−", "*": "×", "/": "÷" }[op.value];
        h.show(out, h.statsRow([
          ["Answer (simplified)", fmtFrac(sn, sd)],
          ["Mixed number", mixed],
          ["Decimal", h.fmtNum(sn / sd, 6)],
          ["Percentage", h.fmtNum(sn / sd * 100) + "%"]
        ]) + "<p class='note'>" + h.esc(fmtFrac(fa.n, fa.d) + " " + opSym + " " + fmtFrac(fb.n, fb.d) + " = " + fmtFrac(n, d)) +
          (g > 1 ? ", simplified by dividing top and bottom by " + g + "." : " — already in simplest form.") +
          " Whole-number boxes are optional (for mixed numbers like 1 1/2); leave 0 for plain fractions.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    var rowEl = h.el("div");
    rowEl.style.cssText = "display:flex;align-items:center;gap:14px;flex-wrap:wrap";
    rowEl.append(a.wrap, op, b.wrap);
    root.append(rowEl, out);
    [a.whole, a.n, a.d, b.whole, b.n, b.d, op].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    update();
  });

  /* ================= GPA calculator ================= */
  var GRADE_SCALES = {
    "10": [["10", "O (10)"], ["9", "A+ (9)"], ["8", "A (8)"], ["7", "B+ (7)"], ["6", "B (6)"], ["5", "C (5)"], ["4", "P (4)"], ["0", "F (0)"]],
    "4": [["4", "A (4.0)"], ["3.7", "A− (3.7)"], ["3.3", "B+ (3.3)"], ["3", "B (3.0)"], ["2.7", "B− (2.7)"], ["2.3", "C+ (2.3)"], ["2", "C (2.0)"], ["1.7", "C− (1.7)"], ["1", "D (1.0)"], ["0", "F (0)"]]
  };
  R("gpa-calculator", function (root, h) {
    var scale = h.select([["10", "10-point scale (most Indian universities)"], ["4", "4-point scale (US style)"]], "10");
    var rowsBox = h.el("div"), out = h.resultBox(), rows = [];
    function addRow(subject, credits) {
      var subj = h.input("text", subject || "", "Subject");
      var cred = h.input("number", credits || "4"); cred.step = "any"; cred.min = "0"; cred.setAttribute("aria-label", "Credits");
      var grade = h.select(GRADE_SCALES[scale.value], GRADE_SCALES[scale.value][1][0]);
      grade.setAttribute("aria-label", "Grade");
      var del = h.btn("✕", function () {
        rows = rows.filter(function (r) { return r.wrap !== wrap; });
        wrap.remove(); update();
      }, "ghost");
      del.style.minHeight = "44px"; del.setAttribute("aria-label", "Remove subject");
      var wrap = h.row(h.field("Subject", subj), h.field("Credits", cred), h.field("Grade", grade), del);
      var rec = { wrap: wrap, subj: subj, cred: cred, grade: grade };
      rows.push(rec); rowsBox.appendChild(wrap);
      [subj, cred, grade].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
      return rec;
    }
    function rebuildGrades() {
      rows.forEach(function (r) {
        var oldFrac = num(r.grade.value) / (scale.value === "10" ? 4 : 10); /* keep roughly same standing */
        r.grade.innerHTML = "";
        GRADE_SCALES[scale.value].forEach(function (o) {
          var opt = h.el("option", null, h.esc(o[1])); opt.value = o[0]; r.grade.appendChild(opt);
        });
        var target = oldFrac * num(scale.value), best = GRADE_SCALES[scale.value][0][0], bestDiff = 1e9;
        GRADE_SCALES[scale.value].forEach(function (o) {
          var diff = Math.abs(num(o[0]) - target);
          if (diff < bestDiff) { bestDiff = diff; best = o[0]; }
        });
        r.grade.value = best;
      });
    }
    function update() {
      try {
        var totalCredits = 0, points = 0, counted = 0;
        rows.forEach(function (r) {
          var c = num(r.cred.value);
          if (c < 0) throw new Error("Credits cannot be negative.");
          if (c === 0) return;
          totalCredits += c; points += c * num(r.grade.value); counted++;
        });
        if (!totalCredits) throw new Error("Add at least one subject with credits greater than 0.");
        var gpa = points / totalCredits;
        var stats = [["Your GPA", h.fmtNum(gpa) + " / " + scale.value], ["Total credits", h.fmtNum(totalCredits, 1)], ["Subjects counted", counted]];
        if (scale.value === "10") stats.push(["Approx. percentage (× 9.5)", h.fmtNum(gpa * 9.5) + "%"]);
        else stats.push(["Approx. percentage", h.fmtNum(gpa / 4 * 100) + "%"]);
        h.show(out, h.statsRow(stats) + "<p class='note'>Credit-weighted average: Σ(credits × grade points) ÷ Σcredits. Percentage conversion is the common ×9.5 convention for the 10-point scale — your university may differ.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("Grading scale", scale), rowsBox,
      h.actions(h.btn("＋ Add subject", function () { addRow("", "4"); update(); }, "ghost")), out);
    [["Mathematics", "4"], ["Physics", "4"], ["Programming", "3"], ["English", "2"]].forEach(function (s) { addRow(s[0], s[1]); });
    scale.addEventListener("change", function () { rebuildGrades(); update(); });
    update();
  });

  /* ================= Grade calculator ================= */
  R("grade-calculator", function (root, h) {
    var out1 = h.resultBox(), out2 = h.resultBox();
    var cur = h.input("number", "78"); cur.step = "any";
    var target = h.input("number", "85"); target.step = "any";
    var weight = h.input("number", "40"); weight.step = "any";
    function updateFinal() {
      try {
        var c = num(cur.value), t = num(target.value), w = num(weight.value) / 100;
        if (c < 0 || c > 100 || t < 0 || t > 100) throw new Error("Percentages must be between 0 and 100.");
        if (w <= 0 || w > 1) throw new Error("Final exam weight must be between 1% and 100% of the grade.");
        var required = (t - c * (1 - w)) / w;
        var maxPossible = c * (1 - w) + 100 * w;
        var msg, icon;
        if (required <= 0) { icon = "🎉"; msg = "You have already secured your target — even 0% on the final keeps you at or above " + h.fmtNum(t, 1) + "%."; }
        else if (required <= 60) { icon = "✅"; msg = "Very doable — you need " + h.fmtNum(required, 1) + "% on the final."; }
        else if (required <= 85) { icon = "💪"; msg = "Achievable with solid preparation — you need " + h.fmtNum(required, 1) + "% on the final."; }
        else if (required <= 100) { icon = "🔥"; msg = "Tough but possible — you need " + h.fmtNum(required, 1) + "% on the final. Every mark counts."; }
        else { icon = "⚠️"; msg = "Not reachable: even 100% on the final gives " + h.fmtNum(maxPossible, 1) + "%, short of your " + h.fmtNum(t, 1) + "% target. Aim for the highest grade you can still get."; }
        h.show(out1, h.statsRow([
          ["Required on final", required <= 0 ? "0% (already secured)" : h.fmtNum(required, 1) + "%"],
          ["Highest grade possible", h.fmtNum(maxPossible, 1) + "%"],
          ["Grade if you score 0 on final", h.fmtNum(c * (1 - w), 1) + "%"]
        ]) + "<p style='font-size:16px'>" + icon + " " + h.esc(msg) + "</p>");
      } catch (e) { h.show(out1, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    /* Weighted categories mode */
    var catBox = h.el("div"), catRows = [];
    var catTarget = h.input("number", "85"); catTarget.step = "any";
    function addCat(name, w, score) {
      var nameI = h.input("text", name || "", "e.g. Assignments");
      var wI = h.input("number", w || ""); wI.step = "any"; wI.placeholder = "Weight %";
      var sI = h.input("number", score == null ? "" : score); sI.step = "any"; sI.placeholder = "Score % (blank = pending)";
      var del = h.btn("✕", function () { catRows = catRows.filter(function (r) { return r.wrap !== wrap; }); wrap.remove(); updateCats(); }, "ghost");
      del.style.minHeight = "44px"; del.setAttribute("aria-label", "Remove category");
      var wrap = h.row(h.field("Category", nameI), h.field("Weight (%)", wI), h.field("Your score (%)", sI), del);
      catRows.push({ wrap: wrap, name: nameI, w: wI, s: sI });
      catBox.appendChild(wrap);
      [nameI, wI, sI].forEach(function (i) { i.addEventListener("input", updateCats); });
    }
    function updateCats() {
      try {
        var doneW = 0, pendingW = 0, earned = 0;
        catRows.forEach(function (r) {
          var w = num(r.w.value);
          if (w < 0) throw new Error("Weights cannot be negative.");
          if (r.s.value.trim() === "") pendingW += w;
          else {
            var s = num(r.s.value);
            if (s < 0 || s > 100) throw new Error("Scores must be between 0 and 100%.");
            doneW += w; earned += w * s / 100;
          }
        });
        var totalW = doneW + pendingW;
        if (!totalW) throw new Error("Add at least one category with a weight.");
        var t = num(catTarget.value);
        var currentAvg = doneW ? earned / doneW * 100 : 0;
        var stats = [
          ["Current average (completed work)", doneW ? h.fmtNum(currentAvg, 1) + "%" : "—"],
          ["Weight completed", h.fmtNum(doneW, 1) + "% of " + h.fmtNum(totalW, 1) + "%"],
          ["Points banked", h.fmtNum(earned, 1) + " / " + h.fmtNum(totalW, 1)]
        ];
        var msg = "";
        if (pendingW > 0) {
          var needed = (t / 100 * totalW - earned) / pendingW * 100;
          stats.push(["Needed avg on remaining work for " + h.fmtNum(t, 0) + "%", needed <= 0 ? "0% (already secured 🎉)" : h.fmtNum(needed, 1) + "%"]);
          if (needed > 100) msg = "⚠️ " + h.fmtNum(t, 0) + "% overall is no longer reachable — the maximum now is " + h.fmtNum((earned + pendingW) / totalW * 100, 1) + "%.";
        } else {
          stats.push(["Final grade", h.fmtNum(earned / totalW * 100, 1) + "%"]);
          msg = "All categories are scored — that is your final grade.";
        }
        h.show(out2, h.statsRow(stats) + (msg ? "<p style='font-size:16px'>" + h.esc(msg) + "</p>" : "") +
          (Math.abs(totalW - 100) > 0.01 ? "<p class='note'>Note: your weights add up to " + h.fmtNum(totalW, 1) + "%, not 100% — results are scaled to your total.</p>" : ""));
      } catch (e) { h.show(out2, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.el("h3", null, "🎯 What do I need on the final?"),
      h.row(h.field("Current grade (%)", cur), h.field("Target grade (%)", target), h.field("Final exam weight (%)", weight)),
      out1,
      h.el("h3", null, "🧮 Weighted categories"),
      h.note("Enter each category's weight and your score. Leave the score blank for work still pending (like the final)."),
      catBox,
      h.actions(h.btn("＋ Add category", function () { addCat("", "", null); }, "ghost")),
      h.field("Target overall grade (%)", catTarget),
      out2
    );
    [["Assignments", "20", "90"], ["Midterm", "30", "72"], ["Final exam", "50", null]].forEach(function (c) { addCat(c[0], c[1], c[2]); });
    [cur, target, weight].forEach(function (i) { i.addEventListener("input", updateFinal); });
    catTarget.addEventListener("input", updateCats);
    updateFinal(); updateCats();
  });
})();
