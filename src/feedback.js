/* On-site feedback modal. Posts to /api/feedback (worker forwards server-side);
   mailto fallback stays inside the form for phones with a mail app. */
(function () {
  "use strict";
  var overlay = null;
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
      '<div class="modal" role="dialog" aria-modal="true" aria-label="Send feedback" style="text-align:left">' +
      '<button class="modal-close" type="button" aria-label="Close">✕</button>' +
      "<h2 style='text-align:center'>Send feedback 💬</h2>" +
      "<p class='note' style='text-align:center'>Found a bug, or want a new tool? Tell Samarth — it goes straight to his inbox.</p>" +
      '<label class="coffee-custom" style="margin-top:14px">Your name (optional)' +
      '<input class="input" id="fb-name" type="text" maxlength="80" placeholder="Your name" autocomplete="name"></label>' +
      '<label class="coffee-custom" style="margin-top:12px">Message' +
      '<textarea class="input" id="fb-msg" rows="5" maxlength="4000" placeholder="What happened, or which tool should we add?"></textarea></label>' +
      '<p class="note" id="fb-status" hidden></p>' +
      '<button class="btn primary" id="fb-send" type="button" style="width:100%;margin-top:14px;padding:14px;font-size:16px">Send feedback</button>' +
      '<p class="note" style="text-align:center;margin-top:12px">Prefer email? ' +
      '<a href="mailto:samarthkapadia39@gmail.com?subject=ToolsForAll%20feedback">Email Samarth directly</a></p>' +
      "</div>";
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add("open"); });
    document.addEventListener("keydown", onKey);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(); });
    overlay.querySelector(".modal-close").addEventListener("click", close);
    var status = overlay.querySelector("#fb-status");
    var send = overlay.querySelector("#fb-send");
    send.addEventListener("click", function () {
      var name = overlay.querySelector("#fb-name").value.trim();
      var message = overlay.querySelector("#fb-msg").value.trim();
      status.hidden = false;
      if (message.length < 3) {
        status.textContent = "Please write a short message first.";
        return;
      }
      send.disabled = true;
      send.textContent = "Sending…";
      status.textContent = "Sending your feedback…";
      fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name, message: message, page: location.pathname })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (!r.ok || data.ok !== true) throw new Error(data.error || "Could not send right now.");
          status.textContent = "✅ Thank you! Your feedback was sent to Samarth.";
          send.textContent = "Sent ✓";
          overlay.querySelector("#fb-msg").value = "";
          setTimeout(close, 1600);
        });
      }).catch(function (e) {
        send.disabled = false;
        send.textContent = "Send feedback";
        status.textContent = "⚠️ " + e.message + " You can use the email link below instead.";
      });
    });
    setTimeout(function () {
      var m = overlay && overlay.querySelector("#fb-msg");
      if (m) m.focus();
    }, 250);
  }
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest(".modal-overlay")) return;
    var b = e.target.closest ? e.target.closest("[data-feedback], a[href^=\"mailto:\"]") : null;
    if (!b) return;
    e.preventDefault();
    open();
  });
})();
