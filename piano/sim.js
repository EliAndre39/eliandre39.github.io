// The simulation: MuJoCo's own web build moves the hands and keys, the trained network steers the fingers.
import loadMujoco from '../lib/mujoco.js';
import { Policy, CopyPlayer } from './brain.js';
const SUB = 10, get = async (u, kind, tell) => {
  const r = await fetch(new URL('./model/' + u, import.meta.url)); if (!r.ok) throw new Error(u + ' ' + r.status);
  if (!tell || !r.body) return r[kind](); const parts = [], rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; tell(value.length) }
  return new Blob(parts)[kind]();
};
export async function open(delay = 20, tell) {
  const [S, wasmBinary, scene, net] = await Promise.all([get('scene.json', 'json'), get('../../lib/mujoco.wasm', 'arrayBuffer', tell), get('scene.mjb', 'arrayBuffer', tell), get('player.bin', 'arrayBuffer', tell)]);
  const M = await loadMujoco({ wasmBinary }); M.FS.writeFile('/scene.mjb', new Uint8Array(scene));
  const m = M.MjModel.from_binary_path('/scene.mjb', new M.MjVFS()), d = new M.MjData(m); return new Sim(M, m, d, S, new Policy(S.tensors, net, 6, false), delay);
}
export class Sim {
  constructor(M, m, d, S, net, delay) { Object.assign(this, { M, m, d, S, delay }); this.player = new CopyPlayer(S, net, delay); this.reset() }
  reset() {
    const { M, m, d, S } = this; M.mj_resetData(m, d); d.qpos.set(S.start); const c = d.ctrl;
    S.hands.forEach((h, i) => { h.a.forEach((a, j) => c[a] = h.base[j]); c[h.a[h.ax]] = S.kx[i === 0 ? 21 : 38] }); M.mj_forward(m, d);
    this.t = 0; this.sub = 0; this.todo = []; this.player.reset(); this.down = new Uint8Array(S.keys); this.wait = null;
  }
  // Notes far ahead wait here until they are one delay away. Nobody tells the player about them earlier.
  add(note) { this.todo.push(note); this.todo.sort((a, b) => a.on - b.on) }
  decide() { while (this.todo.length && this.todo[0].on <= this.t + this.delay) this.player.add(this.todo.shift()); this.player.tick(this.t, this.d.qpos, this.d.qvel, null, this.d.ctrl) }
  // One physics step of 5 ms. Every tenth one starts with a new decision. Returns the keys that went down or up.
  step() {
    if (this.sub === 0) this.decide(); this.M.mj_step(this.m, this.d); if (++this.sub === SUB) { this.sub = 0; this.t++ }
    const q = this.d.qpos, S = this.S, ev = []; for (let k = 0; k < S.keys; k++) { const x = q[S.kq[k]] / S.travel[k], on = this.down[k] ? x > .5 : x >= .7; if (on !== !!this.down[k]) { this.down[k] = on ? 1 : 0; ev.push([k, on]) } } return ev;
  }
  pressed() { const q = this.d.qpos, S = this.S; return S.kq.map((a, k) => q[a] >= .7 * S.travel[k]) }
}
