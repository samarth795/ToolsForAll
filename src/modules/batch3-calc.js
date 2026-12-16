(function () {
  "use strict";
  var R = window.TFA.register;
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function need(v, label) { if (!(num(v) > 0)) throw new Error("Enter a value greater than 0 for " + label + "."); return num(v); }
  function clampNonNeg(v, label) { var n = num(v); if (n < 0) throw new Error(label + " cannot be negative."); return n; }
  function whole(v, label) {
    var n = num(v);
    if (!Number.isInteger(n)) throw new Error(label + " must be a whole number.");
    return n;
  }

  /* Generic live calculator (same pattern as calc.js / calc2.js):
     defs = [[key,label,type,value,options?,hint?]] */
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

  /* ================= Fixed deposit (FD) ================= */
  R("fd-calculator", function (root, h) {
    calc(root, h, [
      ["principal", "Deposit amount (₹)", "number", "100000"],
      ["rate", "Interest rate (% / year)", "number", "7"],
      ["years", "Tenure (years)", "number", "5"],
      ["months", "Plus extra months", "number", "0"],
      ["freq", "Compounding", "select", "4", [["4", "Quarterly (most Indian banks)"], ["12", "Monthly"], ["2", "Half-yearly"], ["1", "Yearly"]]]
    ], function (v) {
      var p = need(v.principal, "deposit amount");
      var rate = clampNonNeg(v.rate, "Interest rate");
      if (rate > 30) throw new Error("Interest rate looks too high — enter the annual rate in %, e.g. 7 for 7%.");
      var yrs = whole(v.years, "Tenure (years)"), mos = whole(v.months, "Extra months");
      if (yrs < 0 || mos < 0) throw new Error("Tenure cannot be negative.");
      var totalMonths = yrs * 12 + mos;
      if (totalMonths <= 0) throw new Error("Enter a tenure of at least 1 month.");
      if (totalMonths > 50 * 12) throw new Error("Tenure looks too long (max 50 years).");
      var n = num(v.freq), t = totalMonths / 12, r = rate / 100;
      var maturity = p * Math.pow(1 + r / n, n * t);
      var interest = maturity - p;
      var effYield = (Math.pow(1 + r / n, n) - 1) * 100;
      var tenureLabel = (yrs ? yrs + (yrs === 1 ? " year" : " years") : "") +
        (yrs && mos ? " " : "") + (mos ? mos + (mos === 1 ? " month" : " months") : "");
      return h.statsRow([
        ["Maturity value", h.inr(maturity)],
        ["Interest earned", h.inr(interest)],
        ["Total invested", h.inr(p)],
        ["Tenure", tenureLabel],
        ["Effective annual yield", h.fmtNum(effYield) + "%"]
      ]) + "<p class='note'>Formula: maturity = P × (1 + r/n)<sup>n×t</sup>, where P is the deposit, r the annual rate, n the compounding periods per year and t the tenure in years. " +
        "Interest is compounded and reinvested (cumulative FD) — a non-cumulative FD paying interest out monthly/quarterly earns less. " +
        "FD interest is taxable at your slab rate (TDS applies above the bank's threshold), and premature withdrawal usually attracts a penalty.</p>";
    });
  });

  /* ================= Recurring deposit (RD) ================= */
  R("rd-calculator", function (root, h) {
    calc(root, h, [
      ["monthly", "Monthly deposit (₹)", "number", "5000"],
      ["rate", "Interest rate (% / year)", "number", "7"],
      ["years", "Tenure (years)", "number", "5"],
      ["months", "Plus extra months", "number", "0"]
    ], function (v) {
      var deposit = need(v.monthly, "monthly deposit");
      var rate = clampNonNeg(v.rate, "Interest rate");
      if (rate > 30) throw new Error("Interest rate looks too high — enter the annual rate in %, e.g. 7 for 7%.");
      var yrs = whole(v.years, "Tenure (years)"), mos = whole(v.months, "Extra months");
      if (yrs < 0 || mos < 0) throw new Error("Tenure cannot be negative.");
      var totalMonths = yrs * 12 + mos;
      if (totalMonths <= 0) throw new Error("Enter a tenure of at least 1 month.");
      if (totalMonths > 50 * 12) throw new Error("Tenure looks too long (max 50 years).");

      /* Transparent month-by-month simulation:
         - deposit lands at the START of each month, so it earns interest that month;
         - interest accrues monthly at rate/12 on the balance;
         - accrued interest is credited (compounded) only at each quarter-end
           (every 3rd month), matching quarterly compounding in Indian RDs;
         - any accrued interest left at maturity is credited in full. */
      var balance = 0, accrued = 0, rows = [];
      for (var m = 1; m <= totalMonths; m++) {
        balance += deposit;
        accrued += balance * (rate / 100 / 12);
        if (m % 3 === 0) { balance += accrued; accrued = 0; }
        if (m % 12 === 0 || m === totalMonths) {
          rows.push([
            m === totalMonths && m % 12 !== 0 ? "Month " + m + " (maturity)" : "Year " + (m / 12),
            h.inr(deposit * m), h.inr(balance + accrued)
          ]);
        }
      }
      var maturity = balance + accrued;
      var invested = deposit * totalMonths;
      return h.statsRow([
        ["Maturity value", h.inr(maturity)],
        ["Interest earned", h.inr(maturity - invested)],
        ["Total invested", h.inr(invested) + " (" + h.inr(deposit) + " × " + totalMonths + " months)"]
      ]) + "<h3 style='margin:14px 0 6px'>Growth over time</h3>" +
        h.table(["When", "Deposited so far", "Balance (incl. accrued interest)"], rows) +
        "<p class='note'>How this is calculated: your deposit is added at the start of each month, interest accrues monthly at the annual rate ÷ 12, " +
        "and the accrued interest is credited to the balance only every quarter (quarterly compounding, as Indian banks do for RDs). " +
        "The exact maturity amount can differ by a few rupees from your bank's figure depending on the deposit date within the month and their rounding. " +
        "RD interest is taxable at your slab rate; missing instalments may attract a small penalty.</p>";
    });
  });

  /* ================= PPF ================= */
  R("ppf-calculator", function (root, h) {
    calc(root, h, [
      ["yearly", "Yearly deposit (₹)", "number", "100000", null, "PPF allows up to ₹1,50,000 per financial year"],
      ["rate", "Interest rate (% / year)", "number", "7.1", null, "Current PPF rate is 7.1% (set by the government each quarter)"],
      ["years", "Years", "number", "15", null, "PPF matures in 15 years; extend in 5-year blocks (15–50 here)"]
    ], function (v) {
      var deposit = need(v.yearly, "yearly deposit");
      var rate = clampNonNeg(v.rate, "Interest rate");
      if (rate > 20) throw new Error("Interest rate looks too high — enter the annual rate in %, e.g. 7.1 for 7.1%.");
      var years = whole(v.years, "Years");
      if (years < 15 || years > 50) throw new Error("PPF runs for at least 15 years — enter between 15 and 50 years.");
      /* Assumption: the full yearly deposit is made at the START of each year,
         so it earns a full year of interest. */
      var balance = 0, rows = [];
      for (var y = 1; y <= years; y++) {
        balance += deposit;
        var interest = balance * rate / 100;
        balance += interest;
        rows.push(["Year " + y, h.inr(deposit), h.inr(interest), h.inr(balance)]);
      }
      var invested = deposit * years;
      return h.statsRow([
        ["Maturity value", h.inr(balance)],
        ["Interest earned (tax-free)", h.inr(balance - invested)],
        ["Total invested", h.inr(invested) + " (" + h.inr(deposit) + " × " + years + " years)"]
      ]) + (deposit > 150000
        ? "<p class='note'>⚠️ PPF accepts at most ₹1,50,000 per financial year — deposits above that earn no interest, so this projection overstates what a real PPF account would pay.</p>"
        : "") +
        "<h3 style='margin:14px 0 6px'>Year-by-year growth</h3>" +
        h.table(["Year", "Deposit", "Interest earned", "Balance"], rows) +
        "<p class='note'>Assumption: you deposit the full amount at the start of each year (in practice, depositing before the 5th of April gets you the maximum interest). " +
        "Real PPF interest is calculated monthly on the lowest balance between the 5th and month-end, then credited yearly, and the government can change the rate each quarter — " +
        "so treat this as a projection at a constant " + h.esc(h.fmtNum(rate, 1)) + "%. PPF deposits qualify under Section 80C (old regime) and the interest and maturity are tax-free (EEE).</p>";
    });
  });

  /* ================= Fuel cost ================= */
  R("fuel-cost-calculator", function (root, h) {
    calc(root, h, [
      ["distance", "Distance (km)", "number", "100"],
      ["mileage", "Mileage (km per litre)", "number", "15", null, "Your vehicle's real-world average, not the brochure figure"],
      ["price", "Fuel price (₹ per litre)", "number", "105"],
      ["passengers", "Split between people (optional)", "number", "", null, "Leave blank if you are not splitting the cost"]
    ], function (v) {
      var dist = need(v.distance, "distance");
      var mileage = need(v.mileage, "mileage");
      var price = need(v.price, "fuel price");
      var people = 1, split = String(v.passengers).trim() !== "";
      if (split) {
        people = whole(v.passengers, "Number of people");
        if (people < 1) throw new Error("Number of people must be at least 1.");
        if (people > 100) throw new Error("That is a lot of people for one vehicle — check the number.");
      }
      var litres = dist / mileage;
      var total = litres * price;
      var stats = [
        ["Total fuel cost", h.inr(total)],
        ["Fuel needed", h.fmtNum(litres) + " litres"],
        ["Cost per km", "₹" + h.fmtNum(total / dist)]
      ];
      if (split && people > 1) stats.push(["Cost per person (" + people + " people)", h.inr(total / people)]);
      stats.push(["Cost per 100 km", h.inr(total / dist * 100)]);
      return h.statsRow(stats) +
        "<p class='note'>Fuel needed = distance ÷ mileage; cost = litres × price per litre. " +
        "Real mileage drops in city traffic, with AC on, and on hills — if your car shows 18 km/l on the highway but 12 in the city, use the figure that matches this trip. " +
        "Tolls, parking and food stops are extra.</p>";
    });
  });

  /* ================= Electricity bill ================= */
  R("electricity-bill-calculator", function (root, h) {
    var mode = h.select([["units", "I know my units (kWh)"], ["appliance", "Estimate from an appliance (watts × hours × days)"]], "units");
    var units = h.input("number", "200"); units.step = "any";
    var watts = h.input("number", "1500"); watts.step = "any";
    var hours = h.input("number", "6"); hours.step = "any";
    var days = h.input("number", "30"); days.step = "any";
    var qty = h.input("number", "1"); qty.step = "1";
    var rate = h.input("number", "7"); rate.step = "any";
    var fixed = h.input("number", "50"); fixed.step = "any";
    var duty = h.input("number", "5"); duty.step = "any";
    var out = h.resultBox();
    var unitsFields = h.row(h.field("Units consumed (kWh)", units, "1 unit = 1 kWh — check your last bill or meter reading"));
    var applianceFields = h.row(
      h.field("Appliance power (watts)", watts, "Printed on the appliance label, e.g. AC ≈ 1500W, fan ≈ 75W"),
      h.field("Hours used per day", hours),
      h.field("Days in the billing period", days),
      h.field("Number of appliances", qty)
    );
    var chargeFields = h.row(
      h.field("Rate (₹ per unit)", rate, "Your slab rate — bills often charge more per unit as usage rises"),
      h.field("Fixed charge (₹)", fixed),
      h.field("Electricity duty (%)", duty, "State duty/tax on the bill; set 0 if not applicable")
    );
    function update() {
      unitsFields.style.display = mode.value === "units" ? "" : "none";
      applianceFields.style.display = mode.value === "appliance" ? "" : "none";
      try {
        var kwh;
        if (mode.value === "units") {
          kwh = clampNonNeg(units.value, "Units");
        } else {
          var w = need(watts.value, "appliance power (watts)");
          var hrs = clampNonNeg(hours.value, "Hours per day");
          if (hrs > 24) throw new Error("Hours per day cannot be more than 24.");
          var d = clampNonNeg(days.value, "Days");
          if (d > 366) throw new Error("Days look too many — a billing period is usually about 30 days.");
          var q = whole(qty.value, "Number of appliances");
          if (q < 1) throw new Error("Number of appliances must be at least 1.");
          kwh = w * hrs * d * q / 1000;
        }
        var r = clampNonNeg(rate.value, "Rate per unit");
        var fx = clampNonNeg(fixed.value, "Fixed charge");
        var dutyPct = clampNonNeg(duty.value, "Electricity duty");
        if (dutyPct > 100) throw new Error("Electricity duty cannot be more than 100%.");
        var energy = kwh * r;
        var subtotal = energy + fx;
        var dutyAmt = subtotal * dutyPct / 100;
        var total = subtotal + dutyAmt;
        var rows = [
          ["Energy charge (" + h.fmtNum(kwh) + " units × ₹" + h.fmtNum(r) + ")", h.inr(energy)],
          ["Fixed charge", h.inr(fx)],
          ["Subtotal", h.inr(subtotal)]
        ];
        if (dutyPct > 0) rows.push(["Electricity duty (" + h.fmtNum(dutyPct, 1) + "%)", h.inr(dutyAmt)]);
        rows.push(["Estimated bill", h.inr(total)]);
        h.show(out, h.statsRow([
          ["Estimated bill", h.inr(total)],
          ["Units (kWh)", h.fmtNum(kwh)],
          ["Average cost per unit", kwh > 0 ? "₹" + h.fmtNum(total / kwh) : "—"]
        ]) + "<h3 style='margin:14px 0 6px'>Bill breakup</h3>" +
          h.table(["Charge", "Amount"], rows) +
          "<p class='note'>Estimate only: most Indian electricity boards use slab rates (the per-unit price rises with usage), plus fuel adjustment charges and other levies that vary by state and month. " +
          "Duty here is applied on energy + fixed charge. " +
          (mode.value === "appliance"
            ? "Units = watts × hours × days × quantity ÷ 1000. Appliances like ACs and fridges cycle on and off, so real usage is usually lower than the label watts suggest."
            : "For a closer estimate, use the exact units and slab rates from your last bill.") + "</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(h.field("How do you want to calculate?", mode), unitsFields, applianceFields, chargeFields, out);
    [mode, units, watts, hours, days, qty, rate, fixed, duty].forEach(function (i) {
      i.addEventListener("input", update); i.addEventListener("change", update);
    });
    update();
  });

  /* ================= Date add / subtract ================= */
  function isoLocal(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseIsoDate(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!m) throw new Error("Pick a valid start date.");
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3]))
      throw new Error("That start date does not exist — check the day and month.");
    return d;
  }
  function addMonthsClamped(d, months) {
    var day = d.getDate();
    var target = new Date(d.getFullYear(), d.getMonth() + months, 1);
    var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, lastDay)); /* 31 Jan + 1 month → 28/29 Feb, not 3 Mar */
    return target;
  }
  function fmtDateLong(d) {
    return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  R("date-add-subtract", function (root, h) {
    var start = h.input("date", isoLocal(new Date()));
    var op = h.select([["add", "Add"], ["subtract", "Subtract"]], "add");
    var amount = h.input("number", "30"); amount.step = "1"; amount.min = "0";
    var unit = h.select([["days", "Days"], ["weeks", "Weeks"], ["months", "Months"], ["years", "Years"]], "days");
    var out = h.resultBox();
    function update() {
      try {
        var base = parseIsoDate(start.value);
        var amt = whole(amount.value, "Amount");
        if (amt < 0) throw new Error("Amount cannot be negative — use Subtract to go backwards.");
        if (amt > 100000) throw new Error("That amount is too large — try a smaller number.");
        var signed = op.value === "add" ? amt : -amt;
        var result;
        if (unit.value === "days") { result = new Date(base); result.setDate(result.getDate() + signed); }
        else if (unit.value === "weeks") { result = new Date(base); result.setDate(result.getDate() + signed * 7); }
        else if (unit.value === "months") result = addMonthsClamped(base, signed);
        else result = addMonthsClamped(base, signed * 12);
        var today = new Date(); today.setHours(0, 0, 0, 0);
        var diffToday = Math.round((result - today) / 86400000);
        var diffStart = Math.round((result - base) / 86400000);
        var fromToday = diffToday === 0 ? "Today" :
          diffToday > 0 ? "In " + h.fmtNum(diffToday, 0) + (diffToday === 1 ? " day" : " days") + " from today" :
          h.fmtNum(-diffToday, 0) + (diffToday === -1 ? " day ago" : " days ago");
        var unitLabel = amt === 1 ? unit.value.slice(0, -1) : unit.value;
        h.show(out, h.statsRow([
          ["Result date", fmtDateLong(result)],
          ["Weekday", result.toLocaleDateString("en-IN", { weekday: "long" })],
          ["Compared to today", fromToday],
          ["Days from start date", (diffStart > 0 ? "+" : "") + h.fmtNum(diffStart, 0)]
        ]) + "<p class='note'>" + h.esc(fmtDateLong(base)) + " " + (op.value === "add" ? "plus" : "minus") + " " +
          h.esc(h.fmtNum(amt, 0) + " " + unitLabel) + " is <strong>" + h.esc(fmtDateLong(result)) + "</strong> (" + h.esc(isoLocal(result)) + "). " +
          "Month and year arithmetic clamps to the end of shorter months (31 January + 1 month = 28/29 February). " +
          "Handy for due dates, notice periods, visa validity and project deadlines.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.row(h.field("Start date", start), h.field("Add or subtract?", op),
        h.field("Amount", amount), h.field("Unit", unit)),
      out
    );
    [start, op, amount, unit].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    update();
  });

  /* ================= Sleep calculator ================= */
  function fmtTime12(totalMinutes) {
    var dayOffset = Math.floor(totalMinutes / 1440);
    var mins = ((totalMinutes % 1440) + 1440) % 1440;
    var hh = Math.floor(mins / 60), mm = mins % 60;
    var suffix = hh < 12 ? "AM" : "PM";
    var h12 = hh % 12 === 0 ? 12 : hh % 12;
    var label = h12 + ":" + String(mm).padStart(2, "0") + " " + suffix;
    if (dayOffset < 0) label += " (previous night)";
    else if (dayOffset > 0) label += " (next day)";
    return label;
  }
  R("sleep-calculator", function (root, h) {
    var mode = h.select([
      ["wake", "I need to wake up at… (when should I sleep?)"],
      ["bed", "I am going to bed at… (when should I wake up?)"]
    ], "wake");
    var time = h.input("time", "07:00");
    var buffer = h.input("number", "14"); buffer.step = "1"; buffer.min = "0"; buffer.max = "120";
    var out = h.resultBox();
    function update() {
      try {
        var m = /^(\d{1,2}):(\d{2})$/.exec(String(time.value || ""));
        if (!m) throw new Error("Pick a time first.");
        var base = Number(m[1]) * 60 + Number(m[2]);
        var buf = whole(buffer.value, "Time to fall asleep");
        if (buf < 0 || buf > 120) throw new Error("Time to fall asleep should be between 0 and 120 minutes (14 is typical).");
        var rows = [], headline;
        [6, 5, 4].forEach(function (cycles) {
          var sleepMins = cycles * 90;
          var target = mode.value === "wake" ? base - buf - sleepMins : base + buf + sleepMins;
          rows.push([
            fmtTime12(target),
            cycles + " cycles",
            h.fmtNum(sleepMins / 60, 1) + " hours",
            cycles === 6 ? "⭐ Best — full night" : cycles === 5 ? "✅ Good for most adults" : "Minimum — short night"
          ]);
        });
        headline = mode.value === "wake"
          ? "To wake up at " + fmtTime12(base) + " feeling fresh, try to be in bed by one of these times:"
          : "If you go to bed at " + fmtTime12(base) + ", set your alarm for one of these times:";
        h.show(out, "<p style='font-size:16px'>" + h.esc(headline) + "</p>" +
          h.table([mode.value === "wake" ? "Be in bed by" : "Wake up at", "Sleep cycles", "Sleep duration", ""], rows) +
          "<p class='note'>Sleep runs in roughly 90-minute cycles, and waking at the end of a cycle (rather than in deep sleep mid-cycle) usually feels easier. " +
          "The times above include " + h.esc(String(buf)) + " minutes to fall asleep. Most adults need 7–9 hours (5–6 cycles); " +
          "cycle length varies a little from person to person, so treat these as a guide, not a rule.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.field("What do you want to plan?", mode),
      h.row(h.field("Time", time), h.field("Minutes to fall asleep", buffer, "Average is about 14 minutes")),
      out
    );
    [mode, time, buffer].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    update();
  });
})();
