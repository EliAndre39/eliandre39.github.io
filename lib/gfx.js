// Shared drawing code for the robot pages: one light, soft shadows, small lamps, glowing flat shapes, bloom. Plain WebGL2, no library.
/* ---------- small matrix helpers, column by column ---------- */
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(x => x / l) };
export const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s } return o };
export const look = (e, t, up) => { const z = unit(sub(e, t)), x = unit(cross(up, z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]) };
export const persp = (f, a, n, r) => new Float32Array([f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, 2 * r * n / (n - r), 0]);
export const ortho = (w, h, n, f) => new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
export const invert = m => { const a = Array.from(m), o = Array.from({ length: 16 }, (_, i) => i % 5 ? 0 : 1); for (let c = 0; c < 4; c++) { let p = c; for (let r = c; r < 4; r++) if (Math.abs(a[c * 4 + r]) > Math.abs(a[c * 4 + p])) p = r; for (let k = 0; k < 4; k++) { [a[k * 4 + c], a[k * 4 + p]] = [a[k * 4 + p], a[k * 4 + c]]; [o[k * 4 + c], o[k * 4 + p]] = [o[k * 4 + p], o[k * 4 + c]] } const d = a[c * 4 + c]; for (let k = 0; k < 4; k++) { a[k * 4 + c] /= d; o[k * 4 + c] /= d } for (let r = 0; r < 4; r++) if (r !== c) { const f = a[c * 4 + r]; for (let k = 0; k < 4; k++) { a[k * 4 + r] -= f * a[k * 4 + c]; o[k * 4 + r] -= f * o[k * 4 + c] } } } return o };
export const at = (m, v) => { const o = [0, 0, 0, 0]; for (let r = 0; r < 4; r++) o[r] = m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]; return o.slice(0, 3).map(x => x / o[3]) };

/* ---------- shaders ---------- */
const HEAD = '#version 300 es\nprecision highp float;\n';
const SOLID_V = HEAD + `layout(location=0) in vec3 p; layout(location=1) in vec3 n; uniform mat4 M, VP, LP; uniform mat3 R; out vec3 w, nn; out vec4 l;
void main(){ vec4 q = M * vec4(p, 1.); w = q.xyz; nn = R * n; l = LP * q; gl_Position = VP * q; }`;
const SOLID_F = HEAD + `precision highp sampler2DShadow; in vec3 w, nn; in vec4 l; out vec4 o; uniform vec3 base, emit, eye, L; uniform float rough, metal; uniform sampler2DShadow sh; uniform vec3 soft; uniform vec4 pl[12]; uniform vec3 pc[12]; uniform int np;
const vec2 P[12] = vec2[12](vec2(-.326,-.406),vec2(-.840,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.480),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),vec2(-.322,-.933),vec2(-.792,-.598));
float shade(float nl){ vec3 s = l.xyz * .5 + .5; if (any(lessThan(s, vec3(0.))) || any(greaterThan(s, vec3(1.)))) return 1.; s.z -= soft.z * (1. + 2.5 * (1. - nl)); float a = 6.283 * fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))), c = cos(a), d = sin(a), v = 0.; for (int i = 0; i < 12; i++) v += texture(sh, vec3(s.xy + mat2(c, d, -d, c) * P[i] * soft.xy, s.z)); return v / 12.; }
vec3 room(vec3 r, float ro){ vec3 c = mix(vec3(.012,.013,.017), vec3(.13,.145,.18), smoothstep(-.3, 1., r.z)); float k = .05 + ro * .9; if (r.z > .02) { vec2 q = r.xy / r.z; float b = smoothstep(k, -k, abs(q.x + .1) - 1.1) * smoothstep(k, -k, abs(q.y - .62) - .13); c += b * vec3(.55, .60, .70) / (1. + 4. * ro); } return c; }
void main(){ vec3 N = normalize(nn), V = normalize(eye - w); if (dot(N, V) < 0.) N = -N; float nv = max(dot(N, V), .02), a = rough * rough, nl = max(dot(N, L), 0.); vec3 f0 = mix(vec3(.04), base, metal), dif = base * (1. - metal);
  vec3 H = normalize(L + V); float nh = max(dot(N, H), 0.), d = nh * nh * (a * a - 1.) + 1., D = a * a / (3.1416 * d * d), k = a * .5, G = 1. / ((nl * (1. - k) + k) * (nv * (1. - k) + k) * 4.); vec3 F = f0 + (1. - f0) * pow(1. - max(dot(H, V), 0.), 5.);
  vec3 c = (dif / 3.1416 + min(D * G, 3.) * F) * nl * vec3(2.55, 2.45, 2.3) * shade(nl);
  c += dif * mix(vec3(.04,.042,.05), vec3(.17,.185,.215), N.z * .5 + .5); vec3 Fe = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.); c += room(reflect(-V, N), rough) * Fe;
  for (int i = 0; i < np; i++) { vec3 q = pl[i].xyz - w; float r2 = dot(q, q); q /= sqrt(r2); float n2 = max(dot(N, q), 0.); vec3 h = normalize(q + V); c += pc[i] * pl[i].w / (r2 + .0004) * (dif * (n2 * .8 + .2) + f0 * 3. * pow(max(dot(N, h), 0.), 40.) * n2); }
  o = vec4(c + emit, 1.); }`;
const DEPTH_F = HEAD + 'void main(){}';
const FLAT_V = HEAD + `layout(location=0) in vec4 r; layout(location=1) in vec4 a; layout(location=2) in vec4 c; layout(location=3) in vec4 b; uniform mat4 VP; uniform float K; out vec2 q; flat out vec2 h; flat out vec4 A, C, B;
void main(){ vec2 s = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1., m = (r.xy + r.zw) * .5; h = (r.zw - r.xy) * .5; q = s * (h + .012 * K); A = a; C = c; B = b; gl_Position = VP * vec4(m + q, a.x, 1.); }`;
// a: height, corner radius, kind, digit. c: colour and opacity. b: glow, border width, strength
const FLAT_F = HEAD + `in vec2 q; flat in vec2 h; flat in vec4 A, C, B; out vec4 o; uniform sampler2D dig; uniform float K;
void main(){ float r = min(A.y, min(h.x, h.y)); vec2 d2 = abs(q) - h + r; float d = length(max(d2, 0.)) + min(max(d2.x, d2.y), 0.) - r, aa = fwidth(d) * .8, f = smoothstep(aa, -aa, d); vec3 c = C.rgb * B.z; float al = f * C.a;
  if (A.z > .5) { float e = smoothstep(-.0035 * K, -.0004 * K, d); c *= mix(.72, 1.5, e); if (A.w > .5) { vec2 t = (q - vec2(0., -h.y + min(h.y, .0105))) / .0145 + .5; if (all(greaterThan(t, vec2(0.))) && all(lessThan(t, vec2(1.)))) { float g = texture(dig, vec2((t.x + A.w - 1.) / 5., 1. - t.y)).r; c = mix(c, vec3(1.) * 1.5, g * .95); } } }
  if (B.y > 0.) al *= mix(.22, 1., smoothstep(-B.y - aa, -B.y + aa, d));
  vec3 g = C.rgb * B.x * exp(-max(d, 0.) / (.0035 * K)) * smoothstep(.0118 * K, .003 * K, d) * (1. - f) * C.a; o = vec4(c * al + g, al); }`;
const FULL_V = HEAD + 'out vec2 u; void main(){ u = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(u * 2. - 1., 0., 1.); }';
const DOWN_F = HEAD + `in vec2 u; out vec4 o; uniform sampler2D t; uniform vec2 px; uniform float first; vec3 g(vec2 s){ vec3 c = min(texture(t, u + s * px).rgb, vec3(12.)); if (first > .5) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(.85, 1.9, m); } return c; } void main(){ o = vec4((g(vec2(-1.)) + g(vec2(1.)) + g(vec2(1.,-1.)) + g(vec2(-1.,1.))) * .125 + g(vec2(0.)) * .5, 1.); }`;
const UP_F = HEAD + `in vec2 u; out vec4 o; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = vec3(0.); for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) c += texture(t, u + vec2(i, j) * px).rgb * float((2 - abs(i)) * (2 - abs(j))); o = vec4(c / 16., 1.); }`;
const LAST_F = HEAD + `in vec2 u; out vec4 o; uniform sampler2D t, b; vec3 aces(vec3 x){ return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.); } void main(){ vec3 c = texture(t, u).rgb + texture(b, u).rgb * .55; vec2 v = u - .5; c *= 1. - dot(v, v) * .55; c = pow(aces(c * .92), vec3(1. / 2.2)); c += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5) / 255.; o = vec4(c, 1.); }`;

/* A box with rounded edges. narrow: how much the top is narrower than the bottom. */
export function box(sx, sy, sz, r, narrow = 0, slope = 0) {
  const P = [], N = [], I = [], half = [sx / 2, sy / 2, sz / 2], S = [-1, -.72, -.4, 0, .4, .72, 1], line = h => [...S.slice(0, 4).map(s => -h + r * (1 + s)), ...S.slice(3).map(s => h - r * (1 - s))];
  for (let ax = 0; ax < 3; ax++) for (const side of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, lu = line(half[u]), lv = line(half[v]), n0 = P.length / 3;
    for (const a of lu) for (const b of lv) {
      const p = [0, 0, 0]; p[ax] = side * half[ax]; p[u] = a; p[v] = b; const q = p.map((x, i) => Math.min(half[i] - r, Math.max(r - half[i], x))), n = unit(sub(p, q)), w = q.map((x, i) => x + n[i] * r), up = w[2] / sz + .5;
      w[0] *= 1 - narrow * up; if (w[1] < 0) w[1] += slope * up; P.push(...w); N.push(...n);
    }
    const m = lu.length, k = lv.length; for (let i = 0; i + 1 < m; i++) for (let j = 0; j + 1 < k; j++) { const a = n0 + i * k + j, b = a + k; side > 0 ? I.push(a, b, a + 1, a + 1, b, b + 1) : I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  return { P: new Float32Array(P), N: new Float32Array(N), I: new Uint16Array(I) };
}

export class Gfx {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('This browser has no WebGL 2.');
    this.c = canvas; this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'); this.scale = 1; this.K = 1; this.soft = [.0042, .0066, .0012]; this.dig = null;
    const prog = this.prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h) } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a.replace('[0]', '')] = gl.getUniformLocation(p, a) } return { p, u } };
    this.solid = prog(SOLID_V, SOLID_F); this.depth = prog(SOLID_V, DEPTH_F); this.flat = prog(FLAT_V, FLAT_F); this.down = prog(FULL_V, DOWN_F); this.up = prog(FULL_V, UP_F); this.last = prog(FULL_V, LAST_F);
    this.none = gl.createVertexArray();
    const s = this.shadow = { n: 2048, t: gl.createTexture(), f: gl.createFramebuffer() }; gl.bindTexture(gl.TEXTURE_2D, s.t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, s.n, s.n); for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, s.t, 0); gl.drawBuffers([gl.NONE]);
    this.fv = gl.createVertexArray(); this.fb = gl.createBuffer(); gl.bindVertexArray(this.fv); gl.bindBuffer(gl.ARRAY_BUFFER, this.fb); for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16); gl.vertexAttribDivisor(i, 1) } gl.bindVertexArray(null);
    this.rt = null;
  }
  make(b) { const { gl } = this, v = gl.createVertexArray(); gl.bindVertexArray(v); [b.P, b.N].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0) }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, b.I, gl.STATIC_DRAW); gl.bindVertexArray(null); return { v, n: b.I.length, o: 0 } }
  size() {
    const { gl, c } = this, r = c.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2) * this.scale, w = this.fixedSize ? this.fixedSize[0] : Math.max(320, Math.min(2560, Math.round(r.width * k))), h = this.fixedSize ? this.fixedSize[1] : Math.max(200, Math.round(w * r.height / Math.max(1, r.width))); if (this.rt && this.rt.w === w && this.rt.h === h) return;
    if (this.rt) { for (const t of this.rt.tex) gl.deleteTexture(t.t), gl.deleteFramebuffer(t.f); this.rt.rb.forEach(b => gl.deleteRenderbuffer(b)); gl.deleteFramebuffer(this.rt.ms) } c.width = w; c.height = h; const F = this.hdr ? gl.RGBA16F : gl.RGBA8;
    const tex = (w, h) => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, F, w, h); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h } };
    const list = [tex(w, h)]; for (let i = 0, a = w, b = h; i < 6; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); list.push(tex(a, b)) }
    const ms = gl.createFramebuffer(), n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), rb = [F, gl.DEPTH_COMPONENT24].map((f, i) => { const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, ms); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, b); return b }); this.rt = { w, h, tex: list, ms, rb };
  }
  // Parts that ride on a moving body: where the body is, where the part sits on it, and how its 16-bit corners scale.
  body(P, Q, b, rot, pos, sc, lo) { const A = Q.subarray(b * 9, b * 9 + 9), R = new Float32Array(9), M = new Float32Array(16); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[c * 3 + r] = rot ? A[r * 3] * rot[c] + A[r * 3 + 1] * rot[3 + c] + A[r * 3 + 2] * rot[6 + c] : A[r * 3 + c]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) M[c * 4 + r] = R[c * 3 + r] * sc; M[12 + r] = P[b * 3 + r] + A[r * 3] * pos[0] + A[r * 3 + 1] * pos[1] + A[r * 3 + 2] * pos[2] + R[r] * lo[0] + R[3 + r] * lo[1] + R[6 + r] * lo[2] } M[15] = 1; return { M, R } }
  // Triangles of all robot parts, stored once. S: the list written by the exporter.
  partsOf(S, buf, pick) {
    const { gl } = this, vb = gl.createBuffer(), ib = gl.createBuffer(), vp = S.nv * 6, vo = vp + (4 - vp % 4) % 4, io = vo + S.nv * 4; gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, 0, io), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(buf, io), gl.STATIC_DRAW);
    return S.parts.map(p => { const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, false, 6, p.v * 6); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 4, vo + p.v * 4); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bindVertexArray(null); return { v, n: p.ni, o: p.i * 2, body: p.body, pos: p.pos, rot: p.rot, lo: p.lo, s: p.s, mat: pick(p.rgba[0]) } });
  }
  // list: solid things. lights: up to 12 small lamps. flats: glowing flat shapes. more(): anything else to draw between the two.
  paint(list, lights, flats, more) {
    const { gl } = this;
    const all = (g, full) => { for (const i of list) { gl.uniformMatrix4fv(g.u.M, false, i.M); if (full) { gl.uniformMatrix3fv(g.u.R, false, i.R); gl.uniform3fv(g.u.base, i.mat.base); gl.uniform3fv(g.u.emit, i.mat.emit || [0, 0, 0]); gl.uniform1f(g.u.rough, i.mat.rough); gl.uniform1f(g.u.metal, i.mat.metal) } gl.bindVertexArray(i.v); gl.drawElements(gl.TRIANGLES, i.n, gl.UNSIGNED_SHORT, i.o) } };
    /* shadows */
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadow.f); gl.viewport(0, 0, this.shadow.n, this.shadow.n); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); gl.useProgram(this.depth.p); gl.uniformMatrix4fv(this.depth.u.VP, false, this.LP); all(this.depth, false); gl.disable(gl.POLYGON_OFFSET_FILL);
    /* the picture */
    const r = this.rt, g = this.solid; gl.bindFramebuffer(gl.FRAMEBUFFER, r.ms); gl.viewport(0, 0, r.w, r.h); gl.clearColor(.006, .0065, .008, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.useProgram(g.p); gl.uniformMatrix4fv(g.u.VP, false, this.VP); gl.uniformMatrix4fv(g.u.LP, false, this.LP); gl.uniform3fv(g.u.eye, this.eye); gl.uniform3fv(g.u.L, this.L); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadow.t); gl.uniform1i(g.u.sh, 0); gl.uniform3fv(g.u.soft, this.soft);
    const l = lights.slice(0, 12); gl.uniform1i(g.u.np, l.length); if (l.length) { gl.uniform4fv(g.u.pl, l.flatMap(x => x.slice(0, 4))); gl.uniform3fv(g.u.pc, l.flatMap(x => x[4])) } all(g, true); if (more) { more(); gl.activeTexture(gl.TEXTURE0) }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.useProgram(this.flat.p); gl.uniformMatrix4fv(this.flat.u.VP, false, this.VP); gl.bindTexture(gl.TEXTURE_2D, this.dig); gl.uniform1i(this.flat.u.dig, 0); gl.uniform1f(this.flat.u.K, this.K); gl.bindVertexArray(this.fv); gl.bindBuffer(gl.ARRAY_BUFFER, this.fb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(flats), gl.DYNAMIC_DRAW); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, flats.length / 16); gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);

    /* glow and tone */
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, r.tex[0].f); gl.blitFramebuffer(0, 0, r.w, r.h, 0, 0, r.w, r.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindVertexArray(this.none);
    const pass = (g, from, to, first) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h); gl.bindTexture(gl.TEXTURE_2D, from.t); gl.uniform1i(g.u.t, 0); gl.uniform2f(g.u.px, 1 / from.w, 1 / from.h); if (g.u.first) gl.uniform1f(g.u.first, first ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3) }, T = r.tex;
    gl.useProgram(this.down.p); for (let i = 1; i < T.length; i++) pass(this.down, T[i - 1], T[i], i === 1); gl.useProgram(this.up.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = T.length - 1; i > 1; i--) pass(this.up, T[i], T[i - 1]); gl.disable(gl.BLEND);
    gl.useProgram(this.last.p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, r.w, r.h); gl.bindTexture(gl.TEXTURE_2D, T[0].t); gl.uniform1i(this.last.u.t, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T[1].t); gl.uniform1i(this.last.u.b, 1); gl.activeTexture(gl.TEXTURE0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
  }
}
