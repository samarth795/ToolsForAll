/* ToolsForAll — Batch 4 calculators. Local formulas only; no network calls. */
(function () {
  "use strict";
  var R = window.TFA.register;
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function numInput(h, value) { var i = h.input("number", value); i.step = "any"; i.inputMode = "decimal"; return i; }
  function cmToFtIn(cm) {
    var totalIn = cm / 2.54, ft = Math.floor(totalIn / 12), inch = totalIn - ft * 12;
    if (inch >= 11.95) { ft += 1; inch = 0; }
    return { ft: ft, inch: inch, totalIn: totalIn, label: ft + " ft " + inch.toFixed(1) + " in" };
  }
  function checkHeight(cm, label) {
    if (!(cm > 0)) throw new Error("Enter a height greater than 0 for " + label + ".");
    if (cm < 30 || cm > 300) throw new Error(label + " looks unrealistic — enter a height between 30 and 300 cm.");
    return cm;
  }

  /* ---------------- height-calculator ---------------- */
  R("height-calculator", function (root, h) {
    var cm = numInput(h, "170"), ft = numInput(h, "5"), inch = numInput(h, "6.9");
    var out = h.resultBox();
    var father = numInput(h, "175"), mother = numInput(h, "162");
    var childSex = h.select([["boy", "Boy"], ["girl", "Girl"]], "boy");
    var childOut = h.resultBox();

    function render(cmVal) {
      var c = cmToFtIn(cmVal);
      h.show(out, h.statsRow([
        ["Height", h.fmtNum(cmVal, 1) + " cm"],
        ["Feet & inches", c.label],
        ["Metres", h.fmtNum(cmVal / 100) + " m"],
        ["Total inches", h.fmtNum(c.totalIn, 1) + " in"],
        ["Decimal feet", h.fmtNum(cmVal / 30.48) + " ft"]
      ]));
    }
    function fromCm() {
      try {
        var v = checkHeight(num(cm.value), "height"), c = cmToFtIn(v);
        ft.value = c.ft; inch.value = c.inch.toFixed(1);
        render(v);
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    function fromFtIn() {
      try {
        var f = num(ft.value), i = num(inch.value);
        if (f < 0 || i < 0) throw new Error("Feet and inches cannot be negative.");
        if (i >= 12) throw new Error("Inches should be under 12 — add the extra foot to the feet box.");
        var v = checkHeight((f * 12 + i) * 2.54, "height");
        cm.value = v.toFixed(1);
        render(v);
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    function child() {
      try {
        var f = checkHeight(num(father.value), "father's height");
        var m = checkHeight(num(mother.value), "mother's height");
        if (f < 100 || m < 100) throw new Error("Parents' heights look too short for this estimate — check the cm values.");
        var boy = (f + m + 13) / 2, girl = (f + m - 13) / 2;
        var picked = childSex.value === "boy" ? boy : girl;
        h.show(childOut, h.statsRow([
          ["Predicted adult height (" + childSex.value + ")", h.fmtNum(picked, 1) + " cm"],
          ["In feet & inches", cmToFtIn(picked).label],
          ["Likely range (±8.5 cm)", h.fmtNum(picked - 8.5, 1) + " – " + h.fmtNum(picked + 8.5, 1) + " cm"]
        ]) + h.table(["Child", "Mid-parental estimate", "Range (±8.5 cm)", "Feet & inches"], [
          ["Boy", h.fmtNum(boy, 1) + " cm", h.fmtNum(boy - 8.5, 1) + " – " + h.fmtNum(boy + 8.5, 1) + " cm", cmToFtIn(boy).label],
          ["Girl", h.fmtNum(girl, 1) + " cm", h.fmtNum(girl - 8.5, 1) + " – " + h.fmtNum(girl + 8.5, 1) + " cm", cmToFtIn(girl).label]
        ]) + "<p class='note'><strong>Estimate only.</strong> Mid-parental formula: boy = (father + mother + 13 cm) ÷ 2, girl = (father + mother − 13 cm) ÷ 2. " +
          "Actual adult height varies with genetics beyond the parents, nutrition, health and puberty timing — many children land outside the ±8.5 cm range. It is not a medical prediction; ask a paediatrician if growth is a concern.</p>");
      } catch (e) { h.show(childOut, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.el("h3", null, "📏 Convert height"),
      h.note("Type in either side — cm and feet/inches stay in sync."),
      h.row(h.field("Centimetres (cm)", cm), h.field("Feet", ft), h.field("Inches", inch)),
      out,
      h.el("h3", null, "👶 Child's predicted adult height"),
      h.row(h.field("Father's height (cm)", father), h.field("Mother's height (cm)", mother), h.field("Child", childSex)),
      childOut
    );
    cm.addEventListener("input", fromCm);
    ft.addEventListener("input", fromFtIn);
    inch.addEventListener("input", fromFtIn);
    on([father, mother, childSex], child);
    fromCm(); child();
  });

  /* ---------------- ideal-weight-calculator ---------------- */
  R("ideal-weight-calculator", function (root, h) {
    var height = numInput(h, "170");
    var gender = h.select([["", "Prefer not to say (show both)"], ["male", "Male"], ["female", "Female"]], "");
    var weight = numInput(h, "");
    weight.placeholder = "Optional";
    var out = h.resultBox();
    function devine(cm, sex) {
      var inchesOver = cm / 2.54 - 60; /* inches over 5 ft */
      return (sex === "male" ? 50 : 45.5) + 2.3 * inchesOver;
    }
    function update() {
      try {
        var cm = checkHeight(num(height.value), "height");
        if (cm < 100) throw new Error("This calculator is meant for adult heights (100 cm and above).");
        var m = cm / 100, low = 18.5 * m * m, high = 24.9 * m * m, mid = 21.7 * m * m;
        var stats = [
          ["Healthy weight range (BMI 18.5–24.9)", h.fmtNum(low, 1) + " – " + h.fmtNum(high, 1) + " kg"],
          ["Middle of that range (BMI 21.7)", h.fmtNum(mid, 1) + " kg"],
          ["Your height", h.fmtNum(cm, 1) + " cm (" + cmToFtIn(cm).label + ")"]
        ];
        if (gender.value) stats.push(["Devine ideal weight (" + gender.value + ")", h.fmtNum(devine(cm, gender.value), 1) + " kg"]);
        var rows = [];
        if (!gender.value || gender.value === "male") rows.push(["Devine formula — male", h.fmtNum(devine(cm, "male"), 1) + " kg", "50 kg + 2.3 kg per inch over 5 ft"]);
        if (!gender.value || gender.value === "female") rows.push(["Devine formula — female", h.fmtNum(devine(cm, "female"), 1) + " kg", "45.5 kg + 2.3 kg per inch over 5 ft"]);
        rows.push(["Healthy BMI range", h.fmtNum(low, 1) + " – " + h.fmtNum(high, 1) + " kg", "BMI 18.5 to 24.9 for this height"]);
        var extra = "";
        if (weight.value.trim() !== "") {
          var w = num(weight.value);
          if (!(w > 0) || w > 500) throw new Error("Enter a current weight between 1 and 500 kg, or leave it blank.");
          var bmi = w / (m * m);
          var where = w < low ? h.fmtNum(low - w, 1) + " kg below the healthy range"
            : w > high ? h.fmtNum(w - high, 1) + " kg above the healthy range"
            : "inside the healthy range";
          extra = "<p>At " + h.esc(h.fmtNum(w, 1)) + " kg your BMI is <strong>" + h.esc(h.fmtNum(bmi, 1)) +
            "</strong> — " + h.esc(where) + " for this height.</p>";
        }
        h.show(out, h.statsRow(stats) + extra +
          h.table(["Method", "Weight", "How it works"], rows) +
          "<p class='note'><strong>Estimate only — not medical advice.</strong> There is no single “ideal” weight: muscle, bone structure, age and health conditions all matter, and BMI does not distinguish muscle from fat. " +
          "The Devine formula was designed for drug dosing, not as a target weight" + (cm < 152.4 ? ", and it is less reliable below 5 ft (152 cm)" : "") +
          ". Use the healthy range as a rough guide and talk to a doctor for personal advice.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.row(h.field("Height (cm)", height), h.field("Gender (optional, for Devine formula)", gender),
        h.field("Current weight (kg, optional)", weight)),
      out
    );
    on([height, gender, weight], update);
    update();
  });

  /* ---------------- body-fat-calculator ---------------- */
  R("body-fat-calculator", function (root, h) {
    var units = h.select([["cm", "Centimetres (weight in kg)"], ["in", "Inches (weight in lb)"]], "cm");
    var gender = h.select([["male", "Male"], ["female", "Female"]], "male");
    var height = numInput(h, "175"), neck = numInput(h, "38"), waist = numInput(h, "85"),
      hip = numInput(h, "95"), weight = numInput(h, "70");
    weight.placeholder = "Optional";
    var hipField = h.field("Hip (widest point)", hip, "Needed for the female formula");
    var out = h.resultBox();
    var prevUnit = "cm";
    var CATS = {
      male: [["Essential fat", 2, 5], ["Athletes", 6, 13], ["Fitness", 14, 17], ["Average", 18, 24], ["Higher body fat", 25, Infinity]],
      female: [["Essential fat", 10, 13], ["Athletes", 14, 20], ["Fitness", 21, 24], ["Average", 25, 31], ["Higher body fat", 32, Infinity]]
    };
    function convertUnits() {
      var to = units.value;
      if (to === prevUnit) { update(); return; }
      var f = to === "in" ? 1 / 2.54 : 2.54;
      [height, neck, waist, hip].forEach(function (i) {
        if (i.value.trim() !== "") i.value = (num(i.value) * f).toFixed(1);
      });
      if (weight.value.trim() !== "") {
        weight.value = (num(weight.value) * (to === "in" ? 2.20462 : 1 / 2.20462)).toFixed(1);
      }
      prevUnit = to;
      update();
    }
    function update() {
      hipField.style.display = gender.value === "female" ? "" : "none";
      try {
        var k = units.value === "in" ? 2.54 : 1, u = units.value;
        var ht = num(height.value) * k, nk = num(neck.value) * k, wa = num(waist.value) * k, hp = num(hip.value) * k;
        if (!(ht > 0) || !(nk > 0) || !(wa > 0)) throw new Error("Enter height, neck and waist measurements greater than 0.");
        if (ht < 100 || ht > 250) throw new Error("Height looks off — check the value and the selected unit (" + u + ").");
        var bf;
        if (gender.value === "male") {
          if (wa <= nk) throw new Error("Waist must be larger than neck for this formula — check your measurements.");
          bf = 495 / (1.0324 - 0.19077 * Math.log10(wa - nk) + 0.15456 * Math.log10(ht)) - 450;
        } else {
          if (!(hp > 0)) throw new Error("Enter a hip measurement for the female formula.");
          if (wa + hp <= nk) throw new Error("Waist + hip must be larger than neck for this formula — check your measurements.");
          bf = 495 / (1.29579 - 0.35004 * Math.log10(wa + hp - nk) + 0.22100 * Math.log10(ht)) - 450;
        }
        if (!isFinite(bf) || bf < 1 || bf > 75) {
          throw new Error("That gives an unrealistic result (" + h.fmtNum(bf, 1) + "%) — re-check the measurements and unit. Measure waist at the navel, neck just below the Adam's apple, tape snug but not tight.");
        }
        var cats = CATS[gender.value], myCat = cats[cats.length - 1][0];
        for (var i = 0; i < cats.length; i++) {
          if (bf >= cats[i][1] && bf < cats[i][2] + (cats[i][2] === Infinity ? 0 : 1)) { myCat = cats[i][0]; break; }
        }
        var stats = [["Estimated body fat", h.fmtNum(bf, 1) + "%"], ["General category", myCat]];
        if (weight.value.trim() !== "") {
          var wKg = num(weight.value) * (units.value === "in" ? 1 / 2.20462 : 1);
          if (!(wKg > 0) || wKg > 500) throw new Error("Enter a weight between 1 and 500, or leave it blank.");
          stats.push(["Fat mass", h.fmtNum(wKg * bf / 100, 1) + " kg"]);
          stats.push(["Lean mass (everything else)", h.fmtNum(wKg * (1 - bf / 100), 1) + " kg"]);
        }
        var rows = cats.map(function (c) {
          var range = c[2] === Infinity ? c[1] + "% and above" : c[1] + "–" + c[2] + "%";
          return [c[0] + (c[0] === myCat ? "  ← you" : ""), range];
        });
        h.show(out, h.statsRow(stats) +
          "<h3 style='margin:14px 0 6px'>General body-fat categories (" + h.esc(gender.value) + ")</h3>" +
          h.table(["Category", "Body fat"], rows) +
          "<p class='note'><strong>Estimate only — not medical advice and not a diagnosis.</strong> The US Navy tape-measure formula can be off by several percentage points; small tape errors (posture, breathing, tape tension, time of day) shift the result. " +
          "Categories are broad general ranges, not health verdicts. Measure waist horizontally at the navel" +
          (gender.value === "female" ? ", hips at the widest point" : "") +
          ", neck just below the Adam's apple. For an accurate assessment, see a health professional.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.row(h.field("Units", units), h.field("Gender", gender)),
      h.row(h.field("Height", height), h.field("Neck", neck), h.field("Waist (at navel)", waist)),
      h.row(hipField, h.field("Weight (optional, for fat/lean mass)", weight)),
      out
    );
    units.addEventListener("change", convertUnits);
    on([gender, height, neck, waist, hip, weight], update);
    update();
  });

  /* ---------------- water-intake-calculator ---------------- */
  R("water-intake-calculator", function (root, h) {
    var weight = numInput(h, "70");
    var activity = h.select([
      ["0", "Sedentary (desk job, little exercise)"],
      ["3", "Lightly active (walks / light exercise)"],
      ["6", "Moderately active (exercise 3–5 days/week)"],
      ["9", "Very active (hard exercise most days)"],
      ["12", "Athlete / heavy physical work"]
    ], "3");
    var climate = h.select([
      ["0", "Normal / air-conditioned"],
      ["250", "Warm weather (+250 ml)"],
      ["500", "Hot or humid (+500 ml)"],
      ["750", "Very hot / outdoor work (+750 ml)"]
    ], "0");
    var out = h.resultBox();
    function update() {
      try {
        var w = num(weight.value);
        if (!(w > 0)) throw new Error("Enter your weight in kg.");
        if (w < 20 || w > 300) throw new Error("Weight looks unrealistic — enter a value between 20 and 300 kg.");
        var perKg = 35 + num(activity.value);
        var baseMl = w * perKg, climateMl = num(climate.value), totalMl = baseMl + climateMl;
        h.show(out, h.statsRow([
          ["Daily water (approx.)", h.fmtNum(totalMl / 1000) + " litres"],
          ["Glasses (250 ml each)", h.fmtNum(totalMl / 250, 1) + " glasses"],
          ["1-litre bottles", h.fmtNum(totalMl / 1000, 1) + " bottles"],
          ["Sensible range (±10%)", h.fmtNum(totalMl * 0.9 / 1000) + " – " + h.fmtNum(totalMl * 1.1 / 1000) + " litres"]
        ]) + h.table(["Part", "Amount"], [
          ["Base: " + h.fmtNum(w, 1) + " kg × " + perKg + " ml/kg (35 ml/kg + activity adjustment)", h.fmtNum(baseMl, 0) + " ml"],
          ["Climate adjustment", climateMl ? "+" + climateMl + " ml" : "0 ml"],
          ["Total", h.fmtNum(totalMl, 0) + " ml (" + h.fmtNum(totalMl / 1000) + " litres)"]
        ]) + "<p class='note'><strong>General guide only.</strong> Formula used: about 35 ml per kg of body weight, plus 0–12 ml/kg for activity level, plus 0–750 ml for hot climate. " +
          "Food, tea, coffee and other drinks also count toward hydration, and thirst is a good signal for most healthy adults. Needs rise with fever, illness, pregnancy/breastfeeding and long exercise; people with kidney or heart conditions may need to limit fluids — follow your doctor's advice in those cases. Spread intake through the day rather than drinking it all at once.</p>");
      } catch (e) { h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>"); }
    }
    root.append(
      h.row(h.field("Weight (kg)", weight), h.field("Activity level", activity), h.field("Climate (optional)", climate)),
      out
    );
    on([weight, activity, climate], update);
    update();
  });
})();
