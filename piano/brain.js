// The player: which hand and finger takes each note (search), and how the fingers move (the trained network). Mirrors live.py and duet.py.
const SUB = 10, FAR = 20, N = 65, clip = (x, a, b) => Math.min(b, Math.max(a, x));
const half = h => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15) };

export class Policy {
  constructor(table, buf, limit = 8, bound = true) {
    this.t = {}; this.limit = limit; this.bound = bound;
    for (const [n, shape, kind, o] of table) { const len = shape.reduce((a, b) => a * b, 1); this.t[n] = kind === 'f4' ? new Float32Array(buf, o, len) : Float32Array.from(new Uint16Array(buf, o, len), half) }
  }
  run(o) {
    const t = this.t; let x = new Float32Array(o.length);
    for (let i = 0; i < o.length; i++) x[i] = clip((o[i] - t.mu[i]) / t.sd[i], -this.limit, this.limit);
    for (let l = 0; l < 4; l++) {
      const w = t['w' + l], b = t['b' + l], m = b.length, n = x.length, y = new Float32Array(m);
      for (let i = 0; i < m; i++) { let s = b[i]; for (let j = 0, r = i * n; j < n; j++) s += w[r + j] * x[j]; y[i] = s }
      if (l < 3) {
        let mean = 0, v = 0; for (const a of y) mean += a; mean /= m; for (const a of y) v += (a - mean) ** 2; v = Math.sqrt(v / m + 1e-5);
        const g = t['g' + l], c = t['c' + l]; for (let i = 0; i < m; i++) { const a = (y[i] - mean) / v * g[i] + c[i]; y[i] = a / (1 + Math.exp(-a)) }
      } else if (this.bound) for (let i = 0; i < m; i++) y[i] = clip(y[i], -1, 1);
      x = y;
    }
    return x;
  }
}

const COMBOS = (() => { const out = [[[]]]; for (let n = 1; n <= 5; n++) { const r = []; const go = (s, a) => { if (a.length === n) return void r.push(a); for (let i = s; i < 5; i++) go(i + 1, [...a, i]) }; go(0, []); out.push(r) } return out })();
export class Planner {
  constructor(S, { keep = 24, fix = 6, gap = .13, gw = 20, slow = .2, same = 1.5 } = {}) {
    Object.assign(this, { S, keep, fix, gap, gw, slow, same }); this.done = 0; this.fixed = new Map();
    this.beam = [{ cost: 0, L: { h: S.kx[21], t: -40, n: [] }, R: { h: S.kx[38], t: -40, n: [] }, way: [] }];
  }
  options(ks, left) {
    if (!ks.length) return [{ f: [], h: 0, c: 0 }];
    const { kx, pitch } = this.S;
    return COMBOS[ks.length].map(f => {
      const g = left ? f.map(i => 4 - i) : f, c = ks.map((k, i) => kx[k] - (f[i] - 2) * pitch), m = c.reduce((a, b) => a + b, 0) / c.length, sd = Math.sqrt(c.reduce((a, b) => a + (b - m) ** 2, 0) / c.length);
      return { f: g, h: m, c: 60 * sd + ks.reduce((a, k, i) => a + (g[i] === 0 && this.S.isBlack[k] ? .5 : 0) + (g[i] === 4 ? .12 : 0), 0) };
    }).sort((a, b) => a.c - b.c).slice(0, 7);
  }
  go(last, t, ks, op, left) {
    if (!ks.length) return [last, 0];
    const dt = Math.max(1, t - last.t) * .05, d = Math.abs(op.h - last.h); let c = op.c + 25 * d + Math.max(0, d - this.slow * dt) * 200;
    ks.forEach((k, i) => { const g = op.f[i]; for (const [pk, pg] of last.n) { const up = left ? g < pg : g > pg; if (g === pg && k !== pk) c += this.same * (1 + .1 / dt); else if (g !== pg && k === pk) c += .3; else if (g !== pg && up !== (k > pk)) c += 2.5 } });
    return [{ h: op.h, t, n: ks.map((k, i) => [k, op.f[i]]) }, c];
  }
  step(beam, t, ks) {
    const out = [];
    for (const b of beam) for (let i = 0; i <= ks.length; i++) {
      const a = ks.slice(0, i), z = ks.slice(i); if (a.length > 5 || z.length > 5) continue;
      const right = this.options(z, false).map(o => [o, ...this.go(b.R, t, z, o, false)]);
      for (const oa of this.options(a, true)) { const [L, ca] = this.go(b.L, t, a, oa, true); for (const [ob, R, cb] of right) out.push({ cost: b.cost + ca + cb + this.gw * Math.max(0, this.gap - (R.h - L.h)) / .05, L, R, way: [...b.way, ...a.map((k, j) => [t, k, 'L', oa.f[j]]), ...z.map((k, j) => [t, k, 'R', ob.f[j]])] }) }
    }
    return out.sort((a, b) => a.cost - b.cost).slice(0, this.keep);
  }
  plan(groups, now) {                                       // groups: Map start -> keys, for every note known so far
    const ts = [...groups.keys()].filter(t => t > this.done).sort((a, b) => a - b), up = (a, b) => a - b;
    for (const t of ts) if (t <= now + this.fix) { const w = this.step(this.beam, t, [...groups.get(t)].sort(up))[0]; for (const [a, k, h, f] of w.way) this.fixed.set(a + ',' + k, [h, f]); this.beam = [{ ...w, cost: 0, way: [] }]; this.done = t }
    let b = this.beam; for (const t of ts) if (t > this.done) b = this.step(b, t, [...groups.get(t)].sort(up));
    const out = new Map(this.fixed); for (const [a, k, h, f] of b[0].way) out.set(a + ',' + k, [h, f]); return out;
  }
}

class Hand {
  constructor(S, h) { Object.assign(this, h); this.S = S; this.last = new Float32Array(22); this.seen = new Int32Array(21 * N); this.mark = 1 }
  // q, v: joint angles and speeds of the whole scene; tips: five fingertip positions
  see(q, v, tips, p) {
    const S = this.S, X0 = S.kx[0] + S.kx[64], x = this.left ? X0 - q[this.q[0]] : q[this.q[0]], tip = tips.map(a => [this.left ? X0 - a[0] : a[0], a[1], a[2]]), P = new Float32Array(N), act = new Float32Array(N), o = [];
    for (let k = 0; k < S.keys; k++) P[this.left ? 64 - k : k] = clip(q[S.kq[k]] / (.7 * S.travel[k]), 0, 1.5);
    for (let i = 2; i < this.q.length; i++) o.push(q[this.q[i]]);
    o.push((p.x - x) / .05, q[this.q[1]] / .05); this.v.forEach((i, j) => o.push(v[i] * .1 * (this.left && j === 0 ? -1 : 1))); o.push(...this.last);
    const each = f => { for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) f(p.key[i][j], p.on[i][j], p.off[i][j], i) };
    each((k, on, off, i) => { const ok = k >= 0, c = ok ? k : 0, g = [S.kx[c], S.ky[c], S.kz[c]]; for (let a = 0; a < 3; a++) o.push(ok ? clip((g[a] - tip[i][a]) / .05, -3, 3) : 0) });
    each(k => o.push(k >= 0 ? 1 : 0)); each((k, on) => o.push(on <= 0 ? 1 : 0)); each((k, on) => o.push(k >= 0 ? clip(on / FAR, 0, 1) : 0)); each((k, on, off) => o.push(k >= 0 ? clip(off / FAR, 0, 1.5) : 0)); each(k => o.push(k >= 0 && S.isBlack[k] ? 1 : 0));
    const near = tip.map(a => { let b = 0, m = 1e9; for (let k = 0; k < N; k++) { const d = Math.abs(a[0] - S.kx[k]) + (S.isBlack[k] ? (a[1] > .056 ? -.012 : .2) : 0); if (d < m) { m = d; b = k } } return b });
    for (let i = 0; i < 5; i++) if (p.on[i][0] <= 0 && p.key[i][0] >= 0) act[p.key[i][0]] = 1;
    for (let i = 0; i < 5; i++) o.push(p.key[i][0] >= 0 ? P[p.key[i][0]] : 0);
    near.forEach(k => o.push(P[k])); near.forEach(k => o.push(act[k])); near.forEach((k, i) => o.push((S.kx[k] - tip[i][0]) / .0118)); near.forEach((k, i) => o.push((tip[i][2] - S.kz[k]) / .05)); return o;
  }
  // What the plain regression player sees: its hand and the notes of the next second near it, no fingers. Mirrors look() in live_copy.py.
  look(q, v, ctrl, notes, far) {
    const S = this.S, X0 = S.kx[0] + S.kx[64], x = this.left ? X0 - q[this.q[0]] : q[this.q[0]], mid = x - .01, lo = this.left ? 4 : 0, hi = this.left ? 64 : 60, SEE = 21, WIN = 25, o = [];
    let c = lo; for (let k = lo; k <= hi; k++) if (Math.abs(S.kx[k] - mid) < Math.abs(S.kx[c] - mid)) c = k;
    const near = new Uint8Array(SEE * WIN); let s = 0, sx = 0;
    for (const [a, b, key] of notes) { const k = this.left ? 64 - key : key, j = k - c + 12; for (let i = Math.max(0, a); i < Math.min(SEE, b, far + 1); i++) { const at = i * N + k; if (this.seen[at] === this.mark) continue; this.seen[at] = this.mark; const w = Math.exp(-i / 3); s += w; sx += w * S.kx[k]; if (j >= 0 && j < WIN && k >= lo && k <= hi) near[i * WIN + j] = 1 } }
    this.mark++;
    for (let i = 2; i < this.q.length; i++) o.push(q[this.q[i]]); o.push(q[this.q[1]] / .05); this.v.forEach((i, j) => o.push(v[i] * .1 * (this.left && j === 0 ? -1 : 1)));
    for (let i = 0; i < 22; i++) { const u = ctrl[this.a[i]]; o.push(i === this.ax ? ((this.left ? X0 - u : u) - x) / .05 : (u - this.base[i]) / this.scale[i]) }
    o.push((S.kx[c] - mid) / .0118);
    for (let j = 0; j < WIN; j++) { const k = c + j - 12, e = this.left ? 64 - k : k; o.push(k >= lo && k <= hi ? clip(q[S.kq[e]] / (.7 * S.travel[e]), 0, 1.5) : 0) }
    for (const n of near) o.push(n); for (let j = 0; j < WIN; j++) { const k = c + j - 12; o.push(k >= lo && k <= hi && S.isBlack[k] ? 1 : 0) } for (let j = 0; j < WIN; j++) { const k = c + j - 12; o.push(k >= lo && k <= hi ? 1 : 0) }
    for (let i = 0; i < SEE; i++) o.push(i <= far ? 1 : 0); o.push(s > 0 ? clip(sx / s - mid, -.4, .4) / .05 : 0, s > 0 ? 1 : 0); return o;
  }
  // The same notes finger by finger, as the search dealt them out. Mirrors told() in live_copy.py.
  told(q, fingers, far) {
    const S = this.S, X0 = S.kx[0] + S.kx[64], mid = (this.left ? X0 - q[this.q[0]] : q[this.q[0]]) - .01, o = [];
    for (const l of fingers) for (let j = 0; j < 2; j++) { const n = l[j]; if (n && n[0] <= far) o.push(clip((S.kx[n[2]] - mid) / .05, -8, 8), S.isBlack[n[2]] ? 1 : 0, clip(n[0], 0, 20) / 20, clip((n[1] <= far ? n[1] : 99) / 20, 0, 1.5), 1); else o.push(0, 0, 0, 0, 0) }
    return o;
  }
  steer(y, q, ctrl) { const X0 = this.S.kx[0] + this.S.kx[64], x = this.left ? X0 - q[this.q[0]] : q[this.q[0]]; for (let i = 0; i < 22; i++) { let c = this.base[i] + y[i] * this.scale[i]; if (i === this.ax) { c = x + y[i] * .05; if (this.left) c = X0 - c } ctrl[this.a[i]] = clip(c, this.lo[i], this.hi[i]) } }
  move(a, x, ctrl) { const X0 = this.S.kx[0] + this.S.kx[64]; for (let i = 0; i < 22; i++) { let c = this.base[i] + a[i] * this.scale[i]; if (i === this.ax) { c = x + a[i] * this.scale[i]; if (this.left) c = X0 - c } ctrl[this.a[i]] = clip(c, this.lo[i], this.hi[i]) } this.last = a }
}

export class Player {
  constructor(scene, policy, delay = 14) { scene.isBlack = Array.from({ length: N }, (_, k) => [1, 3, 6, 8, 10].includes(k % 12)); this.S = scene; this.policy = policy; this.delay = delay; this.hands = scene.hands.map(h => new Hand(scene, h)); this.reset() }
  reset() { this.planner = new Planner(this.S); this.notes = []; this.plan = new Map(); this.way = [this.S.kx[21], this.S.kx[38]]; this.fresh = false; this.hands.forEach(h => h.last = new Float32Array(22)) }
  add(note) { this.notes.push(note); this.fresh = true }     // {on, off, key}, off may still be Infinity while the visitor holds the key
  tick(t, q, v, tips, ctrl) {
    const groups = new Map(), pl = this.planner; for (const n of this.notes) if (n.on > t - 40 || n.on > pl.done) { if (!groups.has(n.on)) groups.set(n.on, []); groups.get(n.on).push(n.key) }
    if (this.fresh || [...groups.keys()].some(a => a > pl.done && a <= t + pl.fix)) { this.plan = pl.plan(groups, t); this.fresh = false }
    this.hands.forEach((h, hi) => {
      const fl = [[], [], [], [], []], p = { key: [], on: [], off: [], x: 0 }; let s = 0, sx = 0;
      for (const n of this.notes) if (n.off > t - 1) { const w = this.plan.get(n.on + ',' + n.key); if (w && w[0] === (h.left ? 'L' : 'R')) fl[w[1]].push(n) }
      fl.forEach((l, f) => {
        l.sort((a, b) => a.on - b.on || a.off - b.off || a.key - b.key); const see = l.map((n, i) => [n.on, i + 1 < l.length ? Math.min(n.off, l[i + 1].on - 1) : n.off, n.key]).filter(n => n[1] > t && n[0] - t <= FAR).slice(0, 2); const K = [-1, -1], O = [99, 99], E = [99, 99];
        see.forEach(([a, b, k], j) => { K[j] = h.left ? 64 - k : k; O[j] = a - t; E[j] = b - t <= this.delay ? b - t : 99; const w = Math.exp(-clip(O[j], 0, 60) / 3); s += w; sx += w * (this.S.kx[K[j]] - (f - 2) * this.S.pitch + .01) }); p.key.push(K); p.on.push(O); p.off.push(E);
      });
      if (s > 1e-8) this.way[hi] += clip(sx / s - this.way[hi], -.075, .075); p.x = this.way[hi]; h.move(this.policy.run(h.see(q, v, tips[hi], p)), p.x, ctrl);
    });
    this.notes = this.notes.filter(n => n.off > t - 45);
  }
}

// The player on the page: plain regression. The search only decides which hand takes a note, the network finds the fingers.
export class CopyPlayer extends Player {
  tick(t, q, v, tips, ctrl) {
    const groups = new Map(), pl = this.planner; for (const n of this.notes) if (n.on > t - 40 || n.on > pl.done) { if (!groups.has(n.on)) groups.set(n.on, []); groups.get(n.on).push(n.key) }
    if (this.fresh || [...groups.keys()].some(a => a > pl.done && a <= t + pl.fix)) { this.plan = pl.plan(groups, t); this.fresh = false }
    const live = this.notes.filter(n => n.off > t), see = { L: [], R: [] }, by = { L: [[], [], [], [], []], R: [[], [], [], [], []] };
    for (const n of live) { let e = n.off - t <= this.delay ? n.off : 9999; for (const m of live) if (m.key === n.key && m.on > n.on) e = Math.min(e, m.on - 1); const w = this.plan.get(n.on + ',' + n.key); if (w) { see[w[0]].push([n.on - t, e - t, n.key]); by[w[0]][w[1]].push(n) } }
    const far = Math.min(this.delay, 20), out = this.hands.map(h => {
      const s = h.left ? 'L' : 'R', o = h.look(q, v, ctrl, see[s], this.delay);
      if (this.policy.t.mu.length > o.length) o.push(...h.told(q, by[s].map(l => l.sort((a, b) => a.on - b.on || a.off - b.off || a.key - b.key).map((n, i) => [n.on - t, (i + 1 < l.length ? Math.min(n.off, l[i + 1].on - 1) : n.off) - t, h.left ? 64 - n.key : n.key]).filter(n => n[1] > 0)), far));
      return this.policy.run(o);
    }); this.hands.forEach((h, i) => h.steer(out[i], q, ctrl));
    this.notes = this.notes.filter(n => n.off > t - 45);
  }
}
