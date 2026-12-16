(function () {
  "use strict";
  var R = window.TFA.register;
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function today() { return new Date().toISOString().slice(0, 10); }
  function fmtDate(s) { if (!s) return ""; var d = new Date(s + "T00:00:00"); return isNaN(d) ? s : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); }
  var ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  var TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""); }
  function three(n) { return (Math.floor(n / 100) ? ONES[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : "") + (n % 100 ? two(n % 100) : ""); }
  function amountWords(amount) {
    var n = Math.round(Math.abs(num(amount)));
    if (!n) return "Zero";
    var parts = [], crore = Math.floor(n / 10000000), lakh = Math.floor(n / 100000) % 100, thou = Math.floor(n / 1000) % 100, rest = n % 1000;
    if (crore) parts.push(amountWords(crore) + " Crore");
    if (lakh) parts.push(two(lakh) + " Lakh");
    if (thou) parts.push(two(thou) + " Thousand");
    if (rest) parts.push(three(rest));
    return (amount < 0 ? "Minus " : "") + parts.join(" ");
  }
  function docShell(title, bodyHtml) {
    return "<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + title + "</title><style>" +
      "body{font-family:Georgia,'Times New Roman',serif;color:#1a1a2e;margin:0;padding:40px 48px;line-height:1.55;font-size:15px}" +
      "h1{font-size:28px;margin:0 0 4px}h2{font-size:16px;text-transform:uppercase;letter-spacing:1px;border-bottom:2px solid #4f46e5;padding-bottom:4px;margin:22px 0 10px;color:#3730a3}" +
      "table{width:100%;border-collapse:collapse;margin:14px 0}th,td{border:1px solid #ccc;padding:8px 10px;text-align:left}th{background:#eef2ff}" +
      ".r{text-align:right}.muted{color:#555}.total{font-weight:bold;font-size:17px}.head{display:flex;justify-content:space-between;gap:24px}" +
      "@media print{body{padding:16px}@page{margin:14mm}}</style></head><body>" + bodyHtml + "</body></html>";
  }
  function printDoc(h, title, bodyHtml) {
    var w = window.open("", "_blank");
    if (!w) throw new Error("Popup blocked. Allow popups for this site, then try again — or download the HTML version.");
    w.document.write(docShell(title, bodyHtml)); w.document.close(); w.focus();
    setTimeout(function () { try { w.print(); } catch (e) { /* user can print manually */ } }, 350);
    h.toast("Print window opened — choose 'Save as PDF' as the destination.");
  }
  function docButtons(h, titleFn, bodyFn, fileBase) {
    return h.actions(
      h.btn("Download PDF (print)", function () { printDoc(h, titleFn(), bodyFn()); }),
      h.btn("Download HTML", function () { h.downloadText(docShell(titleFn(), bodyFn()), fileBase + ".html", "text/html;charset=utf-8"); }, "ghost")
    );
  }
  function lines(h, s) { return h.esc(s || "").replace(/\n/g, "<br>"); }
  function previewBox(h) { var d = h.el("div", "result"); d.style.background = "#fff"; d.style.color = "#1a1a2e"; return d; }
  function watch(inputs, fn) { inputs.forEach(function (i) { i.addEventListener("input", fn); i.addEventListener("change", fn); }); fn(); }
  function fld(h, label, type, val, ph) { var i = h.input(type || "text", val == null ? "" : val, ph || ""); return { wrap: h.field(label, i), input: i }; }
  function area(h, label, val, rows, ph) { var t = h.textarea(ph || "", rows || 4); t.value = val || ""; return { wrap: h.field(label, t), input: t }; }

  /* ---------- Resume ---------- */
  R("resume-builder", function (root, h) {
    var name = fld(h, "Full name", "text", "", "e.g. Priya Sharma"), title = fld(h, "Job title", "text", "", "e.g. Salesforce Administrator");
    var email = fld(h, "Email", "email", "", "you@example.com"), phone = fld(h, "Phone", "tel", "", "+91 98765 43210"), city = fld(h, "City / LinkedIn", "text", "", "Mumbai · linkedin.com/in/you");
    var summary = area(h, "Professional summary", "", 3, "2–3 lines about your experience and strengths…");
    var exp = area(h, "Experience (one role per block, blank line between)", "", 7, "Senior Analyst — ABC Corp (2022–Present)\n• Led…\n• Improved…");
    var edu = area(h, "Education", "", 3, "B.Tech, Computer Science — XYZ University (2018–2022)");
    var skills = area(h, "Skills (comma separated)", "", 2, "Salesforce, Apex, SQL, Excel");
    var prev = previewBox(h);
    function body() {
      var contact = [email.input.value, phone.input.value, city.input.value].filter(Boolean).map(function (x) { return h.esc(x); }).join(" · ");
      var skillList = skills.input.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      return "<h1>" + h.esc(name.input.value || "Your Name") + "</h1><div class='muted' style='font-size:17px'>" + h.esc(title.input.value) + "</div>" +
        (contact ? "<div class='muted'>" + contact + "</div>" : "") +
        (summary.input.value ? "<h2>Summary</h2><p>" + lines(h, summary.input.value) + "</p>" : "") +
        (exp.input.value ? "<h2>Experience</h2><p>" + lines(h, exp.input.value) + "</p>" : "") +
        (edu.input.value ? "<h2>Education</h2><p>" + lines(h, edu.input.value) + "</p>" : "") +
        (skillList.length ? "<h2>Skills</h2><p>" + skillList.map(function (s) { return h.esc(s); }).join(" · ") + "</p>" : "");
    }
    root.append(h.row(name.wrap, title.wrap), h.row(email.wrap, phone.wrap, city.wrap), summary.wrap, exp.wrap, edu.wrap, skills.wrap,
      docButtons(h, function () { return (name.input.value || "Resume") + " — Resume"; }, body, "resume"),
      h.note("Live preview below. For PDF, use “Download PDF (print)” and choose “Save as PDF”."), prev);
    watch([name, title, email, phone, city, summary, exp, edu, skills].map(function (f) { return f.input; }), function () { prev.innerHTML = body(); prev.hidden = false; });
  });

  /* ---------- Invoice + Quotation (shared) ---------- */
  function invoiceLike(root, h, kind) {
    var isInv = kind === "invoice";
    var from = area(h, isInv ? "Your business (name, address, GSTIN)" : "Your business (name, address, GSTIN)", "", 3, "ABC Traders\nMG Road, Pune 411001\nGSTIN: 27AAPFU0939F1ZV");
    var to = area(h, isInv ? "Bill to (customer)" : "Quotation for (customer)", "", 3, "Customer name\nAddress\nGSTIN (optional)");
    var no = fld(h, isInv ? "Invoice number" : "Quotation number", "text", isInv ? "INV-001" : "QT-001");
    var date = fld(h, "Date", "date", today());
    var due = fld(h, isInv ? "Due date" : "Valid until", "date", "");
    var inter = h.checkbox("Inter-state supply (charge IGST instead of CGST+SGST)", false);
    var notes = area(h, "Notes / terms", isInv ? "Payment due within 15 days. Thank you for your business!" : "Prices valid for 15 days. 50% advance to confirm order.", 2);
    var itemsWrap = h.el("div"); var items = [];
    function addItem(desc, qty, rate, gst) {
      var d = h.input("text", desc || "", "Item / service"); var q = h.input("number", qty == null ? 1 : qty); var r = h.input("number", rate == null ? "" : rate, "Rate ₹");
      var g = h.select([[0, "GST 0%"], [5, "GST 5%"], [12, "GST 12%"], [18, "GST 18%"], [28, "GST 28%"]], gst == null ? 18 : gst);
      q.min = 0; r.min = 0;
      var del = h.btn("✕", function () { rowEl.remove(); items = items.filter(function (x) { return x.rowEl !== rowEl; }); update(); }, "ghost");
      var rowEl = h.row(h.field("Description", d), h.field("Qty", q), h.field("Rate (₹)", r), h.field("Tax", g), del);
      var it = { d: d, q: q, r: r, g: g, rowEl: rowEl }; items.push(it); itemsWrap.appendChild(rowEl);
      [d, q, r, g].forEach(function (i) { i.addEventListener("input", update); i.addEventListener("change", update); });
    }
    var prev = previewBox(h);
    function totals() {
      var sub = 0, tax = 0;
      items.forEach(function (it) { var amt = num(it.q.value) * num(it.r.value); sub += amt; tax += amt * num(it.g.value) / 100; });
      return { sub: sub, tax: tax, grand: Math.round(sub + tax) };
    }
    function body() {
      var t = totals(), rows = items.map(function (it, i) {
        var amt = num(it.q.value) * num(it.r.value);
        return "<tr><td>" + (i + 1) + "</td><td>" + h.esc(it.d.value) + "</td><td class='r'>" + h.esc(it.q.value) + "</td><td class='r'>" + h.fmtNum(num(it.r.value), 2) + "</td><td class='r'>" + h.esc(it.g.value) + "%</td><td class='r'>" + h.fmtNum(amt, 2) + "</td></tr>";
      }).join("");
      var taxRows = inter.input.checked
        ? "<tr><td colspan='5' class='r'>IGST</td><td class='r'>" + h.fmtNum(t.tax, 2) + "</td></tr>"
        : "<tr><td colspan='5' class='r'>CGST</td><td class='r'>" + h.fmtNum(t.tax / 2, 2) + "</td></tr><tr><td colspan='5' class='r'>SGST</td><td class='r'>" + h.fmtNum(t.tax / 2, 2) + "</td></tr>";
      return "<div class='head'><div><h1>" + (isInv ? "Tax Invoice" : "Quotation") + "</h1><div class='muted'>" + h.esc(no.input.value) + " · " + fmtDate(date.input.value) +
        (due.input.value ? " · " + (isInv ? "Due " : "Valid until ") + fmtDate(due.input.value) : "") + "</div></div></div>" +
        "<div class='head'><div><h2>From</h2><p>" + lines(h, from.input.value) + "</p></div><div><h2>" + (isInv ? "Bill to" : "Prepared for") + "</h2><p>" + lines(h, to.input.value) + "</p></div></div>" +
        "<table><thead><tr><th>#</th><th>Description</th><th class='r'>Qty</th><th class='r'>Rate (₹)</th><th class='r'>GST</th><th class='r'>Amount (₹)</th></tr></thead><tbody>" + rows +
        "<tr><td colspan='5' class='r'>Subtotal</td><td class='r'>" + h.fmtNum(t.sub, 2) + "</td></tr>" + taxRows +
        "<tr class='total'><td colspan='5' class='r'>Grand total (₹)</td><td class='r'>" + h.fmtNum(t.grand, 2) + "</td></tr></tbody></table>" +
        "<p><strong>Amount in words:</strong> Rupees " + amountWords(t.grand) + " Only</p>" +
        (notes.input.value ? "<p class='muted'>" + lines(h, notes.input.value) + "</p>" : "");
    }
    function update() { prev.innerHTML = body(); prev.hidden = false; }
    root.append(h.row(from.wrap, to.wrap), h.row(no.wrap, date.wrap, due.wrap), inter.wrap, itemsWrap,
      h.actions(h.btn("+ Add item", function () { addItem(); }, "ghost")),
      notes.wrap,
      docButtons(h, function () { return (isInv ? "Invoice " : "Quotation ") + no.input.value; }, body, isInv ? "invoice" : "quotation"),
      h.note("Rates are GST-exclusive; GST is added per item. Live preview below."), prev);
    addItem("", 1, "", 18); addItem("", 1, "", 18);
    watch([from, to, no, date, due, notes].map(function (f) { return f.input; }).concat([inter.input]), update);
  }
  R("invoice-generator", function (root, h) { invoiceLike(root, h, "invoice"); });
  R("quotation-maker", function (root, h) { invoiceLike(root, h, "quotation"); });

  /* ---------- Rent receipt ---------- */
  R("rent-receipt", function (root, h) {
    var landlord = fld(h, "Landlord name", "text", ""), tenant = fld(h, "Tenant name", "text", "");
    var amount = fld(h, "Monthly rent (₹)", "number", "", "e.g. 15000"); amount.input.min = 0;
    var month = fld(h, "For month", "month", today().slice(0, 7));
    var addr = area(h, "Property address", "", 2, "Flat 4B, Sunshine Apartments, Bengaluru");
    var mode = h.select([["Cash", "Cash"], ["Bank transfer", "Bank transfer"], ["UPI", "UPI"], ["Cheque", "Cheque"]], "Bank transfer");
    var pan = fld(h, "Landlord PAN (optional, for HRA claims)", "text", "", "ABCDE1234F");
    var date = fld(h, "Receipt date", "date", today());
    var prev = previewBox(h);
    function monthLabel() { if (!month.input.value) return ""; var d = new Date(month.input.value + "-01T00:00:00"); return d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }); }
    function body() {
      var amt = num(amount.input.value);
      return "<h1>Rent Receipt</h1><div class='muted'>" + fmtDate(date.input.value) + "</div>" +
        "<p>Received with thanks from <strong>" + h.esc(tenant.input.value || "__________") + "</strong> the sum of <strong>" + h.inr(amt) +
        " (Rupees " + amountWords(amt) + " Only)</strong> towards rent for the month of <strong>" + h.esc(monthLabel()) + "</strong> for the property at:</p>" +
        "<p>" + lines(h, addr.input.value) + "</p><p>Payment mode: " + h.esc(mode.value) + "</p>" +
        "<p style='margin-top:48px'>___________________________<br><strong>" + h.esc(landlord.input.value || "Landlord") + "</strong> (Landlord)" +
        (pan.input.value ? "<br>PAN: " + h.esc(pan.input.value.toUpperCase()) : "") + "</p>";
    }
    root.append(h.row(landlord.wrap, tenant.wrap), h.row(amount.wrap, month.wrap, date.wrap), addr.wrap,
      h.row(h.field("Payment mode", mode), pan.wrap),
      docButtons(h, function () { return "Rent Receipt — " + monthLabel(); }, body, "rent-receipt"),
      h.note("Tip: employers usually ask for landlord PAN when annual rent exceeds ₹1,00,000. Live preview below."), prev);
    watch([landlord, tenant, amount, month, addr, pan, date].map(function (f) { return f.input; }).concat([mode]), function () { prev.innerHTML = body(); prev.hidden = false; });
  });

  /* ---------- Salary slip ---------- */
  R("salary-slip", function (root, h) {
    var company = fld(h, "Company name", "text", ""), emp = fld(h, "Employee name", "text", ""), desig = fld(h, "Designation", "text", "");
    var month = fld(h, "Salary month", "month", today().slice(0, 7));
    var basic = fld(h, "Basic (₹)", "number", ""), hra = fld(h, "HRA (₹)", "number", ""), allow = fld(h, "Other allowances (₹)", "number", "");
    var pf = fld(h, "PF deduction (₹)", "number", ""), tax = fld(h, "TDS / tax (₹)", "number", ""), other = fld(h, "Other deductions (₹)", "number", "");
    [basic, hra, allow, pf, tax, other].forEach(function (f) { f.input.min = 0; });
    var prev = previewBox(h);
    function monthLabel() { if (!month.input.value) return ""; return new Date(month.input.value + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" }); }
    function body() {
      var earn = [["Basic salary", num(basic.input.value)], ["House rent allowance", num(hra.input.value)], ["Other allowances", num(allow.input.value)]];
      var ded = [["Provident fund", num(pf.input.value)], ["TDS / income tax", num(tax.input.value)], ["Other deductions", num(other.input.value)]];
      var g = earn.reduce(function (s, x) { return s + x[1]; }, 0), d = ded.reduce(function (s, x) { return s + x[1]; }, 0), net = g - d;
      function rows(list) { return list.map(function (x) { return "<tr><td>" + x[0] + "</td><td class='r'>" + h.fmtNum(x[1], 2) + "</td></tr>"; }).join(""); }
      return "<h1>" + h.esc(company.input.value || "Company") + "</h1><div class='muted'>Payslip for " + h.esc(monthLabel()) + "</div>" +
        "<p><strong>" + h.esc(emp.input.value || "Employee") + "</strong>" + (desig.input.value ? " · " + h.esc(desig.input.value) : "") + "</p>" +
        "<div class='head'><div style='flex:1'><h2>Earnings</h2><table>" + rows(earn) + "<tr class='total'><td>Gross</td><td class='r'>" + h.fmtNum(g, 2) + "</td></tr></table></div>" +
        "<div style='flex:1'><h2>Deductions</h2><table>" + rows(ded) + "<tr class='total'><td>Total deductions</td><td class='r'>" + h.fmtNum(d, 2) + "</td></tr></table></div></div>" +
        "<p class='total'>Net pay: " + h.inr(net) + " (Rupees " + amountWords(net) + " Only)</p><p class='muted'>This is a computer-generated payslip.</p>";
    }
    root.append(h.row(company.wrap, month.wrap), h.row(emp.wrap, desig.wrap),
      h.row(basic.wrap, hra.wrap, allow.wrap), h.row(pf.wrap, tax.wrap, other.wrap),
      docButtons(h, function () { return "Payslip — " + monthLabel(); }, body, "salary-slip"),
      h.note("Live preview below."), prev);
    watch([company, emp, desig, month, basic, hra, allow, pf, tax, other].map(function (f) { return f.input; }), function () { prev.innerHTML = body(); prev.hidden = false; });
  });

  /* ---------- Visiting card ---------- */
  R("visiting-card", function (root, h) {
    var name = fld(h, "Name", "text", "", "Priya Sharma"), title = fld(h, "Title / business", "text", "", "Salesforce Consultant");
    var phone = fld(h, "Phone", "tel", "", "+91 98765 43210"), email = fld(h, "Email", "email", ""), web = fld(h, "Website / city", "text", "");
    var color = h.input("color", "#4f46e5");
    var prev = h.el("div", "result");
    function draw() {
      var c = h.canvas(1050, 600), x = c.getContext("2d");
      x.fillStyle = "#ffffff"; x.fillRect(0, 0, 1050, 600);
      x.fillStyle = color.value; x.fillRect(0, 0, 26, 600); x.fillRect(0, 540, 1050, 60);
      x.fillStyle = "#1a1a2e"; x.font = "bold 64px Georgia, serif"; x.fillText(name.input.value || "Your Name", 80, 170, 900);
      x.fillStyle = color.value; x.font = "36px Arial"; x.fillText(title.input.value || "", 82, 228, 900);
      x.fillStyle = "#444"; x.font = "32px Arial";
      var y = 330;
      [phone.input.value, email.input.value, web.input.value].forEach(function (s) { if (s) { x.fillText(s, 82, y, 900); y += 52; } });
      return c;
    }
    function update() { var c = draw(); c.style.maxWidth = "100%"; c.style.border = "1px solid #ddd"; prev.innerHTML = ""; prev.appendChild(c); prev.hidden = false; }
    root.append(h.row(name.wrap, title.wrap), h.row(phone.wrap, email.wrap, web.wrap), h.field("Accent colour", color),
      h.actions(h.btn("Download PNG (1050×600)", function () {
        return h.canvasBlob(draw()).then(function (b) { h.download(b, "visiting-card.png"); });
      })), h.note("Standard 3.5 × 2 inch card at 300 DPI. Live preview below."), prev);
    watch([name, title, phone, email, web].map(function (f) { return f.input; }).concat([color]), update);
  });

  /* ---------- Cover letter ---------- */
  R("cover-letter", function (root, h) {
    var name = fld(h, "Your name", "text", ""), email = fld(h, "Email", "email", ""), phone = fld(h, "Phone", "tel", "");
    var company = fld(h, "Company", "text", ""), role = fld(h, "Role applying for", "text", "");
    var manager = fld(h, "Hiring manager (optional)", "text", "", "e.g. Ms. Rao");
    var bodyIn = area(h, "Letter body (blank line = new paragraph)", "I am excited to apply for this role. In my current position I have built a strong track record of delivering results, working closely with teams, and learning quickly.\n\nI would welcome the chance to discuss how my experience fits your team's needs. Thank you for your time and consideration.", 8);
    var prev = previewBox(h);
    function body() {
      var paras = bodyIn.input.value.split(/\n\s*\n/).filter(Boolean).map(function (p) { return "<p>" + lines(h, p.trim()) + "</p>"; }).join("");
      return "<h1>" + h.esc(name.input.value || "Your Name") + "</h1><div class='muted'>" +
        [email.input.value, phone.input.value].filter(Boolean).map(function (x) { return h.esc(x); }).join(" · ") + "</div>" +
        "<p>" + fmtDate(today()) + "</p>" +
        (company.input.value ? "<p>" + h.esc(company.input.value) + "</p>" : "") +
        (role.input.value ? "<p><strong>Re: Application for " + h.esc(role.input.value) + "</strong></p>" : "") +
        "<p>Dear " + h.esc(manager.input.value || "Hiring Manager") + ",</p>" + paras +
        "<p>Sincerely,<br><strong>" + h.esc(name.input.value || "Your Name") + "</strong></p>";
    }
    root.append(h.row(name.wrap, email.wrap, phone.wrap), h.row(company.wrap, role.wrap, manager.wrap), bodyIn.wrap,
      docButtons(h, function () { return "Cover Letter — " + (role.input.value || name.input.value); }, body, "cover-letter"),
      h.note("Live preview below. Edit the body to match the job — mention one or two specifics about the company."), prev);
    watch([name, email, phone, company, role, manager, bodyIn].map(function (f) { return f.input; }), function () { prev.innerHTML = body(); prev.hidden = false; });
  });

  /* ---------- GST calculator ---------- */
  R("gst-calculator", function (root, h) {
    var amount = fld(h, "Amount (₹)", "number", "10000"); amount.input.min = 0;
    var rate = h.select([[0, "0%"], [5, "5%"], [12, "12%"], [18, "18%"], [28, "28%"]], 18);
    var mode = h.select([["add", "Add GST (amount excludes GST)"], ["remove", "Remove GST (amount includes GST)"]], "add");
    var inter = h.checkbox("Inter-state (IGST instead of CGST + SGST)", false);
    var out = h.resultBox();
    function update() {
      var a = num(amount.input.value), r = num(rate.value), base, gst, total;
      if (mode.value === "add") { base = a; gst = a * r / 100; total = a + gst; }
      else { total = a; base = a * 100 / (100 + r); gst = total - base; }
      var rows = [["Base amount", h.inr(base)], ["GST @ " + r + "%", h.inr(gst)]];
      if (inter.input.checked) rows.push(["IGST", h.inr(gst)]);
      else { rows.push(["CGST (" + (r / 2) + "%)", h.inr(gst / 2)]); rows.push(["SGST (" + (r / 2) + "%)", h.inr(gst / 2)]); }
      rows.push(["Total", h.inr(total)]);
      h.show(out, h.statsRow(rows));
    }
    root.append(h.row(amount.wrap, h.field("GST rate", rate)), h.field("Mode", mode), inter.wrap, out);
    watch([amount.input, rate, mode, inter.input], update);
  });

  /* ---------- Amount in words ---------- */
  R("amount-in-words", function (root, h) {
    var amount = fld(h, "Amount (₹)", "number", "123456"); amount.input.min = 0;
    var out = h.resultBox(); var last = "";
    function update() {
      var a = num(amount.input.value);
      var paise = Math.round((Math.abs(a) % 1) * 100);
      last = "Rupees " + amountWords(a) + (paise ? " and " + two(paise) + " Paise" : "") + " Only";
      h.show(out, "<p style='font-size:18px'><strong>" + h.esc(last) + "</strong></p><p class='note'>" + h.esc(h.fmtNum(a, 2)) + " in Indian numbering (lakh / crore).</p>");
    }
    root.append(amount.wrap, out, h.actions(h.copyBtn(function () { return last; }, "Copy words")));
    watch([amount.input], update);
  });

  /* ---------- GSTIN validator ---------- */
  var STATES = { "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "26": "Dadra & Nagar Haveli and Daman & Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh" };
  function gstinCheckDigit(g) {
    var chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ", sum = 0;
    for (var i = 0; i < 14; i++) {
      var v = chars.indexOf(g[i]) * (i % 2 === 0 ? 1 : 2);
      sum += Math.floor(v / 36) + (v % 36);
    }
    return chars[(36 - (sum % 36)) % 36];
  }
  R("gst-validator", function (root, h) {
    var inp = fld(h, "GSTIN (15 characters)", "text", "", "e.g. 29ABCDE1234F1ZW");
    var out = h.resultBox();
    function update() {
      var g = inp.input.value.trim().toUpperCase().replace(/\s/g, "");
      if (!g) { out.hidden = true; return; }
      var checks = [];
      checks.push(["Length is 15", g.length === 15]);
      checks.push(["State code " + g.slice(0, 2) + " is known", !!STATES[g.slice(0, 2)]]);
      checks.push(["PAN part (chars 3–12) format", /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(g.slice(2, 12))]);
      checks.push(["Entity code (char 13)", /^[1-9A-Z]$/.test(g[12] || "")]);
      checks.push(["Char 14 is 'Z'", g[13] === "Z"]);
      var cdOk = g.length === 15 && gstinCheckDigit(g) === g[14];
      checks.push(["Mod-36 checksum digit", cdOk]);
      var valid = checks.every(function (c) { return c[1]; });
      h.show(out, "<p style='font-size:18px'>" + (valid ? "✅ Valid GSTIN format" : "❌ Invalid GSTIN") + "</p>" +
        (STATES[g.slice(0, 2)] ? "<p>State: <strong>" + h.esc(STATES[g.slice(0, 2)]) + "</strong> · PAN: <strong>" + h.esc(g.slice(2, 12)) + "</strong></p>" : "") +
        h.table(["Check", "Result"], checks.map(function (c) { return [c[0], c[1] ? "✓ Pass" : "✗ Fail"]; })) +
        "<p class='note'>Format + checksum validation only — this does not check whether the GSTIN is registered or active. Verify on the official GST portal.</p>");
    }
    root.append(inp.wrap, out);
    watch([inp.input], update);
  });

  /* ---------- PAN validator ---------- */
  R("pan-validator", function (root, h) {
    var inp = fld(h, "PAN (10 characters)", "text", "", "e.g. ABCPE1234F");
    var out = h.resultBox();
    var TYPES = { P: "Individual (person)", C: "Company", H: "Hindu Undivided Family (HUF)", F: "Firm / LLP", A: "Association of Persons (AOP)", T: "Trust", B: "Body of Individuals (BOI)", L: "Local authority", J: "Artificial juridical person", G: "Government" };
    function update() {
      var p = inp.input.value.trim().toUpperCase().replace(/\s/g, "");
      if (!p) { out.hidden = true; return; }
      var formatOk = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(p);
      var type = TYPES[p[3]];
      var valid = formatOk && !!type;
      h.show(out, "<p style='font-size:18px'>" + (valid ? "✅ Valid PAN format" : "❌ Invalid PAN format") + "</p>" +
        h.table(["Check", "Result"], [
          ["Pattern AAAAA9999A", formatOk ? "✓ Pass" : "✗ Fail"],
          ["4th character '" + (p[3] || "—") + "' holder type", type ? type : "✗ Unknown holder-type letter"]
        ]) +
        "<p class='note'>Format validation only — this does not verify that the PAN exists or belongs to anyone. The 5th character is usually the first letter of the holder's surname/name.</p>");
    }
    root.append(inp.wrap, out);
    watch([inp.input], update);
  });
})();
