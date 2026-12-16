/* ToolsForAll — Office & Business tools, batch 3. Canvas + printable docs, browser-only. */
(function () {
  "use strict";
  var R = window.TFA.register;
  function on(els, fn) { els.forEach(function (e) { e.addEventListener("input", fn); e.addEventListener("change", fn); }); }
  function fld(h, label, val, ph, type) { var i = h.input(type || "text", val == null ? "" : val, ph || ""); return { wrap: h.field(label, i), input: i }; }
  function area(h, label, val, rows, ph) { var t = h.textarea(ph || "", rows || 3); t.value = val || ""; return { wrap: h.field(label, t), input: t }; }
  function todayISO() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function fmtDate(s) {
    if (!s) return "";
    var d = new Date(s + "T00:00:00");
    return isNaN(d) ? s : d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  }
  function todayLabel() { return new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }); }
  function lines(h, s) { return h.esc(s || "").replace(/\n/g, "<br>"); }
  function previewBox(h) { var d = h.el("div", "result"); d.style.background = "#fff"; d.style.color = "#1a1a2e"; return d; }
  function docShell(h, title, bodyHtml) {
    return "<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + h.esc(title) + "</title><style>" +
      "body{font-family:Georgia,'Times New Roman',serif;color:#1a1a2e;margin:0;padding:40px 48px;line-height:1.6;font-size:15px}" +
      "h1{font-size:26px;margin:0 0 4px}h2{font-size:15px;text-transform:uppercase;letter-spacing:1px;border-bottom:2px solid #4f46e5;padding-bottom:4px;margin:22px 0 10px;color:#3730a3}" +
      "p{margin:10px 0}ul{margin:8px 0;padding-left:22px}li{margin:5px 0}" +
      ".muted{color:#555}.subject{font-weight:bold;margin:18px 0}.sign{margin-top:36px}.head{border-bottom:3px solid #4f46e5;padding-bottom:12px;margin-bottom:20px}" +
      "@media print{body{padding:16px}@page{margin:14mm}}</style></head><body>" + bodyHtml + "</body></html>";
  }
  function printDoc(h, title, bodyHtml) {
    var w = window.open("", "_blank");
    if (!w) throw new Error("Popup blocked. Allow popups for this site, then try again — or download the HTML version.");
    w.document.write(docShell(h, title, bodyHtml)); w.document.close(); w.focus();
    setTimeout(function () { try { w.print(); } catch (e) { /* user can print manually */ } }, 350);
    h.toast("Print window opened — choose 'Save as PDF' as the destination.");
  }
  /* validate() throws with a clear message before any download happens */
  function docButtons(h, titleFn, bodyFn, fileBase, validate) {
    return h.actions(
      h.btn("Download PDF (print)", function () { if (validate) validate(); printDoc(h, titleFn(), bodyFn()); }),
      h.btn("Download HTML", function () {
        if (validate) validate();
        h.downloadText(docShell(h, titleFn(), bodyFn()), fileBase + ".html", "text/html;charset=utf-8");
      }, "ghost"));
  }
  function requireFields(pairs) {
    var missing = pairs.filter(function (p) { return !p[1].input.value.trim(); }).map(function (p) { return p[0]; });
    if (missing.length) throw new Error("Please fill in: " + missing.join(", ") + ".");
  }
  function rr(x, px, py, w, ht, rad) {
    rad = Math.min(rad, w / 2, ht / 2);
    x.beginPath();
    x.moveTo(px + rad, py); x.arcTo(px + w, py, px + w, py + ht, rad); x.arcTo(px + w, py + ht, px, py + ht, rad);
    x.arcTo(px, py + ht, px, py, rad); x.arcTo(px, py, px + w, py, rad); x.closePath();
  }
  function fitFont(x, text, weight, family, startSize, maxWidth, minSize) {
    var size = startSize;
    x.font = weight + " " + size + "px " + family;
    while (size > (minSize || 18) && x.measureText(text).width > maxWidth) {
      size -= 2; x.font = weight + " " + size + "px " + family;
    }
    return size;
  }
  function wrapLines(x, text, maxWidth) {
    var out = [];
    String(text || "").split("\n").forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(""); return; }
      var line = words[0];
      for (var i = 1; i < words.length; i++) {
        if (x.measureText(line + " " + words[i]).width <= maxWidth) line += " " + words[i];
        else { out.push(line); line = words[i]; }
      }
      out.push(line);
    });
    return out;
  }

  /* ---------------- id-card-maker ---------------- */
  R("id-card-maker", function (root, h) {
    var THEMES = {
      indigo: { main: "#4f46e5", dark: "#312e81", light: "#e0e7ff", fg: "#1e1b4b", sub: "#64748b" },
      emerald: { main: "#059669", dark: "#064e3b", light: "#d1fae5", fg: "#052e16", sub: "#4d7c5f" },
      maroon: { main: "#991b1b", dark: "#450a0a", light: "#fee2e2", fg: "#450a0a", sub: "#7f1d1d" },
      ocean: { main: "#0284c7", dark: "#082f49", light: "#e0f2fe", fg: "#082f49", sub: "#5b7ba5" },
      dark: { main: "#111827", dark: "#030712", light: "#e5e7eb", fg: "#111827", sub: "#6b7280" }
    };
    var name = fld(h, "Full name", "Priya Sharma", "e.g. Priya Sharma");
    var role = fld(h, "Role / designation", "Salesforce Administrator", "e.g. Teacher, Class 10-A, Manager");
    var idNo = fld(h, "ID number", "EMP-1024", "e.g. EMP-1024 or Roll No. 23");
    var org = fld(h, "Organisation / school", "ToolsForAll Academy", "Company or school name");
    var blood = h.select([["", "Blood group (optional) — none"], ["A+", "A+"], ["A-", "A-"], ["B+", "B+"], ["B-", "B-"], ["AB+", "AB+"], ["AB-", "AB-"], ["O+", "O+"], ["O-", "O-"]], "");
    var theme = h.select([["indigo", "Indigo"], ["emerald", "Emerald"], ["maroon", "Maroon"], ["ocean", "Ocean blue"], ["dark", "Charcoal"]], "indigo");
    var prev = h.el("div", "result"); prev.style.textAlign = "center";
    var photoImg = null;
    var drop = h.fileDrop({
      label: "Add photo (optional) — drop image or click",
      accept: "image/*",
      onFiles: function (files) {
        return h.loadImage(files[0]).then(function (r) { photoImg = r.img; update(); h.toast("Photo added — it never leaves your browser."); });
      }
    });
    var removePhoto = h.btn("Remove photo", function () { photoImg = null; update(); }, "ghost");
    function initials(nm) {
      var parts = nm.trim().split(/\s+/).filter(Boolean);
      if (!parts.length) return "?";
      return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
    }
    function draw() {
      var t = THEMES[theme.value], W = 648, H = 1032, c = h.canvas(W, H), x = c.getContext("2d");
      var nm = name.input.value.trim() || "Your Name";
      var orgName = org.input.value.trim() || "Organisation";
      x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
      /* header band */
      var g = x.createLinearGradient(0, 0, W, 210); g.addColorStop(0, t.dark); g.addColorStop(1, t.main);
      x.fillStyle = g; x.fillRect(0, 0, W, 210);
      x.globalAlpha = 0.16; x.fillStyle = "#ffffff";
      x.beginPath(); x.arc(W - 40, 20, 150, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.arc(30, 215, 90, 0, Math.PI * 2); x.fill();
      x.globalAlpha = 1;
      x.textAlign = "center";
      fitFont(x, orgName, "bold", "Arial, Helvetica, sans-serif", 44, W - 110, 22);
      x.fillStyle = "#ffffff";
      var orgLines = wrapLines(x, orgName, W - 110).slice(0, 2);
      orgLines.forEach(function (line, i) { x.fillText(line, W / 2, 84 + i * 52); });
      x.font = "bold 25px Arial"; x.globalAlpha = 0.85;
      x.fillText("I D E N T I T Y   C A R D", W / 2, 84 + orgLines.length * 52 + 8);
      x.globalAlpha = 1;
      /* photo / initials */
      var cx = W / 2, cy = 392, rad = 128;
      x.save();
      x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2); x.clip();
      if (photoImg) {
        var scale = Math.max((rad * 2) / photoImg.naturalWidth, (rad * 2) / photoImg.naturalHeight);
        var dw = photoImg.naturalWidth * scale, dh = photoImg.naturalHeight * scale;
        x.drawImage(photoImg, cx - dw / 2, cy - dh / 2, dw, dh);
      } else {
        x.fillStyle = t.light; x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        x.fillStyle = t.main; x.font = "bold 104px Arial";
        x.textBaseline = "middle"; x.fillText(initials(nm), cx, cy + 6); x.textBaseline = "alphabetic";
      }
      x.restore();
      x.beginPath(); x.arc(cx, cy, rad, 0, Math.PI * 2);
      x.strokeStyle = t.main; x.lineWidth = 7; x.stroke();
      /* name + role */
      var y = 612;
      var nameSize = fitFont(x, nm, "bold", "Arial, Helvetica, sans-serif", 54, W - 90, 26);
      x.fillStyle = t.fg;
      wrapLines(x, nm, W - 90).slice(0, 2).forEach(function (line) { x.fillText(line, W / 2, y); y += nameSize * 1.18; });
      if (role.input.value.trim()) {
        fitFont(x, role.input.value.trim(), "normal", "Arial, Helvetica, sans-serif", 34, W - 110, 20);
        x.fillStyle = t.main; x.fillText(role.input.value.trim(), W / 2, y + 8); y += 58;
      }
      x.fillStyle = t.main; x.fillRect(W / 2 - 60, y + 16, 120, 6); y += 84;
      /* detail rows */
      var rows = [];
      if (idNo.input.value.trim()) rows.push(["ID NO.", idNo.input.value.trim()]);
      if (blood.value) rows.push(["BLOOD GROUP", blood.value]);
      rows.forEach(function (r) {
        x.textAlign = "left"; x.font = "bold 25px Arial"; x.fillStyle = t.sub;
        x.fillText(r[0], 96, y);
        x.textAlign = "right";
        fitFont(x, r[1], "bold", "Arial, Helvetica, sans-serif", 34, 300, 20);
        x.fillStyle = t.fg; x.fillText(r[1], W - 96, y);
        x.strokeStyle = "#e5e7eb"; x.lineWidth = 2;
        x.beginPath(); x.moveTo(96, y + 26); x.lineTo(W - 96, y + 26); x.stroke();
        y += 76;
      });
      /* footer band */
      x.fillStyle = t.main; x.fillRect(0, H - 64, W, 64);
      x.textAlign = "center"; x.font = "bold 24px Arial"; x.fillStyle = "#ffffff";
      fitFont(x, orgName, "bold", "Arial, Helvetica, sans-serif", 26, W - 90, 16);
      x.fillText(orgName, W / 2, H - 24);
      return c;
    }
    function update() {
      var c = draw();
      c.style.maxWidth = "320px"; c.style.width = "100%"; c.style.height = "auto";
      c.style.border = "1px solid #e5e7eb"; c.style.borderRadius = "18px";
      prev.innerHTML = ""; prev.appendChild(c); prev.hidden = false;
      removePhoto.style.display = photoImg ? "" : "none";
    }
    root.append(h.row(name.wrap, role.wrap), h.row(idNo.wrap, org.wrap),
      h.row(h.field("Blood group (optional)", blood), h.field("Colour theme", theme)),
      drop,
      h.actions(
        h.btn("Download PNG", function () {
          requireFields([["full name", name], ["organisation", org]]);
          return h.canvasBlob(draw()).then(function (b) {
            h.download(b, "id-card-" + (name.input.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "card") + ".png");
          });
        }),
        removePhoto),
      h.note("Portrait ID card (648×1032, standard CR80 ratio) — print at 54×86 mm or share the PNG. No photo? Your initials are used instead. The photo is processed only in your browser and never uploaded."),
      prev);
    on([name.input, role.input, idNo.input, org.input, blood, theme], update);
    update();
  });

  /* ---------------- offer-letter-maker ---------------- */
  R("offer-letter-maker", function (root, h) {
    var candidate = fld(h, "Candidate name", "", "e.g. Priya Sharma");
    var role = fld(h, "Role / job title", "", "e.g. Salesforce Administrator");
    var company = fld(h, "Company name", "", "e.g. ABC Technologies Pvt. Ltd.");
    var salary = fld(h, "Salary (as it should appear)", "", "e.g. ₹6,00,000 per annum (CTC)");
    var joining = fld(h, "Joining date", "", "", "date");
    var location = fld(h, "Work location", "", "e.g. Pune office / Remote (India)");
    var hr = fld(h, "HR name", "", "e.g. Ananya Mehta, HR Manager");
    var prev = previewBox(h);
    function body() {
      var co = company.input.value.trim() || "Company Name";
      var cand = candidate.input.value.trim() || "Candidate Name";
      var rl = role.input.value.trim() || "the offered role";
      var sal = salary.input.value.trim();
      var join = joining.input.value ? fmtDate(joining.input.value) : "the agreed joining date";
      var loc = location.input.value.trim();
      var hrName = hr.input.value.trim() || "HR Team";
      return "<div class='head'><h1>" + h.esc(co) + "</h1><div class='muted'>Offer of Employment</div></div>" +
        "<p class='muted'>" + h.esc(todayLabel()) + "</p>" +
        "<p>Dear " + h.esc(cand) + ",</p>" +
        "<p class='subject'>Subject: Offer of Employment — " + h.esc(rl) + "</p>" +
        "<p>We are pleased to offer you the position of <strong>" + h.esc(rl) + "</strong> at <strong>" + h.esc(co) + "</strong>. " +
        "We were impressed by your skills and experience, and we believe you will be a valuable addition to our team.</p>" +
        "<h2>Key terms</h2><ul>" +
        "<li><strong>Role:</strong> " + h.esc(rl) + "</li>" +
        (sal ? "<li><strong>Compensation:</strong> " + h.esc(sal) + "</li>" : "") +
        "<li><strong>Date of joining:</strong> " + h.esc(join) + "</li>" +
        (loc ? "<li><strong>Work location:</strong> " + h.esc(loc) + "</li>" : "") +
        "</ul>" +
        "<p>This offer is subject to verification of your documents and references. On your first day, please bring your " +
        "PAN card, Aadhaar card, educational certificates, relieving letter from your previous employer (if applicable) and a cancelled cheque / bank details for salary credit.</p>" +
        "<p>Please confirm your acceptance of this offer by replying to this letter. We look forward to welcoming you to " + h.esc(co) + ".</p>" +
        "<div class='sign'><p>Warm regards,</p><p><strong>" + h.esc(hrName) + "</strong><br>" + h.esc(co) + "</p></div>";
    }
    function update() { prev.innerHTML = body(); prev.hidden = false; }
    root.append(h.row(candidate.wrap, role.wrap), h.row(company.wrap, salary.wrap),
      h.row(joining.wrap, location.wrap), hr.wrap,
      docButtons(h,
        function () { return "Offer Letter — " + (candidate.input.value.trim() || "Candidate"); },
        body, "offer-letter",
        function () { requireFields([["candidate name", candidate], ["role", role], ["company name", company]]); }),
      h.note("Live preview below. “Download PDF (print)” opens a print window — choose “Save as PDF”. This is a general template; review the terms (probation, notice period, CTC breakup) before sending."),
      prev);
    on([candidate.input, role.input, company.input, salary.input, joining.input, location.input, hr.input], update);
    update();
  });

  /* ---------------- resignation-letter-maker ---------------- */
  R("resignation-letter-maker", function (root, h) {
    var name = fld(h, "Your name", "", "e.g. Priya Sharma");
    var role = fld(h, "Your role", "", "e.g. Salesforce Administrator");
    var company = fld(h, "Company name", "", "e.g. ABC Technologies Pvt. Ltd.");
    var manager = fld(h, "Manager's name", "", "e.g. Rahul Verma");
    var lastDay = fld(h, "Last working day", "", "", "date");
    var reason = area(h, "Reason (optional)", "", 2, "e.g. I have accepted a new opportunity closer to home.");
    var prev = previewBox(h);
    function body() {
      var nm = name.input.value.trim() || "Your Name";
      var rl = role.input.value.trim();
      var co = company.input.value.trim() || "the company";
      var mgr = manager.input.value.trim();
      var last = lastDay.input.value ? fmtDate(lastDay.input.value) : "my last working day";
      var rsn = reason.input.value.trim();
      return "<p class='muted'>" + h.esc(todayLabel()) + "</p>" +
        "<p>To,<br>" + (mgr ? h.esc(mgr) + "<br>" : "") + h.esc(co) + "</p>" +
        "<p class='subject'>Subject: Resignation from the position of " + h.esc(rl || "my role") + "</p>" +
        "<p>Dear " + h.esc(mgr || "Sir/Madam") + ",</p>" +
        "<p>Please accept this letter as formal notice of my resignation from the position of <strong>" + h.esc(rl || "my role") + "</strong> at <strong>" + h.esc(co) + "</strong>. " +
        "My last working day will be <strong>" + h.esc(last) + "</strong>, in line with my notice period.</p>" +
        (rsn ? "<p>" + lines(h, rsn) + "</p>" : "") +
        "<p>Thank you for the opportunities for professional and personal growth that you have provided me. " +
        "I have enjoyed working with the team and appreciate the support I received during my time here.</p>" +
        "<p>During my remaining time, I will do everything I can to ensure a smooth handover of my responsibilities. " +
        "Please let me know how I can help with the transition.</p>" +
        "<div class='sign'><p>Sincerely,</p><p><strong>" + h.esc(nm) + "</strong>" + (rl ? "<br>" + h.esc(rl) : "") + "</p></div>";
    }
    function update() { prev.innerHTML = body(); prev.hidden = false; }
    root.append(h.row(name.wrap, role.wrap), h.row(company.wrap, manager.wrap),
      lastDay.wrap, reason.wrap,
      docButtons(h,
        function () { return "Resignation Letter — " + (name.input.value.trim() || "Employee"); },
        body, "resignation-letter",
        function () {
          requireFields([["your name", name], ["company name", company]]);
          if (!lastDay.input.value) throw new Error("Please choose your last working day.");
        }),
      h.note("Live preview below. “Download PDF (print)” opens a print window — choose “Save as PDF”. Check your notice period in your employment contract before fixing the last working day."),
      prev);
    on([name.input, role.input, company.input, manager.input, lastDay.input, reason.input], update);
    update();
  });

  /* ---------------- leave-application-maker ---------------- */
  R("leave-application-maker", function (root, h) {
    var name = fld(h, "Your name", "", "e.g. Priya Sharma");
    var role = fld(h, "Role / class", "", "e.g. Sales Executive, or Class 10-A");
    var org = fld(h, "Company / school", "", "e.g. ABC Technologies / Green Valley School");
    var recipient = fld(h, "Addressed to", "", "e.g. The Manager / The Principal");
    var type = h.select([["Sick leave", "Sick leave"], ["Casual leave", "Casual leave"], ["Earned / annual leave", "Earned / annual leave"], ["Personal leave", "Personal leave"], ["Maternity / paternity leave", "Maternity / paternity leave"], ["Leave", "Other leave"]], "Casual leave");
    var from = fld(h, "Leave from", todayISO(), "", "date");
    var to = fld(h, "Leave to", todayISO(), "", "date");
    var reason = area(h, "Reason for leave", "", 3, "e.g. I need to travel to my hometown for a family function.");
    var prev = previewBox(h);
    function dayCounts() {
      if (!from.input.value || !to.input.value) return null;
      var a = new Date(from.input.value + "T00:00:00"), b = new Date(to.input.value + "T00:00:00");
      if (isNaN(a) || isNaN(b)) return null;
      var total = Math.round((b - a) / 86400000) + 1;
      var working = 0, d = new Date(a);
      while (d <= b) { var day = d.getDay(); if (day !== 0 && day !== 6) working++; d.setDate(d.getDate() + 1); }
      return { total: total, working: working };
    }
    function body() {
      var nm = name.input.value.trim() || "Your Name";
      var rl = role.input.value.trim();
      var og = org.input.value.trim();
      var toWhom = recipient.input.value.trim() || "The Manager";
      var counts = dayCounts();
      var range = from.input.value && to.input.value
        ? (from.input.value === to.input.value
          ? "on <strong>" + h.esc(fmtDate(from.input.value)) + "</strong>"
          : "from <strong>" + h.esc(fmtDate(from.input.value)) + "</strong> to <strong>" + h.esc(fmtDate(to.input.value)) + "</strong>")
        : "for the dates mentioned";
      var daysText = counts && counts.total > 0
        ? " (" + counts.total + (counts.total === 1 ? " day" : " days") + " in total" +
          (counts.working !== counts.total ? ", " + counts.working + " working " + (counts.working === 1 ? "day" : "days") : "") + ")"
        : "";
      var rsn = reason.input.value.trim();
      return "<p class='muted'>" + h.esc(todayLabel()) + "</p>" +
        "<p>To,<br>" + h.esc(toWhom) + (og ? "<br>" + h.esc(og) : "") + "</p>" +
        "<p class='subject'>Subject: Application for " + h.esc(type.value.toLowerCase()) + "</p>" +
        "<p>Respected Sir/Madam,</p>" +
        "<p>I, <strong>" + h.esc(nm) + "</strong>" + (rl ? " (" + h.esc(rl) + ")" : "") + (og ? " at " + h.esc(og) : "") +
        ", respectfully request " + h.esc(type.value.toLowerCase()) + " " + range + h.esc(daysText) + ".</p>" +
        (rsn ? "<p>" + lines(h, rsn) + "</p>" : "") +
        "<p>I will ensure my work is handed over / covered before I leave, and I will be reachable on phone in case of any urgency. " +
        "I shall be grateful if you kindly grant me leave for the above period.</p>" +
        "<div class='sign'><p>Yours sincerely,</p><p><strong>" + h.esc(nm) + "</strong>" + (rl ? "<br>" + h.esc(rl) : "") + "</p></div>";
    }
    function update() {
      var counts = dayCounts();
      if (counts && counts.total < 1) {
        h.show(prev, "<p class='note' style='color:#b91c1c'>⚠️ The “to” date is before the “from” date — please fix the dates.</p>");
        return;
      }
      prev.innerHTML = body(); prev.hidden = false;
    }
    root.append(h.row(name.wrap, role.wrap), h.row(org.wrap, recipient.wrap),
      h.field("Leave type", type), h.row(from.wrap, to.wrap), reason.wrap,
      docButtons(h,
        function () { return "Leave Application — " + (name.input.value.trim() || "Applicant"); },
        body, "leave-application",
        function () {
          requireFields([["your name", name]]);
          if (!from.input.value || !to.input.value) throw new Error("Please choose both leave dates.");
          var counts = dayCounts();
          if (!counts || counts.total < 1) throw new Error("The “to” date is before the “from” date — please fix the dates.");
        }),
      h.note("Days are counted automatically, including both the first and last day; working days exclude Saturdays and Sundays. “Download PDF (print)” opens a print window — choose “Save as PDF”."),
      prev);
    on([name.input, role.input, org.input, recipient.input, type, from.input, to.input, reason.input], update);
    update();
  });

  /* ---------------- email-signature-generator ---------------- */
  R("email-signature-generator", function (root, h) {
    var name = fld(h, "Full name", "Priya Sharma", "e.g. Priya Sharma");
    var role = fld(h, "Role / job title", "Salesforce Administrator", "e.g. Sales Manager");
    var company = fld(h, "Company", "ToolsForAll", "Company name");
    var phone = fld(h, "Phone", "+91 98765 43210", "+91 98765 43210", "tel");
    var email = fld(h, "Email", "priya@example.com", "you@company.com", "email");
    var website = fld(h, "Website", "toolsforall.pages.dev", "example.com");
    var colour = h.input("color", "#4f46e5");
    colour.style.height = "44px"; colour.style.padding = "4px";
    var prev = previewBox(h);
    function siteHref() {
      var s = website.input.value.trim();
      if (!s) return "";
      if (/^https?:\/\//i.test(s)) return s;
      if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return ""; /* block javascript: etc. */
      return "https://" + s;
    }
    function signatureHtml() {
      var col = /^#[0-9a-f]{6}$/i.test(colour.value) ? colour.value : "#4f46e5";
      var nm = name.input.value.trim() || "Your Name";
      var rl = role.input.value.trim(), co = company.input.value.trim();
      var ph = phone.input.value.trim(), em = email.input.value.trim();
      var href = siteHref(), siteLabel = website.input.value.trim().replace(/^https?:\/\//i, "");
      var contact = [];
      if (ph) contact.push("<a href='tel:" + h.esc(ph.replace(/[^+\d]/g, "")) + "' style='color:#334155;text-decoration:none'>" + h.esc(ph) + "</a>");
      if (em) contact.push("<a href='mailto:" + h.esc(em) + "' style='color:#334155;text-decoration:none'>" + h.esc(em) + "</a>");
      if (href) contact.push("<a href='" + h.esc(href) + "' style='color:" + col + ";text-decoration:none'>" + h.esc(siteLabel) + "</a>");
      return "<table cellpadding='0' cellspacing='0' border='0' style='font-family:Arial,Helvetica,sans-serif;color:#1e293b'>" +
        "<tr><td style='border-left:4px solid " + col + ";padding-left:14px'>" +
        "<div style='font-size:17px;font-weight:bold;color:#0f172a'>" + h.esc(nm) + "</div>" +
        (rl || co ? "<div style='font-size:13px;color:" + col + ";font-weight:bold;margin-top:2px'>" +
          h.esc([rl, co].filter(Boolean).join(" · ")) + "</div>" : "") +
        (contact.length ? "<div style='font-size:13px;color:#334155;margin-top:6px'>" + contact.join(" &nbsp;|&nbsp; ") + "</div>" : "") +
        "</td></tr></table>";
    }
    function validate() {
      requireFields([["full name", name]]);
      var em = email.input.value.trim();
      if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw new Error("That email address does not look valid.");
      if (website.input.value.trim() && !siteHref()) throw new Error("Website must be a normal web address, e.g. example.com");
    }
    function update() { prev.innerHTML = signatureHtml(); prev.hidden = false; }
    root.append(h.row(name.wrap, role.wrap), h.row(company.wrap, phone.wrap),
      h.row(email.wrap, website.wrap), h.field("Accent colour", colour),
      h.actions(
        h.btn("Copy signature (rich)", function () {
          validate();
          var html = signatureHtml();
          if (navigator.clipboard && window.ClipboardItem && navigator.clipboard.write) {
            var plain = [name.input.value.trim(), [role.input.value.trim(), company.input.value.trim()].filter(Boolean).join(" · "),
              [phone.input.value.trim(), email.input.value.trim(), website.input.value.trim()].filter(Boolean).join(" | ")]
              .filter(Boolean).join("\n");
            return navigator.clipboard.write([new ClipboardItem({
              "text/html": new Blob([html], { type: "text/html" }),
              "text/plain": new Blob([plain], { type: "text/plain" })
            })]).then(function () { h.toast("Signature copied — paste it into Gmail/Outlook signature settings."); });
          }
          return h.copyText(html);
        }),
        h.copyBtn(function () { validate(); return signatureHtml(); }, "Copy HTML code"),
        h.btn("Download .html", function () {
          validate();
          h.downloadText("<!DOCTYPE html><html><head><meta charset='utf-8'><title>Email Signature</title></head><body>\n" +
            signatureHtml() + "\n</body></html>", "email-signature.html", "text/html;charset=utf-8");
        }, "ghost")),
      h.note("“Copy signature (rich)” pastes the formatted signature straight into Gmail (Settings → Signature) or Outlook. If your mail app asks for code instead, use “Copy HTML code”. Table-based HTML with inline styles, so it renders the same in every mail client."),
      prev);
    on([name.input, role.input, company.input, phone.input, email.input, website.input, colour], update);
    update();
  });
})();
