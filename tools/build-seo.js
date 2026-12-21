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

let SEO = {}; try { SEO = JSON.parse(read("data/seo-keywords.json")).products || {}; } catch (e) { SEO = {}; }
const T = require("../assets/product-template.js")({ site: SITE, seo: SEO });
const { productPage, slugify, seoFor, esc, inr, absUrl, cleanSlug } = T;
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
