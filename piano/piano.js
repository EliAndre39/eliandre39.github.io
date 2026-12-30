// The page around the simulation: songs, the visitor's keys, sound and the score.
import { Stage } from './draw.js';
const $ = i => document.getElementById(i), TICK = .05, cv = $('stage'), cover = $('cover'), status = $('status'), hot = new Map(), keysHeld = new Map();
let worker, stage, S, songs, st = null, T = 0, before = 0, busy = false, live = false, notes = new Map(), id = 0, delay = +$('delay').value, ends = 0, song = null, heard = 0, wrong = 0, hover = -1, held = new Set(), view = 0, range = null, base = 24, rest = 0, ctx = null, out = null, tones = [], rate = 0, voices = new Map(), loud = .5, want = null, slow = 0;

/* ---------- sound: only keys that the hands really push down ---------- */
function audio() {
  if (ctx) return void ctx.resume(); try { ctx = new AudioContext({ latencyHint: 'interactive' }) } catch { return } out = ctx.createGain(); out.gain.value = loud; const comp = ctx.createDynamicsCompressor(), wet = ctx.createGain(), room = ctx.createConvolver(), n = ctx.sampleRate * 1.6 | 0, b = ctx.createBuffer(2, n, ctx.sampleRate); wet.gain.value = .16;
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { l += .35 * (Math.random() * 2 - 1 - l); d[i] = l * Math.exp(-i / ctx.sampleRate / .32) } } room.buffer = b; out.connect(comp); out.connect(room); room.connect(wet); wet.connect(comp); comp.connect(ctx.destination);
}
function sound(k, on) {
  const v = voices.get(k); if (v) { v.g.gain.setTargetAtTime(0, ctx.currentTime, .07); v.s.stop(ctx.currentTime + .5); voices.delete(k) } if (!on || !ctx || !tones[k]) return;
  if (!(tones[k] instanceof AudioBuffer)) { const b = ctx.createBuffer(1, tones[k].length, rate); b.copyToChannel(tones[k], 0); tones[k] = b } const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(); s.buffer = tones[k]; g.gain.value = .5; p.pan.value = (k / 60 - .5) * .9; s.connect(g).connect(p).connect(out); s.start(); voices.set(k, { s, g });
}

/* ---------- loading ---------- */
const fail = e => { cover.hidden = false; $('go').hidden = true; $('bar').hidden = true; $('hint').textContent = 'This did not start: ' + e };
async function start() {
  if (worker) return; const go = $('go'), bar = $('bar'); go.disabled = true; go.textContent = 'Loading'; bar.hidden = false;
  try {
    const [hands, list] = await Promise.all([fetch('model/hands.bin').then(r => r.arrayBuffer()), fetch('model/songs.json').then(r => r.json())]); songs = list; worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); worker.onerror = e => fail(e.message || 'the simulation could not load');
    worker.onmessage = ({ data: m }) => {
      if (m.loaded) bar.value = m.loaded / 10.24e6; else if (m.error) fail(m.error); else if (m.tones) { tones = m.tones; rate = m.rate }
      else if (m.ready) { S = m.ready; try { stage = new Stage(cv, S, hands) } catch (e) { return fail(e.message) } window.piano = { stage, get st() { return st }, get notes() { return notes }, play, press, release }; cover.hidden = true; const pv = $('preview'); if (pv) { pv.pause(); pv.hidden = true } live = true; before = performance.now(); play(want || Object.keys(songs)[0]); requestAnimationFrame(frame) }
      else if (m.moved) { const [a, on, b, off] = m.moved, n = notes.get(a), p = notes.get(b); if (n) n.on = on; if (p) p.off = off }
      else if (m.state) { busy = false; st = m.state; for (const [i, h, f] of st.plan) { const n = notes.get(i); if (n) { n.hand = h; n.finger = f } } for (const [k, on, t] of st.ev) { sound(k, on); if (on) count(k, t) } }
    }; worker.postMessage({ open: true, delay });
  } catch (e) { fail(e.message) }
}

/* ---------- score: a note is on time when its key goes down within 0.1 s ---------- */
function count(k, t) { let ok = false; for (const n of notes.values()) if (n.key === k && t >= n.on - 2 && t <= n.off + 2) { ok = true; if (!n.hit && t <= n.on + 3) { n.hit = true; heard++ } } if (!ok) wrong++ }
function show() { let due = 0; for (const n of notes.values()) if (n.on + 3 < st.t && !n.due) n.due = true, total++; due = Math.max(total, heard); $('hit').textContent = due ? `${heard} of ${due}` : '–'; $('wrong').textContent = due ? wrong : '–' }
let total = 0; const clear = () => { heard = wrong = total = 0 };

/* ---------- songs and free playing ---------- */
function mark(name) { song = name; for (const b of document.querySelectorAll('#songs button')) b.setAttribute('aria-pressed', b.dataset.song === name) }
function begin() { for (const k of [...voices.keys()]) sound(k, false); notes = new Map(); clear(); T = 0; rest = 0; worker.postMessage({ reset: true, delay }) }
function anything() { const o = []; let k = 12 + Math.random() * 37 | 0, t = 20; for (let i = 0; i < 60; i++) { const gap = .2 + Math.random() * .45, d = Math.max(2, Math.round(gap * (.4 + Math.random() * .55) / TICK)); o.push([Math.round(t), Math.round(t) + d, k]); if (Math.random() < .15) { const q = k + 3 + (Math.random() * 6 | 0); if (q < 61) o.push([Math.round(t), Math.round(t) + d, q]) } t += Math.max(d + 1, Math.round(gap / TICK)); k = Math.min(60, Math.max(0, k + (Math.random() < .15 ? (Math.random() * 49 | 0) - 24 : (Math.random() * 11 | 0) - 5))) } return o }
function play(name) { if (!live) { want = name; mark(name); audio(); return void start() } audio(); begin(); mark(name); const list = (name === 'random' ? anything() : songs[name]).map(([on, off, key]) => ({ id: ++id, on: on + delay - 14, off: off + delay - 14, key })); for (const n of list) notes.set(n.id, { ...n }); ends = Math.max(...list.map(n => n.off)); worker.postMessage({ notes: list }); status.textContent = '' }
function press(k, who) { if (!live || k < 0 || hot.has(who)) return; audio(); if (song) { mark(null); begin(); st = st && { ...st, t: 0 } } const on = Math.floor(st ? st.t : 0) + 1 + delay, n = { id: ++id, on, off: Infinity, key: k }; notes.set(n.id, { ...n }); hot.set(who, n); held.add(k); ends = Infinity; rest = 0; worker.postMessage({ notes: [n], live: true }) }
function release(who) { const n = hot.get(who); if (!n) return; hot.delete(who); if (![...hot.values()].some(x => x.key === n.key)) held.delete(n.key); const off = Math.floor(st ? st.t : 0) + 1 + delay; ends = hot.size ? Infinity : off + 2; const m = notes.get(n.id); if (m) m.off = Math.max(m.on + 2, off); worker.postMessage({ end: [n.id, off] }) }

/* ---------- every picture ---------- */
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.1, (now - before) / 1000); before = now; if (!st) return; const goal = +$('view').value; view += (goal - view) * Math.min(1, dt * 5); if (Math.abs(goal - view) < .001) view = goal;
  if (st.t > ends + 20) rest += dt; if (rest > 12 && view === goal && hover < 0) return;                           // nothing to play: let the computer rest
  T = Math.min(T + dt / TICK, st.t + 5); if (!busy) { busy = true; worker.postMessage({ go: T }) }
  slow += ((dt > .03 ? 1 : 0) - slow) * .02; if (slow > .7 && stage.scale > .5) { stage.scale *= .8; slow = 0 }
  const see = [...notes.values()]; for (const n of see) if (n.off < st.t - 60) notes.delete(n.id); const v = view * view * (3 - 2 * view); stage.view = v; stage.draw({ t: st.t, delay, pos: st.pos, mat: st.mat, notes: see, down: st.down, held, hover, range }); show();
}

/* ---------- mouse, touch and computer keyboard ---------- */
const under = e => { const r = cv.getBoundingClientRect(); return stage ? stage.key((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) : -1 };
cv.addEventListener('pointerdown', e => { if (e.button) return; const k = under(e); if (k < 0) return; cv.setPointerCapture(e.pointerId); press(k, 'p' + e.pointerId) });
cv.addEventListener('pointermove', e => { const k = under(e); hover = k; cv.style.cursor = k >= 0 ? 'pointer' : ''; const w = 'p' + e.pointerId, n = hot.get(w); if (n && k >= 0 && k !== n.key) { release(w); press(k, w) } });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(t, e => release('p' + e.pointerId)); cv.addEventListener('pointerleave', () => hover = -1);
const ROW = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17, BracketRight: 18 };
addEventListener('keydown', e => { if (!live || e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(SELECT|TEXTAREA)$/.test(e.target.tagName) || (e.target === $('vol') && !(e.code in ROW))) return; if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { base = Math.min(48, Math.max(0, base + (e.code === 'ArrowLeft' ? -12 : 12))); range = [base, base + 18]; rest = 0; return } const k = ROW[e.code]; if (k === undefined || base + k > 60) return; range = [base, base + 18]; press(base + k, e.code) });
addEventListener('keyup', e => release(e.code)); const all = () => { for (const w of [...hot.keys()]) release(w) }; addEventListener('blur', all); document.addEventListener('visibilitychange', () => { all(); if (document.hidden) for (const k of [...voices.keys()]) sound(k, false) });
$('go').onclick = () => play(want || document.querySelector('#songs button').dataset.song); for (const b of document.querySelectorAll('#songs button')) b.onclick = () => play(b.dataset.song);
$('delay').onchange = e => { delay = +e.target.value; if (live) song ? play(song) : begin() }; $('view').onchange = () => { rest = 0 }; // squared, because that sounds even to the ear; 70 is the level the piano always had
const volume = () => { loud = ($('vol').value / 99) ** 2; if (out) out.gain.setTargetAtTime(loud, ctx.currentTime, .02) }; $('vol').oninput = volume; volume();
$('vol').onpointerup = e => e.target.blur();                       // so that the arrow keys change the octave again after a drag
