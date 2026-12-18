/* =====================================================================
   OtakuOriginals — SEO KEYWORD AGENT (runs twice a day on GitHub)
   1. Reads your live products from the Google Sheet.
   2. Asks Google's public search suggestions what people really type
      (e.g. "anime action figure india", "buy anime poster online").
   3. Picks the best keyword for each product and writes
      data/seo-keywords.json  (SEO title, meta description, image name, alt text).
   4. tools/build-seo.js then uses that file to build the pages.

   SAFETY RULES (on purpose):
   - Your real product name in the Sheet is NEVER changed (orders and stock use it).
   - The product PAGE keeps your own description first; the agent only adds plain sentences after it.
   - A product's SEO text is kept for at least 14 days, so Google sees stable pages.
   - Franchise names are used only if YOU already wrote them in that product's name/description; words like "official" or "licensed" are never used.
   - If Google can't be reached, the old data is kept.
   ===================================================================== */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = process.cwd();
const OUT = path.join(ROOT, "data", "seo-keywords.json");
const HOLD_DAYS = 14;
const SUGGEST = process.env.SEO_SUGGEST_URL || "https://suggestqueries.google.com/complete/search";

/* ALWAYS blocked: words that claim the product is official, plus maker brands (they imply an authentic product) and adult words */
const ALWAYS = ["official","licensed","genuine","authentic","original japan","hentai","nsfw","bandai","good smile","hot toys","funko","sanrio","crunchyroll","shonen jump"];
/* FRANCHISE names: used ONLY when YOU already wrote them in that product's own name or description.
   The agent never adds a franchise name to a product that does not already mention it. */
const FRANCHISE = ["naruto","sasuke","itachi","kakashi","boruto","one piece","luffy","zoro","sanji","nami","straw hat","goku","vegeta","dragon ball","dbz","saiyan","demon slayer","tanjiro","nezuko","zenitsu","jujutsu","gojo","sukuna","itadori","attack on titan","eren","levi","my hero academia","deku","bakugo","pokemon","pikachu","bleach","ichigo","hunter x hunter","gon","killua","chainsaw man","denji","spy x family","anya","tokyo ghoul","kaneki","death note","fullmetal","sailor moon","evangelion","studio ghibli","totoro","hello kitty","marvel","dc comics","disney","nintendo"];
const STOP = new Set(["the","a","an","of","for","and","with","in","on","to","set","pack","pcs","piece","cm","mm","style","display","replica","size","new","best"]);
const CAT_SEED = { "Action Figures": "anime action figure", "Posters": "anime poster", "Stickers": "anime stickers", "Anime Merch": "anime merchandise" };

const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const norm = (s) => " " + String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
const has = (t, b) => t.includes(" " + b.replace(/[^a-z0-9]+/g, " ") + " ");
const ownTerms = (p) => { const t = norm(p.name + " " + (p.description || "")); return FRANCHISE.filter((f) => has(t, f)); };   // franchise names the owner already used
const blocked = (s, ok) => { const t = norm(s); return ALWAYS.some((b) => has(t, b)) || FRANCHISE.some((f) => !(ok || []).includes(f) && has(t, f)); };
const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
const titleCase = (s) => words(s).map((w) => w === "india" ? "India" : w[0].toUpperCase() + w.slice(1)).join(" ");
const slug = (s) => words(s).join("-");

function loadLocal() {
  const ctx = { STORE_CONFIG: {} }; vm.createContext(ctx);
  vm.runInContext(read("products.js") + "\n;this.__P = PRODUCTS; this.__C = STORE_CONFIG;", ctx);
  try { vm.runInContext("var REELS=[];" + read("settings.js").replace(/^const /gm, "var ") + "\n;this.__C2 = STORE_CONFIG;", ctx); } catch (e) { /* optional */ }
  return { products: ctx.__P, config: ctx.__C2 || ctx.__C };
}
async function getProducts(local) {
  const url = process.env.SEO_SHEET_URL || (local.config.sheetWebhookUrl || "").trim();
  if (url) {
    try {
      const d = await (await fetch(url + "?action=products", { signal: AbortSignal.timeout(30000) })).json();
      if (d && d.ok && d.managed && Array.isArray(d.products) && d.products.length) return d.products;
    } catch (e) { console.log("Sheet not reachable: " + e.message); }
  }
  return local.products;
}
async function suggest(q) {
  try {
    const u = SUGGEST + "?client=firefox&hl=en&gl=in&q=" + encodeURIComponent(q);
    const r = await fetch(u, { signal: AbortSignal.timeout(15000), headers: { "User-Agent": "Mozilla/5.0" } });
    const d = await r.json();
    return Array.isArray(d[1]) ? d[1].map(String) : [];
  } catch (e) { return null; }
}

function seedsFor(p, ok) {
  const cat = CAT_SEED[p.category] || "anime merchandise";
  const own = words(p.name).filter((w) => !STOP.has(w) && !blocked(w, ok) && w.length > 2 && !/^\d+$/.test(w)).slice(0, 4).join(" ");
  const seeds = [cat + " india", "buy " + cat + " online india", cat + " online"];
  if (own && !cat.includes(own)) seeds.push((own + " " + cat).trim(), own + " india");
  return { cat, seeds };
}
async function research(p) {
  const ok = ownTerms(p);
  const { cat, seeds } = seedsFor(p, ok);
  const relevant = new Set(words(cat).concat(words(p.name)).filter((w) => !STOP.has(w) && !blocked(w, ok) && w.length > 2));
  const noun = words(cat).pop();
  const score = new Map(); let reached = 0;
  for (const s of seeds) {
    const list = await suggest(s); if (list === null) continue; reached++;
    list.forEach((c, i) => {
      c = words(c).filter((w, k, a) => w !== a[k - 1]).join(" "); const n = words(c).length;
      if (n < 2 || n > 6 || blocked(c, ok)) return;
      if (!words(c).some((w) => relevant.has(w))) return;
      if (!words(c).some((w) => w.slice(0, 5) === noun.slice(0, 5)) && !ok.some((f) => has(norm(c), f))) return;   // must be about this kind of product
      let pts = (list.length - i) + 1;
      if (/\bindia\b/.test(c)) pts += 3;
      if (/\b(buy|online|price|shop|store)\b/.test(c)) pts += 2;
      score.set(c, (score.get(c) || 0) + pts);
    });
  }
  if (!reached) return null;                                    // Google unreachable
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  return { cat, ranked };
}

function fitTitle(name, primary) {
  const tryList = [name + " | " + titleCase(primary), name + " | Buy Online India", name];
  return (tryList.find((t) => t.length <= 60) || name).replace(/\s+/g, " ");
}
function fitDesc(p, primary, secondary) {
  const base = String(p.description || "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
  const parts = ["Buy " + p.name + " online in India", base, secondary[0] ? "Shop " + secondary[0] : "", "Free delivery, UPI & Cash on Delivery"].filter(Boolean);
  let d = ""; for (const x of parts) { const next = (d ? d + ". " : "") + x; if (next.length > 155) break; d = next; }
  return d + ".";
}

const CAT_ONE = { "Action Figures": "action figure", "Posters": "poster", "Stickers": "sticker pack", "Anime Merch": "anime merchandise item" };
/* The text shown on the product page. Your own description always comes first, unchanged; we only add honest, plain sentences after it. */
function pageText(p, primary) {
  const base = String(p.description || "").replace(/\s+/g, " ").trim();
  const kind = CAT_ONE[p.category] || "anime merchandise item";
  const parts = [];
  if (base) parts.push(/[.!?]$/.test(base) ? base : base + ".");
  parts.push(p.name + " is " + (/^[aeiou]/.test(kind) ? "an " : "a ") + kind + " you can buy online in India from OtakuOriginals.");
  if (!base.toLowerCase().includes(primary)) parts.push("Looking for " + primary + "? Order today with free delivery across India.");
  parts.push("Pay by UPI for an extra 5% off, or choose Cash on Delivery.");
  return parts.join(" ");
}

(async () => {
  const local = loadLocal();
  const products = (await getProducts(local)).filter((p) => p && p.name);
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) { /* first run */ }
  const out = { updated: new Date().toISOString(), products: {} };
  const now = Date.now();
  for (const p of products) {
    const key = String(p.id), prev = (old.products || {})[key];
    const sig = [p.name, p.category, p.description].join("|");
    const fresh = prev && prev.sig === sig && now - Date.parse(prev.changed || 0) < HOLD_DAYS * 864e5;
    if (fresh) { out.products[key] = prev; console.log("#" + key + " kept (changed less than " + HOLD_DAYS + " days ago)"); continue; }
    if (p.seoKeyword) { out.products[key] = prev || {}; console.log("#" + key + " keyword set by you in admin: \"" + p.seoKeyword + "\""); continue; }
    const r = await research(p);
    if (!r || !r.ranked.length) { if (prev) out.products[key] = prev; console.log("#" + key + " no new keywords; keeping old"); continue; }
    const primary = r.ranked[0], secondary = r.ranked.slice(1, 5);
    const entry = { sig, name: p.name, primary, secondary, seoTitle: fitTitle(p.name, primary), metaDescription: fitDesc(p, primary, secondary), pageDescription: pageText(p, primary),
      imageBase: slug(primary) + "-" + p.id, altText: p.name + " - " + primary, changed: new Date().toISOString(), candidates: r.ranked.slice(0, 10) };
    const same = prev && prev.primary === primary && prev.seoTitle === entry.seoTitle;
    if (same) entry.changed = prev.changed;
    out.products[key] = entry;
    console.log("#" + key + " " + (same ? "unchanged" : "UPDATED") + " -> \"" + primary + "\"");
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
})();
