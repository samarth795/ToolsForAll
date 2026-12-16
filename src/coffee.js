/* Buy Me a Coffee modal. The UPI id is never in this file: QR and pay links
   come from /api/coffee-qr and /api/coffee-pay (server-side secret). */
(function () {
  "use strict";
  var overlay = null;
  var amount = 99;

  function close() {
    if (!overlay) return;
    overlay.classList.remove("open");
    setTimeout(function () { if (overlay) { overlay.remove(); overlay = null; } }, 220);
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) { if (e.key === "Escape") close(); }

  function open() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.innerHTML =
      '<div class="modal coffee-modal" role="dialog" aria-modal="true" aria-label="Buy me a coffee">' +
      '<button class="modal-close" type="button" aria-label="Close">✕</button>' +
      '<div class="coffee-cup" aria-hidden="true"><span class="steam-wrap"><i class="steam st1"></i><i class="steam st2"></i><i class="steam st3"></i></span>☕</div>' +
      "<h2>Buy Samarth a coffee</h2>" +
      "<p class='note'>Enjoying ToolsForAll? Support Samarth with a coffee via UPI — any amount helps keep the tools free.</p>" +
      '<div class="coffee-amounts" role="group" aria-label="Amount">' +
      '<button class="coffee-amt" type="button" data-amt="49">₹49</button>' +
      '<button class="coffee-amt selected" type="button" data-amt="99">₹99</button>' +
      '<button class="coffee-amt" type="button" data-amt="199">₹199</button></div>' +
      '<label class="coffee-custom">Custom amount (₹)' +
      '<input class="input" id="coffee-custom" type="number" min="1" max="100000" step="1" inputmode="numeric" placeholder="99"></label>' +
      '<p class="coffee-scan">Scan with any UPI app</p>' +
      '<div class="coffee-qr-wrap"><img class="coffee-qr" id="coffee-qr" alt="UPI QR code" width="220" height="220">' +
      '<p class="note coffee-error" id="coffee-error" hidden></p></div>' +
      '<a class="btn primary coffee-pay" id="coffee-pay" href="#">Pay with UPI app</a>' +
      '<p class="note coffee-thanks" id="coffee-thanks" hidden><span class="success-check">✓</span> Thank you so much! ❤️</p>' +
      "</div>";
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add("open"); });
    document.addEventListener("keydown", onKey);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    overlay.querySelector(".modal-close").addEventListener("click", close);

    var qr = overlay.querySelector("#coffee-qr");
    var err = overlay.querySelector("#coffee-error");
    var pay = overlay.querySelector("#coffee-pay");
    var thanks = overlay.querySelector("#coffee-thanks");
    qr.addEventListener("error", function () {
      qr.hidden = true;
      err.hidden = false;
      err.textContent = "Coffee is being set up — please try again soon. Thank you for the thought! ❤️";
      pay.classList.add("disabled");
      pay.removeAttribute("href");
    });
    pay.addEventListener("click", function () {
      setTimeout(function () { thanks.hidden = false; }, 600);
    });
    function refresh() {
      qr.hidden = false; err.hidden = true;
      qr.classList.remove("qr-in");
      qr.src = "/api/coffee-qr?amt=" + amount;
      pay.href = "/api/coffee-pay?amt=" + amount;
      requestAnimationFrame(function () { qr.classList.add("qr-in"); });
    }
    overlay.querySelectorAll(".coffee-amt").forEach(function (b) {
      b.addEventListener("click", function () {
        overlay.querySelectorAll(".coffee-amt").forEach(function (x) { x.classList.remove("selected"); });
        b.classList.add("selected");
        amount = Number(b.getAttribute("data-amt"));
        overlay.querySelector("#coffee-custom").value = "";
        refresh();
      });
    });
    overlay.querySelector("#coffee-custom").addEventListener("input", function (e) {
      var v = Number(e.target.value);
      if (v >= 1 && v <= 100000) {
        overlay.querySelectorAll(".coffee-amt").forEach(function (x) { x.classList.remove("selected"); });
        amount = v;
        refresh();
      }
    });
    amount = 99;
    refresh();
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-coffee]") : null;
    if (!b) return;
    // sparkle burst, then open (instant under reduced motion)
    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) {
      for (var i = 0; i < 8; i++) {
        var s = document.createElement("span");
        s.className = "spark";
        s.textContent = "✦";
        s.style.setProperty("--dx", (Math.random() * 90 - 45) + "px");
        s.style.setProperty("--dy", (-30 - Math.random() * 55) + "px");
        b.appendChild(s);
        setTimeout((function (el) { return function () { el.remove(); }; })(s), 750);
      }
    }
    setTimeout(open, reduced ? 0 : 200);
  });
})();
