/* Barangay map for the real-world simulation (deployment.js). Illustrative, typical of North Caloocan neighbourhoods; not a
   survey of Barangay 175: no building on it stands for a real one. Metres: x east, z south (north is −z), drawn at true size,
   about 800 × 950 m. Four settings with one survivor node each: A dense area, B subdivision, C main road, D NHA blocks; the
   school (spot H), chapel, covered court, midway building (spot M), open lot (spot E) and, about 620 m from the houses
   (assumed), the barangay hall with the health centre.
   One building list draws the map and feeds the radio model, so the picture and the numbers always match. Each building is
   {x, z, w, d, floors, storey, wall, upper, roof, kind}: wall is the ground storey's material and upper the storeys above
   ('chb' concrete hollow block, 'light' wood or sheet, 'none' open sides); roof 'slab' (concrete) or 'gi' (tin). A seeded
   generator places the filler, so every load draws the same map; each kind of object is one InstancedMesh.
   Exposes window.SiteMap: the plan data, build(world, U) and obstacles(a, b), what the straight line between two antennas
   crosses (for the link budget in deployment.js). Uses the viewer's globals from index.html (T, mat). */
(function () {
'use strict';
let seed = 175;
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();
const NOTE = 'Illustrative map, typical of North Caloocan neighbourhoods; not a survey of Barangay 175.';
const BOUNDS = { x0: -400, x1: 400, z0: -560, z1: 390 };
const B = [], FENCES = [], GATES = [], TREES = [], GROUND = [], POLES = [], AWNINGS = [], RES = [];
const hit = (r, q) => r[0] < q[2] && q[0] < r[2] && r[1] < q[3] && q[1] < r[3];
const free = r => !RES.some(q => hit(r, q));
const reserve = (x0, z0, x1, z1) => RES.push([x0, z0, x1, z1]);
function add(o) {
  const b = Object.assign({ storey: 3, wall: 'chb', roof: 'gi', kind: 'house', tone: rnd() }, o);
  b.upper = b.upper || b.wall; b.H = b.floors * b.storey; b.top = b.H + (b.roof === 'gi' ? 1.4 : .5);
  b.x0 = b.x - b.w / 2; b.x1 = b.x + b.w / 2; b.z0 = b.z - b.d / 2; b.z1 = b.z + b.d / 2; B.push(b); return b;
}
// Flat ground patches by layer (0 is drawn on top): roads, paths, the canal, the open lot, yards.
const patch = (x0, z0, x1, z1, kind, layer = 2) => GROUND.push({ x0, z0, x1, z1, kind, layer });
const road = (x0, z0, x1, z1, kind = 'street', layer = 2) => { patch(x0, z0, x1, z1, kind, layer); reserve(x0 - .8, z0 - .8, x1 + .8, z1 + .8); };
const fence = (x0, z0, x1, z1, h = 2.2) => FENCES.push([x0, z0, x1, z1, h]);
// Canopy: an ellipsoid of radius r between lo and hi metres (what the radio model tests against).
const TREE = { mango: [2.6, 3.8, 2, 2.6, 6.5, 9], acacia: [4.5, 6.5, 3, 4, 9, 12], street: [1.8, 2.6, 2.2, 2.4, 5.5, 6.8], palm: [2.4, 3, 0, 0, 8, 12] };
function tree(x, z, kind = rnd() < .75 ? 'mango' : 'acacia') {
  const [r0, r1, a0, a1, h0, h1] = TREE[kind], r = between(r0, r1);
  let lo, hi; if (kind === 'palm') { hi = between(h0, h1) + .8; lo = hi - 2.2; } else { lo = between(a0, a1); hi = between(h0, h1); }
  TREES.push({ x, z, r, lo, hi, kind, tone: rnd() });
}

/* ---------- roads ---------- */
const MAIN = [53, 67];                                   // main road (setting C), the jeepney route, east–west
road(-400, MAIN[0], 400, MAIN[1], 'main', 1);
road(-14.5, -548, -5.5, MAIN[0]);                        // the road to the barangay hall
road(-197.5, MAIN[1], -190.5, 390);                      // side road between the dense area and the open lot
const N_NS = [-320, -100, 100, 200, 300], N_EW = [-20, -100, -180, -260, -340, -420, -500];
N_NS.forEach(x => road(x - 3, -548, x + 3, MAIN[0]));
N_EW.forEach(z => road(-400, z - 3, 400, z + 3));
const B_NS = [-137, -46, 46, 137], B_EW = [96, 133, 170, 207, 244, 281, 318, 355];
B_NS.forEach(x => road(x - 3.5, 92.5, x + 3.5, 390));
B_EW.forEach(z => road(-140.5, z - 3.5, 140.5, z + 3.5));
[-320, -255].forEach(x => road(x - 1.5, 84, x + 1.5, 388, 'path'));  // footpaths through the dense area
[150, 240, 320].forEach(z => road(-376, z - 1.5, -200, z + 1.5, 'path'));

/* ---------- shared places and the node buildings ---------- */
// NHA blocks: 24 × 9 m, five storeys, stairwell at the east end (stairX); D is in the middle block, P1 on the south one.
const STAIR_X = 8.5, NHA = { w: 24, d: 9, floors: 5, wall: 'chb', roof: 'slab', kind: 'nha', col: 0xc9c3b5 };
const blocks = [-88, -60, -32].map((z, i) => add({ ...NHA, x: -255, z, name: `NHA block ${i + 1}`, inner: [['x', STAIR_X, -4.5, 4.5]], ...(i === 1 ? { detail: 'block' } : {}) }));
reserve(-272, -97, -238, -23); patch(-272, -97, -238, -23, 'parking', 3);
for (const [x, z] of [[-263, -74], [-247, -74], [-263, -46], [-247, -46]]) tree(x, z, 'mango');
const chapel = add({ x: -170, z: 12, w: 12, d: 24, floors: 1, storey: 7, roof: 'gi', kind: 'chapel', col: 0xeeeae0, rc: 0x8a2f25, name: 'Chapel' });
add({ x: -170, z: -3, w: 3.5, d: 3.5, floors: 4, roof: 'slab', kind: 'chapel', col: 0xeeeae0, name: 'Bell tower' });
reserve(-185, -15, -155, 36); patch(-185, -15, -155, 36, 'plaza', 3);
for (const [x, z] of [[-181, 0], [-181, 26], [-159, 0], [-159, 26]]) tree(x, z, 'palm');
const court = add({ x: -125, z: 14, w: 30, d: 18, floors: 1, storey: 7, wall: 'none', roof: 'gi', kind: 'court', rc: 0x9aa3ab, name: 'Covered court' });
reserve(-145, 0, -105, 30); patch(-140, 5, -110, 23, 'court', 1);
const school = add({ x: 250, z: -85, w: 50, d: 10, floors: 3, storey: 3.3, roof: 'slab', kind: 'school', col: 0xe8e2c8, name: 'School' });
reserve(205, -97, 295, -23); patch(205, -78, 295, -26, 'yard', 3);
for (const x of [215, 235, 265, 285]) tree(x, -32); tree(250, -45, 'acacia');
const midway = add({ x: -40, z: -220, w: 16, d: 12, floors: 4, roof: 'slab', kind: 'midway', col: 0xc8ccd0, name: 'Midway building' });
reserve(-52, -232, -28, -208);
const hall = add({ x: 20, z: -530, w: 12, d: 8, floors: 2, roof: 'slab', kind: 'hall', detail: 'hall', name: 'Barangay hall' });
const health = add({ x: 40, z: -530, w: 12, d: 8, floors: 2, roof: 'slab', kind: 'health', col: 0xe9efe8, name: 'Health centre' });
reserve(5, -545, 55, -503); patch(5, -526, 55, -505, 'plaza', 3);
for (const x of [10, 30, 50]) tree(x, -510, 'mango');
const p2 = add({ x: 60, z: 44, w: 14, d: 14, floors: 4, roof: 'slab', kind: 'p2', col: 0xd8d2c0, name: 'Four-storey building' });
reserve(51, 35, 69, 52);
// The three node houses (8 × 7 m) face south (+z), each with room in front to look in.
const nodeA = add({ x: -290, z: 200, w: 8, d: 7, floors: 2, wall: 'chb', upper: 'light', roof: 'gi', kind: 'dense', detail: 'house', node: 'A', rc: 0x3d5f8a, inner: [['x', 0, -3.5, 1.5, 1]] });
reserve(-295, 195, -285, 204); reserve(-298, 204, -282, 216); patch(-298, 204, -282, 216, 'yard', 3);
const nodeC = add({ x: 150, z: 47.5, w: 8, d: 7, floors: 3, roof: 'slab', kind: 'shop', detail: 'house', node: 'C', inner: [['x', 0, -3.5, 1.5, 1]] });
reserve(145, 38, 155, 52); AWNINGS.push({ x: 150, z: 51.9, w: 7.6, d: 1.8, y: 2.7, tone: .1 });
// Open lot (spot E) and the drainage canal along the dense area.
reserve(-188, 86, -148, 140); patch(-188, 86, -148, 140, 'lot', 3);
for (const [x, z] of [[-185, 90], [-185, 112], [-185, 136], [-151, 90], [-151, 136], [-168, 137]]) tree(x, z, 'palm');
reserve(-388, 84, -377, 390); patch(-386, 84, -379, 390, 'water', 1);
for (let z = 92; z < 386; z += 14) tree(-391, z, 'palm');

/* ---------- setting A: dense area ---------- */
// Tight rows of one- and two-storey houses with alleys about 1 m wide: concrete hollow-block ground storey, light upper storey.
(function dense(x0, z0, x1, z1) {
  for (let z = z0; z < z1 - 5;) {
    const zz = Math.min(z + between(6, 9), z1);
    for (let x = x0 + between(0, 1); x < x1 - 4;) {
      const xx = Math.min(x + between(4.5, 7.5), x1);
      if (xx - x > 3.5 && zz - z > 4 && free([x, z, xx, zz])) {
        if (rnd() < .05) tree((x + xx) / 2, (z + zz) / 2, 'mango');
        else { const two = rnd() < .6; add({ x: (x + xx) / 2, z: (z + zz) / 2, w: xx - x, d: zz - z, floors: two ? 2 : 1, upper: two && rnd() < .8 ? 'light' : 'chb', roof: rnd() < .9 ? 'gi' : 'slab', kind: 'dense' }); }
      }
      x = xx + between(.8, 1.2);
    }
    z = zz + between(1, 1.4);
  }
})(-376, 84, -200, 388);
reserve(-377, 83, -199, 389);

/* ---------- setting B: subdivision ---------- */
// Gridded streets, two-storey concrete houses behind perimeter walls with a gate, trees along the street.
let nodeB = null;
for (let i = 0; i < 3; i++) for (let j = 0; j < B_EW.length; j++) {
  const bx0 = B_NS[i] + 3.5, bx1 = B_NS[i + 1] - 3.5, bz0 = B_EW[j] + 3.5, bz1 = Math.min((B_EW[j + 1] ?? 394) - 3.5, 388);
  if (bz1 - bz0 < 24) continue;
  const n = 8, lw = (bx1 - bx0) / n, mid = (bz0 + bz1) / 2;
  for (const row of [0, 1]) for (let k = 0; k < n; k++) {
    const lx0 = bx0 + k * lw, lz0 = row ? mid : bz0, lz1 = row ? bz1 : mid, front = row ? lz1 : lz0, dir = row ? 1 : -1;
    const isB = i === 1 && j === 2 && row === 1 && k === 4, hw = isB ? 8 : between(6.8, 8.2), hd = isB ? 7 : between(7.5, 9);
    const hx = lx0 + lw / 2, hz = front - dir * (2.5 + hd / 2);
    if (isB) nodeB = add({ x: hx, z: hz, w: hw, d: hd, floors: 2, roof: 'gi', kind: 'subd', detail: 'house', node: 'B', rc: 0x8a3b2a, inner: [['x', 0, -3.5, 1.5, 1]] });
    else if (rnd() < .06) tree(hx, hz); // a vacant lot
    else add({ x: hx, z: hz, w: hw, d: hd, floors: 2, roof: rnd() < .8 ? 'gi' : 'slab', kind: 'subd' });
    const gx = hx + (rnd() < .5 ? -1 : 1) * (lw / 2 - 2.4);
    fence(lx0, front, gx - 1.5, front); fence(gx + 1.5, front, lx0 + lw, front); GATES.push([gx, front]);
    fence(lx0, lz0, lx0, lz1); if (k === n - 1) fence(lx0 + lw, lz0, lx0 + lw, lz1);
    if (row === 0) fence(lx0, mid, lx0 + lw, mid);
    if (rnd() < .55) tree(hx + between(-lw / 3, lw / 3), front + dir * 1.3, 'street');
  }
}
reserve(-141, 92, 141, 390);

/* ---------- setting C: main road ---------- */
// Two- and three-storey shophouses on both sides, many with a sari-sari store awning; power poles and lines; jeepneys.
function shops(z0, z1, front, dir) {
  for (let x = -398; x < 397;) {
    const w = between(4.5, 7), d = between(10, z1 - z0);
    if (free([x, z0, x + w, z1])) {
      add({ x: x + w / 2, z: front - dir * d / 2, w: w - .3, d, floors: rnd() < .55 ? 2 : 3, roof: rnd() < .6 ? 'slab' : 'gi', kind: 'shop' });
      if (rnd() < .5) AWNINGS.push({ x: x + w / 2, z: front + dir * .9, w: w - .5, d: 1.8, y: 2.7, tone: rnd() });
    }
    x += w;
  }
}
shops(39, 51, 51, 1); shops(69, 81, 69, -1);
reserve(-400, 38, 400, 82);
for (let x = -390; x <= 390; x += 32) POLES.push([x, 52.4], [x + 16, 67.6]);
const JEEPNEYS = [[-250, 57.5], [-60, 62.5], [90, 57.5], [210, 62.5], [330, 57.5]];

/* ---------- filler: ordinary houses everywhere else ---------- */
function fill(x0, z0, x1, z1) {
  for (let z = z0, row = 0; z1 - z > 8;) {
    const d = Math.min(between(10, 14), z1 - z);
    for (let x = x0; x1 - x > 6;) {
      const w = Math.min(between(8, 12), x1 - x);
      if (free([x, z, x + w, z + d])) {
        if (rnd() < .07) { if (rnd() < .75) tree(x + w / 2, z + d / 2); }
        else { const f = rnd(), floors = f < .22 ? 1 : f < .85 ? 2 : 3; add({ x: x + w / 2, z: z + d / 2, w: w - between(.8, 1.8), d: d - between(1.5, 3.5), floors, upper: floors > 1 && rnd() < .3 ? 'light' : 'chb', roof: rnd() < .78 ? 'gi' : 'slab' }); }
      }
      x += w;
    }
    z += d + (++row % 3 ? 0 : 3.5); // a lane every third row
  }
}
const cuts = (list, half, lo, hi) => { const out = []; let a = lo; for (const c of [...list].sort((p, q) => p - q)) { if (c - half > a) out.push([a, c - half]); a = c + half; } if (hi > a) out.push([a, hi]); return out; };
for (const [x0, x1] of cuts([...N_NS, -10], 3.9, -398, 398)) for (const [z0, z1] of cuts(N_EW, 3.9, -555, 37)) fill(x0, z0, x1, z1);
fill(141, 84, 398, 388); fill(-188, 144, -141, 388);

/* ---------- places with labels, and the relay spots on the high buildings ---------- */
const AREAS = [
  ['A · Dense area', 'A', -300, 6, 290], ['B · Subdivision', 'B', 0, 6, 290], ['C · Main road (jeepney route)', 'C', 250, 0, 60], ['D · NHA blocks', 'D', -255, 15, -88],
  ['School', 'School', 250, 9.9, -85], ['Chapel', 'Chapel', -170, 7, 12], ['Covered court', 'Court', -125, 7, 14], ['Midway building', 'Midway', -40, 12, -220],
  ['Open lot', 'Lot', -168, 0, 100], ['Health centre', 'Health', 40, 6, -530], ['Drainage canal', 'Canal', -382, 0, 340],
].map(([name, short, x, y, z]) => ({ name, short, at: [x, y, z] }));
const spot = (b, x, z) => ({ at: [x, z], y: b ? b.H : 0, b });
const SPOTS = { P1: spot(blocks[2], -245, -32), P2: spot(p2, 60, 44), H: spot(school, 250, -85), M: spot(midway, -40, -220), E: spot(null, -168, 113) };

/* ---------- meshes ---------- */
const PAL = {
  paint: [0xd9cfb8, 0xe3d59a, 0xc9c6bc, 0xd7a48b, 0xa9c7b0, 0xa8bfd0, 0xe6e3da, 0xcdb89a, 0xb8c4a0, 0xd8b4b4, 0xf0e6d2],
  bare: [0x8f8c84, 0x9a958a, 0xa29d92], light: [0xb49a73, 0x9c8a6a, 0x8fa0a6, 0xa7adb3, 0x7f9c8a],
  gi: [0x8a3b2a, 0xa33a2e, 0x3d5f8a, 0x4b7a52, 0x8e959c, 0x3f7f7f, 0x6b4a3a, 0xb0b5b9, 0x9c6b3a],
  leaf: [0x2f5a2a, 0x3b6b2f, 0x46772f, 0x2d4f2b, 0x557f36], awn: [0xc8312a, 0x2f6fb5, 0x2f8a4f, 0xe0a021, 0xd9d2c0],
  ground: { main: 0x2a2c2e, street: 0x45474a, path: 0x6b6151, lot: 0x6a5a42, water: 0x2e5560, court: 0x4d6f86, plaza: 0x8a857c, parking: 0x55575a, yard: 0x55663a },
};
const pickTone = (list, t) => list[Math.floor(t * list.length) % list.length];
function build(world, U) {
  const g = new T.Group(); g.name = 'site-map'; world.add(g);
  const m4 = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color(), Y = new T.Vector3(0, 1, 0);
  // One InstancedMesh per kind; each item is [x, y, z, sx, sy, sz, turn about y, colour] in metres.
  function inst(geo, material, items) {
    const n = Math.max(1, items.length), m = new T.InstancedMesh(geo, material, n);
    m.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3); m.count = items.length;
    items.forEach(([x, y, z, sx, sy, sz, ry, col], i) => { q.setFromAxisAngle(Y, ry); m4.compose(p.set(x * U, y * U, z * U), q, s.set(sx * U, sy * U, sz * U)); m.setMatrixAt(i, m4); m.setColorAt(i, c.setHex(col)); });
    m.frustumCulled = false; g.add(m); return m;
  }
  const unitBox = new T.BoxGeometry(1, 1, 1).translate(0, .5, 0), unitCyl = new T.CylinderGeometry(1, 1, 1, 7).translate(0, .5, 0);
  const prism = new T.ExtrudeGeometry(new T.Shape([new T.Vector2(-.5, 0), new T.Vector2(.5, 0), new T.Vector2(0, 1)]), { depth: 1, bevelEnabled: false }).translate(0, 0, -.5);
  const flat = layer => mat(0xffffff, { roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: layer, polygonOffsetUnits: layer * 2 });
  // Ground and the flat patches: a polygon offset per layer keeps each on top of the one below, at any distance.
  const ground = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), flat(5)); ground.material.color.setHex(0x2b3524);
  ground.position.set(0, 0, (BOUNDS.z0 + BOUNDS.z1) / 2 * U); ground.scale.set((BOUNDS.x1 - BOUNDS.x0 + 120) * U, 1, (BOUNDS.z1 - BOUNDS.z0 + 120) * U); g.add(ground);
  const plane = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (const layer of [1, 2, 3]) inst(plane, flat(layer), GROUND.filter(r => r.layer === layer).map(r => [(r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2, r.x1 - r.x0, 1, r.z1 - r.z0, 0, PAL.ground[r.kind]]));
  const dashes = []; for (let x = -396; x < 396; x += 12) dashes.push([x, 0, (MAIN[0] + MAIN[1]) / 2, 5, 1, .2, 0, 0xd9d2c0]);
  inst(plane, flat(0), dashes);
  // Buildings: a mixed house is a concrete ground storey with a light storey on top, set in a little.
  const bodies = [], roofs = [], caps = [];
  for (const b of B) {
    if (b.detail) continue;
    const col = b.col ?? (b.kind === 'dense' && b.tone < .55 ? pickTone(PAL.bare, b.tone * 1.8) : pickTone(PAL.paint, b.tone));
    if (b.wall === 'none') for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) bodies.push([b.x + dx * (b.w / 2 - .3), 0, b.z + dz * (b.d / 2 - .3), .4, b.H, .4, 0, 0x9a958c]);
    else if (b.upper !== b.wall && b.floors > 1) bodies.push([b.x, 0, b.z, b.w, b.storey, b.d, 0, col], [b.x, b.storey, b.z, b.w - .2, b.H - b.storey, b.d - .2, 0, pickTone(PAL.light, b.tone * 7 % 1)]);
    else bodies.push([b.x, 0, b.z, b.w, b.H, b.d, 0, col]);
    if (b.floors > 2 && b.kind !== 'house' && b.kind !== 'shop') for (let f = 1; f < b.floors; f++) bodies.push([b.x, f * b.storey - .12, b.z, b.w + .16, .24, b.d + .16, 0, 0x8d877c]);
    if (b.roof === 'slab') caps.push([b.x, b.H, b.z, b.w + .2, .35, b.d + .2, 0, 0x77746c]);
    else { const along = b.w > b.d; roofs.push([b.x, b.H, b.z, (along ? b.d : b.w) + .6, 1.4, (along ? b.w : b.d) + .6, along ? Math.PI / 2 : 0, b.rc ?? pickTone(PAL.gi, b.tone * 13 % 1)]); }
  }
  for (const [x0, z0, x1, z1, h] of FENCES) bodies.push([(x0 + x1) / 2, 0, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0), h, .16, x0 === x1 ? Math.PI / 2 : 0, 0xb7b2a6]);
  for (const x of [-386.3, -378.7]) bodies.push([x, 0, 237, .3, .6, 306, 0, 0x8a877f]); // canal edges
  for (const [x, z] of JEEPNEYS) bodies.push([x, .45, z, 6.5, 1.9, 2, 0, pickTone(PAL.awn, (x + 400) / 97 % 1)], [x, 2.35, z, 6.7, .12, 2.1, 0, 0xd9d2c0]);
  inst(unitBox, mat(0xffffff, { roughness: .92, metalness: 0 }), bodies);
  inst(unitBox, mat(0xffffff, { roughness: .95, metalness: 0 }), caps);
  inst(prism, mat(0xffffff, { roughness: .6, metalness: .35 }), roofs);
  inst(unitBox, mat(0xffffff, { roughness: .8, metalness: .2 }), [...GATES.map(([x, z]) => [x, 0, z, 3, 1.9, .08, 0, 0x3b3f44]), ...AWNINGS.map(a => [a.x, a.y, a.z, a.w, .12, a.d, 0, pickTone(PAL.awn, a.tone)])]);
  // Trees: canopies, trunks; coconut palms have a small crown on a tall trunk.
  inst(new T.IcosahedronGeometry(1, 1), mat(0xffffff, { roughness: 1, metalness: 0, flatShading: true }), TREES.map(t => [t.x, (t.lo + t.hi) / 2, t.z, t.r, (t.hi - t.lo) / 2, t.r, t.tone * 6, t.kind === 'palm' ? 0x3f6b2a : pickTone(PAL.leaf, t.tone)]));
  inst(unitCyl, mat(0x6b5a45, { roughness: 1, metalness: 0 }), TREES.map(t => [t.x, 0, t.z, t.kind === 'palm' ? .17 : t.kind === 'acacia' ? .35 : .22, t.lo + (t.hi - t.lo) * (t.kind === 'palm' ? .4 : .3), t.kind === 'palm' ? .17 : .3, 0, 0x6b5a45]));
  // Power poles and three lines on each side of the main road.
  inst(unitCyl, mat(0xffffff, { roughness: .9, metalness: 0 }), POLES.map(([x, z]) => [x, 0, z, .14, 9, .14, 0, 0x9a958c]));
  const wire = [];
  for (const side of [52.4, 67.6]) { const ps = POLES.filter(([, z]) => z === side).sort((a, b) => a[0] - b[0]); for (let i = 1; i < ps.length; i++) for (const h of [8.6, 8.2, 7.8]) wire.push(ps[i - 1][0] * U, h * U, side * U, ps[i][0] * U, h * U, side * U); }
  const lines = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(wire, 3)), new T.LineBasicMaterial({ color: 0x1d2024 }));
  lines.frustumCulled = false; g.add(lines);
  return g;
}

/* ---------- what a radio path crosses ----------
   The straight line from a to b ([x, y, z] metres) against the same lists that draw the map. Per building: the walls where
   it enters or leaves the footprint below the eaves (ground storey: wall, above: upper), the floor slabs and the roof it
   passes over the footprint, and the inner partitions. Buildings that hold an end of the path (the node's house, the hall)
   are "own"; the others are "other", and their roof edges (plus the perimeter walls) are the knife edges for diffraction
   over the roofs: ITU-R P.526 J(v), three edges by Deygout's method. Tree canopy: metres of the path inside each ellipsoid.
   Cached per pair of end points; deployment.js turns the counts into dB. */
const LAMBDA = 299.792458 / 915, CACHE = new Map();
const J = v => v <= -.78 ? 0 : 6.9 + 20 * Math.log10(Math.sqrt((v - .1) ** 2 + 1) + v - .1);
function deygout(edges, D, ha, hb) {
  // the edge with the largest v between two points (d, h) along the path
  const main = (dl, hl, dr, hr) => { let best = null; for (const [d, h] of edges) { if (d <= dl + .5 || d >= dr - .5) continue; const d1 = d - dl, d2 = dr - d, v = (h - (hl + (hr - hl) * d1 / (dr - dl))) * Math.sqrt(2 * (dr - dl) / (LAMBDA * d1 * d2)); if (!best || v > best.v) best = { d, h, v }; } return best; };
  const m = main(0, ha, D, hb); if (!m || m.v <= -.78) return { loss: 0, n: 0 };
  const sides = [main(0, ha, m.d, m.h), main(m.d, m.h, D, hb)].filter(e => e && e.v > -.78);
  return { loss: J(m.v) + sides.reduce((s, e) => s + J(e.v), 0), n: 1 + sides.length };
}
function obstacles(a, b) {
  const key = [...a, ...b].map(v => Math.round(v * 100)).join(), hitC = CACHE.get(key); if (hitC) return hitC;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], D = Math.max(Math.hypot(dx, dz), 1e-6), L = Math.hypot(dx, dy, dz);
  const zero = () => ({ chb: 0, light: 0, part: 0, slab: 0, gi: 0, fence: 0 }), own = zero(), other = zero(), edges = [];
  const xa = Math.min(a[0], b[0]), xb = Math.max(a[0], b[0]), za = Math.min(a[2], b[2]), zb = Math.max(a[2], b[2]);
  const inside = (k, p) => p[0] > k.x0 && p[0] < k.x1 && p[2] > k.z0 && p[2] < k.z1 && p[1] > 0 && p[1] < k.H;
  for (const k of B) {
    if (k.x1 < xa || k.x0 > xb || k.z1 < za || k.z0 > zb) continue;
    let t0 = 0, t1 = 1; // where the line is over the footprint, 0 at a and 1 at b
    for (const [p, d, lo, hi] of [[a[0], dx, k.x0, k.x1], [a[2], dz, k.z0, k.z1]]) {
      if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) t1 = -1; continue; }
      let u = (lo - p) / d, v = (hi - p) / d; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); t1 = Math.min(t1, v);
    }
    if (t0 >= t1) continue;
    const isOwn = inside(k, a) || inside(k, b), c = isOwn ? own : other;
    for (const t of [t0, t1]) { if (t <= 0 || t >= 1 || k.wall === 'none') continue; const y = a[1] + t * dy; if (y > 0 && y < k.H) c[y < k.storey ? k.wall : k.upper]++; }
    if (Math.abs(dy) > 1e-9) for (let f = 1; f <= k.floors; f++) { const t = (f * k.storey - a[1]) / dy; if (t > t0 && t < t1 && t > 0 && t < 1) c[f === k.floors && k.roof === 'gi' ? 'gi' : 'slab']++; }
    for (const [ax, at, from, to, fl] of k.inner || []) {
      const X = ax === 'x', d = X ? dx : dz; if (Math.abs(d) < 1e-9) continue;
      const t = ((X ? k.x : k.z) + at - (X ? a[0] : a[2])) / d; if (t <= 0 || t >= 1) continue;
      const q = X ? a[2] + t * dz : a[0] + t * dx, q0 = X ? k.z : k.x, y = a[1] + t * dy;
      if (q > q0 + from && q < q0 + to && y > 0 && y < (fl || k.floors) * k.storey) c.part++;
    }
    if (!isOwn) for (const t of [t0, t1]) if (t > 0 && t < 1) edges.push([t * D, k.top]);
  }
  for (const [x0, z0, x1, z1, h] of FENCES) {
    if (Math.max(x0, x1) < xa || Math.min(x0, x1) > xb || Math.max(z0, z1) < za || Math.min(z0, z1) > zb) continue;
    const X = x0 === x1, d = X ? dx : dz; if (Math.abs(d) < 1e-9) continue;
    const t = ((X ? x0 : z0) - (X ? a[0] : a[2])) / d, q = X ? a[2] + t * dz : a[0] + t * dx;
    if (t <= 0 || t >= 1 || q < Math.min(X ? z0 : x0, X ? z1 : x1) || q > Math.max(X ? z0 : x0, X ? z1 : x1)) continue;
    edges.push([t * D, h]); if (a[1] + t * dy < h) other.fence++;
  }
  let fol = 0;
  for (const tr of TREES) {
    if (tr.x + tr.r < xa || tr.x - tr.r > xb || tr.z + tr.r < za || tr.z - tr.r > zb) continue;
    const ry = (tr.hi - tr.lo) / 2, ox = (a[0] - tr.x) / tr.r, oy = (a[1] - tr.lo - ry) / ry, oz = (a[2] - tr.z) / tr.r, ux = dx / tr.r, uy = dy / ry, uz = dz / tr.r;
    const qa = ux * ux + uy * uy + uz * uz, qb = 2 * (ox * ux + oy * uy + oz * uz), qc = ox * ox + oy * oy + oz * oz - 1, disc = qb * qb - 4 * qa * qc;
    if (disc <= 0) continue;
    const s = Math.sqrt(disc), u0 = Math.max(0, (-qb - s) / (2 * qa)), u1 = Math.min(1, (-qb + s) / (2 * qa)); if (u1 > u0) fol += (u1 - u0) * L;
  }
  const o = { own, other, diff: deygout(edges, D, a[1], b[1]), edges: edges.length, fol, D, L };
  if (CACHE.size > 5000) CACHE.clear(); CACHE.set(key, o); return o;
}

window.SiteMap = {
  note: NOTE, bounds: BOUNDS, storey: 3, stairX: STAIR_X, buildings: B, fences: FENCES, trees: TREES, areas: AREAS, spots: SPOTS,
  nodeHouses: { A: nodeA, B: nodeB, C: nodeC }, blocks, dBlock: blocks[1], hall, health, school, midway, chapel, court, build, obstacles,
};
})();
