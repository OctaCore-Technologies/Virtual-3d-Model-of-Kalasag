/* The illustrative link budget of the simulation, without the page: what a path crosses (map-kit.js obstacles()) → dB and dBm.
   Used by the links (deployment.js) and by the heatmap (heat.js, heat-worker.js), so both give the same numbers. Nothing here
   touches the page or the map; R is the radio settings {wall, slab, nFar, tx, sf, …}.
   915 MHz two-slope model: free space (n = 2) up to the two-ray breakpoint 4·hT·hR/λ, then n (3.5) beyond it, so a low
   mast pays for its height; + what the straight line crosses on the map (map-kit.js obstacles(): the walls, slabs and
   partitions of the buildings at each end; the buildings in between through their walls or over their roofs by knife-edge
   diffraction, whichever loses less, and over hilltops where the map has ground heights; tree canopy by Weissberger's model);
   + debris loss at the nodes (what-if); − cable and connector loss at each end; against the SX1262 sensitivity for the
   spreading factor (noise floor −117 dBm at BW 125 kHz + the SNR limit).
   TX: node and console 21 dBm (S3-05 radio sheet); relay 15 dBm, the cap for ≈ 200 mW EIRP with its 8 dBi antenna.
   Antennas from the parts register: node whip 3 dBi, relay 8 dBi, console 3 dBi. Cable losses per end: CABLE below. */
(function () {
'use strict';
const LAMBDA = 299.792458 / 915, FSPL1 = 20 * Math.log10(915e6) - 147.55, NOISE = -117, FADE_MARGIN = 10, RELAY_TX = 15;
const GAIN = { node: 3, relay: 8, console: 3 }, CABLE = { node: .5, relay: 1.5, console: 1.5 };
const SNR_LIMIT = { 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };
const LIGHT_WALL = 5, GI_ROOF = 3; // dB per light wall (wood, plywood, sheet) and per tin roof: illustrative
// Weissberger's foliage model, f in GHz: 0.45·f^0.284·d up to 14 m of canopy, 1.33·f^0.284·d^0.588 up to 400 m. The model
// ends there, so a longer run of canopy counts as 400 m rather than extrapolating.
const WEISS_MAX = 400, weissberger = d => d <= 0 ? 0 : (d <= 14 ? .45 * d : 1.33 * Math.min(d, WEISS_MAX) ** .588) * .915 ** .284;
const obDb = R => ({ chb: R.wall, part: R.wall, fence: R.wall, light: LIGHT_WALL, slab: R.slab, gi: GI_ROOF });
const obSum = (c, R) => { const dB = obDb(R); return Object.keys(c).reduce((s, k) => s + c[k] * dB[k], 0); };
// What the straight line between two antennas crosses (o, from obstacles()), in dB: the buildings it starts or ends in always
// count; each other building counts through its walls (with the hilltops on the way) or the path goes over the roofs
// (knife-edge diffraction, hilltops included), whichever loses less. Through a hill there is no way: then only over. Tree
// canopy on the line adds its loss, unless going over the treetops as well loses less in all.
function obstruct(o, R) {
  const own = obSum(o.own, R), through = o.blocked ? Infinity : obSum(o.other, R) + o.hill.loss, over = o.diff.loss, fol = weissberger(o.fol);
  const low = Math.min(through, over), tops = o.over ? o.over.loss : Infinity;
  if (tops < low + fol) return { ...o, ownDb: own, through, over, tops, viaRoofs: true, viaTops: true, otherDb: tops, folDb: 0, loss: own + tops };
  return { ...o, ownDb: own, through, over, tops, viaRoofs: over < through, viaTops: false, otherDb: low, folDb: fol, loss: own + low + fol };
}
const sens = R => NOISE + SNR_LIMIT[R.sf];
const txOf = (kind, R) => kind === 'relay' ? RELAY_TX : R.tx;
const eirp = (kind, R) => txOf(kind, R) - CABLE[kind] + GAIN[kind];
// Free space to the breakpoint and the steeper part beyond it: d, hT and hR in metres.
const breakpoint = (hT, hR) => Math.max(1, 4 * hT * hR / LAMBDA);
const free = (d, bp) => FSPL1 + 20 * Math.log10(Math.min(d, bp));
const beyond = (d, bp, R) => d > bp ? 10 * R.nFar * Math.log10(d / bp) : 0;
// tx and rx are the device kinds ('node', 'relay', 'console'); ob from obstruct(); hT and hR the antenna heights in metres.
function budget(tx, rx, ob, hT, hR, debris, R) {
  const d = Math.max(1, ob.L), bp = breakpoint(hT, hR), fs = free(d, bp), far = beyond(d, bp, R), pl = fs + far + ob.loss + debris;
  const e = eirp(tx, R), prx = e + GAIN[rx] - CABLE[rx] - pl, s = sens(R);
  return { tx, rx, d, bp, hT, hR, fs, far, ob, debris, pl, eirp: e, prx, sens: s, margin: prx - s, snr: prx - NOISE };
}

/* A path kept as numbers (the heatmap keeps one per spot): the counts and metres it crosses, not dB, so a change of the wall,
   slab, TX, SF or debris settings needs no new trace. SIZE numbers per path; loss() reads them back as obstruct() would. */
const SIZE = 14, NONE = 1e9;
function pack(o, out, i) {
  const a = o.own, b = o.other;
  out[i] = a.chb + a.part + a.fence; out[i + 1] = a.light; out[i + 2] = a.slab; out[i + 3] = a.gi;
  out[i + 4] = b.chb + b.part + b.fence; out[i + 5] = b.light; out[i + 6] = b.slab; out[i + 7] = b.gi;
  out[i + 8] = o.hill.loss; out[i + 9] = o.diff.loss; out[i + 10] = o.over ? o.over.loss : NONE; out[i + 11] = o.fol; out[i + 12] = o.L; out[i + 13] = o.blocked ? 1 : 0;
}
function loss(p, i, R) {
  const own = p[i] * R.wall + p[i + 1] * LIGHT_WALL + p[i + 2] * R.slab + p[i + 3] * GI_ROOF;
  const through = p[i + 13] ? Infinity : p[i + 4] * R.wall + p[i + 5] * LIGHT_WALL + p[i + 6] * R.slab + p[i + 7] * GI_ROOF + p[i + 8];
  return own + Math.min(Math.min(through, p[i + 9]) + weissberger(p[i + 11]), p[i + 10]);
}
// For many packed paths from one source: returns (p, i) → dBm received at the far end; dBm + .toMargin is the margin of the
// weaker direction (the far end's device sends back with its own TX power).
function field(src, rx, hT, hR, debris, R) {
  const bp = breakpoint(hT, hR), down = eirp(src, R) + GAIN[rx] - CABLE[rx] - debris, up = eirp(rx, R) + GAIN[src] - CABLE[src] - debris;
  const f = (p, i) => { const d = Math.max(1, p[i + 12]); return down - free(d, bp) - beyond(d, bp, R) - loss(p, i, R); };
  f.toMargin = Math.min(0, up - down) - sens(R); return f;
}
window.Radio = { LAMBDA, NOISE, FADE_MARGIN, RELAY_TX, GAIN, CABLE, SNR_LIMIT, LIGHT_WALL, GI_ROOF, weissberger, obDb, obSum, obstruct, sens, txOf, budget, SIZE, pack, loss, field };
})();
