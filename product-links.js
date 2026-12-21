/* OtakuOriginals: clicking a product on the home page opens its own page (/products/...) instead of a popup.
   If a product has no page yet, the normal popup still opens. The list of pages comes from /products/index.json,
   which the SEO builder writes automatically. */
(function () {
  "use strict";
  var grid = document.getElementById("productGrid");
  if (!grid) return;
  var map = {};                                           // id -> built page. A product without one opens the instant page (/product.html?id=)
  function urlFor(id) { return map[id] || ("/product.html?id=" + encodeURIComponent(id)); }

  function decorate() {                                   // make product names real links (right-click / open in new tab works)
    var cards = grid.querySelectorAll(".card[data-id]");
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i], u = urlFor(card.getAttribute("data-id"));
      if (!u || card.getAttribute("data-linked")) continue;
      card.setAttribute("data-linked", "1");
      var h = card.querySelector(".card-name");
      if (h && !h.querySelector("a")) { var a = document.createElement("a"); a.href = u; a.innerHTML = h.innerHTML; h.innerHTML = ""; h.appendChild(a); }
    }
  }
  function go(e, card) {
    var u = card && card.getAttribute("data-id") && urlFor(card.getAttribute("data-id"));
    if (!u) return false;
    e.preventDefault(); e.stopImmediatePropagation(); location.href = u; return true;
  }

  grid.addEventListener("click", function (e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    var t = e.target;
    if (t.closest("button, input, select, textarea, label")) return;               // Add to cart, heart, notify, "see it in your space"
    var link = t.closest("a[href]"); if (link && !link.closest(".card-name")) return;
    go(e, t.closest(".card[data-id]"));
  }, true);
  grid.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" || !e.target.classList || !e.target.classList.contains("card")) return;
    go(e, e.target);
  }, true);

  /* Buttons on a product page send people here: /?add=ID (add to cart), &buy=1 (open the cart), ?cart=1, ?review=ID */
  (function fromProductPage() {
    var q = new URLSearchParams(location.search), add = q.get("add"), review = q.get("review");
    if (!add && !review && !q.get("cart")) return;
    try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) { /* ignore */ }
    function waitFor(fn, done, tries) { var n = 0, t = setInterval(function () { var r = fn(); if (r || ++n > (tries || 60)) { clearInterval(t); if (r) done(r); } }, 250); }
    function openCart() { var b = document.getElementById("cartBtn"); if (b) b.click(); }
    if (q.get("cart")) waitFor(function () { return document.getElementById("cartBtn"); }, openCart, 40);
    if (add) waitFor(function () { return grid.querySelector('[data-add="' + add + '"]'); }, function (btn) { var n = Math.max(1, Math.min(10, parseInt(q.get("qty"), 10) || 1)); for (var k = 0; k < n; k++) btn.click(); if (q.get("buy")) setTimeout(openCart, 300); });
    if (review) waitFor(function () { return document.getElementById("openReview"); }, function (btn) {
      var card = grid.querySelector('.card[data-id="' + review + '"] .card-name'), name = card ? card.textContent.trim() : "";
      btn.click();
      setTimeout(function () { var sel = document.getElementById("reviewProduct"); if (sel && name) for (var i = 0; i < sel.options.length; i++) if (sel.options[i].text === name) { sel.selectedIndex = i; break; } }, 600);
    });
  })();

  fetch("/products/index.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { if (j && typeof j === "object") map = j; })
    .catch(function () { /* no built pages yet: the instant page is used */ })
    .then(function () { decorate(); new MutationObserver(decorate).observe(grid, { childList: true }); });
})();
