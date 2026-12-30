/* olli81 desk page (24/7 pro trading desk). Data: d/<code>/state.json published by the desk,
   live ticks via the tunnel (live.json), candles + market context straight from Hyperliquid's public API (memes: GeckoTerminal).
   Every number shown comes from the desk's state or the public market API. No secrets in this file. */
(() => {
  // GB-120: "o81" monogram logo (short for olli81), inline SVG
  const LOGO = `<svg class="o81logo" aria-hidden="true" focusable="false" viewBox="0 0 64 64"> <defs> <linearGradient id="o81g" x1="4" y1="58" x2="60" y2="6" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#3ad1e6"/><stop offset=".48" stop-color="#4f7cff"/><stop offset="1" stop-color="#39ff88"/></linearGradient> <linearGradient id="o81b" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#141a22"/><stop offset="1" stop-color="#07090c"/></linearGradient> </defs> <rect x="1.5" y="1.5" width="61" height="61" rx="16" fill="url(#o81b)" stroke="url(#o81g)" stroke-width="2"/> <g fill="none" stroke="url(#o81g)" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"> <circle cx="16.5" cy="34" r="9.3"/> <circle cx="35.2" cy="26.2" r="6.6"/> <circle cx="35.2" cy="41.2" r="8.2"/> <path d="M25.8 34c3.2 0 3.6-3.4 4.2-5.2"/> <path d="M46.6 26.2l5.2-4.2v27"/> <path d="M47.4 49h9"/> </g> </svg>`;
  const LS_KEY = "desk_data_path";
  const HL = "https://api.hyperliquid.xyz/info";
  const TF_MS = { "1m": 60e3, "5m": 300e3, "15m": 900e3, "1h": 3600e3, "4h": 14400e3, "1d": 86400e3 };
  const AG_NAME = { chief: "CHIEF", guard: "GUARD", donchian: "DONCHIAN 1D", squeeze: "SQUEEZE 4H", momfund: "MOMENTUM+FUNDING", trend: "TREND", range: "RANGE", funding: "FUNDING", flush: "FLUSH", news: "NEWS", memeperp: "MEME PERP", aktienperp: "AKTIEN PERP", memessniff: "MEMES SNIFF", hip3new: "HIP-3 NEW", whale: "Whale (Shadow)" };
  const ngLine = (d) => { const g = d.news_guard; if (!g || !g.line) return "";
    return '<div class="why" style="margin:4px 4px 0">' + (g.macro_active ? '<b class="org">NEWS-Guard</b>: ' : "<b>NEWS-Guard</b>: ") + esc(g.line) + "</div>"; };
  const mpWatchLine = (d) => { const m = d.memeperp; if (!m || !agentOn(d, "memeperp") || !(m.watch || []).length) return "";
    const f = (x) => x >= 1e9 ? (x / 1e9).toFixed(2) + "B" : (x / 1e6).toFixed(1) + "M";
    return '<div class="why apw mpw" style="margin:8px 4px 0"><span class="wl-lbl">MEME PERP' + (m.auto ? " (Top " + esc(m.top_n) + " OI" + (m.refreshed ? ", " + hm(m.refreshed) : "") + ")" : "") + "</span>" +
      m.watch.map((w) => '<span class="apc">' + coin(w.coin, false, { kind: "perp" }) + "<b>" + esc(w.coin) + '</b> <span class="num">$' + f(w.oi_usd) + "</span></span>").join(" ") +
      ((m.open_only || []).length ? ' <span class="mut">· offen: ' + m.open_only.map(esc).join(", ") + "</span>" : "") + "</div>"; };
  // GB-124: AKTIEN PERP watch list (top N HIP-3 stock perps by open interest, leverage per market)
  // GB-131: MEMES SNIFF watch list (Solana Pump.fun + FOMO coins, clickable into chart)
  const hnWatchLine = (d) => { const h = d.hip3new; if (!h || !h.enabled || !(h.watch || []).length) return "";
    const items = h.watch.slice(0, 10).map((w) => '<span class="apc">' + coin(w.coin || ("xyz:" + w.sym), false, { kind: "perp" }) + "<b>" + esc(w.sym) + '</b> <span class="num">' + (w.vol >= 1e6 ? "$" + (w.vol / 1e6).toFixed(1) + "M" : "$" + Math.round(w.vol / 1e3) + "k") + '</span> <span class="mut">' + esc(w.max_lev) + "x</span></span>").join(" ");
    return '<div class="why apw hnw" style="margin:6px 4px 0"><span class="wl-lbl">HIP-3 NEW (' + esc(h.count || h.watch.length) + " xyz)</span>" + items + "</div>"; };
  const msWatchLine = (d) => { const m = d.memessniff; if (!m || !m.enabled || !(m.top || []).length) return "";
    return '<div class="why apw msw" style="margin:6px 4px 0"><span class="wl-lbl">MEMES SNIFF Top (Solana' + (m.ts ? ", " + hm(m.ts) : "") + ")</span>" +
      m.top.slice(0, 6).map((w) => {
        const s = w.mint ? ' data-s="' + esc(w.mint) + '" style="cursor:pointer;text-decoration:underline dotted"' : "";
        return '<span class="apc">' + coin(w.symbol, false, Object.assign({ kind: "meme" }, w)) + "<b" + s + ">" + esc(w.symbol) + '</b> <span class="mut num">' + esc(w.posts_1h || 0) + "p · $" + nf((w.mc || 0) / 1e3, 0) + "k</span></span>";
      }).join(" ") + "</div>"; };
  // GB-131: lookup any Solana meme coin (open position, closed trade, or MEMES SNIFF top candidate) for chart rendering
  function memeInfo(mint) {
    if (!mint) return null;
    const d = D() || {};
    const op = positions().find((p) => p.kind === "meme" && p.mint === mint);
    if (op) return { mint: op.mint, market: op.market, pair: op.pair, mark: op.mark, agent: op.agent, side: op.side, pos: op };
    const sn = ((d.memessniff || {}).top || []).find((x) => x.mint === mint && x.pair);
    if (sn) return { mint: sn.mint, market: sn.symbol, pair: sn.pair, mark: sn.price, vol1: sn.vol1, mc: sn.mc, agent: "memessniff" };
    const cl = (d.closed_list || []).find((c) => c.kind === "meme" && c.mint === mint && c.pair);
    if (cl) return { mint: cl.mint, market: cl.market, pair: cl.pair, mark: cl.exit, agent: cl.agent };
    return null;
  }
    const apWatchLine = (d) => { const m = d.aktienperp; if (!m || !m.enabled || !(m.watch || []).length) return "";
    const f = (x) => x >= 1e9 ? (x / 1e9).toFixed(2) + "B" : (x / 1e6).toFixed(0) + "M";
    return '<div class="why apw" style="margin:6px 4px 0">AKTIEN PERP Watchlist (Top ' + esc(m.top_n) + " nach Open Interest" + (m.refreshed ? ", Stand " + hm(m.refreshed) : "") + "): " +
      m.watch.map((w) => '<span class="apc">' + coin(w.coin) + "<b>" + esc(w.sym) + "</b> $" + f(w.oi_usd) + ' <span class="mut">' + esc(w.lev) + "x</span></span>").join(" ") +
      (m.weekend_block ? ' <span class="org">' + esc(m.weekend_block) + "</span>" : "") + (m.live ? "" : ' <span class="mut">· PAPER</span>') + "</div>"; };
  const COIN = { BTC: ["#f7931a", "₿"], ETH: ["#627eea", "Ξ"], SOL: ["#9945ff", "S"], XRP: ["#2a2f36", "X"], BNB: ["#f3ba2f", "B"], HYPE: ["#50d2c1", "H"], DOGE: ["#c2a633", "D"] };
  let state = null, tick = null, liveOrigin = localStorage.getItem("desk_live_origin") || "";
  let sel = localStorage.getItem("desk_sel") || "BTC", tf = localStorage.getItem("desk_tf") || "5m";
  let tabSB = "board", tabPos = "pos", tabR = "perps";
  let chart = null, rsiChart = null, series = {}, priceLines = [], lastCandles = [], uiBuilt = false, loadSeq = 0;
  let ctxs = {}, spark = {}, moves = [], minis = {}, lastVals = {}, seenWire = new Set(), seenChips = new Set();

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/savip/gi, "olli81").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf = (x, d) => Number(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  // GB-133: tiny meme prices -> significant digits, never 0.00
  const pxDec = (x) => { const a = Math.abs(+x); if (!a || !isFinite(a) || a >= 0.01) return 0; return Math.min(12, Math.max(6, Math.ceil(-Math.log10(a)) + 3)); };
  const pxSig = (x) => { const a = Math.abs(+x); if (!isFinite(+x)) return "–"; if (a === 0) return "0"; if (a < 0.01) return Number(x).toFixed(pxDec(x)); return null; };
  const chartFmt = (ref) => { const dd = pxDec(ref); return dd ? { type: "custom", minMove: Math.pow(10, -dd), formatter: (v) => pxSig(v) } : { type: "price", precision: Math.abs(ref) >= 1000 ? 1 : Math.abs(ref) >= 1 ? 3 : 4, minMove: Math.abs(ref) >= 1000 ? 0.1 : Math.abs(ref) >= 1 ? 0.001 : 0.0001 }; };
  const px = (x) => x == null || isNaN(x) ? "–" : Math.abs(x) > 0 && Math.abs(x) < 0.01 ? pxSig(x) : Math.abs(x) >= 1000 ? nf(x, Math.abs(x) >= 10000 ? 0 : 1) : Math.abs(x) >= 1 ? nf(x, 3) : Number(x).toPrecision(4);
  const usd = (x, d = 2) => x == null || isNaN(x) ? "–" : (x < 0 ? "-$" : "$") + nf(Math.abs(x), d);
  const susd = (x, d = 2) => x == null || isNaN(x) ? "–" : (x >= 0 ? "+$" : "-$") + nf(Math.abs(x), d);
  const sp = (x, d = 2) => x == null || isNaN(x) ? "–" : (x >= 0 ? "+" : "") + Number(x).toFixed(d) + "%";
  const cls = (x) => x > 0 ? "pos" : x < 0 ? "neg" : "mut";
  const TZ = "Europe/Berlin";
  const hm = (ts) => new Date(ts * 1000).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const hms = (ts) => new Date(ts * 1000).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const dt = (ts) => new Date(ts * 1000).toLocaleString("de-DE", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const dur = (s) => { s = Math.max(0, Math.floor(s / 60)); return `${Math.floor(s / 60)}h ${String(s % 60).padStart(2, "0")}m`; };
  // Coin logos (GB-120): Hyperliquid's public coin SVGs (free, no key). kPEPE/kBONK/... (1000x perps) use the base coin's logo.
  // Memes use their own token image when the desk data carries one. If an image fails, the colored letter circle underneath shows.
  const HL_ICON = "https://app.hyperliquid.xyz/coins/";
  const coinImg = (o) => { if (!o || typeof o !== "object") return ""; const u = o.image || o.image_url || o.imageUrl || o.logo || o.icon; return typeof u === "string" && /^https:\/\//i.test(u) ? u : ""; };
  // GB-132: meme logo registry (MEMES SNIFF positions, closed trades, shift board, tokens) keyed by mint / market
  const LOGOS = new Map();
  const logoReg = (d) => { const add = (x) => { const u = coinImg(x); if (!u || !x || (x.kind !== "meme" && x.agent !== "memessniff")) return; if (x.mint) LOGOS.set(x.mint, u); if (x.market) LOGOS.set(x.market, u); if (x.symbol) LOGOS.set(x.symbol, u); };
    (d.positions || []).forEach(add); (d.closed_list || []).forEach(add); (d.signals || []).forEach(add); (d.trades || []).forEach(add); ((d.memessniff || {}).top || []).forEach((x) => add(Object.assign({ kind: "meme" }, x)));
    Object.values(d.timeline || {}).forEach((a) => ((a && a.trades) || []).forEach(add)); };
  // GB-125: icon cache. Each icon URL is loaded once (shared across all places it appears); URLs that really failed are
  // remembered so later renders show the letter fallback right away instead of retrying (and flashing) on every refresh.
  const ICON_OK = new Set(), ICON_BAD = new Set(), ICON_WAIT = new Map();
  const iconPreload = (u) => {
    if (!u || ICON_OK.has(u) || ICON_BAD.has(u) || ICON_WAIT.has(u)) return;
    const im = new Image(); im.decoding = "async"; im.referrerPolicy = "no-referrer";
    ICON_WAIT.set(u, im);
    im.onload = () => { ICON_WAIT.delete(u); if (im.naturalWidth > 0) ICON_OK.add(u); else ICON_BAD.add(u); };
    im.onerror = () => { ICON_WAIT.delete(u); ICON_BAD.add(u); };
    im.src = u;
  };
  const coinFail = (img) => {
    // a load aborted because the <img> left the DOM is not a broken icon
    if (!img.isConnected) return;
    const src = img.getAttribute("src") || "";
    if (!img.dataset.alt && img.dataset.base) {
      img.dataset.alt = "1"; const alt = HL_ICON + encodeURIComponent(img.dataset.base) + ".svg";
      if (ICON_BAD.has(alt)) { ICON_BAD.add(src); img.remove(); return; }
      img.src = alt; return;
    }
    if (src) ICON_BAD.add(src);
    if (img.parentElement) img.parentElement.classList.remove("has-img");
    img.remove();
  };
  const coinLoad = (img) => { const src = img.getAttribute("src") || ""; if (src && img.naturalWidth > 0) { ICON_OK.add(src); if (img.parentElement) img.parentElement.classList.add("has-img"); } };
  window.__deskCoinFail = coinFail; window.__deskCoinLoad = coinLoad;
  // GB-125: morph a container towards new HTML instead of replacing innerHTML. Existing nodes (in particular loaded coin
  // <img> elements) are updated in place and never detached, moved or recreated, so periodic refreshes cannot make icons
  // reload or flash. Unchanged containers are not touched at all.
  const syncAttrs = (a, b) => {
    for (const at of Array.from(a.attributes)) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
    for (const at of Array.from(b.attributes)) {
      if (at.name === "src" && a.tagName === "IMG" && a.getAttribute("src") === at.value) continue; // never re-assign an identical src
      if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    }
    // form state is a property, not an attribute
    if (a.tagName === "INPUT" && a.type !== "file" && a.value !== b.value) a.value = b.value;
  };
  const morphNode = (a, b) => {
    if (a.nodeType === 3 || a.nodeType === 8) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
    if (a.nodeType !== 1) return;
    syncAttrs(a, b);
    if (a.tagName === "IMG" || a.tagName === "CANVAS") return;
    morphKids(a, b);
  };
  const morphKids = (a, b) => {
    let i = 0;
    const bn = Array.from(b.childNodes); // static copy: appending moves nodes out of the fragment
    while (i < bn.length) {
      const bc = bn[i], ac = a.childNodes[i];
      if (!ac) { a.appendChild(bc); i++; continue; } // bc is moved out of the template fragment
      if (ac.nodeType !== bc.nodeType || (ac.nodeType === 1 && (ac.tagName !== bc.tagName || ac.namespaceURI !== bc.namespaceURI))) a.replaceChild(bc, ac);
      else morphNode(ac, bc);
      i++;
    }
    while (a.childNodes.length > i) a.removeChild(a.lastChild);
  };
  const setHTML = (el, html) => {
    if (!el || el.__h === html) return false;
    el.__h = html;
    const t = document.createElement("template"); t.innerHTML = html;
    morphKids(el, t.content);
    return true;
  };
  const hue = (s) => { let h = 0; const t = String(s || ""); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 360; return "hsl(" + h + ",55%,38%)"; };
  const tokenGlyph = (s) => {
    let h = 0; const t = String(s || ""); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    const shapes = [
      '<polygon points="12,3 20,12 12,21 4,12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>',
      '<polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round"/><path d="M9 12h6M12 9v6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
      '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><polygon points="12,6.5 16.8,14.8 7.2,14.8" fill="currentColor"/>',
      '<path d="M12 3l2.6 5.8L21 10l-4.6 4.2 1.2 6.3L12 17.4 6.4 20.5l1.2-6.3L3 10l6.4-1.2z" fill="currentColor"/>',
    ];
    return '<svg class="cl-svg" viewBox="0 0 24 24" aria-hidden="true">' + shapes[h % shapes.length] + "</svg>";
  };
  const coin = (m, big, o) => {
    const sym = String(m || "?"), lgo = (o && typeof o === "object" && o.kind && o.kind !== "meme") ? "" : (LOGOS.get(sym) || (o && o.mint && LOGOS.get(o.mint)) || "");
    const meme = !!(o && typeof o === "object" && o.kind === "meme") || !!lgo;
    const c = COIN[sym] || [meme ? hue(sym) : "#2a3140", sym.replace(/^[a-z0-9]+:/, "").replace(/^k(?=[A-Z])/, "").slice(0, 1).toUpperCase()];
    let src = "", base = "";
    const mi = meme ? (coinImg(o) || lgo) : "";
    if (mi) src = mi;
    else if (/^[A-Za-z0-9:_.-]+$/.test(sym)) {
      const k = /^k[A-Z]/.test(sym) ? sym.slice(1) : sym;
      src = HL_ICON + encodeURIComponent(k) + ".svg";
      if (k.includes(":")) base = k.split(":").pop();
    }
    if (src && ICON_BAD.has(src)) {
      const alt = base ? HL_ICON + encodeURIComponent(base) + ".svg" : "";
      src = alt && !ICON_BAD.has(alt) ? alt : ""; base = "";
    }
    if (src) iconPreload(src);
    const okCls = src && ICON_OK.has(src) ? " has-img" : "";
    const mCls = mi ? " is-meme" : "";
    const img = src ? `<img class="ci" src="${esc(src)}" alt="" decoding="async" referrerpolicy="no-referrer"${base ? ` data-base="${esc(base)}"` : ""} onload="window.__deskCoinLoad&&window.__deskCoinLoad(this)" onerror="window.__deskCoinFail&&window.__deskCoinFail(this)">` : "";
    return `<span class="coin${big ? " lg" : ""}${okCls}${mCls}" style="background:${c[0]}"><span class="cl">${tokenGlyph(sym)}</span>${img}</span>`;
  };
  const sideOf = (x) => String(x || "").toLowerCase();
  const sdCls = (side) => sideOf(side) === "long" ? "sd-long" : sideOf(side) === "short" ? "sd-short" : "";
  const openSide = (k, meme) => { const p = positions().find((x) => (meme ? x.kind === "meme" && x.mint === k : x.kind !== "meme" && x.market === k)); return p ? sdCls(p.side) : ""; };
  const hlUrl = (m) => `https://app.hyperliquid.xyz/trade/${encodeURIComponent(m)}`;

  function fetchT(url, ms, opts) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms || 10000);
    return fetch(url, Object.assign({ cache: "no-store", signal: c.signal }, opts || {})).finally(() => clearTimeout(t));
  }
  const hlPost = async (body, ms) => (await fetchT(HL, ms || 10000, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  function dataPath() {
    const h = (location.hash || "").replace(/^#/, "");
    let v = null;
    if (h.startsWith("d=") || h.startsWith("k=")) { const cut = h.search(/[&/]/); v = decodeURIComponent(cut === -1 ? h.slice(2) : h.slice(2, cut)); }
    v = v || new URLSearchParams(location.search).get("d");
    if (v && v.length >= 20) { localStorage.setItem(LS_KEY, v); if (location.hash) history.replaceState(null, "", location.pathname); return v; }
    return localStorage.getItem(LS_KEY);
  }
  window.addEventListener("hashchange", () => {
    const h = (location.hash || "").replace(/^#/, "");
    if (!(h.startsWith("d=") || h.startsWith("k="))) return;
    const before = localStorage.getItem(LS_KEY); const v = dataPath();
    if (v && v !== before) location.reload();
  });
  function gate() {
    $("#app").innerHTML = `<div class="gate"><div class="brand" style="justify-content:center"><span class="logo">${LOGO}</span>olli81 Trading Desk</div><h1>Zugang einrichten</h1>
      <p class="mut">Füge den Zugangscode aus dem Chat ein. Das ist nur einmal nötig.</p>
      <input id="dpIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Zugangscode"><button id="dpBtn">SPEICHERN</button></div>`;
    $("#dpBtn").onclick = () => { let v = ($("#dpIn").value || "").trim(); const m = v.match(/[#&?][dk]=([^&]+)/); if (m) v = decodeURIComponent(m[1]);
      if (v.length < 20) return; localStorage.setItem(LS_KEY, v); location.reload(); };
  }

  // ---------------------------------------------------------------- layout
  function build() {
    $("#app").innerHTML = `
    <div class="hdr">
      <div><div class="brand"><span class="logo">${LOGO}</span><span>olli81</span><span class="sub">Hyperliquid Desk</span></div></div>
      <div class="tp-prog" id="trendProg" hidden></div>
      <div class="clock num" id="clock">--:--:--<small>Europe/Berlin</small></div>
    </div>
    <div class="hrow">
      <div class="big"><div class="lbl" id="balLabel">Balance 24/7</div><div class="hval"><b class="num" id="payroll">–</b><span class="real-hl num" id="realCash" hidden></span></div></div>
      <div class="eq"><div class="lbl" id="eqLabel">Equity</div><b class="num" id="eqlive">–</b><span class="d num" id="eqd"></span></div>
      <div class="stats" id="stats"></div>
    </div>
    <div class="pills" id="pills"></div>
    <div class="act"><span class="lbl">Activity</span><div class="acts" id="acts"></div></div>
    <div class="ap-grid" id="actPos" hidden></div>
    <div class="card">
      <div class="tabs" id="sbtabs"><span class="t on" data-t="board">Shift board</span><span class="t" data-t="time">Timesheet</span><span class="t" data-t="pay">Payroll</span><span class="t" data-t="octo">Octo Deck</span><span class="r" id="onshift"></span></div>
      <div id="octoDeck" class="od-wrap" hidden></div>
      <div class="sb-hero"><div class="dayv" id="dayv"></div><div class="kb-stage" id="kbot"></div></div>
      <div id="kbScanFeed" class="kb-scan-feed" hidden aria-hidden="true"></div>
      <div class="tw" id="sb"></div><div class="sbfoot" id="sbfoot"></div>
    </div>
    <div class="card sf-card" id="shadowScore" hidden></div>
    <div class="g2">
      <div class="card ch">
        <div class="chh"><div class="sym" id="symh"></div><div class="box" id="bxp"><span>Price</span><b class="num">–</b></div><div class="box" id="bxc"><span>1H change</span><b class="num">–</b></div>
          <div class="box" id="bxv"><span>24H volume</span><b class="num">–</b></div><div class="box" id="bxf"><span>Funding 1h</span><b class="num">–</b></div></div>
        <div class="syms" id="syms"></div>
        <div class="tfs" id="tfs"></div>
        <div class="leg num" id="legend"></div>
        <div id="chart"></div><div class="leg num" id="rsil" style="margin:2px 0 0">RSI 14</div><div id="rsi"></div>
        <div class="posline num" id="posline"></div>
      </div>
      <div class="rcol">
        <div class="card"><div class="tabs" id="rtabs"><span class="t on" data-t="perps">Perps</span><span class="t" data-t="regime">Regime</span></div><div class="tw" id="perps"></div></div>
        <div class="card"><div class="tabs"><span class="t on">News wire</span><span class="r mut" id="wiren"></span></div><div class="wire" id="wire"></div></div>
      </div>
    </div>
    <div class="g3">
      <div class="card"><div class="mh"><div class="tabs"><span class="t on">Equity</span></div><span class="mut num" id="eqfrom"></span></div><div class="mini" id="m_eq"></div><div class="empty" id="e_eq"></div></div>
      <div class="card"><div class="mh"><div class="tabs"><span class="t on">Drawdown</span></div><span class="num" id="ddmax"></span></div><div class="mini" id="m_dd"></div><div class="empty" id="e_dd"></div></div>
      <div class="card"><div class="mh"><div class="tabs"><span class="t on">Realized PnL</span></div><span class="num" id="rpn"></span></div><div class="mini" id="m_rp"></div><div class="empty" id="e_rp"></div></div>
    </div>
    <div class="g3">
      <div class="card"><div class="mh"><div class="tabs"><span class="t on">OI delta</span><span class="mut" id="oim"></span></div><span class="mut">$ / 5m</span></div><div class="mini" id="m_oi"></div><div class="empty" id="e_oi"></div></div>
      <div class="card"><div class="mh"><div class="tabs"><span class="t on">Funding</span><span class="mut" id="fum"></span></div><span class="mut">% / h</span></div><div class="mini" id="m_fu"></div><div class="empty" id="e_fu"></div></div>
      <div class="card"><div class="mh"><div class="tabs"><span class="t on">Risk</span></div><span id="riskst"></span></div><div class="kv num" id="risk"></div><div class="srcs" id="sources"></div></div>
    </div>
    <div class="gpos">
      <div class="card"><div class="tabs" id="ptabs"><span class="t on" data-t="pos">Positions</span><span class="t" data-t="hist">Trade history</span><span class="t" data-t="sig">Signals &amp; blocks</span><span class="t" data-t="chk">Agent checks</span><span class="t" data-t="ev">Events</span><span class="r mut" id="pcount"></span></div>
        <div class="tw" id="ptable"></div><div class="pfoot num" id="pfoot"></div></div>
      <div class="card"><div class="tabs"><span class="t on">Trades</span><span class="t">24/7</span><span class="r num" id="wl"></span></div><div class="grid24" id="grid"></div><div class="pfoot num" id="gfoot"></div></div>
    </div>
    <div class="card strat"><div class="tabs"><span class="t on">Strategien · Kapitalkurve netto nach Gebühren</span></div><div id="strat"></div></div>
    <div class="foot">olli81 Trading Desk · Hyperliquid Desk (Donchian + Squeeze) · Modus: /mode live · /mode paper in Telegram · Charts: TradingView Lightweight Charts™</div>
    <div class="tick"><div class="in num" id="ticker"></div></div>`;
    $("#tfs").innerHTML = Object.keys(TF_MS).map((k) => `<button class="btn ${k === tf ? "on" : ""}" data-tf="${k}">${k}</button>`).join("") + `<span class="mut" style="margin-left:10px;font-size:12px">ƒx EMA · VWAP · BB · RSI</span>`;
    $("#tfs").onclick = (e) => { const b = e.target.closest("[data-tf]"); if (!b) return; tf = b.dataset.tf; localStorage.setItem("desk_tf", tf);
      [...$("#tfs").querySelectorAll("[data-tf]")].forEach((x) => x.classList.toggle("on", x.dataset.tf === tf)); loadCandles(true); };
    $("#syms").onclick = (e) => { const b = e.target.closest("[data-s]"); if (!b) return; sel = b.dataset.s; localStorage.setItem("desk_sel", sel); render(); loadCandles(true); };
    const tabber = (id, set) => { $(id).onclick = (e) => { const t = e.target.closest("[data-t]"); if (!t) return; set(t.dataset.t); [...$(id).querySelectorAll("[data-t]")].forEach((x) => x.classList.toggle("on", x === t)); render(); }; };
    tabber("#sbtabs", (t) => tabSB = t); tabber("#ptabs", (t) => tabPos = t); tabber("#rtabs", (t) => tabR = t);
    const base = { autoSize: true, layout: { background: { color: "#0c0d0f" }, textColor: "#80858f", fontFamily: "Inter", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "#141619" }, horzLines: { color: "#141619" } }, rightPriceScale: { borderColor: "#1f2125" }, crosshair: { mode: 0 },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#1f2125" },
      localization: { timeFormatter: (t) => new Date(t * 1000).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) } };
    chart = LightweightCharts.createChart($("#chart"), base);
    series.c = chart.addCandlestickSeries({ upColor: "#2fd46b", downColor: "#ff6a2a", borderVisible: false, wickUpColor: "#2fd46b", wickDownColor: "#ff6a2a" });
    series.vol = chart.addHistogramSeries({ priceFormat: { type: "volume" }, priceScaleId: "v", lastValueVisible: false, priceLineVisible: false });
    chart.priceScale("v").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
    const line = (color, w = 1, style = 0) => chart.addLineSeries({ color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    series.e8 = line("#a78bfa"); series.e21 = line("#ff9f0a"); series.e20 = line("#3ad1e6", 2); series.e50 = line("#f5c542");
    series.bbu = line("#5c6578", 1, 2); series.bbl = line("#5c6578", 1, 2); series.vw = line("#d946ef", 1, 1);
    rsiChart = LightweightCharts.createChart($("#rsi"), Object.assign({}, base, { timeScale: { visible: false }, rightPriceScale: { borderColor: "#1f2125", scaleMargins: { top: 0.1, bottom: 0.1 } } }));
    series.rsi = rsiChart.addLineSeries({ color: "#c4b5fd", lineWidth: 1, priceLineVisible: false, crosshairMarkerVisible: false });
    series.rsi.createPriceLine({ price: 70, color: "#3a2d2d", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    series.rsi.createPriceLine({ price: 30, color: "#2d3a30", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (r) rsiChart.timeScale().setVisibleLogicalRange(r); });
    const mini = (id) => LightweightCharts.createChart($(id), Object.assign({}, base, { handleScroll: false, handleScale: false, grid: { vertLines: { visible: false }, horzLines: { color: "#141619" } } }));
    minis.eq = mini("#m_eq"); minis.dd = mini("#m_dd"); minis.rp = mini("#m_rp"); minis.oi = mini("#m_oi"); minis.fu = mini("#m_fu");
    series.eq = minis.eq.addAreaSeries({ lineColor: "#3b82f6", topColor: "rgba(59,130,246,.25)", bottomColor: "rgba(59,130,246,0)", lineWidth: 2, priceLineVisible: false });
    series.dd = minis.dd.addAreaSeries({ lineColor: "#ff6a2a", topColor: "rgba(255,106,42,0)", bottomColor: "rgba(255,77,61,.35)", lineWidth: 2, invertFilledArea: true, priceLineVisible: false });
    series.rp = minis.rp.addHistogramSeries({ priceLineVisible: false });
    series.oi = minis.oi.addHistogramSeries({ priceLineVisible: false });
    series.fu = minis.fu.addLineSeries({ color: "#3ad1e6", lineWidth: 2, priceLineVisible: false, priceFormat: { type: "price", precision: 4, minMove: 0.0001 } });
    setInterval(clock, 1000); clock(); setInterval(dayTick, 1000);
    // GB-120 mobile: collapsible secondary sections (mini charts, OI/Funding/Risk); state remembered per device
    document.querySelectorAll(".g3").forEach((g, gi) => {
      const key = "desk_fold_" + gi; let folded = false; try { folded = localStorage.getItem(key) === "1"; } catch (e) {}
      g.classList.toggle("folded", folded);
      g.querySelectorAll(".card").forEach((c) => {
        const h = c.querySelector(".mh"); if (!h) return;
        const b = document.createElement("button"); b.type = "button"; b.className = "fold"; b.setAttribute("aria-label", "Ein-/ausklappen");
        b.innerHTML = '<span class="fchev"></span>'; h.appendChild(b);
        b.onclick = () => { const f = !g.classList.contains("folded"); g.classList.toggle("folded", f); try { localStorage.setItem(key, f ? "1" : "0"); } catch (e) {}
          if (!f) setTimeout(() => window.dispatchEvent(new Event("resize")), 50); };
      });
    });
    let rsz = 0; window.addEventListener("resize", () => { clearTimeout(rsz); rsz = setTimeout(() => { layoutActivity(); layoutTicker(); }, 150); });
    uiBuilt = true;
  }
  function clock() { $("#clock").innerHTML = new Date().toLocaleTimeString("de-DE", { timeZone: TZ, hour12: false }) + "<small>Europe/Berlin</small>"; }

  // ---------------------------------------------------------------- indicators (same math as savip/ind.py)
  function ema(xs, n) { const k = 2 / (n + 1); const o = new Array(xs.length).fill(null); if (xs.length < n) return o;
    let s = 0; for (let i = 0; i < n; i++) s += xs[i]; o[n - 1] = s / n; for (let i = n; i < xs.length; i++) o[i] = xs[i] * k + o[i - 1] * (1 - k); return o; }
  function boll(xs, n = 20, kk = 2) { const u = [], l = []; for (let i = 0; i < xs.length; i++) { if (i < n - 1) { u.push(null); l.push(null); continue; }
      const w = xs.slice(i - n + 1, i + 1); const m = w.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n); u.push(m + kk * sd); l.push(m - kk * sd); } return [u, l]; }
  function rsiSeries(xs, n = 14) { const o = new Array(xs.length).fill(null); if (xs.length <= n) return o; let g = 0, l = 0;
    for (let i = 1; i <= n; i++) { const d = xs[i] - xs[i - 1]; g += Math.max(d, 0); l += Math.max(-d, 0); } g /= n; l /= n; o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (let i = n + 1; i < xs.length; i++) { const d = xs[i] - xs[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } return o; }
  function vwapDay(cs) { const out = []; let pv = 0, vv = 0, day = null;
    for (const c of cs) { const d = new Date(c.time * 1000).toLocaleDateString("de-DE", { timeZone: TZ }); if (d !== day) { day = d; pv = 0; vv = 0; }
      const tp = (c.high + c.low + c.close) / 3; pv += tp * c.v; vv += c.v; out.push({ time: c.time, value: vv > 0 ? pv / vv : tp }); } return out; }

  // ---------------------------------------------------------------- data helpers
  const D = () => state && state.desk;
  let viewMode = "PAPER";
  function syncMode(d) {
    viewMode = String((d && d.mode) || "PAPER").toUpperCase();
    return viewMode;
  }
  function agentOn(d, a) {
    if (!d) return false;
    if (Array.isArray(d.agents)) return d.agents.includes(a) && a !== "chief" && a !== "guard";
    const v = (d.agent_view || []).find((x) => x.agent === a);
    return !!v && !!v.enabled && v.status !== "off" && a !== "chief" && a !== "guard";
  }
  function activeAgents(d) {
    return ((d && d.agent_view) || []).filter((a) => agentOn(d, a.agent) && a.enabled !== false && a.status !== "off");
  }
  // Display a mode-specific copy; the published state and stored history stay unchanged.
  function modeData(d) {
    const vm = syncMode(d);
    if (d.__modeView === vm) return d;
    const out = Object.assign({}, d);
    const same = (x) => String((x && x.mode) || "").toUpperCase() === vm;
    const ms = d.mode_stats && d.mode_stats[vm];
    out.positions = (d.positions || []).filter(same);
    out.closed_list = (ms && Array.isArray(ms.closed_list) ? ms.closed_list : (d.closed_list || [])).filter(same);
    out.trades = (d.trades || []).filter((t) => !t.mode || same(t));
    out.signals = (d.signals || []).filter((x) => !x.mode || same(x));
    out.agent_view = activeAgents(d);
    if (Array.isArray(d.agents)) {
      out.agent_checks = (d.agent_checks || []).filter((c) => agentOn(d, c.agent));
    }
    if (ms) {
      const open = (d.positions || []).filter(same).reduce((a, x) => a + Number(x.pnl_usd || 0), 0);
      const s0 = d.session_start_ts || 0;
      out.curve = ms.curve || [];
      out.payroll = ms.payroll || {};
      out.strategies = Object.assign({}, d.strategies || {}, { list: ms.strategies || [] });
      out.risk = Object.assign({}, d.risk || {}, { trades: ms.trades, win_rate: ms.win_rate, total_pnl: ms.total_pnl,
        max_dd: ms.max_dd, open_pnl: open });
      const tl = {};
      Object.keys(d.timeline || {}).forEach((a) => {
        const t = d.timeline[a] || {};
        tl[a] = Object.assign({}, t, { trades: (t.trades || []).filter((x) => !x.mode || same(x)) });
      });
      out.timeline = tl;
      if (vm === "LIVE") {
        const realized = out.closed_list.filter((c) => c.closed_at >= s0).reduce((a, c) => a + Number(c.pnl_usd || 0), 0);
        out.risk.session_pnl = realized + open;
      }
    }
    Object.defineProperty(out, "__modeView", { value: vm });
    return out;
  }
  function closedList(d) {
    syncMode(d || D());
    return ((d && d.closed_list) || []).filter((c) => String(c.mode || "").toUpperCase() === viewMode);
  }
  function positions() {
    const d = D(); if (!d) return [];
    syncMode(d);
    return (d.positions || []).filter((p0) => String(p0.mode || "").toUpperCase() === viewMode).map((p0) => { const p = Object.assign({}, p0); const lv = tick && (tick.positions || []).find((x) => x.id === p.id);
      if (lv && lv.mark) { p.mark = lv.mark; p.pnl_usd = lv.pnl_usd_live; } else if (p.kind !== "meme" && ctxs[p.market]) { p.mark = ctxs[p.market].mark; const q = p.size_usd / p.entry; p.pnl_usd = (p0.pnl_usd || 0) + q * (p.mark - (p0.mark || p.entry)) * (p.side === "long" ? 1 : -1); }
      p.roe = p.size_usd && p.lev ? p.pnl_usd / (p.size_usd / p.lev) * 100 : null; return p; });
  }
  function markOf(m) { return (tick && tick.marks && tick.marks[m]) || (ctxs[m] && ctxs[m].mark) || ((D() || {}).marks || {})[m]; }
  function perpsList() {
    const d = D(); if (!d) return [];
    const scan = ((d.hl_scan || {}).coins || []).map((c) => c.coin);
    const legacy = ["trend", "range", "funding", "flush", "news"].some((a) => agentOn(d, a));
    const base = d.hl_scan ? [...scan, ...(legacy ? Object.keys((d.watch || {}).perps || {}) : [])] : Object.keys((d.watch || {}).perps || {});
    const vm = String(d.mode || "PAPER").toUpperCase();
    return [...new Set([...base, ...(d.positions || []).filter((p) => p.kind !== "meme" && String(p.mode || "").toUpperCase() === vm).map((p) => p.market)])];
  }
  function sessionTrades() { const d = D(); if (!d) return []; const s0 = d.session_start_ts || 0;
    return closedList(d).filter((c) => c.closed_at >= s0).sort((a, b) => a.closed_at - b.closed_at); }
  const RM = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tw = {};
  function tween(el, v, fmt) {
    if (!el) return; const to = Number(v), prev = tw[el.id];
    if (v == null || isNaN(to) || RM() || prev == null || prev === to) { if (el._tw) cancelAnimationFrame(el._tw); el._tw = 0; el.textContent = fmt(v); if (!isNaN(to)) tw[el.id] = to; return; }
    tw[el.id] = to; const from = prev, t0 = performance.now(), dur = 550;
    if (el._tw) cancelAnimationFrame(el._tw);
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e); el._tw = k < 1 ? requestAnimationFrame(step) : 0; };
    el._tw = requestAnimationFrame(step);
  }
  const FLASH_TOP = new Set(["#payroll", "#stats", "#eqlive", "#eqd", "#daypnl", "#dayv"]);
  function flash(id, v) { if (FLASH_TOP.has(id)) return; /* GB-153 v112 */ const el = $(id); if (!el) return; if (lastVals[id] != null && v != null && v !== lastVals[id]) { el.classList.remove("flash-g", "flash-r"); void el.offsetWidth; el.classList.add(v > lastVals[id] ? "flash-g" : "flash-r"); } lastVals[id] = v; }
  function sparkSvg(cs, w = 100, h = 18) {
    if (!cs || cs.length < 2) return `<svg class="spark"></svg>`;
    const v = cs.map((c) => c.close), lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1;
    const pts = v.map((x, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - 2 - (x - lo) / r * (h - 4)).toFixed(1)}`).join(" ");
    const col = v[v.length - 1] >= v[0] ? "#2fd46b" : "#ff6a2a";
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline fill="none" stroke="${col}" stroke-width="1.3" points="${pts}"/></svg>`;
  }

  // ---------------------------------------------------------------- market data (public HL API)
  async function loadMarket() {
    try {
      const j = await hlPost({ type: "metaAndAssetCtxs" });
      const uni = (j[0] || {}).universe || [];
      uni.forEach((u, i) => { const c = (j[1] || [])[i] || {}; ctxs[u.name] = { mark: +c.markPx, prev: +c.prevDayPx, vol: +c.dayNtlVlm, funding: +c.funding * 100, oi: +c.openInterest, maxLev: u.maxLeverage }; });
    } catch (e) { /* keep last */ }
    // GB-124: HIP-3 stock perps (xyz:NVDA ...) live on their own dex; fetch only when one is open/watched
    for (const dex of [...new Set(perpsList().filter((m) => m.includes(":")).map((m) => m.split(":")[0]))]) {
      try { const j = await hlPost({ type: "metaAndAssetCtxs", dex });
        ((j[0] || {}).universe || []).forEach((u, i) => { const c = (j[1] || [])[i] || {}; ctxs[u.name] = { mark: +c.markPx, prev: +c.prevDayPx, vol: +c.dayNtlVlm, funding: +c.funding * 100, oi: +c.openInterest, maxLev: u.maxLeverage }; });
      } catch (e) { /* keep last */ }
    }
    const end = Date.now(), start = end - 300e3 * 30;
    await Promise.all(perpsList().map(async (m) => {
      try { const r = await hlPost({ type: "candleSnapshot", req: { coin: m, interval: "5m", startTime: start, endTime: end } });
        spark[m] = (r || []).map((c) => ({ time: Math.floor(c.t / 1000), close: +c.c, open: +c.o, v: +c.v }));
      } catch (e) {}
    }));
    buildMoves(); render();
  }
  function buildMoves() {
    // public 5m tape moves for the watched perps (closed candles only), shown in the news wire like the video's "alerts"
    const out = [];
    for (const m of Object.keys(spark)) {
      const cs = spark[m]; if (!cs || cs.length < 22) continue;
      for (let i = cs.length - 13; i < cs.length - 1; i++) {
        const c = cs[i]; const ch = (c.close - c.open) / c.open * 100;
        const avg = cs.slice(Math.max(0, i - 20), i).reduce((a, b) => a + b.v, 0) / Math.min(20, i);
        if (Math.abs(ch) >= 0.3) out.push({ ts: c.time + 300, kind: "move", market: m, ch, volx: avg ? c.v / avg : null });
      }
    }
    moves = out;
  }

  async function loadCandles(fit) {
    if (!chart) return;
    const my = ++loadSeq;
    try {
      let cs = [];
      const pm = memeInfo(sel);
      if (pm) {
        if (!pm.pair) return;
        const map = { "1m": ["minute", 1], "5m": ["minute", 5], "15m": ["minute", 15], "1h": ["hour", 1], "4h": ["hour", 4], "1d": ["day", 1] }[tf];
        const r = await fetchT(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(pm.pair)}/ohlcv/${map[0]}?aggregate=${map[1]}&limit=300`, 10000);
        const j = await r.json(); cs = ((j.data || {}).attributes || {}).ohlcv_list || [];
        cs = cs.map((x) => ({ time: x[0], open: +x[1], high: +x[2], low: +x[3], close: +x[4], v: +x[5] })).sort((a, b) => a.time - b.time);
      } else {
        const end = Date.now(); const start = end - TF_MS[tf] * 300;
        const j = await hlPost({ type: "candleSnapshot", req: { coin: sel, interval: tf, startTime: start, endTime: end } });
        cs = (j || []).map((c) => ({ time: Math.floor(c.t / 1000), open: +c.o, high: +c.h, low: +c.l, close: +c.c, v: +c.v }));
      }
      if (my !== loadSeq || !cs.length) return;
      lastCandles = cs;
      { const pf = chartFmt(cs[cs.length - 1].close); ["c", "e8", "e21", "e20", "e50", "bbu", "bbl", "vw"].forEach((k) => series[k] && series[k].applyOptions({ priceFormat: pf })); }
      series.c.setData(cs.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
      series.vol.setData(cs.map((c) => ({ time: c.time, value: c.v, color: c.close >= c.open ? "rgba(47,212,107,.35)" : "rgba(255,106,42,.35)" })));
      const cl = cs.map((c) => c.close), T = cs.map((c) => c.time);
      const put = (s, arr) => s.setData(arr.map((v, i) => v == null ? null : { time: T[i], value: v }).filter(Boolean));
      const none = (s) => s.setData([]);
      const e20 = ema(cl, 20), e50 = ema(cl, 50), e8 = ema(cl, 8), e21 = ema(cl, 21);
      put(series.e20, e20); put(series.e50, e50);
      if (tf === "1m") { put(series.e8, e8); put(series.e21, e21); } else { none(series.e8); none(series.e21); }
      if (tf === "1m" || tf === "5m") series.vw.setData(vwapDay(cs)); else none(series.vw);
      if (tf === "15m") { const [u, l] = boll(cl); put(series.bbu, u); put(series.bbl, l); } else { none(series.bbu); none(series.bbl); }
      const r14 = rsiSeries(cl, 14); put(series.rsi, r14);
      const L = cs[cs.length - 1], lr = r14[r14.length - 1];
      const vwl = (tf === "1m" || tf === "5m") ? vwapDay(cs).slice(-1)[0].value : null;
      $("#legend").innerHTML = `<b class="sdm ${openSide(pm ? pm.mint : sel, !!pm)}">${esc(pm ? pm.market : sel)}USD</b> · ${tf} · ${pm ? "GeckoTerminal" : "Hyperliquid"} &nbsp;O<span class="${cls(L.close - L.open)}">${px(L.open)}</span> H<span class="${cls(L.close - L.open)}">${px(L.high)}</span> L<span class="${cls(L.close - L.open)}">${px(L.low)}</span> C<span class="${cls(L.close - L.open)}">${px(L.close)}</span> Vol ${nf(L.v, 1)}<br>` +
        `EMA <span style="color:#3ad1e6">20 ${px(e20[e20.length - 1])}</span> <span style="color:#f5c542">50 ${px(e50[e50.length - 1])}</span>` +
        (tf === "1m" ? ` <span style="color:#a78bfa">8 ${px(e8[e8.length - 1])}</span> <span style="color:#ff9f0a">21 ${px(e21[e21.length - 1])}</span>` : "") +
        (vwl ? ` · <span style="color:#d946ef">VWAP ${px(vwl)}</span>` : "") + (tf === "15m" ? ` · <span style="color:#8a93a3">BB 20,2</span>` : "") +
        ` · <span class="${(e20[e20.length - 1] || 0) >= (e50[e50.length - 1] || 0) ? "pos" : "neg"}">${(e20[e20.length - 1] || 0) >= (e50[e50.length - 1] || 0) ? "bull" : "bear"} ribbon</span>`;
      $("#rsil").textContent = `RSI 14 close ${lr == null ? "–" : lr.toFixed(1)}`;
      // 1H change from these candles
      const back = cs.find((c) => c.time >= L.time - 3600);
      if (back) { const ch = (L.close - back.open) / back.open * 100; const b = $("#bxc"); b.className = "box " + (ch >= 0 ? "up" : "dn"); b.querySelector("b").innerHTML = `${ch >= 0 ? "▲" : "▼"}${Math.abs(ch).toFixed(2)}%`; }
      drawMarks();
      if (fit) { const n = cs.length; chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 90), to: n + 4 }); }
    } catch (e) { /* keep last chart */ }
  }

  function drawMarks() {
    if (!state || !series.c || !lastCandles.length) return;
    const d = D(), key = sel;
    const t0 = lastCandles[0].time, step = TF_MS[tf] / 1000;
    const snap = (ts) => Math.floor(ts / step) * step;
    const tr = (d.trades || []).filter((t) => (t.kind === "meme" ? t.mint : t.market) === key && t.ts >= t0).sort((a, b) => a.ts - b.ts);
    series.c.setMarkers(tr.map((t) => {
      const open = t.action === "open", lg = t.side === "long";
      return { time: snap(t.ts), position: open ? (lg ? "belowBar" : "aboveBar") : (lg ? "aboveBar" : "belowBar"),
        color: open ? "#3b82f6" : (t.pnl_usd >= 0 ? "#2fd46b" : "#ff4d3d"), shape: open ? (lg ? "arrowUp" : "arrowDown") : "circle",
        text: open ? `${lg ? "Long" : "Short"} ${px(t.px)}` : `${t.action === "partial" ? "TP1" : "Exit"} ${susd(t.pnl_usd)}` };
    }));
    priceLines.forEach((pl) => series.c.removePriceLine(pl)); priceLines = [];
    const p = positions().find((x) => (x.kind === "meme" ? x.mint : x.market) === sel);
    if (p) {
      const add = (price, color, title, style = 2) => price && priceLines.push(series.c.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
      add(p.entry, "#e5e7eb", "Entry", 0); add(p.stop, "#ff4d3d", (p.mode === "LIVE" ? "LIVE SL" : "Stop")); add(p.tp1 && !p.tp1_done ? p.tp1 : null, "#2fd46b", "TP1");
      add(p.liq, "#ff9f0a", "Liq.", 1);
    }
  }

  // ---------------------------------------------------------------- render
  // ---------------------------------------------------------------- GB-120: modern animated per-strategy equity curves with bot heads
  const BOT_COL = { trend: "#3b82f6", news: "#ff9f0a", memeperp: "#3ad1e6", aktienperp: "#84cc16", memessniff: "#22c55e", hip3new: "#f43f5e", range: "#a78bfa", funding: "#f5c542", flush: "#ff7a1a", chief: "#e5e7eb", guard: "#94a3b8", all: "#eef0f3" };
  const botCol = (a) => BOT_COL[a] || hue(a).replace("38%", "58%");
  // round robot head, one face per strategy; the ring is green/red with the curve
  function botHead(agent, ring, size) {
    const c = botCol(agent), dk = "#0b0c0e";
    let face = "";
    if (agent === "trend") face = `<path d="M8.6 14.2 L11 12.4 L12.6 13.6 L15.6 10.2" stroke="${c}" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M13.6 10.1 h2.1 v2.1" stroke="${c}" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    else if (agent === "news") face = `<rect x="8.3" y="10.6" width="2.6" height="2.6" rx=".6" fill="${c}"/><rect x="13.1" y="10.6" width="2.6" height="2.6" rx=".6" fill="${c}"/><rect x="9.6" y="15" width="4.8" height="1.3" rx=".65" fill="${c}"/>`;
    else if (agent === "memeperp") face = `<path d="M8.2 11.2 l2.6 1 l-2.6 1z M15.8 11.2 l-2.6 1 l2.6 1z" fill="${c}"/><path d="M9.4 15.4 h5.2" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/><path d="M10.4 15.4 v1.2 M13.6 15.4 v1.2" stroke="${c}" stroke-width="1"/>`;
    else if (agent === "memessniff") face = `<circle cx="11.2" cy="12.2" r="2.3" stroke="${c}" stroke-width="1.3" fill="none"/><path d="M13 14 l2.4 2.3" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/><circle cx="11.2" cy="12.2" r=".7" fill="${c}"/>`;
    else if (agent === "hip3new") face = `<polygon points="12,9.8 14.4,12.2 12,14.6 9.6,12.2" fill="${c}"/><path d="M9.4 15.8 h5.2" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/>`;
    else if (agent === "aktienperp") face = `<path d="M9.6 9.6 v5 M14.4 9.2 v5" stroke="${c}" stroke-width=".9" stroke-linecap="round"/><rect x="8.7" y="10.6" width="1.8" height="2.8" rx=".4" fill="${c}"/><rect x="13.5" y="10.1" width="1.8" height="2.8" rx=".4" fill="${c}"/><path d="M9.6 16.2 l1.6 -1 l1.4 .7 l1.9 -1.4" stroke="${c}" stroke-width="1.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    else if (agent === "range") face = `<rect x="7.6" y="10.4" width="8.8" height="3.2" rx="1.6" fill="${c}" opacity=".9"/><circle cx="10" cy="12" r=".9" fill="${dk}"/><circle cx="14" cy="12" r=".9" fill="${dk}"/><path d="M10 15.6 h4" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/>`;
    else if (agent === "funding") face = `<circle cx="9.7" cy="12" r="1.3" fill="${c}"/><circle cx="14.3" cy="12" r="1.3" fill="${c}"/><circle cx="12" cy="15.6" r="1.1" fill="none" stroke="${c}" stroke-width="1.1"/>`;
    else if (agent === "flush") face = `<path d="M8.3 11 l2.6 1.2 M15.7 11 l-2.6 1.2" stroke="${c}" stroke-width="1.4" stroke-linecap="round"/><circle cx="9.8" cy="12.8" r="1" fill="${c}"/><circle cx="14.2" cy="12.8" r="1" fill="${c}"/><path d="M9.8 15.8 l1.1 -1 l1.1 1 l1.1 -1 l1.1 1" stroke="${c}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
    else if (agent === "all") face = `<circle cx="9.7" cy="12" r="1.3" fill="${c}"/><circle cx="14.3" cy="12" r="1.3" fill="${c}"/><path d="M9.4 15 q2.6 2 5.2 0" stroke="${c}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
    else face = `<circle cx="9.7" cy="12" r="1.3" fill="${c}"/><circle cx="14.3" cy="12" r="1.3" fill="${c}"/><path d="M10 15.5 h4" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/>`;
    const ant = `<line x1="12" y1="5.2" x2="12" y2="2.6" stroke="${c}" stroke-width="1.2" stroke-linecap="round"/><circle cx="12" cy="2" r="1.3" fill="${c}"/>`;
    return `<svg class="bot" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">` +
      `<circle cx="12" cy="12.4" r="10.6" fill="${ring}" opacity=".16"/><circle cx="12" cy="12.4" r="10.6" fill="none" stroke="${ring}" stroke-width="1.3" opacity=".9"/>` +
      ant + `<rect x="3.2" y="10.4" width="2" height="4.2" rx="1" fill="${c}"/><rect x="18.8" y="10.4" width="2" height="4.2" rx="1" fill="${c}"/>` +
      `<rect x="4.8" y="5.2" width="14.4" height="13.2" rx="4.6" fill="#15171b" stroke="${c}" stroke-width="1.3"/>` +
      `<rect x="6.6" y="8.6" width="10.8" height="8" rx="3" fill="${dk}"/>` + face + `</svg>`;
  }
  const stratHover = {};
  function curveCard(a, i, big) {
    const W = big ? 720 : 360, H = big ? 250 : 170, L = big ? 50 : 42, R = big ? 34 : 28, T = big ? 26 : 22, B = 22;
    const cv = (a.curve || []).filter((p) => p && isFinite(p[0]) && isFinite(p[1]));
    const net = Number(a.net || 0), up = net >= 0, col = up ? "#2fd46b" : "#ff4d3d", id = "sc" + i;
    const label = a.label || a.agent || "?";
    const head = `<div class="schh"><span class="sbadge">${botHead(a.agent, col, 26)}</span><b>${esc(label)}</b>` +
      (a.trades != null ? `<span class="mut">${a.trades} Trade${a.trades === 1 ? "" : "s"}</span>` : "") + `<span class="snet num ${cls(net)}">${susd(net)}</span></div>`;
    if (!cv.length) return `<div class="scard${big ? " big" : ""}">${head}<div class="mut" style="padding:18px 4px">${viewMode === "LIVE" ? "Noch keine geschlossenen Live-Trades." : "Noch keine geschlossenen Paper-Trades."}</div></div>`;
    const pts = [[cv[0][0], 0]].concat(cv);
    let t0 = pts[0][0], t1 = pts[pts.length - 1][0]; if (t1 <= t0) t1 = t0 + 1;
    let lo = Math.min(0, ...pts.map((p) => p[1])), hi = Math.max(0, ...pts.map((p) => p[1]));
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const X = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
    const Y = (v) => T + (hi - v) / (hi - lo) * (H - T - B);
    const sp = [[X(pts[0][0]), Y(0)]];
    for (let k = 1; k < pts.length; k++) { sp.push([X(pts[k][0]), Y(pts[k - 1][1])]); sp.push([X(pts[k][0]), Y(pts[k][1])]); }
    const ex = W - R; sp.push([ex, Y(cv[cv.length - 1][1])]);
    const f = (n) => n.toFixed(1);
    let dpath = "M" + f(sp[0][0]) + "," + f(sp[0][1]);
    for (let k = 1; k < sp.length - 1; k++) {
      const [px0, py0] = sp[k - 1], [cx, cy] = sp[k], [nx, ny] = sp[k + 1];
      const d1 = Math.hypot(cx - px0, cy - py0), d2 = Math.hypot(nx - cx, ny - cy), rr = Math.min(7, d1 / 2, d2 / 2);
      if (rr < 0.5) { dpath += " L" + f(cx) + "," + f(cy); continue; }
      const ax = cx - (cx - px0) / (d1 || 1) * rr, ay = cy - (cy - py0) / (d1 || 1) * rr;
      const bx = cx + (nx - cx) / (d2 || 1) * rr, by = cy + (ny - cy) / (d2 || 1) * rr;
      dpath += " L" + f(ax) + "," + f(ay) + " Q" + f(cx) + "," + f(cy) + " " + f(bx) + "," + f(by);
    }
    dpath += " L" + f(sp[sp.length - 1][0]) + "," + f(sp[sp.length - 1][1]);
    const y0 = Y(0), area = dpath + " L" + f(ex) + "," + f(y0) + " L" + f(L) + "," + f(y0) + " Z";
    let g = `<defs><linearGradient id="${id}s" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${col}" stop-opacity=".45"/><stop offset="1" stop-color="${col}"/></linearGradient>` +
      `<linearGradient id="${id}a" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity="${up ? ".38" : ".06"}"/><stop offset="1" stop-color="${col}" stop-opacity="${up ? ".02" : ".34"}"/></linearGradient>` +
      `<filter id="${id}g" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` +
      `<clipPath id="${id}c"><rect class="sclip" x="0" y="0" width="${W}" height="${H}"/></clipPath></defs>`;
    const ticks = big ? 4 : 2;
    for (let k = 0; k <= ticks; k++) {
      const v = lo + (hi - lo) * k / ticks, y = Y(v);
      g += `<line x1="${L}" x2="${W - R}" y1="${f(y)}" y2="${f(y)}" stroke="#1b1e22"/><text x="${L - 5}" y="${f(y + 3)}" text-anchor="end" fill="#80858f" font-size="10">${(v > 0 ? "+" : "") + v.toFixed(Math.abs(hi - lo) < 4 ? 1 : 0)}</text>`;
    }
    if (lo < 0 && hi > 0) g += `<line x1="${L}" x2="${W - R}" y1="${f(y0)}" y2="${f(y0)}" stroke="#3a3f47" stroke-dasharray="3 3"/>`;
    const nt = big ? 3 : 2;
    for (let k = 0; k <= nt; k++) {
      const t = t0 + (t1 - t0) * k / nt;
      g += `<text x="${f(X(t))}" y="${H - 6}" text-anchor="${k === 0 ? "start" : k === nt ? "end" : "middle"}" fill="#80858f" font-size="10">${dt(t)}</text>`;
    }
    g += `<g clip-path="url(#${id}c)"><path class="sarea" d="${area}" fill="url(#${id}a)"/></g>`;
    g += `<path class="slineglow" d="${dpath}" pathLength="1" fill="none" stroke="${col}" stroke-opacity=".35" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`;
    g += `<path class="sline" d="${dpath}" pathLength="1" fill="none" stroke="url(#${id}s)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#${id}g)"/>`;
    const cR = big ? 9 : 8, cms = [];
    for (let k = 1; k < pts.length; k++) if (pts[k][2]) cms.push({ x: X(pts[k][0]), y: (Y(pts[k - 1][1]) + Y(pts[k][1])) / 2, o: pts[k][2] });
    g = g.replace("</defs>", '<clipPath id="' + id + 'k" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath></defs>');
    g += cmSvg(id, cmCluster(cms, big ? 26 : 2 * cR + 6), cR);
    const ey = Y(cv[cv.length - 1][1]), bs = big ? 30 : 26;
    g += `<line class="shx" y1="${T - 6}" y2="${H - B}" stroke="#5a5f68" stroke-dasharray="2 3" visibility="hidden"/><circle class="shd" r="4" fill="${col}" stroke="#0c0d0f" stroke-width="2" visibility="hidden"/>`;
    const hov = pts.map((p, k) => [+X(p[0]).toFixed(1), +Y(p[1]).toFixed(1), p[0], p[1], k]);
    hov.push([+ex.toFixed(1), +ey.toFixed(1), cv[cv.length - 1][0], cv[cv.length - 1][1], cv.length]);
    stratHover[id] = { W, pts: hov, label };
    return `<div class="scard${big ? " big" : ""}" style="--c:${col};--bc:${botCol(a.agent)};animation-delay:${Math.min(i, 8) * 90}ms">${head}` +
      `<div class="splot" data-id="${id}"><svg class="ssvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Kapitalkurve ${esc(label)}">${g}</svg>` +
      `<div class="sbot" style="left:${(ex / W * 100).toFixed(2)}%;top:${(ey / H * 100).toFixed(2)}%;width:${bs}px;height:${bs}px;animation-delay:${Math.min(i, 8) * 90 + 1100}ms"><div class="sbob" style="animation-delay:${(i * 0.37).toFixed(2)}s">${botHead(a.agent, col, bs)}</div></div>` +
      `<div class="stip" hidden></div></div></div>`;
  }

  // GB-152: traded coins sit centred ON the capital curves (midpoint of each realized PnL step)
  function cmIndex(d) {
    const by = new Map(), loose = [];
    const put = (t, o) => { const a = by.get(t) || []; a.push(o); by.set(t, a); };
    (d.closed_list || []).forEach((c) => { const t = Math.floor(Number(c.closed_at) || 0); if (t) put(t, { t, market: c.market, agent: c.agent || "", side: c.side, pnl: Number(c.pnl_usd || 0), kind: c.kind, mint: c.mint, image: c.logo || "" }); });
    (d.trades || []).forEach((x) => { if (x.action !== "close") return; const t = Math.floor(Number(x.ts) || 0); if (t) loose.push({ t, market: x.market, agent: "", side: x.side, pnl: Number(x.pnl_usd || 0), kind: x.kind, mint: x.mint }); });
    return { by, loose };
  }
  function cmFind(ci, agent, t) {
    const a = ci.by.get(t) || ci.by.get(t - 1) || ci.by.get(t + 1);
    if (a && a.length) return a.find((o) => !agent || agent === "all" || o.agent === agent) || (agent && agent !== "all" ? null : a[0]);
    let best = null, bd = 2;
    ci.loose.forEach((o) => { const dd = Math.abs(o.t - t); if (dd <= bd) { bd = dd; best = o; } });
    return best ? Object.assign({}, best, { agent: agent && agent !== "all" ? agent : best.agent }) : null;
  }
  const CM_DARK = new Set(["FARTCOIN"]);
  function cmSrc(o) {
    const sym = String((o && o.market) || "?");
    const lgo = (o && o.kind && o.kind !== "meme") ? "" : (LOGOS.get(sym) || (o && o.mint && LOGOS.get(o.mint)) || "");
    const meme = !!(o && o.kind === "meme") || !!lgo;
    const c = COIN[sym] || [meme ? hue(sym) : "#2a3140", sym.replace(/^[a-z0-9]+:/, "").replace(/^k(?=[A-Z])/, "").slice(0, 1).toUpperCase()];
    let src = meme ? (coinImg(o) || lgo) : "";
    if (!src && /^[A-Za-z0-9:_.-]+$/.test(sym)) { const k = /^k[A-Z]/.test(sym) ? sym.slice(1) : sym; src = HL_ICON + encodeURIComponent(k.includes(":") && ICON_BAD.has(HL_ICON + encodeURIComponent(k) + ".svg") ? k.split(":").pop() : k) + ".svg"; }
    if (src && ICON_BAD.has(src)) src = "";
    if (CM_DARK.has(sym.replace(/^k(?=[A-Z])/, ""))) src = ""; // near-black full-bleed icons read as a blank disc at 16 px -> crisp monogram
    return { src, bg: c[0] === "#2a3140" ? "#3b4456" : c[0], glyph: String(c[1] || "?").slice(0, 2) };
  }
  const cmCol = (o) => !o ? "#3ad1e6" : o.pnl > 0.005 ? "#2fd46b" : o.pnl < -0.005 ? "#ff4d3d" : "#3ad1e6";
  const cmTip = (o, n) => o ? (o.market + (o.agent ? " · " + o.agent : "") + (o.side ? " · " + String(o.side).toUpperCase() : "") + " · " + susd(o.pnl) + " · " + dt(o.t) + " CET" + (n > 1 ? " (+" + (n - 1) + " weitere)" : "")) : "";
  // cluster markers closer than minDx so logos never stack into a blob; the newest trade keeps its exact on-line spot
  function cmCluster(ms, minDx) {
    const out = []; ms.slice().sort((a, b) => a.x - b.x).forEach((m) => {
      const g = out[out.length - 1];
      if (g && m.x - g.x0 < minDx) { g.n += 1; if (m.o.t >= g.m.o.t) g.m = m; } else out.push({ x0: m.x, m, n: 1 });
    });
    return out.map((g) => Object.assign({}, g.m, { n: g.n }));
  }
  function cmSvg(id, ms, R) {
    return '<g class="cmarks">' + ms.map((m, k) => {
      const s = cmSrc(m.o), col = cmCol(m.o);
      return '<g class="cmk" data-x="' + m.x.toFixed(2) + '" data-y="' + m.y.toFixed(2) + '" transform="translate(' + m.x.toFixed(2) + "," + m.y.toFixed(2) + ')"><title>' + esc(cmTip(m.o, m.n)) + "</title>" +
        '<circle r="' + (R + 1.8).toFixed(1) + '" fill="#0c0d0f" stroke="' + col + '" stroke-width="1.7"/><circle class="cmb" r="' + R + '" fill="' + (s.src ? "#e9ecf1" : s.bg) + '" data-bg="' + s.bg + '"/>' +
        '<text y="' + (R * 0.36).toFixed(1) + '" text-anchor="middle" font-size="' + (R * 1.05).toFixed(1) + '" font-weight="700" fill="#fff">' + esc(s.glyph) + "</text>" +
        (s.src ? '<image class="cmi" href="' + esc(s.src) + '" x="' + (-R) + '" y="' + (-R) + '" width="' + 2 * R + '" height="' + 2 * R + '" clip-path="url(#' + id + 'k)" preserveAspectRatio="xMidYMid slice" onerror="var c=this.parentNode.querySelector(\'.cmb\');if(c)c.setAttribute(\'fill\',c.dataset.bg);this.remove()"/>' : "") +
"</g>";
    }).join("") + '</g><g class="cmbadges">' + ms.map((m) => {
      return (m.n > 1 ? '<g class="cmbadge" transform="translate(' + (m.x + R * 0.95).toFixed(2) + "," + (m.y - R * 0.95).toFixed(2) + ')"><rect x="-1" y="-6" width="' + (String(m.n - 1).length * 5.5 + 9) + '" height="11" rx="5.5" fill="#15171b" stroke="#3a3f47" stroke-width=".8"/><text x="' + (String(m.n - 1).length * 2.75 + 3.5) + '" y="2.6" text-anchor="middle" font-size="8" font-weight="700" fill="#cfd3da">+' + (m.n - 1) + "</text></g>" : "");
    }).join("") + "</g>";
  }
  function combinedCurve(list) {
    const ev = [];
    list.forEach((a) => { let prev = 0; (a.curve || []).forEach(([t, v, o]) => { ev.push([t, v - prev, o]); prev = v; }); });
    ev.sort((x, y) => x[0] - y[0]);
    let s = 0; return ev.map(([t, dv, o]) => { s += dv; return o ? [t, +s.toFixed(3), o] : [t, +s.toFixed(3)]; });
  }
  function stratSvg(list) {
    // GB-120: each card is an inline <svg> built by curveCard (gradient line, area, bot head)
    for (const k in stratHover) delete stratHover[k];
    if (!list.some((a) => (a.curve || []).length)) return '<div class="mut" style="padding:12px 4px">' + (viewMode === "LIVE" ? "Noch keine geschlossenen Live-Trades." : "Noch keine geschlossenen Paper-Trades.") + '</div>';
    const tot = list.reduce((s, a) => s + Number(a.net || 0), 0), n = list.reduce((s, a) => s + (a.trades || 0), 0);
    const all = { agent: "all", label: "Gesamt · alle Strategien", curve: combinedCurve(list), net: tot, trades: n };
    return '<div class="sgrid">' + curveCard(all, 0, true) + list.map((a, i) => curveCard(a, i + 1, false)).join("") + "</div>";
  }
  function stratTip(e) {
    const plot = e.target.closest && e.target.closest(".splot"); if (!plot) return;
    const h = stratHover[plot.dataset.id]; if (!h) return;
    const svg = plot.querySelector("svg"), tip = plot.querySelector(".stip");
    const rc = svg.getBoundingClientRect(); if (!rc.width) return;
    const vx = (e.clientX - rc.left) / rc.width * h.W;
    let best = h.pts[0]; for (const p of h.pts) if (Math.abs(p[0] - vx) < Math.abs(best[0] - vx)) best = p;
    const lx = plot.querySelector(".shx"), hd = plot.querySelector(".shd");
    lx.setAttribute("x1", best[0]); lx.setAttribute("x2", best[0]); lx.setAttribute("visibility", "visible");
    hd.setAttribute("cx", best[0]); hd.setAttribute("cy", best[1]); hd.setAttribute("visibility", "visible");
    tip.innerHTML = `<b>${esc(h.label)}</b><br><span class="${cls(best[3])}">${susd(best[3])}</span> netto` + (best[4] ? ` · nach ${best[4]} Trade${best[4] === 1 ? "" : "s"}` : " · Start") + `<br><span class="mut">${esc(dt(best[2]))}</span>`;
    tip.hidden = false;
    const pr = plot.getBoundingClientRect(), tw = tip.offsetWidth, pxp = (e.clientX - pr.left);
    tip.style.left = Math.max(2, Math.min(pr.width - tw - 2, pxp + 14 > pr.width - tw ? pxp - tw - 14 : pxp + 14)) + "px";
    tip.style.top = Math.max(2, e.clientY - pr.top - tip.offsetHeight - 10) + "px";
  }
  function stratTipHide(e) {
    const plot = e.target.closest && e.target.closest(".splot"); if (!plot) return;
    if (e.relatedTarget && plot.contains(e.relatedTarget)) return;
    const tip = plot.querySelector(".stip"); if (tip) tip.hidden = true;
    plot.querySelectorAll(".shx,.shd").forEach((x) => x.setAttribute("visibility", "hidden"));
  }
  let stratTipsBound = false;
  function bindStratTips() {
    const el = $("#strat"); if (!el || stratTipsBound) return; stratTipsBound = true;
    el.addEventListener("pointermove", stratTip); el.addEventListener("pointerdown", stratTip);
    el.addEventListener("pointerout", stratTipHide); el.addEventListener("pointercancel", stratTipHide);
  }
  function renderStrategies(d) {
    const el = $("#strat"); if (!el) return;
    const st = d.strategies || {}; const list = (st.list || []).filter((a) => agentOn(d, a.agent)).map((a) => Object.assign({}, a, { curve: (a.curve || []).slice() }));
    (d.agents || []).forEach((a) => {
      if (agentOn(d, a) && !list.some((x) => x.agent === a)) list.push({ agent: a, label: AG_NAME[a] || a, trades: 0, win_rate: null, avg_r: null, net: 0, fees: 0, best: null, worst: null, curve: [] });
    });
    if (d.hip3new && d.hip3new.enabled && !list.some((a) => a.agent === "hip3new")) list.push({ agent: "hip3new", label: "HIP-3 NEW", trades: 0, win_rate: null, avg_r: null, net: 0, fees: 0, best: null, worst: null, curve: [[Math.floor(d.ts || Date.now() / 1000), 0]] });
    const rr = (x) => (x >= 0 ? "+" : "") + Number(x || 0).toFixed(2);
    const tr = (x) => x ? coin(x.market, false, x) + ' ' + esc(x.market) + ' <span class="' + cls(x.pnl) + '">' + susd(x.pnl) + '</span> <span class="mut">' + rr(x.r) + "R</span>" : "–";
    const rows = list.map((a) => "<tr><td><span class=\"sbadge sm\">" + botHead(a.agent, Number(a.net || 0) >= 0 ? "#2fd46b" : "#ff4d3d", 20) + "</span> <b>" + esc(a.label || a.agent) + '</b></td><td class="r">' + a.trades + '</td><td class="r">' + (a.win_rate == null ? "–" : a.win_rate + "%") + "</td>" +
      '<td class="r ' + cls(a.avg_r) + '">' + (a.avg_r == null ? "–" : rr(a.avg_r)) + '</td><td class="r ' + cls(a.net) + '">' + susd(a.net) + "</td>" +
      '<td class="r">' + usd(a.fees) + '</td><td class="r">' + tr(a.best) + '</td><td class="r">' + tr(a.worst) + "</td></tr>").join("");
    const tot = list.reduce((s, a) => ({ n: s.n + a.trades, net: s.net + a.net, fees: s.fees + a.fees }), { n: 0, net: 0, fees: 0 });
    const table = list.length ? '<table class="stab"><tr><th>Strategie</th><th class="r">Trades</th><th class="r">Treffer</th><th class="r">Ø R</th><th class="r">Netto</th><th class="r">Gebühren</th><th class="r">Bester</th><th class="r">Schlechtester</th></tr>' + rows +
      '<tr class="sum"><td><b>Gesamt</b></td><td class="r">' + tot.n + '</td><td></td><td></td><td class="r ' + cls(tot.net) + '">' + susd(tot.net) + '</td><td class="r">' + usd(tot.fees) + "</td><td></td><td></td></tr></table>" : '<div class="mut" style="padding:8px 4px">' + (viewMode === "LIVE" ? "Noch keine geschlossenen Live-Trades." : "Noch keine geschlossenen Paper-Trades.") + '</div>';
    const sh = st.shadow || {}; const sr = (x) => x == null ? "–" : rr(x) + "R";
    const card = (title, o, body) => '<div class="shc"><div class="shh"><b>' + title + '</b> <span class="tag">' + esc((o && o.mode) || "–") + "</span></div>" + body + "</div>";
    const prot = (title, o) => card(title, o, o ? '<div class="mut">' + esc(o.cfg || "") + "</div><div>" + o.triggers + " Auslöser · " + o.done + " ausgewertet · " + o.open + ' offen</div><div>Summe <b class="' + cls(o.sum_r) + '">' + sr(o.sum_r) + '</b> <span class="mut">(gerettet minus verloren)</span></div>' : '<div class="mut">–</div>');
    const src = sh.sr;
    const srb = card("S/R-Filter", src, src ? "<div>" + src.hits + " Treffer · " + src.done + " ausgewertet · " + src.open + " offen</div>" +
      [["skip", "skip"], ["tp_front", "tp_front"], ["exit_at_level", "exit_at_level"]].map(([k, l]) => "<div>" + l + ': <b class="' + cls(src[k]) + '">' + sr(src[k]) + "</b>" + (src.action === k ? ' <span class="org">← gewählt</span>' : "") + "</div>").join("") : '<div class="mut">–</div>');
    const ci = cmIndex(d); list.forEach((a) => { a.curve = (a.curve || []).map((p) => (p && p.length >= 2 && !p[2] && (a.trades || 0) > 0) ? [p[0], p[1], cmFind(ci, a.agent, Math.floor(p[0]))].filter((x) => x != null) : p); });
    const html = '<div class="schart">' + stratSvg(list) + '</div><div class="tw">' + table + "</div>" +
      '<div class="shs"><div class="lbl" style="width:100%">Schatten-Auswertung (shadow = nur mitgerechnet, verändert keine Position) · wie /locks</div>' + prot("Gewinn-Lock", sh.lock) + prot("Schock-Exit", sh.shock) + srb + "</div>";
    bindStratTips();
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }
  function render() {
    if (!state) return;
    if (!uiBuilt) build();
    if (state.desk) state = Object.assign({}, state, { desk: modeData(state.desk) });
    try { logoReg(D() || {}); } catch (e) { /* logos are cosmetic */ }
    const d = D(), r = d.risk || {}, mode = syncMode(d);
    const pos = positions();
    const openPnl = pos.reduce((a, p) => a + (p.pnl_usd || 0), 0);
    // GB-172: one unified Hyperliquid Cash (PAPER: unified paper cash, LIVE: real HL balance)
    const realizedEq = r.hyperliquid_cash != null ? Number(r.hyperliquid_cash)
      : (viewMode === "LIVE" ? Number(r.perps_cash || 0)
      : Number(r.paper_perps_cash != null ? r.paper_perps_cash : (r.perps_cash || 0)));
    const eqLive = realizedEq + openPnl;
    const s0 = d.session_start_ts, s1 = d.session_end_ts, now = Date.now() / 1000;
    const startCash = (r.session_start_cash || 0) + ((d.risk || {}).meme_cash != null ? 0 : 0);
    const st = sessionTrades(); const wins = st.filter((c) => c.pnl_usd > 0).length;
    const sigS = (d.signals || []).filter((s) => s.ts >= s0 && agentOn(d, s.agent));
    const blocked = sigS.filter((s) => s.verdict === "skip").length;
    const heads = (d.wire || []).filter((w) => (w.seen || w.ts) >= s0).length;
    // header
    const paperView = viewMode !== "LIVE";
    if ($("#balLabel")) $("#balLabel").textContent = paperView ? "Cash (Trockenlauf)" : "Hyperliquid Cash";
    if ($("#eqLabel")) $("#eqLabel").textContent = paperView ? "Equity (Trockenlauf)" : "Equity (" + viewMode + ")";
    const hrow = $(".hrow"); if (hrow) hrow.classList.toggle("paper-view", paperView);
    tween($("#payroll"), realizedEq, usd); /* GB-153: no green/red flash at the top */
    tween($("#eqlive"), eqLive, usd); setHTML($("#eqd"), `<span class="${cls(openPnl)}">${susd(openPnl)}</span>`);
    const nightPnl = st.reduce((a, c) => a + Number(c.pnl_usd || 0), 0) + openPnl;
    setHTML($("#stats"), [["24/7 P&L" + (paperView ? ' <i class="paper-tag">PAPER</i>' : ""), `<span class="${cls(nightPnl)}">${susd(nightPnl)}</span>`], ["Win rate", st.length ? Math.round(100 * wins / st.length) + "%" : "–"],
      ["Trades", st.length], ["Open", `<span class="${pos.length ? "org" : ""}">${pos.length}</span>`], ["Blocked", `<span class="${blocked ? "neg" : ""}">${blocked}</span>`], ["Headlines", heads]]
      .map(([a, b]) => `<div class="stat"><span>${a}</span><b class="num">${b}</b></div>`).join(""));
    /* GB-153: top stats row no longer flashes green/red */
    const perpsNow = r.hyperliquid_cash != null
      ? Number(r.hyperliquid_cash) + pos.filter((p) => p.kind === "perp" || p.kind === "hip3").reduce((a, p) => a + (p.pnl_usd || 0), 0)
      : (r.perps_cash || 0) + pos.filter((p) => p.kind === "perp").reduce((a, p) => a + (p.pnl_usd || 0), 0);
    const tx = Number(d.session_target_x || 3), x = startCash > 0 ? perpsNow / startCash : null;
    if ($("#progt")) {
      const bks = r.books ? ["donchian", "squeeze", "momfund"].filter((k) => r.books[k]).map((k) => `${esc(r.books[k].label)} <b>${usd(r.books[k].equity)}</b>`).join(" · ") : "";
      $("#progt").innerHTML = bks ? `3 Bücher: ${bks} · Gesamt <b>${usd(eqLive)}</b> · ${st.length} trade${st.length === 1 ? "" : "s"} · <span class="pos">${wins}W</span>/<span class="neg">${st.length - wins}L</span>`
        : (startCash > 0 ? `Perps <b>${x.toFixed(2)}x</b> from ${usd(startCash)} → ${usd(startCash * tx)} (${tx}x) · ${st.length} trade${st.length === 1 ? "" : "s"} · <span class="pos">${wins}W</span>/<span class="neg">${st.length - wins}L</span>` : "Session start cash not set yet");
    }
    if ($("#progb")) $("#progb").style.width = startCash > 0 ? Math.max(0, Math.min(100, (perpsNow - startCash) / (startCash * tx - startCash) * 100)) + "%" : "0";
    const age = Math.round(now - d.ts);
    const modeBadge = mode === "LIVE" ? "CASH LIVE" : (mode === "SIGNALS" ? "SIGNALS" : mode + " · " + String(d.level || "AUTO").replace(/ \(L\d\)/, ""));
    const pills = [`<span class="badge ${esc(mode)}">${esc(modeBadge)}</span>`,
      `<span class="pill">${esc(d.profile)}${d.shadow ? " · Schatten: " + esc(d.shadow) : ""}</span>`,
      `<span class="pill ${age < 180 ? "ok" : age < 900 ? "warn" : "bad"}">Stand ${hms(d.ts)} (${age < 120 ? age + " s" : Math.round(age / 60) + " min"})${tick && now - tick.ts < 15 ? " · <span class=\"ldot\"></span>live" : ""}</span>`];
    
    if (r.red && r.red.red) pills.push(`<span class="pill bad">RED: ${esc((r.red.why || []).join(", "))} · halbes Risiko</span>`);
    if (r.halted) pills.push(`<span class="pill bad">Halt: ${esc(r.halted)}</span>`); if (r.stopped) pills.push(`<span class="pill warn">STOP</span>`); if (r.killed) pills.push(`<span class="pill bad">KILL</span>`);
    setHTML($("#pills"), pills.join(""));
    renderInsight(d, viewMode);
    renderActivity(d); renderActivityPositions(pos); renderBoard(d, pos, st, s0, s1, now);
    try { if (window.OctoLife) window.OctoLife.update(d, pos, coin, viewMode); } catch (e) { console.warn("Octo animation", e); } renderChartHead(d, pos); renderRight(d); renderMinis(d, r); renderRisk(d, r); renderPositions(d, pos, eqLive, openPnl, r); renderGrid(st, d); renderStrategies(d); renderTicker();
    drawMarks();
  }

  // GB-201: latest whale verdict on the Activity mini card
  function activityWhale(p) {
    const w = p.whale || {}, v = w.verdict;
    const col = v === "with" ? "#2fd46b" : v === "against" ? "#ff4d3d" : "#80858f";
    const label = v === "with" ? "mit Walen" : v === "against" ? "gegen Wale" : v === "neutral" ? "Wale neutral" : "Wale: keine Daten";
    let title = label;
    if (w.n_long != null && w.n_short != null) title += " · " + w.n_long + " long / " + w.n_short + " short";
    if (w.net != null) title += " · netto " + (Number(w.net) / 1e6).toFixed(2) + " Mio. USD";
    if (w.ts) title += " · " + new Date(Number(w.ts) * 1000).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
    return '<svg class="ap-whale" data-whale="' + esc(v || "na") + '" viewBox="0 0 20 14" role="img" aria-label="' + esc(title) + '"><title>' + esc(title) + '</title>' +
      '<path fill="' + col + '" d="M14.2 6.1c.2-2.3 1.7-4.1 4.9-4.8-.3 2.2-1.2 3.8-2.8 4.8 1.7.2 3 .9 3.6 2-1.8.9-3.5.8-5.1-.2C13.8 11.2 11.3 13 7.4 13 3.4 13 .8 10.5.4 7.2c-.1-.8.4-1.4 1.2-1.5l2.2.1c2.4-2.2 7.1-2.2 10.4.3z"/>' +
      '<circle cx="3.5" cy="8.1" r=".85" fill="#0a0e16"/></svg>';
  }

  // GB-200: original stop -> TP1; works for long and short because it is directional
  function activityRangeBar(p, col) {
    const num = (x) => x == null || x === "" ? NaN : Number(x);
    const stop = Number.isFinite(num(p.stop0)) && num(p.stop0) > 0 ? num(p.stop0) : num(p.stop);
    const tp = num(p.tp1), entry = num(p.entry), mark = num(p.mark);
    if (![stop, tp, entry, mark].every(Number.isFinite) || tp === stop) return '<div class="ap-r empty" aria-hidden="true"></div>';
    const at = (x) => Math.max(0, Math.min(100, (x - stop) / (tp - stop) * 100));
    const risk = Math.abs(entry - stop);
    const rr = risk > 0 ? (mark - entry) * (p.side === "long" ? 1 : -1) / risk : 0;
    const sideCol = p.side === "long" ? "#4ade80" : "#fb7185";
    const title = "Start-Stop " + stop + " · Entry " + entry + " · Aktuell " + mark + " · TP1 " + tp + " · " + (rr >= 0 ? "+" : "") + rr.toFixed(2) + "R";
    return '<div class="ap-r" title="' + esc(title) + '"><span class="ap-r-line"></span>' +
      '<span class="ap-r-fill" style="width:' + at(mark).toFixed(1) + '%;background:' + sideCol + '"></span>' +
      '<span class="ap-r-entry" style="left:' + at(entry).toFixed(1) + '%"></span>' +
      '<span class="ap-r-dot" style="left:' + at(mark).toFixed(1) + '%;background:' + sideCol + '"></span></div>';
  }

  // GB-200: evaluation progress and aggregate shadow-filter scoreboard
  function renderInsight(d, mode) {
    const ins = d.insight, paper = mode !== "LIVE";
    const prog = $("#trendProg"), board = $("#shadowScore"), real = $("#realCash");
    if (real) {
      real.hidden = !paper;
      if (paper) setHTML(real, '<span>Echt HL</span><b>' + (ins && ins.real_cash != null ? esc(usd(ins.real_cash)) : "–") + '</b>');
    }
    if (!ins || (ins.lane === "LIVE") !== (mode === "LIVE")) {
      if (prog) prog.hidden = true;
      if (board) board.hidden = true;
      return;
    }
    const pr = ins.progress || {}, n = Number(pr.closed || 0), goal = Number(pr.goal || 20), due = n >= goal;
    if (prog) {
      prog.hidden = false;
      prog.classList.toggle("due", due);
      prog.title = "Geschlossene echte Trend-Trades (" + ins.lane + ") seit 29.12.2026, 11:14 Uhr";
      setHTML(prog, '<span class="tp-txt">Trend-Trade ' + n + ' von ' + goal + '</span>' +
        '<span class="tp-bar"><i style="width:' + Math.min(100, n / goal * 100).toFixed(1) + '%"></i></span>' +
        '<span class="tp-lane">' + (due ? "Auswertung fällig" : esc(ins.lane || mode)) + '</span>');
    }
    if (!board) return;
    const fs = Array.isArray(ins.filters) ? ins.filters : [];
    if (!fs.length) { board.hidden = true; return; }
    const rfmt = (x) => (Number(x) >= 0 ? "+" : "") + Number(x || 0).toFixed(2) + "R";
    const cells = fs.map((f) => {
      const isLimit = f.name === "max_open" || f.name === "risk_cap" || f.name === "same_dir";
      const has = Number(f.closed || 0) + (isLimit ? Number(f.open || 0) : 0);
      const v = Number(f.usd) || 0;
      const nearZero = (x) => Math.abs(Number(x) || 0) < .005;
      const plus = (x) => "+$" + Math.abs(Number(x) || 0).toFixed(2);
      const minus = (x) => "−$" + Math.abs(Number(x) || 0).toFixed(2);
      const neutral = () => "$0.00";
      const rr = (x) => (Number(x) >= 0 ? "+" : "−") + Math.abs(Number(x) || 0).toFixed(2) + " R";
      const n = Number(f.n) || 0;
      let tone = "", top, detail, result;
      let name = f.name;
      if (isLimit) {
        name = f.name === "max_open" ? "max " + (Number(d.risk && d.risk.max_open) > 0 ? Number(d.risk.max_open) : 3) + " offen"
          : (f.label || (f.name === "risk_cap" ? "max " + Number((d.risk && d.risk.max_total_risk_pct) || 30) + "% Risiko"
             : "max " + Number((d.risk && d.risk.max_same_dir_per_cat) || 3) + " gleiche Richtung/Kategorie"));
        top = n + " verpasst";
        detail = esc(f.closed || 0) + " geschl. · " + esc(f.open || 0) + " offen";
        if (!has) result = "Limit: noch keine Trades";
        else if (nearZero(v)) result = "Limit: nahezu neutral (" + neutral() + ")";
        else if (v > 0) { tone = "hurt"; result = "Limit hat gekostet: " + plus(v) + " (" + rr(f.r) + ")"; }
        else { tone = "help"; result = "Limit hat geschützt: " + minus(v); }
      } else if (f.name === "whale_exit") {
        name = "Wal-Ausstieg";
        top = esc(f.closed || 0) + " geschl. · " + esc(f.open || 0) + " offen";
        detail = has
          ? "Wal " + rr(f.virtual_exit_r) + " / " + esc(susd(f.virtual_exit_usd)) + "<br>Tatsächlich " + rr(f.final_r) + " / " + esc(susd(f.final_usd))
          : "Echte + virtuelle Trend-Trades";
        const wr = Number(f.r) || 0;
        if (!has) result = "Wal-Ausstieg: noch kein geschlossener Trade";
        else if (Math.abs(wr) < .005) result = "Wal-Ausstieg: nahezu neutral (0.00 R)";
        else if (wr > 0) { tone = "help"; result = "Wal-Ausstieg hätte +" + wr.toFixed(2) + " R mehr gebracht (" + (v >= 0 ? plus(v) : minus(v)) + ")"; }
        else { tone = "hurt"; result = "Wal-Ausstieg hätte " + Math.abs(wr).toFixed(2) + " R gekostet (" + (v >= 0 ? plus(v) : minus(v)) + ")"; }
      } else if (f.name === "maker_fill") {
        const measured = Number(f.measured || 0), saved = Number(f.saved_usd) || 0;
        top = n + " verpasst · " + measured + " gem.";
        // Net effect: savings on filled limit orders plus the effect of missed trades.
        const effect = (measured > 0 ? saved : 0) - (has ? v : 0);
        detail = has
          ? "Ersparnis " + esc(susd(saved)) + " · verpasst " + esc(susd(v))
          : "Gebühren und Preisvorteil";
        if (!has && !measured) result = "Limit-Order: noch keine Daten";
        else if (nearZero(effect)) result = "Limit-Order: nahezu neutral (" + neutral() + ")";
        else if (effect > 0) { tone = "help"; result = "Limit-Order hätte gespart: " + plus(effect); }
        else { tone = "hurt"; result = "Limit-Order hätte gekostet: " + minus(effect); }
      } else {
        const subject = f.name === "whale" ? "Wal-Filter" : "Filter";
        top = "hätte " + n + " blockiert";
        detail = esc(f.losers || 0) + " Verlust · " + esc(f.winners || 0) + " Gewinn" +
          (Number(f.open || 0) ? " · " + esc(f.open) + " offen" : "");
        if (!has) result = subject + ": noch keine Trades";
        else if (nearZero(v)) result = subject + ": nahezu neutral (" + neutral() + ")";
        else if (v < 0) { tone = "help"; result = subject + " hätte geholfen: " + plus(-v); }
        else { tone = "hurt"; result = subject + " hätte geschadet: " + minus(v); }
      }
      if (!tone) tone = "neutral";
      const title = f.name === "whale_exit"
        ? "Wal-Ausstieg: virtueller Ausstieg minus tatsächlicher Ausstieg, nur geschlossene Trades"
          + "\nEchte Trades (" + (f.real_closed || 0) + "): " + (f.real_label || "-")
          + "\nVirtuelle Trades (" + (f.virtual_closed || 0) + "): " + (f.virtual_label || "-")
        : name +
        (isLimit ? ": virtuelle verpasste Trades (" + (f.name === "risk_cap" ? "Gesamtrisiko" : f.name === "same_dir" ? "gleiche Richtung je Kategorie" : "max. offene Positionen") + ")" :
         f.name === "maker_fill" ? ": Nettoeffekt aus Ersparnis bei gefüllten Limit-Orders (" + rfmt(f.saved_r) + " / " + susd(f.saved_usd) + ") und entgangenen Ergebnissen verpasster Trades" :
         ": hätte " + f.n + " Signale blockiert") +
        "\nBlockierte Verlierer: " + f.losers + " (" + rfmt(f.loss_r) + ", " + susd(f.loss_usd) + ")" +
        "\nBlockierte Gewinner: " + f.winners + " (" + rfmt(f.win_r) + ", " + susd(f.win_usd) + ")" +
        (f.open ? "\nNoch offen: " + f.open : "");
      return '<div class="sf-item ' + tone + '" title="' + esc(title) + '"><b class="sf-name">' + esc(name) + '</b>' +
        '<span class="sf-n">' + top + '</span><span class="sf-d">' + detail + '</span><b class="sf-v num">' + esc(result) + '</b></div>';
    }).join("");
    const since = String(ins.since || "").split("-");
    const sinceTxt = since.length === 3 ? since[2] + "." + since[1] + "." : "";
    board.hidden = false;
    setHTML(board, '<div class="sf-head"><b>Shadow-Filter</b><span>' + esc(ins.lane) + (sinceTxt ? " · ab " + esc(sinceTxt) : "") +
      ' · nur Protokoll</span><span class="sf-legend">Bewertet die Sperre, nicht den Trade.</span></div><div class="sf-grid">' + cells + '</div>');
  }

  // GB-199/205: tiny cards for up to 6 real open positions, always one row
  function renderActivityPositions(list) {
    const el = $("#actPos"); if (!el) return;
    const real = (list || []).filter((p) => p && !p.shadow && !(p.meta_d && p.meta_d.shadow) && (p.status == null || p.status === "open"))
      .slice().sort((a, b) => Number(a.id) - Number(b.id)).slice(0, 6);
    if (!real.length) { if (!el.hidden || el.__h) { el.innerHTML = ""; el.__h = ""; el.hidden = true; } return; }
    const html = real.map((p) => {
      const pnl = Number(p.pnl_usd || 0), up = pnl >= 0, col = up ? "#2fd46b" : "#ff4d3d";
      let v = (Array.isArray(p.pnl_curve) ? p.pnl_curve : []).map(Number).filter(Number.isFinite);
      if (v.length) v[v.length - 1] = pnl; else v = [0, pnl];
      const lo = Math.min(0, ...v), hi = Math.max(0, ...v), rng = hi - lo || 1;
      const y = (x) => 17 - (x - lo) / rng * 15;
      const pts = v.map((x, i) => (i / (v.length - 1) * 100).toFixed(1) + "," + y(x).toFixed(1)).join(" ");
      const m = String(p.market || ""), name = m.includes(":") ? m.split(":").slice(1).join(":") : m;
      const side = p.side === "long" ? "L" : "S";
      const title = m + " " + (p.side === "long" ? "Long" : "Short") + " · " + susd(pnl);
      return '<div class="ap-cell"><div class="ap-card ' + (p.side === "long" ? "long" : "short") + '" title="' + esc(title) + '">' +
        '<span class="ap-top"><b class="ap-name">' + esc(name) + '</b><i>' + side + '</i>' + activityWhale(p) + '</span>' +
        '<svg class="ap-spark" viewBox="0 0 100 19" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="#80858f" stroke-opacity=".35" stroke-width=".7" vector-effect="non-scaling-stroke"/><polyline fill="none" stroke="' + col + '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" points="' + pts + '"/></svg>' +
        '<b class="ap-pnl ' + (up ? "pos" : "neg") + '">' + esc(susd(pnl)) + '</b></div>' + activityRangeBar(p, col) + '</div>';
    }).join("");
    el.classList.toggle("ap-many", real.length > 3);
    el.hidden = false;
    if (el.__h !== html) { el.innerHTML = html; el.__h = html; }
  }
  function renderActivity(d) {
    const items = [];
    (d.trades || []).forEach((t) => items.push({ ts: t.ts, t }));
    (d.signals || []).filter((s) => s.verdict === "skip" && agentOn(d, s.agent)).forEach((s) => items.push({ ts: s.ts, s }));
    items.sort((a, b) => b.ts - a.ts);
    const chips = items.slice(0, 14).map((it) => {
      const k = it.t ? `t${it.t.pos_id}${it.t.action}${it.ts}` : `s${it.ts}${it.s.agent}`; const fresh = !seenChips.has(k); seenChips.add(k);
      if (it.t) { const t = it.t, op = t.action === "open";
        return `<span class="chip ${op ? "" : t.pnl_usd >= 0 ? "g" : "r"}" style="${fresh ? "" : "animation:none"}" title="${esc(dt(t.ts))} · ${esc(t.reason || "")}">${coin(t.market, false, t)}<b class="${t.side === "long" ? "pos" : "neg"}">${op ? (t.side === "long" ? "Long" : "Short") : t.action === "partial" ? "TP1" : t.pnl_usd >= 0 ? "Closed" : "Stopped"}</b> ${esc(t.market)} ${op ? usd(t.size_usd) : `<span class="${cls(t.pnl_usd)}">${susd(t.pnl_usd)}</span>`} <span class="mut">${hm(t.ts)}</span></span>`; }
      const s = it.s;
      return `<span class="chip o" style="${fresh ? "" : "animation:none"}" title="${esc(dt(s.ts))}">${coin(s.market, false, s)}<b>Blocked</b> <span class="org">${esc(AG_NAME[s.agent] || s.agent)} ${esc(s.side)} ${esc(s.market)}: ${esc(String(s.reason).slice(0, 48))}</span> <span class="mut">${hm(s.ts)}</span></span>`;
    });
    const el = $("#acts");
    if (!chips.length) { if (el.dataset.h !== "empty") { el.innerHTML = `<span class="mut">Noch keine Aktivität: kein Signal, kein Trade, kein Block.</span>`; el.dataset.h = "empty"; el.classList.remove("mq"); } return; }
    // GB-120: auto-scrolling activity strip (seamless loop, slower than the bottom ticker), static when prefers-reduced-motion
    const row = chips.join("");
    const html = RM() ? row : `<div class="arun"><div class="agrp">${row}</div><div class="agrp" aria-hidden="true">${row}</div></div>`;
    el.classList.toggle("mq", !RM());
    if (el.dataset.h !== html) { setHTML(el, html); el.dataset.h = html; layoutActivity(); }
  }
  function layoutActivity() {
    const el = $("#acts"), run = el && el.querySelector(".arun"), grp = el && el.querySelector(".agrp"); if (!run || !grp) { layoutTicker(); return; }
    // repeat the chips inside each half until one half is at least as wide as the strip (no gaps in the loop)
    if (!grp.dataset.base) grp.dataset.base = grp.innerHTML;
    // GB-125: only re-lay the strip when its content or width changed; re-rendering on every refresh recreated the icons (flicker)
    const cw0 = el.clientWidth || 1, layKey = cw0 + "|" + grp.dataset.base.length + "|" + grp.dataset.base;
    if (grp.dataset.lay === layKey) { layoutTicker(); return; }
    grp.dataset.lay = layKey;
    setHTML(grp, grp.dataset.base);
    const cw = el.clientWidth || 1; let guard = 0;
    let ghtml = grp.dataset.base;
    while (grp.scrollWidth < cw + 40 && guard++ < 8) { ghtml += grp.dataset.base; setHTML(grp, ghtml); }
    const dup = el.querySelectorAll(".agrp")[1]; if (dup) setHTML(dup, grp.innerHTML);
    // GB-123: activity strip and bottom coin ticker scroll at the same constant speed (px/s), duration from content width
    const adur = Math.max(20, grp.scrollWidth / MARQUEE_SPEED).toFixed(2) + "s"; if (run.style.animationDuration !== adur) run.style.animationDuration = adur;
    layoutTicker();
  }
  const MARQUEE_SPEED = 30; // px per second for both marquees
  function layoutTicker() {
    const tk = $("#ticker"); if (!tk || !(tk.scrollWidth > 0)) return;
    // the ticker track holds 4 copies; the loop moves half the track (-50 %), i.e. 2 copies
    const tdur = (tk.scrollWidth / 2 / MARQUEE_SPEED).toFixed(2) + "s"; if (tk.style.animationDuration !== tdur) tk.style.animationDuration = tdur;
  }


  // ---------------------------------------------------------------- GB-151 v100: White-sphere 3D Kraken-Bot + circuit tracks + Vault/Loss drop FX + multitasking idle arms
  const KB_MOOD_TXT = { win: "Glücklich", open: "Hoffnungsvoll", loss: "Ärgerlich" };
  const KB_COL = { win: [34, 197, 94], open: [56, 189, 248], loss: [244, 63, 94] };
  const KB_DUR = { IDLE: 350, REACH: 650, GRAB: 350, LIFT: 750, HOLD: 2200, RETURN: 750, PLACE: 320, RETRACT: 450 };
  const kb = {
    inited: false, visible: true, raf: 0, lastT: 0,
    phase: "IDLE", phaseT: 0, mood: "open", headMood: "open",
    lockMood: null, prioKey: null,
    queue: [], qIdx: 0, data: { win: [], open: [], loss: [] },
    cur: null, armIdx: 3, sx: 0, sy: 0, px: 0, py: 0, tipX: 0, tipY: 0,
    headTilt: 0, headShift: 0, prevCounts: null,
    bgCtx: null, fgCtx: null, w: 0, h: 0, dpr: 1, reduced: false,
    swX: 0, swY: 0, vx: 0, swT: 0, lookX: 0, lookY: 0, eyeT: 0, blinkAt: 3, blinkT: -1, dbl: false, peekAt: 2, peekX: 0, peekY: 0, eyeWide: 0, eyeKey: null, bag: [], lastKey: null, lastMood: null, picks: [],
  };
  const kbEase = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const kbEaseOut = (t) => 1 - Math.pow(1 - t, 3);
  const kbEaseBack = (t) => { const c1 = 1.35, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
  const kbLerp = (a, b, t) => a + (b - a) * t;

  function kbResize(el) {
    const r = el.getBoundingClientRect();
    const w = Math.max(10, Math.round(r.width)), h = Math.max(10, Math.round(r.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === kb.w && h === kb.h && dpr === kb.dpr) return;
    kb.w = w; kb.h = h; kb.dpr = dpr;
    if (kb.hotData) kbRenderHot(kb.hotData);
    for (const id of ["#kb-bg", "#kb-fg"]) {
      const cv = $(id); if (!cv) continue;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + "px"; cv.style.height = h + "px";
    }
  }

  function kbBuild(el) {
    kb.inited = true;
    kb.reduced = false;
    el.dataset.mood = kb.mood;
    el.innerHTML =
      '<canvas class="kb-cv kb-cv-bg" id="kb-bg" aria-hidden="true"></canvas>' +
      '<div class="kb-head-box" id="kb-head">' +
        '<div class="kb-glow"></div>' +
        '<div class="kb-bust" id="kb-bust">' +
          '<img class="kb-himg kb-f-open" src="./assets/kbot-open.webp?v=126" alt="" decoding="async">' +
          '<img class="kb-himg kb-f-win" src="./assets/kbot-win.webp?v=126" alt="" decoding="async">' +
          '<img class="kb-himg kb-f-loss" src="./assets/kbot-loss.webp?v=126" alt="" decoding="async">' +
          '<img class="kb-himg kb-shell" src="./assets/kbot-shell.webp?v=126" alt="" decoding="async">' +
          '<svg class="kb-eyes" viewBox="0 0 360 360" aria-hidden="true"><defs>' +
            '<radialGradient id="kbEyeG" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="#2a3442"/><stop offset=".55" stop-color="#07090d"/><stop offset="1" stop-color="#000"/></radialGradient>' +
            '<clipPath id="kbFace"><circle cx="180" cy="178" r="146"/></clipPath></defs>' +
            '<g clip-path="url(#kbFace)">' +
            '<g id="kbEyeL"><g class="kb-cap"><rect x="-15.5" y="-38" width="31" height="76" rx="15.5" fill="#0b0e14"/></g></g>' +
            '<g id="kbEyeR"><g class="kb-cap"><rect x="-15.5" y="-38" width="31" height="76" rx="15.5" fill="#0b0e14"/></g></g>' +
            '</g></svg>' +
        '</div>' +
      '</div>' +
      '<canvas class="kb-cv kb-cv-fg" id="kb-fg" aria-hidden="true"></canvas>' +
      '<div class="kb-carried" id="kb-carried" aria-hidden="true"></div>' +
      '<div class="kb-hot" id="kb-hot" aria-hidden="true"></div>' +
      '<div class="kb-readout" id="kb-readout" aria-live="polite">' +
        '<div class="kb-ro-top"><span class="kb-ro-mood" id="kb-rmood">Hoffnungsvoll</span><b class="kb-ro-sym" id="kb-rsym">–</b><span class="kb-ro-pnl num" id="kb-rpnl"></span></div>' +
        '<div class="kb-ro-sub" id="kb-rsub"></div>' +
      '</div>';

    const sbEl = $("#sb");
    if (sbEl) sbEl.addEventListener("click", (ev) => {
      if (!ev.target || !ev.target.closest || ev.target.closest("a,button,[data-s]")) return;
      const tr = ev.target.closest("tr[data-agent]"); if (!tr) return;
      const key = "ag:" + tr.dataset.agent;
      if (!kb.data.open.find((x) => x.key === key)) return;
      kb.prioKey = key;
      if (kb.phase === "HOLD") { kb.phase = "RETURN"; kb.phaseT = 0; }
      else if (kb.phase === "IDLE") { kb.phaseT = KB_DUR.IDLE; }
    });
    kb.bgCtx = $("#kb-bg").getContext("2d");
    kb.fgCtx = $("#kb-fg").getContext("2d");
    kbResize(el);
    if (window.ResizeObserver) new ResizeObserver(() => kbResize(el)).observe(el);
    if (window.IntersectionObserver) {
      new IntersectionObserver((es) => { kb.visible = !!(es[0] && es[0].isIntersecting); }, { threshold: 0.05 }).observe(el);
    }

    el.addEventListener("click", (ev) => {
      const wrap = ev.target && ev.target.closest ? ev.target.closest(".kb-aslot") : null;
      const chip = ev.target && ev.target.closest ? (ev.target.closest("[data-kcoin]") || (wrap && wrap.querySelector("[data-kcoin]"))) : null;
      if (chip) {
        kb.prioKey = chip.dataset.kcoin;
        if (kb.phase === "HOLD") { kb.phase = "RETURN"; kb.phaseT = 0; }
        else if (kb.phase === "IDLE") { kb.phaseT = KB_DUR.IDLE; }
        return;
      }
      const btn = ev.target && ev.target.closest ? ev.target.closest("[data-kbmood]") : null;
      if (!btn) return;
      const m = btn.dataset.kbmood;
      kb.lockMood = kb.lockMood === m ? null : m;
      kbRebuildQueue();
      for (const b of el.querySelectorAll("[data-kbmood]")) b.classList.toggle("on", kb.lockMood === b.dataset.kbmood);
      if (kb.cur && kb.lockMood && kb.cur.mood !== kb.lockMood) {
        if (kb.phase === "HOLD") { kb.phase = "RETURN"; kb.phaseT = 0; }
        else if (kb.phase === "IDLE") { kb.phaseT = KB_DUR.IDLE; }
      } else if (kb.phase === "IDLE") {
        kb.phaseT = KB_DUR.IDLE;
      }
    });

    window.__kbotState = () => ({
      phase: kb.phase, mood: kb.headMood, lockMood: kb.lockMood,
      targetKey: kb.cur ? kb.cur.key : null,
      sx: Math.round(kb.sx), sy: Math.round(kb.sy),
      px: Math.round(kb.px), py: Math.round(kb.py),
      tipX: Math.round(kb.tipX), tipY: Math.round(kb.tipY),
      armIdx: kb.armIdx, armLog: (kb.armLog || []).slice(), nearKeys: (kb.nearKeys || []).slice(), swX: Math.round(kb.swX), picks: kb.picks.slice(), lookX: +kb.lookX.toFixed(2), lookY: +kb.lookY.toFixed(2), eyeDxPx: +(kb.lookX * 60 * (kb.w < 520 ? 74 : 88) / 360).toFixed(1), eyeDyPx: +(kb.lookY * 52 * (kb.w < 520 ? 74 : 88) / 360).toFixed(1),
    });

    kb.lastT = performance.now();
    const loop = (now) => {
      kb.raf = requestAnimationFrame(loop);
      const dtMs = Math.min(50, Math.max(0, now - kb.lastT));
      kb.lastT = now;
      if (document.hidden || !kb.visible || !kb.w) return;
      kbStep(dtMs, now / 1000);
      kbEye(dtMs, now / 1000);
      kbDraw(now / 1000);
      if (window.OctoLife && window.OctoLife.sync) window.OctoLife.sync();
    };
    kb.raf = requestAnimationFrame(loop);
  }

  function kbRebuildQueue() {
    const out = [];
    const buckets = kb.lockMood ? [kb.lockMood] : ["win", "open", "loss"];
    const maxLen = Math.max(0, ...buckets.map((b) => (kb.data[b] || []).length));
    for (let i = 0; i < maxLen; i++) {
      for (const b of buckets) {
        const it = (kb.data[b] || [])[i];
        if (it) out.push(it);
      }
    }
    kb.queue = out;
    const keys = new Set(out.map((x) => x.key));
    kb.bag = kb.bag.filter((x) => keys.has(x.key)).map((x) => out.find((o) => o.key === x.key));
    // GB-154: newly added coins join the current round (shuffled) instead of waiting for a full reshuffle
    if (kb.bag.length) {
      const inBag = new Set(kb.bag.map((x) => x.key));
      const add = out.filter((x) => !inBag.has(x.key) && x.key !== kb.lastKey);
      for (let i = add.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = add[i]; add[i] = add[j]; add[j] = t; }
      kb.bag = kb.bag.concat(add);
    }
  }

  function kbSocketPos(key) {
    const el = $("#kbot"); if (!el || !kb.w) return null;
    const it = [].concat(kb.data.win, kb.data.open, kb.data.loss).find((x) => x.key === key);
    if (!it) return null;
    const er = el.getBoundingClientRect();
    const row = $("#sb") && $("#sb").querySelector('tr[data-agent="' + CSS.escape(it.agent) + '"]');
    let x = kb.w * 0.5;
    const cell = row && (row.querySelector("td:last-child .st") || row.querySelector("td:last-child"));
    if (cell) { const r = cell.getBoundingClientRect(); x = r.left - er.left + Math.min(60, r.width * 0.5); }
    x = Math.max(24, Math.min(kb.w - 24, x));
    return { x, y: kb.h + 12 };
  }


  function kbShowcasePos(mood) {
    const w = kb.w, mob = w < 520;
    const hx = w * 0.5 + kb.swX, hy = (mob ? 44 : 50) + kb.swY;
    const left = kb.armIdx < 4;
    const dx = mob ? 72 : 92;
    return { x: left ? Math.max(30, hx - dx) : Math.min(w - 30, hx + dx), y: hy + (mob ? 2 : 4) };
  }

  function kbSetGhost(key, on) {
    const el = $("#kbot"); if (!el) return;
    for (const c of el.querySelectorAll(".kb-slot.ghost")) if (!on || c.dataset.kcoin !== key) c.classList.remove("ghost");
    if (on && key) {
      const c = el.querySelector('[data-kcoin="' + CSS.escape(key) + '"]');
      if (c) c.classList.add("ghost");
    }
  }

  function kbPulsePlaced(key, mood) {
    const el = $("#kbot"); if (!el || !key) return;
    const c = el.querySelector('[data-kcoin="' + CSS.escape(key) + '"]');
    if (c) { c.classList.remove("placed"); void c.offsetWidth; c.classList.add("placed"); }
    const tray = $("#kb-box");
    if (tray) {
      const clsFx = mood === "win" ? "kb-vault-hit" : mood === "loss" ? "kb-loss-thud" : "kb-open-pulse";
      tray.classList.remove("kb-vault-hit", "kb-loss-thud", "kb-open-pulse"); void tray.offsetWidth; tray.classList.add(clsFx);
    }
    if (mood === "win") {
      const v = $("#kb-vault");
      if (v) { v.classList.remove("hit"); void v.offsetWidth; v.classList.add("hit"); }
    }
  }

  function kbUpdateReadout(show) {
    const ro = $("#kb-readout"); if (!ro) return;
    if (!show || !kb.cur) { ro.classList.remove("show"); return; }
    const it = kb.cur;
    const mEl = $("#kb-rmood"), sEl = $("#kb-rsym"), pEl = $("#kb-rpnl"), subEl = $("#kb-rsub");
    if (mEl) { mEl.textContent = it.label; mEl.className = "kb-ro-mood m-" + it.mood; }
    if (sEl) sEl.textContent = it.name + (it.coin ? " · " + it.coin : "");
    if (pEl) { pEl.textContent = ""; }
    if (subEl) { subEl.textContent = it.text || it.label; subEl.title = it.text || ""; }
    const mob = kb.w < 520;
    const roW = ro.offsetWidth || 250;
    if (mob) {
      ro.style.left = Math.max(8, Math.round((kb.w - roW) * 0.5)) + "px";
      ro.style.top = "92px";
    } else {
      const leftSide = kb.px < kb.w * 0.5;
      ro.style.left = Math.max(8, Math.min(kb.w - roW - 8, kb.px - (leftSide ? 110 : 84))) + "px";
      ro.style.top = Math.max(6, Math.min(kb.h - 58, kb.py + 30)) + "px";
    }
    ro.classList.add("show");
    if (window.OctoLife && window.OctoLife.placeReadout) window.OctoLife.placeReadout();
  }

  function kbSetHeadMood(m) {
    kb.headMood = m;
    const el = $("#kbot");
    if (el && el.dataset.mood !== m) el.dataset.mood = m;
  }

  function kbPickNext() {
    if (!kb.queue.length) return null;
    if (kb.prioKey) {
      const f = kb.queue.find((x) => x.key === kb.prioKey) ||
        [].concat(kb.data.win, kb.data.open, kb.data.loss).find((x) => x.key === kb.prioKey);
      kb.prioKey = null;
      if (f) return f;
    }
    const nearQ = kb.queue.filter((x) => x.near);
    if (nearQ.length && (!kb.lastNear || nearQ.length === kb.queue.length)) {
      const n = nearQ.find((x) => x.key !== kb.lastKey) || nearQ[0];
      kb.lastNear = true; kb.bag = kb.bag.filter((x) => x.key !== n.key);
      return n;
    }
    kb.lastNear = false;
    if (!kb.bag.length) {
      kb.bag = kbInterleave(kb.queue);
    }
    let j = kb.bag.findIndex((x) => x.key !== kb.lastKey && x.coin !== kb.lastCoin);
    if (j < 0) j = kb.bag.findIndex((x) => x.key !== kb.lastKey);
    if (j < 0) j = 0;
    return kb.bag.splice(j, 1)[0];
  }

  function kbArmFor(it, sx) {
    if (!kb.armBag || !kb.armBag.length) {
      const b = [0, 1, 2, 3, 4, 5, 6, 7];
      for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = b[i]; b[i] = b[j]; b[j] = t; }
      if (b[0] === kb.lastArm) b.push(b.shift());
      kb.armBag = b;
    }
    let a = kb.armBag.shift();
    if (window.OctoLife && window.OctoLife.freeArms) {
      const free = window.OctoLife.freeArms("shift");
      if (!free.includes(a)) {
        const preferred = free.filter((k) => k !== kb.lastArm);
        const choices = preferred.length ? preferred : free;
        a = choices[Math.floor(Math.random() * choices.length)];
      }
    }
    kb.lastArm = a; kb.armLog = (kb.armLog || []).concat(a).slice(-16);
    return a;
  }

  function kbEye(dtMs, sec) {
    const mob = kb.w < 520, hs = mob ? 74 : 88;
    const hx = kb.w * 0.5 + kb.swX, hy = (mob ? 6 : 8) + hs / 2 + kb.swY;
    let tx, ty;
    const near = (x, y) => { const dx = x - hx, dy = y - hy; return [Math.max(-1, Math.min(1, dx / 70)), Math.max(-1, Math.min(1, dy / 60))]; };
    if (kb.cur && (kb.phase === "REACH" || kb.phase === "GRAB" || kb.phase === "RETURN" || kb.phase === "PLACE")) {
      [tx, ty] = near(kb.phase === "RETURN" ? kb.tipX : kb.sx, kb.phase === "RETURN" ? kb.tipY : kb.h);
      ty = Math.max(ty, 0.6);
    } else if (kb.cur && (kb.phase === "LIFT" || kb.phase === "HOLD")) {
      [tx, ty] = near(kb.tipX, kb.tipY);
    } else {
      if (sec > kb.peekAt) {
        kb.peekAt = sec + 1.4 + Math.random() * 0.9;
        const r = Math.random();
        kb.peekX = r < 0.35 ? (Math.random() * 2 - 1) * 0.9 : 0;
        kb.peekY = r > 0.65 ? 0.7 : (Math.random() * 0.4 - 0.15);
      }
      tx = Math.max(-1, Math.min(1, kb.vx / 140)) * 0.7 + kb.peekX * 0.6;
      ty = kb.peekY;
    }
    const k = Math.min(1, dtMs / 110);
    kb.lookX += (tx - kb.lookX) * k; kb.lookY += (ty - kb.lookY) * k;
    if (kb.cur && kb.eyeKey !== kb.cur.key && kb.phase === "LIFT") { kb.eyeKey = kb.cur.key; kb.eyeWide = 1; }
    kb.eyeWide = Math.max(0, kb.eyeWide - dtMs / 900);
    // blink
    if (kb.blinkT < 0 && sec > kb.blinkAt) { kb.blinkT = 0; kb.dbl = Math.random() < 0.22; }
    let lid = 1;
    if (kb.blinkT >= 0) {
      kb.blinkT += dtMs;
      const p = kb.blinkT / 140;
      lid = p < 0.5 ? 1 - p * 1.84 : 0.08 + (p - 0.5) * 1.84;
      if (p >= 1) { lid = 1; kb.blinkT = -1; kb.blinkAt = kb.dbl ? sec + 0.18 : sec + 2.4 + Math.random() * 2.0; kb.dbl = false; }
    }
    const wide = 1 + kb.eyeWide * 0.12 + (kb.phase === "HOLD" ? 0.05 : 0);
    {
      const L0 = $("#kbEyeL"), R0 = $("#kbEyeR");
      if (L0 && R0 && !L0.querySelector("path")) {
        L0.insertAdjacentHTML("beforeend", '<path class="kb-chev" d="M-9 -26 L11 0 L-9 26" fill="none" stroke="#0b0e14" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" style="display:none"/>');
        R0.insertAdjacentHTML("beforeend", '<path class="kb-chev" d="M9 -26 L-11 0 L9 26" fill="none" stroke="#0b0e14" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" style="display:none"/>');
      }
      const straining = (kb.strain || 0) > 0.35;
      [L0, R0].forEach((e) => { if (!e) return; const rc = e.querySelector(".kb-cap"), pc = e.querySelector("path"); if (rc) rc.style.display = straining ? "none" : ""; if (pc) pc.style.display = straining ? "" : "none"; });
      if ((kb.breath || 0) > 0.05) lid = Math.min(lid, 1 - kb.breath * 0.72);
    }
    if (window.OctoLife && window.OctoLife.ready && window.OctoLife.ready()) lid = 1;
    const ox = kb.lookX * 23, oy = kb.lookY * 15;
    const L = $("#kbEyeL"), R = $("#kbEyeR"); if (!L || !R) return;
    const sxL = 1 - Math.max(0, -kb.lookX) * 0.0 - Math.max(0, kb.lookX) * 0.22;
    const sxR = 1 - Math.max(0, -kb.lookX) * 0.22;
    L.setAttribute("transform", "translate(" + (115 + ox).toFixed(1) + "," + (218 + oy).toFixed(1) + ") scale(" + (sxL * wide).toFixed(3) + "," + (Math.max(0.08, lid) * wide * .70).toFixed(3) + ")");
    R.setAttribute("transform", "translate(" + (245 + ox).toFixed(1) + "," + (218 + oy).toFixed(1) + ") scale(" + (sxR * wide).toFixed(3) + "," + (Math.max(0.08, lid) * wide * .70).toFixed(3) + ")");
  }

  function kbStep(dtMs, sec) {
    const car = $("#kb-carried");
    const mob = kb.w < 520;
    const holdSc = mob ? 1.45 : 1.6;
    if (kb.reduced) {
      if (!kb.cur && kb.queue.length) {
        kb.cur = kb.queue[0];
        const sp = kbSocketPos(kb.cur.key); const sh = kbShowcasePos(kb.cur.mood);
        if (sp) { kb.sx = sp.x; kb.sy = sp.y; }
        kb.px = sh.x; kb.py = sh.y; kb.tipX = sh.x; kb.tipY = sh.y;
        kb.armIdx = kbArmFor(kb.cur, kb.sx);
        kb.phase = "HOLD"; kbSetHeadMood(kb.cur.mood); kbSetGhost(kb.cur.key, true);
        if (car) { setHTML(car, kb.cur.market ? coin(kb.cur.market, true, kb.cur.meme || null) : kbAv(kb.cur)); car.className = "kb-carried show m-" + kb.cur.mood; car.style.transform = "translate3d(" + (kb.px - 14) + "px," + (kb.py - 14) + "px,0) scale(" + holdSc + ")"; }
        kbUpdateReadout(true);
      }
      return;
    }

    kb.swT += (dtMs / 1000) * (kb.phase === "HOLD" ? 0.4 : 1);
    const amp = kb.w * (mob ? 0.2 : 0.29);
    let tgt = amp * (0.78 * Math.sin(kb.swT * 0.42) + 0.22 * Math.sin(kb.swT * 1.07 + 1.3));
    if (kb.cur && (kb.phase === "REACH" || kb.phase === "GRAB" || kb.phase === "RETURN" || kb.phase === "PLACE")) {
      tgt = kbLerp(tgt, Math.max(-amp, Math.min(amp, kb.sx - kb.w * 0.5)), 0.4);
    }
    const prevX = kb.swX;
    const normalPrev = kb.normalX == null ? kb.swX : kb.normalX;
    kb.normalX = normalPrev + (tgt - normalPrev) * Math.min(1, dtMs / 380);
    kb.swX += (tgt - kb.swX) * Math.min(1, dtMs / 380);
    kb.vx = kbLerp(kb.vx, (kb.swX - prevX) / Math.max(1, dtMs) * 1000, 0.15);
    kb.swY = Math.sin(kb.swT * 1.3) * (mob ? 6 : 8);
    // GB-157 v118: strain beat (> <) every ~8-9s and calm breath beat every ~18-20s, like Octo Deck
    const secN = sec;
    if (kb.strainT == null) { kb.strainT = -1; kb.strainAt = secN + 6; kb.breathT = -1; kb.breathAt = secN + 14; }
    if (kb.strainT < 0 && secN > kb.strainAt) kb.strainT = 0;
    kb.strain = 0;
    if (kb.strainT >= 0) { kb.strainT += dtMs / 1000; const p = kb.strainT / 0.75; kb.strain = p < 1 ? Math.sin(Math.PI * p) : 0; if (p >= 1) { kb.strainT = -1; kb.strainAt = secN + 8 + Math.random() * 1.2; } }
    if (kb.breathT < 0 && secN > kb.breathAt) kb.breathT = 0;
    kb.breath = 0;
    if (kb.breathT >= 0) { kb.breathT += dtMs / 1000; const p = kb.breathT / 2.0; kb.breath = p < 1 ? Math.sin(Math.PI * p) : 0; if (p >= 1) { kb.breathT = -1; kb.breathAt = secN + 18 + Math.random() * 2; } }
    kb.swY += kb.breath * 5;
    const pnlMotion = window.OctoLife && window.OctoLife.pnlMotion ? window.OctoLife.pnlMotion({
      dt: dtMs, w: kb.w, h: kb.h, normal: kb.normalX, amp: Math.max(1, amp), normalY: kb.swY,
      busy: !!kb.cur && kb.phase !== "IDLE"
    }) : null;
    kb.pnlVisit = pnlMotion && pnlMotion.active ? pnlMotion : null;
    if (pnlMotion) {
      kb.swX = pnlMotion.x; kb.swY = pnlMotion.y;
      if (pnlMotion.active) kb.vx = kbLerp(kb.vx, (kb.swX - prevX) / Math.max(1, dtMs) * 1000, .15);
    }
    const hb = $("#kb-head");
    const visitStage = $("#kbot");
    if (visitStage) visitStage.classList.toggle("kb-visiting", !!kb.pnlVisit);
    if (hb) hb.style.transform = "translate(calc(-50% + " + kb.swX.toFixed(1) + "px)," + kb.swY.toFixed(1) + "px)";
    if (kb.cur && (kb.phase === "LIFT" || kb.phase === "HOLD")) { const sh = kbShowcasePos(kb.cur.mood); kb.px = sh.x; kb.py = sh.y; }

    kb.phaseT += dtMs;
    const dur = KB_DUR[kb.phase] || 500;
    const u = Math.min(1, kb.phaseT / dur);

    if (kb.phase === "IDLE") {
      kbUpdateReadout(false);
      if (car) car.classList.remove("show");
      kb.headTilt = kbLerp(kb.headTilt, 0, 0.08);
      kb.headShift = kbLerp(kb.headShift, 0, 0.08);
      if (u >= 1 && !kb.pnlVisit && !(window.OctoLife && window.OctoLife.pnlDue && window.OctoLife.pnlDue())) {
        const nxt = kbPickNext();
        if (!nxt) { kb.phaseT = 0; return; }
        const sp = kbSocketPos(nxt.key);
        if (!sp) { kb.phaseT = 0; return; }
        kb.cur = nxt; kb.sx = sp.x; kb.sy = sp.y;
        kb.lastKey = nxt.key; kb.lastMood = nxt.mood; kb.lastCoin = nxt.coin;
        kb.picks.push(nxt.agent + ":" + nxt.coin); if (kb.picks.length > 12) kb.picks.shift();
        kb.armIdx = kbArmFor(nxt, sp.x);
        const sh = kbShowcasePos(nxt.mood); kb.px = sh.x; kb.py = sh.y;
        kb.phase = "REACH"; kb.phaseT = 0;
        kbFocusRow();
      }
    } else if (kb.phase === "REACH") {
      const sp = kbSocketPos(kb.cur.key); if (sp) { kb.sx = sp.x; kb.sy = sp.y; }
      const dir = kb.sx < kb.w * 0.5 ? -1 : 1;
      kb.headTilt = kbLerp(kb.headTilt, dir * 5, 0.1);
      kb.headShift = kbLerp(kb.headShift, dir * 3, 0.1);
      if (u >= 1) {
        kb.phase = "GRAB"; kb.phaseT = 0;
        kbSetGhost(kb.cur.key, true);
        if (car) {
          setHTML(car, kb.cur.market ? coin(kb.cur.market, true, kb.cur.meme || null) : kbAv(kb.cur));
          car.className = "kb-carried show m-" + kb.cur.mood;
          car.style.transform = "translate3d(" + (kb.sx - 14) + "px," + (kb.sy - 14) + "px,0) scale(1)";
        }
      }
    } else if (kb.phase === "GRAB") {
      if (car) car.style.transform = "translate3d(" + (kb.sx - 14) + "px," + (kb.sy - 14) + "px,0) scale(" + (1 + 0.12 * Math.sin(u * Math.PI)).toFixed(3) + ")";
      if (u >= 1) {
        kb.phase = "LIFT"; kb.phaseT = 0;
        kbSetHeadMood(kb.cur.mood);
      }
    } else if (kb.phase === "LIFT") {
      const e = kbEase(u);
      const midX = (kb.sx + kb.px) * 0.5 + (kb.sx < kb.w * 0.5 ? -18 : 18);
      const midY = Math.min(kb.sy, kb.py) - 22;
      const x = (1 - e) * (1 - e) * kb.sx + 2 * (1 - e) * e * midX + e * e * kb.px;
      const y = (1 - e) * (1 - e) * kb.sy + 2 * (1 - e) * e * midY + e * e * kb.py;
      const sc = kbLerp(1.0, holdSc, kbEaseOut(u));
      kb.tipX = x; kb.tipY = y;
      const dir = kb.px < kb.w * 0.5 ? -1 : 1;
      kb.headTilt = kbLerp(kb.headTilt, dir * 7.5, 0.12);
      kb.headShift = kbLerp(kb.headShift, dir * 4.5, 0.12);
      if (car) car.style.transform = "translate3d(" + (x - 14).toFixed(1) + "px," + (y - 14).toFixed(1) + "px,0) scale(" + sc.toFixed(3) + ")";
      if (u >= 1) { kb.phase = "HOLD"; kb.phaseT = 0; kbUpdateReadout(true); }
    } else if (kb.phase === "HOLD") {
      const swayX = Math.sin(sec * 2.8) * 3.0, swayY = Math.cos(sec * 2.1) * 3.4;
      kb.tipX = kb.px + swayX; kb.tipY = kb.py + swayY;
      if (car) car.style.transform = "translate3d(" + (kb.tipX - 14).toFixed(1) + "px," + (kb.tipY - 14).toFixed(1) + "px,0) scale(" + holdSc + ")";
      kbUpdateReadout(true);
      if (u >= 1) { kb.phase = "RETURN"; kb.phaseT = 0; kbUpdateReadout(false); }
    } else if (kb.phase === "RETURN") {
      const sp = kbSocketPos(kb.cur.key); if (sp) { kb.sx = sp.x; kb.sy = sp.y; }
      const e = kbEase(u);
      const midX = (kb.px + kb.sx) * 0.5 + (kb.sx < kb.w * 0.5 ? -14 : 14);
      const midY = Math.min(kb.sy, kb.py) - 16;
      const x = (1 - e) * (1 - e) * kb.px + 2 * (1 - e) * e * midX + e * e * kb.sx;
      const y = (1 - e) * (1 - e) * kb.py + 2 * (1 - e) * e * midY + e * e * kb.sy;
      const sc = kbLerp(holdSc, 1.0, e);
      kb.tipX = x; kb.tipY = y;
      if (car) car.style.transform = "translate3d(" + (x - 14).toFixed(1) + "px," + (y - 14).toFixed(1) + "px,0) scale(" + sc.toFixed(3) + ")";
      if (u >= 1) {
        kb.phase = "PLACE"; kb.phaseT = 0;
        if (car) car.classList.remove("show");
        kbSetGhost(kb.cur.key, false);
        kbPulsePlaced(kb.cur.key, kb.cur.mood);
        kb.focusOff = true; kbFocusRow();
      }
    } else if (kb.phase === "PLACE") {
      kb.tipX = kb.sx; kb.tipY = kb.sy;
      if (u >= 1) { kb.phase = "RETRACT"; kb.phaseT = 0; }
    } else if (kb.phase === "RETRACT") {
      kb.headTilt = kbLerp(kb.headTilt, 0, 0.12);
      kb.headShift = kbLerp(kb.headShift, 0, 0.12);
      if (u >= 1) { kb.phase = "IDLE"; kb.phaseT = 0; kb.cur = null; kb.focusOff = false; }
    }

    const bust = $("#kb-bust");
    if (bust) {
      let bobY = Math.sin(sec * 2.2) * 2.2, rot = 0 /* v107: eyes stay upright, no head roll */, tx = kb.headShift;
      if (kb.phase === "HOLD" && kb.headMood === "win") bobY = -Math.abs(Math.sin(sec * 5.2)) * 5.5;
      if (kb.phase === "HOLD" && kb.headMood === "loss") { const sh = Math.sin(sec * 22) * (Math.sin(sec * 2.5) > 0.4 ? 2.2 : 0); tx += sh; }
      const bp = Math.sin(sec * 1.7);
      bobY = bp * (mob ? 5 : 7);
      let sqx = 1 - bp * 0.045, sqy = 1 + bp * 0.05;
      sqx += (kb.strain || 0) * 0.09; sqy -= (kb.strain || 0) * 0.10;
      sqx += (kb.breath || 0) * 0.02; sqy -= (kb.breath || 0) * 0.02;
      bobY += (kb.breath || 0) * 4;
      if (kb.pnlVisit) {
        const pv = kb.pnlVisit;
        bobY = kbLerp(bobY, Math.sin(sec * 1.8) * 1.5, Math.max(pv.swim, pv.perch, .001));
        if (pv.phase === "sit" || pv.phase === "settle") bobY = -Math.abs(Math.sin(sec * 1.8)) * 1.2;
        tx *= (1 - Math.max(pv.swim, pv.perch));
        rot = pv.tilt;
        sqx = kbLerp(sqx, 1, .5) - pv.contract * .13;
        sqy = kbLerp(sqy, 1, .5) + pv.contract * .16;
      }
      bust.style.transformOrigin = "50% 70%";
      bust.style.transform = "translate3d(" + tx.toFixed(1) + "px," + bobY.toFixed(1) + "px,0) rotate(" + rot.toFixed(2) + "deg) scale(" + sqx.toFixed(3) + "," + sqy.toFixed(3) + ")";
    }
  }

  // GB-157 v118: Shift-board tentacles drawn exactly like the Octo Deck v117 tentacles (obsidian ribbon, suction cups, bulges)
  function kbWave(t, sec, i, amp) {
    const ph = i * 0.9;
    const base = Math.sin(t * 6.0 - sec * 2.45 + ph);
    const harm = 0.42 * Math.sin(t * 11.0 - sec * 3.9 + ph * 1.7) * Math.max(0, (t - 0.3) / 0.7);
    return (base + harm) * amp;
  }
  function kbBulgeAt(t, arm) {
    let s = 0;
    for (const b of (kb.bulges || [])) if (b.arm === arm) s += b.amp * Math.exp(-Math.pow((t - b.t) / 0.065, 2)) * Math.min(1, b.life * 2);
    return s;
  }
  const lifeMotionQuery = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const lifeReduced = () => !!(lifeMotionQuery && lifeMotionQuery.matches);
  let kbFrameBody = null;
  function kbBody() {
    const stage = $("#kbot"), head = $("#kb-bust");
    if (!stage || !head) return null;
    if (kbFrameBody && kbFrameBody.at === performance.now()) return kbFrameBody.b;
    const sr = stage.getBoundingClientRect(), hr = head.getBoundingClientRect();
    const sx = sr.width / (stage.offsetWidth || sr.width) || 1, sy = sr.height / (stage.offsetHeight || sr.height) || 1;
    const b = { cx: (hr.left + hr.width / 2 - sr.left) / sx - stage.clientLeft,
      cy: (hr.top + hr.height / 2 - sr.top) / sy - stage.clientTop,
      w: head.offsetWidth || hr.width, h: head.offsetHeight || hr.height,
      rot: kb.pnlVisit ? (kb.pnlVisit.tilt || 0) * Math.PI / 180 : 0 };
    kbFrameBody = { at: performance.now(), b };
    return b;
  }
  function kbDrawArm(ctx, x0, y0, c1x, c1y, c2x, c2y, x3, y3, rgb, active, sec, gripR, arm, motion) {
    const N0 = 44, pts = [];
    const i = arm || 0;
    const still = !!motion && lifeReduced();
    let amp = still ? 0 : (kb.w < 520 ? 7.5 : 11) * (active ? 0.7 : 1) * (1 - (kb.breath || 0) * 0.3);
    if (motion && motion.calm) amp *= 1 - .8 * motion.calm;

    for (let k = 0; k <= N0; k++) {
      const t = k / N0, mt = 1 - t;
      const px = mt * mt * mt * x0 + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * x3;
      const py = mt * mt * mt * y0 + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * y3;
      const dx = 3 * mt * mt * (c1x - x0) + 6 * mt * t * (c2x - c1x) + 3 * t * t * (x3 - c2x);
      const dy = 3 * mt * mt * (c1y - y0) + 6 * mt * t * (c2y - c1y) + 3 * t * t * (y3 - c2y);
      const dl = Math.hypot(dx, dy) || 1;
      const env = Math.sin(Math.PI * t) * (0.25 + 0.75 * t);
      const off = kbWave(t, sec, i, amp) * env;
      pts.push([px + (-dy / dl) * off, py + (dx / dl) * off]);
    }
    if (window.OctoLife && window.OctoLife.anatomyPoints && window.OctoLife.ready()) {
      const routed = window.OctoLife.anatomyPoints("shift", i, pts, kbBody());
      for (let k = 0; k < pts.length; k++) pts[k] = routed[k];
    }
    // idle tip curl: small lively hook at the tip
    if (!active) {
      let ang = Math.atan2(pts[N0][1] - pts[N0 - 2][1], pts[N0][0] - pts[N0 - 2][0]);
      let cx = pts[N0][0], cy = pts[N0][1];
      const hook = (i < 4 ? 1 : -1) * (motion ? .65 + 1.45 * motion.curl + (still ? 0 : .2 * Math.sin(sec * 1.9 + motion.ph)) : 0.8 + 0.5 * Math.sin(sec * 1.9 + i));
      if (motion && motion.calm) {
        const targetHook = (-(i < 4 ? -1 : 1)) * 2.2;
        const h = hook + (targetHook - hook) * motion.calm;
        for (let k = 1; k <= 6; k++) { ang += h / 6; cx += Math.cos(ang) * 2.2; cy += Math.sin(ang) * 2.2; pts.push([cx, cy]); }
      } else {
        for (let k = 1; k <= 6; k++) { ang += hook / 6; cx += Math.cos(ang) * 2.2; cy += Math.sin(ang) * 2.2; pts.push([cx, cy]); }
      }
    }
    const N = pts.length - 1;
    const sc = kb.w < 520 ? 0.8 : 1;
    const W = (t) => ((3.8 + 19.2 * Math.pow(1 - Math.min(1, t * (pts.length / (N0 + 1))), 1.5)) * sc / 2) * (1 + kbBulgeAt(t, i));
    const nrm = [];
    for (let k = 0; k <= N; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(N, k + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], dl = Math.hypot(dx, dy) || 1;
      nrm.push([-dy / dl, dx / dl]);
    }
    const side = (s) => pts.map((p, k) => { const w = W(k / N); return [p[0] + nrm[k][0] * w * s, p[1] + nrm[k][1] * w * s]; });
    const ribbon = (L, R, tipR) => {
      ctx.beginPath();
      L.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      const e = pts[N]; ctx.arc(e[0], e[1], Math.max(0.8, tipR), Math.atan2(L[N][1] - e[1], L[N][0] - e[0]), Math.atan2(R[N][1] - e[1], R[N][0] - e[0]), false);
      for (let k = N; k >= 0; k--) ctx.lineTo(R[k][0], R[k][1]);
      ctx.closePath();
    };
    ctx.save(); ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.85)"; ctx.shadowBlur = 16 * sc; ctx.shadowOffsetY = 8 * sc; ctx.shadowOffsetX = 2 * sc;
    ctx.fillStyle = "rgba(0,2,5,.92)"; ribbon(side(1), side(-1), W(1)); ctx.fill(); ctx.restore();
    const L = side(1), R = side(-1);
    const m = Math.round(N * 0.3);
    const mx = (L[m][0] + R[m][0]) / 2, my = (L[m][1] + R[m][1]) / 2;
    const gr = ctx.createLinearGradient(mx + nrm[0][0] * 10, my + nrm[0][1] * 10, mx - nrm[0][0] * 10, my - nrm[0][1] * 10);
    gr.addColorStop(0, "#1c2733"); gr.addColorStop(0.42, "#121a24"); gr.addColorStop(1, "#080d13");
    ctx.fillStyle = gr; ribbon(L, R, W(1)); ctx.fill();
    ctx.beginPath();
    for (let k = 0; k <= N; k++) {
      const w = W(k / N), x = pts[k][0] + nrm[k][0] * w * 0.62, y = pts[k][1] + nrm[k][1] * w * 0.62;
      k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.strokeStyle = "rgba(176,214,236,.26)"; ctx.lineWidth = Math.max(0.8, 1.3 * sc); ctx.stroke();
    // smooth glossy swelling highlight over swallowing lumps (soft radial glow, no hard ring)
    for (const b of (kb.bulges || [])) {
      if (b.arm !== i || b.t < 0.04 || b.t > 0.97) continue;
      const k = Math.round(b.t * N), w = W(b.t);
      const hg = ctx.createRadialGradient(pts[k][0], pts[k][1], 0, pts[k][0], pts[k][1], w * 1.05);
      hg.addColorStop(0, "rgba(150,220,235," + (0.30 * Math.min(1, b.life * 2)).toFixed(3) + ")");
      hg.addColorStop(1, "rgba(150,220,235,0)");
      ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(pts[k][0], pts[k][1], w * 1.05, 0, Math.PI * 2); ctx.fill();
    }
    for (let k = 4; k < N - 2; k += 3) {
      const t = k / N, w = W(t), rr = Math.max(0.9, w * 0.46);
      const slope = (pts[Math.min(N, k + 1)][1] - pts[k - 1][1]) / ((pts[Math.min(N, k + 1)][0] - pts[k - 1][0]) || 1);
      const shift = Math.max(-0.18, Math.min(0.18, slope * 0.25));
      const cx = pts[k][0] - nrm[k][0] * w * (0.28 + shift), cy = pts[k][1] - nrm[k][1] * w * (0.28 + shift);
      const ang = Math.atan2(pts[Math.min(N, k + 1)][1] - pts[k - 1][1], pts[Math.min(N, k + 1)][0] - pts[k - 1][0]);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
      const cg = ctx.createRadialGradient(-rr * 0.25, -rr * 0.25, rr * 0.1, 0, 0, rr * 1.1);
      cg.addColorStop(0, "rgba(92,112,136,.42)"); cg.addColorStop(0.55, "rgba(40,52,68,.45)"); cg.addColorStop(1, "rgba(10,15,22,.2)");
      ctx.beginPath(); ctx.ellipse(0, 0, rr * 1.2, rr * 0.82, 0, 0, Math.PI * 2);
      ctx.fillStyle = cg; ctx.fill();
      ctx.strokeStyle = "rgba(150,176,200,.20)"; ctx.lineWidth = 0.7; ctx.stroke();
      ctx.restore();
    }
    if (gripR > 0) {
      ctx.beginPath(); ctx.arc(x3, y3, gripR, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(56,189,248,0.75)"; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(x3, y3, gripR + 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(56,189,248,0.2)"; ctx.lineWidth = 2.5; ctx.stroke();
    }
    ctx.restore();
    (kb.tipLog = kb.tipLog || [])[i] = [pts[N][0], pts[N][1]];
  }

  function kbPnlGripCanvas() {
    const stage = $("#kbot");
    let cv = $("#kb-pnl-grip");
    if (!cv) {
      cv = document.createElement("canvas");
      cv.id = "kb-pnl-grip"; cv.className = "kb-cv kb-pnl-grip";
      cv.setAttribute("aria-hidden", "true");
      stage.appendChild(cv);
    }
    return cv.getContext("2d");
  }

  function kbDraw(sec) {
    const bg = kb.bgCtx, fg = kb.fgCtx; if (!bg || !fg) return;
    const gripCanvas = $("#kb-pnl-grip");
    if (gripCanvas || kb.pnlVisit) {
      const gc = kbPnlGripCanvas(), cv = gc.canvas;
      if (cv.width !== Math.round(kb.w * kb.dpr) || cv.height !== Math.round(kb.h * kb.dpr)) {
        cv.width = Math.round(kb.w * kb.dpr); cv.height = Math.round(kb.h * kb.dpr);
      }
      if (gc.restoreState) { gc.restore(); gc.restoreState = false; }
      gc.setTransform(kb.dpr, 0, 0, kb.dpr, 0, 0);
      gc.clearRect(0, 0, kb.w, kb.h);
      if (kb.pnlVisit) {
        const p = kb.pnlVisit.p;
        gc.save(); gc.beginPath(); gc.rect(0, 0, kb.w, kb.h);
        // Arms grip only the frame; the plaque's text remains uncovered.
        gc.rect(p.l + 9, p.t + 7, Math.max(0, p.w - 18), Math.max(0, p.h - 12));
        gc.clip("evenodd");
        gc.restoreState = true;
      }
    }
    const w = kb.w, h = kb.h, dpr = kb.dpr;
    bg.setTransform(dpr, 0, 0, dpr, 0, 0); bg.clearRect(0, 0, w, h);
    fg.setTransform(dpr, 0, 0, dpr, 0, 0); fg.clearRect(0, 0, w, h);

    const mob = w < 520;
    const hubX = w * 0.5 + kb.swX, hubY = (mob ? 44 : 52) + kb.swY; // roots tucked behind the sphere
    const drag = Math.max(-40, Math.min(40, -kb.vx * 0.18));

    // bulges advance
    kb.bulges = kb.bulges || [];
    if (kb.nextBulgeT == null) kb.nextBulgeT = sec + 0.6;
    if (sec > kb.nextBulgeT) {
      kb.nextBulgeT = sec + 0.4 + Math.random() * 0.5;
      const arm = Math.floor(Math.random() * 8);
      kb.bulges.push({ arm, t: arm === kb.armIdx && kb.cur ? 0.06 : 0.94, dir: arm === kb.armIdx && kb.cur ? 1 : -1, amp: 0.55 + Math.random() * 0.35, life: 1 });
    }
    const dts = Math.min(0.05, kb.lastDrawSec ? sec - kb.lastDrawSec : 0.016); kb.lastDrawSec = sec;
    kb.bulges = kb.bulges.filter((b) => { b.t += dts * 0.55 * b.dir; if (b.t <= -0.05 || b.t >= 1.05) b.life -= dts * 3; return b.life > 0; });

    if (kb.cur && (kb.phase === "REACH" || kb.phase === "GRAB" || kb.phase === "LIFT" || kb.phase === "RETURN" || kb.phase === "PLACE")) {
      const gx = kb.sx, gy = h - 1, gr = fg.createRadialGradient(gx, gy, 0, gx, gy, 34);
      gr.addColorStop(0, "rgba(56,189,248,0.55)"); gr.addColorStop(1, "rgba(56,189,248,0)");
      fg.save(); fg.fillStyle = gr; fg.beginPath(); fg.ellipse(gx, gy, 34, 10, 0, 0, Math.PI * 2); fg.fill();
      fg.fillStyle = "rgba(125,211,252,0.9)"; fg.fillRect(gx - 16, gy - 1, 32, 2); fg.restore();
    }

    // Octo-Deck-like radial spread: arms leave the head sideways/down and curl to rest tips
    const anchors = [
      { ang: 196, len: 0.40, tx: w * 0.06, ty: h * 0.40, side: -1, ph: 0.0 },
      { ang: 166, len: 0.36, tx: w * 0.20, ty: h * 0.66, side: -1, ph: 1.1 },
      { ang: 140, len: 0.34, tx: w * 0.31, ty: h * 0.84, side: -1, ph: 2.3 },
      { ang: 112, len: 0.32, tx: w * 0.42, ty: h * 0.80, side: -1, ph: 3.1 },
      { ang: 68,  len: 0.32, tx: w * 0.58, ty: mob ? h * 0.50 : h * 0.62, side:  1, ph: 4.0 },
      { ang: 40,  len: 0.34, tx: w * 0.69, ty: h * 0.84, side:  1, ph: 4.9 },
      { ang: 14,  len: 0.36, tx: w * 0.80, ty: h * 0.66, side:  1, ph: 5.7 },
      { ang: -16, len: 0.40, tx: w * 0.94, ty: h * 0.40, side:  1, ph: 0.6 },
    ];

    const dur = KB_DUR[kb.phase] || 500;
    const u = Math.min(1, kb.phaseT / dur);
    const activePhase = kb.cur && kb.phase !== "IDLE";
    const hr = (mob ? 74 : 88) * 0.47;
    const breath = kb.breath || 0;

    const life = window.OctoLife && window.OctoLife.ready && window.OctoLife.ready() ? window.OctoLife : null;
    const angles = life ? life.armAngles("shift", hubX, hubY, mob ? 74 : 88, w) : null;
    if (life && activePhase && !life.freeArms("shift").includes(kb.armIdx)) kb.armIdx = kbArmFor(kb.cur, kb.sx);
    const replaced = life ? life.armPlan("shift", activePhase ? kb.armIdx : -1) : null;
    if (life && activePhase && replaced[kb.armIdx]) {
      const free = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => !replaced[k]);
      if (free.length) kb.armIdx = free[0];
    }
    let drawnArms = 0;
    if (life && life.reachBegin) life.reachBegin("shift", bg.canvas, w, h);

    for (let i = 0; i < 8; i++) {
      const a = anchors[i];
      const ar = (angles ? angles[i] : a.ang) * Math.PI / 180;
      const x0 = hubX + Math.cos(ar) * hr * 0.55, y0 = hubY + Math.sin(ar) * hr * 0.55;
      const m = life ? life.armMotion("shift", i) : null;
      let idleX = a.tx + kb.swX * 0.55 + drag * (0.6 + Math.abs(Math.cos(ar))) + Math.sin(sec * 1.4 + a.ph) * 7;
      let idleY = a.ty + Math.cos(sec * 1.2 + a.ph) * 6;
      idleX += (hubX - idleX) * breath * 0.25; idleY += (hubY - idleY) * breath * 0.25;
      if (m) {
        const dx0 = Math.cos(ar), dy0 = Math.sin(ar), pad = 16;
        let edge = mob ? 235 : 480;
        if (dx0 > .001) edge = Math.min(edge, (w - pad - hubX) / dx0);
        else if (dx0 < -.001) edge = Math.min(edge, (pad - hubX) / dx0);
        if (dy0 > .001) edge = Math.min(edge, (h - pad - hubY) / dy0);
        else if (dy0 < -.001) edge = Math.min(edge, (pad - hubY) / dy0);
        edge = Math.max(hr * 1.5, edge);
        const reach = edge * Math.min(.97, (.32 + .47 * m.reach) * (1 - breath * .12));
        const sway = m.sway * (mob ? 10 : 17);
        idleX = Math.max(10, Math.min(w - 10, hubX + dx0 * reach - dy0 * sway));
        idleY = Math.max(10, Math.min(h - 10, hubY + dy0 * reach + dx0 * sway));
      }
      const isAct = activePhase && i === kb.armIdx;

      let tx = idleX, ty = idleY, gripR = 0;
      if (isAct) {
        if (kb.phase === "REACH") {
          const e = kbEaseBack(u);
          tx = kbLerp(idleX, kb.sx, e); ty = kbLerp(idleY, kb.sy, e);
          kb.tipX = tx; kb.tipY = ty;
        } else if (kb.phase === "GRAB") {
          tx = kb.sx; ty = kb.sy; gripR = 14 + Math.sin(u * Math.PI) * 3;
        } else if (kb.phase === "LIFT") {
          tx = kb.tipX; ty = kb.tipY; gripR = kbLerp(14, mob ? 20 : 22, kbEaseOut(u));
        } else if (kb.phase === "HOLD") {
          tx = kb.tipX; ty = kb.tipY; gripR = (mob ? 20.5 : 22.5) + Math.sin(sec * 4) * 1.2;
        } else if (kb.phase === "RETURN") {
          tx = kb.tipX; ty = kb.tipY; gripR = kbLerp(mob ? 20 : 22, 14, kbEase(u));
        } else if (kb.phase === "PLACE") {
          tx = kb.sx; ty = kb.sy; gripR = 14 * (1 - u);
        } else if (kb.phase === "RETRACT") {
          const e = kbEase(u);
          tx = kbLerp(kb.sx, idleX, e); ty = kbLerp(kb.sy, idleY, e);
        }
      }

      if (life && life.reachTarget) {
        const outside = life.reachTarget("shift", i, tx, ty, hubX, hubY, !!(isAct || (replaced && replaced[i])));
        if (outside) { tx = outside[0]; ty = outside[1]; }
      }
      const dx = tx - x0, dy = ty - y0, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const bow1 = a.side * (isAct ? 30 : m ? (mob ? 15 : 23) + (mob ? 17 : 25) * m.curl : 40);
      const bow2 = -a.side * (isAct ? 14 : m ? (mob ? 9 : 14) + (mob ? 15 : 22) * m.curl : 26);
      const c1x = x0 + ux * len * 0.32 + nx * bow1;
      const c1y = y0 + uy * len * 0.32 + ny * bow1 + (isAct ? 10 : 6);
      const c2x = x0 + ux * len * 0.72 + nx * bow2;
      const c2y = y0 + uy * len * 0.72 + ny * bow2;

      let ctx = isAct ? fg : bg;
      let ax0 = x0, ay0 = y0, ac1x = c1x, ac1y = c1y, ac2x = c2x, ac2y = c2y, atx = tx, aty = ty;
      const visitArm = kb.pnlVisit && life && life.pnlArm && !(replaced && replaced[i]) && !isAct
        ? life.pnlArm(i, hubX, hubY, replaced) : null;
      let visitDraw = false;
      if (visitArm && visitArm.weight > 0) {
        const q = visitArm.weight;
        if (visitArm.root) { ax0 = kbLerp(ax0, visitArm.root[0], q); ay0 = kbLerp(ay0, visitArm.root[1], q); }
        ac1x = kbLerp(ac1x, visitArm.c1[0], q); ac1y = kbLerp(ac1y, visitArm.c1[1], q);
        ac2x = kbLerp(ac2x, visitArm.c2[0], q); ac2y = kbLerp(ac2y, visitArm.c2[1], q);
        atx = kbLerp(atx, visitArm.end[0], q); aty = kbLerp(aty, visitArm.end[1], q);
        if (visitArm.kind === "grip" && q > .02) {
          ctx = kbPnlGripCanvas();
          visitDraw = true;
        }
      }
      if (!replaced || !replaced[i]) {
        const drawSec = m ? (lifeReduced() ? 0 : m.wave) : sec;
        const drawMotion = visitDraw && m ? Object.assign({}, m, { calm: visitArm.weight }) : m;
        const chartCheck = life && life.chartReach ? life.chartReach("shift", i) : null;
        if (chartCheck) {
          const cm = m ? Object.assign({}, m, { curl: .04, calm: .65 * chartCheck.amount }) : m;
          const wx = Math.sin(Math.PI * chartCheck.amount) * Math.sin(chartCheck.t * 5) * 8;
          ac1x += wx; ac2x -= wx * .5;
          kbDrawArm(ctx, ax0, ay0, ac1x, ac1y, ac2x, ac2y, atx, aty, null, true, drawSec, 0, i, cm);
          life.reachOutside("shift", i, out => kbDrawArm(out, x0, y0, c1x, c1y, c2x, c2y, tx, ty, null, true, drawSec, 0, i, cm));
          drawnArms++;
          continue;
        }
        kbDrawArm(ctx, ax0, ay0, ac1x, ac1y, ac2x, ac2y, atx, aty, null, isAct, drawSec, gripR, i, drawMotion);
        if (life && life.reachOutside) life.reachOutside("shift", i, out =>
          kbDrawArm(out, x0, y0, c1x, c1y, c2x, c2y, tx, ty, null, isAct, drawSec, gripR, i, m));
        drawnArms++;
      }
    }
    window.__kbArms = { canvas: drawnArms, replaced: replaced ? replaced.filter(Boolean).length : 0 };
    window.__kbMotion = { tips: (kb.tipLog || []).map((t) => t ? [Math.round(t[0]), Math.round(t[1])] : null), bulges: kb.bulges.length, breath: +(kb.breath || 0).toFixed(2), strain: +(kb.strain || 0).toFixed(2), swY: +kb.swY.toFixed(1), lookX: +kb.lookX.toFixed(2), lookY: +kb.lookY.toFixed(2), phase: kb.phase };
  }

  function kbAv(it) {
    return '<span class="kb-av m-' + it.mood + '">' + esc(it.name.slice(0, 1)) + "</span>";
  }
  function kbFocusRow() {
    const tb = $("#sb"); if (!tb) return;
    for (const r of tb.querySelectorAll("tr.kb-row-focus")) r.classList.remove("kb-row-focus", "m-win", "m-open", "m-loss");
    if (!kb.cur || kb.focusOff || kb.phase === "IDLE" || kb.phase === "PLACE" || kb.phase === "RETRACT") return;
    const r = tb.querySelector('tr[data-agent="' + CSS.escape(kb.cur.agent) + '"]');
    if (r) r.classList.add("kb-row-focus", "m-" + kb.cur.mood);
  }
  function kbAgentMood(status, text) {
    const s = String(status || "").toLowerCase(), t = String(text || "").toLowerCase();
    if (/block|stop|error|halt|paus|kill|^off/.test(s) || /\b(error|stopped|halted)\b/.test(t)) return "loss";
    if (/execut|manag|guard|enter|hold/.test(s)) return "win";
    return "open";
  }
  const KB_JUNK = new Set(["guard", "top", "liq", "us", "kein", "keine", "no", "price", "all", "news", "makro", "info"]);
  function kbWatchCoin(agent, text) {
    const m = String(text || "").match(/^\s*([A-Za-z0-9]{2,14})\s*:\s*(.*)$/);
    if (!m || KB_JUNK.has(m[1].toLowerCase())) return null;
    const sym = m[1];
    const market = agent === "aktienperp" || agent === "hip3new" ? "xyz:" + sym : sym;
    return { coin: sym, market, detail: m[2] };
  }

  // GB-154: shuffle coins inside each strategy, then deal strategies round-robin so neighbours differ
  function kbInterleave(list) {
    const by = new Map();
    list.forEach((x) => { const a = by.get(x.agent) || []; a.push(x); by.set(x.agent, a); });
    const groups = [...by.values()].map((g) => { for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = g[i]; g[i] = g[j]; g[j] = t; } return g; });
    for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = groups[i]; groups[i] = groups[j]; groups[j] = t; }
    const out = []; let left = list.length;
    while (left > 0) { for (const g of groups) { const x = g.shift(); if (x) { out.push(x); left--; } } }
    return out;
  }
  const kbUsdK = (v) => { const n = Number(v); if (!isFinite(n) || n <= 0) return "–"; return "$" + (n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : n.toFixed(0)); };
  // GB-154: full watchlists of all active strategies
  function kbWatchItems(d, pos) {
    const avs = {}; (d.agent_view || []).forEach((a) => { avs[a.agent] = a; });
    const SKIP = new Set(["off", "blocked", "off shift"]);
    const active = (ag) => { if (Array.isArray(d.agents) && !agentOn(d, ag)) return false; const a = avs[ag]; if (!a) return false; const stt = String(a.status || "").toLowerCase(); if (SKIP.has(stt)) return false; if (stt === "idle" && /wochenende|weekend|session|pause|außerhalb/i.test(String(a.text || ""))) return false; return true; };
    const nm = (ag) => AG_NAME[ag] || String(ag || "").toUpperCase();
    const openOf = (ag) => new Set((pos || []).filter((p) => p.agent === ag).map((p) => p.market));
    const avCoin = (ag) => { const a = avs[ag]; const w = a ? kbWatchCoin(ag, a.text) : null; return w; };
    const mk = (ag, market, coin, text, extra) => Object.assign({ key: "wl:" + ag + ":" + market, agent: ag, name: nm(ag), mood: "open", label: "WATCHING", coin, market, text, pnl: 0, trades: 0 }, extra || {});
    const out = [];
    ((d.hl_scan || {}).coins || []).forEach((c, i) => {
      const ags = (c.agents || []).filter((a) => agentOn(d, a));
      if (!ags.length) return;
      const ag = ags[i % ags.length];
      const live = markOf(c.coin), price = live != null && Number(live) > 0 ? Number(live) : c.price;
      const sq = c.squeeze ? (c.squeeze.firing ? "Squeeze löst sich" : c.squeeze.squeeze_now ? "Squeeze aktiv" : "kein Squeeze") : "";
      const dist = price && c.chan_hi != null ? " · bis Ausbruch ↑ " + ((c.chan_hi / price - 1) * 100).toFixed(2) + "%" : "";
      out.push(mk(ag, c.coin, c.coin, "wird geprüft · " + px(price) + (sq ? " · " + sq : "") + dist, { hlScan: true, label: "WIRD GEPRÜFT" }));
    });
    // core perp agents: each watched perp once, dealt round-robin across the active core agents
    const core = ["trend", "range", "funding", "flush"].filter(active);
    if (core.length) {
      const perps = Object.keys(((d.watch || {}).perps) || {});
      const openAny = new Set((pos || []).map((p) => p.market));
      const own = {}; core.forEach((ag) => { const w = avCoin(ag); if (w) own[ag] = w; });
      const used = new Set();
      perps.filter((m) => !openAny.has(m)).forEach((m, i) => {
        let ag = core[i % core.length];
        const owner = core.find((c) => own[c] && own[c].market === m && !used.has(c));
        if (owner) ag = owner;
        let text;
        if (own[ag] && own[ag].market === m) text = own[ag].detail;
        else {
          const rg = ((d.regimes || {})[m] || {}).regime; const fu = (d.funding || {})[m];
          text = (rg ? rg : "Regime –") + (fu != null && isFinite(Number(fu)) ? " · Funding " + (Number(fu) >= 0 ? "+" : "") + Number(fu).toFixed(4) + "%/h" : "");
        }
        out.push(mk(ag, m, m, text));
      });
    }
    const listW = (ag, arr, fn) => { if (!active(ag)) return; const op = openOf(ag); (arr || []).forEach((w) => { const it = fn(w); if (it && !op.has(it.market)) out.push(it); }); };
    listW("memeperp", (d.memeperp || {}).watch, (w) => { if (!w || !w.coin) return null; const av = avCoin("memeperp");
      return mk("memeperp", w.coin, w.coin, av && av.market === w.coin ? av.detail : "OI " + kbUsdK(w.oi_usd) + (w.vol ? " · 24h-Vol " + kbUsdK(w.vol) : "")); });
    listW("aktienperp", (d.aktienperp || {}).watch, (w) => { if (!w || !(w.coin || w.sym)) return null; const m = w.coin || "xyz:" + w.sym, c = w.sym || String(m).replace(/^xyz:/, ""); const av = avCoin("aktienperp");
      return mk("aktienperp", m, c, av && av.market === m ? av.detail : "OI " + kbUsdK(w.oi_usd) + (w.lev ? " · " + w.lev + "x" : "")); });
    listW("hip3new", (d.hip3new || {}).watch, (w) => { if (!w || !(w.coin || w.sym)) return null; const m = w.coin || "xyz:" + w.sym, c = w.sym || String(m).replace(/^xyz:/, ""); const av = avCoin("hip3new");
      return mk("hip3new", m, c, av && av.market === m ? av.detail : "24h-Vol " + kbUsdK(w.vol) + (w.max_lev ? " · max " + w.max_lev + "x" : "")); });
    if (active("memessniff")) {
      const top = ((d.memessniff || {}).top) || []; const have = new Set();
      top.forEach((w) => { if (!w || !w.symbol) return; have.add(String(w.symbol).toLowerCase());
        out.push(mk("memessniff", w.symbol, w.symbol, (w.posts_1h || 0) + "p · MC " + kbUsdK(w.mc) + (w.vol1 ? " · 1h-Vol " + kbUsdK(w.vol1) : ""), { meme: Object.assign({ kind: "meme", market: w.symbol }, w) })); });
      const av = avCoin("memessniff");
      if (av && !have.has(av.coin.toLowerCase())) out.push(mk("memessniff", av.coin, av.coin, av.detail, { meme: { kind: "meme", market: av.coin } }));
    }
    return out;
  }
  function renderKraken(d, pos, st, s0) {
    const el = $("#kbot"); if (!el) return;
    if (!kb.inited) kbBuild(el);
    const dayPanel = $("#dayv");
    if (dayPanel && dayPanel.parentNode !== el) el.appendChild(dayPanel);
    let items = kbWatchItems(d, pos);
    // GB-186 v131: with the trend universe active, the octopus only lifts markets trend watches now
    const tuCoins = d.hl_scan && d.hl_scan.universe && Array.isArray(d.hl_scan.coins) ? new Set(d.hl_scan.coins.map((c) => c.coin)) : null;
    if (tuCoins && tuCoins.size && Array.isArray(d.agents) && d.agents.indexOf("trend") >= 0) {
      const scanBy = new Map(d.hl_scan.coins.map((c) => [c.coin, c]));
      const seenM = new Set();
      items = items.filter((it) => { if (!it.market || !tuCoins.has(it.market) || seenM.has(it.market)) return false; seenM.add(it.market); return true; }).map((it) => {
        const c = scanBy.get(it.market), why = String((c && c.trend_reason) || "").replace(/^[^:]+:\s*/, "");
        return why ? Object.assign({}, it, { text: kbTrendShort(why, c.trend_regime) }) : it;
      });
    }
    // pre-execution: fresh rule-approved setups (signals verdict "go", not stale) whose market is not open yet
    const fmtP = (v) => { const n = Number(v); return !isFinite(n) ? "–" : n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(3) : n.toPrecision(3); };
    const seenSig = new Set();
    const near = (d.signals || []).filter((s) => s && agentOn(d, s.agent) && s.verdict === "go" && !s.stale && !(pos || []).some((p) => p.market === s.market)).filter((s) => {
      const k = s.agent + ":" + s.market; if (seenSig.has(k)) return false; seenSig.add(k); return true;
    }).map((s) => ({
      key: "sig:" + s.agent + ":" + s.market, agent: s.agent, name: AG_NAME[s.agent] || String(s.agent || "").toUpperCase(),
      mood: "near", near: true, label: "KURZ VOR ENTRY", coin: String(s.market || "").replace(/^xyz:/, ""), market: s.market,
      text: String(s.side || "").toUpperCase() + " · Entry " + fmtP(s.entry) + " · Stop " + fmtP(s.stop) + (s.tp1 ? " · TP1 " + fmtP(s.tp1) : ""), pnl: 0, trades: 0,
    }));
    items = near.concat(items);
    kb.data.win = []; kb.data.loss = [];
    kb.data.open = items;
    kb.nearKeys = near.map((x) => x.key);
    el.dataset.watch = items.map((x) => (x.near ? "NEAR " : "") + x.agent + ":" + (x.coin || "-")).join(",");
    if (kb.cur) {
      const fresh = items.find((x) => x.key === kb.cur.key);
      if (fresh) { Object.assign(kb.cur, fresh); if (kb.phase === "HOLD") kbUpdateReadout(true); }
    }
    kbRebuildQueue();
    kbFocusRow();
    kbRenderHot(d);
    renderMainScan(d);
  }

  // GB-186 v131: hot trend markets (close to a trade) float as bubbles around the Shift-board octopus.
  // Hot = trend regime, EMA20/EMA50 aligned, and only waiting for the pullback close or blocked by the
  // BTC filter / 4h confirmation / volume / RSI / OI check. "not routed" (QUIET/RANGE) and EMA mismatch are not hot.
  function kbHotList(d) {
    const cs = ((d && d.hl_scan) || {}).coins || [];
    const out = [];
    cs.forEach((c) => {
      if (!c || !c.coin) return;
      const why = String(c.trend_reason || "").replace(/^[^:]+:\s*/, "");
      const reg = String(c.trend_regime || "");
      if (!why || !/^TREND/.test(reg)) return;
      const side = reg === "TREND_DOWN" ? "short" : "long";
      let rank = -1, label = "";
      if (/^candidate\b/i.test(why)) { rank = 0; label = "Signal " + side.toUpperCase(); }
      else if (/^vol\s/i.test(why)) { rank = 1; label = "Volumen fehlt"; }
      else if (/^RSI/i.test(why)) { rank = 1; label = why.slice(0, 12); }
      else if (/^OI/i.test(why)) { rank = 1; label = "OI fällt"; }
      else if (/^no pullback close/i.test(why)) { rank = 2; label = "wartet auf Rücksetzer"; }
      else if (/BTC < 1h EMA50/i.test(why)) { rank = 3; label = "BTC-Filter"; }
      else if (/^4h trend mismatch/i.test(why)) { rank = 4; label = "4h passt nicht"; }
      else if (/^EMA gap/i.test(why)) { rank = 4; label = "Trend zu schwach"; }
      if (rank < 0) return;
      out.push({ coin: c.coin, sym: String(c.coin).split(":").pop(), side, rank, label, why });
    });
    out.sort((a, b) => a.rank - b.rank || a.sym.localeCompare(b.sym));
    return out;
  }
  function kbTrendShort(why, reg) {
    let m = why.match(/^candidate\s+(\w+)/i);
    if (m) return "im Trend · Signal " + m[1].toUpperCase();
    if (/^not routed/i.test(why)) { const rg = (why.match(/regime\s+(\w+)/i) || [])[1]; return "nicht geroutet" + (rg ? " (" + rg + ")" : ""); }
    if (/BTC < 1h EMA50/i.test(why)) return "BTC-Filter (kein Long)";
    if (/^no pullback close/i.test(why)) return "im Trend · wartet auf Rücksetzer";
    if (/^EMA20/i.test(why)) return "im Trend · EMA20/50 gegen Richtung";
    if (/^4h trend mismatch/i.test(why)) return "im Trend · 4h passt nicht";
    if (/^EMA gap/i.test(why)) return "im Trend · Trend zu schwach";
    if (/wochenende|weekend|geschlossen|closed|session/i.test(why)) return "Markt zu (Wochenende)";
    return why.replace(/\s*\(.*\)\s*$/, "").slice(0, 32);
  }
  function kbRenderHot(d) {
    const box = $("#kb-hot"), stage = $("#kbot");
    if (!box || !stage) return;
    kb.hotData = d;
    if (!d || !d.hl_scan || !Array.isArray(d.agents) || d.agents.indexOf("trend") < 0) { if (box.innerHTML) box.innerHTML = ""; return; }
    const W = stage.clientWidth || kb.w || 600, H = stage.clientHeight || 200;
    const mob = W < 520;
    const cap = mob ? 4 : 8;
    const list = kbHotList(d).slice(0, cap);
    const html = list.map((h, i) => {
      const left = i % 2 === 0, k = Math.floor(i / 2);
      const rows = Math.ceil(list.length / 2);
      const top = rows <= 1 ? (mob ? 30 : 36) : (mob ? 8 : 12) + k * ((H - (mob ? 50 : 60)) / Math.max(1, rows - 1));
      const pos = left ? "left:" + (mob ? 6 : 14) + "px;" : "right:" + (mob ? 6 : 18) + "px;";
      return '<div class="kb-hotb ' + h.side + (h.rank === 0 ? " sig" : "") + '" data-hot="' + esc(h.coin) + '" title="' + esc(h.sym + " " + h.side.toUpperCase() + " · " + h.why) + '" style="' + pos + "top:" + Math.round(top) + 'px;animation-delay:' + (i * 0.45).toFixed(2) + 's">' +
        '<span class="kb-hot-top">' + coin(h.coin, true, null) + '<b>' + esc(h.sym) + '</b><i>' + (h.side === "long" ? "▲" : "▼") + '</i></span>' +
        '<span class="kb-hot-st">' + esc(h.label) + '</span></div>';
    }).join("");
    if (box.__h !== html) { box.innerHTML = html; box.__h = html; }
    box.dataset.n = String(list.length);
  }

  function renderMainScan(d) {
    const el = $("#kbScanFeed"); if (!el || !d.hl_scan) return;
    const cs = d.hl_scan.coins || [];
    const html = '<div class="kb-scan-hd"><b><i></i>Krake prüft ' + cs.length + ' Coins</b><span class="mut num">' +
      (d.hl_scan.agents || []).filter((a) => agentOn(d, a)).map((a) => esc(AG_NAME[a] || a)).join(" + ") + '</span></div>' +
      '<div class="kb-scan-grid">' + cs.map((c) => {
        const live = markOf(c.coin), price = live != null && Number(live) > 0 ? Number(live) : c.price;
        const ch = c.squeeze || c.donchian || {};
        const dist = (v) => price && v != null ? ((v / price - 1) * 100 >= 0 ? "+" : "") + ((v / price - 1) * 100).toFixed(2) + "%" : "–";
        const status = c.squeeze ? (c.squeeze.firing ? "Squeeze löst sich" : c.squeeze.squeeze_now ? "Squeeze aktiv" : "kein Squeeze") : "Donchian 1d";
        return '<button type="button" class="kb-scan-coin" data-scan-coin="' + esc(c.coin) + '"><span><b>' + esc(c.coin) + '</b><b class="num">' + esc(px(price)) + '</b></span>' +
          '<small>' + esc(status) + '</small><small class="num">' + esc(ch.timeframe || "") + ' ↑ ' + dist(ch.chan_hi) + ' · ↓ ' + dist(ch.chan_lo) + '</small>' +
          '<small>Check ' + (c.last_check ? esc(hm(c.last_check)) : "–") + '</small></button>';
      }).join("") + '</div>';
    setHTML(el, html);
    el.onclick = (e) => {
      const b = e.target.closest("[data-scan-coin]"); if (!b) return;
      const it = kb.data.open.find((x) => x.hlScan && x.coin === b.dataset.scanCoin);
      if (it) {
        kb.prioKey = it.key;
        if (kb.phase === "HOLD") { kb.phase = "RETURN"; kb.phaseT = 0; }
        else if (kb.phase === "IDLE") { kb.phaseT = KB_DUR.IDLE; }
      }
    };
  }



  // ---------------------------------------------------------------- GB-120: daily session view (00:00 Berlin)
  let dayRing = null;
  const RING_C = 2 * Math.PI * 30;
  function renderDay(d, st, s0, s1, now) {
    const el = $("#dayv"); if (!el) return;
    const r = d.risk || {}, span = Math.max(1, s1 - s0);
    const pnl = Number(r.session_pnl || 0), wins = st.filter((c) => c.pnl_usd > 0).length;
    const lim = Number(r.session_stop_usd || 0), usedUsd = Math.max(0, -pnl), used = lim > 0 ? Math.min(1, usedUsd / lim) : 0;
    const pct = lim > 0 && r.session_start_cash ? lim / r.session_start_cash * 100 : null;
    const xp = (ts) => Math.max(0, Math.min(100, (ts - s0) / span * 100));
    const closed = st.map((c) => ({ ts: c.closed_at, market: c.market, kind: c.kind, pnl: c.pnl_usd, side: c.side, open: false, o: c }));
    const opens = (d.positions || []).filter((p) => p.opened_at >= s0 && String(p.mode || "").toUpperCase() === String(d.mode || "PAPER").toUpperCase()).map((p) => ({ ts: p.opened_at, market: p.market, kind: p.kind, pnl: p.pnl_usd, side: p.side, open: true, o: p }));
    const items = closed.concat(opens).sort((a, b) => a.ts - b.ts);
    // spread overlapping logos into lanes
    const laneLast = [];
    // GB-121: lanes alternate on the axis (0), above (-1, -2..) and below (+1, +2..) so every icon stays centered on its time
    const laneOff = (l) => l === 0 ? 0 : (l % 2 ? -Math.ceil(l / 2) : l / 2);
    const dots = items.map((it) => {
      const x = xp(it.ts); let lane = laneLast.findIndex((lx) => x - lx >= 7); if (lane < 0) { lane = laneLast.length; } laneLast[lane] = x;
      const off = laneOff(lane);
      const k = it.open ? "o" : it.pnl > 0 ? "w" : "l";
      const title = `${dt(it.ts)} · ${it.market} ${it.side || ""} · ${it.open ? "offen " + susd(it.pnl) : susd(it.pnl)}`;
      return `<span class="ddot ${k}" style="left:${x.toFixed(2)}%;top:calc(50% + ${off * 26}px)" title="${esc(title)}">${off ? `<b class="stem" style="${off < 0 ? `top:10px;height:${-off * 26}px` : `bottom:10px;height:${off * 26}px`}"></b>` : ""}${coin(it.market, false, it.o)}<i></i></span>`;
    }).join("");
    const offs = laneLast.map((_, l) => laneOff(l));
    const up = Math.max(0, ...offs.map((o) => -o)), down = Math.max(0, ...offs);
    const lanes = Math.max(1, laneLast.length);
    const hours = [0, 6, 12, 18, 24].map((h) => `<span style="left:${h / 24 * 100}%" class="${h === 0 ? "s" : h === 24 ? "e" : ""}">${String(h).padStart(2, "0")}</span>`).join("");
    // GB-121: small legend under the timeline, only for result kinds that occur today; no trades today -> no timeline block
    const legend = [[items.some((it) => !it.open && it.pnl > 0), "w", "Gewinn"], [items.some((it) => !it.open && !(it.pnl > 0)), "l", "Verlust"], [items.some((it) => it.open), "o", "Offen"]]
      .filter((x) => x[0]).map((x) => `<span><i class="k ${x[1]}"></i>${x[2]}</span>`).join("");
    const day = d.schedule && d.schedule.mode === "24h";
    const html = `<div class="dvtop">` +
      `<div class="dvpnl"><div class="lbl">Tages-PnL</div><b class="num ${cls(pnl)}" id="daypnl">–</b><div class="mut num">${st.length} Trade${st.length === 1 ? "" : "s"} · <span class="pos">${wins}W</span>/<span class="neg">${st.length - wins}L</span> · offen <span class="${cls(r.open_pnl)}">${susd(r.open_pnl)}</span></div></div>` +
      `<div class="dvloss"><div class="lbl"><span>Tages-Verlustbudget${pct != null ? " (" + pct.toFixed(pct % 1 ? 1 : 0) + " %)" : ""}</span><b class="num ${used >= 0.8 ? "neg" : used >= 0.5 ? "org" : ""}">${Math.round(used * 100)} %</b></div>` +
      `<div class="lbar"><i id="dlossb" class="${used >= 0.8 ? "hot" : used >= 0.5 ? "warn" : ""}" style="width:${(used * 100).toFixed(1)}%"></i></div>` +
      `<div class="mut num">${usd(usedUsd)} von ${usd(lim)} verbraucht${r.stopped ? ' · <span class="org">Session-Stop aktiv</span>' : ""}</div></div></div>`;
    if (el.dataset.h !== html) {
      const first = el.dataset.h == null;
      setHTML(el, html); el.dataset.h = html;
      if (first) tw.daypnl = 0;
      tween($("#daypnl"), pnl, susd);
    }
    dayTick();
  }
  function dayTick() {
    const d = D(); if (!d || !$("#dayv")) return;
    const s0 = d.session_start_ts, s1 = d.session_end_ts, now = Date.now() / 1000, span = Math.max(1, s1 - s0);
    const frac = Math.max(0, Math.min(1, (now - s0) / span)), off = RING_C * (1 - frac);
    const ring = $("#dayring"); if (ring) { ring.style.strokeDashoffset = off.toFixed(2); dayRing = off; }
    if ($("#daypct")) $("#daypct").textContent = Math.round(frac * 100) + "%";
    const left = Math.max(0, s1 - now), hh = Math.floor(left / 3600), mm = Math.floor(left % 3600 / 60), ss = Math.floor(left % 60);
    if ($("#daycd")) $("#daycd").textContent = `${hh}h ${String(mm).padStart(2, "0")}m ${String(ss).padStart(2, "0")}s`;
    const n = $("#daynow"); if (n) n.style.left = (frac * 100).toFixed(2) + "%";
  }
  function renderBoard(d, pos, st, s0, s1, now) {
    const odEl = $("#octoDeck"), heroEl = document.querySelector(".sb-hero");
    const isOcto = tabSB === "octo";
    if (odEl) odEl.hidden = !isOcto;
    if (heroEl) heroEl.hidden = isOcto;
    if ($("#sb")) $("#sb").hidden = isOcto;
    // v122: coin scan list + "Krake prüft" header stay hidden; the octopus arms still lift and check the hl_scan coins
    if ($("#kbScanFeed")) { $("#kbScanFeed").hidden = true; if ($("#kbScanFeed").innerHTML) $("#kbScanFeed").innerHTML = ""; }
    if ($("#sbfoot")) $("#sbfoot").hidden = isOcto;
    if (window.OctoDeck && odEl) {
      if (isOcto) {
        window.OctoDeck.mount(odEl);
        window.OctoDeck.setActive(true);
        const _r = d.risk || {}, _op = pos.reduce((a, p) => a + (p.pnl_usd || 0), 0);
        const _req = _r.hyperliquid_cash != null ? Number(_r.hyperliquid_cash) : (viewMode === "LIVE" ? Number(_r.perps_cash || 0) : Number(_r.paper_perps_cash != null ? _r.paper_perps_cash : (_r.perps_cash || 0)));
        window.OctoDeck.update({ d, pos, st, closed: closedList(d), viewMode, realizedEq: _req, eqLive: _req + _op, openPnl: _op, r: _r, candles: lastCandles, spark, sel, watchItems: kbWatchItems(d, pos), coinImg, LOGOS, AG_NAME, markOf, ctxs });
        const av0 = activeAgents(d), ins0 = d.schedule && d.schedule.inside;
        $("#onshift").innerHTML = '<span class="dot" style="' + (ins0 ? "" : "background:#5a5f68;box-shadow:none") + '"></span>' + av0.filter((a) => a.enabled && a.status !== "off" && a.status !== "off shift").length + " on shift";
        return;
      } else {
        window.OctoDeck.setActive(false);
      }
    }
    renderKraken(d, pos, st, s0);
    renderDay(d, st, s0, s1, now);
    const tl = d.timeline || {}, av = activeAgents(d), inside = d.schedule.inside;
    const span = Math.max(1, s1 - s0), xp = (ts) => Math.max(0, Math.min(100, (ts - s0) / span * 100));
    const btcSpark = sparkSvg(spark.BTC || spark[perpsList()[0]]);
    $("#onshift").innerHTML = `<span class="dot" style="${inside ? "" : "background:#5a5f68;box-shadow:none"}"></span>${av.filter((a) => a.enabled && a.status !== "off" && a.status !== "off shift").length} on shift`;
    if (tabSB === "time") {
      const ss = (d.signals || []).filter((s) => agentOn(d, s.agent));
      setHTML($("#sb"), ss.length ? `<table><tr><th>Time</th><th>Agent</th><th>Setup</th><th>Entry · Stop · TP1</th><th>Verdict</th><th>Why</th></tr>${ss.map((s) => `<tr class="${s.stale ? "dim" : ""}">
        <td class="num">${dt(s.ts)}</td><td><b>${esc(AG_NAME[s.agent] || s.agent)}</b></td><td><span class="tag ${s.side}">${esc(s.side)}</span> ${coin(s.market, false, s)} ${esc(s.market)} <span class="tag ${esc(s.mode)}">${esc(s.mode)}</span></td>
        <td class="num">${px(s.entry)} · <span class="neg">${px(s.stop)}</span> · <span class="pos">${px(s.tp1)}</span></td><td><span class="tag ${s.verdict}">${s.verdict === "go" ? "taken" : s.verdict === "observe" ? "shadow" : "blocked"}</span> <span class="why">${esc(s.reason)}</span></td>
        <td class="why" style="white-space:normal;min-width:220px">${esc(s.why)}</td></tr>`).join("")}</table>` : `<div class="empty">Timesheet leer: noch kein Signal. Die Agents melden sich nur, wenn ihre Regeln ein Setup sehen.</div>`);
      $("#sbfoot").innerHTML = `<span>${(d.counts || {}).signals_24h || 0} signals in 24h · ${(d.counts || {}).go_24h || 0} taken</span><span></span>`; return;
    }
    if (tabSB === "pay") {
      const pr = {};
      (d.agents || Object.keys(d.payroll || {})).filter((k) => agentOn(d, k)).forEach((k) => {
        pr[k] = (d.payroll || {})[k] || { trades: 0, wins: 0, pnl: 0, r: 0, fees: 0 };
      });
      const ks = Object.keys(pr);
      setHTML($("#sb"), ks.length ? `<table><tr><th>Agent</th><th class="r">Trades</th><th class="r">W/L</th><th class="r">Win rate</th><th class="r">Avg R</th><th class="r">Fees</th><th class="r">Earned since start</th></tr>${ks.sort((a, b) => pr[b].pnl - pr[a].pnl).map((k) => { const a = pr[k];
        return `<tr><td><b>${esc(AG_NAME[k] || k)}</b></td><td class="r num">${a.trades}</td><td class="r num">${a.wins}/${a.trades - a.wins}</td><td class="r num">${a.trades ? Math.round(100 * a.wins / a.trades) + "%" : "–"}</td><td class="r num">${a.trades ? (a.r / a.trades).toFixed(2) + "R" : "–"}</td><td class="r num">${usd(a.fees)}</td><td class="r num ${cls(a.pnl)}">${susd(a.pnl)}</td></tr>`; }).join("")}</table>`
        : `<div class="empty">Payroll leer: noch kein geschlossener Trade seit dem Desk-Start${d.desk_start_ts ? " (" + dt(d.desk_start_ts) + ")" : ""}.</div>`);
      $("#sbfoot").innerHTML = `<span>since desk start</span><span></span>`; return;
    }
    const stepH = Math.max(2, Math.ceil(span / 3600 / 5)); const hours = []; for (let t = Math.ceil(s0 / 3600) * 3600; t < s1; t += 3600) { const hh = Number(new Date(t * 1000).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).slice(0, 2)); if (hh % stepH === 0) hours.push(t); }
    const head = `<tr><th>Trader</th><th class="hide-m">In</th><th>On shift</th><th class="hide-m" style="position:relative;min-width:170px">${hours.map((t) => `<span style="position:absolute;left:${xp(t)}%;transform:translateX(-30%)">${new Date(t * 1000).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).slice(0, 2)}</span>`).join("")}&nbsp;</th>
      <th class="hide-m">Market 2h</th><th class="r">Trades</th><th class="r hide-m">W/L</th><th class="r">Earned</th><th>Status</th></tr>`;
    const onShift = inside ? dur(now - s0) : "–";
    const nowMark = inside ? `<span class="now" style="left:${xp(now)}%"></span>` : "";
    const rows = [];
    const youSt = d.risk.killed ? ["out", "Killed"] : d.risk.stopped ? ["blocked", "Stopped (no new entries)"] : inside ? ["executing", `${d.mode} · ${String(d.level || "").replace(/ \(L\d\)/, "")}`] : ["out", "Clocked out"];
    rows.push(`<tr class="you"><td><span class="ag"><span class="av">o</span>You · olli81</span></td><td class="hide-m num">${hms(s0)}</td><td class="num">${onShift}</td>
      <td class="hide-m"><span class="mut">${d.schedule.mode === "24h" ? "24/7" : inside ? "Shift " + esc(d.schedule.start) + "–" + esc(d.schedule.end) : "Next shift " + esc(d.schedule.start)}</span></td><td class="hide-m">${btcSpark}</td>
      <td class="r num">${st.length}</td><td class="r num hide-m">${st.filter((c) => c.pnl_usd > 0).length}/${st.filter((c) => c.pnl_usd <= 0).length}</td><td class="r num ${cls(d.risk.session_pnl)}">${susd(d.risk.session_pnl)}</td><td><span class="st ${youSt[0]}">${esc(youSt[1])}</span></td></tr>`);
    let top = null;
    for (const a of av) {
      const t = tl[a.agent] || { trades: [], blocks: [] };
      const sesT = (t.trades || []).filter((x) => x.c && x.c >= s0), w = sesT.filter((x) => x.pnl > 0).length, earned = sesT.reduce((s, x) => s + (x.pnl || 0), 0);
      if (sesT.length && (!top || earned > top[1])) top = [a.agent, earned];
      const marks = (t.trades || []).filter((x) => x.o >= s0).map((x) => `<i class="${x.c ? (x.pnl > 0 ? "w" : "l") : "o"}" style="left:calc(${xp(x.o)}% - 3px)" title="${esc(dt(x.o))} ${x.c ? susd(x.pnl) : "open"}"></i>`).join("") +
        (t.blocks || []).filter((b) => b[0] >= s0).slice(0, 40).map((b) => `<b style="left:calc(${xp(b[0])}% - 3px)" title="${esc(hm(b[0]) + " " + b[1])}">×</b>`).join("");
      const mine = pos.find((p) => p.agent === a.agent);
      const stc = a.status === "off shift" ? "offshift" : a.status;
      const label = { watching: "Watching", analyzing: "Analyzing", executing: "Executing", blocked: "Blocked", idle: "Idle", off: "Off", "off shift": "Off shift" }[a.status] || a.status;
      rows.push(`<tr data-agent="${esc(a.agent)}" class="${a.status === "blocked" ? "hot" : mine ? "win" : ""}"><td><span class="ag"><span class="av">${esc((AG_NAME[a.agent] || a.agent).slice(0, 1))}</span>${esc(AG_NAME[a.agent] || a.agent)}</span></td>
        <td class="hide-m num">${a.enabled ? hms(s0) : "–"}</td><td class="num">${a.enabled ? onShift : "–"}</td><td class="hide-m"><div class="tl">${marks}${nowMark}</div></td>
        <td class="hide-m">${mine && mine.kind === "perp" ? sparkSvg(spark[mine.market]) : btcSpark}</td>
        <td class="r num">${sesT.length}</td><td class="r num hide-m">${w}/${sesT.length - w}</td><td class="r num ${cls(earned)}">${susd(earned)}</td>
        <td><span class="st ${stc}" title="${esc(a.text)}">${esc(label)}${a.text ? " · " + esc(a.text) : ""}</span></td></tr>`);
    }
    setHTML($("#sb"), `<table class="sb">${head}${rows.join("")}</table>` + mpWatchLine(d) + apWatchLine(d) + hnWatchLine(d) + msWatchLine(d) + ngLine(d));
    kbFocusRow();
    $("#sb").onclick = (e) => { const el = e.target.closest("[data-s]"); if (!el) return; sel = el.dataset.s; localStorage.setItem("desk_sel", sel); render(); loadCandles(true); };
    const blk = (d.signals || []).filter((s) => s.ts >= s0 && s.verdict === "skip" && agentOn(d, s.agent)).length;
    $("#sbfoot").innerHTML = `<span><b>${st.length}</b> trades · <b class="org">${blk}</b> blocked · <b>${d.risk.stopped || d.risk.halted ? 1 : 0}</b> stopped · <b>${pos.length}</b> open</span><span>${top ? `Top earner <b>${esc(AG_NAME[top[0]] || top[0])}</b> <span class="${cls(top[1])}">${susd(top[1])}</span>` : "Top earner: noch keiner"}</span>`;
  }

  function renderChartHead(d, pos) {
    const items = perpsList().map((m) => ({ k: m, label: m }));
    const seenM = new Set();
    pos.filter((p) => p.kind === "meme").forEach((p) => { seenM.add(p.mint); items.push({ k: p.mint, label: (p.agent === "memessniff" ? "🔍 " : "🐸 ") + p.market, meme: memeInfo(p.mint) || p }); });
    (agentOn(d, "memessniff") ? ((d.memessniff || {}).top || []) : []).filter((x) => x.mint && x.pair && !seenM.has(x.mint)).slice(0, 5).forEach((x) => { seenM.add(x.mint); items.push({ k: x.mint, label: "🔍 " + x.symbol, meme: memeInfo(x.mint) }); });
    (agentOn(d, "memessniff") ? closedList(d) : []).filter((c) => c.kind === "meme" && c.mint && c.pair && !seenM.has(c.mint)).slice(0, 4).forEach((c) => { seenM.add(c.mint); items.push({ k: c.mint, label: (c.agent === "memessniff" ? "🔍 " : "🐸 ") + c.market, meme: memeInfo(c.mint) }); });
    if (!items.find((i) => i.k === sel) && items.length) sel = items[0].k;
    $("#syms").innerHTML = items.map((i) => `<button class="btn ${i.k === sel ? "on" : ""}" data-s="${esc(i.k)}"><span class="sdm ${i.meme ? sdCls(i.meme.side) : openSide(i.k)}">${esc(i.label)}</span></button>`).join("");
    const it = items.find((i) => i.k === sel) || {}; const m = it.meme ? it.meme.market : sel; const c = ctxs[sel] || {};
    const p = pos.find((x) => (x.kind === "meme" ? x.mint : x.market) === sel);
    setHTML($("#symh"), `${coin(m, true, it.meme ? Object.assign({ kind: "meme" }, it.meme.pos || it.meme) : undefined)}<span class="sdm ${p ? sdCls(p.side) : ""}">${esc(m)}-USD</span>${it.meme ? "" : `<span class="lev">max ${esc(d.risk.max_lev)}x</span>`}`);
    const mk = it.meme ? it.meme.mark : markOf(sel);
    const bxp=$("#bxp b"); if (bxp && !bxp.id) bxp.id = "bxpb"; tween(bxp, mk, px); flash("#bxp", mk);
    const mv = it.meme && it.meme.vol1 ? it.meme.vol1 : c.vol;
    $("#bxv b").textContent = mv ? "$" + (mv >= 1e9 ? nf(mv / 1e9, 2) + "B" : mv >= 1e6 ? nf(mv / 1e6, 1) + "M" : nf(mv / 1e3, 0) + "k") : "–";
    const fu = (d.funding || {})[sel] != null ? d.funding[sel] : c.funding;
    $("#bxf b").textContent = it.meme && it.meme.mc ? "MC $" + (it.meme.mc >= 1e6 ? nf(it.meme.mc / 1e6, 1) + "M" : nf(it.meme.mc / 1e3, 0) + "k") : (fu == null || isNaN(fu) ? "–" : Number(fu).toFixed(4) + "%");
    $("#posline").innerHTML = p ? `<span class="mut">Position</span> <span class="tag ${p.side}">${p.side === "long" ? "Long" : "Short"} ${esc(p.lev || 1)}x</span> <span class="tag ${esc(p.mode)}">${esc(p.mode)}</span> <b>${usd(p.size_usd)}</b>
      <span class="${cls(p.pnl_usd)}">${susd(p.pnl_usd)} ${p.roe != null ? "(" + sp(p.roe) + ")" : ""}</span> <span class="mut">Stop</span> <span class="neg">${px(p.stop)}</span>${p.tp1 ? ` <span class="mut">TP1</span> <span class="pos">${px(p.tp1)}</span>` : ""}
      <span style="margin-left:auto" class="mut">Liq. ${p.liq ? (p.mode === "LIVE" ? "" : "≈") + px(p.liq) : "–"}</span>`
      : `<span class="mut">Position</span> <span class="mut">keine offene Position auf ${esc(m)}</span><span style="margin-left:auto" class="mut">${esc(((d.regimes || {})[sel] || {}).regime || "")}</span>`;
  }

  function renderRight(d) {
    const list = perpsList();
    if (tabR === "perps") {
      setHTML($("#perps"), `<table><tr><th>Market</th><th class="r">Mark</th><th>2h</th><th class="r">1h</th><th class="r">Funding</th></tr>${list.map((m) => {
        const cs = spark[m] || [], mk = markOf(m), L = cs[cs.length - 1], B = cs[Math.max(0, cs.length - 13)];
        const ch = L && B ? (L.close - B.open) / B.open * 100 : null; const fu = (d.funding || {})[m] != null ? d.funding[m] : (ctxs[m] || {}).funding;
        return `<tr data-s="${esc(m)}" class="${m === sel ? "selrow" : ""}" style="cursor:pointer"><td><span class="cw">${coin(m)}<b class="sdm ${openSide(m)}">${esc(m)}</b></span> ${((d.watch || {}).perps || {})[m] && d.watch.perps[m].auto ? `<span class="tag AUTO" title="Auto-Watchlist (laut): Rang ${esc(d.watch.perps[m].rank)}">auto</span> ` : ""}${ctxs[m] ? `<span class="lev">${esc(ctxs[m].maxLev)}x</span>` : ""}</td><td class="r num">${px(mk)}</td><td>${sparkSvg(cs, 80, 16)}</td>
          <td class="r num ${cls(ch)}">${sp(ch)}</td><td class="r num mut">${fu == null || isNaN(fu) ? "–" : Number(fu).toFixed(4) + "%"}</td></tr>`; }).join("")}</table>`);
      $("#perps").onclick = (e) => { const tr = e.target.closest("[data-s]"); if (!tr) return; sel = tr.dataset.s; localStorage.setItem("desk_sel", sel); render(); loadCandles(true); };
    } else if (tabR === "tokens") {
      const mp = (d.positions || []).filter((p) => p.kind === "meme"), sn = ((d.memessniff || {}).top || []).filter((x) => x.mint && x.pair);
      setHTML($("#perps"), (mp.length || sn.length) ? `<table><tr><th>Token</th><th>Status</th><th class="r">PnL / 1h Vol</th></tr>${mp.map((p) => `<tr data-s="${esc(p.mint)}" style="cursor:pointer;${p.mint === sel ? "background:#141619" : ""}"><td>${coin(p.market, false, Object.assign({ kind: "meme" }, p))} <b class="sdm ${sdCls(p.side)}">${esc(p.market)}</b></td><td><span class="tag ${esc(p.mode)}">${esc(p.mode)}</span> ${esc(AG_NAME[p.agent] || p.agent)}</td><td class="r num ${cls(p.pnl_usd)}">${susd(p.pnl_usd)}</td></tr>`).join("")}
        ${sn.map((w) => `<tr data-s="${esc(w.mint)}" style="cursor:pointer;${w.mint === sel ? "background:#141619" : ""}"><td><span class="cw">${coin(w.symbol, false, Object.assign({ kind: "meme" }, w))}<b>${esc(w.symbol)}</b></span></td><td class="mut">${esc(w.posts_1h || 0)}p · $${nf((w.mc || 0) / 1e3, 0)}k</td><td class="r num mut">$${nf((w.vol1 || 0) / 1e3, 0)}k</td></tr>`).join("")}</table>`
        : `<div class="empty">Keine Meme-Tokens im Blick. MEMES SNIFF scannt Solana.</div>`);
      $("#perps").onclick = (e) => { const tr = e.target.closest("[data-s]"); if (!tr) return; sel = tr.dataset.s; localStorage.setItem("desk_sel", sel); render(); loadCandles(true); };
    } else {
      const rgAll = d.regimes || {}, rgKeys = perpsList();
    const rg = d.hl_scan ? Object.fromEntries(rgKeys.filter((k) => rgAll[k]).map((k) => [k, rgAll[k]])) : rgAll;
      setHTML($("#perps"), `<table><tr><th>Market</th><th>Regime</th><th class="r">7d</th><th class="r">EMA gap</th><th class="r">7d width</th></tr>${Object.keys(rg).map((m) => `<tr><td><span class="cw">${coin(m)}<b class="sdm ${openSide(m)}">${esc(m)}</b></span></td><td>${esc(rg[m].regime)}</td>
        <td class="r num ${cls(rg[m].move7d)}">${sp(rg[m].move7d, 1)}</td><td class="r num">${rg[m].ema_gap == null ? "–" : Number(rg[m].ema_gap).toFixed(2) + "%"}</td><td class="r num">${rg[m].width7d == null ? "–" : Number(rg[m].width7d).toFixed(1) + "%"}</td></tr>`).join("")}</table>
        <div class="why" style="margin-top:4px">Fear &amp; Greed ${esc(d.risk.fng == null ? "–" : d.risk.fng)}${d.risk.red && d.risk.red.red ? " · RED overlay on" : ""}</div>`);
    }
    // news wire: headlines the NEWS agent read + 5m tape moves
    const items = (d.wire || []).map((w) => Object.assign({ kind: "head" }, w)).concat(moves).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 40);
    $("#wiren").textContent = `${(d.wire || []).length} headlines`;
    $("#wire").innerHTML = items.length ? items.map((w) => {
      const k = w.kind + (w.title || w.market) + w.ts; const fresh = !seenWire.has(k); seenWire.add(k);
      if (w.kind === "move") return `<div class="wi" style="${fresh ? "" : "animation:none"}"><div class="h"><span>${hm(w.ts)} · <span class="src">hl tape</span></span><span class="st">tape · info only</span></div>
        <div class="x num"><span class="cw">${coin(w.market, false, w)}${esc(w.market)}</span> <span class="${cls(w.ch)}">${sp(w.ch, 1)}</span> in 5m${w.volx ? " · vol " + w.volx.toFixed(1) + "x" : ""}</div></div>`;
      const stc = w.status === "signal" ? "executing" : w.status === "pending" ? "analyzing" : w.status === "blocked" ? "blocked" : "";
      return `<div class="wi" style="${fresh ? "" : "animation:none"}"><div class="h"><span>${w.ts ? hm(w.ts) : "–"} · <span class="src">${esc(w.source)}</span>${w.seen && w.ts ? ` · age ${Math.max(0, Math.round((w.seen - w.ts) / 60))}m` : ""}</span>
        <span class="st ${stc}">${w.status === "seen" ? "seen at start" : esc(w.status)}${w.lane ? " · " + esc(w.lane) : ""}${w.market ? " " + esc(w.side || "") + " " + esc(w.market) : ""}</span></div>
        <div class="x">${esc(w.title)}</div>${w.status !== "seen" && w.reason ? `<div class="why">${w.status === "blocked" ? "Blocked: " : ""}${esc(w.reason)}</div>` : ""}</div>`;
    }).join("") : `<div class="empty">Noch keine Schlagzeilen und keine 5m-Bewegung ≥ 0,3 % auf den beobachteten Märkten.</div>`;
  }

  function renderMinis(d, r) {
    const curve = d.curve || [];
    const hlCash = r.hyperliquid_cash != null ? Number(r.hyperliquid_cash) : (r.perps_cash || 0);
    const base = hlCash - (r.total_pnl || 0);
    $("#eqfrom").textContent = `from ${usd(base)}`;
    if (curve.length) {
      const pts = []; let last = 0; curve.forEach(([t, v]) => { if (t > last) { pts.push({ time: t, value: base + v }); last = t; } });
      series.eq.setData(pts); minis.eq.timeScale().fitContent();
      let peak = base, mdd = 0; const dd = pts.map((p) => { peak = Math.max(peak, p.value); const x = (p.value - peak) / peak * 100; mdd = Math.min(mdd, x); return { time: p.time, value: x }; });
      series.dd.setData(dd); minis.dd.timeScale().fitContent(); $("#ddmax").innerHTML = `<span class="mut">max</span> <span class="neg">${mdd.toFixed(1)}%</span>`;
      let prev = 0; const bars = []; last = 0; curve.forEach(([t, v]) => { if (t > last) { bars.push({ time: t, value: v - prev, color: v - prev >= 0 ? "#2fd46b" : "#ff4d3d" }); last = t; } prev = v; });
      series.rp.setData(bars); minis.rp.timeScale().fitContent();
      $("#rpn").innerHTML = `<span class="${cls(r.total_pnl)}">${susd(r.total_pnl)}</span> <span class="mut">· ${curve.length} closed</span>`;
      ["#e_eq", "#e_dd", "#e_rp"].forEach((id) => $(id).textContent = ""); ["#m_eq", "#m_dd", "#m_rp"].forEach((id) => $(id).style.display = "");
    } else {
      $("#e_eq").textContent = `Noch kein geschlossener Trade. Equity jetzt ${usd(hlCash)}.`;
      $("#e_dd").textContent = "Kein Drawdown: noch kein geschlossener Trade."; $("#e_rp").textContent = "Noch kein realisierter PnL."; $("#ddmax").textContent = ""; $("#rpn").textContent = "";
      ["#m_eq", "#m_dd", "#m_rp"].forEach((id) => $(id).style.display = "none");
    }
    const mkt = (d.tape || {})[sel] ? sel : null; const tp = mkt ? d.tape[mkt] : [];
    $("#oim").textContent = mkt || ""; $("#fum").textContent = mkt || "";
    if (tp.length > 2) {
      const oi = []; for (let i = 1; i < tp.length; i++) { if (tp[i][1] == null || tp[i - 1][1] == null) continue; const v = (tp[i][1] - tp[i - 1][1]) * (tp[i][3] || 0) / 1e6; oi.push({ time: tp[i][0], value: v, color: v >= 0 ? "#2fd46b" : "#ff4d3d" }); }
      series.oi.setData(oi); minis.oi.timeScale().fitContent();
      series.fu.setData(tp.filter((x) => x[2] != null).map((x) => ({ time: x[0], value: x[2] }))); minis.fu.timeScale().fitContent();
      $("#e_oi").textContent = ""; $("#e_fu").textContent = ""; $("#m_oi").style.display = ""; $("#m_fu").style.display = "";
      $("#e_oi").textContent = "$M Open-Interest-Änderung je 5 min (Desk-Tape, Hyperliquid)";
    } else {
      $("#m_oi").style.display = "none"; $("#m_fu").style.display = "none";
      $("#e_oi").textContent = sel.length > 12 ? "Kein OI für Meme-Tokens." : "Noch kein Desk-Tape für diesen Markt."; $("#e_fu").textContent = $("#e_oi").textContent;
    }
  }

  function renderRisk(d, r) {
    const bks = r.books;
    const bkKeys = bks ? ["donchian", "squeeze", "momfund"].filter((k) => bks[k]) : [];
    const bkTotalEq = bkKeys.reduce((a, k) => a + Number(bks[k].equity || 0), 0);
    const cashVal = bkKeys.length
      ? bkKeys.map((k) => `${esc(bks[k].label)} ${usd(bks[k].equity)}`).join(" · ") + ` · Gesamt ${usd(bkTotalEq)}`
      : usd(r.hyperliquid_cash != null ? r.hyperliquid_cash : r.perps_cash);
    const stopVal = bkKeys.length
      ? "je Buch: " + bkKeys.map((k) => `${k === "donchian" ? "DC" : k === "squeeze" ? "SQ" : "MF"} ${usd(bks[k].session_stop_usd)}`).join(" · ")
      : usd(r.session_stop_usd);
    const riskVal = bkKeys.length
      ? `je Buch ${esc(r.risk_pct)}% (DC ${usd(bks.donchian ? bks.donchian.risk_usd : 0)} · SQ ${usd(bks.squeeze ? bks.squeeze.risk_usd : 0)}) · MF 1x Gross`
      : (r.size_mode === "margin" ? `${usd(r.trade_margin_usd)} Einsatz · max. Hebel` : `${usd(r.risk_usd)} (${esc(r.risk_pct)}%)`);
    const posVal = bkKeys.length
      ? `${esc(r.max_lev)}x · je Buch (DC ${esc(bks.donchian ? bks.donchian.open_count : 0)}/${esc(bks.donchian ? bks.donchian.max_open : 3)} · SQ ${esc(bks.squeeze ? bks.squeeze.open_count : 0)}/${esc(bks.squeeze ? bks.squeeze.max_open : 3)} · MF ${esc(bks.momfund ? bks.momfund.open_count : 0)}/${esc(bks.momfund ? bks.momfund.max_open : 6)})`
      : (r.meme_enabled ? `${esc(r.max_lev)}x · ${esc(r.max_perps)} Perps + ${esc(r.max_memes)} Memes` : `${esc(r.max_lev)}x · max ${esc(r.max_open || r.max_perps)} offen` + (r.mf_slots ? ` + ${esc(r.mf_slots)} MF` : ""));
    const rows = [["Hyperliquid Cash", cashVal], ["Session start", `${usd(r.session_start_cash)} · ${esc(r.session || "–")}`],
      ["Session-Stop (R6)", stopVal], ["Risiko/Trade", riskVal], ["Max Hebel · Positionen", posVal],
      ["Entries · Serie", Number(r.max_entries) >= 50 ? `${esc(r.entries)} heute · Serie ${esc(r.streak)}` : `${esc(r.entries)}/${esc(r.max_entries)} · ${esc(r.streak)}`], ["Gesamt · Max-DD", `<span class="${cls(r.total_pnl)}">${susd(r.total_pnl)}</span> · ${usd(r.max_dd)}`],
      ["Fear & Greed", esc(r.fng == null ? "–" : r.fng)]];
    const ev = d.evaluation;
    if (ev) {   // GB-176: evaluation incl. risk-free shadows of signals skipped by the open-position cap
      const wr = ev.win_rate == null ? "–" : `${esc(ev.win_rate)}%`;
      const rr = (ev.avg_win_r == null ? "–" : `${Number(ev.avg_win_r).toFixed(2)}R`) + "/" + (ev.avg_loss_r == null ? "–" : `${Number(ev.avg_loss_r).toFixed(2)}R`);
      rows.push(["Bewertung", `${esc(ev.closed)}/${esc(ev.target || 20)} Trades (davon ${esc(ev.shadow)} Schatten) · Winrate ${wr} · Ø ${rr} · Summe <span class="${cls(ev.total_r)}">${Number(ev.total_r || 0) >= 0 ? "+" : ""}${Number(ev.total_r || 0).toFixed(2)}R</span>`]);
    }
    if (bkKeys.length) {
      const bEv = bkKeys.map((k) => {
        const b = bks[k], bwr = b.win_rate == null ? "–" : `${esc(b.win_rate)}%`, br = `${Number(b.total_r || 0) >= 0 ? "+" : ""}${Number(b.total_r || 0).toFixed(2)}R`;
        return `${esc(b.label)}: ${esc(b.trades)}T · WR ${bwr} · ${br} · Eq ${usd(b.equity)} · DD ${usd(b.max_dd)}`;
      }).join(" | ");
      rows.push(["Bücher (Auswertung)", bEv]);
    }
    $("#risk").innerHTML = rows.map(([a, b]) => `<span>${esc(a)}</span><b>${b}</b>`).join("");
    const bad = (d.sources || []).filter((s) => !s.ok && !s.info);
    $("#riskst").innerHTML = r.killed ? `<span class="neg">KILL</span>` : r.halted ? `<span class="neg">Halt</span>` : r.stopped ? `<span class="org">STOP</span>` : `<span class="pos">ok</span>`;
    $("#sources").innerHTML = (d.sources || []).map((s) => `<span class="pill ${s.ok ? "ok" : s.info || s.status === "degraded" ? "warn" : "bad"}">${esc(s.name)} ${s.status === "aus" ? "aus" : s.ok ? "OK" : s.info ? "gedrosselt (nur Info)" : s.status === "degraded" ? "Degraded" : "Fail"}</span>`).join("") || `<span class="mut">Datenquellen: –</span>`;
    if (bad.length) $("#sources").insertAdjacentHTML("afterbegin", `<span class="pill bad">${bad.length} Quelle(n) gestört</span>`);
  }

  function renderPositions(d, pos, eqLive, openPnl, r) {
    let h = "";
    if (tabPos === "pos") {
      h = pos.length ? `<table><tr><th>Coin</th><th></th><th>Agent</th><th class="r">Size</th><th class="r">Entry</th><th class="r">Mark</th><th class="r">Stop</th><th class="r">TP1</th><th class="r">Liq. price</th><th class="r">PnL (ROE %)</th><th></th></tr>${pos.map((p) => `<tr data-s="${esc(p.kind === "meme" ? p.mint : p.market)}" style="cursor:pointer">
        <td><span class="cw">${coin(p.market, false, p)}<b class="sdm ${sdCls(p.side)}">${esc(p.market)}</b></span></td><td><span class="tag ${p.side}">${p.side === "long" ? "Long" : "Short"} ${esc(p.lev || 1)}x</span> <span class="tag ${esc(p.mode)}">${esc(p.mode)}</span></td><td class="mut">${esc(AG_NAME[p.agent] || p.agent)}</td>
        <td class="r num">${usd(p.size_usd)}</td><td class="r num">${px(p.entry)}</td><td class="r num">${px(p.mark)}</td><td class="r num neg">${px(p.stop)}</td><td class="r num pos">${p.tp1 ? px(p.tp1) + (p.tp1_done ? " ✓" : "") : "–"}</td>
        <td class="r num org">${p.liq ? (p.mode === "LIVE" ? "" : "≈") + px(p.liq) : "–"}</td><td class="r num ${cls(p.pnl_usd)}">${susd(p.pnl_usd)} ${p.roe != null ? "(" + sp(p.roe, 1) + ")" : ""}</td>
        <td><a class="mut" target="_blank" rel="noopener" href="${p.kind !== "meme" ? hlUrl(p.market) : "https://dexscreener.com/solana/" + encodeURIComponent(p.mint || "")}">↗</a></td></tr>`).join("")}</table>`
        : `<div class="empty">${viewMode === "LIVE" ? "Keine offenen Live-Positionen · Trockenlauf läuft im Hintergrund" : "Keine offenen Paper-Positionen."}</div>`;
    } else if (tabPos === "hist") {
      const cl = closedList(d);
      h = cl.length ? `<table><tr><th>Closed</th><th>Coin</th><th>Agent</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Size</th><th class="r">R</th><th>Rule</th><th class="r">PnL</th></tr>${cl.map((c) => `<tr data-s="${esc(c.kind === "meme" ? (c.mint || "") : c.market)}" style="cursor:pointer">
        <td class="num">${dt(c.closed_at)}</td><td>${coin(c.market, false, c)} <b class="${c.side === "long" ? "pos" : "neg"}">${c.side === "long" ? "Long" : "Short"}</b> ${esc(c.market)} ${esc(c.lev || 1)}x <span class="tag ${esc(c.mode)}">${esc(c.mode)}</span></td>
        <td class="mut">${esc(AG_NAME[c.agent] || c.agent)}</td><td class="r num">${px(c.entry)}</td><td class="r num">${px(c.exit)}</td><td class="r num">${usd(c.size_usd)}</td><td class="r num ${cls(c.r_mult)}">${c.r_mult == null ? "–" : Number(c.r_mult).toFixed(2) + "R"}</td>
        <td class="why">${esc(c.reason)}</td><td class="r num ${cls(c.pnl_usd)}">${susd(c.pnl_usd)}</td></tr>`).join("")}</table>` : `<div class="empty">${viewMode === "LIVE" ? "Noch keine geschlossenen Live-Trades." : "Noch keine geschlossenen Paper-Trades."}</div>`;
    } else if (tabPos === "sig") {
      const ss = (d.signals || []).filter((s) => agentOn(d, s.agent));
      h = ss.length ? `<table><tr><th>Zeit</th><th>Agent</th><th>Setup</th><th>Ergebnis</th></tr>${ss.map((s) => `<tr><td class="num">${dt(s.ts)}</td><td><b>${esc(AG_NAME[s.agent] || s.agent)}</b></td><td>${esc(s.side)} ${coin(s.market, false, s)} ${esc(s.market)} <span class="why">${esc(s.why)}</span></td><td><span class="tag ${s.verdict}">${s.verdict === "go" ? "taken" : s.verdict === "observe" ? "shadow" : "blocked"}</span> <span class="why">${esc(s.reason)}</span></td></tr>`).join("")}</table>`
        : `<div class="empty">Noch keine Signale und keine Blocks.</div>`;
    } else if (tabPos === "chk") {
      const ck = (d.agent_checks || []).filter((c) => agentOn(d, c.agent)), now = Date.now() / 1000, reg = d.regimes || {};
      const ago = (t) => { const m = Math.max(0, Math.round((now - t) / 60)); return m < 1 ? "jetzt" : m < 90 ? m + " min" : Math.round(m / 60) + " h"; };
      h = ck.length ? `<table><tr><th>Agent</th><th>Coin</th><th class="hide-m">Regime</th><th>Warum kein Trade (letzter Check)</th><th class="r hide-m">Checks</th><th class="r hide-m">Kandidaten</th><th class="r">vor</th></tr>${ck.map((c) => `<tr>
        <td><b>${esc(AG_NAME[c.agent] || c.agent)}</b></td><td><span class="cw">${coin(c.market, false, c.agent === "memessniff" ? { kind: "meme", market: c.market } : undefined)}<b>${esc(c.market)}</b></span></td><td class="hide-m mut">${esc(c.regime || (reg[c.market] || {}).regime || "")}</td>
        <td class="${c.verdict === "candidate" ? "pos" : "mut"}" style="white-space:normal">${esc(c.reason)}</td><td class="r num hide-m">${esc(c.n)}</td><td class="r num hide-m">${esc(c.cand)}</td><td class="r num mut">${ago(c.ts)}</td></tr>`).join("")}</table>`
        : `<div class="empty">Noch keine Checks aufgezeichnet.</div>`;
    } else {
      const ev = d.events || [];
      h = ev.length ? `<table><tr><th>Zeit</th><th>Art</th><th>Text</th></tr>${ev.map((e) => `<tr><td class="num">${dt(e.ts)}</td><td class="mut">${esc(e.kind)}</td><td style="white-space:normal">${esc(e.text)}</td></tr>`).join("")}</table>` : `<div class="empty">Keine Ereignisse in den letzten 48 h.</div>`;
    }
    setHTML($("#ptable"), h);
    $("#ptable").onclick = (e) => { if (e.target.closest("a")) return; const tr = e.target.closest("[data-s]"); if (!tr || !tr.dataset.s) return; sel = tr.dataset.s; localStorage.setItem("desk_sel", sel); render(); loadCandles(true); };
    $("#pcount").textContent = `${pos.length} open`;
    const margin = pos.filter((p) => p.kind === "perp" || p.kind === "hip3").reduce((a, p) => a + (p.size_usd || 0) / (p.lev || 1), 0);
    const baseCash = r.hyperliquid_cash != null ? Number(r.hyperliquid_cash) : (viewMode === "LIVE" ? Number(r.perps_cash || 0) : Number(r.paper_perps_cash != null ? r.paper_perps_cash : (r.perps_cash || 0)));
    $("#pfoot").innerHTML = `<span>Account equity (${viewMode}) <b>${usd(eqLive)}</b></span><span>Margin used <b>${baseCash ? Math.round(100 * margin / baseCash) : 0}%</b></span><span>Unrealized <b class="${cls(openPnl)}">${susd(openPnl)}</b></span>`;
  }

  function renderGrid(st, d) {
    const n = Math.max(24, st.length);
    $("#grid").innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < st.length ? (st[i].pnl_usd > 0 ? "w" : "l") : ""}" title="${i < st.length ? esc(st[i].market + " " + susd(st[i].pnl_usd)) : ""}"></i>`).join("");
    const w = st.filter((c) => c.pnl_usd > 0).length;
    $("#wl").innerHTML = `<span class="pos">${w}W</span> / <span class="neg">${st.length - w}L</span>`;
    const best = st.slice().sort((a, b) => (b.r_mult || 0) - (a.r_mult || 0))[0];
    $("#gfoot").innerHTML = best ? `<span class="cw">best ${coin(best.market, false, best)}<b>${esc(best.market)} ${Number(best.r_mult || 0).toFixed(2)}R</b></span><span>${positions().length} open</span>` : `<span>Heute noch kein Trade</span>`;
  }

  function renderTicker() {
    const d = D(); const parts = perpsList().map((m) => { const c = ctxs[m] || {}; const mk = markOf(m); const ch = c.prev ? (mk - c.prev) / c.prev * 100 : null; const fu = (d.funding || {})[m] != null ? d.funding[m] : c.funding;
      return `<span class="tk-it">${coin(m)}<b class="sdm ${openSide(m)}">${esc(m)}-USD</b> ${px(mk)} <span class="${cls(ch)}">${ch == null ? "" : (ch >= 0 ? "▲" : "▼") + Math.abs(ch).toFixed(2) + "%"}</span> <span class="mut">funding ${fu == null || isNaN(fu) ? "–" : Number(fu).toFixed(4) + "%"}</span></span>`; }).join("");
    const html = parts + parts + parts + parts;
    if ($("#ticker").dataset.h !== html) { setHTML($("#ticker"), html); $("#ticker").dataset.h = html; }
    layoutActivity(); layoutTicker();
  }

  let liveOriginTs = 0;
  async function refreshLiveOrigin(force) {
    const now = Date.now();
    if (!force && liveOrigin && now - liveOriginTs < 30000) return liveOrigin;
    if (force && now - liveOriginTs < 5000) return liveOrigin;
    liveOriginTs = now;
    try {
      const r = await fetchT("live.json?ts=" + now, 5000);
      if (r.ok) {
        const j = await r.json();
        if (j && /^https:\/\/[a-z0-9.-]+$/i.test(j.origin || "")) {
          liveOrigin = j.origin;
          localStorage.setItem("desk_live_origin", liveOrigin);
        }
      }
    } catch (e) {}
    return liveOrigin;
  }
  async function loadState() {
    const dp = dataPath(); if (!dp) return gate();
    const enc = encodeURIComponent(dp);
    if (liveOrigin) {
      try {
        const r = await fetchT(liveOrigin + "/d/" + enc + "/state.json?ts=" + Date.now(), 4000);
        if (r.ok) { state = await r.json(); render(); return; }
        refreshLiveOrigin(true);
      } catch (e) { refreshLiveOrigin(true); }
    } else {
      refreshLiveOrigin(false);
    }
    try { const r = await fetchT("d/" + enc + "/state.json?ts=" + Date.now(), 12000); if (!r.ok) throw 0; state = await r.json(); render(); }
    catch (e) { if (!state) $("#app").innerHTML = '<div class="gate"><h1>Keine Daten</h1><p class="mut">state.json konnte nicht geladen werden. Stimmt der Zugangscode?</p><button onclick="localStorage.removeItem(\'' + LS_KEY + '\');location.reload()">Code neu eingeben</button></div>'; }
  }
  async function loadTick() {
    const dp = localStorage.getItem(LS_KEY); if (!dp) return;
    if (!liveOrigin) await refreshLiveOrigin(false);
    if (!liveOrigin) return;
    try {
      const r = await fetchT(liveOrigin + "/d/" + encodeURIComponent(dp) + "/live?ts=" + Date.now(), 5000);
      if (r.ok) { tick = await r.json(); render(); }
      else refreshLiveOrigin(true);
    } catch (e) { refreshLiveOrigin(true); }
  }
  if (window.__DESK_PREVIEW__) { state = window.__DESK_PREVIEW__; render(); loadMarket(); loadCandles(true); return; }
  refreshLiveOrigin(true).finally(() => loadState().then(() => { loadMarket(); loadCandles(true); }));
  setInterval(loadState, 8000); setInterval(() => loadCandles(false), 5000); setInterval(loadMarket, 30000); setInterval(loadTick, 4000); loadTick();
})();
