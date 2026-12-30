/* GB-202 v138: octopus moods and activity animations, driven only by published state. */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const mq = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const reduced = () => !!(mq && mq.matches);
  const arr = (v) => Array.isArray(v) ? v : [];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const sym = (m) => String(m || "?").split(":").pop();
  const money = (v) => (v >= 0 ? "+" : "-") + "$" + Math.abs(v).toFixed(2);
  const scenes = [
    { name: "shift", root: "kbot", head: "#kb-bust", visible: true },
    { name: "octo", root: "odBody", head: "#odHeadWrap", visible: true }
  ];
  let data = null, pos = [], coinFn = null, currentMode = null;
  let mood = "neutral", sleeping = false, whaleMood = "neutral";
  let queue = [], active = null, raf = 0, history = [], wakeUntil = 0;
  const seen = new Set(), baselines = new Map(), signalSeen = new Map();
  let whale = null, whaleTimer = 0;
  const TWO_H = 7200, DURATION = 3000;

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function svg(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    return e;
  }
  function setStyle(e, k, v) { if (e.style[k] !== v) e.style[k] = v; }
  function attr(e, k, v) { v = String(v); if (e.getAttribute(k) !== v) e.setAttribute(k, v); }
  function coin(p) {
    try { if (coinFn) return coinFn(p.market, true, p); } catch (e) { /* decorative fallback */ }
    return '<span class="coin">' + esc(sym(p.market).slice(0, 1)) + "</span>";
  }
  function tradeKey(t, mode) {
    return [mode, t.id != null ? "id:" + t.id : "", t.pos_id, t.action, t.ts, t.market].join("|");
  }
  function sigKey(s, mode) {
    return [mode, s.id != null ? "id:" + s.id : "", s.ts, s.agent, s.market, s.side].join("|");
  }
  function classify(t) {
    const action = String(t.action || "").toLowerCase(), reason = String(t.reason || "").toLowerCase();
    if (action === "open" || action === "entry") return "entry";
    if ((action === "partial") || ((action === "close" || action === "partial") && /tp1/.test(reason)) || action === "tp1") return "tp1";
    if ((action === "close" || action === "stop") && /stop|(^|_)sl($|_)|trailing|liquidat/.test(reason || action)) return "stop";
    return null;
  }
  function isCrypto(s, d) {
    const m = String(s.market || s.coin || "");
    const cats = d.hl_scan && d.hl_scan.universe && d.hl_scan.universe.categories;
    if (cats && arr(cats.crypto).includes(m)) return true;
    return !!m && !m.includes(":");
  }
  function weekendLocked(d, now) {
    const a = d.aktienperp || {};
    // Trend's own HIP-3 weekend check is published independently of the equities agent.
    if (a.weekend_block || d.hip3_weekend || (d.schedule && d.schedule.hip3_weekend)) return true;
    const checks = arr(d.agent_checks);
    if (checks.some((c) => c && String(c.market || "").includes(":") && /wochenende|weekend/i.test(String(c.reason || "")))) return true;
    const coins = arr(d.hl_scan && d.hl_scan.coins);
    if (coins.some((c) => c && String(c.coin || c.market || "").includes(":") && /wochenende|weekend/i.test(String(c.trend_reason || "")))) return true;
    if (d.agents && arr(d.agents).includes("trend")) {
      try {
        const parts = {};
        new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" })
          .formatToParts(new Date(now * 1000)).forEach((p) => { parts[p.type] = p.value; });
        const h = Number(parts.hour) + Number(parts.minute) / 60;
        return (parts.weekday === "Fri" && h >= 16) || parts.weekday === "Sat" || (parts.weekday === "Sun" && h < 18);
      } catch (e) { return false; }
    }
    return false;
  }
  function sleepState(now) {
    if (!data) return false;
    const d = data;
    const signals = arr(d.signals).filter((s) => s && s.agent === "trend" && Number(s.ts) > 0);
    const opens = arr(d.trades).filter((t) => t && t.action === "open" && (t.reason === "trend" || t.agent === "trend"));
    const all = signals.concat(opens);
    let last = 0, lastCrypto = 0;
    for (const s of all) {
      const t = Number(s.ts) || 0;
      if (t > last) last = t;
      if (isCrypto(s, d) && t > lastCrypto) lastCrypto = t;
    }
    if (now < wakeUntil) return false;
    if (!last || now - last >= TWO_H) return true;
    if (weekendLocked(d, now) && (!lastCrypto || now - lastCrypto >= TWO_H)) return true;
    return false;
  }
  function latestWhale(p) {
    const meta = p.meta && typeof p.meta === "object" ? p.meta : {};
    const candidates = [];
    const add = (w) => {
      if (!w) return;
      if (Array.isArray(w)) { w.forEach(add); return; }
      if (typeof w !== "object") return;
      const v = String(w.verdict || w.value || "").toLowerCase();
      if (!v) return;
      candidates.push({ ts: Number(w.ts || w.snap_ts || 0), verdict: v });
    };
    for (const src of [meta, p]) {
      add(src.shadow_filters && src.shadow_filters.whale);
      add(src.whale_track);
      add(src.whale);
    }
    candidates.sort((a, b) => a.ts - b.ts);
    return candidates.length ? candidates[candidates.length - 1].verdict : "neutral";
  }
  function refreshMood() {
    if (!data) return;
    const r = data.risk || {}, pnl = Number(r.session_pnl || 0);
    const halted = String(r.halted || "");
    mood = halted && !/^(false|0|null)$/i.test(halted) ? "lock" : pnl > 0 ? "profit" : pnl < 0 ? "loss" : "neutral";
    sleeping = sleepState(Date.now() / 1000);
    let score = 0;
    for (const p of pos) {
      const v = latestWhale(p);
      if (v === "with" || v === "mit" || v === "aligned") score++;
      else if (v === "against" || v === "gegen") score--;
    }
    whaleMood = score > 0 ? "with" : score < 0 ? "against" : "neutral";
  }

  // Tapered dark ribbon matching the existing tentacles.
  function ribbon(x0, y0, c1x, c1y, c2x, c2y, x3, y3, width, wave) {
    const pts = [], left = [], right = [], sucker = [];
    const N = 18;
    for (let i = 0; i <= N; i++) {
      const t = i / N, m = 1 - t;
      let px = m*m*m*x0 + 3*m*m*t*c1x + 3*m*t*t*c2x + t*t*t*x3;
      let py = m*m*m*y0 + 3*m*m*t*c1y + 3*m*t*t*c2y + t*t*t*y3;
      if (wave) {
        const dx = x3-x0, dy = y3-y0, l = Math.hypot(dx,dy) || 1;
        const env = Math.pow(Math.sin(Math.PI*t),2);
        const off = env * wave.amp * (Math.sin(t*5.2-wave.sec*2.2+wave.ph) + .3*Math.sin(t*8.1-wave.sec*3.1+wave.ph*1.3));
        px += -dy/l*off; py += dx/l*off;
      }
      pts.push([px,py]);
    }
    for (let i = 0; i <= N; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      const w = width * (0.18 + 0.82 * Math.pow(1 - i / N, 1.25)) / 2;
      left.push([pts[i][0] - dy / l * w, pts[i][1] + dx / l * w]);
      right.push([pts[i][0] + dy / l * w, pts[i][1] - dx / l * w]);
      if (i > 3 && i < N - 2 && i % 3 === 0) {
        const x = pts[i][0], y = pts[i][1], r = Math.max(.7, w * .32);
        sucker.push("M" + (x-r).toFixed(1) + " " + y.toFixed(1) + "a" + r.toFixed(1) + " " + r.toFixed(1) + " 0 1 0 " + (2*r).toFixed(1) + " 0a" + r.toFixed(1) + " " + r.toFixed(1) + " 0 1 0 " + (-2*r).toFixed(1) + " 0");
      }
    }
    const all = left.concat(right.reverse());
    return {
      d: all.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("") + "Z",
      s: sucker.join("")
    };
  }
  function makeArm() {
    const g = svg("g", { class: "ol-arm" });
    const body = svg("path", { class: "ol-arm-body" });
    const cups = svg("path", { class: "ol-arm-cups" });
    g.append(body, cups);
    g.draw = (...args) => { const r = ribbon(...args); attr(body, "d", r.d); attr(cups, "d", r.s); };
    return g;
  }

  function mount(sc) {
    const root = document.getElementById(sc.root), head = root && root.querySelector(sc.head);
    if (!root || !head) return false;
    if (sc.rootEl === root && sc.headEl === head && sc.layer && sc.layer.parentNode === root && sc.face && sc.face.parentNode === head) return true;
    if (sc.layer) sc.layer.remove();
    if (sc.under) sc.under.remove();
    if (sc.face) sc.face.remove();
    if (sc.observer && sc.rootEl) sc.observer.disconnect();
    sc.rendered = null;
    sc.rootEl = root; sc.headEl = head; sc.sig = null; sc.eventEl = null; sc.event = null;
    sc.face = svg("svg", { class: "ol-face", viewBox: "0 0 360 360", "aria-hidden": "true" });
    const id = "ol-face-" + sc.name;
    sc.face.innerHTML =
      '<defs><radialGradient id="' + id + '-shade" cx="32%" cy="25%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".65"/><stop offset=".48" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#17202a" stop-opacity=".48"/></radialGradient></defs>' +
      '<g>' +
        '<g class="ol-tint ol-tint-green"><circle cx="180" cy="178" r="144"/><circle cx="180" cy="178" r="144" fill="url(#' + id + '-shade)"/></g>' +
        '<g class="ol-tint ol-tint-blue"><circle cx="180" cy="178" r="144"/><circle cx="180" cy="178" r="144" fill="url(#' + id + '-shade)"/></g>' +
        '<g class="ol-happy" fill="none" stroke="#0b0e14" stroke-width="17" stroke-linecap="round"><path d="M126 181 Q148 145 170 181"/><path d="M190 181 Q212 145 234 181"/></g>' +
        '<g class="ol-worried"><ellipse cx="148" cy="184" rx="15" ry="23" fill="#0b0e14"/><ellipse cx="212" cy="184" rx="15" ry="23" fill="#0b0e14"/>' +
          '<g fill="none" stroke="#0b0e14" stroke-width="12" stroke-linecap="round"><path d="M126 149 L166 132"/><path d="M194 132 L234 149"/></g></g>' +
        '<g class="ol-sleep" fill="none" stroke="#0b0e14" stroke-width="15" stroke-linecap="round"><path d="M126 174 Q148 198 170 174"/><path d="M190 174 Q212 198 234 174"/></g>' +
      '</g>' +
      "<g class=\"ol-cover\"><g transform=\"\"><g class=\"ol-cover-l\"><path d=\"M 151 310 C 87 318 43 277 47 223 C 51 169 91 132 145 134 C 174 135 178 153 176 178 C 174 207 156 216 128 211 C 101 207 91 222 99 243 C 108 265 134 274 158 277 Z\" fill=\"#1b2835\" stroke=\"#91a6b9\" stroke-width=\"4\" stroke-linejoin=\"round\"/><g fill=\"#7890a5\" opacity=\".85\"><circle cx=\"105\" cy=\"290\" r=\"6\"/><circle cx=\"78\" cy=\"270\" r=\"6\"/><circle cx=\"64\" cy=\"240\" r=\"6\"/><circle cx=\"68\" cy=\"207\" r=\"5.5\"/><circle cx=\"87\" cy=\"178\" r=\"5\"/><circle cx=\"116\" cy=\"158\" r=\"4.5\"/></g></g></g><g transform=\"translate(360 0) scale(-1 1)\"><g class=\"ol-cover-l\"><path d=\"M 151 310 C 87 318 43 277 47 223 C 51 169 91 132 145 134 C 174 135 178 153 176 178 C 174 207 156 216 128 211 C 101 207 91 222 99 243 C 108 265 134 274 158 277 Z\" fill=\"#1b2835\" stroke=\"#91a6b9\" stroke-width=\"4\" stroke-linejoin=\"round\"/><g fill=\"#7890a5\" opacity=\".85\"><circle cx=\"105\" cy=\"290\" r=\"6\"/><circle cx=\"78\" cy=\"270\" r=\"6\"/><circle cx=\"64\" cy=\"240\" r=\"6\"/><circle cx=\"68\" cy=\"207\" r=\"5.5\"/><circle cx=\"87\" cy=\"178\" r=\"5\"/><circle cx=\"116\" cy=\"158\" r=\"4.5\"/></g></g></g></g>";
    head.appendChild(sc.face);

    sc.layer = el("div", "ol-layer ol-" + sc.name);
    sc.layer.setAttribute("aria-hidden", "true");
    // The actual head occludes tentacle roots. No animated clipping mask around the head.
    sc.under = el("div", "ol-layer ol-under");
    sc.under.setAttribute("aria-hidden", "true");
    sc.svg = svg("svg", { class: "ol-svg" });
    sc.arms = svg("g", {});
    sc.svg.appendChild(sc.arms);
    sc.under.appendChild(sc.svg);
    sc.held = el("div", "ol-held");
    sc.layer.appendChild(sc.held);
    sc.actions = svg("svg", { class: "ol-svg ol-actions" });
    sc.under.appendChild(sc.actions);
    sc.actionArm = makeArm();
    sc.actions.appendChild(sc.actionArm);
    sc.actionArm.style.display = "none";
    sc.z = el("div", "ol-zzz", "<span>Z</span><span>z</span><span>z</span>");
    sc.layer.appendChild(sc.z);
    sc.whale = el("div", "ol-whale",
      '<div class="ol-whale-bob"><svg viewBox="0 0 64 34" aria-hidden="true">' +
      '<path d="M43 19 C49 17 51 11 55 8 C55 14 58 14 62 10 C62 20 56 24 48 25 C43 25 43 23 43 19Z" fill="currentColor"/>' +
      '<path d="M4 19 C4 8 15 5 26 6 C39 7 45 13 48 20 C46 29 32 31 21 30 C10 29 4 26 4 19Z" fill="currentColor"/>' +
      '<path d="M6 22 C16 27 31 28 42 23 C36 31 14 32 6 22Z" fill="#e5edf2" opacity=".65"/>' +
      '<circle cx="14" cy="15" r="2" fill="#071018"/>' +
      '<path class="ol-tailfin" d="M25 21 Q32 20 34 26 Q27 27 25 21Z" fill="#071018" opacity=".25"/>' +
      '<path d="M22 4 Q23 0 27 1 M27 4 Q30 0 33 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '</svg></div>');
    sc.whale.hidden = true;
    sc.layer.appendChild(sc.whale);
    root.appendChild(sc.under);
    root.appendChild(sc.layer);
    if (window.IntersectionObserver) {
      sc.observer = new IntersectionObserver((entries) => { sc.visible = entries.some((e) => e.isIntersecting); }, { threshold: 0 });
      sc.observer.observe(sc.name === "octo" ? root.querySelector("#odArena") || root : root);
    }
    return true;
  }

  function syncHeld(sc) {
    const shown = pos.length > 4 ? pos.slice(0, 3) : pos;
    const overflow = pos.length > 4 ? pos.slice(3) : [];
    const items = shown.map((p) => ({ p, key: String(p.id != null ? p.id : p.market), more: false }));
    if (overflow.length) items.push({ p: { market: "+" + overflow.length, pnl_usd: overflow.reduce((a, p) => a + Number(p.pnl_usd || 0), 0) }, key: "overflow", more: true, rest: overflow });
    const sig = JSON.stringify(items.map((it) => [it.key, it.p.market, it.p.logo || ""]));
    if (sig !== sc.sig) {
      sc.sig = sig;
      sc.held.innerHTML = "";
      sc.arms.innerHTML = "";
      sc.items = items.map((it) => {
        const b = el("div", "ol-pos");
        b.dataset.market = String(it.p.market || "");
        b.innerHTML = '<div class="ol-pos-inner">' + (it.more ? '<b class="ol-more">' + esc(it.p.market) + '</b>' : coin(it.p)) +
          '<span class="ol-pos-label">' + esc(it.more ? "" : sym(it.p.market)) + '</span></div>';
        sc.held.appendChild(b);
        const arm = makeArm(); sc.arms.appendChild(arm);
        return Object.assign(it, { b, arm });
      });
    }
    if (sc.name === "shift") {
      const has = items.length ? "1" : "0";
      if (sc.rootEl.dataset.olHeld !== has) sc.rootEl.dataset.olHeld = has;
    }
    items.forEach((it, i) => {
      const p = it.p, v = Number(p.pnl_usd || 0), b = sc.items[i].b;
      const state = v > 0 ? "gain" : v < 0 ? "loss" : "flat";
      if (b.dataset.pnl !== state) b.dataset.pnl = state;
      const title = it.more ? it.rest.map((x) => String(x.market) + " " + money(Number(x.pnl_usd || 0))).join(", ") : String(p.market) + " " + String(p.side || "") + " " + money(v);
      if (b.title !== title) b.title = title;
    });
  }

  function geometry(sc) {
    const root = sc.rootEl, sr = root.getBoundingClientRect(), hr = sc.headEl.getBoundingClientRect();
    if (!sr.width || !sr.height || !hr.width) return null;
    const W = root.clientWidth || sr.width, H = root.clientHeight || sr.height;
    const sx = sr.width / (root.offsetWidth || W) || 1;
    const sy = sr.height / (root.offsetHeight || H) || sx;
    return { W, H, sr, sx, sy,
      x: (hr.left - sr.left) / sx - root.clientLeft,
      y: (hr.top - sr.top) / sy - root.clientTop,
      w: hr.width / sx, h: hr.height / sy,
      cx: (hr.left + hr.width / 2 - sr.left) / sx - root.clientLeft,
      cy: (hr.top + hr.height / 2 - sr.top) / sy - root.clientTop };
  }

  function clearEvent(sc) {
    if (sc.eventEl) sc.eventEl.remove();
    sc.eventEl = null; sc.event = null;
    if (sc.actionArm) sc.actionArm.style.display = "none";
  }
  function visible(sc) {
    return sc.rootEl && sc.rootEl.isConnected && sc.rootEl.getClientRects().length > 0;
  }
  function pickScene() {
    return scenes.find((sc) => visible(sc) && sc.visible) || null;
  }
  function startEvent(ev, sc, now) {
    for (const s of scenes) clearEvent(s);
    active = Object.assign({}, ev, { start: now, scene: sc.name });
    history.push({ type: ev.type, key: ev.key, scene: sc.name });
    if (history.length > 50) history.shift();
    const e = el("div", "ol-event ol-event-" + ev.type);
    if (ev.type === "stop") {
      e.innerHTML = '<div class="ol-ink"><svg viewBox="0 0 100 70"><path d="M18 48 C2 47 2 28 17 25 C17 10 36 5 45 17 C55 3 75 10 75 23 C94 21 100 43 84 49 C80 63 62 63 54 55 C42 68 24 63 18 48Z" fill="#111827" stroke="#8795ad" stroke-width="2.5"/><circle cx="91" cy="13" r="4" fill="#64748b"/><circle cx="9" cy="59" r="3.5" fill="#64748b"/></svg></div>';
    } else {
      e.innerHTML = '<div class="ol-event-coin">' + coin(ev.trade) + '</div>' +
        (ev.type === "tp1" ? '<svg class="ol-sparkle" viewBox="-30 -30 60 60"><path d="M0 -28 L4 -5 L18 -12 L8 0 L26 5 L6 8 L8 25 L0 12 L-12 24 L-7 7 L-27 3 L-9 -3 L-19 -19 L-4 -7Z" fill="#fde68a"/></svg>' : "");
    }
    sc.layer.appendChild(e);
    sc.eventEl = e; sc.event = active;
  }

  function applyMood(sc) {
    const expr = mood === "lock" ? "lock" : sleeping ? "sleep" : mood;
    const key = mood + "|" + expr;
    if (sc.rendered === key) return;
    sc.rendered = key;
    if (sc.headEl.dataset.olMood !== mood) sc.headEl.dataset.olMood = mood;
    if (sc.headEl.dataset.olExpr !== expr) sc.headEl.dataset.olExpr = expr;
  }

  let lastDraw = -1000;
  function draw(now) {
    lastDraw = now;
    raf = 0;
    if (!data || document.hidden) { schedule(); return; }
    const rm = reduced();
    for (const sc of scenes) {
      if (!mount(sc)) continue;
      applyMood(sc);
      if (!visible(sc)) {
        if (sc.eventEl) clearEvent(sc);
        continue;
      }
      syncHeld(sc);
      if (!sc.visible && !(whale && sc.name === "octo")) continue;
      const g = geometry(sc); if (!g) continue;
      const { W, H, cx, cy } = g;
      const size = Math.max(g.w, 1), small = W < 520;
      const scale = size / 88;
      attr(sc.svg, "viewBox", "0 0 " + W + " " + H);
      attr(sc.actions, "viewBox", "0 0 " + W + " " + H);
      const n = sc.items.length;
      const bs = sc.name === "octo" ? 32 : small ? 27 : 30;
      sc.items.forEach((it, i) => {
        const f = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
        const spread = sc.name === "octo" ? 91 : small ? 68 : 108;
        let x, y;
        if (n === 1) { x = cx + size * .88; y = cy + size * .55; }
        else {
          x = cx + f * spread;
          y = cy + size * (sc.name === "octo" ? .88 : .83) - Math.abs(f) * (sc.name === "octo" ? 28 : 17);
          if (n === 2) y = cy + size * .68;
        }
        // Keep each arm on the same side even when its tip sways across the center.
        const side = n === 1 ? 1 : f < -.01 ? -1 : f > .01 ? 1 : -1;
        it.baseX = x; it.baseY = y;
        const sec = now / 1000;
        const ph = it.phase != null ? it.phase : (it.phase = (Array.from(String(it.key)).reduce((a,c) => (a * 31 + c.charCodeAt(0)) % 997, 7) / 997) * Math.PI * 2 + i * 1.7);
        const amp = sc.name === "octo" ? 7.5 : small ? 5.5 : 8;
        const swayX = rm ? 0 : amp * (.76 * Math.sin(sec * 1.65 + ph) + .24 * Math.sin(sec * 2.73 + ph * 1.4));
        const swayY = rm ? 0 : amp * .72 * (.78 * Math.sin(sec * 1.65 + ph + .85) + .22 * Math.cos(sec * 2.37 + ph));
        const curl = rm ? 0 : Math.sin(sec * 1.65 + ph - .65);
        x = clamp(x + swayX, bs / 2 + 12, W - bs / 2 - 12);
        y = clamp(y + swayY, bs / 2 + 4, H - bs / 2 - (sc.name === "shift" ? 29 : 10));
        it.x = x; it.y = y;
        setStyle(it.b, "width", bs + "px");
        setStyle(it.b, "height", bs + "px");
        setStyle(it.b, "transform", "translate3d(" + (x-bs/2).toFixed(2) + "px," + (y-bs/2).toFixed(2) + "px,0) rotate(" + (curl*3.5).toFixed(2) + "deg)");
        const x0 = cx + side * size * (.16 + .07 * Math.abs(f)), y0 = cy + size * .28;
        const endX = x + side * bs * (.30 + .08 * curl);
        const endY = y + bs * (.36 - .04 * curl);
        it.arm.draw(x0, y0,
          lerp(x0, x, .25) + side * (5 + 5 * curl), Math.max(y0, y) + (25 + 5 * curl) * Math.min(1.3, scale),
          x - side * (20 - 6 * curl), y + bs * (.85 + .10 * curl),
          endX, endY, 11 * clamp(scale, .85, 1.35),
          rm ? null : { sec, ph, amp: sc.name === "octo" ? 4 : small ? 2.8 : 4.2 });
      });

      setStyle(sc.z, "display", sleeping && mood !== "lock" ? "block" : "none");
      if (sleeping) {
        const zx = clamp(cx + size * .43, 3, W - 43);
        setStyle(sc.z, "transform", "translate3d(" + zx.toFixed(1) + "px," + Math.max(1, g.y + 3).toFixed(1) + "px,0)");
      }

      if (sc.name === "shift") { sc.geometry = g; avoidReadout(sc, g); }
      if (sc.eventEl && sc.event) {
        const ev = sc.event, t = (now - ev.start) / DURATION;
        if (t >= 1) clearEvent(sc);
        else {
          const u = rm ? .5 : t;
          let side = cx < W / 2 ? 1 : -1;
          let target = null;
          if (sc.name === "shift") {
            const hot = Array.from(sc.rootEl.querySelectorAll(".kb-hotb")).find((b) => b.dataset.hot === ev.trade.market);
            if (hot) {
              const b = hot.getBoundingClientRect();
              const bx = (b.left - g.sr.left) / g.sx, by = (b.top - g.sr.top) / g.sy;
              side = bx + b.width / g.sx / 2 < cx ? -1 : 1;
              target = { x: side < 0 ? bx + b.width / g.sx + 13 : bx - 13, y: by + b.height / g.sy / 2 };
            }
          }
          const held = sc.items.find((it) => it.p.market === ev.trade.market);
          if (!target && held && ev.type === "entry") {
            side = held.x < cx ? -1 : 1;
            target = { x: held.x, y: held.y };
          }
          let x = cx + side * size * (small ? .95 : 1.35);
          let y = cy + (sc.name === "octo" ? -size * .15 : size * .12);
          if (target && ev.type === "entry") { x = target.x; y = target.y; }

          const x0 = cx + side * size * .30, y0 = cy + size * .25;
          if (ev.type === "entry") {
            const reach = u < .38 ? ease(u / .38) : u < .55 ? 1 : 1 - .38 * ease((u - .55) / .30);
            x = lerp(x0 + side * 8, x, reach);
            y = lerp(y0 + 12, y, reach);
          } else if (ev.type === "tp1") {
            const lift = ease(u / .35);
            x = cx + side * size * .86;
            y = lerp(cy + size * .48, cy - size * .30, lift);
          } else {
            x = cx + side * size * .82;
            y = cy + size * .27;
          }
          x = clamp(x, 25, W - 25);
          y = clamp(y, 20, H - 25);
          const opacity = rm ? 1 : u < .08 ? u / .08 : u > .85 ? Math.max(0, (1-u) / .15) : 1;
          setStyle(sc.eventEl, "opacity", opacity.toFixed(2));
          setStyle(sc.eventEl, "transform", "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)");
          if (ev.type === "stop") {
            sc.actionArm.style.display = "none";
          } else {
            sc.actionArm.style.display = "";
            attr(sc.actionArm, "opacity", opacity.toFixed(2));
            const curl = ev.type === "entry" && u > .38 ? 13 : 7;
            sc.actionArm.draw(x0, y0,
              lerp(x0, x, .35), Math.max(y0, y) + 35,
              x - side * 30, y + 24 + curl,
              x - side * (ev.type === "tp1" ? 2 : 8), y + (ev.type === "tp1" ? 17 : 10),
              13 * clamp(scale, .85, 1.35));
          }
        }
      }
      drawWhale(sc, g, now, rm);
    }

    if (active && now - active.start >= DURATION) active = null;
    if (active) {
      const sc = scenes.find((s) => s.name === active.scene);
      if (sc && !sc.eventEl) active = null;
    }
    queue = queue.filter((e) => now - e.queued < 15000);
    if (!active && queue.length) {
      const sc = pickScene();
      if (sc) startEvent(queue.shift(), sc, now);
    }
    schedule();
  }

  function schedule() {
    if (!raf && data && !document.hidden) raf = requestAnimationFrame(loop);
  }
  function loop(now) {
    const age = performance.now() - lastDraw;
    if (age < (reduced() && !active ? 200 : 12)) {
      raf = requestAnimationFrame(loop);
      return;
    }
    draw(performance.now());
  }
  function sync() {
    if (!data || document.hidden) return;
    const now = performance.now();
    if (now - lastDraw < (reduced() && !active ? 180 : 10)) return;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    draw(now);
  }

  function avoidReadout(sc, g) {
    const ro = sc.rootEl.querySelector("#kb-readout");
    if (!ro || !ro.classList.contains("show") || !sc.items.length) return;
    const rw = ro.offsetWidth, rh = ro.offsetHeight;
    if (!rw || !rh) return;
    const left = parseFloat(ro.style.left) || 0, top = parseFloat(ro.style.top) || 0;
    if (ro.dataset.olLeft !== ro.style.left || ro.dataset.olTop !== ro.style.top) {
      ro._olOrigin = { left, top };
    }
    const origin = ro._olOrigin || { left, top };
    const obstacles = sc.items.map(it => ({x:(it.baseX ?? it.x)-24,y:(it.baseY ?? it.y)-20,w:48,h:52}));
    obstacles.push({x:g.x+8,y:g.y+5,w:g.w-16,h:g.h-10});
    const overlap = (a,b) => Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    const candidates = [origin];
    const xs = [origin.left, (g.W-rw)/2, Math.min(g.W-rw-8, Math.max(8,g.cx-rw/2))];
    const bottomHeld = Math.max(...sc.items.map(it => (it.baseY ?? it.y) + 14)) + 20;
    const topHeld = Math.min(...sc.items.map(it => (it.baseY ?? it.y) - 14));
    const ys = [bottomHeld, bottomHeld+3, topHeld-rh-4, g.H-rh-5, g.H-rh-30, 6, origin.top];
    for (const y of ys) for (const x of xs) candidates.push({left:clamp(x,4,Math.max(4,g.W-rw-4)),top:clamp(y,2,Math.max(2,g.H-rh-2))});
    const hot = Array.from(sc.rootEl.querySelectorAll(".kb-hotb")).map(e => ({x:e.offsetLeft,y:e.offsetTop,w:e.offsetWidth,h:e.offsetHeight}));
    let best=null, bestScore=Infinity;
    for (const c of candidates) {
      const box={x:c.left,y:c.top,w:rw,h:rh};
      let score=obstacles.reduce((a,o)=>a+overlap(box,o)*3,0)+hot.reduce((a,o)=>a+overlap(box,o)*2,0);
      score += (Math.abs(c.left-origin.left)+Math.abs(c.top-origin.top))*1.5;
      if(score<bestScore){bestScore=score;best=c;}
    }
    const now = performance.now();
    if (ro._olBest && now - ro._olAt < 450) {
      best = ro._olBest;
    } else {
      if (ro._olBest) {
        const c = ro._olBest, box = {x:c.left,y:c.top,w:rw,h:rh};
        const score = obstacles.reduce((a,o)=>a+overlap(box,o)*3,0)+hot.reduce((a,o)=>a+overlap(box,o)*2,0)
          + (Math.abs(c.left-origin.left)+Math.abs(c.top-origin.top))*1.5;
        if (c.left+rw <= g.W && c.top+rh <= g.H && score <= bestScore + 180) best = c;
      }
      ro._olBest = best; ro._olAt = now;
    }
    if(best){
      ro.style.left=Math.round(best.left)+"px";
      ro.style.top=Math.round(best.top)+"px";
      ro.dataset.olLeft=ro.style.left;ro.dataset.olTop=ro.style.top;
    }
  }

  function drawWhale(sc, g, now, rm) {
    if (whale && now - whale.start > 8500) whale = null;
    if (!whale) { if (!sc.whale.hidden) sc.whale.hidden = true; return; }
    if (sc.whale.hidden) sc.whale.hidden = false;
    if (sc.whale.dataset.mood !== whaleMood) sc.whale.dataset.mood = whaleMood;
    const t = clamp((now - whale.start) / 8500, 0, 1);
    const ww = sc.name === "shift" && g.W < 520 ? 44 : 56;
    setStyle(sc.whale, "width", ww + "px");
    setStyle(sc.whale, "height", (ww * 34 / 64).toFixed(1) + "px");
    const x = rm ? g.W * .5 - ww / 2 : lerp(g.W, -ww, t);
    // Follow the lower edge, below the octopus head wherever possible.
    let y = g.H - ww * 34 / 64 - 2;
    if (sc.name === "octo") {
      const arena = sc.rootEl.querySelector("#odArena");
      if (arena) {
        const a = arena.getBoundingClientRect();
        y = (a.bottom - g.sr.top) / g.sy - ww * 34 / 64 - 2;
        const ax = (a.left - g.sr.left) / g.sx, aw = a.width / g.sx;
        const ox = rm ? ax + aw * .08 : lerp(ax + aw, ax - ww, t);
        placeWhale(sc, g, ox, y, ww, t, rm);
        return;
      }
    }
    if (sc.name === "shift" && g.W < 520) {
      const from = g.W * .72 - ww / 2, to = g.W * .28 - ww / 2;
      const xm = rm ? g.W * .5 - ww / 2 : lerp(from, to, t);
      placeWhale(sc, g, xm, y, ww, t, rm);
      return;
    }
    placeWhale(sc, g, x, y, ww, t, rm);
  }
  function placeWhale(sc, g, x, y, ww, t, rm) {
    const wh = ww * 34 / 64;
    const overlap = x < g.x + g.w && x + ww > g.x && y < g.y + g.h && y + wh > g.y;
    const fade = rm ? 1 : Math.min(1, t / .06, (1-t) / .06);
    setStyle(sc.whale, "transform", "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)");
    setStyle(sc.whale, "opacity", overlap ? "0" : String(Math.max(0, fade).toFixed(2)));
  }
  function showWhale() {
    if (!data || document.hidden) return false;
    let sc = pickScene();
    if (!sc) {
      // Intersection observers can lag after mobile scrolling or returning from the background.
      sc = scenes.find(s => {
        if (!visible(s)) return false;
        const target = s.name === "octo" ? s.rootEl.querySelector("#odArena") || s.rootEl : s.rootEl;
        const r = target.getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
      });
    }
    if (!sc) return false;
    whale = { start: performance.now(), scene: sc.name };
    schedule();
    return true;
  }
  function nextWhale(delay) {
    clearTimeout(whaleTimer);
    whaleTimer = setTimeout(() => {
      if (!showWhale()) { nextWhale(2000); return; }
      nextWhale(60000 + Math.random() * 30000);
    }, delay);
  }

  function update(d, positions, renderCoin, mode) {
    if (!d) return;
    mode = String(mode || d.__modeView || d.mode || "PAPER").toUpperCase();
    const now = performance.now();
    const switched = currentMode !== null && currentMode !== mode;
    if (switched) {
      queue = []; active = null; wakeUntil = 0;
      scenes.forEach(clearEvent);
    }
    currentMode = mode; data = d; coinFn = renderCoin || coinFn;
    pos = arr(positions).filter((p) => p && !p.virtual && !p.shadow &&
      (!p.mode || String(p.mode).toUpperCase() === mode) &&
      (!p.status || p.status === "open"));
    const trades = arr(d.trades).filter(Boolean);
    const initial = !baselines.has(mode);
    const fresh = [];
    for (const t of trades) {
      const key = tradeKey(t, mode);
      if (seen.has(key)) continue;
      seen.add(key);
      const type = classify(t);
      if (!initial && !switched && type) fresh.push({ type, key, trade: t, queued: now });
    }
    baselines.set(mode, true);
    fresh.sort((a, b) => Number(a.trade.ts || 0) - Number(b.trade.ts || 0));
    queue.push(...fresh.slice(-4));

    const sigs = arr(d.signals).filter((s) => s && s.agent === "trend");
    let known = signalSeen.get(mode);
    if (!known) { known = new Set(); signalSeen.set(mode, known); }
    for (const s of sigs) {
      const key = sigKey(s, mode);
      if (!known.has(key)) {
        known.add(key);
        if (!initial && !switched && Date.now()/1000 - Number(s.ts || 0) < TWO_H) {
          // Wake immediately; a HIP-3-only signal during a weekend lock wakes it briefly.
          wakeUntil = Date.now()/1000 + 60;
        }
      }
    }
    refreshMood();
    for (const sc of scenes) {
      if (mount(sc)) { applyMood(sc); syncHeld(sc); }
    }
    if (!whaleTimer) nextWhale(12000);
    schedule();
  }

  setInterval(() => { if (data && !document.hidden) { refreshMood(); schedule(); } }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { refreshMood(); schedule(); }
    else if (raf) { cancelAnimationFrame(raf); raf = 0; }
  });
  // Clicking a tab mounts or reveals a scene during the normal render.
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("#sbtabs")) setTimeout(schedule, 0);
  });
  window.OctoLife = {
    update,
    sync,
    placeReadout: () => {
      const sc = scenes[0];
      if (sc.geometry && sc.items && sc.rootEl && sc.rootEl.isConnected) avoidReadout(sc, sc.geometry);
    },
    status: () => ({ mood, sleeping, whale: whaleMood, whaleVisible: !!whale, held: pos.map((p) => p.market),
      active: active && active.type, queued: queue.length, history: history.slice() })
  };
})();
