/* Draws a product page in the browser, for a product that was just added in the admin panel
   and does not have its built page yet. Used by product.html and 404.html. */
(function () {
  var SITE = "https://otakuoriginals.shop";
  function notFound() {
    document.body.innerHTML = '<div style="font-family:system-ui,sans-serif;text-align:center;padding:70px 20px"><h1 style="font-size:2rem">Page not found</h1><p style="margin:12px 0 22px;color:#555">This page does not exist, or the product was removed.</p><a href="/" style="display:inline-block;padding:12px 22px;border:2px solid #111;font-weight:700;color:#111;text-decoration:none">Go to the shop</a></div>';
  }
  async function run() {
    var m = location.pathname.match(/\/products\/([^\/]+)\/?$/);
    var want = m ? decodeURIComponent(m[1]).toLowerCase() : "";
    var idQ = new URLSearchParams(location.search).get("id");
    if (!want && !idQ) return notFound();
    var cfg = (typeof STORE_CONFIG !== "undefined" && STORE_CONFIG) || {}, hook = (cfg.sheetWebhookUrl || "").trim();
    var list = null;
    if (hook) {
      try {
        var ctl = new AbortController(), tm = setTimeout(function () { ctl.abort(); }, 12000);
        var r = await fetch(hook + "?action=products", { signal: ctl.signal }); clearTimeout(tm);
        var d = await r.json();
        if (d && d.ok && d.managed && Array.isArray(d.products)) list = d.products;
      } catch (e) { /* use the built-in list */ }
    }
    if (!list) list = (typeof PRODUCTS !== "undefined" && PRODUCTS) || [];
    var T = OOTemplate.create({ site: SITE, seo: {} });
    var p = list.find(function (x) { return idQ ? String(x.id) === String(idQ) : (T.slugify(x).toLowerCase() === want || want.slice(-String(x.id).length - 1) === "-" + x.id); });
    if (!p) return notFound();
    var imgs = (p.images && p.images.length ? p.images : [p.image]).filter(Boolean);
    list.forEach(function (x) { x._img = x.image || (x.images && x.images[0]) || ""; });
    var html = T.productPage(p, T.slugify(p), imgs, list.filter(function (x) { return x.inStock !== false || true; }), [], hook, { dynamic: true });
    document.open(); document.write(html); document.close();
    try { var tm2 = html.match(/<title>([^<]*)<\/title>/); if (tm2) document.title = tm2[1].replace(/&amp;/g, "&"); } catch (e) { /* ignore */ }
  }
  run();
})();
