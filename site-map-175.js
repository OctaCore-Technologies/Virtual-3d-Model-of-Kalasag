/* Barangay 175 (Camarin, North Caloocan) for the real-world simulation: the whole barangay and 150 m round it, with its ground
   heights, from data/brgy175-map.js (made by tools/brgy175/build_map.py from OpenStreetMap, Overture Maps, Copernicus
   GLO-30, the Meta / WRI canopy map, Google Open Buildings 2.5D for the houses the outlines miss and for storeys, and the NHA
   blocks traced from Esri World Imagery of April 2025). Outlines, roads, water and the boundary are real; storeys, wall and roof materials are estimates, and so is the
   ground to a few metres: not a survey. Metres from the Camia × Doña Aurora junction, the barangay hall's corner: x east,
   z south, y = 0 at the ground there. Drawing and radio: map-kit.js.
   Estimated houses (D.fill) are drawn for the look; setHouses('off' | 'show' | 'count') hides them, shows them, or also counts
   them in the radio.
   Node and tower spots below are proposals on real buildings, picked by their coordinates; none is agreed with its owner. */
window.SiteMaps.add('brgy175', 'Barangay 175', function () {
'use strict';
const K = window.MapKit, D = window.BRGY175, G = K.terrain({ ...D.ground, h: Float32Array.from(D.ground.h, v => v / 100) });
const pairs = (r, k = 10) => { const out = []; for (let i = 0; i < r.length; i += 2) out.push([r[i] / k, r[i + 1] / k]); return out; };
const gy = G.at, bank = G.bank, f0 = v => String(Math.round(v)).replace('-', '−');
const BOUNDARY = pairs(D.boundary), WATER = D.water.map(([kind, w, name, r]) => ({ kind, w, name, pts: pairs(r) }));
const ROADS = D.roads.map(([kind, w, name, r]) => ({ kind, w, name, pts: pairs(r), main: kind === 'secondary' || kind === 'tertiary', foot: ['footway', 'path', 'steps', 'pedestrian'].includes(kind) }));
// The scene draws only what stands inside the boundary (the ground, streets, creeks, buildings, trees, place names), so the
// map has the barangay's own shape. The radio still counts the buildings and trees round it, as the real ones are there.
const REGION = K.region(BOUNDARY), IN = REGION.inside, inB = b => IN(b.x, b.z), clip = pts => K.clipLine(pts, BOUNDARY, IN);
// For a clean edge: a building is drawn only when its whole outline is inside, a tree only when its crown is (none hangs over
// the edge of the ground).
const wholeIn = b => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => IN(...K.toWorld(b, i * b.w / 2, j * b.d / 2)));
const crownIn = t => IN(t.x, t.z) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => IN(t.x + i * t.r, t.z + j * t.r));
const xs = BOUNDARY.map(p => p[0]), zs = BOUNDARY.map(p => p[1]);
const BOUNDS = { x0: Math.min(...xs) - 150, x1: Math.max(...xs) + 150, z0: Math.min(...zs) - 150, z1: Math.max(...zs) + 150 };

/* ---------- buildings ---------- */
const rnd = K.rng(175), B = [], STOREY = 3;
// NHA Camarin Residences 3: each block's roof colour and the two corners with a flat stair head (A: north-west and south-east,
// B: north-east and south-west), from the imagery of 25 April 2025.
const NHA = new Map(D.nha.map(([i, col, stair]) => [i, { rc: parseInt(col, 16), stair }]));
for (let i = 0; i < D.b.length; i += 8) {
  const [x, z, w, d, rot, floors, kind, fl] = D.b.slice(i, i + 8);
  const b = { x: x / 10, z: z / 10, w: w / 10, d: d / 10, rot: rot * Math.PI / 180, floors, storey: STOREY, wall: 'chb', upper: fl & 1 ? 'light' : 'chb', roof: fl & 2 ? 'slab' : 'gi', kind: D.kinds[kind], tone: rnd(), est: !(fl & 8), traced: !!(fl & 16), high: !!(fl & 32), found: !!(fl & 64) };
  if (['court', 'church', 'big'].includes(b.kind) && b.est) { b.floors = 1; b.storey = b.kind === 'church' ? 7 : 6; } // one tall room
  if (b.kind === 'court') { b.wall = b.upper = 'none'; b.rc = 0x9aa3ab; }
  if (b.kind === 'nha') b.col = 0xc9c3b5;
  Object.assign(b, NHA.get(i / 8)); // roof colour and stair heads, for the NHA's blocks and its hall
  if (b.kind === 'school') b.col = 0xe8e2c8;
  B.push(b);
}
// A block's two stair heads: their middles and sizes, in map directions (the blocks stand square to the map).
const HEAD = { l: 4.4, a: 6.6, up: 1.1 }; // along the block, across it, height over the eaves (estimated from the image)
const heads = b => { const ew = b.w > b.d, w = ew ? HEAD.l : HEAD.a, d = ew ? HEAD.a : HEAD.l; return [1, -1].map(k => ({ x: b.x + k * (b.stair === 'A' ? -1 : 1) * (b.w - w) / 2, z: b.z - k * (b.d - d) / 2, w, d })); };
const nearest = (x, z) => B.reduce((a, b) => Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a);
// Turns a building so that its front (+z of its own) faces the direction (dx, dz); w and d follow.
function face(b, dx, dz) {
  const opts = [0, 1, 2, 3].map(k => ({ rot: b.rot + k * Math.PI / 2, w: k % 2 ? b.d : b.w, d: k % 2 ? b.w : b.d }));
  return Object.assign(b, opts.reduce((p, q) => Math.sin(q.rot) * dx + Math.cos(q.rot) * dz > Math.sin(p.rot) * dx + Math.cos(p.rot) * dz ? q : p));
}
function toRoad(b) { // the direction from a building to the nearest street
  let best = Infinity, dir = [0, 1];
  for (const r of ROADS) if (!r.foot) for (let i = 1; i < r.pts.length; i++) {
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], L = (bx - ax) ** 2 + (bz - az) ** 2 || 1, t = Math.max(0, Math.min(1, ((b.x - ax) * (bx - ax) + (b.z - az) * (bz - az)) / L)), p = ax + t * (bx - ax) - b.x, q = az + t * (bz - az) - b.z, m = Math.hypot(p, q);
    if (m < best) { best = m; dir = [p, q]; }
  }
  return dir;
}
function nodeHouse(key, x, z, o = {}) { const b = face(nearest(x, z), 0, 0); face(b, ...toRoad(b)); return Object.assign(b, { detail: 'house', node: key, inner: [['x', 0, -b.d / 2, b.d / 2 - 2, 1]] }, o); }
const hall = Object.assign(face(nearest(18.5, 27), 0, -1), { kind: 'hall', detail: 'hall', floors: 2, storey: STOREY, roof: 'slab', upper: 'chb' }); // its front is on Camia Street
// An NHA block with a node: its front to the south, its stairwell 3.5 m from the east end (the node is on the landing wall).
const nhaBlock = (x, z) => { const b = face(nearest(x, z), 0, 1); return Object.assign(b, { detail: 'block', inner: [['x', b.w / 2 - 3.5, -b.d / 2, b.d / 2]] }); };
const block = nhaBlock(-980, 287);
// The NHA is the main community, so it has five nodes: N in the south row's west and one more at each other corner of the
// estate and one in the middle, each on a block that runs east–west (not P1's block).
const NHA_NODES = [['N2', 'north row, west', -944.1, 134.4], ['N3', 'north row, east', -782.2, 134.6], ['N4', 'middle, east of the open lot', -865.8, 212.5], ['N5', 'south row, east', -782.2, 280.8]]
  .map(([key, area, x, z]) => ({ key, name: `NHA ${key}`, area: `NHA, ${area}`, group: 'NHA', block: nhaBlock(x, z), site: 1, sid: `NHA-CR3-${key}` }));
const houseA = nodeHouse('A', -686.2, -62, { rc: 0x3d5f8a }), houseB = nodeHouse('B', -873, 409.5, { rc: 0x8a3b2a }), houseC = nodeHouse('C', -1092.9, 148.4), houseO1 = nodeHouse('O1', -1766.8, -796.2), houseO2 = nodeHouse('O2', -523.7, 1154.5);
// Each building stands on its ground (before the creeks' cut): the middle of its corners (the highest for those drawn in detail,
// so no slope comes through the floor), with a foundation down to the lowest, or to the bed beside or under it.
// The estimated houses: one storey, a third of them of light walls.
const rnd2 = K.rng(2025), FILL = [];
for (let i = 0; i < D.fill.length; i += 6) { const [x, z, w, d, rot] = D.fill.slice(i, i + 5); FILL.push({ x: x / 10, z: z / 10, w: w / 10, d: d / 10, rot: rot * Math.PI / 180, floors: 1, storey: 2.8, wall: rnd2() < .33 ? 'light' : 'chb', roof: 'gi', kind: 'house', tone: rnd2(), est: true, fill: true }); }
for (const b of [...B, ...FILL]) {
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => bank(...K.toWorld(b, i * b.w / 2, j * b.d / 2))), lo = Math.min(...c), hi = Math.max(...c);
  b.base = b.detail ? hi + .05 : (lo + hi) / 2; b.foot = b.base - lo + .1; K.finish(b);
  if (G.cutIn(b.x0, b.x1, b.z0, b.z1)) for (let n = Math.ceil(b.w * 1.4), i = 0; i <= n; i++) for (let m = Math.ceil(b.d * 1.4), j = 0; j <= m; j++) b.foot = Math.max(b.foot, b.base - gy(...K.toWorld(b, (i / n - .5) * b.w, (j / m - .5) * b.d)) + .1);
}
// Trees: the real canopy of 3 m or more (heights from the canopy map); the crown's width and base are estimates from it.
const bytes = t => Uint8Array.from(atob(t), c => c.charCodeAt(0)), TP = new Uint16Array(bytes(D.trees.p).buffer), TH = bytes(D.trees.h);
const GROWN = Array.from(TH, (h5, i) => { const x = D.trees.x0 + TP[i * 2] / 10, z = D.trees.z0 + TP[i * 2 + 1] / 10, h = h5 / 5; return { x, z, r: Math.max(2.2, Math.min(5.5, 1.5 + .25 * h)), lo: .3 * h, hi: h, tone: rnd(), base: gy(x, z) }; });

// A crown over a roof starts above it. TREES: over the real houses; ALL_TREES: over the estimated ones too.
function over(houses, trees) {
  const by = new Map(), C = 25, k = (i, j) => i * 4096 + j;
  for (const b of houses) for (let i = Math.floor(b.x0 / C); i <= Math.floor(b.x1 / C); i++) for (let j = Math.floor(b.z0 / C); j <= Math.floor(b.z1 / C); j++) { const q = k(i, j), l = by.get(q); if (l) l.push(b); else by.set(q, [b]); }
  return trees.map(t => {
    let top = -Infinity; const r = t.r * .8;
    for (let i = Math.floor((t.x - r) / C); i <= Math.floor((t.x + r) / C); i++) for (let j = Math.floor((t.z - r) / C); j <= Math.floor((t.z + r) / C); j++) for (const b of by.get(k(i, j)) || []) {
      const y = b.base + b.top; if (y <= top || y <= t.base + t.lo) continue; const c = Math.cos(b.rot), s = Math.sin(b.rot), X = t.x - b.x, Z = t.z - b.z;
      if (Math.hypot(Math.max(0, Math.abs(X * c - Z * s) - b.w / 2), Math.max(0, Math.abs(X * s + Z * c) - b.d / 2)) < r) top = y;
    }
    const lo = Math.min(top + .2 - t.base, t.hi - 1); return lo > t.lo ? { ...t, lo } : t;
  });
}
const TREES = over(B, GROWN), ALL_TREES = over(FILL, TREES);

/* ---------- relay spots ---------- */
const roof = (b, dx = 0, dz = 0) => ({ at: K.toWorld(b, dx, dz), y: b.H, g: b.base, b });
// P1's mast stands on the flat stair head at the block's south-east corner: the roof itself is a pitched sheet roof. (A relay is
// drawn .35 m over its spot, the thickness of a slab roof; the stair head has none.)
const rP1 = nearest(-865.8, 158.9), p1 = heads(rP1)[1], rM = nearest(-395.7, 45.5), rH = nearest(-1465.2, -411.3), E_AT = [-930, 206];
const RELAYS = [
  { key: 'P1', name: 'P1 · NHA block, on its stair head, 16 m (5 storeys)', where: 'NHA block, stair head', ...roof(rP1, p1.x - rP1.x, p1.z - rP1.z), y: rP1.H + HEAD.up - .35 },
  { key: 'M', name: `M · roof on Nissan Street, ${f0(rM.H)} m, midway to the hall`, where: 'midway roof, Nissan St', ...roof(rM) },
  { key: 'H', name: `H · school roof on Paraiso Street, ${f0(rH.H)} m`, where: 'school roof, Paraiso St', ...roof(rH) },
  { key: 'R', name: `R · barangay hall roof, ${f0(hall.H)} m`, where: 'barangay hall roof', ...roof(hall, hall.w / 2 - 4, -hall.d / 2 + 4) },
  // later: the emergency ground spot is held back; the simulation does not show it yet.
  { key: 'E', name: 'E · open lot in the NHA, on the ground (emergency, temporary; a building site in April 2025 ⚠️)', where: 'NHA open lot, ground ⚠️ building site in 2025', at: E_AT, y: 0, g: gy(...E_AT), b: null, ground: true, later: true },
];

/* ---------- labels and views ---------- */
// far: metres from the camera within which a place is named.
const LABEL_TEXT = { 'Camarin Elementary School (Main)': 'Camarin Elementary School', 'Caloocan City Police Station- North Extension Office': 'Police station, North Extension', 'Iglesia Ni Cristo - Lokal ng Brixtonville': 'INC Brixtonville', 'Iglesia ni Cristo - Lokal ng Palmera': 'INC Palmera', 'PHHC-Camarin Subdivision Area A': 'PHHC Camarin Area A' };
const FAR = { neighbourhood: 900, school: 700, hospital: 700, university: 600, police: 500, townhall: 500, place_of_worship: 320 };
const seen = new Set(['Barangay 175']), AREAS = [{ name: 'NHA Camarin Residences 3', short: 'NHA', at: [-905, gy(-905, 215) + 17, 215], far: Infinity }];
// The NHA's outline: round its traced blocks, 12 m out (convex hull of the corners, each with eight points round it). The scene
// draws it as a dashed line over the ground, the map card as a dashed outline.
AREAS[0].outline = (() => {
  const P = [], cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  for (const b of B) if (b.kind === 'nha') { const c = Math.cos(b.rot || 0), s = Math.sin(b.rot || 0); for (const [p, q] of [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]]) for (let k = 0; k < 8; k++) P.push([b.x + p * b.w * c + q * b.d * s + 12 * Math.cos(k * Math.PI / 4), b.z - p * b.w * s + q * b.d * c + 12 * Math.sin(k * Math.PI / 4)]); }
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = pts => { const h = []; for (const p of pts) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(P), ...half([...P].reverse())];
})();
for (const [name, kind, x, z] of D.places) if (FAR[kind] && !seen.has(name) && IN(x, z)) { seen.add(name); const t = LABEL_TEXT[name] || name; AREAS.push({ name: t, short: t.split(' ').slice(0, 2).join(' '), at: [x, gy(x, z) + 8, z], far: FAR[kind] }); }
for (const [t, x, z] of [['Camia Street', -28, 0], ['Doña Aurora Street', 1, 80], ['Zabarte Road', -117, 150], ['Givenchy Street', -1101, 60], ['Taiwan Avenue', -900, 322], ['Nissan Street', -330, 50], ['Paraiso Street', -1400, -441]]) AREAS.push({ name: t, short: t.split(' ')[0], at: [x, gy(x, z) + .5, z], far: 260 });
const at = (x, y, z) => [x, gy(x, z) + y, z];
const VIEWS = [
  { key: 'overview', label: 'Whole barangay', look: [-760, -10, 260], from: [90, 2750, 2080] },
  { key: 'hallout', label: 'Barangay hall', look: [hall.x, hall.base + 2.5, hall.z], from: [-34, 24, -50] },
  { key: 'nha', label: 'NHA', look: at(-905, 4, 210), from: [70, 190, 270] },
];

/* ---------- meshes ---------- */
// Colours by what it is; the rivers are the creeks' mapped middle lines, drawn 2–7 m wide (width estimated).
const COL = { water: 0x2e5560, pool: 0x3f87a5, court: 0x4d6f86, green: 0x4a6134, school: 0x6a6656, parking: 0x55575a };
const DEEP = .3; // m of water in the creeks (estimated)
let lod = [], sets = null;
function build(world, U) {
  const g = new T.Group(); g.name = 'site-map-175'; world.add(g);
  const draw = K.drawer(g, U, { rich: true }), flats = [];
  draw.landIn(G, [0x2f4f46, 0x44613f, 0x6b7546, 0x8f8450, 0xa8926a], BOUNDARY); // low ground dark green, high ground tan; inside the boundary only
  draw.skirt(G, BOUNDARY, 0x3b3128); // a side of earth along the boundary, down below the lowest ground: a solid, clean edge
  for (const [kind, , r] of D.areas) if (COL[kind]) { const poly = pairs(r), c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]); if (IN(...c)) flats.push({ col: COL[kind], layer: kind === 'court' || kind === 'pool' ? 3 : 4, poly }); }
  const roadsIn = ROADS.flatMap(r => clip(r.pts).map(pts => ({ ...r, pts }))), waterIn = WATER.flatMap(w => clip(w.pts).map(pts => ({ ...w, pts })));
  for (const r of roadsIn) flats.push({ kind: r.main ? 'main' : r.foot ? 'path' : 'street', layer: r.main ? 1 : 2, pts: r.pts, w: r.w, over: true });
  // the barangay's boundary: a dashed line on the ground
  let on = true, left = 14;
  for (let i = 0; i < BOUNDARY.length; i++) {
    let [ax, az] = BOUNDARY[i]; const [bx, bz] = BOUNDARY[(i + 1) % BOUNDARY.length]; let L = Math.hypot(bx - ax, bz - az); if (L < .1) continue; const ux = (bx - ax) / L, uz = (bz - az) / L;
    while (L > .01) { const s = Math.min(L, left), cx = ax + ux * s, cz = az + uz * s; if (on) flats.push({ col: 0xd0473a, layer: 0, pts: [[ax, az], [cx, cz]], w: 2, lift: bank(ax, az) - gy(ax, az) > .3 || bank(cx, cz) - gy(cx, cz) > .3 ? DEEP + .05 : 0 }); ax = cx; az = cz; L -= s; left -= s; if (left < .01) { on = !on; left = on ? 14 : 9; } }
  }
  draw.onGround(G, flats, undefined, REGION);
  draw.bridges(G, roadsIn, REGION); draw.water(G, waterIn.filter(w => w.kind !== 'culvert'), DEEP, REGION);
  // the NHA's stair heads, each with two upright water tanks (1.2 m wide, 1.5 m tall: estimated) toward the roof, clear of P1's mast
  const decks = [], tanks = [];
  for (const b of B) if (b.stair && !b.detail && wholeIn(b)) for (const h of heads(b)) {
    const y = b.base + b.H, ew = b.w > b.d, ix = Math.sign(b.x - h.x), iz = Math.sign(b.z - h.z);
    decks.push([h.x, y - .2, h.z, h.w, HEAD.up + .2, h.d, 0, 0x9d978b]);
    for (const k of [0, 1]) tanks.push([h.x + (ew ? ix * .7 : ix * (h.w / 2 - .9 - k * 1.5)), y + HEAD.up, h.z + (ew ? iz * (h.d / 2 - .9 - k * 1.5) : iz * .7), .6, 1.5, .6, 0, 0xc9d3d8]);
  }
  // the estimated houses, and the crowns that differ with them, in groups of their own
  const part = name => { const q = new T.Group(); q.name = name; g.add(q); return q; };
  sets = { on: [part('estimated-houses'), part('crowns-over-them')], off: [part('crowns-without-them')] };
  K.drawer(sets.on[0], U, { rich: true }).buildings(FILL.filter(wholeIn), [], 400);
  draw.buildings(B.filter(wholeIn), decks, 400);
  draw.inst(new T.CylinderGeometry(1, 1, 1, 16).translate(0, .5, 0), mat(0xffffff, { roughness: .45, metalness: .35 }), tanks);
  const moved = TREES.map((t, i) => t !== ALL_TREES[i]), shown = TREES.map(crownIn);
  lod = [draw.forest(TREES.filter((t, i) => shown[i] && !moved[i]), 200, 220), K.drawer(sets.on[1], U, { rich: true }).forest(ALL_TREES.filter((t, i) => shown[i] && moved[i]), 400, 220), K.drawer(sets.off[0], U, { rich: true }).forest(TREES.filter((t, i) => shown[i] && moved[i]), 400, 220)];
  showSets(); return g;
}

// Estimated houses: 'off', 'show' (drawn, not in the radio) or 'count' (drawn and in the radio).
let houses = 'show'; const ob = { real: K.obstacles({ buildings: B, trees: TREES, ground: G }), all: null };
const showSets = () => { if (sets) { for (const q of sets.on) q.visible = houses !== 'off'; for (const q of sets.off) q.visible = houses === 'off'; } };
const N = f => B.filter(f).length.toLocaleString('en');
return {
  note: 'Barangay 175, Camarin, North Caloocan, from open map data; not a survey.', title: 'a true-size map of Barangay 175',
  credit: '© OpenStreetMap contributors · Overture Maps · Meta/WRI · Google Open Buildings · Esri, Vantor',
  scene: `Drawn at true size, about ${f0((BOUNDS.x1 - BOUNDS.x0) / 100) / 10} × ${f0((BOUNDS.z1 - BOUNDS.z0) / 100) / 10} km. Real: the boundary (red dashes), roads, creeks and ${N(b => !b.traced && !b.found)} building outlines, each drawn as a turned rectangle of the same area (OpenStreetMap; Overture Maps with Google and Microsoft outlines, moved to fit the streets: Microsoft's 4 m east, Google's 1 m east and 2 m north; the NHA's ${B.filter(b => b.kind === 'nha').length} blocks are traced by hand from Esri World Imagery, Vantor WorldView-2, 25 April 2025, good to about 8 m in place and 1 m in shape). Detected: ${N(b => b.found)} more houses, where Google's building presence of June 2023 shows one and no outline stands (a rectangle turned with the street). Storeys: ${N(b => !b.est)} from the sources, ${N(b => b.high)} from Google's height of 2023 (good to about 1.5 m, about 4 m of detail), the rest estimated. Estimated: wall and roof materials, the ${FILL.length.toLocaleString('en')} houses on lots left along the streets, most of them under trees (for the look; the switch in the View tab hides them or counts them in the radio), and the NHA blocks' five storeys (Google's 2023 heights fit five in the two northern rows, 12–15 m, and read 9–12 m in the southern one). Ground heights: Copernicus GLO-30 (30 m cells, a surface model smoothed to estimate the ground, good to a few metres; contains modified Copernicus data, © DLR e.V. and Airbus Defence and Space, provided by the EU and ESA), ${D.ground.dtm ? `with ${D.ground.dtm[0]} over ${f0(D.ground.dtm[1] * 100)} % of the map, ` : ''}from ${f0(Math.min(...G.h))} to +${f0(Math.max(...G.h))} m against the hall's corner (≈ ${f0(D.elev0)} m above sea level). Creeks: where that ground climbed along a mapped creek, it is lowered within 40 m until the water can run downhill (estimated), and the beds are cut about 1.5 m deep at a creek's head to 3 m after 3 km of mapped creek (depth estimated, not measured; culverts are not cut). Trees, the radio and the heatmap use this cut ground; houses and streets stand on the ground before the cut, and a street over a bed is drawn as a bridge (its thickness and the water's depth are estimated). Trees: ${TREES.length.toLocaleString('en')} crowns that cover the real canopy of 3 m or more (Meta / WRI canopy height map, CC BY 4.0, imagery mostly from 2018–2020; heights good to about 3 m; crown width and base estimated). Where a tree stands over a roof its crown starts above it. The node and tower spots are proposals on real buildings; no owner has been asked.`,
  blockNote: 'NHA Camarin Residences 3: the blocks are traced from the imagery of 25 April 2025: five storeys each, with the relay on the stair head of the pilot block (SDP). In that image every block has a flat stair head at two opposite corners, and the open lot in the middle is a building site.',
  bounds: BOUNDS, inside: IN, region: REGION, storey: STOREY, buildings: B, trees: TREES, canopy: true, areas: AREAS, views: VIEWS, ground: [], roads: ROADS, water: WATER, boundary: BOUNDARY, groundY: gy, terrain: G,
  // Ten nodes: five in the NHA, three settings near it and two outliers at the far edges. site: how strongly it shakes (illustrative).
  places: [
    { key: 'N', name: 'NHA N', area: 'NHA, south row, west', group: 'NHA', block, site: 1, sid: 'NHA-CR3' },
    ...NHA_NODES,
    { key: 'A', name: 'House A', area: 'dense rows, Doña Ana', house: houseA, site: 1.1 },
    { key: 'B', name: 'House B', area: 'subdivision, Norway St', house: houseB, site: 1 },
    { key: 'C', name: 'Shophouse C', area: 'Givenchy St', house: houseC, site: .95 },
    { key: 'O1', name: 'Outlier O1', area: 'north-west edge, 3rd St', house: houseO1, site: 1 },
    { key: 'O2', name: 'Outlier O2', area: 'south edge, Villa Ceseni', house: houseO2, site: 1 },
  ],
  first: 'N', relays: RELAYS, auto: ['P1', 'M', 'R', 'E'], towers: { P1: true, M: true, H: true, R: true, E: false },
  hall, hallName: 'Camarin Brgy. Hall 175 · BDRRMC post', hallView: 'Console desk',
  build, lod: eye => lod.forEach(f => f(eye)), obstacles: ob.real, fill: FILL, get houses() { return houses; },
  setHouses(m) { houses = m; this.obstacles = m === 'count' ? ob.all ||= K.obstacles({ buildings: [...B, ...FILL], trees: ALL_TREES, ground: G }) : ob.real; showSets(); },
};
});
