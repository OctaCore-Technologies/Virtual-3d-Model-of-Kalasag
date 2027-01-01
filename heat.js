/* Signal heatmap of the simulation: how strong the signal from one antenna, or from several together, is at every spot of the
   map, at a height above the ground. The paths are traced on the map by heat-worker.js (the same obstacles() as the links) and
   turned into dB here by radio.js, so a spot's number is the link budget's number. Each spot keeps what its path crosses, so
   the wall, slab, TX, SF, n and debris settings only recolour; a moved antenna or another height traces again.
   It comes as a coarse picture first (every 4th spot of the grid), then every 2nd, then all of them, nearest the antenna first.
   Painted: mixed into the ground, roads, houses and trees (a small addition to their shaders). Raised: a see-through surface,
   its height the signal above the receiver's limit. An estimate without fading, not a measurement.
   Uses the viewer's globals (T). deployment.js makes one per page: HeatMap({…}), then .set(…), .frame(now). */
(function () {
'use strict';
const RD = window.Radio, SIZE = RD.SIZE;
// The colour scales, weakest first, as [where on the scale 0–1, colour]. Red → green follows the link colours on the margin
// scale (−20 to +60 dB): red below 0 dB, orange to yellow up to the +10 dB fading margin, green above it. Inferno and viridis keep
// their order without the hues (normal vision and the three kinds of colour blindness: the lightness rises all the way); red →
// green and turbo do not.
const even = cols => cols.map((c, i) => [i / (cols.length - 1), c]);
const PALETTES = {
  links: ['Red → green, like the links', [[0, '#5a0f0f'], [.17, '#b71c1c'], [.25, '#e65100'], [.31, '#f9a825'], [.375, '#fdd835'], [.45, '#9ccc65'], [.6, '#4caf50'], [.8, '#2e8b3e'], [1, '#1b6e30']]],
  inferno: ['Inferno: violet → yellow (colour-blind safe)', even(['#240b4d', '#57106e', '#8a226a', '#bc3754', '#e45a31', '#f98e09', '#f9cb35', '#fcf8b0'])],
  viridis: ['Viridis: blue → yellow (colour-blind safe)', even(['#440154', '#46327e', '#365c8d', '#277f8e', '#1fa187', '#4ac16d', '#a0da39', '#fde725'])],
  turbo: ['Turbo: blue → red', even(['#30123b', '#4669db', '#26bce1', '#2ef37b', '#b2fa39', '#fbb938', '#e9461b', '#7a0403'])],
};
const DOMAIN = { signal: [-140, -50], margin: [-20, 60] }; // the colours' ends: dBm, dB
const LUT = new Uint8Array(256 * 4); let PAL = '', STOPS = [];
// The scale in 256 steps, for the graphics card and the map card's picture.
function usePalette(key) {
  PAL = PALETTES[key] ? key : 'links'; STOPS = PALETTES[PAL][1]; const c = (h, j) => parseInt(h.slice(1 + j * 2, 3 + j * 2), 16);
  for (let i = 0; i < 256; i++) { const t = i / 255; let k = 0; while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++; const [t0, a] = STOPS[k], [t1, b] = STOPS[k + 1], f = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))); for (let j = 0; j < 3; j++) LUT[i * 4 + j] = Math.round(c(a, j) + (c(b, j) - c(a, j)) * f); LUT[i * 4 + 3] = 255; }
}
usePalette('links');
// Numbers for the graphics card in 16 bits each (smooth between spots on every WebGL 2 device).
const F = new Float32Array(1), I = new Int32Array(F.buffer);
function half(v) { F[0] = v; const x = I[0], s = (x >> 16) & 0x8000, e = ((x >> 23) & 255) - 112, m = x & 0x7fffff; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | (e << 10) | (m >> 13); }
const GONE = -200, CHUNK = 120, AROUND = 150; // a spot with no answer; spots per message; metres round the barangay the map is built for

window.HeatMap = function ({ map, U, world, group, calm, onChange }) {
  const B = map.bounds, step = Math.max(B.x1 - B.x0, B.z1 - B.z0) > 1500 ? 20 : 10;
  const nx = Math.ceil((B.x1 - B.x0) / step / 4) * 4 + 1, nz = Math.ceil((B.z1 - B.z0) / step / 4) * 4 + 1, n = nx * nz, x0 = B.x0, z0 = B.z0;
  // The barangay's boundary, its edges sorted into rows of ROW metres, so a spot looks only at the edges near it.
  const ROW = 50, rows = new Map();
  map.boundary?.forEach(([ax, az], i, P) => { const [bx, bz] = P[(i + 1) % P.length], e = [ax, az, bx, bz]; for (let k = Math.floor(Math.min(az, bz) / ROW); k <= Math.floor(Math.max(az, bz) / ROW); k++) rows.get(k)?.push(e) ?? rows.set(k, [e]); });
  const inside = (x, z) => { if (!map.boundary) return true; let on = false; for (const [ax, az, bx, bz] of rows.get(Math.floor(z / ROW)) || []) if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) on = !on; return on; };
  const near = ([ax, az, bx, bz], x, z) => { if (Math.min(ax, bx) - x > AROUND || x - Math.max(ax, bx) > AROUND) return false; const L = (bx - ax) ** 2 + (bz - az) ** 2 || 1, t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L)); return Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z) < AROUND; };
  const around = (x, z) => { if (inside(x, z)) return true; for (let k = Math.floor((z - AROUND) / ROW); k <= Math.floor((z + AROUND) / ROW); k++) if (rows.get(k)?.some(e => near(e, x, z))) return true; return false; };
  // Made when the heatmap is first switched on: the spots worth tracing (the barangay and 150 m round it: beyond, the map has no
  // houses), the homes that coverage counts (the barangay's own, or all on the illustrative map), and both cut into pieces by
  // how soon they are wanted: 0 every 4th spot, 1 every 2nd, 2 one home in eight, 3 every spot, 4 the other homes.
  let area = null, HOMES = [], nh = 0, PIECES = [];
  function prepare() {
    if (area) return; area = new Uint8Array(n); const by = [[], [], [], [], []];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = x0 + i * step, z = z0 + j * step; if (!around(x, z)) continue; area[j * nx + i] = 1; by[i % 4 === 0 && j % 4 === 0 ? 0 : i % 2 === 0 && j % 2 === 0 ? 1 : 3].push([j * nx + i, x, z]); }
    HOMES = map.buildings.filter(b => !['court', 'church', 'school', 'hall', 'public', 'big', 'chapel', 'health'].includes(b.kind) && inside(b.x, b.z)); nh = HOMES.length;
    HOMES.forEach((b, v) => by[v % 8 ? 4 : 2].push([v, b.x, b.z]));
    by.forEach((list, l) => { // neighbours together: squares of about CHUNK spots, row by row
      const side = Math.sqrt((B.x1 - B.x0) * (B.z1 - B.z0) * CHUNK / Math.max(CHUNK, list.length)), sq = new Map();
      for (const a of list) { const k = Math.floor(a[2] / side) * 4096 + Math.floor(a[1] / side), q = sq.get(k); if (q) q.push(a); else sq.set(k, [a]); }
      for (const q of sq.values()) PIECES.push({ i: PIECES.length, l, to: q.map(a => a[0]), x: q.reduce((t, a) => t + a[1], 0) / q.length, z: q.reduce((t, a) => t + a[2], 0) / q.length });
    });
  }

  /* ---------- tracing ---------- */
  const store = new Map(); // per antenna: { now (shown), next (being traced), prev (the picture shown before now, kept for a step back) }
  let S = { show: 'off', sources: [], rx: 'node', h: 1.7, value: 'signal', k: 2, R: null, houses: 'show', palette: 'links' }, queue = [], running = new Map(), pool = null, slices = false, seq = 0, dirty = false, lastAt = 0, cover = null, coverAt = 0, total = 0;
  // Each picture keeps the antenna height it was traced for (h, with pt), so it is coloured with its own numbers until it is swapped.
  const fresh = (s, sig) => ({ sig, key: s.key, pt: s.pt, h: s.h, p: new Float32Array(n * SIZE), have: new Uint8Array(n), hp: new Float32Array(nh * SIZE), hhave: new Uint8Array(nh), piece: new Uint8Array(PIECES.length), dbm: null, dbmFor: '' });
  const whole = e => PIECES.every(q => q.l || e.piece[q.i] === 1); // the first, coarse picture is complete
  // What is still to trace for the antennas shown, coarse spots first, nearest the antenna first.
  function plan() {
    queue = [];
    for (const s of S.sources) {
      const sig = [...s.pt, S.h].map(v => Math.round(v * 100)).join() + (S.houses === 'count' ? 'e' : ''), q = store.get(s.key) || store.set(s.key, {}).get(s.key);
      if (q.now?.sig !== sig && q.next?.sig !== sig) {
        if (q.prev?.sig === sig && whole(q.prev)) { [q.now, q.prev] = [q.prev, q.now]; q.next = null; coverAt = 0; } // back to the spot or height before: no new trace
        else { q.next = fresh(s, sig); if (!q.now) q.now = q.next; }
      }
      else if (q.now?.sig === sig && q.next) q.next = null;
      const e = q.next || q.now;
      for (const c of PIECES) if (!e.piece[c.i] && (c.l < 3 || !slices)) queue.push({ e, c, l: c.l, to: c.to, far: Math.hypot(c.x - s.pt[0], c.z - s.pt[2]) });
    }
    queue.sort((a, b) => a.l - b.l || a.far - b.far); total = queue.length + running.size; pump();
  }
  const homes = t => t.l === 2 || t.l === 4;
  const spots = t => { const o = new Float64Array(t.to.length * 2); t.to.forEach((v, k) => { o[k * 2] = homes(t) ? HOMES[v].x : x0 + v % nx * step; o[k * 2 + 1] = homes(t) ? HOMES[v].z : z0 + Math.floor(v / nx) * step; }); return o; };
  function take(t, out) {
    const e = t.e, [a, has] = homes(t) ? [e.hp, e.hhave] : [e.p, e.have]; t.to.forEach((v, k) => { a.set(out.subarray(k * SIZE, (k + 1) * SIZE), v * SIZE); has[v] = 1; }); e.piece[t.c.i] = 1; dirty = true;
    if (homes(t)) { coverAt = 0; return; }
    e.dbmFor = '';
    if (t.l === 0 && whole(e)) { const q = store.get(e.key); if (q?.next === e) { if (q.now !== e) q.prev = q.now; q.now = e; q.next = null; coverAt = 0; } grow(); }
  }
  function pump() {
    if (S.show === 'off') return;
    if (!pool && !slices) try {
      const cores = navigator.hardwareConcurrency || 4;
      pool = Array.from({ length: Math.min(4, Math.max(1, Math.floor(cores / 2))) }, () => {
        const w = new Worker(`heat-worker.js?map=${map.id}&houses=${S.houses}`); w.busy = 0;
        w.onmessage = ({ data }) => { w.busy--; const t = running.get(data.id); running.delete(data.id); if (t) take(t, data.out); pump(); };
        w.onerror = e => { e.preventDefault(); if (pool) stop(); slices = true; plan(); };
        return w;
      });
    } catch { pool = null; slices = true; plan(); return; } // a page opened from a file has no workers: traced here, in slices
    if (!pool) return;
    for (const w of pool) while (w.busy < 2 && queue.length) { const t = queue.shift(), id = ++seq; w.busy++; running.set(id, t); t.e.piece[t.c.i] = 2; w.postMessage({ id, src: t.e.pt, h: S.h, pts: spots(t) }); }
  }
  function stop() { pool?.forEach(w => w.terminate()); pool = null; for (const t of running.values()) t.e.piece[t.c.i] = 0; running.clear(); queue = []; }
  // In slices on the page: a few milliseconds of tracing per frame. A piece dropped half-traced goes back to "not traced",
  // so plan() queues it again (otherwise it would stay marked as being traced and its spots would never be filled).
  let part = null;
  function dropPart() { if (part) part.t.e.piece[part.t.c.i] = 0; part = null; }
  function slice() {
    const end = performance.now() + 7, { trace, point } = map.obstacles;
    while (performance.now() < end) {
      if (!part) { const t = queue.shift(); if (!t) return; part = { t, pts: spots(t), out: new Float32Array(t.to.length * SIZE), k: 0, h: S.h }; t.e.piece[t.c.i] = 2; }
      RD.pack(trace(part.t.e.pt, point(part.pts[part.k * 2], part.pts[part.k * 2 + 1], part.h)), part.out, part.k * SIZE);
      if (++part.k === part.t.to.length) { take(part.t, part.out); part = null; }
    }
  }

  /* ---------- dB ---------- */
  const debris = s => s.kind === 'node' || S.rx === 'node' ? S.R.debris : 0;
  const fieldOf = s => RD.field(s.kind, S.rx, s.h, S.h, debris(s), S.R);
  const radioKey = s => JSON.stringify([S.R.wall, S.R.slab, S.R.nFar, S.R.tx, S.R.sf, debris(s), S.rx, s.h]);
  // One antenna's dBm at every spot of the grid; a spot not traced yet is the mean of the coarser ones round it.
  function dbmOf(s, e) {
    const k = radioKey(s); if (e.dbmFor === k) return e.dbm;
    const f = fieldOf(s), a = e.dbm ||= new Float32Array(n), has = e.have, p = e.p;
    for (let v = 0; v < n; v++) a[v] = has[v] === 1 ? f(p, v * SIZE) : GONE;
    const mean = (v, ...w) => { if (has[v] === 1 || !area[v]) return; let s = 0, c = 0; for (const q of w) if (a[q] > GONE) { s += a[q]; c++; } if (c) a[v] = s / c; };
    for (const q of [4, 2]) {
      const m = q / 2;
      for (let j = 0; j < nz; j += q) for (let i = 0; i < nx; i += q) {
        const v = j * nx + i;
        if (i + q < nx) mean(v + m, v, v + q);
        if (j + q < nz) mean(v + m * nx, v, v + q * nx);
        if (i + q < nx && j + q < nz) mean(v + m * nx + m, v, v + q, v + q * nx, v + q * nx + q);
      }
    }
    e.dbmFor = k; return a;
  }
  const val = new Float32Array(n).fill(GONE), rise = new Float32Array(n).fill(GONE), mar = new Float32Array(n), far = new Float32Array(n), tmp = new Float32Array(n), buf = new Uint16Array(n * 4);
  // The mean of the 3 × 3 spots round each, of those with an answer; twice over, about 60 m: the lines and the raised surface
  // follow it, so one house's walls do not make a spike of their own.
  function smooth(a) {
    for (let r = 0; r < 2; r++) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const v = j * nx + i; let s = 0, c = 0; for (let q = j ? -1 : 0; q <= (j < nz - 1 ? 1 : 0); q++) for (let p = i ? -1 : 0; p <= (i < nx - 1 ? 1 : 0); p++) { const d = a[v + q * nx + p]; if (d > GONE) { s += d; c++; } } tmp[v] = a[v] > GONE ? s / c : GONE; }
      a.set(tmp);
    }
  }
  const tex = new T.DataTexture(buf, nx, nz, T.RGBAFormat, T.HalfFloatType); tex.magFilter = tex.minFilter = T.LinearFilter; tex.needsUpdate = true;
  const ramp = new T.DataTexture(LUT, 256, 1, T.RGBAFormat); ramp.magFilter = ramp.minFilter = T.LinearFilter; ramp.needsUpdate = true;
  const canvas = document.createElement('canvas'); canvas.width = nx; canvas.height = nz; const g2 = canvas.getContext('2d'), img = g2.createImageData(nx, nz);
  // The pictures shown, each with its antenna where it was traced (while a new picture is traced, the old one stays as it was).
  const shown = () => S.sources.map(s => [s, store.get(s.key)?.now]).filter(([, e]) => e).map(([s, e]) => [s.pt === e.pt && s.h === e.h ? s : { ...s, pt: e.pt, h: e.h }, e]);
  const sigsWanted = () => S.sources.map(s => { const q = store.get(s.key); return (q?.next || q?.now)?.sig; }).join('|');
  function colour() {
    const sens = RD.sens(S.R), L = shown().map(([s, e]) => ({ s, a: dbmOf(s, e), m: fieldOf(s).toMargin })), sig = S.value === 'signal', [lo, hi] = DOMAIN[S.value];
    for (let v = 0; v < n; v++) {
      let best = GONE, dbm = GONE, m1 = GONE, from = null;
      if (area[v]) for (const l of L) { const d = l.a[v]; if (d <= GONE) continue; const m = d + l.m; if (d > dbm) dbm = d; if (m > m1) m1 = m; if ((sig ? d : m) > best) { best = sig ? d : m; from = l.s; } }
      val[v] = best; mar[v] = m1; rise[v] = from ? dbm - sens : GONE; far[v] = from ? Math.hypot(x0 + v % nx * step - from.pt[0], z0 + Math.floor(v / nx) * step - from.pt[2]) : 1e5;
      const c = Math.round(Math.min(1, Math.max(0, (best - lo) / (hi - lo))) * 255) * 4; img.data[v * 4] = LUT[c]; img.data[v * 4 + 1] = LUT[c + 1]; img.data[v * 4 + 2] = LUT[c + 2]; img.data[v * 4 + 3] = from ? 255 : 0;
    }
    smooth(mar); smooth(rise);
    for (let v = 0; v < n; v++) {
      let q = v; // beside the area: the colours of a neighbour in it, so its edge stays clean (far keeps the spot itself out)
      if (val[v] <= GONE) { const i = v % nx; for (const w of [i ? v - 1 : v, i < nx - 1 ? v + 1 : v, v - nx, v + nx, i ? v - nx - 1 : v, i ? v + nx - 1 : v, i < nx - 1 ? v - nx + 1 : v, i < nx - 1 ? v + nx + 1 : v]) if (val[w] > GONE) { q = w; break; } }
      buf[v * 4] = half(val[q]); buf[v * 4 + 1] = half(mar[q]); buf[v * 4 + 2] = half(far[v] / 100); buf[v * 4 + 3] = half(Math.max(-60, rise[q]));
    }
    tex.needsUpdate = true; g2.putImageData(img, 0, 0); uni.uHeatEnds.value.set(lo, hi);
  }
  // The homes by the best margin any antenna shown gives them: [≥ 10 dB, 0–10 dB, below 0 dB], of those traced so far.
  function coverage() {
    const L = shown().filter(([s]) => !store.get(s.key).next).map(([s, e]) => ({ e, f: fieldOf(s) })); if (!L.length || L.length < S.sources.length) return null;
    const sigs = sigsWanted();
    const c = [0, 0, 0]; let done = 0;
    for (let v = 0; v < nh; v++) { let m = -Infinity, all = true; for (const { e, f } of L) { if (e.hhave[v] !== 1) { all = false; break; } const d = f(e.hp, v * SIZE) + f.toMargin; if (d > m) m = d; } if (all) { done++; c[m >= RD.FADE_MARGIN ? 0 : m >= 0 ? 1 : 2]++; } }
    return { counts: c, done, of: nh, sigs };
  }

  /* ---------- drawing ---------- */
  const uni = {
    uHeat: { value: tex }, uHeatRamp: { value: ramp }, uHeatGrid: { value: new T.Vector4(x0 - step / 2, z0 - step / 2, 1 / (nx * step), 1 / (nz * step)) }, uHeatEnds: { value: new T.Vector2(...DOMAIN.signal) },
    uHeatOn: { value: 0 }, uHeatReach: { value: 0 }, uHeatUp: { value: 2 }, uHeatSpot: { value: 1 / U },
  };
  const COMMON = `uniform sampler2D uHeat; uniform sampler2D uHeatRamp; uniform vec4 uHeatGrid; uniform vec2 uHeatEnds; uniform float uHeatOn, uHeatReach, uHeatUp, uHeatSpot;
vec2 heatUv(vec2 p) { return (p * uHeatSpot - uHeatGrid.xy) * uHeatGrid.zw; }`;
  const COLOUR = `vec3 heatColour(float v) { float t = clamp((v - uHeatEnds.x) / (uHeatEnds.y - uHeatEnds.x), 0., 1.); return texture2D(uHeatRamp, vec2(t * .99609 + .00195, .5)).rgb; }
float heatHere(vec4 H, vec2 uv) { vec2 a = step(vec2(0.), uv) * step(uv, vec2(1.)); return a.x * a.y * (1. - smoothstep(uHeatReach - 40., uHeatReach, H.b * 100.)); }
// Lines of equal margin: solid at +10 dB, dashed at 0 dB.
float heatLine(float m, float at, float px) { float w = max(fwidth(m), 1e-4); return (1. - smoothstep(px * .5, px * .5 + 1., abs(m - at) / w)) * (1. - smoothstep(3., 7., w)); }
vec3 heatLines(vec3 c, float m, vec2 p) { float d = step(.45, fract((p.x + p.y) * uHeatSpot / 22.)), a = heatLine(m, 10., 1.6), b = heatLine(m, 0., 1.6) * d; c = mix(c, vec3(.05, .05, .08), .55 * max(heatLine(m, 10., 4.), heatLine(m, 0., 4.) * d)); return mix(c, vec3(1.), max(a, b)); }`;
  const patched = new Set();
  // The addition to a map material: the heat colour, lit a little by the shading underneath so the relief and the houses show.
  function paint(m) {
    if (patched.has(m) || !m.isMeshStandardMaterial) return; patched.add(m);
    m.extensions = { ...m.extensions, derivatives: true };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHeatAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 heatAt = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\nheatAt = instanceMatrix * heatAt;\n#endif\nvHeatAt = (modelMatrix * heatAt).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHeatAt;\n${COMMON}\n${COLOUR}`).replace('#include <dithering_fragment>', `#include <dithering_fragment>
if (uHeatOn > .001) {
  vec2 hUv = heatUv(vHeatAt.xz); vec4 hH = texture2D(uHeat, hUv); float hOn = heatHere(hH, hUv), hY = dot(gl_FragColor.rgb, vec3(.299, .587, .114));
  vec3 hC = heatColour(hH.r) * mix(.62, 1.12, smoothstep(.02, .62, hY)); hC = mix(vec3(hY) * .5, hC, .86);
  hC = heatLines(hC, hH.g, vHeatAt.xz);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(mix(vec3(hY), gl_FragColor.rgb, .35) * .55, hC, hOn), uHeatOn);
}`);
    };
    m.needsUpdate = true;
  }
  group.traverse(o => { if (o.material) [].concat(o.material).forEach(paint); });
  // The raised surface: the grid's spots on the ground, lifted in the shader.
  let surface = null;
  function makeSurface() {
    let geo = new T.BufferGeometry();
    if (map.region && window.MapKit?.cutTris) {
      // Barangay 175: the squares cut exactly at the boundary (as the ground is), so the raised surface has a smooth edge.
      const tri = [], nor = [], y = (x, z) => map.groundY(x, z);
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const xa = x0 + i * step, xb = xa + step, za = z0 + j * step, zb = za + step;
        if (!map.inside(xa, za) && !map.inside(xb, za) && !map.inside(xa, zb) && !map.inside(xb, zb) && !map.inside((xa + xb) / 2, (za + zb) / 2)) continue;
        tri.push(xa, y(xa, za), za, xa, y(xa, zb), zb, xb, y(xb, za), za, xb, y(xb, za), za, xa, y(xa, zb), zb, xb, y(xb, zb), zb); for (let k = 0; k < 18; k++) nor.push(0);
      }
      const [p] = window.MapKit.cutTris(tri, nor, map.region);
      geo.setAttribute('position', new T.BufferAttribute(Float32Array.from(p, v => v * U), 3));
    } else {
      const pos = new Float32Array(n * 3), idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let k = 0;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = x0 + i * step, z = z0 + j * step; pos.set([x * U, map.groundY(x, z) * U, z * U], (j * nx + i) * 3); }
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], k); k += 6; }
      geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setIndex(new T.BufferAttribute(idx, 1));
    }
    surface = new T.Mesh(geo, new T.ShaderMaterial({
      uniforms: uni, transparent: true, side: T.DoubleSide, extensions: { derivatives: true },
      vertexShader: `${COMMON}\nvarying vec3 vAt; varying vec2 vUv2;
void main() { vUv2 = heatUv(position.xz); vec4 H = texture2D(uHeat, vUv2); float on = 1. - smoothstep(uHeatReach - 160., uHeatReach, H.b * 100.);
  vec3 p = position; p.y += (1.5 + max(0., H.a) * uHeatUp * on) / uHeatSpot; vAt = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
      fragmentShader: `${COMMON}\n${COLOUR}\nvarying vec3 vAt; varying vec2 vUv2;
void main() { vec4 H = texture2D(uHeat, vUv2); float on = heatHere(H, vUv2) * smoothstep(-5., 0., H.a); if (on < .02) discard;
  vec3 nrm = normalize(cross(dFdx(vAt), dFdy(vAt))); float lit = .62 + .46 * abs(dot(nrm, normalize(vec3(.35, .8, .5))));
  vec3 c = heatColour(H.r) * lit; float lv = H.a / 10., w = fwidth(lv);
  c = mix(c, vec3(0.), .3 * (1. - smoothstep(.6, 1.6, abs(fract(lv - .5) - .5) / max(w, 1e-4))) * (1. - smoothstep(.15, .5, w)));
  c = heatLines(c, H.g, vAt.xz); gl_FragColor = vec4(c, on * .7); }`,
    }));
    surface.frustumCulled = false; surface.renderOrder = 4; world.add(surface);
  }
  // It spreads outward from the antennas when it is switched on or the antennas change (at once under reduced motion).
  let growAt = -1, span = Math.hypot(nx * step, nz * step), wanted = '';
  function grow() { if (growAt === 0) { growAt = calm.matches ? -1 : performance.now(); if (growAt < 0) uni.uHeatReach.value = 5e4; } }
  function set(o) {
    const was = S; S = { ...S, ...o }; const on = S.show !== 'off', who = S.sources.map(s => s.key).join();
    if (S.palette !== PAL) { usePalette(S.palette); ramp.needsUpdate = true; dirty = true; } // only the colours change
    uni.uHeatUp.value = S.k; if ((was.houses === 'count') !== (S.houses === 'count')) { stop(); dropPart(); cover = null; } if (on) prepare(); if (!on) { stop(); wanted = ''; growAt = -1; uni.uHeatReach.value = 0; if (surface) surface.visible = false; uni.uHeatOn.value = 0; onChange?.(); return; }
    if (['raise', 'both'].includes(S.show) && !surface) makeSurface();
    // count: traced for Homes covered only, with no picture (deployment.js, while towers are moved or added with the heatmap off)
    if (surface) surface.visible = S.show === 'raise' || S.show === 'both'; uni.uHeatOn.value = S.show === 'paint' || S.show === 'both' ? 1 : 0;
    if (who !== wanted) { wanted = who; growAt = 0; uni.uHeatReach.value = 0; cover = null; for (const k of store.keys()) if (store.size > 14 && !S.sources.some(s => s.key === k)) store.delete(k); }
    if (was.h !== S.h || was.value !== S.value || was.rx !== S.rx) cover = null;
    coverAt = 0; dirty = true; plan();
    if (shown().length === S.sources.length && shown().every(([, e]) => whole(e))) grow(); // already traced
  }
  function frame(now) {
    if (S.show === 'off') return;
    if (slices) slice();
    if (dirty && now - lastAt > 180) { dirty = false; lastAt = now; colour(); if (now - coverAt > 900 || !queue.length) { coverAt = now; cover = coverage() || cover; } onChange?.(); }
    if (growAt > 0) { const t = Math.min(1, (now - growAt) / 1800); uni.uHeatReach.value = 60 + span * t * t * (3 - 2 * t); if (t >= 1) { growAt = -1; uni.uHeatReach.value = 5e4; } }
  }
  // One spot, traced exactly from every antenna shown: the strongest, both directions, as link() would give it.
  function probe(x, z, y = null) {
    if (S.show === 'off' || !S.R) return null; const b = y === null ? map.obstacles.point(x, z, S.h) : [x, y, z]; let best = null;
    for (const s of S.sources) {
      const ob = RD.obstruct(map.obstacles.trace(s.pt, b), S.R), down = RD.budget(s.kind, S.rx, ob, s.h, S.h, debris(s), S.R), up = RD.budget(S.rx, s.kind, ob, S.h, s.h, debris(s), S.R);
      const r = { key: s.key, name: s.name, dbm: down.prx, margin: Math.min(down.margin, up.margin), d: down.d, ob }, v = S.value === 'signal' ? r.dbm : r.margin;
      if (!best || v > best.v) best = { ...r, v };
    }
    return best;
  }
  // The grid's own numbers at a spot (bilinear), and how far the raised surface stands above the ground there (m).
  const read = (a, x, z) => { const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / step)), w = Math.min(nz - 1.001, Math.max(0, (z - z0) / step)), i = Math.floor(u), j = Math.floor(w), p = u - i, q = w - j, v = j * nx + i; return (a[v] * (1 - p) + a[v + 1] * p) * (1 - q) + (a[v + nx] * (1 - p) + a[v + nx + 1] * p) * q; };
  // (as far as it has spread so far).
  const raised = () => S.show === 'raise' || S.show === 'both';
  const riseAt = (x, z) => { if (!raised() || x < x0 || z < z0 || x > x0 + (nx - 1) * step || z > z0 + (nz - 1) * step) return 0; const R = uni.uHeatReach.value, t = Math.min(1, Math.max(0, (read(far, x, z) - R + 160) / 160)), on = 1 - t * t * (3 - 2 * t); return Math.max(0, read(rise, x, z)) * S.k * on + (on > .01 ? 1.5 : 0); };
  return {
    set, frame, probe, riseAt, raised, canvas, at: (x, z) => read(val, x, z), box: { x: x0 - step / 2, z: z0 - step / 2, w: nx * step, d: nz * step }, DOMAIN, step,
    get gradient() { return STOPS.map(([t, c]) => `${c} ${+(t * 100).toFixed(1)}%`).join(); }, // for a CSS linear-gradient
    colourAt: t => { const i = Math.round(Math.min(1, Math.max(0, t)) * 255) * 4; return '#' + [LUT[i], LUT[i + 1], LUT[i + 2]].map(v => v.toString(16).padStart(2, '0')).join(''); }, get homes() { return nh; }, uniforms: uni, texture: tex,
    get busy() { return queue.length + running.size + (part ? 1 : 0); }, get total() { return total; }, get coverage() { return cover; }, get stale() { return !!cover && cover.sigs !== sigsWanted(); }, get slices() { return slices; }, // stale: Homes covered was counted for an antenna spot or height no longer shown
    get stats() { return { nx, nz, n, workers: pool?.length || 0, store: [...store].map(([k, q]) => [k, q.now?.have.reduce((s, v) => s + (v === 1), 0), q.now?.hhave.reduce((s, v) => s + (v === 1), 0)]) }; }, // for checks
  };
};
window.HeatMap.PALETTES = PALETTES;
})();
