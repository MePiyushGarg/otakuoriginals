/* =====================================================================
   OtakuOriginals — BLOG PAGE BUILDER (runs on GitHub right after the blog writer)
   Reads data/blog/posts.json and writes:
     blog/index.html         the blog home (all posts)
     blog/<slug>/index.html  one page per post (Article schema, product link cards, sources)
     blog/feed.xml           RSS feed
     index.html              "Latest from the blog" strip (between <!--BLOG-START--> and <!--BLOG-END-->)
     sitemap.xml             blog URLs added
   To hide a post: set "hidden": true on it in data/blog/posts.json and run the workflow again.
   ===================================================================== */
const fs = require("fs"), path = require("path");
const { ROOT, SITE, read, write, loadPosts, getProducts, template, productImage } = require("./blog-lib.js");
const T = template(); const { esc, inr, absUrl } = T;
const fmt = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const day = (d) => String(d).slice(0, 10);

const CSS = `:root{--ink:#111;--accent:#e63946;--muted:#666;--soft:#e6e6e6;--r:4px;--display:'Space Grotesk',system-ui,sans-serif;--body:'Inter',system-ui,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}html{background:#fafafa}
body{font-family:var(--body);color:var(--ink);line-height:1.7;-webkit-font-smoothing:antialiased;overflow-x:hidden;background:#fafafa radial-gradient(circle,rgba(17,17,17,.13) 1.3px,transparent 1.8px) 0 0/18px 18px}
a{color:inherit}h1,h2,h3,.brand{font-family:var(--display);letter-spacing:-.02em}
.bar{position:sticky;top:0;z-index:30;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 18px;background:#fff;border-bottom:2px solid var(--ink)}
.brand{font-weight:700;font-size:1.3rem;text-decoration:none}.brand span{color:var(--accent)}
.lnk{display:inline-block;font-weight:600;font-size:.9rem;padding:8px 14px;border:2px solid var(--ink);border-radius:var(--r);background:#fff;text-decoration:none}.lnk:hover{background:var(--ink);color:#fff}
.wrap{max-width:820px;margin:0 auto;padding:16px 18px 40px}.wide{max-width:1100px}
.crumb{font-size:.84rem;color:var(--muted);margin:6px 0 16px}
h1{font-size:clamp(1.7rem,4.4vw,2.6rem);line-height:1.15;margin:6px 0 10px}
.meta{font-size:.86rem;color:var(--muted);margin-bottom:16px}.tag{display:inline-block;border:2px solid var(--ink);background:#fff;font-size:.72rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em;padding:2px 8px;margin-right:6px}
.hero{display:block;width:100%;max-height:420px;object-fit:contain;background:#fff;border:2px solid var(--ink);box-shadow:6px 6px 0 var(--ink);margin:8px 0 22px}
.post{background:#fff;border:2px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:24px}
.post h2{font-size:1.4rem;margin:26px 0 8px}.post p{margin:0 0 14px;color:#222}.post ul{margin:0 0 14px 22px}.post li{margin:4px 0}
.post a{color:var(--accent);font-weight:600}.post a:hover{text-decoration:underline}
.box{background:#fff;border:2px solid var(--ink);box-shadow:4px 4px 0 var(--ink);padding:20px;margin-top:26px}.box h2{font-size:1.25rem;margin-bottom:12px}
.pc{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:14px}
.pc a,.cards a{border:2px solid var(--ink);background:#fff;display:flex;flex-direction:column;text-decoration:none;transition:transform .15s,box-shadow .15s}
.pc a:hover,.cards a:hover{transform:translate(-2px,-2px);box-shadow:5px 5px 0 var(--ink)}
.pc img{width:100%;aspect-ratio:1/1;object-fit:contain;background:#fff;border-bottom:2px solid var(--ink)}
.pc span{padding:9px 11px;font-size:.88rem;font-weight:600;line-height:1.3}.pc b{display:block;font-family:var(--display);font-size:1.05rem;margin-top:3px}
.src{font-size:.88rem;color:var(--muted);padding-left:20px}.src li{margin:4px 0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:18px}
.cards img{width:100%;aspect-ratio:16/10;object-fit:contain;background:#fff;border-bottom:2px solid var(--ink)}
.cards .c{padding:14px}.cards h2,.cards h3{font-size:1.1rem;line-height:1.25;margin:6px 0}.cards p{font-size:.9rem;color:#333;line-height:1.5}
.foot{margin-top:30px;padding:22px 18px;text-align:center;background:var(--ink);color:#ddd;font-size:.85rem}.foot a{color:#fff}
@media(max-width:600px){.post{padding:16px}}`;
const FONT = '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">';
const head = (title, desc, url, extra, ld) => `<!DOCTYPE html>
<html lang="en-IN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:site_name" content="OtakuOriginals"><meta property="og:locale" content="en_IN"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}">${extra}
<meta name="twitter:card" content="summary_large_image"><link rel="alternate" type="application/rss+xml" title="OtakuOriginals blog" href="${SITE}/blog/feed.xml">
<link rel="icon" href="/favicon.ico?v=2" sizes="any">${FONT}<style>${CSS}</style>
${ld.map((x) => '<script type="application/ld+json">' + JSON.stringify(x) + "</script>").join("\n")}
</head><body>
<div class="bar"><a href="/" class="brand">Otaku<span>Originals</span></a><span><a class="lnk" href="/blog/">Blog</a> <a class="lnk" href="/#shop">Shop all</a></span></div>`;
const foot = `<div class="foot">© OtakuOriginals, Patiala · <a href="/">Home</a> · <a href="/blog/">Blog</a> · <a href="https://wa.me/919115521711">WhatsApp us</a></div></body></html>`;

(async () => {
  const posts = loadPosts().filter((p) => !p.hidden).sort((a, b) => (a.date < b.date ? 1 : -1));
  const products = (await getProducts()).map((p) => Object.assign({}, p, { slug: T.slugify(p) }));
  const byId = Object.fromEntries(products.map((p) => [String(p.id), p]));
  fs.rmSync(path.join(ROOT, "blog"), { recursive: true, force: true });
  if (!posts.length) { console.log("No blog posts yet."); }

  const card = (p, h) => `<a href="/blog/${p.slug}/">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy">` : ""}<div class="c"><span class="tag">${p.type === "news" ? "News" : "Guide"}</span><${h}>${esc(p.title)}</${h}><p>${esc(p.description)}</p><div class="meta">${fmt(p.date)}</div></div></a>`;

  for (const p of posts) {
    const url = SITE + "/blog/" + p.slug + "/";
    const linked = (p.productIds || []).map((i) => byId[String(i)]).filter(Boolean);
    const ld = [
      { "@context": "https://schema.org", "@type": "Article", headline: p.title, description: p.description, datePublished: p.date, dateModified: p.updated || p.date, inLanguage: "en-IN",
        image: [absUrl(p.image)], mainEntityOfPage: url, keywords: (p.tags || []).join(", "),
        author: { "@type": "Organization", name: "OtakuOriginals", url: SITE }, publisher: { "@type": "Organization", name: "OtakuOriginals", url: SITE, logo: { "@type": "ImageObject", url: SITE + "/assets/apple-touch-icon.png" } } },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" }, { "@type": "ListItem", position: 2, name: "Blog", item: SITE + "/blog/" }, { "@type": "ListItem", position: 3, name: p.title, item: url }] }
    ];
    const html = head(p.title + " | OtakuOriginals Blog", p.description, url, `<meta property="og:type" content="article"><meta property="og:image" content="${esc(absUrl(p.image))}"><meta property="article:published_time" content="${esc(p.date)}">`, ld) + `
<div class="wrap"><nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> › <a href="/blog/">Blog</a> › ${esc(p.title)}</nav>
<article><span class="tag">${p.type === "news" ? "News" : "Guide"}</span><h1>${esc(p.title)}</h1>
<div class="meta">By OtakuOriginals · <time datetime="${esc(p.date)}">${fmt(p.date)}</time></div>
${p.image ? `<img class="hero" src="${esc(p.image)}" alt="${esc(p.title)}" width="800" height="420">` : ""}
<div class="post">${p.html}</div></article>
${linked.length ? `<section class="box"><h2>Products mentioned in this post</h2><div class="pc">${linked.map((x) => `<a href="/products/${x.slug}/"><img src="${esc(productImage(x))}" alt="${esc(x.name)}" loading="lazy"><span>${esc(x.name)}<b>${inr(x.price)}</b></span></a>`).join("")}</div></section>` : ""}
${p.sources && p.sources.length ? `<section class="box"><h2>Sources</h2><ul class="src">${p.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="nofollow noopener">${esc(s.title)}</a></li>`).join("")}</ul></section>` : ""}
</div>` + foot;
    write("blog/" + p.slug + "/index.html", html);
  }

  const listLd = { "@context": "https://schema.org", "@type": "Blog", name: "OtakuOriginals Blog", url: SITE + "/blog/", description: "Anime news, collecting guides and merch ideas from OtakuOriginals, Patiala.",
    blogPost: posts.slice(0, 20).map((p) => ({ "@type": "BlogPosting", headline: p.title, url: SITE + "/blog/" + p.slug + "/", datePublished: p.date })) };
  write("blog/index.html", head("Anime News, Guides & Merch Ideas | OtakuOriginals Blog", "Anime news, collecting and display guides and gift ideas for fans in India, from the OtakuOriginals store in Patiala.", SITE + "/blog/", `<meta property="og:type" content="website">`, [listLd]) + `
<div class="wrap wide"><nav class="crumb" aria-label="Breadcrumb"><a href="/">Home</a> › Blog</nav><h1>OtakuOriginals Blog</h1><p class="meta">Anime news, guides and merch ideas for fans in India.</p>
${posts.length ? `<div class="cards">${posts.map((p) => card(p, "h2")).join("")}</div>` : "<p>First posts are on the way. Check back soon!</p>"}</div>` + foot);

  write("blog/feed.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>OtakuOriginals Blog</title><link>${SITE}/blog/</link><description>Anime news, guides and merch ideas</description><language>en-IN</language>\n` +
    posts.slice(0, 30).map((p) => `<item><title>${esc(p.title)}</title><link>${SITE}/blog/${p.slug}/</link><guid>${SITE}/blog/${p.slug}/</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><description>${esc(p.description)}</description></item>`).join("\n") + `\n</channel></rss>\n`);

  /* home page strip: latest 3 posts */
  try {
    let html = read("index.html");
    const strip = posts.length ? `<!--BLOG-START--><section class="container" id="blogStrip" style="padding:34px 0"><style>#blogStrip .bs{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;margin-top:14px}#blogStrip a.bc{border:2px solid #111;background:#fff;text-decoration:none;color:#111;display:flex;flex-direction:column;transition:transform .15s,box-shadow .15s}#blogStrip a.bc:hover{transform:translate(-2px,-2px);box-shadow:5px 5px 0 #111}#blogStrip img{width:100%;aspect-ratio:16/10;object-fit:contain;background:#fff;border-bottom:2px solid #111}#blogStrip .t{padding:12px 14px}#blogStrip h3{font-size:1.02rem;line-height:1.3;margin:0 0 4px}#blogStrip small{color:#666}</style><div class="section-head"><h2>Latest from the blog</h2></div><div class="bs">${posts.slice(0, 3).map((p) => `<a class="bc" href="/blog/${p.slug}/">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy">` : ""}<div class="t"><h3>${esc(p.title)}</h3><small>${fmt(p.date)}</small></div></a>`).join("")}</div><p style="margin-top:14px"><a href="/blog/"><strong>Read all posts →</strong></a></p></section><!--BLOG-END-->` : "<!--BLOG-START--><!--BLOG-END-->";
    if (/<!--BLOG-START-->/.test(html)) html = html.replace(/<!--BLOG-START-->[\s\S]*?<!--BLOG-END-->/, strip);
    else html = html.replace(/(\s*<!-- =+ FAQ =+ -->)/, "\n  " + strip + "\n$1");
    if (!/href="\/blog\/"/.test(html.replace(/<!--BLOG-START-->[\s\S]*?<!--BLOG-END-->/, ""))) html = html.replace('<li><a href="#faq">FAQ</a></li>', '<li><a href="/blog/">Blog &amp; News</a></li>\n          <li><a href="#faq">FAQ</a></li>');
    write("index.html", html);
  } catch (e) { console.log("Home strip skipped: " + e.message); }

  /* sitemap: drop old blog URLs, add current ones */
  try {
    let sm = read("sitemap.xml").replace(/\s*<url>\s*<loc>[^<]*\/blog\/[^<]*<\/loc>[\s\S]*?<\/url>/g, "");
    const urls = [{ u: SITE + "/blog/", d: posts[0] ? day(posts[0].date) : day(new Date().toISOString()), pr: "0.6" }].concat(posts.map((p) => ({ u: SITE + "/blog/" + p.slug + "/", d: day(p.updated || p.date), pr: "0.7" })));
    sm = sm.replace("</urlset>", urls.map((x) => `  <url>\n    <loc>${x.u}</loc>\n    <lastmod>${x.d}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${x.pr}</priority>\n  </url>`).join("\n") + "\n</urlset>");
    write("sitemap.xml", sm);
  } catch (e) { console.log("Sitemap not updated: " + e.message); }

  /* tell Bing/Yandex about posts we have not announced yet */
  try {
    const key = require("crypto").createHash("sha1").update(SITE + "-indexnow").digest("hex").slice(0, 32);
    let seen = {}; try { seen = JSON.parse(read("data/blog/pinged.json")); } catch (e) { seen = {}; }
    const fresh = posts.filter((p) => !seen[p.slug]).map((p) => SITE + "/blog/" + p.slug + "/");
    if (fresh.length && !process.env.SEO_NO_PING) {
      const r = await fetch(process.env.INDEXNOW_URL || "https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ host: "otakuoriginals.shop", key, keyLocation: SITE + "/" + key + ".txt", urlList: fresh.concat([SITE + "/blog/"]) }) });
      console.log("IndexNow: told search engines about " + fresh.length + " new post(s) (status " + r.status + ")");
      if (r.ok || r.status === 202) { posts.forEach((p) => { seen[p.slug] = 1; }); write("data/blog/pinged.json", JSON.stringify(seen) + "\n"); }
    }
  } catch (e) { console.log("IndexNow skipped: " + e.message); }
  console.log("Blog built: " + posts.length + " post(s).");
})().catch((e) => { console.log("Blog build stopped: " + e.message); process.exit(0); });
