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
const ANGLES = { wall: [.42, 1.2], mast: [.5, 1.3], desk: [.45, .82] };

const V = (a) => new T.Vector3(...a);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const mm = v => (Math.round(v * 10) / 10).toString();
const hex = c => '#' + c.toString(16).padStart(6, '0');

/* ---------- interface ---------- */
const app = $('#app'), nav = $('#inspection-nav'), ctl = $('#ctl');
const overlay = el('div'); overlay.id = 'm-overlay'; overlay.hidden = true; stage.insertBefore(overlay, $('#tags'));
const focusSeg = el('div', 'seg'); focusSeg.id = 'm-focus'; focusSeg.hidden = true; focusSeg.setAttribute('aria-label', 'Measured view framing');
for (const [id, text] of [['box', 'Box'], ['all', 'Whole device']]) { const b = el('button', '', text); b.type = 'button'; b.dataset.mfocus = id; focusSeg.append(b); }
nav.insertBefore(focusSeg, $('#nav-hint'));
const toggles = el('span'); toggles.id = 'm-toggles'; toggles.hidden = true;
const options = { dims: true, links: true, power: false };
for (const [key, text] of [['dims', 'Dimensions'], ['links', 'Connections'], ['power', 'Power nets']]) {
  const label = el('label', 'chk'), input = el('input'); input.type = 'checkbox'; input.checked = options[key]; input.id = 'm-' + key;
  input.onchange = () => { options[key] = input.checked; if (current) current.stale = true; };
  label.append(input, document.createTextNode(text)); toggles.append(label);
}
ctl.insertBefore(toggles, $('#rv'));
const legend = el('div'); legend.id = 'm-legend'; legend.hidden = true; legend.setAttribute('aria-label', 'Size source colours');
for (const [mark, s] of Object.entries(SOURCE)) { const item = el('span'), dot = el('i'); dot.style.background = hex(s.color); item.append(dot, document.createTextNode(`${mark === 'est.' ? '' : mark + ' '}${s.label}`)); legend.append(item); }
$('#cap').append(legend);
$('#view-tabs [data-view="measured"]').hidden = false;

/* ---------- layout drawing viewer: the team's *-layout.drawio pages, exported to references/drawings ---------- */
const drawings = window.KALASAG_DRAWINGS?.devices || {};
const drawBtn = el('button', 'ghost', 'Layout drawing'); drawBtn.type = 'button'; drawBtn.id = 'm-drawing'; drawBtn.hidden = true; drawBtn.title = 'Show the layout drawing this view is built from';
nav.insertBefore(drawBtn, $('#nav-hint'));
const dv = el('div'); dv.id = 'drawing-view'; dv.hidden = true; dv.setAttribute('role', 'dialog'); dv.setAttribute('aria-modal', 'true'); dv.setAttribute('aria-label', 'Layout drawing');
dv.innerHTML = '<div class="dv-bar"><b></b><div class="dv-pages"></div><div class="dv-tools"><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="fit">Fit</button><button type="button" data-z="in" aria-label="Zoom in">+</button><a target="_blank" rel="noopener">Open full size</a><button type="button" class="dv-close" aria-label="Close drawing">×</button></div></div><div class="dv-stage"><img alt="" draggable="false"></div><p class="dv-src"></p>';
stage.append(dv);
const dvImg = dv.querySelector('img'), dvStage = dv.querySelector('.dv-stage'), dz = { s: 1, x: 0, y: 0 }, dvPts = new Map();
let dvList = [], dvPinch = 0;
const dvApply = () => { dvImg.style.transform = `translate(${dz.x}px,${dz.y}px) scale(${dz.s})`; };
function dvFit() { const W = dvStage.clientWidth, H = dvStage.clientHeight, w = dvImg.naturalWidth || 1, h = dvImg.naturalHeight || 1; dz.s = Math.min(W / w, H / h) * .96; dz.x = (W - w * dz.s) / 2; dz.y = (H - h * dz.s) / 2; dvApply(); }
function dvZoom(f, cx = dvStage.clientWidth / 2, cy = dvStage.clientHeight / 2) { const s = clamp(dz.s * f, .1, 8); dz.x = cx - (cx - dz.x) * s / dz.s; dz.y = cy - (cy - dz.y) * s / dz.s; dz.s = s; dvApply(); }
function dvShow(i) {
  const d = dvList[i]; dvImg.onload = dvFit; dvImg.src = d.file; dvImg.alt = d.title; dv.querySelector('a').href = d.file;
  dv.querySelector('.dv-src').textContent = `${d.source} · page ${d.page}, “${d.title}” · exported ${window.KALASAG_DRAWINGS.generated}. Drag to move, wheel or pinch to zoom, Esc to close.`;
  dv.querySelectorAll('.dv-pages button').forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-pressed', String(j === i)); });
}
function openDrawing() {
  const key = KEY[activeNode]; dvList = drawings[key] || []; if (!dvList.length) return;
  dv.querySelector('b').textContent = `${data.devices[key].name} · layout drawing`;
  const pages = dv.querySelector('.dv-pages'); pages.innerHTML = '';
  dvList.forEach((d, i) => { const b = el('button', '', `${i + 1}. ${d.title}`); b.type = 'button'; b.onclick = () => dvShow(i); pages.append(b); });
  dv.hidden = false; dvShow(current?.focus === 'all' ? Math.max(0, dvList.findIndex(d => /in use/i.test(d.title))) : 0); dv.querySelector('.dv-close').focus();
}
const closeDrawing = () => { dv.hidden = true; drawBtn.focus(); };
drawBtn.onclick = openDrawing; dv.querySelector('.dv-close').onclick = closeDrawing;
dv.querySelector('.dv-tools').addEventListener('click', e => { const z = e.target.closest('[data-z]')?.dataset.z; if (z === 'fit') dvFit(); else if (z) dvZoom(z === 'in' ? 1.25 : .8); });
addEventListener('keydown', e => { if (!dv.hidden && e.key === 'Escape') { e.stopPropagation(); closeDrawing(); } }, true);
dvStage.addEventListener('wheel', e => { e.preventDefault(); const r = dvStage.getBoundingClientRect(); dvZoom(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
dvStage.addEventListener('pointerdown', e => { dvStage.setPointerCapture(e.pointerId); dvPts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (dvPts.size === 2) { const [a, b] = [...dvPts.values()]; dvPinch = Math.hypot(a.x - b.x, a.y - b.y); } });
dvStage.addEventListener('pointermove', e => {
  const p = dvPts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (dvPts.size === 2) { const [a, b] = [...dvPts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = dvStage.getBoundingClientRect(); if (dvPinch > 2) dvZoom(d / dvPinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top); dvPinch = d; dz.x += dx / 2; dz.y += dy / 2; }
  else { dz.x += dx; dz.y += dy; }
  dvApply();
});
for (const t of ['pointerup', 'pointercancel']) dvStage.addEventListener(t, e => dvPts.delete(e.pointerId));
addEventListener('resize', () => { if (!dv.hidden) dvFit(); });

/* ---------- scene building ---------- */
const views = {};
let current = null;

function build(id) {
  const d = data.devices[KEY[id]];
  const [IL, IW, IH] = d.box.inside, { wall, floor, lid } = d.box;
  const group = new T.Group(); group.visible = false; scene.add(group);
  const v = { id, d, group, parts: [], pick: [], byRef: new Map(), nets: [], dims: [], state: {}, focus: 'box', base: null, pan: 0, stale: true, sel: undefined, net: null, drawnSep: -1 };

  // Box coordinates: x left to right, y top wall to bottom wall, z floor to lid. Wall and mast boxes stand
  // upright with the lid toward the viewer; the console lies on the desk with the lid up.
  const desk = d.mount === 'desk';
  const fromBox = p => desk ? new T.Vector3((p[0] - IL / 2) * S, (p[2] - IH / 2) * S, (p[1] - IW / 2) * S) : new T.Vector3((p[0] - IL / 2) * S, (IW / 2 - p[1]) * S, (p[2] - IH / 2) * S);
  const centre = d.site ? d.site.boxCentre : [0, 0, 0];
  const fromSite = p => new T.Vector3((p[0] - centre[0]) * S, (p[1] - centre[1]) * S, (p[2] - centre[2]) * S);
  const dirOf = q => fromBox(q).sub(fromBox([0, 0, 0])).normalize();
  const lidDir = dirOf([0, 0, 1]);
  const WALL = { top: [0, -1, 0], bottom: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0] };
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

    // Where the part goes when the view is exploded.
    const offset = new T.Vector3();
    if (p.kind === 'lid') offset.copy(lidDir).multiplyScalar(11);
    else if (p.kind === 'board' || p.kind === 'onboard') offset.copy(lidDir).multiplyScalar(5.5);
    else if (p.kind === 'wall' || p.kind === 'cutout') offset.copy(dirOf(WALL[p.wallSide])).multiplyScalar(2.5);

    const top = desk && space !== 'site' ? new T.Vector3(centreAt.x, centreAt.y + size.y / 2, centreAt.z) : new T.Vector3(centreAt.x, centreAt.y, centreAt.z + size.z / 2);
    const title = p.name && p.name !== p.ref ? `${p.ref} · ${p.name}` : p.ref;
    const entry = { id: v.parts.length + 1, name: title, cat: `${KIND[p.kind]} · ${p.src} ${(SOURCE[p.src] || SOURCE['est.']).label}`, spec: p.sizeText, obj: g, anchor: top.toArray(), measured: p, space, offset, fills };
    g.traverse(o => { if (o.isMesh) { o.userData.part = entry; v.pick.push(o); } });
    v.parts.push(entry);
    const terminals = new Map(Object.entries(p.terminals).map(([n, q]) => [n, conv(q)]));
    for (const q of terminals.values()) { const dot = new T.Mesh(new T.SphereGeometry(space === 'site' ? .45 : .055, 8, 6), new T.MeshBasicMaterial({ color: 0xd9b24a })); dot.position.copy(q); g.add(dot); }
    v.byRef.set(p.ref, { entry, terminals, raw: p.terminals, space });
  }
  for (const p of d.parts) addPart(p, 'box');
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
    const color = net.kind === 'power' ? POWER_COLORS[net.rail] : net.kind === 'rf' ? RF_COLOR : NET_COLORS[colour++ % NET_COLORS.length];
    const g = new T.Group(); group.add(g);
    const label = el('button', 'm-net', net.label); label.type = 'button'; label.style.borderColor = hex(color); overlay.append(label);
    const n = { net, index, color, g, label, tubes: [], at: new T.Vector3() };
    label.onclick = () => { if (sel) select(sel); current.net = current.net === n ? null : n; current.stale = true; netInfo(current.net); };
    for (const [from, to, via] of net.links) {
      const tube = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color, transparent: true }));
      tube.renderOrder = 5; g.add(tube); n.tubes.push({ from, to, via, tube });
    }
    v.nets.push(n);
  });
  v.IH = IH; v.IL = IL; v.IW = IW; v.lidDir = lidDir;
  return v;
}
const view = id => views[id] || (views[id] = build(id));

/* ---------- connections: routed above the parts, following them when exploded ---------- */
const endOf = (v, key) => { const cut = key.indexOf('.'), part = v.byRef.get(key.slice(0, cut)), name = key.slice(cut + 1); return { part, at: part.terminals.get(name), raw: part.raw[name], moved: part.entry.offset.clone().multiplyScalar(sep) }; };
function route(v, n) {
  let longest = -1;
  for (const t of n.tubes) {
    const a = endOf(v, t.from), b = endOf(v, t.to);
    const A = a.at.clone().add(a.moved), B = b.at.clone().add(b.moved);
    let points, radius = n.net.kind === 'power' ? .055 : .04;
    if (t.via) {
      const conv = v.d.site ? v.fromSite : v.fromBox;
      points = [A, ...t.via.map(conv), B];
      radius = v.d.site ? (v.focus === 'box' ? .3 : .9) : .12; // cables drawn thicker in the tower framing
    } else if (a.part.space === 'site') {
      points = [A, A.clone().lerp(B, .5).add(new T.Vector3(0, 1.5, 0)), B]; // a short lead on the ground
    } else {
      // Rise above both ends, cross, and drop. The small step per net keeps parallel wires apart.
      const za = a.raw[2], zb = b.raw[2], under = Math.max(za, zb) < 15;
      const top = under ? Math.max(za, zb) + 2 + (n.index % 4) * .5 : Math.min(v.IH - 1, Math.max(za, zb) + 2.5 + (n.index % 9) * 1.1);
      const lift = (p, raw) => p.clone().addScaledVector(v.lidDir, (top - raw) * S);
      const A2 = lift(A, za), B2 = lift(B, zb);
      points = [A, A2, A2.clone().lerp(B2, .5), B2, B];
    }
    const curve = new T.CatmullRomCurve3(points, false, 'centripetal');
    t.tube.geometry.dispose();
    t.tube.geometry = new T.TubeGeometry(curve, t.via ? 120 : 40, radius, 6);
    const length = curve.getLength();
    if (length > longest) { longest = length; n.at.copy(curve.getPointAt(t.via ? .5 : .62)); }
  }
}
const touches = (n, ref) => n.net.links.some(([a, b]) => a.startsWith(ref + '.') || b.startsWith(ref + '.'));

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
      para('Select a part to see its size, where the size came from, its datasheet and its connections. Point at a part (or pick a label mode in the control bar) to see its label with its wires; click a wire to follow it. Layout drawing shows the team’s drawing this view is built from.'),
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
  panel(p.name, p.cat, rows, netList('Connections', v.nets.filter(n => touches(n, q.ref))), reg, links('Datasheet', q.datasheets));
}
function notes(list) {
  const box = el('div', 'source-info'); box.append(el('b', '', 'Layout notes'));
  for (const n of list) box.append(para(n));
  return box;
}
function netInfo(n) {
  if (!n) return showMeasuredInfo(null);
  const ends = el('div', 'source-info'); ends.append(el('b', '', 'Runs between'));
  for (const [a, b] of n.net.links) ends.append(para(`${a.replace('.', ' ')} → ${b.replace('.', ' ')}`));
  const coax = current.d.site && n.net.kind === 'rf' ? current.d.site.coax : null;
  panel(n.net.label, n.net.kind === 'power' ? `Power · ${n.net.rail}` : n.net.kind === 'rf' ? 'Radio feed' : `Signal ${n.net.signal}`, ends,
    coax && para(`Coax: ${coax.register[0].item}, ${coax.length / 1000} m. Run drawn ≈ ${(coax.drawnLength / 1000).toFixed(1)} m.`), coax && links('Cable datasheet', coax.datasheets),
    para('Wire routes are illustrative. Terminal positions are not footprints: follow each board’s silkscreen.'));
}

/* ---------- camera ---------- */
function bounds(v, focus) {
  if (focus === 'box') return v.outerBox.clone().expandByScalar(1.6);
  const b = v.outerBox.clone();
  v.parts.forEach(p => b.union(new T.Box3().setFromObject(p.obj)));
  v.dims.filter(x => x.site).forEach(x => b.union(new T.Box3().setFromObject(x.g)));
  return b.expandByScalar(v.d.site ? 4 : 1.2);
}
// Distance that fits the bounds into the free part of the stage at the default viewing angle.
function fit(v) {
  const [th0, ph0] = ANGLES[v.d.mount], size = bounds(v, v.focus).getSize(new T.Vector3()), tan = Math.tan(cam.fov * Math.PI / 360);
  const halfH = (size.y * Math.sin(ph0) + size.z * Math.abs(Math.cos(ph0))) / 2, halfW = (size.x * Math.cos(th0) + size.z * Math.sin(th0)) / 2;
  return Math.max(halfH / (tan * (v.ratio || .7)), halfW / (tan * cam.aspect)) * 1.04 + size.z / 2;
}
function setFocus(focus) {
  const v = current; v.focus = focus; v.pan = 0; v.base = fit(v); rT = v.base * (1 + .35 * sepT);
  [thT, phT] = ANGLES[v.d.mount]; v.stale = true; syncFocus();
}
const syncFocus = () => focusSeg.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.mfocus === current.focus); b.setAttribute('aria-pressed', String(b.dataset.mfocus === current.focus)); });
focusSeg.addEventListener('click', e => { const b = e.target.closest('[data-mfocus]'); if (b) setFocus(b.dataset.mfocus); });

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
    overlay.hidden = focusSeg.hidden = toggles.hidden = legend.hidden = !on;
    drawBtn.hidden = !on || !(drawings[KEY[id]] || []).length; dv.hidden = true;
    if (!on) { current = null; cam.far = 300; return; }
    const v = current = view(id);
    v.group.visible = true; v.stale = true; v.net = null; v.sel = undefined;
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
        c.onclick = e => { e.stopPropagation(); if (sel) select(sel); current.net = current.net === n ? null : n; current.stale = true; netInfo(current.net); };
        more.append(c); p.chips.push(c);
      }
      if (p.chips.length) p.tag.append(more);
    }
    $('#lid').style.display = $('#guard').style.display = 'none';
    $('#relay-focus').hidden = $('#pan-control').hidden = $('#nav-hint').hidden = true;
    focusSeg.querySelector('[data-mfocus="all"]').textContent = v.d.site ? 'Whole tower' : 'Whole device';
    $('#cap').style.display = ''; $('#light-legend').hidden = $('#relay-status').hidden = true;
    $('#node-subtitle').textContent = `Measured view · true scale (1 unit = 10 mm) · case ${v.d.box.outside.join(' × ')} mm outside`;
    const s = v.state; v.focus = s.focus || 'box'; v.pan = s.pan || 0; v.zoom = s.zoom || 1; v.base = null;
    [thT, phT] = s.th === undefined ? ANGLES[v.d.mount] : [s.th, s.ph];
    syncFocus(); showMeasuredInfo(null);
  },
  save() { if (current && current.base) current.state = { th: thT, ph: phT, zoom: rT / current.base, focus: current.focus, pan: current.pan }; },
  resize(w, h) {
    const v = current; if (!v) return;
    cam.far = 4000;
    const rect = stage.getBoundingClientRect(), top = Math.max($('.ttl').getBoundingClientRect().bottom, nav.getBoundingClientRect().bottom) - rect.top + 6, bottom = ctl.getBoundingClientRect().top - rect.top - 6;
    v.ratio = clamp((bottom - top) / h, .25, 1);
    cam.setViewOffset(w, h, 0, -((top + bottom) / 2 - h / 2), w, h);
    cam.updateProjectionMatrix();
    const previous = v.base; v.base = fit(v);
    rT = previous ? rT * v.base / previous : v.base * v.zoom;
    if (!previous) r = rT;
  },
  // Turn a little to the side while separating, so the layers are seen apart.
  explode() { if (current && current.base) { rT = current.base * (1 + .35 * sepT); thT = ANGLES[current.d.mount][0] + .55 * sepT; } },
  reset() { setFocus('box'); },
  range() { const base = current?.base || 30; return [Math.max(3, base * .2), base * 4]; },
  pan(delta) { if (current) { const b = bounds(current, 'all'), c = bounds(current, current.focus).getCenter(new T.Vector3()); current.pan = clamp(current.pan + delta, b.min.y - c.y, b.max.y - c.y); } },
  info: showMeasuredInfo,
  target(out) { const v = current; if (!v) return; bounds(v, v.focus).getCenter(out); out.y += v.pan; if (v.focus === 'box') out.addScaledVector(v.lidDir, 4 * sep); },
  frame() {
    const v = current; if (!v) return;
    if (v.sel !== sel) { v.sel = sel; if (sel) v.net = null; v.stale = true; }
    const moved = Math.abs(sep - v.drawnSep) > .0005;
    if (moved) { v.parts.forEach(p => p.obj.position.copy(p.offset).multiplyScalar(sep)); v.drawnSep = sep; }
    const ref = sel?.measured?.ref;
    if (moved || v.stale) {
      for (const n of v.nets) {
        n.on = n.net.kind === 'power' ? options.power : options.links;
        n.focus = v.net ? v.net === n : ref ? touches(n, ref) : true;
        n.g.visible = n.on;
        if (n.on) route(v, n);
      }
      for (const p of v.parts) for (const c of p.chips || []) c.hidden = c.dataset.kind === 'power' ? !options.power : !options.links;
      v.stale = false;
    }
    // Up close, the mast behind the box is faded so the inside of the box stays readable.
    v.mast?.traverse(o => { if (!o.isMesh) return; const solid = v.focus !== 'box'; if (o.material.transparent === solid) { o.material.transparent = !solid; o.material.depthWrite = solid; o.material.needsUpdate = true; } o.material.opacity = solid ? 1 : .14; });
    // X-ray: parts turn glassy and the wires show through them.
    for (const p of v.parts) for (const mesh of p.fills) { const o = mesh.userData.base * (1 - .65 * xr), tr = o < 1; if (mesh.material.transparent !== tr) { mesh.material.transparent = tr; mesh.material.needsUpdate = true; } mesh.material.opacity = o; mesh.material.depthWrite = o >= .5; }
    for (const n of v.nets) for (const t of n.tubes) { t.tube.material.opacity = n.focus ? 1 : .08; t.tube.material.depthTest = xr < .5 || !n.focus; }
    cam.updateMatrixWorld();
    const W = stage.clientWidth, H = stage.clientHeight, taken = [], narrow = W < 620;
    const tower = v.d.site && v.focus === 'all', wide = v.focus === 'all';
    for (const x of v.dims) { x.g.visible = options.dims && (v.focus === 'all' || !x.site); const show = options.dims && (x.site ? tower : !tower); x.label.style.display = show ? '' : 'none'; if (show) place(x.label, x.at, W, H, taken); }
    // In the whole-device framing, or on a narrow screen, wire labels appear only for what is selected.
    // Wire labels now sit inside each part's label (see apply), so the old floating ones stay hidden.
    for (const n of v.nets) n.label.style.display = 'none';
  }
};
})();
