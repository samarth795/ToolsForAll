(function () {
  "use strict";
  var R = window.TFA.register;

  /* ================= WhatsApp link generator ================= */
  R("whatsapp-link-generator", function (root, h) {
    var country = h.input("tel", "+91");
    country.setAttribute("aria-label", "Country code");
    var phone = h.input("tel", "", "e.g. 98765 43210");
    phone.setAttribute("aria-label", "Phone number");
    var message = h.textarea("Optional — e.g. Hi! I saw your listing and I am interested. Is it still available?", 3);
    var out = h.resultBox();
    var qrBox = h.resultBox();
    var currentLink = "";
    var qrTimer = null, qrSeq = 0;

    function digitsOnly(s) { return String(s || "").replace(/\D/g, ""); }

    /* Returns { full, display } or throws a clear Error. */
    function buildNumber() {
      var rawPhone = phone.value.trim();
      if (!rawPhone) throw new Error("Enter the WhatsApp phone number.");
      var full;
      if (rawPhone.charAt(0) === "+") {
        /* User pasted a full international number — trust it, ignore country box. */
        full = digitsOnly(rawPhone);
      } else {
        var cc = digitsOnly(country.value);
        if (!cc) throw new Error("Enter a country code, e.g. +91 for India.");
        if (cc.length > 4 || cc.charAt(0) === "0")
          throw new Error("That country code does not look right — e.g. +91 for India, +1 for USA, +44 for UK.");
        var national = digitsOnly(rawPhone).replace(/^0+/, ""); /* strip trunk 0: 098765… → 98765… */
        if (!national) throw new Error("Enter the WhatsApp phone number.");
        /* If they typed the country code again without the +, do not double it. */
        full = (national.indexOf(cc) === 0 && national.length > 10) ? national : cc + national;
      }
      if (full.length < 8) throw new Error("That number looks too short — include the full mobile number with country code.");
      if (full.length > 15) throw new Error("That number is too long — phone numbers are at most 15 digits including the country code. Check for extra digits.");
      return full;
    }
    function buildLink() {
      var full = buildNumber();
      var text = message.value.trim();
      return {
        full: full,
        link: "https://wa.me/" + full + (text ? "?text=" + encodeURIComponent(text) : "")
      };
    }

    function renderQr(link) {
      var seq = ++qrSeq;
      clearTimeout(qrTimer);
      qrTimer = setTimeout(function () {
        h.loadScript(h.CDN.qrcode).then(function () {
          if (seq !== qrSeq) return; /* a newer edit superseded this QR */
          var q = qrcode(0, "M"); q.addData(link); q.make();
          var svg = q.createSvgTag({ cellSize: 8, margin: 16, scalable: true });
          h.show(qrBox, "<h3 style='margin:6px 0'>QR code — scan to open the chat</h3>" +
            "<div style='max-width:300px;margin:0 auto;background:#fff;padding:8px'>" + svg + "</div>" +
            "<p class='note'>Print it on a shop board, menu or visiting card — scanning opens WhatsApp with your message ready to send.</p>");
        }).catch(function () {
          if (seq !== qrSeq) return;
          h.show(qrBox, "<p class='note'>QR code could not be generated (the message may be very long, or the QR library could not load). The link above still works.</p>");
        });
      }, 250);
    }

    function update() {
      try {
        var built = buildLink();
        currentLink = built.link;
        h.show(out, h.statsRow([
          ["WhatsApp number", "+" + built.full],
          ["Message", message.value.trim() ? "Prefilled (" + message.value.trim().length + " characters)" : "None"]
        ]) + "<p style='word-break:break-all;font-size:16px'><a href='" + h.esc(built.link) +
          "' target='_blank' rel='noopener'>" + h.esc(built.link) + "</a></p>");
        renderQr(built.link);
      } catch (e) {
        currentLink = "";
        qrSeq++; clearTimeout(qrTimer);
        qrBox.hidden = true;
        h.show(out, "<p class='note'>" + h.esc(e.message) + "</p>");
      }
    }

    var copyBtn = h.btn("📋 Copy link", function () {
      if (!currentLink) throw new Error("Enter a valid phone number first.");
      return h.copyText(currentLink);
    });
    var openBtn = h.btn("💬 Open in WhatsApp", function () {
      if (!currentLink) throw new Error("Enter a valid phone number first.");
      var w = window.open(currentLink, "_blank", "noopener");
      if (!w) h.toast("Your browser blocked the new tab — use Copy link instead.", true);
    }, "ghost");
    [copyBtn, openBtn].forEach(function (b) { b.style.minHeight = "48px"; });

    root.append(
      h.row(
        h.field("Country code", country, "+91 India · +1 USA · +44 UK · +971 UAE"),
        h.field("Phone number", phone, "Spaces and a leading 0 are fine — they are cleaned up automatically")
      ),
      h.field("Prefilled message (optional)", message, "The visitor sees this typed in the chat box and just presses send"),
      h.actions(copyBtn, openBtn),
      out,
      qrBox,
      h.note("The link opens a WhatsApp chat with that number — no need to save the contact first. " +
        "Perfect for Instagram bios, shop boards, delivery updates and \"Chat with us\" buttons. " +
        "The number must have WhatsApp installed, and the message is only prefilled: the visitor still presses send themselves, so this cannot be used to spam people.")
    );
    [country, phone, message].forEach(function (i) {
      i.addEventListener("input", update); i.addEventListener("change", update);
    });
    update();
  });
})();
