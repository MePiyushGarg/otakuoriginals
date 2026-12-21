/* =====================================================================
   OtakuOriginals - "IS THIS PAGE LIVE ON GOOGLE?" CHECK (runs 3 times a day on GitHub)
   For every product page it asks Google Search Console (URL Inspection, free):
   is this page indexed (can people find it on Google)?
     - YES  -> nothing to do (checked again only every 3 days)
     - NO   -> re-sends the sitemap to Google and pings Bing/Yandex (IndexNow),
               and saves the reason Google gives, in data/index-status.json
   Needs the same secret as the rank check: GSC_SERVICE_ACCOUNT.
   For the "re-send sitemap" step the service account must be an Owner/Full user in Search Console;
   if it is only Restricted, the check still works and that step is skipped.
   Without the secret it only pings IndexNow for pages it has never pinged.
   ===================================================================== */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = process.cwd();
const OUT = path.join(ROOT, "data", "index-status.json");
const SITE = "https://otakuoriginals.shop";
const TOKEN_URL = process.env.GSC_TOKEN_URL || "https://oauth2.googleapis.com/token";
const INSPECT = process.env.GSC_INSPECT_URL || "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const SITES_API = process.env.GSC_API_BASE || "https://searchconsole.googleapis.com/webmasters/v3/sites/";
const RECHECK_OK_DAYS = 3;
const b64 = (x) => Buffer.from(x).toString("base64url");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getToken(sa, scope) {
  const now = Math.floor(Date.now() / 1000);
  const claim = { iss: sa.client_email, scope, aud: TOKEN_URL, iat: now, exp: now + 3000 };
  const unsigned = b64(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64(JSON.stringify(claim));
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const r = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(30000),
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + unsigned + "." + sig });
  const d = await r.json();
  if (!d.access_token) throw new Error("Google sign-in failed: " + (d.error_description || d.error || r.status));
  return d.access_token;
}

async function inspect(token, siteUrl, url) {
  const r = await fetch(INSPECT, { method: "POST", signal: AbortSignal.timeout(60000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ inspectionUrl: url, siteUrl }) });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || ("HTTP " + r.status));
  const x = (d.inspectionResult || {}).indexStatusResult || {};
  return { indexed: x.verdict === "PASS" || /indexed/i.test(x.coverageState || "") && !/not indexed|^URL is unknown|Crawled - currently not|Discovered - currently not/i.test(x.coverageState || ""),
    state: x.coverageState || x.verdict || "unknown", lastCrawl: x.lastCrawlTime || "", pageFetch: x.pageFetchState || "", googleCanonical: x.googleCanonical || "" };
}

async function indexNow(urls) {
  if (!urls.length || process.env.SEO_NO_PING) return 0;
  const key = crypto.createHash("sha1").update(SITE + "-indexnow").digest("hex").slice(0, 32);
  try {
    const r = await fetch(process.env.INDEXNOW_URL || "https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ host: "otakuoriginals.shop", key, keyLocation: SITE + "/" + key + ".txt", urlList: urls }) });
    console.log("IndexNow: pinged " + urls.length + " page(s) (status " + r.status + ")");
    return r.status;
  } catch (e) { console.log("IndexNow skipped: " + e.message); return 0; }
}

(async () => {
  let idx = {};
  try { idx = JSON.parse(fs.readFileSync(path.join(ROOT, "products", "index.json"), "utf8")); } catch (e) { console.log("No product pages yet."); return; }
  const urls = Object.keys(idx).map((id) => ({ id, url: SITE + idx[id] }));
  let old = {}; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) { /* first run */ }
  const out = { updated: new Date().toISOString(), pages: {} };
  const now = Date.now(), day = 864e5;
  for (const u of urls) out.pages[u.id] = Object.assign({ url: u.url }, (old.pages || {})[u.id] || {}, { url: u.url });

  const raw = process.env.GSC_SERVICE_ACCOUNT; let sa = null;
  if (raw) { try { sa = JSON.parse(raw); } catch (e) { console.log("GSC_SERVICE_ACCOUNT is not valid JSON."); } }
  if (!sa) {
    const never = urls.filter((u) => !out.pages[u.id].lastPing || now - Date.parse(out.pages[u.id].lastPing) > day).map((u) => u.url);
    if (await indexNow(never)) never.forEach((x) => { const id = urls.find((u) => u.url === x).id; out.pages[id].lastPing = new Date().toISOString(); });
    console.log("Google check skipped: GSC_SERVICE_ACCOUNT is not set (see the setup steps).");
  } else {
    try {
      const token = await getToken(sa, "https://www.googleapis.com/auth/webmasters.readonly");
      const sites = process.env.GSC_SITE ? [process.env.GSC_SITE] : ["sc-domain:otakuoriginals.shop", SITE + "/"];
      let site = null, missing = [];
      for (const u of urls) {
        const p = out.pages[u.id];
        if (p.indexed && p.checked && now - Date.parse(p.checked) < RECHECK_OK_DAYS * day) { continue; }   // already live on Google: leave it alone
        let res = null;
        for (const s of (site ? [site] : sites)) { try { res = await inspect(token, s, u.url); site = s; break; } catch (e) { p.error = e.message; } }
        if (!res) { console.log("  " + u.url + ": could not check (" + p.error + ")"); continue; }
        delete p.error; Object.assign(p, res, { checked: new Date().toISOString() });
        console.log("  " + u.url + ": " + (res.indexed ? "LIVE on Google" : "NOT on Google yet (" + res.state + ")"));
        if (!res.indexed) missing.push(u.url);
        await sleep(400);
      }
      if (missing.length && site) {
        let submitted = false;
        try {
          const wtoken = await getToken(sa, "https://www.googleapis.com/auth/webmasters");
          const r = await fetch(SITES_API + encodeURIComponent(site) + "/sitemaps/" + encodeURIComponent(SITE + "/sitemap.xml"), { method: "PUT", headers: { Authorization: "Bearer " + wtoken }, signal: AbortSignal.timeout(30000) });
          submitted = r.ok; console.log("Sitemap re-sent to Google (status " + r.status + ")");
        } catch (e) { console.log("Sitemap re-send skipped: " + e.message); }
        missing.forEach((x) => { const p = out.pages[urls.find((u) => u.url === x).id]; p.lastAttempt = new Date().toISOString(); p.attempts = (p.attempts || 0) + 1; p.sitemapSent = submitted; });
        if (await indexNow(missing)) missing.forEach((x) => { out.pages[urls.find((u) => u.url === x).id].lastPing = new Date().toISOString(); });
      }
      const live = Object.values(out.pages).filter((p) => p.indexed).length;
      console.log(live + " of " + urls.length + " product pages are live on Google.");
    } catch (e) { console.log("Google check failed (old data kept): " + e.message); }
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
})();
