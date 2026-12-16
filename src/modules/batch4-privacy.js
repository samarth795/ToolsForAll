/* ToolsForAll — Batch 4 privacy. Rule-based signal checks only; no network calls. */
(function () {
  "use strict";
  var R = window.TFA.register;

  var SAMPLE_SCAM = "URGENT!!! Dear customer, your bank account will be blocked within 24 hours. " +
    "You have WON a lottery prize of Rs 5,00,000! Share your OTP and PIN immediately to claim your prize. " +
    "Pay the processing fee via UPI and verify here: http://bit.ly/claim-prize-now";
  var SAMPLE_SAFE = "Your OTP for login is 482913. Do not share this OTP with anyone. " +
    "The bank will never ask for your OTP, PIN or password.";

  var SHORTENERS = ["bit.ly", "tinyurl.com", "t.co", "rb.gy", "cutt.ly", "is.gd", "shorturl.at",
    "tiny.cc", "rebrand.ly", "bl.ink", "s.id", "qr.ae", "v.gd", "x.co", "short.io"];
  var BRANDS = [
    ["sbi", ["sbi.co.in", "onlinesbi.sbi", "sbi.bank.in"]],
    ["hdfc", ["hdfcbank.com"]], ["icici", ["icicibank.com"]], ["axisbank", ["axisbank.com"]],
    ["kotak", ["kotak.com"]], ["paytm", ["paytm.com"]], ["phonepe", ["phonepe.com"]],
    ["amazon", ["amazon.in", "amazon.com"]], ["flipkart", ["flipkart.com"]],
    ["irctc", ["irctc.co.in"]], ["uidai", ["uidai.gov.in"]],
    ["incometax", ["incometax.gov.in"]], ["whatsapp", ["whatsapp.com"]],
    ["instagram", ["instagram.com"]], ["google", ["google.com", "google.co.in"]]
  ];
  var BAD_TLDS = [".xyz", ".top", ".click", ".loan", ".win", ".buzz", ".gq", ".tk", ".ml", ".cf", ".work", ".zip"];
  var MISSPELLINGS = ["recieve", "verfiy", "accout", "immediatly", "goverment", "lotery", "pasword",
    "suspicious activitys", "dear custmer", "bank acount", "verfication", "congrats you won", "prize ammount"];

  function scan(text, re) {
    var out = [], m, guard = 0;
    re.lastIndex = 0;
    while ((m = re.exec(text)) !== null && guard++ < 200) {
      if (m[0].length) out.push({ text: m[0], start: m.index, end: m.index + m[0].length });
      if (m.index === re.lastIndex) re.lastIndex++;
    }
    return out;
  }
  function context(text, match, span) {
    return text.slice(Math.max(0, match.start - span), Math.min(text.length, match.end + span)).toLowerCase();
  }
  function examples(matches) {
    var seen = {}, list = [];
    matches.forEach(function (m) {
      var key = m.text.toLowerCase();
      if (!seen[key] && list.length < 4) { seen[key] = true; list.push(m.text); }
    });
    return list.join(" · ");
  }

  function analyse(text) {
    var flags = [], safeNotes = [];
    function add(title, points, why, matches) {
      if (matches && matches.length) flags.push({ title: title, points: points, why: why, matches: matches });
    }

    /* --- OTP / password / PIN requests (with "do not share" negation handling) --- */
    var cred = scan(text, /\b(otp|one[- ]time password|verification code|password|passcode|cvv|pin)\b/gi);
    var credAsk = [], credEnter = [], credBare = [];
    cred.forEach(function (m) {
      var ctx = context(text, m, 70);
      if (/(never|do not|don't|dont|not share|no one|keep (it|this) secret|will never ask)/.test(ctx)) {
        safeNotes.push("It warns you not to share your " + m.text.toUpperCase() + " — that is what genuine bank messages do.");
      } else if (/(share|send|tell|give|reply with|what is your|forward)/.test(ctx)) credAsk.push(m);
      else if (/(enter|provide|confirm|submit|type)/.test(ctx)) credEnter.push(m);
      else credBare.push(m);
    });
    add("Asks you to share OTP / password / PIN", 40,
      "No genuine bank, company or official will ever ask for your OTP, PIN, CVV or password. Sharing it hands over your account.",
      credAsk);
    add("Asks you to enter OTP / password / PIN", 25,
      "Only enter codes on the official app/website you opened yourself — never on a page a message sent you to.",
      credEnter);
    add("Mentions OTP / password / PIN", 8,
      "A code is mentioned without a clear safety warning. Treat any follow-up call or link about it with suspicion.",
      credBare);

    /* --- personal / identity information requests --- */
    var personal = scan(text, /\b(aadhaar|aadhar|pan card|card number|bank account (number|details)|account details|date of birth|mother'?s maiden|share your (details|documents|information)|update your kyc|kyc (update|verification|pending|expired))\b/gi);
    var personalAsk = personal.filter(function (m) {
      return /(share|send|provide|enter|update|verify|submit|confirm|click)/.test(context(text, m, 70));
    });
    add("Asks for identity / bank details or KYC update", 25,
      "Scammers harvest Aadhaar, PAN and bank details for identity theft, and fake “KYC update” messages are a classic account-takeover trick. Do KYC only inside your bank's official app or branch.",
      personalAsk.length ? personalAsk : personal);

    /* --- urgency / threats --- */
    add("Urgency or threats", 15,
      "“Act now or your account is blocked” pressure is designed to stop you thinking or checking. Genuine organisations give you time and official channels.",
      scan(text, /\b(urgent|urgently|immediately|act now|last chance|final warning|account (will be|is being|has been) (blocked|suspended|closed|deactivated|frozen)|within (24|48) hours|expires? (today|tonight|soon)|limited time offer|hurry up|legal action|arrest warrant|police complaint|court notice)\b/gi));

    /* --- prize / lottery --- */
    add("Prize, lottery or free-gift claim", 20,
      "You cannot win a lottery or lucky draw you never entered. “Claiming” such prizes is how fees and OTPs get extracted.",
      scan(text, /\b(you (have )?won|winner|lottery|lucky draw|jackpot|claim your (prize|reward|gift|cashback)|free iphone|prize money|congratulations.{0,30}(won|selected|prize))\b/gi));

    /* --- money / payment requests --- */
    add("Asks for money or a payment", 25,
      "Requests to pay a fee, transfer money or buy gift cards to “release” a prize/refund/loan are a hallmark of fraud. Refunds never need a payment from you first.",
      scan(text, /\b(processing fee|registration fee|security deposit|pay (a |the )?(fee|amount|rs\.?|₹)|transfer (the )?(money|amount|rs\.?|₹)|send money|gift cards?|pay(ment)? (via|through|on) (upi|this link|the link)|deposit (rs\.?|₹|money|amount)|refund (will be|is being) processed|pay to (claim|receive|unlock))\b/gi));

    /* --- too good to be true: jobs / investments / loans --- */
    add("Too-good-to-be-true offer", 20,
      "Guaranteed returns, double-money schemes, easy part-time earnings and instant loans with no documents are almost always scams.",
      scan(text, /\b(guaranteed returns?|double your money|earn (rs\.?|₹)?\s?[\d,]+\s*(per|\/)\s*(day|week|month)|work from home.{0,30}earn|part[- ]time job.{0,30}earn|loan (is )?approved|no documents? (needed|required)|daily profit|crypto investment|investment plan.{0,30}profit)\b/gi));

    /* --- impersonation / unknown-sender cues in the text --- */
    add("Impersonation / generic-sender cues", 15,
      "Claiming to be from a bank, police, customs or a government department — especially with a generic “Dear customer” greeting — is how scammers borrow authority. Verify through the official number on your card/app, not numbers in the message.",
      scan(text, /\b(dear (customer|user|account holder)|i am calling from|customer care executive|bank manager|reserve bank|rbi officer|income tax department|customs officer|police officer|kyc department|official (message|notice) from|message (me )?on (whatsapp|telegram) to (earn|claim|apply))\b/gi));

    /* --- links --- */
    var links = scan(text, /\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi)
      .concat(scan(text, /\b[a-z0-9][a-z0-9-]*\.(?:com|in|co\.in|net|org|xyz|top|click|online|site|info|loan|win|buzz|gq|tk|ml|cf|work|zip|io|me|link)(?:\/[^\s<>"')]*)?/gi));
    /* de-duplicate overlapping link matches, keep the longest */
    links.sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    var deduped = [];
    links.forEach(function (l) {
      var prev = deduped[deduped.length - 1];
      if (prev && l.start < prev.end) { if (l.end > prev.end) deduped[deduped.length - 1] = l; }
      else deduped.push(l);
    });
    var shortLinks = [], ipLinks = [], lookalike = [], oddLinks = [];
    deduped.forEach(function (l) {
      var raw = l.text.toLowerCase().replace(/[.,;!?]+$/, "");
      var host = raw.replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[\/?#]/)[0];
      if (SHORTENERS.indexOf(host) >= 0 || SHORTENERS.some(function (s) { return host.slice(-s.length - 1) === "." + s; })) shortLinks.push(l);
      else if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host)) ipLinks.push(l);
      else {
        var brandHit = BRANDS.some(function (b) {
          return host.indexOf(b[0]) >= 0 && !b[1].some(function (official) {
            return host === official || host.slice(-official.length - 1) === "." + official;
          });
        });
        if (brandHit || host.indexOf("xn--") >= 0) lookalike.push(l);
        else if (BAD_TLDS.some(function (t) { return host.slice(-t.length) === t; }) ||
          raw.indexOf("http://") === 0 || raw.indexOf("@") > 0 ||
          (host.match(/-/g) || []).length >= 3 || host.split(".").length >= 5) oddLinks.push(l);
      }
    });
    add("Link is a raw IP address", 30,
      "Genuine organisations use named websites, not bare IP-address links. Do not open it.",
      ipLinks);
    add("Lookalike brand domain", 25,
      "The domain contains a well-known brand name but is not that brand's official website — a classic phishing trick (extra words/hyphens around the real name).",
      lookalike);
    add("Shortened link hides the destination", 15,
      "URL shorteners hide where a link really goes. Banks and government services rarely send shortened links; open the official app instead.",
      shortLinks);
    add("Suspicious-looking link", 12,
      "The link uses an unusual domain ending, plain http, or an over-complicated address. Type the official website yourself instead of tapping.",
      oddLinks);

    /* --- formatting: shouting, punctuation, common misspellings --- */
    var capsWords = scan(text, /\b[A-Z]{4,}\b/g).filter(function (m) {
      return ["OTP", "PIN", "KYC", "UPI", "ATM", "PAN", "RBI", "SBI", "HDFC", "ICICI"].indexOf(m.text) < 0;
    });
    var punct = scan(text, /!{2,}|\?{2,}|\${2,}/g);
    var misspelt = [];
    MISSPELLINGS.forEach(function (w) {
      misspelt = misspelt.concat(scan(text, new RegExp("\\b" + w.replace(/ /g, "\\s+") + "\\b", "gi")));
    });
    var fmtMatches = [], fmtPoints = 0;
    if (capsWords.length >= 3) { fmtMatches = fmtMatches.concat(capsWords.slice(0, 4)); fmtPoints += 5; }
    if (punct.length >= 1 && (punct.length >= 2 || capsWords.length >= 2)) { fmtMatches = fmtMatches.concat(punct.slice(0, 3)); fmtPoints += 3; }
    if (misspelt.length) { fmtMatches = fmtMatches.concat(misspelt.slice(0, 3)); fmtPoints += 4; }
    add("Shouting / sloppy formatting", Math.min(10, fmtPoints),
      "Lots of ALL-CAPS words, repeated exclamation marks or misspellings are common in scam messages (weak signal on its own — genuine marketing can look like this too).",
      fmtMatches);

    var score = Math.min(100, flags.reduce(function (s, f) { return s + f.points; }, 0));
    return { flags: flags, score: score, safeNotes: safeNotes };
  }

  function highlighted(h, text, flags) {
    var ranges = [];
    flags.forEach(function (f) { f.matches.forEach(function (m) { ranges.push(m); }); });
    ranges.sort(function (a, b) { return a.start - b.start || b.end - a.end; });
    var merged = [];
    ranges.forEach(function (r) {
      var prev = merged[merged.length - 1];
      if (prev && r.start < prev.end) prev.end = Math.max(prev.end, r.end);
      else merged.push({ start: r.start, end: r.end });
    });
    var html = "", pos = 0;
    merged.forEach(function (r) {
      html += h.esc(text.slice(pos, r.start)) +
        "<mark style='background:#fde68a;color:inherit;padding:0 2px;border-radius:3px'>" +
        h.esc(text.slice(r.start, r.end)) + "</mark>";
      pos = r.end;
    });
    return html + h.esc(text.slice(pos));
  }

  /* ---------------- spam-message-checker ---------------- */
  R("spam-message-checker", function (root, h) {
    var ta = h.textarea("Paste the SMS, WhatsApp or email text here…", 8);
    var out = h.resultBox();
    var lastSummary = "";

    function update() {
      var raw = ta.value;
      if (!raw.trim()) {
        lastSummary = "";
        h.show(out, "<p class='note'>Paste a suspicious message above and the signals will be listed here instantly. " +
          "This is a rule-based check that runs entirely in your browser — the message is not sent anywhere.</p>");
        return;
      }
      var truncated = raw.length > 10000;
      var text = truncated ? raw.slice(0, 10000) : raw;
      var r = analyse(text);
      var band = r.score >= 40 ? "🔴 High — many scam signals"
        : r.score >= 15 ? "🟠 Medium — some scam signals"
        : "🟢 Low — few or no scam signals found";
      var rows = r.flags.slice().sort(function (a, b) { return b.points - a.points; }).map(function (f) {
        return [f.title, "+" + f.points, examples(f.matches), f.why];
      });
      lastSummary = "Spam signal check: " + band + " (signal score " + r.score + "/100).\n" +
        (r.flags.length ? r.flags.map(function (f) { return "- " + f.title; }).join("\n") : "- No signals found.") +
        "\nRule-based estimate only, not a definitive verdict. Never share OTP/PIN/password.";
      h.show(out,
        h.statsRow([
          ["Overall signals", band],
          ["Signal score", r.score + " / 100"],
          ["Signals found", r.flags.length]
        ]) +
        "<p class='note'><strong>This is not a definitive verdict.</strong> It counts common scam signals using fixed rules: " +
        "genuine messages can trigger some of them, and clever scams can trigger none. When in doubt, verify through the official app, website or the number on your bank card — never through links or numbers in the message. " +
        "<strong>Never share your OTP, PIN, CVV or password with anyone.</strong></p>" +
        (r.safeNotes.length ? "<p>✅ " + h.esc(r.safeNotes.join(" ")) + "</p>" : "") +
        (rows.length
          ? "<h3 style='margin:14px 0 6px'>Signals found</h3>" + h.table(["Signal", "Points", "Found in your message", "Why it matters"], rows)
          : "<p>No common scam signals were found in this text. Still stay careful: check the sender, and never share OTPs or pay money based on a message alone.</p>") +
        "<h3 style='margin:14px 0 6px'>Your message with signals highlighted</h3>" +
        "<div style='white-space:pre-wrap;word-break:break-word;border:1px solid var(--border,#e5e7eb);border-radius:8px;padding:12px'>" +
        highlighted(h, text, r.flags) + "</div>" +
        (truncated ? "<p class='note'>Only the first 10,000 characters were checked.</p>" : "") +
        "<h3 style='margin:14px 0 6px'>What to do</h3>" +
        "<p>1. Do not tap links or call numbers in the message.<br>" +
        "2. Open the official app/website yourself, or call the number printed on your bank card.<br>" +
        "3. Never share OTP, PIN, CVV or password — no genuine official will ask.<br>" +
        "4. Block and report the sender as spam in your messaging app.<br>" +
        "5. If money has already gone, call your bank immediately and report at the national cyber-crime helpline 1930 / cybercrime.gov.in (India).</p>");
    }
    root.append(
      h.field("Message text", ta),
      h.actions(
        h.btn("Check message", update),
        h.btn("Load scam example", function () { ta.value = SAMPLE_SCAM; update(); }, "ghost"),
        h.btn("Load genuine-style example", function () { ta.value = SAMPLE_SAFE; update(); }, "ghost"),
        h.btn("Clear", function () { ta.value = ""; update(); }, "ghost"),
        h.copyBtn(function () {
          if (!lastSummary) throw new Error("Paste a message first — there is no result to copy yet.");
          return lastSummary;
        }, "Copy summary")
      ),
      out
    );
    ta.addEventListener("input", update);
    update();
  });
})();
