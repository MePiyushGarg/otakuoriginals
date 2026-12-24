/* Shared helpers for the blog tools (runs on GitHub, no installs needed) */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = process.cwd();
const SITE = "https://otakuoriginals.shop";
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(ROOT, f)), { recursive: true }); fs.writeFileSync(path.join(ROOT, f), s); };
const POSTS = "data/blog/posts.json";
function loadPosts() { try { const d = JSON.parse(read(POSTS)); return Array.isArray(d.posts) ? d.posts : []; } catch (e) { return []; } }
function savePosts(posts) { write(POSTS, JSON.stringify({ posts }, null, 2) + "\n"); }
function loadLocal() {
  const ctx = { STORE_CONFIG: {}, window: {} }; vm.createContext(ctx);
  vm.runInContext(read("products.js") + "\n;this.__P = typeof PRODUCTS!=='undefined'?PRODUCTS:[]; this.__C = STORE_CONFIG;", ctx);
  try { vm.runInContext("var REELS=[];" + read("settings.js").replace(/^const /gm, "var ") + "\n;this.__C2 = STORE_CONFIG;", ctx); } catch (e) { /* optional */ }
  return { products: ctx.__P, config: ctx.__C2 || ctx.__C };
}
async function getProducts() {
  const local = loadLocal();
  const url = process.env.SEO_SHEET_URL || (local.config.sheetWebhookUrl || "").trim();
  let list = local.products;
  if (url) {
    try {
      const d = await (await fetch(url + "?action=products", { signal: AbortSignal.timeout(30000) })).json();
      if (d && d.ok && d.managed && Array.isArray(d.products) && d.products.length) list = d.products;
    } catch (e) { console.log("Sheet not reachable (" + e.message + "); using products.js"); }
  }
  return list.filter((p) => p && p.name && p.price != null);
}
function template() {
  let SEO = {}; try { SEO = JSON.parse(read("data/seo-keywords.json")).products || {}; } catch (e) { SEO = {}; }
  return require("../assets/product-template.js")({ site: SITE, seo: SEO });
}
/* the photo of a product as saved on this site by build-seo.js (falls back to the original link) */
function productImage(p) {
  let man = {}; try { man = JSON.parse(read("images/products/manifest.json")); } catch (e) { man = {}; }
  const list = (Array.isArray(p.images) && p.images.length ? p.images : [p.image]).filter(Boolean);
  const key = list.length ? p.id + "#0#" + list[0] : "";
  if (key && man[key] && fs.existsSync(path.join(ROOT, man[key]))) return "/" + man[key];
  return list[0] || "/assets/placeholder.svg";
}
module.exports = { ROOT, SITE, read, write, loadPosts, savePosts, getProducts, template, productImage };
