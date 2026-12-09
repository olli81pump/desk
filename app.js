/* Savip Desk page. Data: d/<code>/state.json (published by the desk), live ticks via the tunnel (docs/live.json),
   candles straight from Hyperliquid candleSnapshot (perps) / GeckoTerminal (memes). No secrets in this file. */
(() => {
  const LS_KEY = "desk_data_path";
  const HL = "https://api.hyperliquid.xyz/info";
  const TF_MS = { "1m": 60e3, "5m": 300e3, "15m": 900e3 };
  let state = null, tick = null, liveOrigin = localStorage.getItem("desk_live_origin") || "";
  let sel = localStorage.getItem("desk_sel") || "BTC", tf = localStorage.getItem("desk_tf") || "5m";
  let chart = null, series = {}, priceLines = [], lastCandles = [], uiBuilt = false;

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const f = (x, d = 2) => x == null || isNaN(x) ? "–" : Math.abs(x) >= 1000 ? Number(x).toLocaleString("de-DE", { maximumFractionDigits: 0 }) : Math.abs(x) >= 1 ? Number(x).toFixed(d) : Number(x).toPrecision(4);
  const sg = (x, d = 2) => x == null ? "–" : (x >= 0 ? "+" : "") + Number(x).toFixed(d);
  const cls = (x) => x > 0 ? "pos" : x < 0 ? "neg" : "mut";
  const tm = (ts) => new Date(ts * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  function fetchT(url, ms, opts) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms || 10000);
    return fetch(url, Object.assign({ cache: "no-store", signal: c.signal }, opts || {})).finally(() => clearTimeout(t));
  }
  function dataPath() {
    const h = (location.hash || "").replace(/^#/, "");
    let v = null;
    if (h.startsWith("d=")) { const cut = h.search(/[&/]/); v = decodeURIComponent(cut === -1 ? h.slice(2) : h.slice(2, cut)); }
    v = v || new URLSearchParams(location.search).get("d");
    if (v && v.length >= 20) { localStorage.setItem(LS_KEY, v); if (location.hash) history.replaceState(null, "", location.pathname); return v; }
    return localStorage.getItem(LS_KEY);
  }
  function gate() {
    $("#app").innerHTML = `<div class="gate"><div class="brand">olli81</div><h1>Zugang einrichten</h1>
      <p class="mut">Füge den Zugangscode aus dem Chat ein. Das ist nur einmal nötig.</p>
      <input id="dpIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Zugangscode"><button id="dpBtn">SPEICHERN</button></div>`;
    $("#dpBtn").onclick = () => { let v = ($("#dpIn").value || "").trim(); const m = v.match(/[#&?]d=([^&]+)/); if (m) v = decodeURIComponent(m[1]);
      if (v.length < 20) return; localStorage.setItem(LS_KEY, v); location.reload(); };
  }

  function build() {
    $("#app").innerHTML = `
      <div class="top"><div class="brand">olli81 <small>Savip Desk</small></div><div id="badge" class="badge PAPER">PAPER</div>
        <span id="prof" class="pill"></span><span id="sched" class="pill"></span><span id="fresh" class="pill"></span></div>
      <div class="grid">
        <div class="card span2"><h2>Risiko</h2><div class="kpis" id="kpis"></div><div id="flags" class="legend"></div></div>
        <div class="card"><h2>Chart</h2><div class="bar" id="syms"></div><div class="bar" id="tfs"></div><div id="chart"></div>
          <div class="legend" id="legend"></div></div>
        <div class="card"><h2>Positionen</h2><div id="positions"></div><h2 style="margin-top:14px">Regime &amp; Funding</h2><div id="regimes"></div></div>
        <div class="card span2"><h2>Signale</h2><div class="scroll" id="signals"></div></div>
        <div class="card span2"><h2>Trades (7 Tage)</h2><div class="scroll" id="trades"></div></div>
        <div class="card span2"><h2>Datenquellen</h2><div id="sources" class="bar"></div></div>
      </div><div class="foot">Regeln: @savipww Master Prompts · Ausführung Hyperliquid-Agent / Jupiter · PAPER bis /mode live + Bestätigung in Telegram</div>`;
    $("#tfs").innerHTML = Object.keys(TF_MS).map((k) => `<button class="btn ${k === tf ? "on" : ""}" data-tf="${k}">${k}</button>`).join("");
    $("#tfs").onclick = (e) => { const b = e.target.closest("[data-tf]"); if (!b) return; tf = b.dataset.tf; localStorage.setItem("desk_tf", tf);
      [...$("#tfs").children].forEach((x) => x.classList.toggle("on", x.dataset.tf === tf)); loadCandles(true); };
    $("#syms").onclick = (e) => { const b = e.target.closest("[data-s]"); if (!b) return; sel = b.dataset.s; localStorage.setItem("desk_sel", sel); renderSyms(); loadCandles(true); };
    const el = $("#chart");
    chart = LightweightCharts.createChart(el, { autoSize: true, layout: { background: { color: "#0f131a" }, textColor: "#9aa4b5", fontFamily: "Inter" },
      grid: { vertLines: { color: "#161c26" }, horzLines: { color: "#161c26" } }, timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#1c2330" },
      rightPriceScale: { borderColor: "#1c2330" }, crosshair: { mode: 0 },
      localization: { timeFormatter: (t) => new Date(t * 1000).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }) } });
    series.c = chart.addCandlestickSeries({ upColor: "#30d158", downColor: "#ff453a", borderVisible: false, wickUpColor: "#30d158", wickDownColor: "#ff453a" });
    const line = (color, w = 1, style = 0) => chart.addLineSeries({ color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    series.e8 = line("#bf5af2"); series.e21 = line("#ff9f0a"); series.e20 = line("#0a84ff", 2); series.e50 = line("#64d2ff");
    series.bbu = line("#5c6578", 1, 2); series.bbl = line("#5c6578", 1, 2); series.vw = line("#ffd60a", 1, 1);
    uiBuilt = true;
  }

  // ---- indicators (same math as savip/ind.py)
  function ema(xs, n) { const k = 2 / (n + 1); const o = new Array(xs.length).fill(null); if (xs.length < n) return o;
    let s = 0; for (let i = 0; i < n; i++) s += xs[i]; o[n - 1] = s / n; for (let i = n; i < xs.length; i++) o[i] = xs[i] * k + o[i - 1] * (1 - k); return o; }
  function boll(xs, n = 20, kk = 2) { const u = [], l = []; for (let i = 0; i < xs.length; i++) { if (i < n - 1) { u.push(null); l.push(null); continue; }
      const w = xs.slice(i - n + 1, i + 1); const m = w.reduce((a, b) => a + b, 0) / n; const sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / n); u.push(m + kk * sd); l.push(m - kk * sd); } return [u, l]; }
  function rsi(xs, n = 14) { if (xs.length <= n) return null; let g = 0, l = 0; for (let i = 1; i <= n; i++) { const d = xs[i] - xs[i - 1]; g += Math.max(d, 0); l += Math.max(-d, 0); }
    g /= n; l /= n; for (let i = n + 1; i < xs.length; i++) { const d = xs[i] - xs[i - 1]; g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; }
    return l === 0 ? 100 : 100 - 100 / (1 + g / l); }
  function vwapDay(cs) { const out = []; let pv = 0, vv = 0, day = null;
    for (const c of cs) { const d = new Date(c.time * 1000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }); if (d !== day) { day = d; pv = 0; vv = 0; }
      const tp = (c.high + c.low + c.close) / 3; pv += tp * c.v; vv += c.v; out.push({ time: c.time, value: vv > 0 ? pv / vv : tp }); } return out; }

  function curPos() { const d = state && state.desk; return d ? (d.positions || []).find((p) => (p.kind === "meme" ? p.mint : p.market) === sel) : null; }
  function isMeme() { const d = state && state.desk; return !!(d && (d.positions || []).find((p) => p.kind === "meme" && p.mint === sel)); }

  async function loadCandles(fit) {
    if (!chart) return;
    try {
      let cs = [];
      if (isMeme()) {
        const p = curPos(); if (!p || !p.pair) return;
        const agg = { "1m": 1, "5m": 5, "15m": 15 }[tf];
        const r = await fetchT(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${p.pair}/ohlcv/minute?aggregate=${agg}&limit=300`, 10000);
        const j = await r.json(); cs = ((j.data || {}).attributes || {}).ohlcv_list || [];
        cs = cs.map((x) => ({ time: x[0], open: +x[1], high: +x[2], low: +x[3], close: +x[4], v: +x[5] })).sort((a, b) => a.time - b.time);
      } else {
        const end = Date.now(); const start = end - TF_MS[tf] * 300;
        const r = await fetchT(HL, 10000, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "candleSnapshot", req: { coin: sel, interval: tf, startTime: start, endTime: end } }) });
        const j = await r.json();
        cs = (j || []).map((c) => ({ time: Math.floor(c.t / 1000), open: +c.o, high: +c.h, low: +c.l, close: +c.c, v: +c.v }));
      }
      if (!cs.length) return;
      lastCandles = cs;
      series.c.setData(cs.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
      const cl = cs.map((c) => c.close), T = cs.map((c) => c.time);
      const put = (s, arr) => s.setData(arr.map((v, i) => v == null ? null : { time: T[i], value: v }).filter(Boolean));
      const none = (s) => s.setData([]);
      put(series.e20, ema(cl, 20)); put(series.e50, ema(cl, 50));
      if (tf === "1m") { put(series.e8, ema(cl, 8)); put(series.e21, ema(cl, 21)); series.vw.setData(vwapDay(cs)); } else { none(series.e8); none(series.e21); }
      if (tf === "5m") series.vw.setData(vwapDay(cs)); if (tf === "15m") none(series.vw);
      if (tf === "15m") { const [u, l] = boll(cl); put(series.bbu, u); put(series.bbl, l); } else { none(series.bbu); none(series.bbl); }
      const r14 = rsi(cl, 14), r2 = rsi(cl.slice(-40), 2);
      $("#legend").innerHTML = `<span><i style="background:#0a84ff"></i>EMA20</span><span><i style="background:#64d2ff"></i>EMA50</span>` +
        (tf === "1m" ? `<span><i style="background:#bf5af2"></i>EMA8</span><span><i style="background:#ff9f0a"></i>EMA21</span>` : "") +
        (tf !== "15m" ? `<span><i style="background:#ffd60a"></i>VWAP (Tag)</span>` : `<span><i style="background:#5c6578"></i>BB 20,2</span>`) +
        `<span>RSI14 ${r14 == null ? "–" : r14.toFixed(0)} · RSI2 ${r2 == null ? "–" : r2.toFixed(0)}</span><span>${isMeme() ? "GeckoTerminal" : "Hyperliquid"} ${tf}</span>`;
      drawMarks();
      if (fit) chart.timeScale().fitContent();
    } catch (e) { /* keep last chart */ }
  }

  function drawMarks() {
    if (!state || !series.c || !lastCandles.length) return;
    const d = state.desk, key = sel;
    const t0 = lastCandles[0].time, step = TF_MS[tf] / 1000;
    const snap = (ts) => Math.floor(ts / step) * step;
    const tr = (d.trades || []).filter((t) => (t.kind === "meme" ? t.mint : t.market) === key && t.ts >= t0).sort((a, b) => a.ts - b.ts);
    series.c.setMarkers(tr.map((t) => {
      const open = t.action === "open", lg = t.side === "long";
      return { time: snap(t.ts), position: open ? (lg ? "belowBar" : "aboveBar") : (lg ? "aboveBar" : "belowBar"),
        color: open ? "#0a84ff" : (t.pnl_usd >= 0 ? "#30d158" : "#ff453a"), shape: open ? (lg ? "arrowUp" : "arrowDown") : "circle",
        text: open ? `${t.mode} ${lg ? "LONG" : "SHORT"} ${f(t.px)}` : `${t.action === "partial" ? "TP1" : "EXIT"} ${sg(t.pnl_usd)}` };
    }));
    priceLines.forEach((pl) => series.c.removePriceLine(pl)); priceLines = [];
    const p = curPos();
    if (p) {
      const add = (price, color, title, style = 2) => price && priceLines.push(series.c.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
      add(p.entry, "#0a84ff", "Entry", 0); add(p.stop, "#ff453a", (p.mode === "LIVE" ? "LIVE-SL " : "SL ") + f(p.stop)); add(p.tp1 && !p.tp1_done ? p.tp1 : null, "#30d158", "TP1");
    }
  }

  function renderSyms() {
    const d = state && state.desk; if (!d) return;
    const perps = Object.keys((d.watch || {}).perps || {}); const pos = d.positions || [];
    const items = [...new Set([...perps, ...pos.filter((p) => p.kind === "perp").map((p) => p.market)])].map((s) => ({ k: s, label: s }));
    pos.filter((p) => p.kind === "meme").forEach((p) => items.push({ k: p.mint, label: "🐸 " + p.market }));
    if (!items.find((i) => i.k === sel) && items.length) sel = items[0].k;
    $("#syms").innerHTML = items.map((i) => `<button class="btn ${i.k === sel ? "on" : ""}" data-s="${esc(i.k)}">${esc(i.label)}</button>`).join("");
  }

  function render() {
    if (!state) return;
    if (!uiBuilt) build();
    const d = state.desk, r = d.risk || {}, mode = (tick && tick.mode) || d.mode;
    const b = $("#badge"); b.className = "badge " + mode; b.textContent = mode + (mode === "SIGNALS" ? "" : " · " + (d.level || "AUTO (L3)"));
    $("#prof").textContent = d.profile + (d.shadow ? ` · Schatten: ${d.shadow}` : "");
    $("#sched").textContent = d.schedule.text; $("#sched").className = "pill " + (d.schedule.inside ? "ok" : "warn");
    const age = Math.round(Date.now() / 1000 - d.ts);
    $("#fresh").textContent = `Stand ${tm(d.ts)} (${age < 120 ? age + " s" : Math.round(age / 60) + " min"})` + (tick && Date.now() / 1000 - tick.ts < 15 ? " · live" : "");
    $("#fresh").className = "pill " + (age < 180 ? "ok" : age < 900 ? "warn" : "bad");
    let openPnl = 0;
    const pos = (d.positions || []).map((p) => { const lv = tick && (tick.positions || []).find((x) => x.id === p.id); if (lv && lv.mark) { p.mark = lv.mark; p.pnl_usd = lv.pnl_usd_live; p.r = p.pnl_usd / Math.max(1e-9, Math.abs(p.entry - p.stop0) * (p.size_usd / p.entry)); } openPnl += p.pnl_usd || 0; return p; });
    const k = [["Perps-Cash", "$" + f(r.perps_cash)], ["Meme-Cash", "$" + f(r.meme_cash)], ["Session PnL", `<span class="${cls(r.realized + openPnl)}">${sg(r.realized + openPnl)}</span>`],
      ["Session-Stop", "$" + f(r.session_stop_usd)], ["Risiko/Trade", `$${f(r.risk_usd)} (${r.risk_pct}%)`], ["Max Hebel / Pos.", `${r.max_lev}x · ${r.max_perps}+${r.max_memes}`],
      ["Trades / Win", `${r.trades} · ${r.win_rate == null ? "–" : r.win_rate + "%"}`], ["Gesamt / Max-DD", `<span class="${cls(r.total_pnl)}">${sg(r.total_pnl)}</span> · ${f(r.max_dd)}`]];
    $("#kpis").innerHTML = k.map(([a, v]) => `<div class="kpi"><span>${a}</span><b>${v}</b></div>`).join("");
    const fl = [];
    if (r.red && r.red.red) fl.push(`<span class="pill bad">RED: ${esc((r.red.why || []).join(", "))} · halbes Risiko</span>`);
    if (r.fng != null) fl.push(`<span class="pill">Fear&Greed ${r.fng}</span>`);
    if (r.halted) fl.push(`<span class="pill bad">Halt: ${esc(r.halted)}</span>`);
    if (r.stopped) fl.push(`<span class="pill warn">STOP</span>`); if (r.killed) fl.push(`<span class="pill bad">KILL</span>`);
    fl.push(`<span class="pill">Entries ${r.entries}/${r.max_entries}</span><span class="pill">Serie ${r.streak}</span><span class="pill">Agents: ${esc((d.agents || []).join(", "))}</span>`);
    fl.push(`<span class="pill">Waiting room ${d.watch.room} · Dip-Watch ${d.watch.dip_watch}</span>`);
    $("#flags").innerHTML = fl.join("");
    $("#positions").innerHTML = pos.length ? `<table><tr><th>Markt</th><th>Entry / SL</th><th>PnL</th></tr>${pos.map((p) => `<tr>
      <td><span class="tag ${p.mode}">${p.mode}</span> <b>${esc(p.market)}</b> ${p.side === "long" ? "▲" : "▼"} <span class="mut">${esc(p.agent)}</span><div class="why">$${f(p.size_usd)} · ${p.lev || 1}x · ${tm(p.opened_at)}</div></td>
      <td>${f(p.entry)}<div class="neg">${f(p.stop)}</div>${p.tp1 ? `<div class="pos">${f(p.tp1)}${p.tp1_done ? " ✓" : ""}</div>` : ""}</td>
      <td class="${cls(p.pnl_usd)}">${sg(p.pnl_usd)}<div>${sg(p.r)}R</div></td></tr>`).join("")}</table>` : `<div class="mut">Keine offenen Positionen.</div>`;
    const rg = d.regimes || {};
    $("#regimes").innerHTML = `<table><tr><th>Markt</th><th>Regime</th><th>7d</th><th>Funding/h</th></tr>${Object.keys(rg).map((m) => `<tr><td>${esc(m)} <span class="mut">${f((tick && tick.marks && tick.marks[m]) || (d.marks || {})[m])}</span></td>
      <td>${esc(rg[m].regime)}</td><td class="${cls(rg[m].move7d)}">${sg(rg[m].move7d, 1)}%</td><td class="${cls(-(d.funding || {})[m])}">${sg(((d.funding || {})[m] || 0), 4)}%</td></tr>`).join("")}</table>`;
    $("#signals").innerHTML = (d.signals || []).length ? `<table><tr><th>Zeit</th><th>Signal</th><th>Entry · SL · TP</th><th>Ergebnis</th></tr>${d.signals.map((s) => `<tr class="${s.stale ? "stale" : ""}">
      <td>${tm(s.ts)}</td><td><span class="tag ${s.mode}">${esc(s.mode)}</span> <b>${esc(s.agent.toUpperCase())}</b> ${esc(s.side)} ${esc(s.market)}<div class="why">${esc(s.why)}</div></td>
      <td>${f(s.entry)} · <span class="neg">${f(s.stop)}</span> · <span class="pos">${f(s.tp1)}</span>${s.size_usd ? `<div class="why">$${f(s.size_usd)} ${s.lev ? s.lev + "x" : ""}</div>` : ""}</td>
      <td><span class="tag ${s.verdict}">${s.verdict}</span> <span class="why">${esc(s.reason)}${s.stale ? " · stale" : ""}</span></td></tr>`).join("")}</table>` : `<div class="mut">Noch keine Signale. Die Agents melden sich nur, wenn ihre Regeln ein Setup sehen.</div>`;
    $("#trades").innerHTML = (d.trades || []).length ? `<table><tr><th>Zeit</th><th>Trade</th><th>Preis</th><th>PnL</th></tr>${d.trades.slice(0, 60).map((t) => `<tr>
      <td>${tm(t.ts)}</td><td><span class="tag ${t.mode}">${t.mode}</span> ${esc(t.action)} ${esc(t.side)} ${esc(t.market)} <span class="why">${esc(t.reason)}</span></td><td>${f(t.px)}</td><td class="${cls(t.pnl_usd)}">${t.action === "open" ? "" : sg(t.pnl_usd)}</td></tr>`).join("")}</table>` : `<div class="mut">Saubere Historie: noch keine Trades.</div>`;
    $("#sources").innerHTML = (d.sources || []).map((s) => `<span class="pill ${s.ok ? "ok" : "bad"}">${esc(s.name)} ${s.ok ? "ok" : "Störung"}</span>`).join("") || `<span class="mut">–</span>`;
    renderSyms(); drawMarks();
  }

  async function loadState() {
    const dp = dataPath(); if (!dp) return gate();
    try { const r = await fetchT(`d/${encodeURIComponent(dp)}/state.json?ts=${Date.now()}`, 12000); if (!r.ok) throw 0; state = await r.json(); render(); }
    catch (e) { if (!state) $("#app").innerHTML = `<div class="gate"><h1>Keine Daten</h1><p class="mut">state.json konnte nicht geladen werden. Stimmt der Zugangscode?</p><button onclick="localStorage.removeItem('${LS_KEY}');location.reload()">Code neu eingeben</button></div>`; }
  }
  async function loadTick() {
    const dp = localStorage.getItem(LS_KEY); if (!dp) return;
    try { const j = await (await fetchT("live.json?ts=" + Date.now(), 6000)).json(); if (j && /^https:\/\/[a-z0-9.-]+$/i.test(j.origin || "")) { liveOrigin = j.origin; localStorage.setItem("desk_live_origin", liveOrigin); } } catch (e) {}
    if (!liveOrigin) return;
    try { const r = await fetchT(`${liveOrigin}/d/${encodeURIComponent(dp)}/live?ts=${Date.now()}`, 6000); if (r.ok) { tick = await r.json(); render(); } } catch (e) {}
  }
  if (window.__DESK_PREVIEW__) { state = window.__DESK_PREVIEW__; render(); loadCandles(true); return; }
  loadState().then(() => loadCandles(true));
  setInterval(loadState, 20000); setInterval(() => loadCandles(false), 5000); setInterval(loadTick, 4000); loadTick();
})();
