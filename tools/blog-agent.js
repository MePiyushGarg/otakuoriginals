/* =====================================================================
   OtakuOriginals — AI BLOG WRITER (runs on GitHub, 3 times a week)
   Writes ONE new post per run into data/blog/posts.json.
   - News posts: only for a franchise YOU already named in a product. Uses Gemini with Google Search
     so it can read the latest news, and lists its sources at the bottom of the post.
   - If no news can be found it writes an evergreen guide instead (collecting, display, gifting, care).
   - Every post links to 2-4 of your product pages.
   Needs the free secret GEMINI_API_KEY. Without it, nothing is written (no junk posts).
   SAFETY RULES: never states prices, discounts, stock, ratings or release dates it cannot source;
   never uses the words official / licensed / genuine / authentic; never uses a franchise name that is
   not in one of the linked products; copies no text from other sites (it writes its own words).
   ===================================================================== */
const { SITE, loadPosts, savePosts, getProducts, template, productImage } = require("./blog-lib.js");
const KEY = process.env.GEMINI_API_KEY || "";
const MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";
const URL_ = process.env.GEMINI_URL || ("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent");
const ALWAYS = ["official","licensed","genuine","authentic","original japan","hentai","nsfw","bandai","good smile","hot toys","funko","sanrio","crunchyroll","shonen jump"];
const FRANCHISE = ["naruto","sasuke","itachi","kakashi","boruto","one piece","luffy","zoro","sanji","goku","vegeta","dragon ball","demon slayer","tanjiro","nezuko","jujutsu kaisen","gojo","sukuna","attack on titan","eren","levi","my hero academia","deku","bleach","ichigo","chainsaw man","denji","spy x family","anya","solo leveling","death note","tokyo ghoul","fullmetal alchemist","hunter x hunter","one punch man","saitama","blue lock","haikyuu","black clover","fairy tail","sword art online","evangelion","pokemon","pikachu","studio ghibli","totoro","jojo","berserk","frieren","dandadan","kaiju no 8"];
const norm = (s) => " " + String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
const has = (t, b) => t.includes(" " + b.replace(/[^a-z0-9]+/g, " ") + " ");
const ownTerms = (p) => { const t = norm(p.name + " " + (p.description || "")); return FRANCHISE.filter((f) => has(t, f)); };
const bad = (text, ok) => { const t = norm(text); return ALWAYS.find((b) => has(t, b)) || FRANCHISE.find((f) => !ok.includes(f) && has(t, f)) || null; };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Tries several free Gemini models; if one says "quota", it waits and moves to the next. */
const MODELS = (process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []).concat(["gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"]).filter((m, i, a) => a.indexOf(m) === i);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gemini(prompt, grounded) {
  let lastErr = "";
  for (const model of MODELS) {
    const url = process.env.GEMINI_URL || ("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent");
    for (const withSearch of grounded ? [true, false] : [false]) {          // if the search tool is not allowed on the free plan, still write a guide
      const body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7 } };
      if (withSearch) body.tools = [{ google_search: {} }];
      let d, status;
      try { const r = await fetch(url + (url.includes("?") ? "&" : "?") + "key=" + encodeURIComponent(KEY), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120000) }); status = r.status; d = await r.json(); }
      catch (e) { lastErr = e.message; continue; }
      const c = d && d.candidates && d.candidates[0];
      if (c && c.content) {
        const text = c.content.parts.map((x) => x.text || "").join("");
        const chunks = (c.groundingMetadata && c.groundingMetadata.groundingChunks) || [];
        const sources = []; const seen = new Set();
        chunks.forEach((g) => { const w = g.web; if (w && w.uri && !seen.has(w.uri)) { seen.add(w.uri); sources.push({ url: w.uri, title: String(w.title || "Source").slice(0, 90) }); } });
        console.log("  model used: " + model + (withSearch ? " (with Google Search)" : ""));
        return { text, sources, searched: withSearch };
      }
      lastErr = (d && d.error && d.error.message || "status " + status).slice(0, 160);
      console.log("  " + model + (withSearch ? " + search" : "") + ": " + lastErr);
      if (/quota|rate|exhaust|429|unavailable|overload/i.test(lastErr + status)) await sleep(8000);
      if (/API key|permission|not valid|invalid/i.test(lastErr) && !/quota/i.test(lastErr)) throw new Error("Your GEMINI_API_KEY is not accepted: " + lastErr);
    }
  }
  throw new Error("Gemini gave no answer (" + lastErr + ")");
}

/* very small, safe markdown -> HTML: ## heading, - bullets, paragraphs, **bold**, [[product:ID]] */
function toHtml(md, byId) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\[\[product:(\d+)\]\]/g, (m, id) => { const p = byId[id]; return p ? '<a href="/products/' + p.slug + '/">' + esc(p.name) + "</a>" : ""; });
  const out = []; let list = [];
  const flush = () => { if (list.length) { out.push("<ul>" + list.map((x) => "<li>" + inline(x) + "</li>").join("") + "</ul>"); list = []; } };
  md.split(/\n+/).map((l) => l.trim()).filter(Boolean).forEach((l) => {
    if (/^#{2,3}\s+/.test(l)) { flush(); out.push("<h2>" + inline(l.replace(/^#+\s+/, "")) + "</h2>"); }
    else if (/^[-*]\s+/.test(l)) list.push(l.replace(/^[-*]\s+/, ""));
    else { flush(); out.push("<p>" + inline(l) + "</p>"); }
  });
  flush(); return out.join("\n");
}

(async () => {
  if (!KEY) { console.log("No GEMINI_API_KEY secret yet: no blog post written. Add the free key to turn the blog writer on."); return; }
  const T = template();
  const posts = loadPosts();
  const last = posts.filter((p) => !p.hidden).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (last && !process.env.FORCE && (Date.now() - Date.parse(last.date)) < 36 * 36e5) { console.log("A post was written less than 36 hours ago; skipping (set FORCE=1 to override)."); return; }
  const products = (await getProducts()).map((p) => Object.assign({}, p, { slug: T.slugify(p) }));
  const live = products.filter((p) => p.inStock !== false);
  if (live.length < 2) { console.log("Need at least 2 products in stock to write a post."); return; }
  const byId = Object.fromEntries(products.map((p) => [String(p.id), p]));
  /* pick the lead product: the one linked from the fewest posts so far */
  const count = {}; posts.forEach((p) => (p.productIds || []).forEach((i) => { count[i] = (count[i] || 0) + 1; }));
  const lead = live.slice().sort((a, b) => (count[a.id] || 0) - (count[b.id] || 0) || String(a.id).localeCompare(String(b.id)))[0];
  const terms = ownTerms(lead);
  const mates = live.filter((p) => p.id !== lead.id).sort((a, b) => (ownTerms(b).some((t) => terms.includes(t)) - ownTerms(a).some((t) => terms.includes(t))) || ((a.category === lead.category ? 0 : 1) - (b.category === lead.category ? 0 : 1))).slice(0, 3);
  const linked = [lead].concat(mates);
  const ok = Array.from(new Set(linked.flatMap(ownTerms)));
  const today = new Date().toISOString().slice(0, 10);
  const recentTitles = posts.slice(-12).map((p) => p.title);
  const facts = linked.map((p) => ({ id: p.id, name: p.name, category: p.category, description: (p.description || "").slice(0, 300), highlights: p.highlights || "" }));
  const wantNews = terms.length > 0;

  const rules = [
    "You write for the blog of OtakuOriginals, an Indian online store (Patiala) that sells anime merchandise. Readers are young anime fans in India.",
    "PRODUCTS YOU MAY LINK (use ONLY these facts about them): " + JSON.stringify(facts),
    "Link to each product naturally in the text with the marker [[product:ID]] (for example: a poster like [[product:" + lead.id + "]]). Use the marker for at least 2 different products. Do not write prices, discounts, stock, ratings, sizes or materials.",
    "Write 650 to 900 words in your OWN words, friendly and clear, with 3 to 5 sections that start with '## '. Short paragraphs. You may use '- ' bullet lists and **bold**. Never copy sentences from sources.",
    "Never use the words official, licensed, genuine or authentic. Do not mention other shops or brands. Use franchise or character names only if they appear in the product names above.",
    "Do not make up facts, dates, episode numbers or release dates. If you are not sure of something, leave it out.",
    "Do not repeat these recent titles: " + JSON.stringify(recentTitles),
    "OUTPUT FORMAT, exactly:\nTITLE: <max 60 characters, includes the main topic>\nDESC: <max 150 characters, meta description>\nTAGS: <3 to 5 lowercase tags separated by commas>\n---\n<the article in markdown>"
  ];
  const newsPrompt = rules.concat(["TODAY IS " + today + ". TASK: search the web for the LATEST news (last 30 days) about " + terms[0] + " (a new season, movie, game, event or announcement). Write a news-style article that explains what is new and what it means for fans, and ends with a short section on merchandise ideas for fans that links your products. Only report things you found in search results."]).join("\n");
  const guidePrompt = rules.concat(["TASK: write a helpful evergreen guide for Indian anime fans related to " + lead.category + " such as " + lead.name + " (for example collecting tips, how to display or care for it, or gift ideas). This is NOT news: do not claim anything is new or recent."]).join("\n");

  async function attempt(prompt, grounded, needSources) {
    let feedback = "";
    for (let i = 0; i < 3; i++) {
      try {
        const g = await gemini(prompt + (feedback ? "\nYOUR PREVIOUS ANSWER WAS REJECTED BECAUSE: " + feedback + ". Write it again and fix exactly that." : ""), grounded);
        if (needSources && (!g.searched || g.sources.length < 1)) throw new Error("no sources found for the news");
        const clean = g.text.replace(/\*\*(TITLE|DESC|TAGS):?\*\*:?/gi, "$1:").replace(/^#+\s*(TITLE|DESC|TAGS):/gim, "$1:").replace(/```[a-z]*\n?/g, "");
        const m = clean.match(/TITLE:\s*(.+)\n+\s*DESC(?:RIPTION)?:\s*(.+)\n+\s*TAGS:\s*(.+)\n+\s*(?:-{3,}|\*{3,}|_{3,})?\s*\n([\s\S]+)/i);
        if (!m) throw new Error("answer was not in the exact format TITLE / DESC / TAGS / --- / article");
        const title = m[1].trim().replace(/^["*# ]+|["*]+$/g, ""), desc = m[2].trim().replace(/^["*]+|["*]+$/g, ""), tags = m[3].split(",").map((t) => t.trim().toLowerCase().replace(/^#/, "")).filter(Boolean).slice(0, 5), body = m[4].trim();
        const words = body.split(/\s+/).length;
        const ids = Array.from(new Set((body.match(/\[\[product:(\d+)\]\]/g) || []).map((x) => x.replace(/\D/g, "")).filter((id) => byId[id] && linked.some((p) => String(p.id) === id))));
        if (title.length < 12 || title.length > 75) throw new Error("title was " + title.length + " characters (must be 12 to 70)");
        if (desc.length < 40 || desc.length > 170) throw new Error("DESC was " + desc.length + " characters (must be 50 to 155)");
        if (words < 350 || words > 1300) throw new Error("article had " + words + " words (must be 600 to 900)");
        if (ids.length < 2) throw new Error("it used fewer than 2 [[product:ID]] markers from the product list");
        const b = bad(title + " " + desc + " " + body, ok); if (b) throw new Error('it used the word or name "' + b + '" which is not allowed. Remove it and do not mention it');
        if (/(^|[^a-z])(rs\.?|inr)\s?\d|₹\s?\d|\d+\s?%\s?off/i.test(body)) throw new Error("it mentioned a price or discount. Remove every price");
        return { title, desc: desc.slice(0, 160), tags, body, ids, sources: g.sources.slice(0, 5) };
      } catch (e) { feedback = e.message; console.log("  try " + (i + 1) + " failed: " + e.message); }
    }
    return null;
  }
  let res = null, type = "guide";
  if (wantNews) { res = await attempt(newsPrompt, true, true); if (res) type = "news"; }
  if (!res) res = await attempt(guidePrompt, false, false);
  if (!res) { console.log("No post passed the safety checks this time. Nothing published."); return; }
  let slug = T.cleanSlug ? T.cleanSlug(res.title) : res.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  slug = slug.slice(0, 70).replace(/-$/, "");
  if (posts.some((p) => p.slug === slug)) slug += "-" + today.replace(/-/g, "");
  const post = { slug, title: res.title, description: res.desc, date: new Date().toISOString(), tags: res.tags, type, productIds: res.ids, image: productImage(byId[res.ids[0]]),
    html: toHtml(res.body, byId), sources: type === "news" ? res.sources : [] };
  posts.push(post); savePosts(posts);
  console.log("Wrote " + type + " post: " + post.title + "  ->  /blog/" + slug + "/");
})().catch((e) => { console.log("Blog writer stopped: " + e.message); });
