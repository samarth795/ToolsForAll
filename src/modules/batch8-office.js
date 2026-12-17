/* ToolsForAll batch 8 (Office & Business): Shop Standee & Link Kit.
   Printable Scan-&-Pay standee + review / WhatsApp / vCard QR cards.
   The UPI id the user types is only encoded into their own QR image in the
   browser — it is never stored, sent, or shown anywhere else. */
(function () {
  "use strict";
  var R = window.TFA.register;

  function validateUpi(id) {
    var s = String(id || "").trim();
    if (!s) return { ok: false, error: "Enter your UPI id (e.g. yourshop@okhdfcbank)." };
    if (/\s/.test(s)) return { ok: false, error: "UPI id cannot contain spaces." };
    if (!/^[A-Za-z0-9._\-]{2,}@[A-Za-z][A-Za-z0-9.\-]{1,}$/.test(s)) {
      return { ok: false, error: "That does not look like a UPI id — it should look like name@bank (e.g. kirana.store@okaxis)." };
    }
    return { ok: true, id: s };
  }
  function upiString(opts) {
    opts = opts || {};
    var v = validateUpi(opts.upiId);
    if (!v.ok) throw new Error(v.error);
    var p = "upi://pay?pa=" + encodeURIComponent(v.id) +
      "&pn=" + encodeURIComponent(String(opts.name || v.id.split("@")[0]).trim() || v.id.split("@")[0]) +
      "&cu=INR";
    var amt = parseFloat(opts.amount);
    if (amt > 0) p += "&am=" + amt.toFixed(2);
    if (opts.note && String(opts.note).trim()) p += "&tn=" + encodeURIComponent(String(opts.note).trim().slice(0, 80));
    return p;
  }
  function cleanPhone(phone) {
    var d = String(phone || "").replace(/[^\d]/g, "");
    if (d.length === 10) d = "91" + d; /* assume India for bare 10-digit numbers */
    if (d.length === 11 && d[0] === "0") d = "91" + d.slice(1);
    return d;
  }
  function whatsappLink(phone, message) {
    var d = cleanPhone(phone);
    if (d.length < 11 || d.length > 15) throw new Error("Enter a valid WhatsApp number (10-digit Indian number, or with country code).");
    return "https://wa.me/" + d + (message && String(message).trim()
      ? "?text=" + encodeURIComponent(String(message).trim()) : "");
  }
  function escVcard(s) { return String(s || "").replace(/([\\;,])/g, "\\$1").replace(/\n/g, "\\n"); }
  function vcardString(opts) {
    opts = opts || {};
    var name = String(opts.name || "").trim();
    if (!name) throw new Error("Enter a shop/contact name for the contact card.");
    var lines = ["BEGIN:VCARD", "VERSION:3.0", "FN:" + escVcard(name), "ORG:" + escVcard(name)];
    var d = cleanPhone(opts.phone);
    if (d.length >= 11) lines.push("TEL;TYPE=CELL:+" + d);
    if (opts.email && String(opts.email).trim()) lines.push("EMAIL:" + escVcard(String(opts.email).trim()));
    if (opts.address && String(opts.address).trim()) lines.push("ADR:;;" + escVcard(String(opts.address).trim()) + ";;;;");
    if (opts.url && String(opts.url).trim()) lines.push("URL:" + escVcard(String(opts.url).trim()));
    lines.push("END:VCARD");
    return lines.join("\r\n");
  }
  function validUrl(u) {
    try { var x = new URL(String(u).trim()); return x.protocol === "http:" || x.protocol === "https:"; }
    catch (e) { return false; }
  }

  R("shop-standee-link-kit", function (root, h) {
    var shop = h.input("text", "", "e.g. Sharma Kirana Store");
    var upi = h.input("text", "", "yourshop@okhdfcbank");
    var amount = h.input("number", "", "Leave blank = customer enters amount");
    amount.min = "0"; amount.step = "any";
    var payNote = h.input("text", "", "Optional, e.g. Thank you for shopping");
    var sizeSel = h.select([["a5", "A5 standee (counter size)"], ["a4", "A4 poster (wall size)"]], "a5");
    var themeSel = h.select([
      ["green", "Green"], ["blue", "Blue"], ["purple", "Purple"], ["orange", "Orange"], ["dark", "Dark"]
    ], "green");
    var reviewUrl = h.input("url", "", "Paste your Google review link (https://…)");
    var waPhone = h.input("tel", "", "WhatsApp number, e.g. 98765 43210");
    var waMsg = h.input("text", "Hello! I want to place an order.", "Pre-filled WhatsApp message");
    var email = h.input("email", "", "Shop email (optional, for contact card)");
    var address = h.input("text", "", "Shop address (optional, for contact card)");
    var preview = h.el("div", null, "");
    preview.style.cssText = "display:flex;flex-wrap:wrap;gap:14px;justify-content:center;margin:14px 0";
    var status = h.el("p", "note", "");
    var cards = []; /* [{key, title, canvas, filename}] */

    var THEMES = {
      green: { main: "#15803d", soft: "#dcfce7", ink: "#052e16" },
      blue: { main: "#1d4ed8", soft: "#dbeafe", ink: "#172554" },
      purple: { main: "#7e22ce", soft: "#f3e8ff", ink: "#3b0764" },
      orange: { main: "#ea580c", soft: "#ffedd5", ink: "#431407" },
      dark: { main: "#111827", soft: "#e5e7eb", ink: "#111827" }
    };

    function drawQr(ctx, payload, x, y, size) {
      var q;
      try { q = qrcode(0, "M"); q.addData(payload); q.make(); }
      catch (e) { q = qrcode(0, "L"); q.addData(payload); q.make(); }
      var n = q.getModuleCount(), cell = size / n;
      ctx.fillStyle = "#ffffff"; ctx.fillRect(x, y, size, size);
      ctx.fillStyle = "#000000";
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
        if (q.isDark(r, c)) ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    function wrapText(ctx, text, cx, y, maxWidth, lineHeight, maxLines) {
      var words = String(text).split(/\s+/), lines = [], line = "";
      words.forEach(function (w) {
        var test = line ? line + " " + w : w;
        if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
        else line = test;
      });
      if (line) lines.push(line);
      lines = lines.slice(0, maxLines || 3);
      lines.forEach(function (l, i) { ctx.fillText(l, cx, y + i * lineHeight); });
      return y + lines.length * lineHeight;
    }
    function roundRect(ctx, x, y, w, hh, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r);
      ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function standeeCanvas() {
      var a4 = sizeSel.value === "a4";
      var W = a4 ? 2480 : 1748, H = a4 ? 3508 : 2480; /* 300 dpi print size */
      var c = h.canvas(W, H), x = c.getContext("2d"), th = THEMES[themeSel.value];
      var name = shop.value.trim();
      x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
      x.fillStyle = th.main; x.fillRect(0, 0, W, H * 0.20);
      x.fillStyle = th.soft; x.fillRect(0, H * 0.20, W, H * 0.012);
      x.textAlign = "center"; x.textBaseline = "middle";
      x.fillStyle = "#ffffff";
      /* Shrink the shop name to fit one line where possible; only very long
         names wrap to two lines, placed clear of the SCAN & PAY line. */
      var nameSize = Math.round(W * 0.085);
      x.font = "800 " + nameSize + "px system-ui, Arial, sans-serif";
      while (x.measureText(name).width > W * 0.88 && nameSize > W * 0.045) {
        nameSize -= Math.round(W * 0.005);
        x.font = "800 " + nameSize + "px system-ui, Arial, sans-serif";
      }
      if (x.measureText(name).width <= W * 0.88) {
        x.fillText(name, W / 2, H * 0.082);
      } else {
        wrapText(x, name, W / 2, H * 0.052, W * 0.88, W * 0.062, 2);
      }
      x.font = "600 " + Math.round(W * 0.042) + "px system-ui, Arial, sans-serif";
      x.fillText("SCAN  &  PAY", W / 2, H * 0.168);
      var payload = upiString({ upiId: upi.value, name: name, amount: amount.value, note: payNote.value });
      var qrSize = W * 0.72, qrX = (W - qrSize) / 2, qrY = H * 0.25;
      x.strokeStyle = th.main; x.lineWidth = W * 0.008;
      roundRect(x, qrX - W * 0.035, qrY - W * 0.035, qrSize + W * 0.07, qrSize + W * 0.07, W * 0.04);
      x.stroke();
      drawQr(x, payload, qrX, qrY, qrSize);
      var y = qrY + qrSize + H * 0.055;
      x.fillStyle = th.ink;
      var amt = parseFloat(amount.value);
      x.font = "800 " + Math.round(W * 0.062) + "px system-ui, Arial, sans-serif";
      x.fillText(amt > 0 ? "Pay ₹" + h.fmtNum(amt, amt % 1 ? 2 : 0) : "Pay any amount", W / 2, y);
      y += H * 0.045;
      x.font = "600 " + Math.round(W * 0.038) + "px system-ui, Arial, sans-serif";
      x.fillStyle = "#374151";
      x.fillText(upi.value.trim(), W / 2, y);
      y += H * 0.042;
      x.font = "500 " + Math.round(W * 0.034) + "px system-ui, Arial, sans-serif";
      wrapText(x, "Scan with any UPI app — GPay, PhonePe, Paytm, BHIM", W / 2, y, W * 0.86, W * 0.045, 2);
      x.fillStyle = th.main; x.fillRect(0, H * 0.945, W, H * 0.055);
      x.fillStyle = "#ffffff";
      x.font = "700 " + Math.round(W * 0.036) + "px system-ui, Arial, sans-serif";
      x.fillText("धन्यवाद · Thank you for visiting!", W / 2, H * 0.972);
      return c;
    }
    function qrCardCanvas(title, subtitle, payload, footer) {
      var W = 1200, H = 1500, c = h.canvas(W, H), x = c.getContext("2d"), th = THEMES[themeSel.value];
      x.fillStyle = "#ffffff"; x.fillRect(0, 0, W, H);
      x.fillStyle = th.main; x.fillRect(0, 0, W, 300);
      x.textAlign = "center"; x.textBaseline = "middle";
      x.fillStyle = "#ffffff";
      x.font = "800 76px system-ui, Arial, sans-serif";
      wrapText(x, title, W / 2, 105, W * 0.88, 88, 2);
      x.font = "600 44px system-ui, Arial, sans-serif";
      wrapText(x, subtitle, W / 2, 232, W * 0.88, 54, 2);
      drawQr(x, payload, 200, 380, 800);
      x.fillStyle = th.ink;
      x.font = "700 52px system-ui, Arial, sans-serif";
      wrapText(x, shop.value.trim() || "Our shop", W / 2, 1280, W * 0.88, 62, 2);
      x.fillStyle = "#4b5563";
      x.font = "500 38px system-ui, Arial, sans-serif";
      wrapText(x, footer, W / 2, 1400, W * 0.88, 48, 2);
      return c;
    }

    async function generate() {
      var name = shop.value.trim();
      if (!name) throw new Error("Enter your shop name first.");
      var v = validateUpi(upi.value);
      if (!v.ok) throw new Error(v.error);
      var amt = parseFloat(amount.value);
      if (amount.value && !(amt > 0)) throw new Error("Amount must be more than ₹0, or leave it blank for any amount.");
      if (reviewUrl.value.trim() && !validUrl(reviewUrl.value)) {
        throw new Error("Review link must be a full https:// link. Tip: Google Business Profile → Ask for reviews → copy link.");
      }
      await h.loadScript(h.CDN.qrcode);
      cards = [{
        key: "standee", title: "Scan & Pay standee (" + sizeSel.value.toUpperCase() + ")",
        canvas: standeeCanvas(), filename: "scan-and-pay-standee-" + sizeSel.value + ".png"
      }];
      if (reviewUrl.value.trim()) cards.push({
        key: "review", title: "Review QR",
        canvas: qrCardCanvas("Rate us ⭐", "Scan to leave a Google review", reviewUrl.value.trim(),
          "Your review helps our small shop grow 🙏"),
        filename: "review-qr.png"
      });
      if (waPhone.value.trim()) cards.push({
        key: "whatsapp", title: "WhatsApp QR",
        canvas: qrCardCanvas("Chat on WhatsApp", "Scan to message / order", whatsappLink(waPhone.value, waMsg.value),
          "Orders, prices & home delivery"),
        filename: "whatsapp-qr.png"
      });
      cards.push({
        key: "vcard", title: "Contact card QR",
        canvas: qrCardCanvas("Save our contact", "Scan to save in your phone",
          vcardString({ name: name, phone: waPhone.value, email: email.value,
            address: address.value, url: reviewUrl.value }),
          "Name, number & address in one scan"),
        filename: "contact-card-qr.png"
      });
      preview.innerHTML = "";
      cards.forEach(function (card) {
        var wrap = h.el("div", null, "");
        wrap.style.cssText = "text-align:center;max-width:260px";
        var img = h.el("img", null, "");
        img.alt = card.title + " preview";
        img.src = card.canvas.toDataURL("image/jpeg", 0.88);
        img.style.cssText = "width:100%;border:1px solid var(--border,#ddd);border-radius:12px;background:#fff";
        wrap.append(img, h.el("div", "hint", h.esc(card.title)),
          h.actions(h.btn("Download PNG", async function () {
            h.download(await h.canvasBlob(card.canvas), card.filename);
          }, "ghost")));
        preview.appendChild(wrap);
      });
      status.textContent = "✅ " + cards.length + " card(s) ready. Print the standee at " +
        sizeSel.value.toUpperCase() + " (300 dpi PNG), or download all as a ZIP. " +
        "⚠️ Before printing for customers, test-scan the payment QR with your own UPI app and " +
        "confirm it shows YOUR name — a typing mistake in the UPI id would send money to someone else.";
      h.toast("Cards generated");
    }

    root.append(
      h.note("One kit for your counter: a printable Scan-&-Pay UPI standee (A5/A4), a Google-review QR, " +
        "a WhatsApp chat/order QR and a save-contact QR card. Your UPI id is typed by you and only " +
        "encoded into your own QR image in this browser — it is never stored or sent anywhere."),
      h.row(h.field("Shop name", shop), h.field("Your UPI id", upi, "e.g. yourshop@okhdfcbank — check it carefully.")),
      h.row(h.field("Fixed amount ₹ (optional)", amount), h.field("Payment note (optional)", payNote)),
      h.row(h.field("Standee size", sizeSel), h.field("Colour theme", themeSel)),
      h.field("Google review link (optional)", reviewUrl,
        "Google Business Profile → “Ask for reviews” → copy the link and paste it here."),
      h.row(h.field("WhatsApp number (optional)", waPhone), h.field("Pre-filled message", waMsg)),
      h.row(h.field("Email (optional)", email), h.field("Address (optional)", address)),
      h.actions(
        h.btn("Generate cards", function () { return generate(); }),
        h.btn("Download all as ZIP", async function () {
          if (!cards.length) await generate();
          await h.loadScript(h.CDN.jszip);
          var zip = new JSZip();
          for (var i = 0; i < cards.length; i++) zip.file(cards[i].filename, await h.canvasBlob(cards[i].canvas));
          h.download(await zip.generateAsync({ type: "blob" }), "shop-standee-link-kit.zip");
          h.toast("ZIP with " + cards.length + " PNG(s) downloaded");
        }, "ghost"),
        h.copyBtn(function () {
          return upiString({ upiId: upi.value, name: shop.value.trim(), amount: amount.value, note: payNote.value });
        }, "Copy UPI payment link")
      ),
      status, preview,
      h.note("Printing tips: A5 fits most counter standees/acrylic holders; choose “actual size / 100%” " +
        "in the print dialog so the QR stays sharp. Keep the QR flat and well-lit, and re-check it " +
        "after printing with a ₹1 test payment to yourself.")
    );
  });

  window.TFABatch8Office = {
    validateUpi: validateUpi, upiString: upiString, cleanPhone: cleanPhone,
    whatsappLink: whatsappLink, vcardString: vcardString, validUrl: validUrl
  };
})();
