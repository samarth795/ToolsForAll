/* Home page: search, category filter, favourites, recent. Also wires favourite
   stars + footer category links on tool pages, plus site-wide Command-K
   quick search and the Privacy proof modal (injected on every page). */
(function () {
  "use strict";
  function getFavs() {
    try { return JSON.parse(localStorage.getItem("tfa-favs") || "[]"); } catch (e) { return []; }
  }
  function setFavs(f) {
    try { localStorage.setItem("tfa-favs", JSON.stringify(f)); } catch (e) { /* ignore */ }
  }
  function paintFavs() {
    var favs = getFavs();
    document.querySelectorAll("[data-fav]").forEach(function (b) {
      var on = favs.indexOf(b.getAttribute("data-fav")) !== -1;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-fav]") : null;
    if (b) {
      e.preventDefault(); e.stopPropagation();
      var slug = b.getAttribute("data-fav");
      var favs = getFavs();
      var i = favs.indexOf(slug);
      if (i === -1) favs.push(slug); else favs.splice(i, 1);
      setFavs(favs); paintFavs();
      if (window.__tfaFilter) window.__tfaFilter();
      return;
    }
    var link = e.target.closest ? e.target.closest("[data-cat-link]") : null;
    if (link && document.getElementById("cat-bar")) {
      var cat = link.getAttribute("data-cat-link");
      var chip = document.querySelector('.cat-chip[data-cat="' + cat + '"]');
      if (chip) chip.click();
    }
  });
  paintFavs();

  /* ================= site features (home + every tool page) =================
     home.js is the one script loaded on all pages, and the header/footer
     markup is baked in at build time — so Command-K search and the Privacy
     proof modal are injected here, with their own scoped styles, leaving
     the existing shiny design untouched. */
  (function siteFeatures() {
    var style = document.createElement("style");
    style.textContent =
      ".tfa-kbd{display:inline-flex;align-items:center;gap:2px;font:600 12px/1 inherit;color:var(--muted);" +
      "background:#eef3f7;border:1px solid var(--line);border-bottom-width:2px;border-radius:6px;padding:4px 6px}" +
      ".tfa-cmdk-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;min-width:44px;padding:6px 12px;cursor:pointer;" +
      "font:600 14px inherit;color:var(--ink);background:#fff;border:1.5px solid var(--line);border-radius:999px;" +
      "transition:border-color .15s,box-shadow .15s,transform .12s}" +
      ".tfa-cmdk-btn:hover{border-color:var(--brand);box-shadow:0 4px 14px rgba(11,122,92,.18)}" +
      ".tfa-cmdk-btn:active{transform:scale(.96)}" +
      ".search-box .tfa-kbd{position:absolute;right:16px;top:50%;transform:translateY(-50%);cursor:pointer}" +
      ".search-box input{padding-right:76px}" +
      "@media(max-width:680px){.search-box .tfa-kbd{display:none}.search-box input{padding-right:20px}" +
      ".tfa-cmdk-btn .tfa-cmdk-word,.tfa-cmdk-btn .tfa-kbd{display:none}" +
      ".tfa-foot-link{background:none;border:none;padding:0;cursor:pointer;font:inherit;color:#fff;text-align:left}" +
      ".tfa-foot-link:hover{text-decoration:underline}" +
      ".tfa-overlay{position:fixed;inset:0;background:rgba(10,24,38,.55);z-index:400;display:grid;" +
      "justify-items:center;align-items:start;padding:9vh 16px 16px;opacity:0;transition:opacity .2s}" +
      ".tfa-overlay.open{opacity:1}" +
      ".tfa-panel{background:#fff;border-radius:18px;width:100%;max-width:620px;overflow:hidden;" +
      "box-shadow:0 24px 60px rgba(0,0,0,.3);animation:modal-up .3s cubic-bezier(.2,1.2,.3,1) both}" +
      ".tfa-panel input{width:100%;border:none;outline:none;font:inherit;font-size:17px;padding:18px 20px;" +
      "border-bottom:1px solid var(--line);color:var(--ink);background:#fff}" +
      ".tfa-results{max-height:min(52vh,440px);overflow:auto;padding:8px}" +
      ".tfa-result{display:flex;align-items:center;gap:12px;padding:11px 12px;border-radius:12px;color:var(--ink)}" +
      ".tfa-result:hover{text-decoration:none}" +
      ".tfa-result.active{background:#eaf6f1;box-shadow:inset 0 0 0 1.5px #bfe3d4}" +
      ".tfa-result .tfa-r-name{font-weight:700;font-size:15.5px}" +
      ".tfa-result .tfa-r-desc{color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".tfa-result .tfa-r-cat{margin-left:auto;flex:none;font-size:12px;font-weight:700;color:var(--brand-dark);" +
      "background:#eaf6f1;border-radius:999px;padding:3px 9px}" +
      ".tfa-result .tfa-r-main{min-width:0}" +
      ".tfa-empty{padding:26px 18px;text-align:center;color:var(--muted)}" +
      ".tfa-panel-foot{display:flex;gap:14px;flex-wrap:wrap;padding:10px 16px;border-top:1px solid var(--line);" +
      "color:var(--muted);font-size:12.5px;background:#fbfdff}" +
      ".tfa-privacy{max-width:660px;max-height:86vh;overflow:auto;padding:28px 28px 22px;position:relative;text-align:left}" +
      ".tfa-privacy h2{margin:0 36px 6px 0;font-size:23px}" +
      ".tfa-privacy h3{margin:20px 0 6px;font-size:16px}" +
      ".tfa-privacy p,.tfa-privacy li{color:#33475c;font-size:14.5px}" +
      ".tfa-privacy ul,.tfa-privacy ol{margin:6px 0;padding-left:22px}" +
      ".tfa-privacy li{margin:5px 0}" +
      ".tfa-privacy code{background:#eef3f7;border-radius:5px;padding:1px 5px;font-size:12.5px;word-break:break-all}" +
      "@media(prefers-reduced-motion:reduce){.tfa-panel{animation:none}.tfa-overlay{transition:none}}";
    document.head.appendChild(style);

    var lastFocus = null;
    function rememberFocus() { lastFocus = document.activeElement; }
    function restoreFocus() {
      if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
      lastFocus = null;
    }

    /* ---------- Command-K fuzzy search ---------- */
    var toolsCache = null, toolsPromise = null, overlay = null;
    var results = [], activeIdx = 0;

    function prettify(slug) {
      var ACR = { pdf: "PDF", jpg: "JPG", jpeg: "JPEG", png: "PNG", qr: "QR", ai: "AI",
        gst: "GST", emi: "EMI", bmi: "BMI", cgpa: "CGPA", url: "URL", json: "JSON",
        csv: "CSV", heic: "HEIC", svg: "SVG", ip: "IP", uuid: "UUID", md5: "MD5",
        sha: "SHA", rgb: "RGB", hex: "HEX", kb: "KB", mb: "MB", ocr: "OCR", "3d": "3D" };
      return slug.split("-").map(function (w) {
        return ACR[w] || (w.charAt(0).toUpperCase() + w.slice(1));
      }).join(" ");
    }
    function toolsFromDom() {
      var seen = {}, list = [];
      document.querySelectorAll(".cat-section .tool-card[data-slug]").forEach(function (card) {
        var slug = card.getAttribute("data-slug");
        if (!slug || seen[slug]) return;
        seen[slug] = 1;
        var link = card.querySelector("h3 a"), desc = card.querySelector("p");
        list.push({
          slug: slug,
          name: link ? link.textContent.trim() : prettify(slug),
          cat: card.getAttribute("data-cat") || "",
          desc: desc ? desc.textContent.trim() : "",
          search: card.getAttribute("data-search") || ""
        });
      });
      return list;
    }
    function loadTools() {
      if (toolsCache) return Promise.resolve(toolsCache);
      if (toolsPromise) return toolsPromise;
      var fromDom = toolsFromDom();
      if (fromDom.length > 20) { /* home page: registry data is already here */
        toolsCache = fromDom;
        try { sessionStorage.setItem("tfa-cmdk-tools", JSON.stringify(fromDom)); } catch (e) { /* ignore */ }
        return Promise.resolve(toolsCache);
      }
      try {
        var cached = JSON.parse(sessionStorage.getItem("tfa-cmdk-tools") || "null");
        if (cached && cached.length > 20) { toolsCache = cached; return Promise.resolve(toolsCache); }
      } catch (e) { /* ignore */ }
      /* Tool pages: no registry JSON is emitted by the build, so read the
         sitemap (same site) and prettify the slugs. Cached per session. */
      toolsPromise = fetch("/sitemap.xml").then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.text();
      }).then(function (xml) {
        var seen = {}, list = [], m, re = /\/tools\/([a-z0-9-]+)\//g;
        while ((m = re.exec(xml)) !== null) {
          if (seen[m[1]]) continue;
          seen[m[1]] = 1;
          list.push({ slug: m[1], name: prettify(m[1]), cat: "", desc: "", search: "" });
        }
        if (!list.length) throw new Error("No tools found");
        toolsCache = list;
        try { sessionStorage.setItem("tfa-cmdk-tools", JSON.stringify(list)); } catch (e) { /* ignore */ }
        return list;
      }).catch(function (e) { toolsPromise = null; throw e; });
      return toolsPromise;
    }

    function fuzzyScore(hay, q) { /* subsequence match; tighter = better */
      var hi = 0, score = 0, streak = 0;
      for (var qi = 0; qi < q.length; qi++) {
        var found = -1;
        while (hi < hay.length) {
          if (hay[hi] === q[qi]) { found = hi; hi++; break; }
          hi++;
        }
        if (found === -1) return -1;
        streak = (qi > 0 && found === fuzzyScore._prev + 1) ? streak + 1 : 0;
        score += 10 + streak * 6 - (found === 0 || hay[found - 1] === " " ? -8 : 0);
        fuzzyScore._prev = found;
      }
      return score;
    }
    function searchTools(q) {
      q = q.trim().toLowerCase();
      if (!q) return toolsCache.slice(0, 12);
      var tokens = q.split(/\s+/);
      var scored = [];
      toolsCache.forEach(function (t) {
        var name = t.name.toLowerCase(), slug = t.slug.replace(/-/g, " ");
        var hay = (t.search || (name + " " + slug + " " + t.cat + " " + t.desc)).toLowerCase();
        var score = 0, ok = true;
        tokens.forEach(function (tok) {
          if (!ok) return;
          if (name.indexOf(tok) === 0) score += 120;
          else if (name.indexOf(tok) !== -1) score += 90;
          else if (slug.indexOf(tok) !== -1) score += 70;
          else if (hay.indexOf(tok) !== -1) score += 40;
          else {
            var f = Math.max(fuzzyScore(name, tok), fuzzyScore(slug, tok));
            if (f < 0) { ok = false; return; }
            score += f;
          }
        });
        if (ok) scored.push({ t: t, score: score - name.length * 0.1 });
      });
      scored.sort(function (a, b) { return b.score - a.score; });
      return scored.slice(0, 30).map(function (s) { return s.t; });
    }

    function renderResults(listEl, statusEl) {
      listEl.innerHTML = "";
      if (!results.length) {
        var empty = document.createElement("div");
        empty.className = "tfa-empty";
        empty.textContent = "No tools match. Try “pdf”, “image”, “qr” or “calculator”.";
        listEl.appendChild(empty);
        return;
      }
      results.forEach(function (t, i) {
        var a = document.createElement("a");
        a.className = "tfa-result" + (i === activeIdx ? " active" : "");
        a.href = "/tools/" + t.slug + "/";
        a.setAttribute("role", "option");
        a.setAttribute("aria-selected", i === activeIdx ? "true" : "false");
        var main = document.createElement("span");
        main.className = "tfa-r-main";
        var name = document.createElement("div");
        name.className = "tfa-r-name";
        name.textContent = t.name;
        main.appendChild(name);
        if (t.desc) {
          var desc = document.createElement("div");
          desc.className = "tfa-r-desc";
          desc.textContent = t.desc;
          main.appendChild(desc);
        }
        a.appendChild(main);
        if (t.cat) {
          var cat = document.createElement("span");
          cat.className = "tfa-r-cat";
          cat.textContent = t.cat;
          a.appendChild(cat);
        }
        a.addEventListener("mouseenter", function () {
          if (activeIdx !== i) { activeIdx = i; renderResults(listEl, statusEl); }
        });
        listEl.appendChild(a);
      });
      var active = listEl.children[activeIdx];
      if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest" });
      if (statusEl) statusEl.textContent = results.length + " result" + (results.length === 1 ? "" : "s");
    }

    function closeCmdK() {
      if (!overlay) return;
      overlay.remove();
      overlay = null;
      document.body.style.overflow = "";
      restoreFocus();
    }
    function openCmdK() {
      if (overlay) { closeCmdK(); return; }
      rememberFocus();
      overlay = document.createElement("div");
      overlay.className = "tfa-overlay";
      var panel = document.createElement("div");
      panel.className = "tfa-panel";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "true");
      panel.setAttribute("aria-label", "Search all tools");
      var input = document.createElement("input");
      input.type = "search";
      input.placeholder = "Search all tools… try “compress pdf”";
      input.setAttribute("aria-label", "Search all tools");
      input.autocomplete = "off";
      var listEl = document.createElement("div");
      listEl.className = "tfa-results";
      listEl.setAttribute("role", "listbox");
      var foot = document.createElement("div");
      foot.className = "tfa-panel-foot";
      foot.innerHTML = "<span><span class='tfa-kbd'>↑</span> <span class='tfa-kbd'>↓</span> navigate</span>" +
        "<span><span class='tfa-kbd'>Enter</span> open</span>" +
        "<span><span class='tfa-kbd'>Esc</span> close</span>" +
        "<span class='tfa-status' aria-live='polite'></span>";
      panel.appendChild(input);
      panel.appendChild(listEl);
      panel.appendChild(foot);
      overlay.appendChild(panel);
      document.body.appendChild(overlay);
      document.body.style.overflow = "hidden";
      requestAnimationFrame(function () { if (overlay) overlay.classList.add("open"); });
      var statusEl = foot.querySelector(".tfa-status");
      listEl.innerHTML = "<div class='tfa-empty'>Loading tools…</div>";
      input.focus();

      function refresh() {
        if (!toolsCache) return;
        results = searchTools(input.value);
        activeIdx = 0;
        renderResults(listEl, statusEl);
      }
      loadTools().then(function () { if (overlay) refresh(); }).catch(function () {
        if (!overlay) return;
        listEl.innerHTML = "";
        var err = document.createElement("div");
        err.className = "tfa-empty";
        err.textContent = "Could not load the tool list. ";
        var home = document.createElement("a");
        home.href = "/#tools";
        home.textContent = "Browse all tools on the home page →";
        err.appendChild(home);
        listEl.appendChild(err);
      });
      input.addEventListener("input", refresh);
      input.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          if (!results.length) return;
          activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
          renderResults(listEl, statusEl);
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (results[activeIdx]) location.href = "/tools/" + results[activeIdx].slug + "/";
        } else if (e.key === "Tab") {
          e.preventDefault(); /* keep focus in the search box */
        }
      });
      overlay.addEventListener("click", function (e) { if (e.target === overlay) closeCmdK(); });
    }
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        openCmdK();
      } else if (e.key === "Escape" && overlay) {
        closeCmdK();
      }
    });

    /* ⌘K hints: header button (all pages) + home search box */
    var nav = document.querySelector("nav.main");
    if (nav) {
      var cmdBtn = document.createElement("button");
      cmdBtn.type = "button";
      cmdBtn.className = "tfa-cmdk-btn";
      cmdBtn.setAttribute("aria-label", "Search all tools (Control or Command K)");
      cmdBtn.innerHTML = "🔍 <span class='tfa-cmdk-word'>Search</span> <span class='tfa-kbd'>⌘K</span>";
      cmdBtn.addEventListener("click", openCmdK);
      nav.appendChild(cmdBtn);
    }
    var searchBox = document.querySelector(".search-box");
    if (searchBox) {
      var hint = document.createElement("button");
      hint.type = "button";
      hint.className = "tfa-kbd";
      hint.textContent = "⌘K";
      hint.title = "Quick search (Ctrl/⌘ + K)";
      hint.setAttribute("aria-label", "Quick search (Control or Command K)");
      hint.addEventListener("click", openCmdK);
      searchBox.appendChild(hint);
    }

    /* ---------- Privacy proof ---------- */
    var privacyOverlay = null;
    function closePrivacy() {
      if (!privacyOverlay) return;
      privacyOverlay.remove();
      privacyOverlay = null;
      document.body.style.overflow = "";
      restoreFocus();
    }
    function openPrivacy() {
      if (privacyOverlay) return;
      rememberFocus();
      privacyOverlay = document.createElement("div");
      privacyOverlay.className = "tfa-overlay";
      privacyOverlay.style.alignItems = "center";
      privacyOverlay.style.paddingTop = "16px";
      privacyOverlay.innerHTML =
        "<div class='tfa-panel tfa-privacy' role='dialog' aria-modal='true' aria-label='Privacy proof'>" +
        "<button class='modal-close' type='button' aria-label='Close'>✕</button>" +
        "<h2>🔒 Privacy proof</h2>" +
        "<p><strong>Your files, text and camera video are processed in your browser, on your device.</strong> " +
        "There is no upload endpoint for tool files — nothing you drop into a tool is sent to a server. " +
        "Don't take our word for it: the full list of network calls this site can make is below, " +
        "with how to check each one yourself.</p>" +
        "<h3>Every network call this site can make</h3><ul>" +
        "<li><strong>This site itself</strong> (<code>toolsforall.pages.dev</code>, hosted on Cloudflare Pages) — " +
        "the page, styles and tool code. Serving a page is all it does with tool files: it never receives them.</li>" +
        "<li><strong>Page-view counts</strong> — Cloudflare Web Analytics (<code>static.cloudflareinsights.com</code>) " +
        "counts how many people visit each page, with no cookies. It receives page-view information only — " +
        "never your files, text or camera video. Counts are private to the site owner and are never shown publicly.</li>" +
        "<li><strong>Code &amp; model downloads, on demand</strong> — some tools download a library or an on-device " +
        "AI model the first time you open them (pinned versions from <code>cdn.jsdelivr.net</code>, and hand/face/pose " +
        "models from <code>storage.googleapis.com</code>). These downloads run locally afterwards; your files and " +
        "camera video are processed by that code on your device, not sent to the CDN. Like any website, the CDN " +
        "does see your IP address and which file was requested.</li>" +
        "<li><strong>Two labelled exceptions</strong> — the Dictionary tool sends the single word you look up to " +
        "<code>dictionaryapi.dev</code>, and the Currency Converter fetches exchange rates from " +
        "<code>api.frankfurter.dev</code> (your amounts are converted locally and are not sent). " +
        "Both tools say so on their page.</li>" +
        "<li><strong>Coffee &amp; feedback, only if you use them</strong> — buying a coffee requests a QR code for " +
        "the amount you chose (<code>/api/coffee-qr</code>); the payment ID stays server-side and is never in the " +
        "page. Feedback sends only the name/message you type, and only when you press Send " +
        "(<code>/api/feedback</code>, forwarded to the owner's inbox).</li>" +
        "<li><strong>Quick search (⌘K)</strong> — on tool pages it fetches this site's own " +
        "<code>/sitemap.xml</code> to list tool names, cached for your session.</li>" +
        "<li><strong>On your device only</strong> — favourites, recently-used tools and the search cache are kept " +
        "in your browser's local/session storage. Clearing site data removes them.</li></ul>" +
        "<h3>Verify it yourself (2 minutes)</h3><ol>" +
        "<li>Open your browser's DevTools (<span class='tfa-kbd'>F12</span>, or right-click → Inspect) and go to the <strong>Network</strong> tab.</li>" +
        "<li>Clear the list, then use any tool with a real file — compress a PDF, remove photo metadata, draw on Air Canvas.</li>" +
        "<li>You'll see the page/assets, maybe a one-time library or model download, and the analytics beacon. " +
        "You will <strong>not</strong> see any request uploading your file — there is nowhere for it to go.</li>" +
        "<li>Extra proof: after a tool has loaded once, switch your device to aeroplane mode and use it again. " +
        "Most tools keep working fully offline, which is only possible because everything happens locally. " +
        "(Dictionary and currency rates need the internet, as labelled.)</li></ol>" +
        "<p>Honest limits: this describes what the site's own code does. Your browser, extensions, network " +
        "provider and the CDNs above can still see that you visited — as with any website. If you ever spot a " +
        "request that doesn't match this list, please send feedback and it will be investigated.</p>" +
        "</div>";
      document.body.appendChild(privacyOverlay);
      document.body.style.overflow = "hidden";
      requestAnimationFrame(function () { if (privacyOverlay) privacyOverlay.classList.add("open"); });
      privacyOverlay.querySelector(".modal-close").addEventListener("click", closePrivacy);
      privacyOverlay.addEventListener("click", function (e) {
        if (e.target === privacyOverlay) closePrivacy();
      });
      var closeBtn = privacyOverlay.querySelector(".modal-close");
      if (closeBtn) closeBtn.focus();
    }
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && privacyOverlay) closePrivacy();
    });

    /* Footer links: About list + bottom bar (footer markup is build-time,
       so the links are added here on every page). */
    var footer = document.querySelector("footer.site");
    if (footer) {
      function privacyLink() {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "tfa-foot-link";
        b.textContent = "🔒 Privacy proof — verify it yourself";
        b.addEventListener("click", openPrivacy);
        return b;
      }
      var aboutList = footer.querySelectorAll(".foot-grid ul");
      if (aboutList.length) {
        var li = document.createElement("li");
        li.appendChild(privacyLink());
        aboutList[aboutList.length - 1].appendChild(li);
      }
      var bottom = footer.querySelector(".foot-bottom");
      if (bottom) {
        var span = document.createElement("span");
        span.appendChild(privacyLink());
        bottom.appendChild(span);
      }
    }
  })();

  /* ================= accessibility fixes (UI/UX audit 2026-12-17) =========
     home.js runs on every page after the tool UI renders, so the shared
     fixes live here instead of in each tool module. */
  (function a11yFixes() {
    /* Skip link: first tab stop jumps past the header (home has ~870
       focusable elements). */
    var main = document.querySelector("main");
    if (main) {
      if (!main.id) main.id = "main-content";
      main.setAttribute("tabindex", "-1");
      var skip = document.createElement("a");
      skip.className = "tfa-skip";
      skip.href = "#" + main.id;
      skip.textContent = "Skip to content";
      document.body.insertBefore(skip, document.body.firstChild);
    }

    /* Toast live region: pre-create #toast so screen readers announce
       "Copied" / errors (core.js reuses the element by id). */
    if (!document.getElementById("toast")) {
      var toast = document.createElement("div");
      toast.id = "toast";
      toast.setAttribute("role", "status");
      toast.setAttribute("aria-live", "polite");
      document.body.appendChild(toast);
    }

    /* Tool field labels are rendered as siblings of their control with no
       for/id, so they were visual-only. Associate them (and hints), now
       and whenever a tool re-renders its panel. */
    var fieldSeq = 0;
    function associateLabels(root) {
      (root || document).querySelectorAll(".field").forEach(function (field) {
        var label = field.querySelector(":scope > label");
        var control = field.querySelector("input,select,textarea");
        if (!label || !control || label.htmlFor || label.contains(control)) return;
        if (!control.id) {
          do { fieldSeq++; control.id = "tfa-field-" + fieldSeq; }
          while (document.querySelectorAll("#" + control.id).length > 1);
        }
        label.htmlFor = control.id;
        var hint = field.querySelector(":scope > .hint");
        if (hint && !control.getAttribute("aria-describedby")) {
          if (!hint.id) hint.id = control.id + "-hint";
          control.setAttribute("aria-describedby", hint.id);
        }
      });
    }
    associateLabels(document);
    var toolRoot = document.getElementById("tool-root");
    if (toolRoot && window.MutationObserver) {
      var labelTimer = null;
      new MutationObserver(function () {
        clearTimeout(labelTimer);
        labelTimer = setTimeout(function () { associateLabels(toolRoot); }, 60);
      }).observe(toolRoot, { childList: true, subtree: true });
    }

    /* Coffee / feedback modals (.modal-overlay) declared aria-modal but
       never took or trapped focus: Tab walked the page behind them and
       focus was lost on close. Trap Tab inside, move focus in on open,
       restore it to the trigger on close, and expose state that was
       visual-only (selected coffee amount, feedback status). */
    var modalTrigger = null;
    function focusables(overlay) {
      return Array.prototype.filter.call(
        overlay.querySelectorAll("a[href],button:not([disabled]),input,select,textarea,[tabindex]"),
        function (e) {
          var r = e.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && e.tabIndex >= 0;
        });
    }
    function syncCoffeeAmounts(overlay) {
      overlay.querySelectorAll(".coffee-amt").forEach(function (b) {
        b.setAttribute("aria-pressed",
          b.classList.contains("selected") ? "true" : "false");
      });
    }
    function onModalAdded(overlay) {
      if (document.activeElement && !overlay.contains(document.activeElement)) {
        modalTrigger = document.activeElement;
      }
      var status = overlay.querySelector("#fb-status");
      if (status) {
        status.setAttribute("role", "status");
        status.setAttribute("aria-live", "polite");
        var msg = overlay.querySelector("#fb-msg");
        if (msg) msg.setAttribute("aria-describedby", "fb-status");
      }
      syncCoffeeAmounts(overlay);
      overlay.addEventListener("click", function () {
        setTimeout(function () { syncCoffeeAmounts(overlay); }, 0);
      });
      /* Feedback focuses its textarea itself; coffee needs focus moved in. */
      if (!overlay.querySelector("#fb-msg")) {
        setTimeout(function () {
          if (!document.body.contains(overlay)) return;
          if (overlay.contains(document.activeElement)) return;
          var items = focusables(overlay);
          if (items.length) items[0].focus();
        }, 60);
      }
    }
    if (window.MutationObserver) {
      new MutationObserver(function (records) {
        records.forEach(function (rec) {
          rec.addedNodes.forEach(function (n) {
            if (n.nodeType === 1 && n.classList && n.classList.contains("modal-overlay")) {
              onModalAdded(n);
            }
          });
          rec.removedNodes.forEach(function (n) {
            if (n.nodeType === 1 && n.classList && n.classList.contains("modal-overlay")) {
              if (modalTrigger && document.body.contains(modalTrigger) &&
                  (!document.activeElement || document.activeElement === document.body ||
                   n.contains(document.activeElement))) {
                modalTrigger.focus();
              }
              modalTrigger = null;
            }
          });
        });
      }).observe(document.body, { childList: true });
    }
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Tab") return;
      var overlay = document.querySelector(".modal-overlay");
      if (!overlay) return;
      var items = focusables(overlay);
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (!overlay.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }, true);
  })();


  /* ================= growth features (PWA + Hindi UI + share) =============
     home.js loads on every page, so service-worker registration, the
     install prompt, the EN/हिन्दी toggle and the tool-page share button
     all live here. Design tokens match the existing shiny look. */
  (function growthFeatures() {
    var style = document.createElement("style");
    style.textContent =
      ".tfa-nav-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;" +
      "padding:6px 13px;cursor:pointer;font:600 14px inherit;color:var(--ink);background:#fff;" +
      "border:1.5px solid var(--line);border-radius:999px;transition:border-color .15s,box-shadow .15s,transform .12s}" +
      ".tfa-nav-btn:hover{border-color:var(--brand);box-shadow:0 4px 14px rgba(11,122,92,.18)}" +
      ".tfa-nav-btn:active{transform:scale(.96)}" +
      ".tfa-nav-btn:focus-visible,.tfa-share-btn:focus-visible{outline:3px solid var(--brand);outline-offset:2px}" +
      ".tfa-install-btn{background:var(--brand);border-color:var(--brand);color:#fff}" +
      ".tfa-share-btn{display:inline-flex;align-items:center;gap:7px;min-height:44px;margin-top:12px;" +
      "padding:8px 16px;cursor:pointer;font:650 14.5px inherit;color:var(--brand-dark);background:#eaf6f1;" +
      "border:1.5px solid #bfe3d4;border-radius:999px;transition:border-color .15s,transform .12s}" +
      ".tfa-share-btn:hover{border-color:var(--brand)}" +
      ".tfa-share-btn:active{transform:scale(.96)}" +
      "@media(max-width:680px){nav.main{gap:7px}.tfa-install-btn .tfa-install-word{display:none}" +
      "nav.main a[href^='mailto:'],nav.main a[href='/#tools']{display:none}" +
      ".tfa-nav-btn{padding:6px 10px}}" +
      "@media(prefers-reduced-motion:reduce){.tfa-nav-btn,.tfa-share-btn{transition:none}}";
    document.head.appendChild(style);
    var nav = document.querySelector("nav.main");

    /* ---------- PWA: service worker + install prompt ---------- */
    if ("serviceWorker" in navigator &&
        (location.protocol === "https:" || location.hostname === "localhost" ||
         location.hostname === "127.0.0.1")) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(function () {
          /* offline support is a bonus; never break the page for it */
        });
      });
    }
    var deferredInstall = null, installBtn = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredInstall = e;
      if (installBtn) { installBtn.hidden = false; return; }
      installBtn = document.createElement("button");
      installBtn.type = "button";
      installBtn.className = "tfa-nav-btn tfa-install-btn";
      installBtn.setAttribute("aria-label", "Install ToolsForAll app");
      installBtn.innerHTML = "📲 <span class='tfa-install-word'>Install app</span>";
      installBtn.addEventListener("click", function () {
        if (!deferredInstall) return;
        var promptEvent = deferredInstall;
        deferredInstall = null;
        promptEvent.prompt();
        if (promptEvent.userChoice) {
          promptEvent.userChoice.then(function () {
            if (installBtn) installBtn.hidden = true;
          }).catch(function () { /* ignore */ });
        }
      });
      if (nav) nav.appendChild(installBtn);
      else {
        var foot = document.querySelector("footer.site .foot-bottom");
        if (foot) foot.appendChild(installBtn);
      }
    });
    window.addEventListener("appinstalled", function () {
      deferredInstall = null;
      if (installBtn) installBtn.hidden = true;
    });

    /* ---------- Hindi UI basics (hero / search / categories) ----------
       Only chrome text is translated. Tool names, data-search and
       data-cat are never touched, so search, category filter and
       favourites keep working identically in both languages. */
    var HI_CATS = {
      "PDF": "PDF", "Image": "इमेज", "Metadata & Privacy": "मेटाडेटा और प्राइवेसी",
      "Text": "टेक्स्ट", "Developer": "डेवलपर", "Excel & Data": "Excel और डेटा",
      "Office & Business": "ऑफ़िस और बिज़नेस", "Calculators": "कैलकुलेटर",
      "Generators": "जनरेटर", "Daily & Fun": "रोज़मर्रा और मज़ा",
      "Social Media": "सोशल मीडिया", "Video & Audio": "वीडियो और ऑडियो",
      "File Tools": "फ़ाइल टूल्स"
    };
    var HI = {
      heroSub: "PDF कन्वर्टर, इमेज टूल्स, मेटाडेटा रिमूवर, रिज़्यूमे और इनवॉइस मेकर, कैलकुलेटर और बहुत कुछ — छात्रों, ऑफ़िस, बिज़नेस और रोज़मर्रा की ज़िंदगी के लिए।",
      recent: "हाल में इस्तेमाल किए गए", recentSub: "अपने पिछले टूल्स पर तुरंत वापस जाएँ।",
      startHere: "⭐ यहाँ से शुरू करें", startHereSub: "चुने हुए रोज़मर्रा के टूल्स — शुरुआत के लिए बढ़िया जगह।",
      guides: "📚 गाइड", guidesSub: "परीक्षा फोटो, WhatsApp वीडियो और रोज़ की परेशानियों के लिए स्टेप-बाय-स्टेप मदद।"
    };
    var HI_NAV = { "All tools": "सभी टूल्स", "Start here": "यहाँ से शुरू करें",
      "Guides": "गाइड", "Feedback": "फ़ीडबैक" };
    var HI_TRUST = ["🔒 फ़ाइलें आपके ब्राउज़र से बाहर नहीं जातीं", "🆓 100% मुफ़्त",
      "🚫 साइन-अप नहीं", "📱 मोबाइल पर भी चलता है"];
    function remember(el, key, value) {
      if (el && el.dataset[key] === undefined) el.dataset[key] = value;
    }
    function applyLang(lang) {
      var hi = lang === "hi";
      document.documentElement.lang = hi ? "hi" : "en";
      try { localStorage.setItem("tfa-lang", hi ? "hi" : "en"); } catch (e) { /* ignore */ }
      /* hero heading (keeps the live tool count) */
      var h1 = document.querySelector(".hero h1");
      if (h1) {
        remember(h1, "enHtml", h1.innerHTML);
        var count = parseInt(h1.getAttribute("data-tool-count") || "", 10);
        if (hi && count) h1.innerHTML = count + " मुफ़्त टूल्स, <em>सबके लिए</em>";
        else if (!hi) h1.innerHTML = h1.dataset.enHtml;
      }
      document.querySelectorAll("[data-i18n]").forEach(function (el) {
        remember(el, "enText", el.textContent);
        var key = el.getAttribute("data-i18n");
        el.textContent = hi && HI[key] ? HI[key] : el.dataset.enText;
      });
      var searchInput = document.getElementById("search");
      if (searchInput) {
        remember(searchInput, "enPh", searchInput.placeholder);
        var n = parseInt(searchInput.getAttribute("data-tool-count") || "", 10);
        searchInput.placeholder = hi && n
          ? n + " टूल्स खोजें… जैसे “compress pdf”" : searchInput.dataset.enPh;
        searchInput.setAttribute("aria-label", hi ? "टूल्स खोजें" : "Search tools");
      }
      document.querySelectorAll(".trust span").forEach(function (el, i) {
        remember(el, "enText", el.textContent);
        el.textContent = hi && HI_TRUST[i] ? HI_TRUST[i] : el.dataset.enText;
      });
      document.querySelectorAll("nav.main a").forEach(function (a) {
        remember(a, "enText", a.textContent.trim());
        a.textContent = hi && HI_NAV[a.dataset.enText] ? HI_NAV[a.dataset.enText] : a.dataset.enText;
      });
      /* category chips: label only — data-cat (filter key) is untouched */
      document.querySelectorAll(".cat-chip").forEach(function (chip) {
        remember(chip, "enText", chip.textContent);
        if (!hi) { chip.textContent = chip.dataset.enText; return; }
        var cat = chip.getAttribute("data-cat");
        var m = chip.dataset.enText.match(/\((\d+)\)\s*$/);
        var suffix = m ? " (" + m[1] + ")" : "";
        if (cat === "All") chip.textContent = "सभी टूल्स" + suffix;
        else if (cat === "__fav") chip.textContent = "★ पसंदीदा";
        else if (HI_CATS[cat]) chip.textContent = HI_CATS[cat] + suffix;
      });
      /* category section headings */
      document.querySelectorAll(".cat-section").forEach(function (sec) {
        var cat = sec.getAttribute("data-cat-section");
        var h2 = sec.querySelector("h2"), sub = sec.querySelector(".sub");
        if (h2) {
          remember(h2, "enText", h2.textContent);
          h2.textContent = hi && HI_CATS[cat] ? HI_CATS[cat] + " टूल्स" : h2.dataset.enText;
        }
        if (sub) {
          remember(sub, "enText", sub.textContent);
          var m = sub.dataset.enText.match(/^(\d+)/);
          sub.textContent = hi && HI_CATS[cat] && m
            ? m[1] + " मुफ़्त " + HI_CATS[cat] + " टूल्स, आपके ब्राउज़र में चलते हैं।"
            : sub.dataset.enText;
        }
      });
      if (langBtn) {
        langBtn.textContent = hi ? "EN" : "हिन्दी";
        langBtn.setAttribute("aria-pressed", hi ? "true" : "false");
        langBtn.setAttribute("aria-label",
          hi ? "Switch language to English" : "भाषा हिन्दी में बदलें (Switch to Hindi)");
        langBtn.lang = hi ? "en" : "hi";
      }
    }
    var langBtn = null;
    if (nav) {
      langBtn = document.createElement("button");
      langBtn.type = "button";
      langBtn.className = "tfa-nav-btn tfa-lang-btn";
      langBtn.addEventListener("click", function () {
        applyLang(document.documentElement.lang === "hi" ? "en" : "hi");
      });
      nav.appendChild(langBtn);
    }
    var savedLang = "en";
    try { savedLang = localStorage.getItem("tfa-lang") || "en"; } catch (e) { /* ignore */ }
    applyLang(savedLang === "hi" ? "hi" : "en");

    /* ---------- share button on tool pages ---------- */
    var toolHead = document.querySelector(".tool-head");
    if (toolHead && location.pathname.indexOf("/tools/") === 0) {
      var shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "tfa-share-btn";
      shareBtn.textContent = "🔗 Share this tool";
      shareBtn.setAttribute("aria-label", "Share this tool or copy its link");
      var resetTimer = null;
      function copied() {
        shareBtn.textContent = "✅ Link copied";
        clearTimeout(resetTimer);
        resetTimer = setTimeout(function () { shareBtn.textContent = "🔗 Share this tool"; }, 2200);
      }
      function copyLink() {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(location.href).then(copied, function () { legacyCopy(); });
        } else legacyCopy();
      }
      function legacyCopy() {
        var ta = document.createElement("textarea");
        ta.value = location.href;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); copied(); }
        catch (e) { shareBtn.textContent = location.href; }
        ta.remove();
      }
      shareBtn.addEventListener("click", function () {
        var h1 = toolHead.querySelector("h1");
        var title = h1 ? h1.textContent.trim() + " — ToolsForAll" : document.title;
        if (navigator.share) {
          navigator.share({ title: title, text: title, url: location.href })
            .catch(function (e) {
              if (e && e.name === "AbortError") return; /* user closed sheet */
              copyLink();
            });
        } else copyLink();
      });
      (toolHead.querySelector("div:last-child") || toolHead).appendChild(shareBtn);
    }
  })();

  var search = document.getElementById("search");
  var catBar = document.getElementById("cat-bar");
  if (!search || !catBar) return; // tool page

  var activeCat = "All";
  var sections = Array.prototype.slice.call(document.querySelectorAll(".cat-section"));
  var popularSection = document.getElementById("popular");
  var noResults = document.getElementById("no-results");

  // recent tools
  try {
    var recent = JSON.parse(localStorage.getItem("tfa-recent") || "[]");
    var grid = document.getElementById("recent-grid");
    var seen = {};
    recent.forEach(function (slug) {
      if (seen[slug]) return; seen[slug] = 1;
      var card = document.querySelector('.cat-section .tool-card[data-slug="' + slug + '"]');
      if (card && grid.children.length < 4) grid.appendChild(card.cloneNode(true));
    });
    if (grid.children.length) document.getElementById("recent-block").hidden = false;
    paintFavs();
  } catch (e) { /* ignore */ }

  function matches(card, q) {
    if (activeCat === "__fav") {
      if (getFavs().indexOf(card.getAttribute("data-slug")) === -1) return false;
    } else if (activeCat !== "All" && card.getAttribute("data-cat") !== activeCat) return false;
    if (!q) return true;
    var hay = card.getAttribute("data-search") || "";
    return q.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }
  function filter() {
    var q = search.value.trim().toLowerCase();
    var filtering = q !== "" || activeCat !== "All";
    var visible = 0;
    sections.forEach(function (sec) {
      var any = false;
      sec.querySelectorAll(".tool-card").forEach(function (card) {
        var show = matches(card, q);
        card.style.display = show ? "" : "none";
        if (show) { any = true; visible++; }
      });
      sec.style.display = any ? "" : "none";
    });
    if (popularSection) popularSection.style.display = filtering ? "none" : "";
    var gb = document.getElementById("guides-block");
    if (gb) gb.style.display = filtering ? "none" : "";
    var rb = document.getElementById("recent-block");
    if (rb && filtering) rb.style.display = "none";
    else if (rb) rb.style.display = "";
    noResults.hidden = visible !== 0;
  }
  window.__tfaFilter = filter;
  search.addEventListener("input", filter);
  catBar.addEventListener("click", function (e) {
    var chip = e.target.closest(".cat-chip");
    if (!chip) return;
    catBar.querySelectorAll(".cat-chip").forEach(function (c) { c.classList.remove("active"); });
    chip.classList.add("active");
    activeCat = chip.getAttribute("data-cat");
    filter();
  });
})();
