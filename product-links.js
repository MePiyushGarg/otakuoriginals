/* OtakuOriginals: clicking a product on the home page opens its own page (/products/...) instead of a popup.
   If a product has no page yet, the normal popup still opens. The list of pages comes from /products/index.json,
   which the SEO builder writes automatically. */
(function () {
  "use strict";
  var grid = document.getElementById("productGrid");
  if (!grid) return;
  var map = null;

  function decorate() {                                   // make product names real links (right-click / open in new tab works)
    if (!map) return;
    var cards = grid.querySelectorAll(".card[data-id]");
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i], u = map[card.getAttribute("data-id")];
      if (!u || card.getAttribute("data-linked")) continue;
      card.setAttribute("data-linked", "1");
      var h = card.querySelector(".card-name");
      if (h && !h.querySelector("a")) { var a = document.createElement("a"); a.href = u; a.innerHTML = h.innerHTML; h.innerHTML = ""; h.appendChild(a); }
    }
  }
  function go(e, card) {
    var u = map && card && map[card.getAttribute("data-id")];
    if (!u) return false;                                 // no page yet: let the popup open as before
    e.preventDefault(); e.stopImmediatePropagation(); location.href = u; return true;
  }

  grid.addEventListener("click", function (e) {
    if (!map || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    var t = e.target;
    if (t.closest("button, input, select, textarea, label")) return;               // Add to cart, heart, notify, "see it in your space"
    var link = t.closest("a[href]"); if (link && !link.closest(".card-name")) return;
    go(e, t.closest(".card[data-id]"));
  }, true);
  grid.addEventListener("keydown", function (e) {
    if (!map || e.key !== "Enter" || !e.target.classList || !e.target.classList.contains("card")) return;
    go(e, e.target);
  }, true);

  fetch("/products/index.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { if (j && typeof j === "object") { map = j; decorate(); new MutationObserver(decorate).observe(grid, { childList: true }); } })
    .catch(function () { /* no pages yet: popups keep working */ });
})();
