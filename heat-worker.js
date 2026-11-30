/* The heatmap's tracing, off the page (heat.js starts up to four of these): the same map and the same obstacles() as the page's
   links. A message {id, src: [x, y, z], h, pts: x, z, …} (metres; h the receiver's height above the ground or above the floor
   of the house the spot is in) is answered with {id, out}: what each path crosses, Radio.SIZE numbers per spot. */
'use strict';
self.window = self; // the map files are written for a page
const query = new URLSearchParams(location.search), map = query.get('map');
importScripts('map-kit.js', 'radio.js');
if (map === 'brgy175') importScripts('data/brgy175-map.js', 'site-map-175.js'); else importScripts('site-map.js');
const site = self.SiteMaps.current(); site.setHouses?.(query.get('houses') || 'show');
const { trace, point } = site.obstacles, { SIZE, pack } = self.Radio;
onmessage = ({ data: { id, src, h, pts } }) => {
  const n = pts.length / 2, out = new Float32Array(n * SIZE);
  for (let i = 0; i < n; i++) pack(trace(src, point(pts[i * 2], pts[i * 2 + 1], h)), out, i * SIZE);
  postMessage({ id, out }, [out.buffer]);
};
