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
    const count = Math.min(3, pos.length);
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
    const held = sc.spatial ? HOLD_MAP.shift[Math.min(3, pos.length)] : heldMap(sc), n = held.length;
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
      if(pos.length>3)continue;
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
    if (sc.whaleLayer) sc.whaleLayer.remove();
    if (sc.spray) { sc.spray.remove(); sc.spray = null; }
    if (sc.reach) { if (sc.reach.overlay) sc.reach.overlay.remove(); sc.reach = null; }
    if (sc.swim) sc.swim.surface = null;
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
    const wid = "ol-wh-" + sc.name;
    sc.whale = el("div", "ol-whale",
      '<div class="ol-whale-bob"><svg viewBox="0 0 160 100" aria-hidden="true">' +
      '<defs><radialGradient id="' + wid + '-body" cx="32%" cy="22%" r="85%">' +
      '<stop offset="0" class="wh-light"/><stop offset=".42" class="wh-mid"/><stop offset="1" class="wh-dark"/></radialGradient>' +
      '<linearGradient id="' + wid + '-belly" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f4e8"/><stop offset="1" stop-color="#aebfc0"/></linearGradient>' +
      '<linearGradient id="' + wid + '-fin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="wh-mid"/><stop offset="1" class="wh-dark"/></linearGradient></defs>' +
      '<g class="wh-bubbles" fill="none" stroke="#bae6fd" stroke-width="1.2"><circle r="2"/><circle r="1.5"/><circle r="2.5"/><circle r="1.3"/></g>' +
      '<g class="wh-side"><g class="wh-far"><path class="wh-fin" d="M61 43 C72 32 83 31 94 35 C84 43 75 49 62 51Z"/></g>' +
      '<g class="wh-tail"><path class="wh-fin" d="M-5 -6 C9 -6 17 -8 25 -14 C29 -18 30 -24 34 -27 C38 -20 36 -13 33 -8 C41 -13 45 -12 48 -8 C43 -1 36 2 29 2 C19 5 10 7 -5 7Z"/>' +
      '<path d="M10 -1 Q26 -3 34 -20 M24 0 Q35 -3 43 -7" fill="none" stroke="#ffffff" stroke-opacity=".38" stroke-width="1.2"/></g>' +
      '<path class="wh-dorsal wh-fin" d="M91 35 C98 30 101 24 106 23 C107 30 111 36 116 42Z"/>' +
      '<path class="wh-body" fill="url(#' + wid + '-body)" stroke="#d5e3e5" stroke-opacity=".65" stroke-width="1.15" stroke-linejoin="round"/>' +
      '<path class="wh-belly" fill="url(#' + wid + '-belly)"/>' +
      '<path class="wh-grooves" fill="none" stroke="#506b70" stroke-opacity=".38" stroke-width="1.1" stroke-linecap="round"/>' +
      '<path class="wh-shine" fill="none" stroke="#fff" stroke-opacity=".62" stroke-width="3.2" stroke-linecap="round"/>' +
      '<g fill="#e8f1e8" opacity=".48"><circle cx="29" cy="31" r="1.5"/><circle cx="37" cy="28" r="1.2"/><circle cx="22" cy="36" r="1.3"/><circle cx="67" cy="32" r="1.4"/><circle cx="75" cy="35" r="1"/><circle cx="84" cy="36" r="1.5"/><circle cx="72" cy="42" r=".9"/><circle cx="91" cy="44" r="1.1"/></g>' +
      '<path d="M14 53 C24 60 39 61 51 55 Q53 53.5 54 54" fill="none" stroke="#14242b" stroke-width="1.7" stroke-linecap="round"/>' +
      '<path d="M59 25 Q63 23 67 25" fill="none" stroke="#20343a" stroke-width="1.8" stroke-linecap="round"/>' +
      '<ellipse cx="48" cy="52" rx="5" ry="2.5" fill="#e8a9a0" opacity=".28"/>' +
      '<g transform="translate(39 44)"><g class="wh-eye"><ellipse rx="5.2" ry="6" fill="#f7faf3" stroke="#20343a" stroke-width="1"/>' +
      '<ellipse cx="-.8" cy=".2" rx="3.2" ry="4.4" fill="#0b0e14"/><circle cx="-1.8" cy="-1.6" r="1.35" fill="#fff"/></g>' +
      '<path d="M-5 -8 Q0 -10 5 -7.5" fill="none" stroke="#263d43" stroke-opacity=".55" stroke-width="1.3" stroke-linecap="round"/></g>' +
      '<g class="wh-pec"><path class="wh-fin" d="M-2 -2 C-5 3 0 10 7 15 C15 21 23 24 32 23 C26 19 23 13 17 7 C12 1 6 -3 -2 -2Z"/>' +
      '<path d="M3 2 C10 8 17 15 27 21" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.3" stroke-linecap="round"/></g>' +
      '</g>' +
      '<g class="wh-front" opacity="0">' +
      '<g class="wh-front-tail"><path class="wh-fin" d="M80 34 C77 24 70 19 59 15 C62 12 72 14 80 20 C88 13 98 12 102 15 C91 21 84 26 82 35Z"/>' +
      '<path d="M68 16 Q80 20 94 16" fill="none" stroke="#fff" stroke-opacity=".4"/></g>' +
      '<path class="wh-front-finL wh-fin" d="M43 49 C29 48 17 56 10 68 C23 70 38 65 48 59Z"/>' +
      '<path class="wh-front-finR wh-fin" d="M117 49 C131 48 143 56 150 68 C137 70 122 65 112 59Z"/>' +
      '<path d="M80 23 C51 22 34 34 33 52 C32 70 52 83 80 83 C108 83 128 70 127 52 C126 34 109 22 80 23Z" fill="url(#'+wid+'-body)" stroke="#d5e3e5" stroke-opacity=".65" stroke-width="1.15"/>' +
      '<path d="M35 52 C44 59 60 61 80 61 C100 61 116 59 125 52 C125 71 106 83 80 83 C54 83 35 71 35 52Z" fill="#f7f6e9"/>' +
      '<path d="M39 58 Q80 71 121 58 M43 65 Q80 77 117 65 M50 72 Q80 82 110 72 M62 79 Q80 84 98 79" fill="none" stroke="#506b70" stroke-opacity=".38" stroke-width="1.1" stroke-linecap="round"/>' +
      '<path class="wh-front-highlight" d="M53 32 Q72 25 94 31" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="3.2" stroke-linecap="round"/>' +
      '<path d="M76 29 Q80 27 84 29" fill="none" stroke="#20343a" stroke-width="1.8" stroke-linecap="round"/>' +
      '<g class="wh-front-eyes">' +
      '<ellipse cx="52" cy="47" rx="5" ry="5.8" fill="#f7faf3" stroke="#20343a"/><ellipse cx="52" cy="47" rx="3.2" ry="4.3" fill="#0b0e14"/><circle cx="51" cy="45.3" r="1.3" fill="#fff"/>' +
      '<ellipse cx="108" cy="47" rx="5" ry="5.8" fill="#f7faf3" stroke="#20343a"/><ellipse cx="108" cy="47" rx="3.2" ry="4.3" fill="#0b0e14"/><circle cx="107" cy="45.3" r="1.3" fill="#fff"/>' +
      '</g>' +
      '<path d="M37 53 Q80 67 123 53" fill="none" stroke="#14242b" stroke-width="1.7" stroke-linecap="round"/>' +
      '</g>' +
'</svg></div>');
    const cv3 = document.createElement("canvas");
    cv3.className = "ol-whale-3d";
    cv3.setAttribute("aria-hidden", "true");
    sc.whale.querySelector(".ol-whale-bob").appendChild(cv3);
    sc.whale.querySelector("svg").style.display = "none";
    sc.whaleLayer = el("div", "ol-layer ol-whale-layer ol-whale-layer-" + sc.name);
    sc.whaleLayer.setAttribute("aria-hidden", "true");
    sc.whaleLayer.appendChild(sc.whale);
    root.appendChild(sc.whaleLayer);
    const q = (sel) => sc.whale.querySelector(sel);
    sc.wh = { bodyShade:q("radialGradient"), bob:q(".ol-whale-bob"), body:q(".wh-body"), belly:q(".wh-belly"), grooves:q(".wh-grooves"),
      shine:q(".wh-shine"), dorsal:q(".wh-dorsal"), tail:q(".wh-tail"), pec:q(".wh-pec"), far:q(".wh-far"),
      eye:q(".wh-eye"), svg:q("svg"), side:q(".wh-side"), front:q(".wh-front"),
      frontTail:q(".wh-front-tail"), frontL:q(".wh-front-finL"), frontR:q(".wh-front-finR"),
      frontEyes:q(".wh-front-eyes"), bubbles:[...sc.whale.querySelectorAll(".wh-bubbles circle")], cv:cv3 };
    sc.whale.querySelectorAll(".wh-fin").forEach(e => {
      e.setAttribute("fill","url(#" + wid + "-fin)");
      e.setAttribute("stroke","#d5e3e5"); e.setAttribute("stroke-opacity",".5"); e.setAttribute("stroke-width","1");
      e.setAttribute("stroke-linejoin","round");
    });
    root.appendChild(sc.under);
    root.appendChild(sc.layer);
    if (window.IntersectionObserver) {
      sc.observer = new IntersectionObserver((entries) => { sc.visible = entries.some((e) => e.isIntersecting); }, { threshold: 0 });
      sc.observer.observe(sc.name === "octo" ? root.querySelector("#odArena") || root : root);
    }
    return true;
  }

  function syncHeld(sc) {
    const shown = pos.length > 6 ? pos.slice(0, 5) : pos;
    const overflow = pos.length > 6 ? pos.slice(5) : [];
    const items = shown.map((p) => ({ p, key: String(p.id != null ? p.id : p.market), more: false }));
    if (overflow.length) items.push({ p: { market: "+" + overflow.length, pnl_usd: overflow.reduce((a, p) => a + Number(p.pnl_usd || 0), 0) }, key: "overflow", more: true, rest: overflow });
    const sig = JSON.stringify(items.map((it) => [it.key, it.p.market, it.p.logo || ""]));
    if (sig !== sc.sig || sc.resetCoins) {
      const previous = new Map((sc.resetCoins ? [] : sc.items || []).map((it) => [it.key, it]));
      sc.resetCoins=false;
      sc.coinSwap=null;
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
        const old=previous.get(it.key);
        return Object.assign(it,{b,arm,
          hold:old&&old.hold!=null?old.hold:-1,
          floatSlot:old&&old.floatSlot!=null?old.floatSlot:-1,
          coinSince:old?old.coinSince||0:0,
          coinPhase:Math.random()*Math.PI*2});
      });
      reconcileCoins(sc);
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
  // Up to six position coins: three distinct holding arms, the remaining coins drift freely.
  function reconcileCoins(sc){
    const items=sc.items||[];
    if(items.length<3){
      for(const it of items){it.hold=-1;it.floatSlot=-1;setStyle(it.arm,"display","");}
      return;
    }
    const used=[false,false,false],floats=[false,false,false];
    for(const it of items){
      if(it.hold>=0&&it.hold<3&&!used[it.hold])used[it.hold]=true;
      else it.hold=-1;
    }
    for(const it of items){
      if(it.hold>=0)continue;
      const free=used.indexOf(false);
      if(free>=0){it.hold=free;used[free]=true;it.coinSince=sc.coinClock||0;}
    }
    for(const it of items){
      if(it.hold>=0){it.floatSlot=-1;continue;}
      if(it.floatSlot>=0&&it.floatSlot<items.length-3&&!floats[it.floatSlot])floats[it.floatSlot]=true;
      else it.floatSlot=-1;
    }
    for(const it of items){
      if(it.hold<0&&it.floatSlot<0){
        const free=floats.indexOf(false);
        it.floatSlot=free;floats[free]=true;
      }
    }
  }

  function coinLayout(sc,g,now,bs){
    const floating=sc.items.length-3;
    let geometryCache=sc.coinObstacles;
    const key=[g.W,g.H].join(":");
    if(!geometryCache||geometryCache.key!==key||now-geometryCache.at>1000){
      let L=0,R=g.W,T=0,B=g.H;
      const obstacles=[];
      const rect=e=>{
        const r=e.getBoundingClientRect();
        return {l:(r.left-g.sr.left)/g.sx-sc.rootEl.clientLeft,t:(r.top-g.sr.top)/g.sy-sc.rootEl.clientTop,
          r:(r.right-g.sr.left)/g.sx-sc.rootEl.clientLeft,b:(r.bottom-g.sr.top)/g.sy-sc.rootEl.clientTop};
      };
      if(sc.name==="octo"){
        const a=sc.rootEl.querySelector("#odArena");
        if(a){const q=rect(a);L=q.l;R=q.r;T=q.t;B=q.b;}
      }else{
        for(const e of sc.rootEl.querySelectorAll(".kb-hotb")){
          const q=rect(e);
          if(q.r<=q.l)continue;
          if(g.W>=520){
            if((q.l+q.r)/2<g.W/2)L=Math.max(L,q.r+4);
            else R=Math.min(R,q.l-4);
          }else obstacles.push(q);
        }
      }
      geometryCache=sc.coinObstacles={key,at:now,L,R,T,B,obstacles};
    }
    const {L,R,T,B,obstacles}=geometryCache;
    const padX=Math.max(bs/2+5,23),padY=bs/2+4;
    const left=L+padX,right=Math.max(left,R-padX);
    const top=T+padY,bottom=Math.max(top,B-bs/2-(sc.name==="octo"?58:16));
    const W=right-left,H=bottom-top;
    let held,floats;
    if(sc.name==="octo"){
      const spread=Math.min(125,W*.39);
      held=[
        [g.cx-spread,g.cy+g.w*.83],
        [g.cx,g.cy+g.w*1.22],
        [g.cx+spread,g.cy+g.w*.83]
      ];
      floats=[
        [g.cx-Math.min(165,W*.43),g.cy-g.w*.48],
        [g.cx+Math.min(165,W*.43),g.cy-g.w*.48],
        [g.cx,Math.max(top,g.cy-g.w*1.22)]
      ];
    }else if(g.W<520){
      held=[
        [g.cx-72,g.cy+g.w*.98],
        [g.cx,g.cy+g.w*1.55],
        [g.cx+72,g.cy+g.w*.98]
      ];
      floats=[
        [left+12,top+H*.28],
        [right-5,top+H*.28],
        [left+12,bottom-H*.18]
      ];
    }else{
      held=[
        [g.cx-105,g.cy+g.w*.78],
        [g.cx,g.cy+g.w*1.23],
        [g.cx+105,g.cy+g.w*.78]
      ];
      const leftRoom=Math.max(0,g.cx-left),rightRoom=Math.max(0,right-g.cx);
      // Place free coins farther from the head and spread them across the available water.
      floats=[
        [left+Math.max(8,leftRoom*.18),top+H*.20],
        [right-5,top+H*.03],
        [left+Math.max(8,leftRoom*.22),bottom-H*.02]
      ];
    }
    floats=floats.slice(0,floating);
    const pts=held.concat(floats).map((v,i)=>({x:clamp(v[0],left,right),y:clamp(v[1],top,bottom),held:i<3}));
    const rx=g.w*.5+bs*.65+10,ry=g.h*.5+bs*.60+6;
    for(let iter=0;iter<24;iter++){
      for(const v of pts){
        let dx=(v.x-g.cx)/rx,dy=(v.y-g.cy)/ry;
        const d=Math.hypot(dx,dy);
        if(d<1){
          if(d<.001){dx=0;dy=1;}
          const k=d<.001?1:1/d;
          v.x=g.cx+dx*k*rx;v.y=g.cy+dy*k*ry;
        }
        for(const o of obstacles){
          const l=o.l-bs/2-3,r=o.r+bs/2+3,t=o.t-bs/2-17,b=o.b+bs/2+3;
          if(v.x>l&&v.x<r&&v.y>t&&v.y<b){
            // Move vertically out of the top and bottom mobile mini-charts.
            if((o.t+o.b)/2<(T+B)/2)v.y=b;else v.y=t;
          }
        }
      }
      for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
        const a=pts[i],b=pts[j];
        const sx=bs+23,sy=bs+22;
        let dx=(b.x-a.x)/sx,dy=(b.y-a.y)/sy;
        let d=Math.hypot(dx,dy);
        if(d<1){
          if(d<.001){dx=1;dy=0;d=1; }
          const push=(1-Math.min(d,.999));
          const len=Math.hypot(dx,dy)||1;
          const wa=a.held&&!b.held?.15:!a.held&&b.held?.85:.5;
          const vx=dx/len*sx*push,vy=dy/len*sy*push;
          a.x-=vx*wa;a.y-=vy*wa;
          b.x+=vx*(1-wa);b.y+=vy*(1-wa);
        }
      }
      for(const v of pts){v.x=clamp(v.x,left,right);v.y=clamp(v.y,top,bottom);}
    }
    const result={held:pts.slice(0,3).map(v=>[v.x,v.y]),floats:pts.slice(3).map(v=>[v.x,v.y]),left,right,top,bottom};
    sc.coinLayout=result;
    return result;
  }

  function coinArc(g,a,b,u,bend=0){
    if(u<=0)return a.slice();
    if(u>=1)return b.slice();
    const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;
    let x=lerp(a[0],b[0],u),y=lerp(a[1],b[1],u);
    x+=-dy/len*Math.sin(Math.PI*u)*bend;
    y+=dx/len*Math.sin(Math.PI*u)*bend;
    // Route the moving arm and coin around the head instead of across its face.
    const rx=g.w*.65,ry=g.h*.65;
    const ex=(x-g.cx)/rx,ey=(y-g.cy)/ry,d=Math.hypot(ex,ey);
    if(d<1){
      let nx=ex,ny=ey;
      if(d<.01){nx=0;ny=1;}
      else{nx/=d;ny/=d;}
      x=g.cx+nx*rx;y=g.cy+ny*ry;
    }
    return [x,y];
  }

  function drawFloatingCoins(sc,g,now,rm,bs){
    const items=sc.items,mapping=heldMap(sc);
    if(sc.coinClock==null)sc.coinClock=0;
    const dt=sc.coinLast==null?0:clamp(now-sc.coinLast,0,100);
    sc.coinLast=now;
    if(!rm)sc.coinClock+=dt;
    const clock=sc.coinClock;
    if(sc.coinNext==null)sc.coinNext=clock+rand(8000,15000);
    // Initialize assignments for scenes mounted before this state existed.
    if(items.filter(it=>it.hold>=0).length!==3)reconcileCoins(sc);
    const layout=coinLayout(sc,g,now,bs);
    const bound=p=>[clamp(p[0],layout.left,layout.right),clamp(p[1],layout.top,layout.bottom)];
    const t=rm?0:clock/1000;
    const heldPoint=j=>{
      const p0=layout.held[j],arm=mapping[j],m=motion(sc,arm,now);
      return bound([p0[0]+(rm?0:Math.sin(t*.9+j*2.1)*2.8+m.sway*1.8),
        p0[1]+(rm?0:Math.cos(t*1.13+j*1.7)*2.5)]);
    };
    const floatPoint=(it,j=it.floatSlot)=>{
      const p0=layout.floats[j]||layout.held[0],ph=j*2.3+.7;
      return bound([p0[0]+Math.sin(t*.61+ph)*6+Math.sin(t*1.07+ph*2)*2,
        p0[1]+Math.cos(t*.83+ph)*4]);
    };

    if(rm){sc.coinSwap=null;}
    if(!rm&&!sc.coinSwap&&items.length>3&&clock>=sc.coinNext){
      if(active){sc.coinNext=clock+1000;}
      else{
        let best=null;
        for(const old of items.filter(it=>it.hold>=0)){
          for(const target of items.filter(it=>it.hold<0)){
            const a=heldPoint(old.hold),b=floatPoint(target);
            const score=Math.hypot(a[0]-b[0],a[1]-b[1])*.45
              -(clock-old.coinSince)*.006-(clock-target.coinSince)*.008
              +(old.key===sc.coinLastReleased?80:0)+Math.random()*12;
            if(!best||score<best.score)best={old,target,score};
          }
        }
        if(best){
          const old=best.old,target=best.target,j=old.hold,f=target.floatSlot;
          sc.coinSwap={old,target,j,f,start:clock,phase:"release",
            from:[ (old.x??heldPoint(j)[0])-g.cx,(old.y??heldPoint(j)[1])-g.cy ]};
          sc.coinNext=clock+rand(8000,15000);
          sc.coinSwaps=(sc.coinSwaps||0)+1;
          old.hold=-1;old.floatSlot=f;old.coinSince=clock;
          target.hold=j;target.floatSlot=-1;target.coinSince=clock;
          sc.coinLastReleased=old.key;
        }
      }
    }

    const states=new Map();
    for(const it of items){
      const held=it.hold>=0;
      const p0=held?heldPoint(it.hold):floatPoint(it);
      states.set(it,{coin:p0,arm:p0,j:it.hold,loose:!held,state:held?"held":"floating"});
    }
    let sw=sc.coinSwap;
    if(sw){
      const elapsed=clock-sw.start;
      const from=[g.cx+sw.from[0],g.cy+sw.from[1]];
      const home=heldPoint(sw.j),target=floatPoint(sw.target,sw.f);
      const dx=from[0]-g.cx,dy=from[1]-g.cy,dl=Math.hypot(dx,dy)||1;
      const away=bound([from[0]+dx/dl*22,from[1]+dy/dl*22-5]);
      let released;
      if(elapsed<1000){
        released=[lerp(from[0],away[0],smooth(elapsed/1000)),lerp(from[1],away[1],smooth(elapsed/1000))];
      }else released=coinArc(g,away,target,smooth((elapsed-1000)/3000),24);

      let arm,caught;
      const targetNow=floatPoint(sw.target,sw.f);
      if(elapsed<850){
        sw.phase="release";
        const u=smooth(elapsed/850);
        arm=[lerp(from[0],g.cx,.18*u),lerp(from[1],g.cy,.18*u)];
        caught=targetNow;
      }else if(elapsed<2350){
        sw.phase="reach";
        const u=smooth((elapsed-850)/1500);
        const start=[lerp(from[0],g.cx,.18),lerp(from[1],g.cy,.18)];
        arm=coinArc(g,start,targetNow,u,-12);
        caught=targetNow;
      }else if(elapsed<2650){
        sw.phase="grab";arm=targetNow;caught=targetNow;
      }else{
        sw.phase="return";
        const u=smooth((elapsed-2650)/1550);
        arm=caught=coinArc(g,targetNow,home,u,-8);
      }
      states.set(sw.old,{coin:bound(released),arm:null,j:-1,loose:true,state:"released"});
      states.set(sw.target,{coin:bound(caught),arm:bound(arm),j:sw.j,loose:elapsed<2350,
        state:elapsed<2350?"floating":"held"});
      if(elapsed>=4200){sc.coinSwap=null;}
    }

    for(const it of items){
      const st=states.get(it);
      let [coinX,coinY]=st.coin;
      let ax=st.arm?st.arm[0]:coinX,ay=st.arm?st.arm[1]:coinY;
      let loose=st.loose,tilt=0;
      if(items.length===3){
        const sl=slipOffsets(sc,it,g,coinX,coinY,now,rm);
        if(sl){
          [coinX,coinY]=bound([coinX+sl.coinX,coinY+sl.coinY]);
          [ax,ay]=bound([ax+sl.armX,ay+sl.armY]);
          loose=sl.separation>.12;tilt=sl.tilt;
        }
      }
      it.x=coinX;it.y=coinY;
      const base=st.j>=0?layout.held[st.j]:(layout.floats[it.floatSlot]||st.coin);
      it.baseX=base[0];it.baseY=base[1];
      const state=st.state;
      if(it.b.dataset.coinState!==state)it.b.dataset.coinState=state;
      if(it.b.classList.contains("ol-slipped")!==loose)it.b.classList.toggle("ol-slipped",loose);
      setStyle(it.b,"width",bs+"px");setStyle(it.b,"height",bs+"px");
      const ph=it.coinPhase||0;
      tilt+=rm?0:Math.sin(t*.8+ph)*(st.j>=0?2:5);
      setStyle(it.b,"transform","translate3d("+(coinX-bs/2).toFixed(2)+"px,"+(coinY-bs/2).toFixed(2)+"px,0) rotate("+tilt.toFixed(2)+"deg)");
      if(st.j<0){
        setStyle(it.arm,"display","none");
        it.arm.removeAttribute("data-arm");
        continue;
      }
      setStyle(it.arm,"display","");
      const j=st.j,armIndex=mapping[j],m=motion(sc,armIndex,now);
      const side=j===0?-1:j===2?1:(ax<g.cx-4?-1:1);
      const hb=layout.held[j];
      const rootAngle=Math.atan2(hb[1]-g.cy,hb[0]-g.cx);
      const x0=g.cx+Math.cos(rootAngle)*g.w*.30;
      const y0=g.cy+Math.sin(rootAngle)*g.w*.30;
      const scale=g.w/88,curl=m.curl;
      const gripping=sw&&sw.target===it&&clock-sw.start<2350;
      const open=gripping?8*Math.sin(Math.PI*clamp((clock-sw.start)/2350,0,1)):0;
      // Approach the upper side gently, keeping the grasping tip beside the coin.
      const endX=ax+side*bs*(.30+.08*curl)+side*open;
      const endY=ay+bs*(.36-.04*curl);
      it.tipX=ax;it.tipY=ay;
      attr(it.arm,"data-arm",armIndex);
      const bending=sw&&sw.target===it?10*Math.sin(Math.PI*clamp((clock-sw.start)/4200,0,1)):0;
      it.arm.draw(x0,y0,
        lerp(x0,ax,.27)+side*(5+15*curl+bending)-m.sway*3,
        lerp(y0,ay,.48)+(15+15*curl)*Math.min(1.3,scale),
        ax-side*(22-4*curl),ay+bs*(.65+.40*curl)+bending,
        endX,endY,13*clamp(scale,.85,1.35),
        rm?null:{sec:m.wave,ph:m.ph,amp:sc.name==="octo"?4:g.W<520?2.8:4.2});
    }
  }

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
        hideSpray(sc);
        if(sc.reach&&sc.reach.active)stopReach(sc);
        if (sc.eventEl) clearEvent(sc);
        continue;
      }
      syncHeld(sc);
      if (!sc.visible) { hideSpray(sc); if(sc.reach&&sc.reach.active)stopReach(sc); continue; }
      if(sc.reach&&sc.reach.active&&(rm||(sc.reach.drawn&&now-sc.reach.drawn>1000)))stopReach(sc);
      const g = geometry(sc); if (!g) continue;
      const { W, H, cx, cy } = g;
      const size = Math.max(g.w, 1), small = W < 520;
      const scale = size / 88;
      attr(sc.svg, "viewBox", "0 0 " + W + " " + H);
      attr(sc.actions, "viewBox", "0 0 " + W + " " + H);
      const n = sc.items.length;
      const bs = sc.name === "octo" ? 32 : small ? 27 : 30;
      const mapping = heldMap(sc);
      if(n>=3)drawFloatingCoins(sc,g,now,rm,bs);
      else sc.items.forEach((it, i) => {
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

  // GB-207: continuous background swimming. Each scene keeps its own course.
  function whaleBounds(sc, g, now, swimming) {
    if (swimming.bounds && now - swimming.boundsAt < 1000 &&
        swimming.bounds.W === g.W && swimming.bounds.H === g.H) return swimming.bounds;
    let left=0, right=g.W, top=0, bottom=g.H;
    if (sc.name === "octo") {
      const arena=sc.rootEl.querySelector("#odArena");
      if(arena){
        const a=arena.getBoundingClientRect();
        left=(a.left-g.sr.left)/g.sx; right=(a.right-g.sr.left)/g.sx;
        top=(a.top-g.sr.top)/g.sy; bottom=(a.bottom-g.sr.top)/g.sy;
      }
    } else {
      const hot=sc.rootEl.querySelectorAll(".kb-hotb");
      if(g.W>=520){
        for(const h of hot){
          const r=h.getBoundingClientRect();
          if(!r.width) continue;
          const l=(r.left-g.sr.left)/g.sx, rr=(r.right-g.sr.left)/g.sx;
          if((l+rr)/2<g.W/2) left=Math.max(left,rr+4);
          else right=Math.min(right,l-4);
        }
      } else if(hot.length){
        for(const h of hot){
          const r=h.getBoundingClientRect();
          if(!r.height) continue;
          const t=(r.top-g.sr.top)/g.sy, bt=(r.bottom-g.sr.top)/g.sy;
          if((t+bt)/2<g.H/2) top=Math.max(top,bt-4);
          else bottom=Math.min(bottom,Math.max(top+1,t+4));
        }
      }
    }
    const obstacles=[];
    for(const h of sc.rootEl.querySelectorAll(".kb-hotb")){
      const r=h.getBoundingClientRect();
      if(r.width&&r.height)obstacles.push({l:(r.left-g.sr.left)/g.sx,r:(r.right-g.sr.left)/g.sx,
        t:(r.top-g.sr.top)/g.sy,b:(r.bottom-g.sr.top)/g.sy});
    }
    let pnl=null;
    const pe=sc.name==="shift"?document.getElementById("daypnl"):null;
    if(pe&&pe.getClientRects().length){
      const r=pe.getBoundingClientRect();
      pnl={x:(r.left+r.width/2-g.sr.left)/g.sx,y:(r.top-g.sr.top)/g.sy};
    }
    const b={W:g.W,H:g.H,left:left+6,right:right-6,top:top+2,bottom:bottom-3,obstacles,pnl};
    swimming.bounds=b; swimming.boundsAt=now;
    return b;
  }

  let sprayMist=null;
  function hideSpray(sc){
    if(sc.spray&&sc.spray.style.display!=="none")sc.spray.style.display="none";
  }

  function beginSurface(sc,g,b,w,ww){
    const range=Math.max(1,b.right-b.left-ww);
    const surface=sc.name==="octo"?b.top-2:0;
    let best=w.u,bestCost=Infinity;
    const candidates=[w.u];
    for(let i=0;i<=24;i++)candidates.push(i/24);
    for(const u of candidates){
      const x=b.left+u*range,c=x+ww/2;
      let cost=Math.abs(u-w.u)*range/Math.max(40,ww);
      const hd=Math.abs(c-g.cx),clear=(g.w+ww)*.5+12;
      if(hd<clear)cost+=12+20*(1-hd/clear);
      for(const h of b.obstacles){
        if(h.t<surface+ww*.4 && Math.min(x+ww,h.r)>Math.max(x,h.l))cost+=25;
      }
      for(const it of sc.items||[]){
        const ix=it.baseX??it.x,iy=it.baseY??it.y;
        if(ix!=null&&iy<surface+ww*.65&&Math.abs(c-ix)<ww*.55+16)cost+=4;
      }
      // Prefer surfacing below the daily PnL when that display is above the scene.
      if(b.pnl&&b.pnl.y<surface){
        cost+=Math.max(0,Math.abs(c-b.pnl.x)-55)/Math.max(60,ww)*.65;
      }
      if(cost<bestCost){bestCost=cost;best=u;}
    }
    const distance=Math.abs(best-w.u)*range;
    const particles=[];
    for(let i=0;i<96;i++){
      particles.push({birth:rand(0,1.9),life:rand(1.05,1.55),height:rand(.52,1),
        spread:rand(-1,1),size:rand(.65,1.9),mist:i%4===0,alpha:rand(.55,.95)});
    }
    w.surface={t:0,fromU:w.u,targetU:best,rise:clamp(2.6+distance/45,2.6,5.5),
      blow:2.8,dive:3.2,particles,origin:null,height:0};
    if(distance>10){
      const desired=best>w.u?1:-1;
      if(desired!==w.dir){w.turn=w.turnDuration=rand(1.3,1.7);w.turnFrom=w.dir;w.turnStartU=w.u;w.arcDir=null;w.turnAtEdge=false;}
    }
  }

  function drawWhaleSpray(sc,g,w,ww,rm){
    const sf=w.surface;
    if(rm||!sf){hideSpray(sc);return;}
    const t=sf.t-sf.rise;
    if(t<0||t>3.5){hideSpray(sc);return;}
    const e=sc.wh;
    if(!sf.origin){
      if(!w.blow)return;
      sf.origin={x:w.blow.x,y:w.blow.y};
      let height=g.W<520?155:140;
      const b=w.bounds;
      if(b&&b.pnl&&b.pnl.y<sf.origin.y)height=Math.max(height,sf.origin.y-b.pnl.y+12);
      sf.height=clamp(height,110,220);
    }
    if(!sc.spray){
      sc.spray=document.createElement("canvas");
      sc.spray.className="ol-whale-spray";
      sc.spray.setAttribute("aria-hidden","true");
      document.body.appendChild(sc.spray);
    }
    if(!sprayMist){
      sprayMist=document.createElement("canvas");sprayMist.width=sprayMist.height=32;
      const m=sprayMist.getContext("2d");
      const gr=m.createRadialGradient(16,16,0,16,16,16);
      gr.addColorStop(0,"rgba(224,246,255,.8)");
      gr.addColorStop(.35,"rgba(186,230,253,.3)");
      gr.addColorStop(1,"rgba(186,230,253,0)");
      m.fillStyle=gr;m.fillRect(0,0,32,32);
    }
    const cv=sc.spray,scale=Math.min(g.sx,g.sy);
    const H=sf.height*g.sy;
    const spread=Math.max(30,ww*.65)*g.sx;
    const width=Math.ceil(spread*2+30),height=Math.ceil(H+35);
    const ox=g.sr.left+(sf.origin.x+sc.rootEl.clientLeft)*g.sx;
    const oy=g.sr.top+(sf.origin.y+sc.rootEl.clientTop)*g.sy;
    const left=ox-width/2,top=oy-H-15;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    if(cv.width!==Math.ceil(width*dpr)||cv.height!==Math.ceil(height*dpr)){
      cv.width=Math.ceil(width*dpr);cv.height=Math.ceil(height*dpr);
      cv.style.width=width+"px";cv.style.height=height+"px";
    }
    setStyle(cv,"display","block");
    setStyle(cv,"transform","translate3d("+left.toFixed(1)+"px,"+top.toFixed(1)+"px,0)");
    const ctx=cv.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.translate(width/2,H+15);
    const fade=1-ease((t-2.8)/.7);
    const pressure=ease(t/.25)*(1-ease((t-1.75)/.45));

    // A narrow, aerated column rises from the blowhole and breaks into mist.
    if(pressure>0){
      const reach=H*.48*ease(t/.4);
      const gr=ctx.createLinearGradient(0,0,0,-reach);
      gr.addColorStop(0,"rgba(224,247,255,"+(.78*pressure)+")");
      gr.addColorStop(1,"rgba(186,230,253,0)");
      ctx.fillStyle=gr;
      const wobble=Math.sin(t*18)*1.3;
      ctx.beginPath();
      ctx.moveTo(-1.6*scale,0);
      ctx.quadraticCurveTo(-3*scale+wobble,-reach*.45,-10*scale,-reach);
      for(let i=0;i<=6;i++)ctx.lineTo((-10+i*3.3)*scale,-reach+Math.sin(t*23+i*2)*3);
      ctx.quadraticCurveTo(3*scale+wobble,-reach*.4,1.6*scale,0);
      ctx.closePath();ctx.fill();
    }

    // Expanding ripples where the whale breaks the surface.
    const surfaceLocal=sc.name==="octo"?(w.bounds.top-2):0;
    const rippleY=(surfaceLocal+1-sf.origin.y)*g.sy;
    for(let i=0;i<2;i++){
      const q=((t+i*.7)%1.4)/1.4;
      ctx.strokeStyle="rgba(186,230,253,"+((1-q)*.48*fade).toFixed(3)+")";
      ctx.lineWidth=1;
      ctx.beginPath();
      ctx.ellipse(0,rippleY,(5+q*ww*.48)*scale,1.5+q*3,0,0,Math.PI*2);
      ctx.stroke();
    }

    ctx.lineCap="round";
    for(const pt of sf.particles){
      const age=t-pt.birth;
      if(age<0||age>=pt.life)continue;
      const q=age/pt.life;
      const up=pt.life*.47;
      const peak=H*pt.height;
      // Ballistic trajectory: fast ascent, spreading crown, falling droplets.
      const gravity=2*peak/(up*up);
      const vy=gravity*up-gravity*age;
      const py=-(gravity*up*age-.5*gravity*age*age);
      if(py>8)continue;
      const px=pt.spread*spread*Math.pow(q,.85)*(pt.mist?.8:1);
      const alpha=ease(q/.08)*(1-ease((q-.55)/.45))*pt.alpha*fade;
      if(pt.mist){
        const r=(5+q*17)*Math.max(.65,scale);
        ctx.globalAlpha=alpha*.48;
        ctx.drawImage(sprayMist,px-r,py-r,r*2,r*2);
      }else{
        ctx.globalAlpha=alpha;
        ctx.strokeStyle="#d9f4ff";
        const r=pt.size*Math.max(.75,Math.min(1.15,scale));
        ctx.lineWidth=r*1.35;
        ctx.beginPath();
        ctx.moveTo(px,py);
        ctx.lineTo(px-pt.spread*spread/pt.life*.022,py+vy*.022);
        ctx.stroke();
      }
    }
    ctx.globalAlpha=1;
  }

  // GB-207: lightweight 3D whale, yaw turn around the vertical axis.

const PAL={
 neutral:{light:[241,245,249],mid:[148,163,184],dark:[71,85,105]},
 with:{light:[217,251,228],mid:[74,222,128],dark:[22,101,52]},
 against:{light:[255,224,229],mid:[251,113,133],dark:[159,41,69]}
};
const BELLY=[244,244,232], BELLY2=[174,191,192];
function mix(a,b,t){return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];}
function rgb(c,k){k=k==null?1:k;return "rgb("+Math.round(c[0]*k)+","+Math.round(c[1]*k)+","+Math.round(c[2]*k)+")";}
function w3clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function w3smooth(t){t=w3clamp(t,0,1);return t*t*(3-2*t);}
function smoothFade(u){u=w3clamp((u-0.55)/0.45,0,1);return u*u*(3-2*u);}

// Body profile in SVG units. s: 0 nose -> 1 tail base. Head points to -x in model space.
const PROF=[
 [0.00, 6.0, 4.0, 0.0],
 [0.04, 13.5, 10.0, -0.5],
 [0.09, 18.5, 15.0, -0.8],
 [0.16, 22.5, 18.5, -1.0],
 [0.25, 25.0, 20.5, -1.0],
 [0.35, 25.5, 20.5, -0.6],
 [0.46, 24.0, 19.0, 0.2],
 [0.57, 20.5, 16.0, 1.2],
 [0.68, 15.5, 11.5, 2.2],
 [0.78, 10.5, 7.2, 3.0],
 [0.87, 6.6, 4.2, 3.4],
 [0.94, 4.4, 2.6, 3.6],
 [1.00, 3.4, 2.0, 3.6]
];
function prof(s){
 let i=0; while(i<PROF.length-2 && PROF[i+1][0]<s) i++;
 const a=PROF[i], b=PROF[i+1];
 const t=w3clamp((s-a[0])/(b[0]-a[0]),0,1);
 const p=i>0?PROF[i-1]:a, n=i<PROF.length-2?PROF[i+2]:b;
 const out=[];
 for(let k=1;k<4;k++){
  const t2=t*t,t3=t2*t;
  out.push(0.5*((2*a[k])+(-p[k]+b[k])*t+(2*p[k]-5*a[k]+4*b[k]-n[k])*t2+(-p[k]+3*a[k]-3*b[k]+n[k])*t3));
 }
 return out;
}
const NOSE=-62, LEN=124; // model x of nose, body length to peduncle

function drawWhale3D(ctx, opt){
 const W=opt.w, H=opt.h, pad=opt.pad;
 const scale=W/160;
 ctx.save();
 ctx.translate(pad,pad);
 ctx.scale(scale,scale);
 const pal=PAL[opt.mood]||PAL.neutral;
 const ph=opt.phase||0;
 const turning=opt.turn>0;
 const tp=turning?w3clamp(opt.tp,0,1):0;
 // timing: slow down near the apex
 const q=turning?tp+0.42*Math.sin(2*Math.PI*tp)/(2*Math.PI):0;
 const yawSign=-(opt.turnFrom||1);
 const startYaw=(opt.turnFrom||opt.face)>0?Math.PI:0;
 const baseYaw=(opt.face>=0)?Math.PI:0;
 const NS=34, NR=28;
 const stations=[];
 // integrate spine from nose to tail
 let px=NOSE, pz=0, heading=0;
 const heads=[];
 for(let i=0;i<=NS;i++){
  const s=i/NS;
  let yaw;
  if(turning){
   const lag=0.34*s;
   const local=w3smooth(w3clamp((q-lag)/(1-0.34),0,1));
   yaw=startYaw+yawSign*Math.PI*local;
  } else yaw=baseYaw;
  // heading: direction the body points (tail direction). Nose points opposite.
  heads.push(yaw);
  stations.push({s,x:px,z:pz,yaw});
  if(i<NS){
   const ds=LEN/NS;
   // tail direction = yaw rotated: model tail dir at yaw 0 is +x
   const ny=heads[i];
   px+=Math.cos(ny)*ds;
   pz+=-Math.sin(ny)*ds;
  }
 }
 // recenter: keep body centroid near the middle of the box
 let cx=0,cz=0; stations.forEach(st=>{cx+=st.x;cz+=st.z;}); cx/=stations.length; cz/=stations.length;
 // reference centroid for straight pose
 const refX=NOSE+LEN/2;
 stations.forEach(st=>{st.x-=cx-refX; st.z-=cz;});

 const flex=(s)=>Math.sin(ph-1.5*s*2.2)* (0.6+4.6*s*s);
 stations.forEach(st=>{st.y=prof(st.s)[2]+flex(st.s);});

 const focal=420;
 const pitch=0.34, cp=Math.cos(pitch), sp=Math.sin(pitch);
 const proj=(x,y,z)=>{
  const y2=y*cp - z*sp, z2=y*sp + z*cp;
  const k=focal/(focal-z2);
  return [80+x*k, 50+y2*k, z2, k];
 };
 const faces=[];
 const rings=[];
 for(let i=0;i<=NS;i++){
  const st=stations[i];
  const pr=prof(st.s);
  const rv=Math.max(0.6,pr[0]), rl=Math.max(0.5,pr[1]);
  const ring=[];
  // local frame: side axis perpendicular to heading in horizontal plane
  const sx=Math.sin(st.yaw), sz=Math.cos(st.yaw);
  for(let j=0;j<NR;j++){
   const a=j/NR*Math.PI*2; // 0 = top
   const up=-Math.cos(a)*rv;
   const side=Math.sin(a)*rl;
   ring.push({x:st.x+sx*side, y:st.y+up, z:st.z+sz*side, a, s:st.s});
  }
  rings.push(ring);
 }
 for(let i=0;i<NS;i++){
  for(let j=0;j<NR;j++){
   const j2=(j+1)%NR;
   const p=[rings[i][j],rings[i][j2],rings[i+1][j2],rings[i+1][j]];
   faces.push({p,kind:"body",s:(i+.5)/NS,a:(j+.5)/NR*Math.PI*2});
  }
 }
 // nose cap
 const nose=stations[0];
 faces.push({p:rings[0].slice().reverse(),kind:"body",s:0,a:Math.PI,cap:true});

 function normal(p){
  const a=p[0],b=p[1],c=p[2];
  const ux=b.x-a.x,uy=b.y-a.y,uz=b.z-a.z, vx=c.x-a.x,vy=c.y-a.y,vz=c.z-a.z;
  let nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
  const l=Math.hypot(nx,ny,nz)||1;
  return [nx/l,ny/l,nz/l];
 }
 const L=(()=>{const v=[-0.45,-0.72,0.53];const l=Math.hypot(...v);return v.map(x=>x/l);})();

 // fins
 function frameAt(s){
  let i=Math.round(s*NS); i=w3clamp(i,0,NS);
  const st=stations[i];
  const fx=Math.cos(st.yaw), fz=-Math.sin(st.yaw); // tail direction
  const sx=Math.sin(st.yaw), sz=Math.cos(st.yaw);
  return {st,fx,fz,sx,sz,pr:prof(st.s)};
 }
 function addFin(pts,kind,shade){
  faces.push({p:pts,kind,shade});
 }
 const paddle=Math.sin(ph*.85+1.1);
 for(const side of [1,-1]){
  const f=frameAt(0.36);
  const rl=f.pr[1];
  const root=(along,lat,up)=>({
   x:f.st.x+f.fx*along+f.sx*side*(rl*0.82+lat),
   y:f.st.y+up,
   z:f.st.z+f.fz*along+f.sz*side*(rl*0.82+lat)
  });
  const ang=(paddle*side)*0.32-0.15;
  const rot=(along,out,drop)=>{
   // rotate around body axis-ish: drop changes with paddle
   const d=drop*Math.cos(ang)-out*Math.sin(ang)*0.2;
   const o=out*Math.cos(ang*0.3);
   return [along,o,d];
  };
  const shape=[[-4,-1,3],[0,4,6],[8,14,12],[18,24,17],[28,28,20],[34,22,18],[30,14,15],[20,6,11],[8,0,7],[-2,-3,5]];
  const pts=shape.map(([al,ou,dr])=>{const r=rot(al,ou,dr);return root(r[0],r[1],r[2]);});
  addFin(pts,"pec",side);
  const pts2=shape.map(([al,ou,dr])=>{const r=rot(al,ou,dr+1.6);return root(r[0],r[1],r[2]);});
  addFin(pts2,"pec",side);
 }
 // dorsal
 {
  const f=frameAt(0.62);
  const rv=f.pr[0];
  const P=(along,up,side)=>({x:f.st.x+f.fx*along+f.sx*side,y:f.st.y-rv*0.92+up,z:f.st.z+f.fz*along+f.sz*side});
  addFin([P(-10,2,0),P(-2,-6,0),P(6,-12,0),P(12,-13,0),P(10,-6,0),P(14,1,0)],"dorsal",0);
 }
 // fluke
 {
  const f=frameAt(1);
  const beat=Math.sin(ph-1.9)*0.42;
  const P=(back,lat,up)=>{
   const u=up+back*Math.sin(beat)*0.0 + (back*0.0);
   const yy=up*Math.cos(beat) - back*Math.sin(beat);
   const bb=back*Math.cos(beat) + up*Math.sin(beat);
   return {x:f.st.x+f.fx*bb+f.sx*lat, y:f.st.y+f.pr[2]*0+ yy + 0, z:f.st.z+f.fz*bb+f.sz*lat};
  };
  const lobe=(sg)=>[
   P(-2,sg*1.5,-1.6),P(4,sg*12,-2.2),P(10,sg*26,-2.0),P(16,sg*38,-1.0),
   P(22,sg*42,0.2),P(26,sg*36,1.4),P(22,sg*26,1.8),P(16,sg*14,1.8),P(12,sg*2,1.4)
  ];
  addFin(lobe(1),"fluke",1);
  addFin(lobe(-1),"fluke",-1);
 }

 for(const fc of faces){
  let z=0; fc.p.forEach(p=>z+=p.z); fc.z=z/fc.p.length;
  fc.n=normal(fc.p);
  // orient normal outward-ish toward camera for lighting: use absolute? 
  if(fc.kind==="body" && !fc.cap){
   // ensure normal points outward: compare with radial direction
  }
 }
 faces.sort((a,b)=>a.z-b.z);
 for(const fc of faces){
  let n=fc.n;
  if(n[2]<0 && fc.kind!=="body") n=n.map(v=>-v);
  const diff=Math.max(0,n[0]*L[0]+n[1]*L[1]+n[2]*L[2]);
  let col;
  if(fc.kind==="body"){
   const down=(Math.cos(fc.a)+1)/2; // 1 at bottom
   const belly=w3smooth((down-0.42)/0.3);
   const base=mix(mix(pal.dark,pal.mid,0.55+0.45*diff),pal.light,Math.pow(diff,2.2)*0.75);
   col=mix(base,mix(BELLY2,BELLY,0.35+0.65*diff),belly);
   if(fc.s>0.9) col=mix(col,pal.dark,0.15);
  } else {
   const base=mix(pal.mid,pal.dark,fc.kind==="pec"?0.55:0.3);
   col=mix(base,pal.light,diff*0.35);
  }
  ctx.beginPath();
  fc.p.forEach((p,i)=>{const q=proj(p.x,p.y,p.z); i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);});
  ctx.closePath();
  ctx.fillStyle=rgb(col);
  ctx.fill();
  ctx.strokeStyle=rgb(col);
  ctx.lineWidth=0.35;
  ctx.stroke();
 }
 // eyes
 const eyeOpen=opt.eye==null?1:opt.eye;
 for(const side of [1,-1]){
  const f=frameAt(0.2);
  const rl=f.pr[1];
  const ex=f.st.x+f.sx*side*rl*0.93, ey=f.st.y+5.5, ez=f.st.z+f.sz*side*rl*0.93;
  // facing factor
  const nx=f.sx*side, nz=f.sz*side;
  if(nz< -0.15) continue;
  const q=proj(ex,ey,ez);
  const vis=w3clamp((nz+0.15)/0.5,0,1);
  ctx.save();
  ctx.translate(q[0],q[1]);
  ctx.scale(q[3]*Math.max(0.25,Math.abs(nz)*0.6+0.4),q[3]);
  ctx.globalAlpha=vis;
  ctx.beginPath();ctx.ellipse(0,0,5.2,6*eyeOpen,0,0,Math.PI*2);ctx.fillStyle="#f7faf3";ctx.fill();ctx.strokeStyle="#20343a";ctx.lineWidth=1;ctx.stroke();
  ctx.beginPath();ctx.ellipse(-0.8,0.2,3.2,4.4*eyeOpen,0,0,Math.PI*2);ctx.fillStyle="#0b0e14";ctx.fill();
  if(eyeOpen>0.4){ctx.beginPath();ctx.arc(-1.8,-1.6,1.35,0,Math.PI*2);ctx.fillStyle="#fff";ctx.fill();}
  ctx.restore();
 }

 // mouth and throat grooves on the visible side
 for(const side of [1,-1]){
  const f=frameAt(0.08);
  const nx=f.sx*side, nz=f.sz*side;
  if(nz<0.05) continue;
  ctx.save();
  ctx.strokeStyle="rgba(20,36,43,"+(0.85*Math.min(1,nz+0.3)).toFixed(3)+")";
  ctx.lineWidth=1.5; ctx.lineCap="round";
  ctx.beginPath();
  for(let k=0;k<=8;k++){
   const s=0.02+k*0.028;
   const fr=frameAt(s);
   const pr=fr.pr;
   const ang=Math.PI*0.62;
   const sideAmt=Math.sin(ang)*pr[1]*0.98*side;
   const up=-Math.cos(ang)*pr[0];
   const X=fr.st.x+fr.sx*sideAmt, Y=fr.st.y+up+2.2, Z=fr.st.z+fr.sz*sideAmt;
   const q=proj(X,Y,Z);
   k?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]);
  }
  ctx.stroke();
  ctx.restore();
 }
 // mouth position for releasing bubbles into the surrounding water
 {
  const f=frameAt(0.04);
  const side=f.sz>=0?1:-1;
  const q=proj(f.st.x-f.fx*2+f.sx*side*f.pr[1]*.55,f.st.y+3,f.st.z+f.sz*side*f.pr[1]*.55);
  opt.mouth=[pad+q[0]*scale,pad+q[1]*scale];
 }
 // blowhole position for the spout overlay
 {
  const f=frameAt(0.30);
  const q=proj(f.st.x, f.st.y-f.pr[0]*0.95, f.st.z);
  opt.blow=[(pad+q[0]*scale), (pad+q[1]*scale)];
 }
 ctx.restore();
}

  let bubbleSprite=null;
  function getBubbleSprite(){
    if(bubbleSprite)return bubbleSprite;
    const c=document.createElement("canvas");
    c.width=c.height=96;
    const x=c.getContext("2d");
    x.translate(48,48);
    const r=43;
    const body=x.createRadialGradient(-12,-14,3,0,0,r);
    body.addColorStop(0,"rgba(151,211,224,.09)");
    body.addColorStop(.60,"rgba(105,184,207,.14)");
    body.addColorStop(.84,"rgba(139,207,224,.30)");
    body.addColorStop(.95,"rgba(197,237,246,.48)");
    body.addColorStop(1,"rgba(224,248,255,.15)");
    x.fillStyle=body;x.beginPath();x.arc(0,0,r,0,Math.PI*2);x.fill();

    // Thin bright rim, darker refraction just inside the lower-right edge.
    x.lineWidth=4.5;
    x.strokeStyle="rgba(3,25,36,.65)";
    x.beginPath();x.arc(0,0,r-5,-.15,Math.PI*.78);x.stroke();
    x.lineWidth=4;
    x.strokeStyle="rgba(7,39,53,.35)";
    x.beginPath();x.arc(0,0,r-5,Math.PI*.85,Math.PI*1.45);x.stroke();

    const rim=x.createLinearGradient(-r,-r,r,r);
    rim.addColorStop(0,"rgba(239,252,255,.98)");
    rim.addColorStop(.42,"rgba(151,216,232,.74)");
    rim.addColorStop(.75,"rgba(192,236,244,.88)");
    rim.addColorStop(1,"rgba(231,250,255,.95)");
    x.strokeStyle=rim;x.lineWidth=4.5;
    x.beginPath();x.arc(0,0,r-1,0,Math.PI*2);x.stroke();

    x.lineCap="round";
    x.strokeStyle="rgba(255,255,255,.65)";x.lineWidth=3;
    x.beginPath();x.arc(0,0,r-10,Math.PI*.12,Math.PI*.38);x.stroke();

    x.save();
    x.translate(-15,-17);x.rotate(-.65);
    x.fillStyle="rgba(255,255,255,.96)";
    x.beginPath();x.ellipse(0,0,11,5.8,0,0,Math.PI*2);x.fill();
    x.restore();
    x.fillStyle="rgba(239,252,255,.62)";
    x.beginPath();x.arc(18,22,4.2,0,Math.PI*2);x.fill();
    bubbleSprite=c;
    return c;
  }

  function drawWhaleBubbles(sc,g,w,ww,b,dt,rm){
    if(!sc.bubbleCanvas||sc.bubbleCanvas.parentNode!==sc.whaleLayer){
      sc.bubbleCanvas=document.createElement("canvas");
      sc.bubbleCanvas.className="ol-whale-bubbles";
      sc.bubbleCanvas.setAttribute("aria-hidden","true");
      sc.whaleLayer.appendChild(sc.bubbleCanvas);
      w.bubbleItems=[];w.bubbleQueue=[];sc.bubbleRegion=null;
    }
    const cv=sc.bubbleCanvas;
    if(rm){
      w.bubbleItems=[];w.bubbleQueue=[];
      setStyle(cv,"display","none");
      return;
    }
    if(w.clusterNext==null)w.clusterNext=w.time+rand(1.5,3);
    const surface=sc.name==="octo"?Math.max(0,b.top-2):1;
    // Fixed on-screen sizes keep every burst readable on a phone.
    const k=1/clamp(Math.min(g.sx,g.sy),.35,1.5);
    if(w.time>=w.clusterNext){
      const count=6+Math.floor(Math.random()*3);
      // Every burst has a mixed set of clearly visible bubbles.
      const sizes=["medium","large","small","medium",Math.random()<.6?"large":"medium","small","medium","small"];
      const fromMouth=Math.random()<.45;
      const drift=[-.15,.8,-.9,.25,-.45,1.15,-1.2,.55];
      let delay=0;
      for(let i=0;i<count;i++){
        const kind=sizes[i];
        const r=kind==="large"?rand(8.5,9.8):kind==="medium"?rand(5.8,6.9):rand(3.7,4.5);
        w.bubbleQueue.push({at:w.time+delay,r:r*k,k,kind,fromMouth,
          dx:rand(-2,2)*k,dy:rand(-1,1)*k,ph:rand(0,Math.PI*2),freq:rand(3.2,4.6),
          spread:(drift[i]+rand(-.2,.2))*k});
        delay+=rand(.12,.23);
      }
      w.clusterNext=w.time+rand(4.5,7);
    }
    for(let i=0;i<w.bubbleQueue.length;){
      const q=w.bubbleQueue[i];
      if(w.time<q.at){i++;continue;}
      w.bubbleQueue.splice(i,1);
      const origin=q.fromMouth?w.mouth:w.blow;
      if(!origin||origin.y<surface+q.r*1.2)continue;
      if(w.bubbleItems.length>=14)w.bubbleItems.shift();
      const speed=q.kind==="large"?32:q.kind==="medium"?26:20;
      w.bubbleItems.push(Object.assign(q,{x:origin.x+q.dx,y:origin.y+q.dy,birth:w.time,
        speed:speed*q.k*rand(.92,1.08),pop:null}));
    }
    const items=w.bubbleItems;
    if(!items.length){setStyle(cv,"display","none");return;}
    const width=Math.max(1,g.W),height=Math.max(1,g.H);
    // Render only around the active bubbles, not the entire secondary dashboard.
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const q of items){
      const x=q.drawX??q.x,m=(q.r*1.8+18*q.k);
      minX=Math.min(minX,q.x-m,x-m);maxX=Math.max(maxX,q.x+m,x+m);
      minY=Math.min(minY,q.y-m);maxY=Math.max(maxY,q.y+m);
      if(q.pop!=null){minY=Math.min(minY,surface-m);maxY=Math.max(maxY,surface+m);}
    }
    let region=sc.bubbleRegion;
    const dpr=Math.min(window.devicePixelRatio||1,2)*Math.min(1,Math.max(.35,g.sx,g.sy));
    if(!region||minX<region.x||minY<region.y||maxX>region.x+region.w||maxY>region.y+region.h||
       region.w*region.h>Math.max(1,(maxX-minX)*(maxY-minY))*5){
      const pad=48*k;
      const x=Math.floor(minX-pad),y=Math.floor(minY-pad*1.5);
      region=sc.bubbleRegion={x:x,y:y,
        w:Math.ceil((maxX-minX+pad*2)/64)*64,
        h:Math.ceil((maxY-minY+pad*3)/64)*64};
      cv.style.left=region.x+"px";cv.style.top=region.y+"px";
    }
    const bw=Math.max(1,Math.round(region.w*dpr)),bh=Math.max(1,Math.round(region.h*dpr));
    if(cv.width!==bw||cv.height!==bh){
      cv.width=bw;cv.height=bh;
    }
    setStyle(cv,"width",region.w+"px");
    setStyle(cv,"height",region.h+"px");
    setStyle(cv,"display","block");
    const ctx=cv.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,region.w,region.h);
    ctx.transform(1,0,0,1,-region.x,-region.y);
    ctx.globalAlpha=1;
    const sprite=getBubbleSprite();
    for(let i=items.length-1;i>=0;i--){
      const q=items[i],t=w.time-q.birth;
      if(q.pop==null){
        q.y-=(q.speed+Math.min(t,6)*1.4*q.k)*dt;
        if(q.y-q.r<=surface+1){q.y=surface+1+q.r*.4;q.pop=w.time;}
      }
      const grow=1+Math.min(t,6)*.045;
      const emerge=ease(t/.18);
      const r=q.r*grow*(.4+.6*emerge);
      if(q.pop!=null){
        const u=(w.time-q.pop)/.32;
        if(u>=1){items.splice(i,1);continue;}
        ctx.strokeStyle="rgba(204,240,255,"+(.8*(1-u)).toFixed(3)+")";
        ctx.lineWidth=1.1*q.k;
        ctx.beginPath();
        ctx.ellipse(q.drawX??q.x,surface+2,r*(1+u*.65),Math.max(.5,r*.65*(1-u)),0,0,Math.PI*2);
        ctx.stroke();
        continue;
      }
      if(t>14){items.splice(i,1);continue;}
      const large=q.kind!=="small";
      const wave=Math.sin(t*q.freq+q.ph)-Math.sin(q.ph);
      const amp=(q.kind==="large"?4.5:q.kind==="medium"?2.4:0)*q.k;
      let x=q.x+q.spread*17*ease(t/1.5)+wave*amp*Math.min(1,t*1.5);
      x=clamp(x,r+2,Math.max(r+2,width-r-2));
      q.drawX=x;
      const osc=large?Math.sin(t*q.freq*2+q.ph):0;
      const flatten=q.kind==="large"?.09:q.kind==="medium"?.045:0;
      const sx=(1+osc*flatten),sy=(1-osc*flatten);
      ctx.globalAlpha=Math.min(1,t/.10+.25);
      const extent=r*48/43;
      ctx.drawImage(sprite,x-extent*sx,q.y-extent*sy,extent*2*sx,extent*2*sy);
      ctx.globalAlpha=1;
    }
    if(!items.length)setStyle(cv,"display","none");
  }

  function drawWhale(sc, g, now, rm) {
    let w=sc.swim;
    if(!w){
      w=sc.swim={last:now,time:0,u:sc.name==="shift"?.18:.2,dir:1,face:1,turn:0,turnFrom:1,
        phase:1.2,tilt:0,depth:.48,target:.48,nextDepth:5,blinkAt:3,blink:0,spoutAt:rand(30,90),surface:null,
        drawn:-1000,prevY:null,seed:rand(0,5)};
    }
    if(!rm && now-w.drawn<30 && w.drawn>=0) return;
    const dt=rm?0:clamp((now-w.last)/1000,0,.1);
    w.last=now; w.drawn=now;
    const e=sc.wh;
    if(sc.whale.hidden) sc.whale.hidden=false;
    if(sc.whale.dataset.mood!==whaleMood) sc.whale.dataset.mood=whaleMood;

    const stillKey=g.W+"x"+g.H;
    if(rm){
      if(w.surface){w.surface=null;w.spoutAt=w.time+rand(30,90);}
      hideSpray(sc);
      if(sc.bubbleCanvas)setStyle(sc.bubbleCanvas,"display","none");
      w.bubbleItems=[];w.bubbleQueue=[];
      if(w.stillKey===stillKey)return;
      w.stillKey=stillKey;
      w.tilt=0;
      w.face=w.dir;
      w.blink=0;
    }else w.stillKey=null;

    const b=whaleBounds(sc,g,now,w);
    const avail=Math.max(40,b.right-b.left);
    const ww=Math.round(Math.min(g.w*.86,g.W<520?64:78,avail*.55,(b.bottom-b.top)*1.15));
    const wh=ww*100/160;
    setStyle(sc.whale,"width",ww+"px");
    setStyle(sc.whale,"height",wh.toFixed(1)+"px");

    if(rm&&w.surface){w.surface=null;w.spoutAt=w.time+rand(30,90);}
    if(!rm){
      w.time+=dt;
      if(!w.surface&&w.time>=w.spoutAt&&w.turn===0){beginSurface(sc,g,b,w,ww);w.spoutAt=w.time+rand(30,90);}
      if(w.surface){
        const sf=w.surface,prev=sf.t;
        sf.t+=dt;
        if(prev<sf.rise+sf.blow&&sf.t>=sf.rise+sf.blow){
          w.target=rand(.7,.95);w.nextDepth=w.time+rand(5,9);
        }
        if(sf.t>=sf.rise+sf.blow+sf.dive){
          w.surface=null;
        }
      }
      if(w.turn>0){
        w.turn=Math.max(0,w.turn-dt);
        const t=1-w.turn/w.turnDuration;
        w.face=w.turnFrom*Math.cos(Math.PI*t);
        if(w.turnAtEdge&&!w.surface){
          const travel=Math.min(ww*.32,Math.max(0,avail-ww)*.12);
          w.u=clamp(w.turnStartU-w.turnFrom*travel/Math.max(1,avail-ww)*smooth(t),0,1);
        }
        if(w.turn===0){w.face=-w.turnFrom;w.dir=-w.dir;}
      } else if(w.surface){
        const sf=w.surface;
        // Approach the selected clear spot, hold near the surface to breathe, then resume swimming.
        const travel=Math.max(.1,sf.rise);
        const desired=lerp(sf.fromU,sf.targetU,smooth(sf.t/travel));
        w.u+=(desired-w.u)*(1-Math.exp(-dt*5));
      } else {
        const edge=w.dir>0?1-w.u:w.u;
        const slow=.32+.68*ease(edge/.14);
        const varying=.78+.20*Math.sin(w.time*.63+w.seed)+.12*Math.sin(w.time*1.17+1.4);
        const px=clamp(avail/19,7,25)*varying*slow;
        w.u+=w.dir*px*dt/Math.max(1,avail-ww);
        if(w.u>=1 || w.u<=0){
          w.u=clamp(w.u,0,1);
          w.turn=w.turnDuration=rand(1.3,1.7);w.turnFrom=w.dir;w.turnStartU=w.u;w.arcDir=null;w.turnAtEdge=true;
        }
      }
      if(w.time>=w.nextDepth){
        w.target=w.depth>.5?rand(.08,.38):rand(.62,.92);
        w.nextDepth=w.time+rand(5,9);
      }
      w.depth+=(w.target-w.depth)*(1-Math.exp(-dt*.32));
      w.phase+=dt*(2.8+.65*Math.sin(w.time*.63+w.seed));
      if(w.time>=w.blinkAt){w.blink=.22;w.blinkAt=w.time+rand(3.2,6.5);}
      else w.blink=Math.max(0,w.blink-dt);
    }

    const x=b.left+w.u*Math.max(0,avail-ww);
    const depth=clamp(w.depth+.10*Math.sin(w.time*.95+w.seed)+.035*Math.sin(w.time*1.8),0,1);
    // Keep mostly beside and below the octopus head; the background layer also protects head and coins.
    const minTop=b.top;
    const maxTop=Math.max(minTop,b.bottom-wh);
    let y=lerp(minTop,maxTop,.18+.76*depth);
    // Dive gently below the octopus head when passing it.
    const overlap=1-ease((Math.abs(x+ww/2-g.cx)-(g.w+ww)*.5)/Math.max(24,g.w*.65));
    const below=Math.min(maxTop,Math.max(minTop,g.y+g.h-wh*.12));
    if(y<below)y=lerp(y,below,overlap);
    if(!rm && w.y!=null)y=w.y+(y-w.y)*(1-Math.exp(-dt*3));
    y=clamp(y,minTop,maxTop);
    w.y=y;
    if(w.surface){
      const sf=w.surface;
      let blend;
      if(sf.t<sf.rise)blend=smooth(sf.t/sf.rise);
      else if(sf.t<sf.rise+sf.blow)blend=1;
      else blend=1-smooth((sf.t-sf.rise-sf.blow)/sf.dive);
      const surfaceBase=sc.name==="octo"?b.top-2:0;
      const surfaceY=surfaceBase-wh*.12+Math.sin(w.time*2.2)*.8;
      y=lerp(y,surfaceY,blend);
    }
    const turning=!rm&&w.turn>0;
    const tp=turning?clamp(1-w.turn/w.turnDuration,0,1):0;
    const roll=turning?Math.pow(Math.sin(Math.PI*tp),2):0;
    if(turning){
      if(w.arcDir==null){
        const down=maxTop-y,up=y-minTop;
        w.arcDir=down>=wh*.48?1:up>down?-1:1;
      }
      const amp=Math.min(wh*.48,w.surface?8:24);
      const arc=w.arcDir*amp*Math.pow(Math.sin(Math.PI*tp),2);
      if(w.surface)y+=arc*(1-tp);
      else y=clamp(y+arc,minTop,maxTop);
    }
    if(dt>0 && w.prevY!=null){
      const vy=(y-w.prevY)/dt;
      const horizontal=clamp(avail/19,7,25);
      let angle=Math.atan2(vy,horizontal)*180/Math.PI;
      angle=clamp(angle,-17,17)*w.face;
      if(turning){
        // The head leads into the vertical arc and out toward the new direction.
        const lead=Math.cos(Math.PI*tp);
        angle=(w.arcDir||1)*lead*19*(w.face>=0?1:-1);
      }
      w.tilt+=(angle-w.tilt)*(1-Math.exp(-dt*3));
    }
    w.prevY=y;
    setStyle(sc.whale,"transform","translate3d("+x.toFixed(2)+"px,"+y.toFixed(2)+"px,0) rotate("+w.tilt.toFixed(2)+"deg)");
    setStyle(sc.whale,"opacity","1");
    setStyle(e.bob,"transform","none");
    drawWhaleSpray(sc,g,w,ww,rm);

    const ph=rm?0:w.phase;
    const eye=w.blink>0 && !rm?.12+.88*Math.abs(w.blink/.22*2-1):1;
    const cv=e.cv, padCss=Math.round(ww*0.28);
    const cssW=ww+padCss*2, cssH=wh+padCss*2;
    const dpr=Math.min(window.devicePixelRatio||1,2);
    if(cv.width!==Math.round(cssW*dpr) || cv.height!==Math.round(cssH*dpr)){
      cv.width=Math.round(cssW*dpr); cv.height=Math.round(cssH*dpr);
      cv.style.width=cssW+"px"; cv.style.height=cssH+"px";
      cv.style.left=(-padCss)+"px"; cv.style.top=(-padCss)+"px";
    }
    const ctx=cv.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,cssW,cssH);
    const opt={w:ww,h:wh,pad:padCss,mood:whaleMood,phase:ph,turn:turning?1:0,tp:tp,
      turnFrom:turning?w.turnFrom:(w.face>=0?1:-1),face:w.face,eye:eye,time:w.time,blow:null,mouth:null};
    drawWhale3D(ctx,opt);
    if(opt.blow){
      const br=cv.getBoundingClientRect();
      const kx=br.width/cssW, ky=br.height/cssH;
      w.blow={x:(br.left+opt.blow[0]*kx-g.sr.left)/g.sx-sc.rootEl.clientLeft,
              y:(br.top+opt.blow[1]*ky-g.sr.top)/g.sy-sc.rootEl.clientTop};
      if(opt.mouth)w.mouth={x:(br.left+opt.mouth[0]*kx-g.sr.left)/g.sx-sc.rootEl.clientLeft,
              y:(br.top+opt.mouth[1]*ky-g.sr.top)/g.sy-sc.rootEl.clientTop};
    }
    drawWhaleBubbles(sc,g,w,ww,b,dt,rm);
  }

  function update(d, positions, renderCoin, mode) {
    if (!d) return;
    mode = String(mode || d.__modeView || d.mode || "PAPER").toUpperCase();
    const now = performance.now();
    const switched = currentMode !== null && currentMode !== mode;
    if (switched) {
      queue = []; active = null; wakeUntil = 0; slip = null;
      scenes.forEach(sc=>{clearEvent(sc);sc.resetCoins=true;sc.coinSwap=null;});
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
    schedule();
  }

  setInterval(() => { if (data && !document.hidden) { refreshMood(); schedule(); } }, 15000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { refreshMood(); schedule(); }
    else { scenes.forEach(sc => { hideSpray(sc); if(sc.reach&&sc.reach.active)stopReach(sc); }); if (raf) { cancelAnimationFrame(raf); raf = 0; } }
  });
  // Clicking a tab mounts or reveals a scene during the normal render.
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("#sbtabs")) setTimeout(schedule, 0);
  });
  // Temporary exploration outside the scene. Coin-holding and action arms stay unchanged.
  function hideReach(sc){
    if(sc.reach&&sc.reach.overlay)setStyle(sc.reach.overlay,"display","none");
  }
  function stopReach(sc){
    const r=sc&&sc.reach;
    if(!r)return;
    hideReach(sc);
    r.active=null;
    r.next=performance.now()+rand(10000,18000);
  }
  function reachBegin(name,cv,w,h){
    const sc=scenes.find(s=>s.name===name);
    if(!sc||!sc.rootEl||!sc.rootEl.contains(cv))return;
    const now=performance.now();
    const r=sc.reach||(sc.reach={next:now+rand(6000,9000),last:now,active:null,candidates:{},current:{},cycle:0,overlay:null});
    const dt=clamp((now-r.last)/1000,0,.1);
    r.last=now;r.cv=cv;
    hideReach(sc);
    r.candidates=r.current;r.current={};
    if(reduced()||!visible(sc)||!sc.visible){
      if(r.active)stopReach(sc);
      return;
    }
    const cr=cv.getBoundingClientRect();
    const boundary=(name==="octo"?(sc.rootEl.querySelector("#odArena")||sc.rootEl):sc.rootEl).getBoundingClientRect();
    if(!cr.width||!cr.height||!boundary.width)return;
    r.map={cr,boundary,sx:cr.width/w,sy:cr.height/h};
    const m=r.map;
    if(r.active){
      r.active.t+=dt;
      if(r.active.t>=6.4)stopReach(sc);
    }
    if(!r.active&&now>=r.next){
      if(sleeping||(sc.swim&&sc.swim.surface)){r.next=now+1500;return;}
      const candidates=Object.keys(r.candidates).map(i=>r.candidates[i]);
      if(!candidates.length){r.next=now+1500;return;}
      const dirs=["up","down","left","right"];
      let chosen=null;
      for(let k=0;k<dirs.length&&!chosen;k++){
        const dir=dirs[(r.cycle+k)%dirs.length];
        const options=[];
        for(const c of candidates){
          const dist=rand(75,115);
          let sx=cr.left+c.x*m.sx,sy=cr.top+c.y*m.sy;
          if(dir==="up"||dir==="down"){
            const center=cr.left+c.hx*m.sx;
            sx=clamp(center+(sx-center)*1.25,boundary.left+20,boundary.right-20);
            sy=dir==="up"?boundary.top-dist:boundary.bottom+dist;
          }else{
            sx=dir==="left"?boundary.left-dist:boundary.right+dist;
            const center=cr.top+c.hy*m.sy;
            sy=clamp(center+(sy-center)*.7,boundary.top+20,boundary.bottom-20);
          }
          if(sx<14||sx>window.innerWidth-14)continue;
          const tx=(sx-cr.left)/m.sx,ty=(sy-cr.top)/m.sy;
          const cost=Math.hypot(sx-(cr.left+c.x*m.sx),sy-(cr.top+c.y*m.sy))+
            (c.i===r.lastArm?180:0)+rand(0,45);
          options.push({i:c.i,x:tx,y:ty,dir,t:0,cost});
        }
        options.sort((a,b)=>a.cost-b.cost);
        if(options.length){chosen=options[0];r.cycle=(r.cycle+k+1)%dirs.length;}
      }
      if(chosen){r.active=chosen;r.lastArm=chosen.i;r.drawn=now;}
      else r.next=now+3000;
    }
  }

  function reachTarget(name,i,x,y,hx,hy,blocked){
    const sc=scenes.find(s=>s.name===name),r=sc&&sc.reach;
    if(!r)return null;
    if(!blocked)r.current[i]={i,x,y,hx,hy};
    const a=r.active;
    if(!a||a.i!==i)return null;
    if(blocked||reduced()){stopReach(sc);return null;}
    const t=a.t;
    const amount=t<2.3?smooth(t/2.3):t<3.5?1:1-smooth((t-3.5)/2.9);
    // Store relative targets so resizing during a reach cannot send the arm far away.
    return [lerp(x,a.x,amount),lerp(y,a.y,amount)];
  }

  function reachOutside(name,i,draw){
    const sc=scenes.find(s=>s.name===name),r=sc&&sc.reach;
    if(!r||!r.active||r.active.i!==i||reduced()||!r.map)return;
    const {cr,boundary,sx,sy}=r.map;
    const pad=180;
    const left=boundary.left-pad,top=boundary.top-pad;
    const width=Math.ceil(boundary.width+pad*2),height=Math.ceil(boundary.height+pad*2);
    if(!r.overlay){
      r.overlay=document.createElement("canvas");
      r.overlay.className="ol-arm-reach";
      r.overlay.setAttribute("aria-hidden","true");
      document.body.appendChild(r.overlay);
    }
    const cv=r.overlay,dpr=Math.min(window.devicePixelRatio||1,2);
    if(cv.width!==Math.ceil(width*dpr)||cv.height!==Math.ceil(height*dpr)){
      cv.width=Math.ceil(width*dpr);cv.height=Math.ceil(height*dpr);
      cv.style.width=width+"px";cv.style.height=height+"px";
    }
    setStyle(cv,"transform","translate3d("+left.toFixed(1)+"px,"+top.toFixed(1)+"px,0)");
    setStyle(cv,"display","block");
    const ctx=cv.getContext("2d");
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,cv.width,cv.height);
    ctx.save();
    ctx.setTransform(dpr,0,0,dpr,0,0);
    // Only the portion outside the scene is drawn here; inside, the original layers stay intact.
    ctx.beginPath();
    ctx.rect(0,0,width,height);
    ctx.rect(pad,pad,boundary.width,boundary.height);
    ctx.clip("evenodd");
    ctx.setTransform(dpr*sx,0,0,dpr*sy,dpr*(cr.left-left),dpr*(cr.top-top));
    draw(ctx);
    ctx.restore();
    r.drawn=performance.now();
  }

  window.OctoLife = {
    reachBegin,
    reachTarget,
    reachOutside,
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
      const shiftHeld = HOLD_MAP.shift[Math.min(3, pos.length)];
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
    status: () => ({ mood, sleeping, whale: whaleMood, whaleVisible: scenes.some(sc => !!(sc.whale && !sc.whale.hidden && visible(sc))), held: pos.map((p) => p.market),
      active: active && active.type, queued: queue.length, history: history.slice(),
      slip: slip ? { scene: slip.sc.name, key: slip.key, phase: slip.phase } : null,
      slipStats: Object.assign({}, slipStats), slipIn: Math.max(0, nextSlip - performance.now()),
      arms: Object.fromEntries(scenes.map((sc) => [sc.name, { held: data ? heldMap(sc).slice() : [], replaced: plan(sc, -1) }])) })
  };
})();
