// Draws the piano stage: hands, keyboard, the lights on their way to the keys, and the visitor's keyboard at the far end.
import { Gfx, sub, unit, mul, look, persp, ortho, invert, at, box } from '../lib/gfx.js';
// Units are metres: x along the keyboard, y away from the player, z up.
export const LANE = [.160, .318], YOURS = [.324, .384];
export const COL = { R: [.20, .52, 1], L: [1, .50, .10], none: [.62, .66, .74], miss: [1, .10, .10] };
const L_KEY = .15, H_WHITE = .0225, TOP = .012;

export class Stage extends Gfx {
  constructor(canvas, S, hands) {
    super(canvas); this.S = S; this.view = 0; this.black = k => [1, 3, 6, 8, 10].includes(k % 12); this.dig = this.digits();
    this.parts = this.partsOf(S, hands, g => g > .85 ? { base: [.72, .73, .75], rough: .34, metal: 1 } : g > .5 ? { base: [.60, .61, .64], rough: .40, metal: .2 } : { base: [.050, .052, .058], rough: .34, metal: 0 }); this.boards();
    const mid = [this.mid, .05, 0]; this.L = unit([-.46, -.38, 1]); this.LP = mul(ortho(.62, .40, .2, 1.8), look(mid.map((x, i) => x + this.L[i]), mid, [0, 1, 0]));
  }
  boards() {
    const S = this.S, w = S.keybox[0].size.map(x => 2 * x), b = S.keybox[1].size.map(x => 2 * x), x0 = S.kx[0] - S.pitch / 2, x1 = S.kx[S.keys - 1] + S.pitch / 2, W = x1 - x0; this.mid = (x0 + x1) / 2; this.x0 = x0; this.x1 = x1;
    this.white = this.make(box(w[0], w[1], w[2], .0011)); this.dark = this.make(box(b[0], b[1], b[2], .0019, .16, .006)); const wood = { base: [.010, .010, .012], rough: .16, metal: 0 }, bed = { base: [.02, .02, .022], rough: .8, metal: 0 };
    const put = (sx, sy, sz, r, x, y, z, mat) => ({ ...this.make(box(sx, sy, sz, r)), at: [x, y, z], mat });
    this.fixed = [put(W + .9, .06, .03, .004, this.mid, -.040, -.012, wood), put(.05, .19, .045, .004, x0 - .0275, .064, -.004, wood), put(.05, .19, .045, .004, x1 + .0275, .064, -.004, wood), put(W + .9, .2, .01, .001, this.mid, .07, -.024, bed), put(W + .002, .007, .016, .002, this.mid, .1545, .0045, { base: [.16, .008, .014], rough: .95, metal: 0 }), put(W + .9, .55, .02, .003, this.mid, .160 + .275, TOP - .0101, { base: [.012, .0125, .015], rough: .22, metal: 0 })];
  }
  digits() { const { gl } = this, c = document.createElement('canvas'), n = 96; c.width = n * 5; c.height = n; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, n); g.fillStyle = '#fff'; g.font = `700 ${n * .82}px Archivo, "Segoe UI", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let i = 0; i < 5; i++) g.fillText(i + 1, n * (i + .5), n * .54); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); return t }
  camera() {
    const a = this.rt.w / this.rt.h, v = this.view, mix = (p, q) => p + (q - p) * v, el = mix(77, 40) * Math.PI / 180, az = mix(0, Math.PI - .5), f = 1 / Math.tan(mix(13, 13) * Math.PI / 180), need = Math.max((this.x1 - this.x0) / 2 * 1.035 * f / a, .262 * f), D = need * mix(1, .74) + .02, t = [this.mid, mix(.124, .055), mix(.01, .02)];
    this.eye = [t[0] + Math.sin(az) * Math.cos(el) * D, t[1] - Math.cos(az) * Math.cos(el) * D, t[2] + Math.sin(el) * D]; this.VP = mul(persp(f, a, .15, 6), look(this.eye, t, [0, 0, 1])); this.back = invert(this.VP);
  }
  // Which key lies under a point of the picture (0 to 1 from the top left)? First the visitor's keyboard, then the robot's.
  key(u, v) {
    if (!this.back) return -1; const a = at(this.back, [u * 2 - 1, 1 - v * 2, -1]), b = at(this.back, [u * 2 - 1, 1 - v * 2, 1]), hit = z => { const s = (z - a[2]) / (b[2] - a[2]); return [a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])] };
    const S = this.S, find = (x, front) => { if (x < this.x0 || x > this.x1) return -1; let w = -1, m = 1; for (let k = 0; k < S.keys; k++) { const d = Math.abs(x - S.kx[k]); if (this.black(k)) { if (front && d < .0065) return k } else if (d < m) { m = d; w = k } } return w };
    let [x, y] = hit(TOP); if (y > YOURS[0] - .004 && y < YOURS[1] + .004) return find(x, y > YOURS[0] + .022); [x, y] = hit(.011); return y > 0 && y < L_KEY ? find(x, y > .055) : -1;
  }
  // s: { t, delay, pos, mat, notes: [{ on, off, key, hand, finger }], down, held: Set, hover }
  draw(s) {
    const { gl, S } = this, step = (LANE[1] - LANE[0]) / s.delay; this.size(); this.camera();
    /* what lights up */
    const tint = new Array(S.keys).fill(null), flats = [], lights = [], flat = (x0, y0, x1, y1, z, r, c, al, glow = 0, border = 0, power = 1, kind = 0, digit = 0) => flats.push(x0, y0, x1, y1, z, r, kind, digit, c[0], c[1], c[2], al, glow, border, power, 0), z = TOP + .0008;
    for (let k = 0; k < S.keys; k += 12) flat(S.kx[k] - S.pitch / 2 - .0003, LANE[0], S.kx[k] - S.pitch / 2 + .0003, LANE[1], z - .0004, 0, [1, 1, 1], .07);
    for (let k = 0; k < S.keys; k++) { const b = this.black(k), on = s.held.has(k), h = s.hover === k, w = b ? .0062 : S.pitch / 2 - .0007, y0 = b ? YOURS[0] + .024 : YOURS[0]; if (!b) flat(S.kx[k] - w, y0, S.kx[k] + w, YOURS[1], z, .0016, on ? [1, .86, .45] : h ? [.95, .96, 1] : [.62, .65, .72], on ? .95 : h ? .5 : s.range && k >= s.range[0] && k <= s.range[1] ? .50 : .30, on ? .9 : 0, on ? 0 : .0007, on ? 1.5 : 1) }
    for (let k = 0; k < S.keys; k++) if (this.black(k)) { const on = s.held.has(k), h = s.hover === k; flat(S.kx[k] - .0062, YOURS[0] + .024, S.kx[k] + .0062, YOURS[1], z + .0004, .0013, on ? [1, .86, .45] : h ? [.5, .52, .58] : [.05, .052, .06], 1, on ? .9 : 0, 0, on ? 1.5 : 1); if (!on && !h) flat(S.kx[k] - .0062, YOURS[0] + .024, S.kx[k] + .0062, YOURS[1], z + .0005, .0013, [.62, .65, .72], .5, 0, .0006) }
    for (const n of s.notes) {
      const a = n.on - s.t, b = Math.min(n.off - s.t, s.delay), col = n.hand ? COL[n.hand] : COL.none, now = a <= 0 && n.off > s.t; if (now) { const ok = s.down[n.key]; if (ok || a < -2.5) tint[n.key] = ok ? col : COL.miss; if (ok) lights.push([S.kx[n.key], .10, .035, .00046 * (1 + 1.3 * Math.exp(a / 2)), col]) }
      if (b <= 0 || a >= s.delay) continue; const y0 = LANE[0] + Math.max(a, 0) * step, y1 = LANE[0] + b * step - .0012, w = this.black(n.key) ? .0058 : .0088; if (y1 - y0 < .001) continue;
      flat(S.kx[n.key] - w, y0, S.kx[n.key] + w, y1, z + (this.black(n.key) ? .0007 : .0003), .0032, col, 1, now ? .9 : .42, 0, now ? 1.7 : .95, 1, n.finger >= 0 && n.hand && y1 - y0 > .016 ? n.finger + 1 : 0);
      if (now) { const e = Math.exp(a / 2.2); flat(S.kx[n.key] - w * .6, LANE[0] - .001, S.kx[n.key] + w * .6, LANE[0] + .002, z + .001, .001, col, .9, 2.4 * e + .8, 0, 3 + 5 * e) }
    }
    /* list of solid things */
    const list = [], P = s.pos, Q = s.mat; for (const f of this.fixed) list.push({ v: f.v, n: f.n, o: 0, M: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...f.at, 1], R: [1, 0, 0, 0, 1, 0, 0, 0, 1], mat: f.mat });
    S.keybox.forEach((k, i) => { const b = this.black(i), g = b ? this.dark : this.white, c = tint[i], m = b ? { base: [.013, .013, .015], rough: .2, metal: 0 } : { base: [.80, .79, .755], rough: .26, metal: 0 }; list.push({ v: g.v, n: g.n, o: 0, ...this.body(P, Q, k.body, null, k.pos, 1, [0, 0, 0]), mat: c ? { ...m, base: m.base.map((x, j) => x * .25 + c[j] * (b ? .35 : .62)), emit: c.map(x => x * (b ? .30 : .22)) } : m }) });
    for (const p of this.parts) list.push({ v: p.v, n: p.n, o: p.o, ...this.body(P, Q, p.body, p.rot, p.pos, p.s, p.lo), mat: p.mat });
    this.paint(list, lights, flats);
  }
}
