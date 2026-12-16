/* Home page: search, category filter, favourites, recent. Also wires favourite
   stars + footer category links on tool pages. */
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
