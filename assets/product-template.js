/* OtakuOriginals product page template.
   Used in TWO places so the page always looks the same:
   1) tools/build-seo.js builds the real, Google-friendly page for each product (Node)
   2) product.html / 404.html draw the same page instantly in the browser for a product that was
      just added in the admin panel and does not have its built page yet.
   Edit the look here (CSS is inside productPage). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory;
  else root.OOTemplate = { create: factory };
})(typeof self !== "undefined" ? self : this, function create(cfg) {
const SITE = cfg.site || "https://otakuoriginals.shop";
let SEO = cfg.seo || {};
const setSeo = (x) => { SEO = x || {}; };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cleanSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const slugify = (p) => p.slug && cleanSlug(p.slug) ? cleanSlug(p.slug) : String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) + "-" + p.id;
const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
function seoFor(p) {
  const a = Object.assign({}, SEO[String(p.id)] || {});
  if (p.seoKeyword) { a.primary = p.seoKeyword; a.imageBase = cleanSlug(p.seoKeyword) + "-" + p.id; a.altText = p.name + " - " + p.seoKeyword; }
  if (p.seoTitle) a.seoTitle = p.seoTitle;
  if (p.seoDescription) a.metaDescription = p.seoDescription;
  if (p.seoText) a.pageDescription = [String(p.description || "").trim(), p.seoText].filter(Boolean).join(" ");
  return Object.keys(a).length ? a : null;
}
const absUrl = (u) => /^https?:/i.test(u) ? u : SITE + (u.startsWith("/") ? u : "/" + u);

function productJsonLd(p, url, imgs) {
  const o = {
    "@context": "https://schema.org", "@type": "Product", "@id": url + "#product", "name": p.name, "description": ((seoFor(p) && seoFor(p).pageDescription) || p.description || p.name),
    "image": imgs.map(absUrl), "sku": "OO-" + p.id, "category": p.category,
    "brand": { "@type": "Brand", "name": "OtakuOriginals" },
    "offers": {
      "@type": "Offer", "url": url, "priceCurrency": "INR", "price": String(p.price),
      "priceValidUntil": new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10),
      "availability": p.inStock === false ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
      "itemCondition": "https://schema.org/NewCondition",
      "seller": { "@type": "Organization", "name": "OtakuOriginals" },
      "shippingDetails": { "@type": "OfferShippingDetails", "shippingRate": { "@type": "MonetaryAmount", "value": "150", "currency": "INR" }, "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "IN" },
        "deliveryTime": { "@type": "ShippingDeliveryTime", "handlingTime": { "@type": "QuantitativeValue", "minValue": 2, "maxValue": 4, "unitCode": "DAY" }, "transitTime": { "@type": "QuantitativeValue", "minValue": 4, "maxValue": 8, "unitCode": "DAY" } } },
      "hasMerchantReturnPolicy": { "@type": "MerchantReturnPolicy", "applicableCountry": "IN", "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow", "merchantReturnDays": 2, "returnMethod": "https://schema.org/ReturnByMail", "returnFees": "https://schema.org/FreeReturn" }
    }
  };
  if (p.originalPrice > p.price) o.offers.priceSpecification = undefined;
  return o;
}

const parseLines = (t) => String(t || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
function parseSpecs(p) {
  const rows = parseLines(p.specs).map((l) => { const i = l.indexOf(":"); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : null; }).filter((r) => r && r[1]);
  const has = (k) => rows.some((r) => r[0].toLowerCase() === k);
  const m = String(p.name).match(/(\d+(?:\.\d+)?)\s?(cm|mm|inch|in)\b/i);          // size written in the name (e.g. "18cm") is added automatically
  if (m && !has("size") && !has("height")) rows.unshift(["Size", m[1] + " " + m[2].toLowerCase().replace(/^in$/, "inch")]);
  const A3 = String(p.name).match(/\b(A[2-5])\b/); if (A3 && !has("paper size") && !has("size")) rows.unshift(["Paper size", A3[1]]);
  if (!has("category")) rows.push(["Category", p.category]);
  rows.push(["Brand", "OtakuOriginals"], ["Sold by", "OtakuOriginals, Patiala, India"], ["Delivery", "Rs 150 + Rs 50 packaging (free delivery on Rs 2500+)"]);
  return rows;
}
function reviewStats(list) {
  const n = list.length; if (!n) return null;
  const avg = list.reduce((a, r) => a + Number(r.rating || 0), 0) / n;
  const bars = [5, 4, 3, 2, 1].map((s) => list.filter((r) => Number(r.rating) === s).length);
  return { n, avg, bars };
}
const stars = (n) => { n = Math.round(Number(n) || 0); return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n); };
function reviewsHtml(list) {
  return list.slice(0, 20).map((r) => `<article class="rv"><div class="rv-h"><b>${esc(r.name || "Customer")}</b>${r.verified ? '<span class="vp">✔ Verified purchase</span>' : ""}</div><div class="rv-s">${stars(r.rating)}</div><p>${esc(r.comment || "")}</p>${(r.images || []).map((u) => `<img class="rv-img" src="${esc(u)}" alt="Customer photo" loading="lazy">`).join("")}<small>${esc(r.date || "")}</small></article>`).join("");
}


function productPage(p, slug, imgs, all, reviews, hook, opts) {
  opts = opts || {};
  const seo = seoFor(p);
  const url = SITE + "/products/" + slug + "/";
  const off = p.originalPrice > p.price ? Math.round((p.originalPrice - p.price) / p.originalPrice * 100) : 0;
  const title = ((seo && seo.seoTitle) || (p.name + " | Buy Online in India")) + " | OtakuOriginals";
  const desc = (seo && seo.metaDescription) || (p.name + " (" + p.category + "). " + (p.description || "") + " Delivery across India, free on orders of Rs 2500+. Pay securely by UPI.").replace(/\s+/g, " ").slice(0, 158);
  const specs = parseSpecs(p), highlights = parseLines(p.highlights || (seo && seo.highlights));
  const mine = reviews.filter((r) => String(r.product || "").trim().toLowerCase() === String(p.name).trim().toLowerCase());
  const st = reviewStats(mine);
  const longText = (seo && seo.pageDescription) || p.description || "";
  const ld = productJsonLd(p, url, imgs);
  ld.description = longText || p.name;
  ld.additionalProperty = specs.slice(0, 12).map((r) => ({ "@type": "PropertyValue", "name": r[0], "value": r[1] }));
  if (st) {                                                // only REAL, approved customer reviews are ever added to the schema
    ld.aggregateRating = { "@type": "AggregateRating", "ratingValue": st.avg.toFixed(1), "reviewCount": st.n, "bestRating": "5", "worstRating": "1" };
    ld.review = mine.slice(0, 5).map((r) => ({ "@type": "Review", "author": { "@type": "Person", "name": r.name || "Customer" }, "reviewRating": { "@type": "Rating", "ratingValue": String(r.rating), "bestRating": "5" }, "reviewBody": String(r.comment || ""), "datePublished": r.date }));
  }
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
    { "@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/" },
    { "@type": "ListItem", "position": 2, "name": p.category, "item": SITE + "/#shop" },
    { "@type": "ListItem", "position": 3, "name": p.name, "item": url } ] };
  const others = all.filter((x) => x.id !== p.id).slice(0, 4);
  const alt = (i) => esc(((seo && seo.altText) || (p.name + " - " + p.category + " by OtakuOriginals India")) + (i ? " - photo " + (i + 1) : ""));
  const inStock = p.inStock !== false;
  const wa = "https://wa.me/919115521711?text=" + encodeURIComponent("Hi OtakuOriginals, I have a question about: " + p.name);
  const first = imgs[0] || "/assets/placeholder.svg";
  return `<!DOCTYPE html>
<html lang="en-IN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="${opts.dynamic ? "noindex, follow" : "index, follow, max-image-preview:large"}">
<meta property="og:type" content="product"><meta property="og:site_name" content="OtakuOriginals"><meta property="og:locale" content="en_IN">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${esc(absUrl(first))}">
<meta property="product:price:amount" content="${p.price}"><meta property="product:price:currency" content="INR">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico?v=2" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=2">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<style>
:root{--ink:#111;--accent:#e63946;--muted:#666;--soft:#e6e6e6;--green:#0f8a3c;--r:4px;--display:'Space Grotesk',system-ui,sans-serif;--body:'Inter',system-ui,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}html{scroll-behavior:smooth;background:#fafafa}
body{font-family:var(--body);color:var(--ink);line-height:1.55;-webkit-font-smoothing:antialiased;padding-bottom:84px;overflow-x:hidden;
 background:#fafafa radial-gradient(circle,rgba(17,17,17,.13) 1.3px,transparent 1.8px) 0 0/18px 18px}
a{color:inherit;text-decoration:none}button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}
h1,h2,h3,.brand{font-family:var(--display);letter-spacing:-.02em}
.bar{position:sticky;top:0;z-index:30;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 18px;background:#fff;border-bottom:2px solid var(--ink)}
.brand{font-weight:700;font-size:1.3rem}.brand span{color:var(--accent)}
.bar .lnk{display:inline-block;font-weight:600;font-size:.9rem;padding:8px 14px;border:2px solid var(--ink);border-radius:var(--r);background:#fff}
.bar .lnk:hover{background:var(--ink);color:#fff}
.wrap{max-width:1180px;margin:0 auto;padding:14px 18px 10px}
.crumb{font-size:.84rem;color:var(--muted);margin:6px 0 16px}.crumb a:hover{text-decoration:underline}
.pdp{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:36px;align-items:start}
.gal{border:2px solid var(--ink);background:#fff;box-shadow:6px 6px 0 var(--ink);position:sticky;top:78px}
.main{position:relative;display:flex;align-items:center;justify-content:center;background:#fff}
.main img{display:block;width:100%;height:auto;max-height:80vh;object-fit:contain}
.nav{position:absolute;top:50%;transform:translateY(-50%);width:38px;height:38px;border-radius:50%;background:rgba(255,255,255,.94);border:2px solid var(--ink);font-size:1.25rem;line-height:1}
.nav.p{left:8px}.nav.n{right:8px}
.thumbs{display:flex;gap:8px;padding:10px;overflow-x:auto;border-top:2px solid var(--ink)}
.thumbs button{width:66px;height:66px;flex:0 0 auto;border:2px solid var(--soft);border-radius:var(--r);overflow:hidden;background:#fff;padding:0}
.thumbs button.on{border-color:var(--accent)}.thumbs img{width:100%;height:100%;object-fit:contain}
.cat{font-size:.74rem;text-transform:uppercase;letter-spacing:.12em;color:var(--muted)}
.info h1{font-size:clamp(1.55rem,3.6vw,2.3rem);line-height:1.15;margin:4px 0 8px}
.rate{display:flex;align-items:center;gap:8px;margin:4px 0 10px;font-size:.9rem}
.pill{background:var(--green);color:#fff;font-weight:700;font-size:.8rem;padding:2px 8px;border-radius:var(--r)}
.rate a{color:var(--muted)}.rate a:hover{text-decoration:underline}
.price{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:8px 0 4px}
.price b{font-family:var(--display);font-size:2.2rem;line-height:1}.price s{color:var(--muted);font-size:1.1rem}
.off{background:var(--accent);color:#fff;border:2px solid var(--ink);font-weight:700;font-size:.78rem;text-transform:uppercase;letter-spacing:.05em;padding:5px 10px}
.tax{font-size:.84rem;color:var(--muted)}
.stock{font-weight:700;margin:12px 0}.stock.in{color:var(--green)}.stock.out{color:var(--accent)}
.qrow{display:flex;align-items:center;gap:14px;margin:6px 0 14px}
.lbl{font-size:.8rem;font-weight:600;text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
.qty{display:inline-flex;align-items:center;border:2px solid var(--ink);border-radius:var(--r);background:#fff}
.qty button{width:38px;height:38px;font-size:1.2rem}.qty button:hover{background:var(--ink);color:#fff}
.qty span{min-width:34px;text-align:center;font-weight:700}
.btn{display:block;width:100%;padding:15px 22px;font-weight:700;font-size:1rem;text-align:center;border:2px solid var(--ink);border-radius:var(--r);margin-bottom:12px;transition:transform .15s,box-shadow .15s}
.btn.add{background:var(--accent);color:#fff;box-shadow:3px 3px 0 var(--ink)}.btn.add:hover{transform:translate(-2px,-2px);box-shadow:5px 5px 0 var(--ink)}
.btn.buy{background:var(--ink);color:#fff;box-shadow:3px 3px 0 var(--accent)}.btn.buy:hover{transform:translate(-2px,-2px);box-shadow:5px 5px 0 var(--accent)}
.btn.ghost{background:#fff}.btn.ghost:hover{background:var(--ink);color:#fff}
.note{border:2px dashed var(--ink);background:#fff;padding:12px 14px;margin:6px 0 14px;font-size:.88rem}
.note li{list-style:none;padding:2px 0}.note li::before{content:"✔ ";color:var(--green);font-weight:700}
.trust{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center;font-size:.78rem;color:var(--muted)}
.trust div{border:2px solid var(--ink);padding:8px 4px;background:#fff}.trust b{display:block;color:var(--ink);font-size:.82rem}
.card{background:#fff;border:2px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:22px;margin-top:26px}
.card h2{font-size:1.35rem;margin-bottom:12px}
.card ul.hl{padding-left:20px}.card ul.hl li{margin:6px 0}
.desc p{color:#222;margin-bottom:10px;white-space:pre-line}
table.spec{width:100%;border-collapse:collapse;font-size:.92rem}table.spec td{padding:10px 12px;border-bottom:1px solid var(--soft)}
table.spec td:first-child{width:38%;background:#f7f7f8;color:var(--muted);font-weight:600}
.rv-top{display:grid;grid-template-columns:200px 1fr;gap:24px;align-items:center;margin-bottom:12px}
.avg{font-family:var(--display);font-size:2.6rem;font-weight:700}.avg small{font-size:1rem;color:var(--muted);font-weight:500}
.bars div{display:grid;grid-template-columns:34px 1fr 28px;gap:8px;align-items:center;font-size:.82rem;margin:3px 0}
.bars i{display:block;height:8px;background:#eee;overflow:hidden}.bars i b{display:block;height:100%;background:#f5a623}
.rv{border-top:1px solid var(--soft);padding:14px 0}.rv-h{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.vp{font-size:.75rem;color:var(--green);font-weight:600}
.rv-s{color:#f5a623;letter-spacing:2px}.rv p{margin:4px 0}.rv small{color:var(--muted)}.rv-img{width:90px;height:90px;object-fit:cover;border:2px solid var(--ink);margin:6px 8px 0 0}
.wr{display:inline-block;margin-top:10px;padding:10px 16px;border:2px solid var(--ink);font-weight:700;background:#fff}.wr:hover{background:var(--ink);color:#fff}
.more{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px}
.more a{border:2px solid var(--ink);background:#fff;display:flex;flex-direction:column;transition:transform .15s,box-shadow .15s}
.more a:hover{transform:translate(-2px,-2px);box-shadow:5px 5px 0 var(--ink)}
.more img{width:100%;aspect-ratio:1/1;object-fit:contain;background:#fff;border-bottom:2px solid var(--ink)}
.more span{padding:10px 12px;font-size:.9rem;font-weight:600;line-height:1.3}.more b{display:block;font-family:var(--display);font-size:1.1rem;margin-top:4px}
.foot{margin-top:34px;padding:22px 18px;text-align:center;background:var(--ink);color:#ddd;font-size:.85rem}.foot a{color:#fff;text-decoration:underline}
.sticky{display:none;position:fixed;left:0;right:0;bottom:0;z-index:40;background:#fff;border-top:2px solid var(--ink);padding:10px 12px;gap:10px}
.sticky .btn{margin:0;padding:12px 8px;box-shadow:none}
@media(max-width:820px){.pdp{grid-template-columns:1fr;gap:22px}.gal{position:static}.sticky{display:flex}.cta .btn.add,.cta .btn.buy{display:none}.rv-top{grid-template-columns:1fr}.card{padding:16px}}
</style>
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<script type="application/ld+json">${JSON.stringify(crumbs)}</script>
</head>
<body>
<div class="bar"><a href="/" class="brand">Otaku<span>Originals</span></a><span><a class="lnk" href="/#shop">Shop all</a> <a class="lnk" href="/?cart=1">🛒 Cart</a></span></div>
<div class="wrap">
<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/#shop">${esc(p.category)}</a> › ${esc(p.name)}</nav>
<div class="pdp">
  <div class="gal">
    <div class="main"><img id="mainImg" src="${esc(first)}" alt="${alt(0)}">${imgs.length > 1 ? '<button class="nav p" id="prev" aria-label="Previous photo">‹</button><button class="nav n" id="next" aria-label="Next photo">›</button>' : ""}</div>
    ${imgs.length > 1 ? `<div class="thumbs" id="thumbs">${imgs.map((u, i) => `<button type="button" class="${i ? "" : "on"}" data-i="${i}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt="${alt(i)}" loading="${i ? "lazy" : "eager"}"></button>`).join("")}</div>` : '<div id="thumbs" hidden></div>'}
  </div>
  <div class="info">
    <span class="cat">${esc(p.category)}${p.badge ? " · " + esc(p.badge) : ""}</span>
    <h1>${esc(p.name)}</h1>
    ${st ? `<div class="rate"><span class="pill">${st.avg.toFixed(1)} ★</span><a href="#reviews">${st.n} rating${st.n > 1 ? "s" : ""} &amp; reviews</a></div>` : `<div class="rate"><a href="#reviews">Be the first to review</a></div>`}
    <div class="price"><b>${inr(p.price)}</b>${off ? `<s>${inr(p.originalPrice)}</s><span class="off">${off}% OFF</span>` : ""}</div>
    <div class="tax">Taxes included · Delivery ₹150 + ₹50 packaging, <b>FREE delivery on orders ₹2500+</b></div>
    <div class="stock ${inStock ? "in" : "out"}">● ${inStock ? "In Stock" : "Currently out of stock"}</div>
    ${inStock ? `<div class="qrow"><span class="lbl">Quantity</span><div class="qty"><button type="button" id="qm" aria-label="Decrease">−</button><span id="qv">1</span><button type="button" id="qp" aria-label="Increase">+</button></div></div>
    <div class="cta"><a class="btn add" id="addBtn" href="/?add=${p.id}">Add to Cart</a><a class="btn buy" id="buyBtn" href="/?add=${p.id}&amp;buy=1">Buy Now</a></div>` : ""}
    <a class="btn ghost" href="${wa}" rel="noopener">${inStock ? "Ask on WhatsApp" : "Ask when it is back"}</a>
    <ul class="note"><li>Dispatched in 2-4 working days, delivered in about 4-8 working days</li><li>Pay securely by UPI</li><li>Sold by OtakuOriginals, Patiala</li></ul>
    <div class="trust"><div><b>Pan-India</b>Delivery</div><div><b>48-hr help</b>Damaged / wrong item</div><div><b>Secure UPI</b>Any UPI app</div></div>
  </div>
</div>
${highlights.length ? `<section class="card"><h2>About this item</h2><ul class="hl">${highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></section>` : ""}
<section class="card desc"><h2>Product description</h2>${longText ? `<p>${esc(longText)}</p>` : ""}</section>
<section class="card"><h2>Specifications</h2><table class="spec"><tbody>${specs.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join("")}</tbody></table></section>
<section class="card" id="reviews"><h2>Customer reviews</h2>
  <div id="rvBox">${st ? `<div class="rv-top"><div><div class="avg">${st.avg.toFixed(1)}<small> / 5</small></div><div class="rv-s">${stars(st.avg)}</div><small>${st.n} review${st.n > 1 ? "s" : ""}</small></div><div class="bars">${st.bars.map((c, i) => `<div><span>${5 - i} ★</span><i><b style="width:${Math.round(c / st.n * 100)}%"></b></i><span>${c}</span></div>`).join("")}</div></div>${reviewsHtml(mine)}` : `<p class="tax">No reviews yet. Bought this? Be the first to share a photo and a few words.</p>`}</div>
  <a class="wr" href="/?review=${p.id}">✍ Write a review</a>
</section>
${others.length ? `<section class="card"><h2>You may also like</h2><div class="more">${others.map((o) => `<a href="/products/${slugify(o)}/"><img src="${esc(o._img || "/assets/placeholder.svg")}" alt="${esc(o.name)}" loading="lazy"><span>${esc(o.name)}<b>${inr(o.price)}</b></span></a>`).join("")}</div></section>` : ""}
</div>
<div class="foot">© OtakuOriginals, Patiala · <a href="/">Home</a> · <a href="https://wa.me/919115521711">WhatsApp</a> · <a href="https://instagram.com/OtakuOriginals">Instagram</a></div>
${inStock ? `<div class="sticky"><a class="btn add" id="addBtn2" href="/?add=${p.id}">Add to Cart</a><a class="btn buy" id="buyBtn2" href="/?add=${p.id}&amp;buy=1">Buy Now</a></div>` : ""}
<script>
(function(){
var imgs=${JSON.stringify(imgs)},i=0,m=document.getElementById("mainImg"),t=document.getElementById("thumbs"),q=1,pid=${JSON.stringify(String(p.id))};
function show(n){i=(n+imgs.length)%imgs.length;m.src=imgs[i];[].forEach.call(t.children,function(b,k){b.classList.toggle("on",k===i)})}
if(t)t.addEventListener("click",function(e){var b=e.target.closest("button");if(b)show(+b.dataset.i)});
var pv=document.getElementById("prev"),nx=document.getElementById("next");if(pv){pv.onclick=function(){show(i-1)};nx.onclick=function(){show(i+1)}}
var sx=null;m.parentNode.addEventListener("touchstart",function(e){sx=e.touches[0].clientX},{passive:true});
m.parentNode.addEventListener("touchend",function(e){if(sx===null||imgs.length<2)return;var d=e.changedTouches[0].clientX-sx;sx=null;if(Math.abs(d)>40)show(i+(d<0?1:-1))},{passive:true});
function links(){var a="/?add="+pid+(q>1?"&qty="+q:"");["addBtn","addBtn2"].forEach(function(k){var e=document.getElementById(k);if(e)e.href=a});["buyBtn","buyBtn2"].forEach(function(k){var e=document.getElementById(k);if(e)e.href=a+"&buy=1"});var v=document.getElementById("qv");if(v)v.textContent=q}
var qm=document.getElementById("qm"),qp=document.getElementById("qp");if(qm){qm.onclick=function(){q=Math.max(1,q-1);links()};qp.onclick=function(){q=Math.min(10,q+1);links()}}
var hook=${JSON.stringify(hook || "")},name=${JSON.stringify(p.name)};
if(hook){fetch(hook+"?action=reviews").then(function(r){return r.json()}).then(function(d){
 var L=(d.reviews||[]).filter(function(r){return String(r.product||"").trim().toLowerCase()===name.trim().toLowerCase()});if(!L.length)return;
 var n=L.length,avg=L.reduce(function(a,r){return a+Number(r.rating||0)},0)/n,bars=[5,4,3,2,1].map(function(s){return L.filter(function(r){return Number(r.rating)===s}).length});
 function e(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
 function st(x){x=Math.round(x);return "★★★★★".slice(0,x)+"☆☆☆☆☆".slice(0,5-x)}
 document.getElementById("rvBox").innerHTML='<div class="rv-top"><div><div class="avg">'+avg.toFixed(1)+'<small> / 5</small></div><div class="rv-s">'+st(avg)+'</div><small>'+n+' review'+(n>1?'s':'')+'</small></div><div class="bars">'+bars.map(function(c,k){return '<div><span>'+(5-k)+' ★</span><i><b style="width:'+Math.round(c/n*100)+'%"></b></i><span>'+c+'</span></div>'}).join("")+'</div></div>'+
 L.slice(0,20).map(function(r){return '<article class="rv"><div class="rv-h"><b>'+e(r.name||"Customer")+'</b>'+(r.verified?'<span class="vp">✔ Verified purchase</span>':'')+'</div><div class="rv-s">'+st(r.rating)+'</div><p>'+e(r.comment)+'</p>'+(r.images||[]).map(function(u){return '<img class="rv-img" src="'+e(u)+'" alt="Customer photo" loading="lazy">'}).join("")+'<small>'+e(r.date)+'</small></article>'}).join("");
}).catch(function(){})}
})();
</script>
</body>
</html>
`;
}

return { productPage, slugify, seoFor, setSeo, esc, inr, absUrl, cleanSlug };
});
