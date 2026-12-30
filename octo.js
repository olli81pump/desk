/* GB-155: Octo Deck — 8 real-data animated modules around the Grok-Bot octopus (v=126) */
(function () {
  "use strict";
  const HL_ICON = "https://app.hyperliquid.xyz/coins/";
  const DARK_ICONS = new Set(["FARTCOIN"]);
  const IMG_CACHE = new Map();
  const RM = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (v) => { const n = Number(v); return !isFinite(n) ? "–" : "$" + n.toFixed(2); };
  const susd = (v) => { const n = Number(v); return !isFinite(n) ? "–" : (n >= 0 ? "+" : "-") + "$" + Math.abs(n).toFixed(2); };
  const usdK = (v) => { const n = Number(v); if (!isFinite(n) || n <= 0) return "–"; return "$" + (n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : n.toFixed(0)); };
  const px = (v) => { const n = Number(v); if (!isFinite(n)) return "–"; return n >= 1000 ? n.toFixed(1) : n >= 10 ? n.toFixed(2) : n >= 1 ? n.toFixed(3) : n.toPrecision(3); };
  const cleanSym = (m) => String(m || "?").replace(/^[a-z0-9]+:/i, "");
  const hue = (s) => { let h = 0; const t = String(s || ""); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 360; return "hsl(" + h + ",56%,40%)"; };

  function iconInfo(sym, obj, ctx) {
    const raw = String(sym || "?");
    const short = cleanSym(raw);
    const k = /^k[A-Z]/.test(short) ? short.slice(1) : short;
    const LOGOS = ctx && ctx.LOGOS;
    const coinImg = ctx && ctx.coinImg;
    const isMeme = !!(obj && obj.kind === "meme");
    const lgo = isMeme ? ((coinImg && coinImg(obj)) || (LOGOS && (LOGOS.get(raw) || (obj && obj.mint && LOGOS.get(obj.mint)) || LOGOS.get(short))) || "") : "";
    let src = lgo;
    if (!src && !DARK_ICONS.has(k) && /^[A-Za-z0-9:_.-]+$/.test(raw)) {
      const enc = encodeURIComponent(/^k[A-Z]/.test(raw) ? raw.slice(1) : raw);
      src = HL_ICON + enc + ".svg";
    }
    return { src, bg: hue(short), letter: short.replace(/^k(?=[A-Z])/, "").slice(0, 1).toUpperCase() || "?", short };
  }

  function getImg(src) {
    if (!src) return null;
    let e = IMG_CACHE.get(src);
    if (e) return e;
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    e = { img, ok: false, fail: false };
    img.onload = () => { if (img.naturalWidth > 0) e.ok = true; else e.fail = true; };
    img.onerror = () => { e.fail = true; };
    img.src = src;
    IMG_CACHE.set(src, e);
    return e;
  }

  function coinHtml(sym, obj, ctx, cls) {
    const info = iconInfo(sym, obj, ctx);
    const im = info.src ? '<img src="' + esc(info.src) + '" alt="" decoding="async" referrerpolicy="no-referrer" onload="this.classList.add(\'ok\')" onerror="this.remove()">' : "";
    return '<span class="od-coin' + (cls ? " " + cls : "") + '" style="background:' + info.bg + '"><b>' + esc(info.letter) + "</b>" + im + "</span>";
  }

  function drawToken(g, x, y, r, info, rimCol) {
    g.save();
    g.beginPath(); g.arc(x, y, r + 1.6, 0, Math.PI * 2);
    g.fillStyle = "#070c12"; g.fill();
    g.lineWidth = 1.8; g.strokeStyle = rimCol || "rgba(148,184,210,.55)"; g.stroke();
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.clip();
    const cached = info.src ? getImg(info.src) : null;
    if (cached && cached.ok) {
      g.fillStyle = "#e8edf3"; g.fillRect(x - r, y - r, r * 2, r * 2);
      g.drawImage(cached.img, x - r, y - r, r * 2, r * 2);
    } else {
      g.fillStyle = info.bg; g.fillRect(x - r, y - r, r * 2, r * 2);
      g.fillStyle = "#fff"; g.font = "800 " + Math.round(r * 1.05) + "px Inter,sans-serif";
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(info.letter, x, y + 0.5);
    }
    g.restore();
  }

  const st = {
    root: null, active: false, raf: 0, lastT: 0, sec: 0, ctx: null,
    bubbles: [], pops: [], vaultCoins: [], vaultKey: "", pills: [], comets: [],
    scanIdx: 0, scanT: 0, nextPillT: 0.4, nextPopT: 1.5, nextCometT: 2.2, nextDropT: 2.8,
    blinkAt: 2.6, blinkT: -1, eyeReact: 0, chartTip: { x: 0.85, y: 0.45 }, exitPulse: 0, lastCloseId: null,
    radarAng: 0, view: null, fs: false, viewBound: false,
    bulges: [], nextBulgeT: 0.5, lookArm: 0, gx: 0, gy: 0, strainAt: 6.5, strainT: -1, breathAt: 14, breathT: -1,
    beh: {}, fx: [], fallers: [], raceHi: null, thumbOff: 0, squash: 0, lastScanIdx: -1, motion: null, tips: []
  };

  const DESIGN_W = 760;
  const isNarrow = () => window.innerWidth < 860;
  function readView() {
    try { return localStorage.getItem("desk_octo_view") === "karten" ? "karten" : "cockpit"; } catch (e) { return "cockpit"; }
  }
  function saveView(v) { try { localStorage.setItem("desk_octo_view", v); } catch (e) {} }
  // CSS scale of the deck (1 when unscaled); canvas math uses unscaled design coordinates
  function odScale() {
    const deck = q("odDeck"); if (!deck || !deck.offsetWidth) return 1;
    const r = deck.getBoundingClientRect();
    const s = r.width / deck.offsetWidth;
    return s > 0.05 ? s : 1;
  }
  function applyView() {
    if (!st.root) return;
    const narrow = isNarrow();
    const view = narrow ? readView() : "cockpit";
    st.view = view;
    let box = q("odScaleBox"), deck = q("odDeck"), tb = q("odToolbar");
    if (!box || !deck) return;
    const cockpit = narrow && view === "cockpit";
    // fullscreen: portal the scale box to <body> (an ancestor .card transform would otherwise trap position:fixed)
    if (cockpit && st.fs) {
      if (box.parentNode !== document.body) { st.fsHome = box.parentNode; document.body.appendChild(box); box.classList.add("od-fs-portal"); }
    } else if (box.parentNode === document.body && st.fsHome) {
      st.fsHome.appendChild(box); box.classList.remove("od-fs-portal");
    }
    st.root.classList.toggle("od-cockpit", cockpit); box.classList.toggle("od-cockpit", cockpit);
    st.root.classList.toggle("od-karten", narrow && view === "karten");
    st.root.classList.toggle("od-fs", !!(cockpit && st.fs));
    const feed = q("odFeed");
    if (feed) {
      if (cockpit && !st.fs) {
        if (feed.parentNode !== st.root) st.root.insertBefore(feed, box);
      } else if (feed.parentNode !== deck) {
        deck.insertBefore(feed, q("odBody"));
      }
    }
    if (tb) tb.querySelectorAll("[data-odv]").forEach((b) => b.classList.toggle("on", b.getAttribute("data-odv") === view));
    if (cockpit) {
      deck.style.width = DESIGN_W + "px";
      let s;
      if (st.fs) {
        s = Math.min((window.innerWidth - 12) / DESIGN_W, (window.innerHeight - 12) / Math.max(1, deck.offsetHeight));
      } else {
        s = Math.min(1, (box.clientWidth || st.root.clientWidth) / DESIGN_W);
      }
      st.scale = s;
      deck.style.transform = "scale(" + s.toFixed(4) + ")";
      deck.style.transformOrigin = "top left";
      const sw = DESIGN_W * s, sh = deck.offsetHeight * s;
      if (st.fs) {
        deck.style.marginLeft = Math.max(0, (window.innerWidth - sw) / 2) + "px";
        deck.style.marginTop = Math.max(0, (window.innerHeight - sh) / 2) + "px";
        box.style.height = "";
      } else {
        deck.style.marginLeft = ""; deck.style.marginTop = "";
        box.style.height = Math.ceil(sh) + "px";
      }
    } else {
      st.fs = false;
      st.root.classList.remove("od-fs");
      st.scale = 1;
      deck.style.width = ""; deck.style.transform = ""; deck.style.marginLeft = ""; deck.style.marginTop = "";
      box.style.height = "";
      document.documentElement.classList.remove("od-fs-lock");
    }
    document.documentElement.classList.toggle("od-fs-lock", !!(cockpit && st.fs));
  }
  function setFs(on) {
    st.fs = !!on && isNarrow() && readView() === "cockpit";
    applyView();
    if (st.ctx && st.active) { stepBubbleTank(0.016); stepArmsAndEyes(0.016); }
  }
  function bindView() {
    if (!st.root || st.viewBound) return;
    st.viewBound = true;
    const tb = q("odToolbar");
    if (tb) tb.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.id === "odFsBtn") { setFs(true); return; }
      const v = b.getAttribute("data-odv"); if (!v) return;
      saveView(v); st.fs = false; applyView();
      if (st.ctx && st.active) updateDom(st.ctx);
    });
    const cl = q("odFsClose"); if (cl) cl.addEventListener("click", () => setFs(false));
    const feedGrid = q("odFeedGrid");
    if (feedGrid) feedGrid.addEventListener("click", (e) => {
      const b = e.target.closest("[data-od-coin]"); if (!b || !st.ctx) return;
      const i = scanCoins(st.ctx.d).findIndex((c) => c.coin === b.getAttribute("data-od-coin"));
      if (i >= 0) { st.scanIdx = i; st.scanT = 0; renderScanner(st.ctx); look(2); }
    });
    window.addEventListener("keydown", (e) => { if (e.key === "Escape" && st.fs) setFs(false); });
    let rt = 0;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { applyView(); }, 120); });
  }

  function mount(el) {
    if (!el || st.root === el) return;
    st.root = el;
    el.innerHTML =
      '<div class="od-toolbar" id="odToolbar" role="group" aria-label="Octo Deck Ansicht">' +
        '<button type="button" class="od-tb" data-odv="cockpit">Cockpit</button>' +
        '<button type="button" class="od-tb" data-odv="karten">Karten</button>' +
        '<button type="button" class="od-tb od-tb-fs" id="odFsBtn" aria-label="Vollbild">\u2922 Vollbild</button>' +
      "</div>" +
      '<div class="od-scale-box" id="odScaleBox">' +
      '<button type="button" class="od-fs-close" id="odFsClose" aria-label="Schlie\u00dfen">\u00d7</button>' +
      '<div class="od-deck" id="odDeck">' +
        '<div class="od-bar">' +
          '<div class="od-brand"><span class="od-mark"><i></i><i></i></span><b>Grok Bot</b><span id="odRunMode">octo deck · –</span></div>' +
          '<div class="od-bar-r"><span class="od-clk od-mono" id="odClk">--:--:-- CET</span><span class="od-arms-tag"><i></i>ALL ARMS ON</span></div>' +
        "</div>" +
        '<div class="od-hero">' +
          '<div><div class="od-eq-lbl" id="odEqLbl">Hyperliquid Cash</div><div class="od-eq-val od-mono" id="odEqVal">–</div><div class="od-eq-sub"><span class="od-pill neu" id="odEqDelta">–</span><span id="odEqFrom">–</span></div></div>' +
          '<canvas class="od-mini-cv" id="odMiniCv"></canvas>' +
          '<div class="od-kpis">' +
            '<div class="od-kpi"><span>won</span><b class="od-mono" id="odWon">–</b></div>' +
            '<div class="od-kpi"><span>win rate</span><b class="od-mono" id="odWr">–</b></div>' +
            '<div class="od-kpi"><span>holding</span><b class="od-mono" id="odHold">–</b></div>' +
          "</div>" +
        "</div>" +
        '<div class="od-card od-feed" id="odFeed" hidden>' +
          '<div class="od-hd"><b><i class="od-feed-dot"></i>Geprüfte Coins</b><span class="mut od-mono" id="odFeedMeta">–</span></div>' +
          '<div class="od-feed-agents" id="odFeedAgents"></div>' +
          '<div class="od-feed-grid" id="odFeedGrid"></div>' +
        '</div>' +
        '<div class="od-body" id="odBody">' +
          '<canvas class="od-cv" id="odArmsCv"></canvas>' +
          '<div class="od-row-top">' +
            '<div class="od-card" id="od-bubble"><div class="od-hd"><b>Bubble tank</b><span class="mut od-mono" id="odBubCnt">0 watching</span></div><canvas class="od-tank-cv" id="odTankCv"></canvas></div>' +
            '<div class="od-card" id="od-chart"><div class="od-hd"><b>Arm draws the chart</b><span class="od-ch-meta" id="odChCoin">–</span></div><canvas class="od-ch-cv" id="odChCv"></canvas></div>' +
          "</div>" +
          '<div class="od-row-mid">' +
            '<div class="od-col">' +
              '<div class="od-card" id="od-scan"><div class="od-hd"><b>Filter scanner</b><span class="mut red od-mono" id="odScanCnt">0 blocked</span></div><div id="odScanBody"></div></div>' +
              '<div class="od-card" id="od-sonar"><div class="od-hd"><b>Signal sonar</b><span class="mut od-mono" id="odSonarCnt">0 active</span></div><div class="od-sonar-wrap"><canvas class="od-sonar-cv" id="odSonarCv"></canvas><div class="od-sonar-cap od-mono" id="odSonarCap">–</div></div></div>' +
            "</div>" +
            '<div class="od-arena" id="odArena">' +
              '<div class="od-arena-scan od-mono" id="odArenaScan" hidden></div>' +
              '<div class="od-head-wrap" id="odHeadWrap">' +
                '<img class="od-head-img" src="./assets/kbot-shell.webp?v=126" alt="" decoding="async">' +
                '<svg class="od-eyes" viewBox="0 0 360 360" aria-hidden="true">' +
                  '<g id="odEyeL" transform="translate(148,176)"><rect x="-15" y="-37" width="30" height="74" rx="15" fill="#0b0e14"/></g>' +
                  '<g id="odEyeR" transform="translate(212,176)"><rect x="-15" y="-37" width="30" height="74" rx="15" fill="#0b0e14"/></g>' +
                "</svg>" +
              "</div>" +
            "</div>" +
            '<div class="od-col">' +
              '<div class="od-card" id="od-exit"><div class="od-hd"><b>Exit monitor</b><span class="mut od-mono" id="odExitCnt">0 hits</span></div><div class="od-exit-box" id="odExitBody"></div></div>' +
              '<div class="od-card" id="od-throt"><div class="od-hd"><b>Throttle</b><span class="mut od-mono" id="odThrotMode">–</span></div>' +
                '<div class="od-throt-grid">' +
                  '<div class="od-slider" id="odSlider"><div class="od-track"><div class="od-fill" id="odFill" style="height:50%"></div></div><div class="od-thumb" id="odThumb" style="bottom:50%"></div></div>' +
                  '<div class="od-gauge-wrap"><canvas class="od-gauge-cv" id="odGaugeCv"></canvas><div class="od-gauge-sub od-mono" id="odGaugeSub">–</div></div>' +
                "</div>" +
              "</div>" +
            "</div>" +
          "</div>" +
          '<div class="od-row-bot">' +
            '<div class="od-card" id="od-race"><div class="od-hd"><b>Coin race</b><span class="mut od-mono" id="odRaceLead">–</span></div><div id="odRaceBody"></div></div>' +
            '<div class="od-card" id="od-vault"><div class="od-hd"><b>Vault</b><span class="mut od-mono" id="odVaultBest">–</span></div>' +
              '<div class="od-vault-nums"><div><div class="od-vault-win od-mono" id="odVaultWin">+$0.00</div><span class="od-vault-lbl">dropped in</span></div><div style="text-align:right"><div class="od-vault-loss od-mono" id="odVaultLoss">-$0.00</div><span class="od-vault-lbl">lost on stops</span></div></div>' +
              '<canvas class="od-vault-cv" id="odVaultCv"></canvas>' +
            "</div>" +
          "</div>" +
        "</div>" +
      "</div>" +
      "</div>";
    bindView();
    applyView();
  }

  function q(id) { if (!st.root) return null; return st.root.querySelector("#" + id) || (st.fsHome ? document.getElementById(id) : null); }

  function fitCv(cv) {
    if (!cv) return null;
    const w = Math.max(1, Math.round(cv.clientWidth)), h = Math.max(1, Math.round(cv.clientHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }

  function scanCoins(d) {
    if (!d || !d.hl_scan || !Array.isArray(d.hl_scan.coins)) return [];
    return d.hl_scan.coins.filter((c) => c && c.coin && (!Array.isArray(d.agents) || !Array.isArray(c.agents) || c.agents.some((a) => d.agents.includes(a))));
  }
  function scanCurrent(ctx) {
    const cs = scanCoins(ctx && ctx.d);
    return cs.length ? cs[st.scanIdx % cs.length] : null;
  }
  function scanPrice(c, ctx) {
    const live = ctx && typeof ctx.markOf === "function" ? ctx.markOf(c.coin) : null;
    const v = live != null && Number(live) > 0 ? Number(live) : c.price;
    return v != null && Number(v) > 0 ? Number(v) : null;
  }
  function scanPx(v) { return v == null || !isFinite(Number(v)) ? "–" : "$" + px(v); }
  function scanTime(t) {
    if (!t) return "–";
    return new Date(Number(t) * 1000).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
  }
  function scanDist(level, price, dir) {
    if (level == null || price == null || !(price > 0)) return "–";
    const v = (Number(level) / price - 1) * 100;
    if (dir > 0 && v < 0) return "über Kanal";
    if (dir < 0 && v > 0) return "unter Kanal";
    return (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
  }
  // GB-186 v131: trend check status per market (hl_scan.coins[].trend_reason, fallback desk.agent_checks)
  const CAT_LABEL = { crypto: "Krypto", stocks: "Aktien", indices_etf: "Indizes/ETFs", commod_fx_other: "Rohstoffe/FX" };
  const CAT_ORDER = ["crypto", "stocks", "indices_etf", "commod_fx_other"];
  function trendRaw(c, d) {
    if (!c) return "";
    if (c.trend_reason) return String(c.trend_reason);
    const chk = ((d && d.agent_checks) || []).find((x) => x && x.agent === "trend" && (x.market === c.coin || x.market === c.market));
    return chk ? String(chk.reason || "") : "";
  }
  function trendWhy(c, d) { return trendRaw(c, d).replace(/^[^:]+:\s*/, ""); }
  function catOf(c) { return CAT_LABEL[c && c.category] || (c && c.category) || "–"; }
  function scanStatus(c, d) {
    const why = trendWhy(c, d);
    if (!why) return { text: "Daten werden geladen", short: "…", cls: "", key: "load" };
    let m = why.match(/^candidate\s+(\w+)/i);
    if (m) return { text: "im Trend · Signal " + m[1].toUpperCase(), short: "SIGNAL", cls: "hot", key: "signal" };
    if (/^not routed/i.test(why)) { const rg = (why.match(/regime\s+(\w+)/i) || [])[1]; return { text: "nicht geroutet" + (rg ? " (" + rg + ")" : ""), short: "AUS", cls: "", key: "off" }; }
    if (/BTC < 1h EMA50/i.test(why)) return { text: "BTC-Filter (kein Long)", short: "BTC", cls: "", key: "btc" };
    if (/^no pullback close/i.test(why)) return { text: "im Trend · wartet auf Rücksetzer", short: "RÜCK", cls: "hot", key: "pullback" };
    if (/^EMA20/i.test(why)) return { text: "im Trend · EMA20/50 gegen Richtung", short: "TREND", cls: "", key: "trend" };
    if (/^4h trend mismatch/i.test(why)) return { text: "im Trend · 4h passt nicht", short: "TREND", cls: "", key: "trend" };
    if (/^EMA gap/i.test(why)) return { text: "im Trend · Trend zu schwach", short: "TREND", cls: "", key: "trend" };
    if (/^RSI/i.test(why)) return { text: "im Trend · " + why, short: "TREND", cls: "", key: "trend" };
    if (/^vol /i.test(why) || /^OI/i.test(why)) return { text: "Rücksetzer · " + why, short: "RÜCK", cls: "", key: "pullback" };
    if (/wochenende|weekend|geschlossen|closed|session/i.test(why)) return { text: "Markt zu (Wochenende)", short: "ZU", cls: "", key: "off" };
    if (/stale|no candles|no mark/i.test(why)) return { text: "keine Daten", short: "–", cls: "", key: "load" };
    return { text: why.slice(0, 30), short: "·", cls: "", key: "other" };
  }
  function scanAgents(d) {
    if (!d) return [];
    const names = d.agent_labels || {};
    const active = Array.isArray(d.agents) ? d.agents : (d.agent_view || []).filter((a) => a.enabled && a.status !== "off").map((a) => a.agent);
    return active.filter((a) => a !== "chief" && a !== "guard").map((a) => {
      const v = (d.agent_view || []).find((x) => x.agent === a);
      return { agent: a, label: names[a] || (AG_FALLBACK[a]) || String(a).toUpperCase(), text: v ? v.text : "", status: v ? v.status : "watching" };
    });
  }
  const AG_FALLBACK = { trend: "TREND" };

  function renderFeed(ctx) {
    const feed = q("odFeed"); if (!feed || !ctx || !ctx.d) return;
    const d = ctx.d, cs = scanCoins(d), cur = scanCurrent(ctx);
    feed.hidden = true; // v122: "Geprüfte Coins" list hidden; arms keep lifting the scanned coins
    const arena = q("odArenaScan");
    if (!d.hl_scan) { if (arena) arena.hidden = true; return; }
    const agents = scanAgents(d);
    const ag = q("odFeedAgents");
    const agHtml = agents.map((a) => '<span class="od-feed-agent" data-od-agent="' + esc(a.agent) + '" title="' + esc(a.text) + '"><i></i>' + esc(a.label) + '</span>').join("");
    if (ag && ag.__h !== agHtml) { ag.innerHTML = agHtml; ag.__h = agHtml; }

    // Expanded universes rotate through pages so every coin is shown.
    const pageSize = 10;
    const pages = Math.max(1, Math.ceil(cs.length / pageSize));
    const page = cur ? Math.floor((st.scanIdx % cs.length) / pageSize) : 0;
    const shown = cs.slice(page * pageSize, (page + 1) * pageSize);
    const meta = q("odFeedMeta");
    if (meta) meta.textContent = cs.length ? (cs.length + " Coins · " + (pages > 1 ? "Seite " + (page + 1) + "/" + pages + " · " : "") + "Stand " + scanTime(d.hl_scan.ts)) : "kein aktiver Scan";
    const html = cs.length ? shown.map((c) => {
      const on = cur && cur.coin === c.coin, price = scanPrice(c, ctx), status = scanStatus(c, d);
      const title = c.coin + " · letzter Check " + scanTime(c.last_check) + (c.stop_pct != null ? " · Stop " + Number(c.stop_pct).toFixed(2) + "%" : "");
      return '<button type="button" class="od-feed-coin' + (on ? " on" : "") + '" data-od-coin="' + esc(c.coin) + '" title="' + esc(title) + '">' +
        '<div class="od-feed-top"><span class="od-feed-sym">' + coinHtml(c.coin, null, ctx, "") + '<b>' + esc(cleanSym(c.coin)) + '</b></span><b class="od-mono">' + esc(scanPx(price)) + '</b></div>' +
        '<div class="od-feed-state ' + status.cls + '">' + esc(on ? "wird geprüft · " + status.text : status.text) + '</div>' +
        '<div class="od-feed-line"><span>Check ' + esc(scanTime(c.last_check)) + '</span><b>Stop ' + (c.stop_pct != null ? esc(Number(c.stop_pct).toFixed(1)) + "%" : "–") + '</b></div>' +
        '</button>';
    }).join("") : '<div class="mut">Keine Coins aktiv geprüft.</div>';
    const grid = q("odFeedGrid");
    if (grid && grid.__h !== html) { grid.innerHTML = html; grid.__h = html; }
    if (arena) { arena.hidden = true; arena.textContent = ""; } // v122: arena "prüft …" banner hidden
    if (isNarrow() && st.view === "cockpit" && !st.fs) {
      const box = q("odScaleBox"), deck = q("odDeck");
      if (box && deck) box.style.height = Math.ceil(deck.offsetHeight * (st.scale || 1)) + "px";
    }
  }

  function syncBubbles(ctx) {
    const items = (ctx && ctx.watchItems) || [];
    const target = Math.min(16, Math.max(items.length, 0));
    if (!target) { st.bubbles = []; return; }
    while (st.bubbles.length < target) {
      const it = items[st.bubbles.length % items.length];
      st.bubbles.push({
        x: 0.08 + Math.random() * 0.84, y: 0.18 + Math.random() * 0.72,
        vx: (Math.random() - 0.5) * 0.03, vy: -0.015 - Math.random() * 0.025,
        r: 12 + Math.random() * 4, ph: Math.random() * 6.28, item: it
      });
    }
    st.bubbles.length = target;
    st.bubbles.forEach((b, i) => { b.item = items[i % items.length]; });
  }

  // GB-186 v131: Vault + Coin Race follow the markets the trend agent watches now (hl_scan = top 10 by
  // open interest per category: Krypto, Aktien, Indizes/ETFs, Rohstoffe/FX), re-ranked hourly.
  function tradedCoins(d) {
    const out = [], seen = new Set();
    scanCoins(d).forEach((c) => { const k = cleanSym(c.coin).toUpperCase(); if (!seen.has(k)) { seen.add(k); out.push(c); } });
    return out;
  }
  function tradedSet(d) { return new Set(tradedCoins(d).map((c) => cleanSym(c.coin).toUpperCase())); }
  function chg24(coin, ctx) {
    const cx = (ctx && ctx.ctxs) || {};
    const c = cx[coin] || cx[cleanSym(coin)];
    if (!c) return null;
    const prev = Number(c.prev);
    let mark = ctx && ctx.markOf ? Number(ctx.markOf(coin)) : NaN;
    if (!isFinite(mark) || mark <= 0) mark = Number(c.mark);
    if (!isFinite(prev) || prev <= 0 || !isFinite(mark) || mark <= 0) return null;
    return (mark - prev) / prev * 100;
  }
  const pctTxt = (v) => v == null || !isFinite(v) ? "\u2013" : (v >= 0 ? "+" : "") + Number(v).toFixed(1) + "%";
  // closed trades of the current strategy only: trend trades
  function stratClosed(ctx) {
    const d = (ctx && ctx.d) || {};
    const closed = (ctx && ctx.closed) || d.closed_list || [];
    const set = tradedSet(d);
    return closed.filter((c) => {
      const ag = String(c.agent || "").toLowerCase();
      return ag === "trend";
    });
  }
  function openByCoin(ctx) {
    const m = new Map();
    ((ctx && ctx.pos) || []).forEach((p) => { const k = cleanSym(p.market).toUpperCase(); if (!m.has(k)) m.set(k, p); });
    return m;
  }

  function syncVault(ctx) {
    // v126: the pile holds the coins traded now (one token per coin), rim = 24h change from Hyperliquid
    const coins = tradedCoins((ctx && ctx.d) || {});
    const key = coins.map((c) => { const ch = chg24(c.coin, ctx); return c.coin + ":" + (ch == null ? "n" : ch >= 0 ? "u" : "d"); }).join(",");
    if (key === st.vaultKey) return;
    const prevKeys = new Set(st.vaultCoins.map((c) => c.coin));
    st.vaultKey = key;
    const old = new Map(st.vaultCoins.map((c) => [c.coin, c]));
    st.vaultCoins = coins.map((c, i) => {
      const ch = chg24(c.coin, ctx);
      const keep = old.get(c.coin);
      const base = { coin: c.coin, pnl: ch == null ? 0 : ch, info: iconInfo(c.coin, null, ctx) };
      if (keep) return Object.assign(keep, base);
      return Object.assign({ x: 0.1 + ((i * 37) % 80) / 100, y: 0.88 - Math.floor(i / 14) * 0.11, vx: 0, vy: 0, r: 10.5 }, base);
    });
    if (prevKeys.size && coins.some((c) => !prevKeys.has(c.coin))) {
      const nc = st.vaultCoins.find((c) => !prevKeys.has(c.coin));
      if (nc) { nc.y = 0.08; nc.x = 0.56; }
    }
  }

  function updateDom(ctx) {
    if (!st.root || !ctx || !ctx.d) return;
    const d = ctx.d, r = ctx.r || d.risk || {}, pos = ctx.pos || [], closed = ctx.closed || d.closed_list || [], sigs = d.signals || [];
    const vm = String(d.mode || "PAPER").toUpperCase();
    const openPnl = ctx.openPnl != null ? Number(ctx.openPnl) : pos.reduce((a, p) => a + Number(p.pnl_usd || 0), 0);
    const realizedEq = ctx.realizedEq != null ? Number(ctx.realizedEq) : Number(r.hyperliquid_cash != null ? r.hyperliquid_cash : (r.perps_cash || 0));
    const eqLive = ctx.eqLive != null ? Number(ctx.eqLive) : (realizedEq + openPnl);
    const baseEq = Number(r.session_start_cash || realizedEq || 0);
    const closedPnl = closed.reduce((a, c) => a + Number(c.pnl_usd || 0), 0);
    const totPnl = closedPnl + openPnl;
    const rmEl = q("odRunMode"); if (rmEl) rmEl.textContent = "octo deck · " + (vm === "LIVE" ? "cash live" : vm.toLowerCase());
    const clkEl = q("odClk"); if (clkEl) clkEl.textContent = new Date().toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " CET";
    const eqEl = q("odEqVal"); if (eqEl) eqEl.textContent = usd(realizedEq); // GB-172: unified Hyperliquid Cash
    const dlEl = q("odEqDelta");
    if (dlEl) { dlEl.textContent = susd(totPnl); dlEl.className = "od-pill " + (totPnl >= 0 ? "pos" : "neg"); }
    const frEl = q("odEqFrom");
    if (frEl) frEl.textContent = "from " + usd(baseEq) + " · 24/7 " + susd(r.session_pnl || 0);

    const wins = closed.filter((c) => Number(c.pnl_usd || 0) > 0).length;
    const totalTr = closed.length;
    const wr = closed.length ? Math.round(100 * wins / closed.length) : 0;
    const maxHold = (!r.meme_enabled && r.max_open) ? Number(r.max_open) : Number(r.max_perps || 10);
    const wEl = q("odWon"); if (wEl) wEl.innerHTML = wins + "<small>/" + totalTr + "</small>";
    const wrEl = q("odWr"); if (wrEl) wrEl.textContent = wr + "%";
    const hEl = q("odHold"); if (hEl) hEl.innerHTML = pos.length + "<small>/" + maxHold + "</small>";

    // Module 1 count
    const bubEl = q("odBubCnt"); if (bubEl) bubEl.textContent = ((ctx.watchItems || []).length) + " watching";

    // Module 2 header
    const sel = ctx.sel || "BTC";
    const chEl = q("odChCoin");
    if (chEl) chEl.innerHTML = coinHtml(sel, null, ctx, "neu") + '<b class="od-mono">' + esc(cleanSym(sel)) + "</b>";

    // Module 3: Filter Scanner
    const blockedCnt = sigs.filter((s) => s.verdict === "skip").length;
    const scCnt = q("odScanCnt");
    if (scCnt) {
      const nScan = scanCoins(d).length;
      scCnt.textContent = d.hl_scan ? (d.hl_scan.universe && d.hl_scan.universe.categories ? nScan + " Coins · " + [["crypto", "Krypto"], ["stocks", "Aktien"], ["indices_etf", "Indizes/ETF"], ["commod_fx_other", "Rohstoffe/FX"]].map((k) => k[1] + " " + ((d.hl_scan.universe.categories[k[0]] || []).map((c) => String(c).split(":").pop()).join(" ") || "–")).join(" · ") : nScan + " Coins") : blockedCnt + " blocked";
      scCnt.classList.toggle("red", !d.hl_scan);
    }
    renderScanner(ctx);

    // Module 4: Exit Monitor (display-only)
    const exCnt = q("odExitCnt"); if (exCnt) exCnt.textContent = totalTr + " hits";
    const lastC = closed[0] || null;
    if (lastC && st.lastCloseId !== lastC.id) {
      if (st.lastCloseId != null) { st.exitPulse = 1; st.eyeReact = Number(lastC.pnl_usd || 0) >= 0 ? 1 : -1; }
      st.lastCloseId = lastC.id;
    }
    const exBody = q("odExitBody");
    if (exBody) {
      const lp = lastC ? Number(lastC.pnl_usd || 0) : 0;
      const dCls = !lastC ? "hold" : lp >= 0 ? "" : "loss";
      const dLab = !lastC ? "HOLD" : (String(lastC.reason || "").toLowerCase().includes("tp") ? "TP1" : "EXIT");
      const pnlCol = !lastC ? "#7dd3fc" : lp >= 0 ? "#22e58b" : "#ff4769";
      const sub = lastC ? (cleanSym(lastC.market) + " · " + wins + "W/" + (closed.length - wins) + "L · Nur Anzeige") : "Nur Anzeige · auto exit";
      exBody.innerHTML =
        '<div class="od-exit-pnl" style="color:' + pnlCol + '">' + (lastC ? susd(lp) : "–") + "</div>" +
        '<div class="od-exit-disc ' + dCls + '">' + dLab + "</div>" +
        '<div class="od-exit-sub od-mono">' + esc(sub) + "</div>";
    }

    // Module 5: Signal Sonar caption
    const goCnt = sigs.filter((s) => s.verdict === "go").length;
    const snCnt = q("odSonarCnt"); if (snCnt) snCnt.textContent = pos.length + " open · " + goCnt + " go";
    const snCap = q("odSonarCap");
    if (snCap) {
      if (pos.length) {
        const p0 = pos[0];
        snCap.innerHTML = esc(String(p0.agent || "").toUpperCase()) + " <b>" + esc(String(p0.side || "").toUpperCase()) + "</b> " + esc(cleanSym(p0.market)) + " " + susd(p0.pnl_usd);
      } else if (scanCurrent(ctx)) {
        const c = scanCurrent(ctx);
        snCap.innerHTML = "prüft <b>" + esc(cleanSym(c.coin)) + "</b> · " + esc(scanStatus(c, ctx.d).text);
      } else if (sigs.length) {
        const s0 = sigs[0];
        snCap.innerHTML = esc(String(s0.agent || "").toUpperCase()) + " <b>" + esc(String(s0.verdict || "").toUpperCase()) + "</b> " + esc(cleanSym(s0.market));
      } else snCap.textContent = "Scanning watchlists…";
    }

    // Module 6: Throttle
    const isRed = !!(r.red && r.red.red);
    const ratio = Math.max(0.08, Math.min(1, pos.length / Math.max(1, maxHold)));
    const pctH = Math.round((isRed ? Math.min(0.5, ratio) : ratio) * 100);
    const tmEl = q("odThrotMode"); if (tmEl) tmEl.textContent = isRed ? "defensive · ½" : ratio > 0.65 ? "full gas" : "cruising";
    const flEl = q("odFill"); if (flEl) { flEl.style.height = pctH + "%"; flEl.className = "od-fill" + (isRed ? " red" : ""); }
    const thEl = q("odThumb"); if (thEl) thEl.style.bottom = pctH + "%";
    const gsEl = q("odGaugeSub"); if (gsEl) gsEl.textContent = "F&G " + (r.fng == null ? "–" : r.fng) + " · " + pos.length + "/" + maxHold + " open";

    // Module 7: Coin Race
    renderRace(ctx);

    // Module 8: Vault numbers
    const vClosed = stratClosed(ctx); // v131: vault counts only trend trades
    const sumW = vClosed.reduce((a, c) => a + (Number(c.pnl_usd || 0) > 0 ? Number(c.pnl_usd) : 0), 0);
    const sumL = vClosed.reduce((a, c) => a + (Number(c.pnl_usd || 0) < 0 ? Number(c.pnl_usd) : 0), 0);
    const best = vClosed.slice().sort((a, b) => Number(b.pnl_usd || 0) - Number(a.pnl_usd || 0))[0];
    const vwEl = q("odVaultWin"); if (vwEl) vwEl.textContent = susd(sumW);
    const vlEl = q("odVaultLoss"); if (vlEl) vlEl.textContent = susd(sumL);
    const vbEl = q("odVaultBest"); if (vbEl) vbEl.textContent = best ? ("best " + cleanSym(best.market) + " " + susd(best.pnl_usd)) : "–";

    syncBubbles(ctx);
    syncVault(ctx);
    drawMiniCurve(ctx);
    drawChart(ctx);
    drawGauge(ctx);
  }

  function renderScanner(ctx) {
    const body = q("odScanBody"); if (!body || !ctx || !ctx.d) return;
    renderFeed(ctx);
    if (ctx.d.hl_scan) {
      const c = scanCurrent(ctx);
      if (c) {
        const price = scanPrice(c, ctx), status = scanStatus(c);
        const why = trendWhy(c, ctx.d);
        const rg = c.trend_regime || "–";
        const rows = [
          { k: "PREIS", v: scanPx(price), d: "c" },
          { k: "KATEGORIE", v: catOf(c), d: "c" },
          { k: "REGIME", v: String(rg).replace("TREND_UP", "TREND UP").replace("TREND_DOWN", "TREND DOWN"), d: /^TREND/.test(rg) ? "g" : "m" },
          { k: "STATUS", v: status.text, d: status.cls === "hot" ? "g" : status.key === "btc" ? "r" : "m" },
          { k: "GRUND", v: why ? why.replace(/^not routed/i, "nicht geroutet").replace(/\s*\(.*\)\s*$/, "").slice(0, 26) : "–", d: status.key === "signal" ? "g" : "m" },
          { k: "CHECK", v: scanTime(c.last_check), d: "m" }
        ];
        const html =
          '<div class="od-scan-grid">' +
            '<div class="od-reticle"><i></i><i></i><i></i><i></i>' + coinHtml(c.coin, null, ctx, "lg neu") + "</div>" +
            '<div class="od-checks">' + rows.map((x) => '<div class="od-chk"><i class="' + x.d + '"></i><span>' + x.k + "</span><b>" + esc(x.v) + "</b></div>").join("") + "</div>" +
          "</div>" +
          '<div class="od-scan-ft"><span class="od-scan-sym">' + esc(cleanSym(c.coin)) + '</span><span class="od-stamp obs" title="' + esc(status.text) + '">wird geprüft</span></div>';
        if (body.__scanH !== html) { body.innerHTML = html; body.__scanH = html; }
        return;
      }
      if (!scanAgents(ctx.d).length) { body.innerHTML = '<div class="mut" style="padding:16px 0">Keine aktiven Agenten.</div>'; body.__scanH = null; return; }
    }
    body.__scanH = null;
    const activeAgents = Array.isArray(ctx.d.agents) ? ctx.d.agents : null;
    const sigs = (ctx.d.signals || []).filter((s) => !activeAgents || activeAgents.includes(s.agent));
    const top = (!activeAgents || activeAgents.includes("memessniff")) ? (((ctx.d.memessniff || {}).top) || []) : [];
    const pool = sigs.length ? sigs.slice(0, 12).map((s) => ({ kind: "sig", s })) : top.slice(0, 8).map((m) => ({ kind: "meme", m }));
    if (!pool.length) { body.innerHTML = '<div class="mut" style="padding:16px 0">Keine Signale im Feed.</div>'; return; }
    const pick = pool[st.scanIdx % pool.length];
    const AG = ctx.AG_NAME || {};
    let sym = "?", obj = null, stampCls = "obs", stampTxt = "WATCH", rows = [];
    if (pick.kind === "sig") {
      const s = pick.s; sym = s.market; obj = s;
      const v = String(s.verdict || "").toLowerCase();
      stampCls = v === "go" ? "go" : v === "skip" ? "skip" : "obs";
      stampTxt = v === "go" ? "CLEAN" : v === "skip" ? "BLOCKED" : "SHADOW";
      rows = [
        { k: "AGENT", v: AG[s.agent] || s.agent || "–", d: "c" },
        { k: "SIDE", v: String(s.side || "–").toUpperCase(), d: s.side === "long" ? "g" : "r" },
        { k: "ENTRY", v: px(s.entry), d: "c" },
        { k: "STOP", v: px(s.stop), d: s.stop ? "g" : "m" },
        { k: "LEV", v: s.lev ? s.lev + "x" : "–", d: "c" },
        { k: "FILTER", v: String(s.reason || (v === "go" ? "rules ok" : "–")).slice(0, 22), d: v === "go" ? "g" : "r" }
      ];
    } else {
      const m = pick.m; sym = m.symbol; obj = Object.assign({ kind: "meme" }, m);
      rows = [
        { k: "VOL 1H", v: usdK(m.vol1), d: Number(m.vol1 || 0) >= 150000 ? "g" : "r" },
        { k: "MC", v: usdK(m.mc), d: Number(m.mc || 0) > 0 ? "g" : "m" },
        { k: "POSTS", v: (m.posts_1h || 0) + " / 1h", d: Number(m.posts_1h || 0) > 0 ? "g" : "m" },
        { k: "PF 1H", v: String(m.pf_1h || 0), d: "c" },
        { k: "SRC", v: String(m.source || "–").slice(0, 14), d: "c" },
        { k: "VERIF", v: m.verified ? "yes" : "no", d: m.verified ? "g" : "m" }
      ];
    }
    body.innerHTML =
      '<div class="od-scan-grid">' +
        '<div class="od-reticle' + (stampCls === "skip" ? " blk" : "") + '"><i></i><i></i><i></i><i></i>' + coinHtml(sym, obj, ctx, "lg " + (stampCls === "go" ? "pos" : stampCls === "skip" ? "neg" : "neu")) + "</div>" +
        '<div class="od-checks">' + rows.map((x) => '<div class="od-chk"><i class="' + x.d + '"></i><span>' + x.k + "</span><b>" + esc(x.v) + "</b></div>").join("") + "</div>" +
      "</div>" +
      '<div class="od-scan-ft"><span class="od-scan-sym">' + esc(cleanSym(sym)) + '</span><span class="od-stamp ' + stampCls + '">' + stampTxt + "</span></div>";
  }

  function renderRace(ctx) {
    const body = q("odRaceBody"), leadEl = q("odRaceLead");
    if (!body || !ctx || !ctx.d) return;
    // v126: one lane per market watched now, ranked by 24h % change (Hyperliquid prevDayPx vs mark)
    // v131: grouped by trend category (Krypto, Aktien, Indizes/ETFs, Rohstoffe/FX), each lane tagged with its trend check status
    const openMap = openByCoin(ctx);
    const rows = tradedCoins(ctx.d).map((c) => {
      const k = cleanSym(c.coin).toUpperCase();
      const op = openMap.get(k) || null;
      const pct = chg24(c.coin, ctx);
      const ci = CAT_ORDER.indexOf(c.category);
      return { sym: c.coin, obj: op, pct: pct == null ? 0 : pct, has: pct != null, open: !!op, shadow: !!(op && (op.cap_shadow || op.shadow)), cat: ci < 0 ? CAT_ORDER.length : ci, catName: catOf(c), stt: scanStatus(c, ctx.d) };
    }).sort((a, b) => (a.cat - b.cat) || (Number(b.has) - Number(a.has)) || (b.pct - a.pct));
    const maxPct = Math.max(5, ...rows.map((x) => Math.abs(x.pct)));
    const scaleMax = maxPct <= 6 ? 6 : maxPct <= 15 ? 15 : maxPct <= 30 ? 30 : maxPct <= 60 ? 60 : Math.ceil(maxPct / 20) * 20;
    const entryX = 20; // % from left
    const mapX = (p) => Math.max(4, Math.min(96, entryX + (p / scaleMax) * (100 - entryX - 4)));

    const leader = rows.filter((x) => x.has)[0];
    if (leadEl) leadEl.textContent = leader ? ("leader " + cleanSym(leader.sym) + " " + pctTxt(leader.pct) + " 24h") : "\u2013";

    const t1 = Math.round(scaleMax * 0.25), t2 = Math.round(scaleMax * 0.5), t3 = Math.round(scaleMax * 0.9);
    let html =
      '<div class="od-race-hdr"><span></span><div class="od-race-scale">' +
        '<span style="left:' + entryX + '%">ENTRY</span>' +
        '<span style="left:' + mapX(t1).toFixed(1) + '%">+' + t1 + "%</span>" +
        '<span style="left:' + mapX(t2).toFixed(1) + '%">+' + t2 + "%</span>" +
        '<span style="left:' + mapX(t3).toFixed(1) + '%">+' + t3 + "%</span>" +
      "</div><span></span></div>" +
      '<div class="od-race-rows"><div class="od-race-entry" style="left:calc(82px + 8px + (100% - 82px - 64px - 16px) * ' + (entryX / 100) + ')"></div>';

    const sc = stratClosed(ctx);
    let lastCat = null;
    rows.forEach((rw, idx) => {
      if (rw.cat !== lastCat) {
        lastCat = rw.cat;
        const grp = rows.filter((x) => x.cat === rw.cat), nIn = grp.filter((x) => x.stt.key !== "off" && x.stt.key !== "load").length;
        html += '<div class="od-race-banner">' + esc(rw.catName.toUpperCase()) + " · " + grp.length + " MÄRKTE · " + nIn + " IM TREND</div>";
      }
      const x = mapX(rw.pct), isPos = rw.pct >= 0;
      const barL = isPos ? entryX : x, barW = Math.max(1.5, Math.abs(x - entryX));
      const tag = rw.open ? '<span class="od-race-tag op">' + (rw.shadow ? "SHADOW" : "OPEN") + "</span>" : '<span class="od-race-tag cl" title="' + esc(rw.stt.text) + '">' + esc(rw.stt.short) + "</span>";
      html +=
        '<div class="od-race-row">' +
          '<div class="od-race-sym">' + tag + esc(cleanSym(rw.sym)) + "</div>" +
          '<div class="od-race-lane">' +
            '<div class="od-race-bar ' + (isPos ? "pos" : "neg") + '" style="left:' + barL.toFixed(1) + "%;width:" + barW.toFixed(1) + '%"></div>' +
            '<div class="od-race-dot" style="left:' + x.toFixed(1) + '%">' + coinHtml(rw.sym, rw.obj, ctx, isPos ? "pos" : "neg") + "</div>" +
          "</div>" +
          '<div class="od-race-pnl" style="color:' + (isPos ? "#22e58b" : "#ff4769") + '">' + (rw.has ? pctTxt(rw.pct) : "\u2013") + "</div>" +
        "</div>";
      if (idx === Math.min(3, rows.length - 1) && sc.length) {
        const lc = sc[0], lp = Number(lc.pnl_usd || 0);
        html += '<div class="od-race-banner' + (lp < 0 ? " neg" : "") + '">' + esc(cleanSym(lc.market)) + " CLOSED " + susd(lp) + "</div>";
      }
    });
    for (let k = rows.length; k < 8; k++) {
      html += '<div class="od-race-row ghost"><div class="od-race-sym">open lane</div><div class="od-race-lane"></div><div class="od-race-pnl">\u2013</div></div>';
    }
    html += "</div>";
    if (body.__h !== html) { body.innerHTML = html; body.__h = html; }
  }

  function drawMiniCurve(ctx) {
    const f = fitCv(q("odMiniCv")); if (!f || !ctx || !ctx.d) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    const cv = (ctx.d.curve || []).map((p) => Number(p[1]));
    if (cv.length < 2) return;
    const lo = Math.min(...cv), hi = Math.max(...cv), span = Math.max(1e-6, hi - lo);
    const up = cv[cv.length - 1] >= cv[0], col = up ? "#22e58b" : "#ff4769";
    const X = (i) => 4 + (i / (cv.length - 1)) * (w - 14);
    const Y = (v) => 8 + (1 - (v - lo) / span) * (h - 14);
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, up ? "rgba(34,229,139,.32)" : "rgba(255,71,105,.3)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.beginPath(); g.moveTo(X(0), h);
    cv.forEach((v, i) => g.lineTo(X(i), Y(v)));
    g.lineTo(X(cv.length - 1), h); g.closePath(); g.fillStyle = gr; g.fill();
    g.beginPath(); cv.forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)));
    g.strokeStyle = col; g.lineWidth = 2; g.stroke();
    const lx = X(cv.length - 1), ly = Y(cv[cv.length - 1]);
    g.beginPath(); g.arc(lx, ly, 4.5, 0, Math.PI * 2); g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 10; g.fill(); g.shadowBlur = 0;
  }

  function drawChart(ctx) {
    const f = fitCv(q("odChCv")); if (!f || !ctx || !ctx.d) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    const cs = (ctx.candles && ctx.candles.length >= 6) ? ctx.candles.slice(-46) :
      ((ctx.spark && ctx.sel && ctx.spark[ctx.sel] && ctx.spark[ctx.sel].length >= 6) ? ctx.spark[ctx.sel].slice(-46) : null);
    const padL = 8, padR = 54, padT = 22, padB = 10, pw = w - padL - padR, ph = h - padT - padB;

    if (cs && cs.length >= 2) {
      const highs = cs.map((c) => Number(c.high != null ? c.high : Math.max(c.open, c.close)));
      const lows = cs.map((c) => Number(c.low != null ? c.low : Math.min(c.open, c.close)));
      const lo = Math.min(...lows), hi = Math.max(...highs), span = Math.max(1e-9, hi - lo);
      const Y = (v) => padT + (1 - (v - lo) / span) * ph;
      const baseY = Y(cs[0].open);
      g.setLineDash([3, 3]); g.strokeStyle = "rgba(148,184,210,.22)"; g.beginPath(); g.moveTo(padL, baseY); g.lineTo(w - padR, baseY); g.stroke(); g.setLineDash([]);
      const step = pw / cs.length, bw = Math.max(2, step * 0.58);
      cs.forEach((c, i) => {
        const cx = padL + (i + 0.5) * step, up = c.close >= c.open, col = up ? "#22e58b" : "#ff4769";
        const yH = Y(highs[i]), yL = Y(lows[i]), yO = Y(c.open), yC = Y(c.close);
        g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(cx, yH); g.lineTo(cx, yL); g.stroke();
        g.fillStyle = col; g.fillRect(cx - bw / 2, Math.min(yO, yC), bw, Math.max(1.6, Math.abs(yC - yO)));
      });
      const last = cs[cs.length - 1], pct = cs[0].open ? ((last.close - cs[0].open) / cs[0].open * 100) : 0;
      const lx = padL + (cs.length - 0.5) * step, ly = Y(last.close);
      st.chartTip = { x: lx / w, y: ly / h };
      const col = pct >= 0 ? "#22e58b" : "#ff4769";
      // top-left real label
      const pMatch = (ctx.pos || []).find((p) => p.market === ctx.sel);
      g.font = "700 10px ui-monospace,monospace"; g.fillStyle = pMatch ? (pMatch.pnl_usd >= 0 ? "#22e58b" : "#ff4769") : "#8a99ad";
      g.fillText(pMatch ? ("OPEN " + susd(pMatch.pnl_usd)) : ("MARK " + px(last.close)), 8, 13);
      // right % pill
      const tag = (pct >= 0 ? "+" : "") + pct.toFixed(2) + "%";
      const by = Math.max(14, Math.min(h - 14, ly));
      g.fillStyle = col; g.beginPath(); g.roundRect(w - 50, by - 9, 46, 18, 5); g.fill();
      g.fillStyle = pct >= 0 ? "#042414" : "#fff"; g.font = "800 10px ui-monospace,monospace"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(tag, w - 27, by + 0.5); g.textAlign = "start";
    } else {
      // Fallback to real equity curve so chart is never blank
      const cv = (ctx.d.curve || []).map((p) => Number(p[1]));
      if (cv.length >= 2) {
        const lo = Math.min(...cv), hi = Math.max(...cv), span = Math.max(1e-6, hi - lo);
        const X = (i) => padL + (i / (cv.length - 1)) * pw, Y = (v) => padT + (1 - (v - lo) / span) * ph;
        const up = cv[cv.length - 1] >= cv[0], col = up ? "#22e58b" : "#ff4769";
        g.beginPath(); cv.forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)));
        g.strokeStyle = col; g.lineWidth = 2; g.stroke();
        st.chartTip = { x: X(cv.length - 1) / w, y: Y(cv[cv.length - 1]) / h };
        g.font = "700 10px ui-monospace,monospace"; g.fillStyle = col; g.fillText("CURVE " + susd(cv[cv.length - 1]), 8, 13);
      }
    }
  }

  function drawGauge(ctx) {
    const f = fitCv(q("odGaugeCv")); if (!f || !ctx || !ctx.d) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    const r = ctx.r || ctx.d.risk || {};
    const fng = r.fng != null ? Math.max(0, Math.min(100, Number(r.fng))) : 50;
    const nowS = Date.now() / 1000;
    const trades24 = (ctx.d.closed_list || []).filter((c) => { let t = Number(c.closed_at || 0); if (t > 1e12) t /= 1000; return t >= nowS - 86400 && t <= nowS + 60; }).length;
    const cx = w * 0.5, cy = h * 0.62, rad = Math.min(w * 0.36, h * 0.48);
    const a0 = Math.PI * 0.78, a1 = Math.PI * 2.22, span = a1 - a0;
    const isRed = !!(r.red && r.red.red);
    const frac = Math.max(0.06, Math.min(1, fng / 100));
    g.lineCap = "round"; g.lineWidth = 7;
    g.strokeStyle = "rgba(148,184,210,.14)"; g.beginPath(); g.arc(cx, cy, rad, a0, a1); g.stroke();
    g.strokeStyle = isRed ? "#ff4769" : "#22e58b"; g.shadowColor = g.strokeStyle; g.shadowBlur = 10;
    g.beginPath(); g.arc(cx, cy, rad, a0, a0 + span * frac); g.stroke(); g.shadowBlur = 0;
    // needle
    const na = a0 + span * frac;
    g.strokeStyle = "#f8fafc"; g.lineWidth = 2.2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(na) * (rad - 8), cy + Math.sin(na) * (rad - 8)); g.stroke();
    g.fillStyle = "#f8fafc"; g.beginPath(); g.arc(cx, cy, 3.5, 0, Math.PI * 2); g.fill();
    // big number = real trades 24h
    g.fillStyle = "#f8fafc"; g.font = "800 18px InterDisplay,Inter,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(trades24), cx, cy + 16);
    g.fillStyle = "#6b7d93"; g.font = "600 9px ui-monospace,monospace"; g.fillText("trades / 24h", cx, cy + 31);
  }

  function stepBubbleTank(dt) {
    const f = fitCv(q("odTankCv")); if (!f) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    // subtle rising micro-bubbles
    g.fillStyle = "rgba(125,211,252,.16)";
    for (let i = 0; i < 18; i++) {
      const mx = ((i * 53 + st.sec * (4 + (i % 4))) % w);
      const my = h - (((i * 29 + st.sec * (10 + (i % 5) * 3)) % h));
      g.beginPath(); g.arc(mx, my, 1 + (i % 2), 0, Math.PI * 2); g.fill();
    }
    st.bubbles.forEach((b) => {
      b.x += b.vx * dt + Math.sin(st.sec * 1.1 + b.ph) * 0.008 * dt;
      b.y += b.vy * dt;
      if (b.y < 0.14) { b.y = 0.92; b.x = 0.08 + Math.random() * 0.84; }
      if (b.x < 0.06 || b.x > 0.94) b.vx = -b.vx;
      const bx = b.x * w, by = b.y * h;
      const info = iconInfo(b.item.market || b.item.coin, b.item.meme || null, st.ctx);
      const scanCur = scanCurrent(st.ctx);
      const scanOn = !!(scanCur && scanCur.coin === (b.item.market || b.item.coin));
      drawToken(g, bx, by, b.r * 0.72, info, scanOn ? "#22e58b" : "rgba(56,189,248,.6)");
      if (b.item.hlScan) {
        g.save(); g.font = "700 10px ui-monospace,monospace"; g.textAlign = "center"; g.textBaseline = "top";
        g.fillStyle = scanOn ? "#22e58b" : "#cbd5e1";
        g.fillText(cleanSym(b.item.coin), bx, Math.min(h - 12, by + b.r + 2)); g.restore();
      }
      // glass bubble sheen
      g.beginPath(); g.arc(bx, by, b.r, 0, Math.PI * 2);
      g.strokeStyle = "rgba(125,211,252,.28)"; g.lineWidth = 1; g.stroke();
      g.beginPath(); g.arc(bx - b.r * 0.3, by - b.r * 0.3, b.r * 0.22, 0, Math.PI * 2);
      g.fillStyle = "rgba(255,255,255,.32)"; g.fill();
    });
    // coral pop burst rings
    st.pops = st.pops.filter((p) => {
      p.t += dt * 1.4; if (p.t >= 1) return false;
      const px0 = p.x * w, py0 = p.y * h, rr = 8 + p.t * 16;
      g.save(); g.strokeStyle = "rgba(255,71,105," + (1 - p.t).toFixed(2) + ")"; g.lineWidth = 2;
      g.setLineDash([2.5, 4.5]); g.beginPath(); g.arc(px0, py0, rr, 0, Math.PI * 2); g.stroke(); g.restore();
      return true;
    });
  }

  function stepSonar(dt) {
    const f = fitCv(q("odSonarCv")); if (!f || !st.ctx || !st.ctx.d) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 3;
    st.radarAng = (st.radarAng + dt * 1.25) % (Math.PI * 2);
    g.fillStyle = "#08121c"; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(56,189,248,.16)"; g.lineWidth = 1;
    [0.33, 0.66, 1].forEach((k) => { g.beginPath(); g.arc(cx, cy, R * k, 0, Math.PI * 2); g.stroke(); });
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    // sweep wedge
    const sw = g.createConicGradient ? null : null;
    for (let i = 0; i < 14; i++) {
      const a = st.radarAng - i * 0.055;
      g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a - 0.06, a); g.closePath();
      g.fillStyle = "rgba(56,189,248," + ((1 - i / 14) * 0.24).toFixed(3) + ")"; g.fill();
    }
    // real blips: open positions + go signals + sniff top
    const sd = st.ctx.d, scan = scanCoins(sd), scanCur = scanCurrent(st.ctx);
    const pos = st.ctx.pos || [], sigs = (sd.signals || []).filter((s) => s.verdict === "go" && (!Array.isArray(sd.agents) || (sd.agents.includes(s.agent) && !s.stale))).slice(0, 6);
    const sn = (!Array.isArray(sd.agents) || sd.agents.includes("memessniff")) ? ((sd.memessniff || {}).top || []).slice(0, 5) : [];
    const blips = [];
    pos.forEach((p, i) => blips.push({ a: i * 1.3 + 0.4, d: 0.42 + (i % 3) * 0.16, col: Number(p.pnl_usd || 0) >= 0 ? "#22e58b" : "#ff4769", big: true, info: iconInfo(p.market, p, st.ctx) }));
    sigs.forEach((s, i) => blips.push({ a: i * 1.05 + 2.1, d: 0.52 + (i % 2) * 0.22, col: "#38bdf8", big: false }));
    sn.forEach((m, i) => blips.push({ a: i * 1.2 + 0.9, d: 0.72, col: "rgba(45,212,191,.75)", big: false }));
    scan.slice(0, 20).forEach((c, i, arr) => blips.push({ a: i * Math.PI * 2 / arr.length + 0.6, d: 0.76, col: scanCur && scanCur.coin === c.coin ? "#22e58b" : "#38bdf8", big: !!(scanCur && scanCur.coin === c.coin), info: iconInfo(c.coin, null, st.ctx) }));
    blips.forEach((b) => {
      const bx = cx + Math.cos(b.a) * R * b.d, by = cy + Math.sin(b.a) * R * b.d;
      if (b.big && b.info) drawToken(g, bx, by, 7.5, b.info, b.col);
      else { g.beginPath(); g.arc(bx, by, 2.8, 0, Math.PI * 2); g.fillStyle = b.col; g.fill(); }
    });
  }

  function stepVault(dt) {
    const f = fitCv(q("odVaultCv")); if (!f) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    const cs = st.vaultCoins;
    // simple 2D gravity + circle separation so real closed-trade coins stack cleanly at the bottom
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      c.vy += 1.8 * dt;
      c.y += c.vy * dt; c.x += c.vx * dt;
      c.vx *= 0.92; c.vy *= 0.96;
      const minX = (c.r + 3) / w, maxX = 1 - minX, maxY = 1 - (c.r + 3) / h;
      if (c.x < minX) { c.x = minX; c.vx = Math.abs(c.vx) * 0.3; }
      if (c.x > maxX) { c.x = maxX; c.vx = -Math.abs(c.vx) * 0.3; }
      if (c.y > maxY) { c.y = maxY; c.vy = 0; }
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < cs.length; i++) {
        for (let j = i + 1; j < cs.length; j++) {
          const a = cs[i], b = cs[j];
          const dx = (b.x - a.x) * w, dy = (b.y - a.y) * h, dist = Math.hypot(dx, dy) || 0.01, minD = a.r + b.r + 2.2;
          if (dist < minD) {
            const ov = (minD - dist) * 0.52, nx = dx / dist, ny = dy / dist;
            a.x -= (nx * ov) / w; a.y -= (ny * ov) / h;
            b.x += (nx * ov) / w; b.y += (ny * ov) / h;
          }
        }
      }
    }
    cs.forEach((c) => drawToken(g, c.x * w, c.y * h, c.r, c.info, c.pnl >= 0 ? "#22e58b" : "#ff4769"));
    // v117: coins dropped by Arm 7 fall and splash onto the pile
    st.fallers = (st.fallers || []).filter((c) => {
      c.life -= dt; if (c.life <= 0) return false;
      c.vy += 1.8 * dt; c.y += c.vy * dt;
      const floor = 1 - 34 / h;
      if (c.y > floor) { c.y = floor; c.vy = -Math.abs(c.vy) * 0.35; }
      g.save(); g.shadowColor = c.pnl >= 0 ? "#22e58b" : "#ff4769"; g.shadowBlur = 12;
      drawToken(g, c.x * w, c.y * h, 10.5, c.info, c.pnl >= 0 ? "#22e58b" : "#ff4769"); g.restore();
      return true;
    });
  }

  function bezPt(x0, y0, c1x, c1y, c2x, c2y, x1, y1, t) {
    const m = 1 - t;
    return [
      m * m * m * x0 + 3 * m * m * t * c1x + 3 * m * t * t * c2x + t * t * t * x1,
      m * m * m * y0 + 3 * m * m * t * c1y + 3 * m * t * t * c2y + t * t * t * y1
    ];
  }

  function bezD(x0, y0, c1x, c1y, c2x, c2y, x1, y1, t) {
    const m = 1 - t;
    return [
      3 * m * m * (c1x - x0) + 6 * m * t * (c2x - c1x) + 3 * t * t * (x1 - c2x),
      3 * m * m * (c1y - y0) + 6 * m * t * (c2y - c1y) + 3 * t * t * (y1 - c2y)
    ];
  }

  // v115: sample an arm curve and add a gentle traveling wave (anchored at root + tip)
  // v117: living undulation ~1 cycle / 2.6s + secondary harmonic on outer half
  function waveOff(t, sec, i, amp) {
    const ph = i * 0.9;
    const base = Math.sin(t * 6.0 - sec * 2.45 + ph);
    const harm = 0.42 * Math.sin(t * 11.0 - sec * 3.9 + ph * 1.7) * Math.max(0, (t - 0.3) / 0.7);
    return (base + harm) * amp;
  }

  const odMotionQuery = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  function odReducedMotion() { return !!(odMotionQuery && odMotionQuery.matches); }
  function armSamples(cv, i, sec, amp) {
    const N = 44, pts = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const p = bezPt(cv[0], cv[1], cv[2], cv[3], cv[4], cv[5], cv[6], cv[7], t);
      const dv = bezD(cv[0], cv[1], cv[2], cv[3], cv[4], cv[5], cv[6], cv[7], t);
      const dl = Math.hypot(dv[0], dv[1]) || 1;
      const env = Math.sin(Math.PI * t) * (0.35 + 0.65 * t);
      const off = waveOff(t, sec, i, amp) * env;
      pts.push([p[0] + (-dv[1] / dl) * off, p[1] + (dv[0] / dl) * off]);
    }
    return pts;
  }

  // v116: smooth Catmull-Rom spline through waypoints (for routed arms), gentle traveling wave
  function splineSamples(W, N, sec, amp) {
    const P = [W[0]].concat(W, [W[W.length - 1]]), raw = [];
    const segs = W.length - 1, per = 12;
    for (let sgm = 0; sgm < segs; sgm++) {
      const p0 = P[sgm], p1 = P[sgm + 1], p2 = P[sgm + 2], p3 = P[sgm + 3];
      for (let k = 0; k < per; k++) {
        const t = k / per, t2 = t * t, t3 = t2 * t;
        raw.push([0, 1].map((c) => 0.5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    raw.push(W[W.length - 1]);
    // resample evenly by index, add wave
    const out = [], M = raw.length - 1;
    for (let k = 0; k <= N; k++) {
      const f = (k / N) * M, j = Math.min(M - 1, Math.floor(f)), u = f - j;
      const x = raw[j][0] + (raw[j + 1][0] - raw[j][0]) * u, y = raw[j][1] + (raw[j + 1][1] - raw[j][1]) * u;
      const dx = raw[j + 1][0] - raw[j][0], dy = raw[j + 1][1] - raw[j][1], dl = Math.hypot(dx, dy) || 1;
      const t = k / N, env = Math.sin(Math.PI * t) * (0.35 + 0.65 * t);
      let off = waveOff(t, sec, 1, amp) * env;
      if (st.gapBand) off = Math.max(-st.gapBand, Math.min(st.gapBand, off)) * (t > 0.9 ? 1 : 1); // stay inside the gap
      out.push([x + (-dy / dl) * off, y + (dx / dl) * off]);
    }
    return out;
  }

  function ptAlong(pts, t) {
    const f = Math.max(0, Math.min(1, t)) * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)), u = f - k;
    return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * u, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * u, Math.atan2(pts[k + 1][1] - pts[k][1], pts[k + 1][0] - pts[k][0])];
  }

  // v115: smooth tapered glossy ribbon (muscular root ~19px -> delicate whip tip ~3px), soft rim highlight, round suction cups
  // v117: smooth tapered glossy ribbon + traveling swallowing bulges
  function drawTentacle(g, pts, scale, arm) {
    const N = pts.length - 1, sc = scale || 1;
    const bl = (st.bulges || []).filter((x) => x.arm === arm);
    const bulgeAt = (t) => {
      let s = 0;
      for (const b of bl) s += b.amp * Math.exp(-Math.pow((t - b.t) / 0.065, 2)) * Math.min(1, b.life * 2);
      return s;
    };
    const W = (t) => ((3.8 + 19.2 * Math.pow(1 - t, 1.5)) * sc / 2) * (1 + bulgeAt(t)); // half width: root ~23px -> tip ~3.8px
    const nrm = [];
    for (let k = 0; k <= N; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(N, k + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], dl = Math.hypot(dx, dy) || 1;
      nrm.push([-dy / dl, dx / dl]);
    }
    const side = (s, extra) => pts.map((p, k) => { const w = W(k / N) + (extra || 0); return [p[0] + nrm[k][0] * w * s, p[1] + nrm[k][1] * w * s]; });
    const ribbon = (L, R, tipR) => {
      g.beginPath();
      L.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
      const e = pts[N]; g.arc(e[0], e[1], Math.max(0.8, tipR), Math.atan2(L[N][1] - e[1], L[N][0] - e[0]), Math.atan2(R[N][1] - e[1], R[N][0] - e[0]), false);
      for (let k = N; k >= 0; k--) g.lineTo(R[k][0], R[k][1]);
      g.closePath();
    };
    g.save(); g.lineJoin = "round"; g.lineCap = "round";
    // dynamic drop shadow, offset down + slightly outward
    g.save(); g.shadowColor = "rgba(0,0,0,.85)"; g.shadowBlur = 16 * sc; g.shadowOffsetY = 8 * sc; g.shadowOffsetX = 2 * sc;
    g.fillStyle = "rgba(0,2,5,.92)"; ribbon(side(1), side(-1), W(1)); g.fill(); g.restore();
    const L = side(1), R = side(-1);
    const mx = (L[Math.round(N * 0.3)][0] + R[Math.round(N * 0.3)][0]) / 2, my = (L[Math.round(N * 0.3)][1] + R[Math.round(N * 0.3)][1]) / 2;
    const gr = g.createLinearGradient(mx + nrm[0][0] * 10, my + nrm[0][1] * 10, mx - nrm[0][0] * 10, my - nrm[0][1] * 10);
    gr.addColorStop(0, "#1c2733"); gr.addColorStop(0.42, "#121a24"); gr.addColorStop(1, "#080d13");
    g.fillStyle = gr; ribbon(L, R, W(1)); g.fill();
    g.beginPath();
    for (let k = 0; k <= N; k++) {
      const w = W(k / N), x = pts[k][0] + nrm[k][0] * w * 0.62, y = pts[k][1] + nrm[k][1] * w * 0.62;
      k ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = "rgba(176,214,236,.26)"; g.lineWidth = Math.max(0.8, 1.3 * sc); g.stroke();
    // glossy rim over swallowing lumps
    for (const b of bl) {
      if (b.t < 0.04 || b.t > 0.97) continue;
      const k = Math.round(b.t * N), w = W(b.t);
      g.save(); g.globalAlpha = 0.55 * Math.min(1, b.life * 2);
      g.strokeStyle = b.col || "rgba(45,212,191,.8)"; g.lineWidth = 1.6 * sc;
      g.beginPath(); g.arc(pts[k][0], pts[k][1], w * 0.78, 0, Math.PI * 2); g.stroke(); g.restore();
    }
    // suction cups, shifted slightly with wave slope + bulge width for 3D feel
    for (let k = 4; k < N - 2; k += 3) {
      const t = k / N, w = W(t), rr = Math.max(0.9, w * 0.46);
      const slope = (pts[Math.min(N, k + 1)][1] - pts[k - 1][1]) / ((pts[Math.min(N, k + 1)][0] - pts[k - 1][0]) || 1);
      const shift = Math.max(-0.18, Math.min(0.18, slope * 0.25));
      const cx = pts[k][0] - nrm[k][0] * w * (0.28 + shift), cy = pts[k][1] - nrm[k][1] * w * (0.28 + shift);
      const ang = Math.atan2(pts[Math.min(N, k + 1)][1] - pts[k - 1][1], pts[Math.min(N, k + 1)][0] - pts[k - 1][0]);
      g.save(); g.translate(cx, cy); g.rotate(ang);
      const cg = g.createRadialGradient(-rr * 0.25, -rr * 0.25, rr * 0.1, 0, 0, rr * 1.1);
      cg.addColorStop(0, "rgba(92,112,136,.42)"); cg.addColorStop(0.55, "rgba(40,52,68,.45)"); cg.addColorStop(1, "rgba(10,15,22,.2)");
      g.beginPath(); g.ellipse(0, 0, rr * 1.2, rr * 0.82, 0, 0, Math.PI * 2);
      g.fillStyle = cg; g.fill();
      g.strokeStyle = "rgba(150,176,200,.20)"; g.lineWidth = 0.7; g.stroke();
      g.restore();
    }
    g.restore();
  }

  function relEl(el, br, fx, fy) {
    if (!el) return null;
    const r = el.getBoundingClientRect(), s = odScale();
    return [(r.left - br.left) / s + (r.width / s) * fx, (r.top - br.top) / s + (r.height / s) * fy];
  }
  function relEdge(el, br, edge, off) {
    if (!el) return null;
    const r = el.getBoundingClientRect(), s = odScale();
    const L = (r.left - br.left) / s, T = (r.top - br.top) / s, Wd = r.width / s, H = r.height / s;
    if (edge === "left") return [L + off, T + H * 0.5];
    if (edge === "right") return [L + Wd + off, T + H * 0.5];
    if (edge === "bl") return [L + Wd * 0.2, T + H + off];
    if (edge === "br") return [L + Wd * 1.1, T + H + off];
    return [L + Wd * 0.5, T + H * 0.5];
  }
  function relBox(el, br) {
    if (!el) return null;
    const r = el.getBoundingClientRect(), s = odScale();
    return { l: (r.left - br.left) / s, t: (r.top - br.top) / s, w: r.width / s, h: r.height / s, r: (r.right - br.left) / s, b: (r.bottom - br.top) / s };
  }

  function beh(i) {
    if (!st.beh[i]) st.beh[i] = { ph: 0, t: 0, next: 0.6 + i * 0.35, idx: 0, tgt: -1, nextPick: 0, strike: -1, recoil: 0, row: 0, dir: 1, dwell: 0 };
    return st.beh[i];
  }
  function look(i) { st.lookArm = i; }
  function spawnBulge(arm, dir, col) {
    st.bulges.push({ arm, t: dir > 0 ? 0.06 : 0.94, dir, amp: 0.55 + Math.random() * 0.35, life: 1, col: col || null });
  }
  function fx(x, y, col, kind) { st.fx.push({ x, y, col, kind: kind || "ring", t: 0 }); }

  function curlTail(pts, hookAng, len, n) {
    // append a hooked J/C curl continuing from the tip, bending by hookAng total
    const N = pts.length - 1;
    let ang = Math.atan2(pts[N][1] - pts[N - 2][1], pts[N][0] - pts[N - 2][0]);
    let x = pts[N][0], y = pts[N][1];
    const step = len / n;
    for (let k = 1; k <= n; k++) {
      ang += hookAng / n;
      x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      pts.push([x, y]);
    }
    return pts;
  }

  function stepArmsAndEyes(dt) {
    const body = q("odBody"), cv = q("odArmsCv"), head = q("odHeadWrap");
    if (!body || !cv || !head) return;
    const f = fitCv(cv); if (!f) return;
    const { g, w, h } = f; g.clearRect(0, 0, w, h);
    if (window.OctoLife && window.OctoLife.ready && window.OctoLife.ready() && window.OctoLife.reachBegin)
      window.OctoLife.reachBegin("octo", cv, w, h);
    const S = st.sec;

    // ---------- beats: strain > < every ~8-9s, breathing exhale every ~18-20s ----------
    if (st.strainT < 0 && S > st.strainAt) st.strainT = 0;
    let strain = 0;
    if (st.strainT >= 0) {
      st.strainT += dt;
      const p = st.strainT / 0.75;
      strain = p < 1 ? Math.sin(Math.PI * Math.min(1, p)) : 0;
      if (p >= 1) { st.strainT = -1; st.strainAt = S + 8 + Math.random() * 1.2; }
    }
    if (st.breathT < 0 && S > st.breathAt) st.breathT = 0;
    let breath = 0;
    if (st.breathT >= 0) {
      st.breathT += dt;
      const p = st.breathT / 2.0;
      breath = p < 1 ? Math.sin(Math.PI * p) : 0;
      if (p >= 1) { st.breathT = -1; st.breathAt = S + 18 + Math.random() * 2; }
    }
    st.squash *= Math.max(0, 1 - dt * 4);

    // ---------- eyes ----------
    if (st.blinkT < 0 && S > st.blinkAt) { st.blinkT = 0; }
    let lid = 1;
    if (st.blinkT >= 0) {
      st.blinkT += dt * 1000;
      const p = st.blinkT / 150;
      lid = p < 0.5 ? 1 - p * 1.78 : 0.11 + (p - 0.5) * 1.78;
      if (p >= 1) { lid = 1; st.blinkT = -1; st.blinkAt = S + 2.6 + Math.random() * 1.9; }
    }
    st.eyeReact *= Math.max(0, 1 - dt * 1.8);
    // gaze target toward the arm currently acting
    const GAZE = [[-1, -0.55], [1, -0.55], [-1, -0.05], [1, -0.05], [-1, 0.35], [1, 0.3], [-0.55, 1], [0.55, 1]];
    const gz = GAZE[st.lookArm] || [0, 0];
    const tgx = gz[0] * 32 + Math.sin(S * 0.9) * 3, tgy = gz[1] * 18 + Math.cos(S * 0.7) * 2;
    const k = Math.min(1, dt * 9);
    st.gx += (tgx - st.gx) * k; st.gy += (tgy - st.gy) * k;
    const gx = st.gx, gy = st.gy;
    const reactY = st.eyeReact < -0.15 ? 0.65 : (1 + Math.max(0, st.eyeReact) * 0.12);
    const eL = q("odEyeL"), eR = q("odEyeR");
    if (eL && eR) {
      if (!eL.querySelector("path")) {
        eL.insertAdjacentHTML("beforeend", '<path class="od-chev" d="M-9 -26 L11 0 L-9 26" fill="none" stroke="#0b0e14" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" style="display:none"/>');
        eR.insertAdjacentHTML("beforeend", '<path class="od-chev" d="M9 -26 L-11 0 L9 26" fill="none" stroke="#0b0e14" stroke-width="15" stroke-linecap="round" stroke-linejoin="round" style="display:none"/>');
      }
      const straining = strain > 0.35;
      [eL, eR].forEach((e) => {
        const rc = e.querySelector("rect"), pc = e.querySelector("path");
        if (rc) rc.style.display = straining ? "none" : "";
        if (pc) pc.style.display = straining ? "" : "none";
      });
      let sy = Math.max(0.1, lid * reactY);
      if (breath > 0.05) sy = Math.min(sy, 1 - breath * 0.72); // calm relaxed slits while exhaling
      if (window.OctoLife && window.OctoLife.ready && window.OctoLife.ready()) sy = reactY < .65 ? .65 : Math.max(.85, reactY);
      eL.setAttribute("transform", "translate(" + (115 + gx * .38).toFixed(1) + "," + (218 + gy * .3).toFixed(1) + ") scale(1," + (sy * .70).toFixed(3) + ")");
      eR.setAttribute("transform", "translate(" + (245 + gx * .38).toFixed(1) + "," + (218 + gy * .3).toFixed(1) + ") scale(1," + (sy * .70).toFixed(3) + ")");
    }

    // ---------- head physics: bob, squash & stretch, strain, breath ----------
    const bobPh = Math.sin(S * 1.7);
    const bob = bobPh * 7 + breath * 6;
    let sx = 1 - bobPh * 0.045 - st.squash * 0.06, syh = 1 + bobPh * 0.05 + st.squash * 0.05;
    sx += strain * 0.09; syh -= strain * 0.10;
    sx += breath * 0.02; syh -= breath * 0.02;
    head.style.transform = "translate3d(0," + bob.toFixed(1) + "px,0) scale(" + sx.toFixed(3) + "," + syh.toFixed(3) + ")";
    head.style.transformOrigin = "50% 70%";

    // mobile stacked "Karten" view only; scaled cockpit keeps the full desktop radial arms
    const mob = w < 800 && !(st.root && st.root.classList.contains("od-cockpit"));
    const br = body.getBoundingClientRect(), hr = head.getBoundingClientRect(), sc0 = odScale();
    const hx = (hr.left - br.left + hr.width / 2) / sc0, hy = (hr.top - br.top + hr.height / 2) / sc0;
    const headR = Math.max(20, (hr.width / sc0) * 0.47);
    st.headC = { x: hx, y: hy, r: headR };

    // bulges advance
    if (S > st.nextBulgeT) {
      st.nextBulgeT = S + 0.4 + Math.random() * 0.5;
      const arm = Math.floor(Math.random() * 8);
      spawnBulge(arm, arm === 7 ? 1 : -1);
    }
    st.bulges = st.bulges.filter((b) => {
      b.t += dt * 0.55 * b.dir;
      if (b.t <= -0.05 || b.t >= 1.05) b.life -= dt * 3;
      return b.life > 0;
    });

    if (mob) {
      // Karten: eight arms fanned around the lower half of the head.
      const life = window.OctoLife && window.OctoLife.ready && window.OctoLife.ready() ? window.OctoLife : null;
      const hidden = life ? life.armPlan("octo", -1) : [];
      const shared = life ? life.armAngles("octo", hx, hy, headR / .47, w) : null;
      let drawn = 0;
      for (let i = 0; i < 8; i++) {
        if (hidden[i]) continue;
        const m = life ? life.armMotion("octo", i) : null;
        const side = shared ? (shared[i] > 90 ? -1 : 1) : (i < 4 ? -1 : 1);
        const idx = i < 4 ? i : i - 4;
        const ang = shared ? shared[i] * Math.PI / 180 : (side < 0 ? Math.PI : 0) + side * (-0.35 + idx * 0.28);
        const baseLen = life ? headR + 62 + (i % 2) * 14 : 58 + (idx % 2) * 16;
        const len = m ? headR * .55 + (baseLen - headR * .55) * Math.max(.45, Math.min(1.35, m.reach)) : baseLen;
        const sway = m ? m.sway * 13 : 0;
        let tx = hx + Math.cos(ang) * len - Math.sin(ang) * sway;
        let ty = hy + Math.sin(ang) * len * (life ? .88 : .6) + (m ? Math.cos(ang) * sway : Math.sin(S * 2.2 + i) * 9);
        const outside = life && life.reachTarget ? life.reachTarget("octo", i, tx, ty, hx, hy, false) : null;
        if (outside) { tx = outside[0]; ty = outside[1]; }
        const x0 = hx + Math.cos(ang) * headR * 0.55, y0 = hy + Math.sin(ang) * headR * 0.55;
        const bow = (idx % 2 ? 1 : -1) * (m ? 12 + 14 * m.curl : 16);
        const cvv = [x0, y0, x0 + Math.cos(ang) * len * 0.3 - Math.sin(ang) * bow, y0 + Math.sin(ang) * len * 0.3 + Math.cos(ang) * bow,
          tx - Math.cos(ang) * 12 + Math.sin(ang) * bow * 0.6, ty - Math.sin(ang) * 8 - Math.cos(ang) * bow * 0.6, tx, ty];
        const still = !!m && odReducedMotion();
        const pts = armSamples(cvv, i, m ? m.wave : S, still ? 0 : (life ? 5 : 11) * (1 - breath * 0.25));
        curlTail(pts, side * (m ? .8 + 1.5 * m.curl : 0.9 + 0.5 * Math.sin(S * 2 + i)), 14, 6);
        if (life && life.anatomyPoints) {
          const routed = life.anatomyPoints("octo", i, pts, { cx: hx, cy: hy, w: headR / .47, h: headR / .47, rot: 0 });
          pts.splice(0, pts.length, ...routed);
        }
        drawTentacle(g, pts, 0.72, i);
        if (outside) life.reachOutside("octo", i, out => drawTentacle(out, pts, 0.72, i));
        drawn++;
      }
      window.__odArms = { canvas: drawn, replaced: hidden.filter(Boolean).length };
      st.tips = [];
      return;
    }

    const rel = (id, fx0, fy0) => relEl(q(id), br, fx0, fy0) || [hx, hy];
    const root = (st.fsHome && q("odScaleBox")) || st.root;
    const ret = root.querySelector(".od-reticle"), disc = root.querySelector(".od-exit-disc");
    const tankB = relBox(q("odTankCv"), br), chB = relBox(q("odChCv"), br), sonB = relBox(q("odSonarCv"), br);
    const vaultB = relBox(q("odVaultCv"), br), discB = relBox(disc, br), retB = relBox(ret, br), thumbB = relBox(q("odThumb"), br);

    // ---------- comet arcs ----------
    if (S > st.nextCometT) {
      st.nextCometT = S + 2.8 + Math.random() * 2.4;
      const posC = Math.random() < 0.65;
      st.comets.push({ t: 0, col: posC ? "#22e58b" : "#ff4769", dir: posC ? 1 : -1, y: hy + (Math.random() < 0.5 ? 1 : -1) * (60 + Math.random() * 40), bend: 40 + Math.random() * 30 });
    }
    st.comets = st.comets.filter((c) => {
      c.t += dt * 0.55; if (c.t >= 1) return false;
      const X = (u) => hx - 250 * c.dir + 500 * c.dir * u, Y = (u) => c.y + Math.sin(u * Math.PI) * c.bend * (c.y > hy ? 1 : -1) * 0.6;
      const u0 = c.t, u1 = Math.max(0, c.t - 0.22);
      const gr = g.createLinearGradient(X(u1), Y(u1), X(u0), Y(u0));
      gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, c.col === "#22e58b" ? "rgba(45,212,191,.85)" : "rgba(255,71,105,.85)");
      g.save(); g.strokeStyle = gr; g.lineWidth = 2.6; g.lineCap = "round"; g.shadowColor = c.col; g.shadowBlur = 10;
      g.beginPath();
      for (let k = 0; k <= 14; k++) { const u = u1 + (u0 - u1) * k / 14; k ? g.lineTo(X(u), Y(u)) : g.moveTo(X(u), Y(u)); }
      g.stroke();
      g.fillStyle = "#eafff7"; g.beginPath(); g.arc(X(u0), Y(u0), 2.6, 0, Math.PI * 2); g.fill();
      g.restore();
      return true;
    });

    // race highlight ring (under arms)
    const raceRows = [...root.querySelectorAll("#odRaceBody .od-race-row:not(.ghost)")];

    const tips = [];
    const curls = []; // per arm: [angle, len] or null
    const relax = breath * 0.25;

    // ---------- Arm 0: bubble chaser ----------
    {
      const B = beh(0);
      let tip = rel("odTankCv", 0.50, 0.80);
      if (tankB && st.bubbles.length) {
        if (B.tgt < 0 || B.tgt >= st.bubbles.length || S > B.nextPick) {
          B.tgt = Math.floor(Math.random() * st.bubbles.length);
          B.nextPick = S + 1.4 + Math.random() * 1.0; B.ph = 0;
        }
        const bb = st.bubbles[B.tgt];
        const bx = tankB.l + bb.x * tankB.w, by = tankB.t + bb.y * tankB.h;
        B.ph += dt;
        const cyc = B.ph % 2.0;
        let rec = 0;
        if (cyc > 1.55 && cyc < 1.8 && !B.didPop) {
          B.didPop = true; st.pops.push({ x: bb.x, y: bb.y, t: 0 }); st.squash = 0.6; look(0);
          spawnBulge(0, -1, "rgba(56,189,248,.8)");
        }
        if (cyc < 0.1) B.didPop = false;
        if (cyc > 1.55) rec = Math.sin(Math.min(1, (cyc - 1.55) / 0.45) * Math.PI) * 22;
        const dxh = bx - hx, dyh = by - hy, dl = Math.hypot(dxh, dyh) || 1;
        tip = [bx - dxh / dl * rec, by + 4 - dyh / dl * rec];
      }
      tips.push(tip); curls.push([1.9 + 0.5 * Math.sin(S * 3), 26]);
    }

    // ---------- Arm 1: chart stylus ----------
    {
      const chTipY = Math.min(0.95, Math.max(0.12, st.chartTip.y + 0.10));
      const base = rel("odChCv", Math.min(0.97, st.chartTip.x + 0.005), chTipY);
      const sweep = Math.sin(S * 1.6);
      let tx = base[0] - (sweep > 0 ? 0 : -sweep * 34), ty = base[1] + Math.sin(S * 3.1) * 11;
      if (chB) { ty = Math.max(chB.t + 8, Math.min(chB.b - 6, ty)); tx = Math.min(chB.r - 4, tx); }
      tips.push([tx, ty]); curls.push([-1.2 + 0.4 * Math.sin(S * 4), 14]);
    }

    // ---------- Arm 2: scanner tapper ----------
    {
      const B = beh(2);
      const base = relEdge(ret, br, "bl", 4) || rel("od-scan", 0.17, 0.78);
      if (st.lastScanIdx !== st.scanIdx) { if (st.lastScanIdx >= 0) { B.strike = 0; look(2); } st.lastScanIdx = st.scanIdx; }
      if (B.strike < 0 && S > B.next) { B.strike = 0; B.next = S + 2.4 + Math.random() * 1.6; look(2); }
      let tap = 0;
      if (B.strike >= 0) {
        B.strike += dt;
        const p = B.strike / 0.42;
        tap = p < 1 ? Math.sin(Math.PI * p) : 0;
        if (p >= 0.5 && !B.hit) { B.hit = true; if (retB) fx(retB.l + retB.w * 0.5, retB.t + retB.h * 0.5, "#38bdf8"); }
        if (p >= 1) { B.strike = -1; B.hit = false; }
      }
      tips.push([base[0] + Math.sin(S * 2.3) * 5, base[1] - tap * 16 + Math.cos(S * 1.9) * 3]);
      curls.push([1.4, 16]);
    }

    // ---------- Arm 3: exit dome tapper (display only) ----------
    {
      const B = beh(3);
      const base = (discB ? [discB.l - 6, discB.t + discB.h * 0.78] : rel("od-exit", 0.3, 0.6));
      if (B.strike < 0 && S > B.next) { B.strike = 0; B.next = S + 2.2 + Math.random() * 1.3; look(3); }
      let tap = 0, press = 0;
      if (B.strike >= 0) {
        B.strike += dt;
        const p = B.strike / 0.55;
        if (p < 0.35) tap = p / 0.35;
        else if (p < 0.55) { tap = 1; press = 1; }
        else if (p < 1) tap = 1 - (p - 0.55) / 0.45 * 1.25; // springy recoil past hover
        if (p >= 0.35 && !B.hit) { B.hit = true; if (discB) fx(discB.l + discB.w * 0.12, discB.t + discB.h * 0.8, "#ff4769"); st.squash = 0.8; spawnBulge(3, -1); }
        if (p >= 1) { B.strike = -1; B.hit = false; }
      }
      const hover = Math.sin(S * 2.1) * 4;
      tips.push([base[0] - 10 - tap * 2 + (tap < 0 ? -tap * 8 : 0), base[1] + hover - 8 + Math.max(0, tap) * 10]);
      curls.push([-1.1, 14]);
      const dEl = disc;
      if (dEl) dEl.style.transform = press ? "scale(0.94)" : (tap < 0 ? "scale(" + (1 - tap * 0.03).toFixed(3) + ")" : "");
    }

    // ---------- Arm 4: sonar pointer ----------
    {
      const B = beh(4);
      let tip;
      if (sonB) {
        const cx = sonB.l + sonB.w / 2, cy = sonB.t + sonB.h / 2, R = Math.min(sonB.w, sonB.h) / 2;
        if (S > B.nextPick) { B.idx = (B.idx + 1) % 5; B.nextPick = S + 1.6 + Math.random(); B.strike = 0; look(4); }
        const a = st.radarAng + 0.0;
        const bx = cx + Math.cos(a) * R * 0.62, by = cy + Math.sin(a) * R * 0.62;
        let tap = 0;
        if (B.strike >= 0) { B.strike += dt; const p = B.strike / 0.5; tap = p < 1 ? Math.sin(Math.PI * p) : 0; if (p >= 0.5 && !B.hit) { B.hit = true; fx(bx, by, "#2dd4bf"); } if (p >= 1) { B.strike = -1; B.hit = false; } }
        // approach blip from outside (bottom-right rim) so dish stays readable
        const ox = cx + R * 0.98, oy = cy + R * 0.92;
        tip = [ox + (bx - ox) * (0.25 + tap * 0.55), oy + (by - oy) * (0.25 + tap * 0.55)];
      } else tip = rel("odSonarCv", 0.85, 0.85);
      tips.push(tip); curls.push([1.3, 14]);
    }

    // ---------- Arm 5: throttle coil ----------
    {
      const base = rel("odThumb", 0.5, 0.5);
      const tug = Math.sin(S * 1.9) * 4 + Math.sin(S * 4.3) * 1.5;
      st.thumbOff = tug;
      const th = q("odThumb"); if (th) th.style.marginBottom = (-tug).toFixed(1) + "px";
      tips.push([base[0], base[1] + tug]); curls.push(null);
      if (Math.sin(S * 1.9) > 0.98) look(5);
    }

    // ---------- Arm 6: coin race reader ----------
    {
      const B = beh(6);
      let tip;
      if (raceRows.length) {
        const n = Math.min(5, raceRows.length);
        B.dwell += dt;
        if (B.dwell > 1.25) {
          B.dwell = 0; B.row += B.dir;
          if (B.row >= n - 1) { B.row = n - 1; B.dir = -1; } else if (B.row <= 0) { B.row = 0; B.dir = 1; }
          look(6);
        }
        const rowEl = raceRows[Math.min(B.row, raceRows.length - 1)];
        const dot = rowEl.querySelector(".od-race-dot") || rowEl;
        const d = relEl(dot, br, 0.5, 0.5) || [hx, hy];
        if (!B.cur) B.cur = [d[0], d[1]];
        B.cur[0] += (d[0] - B.cur[0]) * Math.min(1, dt * 4);
        B.cur[1] += (d[1] - B.cur[1]) * Math.min(1, dt * 4);
        tip = [B.cur[0] + Math.sin(S * 2.6) * 3, B.cur[1] + 12 + Math.cos(S * 2.2) * 2];
        const rb = relBox(rowEl, br);
        if (rb) {
          g.save(); g.strokeStyle = "rgba(45,212,191," + (0.25 + 0.15 * Math.sin(S * 4)).toFixed(2) + ")"; g.lineWidth = 1.4;
          g.beginPath(); g.roundRect(rb.l + 2, rb.t - 1, rb.w - 4, rb.h + 2, 6); g.stroke(); g.restore();
        }
      } else tip = rel("od-race", 0.36, 0.16);
      tips.push(tip); curls.push([-1.6, 14]);
    }

    // ---------- Arm 7: vault dropper ----------
    {
      const B = beh(7);
      const base = rel("odVaultCv", 0.46, 0.30);
      if (B.strike < 0 && S > B.next) { B.strike = 0; B.next = S + 2.0 + Math.random() * 1.0; look(7); }
      let drop = 0, rec = 0;
      if (B.strike >= 0) {
        B.strike += dt;
        const p = B.strike / 0.9;
        drop = p < 0.5 ? Math.sin(p / 0.5 * Math.PI / 2) : Math.max(0, 1 - (p - 0.5) / 0.5);
        if (p >= 0.5 && !B.hit) {
          B.hit = true;
          const closed = st.ctx ? tradedCoins(st.ctx.d) : []; // v126: vault dropper drops coins traded now
          if (closed.length && vaultB) {
            const c = closed[Math.floor(Math.random() * closed.length)];
            const ch = chg24(c.coin, st.ctx);
            st.fallers.push({ x: 0.46, y: 0.30, vy: 0.2, info: iconInfo(c.coin, null, st.ctx), pnl: ch == null ? 0 : ch, life: 1.6 });
          }
          spawnBulge(7, 1, "#22e58b");
        }
        if (p > 0.55) rec = Math.sin(Math.min(1, (p - 0.55) / 0.45) * Math.PI) * 18;
        if (p >= 1) { B.strike = -1; B.hit = false; }
      }
      tips.push([base[0] + Math.sin(S * 1.8) * 6, base[1] + drop * 26 - rec + Math.cos(S * 2.4) * 3]);
      curls.push([drop > 0.6 ? 2.2 : 1.2, 18]);
    }

    const life = window.OctoLife && window.OctoLife.ready && window.OctoLife.ready() ? window.OctoLife : null;
    const hidden = life ? life.armPlan("octo", -1) : [];
    if (life) {
      tips.forEach((t, i) => {
        if (hidden[i]) return;
        const m = life.armMotion("octo", i);
        const dx = t[0] - hx, dy = t[1] - hy, len = Math.hypot(dx, dy) || 1;
        // Free arms still reach their panels, with independent retraction and sideways sway.
        const factor = .72 + (m.reach - .54) / .84 * .34;
        const sway = m.sway * Math.min(38, 16 + len * .045);
        t[0] = hx + dx * factor - dy / len * sway;
        t[1] = hy + dy * factor + dx / len * sway;
        if (curls[i]) curls[i] = [curls[i][0] + .9 * m.curl, curls[i][1] + 6 * m.curl];
      });
    }
    // breathing relax: pull tips toward head
    if (relax > 0) tips.forEach((t) => { t[0] = t[0] + (hx - t[0]) * relax; t[1] = t[1] + (hy - t[1]) * relax; });

    const CTRL = [
      [[0.30, 46], [0.70, -34]],
      [[0.62, 120], [0.86, 70]],
      [[0.36, -34], [0.74, -62]],
      [[0.36, 40], [0.74, 64]],
      [[0.34, 44], [0.72, -30]],
      [[0.34, -38], [0.72, 30]],
      [[0.22, 96], [0.58, 78]],
      [[0.30, -96], [0.66, -104]]
    ];
    const gapRoute = (() => {
      const ch = relBox(q("od-chart"), br), ex = relBox(q("od-exit"), br);
      if (!ch || !ex) return null;
      return { y: (ch.b + ex.t) / 2, x0: ex.l, x1: ch.r, top: ch.b, bot: ex.t };
    })();
    const AMP = [15, 7, 14, 13, 15, 12, 16, 14];
    const paths = tips.map((tg, i) => {
      const outside = life && life.reachTarget ? life.reachTarget("octo", i, tg[0], tg[1], hx, hy, !!hidden[i]) : null;
      const tx = outside ? outside[0] : tg[0], ty = outside ? outside[1] : tg[1];
      const dx = tx - hx, dy = ty - hy, len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const x0 = hx + ux * headR * 0.55, y0 = hy + uy * headR * 0.55;
      const c = CTRL[i];
      const c1x = hx + ux * len * c[0][0] + nx * c[0][1], c1y = hy + uy * len * c[0][0] + ny * c[0][1];
      const c2x = hx + ux * len * c[1][0] + nx * c[1][1], c2y = hy + uy * len * c[1][0] + ny * c[1][1];
      const cvv = [x0, y0, c1x, c1y, c2x, c2y, tx, ty];
      let pts;
      const amp = life && odReducedMotion() ? 0 : AMP[i] * (1 - breath * 0.3);
      if (i === 1 && gapRoute && !outside) {
        const gy = gapRoute.y, xl = gapRoute.x0 - 26;
        const tipX = tx, tipY = ty;
        const W = [[x0, y0], [hx + 78, hy - 118], [xl - 70, gy + 2], [xl + 40, gy], [tipX - 46, gy - 1], [tipX + 4, tipY + 34], [tipX, tipY]];
        st.gapBand = Math.max(2, Math.min(6, (gapRoute.bot - gapRoute.top) / 2 - 1));
        pts = splineSamples(W, 48, S, amp);
        st.gapBand = 0;
      } else {
        pts = armSamples(cvv, i, S, amp);
      }
      if (i === 5 && thumbB && !outside) {
        // 360 spiral wrap around the slider knob
        const cx = thumbB.l + thumbB.w / 2, cy = thumbB.t + thumbB.h / 2 + st.thumbOff * -1 * 0 + 0;
        const rr = 15 + Math.sin(S * 1.9) * 2.2;
        const n = 26, a0 = Math.PI * 0.9 + S * 0.6;
        for (let k = 1; k <= n; k++) {
          const u = k / n, a = a0 + u * Math.PI * 2.1;
          const r2 = rr * (1 - u * 0.25);
          pts.push([cx + Math.cos(a) * r2 * 1.15, cy + Math.sin(a) * r2 * 0.8]);
        }
      } else if (curls[i]) {
        const sideSign = (i === 0 || i === 2 || i === 4 || i === 6) ? 1 : -1;
        curlTail(pts, sideSign * curls[i][0], curls[i][1], 7);
      }
      if (life && life.anatomyPoints) pts = life.anatomyPoints("octo", i, pts, { cx: hx, cy: hy, w: headR / .47, h: headR / .47, rot: 0 });
      return { cv: cvv, pts };
    });
    let drawn = 0;
    paths.forEach((p, i) => { if (!hidden[i]) {
      drawTentacle(g, p.pts, 1, i); drawn++;
      if (life && life.reachOutside) life.reachOutside("octo", i, out => drawTentacle(out, p.pts, 1, i));
    } });
    window.__odArms = { canvas: drawn, replaced: hidden.filter(Boolean).length };
    st.tips = paths.map((p) => { const e = p.pts[p.pts.length - 1]; return [e[0], e[1]]; });

    // stylus spark at chart contact
    if (st.tips[1] && !hidden[1]) {
      const [sx0, sy0] = st.tips[1];
      g.save(); g.fillStyle = "rgba(255,255,255,.9)"; g.shadowColor = "#22e58b"; g.shadowBlur = 10;
      g.beginPath(); g.arc(sx0, sy0, 2.2 + Math.abs(Math.sin(S * 9)) * 1.2, 0, Math.PI * 2); g.fill(); g.restore();
    }

    // impact fx rings
    st.fx = st.fx.filter((e) => {
      e.t += dt * 1.8; if (e.t >= 1) return false;
      g.save(); g.globalAlpha = 1 - e.t; g.strokeStyle = e.col; g.lineWidth = 2.2;
      g.beginPath(); g.arc(e.x, e.y, 6 + e.t * 26, 0, Math.PI * 2); g.stroke(); g.restore();
      return true;
    });

    // Spawn real pills gliding along the tentacles
    if (S > st.nextPillT && st.ctx && st.ctx.d) {
      st.nextPillT = S + 1.6 + Math.random() * 1.4;
      const closed = st.ctx.closed || st.ctx.d.closed_list || [], pos = st.ctx.pos || [], wl = st.ctx.watchItems || [];
      const arm = Math.floor(Math.random() * 8);
      if (wl.some((w) => w.hlScan) && (arm !== 7 || !closed.length) && Math.random() < 0.7) {
        const scanned = wl.filter((w) => w.hlScan);
        const cur = scanCurrent(st.ctx);
        const w0 = cur ? (scanned.find((w) => w.coin === cur.coin) || scanned[0]) : scanned[0];
        st.pills.push({ arm, t: 0.92, dir: -1, txt: cleanSym(w0.coin), col: "#38bdf8", info: iconInfo(w0.market || w0.coin, null, st.ctx) });
      } else if (arm === 7 && stratClosed(st.ctx).length) {
        const c = stratClosed(st.ctx)[Math.floor(Math.random() * Math.min(14, stratClosed(st.ctx).length))];
        const lp = Number(c.pnl_usd || 0);
        st.pills.push({ arm, t: 0.08, dir: 1, txt: susd(lp), col: lp >= 0 ? "#22e58b" : "#ff4769", info: iconInfo(c.market, c, st.ctx) });
      } else if (pos.length && Math.random() < 0.5) {
        const p = pos[Math.floor(Math.random() * pos.length)];
        const lp = Number(p.pnl_usd || 0);
        st.pills.push({ arm, t: 0.92, dir: -1, txt: susd(lp), col: lp >= 0 ? "#22e58b" : "#ff4769", info: iconInfo(p.market, p, st.ctx) });
      } else if (stratClosed(st.ctx).length && Math.random() < 0.65) {
        const scl = stratClosed(st.ctx);
        const c = scl[Math.floor(Math.random() * Math.min(16, scl.length))];
        const lp = Number(c.pnl_usd || 0);
        st.pills.push({ arm, t: 0.92, dir: -1, txt: susd(lp), col: lp >= 0 ? "#22e58b" : "#ff4769", info: iconInfo(c.market, c, st.ctx) });
      } else if (wl.length) {
        const w0 = wl[Math.floor(Math.random() * wl.length)];
        st.pills.push({ arm: 0, t: 0.92, dir: -1, txt: cleanSym(w0.coin), col: "#38bdf8", info: iconInfo(w0.market || w0.coin, w0.meme || null, st.ctx) });
      }
    }
    st.pills = st.pills.filter((pl) => {
      pl.t += dt * 0.24 * pl.dir;
      if (pl.t <= 0.06 || pl.t >= 0.96) return false;
      if (hidden[pl.arm]) return false;
      const pa = paths[pl.arm]; if (!pa) return false;
      const [px0, py0] = ptAlong(pa.pts, Math.min(pl.t, 0.9));
      const dd = Math.hypot(px0 - hx, py0 - hy);
      const al = Math.max(0, Math.min(1, (dd - headR * 0.92) / (headR * 0.45)));
      if (al <= 0.02) return true;
      g.save(); g.globalAlpha = al;
      if (pl.info) drawToken(g, px0, py0, 9, pl.info, pl.col);
      g.font = "800 10px ui-monospace,monospace";
      const tw = g.measureText(pl.txt).width + 12;
      g.fillStyle = pl.col; g.beginPath(); g.roundRect(px0 + 11, py0 - 9, tw, 18, 5); g.fill();
      g.fillStyle = pl.col === "#ff4769" ? "#fff" : "#042414";
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(pl.txt, px0 + 11 + tw / 2, py0 + 0.5); g.textAlign = "start";
      g.restore();
      return true;
    });

    st.motion = {
      headY: bob, gx, gy, strain: +strain.toFixed(2), breath: +breath.toFixed(2), lookArm: st.lookArm,
      tips: st.tips.map((t) => [Math.round(t[0]), Math.round(t[1])]), bulges: st.bulges.length, pills: st.pills.length, fx: st.fx.length
    };
  }

  function frame(ts) {
    if (!st.active) { st.raf = 0; return; }
    const dt = Math.min(0.05, st.lastT ? (ts - st.lastT) / 1000 : 0.016);
    st.lastT = ts; st.sec += dt;
    st.scanT += dt;
    if (st.scanT >= 4.2) {
      st.scanT = 0; st.scanIdx++; renderScanner(st.ctx);
      const cur = scanCurrent(st.ctx);
      if (cur) {
        const arms = [0, 2, 4, 6];
        const arm = arms[st.scanIdx % arms.length];
        spawnBulge(arm, -1, "#38bdf8");
        look(arm);
        if (st.ctx && !(st.ctx.pos || []).length) {
          const cap = q("odSonarCap");
          if (cap) cap.innerHTML = "prüft <b>" + esc(cleanSym(cur.coin)) + "</b> · " + esc(scanStatus(cur, st.ctx.d).text);
        }
      }
    }
    stepBubbleTank(dt);
    stepSonar(dt);
    stepVault(dt);
    stepArmsAndEyes(dt);
    if (window.OctoLife && window.OctoLife.sync) window.OctoLife.sync();
    st.raf = requestAnimationFrame(frame); // v117: Octo Deck is an opt-in animation tab, keep moving even with Reduce Motion
  }

  function setActive(on) {
    const next = !!on;
    if (st.active === next) return;
    st.active = next;
    if (next) {
      st.lastT = 0;
      applyView();
      if (st.ctx) updateDom(st.ctx);
      if (!st.raf) st.raf = requestAnimationFrame(frame);
    } else {
      if (st.fs) setFs(false);
      if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
    }
  }

  function update(ctx) {
    if (ctx && ctx.d) {
      const d = ctx.d, vm = String(d.mode || "PAPER").toUpperCase();
      const same = (x) => String((x && x.mode) || "").toUpperCase() === vm;
      const ms = d.mode_stats && d.mode_stats[vm];
      const closed = ms && Array.isArray(ms.closed_list) ? ms.closed_list : (ctx.closed || d.closed_list || []);
      const pos = (ctx.pos || d.positions || []).filter(same);
      let watch = ctx.watchItems || [];
      const cs = scanCoins(d);
      if (d.hl_scan) {
        const seen = new Set(cs.map((c) => c.coin));
        watch = cs.map((c) => ({ key: "hl:" + c.coin, coin: c.coin, market: c.coin, hlScan: true, agent: (c.agents || [])[0] }))
          .concat(watch.filter((w) => !w.hlScan && !seen.has(w.market || w.coin) && (!Array.isArray(d.agents) || d.agents.includes(w.agent)) && (!cs.length || d.agents.indexOf("trend") < 0))); // v131: trend universe only
      }
      ctx = Object.assign({}, ctx, { viewMode: vm, pos, closed: closed.filter(same), watchItems: watch,
        d: Object.assign({}, d, { curve: ms ? ms.curve : (d.curve || []), closed_list: closed.filter(same),
          signals: (d.signals || []).filter((x) => (!x.mode || same(x)) && (!Array.isArray(d.agents) || d.agents.includes(x.agent))) }) });
    }
    st.ctx = ctx;
    if (!st.root || !st.active) return;
    updateDom(ctx);
  }

  window.OctoDeck = { mount, update, setActive, motion: () => st.motion };
})();
