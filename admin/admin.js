/* =====================================================================
   OtakuOriginals — Admin console
   Login is checked on the server (Google Apps Script), not in this file.
   ===================================================================== */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
  const URL_ = (STORE_CONFIG.sheetWebhookUrl || "").trim();
  const TOKEN_KEY = "oo_admin_token";
  const state = { token: "", orders: [], products: [], discounts: [], reviews: [], stats: null, rvMode: "daily", rvFilter: "Pending", options: { categories: [], badges: [], custom: { categories: [], badges: [] } }, view: "overview", filter: "all", sel: null, editing: null, images: [], loaded: 0 };
  try { state.token = sessionStorage.getItem(TOKEN_KEY) || ""; } catch (e) { /* ignore */ }

  /* ---------- helpers ---------- */
  let toastT;
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600); }
  function ago(iso) {
    const t = Date.parse(iso); if (!t) return "";
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    const h = Math.round(m / 60); if (h < 24) return h + " hr ago";
    const d = Math.round(h / 24); if (d < 30) return d + " day" + (d > 1 ? "s" : "") + " ago";
    return new Date(t).toLocaleDateString("en-IN");
  }
  const phone91 = (p) => { const d = String(p || "").replace(/\D/g, ""); return d.length === 10 ? "91" + d : d; };

  const SAFE_TO_RETRY = { adminLogin: 1, adminOrders: 1, adminProducts: 1, adminDiscounts: 1 };
  async function api(payload, withToken = true) {
    if (!URL_) throw new Error("Your Google Sheet link is not set. Add sheetWebhookUrl in settings.js.");
    const body = JSON.stringify(withToken ? Object.assign({ token: state.token }, payload) : payload);
    let r, lastErr;
    for (let attempt = 0; attempt < (SAFE_TO_RETRY[payload.type] ? 2 : 1); attempt++) {
      if (attempt) await new Promise((res) => setTimeout(res, 1500));
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 35000);
      try { r = await fetch(URL_, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, signal: ctl.signal }); lastErr = null; break; }
      catch (e) { lastErr = e; }
      finally { clearTimeout(tm); }
    }
    if (lastErr) {
      throw new Error(lastErr.name === "AbortError"
        ? "Google is taking too long to answer. Wait a minute and try again."
        : "Google did not answer the sign-in request. Try again in a minute, or open this page in a private tab. If it keeps happening, check Apps Script > Executions for errors.");
    }
    let d;
    try { d = await r.json(); } catch (e) { throw new Error("Google did not return data. Open Deploy > Manage deployments, set access to Anyone, and deploy a New version."); }
    if (d && d.error === "unauthorized") { signOut("Your session ended. Please sign in again."); throw new Error("Session ended"); }
    return d;
  }

  /* ---------- connection check (login screen) ---------- */
  async function checkConn() {
    const box = $("#conn"), txt = $("#connText");
    const set = (s, m) => { box.dataset.s = s; txt.textContent = m; };
    if (!URL_) { set("bad", "Google Sheet link is not set. Add sheetWebhookUrl in settings.js on GitHub."); return; }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(URL_)) { set("bad", "The link in settings.js must look like https://script.google.com/macros/s/…/exec"); return; }
    try {
      const r = await fetch(URL_ + "?action=ping");
      const d = await r.json();
      if (!d || !d.version) set("warn", "Connected, but an OLD script version is running. In Apps Script: Deploy > Manage deployments > Edit > New version > Deploy.");
      else if (!d.adminReady) set("warn", "Connected, but ADMIN_USER / ADMIN_PASS are not set in Script properties.");
      else if (!d.googleReady) set("warn", "Admin ready. Customer sign-in is OFF: add GOOGLE_CLIENT_ID in Script properties. (You can still sign in here.)");
      else set("ok", "Connected to your Google Sheet (script v" + d.version + ")");
    } catch (e) { set("bad", "Cannot reach your Google script. Check the link ends with /exec and Deploy access is set to Anyone."); }
  }

  /* ---------- sign in / out ---------- */
  function showApp() { $("#loginView").hidden = true; $("#appView").hidden = false; go(state.view); loadAll(); }
  function signOut(msg) {
    state.token = ""; try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
    closeDrawer(); $("#appView").hidden = true; $("#loginView").hidden = false; $("#pass").value = "";
    $("#loginErr").textContent = msg || ""; checkConn();
  }
  $("#pwToggle").addEventListener("click", () => {
    const p = $("#pass"), show = p.type === "password"; p.type = show ? "text" : "password"; $("#pwToggle").textContent = show ? "Hide" : "Show";
  });
  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#loginBtn"); $("#loginErr").textContent = ""; btn.disabled = true; btn.textContent = "Signing in…";
    const slow = setTimeout(() => { btn.textContent = "Still working… (first sign-in can take 20 seconds)"; }, 6000);
    try {
      const d = await api({ type: "adminLogin", user: $("#user").value.trim(), pass: $("#pass").value.trim() }, false);
      if (d && d.ok && d.token) {
        state.token = d.token; try { sessionStorage.setItem(TOKEN_KEY, d.token); } catch (x) { /* ignore */ }
        $("#pass").value = ""; showApp();
      } else $("#loginErr").textContent = (d && d.error) || "Could not sign in.";
    } catch (err) { $("#loginErr").textContent = err.message; }
    clearTimeout(slow); btn.disabled = false; btn.textContent = "Sign in";
  });
  $("#logoutBtn").addEventListener("click", async () => { try { await api({ type: "adminLogout" }); } catch (e) { /* ignore */ } signOut(""); });
  $("#refreshBtn").addEventListener("click", () => loadAll(true));

  /* ---------- data ---------- */
  async function loadAll(manual) {
    try {
      const [o, p, d, rv, st] = await Promise.all([api({ type: "adminOrders" }), api({ type: "adminProducts" }), api({ type: "adminDiscounts" }), api({ type: "adminReviews" }), api({ type: "adminStats" })]);
      state.stats = (st && st.stats) || null;
      state.reviews = (rv && rv.reviews) || [];
      state.orders = (o && o.orders) || []; state.products = (p && p.products) || []; state.discounts = (d && d.discounts) || [];
      if (p && p.options) state.options = p.options;
      state.loaded = Date.now(); render(); if (manual) toast("Updated");
    } catch (err) { if (err.message !== "Session ended") toast(err.message); }
  }

  /* ---------- order stages ---------- */
  function stage(o) {
    const r = o.rank, cod = String(o.method || "").toUpperCase() === "COD";
    if (r <= 3) return { k: "aband", t: "Abandoned", c: "gray", sub: o.status };
    if (r === 4) return cod ? { k: "new", t: "New COD order", c: "blue" } : { k: "new", t: "UPI app opened", c: "amber", sub: "Check your UPI app" };
    if (r === 5) return cod ? { k: "new", t: "New COD order", c: "blue" } : { k: "new", t: "Paid? Verify", c: "amber", sub: "Customer says paid" };
    if (r === 6) return { k: "confirmed", t: "Confirmed", c: "green" };
    if (r === 7) return { k: "shipped", t: "Shipped", c: "purple" };
    if (r === 8) return { k: "delivered", t: "Delivered", c: "green" };
    return { k: "cancelled", t: "Cancelled", c: "red" };
  }
  const isOrder = (o) => o.rank >= 4;
  const isAband = (o) => o.rank <= 3;
  const FILTERS = [["all", "All"], ["new", "New"], ["confirmed", "Confirmed"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["cancelled", "Cancelled"]];

  /* ---------- navigation ---------- */
  const TITLES = {
    overview: ["Overview", "What needs your attention right now."],
    orders: ["Orders", "Real orders. Verify the payment in your UPI app, then confirm and ship."],
    discounts: ["Discounts", "Create offers for everyone or private voucher codes for creators and customers."],
    reviews: ["Customer love", "Approve or decline reviews. Only approved reviews show on your store."],
    products: ["Products", "Manage what your store sells."],
    abandoned: ["Abandoned checkouts", "Customers who started checking out but did not finish."],
    drafts: ["Draft orders", "Orders you create yourself, then confirm and ship."],
    collections: ["Collections", "Your product categories."],
    inventory: ["Inventory", "Mark products in or out of stock, quickly."],
    customers: ["Customers", "Everyone who ordered, built from your orders."],
    segments: ["Segments", "Customer groups made automatically."],
    reports: ["Reports", "Sales, funnel, cities and best sellers."],
    live: ["Live view", "What is happening on your store right now."],
    blog: ["Blog posts", "Posts written by the AI blog writer."],
    seo: ["Google & SEO pages", "Is each product page live on Google, and how it ranks."]
  };
  const SECTION = { overview: "vOverview", orders: "vOrders", abandoned: "vAband", drafts: "vDrafts", products: "vProducts", collections: "vCollections", inventory: "vInventory", customers: "vCustomers", segments: "vSegments", discounts: "vDiscounts", reviews: "vReviews", reports: "vReports", live: "vLive", seo: "vSeo", blog: "vBlog" };
  function go(v) {
    state.view = v; state.filter = "all"; $("#orderSearch").value = "";
    $$("#nav [data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
    $$("#nav .grp").forEach((g) => { const has = !!g.querySelector('[data-view="' + v + '"]'); g.classList.toggle("hasOn", has); if (has) g.classList.add("open"); });
    closeMenu(); clearInterval(state.liveT);
    if (v === "live") state.liveT = setInterval(() => { if (state.view === "live" && !document.hidden) loadAll(); }, 30000);
    $("#viewTitle").textContent = TITLES[v][0]; $("#viewSub").textContent = TITLES[v][1];
    Object.keys(SECTION).forEach((k) => { $("#" + SECTION[k]).hidden = k !== v; });
    render(); window.scrollTo(0, 0);
  }
  $("#nav").addEventListener("click", (e) => {
    const gh = e.target.closest(".gh"); if (gh) { gh.parentNode.classList.toggle("open"); return; }
    const b = e.target.closest("[data-view]"); if (b) go(b.dataset.view);
  });
  function openMenu() { $("#side").classList.add("open"); $("#sideScrim").hidden = false; document.body.style.overflow = "hidden"; }
  function closeMenu() { const s = $("#side"); if (!s.classList.contains("open")) return; s.classList.remove("open"); $("#sideScrim").hidden = true; document.body.style.overflow = state.sel ? "hidden" : ""; }
  $("#burger").addEventListener("click", openMenu); $("#sideClose").addEventListener("click", closeMenu); $("#sideScrim").addEventListener("click", closeMenu);
  document.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go); });

  function render() {
    const nNew = state.orders.filter((o) => o.rank === 4 || o.rank === 5).length;
    $("#nOrders").textContent = state.orders.filter(isOrder).length; $("#nOrders").classList.toggle("hot", nNew > 0);
    $("#nDisc").textContent = state.discounts.filter((d) => d.state === "active").length; $("#nProducts").textContent = state.products.length;
    const nPend = state.reviews.filter((r) => r.status === "Pending").length; $("#nReviews").textContent = nPend; $("#nReviews").classList.toggle("hot", nPend > 0);
    $("#updated").textContent = state.loaded ? "Updated " + new Date(state.loaded).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "";
    $("#nAband").textContent = state.orders.filter(isAband).length;
    const V = state.view;
    if (V === "overview") renderOverview(); else if (V === "products") renderProducts(); else if (V === "discounts") renderDiscounts(); else if (V === "reviews") renderReviews();
    else if (V === "orders") renderOrders(); else if (RENDER_MORE[V]) RENDER_MORE[V]();
    if (state.sel) renderDrawer();
  }

  /* ---------- rows ---------- */
  function row(o) {
    const st = stage(o);
    return `<div class="row" data-open="${esc(o.id)}" tabindex="0">
      <div><div class="r-name">${esc(o.name || "(no name yet)")}</div><div class="r-sub">${esc(o.phone)} · ${esc(o.id)}</div></div>
      <div class="r-items">${esc(o.items) || "—"}</div>
      <div class="r-amt"><b>${inr(o.total)}</b><span class="r-sub">${esc(o.method || "")}</span></div>
      <div class="r-stage"><span class="badge ${st.c}">${esc(st.t)}</span><span class="r-sub">${st.sub ? esc(st.sub) + " · " : ""}${esc(ago(o.updated))}</span></div>
    </div>`;
  }
  document.addEventListener("click", (e) => { const r = e.target.closest("[data-open]"); if (r) openDrawer(r.dataset.open); });
  document.addEventListener("keydown", (e) => { if (e.key === "Enter") { const r = e.target.closest("[data-open]"); if (r) openDrawer(r.dataset.open); } });

  /* ---------- overview ---------- */
  function pctDelta(cur, prev) {
    if (!prev) return cur ? `<span class="delta up">new</span>` : "";
    const p = Math.round((cur - prev) / prev * 100);
    return `<span class="delta ${p >= 0 ? "up" : "down"}">${p >= 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`;
  }
  function renderOverview() {
    const O = state.orders;
    const fresh = O.filter((o) => o.rank === 4 || o.rank === 5), live = state.discounts.filter((d) => d.state === "active");
    const S = state.stats;
    if (S) {
      const L = S.lifetime, P = S.periods, aov = L.orders ? Math.round(L.revenue / L.orders) : 0;
      const pendAmt = S.pending.amount;
      $("#kpis").innerHTML = [
        ["Lifetime revenue", inr(L.revenue), L.orders + " confirmed orders", "hero"],
        ["This month", inr(P.thisMonth.revenue) + pctDelta(P.thisMonth.revenue, P.lastMonth.revenue), P.thisMonth.orders + " orders · last month " + inr(P.lastMonth.revenue), ""],
        ["Today", inr(P.today.revenue) + pctDelta(P.today.revenue, P.yesterday.revenue), P.today.orders + " orders · yesterday " + inr(P.yesterday.revenue), ""],
        ["Needs verifying", fresh.length, inr(pendAmt) + " waiting to be confirmed", fresh.length ? "alert" : ""]
      ].map((k) => `<div class="kpi ${k[3]}"><span>${k[0]}</span><b>${k[1]}</b><small>${k[2]}</small></div>`).join("");
      $("#kpis2").innerHTML = [
        ["Last 7 days", inr(P.last7.revenue), P.last7.orders + " orders"],
        ["Last 30 days", inr(P.last30.revenue), P.last30.orders + " orders"],
        ["Average order value", inr(aov), "per confirmed order"],
        ["Delivered revenue", inr(S.delivered.revenue), S.delivered.orders + " delivered"],
        ["Cancelled", S.cancelled.orders, inr(S.cancelled.amount) + " not counted"],
        ["Customers", S.customers, S.repeat + " came back to buy again · " + inr(L.discounts) + " given as discounts"]
      ].map((k) => `<div class="kpi"><span>${k[0]}</span><b>${k[1]}</b><small>${k[2]}</small></div>`).join("");
      drawRevenue(S);
      const m = S.methods, tot = (m.UPI.revenue + m.COD.revenue) || 1;
      $("#ovMix").innerHTML = `<div class="mix"><i style="width:${m.UPI.revenue / tot * 100}%;background:#e63946"></i><i style="width:${m.COD.revenue / tot * 100}%;background:#0f172a"></i></div>
        <div class="mixrow"><span><i class="dot" style="background:#e63946"></i>UPI</span><span><b>${inr(m.UPI.revenue)}</b> · ${m.UPI.orders} orders</span></div>
        <div class="mixrow"><span><i class="dot" style="background:#0f172a"></i>Cash on Delivery</span><span><b>${inr(m.COD.revenue)}</b> · ${m.COD.orders} orders</span></div>`;
      $("#ovTop").innerHTML = S.top.length ? S.top.map((t) => `<div class="trow"><span>${esc(t.name)}</span><span><b>${t.qty} sold</b> · ${inr(t.revenue)}</span></div>`).join("") : `<div class="empty">No sales yet.</div>`;
    } else {
      $("#kpis").innerHTML = `<div class="kpi"><span>Dashboard</span><b>—</b><small>Could not load revenue. Update your Apps Script to v3.5 and press Refresh.</small></div>`;
      $("#kpis2").innerHTML = ""; $("#revChart").innerHTML = ""; $("#ovMix").innerHTML = ""; $("#ovTop").innerHTML = "";
    }
    $("#ovNew").innerHTML = fresh.length ? fresh.slice(0, 6).map(row).join("") : `<div class="empty">Nothing to verify. 🎉</div>`;
    $("#ovDisc").innerHTML = live.length ? live.slice(0, 5).map(discRow).join("") : `<div class="empty">No discounts running. Create one in Discounts.</div>`;
  }
  function drawRevenue(S) {
    const daily = state.rvMode === "daily";
    const pts = daily ? S.daily.map((x) => ({ k: x.d, v: x.revenue, n: x.orders })) : S.monthly.map((x) => ({ k: x.m, v: x.revenue, n: x.orders }));
    if (!pts.length) { $("#revChart").innerHTML = `<div class="empty">No revenue yet.</div>`; return; }
    const max = Math.max.apply(null, pts.map((p) => p.v)) || 1;
    const lab = (k) => daily ? new Date(k + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : new Date(k + "-15").toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
    $("#revChart").innerHTML = `<div class="bars" role="img" aria-label="Revenue chart">${pts.map((p) => `<div class="bar ${p.v ? "" : "zero"}" tabindex="0" style="height:${Math.max(2, p.v / max * 100)}%" data-tip="${esc(lab(p.k))}: ${inr(p.v)} · ${p.n} order${p.n === 1 ? "" : "s"}"></div>`).join("")}</div>
      <div class="axis"><span>${esc(lab(pts[0].k))}</span><span>Peak ${inr(max)}</span><span>${esc(lab(pts[pts.length - 1].k))}</span></div>`;
  }
  $("#revToggle").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rmode]"); if (!b || !state.stats) return;
    state.rvMode = b.dataset.rmode; $$("#revToggle .chip").forEach((x) => x.classList.toggle("on", x === b)); drawRevenue(state.stats);
  });

  /* ---------- orders / abandoned ---------- */
  function renderOrders() {
    const ab = false;
    const base = state.orders.filter(isOrder);
    $("#chips").innerHTML = FILTERS.map(([k, l]) => {
      const n = k === "all" ? base.length : base.filter((o) => stage(o).k === k).length;
      return `<button class="chip ${state.filter === k ? "on" : ""}" data-f="${k}">${l}<b>${n}</b></button>`;
    }).join("");
    const q = $("#orderSearch").value.trim().toLowerCase();
    let list = base.filter((o) => ab || state.filter === "all" || stage(o).k === state.filter);
    if (q) list = list.filter((o) => (o.name + " " + o.phone + " " + o.id).toLowerCase().includes(q));
    $("#orderList").innerHTML = list.length ? list.map(row).join("") : `<div class="empty">No orders here yet.</div>`;
  }
  $("#chips").addEventListener("click", (e) => { const c = e.target.closest("[data-f]"); if (c) { state.filter = c.dataset.f; renderOrders(); } });
  $("#orderSearch").addEventListener("input", renderOrders);

  async function loadStats() { try { const s = await api({ type: "adminStats" }); if (s && s.stats) { state.stats = s.stats; if (state.view === "overview") renderOverview(); } } catch (e) { /* ignore */ } }

  /* ---------- export ---------- */
  const EXPORTS = [["all", "All orders"], ["new", "New (to verify)"], ["confirmed", "Confirmed"], ["shipped", "Shipped"], ["delivered", "Delivered"], ["cancelled", "Cancelled"]];
  $("#exportBtn").addEventListener("click", () => {
    $("#exportWhich").innerHTML = EXPORTS.map(([k, l]) => `<option value="${k}" ${k === state.filter ? "selected" : ""}>${l}</option>`).join("");
    $("#exportErr").textContent = ""; $("#exportModal").hidden = false;
  });
  const closeExport = () => { $("#exportModal").hidden = true; };
  $("#exportClose").addEventListener("click", closeExport); $("#exportCancel").addEventListener("click", closeExport);
  const csvCell = (v) => { let s = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  $("#exportGo").addEventListener("click", async () => {
    const btn = $("#exportGo"), err = $("#exportErr"); err.textContent = ""; btn.disabled = true; btn.textContent = "Preparing…";
    try {
      const d = await api({ type: "adminOrders", all: true });
      let list = ((d && d.orders) || []).filter(isOrder);
      const which = $("#exportWhich").value, range = $("#exportRange").value;
      if (which !== "all") list = list.filter((o) => stage(o).k === which);
      const now = new Date(), startOf = (x) => { const y = new Date(x); y.setHours(0, 0, 0, 0); return y; };
      if (range !== "all") {
        const from = range === "today" ? startOf(now) : range === "month" ? new Date(now.getFullYear(), now.getMonth(), 1) : new Date(startOf(now).getTime() - (Number(range) - 1) * 864e5);
        list = list.filter((o) => Date.parse(o.first) >= from.getTime());
      }
      if (!list.length) { err.textContent = "No orders match this choice."; return; }
      list.sort((a, b) => (a.first < b.first ? 1 : -1));
      const cols = [["Order ID", (o) => o.id], ["Placed on", (o) => (Date.parse(o.first) ? new Date(o.first).toLocaleString("en-IN") : "")], ["Stage", (o) => stage(o).t], ["Name", (o) => o.name], ["Phone", (o) => o.phone], ["Email", (o) => o.email],
        ["Street", (o) => o.street], ["Landmark", (o) => o.landmark], ["City", (o) => o.city], ["State", (o) => o.state], ["Pincode", (o) => o.pincode], ["Items", (o) => o.items], ["Item count", (o) => o.itemCount],
        ["Subtotal", (o) => o.subtotal], ["Offer discount", (o) => o.discount], ["Discount code", (o) => o.code], ["UPI discount", (o) => o.upiDiscount], ["Total", (o) => o.total],
        ["Payment method", (o) => (String(o.method).toUpperCase() === "COD" ? "COD" : "UPI")], ["UTR / ref", (o) => o.utr], ["Courier", (o) => o.courier], ["Tracking", (o) => o.tracking], ["Customer note", (o) => o.note], ["Follow-up notes", (o) => o.followup]];
      const csv = "\ufeff" + [cols.map((c) => csvCell(c[0])).join(",")].concat(list.map((o) => cols.map((c) => csvCell(c[1](o))).join(","))).join("\r\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a"); a.href = url; a.download = "otakuoriginals-" + which + "-orders-" + new Date().toISOString().slice(0, 10) + ".csv";
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(list.length + " orders exported"); closeExport();
    } catch (e) { err.textContent = e.message || "Could not export."; }
    finally { btn.disabled = false; btn.textContent = "Download CSV"; }
  });

  /* ---------- bulk labels ---------- */
  $("#labelsBtn").addEventListener("click", async () => {
    const list = state.orders.filter((o) => o.rank === 6).sort((a, b) => (a.first < b.first ? -1 : 1));
    if (!list.length) { toast("No confirmed orders waiting to ship."); return; }
    if (!confirm("Download labels for " + list.length + " confirmed order" + (list.length === 1 ? "" : "s") + " (oldest first)?")) return;
    const b = $("#labelsBtn"); b.disabled = true; const t = b.textContent; b.textContent = "Preparing…";
    try { await OOLabel.download(list, "labels-" + new Date().toISOString().slice(0, 10)); toast(list.length + " labels downloaded"); } catch (err) { toast(err.message || "Could not create labels"); }
    b.disabled = false; b.textContent = t;
  });

  /* ---------- order drawer ---------- */
  function openDrawer(id) { state.sel = id; $("#drawerWrap").hidden = false; document.body.style.overflow = "hidden"; renderDrawer(); }
  function closeDrawer() { state.sel = null; $("#drawerWrap").hidden = true; document.body.style.overflow = ""; }
  $("#drawerScrim").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeDrawer(); closeForm(); closeDiscountForm(); closeExport(); closeMenu(); } });

  function renderDrawer() {
    const o = state.orders.find((x) => x.id === state.sel); if (!o) { closeDrawer(); return; }
    const st = stage(o), cod = String(o.method || "").toUpperCase() === "COD";
    const addr = [o.street, o.landmark, o.city, o.state, o.pincode].filter(Boolean).join(", ");
    const aband = o.rank <= 3;
    const wa = "https://wa.me/" + phone91(o.phone) + "?text=" + encodeURIComponent(aband
      ? `Hi ${o.name || "there"}, this is Piyush from OtakuOriginals 👋 I saw you were placing an order${o.items ? " (" + o.items.split(";")[0] + ")" : ""} but it didn't go through. Can I help you complete it?`
      : o.rank === 6 ? `Hi ${o.name || "there"}, this is Piyush from OtakuOriginals 👋 your order ${o.id} is confirmed and we are packing it now. We will update you when it ships.`
      : o.rank === 7 ? `Hi ${o.name || "there"}, this is Piyush from OtakuOriginals 👋 your order ${o.id} has shipped!${o.courier ? " Courier: " + o.courier + "." : ""}${o.tracking ? " Tracking: " + o.tracking : ""}`
      : o.rank === 8 ? `Hi ${o.name || "there"}, this is Piyush from OtakuOriginals 👋 your order ${o.id} is delivered. We hope you love it! Would you share a quick review on our website?`
      : `Hi ${o.name || "there"}, this is Piyush from OtakuOriginals 👋 about your order ${o.id}.`);
    const actions = [];
    if (o.rank >= 4 && o.rank <= 5) actions.push(`<button class="btn primary" data-st="confirmed">✓ ${cod ? "Confirm order" : "Payment received — confirm"}</button>`);
    if (o.rank === 6) actions.push(`<button class="btn primary" data-st="shipped">Mark shipped</button>`);
    if (o.rank === 7) actions.push(`<button class="btn primary" data-st="delivered">Mark delivered</button>`);
    if (o.rank >= 4 && o.rank <= 7) actions.push(`<button class="btn danger" data-st="cancelled">Cancel order</button>`);
    if (o.rank >= 8 && o.rank !== 8 || o.rank === 9) actions.push(`<button class="btn" data-st="reopen">Reopen</button>`);
    $("#drawer").innerHTML = `
      <div class="d-head"><div><h2>${esc(o.name || "(no name yet)")}</h2><div class="r-sub">${esc(o.id)} · ${esc(ago(o.updated))}</div>
        <div style="margin-top:8px"><span class="badge ${st.c}">${esc(st.t)}</span></div></div>
        <button class="x" id="dClose" aria-label="Close">✕</button></div>
      <div class="d-sec"><h3>Contact</h3>
        <div class="d-actions">
          <a class="btn primary sm" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>
          <a class="btn sm" href="tel:${esc(o.phone)}">Call ${esc(o.phone)}</a>
        </div>
        ${o.email ? `<p class="hint" style="margin:8px 0 0">Account: ${esc(o.email)}</p>` : ""}
        ${addr ? `<div class="addr">${esc(addr)}</div><button class="btn sm" style="margin-top:8px" data-copy="${esc(o.name + ", " + o.phone + ", " + addr)}">Copy address</button>` : `<p class="hint">No address entered yet.</p>`}
        ${o.note ? `<p class="hint">Customer note: ${esc(o.note)}</p>` : ""}
      </div>
      <div class="d-sec"><h3>Items</h3><div>${esc(o.items) || "—"}</div></div>
      <div class="d-sec"><h3>Payment</h3>
        <div class="kv"><span>Method</span><span>${cod ? "Cash on Delivery" : "UPI"}</span></div>
        <div class="kv"><span>Subtotal</span><span>${inr(o.subtotal)}</span></div>
        ${o.discount ? `<div class="kv"><span>Discount${o.code ? " (code " + esc(o.code) + ")" : ""}</span><span>−${inr(o.discount)}</span></div>` : ""}
        ${o.upiDiscount ? `<div class="kv"><span>UPI discount</span><span>−${inr(o.upiDiscount)}</span></div>` : ""}
        <div class="kv"><span>Delivery</span><span>${esc(o.delivery || "FREE")}</span></div>
        <div class="kv total"><span>${cod ? "Collect on delivery" : "Amount to receive"}</span><span>${inr(o.total)}</span></div>
        ${o.utr ? `<div class="kv"><span>UTR / ref</span><span>${esc(o.utr)}</span></div>` : ""}
        ${!cod && o.rank >= 4 && o.rank <= 5 ? `<p class="hint">Open your UPI app and look for ${inr(o.total)} with the note “Order ${esc(o.id)}”. The website cannot confirm payment by itself.</p>` : ""}
      </div>
      ${actions.length ? `<div class="d-sec"><h3>Order status</h3><div class="d-actions">${actions.join("")}</div></div>` : ""}
      ${o.rank >= 6 && o.rank <= 8 ? `<div class="d-sec"><h3>Shipping details <small class="muted">(customer sees this in My orders)</small></h3>
        <div class="note-add" style="flex-wrap:wrap"><input type="text" id="trkCourier" maxlength="40" placeholder="Courier (e.g. India Post)" value="${esc(o.courier || "")}">
        <input type="text" id="trkId" maxlength="200" placeholder="Tracking ID or link (https://…)" value="${esc(o.tracking || "")}"><button class="btn dark" id="trkSave">Save</button></div></div>` : ""}
      ${o.rank >= 4 ? `<div class="d-sec"><h3>Shipping label</h3>
        <div class="d-actions"><button class="btn primary" id="lblDl">🏷 Download label (PDF)</button><button class="btn sm" id="lblFrom">Return address</button></div>
        <p class="hint" style="margin:6px 0 0">4 x 6 inch label with the address, PIN, phone, COD amount and QR. Print it and stick it on the parcel.</p></div>` : ""}
      <div class="d-sec"><h3>Danger zone</h3><button class="btn danger" id="delOrder">🗑 Delete this order permanently</button>
        <p class="hint" style="margin:6px 0 0">Removes the row from your Google Sheet. Use it for test or duplicate orders. Revenue totals update.</p></div>
      <div class="d-sec"><h3>Follow-up notes</h3>
        ${o.followup ? `<div class="notes">${esc(o.followup)}</div>` : `<p class="hint" style="margin:0 0 10px">No notes yet.</p>`}
        <div class="note-add"><input type="text" id="noteInput" maxlength="200" placeholder="e.g. Called, will pay tonight"><button class="btn dark" id="noteSave">Save</button></div>
      </div>`;
  }
  $("#drawer").addEventListener("click", async (e) => {
    if (e.target.closest("#dClose")) { closeDrawer(); return; }
    const cp = e.target.closest("[data-copy]");
    if (cp) { try { await navigator.clipboard.writeText(cp.dataset.copy); toast("Address copied"); } catch (x) { toast("Could not copy"); } return; }
    const o = state.orders.find((x) => x.id === state.sel); if (!o) return;
    const st = e.target.closest("[data-st]");
    if (st) {
      if (st.dataset.st === "cancelled" && !confirm("Cancel this order?")) return;
      st.disabled = true;
      try {
        const d = await api({ type: "adminSetStatus", orderId: o.id, status: st.dataset.st });
        if (d.ok) { o.status = d.status; o.rank = d.rank; o.updated = new Date().toISOString(); render(); toast(d.emailed ? "Order updated · customer emailed ✓" : "Order updated"); loadStats(); }
        else { toast(d.error || "Could not update"); st.disabled = false; }
      } catch (err) { toast(err.message); st.disabled = false; }
      return;
    }
    if (e.target.closest("#lblDl")) {
      const b = e.target.closest("#lblDl"); b.disabled = true;
      try { await OOLabel.download([o], "label-" + o.id); toast("Label downloaded"); } catch (err) { toast(err.message || "Could not create the label"); }
      b.disabled = false; return;
    }
    if (e.target.closest("#lblFrom")) {
      const v = prompt("Return address printed on every label (your name or shop, address, city, pincode):", OOLabel.fromAddress());
      if (v !== null && v.trim()) { OOLabel.setFromAddress(v); toast("Return address saved on this device"); }
      return;
    }
    if (e.target.closest("#delOrder")) {
      if (!confirm("Delete order " + o.id + " for " + (o.name || "this customer") + "? This cannot be undone.")) return;
      try {
        const d = await api({ type: "adminDeleteOrder", orderId: o.id });
        if (d.ok) { state.orders = state.orders.filter((x) => x.id !== o.id); closeDrawer(); render(); toast("Order deleted"); loadStats(); } else toast(d.error || "Could not delete");
      } catch (err) { toast(err.message); }
      return;
    }
    if (e.target.closest("#trkSave")) {
      const courier = $("#trkCourier").value.trim(), tracking = $("#trkId").value.trim();
      try {
        const d = await api({ type: "adminSetTracking", orderId: o.id, courier, tracking });
        if (d.ok) { o.courier = courier; o.tracking = tracking; toast(d.emailed ? "Saved · tracking emailed to customer ✓" : "Shipping details saved"); } else toast(d.error || "Could not save");
      } catch (err) { toast(err.message); }
      return;
    }
    if (e.target.closest("#noteSave")) {
      const v = $("#noteInput").value.trim(); if (!v) return;
      try {
        const d = await api({ type: "adminNote", orderId: o.id, note: v });
        if (d.ok) { o.followup = d.followup; render(); toast("Note saved"); } else toast(d.error || "Could not save");
      } catch (err) { toast(err.message); }
    }
  });

  /* ---------- customer love (reviews) ---------- */
  const RV = ["Pending", "Approved", "Declined"];
  function renderReviews() {
    $("#rvChips").innerHTML = RV.map((s) => { const n = state.reviews.filter((r) => r.status === s).length; return `<button class="chip ${state.rvFilter === s ? "on" : ""}" data-rvf="${s}">${s} (${n})</button>`; }).join("");
    const list = state.reviews.filter((r) => r.status === state.rvFilter);
    $("#reviewList").innerHTML = list.length ? list.map((r) => `
      <div class="row rv-row" style="display:block">
        <div class="r-name">${"★".repeat(r.rating)}${"☆".repeat(Math.max(0, 5 - r.rating))} · ${esc(r.name)} ${r.verified ? '<span class="badge green">Verified buyer</span>' : '<span class="badge gray">Not a buyer yet</span>'}</div>
        <div class="r-sub">${esc(r.email)}${r.product ? " · " + esc(r.product) : ""} · ${esc(ago(r.date))}</div>
        <p style="margin:8px 0;overflow-wrap:anywhere">${esc(r.comment)}</p>
        ${r.images.length ? `<div style="display:flex;gap:8px;margin-bottom:8px">${r.images.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="" style="width:72px;height:72px;object-fit:cover;border-radius:6px"></a>`).join("")}</div>` : ""}
        <div class="d-actions">
          ${r.status !== "Approved" ? `<button class="btn primary sm" data-rv="approve" data-id="${esc(r.id)}">✓ Approve</button>` : ""}
          ${r.status !== "Declined" ? `<button class="btn sm" data-rv="decline" data-id="${esc(r.id)}">Decline</button>` : ""}
          <button class="btn danger sm" data-rvdel="${esc(r.id)}">Delete</button>
        </div></div>`).join("") : `<p class="hint" style="padding:18px">No ${state.rvFilter.toLowerCase()} reviews.</p>`;
  }
  document.addEventListener("click", async (e) => {
    const f = e.target.closest("[data-rvf]"); if (f) { state.rvFilter = f.dataset.rvf; renderReviews(); return; }
    const a = e.target.closest("[data-rv]"), del = e.target.closest("[data-rvdel]");
    if (!a && !del) return;
    const btn = a || del; if (btn.disabled) return;
    if (del && !confirm("Delete this review permanently?")) return;
    btn.disabled = true;
    try {
      const id = a ? a.dataset.id : del.dataset.rvdel;
      const d = a ? await api({ type: "adminReviewStatus", id, status: a.dataset.rv }) : await api({ type: "adminDeleteReview", id });
      if (!d.ok) { toast(d.error || "Could not update"); btn.disabled = false; return; }
      const r = state.reviews.find((x) => x.id === id);
      if (a && r) r.status = d.status; else state.reviews = state.reviews.filter((x) => x.id !== id);
      render(); toast(a ? "Review " + d.status.toLowerCase() : "Review deleted");
    } catch (err) { toast(err.message); btn.disabled = false; }
  });

  /* ---------- products ---------- */
  const SITE_ORIGIN = "https://otakuoriginals.shop";
  const cleanSlug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70);
  const slugOf = (p) => p.slug ? cleanSlug(p.slug) : cleanSlug(p.name).slice(0, 70) + "-" + p.id;   // same rule as tools/build-seo.js
  const pageUrl = (p) => SITE_ORIGIN + "/products/" + slugOf(p) + "/";
  async function checkLive() {                       // is the product page already published? (admin is on the same site)
    for (const p of state.products) {
      const el = document.querySelector('[data-live="' + p.id + '"]'); if (!el) continue;
      try {
        const r = await fetch("/products/" + slugOf(p) + "/", { method: "HEAD", cache: "no-store" });
        el.className = r.ok ? "live" : "wait"; el.textContent = r.ok ? "● Live on Google-ready page" : "○ Not published yet (goes live at the next update)";
      } catch (e) { el.textContent = ""; }
    }
  }
  function renderProducts() {
    $("#productList").innerHTML = state.products.length ? state.products.map((p) => `
      <div class="prow">
        <img src="${esc(p.image || "")}" alt="" onerror="this.style.visibility='hidden'">
        <div>
          <div class="p-name">${esc(p.name)}</div>
          <div class="p-meta">${esc(p.category)}${p.badge ? " · " + esc(p.badge) : ""} · ${inr(p.price)}${p.originalPrice > p.price ? ` <s>${inr(p.originalPrice)}</s>` : ""} · ID ${p.id}</div>
          <div class="tags"><span class="badge ${p.inStock ? "green" : "red"}">${p.inStock ? "In stock" : "Out of stock"}</span>${p.active ? "" : '<span class="badge gray">Hidden</span>'}</div>
          <div class="p-seo" data-seo="${p.id}"></div>
          <div class="p-link"><code>${esc(pageUrl(p))}</code> <button class="btn sm" data-copylink="${p.id}">Copy link</button> <a class="btn sm" href="${esc(pageUrl(p))}" target="_blank" rel="noopener">Open page</a> <span data-live="${p.id}"></span></div>
        </div>
        <div class="p-actions">
          <button class="btn sm" data-edit="${p.id}">Edit</button>
          <button class="btn sm" data-stock="${p.id}">${p.inStock ? "Mark out of stock" : "Mark in stock"}</button>
          <button class="btn sm" data-vis="${p.id}">${p.active ? "Hide" : "Show"}</button>
          <button class="btn danger sm" data-del="${p.id}">Delete</button>
        </div>
      </div>`).join("") :
      `<div class="empty">No products yet. Tap “Add product” to add your first one.<br>Until then your website shows its sample product.</div>`;
    checkLive(); paintSeo();
  }
  async function paintSeo() {                       // real Google numbers + what the SEO agent chose (public files on your site)
    let rank = {}, seo = {};
    try { const r = await fetch("/data/rank-history.json", { cache: "no-store" }); if (r.ok) rank = (await r.json()).products || {}; } catch (e) { /* none yet */ }
    try { const r = await fetch("/data/seo-keywords.json", { cache: "no-store" }); if (r.ok) seo = (await r.json()).products || {}; } catch (e) { /* none yet */ }
    for (const p of state.products) {
      const el = document.querySelector('[data-seo="' + p.id + '"]'); if (!el) continue;
      const c = (rank[p.id] || {}).current, s = seo[p.id] || {};
      const kw = p.seoKeyword || s.primary;
      const g = c ? (c.impressions ? "Google: position " + c.position + " · " + c.impressions + " views · " + c.clicks + " clicks (14 days)" : "Google: not shown yet") : "Google data: connects after Search Console is linked";
      el.innerHTML = (kw ? "🔍 Keyword: <b>" + esc(kw) + "</b>" + (p.seoKeyword ? " (set by you)" : s.source === "ai" ? " (AI)" : " (auto)") + " · " : "") + esc(g) + (s.reason && !p.seoKeyword ? "<br><small>" + esc(s.reason) + "</small>" : "");
    }
  }
  $("#productList").addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const find = (id) => state.products.find((p) => p.id === +id);
    if (t.dataset.edit) { openForm(find(t.dataset.edit)); return; }
    if (t.dataset.copylink) { const u = pageUrl(find(t.dataset.copylink)); try { await navigator.clipboard.writeText(u); toast("Link copied"); } catch (x) { prompt("Copy this link:", u); } return; }
    if (t.dataset.del) {
      const p = find(t.dataset.del);
      if (!confirm(`Delete “${p.name}” permanently?`)) return;
      try { const d = await api({ type: "adminDeleteProduct", id: p.id }); if (d.ok) { toast("Deleted"); loadAll(); } else toast(d.error || "Could not delete"); } catch (err) { toast(err.message); }
      return;
    }
    const p = find(t.dataset.stock || t.dataset.vis); if (!p) return;
    const upd = Object.assign({}, p, t.dataset.stock ? { inStock: !p.inStock } : { active: !p.active });
    t.disabled = true;
    try { const d = await api({ type: "adminSaveProduct", product: upd }); if (d.ok) { toast("Updated"); loadAll(); } else toast(d.error || "Could not update"); } catch (err) { toast(err.message); }
  });
  $("#addProductBtn").addEventListener("click", () => openForm(null));
  $("#publishSeoBtn").addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const d = await api({ type: "adminPublishSeo" }); toast(d.ok ? "Publishing started. Pages update in about 1-2 minutes." : (d.error || "Could not start")); } catch (x) { toast(x.message); }
    b.disabled = false;
  });
  (function seoCounters() {
    const f = $("#productForm"), upd = () => {
      $("#seoTitleN").textContent = f.seoTitle.value.length + "/60"; $("#seoDescN").textContent = f.seoDescription.value.length + "/155";
      const name = f.name.value, base = f.slug.value ? cleanSlug(f.slug.value) : (cleanSlug(name).slice(0, 70) + "-" + (state.editing || "NEW"));
      $("#slugShow").textContent = base;
      $("#gPrevUrl").textContent = "otakuoriginals.shop › products › " + base;
      $("#gPrevTitle").textContent = (f.seoTitle.value || (name ? name + " | Buy Online in India" : "Product title")) + " | OtakuOriginals";
      $("#gPrevDesc").textContent = f.seoDescription.value || (f.description.value || "Description shown under the title.").slice(0, 155);
      const pr = Number(f.price.value), op = Number(f.originalPrice.value);
      $("#offLive").textContent = op > pr && pr > 0 ? "Shows as " + Math.round((op - pr) / op * 100) + "% OFF (you save " + inr(op - pr) + ")" : "Add a compare-at price to show a discount tag.";
    };
    f.addEventListener("input", upd); f.addEventListener("reset", () => setTimeout(upd, 0)); window.__seoUpd = upd;
  })();

  /* ---------- discounts ---------- */
  const STATE_BADGE = { active: ["green", "Active"], scheduled: ["blue", "Scheduled"], expired: ["gray", "Expired"], off: ["gray", "Paused"] };
  function discValue(d) { return d.type === "flat" ? inr(d.value) + " off" : d.value + "% off"; }
  function discWhen(d) {
    if (!d.start && !d.end) return "Lifetime";
    const f = (s) => s ? new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "…";
    return f(d.start) + " → " + f(d.end);
  }
  function discRow(d) {
    const sb = STATE_BADGE[d.state] || STATE_BADGE.off;
    return `<div class="drow">
      <div><div class="d-title">${esc(d.title)}</div>
        <div class="r-sub">${d.autoApply ? "Applied automatically" : `Code <span class="codechip">${esc(d.code)}</span>`}${d.min ? " · min " + inr(d.min) : ""}</div></div>
      <div><b>${discValue(d)}</b><div class="r-sub">${esc(discWhen(d))}</div></div>
      <div><span class="badge ${sb[0]}">${sb[1]}</span>
        <div class="r-sub">${d.showOnSite ? "Shown on main page" : "Not on main page"}${d.code ? " · used " + d.uses + (d.maxUses ? "/" + d.maxUses : "") : ""}</div></div>
      <div class="p-actions">
        <button class="btn sm" data-dedit="${d.id}">Edit</button>
        <button class="btn sm" data-dpause="${d.id}">${d.active ? "Pause" : "Resume"}</button>
        <button class="btn danger sm" data-ddel="${d.id}">Delete</button>
      </div></div>`;
  }
  function renderDiscounts() {
    $("#discountList").innerHTML = state.discounts.length ? state.discounts.map(discRow).join("") :
      `<div class="empty">No discounts yet. Tap “Create discount” to make your first one.</div>`;
  }
  $("#discountList").addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const find = (id) => state.discounts.find((d) => d.id === +id);
    if (b.dataset.dedit) { openDiscountForm(find(b.dataset.dedit)); return; }
    if (b.dataset.ddel) {
      const d = find(b.dataset.ddel);
      if (!confirm(`Delete “${d.title}”? Customers will no longer be able to use it.`)) return;
      try { const r = await api({ type: "adminDeleteDiscount", id: d.id }); if (r.ok) { toast("Deleted"); loadAll(); } else toast(r.error || "Could not delete"); } catch (err) { toast(err.message); }
      return;
    }
    if (b.dataset.dpause) {
      const d = find(b.dataset.dpause); b.disabled = true;
      try { const r = await api({ type: "adminSaveDiscount", discount: Object.assign({}, d, { active: !d.active }) }); if (r.ok) { toast(d.active ? "Paused" : "Resumed"); loadAll(); } else toast(r.error || "Could not update"); } catch (err) { toast(err.message); }
    }
  });
  $("#addDiscountBtn").addEventListener("click", () => openDiscountForm(null));

  const df = () => $("#discountForm");
  function syncDiscountForm() {
    const f = df(), code = f.mode.value === "code";
    $("#codeFields").hidden = !code; $("#dateFields").hidden = f.dur.value !== "range";
  }
  function openDiscountForm(d) {
    const f = df(); f.reset(); $("#discountErr").textContent = ""; state.editingDisc = d ? d.id : null;
    $("#discountFormTitle").textContent = d ? "Edit discount" : "Create discount";
    if (d) {
      f.title.value = d.title; f.type.value = d.type; f.value.value = d.value; f.min.value = d.min || "";
      f.mode.value = d.autoApply ? "auto" : "code"; f.code.value = d.code || ""; f.maxUses.value = d.maxUses || "";
      f.dur.value = d.start || d.end ? "range" : "life"; f.start.value = d.start || ""; f.end.value = d.end || "";
      f.showOnSite.checked = !!d.showOnSite; f.description.value = d.description || ""; f.active.checked = d.active !== false;
    }
    syncDiscountForm(); $("#discountModal").hidden = false; document.body.style.overflow = "hidden";
  }
  function closeDiscountForm() { if ($("#discountModal").hidden) return; $("#discountModal").hidden = true; document.body.style.overflow = state.sel ? "hidden" : ""; }
  $("#discountClose").addEventListener("click", closeDiscountForm);
  $("#discountCancel").addEventListener("click", closeDiscountForm);
  $("#discountModal").addEventListener("click", (e) => { if (e.target.id === "discountModal") closeDiscountForm(); });
  df().addEventListener("change", syncDiscountForm);
  $("#genCode").addEventListener("click", () => {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = "OTAKU";
    for (let i = 0; i < 4; i++) c += abc[Math.floor(Math.random() * abc.length)];
    df().code.value = c;
  });
  df().code.addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""); });
  df().addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = df(), err = $("#discountErr"); err.textContent = "";
    const auto = f.mode.value === "auto", range = f.dur.value === "range", value = Number(f.value.value);
    if (f.title.value.trim().length < 2) { err.textContent = "Please enter a title."; return; }
    if (!(value > 0)) { err.textContent = "Please enter the discount value."; return; }
    if (f.type.value === "percent" && value > 90) { err.textContent = "Percent discount can be at most 90."; return; }
    if (!auto && f.code.value.trim().length < 3) { err.textContent = "Please enter a code (3 to 20 letters or numbers), or tap Generate."; return; }
    if (range && !f.start.value && !f.end.value) { err.textContent = "Pick a start date, an end date, or both."; return; }
    if (range && f.start.value && f.end.value && f.end.value < f.start.value) { err.textContent = "The end date is before the start date."; return; }
    const btn = $("#discountSave"); btn.disabled = true; btn.textContent = "Saving…";
    try {
      const r = await api({ type: "adminSaveDiscount", discount: {
        id: state.editingDisc, title: f.title.value.trim(), type: f.type.value, value, min: Number(f.min.value) || 0,
        autoApply: auto, code: auto ? "" : f.code.value.trim(), maxUses: auto ? 0 : (Number(f.maxUses.value) || 0),
        start: range ? f.start.value : "", end: range ? f.end.value : "", showOnSite: f.showOnSite.checked,
        description: f.description.value.trim(), active: f.active.checked } });
      if (r.ok) { closeDiscountForm(); toast("Discount saved"); await loadAll(); } else err.textContent = r.error || "Could not save.";
    } catch (x) { err.textContent = x.message; }
    btn.disabled = false; btn.textContent = "Save discount";
  });

  /* ---------- product form ---------- */
  function openForm(p) {
    const f = $("#productForm"); f.reset(); $("#productErr").textContent = "";
    fillOptions(p ? p.category : "", p ? p.badge : "");
    state.editing = p ? p.id : null;
    state.images = p ? (p.images || []).slice() : [];
    $("#productFormTitle").textContent = p ? "Edit product" : "Add product";
    if (p) {
      f.name.value = p.name; f.category.value = p.category; f.badge.value = p.badge || ""; syncOptButtons();
      f.price.value = p.price; f.originalPrice.value = p.originalPrice || "";
      f.description.value = p.description || ""; f.inStock.checked = !!p.inStock; f.active.checked = p.active !== false;
      f.seoKeyword.value = p.seoKeyword || ""; f.seoTitle.value = p.seoTitle || ""; f.seoDescription.value = p.seoDescription || ""; f.seoText.value = p.seoText || ""; f.slug.value = p.slug || ""; f.highlights.value = p.highlights || ""; f.specs.value = p.specs || "";
    }
    if (window.__seoUpd) window.__seoUpd();
    drawThumbs(); $("#productModal").hidden = false; document.body.style.overflow = "hidden";
  }
  /* categories & badges you can extend */
  function fillOptions(cat, badge) {
    const o = state.options, f = $("#productForm");
    const cats = o.categories.slice(); if (cat && !cats.includes(cat)) cats.push(cat);
    const badges = o.badges.slice(); if (badge && !badges.includes(badge)) badges.push(badge);
    f.category.innerHTML = cats.map((c) => `<option>${esc(c)}</option>`).join("");
    f.badge.innerHTML = '<option value="">None</option>' + badges.map((b) => `<option>${esc(b)}</option>`).join("");
    if (cat) f.category.value = cat;
    f.badge.value = badge || "";
    syncOptButtons();
  }
  function usedBy(kind, val) { return state.products.some((p) => (kind === "badge" ? p.badge : p.category) === val); }
  function syncOptButtons() {
    const f = $("#productForm"), c = state.options.custom || { categories: [], badges: [] };
    $("#catRemove").hidden = !(c.categories.includes(f.category.value) && !usedBy("category", f.category.value));
    $("#badgeRemove").hidden = !(f.badge.value && c.badges.includes(f.badge.value) && !usedBy("badge", f.badge.value));
  }
  $("#productForm").addEventListener("change", (e) => { if (e.target.id === "catSelect" || e.target.id === "badgeSelect") syncOptButtons(); });
  async function addOption(kind) {
    const v = (prompt(kind === "badge" ? "New badge name (e.g. Hot Deal):" : "New category name (e.g. Keychains):") || "").trim();
    if (!v) return;
    try {
      const r = await api({ type: "adminAddOption", kind, value: v });
      if (!r.ok) { toast(r.error || "Could not add"); return; }
      state.options = r.options; const f = $("#productForm"), keepC = f.category.value, keepB = f.badge.value;
      fillOptions(kind === "badge" ? keepC : v, kind === "badge" ? v : keepB); toast("Added");
    } catch (err) { toast(err.message); }
  }
  async function removeOption(kind) {
    const f = $("#productForm"), v = kind === "badge" ? f.badge.value : f.category.value;
    if (!v || !confirm(`Remove “${v}” from the list?`)) return;
    try {
      const r = await api({ type: "adminRemoveOption", kind, value: v });
      if (r.ok) { state.options = r.options; fillOptions(kind === "badge" ? f.category.value : "", ""); toast("Removed"); }
    } catch (err) { toast(err.message); }
  }
  $("#catAdd").addEventListener("click", () => addOption("category"));
  $("#badgeAdd").addEventListener("click", () => addOption("badge"));
  $("#catRemove").addEventListener("click", () => removeOption("category"));
  $("#badgeRemove").addEventListener("click", () => removeOption("badge"));

  function closeForm() { if ($("#productModal").hidden) return; $("#productModal").hidden = true; document.body.style.overflow = state.sel ? "hidden" : ""; }
  $("#productClose").addEventListener("click", closeForm);
  $("#productCancel").addEventListener("click", closeForm);
  $("#productModal").addEventListener("click", (e) => { if (e.target.id === "productModal") closeForm(); });

  function drawThumbs() {
    $("#thumbs").innerHTML = state.images.map((src, i) =>
      `<div class="th ${i === 0 ? "main" : ""}"><img src="${esc(src)}" alt="Photo ${i + 1}" onerror="this.style.visibility='hidden'">
        <button type="button" class="rm" data-rm="${i}" aria-label="Remove">✕</button>
        ${i === 0 ? '<span class="mk">MAIN</span>' : `<button type="button" class="mk" data-main="${i}">Make main</button>`}</div>`).join("");
  }
  $("#thumbs").addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]"), mk = e.target.closest("[data-main]");
    if (rm) state.images.splice(+rm.dataset.rm, 1);
    else if (mk) { const [x] = state.images.splice(+mk.dataset.main, 1); state.images.unshift(x); }
    else return;
    drawThumbs();
  });
  function compress(file, max = 1000, q = 0.78) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", q));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
      img.src = url;
    });
  }
  $("#photoFile").addEventListener("change", async (e) => {
    $("#productErr").textContent = "";
    for (const f of Array.from(e.target.files)) {
      if (state.images.length >= 5) { $("#productErr").textContent = "Up to 5 photos."; break; }
      try { state.images.push(await compress(f)); } catch (x) { $("#productErr").textContent = "Could not read one of the photos."; }
    }
    e.target.value = ""; drawThumbs();
  });
  $("#photoUrlBtn").addEventListener("click", () => {
    const u = $("#photoUrl").value.trim();
    if (!/^https:\/\//i.test(u)) { $("#productErr").textContent = "Image links must start with https://"; return; }
    if (state.images.length >= 5) { $("#productErr").textContent = "Up to 5 photos."; return; }
    state.images.push(u); $("#photoUrl").value = ""; $("#productErr").textContent = ""; drawThumbs();
  });
  $("#productForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.currentTarget, err = $("#productErr"); err.textContent = "";
    const name = f.name.value.trim(), price = Number(f.price.value);
    if (name.length < 2) { err.textContent = "Please enter the product name."; return; }
    if (!(price > 0)) { err.textContent = "Please enter the selling price."; return; }
    const btn = $("#productSave"); btn.disabled = true; btn.textContent = "Saving…";
    try {
      const d = await api({ type: "adminSaveProduct", product: {
        id: state.editing, name, category: f.category.value, badge: f.badge.value, price,
        originalPrice: Number(f.originalPrice.value) || 0, description: f.description.value.trim(),
        inStock: f.inStock.checked, active: f.active.checked, images: state.images,
        seoKeyword: f.seoKeyword.value.trim(), seoTitle: f.seoTitle.value.trim(), seoDescription: f.seoDescription.value.trim(), seoText: f.seoText.value.trim(), slug: f.slug.value.trim(), highlights: f.highlights.value.trim(), specs: f.specs.value.trim() } });
      if (d.ok) { closeForm(); toast(d.published ? "Product saved. Its Google page is being built (1-2 minutes)." : "Product saved"); await loadAll(); }
      else err.textContent = d.error || "Could not save.";
    } catch (x) { err.textContent = x.message; }
    btn.disabled = false; btn.textContent = "Save product";
  });

  /* ============ Shopify-style extra views ============ */
  const RENDER_MORE = {};
  const digits = (p) => String(p || "").replace(/\D/g, "").slice(-10);
  const ordersReal = () => state.orders.filter((o) => o.rank >= 4 && o.rank !== 9);
  const revenueRows = () => state.orders.filter((o) => o.rank >= 6 && o.rank <= 8);
  const emptyBox = (t) => `<div class="empty">${t}</div>`;

  /* abandoned checkouts */
  RENDER_MORE.abandoned = () => {
    const q = $("#abSearch").value.trim().toLowerCase();
    let l = state.orders.filter(isAband).sort((a, b) => (a.updated < b.updated ? 1 : -1));
    if (q) l = l.filter((o) => (o.name + " " + o.phone + " " + o.id).toLowerCase().includes(q));
    $("#abList").innerHTML = l.length ? l.map(row).join("") : emptyBox("No abandoned checkouts. 🎉");
  };
  $("#abSearch").addEventListener("input", RENDER_MORE.abandoned);

  /* draft orders */
  RENDER_MORE.drafts = () => {
    const l = state.orders.filter((o) => String(o.id).indexOf("DR-") === 0).sort((a, b) => (a.first < b.first ? 1 : -1));
    $("#draftList").innerHTML = l.length ? l.map(row).join("") : emptyBox("No draft orders yet. Tap “Create draft order”.");
  };
  const draftOpen = () => { $("#draftForm").reset(); $("#draftErr").textContent = ""; $("#draftModal").hidden = false; };
  const draftClose = () => { $("#draftModal").hidden = true; };
  $("#addDraftBtn").addEventListener("click", draftOpen); $("#draftClose").addEventListener("click", draftClose); $("#draftCancel").addEventListener("click", draftClose);
  $("#draftModal").addEventListener("click", (e) => { if (e.target.id === "draftModal") draftClose(); });
  $("#draftForm").addEventListener("submit", async (e) => {
    e.preventDefault(); const f = e.target, b = $("#draftSave"); $("#draftErr").textContent = ""; b.disabled = true; b.textContent = "Creating…";
    try {
      const d = await api({ type: "adminCreateOrder", name: f.name.value.trim(), phone: f.phone.value.trim(), items: f.items.value.trim(), total: Number(f.total.value), paymentMethod: f.paymentMethod.value,
        street: f.street.value.trim(), city: f.city.value.trim(), state: f.state.value.trim(), pincode: f.pincode.value.trim(), note: f.note.value.trim() });
      if (d.ok) { draftClose(); toast("Draft order " + d.id + " created"); await loadAll(); openDrawer(d.id); } else $("#draftErr").textContent = d.error || "Could not create the order. Update the Google script to v4.0.";
    } catch (err) { $("#draftErr").textContent = err.message; }
    b.disabled = false; b.textContent = "Create order";
  });

  /* collections */
  RENDER_MORE.collections = () => {
    const cats = (state.options.categories || []).slice(), custom = (state.options.custom && state.options.custom.categories) || [];
    $("#colList").innerHTML = cats.length ? cats.map((c) => {
      const ps = state.products.filter((p) => p.category === c), shown = ps.filter((p) => p.active).length;
      return `<div class="irow" style="grid-template-columns:1fr auto"><div><div class="r-name">${esc(c)}</div><div class="r-sub">${ps.length} product${ps.length === 1 ? "" : "s"} · ${shown} shown on store</div></div>
        <div>${custom.indexOf(c) >= 0 ? `<button class="btn danger sm" data-colrm="${esc(c)}">Remove</button>` : `<span class="r-sub">built in</span>`}</div></div>`;
    }).join("") : emptyBox("No collections yet.");
  };
  $("#addColBtn").addEventListener("click", async () => {
    const v = (prompt("New collection name (e.g. Keychains):") || "").trim(); if (!v) return;
    try { const r = await api({ type: "adminAddOption", kind: "category", value: v }); if (!r.ok) { toast(r.error || "Could not add"); return; } state.options = r.options; render(); toast("Collection added"); } catch (err) { toast(err.message); }
  });
  $("#colList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-colrm]"); if (!b) return;
    if (!confirm("Remove the collection “" + b.dataset.colrm + "” from the list? Products keep their category.")) return;
    try { const r = await api({ type: "adminRemoveOption", kind: "category", value: b.dataset.colrm }); if (r.ok) { state.options = r.options; render(); toast("Removed"); } else toast(r.error || "Could not remove"); } catch (err) { toast(err.message); }
  });

  /* inventory */
  state.invF = "all";
  RENDER_MORE.inventory = () => {
    const P = state.products, F = { all: P.length, in: P.filter((p) => p.inStock).length, out: P.filter((p) => !p.inStock).length, hidden: P.filter((p) => !p.active).length };
    $("#invChips").innerHTML = [["all", "All"], ["in", "In stock"], ["out", "Out of stock"], ["hidden", "Hidden"]].map(([k, l]) => `<button class="chip ${state.invF === k ? "on" : ""}" data-inv="${k}">${l}<b>${F[k]}</b></button>`).join("");
    const q = $("#invSearch").value.trim().toLowerCase();
    let l = P.filter((p) => state.invF === "all" || (state.invF === "in" && p.inStock) || (state.invF === "out" && !p.inStock) || (state.invF === "hidden" && !p.active));
    if (q) l = l.filter((p) => (p.name + " " + p.category).toLowerCase().includes(q));
    $("#invList").innerHTML = l.length ? l.map((p) => `<div class="irow"><img src="${esc(p.image || "")}" alt="" onerror="this.style.visibility='hidden'">
      <div><div class="r-name">${esc(p.name)}</div><div class="r-sub">${esc(p.category)} · ${inr(p.price)}</div><div class="tags"><span class="badge ${p.inStock ? "green" : "red"}">${p.inStock ? "In stock" : "Out of stock"}</span>${p.active ? "" : '<span class="badge gray">Hidden</span>'}</div></div>
      <div class="p-actions"><button class="btn sm" data-istock="${p.id}">${p.inStock ? "Mark out of stock" : "Mark in stock"}</button><button class="btn sm" data-iedit="${p.id}">Edit</button></div></div>`).join("") : emptyBox("Nothing here.");
  };
  $("#invSearch").addEventListener("input", RENDER_MORE.inventory);
  $("#invChips").addEventListener("click", (e) => { const c = e.target.closest("[data-inv]"); if (c) { state.invF = c.dataset.inv; RENDER_MORE.inventory(); } });
  $("#invList").addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    const p = state.products.find((x) => x.id === +(t.dataset.istock || t.dataset.iedit)); if (!p) return;
    if (t.dataset.iedit) { openForm(p); return; }
    t.disabled = true;
    try { const d = await api({ type: "adminSaveProduct", product: Object.assign({}, p, { inStock: !p.inStock }) }); if (d.ok) { p.inStock = !p.inStock; render(); toast("Updated"); } else { toast(d.error || "Could not update"); t.disabled = false; } } catch (err) { toast(err.message); t.disabled = false; }
  });

  /* customers + segments (built from orders) */
  function buildCustomers() {
    const m = {}, now = Date.now();
    state.orders.forEach((o) => {
      const k = o.email || digits(o.phone); if (!k) return;
      const c = m[k] || (m[k] = { key: k, name: "", phone: "", email: "", city: "", orders: 0, spent: 0, last: 0, leads: 0 });
      if (o.name) c.name = o.name; if (o.phone) c.phone = o.phone; if (o.email) c.email = o.email; if (o.city) c.city = o.city;
      const t = Date.parse(o.first) || 0;
      if (o.rank >= 4 && o.rank !== 9) { c.orders++; if (t > c.last) c.last = t; }
      if (o.rank >= 6 && o.rank <= 8) c.spent += Number(o.total) || 0;
      if (o.rank <= 3) c.leads++;
    });
    return Object.keys(m).map((k) => m[k]).sort((a, b) => b.last - a.last || b.spent - a.spent);
  }
  const SEGS = [
    ["all", "All customers", "Everyone who ordered", (c) => c.orders > 0],
    ["repeat", "Repeat buyers", "Ordered 2 or more times", (c) => c.orders >= 2],
    ["new", "First-time buyers", "Exactly one order", (c) => c.orders === 1],
    ["vip", "Big spenders", "Spent ₹2,500 or more", (c) => c.spent >= 2500],
    ["lapsed", "Not seen for 60 days", "Last order over 60 days ago", (c) => c.orders > 0 && Date.now() - c.last > 60 * 864e5],
    ["leads", "Never bought", "Started checkout, no order", (c) => c.orders === 0 && c.leads > 0]
  ];
  state.cuF = "all";
  RENDER_MORE.customers = () => {
    const all = buildCustomers(), seg = SEGS.find((s) => s[0] === state.cuF) || SEGS[0];
    $("#cuChips").innerHTML = SEGS.map((s) => `<button class="chip ${state.cuF === s[0] ? "on" : ""}" data-cu="${s[0]}">${s[1]}<b>${all.filter(s[3]).length}</b></button>`).join("");
    const q = $("#cuSearch").value.trim().toLowerCase();
    let l = all.filter(seg[3]); if (q) l = l.filter((c) => (c.name + " " + c.phone + " " + c.email).toLowerCase().includes(q));
    $("#cuList").innerHTML = l.length ? l.slice(0, 300).map((c) => `<div class="crow"><div><div class="r-name">${esc(c.name || "(no name)")}</div><div class="r-sub">${esc(c.phone)}${c.email ? " · " + esc(c.email) : ""}${c.city ? " · " + esc(c.city) : ""}</div></div>
      <div><b>${c.orders}</b> order${c.orders === 1 ? "" : "s"}</div><div><b>${inr(c.spent)}</b><div class="r-sub">${c.last ? "last " + esc(ago(new Date(c.last).toISOString())) : "no order yet"}</div></div>
      <div class="acts"><a class="btn primary sm" target="_blank" rel="noopener" href="https://wa.me/${esc(phone91(c.phone))}?text=${encodeURIComponent("Hi " + (c.name || "there") + ", this is Piyush from OtakuOriginals 👋")}">WhatsApp</a><a class="btn sm" href="tel:${esc(c.phone)}">Call</a></div></div>`).join("") : emptyBox("No customers here yet.");
  };
  $("#cuSearch").addEventListener("input", RENDER_MORE.customers);
  $("#cuChips").addEventListener("click", (e) => { const c = e.target.closest("[data-cu]"); if (c) { state.cuF = c.dataset.cu; RENDER_MORE.customers(); } });
  RENDER_MORE.segments = () => {
    const all = buildCustomers();
    $("#segGrid").innerHTML = SEGS.map((s) => { const l = all.filter(s[3]); return `<button class="seg-card" data-seg="${s[0]}"><span>${s[1]}</span><b>${l.length}</b><small>${s[2]}</small><small>${inr(l.reduce((a, c) => a + c.spent, 0))} spent in total</small></button>`; }).join("");
  };
  $("#segGrid").addEventListener("click", (e) => { const c = e.target.closest("[data-seg]"); if (c) { state.cuF = c.dataset.seg; go("customers"); } });

  /* reports */
  state.rpR = "30";
  RENDER_MORE.reports = () => {
    $("#rpChips").innerHTML = [["1", "Today"], ["7", "7 days"], ["30", "30 days"], ["all", "All time"]].map(([k, l]) => `<button class="chip ${state.rpR === k ? "on" : ""}" data-rp="${k}">${l}</button>`).join("");
    const from = state.rpR === "all" ? 0 : (state.rpR === "1" ? new Date().setHours(0, 0, 0, 0) : Date.now() - (Number(state.rpR) - 1) * 864e5 - (Date.now() % 864e5 ? 0 : 0));
    const start = state.rpR === "all" ? 0 : (state.rpR === "1" ? new Date().setHours(0, 0, 0, 0) : new Date(new Date().setHours(0, 0, 0, 0) - (Number(state.rpR) - 1) * 864e5).getTime());
    const inR = (o) => (Date.parse(o.first) || 0) >= start;
    const L = state.orders.filter(inR), real = L.filter((o) => o.rank >= 4 && o.rank !== 9), rev = L.filter((o) => o.rank >= 6 && o.rank <= 8);
    const revenue = rev.reduce((a, o) => a + (Number(o.total) || 0), 0), aov = rev.length ? Math.round(revenue / rev.length) : 0;
    $("#rpKpis").innerHTML = [["Revenue", inr(revenue), rev.length + " confirmed orders", "hero"], ["Orders placed", real.length, L.filter((o) => o.rank === 9).length + " cancelled", ""], ["Average order", inr(aov), "per confirmed order", ""], ["Discounts given", inr(rev.reduce((a, o) => a + (Number(o.discount) || 0) + (Number(o.upiDiscount) || 0), 0)), "offers and codes", ""]]
      .map((k) => `<div class="kpi ${k[3]}"><span>${k[0]}</span><b>${k[1]}</b><small>${k[2]}</small></div>`).join("");
    const leads = L.length, checkout = L.filter((o) => o.rank >= 3).length, placed = real.length, conf = rev.length, deliv = L.filter((o) => o.rank === 8).length;
    const fun = [["Started checkout (name + phone)", leads], ["Reached payment", checkout], ["Placed an order", placed], ["Confirmed", conf], ["Delivered", deliv]];
    $("#rpFunnel").innerHTML = fun.map((f, i) => `<div class="frow"><div class="l"><span>${f[0]}</span><b>${f[1]}${i && leads ? " · " + Math.round(f[1] / leads * 100) + "%" : ""}</b></div><div class="bar2"><i style="width:${leads ? f[1] / leads * 100 : 0}%"></i></div></div>`).join("");
    const cities = {}; real.forEach((o) => { const c = (o.city || "").trim() || "(not given)"; (cities[c] = cities[c] || { n: 0, v: 0 }).n++; cities[c].v += (o.rank >= 6 && o.rank <= 8) ? Number(o.total) || 0 : 0; });
    const cl = Object.keys(cities).sort((a, b) => cities[b].n - cities[a].n).slice(0, 8);
    $("#rpCities").innerHTML = cl.length ? cl.map((c) => `<div class="trow"><span>${esc(c)}</span><span><b>${cities[c].n} order${cities[c].n === 1 ? "" : "s"}</b> · ${inr(cities[c].v)}</span></div>`).join("") : emptyBox("No orders in this period.");
    const S = state.stats;
    $("#rpTop").innerHTML = S && S.top && S.top.length ? S.top.map((t) => `<div class="trow"><span>${esc(t.name)}</span><span><b>${t.qty} sold</b> · ${inr(t.revenue)}</span></div>`).join("") + `<p class="hint" style="padding:8px 16px">All time</p>` : emptyBox("No sales yet.");
    const sc = {}; real.forEach((o) => { const t = stage(o).t; sc[t] = (sc[t] || 0) + 1; });
    $("#rpStages").innerHTML = Object.keys(sc).length ? Object.keys(sc).map((k) => `<div class="trow"><span>${esc(k)}</span><b>${sc[k]}</b></div>`).join("") : emptyBox("No orders in this period.");
  };
  $("#rpChips").addEventListener("click", (e) => { const c = e.target.closest("[data-rp]"); if (c) { state.rpR = c.dataset.rp; RENDER_MORE.reports(); } });
  $("#rpExport").addEventListener("click", () => $("#exportBtn").click());

  /* live view */
  RENDER_MORE.live = () => {
    const t0 = new Date().setHours(0, 0, 0, 0), today = state.orders.filter((o) => (Date.parse(o.first) || 0) >= t0);
    const rev = today.filter((o) => o.rank >= 6 && o.rank <= 8).reduce((a, o) => a + (Number(o.total) || 0), 0);
    $("#lvKpis").innerHTML = [["Orders today", today.filter((o) => o.rank >= 4 && o.rank !== 9).length, inr(rev) + " confirmed"], ["Checkouts started today", today.length, today.filter(isAband).length + " not finished"], ["Needs verifying", state.orders.filter((o) => o.rank === 4 || o.rank === 5).length, "check your UPI app"]]
      .map((k) => `<div class="kpi"><span>${k[0]}</span><b>${k[1]}</b><small>${k[2]}</small></div>`).join("");
    const l = state.orders.slice().sort((a, b) => (a.updated < b.updated ? 1 : -1)).slice(0, 25);
    $("#lvList").innerHTML = l.length ? l.map(row).join("") : emptyBox("No activity yet.");
  };

  /* blog posts (written by the AI blog writer on GitHub) */
  RENDER_MORE.blog = async () => {
    let posts = [];
    try { const r = await fetch("/data/blog/posts.json", { cache: "no-store" }); if (r.ok) posts = (await r.json()).posts || []; } catch (e) { /* none yet */ }
    if (state.view !== "blog") return;
    posts = posts.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const live = posts.filter((p) => !p.hidden), week = Date.now() - 7 * 864e5;
    $("#blKpis").innerHTML = [["Posts live", live.length, "on your blog"], ["Written this week", live.filter((p) => Date.parse(p.date) > week).length, "new posts"], ["Product links", live.reduce((a, p) => a + (p.productIds || []).length, 0), "links to your products"]].map((k) => `<div class="kpi"><span>${k[0]}</span><b>${k[1]}</b><small>${k[2]}</small></div>`).join("");
    $("#blList").innerHTML = posts.length ? posts.map((p) => `<div class="irow" style="grid-template-columns:1fr"><div><div class="r-name">${esc(p.title)}</div>
      <div class="tags"><span class="badge ${p.type === "news" ? "blue" : "gray"}">${p.type === "news" ? "News" : "Guide"}</span>${p.hidden ? '<span class="badge red">Hidden</span>' : '<span class="badge green">Live</span>'}</div>
      <div class="r-sub">${esc(new Date(p.date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }))} · links to ${(p.productIds || []).length} products${p.sources && p.sources.length ? " · " + p.sources.length + " sources" : ""}</div>
      <div class="p-link"><code>/blog/${esc(p.slug)}/</code> <a class="btn sm" href="/blog/${esc(p.slug)}/" target="_blank" rel="noopener">Open</a></div></div></div>`).join("") : emptyBox("No posts yet. Add the GEMINI_API_KEY secret, then run Actions → Blog writer → Run workflow.");
  };

  /* Google & SEO */
  RENDER_MORE.seo = async () => {
    let idx = {}, st = {}, rank = {};
    const get = async (u) => { try { const r = await fetch(u, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    idx = (await get("/products/index.json")) || {}; st = ((await get("/data/index-status.json")) || {}).pages || {}; rank = ((await get("/data/rank-history.json")) || {}).products || {};
    if (state.view !== "seo") return;
    const P = state.products, built = P.filter((p) => idx[p.id]).length, live = P.filter((p) => (st[p.id] || {}).indexed).length;
    let imp = 0, clk = 0; P.forEach((p) => { const c = (rank[p.id] || {}).current; if (c) { imp += c.impressions || 0; clk += c.clicks || 0; } });
    $("#seoKpis").innerHTML = [["Pages built", built + " / " + P.length, "product pages on your site"], ["Live on Google", live + " / " + P.length, Object.keys(st).length ? "checked 3 times a day" : "needs the Search Console secret"], ["Google views / clicks", imp + " / " + clk, "last 14 days"]].map((k) => `<div class="kpi"><span>${k[0]}</span><b>${k[1]}</b><small>${k[2]}</small></div>`).join("");
    $("#seoList").innerHTML = P.length ? P.map((p) => {
      const s = st[p.id] || {}, c = (rank[p.id] || {}).current, url = pageUrl(p);
      const badge = !idx[p.id] ? `<span class="badge amber">Page building…</span>` : s.indexed ? `<span class="badge green">Live on Google</span>` : s.checked ? `<span class="badge red">Not on Google yet</span>` : `<span class="badge gray">Not checked yet</span>`;
      return `<div class="irow" style="grid-template-columns:52px 1fr"><img src="${esc(p.image || "")}" alt="" onerror="this.style.visibility='hidden'"><div><div class="r-name">${esc(p.name)}</div><div class="tags">${badge}</div>
        <div class="r-sub">${s.state ? esc(s.state) + " · " : ""}${c && c.impressions ? "position " + c.position + " · " + c.impressions + " views · " + c.clicks + " clicks" : "no Google views yet"}</div>
        <div class="p-link"><code>${esc(url)}</code> <a class="btn sm" href="${esc(url)}" target="_blank" rel="noopener">Open</a></div></div></div>`;
    }).join("") : emptyBox("Add products first.");
  };
  $("#seoPublishBtn").addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const d = await api({ type: "adminPublishSeo" }); toast(d.ok ? "Publishing started. Pages update in about 1-2 minutes." : (d.error || "Could not start")); } catch (x) { toast(x.message); }
    b.disabled = false;
  });

  /* ---------- start ---------- */
  checkConn();
  if (state.token && URL_) showApp();
})();
