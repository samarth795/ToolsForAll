(function () {
  "use strict";
  var R = window.TFA.register;
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function today() { return new Date().toISOString().slice(0, 10); }
  /* Generic live calculator: defs = [[key,label,type,value,options?]]; compute(vals,h) -> html string */
  function calc(root, h, defs, compute, extra) {
    var inputs = {}, wraps = [];
    defs.forEach(function (d) {
      var inp;
      if (d[2] === "select") inp = h.select(d[4], d[3]);
      else { inp = h.input(d[2] || "number", d[3]); if (d[2] === "number" || !d[2]) inp.step = "any"; }
      inputs[d[0]] = inp; wraps.push(h.field(d[1], inp));
    });
    var out = h.resultBox();
    function update() {
      var vals = {}; Object.keys(inputs).forEach(function (k) { vals[k] = inputs[k].value; });
      try { h.show(out, compute(vals, h)); }
      catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    Object.keys(inputs).forEach(function (k) { inputs[k].addEventListener("input", update); inputs[k].addEventListener("change", update); });
    // layout: rows of up to 3 fields
    for (var i = 0; i < wraps.length; i += 3) root.appendChild(h.row.apply(null, wraps.slice(i, i + 3)));
    root.appendChild(out);
    if (extra) root.appendChild(h.note(extra));
    update();
    return inputs;
  }
  function need(v, label) { if (!(num(v) > 0)) throw new Error("Enter a value greater than 0 for " + label + "."); return num(v); }

  R("percentage-calculator", function (root, h) {
    calc(root, h, [
      ["mode", "Calculation", "select", "of", [["of", "X% of Y"], ["is", "X is what % of Y?"], ["change", "% change from X to Y"]]],
      ["x", "X", "number", "25"], ["y", "Y", "number", "200"]
    ], function (v) {
      var x = num(v.x), y = num(v.y);
      if (v.mode === "of") return h.statsRow([["Result", h.fmtNum(x / 100 * y)], ["Formula", x + "% × " + y]]);
      if (!y) throw new Error("Y cannot be 0 for this calculation.");
      if (v.mode === "is") return h.statsRow([["Result", h.fmtNum(x / y * 100) + "%"], ["Formula", x + " ÷ " + y + " × 100"]]);
      if (!x) throw new Error("X cannot be 0 for percentage change.");
      var ch = (y - x) / Math.abs(x) * 100;
      return h.statsRow([["Change", (ch >= 0 ? "+" : "") + h.fmtNum(ch) + "%"], ["Difference", h.fmtNum(y - x)]]);
    });
  });

  R("age-calculator", function (root, h) {
    calc(root, h, [["dob", "Date of birth", "date", ""], ["on", "Age on date", "date", today()]], function (v) {
      if (!v.dob) throw new Error("Pick your date of birth.");
      var d = new Date(v.dob + "T00:00:00"), on = new Date((v.on || today()) + "T00:00:00");
      if (on < d) throw new Error("The 'on' date is before the date of birth.");
      var years = on.getFullYear() - d.getFullYear(), months = on.getMonth() - d.getMonth(), days = on.getDate() - d.getDate();
      if (days < 0) { months--; days += new Date(on.getFullYear(), on.getMonth(), 0).getDate(); }
      if (months < 0) { years--; months += 12; }
      var totalDays = Math.floor((on - d) / 86400000);
      var next = new Date(on.getFullYear(), d.getMonth(), d.getDate());
      if (next <= on) next = new Date(on.getFullYear() + 1, d.getMonth(), d.getDate());
      return h.statsRow([
        ["Age", years + " yrs " + months + " mo " + days + " days"],
        ["Total days lived", h.fmtNum(totalDays, 0)],
        ["Total weeks", h.fmtNum(Math.floor(totalDays / 7), 0)],
        ["Next birthday in", Math.ceil((next - on) / 86400000) + " days"]
      ]) + "<p class='note'>Born on a " + d.toLocaleDateString("en-IN", { weekday: "long" }) + ".</p>";
    });
  });

  R("date-difference", function (root, h) {
    calc(root, h, [["a", "Start date", "date", today()], ["b", "End date", "date", today()]], function (v) {
      if (!v.a || !v.b) throw new Error("Pick both dates.");
      var a = new Date(v.a + "T00:00:00"), b = new Date(v.b + "T00:00:00");
      var days = Math.round(Math.abs(b - a) / 86400000);
      var lo = a < b ? a : b, hi = a < b ? b : a;
      var years = hi.getFullYear() - lo.getFullYear(), months = hi.getMonth() - lo.getMonth(), dd = hi.getDate() - lo.getDate();
      if (dd < 0) { months--; dd += new Date(hi.getFullYear(), hi.getMonth(), 0).getDate(); }
      if (months < 0) { years--; months += 12; }
      var work = 0, cur = new Date(lo);
      while (cur < hi) { cur.setDate(cur.getDate() + 1); if (cur.getDay() !== 0 && cur.getDay() !== 6) work++; if (work > 100000) break; }
      return h.statsRow([
        ["Difference", years + " yrs " + months + " mo " + dd + " days"],
        ["Total days", h.fmtNum(days, 0)], ["Weeks", h.fmtNum(Math.floor(days / 7), 0) + " w " + (days % 7) + " d"],
        ["Weekdays (Mon–Fri)", h.fmtNum(work, 0)], ["Hours", h.fmtNum(days * 24, 0)]
      ]);
    });
  });

  R("working-days", function (root, h) {
    var holidays = h.textarea("One holiday per line, YYYY-MM-DD\ne.g. 2026-01-26", 4);
    calc(root, h, [["a", "Start date", "date", today()], ["b", "End date", "date", today()],
      ["sat", "Saturdays", "select", "off", [["off", "Non-working"], ["on", "Working"]]]], function (v) {
      if (!v.a || !v.b) throw new Error("Pick both dates.");
      var a = new Date(v.a + "T00:00:00"), b = new Date(v.b + "T00:00:00");
      if (b < a) throw new Error("End date is before start date.");
      var hol = {};
      holidays.value.split(/\s+/).forEach(function (s) { if (/^\d{4}-\d{2}-\d{2}$/.test(s)) hol[s] = 1; });
      var total = 0, work = 0, weekends = 0, holCount = 0, cur = new Date(a);
      while (cur <= b) {
        total++;
        var iso = cur.toISOString().slice(0, 10), dow = cur.getDay();
        var isWeekend = dow === 0 || (dow === 6 && v.sat === "off");
        if (hol[iso] && !isWeekend) holCount++;
        else if (isWeekend) weekends++;
        else work++;
        cur.setDate(cur.getDate() + 1);
        if (total > 36600) throw new Error("Range too large (max ~100 years).");
      }
      return h.statsRow([["Working days", work], ["Weekend days", weekends], ["Holidays (weekday)", holCount], ["Total days", total]]);
    });
    root.appendChild(h.field("Holidays to exclude (optional)", holidays));
    holidays.addEventListener("input", function () { root.querySelectorAll("input,select").forEach(function (i) { i.dispatchEvent(new Event("input")); }); });
  });

  R("discount-calculator", function (root, h) {
    calc(root, h, [["price", "Original price (₹)", "number", "1999"], ["off", "Discount (%)", "number", "40"],
      ["extra", "Extra discount (%)", "number", "0"], ["gst", "GST on final price (%)", "select", "0", [[0, "No GST"], [5, "5%"], [12, "12%"], [18, "18%"], [28, "28%"]]]],
      function (v) {
        var p = need(v.price, "price"), d1 = num(v.off), d2 = num(v.extra);
        if (d1 < 0 || d1 > 100 || d2 < 0 || d2 > 100) throw new Error("Discount must be between 0 and 100%.");
        var after = p * (1 - d1 / 100) * (1 - d2 / 100), gstAmt = after * num(v.gst) / 100;
        return h.statsRow([["You pay (before GST)", h.inr(after)], ["You save", h.inr(p - after)],
          ["Effective discount", h.fmtNum((1 - after / p) * 100) + "%"],
          ["With GST", h.inr(after + gstAmt)]]);
      });
  });

  R("emi-calculator", function (root, h) {
    calc(root, h, [["p", "Loan amount (₹)", "number", "500000"], ["rate", "Interest rate (% / year)", "number", "9"],
      ["years", "Tenure (years)", "number", "5"]], function (v) {
      var p = need(v.p, "loan amount"), annual = num(v.rate), yrs = need(v.years, "tenure");
      if (annual < 0) throw new Error("Interest rate cannot be negative.");
      var n = Math.round(yrs * 12), r = annual / 1200;
      var emi = r === 0 ? p / n : p * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1);
      var total = emi * n;
      return h.statsRow([["Monthly EMI", h.inr(emi)], ["Total interest", h.inr(total - p)],
        ["Total payment", h.inr(total)], ["Installments", n]]);
    }, "Standard reducing-balance EMI formula. Actual bank EMI may vary slightly with fees and exact dates.");
  });

  R("sip-calculator", function (root, h) {
    calc(root, h, [["m", "Monthly investment (₹)", "number", "10000"], ["ret", "Expected return (% / year)", "number", "12"],
      ["years", "Duration (years)", "number", "10"], ["step", "Annual step-up (%)", "number", "0"]], function (v) {
      var m = need(v.m, "monthly investment"), annual = num(v.ret), yrs = need(v.years, "duration"), step = num(v.step);
      var i = annual / 1200, fv = 0, invested = 0, cur = m;
      for (var y = 0; y < Math.floor(yrs); y++) {
        for (var mo = 0; mo < 12; mo++) { fv = (fv + cur) * (1 + i); invested += cur; }
        cur *= (1 + step / 100);
      }
      var remMonths = Math.round((yrs - Math.floor(yrs)) * 12);
      for (var k = 0; k < remMonths; k++) { fv = (fv + cur) * (1 + i); invested += cur; }
      return h.statsRow([["Invested", h.inr(invested)], ["Estimated gains", h.inr(fv - invested)],
        ["Maturity value", h.inr(fv)], ["Growth multiple", h.fmtNum(invested ? fv / invested : 0) + "×"]]);
    }, "Illustration only — mutual fund returns are not guaranteed. Assumes investment at the start of each month.");
  });

  R("compound-interest", function (root, h) {
    calc(root, h, [["p", "Principal (₹)", "number", "100000"], ["rate", "Rate (% / year)", "number", "8"],
      ["years", "Years", "number", "5"], ["freq", "Compounding", "select", "4", [[1, "Yearly"], [2, "Half-yearly"], [4, "Quarterly"], [12, "Monthly"], [365, "Daily"]]],
      ["add", "Monthly addition (₹)", "number", "0"]], function (v) {
      var p = need(v.p, "principal"), r = num(v.rate) / 100, t = need(v.years, "years"), n = num(v.freq), add = num(v.add);
      var fv = p * Math.pow(1 + r / n, n * t);
      var months = Math.round(t * 12), mi = r / 12;
      if (add > 0) fv += mi === 0 ? add * months : add * ((Math.pow(1 + mi, months) - 1) / mi) * (1 + mi);
      var invested = p + add * months;
      return h.statsRow([["Maturity value", h.inr(fv)], ["Interest earned", h.inr(fv - invested)],
        ["Total invested", h.inr(invested)], ["Effective annual rate", h.fmtNum((Math.pow(1 + r / n, n) - 1) * 100) + "%"]]);
    });
  });

  var UNITS = {
    Length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mile: 1609.344, yard: 0.9144, foot: 0.3048, inch: 0.0254 },
    Weight: { kg: 1, g: 0.001, mg: 0.000001, tonne: 1000, pound: 0.45359237, ounce: 0.028349523 },
    Area: { "sq m": 1, "sq km": 1e6, hectare: 10000, acre: 4046.8564224, "sq foot": 0.09290304, "sq yard": 0.83612736 },
    Volume: { litre: 1, ml: 0.001, "cubic m": 1000, gallon: 3.785411784, cup: 0.236588236 },
    Speed: { "km/h": 1, "m/s": 3.6, mph: 1.609344, knot: 1.852 },
    Data: { MB: 1, KB: 0.001, GB: 1000, TB: 1000000, byte: 0.000001 },
    Time: { hour: 1, minute: 1 / 60, second: 1 / 3600, day: 24, week: 168 }
  };
  R("unit-converter", function (root, h) {
    var cat = h.select(Object.keys(UNITS).concat(["Temperature"]).map(function (c) { return [c, c]; }), "Length");
    var from = h.select([], ""), to = h.select([], ""), val = h.input("number", "1"); val.step = "any";
    var out = h.resultBox();
    function fillUnits() {
      var units = cat.value === "Temperature" ? ["°C", "°F", "K"] : Object.keys(UNITS[cat.value]);
      [from, to].forEach(function (sel, idx) {
        sel.innerHTML = "";
        units.forEach(function (u) { var o = h.el("option", null, h.esc(u)); o.value = u; sel.appendChild(o); });
        sel.value = units[Math.min(idx, units.length - 1)];
      });
    }
    function update() {
      var v = num(val.value), result;
      if (cat.value === "Temperature") {
        var c = from.value === "°C" ? v : from.value === "°F" ? (v - 32) * 5 / 9 : v - 273.15;
        result = to.value === "°C" ? c : to.value === "°F" ? c * 9 / 5 + 32 : c + 273.15;
      } else result = v * UNITS[cat.value][from.value] / UNITS[cat.value][to.value];
      h.show(out, "<p style='font-size:20px'><strong>" + h.esc(h.fmtNum(v, 6)) + " " + h.esc(from.value) + " = " +
        h.esc(h.fmtNum(result, 6)) + " " + h.esc(to.value) + "</strong></p>");
    }
    var swap = h.btn("⇄ Swap", function () { var t = from.value; from.value = to.value; to.value = t; update(); }, "ghost");
    root.append(h.field("Category", cat), h.row(h.field("Value", val), h.field("From", from), h.field("To", to)), h.actions(swap), out);
    cat.addEventListener("change", function () { fillUnits(); update(); });
    [val, from, to].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    fillUnits(); to.value = "km"; update();
  });

  R("currency-converter", function (root, h) {
    var CURR = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "JPY", "CHF", "CNY", "SAR", "QAR", "KWD", "NZD", "ZAR", "THB", "MYR", "HKD", "KRW"];
    var amount = h.input("number", "100"); amount.step = "any"; amount.min = 0;
    var from = h.select(CURR.map(function (c) { return [c, c]; }), "USD");
    var to = h.select(CURR.map(function (c) { return [c, c]; }), "INR");
    var out = h.resultBox(), cache = null;
    function render() {
      if (!cache) return;
      var rates = cache.rates; rates.USD = 1;
      if (!rates[from.value] || !rates[to.value]) { h.show(out, "<p class='note'>Rate not available for that currency pair.</p>"); return; }
      var rate = rates[to.value] / rates[from.value], amt = num(amount.value);
      h.show(out, "<p style='font-size:22px'><strong>" + h.esc(h.fmtNum(amt, 2)) + " " + from.value + " = " +
        h.esc(h.fmtNum(amt * rate, 2)) + " " + to.value + "</strong></p>" +
        "<p class='note'>1 " + from.value + " = " + h.fmtNum(rate, 6) + " " + to.value +
        " · ECB reference rates via frankfurter.dev, dated " + h.esc(cache.date) + ". Indicative only — banks/exchanges add their own margin.</p>");
    }
    function load() {
      h.show(out, "<p class='note'>Loading latest ECB reference rates…</p>");
      fetch("https://api.frankfurter.dev/v1/latest?base=USD").then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
      }).then(function (j) { cache = j; render(); }).catch(function () {
        h.show(out, "<p class='note'>⚠️ Could not fetch exchange rates — you appear to be offline, or the rates service is unavailable. Check your connection and tap “Refresh rates”.</p>");
      });
    }
    var swap = h.btn("⇄ Swap", function () { var t = from.value; from.value = to.value; to.value = t; render(); }, "ghost");
    var refresh = h.btn("Refresh rates", function () { cache = null; load(); }, "ghost");
    root.append(h.row(h.field("Amount", amount), h.field("From", from), h.field("To", to)), h.actions(swap, refresh), out);
    [amount, from, to].forEach(function (i) { i.addEventListener("input", render); i.addEventListener("change", render); });
    load();
  });

  R("bmi-calculator", function (root, h) {
    calc(root, h, [["w", "Weight (kg)", "number", "70"], ["height", "Height (cm)", "number", "170"]], function (v) {
      var w = need(v.w, "weight"), cm = need(v.height, "height"), m = cm / 100, bmi = w / (m * m);
      var cat = bmi < 18.5 ? "Underweight" : bmi < 25 ? "Normal weight" : bmi < 30 ? "Overweight" : "Obese";
      return h.statsRow([["Your BMI", h.fmtNum(bmi, 1)], ["Category", cat],
        ["Healthy weight range", h.fmtNum(18.5 * m * m, 1) + "–" + h.fmtNum(24.9 * m * m, 1) + " kg"]]) +
        "<p class='note'>WHO categories: under 18.5 underweight · 18.5–24.9 normal · 25–29.9 overweight · 30+ obese. BMI is a rough screen, not a diagnosis.</p>";
    });
  });

  R("calorie-calculator", function (root, h) {
    calc(root, h, [["sex", "Sex", "select", "male", [["male", "Male"], ["female", "Female"]]],
      ["age", "Age (years)", "number", "30"], ["w", "Weight (kg)", "number", "70"], ["height", "Height (cm)", "number", "170"],
      ["act", "Activity level", "select", "1.55", [["1.2", "Sedentary (desk job)"], ["1.375", "Light (1–3 days/week)"], ["1.55", "Moderate (3–5 days/week)"], ["1.725", "Active (6–7 days/week)"], ["1.9", "Athlete / physical job"]]],
      ["goal", "Goal", "select", "0", [["0", "Maintain weight"], ["-500", "Lose ~0.5 kg/week"], ["-250", "Lose ~0.25 kg/week"], ["300", "Gain muscle slowly"]]]],
      function (v) {
        var w = need(v.w, "weight"), cm = need(v.height, "height"), age = need(v.age, "age");
        var bmr = 10 * w + 6.25 * cm - 5 * age + (v.sex === "male" ? 5 : -161);
        var tdee = bmr * num(v.act), target = tdee + num(v.goal);
        return h.statsRow([["BMR (at rest)", h.fmtNum(bmr, 0) + " kcal"], ["Maintenance (TDEE)", h.fmtNum(tdee, 0) + " kcal"],
          ["Your target", h.fmtNum(target, 0) + " kcal/day"], ["Protein guide (1.6 g/kg)", h.fmtNum(w * 1.6, 0) + " g/day"]]);
      }, "Mifflin–St Jeor equation. Estimates only — adjust based on your actual progress over 2–3 weeks.");
  });

  R("bill-splitter", function (root, h) {
    calc(root, h, [["total", "Bill total (₹)", "number", "2400"], ["people", "Number of people", "number", "4"],
      ["tip", "Tip (%)", "number", "10"], ["gst", "GST / taxes (%)", "number", "5"]], function (v) {
      var total = need(v.total, "bill total"), people = Math.max(1, Math.round(need(v.people, "people")));
      var grand = total * (1 + num(v.gst) / 100) * (1 + num(v.tip) / 100);
      return h.statsRow([["Per person", h.inr(grand / people)], ["Grand total", h.inr(grand)],
        ["Taxes + tip added", h.inr(grand - total)], ["People", people]]);
    });
  });

  R("tip-calculator", function (root, h) {
    calc(root, h, [["bill", "Bill amount (₹)", "number", "1200"], ["tip", "Tip (%)", "number", "10"],
      ["people", "Split between", "number", "2"]], function (v) {
      var bill = need(v.bill, "bill"), people = Math.max(1, Math.round(num(v.people) || 1));
      var tipAmt = bill * num(v.tip) / 100, total = bill + tipAmt;
      return h.statsRow([["Tip amount", h.inr(tipAmt)], ["Total with tip", h.inr(total)], ["Per person", h.inr(total / people)]]);
    }, "In India, 5–10% is a common tip where service charge is not already added. Check your bill first.");
  });

  R("cgpa-calculator", function (root, h) {
    var mode = h.select([["cgpa", "CGPA → Percentage"], ["pct", "Percentage → CGPA"], ["sem", "Semester SGPA → CGPA (average)"]], "cgpa");
    var val = h.input("number", "8.5"); val.step = "any";
    var sems = h.textarea("Enter SGPA of each semester, separated by spaces or commas\ne.g. 8.2, 8.6, 9.0, 8.8", 3);
    var out = h.resultBox();
    function update() {
      sems.parentElement.style.display = mode.value === "sem" ? "" : "none";
      val.parentElement.style.display = mode.value === "sem" ? "none" : "";
      try {
        if (mode.value === "sem") {
          var list = sems.value.split(/[\s,]+/).map(parseFloat).filter(function (n) { return !isNaN(n); });
          if (!list.length) throw new Error("Enter at least one semester SGPA.");
          list.forEach(function (n) { if (n < 0 || n > 10) throw new Error("SGPA must be between 0 and 10."); });
          var cgpa = list.reduce(function (s, n) { return s + n; }, 0) / list.length;
          h.show(out, h.statsRow([["CGPA", h.fmtNum(cgpa)], ["Percentage (× 9.5)", h.fmtNum(cgpa * 9.5) + "%"], ["Semesters", list.length]]));
        } else if (mode.value === "cgpa") {
          var c = num(val.value); if (c < 0 || c > 10) throw new Error("CGPA must be between 0 and 10.");
          h.show(out, h.statsRow([["Percentage", h.fmtNum(c * 9.5) + "%"], ["Formula", c + " × 9.5"]]));
        } else {
          var p = num(val.value); if (p < 0 || p > 100) throw new Error("Percentage must be between 0 and 100.");
          h.show(out, h.statsRow([["CGPA", h.fmtNum(Math.min(10, p / 9.5))], ["Formula", p + " ÷ 9.5"]]));
        }
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("Conversion", mode), h.field("Value", val), h.field("Semester SGPAs", sems), out,
      h.note("Uses the common CBSE/university convention: Percentage = CGPA × 9.5. Your university may use a different formula — check its official conversion."));
    [mode, val, sems].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    update();
  });

  R("attendance-calculator", function (root, h) {
    calc(root, h, [["attended", "Classes attended", "number", "42"], ["total", "Total classes held", "number", "60"],
      ["target", "Target attendance (%)", "number", "75"]], function (v) {
      var a = num(v.attended), t = need(v.total, "total classes"), target = num(v.target) / 100;
      if (a > t) throw new Error("Attended cannot be more than total classes.");
      if (target <= 0 || target >= 1) throw new Error("Target must be between 1% and 99%.");
      var pct = a / t * 100, msg;
      if (a / t >= target) {
        var canMiss = Math.floor(a / target - t);
        msg = "✅ You are above target. You can miss up to " + canMiss + " more class(es) and stay at or above " + v.target + "%.";
      } else {
        var needClasses = Math.ceil((target * t - a) / (1 - target));
        msg = "⚠️ Below target. Attend the next " + needClasses + " class(es) in a row to reach " + v.target + "%.";
      }
      return h.statsRow([["Current attendance", h.fmtNum(pct, 1) + "%"], ["Attended / Total", a + " / " + t]]) +
        "<p style='font-size:16px'>" + h.esc(msg) + "</p>";
    });
  });
})();
