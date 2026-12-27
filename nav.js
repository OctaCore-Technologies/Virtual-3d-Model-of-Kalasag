/* Grouped navigation and the router. Top row: Devices · Real-world simulation · Multisim · Interfaces; the second row
   depends on the section. Routes are hash paths, pushed to the history so Back / Forward work and links can be shared:
     #/devices/<distress|relay|console>/<3d|measured|schematic|layout|current>[/<page>]
     #/simulation/<placement|control|dataflow>     #/multisim/<1–7>     #/interfaces/<survivor|dashboard>
   Old links (#distress, #relay, #console) still open that device's 3D model.
   Hidden sections: a section tab with the hidden attribute in index.html (Multisim and Interfaces, for now) is not shown,
   and its addresses open Devices instead. Its views and code stay; delete the attribute to show the section again.
   Uses the viewer's globals from index.html (switchNode, viewKind, activeNode) and the hooks in measured.js, deployment.js
   and current-flow.js. */
(function () {
'use strict';
const q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)];
const DEVICES = ['distress', 'relay', 'console'];
const VIEWS = {
  devices: ['3d', 'measured', 'schematic', 'layout', 'current'],
  simulation: ['placement', 'control', 'dataflow'],
  interfaces: ['survivor', 'dashboard'],
};
const circuits = window.KALASAG_SIMULATION?.circuits || [];
const app = q('#app');
const hidden = g => !!q(`#nav-groups [data-group="${g}"]`)?.hidden;

// Multisim: one button per sub-circuit.
const msSet = q('.nav-set[data-for="multisim"]');
circuits.forEach(c => {
  const b = document.createElement('button'); b.type = 'button'; b.dataset.view = String(c.n); b.textContent = String(c.n);
  b.title = `${c.n}. ${c.title}`; b.setAttribute('aria-label', `Sub-circuit ${c.n}: ${c.title}`); msSet.append(b);
});
if (window.Measured) q('.nav-views [data-view="measured"]').hidden = false;
if (!window.CurrentFlow) q('.nav-views [data-view="current"]').hidden = true;

// A hidden section's address opens Devices, where it was last.
function parse(hash) { const r = route(hash); return hidden(r.group) ? { ...last.devices } : r; }
function route(hash) {
  const h = decodeURIComponent((hash || '').replace(/^#/, ''));
  if (DEVICES.includes(h)) return { group: 'devices', device: h, view: '3d', page: 1 };
  const p = h.replace(/^\/+/, '').split('/');
  const page = n => Math.max(1, parseInt(n, 10) || 1);
  if (p[0] === 'simulation') return { group: 'simulation', view: VIEWS.simulation.includes(p[1]) ? p[1] : 'control' };
  if (p[0] === 'multisim') return { group: 'multisim', page: Math.min(page(p[1]), Math.max(1, circuits.length)) };
  if (p[0] === 'interfaces') return { group: 'interfaces', view: VIEWS.interfaces.includes(p[1]) ? p[1] : 'survivor' };
  const device = DEVICES.includes(p[1]) ? p[1] : 'distress';
  let view = VIEWS.devices.includes(p[2]) ? p[2] : '3d';
  if (view === 'measured' && !window.Measured || view === 'current' && !window.CurrentFlow) view = '3d';
  return { group: 'devices', device, view, page: page(p[3]) };
}
function format(r) {
  if (r.group === 'devices') return `/devices/${r.device}/${r.view}` + ((r.view === 'schematic' || r.view === 'layout') && r.page > 1 ? `/${r.page}` : '');
  if (r.group === 'multisim') return `/multisim/${r.page}`;
  return `/${r.group}/${r.view}`;
}

// The last route of each section, so a section tab returns to where it was.
const last = { devices: { group: 'devices', device: 'distress', view: '3d', page: 1 }, simulation: { group: 'simulation', view: 'control' }, multisim: { group: 'multisim', page: 1 }, interfaces: { group: 'interfaces', view: 'survivor' } };
let cur = null, shown = '';

function go(r, push = true) {
  const hash = '#' + format(r);
  if (location.hash !== hash) history[push ? 'pushState' : 'replaceState'](null, '', hash);
  apply(r);
}

function apply(r) {
  cur = r; last[r.group] = r;
  const page = window.Measured?.page;
  // What the stage shows: a device (and its view), the dashboard, or the site. switchNode runs only when that changes,
  // so moving between a device's 3D model and its Schematic keeps the camera where it was.
  let want;
  if (r.group === 'devices') want = `${r.device}:${r.view === 'measured' ? 'measured' : 'hardware'}`;
  else if (r.group === 'interfaces' && r.view === 'dashboard') want = 'console:dashboard';
  else if (r.group === 'simulation') want = 'site';
  else want = shown.startsWith('site') || shown === 'console:dashboard' || !shown ? 'distress:hardware' : shown; // Multisim and Survivor UI cover the stage
  if (want !== shown) {
    const site = want === 'site';
    if (!site) window.Site?.apply(false);
    if (site) { if (viewKind[activeNode] !== 'hardware') { viewKind[activeNode] = 'hardware'; switchNode(activeNode, false); } window.Site?.apply(true);
      q('#cv').setAttribute('aria-label', '3D map of the real-world simulation: houses with survivor nodes, the relay towers and the console. The simulation panel lists them.'); }
    else { const [id, kind] = want.split(':'); viewKind[id] = kind; switchNode(id, false); }
    shown = want;
  }
  window.Site?.view(r.group === 'simulation' ? r.view : r.group === 'interfaces' && r.view === 'survivor' ? 'survivor' : null);
  const current = r.group === 'devices' && r.view === 'current';
  app.classList.toggle('page-full', r.group === 'multisim' || (r.group === 'interfaces' && r.view === 'survivor') || current);
  if (r.group === 'devices' && (r.view === 'schematic' || r.view === 'layout')) page?.(r.view, r.page - 1, i => go({ ...r, page: i + 1 }));
  else if (r.group === 'multisim') page?.('simulation', r.page - 1);
  else page?.(null);
  if (current) window.CurrentFlow?.show(r.device); else window.CurrentFlow?.hide();
  sync();
  dispatchEvent(new Event('resize'));
}

// Highlight the current section, device and view; show the second row of the current section. These are plain buttons, not a
// tab pattern: the current section has aria-current="page", the device and view buttons aria-pressed.
function sync() {
  const r = cur || parse(location.hash);
  qa('#nav-groups [data-group]').forEach(b => { if (b.dataset.group === r.group) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  qa('#nav-sub .nav-set').forEach(s => { s.hidden = s.dataset.for !== r.group; });
  const view = r.group === 'multisim' ? String(r.page) : r.view;
  qa(`#nav-sub .nav-set[data-for="${r.group}"] [data-view]`).forEach(b => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  // The device buttons follow the device on the stage (switchNode sets aria-pressed too).
  if (r.group === 'devices') qa('#node-tabs [data-node]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.node === r.device)));
  // On a narrow screen the rows scroll sideways: keep the picked tabs in view.
  qa('#nav-groups [aria-current="page"], #nav-sub .nav-set:not([hidden]) .on, #nav-sub .nav-set:not([hidden]) [aria-pressed="true"]').forEach(b => b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
}

q('#nav-groups').addEventListener('click', e => { const b = e.target.closest('[data-group]'); if (b) go(last[b.dataset.group]); });
q('#nav-sub').addEventListener('click', e => {
  const r = cur || parse(location.hash);
  const node = e.target.closest('[data-node]'), view = e.target.closest('[data-view]');
  // The device stays picked across its five views, and the view stays picked across devices.
  if (node) go({ group: 'devices', device: node.dataset.node, view: r.group === 'devices' ? r.view : '3d', page: 1 });
  else if (view && r.group === 'devices') go({ ...r, view: view.dataset.view, page: 1 });
  else if (view && r.group === 'multisim') go({ group: 'multisim', page: Number(view.dataset.view) });
  else if (view) go({ group: r.group, view: view.dataset.view });
});
// The address bar then shows the route that opened (a hidden section's address becomes the Devices one).
addEventListener('popstate', () => go(parse(location.hash), false));
addEventListener('hashchange', () => { const r = parse(location.hash), hash = '#' + format(r); if (format(r) !== (cur && format(cur))) go(r, false); else if (location.hash !== hash) history.replaceState(null, '', hash); });

window.Nav = { go: (hash, push = true) => go(parse(hash), push), sync, current: () => cur, parse, format, shown: g => !hidden(g) };
// First load: replace the address with the full route (old #relay links become #/devices/relay/3d).
go(parse(location.hash), false);
})();
