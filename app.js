/* olli81 desk page (24/7 pro trading desk). Data: d/<code>/state.json published by the desk,
   live ticks via the tunnel (live.json), candles + market context straight from Hyperliquid's public API (memes: GeckoTerminal).
   Every number shown comes from the desk's state or the public market API. No secrets in this file. */
(() => {
  // GB-120: "o81" monogram logo (short for olli81), inline SVG
  const LOGO = `<svg class="o81logo" aria-hidden="true" focusable="false" viewBox="0 0 64 64"> <defs> <linearGradient id="o81g" x1="4" y1="58" x2="60" y2="6" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#3ad1e6"/><stop offset=".48" stop-color="#4f7cff"/><stop offset="1" stop-color="#39ff88"/></linearGradient> <linearGradient id="o81b" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#141a22"/><stop offset="1" stop-color="#07090c"/></linearGradient> </defs> <rect x="1.5" y="1.5" width="61" height="61" rx="16" fill="url(#o81b)" stroke="url(#o81g)" stroke-width="2"/> <g fill="none" stroke="url(#o81g)" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"> <circle cx="16.5" cy="34" r="9.3"/> <circle cx="35.2" cy="26.2" r="6.6"/> <circle cx="35.2" cy="41.2" r="8.2"/> <path d="M25.8 34c3.2 0 3.6-3.4 4.2-5.2"/> <path d="M46.6 26.2l5.2-4.2v27"/> <path d="M47.4 49h9"/> </g> </svg>`;
  const LS_KEY = "desk_data_path";
  const HL = "https://api.hyperliquid.xyz/info";
  const TF_MS = { "1m": 60e3, "5m": 300e3, "15m": 900e3, "1h": 3600e3, "4h": 14400e3, "1d": 86400e3 };
  const AG_NAME = { chief: "CHIEF", guard: "GUARD", trend: "TREND", range: "RANGE", funding: "FUNDING", flush: "FLUSH", news: "NEWS", memeperp: "MEME PERP", aktienperp: "AKTIEN PERP", memessniff: "MEMES SNIFF", hip3new: "HIP-3 NEW" };
  const ngLine = (d) => { const g = d.news_guard; if (!g || !g.line) return "";
    return '<div class="why" style="margin:4px 4px 0">' + (g.macro_active ? '<b class="org">NEWS-Guard</b>: ' : "<b>NEWS-Guard</b>: ") + esc(g.line) + "</div>"; };
  const mpWatchLine = (d) => { const m = d.memeperp; if (!m || !(m.watch || []).length) return "";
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
      <div><div class="brand"><span class="logo">${LOGO}</span><span>olli81</span><span class="sub">Trading Desk</span></div></div>
      <div class="clock num" id="clock">--:--:--<small>Europe/Berlin</small></div>
    </div>
    <div class="hrow">
      <div class="big"><div class="lbl">Balance 24/7</div><b class="num" id="payroll">–</b></div>
      <div class="eq"><div class="lbl">Equity live</div><b class="num" id="eqlive">–</b><span class="d num" id="eqd"></span></div>
      <div class="stats" id="stats"></div>
    </div>
    <div class="pills" id="pills"></div>
    <div class="act"><span class="lbl">Activity</span><div class="acts" id="acts"></div></div>
    <div class="card">
      <div class="tabs" id="sbtabs"><span class="t on" data-t="board">Shift board</span><span class="t" data-t="time">Timesheet</span><span class="t" data-t="pay">Payroll</span><span class="r" id="onshift"></span></div>
      <div class="kb-stage" id="kbot"></div>
      <div class="dayv" id="dayv"></div>
      <div class="tw" id="sb"></div><div class="sbfoot" id="sbfoot"></div>
    </div>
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
        <div class="card"><div class="tabs" id="rtabs"><span class="t on" data-t="perps">Perps</span><span class="t" data-t="tokens">Tokens</span><span class="t" data-t="regime">Regime</span></div><div class="tw" id="perps"></div></div>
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
    <div class="card strat"><div class="tabs"><span class="t on">Strategien · Kapitalkurve netto nach Gebühren (Paper)</span></div><div id="strat"></div></div>
    <div class="foot">olli81 Trading Desk · Perps &amp; Meme desk · Hyperliquid-Agent / Jupiter · PAPER bis /mode live + Bestätigung in Telegram · Charts: TradingView Lightweight Charts™</div>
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
  function positions() {
    const d = D(); if (!d) return [];
    return (d.positions || []).map((p0) => { const p = Object.assign({}, p0); const lv = tick && (tick.positions || []).find((x) => x.id === p.id);
      if (lv && lv.mark) { p.mark = lv.mark; p.pnl_usd = lv.pnl_usd_live; } else if (p.kind !== "meme" && ctxs[p.market]) { p.mark = ctxs[p.market].mark; const q = p.size_usd / p.entry; p.pnl_usd = (p0.pnl_usd || 0) + q * (p.mark - (p0.mark || p.entry)) * (p.side === "long" ? 1 : -1); }
      p.roe = p.size_usd && p.lev ? p.pnl_usd / (p.size_usd / p.lev) * 100 : null; return p; });
  }
  function markOf(m) { return (tick && tick.marks && tick.marks[m]) || (ctxs[m] && ctxs[m].mark) || ((D() || {}).marks || {})[m]; }
  function perpsList() { const d = D(); if (!d) return []; return [...new Set([...Object.keys((d.watch || {}).perps || {}), ...(d.positions || []).filter((p) => p.kind !== "meme").map((p) => p.market)])]; }
  function sessionTrades() { const d = D(); if (!d) return []; const s0 = d.session_start_ts || 0;
    return (d.closed_list || []).filter((c) => c.closed_at >= s0).sort((a, b) => a.closed_at - b.closed_at); }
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
  function flash(id, v) { const el = $(id); if (!el) return; if (lastVals[id] != null && v != null && v !== lastVals[id]) { el.classList.remove("flash-g", "flash-r"); void el.offsetWidth; el.classList.add(v > lastVals[id] ? "flash-g" : "flash-r"); } lastVals[id] = v; }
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
    if (!cv.length) return `<div class="scard${big ? " big" : ""}">${head}<div class="mut" style="padding:18px 4px">Noch keine geschlossenen Paper-Trades.</div></div>`;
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
  function combinedCurve(list) {
    const ev = [];
    list.forEach((a) => { let prev = 0; (a.curve || []).forEach(([t, v]) => { ev.push([t, v - prev]); prev = v; }); });
    ev.sort((x, y) => x[0] - y[0]);
    let s = 0; return ev.map(([t, dv]) => { s += dv; return [t, +s.toFixed(3)]; });
  }
  function stratSvg(list) {
    // GB-120: each card is an inline <svg> built by curveCard (gradient line, area, bot head)
    for (const k in stratHover) delete stratHover[k];
    if (!list.some((a) => (a.curve || []).length)) return '<div class="mut" style="padding:12px 4px">Noch keine geschlossenen Paper-Trades.</div>';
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
    const st = d.strategies || {}; const list = (st.list || []).slice();
    if (d.hip3new && d.hip3new.enabled && !list.some((a) => a.agent === "hip3new")) list.push({ agent: "hip3new", label: "HIP-3 NEW", trades: 0, win_rate: null, avg_r: null, net: 0, fees: 0, best: null, worst: null, curve: [[Math.floor(d.ts || Date.now() / 1000), 0]] });
    const rr = (x) => (x >= 0 ? "+" : "") + Number(x || 0).toFixed(2);
    const tr = (x) => x ? coin(x.market, false, x) + ' ' + esc(x.market) + ' <span class="' + cls(x.pnl) + '">' + susd(x.pnl) + '</span> <span class="mut">' + rr(x.r) + "R</span>" : "–";
    const rows = list.map((a) => "<tr><td><span class=\"sbadge sm\">" + botHead(a.agent, Number(a.net || 0) >= 0 ? "#2fd46b" : "#ff4d3d", 20) + "</span> <b>" + esc(a.label || a.agent) + '</b></td><td class="r">' + a.trades + '</td><td class="r">' + (a.win_rate == null ? "–" : a.win_rate + "%") + "</td>" +
      '<td class="r ' + cls(a.avg_r) + '">' + (a.avg_r == null ? "–" : rr(a.avg_r)) + '</td><td class="r ' + cls(a.net) + '">' + susd(a.net) + "</td>" +
      '<td class="r">' + usd(a.fees) + '</td><td class="r">' + tr(a.best) + '</td><td class="r">' + tr(a.worst) + "</td></tr>").join("");
    const tot = list.reduce((s, a) => ({ n: s.n + a.trades, net: s.net + a.net, fees: s.fees + a.fees }), { n: 0, net: 0, fees: 0 });
    const table = list.length ? '<table class="stab"><tr><th>Strategie</th><th class="r">Trades</th><th class="r">Treffer</th><th class="r">Ø R</th><th class="r">Netto</th><th class="r">Gebühren</th><th class="r">Bester</th><th class="r">Schlechtester</th></tr>' + rows +
      '<tr class="sum"><td><b>Gesamt</b></td><td class="r">' + tot.n + '</td><td></td><td></td><td class="r ' + cls(tot.net) + '">' + susd(tot.net) + '</td><td class="r">' + usd(tot.fees) + "</td><td></td><td></td></tr></table>" : '<div class="mut" style="padding:8px 4px">Noch keine geschlossenen Paper-Trades.</div>';
    const sh = st.shadow || {}; const sr = (x) => x == null ? "–" : rr(x) + "R";
    const card = (title, o, body) => '<div class="shc"><div class="shh"><b>' + title + '</b> <span class="tag">' + esc((o && o.mode) || "–") + "</span></div>" + body + "</div>";
    const prot = (title, o) => card(title, o, o ? '<div class="mut">' + esc(o.cfg || "") + "</div><div>" + o.triggers + " Auslöser · " + o.done + " ausgewertet · " + o.open + ' offen</div><div>Summe <b class="' + cls(o.sum_r) + '">' + sr(o.sum_r) + '</b> <span class="mut">(gerettet minus verloren)</span></div>' : '<div class="mut">–</div>');
    const src = sh.sr;
    const srb = card("S/R-Filter", src, src ? "<div>" + src.hits + " Treffer · " + src.done + " ausgewertet · " + src.open + " offen</div>" +
      [["skip", "skip"], ["tp_front", "tp_front"], ["exit_at_level", "exit_at_level"]].map(([k, l]) => "<div>" + l + ': <b class="' + cls(src[k]) + '">' + sr(src[k]) + "</b>" + (src.action === k ? ' <span class="org">← gewählt</span>' : "") + "</div>").join("") : '<div class="mut">–</div>');
    const html = '<div class="schart">' + stratSvg(list) + '</div><div class="tw">' + table + "</div>" +
      '<div class="shs"><div class="lbl" style="width:100%">Schatten-Auswertung (shadow = nur mitgerechnet, verändert keine Position) · wie /locks</div>' + prot("Gewinn-Lock", sh.lock) + prot("Schock-Exit", sh.shock) + srb + "</div>";
    bindStratTips();
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
  }
  function render() {
    if (!state) return;
    if (!uiBuilt) build();
    try { logoReg(D() || {}); } catch (e) { /* logos are cosmetic */ }
    const d = D(), r = d.risk || {}, mode = (tick && tick.mode) || d.mode;
    const pos = positions();
    const openPnl = pos.reduce((a, p) => a + (p.pnl_usd || 0), 0);
    const realizedEq = (r.perps_cash || 0) + (r.meme_cash || 0) + (r.hip3_cash || 0);
    const eqLive = realizedEq + openPnl;
    const s0 = d.session_start_ts, s1 = d.session_end_ts, now = Date.now() / 1000;
    const startCash = (r.session_start_cash || 0) + ((d.risk || {}).meme_cash != null ? 0 : 0);
    const st = sessionTrades(); const wins = st.filter((c) => c.pnl_usd > 0).length;
    const sigS = (d.signals || []).filter((s) => s.ts >= s0);
    const blocked = sigS.filter((s) => s.verdict === "skip").length;
    const heads = (d.wire || []).filter((w) => (w.seen || w.ts) >= s0).length;
    // header
    tween($("#payroll"), realizedEq, usd); flash("#payroll", realizedEq);
    tween($("#eqlive"), eqLive, usd); $("#eqd").innerHTML = `<span class="${cls(openPnl)}">${susd(openPnl)}</span>`;
    const nightPnl = r.session_pnl;
    $("#stats").innerHTML = [["24/7 P&L", `<span class="${cls(nightPnl)}">${susd(nightPnl)}</span>`], ["Win rate", st.length ? Math.round(100 * wins / st.length) + "%" : "–"],
      ["Trades", st.length], ["Open", `<span class="${pos.length ? "org" : ""}">${pos.length}</span>`], ["Blocked", `<span class="${blocked ? "neg" : ""}">${blocked}</span>`], ["Headlines", heads]]
      .map(([a, b]) => `<div class="stat"><span>${a}</span><b class="num">${b}</b></div>`).join("");
    flash("#stats", nightPnl);
    const perpsNow = (r.perps_cash || 0) + pos.filter((p) => p.kind === "perp").reduce((a, p) => a + (p.pnl_usd || 0), 0);
    const tx = Number(d.session_target_x || 3), x = startCash > 0 ? perpsNow / startCash : null;
    if ($("#progt")) $("#progt").innerHTML = startCash > 0 ? `Perps <b>${x.toFixed(2)}x</b> from ${usd(startCash)} → ${usd(startCash * tx)} (${tx}x) · ${st.length} trade${st.length === 1 ? "" : "s"} · <span class="pos">${wins}W</span>/<span class="neg">${st.length - wins}L</span>` : "Session start cash not set yet";
    if ($("#progb")) $("#progb").style.width = startCash > 0 ? Math.max(0, Math.min(100, (perpsNow - startCash) / (startCash * tx - startCash) * 100)) + "%" : "0";
    const age = Math.round(now - d.ts);
    const pills = [`<span class="badge ${esc(mode)}">${esc(mode)}${mode === "SIGNALS" ? "" : " · " + esc(String(d.level || "AUTO").replace(/ \(L\d\)/, ""))}</span>`,
      `<span class="pill">${esc(d.profile)}${d.shadow ? " · Schatten: " + esc(d.shadow) : ""}</span>`,
      `<span class="pill ${age < 180 ? "ok" : age < 900 ? "warn" : "bad"}">Stand ${hms(d.ts)} (${age < 120 ? age + " s" : Math.round(age / 60) + " min"})${tick && now - tick.ts < 15 ? " · <span class=\"ldot\"></span>live" : ""}</span>`];
    
    if (r.red && r.red.red) pills.push(`<span class="pill bad">RED: ${esc((r.red.why || []).join(", "))} · halbes Risiko</span>`);
    if (r.halted) pills.push(`<span class="pill bad">Halt: ${esc(r.halted)}</span>`); if (r.stopped) pills.push(`<span class="pill warn">STOP</span>`); if (r.killed) pills.push(`<span class="pill bad">KILL</span>`);
    $("#pills").innerHTML = pills.join("");
    renderActivity(d); renderBoard(d, pos, st, s0, s1, now); renderChartHead(d, pos); renderRight(d); renderMinis(d, r); renderRisk(d, r); renderPositions(d, pos, eqLive, openPnl, r); renderGrid(st, d); renderStrategies(d); renderTicker();
    drawMarks();
  }

  function renderActivity(d) {
    const items = [];
    (d.trades || []).forEach((t) => items.push({ ts: t.ts, t }));
    (d.signals || []).filter((s) => s.verdict === "skip").forEach((s) => items.push({ ts: s.ts, s }));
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


  // ---------------------------------------------------------------- GB-151: Animated Kraken-Bot mascot (8 tentacles, 3 moods, live coin grabbing)
  const kbState = { mood: "open", locked: false, hover: false, idx: { open: 0, win: 0, loss: 0 }, data: null, prev: null, reactUntil: 0, timer: null };
  const KB_META = {
    win:  { label: "Glücklich",     sub: "Gewinn im Griff" },
    open: { label: "Hoffnungsvoll", sub: "Beobachtet offene Trades" },
    loss: { label: "Ärgerlich",     sub: "Verlust verdauen" },
  };
  function kbBuild(el) {
    el.dataset.init = "1";
    el.dataset.mood = kbState.mood;
    el.innerHTML = `
      <div class="kb-grid">
        <button type="button" class="kb-pod kb-pod-win" data-kbmood="win" aria-label="Gewinn anzeigen">
          <div class="kb-pod-h"><span class="kb-dot w"></span><span class="kb-pod-t">Gewinn</span><span class="kb-pod-n num" id="kb-wn">0</span></div>
          <div class="kb-pod-v pos num" id="kb-ws">+$0.00</div>
          <div class="kb-coins" id="kb-wc"></div>
        </button>

        <div class="kb-center">
          <div class="kb-grab" id="kb-grab">
            <span class="kb-grab-ic" id="kb-gic"></span>
            <span class="kb-grab-txt"><b id="kb-gsym">–</b><span class="num" id="kb-gpnl"></span></span>
          </div>
          <div class="kb-bot-wrap">
            <svg class="kb-svg" viewBox="0 0 360 154" aria-hidden="true" focusable="false">
              <defs>
                <radialGradient id="kbHeadG" cx="42%" cy="28%" r="72%">
                  <stop offset="0%" stop-color="#2c3850"/>
                  <stop offset="55%" stop-color="#171e2d"/>
                  <stop offset="100%" stop-color="#0b0f18"/>
                </radialGradient>
                <linearGradient id="kbVisorG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#05080f"/>
                  <stop offset="100%" stop-color="#0e1524"/>
                </linearGradient>
                <linearGradient id="kbArmG" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#263248"/>
                  <stop offset="100%" stop-color="#121826"/>
                </linearGradient>
                <filter id="kbGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.4" result="b"/>
                  <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
                </filter>
              </defs>

              <!-- Back lower ambient tentacles (B1, B2) -->
              <g class="kb-arms-back">
                <path class="kb-arm kb-arm-b1" d="M158 92 C146 118, 128 138, 102 144 C92 146, 86 140, 92 134"/>
                <path class="kb-arm kb-arm-b2" d="M202 92 C214 118, 232 138, 258 144 C268 146, 274 140, 268 134"/>
              </g>

              <!-- Left tentacles reaching toward GEWINN (L1, L2) -->
              <g class="kb-arms-win">
                <path class="kb-arm kb-arm-l1" d="M148 80 C118 82, 86 64, 48 66 C28 67, 16 78, 22 89 C26 96, 38 94, 42 87"/>
                <path class="kb-arm-rim kb-rim-win" d="M146 80 C118 82, 86 64, 48 66 C30 67, 18 77, 23 87"/>
                <circle class="kb-cup kb-cup-w" cx="112" cy="77" r="2.2"/><circle class="kb-cup kb-cup-w" cx="84" cy="70" r="2.1"/><circle class="kb-cup kb-cup-w" cx="56" cy="69" r="1.9"/><circle class="kb-cup kb-cup-w" cx="32" cy="76" r="1.7"/>
                <path class="kb-arm kb-arm-l2" d="M152 88 C120 100, 88 106, 56 116 C38 122, 26 118, 30 109"/>
                <circle class="kb-cup kb-cup-w" cx="118" cy="100" r="2"/><circle class="kb-cup kb-cup-w" cx="88" cy="108" r="1.8"/><circle class="kb-cup kb-cup-w" cx="58" cy="116" r="1.6"/>
              </g>

              <!-- Right tentacles reaching toward VERLUST (R1, R2) -->
              <g class="kb-arms-loss">
                <path class="kb-arm kb-arm-r1" d="M212 80 C242 82, 274 64, 312 66 C332 67, 344 78, 338 89 C334 96, 322 94, 318 87"/>
                <path class="kb-arm-rim kb-rim-loss" d="M214 80 C242 82, 274 64, 312 66 C330 67, 342 77, 337 87"/>
                <circle class="kb-cup kb-cup-l" cx="248" cy="77" r="2.2"/><circle class="kb-cup kb-cup-l" cx="276" cy="70" r="2.1"/><circle class="kb-cup kb-cup-l" cx="304" cy="69" r="1.9"/><circle class="kb-cup kb-cup-l" cx="328" cy="76" r="1.7"/>
                <path class="kb-arm kb-arm-r2" d="M208 88 C240 100, 272 106, 304 116 C322 122, 334 118, 330 109"/>
                <circle class="kb-cup kb-cup-l" cx="242" cy="100" r="2"/><circle class="kb-cup kb-cup-l" cx="272" cy="108" r="1.8"/><circle class="kb-cup kb-cup-l" cx="302" cy="116" r="1.6"/>
              </g>

              <!-- Center-front tentacles cradling OFFEN / grabbed coin (C1, C2) -->
              <g class="kb-arms-open">
                <path class="kb-arm kb-arm-c1" d="M164 90 C158 112, 150 128, 134 134 C122 138, 114 130, 122 122"/>
                <path class="kb-arm-rim kb-rim-open" d="M164 90 C158 112, 150 128, 134 134"/>
                <circle class="kb-cup kb-cup-o" cx="157" cy="110" r="2"/><circle class="kb-cup kb-cup-o" cx="145" cy="126" r="1.8"/>
                <path class="kb-arm kb-arm-c2" d="M196 90 C202 112, 210 128, 226 134 C238 138, 246 130, 238 122"/>
                <path class="kb-arm-rim kb-rim-open" d="M196 90 C202 112, 210 128, 226 134"/>
                <circle class="kb-cup kb-cup-o" cx="203" cy="110" r="2"/><circle class="kb-cup kb-cup-o" cx="215" cy="126" r="1.8"/>
              </g>

              <!-- Bot Head & Chassis -->
              <g class="kb-head">
                <!-- Antennae -->
                <path d="M156 20 L149 8" stroke="#3b4c6b" stroke-width="2.6" stroke-linecap="round"/>
                <circle class="kb-led" cx="148" cy="7" r="3.4" filter="url(#kbGlow)"/>
                <path d="M204 20 L211 8" stroke="#3b4c6b" stroke-width="2.6" stroke-linecap="round"/>
                <circle class="kb-led" cx="212" cy="7" r="3.4" filter="url(#kbGlow)"/>

                <!-- Side ear-pods -->
                <rect x="132" y="45" width="9" height="24" rx="4.5" fill="#1b2436" stroke="#364663" stroke-width="1.2"/>
                <rect x="219" y="45" width="9" height="24" rx="4.5" fill="#1b2436" stroke="#364663" stroke-width="1.2"/>

                <!-- Main rounded obsidian dome chassis -->
                <rect x="138" y="18" width="84" height="74" rx="30" fill="url(#kbHeadG)" stroke="#3a4c6e" stroke-width="1.8"/>
                <!-- Top glass specular highlight -->
                <path d="M154 25 C168 20, 192 20, 206 25" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="2.4" stroke-linecap="round"/>
                <!-- Collar ring -->
                <path d="M152 88 C166 94, 194 94, 208 88" fill="none" class="kb-collar" stroke-width="2.4" stroke-linecap="round"/>

                <!-- Visor screen -->
                <rect x="148" y="31" width="64" height="46" rx="15" fill="url(#kbVisorG)" class="kb-visor-frame" stroke-width="1.6"/>
                <!-- Subtle visor glass sheen -->
                <path d="M155 36 Q180 32 205 36" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="2" stroke-linecap="round"/>

                <!-- FACE 1: WIN (Glücklich) -->
                <g class="kb-face kb-f-win" filter="url(#kbGlow)">
                  <path d="M158 51 Q166 42 174 51" fill="none" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
                  <path d="M186 51 Q194 42 202 51" fill="none" stroke="#4ade80" stroke-width="3.2" stroke-linecap="round"/>
                  <circle cx="163" cy="44" r="1.4" fill="#bbf7d0"/>
                  <circle cx="197" cy="44" r="1.4" fill="#bbf7d0"/>
                  <ellipse cx="157" cy="58" rx="4.2" ry="2.2" fill="rgba(74,222,128,.28)"/>
                  <ellipse cx="203" cy="58" rx="4.2" ry="2.2" fill="rgba(74,222,128,.28)"/>
                  <path d="M167 60 Q180 72 193 60" fill="none" stroke="#4ade80" stroke-width="3" stroke-linecap="round"/>
                </g>

                <!-- FACE 2: LOSS (Ärgerlich) -->
                <g class="kb-face kb-f-loss" filter="url(#kbGlow)">
                  <path d="M157 44 L174 50" stroke="#fb7185" stroke-width="3" stroke-linecap="round"/>
                  <path d="M203 44 L186 50" stroke="#fb7185" stroke-width="3" stroke-linecap="round"/>
                  <rect x="160" y="50" width="12" height="5.5" rx="2.7" fill="#f43f5e"/>
                  <rect x="188" y="50" width="12" height="5.5" rx="2.7" fill="#f43f5e"/>
                  <path d="M168 68 Q180 59 192 68" fill="none" stroke="#fb7185" stroke-width="2.9" stroke-linecap="round"/>
                </g>

                <!-- FACE 3: OPEN (Hoffnungsvoll) -->
                <g class="kb-face kb-f-open" filter="url(#kbGlow)">
                  <circle cx="166" cy="50" r="7.2" fill="#38bdf8"/>
                  <circle cx="194" cy="50" r="7.2" fill="#38bdf8"/>
                  <circle cx="168.5" cy="47.5" r="2.6" fill="#e0f2fe"/>
                  <circle cx="196.5" cy="47.5" r="2.6" fill="#e0f2fe"/>
                  <circle cx="163.5" cy="53" r="1.2" fill="#fef08a"/>
                  <circle cx="191.5" cy="53" r="1.2" fill="#fef08a"/>
                  <path d="M171 64 Q180 69 189 64" fill="none" stroke="#7dd3fc" stroke-width="2.6" stroke-linecap="round"/>
                </g>
              </g>
            </svg>
          </div>
          <div class="kb-mood-bar">
            <span class="kb-mood-pill" id="kb-mpill"><i class="kb-mdot"></i><b id="kb-mlbl">Hoffnungsvoll</b></span>
            <button type="button" class="kb-pod kb-pod-open" data-kbmood="open" aria-label="Offene Trades anzeigen">
              <span class="kb-dot o"></span><span class="kb-pod-t">Offen</span>
              <span class="kb-pod-n num" id="kb-on">0</span>
              <span class="kb-pod-v num" id="kb-os">+$0.00</span>
              <span class="kb-coins kb-coins-sm" id="kb-oc"></span>
            </button>
          </div>
        </div>

        <button type="button" class="kb-pod kb-pod-loss" data-kbmood="loss" aria-label="Verlust anzeigen">
          <div class="kb-pod-h"><span class="kb-dot l"></span><span class="kb-pod-t">Verlust</span><span class="kb-pod-n num" id="kb-ln">0</span></div>
          <div class="kb-pod-v neg num" id="kb-ls">-$0.00</div>
          <div class="kb-coins" id="kb-lc"></div>
        </button>
      </div>
    `;
    el.addEventListener("click", (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest("[data-kbmood]") : null;
      if (!btn) return;
      const m = btn.dataset.kbmood;
      if (kbState.locked && kbState.mood === m) { kbState.locked = false; }
      else { kbState.mood = m; kbState.locked = true; }
      kbApplyMood();
    });
    el.addEventListener("mouseenter", () => { kbState.hover = true; });
    el.addEventListener("mouseleave", () => { kbState.hover = false; });
    if (!kbState.timer) {
      kbState.timer = setInterval(() => {
        if (kbState.locked || kbState.hover || Date.now() < kbState.reactUntil || !kbState.data) return;
        const order = ["open", "win", "loss"];
        const next = order[(order.indexOf(kbState.mood) + 1) % order.length];
        kbState.mood = next;
        kbState.idx[next] = (kbState.idx[next] || 0) + 1;
        kbApplyMood();
      }, 4500);
    }
  }
  function kbApplyMood() {
    const el = $("#kbot"); if (!el || !kbState.data) return;
    const m = kbState.mood;
    el.dataset.mood = m;
    el.classList.toggle("kb-locked", kbState.locked);
    for (const b of el.querySelectorAll("[data-kbmood]")) b.classList.toggle("on", b.dataset.kbmood === m);
    const meta = KB_META[m] || KB_META.open;
    const lbl = $("#kb-mlbl"); if (lbl && lbl.textContent !== meta.label) lbl.textContent = meta.label;
    const list = kbState.data[m] || [];
    const gic = $("#kb-gic"), gsym = $("#kb-gsym"), gpnl = $("#kb-gpnl"), grab = $("#kb-grab");
    if (!list.length) {
      if (grab) grab.classList.add("empty");
      if (gic && gic.dataset.k !== "") { gic.innerHTML = ""; gic.dataset.k = ""; }
      if (gsym) gsym.textContent = m === "open" ? "Kein Trade offen" : m === "win" ? "Noch kein Gewinn" : "Kein Verlust";
      if (gpnl) { gpnl.textContent = ""; gpnl.className = "num"; }
      return;
    }
    if (grab) grab.classList.remove("empty");
    const it = list[(kbState.idx[m] || 0) % list.length];
    const key = it.market + "|" + (it.mint || "");
    if (gic && gic.dataset.k !== key) { setHTML(gic, coin(it.market, false, it.o)); gic.dataset.k = key; }
    const shortSym = String(it.market || "?").replace(/^xyz:/, "");
    if (gsym && gsym.textContent !== shortSym) gsym.textContent = shortSym;
    const pnlTxt = susd(it.pnl);
    if (gpnl) {
      if (gpnl.textContent !== pnlTxt) gpnl.textContent = pnlTxt;
      gpnl.className = "num " + cls(it.pnl);
    }
  }
  function renderKraken(d, pos, st) {
    const el = $("#kbot"); if (!el) return;
    if (!el.dataset.init) kbBuild(el);
    const wins = st.filter((c) => c.pnl_usd > 0).slice().sort((a, b) => (b.closed_at || 0) - (a.closed_at || 0));
    const losses = st.filter((c) => !(c.pnl_usd > 0)).slice().sort((a, b) => (b.closed_at || 0) - (a.closed_at || 0));
    const opens = (pos || []).slice().sort((a, b) => (b.opened_at || 0) - (a.opened_at || 0));
    const winSum = wins.reduce((a, c) => a + Number(c.pnl_usd || 0), 0);
    const lossSum = losses.reduce((a, c) => a + Number(c.pnl_usd || 0), 0);
    const openSum = opens.reduce((a, p) => a + Number(p.pnl_usd || 0), 0);

    const setT = (id, v) => { const n = $(id); if (n && n.textContent !== v) n.textContent = v; };
    setT("#kb-wn", String(wins.length));
    setT("#kb-ws", wins.length ? susd(winSum) : "$0.00");
    setT("#kb-ln", String(losses.length));
    setT("#kb-ls", losses.length ? susd(lossSum) : "$0.00");
    setT("#kb-on", String(opens.length));
    const os = $("#kb-os");
    if (os) {
      const ov = opens.length ? susd(openSum) : "Wartet";
      if (os.textContent !== ov) os.textContent = ov;
      os.className = "kb-pod-v num " + (opens.length ? cls(openSum) : "mut");
    }

    const coinRow = (arr, limit) => {
      const seen = new Set(); const picks = [];
      for (const x of arr) {
        const k = (x.mint || x.market || "");
        if (!k || seen.has(k)) continue;
        seen.add(k); picks.push(x);
        if (picks.length >= limit) break;
      }
      return picks.length ? picks.map((x) => `<span class="kb-ci" title="${esc(x.market)} ${susd(x.pnl_usd || 0)}">${coin(x.market, false, x)}</span>`).join("") : '<span class="mut">–</span>';
    };
    setHTML($("#kb-wc"), coinRow(wins, 4));
    setHTML($("#kb-lc"), coinRow(losses, 4));
    setHTML($("#kb-oc"), coinRow(opens, 3));

    const openIds = opens.map((p) => p.id || p.market).join(",");
    const prev = kbState.prev;
    kbState.data = {
      win: wins.map((c) => ({ market: c.market, mint: c.mint, pnl: Number(c.pnl_usd || 0), o: c })),
      loss: losses.map((c) => ({ market: c.market, mint: c.mint, pnl: Number(c.pnl_usd || 0), o: c })),
      open: opens.map((p) => ({ market: p.market, mint: p.mint, pnl: Number(p.pnl_usd || 0), o: p })),
    };
    if (prev && !kbState.locked) {
      if (wins.length > prev.w) { kbState.mood = "win"; kbState.idx.win = 0; kbState.reactUntil = Date.now() + 6000; }
      else if (losses.length > prev.l) { kbState.mood = "loss"; kbState.idx.loss = 0; kbState.reactUntil = Date.now() + 6000; }
      else if (openIds !== prev.o && opens.length > 0) { kbState.mood = "open"; kbState.idx.open = 0; kbState.reactUntil = Date.now() + 6000; }
    } else if (!prev) {
      kbState.mood = opens.length ? "open" : wins.length ? "win" : "loss";
    }
    kbState.prev = { w: wins.length, l: losses.length, o: openIds };
    kbApplyMood();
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
    const opens = (d.positions || []).filter((p) => p.opened_at >= s0).map((p) => ({ ts: p.opened_at, market: p.market, kind: p.kind, pnl: p.pnl_usd, side: p.side, open: true, o: p }));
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
      `<div class="dvloss"><div class="lbl">Tages-Verlustbudget${pct != null ? " (" + pct.toFixed(pct % 1 ? 1 : 0) + " %)" : ""} <b class="num ${used >= 0.8 ? "neg" : used >= 0.5 ? "org" : ""}">${Math.round(used * 100)} %</b></div>` +
      `<div class="lbar"><i id="dlossb" class="${used >= 0.8 ? "hot" : used >= 0.5 ? "warn" : ""}" style="width:${(used * 100).toFixed(1)}%"></i></div>` +
      `<div class="mut num">${usd(usedUsd)} von ${usd(lim)} verbraucht${r.stopped ? ' · <span class="org">Session-Stop aktiv</span>' : ""}</div></div></div>` +
      (items.length ? `<div class="dvtl">` +
      `<div class="dtl" style="height:${(up + down) * 26 + 30}px"><span class="dnow" id="daynow" style="left:${xp(now).toFixed(2)}%"></span>${dots}</div><div class="dhrs num">${hours}</div>` +
      (legend ? `<div class="dleg">${legend}</div>` : "") + `</div>` : "");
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
    renderKraken(d, pos, st);
    renderDay(d, st, s0, s1, now);
    const tl = d.timeline || {}, av = d.agent_view || [], inside = d.schedule.inside;
    const span = Math.max(1, s1 - s0), xp = (ts) => Math.max(0, Math.min(100, (ts - s0) / span * 100));
    const btcSpark = sparkSvg(spark.BTC || spark[perpsList()[0]]);
    $("#onshift").innerHTML = `<span class="dot" style="${inside ? "" : "background:#5a5f68;box-shadow:none"}"></span>${av.filter((a) => a.enabled && a.status !== "off" && a.status !== "off shift").length} on shift`;
    if (tabSB === "time") {
      const ss = d.signals || [];
      setHTML($("#sb"), ss.length ? `<table><tr><th>Time</th><th>Agent</th><th>Setup</th><th>Entry · Stop · TP1</th><th>Verdict</th><th>Why</th></tr>${ss.map((s) => `<tr class="${s.stale ? "dim" : ""}">
        <td class="num">${dt(s.ts)}</td><td><b>${esc(AG_NAME[s.agent] || s.agent)}</b></td><td><span class="tag ${s.side}">${esc(s.side)}</span> ${coin(s.market, false, s)} ${esc(s.market)} <span class="tag ${esc(s.mode)}">${esc(s.mode)}</span></td>
        <td class="num">${px(s.entry)} · <span class="neg">${px(s.stop)}</span> · <span class="pos">${px(s.tp1)}</span></td><td><span class="tag ${s.verdict}">${s.verdict === "go" ? "taken" : s.verdict === "observe" ? "shadow" : "blocked"}</span> <span class="why">${esc(s.reason)}</span></td>
        <td class="why" style="white-space:normal;min-width:220px">${esc(s.why)}</td></tr>`).join("")}</table>` : `<div class="empty">Timesheet leer: noch kein Signal. Die Agents melden sich nur, wenn ihre Regeln ein Setup sehen.</div>`);
      $("#sbfoot").innerHTML = `<span>${(d.counts || {}).signals_24h || 0} signals in 24h · ${(d.counts || {}).go_24h || 0} taken</span><span></span>`; return;
    }
    if (tabSB === "pay") {
      const pr = d.payroll || {}; const ks = Object.keys(pr);
      setHTML($("#sb"), ks.length ? `<table><tr><th>Agent</th><th class="r">Trades</th><th class="r">W/L</th><th class="r">Win rate</th><th class="r">Avg R</th><th class="r">Fees</th><th class="r">Earned since start</th></tr>${ks.sort((a, b) => pr[b].pnl - pr[a].pnl).map((k) => { const a = pr[k];
        return `<tr><td><b>${esc(AG_NAME[k] || k)}</b></td><td class="r num">${a.trades}</td><td class="r num">${a.wins}/${a.trades - a.wins}</td><td class="r num">${Math.round(100 * a.wins / a.trades)}%</td><td class="r num">${(a.r / a.trades).toFixed(2)}R</td><td class="r num">${usd(a.fees)}</td><td class="r num ${cls(a.pnl)}">${susd(a.pnl)}</td></tr>`; }).join("")}</table>`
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
      rows.push(`<tr class="${a.status === "blocked" ? "hot" : mine ? "win" : ""}"><td><span class="ag"><span class="av">${esc((AG_NAME[a.agent] || a.agent).slice(0, 1))}</span>${esc(AG_NAME[a.agent] || a.agent)}</span></td>
        <td class="hide-m num">${a.enabled ? hms(s0) : "–"}</td><td class="num">${a.enabled ? onShift : "–"}</td><td class="hide-m"><div class="tl">${marks}${nowMark}</div></td>
        <td class="hide-m">${mine && mine.kind === "perp" ? sparkSvg(spark[mine.market]) : btcSpark}</td>
        <td class="r num">${sesT.length}</td><td class="r num hide-m">${w}/${sesT.length - w}</td><td class="r num ${cls(earned)}">${susd(earned)}</td>
        <td><span class="st ${stc}" title="${esc(a.text)}">${esc(label)}${a.text ? " · " + esc(a.text) : ""}</span></td></tr>`);
    }
    setHTML($("#sb"), `<table class="sb">${head}${rows.join("")}</table>` + mpWatchLine(d) + apWatchLine(d) + hnWatchLine(d) + msWatchLine(d) + ngLine(d));
    $("#sb").onclick = (e) => { const el = e.target.closest("[data-s]"); if (!el) return; sel = el.dataset.s; localStorage.setItem("desk_sel", sel); render(); loadCandles(true); };
    const blk = (d.signals || []).filter((s) => s.ts >= s0 && s.verdict === "skip").length;
    $("#sbfoot").innerHTML = `<span><b>${st.length}</b> trades · <b class="org">${blk}</b> blocked · <b>${d.risk.stopped || d.risk.halted ? 1 : 0}</b> stopped · <b>${pos.length}</b> open</span><span>${top ? `Top earner <b>${esc(AG_NAME[top[0]] || top[0])}</b> <span class="${cls(top[1])}">${susd(top[1])}</span>` : "Top earner: noch keiner"}</span>`;
  }

  function renderChartHead(d, pos) {
    const items = perpsList().map((m) => ({ k: m, label: m }));
    const seenM = new Set();
    pos.filter((p) => p.kind === "meme").forEach((p) => { seenM.add(p.mint); items.push({ k: p.mint, label: (p.agent === "memessniff" ? "🔍 " : "🐸 ") + p.market, meme: memeInfo(p.mint) || p }); });
    ((d.memessniff || {}).top || []).filter((x) => x.mint && x.pair && !seenM.has(x.mint)).slice(0, 5).forEach((x) => { seenM.add(x.mint); items.push({ k: x.mint, label: "🔍 " + x.symbol, meme: memeInfo(x.mint) }); });
    (d.closed_list || []).filter((c) => c.kind === "meme" && c.mint && c.pair && !seenM.has(c.mint)).slice(0, 4).forEach((c) => { seenM.add(c.mint); items.push({ k: c.mint, label: (c.agent === "memessniff" ? "🔍 " : "🐸 ") + c.market, meme: memeInfo(c.mint) }); });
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
      const rg = d.regimes || {};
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
    const base = (r.perps_cash || 0) + (r.meme_cash || 0) + (r.hip3_cash || 0) - (r.total_pnl || 0);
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
      $("#e_eq").textContent = `Noch kein geschlossener Trade. Equity jetzt ${usd((r.perps_cash || 0) + (r.meme_cash || 0))}.`;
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
    const rows = [["Perps-Cash", usd(r.perps_cash)], ["Meme-Cash", usd(r.meme_cash)], ["HIP-3 Cash", usd(r.hip3_cash)], ["Session start", `${usd(r.session_start_cash)} · ${esc(r.session || "–")}`],
      ["Session-Stop (R6)", usd(r.session_stop_usd)], ["Risiko/Trade", `${usd(r.risk_usd)} (${esc(r.risk_pct)}%)`], ["Max Hebel · Positionen", `${esc(r.max_lev)}x · ${esc(r.max_perps)} Perps + ${esc(r.max_memes)} Memes`],
      ["Entries · Serie", `${esc(r.entries)}/${esc(r.max_entries)} · ${esc(r.streak)}`], ["Gesamt · Max-DD", `<span class="${cls(r.total_pnl)}">${susd(r.total_pnl)}</span> · ${usd(r.max_dd)}`],
      ["Fear & Greed", esc(r.fng == null ? "–" : r.fng)]];
    $("#risk").innerHTML = rows.map(([a, b]) => `<span>${esc(a)}</span><b>${b}</b>`).join("");
    const bad = (d.sources || []).filter((s) => !s.ok && !s.info);
    $("#riskst").innerHTML = r.killed ? `<span class="neg">KILL</span>` : r.halted ? `<span class="neg">Halt</span>` : r.stopped ? `<span class="org">STOP</span>` : `<span class="pos">ok</span>`;
    $("#sources").innerHTML = (d.sources || []).map((s) => `<span class="pill ${s.ok ? "ok" : s.info || s.status === "degraded" ? "warn" : "bad"}">${esc(s.name)} ${s.ok ? "OK" : s.info ? "gedrosselt (nur Info)" : s.status === "degraded" ? "Degraded" : "Fail"}</span>`).join("") || `<span class="mut">Datenquellen: –</span>`;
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
        : `<div class="empty">Keine offenen Positionen.</div>`;
    } else if (tabPos === "hist") {
      const cl = d.closed_list || [];
      h = cl.length ? `<table><tr><th>Closed</th><th>Coin</th><th>Agent</th><th class="r">Entry</th><th class="r">Exit</th><th class="r">Size</th><th class="r">R</th><th>Rule</th><th class="r">PnL</th></tr>${cl.map((c) => `<tr data-s="${esc(c.kind === "meme" ? (c.mint || "") : c.market)}" style="cursor:pointer">
        <td class="num">${dt(c.closed_at)}</td><td>${coin(c.market, false, c)} <b class="${c.side === "long" ? "pos" : "neg"}">${c.side === "long" ? "Long" : "Short"}</b> ${esc(c.market)} ${esc(c.lev || 1)}x <span class="tag ${esc(c.mode)}">${esc(c.mode)}</span></td>
        <td class="mut">${esc(AG_NAME[c.agent] || c.agent)}</td><td class="r num">${px(c.entry)}</td><td class="r num">${px(c.exit)}</td><td class="r num">${usd(c.size_usd)}</td><td class="r num ${cls(c.r_mult)}">${c.r_mult == null ? "–" : Number(c.r_mult).toFixed(2) + "R"}</td>
        <td class="why">${esc(c.reason)}</td><td class="r num ${cls(c.pnl_usd)}">${susd(c.pnl_usd)}</td></tr>`).join("")}</table>` : `<div class="empty">Saubere Historie: noch kein geschlossener Trade.</div>`;
    } else if (tabPos === "sig") {
      const ss = d.signals || [];
      h = ss.length ? `<table><tr><th>Zeit</th><th>Agent</th><th>Setup</th><th>Ergebnis</th></tr>${ss.map((s) => `<tr><td class="num">${dt(s.ts)}</td><td><b>${esc(AG_NAME[s.agent] || s.agent)}</b></td><td>${esc(s.side)} ${coin(s.market, false, s)} ${esc(s.market)} <span class="why">${esc(s.why)}</span></td><td><span class="tag ${s.verdict}">${s.verdict === "go" ? "taken" : s.verdict === "observe" ? "shadow" : "blocked"}</span> <span class="why">${esc(s.reason)}</span></td></tr>`).join("")}</table>`
        : `<div class="empty">Noch keine Signale und keine Blocks.</div>`;
    } else if (tabPos === "chk") {
      const ck = d.agent_checks || [], now = Date.now() / 1000, reg = d.regimes || {};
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
    const margin = pos.filter((p) => p.kind === "perp").reduce((a, p) => a + (p.size_usd || 0) / (p.lev || 1), 0);
    $("#pfoot").innerHTML = `<span>Account equity <b>${usd(eqLive)}</b></span><span>Margin used <b>${r.perps_cash ? Math.round(100 * margin / r.perps_cash) : 0}%</b></span><span>Unrealized <b class="${cls(openPnl)}">${susd(openPnl)}</b></span>`;
  }

  function renderGrid(st, d) {
    const n = Math.max(24, st.length);
    $("#grid").innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < st.length ? (st[i].pnl_usd > 0 ? "w" : "l") : ""}" title="${i < st.length ? esc(st[i].market + " " + susd(st[i].pnl_usd)) : ""}"></i>`).join("");
    const w = st.filter((c) => c.pnl_usd > 0).length;
    $("#wl").innerHTML = `<span class="pos">${w}W</span> / <span class="neg">${st.length - w}L</span>`;
    const best = st.slice().sort((a, b) => (b.r_mult || 0) - (a.r_mult || 0))[0];
    $("#gfoot").innerHTML = best ? `<span class="cw">best ${coin(best.market, false, best)}<b>${esc(best.market)} ${Number(best.r_mult || 0).toFixed(2)}R</b></span><span>${(d.positions || []).length} open</span>` : `<span>Heute noch kein Trade</span>`;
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
