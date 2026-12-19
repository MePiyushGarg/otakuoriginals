/* =====================================================================
   OtakuOriginals — GOOGLE RANK CHECK (runs every day on GitHub)
   Reads your real numbers from Google Search Console (free official API):
   for each product page: how often it showed in Google (impressions), clicks,
   average position, and the searches people used.
   Saves them in data/rank-history.json. tools/seo-agent.js uses them to improve pages.

   Needs one GitHub secret:  GSC_SERVICE_ACCOUNT  (the Google service-account key, JSON text)
   and that service account's email added as a user in Search Console.
   Without it this script does nothing and nothing breaks.
   ===================================================================== */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = process.cwd();
const OUT = path.join(ROOT, "data", "rank-history.json");
const SITE = "https://otakuoriginals.shop";
const TOKEN_URL = process.env.GSC_TOKEN_URL || "https://oauth2.googleapis.com/token";
const API = process.env.GSC_API_BASE || "https://searchconsole.googleapis.com/webmasters/v3/sites/";
const b64 = (x) => Buffer.from(x).toString("base64url");

async function getToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const claim = { iss: sa.client_email, scope: "https://www.googleapis.com/auth/webmasters.readonly", aud: TOKEN_URL, iat: now, exp: now + 3000 };
  const unsigned = b64(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64(JSON.stringify(claim));
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(30000),
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + unsigned + "." + sig });
  const d = await r.json();
  if (!d.access_token) throw new Error("Google sign-in failed: " + (d.error_description || d.error || r.status));
  return d.access_token;
}
const iso = (d) => d.toISOString().slice(0, 10);

async function query(token, site, start, end) {
  const r = await fetch(API + encodeURIComponent(site) + "/searchAnalytics/query", { method: "POST", signal: AbortSignal.timeout(60000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ startDate: start, endDate: end, dimensions: ["page", "query"], rowLimit: 5000, dataState: "final" }) });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || ("HTTP " + r.status));
  return d.rows || [];
}

(async () => {
  const raw = process.env.GSC_SERVICE_ACCOUNT;
  if (!raw) { console.log("Rank check skipped: GSC_SERVICE_ACCOUNT is not set (see the setup steps)."); return; }
  let sa; try { sa = JSON.parse(raw); } catch (e) { console.log("Rank check skipped: GSC_SERVICE_ACCOUNT is not valid JSON."); return; }
  let urlToId = {};
  try { const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "products", "index.json"), "utf8")); for (const id of Object.keys(idx)) urlToId[SITE + idx[id]] = id; } catch (e) { console.log("No products/index.json yet; run the SEO agent once first."); return; }
  try {
    const token = await getToken(sa);
    const end = new Date(Date.now() - 2 * 864e5), start = new Date(end.getTime() - 13 * 864e5);        // Search Console data is about 2 days behind
    let rows = null, used = "";
    for (const site of (process.env.GSC_SITE ? [process.env.GSC_SITE] : ["sc-domain:otakuoriginals.shop", SITE + "/"])) {
      try { rows = await query(token, site, iso(start), iso(end)); used = site; break; } catch (e) { console.log("  " + site + ": " + e.message); }
    }
    if (!rows) { console.log("Could not read Search Console. Check that the service-account email is added as a user there."); return; }
    const per = {};
    for (const id of Object.values(urlToId)) per[id] = { impressions: 0, clicks: 0, w: 0, queries: [] };
    for (const r of rows) {
      const page = r.keys[0].replace(/[?#].*$/, ""), id = urlToId[page]; if (!id) continue;
      const o = per[id]; o.impressions += r.impressions; o.clicks += r.clicks; o.w += r.position * r.impressions;
      o.queries.push({ q: r.keys[1], impressions: r.impressions, clicks: r.clicks, position: Math.round(r.position * 10) / 10 });
    }
    let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) { /* first run */ }
    const today = iso(new Date()), out = { updated: new Date().toISOString(), site: used, products: {} };
    for (const id of Object.keys(per)) {
      const o = per[id], cur = { impressions: o.impressions, clicks: o.clicks, position: o.impressions ? Math.round(o.w / o.impressions * 10) / 10 : 0, ctr: o.impressions ? Math.round(o.clicks / o.impressions * 1000) / 10 : 0,
        queries: o.queries.sort((a, b) => b.impressions - a.impressions).slice(0, 15), from: iso(start), to: iso(end) };
      const hist = ((old.products || {})[id] || {}).history || [];
      const h = hist.filter((x) => x.date !== today).concat([{ date: today, impressions: cur.impressions, clicks: cur.clicks, position: cur.position }]).slice(-60);
      out.products[id] = { current: cur, history: h };
      console.log("#" + id + ": " + cur.impressions + " impressions, " + cur.clicks + " clicks, position " + (cur.position || "-"));
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  } catch (e) { console.log("Rank check failed (old data kept): " + e.message); }
})();
