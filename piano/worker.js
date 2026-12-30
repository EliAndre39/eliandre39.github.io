// Runs the physics and the network away from the page, so drawing never waits for them.
import { open } from './sim.js';
let sim, notes = new Map(), last = new Map(), prev = -9;
// A piano-like tone made from nine decaying overtones, a second string slightly out of tune and a short knock.
function tone(k, rate) {
  const f = 65.406 * 2 ** (k / 12), n = Math.round(rate * 3.2), y = new Float32Array(n), slow = Math.sqrt(f / 260); let top = 0;
  for (const [cents, g] of [[-.7, .55], [.8, .45]]) for (let h = 1; h < 10; h++) {
    const fh = f * 2 ** (cents / 1200) * h * Math.sqrt(1 + 3.5e-4 * h * h); if (fh > rate * .45) break; const w = 2 * Math.PI * fh / rate, c = Math.cos(w), s = Math.sin(w), amp = g / h ** 1.3 * (h === 7 ? .4 : 1), d1 = Math.exp(-(1.5 + .8 * h) * slow / rate), d2 = Math.exp(-(.35 + .22 * h) * slow / rate);
    let a = 0, b = 1, e1 = amp * .68, e2 = amp * .32; for (let i = 0; i < n; i++) { y[i] += a * (e1 + e2); const t = a * c + b * s; b = b * c - a * s; a = t; e1 *= d1; e2 *= d2 }
  }
  let lp = 0; for (let i = 0; i < rate * .03; i++) { lp += .16 * (Math.random() * 2 - 1 - lp); y[i] += lp * .5 * Math.exp(-i / rate / .006) } for (let i = 0; i < n; i++) { y[i] *= Math.min(1, i / rate / .0025) * Math.min(1, (n - i) / rate / .25); top = Math.max(top, Math.abs(y[i])) } for (let i = 0; i < n; i++) y[i] /= top; return y;
}
const send = ev => { const pos = Float32Array.from(sim.d.xpos), mat = Float32Array.from(sim.d.xmat), plan = []; for (const n of notes.values()) { const w = sim.player.plan.get(n.on + ',' + n.key); if (w) plan.push([n.id, w[0], w[1]]); if (n.off < sim.t - 60) notes.delete(n.id) } postMessage({ state: { t: sim.t + sim.sub / 10, pos, mat, down: Uint8Array.from(sim.down), plan, ev } }, [pos.buffer, mat.buffer]) };
onmessage = async ({ data: m }) => {
  try {
    if (m.open) { let n = 0; sim = await open(m.delay, x => postMessage({ loaded: n += x })); postMessage({ ready: sim.S }); const rate = 32000, tones = Array.from({ length: sim.S.keys }, (_, k) => tone(k, rate)); postMessage({ tones, rate }, tones.map(t => t.buffer)); return }
    if (m.reset) { sim.delay = sim.player.delay = m.delay; sim.reset(); notes.clear(); last.clear(); prev = -9; send([]) }
    if (m.notes) for (const n of m.notes) {
      const o = { ...n }; if (m.live) { if (o.on - prev === 1) o.on = prev; prev = o.on }                // two keys struck almost together count as a chord
      const p = last.get(o.key); if (p && p.off >= o.on) { p.off = Math.max(p.on + 1, o.on - 1); if (p.off >= o.on) o.on = p.off + 1 }
      last.set(o.key, o); notes.set(o.id, o); sim.add(o); if (m.live) postMessage({ moved: [o.id, o.on, p ? p.id : -1, p ? p.off : 0] });
    }
    if (m.end) { const n = notes.get(m.end[0]); if (n) { n.off = Math.max(n.on + 2, m.end[1]); postMessage({ moved: [n.id, n.on, n.id, n.off] }) } }
    if (m.go !== undefined) { const ev = [], stop = performance.now() + 60; while (sim.t + sim.sub / 10 < m.go && performance.now() < stop) { const t = sim.t + (sim.sub + 1) / 10; for (const [k, on] of sim.step()) ev.push([k, on, t]) } send(ev) }
  } catch (e) { postMessage({ error: String(e && e.message || e) }) }
};
