/* =====================================================================
   OtakuOriginals — SEO page builder (runs automatically on GitHub)
   Reads your live product list from your Google Sheet and writes:
     - products/<name>/index.html  one real page per product (Google can index these)
     - images/products/*.jpg        product photos saved on YOUR domain (Google Images)
     - a plain-HTML product grid + Product schema inside index.html
     - sitemap.xml (home + every product + images)
   You never run this by hand: see .github/workflows/seo.yml
   ===================================================================== */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = process.cwd();
const SITE = "https://otakuoriginals.shop";
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), s); };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cleanSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const slugify = (p) => p.slug && cleanSlug(p.slug) ? cleanSlug(p.slug) : String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) + "-" + p.id;
const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");

let SEO = {}; try { SEO = JSON.parse(read("data/seo-keywords.json")).products || {}; } catch (e) { SEO = {}; }
/* SEO text for a product: what you typed in the admin panel wins; the SEO agent fills the rest */
function seoFor(p) {
  const a = Object.assign({}, SEO[String(p.id)] || {});
  if (p.seoKeyword) { a.primary = p.seoKeyword; a.imageBase = cleanSlug(p.seoKeyword) + "-" + p.id; a.altText = p.name + " - " + p.seoKeyword; }
  if (p.seoTitle) a.seoTitle = p.seoTitle;
  if (p.seoDescription) a.metaDescription = p.seoDescription;
  if (p.seoText) a.pageDescription = [String(p.description || "").trim(), p.seoText].filter(Boolean).join(" ");
  return Object.keys(a).length ? a : null;
}
function loadLocalConfig() {
  const ctx = { STORE_CONFIG: {}, window: {} };
  vm.createContext(ctx);
  vm.runInContext(read("products.js") + "\n;this.__P = typeof PRODUCTS!=='undefined'?PRODUCTS:[]; this.__C = STORE_CONFIG; this.__F = typeof FAQS!=='undefined'?FAQS:[];", ctx);
  try { vm.runInContext("var REELS=[];" + read("settings.js").replace(/^const /gm, "var ") + "\n;this.__C2 = STORE_CONFIG;", ctx); } catch (e) { /* settings optional */ }
  return { products: ctx.__P, config: ctx.__C2 || ctx.__C, faqs: ctx.__F };
}

async function getProducts(local) {
  const url = process.env.SEO_SHEET_URL || (local.config.sheetWebhookUrl || "").trim();
  if (url) {
    try {
      const r = await fetch(url + "?action=products", { signal: AbortSignal.timeout(30000) });
      const d = await r.json();
      if (d && d.ok && d.managed && Array.isArray(d.products) && d.products.length) { console.log("Loaded " + d.products.length + " product(s) from your Google Sheet"); return d.products; }
      console.log("Sheet has no managed products yet; using products.js");
    } catch (e) { console.log("Could not reach the Sheet (" + e.message + "); using products.js"); }
  }
  return local.products;
}

const MAN = "images/products/manifest.json";
let manifest = {}; try { manifest = JSON.parse(read(MAN)); } catch (e) { manifest = {}; }
const usedFiles = new Set();
async function saveImage(url, base, key) {
  key = key || url;
  if (!/^https?:/i.test(url)) return url.replace(/^\.?\//, "/");          // already a file on this site
  try {
    const have = manifest[key];                                          // same photo as last time: just (re)name it, no download
    if (have && fs.existsSync(path.join(ROOT, have))) {
      const want = "images/products/" + base + path.extname(have);
      if (want !== have) { fs.renameSync(path.join(ROOT, have), path.join(ROOT, want)); manifest[key] = want; console.log("  renamed image -> " + want); }
      usedFiles.add(manifest[key]); return "/" + manifest[key];
    }
    let u = url;
    const m = u.match(/drive\.google\.com\/thumbnail\?id=([\w-]+)/);
    if (m) u = "https://drive.google.com/thumbnail?id=" + m[1] + "&sz=w1200";
    const r = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(30000) });
    const ct = r.headers.get("content-type") || "";
    if (!r.ok || !/^image\//.test(ct)) throw new Error("not an image (" + r.status + ")");
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 500) throw new Error("empty image");
    const ext = /png/.test(ct) ? "png" : /webp/.test(ct) ? "webp" : "jpg";
    const file = "images/products/" + base + "." + ext;
    fs.mkdirSync(path.join(ROOT, "images/products"), { recursive: true });
    fs.writeFileSync(path.join(ROOT, file), buf);
    manifest[key] = file; usedFiles.add(file);
    return "/" + file;
  } catch (e) { console.log("  image kept remote (" + e.message + "): " + url); return url; }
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

function productPage(p, slug, imgs, all, reviews, hook) {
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
  const others = all.filter((x) => x.id !== p.id).slice(0, 6);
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
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="product"><meta property="og:site_name" content="OtakuOriginals"><meta property="og:locale" content="en_IN">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${esc(absUrl(first))}">
<meta property="product:price:amount" content="${p.price}"><meta property="product:price:currency" content="INR">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico?v=2" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=2">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<style>
:root{--ink:#111;--red:#e63946;--mut:#667085;--line:#e5e7eb;--bg:#f4f5f7;--green:#0f8a3c}
*{box-sizing:border-box;margin:0;padding:0}html{scroll-behavior:smooth}
body{font-family:Inter,system-ui,sans-serif;color:var(--ink);background:var(--bg);line-height:1.5;padding-bottom:76px}
a{color:inherit;text-decoration:none}button{font:inherit;cursor:pointer;border:0;background:none}
.bar{position:sticky;top:0;z-index:30;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 18px;background:#fff;border-bottom:1px solid var(--line)}
.brand{font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:1.25rem}.brand span{color:var(--red)}
.bar a.lnk{font-weight:600;font-size:.9rem;padding:8px 12px;border:1px solid var(--line);border-radius:8px}
.wrap{max-width:1150px;margin:0 auto;padding:14px 16px}
.crumb{font-size:.8rem;color:var(--mut);margin:4px 0 12px}.crumb a:hover{text-decoration:underline}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:20px}
.top{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,6fr);gap:28px;align-items:start}
.gal{display:grid;grid-template-columns:68px 1fr;gap:12px;position:sticky;top:76px}
.thumbs{display:flex;flex-direction:column;gap:8px;max-height:82vh;overflow:auto}
.thumbs button{width:62px;height:62px;border:2px solid var(--line);border-radius:8px;overflow:hidden;background:#fff;padding:0;flex:0 0 auto}
.thumbs button.on{border-color:var(--red)}.thumbs img{width:100%;height:100%;object-fit:contain}
.main{position:relative;border:1px solid var(--line);border-radius:10px;background:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden}
.main img{display:block;width:100%;height:auto;max-height:82vh;object-fit:contain}
.nav{position:absolute;top:50%;transform:translateY(-50%);width:34px;height:34px;border-radius:50%;background:rgba(255,255,255,.92);box-shadow:0 1px 6px rgba(0,0,0,.25);font-size:1.2rem}
.nav.p{left:8px}.nav.n{right:8px}
.info h1{font-size:1.45rem;line-height:1.3;font-weight:600}
.rate{display:flex;align-items:center;gap:8px;margin:8px 0;font-size:.9rem}
.pill{background:var(--green);color:#fff;font-weight:700;font-size:.8rem;padding:2px 8px;border-radius:6px}
.rate a{color:var(--mut)}.rate a:hover{text-decoration:underline}
.price{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:10px 0 2px}
.price b{font-size:2rem;font-weight:700}.price s{color:var(--mut)}.price .off{color:var(--green);font-weight:700}
.tax{font-size:.78rem;color:var(--mut)}
.box{border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-top:14px;background:#fafafa}
.box h3{font-size:.95rem;margin-bottom:6px}.box li{list-style:none;font-size:.88rem;padding:3px 0}
.box li::before{content:"✔ ";color:var(--green)}
.stock{font-weight:700;margin-top:10px}.stock.in{color:var(--green)}.stock.out{color:var(--red)}
.cta{display:flex;gap:10px;margin-top:16px;flex-wrap:wrap}
.btn{flex:1;min-width:150px;padding:14px 18px;border-radius:10px;font-weight:700;font-size:1rem;text-align:center;border:2px solid var(--ink)}
.btn.add{background:#ffd814;border-color:#e0b800;color:#111}.btn.buy{background:var(--red);border-color:var(--red);color:#fff}.btn.wa{background:#fff}
.trust{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:14px;text-align:center;font-size:.78rem;color:var(--mut)}
.trust div{border:1px solid var(--line);border-radius:8px;padding:8px 4px;background:#fff}.trust b{display:block;color:var(--ink);font-size:.82rem}
.sec{margin-top:16px}.sec h2{font-size:1.2rem;margin-bottom:12px}
.sec ul.hl{padding-left:20px}.sec ul.hl li{margin:6px 0}
.desc p{color:#222;margin-bottom:10px}
table.spec{width:100%;border-collapse:collapse;font-size:.92rem}table.spec td{padding:10px 12px;border-bottom:1px solid var(--line)}
table.spec td:first-child{width:38%;background:#f7f7f8;color:var(--mut);font-weight:600}
.rv-top{display:grid;grid-template-columns:200px 1fr;gap:24px;align-items:center;margin-bottom:12px}
.avg{font-size:2.6rem;font-weight:700}.avg small{font-size:1rem;color:var(--mut);font-weight:500}
.bars div{display:grid;grid-template-columns:34px 1fr 28px;gap:8px;align-items:center;font-size:.82rem;margin:3px 0}
.bars i{display:block;height:8px;border-radius:99px;background:#eee;overflow:hidden}.bars i b{display:block;height:100%;background:#f5a623}
.rv{border-top:1px solid var(--line);padding:14px 0}.rv-h{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.vp{font-size:.75rem;color:var(--green);font-weight:600}
.rv-s{color:#f5a623;letter-spacing:2px}.rv p{margin:4px 0}.rv small{color:var(--mut)}.rv-img{width:90px;height:90px;object-fit:cover;border-radius:8px;margin:6px 8px 0 0;border:1px solid var(--line)}
.wr{display:inline-block;margin-top:10px;padding:10px 16px;border:2px solid var(--ink);border-radius:10px;font-weight:700}
.more{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.more a{border:1px solid var(--line);border-radius:10px;padding:10px;background:#fff;font-size:.88rem}.more img{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;margin-bottom:6px}
.sticky{display:none;position:fixed;left:0;right:0;bottom:0;z-index:40;background:#fff;border-top:1px solid var(--line);padding:10px 12px;gap:10px;box-shadow:0 -4px 14px rgba(0,0,0,.08)}
.sticky .btn{min-width:0;padding:12px 10px}
@media(max-width:820px){.top{grid-template-columns:1fr}.gal{position:static;grid-template-columns:1fr}.thumbs{flex-direction:row;order:2;max-height:none}.sticky{display:flex}.cta .btn.add,.cta .btn.buy{display:none}.rv-top{grid-template-columns:1fr}.info h1{font-size:1.2rem}}
</style>
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<script type="application/ld+json">${JSON.stringify(crumbs)}</script>
</head>
<body>
<div class="bar"><a href="/" class="brand">Otaku<span>Originals</span></a><span><a class="lnk" href="/#shop">Shop all</a> <a class="lnk" href="/?cart=1">🛒 Cart</a></span></div>
<div class="wrap">
<nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/#shop">${esc(p.category)}</a> › ${esc(p.name)}</nav>
<div class="card top">
  <div class="gal">
    <div class="thumbs" id="thumbs">${imgs.map((u, i) => `<button type="button" class="${i ? "" : "on"}" data-i="${i}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt="${alt(i)}" loading="${i ? "lazy" : "eager"}"></button>`).join("")}</div>
    <div class="main"><img id="mainImg" src="${esc(first)}" alt="${alt(0)}">${imgs.length > 1 ? '<button class="nav p" id="prev" aria-label="Previous photo">‹</button><button class="nav n" id="next" aria-label="Next photo">›</button>' : ""}</div>
  </div>
  <div class="info">
    <span class="tax">${esc(p.category)}${p.badge ? " · " + esc(p.badge) : ""}</span>
    <h1>${esc(p.name)}</h1>
    ${st ? `<div class="rate"><span class="pill">${st.avg.toFixed(1)} ★</span><a href="#reviews">${st.n} rating${st.n > 1 ? "s" : ""} &amp; reviews</a></div>` : `<div class="rate"><a href="#reviews">Be the first to review</a></div>`}
    <div class="price"><b>${inr(p.price)}</b>${off ? `<s>${inr(p.originalPrice)}</s><span class="off">${off}% off</span>` : ""}</div>
    <div class="tax">Inclusive of all taxes · Delivery ₹150 + ₹50 packaging, FREE delivery on orders ₹2500+</div>
    <div class="box"><h3>Available offers</h3><ul><li><b>Free delivery</b> on orders of ₹2500 or more, anywhere in India</li><li>Secure payment by UPI</li></ul></div>
    <div class="stock ${inStock ? "in" : "out"}">${inStock ? "In stock" : "Currently out of stock"}</div>
    <div class="tax">Dispatched in 2-4 working days · Delivered in about 4-8 working days · Sold by OtakuOriginals</div>
    <div class="cta">
      ${inStock ? `<a class="btn add" href="/?add=${p.id}">Add to Cart</a><a class="btn buy" href="/?add=${p.id}&amp;buy=1">Buy Now</a>` : ""}
      <a class="btn wa" href="${wa}" rel="noopener">${inStock ? "Ask on WhatsApp" : "Ask when it is back"}</a>
    </div>
    <div class="trust"><div><b>Pan-India</b>Free delivery ₹2500+</div><div><b>48-hr help</b>Damaged / wrong item</div><div><b>Secure UPI</b>Pay by any UPI app</div></div>
  </div>
</div>
${highlights.length ? `<section class="card sec"><h2>About this item</h2><ul class="hl">${highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul></section>` : ""}
<section class="card sec desc"><h2>Product description</h2>${longText ? `<p>${esc(longText)}</p>` : ""}</section>
<section class="card sec"><h2>Specifications</h2><table class="spec"><tbody>${specs.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join("")}</tbody></table></section>
<section class="card sec" id="reviews"><h2>Customer reviews</h2>
  <div id="rvBox">${st ? `<div class="rv-top"><div><div class="avg">${st.avg.toFixed(1)}<small> / 5</small></div><div class="rv-s">${stars(st.avg)}</div><small>${st.n} review${st.n > 1 ? "s" : ""}</small></div><div class="bars">${st.bars.map((c, i) => `<div><span>${5 - i} ★</span><i><b style="width:${Math.round(c / st.n * 100)}%"></b></i><span>${c}</span></div>`).join("")}</div></div>${reviewsHtml(mine)}` : `<p class="tax">No reviews yet. Bought this? Tell others what you think.</p>`}</div>
  <a class="wr" href="/?review=${p.id}">✍ Write a review</a>
</section>
${others.length ? `<section class="card sec"><h2>You may also like</h2><div class="more">${others.map((o) => `<a href="/products/${slugify(o)}/"><img src="${esc(o._img || "/assets/placeholder.svg")}" alt="${esc(o.name)}" loading="lazy">${esc(o.name)}<br><b>${inr(o.price)}</b></a>`).join("")}</div></section>` : ""}
</div>
${inStock ? `<div class="sticky"><a class="btn add" href="/?add=${p.id}">Add to Cart</a><a class="btn buy" href="/?add=${p.id}&amp;buy=1">Buy Now</a></div>` : ""}
<script>
(function(){
var imgs=${JSON.stringify(imgs)},i=0,m=document.getElementById("mainImg"),t=document.getElementById("thumbs");
function show(n){i=(n+imgs.length)%imgs.length;m.src=imgs[i];[].forEach.call(t.children,function(b,k){b.classList.toggle("on",k===i)})}
t.addEventListener("click",function(e){var b=e.target.closest("button");if(b)show(+b.dataset.i)});
var pv=document.getElementById("prev"),nx=document.getElementById("next");if(pv){pv.onclick=function(){show(i-1)};nx.onclick=function(){show(i+1)}}
var sx=null;m.parentNode.addEventListener("touchstart",function(e){sx=e.touches[0].clientX},{passive:true});
m.parentNode.addEventListener("touchend",function(e){if(sx===null||imgs.length<2)return;var d=e.changedTouches[0].clientX-sx;sx=null;if(Math.abs(d)>40)show(i+(d<0?1:-1))},{passive:true});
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

function homeGrid(products) {
  return products.map((p) => `
        <article class="card seo-card" data-seo="1">
          <a class="card-img" href="/products/${slugify(p)}/" aria-label="${esc(p.name)}"><img src="${esc(p._img)}" alt="${esc((seoFor(p) && seoFor(p).altText) || (p.name + " - " + p.category + " India"))}" loading="lazy" width="600" height="750"></a>
          <div class="card-body"><span class="card-cat">${esc(p.category)}</span><h3 class="card-name"><a href="/products/${slugify(p)}/">${esc(p.name)}</a></h3><div class="price-row"><span class="price">${inr(p.price)}</span>${p.originalPrice > p.price ? `<span class="old">${inr(p.originalPrice)}</span>` : ""}</div></div>
        </article>`).join("");
}

function patchHome(products) {
  let html = read("index.html");
  const grid = homeGrid(products);
  const ld = { "@context": "https://schema.org", "@type": "ItemList", "name": "OtakuOriginals anime merchandise",
    "itemListElement": products.map((p, i) => ({ "@type": "ListItem", "position": i + 1, "url": SITE + "/products/" + slugify(p) + "/", "name": p.name })) };
  const ldTag = `<!--SEO-LD-START--><script type="application/ld+json" id="ld-products">${JSON.stringify(ld)}</script><!--SEO-LD-END-->`;
  if (/<!--SEO-GRID-START-->/.test(html)) html = html.replace(/<!--SEO-GRID-START-->[\s\S]*?<!--SEO-GRID-END-->/, "<!--SEO-GRID-START-->" + grid + "\n      <!--SEO-GRID-END-->");
  else if (/<div class="grid" id="productGrid"><\/div>/.test(html)) html = html.replace('<div class="grid" id="productGrid"></div>', '<div class="grid" id="productGrid"><!--SEO-GRID-START-->' + grid + "\n      <!--SEO-GRID-END--></div>");
  else console.log("WARNING: could not find #productGrid in index.html");
  if (/<!--SEO-LD-START-->/.test(html)) html = html.replace(/<!--SEO-LD-START-->[\s\S]*?<!--SEO-LD-END-->/, ldTag);
  else html = html.replace("</head>", "  " + ldTag + "\n</head>");
  if (!/product-links\.js/.test(html)) html = html.replace("</body>", '  <script src="/product-links.js" defer></script>\n</body>');
  write("index.html", html);
}

(async () => {
  const local = loadLocalConfig();
  let products = (await getProducts(local)).filter((p) => p && p.name && p.price != null);
  products = products.map((p) => Object.assign({}, p, { id: p.id }));
  console.log("Building " + products.length + " product page(s)");
  // clean old product pages
  let previousUrls = {}; try { previousUrls = JSON.parse(read("products/index.json")); } catch (e) { /* first run */ }
  fs.rmSync(path.join(ROOT, "products"), { recursive: true, force: true });
  const imgMap = {};
  for (const p of products) {
    const slug = slugify(p);
    const list = (Array.isArray(p.images) && p.images.length ? p.images : [p.image]).filter(Boolean).slice(0, 4);
    const saved = [];
    const baseName = (seoFor(p) && seoFor(p).imageBase) || slug;
    for (let i = 0; i < list.length; i++) saved.push(await saveImage(list[i], baseName + (i ? "-" + (i + 1) : ""), p.id + "#" + i + "#" + list[i]));
    imgMap[p.id] = saved; p._img = saved[0] || "/assets/placeholder.svg";
  }
  let reviews = [];
  const hook = process.env.SEO_SHEET_URL || (local.config.sheetWebhookUrl || "").trim();
  if (hook) { try { const d = await (await fetch(hook + "?action=reviews", { signal: AbortSignal.timeout(30000) })).json(); if (d && d.ok && Array.isArray(d.reviews)) reviews = d.reviews; } catch (e) { console.log("Reviews not loaded: " + e.message); } }
  for (const p of products) write("products/" + slugify(p) + "/index.html", productPage(p, slugify(p), imgMap[p.id].length ? imgMap[p.id] : ["/assets/placeholder.svg"], products, reviews, hook));
  write("products/index.json", JSON.stringify(Object.fromEntries(products.map((p) => [String(p.id), "/products/" + slugify(p) + "/"]))) + "\n");
  patchHome(products);
  // remove photos that are no longer used, keep the manifest
  try {
    const dir = path.join(ROOT, "images/products");
    if (fs.existsSync(dir)) fs.readdirSync(dir).forEach((f) => { if (f !== "manifest.json" && !usedFiles.has("images/products/" + f)) fs.rmSync(path.join(dir, f)); });
    for (const k of Object.keys(manifest)) if (!usedFiles.has(manifest[k])) delete manifest[k];
    write(MAN, JSON.stringify(manifest, null, 2) + "\n");
  } catch (e) { console.log("cleanup skipped: " + e.message); }
  const today = new Date().toISOString().slice(0, 10);
  const urls = [`  <url>\n    <loc>${SITE}/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>`].concat(products.map((p) =>
    `  <url>\n    <loc>${SITE}/products/${slugify(p)}/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n` +
    imgMap[p.id].filter((u) => u.startsWith("/")).map((u) => `    <image:image><image:loc>${esc(absUrl(u))}</image:loc><image:title>${esc(p.name)}</image:title></image:image>\n`).join("") + `  </url>`));
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`);
  // Tell Bing/Yandex (IndexNow) about NEW product pages. Google finds pages through the sitemap and Search Console.
  try {
    const key = require("crypto").createHash("sha1").update(SITE + "-indexnow").digest("hex").slice(0, 32);
    write(key + ".txt", key);
    const fresh = products.filter((p) => !previousUrls[String(p.id)] || previousUrls[String(p.id)] !== "/products/" + slugify(p) + "/").map((p) => SITE + "/products/" + slugify(p) + "/");
    if (fresh.length && !process.env.SEO_NO_PING) {
      const r = await fetch(process.env.INDEXNOW_URL || "https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ host: "otakuoriginals.shop", key, keyLocation: SITE + "/" + key + ".txt", urlList: fresh }) });
      console.log("IndexNow: told search engines about " + fresh.length + " new page(s) (status " + r.status + ")");
    }
  } catch (e) { console.log("IndexNow skipped: " + e.message); }
  console.log("Done.");
})();
