// Dream Lap in the browser. One network predicts how the picture changes (on a small grid of numbers), a second one paints it.
// There is no car, road or physics in this file: the networks only get the last four pictures, the keys, random noise and three numbers
// (forward speed, sideways speed, turning) that the first network passes on to itself.
// A third network reads speed and place from the drawn pictures for the instruments, a fourth is the AI driver.
{
  const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.0/dist/ort.webgpu.min.js';
  const PAST = 4, CH = 16, GH = 16, GW = 24, SIZE = CH * GH * GW, W = 192, H = 128, FRAME = 100;       // 10 pictures a second
  const $ = id => document.getElementById(id);
  const say = text => { $('status').textContent = text; };
  const held = new Set(), used = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
  const twin = { ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD' };
  // The state the network carries along: [forward, sideways, turning, place on the track, metres off centre, angle]. Same formulas as net.py.
  const around = (x, p) => x - p * Math.floor(x / p + .5), waves = a => [...a.map(Math.sin), ...a.map(Math.cos)], G = [1, 2, 4, 8];
  const look = v => { const m = v.slice(0, 3), o = Math.max(-6, Math.min(6, v[4] / 5)); return Float32Array.from([...m, ...waves(m.flatMap(x => G.map(g => x * g))), ...waves([...Array(8).keys()].map(k => v[3] / info.length * 2 * Math.PI * 2 ** k)), o, ...waves(G.map(g => o * g)), ...waves([v[5]])]); };
  const move = (v, c) => {
    const n = [0, 1, 2].map(i => v[i] + info.update * c[i]), [f, l, r] = n.map((x, i) => (x + v[i]) / 2 * info.units[i]), g = -v[5], u = info.surprise, s = v[3] + .1 * (f * Math.cos(g) - l * Math.sin(g)) + u[0] * c[3];
    return [...n, s - info.length * Math.floor(s / info.length), v[4] + .1 * (f * Math.sin(g) + l * Math.cos(g)) + u[1] * c[4], around(v[5] - .1 * r + u[2] * c[5], 2 * Math.PI)];
  };
  let info, playing = false, seen = true, step, quick = null, chosen = false, slow = 0, paint, read, pilot, startCells, past = [], keysPast = [], state, round = 0;
  let speed = 0, place = 0, sure = 0, clock = null, last = null, best = null, off = 0;

  // ---- keys: first number 0 brake, 1 nothing, 2 gas; second number 0 right, 1 straight, 2 left ---------------------
  addEventListener('keydown', e => {
    if (!playing || !used.has(e.code) || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    held.add(e.code); e.preventDefault(); if ($('who').value === 'ai') $('who').value = 'you';           // pressing a key takes over from the AI
  });
  addEventListener('keyup', e => held.delete(e.code));
  addEventListener('blur', () => held.clear());
  for (const b of document.querySelectorAll('.pad button')) {
    const set = on => e => { e.preventDefault(); b.classList.toggle('on', on); on ? held.add(b.dataset.k) : held.delete(b.dataset.k); if (on) $('who').value = 'you'; };
    b.addEventListener('pointerdown', set(true));
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, set(false));
    b.addEventListener('contextmenu', e => e.preventDefault());
  }
  const down = k => held.has(k) || Object.keys(twin).some(t => twin[t] === k && held.has(t));
  const axis = (plus, minus) => 1 + down(plus) - down(minus);
  const oneHot = k => { const v = new Float32Array(6); k.forEach((x, i) => { v[3 * i + x] = 1; }); return v; };

  // ---- loading ------------------------------------------------------------------------------------------------------
  const total = 1e6 * (+$('go').dataset.mb || 40);
  let got = 0;
  const VERSION = '?v=5';                                                             // raise it with every new network, so no browser mixes old and new files
  async function load(url) {
    const r = await fetch(url);
    if (!r.ok) throw Error('A model file is missing (' + r.status + ').');
    const parts = [], reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length; $('bar').value = Math.min(got / total, 1);
      if (!playing) say('Loading the networks: ' + Math.round(got / 1e6) + ' of ' + Math.round(total / 1e6) + ' MB');
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  const script = src => new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(Error('The runtime could not be loaded.')); document.head.append(s);
  });

  // ---- one picture --------------------------------------------------------------------------------------------------
  function noise() {
    const o = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i += 2) {
      const r = Math.sqrt(-2 * Math.log(1 - Math.random())), a = 2 * Math.PI * Math.random();
      o[i] = r * Math.cos(a); o[i + 1] = r * Math.sin(a);
    }
    return o;
  }
  const tensor = (data, dims) => new ort.Tensor('float32', data, dims);
  const join = list => { const o = new Float32Array(list.length * list[0].length); list.forEach((x, i) => o.set(x, i * x.length)); return o; };
  const ctx = $('screen').getContext('2d'), image = ctx.createImageData(W, H);
  function restart(i) {
    past = Array.from({ length: PAST }, (_, j) => startCells.slice((i * PAST + j) * SIZE, (i * PAST + j + 1) * SIZE));
    keysPast = info.keys[i].map(oneHot); state = info.state[i]; round++; speed = info.speed[i]; place = info.place[i]; clock = null; last = null; off = 0; sure = 0; $('result').hidden = true; instruments();
  }
  async function keysNow() {
    if ($('who').value === 'you' || !pilot) return [axis('KeyW', 'KeyS'), axis('KeyA', 'KeyD')];
    const { l } = await pilot.run({ z: tensor(join(past.slice(1)), [1, 3 * CH, GH, GW]), k: tensor(keysPast[PAST - 1], [1, 6]) });
    const a = l.data.indexOf(Math.max(...l.data)); return [Math.floor(a / 3), a % 3];
  }
  async function dream(steps) {
    const net = steps === 1 && quick ? quick : step; if (net === step && steps === 1) steps = 2;                   // until the one-step network is there, two steps go on
    const mine = round, k = await keysNow(), key = oneHot(k), before = past[PAST - 1];
    for (const b of document.querySelectorAll('.wheel kbd')) b.classList.toggle('on', k[+b.dataset.a] === +b.dataset.v);
    const seen4 = tensor(join(past), [1, PAST * CH, GH, GW]), keys4 = tensor(join([...keysPast.slice(1), key]), [1, PAST * 6]);
    const own = tensor(look(state), [1, 54]);                                          // the network's own memory: speeds, turning, place, metres off centre, angle
    let y = noise(), turn;
    for (let s = 0; s < steps; s++) {                                               // the noise is cleaned up step by step into the change
      const { r, m } = await net.run({ y: tensor(y, [1, CH, GH, GW]), p: seen4, t: tensor(new Float32Array([s / steps]), [1]), a: keys4, v: own });
      turn = m.data;
      y = y.map((v, i) => v + (r.data[i] - v) / (steps - s));
    }
    const z = y.map((v, i) => before[i] + info.change * v);                         // last picture + change = next picture
    const { im } = await paint.run({ z: tensor(z, [1, CH, GH, GW]) }), rgb = im.data, n = W * H;
    if (mine !== round) return;                                                     // someone chose a new start meanwhile
    state = move(state, turn); past.shift(); past.push(z); keysPast.shift(); keysPast.push(key);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) image.data[4 * i + c] = c < 3 ? (rgb[i + c * n] + 1) * 127.5 : 255;
    ctx.putImageData(image, 0, 0);
    const { o } = await read.run({ z: tensor(join(past.slice(1)), [1, 3 * CH, GH, GW]) });
    if (mine === round) measure(o.data);
  }

  // ---- instruments: everything here is read from the drawn pictures --------------------------------------------------
  const L = () => info.length, wrap = d => ((d + L() / 2) % L() + L()) % L() - L() / 2;
  function measure([v, , , side, , c, s]) {
    speed += .5 * (v - speed); const was = place, seenAt = Math.atan2(s, c) / (2 * Math.PI) * L();
    let to = place + speed * .1; const miss = wrap(seenAt - to), clear = Math.hypot(c, s) > .6;
    if (clear && Math.abs(miss) > 80) { if (++sure > 15) { to = seenAt; sure = 0; clock = null; } } else { sure = 0; if (clear) to += .12 * miss; }   // a dream can jump to another part of the circuit; then the lap no longer counts
    const passed = was > L() * .75 && ((to % L()) + L()) % L() < L() * .25; place = ((to % L()) + L()) % L();
    off = Math.abs(side) > info.edge ? off + 1 : 0;
    if (clock !== null) clock += .1;
    if (passed) { if (clock !== null) { last = clock; finish(last); best = best === null ? last : Math.min(best, last); } clock = 0; }
    instruments();
  }
  // ---- the race: info.ghost holds the seconds the AI needed in the real game from the start line to 241 places around the track ----
  function aiTime(at) { const g = info.ghost, x = at / L() * (g.length - 1), i = Math.min(Math.floor(x), g.length - 2); return g[i] + (x - i) * (g[i + 1] - g[i]); }
  function aiPlace(t) { const g = info.ghost, i = g.findIndex(x => x > t); return i < 1 ? null : (i - 1 + (t - g[i - 1]) / (g[i] - g[i - 1])) / (g.length - 1) * L(); }
  const behind = d => Math.abs(d).toFixed(1) + (d > 0 ? ' s behind ' : ' s ahead of ');
  function finish(lap) {
    const d = lap - info.ghost[info.ghost.length - 1], me = $('who').value === 'you';
    $('result').textContent = (me ? 'Your lap: ' : 'The AI: ') + time(lap) + ', ' + behind(d) + (me ? 'the AI.' : 'its recorded lap.'); $('result').hidden = false;
  }
  const spot = (id, at) => { const p = info.map[Math.floor(at / L() * info.map.length) % info.map.length]; $(id).setAttribute('cx', p[0]); $(id).setAttribute('cy', p[1]); };
  const time = t => t === null ? '–' : Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
  function instruments() {
    $('speed').textContent = Math.max(0, Math.round(speed * 3.6)); $('lap').textContent = time(clock); $('last').textContent = time(last);
    const d = clock === null ? null : clock - aiTime(place), rival = clock === null ? null : aiPlace(clock);
    $('gap').textContent = d === null ? '–' : (d > 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ' s'; $('rival').setAttribute('visibility', rival === null ? 'hidden' : 'visible'); if (rival !== null) spot('rival', rival);
    spot('dot', place); $('dot').classList.toggle('off', off > 3);
  }

  // ---- one drawing step: a second network, taught by the first to go from noise to picture in one step. Loaded only when it is needed ----
  let coming = null;
  function oneStep() {
    return coming = coming || load('model/step1.onnx' + VERSION).then(b => ort.InferenceSession.create(b, { executionProviders: ['webgpu'] })).then(s => { quick = s; })
      .catch(() => { coming = null; $('steps').value = '2'; chosen = true; say('The one-step network could not be loaded'); });
  }
  $('steps').addEventListener('change', () => { chosen = true; if ($('steps').value === '1' && playing) { say('Loading the one-step network'); oneStep(); } });

  // ---- game loop ----------------------------------------------------------------------------------------------------
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function loop() {
    let since = performance.now(), count = 0, due = since;
    for (;;) {
      if (document.hidden || !seen) { await wait(200); since = due = performance.now(); count = 0; continue; }
      await dream(+$('steps').value);
      if (++count === 10) {
        const rate = 1e4 / (performance.now() - since);
        slow = rate < 8 ? slow + 1 : 0;
        if (slow === 3 && !chosen && $('steps').value === '2') { $('steps').value = '1'; oneStep(); }     // three slow seconds in a row: draw in one step from now on
        say($('steps').value === '1' && !quick ? 'Loading the one-step network, it runs faster' : rate > 9.2 ? 'Full speed: 10 pictures a second' : rate.toFixed(1) + ' pictures a second, full speed is 10' + ($('steps').value === '1' ? '' : '. One drawing step runs faster'));
        since = performance.now(); count = 0;
      }
      due = Math.max(due + FRAME, performance.now() - FRAME); await wait(Math.max(0, due - performance.now()));      // keeps to the clock, a late picture is made up for by the next
    }
  }
  const watcher = new IntersectionObserver(e => { seen = e[0].isIntersecting; }); watcher.observe($('screen'));

  async function play() {
    $('go').disabled = true; $('go').hidden = true; $('bar').hidden = false;
    try {
      say('Loading the networks');
      const lib = script(ORT);
      const [w, d, r, a, z, k] = await Promise.all([...['step.onnx', 'dec.onnx', 'read.onnx', 'pilot.onnx', 'starts.bin'].map(f => load('model/' + f + VERSION)), fetch('model/info.json' + VERSION).then(r => r.json())]);
      await lib; info = k; startCells = new Float32Array(z.buffer);
      say('Preparing the networks for your graphics card');
      const how = { executionProviders: ['webgpu'] };
      paint = await ort.InferenceSession.create(d, how); step = await ort.InferenceSession.create(w, how); read = await ort.InferenceSession.create(r, how); pilot = await ort.InferenceSession.create(a, how);
      $('track').setAttribute('d', 'M' + info.map.map(p => p.join(' ')).join('L') + 'Z');
      restart(0); await dream(2); restart(0);
      $('cover').hidden = true; $('preview').remove(); playing = true; for (const b of ['line', 'new', 'who']) $(b).disabled = false; $('screen').focus({ preventScroll: true });
      if ($('steps').value === '1') oneStep();
      loop().catch(e => say('Stopped: ' + (e.message || e)));
    } catch (e) {
      $('bar').hidden = true; $('hint').textContent = 'It could not start here. The recording behind this text shows what it looks like.'; say('Could not start: ' + (e.message || e));
    }
  }
  const go = i => { restart(i); $('screen').focus({ preventScroll: true }); };
  $('line').addEventListener('click', () => go(0));
  $('new').addEventListener('click', () => go(1 + Math.floor(Math.random() * (info.place.length - 1))));
  $('go').addEventListener('click', play);
  if (!navigator.gpu) {
    $('go').hidden = true;
    $('hint').textContent = 'Playing needs WebGPU, which this browser doesn’t offer. Try a current Chrome or Edge on a computer. Behind this text you see a recording.';
  }
}
