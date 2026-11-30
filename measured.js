/* Measured view: each device at true scale (1 unit = 10 mm), built only from data/kalasag-layout.js.
   Uses the viewer's globals from index.html (scene, cam, parts list, selection and camera state). */
(function () {
'use strict';
const data = window.KALASAG_LAYOUT;
if (!data) return; // without the data file the Measured button stays hidden

const S = .1; // scene units per mm
const KEY = { distress: 'node', relay: 'relay', console: 'console' };
const SOURCE = { '✅': { color: 0x2e9e5b, label: 'datasheet' }, '⚠️': { color: 0xe0a021, label: 'shop listing' }, '📏': { color: 0xd9534f, label: 'must be measured' }, 'est.': { color: 0x8b97ab, label: 'estimate' } };
const NET_COLORS = [0x4363d8, 0xf58231, 0x911eb4, 0x0f9d8a, 0xd63fb5, 0x9a6324, 0x2f7d32, 0x808000, 0x3949ab, 0xc2185b, 0x00838f, 0x6d4c41, 0x7cb342, 0x5e35b1, 0xef6c00, 0x00695c, 0xad1457, 0x1565c0, 0x8d6e63, 0x558b2f, 0x6a1b9a, 0x00897b];
const POWER_COLORS = { '12V': 0x8e0000, '5V': 0xff6f00, VBAT: 0xe53935, '3V3': 0xe53935, GND: 0x555d66 };
const RF_COLOR = 0x1e6fff;
const KIND = { board: 'Perfboard', onboard: 'Module on the perfboard', floor: 'On the floor of the base', under: 'Under the perfboard', wall: 'Mounted through a wall', lid: 'Hangs from the lid', cutout: 'Wall cut-out', external: 'Outside the case', site: 'On the tripod or the ground' };

const V = (a) => new T.Vector3(...a);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const mm = v => (Math.round(v * 10) / 10).toString();
const hex = c => '#' + c.toString(16).padStart(6, '0');

/* ---------- interface ---------- */
const app = $('#app'), nav = $('#inspection-nav'), ctl = $('#ctl');
const overlay = el('div'); overlay.id = 'm-overlay'; overlay.hidden = true; stage.insertBefore(overlay, $('#tags'));
const toggles = el('span'); toggles.id = 'm-toggles'; toggles.hidden = true;
const options = { dims: true }; // the wires follow Wires in the control bar (index.html wireMode), as in the 3D model view
for (const [key, text] of [['dims', 'Dimensions']]) {
  const label = el('label', 'chk'), input = el('input'); input.type = 'checkbox'; input.checked = options[key]; input.id = 'm-' + key;
  input.onchange = () => { options[key] = input.checked; if (current) current.stale = true; };
  label.append(input, document.createTextNode(text)); toggles.append(label);
}
ctl.insertBefore(toggles, $('#rv'));
const legend = el('div'); legend.id = 'm-legend'; legend.hidden = true; legend.setAttribute('aria-label', 'Size source colours');
for (const [mark, s] of Object.entries(SOURCE)) { const item = el('span'), dot = el('i'); dot.style.background = hex(s.color); item.append(dot, document.createTextNode(`${mark === 'est.' ? '' : mark + ' '}${s.label}`)); legend.append(item); }
$('#cap').append(legend);

/* ---------- Drawings viewer: the schematics, the layout drawings and the Multisim sub-circuits ----------
   Schematic and layout pages are the team's draw.io pages exported to references/drawings (data/kalasag-drawings.js);
   simulation pages come from data/kalasag-simulation.js (documents/notes/hardware/simulation-plan.md and its netlists).
   Opened as a page by the router (nav.js): Devices → Schematic / Layout and Multisim → 1–7. Works offline. */
const drawings = window.KALASAG_DRAWINGS?.devices || {}, sim = window.KALASAG_SIMULATION;
const DOCS = [['schematic', 'Schematic'], ['layout', 'Layout'], ['simulation', 'Simulation']];
const DEVICE_NAME = { node: 'Survivor node', relay: 'Relay tower', console: 'Console', all: 'All three devices' };
const dv = el('div'); dv.id = 'drawing-view'; dv.hidden = true; dv.setAttribute('role', 'region'); dv.setAttribute('aria-label', 'Drawings');
dv.innerHTML = '<div class="dv-bar"><b></b><div class="seg dv-docs" role="group" aria-label="Document"></div><div class="dv-tools"><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="fit">Fit</button><button type="button" data-z="in" aria-label="Zoom in">+</button><a target="_blank" rel="noopener">Open full size</a></div><div class="dv-pages"></div></div><div class="dv-stage"><img alt="" draggable="false"></div><div class="dv-doc" hidden></div><p class="dv-src"></p>';
stage.append(dv);
const dvImg = dv.querySelector('img'), dvStage = dv.querySelector('.dv-stage'), dvDoc = dv.querySelector('.dv-doc'), dvSrc = dv.querySelector('.dv-src'), dz = { s: 1, x: 0, y: 0 }, dvPts = new Map();
let dvList = [], dvPinch = 0, dvKind = null;
for (const [kind, text] of DOCS) { const b = el('button', '', text); b.type = 'button'; b.dataset.doc = kind; b.onclick = () => showDoc(kind); dv.querySelector('.dv-docs').append(b); }
const dvApply = () => { dvImg.style.transform = `translate(${dz.x}px,${dz.y}px) scale(${dz.s})`; };
function dvFit() { const W = dvStage.clientWidth, H = dvStage.clientHeight, w = dvImg.naturalWidth || 1, h = dvImg.naturalHeight || 1; dz.s = Math.min(W / w, H / h) * .96; dz.x = (W - w * dz.s) / 2; dz.y = (H - h * dz.s) / 2; dvApply(); }
function dvZoom(f, cx = dvStage.clientWidth / 2, cy = dvStage.clientHeight / 2) { const s = clamp(dz.s * f, .1, 8); dz.x = cx - (cx - dz.x) * s / dz.s; dz.y = cy - (cy - dz.y) * s / dz.s; dz.s = s; dvApply(); }
const pretty = id => id.replace(/^\d+-/, '').replace(/-/g, ' ').replace(/\bleds\b/, 'LEDs').replace(/\b3v3\b/, '3V3').replace(/\b12v\b/, '12 V').replace(/^./, c => c.toUpperCase());
// Pages of one document for this device. Simulation lists all seven sub-circuits.
function pagesOf(key, kind) {
  if (kind === 'simulation') return (sim?.circuits || []).map(c => ({ title: `${c.n}. ${pretty(c.id)}`, sim: c }));
  return drawings[key]?.[kind] || [];
}
function dvShow(i) {
  const d = dvList[i], isSim = !!d.sim;
  dvStage.hidden = isSim; dvDoc.hidden = !isSim;
  dv.querySelectorAll('.dv-tools [data-z], .dv-tools a').forEach(x => { x.hidden = isSim; });
  if (isSim) { simPage(d.sim); dvSrc.textContent = `${sim.plan} · netlist ${d.sim.file.replace('references/', '')} · ${sim.status}. Multisim runs on a PC or at multisim.com, not in this page.`; }
  else {
    dvImg.onload = dvFit; dvImg.src = d.file; dvImg.alt = d.title; dv.querySelector('a').href = d.file;
    dvSrc.textContent = 'Draft · not engineer-reviewed yet · drag to move, wheel or pinch to zoom.';
  }
  dv.querySelectorAll('.dv-pages button').forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-pressed', String(j === i)); });
}
function showDoc(kind) {
  const key = KEY[activeNode]; dvKind = kind; dvList = pagesOf(key, kind);
  dv.querySelector('b').textContent = `${data.devices[key].name} · ${DOCS.find(d => d[0] === kind)[1]}${kind === 'simulation' ? '' : ' · draft, not engineer-reviewed'}`;
  dv.querySelectorAll('.dv-docs button').forEach(b => { const on = b.dataset.doc === kind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !pagesOf(key, b.dataset.doc).length; });
  const pages = dv.querySelector('.dv-pages'); pages.innerHTML = '';
  dvList.forEach((d, i) => { const b = el('button', '', kind === 'simulation' ? d.title : `${i + 1}. ${d.title}`); b.type = 'button'; b.onclick = () => { dvShow(i); onPage?.(i); }; if (d.sim && d.sim.device !== key && d.sim.device !== 'all') b.title = DEVICE_NAME[d.sim.device]; pages.append(b); });
  // Simulation opens on this device's first sub-circuit (the shared one if it has none).
  if (dvList.length) dvShow(kind === 'simulation' ? Math.max(0, ...[key, 'all'].map(k => dvList.findIndex(d => d.sim.device === k)).filter(i => i >= 0).slice(0, 1)) : 0);
}
// One sub-circuit: what it checks, the expected numbers, the result, and the circuit and graph images once they exist.
function simPage(c) {
  const page = el('article', 'sim'), ran = !!c.result;
  page.append(el('h3', '', `Sub-circuit ${c.n} · ${c.title.replace(/^./, x => x.toUpperCase())}`), el('p', 'sub', `${DEVICE_NAME[c.device] || c.device} · ${c.analysis}`));
  page.append(el('span', 'status ' + (!ran ? 'todo' : /fail/i.test(c.result) ? 'fail' : 'pass'), ran ? 'Result filled in' : 'Expected values (hand-calculated) · not simulated yet'));
  const dl = el('dl');
  // The expected numbers come first: until the circuit is run they are what this page has to show.
  for (const [k, v] of [['Expected', c.expected], ['Pass if', c.pass], ['What it checks', c.checks], ['Read', c.read], ['Result', ran ? [c.result, c.date, c.by].filter(Boolean).join(' · ') : 'Not simulated yet. The expected values above are hand-calculated; run the circuit in Multisim and fill in the results table in simulation-plan.md.']]) dl.append(el('dt', '', k), el('dd', '', v));
  page.append(dl);
  const watch = (sim.watch || []).filter(w => w.includes(`sub-circuit ${c.n})`));
  for (const w of watch) page.append(el('p', 'watch', w));
  const imgs = el('div', 'imgs');
  for (const [part, label] of [['circuit', 'Circuit'], ['graph', 'Graph']]) imgs.append(figure(c.images.find(f => f.split('/').pop().startsWith(`${c.id}-${part}.`)), label, `${c.id}-${part}.png`));
  for (const f of c.images.filter(f => !/-(circuit|graph)\.[a-z]+$/i.test(f))) imgs.append(figure(f, f.split('/').pop()));
  page.append(imgs);
  const links = el('p');
  const net = el('a', '', `Netlist ${c.file.split('/').pop()}`); net.href = c.file; net.target = '_blank'; net.rel = 'noopener'; links.append(net);
  if (c.link) { const a = el('a', '', 'Open the shared circuit on Multisim Live'); a.href = c.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; links.append(document.createTextNode(' · '), a); }
  page.append(links);
  const det = el('details'); det.append(el('summary', '', 'Netlist text (SPICE)'), el('pre', '', c.netlist)); page.append(det);
  dvDoc.replaceChildren(page); dvDoc.scrollTop = 0;
}
// A result image, or a "not run yet" placeholder until export-3d.mjs copies the image from simulation/results/.
function figure(src, label, expected) {
  const f = el('figure');
  if (src) { const a = el('a'); a.href = src; a.target = '_blank'; a.rel = 'noopener'; const img = el('img'); img.src = src; img.alt = `${label}`; img.loading = 'lazy'; a.append(img); f.append(a); }
  else f.append(el('div', 'ph', `Not simulated yet. Save the Multisim ${label.toLowerCase()} as simulation/results/${expected}, then run export-3d.mjs to copy it here.`));
  f.append(el('figcaption', '', label)); return f;
}
// Page mode: the viewer docked over the stage for one document (kind) at page index; null closes it.
// The router's second row picks the document, so its switch is hidden; a page tab click reports back through onPage.
let onPage = null;
function setPage(kind, index = 0, report = null) {
  if (!kind) { dv.hidden = true; dv.classList.remove('docked', 'multisim'); onPage = null; return; }
  const key = KEY[activeNode];
  if (!pagesOf(key, kind).length) { setPage(null); return; }
  onPage = null; dv.classList.add('docked'); dv.classList.toggle('multisim', kind === 'simulation'); dv.hidden = false;
  if (dvKind !== kind || dv.dataset.key !== key) showDoc(kind);
  dv.dataset.key = key;
  if (kind === 'simulation') dv.querySelector('b').textContent = `Multisim · sub-circuit ${index + 1} of ${dvList.length}`;
  dvShow(clamp(index, 0, dvList.length - 1));
  onPage = report;
}
dv.querySelector('.dv-tools').addEventListener('click', e => { const z = e.target.closest('[data-z]')?.dataset.z; if (z === 'fit') dvFit(); else if (z) dvZoom(z === 'in' ? 1.25 : .8); });
dvStage.addEventListener('wheel', e => { e.preventDefault(); const r = dvStage.getBoundingClientRect(); dvZoom(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
dvStage.addEventListener('pointerdown', e => { dvStage.setPointerCapture(e.pointerId); dvPts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (dvPts.size === 2) { const [a, b] = [...dvPts.values()]; dvPinch = Math.hypot(a.x - b.x, a.y - b.y); } });
dvStage.addEventListener('pointermove', e => {
  const p = dvPts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (dvPts.size === 2) { const [a, b] = [...dvPts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = dvStage.getBoundingClientRect(); if (dvPinch > 2) dvZoom(d / dvPinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top); dvPinch = d; dz.x += dx / 2; dz.y += dy / 2; }
  else { dz.x += dx; dz.y += dy; }
  dvApply();
});
for (const t of ['pointerup', 'pointercancel']) dvStage.addEventListener(t, e => dvPts.delete(e.pointerId));
addEventListener('resize', () => { if (!dv.hidden && dvStage.hidden === false) dvFit(); });

/* ---------- scene building ---------- */
const views = {};
let current = null;

function build(id) {
  const d = data.devices[KEY[id]];
  const [IL, IW, IH] = d.box.inside, { wall, floor, lid } = d.box;
  const group = new T.Group(); group.visible = false; scene.add(group);
  const v = { id, d, group, parts: [], pick: [], byRef: new Map(), nets: [], dims: [], stale: true, sel: undefined, net: null, drawnSep: -1 };

  // Box coordinates: x left to right, y top wall to bottom wall, z floor to lid. Wall and mast boxes stand
  // upright with the lid toward the viewer; the console lies on the desk with the lid up.
  const desk = d.mount === 'desk';
  const fromBox = p => desk ? new T.Vector3((p[0] - IL / 2) * S, (p[2] - IH / 2) * S, (p[1] - IW / 2) * S) : new T.Vector3((p[0] - IL / 2) * S, (IW / 2 - p[1]) * S, (p[2] - IH / 2) * S);
  const centre = d.site ? d.site.boxCentre : [0, 0, 0];
  const fromSite = p => new T.Vector3((p[0] - centre[0]) * S, (p[1] - centre[1]) * S, (p[2] - centre[2]) * S);
  const dirOf = q => fromBox(q).sub(fromBox([0, 0, 0])).normalize();
  const lidDir = dirOf([0, 0, 1]);
  const ex = explodeOffsets(d);
  v.fromBox = fromBox; v.fromSite = fromSite;

  const material = (color, opacity = 1) => new T.MeshStandardMaterial({ color, roughness: .6, metalness: .05, transparent: opacity < 1, opacity, depthWrite: opacity >= .5 });
  const lineMat = (color, opacity = 1) => new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  const edgesOf = (mesh, color, opacity) => { const l = new T.LineSegments(new T.EdgesGeometry(mesh.geometry, 25), lineMat(color, opacity)); l.position.copy(mesh.position); l.quaternion.copy(mesh.quaternion); return l; };
  const boxBetween = (a, b, mat_) => { const min = a.clone().min(b), max = a.clone().max(b), size = max.clone().sub(min); const m = new T.Mesh(new T.BoxGeometry(Math.max(size.x, .02), Math.max(size.y, .02), Math.max(size.z, .02)), mat_); m.position.copy(min.add(max).multiplyScalar(.5)); return m; };
  const rod = (a, b, radius, mat_) => { const dir = b.clone().sub(a); const m = new T.Mesh(new T.CylinderGeometry(radius, radius, dir.length(), 32), mat_); m.position.copy(a).addScaledVector(dir, .5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()); return m; };

  /* enclosure: outside and inside outline, with the floor of the base shaded */
  const outerA = fromBox([-wall, -wall, -floor]), outerB = fromBox([IL + wall, IW + wall, IH + lid]);
  const outer = boxBetween(outerA, outerB, material(0x5b6b80));
  const inner = boxBetween(fromBox([0, 0, 0]), fromBox([IL, IW, IH]), material(0x2aa6e0));
  const shell = new T.Group(); shell.add(edgesOf(outer, 0x5b6b80), edgesOf(inner, 0x2aa6e0, .8));
  shell.add(boxBetween(fromBox([-wall, -wall, -floor]), fromBox([IL + wall, IW + wall, 0]), material(0x7f8da3, .16)));
  group.add(shell);
  v.outerBox = new T.Box3().setFromPoints([outerA, outerB]);

  /* parts */
  function addPart(p, space) {
    const conv = space === 'site' ? fromSite : fromBox;
    const [x, y, z] = p.pos, [a, b, c] = p.dim;
    const lo = conv([x, y, z]), hi = conv([x + a, y + b, z + c]);
    const centreAt = lo.clone().add(hi).multiplyScalar(.5), size = new T.Box3().setFromPoints([lo, hi]).getSize(new T.Vector3());
    const g = new T.Group(); group.add(g);
    const color = (SOURCE[p.src] || SOURCE['est.']).color;
    const fills = [];
    const add = (mesh, opacity, edgeColor = 0x64748b) => { mesh.material.opacity = opacity; mesh.material.transparent = opacity < 1; mesh.material.depthWrite = opacity >= .5; mesh.userData.base = opacity; fills.push(mesh); g.add(mesh, edgesOf(mesh, edgeColor, .75)); return mesh; };
    const alongLid = (radius, z0, z1) => rod(fromBox([x + a / 2, y + b / 2, z0]), fromBox([x + a / 2, y + b / 2, z1]), radius * S, material(color));
    if (p.look === 'whip' || p.look === 'rod') add(rod(new T.Vector3(centreAt.x, centreAt.y - size.y / 2, centreAt.z), new T.Vector3(centreAt.x, centreAt.y + size.y / 2, centreAt.z), Math.min(size.x, size.z) / 2, material(color)), 1);
    else if (p.look === 'magmount') { add(alongLid(a / 2, z, z + 10), 1); add(alongLid(2, z + 10, z + c), 1); }
    else if (p.shape === 'circle') add(alongLid(a / 2, z, z + c), p.look === 'button' ? .75 : 1);
    else if (p.look === 'cell') {
      add(boxBetween(lo, hi, material(color)), .22, color);
      const cy = y + b / 2, cz = z + c / 2, x0 = x + (a - p.cell.len) / 2;
      add(rod(fromBox([x0, cy, cz]), fromBox([x0 + p.cell.len, cy, cz]), p.cell.dia / 2 * S, material(SOURCE[p.cell.src].color)), 1);
    } else if (p.look === 'ghost') add(boxBetween(lo, hi, material(color)), .07, color);
    else if (p.look === 'case') add(boxBetween(lo, hi, material(color)), .14, color);
    else add(boxBetween(lo, hi, material(color)), p.kind === 'board' ? .42 : p.kind === 'wall' || p.kind === 'cutout' ? .8 : 1);

    // Where the part goes when the view is exploded: the same packed layout as the Hardware view (explodeOffsets in index.html).
    const offset = space === 'site' ? new T.Vector3() : fromBox(ex.of(p.ref)).sub(fromBox([0, 0, 0]));

    const top = desk && space !== 'site' ? new T.Vector3(centreAt.x, centreAt.y + size.y / 2, centreAt.z) : new T.Vector3(centreAt.x, centreAt.y, centreAt.z + size.z / 2);
    const title = p.name && p.name !== p.ref ? `${p.ref} · ${p.name}` : p.ref;
    const entry = { id: v.parts.length + 1, wref: [p.ref], name: title, cat: `${KIND[p.kind]} · ${p.src} ${(SOURCE[p.src] || SOURCE['est.']).label}`, spec: p.sizeText, obj: g, anchor: top.toArray(), measured: p, space, offset, fills };
    g.traverse(o => { if (o.isMesh) { o.userData.part = entry; v.pick.push(o); } });
    v.parts.push(entry);
    const terminals = new Map(Object.entries(p.terminals).map(([n, q]) => [n, conv(q)]));
    for (const q of terminals.values()) { const dot = new T.Mesh(new T.SphereGeometry(space === 'site' ? .45 : .055, 8, 6), new T.MeshBasicMaterial({ color: 0xd9b24a })); dot.position.copy(q); g.add(dot); }
    v.byRef.set(p.ref, { entry, terminals, raw: p.terminals, space });
  }
  // Resistors and capacitors sit on their wires (set there by frame() once the wires are routed), not in the block that holds them.
  v.model = wireModel(KEY[id]); // the wires, with the passives split out (index.html)
  const PV = PASSIVES[KEY[id]], block = PV && d.parts.find(p => p.ref === PV.block);
  for (const p of d.parts) if (p !== block || PV.keep) addPart(p, 'box');
  v.bodies = new Map();
  for (const s of block ? passiveList(KEY[id]) : []) {
    const g = new T.Group(); g.visible = false; group.add(g);
    const mesh = new T.Mesh(new T.CylinderGeometry(s.body.r, s.body.r, s.body.len, 16), material(SOURCE['est.'].color)); mesh.userData.base = 1; g.add(mesh, edgesOf(mesh, 0x64748b, .75));
    const entry = { id: v.parts.length + 1, wref: [s.ref], kind: 'cable', onWire: true, off: true, name: `${s.ref} · ${s.value} · ${s.short}`, cat: `On its wire · est. ${SOURCE['est.'].label}`, spec: s.role, obj: g, anchor: [0, 0, 0], space: 'box', offset: new T.Vector3(), fills: [mesh],
      measured: { ref: s.ref, name: `${s.value} · ${s.short}`, kind: block.kind, src: 'est.', terminals: {}, register: block.register || [], datasheets: block.datasheets || [], sizeText: 'Drawn on its wire, smaller than real (not to scale)', note: s.role + '.' + (s.note ? ` ${s.value}: ${s.note}.` : '') + ' Where it sits along the wire is illustrative.' } };
    mesh.userData.part = entry; v.pick.push(mesh); v.parts.push(entry); v.bodies.set(s.ref, { entry, body: s.body });
  }
  for (const p of d.external) addPart(p, 'box');

  /* relay: mast and tripod at true height */
  if (d.site) {
    const m = d.site.mast, g = new T.Group(); group.add(g);
    const steel = () => material(0x8c949e);
    v.mast = g;
    g.add(rod(fromSite([0, 0, 0]), fromSite([0, m.maxH, 0]), m.dia / 2 * S, steel()));
    for (const deg of [-90, 30, 150]) { const a = deg * Math.PI / 180, foot = [Math.cos(a) * m.legSpread / 2, 8, Math.sin(a) * m.legSpread / 2]; g.add(rod(fromSite([0, m.legTop, 0]), fromSite(foot), 1.1, steel())); }
    const ground = new T.Mesh(new T.CircleGeometry(80, 64), material(0x7f8da3, .12)); ground.rotation.x = -Math.PI / 2; ground.position.copy(fromSite([0, 0, 0])); group.add(ground);
    const spec = `≈ ${mm(m.minH / 1000)}–${mm(m.maxH / 1000)} m`;
    const entry = { id: 0, name: 'Mast · 3 m tripod (C-stand)', cat: `${KIND.site} · ${m.src} ${SOURCE[m.src].label}`, spec, obj: g, anchor: fromSite([0, 2100, 20]).toArray(), measured: { ref: 'mast', name: 'C-stand tripod', kind: 'site', src: m.src, sizeText: spec, register: m.register, datasheets: [], terminals: {}, note: m.note }, space: 'site', offset: new T.Vector3(), fills: [] };
    g.traverse(o => { if (o.isMesh) { o.userData.part = entry; v.pick.push(o); } });
    for (const p of d.site.parts) addPart(p, 'site');
    entry.id = v.parts.length + 1; v.parts.push(entry);
  }

  /* dimension lines */
  function dimension(a, b, tick, text, parent, site) {
    const g = new T.Group(), t = tick.clone().multiplyScalar(site ? 2.5 : .35);
    const pts = [a, b, a.clone().add(t), a.clone().sub(t), b.clone().add(t), b.clone().sub(t)];
    g.add(new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), lineMat(0x1e88e5)));
    parent.add(g);
    const label = el('div', 'm-dim', text); overlay.append(label);
    v.dims.push({ g, label, at: a.clone().add(b).multiplyScalar(.5), site });
  }
  const o = d.box.outside, i = d.box.inside, W = wall, front = IH + lid, off = 11, near = desk ? -floor : front;
  const across = dirOf([0, 1, 0]), along = dirOf([1, 0, 0]);
  dimension(fromBox([-W, IW + W + off, near]), fromBox([IL + W, IW + W + off, near]), across, `outside ${mm(o[0])}`, group);
  dimension(fromBox([-W - off, -W, near]), fromBox([-W - off, IW + W, near]), along, `outside ${mm(o[1])}`, group);
  dimension(fromBox([-W - off, IW + W, -floor]), fromBox([-W - off, IW + W, front]), along, `outside ${mm(o[2])}`, group);
  dimension(fromBox([0, -W - off, IH]), fromBox([IL, -W - off, IH]), across, `inside ${mm(i[0])}`, group);
  dimension(fromBox([IL + W + off, 0, IH]), fromBox([IL + W + off, IW, IH]), along, `inside ${mm(i[1])}`, group);
  dimension(fromBox([IL + W + off, 0, 0]), fromBox([IL + W + off, 0, IH]), along, `inside ${mm(i[2])}`, group);
  if (d.site) for (const s of d.site.dims) dimension(fromSite(s.a), fromSite(s.b), s.a[0] === s.b[0] ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0), s.label, group, true);

  /* connections */
  let colour = 0;
  d.nets.forEach((net, index) => {
    // The same colours by use as the 3D model's wires (index.html netColor): black ground, red supply, one colour per signal job.
    const color = typeof netColor === 'function' ? netColor(net) : net.kind === 'power' ? POWER_COLORS[net.rail] : net.kind === 'rf' ? RF_COLOR : NET_COLORS[colour++ % NET_COLORS.length];
    const g = new T.Group(); group.add(g);
    const label = el('button', 'm-net', net.label); label.type = 'button'; label.style.borderColor = hex(color); overlay.append(label);
    const n = { net, index, color, g, label, tubes: [], at: new T.Vector3(), m: v.model };
    label.onclick = () => { if (sel) select(sel); current.net = current.net === n ? null : n; current.stale = true; wiresChanged(); netInfo(current.net); };
    for (const w of v.model.wires) if (w.n === net) {
      const tube = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color, transparent: true }));
      tube.renderOrder = 5; g.add(tube); n.tubes.push({ from: w.a, to: w.b, via: w.route, tube, w });
    }
    v.nets.push(n);
  });
  // A connection through a resistor or capacitor is two tubes (one each side, in its net's colour) routed as one wire.
  const tubes = v.nets.flatMap(n => n.tubes);
  for (const c of v.model.comps) { const b = v.bodies.get(c.ref), [ta, tb] = ['.a', '.b'].map(e => tubes.find(t => t.from === c.ref + e || t.to === c.ref + e)); Object.assign(ta, { mate: tb, body: b.body, entry: b.entry }); tb.mateOf = ta; }
  v.IH = IH; v.IL = IL; v.IW = IW; v.lidDir = lidDir; v.board = v.parts.find(p => p.measured.kind === 'board');
  return v;
}
const view = id => views[id] || (views[id] = build(id));

/* ---------- connections: routed above the parts, following them when exploded ---------- */
const endOf = (v, key) => { const cut = key.indexOf('.'), part = v.byRef.get(key.slice(0, cut)), name = key.slice(cut + 1); return { part, at: part.terminals.get(name), raw: part.raw[name], moved: part.entry.offset.clone().multiplyScalar(sep) }; };
function route(v, n, inner) {
  let longest = -1;
  for (const t of n.tubes) {
    if (t.mateOf || !t.tube.visible && !t.mate?.tube.visible) continue; // wires not on show are not routed
    const a = endOf(v, t.from), b = endOf(v, (t.mate || t).to);
    const A = a.at.clone().add(a.moved), B = b.at.clone().add(b.moved);
    let points, radius = n.net.kind === 'power' ? .055 : .04;
    if (t.via) {
      const conv = v.d.site ? v.fromSite : v.fromBox;
      points = [A, ...t.via.map(conv), B];
      radius = v.d.site ? (farView() ? .9 : .3) : .12; // cables drawn thicker when the whole tower is in view
    } else if (a.part.space === 'site') {
      points = [A, A.clone().lerp(B, .5).add(new T.Vector3(0, 1.5, 0)), B]; // a short lead on the ground
    } else {
      // Inside the case: routed together with every other wire by routeHarness (index.html), so none overlap.
      // Wires between parts under the board stay below its underside, wherever the board has moved.
      const ceil = v.board ? v.fromBox([0, 0, v.board.measured.pos[2]]).dot(v.lidDir) + v.board.offset.dot(v.lidDir) * sep : Infinity;
      inner.push({ t, a: A, b: B, net: n.index, ceil, radius, r: radius, id: t.w.k, first: !!t.body, body: t.body });
      continue;
    }
    const curve = new T.CatmullRomCurve3(points, false, 'centripetal');
    t.tube.geometry.dispose();
    t.tube.geometry = new T.TubeGeometry(curve, t.via ? 120 : 40, radius, 6);
    const length = curve.getLength();
    if (length > longest) { longest = length; n.at.copy(curve.getPointAt(t.via ? .5 : .62)); }
  }
}
// A net reaches a part when one of its wires does, through a resistor or capacitor too.
const touches = (n, ref) => n.tubes.some(t => n.m.chains[t.w.ch].reach.includes(ref));

/* ---------- information panel ---------- */
function panel(title, category, ...nodes) {
  info.innerHTML = '';
  info.append(el('h2', '', title), el('div', 'c', category), ...nodes.filter(Boolean));
  info.scrollTop = 0;
}
const para = text => el('p', '', text);
function links(title, urls) {
  const box = el('div', 'source-info'); box.append(el('b', '', title));
  if (!urls.length) box.append(para('No datasheet link in the register. Measure the part and record its shop listing.'));
  for (const url of urls) { const a = el('a', '', url.replace(/^https?:\/\/(www\.)?/, '').replace(/^(.{34}).{6,}(.{22})$/, '$1…$2')); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.append(a); }
  return box;
}
function netList(title, nets) {
  if (!nets.length) return null;
  const box = el('div', 'source-info'); box.append(el('b', '', title));
  for (const n of nets) { const row = el('p', 'm-row', n.net.label); row.style.borderColor = hex(n.color); box.append(row); }
  return box;
}
function showMeasuredInfo(p) {
  const v = view(activeNode), d = v.d;
  if (!p) {
    panel(`${d.name} · measured`, `${d.box.ip ? d.box.ip + ' · ' : ''}true scale · ${data.generated}`,
      para(`Case ${d.box.outside.join(' × ')} mm outside, ${d.box.inside.join(' × ')} mm inside (${d.box.note}).`),
      para('Select a part to see its size, where the size came from, its datasheet and its connections. Point at a part (or pick a label mode in the control bar) to see its label with its wires; click a wire to follow it. Drawings shows the schematic, the layout drawing this view is built from, and the circuit simulation.'),
      netList('Design notes', []), notes(d.notes));
    return;
  }
  const q = p.measured, mark = SOURCE[q.src] || SOURCE['est.'];
  const rows = el('div', 'source-info');
  const drawn = !q.dim ? null : p.space === 'site' ? `Drawn ${mm(q.dim[0])} mm wide, ${mm(q.dim[1])} mm high, ${mm(q.dim[2])} mm deep.` : `Drawn ${mm(q.dim[0])} × ${mm(q.dim[1])} mm, ${mm(q.dim[2])} mm high.`;
  rows.append(...[el('b', '', 'Size'), para(q.sizeText), drawn && para(drawn), para(`Source: ${q.src} ${mark.label}`)].filter(Boolean));
  if (q.cell) rows.append(para(`Cell inside: IFR18650, Ø ${q.cell.dia} × ${q.cell.len} mm, ${q.cell.src} datasheet.`));
  if (q.note) rows.append(para(q.note));
  const reg = el('div', 'source-info'); reg.append(el('b', '', 'Parts register'));
  for (const r of q.register) reg.append(para(`${r.ref}: ${r.item}. Size ${r.size} (${r.sizeSource}).`));
  panel(p.name, p.cat, rows, pinTable(v.model, [q.ref]), reg, links('Datasheet', q.datasheets));
}
function notes(list) {
  const box = el('div', 'source-info'); box.append(el('b', '', 'Layout notes'));
  for (const n of list) box.append(para(n));
  return box;
}
function netInfo(n) {
  if (!n) return showMeasuredInfo(null);
  const ends = el('div', 'source-info'); ends.append(el('b', '', 'Runs between'));
  for (const { w } of n.tubes) ends.append(para(`${n.m.names[w.ra]} · ${pinName(w.ta)} → ${n.m.names[w.rb]} · ${pinName(w.tb)}`));
  const coax = current.d.site && n.net.kind === 'rf' ? current.d.site.coax : null;
  panel(n.net.label, n.net.kind === 'power' ? `Power · ${n.net.rail}` : n.net.kind === 'rf' ? 'Radio feed' : `Signal ${n.net.signal}`, ends,
    coax && para(`Coax: ${coax.register[0].item}, ${coax.length / 1000} m. Run drawn ≈ ${(coax.drawnLength / 1000).toFixed(1)} m.`), coax && links('Cable datasheet', coax.datasheets),
    para('Wire routes are illustrative. Terminal positions are not footprints: follow each board’s silkscreen.'));
}

// Relay viewpoints away from the box (antenna, battery case, whole tower) show the tower's dimensions and thicker cables.
const farView = () => !!current?.d.site && !['box', 'inside'].includes(currentVp());

/* ---------- screen labels ---------- */
const projected = new T.Vector3();
function place(label, at, W, H, taken) {
  projected.copy(at).project(cam);
  if (projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) { label.style.display = 'none'; return; }
  label.style.display = '';
  const w = label.offsetWidth, h = label.offsetHeight;
  let x = (projected.x * .5 + .5) * W - w / 2, y = (-projected.y * .5 + .5) * H - h / 2;
  // Nudge down, then up, until the label is clear of the ones already placed.
  const hits = yy => taken.some(r2 => x < r2[0] + r2[2] && r2[0] < x + w && yy < r2[1] + r2[3] && r2[1] < yy + h);
  for (let step = 1, y0 = y; hits(y) && step <= 36; step++) y = y0 + (step % 2 ? 1 : -1) * Math.ceil(step / 2) * (h + 1);
  taken.push([x, y, w, h]);
  label.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}

/* ---------- hooks called by index.html ---------- */
window.Measured = {
  views, options,
  apply(id) {
    const on = viewKind[id] === 'measured';
    Object.values(views).forEach(v => { v.group.visible = false; });
    app.classList.toggle('measured-mode', on);
    overlay.hidden = toggles.hidden = legend.hidden = !on;
    if (!on) { current = null; cam.far = 300; return; }
    const v = current = view(id);
    v.group.visible = true; v.stale = true; v.net = null; v.sel = undefined; v.look = -1;
    for (const other of Object.values(views)) for (const x of [...other.dims, ...other.nets]) x.label.hidden = other !== v;
    root.visible = relayRoot.visible = consoleRoot.visible = wall.visible = floor.visible = false;
    activeParts = v.parts; activePick = v.pick; renderPartList(activeParts);
    for (const p of v.parts) { p.li.children[2].textContent = p.measured.src; p.li.title = (SOURCE[p.measured.src] || SOURCE['est.']).label; }
    // One label per part: its wires are listed inside it (shown on hover or selection); a chip follows that wire.
    // Parts of the same kind (H1–H4, BT1-A–C) share one label, listed as a range.
    const kinds = new Map();
    for (const p of v.parts) { const k = (p.measured?.name || '').replace(/ [A-Z]$/, ''); if (k && p.measured.ref !== k) (kinds.get(k) || kinds.set(k, []).get(k)).push(p); }
    for (const [k, g] of kinds) if (g.length > 1) {
      const refs = g.map(q => q.measured.ref); let n = 0; while (refs.every(r => r[n] === refs[0][n])) n++;
      g[0].members = g; g.slice(1).forEach(q => { q.groupLead = g[0]; });
      g[0].tag.querySelector('.nm').textContent = `${refs[0]}–${refs[refs.length - 1].slice(Math.min(n, refs[0].length - 1))} · ${k} ×${g.length}`; g[0].tag.title = refs.join(', ');
    }
    for (const p of v.parts) {
      p.chips = []; if (!p.measured?.ref || !p.tag || p.groupLead) continue; const refs = (p.members || [p]).map(q => q.measured.ref), more = el('span', 'more');
      for (const n of v.nets) if (refs.some(ref => touches(n, ref))) {
        const c = el('button', 'chip', n.net.label); c.type = 'button'; c.style.borderLeftColor = hex(n.color); c.dataset.kind = n.net.kind;
        c.onclick = e => { e.stopPropagation(); if (sel) select(sel); current.net = current.net === n ? null : n; current.stale = true; wiresChanged(); netInfo(current.net); };
        more.append(c); p.chips.push(c);
      }
      if (p.chips.length) p.tag.append(more);
    }
    $('#lid').style.display = $('#guard').style.display = 'none';
    $('#cap').style.display = ''; $('#light-legend').hidden = $('#relay-status').hidden = true;
    $('#node-subtitle').textContent = `True-scale view (1 unit = 10 mm) · case ${v.d.box.outside.join(' × ')} mm outside`;
    cam.far = 4000; showMeasuredInfo(null);
  },
  // Parts at a separation (for framing a viewpoint), the case outline, and a redraw after a viewpoint change.
  place(s) { if (current) { current.parts.forEach(p => p.onWire || p.obj.position.copy(p.offset).multiplyScalar(s)); current.group.updateMatrixWorld(true); } },
  shell() { return current ? current.outerBox.clone() : new T.Box3(); },
  stale() { if (current) current.stale = true; },
  info: showMeasuredInfo,
  page: setPage,
  pages: (id, kind) => pagesOf(KEY[id] || id, kind),
  frame() {
    const v = current; if (!v) return;
    if (v.sel !== sel) { v.sel = sel; if (sel) v.net = null; v.look = -1; }
    // Which wires show: the Wires control, the selected part (its wires through a resistor or capacitor too) or net, the wire
    // types ticked in the legend, and a pin row pointed at in the info panel (index.html wireState). Only those are routed.
    if (v.look !== wireVer) {
      v.look = wireVer;
      const st = wireState(v.model, sel?.wref, v.net?.net.id); let key = '';
      for (const n of v.nets) for (const t of n.tubes) { const s = st[t.w.k]; key += s ? 1 : 0; t.s = s; t.tube.visible = s > 0; t.tube.material.opacity = s === 1 ? .12 : 1; }
      for (const { entry: p } of v.bodies.values()) { p.off = !v.model.chains[p.wref[0]].ks.some(k => st[k] > 0); p.obj.visible = !p.off; } // shown with their wire
      showWireLegend(st.any);
      // Parts the selection's wires do not reach fade, as in the 3D model view (index.html fadeParts).
      for (const p of v.parts) p.faded = st.focus && st.reach.size > 0 && p !== sel && Array.isArray(p.wref) && !p.wref.some(r => st.reach.has(r));
      if (key !== v.shown) { v.shown = key; v.stale = true; }
    }
    // The wires followed their pins without a full route while the parts moved: route them in full now they have settled.
    if (v.routeCache?.quick && !wiresMoving()) v.stale = true;
    const moved = Math.abs(sep - v.drawnSep) > .0005;
    if (moved) { v.parts.forEach(p => p.onWire || p.obj.position.copy(p.offset).multiplyScalar(sep)); v.drawnSep = sep; }
    if (moved || v.stale) {
      const inner = [];
      for (const n of v.nets) route(v, n, inner);
      if (inner.length) routeHarness(inner, v.lidDir, Math.max(...inner.map(w => w.radius)), v.routeCache || (v.routeCache = {})).forEach((w, i) => { const t = inner[i].t, lay = (q, p) => { q.tube.geometry.dispose(); q.tube.geometry = wireTube(p, inner[i].radius, 6); }; if (t.body) { lay(t, w.halves[0]); lay(t.mate, w.halves[1]); seatBody(t.entry.obj, w); } else lay(t, w); });
      v.stale = false;
    }
    // Up close, the mast behind the box is faded so the inside of the box stays readable.
    v.mast?.traverse(o => { if (!o.isMesh) return; const solid = farView(); if (o.material.transparent === solid) { o.material.transparent = !solid; o.material.depthWrite = solid; o.material.needsUpdate = true; } o.material.opacity = solid ? 1 : .14; });
    // X-ray: parts turn glassy and the wires show through them.
    for (const p of v.parts) for (const mesh of p.fills) { const o = mesh.userData.base * (1 - .65 * xr) * (p.faded ? .15 : 1), tr = o < 1; if (mesh.material.transparent !== tr) { mesh.material.transparent = tr; mesh.material.needsUpdate = true; } mesh.material.opacity = o; mesh.material.depthWrite = o >= .5; }
    for (const n of v.nets) for (const t of n.tubes) t.tube.material.depthTest = xr < .5 || t.s === 1;
    cam.updateMatrixWorld();
    const W = stage.clientWidth, H = stage.clientHeight, taken = [], narrow = W < 620;
    const tower = farView();
    for (const x of v.dims) { x.g.visible = options.dims && (tower || !x.site); const show = options.dims && (x.site ? tower : !tower); x.label.style.display = show ? '' : 'none'; if (show) place(x.label, x.at, W, H, taken); }
    // Wire labels now sit inside each part's label (see apply), so the old floating ones stay hidden.
    for (const n of v.nets) n.label.style.display = 'none';
  }
};
})();
