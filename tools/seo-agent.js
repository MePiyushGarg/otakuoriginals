/* =====================================================================
   OtakuOriginals — SEO KEYWORD AGENT (runs twice a day on GitHub)
   1. Reads your live products from the Google Sheet.
   2. Asks Google's public search suggestions what people really type
      (e.g. "anime action figure india", "buy anime poster online").
   3. Picks the best keyword for each product and writes
      data/seo-keywords.json  (SEO title, meta description, image name, alt text).
   4. If a free GEMINI_API_KEY is set, the AI writes better title/description/bullets (with safety checks).
   5. Every run it also reads data/rank-history.json (real Google Search Console numbers from tools/rank-check.js).
      A page that Google does not show, or ranks low, gets a new keyword or new wording after 14 days.
   6. tools/build-seo.js then uses that file to build the pages.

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

function fitTitle(name, primary, variant, price) {
  const v = variant || 0;
  const tryList = v % 2 === 1
    ? ["Buy " + name + " Online India" + (price ? " - Rs " + price : ""), "Buy " + name + " Online | Free Delivery", name + " | Buy Online India", name]
    : [name + " | " + titleCase(primary), name + " | Buy Online India", name];
  return (tryList.find((t) => t.length <= 60) || name).replace(/\s+/g, " ");
}
function fitDesc(p, primary, secondary, variant) {
  const base = String(p.description || "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
  const parts = (variant || 0) % 2 === 1
    ? [p.name + " - Rs " + p.price + ", free delivery all over India", base, "Pay by UPI (extra 5% off) or Cash on Delivery", secondary[0] ? "Shop " + secondary[0] : ""].filter(Boolean)
    : ["Buy " + p.name + " online in India", base, secondary[0] ? "Shop " + secondary[0] : "", "Free delivery, UPI & Cash on Delivery"].filter(Boolean);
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

/* ---------- optional AI writer (Gemini). Needs the free key GEMINI_API_KEY; without it the rule-based text above is used ---------- */
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_URL = process.env.GEMINI_URL || ("https://generativelanguage.googleapis.com/v1beta/models/" + (process.env.GEMINI_MODEL || "gemini-flash-latest") + ":generateContent");
async function aiWrite(p, primary, secondary, perf) {
  if (!GEMINI_KEY) return null;
  const facts = { name: p.name, category: p.category, price: p.price, mrp: p.originalPrice || null, description: p.description || "", highlights: p.highlights || "", specs: p.specs || "" };
  const prompt = [
    "You write SEO text for an Indian online store (OtakuOriginals, anime merchandise, free delivery in India, UPI or Cash on Delivery).",
    "PRODUCT FACTS (the ONLY facts you may use): " + JSON.stringify(facts),
    "TARGET KEYWORD: " + primary + ". Other related searches: " + secondary.join("; ") + ".",
    perf ? "GOOGLE DATA for this page (last 14 days): " + JSON.stringify({ impressions: perf.impressions, clicks: perf.clicks, position: perf.position, topQueries: (perf.queries || []).slice(0, 8) }) + ". Improve the wording to do better for these real searches." : "",
    "RULES: Never invent sizes, materials, quality claims, ratings or stock. Never write the words official, licensed, genuine, authentic. Use a franchise or character name only if it is already in the product name. No keyword stuffing; read naturally for a shopper in India.",
    'Return JSON only: {"seoTitle": string max 60 chars, "metaDescription": string max 155 chars, "pageDescription": string 2-4 sentences that START with the existing description text, "highlights": array of 3-5 short bullet strings using only the facts above (empty array if there are not enough facts)}'
  ].filter(Boolean).join("\n");
  try {
    const r = await fetch(GEMINI_URL + (GEMINI_URL.includes("?") ? "&" : "?") + "key=" + encodeURIComponent(GEMINI_KEY), {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.4 } }) });
    const d = await r.json();
    const txt = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts[0].text;
    const o = JSON.parse(txt);
    const ok = (t, max) => typeof t === "string" && t.trim().length > 10 && t.length <= max && !blocked(t, ownTerms(p));
    if (!ok(o.seoTitle, 62) || !ok(o.metaDescription, 160) || !ok(o.pageDescription, 900)) throw new Error("AI text did not pass the safety check");
    const hl = Array.isArray(o.highlights) ? o.highlights.map(String).filter((h) => h.length > 3 && h.length < 140 && !blocked(h, ownTerms(p))).slice(0, 5) : [];
    return { seoTitle: o.seoTitle.trim(), metaDescription: o.metaDescription.trim(), pageDescription: o.pageDescription.trim(), highlights: hl.join("\n") };
  } catch (e) { console.log("  AI writer skipped (" + e.message + ")"); return null; }
}

/* ---------- what Google says about each page (written by tools/rank-check.js) ---------- */
function loadRank() { try { return JSON.parse(fs.readFileSync(path.join(ROOT, "data", "rank-history.json"), "utf8")).products || {}; } catch (e) { return {}; } }

/* Decide what to change for a product that already has SEO text, based on real Google data.
   Returns { action, primary?, variant?, reason } or null (leave it alone). */
function decide(prev, perf, ok) {
  const days = (Date.now() - Date.parse(prev.changed || 0)) / 864e5;
  if (days < HOLD_DAYS) return null;
  const tried = prev.tried || [prev.primary];
  if (!perf || perf.impressions == null) return null;                          // no Search Console data yet: change nothing
  if (perf.impressions < 5) {                                                  // Google is not showing this page at all
    const next = (prev.candidates || []).find((c) => !tried.includes(c));
    return next ? { action: "keyword", primary: next, reason: "Almost no Google impressions after " + Math.round(days) + " days: trying a new keyword" } : { action: "variant", reason: "No impressions and no new keywords left: trying different wording" };
  }
  const best = (perf.queries || []).filter((q) => q.impressions >= 5 && !blocked(q.q, ok) && q.q !== prev.primary && words(q.q).length >= 2 && words(q.q).length <= 7).sort((a, b) => b.impressions - a.impressions)[0];
  if (perf.position > 15 && best) return { action: "keyword", primary: best.q, reason: "Ranking position " + perf.position.toFixed(1) + ": targeting the search Google already links to this page (\"" + best.q + "\")" };
  if (perf.position <= 10 && perf.impressions >= 50 && perf.clicks / perf.impressions < 0.02) return { action: "variant", reason: "Good position (" + perf.position.toFixed(1) + ") but few clicks: trying a more clickable title" };
  return null;
}

(async () => {
  const local = loadLocal();
  const products = (await getProducts(local)).filter((p) => p && p.name);
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) { /* first run */ }
  const rank = loadRank();
  const out = { updated: new Date().toISOString(), products: {} };
  const now = Date.now();
  for (const p of products) {
    const key = String(p.id), prev = (old.products || {})[key];
    const sig = [p.name, p.category, p.description, p.highlights, p.specs].join("|");
    const perf = (rank[key] || {}).current;
    const ok = ownTerms(p);
    let plan = null;                                                           // what to do: {primary, variant, reason}
    if (prev && prev.sig === sig && prev.primary) {
      plan = decide(prev, perf, ok);
      if (!plan) { out.products[key] = prev; console.log("#" + key + " kept"); continue; }
    }
    if (p.seoKeyword) { out.products[key] = prev || {}; console.log("#" + key + " keyword set by you in admin: \"" + p.seoKeyword + "\""); continue; }
    let r = null, primary, variant = (prev && prev.variant) || 0, reason = "";
    if (plan && plan.action === "keyword") { primary = plan.primary; reason = plan.reason; r = { ranked: prev.candidates || [] }; }
    else if (plan && plan.action === "variant") { primary = prev.primary; variant += 1; reason = plan.reason; r = { ranked: prev.candidates || [] }; }
    else {
      r = await research(p);
      if (!r || !r.ranked.length) { if (prev) out.products[key] = prev; console.log("#" + key + " no keywords found; keeping old"); continue; }
      primary = r.ranked[0]; reason = prev ? "Product text changed: refreshed keywords" : "New product: first SEO set-up";
    }
    const secondary = r.ranked.filter((c) => c !== primary).slice(0, 4);
    const entry = { sig, name: p.name, primary, secondary, variant, seoTitle: fitTitle(p.name, primary, variant, p.price), metaDescription: fitDesc(p, primary, secondary, variant), pageDescription: pageText(p, primary),
      imageBase: slug(primary) + "-" + p.id, altText: p.name + " - " + primary, changed: new Date().toISOString(), candidates: r.ranked.slice(0, 10),
      tried: Array.from(new Set((prev && prev.tried || []).concat([primary]))), reason, source: "rules", log: ((prev && prev.log) || []).slice(-9) };
    const ai = await aiWrite(p, primary, secondary, perf);
    if (ai) { Object.assign(entry, ai); entry.source = "ai"; }
    entry.log.push({ date: entry.changed.slice(0, 10), primary, reason });
    out.products[key] = entry;
    console.log("#" + key + " UPDATED -> \"" + primary + "\" (" + entry.source + ") " + reason);
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
})();
