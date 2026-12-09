/* =====================================================================
   OtakuOriginals admin — shipping labels (4 x 6 inch, PDF)
   Built in the browser: no internet, no libraries, nothing is uploaded.
   OOLabel.download([orders], "file-name")  ->  downloads a PDF with one label per page
   ===================================================================== */
(function () {
  "use strict";
  const W = 1200, H = 1800, M = 56;                         // 4x6 inch at 300 dpi
  const FROM_KEY = "oo_ship_from_v1";
  const DEFAULT_FROM = "OtakuOriginals, Patiala, Punjab, India";

  const fromAddress = () => { try { return localStorage.getItem(FROM_KEY) || DEFAULT_FROM; } catch (e) { return DEFAULT_FROM; } };
  const setFromAddress = (v) => { try { localStorage.setItem(FROM_KEY, String(v).trim().slice(0, 200)); } catch (e) { /* ignore */ } };

  const inr = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
  const cfg = () => (typeof STORE_CONFIG !== "undefined" ? STORE_CONFIG : {});

  function wrap(ctx, text, maxW) {
    const out = [];
    String(text || "").split(/\n/).forEach((para) => {
      let line = "";
      para.split(/\s+/).filter(Boolean).forEach((w) => {
        const t = line ? line + " " + w : w;
        if (ctx.measureText(t).width <= maxW) { line = t; return; }
        if (line) out.push(line);
        while (ctx.measureText(w).width > maxW) {                     // very long word: cut it
          let k = w.length; while (k > 1 && ctx.measureText(w.slice(0, k)).width > maxW) k--;
          out.push(w.slice(0, k)); w = w.slice(k);
        }
        line = w;
      });
      if (line) out.push(line);
    });
    return out;
  }
  function textBlock(ctx, text, x, y, maxW, lh, maxLines) {
    let lines = wrap(ctx, text, maxW);
    if (lines.length > maxLines) { lines = lines.slice(0, maxLines); let l = lines[maxLines - 1]; while (l.length > 1 && ctx.measureText(l + "…").width > maxW) l = l.slice(0, -1); lines[maxLines - 1] = l + "…"; }
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
    return y + lines.length * lh;
  }

  function drawQR(ctx, text, x, y, size) {
    if (typeof OOQR === "undefined") return;
    try {
      const m = OOQR.matrix(text), n = m.length, q = 2, cell = size / (n + q * 2);
      ctx.fillStyle = "#fff"; ctx.fillRect(x, y, size, size); ctx.fillStyle = "#000";
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) ctx.fillRect(Math.round(x + (c + q) * cell), Math.round(y + (r + q) * cell), Math.ceil(cell), Math.ceil(cell));
    } catch (e) { /* label still prints without the QR */ }
  }

  function render(o) {
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    const F = "Arial, Helvetica, sans-serif";
    const cod = String(o.method || "").toUpperCase() === "COD";
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = "alphabetic";

    // outer border
    ctx.strokeStyle = "#000"; ctx.lineWidth = 6; ctx.strokeRect(18, 18, W - 36, H - 36);

    // header
    ctx.fillStyle = "#000"; ctx.fillRect(18, 18, W - 36, 130);
    ctx.fillStyle = "#fff"; ctx.font = "800 72px " + F; ctx.fillText("Otaku", M, 108);
    const ow = ctx.measureText("Otaku").width; ctx.fillStyle = "#ff4d5a"; ctx.fillText("Originals", M + ow, 108);
    ctx.fillStyle = "#fff"; ctx.font = "700 40px " + F; ctx.textAlign = "right"; ctx.fillText("Anime merch", W - M, 100); ctx.textAlign = "left";

    // order id + QR
    let y = 215;
    ctx.fillStyle = "#000"; ctx.font = "600 38px " + F; ctx.fillText("ORDER", M, y);
    ctx.font = "800 66px " + F; ctx.fillText(String(o.id || ""), M, y + 72);
    const d = Date.parse(o.first); ctx.font = "500 38px " + F;
    ctx.fillText(d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "", M, y + 128);
    if (o.courier || o.tracking) { ctx.font = "600 36px " + F; textBlock(ctx, [o.courier, o.tracking && !/^https?:/i.test(o.tracking) ? "Track: " + o.tracking : ""].filter(Boolean).join("  |  "), M, y + 180, 700, 44, 1); }
    drawQR(ctx, String(o.id || ""), W - M - 250, 175, 250);

    // ship to
    y = 470;
    ctx.fillStyle = "#000"; ctx.fillRect(M, y - 8, W - M * 2, 6);
    ctx.font = "700 38px " + F; ctx.fillText("SHIP TO", M, y + 52);
    ctx.font = "800 70px " + F; y = textBlock(ctx, o.name || "", M, y + 128, W - M * 2, 78, 2);
    ctx.font = "500 46px " + F;
    y = textBlock(ctx, [o.street, o.landmark ? "Landmark: " + o.landmark : "", [o.city, o.state].filter(Boolean).join(", ")].filter(Boolean).join("\n"), M, y + 16, W - M * 2, 56, 5);
    ctx.font = "800 92px " + F; ctx.fillText("PIN " + (o.pincode || ""), M, y + 98);
    ctx.font = "700 54px " + F; ctx.fillText("☎ " + (o.phone || ""), M, y + 170);

    // payment box
    y = y + 215;
    const boxH = 190;
    if (cod) {
      ctx.fillStyle = "#000"; ctx.fillRect(M, y, W - M * 2, boxH);
      ctx.fillStyle = "#fff"; ctx.font = "700 46px " + F; ctx.fillText("CASH ON DELIVERY", M + 36, y + 62);
      ctx.font = "800 104px " + F; ctx.fillText("Collect " + inr(o.total), M + 36, y + 160);
    } else {
      ctx.strokeStyle = "#000"; ctx.lineWidth = 8; ctx.strokeRect(M + 4, y + 4, W - M * 2 - 8, boxH - 8);
      ctx.fillStyle = "#000"; ctx.font = "800 76px " + F; ctx.fillText("PREPAID", M + 36, y + 88);
      ctx.font = "600 42px " + F; ctx.fillText("Do not collect  |  Paid " + inr(o.total), M + 36, y + 148);
    }

    // contents
    y += boxH + 56;
    const fy = H - 230;
    const items = String(o.items || "").split(";").map((s) => s.replace(/\s*\([^)]*\)\s*$/, "").trim()).filter(Boolean).join(", ");
    ctx.fillStyle = "#000"; ctx.font = "700 38px " + F; ctx.fillText("CONTENTS", M, y);
    const lines = Math.max(1, Math.min(3, Math.floor((fy - 110 - y) / 50)));
    ctx.font = "500 42px " + F; y = textBlock(ctx, items || "Anime merchandise", M, y + 52, W - M * 2, 50, lines);
    if (o.itemCount && y + 40 < fy - 34) { ctx.font = "700 38px " + F; ctx.fillText("Qty: " + o.itemCount + "   |   FRAGILE: HANDLE WITH CARE", M, y + 40); }

    // from
    ctx.fillStyle = "#000"; ctx.setLineDash([22, 14]); ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(M, fy - 28); ctx.lineTo(W - M, fy - 28); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = "700 36px " + F; ctx.fillText("RETURN TO", M, fy + 14);
    ctx.font = "500 40px " + F;
    const wa = cfg().whatsappNumber ? "WhatsApp +" + cfg().whatsappNumber : "";
    textBlock(ctx, fromAddress() + (wa ? "\n" + wa : "") + (cfg().email ? "   " + cfg().email : ""), M, fy + 66, W - M * 2, 50, 4);
    return c;
  }

  /* ---------- tiny PDF writer: one 4x6 inch page per label (JPEG image) ---------- */
  const enc = (s) => new TextEncoder().encode(s);
  function buildPdf(pages) {
    const parts = []; let len = 0; const offs = [];
    const push = (b) => { const u = typeof b === "string" ? enc(b) : b; parts.push(u); len += u.length; };
    const obj = (n, head, stream) => {
      offs[n] = len; push(n + " 0 obj\n" + head);
      if (stream) { push("\nstream\n"); push(stream); push("\nendstream"); }
      push("\nendobj\n");
    };
    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const kids = pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [" + kids + "] /Count " + pages.length + " >>");
    pages.forEach((p, i) => {
      const pn = 3 + i * 3, cn = pn + 1, im = pn + 2, content = "q 288 0 0 432 0 0 cm /Im0 Do Q";
      obj(pn, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 288 432] /Resources << /XObject << /Im0 " + im + " 0 R >> >> /Contents " + cn + " 0 R >>");
      obj(cn, "<< /Length " + content.length + " >>", enc(content));
      obj(im, "<< /Type /XObject /Subtype /Image /Width " + p.w + " /Height " + p.h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + p.bytes.length + " >>", p.bytes);
    });
    const total = 3 + pages.length * 3, xref = len;
    let x = "xref\n0 " + total + "\n0000000000 65535 f \n";
    for (let n = 1; n < total; n++) x += String(offs[n]).padStart(10, "0") + " 00000 n \n";
    push(x + "trailer\n<< /Size " + total + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF");
    const out = new Uint8Array(len); let p = 0; parts.forEach((u) => { out.set(u, p); p += u.length; });
    return new Blob([out], { type: "application/pdf" });
  }
  const toJpeg = (canvas) => new Promise((res, rej) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => res({ bytes: new Uint8Array(a), w: canvas.width, h: canvas.height })) : rej(new Error("render"))), "image/jpeg", 0.95));

  async function download(orders, name) {
    const list = (orders || []).filter(Boolean);
    if (!list.length) throw new Error("No orders to print.");
    const pages = [];
    for (const o of list) { pages.push(await toJpeg(render(o))); await new Promise((r) => setTimeout(r, 0)); }
    const url = URL.createObjectURL(buildPdf(pages));
    const a = document.createElement("a"); a.href = url; a.download = (name || "labels") + ".pdf";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    return list.length;
  }

  window.OOLabel = { download, render, fromAddress, setFromAddress };
})();
