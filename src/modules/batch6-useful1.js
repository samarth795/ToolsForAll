(function () {
  "use strict";
  var R = window.TFA.register;

  /* ---------- shared helpers ---------- */
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function needPos(v, label) {
    var n = num(v);
    if (!(n > 0)) throw new Error("Enter a value greater than 0 for " + label + ".");
    return n;
  }
  function needRange(v, label, lo, hi) {
    var n = num(v);
    if (isNaN(parseFloat(v)) || n < lo || n > hi) {
      throw new Error(label + " must be between " + lo + " and " + hi + ".");
    }
    return n;
  }
  function watch(inputs, fn) {
    inputs.forEach(function (i) {
      i.addEventListener("input", fn);
      i.addEventListener("change", fn);
    });
  }
  function numInput(h, value, min, max, step) {
    var i = h.input("number", value);
    i.step = step || "any";
    if (min != null) i.min = min;
    if (max != null) i.max = max;
    i.inputMode = "decimal";
    return i;
  }
  function inr2(h, n) { return "₹" + h.fmtNum(n, 2); }
  function shortInr(h, n) {
    var a = Math.abs(n), sign = n < 0 ? "-" : "";
    if (a >= 1e7) return sign + "₹" + h.fmtNum(a / 1e7) + " Cr";
    if (a >= 1e5) return sign + "₹" + h.fmtNum(a / 1e5) + " L";
    if (a >= 1000) return sign + "₹" + h.fmtNum(a / 1000) + "k";
    return sign + h.inr(a);
  }
  /* Monthly EMI for principal P, annual rate %, n months. */
  function emiFor(P, annualRate, n) {
    var r = annualRate / 1200;
    if (r === 0) return P / n;
    var f = Math.pow(1 + r, n);
    return P * r * f / (f - 1);
  }
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function thisMonth() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  }
  /* "2027-01" + offset months -> "Jan 2027"; returns "" for bad input. */
  function monthLabel(ym, offset) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
    if (!m) return "";
    var total = (+m[1]) * 12 + (+m[2] - 1) + offset;
    return MONTHS[((total % 12) + 12) % 12] + " " + Math.floor(total / 12);
  }
  function errHtml(h, e) { return "<p class='note'>⚠️ " + h.esc(e.message || String(e)) + "</p>"; }

  /* ================= 1. Loan amortization schedule ================= */
  R("loan-amortization-schedule", function (root, h) {
    var principal = numInput(h, 5000000, 1);
    var rate = numInput(h, 8.5, 0, 50);
    var tenure = numInput(h, 20, 0);
    var unit = h.select([["years", "Years"], ["months", "Months"]], "years");
    var start = h.input("month", thisMonth());
    var view = h.select([["monthly", "Full monthly schedule"], ["yearly", "Yearly summary"]], "monthly");
    var out = h.resultBox();
    var lastRows = null, lastSummary = "";

    function compute() {
      var P = needPos(principal.value, "loan amount");
      var annual = needRange(rate.value, "Interest rate", 0, 50);
      var t = needPos(tenure.value, "tenure");
      var n = Math.round(unit.value === "years" ? t * 12 : t);
      if (n < 1 || n > 600) throw new Error("Tenure must work out to between 1 and 600 months (50 years).");
      var r = annual / 1200;
      var emi = emiFor(P, annual, n);
      var balance = P, rows = [], totalInterest = 0, totalPaid = 0;
      for (var m = 1; m <= n; m++) {
        var interest = balance * r;
        var princ = emi - interest;
        var pay = emi;
        if (m === n || princ >= balance) { princ = balance; pay = princ + interest; }
        balance = Math.max(0, balance - princ);
        totalInterest += interest; totalPaid += pay;
        rows.push({ m: m, pay: pay, princ: princ, interest: interest, balance: balance });
        if (balance <= 0) break;
      }
      lastRows = rows;
      var payoff = monthLabel(start.value, rows.length - 1);
      lastSummary = "Loan " + h.inr(P) + " at " + h.fmtNum(annual) + "% for " + rows.length +
        " months: EMI " + inr2(h, emi) + ", total interest " + h.inr(totalInterest) +
        ", total payable " + h.inr(totalPaid) + (payoff ? ", last EMI " + payoff : "") + ".";

      var html = h.statsRow([
        ["Monthly EMI", inr2(h, emi)],
        ["Total interest", h.inr(totalInterest)],
        ["Total payable", h.inr(totalPaid)],
        ["Interest is", h.fmtNum(totalInterest / P * 100, 1) + "% of loan"],
        ["Payments", rows.length + (payoff ? " · ends " + payoff : "")]
      ]);
      if (view.value === "yearly") {
        var yRows = [];
        for (var y = 0; y * 12 < rows.length; y++) {
          var slice = rows.slice(y * 12, y * 12 + 12);
          var sum = function (k) { return slice.reduce(function (s, x) { return s + x[k]; }, 0); };
          yRows.push([
            "Year " + (y + 1) + (monthLabel(start.value, y * 12) ? " (" + monthLabel(start.value, y * 12) + ")" : ""),
            inr2(h, sum("pay")), inr2(h, sum("princ")), inr2(h, sum("interest")),
            inr2(h, slice[slice.length - 1].balance)
          ]);
        }
        html += h.table(["Year", "Paid", "Principal", "Interest", "Balance left"], yRows);
      } else {
        html += h.table(["Month", "EMI", "Principal", "Interest", "Balance left"], rows.map(function (x) {
          var lbl = monthLabel(start.value, x.m - 1);
          return [x.m + (lbl ? " · " + lbl : ""), inr2(h, x.pay), inr2(h, x.princ),
            inr2(h, x.interest), inr2(h, x.balance)];
        }));
      }
      html += "<p class='note'>Fixed-rate, reducing-balance loan with EMI paid monthly. " +
        "Prepayments, processing fees, insurance and rate changes are not included — your bank's schedule may differ slightly.</p>";
      h.show(out, html);
    }
    function update() {
      try { compute(); } catch (e) { lastRows = null; h.show(out, errHtml(h, e)); }
    }

    root.append(
      h.row(h.field("Loan amount (₹)", principal), h.field("Interest rate (% per year)", rate)),
      h.row(h.field("Tenure", tenure), h.field("Tenure in", unit), h.field("First EMI month", start)),
      h.row(h.field("Show", view)),
      h.actions(
        h.btn("Download schedule (CSV)", function () {
          if (!lastRows) throw new Error("Fix the inputs above first — there is no schedule to download yet.");
          var csv = [["Month", "Month label", "EMI", "Principal", "Interest", "Balance left"]].concat(
            lastRows.map(function (x) {
              return [x.m, monthLabel(start.value, x.m - 1), x.pay.toFixed(2),
                x.princ.toFixed(2), x.interest.toFixed(2), x.balance.toFixed(2)];
            }));
          h.downloadText(h.toCsv(csv), "loan-amortization-schedule.csv", "text/csv;charset=utf-8");
        }),
        h.copyBtn(function () {
          if (!lastSummary) throw new Error("Nothing to copy yet.");
          return lastSummary;
        }, "Copy summary")
      ),
      out
    );
    watch([principal, rate, tenure, unit, start, view], update);
    update();
  });

  /* ================= 2. Time duration calculator ================= */
  R("time-duration-calculator", function (root, h) {
    function timeInput(value) {
      var i = h.input("time", value);
      i.step = "1";
      return i;
    }
    var startT = timeInput("09:30:00"), endT = timeInput("17:45:00");
    var baseT = timeInput("17:45:00");
    var op = h.select([["add", "Add duration"], ["sub", "Subtract duration"]], "add");
    var dH = numInput(h, 1, 0, null, "1"), dM = numInput(h, 30, 0, null, "1"), dS = numInput(h, 0, 0, null, "1");
    var out = h.resultBox();

    function parseTime(v, label) {
      var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(v || "").trim());
      if (!m) throw new Error("Pick a valid " + label + " time.");
      var hh = +m[1], mm = +m[2], ss = +(m[3] || 0);
      if (hh > 23 || mm > 59 || ss > 59) throw new Error("Pick a valid " + label + " time.");
      return hh * 3600 + mm * 60 + ss;
    }
    function pad2(n) { return String(n).padStart(2, "0"); }
    function fmtClock(totalSec) {
      var s = ((totalSec % 86400) + 86400) % 86400;
      return pad2(Math.floor(s / 3600)) + ":" + pad2(Math.floor(s % 3600 / 60)) + ":" + pad2(s % 60);
    }
    function fmt12(totalSec) {
      var s = ((totalSec % 86400) + 86400) % 86400;
      var hh = Math.floor(s / 3600), ap = hh >= 12 ? "PM" : "AM";
      var h12 = hh % 12 === 0 ? 12 : hh % 12;
      return h12 + ":" + pad2(Math.floor(s % 3600 / 60)) + ":" + pad2(s % 60) + " " + ap;
    }
    function fmtDur(sec) {
      return Math.floor(sec / 3600) + "h " + Math.floor(sec % 3600 / 60) + "m " + (sec % 60) + "s";
    }

    function update() {
      try {
        var a = parseTime(startT.value, "start"), b = parseTime(endT.value, "end");
        var crossMidnight = b < a;
        var dur = crossMidnight ? b + 86400 - a : b - a;

        var base = parseTime(baseT.value, "base");
        var addSec = Math.round(needRange(dH.value || 0, "Duration hours", 0, 100000)) * 3600 +
          Math.round(needRange(dM.value || 0, "Duration minutes", 0, 100000)) * 60 +
          Math.round(needRange(dS.value || 0, "Duration seconds", 0, 100000));
        var signed = op.value === "add" ? addSec : -addSec;
        var result = base + signed;
        var dayOffset = Math.floor(result / 86400);
        var dayText = dayOffset === 0 ? "same day" :
          (dayOffset > 0 ? "+" + dayOffset + " day" + (dayOffset > 1 ? "s" : "") + " (next day" + (dayOffset > 1 ? "s" : "") + ")"
            : dayOffset + " day" + (dayOffset < -1 ? "s" : "") + " (previous day" + (dayOffset < -1 ? "s" : "") + ")");

        h.show(out,
          "<p><strong>Duration between the two times</strong></p>" +
          h.statsRow([
            ["Duration", fmtDur(dur)],
            ["Total minutes", h.fmtNum(dur / 60, dur % 60 ? 2 : 0)],
            ["Total seconds", h.fmtNum(dur, 0)],
            ["Decimal hours", h.fmtNum(dur / 3600, 4) + " h"]
          ]) +
          (crossMidnight
            ? "<p class='note'>End time is earlier than start, so it is treated as the next day (crosses midnight).</p>"
            : (dur === 0 ? "<p class='note'>Same start and end time = 0. If you meant a full day, that is 24h 0m 0s.</p>" : "")) +
          "<p><strong>" + (op.value === "add" ? "Adding to" : "Subtracting from") + " a time</strong></p>" +
          h.statsRow([
            ["Result time", fmtClock(result)],
            ["In 12-hour format", fmt12(result)],
            ["Day", dayText],
            ["Duration used", fmtDur(addSec)]
          ]));
      } catch (e) { h.show(out, errHtml(h, e)); }
    }

    root.append(
      h.el("p", null, "<strong>1 · How long between two times?</strong>"),
      h.row(h.field("Start time", startT), h.field("End time", endT)),
      h.el("p", null, "<strong>2 · Add or subtract a duration</strong>"),
      h.row(h.field("Base time", baseT), h.field("Operation", op)),
      h.row(h.field("Hours", dH), h.field("Minutes", dM), h.field("Seconds", dS)),
      out,
      h.note("Works across midnight: 22:00 to 06:00 is 8 hours (a night shift), and adding hours past 23:59 rolls into the next day.")
    );
    watch([startT, endT, baseT, op, dH, dM, dS], update);
    update();
  });

  /* ================= 3. Meeting cost calculator ================= */
  R("meeting-cost-calculator", function (root, h) {
    var people = numInput(h, 8, 1, null, "1");
    var hourly = numInput(h, 800, 0);
    var minutes = numInput(h, 60, 0);
    var perWeek = numInput(h, 1, 0);
    var weeksYear = numInput(h, 48, 1, 53, "1");
    var out = h.resultBox();

    /* Live ticker state */
    var tickerBox = h.resultBox();
    var accumulatedMs = 0, startedAt = null, timer = null;
    function elapsedMs() {
      return accumulatedMs + (startedAt ? Date.now() - startedAt : 0);
    }
    function costPerSecond() {
      return Math.max(0, num(people.value)) * Math.max(0, num(hourly.value)) / 3600;
    }
    function paintTicker() {
      var sec = Math.floor(elapsedMs() / 1000);
      var clock = String(Math.floor(sec / 3600)).padStart(2, "0") + ":" +
        String(Math.floor(sec % 3600 / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
      h.show(tickerBox, h.statsRow([
        ["Meeting running for", clock],
        ["Cost so far", inr2(h, costPerSecond() * elapsedMs() / 1000)],
        ["Burning", inr2(h, costPerSecond()) + " / second"],
        ["That is", h.inr(costPerSecond() * 60) + " / minute"]
      ]));
    }
    function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
    var startBtn = h.btn("▶ Start live cost ticker", function () {
      if (startedAt) { /* pause */
        accumulatedMs = elapsedMs(); startedAt = null; stopTimer();
        startBtn.textContent = "▶ Resume ticker";
        paintTicker();
        return;
      }
      startedAt = Date.now();
      startBtn.textContent = "⏸ Pause ticker";
      paintTicker();
      stopTimer();
      timer = setInterval(function () {
        if (!document.body.contains(tickerBox)) { stopTimer(); return; }
        paintTicker();
      }, 250);
    });
    var resetBtn = h.btn("Reset ticker", function () {
      accumulatedMs = 0; startedAt = null; stopTimer();
      startBtn.textContent = "▶ Start live cost ticker";
      tickerBox.hidden = true;
    }, "ghost");

    function update() {
      try {
        var p = Math.round(needPos(people.value, "number of people"));
        var hr = needRange(hourly.value, "Average hourly cost", 0, 10000000);
        var mins = needPos(minutes.value, "meeting duration");
        var freq = needRange(perWeek.value, "Meetings per week", 0, 100);
        var weeks = Math.round(needRange(weeksYear.value, "Working weeks per year", 1, 53));
        var perMeeting = p * hr * mins / 60;
        var perYear = perMeeting * freq * weeks;
        h.show(out, h.statsRow([
          ["Cost per meeting", h.inr(perMeeting)],
          ["Per person", h.inr(hr * mins / 60)],
          ["Per month", h.inr(perYear / 12)],
          ["Per year", h.inr(perYear)],
          ["Person-hours / year", h.fmtNum(p * mins / 60 * freq * weeks, 1) + " h"]
        ]) + "<p class='note'>Assumes " + h.esc(String(freq)) + " meeting(s) a week for " + weeks +
          " working weeks a year; monthly = yearly ÷ 12. Hourly cost should include salary + overheads " +
          "(a rough guide: monthly CTC ÷ 160, then add ~30–50% for overheads). Shortening this meeting by 15 minutes " +
          "would save " + h.inr(p * hr * 0.25 * freq * weeks) + " a year.</p>");
        if (startedAt || accumulatedMs) paintTicker();
      } catch (e) { h.show(out, errHtml(h, e)); }
    }

    root.append(
      h.row(h.field("People in the meeting", people), h.field("Average hourly cost per person (₹)", hourly)),
      h.row(h.field("Duration (minutes)", minutes), h.field("Times per week", perWeek),
        h.field("Working weeks / year", weeksYear)),
      out,
      h.actions(startBtn, resetBtn),
      tickerBox,
      h.note("Start the ticker when the meeting begins and share your screen — watching ₹ tick away ends long meetings fast. Nothing leaves your browser.")
    );
    watch([people, hourly, minutes, perWeek, weeksYear], update);
    update();
  });

  /* ================= 4. Rent vs buy calculator ================= */
  R("rent-vs-buy-calculator", function (root, h) {
    var price = numInput(h, 8000000, 1);
    var downPct = numInput(h, 20, 0, 100);
    var rate = numInput(h, 8.5, 0, 30);
    var tenureY = numInput(h, 20, 1, 40, "1");
    var rent = numInput(h, 25000, 0);
    var rentInc = numInput(h, 5, 0, 30);
    var appr = numInput(h, 6, 0, 30);
    var maintPct = numInput(h, 1, 0, 10);
    var investRet = numInput(h, 7, 0, 30);
    var horizonY = numInput(h, 10, 1, 40, "1");
    var out = h.resultBox();

    function chart(snaps) {
      var W = 640, H = 260, padL = 8, padR = 8, padT = 14, padB = 26;
      var vals = [0];
      snaps.forEach(function (s) { vals.push(s.buyer, s.renter); });
      var min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
      if (max === min) max = min + 1;
      var x = function (i) { return padL + (W - padL - padR) * (snaps.length < 2 ? 0 : i / (snaps.length - 1)); };
      var y = function (v) { return padT + (H - padT - padB) * (1 - (v - min) / (max - min)); };
      var line = function (key) {
        return snaps.map(function (s, i) { return x(i).toFixed(1) + "," + y(s[key]).toFixed(1); }).join(" ");
      };
      var last = snaps[snaps.length - 1];
      return "<svg viewBox='0 0 " + W + " " + H + "' style='width:100%;height:auto;display:block' role='img' " +
        "aria-label='Net worth over time: buying versus renting and investing'>" +
        "<line x1='" + padL + "' y1='" + y(0).toFixed(1) + "' x2='" + (W - padR) + "' y2='" + y(0).toFixed(1) +
        "' stroke='currentColor' stroke-opacity='.25'/>" +
        "<polyline fill='none' stroke='#2e9e5b' stroke-width='3' points='" + line("buyer") + "'/>" +
        "<polyline fill='none' stroke='#e07b2a' stroke-width='3' points='" + line("renter") + "'/>" +
        "<text x='" + padL + "' y='12' font-size='13' fill='currentColor'>Net worth: top " + h.esc(shortInr(h, max)) + "</text>" +
        "<text x='" + padL + "' y='" + (H - 6) + "' font-size='13' fill='currentColor'>Year 0</text>" +
        "<text x='" + (W - padR) + "' y='" + (H - 6) + "' font-size='13' text-anchor='end' fill='currentColor'>Year " +
        last.year + "</text></svg>" +
        "<p class='note'><span style='color:#2e9e5b'>■</span> Buying (home value − loan left) &nbsp; " +
        "<span style='color:#e07b2a'>■</span> Renting + investing the difference</p>";
    }

    function update() {
      try {
        var P = needPos(price.value, "home price");
        var down = P * needRange(downPct.value, "Down payment %", 0, 100) / 100;
        var annual = needRange(rate.value, "Loan interest rate", 0, 30);
        var tenureM = Math.round(needRange(tenureY.value, "Loan tenure (years)", 1, 40)) * 12;
        var rent0 = needRange(rent.value, "Monthly rent", 0, 100000000);
        var rInc = needRange(rentInc.value, "Rent increase %", 0, 30) / 100;
        var ap = needRange(appr.value, "Home appreciation %", 0, 30) / 100;
        var maint = needRange(maintPct.value, "Maintenance %", 0, 10) / 100;
        var invM = Math.pow(1 + needRange(investRet.value, "Investment return %", 0, 30) / 100, 1 / 12) - 1;
        var years = Math.round(needRange(horizonY.value, "Years you will stay", 1, 40));

        var loan = P - down;
        var emi = loan > 0 ? emiFor(loan, annual, tenureM) : 0;
        var rM = annual / 1200;
        var balance = loan;
        /* Renter starts by investing the down payment and every month invests
           (buyer's outflow − rent), so both spend the same from income. */
        var invested = down;
        var rentPaid = 0, emiPaid = 0, interestPaid = 0, maintPaid = 0;
        var snaps = [{ year: 0, buyer: down, renter: down, home: P, loan: loan, rentMo: rent0, buyMo: emi }];
        var breakEven = null;

        for (var m = 1; m <= years * 12; m++) {
          var homeVal = P * Math.pow(1 + ap, m / 12);
          var maintMo = homeVal * maint / 12;
          var emiMo = 0;
          if (balance > 0 && m <= tenureM) {
            var interest = balance * rM;
            var princ = Math.min(balance, emi - interest);
            emiMo = princ + interest;
            balance -= princ;
            interestPaid += interest; emiPaid += emiMo;
          }
          maintPaid += maintMo;
          var rentMo = rent0 * Math.pow(1 + rInc, Math.floor((m - 1) / 12));
          rentPaid += rentMo;
          invested = invested * (1 + invM) + (emiMo + maintMo - rentMo);
          if (m % 12 === 0) {
            var buyerNW = homeVal - balance;
            snaps.push({ year: m / 12, buyer: buyerNW, renter: invested, home: homeVal,
              loan: balance, rentMo: rentMo, buyMo: emiMo + maintMo });
            if (breakEven === null && buyerNW >= invested && m > 12) breakEven = m / 12;
          }
        }
        var end = snaps[snaps.length - 1];
        var diff = end.buyer - end.renter;
        var verdict = Math.abs(diff) < 1 ? "Almost exactly even" :
          (diff > 0 ? "Buying ahead by " + shortInr(h, diff) : "Renting ahead by " + shortInr(h, -diff));

        h.show(out, h.statsRow([
          ["After " + years + " years", verdict],
          ["Down payment", h.inr(down) + " · loan " + h.inr(loan)],
          ["EMI", emi ? inr2(h, emi) + " / month" : "No loan"],
          ["Home value then", h.inr(end.home)],
          ["Loan still owed", h.inr(end.loan)],
          ["Break-even", breakEven ? "Year " + breakEven : "Not within " + years + " years"]
        ]) + chart(snaps) +
        h.table(["Year", "Rent / month", "EMI + upkeep / month", "Home value", "Loan left",
          "Buyer net worth", "Renter net worth"], snaps.slice(1).map(function (s) {
          return [s.year, h.inr(s.rentMo), h.inr(s.buyMo), h.inr(s.home), h.inr(s.loan),
            h.inr(s.buyer), h.inr(s.renter)];
        })) +
        "<p class='note'><strong>How this is compared (same money out of pocket):</strong> the buyer pays the down payment (" +
        h.inr(down) + "), EMI and upkeep. The renter invests that same down payment and, each month, invests the difference " +
        "between the buyer's EMI + upkeep and the rent. Totals over " + years + " years — rent paid " + h.inr(rentPaid) +
        "; EMI paid " + h.inr(emiPaid) + " (of which interest " + h.inr(interestPaid) + "); upkeep " + h.inr(maintPaid) + ".</p>" +
        "<p class='note'><strong>Honest assumptions, all editable above:</strong> rent rises " + h.esc(String(rentInc.value)) +
        "%/yr, home value rises " + h.esc(String(appr.value)) + "%/yr, upkeep (maintenance + property tax + insurance) is " +
        h.esc(String(maintPct.value)) + "% of home value/yr, investments return " + h.esc(String(investRet.value)) +
        "%/yr, loan rate stays fixed. NOT included: stamp duty &amp; registration (often 5–7% in India), selling costs, " +
        "rent deposit, tax benefits on home loan/HRA, or the freedom to move. Small changes in appreciation flip the answer — " +
        "try pessimistic numbers too. This is an estimate, not financial advice.</p>");
      } catch (e) { h.show(out, errHtml(h, e)); }
    }

    root.append(
      h.row(h.field("Home price (₹)", price), h.field("Down payment (%)", downPct),
        h.field("Years you will stay / compare", horizonY)),
      h.row(h.field("Loan interest rate (%/yr)", rate), h.field("Loan tenure (years)", tenureY),
        h.field("Monthly rent for a similar home (₹)", rent)),
      h.row(h.field("Rent increase (%/yr)", rentInc), h.field("Home appreciation (%/yr)", appr),
        h.field("Upkeep: maintenance+tax+insurance (% of value/yr)", maintPct)),
      h.row(h.field("Return if you invest instead (%/yr)", investRet)),
      out
    );
    watch([price, downPct, rate, tenureY, rent, rentInc, appr, maintPct, investRet, horizonY], update);
    update();
  });

  /* ================= 5. Credit card payoff calculator ================= */
  R("credit-card-payoff-calculator", function (root, h) {
    var balanceIn = numInput(h, 85000, 1);
    var apr = numInput(h, 42, 0, 100);
    var mode = h.select([["payment", "I will pay a fixed amount monthly"],
      ["target", "I want to clear it in X months"]], "payment");
    var paymentIn = numInput(h, 5000, 0);
    var targetIn = numInput(h, 18, 1, 360, "1");
    var out = h.resultBox();
    var lastRows = null;

    function simulate(balance, annualApr, payment) {
      var r = annualApr / 1200, bal = balance, rows = [], totalInterest = 0;
      for (var m = 1; m <= 1200 && bal > 0.005; m++) {
        var interest = bal * r;
        var pay = Math.min(payment, bal + interest);
        var princ = pay - interest;
        bal = Math.max(0, bal - princ);
        totalInterest += interest;
        rows.push({ m: m, pay: pay, interest: interest, princ: princ, balance: bal });
      }
      return { rows: rows, totalInterest: totalInterest, cleared: bal <= 0.005 };
    }
    function monthsText(n) {
      var y = Math.floor(n / 12), m = n % 12;
      return n + " months" + (y ? " (" + y + " yr" + (m ? " " + m + " mo" : "") + ")" : "");
    }

    function update() {
      try {
        var bal = needPos(balanceIn.value, "card balance");
        var annual = needRange(apr.value, "APR", 0, 100);
        var r = annual / 1200;
        var firstInterest = bal * r;
        var payment;
        if (mode.value === "target") {
          var t = Math.round(needRange(targetIn.value, "Target months", 1, 360));
          payment = emiFor(bal, annual, t);
        } else {
          payment = needPos(paymentIn.value, "monthly payment");
        }

        if (payment <= firstInterest + 0.005) {
          lastRows = null;
          var need3 = emiFor(bal, annual, 36), need1 = emiFor(bal, annual, 12);
          h.show(out, "<p class='note'>🚨 <strong>This payment never clears the card.</strong> " +
            "Interest alone is " + inr2(h, firstInterest) + " in the first month, and you are paying " +
            inr2(h, payment) + " — the balance " +
            (payment < firstInterest ? "actually <strong>grows</strong> every month." : "stays stuck forever.") +
            "</p>" + h.statsRow([
              ["Interest in month 1", inr2(h, firstInterest)],
              ["Your payment", inr2(h, payment)],
              ["Pay this to clear in 3 years", inr2(h, need3) + " / month"],
              ["Pay this to clear in 1 year", inr2(h, need1) + " / month"]
            ]) + "<p class='note'>This is the minimum-due trap: paying only the minimum (often ~5% of the balance) " +
            "keeps you in debt for years. Switch to “clear it in X months” above to pick a payoff date instead.</p>");
          return;
        }

        var sim = simulate(bal, annual, payment);
        lastRows = sim.rows;
        var n = sim.rows.length;
        var payoff = monthLabel(thisMonth(), n - 1);
        var extra = "";
        if (mode.value === "payment") {
          var faster = simulate(bal, annual, payment + 1000);
          if (faster.cleared && faster.rows.length < n) {
            extra = "<p class='note'>💡 Paying just ₹1,000 more a month (" + h.inr(payment + 1000) +
              ") clears it in " + monthsText(faster.rows.length) + " and saves " +
              h.inr(sim.totalInterest - faster.totalInterest) + " in interest.</p>";
          }
        }
        var yRows = [];
        for (var y = 0; y * 12 < n; y++) {
          var slice = sim.rows.slice(y * 12, y * 12 + 12);
          var sum = function (k) { return slice.reduce(function (s, x) { return s + x[k]; }, 0); };
          yRows.push(["Year " + (y + 1), inr2(h, sum("pay")), inr2(h, sum("interest")),
            inr2(h, slice[slice.length - 1].balance)]);
        }
        h.show(out, h.statsRow([
          ["Monthly payment", inr2(h, payment)],
          ["Debt-free in", monthsText(n) + (payoff ? " · " + payoff : "")],
          ["Total interest", h.inr(sim.totalInterest)],
          ["Total you pay", h.inr(bal + sim.totalInterest)],
          ["Last payment", inr2(h, sim.rows[n - 1].pay)]
        ]) + extra +
        h.table(["Year", "Paid", "Interest", "Balance left"], yRows) +
        "<p class='note'>Assumes no new spending on the card, a fixed APR and monthly interest. " +
        "Indian cards actually charge interest daily on the full amount if the total due is not paid, " +
        "plus GST on interest and fees — so the real cost is usually a bit higher. Paying the full statement balance is always cheapest.</p>");
      } catch (e) { lastRows = null; h.show(out, errHtml(h, e)); }
    }

    root.append(
      h.row(h.field("Card balance (₹)", balanceIn), h.field("APR (% per year)", apr)),
      h.row(h.field("Plan", mode), h.field("Monthly payment (₹)", paymentIn),
        h.field("…or clear in (months)", targetIn)),
      h.actions(h.btn("Download monthly schedule (CSV)", function () {
        if (!lastRows) throw new Error("No payoff schedule yet — increase the payment so it beats the monthly interest.");
        var csv = [["Month", "Payment", "Interest", "Principal", "Balance left"]].concat(
          lastRows.map(function (x) {
            return [x.m, x.pay.toFixed(2), x.interest.toFixed(2), x.princ.toFixed(2), x.balance.toFixed(2)];
          }));
        h.downloadText(h.toCsv(csv), "credit-card-payoff-schedule.csv", "text/csv;charset=utf-8");
      })),
      out,
      h.note("Typical Indian credit-card APRs are 36–48% a year. Check your statement for yours.")
    );
    watch([balanceIn, apr, mode, paymentIn, targetIn], update);
    update();
  });

  /* ================= 6. Roman numeral converter ================= */
  R("roman-numeral-converter", function (root, h) {
    var TABLE = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
      [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    var STRICT = /^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

    function toRoman(n) {
      var out = "";
      TABLE.forEach(function (pair) {
        while (n >= pair[0]) { out += pair[1]; n -= pair[0]; }
      });
      return out;
    }
    function fromRoman(s) {
      var vals = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
      var total = 0;
      for (var i = 0; i < s.length; i++) {
        var cur = vals[s[i]], next = i + 1 < s.length ? vals[s[i + 1]] : 0;
        total += cur < next ? -cur : cur;
      }
      return total;
    }
    function breakdown(n) {
      var parts = [];
      [1000, 100, 10, 1].forEach(function (place) {
        var digit = Math.floor(n / place) % 10;
        if (digit) parts.push(h.fmtNum(digit * place, 0) + " = " + toRoman(digit * place));
      });
      return parts.join(" · ");
    }

    var numberIn = numInput(h, 2026, 1, 3999, "1");
    var romanIn = h.input("text", "MMXXVI", "e.g. MMXXVI");
    romanIn.style.textTransform = "uppercase";
    var out = h.resultBox();
    var current = { n: 2026, roman: "MMXXVI" };

    function showResult(n, roman) {
      current = { n: n, roman: roman };
      h.show(out, h.statsRow([
        ["Number", h.fmtNum(n, 0)],
        ["Roman numeral", roman]
      ]) + "<p class='note'>Breakdown: " + h.esc(breakdown(n)) + "</p>");
    }
    function showError(msg) {
      current = null;
      h.show(out, "<p class='note'>⚠️ " + h.esc(msg) + "</p>");
    }
    function fromNumber() {
      var raw = String(numberIn.value).trim();
      if (!raw) { showError("Enter a whole number between 1 and 3999."); return; }
      var n = Number(raw);
      if (!isFinite(n) || Math.floor(n) !== n) { showError("Roman numerals only cover whole numbers — no decimals."); return; }
      if (n < 1 || n > 3999) { showError("Out of range: standard Roman numerals go from 1 (I) to 3999 (MMMCMXCIX). There is no Roman zero."); return; }
      var roman = toRoman(n);
      romanIn.value = roman;
      showResult(n, roman);
    }
    function fromRomanInput() {
      var s = String(romanIn.value).trim().toUpperCase();
      if (!s) { showError("Type a Roman numeral using I, V, X, L, C, D and M."); return; }
      if (/[^IVXLCDM]/.test(s)) { showError("Only the letters I, V, X, L, C, D and M are Roman numerals."); return; }
      if (!STRICT.test(s)) {
        showError("“" + s + "” is not a correctly written Roman numeral. Remember: V, L and D never repeat, " +
          "I/X/C repeat at most 3 times, and you subtract only I, X or C (so 4 is IV, not IIII; 99 is XCIX, not IC).");
        return;
      }
      var n = fromRoman(s);
      numberIn.value = n;
      showResult(n, s);
    }

    root.append(
      h.row(h.field("Number (1–3999)", numberIn), h.field("Roman numeral", romanIn)),
      h.actions(h.copyBtn(function () {
        if (!current) throw new Error("Enter a valid number or Roman numeral first.");
        return current.n + " = " + current.roman;
      }, "Copy result")),
      out,
      h.el("div", null, h.table(["Symbol", "I", "V", "X", "L", "C", "D", "M"],
        [["Value", "1", "5", "10", "50", "100", "500", "1,000"]])),
      h.note("Type in either box — the other updates live. Handy for clock faces, book chapters, " +
        "movie sequels, Super Bowls and tattoo checks. Years work too: 2026 = MMXXVI.")
    );
    numberIn.addEventListener("input", fromNumber);
    romanIn.addEventListener("input", fromRomanInput);
    showResult(2026, "MMXXVI");
  });

  /* ================= 7. Contact card (vCard) QR ================= */
  R("contact-card-qr", function (root, h) {
    var name = h.input("text", "Priya Sharma", "Full name");
    var phone = h.input("tel", "+91 98765 43210", "+91 …");
    var email = h.input("email", "priya@example.com", "you@example.com");
    var company = h.input("text", "Acme Technologies", "Company / organisation");
    var title = h.input("text", "", "Job title (optional)");
    var website = h.input("url", "", "Website (optional)");
    var out = h.resultBox();
    var svg = "", vcard = "", renderSeq = 0;

    function escV(s) {
      return String(s).trim().replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n")
        .replace(/,/g, "\\,").replace(/;/g, "\\;");
    }
    function fileSlug() {
      var s = name.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      return s || "contact";
    }
    function buildVCard() {
      var fullName = name.value.trim();
      if (!fullName) throw new Error("Enter a name — a contact card needs at least that.");
      var mail = email.value.trim();
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
        throw new Error("That email address does not look right.");
      }
      var tel = phone.value.trim();
      if (tel && !/^\+?[\d\s\-()]+$/.test(tel)) {
        throw new Error("Phone number can only contain digits, spaces, +, - and brackets.");
      }
      var site = website.value.trim();
      if (site && !/^https?:\/\//i.test(site)) site = "https://" + site;
      var parts = fullName.split(/\s+/);
      var family = parts.length > 1 ? parts[parts.length - 1] : "";
      var given = parts.length > 1 ? parts.slice(0, -1).join(" ") : fullName;
      var lines = ["BEGIN:VCARD", "VERSION:3.0",
        "N:" + escV(family) + ";" + escV(given) + ";;;",
        "FN:" + escV(fullName)];
      if (company.value.trim()) lines.push("ORG:" + escV(company.value));
      if (title.value.trim()) lines.push("TITLE:" + escV(title.value));
      if (tel) lines.push("TEL;TYPE=CELL:" + tel.replace(/\s+/g, " "));
      if (mail) lines.push("EMAIL;TYPE=INTERNET:" + mail);
      if (site) lines.push("URL:" + site);
      lines.push("END:VCARD");
      return lines.join("\r\n");
    }

    function render() {
      var seq = ++renderSeq;
      var card;
      try { card = buildVCard(); }
      catch (e) { svg = ""; vcard = ""; h.show(out, errHtml(h, e)); return; }
      vcard = card;
      h.loadScript(h.CDN.qrcode).then(function () {
        if (seq !== renderSeq) return; /* a newer edit already won */
        var q;
        try {
          q = qrcode(0, "M"); q.addData(card); q.make();
        } catch (e1) {
          q = qrcode(0, "L"); q.addData(card); q.make(); /* longer cards fit at L */
        }
        svg = q.createSvgTag({ cellSize: 8, margin: 16, scalable: true });
        h.show(out,
          "<div style='max-width:320px;margin:0 auto;background:#fff;padding:8px'>" + svg + "</div>" +
          "<p class='note'>Scan with a phone camera to save <strong>" + h.esc(name.value.trim()) +
          "</strong> as a contact.</p>" +
          "<pre style='white-space:pre-wrap;word-break:break-all'>" + h.esc(card) + "</pre>");
      }).catch(function (e) {
        if (seq !== renderSeq) return;
        svg = "";
        h.show(out, "<p class='note'>⚠️ " + h.esc(e.message ||
          "Could not generate the QR — the details may be too long. Shorten them and try again.") + "</p>");
      });
    }

    root.append(
      h.row(h.field("Full name", name), h.field("Phone (with country code)", phone)),
      h.row(h.field("Email", email), h.field("Company", company)),
      h.row(h.field("Job title", title), h.field("Website", website)),
      h.actions(
        h.btn("Download QR (PNG)", function () {
          if (!svg) throw new Error("Enter valid details first so a QR code is generated.");
          var url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
          var img = new Image();
          return new Promise(function (resolve, reject) {
            img.onload = function () {
              var c = h.canvas(1024, 1024), x = c.getContext("2d");
              x.fillStyle = "#fff"; x.fillRect(0, 0, 1024, 1024);
              x.drawImage(img, 0, 0, 1024, 1024);
              URL.revokeObjectURL(url);
              h.canvasBlob(c).then(function (b) {
                h.download(b, fileSlug() + "-contact-qr.png"); resolve();
              }, reject);
            };
            img.onerror = function () { reject(new Error("PNG export failed — try the SVG download.")); };
            img.src = url;
          });
        }),
        h.btn("Download QR (SVG)", function () {
          if (!svg) throw new Error("Enter valid details first so a QR code is generated.");
          h.downloadText(svg, fileSlug() + "-contact-qr.svg", "image/svg+xml");
        }, "ghost"),
        h.btn("Download .vcf file", function () {
          if (!vcard) throw new Error("Enter valid details first.");
          h.downloadText(vcard, fileSlug() + ".vcf", "text/vcard;charset=utf-8");
        }, "ghost"),
        h.copyBtn(function () {
          if (!vcard) throw new Error("Nothing to copy yet.");
          return vcard;
        }, "Copy vCard text")
      ),
      out,
      h.note("Replace the sample details with your own. Print the QR on a visiting card, menu, shop counter or " +
        "LinkedIn banner — anyone scanning it saves your contact instantly, no typing. Generated entirely in your " +
        "browser; your details are never uploaded.")
    );
    watch([name, phone, email, company, title, website], render);
    render();
  });
})();
