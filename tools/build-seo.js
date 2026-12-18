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
async function saveImage(url, base) {
  if (!/^https?:/i.test(url)) return url.replace(/^\.?\//, "/");          // already a file on this site
  try {
    const have = manifest[url];                                          // same photo as last time: just (re)name it, no download
    if (have && fs.existsSync(path.join(ROOT, have))) {
      const want = "images/products/" + base + path.extname(have);
      if (want !== have) { fs.renameSync(path.join(ROOT, have), path.join(ROOT, want)); manifest[url] = want; console.log("  renamed image -> " + want); }
      usedFiles.add(manifest[url]); return "/" + manifest[url];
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
    manifest[url] = file; usedFiles.add(file);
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
      "shippingDetails": { "@type": "OfferShippingDetails", "shippingRate": { "@type": "MonetaryAmount", "value": "0", "currency": "INR" }, "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "IN" },
        "deliveryTime": { "@type": "ShippingDeliveryTime", "handlingTime": { "@type": "QuantitativeValue", "minValue": 2, "maxValue": 4, "unitCode": "DAY" }, "transitTime": { "@type": "QuantitativeValue", "minValue": 4, "maxValue": 8, "unitCode": "DAY" } } },
      "hasMerchantReturnPolicy": { "@type": "MerchantReturnPolicy", "applicableCountry": "IN", "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow", "merchantReturnDays": 2, "returnMethod": "https://schema.org/ReturnByMail", "returnFees": "https://schema.org/FreeReturn" }
    }
  };
  if (p.originalPrice > p.price) o.offers.priceSpecification = undefined;
  return o;
}

function productPage(p, slug, imgs, all) {
  const seo = seoFor(p);
  const url = SITE + "/products/" + slug + "/";
  const off = p.originalPrice > p.price ? Math.round((p.originalPrice - p.price) / p.originalPrice * 100) : 0;
  const title = ((seo && seo.seoTitle) || (p.name + " | Buy Online in India")) + " | OtakuOriginals";
  const desc = (seo && seo.metaDescription) || (p.name + " (" + p.category + "). " + (p.description || "") + " Free delivery across India. Pay by UPI or Cash on Delivery.").replace(/\s+/g, " ").slice(0, 158);
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
    { "@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/" },
    { "@type": "ListItem", "position": 2, "name": p.category, "item": SITE + "/#shop" },
    { "@type": "ListItem", "position": 3, "name": p.name, "item": url } ] };
  const others = all.filter((x) => x.id !== p.id).slice(0, 4);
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
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${esc(absUrl(imgs[0] || "/assets/og-image.png"))}">
<meta property="product:price:amount" content="${p.price}"><meta property="product:price:currency" content="INR">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico?v=2" sizes="any"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=2">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css?v=15">
<style>.pp{max-width:1000px;margin:0 auto;padding:30px 20px 60px}.pp-grid{display:grid;grid-template-columns:1fr 1fr;gap:34px;align-items:start}.pp-img img{width:100%;border:2px solid #111;box-shadow:6px 6px 0 #111;background:#fff;aspect-ratio:4/5;object-fit:cover}.pp-thumbs{display:flex;gap:8px;margin-top:12px}.pp-thumbs img{width:70px;height:88px;object-fit:cover;border:2px solid #111}.pp h1{font-size:clamp(1.6rem,4vw,2.3rem);line-height:1.15;margin:6px 0 12px}.pp-price{display:flex;gap:10px;align-items:baseline;margin:10px 0}.pp-price b{font-size:1.9rem}.pp-price s{color:#666}.pp ul{list-style:disc;padding-left:20px;margin:12px 0}.pp .btn{margin:6px 8px 6px 0}.pp-bar{display:flex;justify-content:space-between;align-items:center;padding:14px 20px;border-bottom:2px solid #111;background:#fff}.pp-more{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;margin-top:14px}.pp-more a{border:2px solid #111;background:#fff;padding:10px;font-size:.9rem}.pp-more img{width:100%;aspect-ratio:4/5;object-fit:cover;margin-bottom:6px}@media(max-width:720px){.pp-grid{grid-template-columns:1fr}}</style>
<script type="application/ld+json">${JSON.stringify(productJsonLd(p, url, imgs))}</script>
<script type="application/ld+json">${JSON.stringify(crumbs)}</script>
</head>
<body>
<div class="pp-bar"><a href="/" class="brand">Otaku<span>Originals</span></a><a href="/#shop" class="btn btn-ghost">Shop all</a></div>
<main class="pp">
<nav aria-label="Breadcrumb" class="muted small"><a href="/">Home</a> › <a href="/#shop">${esc(p.category)}</a> › ${esc(p.name)}</nav>
<div class="pp-grid">
  <div class="pp-img">
    <img src="${esc(imgs[0] || "/assets/placeholder.svg")}" alt="${esc((seo && seo.altText) || (p.name + " - " + p.category + " by OtakuOriginals India"))}" width="800" height="1000">
    ${imgs.length > 1 ? `<div class="pp-thumbs">${imgs.slice(1).map((u, i) => `<img src="${esc(u)}" alt="${esc(((seo && seo.altText) || p.name) + " - photo " + (i + 2))}" loading="lazy" width="70" height="88">`).join("")}</div>` : ""}
  </div>
  <div>
    <span class="card-cat">${esc(p.category)}${p.badge ? " · " + esc(p.badge) : ""}</span>
    <h1>${esc(p.name)}</h1>
    <div class="pp-price"><b>${inr(p.price)}</b>${off ? `<s>${inr(p.originalPrice)}</s><span class="badge off" style="position:static">-${off}%</span>` : ""}</div>
    <p><strong>${p.inStock === false ? "Currently out of stock" : "In stock"}</strong> · Free delivery across India · Extra 5% off on UPI</p>
    <p>${esc((seo && seo.pageDescription) || p.description || "")}</p>
    <ul><li>Free delivery on every order, anywhere in India</li><li>Pay by UPI or Cash on Delivery</li><li>Dispatched in 2-4 working days, delivered in about 4-8 working days</li><li>Damaged or wrong item? Replacement help within 48 hours on WhatsApp</li></ul>
    <a class="btn btn-primary" href="/#shop">Order now →</a>
    <a class="btn btn-ghost" href="https://wa.me/919115521711?text=${encodeURIComponent("Hi OtakuOriginals, I want to buy: " + p.name)}" rel="noopener">Ask on WhatsApp</a>
  </div>
</div>
${others.length ? `<h2 style="margin-top:40px">More from OtakuOriginals</h2><div class="pp-more">${others.map((o) => `<a href="/products/${slugify(o)}/"><img src="${esc(o._img || "/assets/placeholder.svg")}" alt="${esc(o.name)}" loading="lazy">${esc(o.name)}<br><b>${inr(o.price)}</b></a>`).join("")}</div>` : ""}
</main>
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
  fs.rmSync(path.join(ROOT, "products"), { recursive: true, force: true });
  const imgMap = {};
  for (const p of products) {
    const slug = slugify(p);
    const list = (Array.isArray(p.images) && p.images.length ? p.images : [p.image]).filter(Boolean).slice(0, 4);
    const saved = [];
    const baseName = (seoFor(p) && seoFor(p).imageBase) || slug;
    for (let i = 0; i < list.length; i++) saved.push(await saveImage(list[i], baseName + (i ? "-" + (i + 1) : "")));
    imgMap[p.id] = saved; p._img = saved[0] || "/assets/placeholder.svg";
  }
  for (const p of products) write("products/" + slugify(p) + "/index.html", productPage(p, slugify(p), imgMap[p.id], products));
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
  console.log("Done.");
})();
