/* Real-world simulation: survivor nodes, relay towers on high ground and the console beside the BDRRMC laptop at the barangay
   hall, with a scripted run in simulated time, on a true-size map. The maps: Barangay 175 from open data (site-map-175.js,
   the default) and an illustrative one (site-map.js); map-kit.js has what they share. The map gives the node places, the
   relay spots, the hall, the views and the ground heights. The V1.0 prototype has one relay tower ("As built"); the
   "Network" puts towers on several spots and the alert travels tower to tower.
   earthquake → nodes wake → a survivor holds a button 3 s → node → relay (ACK) → [relay → relay (ACK)] → console → laptop
   (ACK) → console ACK and help back along the same route.
   Scale 1 unit = 10 cm. Neither map is a survey.
   The link budget is illustrative, not a radio survey. The alert rules marked "proposed" wait for the firmware (S3-14).
   The Heatmap tab paints or raises the signal from the towers, the nodes or both over the map (heat.js, heat-worker.js).
   Uses the viewer's globals from index.html (T, scene, cam, the three device roots, activeParts, goTo, setFree, …) and is
   driven by nav.js: Site.apply(on), Site.view(name), Site.update(dt) from loop(), Site.viewpoints / Site.frame for the camera. */
(function () {
'use strict';
const U = 10; // scene units per metre
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const f1 = v => (Math.round(v * 10) / 10).toFixed(1), f0 = v => String(Math.round(v)), sgn = v => (v >= 0 ? '+' : '−') + f0(Math.abs(v)), dbm = v => (Math.round(v) < 0 ? '−' : '') + f0(Math.abs(v));

/* ---------- site plan (metres: x east, z south, y up), from the chosen map ---------- */
const MAP = window.SiteMaps.current(), STOREY = MAP.storey, WALL_T = .15, { turned, toWorld } = window.MapKit;
const gy = (x, z) => MAP.groundY(x, z); // ground height
// A node house's spots, in the house's own directions (hw, hd: half its width and depth; the front is +z).
const NODE_SPOTS = [
  { key: 'rec', name: 'Inner concrete wall by the exit (recommended)', at: (hw, hd) => [.12, hd - 2.4], face: [1, 0] },
  { key: 'col', name: 'Column by the front corner', at: (hw, hd) => [hw - .3, hd - .3], face: [-1, 0] },
  { key: 'back', name: 'Back wall', at: (hw, hd) => [hw / 2, .12 - hd], face: [0, 1] },
];
const MOUNT_H = 1.4; // mounting height ⚠️ not set (reach range and BP 344); drawn at 1.4 m above each floor
// The map's places, one node each: a house, or an NHA block (its stairwell is 3.5 m from one end; the node is on the landing
// wall, on the floor picked for it in the panel). Each node can be switched off in the Nodes & towers table.
const ALL = MAP.places.map(p => p.block ? { ...p, get name() { return `${p.name} · Floor ${st.floors[p.key]}`; } } : p);
const HOUSE_KEYS = ALL.filter(p => p.house).map(p => p.key), BLOCK_KEYS = ALL.filter(p => p.block).map(p => p.key);
const bldOf = k => place(k).house || place(k).block, stairX = b => b.w / 2 - 3.5, D_FACE = [1, 0];
// A relay spot: at [x, z], g the ground (or base) height there, y the roof's height above it (0 on the ground). A spot the
// map marks later (Barangay 175's emergency ground spot E) is held back: not drawn, listed or used.
const RELAY_SPOTS = MAP.relays.filter(s => !s.later).map(s => ({ ...s })), ROOF_SPOTS = RELAY_SPOTS.filter(s => !s.ground), GROUND_SPOT = RELAY_SPOTS.find(s => s.ground);
const HALL = MAP.hall, hallPt = (x, y, z) => { const [p, q] = toWorld(HALL, x, z); return V3(p, (HALL.base || 0) + y, q); };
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

/* ---------- illustrative link budget (radio.js), with this page's settings ---------- */
const RD = window.Radio, { FADE_MARGIN, RELAY_TX, GAIN, CABLE, LIGHT_WALL, GI_ROOF, weissberger } = RD;
const CONSOLE_H = 1.05, NODE_TIP = .3, ANT_ON_MAST = .85;
const RADIO0 = { wall: 12, slab: 15, nFar: 3.5, tx: 21, mast: 3.2, sigma: 4, sf: 9, debris: 0, seed: 7 };
const RADIO_UI = [ // key, label, min, max, step, unit
  ['wall', 'Wall loss', 6, 20, 1, 'dB'], ['slab', 'Slab loss', 5, 30, 1, 'dB'], ['nFar', 'n beyond breakpoint', 2.5, 4.5, .1, ''], ['tx', 'Node / console TX', 2, 22, 1, 'dBm'],
  ['mast', 'Relay mast', 1.15, 3.2, .05, 'm'], ['sigma', 'Fading σ', 0, 8, .5, 'dB'], ['sf', 'Spreading factor', 7, 12, 1, 'SF'], ['debris', 'Debris at nodes', 0, 30, 1, 'dB'],
];
// LoRa time on air (Semtech AN1200.13): BW 125 kHz, CR 4/5, 8-symbol preamble, explicit header, CRC on.
function toa(bytes, sf = st.radio.sf, bw = 125e3) { const ts = 2 ** sf / bw, de = ts > .016 ? 1 : 0; return (12.25 + 8 + Math.max(Math.ceil((8 * bytes - 4 * sf + 44) / (4 * (sf - 2 * de))) * 5, 0)) * ts; }
const ALERT_BYTES = 24, ACK_BYTES = 6;
const OB_NAMES = { chb: ['concrete wall', 'concrete walls'], light: ['light wall', 'light walls'], part: ['partition', 'partitions'], fence: ['perimeter wall', 'perimeter walls'], slab: ['slab', 'slabs'], gi: ['tin roof', 'tin roofs'] };
const obDb = () => RD.obDb(st.radio), obstruct = (a, b) => RD.obstruct(MAP.obstacles(a, b), st.radio);
const sens = () => RD.sens(st.radio), txOf = kind => RD.txOf(kind, st.radio);
// tx and rx are the device kinds ('node', 'relay', 'console'); ob what the path crosses; hT and hR the antenna heights in metres.
const budget = (tx, rx, ob, hT, hR, debris = 0) => RD.budget(tx, rx, ob, hT, hR, debris, st.radio);

/* ---------- state ---------- */
// heat.js is optional (build() checks window.HeatMap too): without it the colour list holds only the default.
const HEAT_PALETTES = window.HeatMap?.PALETTES || { links: ['Red → green, like the links'] };
let savedPalette = 'links'; try { savedPalette = localStorage.getItem('kalasag-heat-colours') || 'links'; } catch { /* storage blocked */ }
const DEFAULTS = {
  spot: Object.fromEntries(HOUSE_KEYS.map(k => [k, 'rec'])), floors: Object.fromEntries(BLOCK_KEYS.map(k => [k, 3])), nodeOn: Object.fromEntries(ALL.map(p => [p.key, true])), relayPick: 'auto', access: Object.fromEntries(ROOF_SPOTS.map(s => [s.key, true])),
  net: 'network', towers: MAP.towers, // "As built: 1 tower" sets net: 'one'
  house: MAP.first, button: 'TRAPPED', intensity: 'VII', press: 'yes', links: true, labels: 'point', follow: false, big: false, speed: 1, radio: RADIO0,
  houses: 'show', heat: { show: 'off', src: 'towers', value: 'signal', h: { node: 1.7, relay: 4 }, k: MAP.terrain ? 2 : 1, palette: HEAT_PALETTES[savedPalette] ? savedPalette : 'links' },
};
// The label mode ("Pointing at it", "Over it", "Off") is remembered in this browser.
const LABEL_MODES = ['point', 'over', 'off'];
let savedLabels = 'point'; try { savedLabels = localStorage.getItem('kalasag-site-labels') || 'point'; } catch { /* storage blocked */ }
const saveLabels = () => { try { localStorage.setItem('kalasag-site-labels', st.labels); } catch { /* storage blocked */ } };
// The map's look (View tab: Solid or See-through), remembered in this browser; setLook() below.
const GRID_M = 25;
let savedLook = 'solid'; try { savedLook = localStorage.getItem('kalasag-site-look') === 'grid' ? 'grid' : 'solid'; } catch { /* storage blocked */ }
let look = savedLook, gridLines = null; const lookOrig = new Map();

const st = {
  ...JSON.parse(JSON.stringify(DEFAULTS)), labels: LABEL_MODES.includes(savedLabels) ? savedLabels : 'point',
  playing: false, started: false, t: 0, queue: [], log: [], nodes: {}, alerts: {}, focus: null, pulses: [], quake: null, hold: null, result: '', opQ: [], opBusy: false,
};
const freshNodes = () => Object.fromEntries(ALL.map(p => [p.key, { led: 'off', awake: false, felt: 0, seq: 0, pressed: false }]));
// The hops of one alert along its route of towers: one radio leg per hop to the console, the USB link, the help back.
const freshHops = (route = []) => [...(route.length ? [`Node → ${route[0]}`, ...route.slice(1).map((t, i) => `${route[i]} → ${t}`), `${route[route.length - 1]} → Console`] : ['Node → Relay', 'Relay → Console']),
  'Console → Laptop (USB)', `Help: Console → ${[...route].reverse().join(' → ') || 'Relay'} → Node`].map(name => ({ name, state: 'pending', note: '' }));
const iUsb = a => a.hops.length - 2, iHelp = a => a.hops.length - 1;
st.nodes = freshNodes();
const place = k => ALL.find(p => p.key === k), floorOf = k => place(k).block ? Number(st.floors[k]) - 1 : 0, siteOf = p => p.block ? p.site + floorOf(p.key) * .12 : p.site;
// The nodes switched on: only they wake, send, route and draw links.
const isOn = k => !!st.nodeOn[k], LIVE = () => ALL.filter(p => isOn(p.key));
const nodeSpot = k => NODE_SPOTS.find(s => s.key === st.spot[k]);
// As built: one tower, at the hand-picked spot or the first one that can be reached in the map's Auto order (the ground spot last).
// When no spot in the Auto order can be reached (Barangay 175: P1, M and R all unticked), Auto takes the first reachable
// relay spot instead (H there); setAccess always leaves one spot reachable.
const spotOf = k => RELAY_SPOTS.find(s => s.key === k), AUTO = MAP.auto.filter(spotOf), AUTO_TEXT = AUTO.join(' → ');
const relaySpot = () => st.relayPick === 'auto' ? AUTO.map(spotOf).find(reachable) || RELAY_SPOTS.find(reachable) : spotOf(st.relayPick);
const reachable = s => s.ground || st.access[s.key];
const towersOn = () => { const t = st.net === 'one' ? [relaySpot()] : RELAY_SPOTS.filter(s => st.towers[s.key] && reachable(s)); return t.length ? t : [relaySpot()]; };
const nodePlan = k => { const b = bldOf(k), [x, z] = place(k).block ? [stairX(b) + .12, 1] : nodeSpot(k).at(b.w / 2, b.d / 2); return toWorld(b, x, z); };
const nodeFace = k => turned(bldOf(k).rot, ...(place(k).block ? D_FACE : nodeSpot(k).face));
// Heights above the street (nodeY, nodeH, towerH), and where that street is (baseOf, a spot's g).
const baseOf = k => bldOf(k).base || 0;
const nodeY = k => floorOf(k) * STOREY + MOUNT_H;
const nodeH = k => nodeY(k) + NODE_TIP, relayTipH = () => st.radio.mast + ANT_ON_MAST;

const spatialId = k => place(k).house ? `BRGY-${k}-GF-${st.spot[k].toUpperCase()}` : `${place(k).sid}-F${st.floors[k]}-STAIR`;
// A radio link from one end to another: a node ('A'), a tower ('P1') or 'console'. The sender's TX power counts, so the
// two directions of a path differ.
const towerH = s => s.y + relayTipH(), consolePt = () => { const [x, z] = toWorld(HALL, .45, -1.5); return [x, (HALL.base || 0) + CONSOLE_H, z]; };
const endOf = e => {
  if (e === 'console') return { kind: 'console', pt: consolePt(), h: CONSOLE_H, name: 'console' };
  const s = spotOf(e); if (s) return { kind: 'relay', pt: [s.at[0], s.g + towerH(s), s.at[1]], h: towerH(s), name: `relay ${e}` };
  const p = nodePlan(e); return { kind: 'node', pt: [p[0], baseOf(e) + nodeH(e), p[1]], h: nodeH(e), name: `${place(e).name} node` };
};
function link(from, to) {
  const a = endOf(from), b = endOf(to), deb = a.kind === 'node' || b.kind === 'node' ? st.radio.debris : 0;
  return { ...budget(a.kind, b.kind, obstruct(a.pt, b.pt), a.h, b.h, deb), from: a.name, to: b.name, ends: [from, to] };
}
const both = (a, b) => Math.min(link(a, b).margin, link(b, a).margin); // a hop needs both ways: the ACK comes back
/* Routing, set at install and worked out again whenever the towers, the spots or the radio change. Each node uses the tower
   it reaches with the best margin. Each tower forwards along the route to the console whose weakest link is strongest,
   fewer hops on a tie, and never over a link below 0 dB. (Fewest hops alone would send every tower straight to the
   console here: their direct links work, but with less margin than going through M.) */
let net = { towers: [], up: {}, node: {} };
function route() {
  const T = towersOn().map(s => s.key), memo = {}, m = (a, b) => memo[a + '|' + b] ??= both(a, b), up = {};
  for (const k of T) {
    let best = null;
    const walk = (cur, path, bn) => {
      const c = m(cur, 'console'); if (c >= 0) { const b = Math.min(bn, c); if (!best || b > best.bn + 1e-9 || (Math.abs(b - best.bn) <= 1e-9 && path.length < best.path.length - 1)) best = { bn: b, path: [...path, 'console'] }; }
      for (const n of T) if (!path.includes(n)) { const lm = m(cur, n); if (lm >= 0) walk(n, [...path, n], Math.min(bn, lm)); }
    };
    walk(k, [k], Infinity); up[k] = best;
  }
  const node = {};
  for (const p of LIVE()) {
    const ok = T.filter(k => up[k]), pool = ok.length ? ok : T, tw = pool.reduce((x, y) => m(p.key, y) > m(p.key, x) ? y : x);
    node[p.key] = { tower: tw, margin: m(p.key, tw), path: [p.key, ...(up[tw]?.path || [tw, 'console'])] };
  }
  net = { towers: T, up, node, m }; // m: a hop's margin both ways (worked out once per route)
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
let relayModel = null, mapGroup = null, hallGroup = null, built = false, consoleMark = null, nodeObjs = {}, relayObjs = {}, consoleObj = null, laptopScreen = null, screenTex = null, linkObjs = {}, nodeGroups = [], areaLabel = {}, spotRings = {}, rubble = {}, person = null;

function snapshot(src, hide, size, anchor) {
  placeParts(0);
  const list = []; src.traverse(o => list.push(o));
  // clone() JSON-copies userData, and the viewer keeps circular part records there: leave it out of the copy.
  const data = list.map(o => o.userData); list.forEach(o => { o.userData = {}; });
  const vis = src.visible; src.visible = true; const c = src.clone(true); src.visible = vis;
  list.forEach((o, i) => { o.userData = data[i]; });
  const copy = []; c.traverse(o => copy.push(o));
  list.forEach((o, i) => { if (i && (hide.includes(o) || !o.visible || o.isSprite)) copy[i].parent?.remove(copy[i]); }); // no wire tags (sprites)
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
// short: the tag it shrinks to when it has no room; far: beyond this many metres from the camera it shows only its short
// tag (farShort) or not at all (level of detail). icon: the kind's picture before the text; kind: node, relay or console,
// which colours its leader line; mark: the device's badge, which no label may cover.
function addLabel(text, pos, cls = '', o = {}) {
  const e = el('span', 'site-label ' + cls), t = el('span', 't', text); if (o.icon) e.insertAdjacentHTML('beforeend', o.icon); e.append(t);
  e.style.visibility = 'hidden'; e.style.opacity = '0'; labelLayer.append(e);
  const l = { e, t, kind: o.kind || '', mark: o.mark || null, pos, text, short: o.short || '', lift: o.lift || 0, pri: o.pri ?? 3, far: o.far ?? Infinity, farShort: !!o.farShort, on: true, id: labels.length,
    slot: -1, compact: false, ox: 0, oy: 0, blocked: 0, roomAt: 0, dropped: false, op: 0, dims: null, dimsFor: '' };
  labels.push(l); return l;
}
/* Labels hold still. In "Pointing at it" each label keeps the place it has in a fan above its dot (then below) for as long
   as that place stays clear, and moves only after it has been covered for BLOCK_MS. It shrinks to its short tag, or a place
   name or link margin drops out, the same way, and it grows back or returns only after its room has stayed free for
   ROOM_MS. A label follows its dot exactly; only a change of place glides (about 0.12 s), and labels fade in and out.
   The leader runs from the label's nearest edge to a dot on the object (as placeTags()). Labels do not shake in the
   earthquake. */
const FAN = [[0, -36], [-64, -36], [64, -36], [0, -64], [-96, -64], [96, -64], [0, -92], [-128, -36], [128, -36], [0, -120], [0, 36], [-64, 36], [64, 36]];
const BLOCK_MS = 250, ROOM_MS = 400;
const leaderDot = (x, y) => `M${x - 2.2} ${y}a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0`;
// The overlays no label may cover (title, Go to row, control bar, story strip, map card, open menu), read a few times a second.
const UI_SEL = ['.ttl', '#inspection-nav', '#ctl', '#site-story', '#site-map-card', '#goto-pop', '#sp-open'];
let uiRects = [], uiAt = 0, hotLabel = null, settleUntil = 0;
// For a moment after the page opens or the window changes size, the overlays may still move: labels re-place at once then.
const settle = (ms = 1000) => { settleUntil = performance.now() + ms; uiAt = 0; };
addEventListener('resize', () => settle(600));
// Width and height of the full text and of the short tag, measured once per text (not every frame).
function measure(l) {
  const key = l.text + '|' + l.short; if (l.dimsFor === key) return l.dims;
  const e = l.e, t = l.t, was = t.textContent, wasC = e.classList.contains('compact');
  e.classList.remove('compact'); t.textContent = l.text; const full = [e.offsetWidth, e.offsetHeight]; let short = full;
  if (l.short) { e.classList.add('compact'); t.textContent = l.short; short = [e.offsetWidth, e.offsetHeight]; }
  e.classList.toggle('compact', wasC); t.textContent = was;
  if (full[0]) { l.dimsFor = key; l.dims = { full, short }; }
  return { full, short };
}
function fadeLabel(l, on, k) {
  l.op = k >= 1 ? (on ? 1 : 0) : l.op + ((on ? 1 : 0) - l.op) * k; if (l.op < .03) l.op = 0; else if (l.op > .97) l.op = 1;
  const v = l.op ? 'visible' : 'hidden', o = String(Math.round(l.op * 100) / 100);
  if (l.e.style.visibility !== v) l.e.style.visibility = v; if (l.e.style.opacity !== o) l.e.style.opacity = o;
}
/* Level of detail by size on screen. A link's label shows only while its line is at least LINK_PX long on screen (a shorter
   line cannot be told apart, so neither can its label). A group's node labels merge into the group's one label when two of
   their dots come closer than GROUP_IN px and split again past GROUP_OUT px; the place's own name (the NHA's) hides while the
   group's label stands for it. A label in focus (hotLabel) always shows. A link's label sits on its line (no leader), at the
   middle or, when that is taken, further along it (ALONG). */
const LINK_PX = 120, GROUP_IN = 60, GROUP_OUT = 76, ALONG = [.5, .4, .6, .3, .7, .22, .78], sA = new T.Vector3(), sB = new T.Vector3();
// A link's two ends on the screen (px), lifted as its line is on the raised heatmap; null when one is behind the camera.
function linkEnds(l, W, H) {
  const [a, b] = l.ends; sA.copy(a); sA.y += liftAt(a); sB.copy(b); sB.y += liftAt(b); sA.project(cam); sB.project(cam);
  return sA.z >= 1 || sB.z >= 1 ? null : [(sA.x + 1) / 2 * W, (1 - sA.y) / 2 * H, (sB.x + 1) / 2 * W, (1 - sB.y) / 2 * H];
}
const screenGap = (a, b, W, H) => { sA.copy(a).project(cam); sB.copy(b).project(cam); return sA.z >= 1 || sB.z >= 1 ? Infinity : Math.hypot((sA.x - sB.x) * W / 2, (sA.y - sB.y) * H / 2); };
function groupNodes(W, H) {
  for (const g of nodeGroups) {
    const ls = g.keys.map(k => nodeObjs[k].label); let min = Infinity;
    g.pos.set(0, 0, 0); for (const l of ls) g.pos.add(l.pos); g.pos.divideScalar(ls.length);
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) min = Math.min(min, screenGap(ls[i].pos, ls[j].pos, W, H));
    g.min = min; g.grouped = min < (g.grouped ? GROUP_OUT : GROUP_IN); for (const l of ls) l.merged = g.grouped; g.label.on = g.grouped; if (g.area) g.area.merged = g.grouped;
    const off = g.keys.filter(k => !isOn(k)).length; g.label.text = `${g.name} · ${g.keys.length} nodes${off ? ` (${off} off)` : ''}`;
  }
}
function placeLabels(dt = .016) {
  const mode = st.labels, W = stage.clientWidth, H = stage.clientHeight, now = performance.now(), shown = [];
  labelLayer.hidden = mode === 'off'; if (mode === 'off') return;
  groupNodes(W, H);
  const glide = 1 - Math.exp(-dt / .12), fade = 1 - Math.exp(-dt / .09);
  for (const l of labels) {
    let vis = l.on && !(l.merged && l !== hotLabel) && !(l.e.classList.contains('link') && !st.links), near = true, ends = null;
    if (vis) { tmp.copy(l.pos); tmp.y += l.ends ? (liftAt(l.ends[0]) + liftAt(l.ends[1])) / 2 : liftAt(l.pos); if (mode === 'over') tmp.y += l.lift * U; near = cam.position.distanceTo(tmp) <= l.far * U || l === hotLabel; if (!near && !l.farShort) vis = false; tmp.project(cam); }
    if (vis && l.ends) { ends = linkEnds(l, W, H); if (l !== hotLabel && (!ends || Math.hypot(ends[2] - ends[0], ends[3] - ends[1]) < LINK_PX)) vis = false; } // too short on screen to tell apart
    if (!vis || tmp.z >= 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) { fadeLabel(l, false, vis ? 1 : fade); if (vis || !l.op) l.slot = -1; continue; }
    const q = { l, near, x: (tmp.x + 1) / 2 * W, y: (1 - tmp.y) / 2 * H }; shown.push(q);
    if (ends) q.fan = ALONG.map(t => [ends[0] + (ends[2] - ends[0]) * t - q.x, ends[1] + (ends[3] - ends[1]) * t - q.y]); // on its line
  }
  const d = { node: '', relay: '', console: '', '': '' }; // leader lines, one path per kind (its colour)
  const setText = (l, compact) => { if (compact !== l.compact) { l.compact = compact; l.e.classList.toggle('compact', compact); } const t = compact ? l.short : l.text; if (l.t.textContent !== t) l.t.textContent = t; };
  if (mode === 'over') {
    for (const q of shown) { const l = q.l, c = !q.near && !!l.short; setText(l, c); const [w, h] = measure(l)[c ? 'short' : 'full']; q.tx = q.x - w / 2; q.ty = q.y - h / 2; l.slot = -1; fadeLabel(l, true, l.op ? fade : 1); }
  } else {
    const settling = now < settleUntil;
    if (settling || now - uiAt > 300) { // the overlays, then the dots, are taken first, so no label covers them
      uiAt = now; const sr = stage.getBoundingClientRect();
      uiRects = UI_SEL.map(s => $(s)).filter(e => e && !e.hidden && e.offsetParent).map(e => { const b = e.getBoundingClientRect(); return [b.left - sr.left, b.top - sr.top, b.width, b.height]; });
    }
    // then the dots and each device's badge (a sprite of constant size on screen)
    const bs = BADGE_SIZE * cam.projectionMatrix.elements[5] * H / 2, taken = [...uiRects];
    for (const q of shown) { if (!q.fan) taken.push([q.x - 4, q.y - 4, 8, 8]); const m = q.l.mark; if (m?.visible) { tmp.copy(m.position).project(cam); if (tmp.z < 1) taken.push([(tmp.x + 1) / 2 * W - bs * m.center.x, (1 - tmp.y) / 2 * H - bs * (1 - m.center.y), bs, bs]); } }
    const clear = (x, y, w, h, pad) => x >= 2 && y >= 2 && x + w <= W - 2 && y + h <= H - 2 && !taken.some(t => x < t[0] + t[2] + pad && t[0] < x + w + pad && y < t[1] + t[3] + pad && t[1] < y + h + pad);
    shown.sort((a, b) => a.l.pri - b.l.pri || a.l.id - b.l.id);
    for (const q of shown) {
      const l = q.l, dims = measure(l), size = c => dims[c ? 'short' : 'full'], farC = !q.near && !!l.short, fan = q.fan || FAN;
      const box = (i, c) => { const [w, h] = size(c); return [q.x + fan[i][0] - w / 2, q.y + fan[i][1] - h / 2, w, h]; };
      const fits = (i, c, pad) => clear(...box(i, c), pad), find = c => fan.findIndex((_, i) => fits(i, c, 2));
      let slot = l.slot, compact = farC || l.compact;
      if (slot >= 0 && fits(slot, compact, -3)) l.blocked = 0;                       // still clear (a looser test to keep than to take)
      else if (slot >= 0 && l.op && !settling && now - (l.blocked ||= now) < BLOCK_MS) { /* only just covered: stay for a moment */ }
      else {                                                                         // move, shrink, or drop out
        l.blocked = 0; let i = find(compact), c = compact;
        if (i < 0 && !c && l.short) { i = find(true); c = true; }
        if (i >= 0 && l.dropped && now - (l.roomAt ||= now) < ROOM_MS) i = -1;       // dropped out: back only once its room has stayed free
        else if (i < 0) l.roomAt = 0;
        slot = i; if (i >= 0) compact = c;
      }
      // Shrunk for want of room: grow back once the full text has had room for a while.
      if (slot >= 0 && compact && !farC && !l.dropped) { const i = find(false); if (i < 0) l.roomAt = 0; else if (now - (l.roomAt ||= now) >= ROOM_MS) { slot = i; compact = false; l.roomAt = 0; } }
      if (slot < 0) {
        // No room even as a short tag: a place name or link margin drops out; a node, relay or the hall stays above its dot.
        if (l.pri >= 3) { l.dropped = true; l.slot = -1; fadeLabel(l, false, fade); continue; }
        slot = 0; compact = !!l.short;
      }
      if (l.dropped) l.roomAt = 0; l.dropped = false;
      setText(l, compact);
      const appear = !l.op || l.slot < 0; l.slot = slot;
      if (appear || q.fan) { l.ox = fan[slot][0]; l.oy = fan[slot][1]; } else { l.ox += (fan[slot][0] - l.ox) * glide; l.oy += (fan[slot][1] - l.oy) * glide; } // a link's label stays on its line
      const [w, h] = size(compact); taken.push(box(slot, compact));
      q.tx = q.x + l.ox - w / 2; q.ty = q.y + l.oy - h / 2; fadeLabel(l, true, appear ? Math.max(fade, .25) : fade);
      const lx = clamp(q.x, q.tx + 3, q.tx + w - 3), ly = q.y < q.ty ? q.ty : q.y > q.ty + h ? q.ty + h : q.ty + h / 2;
      if (!q.fan) d[l.kind] += `M${Math.round(lx)} ${Math.round(ly)}L${Math.round(q.x)} ${Math.round(q.y)}` + leaderDot(Math.round(q.x), Math.round(q.y));
      q.placed = true;
    }
  }
  for (const q of shown) if (q.placed || mode === 'over') { const t = `translate(${Math.round(q.tx)}px,${Math.round(q.ty)}px)`; if (q.l.e.style.transform !== t) q.l.e.style.transform = t; }
  for (const k in leaderPaths) if (leaderPaths[k].getAttribute('d') !== d[k]) leaderPaths[k].setAttribute('d', d[k]);
}
function sprite(color) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 26, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke();
  const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), color, sizeAttenuation: false, depthTest: false }));
  s.scale.setScalar(.036); s.renderOrder = 10; return s;
}
/* Device icons: one colour and one picture per kind, the same on the 3D markers, the labels, the map card and the Go to row.
   Survivor's node violet (a person), relay tower orange (a mast sending), console blue (a screen; it stands in the barangay
   hall). A link shows its signal as bars, as many as its margin allows, in the margin's colour. Pictures in a 24 x 24 box:
   ['f', d] filled (even-odd), ['s', d] stroked. */
const DEV = { node: { color: '#7c4dff', ink: '#fff' }, relay: { color: '#ff7a2f', ink: '#2a1405' }, console: { color: '#2a6bff', ink: '#fff' } };
const GLYPH = {
  node: [['f', 'M12 2.6a3.9 3.9 0 1 1 0 7.8a3.9 3.9 0 1 1 0-7.8zM4.2 21.4c0-4.7 3.5-8.5 7.8-8.5s7.8 3.8 7.8 8.5z']],
  relay: [['f', 'M12 10.4l4.3 11H7.7zM12 4.6a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 1 1 0-4.2z'],
    ['s', 'M9.03 3.73A4.2 4.2 0 0 0 9.03 9.67M14.97 3.73A4.2 4.2 0 0 1 14.97 9.67M6.91 1.61A7.2 7.2 0 0 0 6.91 11.79M17.09 1.61A7.2 7.2 0 0 1 17.09 11.79']],
  console: [['f', 'M2.5 4h19v12.6h-19zM4.4 5.9v8.8h15.2V5.9zM10.6 16.6h2.8v2.5h-2.8zM7.4 19.1h9.2V21H7.4z']]
};
const BARS = ['M3.5 15.5h4.4V21H3.5z', 'M9.8 10.2h4.4V21H9.8z', 'M16.1 4.8h4.4V21h-4.4z'];
const svgPaths = parts => parts.map(([t, d]) => t === 'f' ? `<path d="${d}" fill="currentColor" fill-rule="evenodd"/>` : `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>`).join('');
const iconSvg = kind => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${svgPaths(GLYPH[kind])}</svg>`;
const devChip = kind => `<span class="dv ${kind}" aria-hidden="true">${iconSvg(kind)}</span>`; // a round chip, for buttons and the legend
const barsSvg = (n, color) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" style="color:${color}">${BARS.map((d, i) => `<path d="${d}" fill="currentColor"${i < n ? '' : ' opacity=".3"'}/>`).join('')}</svg>`;
const marginBars = m => m >= FADE_MARGIN ? 3 : m >= 0 ? 2 : 1;
const ICON_ONLY = ' '; // a link's short tag: its bars alone (the text is hidden while compact)
const path2d = {}, P2 = d => path2d[d] ||= new Path2D(d);
// A round badge on a 2D canvas: the kind's colour, its picture, a dark rim.
const DEV_OFF = { color: '#5d6672', ink: '#cfd6de' }; // a node or a tower switched off: grey
function drawBadge(g, kind, x, y, r, off = false) {
  const k = off ? DEV_OFF : DEV[kind], z = r * 1.4 / 24;
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = k.color; g.fill(); g.lineWidth = Math.max(1, r * .12); g.strokeStyle = 'rgba(0,0,0,.6)'; g.stroke();
  g.save(); g.translate(x - 12 * z, y - 12 * z); g.scale(z, z); g.fillStyle = g.strokeStyle = k.ink; g.lineWidth = 1.9; g.lineCap = 'round';
  for (const [t, d] of GLYPH[kind]) if (t === 'f') g.fill(P2(d), 'evenodd'); else g.stroke(P2(d));
  g.restore();
}
// The 3D marker: the badge as a sprite of constant size on screen. A node's wears a ring in its light's colour (paintBadge).
const BADGE_SIZE = .05; // a badge's size on screen, as a sprite's scale
function badgeSprite(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const map = new T.CanvasTexture(c); map.encoding = T.sRGBEncoding;
  const s = new T.Sprite(new T.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, toneMapped: false }));
  s.scale.setScalar(BADGE_SIZE); s.renderOrder = 10; s.userData.badge = { kind, c, ring: null }; paintBadge(s, ''); return s;
}
function paintBadge(s, ring, off = false) {
  const b = s.userData.badge, key = ring + (off ? '|off' : ''); if (b.ring === key) return; b.ring = key;
  const g = b.c.getContext('2d'); g.clearRect(0, 0, 128, 128);
  if (ring) { g.beginPath(); g.arc(64, 64, 59, 0, 7); g.fillStyle = ring; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.5)'; g.stroke(); }
  drawBadge(g, b.kind, 64, 64, 44, off); s.material.map.needsUpdate = true;
}

// A node's house: see-through front wall, so the inside shows; the other node spots are marked on its walls.
function buildHouse(h) {
  const g = new T.Group(); g.position.set(h.x * U, (h.base || 0) * U, h.z * U); g.rotation.y = h.rot || 0; g.userData.house = h.node;
  const chb = mat(0x8a857b, { roughness: .95 }), light = mat(0xa58c68, { roughness: .9 }), slabM = mat(0x4a4640), H2 = h.floors * STOREY, hw = h.w / 2, hd = h.d / 2;
  const wb = (w, d, x, z, m, ht = H2, y = 0) => box(w * U, ht * U, d * U, m, x * U, (y + ht / 2) * U, z * U);
  const walls = (m, ht, y) => g.add(wb(2 * hw, WALL_T, 0, -hd, m, ht, y), wb(WALL_T, 2 * hd, -hw, 0, m, ht, y), wb(WALL_T, 2 * hd, hw, 0, m, ht, y), wb(2 * hw, WALL_T, 0, hd, glass(m.color.getHex()), ht, y));
  if (h.upper !== h.wall) { walls(chb, STOREY, 0); walls(light, H2 - STOREY, STOREY); } else walls(chb, H2, 0); // front wall: see-through
  g.add(wb(1, .06, hw - 1.5, hd + .06, mat(0x5b3a24), 2.1));                     // exit door
  g.add(wb(WALL_T, 2 * hd - 2, 0, -1, chb, STOREY));                                // inner concrete wall (ground floor)
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(wb(.25, .25, x * (hw - .125), z * (hd - .125), slabM));
  for (let f = 1; f <= h.floors; f++) g.add(wb(2 * hw + .3, 2 * hd + .3, 0, 0, slabM, .15, f * STOREY));
  if (h.roof === 'gi') {
    const roof = new T.Shape(); roof.moveTo(-(hw + .4) * U, 0); roof.lineTo((hw + .4) * U, 0); roof.lineTo(0, 1.4 * U); roof.lineTo(-(hw + .4) * U, 0);
    const rm = new T.Mesh(new T.ExtrudeGeometry(roof, { depth: (2 * hd + .8) * U, bevelEnabled: false }), mat(h.rc ?? 0x5a1c12, { transparent: true, opacity: .6, depthWrite: false }));
    rm.position.set(0, (H2 + .15) * U, -(hd + .4) * U); g.add(rm);
  }
  // the other node spots, as small marks
  for (const s of NODE_SPOTS) { const m = new T.Mesh(new T.CircleGeometry(.09 * U, 20), mat(0x1e6fff, { emissive: 0x1e6fff, emissiveIntensity: .4 })); const [sx, sz] = s.at(hw, hd); m.position.set((sx + s.face[0] * .01) * U, MOUNT_H * U, (sz + s.face[1] * .01) * U); m.rotation.y = Math.atan2(s.face[0], s.face[1]); m.userData.spot = s.key; g.add(m); }
  world.add(g); return g;
}
// The five-storey NHA block with a node: see-through front wall and slabs, so every floor's landing shows from outside.
function buildBlock(b) {
  const g = new T.Group(); g.position.set(b.x * U, (b.base || 0) * U, b.z * U); g.rotation.y = b.rot || 0; g.userData.block = true;
  const hw = b.w / 2, hd = b.d / 2, sx = stairX(b), H = b.H, wallM = mat(0x8a857b, { roughness: .95 }), slabM = mat(0x55514a, { transparent: true, opacity: .55, depthWrite: false });
  const wb = (w, d, x, z, m, ht = H, y = 0) => box(w * U, ht * U, d * U, m, x * U, (y + ht / 2) * U, z * U);
  g.add(wb(2 * hw, WALL_T, 0, -hd, wallM), wb(WALL_T, 2 * hd, -hw, 0, wallM), wb(WALL_T, 2 * hd, hw, 0, wallM));
  g.add(wb(2 * hw, WALL_T, 0, hd, glass(0x8a857b)));                       // front wall: see-through
  g.add(wb(WALL_T, 2 * hd, sx, 0, wallM));                             // stairwell wall, the node is on its landing side
  g.add(wb(1.2, .06, (sx + hw) / 2, hd + .06, mat(0x5b3a24), 2.1));     // stairwell door
  for (let f = 1; f <= b.floors; f++) g.add(wb(2 * hw + .3, 2 * hd + .3, 0, 0, slabM, .15, f * STOREY));
  world.add(g); return g;
}
// A person for scale: an average Filipino woman beside the survivor's node, an average Filipino man beside each tower.
// Median heights of adults 20+ in DOST-FNRI's 2018-2019 Expanded National Nutrition Survey (Parani et al. 2024,
// Philipp J Sci 153(5), doi 10.56899/153.05.27): women 151 cm (4 ft 11 in), men 163 cm (5 ft 4 in).
const PERSON_H = { woman: 1.51, man: 1.63 };
// Torso, two arms, two legs and a neck as tapered rods; head, hands and feet as balls. Drawn 1.6 m tall in metres below,
// then scaled to h. Feet at y = 0, facing +z.
function buildPerson(h) {
  const g = new T.Group(), skin = mat(0xd9c2a3, { roughness: .9 }), cloth = mat(0x3f6c8f, { roughness: .9 }), shoe = mat(0x15181c, { roughness: .9 });
  const ball = (r, m, at, sc) => { const b = new T.Mesh(new T.SphereGeometry(r * U, 16, 12), m); b.position.copy(V3(...at)); if (sc) b.scale.set(...sc); return b; };
  // a rod from a (radius ra) to b (radius rb)
  const rod = (a, b, ra, rb, m) => {
    const A = V3(...a), d = V3(...b).sub(A), r = new T.Mesh(new T.CylinderGeometry(rb * U, ra * U, d.length(), 12), m);
    r.position.copy(A).addScaledVector(d, .5); r.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); return r;
  };
  const torso = rod([0, .8, 0], [0, 1.33, 0], .13, .17, cloth); torso.scale.z = .65;
  g.add(torso, rod([0, 1.3, 0], [0, 1.4, 0], .045, .045, skin), ball(.11, skin, [0, 1.49, 0]));
  for (const s of [-1, 1]) g.add(
    ball(.055, cloth, [s * .19, 1.28, 0]), rod([s * .19, 1.28, 0], [s * .245, .84, .02], .05, .04, cloth), ball(.045, skin, [s * .25, .8, .025]), // arm, hand
    rod([s * .085, .82, 0], [s * .09, .07, 0], .07, .05, cloth), ball(.06, shoe, [s * .09, .036, .04], [.9, .6, 1.5]));                           // leg, foot
  g.scale.setScalar(h / 1.6); world.add(g); return g;
}

// A place's outline (the NHA's): a line 1.5 m over the ground, drawn over the houses so it shows from afar.
const OUTLINE = 0x9b7bff;
function outlineLine(pts) {
  const P = [];
  pts.forEach(([x, z], i) => { const [x2, z2] = pts[(i + 1) % pts.length], n = Math.max(1, Math.ceil(Math.hypot(x2 - x, z2 - z) / 8)); for (let k = 0; k < n; k++) { const px = x + (x2 - x) * k / n, pz = z + (z2 - z) * k / n; P.push(V3(px, MAP.groundY(px, pz) + 1.5, pz)); } });
  P.push(P[0].clone());
  const line = new T.Line(new T.BufferGeometry().setFromPoints(P), new T.LineBasicMaterial({ color: OUTLINE, depthTest: false, toneMapped: false })); line.renderOrder = 8;
  // and a band 3 m wide on the ground under it (the houses and trees in front hide it), for the closer views
  const pos = [], idx = [], w = 1.5 * U;
  for (let i = 0; i < P.length; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, nx = -dz / L * w, nz = dx / L * w; pos.push(P[i].x + nx, P[i].y, P[i].z + nz, P[i].x - nx, P[i].y, P[i].z - nz); if (i) { const k = 2 * i; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  const band = new T.Mesh(geo, new T.MeshBasicMaterial({ color: OUTLINE, transparent: true, opacity: .7, depthWrite: false, side: T.DoubleSide, toneMapped: false })); band.renderOrder = 7;
  const g = new T.Group(); g.add(band, line); g.name = 'outline'; return g;
}
function build() {
  built = true;
  const drawn = mapGroup = MAP.build(world, U); // the filler buildings, trees, roads, poles: instanced
  heat = window.HeatMap?.({ map: MAP, U, world, group: drawn, calm, onChange: () => { syncHeatPanel(); mmAt = 0; } }) || null;
  HOUSE_KEYS.forEach(k => buildHouse(place(k).house)); BLOCK_KEYS.forEach(k => buildBlock(place(k).block)); person = buildPerson(PERSON_H.woman);
  for (const a of MAP.areas) { areaLabel[a.short] = addLabel(a.name, V3(...a.at), 'area', { short: a.short, lift: 1.2, pri: 3, far: a.far ?? 450 }); if (a.outline) world.add(outlineLine(a.outline)); }
  // the ground spot: cones on the open lot
  if (GROUND_SPOT) for (const [dx, dz] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) { const cone = new T.Mesh(new T.ConeGeometry(.2 * U, .7 * U, 12), mat(0xff6a00)); const [ex, ez] = GROUND_SPOT.at; cone.position.copy(V3(ex + dx, gy(ex + dx, ez + dz) + .35, ez + dz)); world.add(cone); }
  // relay spots: rings, labels and rubble when a spot cannot be reached
  for (const s of RELAY_SPOTS) spotMarks(s);
  // barangay hall: two storeys, see-through front wall and floors; desk, laptop, console
  const hall = hallGroup = new T.Group(); hall.position.copy(V3(HALL.x, HALL.base || 0, HALL.z)); hall.rotation.y = HALL.rot || 0; world.add(hall);
  const hw = HALL.w / 2, hd = HALL.d / 2, hm = mat(0x7d786e), hb = (w, d, x, z, m) => box(w * U, HALL.H * U, d * U, m, x * U, HALL.H / 2 * U, z * U);
  hall.add(hb(2 * hw, WALL_T, 0, -hd, hm), hb(WALL_T, 2 * hd, -hw, 0, hm), hb(WALL_T, 2 * hd, hw, 0, hm), hb(2 * hw, WALL_T, 0, hd, glass(0x7d786e)));
  for (const y of [STOREY, HALL.H]) hall.add(box((2 * hw + .4) * U, .2 * U, (2 * hd + .4) * U, mat(0x5d6b78, { transparent: true, opacity: .5, depthWrite: false }), 0, (y + .1) * U, 0));
  hall.add(box(1.4 * U, .05 * U, .7 * U, mat(0x3a2818), 0, .75 * U, -1.5 * U));
  for (const [x, z] of [[-.65, -1.8], [.65, -1.8], [-.65, -1.2], [.65, -1.2]]) hall.add(box(.05 * U, .75 * U, .05 * U, mat(0x4a3b2c), x * U, .375 * U, z * U));
  const lap = new T.Group(); lap.position.set(-.25 * U, .775 * U, -1.45 * U); hall.add(lap);
  lap.add(box(.34 * U, .02 * U, .24 * U, mat(0x2b3036), 0, .01 * U, 0));
  const cnv = document.createElement('canvas'); cnv.width = 512; cnv.height = 320; screenTex = new T.CanvasTexture(cnv); screenTex.encoding = T.sRGBEncoding;
  laptopScreen = new T.Mesh(new T.PlaneGeometry(.33 * U, .21 * U), new T.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  const lid = new T.Group(); lid.position.set(0, .02 * U, -.12 * U); lid.rotation.x = -.26; lap.add(lid);
  lid.add(box(.34 * U, .22 * U, .012 * U, mat(0x2b3036), 0, .11 * U, -.007 * U)); laptopScreen.position.set(0, .11 * U, .0 * U); lid.add(laptopScreen);
  laptopScreen.userData.pick = 'laptop'; pickables.push(laptopScreen);
  const hallLabel = addLabel(MAP.hallName, hallPt(0, HALL.H, 0), 'house console', { lift: 1.2, short: 'Console', icon: iconSvg('console'), kind: 'console', pri: 2 });
  // the real devices, cloned once from the assembled models at true size ("Enlarge devices" scales them up)
  const nodeModel = snapshot(root, [], .207, 'back');
  const rgbM = rgb.m, lowM = low.m;
  for (const p of ALL) {
    const n = nodeModel.clone(true), mats = {};
    n.traverse(o => { if (o.isMesh && o.material === rgbM) o.material = mats.rgb = rgbM.clone(); else if (o.isMesh && o.material === lowM) o.material = mats.low = lowM.clone(); });
    const mark = badgeSprite('node'); mark.userData.pick = 'node:' + p.key; pickables.push(mark);
    const g = new T.Group(); g.add(n); world.add(g, mark);
    nodeObjs[p.key] = { g, mats, mark, label: addLabel('', new T.Vector3(), 'node', { short: 'Node ' + p.key, icon: iconSvg('node'), kind: 'node', mark, pri: 0, far: 300, farShort: true }) };
  }
  // A community with several nodes (place.group, e.g. the NHA) gets one more label, which stands for them all when their dots crowd.
  nodeGroups = [...new Set(ALL.map(p => p.group).filter(Boolean))].map(name => ({ name, keys: ALL.filter(p => p.group === name).map(p => p.key), pos: new T.Vector3(), grouped: false }))
    .filter(g => g.keys.length > 1).map(g => Object.assign(g, { area: areaLabel[g.name], label: addLabel('', g.pos, 'node group', { short: `${g.name} nodes`, icon: iconSvg('node'), kind: 'node', pri: 0 }) }));
  // one relay model per spot, shown where a tower stands
  relayModel = snapshot(relayRoot, [], 4.1, 'bottom');
  for (const s of RELAY_SPOTS) spotTower(s);
  consoleObj = snapshot(consoleRoot, [desk, usbCable], .45, 'bottom'); consoleObj.position.copy(hallPt(.45, .775, -1.5)); consoleObj.rotation.y = HALL.rot || 0; world.add(consoleObj);
  const usb = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([hallPt(.3, .79, -1.5), hallPt(.1, .78, -1.3), hallPt(-.07, .79, -1.45)]), 16, .006 * U, 6), mat(0x15181c)); world.add(usb);
  const cMark = consoleMark = badgeSprite('console'); cMark.center.set(1.05, .5); /* beside its spot, to the left: a tower may stand on the hall's roof */ cMark.position.copy(hallPt(.45, 1.6, -1.5)); cMark.userData.pick = 'laptop'; pickables.push(cMark); world.add(cMark); hallLabel.mark = cMark;
  // links (redrawn when a spot changes)
  for (const key of [...ALL.map(p => p.key), ...RELAY_SPOTS.map(s => s.key)]) linkObj(key); // a node's link to its tower; a tower's link onward
  placeAll(); setLook(look);
}

// A relay spot's ring, its rubble (shown when it cannot be reached) and its label; also for a tower added on the page.
function spotMarks(s) {
  const ring = new T.Mesh(new T.RingGeometry(1.8 * U, 2.1 * U, 48), new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.copy(V3(s.at[0], s.g + s.y + (s.y ? .45 : .03), s.at[1])); world.add(ring); spotRings[s.key] = ring;
  const heap = new T.Group(); for (let i = 0; i < 6; i++) heap.add(box((.6 + i % 3 * .3) * U, (.3 + i % 2 * .3) * U, (.5 + i % 2 * .4) * U, mat(0x3a3836), (s.at[0] + Math.cos(i) * 1.2) * U, (s.g + s.y + (s.y ? .55 : .2)) * U, (s.at[1] + Math.sin(i * 2) * 1.2) * U));
  world.add(heap); rubble[s.key] = heap;
  s.label = addLabel('Spot ' + s.key, V3(s.at[0], s.g + s.y + .4, s.at[1] + 2.1), 'spot', { lift: .4, short: 'Spot ' + s.key, icon: iconSvg('relay'), kind: 'relay', pri: 1 });
}
// The tower model at a spot (shown where a tower stands), its badge and the person beside it.
function spotTower(s) {
  const o = relayModel.clone(true); o.position.copy(V3(s.at[0], s.g + s.y + (s.y ? .35 : 0), s.at[1])); world.add(o); relayObjs[s.key] = o;
  o.userData.mark = badgeSprite('relay'); o.userData.mark.userData.pick = 'relay:' + s.key; o.userData.mark.position.copy(V3(s.at[0], s.g + s.y + 5, s.at[1])); pickables.push(o.userData.mark); world.add(o.userData.mark); s.label.mark = o.userData.mark;
  const who = o.userData.person = buildPerson(PERSON_H.man); who.position.copy(o.position).add(V3(1.1, 0, .9)); who.rotation.y = Math.atan2(-1.1, -.9); who.visible = false; // facing the tower
}
// The line and label of the link from one end (a node or a tower) to its next hop.
function linkObj(key) {
  const line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]), new T.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
  line.renderOrder = 9; line.userData.pick = 'link:' + key; pickables.push(line); world.add(line);
  linkObjs[key] = { line, label: addLabel('', new T.Vector3(), 'link', { short: ICON_ONLY, icon: barsSvg(3, '#2fb36b'), pri: 4, far: 400, farShort: true }) };
}
const nodePos = k => { const p = nodePlan(k); return V3(p[0], baseOf(k) + nodeY(k), p[1]); };
const nodeTip = k => nodePos(k).add(V3(0, NODE_TIP, 0));
const endTip = e => e === 'console' ? consoleTip() : spotOf(e) ? V3(spotOf(e).at[0], spotOf(e).g + towerH(spotOf(e)), spotOf(e).at[1]) : nodeTip(e);
const consoleTip = () => hallPt(.45, CONSOLE_H, -1.5);

// "3 walls · 1 slab · 6 m trees"; "over roofs 23 dB" when the path goes over the buildings in between.
function obShort(o) {
  const n = (...k) => k.reduce((s, x) => s + o.own[x] + (o.viaRoofs ? 0 : o.other[x]), 0), w = n('chb', 'light', 'part', 'fence'), sl = n('slab'), gi = n('gi');
  const bits = [`${w} wall${w === 1 ? '' : 's'}`]; if (sl) bits.push(`${sl} slab${sl === 1 ? '' : 's'}`); if (gi) bits.push(`${gi} tin roof${gi === 1 ? '' : 's'}`);
  if (o.viaRoofs && o.otherDb > .5) bits.push(`over roofs${o.hill.loss > .5 ? ', a hill' : ''}${o.viaTops ? ' and trees' : ''} ${f0(o.otherDb)} dB`); if (!o.viaRoofs && o.hill.loss > .5) bits.push(`over a hill ${f0(o.hill.loss)} dB`); if (o.fol >= 1 && !o.viaTops) bits.push(`${f0(o.fol)} m trees`);
  return bits.join(' · ');
}
// Move the nodes and the relay to their spots, recolour and relabel the links. heatLater: the heatmap follows once the
// control rests (250 ms), as for the mast slider, which would otherwise start the whole trace again on every step.
function placeAll(heatLater = false) {
  route(); if (!built) return;
  for (const p of ALL) {
    const o = nodeObjs[p.key], pos = nodePos(p.key), [fx, fz] = nodeFace(p.key);
    o.g.position.copy(pos); o.g.rotation.y = Math.atan2(fx, fz); o.g.scale.setScalar(st.big ? 3 : 1);
    o.mark.position.copy(pos).add(V3(0, st.big ? .75 : .45, 0)); o.mark.userData.y0 = undefined; o.label.pos.copy(pos).add(V3(0, st.big ? .3 : .1, 0)); o.label.lift = .7;
  }
  consoleObj.scale.setScalar(st.big ? 2 : 1);
  world.children.forEach(g => { if (g.userData.house) g.children.forEach(m => { if (m.userData.spot) m.visible = m.userData.spot !== st.spot[g.userData.house]; }); });
  // the person stands on the survivor's floor, in front of the node
  const k = st.house, pp = nodePlan(k), [fx, fz] = nodeFace(k), fl = floorOf(k);
  person.position.copy(V3(pp[0] + fx * .7 + fz * .35, baseOf(k) + fl * STOREY + (fl ? .15 : 0), pp[1] + fz * .7 + fx * .35)); person.rotation.y = Math.atan2(-fx, -fz); // facing the node's wall
  const on = new Set(net.towers), one = st.net === 'one';
  // a spot with no tower keeps a grey badge, so it can be clicked and switched on
  for (const s of RELAY_SPOTS) {
    const ok = reachable(s), t = on.has(s.key), o = relayObjs[s.key]; o.userData.on = t; paintBadge(o.userData.mark, '', !t);
    spotRings[s.key].material.color.setHex(t ? 0xff7a2f : ok ? 0xffffff : 0xd9534f); rubble[s.key].visible = !ok;
    s.label.text = t ? `${one ? 'Relay' : 'Tower'} ${s.key}` : !ok ? `Relay spot ${s.key} · not accessible` : one ? `Relay spot ${s.key} · no tower` : `Tower ${s.key} · switched off`;
    s.label.short = t ? s.label.text : `Spot ${s.key}`; s.label.e.classList.toggle('up', t); s.label.e.classList.toggle('off', !ok);
  }
  const set = (key, a, b, L) => { const o = linkObjs[key]; o.used = true; o.ends = L.ends; o.pts = o.label.ends = [a.clone(), b.clone()]; o.up = null; o.line.geometry.setFromPoints([a, b]); o.line.geometry.computeBoundingSphere(); o.line.material.color.setHex(marginColor(L.margin)); o.label.pos.copy(a).add(b).multiplyScalar(.5); o.label.text = `${sgn(L.margin)} dB margin · ${f0(L.d)} m · ${obShort(L.ob)}`; const mc = '#' + marginColor(L.margin).toString(16).padStart(6, '0'), bars = marginBars(L.margin); o.label.e.style.borderColor = mc; if (o.label.bars !== bars) { o.label.bars = bars; o.label.e.querySelector('.ic').outerHTML = barsSvg(bars, mc); } };
  for (const o of Object.values(linkObjs)) o.used = false;
  // every hop in use: node → tower, tower → tower, tower → console
  for (const p of LIVE()) { const path = net.node[p.key].path; set(p.key, nodeTip(p.key), endTip(path[1]), link(p.key, path[1])); for (let i = 1; i < path.length - 1; i++) set(path[i], endTip(path[i]), endTip(path[i + 1]), link(path[i], path[i + 1])); }
  for (const o of Object.values(linkObjs)) { o.line.visible = st.links && o.used; o.label.on = o.used; }
  clearTimeout(heatWait); if (heatLater) heatWait = setTimeout(syncHeat, 250); else syncHeat();
  if (Site.on) syncPanel();
}

/* ---------- signal heatmap (heat.js) ----------
   From all the towers standing, all the nodes, everything (with the console), or one of them. A tower is heard by a survivor's
   node; a node or the console is heard by a relay mast. */
let heat = null, heatWait = 0;
const HEAT_SETS = { towers: ['All towers', () => net.towers], nodes: ['All nodes', () => LIVE().map(p => p.key)], all: ['Everything', () => [...net.towers, ...LIVE().map(p => p.key), 'console']] };
const heatRx = () => { const k = st.heat.src; return k === 'nodes' || k === 'console' || ALL.some(p => p.key === k) ? 'relay' : 'node'; };
const heatFrom = () => HEAT_SETS[st.heat.src]?.[0].toLowerCase() || (st.heat.src === 'console' ? 'the console' : endOf(st.heat.src).name.replace(/^relay /, 'the tower at '));
function syncHeat() {
  if (!heat) return; const H = st.heat;
  // Heatmap off while towers are moved or added: the towers are still traced, with no picture, for Homes covered.
  const count = H.show === 'off' && scoring(), rx = count ? 'node' : heatRx(), keys = count ? net.towers : HEAT_SETS[H.src]?.[1]() || [H.src];
  heat.set({ show: !Site.on ? 'off' : count ? 'count' : H.show, sources: keys.map(k => ({ key: k, ...endOf(k) })), rx, h: H.h[rx], value: H.value, k: H.k, R: { ...st.radio }, houses: st.houses, palette: H.palette });
}
/* On the raised heat surface: the markers, the labels and the link lines stand on it, over their true spots, with a thin stem
   down to each node, tower and the console (which stay on the ground). */
let stems = null, lifted = false;
const liftAt = p => heat && heat.raised() ? heat.riseAt(p.x / U, p.z / U) * U : 0;
function liftMarks() {
  const on = !!heat?.raised(); if (!on && !lifted) return; lifted = on;
  const marks = [...ALL.map(p => nodeObjs[p.key].mark), ...RELAY_SPOTS.map(s => relayObjs[s.key].userData.mark), consoleMark], at = [];
  for (const m of marks) { const u = m.userData; if (u.y0 === undefined) u.y0 = m.position.y; const up = liftAt(m.position); m.position.y = u.y0 + up; if (up && (m === consoleMark || m.visible)) at.push(m.position.x, u.y0, m.position.z, m.position.x, u.y0 + up, m.position.z); }
  for (const o of Object.values(linkObjs)) {
    if (!o.pts) continue; const [a, b] = o.pts, ua = liftAt(a), ub = liftAt(b); if (o.up && Math.abs(o.up[0] - ua) < .05 && Math.abs(o.up[1] - ub) < .05) continue;
    o.up = [ua, ub]; const g = o.line.geometry.attributes.position; g.setXYZ(0, a.x, a.y + ua, a.z); g.setXYZ(1, b.x, b.y + ub, b.z); g.needsUpdate = true; o.line.geometry.computeBoundingSphere();
  }
  if (stems && stems.geometry.attributes.position.array.length < marks.length * 6) { world.remove(stems); stems.geometry.dispose(); stems = null; } // a tower was added
  if (!stems) { stems = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(marks.length * 6), 3)), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .65, depthTest: false })); stems.frustumCulled = false; stems.renderOrder = 9; world.add(stems); }
  stems.visible = on; stems.geometry.attributes.position.array.set(at); stems.geometry.attributes.position.needsUpdate = true; stems.geometry.setDrawRange(0, at.length / 3);
}
function setHeat(o) { Object.assign(st.heat, o); syncHeat(); syncHeatPanel(); }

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
  at(.4, () => LIVE().forEach(p => {
    const n = st.nodes[p.key]; n.felt = pga * siteOf(p);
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
const endPt = e => () => endTip(e);
function send(k, button) {
  const n = st.nodes[k], p = place(k), kind = kindOf(k, button), path = net.node[k].path, route = path.slice(1, -1), t1 = route[0];
  n.seq++; n.awake = true; n.led = 'red-blink';
  const a = { k, seq: n.seq, button, kind, route, hops: freshHops(route), has: {}, relayAck: false, consoleAck: false, consoleHas: false, onLaptop: null, end: '', rx: null, at: k };
  st.alerts[k] = a; st.focus = k;
  const fields = { 'Node ID': `KAL-N-${k} (emulated node)`, Sequence: n.seq, Type: button === 'AUTO' ? 'AUTO (shaking, no press)' : 'Button press', Status: button, 'Spatial ID': spatialId(k), 'Intensity / PGA': n.felt ? `${n.felt.toFixed(3)} g` : 'no shaking felt', Battery: '3.31 V (illustrative)', 'Relay · hop': `relay ${t1} · hop 1 of ${route.length + 1} · route ${[...route, 'console'].join(' → ')}`, 'Node clock': `${f1(st.t)} s` };
  a.packet = { ...fields, 'CRC-16 (illustrative)': crc16(JSON.stringify(fields)), 'Size · time on air': `${ALERT_BYTES} bytes · ≈ ${f0(toa(ALERT_BYTES) * 1000)} ms at SF${st.radio.sf} BW125` };
  log(`${p.name} node sends ${button} (sequence ${n.seq}, ${kind}) · LED blinking red · route ${path.slice(1).join(' → ')}`);
  exchange({
    name: `${p.name} → relay ${t1}`, up: () => link(k, t1), down: () => link(t1, k), a: () => nodeTip(k), b: endPt(t1), dur: .6, color: RED, tries: 5, waits: [2, 4, 8, 8],
    done: () => a.relayAck || a.consoleAck,
    // Once the console ACK has reached the node, a late retry no longer changes what the first hop shows.
    sent: (i, l, f) => a.consoleAck || hop(a, 0, 'sent', `try ${i}: margin ${sgn(l.margin)} dB, fade ${sgn(f)} dB`), lost: () => a.consoleAck || hop(a, 0, 'lost'),
    ackLost: () => a.consoleAck || hop(a, 0, 'lost', `relay ${t1} has it; its ACK was lost`),
    got: (i, l, f) => {
      a.rx = { 'Heard by': `relay ${t1}`, 'RSSI (estimate)': `${dbm(l.prx + f)} dBm`, 'SNR (estimate)': `${sgn(l.snr + f)} dB`, 'Heard on try': i, 'Margin · fade': `${sgn(l.margin)} dB · ${sgn(f)} dB` };
      if (a.has[t1]) { log(`Relay ${t1} hears ${p.name} sequence ${a.seq} again (try ${i}): it ACKs again and does not forward a second copy`); return; }
      a.has[t1] = true; a.at = t1; log(`Relay ${t1} receives the ${p.name} alert (try ${i}, ≈ ${dbm(l.prx + f)} dBm with the fade), stores it and sends an ACK`);
      at(.6, () => forward(a, 1), `relay ${t1} forwards the alert`); // store and forward, whether or not the node hears the ACK
    },
    acked: () => { a.relayAck = true; if (!a.consoleAck && live(a)) n.led = 'blue-blink'; hop(a, 0, 'ack'); log(`${p.name} node: ACK from relay ${t1} · LED blinking blue`); },
    gaveUp: () => {
      if (a.has[t1]) { log(`${p.name} node: no ACK heard after 5 tries, but relay ${t1} has the alert and forwards it`); return; }
      hop(a, 0, 'lost'); a.end = 'failed'; log(`No ACK after 5 tries: no link from ${p.name} to relay ${t1}. ${st.net === 'one' ? `Pick another relay spot (Auto order ${AUTO_TEXT}).` : 'Put a tower nearer, or clear a blocked spot.'}`);
    },
  });
}
// Leg i of the route: tower route[i − 1] → the next tower, or the console after the last one. Each tower keeps an alert it
// cannot deliver and tries again in rounds (store and forward); a tower that already has it ACKs again and drops the copy.
function forward(a, i, round = 1) {
  const p = place(a.k), from = a.route[i - 1], to = a.route[i] || 'console', last = to === 'console', toName = last ? 'the console' : `relay ${to}`;
  exchange({
    name: `Relay ${from} → ${last ? 'console' : 'relay ' + to} (${p.name})`, up: () => link(from, to), down: () => link(to, from), a: endPt(from), b: endPt(to), dur: .8, color: RED, tries: 5, waits: [2, 2, 4, 4],
    sent: (n, l) => hop(a, i, 'sent', `${round > 1 ? `round ${round}, ` : ''}try ${n}: margin ${sgn(l.margin)} dB`), lost: () => hop(a, i, 'lost'),
    ackLost: () => hop(a, i, 'lost', `${toName} has it; its ACK was lost`),
    got: n => {
      if (last) {
        if (a.consoleHas) { log(`Console hears the ${p.name} alert again (try ${n}): it ACKs again; the laptop shows it once`); return; }
        a.consoleHas = true; a.at = 'hall'; log(`Console receives the ${p.name} alert from relay ${from} · USB serial to the laptop · console sends its ACK`); hop(a, iUsb(a), 'sent', 'USB serial');
        at(.2, () => { a.onLaptop = st.t; hop(a, iUsb(a), 'ack', 'on the laptop'); log(`Laptop: ${p.name} ${a.button} · ${KIND_TEXT[a.kind]} (proposed rule)`); operatorGets(a); }, 'the laptop shows the alert');
        return;
      }
      if (a.has[to]) { log(`Relay ${to} hears the ${p.name} alert again (try ${n}): it ACKs again and does not forward a second copy`); return; }
      a.has[to] = true; a.at = to; log(`Relay ${to} receives the ${p.name} alert from relay ${from} (try ${n}), stores it and sends an ACK`);
      at(.6, () => forward(a, i + 1), `relay ${to} forwards the alert`);
    },
    acked: () => {
      hop(a, i, 'ack');
      if (!last) { log(`Relay ${from}: ACK from relay ${to} for the ${p.name} alert`); return; }
      a.at = from; log(`Relay ${from}: console ACK received · passing it back to ${p.name}`);
      back(a, i - 1, 'console ACK', BLUE, () => { a.consoleAck = true; if (live(a)) st.nodes[a.k].led = 'blue'; if (a.hops[0].state !== 'ack') hop(a, 0, 'ack', 'confirmed by the console ACK'); log(`${p.name} node: console ACK · LED steady blue`); });
    },
    gaveUp: () => {
      if (last ? a.consoleHas : a.has[to]) { hop(a, i, 'sent', `${toName} has it; no ACK heard`); log(`Relay ${from}: no ACK heard for ${p.name} after 5 tries, but ${toName} has the alert`); return; }
      if (round < 3) { hop(a, i, 'lost', `stored in relay ${from}; next round in ${RELAY_ROUND} s`); log(`Relay ${from}: ${toName} does not answer. It keeps the ${p.name} alert and tries again in ${RELAY_ROUND} s`); at(RELAY_ROUND, () => forward(a, i, round + 1), `relay ${from} tries ${toName} again`); return; }
      hop(a, i, 'lost'); a.end = 'failed'; log(`Relay ${from}: no ACK from ${toName} after 3 rounds. The ${p.name} alert stays stored in relay ${from}.`);
    },
  });
}
// A message passed back along the route from tower route[j], tower by tower, to the node (the console ACK, the help
// message). Each hop is one exchange with its own ACK; a tower passes a message on once. onGot runs once, when the node
// first hears it; onEnd(heard) when the node confirms it or the chain stops.
function back(a, j, what, color, onGot, onEnd) {
  const p = place(a.k), from = a.route[j], toNode = j === 0, to = toNode ? a.k : a.route[j - 1]; let heard = false, confirmed = false;
  exchange({
    name: `Relay ${from} → ${toNode ? p.name : 'relay ' + to} (${what})`, up: () => link(from, to), down: () => link(to, from), a: endPt(from), b: endPt(to), dur: .6, color, tries: 4, waits: [2, 4, 4],
    done: () => confirmed,
    got: () => {
      if (heard) return; heard = true;
      if (toNode) { a.at = a.k; onGot(); return; }
      a.at = to; log(`Relay ${to} has the ${what} for ${p.name} and passes it on`); at(.6, () => back(a, j - 1, what, color, onGot, onEnd), `relay ${to} passes the ${what} on`);
    },
    acked: () => { confirmed = true; if (toNode) onEnd?.(true); },
    gaveUp: () => { log(`Relay ${from}: ${toNode ? `${p.name} node` : `relay ${to}`} did not confirm the ${what} after 4 tries${heard ? ' (it did hear it)' : ''}`); if (toNode) onEnd?.(heard); else if (!heard) onEnd?.(false); },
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
// The help message goes back along the alert's route: console → the last tower → … → the node.
function dispatch(a) {
  const p = place(a.k), n = a.route.length, h = iHelp(a), lastT = a.route[n - 1]; let atRelay = false;
  log(`Operator dispatches a response team to ${p.name}`); hop(a, h, 'sent');
  exchange({
    name: `Console → relay ${lastT} (help for ${p.name})`, up: () => link('console', lastT), down: () => link(lastT, 'console'), a: consoleTip, b: endPt(lastT), dur: .8, color: GREEN, tries: 5, waits: [2, 2, 4, 4],
    got: () => {
      if (atRelay) { log(`Relay ${lastT} hears the help message again: it ACKs again and sends it on once`); return; } atRelay = true; a.at = lastT;
      at(.8, () => back(a, n - 1, 'help message', GREEN, () => { if (live(a)) st.nodes[a.k].led = 'green'; hop(a, h, 'ack'); log(`${p.name} node: help is on the way · LED green`); },
        heard => { if (!heard) { hop(a, h, 'lost', 'the team is on its way; the node did not hear it'); log(`${p.name} node did not get the help message; the response team is still on its way`); } a.end = 'done'; }), `relay ${lastT} sends the help message on`);
    },
    gaveUp: () => {
      if (atRelay) { log(`Console: no ACK heard for the help message, but relay ${lastT} has it`); return; }
      hop(a, h, 'lost', `the team is on its way; relay ${lastT} did not hear it`); log(`Console: relay ${lastT} did not get the help message for ${p.name}; the response team is still on its way`); a.end = 'done';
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
@media(min-width:761px){#app.site-mode{grid-template-columns:1fr 360px}}
#app.site-mode.sp-closed{grid-template-columns:1fr!important;grid-template-rows:1fr!important}#app.site-mode.sp-closed aside{display:none}
#site-panel{position:relative;display:flex;flex-direction:column;min-height:0;flex:1;font-size:13px}#site-panel[hidden]{display:none}
#site-panel .sp-top{flex:none;display:flex;flex-direction:column;gap:7px;padding:10px 14px 9px;border-bottom:1px solid var(--line)}
#site-panel .sp-head{display:flex;align-items:center;gap:8px}#site-panel .sp-head h2{margin:0;flex:1;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
#site-panel .sp-tabs{flex:none;display:flex;padding:0 8px;border-bottom:1px solid var(--line);overflow-x:auto;scrollbar-width:none}#site-panel .sp-tabs::-webkit-scrollbar{display:none}
#site-panel .sp-tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;background:none;color:var(--mut);padding:9px 8px 7px;font-size:12.5px;font-weight:600;white-space:nowrap}
#site-panel .sp-tabs button[aria-selected="true"]{color:var(--tx);border-bottom-color:var(--acc)}#site-panel .sp-tabs button[hidden]{display:none}
#site-panel .sp-body{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px 14px 18px}
#site-panel section{display:flex;flex-direction:column;gap:7px}#site-panel section[hidden]{display:none}
#site-panel h3{margin:8px 0 0;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut)}#site-panel section>h3:first-child{margin-top:0}
#site-panel label{display:flex;align-items:center;gap:6px;margin:0;line-height:1.3}#site-panel label.stk{display:grid;grid-template-columns:minmax(0,1fr);gap:3px}#site-panel label.stk>span{font-size:12px;color:var(--mut)}
#site-panel select{font:inherit;font-size:12.5px;background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:5px 6px;width:100%;min-width:0}
#site-panel .row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}#site-panel .grow{flex:1}
#site-panel button{border:1px solid var(--line);background:none;color:var(--tx);border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}#site-panel button.on{background:#c2410c;border-color:#c2410c;color:#fff}
#site-panel button:focus-visible,#site-goto button:focus-visible,#goto-pop button:focus-visible,#site-map-card button:focus-visible{outline:2px solid var(--acc);outline-offset:1px}
#site-panel .seg-s{display:inline-flex}#site-panel .seg-s button{border-radius:0}#site-panel .seg-s button+button{margin-left:-1px}#site-panel .seg-s button:first-child{border-radius:8px 0 0 8px}#site-panel .seg-s button:last-child{border-radius:0 8px 8px 0}
#site-panel button.sp-x{border:0;padding:2px 7px;font-size:15px;line-height:1;color:var(--mut)}
#site-panel .status,#site-panel .note{font-size:12px;color:var(--mut);margin:0}
#site-map-card .mm-credit{font-size:10px;line-height:1.3;color:var(--mut);padding:2px 8px 4px}#site-map-card:has(canvas[hidden]) .mm-credit{border-top:1px solid var(--line)}
#site-panel details{font-size:12px;color:var(--mut)}#site-panel details summary{cursor:pointer;color:var(--tx);font-weight:600;padding:2px 0}#site-panel details p{margin:6px 0 0}
#site-panel .checks{display:flex;flex-wrap:wrap;gap:3px 12px}
#site-panel table.devt{width:100%;border-collapse:collapse;font-size:12px}#site-panel fieldset.hgrp{border:1px solid var(--line);border-radius:8px;padding:4px 10px 8px;margin:8px 0;min-width:0}#site-panel fieldset.hgrp legend{padding:0 5px;font-size:12px;font-weight:600}#site-panel fieldset.hgrp .status{margin:0 0 4px}#site-panel .devt th,#site-panel .devt td{padding:5px 4px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
#site-panel .devt thead th{font-size:11px;font-weight:600;color:var(--mut);padding-top:0}#site-panel .devt td:first-child{width:34px}#site-panel .devt tbody th{font-weight:600;white-space:nowrap}
#site-panel .devt tbody th small{display:block;font-weight:400;font-size:11px;color:var(--mut);white-space:normal}#site-panel .devt .v{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
#site-panel .devt .v .ic{width:13px;height:13px;vertical-align:-2px;margin-right:3px}#site-panel .devt tr[data-row]{cursor:pointer}#site-panel .devt tr[data-row]:hover{background:var(--bg)}
#site-panel .devt tr[data-row]:focus-visible{outline:2px solid var(--acc);outline-offset:-2px}#site-panel .devt tr.sel{background:rgba(194,65,12,.13)}#site-panel .devt tr.sel td:first-child{box-shadow:inset 3px 0 0 var(--acc)}
#site-panel .devt tr.off th,#site-panel .devt tr.off .v{opacity:.55}#site-panel .devt tr.off .dv{background:#5d6672;color:#cfd6de}#site-panel .devt tr.flash{animation:devflash 1.4s ease-out}
@keyframes devflash{0%{background:rgba(255,122,47,.5)}100%{background:rgba(194,65,12,.13)}}
#site-panel .devt tr.ctl>td{background:var(--bg);padding:7px 6px 9px}#site-panel .devt tr.ctl[hidden]{display:none}#site-panel .devt .ctlb{display:flex;flex-direction:column;gap:6px}
#site-panel input.sw{appearance:none;-webkit-appearance:none;width:30px;height:17px;border-radius:9px;background:#8a94a3;position:relative;cursor:pointer;margin:0;flex:none;transition:background .15s}
#site-panel input.sw::after{content:'';position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff;transition:left .15s}#site-panel input.sw:checked{background:#2fb36b}#site-panel input.sw:checked::after{left:15px}
#site-panel input.sw:disabled{opacity:.4;cursor:not-allowed}#site-panel input.sw:focus-visible{outline:2px solid var(--acc);outline-offset:2px}#site-panel button:disabled{opacity:.45;cursor:not-allowed}
#site-panel label.rng{display:grid;grid-template-columns:8.4em minmax(0,1fr) 4.6em}#site-panel label.rng input{width:100%;min-width:0}#site-panel label.rng output{text-align:right;font-variant-numeric:tabular-nums}#site-panel input[type=number]{width:5em;font:inherit;background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:2px 4px}
#site-info{flex:none;position:relative;max-height:42%;overflow:auto;border-top:2px solid var(--acc);background:var(--bg);padding:10px 14px 12px;font-size:12px}#site-info[hidden]{display:none}#site-info b{display:block;margin:0 26px 4px 0}#site-info .sp-x{position:absolute;top:6px;right:8px}
#sp-open{position:absolute;top:50%;right:0;transform:translateY(-50%);z-index:4;border:1px solid var(--line);border-right:0;border-radius:10px 0 0 10px;background:var(--panel);color:var(--tx);padding:10px 6px;font:600 12px/1.2 system-ui;cursor:pointer;writing-mode:vertical-rl}#sp-open[hidden]{display:none}
#app.site-mode #viewpoints{display:none}#app.site-mode #ctl{left:12px;transform:none}
#site-goto{display:flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--panel)}#site-goto[hidden]{display:none}
#site-goto button{border:0;background:none;color:var(--tx);padding:7px 11px;font:inherit;cursor:pointer;white-space:nowrap}#site-goto button+button{border-left:1px solid var(--line)}#site-goto button.on{background:var(--acc);color:#fff}#site-goto button[aria-expanded="true"]{background:var(--bg)}
#goto-pop{position:absolute;z-index:6;display:flex;flex-direction:column;min-width:190px;max-height:60%;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 28px rgba(0,0,0,.22);padding:4px}#goto-pop[hidden]{display:none}
#goto-pop button{border:0;background:none;color:var(--tx);text-align:left;padding:7px 10px;border-radius:7px;font:inherit;font-size:13px;cursor:pointer}#goto-pop button:hover{background:var(--bg)}#goto-pop button.on{color:var(--acc);font-weight:600}#goto-pop small{display:block;color:var(--mut);font-size:11px}
#site-map-card{position:absolute;right:12px;bottom:12px;z-index:3;width:224px;background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.14);overflow:hidden;font-size:12px}#site-map-card[hidden]{display:none}
#site-map-card .mm-head{display:flex;gap:4px;padding:5px 6px}#site-map-card .mm-head button{border:1px solid var(--line);background:none;color:var(--tx);border-radius:7px;padding:3px 8px;font:inherit;font-size:12px;cursor:pointer}#site-map-card .mm-head button[aria-expanded="true"]{background:var(--bg)}#site-map-card .mm-head span{flex:1}
#site-map-card canvas{display:block;width:100%;cursor:crosshair;touch-action:none;border-top:1px solid var(--line)}#site-map-card canvas[hidden]{display:none}
#site-map-card .mm-legend{padding:7px 9px 9px;border-top:1px solid var(--line)}#site-map-card .mm-legend[hidden]{display:none}
#site-map-card .lg{display:grid;grid-template-columns:auto 1fr;gap:3px 8px;font-size:11.5px;align-items:center}#site-map-card .lg+.lg{margin-top:6px}#site-map-card .lg i{width:22px;height:4px;border-radius:2px;display:inline-block}#site-map-card .lg i.dot{width:9px;height:9px;border-radius:50%}#site-map-card .lg i.sq{width:9px;height:9px;border-radius:2px}#site-map-card .lg .dv{margin:0}#site-map-card .lg i.bars{width:16px;height:14px;display:grid;place-items:center}#site-map-card .lg i.bars svg{width:14px;height:14px}
#app.site-mode #site-story{left:12px;transform:none;max-width:calc(100% - 260px)}
#app.site-mode .ttl{background:rgba(16,22,29,.72);border-radius:10px;padding:8px 10px;color:#e7ecf2}#app.site-mode #node-subtitle{color:#cfd8e3}
#site-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1}#site-labels[hidden]{display:none}
#site-labels>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}#site-labels>svg path{fill:none;stroke:#dfe6ee;stroke-width:1.2;opacity:.85}#site-labels>svg path.node{stroke:#a88bff}#site-labels>svg path.relay{stroke:#ff8a45}#site-labels>svg path.console{stroke:#6b9bff}
.site-label{position:absolute;left:0;top:0;white-space:nowrap;font:600 11px/1.2 system-ui;color:#fff;background:rgba(16,22,29,.78);border-radius:6px;padding:2px 6px;border:1px solid transparent;display:flex;align-items:center;gap:4px}.site-label.compact{padding:1px 4px}.site-label .ic{width:12px;height:12px;flex:none}.site-label.link.compact .t{display:none}
.site-label.area{font-weight:500;background:rgba(16,22,29,.6);color:#dfe6ee}.site-label.link{font-weight:500;font-size:10px;border-width:1px 1px 1px 4px}.site-label.spot{background:rgba(16,22,29,.82);color:#ffb27f;border-color:#ff7a2f}.site-label.spot.up{background:#ff7a2f;color:#2a1405;border-color:transparent}.site-label.spot.off{color:#ff9b97;border-color:#d9534f}.site-label.node{background:rgba(124,77,255,.94)}.site-label.group{box-shadow:3px 3px 0 rgba(124,77,255,.5),6px 6px 0 rgba(124,77,255,.28)}.site-label.console{background:rgba(42,107,255,.94)}.site-label.house,.site-label.bldg{font-size:12px}.site-label.node,.site-label.lvl{font-weight:500;font-size:10px}.site-label.node{font-weight:600}
.dv{display:inline-grid;place-items:center;width:16px;height:16px;border-radius:50%;vertical-align:-4px;margin-right:6px;flex:none}.dv svg{width:11px;height:11px}.dv.node{background:#7c4dff;color:#fff}.dv.relay{background:#ff7a2f;color:#2a1405}.dv.console{background:#2a6bff;color:#fff}.dv.off{background:#5d6672;color:#cfd6de}
#site-panel .cover{display:flex;gap:2px;height:12px;border-radius:4px;overflow:hidden}#site-panel .cover i{display:block;min-width:0}#site-panel .cover-l{display:grid;grid-template-columns:10px 1fr auto;gap:3px 8px;align-items:center;font-size:12px;font-variant-numeric:tabular-nums}#site-panel .cover-l i{width:10px;height:10px;border-radius:3px}
#site-map-card .mm-heat{padding:6px 9px 8px;border-top:1px solid var(--line);font-size:11px;line-height:1.35}#site-map-card .mm-heat[hidden]{display:none}#site-map-card .mm-heat b{display:block;font-weight:600}#site-map-card .mm-heat .bar{position:relative;height:10px;border:1px solid var(--line);border-radius:3px;margin:3px 0 1px}#site-map-card .mm-heat .bar u{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--tx);box-shadow:0 0 0 1px var(--panel)}#site-map-card .mm-heat .ticks{display:flex;justify-content:space-between;font-variant-numeric:tabular-nums;color:var(--mut)}#site-map-card .mm-heat .ln{display:inline-block;width:20px;height:6px;border-radius:2px;vertical-align:middle;margin-right:5px;background:linear-gradient(#fff,#fff) center/100% 2px no-repeat,#3a3a44}#site-map-card .mm-heat .ln.d{background:repeating-linear-gradient(90deg,#fff 0 5px,transparent 5px 8px) center/100% 2px no-repeat,#3a3a44}#site-map-card .mm-heat span.k{margin-right:10px;white-space:nowrap}#site-map-card .mm-heat .mk{display:block}
#heat-read{position:absolute;left:0;top:0;z-index:5;pointer-events:none;max-width:270px;background:rgba(16,22,29,.88);color:#e7ecf2;border-radius:8px;padding:5px 9px;font:500 11px/1.35 system-ui;border-left:5px solid #888}#heat-read[hidden]{display:none}#heat-read b{display:block;font-size:13px;font-variant-numeric:tabular-nums}
#site-quake{position:absolute;top:12px;right:12px;z-index:3;background:#b52b27;color:#fff;font:700 13px/1 system-ui;letter-spacing:.06em;padding:7px 12px;border-radius:999px;pointer-events:none}#site-quake[hidden]{display:none}
#site-story{position:absolute;left:50%;transform:translateX(-50%);bottom:64px;z-index:3;width:max-content;max-width:calc(100% - 24px);box-sizing:border-box;background:rgba(16,22,29,.88);color:#e7ecf2;border-radius:12px;padding:8px 10px;font-size:12px;pointer-events:none}#site-story[hidden]{display:none}
#site-story ol{display:flex;flex-wrap:wrap;gap:4px;list-style:none;margin:0 0 6px;padding:0}#site-story li{border:1px solid #3b4a5a;border-radius:999px;padding:2px 8px;color:#aab6c4}
#site-story li.now{border-color:#e0a021;background:#e0a021;color:#111}#site-story li.done{border-color:#1f5fe0;background:#1f5fe0;color:#fff}#site-story li.lost{border-color:#b52b27;background:#b52b27;color:#fff}#site-story li.skip{opacity:.5;text-decoration:line-through}#site-story p{margin:0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.site-page{position:absolute;inset:0;z-index:24;overflow:auto;background:var(--panel);padding:18px 22px;box-sizing:border-box;font-size:13px}.site-page[hidden]{display:none}.site-page h2{margin:0 0 4px;font-size:18px}.site-page .sub{margin:0 0 14px;color:var(--mut);font-size:12px}
.hops{display:grid;grid-template-columns:var(--hop-cols,1fr);align-items:center;gap:6px;margin-bottom:10px}.hops .dev{border:1px solid var(--line);border-radius:10px;padding:10px 8px;text-align:center;font-weight:600}.hops .dev small{display:block;font-weight:400;color:var(--mut);margin-top:3px}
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
#app.present #site-panel{font-size:16px}#app.present #site-panel h3{font-size:14px}#app.present #site-panel button,#app.present #site-panel select,#app.present #site-goto button,#app.present #goto-pop button{font-size:15px}#app.present #site-panel .note,#app.present #site-panel .status,#app.present #site-panel details,#app.present #site-info{font-size:14px}
#app.present .site-label{font-size:15px}#app.present .site-label .ic{width:15px;height:15px}#app.present .site-label.link,#app.present .site-label.node,#app.present .site-label.lvl{font-size:13px}#app.present #site-story{font-size:16px}#app.present .site-page{font-size:16px}#app.present .site-page .sub,#app.present .flow-cols ol{font-size:14px}#app.present #fc-hint,#app.present #nav-hint{display:none!important}#app.present .ttl{font-size:17px}
@media(prefers-reduced-motion:reduce){.led.red-blink,.led.blue-blink,.sv-legend i.blink{animation:none}}
@media(max-width:760px){#site-panel{overflow-y:auto}#site-panel .sp-body{flex:none;overflow:visible}#site-panel .sp-tabs{position:sticky;top:0;z-index:2;background:var(--panel)}#site-info{position:sticky!important;bottom:0;z-index:2}#site-map-card{width:156px;right:8px;bottom:8px}#site-map-card .mm-heat .mk{display:none!important}#app.site-mode #ar-wrap{display:none!important}#app.site-mode #site-story{max-width:calc(100% - 24px)}#app.site-mode #ctl{left:8px}#site-quake{top:auto;bottom:64px;right:auto;left:12px}#site-story{bottom:60px;padding:6px 8px;font-size:11px}#site-story li{padding:1px 6px;font-size:10px}.hops{grid-template-columns:1fr}.hops .arrow{padding:2px 0}.sv-legend{grid-template-columns:1fr}.flow-cols{grid-template-columns:1fr}.lidp{grid-template-columns:1fr}.lidp .btns{flex-direction:row;flex-wrap:wrap;justify-content:center}.sbtn{width:92px;height:92px}.sbtn svg{width:108px;height:108px}.site-page{padding:12px}}`;
document.head.append(Object.assign(el('style'), { textContent: css }));
const app = $('#app'), aside = $('aside');
const labelLayer = el('div'); labelLayer.id = 'site-labels'; labelLayer.hidden = true; stage.insertBefore(labelLayer, $('#tags'));
const SVGNS = 'http://www.w3.org/2000/svg', leaderSvg = document.createElementNS(SVGNS, 'svg');
const leaderPaths = Object.fromEntries(['node', 'relay', 'console', ''].map(k => { const p = document.createElementNS(SVGNS, 'path'); if (k) p.setAttribute('class', k); leaderSvg.append(p); return [k, p]; }));
leaderSvg.setAttribute('aria-hidden', 'true'); labelLayer.append(leaderSvg);
const quakeTag = el('div', '', 'SHAKING'); quakeTag.id = 'site-quake'; quakeTag.hidden = true; quakeTag.setAttribute('role', 'status'); stage.append(quakeTag);
const STEPS = ['Shaking', 'Nodes wake', 'Button held', 'Node → relay', 'Relay → relay', 'Relay → console', 'On the laptop', 'Help to the node'];
const story = el('div'); story.id = 'site-story'; story.hidden = true; story.innerHTML = `<ol>${STEPS.map((s, i) => `<li data-i="${i}">${s}</li>`).join('')}</ol><p></p>`; stage.append(story);
const calm = matchMedia('(prefers-reduced-motion: reduce)'); // no shaking camera and no blinking for people who asked for less motion
const heatRead = el('div'); heatRead.id = 'heat-read'; heatRead.hidden = true; stage.append(heatRead); // the signal under the pointer
const panel = el('div'); panel.id = 'site-panel'; panel.hidden = true; aside.append(panel);
const opt = (v, t, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${t}</option>`;
const placeOpts = () => LIVE().map(p => opt(p.key, `${p.name} (${p.area})`, st.house)).join('');
/* The Nodes & towers tables: a switch for each node and each tower, and under a row its own controls, opened by clicking the
   row, or by clicking the node or tower on the map once (to find its row) and again (to open it). */
const floorsOf = p => Array.from({ length: p.block.floors || 5 }, (_, i) => i + 1);
const devBtns = (id, list) => `<div class="row">${list.map(([act, text]) => `<button type="button" data-dev="${act}" data-id="${id}">${text}</button>`).join('')}</div>`;
const devRow = (id, kind, key, where, sw, ctl) => `<tr data-row="${id}" tabindex="0" aria-expanded="false"><td>${sw}</td><th scope="row">${devChip(kind)}${key}<small>${where}</small></th><td class="v" data-v="${id}"></td></tr>` +
  `<tr class="ctl" data-ctl="${id}" hidden><td colspan="3"><div class="ctlb">${ctl}<p class="status" data-why="${id}"></p></div></td></tr>`;
const nodeRow = p => devRow('node:' + p.key, 'node', p.key, p.area, `<input type="checkbox" class="sw" data-node-on="${p.key}" checked aria-label="Node ${p.key} on">`,
  (p.house ? stk('Spot in the house', `<select data-house="${p.key}">${NODE_SPOTS.map(s => opt(s.key, s.name, st.spot[p.key])).join('')}</select>`)
    : stk('Floor: on its stairwell landing', `<select data-floor="${p.key}">${floorsOf(p).map(f => opt(String(f), `Floor ${f}`, String(st.floors[p.key]))).join('')}</select>`)) +
  devBtns('node:' + p.key, [['survivor', 'Survivor here'], ['heat', 'Its signal'], ['go', 'Go to'], ['info', 'Link details']]));
const towerRow = s => devRow('relay:' + s.key, 'relay', s.key, s.where, `<input type="checkbox" class="sw" data-tower="${s.key}" aria-label="Tower at ${s.key} on">`,
  devBtns('relay:' + s.key, [['one', 'The one tower (As built)'], ...(s.ground ? [] : [['access', 'Reachable after the quake']]), ['heat', 'Its signal'], ['go', 'Go to'], ['info', 'Link details'], ...(s.added ? [['remove', 'Remove']] : [])]));
const devHead = (what, value) => `<thead><tr><th scope="col"><span class="sr">On</span></th><th scope="col">${what}</th><th scope="col" class="v">${value}</th></tr></thead>`;
// The side panel: Run stays on top; the settings sit in tabs (only the tabs a page uses show); what was clicked in the scene
// shows in a card pinned at the bottom. A section's data-in lists the pages it belongs to, data-pane its tab.
const TABS = [['scenario', 'Scenario'], ['nodes', 'Nodes & towers'], ['radio', 'Radio'], ['heat', 'Heatmap'], ['view', 'View']];
const FIRST_TAB = { placement: 'nodes', control: 'scenario', dataflow: 'scenario' };
let tabOf = { ...FIRST_TAB }; try { Object.assign(tabOf, JSON.parse(localStorage.getItem('kalasag-site-tabs') || '{}')); } catch { /* storage blocked */ }
const stk = (text, ctl) => `<label class="stk"><span>${text}</span>${ctl}</label>`;
panel.innerHTML = `
<div class="sp-top"><div class="sp-head"><h2>Simulation</h2><button type="button" class="sp-x" data-act="collapse" aria-label="Hide the side panel" title="Hide the side panel">»</button></div>
 <div class="row"><button data-act="play" title="Play (Space)">▶ Play</button><button data-act="pause" title="Pause (Space)">Pause</button><button data-act="step">Step</button><button data-act="reset" title="Back to t = 0, same settings">Reset</button></div>
 <div class="row">Speed <span class="seg-s"><button data-speed="0.5">0.5×</button><button data-speed="1">1×</button><button data-speed="2">2×</button></span><span class="grow"></span><button data-act="present" aria-pressed="false" title="Full screen, larger text">Present</button></div>
 <div class="row">Map <span class="seg-s">${window.SiteMaps.list.map(([k, t]) => `<button data-map="${k}" aria-pressed="${k === MAP.id}"${k === MAP.id ? ' class="on"' : ''}>${t}</button>`).join('')}</span></div>
 <p class="status" id="site-status"></p><p class="sr" id="site-live" aria-live="polite"></p></div>
<div class="sp-tabs" role="tablist" aria-label="Simulation settings">${TABS.map(([k, t]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="false">${t}</button>`).join('')}</div>
<div class="sp-body">
<section data-pane="scenario" data-in="control dataflow" role="tabpanel"><h3>Survivor</h3>
 ${stk('Node', `<select data-set="house">${placeOpts()}</select>`)}
 ${stk('What the survivor does', `<select data-set="press">${opt('yes', 'Holds a button', st.press)}${opt('no', 'Cannot press (AUTO)', st.press)}</select>`)}
 ${stk('Button', `<select data-set="button">${BUTTONS.map(b => opt(b, b, st.button)).join('')}</select>`)}
 <h3>Earthquake</h3>${stk('Intensity', `<select data-set="intensity">${Object.keys(INTENSITY).map(k => opt(k, `${k} · PGA ${INTENSITY[k]} g`, st.intensity)).join('')}</select>`)}
 <details><summary>About the intensity and the alert rules</summary><p>Intensity → PGA and the ${WAKE_G} g wake threshold are illustrative (PHIVOLCS PEIS read as ≈ MMI bands); the wake duration comes from a shake test.</p>
 <p><b>Proposed alert rules</b> (to be implemented in the S3-14 firmware): a press after shaking is Confirmed; a press with no shaking is Unverified and is checked first; shaking with no press for ${AUTO_WAIT} s sends AUTO; SAFE is logged and no team is sent. Order: confirmed TRAPPED, confirmed NEED HELP, AUTO, unverified.</p></details></section>
<section data-pane="nodes" data-in="placement control dataflow" role="tabpanel"><h3>Nodes</h3>
 <p class="note">Switch a node off to leave it out of the run, the routes and the heatmap. Click a row, or a node on the map twice, for its controls.</p>
 <table class="devt" id="node-table">${devHead('Node', 'First hop')}<tbody>${ALL.map(nodeRow).join('')}</tbody></table>
 <details><summary>About the node spots</summary><p>Mounting height: drawn at ${MOUNT_H} m above the floor. ${MAP.blockNote}</p></details></section>
<section data-pane="nodes" data-in="placement control dataflow"><h3>Relay towers</h3><div class="row"><button data-net="one">As built: 1 tower</button><button data-net="network">Network</button></div>
 <div class="row"><button data-act="movetowers" aria-pressed="false" title="Drag a tower on the map to a new spot">Move towers</button><button data-act="addtower" aria-pressed="false" title="Click the map to put a new tower there">Add a tower</button><button data-act="homespots" title="Every tower back on its map spot">Put towers back</button></div><p class="note" id="site-move"></p><p class="status" id="site-score" role="status"></p>
 <table class="devt" id="tower-table">${devHead('Tower', 'Next hop')}<tbody>${RELAY_SPOTS.map(towerRow).join('')}</tbody></table>
 ${stk('As built: the one tower at', `<select data-set="relayPick">${opt('auto', `Auto (${AUTO_TEXT})`, 'auto')}${RELAY_SPOTS.map(s => opt(s.key, s.name, '')).join('')}</select>`)}
 <span class="note">Reachable after the quake</span><div class="checks">${ROOF_SPOTS.map(({ key: k }) => `<label><input type="checkbox" data-access="${k}" checked> ${k}</label>`).join('')}</div><p class="status" id="site-relay"></p>
 <details><summary>About the towers</summary><p>The V1.0 prototype has one relay tower; a real deployment would have more. The simulation can put a tower on any spot. A switch turns a tower on or off (in As built, switching on a second tower starts a network of the two); one tower always stays on. A spot with no tower keeps a grey badge on the map, so it can be clicked and switched on.</p></details></section>
<section data-pane="radio" data-in="placement control" role="tabpanel"><h3>Radio what-if</h3><div class="row"><button data-preset="nominal">Nominal</button><button data-preset="worst">Worst case</button></div>
 ${RADIO_UI.map(([k, label, min, max, stp]) => `<label class="rng">${label}<input type="range" data-radio="${k}" min="${min}" max="${max}" step="${stp}" value="${st.radio[k]}"><output data-out="${k}"></output></label>`).join('')}
 <label>Seed <input type="number" data-radio="seed" min="1" max="99999" step="1" value="${st.radio.seed}"><button data-act="newseed">New seed</button></label><p class="note" id="site-radio-note"></p></section>
<section data-pane="heat" data-in="placement control" role="tabpanel"><h3>Signal heatmap</h3>
 <div class="row"><span class="seg-s" role="group" aria-label="Show the heatmap">${[['off', 'Off'], ['paint', 'Painted'], ['raise', 'Raised'], ['both', 'Both']].map(([k, t]) => `<button type="button" data-heat-show="${k}">${t}</button>`).join('')}</span></div>
 <fieldset class="hgrp"><legend>What it measures</legend>
 ${stk('Signal from', `<select data-heat="src"><optgroup label="Together (the strongest at each spot)">${Object.entries(HEAT_SETS).map(([k, [t]]) => opt(k, t, st.heat.src)).join('')}</optgroup><optgroup label="One relay tower">${RELAY_SPOTS.map(s => opt(s.key, `${s.key} · ${s.where}`, '')).join('')}</optgroup><optgroup label="One node">${ALL.map(p => opt(p.key, `${MAP.places.find(q => q.key === p.key).name} · ${p.area}`, '')).join('')}</optgroup><optgroup label="Console">${opt('console', 'Console · barangay hall', '')}</optgroup></select>`)}
 <div class="row">Value <span class="seg-s" role="group" aria-label="Value"><button type="button" data-heat-value="signal">Signal (dBm)</button><button type="button" data-heat-value="margin">Margin (dB)</button></span></div>
 <label class="rng">Receiver height above the ground<input type="range" data-heat="h" min="1" max="20" step=".1"><output data-out="heat-h"></output></label>
 <p class="status" id="heat-who"></p></fieldset>
 <fieldset class="hgrp"><legend>How it looks</legend><p class="status">The picture only: these change no number.</p>
 ${stk('Colours', `<select data-heat="palette">${Object.entries(HEAT_PALETTES).map(([k, [t]]) => opt(k, t, st.heat.palette)).join('')}</select>`)}
 <label class="rng">Raised scale<input type="range" data-heat="k" min=".5" max="5" step=".5"><output data-out="heat-k"></output></label><p class="status" id="heat-k-note"></p></fieldset>
 <p class="status" id="heat-status" role="status"></p>
 <h3>Homes covered</h3><div id="heat-cover"></div>
 <details><summary>About the heatmap</summary><p>An estimate from the same link budget as the links, without fading; not a measurement. Each spot is the straight path from the antenna, with what it crosses on the map. Inside a house its walls count. Several antennas: the strongest at each spot. Margin: the weaker of the two directions, over the receiver's limit for the spreading factor. White lines: solid at +${FADE_MARGIN} dB, dashed at 0 dB. Receiver height is part of the estimate: the heatmap is traced again for it. The colours and the raised scale only change the picture. Red → green follows the link colours on the Margin scale (red below 0 dB, yellow at +10 dB, green above); inferno and viridis also read with colour blindness. Raised: the height above the ground is the signal above the receiver's limit. The markers, labels and link lines then stand on that surface, each over its true spot (the white stem). The lines and the raised surface are smoothed over about 60 m; the colours are not. Homes covered: each home's margin on its ground floor, at its middle. With this tab open, click a tower, a node or the laptop to see its signal.</p></details></section>
<section data-pane="view" data-in="control dataflow placement" role="tabpanel"><h3>Show</h3><label><input type="checkbox" data-show="links" checked> Links and their margins</label>
 ${stk('Labels', `<select data-set="labels">${opt('point', 'Pointing at it', st.labels)}${opt('over', 'Over it', st.labels)}${opt('off', 'Off', st.labels)}</select>`)}
 ${MAP.setHouses ? stk('Estimated houses (on lots without data)', `<select data-set="houses">${opt('off', 'Off', st.houses)}${opt('show', 'Show (look only)', st.houses)}${opt('count', 'Show and count in the radio', st.houses)}</select>`) : ''}
 ${stk('Map', `<select data-look>${opt('solid', 'Solid', savedLook)}${opt('grid', 'See-through: ground as a grid, glass buildings', savedLook)}</select>`)}
 <label><input type="checkbox" data-show="follow"> Follow the alert (camera)</label><label><input type="checkbox" data-show="big"> Enlarge devices (nodes 3×, console 2×)</label>
 <h3>Settings</h3><div class="row"><button data-act="demo" title="Every setting back to its default">Reset demo</button></div>
 <details><summary>About this model</summary><p id="site-scene-note"></p><p id="site-legend-note"></p></details></section>
</div>
<div id="site-info" hidden></div>`;
// Reopens the side panel after » hid it.
const spOpen = el('button', '', 'Settings «'); spOpen.id = 'sp-open'; spOpen.type = 'button'; spOpen.hidden = true; spOpen.title = 'Show the side panel'; stage.append(spOpen);
let spClosed = false; try { spClosed = localStorage.getItem('kalasag-site-panel') === 'closed'; } catch { /* storage blocked */ }
function setPanelClosed(on) {
  spClosed = on; app.classList.toggle('sp-closed', on && Site.on); spOpen.hidden = !(on && Site.on && view);
  try { localStorage.setItem('kalasag-site-panel', on ? 'closed' : 'open'); } catch { /* storage blocked */ }
  dispatchEvent(new Event('resize'));
}
spOpen.onclick = () => setPanelClosed(false);
function showTab(k) {
  if (view && FIRST_TAB[view]) { tabOf[view] = k; try { localStorage.setItem('kalasag-site-tabs', JSON.stringify(tabOf)); } catch { /* storage blocked */ } }
  syncTabs();
}
function syncTabs() {
  const secs = [...panel.querySelectorAll('section[data-in]')], here = secs.filter(s => s.dataset.in.split(' ').includes(view)), has = new Set(here.map(s => s.dataset.pane));
  const cur = has.has(tabOf[view]) ? tabOf[view] : TABS.map(t => t[0]).find(k => has.has(k));
  panel.querySelectorAll('.sp-tabs [data-tab]').forEach(b => { b.hidden = !has.has(b.dataset.tab); const on = b.dataset.tab === cur; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  secs.forEach(s => { s.hidden = !(here.includes(s) && s.dataset.pane === cur); });
}
panel.querySelector('.sp-tabs').addEventListener('keydown', e => { // arrow keys move between the tabs
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const tabs = [...panel.querySelectorAll('.sp-tabs [data-tab]:not([hidden])')], i = tabs.indexOf(document.activeElement); if (i < 0) return;
  const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]; showTab(n.dataset.tab); n.focus(); e.preventDefault();
});
const radioSel = k => panel.querySelector(`[data-radio="${k}"]`);
function syncRadio() {
  const R = st.radio, unit = Object.fromEntries(RADIO_UI.map(r => [r[0], r[5]]));
  for (const [k] of RADIO_UI) { radioSel(k).value = R[k]; panel.querySelector(`[data-out="${k}"]`).textContent = k === 'sf' ? `SF${R.sf}` : k === 'mast' ? `${R.mast.toFixed(2)} m` : `${R[k]}${unit[k] ? ' ' + unit[k] : ''}`; }
  radioSel('seed').value = R.seed;
  $('#site-radio-note').textContent = `SF${R.sf}: sensitivity ≈ ${dbm(sens())} dBm, an alert ≈ ${f0(toa(ALERT_BYTES) * 1000)} ms on air, an ACK ≈ ${f0(toa(ACK_BYTES) * 1000)} ms. Node EIRP ≈ ${f1(R.tx - CABLE.node + GAIN.node)} dBm, relay ≈ ${f1(RELAY_TX - CABLE.relay + GAIN.relay)} dBm. Relay antenna tip ≈ ${f1(relayTipH())} m above its spot (the model is drawn at full mast height).`;
  $('#site-legend-note').textContent = `Illustrative budget at 915 MHz: free-space loss up to the two-ray breakpoint (4·hT·hR/λ, from the antenna heights), then n = ${R.nFar}; + what the straight line crosses on the map: for the buildings at each end ${R.wall} dB per concrete wall or partition, ${LIGHT_WALL} dB per light wall, ${R.slab} dB per slab, ${GI_ROOF} dB per tin roof (illustrative); the buildings in between count the same way through their walls, or the path goes over their roofs (knife-edge diffraction, ITU-R P.526, Deygout), whichever loses less${MAP.terrain ? '; a hilltop that stands above the line between the two ends counts as an edge too, and the path may go over the treetops instead of through the canopy' : ''}; tree canopy by Weissberger's model (≈ ${f1(weissberger(1))} dB per metre up to 14 m)${R.debris ? `; + ${R.debris} dB debris at the nodes` : ''}; − cable loss at each end (node ${CABLE.node}, relay ${CABLE.relay}, console ${CABLE.console} dB); against SX1262 SF${R.sf} BW125 ≈ ${dbm(sens())} dBm. TX: node and console ${R.tx} dBm (S3-05 radio sheet: 21 dBm), relay ${RELAY_TX} dBm (≈ 200 mW EIRP with its 8 dBi antenna); antennas ${GAIN.node} / ${GAIN.relay} / ${GAIN.console} dBi (parts register). Fading: random normal, σ = ${R.sigma} dB. ${MAP.note} Drawn at true size. Timing is not to scale: pulses are slowed down to be seen and the waits are shortened. Devices are drawn at true size unless enlarged; the people by the survivor's node and the towers are 1.6 m tall. Click a link, a node or the laptop.`;
}
function fillPlaces() {
  if (!isOn(uiHouse)) uiHouse = st.house; // the Survivor UI's node, when it was switched off
  panel.querySelector('[data-set="house"]').innerHTML = placeOpts();
  $('#sv-house').innerHTML = LIVE().map(p => opt(p.key, p.name, uiHouse)).join('');
  $('#site-scene-note').textContent = `${MAP.note} ${MAP.scene}`;
}
// Every control back to the state's values (after Reset demo).
function syncControls() {
  MAP.setHouses?.(st.houses); if (mmT) drawBase();
  for (const k of ['house', 'button', 'intensity', 'press', 'relayPick', 'labels', 'houses']) { const e = panel.querySelector(`[data-set="${k}"]`); if (e) e.value = st[k]; }
  for (const k of HOUSE_KEYS) panel.querySelector(`[data-house="${k}"]`).value = st.spot[k];
  for (const k of BLOCK_KEYS) panel.querySelector(`[data-floor="${k}"]`).value = String(st.floors[k]);
  for (const { key: k } of ROOF_SPOTS) panel.querySelector(`[data-access="${k}"]`).checked = st.access[k];
  for (const k of ['links', 'follow', 'big']) panel.querySelector(`[data-show="${k}"]`).checked = st[k];
  syncRadio(); syncHeatPanel(); syncDevTable();
}
/* ---------- the Nodes & towers tables ---------- */
let devSel = '', devOpen = ''; // the row picked ('node:N', 'relay:P1') and the row whose controls are open
const devOf = id => { const [kind, k] = id.split(':'); return { kind, k }; };
// The tower switches show what stands: in As built, only the one tower.
const towerOn = k => st.net === 'one' ? relaySpot()?.key === k : !!st.towers[k];
// A row's value: a node's first hop, a tower's next hop, as signal bars and the margin both ways.
function devValue(id) {
  const { kind, k } = devOf(id), bars = (m, to) => `${barsSvg(marginBars(m), hex(marginColor(m)))}${sgn(m)} dB → ${to === 'console' ? 'Console' : to}`;
  if (kind === 'node') { const n = net.node[k]; return !isOn(k) ? 'off' : n ? bars(n.margin, n.tower) : ''; }
  const s = spotOf(k), up = net.up[k]?.path;
  if (!net.towers.includes(k)) return !reachable(s) ? 'not accessible' : st.net === 'one' ? 'no tower' : 'off';
  return up ? bars(net.m(k, up[1]), up[1]) : 'no route';
}
// The status line under an open row.
function devWhy(id) {
  const { kind, k } = devOf(id);
  if (kind === 'node') {
    if (!isOn(k)) return 'Switched off: it does not wake, send or route, and the heatmap leaves it out.';
    const n = net.node[k], p = place(k);
    return `${p.house ? nodeSpot(k).name : `Stairwell landing, Floor ${st.floors[k]}`} · route ${n.path.slice(1).join(' → ')}${st.house === k ? ' · the survivor is here' : ''}`;
  }
  const s = spotOf(k), up = net.up[k]?.path, served = LIVE().filter(p => net.node[p.key]?.tower === k).map(p => p.key);
  if (!net.towers.includes(k)) return !reachable(s) ? 'Not accessible after the quake: no tower can stand here.' : st.net === 'one' ? `No tower here: As built has one tower, at ${relaySpot().key}.` : 'Switched off: no tower stands here.';
  return `Antenna tip ≈ ${f1(towerH(s))} m above the street · route ${up ? up.join(' → ') : 'none above 0 dB'} · first tower for ${served.length ? served.join(', ') : 'no node'}`;
}
function syncDevTable() {
  const rows = [...ALL.map(p => 'node:' + p.key), ...RELAY_SPOTS.map(s => 'relay:' + s.key)];
  for (const id of rows) {
    const { kind, k } = devOf(id), tr = panel.querySelector(`tr[data-row="${id}"]`), ctl = panel.querySelector(`tr[data-ctl="${id}"]`);
    const on = kind === 'node' ? isOn(k) : net.towers.includes(k), sw = tr.querySelector('input.sw');
    sw.checked = kind === 'node' ? isOn(k) : towerOn(k); if (kind === 'relay') sw.disabled = !reachable(spotOf(k));
    tr.classList.toggle('off', !on); tr.classList.toggle('sel', devSel === id); tr.setAttribute('aria-expanded', String(devOpen === id));
    setHTML(tr.querySelector('.v'), devValue(id));
    ctl.hidden = devOpen !== id; if (ctl.hidden) continue;
    const why = ctl.querySelector('[data-why]'), w = devWhy(id); if (why.textContent !== w) why.textContent = w;
    ctl.querySelectorAll('[data-dev]').forEach(b => {
      const act = b.dataset.dev, pressed = act === 'survivor' ? st.house === k : act === 'one' ? st.net === 'one' && relaySpot()?.key === k : act === 'access' ? !!st.access[k] : act === 'heat' ? st.heat.show !== 'off' && st.heat.src === k : null;
      if (pressed !== null) { b.classList.toggle('on', pressed); b.setAttribute('aria-pressed', String(pressed)); }
      b.disabled = (act === 'survivor' || act === 'heat' || act === 'info') && !on && kind === 'node' || act === 'one' && !reachable(spotOf(k));
    });
  }
  panel.querySelectorAll('[data-heat="src"] option').forEach(o => { if (place(o.value)) o.disabled = !isOn(o.value); });
}
// A node or a tower clicked on the map or in the scene: the Nodes & towers tab at its row; clicked again, its controls open.
function pickDevice(id) {
  devOpen = devSel === id ? id : devOpen === id ? id : ''; devSel = id;
  const { kind, k } = devOf(id); hotLabel = kind === 'node' ? nodeObjs[k]?.label : spotOf(k)?.label;
  if (spClosed) setPanelClosed(false);
  showTab('nodes'); syncDevTable();
  const tr = panel.querySelector(`tr[data-row="${id}"]`); if (!tr) return;
  (devOpen === id ? panel.querySelector(`tr[data-ctl="${id}"]`) : tr).scrollIntoView({ block: 'nearest' });
  tr.classList.remove('flash'); void tr.offsetWidth; tr.classList.add('flash');
}
// One node must stay on: the run needs a survivor's node.
function setNodeOn(k, on) {
  if (!on && LIVE().length <= 1) { info('<b>One node stays on</b>The run needs at least one survivor\'s node.'); syncDevTable(); return; }
  st.nodeOn[k] = on;
  if (!on && st.house === k) st.house = LIVE()[0].key; // the survivor moves to the first node still on
  if (!on && st.heat.src === k) st.heat.src = 'towers';
  resetRun(); fillPlaces(); placeAll(); syncHeatPanel();
}
// A tower on or off. In As built, switching on another tower starts a network of the two; one tower always stays on.
function setTower(k, on) {
  const was = { net: st.net, towers: { ...st.towers } };
  if (st.net === 'one') { const cur = relaySpot()?.key; st.towers = Object.fromEntries(RELAY_SPOTS.map(s => [s.key, s.key === cur])); }
  st.net = 'network'; st.towers[k] = on;
  if (!RELAY_SPOTS.some(s => st.towers[s.key] && reachable(s))) { Object.assign(st, was); info(`<b>One tower stays on</b>Tower ${k} is the last one standing; switch another on first.`); }
  placeAll(); syncDevTable();
}
// The Heatmap tab and the legend on the map card.
function syncHeatPanel() {
  const H = st.heat, rx = heatRx(), on = H.show !== 'off', sig = H.value === 'signal', sel = (a, v) => panel.querySelectorAll(`[data-heat-${a}]`).forEach(b => { const y = b.dataset[a === 'show' ? 'heatShow' : 'heatValue'] === v; b.classList.toggle('on', y); b.setAttribute('aria-pressed', String(y)); });
  sel('show', H.show); sel('value', H.value); panel.querySelector('[data-heat="src"]').value = H.src; panel.querySelector('[data-heat="palette"]').value = H.palette;
  const hIn = panel.querySelector('[data-heat="h"]'), kIn = panel.querySelector('[data-heat="k"]'); if (document.activeElement !== hIn) hIn.value = H.h[rx]; kIn.value = H.k; kIn.disabled = !['raise', 'both'].includes(H.show); $('#heat-k-note').textContent = kIn.disabled ? 'Raised scale works with Show: Raised or Both.' : 'How tall the raised surface stands per dB over the limit.';
  panel.querySelector('[data-out="heat-h"]').textContent = `${f1(H.h[rx])} m`; panel.querySelector('[data-out="heat-k"]').textContent = `${H.k} m/dB`;
  const one = spotOf(H.src), none = one && !net.towers.includes(H.src);
  $('#heat-who').textContent = `From ${heatFrom()}${none ? ' (no tower stands there now)' : ''}, heard by ${rx === 'node' ? `a survivor's node (${GAIN.node} dBi)` : `a relay mast (${GAIN.relay} dBi)`} ${f1(H.h[rx])} m above the ground or floor. Estimate, not a measurement.`;
  const say = !on ? 'Off.' : !heat ? 'Starts with the 3D scene.' : heat.busy ? `Tracing the paths… ${f0(100 * (1 - heat.busy / Math.max(1, heat.total)))} % (coarse first)${heat.slices ? ' · on the page itself, so only to every 2nd spot' : ''}` : `Traced every ${heat.step * (heat.slices ? 2 : 1)} m.`;
  if ($('#heat-status').textContent !== say) $('#heat-status').textContent = say;
  const c = on && heat?.coverage, pct = v => c.done ? 100 * v / c.done : 0, rows = c ? [['#2fb36b', `≥ ${FADE_MARGIN} dB margin`], ['#e0a021', `0–${FADE_MARGIN} dB`], ['#d9534f', 'below 0 dB']] : [];
  // While a moved antenna (or a new mast height) is traced again, the last count stays, greyed out and marked out of date.
  const old = c && heat.stale, html = !on ? '<p class="status">Shown with the heatmap.</p>' : !c || !c.done ? '<p class="status">Counting…</p>' : `${old ? '<p class="status">Out of date: counting again for the new antenna spot or height…</p><div style="opacity:.45">' : ''}<div class="cover" role="img" aria-label="${rows.map(([, t], i) => `${f0(pct(c.counts[i]))} % ${t}`).join(', ')}">${rows.map(([k], i) => `<i style="background:${k};flex:${c.counts[i]} 0 0"></i>`).join('')}</div><div class="cover-l" style="margin-top:6px">${rows.map(([k, t], i) => `<i style="background:${k}"></i><span>${t}</span><span>${f0(pct(c.counts[i]))} % · ${c.counts[i].toLocaleString('en')}</span>`).join('')}</div><p class="status" style="margin-top:5px">${c.done < c.of ? `${heat.slices ? 'A sample of' : 'So far'} ${c.done.toLocaleString('en')} of the ${c.of.toLocaleString('en')} homes` : `Of ${c.of.toLocaleString('en')} homes ${MAP.boundary ? 'in the barangay' : 'on the map'}`} (buildings; an NHA block counts as one).</p>${old ? '</div>' : ''}`;
  setHTML($('#heat-cover'), html); syncScore();
  const lg = mapCard.querySelector('.mm-heat'); lg.hidden = !on; if (!on || !heat) { uiAt = 0; return; }
  const [lo, hi] = heat.DOMAIN[H.value], at = v => clamp((v - lo) / (hi - lo) * 100, 0, 100);
  setHTML(lg, `<b>${sig ? 'Signal, dBm' : 'Margin, dB'} (estimate)</b>from ${heatFrom()}<div class="bar" style="background:linear-gradient(90deg,${heat.gradient})"><u style="left:calc(${at(sig ? sens() : 0)}% - 1px)" title="The receiver's limit"></u></div><div class="ticks"><span>≤ ${dbm(lo)}</span><span>${dbm((lo + hi) / 2)}</span><span>≥ ${dbm(hi)}</span></div><span class="k"><i class="ln"></i>+${FADE_MARGIN} dB margin</span><span class="k"><i class="ln d"></i>0 dB</span><span class="mk">Mark on the scale: the receiver’s limit${sig ? `, ${dbm(sens())} dBm` : ''}.</span>`); uiAt = 0;
}
function resetDemo() {
  setAddMode(false); removeAdded();
  Object.assign(st, JSON.parse(JSON.stringify(DEFAULTS))); saveLabels(); resetRun(); fillPlaces(); syncControls(); homeSpots(); setMoveMode(false); placeAll(); info(''); followAt = '';
  if (Site.on) { buildViewpoints(); setFree(false); goTo('overview', false); Site.view(view); }
}
// Nominal also puts the default towers back; Worst case leaves one tower, on the ground spot (Auto when the map shows none).
const PRESETS = { nominal: () => ({ radio: { ...RADIO0, seed: st.radio.seed }, net: 'network', relayPick: 'auto' }), worst: () => ({ radio: { ...RADIO0, debris: 20, sigma: 6, seed: st.radio.seed }, net: 'one', relayPick: GROUND_SPOT?.key ?? 'auto' }) };
// A roof spot reachable after the quake or not. One spot stays reachable, so a tower can stand somewhere.
function setAccess(k, on) {
  st.access[k] = on;
  if (!RELAY_SPOTS.some(reachable)) { st.access[k] = true; info(`<b>One spot stays reachable</b>Without spot ${k} no tower could stand anywhere.`); }
  else if (!on && st.relayPick === k) { // a hand-picked relay spot that becomes unreachable falls back to Auto
    st.relayPick = 'auto'; panel.querySelector('[data-set="relayPick"]').value = 'auto';
    info(`<b>Spot ${k} is not accessible</b>The one tower goes back to Auto (${AUTO_TEXT}).`);
  }
  panel.querySelector(`[data-access="${k}"]`).checked = st.access[k]; placeAll();
}
const setNet = (mode, pick = 'auto') => { st.net = mode; st.relayPick = pick; if (mode === 'network') st.towers = { ...DEFAULTS.towers }; syncControls(); };
function setPresent(on) {
  const b = panel.querySelector('[data-act="present"]');
  app.classList.toggle('present', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on);
  try { if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.()?.catch?.(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen?.(); } catch { /* full screen not allowed here */ }
  dispatchEvent(new Event('resize'));
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && app.classList.contains('present')) setPresent(false); });
panel.addEventListener('click', e => {
  if (e.target.matches('input.sw')) return; // a switch: its change event does the work
  const a = e.target.closest('[data-act]')?.dataset.act, sp = e.target.closest('[data-speed]')?.dataset.speed, pr = e.target.closest('[data-preset]')?.dataset.preset;
  if (a === 'play') play(); else if (a === 'pause') st.playing = false; else if (a === 'step') { st.playing = false; step(); } else if (a === 'reset') resetRun();
  else if (a === 'present') setPresent(!app.classList.contains('present')); else if (a === 'demo') resetDemo();
  else if (a === 'newseed') { st.radio.seed = 1 + Math.floor(Math.random() * 99999); resetRun(); syncRadio(); }
  else if (a === 'dashboard') window.Nav?.go('#/interfaces/dashboard');
  else if (a === 'closeinfo') info('');
  else if (a === 'movetowers') setMoveMode(!moveMode); else if (a === 'homespots') resetSpots(); else if (a === 'addtower') setAddMode(!addMode);
  else if (a === 'collapse') setPanelClosed(true);
  const tb = e.target.closest('.sp-tabs [data-tab]'); if (tb) showTab(tb.dataset.tab);
  const hs = e.target.closest('[data-heat-show]')?.dataset.heatShow, hv = e.target.closest('[data-heat-value]')?.dataset.heatValue; if (hs) setHeat({ show: hs }); if (hv) setHeat({ value: hv });
  if (pr) { const p = PRESETS[pr](); st.radio = p.radio; setNet(p.net, p.relayPick); resetRun(); syncRadio(); placeAll(); }
  const mk = e.target.closest('[data-map]')?.dataset.map; if (mk) { window.SiteMaps.choose(mk); return; }
  const nt = e.target.closest('[data-net]')?.dataset.net; if (nt) { setNet(nt); resetRun(); placeAll(); }
  if (sp) st.speed = Number(sp);
  // the Nodes & towers tables: a control button under an open row, or a click on a row (not its switch) opens or closes it
  const db = e.target.closest('[data-dev]');
  if (db) {
    const id = db.dataset.id, { kind, k } = devOf(id), act = db.dataset.dev;
    if (act === 'survivor') { st.house = k; panel.querySelector('[data-set="house"]').value = k; placeAll(); }
    else if (act === 'heat') setHeat(st.heat.show !== 'off' && st.heat.src === k ? { show: 'off' } : { src: k, show: st.heat.show === 'off' ? 'paint' : st.heat.show });
    else if (act === 'go') travel(k);
    else if (act === 'info') { devInfo(id); hotLabel = kind === 'node' ? nodeObjs[k]?.label : spotOf(k)?.label; }
    else if (act === 'remove') removeTower(k);
    else if (act === 'one') { setNet('one', k); resetRun(); placeAll(); }
    else if (act === 'access') setAccess(k, !st.access[k]);
  } else { const tr = e.target.closest('tr[data-row]'); if (tr && !e.target.closest('input')) { const id = tr.dataset.row; devSel = id; devOpen = devOpen === id ? '' : id; } }
  if (e.target.closest('.devt')) syncDevTable();
  syncPanel();
});
// Enter or Space on a focused row opens or closes it, as a click does.
panel.addEventListener('keydown', e => {
  const tr = e.target.closest?.('tr[data-row]'); if (!tr || e.target !== tr || !['Enter', ' '].includes(e.key)) return;
  e.preventDefault(); devSel = tr.dataset.row; devOpen = devOpen === devSel ? '' : devSel; syncDevTable();
});
panel.addEventListener('input', e => {
  const hk = e.target.dataset.heat; // the receiver height traces again: once the slider rests
  if (hk === 'k') setHeat({ k: Number(e.target.value) }); if (hk === 'h') { st.heat.h[heatRx()] = Number(e.target.value); syncHeatPanel(); clearTimeout(heatWait); heatWait = setTimeout(syncHeat, 250); }
  const k = e.target.dataset.radio; if (!k) return;
  const v = Number(e.target.value); if (!Number.isFinite(v)) return;
  st.radio[k] = k === 'seed' ? Math.max(1, Math.round(v)) : v; if (k === 'seed' || k === 'sigma') resetRun(); // the fading draws follow the seed
  syncRadio(); placeAll(k === 'mast'); // a new mast height moves every antenna: the heatmap traces again once the slider rests
});
panel.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.look !== undefined) setLook(t.value);
  if (t.dataset.set) st[t.dataset.set] = t.value; if (t.dataset.set === 'labels') saveLabels(); if (t.dataset.set === 'houses') { MAP.setHouses(t.value); if (mmT) drawBase(); } if (t.dataset.house) st.spot[t.dataset.house] = t.value;
  if (t.dataset.heat) { if (t.dataset.heat === 'src') setHeat({ src: t.value }); if (t.dataset.heat === 'palette') { setHeat({ palette: t.value }); try { localStorage.setItem('kalasag-heat-colours', t.value); } catch { /* storage blocked */ } } return; }
  if (t.dataset.floor) { st.floors[t.dataset.floor] = Number(t.value); fillPlaces(); } // a block's name carries its floor
  if (t.dataset.access) { setAccess(t.dataset.access, t.checked); return; }
  if (t.dataset.tower) { setTower(t.dataset.tower, t.checked); return; }
  if (t.dataset.nodeOn) { setNodeOn(t.dataset.nodeOn, t.checked); return; }
  if (t.dataset.show) st[t.dataset.show] = t.checked;
  if (t.dataset.set === 'relayPick') st.net = 'one';
  if (t.dataset.show === 'follow') followAt = '';
  placeAll();
});
// Space plays or pauses the run on the simulation pages (not while a control has focus).
addEventListener('keydown', e => {
  if (e.key !== ' ' || e.repeat || e.defaultPrevented || !Site.on || !['placement', 'control', 'dataflow'].includes(view) || e.target.closest?.('button, input, select, textarea, a, summary')) return;
  e.preventDefault(); if (st.playing) st.playing = false; else play(); syncPanel();
});
// The weakest hop in use, both ways.
const hopsInUse = () => { const h = new Set(); for (const p of LIVE()) { const path = net.node[p.key].path; for (let i = 0; i < path.length - 1; i++) h.add(path[i] + '|' + path[i + 1]); } return [...h].map(x => x.split('|')); };
const worstLink = () => Math.min(...hopsInUse().map(([a, b]) => both(a, b)));
let liveSaid = '';
function syncPanel() {
  panel.querySelectorAll('[data-speed]').forEach(b => { const on = Number(b.dataset.speed) === st.speed; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const pb = panel.querySelector('[data-act="play"]'); pb.classList.toggle('on', st.playing); pb.setAttribute('aria-pressed', String(st.playing));
  panel.querySelectorAll('[data-set="relayPick"] option').forEach(o => { const s = spotOf(o.value); if (s) o.disabled = !reachable(s); });
  syncDevTable(); syncMoveUi();
  panel.querySelectorAll('[data-net]').forEach(b => { const on = b.dataset.net === st.net && (st.net === 'one' ? st.relayPick === 'auto' : RELAY_SPOTS.every(s => !!st.towers[s.key] === !!DEFAULTS.towers[s.key])); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const worst = worstLink(), routes = [...new Set(LIVE().map(p => net.node[p.key].path.slice(1).join(' → ')))];
  $('#site-relay').textContent = `${st.net === 'one' ? `1 tower at ${relaySpot().name}${st.relayPick === 'auto' ? ' (Auto)' : ''}` : `Network: towers at ${net.towers.join(', ')}`} · routes: ${routes.join('; ')}` +
    (worst < FADE_MARGIN ? ` · ⚠️ weakest hop ${sgn(worst)} dB, under the ${FADE_MARGIN} dB fading margin` : '');
  const last = st.log[st.log.length - 1], next = !st.result && st.queue[0]?.label;
  $('#site-status').textContent = `t = ${f1(st.t)} s · ${st.playing ? 'playing' : st.result === 'done' ? 'done' : st.result === 'failed' ? 'done: an alert did not get through' : st.started ? 'paused' : 'ready'}${last ? ' · ' + last[1] : ''}${next ? ` · next: ${next}` : ''}`;
  panel.querySelector('[data-act="step"]').title = next ? `Step: ${next}` : 'Step: start the run';
  // Screen readers hear each new event once, not the running clock.
  if (last && last[1] !== liveSaid) { liveSaid = last[1]; $('#site-live').textContent = last[1]; }
}
// What was clicked in the scene, in the card at the bottom of the side panel (× or Escape closes it).
function info(html) {
  const c = $('#site-info'); c.hidden = !html; if (!html) hotLabel = null;
  c.innerHTML = html ? `<button type="button" class="sp-x" data-act="closeinfo" aria-label="Close">×</button>${html}` : '';
  if (html && spClosed) setPanelClosed(false);
}
const obList = c => { const dB = obDb(), t = Object.keys(OB_NAMES).filter(k => c[k]).map(k => `${c[k]} ${OB_NAMES[k][c[k] === 1 ? 0 : 1]} × ${dB[k]} dB`); return t.length ? t.join(' + ') : 'nothing'; };
function linkInfo(L) {
  const o = L.ob;
  return `<b>${L.from} → ${L.to}</b>Distance on the map ${f0(L.d)} m · antennas ${f1(L.hT)} m and ${f1(L.hR)} m above the ground · two-ray breakpoint 4·hT·hR/λ ≈ ${f0(L.bp)} m<br>` +
    `Free space to ${f0(Math.min(L.d, L.bp))} m ${f1(L.fs)} dB${L.far ? ` + beyond the breakpoint ${f1(10 * st.radio.nFar)}·log10(${f0(L.d)} / ${f0(L.bp)}) = ${f1(L.far)} dB` : ''}<br>` +
    `The buildings at the ends: ${obList(o.own)} = ${f1(o.ownDb)} dB<br>` +
    `The buildings in between: through their walls ${o.blocked ? 'is not possible (the line runs into the ground)' : `${obList(o.other)} = ${f1(o.through)} dB`}; over the roofs (knife-edge, ${o.diff.n} edge${o.diff.n === 1 ? '' : 's'}) ${f1(o.over)} dB${o.over < Infinity && o.tops < Infinity ? `; over the roofs and treetops ${f1(o.tops)} dB` : ''} → ${o.viaTops ? 'over the roofs and treetops' : o.through === o.over ? 'clear' : o.viaRoofs ? 'over the roofs' : 'through the walls'}, ${f1(o.otherDb)} dB<br>` +
    `Tree canopy on the path ${f1(o.fol)} m → ${o.viaTops ? 'passed over, 0' : f1(o.folDb)} dB (Weissberger)${L.debris ? ` · debris ${L.debris} dB` : ''} · total path loss ${f1(L.pl)} dB<br>` +
    `EIRP ${f1(L.eirp)} dBm (TX ${txOf(L.tx)} dBm − cable ${CABLE[L.tx]} dB + ${GAIN[L.tx]} dBi) · receive antenna ${GAIN[L.rx]} dBi − cable ${CABLE[L.rx]} dB<br>` +
    `Received ≈ ${dbm(L.prx)} dBm · margin ${sgn(L.margin)} dB over ${dbm(L.sens)} dBm (SF${st.radio.sf}; ${FADE_MARGIN} dB wanted for fading) · SNR ≈ ${sgn(L.snr)} dB<br>` +
    `Fading in the run: random normal, σ = ${st.radio.sigma} dB, seed ${st.radio.seed}.<br><i>Illustrative, not a radio survey.</i>`;
}
// Both directions of a link: the reverse one has the other end's TX power.
const pairInfo = (a, b) => `${linkInfo(a)}<br><br>${linkInfo(b)}`;

// Story strip over the scene: where the alert in focus has got to, step by step, with the latest event. "Relay → relay"
// shows only when its route has one.
const HOP_STEP = { pending: '', sent: 'now', ack: 'done', lost: 'lost' };
const furthest = list => { const i = list.map(h => h.state).findLastIndex(x => x !== 'pending'); return i < 0 ? '' : list.every(h => h.state === 'ack') ? 'done' : HOP_STEP[list[i].state]; };
function renderStory() {
  const a = st.alerts[st.focus], anyAwake = ALL.some(p => st.nodes[p.key].awake), quakeRun = st.log.some(([, x]) => x.startsWith('Earthquake'));
  const legs = a ? a.hops.slice(0, -2) : [], hasMid = (a ? a.route : net.node[st.house].path.slice(1, -1)).length > 1;
  const s = [st.quake ? 'now' : quakeRun ? 'done' : st.started ? 'skip' : '', anyAwake ? 'done' : st.quake ? 'now' : '',
    a ? (a.button === 'AUTO' ? 'skip' : 'done') : st.hold ? 'now' : '', ...(a ? [HOP_STEP[legs[0].state], furthest(legs.slice(1, -1)), HOP_STEP[legs[legs.length - 1].state], HOP_STEP[a.hops[iUsb(a)].state], HOP_STEP[a.hops[iHelp(a)].state]] : ['', '', '', '', ''])];
  if (a?.kind === 'SAFE') s[7] = 'skip';
  story.querySelector('li[data-i="4"]').hidden = !hasMid;
  story.querySelectorAll('li').forEach((li, i) => { const c = s[i] || '', txt = (c === 'done' ? '✓ ' : c === 'lost' ? '✕ ' : c === 'now' ? '… ' : '') + STEPS[i]; if (li.className !== c) li.className = c; if (li.textContent !== txt) li.textContent = txt; });
  const last = st.log[st.log.length - 1], hold = st.hold ? ` · holding ${st.hold.button} ${f1(Math.min(3, st.t - st.hold.t0))} / 3 s` : '';
  const head = a ? alertName(a) : 'No alert yet';
  story.querySelector('p').textContent = `t = ${f1(st.t)} s · ${head}${hold}${last ? ' · ' + last[1] : ''}`;
}

// Data flow page: the alert in focus (pick another with the chips), its packet, what the relay heard, and the event log.
const flow = el('div', 'site-page'); flow.id = 'site-flow'; flow.hidden = true; stage.append(flow);
flow.innerHTML = `<h2>Data flow</h2><p class="sub" data-f="sub"></p><div class="chips" data-f="chips"></div><div class="hops" data-f="hops"></div><p class="help-row" data-f="help"></p><div data-f="kind"></div>
 <div class="flow-cols"><div><h3>Packet <small class="sub">(emulated node, not a real device)</small></h3><div data-f="packet"></div><h3>Received at the first relay</h3><div data-f="rx"></div></div><div><h3>Event log</h3><ol data-f="log"></ol></div></div>`;
const fpart = Object.fromEntries([...flow.querySelectorAll('[data-f]')].map(e => [e.dataset.f, e]));
const setHTML = (e, h) => { if (e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } }; // only touch what changed
const BADGE = { pending: '… pending', sent: '→ sent', ack: '✓ ACK', lost: '✕ lost' };
const dl = o => `<dl>${Object.entries(o).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
let logRef = null, logShown = 0;
flow.addEventListener('click', e => { const c = e.target.closest('[data-focus]'); if (c) { st.focus = c.dataset.focus; renderFlow(); } });
// Updated in place, so the event log keeps its scroll and the page does not flicker.
function renderFlow() {
  const a = st.alerts[st.focus], k = a?.k || st.hold?.k || st.house, route = a ? a.route : net.node[k].path.slice(1, -1), h = a?.hops || freshHops(route), n = Object.keys(st.alerts).length;
  const badge = s => `<span class="badge-st ${s}">${BADGE[s]}</span>`;
  const arrow = (i, x) => `<div class="arrow">${badge(h[i].state)}<span>${x}${h[i].note ? ' · ' + h[i].note : ''}</span></div>`;
  setHTML(fpart.sub, `Simulated · sim time ${f1(st.t)} s · route ${[...route, 'console'].join(' → ')} · seed ${st.radio.seed} · ${n} alert${n === 1 ? '' : 's'} in this run. Hop states: … pending · → sent · ✓ ACK · ✕ lost.`);
  setHTML(fpart.chips, Object.values(st.alerts).sort((x, y) => RANK(x) - RANK(y)).map(x => `<button type="button" data-focus="${x.k}" class="${x.k === st.focus ? 'on' : ''}" aria-pressed="${x.k === st.focus}">${alertName(x)}</button>`).join(''));
  // Node → each tower → Console → Laptop, with the state of each hop between them
  fpart.hops.style.setProperty('--hop-cols', `repeat(${route.length + 2}, minmax(70px, auto) minmax(56px, 1fr)) minmax(70px, auto)`);
  setHTML(fpart.hops, `<div class="dev">Node<small>${place(k).name} · ${ledName[st.nodes[k].led]}</small></div>` + route.map((t, i) => `${arrow(i, 'LoRa 915 MHz')}<div class="dev">Relay ${t}<small>${spotOf(t).where}</small></div>`).join('') +
    `${arrow(route.length, 'LoRa 915 MHz')}<div class="dev">Console<small>barangay hall</small></div>${arrow(route.length + 1, 'USB serial')}<div class="dev">Laptop<small>operator</small></div>`);
  setHTML(fpart.help, `${badge(h[h.length - 1].state)} ${h[h.length - 1].name}${h[h.length - 1].note ? ' · ' + h[h.length - 1].note : ''}`);
  setHTML(fpart.kind, a ? `<span class="kind">${KIND_TEXT[a.kind]} · proposed rule, pending the S3-14 firmware</span>` : '');
  setHTML(fpart.packet, a ? dl(a.packet) : `<p class="sub">No alert sent yet. Press Play (Simulation control)${window.Nav?.shown('interfaces') ? ' or hold a button in Interfaces → Survivor UI' : ''}.</p>`);
  setHTML(fpart.rx, a?.rx ? dl(a.rx) : '<p class="sub">Not heard by the first relay yet.</p>');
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
    const y = 66 + i * 36, state = a.kind === 'SAFE' ? 'logged' : a.hops[iHelp(a)].state === 'ack' ? 'team on the way' : a.hops[iHelp(a)].state !== 'pending' ? 'team sent' : a.kind === 'Unverified' ? 'check first' : 'waiting';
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
  if (addClick(e)) return; // "Add a tower": the click places it
  const b = cv.getBoundingClientRect(); mp.set((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(mp, cam); ray.params.Line.threshold = Math.max(3, cam.position.length() * .012);
  // A node, the relay or the laptop wins over a link line passing close by.
  if (e.pointerType === 'touch') heatPtr = [e.clientX, e.clientY];
  const hits = ray.intersectObjects(pickables.filter(o => o.visible), false), hit = (hits.find(h => !h.object.isLine) || hits[0])?.object.userData.pick; if (!hit) return;
  // With the Heatmap tab open and the heatmap on, a click on a marker shows that antenna's signal and its details. Otherwise
  // a click on a node or a tower finds its row in the Nodes & towers table, and a second click opens its controls.
  const [kind, k] = hit.split(':'), heatPick = st.heat.show !== 'off' && tabOf[view] === 'heat';
  if (heatPick && kind !== 'link' && (kind !== 'node' || isOn(k))) setHeat({ src: hit === 'laptop' ? 'console' : k });
  if (hit === 'laptop') { info(`<b>BDRRMC laptop (simulation)</b>The screen lists this run's alerts, most urgent first.` + (window.Nav?.shown('interfaces') ? ` The Interfaces → Dashboard page is a separate demo with its own test data; it does not show this run.<br><button type="button" data-act="dashboard" style="margin-top:6px">Open the Dashboard demo</button>` : '')); return; }
  if (kind === 'link') { const [x, y] = linkObjs[k].ends; info(pairInfo(link(x, y), link(y, x))); hotLabel = linkObjs[k].label; }
  if (kind === 'node' || kind === 'relay') { if (heatPick) { devInfo(hit); hotLabel = kind === 'node' ? nodeObjs[k].label : spotOf(k).label; } else pickDevice(hit); }
});
// A node's or a tower's details in the card at the bottom of the side panel: where it is, its route and its links both ways.
function devInfo(id) {
  const { kind, k } = devOf(id);
  if (kind === 'relay') {
    const s = spotOf(k), up = net.up[k]?.path, served = LIVE().filter(p => net.node[p.key]?.tower === k).map(p => p.name), where = `Antenna tip ≈ ${f1(towerH(s))} m above the street${s.y ? ` (mast on a ${f1(s.y)} m roof)` : ''}${MAP.terrain ? `; the ground there is ${sgn(s.g)} m against the hall's corner` : ''}.`;
    if (!net.towers.includes(k)) { info(`<b>Relay spot ${s.name}</b>${devWhy(id)} ${where}`); return; }
    info(`<b>Relay tower at ${s.name}</b>${where} Every link counts what its straight line crosses on the map.<br>` +
      `Route to the console: ${up ? up.join(' → ') : 'none above 0 dB'}${served.length ? ` · first tower for ${served.join(', ')}` : ''}${up ? `<br>${pairInfo(link(k, up[1]), link(up[1], k))}` : ''}`); return;
  }
  const n = st.nodes[k], pl = place(k), r = net.node[k];
  info(`<b>${pl.name} node</b>${pl.house ? nodeSpot(k).name : 'Stairwell landing wall'} · ${MOUNT_H} m above the floor<br>` +
    (!r ? devWhy(id) : `${n.awake ? `Awake · felt ≈ ${n.felt.toFixed(3)} g` : 'Asleep'} · LED ${ledName[n.led]}<br>First tower: relay ${r.tower}, route ${r.path.slice(1).join(' → ')}<br>${pairInfo(link(k, r.tower), link(r.tower, k))}`));
}

/* ---------- see-through map ----------
   View tab, Map: Solid (the default) or See-through. See-through turns the ground into a grid of lines that follow its heights
   (every GRID_M metres, inside Barangay 175's boundary), with the ground itself, the streets, the buildings (node houses and
   the hall included) and the trees as faint glass, so the nodes, towers, links and the heatmap show through everything. The
   radio is unchanged. The choice is remembered in this browser. */
function makeGrid() {
  const B = MAP.bounds, segs = [], lift = .4, step = 5, line = pts => { const parts = MAP.boundary && MAP.inside ? window.MapKit.clipLine(pts, MAP.boundary, MAP.inside) : [pts]; for (const P of parts) for (let i = 1; i < P.length; i++) segs.push(P[i - 1][0], gy(...P[i - 1]) + lift, P[i - 1][1], P[i][0], gy(...P[i]) + lift, P[i][1]); };
  for (let x = Math.ceil(B.x0 / GRID_M) * GRID_M; x <= B.x1; x += GRID_M) { const pts = []; for (let z = B.z0; z <= B.z1; z += step) pts.push([x, z]); line(pts); }
  for (let z = Math.ceil(B.z0 / GRID_M) * GRID_M; z <= B.z1; z += GRID_M) { const pts = []; for (let x = B.x0; x <= B.x1; x += step) pts.push([x, z]); line(pts); }
  if (MAP.boundary) MAP.boundary.forEach(([ax, az], i, P) => { const [bx, bz] = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step)); for (let k = 0; k < n; k++) { const x0 = ax + (bx - ax) * k / n, z0 = az + (bz - az) * k / n, x1 = ax + (bx - ax) * (k + 1) / n, z1 = az + (bz - az) * (k + 1) / n; segs.push(x0, gy(x0, z0) + lift, z0, x1, gy(x1, z1) + lift, z1); } });
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(Float32Array.from(segs, v => v * U), 3));
  const g = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0x7fd3ff, transparent: true, opacity: .55, depthWrite: false })); g.frustumCulled = false; g.renderOrder = 3; world.add(g); return g;
}
function setLook(m) {
  look = m === 'grid' ? 'grid' : 'solid'; try { localStorage.setItem('kalasag-site-look', look); } catch { /* storage blocked */ }
  if (!built) return; const glass = look === 'grid';
  for (const root of [mapGroup, hallGroup, ...world.children.filter(g => g.userData.house || g.userData.block)]) root?.traverse(o => {
    if (!o.isMesh || !o.material) return;
    // the ground and its side a little stronger than the streets; buildings and trees faintest
    const to = o.isInstancedMesh ? .12 : o.renderOrder === 2 ? .22 : o.renderOrder === 1 ? .3 : .15;
    for (const mt of [].concat(o.material)) {
      if (!lookOrig.has(mt)) lookOrig.set(mt, { t: mt.transparent, o: mt.opacity, d: mt.depthWrite });
      const w = lookOrig.get(mt); mt.transparent = glass || w.t; mt.opacity = glass ? Math.min(w.o, to) : w.o; mt.depthWrite = glass ? false : w.d; mt.needsUpdate = true;
    }
  });
  if (glass && !gridLines) gridLines = makeGrid();
  if (gridLines) gridLines.visible = glass;
  const sel = panel.querySelector('[data-look]'); if (sel && sel.value !== look) sel.value = look;
}

/* ---------- moving the towers ----------
   With "Move towers" on (Nodes & towers tab), drag a tower's badge, its mast or its spot ring across the map. A press starts
   a move once the pointer has gone START_PX pixels (a press that stays put is a plain click). The tower is carried at the
   height it stood at; the point grabbed stays under the pointer (the drag runs on the horizontal plane through that point,
   with the grab offset kept), so the tower never jumps. When let go it lands on what its foot is seen over: a building's
   roof (as the map's roof spots do), elsewhere the ground. The routes, the link colours and margins, the tables and the heatmap are worked out again
   MOVE_DELAY ms after the drop, so a drag never waits on the radio. Within SNAP m of its first spot a tower goes back onto
   that spot exactly. "Put towers back" returns every tower to its map spot. The moves last until the page reloads (or
   Reset demo). */
const MOVE_DELAY = 350, SNAP = 2.5, START_PX = 5;
const HOME = Object.fromEntries(RELAY_SPOTS.map(s => [s.key, { at: [...s.at], g: s.g, y: s.y, b: s.b, name: s.name, where: s.where }]));
let moveMode = false, moving = null, moveWait = 0, moveNote = '';
const isMoved = s => s.at[0] !== HOME[s.key].at[0] || s.at[1] !== HOME[s.key].at[1];
// The tallest building whose (turned) outline holds the point, or null. The buildings are filed once in 25 m cells by their
// boxes, so a lookup reads a few of them (the map has over 11,000).
const BCELL = 25; let bGrid = null;
const boxOf = b => { if (b.x0 !== undefined) return [b.x0, b.x1, b.z0, b.z1]; const r = Math.hypot(b.w, b.d) / 2; return [b.x - r, b.x + r, b.z - r, b.z + r]; };
function buildingAt(x, z) {
  if (!bGrid) { bGrid = new Map(); for (const b of MAP.buildings) { const [x0, x1, z0, z1] = boxOf(b); for (let i = Math.floor(x0 / BCELL); i <= Math.floor(x1 / BCELL); i++) for (let j = Math.floor(z0 / BCELL); j <= Math.floor(z1 / BCELL); j++) { const k = i * 65536 + j, l = bGrid.get(k); if (l) l.push(b); else bGrid.set(k, [b]); } } }
  let best = null;
  for (const b of bGrid.get(Math.floor(x / BCELL) * 65536 + Math.floor(z / BCELL)) || []) {
    const [u, v] = turned(-(b.rot || 0), x - b.x, z - b.z);
    if (Math.abs(u) <= b.w / 2 && Math.abs(v) <= b.d / 2 && (!best || b.H > best.H)) best = b;
  }
  return best;
}
// Puts spot s at [x, z] (metres): on the roof of the building there, else on the ground.
function setSpotAt(s, x, z) {
  const h = HOME[s.key];
  if (Math.hypot(x - h.at[0], z - h.at[1]) <= SNAP) { Object.assign(s, { ...h, at: [...h.at] }); return; }
  const b = buildingAt(x, z); s.at = [x, z]; s.b = b; s.g = b ? (b.base ?? gy(x, z)) : gy(x, z); s.y = b ? b.H : 0;
  s.where = `moved, ${spotText(s)}`; s.name = `${s.key} · ${s.where}`;
}
// Moves a tower's model, badge, ring, rubble, label and the person beside it, and the ends of its link lines (their colours
// and labels wait for the next placeAll).
function drawSpot(s) {
  const o = relayObjs[s.key]; if (!o) return; const h = HOME[s.key], top = s.g + s.y;
  o.position.copy(V3(s.at[0], top + (s.y ? .35 : 0), s.at[1]));
  o.userData.mark.position.copy(V3(s.at[0], top + 5, s.at[1])); o.userData.mark.userData.y0 = undefined;
  o.userData.person.position.copy(o.position).add(V3(1.1, 0, .9));
  spotRings[s.key].position.copy(V3(s.at[0], top + (s.y ? .45 : .03), s.at[1]));
  rubble[s.key].position.copy(V3(s.at[0] - h.at[0], top - (h.g + h.y), s.at[1] - h.at[1]));
  s.label.pos.copy(V3(s.at[0], top + .4, s.at[1] + 2.1));
  for (const L of Object.values(linkObjs)) {
    if (!L.used || !L.ends?.includes(s.key)) continue; const a = endTip(L.ends[0]), b = endTip(L.ends[1]);
    L.pts = L.label.ends = [a, b]; L.up = null; L.line.geometry.setFromPoints([a, b]); L.line.geometry.computeBoundingSphere(); L.label.pos.copy(a).add(b).multiplyScalar(.5);
  }
}
const spotText = s => s.y ? `on a ${f1(s.y)} m roof` : 'on the ground';
// Routes, links, tables and heatmap again, once the towers have stood still for MOVE_DELAY ms.
function settleMoves(k) {
  clearTimeout(moveWait);
  moveWait = setTimeout(() => { moveWait = 0; placeAll(); syncMoveUi(); if (k) { devInfo('relay:' + k); hotLabel = spotOf(k).label; } }, MOVE_DELAY);
}
// The tower under a screen point (its badge, its mast or its spot ring) and the height in metres of the point hit on it, or null.
function towerUnder(cx, cy) {
  const b = cv.getBoundingClientRect(); mp.set((cx - b.left) / b.width * 2 - 1, -((cy - b.top) / b.height) * 2 + 1); ray.setFromCamera(mp, cam);
  const objs = RELAY_SPOTS.flatMap(s => [relayObjs[s.key].userData.mark, relayObjs[s.key], spotRings[s.key]].filter(o => o.visible));
  for (const h of ray.intersectObjects(objs, true)) for (let o = h.object; o; o = o.parent) { const s = RELAY_SPOTS.find(q => relayObjs[q.key] === o || relayObjs[q.key].userData.mark === o || spotRings[q.key] === o); if (s) return { s, y: h.point.y / U }; }
  return null;
}
// Where the pointer ray at a screen point meets the horizontal plane y metres up, as [x, z] in metres (null if it never does).
function onPlane(cx, cy, y) {
  const b = cv.getBoundingClientRect(); gNdc.set((cx - b.left) / b.width * 2 - 1, -((cy - b.top) / b.height) * 2 + 1);
  cam.updateMatrixWorld(); gRay.setFromCamera(gNdc, cam); const { origin: o, direction: d } = gRay.ray;
  if (Math.abs(d.y) < 1e-6) return null; const t = (y * U - o.y) / d.y; return t > 0 ? [(o.x + d.x * t) / U, (o.z + d.z * t) / U] : null;
}
const moveText = (k, where) => `<b>Moving tower ${k}</b>Let go to drop it (${where}); the signal is worked out again ${MOVE_DELAY / 1000} s after the drop.`;
cv.addEventListener('pointerdown', e => {
  if (!Site.on || !moveMode || e.button !== 0 || moving) return;
  const u = towerUnder(e.clientX, e.clientY); if (!u) return;
  // The drag runs on the horizontal plane through the point grabbed (badge, mast or ring), so that point stays under the pointer.
  const s = u.s, y0 = u.y, hit = onPlane(e.clientX, e.clientY, y0); if (!hit) return;
  moving = { s, id: e.pointerId, from: [e.clientX, e.clientY], y0, off: [s.at[0] - hit[0], s.at[1] - hit[1]], live: false, where: '' }; cv.style.cursor = 'grabbing'; trip = null;
});
// index.html hands every pointer move here first (Site.towerDrag): true while a tower is held.
function towerDrag(p, e) {
  if (!moving) return false;
  if (e.pointerId !== moving.id) return true; // a second finger while a tower is held neither pans nor zooms the map
  const m = moving, s = m.s;
  if (!m.live) { if (Math.hypot(p.x - m.from[0], p.y - m.from[1]) < START_PX) return true; m.live = true; } // not a drag yet
  const hit = onPlane(p.x, p.y, m.y0); if (!hit) return true;
  const B = MAP.bounds, to = [clamp(hit[0] + m.off[0], B.x0, B.x1), clamp(hit[1] + m.off[1], B.z0, B.z1)]; if (!onMap(...to)) return true; // stops at the barangay's edge
  s.at = to; // carried at its height
  drawSpot(s); mmAt = 0;
  const where = landText(s); if (where !== m.where) { m.where = where; info(moveText(s.key, where)); }
  return true;
}
// Where a carried tower lands if let go now, [x, z] in metres: on the roof or the ground first met along the line of sight
// from the camera through its foot, i.e. what the foot is seen over (straight down would put it a roof's height × the tilt
// behind or in front). Roofs count as floors here (the tallest building at each point, as setSpotAt picks); the raised heat
// surface does not. The walk steps at most half a metre once the line is low enough to meet a roof. Near its first spot it
// goes back there; if the line meets nothing on the map, it lands straight down.
const topAt = (x, z) => { if (!onMap(x, z)) return -1e9; const b = buildingAt(x, z); return b ? (b.base ?? gy(x, z)) + b.H : gy(x, z); }; // nothing to land on off the map's shape
let tallest = -1;
function landAt(s) {
  const h = HOME[s.key]; if (Math.hypot(s.at[0] - h.at[0], s.at[1] - h.at[1]) <= SNAP) return [...h.at];
  if (tallest < 0) tallest = MAP.buildings.reduce((m, b) => Math.max(m, b.H), 0) + 1;
  const c = cam.position, o = [c.x / U, c.y / U, c.z / U], f = [s.at[0], s.g + s.y, s.at[1]], L = Math.hypot(f[0] - o[0], f[1] - o[1], f[2] - o[2]);
  const d = f.map((v, i) => (v - o[i]) / L), B = MAP.bounds, P = t => [o[0] + d[0] * t, o[2] + d[2] * t], above = t => { const [x, z] = P(t); return o[1] + d[1] * t - topAt(x, z); };
  let t = 0; if (above(0) <= 0) return [...s.at];
  for (let i = 0; i < 20000 && t < L * 3 + 50; i++) {
    const [x, z] = P(t), hg = o[1] + d[1] * t - gy(x, z), t1 = t + Math.max(.5, (hg - tallest) * .45);
    if (above(t1) <= 0) { let a = t, b = t1; for (let k = 0; k < 20; k++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; } const [lx, lz] = P(b); return lx > B.x0 && lx < B.x1 && lz > B.z0 && lz < B.z1 ? [lx, lz] : [...s.at]; }
    t = t1;
  }
  return [...s.at];
}
const landText = s => { const [x, z] = landAt(s), h = HOME[s.key]; if (Math.hypot(x - h.at[0], z - h.at[1]) <= SNAP) return 'back on its spot'; const b = buildingAt(x, z); return b ? `onto a ${f1(b.H)} m roof` : 'onto the ground'; };
// Let go (or the pointer was lost): a tower that was dragged lands; a press that never became a drag changes nothing.
const endMove = e => {
  if (!moving || (e && e.pointerId !== moving.id)) return; const m = moving; moving = null; cv.style.cursor = moveMode ? 'grab' : '';
  if (!m.live) return;
  const s = m.s; setSpotAt(s, ...landAt(s)); drawSpot(s); mmAt = 0; info(`<b>Tower ${s.key} moved</b>${s.where}. The signal is worked out again in ${MOVE_DELAY / 1000} s.`); settleMoves(s.key);
};
// lostpointercapture too: if the capture goes without a pointerup, the tower is let go rather than left stuck to the pointer.
cv.addEventListener('pointerup', endMove); cv.addEventListener('pointercancel', endMove); cv.addEventListener('lostpointercapture', endMove);
// In move mode the cursor is a grab hand over a tower and the plain arrow elsewhere (the canvas's own CSS shows a grab hand
// everywhere, so over and off a tower would look the same); looked up at most every 80 ms.
let hoverAt = 0;
cv.addEventListener('pointermove', e => { if (!moveMode || moving || e.buttons || !Site.on || e.timeStamp - hoverAt < 80) return; hoverAt = e.timeStamp; cv.style.cursor = towerUnder(e.clientX, e.clientY) ? 'grab' : 'default'; });
function setMoveMode(on) { moveMode = on; if (on && addMode) addMode = false; if (!on && moving) endMove(); cv.style.cursor = on ? 'default' : ''; syncMoveUi(); syncHeat(); }
function homeSpots() { for (const s of RELAY_SPOTS) { Object.assign(s, { ...HOME[s.key], at: [...HOME[s.key].at] }); drawSpot(s); } clearTimeout(moveWait); moveWait = 0; }
function resetSpots() { homeSpots(); placeAll(); syncMoveUi(); }
function syncMoveUi() {
  const b = panel.querySelector('[data-act="movetowers"]'); if (!b) return; b.classList.toggle('on', moveMode); b.setAttribute('aria-pressed', String(moveMode));
  const ab = panel.querySelector('[data-act="addtower"]'); ab.classList.toggle('on', addMode); ab.setAttribute('aria-pressed', String(addMode)); ab.disabled = !addMode && ADDED.length >= MAX_ADDED; syncScore();
  // The tower table's row and the two tower lists (As built, Heatmap's "One relay tower") say where each tower stands now.
  const txt = (e, t) => { if (e && e.textContent !== t) e.textContent = t; };
  for (const s of RELAY_SPOTS) {
    txt(panel.querySelector(`tr[data-row="relay:${s.key}"] th small`), s.where);
    txt(panel.querySelector(`[data-set="relayPick"] option[value="${s.key}"]`), s.name);
    txt(panel.querySelector(`[data-heat="src"] optgroup[label="One relay tower"] option[value="${s.key}"]`), `${s.key} · ${s.where}`);
  }
  const moved = RELAY_SPOTS.filter(isMoved), n = panel.querySelector('#site-move');
  panel.querySelector('[data-act="homespots"]').disabled = !moved.length;
  const fresh = ADDED.map(spotOf), moved2 = moved.filter(q => !q.added);
  n.textContent = (moveMode ? 'Drag a tower (its badge, mast or ring) on the map. ' : '') + (moved2.length ? `Moved: ${moved2.map(s => `${s.key} (${spotText(s)}, ${f0(Math.hypot(s.at[0] - HOME[s.key].at[0], s.at[1] - HOME[s.key].at[1]))} m from its spot)`).join(', ')}. ` : moveMode || fresh.length ? '' : 'Every tower is on its map spot. ') + (fresh.length ? `New: ${fresh.map(s => `${s.key} (${spotText(s)})`).join(', ')}; Remove in a new tower's row takes it away.` : '');
}

/* ---------- adding and removing towers ----------
   "Add a tower" (Nodes & towers tab), then a click on the map puts a new tower there: on the roof that the click is seen over,
   else on the ground, as a moved tower lands. New towers are named T1, T2, … (up to MAX_ADDED), join the network at once and
   can be moved like the others. "Remove" in a new tower's row takes it away again (a tower of the map keeps its spot: its
   switch turns it off). One tower always stays on. Added towers last until the page reloads (or Reset demo). */
const MAX_ADDED = 8, ADDED = [];
let addMode = false;
// The spot of the map that a screen point is seen over, roofs included: [x, z] in metres, or null off the map.
function seenAt(cx, cy) {
  const g = spotUnder(cx, cy); if (!g) return null;
  if (tallest < 0) tallest = MAP.buildings.reduce((m, b) => Math.max(m, b.H), 0) + 1;
  const c = cam.position, o = [c.x / U, c.y / U, c.z / U], f = [g[0], gy(...g), g[1]], L = Math.hypot(f[0] - o[0], f[1] - o[1], f[2] - o[2]);
  const d = f.map((v, i) => (v - o[i]) / L), P = t => [o[0] + d[0] * t, o[2] + d[2] * t], above = t => { const [x, z] = P(t); return o[1] + d[1] * t - topAt(x, z); };
  let t = 0; if (above(0) <= 0) return g;
  while (t < L) {
    const [x, z] = P(t), t1 = Math.min(L, t + Math.max(.5, (o[1] + d[1] * t - gy(x, z) - tallest) * .45));
    if (above(t1) <= 0) { let a = t, b = t1; for (let k = 0; k < 20; k++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; } return P(b); }
    t = t1;
  }
  return g;
}
const freeKey = () => { for (let i = 1; ; i++) { const k = 'T' + i; if (!spotOf(k) && !place(k) && k !== 'console') return k; } };
function addTower(x, z) {
  if (!built || !onMap(x, z)) return null;
  if (ADDED.length >= MAX_ADDED) { info(`<b>${MAX_ADDED} new towers at most</b>Remove one first.`); return null; }
  const k = freeKey(), b = buildingAt(x, z), s = { key: k, added: true, at: [x, z], b, g: b ? (b.base ?? gy(x, z)) : gy(x, z), y: b ? b.H : 0 };
  s.where = `new, ${spotText(s)}`; s.name = `${k} · ${s.where}`;
  HOME[k] = { at: [x, z], g: s.g, y: s.y, b, name: s.name, where: s.where };
  RELAY_SPOTS.push(s); ADDED.push(k); st.access[k] = true; VIEWS.push([k, k]);
  if (st.net === 'one') { const cur = relaySpot()?.key; st.towers = Object.fromEntries(RELAY_SPOTS.map(q => [q.key, q.key === cur])); }
  st.net = 'network'; st.towers[k] = true;
  spotMarks(s); spotTower(s); linkObj(k);
  panel.querySelector('#tower-table tbody').insertAdjacentHTML('beforeend', towerRow(s));
  panel.querySelector('[data-set="relayPick"]').insertAdjacentHTML('beforeend', opt(k, s.name, ''));
  panel.querySelector('[data-heat="src"] optgroup[label="One relay tower"]').insertAdjacentHTML('beforeend', opt(k, `${k} · ${s.where}`, ''));
  if (st.started) resetRun();
  placeAll(); syncMoveUi(); mmAt = 0; return k;
}
function removeTower(k) {
  const s = spotOf(k); if (!s?.added) return;
  const others = RELAY_SPOTS.filter(q => q.key !== k && reachable(q) && (st.net === 'one' ? q === relaySpot() : st.towers[q.key]));
  if (!others.length) { info(`<b>One tower stays on</b>Tower ${k} is the last one standing; switch another on first.`); return; }
  dropTower(k); if (st.relayPick === k) st.relayPick = 'auto'; if (st.heat.src === k) st.heat.src = 'towers';
  if (st.started) resetRun();
  placeAll(); syncHeatPanel(); syncMoveUi(); mmAt = 0; info(`<b>Tower ${k} removed</b>`);
}
// Takes a new tower off the scene, the lists and the panel (Remove, and Reset demo for all of them).
function dropTower(k) {
  const s = spotOf(k), o = relayObjs[k]; if (!s) return; if (moving?.s === s) moving = null;
  world.remove(o, o.userData.mark, o.userData.person, spotRings[k], rubble[k], linkObjs[k].line);
  for (const x of [o.userData.mark, linkObjs[k].line]) { const i = pickables.indexOf(x); if (i >= 0) pickables.splice(i, 1); }
  for (const l of [s.label, linkObjs[k].label]) { l.on = false; l.text = ''; l.e.remove(); }
  delete relayObjs[k]; delete spotRings[k]; delete rubble[k]; delete linkObjs[k]; delete HOME[k]; delete st.towers[k]; delete st.access[k];
  RELAY_SPOTS.splice(RELAY_SPOTS.indexOf(s), 1); ADDED.splice(ADDED.indexOf(k), 1); VIEWS.splice(VIEWS.findIndex(v => v[0] === k), 1);
  panel.querySelectorAll(`tr[data-row="relay:${k}"], tr[data-ctl="relay:${k}"], [data-set="relayPick"] option[value="${k}"], [data-heat="src"] option[value="${k}"]`).forEach(e => e.remove());
  if (hotLabel === s.label) hotLabel = null; if (devSel === 'relay:' + k) devSel = ''; if (devOpen === 'relay:' + k) devOpen = '';
}
const removeAdded = () => [...ADDED].forEach(dropTower);
function setAddMode(on) {
  addMode = on && ADDED.length < MAX_ADDED; if (addMode && moveMode) setMoveMode(false);
  cv.style.cursor = addMode ? 'crosshair' : moveMode ? 'default' : '';
  if (addMode) info('<b>Add a tower</b>Click the map where it should stand: on a roof or on the ground. Esc cancels.');
  syncMoveUi();
}
// The scene's click handler hands a click here first while "Add a tower" is on.
function addClick(e) {
  if (!addMode) return false; const at = seenAt(e.clientX, e.clientY); if (!at) return true;
  setAddMode(false); const k = addTower(...at); if (k) { info(`<b>Tower ${k} added</b>${spotOf(k).where}. Drag it with Move towers; Remove in its row takes it away.`); settleMoves(k); }
  return true;
}
addEventListener('keydown', e => { if (e.key === 'Escape' && addMode) { setAddMode(false); info(''); } });

/* ---------- homes covered, while the towers change ----------
   With Move towers on, or any tower moved or added, the towers' signal is traced in the background (heat.js, Show "count":
   no picture) even with the heatmap off, and the panel shows the homes the towers cover with the fading margin, against the
   same count with every tower on its map spot. It counts again after each drop or new tower; while it counts, the last
   number stays, marked out of date. With the heatmap on and "Signal from" not All towers, the count waits for All towers. */
const scoring = () => moveMode || addMode || ADDED.length > 0 || RELAY_SPOTS.some(isMoved);
const scoreBase = {}; // the count with every tower on its map spot, per radio setting, receiver height and towers switched on
const baseKey = () => JSON.stringify([{ ...st.radio, seed: 0, sigma: 0 }, st.heat.h.node, st.houses, net.towers.filter(k => !spotOf(k)?.added)]);
function scoreText() {
  if (!heat) return '';
  if (st.heat.show !== 'off' && st.heat.src !== 'towers') return 'Homes covered: set the heatmap\'s "Signal from" to All towers to count it.';
  if (st.heat.show === 'off' && !scoring()) return 'Homes covered by the towers: counted while you move or add towers (also in the Heatmap tab).';
  const c = heat.coverage; if (!c || !c.done) return 'Homes covered by the towers: counting…';
  const good = c.counts[0], whole = c.done >= c.of, old = heat.stale, home = !ADDED.length && !RELAY_SPOTS.some(isMoved);
  if (whole && !old && home) scoreBase[baseKey()] = good;
  const base = scoreBase[baseKey()], delta = whole && !old && !home && base !== undefined ? ` · ${good - base >= 0 ? '+' : '−'}${Math.abs(good - base).toLocaleString('en')} against the map spots` : '';
  return `Homes covered by the towers (≥ ${FADE_MARGIN} dB both ways): ${good.toLocaleString('en')} of ${c.done.toLocaleString('en')} (${f0(100 * good / c.done)} %)${whole ? '' : ', counted so far'}${delta}${old ? ' · out of date, counting again…' : ''}.`;
}
function syncScore() { const e = panel.querySelector('#site-score'); if (e) { const t = scoreText(); if (e.textContent !== t) e.textContent = t; } }

/* ---------- moving around the map ----------
   Orbit on the site works like a web map: drag moves across the ground (the point under the pointer stays under it);
   right-drag, Ctrl-drag or Shift-drag turns and tilts (never below the horizon); the wheel or a pinch zooms toward the
   pointer; two fingers also move and twist. Arrow keys or W A S D move, Q / E turn, + / − zoom. index.html hands the
   pointer and the wheel over through Site.drag and Site.wheel; free cam is unchanged. A long trip (Go to, the map card,
   Follow the alert) rises out of the streets first, travels, then comes down. */
const gRay = new T.Raycaster(), gNdc = new T.Vector2(), gPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
const R_MIN = .6 * U, rMax = () => 1.5 * Math.max(MAP.bounds.x1 - MAP.bounds.x0, MAP.bounds.z1 - MAP.bounds.z0) * U;
let trip = null, looseLook = false;
const floorAt = (X, Z) => gy(X / U, Z / U) * U; // the ground's height, in scene units
// On the map's drawn ground: Barangay 175 inside its boundary only (metres); the illustrative map everywhere.
const onMap = (x, z) => !MAP.inside || MAP.inside(x, z);
// The spot of the map under a screen point: along the ray until it meets the ground (or the raised heat surface).
function spotUnder(cx, cy) {
  const b = cv.getBoundingClientRect(); gNdc.set((cx - b.left) / b.width * 2 - 1, -((cy - b.top) / b.height) * 2 + 1);
  cam.updateMatrixWorld(); gRay.setFromCamera(gNdc, cam); const { origin: o, direction: d } = gRay.ray, B = MAP.bounds;
  // Barangay 175 draws no ground outside its boundary: there the ray meets nothing (it only steps on), so a click off the
  // barangay's shape finds no spot.
  const above = t => { const x = o.x + d.x * t, z = o.z + d.z * t, v = o.y + d.y * t - floorAt(x, z) - (heat ? heat.riseAt(x / U, z / U) * U : 0); return onMap(x / U, z / U) ? v : Math.abs(v) + .1; };
  let t = 0, far = rMax() * 3, h = above(0); if (h < 0) return null;
  for (let i = 0; i < 400 && t < far; i++) {
    const t1 = t + Math.max(U, h * .45); h = above(t1);
    if (h <= 0) { let a = t, c = t1; for (let k = 0; k < 14; k++) { const m = (a + c) / 2; if (above(m) > 0) a = m; else c = m; } const x = (o.x + d.x * c) / U, z = (o.z + d.z * c) / U; return x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1 && onMap(x, z) ? [x, z] : null; }
    t = t1;
  }
  return null;
}
// Under the pointer: the signal there, traced exactly (heat.probe).
let heatPtr = null, heatFor = '', heatAt = 0;
cv.addEventListener('pointermove', e => { heatPtr = e.buttons ? null : [e.clientX, e.clientY]; }); cv.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') heatPtr = null; }); cv.addEventListener('pointerdown', () => { heatPtr = null; });
function readHeat(now) {
  if (!heat || st.heat.show === 'off' || !heatPtr || pageOpen()) { if (!heatRead.hidden) heatRead.hidden = true; heatFor = ''; return; }
  if (now - heatAt < 110) return; heatAt = now;
  const key = [...heatPtr, cam.position.x, cam.position.y, cam.position.z].map(Math.round).join() + JSON.stringify([st.heat, st.radio]); if (key === heatFor) return; heatFor = key;
  const s = spotUnder(...heatPtr), p = s && heat.probe(...s); if (!p) { heatRead.hidden = true; return; }
  const H = st.heat, v = H.value === 'signal' ? p.dbm : p.margin, [lo, hi] = heat.DOMAIN[H.value], c = heat.colourAt((v - lo) / (hi - lo)), o = p.ob;
  setHTML(heatRead, `<b>${dbm(p.dbm)} dBm · margin ${sgn(p.margin)} dB both ways</b>from ${p.name} · ${f0(p.d)} m<br>${o.ownDb || o.otherDb || o.folDb ? obShort(o) : 'nothing in the way'}`);
  heatRead.style.borderLeftColor = c; heatRead.hidden = false;
  const sr = stage.getBoundingClientRect(), x = heatPtr[0] - sr.left, y = heatPtr[1] - sr.top, w = heatRead.offsetWidth, h = heatRead.offsetHeight;
  heatRead.style.transform = `translate(${Math.round(x + 18 + w > sr.width ? x - w - 14 : x + 18)}px,${Math.round(clamp(y + 14, 4, sr.height - h - 4))}px)`;
}
function groundAt(cx, cy) { // the point on the ground (at the look-at height) under a screen point
  const b = cv.getBoundingClientRect(); gNdc.set((cx - b.left) / b.width * 2 - 1, -((cy - b.top) / b.height) * 2 + 1);
  cam.updateMatrixWorld(); gRay.setFromCamera(gNdc, cam); gPlane.constant = free ? -floorAt(cam.position.x, cam.position.z) : -cameraTarget.y;
  const p = gRay.ray.intersectPlane(gPlane, new T.Vector3());
  return p && p.distanceTo(cam.position) < rMax() * 2 ? p : null;
}
// Moves the look-at point, kept over the map and at its height above the ground; both: the camera follows at once (a drag),
// else it glides (a zoom).
function moveLook(dx, dz, both = true) {
  const B = MAP.bounds, m = 80, x = clamp(vpLook.x + dx, (B.x0 - m) * U, (B.x1 + m) * U), z = clamp(vpLook.z + dz, (B.z0 - m) * U, (B.z1 + m) * U);
  const dy = floorAt(x, z) - floorAt(vpLook.x, vpLook.z);
  if (both) { cameraTarget.x += x - vpLook.x; cameraTarget.y += dy; cameraTarget.z += z - vpLook.z; }
  vpLook.x = x; vpLook.y += dy; vpLook.z = z; looseLook = true;
}
function panScreen(x0, y0, x1, y1) { const a = groundAt(x0, y0), b = groundAt(x1, y1); if (!a || !b) return; const d = a.sub(b), lim = Math.max(r, 30 * U); if (d.length() > lim) d.setLength(lim); moveLook(d.x, d.z); }
// Zoom about the point under the pointer: the look-at point moves toward it by the share the distance shrinks.
function zoomAt(cx, cy, f) {
  const r0 = rT, r1 = clamp(rT * f, R_MIN, rMax()); if (r1 === r0) return; rT = r1;
  const g = groundAt(cx, cy); if (g) { const k = 1 - r1 / r0; moveLook((g.x - vpLook.x) * k, (g.z - vpLook.z) * k, false); }
}
const turn = (dx, dy) => { thT -= dx * .006; phT = clamp(phT - dy * .006, .06, phMax()); };
function drag(p, dx, dy, e, pts) {
  if (free || !Site.on) return false; trip = null;
  if (pts.size === 1) { if (p.pan || e.ctrlKey || e.shiftKey || (e.buttons & 2)) turn(dx, dy); else panScreen(p.x - dx, p.y - dy, p.x, p.y); }
  else if (pts.size === 2) {
    const o = [...pts.values()].find(q => q !== p); if (!o) return true;
    const x0 = p.x - dx, y0 = p.y - dy, d0 = Math.hypot(x0 - o.x, y0 - o.y), d1 = Math.hypot(p.x - o.x, p.y - o.y);
    if (d0 > 2 && d1 > 2) { zoomAt((p.x + o.x) / 2, (p.y + o.y) / 2, d0 / d1); thT += Math.atan2(p.y - o.y, p.x - o.x) - Math.atan2(y0 - o.y, x0 - o.x); }
    panScreen((x0 + o.x) / 2, (y0 + o.y) / 2, (p.x + o.x) / 2, (p.y + o.y) / 2);
  }
  return true;
}
function wheel(e) { if (free || !Site.on) return false; trip = null; zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY, -150, 150) * (e.ctrlKey ? .01 : .0015))); return true; }
// Keys move the map in Orbit (free cam has its own keys in index.html).
const NAV_KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', 'q', 'e', '+', '=', '-', '_'], navKeys = new Set();
addEventListener('keydown', e => {
  if (!Site.on || free || typing(e) || pageOpen() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('#site-panel, #goto-pop, #site-goto, #site-map-card, button, select, input, textarea, a')) return;
  const k = e.key.toLowerCase(); if (NAV_KEYS.includes(k)) { navKeys.add(k); e.preventDefault(); }
});
addEventListener('keyup', e => navKeys.delete(e.key.toLowerCase())); addEventListener('blur', () => navKeys.clear());
function keyMove(dt) {
  if (!navKeys.size || free) return; trip = null;
  const K = navKeys, has = (...k) => k.some(x => K.has(x)), sp = Math.max(r, 8 * U) * 1.1 * dt, fx = -Math.sin(th), fz = -Math.cos(th);
  const f = (has('arrowup', 'w') ? 1 : 0) - (has('arrowdown', 's') ? 1 : 0), s = (has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0);
  if (f || s) moveLook((fx * f - fz * s) * sp, (fz * f + fx * s) * sp);
  if (has('q')) thT += dt * 1.2; if (has('e')) thT -= dt * 1.2;
  if (has('+', '=')) rT = clamp(rT * Math.exp(-dt * 1.6), R_MIN, rMax()); if (has('-', '_')) rT = clamp(rT * Math.exp(dt * 1.6), R_MIN, rMax());
}
// A long trip: up first (high enough to see both ends), then down to the view's own distance and tilt.
function rise(from, r0) {
  const D = from.distanceTo(vpLook);
  if (!free && D > Math.max(60 * U, r0 * .8)) { trip = { r: rT, ph: phT }; rT = clamp(Math.max(r0, D * .8), rT, rMax()); phT = Math.min(phT, .95); }
}
function travel(key) {
  closeGoto(); trip = null; looseLook = false;
  const from = cameraTarget.clone(), r0 = r; goTo(key, false, true); rise(from, r0);
}
function lookAtPoint(x, z) {
  closeGoto(); trip = null;
  if (free) { const b = cv.getBoundingClientRect(), c = groundAt(b.left + b.width / 2, b.top + b.height / 2) || new T.Vector3(cam.position.x, 0, cam.position.z), P = new T.Vector3(x * U, c.y, z * U); glideTo(cam.position.clone().add(P.clone().sub(c)), P, false); return; }
  const from = cameraTarget.clone(), r0 = r; vpLook.set(x * U, gy(x, z) * U, z * U); panYT = 0; rT = clamp(r0, 30 * U, 220 * U); phT = Math.min(phT, 1.15); looseLook = true; rise(from, r0);
}

/* ---------- Go to row ----------
   Over the scene in place of the device viewpoints: the whole site, the hall, the map's areas (the NHA), and menus for the
   nodes and the relay spots. */
const gotoBar = el('div'); gotoBar.id = 'site-goto'; gotoBar.hidden = true; gotoBar.setAttribute('role', 'toolbar'); gotoBar.setAttribute('aria-label', 'Go to');
$('#inspection-nav').insertBefore(gotoBar, $('#viewpoints'));
const gotoPop = el('div'); gotoPop.id = 'goto-pop'; gotoPop.hidden = true; gotoPop.setAttribute('role', 'menu'); stage.append(gotoPop);
const GOTO_MENUS = { nodes: () => ALL.map(p => [p.key, `${p.name} node`, p.area + (isOn(p.key) ? '' : ' · switched off')]), towers: () => RELAY_SPOTS.map(s => [s.key, `Relay spot ${s.key}`, s.where + (net.towers.includes(s.key) ? '' : ' · no tower')]) };
const vLabel = k => VIEWS.find(v => v[0] === k)?.[1] || k;
function buildGoto() {
  const b = (k, t, menu) => `<button type="button"${menu ? ` data-menu="${menu}" aria-haspopup="menu" aria-expanded="false"` : ` data-go="${k}"`}>${t}</button>`;
  gotoBar.innerHTML = GOTO_TOP.map(k => b(k, (k === 'hall' ? devChip('console') : '') + vLabel(k))).join('') + b('', devChip('node') + 'Nodes ▾', 'nodes') + b('', devChip('relay') + 'Towers ▾', 'towers');
  syncGoto();
}
function syncGoto() {
  const cur = looseLook ? '' : currentVp();
  gotoBar.querySelectorAll('button').forEach(b => { const on = b.dataset.go ? b.dataset.go === cur : GOTO_MENUS[b.dataset.menu]().some(x => x[0] === cur); if (b.classList.contains('on') !== on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } });
}
function openGoto(btn) {
  const same = !gotoPop.hidden && gotoPop.dataset.menu === btn.dataset.menu; closeGoto(); if (same) return;
  const cur = looseLook ? '' : currentVp();
  gotoPop.innerHTML = GOTO_MENUS[btn.dataset.menu]().map(([k, t, sub]) => `<button type="button" role="menuitem" data-go="${k}"${k === cur ? ' class="on"' : ''}>${devChip(btn.dataset.menu === 'nodes' ? 'node' : 'relay')}${t}${sub ? `<small>${sub}</small>` : ''}</button>`).join('');
  gotoPop.dataset.menu = btn.dataset.menu; gotoPop.hidden = false; btn.setAttribute('aria-expanded', 'true');
  const sr = stage.getBoundingClientRect(), b = btn.getBoundingClientRect();
  gotoPop.style.left = Math.max(8, Math.min(b.left - sr.left, sr.width - gotoPop.offsetWidth - 8)) + 'px'; gotoPop.style.top = (b.bottom - sr.top + 4) + 'px';
  gotoPop.querySelector('button')?.focus(); uiAt = 0;
}
function closeGoto() { if (gotoPop.hidden) return; gotoPop.hidden = true; gotoBar.querySelectorAll('[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false')); uiAt = 0; }
gotoBar.addEventListener('click', e => { const t = e.target.closest('button'); if (!t) return; if (t.dataset.menu) openGoto(t); else travel(t.dataset.go); t.blur(); });
gotoPop.addEventListener('click', e => { const t = e.target.closest('[data-go]'); if (t) travel(t.dataset.go); });
gotoPop.addEventListener('keydown', e => {
  const items = [...gotoPop.querySelectorAll('button')], i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus(); e.preventDefault(); }
});
document.addEventListener('pointerdown', e => { if (!gotoPop.hidden && !e.target.closest('#goto-pop, #site-goto')) closeGoto(); }, true);
addEventListener('keydown', e => { if (e.key !== 'Escape' || !Site.on) return; if (!gotoPop.hidden) { const m = gotoPop.dataset.menu; closeGoto(); gotoBar.querySelector(`[data-menu="${m}"]`)?.focus(); } else if (!$('#site-info').hidden) info(''); });

/* ---------- map card ----------
   A small plan of the whole map in the corner of the scene: what the camera sees (the orange area), the links in use, the
   nodes (their LED colour), the towers and the hall. Click a marker to go to it, click elsewhere to look there, drag to
   move the view. It folds away (remembered), and holds the legend. */
const mapCard = el('div'); mapCard.id = 'site-map-card'; mapCard.hidden = true;
mapCard.innerHTML = `<div class="mm-head"><button type="button" data-mm="map" aria-expanded="true" title="Show or hide the map">Map</button><span></span><button type="button" data-mm="legend" aria-expanded="false">Legend</button></div>
 <canvas role="img" aria-label="Plan of the map: click a marker to go to it, click or drag elsewhere to move the view"></canvas>
 ${MAP.credit ? `<div class="mm-credit">${MAP.credit}</div>` : ''}
 <div class="mm-heat" hidden></div>
 <div class="mm-legend" hidden><div class="lg">${devChip('node')}Survivor's node (ringed in its light's colour when lit)${devChip('relay')}Relay tower (an orange ring: a spot with no tower)${devChip('console')}Console, in the barangay hall<span class="dv off" aria-hidden="true">${iconSvg('node')}</span>Switched off (click it, then switch it on in the table)</div>
 ${MAP.areas.some(a => a.outline) ? `<div class="lg">${MAP.areas.filter(a => a.outline).map(a => `<i style="background:repeating-linear-gradient(90deg,#${OUTLINE.toString(16)} 0 6px,transparent 6px 9px)"></i>${a.name} (outline)`).join('')}</div>` : ''}
 <div class="lg"><i class="bars">${barsSvg(3, '#2fb36b')}</i>Link margin ≥ ${FADE_MARGIN} dB (the fading margin wanted)<i class="bars">${barsSvg(2, '#e0a021')}</i>0–${FADE_MARGIN} dB: works, little room for fading<i class="bars">${barsSvg(1, '#d9534f')}</i>Below 0 dB: most packets lost</div>
 <div class="lg"><i class="dot" style="background:#ff2a2a"></i>Pulse: alert<i class="dot" style="background:#2a6bff"></i>Pulse: ACK<i class="dot" style="background:#2fb36b"></i>Pulse: help (one that fades halfway was lost)</div></div>`;
stage.append(mapCard);
const mmCv = mapCard.querySelector('canvas'), mmBase = document.createElement('canvas');
let mmT = null, mmAt = 0, mmHits = [], mmOpen = true, mmSaved = ''; // open on a wide stage unless the viewer folded it
try { mmSaved = localStorage.getItem('kalasag-site-minimap') || ''; } catch { /* storage blocked */ }
function mmLayout() {
  const B = MAP.bounds, W = mapCard.clientWidth - 2; if (W < 40) return;
  const bw = B.x1 - B.x0, bd = B.z1 - B.z0, H = Math.round(clamp(W * bd / bw, 110, 250)), dpr = Math.min(devicePixelRatio || 1, 2), s = Math.min(W / bw, H / bd) * .97;
  const ox = (W - bw * s) / 2, oz = (H - bd * s) / 2;
  mmT = { W, H, dpr, s, px: x => ox + (x - B.x0) * s, pz: z => oz + (z - B.z0) * s, mx: X => B.x0 + (X - ox) / s, mz: Y => B.z0 + (Y - oz) / s };
  for (const c of [mmCv, mmBase]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); } mmCv.style.height = H + 'px';
  drawBase(); mmAt = 0;
}
// The still part: ground, roads, water, buildings (the NHA, the hall and the node buildings picked out), the boundary.
function drawBase() {
  const g = mmBase.getContext('2d'), { W, H, dpr, s, px, pz } = mmT;
  const dark = parseInt((getComputedStyle(document.documentElement).getPropertyValue('--panel').trim() + '000000').slice(1, 3), 16) < 128;
  const C = dark ? { land: '#1a2024', road: '#56616d', main: '#8a7a55', path: '#3a4148', water: '#2b5866', bld: '#30363d', nha: '#c98a2c', hall: '#3d7cff', node: '#e7ecf2', open: '#22301f', tree: '#24402c', line: '#9aa6b3' }
    : { land: '#e4e9df', road: '#ffffff', main: '#fbe7b8', path: '#efe9dc', water: '#a6cbd9', bld: '#c7c2b8', nha: '#e3a03a', hall: '#2a6bff', node: '#18202a', open: '#d3dfc3', tree: '#bcd3a8', line: '#5b697a' };
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  // Barangay 175: the card, like the scene, shows only what is inside the boundary.
  g.save(); if (MAP.boundary && MAP.inside) { g.beginPath(); MAP.boundary.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](px(x), pz(z))); g.closePath(); g.clip(); }
  g.fillStyle = C.land; g.fillRect(0, 0, W, H);
  const KIND = { main: C.main, street: C.road, path: C.path, water: C.water, lot: C.open, court: C.open, plaza: C.open, parking: C.road, yard: C.open };
  for (const r of [...(MAP.ground || [])].sort((a, b) => b.layer - a.layer)) { g.fillStyle = KIND[r.kind] || C.road; g.fillRect(px(r.x0), pz(r.z0), Math.max(.6, (r.x1 - r.x0) * s), Math.max(.6, (r.z1 - r.z0) * s)); }
  if (MAP.canopy) { g.fillStyle = C.tree; for (const t of MAP.trees) g.fillRect(px(t.x - t.r), pz(t.z - t.r), Math.max(.5, 2 * t.r * s), Math.max(.5, 2 * t.r * s)); }
  g.lineCap = g.lineJoin = 'round';
  for (const w of MAP.water || []) { g.strokeStyle = C.water; g.lineWidth = Math.max(1, w.w * s); g.beginPath(); w.pts.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](px(x), pz(z))); g.stroke(); }
  for (const rd of MAP.roads || []) { g.strokeStyle = rd.main ? C.main : C.road; g.lineWidth = Math.max(rd.main ? 1.6 : .8, rd.w * s); g.beginPath(); rd.pts.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](px(x), pz(z))); g.stroke(); }
  for (const b of [...MAP.buildings, ...(st.houses !== 'off' && MAP.fill || [])]) {
    g.fillStyle = b.kind === 'nha' ? C.nha : b.kind === 'hall' ? C.hall : b.node ? C.node : C.bld;
    const w = Math.max(.7, b.w * s), d = Math.max(.7, b.d * s);
    if (b.rot) { g.save(); g.translate(px(b.x), pz(b.z)); g.rotate(-b.rot); g.fillRect(-w / 2, -d / 2, w, d); g.restore(); } else g.fillRect(px(b.x) - w / 2, pz(b.z) - d / 2, w, d);
  }
  for (const a of MAP.areas) if (a.outline) { g.strokeStyle = hex(OUTLINE); g.setLineDash([5, 3]); g.lineWidth = 1.4; g.beginPath(); a.outline.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](px(x), pz(z))); g.closePath(); g.stroke(); g.setLineDash([]); }
  g.restore();
  if (MAP.boundary) { g.strokeStyle = C.line; g.setLineDash([4, 3]); g.lineWidth = 1.2; g.beginPath(); MAP.boundary.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](px(x), pz(z))); g.closePath(); g.stroke(); g.setLineDash([]); }
}
const hex = c => '#' + c.toString(16).padStart(6, '0');
const stageMid = () => { const b = cv.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
function drawMini() {
  if (!mmT || !mmOpen || mapCard.hidden) return;
  const g = mmCv.getContext('2d'), { dpr, px, pz } = mmT, P = v => [px(v.x / U), pz(v.z / U)];
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, mmCv.width, mmCv.height); g.drawImage(mmBase, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0); // the base is see-through off Barangay 175's shape
  if (heat && st.heat.show !== 'off') { const b = heat.box, s = mmT.s; g.save(); if (MAP.boundary && MAP.inside) { g.beginPath(); MAP.boundary.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](px(x), pz(z))); g.closePath(); g.clip(); } g.globalAlpha = .78; g.drawImage(heat.canvas, px(b.x), pz(b.z), b.w * s, b.d * s); g.restore(); }
  // what the camera sees: its view's four corners on the ground, capped far out
  const o = cam.position, cap = Math.max(r, 40 * U) * 3, corners = [], lookY = free ? floorAt(o.x, o.z) : Math.min(cameraTarget.y, o.y);
  cam.updateMatrixWorld();
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    gNdc.set(x, y); gRay.setFromCamera(gNdc, cam); const d = gRay.ray.direction, h = Math.hypot(d.x, d.z) || 1;
    let p = d.y < -1e-3 ? o.clone().addScaledVector(d, -Math.max(0, o.y - lookY) / d.y) : null;
    if (!p || Math.hypot(p.x - o.x, p.z - o.z) > cap) p = new T.Vector3(o.x + d.x / h * cap, 0, o.z + d.z / h * cap);
    corners.push(P(p));
  }
  g.fillStyle = 'rgba(232,89,12,.07)'; g.strokeStyle = 'rgba(232,89,12,.95)'; g.lineWidth = 1.4; g.beginPath(); corners.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.fill(); g.stroke();
  // the links in use, coloured by their margin
  if (st.links) for (const [a, b] of hopsInUse()) { const [x0, y0] = P(endTip(a)), [x1, y1] = P(endTip(b)); g.strokeStyle = hex(marginColor(both(a, b))); g.lineWidth = 1.6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  mmHits = [];
  const on = new Set(net.towers);
  // a tower as its badge, a spot with no tower as an orange ring (red: not accessible), the console, the nodes (ringed in their light's colour)
  const [hx, hy] = P(V3(HALL.x, 0, HALL.z)), byHall = (x, y) => Math.hypot(x - hx, y - hy) < 13; // a tower on the hall's roof: the two side by side
  const hallTower = RELAY_SPOTS.some(s => on.has(s.key) && byHall(...P(V3(s.at[0], 0, s.at[1]))));
  for (const s of RELAY_SPOTS) {
    let [x, y] = P(V3(s.at[0], 0, s.at[1]));
    if (on.has(s.key)) { if (byHall(x, y)) x += 6.5; drawBadge(g, 'relay', x, y, 6.5); }
    else { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fillStyle = 'rgba(16,22,29,.8)'; g.fill(); g.lineWidth = 1.8; g.strokeStyle = reachable(s) ? '#ff7a2f' : '#d9534f'; g.stroke(); }
    mmHits.push([x, y, s.key, 'relay:' + s.key]);
  }
  drawBadge(g, 'console', hx - (hallTower ? 7 : 0), hy, 7); mmHits.push([hx - (hallTower ? 7 : 0), hy, 'hall']);
  // a node switched off: a smaller grey badge
  for (const p of ALL) { const n = st.nodes[p.key], [x, y] = P(nodePos(p.key)), up = isOn(p.key), ring = !up ? '' : n.led === 'off' ? (n.awake ? '#ffffff' : '') : hex(LED_HEX[n.led]); if (ring) { g.beginPath(); g.arc(x, y, 8.6, 0, 7); g.fillStyle = ring; g.fill(); } drawBadge(g, 'node', x, y, up ? 6.5 : 5, !up); mmHits.push([x, y, p.key, 'node:' + p.key]); }
  // the look-at point
  const [tx, ty] = P(free ? (groundAt(...stageMid()) || cameraTarget) : cameraTarget); g.strokeStyle = 'rgba(232,89,12,1)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx - 5, ty); g.lineTo(tx + 5, ty); g.moveTo(tx, ty - 5); g.lineTo(tx, ty + 5); g.stroke();
}
function setMini(on, save = true) {
  mmOpen = on; mmCv.hidden = !on; mapCard.querySelector('[data-mm="map"]').setAttribute('aria-expanded', String(on));
  if (save) { mmSaved = on ? 'open' : 'closed'; try { localStorage.setItem('kalasag-site-minimap', mmSaved); } catch { /* storage blocked */ } }
  if (on) mmLayout(); uiAt = 0;
}
mapCard.querySelector('.mm-head').addEventListener('click', e => {
  const b = e.target.closest('[data-mm]'); if (!b) return;
  if (b.dataset.mm === 'map') setMini(!mmOpen);
  else { const lg = mapCard.querySelector('.mm-legend'); lg.hidden = !lg.hidden; b.setAttribute('aria-expanded', String(!lg.hidden)); uiAt = 0; }
});
let mmDrag = null;
const mmXY = e => { const b = mmCv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
mmCv.addEventListener('pointerdown', e => { try { mmCv.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } mmDrag = { x: e.clientX, y: e.clientY, moved: 0 }; e.preventDefault(); });
mmCv.addEventListener('pointermove', e => {
  if (!mmDrag || !mmT) return; mmDrag.moved += Math.abs(e.clientX - mmDrag.x) + Math.abs(e.clientY - mmDrag.y); mmDrag.x = e.clientX; mmDrag.y = e.clientY;
  if (mmDrag.moved > 4 && !free) { const [X, Y] = mmXY(e); trip = null; moveLook(mmT.mx(X) * U - vpLook.x, mmT.mz(Y) * U - vpLook.z); }
});
mmCv.addEventListener('pointerup', e => {
  if (!mmDrag || !mmT) return; const click = mmDrag.moved <= 4; mmDrag = null; if (!click) return;
  const [X, Y] = mmXY(e), hit = mmHits.map(h => [Math.hypot(h[0] - X, h[1] - Y), h[2], h[3]]).filter(h => h[0] < 9).sort((a, b) => a[0] - b[0])[0];
  if (hit) { travel(hit[1]); if (hit[2]) pickDevice(hit[2]); } else lookAtPoint(mmT.mx(X), mmT.mz(Y)); // a node or a tower: also its row in the table
});
mmCv.addEventListener('pointercancel', () => { mmDrag = null; });
let mmW = 0; new ResizeObserver(() => { const w = mapCard.clientWidth; if (w && w !== mmW && mmOpen) { mmW = w; mmLayout(); } }).observe(mapCard);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (mmT) drawBase(); });
new MutationObserver(() => { if (mmT) drawBase(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

/* ---------- per-frame update ---------- */
const LED_HEX = { off: 0xc6d2d8, 'red-blink': 0xff2a2a, 'blue-blink': 0x2a6bff, blue: 0x2a6bff, green: 0x2aff6a };
const tmp = new T.Vector3();
let flowAt = 0, view = null, followAt = '';
// Follow the alert: the camera goes where the alert in focus is (its node, each tower on its route, the hall).
function followTarget() {
  const a = st.alerts[st.focus];
  if (!a) return st.hold ? st.hold.k : '';
  return a.at; // the node, a tower or the hall: where the alert (or its ACK, or the help) was last heard
}
// Smooth movement: while the view moves and frames take long, fewer pixels are drawn (down to 60 % each way); sharp again when it stands.
const SHARP = renderer.getPixelRatio(), eyeWas = new T.Vector3(), turnWas = new T.Quaternion(), pace = { ms: 16, need: 1, now: 1, at: 0, seen: 0, moved: 0 };
function drawAt(k) { if (k !== pace.now) { pace.now = k; renderer.setPixelRatio(SHARP * k); } }
function keepPace(now) {
  const ms = now - pace.seen; pace.seen = now;
  if (eyeWas.distanceTo(cam.position) > cam.position.distanceTo(cameraTarget) * 1e-4 || Math.abs(turnWas.dot(cam.quaternion)) < 1 - 2e-9) { if (now - pace.moved > 250) { pace.ms = 16; pace.at = now; } pace.moved = now; }
  eyeWas.copy(cam.position); turnWas.copy(cam.quaternion);
  if (now - pace.moved > 250) return drawAt(1);
  if (ms < 200) pace.ms += (ms - pace.ms) * .15; // longer: a hidden page or a hitch
  if (now - pace.at > 400) { const want = pace.ms > 35 ? Math.max(.6, pace.need * .8) : pace.ms < 20 ? Math.min(1, pace.need / .8) : pace.need; if (want !== pace.need) { pace.need = want; pace.at = now; } }
  drawAt(pace.need);
}
function update(dt) {
  if (st.playing) advance(dt * st.speed);
  const now = performance.now();
  if (!surv.hidden) renderSurvivor();
  if (!Site.on) return;
  // The map is a kilometre or more across and the devices a few centimetres: the depth range follows the camera, so neither flickers.
  const dc = cam.position.distanceTo(free ? vpLook : cameraTarget), near = clamp(Math.min(dc, Math.max(cam.position.y - floorAt(cam.position.x, cam.position.z), 1)) * .004, .02, 40), far = Math.max(dc * 8, 3e4);
  if (Math.abs(cam.near - near) > near * .1 || Math.abs(cam.far - far) > far * .1) { cam.near = near; cam.far = far; cam.updateProjectionMatrix(); }
  // A true-size device far from the camera is under a pixel: draw only its marker (a node model is about 600 meshes).
  const near3 = (o, m) => { o.visible = cam.position.distanceTo(o.position) < m * U; };
  for (const p of ALL) { const g = nodeObjs[p.key].g; if (isOn(p.key)) near3(g, st.big ? 150 : 50); else g.visible = false; } for (const o of Object.values(relayObjs)) { o.visible = o.userData.on; if (o.visible) near3(o, 400); o.userData.person.visible = o.visible; } near3(consoleObj, st.big ? 80 : 40);
  // earthquake: the whole site shakes, the buildings sway a little on their own (a banner only, under reduced motion)
  quakeTag.hidden = !st.quake; if (st.quake) quakeTag.textContent = `SHAKING · intensity ${st.intensity}`;
  const q = st.playing && !calm.matches && st.quake, a = q ? Math.max(0, q.pga * 6 * Math.min(1, st.t - q.t0, (q.t0 + q.dur - st.t) / 1.5)) : 0;
  world.position.set(a ? (Math.random() - .5) * a : 0, a ? (Math.random() - .5) * a * .5 : 0, a ? (Math.random() - .5) * a : 0);
  world.children.forEach(g => { if (g.userData.house || g.userData.block) g.rotation.z = a ? Math.sin(now / 90 + g.position.x) * a * .004 : 0; });
  // LEDs: model lens and the marker above each node
  const blinkOn = calm.matches || (now % 1400) < 700;
  for (const p of ALL) {
    const n = st.nodes[p.key], o = nodeObjs[p.key], hex = LED_HEX[n.led], lit = n.led !== 'off' && (!n.led.endsWith('blink') || blinkOn);
    if (o.mats.rgb) { o.mats.rgb.color.setHex(lit ? hex : 0xc6d2d8); o.mats.rgb.emissive.setHex(lit ? hex : 0); o.mats.rgb.emissiveIntensity = lit ? 1.4 : 0; }
    if (!isOn(p.key)) { paintBadge(o.mark, '', true); o.label.text = `${p.name} node · switched off`; continue; } // grey, no ring
    paintBadge(o.mark, lit ? '#' + hex.toString(16).padStart(6, '0') : n.awake ? '#ffffff' : ''); // ring: the light's colour, white awake, none asleep
    o.label.text = `${p.name} node · ${n.awake ? (n.felt ? n.felt.toFixed(3) + ' g' : 'awake') : 'asleep'}`;
  }
  // packet pulses along the links
  st.pulses = st.pulses.filter(p => {
    const k = (st.t - p.t0) / p.dur;
    if (k >= 1 || k < 0) { world.remove(p.s); return false; }
    const u = p.lost ? Math.min(k, .55) : k; p.s.position.lerpVectors(p.a, p.b, u); p.s.position.y += liftAt(p.a) * (1 - u) + liftAt(p.b) * u; p.s.material.opacity = p.lost && k > .55 ? 1 - (k - .55) / .45 : 1; return true;
  });
  keyMove(dt);
  if (trip && cameraTarget.distanceTo(vpLook) < Math.max(r * .12, 3 * U)) { rT = trip.r; phT = trip.ph; trip = null; } // the trip comes down
  keepPace(now); MAP.lod?.(cam.position); heat?.frame(now); liftMarks(); placeLabels(dt); readHeat(now);
  if (now - mmAt > 80) { mmAt = now; drawMini(); }
  if (st.follow && view === 'control') { const tgt = followTarget(); if (tgt && tgt !== followAt) { followAt = tgt; travel(tgt); } }
  if (now - screenAt > 500) { screenAt = now; drawScreen(); }
  // Until the viewer folds or opens it by hand, the map card is open on a wide stage.
  if (now - flowAt > 200) { flowAt = now; syncPanel(); syncGoto(); if (!mmSaved && mmOpen !== stage.clientWidth > 560) setMini(!mmOpen, false); story.hidden = !(view === 'control' && st.started); if (!story.hidden) renderStory(); if (!flow.hidden) renderFlow(); }
}

/* ---------- viewpoints ---------- */
// The map's own views (the whole site first, then areas such as the NHA), the hall, each node and each relay spot.
const MAP_VIEWS = MAP.views;
const VIEWS = [['overview', MAP_VIEWS[0].label], ['hall', MAP.hallView], ...MAP_VIEWS.slice(1).map(v => [v.key, v.label]), ...ALL.map(p => [p.key, `${p.key} · ${p.area}`]), ...RELAY_SPOTS.map(s => [s.key, s.key])];
const GOTO_TOP = ['overview', ...MAP_VIEWS.filter(v => v.key === 'hallout').map(v => v.key), 'hall', ...MAP_VIEWS.slice(1).map(v => v.key).filter(k => k !== 'hallout')];
function frame(v) {
  const k = v[0], s = RELAY_SPOTS.find(x => x.key === k), mv = MAP_VIEWS.find(x => x.key === k); let pos, look;
  if (mv) { look = V3(...mv.look); pos = look.clone().add(V3(...mv.from)); }
  else if (ALL.some(p => p.key === k)) { look = nodePos(k); const b = bldOf(k), o = place(k).block ? [1.6, 1, 7] : [b.w < 7.8 ? 2.2 : 4, 2.2, 9], [x, z] = turned(b.rot, o[0], o[2]); pos = look.clone().add(V3(x, o[1], z)); }
  else if (s) { look = V3(s.at[0], s.g + s.y + 2.2, s.at[1]); pos = look.clone().add(V3(7, 3.5, 12)); }
  else { look = hallPt(0, .9, -1.5); pos = hallPt(1.2, 2, 1.9); }
  return { pos, look, dist: pos.distanceTo(look), range: [-1e9, 1e9] };
}

const hintEl = $('#nav-hint'), HINT_DEVICE = hintEl.textContent, HINT_SITE = 'Map · drag: move · right-drag or Ctrl-drag: turn and tilt · wheel or pinch: zoom to the pointer · arrows / W A S D: move';
const Site = window.Site = {
  on: false, frame, update, floor: floorAt,
  get viewpoints() { return VIEWS; },
  apply(on) {
    if (on) {
      if (!built) build();
      this.on = true; sepT = xrT = 0;
      root.visible = relayRoot.visible = consoleRoot.visible = wall.visible = floor.visible = grid.visible = false;
      Object.values(window.Measured?.views || {}).forEach(v => { v.group.visible = false; });
      site.visible = true; labelLayer.hidden = st.labels === 'off'; app.classList.add('site-mode');
      sel = null; activeParts = []; activePick = []; renderPartList([]);
      $('#node-title').textContent = 'KALASAG · real-world simulation';
      $('#node-subtitle').textContent = `${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'][ALL.length] || ALL.length} survivor nodes · relay spots on high ground · console at the barangay hall · true-size devices on ${MAP.title} · 1 unit = 10 cm`;
      $('#cap').style.display = 'none';
      // The site opens in Orbit with the map controls (drag moves, right-drag turns), the Go to row and the map card.
      gotoBar.hidden = mapCard.hidden = false; hintEl.textContent = HINT_SITE; app.classList.toggle('sp-closed', spClosed); setMini(mmSaved ? mmSaved === 'open' : stage.clientWidth > 560, false);
      placeAll(); buildViewpoints(); buildGoto(); setFree(false); goTo(currentVp(), true); looseLook = false; settle();
    } else if (this.on) {
      if (moving) endMove(); cv.style.cursor = ''; // the device pages keep the canvas's own cursor
      this.on = false; drawAt(1); syncHeat(); heatRead.hidden = true; site.visible = false; labelLayer.hidden = quakeTag.hidden = story.hidden = true; app.classList.remove('site-mode', 'sp-closed');
      gotoBar.hidden = mapCard.hidden = spOpen.hidden = true; closeGoto(); hintEl.textContent = HINT_DEVICE; navKeys.clear(); trip = null;
    }
  },
  view(name) {
    view = name;
    panel.hidden = !(this.on && name);
    syncTabs(); spOpen.hidden = !(this.on && name && spClosed);
    flow.hidden = !(this.on && name === 'dataflow'); if (!flow.hidden) renderFlow();
    surv.hidden = name !== 'survivor'; if (!surv.hidden) renderSurvivor();
    if (this.on) syncPanel();
  },
  state: st, pace, map: MAP, places: () => ALL.map(p => p.key), resetDemo, drag, wheel, travel,
  labelGroups: () => nodeGroups.map(({ name, keys, grouped, min }) => ({ name, keys, grouped, min: Math.round(min) })), labelState: () => labels.map(l => ({ text: l.e.textContent, slot: l.slot, compact: l.compact, op: l.op })), // for checks
  // each node's link to its first tower, and each tower's link onward ('P1': P1 → the next hop)
  links: () => ({ ...Object.fromEntries(Object.entries(net.up).filter(([, u]) => u).map(([t, u]) => [t, link(t, u.path[1])])), ...Object.fromEntries(LIVE().map(p => [p.key, link(p.key, net.node[p.key].tower)])) }),
  route: () => net, link, endOf, relaySpot, play, step, reset: resetRun, setHeat, spotUnder, get heat() { return heat; },
  setLook, get look() { return look; }, towerDrag, setMoveMode, setAddMode, addTower, removeTower, get added() { return [...ADDED]; }, scoreText, moveTower: (k, x, z) => { const s = spotOf(k); setSpotAt(s, x, z); drawSpot(s); settleMoves(k); }, resetSpots, buildingAt, spotAt: k => { const s = spotOf(k); return { at: [...s.at], g: s.g, y: s.y }; }, get movePending() { return !!moveWait; },
};
route(); fillPlaces(); syncRadio(); syncHeatPanel();
})();
