(function () {
  "use strict";
  const LS_KEY = "desk_data_path";
  const LIVE_JSON = "live.json";
  const TZ = "Europe/Berlin";
  const AGENTS = ["Scanner", "Auditor", "Holder Watch", "Social", "Analyst", "Skeptic", "Strat", "Sizer", "Executor"];
  const FACE_ALIAS = {
    "Scanner": "gmgn-skills",
    "Auditor": "tradingview-mcp",
    "Holder Watch": "ai-hedge-fund",
    "Social": "timesfm",
    "Analyst": "TradingAgents",
    "Skeptic": "tradingview-mcp",
    "Strat": "gmgn-skills",
    "Sizer": "timesfm",
    "Executor": "ai-hedge-fund",
  };
  const ICONS = {
    "Scanner": "✦", "Auditor": "▲", "Holder Watch": "◎", "Social": "▦",
    "Analyst": "◈", "Skeptic": "?", "Strat": "▸", "Sizer": "⚖", "Executor": "⛽",
  };

  let state = null;
  let error = null;
  let liveOrigin = localStorage.getItem("desk_live_origin") || null;
  let liveOk = false;
  let liveLast = 0;
  let lastTick = null;
  let desk = null;
  let lastGoodChart = null;
  let stateFreshAt = 0;
  let pollBusy = false;
  let liveFails = 0;
  let liveBackoffUntil = 0;
  let chartInFlight = false;
  let lastChartPullKey = "";
  let lastChartPullAt = 0;
  let lastChartKey = "";
  let selectedTf = (function () {
    const v = localStorage.getItem("desk_tf") || "1m";
    return (v === "1m" || v === "5m" || v === "15m") ? v : "1m";
  })();
  let selectedPerpsTf = (function () {
    const v = localStorage.getItem("desk_perps_tf") || "15m";
    return (v === "1m" || v === "5m" || v === "15m") ? v : "15m";
  })();
  const perpsCandleCache = {};
  const perpsChartState = {};
  let perpsChartTick = 0;
  function loadPerpsTfMap() {
    try { return JSON.parse(localStorage.getItem("desk_perps_tf_map") || "{}") || {}; }
    catch (e) { return {}; }
  }
  function perpsChartKey(o, prefix, i) {
    const coin = hlCoin((o && (o.market || o.coin)) || "");
    const open = String((o && o.status) || "").toLowerCase() !== "closed";
    return (prefix || "perps") + ":" + coin + ":" + (open ? "open" : "last") + ":" + String(i || 0);
  }
  function getPerpsTf(key) {
    const v = loadPerpsTfMap()[key] || selectedPerpsTf || "15m";
    return (v === "1m" || v === "5m" || v === "15m") ? v : "15m";
  }
  function setPerpsTf(key, tf) {
    const m = loadPerpsTfMap();
    m[key] = tf;
    localStorage.setItem("desk_perps_tf_map", JSON.stringify(m));
    localStorage.setItem("desk_perps_tf", tf);
    selectedPerpsTf = tf;
  }
  function perpsTfSecs(tf) {
    return tf === "1m" ? 60 : (tf === "5m" ? 300 : 900);
  }
  function candleCountdown(tf, nowMs) {
    const sec = perpsTfSecs(tf || "15m");
    const now = (nowMs || Date.now()) / 1000;
    const left = Math.max(0, Math.floor(Math.floor(now / sec) * sec + sec - now));
    return String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0");
  }
  function chartPx(v) {
    const x = Number(v);
    if (!isFinite(x)) return "—";
    const a = Math.abs(x);
    if (a >= 1000) return x.toFixed(0);
    if (a >= 100) return x.toFixed(2);
    if (a >= 1) return x.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
    if (a >= 0.01) return x.toFixed(5);
    return x.toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  let tradesTab = localStorage.getItem("desk_trades_tab") || "closed";
  let uiBound = false;

  function fetchTimeout(url, ms, opts) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms || 10000);
    return fetch(url, Object.assign({ cache: "no-store", signal: ctrl.signal }, opts || {}))
      .finally(() => clearTimeout(t));
  }

  function dataPath() {
    const q = new URLSearchParams(location.search).get("d");
    const hash = (location.hash || "").replace(/^#/, "");
    let fromHash = null;
    if (hash.startsWith("d=")) {
      const cut = hash.search(/[&/]/);
      fromHash = decodeURIComponent(cut === -1 ? hash.slice(2) : hash.slice(2, cut));
    }
    const v = fromHash || q;
    if (v && v.length >= 20) {
      localStorage.setItem(LS_KEY, v);
      return v;
    }
    return localStorage.getItem(LS_KEY);
  }

  function showPathPrompt() {
    const root = document.getElementById("app") || document.body;
    root.innerHTML = `<div class="gate">
      <div class="brand" style="justify-content:center;margin-bottom:8px">olli81</div>
      <h1>Zugang einrichten</h1>
      <p>Füge den Zugangscode aus dem Chat ein. Das ist nur einmal nötig.</p>
      <input id="dpIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Zugangscode">
      <button id="dpBtn">SPEICHERN</button>
    </div>`;
    document.getElementById("dpBtn").onclick = () => {
      let v = (document.getElementById("dpIn").value || "").trim();
      const m = v.match(/[#&?]d=([^&]+)/); if (m) v = decodeURIComponent(m[1]);
      if (v.length < 20) return;
      localStorage.setItem(LS_KEY, v);
      location.href = location.pathname + location.search.replace(/[?&]d=[^&]*/g, "");
      location.reload();
    };
  }

  async function load() {
    if (window.__DESK_PREVIEW__) return;
    const dp = dataPath();
    if (!dp) { showPathPrompt(); return; }
    const url = `d/${encodeURIComponent(dp)}/state.json?ts=${Date.now()}`;
    try {
      const r = await fetchTimeout(url, 12000);
      if (!r.ok) throw new Error("HTTP " + r.status);
      state = await r.json();
      error = null;
      desk = keepChart((state && state.desk) || desk);
      if (lastTick) applyTick(lastTick);
      stateFreshAt = Date.now();
    } catch (e) {
      if (!desk) error = "state.json konnte nicht geladen werden.";
    }
    render();
  }

  function liveFresh() { return liveOk && liveLast && (Date.now() - liveLast) < 15000; }

  async function discoverLiveOrigin() {
    try {
      const r = await fetchTimeout(LIVE_JSON + "?ts=" + Date.now(), 8000);
      if (r.ok) {
        const j = await r.json();
        const origin = j && j.origin ? String(j.origin).replace(/\/$/, "") : "";
        if (/^https:\/\/[a-z0-9.-]+$/i.test(origin)) {
          liveOrigin = origin;
          localStorage.setItem("desk_live_origin", origin);
          return origin;
        }
      }
    } catch (e) { /* keep last */ }
    return liveOrigin;
  }


  function keepChart(d) {
    if (!d) return d;
    if (!hasOpen(d)) {
      d.candles = [];
      return d;
    }
    if (d.candles && d.candles.length >= 2 && d.coin) {
      lastGoodChart = { candles: d.candles, coin: d.coin, tf: d.tf, chart_status: d.chart_status || (d.coin && d.coin.status) };
      return d;
    }
    if (lastGoodChart) {
      d.candles = lastGoodChart.candles;
      d.tf = d.tf || lastGoodChart.tf;
      if (!d.coin || !d.coin.mint) d.coin = lastGoodChart.coin;
      if (!d.chart_status && lastGoodChart.chart_status) d.chart_status = lastGoodChart.chart_status;
      if (d.coin && !d.coin.status) d.coin.status = lastGoodChart.chart_status;
    }
    return d;
  }

  function applyTick(tick) {
    if (!tick) return;
    lastTick = tick;
    if (!desk) desk = {};
    if (tick.ts && state) state.ts = tick.ts;
    const s = tick.strategy || {};
    const incomingMode = s.mode ? String(s.mode).toLowerCase() : null;
    const prevMode = String(desk.mode || "").toLowerCase();
    const modeChanged = !!(incomingMode && prevMode && incomingMode !== prevMode);
    if (modeChanged) {
      lastGoodChart = null;
      lastChartKey = "";
      lastChartPullKey = "";
      desk.candles = [];
      desk.open = [];
      desk.trades = [];
      desk.equity_curve = [];
      desk.phase_line = "PHASE: SCANNING";
      desk._chartMintDirty = true;
    }
    if (s.equity != null) desk.equity = s.equity;
    if (s.pot_cash != null) desk.pot_cash = s.pot_cash;
    if (s.pot_start != null) desk.pot_start = s.pot_start;
    if (s.unrealized != null) desk.unrealized = s.unrealized;
    if (s.pnl_total != null) desk.pnl_total = s.pnl_total;
    else if (s.equity != null && desk.pot_start) desk.pnl_total = Math.round((s.equity - desk.pot_start) * 100) / 100;
    if (s.multiple != null) desk.multiple = s.multiple;
    if (s.trades_n != null) desk.trades_n = s.trades_n;
    if (s.wins != null) desk.wins = s.wins;
    if (s.losses != null) desk.losses = s.losses;
    if (s.equity_curve) desk.equity_curve = s.equity_curve;
    if (incomingMode) desk.mode = incomingMode;
    if (s.open) {
      const prevMint = (desk.open && desk.open[0] && desk.open[0].mint) || "";
      desk.open = s.open;
      const nowMint = (desk.open[0] && desk.open[0].mint) || "";
      if (nowMint !== prevMint) desk._chartMintDirty = true;
    } else if (modeChanged) {
      desk.open = [];
    }
    if (s.unrealized == null && desk.open && desk.open.length) {
      let u = 0, any = false;
      desk.open.forEach((o) => { if (o && o.pnl != null) { u += Number(o.pnl); any = true; } });
      if (any) desk.unrealized = Math.round(u * 100) / 100;
    }
    if (!desk.open || !desk.open.length) desk.unrealized = 0;
    if (s.closed) desk.trades = s.closed.map((row) => rememberImgs(Object.assign({}, row)));
    else if (modeChanged) desk.trades = [];
    if (s.rules) desk.rules = s.rules;
    if (s.phase_line) desk.phase_line = s.phase_line;
    else if (modeChanged) desk.phase_line = "PHASE: SCANNING";
    if (tick.coin) desk.coin = mergeCoin(desk.coin, tick.coin);
    if (tick.market_mode) desk.market_mode = Object.assign({}, desk.market_mode || {}, tick.market_mode);
    if (tick.copy) desk.copy = Object.assign({}, desk.copy || {}, tick.copy);
    if (tick.check && tick.check.mint) {
      const open = hasOpen(desk) || hasOpen(tick.strategy);
      if (!open) {
        const prev = desk.coin || {};
        const same = prev.mint === tick.check.mint;
        const chk = tick.check;
        desk.coin = mergeCoin(prev, {
          mint: chk.mint, name: chk.name || prev.name, symbol: chk.symbol || prev.symbol,
          status: chk.status, image: chk.image, images: chk.images,
          mc_src: chk.mc_src || prev.mc_src
        });
        if (posNum(chk.px) || chk.px === 0) desk.coin.px = chk.px;
        if (posNum(chk.mc)) { desk.coin.mc = chk.mc; if (chk.mc_src) desk.coin.mc_src = chk.mc_src; }
        if (posNum(chk.liq)) desk.coin.liq = chk.liq;
        if (posNum(chk.vol24)) desk.coin.vol24 = chk.vol24;
        desk.chart_status = chk.status || desk.chart_status;
        desk.candles = [];
        desk._chartMintDirty = false;
      }
    }
    if (tick.pipeline || tick.crew_pipeline) {
      const pl = tick.pipeline || tick.crew_pipeline;
      desk.pipeline = pl;
      desk.vote = Object.assign({}, desk.vote || {}, {
        mint: pl.mint, name: pl.name || (desk.vote && desk.vote.name), symbol: pl.symbol || (desk.vote && desk.vote.symbol),
        image: pl.image || (desk.vote && desk.vote.mint === pl.mint ? desk.vote.image : "") || (desk.coin && desk.coin.mint === pl.mint ? desk.coin.image : ""),
        images: pl.images || (desk.vote && desk.vote.mint === pl.mint ? desk.vote.images : null) || (desk.coin && desk.coin.mint === pl.mint ? desk.coin.images : null),
        ts: pl.ts, kind: pl.verdict || pl.kind, reason: pl.reason, score: pl.score, strat: pl.strat,
        status: pl.status || pl.verdict, source: "crew", candidates: pl.candidates
      });
      if (Array.isArray(pl.stages) || Array.isArray(tick.agents)) {
        desk.agents = normalizeAgents({ agents: pl.stages || tick.agents, pipeline: pl, vote: desk.vote });
      }
    }
    if (tick.copyv || tick.trend) {
      desk.x = Object.assign({}, desk.x || {});
      if (tick.copyv) desk.x.copy_view = tick.copyv;
      if (tick.trend) desk.x.trend = tick.trend;
    }
    if (tick.pipeline && tick.pipeline.rules) { desk.pipeline = Object.assign({}, desk.pipeline || {}, tick.pipeline); }
    if (tick.perps && typeof tick.perps === "object") {
      desk.perps = Object.assign({}, desk.perps || {}, tick.perps);
    }
    if (tick.v2 && typeof tick.v2 === "object") {
      desk.v2 = Object.assign({}, desk.v2 || {}, tick.v2);
    }
    if (tick.live && typeof tick.live === "object") {
      desk.live = tick.live;
    }
  }

  function yn(v) {
    if (v === true || v === 1 || v === "1" || v === "+" || v === "yes" || v === "true") return true;
    if (v === false || v === 0 || v === "0" || v === "-" || v === "no" || v === "false") return false;
    return null;
  }

  function eyeStatus(kind) {
    kind = String(kind || "").toLowerCase();
    if (kind === "buy") return "passed · buy";
    if (kind === "filter") return "failed · filter";
    if (!kind || kind === "idle") return "idle";
    return "failed · skip";
  }

  function money(n, d) {
    if (n == null || !isFinite(n)) return "—";
    const digits = d == null ? 2 : d;
    const abs = Math.abs(n);
    return (n < 0 ? "−" : "") + "$" + abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  function moneySign(n) {
    if (n == null || !isFinite(n)) return "—";
    const sign = n > 0 ? "+" : n < 0 ? "−" : "";
    return sign + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function compact(n) {
    if (n == null || !isFinite(n)) return "—";
    const a = Math.abs(n);
    const s = n < 0 ? "−" : "";
    if (a >= 1e9) return s + "$" + (a / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return s + "$" + (a / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return s + "$" + (a / 1e3).toFixed(1) + "K";
    return s + "$" + a.toFixed(0);
  }
  const mcMemo = {};
  function posNum(v) {
    const n = Number(v);
    return (v != null && isFinite(n) && n > 0) ? n : null;
  }
  function rememberMc(coin) {
    if (!coin || !coin.mint) return coin;
    const got = posNum(coin.mc);
    if (got) {
      mcMemo[coin.mint] = { mc: got, src: coin.mc_src || (mcMemo[coin.mint] && mcMemo[coin.mint].src) };
    } else if (mcMemo[coin.mint]) {
      coin.mc = mcMemo[coin.mint].mc;
      coin.mc_src = coin.mc_src || mcMemo[coin.mint].src || "cache";
    }
    return coin;
  }
  function hasOpen(d) {
    return !!(d && d.open && d.open.length);
  }
  function mcMetric(coin) {
    const c = rememberMc(coin || {});
    const src = c.mc_src ? `<small class="mc-src">${esc(c.mc_src)}</small>` : "";
    return `<span>MC <b>${compact(c.mc)}</b>${src}</span>`;
  }
  const imgMemo = {};
  function imgList(obj) {
    if (!obj) return [];
    const mint = obj.mint;
    const raw = [].concat(obj.images || [], obj.image ? [obj.image] : [], (mint && imgMemo[mint] && imgMemo[mint].images) || []);
    const out = [];
    raw.forEach((u) => {
      if (typeof u === "string" && /^https:\/\//.test(u) && out.indexOf(u) < 0) out.push(u);
    });
    return out;
  }
  function rememberImgs(obj) {
    if (!obj || !obj.mint) return obj;
    const imgs = imgList(obj);
    if (imgs.length) {
      imgMemo[obj.mint] = { images: imgs, image: imgs[0] };
      obj.images = imgs;
      obj.image = obj.image || imgs[0];
    } else if (imgMemo[obj.mint]) {
      obj.images = imgMemo[obj.mint].images;
      obj.image = obj.image || imgMemo[obj.mint].image;
    }
    return obj;
  }
  function initialsOf(obj) {
    const nm = (obj && (obj.symbol || obj.name)) || "•";
    return String(nm).replace(/^\$/, "").slice(0, 2).toUpperCase() || "•";
  }
  function avatarHtml(obj, cls) {
    const o = rememberImgs(obj || {});
    const initials = initialsOf(o);
    const urls = imgList(o);
    const klass = cls ? " class=\"" + cls + "\"" : "";
    if (!urls.length) return esc(initials);
    const rest = urls.slice(1).join("|");
    return `<img${klass} src="${esc(urls[0])}" alt="" data-alts="${esc(rest)}" data-initials="${esc(initials)}" onerror="window.__deskImgErr&&window.__deskImgErr(this)">`;
  }
  window.__deskImgErr = function (el) {
    if (!el) return;
    const alts = (el.getAttribute("data-alts") || "").split("|").filter(Boolean);
    if (alts.length) {
      el.setAttribute("data-alts", alts.slice(1).join("|"));
      el.src = alts[0];
      return;
    }
    const span = document.createElement("span");
    span.textContent = el.getAttribute("data-initials") || "•";
    el.replaceWith(span);
  };
  function mergeCoin(prev, nxt) {
    prev = prev || {};
    nxt = nxt || {};
    const out = Object.assign({}, prev, nxt);
    const imgs = imgList(nxt).concat(imgList(prev));
    const seen = [];
    imgs.forEach((u) => { if (seen.indexOf(u) < 0) seen.push(u); });
    if (seen.length) {
      out.images = seen;
      out.image = (typeof nxt.image === "string" && nxt.image) ? nxt.image : (prev.image || seen[0]);
    } else {
      out.image = prev.image || nxt.image || null;
      out.images = prev.images || nxt.images;
    }
    rememberImgs(out);
    rememberMc(out);
    return out;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function clockNow() {
    return new Date().toLocaleTimeString("de-DE", { timeZone: TZ, hour12: false });
  }
  function parseTs(ts) {
    if (ts == null || ts === "") return null;
    if (typeof ts === "number") {
      const n = Number(ts);
      const d = new Date(n < 1e12 ? n * 1000 : n);
      return isNaN(d.getTime()) ? null : d;
    }
    const s = String(ts).trim();
    if (!s) return null;
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }
  function tsMs(ts) {
    const d = parseTs(ts);
    return d ? d.getTime() : 0;
  }
  function hhmm(ts) {
    const d = parseTs(ts);
    if (!d) return "";
    try {
      return d.toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
    } catch (e) { return ""; }
  }
  function dayTime(ts) {
    const d = parseTs(ts);
    if (!d) return "";
    try {
      const parts = new Intl.DateTimeFormat("de-DE", {
        timeZone: TZ, day: "2-digit", month: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(d);
      const get = (typ) => ((parts.find((p) => p.type === typ) || {}).value || "");
      const out = get("day") + "." + get("month") + ". " + get("hour") + ":" + get("minute");
      return /\d/.test(out) ? out : hhmm(ts);
    } catch (e) { return hhmm(ts); }
  }
  function shortMint(m) {
    if (!m) return "";
    const raw = String(m).replace(/`/g, "").trim();
    const s = raw.replace(/[.…]+$/g, "");
    if (!s) return "";
    if (raw.indexOf("…") >= 0 || s.length <= 12) return raw;
    if (/pump$/i.test(s)) return s.slice(0, 4) + "…pump";
    return s.slice(0, 4) + "…" + s.slice(-4);
  }
  function coinLabel(e, d) {
    if (!e) return "";
    let name = String(e.name || "").replace(/\s+\((paper|LIVE|live)\)$/i, "").trim();
    let title = String(e.title || "").replace(/\s+\((paper|LIVE|live)\)$/i, "").trim();
    if (title.indexOf(" · ") >= 0) title = title.split(" · ")[0].trim();
    if (!name) name = title;
    let symbol = String(e.symbol || "").replace(/^\$/, "").trim();
    const mint = e.mint || "";
    const pool = [].concat((d && d.trades) || [], (d && d.open) || []);
    if (d && d.coin) pool.push(d.coin);
    if (d && d.checked) pool.push(d.checked);
    if (d && d.vote) pool.push(d.vote);
    if (mint) {
      const hit = pool.find((x) => x && x.mint && x.mint === mint);
      if (hit) {
        if (!name) name = String(hit.name || "").trim();
        if (!symbol) symbol = String(hit.symbol || "").replace(/^\$/, "").trim();
      }
    }
    if (name && symbol) {
      return name + " ($" + symbol + ")";
    }
    if (name) return name;
    if (symbol) return "$" + symbol;
    const blob = String((e.text || "") + " " + (e.title || ""));
    const bm = blob.match(/`([1-9A-HJ-NP-Za-km-z]{4,44})(…|\.\.\.)?`/);
    if (bm) return bm[1] + (bm[2] ? "…" : "");
    if (mint) return shortMint(mint);
    return "";
  }

  function spark(curve, up) {
    if (!curve || curve.length < 2) {
      return `<svg viewBox="0 0 200 54" preserveAspectRatio="none"><path d="M0 40 H200" fill="none" stroke="${up ? "#30d158" : "#5c6578"}" stroke-width="2"/></svg>`;
    }
    const vals = curve.map((p) => Number(p.v)).filter(isFinite);
    const min = Math.min(...vals), max = Math.max(...vals);
    const span = Math.max(1e-9, max - min);
    const w = 200, h = 54, pad = 4;
    const pts = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return x.toFixed(1) + "," + y.toFixed(1);
    });
    const last = pts[pts.length - 1].split(",");
    const color = up ? "#30d158" : (vals[vals.length - 1] < vals[0] ? "#ff453a" : "#30d158");
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <path d="M${pts.join(" L")}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="3.2" fill="${color}"/>
    </svg>`;
  }

  function chartLevels(d) {
    const open = (d && d.open && d.open[0]) || null;
    const rules = (d && d.rules) || { tp: [4, 10, 20], trail: 40, stop: 25, timer: 75 };
    if (!open || open.entry == null) return { rules: rules, open: null, lines: [] };
    const entry = Number(open.entry);
    const lv = open.levels || {};
    const tps = lv.tps || open.tp_px || (rules.tp || []).map((m) => entry * Number(m));
    const lines = [];
    const add = (key, label, price, color) => {
      if (price == null || !isFinite(price)) return;
      lines.push({ key, label, price: Number(price), color });
    };
    add("entry", "Entry", lv.entry != null ? lv.entry : entry, "#64d2ff");
    add("sl", "SL", lv.stop != null ? lv.stop : entry * (1 - Number(rules.stop) / 100), "#ff453a");
    (tps || []).forEach((px, i) => add("tp" + (i + 1), "TP" + (i + 1), px, ["#30d158", "#ffd60a", "#bf5af2"][i] || "#bf5af2"));
    if (lv.trail_active || open.trail_active) {
      add("trail", "Trail", lv.trail != null ? lv.trail : open.trail_px, "#ff9f0a");
    }
    return { rules, open, lines, timerLeft: open.timer_left };
  }

  function drawChart(canvas, candles, d) {
    if (!canvas || !candles || candles.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 20 || h < 20) return;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const padL = 8, padR = 58, padT = 16, padB = 22;
    const lows = candles.map((c) => c.l), highs = candles.map((c) => c.h);
    let min = Math.min(...lows), max = Math.max(...highs);
    const ov = chartLevels(d || desk || {});
    const near = [];
    ov.lines.forEach((ln) => {
      // include entry, sl, trail, and the next unused TP so the scale stays usable
      if (ln.key === "entry" || ln.key === "sl" || ln.key === "trail") near.push(ln.price);
    });
    const nextTp = ov.lines.find((ln) => ln.key.indexOf("tp") === 0 && max * 1.15 >= ln.price);
    if (nextTp) near.push(nextTp.price);
    if (near.length) {
      min = Math.min(min, ...near);
      max = Math.max(max, ...near);
    }
    const span = Math.max(1e-12, max - min) * 1.04;
    const mid = (max + min) / 2;
    min = mid - span / 2; max = mid + span / 2;
    const n = candles.length;
    const cw = (w - padL - padR) / n;
    const y = (v) => padT + (1 - (v - min) / (max - min)) * (h - padT - padB);
    // gridlines on
    ctx.strokeStyle = "rgba(255,255,255,.16)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#8b93a7";
    ctx.font = "11px Inter, sans-serif";
    ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const v = min + (max - min) * (i / 4);
      const yy = y(v);
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
      ctx.fillText(v >= 1 ? v.toFixed(2) : v.toPrecision(3), w - 6, yy + 3);
    }
    ctx.strokeStyle = "rgba(255,255,255,.08)";
    const step = Math.max(1, Math.round(n / 6));
    for (let i = 0; i < n; i += step) {
      const x = padL + (i + 0.5) * cw;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, h - padB); ctx.stroke();
    }
    candles.forEach((c, i) => {
      const x = padL + (i + 0.5) * cw;
      const up = c.c >= c.o;
      ctx.strokeStyle = up ? "#30d158" : "#ff453a";
      ctx.fillStyle = up ? "#30d158" : "#ff453a";
      ctx.beginPath();
      ctx.moveTo(x, y(c.h));
      ctx.lineTo(x, y(c.l));
      ctx.stroke();
      const body = Math.max(1.2, Math.abs(y(c.c) - y(c.o)));
      const top = Math.min(y(c.o), y(c.c));
      const bw = Math.max(1.5, Math.min(8, cw * 0.62));
      ctx.fillRect(x - bw / 2, top, bw, body);
    });
    // strategy overlay
    ov.lines.forEach((ln) => {
      const yy = y(ln.price);
      if (yy < padT - 2 || yy > h - padB + 2) return;
      ctx.strokeStyle = ln.color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ln.color;
      ctx.textAlign = "left";
      ctx.font = "10px Inter, sans-serif";
      const tag = ln.label + " " + (ln.price >= 1 ? ln.price.toFixed(4) : ln.price.toPrecision(4));
      ctx.fillRect(padL, yy - 7, ctx.measureText(tag).width + 8, 13);
      ctx.fillStyle = "#0b0f16";
      ctx.fillText(tag, padL + 4, yy + 3);
    });
    if (ov.open && ov.timerLeft != null) {
      ctx.fillStyle = "#e8ecf5";
      ctx.font = "11px Inter, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("TIMER " + Math.max(0, Math.round(ov.timerLeft)) + "m", padL + 4, padT - 4);
    }
    ctx.fillStyle = "#5c6578";
    ctx.textAlign = "center";
    const first = candles[0], last = candles[candles.length - 1];
    const fmt = (ts) => {
      const dte = new Date(ts * 1000);
      return dte.toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
    };
    if (first && first.t) ctx.fillText(fmt(first.t), padL + 20, h - 6);
    if (last && last.t) ctx.fillText(fmt(last.t), w - padR - 8, h - 6);
  }


  const AGENT_META = {
    "Scanner": { label: "SCANNER", color: "#3ad0c8" },
    "Auditor": { label: "AUDITOR", color: "#ff9f0a" },
    "Holder Watch": { label: "HOLDER WATCH", color: "#5ac8fa" },
    "Social": { label: "SOCIAL", color: "#ff7ad9" },
    "Analyst": { label: "ANALYST", color: "#bf5af2" },
    "Skeptic": { label: "SKEPTIC", color: "#ffd60a" },
    "Strat": { label: "STRAT", color: "#30d158" },
    "Sizer": { label: "SIZER", color: "#ff9f0a" },
    "Executor": { label: "EXEC / GUARD", color: "#ff453a" }
  };
  const RING_R = 34;
  const RING_C = 2 * Math.PI * RING_R;

  function robotFace(name) {
    /* Original inline robot faces (not copied logos). Each is a distinct Grok-Bot-style head. */
    name = FACE_ALIAS[name] || name;
    if (name === "gmgn-skills") {
      /* SCANNER — cyan, classic silver head + antenna */
      return `<svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="34" r="18.5" fill="#cfd3dc"/>
        <circle cx="32" cy="34" r="18.5" fill="none" stroke="#9aa1ae" stroke-width="1.2"/>
        <rect x="30.2" y="8" width="3.6" height="8" rx="1.2" fill="#9aa1ae"/>
        <circle cx="32" cy="7.2" r="3.1" fill="#3ad0c8"/>
        <ellipse cx="16.5" cy="34" rx="3.2" ry="4.2" fill="#b4b9c4"/>
        <ellipse cx="47.5" cy="34" rx="3.2" ry="4.2" fill="#b4b9c4"/>
        <rect x="20" y="28" width="24" height="11" rx="5.5" fill="#1a222c"/>
        <circle cx="26.5" cy="33.5" r="3.1" fill="#3ad0c8"/>
        <circle cx="37.5" cy="33.5" r="3.1" fill="#3ad0c8"/>
        <path d="M27 44c2.4 2.2 7.6 2.2 10 0" fill="none" stroke="#5c6470" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
    }
    if (name === "tradingview-mcp") {
      /* CHART READER — orange, round glasses */
      return `<svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="34" r="18.5" fill="#d4c6b0"/>
        <circle cx="32" cy="34" r="18.5" fill="none" stroke="#b89a6a" stroke-width="1.2"/>
        <ellipse cx="16.5" cy="34" rx="3.2" ry="4.2" fill="#c4b49a"/>
        <ellipse cx="47.5" cy="34" rx="3.2" ry="4.2" fill="#c4b49a"/>
        <circle cx="24.5" cy="33" r="7.2" fill="none" stroke="#ff9f0a" stroke-width="2.2"/>
        <circle cx="39.5" cy="33" r="7.2" fill="none" stroke="#ff9f0a" stroke-width="2.2"/>
        <path d="M31.7 33h.6" stroke="#ff9f0a" stroke-width="2" stroke-linecap="round"/>
        <circle cx="24.5" cy="33" r="2.5" fill="#2a1f10"/>
        <circle cx="39.5" cy="33" r="2.5" fill="#2a1f10"/>
        <circle cx="25.2" cy="32.3" r="0.8" fill="#ffe0a8"/>
        <circle cx="40.2" cy="32.3" r="0.8" fill="#ffe0a8"/>
        <path d="M27 44.5c2.2 1.8 7.8 1.8 10 0" fill="none" stroke="#6a5840" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
    }
    if (name === "timesfm") {
      /* FORECASTER — pink hood / bob */
      return `<svg viewBox="0 0 64 64" aria-hidden="true">
        <path d="M14 36c0-14 8-24 18-24s18 10 18 24c0 3-1 8-3 11-4 2-9 3-15 3s-11-1-15-3c-2-3-3-8-3-11z" fill="#f3a4d4"/>
        <path d="M14 36c0-14 8-24 18-24s18 10 18 24" fill="none" stroke="#e078b4" stroke-width="1.2"/>
        <circle cx="32" cy="36" r="14.5" fill="#ece4ea"/>
        <ellipse cx="26" cy="35.5" rx="3.3" ry="3.8" fill="#ff7ad9"/>
        <ellipse cx="38" cy="35.5" rx="3.3" ry="3.8" fill="#ff7ad9"/>
        <circle cx="26.7" cy="34.6" r="1" fill="#fff"/>
        <circle cx="38.7" cy="34.6" r="1" fill="#fff"/>
        <path d="M28 44c1.8 1.4 6.2 1.4 8 0" fill="none" stroke="#b0709a" stroke-width="1.5" stroke-linecap="round"/>
      </svg>`;
    }
    if (name === "ai-hedge-fund") {
      /* RISK MANAGER — red, stern angled brows */
      return `<svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="34" r="18.5" fill="#b8bac2"/>
        <circle cx="32" cy="34" r="18.5" fill="none" stroke="#8e9098" stroke-width="1.2"/>
        <rect x="18" y="22" width="28" height="4" rx="1" fill="#6a6e76"/>
        <ellipse cx="16.5" cy="34" rx="3.2" ry="4.2" fill="#9a9da6"/>
        <ellipse cx="47.5" cy="34" rx="3.2" ry="4.2" fill="#9a9da6"/>
        <path d="M21 28l9 3" stroke="#ff453a" stroke-width="2.3" stroke-linecap="round"/>
        <path d="M43 28l-9 3" stroke="#ff453a" stroke-width="2.3" stroke-linecap="round"/>
        <rect x="22" y="31.5" width="8" height="5" rx="1.2" fill="#1a1516"/>
        <rect x="34" y="31.5" width="8" height="5" rx="1.2" fill="#1a1516"/>
        <rect x="24" y="33" width="4" height="2.2" rx="0.6" fill="#ff453a"/>
        <rect x="36" y="33" width="4" height="2.2" rx="0.6" fill="#ff453a"/>
        <path d="M28 45h8" stroke="#5a4a4a" stroke-width="1.8" stroke-linecap="round"/>
      </svg>`;
    }
    /* BULL VS BEAR — purple tint, one horn + one rounded ear */
    return `<svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="35" r="18.2" fill="#c8b4e6"/>
      <circle cx="32" cy="35" r="18.2" fill="none" stroke="#9b7cc8" stroke-width="1.2"/>
      <path d="M18 20c-1-6 6-9 9-4" fill="none" stroke="#bf5af2" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M42 16c4-1 8 4 5 9" fill="#a57ad8"/>
      <ellipse cx="17" cy="35" rx="3.2" ry="4.2" fill="#b49cd4"/>
      <ellipse cx="47" cy="35" rx="3.2" ry="4.2" fill="#b49cd4"/>
      <rect x="20" y="30" width="24" height="10" rx="5" fill="#2a1840"/>
      <circle cx="26.5" cy="35" r="2.8" fill="#e2c8ff"/>
      <circle cx="37.5" cy="35" r="2.8" fill="#e2c8ff"/>
      <path d="M27 45c2.4 2.4 7.6 2.4 10 0" fill="none" stroke="#6a4a90" stroke-width="1.6" stroke-linecap="round"/>
    </svg>`;
  }

  function badgeSvg(status) {
    if (status === "pass") {
      return `<span class="agent-badge pass" aria-label="pass"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="9" fill="#30d158"/><path d="M5 9.3l2.6 2.5 5.5-5.7" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
    }
    if (status === "fail") {
      return `<span class="agent-badge fail" aria-label="fail"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="9" fill="#ff453a"/><path d="M6 6l6 6M12 6l-6 6" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg></span>`;
    }
    if (status === "abstain") {
      return `<span class="agent-badge abstain" aria-label="abstain"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="9" fill="#ffd60a"/><path d="M5.5 9h7" fill="none" stroke="#1a1200" stroke-width="2.1" stroke-linecap="round"/></svg></span>`;
    }
    return `<span class="agent-badge empty" aria-hidden="true"></span>`;
  }

  function agentStatusOf(a, vote) {
    if (a && (a.status === "abstain" || a.abstain || a.mark === "=")) return "abstain";
    if (a && (a.status === "wait" || a.status === "waiting" || a.status === "pending")) return "pending";
    if (a && a.status) return a.status;
    const y = yn(a && (a.yes != null ? a.yes : a.mark));
    if (y === true) return "pass";
    if (y === false) return "fail";
    if (vote && vote.kind === "running") return "pending";
    return "idle";
  }

  function ringProgress(a, now) {
    const st = agentStatusOf(a);
    if (st === "pass" || st === "fail" || st === "abstain") return 1;
    if (st !== "running") return 0;
    const exp = Number(a && a.expected_s) || 10;
    let t0 = Number(a && a.started_at) || 0;
    if (!t0) return 0.08;
    if (t0 > 1e12) t0 = t0 / 1000;
    const startMs = t0 * 1000;
    const p = ((now || Date.now()) - startMs) / (Math.max(exp, 0.5) * 1000);
    return Math.max(0.06, Math.min(0.92, p));
  }

  function setRingEl(bar, p, status, color) {
    if (!bar) return;
    const offset = RING_C * (1 - p);
    bar.style.strokeDasharray = String(RING_C);
    bar.style.strokeDashoffset = String(offset);
    bar.style.stroke = (status === "fail") ? "#ff453a" : (status === "abstain" ? "#ffd60a" : color);
  }

  function agentLabelHtml(label) {
    const parts = String(label || "").trim().split(/\s+/);
    if (parts.length < 2) return esc(label);
    const rest = parts.pop();
    return esc(parts.join(" ")) + '<span class="agent-br"> </span>' + esc(rest);
  }

  function agentsCardHtml(vote, agents, d) {
    vote = vote || {};
    const nm = vote.symbol || vote.name || ((d && d.coin && (d.coin.symbol || d.coin.name)) || "—");
    if (d && d.coin && vote.mint && d.coin.mint === vote.mint) {
      vote = Object.assign({}, vote, { image: vote.image || d.coin.image, images: vote.images || d.coin.images, mint: vote.mint || d.coin.mint });
    }
    const rows = (agents && agents.length ? agents : AGENTS.map((n) => ({ name: n, yes: null, status: "idle" })));
    const yesN = rows.filter((a) => agentStatusOf(a, vote) === "pass").length;
    const failN = rows.filter((a) => agentStatusOf(a, vote) === "fail").length;
    const doneN = rows.filter((a) => { const s = agentStatusOf(a, vote); return s === "pass" || s === "fail" || s === "abstain"; }).length;
    const score = (vote.score != null ? vote.score : (d && d.pipeline && d.pipeline.score));
    const strat = vote.strat || (d && d.pipeline && d.pipeline.strat) || "";
    let cap = "idle";
    let capCls = "";
    const kind = String(vote.kind || vote.verdict || vote.status || "");
    if (kind === "running" || kind === "wait") {
      cap = (vote.reason ? String(vote.reason).slice(0, 48) : "waiting for data");
      capCls = "run";
    }
    else if (kind === "trade" || kind === "buy" || kind === "paper") { cap = "passed · " + (strat || "paper"); capCls = "pass"; }
    else if (kind === "kill" || kind === "fail" || kind === "skip") { cap = "killed" + (vote.reason ? " · " + String(vote.reason).slice(0, 42) : ""); capCls = "fail"; }
    else if (doneN && failN) { cap = "killed" + (vote.reason ? " · " + String(vote.reason).slice(0, 42) : ""); capCls = "fail"; }
    else if (doneN === rows.length && rows.length && !failN) { cap = "passed" + (strat ? " · " + strat : ""); capCls = "pass"; }
    else if (vote.reason) { cap = String(vote.reason).slice(0, 48); }
    const scoreLabel = (score != null && score !== "") ? String(score) : String(yesN);
    const scoreDen = (score != null && score !== "") ? " score" : " / " + rows.length;
    const sub = strat ? ("strat · " + strat) : (vote.reason ? String(vote.reason).slice(0, 48) : "pipeline");
    const cells = rows.map((a) => {
      const meta = AGENT_META[a.name] || { label: a.name, color: "#8b93a7" };
      const st = agentStatusOf(a, vote);
      const p = ringProgress(a);
      const color = st === "fail" ? "#ff453a" : (st === "abstain" ? "#ffd60a" : meta.color);
      const off = RING_C * (1 - p);
      const title = [meta.label, st !== "idle" ? st : "", a.why || ""].filter(Boolean).join(" — ");
      return `<div class="agent-cell status-${st}" data-agent="${esc(a.name)}" title="${esc(title)}">
        <div class="agent-orb">
          <svg class="agent-ring" viewBox="0 0 80 80" aria-hidden="true">
            <circle class="track" cx="40" cy="40" r="${RING_R}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="4.5"/>
            <circle class="bar" cx="40" cy="40" r="${RING_R}" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round"
              stroke-dasharray="${RING_C}" stroke-dashoffset="${off}" transform="rotate(-90 40 40)"/>
          </svg>
          <div class="agent-face">${robotFace(a.name)}</div>
          ${badgeSvg(st)}
        </div>
        <div class="agent-label">${agentLabelHtml(meta.label)}</div>
      </div>`;
    }).join("");
    return `<div class="agents-card">
      <div class="agents-head">
        <div>
          <div class="agents-kicker">CREW</div>
          <div class="agents-name">${esc(nm)}</div>
          <div class="agents-cand">${esc(sub)}</div>
        </div>
        <div class="agents-score">
          <div class="vote-score"><span class="score-n${scoreLabel !== "0" ? " on" : ""}">${esc(scoreLabel)}</span><span class="score-den">${esc(scoreDen)}</span></div>
          <div class="vote-cap ${capCls}">${esc(cap)}</div>
        </div>
      </div>
      <div class="agents-row">${cells}</div>
    </div>`;
  }

  let ringTimer = 0;
  function tickRings() {
    const stage = document.getElementById("agents-stage");
    if (!stage) return;
    const vote = (desk && desk.vote) || {};
    const agents = (desk && desk.agents) || [];
    stage.querySelectorAll(".agent-cell").forEach((cell) => {
      const name = cell.getAttribute("data-agent");
      const a = agents.find((x) => x && x.name === name) || { name: name };
      const meta = AGENT_META[name] || { color: "#8b93a7" };
      const st = agentStatusOf(a, vote);
      const p = ringProgress(a);
      setRingEl(cell.querySelector(".bar"), p, st, meta.color);
    });
  }

  function ensureRingTimer() {
    if (ringTimer) return;
    ringTimer = setInterval(tickRings, 120);
  }

  function normStage(s) {
    s = String(s || "").toLowerCase();
    if (!s) return "";
    if (["wait", "waiting", "pending", "running"].includes(s)) return "pending";
    if (["ok", "pass", "passed", "done", "buy"].includes(s)) return "pass";
    if (["fail", "failed", "kill", "killed", "skip", "reject", "rejected", "blocked"].includes(s)) return "fail";
    return s;
  }

  function normalizeAgents(d) {
    const vote = (d && d.vote) || {};
    const raw = ((d && d.pipeline && d.pipeline.stages) || (d && d.agents) || []);
    return AGENTS.map((n) => {
      const a = raw.find((x) => x && (x.name === n || x.agent === n)) || {};
      const abstain = a.status === "abstain" || a.abstain || a.mark === "=" || a.status === "null";
      const y = abstain ? null : yn(a.yes != null ? a.yes : a.mark);
      let st = normStage(a.status);
      if (abstain) st = "abstain";
      else if (!a.status) {
        if (y === true) st = "pass";
        else if (y === false) st = "fail";
        else if (vote.kind === "running" || vote.kind === "wait") st = "pending";
        else st = "idle";
      }
      return {
        name: n, yes: y, why: a.why || a.reason || a.detail || "", mark: abstain ? "=" : a.mark,
        status: st, started_at: a.started_at, finished_at: a.finished_at,
        expected_s: a.expected_s
      };
    });
  }

  function evalKey(vote, agents) {
    vote = vote || {};
    const sig = (agents || []).map((a) => [a.name, a.status || "", a.yes === true ? "1" : a.yes === false ? "0" : "", a.started_at || ""].join(":")).join(",");
    return [vote.mint || "", vote.ts || "", vote.kind || "", sig].join("|");
  }

  let agentShown = { key: "", shownAt: 0 };

  function syncAgents(d) {
    const stage = document.getElementById("agents-stage");
    if (!stage) return;
    const vote = (d && d.pipeline) ? Object.assign({}, d.vote || {}, {
      mint: d.pipeline.mint, name: d.pipeline.name, symbol: d.pipeline.symbol,
      kind: d.pipeline.verdict || d.pipeline.kind, reason: d.pipeline.reason,
      score: d.pipeline.score, strat: d.pipeline.strat, status: d.pipeline.status,
      image: d.pipeline.image, images: d.pipeline.images, ts: d.pipeline.ts
    }) : ((d && d.vote) || {});
    const agents = normalizeAgents(d);
    const html = agentsCardHtml(vote, agents, d);
    const key = evalKey(vote, agents);
    if (agentShown.key === key && stage.querySelector(".agents-card")) {
      tickRings();
      return;
    }
    stage.innerHTML = html;
    stage.classList.add("is-enter");
    agentShown = { key, shownAt: Date.now() };
    ensureRingTimer();
    tickRings();
  }

  function agentList(d) { return ""; }

  function journalRows(d) {
    const ev = d.journal || [];
    if (!ev.length) return `<div class="empty">Noch keine Journal-Zeilen.</div>`;
    return ev.slice(0, 40).map((e) => {
      const kind = e.kind || "note";
      const title = e.title || e.name || "";
      let text = e.text || e.reason || e.debate || "";
      const heading = coinLabel(e, d);
      if (kind === "buy" && text && !heading) text = (e.name || title) + ": " + text;
      const body = text || (!heading ? title : "");
      const titleCore = String(title).split(" · ")[0].trim();
      const headingCore = heading.split(" ($")[0].trim();
      const showTitle = title && kind !== "filter" && titleCore && titleCore.toLowerCase() !== headingCore.toLowerCase();
      return `<div class="jrow">
        ${heading ? `<div class="jcoin">${esc(heading)}</div>` : ""}
        <div class="tm">${esc(hhmm(e.ts))}</div>
        <div class="jt"><span class="kind ${esc(kind)}">${esc(kind.toUpperCase())}</span>${showTitle ? `<span class="k">${esc(title)}</span>` : ""}${esc(body)}</div>
      </div>`;
    }).join("");
  }

  function tradeRows(d) {
    const ev = (d.trades || []).slice().sort((a, b) => tsMs(b.closed_at || b.ts) - tsMs(a.closed_at || a.ts));
    if (!ev.length) return `<div class="empty">Noch keine geschlossenen Trades.</div>`;
    return ev.map((t) => {
      const pnl = t.pnl;
      const up = pnl != null && pnl >= 0;
      const nm = t.symbol || t.name || "Coin";
      return `<div class="trow">
        <div class="tm">${esc(dayTime(t.closed_at || t.ts))}</div>
        <div>
          <div class="jt"><span class="tav">${avatarHtml(t, "tav-img")}</span><span class="kind ${esc(t.kind || "sell")}">${esc((t.kind || "sell").toUpperCase())}</span><span class="k">${esc(nm)}</span></div>
          <div class="tmeta">${esc(t.reason || "")}</div>
        </div>
        <div class="pnl ${up ? "up" : "dn"}">${moneySign(pnl)}</div>
      </div>`;
    }).join("");
  }

  function openRows(d) {
    const ev = (d.open || []).slice().sort((a, b) => tsMs(b.opened_at || b.ts) - tsMs(a.opened_at || a.ts));
    if (!ev.length) return `<div class="empty">Keine offenen Positionen.</div>`;
    return ev.map((t) => {
      const pnl = t.pnl;
      const up = pnl != null && pnl >= 0;
      const nm = t.symbol || t.name || "Coin";
      const left = t.timer_left != null ? Math.max(0, Math.round(t.timer_left)) + "m" : "—";
      return `<div class="trow">
        <div class="tm">${esc(dayTime(t.opened_at || t.ts))}</div>
        <div>
          <div class="jt"><span class="tav">${avatarHtml(t, "tav-img")}</span><span class="kind buy">OPEN</span><span class="k">${esc(nm)}</span></div>
          <div class="tmeta">${esc(t.phase || "")}${t.entry != null ? " · entry " + Number(t.entry).toPrecision(4) : ""} · timer ${esc(left)}</div>
        </div>
        <div class="pnl ${up ? "up" : "dn"}">${moneySign(pnl)}</div>
      </div>`;
    }).join("");
  }

  function staleText() {
    if (liveFresh()) return "";
    const last = Math.max(liveLast || 0, stateFreshAt || 0);
    if (!last) return "Keine Live-Daten — Verbindung wird aufgebaut…";
    const sec = Math.round((Date.now() - last) / 1000);
    if (sec < 20) return "";
    const ago = sec < 90 ? sec + "s" : Math.round(sec / 60) + " min";
    return "Keine Live-Daten · letzte Aktualisierung vor " + ago;
  }

  function paintChart(d) {
    const wrap = document.getElementById("chart-wrap");
    if (!wrap) return;
    const coin = rememberMc(d.coin || {});
    if (!hasOpen(d)) {
      const nm = coin.name || coin.symbol || "Kein Coin";
      const key = "scan|" + (coin.mint || "") + "|" + (coin.mc || "") + "|" + (coin.liq || "") + "|" + (coin.vol24 || "") + "|" + (d.chart_status || coin.status || "") + "|" + imgList(coin).join(" ");
      if (wrap.dataset.empty !== key) {
        const src = coin.mc_src ? `<small class="mc-src">${esc(coin.mc_src)}</small>` : "";
        wrap.innerHTML = `<div class="chart-placeholder">
          <div class="ph-kicker">SCANNING</div>
          <div class="ph-head"><div class="ph-av">${avatarHtml(coin)}</div><div class="ph-name">${esc(nm)}</div></div>
          <div class="ph-meta">
            <span>MC <b>${compact(coin.mc)}</b>${src}</span>
            <span>LIQ <b>${compact(coin.liq)}</b></span>
            <span>24H VOL <b>${compact(coin.vol24)}</b></span>
          </div>
          <div class="ph-status${(d.chart_status || coin.status || "").length > 88 ? " is-long" : ""}" id="ph-status">${esc(d.chart_status || coin.status || "")}</div>
        </div>`;
        wrap.dataset.empty = key;
        lastChartKey = key;
        const st = document.getElementById("ph-status");
        if (st && st.classList.contains("is-long")) {
          st.addEventListener("click", () => st.classList.toggle("is-open"));
        }
      }
      return;
    }
    const has = d.candles && d.candles.length > 1;
    const open = (d.open && d.open[0]) || {};
    const key = ((d.coin && d.coin.mint) || "") + "|" + (d.tf || selectedTf || "") + "|" + (has ? d.candles.length : 0) + "|" + (has ? d.candles[d.candles.length - 1].t || d.candles[d.candles.length - 1][0] : "") + "|" + (open.timer_left != null ? Math.round(open.timer_left) : "") + "|" + (open.peak || "") + "|" + ((open.levels && open.levels.trail_active) || open.trail_active || "");
    if (has) {
      let canvas = document.getElementById("chart");
      if (!canvas) {
        wrap.innerHTML = `<canvas id="chart"></canvas>`;
        canvas = document.getElementById("chart");
        lastChartKey = "";
        delete wrap.dataset.empty;
      }
      if (canvas && key !== lastChartKey) {
        drawChart(canvas, d.candles, d);
        lastChartKey = key;
      }
    } else {
      const msg = "Chart wird geladen… " + (d.chart_status || (d.coin && d.coin.status) || "");
      if (wrap.dataset.empty !== msg) {
        wrap.innerHTML = `<div class="chart-empty"></div>`;
        wrap.querySelector(".chart-empty").textContent = msg;
        wrap.dataset.empty = msg;
        lastChartKey = key;
      }
    }
  }


  function fmtPct(n, d) {
    if (n == null || n === "" || Number.isNaN(Number(n))) return "—";
    const x = Number(n);
    const sign = x > 0 ? "+" : "";
    return sign + x.toFixed(d == null ? 1 : d) + "%";
  }
  function fmtPx(n) {
    if (n == null || Number.isNaN(Number(n))) return "—";
    const x = Number(n);
    if (x >= 1000) return money(x);
    if (x >= 1) return "$" + x.toFixed(2);
    return "$" + x.toPrecision(4);
  }

  function perpsUnix(v) {
    if (v == null || v === "") return 0;
    let sec = 0;
    if (typeof v === "number" && isFinite(v)) sec = v > 1e12 ? v / 1000 : v;
    else {
      const n = Number(v);
      if (isFinite(n) && n > 1e9) sec = n > 1e12 ? n / 1000 : n;
      else {
        const ms = Date.parse(String(v));
        sec = isFinite(ms) ? ms / 1000 : 0;
      }
    }
    return Math.floor(sec) || 0;
  }
  function hlCoin(market) {
    let s = String(market || "").trim().replace(/[-_]?[Pp][Ee][Rr][Pp]$/, "").trim();
    // Hyperliquid memes like kPEPE / kBONK are case-sensitive; KPEPE returns HTTP 500.
    if (/^k[A-Za-z0-9]+$/.test(s)) return "k" + s.slice(1).toUpperCase();
    return s.toUpperCase();
  }
  function perpsPnl(o) {
    if (o && o.pnl != null && isFinite(Number(o.pnl))) return Number(o.pnl);
    const entry = Number(o && o.entry), mark = Number(o && (o.mark != null ? o.mark : o.exit)), size = Number(o && o.size_usd);
    if (![entry, mark, size].every(isFinite) || !entry) return null;
    const side = String((o && o.side) || "").toLowerCase();
    const frac = side === "short" ? (entry - mark) / entry : (mark - entry) / entry;
    return frac * size;
  }
  async function fetchHlCandles(coin, interval, sinceSec) {
    const end = Date.now();
    const minutes = interval === "1m" ? 1 : (interval === "5m" ? 5 : 15);
    const bucket = minutes * 60 * 1000;
    const maxBars = interval === "1m" ? 180 : 120;
    let start = end - bucket * maxBars;
    if (sinceSec && sinceSec * 1000 < start) {
      const cap = bucket * (interval === "1m" ? 360 : 180);
      start = Math.max(end - cap, sinceSec * 1000 - bucket * 8);
    }
    // Hyperliquid rejects non-integer startTime/endTime with HTTP 422 (opened_at can be a fractional unix).
    start = Math.floor(Number(start) || 0);
    const endMs = Math.floor(Number(end) || 0);
    const r = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "candleSnapshot", req: { coin: coin, interval: interval, startTime: start, endTime: endMs } }),
    });
    if (!r.ok) throw new Error("hl " + r.status);
    const raw = await r.json();
    const out = [];
    (Array.isArray(raw) ? raw : []).forEach((c) => {
      if (!c) return;
      const t = Number(c.t || c.T || 0);
      const o = Number(c.o), h = Number(c.h), l = Number(c.l), cl = Number(c.c);
      if (![t, o, h, l, cl].every(isFinite) || !t) return;
      out.push({ t: t > 1e12 ? t / 1000 : t, o: o, h: h, l: l, c: cl, v: Number(c.v || 0) });
    });
    out.sort((a, b) => a.t - b.t);
    return out;
  }
  function drawPerpsChart(canvas, candles, pos, closed, tf) {
    if (!canvas || !candles || candles.length < 2) return false;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 20 || h < 20) return false;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = "#0b0a12";
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const slim = w < 420;
    const padL = slim ? 6 : 8, padR = slim ? 62 : 72, padT = 16, padB = 22;
    const lows = candles.map((c) => c.l), highs = candles.map((c) => c.h);
    let min = Math.min(...lows), max = Math.max(...highs);
    const numOrNaN = (v) => (v == null || v === "" ? NaN : Number(v));
    const entry = numOrNaN(pos && pos.entry), sl = numOrNaN(pos && pos.stop), tp = numOrNaN(pos && pos.take);
    const last = candles[candles.length - 1];
    const lastPx = numOrNaN(pos && pos.mark) || (last && last.c);
    const near = [entry, sl, tp, lastPx].filter((x) => isFinite(x));
    (closed || []).forEach((c) => { const px = Number(c.exit != null ? c.exit : c.mark); if (isFinite(px)) near.push(px); });
    if (near.length) { min = Math.min(min, ...near); max = Math.max(max, ...near); }
    const span = Math.max(1e-12, max - min) * 1.12;
    const mid = (max + min) / 2;
    min = mid - span / 2; max = mid + span / 2;
    const n = candles.length;
    const cw = (w - padL - padR) / n;
    const y = (v) => padT + (1 - (v - min) / (max - min)) * (h - padT - padB);
    const xMid = (i) => padL + (i + 0.5) * cw;
    const tfSec = perpsTfSecs(tf || "15m");
    const idxAt = (sec) => {
      if (!sec) return -1;
      let idx = -1;
      for (let i = 0; i < n; i++) {
        const a = candles[i].t, b = a + tfSec;
        if (sec >= a && sec < b) return i;
        if (candles[i].t <= sec) idx = i;
      }
      return idx;
    };
    // faint watermark
    const coin = hlCoin((pos && (pos.market || pos.coin)) || "");
    if (coin) {
      ctx.save();
      ctx.font = "700 " + Math.max(28, Math.min(64, w * 0.18)) + "px Inter, sans-serif";
      ctx.fillStyle = "rgba(255,255,255,0.035)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(coin, padL + (w - padL - padR) / 2, padT + (h - padT - padB) / 2);
      ctx.restore();
    }
    // shade the recent (right-hand) area, and from the entry candle if we have one
    const entryIdx = idxAt(perpsUnix(pos && pos.opened_at));
    const shadeFrom = entryIdx >= 0 ? entryIdx : Math.max(0, n - Math.round(n * 0.28));
    const sx = padL + shadeFrom * cw;
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    ctx.fillRect(sx, padT, (w - padR) - sx, h - padT - padB);
    // faint grid + right axis
    ctx.strokeStyle = "rgba(255,255,255,.06)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#7a8090";
    ctx.font = (slim ? "500 9px " : "500 10px ") + "Inter, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fontVariantNumeric = "tabular-nums";
    for (let i = 0; i <= 4; i++) {
      const v = min + (max - min) * (i / 4);
      const yy = y(v);
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
      ctx.fillText(chartPx(v), w - 6, yy);
    }
    // candles
    candles.forEach((c, i) => {
      const x = xMid(i);
      const up = c.c >= c.o;
      ctx.strokeStyle = up ? "#19d27a" : "#ff4d4d";
      ctx.fillStyle = up ? "#19d27a" : "#ff4d4d";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y(c.h));
      ctx.lineTo(x, y(c.l));
      ctx.stroke();
      const body = Math.max(1.2, Math.abs(y(c.c) - y(c.o)));
      const top = Math.min(y(c.o), y(c.c));
      const bw = Math.max(1.5, Math.min(9, cw * 0.62));
      ctx.fillRect(x - bw / 2, top, bw, body);
    });
    const asClosed = !!(pos && (String(pos.status || "").toLowerCase() === "closed" || pos._asClosed));
    const pnl = perpsPnl(pos);
    const entryCol = "#ff4d9a";
    const slCol = "#ff4d4d";
    const tpCol = "#19d27a";
    const lines = [
      isFinite(entry) ? {
        key: "entry", price: entry, color: entryCol, dash: false,
        text: "ENTRY " + chartPx(entry) + (pnl == null ? "" : " · " + (asClosed ? "closed " : "open ") + moneySign(pnl)),
      } : null,
      isFinite(sl) ? { key: "sl", price: sl, color: slCol, dash: true, text: "SL " + chartPx(sl) } : null,
      isFinite(tp) ? { key: "tp", price: tp, color: tpCol, dash: false, text: "TP " + chartPx(tp) } : null,
    ].filter(Boolean);
    const fontPx = slim ? 9 : 10;
    ctx.font = "700 " + fontPx + "px Inter, sans-serif";
    ctx.textBaseline = "middle";
    const pills = lines.map((ln) => {
      const yy = y(ln.price);
      const tw = ctx.measureText(ln.text).width + 12;
      const ph = slim ? 16 : 18;
      return { ln: ln, yy: yy, tw: tw, ph: ph, py: yy - ph / 2 };
    }).filter((p) => p.yy >= padT - 8 && p.yy <= h - padB + 8);
    pills.sort((a, b) => a.py - b.py);
    for (let i = 1; i < pills.length; i++) {
      const gap = pills[i].py - (pills[i - 1].py + pills[i - 1].ph + 2);
      if (gap < 0) pills[i].py -= gap;
    }
    if (pills.length && pills[pills.length - 1].py + pills[pills.length - 1].ph > h - 4) {
      let overflow = pills[pills.length - 1].py + pills[pills.length - 1].ph - (h - 4);
      for (let i = pills.length - 1; i >= 0 && overflow > 0; i--) {
        const room = i === 0 ? pills[i].py - 2 : pills[i].py - (pills[i - 1].py + pills[i - 1].ph + 2);
        const move = Math.min(overflow, Math.max(0, room));
        pills[i].py -= move;
        overflow -= move;
      }
    }
    pills.forEach((p) => {
      const yy = p.yy, py = p.py;
      ctx.strokeStyle = p.ln.color;
      ctx.lineWidth = p.ln.key === "entry" ? 1.4 : 1.15;
      ctx.setLineDash(p.ln.dash ? [5, 4] : []);
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
      ctx.setLineDash([]);
      const px = padL + 2;
      roundRectPath(ctx, px, py, p.tw, p.ph, p.ph / 2);
      ctx.fillStyle = "rgba(11,10,18,0.88)";
      ctx.fill();
      ctx.strokeStyle = p.ln.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = p.ln.color;
      ctx.textAlign = "left";
      ctx.fillText(p.ln.text, px + 6, py + p.ph / 2 + 0.5);
    });
    const marker = (idx, price, label, fill, stroke) => {
      if (idx < 0 || !isFinite(price)) return;
      const x = xMid(idx), yy = y(price);
      const fs = slim ? 8 : 9;
      ctx.font = "800 " + fs + "px Inter, sans-serif";
      const tw = ctx.measureText(label).width + 10;
      const ph = slim ? 13 : 14;
      let mx = Math.min(Math.max(padL + 2, x - tw / 2), w - padR - tw - 2);
      let my = yy - ph - 10;
      if (my < 2) my = yy + 10;
      roundRectPath(ctx, mx, my, tw, ph, 3);
      ctx.fillStyle = fill;
      ctx.fill();
      // pointer
      ctx.beginPath();
      const tipX = Math.min(Math.max(mx + 6, x), mx + tw - 6);
      if (my < yy) {
        ctx.moveTo(tipX - 4, my + ph);
        ctx.lineTo(tipX + 4, my + ph);
        ctx.lineTo(x, yy);
      } else {
        ctx.moveTo(tipX - 4, my);
        ctx.lineTo(tipX + 4, my);
        ctx.lineTo(x, yy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = stroke || "#0b0a12";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, mx + tw / 2, my + ph / 2 + 0.5);
    };
    const side = String((pos && pos.side) || "").toLowerCase();
    if (isFinite(entry) && entryIdx >= 0) {
      const isLong = side !== "short";
      marker(entryIdx, entry, isLong ? "Buy" : "Short", isLong ? "#19d27a" : "#ff4d4d", "#0b0a12");
    }
    (closed || []).forEach((c) => {
      const px = Number(c.exit != null ? c.exit : c.mark);
      const ts = perpsUnix(c.closed_at);
      const idx = idxAt(ts);
      if (idx < 0 || !isFinite(px)) return;
      const win = Number(c.pnl) >= 0;
      marker(idx, px, "Exit", win ? "#19d27a" : "#ff4d4d", "#0b0a12");
    });
    // current price tag + countdown, on the right axis at the last price
    if (isFinite(lastPx) && last) {
      const up = last.c >= last.o;
      const col = up ? "#19d27a" : "#ff4d4d";
      const tag = chartPx(lastPx);
      const count = candleCountdown(tf || "15m");
      const yy = Math.min(h - padB - 22, Math.max(padT + 2, y(lastPx)));
      ctx.font = "800 " + (slim ? 9 : 10) + "px Inter, sans-serif";
      const tw = Math.max(ctx.measureText(tag).width, ctx.measureText(count).width) + 10;
      const boxH = slim ? 15 : 16;
      const bx = w - tw - 4;
      ctx.fillStyle = col;
      ctx.fillRect(bx, yy - boxH / 2, tw, boxH);
      ctx.fillStyle = "#0b0a12";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, bx + tw / 2, yy + 0.5);
      ctx.font = "700 " + (slim ? 8 : 9) + "px Inter, sans-serif";
      ctx.fillStyle = col;
      ctx.fillText(count, bx + tw / 2, yy + boxH / 2 + 8);
    }
    // time labels
    ctx.fillStyle = "#6a7080";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = "500 10px Inter, sans-serif";
    const fmt = (ts) => {
      const dte = new Date(ts * 1000);
      return dte.toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
    };
    const first = candles[0];
    if (first && first.t) ctx.fillText(fmt(first.t), padL + 20, h - 6);
    if (last && last.t) ctx.fillText(fmt(last.t), w - padR - 8, h - 6);
    canvas.dataset.ready = "1";
    return true;
  }
  function perpsLevText(o) {
    if (o && o.lev != null && isFinite(Number(o.lev))) {
      const n = Number(o.lev);
      return (n % 1 ? n.toFixed(1) : String(Math.round(n))) + "x";
    }
    return "—";
  }

  function perpsLevelText(o, asClosed) {
    o = o || {};
    const bits = [];
    if (isFinite(Number(o.entry))) bits.push("Entry " + fmtPx(o.entry));
    if (isFinite(Number(o.stop))) bits.push("SL " + fmtPx(o.stop));
    const exitPx = o.exit != null ? o.exit : (asClosed ? o.mark : null);
    if (exitPx != null && isFinite(Number(exitPx))) bits.push("Exit " + fmtPx(exitPx));
    else if (o.take != null && isFinite(Number(o.take))) bits.push("TP " + fmtPx(o.take));
    return bits.join(" · ");
  }

  function perpsChartBlockHtml(o, i, opts) {
    o = o || {};
    opts = opts || {};
    const prefix = opts.idPrefix || "perps";
    const pnl = perpsPnl(o);
    const cls = pnl == null ? "" : (pnl >= 0 ? "up" : "dn");
    const side = String(o.side || "").toUpperCase();
    const sideCls = side === "LONG" ? "long" : (side === "SHORT" ? "short" : "");
    const lev = perpsLevText(o);
    const sz = o.size_usd != null ? fmtPx(o.size_usd) : "—";
    const pnlLbl = opts.pnlLabel || "uPnL";
    const asClosed = !!opts.asClosed || String(o.status || "").toLowerCase() === "closed";
    const levels = perpsLevelText(o, asClosed);
    const tag = opts.tag ? `<span class="perps-sz">${esc(opts.tag)}</span>` : "";
    const coin = hlCoin(o.market || o.coin) || o.market || o.coin || "";
    const ckey = perpsChartKey(o, prefix, i);
    const tfNow = getPerpsTf(ckey);
    return `<div class="perps-chart-block" data-i="${i}" data-chart-key="${esc(ckey)}">
          <div class="perps-chart-head">
            <div class="perps-chart-title">
              <span class="perps-coin">${esc(coin)}</span>
              <span class="perps-side ${sideCls}">${esc(side || "—")}</span>
              <span class="perps-sz">${esc(sz)}</span>
              <span class="perps-lev">${esc(lev)}</span>
              ${levels ? `<span class="perps-sz">${esc(levels)}</span>` : ""}
              ${tag}
            </div>
            <div>
              <span class="perps-upnl ${cls}" id="${prefix}-upnl-${i}"><span class="perps-upnl-lbl">${esc(pnlLbl)}</span>${pnl == null ? "—" : moneySign(pnl)}</span>
              <div class="perps-tf" id="${prefix}-tf-${i}">
                <button type="button" data-perps-tf="1m" class="${tfNow === "1m" ? "on" : ""}">1m</button>
                <button type="button" data-perps-tf="5m" class="${tfNow === "5m" ? "on" : ""}">5m</button>
                <button type="button" data-perps-tf="15m" class="${tfNow === "15m" ? "on" : ""}">15m</button>
              </div>
            </div>
          </div>
          <canvas class="perps-chart-cv" id="${prefix}-chart-${i}"></canvas>
          <div class="perps-chart-msg" id="${prefix}-chart-msg-${i}">Chart wird geladen…</div>
        </div>`;
  }

  async function paintPerpsChartItem(o, i, opts) {
    opts = opts || {};
    const prefix = opts.idPrefix || "perps";
    const canvas = document.getElementById(prefix + "-chart-" + i);
    const msg = document.getElementById(prefix + "-chart-msg-" + i);
    if (!canvas) return;
    const coin = hlCoin(o && (o.market || o.coin));
    if (!coin) {
      if (msg) { msg.style.display = ""; msg.textContent = "Chart nicht verfügbar"; }
      return;
    }
    const ckey = (opts.chartKey) || (canvas.closest && canvas.closest(".perps-chart-block") && canvas.closest(".perps-chart-block").getAttribute("data-chart-key")) || perpsChartKey(o, prefix, i);
    const tf = getPerpsTf(ckey);
    const cacheKey = coin + "|" + tf;
    const t0 = perpsUnix(o && o.opened_at);
    const ttl = tf === "1m" ? 15000 : 30000;
    try {
      let rows = perpsCandleCache[cacheKey] && (Date.now() - perpsCandleCache[cacheKey].at < ttl)
        ? perpsCandleCache[cacheKey].rows : null;
      if (!rows) {
        rows = await fetchHlCandles(coin, tf, t0);
        perpsCandleCache[cacheKey] = { rows: rows, at: Date.now() };
      }
      const asClosed = !!opts.asClosed || String((o && o.status) || "").toLowerCase() === "closed";
      let pos = o;
      let closed = Array.isArray(opts.closed) ? opts.closed.slice() : [];
      if (asClosed) {
        const exitPx = o.exit != null ? o.exit : o.mark;
        pos = Object.assign({}, o, { take: o.take != null ? o.take : exitPx, _asClosed: true, status: o.status || "closed" });
        if (!closed.length) {
          closed = [{ exit: exitPx, mark: o.mark, closed_at: o.closed_at, pnl: o.pnl, market: o.market || o.coin }];
        }
      }
      perpsChartState[ckey] = { canvas: canvas, candles: rows, pos: pos, closed: closed, tf: tf, coin: coin, i: i, opts: Object.assign({}, opts, { idPrefix: prefix, asClosed: asClosed }), o: o, at: Date.now() };
      ensurePerpsChartTicker();
      if (rows.length >= 2 && drawPerpsChart(canvas, rows, pos, closed, tf)) {
        if (msg) msg.style.display = "none";
      } else if (msg) {
        msg.style.display = "";
        msg.textContent = "Chart wird geladen…";
      }
    } catch (e) {
      if (msg) { msg.style.display = ""; msg.textContent = "Chart nicht verfügbar"; }
    }
  }

  function ensurePerpsChartTicker() {
    if (perpsChartTick) return;
    perpsChartTick = setInterval(() => {
      const now = Date.now();
      Object.keys(perpsChartState).forEach((k) => {
        const st = perpsChartState[k];
        if (!st || !st.canvas || !st.canvas.isConnected) { delete perpsChartState[k]; return; }
        if (st.candles && st.candles.length >= 2) drawPerpsChart(st.canvas, st.candles, st.pos, st.closed, st.tf);
        const ttl = st.tf === "1m" ? 15000 : 30000;
        const ck = st.coin + "|" + st.tf;
        const hit = perpsCandleCache[ck];
        if ((!hit || now - hit.at >= ttl) && st.o) {
          perpsCandleCache[ck] = { rows: (hit && hit.rows) || st.candles || [], at: now };
          paintPerpsChartItem(st.o, st.i, st.opts);
        }
      });
    }, 1000);
  }

  async function paintPerpsCharts(p) {
    p = p || {};
    const pos = Array.isArray(p.positions) ? p.positions : [];
    const closedAll = Array.isArray(p.closed_24h) ? p.closed_24h : [];
    for (let i = 0; i < pos.length; i++) {
      const o = pos[i];
      const coin = hlCoin(o.market);
      const closed = closedAll.filter((c) => hlCoin(c.market) === coin);
      await paintPerpsChartItem(o, i, { idPrefix: "perps", closed: closed });
    }
  }

  function v2LiveOn() {
    return liveKind(liveCat(desk && desk.live, "v2")) === "live";
  }
  function v2LiveBook() {
    const c = liveCat(desk && desk.live, "v2") || {};
    return c.book || {};
  }
  function v2ChartTarget(v2, force) {
    v2 = v2 || {};
    if (force !== "paper" && (force === "live" || v2LiveOn())) {
      const book = v2LiveBook();
      const opens = (Array.isArray(book.positions) ? book.positions : []).filter((o) => o && (o.market || o.coin));
      if (opens.length) return { mode: "open", items: opens };
      const fills = Array.isArray(book.fills) ? book.fills : [];
      const last = fills.find((f) => f && f.kind === "close") || null;
      if (last) {
        return { mode: "last", items: [{
          market: last.coin || last.market, coin: last.coin || last.market, side: last.side,
          entry: last.entry != null ? last.entry : last.px, exit: last.px,
          mark: last.px, size_usd: last.notional, pnl: last.pnl, status: "closed",
          opened_at: last.ts
        }] };
      }
      return { mode: "none", items: [] };
    }
    const opens = (Array.isArray(v2.positions) ? v2.positions : []).filter((o) => o && (o.market || o.coin));
    if (opens.length) return { mode: "open", items: opens };
    const trades = Array.isArray(v2.trades) ? v2.trades : [];
    if (trades.length && trades[0]) return { mode: "last", items: [trades[0]] };
    const evals = Array.isArray(v2.evals) ? v2.evals : [];
    let best = null;
    evals.forEach((e) => {
      if (!e || !e.coin) return;
      const score = Math.abs(Number(e.move_pct));
      const s = isFinite(score) ? score : -1;
      const cur = best && isFinite(Math.abs(Number(best.move_pct))) ? Math.abs(Number(best.move_pct)) : -1;
      if (!best || s > cur || (s === cur && e.ok && !best.ok)) best = e;
    });
    if (best) return { mode: "signal", items: [{ market: best.coin, side: best.side, move_pct: best.move_pct }] };
    return { mode: "none", items: [] };
  }

  function v2TfButtons() {
    const tfNow = selectedPerpsTf;
    return `<div class="perps-tf">
      <button type="button" data-perps-tf="1m" class="${tfNow === "1m" ? "on" : ""}">1m</button>
      <button type="button" data-perps-tf="5m" class="${tfNow === "5m" ? "on" : ""}">5m</button>
      <button type="button" data-perps-tf="15m" class="${tfNow === "15m" ? "on" : ""}">15m</button>
    </div>`;
  }

  function v2ChartBlockHtml(v2) {
    const t = v2ChartTarget(v2);
    if (!t.items.length) {
      return `<div class="perps-pos-wrap"><div class="perps-empty">kein V2-Chart</div></div>`;
    }
    const html = t.items.map((o, i) => perpsChartBlockHtml(o, i, {
      idPrefix: "v2",
      pnlLabel: t.mode === "open" ? "uPnL" : "PnL",
      asClosed: t.mode === "last" || String(o.status || "").toLowerCase() === "closed",
      tag: t.mode === "last" ? "letzter Trade" : (t.mode === "signal" ? "Signal" : ""),
    })).join("");
    return `<div class="perps-pos-wrap">${html}</div>`;
  }

  // GB-81: three independent live categories (spot / perps / v2), each LOCKED / READY / LIVE.
  function liveCat(live, cat) {
    const cats = (live && Array.isArray(live.cats)) ? live.cats : [];
    return cats.find((c) => c.cat === cat) || null;
  }
  function liveKind(c) {
    if (c && c.switch && String(c.state || "") === "LIVE") return c.dryrun ? "dryrun" : "live";
    return "paper";
  }
  function liveBadgeText(c, cat) {
    const k = liveKind(c);
    const id = cat || (c && c.cat) || "";
    if (k === "live") return id === "v2" ? "V2 LIVE (Hyperliquid)" : ((c && c.label) || id) + " LIVE";
    if (k === "dryrun") return id === "v2" ? "V2 LIVE · DRYRUN" : ((c && c.label) || id) + " LIVE · DRYRUN";
    if (id === "v2") return "V2 PAPER";
    if (id === "perps") return "V1 Perps PAPER";
    if (id === "spot") return "V1 Spot PAPER";
    return ((c && c.label) || id || "LIVE") + " PAPER";
  }
  function liveCapText(cat) {
    const c = liveCat(desk && desk.live, cat);
    if (!c) return "PAPER";
    return liveBadgeText(c, cat);
  }
  function shortAddr(a) {
    a = String(a || "");
    if (a.indexOf("0x") === 0 && a.length >= 10) return a.slice(0, 6) + "…" + a.slice(-4);
    return a;
  }
  function liveLossLine(c) {
    if (!c) return "";
    const used = Number((c.day || {}).realized || 0);
    const cap = (c.limits || {}).max_daily_loss_usd;
    const usedTxt = (used > 0 ? "+" : (used < 0 ? "−" : "")) + "$" + Math.abs(used).toFixed(2);
    const capTxt = cap == null || cap === "" ? "—" : "$" + Number(cap).toFixed(0);
    return "Tagesverlust " + usedTxt + " / −" + capTxt;
  }
  function liveBookHtml(c) {
    c = c || {};
    const legs = Array.isArray(c.legs) ? c.legs : [];
    const hlpos = Array.isArray(c.hl_positions) ? c.hl_positions : [];
    const fills = (Array.isArray(c.fills) ? c.fills : []).concat(Array.isArray(c.hl_fills) ? c.hl_fills : []);
    const posBits = [];
    legs.forEach((l) => {
      posBits.push(`<div class="v2-trade"><span>LIVE ${esc(String(l.side || "").toUpperCase())} ${esc(l.coin || "")}</span><span>${l.notional == null ? "—" : money(l.notional)} · ${esc(String(l.lev || ""))}x · Stop ${esc(String(l.stop || "—"))}</span><span>${esc(String(l.mode || ""))}</span></div>`);
    });
    hlpos.forEach((p) => {
      if (legs.some((l) => l.coin === p.coin)) return;
      posBits.push(`<div class="v2-trade"><span>HL ${esc(p.coin || "")}</span><span>sz ${esc(String(p.szi))} · entry ${esc(String(p.entry))}</span><span>HL</span></div>`);
    });
    const fillBits = fills.slice(0, 8).map((f) => {
      const pnl = f.pnl_usd != null ? Number(f.pnl_usd) : (f.pnl != null ? Number(f.pnl) : null);
      const cls = pnl > 0 ? "pass" : (pnl < 0 ? "fail" : "");
      const px = f.exit_px != null ? f.exit_px : f.px;
      return `<div class="v2-trade"><span>Fill ${esc(String(f.side || "").toUpperCase())} ${esc(f.coin || f.market || "")}</span><span>@ ${esc(String(px == null ? "—" : px))}</span><span class="${cls}">${pnl == null ? "" : moneySign(pnl)}</span></div>`;
    });
    return `<div class="v2-live-book">
      <div class="v2-sub">Live-Positionen (Hyperliquid)</div>
      ${posBits.length ? posBits.join("") : `<div class="v2-muted">keine offenen Live-Positionen</div>`}
      <div class="v2-sub">Live-Fills (Hyperliquid)</div>
      ${fillBits.length ? fillBits.join("") : `<div class="v2-muted">keine Live-Fills</div>`}
    </div>`;
  }
  function liveCardHtml(live) {
    const cats = (live && Array.isArray(live.cats)) ? live.cats : [];
    const order = ["spot", "perps", "v2"];
    const rows = order.map((k) => cats.find((c) => c.cat === k) || { cat: k, label: k, state: "LOCKED", missing: ["noch kein Status"], limits: {}, day: {} });
    const body = rows.map((c) => {
      const kind = liveKind(c);
      const badge = liveBadgeText(c, c.cat);
      const lim = c.limits || {};
      const day = c.day || {};
      const miss = Array.isArray(c.missing) ? c.missing : [];
      const legs = Array.isArray(c.legs) ? c.legs : [];
      const legHtml = legs.length ? `<div class="live-legs">` + legs.map((l) =>
        `<span>${esc(String(l.side || "").toUpperCase())} ${esc(l.coin || "")} · ${esc(String(l.mode || ""))} · ${l.notional == null ? "—" : money(l.notional)}${l.stop ? " · Stop " + esc(String(l.stop)) : ""}</span>`).join("") + `</div>` : "";
      const hint = kind === "paper" ? `/live ${c.cat}` : `/paper ${c.cat}`;
      return `<div class="live-cat st-${esc(kind)}">
        <div class="live-cat-h"><b>${esc(c.label || c.cat)}</b><span class="live-state">${esc(badge)}</span></div>
        <div class="live-lim">max ${lim.max_trade_usd == null ? "—" : money(lim.max_trade_usd)}/Trade · max ${esc(String(lim.max_open == null ? "—" : lim.max_open))} offen · Kill ${lim.max_daily_loss_usd == null ? "—" : money(lim.max_daily_loss_usd)}/Tag · Slip ${esc(String(lim.slippage_pct == null ? "—" : lim.slippage_pct))} %</div>
        <div class="live-lim">${esc(liveLossLine(c))} · ${esc(String(day.trades || 0))} Live-Trades${c.balance ? " · " + esc(c.balance) : ""}</div>
        ${miss.length ? `<div class="live-miss">Fehlt: ${miss.map((m) => esc(m)).join(" · ")}</div>` : `<div class="live-ok">alle Gates ok</div>`}
        ${legHtml}
        ${hint ? `<div class="live-hint">${esc(hint)}</div>` : ""}
      </div>`;
    }).join("");
    return `<div class="agents-card live-card">
      <div class="agents-head"><div>
        <div class="agents-kicker">LIVE · 3 Kategorien</div>
        <div class="agents-name">Jede Kategorie einzeln schaltbar</div>
        <div class="agents-cand">/live spot|perps|v2 → confirm · /paper spot|perps|v2 · /paper = alle</div>
      </div></div>
      <div class="live-grid">${body}</div>
    </div>`;
  }
  function syncLiveCard(live) {
    const el = document.getElementById("live-stage");
    if (!el) return;
    const key = JSON.stringify(live || {});
    if (el.dataset.lkey === key && el.firstChild) return;
    el.dataset.lkey = key;
    el.innerHTML = liveCardHtml(live || {});
  }

  function syncV2Card(v2, v1) {
    const el = document.getElementById("v2-stage");
    if (!el) return;
    v2 = v2 || {};
    v1 = v1 || {};
    const tgt = v2ChartTarget(v2);
    const key = JSON.stringify({
      e: v2.equity, o: (v2.positions || []).map((x) => [x.id, x.mark, x.entry]),
      last: (tgt.mode === "last" && tgt.items[0]) ? [tgt.items[0].id, tgt.items[0].mark] : null,
      sig: tgt.mode === "signal" ? (tgt.items[0] && tgt.items[0].market) : null,
      n: (v2.evals || []).length, t: (v2.trades || []).length, s: (v2.narrative || {}).story,
      st: v2.strategy, f: (v2.fills || []).length, lc: (v2.deep10 || {}).last_cycle, ne: (v2.deep10 || {}).next_eval, so: (v2.deep10 || {}).satout,
      un: ((v2.deep10 || {}).universe || []).map((u) => u.coin).join(","),
      tr: (v2.trending && (v2.trending.ts || v2.trending.unix)), un: v2.trending && v2.trending.unmatched,
      mode: tgt.mode,
      live: (function () { const c = liveCat(desk && desk.live, "v2") || {}; const b = c.book || {}; return [c.state, c.dryrun, c.switch, c.balance, (c.day || {}).realized, b.account_value, b.available, b.unrealized, b.today_pnl, (b.positions || []).map((p)=>[p.coin,p.pnl,p.mark,p.stop]), (b.fills || []).length]; })()
    });
    if (el.dataset.v2key === key && el.querySelector(".v2-card")) {
      paintV2Chart(v2);
      return;
    }
    el.dataset.v2key = key;
    el.innerHTML = v2CardHtml(v2, v1);
    paintV2Chart(v2);
  }

  function v2VerdictClass(ok) {
    if (ok === true) return "pass";
    if (ok === false) return "fail";
    return "";
  }


  function v2TrendingLine(v2) {
    const tr = (v2 && v2.trending) || {};
    if (tr.enabled === false) return `<div class="v2-trend-sync">Trending-Sync aus</div>`;
    const n = tr.n_seen != null ? Number(tr.n_seen) : 0;
    const un = tr.unmatched != null ? Number(tr.unmatched) : 0;
    const hit = Array.isArray(tr.coins) ? tr.coins.length : (Array.isArray(tr.matched) ? tr.matched.length : 0);
    let when = "noch kein Sync";
    const raw = tr.ts || tr.synced_at || tr.unix;
    if (raw) {
      let ms = 0;
      if (typeof raw === "number") ms = raw > 1e12 ? raw : raw * 1000;
      else {
        const p = Date.parse(String(raw));
        if (isFinite(p)) ms = p;
      }
      if (ms) {
        when = new Date(ms).toLocaleTimeString("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }) + " CET";
      }
    }
    return `<div class="v2-trend-sync">Trending-Sync ${esc(when)} · ${esc(String(hit))} Perps · ${esc(String(un))} ohne Perp${n ? " (von " + n + ")" : ""}</div>`;
  }

  function v2TimeBerlin(unix) {
    if (!unix) return "—";
    try { return new Date(unix * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }); }
    catch (e) { return "—"; }
  }
  function v2Deep10Html(v2) {
    const d = v2.deep10 || {};
    const uni = Array.isArray(d.universe) ? d.universe : [];
    const cycles = Array.isArray(d.cycles) ? d.cycles : [];
    const last = cycles[0] || null;
    const colors = {};
    if (last && Array.isArray(last.rows)) last.rows.forEach((r) => { colors[r.coin] = r; });
    const rules = `<div class="v2-muted">${esc(String(d.threshold || 7))} von ${esc(String(uni.length || 10))} gleiche Farbe (15m) → max ${esc(String(d.max_open || 3))} stärkste · Margin ${esc(String(d.margin_pct || 11))} % (TRUMP ${esc(String(d.trump_margin_pct || 20))} %) · Stop ${esc(String(d.stop_pct || 0.6))} % · Exit zum Close</div>`;
    const grid = uni.length ? `<div class="d10-grid">` + uni.map((u) => {
      const r = colors[u.coin] || {};
      const cls = r.color === "green" ? "g" : (r.color === "red" ? "r" : "n");
      const mv = r.move_pct == null ? "" : (r.move_pct > 0 ? "+" : "") + Number(r.move_pct).toFixed(2) + " %";
      return `<div class="d10-coin ${cls}"><b>${esc(u.coin)}</b><span>${esc(String(u.eff_lev))}x <em>(max ${esc(String(u.max_lev == null ? "—" : u.max_lev))})</em></span><span>${esc(mv)}</span><em>OI ${u.depth_usd == null ? "—" : (u.depth_usd / 1e6).toFixed(1)} M$</em></div>`;
    }).join("") + `</div>` : `<div class="v2-muted">Universum wird geladen …</div>`;
    const so = d.satout || {};
    const satLine = `Ausgesessen: ${esc(String(so.streak != null ? so.streak : 0))} Kerzen in Folge · heute ${esc(String(so.skipped_today || 0))} ausgelassen / ${esc(String(so.traded_today || 0))} gehandelt`;
    const lastLine = last
      ? `Letzter Close ${esc(v2TimeBerlin(last.cycle))}: ${esc(String(last.green))} grün / ${esc(String(last.red))} rot → <b>${esc(last.decision || "none")}</b>${last.note ? " · " + esc(last.note) : ""}`
      : "Noch keine Auswertung";
    const hist = cycles.slice(0, 6).map((c) => `<div class="v2-trade"><span>${esc(v2TimeBerlin(c.cycle))}</span><span>${esc(String(c.green))}↑ ${esc(String(c.red))}↓</span><span>${esc(c.decision || "none")}</span></div>`).join("");
    const fills = Array.isArray(v2.fills) ? v2.fills.slice(0, 10) : [];
    const fillHtml = fills.length ? fills.map((f) => {
      const pnl = f.pnl == null ? null : Number(f.pnl);
      const cls = pnl == null ? "" : (pnl > 0 ? "pass" : (pnl < 0 ? "fail" : ""));
      return `<div class="v2-trade d10-fill"><span>${esc(v2TimeBerlin(Date.parse(String(f.ts)) / 1000))} ${esc(String(f.kind || "").toUpperCase())} ${esc(String(f.side || "").toUpperCase())} ${esc(f.market || "")}</span><span>@ ${esc(fmtPx(f.price))} · ${esc(String(f.lev))}x · $${Number(f.margin || 0).toFixed(2)}</span><span class="${cls}">${pnl == null ? esc(f.reason || "") : moneySign(pnl)}</span></div>`;
    }).join("") : `<div class="v2-muted">noch keine Fills</div>`;
    // When V2 is real live, paper fills live only in the "Paper (Vergleich)" drawer.
    const paperFills = v2LiveOn() ? "" : (`<div class="v2-sub">Fills</div>${fillHtml}`);
    return `${rules}
      <div class="v2-sub">Universum · die ${esc(String(uni.length || 10))} tiefsten Meme-Perps (Open Interest)</div>
      ${grid}
      <div class="v2-trend-sync">${lastLine} · nächste Auswertung ${esc(v2TimeBerlin(d.next_eval))} (Berlin)</div>
      <div class="v2-trend-sync"><b>${satLine}</b></div>
      ${hist ? `<div class="v2-sub">Zyklen</div>${hist}` : ""}
      ${paperFills}`;
  }

  function v2LiveMoneyHtml(book) {
    book = book || {};
    const av = book.account_value;
    const free = book.available;
    const r = Number(book.realized_today || 0), u = Number(book.unrealized || 0), tot = Number(book.today_pnl || 0);
    const rp = Number(book.realized_pct || 0), up = Number(book.unrealized_pct || 0), tp = Number(book.today_pct || 0);
    const cls = (n) => n > 0 ? "up" : (n < 0 ? "dn" : "");
    const pnl = (n, p) => `<span class="${cls(n)}"><b>${moneySign(n)}</b> (${p > 0 ? "+" : (p < 0 ? "−" : "")}${Math.abs(p).toFixed(2)} %)</span>`;
    const pos = Array.isArray(book.positions) ? book.positions : [];
    const fills = Array.isArray(book.fills) ? book.fills : [];
    const posHtml = pos.length ? pos.map((p) => {
      let stop = "—";
      if (p.stop != null && p.stop !== "") {
        const n = Number(p.stop);
        stop = isFinite(n) ? String(n.toPrecision(6)).replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1") : String(p.stop);
      }
      return `<div class="v2-trade"><span>LIVE ${esc(String(p.side || "").toUpperCase())} ${esc(p.coin || p.market || "")} · ${esc(String(p.szi ?? "—"))} Stk</span><span>Entry ${esc(String(p.entry))} · SL ${esc(stop)} · ${p.size_usd == null ? "" : money(p.size_usd)}</span><span class="${cls(Number(p.pnl || 0))}">uPnL ${moneySign(Number(p.pnl || 0))}</span></div>`;
    }).join("") : `<div class="v2-muted">keine offenen Live-Positionen</div>`;
    const fillHtml = fills.length ? fills.slice(0, 12).map((f) => {
      const fee = f.fee != null ? ` · fee ${Number(f.fee).toFixed(4)} $` : "";
      const pnls = f.kind === "close" && f.pnl != null ? moneySign(Number(f.pnl)) : "";
      const when = f.ts ? v2TimeBerlin(f.ts) : "";
      const label = (f.dir && String(f.dir).trim()) ? String(f.dir) : (`${f.kind || ""} ${f.side || ""}`.trim());
      return `<div class="v2-trade"><span>${esc(when)} ${esc(label.toUpperCase())} ${esc(f.coin || f.market || "")}</span><span>${esc(String(f.sz ?? ""))} @ ${esc(String(f.px))}${esc(fee)}</span><span class="${cls(Number(f.pnl || 0))}">${pnls}</span></div>`;
    }).join("") : `<div class="v2-muted">keine Live-Fills</div>`;
    const main = book.main ? ` · ${esc(book.main)}` : "";
    return `<div class="v2-money">
      <div class="v2-money-eq">${av == null ? "—" : money(av)}</div>
      <div class="v2-money-free">frei ${free == null ? "—" : money(free)}${main}${book.abstraction ? " · " + esc(book.abstraction) : ""}</div>
      <div class="v2-money-pnl">
        <span>Heute realisiert ${pnl(r, rp)}</span>
        <span>uPnL ${pnl(u, up)}</span>
        <span>Gesamt ${pnl(tot, tp)}</span>
        ${book.fees_today ? `<span>Gebühren ${Number(book.fees_today).toFixed(4)} $</span>` : ""}
      </div>
      <div class="v2-wl">Live W/L ${esc(String(book.wins || 0))}W / ${esc(String(book.losses || 0))}L · heute ${esc(String(book.wins_today || 0))}W / ${esc(String(book.losses_today || 0))}L · ${esc(liveLossLine(liveCat(desk && desk.live, "v2")))}</div>
    </div>
    <div class="v2-sub">Live-Positionen (Hyperliquid)</div>
    <div class="v2-live-pos">${posHtml}</div>
    ${v2ChartBlockHtml({})}
    <div class="v2-sub">Live-Fills (Hyperliquid)</div>
    ${fillHtml}`;
  }
  function v2PaperDrawer(v2, v1) {
    const eq = v2.equity != null ? v2.equity : v2.cash;
    const start = v2.start_bank != null ? v2.start_bank : 100;
    const trades = Array.isArray(v2.trades) ? v2.trades.slice(0, 8) : [];
    const tradeHtml = trades.length ? trades.map((o) => {
      const pnl = Number(o.pnl);
      const cls = pnl > 0 ? "pass" : (pnl < 0 ? "fail" : "");
      return `<div class="v2-trade"><span>${esc(String(o.side || "").toUpperCase())} ${esc(o.market || "")}</span><span>${esc(o.exit_reason || "")}</span><span class="${cls}">${moneySign(pnl)}</span></div>`;
    }).join("") : `<div class="v2-muted">keine Paper-Trades</div>`;
    const pos = Array.isArray(v2.positions) ? v2.positions : [];
    const posHtml = pos.length ? pos.map((o) =>
      `<div class="v2-trade"><span>${esc(String(o.side || "").toUpperCase())} ${esc(o.market || o.coin || "")}</span><span>Entry ${esc(String(o.entry))} · SL ${esc(String(o.stop))} · ${o.size_usd == null ? "" : money(o.size_usd)}</span><span>${o.pnl == null ? "" : moneySign(Number(o.pnl))}</span></div>`
    ).join("") : `<div class="v2-muted">keine offenen Paper-Positionen</div>`;
    const fills = Array.isArray(v2.fills) ? v2.fills.slice(0, 8) : [];
    const fillHtml = fills.length ? fills.map((f) => {
      const pnl = f.pnl == null ? null : Number(f.pnl);
      const cls = pnl == null ? "" : (pnl > 0 ? "pass" : (pnl < 0 ? "fail" : ""));
      return `<div class="v2-trade"><span>${esc(String(f.kind || "").toUpperCase())} ${esc(String(f.side || "").toUpperCase())} ${esc(f.market || "")}</span><span>@ ${esc(fmtPx(f.price))}</span><span class="${cls}">${pnl == null ? "" : moneySign(pnl)}</span></div>`;
    }).join("") : "";
    const v1eq = v1 && (v1.equity != null ? v1.equity : v1.cash);
    return `<details class="v2-paper-cmp">
      <summary>Paper (Vergleich)</summary>
      <div class="v2-cmp">
        <div><b>V2 Paper-Konto</b><span>Equity ${eq == null ? "—" : money(eq)}</span><span>Start ${money(start)}</span><span>${esc(String(pos.length))} offen · ${esc(String(trades.length))} Trades</span></div>
        ${v1 ? `<div><b>V1 Perps PAPER</b><span>Equity ${v1eq == null ? "—" : money(v1eq)}</span></div>` : ""}
      </div>
      <div class="v2-sub">Paper-Positionen</div>${posHtml}
      <div class="v2-sub">Paper-Trades</div>${tradeHtml}
      ${fillHtml ? `<div class="v2-sub">Paper-Fills</div>${fillHtml}` : ""}
    </details>`;
  }
  function v2CardHtml(v2, v1) {
    const eq = v2.equity != null ? v2.equity : v2.cash;
    const start = v2.start_bank != null ? v2.start_bank : 100;
    const narr = (v2.narrative && v2.narrative.story) || "noch keine Story";
    const book = v2LiveBook();
    const posHtml = v2ChartBlockHtml(v2);
    const deepMode = String(v2.strategy || "") === "deep10";
    const evals = Array.isArray(v2.evals) ? v2.evals : [];
    const agents = ["RUG", "SNIPER", "LIQUIDITY", "NARRATIVE", "COURT", "EXIT GUARD"];
    let vetoHtml = "";
    if (!evals.length) {
      vetoHtml = `<div class="v2-muted">noch keine Evaluierung</div>`;
    } else {
      vetoHtml = `<div class="v2-veto-grid">` + evals.map((e) => {
        const cells = agents.map((name) => {
          const v = (e.verdicts || []).find((x) => x.agent === name) || {};
          const cls = v2VerdictClass(v.ok);
          const lab = v.ok === true ? "pass" : (v.ok === false ? "veto" : "—");
          return `<div class="v2-agent ${cls}"><b>${esc(name)}</b><span>${esc(lab)}</span><em>${esc(v.reason || "")}</em></div>`;
        }).join("");
        const headCls = e.ok ? "pass" : "fail";
        const tag = e.src === "trending" ? `<span class="v2-tag-t" title="aus Trending">T</span>` : "";
        return `<div class="v2-coin"><div class="v2-coin-h ${headCls}">${esc(e.coin)} ${esc((e.side || "").toUpperCase())}${tag}</div>${cells}</div>`;
      }).join("") + `</div>`;
    }
    const trades = Array.isArray(v2.trades) ? v2.trades.slice(0, 8) : [];
    const tradeHtml = trades.length ? trades.map((o) => {
      const pnl = Number(o.pnl);
      const cls = pnl > 0 ? "pass" : (pnl < 0 ? "fail" : "");
      return `<div class="v2-trade"><span>${esc(String(o.side || "").toUpperCase())} ${esc(o.market || "")}</span><span>${esc(o.exit_reason || "")}</span><span class="${cls}">${moneySign(pnl)}</span></div>`;
    }).join("") : `<div class="v2-muted">keine V2-Trades</div>`;

    const v1eq = v1.equity != null ? v1.equity : v1.cash;
    const lv = liveCat(desk && desk.live, "v2") || {};
    const kind = liveKind(lv);
    const badge = liveBadgeText(lv, "v2");
    const liveOnNow = kind === "live";
    const score = liveOnNow && book.account_value != null ? book.account_value : eq;
    const capLine = liveOnNow
      ? (`frei ${book.available == null ? "—" : money(book.available)} · ${esc(liveLossLine(lv))}`)
      : (`${esc(badge)} · Start ${money(start)}`);
    const cmp = liveOnNow ? "" : `<div class="v2-cmp">
      <div><b>V1 Perps PAPER</b><span>Equity ${v1eq == null ? "—" : money(v1eq)}</span><span>offen ${esc(String((v1.positions || []).length))}</span></div>
      <div><b>${esc(badge)}</b><span>Equity ${eq == null ? "—" : money(eq)}</span><span>Trades ${esc(String(trades.length))}</span></div>
    </div>`;
    const banner = liveOnNow ? "" : `<div class="v2-live-banner ${esc(kind)}">
      <span class="v2-live-title">${esc(badge)}</span>
      <span class="v2-live-meta">${lv.balance ? esc(lv.balance) : ""}</span>
      <span class="v2-live-meta">${esc(liveLossLine(lv))}</span>
    </div>`;
    const mainMoney = liveOnNow ? v2LiveMoneyHtml(book) : ((kind === "paper" ? "" : liveBookHtml(lv)) + posHtml);
    const paperBit = liveOnNow ? v2PaperDrawer(v2, v1) : "";
    const cand = deepMode
      ? ("10 tiefste Hyperliquid-Meme-Perps (Open Interest) · 15m" + (liveOnNow ? " · Live-Konto" : " · Paper"))
      : narr;

    return `<div class="agents-card v2-card">
      <div class="agents-head">
        <div>
          <div class="agents-kicker ${kind === "live" ? "v2-live-k" : (kind === "dryrun" ? "v2-dry-k" : "")}">${esc(badge)}</div>
          <div class="agents-name">Hyperliquid Perps · ${deepMode ? "Deep-10 · 15m Farbzählung" : "6 Veto-Agenten"}</div>
          <div class="agents-cand">${esc(cand)}</div>
        </div>
        <div class="agents-score">
          <div class="vote-score"><span class="score-n">${score == null ? "—" : money(score)}</span></div>
          <div class="vote-cap">${capLine}</div>
        </div>
      </div>
      ${banner}
      ${cmp}
      ${mainMoney}
      ${paperBit}
      ${deepMode ? "" : v2TrendingLine(v2)}
      ${deepMode ? v2Deep10Html(v2) : `<div class="v2-sub">Veto-Log</div>${vetoHtml}`}
      ${liveOnNow ? "" : `<div class="v2-sub">Trades</div>${tradeHtml}`}
    </div>`;
  }

  async function paintV2Chart(v2) {
    const t = v2ChartTarget(v2);
    for (let i = 0; i < t.items.length; i++) {
      const o = t.items[i];
      await paintPerpsChartItem(o, i, {
        idPrefix: "v2",
        asClosed: t.mode === "last" || String(o.status || "").toLowerCase() === "closed",
      });
    }
  }
  function syncPerpsCard(p) {
    const el = document.getElementById("perps-stage");
    if (!el) return;
    p = p || {};
    const pos = Array.isArray(p.positions) ? p.positions : [];
    const key = pos.map((o) => [o.market, o.side, o.opened_at, o.entry].join(":")).join("|") + "|" + (p.on ? "1" : "0");
    if (el.dataset.pkey === key && el.querySelector(".perps-card")) {
      pos.forEach((o, i) => {
        const pnlEl = document.getElementById("perps-upnl-" + i);
        if (!pnlEl) return;
        const pnl = perpsPnl(o);
        const cls = pnl == null ? "" : (pnl >= 0 ? "up" : "dn");
        pnlEl.className = "perps-upnl " + cls;
        pnlEl.innerHTML = `<span class="perps-upnl-lbl">uPnL</span>${pnl == null ? "—" : moneySign(pnl)}`;
      });
      return;
    }
    el.dataset.pkey = key;
    el.innerHTML = perpsCardHtml(p);
    paintPerpsCharts(p);
  }

  function perpsCardHtml(p) {
    p = p || {};
    const on = !!p.on;
    const live = !!p.live;
    const mode = live ? "live" : (on ? "paper" : "off");
    const cash = p.perps_cash != null ? p.perps_cash : p.cash;
    const day = p.day_pnl;
    const eq = p.equity != null ? p.equity : cash;
    const reason = p.reason || (on ? "waiting for setup" : "perps off");
    const markets = p.markets || {};
    const order = ["BTC", "ETH", "SOL"];
    const keys = order.filter((k) => markets[k] || (p.regime && p.regime[k])).concat(
      Object.keys(markets).filter((k) => order.indexOf(k) < 0)
    );
    if (!keys.length) {
      const regs = p.regime || {};
      Object.keys(regs).forEach((k) => { if (keys.indexOf(k) < 0) keys.push(k); });
    }
    if (!keys.length) keys.push("BTC", "ETH", "SOL");
    const cells = keys.map((k) => {
      const m = markets[k] || { regime: (p.regime && p.regime[k]) || "no data" };
      const reg = String(m.regime || "no data");
      const cls = /TREND/i.test(reg) ? "trend" : (/RANGE/i.test(reg) ? "range" : (/QUIET|CHOP/i.test(reg) ? "quiet" : "nodata"));
      return `<div class="perps-mkt ${cls}">
        <div class="perps-mkt-name">${esc(k)}</div>
        <div class="perps-mkt-reg">${esc(reg)}</div>
        <div class="perps-mkt-meta">7d ${esc(fmtPct(m.move_7d))} · range ${esc(fmtPct(m.range_7d))}</div>
        <div class="perps-mkt-meta">fund ${esc(fmtPct(m.funding, 4))} · mark ${esc(fmtPx(m.mark))}</div>
      </div>`;
    }).join("");
    const pos = Array.isArray(p.positions) ? p.positions : [];
    let posHtml;
    if (!pos.length) {
      posHtml = `<div class="perps-empty">keine offenen Perps</div>`;
    } else {
      posHtml = pos.map((o, i) => perpsChartBlockHtml(o, i, { idPrefix: "perps", pnlLabel: "uPnL" })).join("");
    }
    const capCls = live ? "fail" : (on ? "pass" : "");
    const dayCls = day == null ? "" : (Number(day) >= 0 ? "up" : "dn");
    return `<div class="agents-card perps-card">
      <div class="agents-head">
        <div>
          <div class="agents-kicker">PERPS</div>
          <div class="agents-name">${on ? "Paper perps" : "Perps aus"}</div>
          <div class="agents-cand">${esc(reason)}</div>
        </div>
        <div class="agents-score">
          <div class="vote-score"><span class="score-n${on && !live ? " on" : ""}">${esc(mode.toUpperCase())}</span></div>
          <div class="vote-cap ${capCls}">live=${live ? "true" : "false"}</div>
        </div>
      </div>
      <div class="perps-stats">
        <span>Cash <b>${money(cash)}</b></span>
        <span>Equity <b>${money(eq)}</b></span>
        <span>Heute <b class="${dayCls}">${day == null ? "—" : moneySign(day)}</b></span>
      </div>
      <div class="perps-mkts">${cells}</div>
      <div class="perps-pos-wrap">${posHtml}</div>
      <div class="perps-why">${esc(reason)}</div>
    </div>`;
  }

  function render() {
    const root = document.getElementById("app") || document.body;
    if (error && !desk) {
      root.innerHTML = `<div class="err">${esc(error)}</div>`;
      return;
    }
    const d = desk || {};
    const mode = String(d.mode || "paper").toLowerCase();
    const coin = d.coin || {};
    const rules = d.rules || { tp: [4, 10, 20], trail: 40, stop: 25, timer: 75 };
    const cash = d.pot_cash != null ? d.pot_cash : (d.pot_start != null ? d.pot_start : 100);
    const equity = d.equity != null ? d.equity : cash;
    const start = d.pot_start != null ? d.pot_start : 100;
    const pnl = d.pnl_total != null ? d.pnl_total : (equity - start);
    const openPos = hasOpen(d);
    let unreal = d.unrealized;
    if (unreal == null && openPos) {
      unreal = (d.open || []).reduce((a, o) => a + (o && o.pnl != null ? Number(o.pnl) : 0), 0);
    }
    if (!openPos) unreal = 0;
    // While a trade is open the big Balance tracks mark-to-market equity (cash + position value).
    // Once flat, Balance is the realized cash book.
    const balance = openPos ? equity : cash;
    const up = equity >= start;
    const phaseLine = d.phase_line || ((d.open && d.open[0] && d.open[0].phase_line) ? d.open[0].phase_line : "PHASE: SCANNING");
    rememberImgs(coin);
    const nm = coin.symbol || coin.name || "—";
    const img = avatarHtml(coin);
    const ch = coin.ch24;
    const chCls = ch == null ? "" : ch >= 0 ? "up" : "dn";
    const chTxt = ch == null ? "" : (ch >= 0 ? "+" : "") + Number(ch).toFixed(1) + "%";
    const rejects = (d.rejects || []).slice(0, 8).map((r) => `<span>${esc(r.label)} ${esc(r.n)}</span>`).join("");
    const open = (d.open || [])[0];
    const openHtml = open ? `<div class="openbanner">Offen: <b>${esc(open.symbol || open.name || "")}</b>
      · ${money(open.size)} · ${open.pct != null ? (open.pct >= 0 ? "+" : "") + Number(open.pct).toFixed(1) + "%" : "—"}
      · Timer ${open.timer_left != null ? open.timer_left + " min" : "—"}
      · TP ${rules.tp.map((x) => Number(x).toFixed(0) + "x").join("/")}</div>` : "";
    const statusLine = (d.chart_status || coin.status || "") + (d.checked && d.checked.mint && d.checked.mint !== coin.mint ? " · zuletzt geprüft: " + (d.checked.symbol || d.checked.name || "") + " · " + (d.checked.status || "") : "");
    rememberMc(coin);
    const metricsHtml = `${mcMetric(coin)}
            <span>LIQ <b>${compact(coin.liq)}</b></span>
            <span>24H VOL <b>${compact(coin.vol24)}</b></span>
            <span>PX <b>${coin.px != null ? (coin.px >= 1 ? money(coin.px) : "$" + Number(coin.px).toPrecision(4)) : "—"}</b> <b class="${chCls}">${esc(chTxt)}</b></span>`;
    const subHtml = `<span class="${up ? "up" : "dn"}">${Number(d.multiple || (equity / start) || 1).toFixed(2)}x</span>
            <span>${d.trades_n || 0} trades</span>
            <span class="up">${d.wins || 0}W</span>
            <span class="dn">${d.losses || 0}L</span>
            <span>Start ${money(start)} · PnL <span class="${pnl >= 0 ? "up" : "dn"}">${moneySign(pnl)}</span></span>`
      + (openPos ? `<span>uPnL <span class="${unreal >= 0 ? "up" : "dn"}">${moneySign(unreal)}</span></span>` : "");

    if (!document.getElementById("desk-root")) {
      root.innerHTML = `
      <div id="desk-root">
      <div class="topbar">
        <div class="brand-col">
          <div class="brand">olli81</div>
          <div class="top-meta">
            <span class="mode-badge paper" id="pill-mode">PAPER</span>
            <span class="mode-badge v2-live" id="pill-v2" hidden>V2 LIVE (Hyperliquid)</span>
            <span class="pill" id="pill-live"><span class="dot" id="live-dot"></span><span id="live-lbl">Working</span> <span class="clock" id="clock"></span></span>
          </div>
          <div class="kpis" id="kpis"></div>
        </div>
        <div class="top-bal">
          <div class="balance" id="bal"></div>
          <div class="top-v2-bal" id="hl-bal"></div>
          <div class="substats" id="substats"></div>
        </div>
      </div>
      <div id="stale-banner" class="stale-banner"></div>
      <section id="t2-stage"></section>
      <div class="hero">
        <div class="coin-av" id="hero-av"></div>
        <div class="equity-card">
          <div class="row"><span>Equity</span><span class="eq" id="eq-val"></span></div>
          <div class="row eq-unreal" id="eq-unreal"></div>
          <div id="eq-spark"></div>
        </div>
      </div>
      <div class="chart-card">
        <div class="phase-bar" id="phase-bar">PHASE: SCANNING</div>
        <div class="chart-head">
          <div class="chart-title"><span id="chart-name"></span><span id="chart-meta"></span>
            <div class="chart-status" id="chart-status"></div>
          </div>
          <div class="chart-tools">
            <div class="tf-sel" id="tf-sel">
              <button type="button" data-tf="1m">1m</button>
              <button type="button" data-tf="5m">5m</button>
              <button type="button" data-tf="15m">15m</button>
              <span class="tf-label">candles</span>
            </div>
            <div class="metrics" id="metrics"></div>
          </div>
        </div>
        <div class="rules" id="rules"></div>
        <div id="open-slot"></div>
        <div id="chart-wrap"></div>
      </div>
      <section class="agents-band" id="agents-stage"></section>
      <section class="agents-band live-band" id="live-stage"></section>
      <section class="agents-band perps-band" id="perps-stage"></section>
      <section class="agents-band v2-band" id="v2-stage"></section>
      <div class="bottom">
        <section class="panel journal-panel">
          <h2>Journal <em>Decision vault</em></h2>
          <div class="rejects" id="rejects"></div>
          <div class="jlist" id="jlist"></div>
        </section>
        <section class="panel" id="trades-panel">
          <div class="trade-head">
            <h2>Trades</h2>
            <div class="trade-tabs" id="trade-tabs">
              <button type="button" data-tab="open">OPEN</button>
              <button type="button" data-tab="closed">CLOSED</button>
            </div>
          </div>
          <div class="trade-sum" id="trade-sum"></div>
          <div class="tlist" id="tlist"></div>
        </section>
      </div>
      </div>`;
      bindUi();
    }

    const pillMode = document.getElementById("pill-mode");
    if (pillMode) {
      const live = mode === "live";
      pillMode.textContent = live ? "LIVE" : "PAPER";
      pillMode.className = "mode-badge " + (live ? "live" : "paper");
    }
    const pillV2 = document.getElementById("pill-v2");
    const lv = liveCat((d && d.live) || (desk && desk.live), "v2") || {};
    const v2k = liveKind(lv);
    if (pillV2) {
      pillV2.hidden = false;
      pillV2.textContent = liveBadgeText(lv, "v2");
      pillV2.className = "mode-badge " + (v2k === "live" ? "v2-live" : (v2k === "dryrun" ? "v2-dry" : "v2-paper"));
    }
    const hlBal = document.getElementById("hl-bal");
    if (hlBal) {
      if (v2k === "paper") { hlBal.textContent = ""; }
      else {
        const b = lv.book || {};
        const cash = (b.account_value != null)
          ? (`Kontowert ${money(b.account_value)} · frei ${money(b.available)}`)
          : (lv.balance ? esc(lv.balance) : "HL —");
        const upnl = (b.unrealized != null) ? (` · uPnL ${moneySign(Number(b.unrealized))}`) : "";
        hlBal.innerHTML = `<b>${esc(liveBadgeText(lv, "v2"))}</b> · ${cash}${upnl} · ${esc(liveLossLine(lv))}`;
      }
    }
    const liveDot = document.getElementById("live-dot");
    if (liveDot) liveDot.style.color = liveFresh() ? "var(--green)" : "var(--dim)";
    const clk = document.getElementById("clock");
    if (clk) clk.textContent = clockNow();
    const stale = document.getElementById("stale-banner");
    if (stale) {
      const msg = staleText();
      stale.textContent = msg;
      stale.className = "stale-banner" + (msg ? " show" : "");
    }
    const bal = document.getElementById("bal");
    if (bal) bal.textContent = money(balance);
    const sub = document.getElementById("substats");
    if (sub) sub.innerHTML = subHtml;
    const kpis = document.getElementById("kpis");
    if (kpis) {
      const trades = Number(d.trades_n || 0);
      const wins = Number(d.wins || 0);
      const wr = trades > 0 ? (Math.round((1000 * wins) / trades) / 10) : null;
      const nightStart = d.night_start_cash != null ? Number(d.night_start_cash) : null;
      const nightPnl = (nightStart != null && isFinite(nightStart)) ? (Number(equity) - nightStart) : pnl;
      const nightLbl = nightStart != null && isFinite(nightStart) ? "NIGHT P&L" : "P&L";
      const openN = (d.open || []).length;
      const pnlCls = nightPnl > 0 ? "up" : nightPnl < 0 ? "dn" : "";
      kpis.innerHTML =
        `<div class="kpi"><span class="lbl">${nightLbl}</span><span class="val ${pnlCls}">${moneySign(nightPnl)}</span></div>` +
        `<div class="kpi"><span class="lbl">WIN RATE</span><span class="val">${wr == null ? "—" : wr + "%"}</span></div>` +
        `<div class="kpi"><span class="lbl">TRADES</span><span class="val">${trades}</span></div>` +
        `<div class="kpi"><span class="lbl">OPEN</span><span class="val">${openN}</span></div>` +
        `<div class="kpi"><span class="lbl">W / L</span><span class="val"><span class="up">${d.wins || 0}W</span> <span class="dn">${d.losses || 0}L</span></span></div>`;
    }
    const av = document.getElementById("hero-av");
    if (av && av.dataset.mint !== (coin.mint || "") + "|" + imgList(coin).join(" ")) {
      av.innerHTML = img;
      av.dataset.mint = (coin.mint || "") + "|" + imgList(coin).join(" ");
    }
    const eq = document.getElementById("eq-val");
    if (eq) {
      eq.textContent = money(equity);
      eq.style.color = up ? "var(--green)" : "var(--red)";
    }
    const eu = document.getElementById("eq-unreal");
    if (eu) {
      if (openPos) {
        eu.innerHTML = `<span>uPnL</span><span class="${unreal >= 0 ? "up" : "dn"}">${moneySign(unreal)}</span>`;
        eu.style.display = "";
      } else {
        eu.innerHTML = "";
        eu.style.display = "none";
      }
    }
    const sparkEl = document.getElementById("eq-spark");
    if (sparkEl) sparkEl.innerHTML = spark(d.equity_curve, up);
    const cn = document.getElementById("chart-name");
    if (cn) cn.textContent = coin.name || coin.symbol || "Kein Coin";
    const cm = document.getElementById("chart-meta");
    if (cm) cm.textContent = "Solana · " + (d.tf || selectedTf || "1m");
    const tfSel = document.getElementById("tf-sel");
    if (tfSel) tfSel.style.display = hasOpen(d) ? "" : "none";
    const cs = document.getElementById("chart-status");
    if (cs) cs.textContent = statusLine;
    const met = document.getElementById("metrics");
    if (met) met.innerHTML = metricsHtml;
    const rulesEl = document.getElementById("rules");
    if (rulesEl) rulesEl.innerHTML = `<code>TP ${rules.tp.map((x) => Number(x).toFixed(0) + "x").join("/")}</code>
          <code>Trail −${Number(rules.trail).toFixed(0)}%</code>
          <code>Stop −${Number(rules.stop).toFixed(0)}%</code>
          <code>${Number(rules.timer).toFixed(0)} min timer</code>`;
    const openSlot = document.getElementById("open-slot");
    if (openSlot) openSlot.innerHTML = openHtml;
    const phaseEl = document.getElementById("phase-bar");
    if (phaseEl) phaseEl.textContent = phaseLine;
    document.querySelectorAll("#tf-sel button").forEach((b) => {
      b.className = b.getAttribute("data-tf") === selectedTf ? "on" : "";
    });
    if ((d.open && d.open.length) && !localStorage.getItem("desk_trades_tab")) {
      tradesTab = "open";
    }
    document.querySelectorAll("#trade-tabs button").forEach((b) => {
      b.className = b.getAttribute("data-tab") === tradesTab ? "on" : "";
    });
    paintChart(d);
    syncLiveCard(d.live || desk.live || {});
    const perpsEl = document.getElementById("perps-stage");
    if (perpsEl) syncPerpsCard(d.perps || {});
    const v2El = document.getElementById("v2-stage");
    if (v2El) syncV2Card(d.v2 || {}, d.perps || {});
    const rej = document.getElementById("rejects");
    if (rej) { rej.innerHTML = rejects; rej.style.display = rejects ? "" : "none"; }
    const jl = document.getElementById("jlist");
    if (jl) jl.innerHTML = journalRows(d);
    const ts = document.getElementById("trade-sum");
    if (ts) ts.innerHTML = `<div><div class="hint">Balance ${money(cash)} · start ${money(start)}</div><div class="big">${money(equity)}</div></div><div class="hint">PnL <span class="${pnl >= 0 ? "pnl up" : "pnl dn"}">${moneySign(pnl)}</span></div>`;
    const tl = document.getElementById("tlist");
    if (tl) tl.innerHTML = tradesTab === "open" ? openRows(d) : tradeRows(d);
    syncAgents(d);
    try { if (window.Desk2) window.Desk2.paint(d); } catch (e) { console.warn("desk2", e && e.message); }
  }

  function bindUi() {
    if (uiBound) return;
    uiBound = true;
    const tfSel = document.getElementById("tf-sel");
    if (tfSel) {
      tfSel.addEventListener("click", (ev) => {
        const btn = ev.target.closest("button[data-tf]");
        if (!btn) return;
        const tf = btn.getAttribute("data-tf");
        if (tf === selectedTf) return;
        selectedTf = tf;
        localStorage.setItem("desk_tf", tf);
        lastChartKey = "";
        document.querySelectorAll("#tf-sel button").forEach((b) => {
          b.className = b.getAttribute("data-tf") === tf ? "on" : "";
        });
        const dp = dataPath();
        const mint = desk && desk.coin && desk.coin.mint;
        if (liveOrigin && dp && mint && hasOpen(desk)) pullChart(liveOrigin, dp, mint, true);
      });
    }
    const deskRoot = document.getElementById("desk-root");
    if (deskRoot) {
      deskRoot.addEventListener("click", (ev) => {
        const btn = ev.target.closest("button[data-perps-tf]");
        if (!btn) return;
        const tf = btn.getAttribute("data-perps-tf");
        if (tf !== "1m" && tf !== "5m" && tf !== "15m") return;
        const block = btn.closest(".perps-chart-block");
        const key = (block && block.getAttribute("data-chart-key")) || "";
        if (key && getPerpsTf(key) === tf) return;
        if (key) setPerpsTf(key, tf);
        else { selectedPerpsTf = tf; localStorage.setItem("desk_perps_tf", tf); }
        if (block) {
          block.querySelectorAll("button[data-perps-tf]").forEach((b) => {
            b.className = b.getAttribute("data-perps-tf") === tf ? "on" : "";
          });
        }
        const st = key && perpsChartState[key];
        if (st && st.o) {
          delete perpsCandleCache[st.coin + "|" + tf];
          paintPerpsChartItem(st.o, st.i, st.opts);
        } else if (desk) {
          syncPerpsCard(desk.perps || {});
          syncV2Card(desk.v2 || {}, desk.perps || {});
        }
      });
    }
    const tabs = document.getElementById("trade-tabs");
    if (tabs) {
      tabs.addEventListener("click", (ev) => {
        const btn = ev.target.closest("button[data-tab]");
        if (!btn) return;
        tradesTab = btn.getAttribute("data-tab") === "open" ? "open" : "closed";
        localStorage.setItem("desk_trades_tab", tradesTab);
        document.querySelectorAll("#trade-tabs button").forEach((b) => {
          b.className = b.getAttribute("data-tab") === tradesTab ? "on" : "";
        });
        const tl = document.getElementById("tlist");
        if (tl && desk) tl.innerHTML = tradesTab === "open" ? openRows(desk) : tradeRows(desk);
      });
    }
  }

  function tickClock() {
    const el = document.getElementById("clock");
    if (el) el.textContent = clockNow();
    const stale = document.getElementById("stale-banner");
    if (stale) {
      const msg = staleText();
      stale.textContent = msg;
      stale.className = "stale-banner" + (msg ? " show" : "");
    }
    const liveDot = document.getElementById("live-dot");
    if (liveDot) liveDot.style.color = liveFresh() ? "var(--green)" : "var(--dim)";
    if (desk && desk.open && desk.open[0] && desk.open[0].opened_at && desk.rules) {
      const open = desk.open[0];
      const timer = Number((desk.rules && desk.rules.timer) || 75);
      const t0 = Date.parse(open.opened_at);
      if (isFinite(t0)) {
        open.timer_left = Math.max(0, timer - (Date.now() - t0) / 60000);
        if (open.phase === "PRE-TP1") {
          const sl = Number((desk.rules && desk.rules.stop) || 25);
          const tp1 = ((desk.rules && desk.rules.tp) || [4])[0];
          open.phase_line = "PHASE: PRE-TP1 | SL: -" + sl + "% | TP1: " + tp1 + "x | TIMER: " + Math.round(open.timer_left) + "m";
          desk.phase_line = open.phase_line;
          const phaseEl = document.getElementById("phase-bar");
          if (phaseEl) phaseEl.textContent = open.phase_line;
        }
      }
      lastChartKey = "";
      const canvas = document.getElementById("chart");
      if (canvas && desk.candles) drawChart(canvas, desk.candles, desk);
    }
  }

  async function pullChart(origin, dp, mint, force) {
    if (!hasOpen(desk)) {
      if (desk) { desk.candles = []; desk._chartMintDirty = false; }
      return;
    }
    if (!origin || !dp || !mint || (chartInFlight && !force)) return;
    const pullKey = mint + ":" + (selectedTf || "1m");
    if (!force && desk.candles && desk.candles.length >= 2 && lastChartPullKey === pullKey && (Date.now() - lastChartPullAt) < 20000) return;
    chartInFlight = true;
    lastChartPullKey = pullKey;
    lastChartPullAt = Date.now();
    try {
      const cr = await fetchTimeout(`${origin}/d/${encodeURIComponent(dp)}/chart?mint=${encodeURIComponent(mint)}&tf=${encodeURIComponent(selectedTf)}&ts=${Date.now()}`, 8000);
      if (cr.ok) {
        const cj = await cr.json();
        if (cj && cj.candles && cj.candles.length >= 2) {
          desk.candles = cj.candles;
          desk.tf = cj.tf || selectedTf || desk.tf;
          if (cj.market) {
            const m = cj.market;
            desk.coin = mergeCoin(desk.coin, {
              name: m.name || desk.coin.name, symbol: m.symbol || desk.coin.symbol,
              image: m.image, images: m.images, mc_src: m.mc_src || desk.coin.mc_src
            });
            if (posNum(m.px) || m.px === 0) desk.coin.px = m.px;
            if (posNum(m.mc)) { desk.coin.mc = m.mc; if (m.mc_src) desk.coin.mc_src = m.mc_src; }
            if (posNum(m.liq)) desk.coin.liq = m.liq;
            if (posNum(m.vol24)) desk.coin.vol24 = m.vol24;
            if (m.ch24 != null) desk.coin.ch24 = m.ch24;
            rememberMc(desk.coin);
          }
          lastGoodChart = { candles: desk.candles, coin: desk.coin, tf: desk.tf, chart_status: desk.chart_status };
          paintChart(desk);
          const cn = document.getElementById("chart-name");
          if (cn) cn.textContent = desk.coin.name || desk.coin.symbol || "Kein Coin";
          const met = document.getElementById("metrics");
          if (met) {
            const coin = desk.coin || {};
            const ch = coin.ch24;
            const chCls = ch == null ? "" : ch >= 0 ? "up" : "dn";
            const chTxt = ch == null ? "" : (ch >= 0 ? "+" : "") + Number(ch).toFixed(1) + "%";
            met.innerHTML = `${mcMetric(coin)}<span>LIQ <b>${compact(coin.liq)}</b></span><span>24H VOL <b>${compact(coin.vol24)}</b></span><span>PX <b>${coin.px != null ? (coin.px >= 1 ? money(coin.px) : "$" + Number(coin.px).toPrecision(4)) : "—"}</b> <b class="${chCls}">${esc(chTxt)}</b></span>`;
          }
        }
      }
    } catch (e) { /* keep last candles, never block UI */ }
    finally {
      chartInFlight = false;
      if (desk) desk._chartMintDirty = false;
    }
  }

  async function pollLive() {
    if (window.__DESK_PREVIEW__) return;
    if (pollBusy) return;
    if (Date.now() < liveBackoffUntil) return;
    const dp = dataPath();
    if (!dp) return;
    pollBusy = true;
    try {
      const origin = await discoverLiveOrigin();
      if (!origin) {
        liveOk = false;
        liveFails += 1;
        liveBackoffUntil = Date.now() + Math.min(30000, 4000 * Math.pow(2, Math.min(liveFails, 3)));
        return;
      }
      const r = await fetchTimeout(`${origin}/d/${encodeURIComponent(dp)}/live?ts=${Date.now()}`, 8000);
      if (!r.ok) throw new Error("live " + r.status);
      const tick = await r.json();
      liveOk = true; liveLast = Date.now(); liveFails = 0; liveBackoffUntil = 0;
      applyTick(tick);
      render();
      if (desk && hasOpen(desk)) {
        const mint = desk.open[0].mint;
        if (mint) pullChart(origin, dp, mint, desk._chartMintDirty);
      }
    } catch (e) {
      liveOk = false;
      liveFails += 1;
      liveBackoffUntil = Date.now() + Math.min(30000, 4000 * Math.pow(2, Math.min(liveFails, 3)));
    } finally {
      pollBusy = false;
    }
  }

  window.addEventListener("resize", () => {
    if (desk && desk.candles) {
      lastChartKey = "";
      const canvas = document.getElementById("chart");
      if (canvas) drawChart(canvas, desk.candles, desk);
    }
  });
  setInterval(tickClock, 1000);
  setInterval(load, 60 * 1000);
  (function pollLoop() {
    const ms = (desk && hasOpen(desk)) ? 3000 : 5000;
    setTimeout(async () => {
      try { await pollLive(); } finally { pollLoop(); }
    }, ms);
  })();
  if (window.__DESK_PREVIEW__) {
    desk = window.__DESK_PREVIEW__;
    liveOk = true;
    liveLast = Date.now();
    stateFreshAt = Date.now();
    render();
    syncAgents(desk);
  } else {
    load().then(pollLive);
  }
  window.__deskPerpsMock = function (rows, closed) {
    if (!desk) desk = {};
    desk.perps = Object.assign({}, desk.perps || {}, { on: true, positions: rows || [], closed_24h: closed || [] });
    const el = document.getElementById("perps-stage");
    if (el) el.dataset.pkey = "";
    if (typeof render === "function") render();
    else syncPerpsCard(desk.perps);
  };
})();

