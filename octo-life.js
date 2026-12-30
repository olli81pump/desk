/* GB-202 v139: octopus moods and activity animations, driven only by published state. */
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
  function stamp(v) {
    const t = Number(v) || 0;
    return t > 1e12 ? t / 1000 : t;
  }
  const scannerActivity = new Map();

  function observeScanner(now) {
    if (!data) return;
    const d = data;
    let a = scannerActivity.get(currentMode);
    if (!a) { a = { last: 0, crypto: 0 }; scannerActivity.set(currentMode, a); }
    const mark = (obj, t) => {
      t = stamp(t);
      // Ignore stale published scans and routine heartbeats.
      if (!t || now - t > 600 || t > now + 60) return;
      t = Math.min(t, now);
      a.last = Math.max(a.last, t);
      if (isCrypto(obj, d)) a.crypto = Math.max(a.crypto, t);
    };
    const meaningful = (reason) => {
      const why = String(reason || "").replace(/^[^:]+:\s*/, "");
      if (/not routed|wochenende|weekend|geschlossen|\bclosed\b/i.test(why)) return false;
      return /^(candidate|vol\b|volume|RSI|OI\b|signal|squeeze)/i.test(why);
    };
    const scan = d.hl_scan || {};
    for (const c of arr(scan.coins)) {
      if (!c) continue;
      if (c.firing || c.squeeze_now || meaningful(c.trend_reason)) mark(c, c.last_check || scan.ts || d.ts);
    }
    for (const c of arr(d.agent_checks)) {
      if (!c) continue;
      const verdict = String(c.verdict || "").toLowerCase();
      if (["yes", "ok", "candidate", "signal", "entry", "pass", "open"].includes(verdict) || meaningful(c.reason))
        mark(c, c.ts);
    }
  }

  function recentActivity(now) {
    const d = data || {};
    const all = arr(d.signals).concat(arr(d.trades)).filter(Boolean);
    let last = 0, crypto = 0;
    const add = (obj, v) => {
      const t = stamp(v);
      if (!t || t > now + 60) return;
      if (t > last) last = t;
      if (isCrypto(obj, d) && t > crypto) crypto = t;
    };
    for (const x of all) add(x, x.ts);
    for (const x of arr(d.closed_list)) if (x) add(x, x.closed_at);
    const a = scannerActivity.get(currentMode);
    if (a) { last = Math.max(last, a.last); crypto = Math.max(crypto, a.crypto); }
    return { last, crypto };
  }

  function sleepState(now) {
    if (!data) return false;
    // Managing open positions always keeps the octopus awake.
    if (pos.length) return false;
    observeScanner(now);
    const { last, crypto } = recentActivity(now);
    if (now < wakeUntil) return false;
    if (!last || now - last >= TWO_H) return true;
    if (weekendLocked(data, now) && (!crypto || now - crypto >= TWO_H)) return true;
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

  const rand = (a, b) => a + Math.random() * (b - a);
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
  const HOLD_MAP = {
    shift: [[], [6], [2, 5], [1, 3, 6], [1, 3, 4, 6]],
    octo: [[], [7], [4, 7], [4, 6, 7], [2, 4, 6, 7]]
  };
  const STILL = { reach: 1, sway: 0, curl: .25, wave: 0, ph: 0 };

  function channel(now, initial, kind, i) {
    return { kind, from: initial, to: initial, value: initial, start: now,
      duration: rand(180, 700) + i * rand(60, 150), pause: 0, initial: true };
  }
  function choose(c) {
    if (c.kind === "sway") {
      if (Math.abs(c.to) > .25 && Math.random() < .72)
        return -Math.sign(c.to) * rand(.35, 1);
      return rand(-.85, .85);
    }
    let mode;
    const r = Math.random();
    if (c.to < .78) mode = r < .76 ? "long" : "mid";
    else if (c.to > 1.12) mode = r < .76 ? "short" : "mid";
    else mode = r < .46 ? "short" : r < .92 ? "long" : "mid";
    if (mode === "short") return rand(.54, .72);
    if (mode === "long") return rand(1.18, 1.38);
    return rand(.86, 1.05);
  }
  function stepChannel(c, now) {
    if (now >= c.start + c.duration + c.pause) {
      c.from = c.to;
      c.to = choose(c);
      c.start = now;
      c.duration = rand(1300, 3600);
      c.pause = Math.random() < .7 ? rand(120, 1000) : 0;
      c.initial = false;
    }
    c.value = lerp(c.from, c.to, smooth((now - c.start) / c.duration));
    return c.value;
  }
  function motion(sc, i, now) {
    if (reduced()) return STILL;
    if (!sc.motions) sc.motions = [];
    let m = sc.motions[i];
    if (!m) {
      m = { reach: 1, sway: 0, curl: .25, wave: 0, ph: rand(0, Math.PI * 2),
        speed: rand(.65, 1.35) };
      m.r = channel(now, 1, "reach", i);
      m.s = channel(now, 0, "sway", i);
      sc.motions[i] = m;
    }
    m.reach = stepChannel(m.r, now);
    m.sway = stepChannel(m.s, now);
    m.curl = clamp((1.08 - m.reach) / .5, 0, 1);
    m.wave = now / 1000 * m.speed;
    return m;
  }

  function heldMap(sc) {
    const count = Math.min(4, pos.length);
    return HOLD_MAP[sc.name][count];
  }
  function plan(sc, activeArm) {
    const hidden = Array(8).fill(false);
    if (!data) return hidden;
    const held = heldMap(sc);
    held.forEach((i) => { hidden[i] = true; });
    const borrow = (preferred) => {
      const free = preferred.concat([0, 1, 2, 3, 4, 5, 6, 7])
        .filter((i) => !hidden[i]);
      const pick = free.find((i) => i !== activeArm);
      const k = pick != null ? pick : free[0];
      if (k != null) hidden[k] = true;
      return k;
    };
    if (sc.event && sc.eventEl && sc.event.type !== "stop") {
      if (sc.eventBorrow == null || hidden[sc.eventBorrow] || sc.eventBorrowOwner !== sc.event) {
        sc.eventBorrow = borrow(sc.name === "shift" ? [7, 0, 5, 2] : [3, 2, 0, 5]);
        sc.eventBorrowOwner = sc.event;
      } else hidden[sc.eventBorrow] = true;
    }
    if (mood === "lock") {
      borrow([2, 3, 1]);
      borrow([5, 4, 6, 7]);
    }
    return hidden;
  }

  // Eight arms fan out from the lower half of the head, four on each side normally.
  function heldBase(sc, g, n, i) {
    const size = Math.max(g.w, 1), small = g.W < 520;
    const f = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const spread = sc.name === "octo" ? 96 : small ? 82 : 128;
    if (n === 1) return [g.cx + size * .88, g.cy + size * .55];
    if (n === 4) {
      const wide = sc.name === "octo" ? 125 : small ? 125 : 175;
      const inner = Math.abs(f) < .5;
      return [g.cx + f * wide, g.cy + size * (inner ? 1.02 : .65)];
    }
    return [g.cx + f * spread,
      g.cy + size * (sc.name === "octo" ? .88 : .83) - Math.abs(f) * (sc.name === "octo" ? 28 : 17)];
  }

  function armAngles(sc, g) {
    const held = sc.spatial ? HOLD_MAP.shift[Math.min(4, pos.length)] : heldMap(sc), n = held.length;
    const angles = Array(8).fill(0);
    if (!n) {
      for (let i = 0; i < 8; i++) angles[i] = 194 - i * (208 / 7);
      return angles;
    }
    const fixed = held.map((idx, j) => {
      const b = heldBase(sc, g || { w: 88, W: 390, cx: 0, cy: 0 }, n, j);
      const cx = g ? g.cx : 0, cy = g ? g.cy : 0;
      return { idx, angle: Math.atan2(b[1] - cy, b[0] - cx) * 180 / Math.PI };
    });
    for (let k = -1; k < n; k++) {
      const left = k < 0 ? { idx: -1, angle: 204 } : fixed[k];
      const right = k === n - 1 ? { idx: 8, angle: -24 } : fixed[k + 1];
      const count = right.idx - left.idx - 1;
      for (let j = 1; j <= count; j++) {
        angles[left.idx + j] = lerp(left.angle, right.angle, j / (count + 1));
      }
    }
    fixed.forEach((x) => { angles[x.idx] = x.angle; });
    return angles;
  }

  let slip = null, nextSlip = 0, lastSlipKey = null;
  const slipStats = { started: 0, caught: 0, completed: 0 };
  const SLIP_DURATION = 5400;
  function scheduleSlip(now) { nextSlip = now + rand(30000, 60000); }

  function slipOffsets(sc, it, g, x, y, now, rm) {
    if (!slip || slip.sc !== sc || slip.key !== it.key) return null;
    if (rm) { slip = null; scheduleSlip(now); return null; }
    const t = now - slip.start;
    if (t >= SLIP_DURATION) {
      slipStats.completed++;
      slip = null;
      return null;
    }
    if (slip.dx == null) {
      const dist = sc.name === "octo" ? 48 : g.W < 520 ? 34 : 46;
      const radial = Math.atan2(y - g.cy, x - g.cx);
      const candidates = [];
      for (const off of [0, -.35, .35, -.7, .7, -1.05, 1.05, -1.4, 1.4]) {
        candidates.push([Math.cos(radial + off), Math.sin(radial + off)]);
      }
      let best = null;
      for (let k = 0; k < candidates.length; k++) {
        const v = candidates[k];
        const dx = v[0] * dist, dy = v[1] * dist;
        const ex = x + dx, ey = y + dy;
        let score = k * 2;
        if (ex < 28 || ex > g.W - 28) score += 100;
        if (ey < 25 || ey > g.H - 36) score += 100;
        if (Math.hypot(ex - g.cx, ey - g.cy) < g.w * .5 + 32) score += 100;
        if (sc.name === "shift") {
          const ro = sc.rootEl.querySelector("#kb-readout");
          if (ro && ro.classList.contains("show")) {
            const rl = ro.offsetLeft, rt = ro.offsetTop;
            if (ex + 20 > rl && ex - 20 < rl + ro.offsetWidth && ey + 30 > rt && ey - 20 < rt + ro.offsetHeight) score += 150;
          }
        }
        for (const other of sc.items) {
          if (other !== it && other.x != null) {
            for (const u of [.5, 1]) {
              const distance = Math.hypot(x + dx * u - other.x, y + dy * u - other.y);
              if (distance < 48) score += (48 - distance) * 5;
            }
          }
        }
        if (!best || score < best.score) best = { dx, dy, score };
      }
      slip.dx = best.dx; slip.dy = best.dy;
    }
    let coinK, armK;
    if (t < 2200) {
      coinK = smooth(t / 2200);
      armK = -.12 * smooth(t / 2200);
      slip.phase = "drift";
    } else if (t < 3500) {
      const u = smooth((t - 2200) / 1300);
      coinK = 1 + .06 * u;
      armK = lerp(-.12, coinK, u);
      slip.phase = "reach";
    } else {
      if (!slip.caught) { slip.caught = true; slipStats.caught++; }
      const u = smooth((t - 3700) / 1700);
      coinK = armK = 1.06 * (1 - u);
      slip.phase = "return";
    }
    const separation = Math.max(0, coinK - armK);
    return { coinX: slip.dx * coinK, coinY: slip.dy * coinK,
      armX: slip.dx * armK, armY: slip.dy * armK,
      tilt: Math.sign(slip.dx || 1) * 8 * Math.sin(Math.PI * clamp(t / SLIP_DURATION, 0, 1)),
      separation, phase: slip.phase };
  }

  function updateSlip(now, rm) {
    if (!nextSlip) scheduleSlip(now);
    if (slip) {
      const sc = slip.sc;
      if (rm || !visible(sc) || !sc.visible || !sc.items || !sc.items.some((it) => it.key === slip.key)) {
        slip = null;
        if (nextSlip < now) scheduleSlip(now);
      } else if (now - slip.start >= SLIP_DURATION) {
        slipStats.completed++;
        slip = null;
      }
    }
    if (now < nextSlip || slip) return;
    if (rm || active || sleeping || mood === "lock") { nextSlip = now + 3000; return; }
    const candidates = [];
    for (const sc of scenes) {
      if (!visible(sc) || !sc.visible || !sc.items) continue;
      for (const it of sc.items) if (it.x != null) candidates.push({ sc, key: it.key });
    }
    if (!candidates.length) { scheduleSlip(now); return; }
    const varied = candidates.length > 1 ? candidates.filter((c) => c.sc.name + ":" + c.key !== lastSlipKey) : candidates;
    const chosen = (varied.length ? varied : candidates)[Math.floor(Math.random() * (varied.length || candidates.length))];
    slip = { sc: chosen.sc, key: chosen.key, start: now, phase: "drift" };
    lastSlipKey = chosen.sc.name + ":" + chosen.key;
    slipStats.started++;
    scheduleSlip(now);
  }

  let nextBlink = 0, blinkStart = -1, doubleBlink = false;
  function blink(sc, now, rm) {
    if (!nextBlink) nextBlink = now + rand(1200, 2200);
    if (blinkStart < 0 && now >= nextBlink) {
      blinkStart = now;
      if (!doubleBlink) doubleBlink = Math.random() < .16;
    }
    let lid = 1;
    if (blinkStart >= 0) {
      const u = (now - blinkStart) / 190;
      if (u >= 1) {
        blinkStart = -1;
        nextBlink = now + (doubleBlink ? 150 : rand(2600, 5500));
        if (doubleBlink) doubleBlink = false;
      } else lid = 1 - .92 * Math.sin(Math.PI * u);
    }
    if (rm) lid = 1;
    if (!sc.blinkEls || sc.blinkFace !== sc.face) {
      sc.blinkFace = sc.face;
      sc.blinkEls = Array.from(sc.face.querySelectorAll(".ol-blink"));
      const original = sc.headEl.querySelector(".kb-eyes, .od-eyes");
      if (original) {
        let group = original.querySelector(".ol-base-blink");
        if (!group) {
          group = svg("g", { class: "ol-base-blink" });
          for (const child of Array.from(original.children)) {
            if (child.tagName.toLowerCase() !== "defs") group.appendChild(child);
          }
          original.appendChild(group);
        }
        sc.blinkEls.push(group);
      }
    }
    const cy = 178;
    const tr = lid === 1 ? "" : "translate(0 " + (cy * (1 - lid)).toFixed(3) + ") scale(1 " + lid.toFixed(3) + ")";
    for (const e of sc.blinkEls) attr(e, "transform", tr);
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
        '<g class="ol-happy"><g class="ol-blink"><path d="M132 174 Q132 139 148 139 Q164 139 164 174 Q164 194 148 194 Q132 194 132 174Z" fill="#0b0e14"/><path d="M196 174 Q196 139 212 139 Q228 139 228 174 Q228 194 212 194 Q196 194 196 174Z" fill="#0b0e14"/><circle cx="153" cy="155" r="5.5" fill="#fff"/><circle cx="217" cy="155" r="5.5" fill="#fff"/></g></g>' +
        '<g class="ol-worried"><g class="ol-blink"><ellipse cx="148" cy="184" rx="15" ry="23" fill="#0b0e14"/><ellipse cx="212" cy="184" rx="15" ry="23" fill="#0b0e14"/></g>' +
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
    updateSlip(now, rm);
    for (const sc of scenes) {
      if (!mount(sc)) continue;
      applyMood(sc);
      blink(sc, now, rm);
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
      const mapping = heldMap(sc);
      sc.items.forEach((it, i) => {
        const f = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
        const base = heldBase(sc, g, n, i);
        let x = base[0], y = base[1];
        const side = n === 1 ? 1 : f < -.01 ? -1 : f > .01 ? 1 : -1;
        it.baseX = x; it.baseY = y;
        const armIndex = mapping[i];
        const m = motion(sc, armIndex, now);
        const ph = m.ph;
        const sec = rm ? 0 : m.wave;
        const swayAmp = sc.name === "octo" ? 17 : small ? 10 : 15;
        const vx = (x - cx) * m.reach, vy = (y - cy) * m.reach;
        x = cx + vx + m.sway * swayAmp;
        y = cy + vy + m.sway * swayAmp * (f === 0 ? .15 : -.28 * side);
        // A retracted coin stays just outside the head, with a visible piece of arm.
        const minD = size * .5 + bs * .72;
        const dd = Math.hypot(x - cx, y - cy) || 1;
        if (dd < minD) {
          x = cx + (x - cx) / dd * minD;
          y = cy + (y - cy) / dd * minD;
        }
        x = clamp(x, bs / 2 + 12, W - bs / 2 - 12);
        y = clamp(y, bs / 2 + 4, H - bs / 2 - (sc.name === "shift" ? 29 : 10));
        const sl = slipOffsets(sc, it, g, x, y, now, rm);
        const coinX = sl ? clamp(x + sl.coinX, bs / 2 + 4, W - bs / 2 - 4) : x;
        const coinY = sl ? clamp(y + sl.coinY, bs / 2 + 3, H - bs / 2 - 15) : y;
        const armX = sl ? clamp(x + sl.armX, bs / 2 + 4, W - bs / 2 - 4) : x;
        const armY = sl ? clamp(y + sl.armY, bs / 2 + 3, H - bs / 2 - 15) : y;
        it.x = coinX; it.y = coinY;
        it.tipX = armX; it.tipY = armY;
        const loose = !!(sl && sl.separation > .12);
        if (it.b.classList.contains("ol-slipped") !== loose) it.b.classList.toggle("ol-slipped", loose);
        setStyle(it.b, "width", bs + "px");
        setStyle(it.b, "height", bs + "px");
        const tilt = m.sway * 4 + (sl ? sl.tilt : 0);
        setStyle(it.b, "transform", "translate3d(" + (coinX-bs/2).toFixed(2) + "px," + (coinY-bs/2).toFixed(2) + "px,0) rotate(" + tilt.toFixed(2) + "deg)");
        const rootAngle = Math.atan2(base[1] - cy, base[0] - cx);
        const x0 = cx + Math.cos(rootAngle) * size * .30;
        const y0 = cy + Math.sin(rootAngle) * size * .30;
        const curl = m.curl;
        const endX = armX + side * bs * (.30 + .08 * curl);
        const endY = armY + bs * (.36 - .04 * curl);
        attr(it.arm, "data-arm", armIndex);
        it.arm.draw(x0, y0,
          lerp(x0, armX, .27) + side * (5 + 15 * curl) - m.sway * 3,
          lerp(y0, armY, .48) + (15 + 15 * curl) * Math.min(1.3, scale),
          armX - side * (22 - 4 * curl), armY + bs * (.65 + .40 * curl),
          endX, endY, 13 * clamp(scale, .85, 1.35),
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
    const obstacles = sc.items.map(it => ({x:(it.baseX ?? it.x)-32,y:(it.baseY ?? it.y)-20,w:64,h:60}));
    for (const it of sc.items) if (it.x != null) obstacles.push({x:it.x-20,y:it.y-16,w:40,h:44});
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
      queue = []; active = null; wakeUntil = 0; slip = null;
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
    ready: () => !!data,
    armPlan: (name, activeArm) => {
      const sc = scenes.find((q) => q.name === name);
      return plan(sc, activeArm);
    },
    armMotion: (name, i) => motion(scenes.find((q) => q.name === name), i, performance.now()),
    armAngles: (name, cx, cy, size, W) => {
      const sc = scenes.find((q) => q.name === name);
      if (name !== "octo") return armAngles(sc, { cx, cy, w: size, W });
      const g = { cx, cy, w: size, W };
      const proxy = { name: "octo", spatial: true };
      const spatial = armAngles(proxy, g);
      const shiftHeld = HOLD_MAP.shift[Math.min(4, pos.length)];
      const octoHeld = heldMap(sc);
      const result = Array(8);
      const freeOcto = [2, 0, 4, 6, 7, 1, 3, 5].filter((i) => !octoHeld.includes(i));
      let fi = 0;
      spatial.forEach((angle, k) => {
        const h = shiftHeld.indexOf(k);
        const id = h >= 0 ? octoHeld[h] : freeOcto[fi++];
        result[id] = angle;
      });
      return result;
    },
    freeArms: (name) => {
      const sc = scenes.find((q) => q.name === name);
      const held = data ? heldMap(sc) : [];
      return [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !held.includes(i));
    },
    placeReadout: () => {
      const sc = scenes[0];
      if (sc.geometry && sc.items && sc.rootEl && sc.rootEl.isConnected) avoidReadout(sc, sc.geometry);
    },
    status: () => ({ mood, sleeping, whale: whaleMood, whaleVisible: !!whale, held: pos.map((p) => p.market),
      active: active && active.type, queued: queue.length, history: history.slice(),
      slip: slip ? { scene: slip.sc.name, key: slip.key, phase: slip.phase } : null,
      slipStats: Object.assign({}, slipStats), slipIn: Math.max(0, nextSlip - performance.now()),
      arms: Object.fromEntries(scenes.map((sc) => [sc.name, { held: data ? heldMap(sc).slice() : [], replaced: plan(sc, -1) }])) })
  };
})();
