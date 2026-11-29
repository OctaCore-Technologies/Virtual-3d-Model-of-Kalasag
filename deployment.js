/* Real-world simulation: three two-storey concrete houses with one survivor node each, four relay mast spots and the
   console beside the BDRRMC laptop at the barangay hall, with a scripted run:
   earthquake → nodes wake → a survivor holds a button 3 s → node → relay (ACK) → console → laptop (ACK) → help.
   Scale 1 unit = 10 cm. Gaps between the houses, the relay spots and the hall are shortened on screen; the links use the
   real distances on their labels. The link budget is illustrative, not a radio survey.
   Uses the viewer's globals from index.html (T, scene, cam, the three device roots, activeParts, …) and is driven by
   nav.js: Site.apply(on), Site.view(name), Site.update(dt) from loop(), Site.viewpoints / Site.frame for the camera. */
(function () {
'use strict';
const U = 10;                         // scene units per metre
const BIG = { node: 3, console: 2 };  // node and console drawn larger than life so they can be found from the site views
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const f1 = v => (Math.round(v * 10) / 10).toFixed(1), f0 = v => String(Math.round(v)), sgn = v => (v >= 0 ? '+' : '−') + f0(Math.abs(v)), dbm = v => (Math.round(v) < 0 ? '−' : '') + f0(Math.abs(v));

/* ---------- site plan (metres: x east, z south) ---------- */
const HW = 4, HD = 3.5, STOREY = 3, WALL_T = .15;
const HOUSES = [{ key: 'A', at: [-20, 0], site: 1 }, { key: 'B', at: [0, 0], site: 1.15 }, { key: 'C', at: [20, 0], site: .9 }];
const NODE_SPOTS = [
  { key: 'rec', name: 'Inner concrete wall by the exit (recommended)', at: [.12, 1.1], face: [1, 0] },
  { key: 'col', name: 'Column by the front corner', at: [3.7, 3.2], face: [-1, 0] },
  { key: 'back', name: 'Back wall', at: [2, -3.38], face: [0, 1] },
];
const MOUNT_H = 1.4; // mounting height ⚠️ not set (reach range and BP 344); drawn at 1.4 m
const RELAY_SPOTS = [
  { key: 'P1', name: 'P1 · predetermined, open lot', at: [-12, 26], real: [-60, 150], y: 0, ground: false },
  { key: 'P2', name: 'P2 · predetermined, covered court', at: [14, 30], real: [70, 190], y: 0, ground: false },
  { key: 'H', name: 'H · high spot, school rooftop', at: [36, -26], real: [260, -200], y: 10, ground: false },
  { key: 'E', name: 'E · emergency ground spot (temporary)', at: [-44, 3], real: [-320, 15], y: 0, ground: true },
];
const HALL = { at: [-4, -48], real: [-40, -620], hw: 6, hd: 4, h: 3.5 };
// PGA (g) at the reference house for each PHIVOLCS PEIS level, read as ≈ MMI bands: illustrative, not a hazard model
const INTENSITY = { IV: .015, V: .035, VI: .07, VII: .15, VIII: .3 };
const WAKE_G = .02; // ICM-20948 wake-on-motion threshold set in firmware (illustrative; its duration comes from a shake test)
const BUTTONS = ['SAFE', 'NEED HELP', 'TRAPPED'];

/* ---------- illustrative link budget ----------
   915 MHz two-slope model: free space (n = 2) up to the two-ray breakpoint 4·hT·hR/λ, then n = 3.5, so a low mast pays
   for its height; + 12 dB per concrete wall; − cable and connector loss at each end; against SX1262 SF9 BW125 ≈ −129 dBm.
   TX: node and console 21 dBm (S3-05 radio sheet, assumed); relay 15 dBm, the cap for ≈ 200 mW EIRP with its 8 dBi antenna.
   Antennas from the parts register: node whip 3 dBi, relay 8 dBi, console 3 dBi. Cable losses are estimates (⚠️). */
const LAMBDA = 299.792458 / 915, FSPL1 = 20 * Math.log10(915e6) - 147.55, WALL_DB = 12, SENS = -129, NOISE = -117;
const N_FAR = 3.5, FADE_MARGIN = 10, FADE_SIGMA = 4, MAST = 4.05, CONSOLE_H = 1.05, NODE_TIP = .3;
const TX = { node: 21, relay: 15, console: 21 }, GAIN = { node: 3, relay: 8, console: 3 }, CABLE = { node: .5, relay: 1.5, console: 1.5 };
// LoRa time on air (Semtech AN1200.13): SF9, BW 125 kHz, CR 4/5, 8-symbol preamble, explicit header, CRC on.
function toa(bytes, sf = 9, bw = 125e3) { const ts = 2 ** sf / bw, de = ts > .016 ? 1 : 0; return (12.25 + 8 + Math.max(Math.ceil((8 * bytes - 4 * sf + 44) / (4 * (sf - 2 * de))) * 5, 0)) * ts; }
const ALERT_BYTES = 24, ACK_BYTES = 6;
const outline = (cx, cz, hw, hd) => [[[-hw, -hd], [hw, -hd]], [[hw, -hd], [hw, hd]], [[hw, hd], [-hw, hd]], [[-hw, hd], [-hw, -hd]]].map(s => s.map(([x, z]) => [cx + x, cz + z]));
const houseSegs = h => [...outline(h.at[0], h.at[1], HW, HD), [[h.at[0], h.at[1] - HD], [h.at[0], h.at[1] + 1.5]]];
const hallSegs = outline(HALL.at[0], HALL.at[1], HALL.hw, HALL.hd);
function crosses(p, q, [a, b]) {
  const d = (x1, y1, x2, y2, x3, y3) => (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
  return d(...a, ...b, ...p) * d(...a, ...b, ...q) < 0 && d(...p, ...q, ...a) * d(...p, ...q, ...b) < 0;
}
// Walls between two plan points: street-level relay spots count every building on the way; the others only the node's own house.
const wallsOn = (p, q, segs) => segs.filter(s => crosses(p, q, s)).length;
// tx and rx are the device kinds ('node', 'relay', 'console'); hT and hR the antenna heights in metres.
function budget(tx, rx, dReal, walls, hT, hR) {
  const d = Math.max(1, dReal), bp = Math.max(1, 4 * hT * hR / LAMBDA);
  const fs = FSPL1 + 20 * Math.log10(Math.min(d, bp)), far = d > bp ? 10 * N_FAR * Math.log10(d / bp) : 0, pl = fs + far + walls * WALL_DB;
  const eirp = TX[tx] - CABLE[tx] + GAIN[tx], prx = eirp + GAIN[rx] - CABLE[rx] - pl;
  return { tx, rx, d, bp, hT, hR, fs, far, walls, pl, eirp, prx, margin: prx - SENS, snr: prx - NOISE };
}

/* ---------- state ---------- */
const st = {
  spot: { A: 'rec', B: 'rec', C: 'rec' }, relayPick: 'auto', access: { P1: true, P2: true, H: true },
  house: 'B', button: 'TRAPPED', intensity: 'VII', links: true, labels: true,
  speed: 1, playing: false, started: false, t: 0, queue: [], log: [], seed: 7,
  nodes: {}, hops: null, packet: null, pulses: [], quake: null, hold: null, laptop: null, result: '', relayHas: null, consoleHas: null,
};
const freshNodes = () => Object.fromEntries(HOUSES.map(h => [h.key, { led: 'off', awake: false, felt: 0, seq: 0, relayAck: false, consoleAck: false }]));
const freshHops = () => [['Node → Relay', 'pending'], ['Relay → Console', 'pending'], ['Console → Laptop (USB)', 'pending'], ['Help: Console → Relay → Node', 'pending']].map(([name, state]) => ({ name, state, note: '' }));
st.nodes = freshNodes(); st.hops = freshHops();
const house = k => HOUSES.find(h => h.key === k), nodeSpot = k => NODE_SPOTS.find(s => s.key === st.spot[k]);
const relaySpot = () => RELAY_SPOTS.find(s => st.relayPick === 'auto' ? s.key === 'E' || st.access[s.key] : s.key === st.relayPick);
const nodePlan = k => { const h = house(k), s = nodeSpot(k); return [h.at[0] + s.at[0], h.at[1] + s.at[1]]; };
const nodeH = () => MOUNT_H + NODE_TIP, relayH = () => relaySpot().y + MAST;
// down = the reverse direction (relay → node, console → relay): same path, the other end's TX power.
function linkNode(k, down = false) {
  const r = relaySpot(), p = nodePlan(k), segs = r.ground ? HOUSES.flatMap(houseSegs) : houseSegs(house(k));
  const d = Math.hypot(p[0] - r.real[0], p[1] - r.real[1]), w = wallsOn(p, r.at, segs), a = `House ${k} node`, b = `relay ${r.key}`;
  return down ? { ...budget('relay', 'node', d, w, relayH(), nodeH()), from: b, to: a } : { ...budget('node', 'relay', d, w, nodeH(), relayH()), from: a, to: b };
}
function linkConsole(down = false) {
  const r = relaySpot(), segs = r.ground ? [...hallSegs, ...HOUSES.flatMap(houseSegs)] : hallSegs;
  const d = Math.hypot(r.real[0] - HALL.real[0], r.real[1] - HALL.real[1]), w = wallsOn(r.at, HALL.at, segs), b = `relay ${r.key}`;
  return down ? { ...budget('console', 'relay', d, w, CONSOLE_H, relayH()), from: 'console', to: b } : { ...budget('relay', 'console', d, w, relayH(), CONSOLE_H), from: b, to: 'console' };
}
const marginColor = m => m >= FADE_MARGIN ? 0x2fb36b : m >= 0 ? 0xe0a021 : 0xd9534f;
// Fading: seeded normal draws (mulberry32 + Box–Muller), so the same seed gives the same run.
let rs = 0;
const reseed = s => { rs = s >>> 0; };
const rand = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const fade = () => FADE_SIGMA * Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
reseed(st.seed);

/* ---------- 3D site ---------- */
const site = new T.Group(); site.visible = false; scene.add(site);
const world = new T.Group(); site.add(world); // shakes in the earthquake
const V3 = (x, y, z) => new T.Vector3(x * U, y * U, z * U);
const glass = c => mat(c, { transparent: true, opacity: .25, depthWrite: false });
const labels = [], pickables = [];
let built = false, nodeObjs = {}, relayObj = null, consoleObj = null, laptopScreen = null, screenTex = null, linkObjs = {}, spotRings = {}, debris = {};

function snapshot(src, hide, size, anchor) {
  placeParts(0);
  const list = []; src.traverse(o => list.push(o));
  // clone() JSON-copies userData, and the viewer keeps circular part records there: leave it out of the copy.
  const data = list.map(o => o.userData); list.forEach(o => { o.userData = {}; });
  const vis = src.visible; src.visible = true; const c = src.clone(true); src.visible = vis;
  list.forEach((o, i) => { o.userData = data[i]; });
  const copy = []; c.traverse(o => copy.push(o));
  list.forEach((o, i) => { if (i && (hide.includes(o) || !o.visible)) copy[i].parent?.remove(copy[i]); });
  const wrap = new T.Group(); c.position.set(0, 0, 0); wrap.add(c); wrap.updateMatrixWorld(true);
  const b = new T.Box3().setFromObject(c), sz = b.getSize(new T.Vector3()), k = size * U / Math.max(sz.x, sz.y, sz.z), ctr = b.getCenter(new T.Vector3());
  const anchorPt = anchor === 'back' ? new T.Vector3(ctr.x, ctr.y, b.min.z) : new T.Vector3(ctr.x, b.min.y, ctr.z);
  c.position.copy(anchorPt.multiplyScalar(-1)); const s = new T.Group(); s.scale.setScalar(k); s.add(c);
  const out = new T.Group(); out.add(s);
  out.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = false; } });
  return out;
}

function addLabel(text, pos, cls = '') { const e = el('span', 'site-label ' + cls, text); labelLayer.append(e); const l = { e, pos }; labels.push(l); return l; }
function sprite(color) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 26, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke();
  const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), color, sizeAttenuation: false, depthTest: false }));
  s.scale.setScalar(.028); s.renderOrder = 10; return s;
}

function buildHouse(h) {
  const g = new T.Group(); g.position.set(h.at[0] * U, 0, h.at[1] * U); g.userData.house = h.key;
  const wallM = mat(0x77726a, { roughness: .95 }), slabM = mat(0x4a4640), H2 = 2 * STOREY;
  const wb = (w, d, x, z, m, ht = H2, y = 0) => box(w * U, ht * U, d * U, m, x * U, (y + ht / 2) * U, z * U);
  g.add(wb(2 * HW, WALL_T, 0, -HD, wallM), wb(WALL_T, 2 * HD, -HW, 0, wallM), wb(WALL_T, 2 * HD, HW, 0, wallM));
  g.add(wb(2 * HW, WALL_T, 0, HD, glass(0x77726a)));                       // front wall: see-through, so the inside shows
  g.add(wb(1, .06, 2.5, HD + .06, mat(0x5b3a24), 2.1));                     // exit door
  g.add(wb(WALL_T, 5, 0, -1, wallM, STOREY));                              // inner concrete wall (ground floor)
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(wb(.25, .25, x * (HW - .125), z * (HD - .125), slabM));
  g.add(wb(2 * HW + .3, 2 * HD + .3, 0, 0, slabM, .15, STOREY), wb(2 * HW + .3, 2 * HD + .3, 0, 0, slabM, .15, H2));
  const roof = new T.Shape(); roof.moveTo(-(HW + .4) * U, 0); roof.lineTo((HW + .4) * U, 0); roof.lineTo(0, 1.6 * U); roof.lineTo(-(HW + .4) * U, 0);
  const rm = new T.Mesh(new T.ExtrudeGeometry(roof, { depth: (2 * HD + .8) * U, bevelEnabled: false }), mat(0x5a1c12, { transparent: true, opacity: .6, depthWrite: false }));
  rm.position.set(0, (H2 + .15) * U, -(HD + .4) * U); g.add(rm);
  // the other node spots, as small marks
  for (const s of NODE_SPOTS) { const m = new T.Mesh(new T.CircleGeometry(.09 * U, 20), mat(0x1e6fff, { emissive: 0x1e6fff, emissiveIntensity: .4 })); m.position.set((s.at[0] + s.face[0] * .01) * U, MOUNT_H * U, (s.at[1] + s.face[1] * .01) * U); m.rotation.y = Math.atan2(s.face[0], s.face[1]); m.userData.spot = s.key; g.add(m); }
  world.add(g); addLabel(`House ${h.key}`, V3(h.at[0], 8.2, h.at[1]), 'house'); return g;
}

function build() {
  built = true;
  const ground = new T.Mesh(new T.PlaneGeometry(260 * U, 260 * U), mat(0x1c2614, { roughness: 1 })); ground.rotation.x = -Math.PI / 2; site.add(ground);
  const strip = (w, d, x, z, c) => { const m = box(w * U, .02 * U, d * U, mat(c, { roughness: 1 }), x * U, .01 * U, z * U); world.add(m); return m; };
  strip(120, 6, 0, 8, 0x0d0f11); strip(5, 50, -4, -19, 0x0d0f11); strip(16, 12, -12, 26, 0x2c3520); strip(15, 26, 14, 34, 0x3d2418);
  HOUSES.forEach(buildHouse);
  // H: three-storey school; E: cones on the street
  world.add(box(14 * U, 10 * U, 8 * U, mat(0x6e6a58), 36 * U, 5 * U, -26 * U));
  for (const [dx, dz] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) { const cone = new T.Mesh(new T.ConeGeometry(.2 * U, .7 * U, 12), mat(0xff6a00)); cone.position.set((-44 + dx) * U, .35 * U, (3 + dz) * U); world.add(cone); }
  // relay spots: rings, labels and rubble when a spot cannot be reached
  for (const s of RELAY_SPOTS) {
    const ring = new T.Mesh(new T.RingGeometry(1.8 * U, 2.1 * U, 48), new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(s.at[0] * U, (s.y + .03) * U, s.at[1] * U); world.add(ring); spotRings[s.key] = ring;
    const rubble = new T.Group(); for (let i = 0; i < 6; i++) rubble.add(box((.6 + i % 3 * .3) * U, (.3 + i % 2 * .3) * U, (.5 + i % 2 * .4) * U, mat(0x3a3836), (s.at[0] + Math.cos(i) * 1.2) * U, (s.y + .2) * U, (s.at[1] + Math.sin(i * 2) * 1.2) * U));
    world.add(rubble); debris[s.key] = rubble;
    s.label = addLabel(s.key, V3(s.at[0], s.y + .4, s.at[1] + 2.6), 'spot');
  }
  // barangay hall: see-through front wall, desk, laptop, console
  const hall = new T.Group(); hall.position.set(HALL.at[0] * U, 0, HALL.at[1] * U); world.add(hall);
  const hm = mat(0x7d786e), hb = (w, d, x, z, m) => box(w * U, HALL.h * U, d * U, m, x * U, HALL.h / 2 * U, z * U);
  hall.add(hb(2 * HALL.hw, WALL_T, 0, -HALL.hd, hm), hb(WALL_T, 2 * HALL.hd, -HALL.hw, 0, hm), hb(WALL_T, 2 * HALL.hd, HALL.hw, 0, hm), hb(2 * HALL.hw, WALL_T, 0, HALL.hd, glass(0x7d786e)));
  hall.add(box((2 * HALL.hw + .4) * U, .2 * U, (2 * HALL.hd + .4) * U, mat(0x5d6b78, { transparent: true, opacity: .5, depthWrite: false }), 0, (HALL.h + .1) * U, 0));
  hall.add(box(1.4 * U, .05 * U, .7 * U, mat(0x3a2818), 0, .75 * U, -1.5 * U));
  for (const [x, z] of [[-.65, -1.8], [.65, -1.8], [-.65, -1.2], [.65, -1.2]]) hall.add(box(.05 * U, .75 * U, .05 * U, mat(0x4a3b2c), x * U, .375 * U, z * U));
  const lap = new T.Group(); lap.position.set(-.25 * U, .775 * U, -1.45 * U); hall.add(lap);
  lap.add(box(.34 * U, .02 * U, .24 * U, mat(0x2b3036), 0, .01 * U, 0));
  const cnv = document.createElement('canvas'); cnv.width = 512; cnv.height = 320; screenTex = new T.CanvasTexture(cnv); screenTex.encoding = T.sRGBEncoding;
  laptopScreen = new T.Mesh(new T.PlaneGeometry(.33 * U, .21 * U), new T.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  const lid = new T.Group(); lid.position.set(0, .02 * U, -.12 * U); lid.rotation.x = -.26; lap.add(lid);
  lid.add(box(.34 * U, .22 * U, .012 * U, mat(0x2b3036), 0, .11 * U, -.007 * U)); laptopScreen.position.set(0, .11 * U, .0 * U); lid.add(laptopScreen);
  laptopScreen.userData.pick = 'laptop'; pickables.push(laptopScreen);
  addLabel('Barangay hall · BDRRMC post', V3(HALL.at[0], HALL.h + 1.2, HALL.at[1]), 'house');
  // the real devices, cloned once from the assembled models
  const nodeModel = snapshot(root, [], .207 * BIG.node, 'back');
  const rgbM = rgb.m, lowM = low.m;
  for (const h of HOUSES) {
    const n = nodeModel.clone(true), mats = {};
    n.traverse(o => { if (o.isMesh && o.material === rgbM) o.material = mats.rgb = rgbM.clone(); else if (o.isMesh && o.material === lowM) o.material = mats.low = lowM.clone(); });
    const mark = sprite(0xc6d2d8); mark.userData.pick = 'node:' + h.key; pickables.push(mark);
    const g = new T.Group(); g.add(n); world.add(g, mark);
    nodeObjs[h.key] = { g, mats, mark, label: addLabel('', new T.Vector3(), 'node') };
  }
  relayObj = snapshot(relayRoot, [], 4.1, 'bottom'); world.add(relayObj);
  relayObj.userData.mark = sprite(0xff7a2f); relayObj.userData.mark.userData.pick = 'relay'; pickables.push(relayObj.userData.mark); world.add(relayObj.userData.mark);
  consoleObj = snapshot(consoleRoot, [desk, usbCable], .45 * BIG.console, 'bottom'); consoleObj.position.set((HALL.at[0] + .45) * U, .775 * U, (HALL.at[1] - 1.5) * U); world.add(consoleObj);
  const usb = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([V3(HALL.at[0] + .3, .79, HALL.at[1] - 1.5), V3(HALL.at[0] + .1, .78, HALL.at[1] - 1.3), V3(HALL.at[0] - .07, .79, HALL.at[1] - 1.45)]), 16, .006 * U, 6), mat(0x15181c)); world.add(usb);
  const cMark = sprite(0x2a6bff); cMark.position.copy(V3(HALL.at[0] + .45, 1.6, HALL.at[1] - 1.5)); cMark.userData.pick = 'laptop'; pickables.push(cMark); world.add(cMark);
  // links (redrawn when a spot changes)
  for (const key of [...HOUSES.map(h => h.key), 'console']) {
    const line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), new T.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    line.renderOrder = 9; line.userData.pick = 'link:' + key; pickables.push(line); world.add(line);
    linkObjs[key] = { line, label: addLabel('', new T.Vector3(), 'link') };
  }
  placeAll();
}

const nodePos = k => { const p = nodePlan(k); return V3(p[0], MOUNT_H, p[1]); };
const nodeTip = k => nodePos(k).add(V3(0, NODE_TIP, 0));
const relayTip = () => { const r = relaySpot(); return V3(r.at[0], r.y + MAST, r.at[1]); };
const consoleTip = () => V3(HALL.at[0] + .45, CONSOLE_H, HALL.at[1] - 1.5);

// Move the nodes and the relay to their spots, recolour and relabel the links.
function placeAll() {
  if (!built) return;
  for (const h of HOUSES) {
    const o = nodeObjs[h.key], s = nodeSpot(h.key), p = nodePos(h.key);
    o.g.position.copy(p); o.g.rotation.y = Math.atan2(s.face[0], s.face[1]); o.mark.position.copy(p).add(V3(0, .75, 0));
    o.label.pos.copy(p).add(V3(0, 1.1, 0));
  }
  world.children.forEach(g => { if (g.userData.house) g.children.forEach(m => { if (m.userData.spot) m.visible = m.userData.spot !== st.spot[g.userData.house]; }); });
  const r = relaySpot(); relayObj.position.copy(V3(r.at[0], r.y, r.at[1])); relayObj.userData.mark.position.copy(V3(r.at[0], r.y + 5, r.at[1]));
  for (const s of RELAY_SPOTS) {
    const ok = s.key === 'E' || st.access[s.key]; spotRings[s.key].material.color.setHex(s === r ? 0xff7a2f : ok ? 0xffffff : 0xd9534f); debris[s.key].visible = !ok;
    s.label.e.textContent = `${s.key}${s === r ? ' · relay here' : ok ? '' : ' · not accessible'}`;
  }
  const set = (key, a, b, L) => { const o = linkObjs[key]; o.line.geometry.setFromPoints([a, b]); o.line.geometry.computeBoundingSphere(); o.line.material.color.setHex(marginColor(L.margin)); o.label.pos.copy(a).add(b).multiplyScalar(.5); o.label.e.textContent = `${sgn(L.margin)} dB · ${f0(L.d)} m · ${L.walls} wall${L.walls === 1 ? '' : 's'}`; o.label.e.style.borderColor = '#' + marginColor(L.margin).toString(16).padStart(6, '0'); };
  for (const h of HOUSES) set(h.key, nodeTip(h.key), relayTip(), linkNode(h.key));
  set('console', relayTip(), consoleTip(), linkConsole());
  for (const o of Object.values(linkObjs)) o.line.visible = st.links;
  if (Site.on) syncPanel();
}

/* ---------- scripted run (simulated time) ---------- */
const at = (dt, fn) => { st.queue.push({ t: st.t + dt, fn }); st.queue.sort((a, b) => a.t - b.t); };
const log = text => { st.log.push([st.t, text]); };
const ledName = { off: 'off', 'red-blink': 'blinking red: waiting for relay', 'blue-blink': 'blinking blue: relay acknowledged', blue: 'steady blue: console acknowledged', green: 'green: help is on the way' };
function hop(i, state, note) { st.hops[i].state = state; if (note !== undefined) st.hops[i].note = note; }
function pulse(a, b, dur, color, lost = false) { const s = sprite(color); s.scale.setScalar(.018); world.add(s); st.pulses.push({ s, a: a.clone(), b: b.clone(), t0: st.t, dur, lost }); }
function resetRun() {
  st.queue = []; st.log = []; st.t = 0; st.started = false; st.playing = false; st.quake = null; st.hold = null; st.laptop = null; st.packet = null; st.alertK = null; st.result = '';
  st.relayHas = st.consoleHas = null; reseed(st.seed);
  st.nodes = freshNodes(); st.hops = freshHops(); st.pulses.forEach(p => world.remove(p.s)); st.pulses = [];
}
function start() {
  resetRun(); st.started = true; const pga = INTENSITY[st.intensity];
  log(`Run seed ${st.seed}: the fading draws repeat with the same seed`);
  log(`Earthquake, intensity ${st.intensity} (PGA ≈ ${pga} g at the reference house, illustrative)`); st.quake = { t0: 0, dur: 8, pga };
  at(.4, () => HOUSES.forEach(h => {
    const n = st.nodes[h.key]; n.felt = pga * h.site;
    if (n.felt >= WAKE_G) { n.awake = true; log(`House ${h.key} node: the ICM-20948 wakes it on motion · felt ≈ ${n.felt.toFixed(3)} g`); }
    else log(`House ${h.key} node: ${n.felt.toFixed(3)} g is under the ${WAKE_G} g wake threshold (illustrative), it stays asleep`);
  }));
  at(8, () => { log('Shaking stops'); st.quake = null; });
  at(9, () => press(st.house, st.button));
}
// Step 3 onward: a survivor holds a button for 3 s, then the node sends.
function press(k, button) {
  const n = st.nodes[k]; st.hold = { k, button, t0: st.t };
  if (!n.awake) { n.awake = true; log(`House ${k} node wakes on the button (RTC GPIO)`); }
  log(`House ${k}: survivor holds ${button} for 3 s`);
  at(3, () => { st.hold = null; send(k, button); });
}
const RED = 0xff2a2a, BLUE = 0x2a6bff, GREEN = 0x2fb36b;
// One LoRa frame and its ACK, retried until the sender hears the ACK or gives up. Either frame can be lost: each gets the
// link budget of its own direction and its own fading draw. The receiver drops duplicates itself (got sees every copy).
function exchange(o, tryNo = 1) {
  if (o.done?.()) return;
  const up = o.up(), fu = fade(), okU = up.margin + fu >= 0;
  o.sent?.(tryNo, up, fu); pulse(o.a(), o.b(), o.dur, o.color, !okU);
  const again = () => {
    if (o.done?.()) return;
    if (tryNo < o.tries) { const w = o.waits[Math.min(tryNo, o.waits.length) - 1]; log(`${o.name}: no ACK, retry in ${w} s`); at(w, () => exchange(o, tryNo + 1)); }
    else o.gaveUp();
  };
  at(o.dur, () => {
    if (!okU) { o.lost?.(tryNo); log(`${o.name}: try ${tryNo} lost (margin ${sgn(up.margin)} dB, fade ${sgn(fu)} dB)`); again(); return; }
    o.got(tryNo, up, fu);
    const dn = o.down(), fd = fade(), okD = dn.margin + fd >= 0; pulse(o.b(), o.a(), o.dur, BLUE, !okD);
    at(o.dur, () => {
      if (okD) { o.acked?.(tryNo); return; }
      o.ackLost?.(tryNo); log(`${o.name}: the ACK for try ${tryNo} is lost (margin ${sgn(dn.margin)} dB, fade ${sgn(fd)} dB)`); again();
    });
  });
}
const rxText = (L, f) => `${dbm(L.prx + f)} dBm / ${sgn(L.snr + f)} dB`;
function send(k, button) {
  const n = st.nodes[k], L = linkNode(k), felt = n.felt, r = relaySpot();
  n.seq++; n.led = 'red-blink'; n.relayAck = n.consoleAck = false; st.hops = freshHops(); st.alertK = k; st.relayHas = st.consoleHas = null;
  const id = `${k}#${n.seq}`;
  st.packet = { 'Node ID': `KAL-N-${k}1 (emulated node)`, Sequence: n.seq, 'Spatial ID': `BRGY-${k}-GF-${st.spot[k].toUpperCase()}`, Status: button, 'Intensity / PGA': felt ? `${felt.toFixed(3)} g` : 'no shaking felt', Battery: '3.31 V (≈ 82 %, illustrative)', 'RSSI / SNR (estimate)': rxText(L, 0), 'Size · time on air': `${ALERT_BYTES} bytes · ≈ ${f0(toa(ALERT_BYTES) * 1000)} ms at SF9 BW125`, 'Sim time': `${f1(st.t)} s` };
  log(`House ${k} node sends ${button} (sequence ${n.seq}) · LED blinking red`);
  exchange({
    name: `House ${k} → relay ${r.key}`, up: () => linkNode(k), down: () => linkNode(k, true), a: () => nodeTip(k), b: relayTip, dur: .6, color: RED, tries: 5, waits: [2, 4, 8, 8],
    done: () => n.relayAck || n.consoleAck,
    // Once the console ACK has reached the node, a late retry no longer changes what the first hop shows.
    sent: (i, l, f) => n.consoleAck || hop(0, 'sent', `try ${i}: margin ${sgn(l.margin)} dB, fade ${sgn(f)} dB`), lost: () => n.consoleAck || hop(0, 'lost'),
    ackLost: () => n.consoleAck || hop(0, 'lost', 'the relay has it; its ACK was lost'),
    got: (i, l, f) => {
      if (st.packet) st.packet['RSSI / SNR (estimate)'] = rxText(l, f);
      if (st.relayHas === id) { log(`Relay ${r.key} hears sequence ${n.seq} again (try ${i}): it ACKs again and does not forward a second copy`); return; }
      st.relayHas = id; log(`Relay ${r.key} receives the alert (try ${i}, ≈ ${dbm(l.prx + f)} dBm with the fade), stores it and sends an ACK`);
      at(.6, () => forward(k, id)); // store and forward: the relay forwards after its ACK, whether or not the node hears it
    },
    acked: () => { n.relayAck = true; if (!n.consoleAck) n.led = 'blue-blink'; hop(0, 'ack'); log(`House ${k} node: relay ACK · LED blinking blue`); },
    gaveUp: () => {
      if (st.relayHas === id) { log(`House ${k} node: no ACK heard after 5 tries, but the relay has the alert and forwards it`); return; }
      hop(0, 'lost'); log(`No ACK after 5 tries: no link from House ${k} to spot ${r.key}. Pick another relay spot (Auto order P1 → P2 → H → E).`); st.result = 'failed'; st.playing = false;
    },
  });
}
// Relay → console, then the console's ACK back to the node and, after the operator's decision, the help message.
function forward(k, id) {
  const n = st.nodes[k];
  exchange({
    name: 'Relay → console', up: () => linkConsole(), down: () => linkConsole(true), a: relayTip, b: consoleTip, dur: .8, color: RED, tries: 5, waits: [2, 2, 4, 4],
    sent: (i, l) => hop(1, 'sent', `try ${i}: margin ${sgn(l.margin)} dB`), lost: () => hop(1, 'lost'), ackLost: () => hop(1, 'lost', 'the console has it; its ACK was lost'),
    got: i => {
      if (st.consoleHas === id) { log(`Console hears the alert again (try ${i}): it ACKs again; the dashboard shows it once`); return; }
      st.consoleHas = id; log('Console receives the alert · USB serial to the laptop · console sends its ACK'); hop(2, 'sent', 'USB serial');
      at(.2, () => { st.laptop = { k, button: st.packet?.Status, t: st.t }; hop(2, 'ack', 'shown on the dashboard'); log('Laptop: the alert is on the dashboard'); });
      at(5.2, () => dispatch(k));
    },
    acked: () => {
      hop(1, 'ack'); log(`Relay: console ACK received · passing it on to House ${k}`);
      toNode(k, 'console ACK', BLUE, () => { n.consoleAck = true; n.led = 'blue'; if (st.hops[0].state !== 'ack') hop(0, 'ack', 'confirmed by the console ACK'); log(`House ${k} node: console ACK · LED steady blue`); });
    },
    gaveUp: () => {
      if (st.consoleHas === id) { hop(1, 'sent', 'the console has it; no ACK heard'); log('Relay: no console ACK heard after 5 tries, but the console has the alert'); return; }
      hop(1, 'lost'); log('Relay: no ACK from the console after 5 tries. The alert stays stored in the relay.'); st.result = 'failed'; st.playing = false;
    },
  });
}
// A message from the relay to the node, which confirms it with a short ACK. onGot runs once, when the node first hears it.
function toNode(k, what, color, onGot, onEnd) {
  let heard = false, confirmed = false; const r = relaySpot();
  exchange({
    name: `Relay ${r.key} → House ${k} (${what})`, up: () => linkNode(k, true), down: () => linkNode(k), a: relayTip, b: () => nodeTip(k), dur: .6, color, tries: 4, waits: [2, 4, 4],
    done: () => confirmed,
    got: () => { if (!heard) { heard = true; onGot(); } },
    acked: () => { confirmed = true; onEnd?.(true); },
    gaveUp: () => { log(`Relay: House ${k} node did not confirm the ${what} after 4 tries${heard ? ' (it did hear it)' : ''}`); onEnd?.(heard); },
  });
}
function dispatch(k) {
  const n = st.nodes[k]; let atRelay = false;
  log('Operator dispatches a response team'); hop(3, 'sent');
  const end = () => { st.result = 'done'; st.playing = false; };
  exchange({
    name: 'Console → relay (help)', up: () => linkConsole(true), down: () => linkConsole(), a: consoleTip, b: relayTip, dur: .8, color: GREEN, tries: 5, waits: [2, 2, 4, 4],
    got: () => {
      if (atRelay) { log('Relay hears the help message again: it ACKs again and sends it on once'); return; } atRelay = true;
      at(.8, () => toNode(k, 'help message', GREEN, () => { n.led = 'green'; hop(3, 'ack'); log(`House ${k} node: help is on the way · LED green`); },
        heard => { if (!heard) { hop(3, 'lost', 'the team is on its way; the node did not hear it'); log(`House ${k} node did not get the help message; the response team is still on its way`); } end(); }));
    },
    gaveUp: () => {
      if (atRelay) { log('Console: no ACK heard for the help message, but the relay has it'); return; }
      hop(3, 'lost', 'the team is on its way; the relay did not hear it'); log('Console: the relay did not get the help message; the response team is still on its way'); end();
    },
  });
}
function advance(dt) { const end = st.t + dt; while (st.queue.length && st.queue[0].t <= end) { const e = st.queue.shift(); st.t = e.t; e.fn(); } st.t = end; }
function play() { if (!st.started || st.result) start(); st.playing = true; }
function step() { if (!st.started || st.result) { start(); return; } const e = st.queue.shift(); if (e) { st.t = e.t; e.fn(); } }

/* ---------- interface: side panel, Data flow page, Survivor UI, labels ---------- */
const css = `
#site-panel{display:flex;flex-direction:column;gap:12px;padding:12px 14px;overflow-y:auto;overflow-x:hidden;min-height:0;font-size:13px}#site-panel[hidden]{display:none}
#site-panel h3{margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut)}
#site-panel section[hidden]{display:none}#site-panel label{display:flex;align-items:center;gap:6px;margin:3px 0;white-space:nowrap}#site-panel select{font:inherit;font-size:12px;background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:3px 5px;flex:1;min-width:0}
#site-panel .row{display:flex;flex-wrap:wrap;gap:4px;align-items:center}#site-panel button{border:1px solid var(--line);background:none;color:var(--tx);border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}#site-panel button.on{background:#c2410c;border-color:#c2410c;color:#fff}
#site-panel .status,#site-panel .note{font-size:12px;color:var(--mut)}#site-panel .lg{display:grid;grid-template-columns:auto 1fr;gap:3px 8px;font-size:12px;align-items:center}#site-panel .lg i{width:22px;height:4px;border-radius:2px;display:inline-block}
#site-info:empty{display:none}#site-info{border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px}#site-info b{display:block;margin-bottom:4px}
#app.site-mode .ttl{background:rgba(16,22,29,.72);border-radius:10px;padding:8px 10px;color:#e7ecf2}#app.site-mode #node-subtitle{color:#cfd8e3}
#site-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1}#site-labels[hidden]{display:none}
.site-label{position:absolute;left:0;top:0;transform:translate(-50%,-50%);white-space:nowrap;font:600 11px/1.2 system-ui;color:#fff;background:rgba(16,22,29,.72);border-radius:6px;padding:2px 6px;border:1px solid transparent}
.site-label.link{font-weight:500;font-size:10px;border-width:1px 1px 1px 4px}.site-label.spot{background:rgba(255,122,47,.92);color:#111}.site-label.house{font-size:12px}.site-label.node{font-weight:500;font-size:10px}
.site-page{position:absolute;inset:0;z-index:24;overflow:auto;background:var(--panel);padding:18px 22px;box-sizing:border-box;font-size:13px}.site-page[hidden]{display:none}.site-page h2{margin:0 0 4px;font-size:18px}.site-page .sub{margin:0 0 14px;color:var(--mut);font-size:12px}
.hops{display:grid;grid-template-columns:minmax(76px,auto) minmax(64px,1fr) minmax(76px,auto) minmax(64px,1fr) minmax(76px,auto) minmax(64px,1fr) minmax(76px,auto);align-items:center;gap:6px;margin-bottom:10px}.hops .dev{border:1px solid var(--line);border-radius:10px;padding:10px 8px;text-align:center;font-weight:600}.hops .dev small{display:block;font-weight:400;color:var(--mut);margin-top:3px}
.hops .arrow{display:flex;flex-direction:column;justify-content:center;align-items:center;font-size:11px;color:var(--mut);text-align:center}.hops .arrow::before{content:"";display:block;width:100%;height:2px;background:var(--line);margin-bottom:4px}
.badge-st{display:inline-block;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:600;color:#fff;background:#5f6b7d}.badge-st.sent{background:#e0a021;color:#111}.badge-st.ack{background:#1f5fe0}.badge-st.lost{background:#b52b27}
.flow-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:16px}.flow-cols dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0}.flow-cols dt{color:var(--mut)}.flow-cols dd{margin:0}
.flow-cols ol{margin:0;padding-left:0;list-style:none;font-size:12px;max-height:340px;overflow:auto}.flow-cols li{padding:3px 0;border-bottom:1px solid var(--line)}.flow-cols li time{color:var(--mut);margin-right:8px;font-variant-numeric:tabular-nums}
.help-row{margin:4px 0 16px;font-size:12px}
.lidp{max-width:520px;margin:10px 0 14px;background:#3a4a55;border-radius:18px;padding:18px;color:#fff;box-shadow:inset 0 0 0 3px #22303a}
.lidp .leds{display:flex;gap:18px;align-items:center;margin-bottom:16px;font-size:12px}.lidp .led{width:18px;height:18px;border-radius:50%;background:#c6d2d8;display:inline-block;vertical-align:middle;margin-right:6px;box-shadow:inset 0 -2px 3px rgba(0,0,0,.35)}
.led.red,.led.red-blink{background:#ff2a2a;box-shadow:0 0 10px #ff2a2a}.led.blue,.led.blue-blink{background:#2a6bff;box-shadow:0 0 10px #2a6bff}.led.green{background:#2aff6a;box-shadow:0 0 10px #2aff6a}.led.red-blink,.led.blue-blink{animation:legend-blink 1.4s ease-in-out infinite}
.lidp .btns{display:flex;gap:14px;flex-wrap:wrap}.sbtn{position:relative;width:110px;height:110px;border-radius:50%;border:0;cursor:pointer;font:700 13px/1.1 system-ui;color:#111;touch-action:none;user-select:none}
.sbtn svg{position:absolute;inset:-8px;width:126px;height:126px;pointer-events:none;transform:rotate(-90deg)}.sbtn circle{fill:none;stroke:#fff;stroke-width:5;stroke-dasharray:377;stroke-dashoffset:377}
.sbtn.safe{background:#2fb36b}.sbtn.help{background:#f2c230}.sbtn.trap{background:#c8312a;color:#fff}.sbtn:disabled{opacity:.45;cursor:not-allowed}.guard{margin-top:6px;font-size:12px;display:flex;gap:6px;align-items:center}
.sv-legend{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 14px;font-size:12px;max-width:520px}.sv-legend span{display:flex;align-items:center;gap:7px}.sv-legend i{width:9px;height:9px;border-radius:50%;display:inline-block;flex-shrink:0}.sv-legend i.blink{animation:legend-blink 1.4s ease-in-out infinite}
#site-quake{position:absolute;top:12px;right:12px;z-index:3;background:#b52b27;color:#fff;font:700 13px/1 system-ui;letter-spacing:.06em;padding:7px 12px;border-radius:999px;pointer-events:none}#site-quake[hidden]{display:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media(prefers-reduced-motion:reduce){.led.red-blink,.led.blue-blink,.sv-legend i.blink{animation:none}}
@media(max-width:760px){#site-quake{top:auto;bottom:64px;right:auto;left:12px}.hops{grid-template-columns:1fr}.hops .arrow{padding:2px 0}.sv-legend{grid-template-columns:1fr}.flow-cols{grid-template-columns:1fr}.sbtn{width:88px;height:88px}.sbtn svg{width:104px;height:104px}.site-page{padding:12px}}`;
document.head.append(Object.assign(el('style'), { textContent: css }));
const app = $('#app'), aside = $('aside');
const labelLayer = el('div'); labelLayer.id = 'site-labels'; labelLayer.hidden = true; stage.insertBefore(labelLayer, $('#tags'));
const quakeTag = el('div', '', 'SHAKING'); quakeTag.id = 'site-quake'; quakeTag.hidden = true; quakeTag.setAttribute('role', 'status'); stage.append(quakeTag);
const calm = matchMedia('(prefers-reduced-motion: reduce)'); // no shaking camera and no blinking for people who asked for less motion
const panel = el('div'); panel.id = 'site-panel'; panel.hidden = true; aside.append(panel);
const opt = (v, t, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`;
panel.innerHTML = `
<section data-in="control dataflow"><h3>Run</h3><div class="row"><button data-act="play">Play</button><button data-act="pause">Pause</button><button data-act="step">Step</button><button data-act="reset">Reset</button></div>
 <div class="row" style="margin-top:6px">Speed <button data-speed="0.5">0.5×</button><button data-speed="1">1×</button><button data-speed="2">2×</button></div><p class="status" id="site-status"></p>
 <p class="note">Space plays or pauses. Run seed ${st.seed}: the same seed gives the same run.</p><p class="sr" id="site-live" aria-live="polite"></p></section>
<section data-in="control dataflow"><h3>Scenario</h3>
 <label>Survivor in <select data-set="house">${HOUSES.map(h => opt(h.key, 'House ' + h.key, st.house)).join('')}</select></label>
 <label>Button <select data-set="button">${BUTTONS.map(b => opt(b, b, st.button)).join('')}</select></label>
 <label>Intensity <select data-set="intensity">${Object.keys(INTENSITY).map(k => opt(k, `${k} · PGA ${INTENSITY[k]} g`, st.intensity)).join('')}</select></label>
 <p class="note">Intensity → PGA and the ${WAKE_G} g wake threshold are illustrative (PHIVOLCS PEIS read as ≈ MMI bands); the wake duration comes from a shake test.</p></section>
<section data-in="placement"><h3>Node spot, one node per house</h3>${HOUSES.map(h => `<label>House ${h.key} <select data-house="${h.key}">${NODE_SPOTS.map(s => opt(s.key, s.name, st.spot[h.key])).join('')}</select></label>`).join('')}
 <p class="note">Mounting height ⚠️ not set (reach range, BP 344); drawn at ${MOUNT_H} m.</p></section>
<section data-in="placement control dataflow"><h3>Relay mast spot</h3><label>Spot <select data-set="relayPick">${opt('auto', 'Auto (P1 → P2 → H → E)', 'auto')}${RELAY_SPOTS.map(s => opt(s.key, s.name, '')).join('')}</select></label>
 ${['P1', 'P2', 'H'].map(k => `<label><input type="checkbox" data-access="${k}" checked> ${k} accessible</label>`).join('')}<p class="status" id="site-relay"></p></section>
<section data-in="control dataflow"><h3>Show</h3><label><input type="checkbox" data-show="links" checked> Links</label><label><input type="checkbox" data-show="labels" checked> Labels</label></section>
<section data-in="placement control"><h3>Legend</h3><div class="lg"><i style="background:#2fb36b"></i>Link margin ≥ ${FADE_MARGIN} dB (the fading margin wanted)<i style="background:#e0a021"></i>0–${FADE_MARGIN} dB: works, little room for fading<i style="background:#d9534f"></i>below 0 dB: most packets lost</div>
 <div class="lg" style="margin-top:6px"><i style="background:#ff2a2a;height:9px;width:9px;border-radius:50%"></i>Pulse: alert<i style="background:#2a6bff;height:9px;width:9px;border-radius:50%"></i>Pulse: ACK<i style="background:#2fb36b;height:9px;width:9px;border-radius:50%"></i>Pulse: help message · a pulse that fades halfway was lost</div>
 <p class="note">Illustrative budget at 915 MHz: free-space loss up to the two-ray breakpoint (4·hT·hR/λ, from the antenna heights), then n = ${N_FAR}; + ${WALL_DB} dB per concrete wall; − cable loss at each end (node ${CABLE.node}, relay ${CABLE.relay}, console ${CABLE.console} dB, estimates); against SX1262 SF9 BW125 ≈ ${dbm(SENS)} dBm. TX: node and console ${TX.node} dBm (S3-05 radio sheet, assumed), relay ${TX.relay} dBm (≈ 200 mW EIRP with its 8 dBi antenna); antennas ${GAIN.node} / ${GAIN.relay} / ${GAIN.console} dBi (parts register). Fading: random normal, σ = ${FADE_SIGMA} dB. Street-level relay spots count every wall on the way.
 Distances between groups are shortened on screen; labels show the assumed plan distances. Timing is not to scale: pulses are slowed down to be seen (an alert is ≈ ${f0(toa(ALERT_BYTES) * 1000)} ms on air, an ACK ≈ ${f0(toa(ACK_BYTES) * 1000)} ms) and the waits are shortened. Nodes drawn ${BIG.node}×, console ${BIG.console}× size. Click a link, a node or the laptop.</p></section>
<section id="site-info" data-in="placement control dataflow"></section>`;
panel.addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act, sp = e.target.closest('[data-speed]')?.dataset.speed;
  if (a === 'play') play(); else if (a === 'pause') st.playing = false; else if (a === 'step') { st.playing = false; step(); } else if (a === 'reset') resetRun();
  if (sp) st.speed = Number(sp);
  syncPanel();
});
panel.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set) st[t.dataset.set] = t.value; if (t.dataset.house) st.spot[t.dataset.house] = t.value;
  if (t.dataset.access) st.access[t.dataset.access] = t.checked; if (t.dataset.show) st[t.dataset.show] = t.checked;
  // A hand-picked relay spot that becomes unreachable falls back to Auto.
  if (t.dataset.access && !t.checked && st.relayPick === t.dataset.access) {
    st.relayPick = 'auto'; panel.querySelector('[data-set="relayPick"]').value = 'auto';
    info(`<b>Spot ${t.dataset.access} is not accessible</b>The relay goes back to Auto (P1 → P2 → H → E).`);
  }
  placeAll();
});
// Space plays or pauses the run on the simulation pages (not while a control has focus).
addEventListener('keydown', e => {
  if (e.key !== ' ' || e.repeat || !Site.on || !['placement', 'control', 'dataflow'].includes(view) || e.target.closest?.('button, input, select, textarea, a, summary')) return;
  e.preventDefault(); if (st.playing) st.playing = false; else play(); syncPanel();
});
const worstLink = () => Math.min(linkConsole().margin, linkConsole(true).margin, ...HOUSES.flatMap(h => [linkNode(h.key).margin, linkNode(h.key, true).margin]));
let liveSaid = '';
function syncPanel() {
  panel.querySelectorAll('[data-speed]').forEach(b => { const on = Number(b.dataset.speed) === st.speed; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const pb = panel.querySelector('[data-act="play"]'); pb.classList.toggle('on', st.playing); pb.setAttribute('aria-pressed', String(st.playing));
  panel.querySelectorAll('[data-set="relayPick"] option').forEach(o => { if (RELAY_SPOTS.some(s => s.key === o.value)) o.disabled = o.value !== 'E' && !st.access[o.value]; });
  const r = relaySpot(), L = linkConsole(), worst = worstLink();
  $('#site-relay').textContent = `Relay at ${r.name}${st.relayPick === 'auto' ? ' (Auto)' : ''} · to the console ${sgn(L.margin)} dB` +
    (worst < FADE_MARGIN ? ` · ⚠️ weakest link ${sgn(worst)} dB, under the ${FADE_MARGIN} dB fading margin` : '');
  const last = st.log[st.log.length - 1];
  $('#site-status').textContent = `t = ${f1(st.t)} s · ${st.playing ? 'playing' : st.result === 'done' ? 'done' : st.result === 'failed' ? 'stopped: no link' : st.started ? 'paused' : 'ready'}${last ? ' · ' + last[1] : ''}`;
  // Screen readers hear each new event once, not the running clock.
  if (last && last[1] !== liveSaid) { liveSaid = last[1]; $('#site-live').textContent = last[1]; }
}
function info(html) { $('#site-info').innerHTML = html; }
function linkInfo(L) {
  const s = L.walls === 1 ? '' : 's';
  return `<b>${L.from} → ${L.to}</b>Plan distance (assumed) ${f0(L.d)} m · antennas at ${f1(L.hT)} m and ${f1(L.hR)} m · two-ray breakpoint 4·hT·hR/λ ≈ ${f0(L.bp)} m<br>` +
    `Path loss: free space to ${f0(Math.min(L.d, L.bp))} m ${f1(L.fs)} dB${L.far ? ` + beyond the breakpoint ${10 * N_FAR}·log10(${f0(L.d)} / ${f0(L.bp)}) = ${f1(L.far)} dB` : ''} + ${L.walls} concrete wall${s} × ${WALL_DB} dB = ${f1(L.pl)} dB<br>` +
    `EIRP ${f1(L.eirp)} dBm (TX ${TX[L.tx]} dBm − cable ${CABLE[L.tx]} dB + ${GAIN[L.tx]} dBi) · receive antenna ${GAIN[L.rx]} dBi − cable ${CABLE[L.rx]} dB<br>` +
    `Received ≈ ${dbm(L.prx)} dBm · margin ${sgn(L.margin)} dB over ${dbm(SENS)} dBm (${FADE_MARGIN} dB wanted for fading) · SNR ≈ ${sgn(L.snr)} dB<br>` +
    `Fading in the run: random normal, σ = ${FADE_SIGMA} dB, seed ${st.seed}.<br><i>Illustrative, not a radio survey.</i>`;
}
// Both directions of a link: the reverse one has the other end's TX power.
const pairInfo = (a, b) => `${linkInfo(a)}<br><br>${linkInfo(b)}`;

// Data flow page
const flow = el('div', 'site-page'); flow.id = 'site-flow'; flow.hidden = true; stage.append(flow);
flow.innerHTML = `<h2>Data flow</h2><p class="sub" data-f="sub"></p><div class="hops" data-f="hops"></div><p class="help-row" data-f="help"></p>
 <div class="flow-cols"><div><h3>Packet <small class="sub">(emulated node, not a real device)</small></h3><div data-f="packet"></div></div><div><h3>Event log</h3><ol data-f="log"></ol></div></div>`;
const fpart = Object.fromEntries([...flow.querySelectorAll('[data-f]')].map(e => [e.dataset.f, e]));
const setHTML = (e, h) => { if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } }; // only touch what changed
const BADGE = { pending: '… pending', sent: '→ sent', ack: '✓ ACK', lost: '✕ lost' };
let logRef = null, logShown = 0;
// Updated in place, so the event log keeps its scroll and the page does not flicker.
function renderFlow() {
  const k = st.alertK || st.hold?.k || st.house, h = st.hops, r = relaySpot();
  const badge = s => `<span class="badge-st ${s}">${BADGE[s]}</span>`;
  const arrow = (i, x) => `<div class="arrow">${badge(h[i].state)}<span>${x}${h[i].note ? ' · ' + h[i].note : ''}</span></div>`;
  setHTML(fpart.sub, `Simulated · sim time ${f1(st.t)} s · relay at ${r.key} · one alert from House ${k} · seed ${st.seed}. Hop states: … pending · → sent · ✓ ACK · ✕ lost.`);
  setHTML(fpart.hops, `<div class="dev">Node<small>House ${k} · ${ledName[st.nodes[k].led]}</small></div>${arrow(0, 'LoRa 915 MHz')}<div class="dev">Relay<small>spot ${r.key}</small></div>${arrow(1, 'LoRa 915 MHz')}<div class="dev">Console<small>barangay hall</small></div>${arrow(2, 'USB serial')}<div class="dev">Laptop<small>dashboard</small></div>`);
  setHTML(fpart.help, `${badge(h[3].state)} ${h[3].name}${h[3].note ? ' · ' + h[3].note : ''}`);
  setHTML(fpart.packet, st.packet ? `<dl>${Object.entries(st.packet).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>` : '<p class="sub">No alert sent yet. Press Play (Simulation control) or hold a button in Interfaces → Survivor UI.</p>');
  const ol = fpart.log;
  if (logRef !== st.log) { logRef = st.log; logShown = 0; ol.replaceChildren(); }
  if (!st.log.length) { if (!ol.children.length) ol.append(el('li', 'empty', 'Nothing yet.')); return; }
  ol.querySelector('.empty')?.remove();
  for (; logShown < st.log.length; logShown++) { const [t, x] = st.log[logShown], li = el('li'); li.append(el('time', '', f1(t) + ' s'), document.createTextNode(x)); ol.prepend(li); }
}

// Survivor UI page: the node lid's front panel
const surv = el('div', 'site-page'); surv.id = 'survivor-ui'; surv.hidden = true; stage.append(surv);
let uiHouse = 'B', uiHold = null, guardUp = false;
surv.innerHTML = `<h2>Survivor UI · node front panel</h2><p class="sub">Shares its state with the real-world simulation: holding a button here sends from that house's node and runs the rest of the flow.</p>
 <label>Node in <select id="sv-house">${HOUSES.map(h => opt(h.key, 'House ' + h.key, uiHouse)).join('')}</select></label>
 <div class="lidp"><div class="leds"><span><span class="led" id="sv-rgb"></span>Status</span><span><span class="led" id="sv-low"></span>Low battery</span></div>
  <div class="btns">${[['SAFE', 'safe'], ['NEED HELP', 'help'], ['TRAPPED', 'trap']].map(([b, c]) => `<button type="button" class="sbtn ${c}" data-btn="${b}"><svg viewBox="0 0 126 126"><circle cx="63" cy="63" r="60"/></svg>${b}</button>`).join('')}</div>
  <label class="guard"><input type="checkbox" id="sv-guard"> TRAPPED guard lifted</label></div>
 <p id="sv-state" class="sub" aria-live="polite"></p><div id="sv-legend"></div>`;
$('#sv-legend').innerHTML = `<div class="sv-legend">${$('#light-legend').innerHTML}</div>`;
$('#sv-house').onchange = e => { uiHouse = e.target.value; };
$('#sv-guard').onchange = e => { guardUp = e.target.checked; };
surv.querySelectorAll('[data-btn]').forEach(b => {
  const hold = () => { if (!b.disabled && uiHold?.b !== b) uiHold = { b, button: b.dataset.btn, t0: performance.now() }; };
  const stop = () => { if (uiHold?.b === b) { uiHold = null; b.querySelector('circle').style.strokeDashoffset = 377; } };
  b.addEventListener('pointerdown', e => { try { b.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } hold(); });
  b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('lostpointercapture', stop);
  // Keyboard: hold Space or Enter for 3 s.
  b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); hold(); } });
  b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') stop(); }); b.addEventListener('blur', stop);
});
function uiSend(k, button) {
  if (st.result || !st.started) { resetRun(); st.started = true; }
  st.queue = []; st.hold = null; // a new alert replaces the scripted one
  st.nodes[k].awake = true; log(`Survivor UI: House ${k}, ${button} held 3 s`); send(k, button); st.playing = true;
}
function renderSurvivor() {
  const n = st.nodes[uiHouse]; $('#sv-rgb').className = 'led ' + (n.led === 'off' ? '' : n.led);
  surv.querySelector('[data-btn="TRAPPED"]').disabled = !guardUp;
  const say = `House ${uiHouse} node · ${n.awake ? 'awake' : 'asleep'} · status LED ${ledName[n.led]}${st.hold?.k === uiHouse ? ` · survivor holding ${st.hold.button}` : ''}`;
  if ($('#sv-state').textContent !== say) $('#sv-state').textContent = say; // set only on change, so it is announced once
  surv.querySelectorAll('[data-btn]').forEach(b => {
    let p = 0;
    if (uiHold?.b === b) p = (performance.now() - uiHold.t0) / 3000;
    else if (st.hold?.k === uiHouse && st.hold.button === b.dataset.btn) p = (st.t - st.hold.t0) / 3;
    b.querySelector('circle').style.strokeDashoffset = String(377 * (1 - Math.min(1, p)));
  });
  if (uiHold && performance.now() - uiHold.t0 >= 3000) { const { button } = uiHold; uiHold = null; uiSend(uiHouse, button); }
}

// Laptop screen: drawn read-only from the dashboard's text, plus the simulation's own line.
let screenAt = 0;
function drawScreen() {
  const c = screenTex.image, g = c.getContext('2d'), txt = s => $(s)?.textContent.trim() || '—';
  g.fillStyle = '#0f1720'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#ff7a2f'; g.fillRect(0, 0, c.width, 34);
  g.fillStyle = '#fff'; g.font = '600 18px system-ui'; g.fillText('KALASAG · BDRRMC dashboard', 14, 23);
  g.font = '15px system-ui'; g.fillStyle = '#cfd8e3';
  [['Open incidents', txt('#incident-count')], ['Relay', txt('#relay-health')], ['Incident', txt('#incident-title')], ['Severity', txt('#incident-severity')], ['Acknowledgement', txt('#incident-ack')], ['Dispatch', txt('#incident-dispatch')]]
    .forEach(([a, b], i) => { g.fillStyle = '#8b97ab'; g.fillText(a, 14, 66 + i * 30); g.fillStyle = '#e7ecf2'; g.fillText(b.slice(0, 34), 190, 66 + i * 30); });
  g.fillStyle = st.laptop ? '#d9534f' : '#2b3a48'; g.fillRect(0, c.height - 44, c.width, 44); g.fillStyle = '#fff'; g.font = '600 15px system-ui';
  g.fillText(st.laptop ? `SIM · ${st.laptop.button} · House ${st.laptop.k} node · ${f1(st.laptop.t)} s` : 'SIM · waiting for alerts', 14, c.height - 17);
  screenTex.needsUpdate = true;
}

/* ---------- clicks in the scene ---------- */
const ray = new T.Raycaster(), mp = new T.Vector2(); ray.params.Line.threshold = 6;
let down = null;
cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
cv.addEventListener('pointerup', e => {
  if (!Site.on || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
  const b = cv.getBoundingClientRect(); mp.set((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(mp, cam); ray.params.Line.threshold = Math.max(3, cam.position.length() * .012);
  // A node, the relay or the laptop wins over a link line passing close by.
  const hits = ray.intersectObjects(pickables.filter(o => o.visible), false), hit = (hits.find(h => !h.object.isLine) || hits[0])?.object.userData.pick; if (!hit) return;
  if (hit === 'laptop') { window.Nav?.go('#/interfaces/dashboard'); return; }
  if (hit === 'relay') { const r = relaySpot(); info(`<b>Relay tower at ${r.name}</b>Antenna tip ≈ ${f1(relayH())} m above the street${r.y ? ` (mast on a ${r.y} m roof)` : ''}. ${r.ground ? 'Street-level spot: links count every wall on the way.' : 'Links count only the walls of the house they leave.'}<br>${pairInfo(linkConsole(), linkConsole(true))}`); return; }
  const [kind, k] = hit.split(':');
  if (kind === 'link') info(k === 'console' ? pairInfo(linkConsole(), linkConsole(true)) : pairInfo(linkNode(k), linkNode(k, true)));
  if (kind === 'node') { const n = st.nodes[k]; info(`<b>House ${k} node</b>${nodeSpot(k).name} · height ⚠️ not set (drawn at ${MOUNT_H} m)<br>${n.awake ? `Awake · felt ≈ ${n.felt.toFixed(3)} g` : 'Asleep'} · LED ${ledName[n.led]}<br>${pairInfo(linkNode(k), linkNode(k, true))}`); }
});

/* ---------- per-frame update ---------- */
const LED_HEX = { off: 0xc6d2d8, 'red-blink': 0xff2a2a, 'blue-blink': 0x2a6bff, blue: 0x2a6bff, green: 0x2aff6a };
const tmp = new T.Vector3();
let flowAt = 0, view = null;
function update(dt) {
  if (st.playing) advance(dt * st.speed);
  const now = performance.now();
  if (!surv.hidden) renderSurvivor();
  if (!Site.on) return;
  // earthquake: the whole site shakes, the houses sway a little on their own (a banner only, under reduced motion)
  quakeTag.hidden = !st.quake; if (st.quake) quakeTag.textContent = `SHAKING · intensity ${st.intensity}`;
  const q = st.playing && !calm.matches && st.quake, a = q ? Math.max(0, q.pga * 6 * Math.min(1, st.t - q.t0, (q.t0 + q.dur - st.t) / 1.5)) : 0;
  world.position.set(a ? (Math.random() - .5) * a : 0, a ? (Math.random() - .5) * a * .5 : 0, a ? (Math.random() - .5) * a : 0);
  world.children.forEach(g => { if (g.userData.house) g.rotation.z = a ? Math.sin(now / 90 + g.position.x) * a * .004 : 0; });
  // LEDs: model lens and the marker above each node
  const blinkOn = calm.matches || (now % 1400) < 700;
  for (const h of HOUSES) {
    const n = st.nodes[h.key], o = nodeObjs[h.key], hex = LED_HEX[n.led], lit = n.led !== 'off' && (!n.led.endsWith('blink') || blinkOn);
    if (o.mats.rgb) { o.mats.rgb.color.setHex(lit ? hex : 0xc6d2d8); o.mats.rgb.emissive.setHex(lit ? hex : 0); o.mats.rgb.emissiveIntensity = lit ? 1.4 : 0; }
    o.mark.material.color.setHex(lit ? hex : n.awake ? 0xffffff : 0x8b97ab);
    o.label.e.textContent = `House ${h.key} node · ${n.awake ? (n.felt ? n.felt.toFixed(3) + ' g' : 'awake') : 'asleep'}`;
  }
  // packet pulses along the links
  st.pulses = st.pulses.filter(p => {
    const k = (st.t - p.t0) / p.dur;
    if (k >= 1 || k < 0) { world.remove(p.s); return false; }
    p.s.position.lerpVectors(p.a, p.b, p.lost ? Math.min(k, .55) : k); p.s.material.opacity = p.lost && k > .55 ? 1 - (k - .55) / .45 : 1; return true;
  });
  // labels
  labelLayer.hidden = !st.labels; if (st.labels) {
    const W = stage.clientWidth, H = stage.clientHeight;
    for (const l of labels) {
      if (l.e.classList.contains('link') && !st.links) { l.e.style.display = 'none'; continue; }
      tmp.copy(l.pos).add(world.position).project(cam);
      const on = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1; l.e.style.display = on ? '' : 'none';
      if (on) l.e.style.transform = `translate(-50%,-50%) translate(${Math.round((tmp.x + 1) / 2 * W)}px,${Math.round((1 - tmp.y) / 2 * H)}px)`;
    }
  }
  if (now - screenAt > 500) { screenAt = now; drawScreen(); }
  if (now - flowAt > 200) { flowAt = now; syncPanel(); if (!flow.hidden) renderFlow(); }
}

/* ---------- viewpoints ---------- */
const VIEWS = [['overview', 'Whole site'], ['houses', 'Houses'], ['A', 'House A'], ['B', 'House B'], ['C', 'House C'], ['relay', 'Relay'], ['hall', 'Barangay hall']];
function frame(v) {
  const k = v[0]; let pos, look;
  if (k === 'overview') { look = V3(-2, 0, -8); pos = V3(18, 80, 92); }
  else if (k === 'houses') { look = V3(0, 2, 0); pos = V3(4, 18, 40); }
  else if (HOUSES.some(h => h.key === k)) { look = nodePos(k); pos = look.clone().add(V3(4, 2.2, 9)); }
  else if (k === 'relay') { const r = relaySpot(); look = V3(r.at[0], r.y + 2.2, r.at[1]); pos = look.clone().add(V3(6, 2.5, 11)); }
  else { look = V3(HALL.at[0], .9, HALL.at[1] - 1.5); pos = look.clone().add(V3(1.2, 1.1, 3.4)); }
  return { pos, look, dist: pos.distanceTo(look), range: [-1e9, 1e9] };
}

const Site = window.Site = {
  on: false, viewpoints: VIEWS, frame, update,
  apply(on) {
    if (on) {
      if (!built) build();
      this.on = true; sepT = xrT = 0;
      root.visible = relayRoot.visible = consoleRoot.visible = wall.visible = floor.visible = grid.visible = false;
      Object.values(window.Measured?.views || {}).forEach(v => { v.group.visible = false; });
      site.visible = true; labelLayer.hidden = !st.labels; app.classList.add('site-mode');
      sel = null; activeParts = []; activePick = []; renderPartList([]);
      $('#node-title').textContent = 'KALASAG · real-world simulation';
      $('#node-subtitle').textContent = 'Three houses, one node each · relay mast spots P1, P2, H, E · console at the barangay hall · 1 unit = 10 cm, gaps shortened';
      $('#cap').style.display = 'none'; cam.far = 3000; cam.updateProjectionMatrix();
      placeAll(); buildViewpoints(); setFree(true); goTo(currentVp(), true);
    } else if (this.on) {
      this.on = false; site.visible = false; labelLayer.hidden = quakeTag.hidden = true; app.classList.remove('site-mode');
    }
  },
  view(name) {
    view = name;
    panel.hidden = !(this.on && name);
    panel.querySelectorAll('section[data-in]').forEach(s => { s.hidden = !s.dataset.in.split(' ').includes(name); });
    flow.hidden = !(this.on && name === 'dataflow'); if (!flow.hidden) renderFlow();
    surv.hidden = name !== 'survivor'; if (!surv.hidden) renderSurvivor();
    if (this.on) syncPanel();
  },
  state: st, links: () => ({ ...Object.fromEntries(HOUSES.map(h => [h.key, linkNode(h.key)])), console: linkConsole() }), relaySpot, play, step, reset: resetRun,
};
})();
