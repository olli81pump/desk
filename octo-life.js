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
    if(sc.catching&&sc.catching.borrowed)hidden[sc.catching.arm]=true;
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
    if(true){slip=null;return;}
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
    sc.blinkLid=lid;
    applyCatchEyes(sc);
  }

  // Tapered dark ribbon matching the existing tentacles.
  // Anatomical crown: every arm begins below the eyes, around the mouth.
  function crownLocal(i){
    const f=(clamp(Number(i)||0,0,7)-3.5)/3.5;
    return [f*.245,.285+.065*(1-f*f)];
  }
  function bodyFrame(name,explicit){
    if(explicit)return explicit;
    const sc=typeof name==="object"?name:scenes.find(s=>s.name===name);
    if(!sc||!sc.rootEl||!sc.headEl)return null;
    const g=geometry(sc);if(!g)return null;
    let rot=0;
    if(sc.name==="shift"&&typeof pnlVisit!=="undefined"&&pnlVisit.active)rot=(pnlVisit.tilt||0)*Math.PI/180;
    return {cx:g.cx,cy:g.cy,w:sc.headEl.offsetWidth||g.w,h:sc.headEl.offsetHeight||g.h,rot};
  }
  function crownPoint(name,i,explicit){
    const b=bodyFrame(name,explicit);if(!b)return [0,0];
    const q=crownLocal(i),x=q[0]*b.w,y=q[1]*b.h,cs=Math.cos(b.rot||0),sn=Math.sin(b.rot||0);
    return [b.cx+x*cs-y*sn,b.cy+x*sn+y*cs];
  }
  // Preserve the distal curve and tip while replacing the proximal part with a route from the crown.
  function anatomyPoints(name,i,points,explicit){
    const b=bodyFrame(name,explicit);
    if(!b||!points||points.length<3)return points;
    const cs=Math.cos(b.rot||0),sn=Math.sin(b.rot||0),w=b.w||1,h=b.h||1;
    const local=p=>{const x=p[0]-b.cx,y=p[1]-b.cy;return [(x*cs+y*sn)/w,(-x*sn+y*cs)/h];};
    const world=p=>{const x=p[0]*w,y=p[1]*h;return [b.cx+x*cs-y*sn,b.cy+x*sn+y*cs];};
    const N=points.length-1,L=points.map(local),R=crownLocal(i),E=L[N];
    const own=i<4?-1:1,f=(clamp(Number(i)||0,0,7)-3.5)/3.5;
    // Use the target's side only when the tip is distinctly across the body.
    const cross=smooth(clamp((-own*E[0]-.15)/.65,0,1));
    const side=lerp(own,-own,cross);
    const upper=smooth(clamp((.22-E[1])/.75,0,1));
    const start=L[0];

    // Lower targets retain their existing waves, translated smoothly toward the new root.
    const out=[];
    const A=[R[0]+side*(.12+.20*Math.abs(f)),R[1]+.30];
    const highA=[side*(.72+.08*(1-Math.abs(f))),.48-cross*.0];
    if(cross>0){
      highA[1]=lerp(.48,.70,cross);
    }
    // A multi-part route bends around the lower side before rising beside the mantle.
    const route=[
      R,
      [R[0]+own*.05+side*.08,.52+.08*cross],
      [side*.72,.56+.13*cross],
      [side*(.76+Math.min(.25,Math.abs(E[0])*.12)),-.08],
      [lerp(side*.80,E[0],.65),Math.min(E[1]+.12,-.30)],
      E
    ];
    // Build a smooth Catmull-Rom route for upward-reaching arms.
    function routed(t){
      const n=route.length-1,z=clamp(t,0,1)*n,k=Math.min(n-1,Math.floor(z)),u=z-k;
      const p0=route[Math.max(0,k-1)],p1=route[k],p2=route[k+1],p3=route[Math.min(n,k+2)];
      return [0,1].map(j=>.5*((2*p1[j])+(-p0[j]+p2[j])*u+
        (2*p0[j]-5*p1[j]+4*p2[j]-p3[j])*u*u+(-p0[j]+3*p1[j]-3*p2[j]+p3[j])*u*u*u));
    }
    for(let k=0;k<=N;k++){
      const t=k/N,m=1-t;
      const p=L[k];
      // Cubic displacement keeps the original endpoint untouched.
      const dx=R[0]-start[0],dy=R[1]-start[1];
      const shift=Math.pow(m,1.65);
      let q=[p[0]+dx*shift,p[1]+dy*shift];

      // Ensure the first part leaves the crown downward.
      const baseWeight=1-smooth(clamp(t/.38,0,1));
      const base=[
        m*m*m*R[0]+3*m*m*t*A[0]+3*m*t*t*lerp(A[0],E[0],.65)+t*t*t*E[0],
        m*m*m*R[1]+3*m*m*t*A[1]+3*m*t*t*lerp(A[1],E[1],.65)+t*t*t*E[1]
      ];
      q=[lerp(q[0],base[0],baseWeight*.85),lerp(q[1],base[1],baseWeight*.85)];

      if(upper>0){
        const rr=routed(t);
        // Keep a little of the original undulation without losing the route around the body.
        const waveX=p[0]-lerp(start[0],E[0],t),waveY=p[1]-lerp(start[1],E[1],t);
        const damp=.12*Math.sin(Math.PI*t);
        q=[lerp(q[0],rr[0]+clamp(waveX,-1,1)*damp,upper),
           lerp(q[1],rr[1]+clamp(waveY,-1,1)*damp,upper)];
      }
      // Push intermediate points out of the upper body if a curve still crosses it.
      if(k>0&&k<N&&t>.08){
        const ex=q[0]/.49,ey=(q[1]+.015)/.46;
        const dist=Math.hypot(ex,ey);
        if(dist<1&&q[1]<.30){
          const s=Math.abs(side)>.15?side:own;
          const yy=clamp(q[1],-.46,.30);
          const edge=.49*Math.sqrt(Math.max(0,1-Math.pow((yy+.015)/.46,2)));
          const targetX=(s<0?-1:1)*edge;
          const weight=smooth(clamp((t-.08)/.14,0,1))*smooth(clamp((1-t)/.08,0,1));
          q[0]=lerp(q[0],targetX,weight);
        }
      }
      if(k===0)q=R;
      if(k===N){out.push(points[k].slice());continue;}
      const wp=world(q);
      out.push(points[k].length>2?wp.concat(points[k].slice(2)):wp);
    }
    return out;
  }

  function ribbon(x0, y0, c1x, c1y, c2x, c2y, x3, y3, width, wave, owner, armIndex) {
    const pts = [], left = [], right = [], sucker = [];
    const N = owner?26:18;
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
    if(owner){const routed=anatomyPoints(owner,armIndex,pts);for(let i=0;i<=N;i++)pts[i]=routed[i];}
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
  function makeArm(owner=null) {
    const g = svg("g", { class: "ol-arm" });
    const body = svg("path", { class: "ol-arm-body" });
    const cups = svg("path", { class: "ol-arm-cups" });
    g.append(body, cups);
    g.draw = (...args) => { g.last=args; const idx=Number(g.getAttribute("data-arm")||0); const r = owner?ribbon(...args.slice(0,10),owner,idx):ribbon(...args); attr(body, "d", r.d); attr(cups, "d", r.s); };
    return g;
  }

  function mount(sc) {
    const root = document.getElementById(sc.root), head = root && root.querySelector(sc.head);
    if (!root || !head) return false;
    if (sc.rootEl === root && sc.headEl === head && sc.layer && sc.layer.parentNode === root && sc.face && sc.face.parentNode === head) return true;
    if (sc.layer) sc.layer.remove();
    if (sc.under) sc.under.remove();
    if (sc.whaleLayer) sc.whaleLayer.remove();
    if(sc.reef){sc.reef.canvas.remove();sc.reef=null;}
    clearCatch(sc);
    if(sc.catchOutside){sc.catchOutside.remove();sc.catchOutside=null;}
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
        '<g class="ol-tint ol-tint-green"><path d="M 194 26 C 265 24 309 76 300 139 C 294 177 278 187 287 207 C 309 228 298 258 271 281 C 246 304 216 313 180 313 C 143 313 113 303 89 281 C 62 258 53 229 77 207 C 89 188 69 160 75 126 C 84 69 132 29 194 26 Z"/><path d="M 194 26 C 265 24 309 76 300 139 C 294 177 278 187 287 207 C 309 228 298 258 271 281 C 246 304 216 313 180 313 C 143 313 113 303 89 281 C 62 258 53 229 77 207 C 89 188 69 160 75 126 C 84 69 132 29 194 26 Z" fill="url(#' + id + '-shade)"/></g>' +
        '<g class="ol-tint ol-tint-blue"><path d="M 194 26 C 265 24 309 76 300 139 C 294 177 278 187 287 207 C 309 228 298 258 271 281 C 246 304 216 313 180 313 C 143 313 113 303 89 281 C 62 258 53 229 77 207 C 89 188 69 160 75 126 C 84 69 132 29 194 26 Z"/><path d="M 194 26 C 265 24 309 76 300 139 C 294 177 278 187 287 207 C 309 228 298 258 271 281 C 246 304 216 313 180 313 C 143 313 113 303 89 281 C 62 258 53 229 77 207 C 89 188 69 160 75 126 C 84 69 132 29 194 26 Z" fill="url(#' + id + '-shade)"/></g>' +
        '<g class="ol-happy"><g class="ol-blink"><path d="M132 174 Q132 139 148 139 Q164 139 164 174 Q164 194 148 194 Q132 194 132 174Z" fill="#0b0e14"/><path d="M196 174 Q196 139 212 139 Q228 139 228 174 Q228 194 212 194 Q196 194 196 174Z" fill="#0b0e14"/><circle cx="153" cy="155" r="5.5" fill="#fff"/><circle cx="217" cy="155" r="5.5" fill="#fff"/></g></g>' +
        '<g class="ol-worried"><g class="ol-blink"><ellipse cx="148" cy="184" rx="15" ry="23" fill="#0b0e14"/><ellipse cx="212" cy="184" rx="15" ry="23" fill="#0b0e14"/></g>' +
          '<g fill="none" stroke="#0b0e14" stroke-width="12" stroke-linecap="round"><path d="M126 149 L166 132"/><path d="M194 132 L234 149"/></g></g>' +
        '<g class="ol-sleep" fill="none" stroke="#0b0e14" stroke-width="15" stroke-linecap="round"><path d="M126 174 Q148 198 170 174"/><path d="M190 174 Q212 198 234 174"/></g>' +
      '</g>' +
      "<g class=\"ol-cover\"><g transform=\"\"><g class=\"ol-cover-l\"><path d=\"M 151 310 C 87 318 43 277 47 223 C 51 169 91 132 145 134 C 174 135 178 153 176 178 C 174 207 156 216 128 211 C 101 207 91 222 99 243 C 108 265 134 274 158 277 Z\" fill=\"#1b2835\" stroke=\"#91a6b9\" stroke-width=\"4\" stroke-linejoin=\"round\"/><g fill=\"#7890a5\" opacity=\".85\"><circle cx=\"105\" cy=\"290\" r=\"6\"/><circle cx=\"78\" cy=\"270\" r=\"6\"/><circle cx=\"64\" cy=\"240\" r=\"6\"/><circle cx=\"68\" cy=\"207\" r=\"5.5\"/><circle cx=\"87\" cy=\"178\" r=\"5\"/><circle cx=\"116\" cy=\"158\" r=\"4.5\"/></g></g></g><g transform=\"translate(360 0) scale(-1 1)\"><g class=\"ol-cover-l\"><path d=\"M 151 310 C 87 318 43 277 47 223 C 51 169 91 132 145 134 C 174 135 178 153 176 178 C 174 207 156 216 128 211 C 101 207 91 222 99 243 C 108 265 134 274 158 277 Z\" fill=\"#1b2835\" stroke=\"#91a6b9\" stroke-width=\"4\" stroke-linejoin=\"round\"/><g fill=\"#7890a5\" opacity=\".85\"><circle cx=\"105\" cy=\"290\" r=\"6\"/><circle cx=\"78\" cy=\"270\" r=\"6\"/><circle cx=\"64\" cy=\"240\" r=\"6\"/><circle cx=\"68\" cy=\"207\" r=\"5.5\"/><circle cx=\"87\" cy=\"178\" r=\"5\"/><circle cx=\"116\" cy=\"158\" r=\"4.5\"/></g></g></g></g>";
    head.appendChild(sc.face);
    if(sc.mantle)sc.mantle.remove();
    sc.mantle=svg("svg",{class:"ol-mantle",viewBox:"0 0 360 360","aria-hidden":"true"});
    const webPts=[];
    for(let k=0;k<8;k++){
      const q=crownLocal(k),f=(k-3.5)/3.5;
      webPts.push([180+q[0]*360,180+q[1]*360]);
    }
    let web="M 105 260 C 96 278 "+(webPts[0][0]-3)+" "+(webPts[0][1]-12)+" "+webPts[0][0]+" "+webPts[0][1];
    for(let k=0;k<7;k++){
      const p=webPts[k],q=webPts[k+1];
      web+=" Q "+((p[0]+q[0])/2)+" "+((p[1]+q[1])/2-13)+" "+q[0]+" "+q[1];
    }
    web+=" C "+(webPts[7][0]+3)+" "+(webPts[7][1]-12)+" 264 278 255 260 Z";
    const mantleD='M 194 26 C 265 24 309 76 300 139 C 294 177 278 187 287 207 C 309 228 298 258 271 281 C 246 304 216 313 180 313 C 143 313 113 303 89 281 C 62 258 53 229 77 207 C 89 188 69 160 75 126 C 84 69 132 29 194 26 Z';
    sc.mantle.innerHTML=
      '<defs><radialGradient id="'+id+'-mantle" cx="34%" cy="23%" r="78%"><stop offset="0" stop-color="#f5f3ed"/><stop offset=".48" stop-color="#deded8"/><stop offset=".82" stop-color="#b8bec2"/><stop offset="1" stop-color="#87949e"/></radialGradient>'+
      '<linearGradient id="'+id+'-web" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#526574"/><stop offset=".5" stop-color="#263746"/><stop offset="1" stop-color="#14212d"/></linearGradient></defs>'+
      '<path class="ol-arm-web" d="'+web+'" fill="url(#'+id+'-web)" stroke="rgba(160,187,204,.52)" stroke-width="2.5" stroke-linejoin="round"/>'+
      '<path d="'+mantleD+'" fill="url(#'+id+'-mantle)" stroke="rgba(226,232,240,.78)" stroke-width="2.5"/>'+
      '<g fill="#81909b" opacity=".22"><ellipse cx="211" cy="70" rx="10" ry="6" transform="rotate(-20 211 70)"/><ellipse cx="245" cy="91" rx="7" ry="5"/><ellipse cx="259" cy="119" rx="5" ry="4"/><ellipse cx="181" cy="91" rx="6" ry="4"/><ellipse cx="220" cy="132" rx="4" ry="3"/></g>';
    head.insertBefore(sc.mantle,head.firstChild);
    head.classList.add("ol-anatomy");
    for(const group of sc.face.querySelectorAll(".ol-happy,.ol-worried,.ol-sleep")){
      for(const parent of Array.from(group.children.length?([group,...group.querySelectorAll(".ol-blink")]):[])){
        for(const child of Array.from(parent.children)){
          if(child.tagName.toLowerCase()==="g")continue;
          let box;try{box=child.getBBox();}catch(e){continue;}
          if(!box.width&&!box.height)continue;
          const left=box.x+box.width/2<180;
          const wrap=svg("g",{transform:left?"translate(115 218) scale(.78 .72) translate(-148 -174)":"translate(245 218) scale(.78 .72) translate(-212 -174)"});
          parent.insertBefore(wrap,child);wrap.appendChild(child);
        }
      }
    }
    // The mouth is centered in the underside crown, below both eyes.
    const mouth=svg("g",{class:"ol-mouth"});
    mouth.innerHTML='<ellipse cx="180" cy="292" rx="13" ry="7" fill="#354451" opacity=".85"/><path d="M171 291 Q180 296 189 291" fill="none" stroke="#a8b6bf" stroke-width="2"/>';
    sc.mantle.appendChild(mouth);
    // Spread expression eyes toward the sides and place them below the mantle.
    for(const group of sc.face.querySelectorAll(".ol-happy,.ol-worried,.ol-sleep")){
      for(const blinkGroup of Array.from(group.children)){
        // The parent group receives a single static adjustment; individual eye symmetry is preserved below.
      }
    }
    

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
    sc.actionArm = makeArm(sc);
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
      clearCatch(sc);
      sc.sig = sig;
      sc.held.innerHTML = "";
      sc.arms.innerHTML = "";
      sc.items = items.map((it) => {
        const b = el("div", "ol-pos");
        b.dataset.market = String(it.p.market || "");
        b.innerHTML = '<div class="ol-pos-inner">' + (it.more ? '<b class="ol-more">' + esc(it.p.market) + '</b>' : coin(it.p)) +
          '<span class="ol-pos-label">' + esc(it.more ? "" : sym(it.p.market)) + '</span></div>';
        sc.held.appendChild(b);
        const arm = makeArm(sc); sc.arms.appendChild(arm);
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
    if(sc.name==="shift"){
      const p=pnlRect();
      if(p){
        if(pnlVisit.active){
          const targets=pnlPerchCoins(g,3,bs);
          for(let i=0;i<pts.length;i++){
            const v=pts[i];
            let dest=null;
            if(i<3)dest=targets[i];
            else{
              const f=i-3,pp=pnlVisit.p||p,mob=g.W<520,cx=pp.l+pp.w/2;
              const spots=[
                [cx-(mob?145:250),pp.t-(mob?133:91)],
                [cx+(mob?145:250),pp.t-(mob?133:91)],
                [cx+(mob?72:100),pp.t-(mob?112:128)]
              ];
              dest=spots[Math.min(f,2)].slice();
              dest[0]=clamp(dest[0],bs,g.W-bs);
              dest[1]=clamp(dest[1],mob?62:bs,g.H-bs);
            }
            const w=pnlVisit.perch;
            v.x=lerp(v.x,dest[0],w);v.y=lerp(v.y,dest[1],w);
            if(pnlVisit.swim>0){
              v.x-=pnlVisit.dir*pnlVisit.swim*(12+i*3);
              v.y=lerp(v.y,clamp(g.cy+(i%3-1)*g.h*.55,bs,g.H-bs),pnlVisit.swim*.65);
            }
          }
        }
        for(const v of pts)avoidPnl(v,p,bs);
      }
    }
    const result={held:pts.slice(0,3).map(v=>[v.x,v.y]),floats:pts.slice(3).map(v=>[v.x,v.y]),left,right,top,bottom};
    sc.coinLayout=result;
    return result;
  }

  function avoidPnl(v,p,bs){
    const margin=Math.max(bs*.65+4,28);
    const l=p.l-margin,r=p.r+margin,t=p.t-bs*.5-20,b=p.b+bs*.5;
    if(v.x<=l||v.x>=r||v.y<=t||v.y>=b)return v;
    const choices=[];
    if(l>=bs*.5+3)choices.push([l,v.y,v.x-l]);
    const root=document.getElementById("kbot");
    if(!root||r<=root.clientWidth-bs*.5-3)choices.push([r,v.y,r-v.x]);
    choices.push([v.x,t,(v.y-t)*1.15]);
    choices.sort((a,b)=>a[2]-b[2]);
    const c=choices[0];
    v.x=c[0];v.y=c[1];
    return v;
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
    if(false&&!rm&&!sc.coinSwap&&items.length>3&&clock>=sc.coinNext){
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
      if(sc.name==="shift"){
        const plaque=pnlRect();
        if(plaque){const q=avoidPnl({x:coinX,y:coinY},plaque,bs);coinX=q.x;coinY=q.y;ax=coinX;ay=coinY;}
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

  // Unified release-and-catch animation for one to six positions.
  function clearCatch(sc){
    const c=sc.catching;
    if(c){
      for(const it of [c.coin,c.released]){
        if(!it)continue;
        if(it.b){it.b.style.zIndex="";}
        if(it.arm){setStyle(it.arm,"display",it.arm.style.display);}
      }
    }
    sc.catching=null;
    if(sc.catchArm)setStyle(sc.catchArm,"display","none");
    if(sc.catchGrip)setStyle(sc.catchGrip,"display","none");
    if(sc.catchOutside)setStyle(sc.catchOutside,"display","none");
  }

  function catchRibbon(pts,width,coin=null,coil=false){
    const left=[],right=[],cups=[];
    const n=pts.length-1;
    let facing=1;
    if(coin){
      let score=0;
      for(let i=4;i<=n;i+=2){
        const a=pts[Math.max(0,i-1)],b=pts[Math.min(n,i+1)];
        const dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;
        const vx=coin[0]-pts[i][0],vy=coin[1]-pts[i][1],vl=Math.hypot(vx,vy)||1;
        score+=(-dy/l*vx+dx/l*vy)/vl*(.4+i/n);
      }
      facing=score<0?-1:1;
    }
    for(let i=0;i<=n;i++){
      const a=pts[Math.max(0,i-1)],b=pts[Math.min(n,i+1)];
      const dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1;
      const t=i/n;
      const w=width*(.16+.84*Math.pow(1-t,1.15))/2;
      const nx=-dy/l,ny=dx/l;
      left.push([pts[i][0]+nx*w,pts[i][1]+ny*w]);
      right.push([pts[i][0]-nx*w,pts[i][1]-ny*w]);
      if((coil?i>0:i>3)&&i<n&&i%(coil?2:3)===0){
        const r=Math.max(.65,w*(coin ? .40 : .30));
        let side=facing,cx=pts[i][0],cy=pts[i][1];
        if(coin){
          // Twist the arm so its suckered underside faces the coin; around the grip they face inward.
          if(coil||i>26){
            side=((coin[0]-cx)*nx+(coin[1]-cy)*ny)<0?-1:1;
          }
          const twist=coil?1:smooth(clamp((i-3)/8,0,1));
          cx+=nx*side*w*.48*twist;
          cy+=ny*side*w*.48*twist;
        }
        if(coil&&i===n)continue;
        cups.push("M"+(cx-r).toFixed(1)+" "+cy.toFixed(1)+"a"+r.toFixed(1)+" "+r.toFixed(1)+" 0 1 0 "+(2*r).toFixed(1)+" 0a"+r.toFixed(1)+" "+r.toFixed(1)+" 0 1 0 "+(-2*r).toFixed(1)+" 0");
      }
    }
    const all=left.concat(right.reverse());
    return {d:all.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join("")+"Z",s:cups.join("")};
  }

  function setCatchPath(arm,path){
    attr(arm.children[0],"d",path.d);
    attr(arm.children[1],"d",path.s);
    setStyle(arm,"display","");
  }

  function catchAngles(sc,g){
    if(sc.name!=="octo")return armAngles(sc,g);
    const proxy={name:"octo",spatial:true};
    const spatial=armAngles(proxy,g);
    const shiftHeld=HOLD_MAP.shift[Math.min(3,pos.length)],octoHeld=heldMap(sc);
    const result=Array(8);
    const free=[2,0,4,6,7,1,3,5].filter(i=>!octoHeld.includes(i));
    let fi=0;
    spatial.forEach((a,k)=>{const h=shiftHeld.indexOf(k);result[h>=0?octoHeld[h]:free[fi++]]=a;});
    return result;
  }

  function angleDiff(a,b){
    let d=a-b;
    while(d>Math.PI)d-=Math.PI*2;
    while(d<-Math.PI)d+=Math.PI*2;
    return Math.abs(d);
  }

  function catchBounds(sc,g){
    let L=0,T=0,R=g.W,B=g.H;
    if(sc.name==="octo"){
      const a=sc.rootEl.querySelector("#odArena");
      if(a){
        const r=a.getBoundingClientRect();
        L=(r.left-g.sr.left)/g.sx-sc.rootEl.clientLeft;
        T=(r.top-g.sr.top)/g.sy-sc.rootEl.clientTop;
        R=(r.right-g.sr.left)/g.sx-sc.rootEl.clientLeft;
        B=(r.bottom-g.sr.top)/g.sy-sc.rootEl.clientTop;
      }
    }
    return {L,T,R,B};
  }

  function scheduleCatch(sc,doubleNext){
    sc.catchNext=sc.catchClock+rand(6000,14000);
    sc.catchFollow=false;
    if(doubleNext){
      // Schedule the second release shortly after the current animation ends.
      sc.catchFollow=true;
    }
  }

  function startCatch(sc,g,bs){
    const items=sc.items||[];
    const held=items.filter(it=>it.x!=null&&(items.length<3||it.hold>=0));
    if(!held.length)return;
    const k=1/clamp(Math.min(g.sx,g.sy),.35,1.5);
    const bounds=catchBounds(sc,g);
    const dirs=["left","right","up","down"];
    if(!sc.catchDirs||!sc.catchDirs.length){
      sc.catchDirs=dirs.slice();
      for(let i=sc.catchDirs.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [sc.catchDirs[i],sc.catchDirs[j]]=[sc.catchDirs[j],sc.catchDirs[i]];
      }
      if(sc.catchDirs[sc.catchDirs.length-1]===sc.catchLastDir){
        [sc.catchDirs[0],sc.catchDirs[sc.catchDirs.length-1]]=[sc.catchDirs[sc.catchDirs.length-1],sc.catchDirs[0]];
      }
    }
    const dir=sc.catchDirs.pop();
    sc.catchLastDir=dir;
    const baseAngle={right:0,down:Math.PI/2,left:Math.PI,up:-Math.PI/2}[dir];
    const angle=baseAngle+rand(-.28,.28);
    const roll=Math.random();
    const kind=roll<.32?"short":roll<.64?"medium":"long";
    const distance=(kind==="short"?rand(30,46):kind==="medium"?rand(65,100):rand(135,205))*k;
    const ox=g.sr.left+sc.rootEl.clientLeft*g.sx,oy=g.sr.top+sc.rootEl.clientTop*g.sy;
    const lim={
      l:Math.max(bounds.L-42*k,(bs*.6*g.sx+5-ox)/g.sx),
      r:Math.min(bounds.R+42*k,(window.innerWidth-bs*.6*g.sx-5-ox)/g.sx),
      t:Math.max(bounds.T-42*k,(bs*.6*g.sy+5-oy)/g.sy),
      b:Math.min(bounds.B+32*k,(window.innerHeight-bs*.9*g.sy-5-oy)/g.sy)
    };
    // Most releases stay inside the scene; occasional long reaches extend beyond it.
    const outside=kind==="long"&&Math.random()<.45;
    if(!outside){
      lim.l=Math.max(lim.l,bounds.L+bs*.65);
      lim.r=Math.min(lim.r,bounds.R-bs*.65);
      lim.t=Math.max(lim.t,bounds.T+bs*.65);
      lim.b=Math.min(lim.b,bounds.B-bs*.85);
    }
    const obstacles=[];
    for(const e of sc.rootEl.querySelectorAll(".kb-hotb")){
      const r=e.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      obstacles.push({l:(r.left-ox)/g.sx,t:(r.top-oy)/g.sy,r:(r.right-ox)/g.sx,b:(r.bottom-oy)/g.sy});
    }
    if(sc.name==="shift"&&g.W>=520&&!outside){
      for(const o of obstacles){
        if((o.l+o.r)/2<g.W/2)lim.l=Math.max(lim.l,o.r+bs*.6);
        else lim.r=Math.min(lim.r,o.l-bs*.6);
      }
    }
    const limit=p=>[clamp(p[0],Math.min(lim.l,lim.r),Math.max(lim.l,lim.r)),clamp(p[1],Math.min(lim.t,lim.b),Math.max(lim.t,lim.b))];

    let best=null;
    for(const it of held){
      const start=[it.x,it.y];
      const end=limit([start[0]+Math.cos(angle)*distance,start[1]+Math.sin(angle)*distance]);
      let score=Math.random()*35;
      if(it.key===sc.catchLastCoin&&held.length>1)score+=45;
      const actual=Math.hypot(end[0]-start[0],end[1]-start[1]);
      score+=Math.max(0,distance-actual)*1.8;
      for(const u of [.25,.5,.75,1]){
        const x=lerp(start[0],end[0],u),y=lerp(start[1],end[1],u);
        const hd=Math.hypot((x-g.cx)/(g.w*.55+bs*.45),(y-g.cy)/(g.h*.55+bs*.45));
        if(hd<1)score+=(1-hd)*220;
        for(const o of obstacles){
          if(x>o.l-bs*.4&&x<o.r+bs*.4&&y>o.t-bs*.4&&y<o.b+bs*.4)score+=35;
        }
        for(const other of items){
          if(other!==it&&other.x!=null){
            const d=Math.hypot(x-other.x,y-other.y);
            if(d<bs*.85)score+=(bs*.85-d)*.6;
          }
        }
      }
      if(!best||score<best.score)best={it,start,end,score};
    }

    let coin=best.it,released=best.it;
    let swap=false;
    if(items.length>3){
      // Alternate retrieving the released coin and exchanging it for a floating one.
      swap=sc.catchSwapNext==null?true:sc.catchSwapNext;
      sc.catchSwapNext=!swap;
    }
    if(swap){
      const floating=items.filter(it=>it.hold<0);
      let target=null,bestScore=Infinity;
      for(const f of floating){
        const a=Math.atan2(f.y-released.y,f.x-released.x);
        const score=angleDiff(a,angle)*45+Math.random()*35
          -(f.key===sc.catchLastFloating?-40:0)
          -Math.min(30000,(sc.coinClock||0)-(f.coinSince||0))*.001;
        if(score<bestScore){bestScore=score;target=f;}
      }
      if(target){
        coin=target;
        const j=released.hold,f=target.floatSlot;
        released.hold=-1;released.floatSlot=f;released.coinSince=sc.coinClock||0;
        coin.hold=j;coin.floatSlot=-1;coin.coinSince=sc.coinClock||0;
        sc.catchLastFloating=coin.key;
        sc.coinSwaps=(sc.coinSwaps||0)+1;
      }else swap=false;
    }

    const mapping=heldMap(sc);
    const slot=items.length<3?items.indexOf(coin):coin.hold;
    const owner=mapping[slot];
    const home=swap?[released.x,released.y]:[coin.x,coin.y];
    const target=swap?[coin.x,coin.y]:best.end;
    const targetAngle=Math.atan2(target[1]-g.cy,target[0]-g.cx);
    const angles=catchAngles(sc,g);
    const occupied=new Set(mapping);
    if(sc.event&&sc.eventEl&&sc.eventBorrow!=null)occupied.add(sc.eventBorrow);
    let arm=owner;
    // Most catches borrow a free arm facing the drifting coin; shorter ones sometimes use the holder.
    const useOwner=kind==="short"?Math.random()<.45:Math.random()<.18;
    if(!useOwner){
      let scoreBest=Infinity;
      for(let i=0;i<8;i++){
        if(occupied.has(i))continue;
        const a=angles[i]*Math.PI/180;
        let score=angleDiff(a,targetAngle)*65+Math.random()*24;
        if(i===sc.catchLastArm)score+=48;
        if(sc.catchPrevArm===i)score+=18;
        if(score<scoreBest){scoreBest=score;arm=i;}
      }
    }
    if(sc.reach&&sc.reach.active&&sc.reach.active.i===arm)stopReach(sc);

    if(sc.reach&&sc.reach.active&&sc.reach.active.chart&&sc.reach.active.i===arm)stopReach(sc);
    const borrowed=arm!==owner;
    const driftEnd=kind==="short"?rand(.85,1.15):kind==="medium"?rand(1.05,1.35):rand(1.25,1.5);
    const reachEnd=driftEnd+(kind==="long"?1.15:kind==="medium"?.95:.75);
    const wrapEnd=reachEnd+.43;
    const returnEnd=wrapEnd+(kind==="long"?1.65:1.25);
    const duration=returnEnd+(borrowed?.55:0);
    sc.catching={coin,released,swap,owner,arm,borrowed,dir,kind,distance,start:sc.catchClock,
      fromHome:home.slice(),fromReleased:[released.x,released.y],fromCoin:[coin.x,coin.y],
      delta:[best.end[0]-best.start[0],best.end[1]-best.start[1]],
      dx:Math.cos(angle),dy:Math.sin(angle),lim,k,
      driftEnd,reachEnd,wrapEnd,returnEnd,duration,
      drag:rand(1.05,1.65),spin:(Math.random()<.5?-1:1)*rand(14,32),
      side:Math.random()<.5?-1:1,ph:rand(0,Math.PI*2),phase:"release",
      miss:Math.random()<.2,aroundSide:home[0]<g.cx?-1:1};
    if(sc.catching.miss){
      const c=sc.catching;
      c.reachEnd+=1.05;c.wrapEnd+=1.05;c.returnEnd+=1.05;c.duration+=1.05;
    }
    sc.catching.wrapEnd+=.12;sc.catching.returnEnd+=.12;sc.catching.duration+=.12;
    sc.catchPrevArm=sc.catchLastArm;sc.catchLastArm=arm;sc.catchLastCoin=released.key;
    slipStats.started++;
    const doubleNext=!sc.catchWasDouble&&Math.random()<.25;
    sc.catchWasDouble=sc.catchFollow||false;
    const wasFollow=!!sc.catchFollow;
    scheduleCatch(sc,doubleNext&&!wasFollow);
  }

  function ensureCatchLayers(sc){
    if(!sc.catchArm||!sc.catchArm.isConnected){
      sc.catchArm=makeArm();
      sc.catchArm.classList.add("ol-catch-arm");
      sc.under.querySelector("svg").appendChild(sc.catchArm);
      setStyle(sc.catchArm,"display","none");
    }
    if(!sc.catchGrip||!sc.catchGrip.isConnected){
      sc.catchGrip=svg("svg",{class:"ol-svg ol-catch-grip"});
      sc.catchGripArm=makeArm();
      sc.catchGrip.appendChild(sc.catchGripArm);
      sc.layer.appendChild(sc.catchGrip);
      setStyle(sc.catchGrip,"display","none");
    }
  }

  function catchArmCurve(sc,g,c,target,rootAngle,curl,wave,wrap,bs,activeArm=false,armIndex=0){
    const [x0,y0]=crownPoint(sc,armIndex);
    const t=c?(sc.catchClock-c.t0)/1000:0;
    const side=c?c.side:1;

    function base(end,fold){
      const dx=end[0]-x0,dy=end[1]-y0,len=Math.hypot(dx,dy)||1;
      const nx=-dy/len,ny=dx/len;
      const toward=Math.atan2(y0-end[1],x0-end[0]);
      const entry=toward+side*.65;
      const radius=bs*.56;
      const ex=end[0]+Math.cos(entry)*radius;
      const ey=end[1]+Math.sin(entry)*radius;
      let bend=side*(7+fold*24);
      const mx=(x0+end[0])/2,my=(y0+end[1])/2;
      const hc=Math.hypot((mx-g.cx)/(g.w*.72),(my-g.cy)/(g.h*.72));
      if(hc<1.25){
        // Choose the shorter route around the side of the head.
        const leftCost=Math.abs(end[0]-(g.cx-g.w*.7));
        const rightCost=Math.abs(end[0]-(g.cx+g.w*.7));
        const aroundSide=c&&c.aroundSide?c.aroundSide:(leftCost<rightCost?-1:1);
        const desiredX=g.cx+aroundSide*g.w*.72;
        const desiredY=g.cy+g.w*.18;
        const projection=(desiredX-mx)*nx+(desiredY-my)*ny;
        bend=lerp(bend,projection,clamp((1.25-hc)/.4,0,1)*.8);
      }
      const c1=[x0+(ex-x0)*.27+nx*bend,y0+(ey-y0)*.27+ny*bend+5];
      const c2=[lerp(x0,ex,.73)-nx*(bend*.30+fold*16),lerp(y0,ey,.73)-ny*(bend*.30+fold*16)+7];
      const out=[];
      for(let i=0;i<=26;i++){
        const u=i/26,m=1-u;
        out.push([
          m*m*m*x0+3*m*m*u*c1[0]+3*m*u*u*c2[0]+u*u*u*ex,
          m*m*m*y0+3*m*m*u*c1[1]+3*m*u*u*c2[1]+u*u*u*ey
        ]);
      }
      return out;
    }

    let pts=base(target,curl);
    let endTarget=target;
    const dx=target[0]-x0,dy=target[1]-y0,len=Math.hypot(dx,dy)||1;
    const nx=-dy/len,ny=dx/len;

    if(activeArm&&c){
      if(c.phase==="reach"&&c.reachStart&&c.reachGoal){
        // The bend originates at the base and travels along the arm toward the tip.
        const p=c.reachProgress||0;
        const retry=c.miss&&(t-c.driftEnd)/(c.reachEnd-c.driftEnd)>=.69;
        const from=base(c.reachStart,retry ? .55 : .95);
        const to=base(c.reachGoal,(c.miss&&p>=1)?curl:.08);
        for(let i=1;i<=26;i++){
          const u=i/26;
          const local=smooth(clamp((p-u*.43)/.57,0,1));
          const front=lerp(-.05,1.12,p);
          const bend=Math.exp(-Math.pow((u-front)/.17,2))*Math.sin(Math.PI*u)*Math.sin(Math.PI*p);
          const amp=Math.min(42,12+Math.hypot(c.reachGoal[0]-x0,c.reachGoal[1]-y0)*.16);
          pts[i]=[
            lerp(from[i][0],to[i][0],local)+nx*side*bend*amp,
            lerp(from[i][1],to[i][1],local)+ny*side*bend*amp
          ];
        }
        endTarget=target;
      }else if(c.phase==="return"){
        // Fetching motion: form a bend in the middle, then pull the coin toward the body.
        const u=c.returnProgress||0;
        // The pseudo-joint forms before the coin is pulled in and relaxes only near the body.
        const joint=smooth(clamp(u/.28,0,1))*(1-smooth(clamp((u-.68)/.32,0,1)));
        const amount=joint*Math.min(62,22+Math.hypot(c.returnFrom[0]-x0,c.returnFrom[1]-y0)*.23);
        for(let i=1;i<26;i++){
          const v=i/26;
          const j=.48+.10*u;
          const shape=v<j?Math.sin((v/j)*Math.PI*.5):Math.sin(((1-v)/(1-j))*Math.PI*.5);
          const rounded=Math.pow(Math.max(0,shape),1.35);
          pts[i][0]+=nx*side*amount*rounded;
          pts[i][1]+=ny*side*amount*rounded;
        }
      }else{
        for(let i=1;i<26;i++){
          const u=i/26;
          const off=Math.sin(Math.PI*u)*wave*Math.sin(u*5-t*6);
          pts[i][0]+=nx*off;pts[i][1]+=ny*off;
        }
      }
    }

    // Keep the arm itself outside the face; the head remains an unchanged layer above its root.
    pts=anatomyPoints(sc,armIndex,pts);

    const ex=pts[26][0],ey=pts[26][1];
    const toward=Math.atan2(y0-endTarget[1],x0-endTarget[0]);
    const entry=Math.atan2(ey-endTarget[1],ex-endTarget[0]);
    const radius=bs*.56;
    const prev=pts[24];
    let tangent=Math.atan2(ey-prev[1],ex-prev[0]);
    const hook=[[ex,ey]];

    // Open tip probes toward the coin with a changing distal curl.
    const probe=[[ex,ey]];
    let px=ex,py=ey,ang=tangent;
    const toCoin=Math.atan2(endTarget[1]-ey,endTarget[0]-ex);
    const signed=Math.atan2(Math.sin(toCoin-ang),Math.cos(toCoin-ang));
    const probeDir=Math.abs(signed)>.15?(signed>0?1:-1):side;
    for(let i=1;i<=16;i++){
      const u=i/16;
      const probeAngle=signed*.045+probeDir*(.015+curl*.105)+.018*Math.sin(t*7-u*4);
      ang+=probeAngle;
      const step=bs*(.070-.022*u);
      px+=Math.cos(ang)*step;py+=Math.sin(ang)*step;
      probe.push([px,py]);
    }

    // Coil most of the way around the coin; the entry angle is measured at the actual tip.
    const startAngle=Math.hypot(ex-endTarget[0],ey-endTarget[1])>1?entry:toward+side*.65;
    const tangentA=startAngle+Math.PI/2;
    const tangentB=startAngle-Math.PI/2;
    const coilDir=angleDiff(tangent,tangentA)<angleDiff(tangent,tangentB)?1:-1;
    if(activeArm&&c){
      if(wrap<=.001)c.coilDir=coilDir;
    }
    const direction=activeArm&&c&&c.coilDir?c.coilDir:coilDir;
    for(let i=1;i<=16;i++){
      const u=i/16;
      const a=startAngle+direction*u*(1.1+4.15*wrap);
      const rr=lerp(Math.hypot(ex-endTarget[0],ey-endTarget[1]),radius,u)-u*bs*.025*wrap;
      const cx=endTarget[0]+Math.cos(a)*rr;
      const cy=endTarget[1]+Math.sin(a)*rr;
      hook.push([lerp(probe[i][0],cx,wrap),lerp(probe[i][1],cy,wrap)]);
    }
    return {pts:pts.concat(hook.slice(1)),hook};
  }

  function applyCatchEyes(sc){
    const lid=sc.blinkLid==null?1:sc.blinkLid,cy=178;
    const gaze=sc.catchGaze;
    const blinkTr=lid===1?"":"translate(0 "+(cy*(1-lid)).toFixed(3)+") scale(1 "+lid.toFixed(3)+")";
    const look=gaze&&(gaze.x||gaze.y)?"translate("+(gaze.x*18).toFixed(2)+" "+(gaze.y*14).toFixed(2)+") ":"";
    for(const e of sc.blinkEls||[])attr(e,"transform",look+blinkTr);
  }

  function updateCatchGaze(sc,g,now,rm){
    const c=sc.catching;
    const prev=sc.catchGaze||{x:0,y:0,at:now};
    const dt=clamp(now-prev.at,0,100);
    let tx=0,ty=0;
    if(c&&!rm){
      const t=(sc.catchClock-c.start)/1000;
      // First watch the released coin, then track the coin the arm is trying to catch.
      let look=c.swap&&t<c.driftEnd*.65?c.released:c.coin;
      const dx=(c.lookX??look.x??g.cx)-g.cx,dy=(c.lookY??look.y??g.cy)-g.cy;
      const l=Math.hypot(dx,dy)||1;
      const strength=Math.min(1,l/(g.w*.9));
      tx=dx/l*strength;ty=dy/l*strength;
    }else if(!rm&&sc.name==="shift"&&pnlVisit.active&&pnlVisit.p){
      const p=pnlVisit.p;
      const dx=p.l+p.w/2-g.cx,dy=p.t+p.h*.4-g.cy,l=Math.hypot(dx,dy)||1;
      tx=dx/l;ty=dy/l*.8;
    }
    if(!rm&&sc.reach&&sc.reach.active&&sc.reach.active.chart){
      const a=sc.reach.active,card=chartCard(a);
      if(card){
        const b=card.getBoundingClientRect(),h=sc.headEl.getBoundingClientRect();
        const dx=b.left+b.width/2-(h.left+h.width/2),dy=b.top+b.height/2-(h.top+h.height/2);
        const l=Math.hypot(dx,dy)||1;
        const weight=a.t<2.85?smooth(clamp(a.t/.35,0,1)):1-smooth(clamp((a.t-2.85)/1.35,0,1));
        tx=lerp(tx,dx/l,weight);ty=lerp(ty,dy/l,weight);
      }
    }
    const a=rm?1:1-Math.exp(-dt/180);
    const x=lerp(prev.x,tx,a),y=lerp(prev.y,ty,a);
    sc.catchGaze={x,y,at:now};
    if(Math.abs(x)<.003&&Math.abs(y)<.003&&!c){
      if(sc.catchGazeApplied){
        sc.headEl.style.removeProperty("translate");
        sc.headEl.style.removeProperty("rotate");
        sc.headEl.style.removeProperty("scale");
        sc.catchGazeApplied=false;
      }
      sc.catchGaze.x=0;sc.catchGaze.y=0;
      return;
    }
    setStyle(sc.headEl,"translate",(x*g.w*.065).toFixed(2)+"px "+(y*g.h*.045).toFixed(2)+"px");
    setStyle(sc.headEl,"rotate",(x*4).toFixed(2)+"deg");
    // Slight foreshortening gives the impression that the head turns in depth.
    setStyle(sc.headEl,"scale",(1-Math.abs(x)*.045).toFixed(3)+" 1");
    sc.catchGazeApplied=true;
  }

  function catchOverlay(sc,g,bs,c,coinPos,coinTilt,path,hookPath){
    const bounds=catchBounds(sc,g);
    const ox=g.sr.left+sc.rootEl.clientLeft*g.sx,oy=g.sr.top+sc.rootEl.clientTop*g.sy;
    const coins=[{it:c.coin,p:coinPos,tilt:coinTilt}];
    if(c.swap)coins.push({it:c.released,p:[c.released.x,c.released.y],tilt:c.releasedTilt||0});
    const outsidePoint=p=>p[0]<bounds.L+bs||p[0]>bounds.R-bs||p[1]<bounds.T+bs||p[1]>bounds.B-bs;
    const needed=coins.some(q=>outsidePoint(q.p))||path.points.some(outsidePoint);
    if(!needed){
      if(sc.catchOutside)setStyle(sc.catchOutside,"display","none");
      return;
    }
    if(!sc.catchOutside){
      const box=el("div","ol-catch-outside");
      box.setAttribute("aria-hidden","true");
      const s=svg("svg",{class:"ol-catch-outside-svg"});
      const cp=svg("clipPath",{id:"ol-catch-clip-"+sc.name,clipPathUnits:"userSpaceOnUse"});
      const clip=svg("path",{"clip-rule":"evenodd"});
      cp.appendChild(clip);
      const defs=svg("defs",{});defs.appendChild(cp);s.appendChild(defs);
      const group=svg("g",{"clip-path":"url(#ol-catch-clip-"+sc.name+")"});
      const transform=svg("g",{});
      const arm=makeArm(),grip=makeArm();
      transform.append(arm,grip);group.appendChild(transform);s.appendChild(group);
      box.appendChild(s);
      const coinBox=el("div","ol-catch-outside-coins");
      box.appendChild(coinBox);
      document.body.appendChild(box);
      sc.catchOutside=box;
      sc.catchOut={s,clip,transform,arm,grip,coinBox};
    }
    const out=sc.catchOut,W=window.innerWidth,H=window.innerHeight;
    attr(out.s,"width",W);attr(out.s,"height",H);
    attr(out.s,"viewBox","0 0 "+W+" "+H);
    const l=ox+bounds.L*g.sx,t=oy+bounds.T*g.sy,r=ox+bounds.R*g.sx,b=oy+bounds.B*g.sy;
    const d="M0 0H"+W+"V"+H+"H0Z M"+l+" "+t+"H"+r+"V"+b+"H"+l+"Z";
    attr(out.clip,"d",d);
    attr(out.transform,"transform","matrix("+g.sx+" 0 0 "+g.sy+" "+ox+" "+oy+")");
    setCatchPath(out.arm,path.ribbon);
    if(hookPath)setCatchPath(out.grip,hookPath);else setStyle(out.grip,"display","none");

    // Show the outside portion of each coin without changing the original stacking context.
    const key=coins.map(q=>q.it.key+":"+q.it.b.dataset.pnl).join("|");
    if(out.key!==key||out.c!==c){
      out.coinBox.innerHTML="";
      out.clones=coins.map(q=>{
        const clone=q.it.b.cloneNode(true);
        clone.removeAttribute("id");
        clone.style.zIndex="";
        clone.style.transformOrigin="0 0";
        out.coinBox.appendChild(clone);
        return clone;
      });
      out.key=key;out.c=c;
    }
    out.coinBox.style.clipPath='path(evenodd, "'+d+'")';
    coins.forEach((q,i)=>{
      const clone=out.clones[i];
      clone.style.transform="translate("+(ox+q.p[0]*g.sx).toFixed(2)+"px,"+(oy+q.p[1]*g.sy).toFixed(2)+"px) scale("+g.sx+","+g.sy+") rotate("+q.tilt.toFixed(2)+"deg) translate("+(-bs/2)+"px,"+(-bs/2)+"px)";
    });
    setStyle(sc.catchOutside,"display","block");
  }

  function drawCatch(sc,g,now,rm,bs){
    if(sc.catchClock==null)sc.catchClock=0;
    const dt=sc.catchLast==null?0:clamp(now-sc.catchLast,0,100);
    sc.catchLast=now;
    if(!rm)sc.catchClock+=dt;
    if(sc.catchNext==null)sc.catchNext=sc.catchClock+rand(6000,14000);
    const items=sc.items||[];
    if(rm||!items.length){
      if(sc.catching)clearCatch(sc);
      return;
    }
    if(sc.catching&&(!items.includes(sc.catching.coin)||!items.includes(sc.catching.released)))clearCatch(sc);
    if(!sc.catching&&sc.catchClock>=sc.catchNext){
      if(sc.name==="shift"&&(pnlVisit.active||pnlDue()))sc.catchNext=sc.catchClock+2000;
      else startCatch(sc,g,bs);
    }
    // Existing rotations must not overlap this animation.
    const c=sc.catching;
    if(!c)return;
    ensureCatchLayers(sc);
    const t=(sc.catchClock-c.start)/1000;
    c.t0=c.start;
    const item=c.coin,released=c.released;
    const home=[item.x,item.y];
    const limit=p=>[
      clamp(p[0],Math.min(c.lim.l,c.lim.r),Math.max(c.lim.l,c.lim.r)),
      clamp(p[1],Math.min(c.lim.t,c.lim.b),Math.max(c.lim.t,c.lim.b))];
    const travel=(1-Math.exp(-c.drag*t))/(1-Math.exp(-c.drag*c.reachEnd));
    const bob=Math.min(1,t*2);
    const buoyancy=Math.min(t,2.5)*2.2*c.k;
    const drift=limit([
      c.fromReleased[0]+c.delta[0]*travel+Math.sin(t*2.4+c.ph)*2*c.k*bob-Math.sin(c.ph)*2*c.k*bob,
      c.fromReleased[1]+c.delta[1]*travel-buoyancy+Math.sin(t*3.5+c.ph)*2.6*c.k*bob-Math.sin(c.ph)*2.6*c.k*bob
    ]);

    const angles=catchAngles(sc,g);
    const catchRoot=(angles[c.arm]||0)*Math.PI/180;
    const ownerRoot=(angles[c.owner]||0)*Math.PI/180;
    const restAngle=catchRoot;
    const rest=[g.cx+Math.cos(restAngle)*g.w*.95,g.cy+Math.sin(restAngle)*g.w*.95];
    const ownerRest=[g.cx+Math.cos(ownerRoot)*g.w*.78,g.cy+Math.sin(ownerRoot)*g.w*.78];

    let target;
    if(c.swap){
      target=[c.fromCoin[0]+(released.x-c.fromCoin[0])*0,
              c.fromCoin[1]];
      // Track the floating coin's current position before the catch.
      target=[item.x+Math.sin(t*2+c.ph)*3*c.k*bob,item.y-Math.min(t,2)*2*c.k];
      if(t<c.reachEnd)c.contact=target.slice();
    }else target=drift;

    let coinPos,armPos,curl=.2,wrap=0,wave=0;
    if(t<c.driftEnd){
      c.phase="release";
      const u=smooth(t/c.driftEnd);
      coinPos=c.swap?target:drift;
      if(c.borrowed)armPos=rest;
      else armPos=[lerp(c.fromHome[0],ownerRest[0],u*.7),lerp(c.fromHome[1],ownerRest[1],u*.7)];
      curl=.15+.8*u;
      wave=3;
    }else if(t<c.reachEnd){
      c.phase="reach";
      const u=(t-c.driftEnd)/(c.reachEnd-c.driftEnd);
      const start=c.borrowed?rest:[lerp(c.fromHome[0],ownerRest[0],.7),lerp(c.fromHome[1],ownerRest[1],.7)];
      coinPos=c.swap?target:drift;
      c.reachStart=start;c.reachGoal=coinPos.slice();c.reachProgress=u;c.retry=0;
      curl=.95*(1-smooth(u*1.1))+.08;
      wave=Math.sin(Math.PI*u)*(c.kind==="long"?15:c.kind==="medium"?11:7);
      armPos=coinPos.slice();
      if(c.miss){
        const dx=coinPos[0]-g.cx,dy=coinPos[1]-g.cy,l=Math.hypot(dx,dy)||1;
        const ux=dx/l,uy=dy/l,nx=-uy*c.side,ny=ux*c.side;
        const miss=[coinPos[0]+nx*bs*.90+ux*bs*.20,coinPos[1]+ny*bs*.90+uy*bs*.20];
        const back=[coinPos[0]+nx*bs*.30-ux*bs*1.15,coinPos[1]+ny*bs*.30-uy*bs*1.15];
        if(u<.45){
          c.reachProgress=u/.45;c.reachGoal=miss;
          curl=.95*(1-smooth(c.reachProgress*1.1))+.08;
        }else if(u<.56){
          const q=(u-.45)/.11;
          c.reachProgress=1;c.reachGoal=miss;
          curl=.08+.45*Math.sin(Math.PI*q);
        }else if(u<.69){
          const q=smooth((u-.56)/.13);
          c.reachProgress=1;
          c.reachGoal=[lerp(miss[0],back[0],q),lerp(miss[1],back[1],q)];
          curl=.08+.47*q;
        }else{
          const q=(u-.69)/.31;
          c.reachProgress=q;c.reachStart=back;c.reachGoal=coinPos.slice();
          curl=.55*(1-q)+.08*q;
        }
      }
        }else if(t<c.wrapEnd){
      c.phase="wrap";
      const u=(t-c.reachEnd)/(c.wrapEnd-c.reachEnd);
      coinPos=c.swap?(c.contact||target):drift;
      armPos=coinPos;
      wrap=smooth(u);curl=.08*(1-u);
    }else if(t<c.returnEnd){
      c.phase="return";
      if(!c.caught){c.caught=true;slipStats.caught++;c.returnFrom=(c.swap?(c.contact||target):drift).slice();}
      const u=(t-c.wrapEnd)/(c.returnEnd-c.wrapEnd);
      const e=smooth(clamp((u-.12)/.88,0,1));
      const a=c.returnFrom;
      const dx=home[0]-a[0],dy=home[1]-a[1],l=Math.hypot(dx,dy)||1;
      const arc=Math.sin(Math.PI*e)*(c.kind==="long"?18:9);
      coinPos=limit([lerp(a[0],home[0],e)-dy/l*arc*c.side,
                     lerp(a[1],home[1],e)+dx/l*arc*c.side]);
      // Avoid carrying the coin across the octopus face.
      const hx=(coinPos[0]-g.cx)/(g.w*.62+bs*.3),hy=(coinPos[1]-g.cy)/(g.h*.62+bs*.3);
      const hd=Math.hypot(hx,hy);
      if(hd<1&&hd>.001){
        coinPos=[g.cx+hx/hd*(g.w*.62+bs*.3),g.cy+hy/hd*(g.h*.62+bs*.3)];
      }
      armPos=coinPos;
      wrap=1-smooth((u-.82)/.18);
      curl=.12+.25*Math.sin(Math.PI*u);
      wave=3*Math.sin(Math.PI*u);
    }else{
      c.phase="handover";
      const u=clamp((t-c.returnEnd)/Math.max(.001,c.duration-c.returnEnd),0,1);
      coinPos=home;wrap=0;curl=.2+.6*Math.sin(Math.PI*u);
      armPos=[lerp(home[0],rest[0],smooth(u)),lerp(home[1],rest[1],smooth(u))];
    }

    let wobble=0;
    if(t>=c.reachEnd&&t<c.returnEnd){
      const since=t-c.reachEnd;
      const fade=smooth(clamp(since/.18,0,1))*(1-smooth(clamp((t-(c.returnEnd-.35))/.35,0,1)));
      const pull=c.phase==="return"?.65+.35*Math.sin(Math.PI*(t-c.wrapEnd)/(c.returnEnd-c.wrapEnd)):.55;
      wobble=Math.sin(since*12.5+c.ph)*fade*pull*Math.exp(-since*.18);
      const dx=coinPos[0]-g.cx,dy=coinPos[1]-g.cy,l=Math.hypot(dx,dy)||1;
      coinPos=[coinPos[0]-dy/l*wobble*bs*.075,coinPos[1]+dx/l*wobble*bs*.075];
      armPos=coinPos.slice();
    }
    if(c.phase==="return")c.returnProgress=(t-c.wrapEnd)/(c.returnEnd-c.wrapEnd);
    const spin=c.spin*Math.sin(Math.PI*clamp(t/c.returnEnd,0,1))*(t<c.reachEnd?1:.65);
    const coinTilt=spin+Math.sin(t*4+c.ph)*3*Math.sin(Math.PI*clamp(t/c.duration,0,1))+wobble*11;
    item.x=coinPos[0];item.y=coinPos[1];
    setStyle(item.b,"transform","translate3d("+(coinPos[0]-bs/2).toFixed(2)+"px,"+(coinPos[1]-bs/2).toFixed(2)+"px,0) rotate("+coinTilt.toFixed(2)+"deg)");
    setStyle(item.b,"zIndex","3");
    item.b.classList.toggle("ol-slipped",t<c.reachEnd);
    item.b.dataset.coinState=t<c.reachEnd?(c.swap?"floating":"released"):"held";

    if(c.swap){
      const floatHome=[released.x,released.y];
      const u=smooth((t-c.driftEnd)/(c.returnEnd-c.driftEnd));
      const p=u<=0?drift:coinArc(g,drift,floatHome,u,12);
      released.x=p[0];released.y=p[1];
      c.releasedTilt=-c.spin*.7*Math.sin(Math.PI*clamp(t/c.returnEnd,0,1));
      setStyle(released.b,"transform","translate3d("+(p[0]-bs/2).toFixed(2)+"px,"+(p[1]-bs/2).toFixed(2)+"px,0) rotate("+c.releasedTilt.toFixed(2)+"deg)");
      released.b.classList.add("ol-slipped");
      released.b.dataset.coinState="released";
      setStyle(released.arm,"display","none");
      released.arm.removeAttribute("data-arm");
    }

    const width=13*clamp(g.w/88,.85,1.35)*(1-(c.kind==="long"?.18:0)*Math.sin(Math.PI*clamp(t/c.duration,0,1)));
    const rootAngle=c.borrowed?catchRoot:lerp(ownerRoot,ownerRoot+Math.atan2(Math.sin(Math.atan2(armPos[1]-g.cy,armPos[0]-g.cx)-ownerRoot),Math.cos(Math.atan2(armPos[1]-g.cy,armPos[0]-g.cx)-ownerRoot))*.35,Math.sin(Math.PI*clamp(t/c.duration,0,1)));
    let curve=catchArmCurve(sc,g,c,armPos,rootAngle,curl,wave,wrap,bs,true,c.arm);
    let pts=curve.pts;
    // Blend into the normal holding pose at the beginning and end.
    const normal=item.arm;
    if(!c.borrowed&&normal.last){
      const begin=1-smooth(t/.35);
      const end=smooth((t-(c.returnEnd-.3))/.3);
      const blend=Math.max(begin,end);
      if(blend>0){
        const a=normal.last,normalPts=sampleArm(a,pts.length);
        pts=pts.map((p,i)=>[lerp(p[0],normalPts[i][0],blend),lerp(p[1],normalPts[i][1],blend)]);
      }
    }
    const body=catchRibbon(pts,lerp(width,13*clamp(g.w/88,.85,1.35),wrap<.01&&t>c.returnEnd-.1?1:0),coinPos);
    if(c.borrowed){
      setCatchPath(sc.catchArm,body);
      attr(sc.catchArm,"data-arm",c.arm);
      let ownerPos;
      if(t<c.returnEnd-.65){
        const u=smooth(t/.65);
        ownerPos=[lerp(c.fromHome[0],ownerRest[0],u),lerp(c.fromHome[1],ownerRest[1],u)];
      }else if(t<c.returnEnd){
        const u=smooth((t-(c.returnEnd-.65))/.65);
        ownerPos=[lerp(ownerRest[0],home[0],u),lerp(ownerRest[1],home[1],u)];
      }else ownerPos=home;
      const ownerCurve=catchArmCurve(sc,g,c,ownerPos,ownerRoot,t<c.returnEnd-.65?.85:.15,1,0,bs,false,c.owner);
      let ownerPts=ownerCurve.pts;
      const begin=1-smooth(t/.35),end=smooth((t-c.returnEnd)/.25);
      const blend=Math.max(begin,end);
      if(blend>0&&normal.last){
        const np=sampleArm(normal.last,ownerPts.length);
        ownerPts=ownerPts.map((p,i)=>[lerp(p[0],np[i][0],blend),lerp(p[1],np[i][1],blend)]);
      }
      setCatchPath(item.arm,catchRibbon(ownerPts,13*clamp(g.w/88,.85,1.35)));
      attr(item.arm,"data-arm",c.owner);
    }else{
      setStyle(sc.catchArm,"display","none");
      setCatchPath(item.arm,body);
      attr(item.arm,"data-arm",c.owner);
    }

    let hookPath=null;
    if(wrap>.02){
      // The tip is drawn over the coin edge so the grip is visibly wrapped around it.
      // First part passes behind the coin; the remaining coil crosses its outer edge in front.
      const index=Math.max(26,pts.length-17+(wrap>.55?5:0));
      hookPath=catchRibbon(pts.slice(index),6.8*clamp(g.w/88,.85,1.35),coinPos,true);
      attr(sc.catchGrip,"viewBox","0 0 "+g.W+" "+g.H);
      setCatchPath(sc.catchGripArm,hookPath);
      setStyle(sc.catchGrip,"display","block");
    }else setStyle(sc.catchGrip,"display","none");

    c.lookX=c.swap&&t<c.driftEnd*.65?released.x:coinPos[0];
    c.lookY=c.swap&&t<c.driftEnd*.65?released.y:coinPos[1];
    catchOverlay(sc,g,bs,c,coinPos,coinTilt,{points:pts,ribbon:body},hookPath);

    if(t>=c.duration){
      slipStats.completed++;
      if(c.catchFollow||sc.catchFollow)sc.catchNext=sc.catchClock+rand(450,1100);
      clearCatch(sc);
    }
  }

  function sampleArm(a,count){
    const pts=[];
    for(let i=0;i<count;i++){
      const u=i/(count-1),m=1-u;
      pts.push([m*m*m*a[0]+3*m*m*u*a[2]+3*m*u*u*a[4]+u*u*u*a[6],
                m*m*m*a[1]+3*m*m*u*a[3]+3*m*u*u*a[5]+u*u*u*a[7]]);
    }
    return pts;
  }

  // Background coral reef. One visible canvas per scene; static scenery is cached offscreen.
  function pnlRect(){
    const root=document.getElementById("kbot"),p=document.getElementById("dayv");
    if(!root||!p||p.parentNode!==root||!p.getClientRects().length)return null;
    // Use the rendered rectangle: the phone plaque is centered with a CSS transform.
    const a=root.getBoundingClientRect(),b=p.getBoundingClientRect();
    const sx=a.width/(root.offsetWidth||a.width)||1,sy=a.height/(root.offsetHeight||a.height)||1;
    const l=(b.left-a.left)/sx-root.clientLeft,t=(b.top-a.top)/sy-root.clientTop;
    const w=b.width/sx,h=b.height/sy;
    return {l,t,r:l+w,b:t+h,w,h};
  }
  let pnlVisit={active:false,clock:0,next:null,completed:0,swim:0,grip:0,perch:0,dir:-1,phase:"home"};

  function pnlDue(){
    const v=pnlVisit,sc=scenes[0];
    return !reduced()&&!v.active&&v.next!=null&&v.clock>=v.next&&!!pnlRect()&&!!sc&&visible(sc)&&!!sc.visible&&!sleeping;
  }
  function roamObstacles(sc,s,p,hs){
    const a=sc.rootEl.getBoundingClientRect();
    const sx=a.width/(sc.rootEl.offsetWidth||a.width)||1,sy=a.height/(sc.rootEl.offsetHeight||a.height)||1;
    const list=[];
    for(const e of sc.rootEl.querySelectorAll(".kb-hotb")){
      const b=e.getBoundingClientRect();if(!b.width||!b.height)continue;
      list.push({l:(b.left-a.left)/sx-hs*.43,r:(b.right-a.left)/sx+hs*.43,
        t:(b.top-a.top)/sy-hs*.43,b:(b.bottom-a.top)/sy+hs*.43});
    }
    list.push({l:p.l-hs*.48,r:p.r+hs*.48,t:p.t-hs*.5,b:p.b+hs*.48});
    return list;
  }
  function inObstacle(x,y,o){return x>o.l&&x<o.r&&y>o.t&&y<o.b;}
  function roamDestination(v,sc,s,p,hs,from){
    const obs=roamObstacles(sc,s,p,hs);
    const minX=hs*.5+8,maxX=Math.max(minX,s.w-hs*.5-8);
    const minY=hs*.5+5,maxY=Math.max(minY,s.h-hs*.62-8);
    let best=null,bestScore=-Infinity;
    for(let k=0;k<70;k++){
      const q=[rand(minX,maxX),rand(minY,maxY)];
      if(obs.some(o=>inObstacle(q[0],q[1],o)))continue;
      const d=Math.hypot((q[0]-from[0])/Math.max(1,s.w),(q[1]-from[1])/Math.max(1,s.h));
      const score=rand(0,1)+Math.min(d,.65)*1.4-(d<.22?2:0);
      if(score>bestScore){bestScore=score;best=q;}
    }
    return best||[clamp(s.w*.7,minX,maxX),minY];
  }
  function startRoam(v,sc,s,p,hs){
    const ro=v.roam,from=[ro.x,ro.y];
    const to=roamDestination(v,sc,s,p,hs,from);
    const path=[from];
    const block={l:p.l-hs*.5,r:p.r+hs*.5,t:p.t-hs*.5,b:p.b+hs*.5};
    let crosses=false;
    for(let k=1;k<20;k++){
      const u=k/20;
      if(inObstacle(lerp(from[0],to[0],u),lerp(from[1],to[1],u),block)){crosses=true;break;}
    }
    if(crosses){
      const above=Math.max(hs*.5+5,p.t-hs*.5-16);
      path.push([from[0],Math.min(from[1],above)],[to[0],Math.min(to[1],above)]);
    }
    path.push(to);
    ro.path=path;ro.index=0;ro.t=0;
    setRoamSegment(ro,s);
  }
  function setRoamSegment(ro,s){
    const a=ro.path[ro.index],b=ro.path[ro.index+1];
    const d=Math.hypot(b[0]-a[0],b[1]-a[1]);
    ro.duration=clamp(d/(s.w<520?32:62),1.2,7.5);
    ro.t=0;
  }
  function updateRoam(v,sc,s,p,hs,baseY,dt){
    if(!sc)return [s.w*.65,baseY];
    if(!v.roam){
      const initial=[clamp(s.w*(s.w<520?.5:.73),hs*.5+5,s.w-hs*.5-5),baseY+(s.w<520?43:12)];
      v.roam={x:initial[0],y:initial[1],path:null,index:0,t:0,duration:1,rest:1.5,moving:0};
    }
    const ro=v.roam;
    const paused=!!(sc.catching||sc.event||(sc.reach&&sc.reach.active&&sc.reach.active.chart));
    if(!paused&&!sleeping){
      if(ro.path){
        ro.t+=dt;
        const a=ro.path[ro.index],b=ro.path[ro.index+1],u=clamp(ro.t/ro.duration,0,1),e=smooth(u);
        ro.x=lerp(a[0],b[0],u);
        ro.y=lerp(a[1],b[1],u)+Math.sin(u*Math.PI)*Math.sin(v.clock/1700)*3;
        // Ease at the beginning and end of each journey.
        ro.x=lerp(a[0],b[0],e);
        ro.y=lerp(a[1],b[1],e)+Math.sin(u*Math.PI)*Math.sin(v.clock/1700)*3;
        if(u>=1){
          ro.index++;
          if(ro.index>=ro.path.length-1){ro.path=null;ro.rest=rand(2.5,6.5);}
          else setRoamSegment(ro,s);
        }
      }else{
        ro.rest-=dt;
        if(ro.rest<=0)startRoam(v,sc,s,p,hs);
      }
    }
    const bobX=Math.sin(v.clock/2300)*3,bobY=Math.sin(v.clock/1700)*2.5;
    if(!Number.isFinite(ro.x)||!Number.isFinite(ro.y)){ro.x=s.w*.6;ro.y=baseY;ro.path=null;}
    ro.x=clamp(ro.x,hs*.5+3,Math.max(hs*.5+3,s.w-hs*.5-3));
    ro.y=clamp(ro.y,hs*.5+2,Math.max(hs*.5+2,s.h-hs*.5-3));
    return [ro.x+bobX,ro.y+bobY];
  }

  function pnlMotion(s){
    const v=pnlVisit,sc=scenes[0],p=pnlRect();
    if(!p){return null;}
    const dt=Math.min(.1,Math.max(0,s.dt/1000));
    const rm=reduced();
    const mob=s.w<520,hs=mob?74:88;
    const baseY=(mob?6:8)+hs/2;
    if(mob)s=Object.assign({},s,{normalY:s.normalY+43});
    if(v.next==null)v.next=v.clock+rand(45000,90000);
    v.clock+=dt*1000;

    // Freely drift between changing resting spots throughout the merged scene.
    if(rm){
      if(v.active){v.active=false;v.phase="home";v.next=v.clock+rand(45000,90000);}
      v.swim=v.grip=v.perch=0;v.tilt=0;v.contract=0;
      return {x:clamp(s.w*.65,hs*.5,s.w-hs*.5)-s.w/2,y:s.normalY,active:false};
    }

    if(!v.active){
      const roam=updateRoam(v,sc,s,p,hs,baseY,dt);
      const home=roam[0]-s.w/2,homeY=roam[1]-baseY;
      if(v.clock>=v.next){
        const checking=sc&&sc.reach&&sc.reach.active&&sc.reach.active.chart;
        const ready=sc&&sc.rootEl&&visible(sc)&&sc.visible&&!sc.catching&&!sc.event&&!s.busy&&!sleeping&&!checking;
        if(ready){
          sc.catchFollow=false;
          Object.assign(v,{active:true,t:0,phase:"out",startX:s.w/2+v.lastX,startY:baseY+v.lastY,
            sit:rand(4.5,6.2),swim:0,grip:0,perch:0,arms:null,tilt:0,contract:0});
          if(!Number.isFinite(v.startX)){v.startX=s.w/2+home;v.startY=baseY+s.normalY;}
          if(sc.reach&&sc.reach.active)stopReach(sc);
        }
      }
      if(!v.active){
        v.lastX=home;v.lastY=homeY;
        return {x:home,y:homeY,active:false};
      }
    }

    v.t+=dt;
    const travel=mob?3.8:4.8;
    const phases=[["out",travel],["reach",1.15],["settle",.95],["sit",v.sit],["release",.8],["back",travel]];
    let t=v.t,phase="done",dur=1;
    for(const [name,d] of phases){
      if(t<d){phase=name;dur=d;break;}
      t-=d;
    }
    if(phase==="done"){
      v.active=false;v.phase="home";v.swim=0;v.grip=0;v.perch=0;v.tilt=0;v.contract=0;
      v.arms=null;v.completed++;v.next=v.clock+rand(45000,90000);
      v.lastX=v.returnTo[0]-s.w/2;v.lastY=v.returnTo[1]-baseY;
      if(sc.catchClock!=null)sc.catchNext=Math.max(sc.catchNext||0,sc.catchClock+rand(1500,3000));
      sc.catchFollow=false;
      return {x:v.lastX,y:v.lastY,active:false};
    }
    if(phase==="back"&&v.phase!=="back"){
      v.backX=v.cx;v.backY=v.cy;
      v.returnTo=roamDestination(v,sc,s,p,hs,[v.backX,v.backY]);
      v.roam={x:v.returnTo[0],y:v.returnTo[1],path:null,index:0,t:0,duration:1,rest:rand(1.5,3.5),moving:0};
    }
    v.phase=phase;
    const u=clamp(t/dur,0,1);
    const seat=[p.l+p.w/2,p.t-hs*.5-1];
    const approach=[seat[0]+(mob?8:28),Math.max(hs*.5+2,seat[1]-24)];
    const jet=q=>{
      const e=smooth(q);
      return e-.018*Math.sin(e*Math.PI*2*4)*Math.sin(Math.PI*e);
    };
    let x=seat[0],y=seat[1],swim=0,grip=0,perch=0,contract=0,dir=-1;
    const pulse=Math.pow(.5+.5*Math.sin(v.t*Math.PI*2/1.15),2);
    if(phase==="out"){
      const e=jet(u);
      x=lerp(v.startX,approach[0],e);
      y=lerp(v.startY,approach[1],e)-Math.sin(Math.PI*u)*12;
      if(v.startY>approach[1]){
        const high=smooth(clamp(u/.4,0,1));
        y=lerp(v.startY,approach[1],high)-Math.sin(Math.PI*u)*12;
      }
      swim=smooth(u/.16)*(1-smooth((u-.78)/.22));
      contract=pulse*swim;dir=approach[0]<v.startX?-1:1;
      perch=smooth((u-.65)/.35);
    }else if(phase==="reach"){
      x=approach[0];y=approach[1]+Math.sin(u*Math.PI)*2;
      grip=smooth(u)*.88;perch=1;
    }else if(phase==="settle"){
      const e=smooth(u);
      x=lerp(approach[0],seat[0],e);y=lerp(approach[1],seat[1],e);
      grip=.88+.12*e;perch=1;
    }else if(phase==="sit"){
      grip=1;perch=1;
      y=seat[1]+Math.sin(t*1.8)*.7;
    }else if(phase==="release"){
      const e=smooth(u);
      x=lerp(seat[0],seat[0]+8,e);y=lerp(seat[1],seat[1]-14,e);
      grip=1-e;perch=1;
    }else if(phase==="back"){
      const e=jet(u);
      const dest=v.returnTo;
      const lift=[v.backX,Math.max(hs*.5+5,p.t-hs*.5-18)];
      // Rise clear of the plaque before swimming across to a new resting spot.
      if(u<.25){
        const q=smooth(u/.25);x=lerp(v.backX,lift[0],q);y=lerp(v.backY,lift[1],q);
      }else{
        const q=jet((u-.25)/.75);
        x=lerp(lift[0],dest[0],q);
        const down=dest[1]>lift[1]?smooth(clamp((q-.45)/.55,0,1)):q;
        y=lerp(lift[1],dest[1],down)-Math.sin(Math.PI*q)*10;
      }
      swim=smooth(u/.18)*(1-smooth((u-.78)/.22));
      contract=pulse*swim;dir=v.returnTo[0]<v.backX?-1:1;
      perch=1-smooth(u/.65);
    }
    x=clamp(x,hs*.5,s.w-hs*.5);
    y=Math.max(hs*.5+1,y);
    const targetTilt=(phase==="out"||phase==="back")?dir*32*swim:0;
    v.tilt=lerp(v.tilt||0,targetTilt,1-Math.exp(-dt*5));
    Object.assign(v,{x,y,cx:x,cy:y,swim,grip,perch,contract,dir,p});
    v.lastX=x-s.w/2;v.lastY=y-baseY;
    return {x:v.lastX,y:v.lastY,active:true,phase,swim,grip,perch,
      tilt:v.tilt,contract,dir,t:v.t,p};
  }

  function pnlPerchCoins(g,n,bs){
    const v=pnlVisit,p=v.p;
    if(!p)return null;
    const mob=g.W<520,cx=p.l+p.w/2,hs=mob?74:88;
    const yy=Math.max(bs*.5+5,p.t-bs*.5-23);
    const span=mob?112:158;
    const left=[clamp(cx-span,bs,g.W-bs),yy];
    const right=[clamp(cx+span,bs,g.W-bs),yy];
    const upper=[clamp(cx,bs,g.W-bs),Math.max(bs,p.t-hs-45)];
    if(n===1)return[right];
    if(n===2)return[left,right];
    return[left,upper,right];
  }

  function pnlArm(i,hubX,hubY,replaced){
    const v=pnlVisit,sc=scenes[0];
    if(!v.active||!v.p)return null;
    const p=v.p,mob=sc.rootEl.clientWidth<520;
    const free=[];
    for(let k=0;k<8;k++)if(!replaced||!replaced[k])free.push(k);
    // Keep a stable assignment; refill only if the set of free arms changes.
    let grips=(v.arms||[]).filter(k=>free.includes(k));
    const half=4;
    if(!v.arms||grips.length!==Math.min(4,free.length)){
      grips=[];
      const left=free.filter(k=>k<4),right=free.filter(k=>k>=4).reverse();
      for(let j=0;j<2;j++){if(left[j]!=null)grips.push(left[j]);if(right[j]!=null)grips.push(right[j]);}
      for(const k of free)if(grips.length<half&&!grips.includes(k))grips.push(k);
      v.arms=grips;
    }
    const hs=mob?74:88,t=v.t||0;
    const side=i<4?-1:1;
    const idx=grips.slice().sort((a,b)=>a-b);
    let leftG=idx.filter(k=>k<4),rightG=idx.filter(k=>k>=4);
    if(grips.includes(i)&&v.grip>.001){
      let sideG,gs=side;
      if(leftG.length===0||rightG.length===0){
        const mid=Math.ceil(idx.length/2);
        leftG=idx.slice(0,mid);rightG=idx.slice(mid);
        gs=leftG.includes(i)?-1:1;
      }
      sideG=gs<0?leftG:rightG;
      const j=sideG.indexOf(i);
      const edge=gs<0?p.l:p.r;
      const ey=p.t+p.h*(j===0?.24:.62)+Math.sin(t*1.6+i)*1.2;
      const ex=edge+gs*(j===0?1:0);
      const bend=Math.sin(Math.PI*clamp(v.grip,0,1))*10;
      return {kind:"grip",weight:v.grip,side:gs,
        root:[hubX+gs*hs*.34,hubY+hs*.18],
        c1:[hubX+gs*hs*(j===0?.85:1.15),p.t-hs*.12-bend],
        c2:[edge+gs*(mob?18:32),ey-(j===0?20:30)],
        end:[edge-gs*2,ey]};
    }
    if(v.swim>.001){
      const spread=(i-3.5)/3.5;
      const len=(mob?75:110)+(i%3)*18;
      const back=-v.dir;
      return {kind:"trail",weight:v.swim,side,
        c1:[hubX+back*len*.28,hubY+12+spread*18],
        c2:[hubX+back*len*.68,hubY+20+spread*32+Math.sin(t*5-i)*5],
        end:[clamp(hubX+back*len,6,sc.rootEl.clientWidth-6),
             clamp(hubY+14+spread*43+Math.sin(t*5.4-i*.8)*8,6,sc.rootEl.clientHeight-6)]};
    }
    if(v.perch>.001){
      // Remaining free arms rest along the upper edge of the plaque.
      const outer=i===0||i===7;
      return {kind:"rest",weight:v.perch,side,
        c1:[hubX+side*hs*.65,p.t-8],
        c2:[hubX+side*hs*1.05,p.t-10],
        end:[clamp(hubX+side*hs*(outer?1.35:1.05),8,sc.rootEl.clientWidth-8),
             p.t-7+Math.sin(t*1.4+i)*2]};
    }
    return null;
  }

  // Apparent positions of the Sun and Moon as seen from Berlin.
  function reefCelestial(d,body){
    const rad=Math.PI/180,deg=180/Math.PI;
    const jd=d.getTime()/86400000+2440587.5,n=jd-2451545;
    let lon,lat=0;
    if(body==="sun"){
      const L=280.460+.9856474*n,M=(357.528+.9856003*n)*rad;
      lon=L+1.915*Math.sin(M)+.020*Math.sin(2*M);
    }else{
      const L=218.316+13.176396*n;
      const M=(134.963+13.064993*n)*rad;
      const F=(93.272+13.229350*n)*rad;
      const D=(297.850+12.190749*n)*rad;
      lon=L+6.289*Math.sin(M)+1.274*Math.sin(2*D-M)+.658*Math.sin(2*D);
      lat=5.128*Math.sin(F)+.281*Math.sin(M+F)+.278*Math.sin(M-F);
    }
    lon*=rad;lat*=rad;
    const eps=(23.439-.00000036*n)*rad;
    const ra=Math.atan2(Math.sin(lon)*Math.cos(eps)-Math.tan(lat)*Math.sin(eps),Math.cos(lon));
    const dec=Math.asin(Math.sin(lat)*Math.cos(eps)+Math.cos(lat)*Math.sin(eps)*Math.sin(lon));
    const gmst=((280.46061837+360.98564736629*n)%360+360)%360;
    const ha=(gmst+13.405)*rad-ra,phi=52.520*rad;
    let elevation=Math.asin(clamp(Math.sin(phi)*Math.sin(dec)+Math.cos(phi)*Math.cos(dec)*Math.cos(ha),-1,1))*deg;
    const east=-Math.cos(dec)*Math.sin(ha);
    const north=Math.sin(dec)*Math.cos(phi)-Math.cos(dec)*Math.cos(ha)*Math.sin(phi);
    const azimuth=(Math.atan2(east,north)*deg+360)%360;
    if(body==="moon")elevation-=.95*Math.cos(elevation*rad);
    return {elevation,azimuth};
  }
  let reefLightCache=null;
  function reefLighting(){
    const d=new Date(),minute=Math.floor(d.getTime()/60000);
    if(reefLightCache&&reefLightCache.minute===minute)return reefLightCache;
    const sun=reefCelestial(d,"sun"),moon=reefCelestial(d,"moon");
    const age=((d.getTime()-Date.UTC(2000,0,6,18,14))/86400000)%29.530588529;
    const lunarPhase=((age+29.530588529)%29.530588529)/29.530588529;
    const illumination=(1-Math.cos(lunarPhase*Math.PI*2))/2;
    const frames=[
      {e:-18,top:[5,11,25],bottom:[4,8,18],alpha:.73,light:[145,169,207],night:1},
      {e:-12,top:[10,22,48],bottom:[6,13,29],alpha:.70,light:[132,159,207],night:1},
      {e:-6,top:[27,48,91],bottom:[12,27,57],alpha:.62,light:[132,164,219],night:.78},
      {e:-2,top:[75,61,91],bottom:[27,35,66],alpha:.51,light:[224,157,127],night:.43},
      {e:3,top:[119,88,60],bottom:[35,43,57],alpha:.47,light:[244,190,126],night:.20},
      {e:9,top:[75,99,91],bottom:[22,49,62],alpha:.43,light:[238,211,166],night:.08},
      {e:20,top:[18,91,112],bottom:[10,43,64],alpha:.42,light:[190,226,237],night:0},
      {e:60,top:[20,108,121],bottom:[11,49,67],alpha:.43,light:[213,239,239],night:0}
    ];
    const e=sun.elevation;
    let a=frames[0],b=frames[0];
    if(e>=frames[frames.length-1].e)a=b=frames[frames.length-1];
    else for(let i=0;i<frames.length-1;i++){
      if(e>=frames[i].e&&e<frames[i+1].e){a=frames[i];b=frames[i+1];break;}
    }
    const u=a===b?0:smooth((e-a.e)/(b.e-a.e));
    const mix=k=>a[k].map((v,i)=>Math.round(lerp(v,b[k][i],u)));
    const night=lerp(a.night,b.night,u),isNight=e< -4;
    const body=isNight?moon:sun;
    const visibility=isNight?smooth(clamp((moon.elevation+1)/5,0,1))*smooth(clamp((-4-e)/3,0,1)):
      smooth(clamp((e+4)/4,0,1));
    const lunar=lerp(.12,1,Math.pow(illumination,.72));
    const intensity=isNight?(.10+.90*lunar)*visibility:
      (.12+.88*smooth(clamp((e+1)/28,0,1)))*visibility;
    const rad=Math.PI/180;
    const incidence=(90-clamp(body.elevation,0,90))*rad;
    const refracted=Math.asin(Math.sin(incidence)/1.333);
    const az=body.azimuth*rad;
    // Underwater rays travel away from the horizontal position of the light source.
    const slope=-Math.sin(az)*Math.tan(refracted)*1.8;
    const phase=e< -6?"night":e<10?"twilight":"day";
    reefLightCache={minute,h:d.getHours()+d.getMinutes()/60,top:mix("top"),bottom:mix("bottom"),
      alpha:lerp(a.alpha,b.alpha,u),light:isNight?[145,169,207]:mix("light"),night,isNight,
      phase,progress:clamp(.5-Math.sin(az)*.5,0,1),sun,moon,body,visibility,intensity,
      lunarPhase,illumination,lunar,slope,refracted:refracted/Math.PI*180};
    return reefLightCache;
  }

  let causticTexture=null;
  function causticPattern(ctx,R,light,t,scale=1){
    if(!causticTexture){
      const c=document.createElement("canvas");c.width=96;c.height=64;
      const x=c.getContext("2d");
      causticTexture={c,at:-1,key:"",pixels:x.createImageData(96,64)};
    }
    const C=causticTexture,c=C.c;
    const frame=Math.floor(t*10),key=frame+":"+light.light.join(",");
    if(C.key!==key){
      C.key=key;
      const x=c.getContext("2d"),data=C.pixels.data;
      const tau=Math.PI*2;
      for(let j=0;j<64;j++){
        const b=j/64*tau;
        for(let i=0;i<96;i++){
          const a=i/96*tau;
          // Periodic warped waves produce an irregular, organic network of focused light.
          const u=a+.85*Math.sin(b*2+t*.53)+.38*Math.sin(a*2-b-t*.37);
          const v=b+.62*Math.sin(a*2-t*.46)+.32*Math.sin(a+b*2+t*.31);
          const f1=Math.sin(u*2+Math.sin(v*2+t*.4)*1.3+t*.25);
          const f2=Math.sin(v*3+Math.sin(u-t*.35)*1.5-t*.31);
          const f3=Math.sin(u*3-v*2+Math.sin(v+t*.2)+t*.42);
          const q1=1-Math.abs(f1),q2=1-Math.abs(f2),q3=1-Math.abs(f3);
          const p1=q1*q1,p2=q2*q2,p3=q3*q3;
          const l1=p1*p1,l2=p2*p2,l3=p3*p3;
          const variation=.65+.35*Math.sin(a+b*2+t*.3);
          const value=clamp((l1*l1*.60+l2*l2*.48+l3*l3*l3*.25)*variation,0,1);
          const k=(j*96+i)*4;
          data[k]=light.light[0];data[k+1]=light.light[1];data[k+2]=light.light[2];
          data[k+3]=Math.round(value*190);
        }
      }
      x.putImageData(C.pixels,0,0);
    }
    // Scale the smaller texture to preserve the visual size of the light network.
    const pat=ctx.createPattern(c,"repeat");
    if(pat&&pat.setTransform&&typeof DOMMatrix!=="undefined"){
      const high=clamp(light.body.elevation/55,0,1);
      const sx=(light.isNight?1.0:lerp(1.35,.78,high))*scale*1.8;
      const sy=(light.isNight?.85:lerp(.62,.78,high))*scale*1.8;
      pat.setTransform(new DOMMatrix([sx,0,light.slope*.18,sy,Math.sin(t*.21)*5,0]));
    }
    return pat;
  }
  function drawCaustics(R,ctx,light,t,W,H,pass){
    const intensity=light.intensity*(light.isNight?.38:1);
    if(intensity<.005)return;
    const pat=causticPattern(ctx,R,light,t,clamp(R.s,.75,1.4));
    if(!pat)return;
    ctx.save();
    ctx.globalCompositeOperation="screen";
    // Draw in perspective strips, fading caustics into the water above the reef.
    const start=H*(pass?.70:.60),bands=8;
    ctx.fillStyle=pat;
    for(let i=0;i<bands;i++){
      const u=i/(bands-1),y=lerp(start,H,i/bands),end=lerp(start,H,(i+1)/bands);
      ctx.globalAlpha=intensity*(pass?.20:.48)*(.12+.88*u);
      ctx.fillRect(0,y,.0+W,end-y+.3);
    }
    ctx.restore();
  }
  function creatureCaustics(sc,R,light,t){
    if(sc.mantle){
      let path=sc.causticPath;
      if(!path||path.parentNode!==sc.mantle){
        path=sc.causticPath=svg("path",{class:"ol-mantle-caustics",fill:"none","stroke-linecap":"round","stroke-width":"2.4"});
        sc.mantle.insertBefore(path,sc.mantle.querySelector(".ol-mouth"));
      }
      if(t==null)return;
      const frame=Math.floor(t*10);
      const key=frame+":"+light.minute;
      if(sc.causticKey!==key){
        sc.causticKey=key;
        let d="";
        const high=clamp(light.body.elevation/55,0,1);
        const rows=3+Math.round(high*2);
        // Keep every curve inside the mantle without using a head mask.
        const inside=(u,v)=>{
          const yy=132+v*78;
          const xx=184+u*87;
          return [xx+9*Math.sin(v*4+t*.8),yy+7*Math.sin(u*4-t*.65)];
        };
        for(let j=-2;j<=2;j++){
          const v=j/2*.78;
          for(let k=0;k<=12;k++){
            const limit=Math.sqrt(Math.max(0,1-v*v))*.85;
            const q=inside(lerp(-limit,limit,k/12),v);
            d+=(k?"L":"M")+q[0].toFixed(1)+" "+q[1].toFixed(1);
          }
        }
        for(let j=0;j<rows;j++){
          const u=lerp(-.72,.72,j/(rows-1));
          for(let k=0;k<=12;k++){
            const limit=Math.sqrt(Math.max(0,1-u*u))*.82;
            const q=inside(u,lerp(-limit,limit,k/12));
            d+=(k?"L":"M")+q[0].toFixed(1)+" "+q[1].toFixed(1);
          }
        }
        attr(path,"d",d);
        attr(path,"stroke",light.isNight?"rgb(225,236,255)":"rgb(255,255,242)");
        attr(path,"opacity",(light.intensity*(light.isNight?.40:.58)).toFixed(3));
      }
    }
  }
  function drawSky(R,ctx,light,t,W,H){
    const sky=R.sky,col=light.light.join(","),rr=sky.r;
    const sx=sky.x,sy=sky.y;
    const vis=light.visibility*(light.isNight?(.25+.75*light.lunar):1);
    ctx.save();
    // Snell's window: a softly refracted opening with a darker outer surface.
    const wx=W*.5+(sx-W*.5)*.45,wy=-H*.02;
    const rx=Math.max(W*.23,rr*4.5),ry=Math.min(H*.36,rr*2.6);
    const winKey=col+":"+light.isNight;
    if(!R.window||R.windowKey!==winKey){
      const wc=R.window||(R.window=document.createElement("canvas"));
      wc.width=128;wc.height=64;R.windowKey=winKey;
      const qx=wc.getContext("2d"),im=qx.createImageData(128,64);
      for(let j=0;j<64;j++)for(let i=0;i<128;i++){
        const u=(i+.5)/128*2-1,v=(j+.5)/64;
        const d=Math.sqrt(u*u+v*v),k=(j*128+i)*4;
        const inner=1-smooth(clamp((d-.68)/.32,0,1));
        im.data[k]=light.light[0];im.data[k+1]=light.light[1];im.data[k+2]=light.light[2];
        im.data[k+3]=Math.round(inner*(.28+.72*(1-clamp(d,0,1)))*(light.isNight?65:105));
      }
      qx.putImageData(im,0,0);
    }
    {

      ctx.globalAlpha=.45+.55*vis;ctx.drawImage(R.window,wx-rx+Math.sin(t*.8)*1.5,wy,rx*2,ry);
      ctx.globalAlpha=1;
    }

    if(vis>.002){
      const halo=ctx.createRadialGradient(sx,sy,1,sx,sy,rr*2.8);
      halo.addColorStop(0,"rgba("+col+","+((light.isNight?.28:.40)*vis)+")");
      halo.addColorStop(.38,"rgba("+col+","+((light.isNight?.08:.13)*vis)+")");
      halo.addColorStop(1,"rgba("+col+",0)");
      ctx.fillStyle=halo;ctx.fillRect(sx-rr*3,sy-rr*3,rr*6,rr*6);

      if(!R.disc){R.disc=document.createElement("canvas");}
      const dc=R.disc,D=128;
      if(dc.width!==D||dc.height!==D){dc.width=D;dc.height=D;}
      const key=light.light.join(",")+":"+light.isNight+":"+light.lunarPhase.toFixed(3);
      if(R.discKey!==key){
        R.discKey=key;
        const x=dc.getContext("2d");x.clearRect(0,0,D,D);
        const cx=64,cy=64,rad=40;
        if(light.isNight){
          x.fillStyle="rgba("+col+",.12)";x.beginPath();x.arc(cx,cy,rad,0,Math.PI*2);x.fill();
          const theta=light.lunarPhase*Math.PI*2,cs=Math.cos(theta),wax=light.lunarPhase<.5;
          x.beginPath();
          for(let k=0;k<=40;k++){
            const v=-1+2*k/40,q=Math.sqrt(Math.max(0,1-v*v));
            const xx=cx+(wax?q:-q)*rad;
            k?x.lineTo(xx,cy+v*rad):x.moveTo(xx,cy+v*rad);
          }
          for(let k=40;k>=0;k--){
            const v=-1+2*k/40,q=Math.sqrt(Math.max(0,1-v*v));
            const xx=cx+(wax?cs*q:-cs*q)*rad;
            x.lineTo(xx,cy+v*rad);
          }
          x.closePath();
          x.fillStyle="rgba(207,220,237,.92)";x.fill();
          x.save();x.clip();
          x.fillStyle="rgba(100,119,145,.25)";
          for(const m of [[-12,-10,9],[13,4,12],[-5,18,7],[17,-19,6]]){x.beginPath();x.arc(cx+m[0],cy+m[1],m[2],0,Math.PI*2);x.fill();}
          x.restore();
        }else{
          const gr=x.createRadialGradient(cx,cy,0,cx,cy,rad*1.25);
          gr.addColorStop(0,"rgba(255,255,245,.96)");
          gr.addColorStop(.48,"rgba("+col+",.90)");
          gr.addColorStop(.76,"rgba("+col+",.48)");
          gr.addColorStop(1,"rgba("+col+",0)");
          x.fillStyle=gr;x.fillRect(0,0,D,D);
        }
      }
      // Slice the source into thin horizontal bands displaced by surface waves.
      const size=rr*2.05,step=4;
      ctx.globalAlpha=vis*(light.isNight?.88:1);
      for(let y=0;y<D;y+=step){
        const yy=sy-size/2+y/D*size;
        const shift=(Math.sin(y*.12+t*1.8)*2.2+Math.sin(y*.23-t*1.3)*1.3)*(light.isNight?.7:1);
        ctx.drawImage(dc,0,y,D,Math.min(step,D-y),sx-size/2+shift,yy,size,size*Math.min(step,D-y)/D+.25);
      }
      ctx.globalAlpha=1;
    }
    ctx.lineWidth=Math.max(.7,.8*R.s);
    ctx.strokeStyle="rgba("+col+",1)";
    for(let j=0;j<9;j++){
      const yy=3+j*rr*.27;
      const half=rr*(1.4+j*.75);
      ctx.globalAlpha=(light.isNight?.055:.11)*(1-j/11)*(.4+.6*vis);
      ctx.beginPath();
      for(let k=0;k<=28;k++){
        const u=k/28,xx=sx-half+2*half*u;
        const y=yy+Math.sin(u*Math.PI)*rr*.12+Math.sin(u*12+t*1.2+j*1.7)*1.6;
        k?ctx.lineTo(xx,y):ctx.moveTo(xx,y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Refracted volumetric rays follow the current celestial direction.
    const strength=light.isNight?light.intensity*.30:
      Math.max(light.intensity,.38*light.visibility*smooth(clamp((light.sun.elevation+4)/5,0,1)));
    if(strength>.003){
      ctx.save();ctx.globalCompositeOperation="screen";
      const len=H*1.15;
      const dx=light.slope, norm=Math.hypot(dx,1);
      const ux=dx/norm,uy=1/norm;
      const gr=ctx.createLinearGradient(sx,sy,sx+ux*len,sy+uy*len);
      const alpha=light.isNight?.16:.24;
      gr.addColorStop(0,"rgba("+col+","+alpha+")");
      gr.addColorStop(.45,"rgba("+col+","+(alpha*.48)+")");
      gr.addColorStop(1,"rgba("+col+",0)");
      ctx.fillStyle=gr;
      for(let i=0;i<R.rays.length;i++){
        const ray=R.rays[i],u=(i+.5)/R.rays.length;
        const spread=(u-.5)*.23+Math.sin(t*.22+ray.ph)*.018;
        const ex=sx+(ux+spread)*len,ey=sy+uy*len;
        const px=sx+(u-.5)*rr*1.8;
        const ww=W*ray.w;
        ctx.globalAlpha=strength*(.72+.28*Math.sin(t*.45+ray.ph))*.36;
        for(const width of [1.65,1.05,.5]){
          ctx.beginPath();ctx.moveTo(px-ww*.12*width,sy);ctx.lineTo(px+ww*.12*width,sy);
          ctx.lineTo(ex+ww*.85*width,ey);ctx.lineTo(ex-ww*.85*width,ey);ctx.closePath();ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  function drawReef(sc,g,now,rm){
    if(document.hidden)return;
    const root=sc.rootEl;
    const arena=sc.name==="octo"?root.querySelector("#odArena"):root;
    if(!arena)return;
    let left=0,top=0,W=g.W,H=g.H;
    if(arena!==root){
      let e=arena;
      while(e&&e!==root){left+=e.offsetLeft;top+=e.offsetTop;e=e.offsetParent;}
      if(e!==root){
        const ar=arena.getBoundingClientRect();
        left=(ar.left-g.sr.left)/g.sx-root.clientLeft;
        top=(ar.top-g.sr.top)/g.sy-root.clientTop;
      }else{
        left-=root.clientLeft;top-=root.clientTop;
      }
      W=arena.clientWidth;H=arena.clientHeight;
    }
    if(W<20||H<20)return;
    let R=sc.reef;
    if(!R||R.canvas.parentNode!==root){
      if(R)R.canvas.remove();
      const canvas=document.createElement("canvas");
      canvas.className="ol-reef";
      canvas.setAttribute("aria-hidden","true");
      root.insertBefore(canvas,root.firstChild);
      R=sc.reef={canvas,ctx:canvas.getContext("2d"),cache:document.createElement("canvas"),
        time:2,last:now,drawn:-1000,key:"",frames:0};
    }
    if(!R.ctx)return;
    const mobile=window.innerWidth<700;
    const displayScale=Math.min(1,Math.max(.35,g.sx));
    const dpr=Math.min(window.devicePixelRatio||1,mobile?1.5:1.5)*displayScale;
    const key=[W,H,Math.round(dpr*100)].join(":");
    const dt=Math.min(.1,Math.max(0,(now-R.last)/1000));
    R.last=now;
    if(!rm)R.time+=dt;
    setStyle(R.canvas,"left",Math.round(left)+"px");
    setStyle(R.canvas,"top",Math.round(top)+"px");

    if(R.key!==key){
      R.key=key;
      let seed=sc.name==="octo"?9371:4217;
      const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
      const rr=(a,b)=>a+(b-a)*rnd();
      const c=R.cache;
      c.width=R.canvas.width=Math.max(1,Math.round(W*dpr));
      c.height=R.canvas.height=Math.max(1,Math.round(H*dpr));
      setStyle(R.canvas,"width",W+"px");setStyle(R.canvas,"height",H+"px");
      const x=c.getContext("2d");
      x.setTransform(dpr,0,0,dpr,0,0);
      const s=clamp(Math.min(H/210,W/300),.65,1.9);
      R.s=s;R.dpr=dpr;R.W=W;R.H=H;

      const water=x.createLinearGradient(0,0,0,H);
      water.addColorStop(0,"#164b60");water.addColorStop(.32,"#0e3a50");
      water.addColorStop(.72,"#092b40");water.addColorStop(1,"#071f30");
      x.fillStyle=water;x.fillRect(0,0,W,H);
      const glow=x.createRadialGradient(W*.48,-H*.15,2,W*.48,-H*.15,Math.max(W*.6,H));
      glow.addColorStop(0,"rgba(83,154,166,.20)");glow.addColorStop(1,"rgba(30,110,140,0)");
      x.fillStyle=glow;x.fillRect(0,0,W,H);

      let seedPaint=sc.name==="octo"?8171:3109;
      const pr=()=>{seedPaint=(seedPaint*1664525+1013904223)>>>0;return seedPaint/4294967296;};
      const pv=(a,b)=>a+(b-a)*pr();
      function rgb(hex){const n=parseInt(hex.slice(1),16);return [(n>>16)&255,(n>>8)&255,n&255];}
      function tone(hex,z=0,f=1,alpha=1){
        const c=rgb(hex),haze=[13,49+Math.round((1-z)*4),69];
        const absorb=[1-.55*z,1-.25*z,1-.05*z];
        return "rgba("+c.map((v,i)=>Math.round(clamp(lerp(v*absorb[i]*f*1.20,haze[i],z*.72),0,255))).join(",")+","+alpha+")";
      }
      function shadow(bx,by,rx,ry,z){
        x.save();x.translate(bx,by);x.scale(1,ry/Math.max(1,rx));
        const g=x.createRadialGradient(0,0,0,0,0,rx);
        g.addColorStop(0,"rgba(2,12,22,"+(.48-.25*z)+")");g.addColorStop(1,"rgba(2,12,22,0)");
        x.fillStyle=g;x.beginPath();x.arc(0,0,rx,0,Math.PI*2);x.fill();x.restore();
      }
      function grain(path,bx,by,rx,ry,col,z,count){
        x.save();x.clip(path);
        for(let i=0;i<count;i++){
          const px=bx+pv(-rx,rx),py=by+pv(-ry,ry);
          x.fillStyle=pr()>.48?tone(col,z,1.35,pv(.08,.28)):tone(col,z,.35,pv(.10,.32));
          const d=pv(.35,1.5)*s;
          x.fillRect(px,py,d,d*pv(.5,1.2));
        }
        x.restore();
      }
      function paintedRock(bx,by,rx,ry,z){
        shadow(bx+rx*.12,by+2,rx*1.15,ry*.25,z);
        const p=new Path2D(),pts=[];
        const n=15;
        for(let i=0;i<=n;i++){
          const a=Math.PI+i/n*Math.PI;
          const f=i===0||i===n?1:pv(.82,1.12);
          pts.push([bx+Math.cos(a)*rx*f,by+Math.sin(a)*ry*f]);
        }
        p.moveTo(pts[0][0],pts[0][1]);
        for(let i=1;i<pts.length;i++){
          const a=pts[i-1],b=pts[i];
          p.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2);
        }
        p.lineTo(bx+rx,by);p.quadraticCurveTo(bx,by+ry*.22,bx-rx,by);p.closePath();
        const base=["#59615d","#505e61","#626154","#485b59"][Math.floor(pr()*4)];
        const g=x.createLinearGradient(bx-rx*.5,by-ry,bx+rx*.55,by+ry*.1);
        g.addColorStop(0,tone(base,z,1.25));g.addColorStop(.4,tone(base,z,.88));g.addColorStop(1,tone(base,z,.38));
        x.fillStyle=g;x.fill(p);
        x.save();x.clip(p);
        for(let j=0;j<8;j++){
          const px=bx+pv(-.85,.85)*rx,py=by-pv(.05,.9)*ry;
          const rr2=pv(.16,.42)*rx;
          const g2=x.createRadialGradient(px,py,0,px,py,rr2);
          g2.addColorStop(0,j%3===0?tone("#61764e",z,1,.27):j%3===1?tone("#101f29",z,1,.38):tone("#9b9880",z,1,.16));
          g2.addColorStop(1,"rgba(0,0,0,0)");
          x.fillStyle=g2;x.fillRect(px-rr2,py-rr2,rr2*2,rr2*2);
        }
        x.strokeStyle=tone(base,z,.3,.48);x.lineWidth=Math.max(.6,1.1*s);
        for(let j=0;j<4;j++){
          let px=bx+pv(-.65,.65)*rx,py=by-pv(.5,.95)*ry;
          x.beginPath();x.moveTo(px,py);
          for(let k=0;k<4;k++){px+=pv(-.12,.16)*rx;py+=ry*pv(.08,.2);x.lineTo(px,py);}
          x.stroke();
        }
        // Encrusting coralline algae.
        for(let j=0;j<7;j++){
          x.fillStyle=tone(j%2?"#806b70":"#6d795b",z,.85,.25);
          x.beginPath();x.ellipse(bx+pv(-.75,.75)*rx,by-pv(.1,.8)*ry,pv(2,8)*s,pv(1,3)*s,pv(-.4,.4),0,Math.PI*2);x.fill();
        }
        x.restore();
        grain(p,bx,by-ry*.45,rx*1.15,ry*.7,base,z,Math.round((mobile?45:90)*clamp(rx/50,.4,1.5)));
      }
      function limb(ax,ay,bx,by,wa,wb,col,z,bend=0){
        const dx=bx-ax,dy=by-ay,l=Math.hypot(dx,dy)||1,nx=-dy/l,ny=dx/l;
        const mx=(ax+bx)/2+nx*bend,my=(ay+by)/2+ny*bend;
        const p=new Path2D();
        p.moveTo(ax+nx*wa/2,ay+ny*wa/2);
        p.quadraticCurveTo(mx+nx*(wa+wb)/4,my+ny*(wa+wb)/4,bx+nx*wb/2,by+ny*wb/2);
        p.arc(bx,by,Math.max(.3,wb/2),Math.atan2(ny,nx),Math.atan2(-ny,-nx),true);
        p.quadraticCurveTo(mx-nx*(wa+wb)/4,my-ny*(wa+wb)/4,ax-nx*wa/2,ay-ny*wa/2);
        p.closePath();
        const g=x.createLinearGradient(mx-nx*wa*.65,my-ny*wa*.65,mx+nx*wa*.65,my+ny*wa*.65);
        g.addColorStop(0,tone(col,z,.43));g.addColorStop(.35,tone(col,z,1.12));
        g.addColorStop(.58,tone(col,z,.95));g.addColorStop(1,tone(col,z,.48));
        x.fillStyle=g;x.fill(p);
        if(z<.65){
          const count=Math.min(12,Math.ceil(l/3));
          for(let j=0;j<count;j++){
            const u=pr(),off=pv(-.35,.35)*lerp(wa,wb,u);
            x.fillStyle=pr()>.4?tone(col,z,1.4,.48):tone(col,z,.32,.5);
            x.fillRect(ax+dx*u+nx*off,ay+dy*u+ny*off,.8*s,1.1*s);
          }
        }
      }
      function staghorn(bx,by,size,col,z){
        shadow(bx,by+1,size*.55,size*.09,z);
        function branch(ax,ay,len,a,w,depth){
          const bx2=ax+Math.cos(a)*len,by2=ay+Math.sin(a)*len;
          limb(ax,ay,bx2,by2,w,w*.64,col,z,pv(-.12,.12)*len);
          if(depth<=0){
            x.fillStyle=tone("#d0c1a0",z,1,.7);x.beginPath();x.arc(bx2,by2,Math.max(.5,w*.35),0,Math.PI*2);x.fill();return;
          }
          const children=pr()<.28?3:2;
          for(let j=0;j<children;j++){
            const spread=(j-(children-1)/2)*pv(.32,.60);
            const next=clamp(a+spread+pv(-.12,.12),-Math.PI+.25,-.25);
            branch(bx2,by2,len*pv(.58,.79),next,w*pv(.55,.7),depth-1);
          }
          if(depth===2&&z<.5){
            branch(lerp(ax,bx2,.5),lerp(ay,by2,.5),len*.55,clamp(a+(pr()<.5?-.8:.8),-2.9,-.25),w*.43,1);
          }
        }
        const stems=3;
        for(let j=0;j<stems;j++){
          const a=-Math.PI/2+(j-1)*.48+pv(-.15,.15);
          branch(bx+(j-1)*size*.09,by,size*pv(.27,.37),a,size*pv(.11,.15),z>.6?2:3);
        }
      }
      function plate(bx,by,size,col,z){
        shadow(bx,by,size*.8,size*.12,z);
        const levels=z>.6?2:3;
        limb(bx,by,bx-size*.03,by-size*.64,size*.22,size*.12,col,z,size*.03);
        for(let k=0;k<levels;k++){
          const xx=bx+(k===0?size*.16:k===1?-size*.09:size*.04);
          const yy=by-size*(.24+k*.22);
          const ww=size*(k===0?.48:k===1?.76:.61),hh=size*(.10+k*.018);
          const top=new Path2D();
          for(let j=0;j<=40;j++){
            const a=j/40*Math.PI*2;
            const irregular=1+.055*Math.sin(a*7+k)+.035*Math.sin(a*13+k*2);
            const px=xx+Math.cos(a)*ww*irregular,py=yy+Math.sin(a)*hh*irregular-Math.cos(a)*size*.025;
            j?top.lineTo(px,py):top.moveTo(px,py);
          }
          top.closePath();
          x.save();x.translate(0,size*.065);x.fillStyle=tone(col,z,.38);x.fill(top);x.restore();
          const g=x.createLinearGradient(xx,yy-hh,xx,yy+hh);
          g.addColorStop(0,tone(col,z,1.18));g.addColorStop(.5,tone(col,z,.88));g.addColorStop(1,tone(col,z,.62));
          x.fillStyle=g;x.fill(top);
          x.save();x.clip(top);
          x.strokeStyle=tone(col,z,1.35,.28);x.lineWidth=.65*s;x.beginPath();
          for(let j=0;j<24;j++){
            const a=j/24*Math.PI*2;
            x.moveTo(xx+Math.cos(a)*ww*.12,yy+Math.sin(a)*hh*.12);
            x.quadraticCurveTo(xx+Math.cos(a+.08)*ww*.5,yy+Math.sin(a+.08)*hh*.5,xx+Math.cos(a)*ww,yy+Math.sin(a)*hh);
          }
          x.stroke();x.restore();
          grain(top,xx,yy,ww,hh*1.2,col,z,mobile?15:35);
          x.beginPath();
          for(let j=0;j<=24;j++){
            const a=j/24*Math.PI;
            const px=xx+Math.cos(a)*ww,py=yy+Math.sin(a)*hh;
            j?x.lineTo(px,py):x.moveTo(px,py);
          }
          x.strokeStyle=tone(col,z,1.4,.48);x.lineWidth=.8*s;x.stroke();
        }
      }
      function brainPaint(bx,by,rx,ry,col,z){
        shadow(bx,by+1,rx*1.15,ry*.3,z);
        const p=new Path2D();
        p.moveTo(bx-rx,by);
        for(let j=0;j<=32;j++){
          const a=Math.PI+j/32*Math.PI,f=1+.035*Math.sin(j*1.7);
          p.lineTo(bx+Math.cos(a)*rx*f,by+Math.sin(a)*ry*f);
        }
        p.bezierCurveTo(bx+rx*.9,by+ry*.23,bx-rx*.8,by+ry*.25,bx-rx,by);p.closePath();
        const g=x.createRadialGradient(bx-rx*.3,by-ry*.65,1,bx,by-ry*.35,rx*1.15);
        g.addColorStop(0,tone(col,z,1.25));g.addColorStop(.55,tone(col,z,.88));g.addColorStop(1,tone(col,z,.36));
        x.fillStyle=g;x.fill(p);
        x.save();x.clip(p);x.lineCap="round";x.lineJoin="round";
        const grooves=new Path2D();
        const count=z>.6?5:10;
        for(let j=0;j<count;j++){
          const v=(j+.5)/count;
          for(let k=0;k<=36;k++){
            const u=k/36;
            const px=bx-rx+2*rx*u;
            const py=by-ry+ry*v*1.15+Math.sin(u*15+j*1.4)*ry*.075+Math.sin(u*27+j*.7)*ry*.035
              +Math.pow((u-.5)*2,2)*ry*.45;
            k?grooves.lineTo(px,py):grooves.moveTo(px,py);
          }
        }
        x.save();x.translate(0,-.65*s);x.strokeStyle=tone(col,z,1.4,.42);x.lineWidth=Math.max(.6,1.4*s);x.stroke(grooves);x.restore();
        x.strokeStyle=tone(col,z,.32,.72);x.lineWidth=Math.max(.6,1.05*s);x.stroke(grooves);
        x.restore();
      }
      function sponges(bx,by,size,col,z){
        shadow(bx,by,size*.55,size*.1,z);
        const order=[0,4,1,3,2];
        for(const j of order){
          const h=size*pv(.43,1),w=size*pv(.16,.26);
          const px=bx+(j-2)*size*.16,lean=pv(-.2,.2)*h;
          const tx=px+lean,ty=by-h;
          const p=new Path2D();
          p.moveTo(px-w*.35,by);
          p.bezierCurveTo(px-w*.40,by-h*.35,tx-w*.64,ty+h*.35,tx-w*.5,ty);
          p.lineTo(tx+w*.5,ty);
          p.bezierCurveTo(tx+w*.55,ty+h*.4,px+w*.42,by-h*.3,px+w*.36,by);
          p.closePath();
          const g=x.createLinearGradient(Math.min(px,tx)-w*.6,0,Math.max(px,tx)+w*.6,0);
          g.addColorStop(0,tone(col,z,.40));g.addColorStop(.35,tone(col,z,1.18));
          g.addColorStop(.65,tone(col,z,.8));g.addColorStop(1,tone(col,z,.35));
          x.fillStyle=g;x.fill(p);
          x.save();x.clip(p);
          for(let k=0;k<(z>.6?6:20);k++){
            const u=pr(),yy=lerp(by,ty,u),xx=lerp(px,tx,u)+pv(-.4,.4)*w;
            x.fillStyle=tone(col,z,.35,.48);x.beginPath();x.ellipse(xx,yy,pv(.4,1)*s,pv(.7,1.6)*s,0,0,Math.PI*2);x.fill();
          }
          x.restore();
          x.fillStyle=tone(col,z,1.3);x.beginPath();x.ellipse(tx,ty,w*.51,w*.20,lean/h*.3,0,Math.PI*2);x.fill();
          x.fillStyle=tone("#102530",z*.5);x.beginPath();x.ellipse(tx,ty+.3,w*.34,w*.12,lean/h*.3,0,Math.PI*2);x.fill();
        }
      }
      function softPaint(bx,by,size,col,z){
        shadow(bx,by,size*.4,size*.08,z);
        for(let j=0;j<7;j++){
          const a=-Math.PI/2+(j-3)*.32+pv(-.1,.1);
          const len=size*pv(.42,.88);
          const tx=bx+Math.cos(a)*len,ty=by+Math.sin(a)*len;
          const mx=bx+Math.cos(a)*len*.45,my=by-len*.45;
          x.strokeStyle=tone(col,z,.55);x.lineWidth=size*.105;x.lineCap="round";
          x.beginPath();x.moveTo(bx,by);x.quadraticCurveTo(mx,my,tx,ty);x.stroke();
          for(let k=0;k<(z>.6?7:15);k++){
            const u=.25+.75*pr(),spread=size*.13*Math.sin(u*Math.PI);
            const px=lerp(bx,tx,u)+pv(-spread,spread),py=lerp(by,ty,u)+pv(-spread,spread);
            const radius=size*pv(.035,.085);
            const g=x.createRadialGradient(px-radius*.3,py-radius*.4,0,px,py,radius);
            g.addColorStop(0,tone(col,z,1.35,.95));g.addColorStop(.6,tone(col,z,.9,.9));g.addColorStop(1,tone(col,z,.4,.65));
            x.fillStyle=g;x.beginPath();x.arc(px,py,radius,0,Math.PI*2);x.fill();
          }
        }
      }
      function fanSprite(h,col,z){
        const c=document.createElement("canvas");
        const w=h*1.25,scale=Math.min(2,dpr);
        c.width=Math.max(1,Math.ceil(w*scale));c.height=Math.max(1,Math.ceil(h*1.12*scale));
        const q=c.getContext("2d");q.scale(scale,scale);
        const bx=w/2,by=h*1.08;
        function fanBranch(ax,ay,a,len,width,depth){
          const ex=clamp(ax+Math.cos(a)*len,2,w-2),ey=clamp(ay+Math.sin(a)*len,2,h*1.1);
          q.strokeStyle=tone(col,z,depth>2?.65:.95,.9);q.lineWidth=Math.max(.45,width);q.lineCap="round";
          q.beginPath();q.moveTo(ax,ay);q.quadraticCurveTo((ax+ex)/2+pv(-3,3)*s,(ay+ey)/2,ex,ey);q.stroke();
          if(depth>0){
            fanBranch(ex,ey,a-pv(.12,.32),len*pv(.65,.82),width*.67,depth-1);
            fanBranch(ex,ey,a+pv(.12,.32),len*pv(.65,.82),width*.67,depth-1);
          }
        }
        fanBranch(bx,by,-Math.PI/2,h*.34,Math.max(1.5,2.6*s),6);
        fanBranch(bx,by-h*.24,-Math.PI/2-.72,h*.30,Math.max(1,1.5*s),5);
        fanBranch(bx,by-h*.24,-Math.PI/2+.70,h*.29,Math.max(1,1.5*s),5);
        q.strokeStyle=tone(col,z,.85,.38);q.lineWidth=Math.max(.4,.55*s);
        for(let k=1;k<=18;k++){
          const radius=h*(.25+k*.036);
          q.beginPath();
          let active=false;
          for(let j=0;j<=40;j++){
            const a=-Math.PI+.25+j/40*(Math.PI-.50);
            const edge=.84+.10*Math.sin(a*7+k*.15);
            const r=radius*(1+.035*Math.sin(j*1.8+k*2.1));
            const px=bx+Math.cos(a)*r*.60,py=by-h*.12+Math.sin(a)*r;
            if(k>13&&Math.sin(-a)<.65){active=false;continue;}
            if(pr()<.08){active=false;continue;}
            active?q.lineTo(px,py):q.moveTo(px,py);active=true;
          }
          q.stroke();
        }
        c._w=w;c._h=h*1.12;c._x=bx;c._y=by;
        return c;
      }
      function haze(y0,y1,alpha){
        const g=x.createLinearGradient(0,y0,0,y1);
        g.addColorStop(0,"rgba(12,48,68,0)");g.addColorStop(.55,"rgba(12,48,68,"+alpha+")");g.addColorStop(1,"rgba(12,48,68,0)");
        x.fillStyle=g;x.fillRect(0,y0,W,y1-y0);
      }

      // Three atmospheric depth layers, from distant blue reef to detailed foreground.
      const natural=["#ad8258","#b88a70","#8f9660","#a57879","#b89760","#6d9b8c","#9c809a"];
      for(let layer=0;layer<3;layer++){
        const z=[.86,.59,.34][layer];
        const base=H*[.69,.78,.87][layer];
        x.fillStyle=tone(["#315765","#365762","#3d5354"][layer],z*.5);
        x.beginPath();x.moveTo(0,H);x.lineTo(0,base);
        for(let i=0;i<=70;i++){
          const u=i/70,edge=.4+.6*Math.pow(Math.abs(u-.5)*2,1.4);
          const y=base-H*edge*(.08+layer*.015)*(.65+.25*Math.sin(u*12+layer*2)+.18*Math.sin(u*27+layer));
          x.lineTo(u*W,y);
        }
        x.lineTo(W,H);x.closePath();x.fill();
        const count=mobile?[7,7,8][layer]:Math.ceil(W/[125,135,120][layer]);
        for(let i=0;i<count;i++){
          const bx=(i+pv(.1,.9))/count*W,by=base+H*pv(-.015,.045);
          const size=H*pv(.10,.20)*(.65+layer*.18)* (H>380?.9:1);
          const col=natural[Math.floor(pr()*natural.length)];
          if(i%3===0)paintedRock(bx,by+2,size*pv(.5,.9),size*pv(.3,.6),z);
          const type=(i+layer*2)%5;
          if(type===0||type===3)staghorn(bx,by,size,col,z);
          else if(type===1)plate(bx,by,size*.85,col,z);
          else if(type===2)sponges(bx,by,size*.8,col,z);
          else brainPaint(bx,by,size*.38,size*.29,col,z);
        }
        haze(base-H*.24,Math.min(H,base+H*.15),.38-layer*.08);
      }

      // Sandy floor with uneven patches, ripple marks, rubble and shells.
      const floor=x.createLinearGradient(0,H*.85,0,H);
      floor.addColorStop(0,"#23434a");floor.addColorStop(.35,"#294344");floor.addColorStop(1,"#122d35");
      x.fillStyle=floor;x.beginPath();x.moveTo(0,H*.91);
      x.bezierCurveTo(W*.22,H*.84,W*.35,H*.91,W*.52,H*.89);
      x.bezierCurveTo(W*.72,H*.86,W*.85,H*.88,W,H*.91);
      x.lineTo(W,H);x.lineTo(0,H);x.closePath();x.fill();
      for(let i=0;i<(mobile?7:14);i++){
        const px=pv(0,W),py=H*pv(.91,1.02),rx=pv(W*.06,W*.18),ry=H*pv(.025,.065);
        x.save();x.translate(px,py);x.scale(1,ry/rx);
        const g=x.createRadialGradient(0,0,0,0,0,rx);
        g.addColorStop(0,i%3===0?"rgba(139,133,105,.28)":"rgba(111,128,117,.24)");
        g.addColorStop(1,"rgba(111,128,117,0)");
        x.fillStyle=g;x.beginPath();x.arc(0,0,rx,0,Math.PI*2);x.fill();x.restore();
      }
      x.lineWidth=.7*s;
      for(let i=0;i<(mobile?12:30);i++){
        const px=pv(0,W),py=H*pv(.925,.995),len=pv(15,60)*s;
        x.strokeStyle="rgba(171,171,139,.13)";x.beginPath();x.moveTo(px,py);
        x.bezierCurveTo(px+len*.3,py-2*s,px+len*.65,py+2*s,px+len,py-s);x.stroke();
        x.strokeStyle="rgba(3,18,25,.20)";x.beginPath();x.moveTo(px+2,py+1.2*s);
        x.quadraticCurveTo(px+len*.5,py+2.5*s,px+len,py+.5*s);x.stroke();
      }

      const palette=["#bf8b60","#a77e79","#bda466","#8184a3","#bb7764","#6d9c86","#a99560"];
      const clusters=mobile?9:(W>700?15:11);
      R.soft=[];R.fans=[];R.anemones=[];
      for(let i=0;i<clusters;i++){
        const u=(i+.5)/clusters+(rr(-.25,.25)/clusters);
        const edge=Math.abs(u-.5)*2;
        const bx=u*W,by=H*(.88+.06*rnd());
        const size=H*rr(.15,.25)*(.62+.65*edge)*(H>380?.85:1);
        const col=palette[(i*3+1)%palette.length],z=pv(.03,.20);
        if(i%2===0)paintedRock(bx,by+3,size*.62,size*.36,z+.08);
        switch(i%7){
          case 0:case 5:staghorn(bx,by,size*1.05,col,z);break;
          case 1:sponges(bx,by,size*.95,["#a4774c","#88708b","#a17e59"][i%3],z);break;
          case 2:plate(bx,by,size,col,z);break;
          case 3:brainPaint(bx,by+2,size*.48,size*.36,col,z);break;
          case 4:softPaint(bx,by,size*.8,"#a27c81",z);break;
          case 6:plate(bx,by,size*.8,"#7f8b68",z);break;
        }
      }
      for(let i=0;i<(mobile?4:7);i++){
        const u=(i+.85)/(mobile?4:7),bx=(u+.035*(i%2?1:-1))*W;
        const by=H*pv(.94,.985),size=H*pv(.075,.12);
        if(i%3===0)staghorn(bx,by,size,"#b68d72",.02);
        else if(i%3===1)brainPaint(bx,by,size*.65,size*.45,"#8e9566",.02);
        else sponges(bx,by,size,"#a97162",.02);
      }
      for(let i=0;i<Math.min(450,Math.round(W/2));i++){
        const px=rnd()*W,py=H*rr(.90,1);
        x.fillStyle=rnd()<.6?"rgba(185,180,145,.16)":"rgba(2,18,25,.30)";
        x.beginPath();x.ellipse(px,py,rr(.4,1.8)*s,rr(.25,.8)*s,0,0,Math.PI*2);x.fill();
      }
      for(let i=0;i<(mobile?8:20);i++){
        const px=pr()*W,py=H*pr(); 
        if(py<H*.93)continue;
        paintedRock(px,py,pv(2,7)*s,pv(1,3)*s,.08);
      }
      paintedRock(W*.015,H*1.02,W*.10,H*.20,0);
      paintedRock(W*.985,H*1.02,W*.11,H*.23,0);
      brainPaint(W*.43,H*.98,25*s,13*s,"#9b8350",0);
      brainPaint(W*.88,H*.99,29*s,17*s,"#6e8b73",0);

      const softCount=mobile?7:11;
      for(let i=0;i<softCount;i++){
        const side=i%2;
        const u=i<softCount-2?(side?1-rr(.02,.34):rr(.02,.34)):rr(.36,.65);
        R.soft.push({x:u*W,y:H*rr(.94,1.01),h:H*rr(.16,.32),ph:rr(0,6.28),
          lean:rr(-.25,.25),col:["#a87378","#b58b60","#887c9e","#649582"][i%4]});
      }
      R.fans=[
        {x:W*.075,y:H*.91,h:H*.43,col:"#b87568",ph:.4},
        {x:W*.72,y:H*.92,h:H*.31,col:"#9b78a8",ph:2.2},
        {x:W*.94,y:H*.94,h:H*.39,col:"#b38b57",ph:4.1}
      ];
      if(mobile)R.fans.splice(2,1);
      R.fans.forEach((f,i)=>{
        f.sprite=fanSprite(f.h,f.col,i===1?.22:.10);
        // Save the original lattice by adding cross connections across each fan.
        const c=f.sprite,q=c.getContext("2d");
        q.save();q.setTransform(1,0,0,1,0,0);
        q.globalCompositeOperation="destination-over";
        q.restore();
      });
      R.anemones=[
        {x:W*.285,y:H*.965,s:1.0*s,col:"#bd7b78",ph:1},
        {x:W*.625,y:H*.985,s:.72*s,col:"#8e82ae",ph:3.4}
      ];
      const particles=mobile?22:42;
      R.particles=Array.from({length:particles},()=>({x:rnd(),y:rnd(),r:rr(.35,1.05),ph:rr(0,6.28),v:rr(.006,.022)}));
      R.fish=Array.from({length:mobile?15:27},(_,i)=>({
        school:i%3,dx:rr(-1,1),dy:rr(-1,1),ph:rr(0,6.28),size:rr(.75,1.2)
      }));
      R.rays=[];
      for(let i=0;i<6;i++){
        const gr=x.createLinearGradient(0,0,0,H);
        gr.addColorStop(0,"rgba(155,220,218,.105)");
        gr.addColorStop(.55,"rgba(120,198,204,.040)");
        gr.addColorStop(1,"rgba(100,180,190,0)");
        R.rays.push({x:(i+.3)/6,w:rr(.025,.065),ph:rr(0,6.28),gr});
      }
      // Darken the cached scene under the chart columns without blurring foreground text.
      if(sc.name==="shift"&&W>=520){
        for(const side of [0,1]){
          const gr=x.createLinearGradient(side?W:0,0,side?W*.70:W*.30,0);
          gr.addColorStop(0,"rgba(3,15,25,.32)");gr.addColorStop(1,"rgba(3,15,25,0)");
          x.fillStyle=gr;x.fillRect(0,0,W,H);
        }
      }
      x.fillStyle="rgba(3,16,28,.04)";x.fillRect(0,0,W,H);
      R.drawn=-1000;
    }

    if(!R.light||R.lightCacheKey!==key||now-R.lightChecked>1000||now<R.lightChecked){
      R.lightChecked=now;
      const light=reefLighting();
      const changed=!R.light||R.light.minute!==light.minute||R.lightCacheKey!==key;
      R.light=light;
      if(changed){
        if(!R.lit)R.lit=document.createElement("canvas");
        const lit=R.lit;
        lit.width=R.cache.width;lit.height=R.cache.height;
        const x=lit.getContext("2d");
        x.setTransform(R.dpr,0,0,R.dpr,0,0);
        x.drawImage(R.cache,0,0,W,H);
        const tint=x.createLinearGradient(0,0,0,H);
        const tintAlpha=light.alpha*lerp(.56,.91,light.night);
        tint.addColorStop(0,"rgba("+light.top.join(",")+","+tintAlpha+")");
        tint.addColorStop(.55,"rgba("+light.top.map((v,i)=>Math.round(lerp(v,light.bottom[i],.55))).join(",")+","+(tintAlpha*.82)+")");
        tint.addColorStop(1,"rgba("+light.bottom.join(",")+","+(tintAlpha*.80)+")");
        if(light.night<.3)x.globalCompositeOperation="source-over";
        x.fillStyle=tint;x.fillRect(0,0,W,H);
        // Keep the underwater scene within the dashboard's dark slate palette.
        x.globalCompositeOperation="saturation";
        x.fillStyle="rgba(30,43,61,.16)";x.fillRect(0,0,W,H);
        x.globalCompositeOperation="source-over";
        const veil=x.createLinearGradient(0,0,W,0);
        veil.addColorStop(0,"rgba(7,9,13,.36)");
        veil.addColorStop(.18,"rgba(7,9,13,.20)");
        veil.addColorStop(.5,"rgba(7,9,13,.06)");
        veil.addColorStop(.82,"rgba(7,9,13,.20)");
        veil.addColorStop(1,"rgba(7,9,13,.36)");
        x.fillStyle=veil;x.fillRect(0,0,W,H);

        const sx=W*(.5-.30*Math.sin(light.body.azimuth*Math.PI/180));
        const sy=Math.max(14,H*(.075+.105*clamp(light.body.elevation/60,0,1)));
        const rr=clamp(Math.min(W,H)*(.105),18,48);
        R.sky={x:sx,y:sy,r:rr};
        R.lightCacheKey=key;
        attr(root,"data-reef-time",light.phase);
      }
    }
    const light=R.light,sky=R.sky;
    if(rm){
      if(R.static&&R.staticKey===key&&R.staticMinute===light.minute)return;
    }else if(now-R.drawn<(mobile?40:32))return;

    const t=rm?2:R.time,ctx=R.ctx,s=R.s;
    ctx.setTransform(R.dpr,0,0,R.dpr,0,0);
    ctx.globalAlpha=1;
    ctx.drawImage(R.lit,0,0,W,H);

    drawSky(R,ctx,light,t,W,H);
    drawCaustics(R,ctx,light,t,W,H,0);
    creatureCaustics(sc,R,light,t);

    // Occasional turtle or manta ray gliding through the midwater.
    {
      const period=46,cycle=Math.floor((t+10)/period);
      const local=(t+10)%period;
      const duration=30;
      if(local<duration){
        const u=local/duration,dir=cycle%2?-1:1;
        const ts=clamp(Math.min(W/420,H/250),.72,1.45);
        const x=dir>0?lerp(-65,W+65,u):lerp(W+65,-65,u);
        const y=H*.43+Math.sin(u*Math.PI*2)*H*.06;
        const flap=Math.sin(t*(cycle%2?1.25:1.65));
        ctx.save();ctx.translate(x,y);ctx.scale(dir*ts,ts);ctx.rotate(Math.cos(u*Math.PI*2)*.06);
        ctx.globalAlpha=.72-.18*light.night;
        if(cycle%2===0){
          // Sea turtle: domed shell, head and four paddling flippers.
          ctx.fillStyle="#6d927b";
          for(const front of [1,-1]){
            ctx.save();ctx.translate(front*10,2);ctx.rotate(front*(.55+flap*.48));
            ctx.beginPath();ctx.ellipse(front>0?-2:-7,0,front>0?17:10,front>0?4.5:3.4,0,0,Math.PI*2);ctx.fill();
            ctx.restore();
          }
          ctx.fillStyle="#789b7e";
          ctx.beginPath();ctx.ellipse(24,-1,7.5,5,-.1,0,Math.PI*2);ctx.fill();
          ctx.beginPath();ctx.moveTo(-19,0);ctx.lineTo(-27,3);ctx.lineTo(-18,4);ctx.fill();
          ctx.fillStyle="#567e69";
          ctx.beginPath();ctx.moveTo(-21,3);ctx.bezierCurveTo(-18,-18,13,-19,20,2);
          ctx.quadraticCurveTo(0,11,-21,3);ctx.fill();
          ctx.strokeStyle="rgba(171,190,137,.55)";ctx.lineWidth=1;
          ctx.beginPath();ctx.moveTo(-20,3);ctx.quadraticCurveTo(0,9,20,2);ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-11,-1);ctx.lineTo(-6,-9);ctx.lineTo(4,-10);ctx.lineTo(10,-2);
          ctx.lineTo(3,4);ctx.lineTo(-6,4);ctx.closePath();
          ctx.moveTo(-6,-9);ctx.lineTo(-13,-10);
          ctx.moveTo(4,-10);ctx.lineTo(10,-9);
          ctx.moveTo(10,-2);ctx.lineTo(18,1);
          ctx.stroke();
          ctx.fillStyle="#102b30";ctx.beginPath();ctx.arc(27,-2,1,0,Math.PI*2);ctx.fill();
        }else{
          // Manta ray with a broad undulating body and a long thin tail.
          ctx.strokeStyle="rgba(112,143,158,.9)";ctx.lineWidth=1.4;
          ctx.beginPath();ctx.moveTo(-12,0);ctx.quadraticCurveTo(-30,4+flap*2,-48,2+Math.sin(t*1.4)*4);ctx.stroke();
          ctx.fillStyle="#577d91";
          ctx.beginPath();ctx.moveTo(22,0);
          ctx.bezierCurveTo(12,-9,0,-12-flap*15,-17,-20*flap-5);
          ctx.quadraticCurveTo(-10,-3,-14,1);
          ctx.quadraticCurveTo(-8,5,-15,12+12*flap);
          ctx.bezierCurveTo(0,10+8*flap,13,8,22,0);ctx.fill();
          ctx.strokeStyle="rgba(157,188,190,.55)";ctx.lineWidth=1;
          ctx.beginPath();ctx.moveTo(20,1);ctx.quadraticCurveTo(3,4,-12,1);ctx.stroke();
          ctx.beginPath();ctx.moveTo(20,-2);ctx.lineTo(26,-5);ctx.moveTo(20,2);ctx.lineTo(26,5);ctx.stroke();
        }
        ctx.restore();ctx.globalAlpha=1;
      }
    }

    function fish(px,py,size,dir,t0,body,belly,clown=false){
      ctx.save();ctx.translate(px,py);
      const turn=dir<0?-1:1;
      ctx.scale(turn*Math.max(.32,Math.abs(dir)),1);
      const wag=Math.sin(t0)*size*.28;
      ctx.fillStyle=body;
      ctx.beginPath();ctx.moveTo(-size*.65,0);
      ctx.lineTo(-size*1.35,-size*.48+wag);
      ctx.quadraticCurveTo(-size*1.12,wag*.5,-size*1.32,size*.48+wag);
      ctx.closePath();ctx.fill();
      ctx.beginPath();ctx.moveTo(-size*.4,-size*.2);
      ctx.quadraticCurveTo(0,-size*.95,size*.35,-size*.28);ctx.closePath();ctx.fill();
      ctx.beginPath();ctx.ellipse(0,0,size,size*(clown ? .57 : .40),0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle=belly;ctx.beginPath();
      ctx.ellipse(size*.05,size*.16,size*.72,size*.18,0,0,Math.PI);ctx.fill();
      if(clown){
        ctx.save();ctx.beginPath();ctx.ellipse(0,0,size,size*.57,0,0,Math.PI*2);ctx.clip();
        ctx.strokeStyle="#30251f";ctx.lineWidth=size*.33;
        for(const a of [-.48,.35]){ctx.beginPath();ctx.moveTo(size*a,-size);ctx.quadraticCurveTo(size*(a-.15),0,size*a,size);ctx.stroke();}
        ctx.strokeStyle="#e4dfd0";ctx.lineWidth=size*.20;
        for(const a of [-.48,.35]){ctx.beginPath();ctx.moveTo(size*a,-size);ctx.quadraticCurveTo(size*(a-.15),0,size*a,size);ctx.stroke();}
        ctx.restore();
      }
      ctx.strokeStyle=belly;ctx.lineWidth=Math.max(.5,size*.16);
      ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-size*.35,size*(.3+.15*Math.sin(t0*1.4)));ctx.stroke();
      ctx.fillStyle="#071821";ctx.beginPath();ctx.arc(size*.57,-size*.10,Math.max(.55,size*.12),0,Math.PI*2);ctx.fill();
      ctx.restore();
    }

    // Schools swim together, turning and banking with a small delay between fish.
    const unit=clamp(1/displayScale,1,1.65);
    for(const f of R.fish){
      const school=f.school;
      const freq=[.105,.085,.13][school];
      const phase=[.4,2.8,4.5][school];
      const lag=(f.dx+1)*.22;
      const angle=(t-lag)*freq+phase;
      const center=(t*0)+.5;
      const cx=W*(center+Math.sin(t*freq+phase)*[.34,.30,.38][school]);
      const cy=H*[.29,.57,.70][school]+Math.sin(t*freq*2+phase)*H*.055;
      const velocity=Math.cos(angle);
      const dir=(velocity<0?-1:1)*Math.min(1,.32+Math.abs(velocity)*3);
      const spread=1-.20*Math.sin(t*.4+school);
      const px=cx+f.dx*[31,23,26][school]*Math.max(.8,s)*spread*Math.min(1.5,Math.sqrt(W/400))
        +Math.sin(t*1.1+f.ph)*2;
      const py=cy+f.dy*[12,9,10][school]*Math.max(.8,s)+Math.sin(t*1.6+f.ph)*2.2;
      ctx.globalAlpha=([.80,.66,.64][school])*(1-.22*light.night);
      const colors=school===0?["#c4ad69","#82b9b5"]:school===1?["#93b6c4","#93b6c4"]:["#bd8c80","#a58fb5"];
      fish(px,py,([4.2,3.3,3.5][school])*Math.max(.85,s)*Math.sqrt(unit)*f.size,dir,t*8+f.ph,
        colors[f.ph>3?0:1],"#b9c8b7");
    }
    ctx.globalAlpha=1;

    // Textured sea fans sway in narrow strips anchored at the seafloor.
    for(const f of R.fans){
      const c=f.sprite;
      if(!c)continue;
      const sway=Math.sin(t*.75+f.ph),strips=mobile?12:18;
      ctx.save();
      ctx.globalAlpha=1-.48*light.night;
      for(let j=0;j<strips;j++){
        const y0=j/strips*c.height,y1=(j+1)/strips*c.height;
        const u=clamp(1-((j+.5)/strips*c._h)/f.h,0,1);
        const dx=sway*f.h*.075*u*u;
        ctx.drawImage(c,0,y0,c.width,y1-y0,
          f.x-c._x+dx,f.y-c._y+j/strips*c._h,c._w,c._h/strips+.35);
      }
      ctx.restore();
    }

    // Dendronephthya-like soft corals with fleshy branches and polyp clusters.
    for(const f of R.soft){
      const pts=[];
      for(let k=0;k<=10;k++){
        const u=k/10;
        pts.push([f.x+f.lean*f.h*u+Math.sin(t*.95+f.ph-u*2.1)*f.h*.15*u*u,f.y-f.h*u]);
      }
      ctx.save();
      ctx.globalAlpha=.90-.43*light.night;ctx.lineCap="round";ctx.lineJoin="round";
      const n=parseInt(f.col.slice(1),16),base=[(n>>16)&255,(n>>8)&255,n&255];
      const shade=k=>"rgb("+base.map(v=>Math.round(clamp(v*k,0,255))).join(",")+")";
      for(let pass=0;pass<2;pass++){
        ctx.strokeStyle=pass?shade(1.12):shade(.55);
        for(let k=0;k<10;k++){
          const u=k/10;
          ctx.lineWidth=Math.max(.8,f.h*(pass?.025:.065)*(1-u*.75));
          ctx.beginPath();
          const off=pass?-f.h*.012:0;
          ctx.moveTo(pts[k][0]+off,pts[k][1]);ctx.lineTo(pts[k+1][0]+off,pts[k+1][1]);ctx.stroke();
        }
      }
      for(let k=3;k<=10;k++){
        const p=pts[k],u=k/10,spread=f.h*.20*Math.sin(Math.PI*(.10+u*.85))*(.85+.15*Math.sin(k*2.3+f.ph));
        for(const side of (k%2?[-1,1]:[1])){
          const ex=p[0]+side*spread+Math.sin(t*1.3+k+f.ph)*1.5*s;
          const ey=p[1]-spread*.8;
          ctx.strokeStyle=shade(.67);ctx.lineWidth=Math.max(.7,f.h*.025*(1.15-u*.5));
          ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.quadraticCurveTo(p[0]+side*spread*.55,p[1]+1,ex,ey);ctx.stroke();
          for(let j=0;j<3;j++){
            const rad=Math.max(.65,f.h*(.018+.009*((j+k)%3))*(1.15-u*.45));
            const px=ex+(j-1)*f.h*.023+Math.sin(j*3+k)*f.h*.008;
            const py=ey-(j===1?f.h*.018:0)+Math.cos(k+j*2)*f.h*.008;
            ctx.fillStyle=shade(.62);ctx.beginPath();ctx.arc(px,py,rad*1.25,0,Math.PI*2);ctx.fill();
            ctx.fillStyle=shade(1.08+j*.08);ctx.beginPath();ctx.arc(px-rad*.2,py-rad*.25,rad*.78,0,Math.PI*2);ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // Anemones and their waving tentacles.
    for(const a of R.anemones){
      const as=a.s;
      ctx.fillStyle="#344b43";ctx.beginPath();ctx.ellipse(a.x,a.y+2*as,19*as,5*as,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#785c59";ctx.beginPath();
      ctx.moveTo(a.x-12*as,a.y+2*as);ctx.quadraticCurveTo(a.x-8*as,a.y-7*as,a.x-15*as,a.y-12*as);
      ctx.lineTo(a.x+15*as,a.y-12*as);ctx.quadraticCurveTo(a.x+8*as,a.y-5*as,a.x+12*as,a.y+2*as);ctx.closePath();ctx.fill();
      const count=mobile?13:19;
      for(let j=0;j<count;j++){
        const u=j/(count-1),angle=-Math.PI+.18+u*(Math.PI-.36);
        const len=(16+12*Math.sin(u*Math.PI)+4*Math.sin(j*2.4))*as;
        const bx=a.x+(u-.5)*25*as,by=a.y-10*as;
        const current=.55*Math.sin(t*.48+a.x*.002)+.30*Math.sin(t*.83+a.ph);
        const wave=current*.9+Math.sin(t*1.45+a.ph+j*.65)*.65;
        const ex=bx+Math.cos(angle)*len+wave*8*as;
        const ey=by+Math.sin(angle)*len+Math.cos(t*1.1+j)*1.7*as;
        ctx.strokeStyle=a.col;ctx.globalAlpha=j%2?.92:.68;ctx.lineWidth=(j%2?2.5:1.8)*as;
        ctx.beginPath();ctx.moveTo(bx,by);
        ctx.bezierCurveTo(bx+Math.cos(angle)*len*.3,by-len*.65,
          ex-wave*6*as,ey+len*.35,ex,ey);ctx.stroke();
        ctx.fillStyle="#d0b59b";ctx.beginPath();ctx.arc(ex,ey,.85*as,0,Math.PI*2);ctx.fill();
      }
      ctx.globalAlpha=1;
    }

    drawCaustics(R,ctx,light,t,W,H,1);

    // Clownfish dart out of their anemones, hover, and quickly retreat into the tentacles.
    R.anemones.forEach((home,i)=>{
      const cycle=((t+i*3.7)%10+10)%10;
      let out;
      if(cycle<1.4)out=0;
      else if(cycle<2.1)out=smooth((cycle-1.4)/.7);
      else if(cycle<5.8)out=1;
      else if(cycle<6.5)out=1-smooth((cycle-5.8)/.7);
      else if(cycle<8.1)out=.18+.12*Math.sin((cycle-6.5)*3);
      else out=.18*(1-smooth((cycle-8.1)/1.9));
      const side=Math.floor((t+i*3.7)/10)%2===0?1:-1;
      const travel=cycle<4?1:-1;
      const dir=cycle<2.1?side:cycle<5.8?side*(cycle<4?1:Math.cos((cycle-4)*1.5)>=0?1:-1):-side;
      const hx=home.x+side*out*(29+Math.sin(t*.9+i)*5)*home.s;
      const hy=home.y-14*home.s-out*(21+Math.sin(t*1.7+i)*4)*home.s;
      ctx.globalAlpha=.45+.55*clamp(out*2.5,0,1);
      fish(hx,hy,(i?4.5:5.4)*Math.max(.9,s)*Math.sqrt(unit),
        dir||travel,t*(cycle>1.4&&cycle<2.1||cycle>5.8&&cycle<6.5?17:8)+i,
        "#df8840","#c8753c",true);
      ctx.globalAlpha=1;
    });

    // A seahorse drifts upright near the right-hand reef.
    {
      const hx=W*.80+Math.sin(t*.16)*12*s,hy=H*.57+Math.sin(t*.65)*6*s;
      const hs=Math.max(.85,s)*Math.sqrt(unit);
      ctx.save();ctx.translate(hx,hy);ctx.scale(hs,hs);ctx.rotate(Math.sin(t*.5)*.08);
      ctx.strokeStyle="#b6a16d";ctx.fillStyle="#b6a16d";ctx.lineCap="round";
      ctx.lineWidth=3.2;ctx.beginPath();ctx.moveTo(0,-7);
      ctx.bezierCurveTo(6,0,3,7,-1,10);
      ctx.bezierCurveTo(-7,15,-8,7,-3,7);
      ctx.bezierCurveTo(0,7,-1,11,-3,10);ctx.stroke();
      ctx.beginPath();ctx.ellipse(1,-9,3.7,4.5,-.25,0,Math.PI*2);ctx.fill();
      ctx.lineWidth=2.2;ctx.beginPath();ctx.moveTo(2,-9);ctx.lineTo(8,-8);ctx.stroke();
      ctx.fillStyle="rgba(184,190,145,.65)";ctx.beginPath();
      ctx.ellipse(-3,-1,2.5+Math.sin(t*12),.0+3, -.5,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#10222a";ctx.beginPath();ctx.arc(2,-10,.8,0,Math.PI*2);ctx.fill();
      ctx.restore();
    }

    // Crab walks sideways along the sand, with pauses between short walks.
    {
      const period=12,phase=(t%period)/period;
      const cycle=Math.floor(t/period);
      const move=clamp((phase-.18)/.48,0,1);
      const eased=ease(move);
      const a=cycle%2===0?.48:.56,b=cycle%2===0?.56:.48;
      const cx=W*lerp(a,b,eased),cy=H*.955;
      const walking=move>0&&move<1;
      const cs=Math.max(.8,s)*Math.sqrt(unit);
      ctx.save();ctx.translate(cx,cy);ctx.scale(cs,cs);
      ctx.strokeStyle="#b8795d";ctx.fillStyle="#a9654e";ctx.lineWidth=1.2;ctx.lineCap="round";
      for(const side of [-1,1]){
        for(let j=0;j<3;j++){
          const step=walking?Math.sin(t*10+j*1.8)*1.5:0;
          ctx.beginPath();ctx.moveTo(side*3,-2+j);
          ctx.lineTo(side*(7+j*1.3),-3+j*1.5+step*.3);
          ctx.lineTo(side*(9+j*1.5)+step,2+j*.5);ctx.stroke();
        }
        ctx.beginPath();ctx.moveTo(side*4,-3);ctx.lineTo(side*8,-6);
        ctx.lineTo(side*7,-9);ctx.stroke();
        ctx.beginPath();ctx.arc(side*7,-10,2.2,0,Math.PI*1.65);ctx.fill();
      }
      ctx.beginPath();ctx.ellipse(0,-2,6,3.5,0,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="#101b20";
      ctx.fillRect(-2.6,-5,1.2,1.2);ctx.fillRect(1.5,-5,1.2,1.2);
      ctx.restore();
    }

    // Cleaner shrimp forage along the sandy bottom in short hops.
    for(let i=0;i<(mobile?2:3);i++){
      const base=[.16,.68,.91][i];
      const hop=Math.max(0,Math.sin(t*1.7+i*2));
      const x=W*base+Math.sin(t*.19+i*1.8)*W*.025;
      const y=H*(.965-i*.009)-hop*hop*5*s;
      const dir=Math.cos(t*.19+i*1.8)>=0?1:-1;
      const z=Math.max(.85,Math.min(1.5,s))*Math.sqrt(unit);
      ctx.save();ctx.translate(x,y);ctx.scale(dir*z,z);
      ctx.strokeStyle="rgba(224,183,158,.78)";ctx.lineWidth=.65;
      ctx.beginPath();
      for(let j=0;j<3;j++){ctx.moveTo(-2+j*2,1);ctx.lineTo(-3+j*2+Math.sin(t*8+j)*.7,4);}
      ctx.moveTo(4,-1);ctx.quadraticCurveTo(9,-7,12,-5);
      ctx.moveTo(4,0);ctx.quadraticCurveTo(10,-2,13,1);
      ctx.stroke();
      ctx.fillStyle=i===1?"#c7a36d":"#c98278";
      ctx.beginPath();ctx.moveTo(-4,0);ctx.quadraticCurveTo(-8,-5,-9,1);
      ctx.lineTo(-4,2);ctx.quadraticCurveTo(0,3,4,0);ctx.quadraticCurveTo(6,-3,1,-3);
      ctx.quadraticCurveTo(-3,-3,-4,0);ctx.fill();
      ctx.strokeStyle="rgba(238,224,204,.75)";ctx.beginPath();ctx.moveTo(-1,-2);ctx.lineTo(0,1);ctx.stroke();
      ctx.restore();
    }

    // Suspended marine particles; at night some glow faintly.
    ctx.fillStyle=light.night>.5?"#75e0d2":"#c4e2d8";
    for(const p of R.particles){
      const py=(((p.y-t*p.v)%1)+1)%1;
      const px=(((p.x+Math.sin(t*.15+p.ph)*.012+t*.0015)%1)+1)%1;
      const pulse=.5+.5*Math.sin(t*.8+p.ph);
      const pr=p.r*Math.max(.8,Math.min(1.4,s));
      if(light.night>.3){
        ctx.globalAlpha=light.night*.10*pulse;
        ctx.beginPath();ctx.arc(px*W,py*H,pr*3.5,0,Math.PI*2);ctx.fill();
      }
      ctx.globalAlpha=.16+(.22+.30*light.night)*pulse;
      ctx.beginPath();ctx.arc(px*W,py*H,pr,0,Math.PI*2);ctx.fill();
    }
    ctx.globalAlpha=1;
    R.drawn=now;R.frames++;R.static=rm;R.staticKey=key;R.staticMinute=light.minute;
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
        clearCatch(sc);
        hideSpray(sc);
        if(sc.reach&&sc.reach.active)stopReach(sc);
        if (sc.eventEl) clearEvent(sc);
        continue;
      }
      syncHeld(sc);
      if (!sc.visible) { clearCatch(sc); hideSpray(sc); if(sc.reach&&sc.reach.active)stopReach(sc); continue; }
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
        if(sc.name==="shift"){
          const p=pnlRect();
          if(p){
            if(pnlVisit.active){
              const dest=pnlPerchCoins(g,n,bs)[i];
              x=lerp(x,dest[0],pnlVisit.perch);y=lerp(y,dest[1],pnlVisit.perch);
              x-=pnlVisit.dir*pnlVisit.swim*18;
              y=lerp(y,clamp(cy+(i-.5)*size*.55,bs,H-bs),pnlVisit.swim*.65);
            }
            const q=avoidPnl({x,y},p,bs);x=q.x;y=q.y;
          }
        }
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

      drawCatch(sc,g,now,rm,bs);
      updateCatchGaze(sc,g,now,rm);
      applyCatchEyes(sc);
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
            attr(sc.actionArm,"data-arm",sc.eventBorrow!=null?sc.eventBorrow:(side<0?1:6));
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
      drawReef(sc,g,now,rm);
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
    const obstacles = [];
    for (const it of sc.items) if (it.x != null) obstacles.push({x:it.x-20,y:it.y-16,w:40,h:48});
    obstacles.push({x:g.x-5,y:g.y-5,w:g.w+10,h:g.h+18});
    obstacles.push({x:g.cx-g.w*.95,y:g.cy,w:g.w*1.9,h:g.h*1.35});
    const overlap = (a,b) => Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    const candidates = [origin];
    const xs = [origin.left, (g.W-rw)/2, Math.min(g.W-rw-8, Math.max(8,g.cx-rw/2))];
    const bottomHeld = Math.max(...sc.items.map(it => (it.baseY ?? it.y) + 14)) + 20;
    const topHeld = Math.min(...sc.items.map(it => (it.baseY ?? it.y) - 14));
    const ys = [bottomHeld, bottomHeld+3, topHeld-rh-4, g.H-rh-5, g.H-rh-30, 6, origin.top];
    for (const y of ys) for (const x of xs) candidates.push({left:clamp(x,4,Math.max(4,g.W-rw-4)),top:clamp(y,2,Math.max(2,g.H-rh-2))});
    for(let row=0;row<=8;row++)for(let col=0;col<=4;col++){
      candidates.push({left:4+(Math.max(4,g.W-rw-4)-4)*col/4,
                       top:4+(Math.max(4,g.H-rh-4)-4)*row/8});
    }
    const hot = Array.from(sc.rootEl.querySelectorAll(".kb-hotb")).map(e => ({x:e.offsetLeft,y:e.offsetTop,w:e.offsetWidth,h:e.offsetHeight}));
    const readPlaque=pnlRect();
    if(readPlaque)hot.push({x:readPlaque.l-5,y:readPlaque.t-5,w:readPlaque.w+10,h:readPlaque.h+10});
    if(sc.whale&&!sc.whale.hidden){
      const wr=sc.whale.getBoundingClientRect();
      if(wr.width&&wr.height)obstacles.push({x:(wr.left-g.sr.left)/g.sx-sc.rootEl.clientLeft,
        y:(wr.top-g.sr.top)/g.sy-sc.rootEl.clientTop,w:wr.width/g.sx,h:wr.height/g.sy});
    }
    let best=null, bestScore=Infinity;
    for (const c of candidates) {
      const box={x:c.left,y:c.top,w:rw,h:rh};
      let score=obstacles.reduce((a,o)=>a+overlap(box,o)*8,0)+hot.reduce((a,o)=>a+overlap(box,o)*12,0);
      score += (Math.abs(c.left-origin.left)+Math.abs(c.top-origin.top))*.45;
      if(score<bestScore){bestScore=score;best=c;}
    }
    const now = performance.now();
    if (ro._olBest && now - ro._olAt < 450 &&
        !overlap({x:ro._olBest.left,y:ro._olBest.top,w:rw,h:rh},
                 {x:g.x,y:g.y,w:g.w,h:g.h})) {
      best = ro._olBest;
    } else {
      if (ro._olBest) {
        const c = ro._olBest, box = {x:c.left,y:c.top,w:rw,h:rh};
        const score = obstacles.reduce((a,o)=>a+overlap(box,o)*8,0)+hot.reduce((a,o)=>a+overlap(box,o)*12,0)
          + (Math.abs(c.left-origin.left)+Math.abs(c.top-origin.top))*.45;
        if (c.left+rw <= g.W && c.top+rh <= g.H && score <= bestScore + 260) best = c;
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
    } else if(!(sc.name==="shift"&&pnlRect())) {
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

  function bubbleOutline(ctx,r,q,t){
    const kind=q.kind;
    const N=32,pts=[];
    const wobble1=Math.sin(t*q.freq*1.7+q.ph);
    const wobble2=Math.sin(t*q.freq*2.63+q.ph*1.9);
    const deform=kind==="large"?1:kind==="medium"?.55:.08;
    for(let i=0;i<N;i++){
      const a=i/N*Math.PI*2,cs=Math.cos(a),sn=Math.sin(a);
      let x=cs,y=sn;
      if(kind==="large"){
        x=cs*(1.30+.15*wobble1);
        if(sn<0){
          y=sn*(q.cap?.78:.60-.09*wobble1);
        }else if(q.cap){
          // A rounded dome over an indented, wobbling underside.
          y=sn*.48-q.capDepth*Math.pow(sn,3)+.09*Math.sin(cs*4.5+t*q.freq*1.8+q.ph)*sn;
        }else{
          y=sn*(.65+.10*wobble1)+.07*wobble2*Math.sin(cs*3.5)*sn;
        }
      }else if(kind==="medium"){
        x=cs*(1.14+.09*wobble1);
        y=sn*(.82-.09*wobble1);
      }
      const irregular=deform*(.035*Math.sin(3*a+t*q.freq+q.ph)+.025*Math.cos(2*a-t*q.freq*1.3+q.ph));
      const tilt=deform*.12*Math.cos(t*q.freq+q.ph);
      x*=1+irregular;y*=1+irregular;
      pts.push([(x*Math.cos(tilt)-y*Math.sin(tilt))*r,(x*Math.sin(tilt)+y*Math.cos(tilt))*r]);
    }
    ctx.beginPath();
    const last=pts[N-1],first=pts[0];
    ctx.moveTo((last[0]+first[0])/2,(last[1]+first[1])/2);
    for(let i=0;i<N;i++){
      const p=pts[i],n=pts[(i+1)%N];
      ctx.quadraticCurveTo(p[0],p[1],(p[0]+n[0])/2,(p[1]+n[1])/2);
    }
    ctx.closePath();
  }

  function renderWaterBubble(ctx,q,x,y,r,t,alpha){
    ctx.save();
    ctx.translate(x,y);
    ctx.globalAlpha=alpha;
    bubbleOutline(ctx,r,q,t);
    const fill=ctx.createRadialGradient(r*.12,r*.16,r*.08,0,0,r*1.3);
    fill.addColorStop(0,"rgba(160,215,226,.015)");
    fill.addColorStop(.60,"rgba(105,183,202,.035)");
    fill.addColorStop(.82,"rgba(4,35,48,.20)");
    fill.addColorStop(.94,"rgba(157,222,235,.18)");
    fill.addColorStop(1,"rgba(208,244,250,.28)");
    ctx.fillStyle=fill;ctx.fill();

    ctx.save();
    ctx.clip();
    // Dark refraction band just inside the lower edge and sides.
    ctx.lineWidth=Math.max(.8*q.k,r*.20);
    ctx.strokeStyle="rgba(1,19,30,.65)";
    ctx.beginPath();
    ctx.ellipse(0,-r*.03,r*(q.kind==="large"?1.04:.87),r*(q.kind==="large"?.57:.86),0,.02,Math.PI-.02);
    ctx.stroke();
    ctx.lineWidth=Math.max(.55*q.k,r*.10);
    ctx.strokeStyle="rgba(2,25,36,.38)";
    ctx.beginPath();
    ctx.ellipse(r*.03,0,r*(q.kind==="large"?1.02:.86),r*(q.kind==="large"?.65:.85),0,Math.PI*.92,Math.PI*1.35);
    ctx.stroke();

    // Subtle inverted refraction and a lower caustic, leaving the centre transparent.
    if(q.kind!=="small"&&q.kind!=="tiny"){
      ctx.strokeStyle="rgba(154,218,224,.15)";
      ctx.lineWidth=Math.max(.6*q.k,r*.12);
      ctx.beginPath();
      ctx.moveTo(-r*.55,r*.12);
      ctx.quadraticCurveTo(-r*.05,r*(.28+.05*Math.sin(t*q.freq+q.ph)),r*.58,-r*.02);
      ctx.stroke();
    }
    ctx.lineCap="round";
    ctx.strokeStyle="rgba(193,239,246,.56)";
    ctx.lineWidth=Math.max(.6*q.k,r*.10);
    ctx.beginPath();
    const by=q.kind==="large"?(q.cap?.10:.39):.66;
    ctx.moveTo(-r*.38,r*by);
    ctx.quadraticCurveTo(r*.08,r*(by+.13),r*.48,r*(by-.05));
    ctx.stroke();
    ctx.restore();

    bubbleOutline(ctx,r,q,t);
    const rim=ctx.createLinearGradient(-r*.25,-r,r*.3,r*.8);
    rim.addColorStop(0,"rgba(239,253,255,.96)");
    rim.addColorStop(.35,"rgba(165,222,235,.68)");
    rim.addColorStop(.72,"rgba(116,190,211,.48)");
    rim.addColorStop(1,"rgba(190,234,243,.76)");
    ctx.strokeStyle=rim;
    ctx.lineWidth=Math.max(.65*q.k,Math.min(1.15*q.k,r*.15));
    ctx.stroke();

    // Strongest reflection sits on the upper surface.
    const top=q.kind==="large"?(q.cap?-.65:-.52):q.kind==="medium"?-.62:-.65;
    ctx.lineCap="round";
    ctx.strokeStyle="rgba(255,255,255,.93)";
    ctx.lineWidth=Math.max(.8*q.k,r*.13);
    ctx.beginPath();
    ctx.moveTo(-r*.48,r*(top+.19));
    ctx.quadraticCurveTo(-r*.22,r*(top-.12),r*.16,r*(top+.01));
    ctx.stroke();
    if(q.kind==="large"||q.kind==="medium"){
      ctx.fillStyle="rgba(255,255,255,.78)";
      ctx.beginPath();ctx.arc(r*.36,r*(top+.13),Math.max(.45*q.k,r*.055),0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha=1;
  }

  function drawWhaleBubbles(sc,g,w,ww,b,dt,rm){
    if(!sc.bubbleCanvas||sc.bubbleCanvas.parentNode!==sc.whaleLayer){
      sc.bubbleCanvas=document.createElement("canvas");
      sc.bubbleCanvas.className="ol-whale-bubbles";
      sc.bubbleCanvas.setAttribute("aria-hidden","true");
      sc.whaleLayer.appendChild(sc.bubbleCanvas);
      w.bubbleItems=[];w.bubbleQueue=[];w.bubbleTrail=[];sc.bubbleRegion=null;
    }
    const cv=sc.bubbleCanvas;
    if(rm){
      w.bubbleItems=[];w.bubbleQueue=[];w.bubbleTrail=[];
      setStyle(cv,"display","none");
      return;
    }
    if(!w.bubbleTrail)w.bubbleTrail=[];
    if(w.clusterNext==null)w.clusterNext=w.time+rand(1.5,3);
    const surface=sc.name==="octo"?Math.max(0,b.top-2):1;
    const k=1/clamp(Math.min(g.sx,g.sy),.35,1.5);

    function makeBubble(kind,burstSpeed){
      const r=kind==="large"?rand(8.2,11.6):kind==="medium"?rand(4.8,7.2):rand(2.5,3.8);
      const base=kind==="large"?rand(24,34):kind==="medium"?rand(19,30):rand(13,25);
      return {r:r*k,k,kind,ph:rand(0,Math.PI*2),freq:rand(2.8,5.1),
        speed:clamp(base*burstSpeed*rand(.65,1.4),9,57)*k,
        spread:rand(-1.65,1.65)*k,spiral:Math.random()<.6,
        cap:kind==="large"&&Math.random()<.7,capDepth:rand(.25,.43),
        splitAt:null,pop:null,trailAt:0};
    }

    if(w.time>=w.clusterNext){
      const roll=Math.random();
      const burst=roll<.25?"small":roll<.53?"big":"mixed";
      const burstSpeed=rand(.65,1.4);
      const count=4+Math.floor(Math.random()*4);
      const fromMouth=Math.random()<.3;
      let delay=0;
      for(let i=0;i<count;i++){
        let kind;
        const v=Math.random();
        if(burst==="small")kind=v<.65?"small":v<.95?"medium":"large";
        else if(burst==="big")kind=v<.48?"large":v<.83?"medium":"small";
        else kind=v<.30?"large":v<.67?"medium":"small";
        if(i===0&&burst==="small")kind="medium";
        if(i===0&&burst!=="small")kind="large";
        const q=makeBubble(kind,burstSpeed);
        Object.assign(q,{at:w.time+delay,fromMouth,dx:rand(-2,2)*k,dy:rand(-1,1)*k,burstSpeed});
        if(kind==="large"&&(i===0?Math.random()<.8:Math.random()<.35))q.splitAt=rand(1.05,1.9);
        w.bubbleQueue.push(q);
        delay+=rand(.16,.36);
      }
      w.clusterNext=w.time+rand(4.5,7.5);
    }
    for(let i=0;i<w.bubbleQueue.length;){
      const q=w.bubbleQueue[i];
      if(w.time<q.at){i++;continue;}
      w.bubbleQueue.splice(i,1);
      const origin=q.fromMouth?w.mouth:w.blow;
      if(!origin||origin.y<surface+q.r*1.2)continue;
      if(w.bubbleItems.length>=16)w.bubbleItems.shift();
      w.bubbleItems.push(Object.assign(q,{x:origin.x+q.dx,y:origin.y+q.dy,birth:w.time}));
    }

    const items=w.bubbleItems,trail=w.bubbleTrail;
    for(let i=trail.length-1;i>=0;i--){
      const p=trail[i];
      p.y-=p.speed*dt;
      if(w.time-p.birth>p.life||p.y<surface)trail.splice(i,1);
    }
    if(!items.length&&!trail.length){setStyle(cv,"display","none");return;}
    const width=Math.max(1,g.W),height=Math.max(1,g.H);

    // Split irregular large bubbles after they leave the whale.
    for(let i=items.length-1;i>=0;i--){
      const q=items[i];
      if(q.splitAt==null||q.pop!=null||w.time-q.birth<q.splitAt)continue;
      if(q.y<surface+q.r*2.5){q.splitAt=null;continue;}
      items.splice(i,1);
      const count=Math.random()<.5?2:3;
      for(let j=0;j<count;j++){
        const child=makeBubble(j===0?"medium":j===1?(Math.random()<.5?"medium":"small"):"small",q.burstSpeed||1);
        child.r*=rand(.85,1.08);
        const side=j-(count-1)/2;
        Object.assign(child,{x:(q.drawX??q.x)+side*q.r*1.05,y:q.y+rand(-2,2)*k,
          birth:w.time,child:true,spread:side*rand(1.0,1.5)*k});
        if(items.length>=18)items.shift();
        items.push(child);
      }
    }

    for(let i=0;i<items.length;i++){
      for(let j=i+1;j<items.length;j++){
        const a=items[i],b=items[j];
        if(a.pop!=null||b.pop!=null)continue;
        const ax=a.drawX??a.x,ay=a.y,bx=b.drawX??b.x,by=b.y;
        const dx=bx-ax,dy=(by-ay)*1.15;
        const d=Math.hypot(dx,dy);
        const minimum=(a.r+b.r)*1.08;
        if(d>=minimum)continue;
        const dir=Math.abs(dx)>.05?(dx<0?-1:1):((i+j)%2?1:-1);
        const push=(minimum-d)*Math.min(1,dt*12)*.5;
        a.x-=dir*push;b.x+=dir*push;
      }
    }

    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const q of items.concat(trail)){
      const x=q.drawX??q.x,m=(q.r*2+24*q.k);
      minX=Math.min(minX,q.x-m,x-m);maxX=Math.max(maxX,q.x+m,x+m);
      minY=Math.min(minY,q.y-m);maxY=Math.max(maxY,q.y+m);
      if(q.pop!=null){minY=Math.min(minY,surface-m);maxY=Math.max(maxY,surface+m);}
    }
    if(!Number.isFinite(minX)){setStyle(cv,"display","none");return;}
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
    if(cv.width!==bw||cv.height!==bh){cv.width=bw;cv.height=bh;}
    setStyle(cv,"width",region.w+"px");setStyle(cv,"height",region.h+"px");
    setStyle(cv,"display","block");
    const ctx=cv.getContext("2d");
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,region.w,region.h);
    ctx.transform(1,0,0,1,-region.x,-region.y);
    ctx.globalAlpha=1;

    for(const p of trail){
      const u=(w.time-p.birth)/p.life;
      ctx.globalAlpha=(1-u)*.68;
      ctx.strokeStyle="rgba(190,231,241,.9)";
      ctx.lineWidth=.65*p.k;
      ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.stroke();
      ctx.fillStyle="rgba(235,251,255,.8)";
      ctx.fillRect(p.x-p.r*.45,p.y-p.r*.65,Math.max(.5,p.r*.55),Math.max(.5,p.r*.55));
    }
    ctx.globalAlpha=1;

    for(let i=items.length-1;i>=0;i--){
      const q=items[i],t=w.time-q.birth;
      if(q.pop==null){
        q.y-=(q.speed+Math.min(t,6)*1.1*q.k)*dt;
        if(q.y-q.r<=surface+1){q.y=surface+1+q.r*.4;q.pop=w.time;}
      }
      const grow=1+Math.min(t,6)*.045;
      const emerge=ease(t/.18);
      const r=q.r*grow*(q.child?.75+.25*emerge:.4+.6*emerge);
      if(q.pop!=null){
        const u=(w.time-q.pop)/.32;
        if(u>=1){items.splice(i,1);continue;}
        ctx.strokeStyle="rgba(204,240,255,"+(.7*(1-u)).toFixed(3)+")";
        ctx.lineWidth=.9*q.k;
        ctx.beginPath();
        ctx.ellipse(q.drawX??q.x,surface+2,r*(1+u*.65),Math.max(.5,r*.65*(1-u)),0,0,Math.PI*2);
        ctx.stroke();
        continue;
      }
      if(t>16){items.splice(i,1);continue;}
      let lateral=0;
      if(q.kind!=="small"){
        const amp=(q.kind==="large"?6.0:3.4)*q.k;
        const phase=t*q.freq*.72;
        if(q.spiral){
          lateral=(Math.sin(phase+q.ph)-Math.sin(q.ph))*.72*amp
            +(Math.sin(phase*2+q.ph*.7)-Math.sin(q.ph*.7))*.18*amp;
        }else{
          const tri=Math.asin(Math.sin(phase+q.ph));
          const initial=Math.asin(Math.sin(q.ph));
          lateral=(tri-initial)/Math.PI*1.65*amp;
        }
        lateral*=Math.min(1,t*1.4);
      }else{
        lateral=(Math.sin(t*2+q.ph)-Math.sin(q.ph))*.55*q.k*Math.min(1,t);
      }
      let x=q.x+q.spread*15*ease(t/1.5)+lateral;
      x=clamp(x,r+2,Math.max(r+2,width-r-2));
      q.drawX=x;
      if((q.kind==="large"||q.kind==="medium")&&t>.2&&w.time>=q.trailAt){
        q.trailAt=w.time+rand(.13,.25);
        if(trail.length>=36)trail.shift();
        trail.push({x:x+rand(-r*.3,r*.3),y:q.y+r*.65,r:rand(.55,1.35)*q.k,k:q.k,
          speed:q.speed*rand(.35,.65),birth:w.time,life:rand(.55,1.15)});
      }
      renderWaterBubble(ctx,q,x,q.y,r,t,Math.min(1,t/.10+.25));
    }
    if(!items.length&&!trail.length)setStyle(cv,"display","none");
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
        if(sc.name==="shift"){
          const levels=[rand(.02,.2),rand(.35,.62),rand(.75,.98)];
          const choices=levels.filter(d=>Math.abs(d-w.depth)>.2);
          w.target=choices.length?choices[Math.floor(Math.random()*choices.length)]:rand(0,1);
          w.nextDepth=w.time+rand(4,8);
        }else{
          w.target=w.depth>.5?rand(.08,.38):rand(.62,.92);
          w.nextDepth=w.time+rand(5,9);
        }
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
    let y=lerp(minTop,maxTop,sc.name==="shift"?.01+.98*depth:.18+.76*depth);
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
    if(sc.name==="shift"){
      const plaque=pnlRect();
      if(plaque){
        const yy=y*g.sy,xx=x*g.sx;
        const gap=Math.max(plaque.l-(x+ww),x-plaque.r,0);
        const influence=1-smooth(clamp(gap/85,0,1));
        const limit=plaque.t-wh-10;
        if(y>limit)y=lerp(y,Math.max(2,limit),influence);
      }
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
    if(sc.reef&&sc.reef.light){
      const R=sc.reef,light=R.light,intensity=light.intensity*(light.isNight?.35:.42);
      if(intensity>.005){
        ctx.save();
        ctx.globalCompositeOperation="source-atop";
        ctx.globalAlpha=intensity;
        ctx.fillStyle=causticPattern(ctx,R,light,rm?2:R.time,.65);
        ctx.fillRect(0,0,cssW,cssH);
        ctx.restore();
      }
    }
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
  function chartCards(){
    return Array.from(document.querySelectorAll("#actPos .ap-card")).filter(e=>{
      const b=e.getBoundingClientRect();
      return b.width>0&&b.height>0;
    });
  }
  function chartCard(a){
    const cards=chartCards();
    const named=cards.find(e=>{const n=e.querySelector(".ap-name");return n&&n.textContent===a.name;});
    return named||null;
  }
  function chartPoint(a,card){
    const b=card.getBoundingClientRect();
    const m=a.map;
    let x=b.left+b.width*.5,y=b.top+b.height*.5,nx=0,ny=1;
    const boundary=m.boundary;
    if(b.bottom<=boundary.top+4){y=b.bottom-2;ny=1;}
    else if(b.top>=boundary.bottom-4){y=b.top+2;ny=-1;}
    else{
      // Touch the edge that faces the octopus.
      const hx=m.cr.left+a.hx*m.sx,hy=m.cr.top+a.hy*m.sy;
      const dx=hx-x,dy=hy-y;
      if(Math.abs(dx)/Math.max(1,b.width)>Math.abs(dy)/Math.max(1,b.height)){
        nx=dx<0?-1:1;ny=0;x=nx<0?b.left+2:b.right-2;
      }else{
        ny=dy<0?-1:1;y=ny<0?b.top+2:b.bottom-2;
      }
    }
    const t=a.t;
    let contact=false;
    if(t>=1.55&&t<2.85){
      const u=(t-1.55)/1.3;
      if(a.slide){
        const slide=Math.sin(u*Math.PI*2-.2);
        if(nx===0)x+=slide*Math.min(b.width*.28,42);
        else y+=slide*Math.min(b.height*.25,12);
        contact=true;
      }else{
        const away=Math.pow(Math.sin(u*Math.PI*2),2)*7;
        x+=nx*away;y+=ny*away;
        contact=true;
      }
    }
    return {x,y,b,contact};
  }
  function stopReach(sc){
    const r=sc&&sc.reach;
    if(!r)return;
    hideReach(sc);
    if(r.active&&r.active.chart){
      document.querySelectorAll(".ol-chart-check").forEach(e=>e.classList.remove("ol-chart-check"));
    }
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
    if(name==="shift"&&r.chartNext==null)r.chartNext=now+rand(10000,25000);
    if(r.active){
      r.active.t+=dt;
      const a=r.active;
      if(a.chart){
        a.map=m;
        const card=chartCard(a);
        if(!card||document.hidden){stopReach(sc);}
        else{
          const q=chartPoint(a,card);
          a.x=(q.x-cr.left)/m.sx;a.y=(q.y-cr.top)/m.sy;
          a.amount=a.t<1.55?smooth(a.t/1.55):a.t<2.85?1:1-smooth(clamp((a.t-2.85)/1.35,0,1));
          document.querySelectorAll(".ol-chart-check").forEach(e=>{if(e!==card||!q.contact)e.classList.remove("ol-chart-check");});
          if(q.contact&&!card.classList.contains("ol-chart-check"))card.classList.add("ol-chart-check");
          if(a.t>=4.2)stopReach(sc);
        }
      }else if(a.t>=6.4)stopReach(sc);
    }
    if(name==="shift"&&!r.active&&now>=r.chartNext){
      const busy=sleeping||pnlVisit.active||pnlDue()||sc.event||sc.catching||document.hidden;
      const cards=chartCards();
      const candidates=Object.keys(r.candidates).map(i=>r.candidates[i]);
      if(!busy&&cards.length&&candidates.length){
        const order=[];
        for(let k=0;k<cards.length;k++)order.push(( (r.chartCycle||0)+k )%cards.length);
        let index=order.find(k=>{
          const b=cards[k].getBoundingClientRect();
          return b.bottom>0&&b.top<window.innerHeight&&b.right>0&&b.left<window.innerWidth&&
            b.top>boundary.top-450&&b.bottom<boundary.bottom+450;
        });
        if(index!=null){
          const card=cards[index],b=card.getBoundingClientRect();
          const targetX=(b.left+b.width/2-cr.left)/m.sx;
          const used=r.chartUsed||(r.chartUsed={});
          const cycle=(r.chartCount||0);
          candidates.sort((a,c)=>{
            const ua=used[a.i]??-1,uc=used[c.i]??-1;
            if(ua!==uc)return ua-uc;
            const side=targetX<a.hx?-1:1;
            return (Math.sign(a.i-3.5)===side?0:1)-(Math.sign(c.i-3.5)===side?0:1);
          });
          // Repeatedly alternate toward the target side when usage is equal; all free arms take turns.
          const chosen=candidates[0];
          const nameEl=card.querySelector(".ap-name");
          const a={chart:true,i:chosen.i,index,name:nameEl?nameEl.textContent:"",t:0,
            hx:chosen.hx,hy:chosen.hy,map:m,slide:cycle%2===1,amount:0,x:0,y:0};
          const q=chartPoint(a,card);
          a.x=(q.x-cr.left)/m.sx;a.y=(q.y-cr.top)/m.sy;
          used[a.i]=cycle+1;
          r.chartCount=cycle+1;r.chartCycle=(index+1)%cards.length;
          r.active=a;r.lastArm=a.i;r.drawn=now;
          r.chartNext=now+rand(10000,25000);
          r.next=Math.max(r.next,now+6500);
        }else r.chartNext=now+1500;
      }else r.chartNext=now+1000;
    }
    if(!r.active&&now>=r.next){
      if(sleeping||(sc.swim&&sc.swim.surface)||(name==="shift"&&(pnlVisit.active||pnlDue()))){r.next=now+1500;return;}
      if(name==="shift"&&r.chartNext-now<6800){r.next=now+1500;return;}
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
    if(a.chart)return [lerp(x,a.x,a.amount||0),lerp(y,a.y,a.amount||0)];
    const amount=t<2.3?smooth(t/2.3):t<3.5?1:1-smooth((t-3.5)/2.9);
    // Store relative targets so resizing during a reach cannot send the arm far away.
    return [lerp(x,a.x,amount),lerp(y,a.y,amount)];
  }

  function reachOutside(name,i,draw){
    const sc=scenes.find(s=>s.name===name),r=sc&&sc.reach;
    if(!r||!r.active||r.active.i!==i||reduced()||!r.map)return;
    const {cr,boundary,sx,sy}=r.map;
    let pad=180;
    if(r.active.chart){
      const a=r.active,ax=cr.left+a.x*sx,ay=cr.top+a.y*sy;
      // Stable padding prevents reallocating the overlay canvas on every frame.
      if(!a.pad)a.pad=Math.max(180,Math.ceil(Math.max(boundary.top-ay,ay-boundary.bottom,boundary.left-ax,ax-boundary.right,0)+60));
      pad=a.pad;
    }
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
    chartReach: (name,i) => {
      const sc=scenes.find(s=>s.name===name),a=sc&&sc.reach&&sc.reach.active;
      return a&&a.chart&&a.i===i?{amount:a.amount||0,t:a.t,slide:a.slide}:null;
    },
    anatomyPoints,
    crownPoint,
    pnlMotion,
    pnlDue,
    pnlArm,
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
      return [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !held.includes(i)&&!(sc.catching&&sc.catching.borrowed&&sc.catching.arm===i));
    },
    placeReadout: () => {
      const sc = scenes[0];
      if (sc.geometry && sc.items && sc.rootEl && sc.rootEl.isConnected) avoidReadout(sc, sc.geometry);
    },
    status: () => ({ mood, sleeping, whale: whaleMood, whaleVisible: scenes.some(sc => !!(sc.whale && !sc.whale.hidden && visible(sc))), held: pos.map((p) => p.market),
      active: active && active.type, queued: queue.length, history: history.slice(),
      slip: (()=>{const sc=scenes.find(q=>q.catching);if(!sc)return null;const c=sc.catching;return {scene:sc.name,key:c.coin.key,phase:c.phase,dir:c.dir,kind:c.kind,arm:c.arm,owner:c.owner,swap:c.swap};})(), slipStats: Object.assign({}, slipStats), slipIn: (()=>{const sc=pickScene();return sc&&sc.catchNext!=null?Math.max(0,sc.catchNext-sc.catchClock):0;})(),
      arms: Object.fromEntries(scenes.map((sc) => [sc.name, { held: data ? heldMap(sc).slice() : [], replaced: plan(sc, -1) }])) })
  };
})();
