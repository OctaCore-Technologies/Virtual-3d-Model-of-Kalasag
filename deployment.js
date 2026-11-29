/* Real-world simulation: survivor nodes, four relay mast spots and the console beside the BDRRMC laptop at the barangay
   hall, with a scripted run in simulated time. Two scenes: three two-storey concrete houses with one node each, or a
   five-storey NHA block (the likely pilot, Camarin Residences, to confirm) with one node per floor.
   earthquake → nodes wake → a survivor holds a button 3 s → node → relay (ACK) → console → laptop (ACK) → help.
   Scale 1 unit = 10 cm. Gaps between the groups are shortened on screen; the links use the assumed plan distances.
   The link budget is illustrative, not a radio survey. The alert rules marked "proposed" wait for the firmware (S3-14).
   Uses the viewer's globals from index.html (T, scene, cam, the three device roots, activeParts, goTo, setFree, …) and is
   driven by nav.js: Site.apply(on), Site.view(name), Site.update(dt) from loop(), Site.viewpoints / Site.frame for the camera. */
(function () {
'use strict';
const U = 10; // scene units per metre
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
const MOUNT_H = 1.4; // mounting height ⚠️ not set (reach range and BP 344); drawn at 1.4 m above each floor
// NHA block, illustrative size: 24 × 9 m, five storeys, a stairwell at the east end with one node per floor on its landing wall.
const BLOCK = { at: [0, 0], hw: 12, hd: 4.5, floors: 5, stairX: 8.5, node: [8.62, 1], face: [1, 0] };
// One node per place. site: how strongly it shakes against the reference house (upper floors sway more; illustrative).
const PLACES = {
  houses: HOUSES.map(h => ({ key: h.key, name: `House ${h.key}`, house: h, floor: 0, site: h.site })),
  block: Array.from({ length: BLOCK.floors }, (_, i) => ({ key: `F${i + 1}`, name: `Floor ${i + 1}`, floor: i, site: 1 + i * .12 })),
};
const ALL = [...PLACES.houses, ...PLACES.block];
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
/* Proposed alert rules (pending the S3-14 firmware and the team's agreement): a press after shaking the node felt is
   Confirmed; a press with no shaking is Unverified, and the operator checks it first; shaking with no press for AUTO_WAIT s
   sends AUTO; SAFE is logged and no team is sent. The operator takes the most urgent alert first: confirmed TRAPPED,
   confirmed NEED HELP, AUTO, then unverified presses. */
const AUTO_WAIT = 30, OP_DELAY = 5, VERIFY_DELAY = 8, RELAY_ROUND = 15;
const KIND_TEXT = { Confirmed: 'Confirmed: a press after shaking', Unverified: 'Unverified: a press with no shaking felt', AUTO: 'AUTO: shaking, no press', SAFE: 'SAFE: logged, no team sent' };
// "Floor 1 · TRAPPED · Confirmed"; an AUTO alert reads "Floor 2 · AUTO".
const alertName = a => `${place(a.k).name} · ${a.button}${a.kind !== a.button ? ' · ' + a.kind : ''}`;
const RANK = a => a.kind === 'Confirmed' ? (a.button === 'TRAPPED' ? 0 : 1) : a.kind === 'AUTO' ? 2 : 3;

/* ---------- illustrative link budget ----------
   915 MHz two-slope model: free space (n = 2) up to the two-ray breakpoint 4·hT·hR/λ, then n (3.5) beyond it, so a low
   mast pays for its height; + a loss per concrete wall; + debris loss at the nodes (what-if); − cable and connector loss at
   each end; against the SX1262 sensitivity for the spreading factor (noise floor −117 dBm at BW 125 kHz + the SNR limit).
   TX: node and console 21 dBm (S3-05 radio sheet, assumed); relay 15 dBm, the cap for ≈ 200 mW EIRP with its 8 dBi antenna.
   Antennas from the parts register: node whip 3 dBi, relay 8 dBi, console 3 dBi. Cable losses are estimates (⚠️). */
const LAMBDA = 299.792458 / 915, FSPL1 = 20 * Math.log10(915e6) - 147.55, NOISE = -117, FADE_MARGIN = 10;
const CONSOLE_H = 1.05, NODE_TIP = .3, ANT_ON_MAST = .85, RELAY_TX = 15;
const GAIN = { node: 3, relay: 8, console: 3 }, CABLE = { node: .5, relay: 1.5, console: 1.5 };
const SNR_LIMIT = { 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };
const RADIO0 = { wall: 12, nFar: 3.5, tx: 21, mast: 3.2, sigma: 4, sf: 9, debris: 0, seed: 7 };
const RADIO_UI = [ // key, label, min, max, step, unit
  ['wall', 'Wall loss', 6, 20, 1, 'dB'], ['nFar', 'n beyond breakpoint', 2.5, 4.5, .1, ''], ['tx', 'Node / console TX', 2, 22, 1, 'dBm'],
  ['mast', 'Relay mast', 1.15, 3.2, .05, 'm'], ['sigma', 'Fading σ', 0, 8, .5, 'dB'], ['sf', 'Spreading factor', 7, 12, 1, 'SF'], ['debris', 'Debris at nodes', 0, 30, 1, 'dB'],
];
// LoRa time on air (Semtech AN1200.13): BW 125 kHz, CR 4/5, 8-symbol preamble, explicit header, CRC on.
function toa(bytes, sf = st.radio.sf, bw = 125e3) { const ts = 2 ** sf / bw, de = ts > .016 ? 1 : 0; return (12.25 + 8 + Math.max(Math.ceil((8 * bytes - 4 * sf + 44) / (4 * (sf - 2 * de))) * 5, 0)) * ts; }
const ALERT_BYTES = 24, ACK_BYTES = 6;
const outline = (cx, cz, hw, hd) => [[[-hw, -hd], [hw, -hd]], [[hw, -hd], [hw, hd]], [[hw, hd], [-hw, hd]], [[-hw, hd], [-hw, -hd]]].map(s => s.map(([x, z]) => [cx + x, cz + z]));
const houseSegs = h => [...outline(h.at[0], h.at[1], HW, HD), [[h.at[0], h.at[1] - HD], [h.at[0], h.at[1] + 1.5]]];
const blockSegs = () => [...outline(BLOCK.at[0], BLOCK.at[1], BLOCK.hw, BLOCK.hd), [[BLOCK.at[0] + BLOCK.stairX, BLOCK.at[1] - BLOCK.hd], [BLOCK.at[0] + BLOCK.stairX, BLOCK.at[1] + BLOCK.hd]]];
const hallSegs = outline(HALL.at[0], HALL.at[1], HALL.hw, HALL.hd);
function crosses(p, q, [a, b]) {
  const d = (x1, y1, x2, y2, x3, y3) => (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
  return d(...a, ...b, ...p) * d(...a, ...b, ...q) < 0 && d(...p, ...q, ...a) * d(...p, ...q, ...b) < 0;
}
// Walls between two plan points: street-level relay spots count every building on the way; the others only the node's own.
const wallsOn = (p, q, segs) => segs.filter(s => crosses(p, q, s)).length;
const sens = () => NOISE + SNR_LIMIT[st.radio.sf];
const txOf = kind => kind === 'relay' ? RELAY_TX : st.radio.tx;
// tx and rx are the device kinds ('node', 'relay', 'console'); hT and hR the antenna heights in metres.
function budget(tx, rx, dReal, walls, hT, hR, debris = 0) {
  const R = st.radio, d = Math.max(1, dReal), bp = Math.max(1, 4 * hT * hR / LAMBDA);
  const fs = FSPL1 + 20 * Math.log10(Math.min(d, bp)), far = d > bp ? 10 * R.nFar * Math.log10(d / bp) : 0, pl = fs + far + walls * R.wall + debris;
  const eirp = txOf(tx) - CABLE[tx] + GAIN[tx], prx = eirp + GAIN[rx] - CABLE[rx] - pl, s = sens();
  return { tx, rx, d, bp, hT, hR, fs, far, walls, debris, pl, eirp, prx, sens: s, margin: prx - s, snr: prx - NOISE };
}

/* ---------- state ---------- */
const DEFAULTS = {
  scene: 'houses', spot: { A: 'rec', B: 'rec', C: 'rec' }, relayPick: 'auto', access: { P1: true, P2: true, H: true },
  house: 'B', button: 'TRAPPED', intensity: 'VII', press: 'yes', links: true, labels: 'point', follow: false, big: false, speed: 1, radio: RADIO0,
};
// The label mode ("Pointing at it", "Over it", "Off") is remembered in this browser.
const LABEL_MODES = ['point', 'over', 'off'];
let savedLabels = 'point'; try { savedLabels = localStorage.getItem('kalasag-site-labels') || 'point'; } catch { /* storage blocked */ }
const saveLabels = () => { try { localStorage.setItem('kalasag-site-labels', st.labels); } catch { /* storage blocked */ } };
const st = {
  ...JSON.parse(JSON.stringify(DEFAULTS)), labels: LABEL_MODES.includes(savedLabels) ? savedLabels : 'point',
  playing: false, started: false, t: 0, queue: [], log: [], nodes: {}, alerts: {}, focus: null, pulses: [], quake: null, hold: null, result: '', opQ: [], opBusy: false,
};
const freshNodes = () => Object.fromEntries(ALL.map(p => [p.key, { led: 'off', awake: false, felt: 0, seq: 0, pressed: false }]));
const freshHops = () => [['Node → Relay', 'pending'], ['Relay → Console', 'pending'], ['Console → Laptop (USB)', 'pending'], ['Help: Console → Relay → Node', 'pending']].map(([name, state]) => ({ name, state, note: '' }));
st.nodes = freshNodes();
const scenePlaces = () => PLACES[st.scene], place = k => ALL.find(p => p.key === k);
const nodeSpot = k => NODE_SPOTS.find(s => s.key === st.spot[k]);
const relaySpot = () => RELAY_SPOTS.find(s => st.relayPick === 'auto' ? s.key === 'E' || st.access[s.key] : s.key === st.relayPick);
const nodePlan = k => { const p = place(k); if (!p.house) return [BLOCK.at[0] + BLOCK.node[0], BLOCK.at[1] + BLOCK.node[1]]; const s = nodeSpot(k); return [p.house.at[0] + s.at[0], p.house.at[1] + s.at[1]]; };
const nodeFace = k => place(k).house ? nodeSpot(k).face : BLOCK.face;
const nodeY = k => place(k).floor * STOREY + MOUNT_H;
const nodeH = k => nodeY(k) + NODE_TIP, relayTipH = () => st.radio.mast + ANT_ON_MAST, relayH = () => relaySpot().y + relayTipH();
const buildingSegs = () => st.scene === 'block' ? blockSegs() : HOUSES.flatMap(houseSegs);
const spatialId = k => place(k).house ? `BRGY-${k}-GF-${st.spot[k].toUpperCase()}` : `NHA-B1-F${place(k).floor + 1}-STAIR`;
// down = the reverse direction (relay → node, console → relay): same path, the other end's TX power.
function linkNode(k, down = false) {
  const r = relaySpot(), p = nodePlan(k), pl = place(k), segs = r.ground ? buildingSegs() : pl.house ? houseSegs(pl.house) : blockSegs();
  const d = Math.hypot(p[0] - r.real[0], p[1] - r.real[1]), w = wallsOn(p, r.at, segs), deb = st.radio.debris, a = `${pl.name} node`, b = `relay ${r.key}`;
  return down ? { ...budget('relay', 'node', d, w, relayH(), nodeH(k), deb), from: b, to: a } : { ...budget('node', 'relay', d, w, nodeH(k), relayH(), deb), from: a, to: b };
}
function linkConsole(down = false) {
  const r = relaySpot(), segs = r.ground ? [...hallSegs, ...buildingSegs()] : hallSegs;
  const d = Math.hypot(r.real[0] - HALL.real[0], r.real[1] - HALL.real[1]), w = wallsOn(r.at, HALL.at, segs), b = `relay ${r.key}`;
  return down ? { ...budget('console', 'relay', d, w, CONSOLE_H, relayH()), from: 'console', to: b } : { ...budget('relay', 'console', d, w, relayH(), CONSOLE_H), from: b, to: 'console' };
}
const marginColor = m => m >= FADE_MARGIN ? 0x2fb36b : m >= 0 ? 0xe0a021 : 0xd9534f;
// Fading: seeded normal draws (mulberry32 + Box–Muller), so the same seed gives the same run.
let rs = 0;
const reseed = s => { rs = s >>> 0; };
const rand = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const fade = () => st.radio.sigma * Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
reseed(st.radio.seed);
// CRC-16/CCITT over the packet text: illustrative, the firmware sets the real frame format.
const crc16 = s => { let c = 0xffff; for (const ch of s) { c ^= (ch.charCodeAt(0) & 0xff) << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } return '0x' + c.toString(16).toUpperCase().padStart(4, '0'); };

/* ---------- 3D site ---------- */
const site = new T.Group(); site.visible = false; scene.add(site);
const world = new T.Group(); site.add(world); // shakes in the earthquake
const V3 = (x, y, z) => new T.Vector3(x * U, y * U, z * U);
const glass = c => mat(c, { transparent: true, opacity: .25, depthWrite: false });
const labels = [], pickables = [];
let built = false, nodeObjs = {}, relayObj = null, consoleObj = null, laptopScreen = null, screenTex = null, linkObjs = {}, spotRings = {}, rubble = {}, person = null;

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

// A label names the object at pos. "Pointing at it" sets it off the object with a leader line to a dot on pos; "Over it"
// centres it lift metres above pos. pri: placing order when pointing (0 nodes, 1 relays, 2 hall, 3 places, 4 links);
// short: the tag it shrinks to when it has no room. A label with a scene ('houses' / 'block') shows only in that scene.
function addLabel(text, pos, cls = '', o = {}) { const e = el('span', 'site-label ' + cls, text); labelLayer.append(e); const l = { e, pos, text, short: o.short || '', lift: o.lift || 0, pri: o.pri ?? 3, scene: o.scene || null, on: true }; labels.push(l); return l; }
// Labels in "Pointing at it": each tries a fan of places above its dot (then below), most important first, and shrinks to
// its short tag when none is free. The leader runs from the label's nearest edge to a dot on the object (as placeTags()).
const FAN = [[0, -36], [-64, -36], [64, -36], [0, -64], [-96, -64], [96, -64], [0, -92], [-128, -36], [128, -36], [0, -120], [0, 36], [-64, 36], [64, 36]];
const leaderDot = (x, y) => `M${x - 2.2} ${y}a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0`;
function placeLabels() {
  const mode = st.labels, W = stage.clientWidth, H = stage.clientHeight, shown = [];
  labelLayer.hidden = mode === 'off'; if (mode === 'off') return;
  for (const l of labels) {
    const vis = l.on && !(l.scene && l.scene !== st.scene) && !(l.e.classList.contains('link') && !st.links);
    if (vis) { tmp.copy(l.pos); if (mode === 'over') tmp.y += l.lift * U; tmp.add(world.position).project(cam); }
    if (!vis || tmp.z >= 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) { if (l.e.style.display !== 'none') l.e.style.display = 'none'; continue; }
    if (l.e.style.display) l.e.style.display = '';
    if (l.e.textContent !== l.text) l.e.textContent = l.text; l.e.classList.remove('compact');
    shown.push({ l, x: (tmp.x + 1) / 2 * W, y: (1 - tmp.y) / 2 * H });
  }
  for (const q of shown) { q.w = q.l.e.offsetWidth; q.h = q.l.e.offsetHeight; }
  let d = '';
  if (mode === 'over') for (const q of shown) { q.tx = q.x - q.w / 2; q.ty = q.y - q.h / 2; }
  else {
    // The dots are taken first, so no label covers another object's dot.
    const taken = shown.map(q => [q.x - 4, q.y - 4, 8, 8]), free = (x, y, w, h) => x >= 2 && y >= 2 && x + w <= W - 2 && y + h <= H - 2 && !taken.some(t => x < t[0] + t[2] + 2 && t[0] < x + w + 2 && y < t[1] + t[3] + 2 && t[1] < y + h + 2);
    shown.sort((a, b) => a.l.pri - b.l.pri);
    for (const q of shown) {
      const fit = () => { for (const [dx, dy] of FAN) { const x = q.x + dx - q.w / 2, y = q.y + dy - q.h / 2; if (free(x, y, q.w, q.h)) return [x, y]; } return null; };
      let at = fit();
      if (!at && q.l.short) { q.l.e.textContent = q.l.short; q.l.e.classList.add('compact'); q.w = q.l.e.offsetWidth; q.h = q.l.e.offsetHeight; at = fit(); }
      [q.tx, q.ty] = at || [q.x - q.w / 2, q.y + FAN[0][1] - q.h / 2];
      taken.push([q.tx, q.ty, q.w, q.h]);
      const lx = clamp(q.x, q.tx + 3, q.tx + q.w - 3), ly = q.y < q.ty ? q.ty : q.y > q.ty + q.h ? q.ty + q.h : q.ty + q.h / 2;
      d += `M${Math.round(lx)} ${Math.round(ly)}L${Math.round(q.x)} ${Math.round(q.y)}` + leaderDot(Math.round(q.x), Math.round(q.y));
    }
  }
  for (const q of shown) q.l.e.style.transform = `translate(${Math.round(q.tx)}px,${Math.round(q.ty)}px)`;
  if (leaderPath.getAttribute('d') !== d) leaderPath.setAttribute('d', d);
}
function sprite(color) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 26, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke();
  const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), color, sizeAttenuation: false, depthTest: false }));
  s.scale.setScalar(.036); s.renderOrder = 10; return s;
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
  world.add(g); addLabel(`House ${h.key}`, V3(h.at[0], 7.6, h.at[1]), 'house', { scene: 'houses', lift: .6, short: h.key }); return g;
}
// Five-storey NHA block: see-through front wall and slabs, so every floor's node shows from the street.
function buildBlock() {
  const g = new T.Group(); g.position.set(BLOCK.at[0] * U, 0, BLOCK.at[1] * U); g.userData.block = true;
  const { hw, hd, stairX, floors } = BLOCK, H = floors * STOREY, wallM = mat(0x8a857b, { roughness: .95 }), slabM = mat(0x55514a, { transparent: true, opacity: .55, depthWrite: false });
  const wb = (w, d, x, z, m, ht = H, y = 0) => box(w * U, ht * U, d * U, m, x * U, (y + ht / 2) * U, z * U);
  g.add(wb(2 * hw, WALL_T, 0, -hd, wallM), wb(WALL_T, 2 * hd, -hw, 0, wallM), wb(WALL_T, 2 * hd, hw, 0, wallM));
  g.add(wb(2 * hw, WALL_T, 0, hd, glass(0x8a857b)));                       // front wall: see-through
  g.add(wb(WALL_T, 2 * hd, stairX, 0, wallM));                             // stairwell wall, the nodes are on its landing side
  g.add(wb(1.2, .06, (stairX + hw) / 2, hd + .06, mat(0x5b3a24), 2.1));     // stairwell door
  for (let f = 1; f <= floors; f++) g.add(wb(2 * hw + .3, 2 * hd + .3, 0, 0, slabM, .15, f * STOREY));
  for (let f = 0; f < floors; f++) addLabel(`Floor ${f + 1}`, V3(BLOCK.at[0] - hw, f * STOREY + 1.5, BLOCK.at[1] + hd), 'lvl', { scene: 'block', short: `F${f + 1}` });
  world.add(g); addLabel('NHA block · 5 storeys (illustrative)', V3(BLOCK.at[0], H, BLOCK.at[1]), 'bldg', { scene: 'block', lift: 1.6, short: 'NHA' }); return g;
}
// A 1.6 m person beside the survivor's node, for scale.
function buildPerson() {
  const g = new T.Group(), skin = mat(0xd9c2a3, { roughness: .9 }), cloth = mat(0x3f6c8f, { roughness: .9 });
  const body = new T.Mesh(new T.CylinderGeometry(.17 * U, .2 * U, 1.3 * U, 14), cloth); body.position.y = .65 * U;
  const head = new T.Mesh(new T.SphereGeometry(.12 * U, 16, 12), skin); head.position.y = 1.48 * U;
  g.add(body, head); world.add(g); return g;
}

function build() {
  built = true;
  const ground = new T.Mesh(new T.PlaneGeometry(260 * U, 260 * U), mat(0x1c2614, { roughness: 1 })); ground.rotation.x = -Math.PI / 2; site.add(ground);
  const strip = (w, d, x, z, c) => { const m = box(w * U, .02 * U, d * U, mat(c, { roughness: 1 }), x * U, .01 * U, z * U); world.add(m); return m; };
  strip(120, 6, 0, 8, 0x0d0f11); strip(5, 50, -4, -19, 0x0d0f11); strip(16, 12, -12, 26, 0x2c3520); strip(15, 26, 14, 34, 0x3d2418);
  HOUSES.forEach(buildHouse); buildBlock(); person = buildPerson();
  // H: three-storey school; E: cones on the street
  world.add(box(14 * U, 10 * U, 8 * U, mat(0x6e6a58), 36 * U, 5 * U, -26 * U));
  for (const [dx, dz] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) { const cone = new T.Mesh(new T.ConeGeometry(.2 * U, .7 * U, 12), mat(0xff6a00)); cone.position.set((-44 + dx) * U, .35 * U, (3 + dz) * U); world.add(cone); }
  // relay spots: rings, labels and rubble when a spot cannot be reached
  for (const s of RELAY_SPOTS) {
    const ring = new T.Mesh(new T.RingGeometry(1.8 * U, 2.1 * U, 48), new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(s.at[0] * U, (s.y + .03) * U, s.at[1] * U); world.add(ring); spotRings[s.key] = ring;
    const heap = new T.Group(); for (let i = 0; i < 6; i++) heap.add(box((.6 + i % 3 * .3) * U, (.3 + i % 2 * .3) * U, (.5 + i % 2 * .4) * U, mat(0x3a3836), (s.at[0] + Math.cos(i) * 1.2) * U, (s.y + .2) * U, (s.at[1] + Math.sin(i * 2) * 1.2) * U));
    world.add(heap); rubble[s.key] = heap;
    s.label = addLabel(s.key, V3(s.at[0], s.y, s.at[1] + 2.1), 'spot', { lift: .4, short: s.key, pri: 1 });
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
  addLabel('Barangay hall · BDRRMC post', V3(HALL.at[0], HALL.h, HALL.at[1]), 'house', { lift: 1.2, short: 'Hall', pri: 2 });
  // the real devices, cloned once from the assembled models at true size ("Enlarge devices" scales them up)
  const nodeModel = snapshot(root, [], .207, 'back');
  const rgbM = rgb.m, lowM = low.m;
  for (const p of ALL) {
    const n = nodeModel.clone(true), mats = {};
    n.traverse(o => { if (o.isMesh && o.material === rgbM) o.material = mats.rgb = rgbM.clone(); else if (o.isMesh && o.material === lowM) o.material = mats.low = lowM.clone(); });
    const mark = sprite(0xc6d2d8); mark.userData.pick = 'node:' + p.key; pickables.push(mark);
    const g = new T.Group(); g.add(n); world.add(g, mark);
    nodeObjs[p.key] = { g, mats, mark, label: addLabel('', new T.Vector3(), 'node', { scene: p.house ? 'houses' : 'block', short: p.key, pri: 0 }) };
  }
  relayObj = snapshot(relayRoot, [], 4.1, 'bottom'); world.add(relayObj);
  relayObj.userData.mark = sprite(0xff7a2f); relayObj.userData.mark.userData.pick = 'relay'; pickables.push(relayObj.userData.mark); world.add(relayObj.userData.mark);
  consoleObj = snapshot(consoleRoot, [desk, usbCable], .45, 'bottom'); consoleObj.position.set((HALL.at[0] + .45) * U, .775 * U, (HALL.at[1] - 1.5) * U); world.add(consoleObj);
  const usb = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([V3(HALL.at[0] + .3, .79, HALL.at[1] - 1.5), V3(HALL.at[0] + .1, .78, HALL.at[1] - 1.3), V3(HALL.at[0] - .07, .79, HALL.at[1] - 1.45)]), 16, .006 * U, 6), mat(0x15181c)); world.add(usb);
  const cMark = sprite(0x2a6bff); cMark.position.copy(V3(HALL.at[0] + .45, 1.6, HALL.at[1] - 1.5)); cMark.userData.pick = 'laptop'; pickables.push(cMark); world.add(cMark);
  // links (redrawn when a spot changes)
  for (const key of [...ALL.map(p => p.key), 'console']) {
    const line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), new T.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
    line.renderOrder = 9; line.userData.pick = 'link:' + key; pickables.push(line); world.add(line);
    linkObjs[key] = { line, label: addLabel('', new T.Vector3(), 'link', { scene: key === 'console' ? null : place(key).house ? 'houses' : 'block', pri: 4 }) };
  }
  placeAll();
}

const nodePos = k => { const p = nodePlan(k); return V3(p[0], nodeY(k), p[1]); };
const nodeTip = k => nodePos(k).add(V3(0, NODE_TIP, 0));
const relayTip = () => { const r = relaySpot(); return V3(r.at[0], r.y + relayTipH(), r.at[1]); };
const consoleTip = () => V3(HALL.at[0] + .45, CONSOLE_H, HALL.at[1] - 1.5);
const inScene = k => k === 'console' || PLACES[st.scene].some(p => p.key === k);

// Move the nodes and the relay to their spots, recolour and relabel the links.
function placeAll() {
  if (!built) return;
  for (const p of ALL) {
    const o = nodeObjs[p.key], on = inScene(p.key), pos = nodePos(p.key), [fx, fz] = nodeFace(p.key);
    o.g.visible = o.mark.visible = on; o.g.position.copy(pos); o.g.rotation.y = Math.atan2(fx, fz); o.g.scale.setScalar(st.big ? 3 : 1);
    o.mark.position.copy(pos).add(V3(0, st.big ? .75 : .45, 0)); o.label.pos.copy(pos).add(V3(0, st.big ? .3 : .1, 0)); o.label.lift = .7;
  }
  consoleObj.scale.setScalar(st.big ? 2 : 1);
  world.children.forEach(g => {
    if (g.userData.house) { g.visible = st.scene === 'houses'; g.children.forEach(m => { if (m.userData.spot) m.visible = m.userData.spot !== st.spot[g.userData.house]; }); }
    if (g.userData.block) g.visible = st.scene === 'block';
  });
  // the person stands on the survivor's floor, in front of the node
  const k = inScene(st.house) ? st.house : scenePlaces()[0].key, pp = nodePlan(k), [fx, fz] = nodeFace(k), fl = place(k).floor;
  person.position.copy(V3(pp[0] + fx * .7 + fz * .35, fl * STOREY + (fl ? .15 : 0), pp[1] + fz * .7 + fx * .35));
  const r = relaySpot(); relayObj.position.copy(V3(r.at[0], r.y, r.at[1])); relayObj.userData.mark.position.copy(V3(r.at[0], r.y + 5, r.at[1]));
  for (const s of RELAY_SPOTS) {
    const ok = s.key === 'E' || st.access[s.key]; spotRings[s.key].material.color.setHex(s === r ? 0xff7a2f : ok ? 0xffffff : 0xd9534f); rubble[s.key].visible = !ok;
    s.label.text = `${s.key}${s === r ? ' · relay here' : ok ? '' : ' · not accessible'}`;
  }
  const set = (key, a, b, L) => { const o = linkObjs[key]; o.line.geometry.setFromPoints([a, b]); o.line.geometry.computeBoundingSphere(); o.line.material.color.setHex(marginColor(L.margin)); o.label.pos.copy(a).add(b).multiplyScalar(.5); o.label.text = `${sgn(L.margin)} dB · ${f0(L.d)} m · ${L.walls} wall${L.walls === 1 ? '' : 's'}`; o.label.short = sgn(L.margin); o.label.e.style.borderColor = '#' + marginColor(L.margin).toString(16).padStart(6, '0'); };
  for (const p of scenePlaces()) set(p.key, nodeTip(p.key), relayTip(), linkNode(p.key));
  set('console', relayTip(), consoleTip(), linkConsole());
  for (const [key, o] of Object.entries(linkObjs)) o.line.visible = st.links && inScene(key);
  if (Site.on) syncPanel();
}

/* ---------- scripted run (simulated time) ---------- */
// Each event has a label, so Step can say what comes next.
const at = (dt, fn, label = '') => { st.queue.push({ t: st.t + dt, fn, label }); st.queue.sort((a, b) => a.t - b.t); };
const log = text => { st.log.push([st.t, text]); };
const ledName = { off: 'off', 'red-blink': 'blinking red: waiting for relay', 'blue-blink': 'blinking blue: relay acknowledged', blue: 'steady blue: console acknowledged', green: 'green: help is on the way' };
const hop = (a, i, state, note) => { a.hops[i].state = state; if (note !== undefined) a.hops[i].note = note; return true; };
const live = a => st.alerts[a.k] === a; // a newer press from the same node takes over its LED
function pulse(a, b, dur, color, lost = false) { const s = sprite(color); s.scale.setScalar(.018); world.add(s); st.pulses.push({ s, a: a.clone(), b: b.clone(), t0: st.t, dur, lost }); }
function resetRun() {
  st.queue = []; st.log = []; st.t = 0; st.started = false; st.playing = false; st.quake = null; st.hold = null; st.result = '';
  st.alerts = {}; st.focus = null; st.opQ = []; st.opBusy = false; reseed(st.radio.seed);
  st.nodes = freshNodes(); st.pulses.forEach(p => world.remove(p.s)); st.pulses = [];
}
function start() {
  resetRun(); st.started = true; const pga = INTENSITY[st.intensity];
  log(`Run seed ${st.radio.seed}: the fading draws repeat with the same seed`);
  log(`Earthquake, intensity ${st.intensity} (PGA ≈ ${pga} g at the reference house, illustrative)`); st.quake = { t0: 0, dur: 8, pga };
  at(.4, () => scenePlaces().forEach(p => {
    const n = st.nodes[p.key]; n.felt = pga * p.site;
    if (n.felt >= WAKE_G) { n.awake = true; log(`${p.name} node: the ICM-20948 wakes it on motion · felt ≈ ${n.felt.toFixed(3)} g`); at(AUTO_WAIT, () => auto(p.key), `${p.name}: AUTO if nobody has pressed`); }
    else log(`${p.name} node: ${n.felt.toFixed(3)} g is under the ${WAKE_G} g wake threshold (illustrative), it stays asleep`);
  }), 'the nodes feel the shaking');
  at(8, () => { log('Shaking stops'); st.quake = null; }, 'the shaking stops');
  if (st.press === 'yes') at(9, () => press(st.house, st.button), `${place(st.house).name}: a survivor holds ${st.button}`);
  else log(`Scenario: nobody can press a button, so each awake node sends AUTO after ${AUTO_WAIT} s (proposed rule)`);
}
function auto(k) {
  const n = st.nodes[k]; if (n.pressed || st.alerts[k]) return;
  log(`${place(k).name} node: no button pressed ${AUTO_WAIT} s after the shaking, it sends AUTO (proposed rule)`); send(k, 'AUTO');
}
// A survivor holds a button for 3 s, then the node sends.
function press(k, button) {
  const n = st.nodes[k]; st.hold = { k, button, t0: st.t }; n.pressed = true;
  if (!n.awake) { n.awake = true; log(`${place(k).name} node wakes on the button (RTC GPIO)`); }
  log(`${place(k).name}: survivor holds ${button} for 3 s`);
  at(3, () => { st.hold = null; send(k, button); }, `${place(k).name}: the node sends ${button}`);
}
const kindOf = (k, button) => button === 'AUTO' ? 'AUTO' : button === 'SAFE' ? 'SAFE' : st.nodes[k].felt >= WAKE_G ? 'Confirmed' : 'Unverified';

const RED = 0xff2a2a, BLUE = 0x2a6bff, GREEN = 0x2fb36b;
// One LoRa frame and its ACK, retried until the sender hears the ACK or gives up. Either frame can be lost: each gets the
// link budget of its own direction and its own fading draw. The receiver drops duplicates itself (got sees every copy).
function exchange(o, tryNo = 1) {
  if (o.done?.()) return;
  const up = o.up(), fu = fade(), okU = up.margin + fu >= 0;
  o.sent?.(tryNo, up, fu); pulse(o.a(), o.b(), o.dur, o.color, !okU);
  const again = () => {
    if (o.done?.()) return;
    if (tryNo < o.tries) { const w = o.waits[Math.min(tryNo, o.waits.length) - 1]; log(`${o.name}: no ACK, retry in ${w} s`); at(w, () => exchange(o, tryNo + 1), `${o.name}: try ${tryNo + 1}`); }
    else o.gaveUp();
  };
  at(o.dur, () => {
    if (!okU) { o.lost?.(tryNo); log(`${o.name}: try ${tryNo} lost (margin ${sgn(up.margin)} dB, fade ${sgn(fu)} dB)`); again(); return; }
    o.got(tryNo, up, fu);
    const dn = o.down(), fd = fade(), okD = dn.margin + fd >= 0; pulse(o.b(), o.a(), o.dur, BLUE, !okD);
    at(o.dur, () => {
      if (okD) { o.acked?.(tryNo); return; }
      o.ackLost?.(tryNo); log(`${o.name}: the ACK for try ${tryNo} is lost (margin ${sgn(dn.margin)} dB, fade ${sgn(fd)} dB)`); again();
    }, `${o.name}: the ACK arrives`);
  }, `${o.name}: try ${tryNo} arrives`);
}
function send(k, button) {
  const n = st.nodes[k], p = place(k), r = relaySpot(), kind = kindOf(k, button);
  n.seq++; n.awake = true; n.led = 'red-blink';
  const a = { k, seq: n.seq, button, kind, hops: freshHops(), relayAck: false, consoleAck: false, relayHas: false, consoleHas: false, onLaptop: null, end: '', rx: null };
  st.alerts[k] = a; st.focus = k;
  const fields = { 'Node ID': `KAL-N-${k} (emulated node)`, Sequence: n.seq, Type: button === 'AUTO' ? 'AUTO (shaking, no press)' : 'Button press', Status: button, 'Spatial ID': spatialId(k), 'Intensity / PGA': n.felt ? `${n.felt.toFixed(3)} g` : 'no shaking felt', Battery: '3.31 V (illustrative)', 'Relay · hop': `relay ${r.key} · hop 1 of 2`, 'Node clock': `${f1(st.t)} s` };
  a.packet = { ...fields, 'CRC-16 (illustrative)': crc16(JSON.stringify(fields)), 'Size · time on air': `${ALERT_BYTES} bytes · ≈ ${f0(toa(ALERT_BYTES) * 1000)} ms at SF${st.radio.sf} BW125` };
  log(`${p.name} node sends ${button} (sequence ${n.seq}, ${kind}) · LED blinking red`);
  exchange({
    name: `${p.name} → relay ${r.key}`, up: () => linkNode(k), down: () => linkNode(k, true), a: () => nodeTip(k), b: relayTip, dur: .6, color: RED, tries: 5, waits: [2, 4, 8, 8],
    done: () => a.relayAck || a.consoleAck,
    // Once the console ACK has reached the node, a late retry no longer changes what the first hop shows.
    sent: (i, l, f) => a.consoleAck || hop(a, 0, 'sent', `try ${i}: margin ${sgn(l.margin)} dB, fade ${sgn(f)} dB`), lost: () => a.consoleAck || hop(a, 0, 'lost'),
    ackLost: () => a.consoleAck || hop(a, 0, 'lost', 'the relay has it; its ACK was lost'),
    got: (i, l, f) => {
      a.rx = { 'RSSI (estimate)': `${dbm(l.prx + f)} dBm`, 'SNR (estimate)': `${sgn(l.snr + f)} dB`, 'Heard on try': i, 'Margin · fade': `${sgn(l.margin)} dB · ${sgn(f)} dB` };
      if (a.relayHas) { log(`Relay ${r.key} hears ${p.name} sequence ${a.seq} again (try ${i}): it ACKs again and does not forward a second copy`); return; }
      a.relayHas = true; log(`Relay ${r.key} receives the ${p.name} alert (try ${i}, ≈ ${dbm(l.prx + f)} dBm with the fade), stores it and sends an ACK`);
      at(.6, () => forward(a), 'the relay forwards the alert to the console'); // store and forward, whether or not the node hears the ACK
    },
    acked: () => { a.relayAck = true; if (!a.consoleAck && live(a)) n.led = 'blue-blink'; hop(a, 0, 'ack'); log(`${p.name} node: relay ACK · LED blinking blue`); },
    gaveUp: () => {
      if (a.relayHas) { log(`${p.name} node: no ACK heard after 5 tries, but the relay has the alert and forwards it`); return; }
      hop(a, 0, 'lost'); a.end = 'failed'; log(`No ACK after 5 tries: no link from ${p.name} to spot ${r.key}. Pick another relay spot (Auto order P1 → P2 → H → E).`);
    },
  });
}
// Relay → console. The relay keeps an alert it cannot deliver and tries again in rounds (store and forward).
function forward(a, round = 1) {
  const p = place(a.k);
  exchange({
    name: `Relay → console (${p.name})`, up: () => linkConsole(), down: () => linkConsole(true), a: relayTip, b: consoleTip, dur: .8, color: RED, tries: 5, waits: [2, 2, 4, 4],
    sent: (i, l) => hop(a, 1, 'sent', `${round > 1 ? `round ${round}, ` : ''}try ${i}: margin ${sgn(l.margin)} dB`), lost: () => hop(a, 1, 'lost'),
    ackLost: () => hop(a, 1, 'lost', 'the console has it; its ACK was lost'),
    got: i => {
      if (a.consoleHas) { log(`Console hears the ${p.name} alert again (try ${i}): it ACKs again; the laptop shows it once`); return; }
      a.consoleHas = true; log(`Console receives the ${p.name} alert · USB serial to the laptop · console sends its ACK`); hop(a, 2, 'sent', 'USB serial');
      at(.2, () => { a.onLaptop = st.t; hop(a, 2, 'ack', 'on the laptop'); log(`Laptop: ${p.name} ${a.button} · ${KIND_TEXT[a.kind]} (proposed rule)`); operatorGets(a); }, 'the laptop shows the alert');
    },
    acked: () => {
      hop(a, 1, 'ack'); log(`Relay: console ACK received · passing it on to ${p.name}`);
      toNode(a, 'console ACK', BLUE, () => { a.consoleAck = true; if (live(a)) st.nodes[a.k].led = 'blue'; if (a.hops[0].state !== 'ack') hop(a, 0, 'ack', 'confirmed by the console ACK'); log(`${p.name} node: console ACK · LED steady blue`); });
    },
    gaveUp: () => {
      if (a.consoleHas) { hop(a, 1, 'sent', 'the console has it; no ACK heard'); log(`Relay: no console ACK heard for ${p.name} after 5 tries, but the console has the alert`); return; }
      if (round < 3) { hop(a, 1, 'lost', `stored in the relay; next round in ${RELAY_ROUND} s`); log(`Relay: the console does not answer. It keeps the ${p.name} alert and tries again in ${RELAY_ROUND} s`); at(RELAY_ROUND, () => forward(a, round + 1), 'the relay tries the console again'); return; }
      hop(a, 1, 'lost'); a.end = 'failed'; log(`Relay: no ACK from the console after 3 rounds. The ${p.name} alert stays stored in the relay.`);
    },
  });
}
// A message from the relay to the node, which confirms it with a short ACK. onGot runs once, when the node first hears it.
function toNode(a, what, color, onGot, onEnd) {
  let heard = false, confirmed = false; const r = relaySpot(), p = place(a.k);
  exchange({
    name: `Relay ${r.key} → ${p.name} (${what})`, up: () => linkNode(a.k, true), down: () => linkNode(a.k), a: relayTip, b: () => nodeTip(a.k), dur: .6, color, tries: 4, waits: [2, 4, 4],
    done: () => confirmed,
    got: () => { if (!heard) { heard = true; onGot(); } },
    acked: () => { confirmed = true; onEnd?.(true); },
    gaveUp: () => { log(`Relay: ${p.name} node did not confirm the ${what} after 4 tries${heard ? ' (it did hear it)' : ''}`); onEnd?.(heard); },
  });
}
// The operator answers the alerts on the laptop one at a time, most urgent first (proposed order, see RANK).
function operatorGets(a) {
  if (a.kind === 'SAFE') { log(`Operator: SAFE from ${place(a.k).name} is logged; no team is sent (proposed rule)`); a.end = 'logged'; return; }
  st.opQ.push(a); st.opQ.sort((x, y) => RANK(x) - RANK(y));
  if (!st.opBusy) { st.opBusy = true; at(OP_DELAY, operatorNext, 'the operator decides'); }
}
function operatorNext() {
  const a = st.opQ.shift(); if (!a) { st.opBusy = false; return; }
  const p = place(a.k), more = st.opQ.length ? ` · ${st.opQ.length} more waiting` : '';
  const next = () => { if (st.opQ.length) at(OP_DELAY, operatorNext, 'the operator takes the next alert'); else st.opBusy = false; };
  if (a.kind === 'Unverified') {
    log(`Operator: ${p.name} pressed ${a.button}, but its node felt no shaking. Unverified, so the operator checks first (a call or a tanod), then sends a team (proposed rule)${more}`);
    at(VERIFY_DELAY, () => { dispatch(a); next(); }, `the operator's check of ${p.name} is done`); return;
  }
  log(`Operator: ${a.kind === 'AUTO' ? 'AUTO alert (shaking, no press)' : `${a.button}, confirmed`} from ${p.name}${more}`); dispatch(a); next();
}
function dispatch(a) {
  const p = place(a.k); let atRelay = false;
  log(`Operator dispatches a response team to ${p.name}`); hop(a, 3, 'sent');
  exchange({
    name: `Console → relay (help for ${p.name})`, up: () => linkConsole(true), down: () => linkConsole(), a: consoleTip, b: relayTip, dur: .8, color: GREEN, tries: 5, waits: [2, 2, 4, 4],
    got: () => {
      if (atRelay) { log('Relay hears the help message again: it ACKs again and sends it on once'); return; } atRelay = true;
      at(.8, () => toNode(a, 'help message', GREEN, () => { if (live(a)) st.nodes[a.k].led = 'green'; hop(a, 3, 'ack'); log(`${p.name} node: help is on the way · LED green`); },
        heard => { if (!heard) { hop(a, 3, 'lost', 'the team is on its way; the node did not hear it'); log(`${p.name} node did not get the help message; the response team is still on its way`); } a.end = 'done'; }), 'the relay sends the help message on');
    },
    gaveUp: () => {
      if (atRelay) { log('Console: no ACK heard for the help message, but the relay has it'); return; }
      hop(a, 3, 'lost', 'the team is on its way; the relay did not hear it'); log(`Console: the relay did not get the help message for ${p.name}; the response team is still on its way`); a.end = 'done';
    },
  });
}
// The run ends when nothing is left to happen.
function finish() { st.playing = false; st.result = Object.values(st.alerts).some(a => a.end === 'failed') ? 'failed' : 'done'; }
function advance(dt) {
  const end = st.t + dt; while (st.queue.length && st.queue[0].t <= end) { const e = st.queue.shift(); st.t = e.t; e.fn(); } st.t = end;
  if (st.started && !st.result && !st.queue.length) finish();
}
function play() { if (!st.started || st.result) start(); st.playing = true; }
function step() { if (!st.started || st.result) { start(); return; } const e = st.queue.shift(); if (e) { st.t = e.t; e.fn(); } if (!st.queue.length) finish(); }

/* ---------- interface: side panel, story strip, Data flow page, Survivor UI, labels ---------- */
const css = `
#site-panel{display:flex;flex-direction:column;gap:12px;padding:12px 14px;overflow-y:auto;overflow-x:hidden;min-height:0;font-size:13px}#site-panel[hidden]{display:none}
#site-panel h3{margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut)}
#site-panel section[hidden]{display:none}#site-panel label{display:flex;align-items:center;gap:6px;margin:3px 0;white-space:nowrap}#site-panel select{font:inherit;font-size:12px;background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:3px 5px;flex:1;min-width:0}
#site-panel .row{display:flex;flex-wrap:wrap;gap:4px;align-items:center}#site-panel button{border:1px solid var(--line);background:none;color:var(--tx);border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}#site-panel button.on{background:#c2410c;border-color:#c2410c;color:#fff}
#site-panel .status,#site-panel .note{font-size:12px;color:var(--mut)}#site-panel .lg{display:grid;grid-template-columns:auto 1fr;gap:3px 8px;font-size:12px;align-items:center}#site-panel .lg i{width:22px;height:4px;border-radius:2px;display:inline-block}#site-panel .lg i.dot{width:9px;height:9px;border-radius:50%}
#site-panel label.rng{display:grid;grid-template-columns:8.4em minmax(0,1fr) 4.6em;white-space:normal}#site-panel label.rng input{width:100%;min-width:0}#site-panel label.rng output{text-align:right;font-variant-numeric:tabular-nums}#site-panel input[type=number]{width:5em;font:inherit;background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:2px 4px}
#site-info:empty{display:none}#site-info{border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:12px}#site-info b{display:block;margin-bottom:4px}
#app.site-mode .ttl{background:rgba(16,22,29,.72);border-radius:10px;padding:8px 10px;color:#e7ecf2}#app.site-mode #node-subtitle{color:#cfd8e3}
#site-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1}#site-labels[hidden]{display:none}
#site-labels svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}#site-labels path{fill:none;stroke:var(--acc);stroke-width:1.2;opacity:.85}
.site-label{position:absolute;left:0;top:0;white-space:nowrap;font:600 11px/1.2 system-ui;color:#fff;background:rgba(16,22,29,.78);border-radius:6px;padding:2px 6px;border:1px solid transparent}.site-label.compact{padding:1px 4px}
.site-label.link{font-weight:500;font-size:10px;border-width:1px 1px 1px 4px}.site-label.spot{background:rgba(255,122,47,.92);color:#111}.site-label.house,.site-label.bldg{font-size:12px}.site-label.node,.site-label.lvl{font-weight:500;font-size:10px}
#site-quake{position:absolute;top:12px;right:12px;z-index:3;background:#b52b27;color:#fff;font:700 13px/1 system-ui;letter-spacing:.06em;padding:7px 12px;border-radius:999px;pointer-events:none}#site-quake[hidden]{display:none}
#site-story{position:absolute;left:50%;transform:translateX(-50%);bottom:64px;z-index:3;width:max-content;max-width:calc(100% - 24px);box-sizing:border-box;background:rgba(16,22,29,.88);color:#e7ecf2;border-radius:12px;padding:8px 10px;font-size:12px;pointer-events:none}#site-story[hidden]{display:none}
#site-story ol{display:flex;flex-wrap:wrap;gap:4px;list-style:none;margin:0 0 6px;padding:0}#site-story li{border:1px solid #3b4a5a;border-radius:999px;padding:2px 8px;color:#aab6c4}
#site-story li.now{border-color:#e0a021;background:#e0a021;color:#111}#site-story li.done{border-color:#1f5fe0;background:#1f5fe0;color:#fff}#site-story li.lost{border-color:#b52b27;background:#b52b27;color:#fff}#site-story li.skip{opacity:.5;text-decoration:line-through}#site-story p{margin:0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.site-page{position:absolute;inset:0;z-index:24;overflow:auto;background:var(--panel);padding:18px 22px;box-sizing:border-box;font-size:13px}.site-page[hidden]{display:none}.site-page h2{margin:0 0 4px;font-size:18px}.site-page .sub{margin:0 0 14px;color:var(--mut);font-size:12px}
.hops{display:grid;grid-template-columns:minmax(76px,auto) minmax(64px,1fr) minmax(76px,auto) minmax(64px,1fr) minmax(76px,auto) minmax(64px,1fr) minmax(76px,auto);align-items:center;gap:6px;margin-bottom:10px}.hops .dev{border:1px solid var(--line);border-radius:10px;padding:10px 8px;text-align:center;font-weight:600}.hops .dev small{display:block;font-weight:400;color:var(--mut);margin-top:3px}
.hops .arrow{display:flex;flex-direction:column;justify-content:center;align-items:center;font-size:11px;color:var(--mut);text-align:center}.hops .arrow::before{content:"";display:block;width:100%;height:2px;background:var(--line);margin-bottom:4px}
.badge-st{display:inline-block;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:600;color:#fff;background:#5f6b7d}.badge-st.sent{background:#e0a021;color:#111}.badge-st.ack{background:#1f5fe0}.badge-st.lost{background:#b52b27}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}.chips button{border:1px solid var(--line);background:none;color:var(--tx);border-radius:999px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer}.chips button.on{background:#c2410c;border-color:#c2410c;color:#fff}
.kind{display:inline-block;margin:0 0 12px;padding:4px 10px;border-radius:8px;border:1px solid var(--line);font-size:12px}
.flow-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:16px}.flow-cols dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0 0 12px}.flow-cols dt{color:var(--mut)}.flow-cols dd{margin:0}.flow-cols h3 small{font-weight:400}
.flow-cols ol{margin:0;padding-left:0;list-style:none;font-size:12px;max-height:340px;overflow:auto}.flow-cols li{padding:3px 0;border-bottom:1px solid var(--line)}.flow-cols li time{color:var(--mut);margin-right:8px;font-variant-numeric:tabular-nums}
.help-row{margin:4px 0 12px;font-size:12px}
.lidp{max-width:560px;margin:10px 0 10px;background:#3a4a55;border-radius:18px;padding:18px;color:#fff;box-shadow:inset 0 0 0 3px #22303a;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:20px;align-items:start}
.lidp .leds{display:flex;flex-direction:column;gap:10px;font-size:12px}.lidp .led{width:18px;height:18px;border-radius:50%;background:#c6d2d8;display:inline-block;vertical-align:middle;margin-right:6px;box-shadow:inset 0 -2px 3px rgba(0,0,0,.35)}
.sv-card{margin-top:16px;background:#22303a;border-radius:12px;padding:12px 14px;font-size:16px;font-weight:700;line-height:1.35;min-height:3.4em}.sv-card small{display:block;font-weight:400;font-size:12px;color:#c9d4de;margin-top:6px}
.led.red,.led.red-blink{background:#ff2a2a;box-shadow:0 0 10px #ff2a2a}.led.blue,.led.blue-blink{background:#2a6bff;box-shadow:0 0 10px #2a6bff}.led.green{background:#2aff6a;box-shadow:0 0 10px #2aff6a}.led.red-blink,.led.blue-blink{animation:legend-blink 1.4s ease-in-out infinite}
.lidp .btns{display:flex;flex-direction:column;gap:18px;align-items:center;padding-bottom:26px}.sbtn{position:relative;width:104px;height:104px;border-radius:50%;border:0;cursor:pointer;font:700 13px/1.1 system-ui;color:#111;touch-action:none;user-select:none;display:flex;flex-direction:column;align-items:center;justify-content:center}.sbtn small{font:600 10px/1.15 system-ui;margin-top:5px;max-width:84px}
.sbtn svg{position:absolute;inset:-8px;width:120px;height:120px;pointer-events:none;transform:rotate(-90deg)}.sbtn circle{fill:none;stroke:#fff;stroke-width:5;stroke-dasharray:377;stroke-dashoffset:377}
.sbtn.safe{background:#2fb36b}.sbtn.help{background:#f2c230}.sbtn.trap{background:#c8312a;color:#fff}.sbtn:disabled{opacity:.45;cursor:not-allowed}
.trapwrap{position:relative}.guardlid{position:absolute;inset:-7px;border-radius:50%;border:2px solid #e8f0f5;background:rgba(214,228,238,.88);color:#0f1720;font:700 12px/1.15 system-ui;cursor:pointer;z-index:1}.guardlid.open{inset:auto;left:50%;bottom:-30px;transform:translateX(-50%);border-radius:999px;padding:3px 10px;background:#e8f0f5;white-space:nowrap;font-size:11px}
.sv-legend{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 14px;font-size:12px;max-width:560px}.sv-legend span{display:flex;align-items:center;gap:7px}.sv-legend i{width:9px;height:9px;border-radius:50%;display:inline-block;flex-shrink:0}.sv-legend i.blink{animation:legend-blink 1.4s ease-in-out infinite}
#app.present #site-panel{font-size:16px}#app.present #site-panel h3{font-size:14px}#app.present #site-panel button,#app.present #site-panel select{font-size:15px}#app.present #site-panel .note,#app.present #site-panel .status{font-size:14px}
#app.present .site-label{font-size:15px}#app.present .site-label.link,#app.present .site-label.node,#app.present .site-label.lvl{font-size:13px}#app.present #site-story{font-size:16px}#app.present .site-page{font-size:16px}#app.present .site-page .sub,#app.present .flow-cols ol{font-size:14px}#app.present #fc-hint,#app.present #nav-hint{display:none!important}#app.present .ttl{font-size:17px}
@media(prefers-reduced-motion:reduce){.led.red-blink,.led.blue-blink,.sv-legend i.blink{animation:none}}
@media(max-width:760px){#site-quake{top:auto;bottom:64px;right:auto;left:12px}#site-story{bottom:60px;padding:6px 8px;font-size:11px}#site-story li{padding:1px 6px;font-size:10px}.hops{grid-template-columns:1fr}.hops .arrow{padding:2px 0}.sv-legend{grid-template-columns:1fr}.flow-cols{grid-template-columns:1fr}.lidp{grid-template-columns:1fr}.lidp .btns{flex-direction:row;flex-wrap:wrap;justify-content:center}.sbtn{width:92px;height:92px}.sbtn svg{width:108px;height:108px}.site-page{padding:12px}}`;
document.head.append(Object.assign(el('style'), { textContent: css }));
const app = $('#app'), aside = $('aside');
const labelLayer = el('div'); labelLayer.id = 'site-labels'; labelLayer.hidden = true; stage.insertBefore(labelLayer, $('#tags'));
const SVGNS = 'http://www.w3.org/2000/svg', leaderSvg = document.createElementNS(SVGNS, 'svg'), leaderPath = document.createElementNS(SVGNS, 'path');
leaderSvg.setAttribute('aria-hidden', 'true'); leaderSvg.append(leaderPath); labelLayer.append(leaderSvg);
const quakeTag = el('div', '', 'SHAKING'); quakeTag.id = 'site-quake'; quakeTag.hidden = true; quakeTag.setAttribute('role', 'status'); stage.append(quakeTag);
const STEPS = ['Shaking', 'Nodes wake', 'Button held', 'Node → relay', 'Relay → console', 'On the laptop', 'Help to the node'];
const story = el('div'); story.id = 'site-story'; story.hidden = true; story.innerHTML = `<ol>${STEPS.map((s, i) => `<li data-i="${i}">${s}</li>`).join('')}</ol><p></p>`; stage.append(story);
const calm = matchMedia('(prefers-reduced-motion: reduce)'); // no shaking camera and no blinking for people who asked for less motion
const panel = el('div'); panel.id = 'site-panel'; panel.hidden = true; aside.append(panel);
const opt = (v, t, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`;
const placeOpts = () => scenePlaces().map(p => opt(p.key, p.name, st.house)).join('');
panel.innerHTML = `
<section data-in="control dataflow placement"><h3>Run</h3><div class="row"><button data-act="play">Play</button><button data-act="pause">Pause</button><button data-act="step">Step</button><button data-act="reset">Reset</button></div>
 <div class="row" style="margin-top:6px">Speed <button data-speed="0.5">0.5×</button><button data-speed="1">1×</button><button data-speed="2">2×</button></div>
 <div class="row" style="margin-top:6px"><button data-act="present" aria-pressed="false">Present</button><button data-act="demo">Reset demo</button></div><p class="status" id="site-status"></p>
 <p class="note">Space plays or pauses. Present: full screen, larger text. Reset demo: every setting back to its default.</p><p class="sr" id="site-live" aria-live="polite"></p></section>
<section data-in="control dataflow placement"><h3>Scene</h3><label>Site <select data-set="scene">${opt('houses', 'Three two-storey houses', st.scene)}${opt('block', 'NHA five-storey block', st.scene)}</select></label><p class="note" id="site-scene-note"></p></section>
<section data-in="control dataflow"><h3>Scenario</h3>
 <label>Survivor in <select data-set="house">${placeOpts()}</select></label>
 <label>Survivor <select data-set="press">${opt('yes', 'holds a button', st.press)}${opt('no', 'cannot press (AUTO)', st.press)}</select></label>
 <label>Button <select data-set="button">${BUTTONS.map(b => opt(b, b, st.button)).join('')}</select></label>
 <label>Intensity <select data-set="intensity">${Object.keys(INTENSITY).map(k => opt(k, `${k} · PGA ${INTENSITY[k]} g`, st.intensity)).join('')}</select></label>
 <p class="note">Intensity → PGA and the ${WAKE_G} g wake threshold are illustrative (PHIVOLCS PEIS read as ≈ MMI bands); the wake duration comes from a shake test.</p>
 <p class="note"><b>Proposed alert rules</b> (pending the S3-14 firmware): a press after shaking is Confirmed; a press with no shaking is Unverified and is checked first; shaking with no press for ${AUTO_WAIT} s sends AUTO; SAFE is logged and no team is sent. Order: confirmed TRAPPED, confirmed NEED HELP, AUTO, unverified.</p></section>
<section data-in="placement" data-scene="houses"><h3>Node spot, one node per house</h3>${HOUSES.map(h => `<label>House ${h.key} <select data-house="${h.key}">${NODE_SPOTS.map(s => opt(s.key, s.name, st.spot[h.key])).join('')}</select></label>`).join('')}
 <p class="note">Mounting height ⚠️ not set (reach range, BP 344); drawn at ${MOUNT_H} m.</p></section>
<section data-in="placement" data-scene="block"><h3>Nodes in the block</h3><p class="note">One node per floor on the stairwell landing wall, at ${MOUNT_H} m above the floor (⚠️ not set). The building size and layout are illustrative until the pilot building is confirmed (SDP).</p></section>
<section data-in="placement control dataflow"><h3>Relay mast spot</h3><label>Spot <select data-set="relayPick">${opt('auto', 'Auto (P1 → P2 → H → E)', 'auto')}${RELAY_SPOTS.map(s => opt(s.key, s.name, '')).join('')}</select></label>
 ${['P1', 'P2', 'H'].map(k => `<label><input type="checkbox" data-access="${k}" checked> ${k} accessible</label>`).join('')}<p class="status" id="site-relay"></p></section>
<section data-in="placement control"><h3>Radio what-if</h3><div class="row"><button data-preset="nominal">Nominal</button><button data-preset="worst">Worst case</button></div>
 ${RADIO_UI.map(([k, label, min, max, stp]) => `<label class="rng">${label}<input type="range" data-radio="${k}" min="${min}" max="${max}" step="${stp}" value="${st.radio[k]}"><output data-out="${k}"></output></label>`).join('')}
 <label>Seed <input type="number" data-radio="seed" min="1" max="99999" step="1" value="${st.radio.seed}"><button data-act="newseed">New seed</button></label><p class="note" id="site-radio-note"></p></section>
<section data-in="control dataflow placement"><h3>Show</h3><label><input type="checkbox" data-show="links" checked> Links</label><label>Labels <select data-set="labels">${opt('point', 'Pointing at it', st.labels)}${opt('over', 'Over it', st.labels)}${opt('off', 'Off', st.labels)}</select></label>
 <label><input type="checkbox" data-show="follow"> Follow the alert (camera)</label><label><input type="checkbox" data-show="big"> Enlarge devices (nodes 3×, console 2×)</label></section>
<section data-in="placement control"><h3>Legend</h3><div class="lg"><i style="background:#2fb36b"></i>Link margin ≥ ${FADE_MARGIN} dB (the fading margin wanted)<i style="background:#e0a021"></i>0–${FADE_MARGIN} dB: works, little room for fading<i style="background:#d9534f"></i>below 0 dB: most packets lost</div>
 <div class="lg" style="margin-top:6px"><i class="dot" style="background:#ff2a2a"></i>Pulse: alert<i class="dot" style="background:#2a6bff"></i>Pulse: ACK<i class="dot" style="background:#2fb36b"></i>Pulse: help message · a pulse that fades halfway was lost</div>
 <p class="note" id="site-legend-note"></p></section>
<section id="site-info" data-in="placement control dataflow"></section>`;
const radioSel = k => panel.querySelector(`[data-radio="${k}"]`);
function syncRadio() {
  const R = st.radio, unit = Object.fromEntries(RADIO_UI.map(r => [r[0], r[5]]));
  for (const [k] of RADIO_UI) { radioSel(k).value = R[k]; panel.querySelector(`[data-out="${k}"]`).textContent = k === 'sf' ? `SF${R.sf}` : k === 'mast' ? `${R.mast.toFixed(2)} m` : `${R[k]}${unit[k] ? ' ' + unit[k] : ''}`; }
  radioSel('seed').value = R.seed;
  $('#site-radio-note').textContent = `SF${R.sf}: sensitivity ≈ ${dbm(sens())} dBm, an alert ≈ ${f0(toa(ALERT_BYTES) * 1000)} ms on air, an ACK ≈ ${f0(toa(ACK_BYTES) * 1000)} ms. Node EIRP ≈ ${f1(R.tx - CABLE.node + GAIN.node)} dBm, relay ≈ ${f1(RELAY_TX - CABLE.relay + GAIN.relay)} dBm. Relay antenna tip ≈ ${f1(relayTipH())} m above its spot (the model is drawn at full mast height).`;
  $('#site-legend-note').textContent = `Illustrative budget at 915 MHz: free-space loss up to the two-ray breakpoint (4·hT·hR/λ, from the antenna heights), then n = ${R.nFar}; + ${R.wall} dB per concrete wall${R.debris ? ` + ${R.debris} dB debris at the nodes` : ''}; − cable loss at each end (node ${CABLE.node}, relay ${CABLE.relay}, console ${CABLE.console} dB, estimates); against SX1262 SF${R.sf} BW125 ≈ ${dbm(sens())} dBm. TX: node and console ${R.tx} dBm (S3-05 radio sheet: 21 dBm, assumed), relay ${RELAY_TX} dBm (≈ 200 mW EIRP with its 8 dBi antenna); antennas ${GAIN.node} / ${GAIN.relay} / ${GAIN.console} dBi (parts register). Fading: random normal, σ = ${R.sigma} dB. Street-level relay spots count every wall on the way. Distances between groups are shortened on screen; labels show the assumed plan distances. Timing is not to scale: pulses are slowed down to be seen and the waits are shortened. Devices are drawn at true size unless enlarged; the person is 1.6 m tall. Click a link, a node or the laptop.`;
}
function fillPlaces() {
  if (!inScene(st.house)) st.house = st.scene === 'block' ? 'F1' : 'B';
  panel.querySelector('[data-set="house"]').innerHTML = placeOpts();
  if (!inScene(uiHouse)) uiHouse = st.house;
  $('#sv-house').innerHTML = scenePlaces().map(p => opt(p.key, p.name, uiHouse)).join('');
  panel.querySelectorAll('section[data-scene]').forEach(s => { s.dataset.sceneOff = s.dataset.scene !== st.scene ? '1' : ''; });
  $('#site-scene-note').textContent = st.scene === 'block'
    ? 'Five-storey NHA block, illustrative size (pilot: Camarin Residences, to confirm). One node per floor on the stairwell landing. Upper floors sit higher, so their links are as strong or stronger (height stops helping once the whole path is within the breakpoint); they also shake more.'
    : 'Three two-storey concrete houses, one node each, on the ground floor.';
}
function setScene(v) {
  st.scene = v; panel.querySelector('[data-set="scene"]').value = v; resetRun(); fillPlaces(); placeAll();
  if (Site.on) { buildViewpoints(); goTo('overview', false); Site.view(view); }
}
// Every control back to the state's values (after Reset demo).
function syncControls() {
  for (const k of ['scene', 'house', 'button', 'intensity', 'press', 'relayPick', 'labels']) { const e = panel.querySelector(`[data-set="${k}"]`); if (e) e.value = st[k]; }
  for (const h of HOUSES) panel.querySelector(`[data-house="${h.key}"]`).value = st.spot[h.key];
  for (const k of ['P1', 'P2', 'H']) panel.querySelector(`[data-access="${k}"]`).checked = st.access[k];
  for (const k of ['links', 'follow', 'big']) panel.querySelector(`[data-show="${k}"]`).checked = st[k];
  syncRadio();
}
function resetDemo() {
  Object.assign(st, JSON.parse(JSON.stringify(DEFAULTS))); saveLabels(); resetRun(); fillPlaces(); syncControls(); placeAll(); info(''); followAt = '';
  if (Site.on) { buildViewpoints(); setFree(false); goTo('overview', false); Site.view(view); }
}
const PRESETS = { nominal: () => ({ radio: { ...RADIO0, seed: st.radio.seed }, relayPick: 'auto' }), worst: () => ({ radio: { ...RADIO0, debris: 20, sigma: 6, seed: st.radio.seed }, relayPick: 'E' }) };
function setPresent(on) {
  const b = panel.querySelector('[data-act="present"]');
  app.classList.toggle('present', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on);
  try { if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.()?.catch?.(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen?.(); } catch { /* full screen not allowed here */ }
  dispatchEvent(new Event('resize'));
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && app.classList.contains('present')) setPresent(false); });
panel.addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act, sp = e.target.closest('[data-speed]')?.dataset.speed, pr = e.target.closest('[data-preset]')?.dataset.preset;
  if (a === 'play') play(); else if (a === 'pause') st.playing = false; else if (a === 'step') { st.playing = false; step(); } else if (a === 'reset') resetRun();
  else if (a === 'present') setPresent(!app.classList.contains('present')); else if (a === 'demo') resetDemo();
  else if (a === 'newseed') { st.radio.seed = 1 + Math.floor(Math.random() * 99999); resetRun(); syncRadio(); }
  else if (a === 'dashboard') window.Nav?.go('#/interfaces/dashboard');
  if (pr) { const p = PRESETS[pr](); st.radio = p.radio; st.relayPick = p.relayPick; panel.querySelector('[data-set="relayPick"]').value = st.relayPick; resetRun(); syncRadio(); placeAll(); }
  if (sp) st.speed = Number(sp);
  syncPanel();
});
panel.addEventListener('input', e => {
  const k = e.target.dataset.radio; if (!k) return;
  const v = Number(e.target.value); if (!Number.isFinite(v)) return;
  st.radio[k] = k === 'seed' ? Math.max(1, Math.round(v)) : v; if (k === 'seed' || k === 'sigma') resetRun(); // the fading draws follow the seed
  syncRadio(); placeAll();
});
panel.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.set === 'scene') { setScene(t.value); return; }
  if (t.dataset.set) st[t.dataset.set] = t.value; if (t.dataset.set === 'labels') saveLabels(); if (t.dataset.house) st.spot[t.dataset.house] = t.value;
  if (t.dataset.access) st.access[t.dataset.access] = t.checked; if (t.dataset.show) st[t.dataset.show] = t.checked;
  if (t.dataset.show === 'follow') followAt = '';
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
const worstLink = () => Math.min(linkConsole().margin, linkConsole(true).margin, ...scenePlaces().flatMap(p => [linkNode(p.key).margin, linkNode(p.key, true).margin]));
let liveSaid = '';
function syncPanel() {
  panel.querySelectorAll('[data-speed]').forEach(b => { const on = Number(b.dataset.speed) === st.speed; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const pb = panel.querySelector('[data-act="play"]'); pb.classList.toggle('on', st.playing); pb.setAttribute('aria-pressed', String(st.playing));
  panel.querySelectorAll('[data-set="relayPick"] option').forEach(o => { if (RELAY_SPOTS.some(s => s.key === o.value)) o.disabled = o.value !== 'E' && !st.access[o.value]; });
  const r = relaySpot(), L = linkConsole(), worst = worstLink();
  $('#site-relay').textContent = `Relay at ${r.name}${st.relayPick === 'auto' ? ' (Auto)' : ''} · to the console ${sgn(L.margin)} dB` +
    (worst < FADE_MARGIN ? ` · ⚠️ weakest link ${sgn(worst)} dB, under the ${FADE_MARGIN} dB fading margin` : '');
  const last = st.log[st.log.length - 1], next = !st.result && st.queue[0]?.label;
  $('#site-status').textContent = `t = ${f1(st.t)} s · ${st.playing ? 'playing' : st.result === 'done' ? 'done' : st.result === 'failed' ? 'done: an alert did not get through' : st.started ? 'paused' : 'ready'}${last ? ' · ' + last[1] : ''}${next ? ` · next: ${next}` : ''}`;
  panel.querySelector('[data-act="step"]').title = next ? `Step: ${next}` : 'Step: start the run';
  // Screen readers hear each new event once, not the running clock.
  if (last && last[1] !== liveSaid) { liveSaid = last[1]; $('#site-live').textContent = last[1]; }
}
function info(html) { $('#site-info').innerHTML = html; }
function linkInfo(L) {
  const s = L.walls === 1 ? '' : 's';
  return `<b>${L.from} → ${L.to}</b>Plan distance (assumed) ${f0(L.d)} m · antennas at ${f1(L.hT)} m and ${f1(L.hR)} m · two-ray breakpoint 4·hT·hR/λ ≈ ${f0(L.bp)} m<br>` +
    `Path loss: free space to ${f0(Math.min(L.d, L.bp))} m ${f1(L.fs)} dB${L.far ? ` + beyond the breakpoint ${f1(10 * st.radio.nFar)}·log10(${f0(L.d)} / ${f0(L.bp)}) = ${f1(L.far)} dB` : ''} + ${L.walls} concrete wall${s} × ${st.radio.wall} dB${L.debris ? ` + ${L.debris} dB debris` : ''} = ${f1(L.pl)} dB<br>` +
    `EIRP ${f1(L.eirp)} dBm (TX ${txOf(L.tx)} dBm − cable ${CABLE[L.tx]} dB + ${GAIN[L.tx]} dBi) · receive antenna ${GAIN[L.rx]} dBi − cable ${CABLE[L.rx]} dB<br>` +
    `Received ≈ ${dbm(L.prx)} dBm · margin ${sgn(L.margin)} dB over ${dbm(L.sens)} dBm (SF${st.radio.sf}; ${FADE_MARGIN} dB wanted for fading) · SNR ≈ ${sgn(L.snr)} dB<br>` +
    `Fading in the run: random normal, σ = ${st.radio.sigma} dB, seed ${st.radio.seed}.<br><i>Illustrative, not a radio survey.</i>`;
}
// Both directions of a link: the reverse one has the other end's TX power.
const pairInfo = (a, b) => `${linkInfo(a)}<br><br>${linkInfo(b)}`;

// Story strip over the scene: where the alert in focus has got to, in seven steps, with the latest event.
const HOP_STEP = { pending: '', sent: 'now', ack: 'done', lost: 'lost' };
function renderStory() {
  const a = st.alerts[st.focus], anyAwake = scenePlaces().some(p => st.nodes[p.key].awake), quakeRun = st.log.some(([, x]) => x.startsWith('Earthquake'));
  const s = [st.quake ? 'now' : quakeRun ? 'done' : st.started ? 'skip' : '', anyAwake ? 'done' : st.quake ? 'now' : '',
    a ? (a.button === 'AUTO' ? 'skip' : 'done') : st.hold ? 'now' : '', ...(a ? a.hops.map(h => HOP_STEP[h.state]) : ['', '', '', ''])];
  if (a?.kind === 'SAFE') s[6] = 'skip';
  story.querySelectorAll('li').forEach((li, i) => { const c = s[i] || '', txt = (c === 'done' ? '✓ ' : c === 'lost' ? '✕ ' : c === 'now' ? '… ' : '') + STEPS[i]; if (li.className !== c) li.className = c; if (li.textContent !== txt) li.textContent = txt; });
  const last = st.log[st.log.length - 1], hold = st.hold ? ` · holding ${st.hold.button} ${f1(Math.min(3, st.t - st.hold.t0))} / 3 s` : '';
  const head = a ? alertName(a) : 'No alert yet';
  story.querySelector('p').textContent = `t = ${f1(st.t)} s · ${head}${hold}${last ? ' · ' + last[1] : ''}`;
}

// Data flow page: the alert in focus (pick another with the chips), its packet, what the relay heard, and the event log.
const flow = el('div', 'site-page'); flow.id = 'site-flow'; flow.hidden = true; stage.append(flow);
flow.innerHTML = `<h2>Data flow</h2><p class="sub" data-f="sub"></p><div class="chips" data-f="chips"></div><div class="hops" data-f="hops"></div><p class="help-row" data-f="help"></p><div data-f="kind"></div>
 <div class="flow-cols"><div><h3>Packet <small class="sub">(emulated node, not a real device)</small></h3><div data-f="packet"></div><h3>Received at the relay</h3><div data-f="rx"></div></div><div><h3>Event log</h3><ol data-f="log"></ol></div></div>`;
const fpart = Object.fromEntries([...flow.querySelectorAll('[data-f]')].map(e => [e.dataset.f, e]));
const setHTML = (e, h) => { if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } }; // only touch what changed
const BADGE = { pending: '… pending', sent: '→ sent', ack: '✓ ACK', lost: '✕ lost' };
const dl = o => `<dl>${Object.entries(o).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
let logRef = null, logShown = 0;
flow.addEventListener('click', e => { const c = e.target.closest('[data-focus]'); if (c) { st.focus = c.dataset.focus; renderFlow(); } });
// Updated in place, so the event log keeps its scroll and the page does not flicker.
function renderFlow() {
  const a = st.alerts[st.focus], k = a?.k || st.hold?.k || st.house, h = a?.hops || freshHops(), r = relaySpot(), n = Object.keys(st.alerts).length;
  const badge = s => `<span class="badge-st ${s}">${BADGE[s]}</span>`;
  const arrow = (i, x) => `<div class="arrow">${badge(h[i].state)}<span>${x}${h[i].note ? ' · ' + h[i].note : ''}</span></div>`;
  setHTML(fpart.sub, `Simulated · sim time ${f1(st.t)} s · relay at ${r.key} · seed ${st.radio.seed} · ${n} alert${n === 1 ? '' : 's'} in this run. Hop states: … pending · → sent · ✓ ACK · ✕ lost.`);
  setHTML(fpart.chips, Object.values(st.alerts).sort((x, y) => RANK(x) - RANK(y)).map(x => `<button type="button" data-focus="${x.k}" class="${x.k === st.focus ? 'on' : ''}" aria-pressed="${x.k === st.focus}">${alertName(x)}</button>`).join(''));
  setHTML(fpart.hops, `<div class="dev">Node<small>${place(k).name} · ${ledName[st.nodes[k].led]}</small></div>${arrow(0, 'LoRa 915 MHz')}<div class="dev">Relay<small>spot ${r.key}</small></div>${arrow(1, 'LoRa 915 MHz')}<div class="dev">Console<small>barangay hall</small></div>${arrow(2, 'USB serial')}<div class="dev">Laptop<small>operator</small></div>`);
  setHTML(fpart.help, `${badge(h[3].state)} ${h[3].name}${h[3].note ? ' · ' + h[3].note : ''}`);
  setHTML(fpart.kind, a ? `<span class="kind">${KIND_TEXT[a.kind]} · proposed rule, pending the S3-14 firmware</span>` : '');
  setHTML(fpart.packet, a ? dl(a.packet) : '<p class="sub">No alert sent yet. Press Play (Simulation control) or hold a button in Interfaces → Survivor UI.</p>');
  setHTML(fpart.rx, a?.rx ? dl(a.rx) : '<p class="sub">Not heard by the relay yet.</p>');
  const ol = fpart.log;
  if (logRef !== st.log) { logRef = st.log; logShown = 0; ol.replaceChildren(); }
  if (!st.log.length) { if (!ol.children.length) ol.append(el('li', 'empty', 'Nothing yet.')); return; }
  ol.querySelector('.empty')?.remove();
  for (; logShown < st.log.length; logShown++) { const [t, x] = st.log[logShown], li = el('li'); li.append(el('time', '', f1(t) + ' s'), document.createTextNode(x)); ol.prepend(li); }
}

// Survivor UI page: the node lid's front panel. The buttons sit in a column, as on the lid; TRAPPED has its own flip guard.
const surv = el('div', 'site-page'); surv.id = 'survivor-ui'; surv.hidden = true; stage.append(surv);
let uiHouse = 'B', uiHold = null, guardUp = false, svMsg = null;
surv.innerHTML = `<h2>Survivor UI · node front panel</h2><p class="sub">Hold a button for 3 s to send from that node. It shares the run with the real-world simulation: the rest of the flow (relay, console, operator) runs from here.</p>
 <label>Node in <select id="sv-house"></select></label>
 <div class="lidp"><div><div class="leds"><span><span class="led" id="sv-rgb"></span>Status</span><span><span class="led" id="sv-low"></span>Low battery</span></div><div class="sv-card" id="sv-card" aria-live="polite"></div></div>
  <div class="btns">${[['SAFE', 'safe'], ['NEED HELP', 'help']].map(([b, c]) => `<button type="button" class="sbtn ${c}" data-btn="${b}"><svg viewBox="0 0 126 126"><circle cx="63" cy="63" r="60"/></svg>${b}<small>Press and hold 3 s</small></button>`).join('')}
   <div class="trapwrap"><button type="button" class="sbtn trap" data-btn="TRAPPED" disabled><svg viewBox="0 0 126 126"><circle cx="63" cy="63" r="60"/></svg>TRAPPED<small>Press and hold 3 s</small></button><button type="button" class="guardlid" id="sv-guard" aria-pressed="false">Guard closed · lift it</button></div></div></div>
 <p id="sv-state" class="sub"></p><p class="sub">The ring is on-screen progress only; what the device's LED does during the hold is set in firmware (S3-14).</p><div id="sv-legend"></div>`;
$('#sv-legend').innerHTML = `<div class="sv-legend">${$('#light-legend').innerHTML}</div>`;
$('#sv-house').onchange = e => { uiHouse = e.target.value; };
$('#sv-guard').onclick = e => { guardUp = !guardUp; const g = e.currentTarget; g.classList.toggle('open', guardUp); g.setAttribute('aria-pressed', String(guardUp)); g.textContent = guardUp ? 'Close the guard' : 'Guard closed · lift it'; surv.querySelector('[data-btn="TRAPPED"]').disabled = !guardUp; };
surv.querySelectorAll('[data-btn]').forEach(b => {
  const hold = () => { if (!b.disabled && uiHold?.b !== b) uiHold = { b, button: b.dataset.btn, t0: performance.now() }; };
  const stop = () => {
    if (uiHold?.b !== b) return; const held = performance.now() - uiHold.t0; uiHold = null; b.querySelector('circle').style.strokeDashoffset = 377;
    if (held > 120 && held < 3000) svMsg = { text: `Released too early (${f1(held / 1000)} s): hold ${b.dataset.btn} for the full 3 s.`, until: performance.now() + 3000 };
  };
  b.addEventListener('pointerdown', e => { try { b.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } hold(); });
  b.addEventListener('pointerup', stop); b.addEventListener('pointercancel', stop); b.addEventListener('lostpointercapture', stop);
  // Keyboard: hold Space or Enter for 3 s.
  b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); hold(); } });
  b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') stop(); }); b.addEventListener('blur', stop);
});
function uiSend(k, button) {
  if (st.result || !st.started) { resetRun(); st.started = true; log('Survivor UI: no earthquake in this run'); }
  st.nodes[k].pressed = true; if (st.hold?.k === k) st.hold = null;
  log(`Survivor UI: ${place(k).name}, ${button} held 3 s`); send(k, button); st.playing = true;
  // Vibrate only after a real tap or key press: browsers block (and log) it otherwise.
  try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(150); } catch { /* not on this device */ }
}
const CARD = { off: '', 'red-blink': 'Sending… waiting for the relay.', 'blue-blink': 'The relay has your alert.', blue: 'The barangay console has your alert.', green: 'Help is on the way.' };
function renderSurvivor() {
  const n = st.nodes[uiHouse], a = st.alerts[uiHouse]; $('#sv-rgb').className = 'led ' + (n.led === 'off' ? '' : n.led);
  surv.querySelector('[data-btn="TRAPPED"]').disabled = !guardUp;
  const say = `${place(uiHouse).name} node · ${n.awake ? 'awake' : 'asleep'} · status LED ${ledName[n.led]}${st.hold?.k === uiHouse ? ` · survivor holding ${st.hold.button}` : ''}`;
  if ($('#sv-state').textContent !== say) $('#sv-state').textContent = say;
  let p = 0, held = null;
  surv.querySelectorAll('[data-btn]').forEach(b => {
    let q = 0;
    if (uiHold?.b === b) q = (performance.now() - uiHold.t0) / 3000;
    else if (st.hold?.k === uiHouse && st.hold.button === b.dataset.btn) q = (st.t - st.hold.t0) / 3;
    b.querySelector('circle').style.strokeDashoffset = String(377 * (1 - Math.min(1, q)));
    const label = q > 0 ? `Holding… ${f1(Math.max(0, 3 - 3 * q))} s left` : 'Press and hold 3 s', sm = b.querySelector('small'); if (sm.textContent !== label) sm.textContent = label;
    if (q > p) { p = q; held = b.dataset.btn; }
  });
  // The big card: what the survivor needs to know now.
  let card, sub = '';
  if (held) card = `Holding ${held}… ${f1(Math.min(3, 3 * p))} of 3 s`;
  else if (svMsg && performance.now() < svMsg.until) card = svMsg.text;
  else if (a?.end === 'failed' && n.led === 'red-blink') { card = 'No link: the alert did not reach the relay.'; sub = 'Try again later, or move the relay to another spot.'; }
  else if (a) { card = CARD[n.led] || 'Sent.'; sub = `${a.button} · ${KIND_TEXT[a.kind]} (proposed rule)`; }
  else card = n.awake ? 'Ready. Hold a button for 3 s.' : 'Asleep. A button press wakes it.';
  const html = `${card}${sub ? `<small>${sub}</small>` : ''}`; if ($('#sv-card').dataset.h !== html) { $('#sv-card').dataset.h = html; $('#sv-card').innerHTML = html; }
  if (uiHold && performance.now() - uiHold.t0 >= 3000) { const { button, b } = uiHold; uiHold = null; b.querySelector('circle').style.strokeDashoffset = 377; uiSend(uiHouse, button); }
}

// Laptop screen: this run's alerts, most urgent first. (The Dashboard page is a separate demo with its own test data.)
let screenAt = 0;
const KIND_COL = { Confirmed: '#ff5a4f', Unverified: '#e0a021', AUTO: '#4f8dff', SAFE: '#2fb36b' };
function drawScreen() {
  const c = screenTex.image, g = c.getContext('2d'), list = Object.values(st.alerts).filter(a => a.onLaptop !== null).sort((x, y) => RANK(x) - RANK(y) || x.onLaptop - y.onLaptop);
  g.fillStyle = '#0f1720'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#c2410c'; g.fillRect(0, 0, c.width, 34);
  g.fillStyle = '#fff'; g.font = '600 18px system-ui'; g.fillText('KALASAG console · simulated alerts', 14, 23);
  g.font = '15px system-ui';
  if (!list.length) { g.fillStyle = '#8b97ab'; g.fillText(st.started ? 'Waiting for alerts…' : 'No run yet', 14, 70); }
  list.slice(0, 6).forEach((a, i) => {
    const y = 66 + i * 36, state = a.kind === 'SAFE' ? 'logged' : a.hops[3].state === 'ack' ? 'team on the way' : a.hops[3].state !== 'pending' ? 'team sent' : a.kind === 'Unverified' ? 'check first' : 'waiting';
    g.fillStyle = KIND_COL[a.kind]; g.fillRect(14, y - 13, 8, 18);
    g.fillStyle = '#e7ecf2'; g.fillText(alertName(a), 30, y); g.fillStyle = '#8b97ab'; g.fillText(state, 360, y);
  });
  g.fillStyle = '#2b3a48'; g.fillRect(0, c.height - 40, c.width, 40); g.fillStyle = '#cfd8e3'; g.font = '13px system-ui';
  g.fillText('Simulation · the Dashboard demo uses its own test data', 14, c.height - 15);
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
  if (hit === 'laptop') { info(`<b>BDRRMC laptop (simulation)</b>The screen lists this run's alerts, most urgent first. The Interfaces → Dashboard page is a separate demo with its own test data; it does not show this run.<br><button type="button" data-act="dashboard" style="margin-top:6px">Open the Dashboard demo</button>`); return; }
  if (hit === 'relay') { const r = relaySpot(); info(`<b>Relay tower at ${r.name}</b>Antenna tip ≈ ${f1(relayH())} m above the street${r.y ? ` (mast on a ${r.y} m roof)` : ''}. ${r.ground ? 'Street-level spot: links count every wall on the way.' : 'Links count only the walls of the building they leave.'}<br>${pairInfo(linkConsole(), linkConsole(true))}`); return; }
  const [kind, k] = hit.split(':');
  if (kind === 'link') info(k === 'console' ? pairInfo(linkConsole(), linkConsole(true)) : pairInfo(linkNode(k), linkNode(k, true)));
  if (kind === 'node') { const n = st.nodes[k], pl = place(k); info(`<b>${pl.name} node</b>${pl.house ? nodeSpot(k).name : 'Stairwell landing wall'} · height ⚠️ not set (drawn at ${MOUNT_H} m above the floor)<br>${n.awake ? `Awake · felt ≈ ${n.felt.toFixed(3)} g` : 'Asleep'} · LED ${ledName[n.led]}<br>${pairInfo(linkNode(k), linkNode(k, true))}`); }
});

/* ---------- per-frame update ---------- */
const LED_HEX = { off: 0xc6d2d8, 'red-blink': 0xff2a2a, 'blue-blink': 0x2a6bff, blue: 0x2a6bff, green: 0x2aff6a };
const tmp = new T.Vector3();
let flowAt = 0, view = null, followAt = '';
// Follow the alert: the camera goes where the alert in focus is (its node, the relay, the hall).
function followTarget() {
  const a = st.alerts[st.focus];
  if (!a) return st.hold ? st.hold.k : '';
  const [, h1, h2, h3] = a.hops.map(h => h.state);
  if (h3 === 'ack') return a.k; if (h3 !== 'pending') return 'relay';
  if (h2 !== 'pending' || h1 === 'ack') return 'hall'; if (h1 !== 'pending' || a.relayHas) return 'relay';
  return a.k;
}
function update(dt) {
  if (st.playing) advance(dt * st.speed);
  const now = performance.now();
  if (!surv.hidden) renderSurvivor();
  if (!Site.on) return;
  // earthquake: the whole site shakes, the buildings sway a little on their own (a banner only, under reduced motion)
  quakeTag.hidden = !st.quake; if (st.quake) quakeTag.textContent = `SHAKING · intensity ${st.intensity}`;
  const q = st.playing && !calm.matches && st.quake, a = q ? Math.max(0, q.pga * 6 * Math.min(1, st.t - q.t0, (q.t0 + q.dur - st.t) / 1.5)) : 0;
  world.position.set(a ? (Math.random() - .5) * a : 0, a ? (Math.random() - .5) * a * .5 : 0, a ? (Math.random() - .5) * a : 0);
  world.children.forEach(g => { if (g.userData.house || g.userData.block) g.rotation.z = a ? Math.sin(now / 90 + g.position.x) * a * .004 : 0; });
  // LEDs: model lens and the marker above each node
  const blinkOn = calm.matches || (now % 1400) < 700;
  for (const p of scenePlaces()) {
    const n = st.nodes[p.key], o = nodeObjs[p.key], hex = LED_HEX[n.led], lit = n.led !== 'off' && (!n.led.endsWith('blink') || blinkOn);
    if (o.mats.rgb) { o.mats.rgb.color.setHex(lit ? hex : 0xc6d2d8); o.mats.rgb.emissive.setHex(lit ? hex : 0); o.mats.rgb.emissiveIntensity = lit ? 1.4 : 0; }
    o.mark.material.color.setHex(lit ? hex : n.awake ? 0xffffff : 0x8b97ab);
    o.label.text = `${p.name} node · ${n.awake ? (n.felt ? n.felt.toFixed(3) + ' g' : 'awake') : 'asleep'}`;
  }
  // packet pulses along the links
  st.pulses = st.pulses.filter(p => {
    const k = (st.t - p.t0) / p.dur;
    if (k >= 1 || k < 0) { world.remove(p.s); return false; }
    p.s.position.lerpVectors(p.a, p.b, p.lost ? Math.min(k, .55) : k); p.s.material.opacity = p.lost && k > .55 ? 1 - (k - .55) / .45 : 1; return true;
  });
  placeLabels(); // only those of the current scene
  if (st.follow && view === 'control') { const tgt = followTarget(); if (tgt && tgt !== followAt) { followAt = tgt; goTo(tgt, false); } }
  if (now - screenAt > 500) { screenAt = now; drawScreen(); }
  if (now - flowAt > 200) { flowAt = now; syncPanel(); story.hidden = !(view === 'control' && st.started); if (!story.hidden) renderStory(); if (!flow.hidden) renderFlow(); }
}

/* ---------- viewpoints ---------- */
const VIEWS = {
  houses: [['overview', 'Whole site'], ['houses', 'Houses'], ['A', 'House A'], ['B', 'House B'], ['C', 'House C'], ['relay', 'Relay'], ['hall', 'Barangay hall']],
  block: [['overview', 'Whole site'], ['block', 'NHA block'], ...PLACES.block.map(p => [p.key, p.name]), ['relay', 'Relay'], ['hall', 'Barangay hall']],
};
function frame(v) {
  const k = v[0]; let pos, look;
  if (k === 'overview') { look = V3(-2, 0, -8); pos = V3(18, 80, 92); }
  else if (k === 'houses') { look = V3(0, 2, 0); pos = V3(4, 18, 40); }
  else if (k === 'block') { look = V3(BLOCK.at[0], 7, BLOCK.at[1]); pos = V3(BLOCK.at[0] + 8, 16, BLOCK.at[1] + 44); }
  else if (ALL.some(p => p.key === k)) { look = nodePos(k); pos = look.clone().add(place(k).house ? V3(4, 2.2, 9) : V3(1.6, 1, 7)); }
  else if (k === 'relay') { const r = relaySpot(); look = V3(r.at[0], r.y + 2.2, r.at[1]); pos = look.clone().add(V3(6, 2.5, 11)); }
  else { look = V3(HALL.at[0], .9, HALL.at[1] - 1.5); pos = look.clone().add(V3(1.2, 1.1, 3.4)); }
  return { pos, look, dist: pos.distanceTo(look), range: [-1e9, 1e9] };
}

const Site = window.Site = {
  on: false, frame, update,
  get viewpoints() { return VIEWS[st.scene]; },
  apply(on) {
    if (on) {
      if (!built) build();
      this.on = true; sepT = xrT = 0;
      root.visible = relayRoot.visible = consoleRoot.visible = wall.visible = floor.visible = grid.visible = false;
      Object.values(window.Measured?.views || {}).forEach(v => { v.group.visible = false; });
      site.visible = true; labelLayer.hidden = st.labels === 'off'; app.classList.add('site-mode');
      sel = null; activeParts = []; activePick = []; renderPartList([]);
      $('#node-title').textContent = 'KALASAG · real-world simulation';
      $('#node-subtitle').textContent = 'Survivor nodes · relay mast spots P1, P2, H, E · console at the barangay hall · true-size devices · 1 unit = 10 cm, gaps shortened';
      $('#cap').style.display = 'none'; cam.far = 3000; cam.updateProjectionMatrix();
      // The site opens in Orbit: drag turns around the view, which suits a first look better than free cam.
      placeAll(); buildViewpoints(); setFree(false); goTo(currentVp(), true);
    } else if (this.on) {
      this.on = false; site.visible = false; labelLayer.hidden = quakeTag.hidden = story.hidden = true; app.classList.remove('site-mode');
    }
  },
  view(name) {
    view = name;
    panel.hidden = !(this.on && name);
    panel.querySelectorAll('section[data-in]').forEach(s => { s.hidden = !s.dataset.in.split(' ').includes(name) || s.dataset.sceneOff === '1'; });
    flow.hidden = !(this.on && name === 'dataflow'); if (!flow.hidden) renderFlow();
    surv.hidden = name !== 'survivor'; if (!surv.hidden) renderSurvivor();
    if (this.on) syncPanel();
  },
  state: st, places: () => scenePlaces().map(p => p.key), setScene, resetDemo,
  links: () => ({ ...Object.fromEntries(scenePlaces().map(p => [p.key, linkNode(p.key)])), console: linkConsole() }), relaySpot, play, step, reset: resetRun,
};
fillPlaces(); syncRadio();
})();
