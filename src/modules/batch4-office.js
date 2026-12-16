/* ToolsForAll — Batch 4 office. Rule/keyword-based checks only; no network calls. */
(function () {
  "use strict";
  var R = window.TFA.register;

  var ACTION_VERBS = ("achieved automated built created delivered designed developed drove engineered established " +
    "generated grew implemented improved increased launched led managed mentored migrated optimised optimized " +
    "owned reduced resolved shipped spearheaded streamlined trained transformed won analysed analyzed automated " +
    "coordinated cut decreased expanded founded handled introduced negotiated presented produced saved scaled " +
    "solved supervised supported tested wrote").split(" ");

  var STOP = {};
  ("the and for with you your our are will have has from this that who what when where which while work working " +
    "team teams role job candidate experience years year skills skill ability able strong good excellent required " +
    "requirements responsibilities include including etc per day days using use used knowledge understanding " +
    "looking join help build building develop development business company product products service services " +
    "must should would can all any other more most into over under across within about their they them then than " +
    "such like well also one two new ensure support provide provides providing based related relevant degree " +
    "bachelor equivalent field plus preferred bonus opportunity environment culture growth learning").split(" ")
    .forEach(function (w) { STOP[w] = true; });

  var PHRASES = ["machine learning", "data analysis", "project management", "customer support", "social media",
    "content writing", "digital marketing", "web development", "mobile app", "quality assurance", "unit testing",
    "rest api", "version control", "problem solving", "team management", "business development", "salesforce",
    "data entry", "human resources", "supply chain", "financial reporting", "user experience", "graphic design"];

  var SAMPLE = "Priya Sharma\nSalesforce Administrator\npriya.sharma@example.com | +91 98765 43210 | linkedin.com/in/priyasharma\n\n" +
    "SUMMARY\nSalesforce administrator with 3 years of experience supporting sales and service teams. " +
    "I specialise in Flow automation, reports and dashboards, user management and data quality, and I enjoy turning " +
    "repetitive manual processes into simple systems that save teams time every single week.\n\n" +
    "EXPERIENCE\nSalesforce Administrator, TechNova Solutions (Jan 2022 – Present)\n" +
    "• Automated lead assignment flows, reducing manual work by 40%\n" +
    "• Built 25 reports and dashboards used by 120 sales users across 4 regions\n" +
    "• Trained 30 new joiners on Salesforce basics and created a step-by-step user guide\n" +
    "• Improved data quality by cleaning 15,000 records and adding validation rules\n" +
    "• Led the migration of 8 legacy workflows to Flow Builder with zero downtime\n" +
    "• Resolved 95% of support tickets within one business day\n" +
    "• Designed a new case escalation process that cut response time by 35%\n" +
    "• Managed user access, profiles and permission sets for 200 users\n\n" +
    "Junior CRM Executive, BrightPath Services (Jun 2021 – Dec 2021)\n" +
    "• Created weekly Excel reports for 12 team leads\n" +
    "• Supported data entry and deduplication for 5,000 customer records\n" +
    "• Coordinated with the sales team to document reporting requirements\n\n" +
    "EDUCATION\nB.Tech, Computer Science, Pune University (2018 – 2022)\n" +
    "Salesforce Certified Administrator (2023)\n\n" +
    "SKILLS\nSalesforce, Flow Builder, Reports & Dashboards, Data Loader, Excel, SQL, " +
    "User Training, Process Documentation, Communication, Problem Solving";

  function words(text) { return (text.match(/[A-Za-z][A-Za-z+#.-]*/g) || []); }
  function countMatches(text, re) { var m = text.match(re); return m ? m.length : 0; }

  function analyse(h, resume, jd) {
    var text = resume || "";
    var lower = " " + text.toLowerCase() + " ";
    var lines = text.split(/\r?\n/);
    var checks = [];
    function add(label, max, score, found, tip) {
      checks.push({ label: label, max: max, score: Math.max(0, Math.min(max, Math.round(score))), found: found, tip: tip });
    }

    var hasEmail = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text);
    add("Contact email", 8, hasEmail ? 8 : 0,
      hasEmail ? "Email address found" : "No email address found",
      "Add a professional email address near the top, e.g. firstname.lastname@example.com.");

    var phoneMatch = text.match(/(\+?\d[\d\s-]{7,}\d)/g) || [];
    var hasPhone = phoneMatch.some(function (p) {
      var d = p.replace(/\D/g, "");
      return d.length >= 10 && d.length <= 13;
    });
    add("Phone number", 7, hasPhone ? 7 : 0,
      hasPhone ? "Phone number found" : "No clear phone number found",
      "Add a reachable phone/WhatsApp number with country code, e.g. +91 98765 43210.");

    function section(re) { return re.test(text); }
    var hasExp = section(/\b(experience|employment history|work history|professional background)\b/i);
    var hasEdu = section(/\b(education|academic|qualification)/i);
    var hasSkills = section(/\b(skills|technical skills|core competencies|expertise|technologies)\b/i);
    var hasSummary = section(/\b(summary|profile|objective|about me)\b/i);
    add("Experience section", 8, hasExp ? 8 : 0,
      hasExp ? "“Experience” heading found" : "No experience heading found",
      "Add a clear “Experience” heading (or “Projects” if you are a fresher) so recruiters and software can find it.");
    add("Education section", 6, hasEdu ? 6 : 0,
      hasEdu ? "“Education” heading found" : "No education heading found",
      "Add an “Education” section with degree, institute and year.");
    add("Skills section", 8, hasSkills ? 8 : 0,
      hasSkills ? "“Skills” heading found" : "No skills heading found",
      "Add a “Skills” section listing tools and skills in plain words — these are what keyword searches match.");
    add("Summary / profile", 4, hasSummary ? 4 : 0,
      hasSummary ? "Summary/profile found" : "No summary or profile found",
      "Add a 2–3 line summary at the top: your role, years of experience and strongest skills.");

    var verbHits = ACTION_VERBS.filter(function (v) {
      return new RegExp("\\b" + v + "\\b", "i").test(text);
    });
    add("Action verbs", 15, verbHits.length >= 8 ? 15 : verbHits.length >= 5 ? 11 : verbHits.length >= 3 ? 7 : verbHits.length >= 1 ? 4 : 0,
      verbHits.length + " different action verb(s)" + (verbHits.length ? ": " + verbHits.slice(0, 8).join(", ") : ""),
      "Start bullet points with strong verbs — built, led, improved, automated, delivered, reduced — instead of “responsible for”.");

    var quantPatterns = [
      /\d+(?:\.\d+)?\s*%/g, /[₹$€£]\s?\d[\d,]*/g, /\b\d+(?:\.\d+)?\s*[x×]\b/gi,
      /\b\d[\d,]*\+?\s+(users|customers|clients|projects|reports|dashboards|tickets|students|members|records|leads|orders|people|team members|hours|days|weeks|months)\b/gi,
      /\b(increased|reduced|improved|cut|saved|grew|decreased|boosted)\b[^.\n]{0,40}\b\d+/gi
    ];
    var quant = 0;
    quantPatterns.forEach(function (re) { quant += countMatches(text, re); });
    add("Quantified achievements", 15, quant >= 5 ? 15 : quant >= 3 ? 11 : quant >= 1 ? 6 : 0,
      quant + " measurable result(s) found (%, money, counts…)",
      "Add numbers to achievements: “reduced manual work by 40%”, “built dashboards for 120 users”, “handled 50+ tickets a week”.");

    var wc = words(text).length;
    var lenScore = wc >= 250 && wc <= 900 ? 10 : wc >= 150 && wc <= 1200 ? 7 : wc >= 80 ? 4 : wc > 0 ? 2 : 0;
    add("Length", 10, lenScore, wc + " words",
      wc < 250 ? "This looks short. Aim for roughly 300–700 words (about one page) with enough detail to show impact."
        : "This looks long. Trim to roughly 300–700 words (one page, two at most) — cut older or less relevant detail.");

    var bullets = lines.filter(function (l) { return /^\s*[•·▪◦*\-–]\s+\S/.test(l); }).length;
    add("Bullet points", 8, bullets >= 6 ? 8 : bullets >= 3 ? 5 : bullets >= 1 ? 3 : 0,
      bullets + " bullet point(s) found",
      "Use bullet points (•) for achievements under each role — they are far easier to scan than paragraphs.");

    var dates = countMatches(text, /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(19|20)\d{2}\b/gi) +
      countMatches(text, /\b(19|20)\d{2}\s*[-–—]\s*((19|20)\d{2}|present|current)\b/gi);
    add("Dates on roles/education", 6, dates >= 2 ? 6 : dates === 1 ? 3 : 0,
      dates + " date range(s) found",
      "Put start–end dates on each job and degree, e.g. “Jan 2022 – Present”.");

    var hasLink = /(linkedin\.com|github\.com|https?:\/\/|www\.)/i.test(text);
    add("Profile link (LinkedIn/GitHub/portfolio)", 5, hasLink ? 5 : 0,
      hasLink ? "Profile link found" : "No LinkedIn/GitHub/portfolio link found",
      "Add your LinkedIn profile link (and GitHub/portfolio if relevant) under your contact details.");

    var total = checks.reduce(function (s, c) { return s + c.score; }, 0);
    var result = { total: total, checks: checks, words: wc, keyword: null };

    if (jd && jd.trim().length >= 40) {
      var jdLower = jd.toLowerCase(), freq = {};
      words(jdLower).forEach(function (w) {
        w = w.replace(/^[.-]+|[.-]+$/g, "");
        if (w.length >= 3 && !STOP[w] && !/^\d+$/.test(w)) freq[w] = (freq[w] || 0) + 1;
      });
      var keys = Object.keys(freq).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 30);
      PHRASES.forEach(function (p) {
        if (jdLower.indexOf(p) >= 0 && keys.indexOf(p) < 0) keys.push(p);
      });
      var matched = [], missing = [];
      keys.forEach(function (k) {
        var present = k.indexOf(" ") >= 0 ? lower.indexOf(k) >= 0
          : new RegExp("\\b" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i").test(text);
        (present ? matched : missing).push(k);
      });
      result.keyword = {
        pct: keys.length ? Math.round(matched.length / keys.length * 100) : 0,
        matched: matched, missing: missing, totalKeys: keys.length
      };
    }
    return result;
  }

  /* ---------------- resume-score-checker ---------------- */
  R("resume-score-checker", function (root, h) {
    var resume = h.textarea("Paste your resume text here… (copy from your PDF/Word file — plain text is fine)", 12);
    var jd = h.textarea("Optional: paste the job description to check keyword match…", 5);
    var out = h.resultBox();
    var lastSummary = "";

    function update() {
      if (!resume.value.trim()) {
        lastSummary = "";
        h.show(out, "<p class='note'>Paste your resume text above and the score will appear here instantly. " +
          "This is a rule/keyword-based check that runs entirely in your browser — your resume is not uploaded anywhere, and no AI reads it.</p>");
        return;
      }
      var r = analyse(h, resume.value, jd.value);
      var band = r.total >= 85 ? "Strong 💪" : r.total >= 70 ? "Good 👍" : r.total >= 50 ? "Needs work 🔧" : "Weak — fix the basics first 🚧";
      var stats = [["Resume score", r.total + " / 100"], ["Verdict", band], ["Word count", r.words]];
      if (r.keyword) stats.push(["Job keyword match", r.keyword.pct + "% (" + r.keyword.matched.length + "/" + r.keyword.totalKeys + ")"]);
      var rows = r.checks.map(function (c) {
        return [c.label, c.score + " / " + c.max, c.found, c.score >= c.max ? "—" : c.tip];
      });
      var kwHtml = "";
      if (r.keyword) {
        kwHtml = "<h3 style='margin:14px 0 6px'>🎯 Keyword match with the job description: " + r.keyword.pct + "%</h3>" +
          "<p><strong>Already in your resume:</strong> " + h.esc(r.keyword.matched.join(", ") || "none of the main keywords") + "</p>" +
          "<p><strong>Missing keywords to consider:</strong> " + h.esc(r.keyword.missing.slice(0, 15).join(", ") || "none — great coverage") + "</p>" +
          "<p class='note'>Only add missing keywords you genuinely have experience with — stuffing words you cannot back up in an interview backfires.</p>";
      } else if (jd.value.trim()) {
        kwHtml = "<p class='note'>Paste a longer job description (at least a few lines) to get a keyword-match percentage.</p>";
      }
      var fixes = r.checks.filter(function (c) { return c.score < c.max; })
        .sort(function (a, b) { return (b.max - b.score) - (a.max - a.score); });
      lastSummary = "Resume score: " + r.total + "/100 (" + band + "), " + r.words + " words." +
        (r.keyword ? " Keyword match: " + r.keyword.pct + "%." : "") +
        (fixes.length ? "\nTop fixes:\n" + fixes.slice(0, 5).map(function (c) { return "- " + c.label + ": " + c.tip; }).join("\n") : "\nAll checks passed.");
      h.show(out, h.statsRow(stats) +
        h.table(["Check", "Score", "What we found", "How to improve"], rows) + kwHtml +
        "<p class='note'><strong>How this works:</strong> fixed rule/keyword checks (contact details, sections, action verbs, numbers, length, bullets, dates, links) — not AI, and not a guarantee of passing any company's screening software, which all differ. " +
        "A high score means the basics are in place; tailoring content to each job still matters most.</p>");
    }
    root.append(
      h.field("Your resume text", resume),
      h.field("Job description (optional, for keyword match)", jd),
      h.actions(
        h.btn("Check my resume", update),
        h.btn("Load sample resume", function () { resume.value = SAMPLE; update(); }, "ghost"),
        h.btn("Clear", function () { resume.value = ""; jd.value = ""; update(); }, "ghost"),
        h.copyBtn(function () {
          if (!lastSummary) throw new Error("Paste a resume first — there is no result to copy yet.");
          return lastSummary;
        }, "Copy summary")
      ),
      out
    );
    [resume, jd].forEach(function (t) { t.addEventListener("input", update); });
    update();
  });
})();
