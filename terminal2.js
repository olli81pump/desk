/* Desk terminal panels (GB-72): agent audit + rules, Time & Sales, activity, top traders, trending,
   waiting/skipped, sparklines, price cards, positions. Real desk data only. */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function statusKind(status) {
    const s = String(status || "").toLowerCase();
    if (/^(pass|passed|ok|buy|paper|trade|copied)$/.test(s)) return "ok";
    if (/^(fail|failed|kill|skip|skipped|reject|rejected|blocked|veto)$/.test(s)) return "bad";
    return "na";
  }
  function toneKind(tone, text) {
    const t = String(tone || "").toLowerCase();
    if (t === "good" || /\bbuy\b|\bpass\b/.test(String(text || "").toLowerCase())) return "ok";
    if (t === "bad" || /\b(kill|fail|skip|reject|blocked|veto)\b/.test(String(text || "").toLowerCase())) return "bad";
    return "na";
  }
  const num = (v) => (v == null || v === "" || !isFinite(Number(v)) ? null : Number(v));
  function cmp(n) {
    n = num(n);
    if (n == null) return "–";
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return n.toFixed(a < 10 ? 2 : 0);
  }
  function usd(n, d) { n = num(n); return n == null ? "–" : (n < 0 ? "−$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); }
  function sgn(n, d) { n = num(n); return n == null ? "–" : (n > 0 ? "+" : n < 0 ? "−" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); }
  function pct(n, d) { n = num(n); return n == null ? "–" : (n > 0 ? "+" : "") + n.toFixed(d == null ? 1 : d) + "%"; }
  function cls(n) { n = num(n); return n == null || n === 0 ? "" : n > 0 ? "t2up" : "t2dn"; }
  function pxf(p) { p = num(p); if (p == null) return "–"; return p >= 1 ? p.toFixed(2) : p >= 0.01 ? p.toFixed(4) : p.toPrecision(3); }
  function hms(iso) { const t = new Date(iso); return isNaN(t) ? "–" : t.toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour12: false }); }
  function age(min) { min = num(min); if (min == null) return "–"; return min < 90 ? Math.round(min) + "m" : min < 2880 ? (min / 60).toFixed(1) + "h" : (min / 1440).toFixed(1) + "d"; }
  function ago(iso) { const s = (Date.now() - new Date(iso).getTime()) / 1000; if (!isFinite(s)) return ""; return s < 90 ? Math.round(s) + "s" : s < 5400 ? Math.round(s / 60) + "m" : (s / 3600).toFixed(1) + "h"; }

  let tab = "waiting", auditTab = "agents", sig = {}, prev = {}, bound = false;
  const STAGES = ["Scanner", "Auditor", "Holder Watch", "Social", "Analyst", "Skeptic", "Strat", "Sizer", "Executor"];

  function cell(k, n, html, extra) { return `<td class="${extra || ""}" data-k="${esc(k)}" data-n="${n == null ? "" : n}">${html}</td>`; }

  function spark(vals, color, fill) {
    vals = vals.filter((v) => v != null && isFinite(v));
    if (vals.length < 2) return '<div class="t2na">no curve yet</div>';
    const W = 300, H = 56, mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), rg = mx - mn || 1;
    const pts = vals.map((v, i) => [(i / (vals.length - 1)) * W, H - 3 - ((v - mn) / rg) * (H - 8)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="t2spark"><path d="${line}L${W} ${H}L0 ${H}Z" fill="${fill}"/><path d="${line}" fill="none" stroke="${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
  }

  const AGENT_ORDER = ["Chief", "Scanner", "Auditor", "Holder Watch", "Social", "Analyst", "Skeptic", "Strat", "Sizer", "Executor", "Guard", "Copy", "Scribe"];

  function stageOf(d, name) {
    const stages = (d.pipeline && d.pipeline.stages) || d.agents || [];
    const hit = stages.find((s) => s && String(s.name || "").toLowerCase() === name.toLowerCase());
    if (hit) return hit;
    if (name === "Chief") {
      const mm = d.market_mode || {};
      return { name: "Chief", status: mm.mode || "", why: mm.reason || "" };
    }
    return {};
  }

  function rulesBlock(d) {
    const pl = d.pipeline || {}, rules = pl.rules || {};
    const sym = pl.symbol || pl.name || (pl.mint ? pl.mint.slice(0, 4) + "…" : "–");
    const tabs = [["agents", "Agents"], ["rules", "Rules"], ["log", "Log"]].map(
      ([id, lab]) => `<button type="button" data-audittab="${id}" class="${auditTab === id ? "on" : ""}">${lab}</button>`
    ).join("");
    let h = `<div class="t2h"><b class="t2htabs">${tabs}</b><span>${esc(sym)} · ${esc(pl.verdict || "idle")} ${pl.ts ? "· " + ago(pl.ts) + " ago" : ""}</span></div><div class="t2scroll">`;
    if (auditTab === "agents") {
      AGENT_ORDER.forEach((n, i) => {
        const st = stageOf(d, n);
        const kind = n === "Chief" ? "na" : statusKind(st.status);
        const val = [st.status, st.why].filter(Boolean).join(" · ") || "pending";
        h += `<div class="t2ar ${kind}"><span class="num">${String(i + 1).padStart(2, "0")}</span><span class="nm">${esc(n.toUpperCase())}</span><span class="val">${esc(val)}</span></div>`;
      });
    } else if (auditTab === "rules") {
      let any = false;
      ["Copy"].concat(STAGES).forEach((n) => {
        const st = stageOf(d, n);
        const rs = rules[n] || [];
        if (!rs.length && (!st.status || st.status === "idle")) return;
        any = true;
        const sc = statusKind(st.status);
        h += `<div class="t2ag ${sc}"><div class="t2agh ${sc}"><b>${esc(n.toUpperCase())}</b><span>${esc(st.status || "")}</span><em>${esc(st.why || "")}</em></div>`;
        rs.forEach((r) => {
          const c = r.ok === true ? "ok" : r.ok === false ? "bad" : "na";
          h += `<div class="t2r ${c}"><i>${r.ok === true ? "✓" : r.ok === false ? "✗" : "·"}</i><span>${esc(r.rule)}</span><b>${esc(r.value)}</b><em>${esc(r.limit)}</em></div>`;
        });
        h += "</div>";
      });
      if (!any) h += '<div class="t2na">No coin in the pipeline right now. Rules appear here with the current /set values when the crew checks a coin.</div>';
    } else {
      const f = (d.x && d.x.feed) || [];
      if (!f.length) h += '<div class="t2na">nothing yet</div>';
      f.slice(0, 40).forEach((e) => {
        const k = toneKind(e.tone, e.text);
        h += `<div class="t2f ${esc(e.tone || "")} ${k}"><time>${hms(e.ts)}</time><b>${esc(e.agent)}</b><span>${esc(e.text)}</span></div>`;
      });
    }
    return h + "</div>";
  }

  function feedBlock(d) {
    const f = (d.x && d.x.feed) || [];
    let h = '<div class="t2h"><b>ACTIVITY</b><span>live decisions</span></div><div class="t2scroll">';
    if (!f.length) h += '<div class="t2na">nothing yet</div>';
    f.slice(0, 40).forEach((e) => {
      h += `<div class="t2f ${esc(e.tone || "")} ${toneKind(e.tone, e.text)}"><time>${hms(e.ts)}</time><b>${esc(e.agent)}</b><span>${esc(e.text)}</span></div>`;
    });
    return h + "</div>";
  }

  function tradersBlock(d) {
    const c = (d.x && d.x.copy_view) || {};
    const cn = c.counts || {};
    const st = c.status || {};
    const cp = d.copy || {};
    let h = `<div class="t2h"><b>TOP TRADERS</b><span>${esc(c.window || "both")} · followed ${cn.followed || 0} · 30d list ${cn.ok30 || 0}/${cn.candidates || 0} · manual ${cn.manual || 0} · copy ${c.enabled ? "ON" : "OFF"}</span></div>`;
    const ws = c.wallets || [];
    h += '<div class="t2scroll">';
    if (!ws.length) h += `<div class="t2na">No wallet passes the filters yet (${esc(st.lb_ok === false ? "leaderboard source down" : "7d on-chain check pending")}). /wallets_add &lt;wallet&gt; adds one manually.</div>`;
    else {
      h += '<table class="t2t"><thead><tr><th>Wallet</th><th>7d PnL</th><th>7d WR</th><th>30d PnL</th><th>30d WR</th><th>Trades 30d</th></tr></thead><tbody>';
      ws.forEach((w) => {
        h += `<tr><td>${esc(w.id)}${w.src === "manual" ? " ✎" : ""}</td>${cell("w:" + w.id + ":7", w.pnl7, sgn(w.pnl7, 0), cls(w.pnl7))}<td>${w.wr7 == null ? "–" : Math.round(w.wr7) + "%"}</td>${cell("w:" + w.id + ":30", w.pnl30, sgn(w.pnl30, 0), cls(w.pnl30))}<td>${w.wr30 == null ? "–" : Math.round(w.wr30) + "%"}</td><td>${cmp(w.trades30)}</td></tr>`;
      });
      h += "</tbody></table>";
    }
    const sg = c.signals || [];
    h += '<div class="t2sub">LIVE · wallet bought</div>';
    if (!sg.length) h += '<div class="t2na">no buys seen yet</div>';
    sg.slice(0, 12).forEach((s) => {
      h += `<div class="t2f ${s.side === "buy" ? "good" : "info"}"><time>${hms(new Date(s.ts * 1000).toISOString())}</time><b>${esc(s.wallet)}</b><span>${s.side === "buy" ? "bought" : "sold"} ${usd(s.usd, 0)} ${esc(s.sym)} · ${esc(s.status)}${s.note ? " (" + esc(s.note) + ")" : ""}</span></div>`;
    });
    const fl = c.flow || {}, ks = Object.keys(fl);
    if (ks.length) {
      const mx = Math.max.apply(null, ks.map((k) => Math.max(fl[k].buy || 0, fl[k].sell || 0, 1)));
      h += '<div class="t2sub">NET FLOW 24h · buy / sell</div>';
      ks.forEach((k) => {
        h += `<div class="t2flow"><span>${esc(k)}</span><div><i class="b" style="width:${Math.round(((fl[k].buy || 0) / mx) * 100)}%"></i><i class="s" style="width:${Math.round(((fl[k].sell || 0) / mx) * 100)}%"></i></div></div>`;
      });
    }
    return h + "</div>";
  }

  function roomRows(rows) {
    if (!rows.length) return '<tr><td colspan="6" class="t2na">empty</td></tr>';
    return rows.slice(0, 25).map((r) => `<tr><td title="${esc(r.why)}">${esc(r.sym)}</td>${cell("r:" + r.mint + ":l", r.liq, cmp(r.liq))}${cell("r:" + r.mint + ":m", r.mc, cmp(r.mc))}<td>${age(r.age_min)}</td>${cell("r:" + r.mint + ":t", r.tx, r.tx == null ? "–" : r.tx)}<td class="t2why">${esc(r.why)}</td></tr>`).join("");
  }
  function roomBlock(d) {
    const x = d.x || {};
    const list = tab === "waiting" ? x.waiting || [] : x.skipped || [];
    return `<div class="t2h"><b class="t2tabs"><button data-t2tab="waiting" class="${tab === "waiting" ? "on" : ""}">Waiting room ${(x.waiting || []).length}</button><button data-t2tab="skipped" class="${tab === "skipped" ? "on" : ""}">Skipped ${(x.skipped || []).length}</button></b><span>scanner</span></div><div class="t2scroll"><table class="t2t"><thead><tr><th>Token</th><th>Liq</th><th>MC</th><th>Age</th><th>Txns 5m</th><th>Why</th></tr></thead><tbody>${roomRows(list)}</tbody></table></div>`;
  }

  function trendBlock(d) {
    const t = (d.x && d.x.trend) || {};
    const rows = t.rows || [];
    let h = `<div class="t2h"><b>TRENDING</b><span>${Object.keys(t.src || {}).join(" · ") || "free sources"}</span></div><div class="t2scroll">`;
    if (!rows.length) return h + '<div class="t2na">no data yet</div></div>';
    const mx = Math.max.apply(null, rows.map((r) => r.vol5 || 0).concat([1]));
    h += '<table class="t2t"><thead><tr><th>Token</th><th>5m vol</th><th>1h</th><th>Liq</th><th>MC</th><th>Src</th></tr></thead><tbody>';
    rows.slice(0, 20).forEach((r) => {
      h += `<tr><td>${esc(r.sym)}</td><td class="t2bar" data-k="t:${esc(r.mint)}:v" data-n="${r.vol5 == null ? "" : r.vol5}"><i style="width:${Math.round(((r.vol5 || 0) / mx) * 100)}%"></i><span>${cmp(r.vol5)}</span></td>${cell("t:" + r.mint + ":h", r.h1, pct(r.h1), cls(r.h1))}<td>${cmp(r.liq)}</td><td>${cmp(r.mc)}</td><td>${(r.src || []).length}</td></tr>`;
    });
    return h + "</tbody></table></div>";
  }

  function cardsBlock(d) {
    const mk = (d.perps && d.perps.markets) || {};
    let h = '<div class="t2cards">';
    ["SOL", "ETH", "BTC"].forEach((k) => {
      const m = mk[k];
      h += `<div class="t2card"><b>${k}</b>${m ? cell("p:" + k, m.mark, usd(m.mark, m.mark < 1000 ? 2 : 0)) + `<span class="${cls(m.move_7d)}">${pct(m.move_7d)} 7d</span>` : '<span class="t2na">–</span>'}</div>`;
    });
    return h + "</div>";
  }

  function posBlock(d) {
    const o = d.open || [];
    let h = '<div class="t2h"><b>POSITIONS</b><span>paper book</span></div>';
    if (!o.length) return h + '<div class="t2na">flat</div>';
    h += '<table class="t2t"><thead><tr><th>Coin</th><th>Size</th><th>Value</th><th>PnL $</th><th>PnL %</th></tr></thead><tbody>';
    o.forEach((p) => {
      const val = num(p.value) != null ? num(p.value) : (num(p.size) != null && num(p.pnl) != null ? p.size + p.pnl : null);
      h += `<tr><td>${esc(p.symbol || p.name || "")}</td><td>${usd(p.size)}</td>${cell("o:" + p.mint + ":v", val, usd(val))}${cell("o:" + p.mint + ":p", p.pnl, sgn(p.pnl), cls(p.pnl))}<td class="${cls(p.pct)}">${pct(p.pct)}</td></tr>`;
    });
    return h + "</tbody></table>";
  }

  function curveBlock(d) {
    const ec = (d.equity_curve || []).map((p) => num(p.v));
    let peak = -Infinity;
    const dd = ec.map((v) => { if (v == null) return null; peak = Math.max(peak, v); return peak > 0 ? ((v - peak) / peak) * 100 : 0; });
    const mdd = dd.filter((v) => v != null).reduce((a, b) => Math.min(a, b), 0);
    const tr = d.trades || [];
    const real = tr.reduce((a, t) => a + (num(t.pnl) || 0), 0);
    return `<div class="t2h"><b>EQUITY</b><span>${usd(d.equity)} · realized ${sgn(real)} · ${d.trades_n || tr.length} trades</span></div>${spark(ec, "#19d27a", "rgba(25,210,122,.16)")}<div class="t2h"><b>DRAWDOWN</b><span>max ${pct(mdd)}</span></div>${spark(dd, "#ff4d4d", "rgba(255,77,77,.16)")}`;
  }

  function tickerBlock(d) {
    const st = (d.pipeline && d.pipeline.stages) || d.agents || [];
    const c = (d.x && d.x.copy_view) || {};
    let h = '<div class="t2tk"><div class="t2chips">';
    const mm = d.market_mode || {};
    h += `<span class="t2chip"><i class="dot ${mm.mode === "GREEN" ? "ok" : mm.mode === "RED" || mm.mode === "PANIC" ? "bad" : "na"}"></i><b>CHIEF</b> ${esc(mm.mode || "–")}</span>`;
    st.forEach((s) => { const k = statusKind(s.status); h += `<span class="t2chip ${k}"><i class="dot ${k}"></i><b>${esc(s.name)}</b></span>`; });
    (c.wallets || []).slice(0, 6).forEach((w) => { h += `<span class="t2chip"><i class="dot ok"></i>${esc(w.id)} <b class="${cls(w.pnl7 != null ? w.pnl7 : w.pnl30)}">${sgn(w.pnl7 != null ? w.pnl7 : w.pnl30, 0)}</b></span>`; });
    h += "</div></div>";
    return h;
  }

  function put(id, html) {
    const el = document.getElementById(id);
    if (!el) return null;
    if (sig[id] === html) return el;
    sig[id] = html;
    const sc = el.querySelector(".t2scroll");
    const top = sc ? sc.scrollTop : 0;
    el.innerHTML = html;
    const sc2 = el.querySelector(".t2scroll");
    if (sc2 && top) sc2.scrollTop = top;
    return el;
  }

  function flash(root) {
    root.querySelectorAll("[data-k]").forEach((el) => {
      const k = el.getAttribute("data-k"), n = el.getAttribute("data-n");
      if (n === "" || n == null) return;
      const v = Number(n), p = prev[k];
      if (p != null && p !== v) {
        el.classList.add(v > p ? "flashup" : "flashdn");
        setTimeout(() => el.classList.remove("flashup", "flashdn"), 900);
      }
      prev[k] = v;
    });
  }

  function paint(d) {
    const root = document.getElementById("t2-stage");
    if (!root || !d) return;
    if (!root.firstChild) {
      root.innerHTML = '<div id="t2-tk"></div><section id="t2-audit" class="t2p t2wide"></section><div class="t2grid"><section id="t2-feed" class="t2p"></section><section id="t2-traders" class="t2p"></section></div><div class="t2grid"><section id="t2-room" class="t2p"></section><section id="t2-trend" class="t2p"></section></div><div class="t2grid"><section id="t2-curve" class="t2p"></section><section id="t2-pos" class="t2p"></section></div>';
    }
    put("t2-tk", tickerBlock(d));
    put("t2-audit", rulesBlock(d));
    put("t2-feed", feedBlock(d));
    put("t2-traders", tradersBlock(d));
    put("t2-room", roomBlock(d));
    put("t2-trend", trendBlock(d));
    put("t2-curve", curveBlock(d));
    put("t2-pos", cardsBlock(d) + posBlock(d));
    flash(root);
    if (!bound) {
      bound = true;
      root.addEventListener("click", (ev) => {
        const a = ev.target.closest("[data-audittab]");
        if (a) {
          auditTab = a.getAttribute("data-audittab");
          sig["t2-audit"] = null;
          paint(window.__desk2 || d);
          return;
        }
        const b = ev.target.closest("[data-t2tab]");
        if (!b) return;
        tab = b.getAttribute("data-t2tab");
        sig["t2-room"] = null;
        paint(window.__desk2 || d);
      });
    }
    window.__desk2 = d;
  }
  window.Desk2 = { paint: paint };
})();
