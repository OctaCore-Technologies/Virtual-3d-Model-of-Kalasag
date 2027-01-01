/* Shared parts of the simulation maps (site-map.js: the illustrative map; site-map-175.js: Barangay 175): the ground, the
   instanced drawing, roads laid on the ground, and what a radio path crosses. Metres: x east, z south, y up.
   One building list draws a map and feeds the radio model, so the picture and the numbers always match. A building is
   {x, z, w, d, rot, base, floors, storey, wall, upper, roof, kind}: rot turns it about y as three.js does (0: w along x),
   base is the ground height it stands on; wall is the ground storey's material and upper the storeys above ('chb' concrete
   hollow block, 'light' wood or sheet, 'none' open sides); roof 'slab' (concrete) or 'gi' (tin).
   Each map registers itself in window.SiteMaps and is made only when it is the chosen one (the link's ?map=, else the
   choice remembered in this browser, else Barangay 175); deployment.js takes window.SiteMaps.current().
   Uses the viewer's globals from index.html (T, mat). */
(function () {
'use strict';
// Seeded random numbers (mulberry32): every load draws the same map.
function rng(seed) {
  return () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Between a building's own directions (x along w, z along d) and the map's.
const turned = (rot, x, z) => { if (!rot) return [x, z]; const c = Math.cos(rot), s = Math.sin(rot); return [x * c + z * s, z * c - x * s]; };
const toWorld = (b, x, z) => { const [p, q] = turned(b.rot, x, z); return [b.x + p, b.z + q]; };
// Fills in what follows from a building's size and turn: its heights and its box on the map.
function finish(b) {
  b.upper = b.upper || b.wall; b.H = b.floors * b.storey; b.top = b.H + (b.roof === 'gi' ? 1.4 : .5);
  let hx = b.w / 2, hz = b.d / 2;
  if (b.rot) { const c = Math.abs(Math.cos(b.rot)), s = Math.abs(Math.sin(b.rot)); [hx, hz] = [hx * c + hz * s, hx * s + hz * c]; }
  b.x0 = b.x - hx; b.x1 = b.x + hx; b.z0 = b.z - hz; b.z1 = b.z + hz; return b;
}

/* ---------- ground ----------
   A grid of heights, drawn as two triangles per cell; at(x, z) is the height on those triangles, so whatever is laid on the
   ground meets the drawn surface exactly. cut: creek beds, as spots of a finer grid (fine × fine per cell) with their heights in
   cm over low; a cell with such a spot is drawn fine. bank(x, z) is the ground before that cut, for streets and house floors. */
function terrain({ x0, z0, step, nx, nz, h, cut = null }) {
  const cell = (x, z) => [Math.min(nx - 2, Math.max(0, Math.floor((x - x0) / step))), Math.min(nz - 2, Math.max(0, Math.floor((z - z0) / step)))];
  function at(x, z) {
    const i = Math.min(nx - 2, Math.max(0, Math.floor((x - x0) / step))), j = Math.min(nz - 2, Math.max(0, Math.floor((z - z0) / step))); // cell(x, z), without making an array: it runs for every 10 m of every path
    const u = Math.min(1, Math.max(0, (x - x0) / step - i)), v = Math.min(1, Math.max(0, (z - z0) / step - j)), k = j * nx + i;
    const a = h[k], b = h[k + 1], c = h[k + nx], d = h[k + nx + 1];
    return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
  }
  // The fine cells: of[cell] is 0, or the number of its block of (F + 1)² heights in block (from 1).
  const bank = at, F = cut ? cut.fine : 1, M = F + 1, fs = step / F; let of = null, block = null, beds = at, wet = null;
  if (cut) {
    const bytes = t => Uint8Array.from(atob(t), c => c.charCodeAt(0)), K = bytes(cut.k), Y = new Uint16Array(bytes(cut.y).buffer), W = (nx - 1) * F + 1, spots = new Map(), cells = new Set();
    for (let p = 0, f = -1, n = 0; n < cut.n; n++) {
      if (K[p] === 255) { f += K[p + 1] | K[p + 2] << 8 | K[p + 3] << 16; p += 4; } else f += K[p++];
      spots.set(f, (Y[n] + cut.low) / 100); const i = f % W, j = (f - i) / W;
      for (const a of i % F ? [0] : [0, -1]) for (const b of j % F ? [0] : [0, -1]) { const p = Math.floor(i / F) + a, q = Math.floor(j / F) + b; if (p >= 0 && q >= 0 && p < nx - 1 && q < nz - 1) cells.add(q * nx + p); }
    }
    wet = new Uint8Array(W * ((nz - 1) * F + 1)); for (const f of spots.keys()) wet[f] = 1;
    of = new Uint16Array(nx * nz); block = new Float32Array(cells.size * M * M); let n = 0;
    for (const k of cells) {
      const i = k % nx, j = (k - i) / nx, o = n * M * M; of[k] = ++n;
      for (let q = 0; q < M; q++) for (let p = 0; p < M; p++) block[o + q * M + p] = spots.get((j * F + q) * W + i * F + p) ?? bank(x0 + (i + p / F) * step, z0 + (j + q / F) * step);
    }
    beds = (x, z) => {
      const i = Math.min(nx - 2, Math.max(0, Math.floor((x - x0) / step))), j = Math.min(nz - 2, Math.max(0, Math.floor((z - z0) / step))), n = of[j * nx + i]; if (!n) return bank(x, z);
      let u = Math.min(1, Math.max(0, (x - x0) / step - i)) * F, v = Math.min(1, Math.max(0, (z - z0) / step - j)) * F; const p = Math.min(F - 1, Math.floor(u)), q = Math.min(F - 1, Math.floor(v)); u -= p; v -= q;
      const o = (n - 1) * M * M + q * M + p, a = block[o], b = block[o + 1], c = block[o + M], d = block[o + M + 1];
      return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
    };
  }
  // A convex polygon ([x, z] …) cut to the ground's triangles: pushes x, y, z of its triangles (and their normal). over: on the
  // ground before the creeks' cut (a street, which crosses a bed as a bridge).
  function drape(poly, pos, nor, lift = 0, over = false) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of poly) { if (x < a0) a0 = x; if (x > a1) a1 = x; if (z < b0) b0 = z; if (z > b1) b1 = z; }
    const [i0, j0] = cell(a0, b0), [i1, j1] = cell(a1, b1);
    const clip = (p, f) => { const out = []; for (let n = 0; n < p.length; n++) { const A = p[n], B = p[(n + 1) % p.length], fa = f(A), fb = f(B); if (fa >= 0) out.push(A); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]); } } return out; };
    for (let j = j0; j <= j1; j++) {
      const z = z0 + j * step; let strip = poly;
      if (j0 !== j1) { strip = clip(clip(poly, p => p[1] - z), p => z + step - p[1]); if (strip.length < 3) continue; }
      for (let i = i0; i <= i1; i++) {
        const x = x0 + i * step; let c = strip;
        if (i0 !== i1) { c = clip(clip(strip, p => p[0] - x), p => x + step - p[0]); if (c.length < 3) continue; }
        const k = j * nx + i, n = of && !over ? of[k] : 0;
        if (!n) { square(c, x, z, step, h[k], h[k + 1], h[k + nx], h[k + nx + 1]); continue; }
        for (let q = 0; q < F; q++) {
          const zq = z + q * fs, s = clip(clip(c, p => p[1] - zq), p => zq + fs - p[1]); if (s.length < 3) continue;
          for (let p = 0; p < F; p++) { const xp = x + p * fs, d = clip(clip(s, e => e[0] - xp), e => xp + fs - e[0]), o = (n - 1) * M * M + q * M + p; if (d.length > 2) square(d, xp, zq, fs, block[o], block[o + 1], block[o + M], block[o + M + 1]); }
        }
      }
    }
    // the part c of the square at x, z (side s; its corners' heights a, b, d, e): on its two triangles
    function square(c, x, z, s, a, b, d, e) {
      const diag = p => s - (p[0] - x) - (p[1] - z);
      for (const up of [true, false]) {
        const t = clip(c, p => up ? diag(p) : -diag(p)); if (t.length < 3) continue;
        const gx = up ? b - a : e - d, gz = up ? d - a : e - b, y0 = up ? a : d + b - e;
        const y = p => y0 + (p[0] - x) / s * gx + (p[1] - z) / s * gz + lift, L = Math.hypot(gx, gz, s), nrm = [-gx / L, s / L, -gz / L];
        for (let n = 2; n < t.length; n++) {
          let [A, B, C] = [t[0], t[n - 1], t[n]]; const cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]); if (Math.abs(cr) < 1e-6) continue;
          if (cr > 0) [B, C] = [C, B]; // counter-clockwise seen from above
          for (const p of [A, B, C]) { pos.push(p[0], y(p), p[1]); nor.push(...nrm); }
        }
      }
    }
  }
  // Whether the creeks' cut reaches into a box.
  const cutIn = (xa, xb, za, zb) => {
    if (!of) return false;
    const W = (nx - 1) * F + 1, H = (nz - 1) * F + 1, i0 = Math.max(0, Math.floor((xa - x0) / fs)), i1 = Math.min(W - 1, Math.ceil((xb - x0) / fs)), j0 = Math.max(0, Math.floor((za - z0) / fs)), j1 = Math.min(H - 1, Math.ceil((zb - z0) / fs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (wet[j * W + i]) return true;
    return false;
  };
  return { x0, z0, step, nx, nz, h, at: beds, bank, drape, cutIn, F, of, block };
}

/* ---------- drawing ---------- */
const PAL = {
  paint: [0xd9cfb8, 0xe3d59a, 0xc9c6bc, 0xd7a48b, 0xa9c7b0, 0xa8bfd0, 0xe6e3da, 0xcdb89a, 0xb8c4a0, 0xd8b4b4, 0xf0e6d2],
  bare: [0x8f8c84, 0x9a958a, 0xa29d92], light: [0xb49a73, 0x9c8a6a, 0x8fa0a6, 0xa7adb3, 0x7f9c8a],
  gi: [0x8a3b2a, 0xa33a2e, 0x3d5f8a, 0x4b7a52, 0x8e959c, 0x3f7f7f, 0x6b4a3a, 0xb0b5b9, 0x9c6b3a],
  leaf: [0x2f5a2a, 0x3b6b2f, 0x46772f, 0x2d4f2b, 0x557f36], awn: [0xc8312a, 0x2f6fb5, 0x2f8a4f, 0xe0a021, 0xd9d2c0],
  ground: { main: 0x2a2c2e, street: 0x45474a, path: 0x6b6151, lot: 0x6a5a42, water: 0x2e5560, court: 0x4d6f86, plaza: 0x8a857c, parking: 0x55575a, yard: 0x55663a },
};
const pickTone = (list, t) => list[Math.floor(t * list.length) % list.length];
// A flat thing by layer (0 is drawn on top): a polygon offset per layer keeps each on top of the one below, at any distance.
const flat = (layer, o = {}) => mat(0xffffff, { roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: layer, polygonOffsetUnits: layer * 2, ...o });
// rich: colours as written (sRGB), for the real map; the illustrative map keeps its paler look.
function drawer(g, U, { rich = false } = {}) {
  const m4 = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color(), Y = new T.Vector3(0, 1, 0);
  const tint = hex => rich ? c.setHex(hex).convertSRGBToLinear() : c.setHex(hex);
  const unitBox = new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), unitCyl = new T.CylinderGeometry(1, 1, 1, 7).translate(0, .5, 0), plane = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const prism = new T.ExtrudeGeometry(new T.Shape([new T.Vector2(-.5, 0), new T.Vector2(.5, 0), new T.Vector2(0, 1)]), { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
  // One InstancedMesh per kind; each item is [x, y, z, sx, sy, sz, turn about y, colour] in metres. tile (metres): split into
  // squares of the map, so what is out of view is not drawn.
  function inst(geo, material, items, tile = 0) {
    if (tile) {
      const by = new Map(); for (const it of items) { const k = Math.floor(it[0] / tile) + '|' + Math.floor(it[2] / tile); by.get(k)?.push(it) ?? by.set(k, [it]); }
      for (const list of by.values()) {
        let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const [x, y, z, sx, sy, sz] of list) { const e = Math.max(sx, sz); lo = [Math.min(lo[0], x - e), Math.min(lo[1], y - 1), Math.min(lo[2], z - e)]; hi = [Math.max(hi[0], x + e), Math.max(hi[1], y + sy * 1.5 + 1), Math.max(hi[2], z + e)]; }
        const part = new T.BufferGeometry(); part.index = geo.index; Object.assign(part.attributes, geo.attributes); geo.groups.forEach(gr => part.addGroup(gr.start, gr.count, gr.materialIndex));
        part.boundingSphere = new T.Sphere(new T.Vector3(...lo.map((v, i) => (v + hi[i]) / 2 * U)), Math.hypot(...lo.map((v, i) => hi[i] - v)) / 2 * U);
        inst(part, material, list).frustumCulled = true;
      }
      return null;
    }
    const n = Math.max(1, items.length), m = new T.InstancedMesh(geo, material, n);
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3); m.count = items.length;
    items.forEach(([x, y, z, sx, sy, sz, ry, col], i) => { q.setFromAxisAngle(Y, ry); m4.compose(p.set(x * U, y * U, z * U), q, s.set(sx * U, sy * U, sz * U)); m.setMatrixAt(i, m4); m.setColorAt(i, tint(col)); });
    m.frustumCulled = false; g.add(m); return m;
  }
  // Buildings: a mixed house is a concrete ground storey with a light storey on top, set in a little. On a slope
  // the ground storey goes on down to the ground (foot metres below the base); a building drawn in detail gets a foundation.
  function buildings(B, extra = [], tile = 0) {
    const bodies = [...extra], roofs = [], caps = [];
    for (const b of B) {
      const y = b.base || 0, r = b.rot || 0, col = b.col ?? (b.kind === 'dense' && b.tone < .55 ? pickTone(PAL.bare, b.tone * 1.8) : pickTone(PAL.paint, b.tone));
      const f0 = b.foot || 0;
      if (b.detail) { if (f0) bodies.push([b.x, y - f0, b.z, b.w, f0 + .02, b.d, r, 0x77736a]); continue; }
      if (b.wall === 'none') for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) { const [px, pz] = toWorld(b, dx * (b.w / 2 - .3), dz * (b.d / 2 - .3)); bodies.push([px, y - f0, pz, .4, b.H + f0, .4, r, 0x9a958c]); }
      else if (b.upper !== b.wall && b.floors > 1) bodies.push([b.x, y - f0, b.z, b.w, b.storey + f0, b.d, r, col], [b.x, y + b.storey, b.z, b.w - .2, b.H - b.storey, b.d - .2, r, pickTone(PAL.light, b.tone * 7 % 1)]);
      else bodies.push([b.x, y - f0, b.z, b.w, b.H + f0, b.d, r, col]);
      if (b.floors > 2 && b.kind !== 'house' && b.kind !== 'shop') for (let f = 1; f < b.floors; f++) bodies.push([b.x, y + f * b.storey - .12, b.z, b.w + .16, .24, b.d + .16, r, 0x8d877c]);
      if (b.roof === 'slab') caps.push([b.x, y + b.H, b.z, b.w + .2, .35, b.d + .2, r, b.rc ?? 0x77746c]);
      else { const along = b.w > b.d; roofs.push([b.x, y + b.H, b.z, (along ? b.d : b.w) + .6, 1.4, (along ? b.w : b.d) + .6, r + (along ? Math.PI / 2 : 0), b.rc ?? pickTone(PAL.gi, b.tone * 13 % 1)]); }
    }
    inst(unitBox, mat(0xffffff, { roughness: .92, metalness: 0 }), bodies, tile);
    inst(unitBox, mat(0xffffff, { roughness: .95, metalness: 0 }), caps, tile);
    inst(prism, mat(0xffffff, { roughness: .6, metalness: .35 }), roofs, tile);
  }
  // Trees: canopies, trunks; coconut palms have a small crown on a tall trunk. lo and hi are above the tree's own base.
  function trees(TREES) {
    inst(new T.IcosahedronGeometry(1, 1), mat(0xffffff, { roughness: 1, metalness: 0, flatShading: true }), TREES.map(t => [t.x, (t.base || 0) + (t.lo + t.hi) / 2, t.z, t.r, (t.hi - t.lo) / 2, t.r, t.tone * 6, t.kind === 'palm' ? 0x3f6b2a : pickTone(PAL.leaf, t.tone)]));
    inst(unitCyl, mat(0x6b5a45, { roughness: 1, metalness: 0 }), TREES.map(t => [t.x, t.base || 0, t.z, t.kind === 'palm' ? .17 : t.kind === 'acacia' ? .35 : .22, t.lo + (t.hi - t.lo) * (t.kind === 'palm' ? .4 : .3), t.kind === 'palm' ? .17 : .3, 0, 0x6b5a45]));
  }
  // Many trees (a real canopy), in squares of tile metres: far off a tree is an eight-sided crown; within near metres of the
  // camera its square shows rounder crowns and trunks. Returns the function that picks, given the camera's position.
  function forest(TREES, tile, near) {
    const far8 = new T.OctahedronGeometry(1, 0), round = new T.IcosahedronGeometry(1, 1), leaf = mat(0xffffff, { roughness: 1, metalness: 0, flatShading: true }), bark = mat(0xffffff, { roughness: 1, metalness: 0 }), by = new Map(), parts = [];
    for (const t of TREES) { const k = Math.floor(t.x / tile) + '|' + Math.floor(t.z / tile), l = by.get(k); if (l) l.push(t); else by.set(k, [t]); }
    const mesh = (geo, material, n, sphere) => { const g2 = new T.BufferGeometry(); g2.index = geo.index; Object.assign(g2.attributes, geo.attributes); g2.boundingSphere = sphere; const m = new T.InstancedMesh(g2, material, n); m.frustumCulled = true; g.add(m); return m; };
    for (const list of by.values()) {
      const n = list.length, box = new T.Box3(), colors = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3), woods = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      for (const t of list) { box.expandByPoint(p.set((t.x - t.r) * U, t.base * U, (t.z - t.r) * U)); box.expandByPoint(p.set((t.x + t.r) * U, (t.base + t.hi) * U, (t.z + t.r) * U)); }
      const sphere = box.getBoundingSphere(new T.Sphere()), a = mesh(far8, leaf, n, sphere), b = mesh(round, leaf, n, sphere), trunk = mesh(unitCyl, bark, n, sphere);
      list.forEach((t, i) => {
        q.setFromAxisAngle(Y, t.tone * 6); a.setMatrixAt(i, m4.compose(p.set(t.x * U, (t.base + (t.lo + t.hi) / 2) * U, t.z * U), q, s.set(t.r * U, (t.hi - t.lo) / 2 * U, t.r * U))); tint(pickTone(PAL.leaf, t.tone)).toArray(colors.array, i * 3);
        trunk.setMatrixAt(i, m4.compose(p.set(t.x * U, (t.base - .3) * U, t.z * U), q, s.set(.03 * t.hi * U, (t.lo + .3 + (t.hi - t.lo) * .3) * U, .03 * t.hi * U))); tint(0x6b5a45).toArray(woods.array, i * 3);
      });
      a.instanceColor = b.instanceColor = colors; b.instanceMatrix = a.instanceMatrix; trunk.instanceColor = woods; b.visible = trunk.visible = false;
      parts.push({ a, b, trunk, sphere });
    }
    return eye => { for (const { a, b, trunk, sphere } of parts) { const on = eye.distanceTo(sphere.center) - sphere.radius < near * U; if (b.visible !== on) { b.visible = trunk.visible = on; a.visible = !on; } } };
  }
  // The ground itself: one smooth mesh, tinted by its height through the colours in ramp (lowest first), so the relief shows
  // from above.
  function land(G, ramp) {
    let lo = Infinity, hi = -Infinity; for (const v of G.h) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const cols = ramp.map(x => tint(x).clone()), mix = new T.Color(), pos = [], col = [], idx = [];
    const spot = (x, y, z) => { pos.push(x * U, y * U, z * U); const t = Math.max(0, (y - lo) / (hi - lo || 1)) * (cols.length - 1), m = Math.min(cols.length - 2, Math.floor(t)); mix.copy(cols[m]).lerp(cols[m + 1], t - m); col.push(mix.r, mix.g, mix.b); return pos.length / 3 - 1; };
    const square = (a, b, c, d) => idx.push(a, c, b, b, c, d);
    for (let j = 0; j < G.nz; j++) for (let i = 0; i < G.nx; i++) spot(G.x0 + i * G.step, G.h[j * G.nx + i], G.z0 + j * G.step);
    const F = G.F, M = F + 1, W = (G.nx - 1) * F + 1, made = new Map(); // the fine cells' spots, shared between neighbours
    for (let j = 0; j < G.nz - 1; j++) for (let i = 0; i < G.nx - 1; i++) {
      const a = j * G.nx + i, n = G.of ? G.of[a] : 0; if (!n) { square(a, a + 1, a + G.nx, a + G.nx + 1); continue; }
      const id = []; for (let q = 0; q < M; q++) for (let p = 0; p < M; p++) { const f = (j * F + q) * W + i * F + p; if (!made.has(f)) made.set(f, spot(G.x0 + (i + p / F) * G.step, G.block[(n - 1) * M * M + q * M + p], G.z0 + (j + q / F) * G.step)); id.push(made.get(f)); }
      for (let q = 0; q < F; q++) for (let p = 0; p < F; p++) { const o = q * M + p; square(id[o], id[o + 1], id[o + M], id[o + M + 1]); }
    }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3)); geo.setIndex(new T.BufferAttribute(Uint32Array.from(idx), 1)); geo.computeVertexNormals();
    const m = new T.Mesh(geo, flat(5, { vertexColors: true })); m.frustumCulled = false; m.renderOrder = 2; g.add(m); return m; // drawn after what stands on it: less to shade
  }
  // The ground inside a polygon only (Barangay 175's boundary), so nothing is drawn beyond it: the polygon cut into triangles,
  // each laid on the ground's own triangles and the creeks' fine cells by G.drape, coloured by height as land() colours it, with
  // normals from the slope over half a cell either way (as smooth as land()'s shared normals).
  function landIn(G, ramp, poly) {
    let lo = Infinity, hi = -Infinity; for (const v of G.h) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const cols = ramp.map(x => tint(x).clone()), mix = new T.Color(), pos = [], nor = [];
    const P = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > .01; }); // no repeated points
    for (const t of T.ShapeUtils.triangulateShape(P.map(([x, z]) => new T.Vector2(x, z)), [])) G.drape(t.map(i => P[i]), pos, nor);
    const n = pos.length / 3, xyz = new Float32Array(n * 3), nrm = new Float32Array(n * 3), col = new Float32Array(n * 3), e = G.step / 2;
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], gx = (G.at(x + e, z) - G.at(x - e, z)) / (2 * e), gz = (G.at(x, z + e) - G.at(x, z - e)) / (2 * e), L = Math.hypot(gx, 1, gz);
      xyz[i * 3] = x * U; xyz[i * 3 + 1] = y * U; xyz[i * 3 + 2] = z * U; nrm[i * 3] = -gx / L; nrm[i * 3 + 1] = 1 / L; nrm[i * 3 + 2] = -gz / L;
      const t = Math.max(0, (y - lo) / (hi - lo || 1)) * (cols.length - 1), m = Math.min(cols.length - 2, Math.floor(t)); mix.copy(cols[m]).lerp(cols[m + 1], t - m); col[i * 3] = mix.r; col[i * 3 + 1] = mix.g; col[i * 3 + 2] = mix.b;
    }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(xyz, 3)); geo.setAttribute('normal', new T.BufferAttribute(nrm, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
    const m = new T.Mesh(geo, flat(5, { vertexColors: true })); m.frustumCulled = false; m.renderOrder = 2; g.add(m); return m;
  }
  // A wall of earth along a polygon (Barangay 175's boundary), from the ground (its creeks' cut included) down to 8 m below the
  // lowest ground of the map, so the map's edge reads as a clean, solid side instead of a thin sheet. Its top follows the
  // ground every 2 m or closer; both faces are drawn, so the polygon's turn does not matter.
  function skirt(G, poly, colour) {
    let lo = Infinity; for (const v of G.h) if (v < lo) lo = v; const base = lo - 8, pos = [], nor = [];
    for (let i = 0; i < poly.length; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length], L = Math.hypot(bx - ax, bz - az); if (L < .01) continue;
      const n = Math.ceil(L / 2), nx = (bz - az) / L, nz = -(bx - ax) / L;
      for (let k = 0; k < n; k++) {
        const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n, y0 = G.at(x0, z0), y1 = G.at(x1, z1);
        pos.push(x0, y0, z0, x0, base, z0, x1, y1, z1, x1, y1, z1, x0, base, z0, x1, base, z1); for (let m = 0; m < 6; m++) nor.push(nx, 0, nz);
      }
    }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(Float32Array.from(pos, v => v * U), 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    const m = new T.Mesh(geo, flat(6, { side: T.DoubleSide })); m.material.color.copy(tint(colour)); m.frustumCulled = false; m.renderOrder = 2; g.add(m); return m;
  }
  // Flat things laid on the ground: {kind or col, layer, poly} (any simple polygon), {…, pts, w} (a road along pts, w wide; over:
  // on the ground before the creeks' cut; lift: metres over it).
  // within: a region (region(poly)) that the flat things are cut to (Barangay 175's boundary).
  function onGround(G, items, colors = PAL.ground, within = null) {
    const layers = {};
    for (const it of items) {
      const L0 = layers[it.layer] ||= { pos: [], nor: [], col: [] }, L = within ? { pos: [], nor: [] } : L0, n0 = L.pos.length;
      if (it.poly) { const v = it.poly.map(([x, z]) => new T.Vector2(x, z)); for (const t of T.ShapeUtils.triangulateShape(v, [])) G.drape(t.map(i => it.poly[i]), L.pos, L.nor, it.lift || 0, it.over); }
      else {
        const P = it.pts, h = it.w / 2;
        for (let i = 1; i < P.length; i++) {
          const [ax, az] = P[i - 1], [bx, bz] = P[i], D = Math.hypot(bx - ax, bz - az); if (D < .05) continue;
          const ux = (bx - ax) / D, uz = (bz - az) / D, N = Math.ceil(D / 45);
          for (let k = 0; k < N; k++) { const s0 = D * k / N, s1 = D * (k + 1) / N; G.drape([[ax + ux * s0 - uz * h, az + uz * s0 + ux * h], [ax + ux * s1 - uz * h, az + uz * s1 + ux * h], [ax + ux * s1 + uz * h, az + uz * s1 - ux * h], [ax + ux * s0 + uz * h, az + uz * s0 - ux * h]], L.pos, L.nor, it.lift || 0, it.over); }
        }
        if (it.w >= 4) for (const [x, z] of P) G.drape([0, 1, 2, 3, 4, 5, 6, 7].map(k => [x + h * Math.cos(k * Math.PI / 4), z + h * Math.sin(k * Math.PI / 4)]), L.pos, L.nor, 0, it.over); // round corners and ends
      }
      if (within) { const [p, q] = cutTris(L.pos, L.nor, within); for (const v of p) L0.pos.push(v); for (const v of q) L0.nor.push(v); }
      tint(it.col ?? colors[it.kind]); for (let n = (L0.pos.length - (within ? L0.col.length : n0)) / 3; n > 0; n--) L0.col.push(c.r, c.g, c.b);
    }
    for (const [layer, L] of Object.entries(layers)) {
      const geo = new T.BufferGeometry(), pos = new Float32Array(L.pos.length); for (let i = 0; i < pos.length; i++) pos[i] = L.pos[i] * U;
      geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(L.nor, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(L.col, 3));
      const m = new T.Mesh(geo, flat(Number(layer), { vertexColors: true })); m.frustumCulled = false; m.renderOrder = 1; g.add(m);
    }
  }
  // Creeks' water: level from bank to bank, depth m over the bed at the middle line (estimated); what lies under a bank is hidden.
  function water(G, lines, depth, within = null) {
    let pos = [];
    for (const { pts, w } of lines) {
      const P = []; pts.forEach(([x, z], i) => { if (i) { const [a, b] = pts[i - 1], n = Math.max(1, Math.ceil(Math.hypot(x - a, z - b) / 2.5)); for (let k = 1; k < n; k++) P.push([a + (x - a) * k / n, b + (z - b) * k / n]); } P.push([x, z]); });
      const E = P.map(([x, z], i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, h = w / 2 + .3, y = G.at(x, z) + depth, p = -(b[1] - a[1]) / L * h, q = (b[0] - a[0]) / L * h; return [[x + p, y, z + q], [x - p, y, z - q]]; });
      for (let i = 1; i < E.length; i++) { const [a, b] = E[i - 1], [c, d] = E[i]; pos.push(...a, ...c, ...b, ...b, ...c, ...d); }
    }
    if (within) pos = cutTris(pos, new Array(pos.length).fill(0), within)[0]; // Barangay 175: the water inside the boundary only
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos.map(v => v * U), 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(pos.map((v, i) => i % 3 === 1 ? 1 : 0), 3));
    const m = new T.Mesh(geo, flat(3, { side: T.DoubleSide })); m.material.color.copy(tint(PAL.ground.water)); m.frustumCulled = false; m.renderOrder = 1; g.add(m);
  }
  // Streets at a creek: a deck .5 m thick (estimated) where one crosses the bed, a wall down to the ground where only its edge
  // stands over the bank.
  // within: a region; a deck piece with a corner outside it is left out (Barangay 175: nothing hangs past the edge).
  function bridges(G, roads, within = null) {
    const decks = [];
    for (const { pts, w } of roads) for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], D = Math.hypot(bx - ax, bz - az); if (D < .05) continue;
      if (!G.cutIn(Math.min(ax, bx) - w, Math.max(ax, bx) + w, Math.min(az, bz) - w, Math.max(az, bz) + w)) continue;
      const ux = (bx - ax) / D, uz = (bz - az) / D, N = Math.ceil(D / 1.5), L = D / N, below = (x, z) => G.bank(x, z) - G.at(x, z);
      for (let k = 0; k < N; k++) {
        const x = ax + ux * (k + .5) * L, z = az + uz * (k + .5) * L; let hang = 0, over = 0;
        for (const a of [-.5, 0, .5]) for (const b of [-1, -.5, 0, .5, 1]) { const d = below(x + ux * a * L - uz * b * w / 2, z + uz * a * L + ux * b * w / 2); hang = Math.max(hang, d); if (!b) over = Math.max(over, d); }
        if (hang > .05 && (!within || [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => within.inside(x + ux * a * L / 2 - uz * b * w / 2, z + uz * a * L / 2 + ux * b * w / 2)))) { const e = over > .3 ? .5 : hang + .2, y = Math.min(G.bank(x, z), G.bank(x + ux * L / 2, z + uz * L / 2), G.bank(x - ux * L / 2, z - uz * L / 2)); decks.push([x, y - .05 - e, z, L + .1, e, w, Math.atan2(-uz, ux), 0x77736a]); }
      }
    }
    inst(unitBox, flat(4), decks);
  }
  return { inst, buildings, trees, forest, land, landIn, skirt, onGround, water, bridges, unitBox, unitCyl, plane, prism };
}

/* ---------- what a radio path crosses ----------
   The straight line from a to b ([x, y, z] metres) against the same lists that draw the map. Per building: the walls where
   it enters or leaves the footprint below the eaves (ground storey: wall, above: upper), the floor slabs and the roof it
   passes over the footprint, and the inner partitions. Buildings that hold an end of the path (the node's house, the hall)
   are "own"; the others are "other", and their roof edges (plus the perimeter walls) are the knife edges for diffraction
   over the roofs: ITU-R P.526 J(v), three edges by Deygout's method. Tree canopy: metres of the path inside each ellipsoid.
   On a map with ground heights, a hilltop that rises more than HILL metres above the line between the ground at the two ends
   is an edge too (hill: the loss over the hilltops alone; blocked: the line runs into the ground, so it cannot pass through).
   There the crowns overlap, so metres inside two crowns count once, and over gives the diffraction over the roofs, hilltops
   and treetops together (a signal goes through the leaves or over them).
   A turned building is tested in its own directions. Buildings and trees are looked up on a 50 m grid, and those farther from
   the line than their own reach are left out first. obstacles() keeps its answer per pair of end points; its .trace does not
   (for the heatmap), and .holds gives the building a spot stands in. radio.js turns the counts into dB. */
const LAMBDA = 299.792458 / 915, HILL = 1, CELL = 50;
const J = v => v <= -.78 ? 0 : 6.9 + 20 * Math.log10(Math.sqrt((v - .1) ** 2 + 1) + v - .1);
function deygout(edges, D, ha, hb) {
  // the edge with the largest v between two points (d, h) along the path
  const main = (dl, hl, dr, hr) => { let best = null; for (const [d, h] of edges) { if (d <= dl + .5 || d >= dr - .5) continue; const d1 = d - dl, d2 = dr - d, v = (h - (hl + (hr - hl) * d1 / (dr - dl))) * Math.sqrt(2 * (dr - dl) / (LAMBDA * d1 * d2)); if (!best || v > best.v) best = { d, h, v }; } return best; };
  const m = main(0, ha, D, hb); if (!m || m.v <= -.78) return { loss: 0, n: 0 };
  const sides = [main(0, ha, m.d, m.h), main(m.d, m.h, D, hb)].filter(e => e && e.v > -.78);
  return { loss: J(m.v) + sides.reduce((s, e) => s + J(e.v), 0), n: 1 + sides.length };
}
function obstacles({ buildings: B, fences: FENCES = [], trees: TREES = [], ground = null }) {
  const CACHE = new Map(); let grid = null, treeGrid = null;
  const key2 = (i, j) => i * 4096 + j;
  function index(list, box, reach) {
    const out = new Map(), N = list.length; Object.assign(out, { seen: new Uint32Array(N), turn: 0, x: new Float64Array(N), z: new Float64Array(N), r: new Float64Array(N) });
    list.forEach((k, n) => { out.x[n] = k.x; out.z[n] = k.z; out.r[n] = reach(k) + .05; const [x0, x1, z0, z1] = box(k); for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) { const q = key2(i, j), l = out.get(q); if (l) l.push(n); else out.set(q, [n]); } });
    return out;
  }
  // The buildings or trees in the cells the line crosses and within their own reach of it, in list order.
  function near(list, grid, a, b) {
    const ids = [], dx = b[0] - a[0], dz = b[2] - a[2], D = Math.hypot(dx, dz), { seen, x: gx, z: gz, r: gr } = grid, turn = ++grid.turn, all = D < 1, i0 = Math.floor(Math.min(a[0], b[0]) / CELL), i1 = Math.floor(Math.max(a[0], b[0]) / CELL);
    for (let i = i0; i <= i1; i++) {
      let t0 = 0, t1 = 1; // the part of the line over this column of cells
      if (Math.abs(dx) > 1e-9) { let u = (i * CELL - a[0]) / dx, v = ((i + 1) * CELL - a[0]) / dx; if (u > v) [u, v] = [v, u]; t0 = Math.max(0, u - 1e-9); t1 = Math.min(1, v + 1e-9); }
      const p = a[2] + t0 * dz, q = a[2] + t1 * dz;
      for (let j = Math.floor(Math.min(p, q) / CELL); j <= Math.floor(Math.max(p, q) / CELL); j++) {
        const cell = grid.get(key2(i, j)); if (!cell) continue;
        for (const n of cell) if (seen[n] !== turn) { seen[n] = turn; if (all || Math.abs((gx[n] - a[0]) * dz - (gz[n] - a[2]) * dx) <= gr[n] * D) ids.push(n); }
      }
    }
    return ids.sort((x, y) => x - y).map(n => list[n]);
  }
  const houses = () => grid ||= index(B, k => [k.x0, k.x1, k.z0, k.z1], k => Math.hypot(k.w, k.d) / 2);
  function trace(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], D = Math.max(Math.hypot(dx, dz), 1e-6), L = Math.hypot(dx, dy, dz);
    const zero = () => ({ chb: 0, light: 0, part: 0, slab: 0, gi: 0, fence: 0 }), own = zero(), other = zero(), edges = [];
    const xa = Math.min(a[0], b[0]), xb = Math.max(a[0], b[0]), za = Math.min(a[2], b[2]), zb = Math.max(a[2], b[2]);
    houses(); treeGrid ||= index(TREES, t => [t.x - t.r, t.x + t.r, t.z - t.r, t.z + t.r], t => t.r);
    for (const k of near(B, grid, a, b)) {
      if (k.x1 < xa || k.x0 > xb || k.z1 < za || k.z0 > zb) continue;
      // the line in the building's own directions: start (ox, oz), step (ex, ez), footprint bx0…bz1, middle (mx, mz)
      let ox = a[0], oz = a[2], ex = dx, ez = dz, bx0 = k.x0, bx1 = k.x1, bz0 = k.z0, bz1 = k.z1, mx = k.x, mz = k.z;
      if (k.rot) {
        const c = Math.cos(k.rot), s = Math.sin(k.rot), X = a[0] - k.x, Z = a[2] - k.z;
        ox = X * c - Z * s; oz = X * s + Z * c; ex = dx * c - dz * s; ez = dx * s + dz * c; bx0 = -k.w / 2; bx1 = k.w / 2; bz0 = -k.d / 2; bz1 = k.d / 2; mx = mz = 0;
      }
      const y0 = a[1] - (k.base || 0);
      let t0 = 0, t1 = 1; // where the line is over the footprint, 0 at a and 1 at b
      for (const [p, d, lo, hi] of [[ox, ex, bx0, bx1], [oz, ez, bz0, bz1]]) {
        if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) t1 = -1; continue; }
        let u = (lo - p) / d, v = (hi - p) / d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v);
      }
      if (t0 >= t1) continue;
      const inside = (px, py, pz) => px > bx0 && px < bx1 && pz > bz0 && pz < bz1 && py > 0 && py < k.H;
      const isOwn = inside(ox, y0, oz) || inside(k.rot ? ox + ex : b[0], b[1] - (k.base || 0), k.rot ? oz + ez : b[2]), c = isOwn ? own : other;
      for (const t of [t0, t1]) { if (t <= 0 || t >= 1 || k.wall === 'none') continue; const y = y0 + t * dy; if (y > 0 && y < k.H) c[y < k.storey ? k.wall : k.upper]++; }
      if (Math.abs(dy) > 1e-9) for (let f = 1; f <= k.floors; f++) { const t = (f * k.storey - y0) / dy; if (t > t0 && t < t1 && t > 0 && t < 1) c[f === k.floors && k.roof === 'gi' ? 'gi' : 'slab']++; }
      for (const [ax, at, from, to, fl] of k.inner || []) {
        const X = ax === 'x', d = X ? ex : ez; if (Math.abs(d) < 1e-9) continue;
        const t = ((X ? mx : mz) + at - (X ? ox : oz)) / d; if (t <= 0 || t >= 1) continue;
        const q = X ? oz + t * ez : ox + t * ex, q0 = X ? mz : mx, y = y0 + t * dy;
        if (q > q0 + from && q < q0 + to && y > 0 && y < (fl || k.floors) * k.storey) c.part++;
      }
      if (!isOwn) for (const t of [t0, t1]) if (t > 0 && t < 1) edges.push([t * D, k.top + (k.base || 0)]);
    }
    for (const [x0, z0, x1, z1, h] of FENCES) {
      if (Math.max(x0, x1) < xa || Math.min(x0, x1) > xb || Math.max(z0, z1) < za || Math.min(z0, z1) > zb) continue;
      const X = x0 === x1, d = X ? dx : dz; if (Math.abs(d) < 1e-9) continue;
      const t = ((X ? x0 : z0) - (X ? a[0] : a[2])) / d, q = X ? a[2] + t * dz : a[0] + t * dx;
      if (t <= 0 || t >= 1 || q < Math.min(X ? z0 : x0, X ? z1 : x1) || q > Math.max(X ? z0 : x0, X ? z1 : x1)) continue;
      edges.push([t * D, h]); if (a[1] + t * dy < h) other.fence++;
    }
    let fol = 0; const leaves = [], crowns = [];
    for (const tr of near(TREES, treeGrid, a, b)) {
      if (tr.x + tr.r < xa || tr.x - tr.r > xb || tr.z + tr.r < za || tr.z - tr.r > zb) continue;
      if (ground) { // where the line passes over or under the middle of the crown: its top is an edge to go over
        const t = ((tr.x - a[0]) * dx + (tr.z - a[2]) * dz) / (D * D); if (t > 0 && t < 1 && Math.hypot(a[0] + t * dx - tr.x, a[2] + t * dz - tr.z) < tr.r * .7) crowns.push([t * D, tr.base + tr.hi]);
      }
      const ry = (tr.hi - tr.lo) / 2, ox = (a[0] - tr.x) / tr.r, oy = (a[1] - (tr.base || 0) - tr.lo - ry) / ry, oz = (a[2] - tr.z) / tr.r, ux = dx / tr.r, uy = dy / ry, uz = dz / tr.r;
      const qa = ux * ux + uy * uy + uz * uz, qb = 2 * (ox * ux + oy * uy + oz * uz), qc = ox * ox + oy * oy + oz * oz - 1, disc = qb * qb - 4 * qa * qc;
      if (disc <= 0) continue;
      const s = Math.sqrt(disc), u0 = Math.max(0, (-qb - s) / (2 * qa)), u1 = Math.min(1, (-qb + s) / (2 * qa)); if (u1 > u0) { fol += (u1 - u0) * L; leaves.push([u0, u1]); }
    }
    if (ground && leaves.length) { leaves.sort((x, y) => x[0] - y[0]); fol = 0; let [p, q] = leaves[0]; for (const [u, v] of leaves) { if (u > q) { fol += (q - p) * L; [p, q] = [u, v]; } else if (v > q) q = v; } fol += (q - p) * L; }
    const o = { own, other, diff: null, over: null, edges: 0, fol, D, L, hill: { loss: 0, n: 0 }, blocked: false };
    if (ground) { // hilltops: where the ground stands highest against the line of sight, every 10 m
      const n = Math.max(2, Math.ceil(D / 10)), ga = ground.at(a[0], a[2]), gb = ground.at(b[0], b[2]), g = [], cl = [], tops = [];
      for (let i = 0; i <= n; i++) { const t = i / n; g.push(ground.at(a[0] + t * dx, a[2] + t * dz)); cl.push(g[i] - (a[1] + t * dy)); }
      for (let i = 1; i < n; i++) { if (cl[i] > 0) o.blocked = true; if (g[i] > ga + (gb - ga) * i / n + HILL && cl[i] >= cl[i - 1] && cl[i] >= cl[i + 1]) tops.push([i / n * D, g[i]]); }
      // A line that runs into the ground with no hilltop that qualifies: the ground highest against the line is the edge.
      if (o.blocked && !tops.length) { let m = 1; for (let i = 2; i < n; i++) if (cl[i] > cl[m]) m = i; tops.push([m / n * D, g[m]]); }
      o.hill = deygout(tops, D, a[1], b[1]); edges.push(...tops);
    }
    o.diff = deygout(edges, D, a[1], b[1]); o.edges = edges.length; if (crowns.length) o.over = deygout([...edges, ...crowns], D, a[1], b[1]);
    return o;
  }
  function holds(x, z) {
    for (const n of houses().get(key2(Math.floor(x / CELL), Math.floor(z / CELL))) || []) { const k = B[n], c = Math.cos(k.rot || 0), s = Math.sin(k.rot || 0), X = x - k.x, Z = z - k.z; if (Math.abs(X * c - Z * s) < k.w / 2 && Math.abs(X * s + Z * c) < k.d / 2) return k; }
    return null;
  }
  // A path is the same both ways (what it crosses and loses does not depend on the direction), so a→b and b→a share one trace.
  const cached = (a, b) => {
    const ka = a.map(v => Math.round(v * 100)).join(), kb = b.map(v => Math.round(v * 100)).join(), key = ka < kb ? ka + ',' + kb : kb + ',' + ka, hit = CACHE.get(key); if (hit) return hit;
    const o = trace(a, b); if (CACHE.size > 5000) CACHE.clear(); CACHE.set(key, o); return o;
  };
  // A spot h metres up: above the floor of the house it is in, else above the ground.
  const point = (x, z, h) => { const k = holds(x, z); return [x, (k ? k.base || 0 : ground ? ground.at(x, z) : 0) + h, z]; };
  return Object.assign(cached, { trace, holds, point });
}
/* ---------- a polygon's inside (Barangay 175's boundary) ----------
   inside(poly) gives a test (x, z) → true inside the polygon (even-odd rule); its edges are filed in rows of ROW_M metres, so a
   test reads only the edges near it. clipLine(pts, poly, inside) cuts a line ([x, z] …) where it crosses the polygon's edges and
   gives the pieces inside, each as its own line. */
// region(poly): the polygon's inside test and its triangles (for cutTris). cutTris(pos, nor, R): the triangles in pos / nor
// (x, y, z per corner, metres; three corners each) cut to the polygon: those with every corner inside stay as they are, the
// others are clipped by each of the polygon's triangles that they overlap, each piece on the plane of its triangle.
function region(poly) {
  const P = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]) > .01; });
  // the triangles are worked out when first used (in a scene build): heat-worker.js loads the map with no Three.js
  let tris = null; const cut = () => tris ||= T.ShapeUtils.triangulateShape(P.map(([x, z]) => new T.Vector2(x, z)), []).map(t => {
    let [A, B, C] = t.map(i => P[i]); if ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) < 0) [B, C] = [C, B];
    return { v: [A, B, C], x0: Math.min(A[0], B[0], C[0]), x1: Math.max(A[0], B[0], C[0]), z0: Math.min(A[1], B[1], C[1]), z1: Math.max(A[1], B[1], C[1]) };
  });
  return { inside: inside(poly), get tris() { return cut(); } };
}
function cutTris(pos, nor, R) {
  const op = [], on = [];
  for (let i = 0; i < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]], b = [pos[i + 3], pos[i + 4], pos[i + 5]], c = [pos[i + 6], pos[i + 7], pos[i + 8]], n = nor.slice(i, i + 3);
    if (R.inside(a[0], a[2]) && R.inside(b[0], b[2]) && R.inside(c[0], c[2])) { op.push(...a, ...b, ...c); on.push(...n, ...n, ...n); continue; }
    // the triangle's plane: y = y0 + gx (x - a.x) + gz (z - a.z)
    const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]); if (Math.abs(d) < 1e-9) continue;
    const gx = ((b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2])) / d, gz = ((c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0])) / d;
    const ccw = d > 0, x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[2], b[2], c[2]), z1 = Math.max(a[2], b[2], c[2]);
    for (const q of R.tris) {
      if (q.x1 < x0 || q.x0 > x1 || q.z1 < z0 || q.z0 > z1) continue;
      let poly2 = [[a[0], a[2]], [b[0], b[2]], [c[0], c[2]]];
      for (let k = 0; k < 3 && poly2.length > 2; k++) {
        const [ex, ez] = q.v[k], [fx, fz] = q.v[(k + 1) % 3], side = p => (fx - ex) * (p[1] - ez) - (fz - ez) * (p[0] - ex), out = [];
        for (let m = 0; m < poly2.length; m++) { const A = poly2[m], B = poly2[(m + 1) % poly2.length], sa = side(A), sb = side(B); if (sa >= 0) out.push(A); if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } }
        poly2 = out;
      }
      if (poly2.length < 3) continue;
      const y = p => a[1] + gx * (p[0] - a[0]) + gz * (p[1] - a[2]);
      for (let m = 2; m < poly2.length; m++) {
        let [A, B, C] = [poly2[0], poly2[m - 1], poly2[m]]; if (Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])) < 1e-9) continue;
        if (!ccw) [B, C] = [C, B]; // same turn as the triangle it came from
        for (const p of [A, B, C]) { op.push(p[0], y(p), p[1]); on.push(...n); }
      }
    }
  }
  return [op, on];
}
const ROW_M = 50;
function inside(poly) {
  const rows = new Map();
  poly.forEach(([ax, az], i) => { const [bx, bz] = poly[(i + 1) % poly.length], e = [ax, az, bx, bz]; for (let k = Math.floor(Math.min(az, bz) / ROW_M); k <= Math.floor(Math.max(az, bz) / ROW_M); k++) { const l = rows.get(k); if (l) l.push(e); else rows.set(k, [e]); } });
  return (x, z) => { let on = false; for (const [ax, az, bx, bz] of rows.get(Math.floor(z / ROW_M)) || []) if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) on = !on; return on; };
}
function clipLine(pts, poly, isIn) {
  const out = []; let cur = null;
  const keep = (a, b) => { if (!cur) { cur = [a]; out.push(cur); } cur.push(b); };
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, ts = [0, 1];
    for (let k = 0; k < poly.length; k++) {
      const [cx, cz] = poly[k], [ex, ez] = poly[(k + 1) % poly.length], fx = ex - cx, fz = ez - cz, den = dx * fz - dz * fx; if (Math.abs(den) < 1e-12) continue;
      const t = ((cx - ax) * fz - (cz - az) * fx) / den, u = ((cx - ax) * dz - (cz - az) * dx) / den; if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
    }
    ts.sort((p, q) => p - q);
    for (let j = 1; j < ts.length; j++) {
      const t0 = ts[j - 1], t1 = ts[j], m = (t0 + t1) / 2; if (t1 - t0 < 1e-9) continue;
      if (isIn(ax + dx * m, az + dz * m)) keep([ax + dx * t0, az + dz * t0], [ax + dx * t1, az + dz * t1]); else cur = null;
    }
  }
  return out.filter(l => l.length > 1);
}
window.MapKit = { rng, turned, toWorld, finish, terrain, drawer, obstacles, flat, PAL, pickTone, inside, clipLine, region, cutTris };

/* ---------- the maps and the chosen one ---------- */
const makers = {}, labels = {}; let made = null;
const SAVE = 'kalasag-site-map';
window.SiteMaps = {
  add(id, label, make) { makers[id] = make; labels[id] = label; },
  get list() { return Object.entries(labels); },
  get chosen() {
    let k = new URLSearchParams(location.search).get('map'); if (!makers[k]) try { k = localStorage.getItem(SAVE); } catch { /* storage blocked */ }
    return makers[k] ? k : makers.brgy175 ? 'brgy175' : Object.keys(makers)[0];
  },
  current() { return made ||= Object.assign(makers[this.chosen](), { id: this.chosen }); },
  // Changing the map reloads the page on the same route (the scene is built once per load).
  choose(id) {
    if (!makers[id] || id === this.chosen) return;
    let kept = false; try { localStorage.setItem(SAVE, id); kept = true; } catch { /* storage blocked: the link carries the choice */ }
    const u = new URL(location.href); if (kept) u.searchParams.delete('map'); else u.searchParams.set('map', id);
    history.replaceState(null, '', u); location.reload();
  },
};
})();
