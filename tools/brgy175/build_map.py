"""Builds data/brgy175-map.js, the Barangay 175 (Camarin, North Caloocan) map of the real-world simulation.

  pip install duckdb numpy
  python build_map.py fetch RAW_DIR              downloads the open data into RAW_DIR (not kept in the repo)
  python build_map.py canopy RAW_DIR             only the tree heights (fetch does this too)
  python build_map.py google RAW_DIR             only the building presence and heights (fetch does this too)
  python build_map.py build RAW_DIR OUT_FILE     writes the map file (and area/brgy175-area.zip beside this script)
  python build_map.py build RAW_DIR OUT_FILE --dtm GROUND.asc --dtm-name "LiPAD LiDAR DTM, 2014"
                                                 the same with a better ground file where it has heights

Sources: OpenStreetMap through the Overpass server (boundary, roads, water, courts, named places; ODbL), Overture Maps
buildings (outlines from OpenStreetMap, Google Open Buildings and Microsoft ML Buildings; ODbL), Copernicus DEM GLO-30
(ground heights; free licence, (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under
COPERNICUS by the European Union and ESA), Meta / WRI global canopy height map v1 (tree heights, 1 m, imagery mostly from
2018-2020; CC BY 4.0), Google Open Buildings 2.5D Temporal v1, 30 June 2023 (building presence and height, about 4 m of detail;
CC BY 4.0 or ODbL). The NHA blocks are traced by hand from Esri World Imagery (Vantor, WorldView-2, 25 April 2025).

Better ground (--dtm): an Esri ASCII grid (the text format .asc) of bare-earth heights in metres, its corner in UTM zone 51N metres
(EPSG:32651) or in degrees (EPSG:4326), 1 to 10 m cells; it may cover only a part of the map. From a GeoTIFF: QGIS, Raster >
Conversion > Translate, or gdal_translate -of AAIGrid -tr 5 5 -r average in.tif out.asc (several tiles: gdalbuildvrt first). The
map takes the mean within 7.5 m at each 15 m grid point (and does not grade it, see Creeks), moves GLO-30 by the median difference (so another height datum does no
harm: only differences count) and blends the two over 75 m at the file's edge. A creek bed then lies at the lowest height the
file has across it, in place of the estimated depth.

Creeks: the mapped lines flow as OpenStreetMap draws them. Where GLO-30 climbs along one, the ground within 40 m is lowered (never
raised) until its banks run downhill; the bed is then cut 1.5 m deep at a creek's head to 3 m after 3 km of mapped creek (an
estimate) on a 2.5 m grid. Culverts are not cut. Streets and houses keep their ground: a street over a bed is a bridge.

What is measured and what is estimated: outlines, roads and water are the sources' own; each outline becomes a turned
rectangle of the same area. Storeys are estimates (by use and size, seeded, so every build gives the same map) unless the
source gives them. GLO-30 is a surface model with 30 m cells: buildings and trees are in it, so a 90 m opening and a light
blur estimate the ground; take heights as good to a few metres. Local metres: x east, z south, y up, origin at the
Camia x Dona Aurora junction (the barangay hall's corner), y = 0 at the ground there.
"""
import base64, http.client, json, math, re, struct, sys, urllib.parse, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LAT0, LON0 = 14.765748, 121.044896
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110640
S, W, N, E = 14.7525, 121.0253, 14.7747, 121.0499
MARGIN, STEP = 150, 15
OVERTURE = '2026-11-18.0'
DEM_URL = 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N14_00_E121_00_DEM/Copernicus_DSM_COG_10_N14_00_E121_00_DEM.tif'
CHM_HOST, CHM_PATH = 'dataforgood-fb-data.s3.amazonaws.com', '/forests/v1/alsgedi_global_v6_float/chm/132303120.tif'
CHM_X0, CHM_Y0, CHM_PX = 13462700.917811522, 1721973.3732084506, 1.1943285669558747  # Web Mercator corner and pixel
CHM_OFFS, CHM_CNTS, CHM_STEP = 524660, 372, 2  # where the file keeps its row offsets and sizes; every second row is read
DEM_BLOCK = (8498953, 2967146)  # the file's first 1024 x 1024 tile (rows from 15 N, columns from 121 E)
BOUNDARY_REL = 11322822
G25_HOST, G25_PATH = 'storage.googleapis.com', '/open-buildings-temporal-data/v1/geotiffs/3397c_2023_06_30/tile_gOVHbOnkE5g.tif'
G25_X0, G25_Y0, G25_PX, G25_N, G25_TILE = 282836, 1641720, .5, 25000, 512  # upper-left corner (UTM 51N), pixel, pixels, tile
G25_OFFS, G25_SIZES = 3656, 32468  # where the file keeps its tile offsets and sizes (3 bands of tiles)


def xz(lon, lat): return (lon - LON0) * KX, -(lat - LAT0) * KZ


def fetch(raw):
    raw.mkdir(parents=True, exist_ok=True)
    box = f'({S},{W},{N},{E})'
    q = (f'[out:json][timeout:120];(relation({BOUNDARY_REL});way(r);)->.b;.b out geom;('
         + ''.join(f'way["{k}"]{box};' for k in ('highway', 'waterway', 'natural', 'landuse', 'leisure', 'amenity', 'building'))
         + f'node["place"]{box};node["amenity"]{box};);out geom;')
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode(), {'User-Agent': 'map-tool/1.0'})
    (raw / 'osm.json').write_bytes(urllib.request.urlopen(req, timeout=180).read())
    req = urllib.request.Request(DEM_URL, headers={'Range': f'bytes={DEM_BLOCK[0]}-{sum(DEM_BLOCK) - 1}'})
    (raw / 'dem_block0.bin').write_bytes(urllib.request.urlopen(req, timeout=180).read())
    fetch_canopy(raw)
    fetch_google(raw)
    import duckdb
    c = duckdb.connect()
    c.execute("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';")
    c.execute(f"""COPY (SELECT id, subtype, class, names.primary AS name, height, num_floors, sources[1].dataset AS src, ST_AsText(geometry) AS wkt
      FROM read_parquet('s3://overturemaps-us-west-2/release/{OVERTURE}/theme=buildings/type=building/*', hive_partitioning=1)
      WHERE bbox.xmin < {E} AND bbox.xmax > {W} AND bbox.ymin < {N} AND bbox.ymax > {S}) TO '{(raw / 'buildings.json').as_posix()}' (FORMAT JSON)""")


def merc(lat): return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * 6378137


def chm_window():
    X = lambda lon: math.radians(lon) * 6378137
    return int((X(W) - CHM_X0) / CHM_PX), int((X(E) - CHM_X0) / CHM_PX) + 1, int((CHM_Y0 - merc(N)) / CHM_PX), int((CHM_Y0 - merc(S)) / CHM_PX) + 1


def fetch_canopy(raw):
    """The canopy file is one strip per 65,536-pixel row (833 MB in all): only the start of every second row is read."""
    c0, c1, r0, r1 = chm_window()

    def get(con, a, n):
        con.request('GET', CHM_PATH, headers={'Range': f'bytes={a}-{a + n - 1}', 'User-Agent': 'map-tool/1.0'})
        return con.getresponse().read()
    con = http.client.HTTPSConnection(CHM_HOST, timeout=60)
    offs = struct.unpack(f'<{r1 - r0}Q', get(con, CHM_OFFS + 8 * r0, 8 * (r1 - r0)))
    cnts = struct.unpack(f'<{r1 - r0}Q', get(con, CHM_CNTS + 8 * r0, 8 * (r1 - r0)))
    total = [0]

    def part(rows):
        con, out = http.client.HTTPSConnection(CHM_HOST, timeout=60), []
        for k in rows:
            z, line, at, n = zlib.decompressobj(), b'', 0, 3000
            while len(line) < c1 and at < cnts[k]:
                d = get(con, offs[k] + at, min(n, cnts[k] - at))
                line, at, n = line + z.decompress(d), at + len(d), 1500
            total[0] += at
            s, row = 0, bytearray(c1)
            for i in range(c1):  # TIFF predictor 2: each byte is the difference from the one before
                s = (s + line[i]) & 255
                row[i] = s
            out.append((k, bytes(row[c0:])))
        return out
    rows = list(range(0, r1 - r0, CHM_STEP))
    with ThreadPoolExecutor(8) as ex:
        got = sorted(sum(ex.map(part, [rows[i::8] for i in range(8)]), []))
    (raw / 'canopy.bin').write_bytes(struct.pack('<4I', c0, c1 - c0, r0, len(got)) + b''.join(b for _, b in got))
    print(len(got), 'rows of', c1 - c0, 'pixels,', total[0], 'bytes read')


# Where Google's presence picture stands against the OpenStreetMap streets, and how far the outlines of each source are from
# them (m east, m south): fitted over the whole barangay (least presence on the street middles; most inside the outlines) and
# checked by eye on the Esri view of April 2025.
G25_SHIFT, SRC_SHIFT = (-1, -2), {'Microsoft ML Buildings': (4, 0), 'Google Open Buildings': (1, -2)}
PRESENT = .34  # presence over which a building stands


def utm51(lon, lat):
    """Longitude and latitude (degrees, numbers or arrays) to UTM zone 51N, metres."""
    import numpy as np
    a, f, k0 = 6378137, 1 / 298.257223563, .9996
    e2 = f * (2 - f)
    ep = e2 / (1 - e2)
    la, lo = np.radians(lat), np.radians(np.asarray(lon) - 123)
    n_, t, c, A = a / np.sqrt(1 - e2 * np.sin(la) ** 2), np.tan(la) ** 2, ep * np.cos(la) ** 2, np.cos(la) * lo
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * la - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * np.sin(2 * la)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * np.sin(4 * la) - 35 * e2 ** 3 / 3072 * np.sin(6 * la))
    x = k0 * n_ * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep) * A ** 5 / 120) + 500000
    y = k0 * (M + n_ * np.tan(la) * (A ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * A ** 4 / 24 + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep) * A ** 6 / 720))
    return x, y


def fetch_google(raw):
    """Google's building presence and height over the map's box: only those tiles of the 1.37 GB file are read (about 50 MB).
    Kept at 1 m: google25d.npz (presence 0-1, height m, the upper-left corner in UTM)."""
    import numpy as np
    xs, ys = zip(*(map(float, utm51(lo, la)) for lo in (W, E) for la in (S, N)))
    T, across = G25_TILE, math.ceil(G25_N / G25_TILE)
    c0, c1 = int((min(xs) - G25_X0) / G25_PX) // T, int((max(xs) - G25_X0) / G25_PX) // T + 1
    r0, r1 = int((G25_Y0 - max(ys)) / G25_PX) // T, int((G25_Y0 - min(ys)) / G25_PX) // T + 1

    def get(con, a, n):
        con.request('GET', G25_PATH, headers={'Range': f'bytes={a}-{a + n - 1}', 'User-Agent': 'map-tool/1.0'})
        r = con.getresponse()
        if r.status != 206:
            raise OSError(f'status {r.status} for a range read')
        return r.read()
    con = http.client.HTTPSConnection(G25_HOST, timeout=120)
    nt = across * across * 3
    offs, sizes = (struct.unpack(f'<{nt}I', get(con, a, 4 * nt)) for a in (G25_OFFS, G25_SIZES))
    total = [0]

    def tile(b):  # TIFF predictor 3: each row's bytes are differences, kept plane by plane, highest byte first
        q = np.cumsum(np.frombuffer(zlib.decompress(b), np.uint8).reshape(T, T * 4), axis=1, dtype=np.uint8)
        return np.frombuffer(q.reshape(T, 4, T).transpose(0, 2, 1).tobytes(), '>f4').reshape(T, T)

    def row(job):
        band, r = job
        con, out = http.client.HTTPSConnection(G25_HOST, timeout=120), np.full((T, (c1 - c0) * T), np.nan, np.float32)
        ids = [band * across * across + r * across + c for c in range(c0, c1)]
        lo, hi = min(offs[i] for i in ids if sizes[i]), max(offs[i] + sizes[i] for i in ids)
        whole = hi - lo < 1.3 * sum(sizes[i] for i in ids)  # neighbours in the file: one read
        d = get(con, lo, hi - lo) if whole else None
        for k, i in enumerate(ids):
            if sizes[i]:
                b = d[offs[i] - lo:offs[i] - lo + sizes[i]] if whole else get(con, offs[i], sizes[i])
                total[0] += len(b)
                out[:, k * T:(k + 1) * T] = tile(b)
        return out
    jobs = [(band, r) for band in (2, 1) for r in range(r0, r1)]
    with ThreadPoolExecutor(4) as ex:
        got = list(ex.map(row, jobs))
    bands = [np.vstack(got[i * (r1 - r0):(i + 1) * (r1 - r0)]) for i in (0, 1)]
    for i, b in enumerate(bands):
        b[(b < -90) | ~np.isfinite(b)] = np.nan
        h, w = b.shape
        with np.errstate(all='ignore'):
            m = np.nanmean(b.reshape(h // 2, 2, w // 2, 2).transpose(0, 2, 1, 3).reshape(h // 2, w // 2, 4), axis=2)
        bands[i] = np.nan_to_num(m).astype(np.float16)
    np.savez_compressed(raw / 'google25d.npz', presence=bands[0], height=bands[1], corner=np.array([G25_X0 + c0 * T * G25_PX, G25_Y0 - r0 * T * G25_PX]))
    print('google 2.5D:', bands[0].shape, 'at 1 m,', total[0], 'bytes read')


def load_google(raw):
    """A function of local x, z (numbers or arrays): building presence (0-1) and height (m), or None when not downloaded."""
    import numpy as np
    if not (raw / 'google25d.npz').exists():
        return None
    f = np.load(raw / 'google25d.npz')
    P, H, (cx, cy) = f['presence'], f['height'], f['corner']

    def at(x, z):
        ux, uy = utm51(LON0 + (np.asarray(x, float) + G25_SHIFT[0]) / KX, LAT0 - (np.asarray(z, float) + G25_SHIFT[1]) / KZ)
        i, j = np.clip((ux - cx).astype(int), 0, P.shape[1] - 1), np.clip((cy - uy).astype(int), 0, P.shape[0] - 1)
        return P[j, i].astype(float), H[j, i].astype(float)
    return at


# ---------- geometry ----------
def in_ring(ring, x, z):
    r = False
    for i in range(len(ring)):
        a, b = ring[i], ring[i - 1]
        if (a[1] > z) != (b[1] > z) and x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]:
            r = not r
    return r


def seg_dist(ax, az, bx, bz, x, z):
    L = (bx - ax) ** 2 + (bz - az) ** 2 or 1
    t = max(0, min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L))
    return math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az))


def poly_area(q): return abs(sum(q[i - 1][0] * q[i][1] - q[i][0] * q[i - 1][1] for i in range(len(q)))) / 2


def rect_fit(q):
    """The smallest turned rectangle round an outline, scaled to the outline's own area: x, z, w, d (w >= d), rot."""
    p = sorted(set(q))
    hull = []
    for pts in (p, p[::-1]):
        part = []
        for c in pts:
            while len(part) > 1 and (part[-1][0] - part[-2][0]) * (c[1] - part[-2][1]) - (part[-1][1] - part[-2][1]) * (c[0] - part[-2][0]) <= 0:
                part.pop()
            part.append(c)
        hull += part[:-1]
    best = None
    for i in range(len(hull)):
        ux, uz = hull[i][0] - hull[i - 1][0], hull[i][1] - hull[i - 1][1]
        L = math.hypot(ux, uz)
        if L < .2:
            continue
        ux, uz = ux / L, uz / L
        a = [x * ux + z * uz for x, z in hull]
        b = [-x * uz + z * ux for x, z in hull]
        w, d = max(a) - min(a), max(b) - min(b)
        if best is None or w * d < best[0]:
            ca, cb = (max(a) + min(a)) / 2, (max(b) + min(b)) / 2
            best = (w * d, ca * ux - cb * uz, ca * uz + cb * ux, w, d, math.atan2(-uz, ux))
    if best is None or best[0] < 1:
        return None
    A, x, z, w, d, rot = best
    k = math.sqrt(min(1, poly_area(q) / A))
    w, d = w * k, d * k
    if d > w:
        w, d, rot = d, w, rot + math.pi / 2
    return x, z, w, d, rot % math.pi


def simplify(p, tol=.4):
    if len(p) < 3:
        return p
    i, dm = max(((i, seg_dist(*p[0], *p[-1], *p[i])) for i in range(1, len(p) - 1)), key=lambda v: v[1])
    return [p[0], p[-1]] if dm < tol else simplify(p[:i + 1], tol)[:-1] + simplify(p[i:], tol)


# ---------- ground ----------
def load_dem(raw):
    import numpy as np
    a = np.frombuffer(zlib.decompress((raw / 'dem_block0.bin').read_bytes()), np.uint8).reshape(1024, 4096)
    a = np.cumsum(a, axis=1, dtype=np.uint8).reshape(1024, 4, 1024)[:, ::-1, :]  # TIFF predictor 3
    f = np.ascontiguousarray(a.transpose(0, 2, 1)).view('<f4').reshape(1024, 1024)
    r0, c0 = 800, 80
    g = f[r0:r0 + 110, c0:c0 + 115].astype(float)

    def window(g, fn):
        p = np.pad(g, 1, mode='edge')
        return fn([p[1 + i:p.shape[0] - 1 + i, 1 + j:p.shape[1] - 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)], axis=0)
    g = window(window(g, np.min), np.max)  # opening: takes out what is narrower than about 90 m
    k = np.exp(-np.arange(-3, 4) ** 2 / 2.0)
    k /= k.sum()
    for ax in (0, 1):
        g = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 3, mode='edge'), k, 'valid'), ax, g)

    def cr(t): return (-.5 * t ** 3 + t ** 2 - .5 * t, 1.5 * t ** 3 - 2.5 * t ** 2 + 1, -1.5 * t ** 3 + 2 * t ** 2 + .5 * t, .5 * t ** 3 - .5 * t ** 2)

    def at(x, z):  # Catmull-Rom between the 30 m cells
        lat, lon = LAT0 - z / KZ, LON0 + x / KX
        r, c = (15 - lat) * 3600 - r0, (lon - 121) * 3600 - c0
        i, j = math.floor(r), math.floor(c)
        wr, wc = cr(r - i), cr(c - j)
        return sum(wr[m] * wc[n] * g[i - 1 + m, j - 1 + n] for m in range(4) for n in range(4))
    return at


def load_dtm(path):
    """A better ground file: an Esri ASCII grid (.asc), heights in metres, in UTM zone 51N metres or in degrees. Returns a function
    of local x, z (arrays): the mean height within r metres (r = 0: the cell there), NaN where the file has none."""
    import numpy as np
    head, skip = {}, 0
    with open(path) as f:
        for line in f:
            q = line.split()
            if len(q) != 2 or not q[0][0].isalpha():
                break
            head[q[0].lower()] = float(q[1])
            skip += 1
    nc, nr, cell = int(head['ncols']), int(head['nrows']), head['cellsize']
    ax, ay = (head[k + 'llcorner'] if k + 'llcorner' in head else head[k + 'llcenter'] - cell / 2 for k in 'xy')
    v = np.loadtxt(path, skiprows=skip, ndmin=2)
    if v.shape != (nr, nc):
        raise SystemExit(f'{path}: {v.shape[0]} rows of {v.shape[1]}, the header says {nr} of {nc}')
    v[v == head.get('nodata_value', -9999)] = np.nan
    degrees = abs(ax) <= 360
    m = cell * KX if degrees else cell
    some = np.isfinite(v)
    total, number = (np.pad(q.cumsum(0).cumsum(1), ((1, 0), (1, 0))) for q in (np.where(some, v, 0), some.astype(float)))

    def at(x, z, r=0):
        lon, lat = LON0 + np.asarray(x, float) / KX, LAT0 - np.asarray(z, float) / KZ
        ux, uy = (lon, lat) if degrees else utm51(lon, lat)
        j, i, n = np.floor((ux - ax) / cell).astype(int), nr - 1 - np.floor((uy - ay) / cell).astype(int), int(r / m)
        i0, i1, j0, j1 = np.clip(i - n, 0, nr), np.clip(i + n + 1, 0, nr), np.clip(j - n, 0, nc), np.clip(j + n + 1, 0, nc)
        box = lambda q: q[i1, j1] - q[i0, j1] - q[i1, j0] + q[i0, j0]
        k = box(number)
        with np.errstate(all='ignore'):
            return np.where(k > .5, box(total) / k, np.nan)
    return at


def with_dtm(h, dtm, x0, z0):
    """The ground grid with the better file where it has heights (the mean within half a step), blended into the old one over 75 m
    at its edge. The old heights are moved by the median difference, so the two datums meet. Also how much of each spot is the file's."""
    import numpy as np
    nz, nx = h.shape
    new = dtm(*np.meshgrid(x0 + np.arange(nx) * STEP, z0 + np.arange(nz) * STEP), STEP / 2)
    has = np.isfinite(new)
    if has.sum() < 50:
        raise SystemExit('the ground file does not cover the map: is it in UTM zone 51N metres or in degrees?')
    gap = float(np.median((new - h)[has]))
    w, m = np.zeros(h.shape), has.copy()
    for _ in range(5):
        w += m / 5
        p = np.pad(m, 1, mode='edge')
        m = m & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    print('better ground over', round(float(has.mean()), 3), 'of the grid; median difference', round(gap, 2), 'm, spread', round(float(np.std((new - h)[has])), 2), 'm')
    return np.where(has, w * np.where(has, new, 0) + (1 - w) * (h + gap), h + gap), w


# ---------- creeks ----------
FINE = 6  # a ground cell that a creek's bed touches is split 6 x 6 (2.5 m)
CUT = (1.5, 3, 3000)  # a bed's depth under its banks (m, estimated): 1.5 at the head, 3 after 3 km of mapped creek above it
VALLEY = (5, 40)  # the ground is graded in full within 5 m of a creek, less and less out to 40 m


def surface(h, x0, z0, step, x, z):
    """Heights on the grid's triangles (as map-kit.js terrain() has them)."""
    import numpy as np
    nz, nx = h.shape
    p, q = (np.asarray(x, float) - x0) / step, (np.asarray(z, float) - z0) / step
    i, j = np.clip(np.floor(p).astype(int), 0, nx - 2), np.clip(np.floor(q).astype(int), 0, nz - 2)
    u, v = np.clip(p - i, 0, 1), np.clip(q - j, 0, 1)
    a, b, c, d = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
    return np.where(u + v <= 1, a + u * (b - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b - d))


class Creeks:
    """The mapped creeks as one net of points 2.5 m apart or less. lines: (points, width, open); a line flows from its first point to
    its last (as OpenStreetMap draws them); a culvert is not open. ups: the points just above each; order: above before below."""
    def __init__(self, lines):
        import numpy as np
        self.lines, pts, ups, key = [], [], [], {}

        def add(p):
            k = (round(p[0], 1), round(p[1], 1))
            if k not in key:
                key[k] = len(pts)
                pts.append(k)
                ups.append([])
            return key[k]
        for p, w, is_open in lines:
            ids = [add(p[0])]
            for a, b in zip(p, p[1:]):
                n = max(1, math.ceil(math.dist(a, b) / 2.5))
                for q in range(1, n + 1):
                    if q == n:
                        i = add(b)
                    else:
                        i = len(pts)
                        pts.append((a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n))
                        ups.append([])
                    if i != ids[-1]:
                        ups[i].append(ids[-1])
                        ids.append(i)
            self.lines.append((ids, w, is_open))
        self.P = P = np.array(pts)
        on = {u for q in ups for u in q}  # a line that ends beside another (their meeting point was smoothed out) flows into it
        for ids, _, _ in self.lines:
            if ids[-1] not in on and len(ups[ids[-1]]) < 2:
                d = np.hypot(*(P - P[ids[-1]]).T)
                d[ids] = 1e9
                if d.min() < 6:
                    ups[int(d.argmin())].append(ids[-1])
        downs, left = [[] for _ in pts], [len(q) for q in ups]
        for i, q in enumerate(ups):
            for u in q:
                downs[u].append(i)
        self.ups, self.order, todo = ups, [], [i for i, n in enumerate(left) if not n]
        while todo:
            i = todo.pop()
            self.order.append(i)
            for k in downs[i]:
                left[k] -= 1
                if not left[k]:
                    todo.append(k)
        if len(self.order) < len(pts):
            raise SystemExit('the mapped creeks flow in a ring')
        self.up = np.zeros(len(pts))  # metres of mapped creek above a point
        for i in self.order:
            self.up[i] = max((self.up[u] + math.dist(pts[u], pts[i]) for u in ups[i]), default=0)

    def falling(self, h):
        """The heights, held down so that none is over one above it along the flow."""
        out = list(h)
        for i in self.order:
            for u in self.ups[i]:
                out[i] = min(out[i], out[u])
        return out

    def on_grid(self, h, x0, z0):
        """The ground at each point, 1e9 off the grid."""
        import numpy as np
        x, z = self.P.T
        return np.where((x > x0) & (x < x0 + (h.shape[1] - 1) * STEP) & (z > z0) & (z < z0 + (h.shape[0] - 1) * STEP), surface(h, x0, z0, STEP, x, z), 1e9)


def grade(h, x0, z0, net, known):
    """Lowers the ground round the creeks where it stands in the way of their water: the 30 m surface model takes trees and roofs
    beside a creek, and the spurs inside its bends, for ground over it. The change fades out with the distance (VALLEY),
    and with the share of a better ground file (known)."""
    import numpy as np
    nz, nx = h.shape
    g, cells = h.copy(), []
    for j in range(nz):
        for i in range(nx):
            d = np.hypot(net.P[:, 0] - x0 - i * STEP, net.P[:, 1] - z0 - j * STEP)
            k = np.nonzero(d < VALLEY[1])[0]
            if len(k):
                w, t = 1 / (d[k] ** 2 + 100) ** 2, min(1, max(0, (d[k].min() - VALLEY[0]) / (VALLEY[1] - VALLEY[0])))
                cells.append((j, i, k, w / w.sum() * .5 * (1 + math.cos(math.pi * t)) * (1 - known[j, i])))
    for turn in range(12):
        y = net.on_grid(g, x0, z0)
        low = np.minimum(np.array(net.falling(y)) - y, 0)
        low[y > 1e6] = 0
        if not turn:
            most = low
        if low.min() > -.1:
            break
        for j, i, k, w in cells:  # no spot by more than the creek beside it needs
            g[j, i] = max(g[j, i] + (low[k] * w).sum(), h[j, i] + most[k].min() - 1)
    return g


def beds_of(h, x0, z0, net, dtm=None):
    """The height of the bed at each point of the net: the falling banks less the estimated depth; with a better ground file, the lowest
    ground it has across the bed. Never over a bed above it along the flow."""
    import numpy as np
    bank = np.array(net.falling(net.on_grid(h, x0, z0)))
    deep = np.minimum(CUT[1], CUT[0] + (CUT[1] - CUT[0]) * net.up / CUT[2])
    for i in reversed(net.order):  # a side creek deepens toward the one it meets
        for u in net.ups[i]:
            deep[u] = max(deep[u], deep[i] - .02 * math.dist(net.P[u], net.P[i]))
    bed = bank - deep
    if dtm:
        for ids, w, _ in net.lines:
            p = net.P[ids]
            t = np.gradient(p, axis=0)
            t /= np.maximum(np.hypot(t[:, 0], t[:, 1]), 1e-9)[:, None]
            y = np.array([dtm(p[:, 0] - t[:, 1] * q, p[:, 1] + t[:, 0] * q) for q in np.arange(-w / 2 - 1, w / 2 + 1.1)])
            for i, v in zip(ids, np.where(np.isfinite(y), y, 1e9).min(axis=0)):
                if v < 1e6:
                    bed[i] = v
    return np.array(net.falling(bed))


def cut_creeks(h, x0, z0, net, bed, roads, houses):
    """The beds cut into the ground on the fine grid: {fine grid spot: height in cm}. A bed is 2 m wider than the creek is drawn, with
    banks of 45 degrees; under a street that runs beside it and under a house the bank stays, upright. Every grid triangle the
    creek's middle line crosses lies on the bed, so the line itself runs downhill on the surface; a street over it is a bridge."""
    import numpy as np
    f, nz, nx = STEP / FINE, (h.shape[0] - 1) * FINE + 1, (h.shape[1] - 1) * FINE + 1
    xs, zs = x0 + np.arange(nx) * f, z0 + np.arange(nz) * f
    top = surface(h, x0, z0, STEP, *np.meshgrid(xs, zs))
    far, low, half = np.full((nz, nx), np.inf), np.zeros((nz, nx)), np.zeros((nz, nx))  # to the nearest bed: distance, its height, half its width
    must, banked, over = (np.zeros((nz, nx), bool) for _ in range(3))
    X, Z = np.meshgrid(xs, zs)

    def window(ax, az, bx, bz, r):
        return (slice(max(0, int((min(az, bz) - r - z0) / f)), min(nz, int((max(az, bz) + r - z0) / f) + 2)),
                slice(max(0, int((min(ax, bx) - r - x0) / f)), min(nx, int((max(ax, bx) + r - x0) / f) + 2)))

    def off(win, ax, az, bx, bz):
        x, z, L = X[win], Z[win], (bx - ax) ** 2 + (bz - az) ** 2 or 1
        t = np.clip(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L, 0, 1)
        return np.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)), t

    def corners(x, z):  # the three spots of the triangle a point is in
        i, j = min(nx - 2, int((x - x0) / f)), min(nz - 2, int((z - z0) / f))
        u, v = (x - x0) / f - i, (z - z0) / f - j
        return ((j, i, 1 - u - v), (j, i + 1, u), (j + 1, i, v)) if u + v <= 1 else ((j + 1, i + 1, u + v - 1), (j + 1, i, 1 - u), (j, i + 1, 1 - v))

    def stops(a, b):  # along a piece of creek: where it crosses the triangles' sides
        out = {0.0, 1.0}
        for p, q in ((a[0] - x0, b[0] - x0), (a[1] - z0, b[1] - z0), (a[0] - x0 + a[1] - z0, b[0] - x0 + b[1] - z0)):
            lo, hi = sorted((p, q))
            for k in range(math.ceil(lo / f), math.floor(hi / f) + 1):
                if hi - lo > 1e-9:
                    out.add(min(1.0, max(0.0, (k * f - p) / (q - p))))
        return sorted(out)
    dirs = []
    for ids, w, is_open in net.lines:
        if not is_open:
            continue
        for u, i in zip(ids, ids[1:]):
            (ax, az), (bx, bz) = net.P[u], net.P[i]
            win = window(ax, az, bx, bz, w / 2 + 5.5)
            d, t = off(win, ax, az, bx, bz)
            near = d < far[win]
            far[win] = np.where(near, d, far[win])
            low[win] = np.where(near, bed[u] + (bed[i] - bed[u]) * t, low[win])
            half[win] = np.where(near, w / 2 + 1, half[win])
            dirs.append((ax, az, bx, bz, w))
            ts = stops((ax, az), (bx, bz))
            for s0, s1 in zip(ts, ts[1:] or ts):
                m = (s0 + s1) / 2
                for j, k, _ in corners(ax + (bx - ax) * m, az + (bz - az) * m):
                    must[j, k] = True
    D = np.array(dirs)
    mid, ang = (D[:, :2] + D[:, 2:4]) / 2, np.arctan2(D[:, 3] - D[:, 1], D[:, 2] - D[:, 0])
    along = 0.0
    for kind, rw, _, r in roads:
        for q in range(0, len(r) - 2, 2):
            ax, az, bx, bz = (v / 10 for v in r[q:q + 4])
            n = max(1, math.ceil(math.dist((ax, az), (bx, bz)) / 5))
            for k in range(n):
                s = [ax + (bx - ax) * k / n, az + (bz - az) * k / n, ax + (bx - ax) * (k + 1) / n, az + (bz - az) * (k + 1) / n]
                d = np.hypot(mid[:, 0] - (s[0] + s[2]) / 2, mid[:, 1] - (s[1] + s[3]) / 2)
                c = int(d.argmin())
                if d[c] > rw / 2 + 14:
                    continue
                win = window(*s, rw / 2 + 3.6)
                on = off(win, *s)[0] < rw / 2 + 3.6  # 3.6 m: no triangle with a spot on the bed reaches under it
                turn = abs((math.atan2(s[3] - s[1], s[2] - s[0]) - ang[c] + math.pi / 2) % math.pi - math.pi / 2)
                beside = turn < math.radians(35) and d[c] < D[c, 4] / 2 + rw / 2 + 3.6
                (over if beside else banked)[win] |= on
                if beside and d[c] < rw / 2:
                    along += math.dist(s[:2], s[2:])
    built = np.zeros((nz, nx), bool)
    for x, z, w, d, t in houses:
        R = math.hypot(w, d) / 2 + .6
        win = window(x, z, x, z, R)
        if np.isfinite(far[win]).any():
            c, sn, p, q = math.cos(t), math.sin(t), X[win] - x, Z[win] - z
            built[win] |= (abs(p * c - q * sn) < w / 2 + .6) & (abs(p * sn + q * c) < d / 2 + .6)
    y = low + np.maximum(0, far - half)
    bedded = far <= half
    cut = must | (np.isfinite(far) & (y < top - .05) & ~built & ~over & (bedded | ~banked))
    cm = np.where(cut, np.round(np.where(must, low, np.minimum(y, top)) * 100), 0).astype(int)

    # whatever still climbs along a line (at a bend, by rounding) is lowered, until nothing does
    drawn = {(u, i) for ids, _, is_open in net.lines if is_open for u, i in zip(ids, ids[1:])}
    for turn in range(400):
        worst, floor = 0.0, {}
        for i in net.order:
            for u in net.ups[i]:
                lim = floor.get(u, 1e9)
                if (u, i) in drawn:
                    (ax, az), (bx, bz) = net.P[u], net.P[i]
                    for t in stops((ax, az), (bx, bz)):
                        c = corners(ax + (bx - ax) * t, az + (bz - az) * t)
                        s = sum(wt * (cm[j, k] / 100 if cut[j, k] else top[j, k]) for j, k, wt in c)
                        if s > lim + 1e-6:  # no corner of the triangle over the lowest height above it
                            worst = max(worst, s - lim)
                            for j, k, wt in c:
                                if wt > 1e-9 and cut[j, k]:
                                    cm[j, k] = min(cm[j, k], math.floor(lim * 100 + 1e-6))
                            s = sum(wt * (cm[j, k] / 100 if cut[j, k] else top[j, k]) for j, k, wt in c)
                        lim = min(lim, s)
                floor[i] = min(floor.get(i, 1e9), lim)
        if worst < 1e-6:
            break
    print('creek beds:', int(cut.sum()), 'spots cut, settled after', turn, 'turns (worst climb left', round(worst, 4), 'm); street along a bed', round(along), 'm')
    return cut, cm


def pack_cut(cut, cm):
    """The cut spots for the map file: their places on the fine grid as steps (one byte; 255 then three bytes for a long step), and
    their heights in cm over the lowest, two bytes each."""
    import numpy as np
    k = np.nonzero(cut.ravel())[0]
    y = cm.ravel()[k]
    out, at = bytearray(), -1
    for v in k:
        n, at = int(v) - at, int(v)
        out += bytes([n]) if n < 255 else b'\xff' + n.to_bytes(3, 'little')
    return dict(fine=FINE, n=len(k), low=int(y.min()), k=base64.b64encode(bytes(out)).decode(), y=base64.b64encode((y - y.min()).astype('<u2').tobytes()).decode())


def write_area(ring, path):
    """The barangay's boundary as a zipped shapefile (longitude and latitude, WGS 84), as LiPAD's data request asks for."""
    import zipfile
    p = [(LON0 + x / KX, LAT0 - z / KZ) for x, z in ring]
    if sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p))) > 0:
        p = p[::-1]  # an outer ring goes clockwise
    p.append(p[0])
    box = struct.pack('<4d', min(q[0] for q in p), min(q[1] for q in p), max(q[0] for q in p), max(q[1] for q in p))
    rec = struct.pack('<i', 5) + box + struct.pack('<iii', 1, len(p), 0) + b''.join(struct.pack('<2d', *q) for q in p)
    head = lambda size: struct.pack('>7i', 9994, 0, 0, 0, 0, 0, size // 2) + struct.pack('<2i', 1000, 5) + box + bytes(32)
    shp = head(108 + len(rec)) + struct.pack('>2i', 1, len(rec) // 2) + rec
    shx = head(108) + struct.pack('>2i', 50, len(rec) // 2)
    fields = [(b'NAME', b'C', 24, 'Barangay 175'), (b'CITY', b'C', 24, 'Caloocan'), (b'SOURCE', b'C', 40, 'OpenStreetMap relation %d (ODbL)' % BOUNDARY_REL)]
    n = 1 + sum(f[2] for f in fields)
    dbf = struct.pack('<4BIHH20x', 3, 126, 11, 30, 1, 33 + 32 * len(fields), n) + b''.join(struct.pack('<11sc4xBB14x', k, t, w, 0) for k, t, w, _ in fields) + b'\r' + b' ' + b''.join(v.ljust(w).encode('ascii') for *_, w, v in fields) + b'\x1a'
    prj = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for ext, b in (('shp', shp), ('shx', shx), ('dbf', dbf), ('prj', prj.encode()), ('cpg', b'UTF-8')):
            z.writestr(zipfile.ZipInfo(f'{path.stem}.{ext}', (2026, 11, 30, 0, 0, 0)), b, zipfile.ZIP_DEFLATED)
    print('area file', path, path.stat().st_size, 'bytes,', len(p), 'points,', round(poly_area(ring) / 1e6, 3), 'km2')


# ---------- trees ----------
TREE_MIN = 3  # metres: lower canopy is left out (shrubs, and noise in the source)


def crown(h): return max(2.2, min(5.5, 1.5 + .25 * h))  # crown radius for a tree's height: an estimate (site-map-175.js uses the same)


OVER_ROOF = 1.5


def load_canopy(raw):
    """The canopy heights (m), the local x of its columns, z of its rows, and their steps."""
    import numpy as np
    b = (raw / 'canopy.bin').read_bytes()
    c0, nc, r0, nr = struct.unpack('<4I', b[:16])
    g = np.frombuffer(b[16:], np.uint8).reshape(nr, nc).astype(float)
    xs = (np.degrees((CHM_X0 + (c0 + np.arange(nc) + .5) * CHM_PX) / 6378137) - LON0) * KX
    lat = np.degrees(2 * np.arctan(np.exp((CHM_Y0 - (r0 + np.arange(nr) * CHM_STEP + .5) * CHM_PX) / 6378137)) - math.pi / 2)
    zs = -(lat - LAT0) * KZ
    return g, xs, zs, (xs[-1] - xs[0]) / (nc - 1), (zs[-1] - zs[0]) / (nr - 1)


def canopy_trees(raw, keep, blds):
    """Trees that cover the canopy: the highest uncovered point first, each covering its crown. Over a roof only what stands
    OVER_ROOF m above it is a tree (lower, it is the roof itself)."""
    import numpy as np
    g, xs, zs, dx, dz = load_canopy(raw)
    nr, nc = g.shape
    ok = g >= TREE_MIN
    for j in range(nr):
        for i in range(0, nc, 7):  # in or out of the map, in 8 m steps
            if ok[j, i:i + 7].any() and not keep(xs[min(i + 3, nc - 1)], zs[j]):
                ok[j, i:i + 7] = False
    over = 0
    for x, z, w, d, rot, floors, kind, fl in blds:
        tall = KINDS[kind] in ('court', 'church', 'big') and not fl & 8
        top = (7 if KINDS[kind] == 'church' else 6) + 1.4 if tall else floors * 3 + (.5 if fl & 2 else 1.4)
        x, z, w, d, t = x / 10, z / 10, w / 10, d / 10, math.radians(rot)
        R = math.hypot(w, d) / 2
        i0, i1 = max(0, int((x - R - xs[0]) / dx)), min(nc, int((x + R - xs[0]) / dx) + 2)
        j0, j1 = max(0, int((z - R - zs[0]) / dz)), min(nr, int((z + R - zs[0]) / dz) + 2)
        if i0 >= i1 or j0 >= j1:
            continue
        X, Z = np.meshgrid(xs[i0:i1] - x, zs[j0:j1] - z)
        on = (abs(X * math.cos(t) - Z * math.sin(t)) < w / 2) & (abs(X * math.sin(t) + Z * math.cos(t)) < d / 2)
        high = g[j0:j1, i0:i1] >= top + OVER_ROOF
        over += (ok[j0:j1, i0:i1] & on & high).sum()
        ok[j0:j1, i0:i1] &= ~(on & ~high)
    area = ok.sum() * dx * dz
    print('canopy over roofs', round(over * dx * dz), 'm2')
    p = np.pad(g, 1, mode='edge')
    sm = sum(p[1 + a:nr + 1 + a, 1 + e:nc + 1 + e] for a in (-1, 0, 1) for e in (-1, 0, 1)) / 9
    J, I = np.nonzero(ok)
    trees = []
    for k in np.argsort(-sm[J, I], kind='stable'):
        j, i = J[k], I[k]
        if not ok[j, i]:
            continue
        h = max(TREE_MIN, sm[j, i])
        r = crown(h)
        ri, rj = int(r / dx) + 1, int(r / dz) + 1
        i0, i1, j0, j1 = max(0, i - ri), min(nc, i + ri + 1), max(0, j - rj), min(nr, j + rj + 1)
        X, Z = np.meshgrid(xs[i0:i1] - xs[i], zs[j0:j1] - zs[j])
        m = X * X + Z * Z <= r * r
        here = ok[j0:j1, i0:i1] & m
        if here.sum() * dx * dz >= .35 * math.pi * r * r:  # a scrap between crowns already placed is not another tree
            trees.append((xs[i], zs[j], h))
        ok[j0:j1, i0:i1] &= ~m
    return trees, area


# ---------- buildings ----------
KINDS = ['house', 'dense', 'subd', 'shop', 'nha', 'school', 'church', 'court', 'public', 'big', 'apart']
WIDTH = {'secondary': 14, 'tertiary': 9, 'tertiary_link': 7, 'residential': 6, 'unclassified': 6, 'living_street': 5, 'service': 4,
         'pedestrian': 4, 'footway': 2, 'path': 2, 'steps': 2}
NHA_BOX = (-1065, 118, -765, 300)  # NHA Camarin Residences 3: east of Givenchy St, north of Taiwan Ave
# Its blocks, traced by hand from Esri World Imagery (Vantor, WorldView-2, 25 April 2025, 0.5 m pixels, position good to 8.5 m),
# moved 1.7 m east and 2 m north to fit the OpenStreetMap streets: the roof's middle x, z and its size w, d (m), its colour, and
# the two corners with a flat stair head and water tanks: A north-west and south-east, B north-east and south-west.
NHA_BLOCKS = [
    (-1032.7, 141.2, 14.6, 29, 'd1cec2', 'B'), (-1008.9, 141.2, 14.6, 29, 'b3b5a0', 'B'), (-985.5, 141.2, 14.6, 29, 'a8ad8b', 'A'), (-944.1, 134.4, 28.4, 15.2, 'c1beb1', 'B'),
    (-906.4, 134.5, 28.4, 15.2, 'b6b6a5', 'A'), (-865.8, 134.6, 28.4, 15.2, '9aa89f', 'B'), (-822.9, 134.5, 28.4, 15.2, '99a48f', 'A'), (-782.2, 134.6, 28.4, 15.2, '9ba48f', 'A'),
    (-944.1, 158.1, 28.4, 15.2, 'adad86', 'A'), (-906.4, 158.3, 28.4, 15.2, 'a7ae9c', 'B'), (-865.8, 158.9, 28.4, 15.2, 'a8ac83', 'A'), (-782.2, 158.9, 28.4, 15.2, 'a2ad97', 'B'),
    (-1034.7, 188.8, 28.4, 15.2, 'bf6f5e', 'B'), (-996.1, 188.8, 28.4, 15.2, '714f42', 'B'), (-865.8, 188.8, 28.4, 15.2, '785b4c', 'B'), (-826.6, 188.8, 28.4, 15.2, '836350', 'B'),
    (-788.8, 188.8, 28.4, 15.2, '996350', 'B'), (-1034.7, 212.5, 28.4, 15.2, '7d5b4b', 'A'), (-996.1, 212.5, 28.4, 15.2, '6c483b', 'A'), (-865.8, 212.5, 28.4, 15.2, '795747', 'A'),
    (-826.6, 212.5, 28.4, 15.2, '846450', 'A'), (-788.8, 212.5, 28.4, 15.2, '846550', 'A'), (-1015.2, 254.8, 28.4, 15.2, 'eee6c1', 'B'), (-977.7, 254.8, 28.4, 15.2, 'f9f2c8', 'A'),
    (-865.8, 256.4, 28.4, 15.2, 'faf4cb', 'A'), (-782.2, 256.4, 28.4, 15.2, 'f0e9c2', 'A'), (-1015.2, 279.3, 28.4, 15.2, 'f4eec7', 'A'), (-977.7, 279.3, 28.4, 15.2, 'fbf7cc', 'B'),
    (-947.1, 275.9, 14.6, 29, 'fcfbcf', 'B'), (-923.1, 275.9, 14.6, 29, 'fcfcd4', 'B'), (-899.4, 275.9, 14.6, 29, 'f6edc6', 'B'), (-865.8, 280.8, 28.4, 15.2, 'fbf6cb', 'B'),
    (-822.7, 280.8, 28.4, 15.2, 'f5edc5', 'A'), (-782.2, 280.8, 28.4, 15.2, 'ede9c3', 'B'),
]
NHA_HALL = (-901.2, 244.2, 14.5, 13.6)  # a hipped teal roof in the same image, not there in 2023: one storey, taken as a hall
EAVES = .3  # m of roof beyond the walls (estimated)
DROP = [(12, 10)]  # trees at the hall's corner in the satellite view, outlined as a building


def rng(seed):
    s = [seed & 0xffffffff]

    def f():
        s[0] = (s[0] + 0x6D2B79F5) & 0xffffffff
        t = s[0]
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xffffffff
        t ^= (t + (((t ^ (t >> 7)) * (t | 61)) & 0xffffffff)) & 0xffffffff
        return ((t ^ (t >> 14)) & 0xffffffff) / 4294967296
    return f


def classify(cls, A, x, z, w, main_d, near, rnd):
    """Kind, storeys, light upper storeys (1) or not, slab roof (1) or tin: estimates."""
    if cls in ('school', 'college', 'university', 'kindergarten'): return 'school', 3 if A > 250 else 2 if A > 100 else 1, 0, 1
    if cls in ('church', 'chapel'): return 'church', 2, 0, 0
    if cls == 'roof': return 'court', 2, 0, 0
    if cls == 'apartments': return 'apart', 4 if A > 250 else 3, 0, 1
    if cls in ('hospital', 'office'): return 'public', 3, 0, 1
    if A > 700 or cls in ('warehouse', 'industrial'): return 'big', 2, 0, 0
    if main_d < 16 or cls in ('commercial', 'retail'):
        f = rnd()
        return 'shop', 1 if A < 25 else 2 if f < .55 else 3 if f < .92 else 4, 0, 1 if rnd() < .55 else 0
    f = rnd()
    if near > 34 and A < 75:  # many neighbours within 40 m: tight rows
        fl = 1 if A < 22 else 2 if f < .55 else 1
        return 'dense', fl, 1 if fl > 1 and rnd() < .6 else 0, 0 if rnd() < .9 else 1
    if A < 30: return 'house', 1, 0, 0
    if A < 75: return 'house', 2 if f < .55 else 1, 1 if f < .18 else 0, 0 if rnd() < .85 else 1
    return 'subd', 1 if f < .18 else 3 if f > .9 else 2, 0, 0 if rnd() < .75 else 1


class Cells:
    """The map in 1 m cells (cell i, j round x0 + i, z0 + j)."""
    def __init__(self, b0):
        self.x0, self.z0 = math.floor(b0[0]), math.floor(b0[2])
        self.nx, self.nz = math.ceil(b0[1]) - self.x0 + 1, math.ceil(b0[3]) - self.z0 + 1

    def rect(self, x, z, w, d, t):
        """The cells of a turned rectangle: the window and which of its cells."""
        import numpy as np
        R = math.hypot(w, d) / 2 + 1
        i0, i1 = max(0, int(x - R - self.x0)), min(self.nx, int(x + R - self.x0) + 2)
        j0, j1 = max(0, int(z - R - self.z0)), min(self.nz, int(z + R - self.z0) + 2)
        if i0 >= i1 or j0 >= j1:
            return (slice(0, 0), slice(0, 0)), np.zeros((0, 0), bool)
        X, Z = np.meshgrid(np.arange(i0, i1) + self.x0 - x, np.arange(j0, j1) + self.z0 - z)
        c, s = math.cos(t), math.sin(t)
        return (slice(j0, j1), slice(i0, i1)), (abs(X * c - Z * s) <= w / 2) & (abs(X * s + Z * c) <= d / 2)

    def blank(self):
        import numpy as np
        return np.zeros((self.nz, self.nx), bool)

    def mark(self, m, x, z, w, d, t):
        win, on = self.rect(x, z, w, d, t)
        m[win] |= on

    def line(self, m, r, w):
        for i in range(0, len(r) - 2, 2):
            ax, az, bx, bz = (v / 10 for v in r[i:i + 4])
            self.mark(m, (ax + bx) / 2, (az + bz) / 2, math.dist((ax, az), (bx, bz)) + w, w, math.atan2(az - bz, bx - ax))

    def poly(self, m, r):
        ring = [(r[i] / 10, r[i + 1] / 10) for i in range(0, len(r), 2)]
        xs, zs = [p[0] for p in ring], [p[1] for p in ring]
        for j in range(max(0, int(min(zs) - self.z0)), min(self.nz, int(max(zs) - self.z0) + 2)):
            for i in range(max(0, int(min(xs) - self.x0)), min(self.nx, int(max(xs) - self.x0) + 2)):
                if in_ring(ring, i + self.x0, j + self.z0):
                    m[j, i] = True


def streets_of(roads):
    """Street segments in 40 m cells: a function for the nearest one to a spot (distance to its middle line, width, turn), and one
    for how far the spot is from any street's edge."""
    cells = {}
    for kind, w, _, r in roads:
        if kind in ('footway', 'path', 'steps', 'pedestrian'):
            continue
        for i in range(0, len(r) - 2, 2):
            a = [v / 10 for v in r[i:i + 4]]
            n = max(1, math.ceil(math.dist(a[:2], a[2:]) / 20))
            for k in range(n + 1):
                cells.setdefault((round((a[0] + (a[2] - a[0]) * k / n) / 40), round((a[1] + (a[3] - a[1]) * k / n) / 40)), []).append((a, w))

    def nearest(x, z):
        best = None
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, w in cells.get((round(x / 40) + i, round(z / 40) + j), ()):
                    q = seg_dist(*a, x, z)
                    if best is None or q < best[0]:
                        best = (q, w, math.atan2(a[1] - a[3], a[2] - a[0]))
        return best

    def edge(x, z):
        return min((seg_dist(*a, x, z) - w / 2 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, w in cells.get((round(x / 40) + i, round(z / 40) + j), ())), default=1e9)
    return nearest, edge


def missing_houses(raw, G, inside, blds, roads, water, areas, ground_at):
    """Houses the outlines miss. Detected: Google's 2023 presence shows a building where no outline stands; a rectangle turned
    with the nearest street and grown while presence lasts. Fill (estimated, for the look): one row of houses on the lots left
    along residential streets, most of those under trees and some of the open ones. Rows x, z, w, d, turn, height or tree cover."""
    import numpy as np
    at = load_google(raw)
    X, Z = np.meshgrid(np.arange(G.nx) + G.x0, np.arange(G.nz) + G.z0)
    P, H = at(X, Z)
    built, solid, beside, street, creek, kept_out, open_ = (G.blank() for _ in range(7))
    for x, z, w, d, rot, *_ in blds:
        G.mark(built, x / 10, z / 10, w / 10 + 1, d / 10 + 1, math.radians(rot))
        G.mark(solid, x / 10, z / 10, w / 10, d / 10, math.radians(rot))
        if w * d > 25000:  # a large outline stands a few metres off its roof: what shows beside it is the same building
            G.mark(beside, x / 10, z / 10, w / 10 + 10, d / 10 + 10, math.radians(rot))
    for kind, w, _, r in roads:
        G.line(street, r, w + (1.5 if w >= 4 else 0))
    near_creek = G.blank()
    for kind, w, _, r in water:
        G.line(creek, r, w + 4)
        G.line(near_creek, r, w + 16)
    for kind, _, r in areas:
        G.poly(kept_out, r)
        if kind not in ('school', 'parking'):
            G.poly(open_, r)
    x0, z0, x1, z1 = NHA_BOX
    nha = (X > x0) & (X < x1) & (Z > z0) & (Z < z1)
    nearest, street_edge = streets_of(roads)
    look = lambda m, x, z: m[min(G.nz - 1, max(0, round(z - G.z0))), min(G.nx - 1, max(0, round(x - G.x0)))]

    # --- detected
    free = (P > PRESENT) & ~built & ~beside & ~street & ~creek & ~open_ & inside
    found_share = float(((P > PRESENT) & inside & ~street).sum()), float(((P > PRESENT) & inside & ~street & built).sum())
    depth, m = np.zeros(free.shape, np.int8), free.copy()
    for k in range(6):  # how far inside a free patch each cell is
        depth += m
        q = m.copy()
        q[1:] &= m[:-1]; q[:-1] &= m[1:]; q[:, 1:] &= m[:, :-1]; q[:, :-1] &= m[:, 1:]
        m = q
    J, I = np.nonzero(depth >= 2)
    rnd = rng(1752023)
    detected = []
    for k in np.argsort(-depth[J, I] - P[J, I] * .5, kind='stable'):
        j, i = J[k], I[k]
        if not free[j, i]:
            continue
        x, z = float(i + G.x0), float(j + G.z0)
        st = nearest(x, z)
        t = st[2] if st else 0.0
        c, sn = math.cos(t), math.sin(t)
        world = lambda u, v: (x + u * c + v * sn, z + v * c - u * sn)
        ext = [1.5, 1.5, 1.5, 1.5]  # along -, along +, across -, across +
        hit = lambda u0, u1, v0, v1: np.mean([look(free, *world(u, v)) for u in np.arange(u0, u1 + .01, max(.5, (u1 - u0) / 6)) for v in np.arange(v0, v1 + .01, max(.5, (v1 - v0) / 6))])
        if hit(-1.5, 1.5, -1.5, 1.5) < .8:
            continue
        ml, md = 6 + 3 * rnd(), 8 + 3 * rnd()  # no larger than an ordinary house
        go = [True] * 4
        while any(go):
            for q in range(4):
                if not go[q]:
                    continue
                if (ext[0] + ext[1] if q < 2 else ext[2] + ext[3]) + .5 > (ml if q < 2 else md):
                    go[q] = False
                    continue
                e = ext[q]
                strip = {0: (-e - .5, -e, -ext[2], ext[3]), 1: (e, e + .5, -ext[2], ext[3]), 2: (-ext[0], ext[1], -e - .5, -e), 3: (-ext[0], ext[1], e, e + .5)}[q]
                if hit(*strip) >= .7:
                    ext[q] += .5
                else:
                    go[q] = False
        w, d = ext[0] + ext[1], ext[2] + ext[3]
        cx, cz = world((ext[1] - ext[0]) / 2, (ext[3] - ext[2]) / 2)
        G.mark(free, cx, cz, w + .8, d + .8, t)  # placed or not, this patch is done
        free[G.rect(cx, cz, w + .8, d + .8, t)[0]] &= ~G.rect(cx, cz, w + .8, d + .8, t)[1]
        if min(w, d) < 3.4 or w * d < 16:
            continue
        win, on = G.rect(cx, cz, w, d, t)
        if (built[win] & on).sum() > .05 * on.sum() or (solid[win] & on).any() or (open_[win] & on).any():
            continue
        if any(street_edge(cx + u * w / 2 * c + v * d / 2 * sn, cz + v * d / 2 * c - u * w / 2 * sn) < .2 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1), (0, 1), (0, -1), (1, 0), (-1, 0))):
            continue  # a corner on the street
        h = H[win][on & (P[win] > .25)]
        detected.append((cx, cz, w, d, t, float(np.median(h)) if len(h) else 3.5))
    for x, z, w, d, t, _ in detected:
        G.mark(built, x, z, w + 1, d + 1, t)

    # --- estimated fill
    g, gx, gz, dx, dz = load_canopy(raw)
    can = g[np.clip(np.round((Z[:, 0] - gz[0]) / dz).astype(int), 0, len(gz) - 1)][:, np.clip(np.round((X[0] - gx[0]) / dx).astype(int), 0, len(gx) - 1)]
    no = built | street | near_creek | kept_out | nha | ~inside
    rnd = rng(175)
    fill, why = [], {'under trees': 0, 'open': 0}
    for kind, rw, _, r in sorted(roads, key=lambda q: q[3]):
        if kind not in ('residential', 'living_street', 'unclassified'):
            continue
        for i in range(0, len(r) - 2, 2):
            ax, az, bx, bz = (v / 10 for v in r[i:i + 4])
            L = math.dist((ax, az), (bx, bz))
            if L < 8:
                continue
            ux, uz, t = (bx - ax) / L, (bz - az) / L, math.atan2(az - bz, bx - ax)
            for side in (-1, 1):
                at_ = 3 + 2 * rnd()
                while at_ < L - 4:
                    w, d, back = 5.5 + 3 * rnd(), 6.5 + 3 * rnd(), 1.5 + 1.5 * rnd()
                    m_ = rw / 2 + back + d / 2
                    cx, cz = ax + ux * (at_ + w / 2) - uz * side * m_, az + uz * (at_ + w / 2) + ux * side * m_
                    at_ += 1.5
                    win, on = G.rect(cx, cz, w + 1, d + 1, t)
                    if not on.any() or (no[win] & on).any():
                        continue
                    lo = [ground_at(cx + u * w / 2 * ux - v * d / 2 * uz, cz + u * w / 2 * uz + v * d / 2 * ux) for u in (-1, 1) for v in (-1, 1)]
                    if max(lo) - min(lo) > .16 * math.hypot(w, d):  # a steep lot
                        continue
                    tree = float((can[win][on] >= TREE_MIN).mean())
                    tall = tree >= .4 and float(np.median(can[win][on & (can[win] >= TREE_MIN)])) >= 3 + 1.4 + OVER_ROOF
                    if tree >= .4 and not tall:  # bushes: too low for a house under them
                        continue
                    if rnd() > (.85 if tall else .4):
                        at_ += w
                        continue
                    fill.append((cx, cz, w, d, t, int(tall)))
                    why['under trees' if tall else 'open'] += 1
                    G.mark(no, cx, cz, w + 1, d + 1, t)
                    at_ += w - 1
    print('presence over', PRESENT, 'off the streets: covered by outlines', round(found_share[1] / found_share[0], 3), '; detected', len(detected), '; fill', len(fill), why)
    return detected, fill


def flat(p, k=10): return [round(v * k) for q in p for v in q]


def closed(p): return simplify(p[:len(p) // 2 + 1])[:-1] + simplify(p[len(p) // 2:])[:-1]


def build(raw, out, dtm=None, dtm_name=''):
    import numpy as np
    osm = json.loads((raw / 'osm.json').read_text(encoding='utf8'))['elements']
    rel = next(e for e in osm if e['type'] == 'relation' and e['id'] == BOUNDARY_REL)
    segs = [[xz(p['lon'], p['lat']) for p in m['geometry']] for m in rel['members'] if m['type'] == 'way' and m.get('geometry')]
    ring = segs.pop(0)
    while segs:
        i, s = next((i, s if math.dist(s[0], ring[-1]) < .5 else s[::-1]) for i, s in enumerate(segs) if min(math.dist(s[0], ring[-1]), math.dist(s[-1], ring[-1])) < .5)
        ring += s[1:]
        segs.pop(i)
    ring = closed(ring)
    b0 = [min(p[0] for p in ring) - MARGIN, max(p[0] for p in ring) + MARGIN, min(p[1] for p in ring) - MARGIN, max(p[1] for p in ring) + MARGIN]
    memo = {}

    def keep(x, z):  # inside the barangay, or within the margin round it (8 m cells)
        if not (b0[0] < x < b0[1] and b0[2] < z < b0[3]):
            return False
        k = (round(x / 8) * 8, round(z / 8) * 8)
        if k not in memo:
            memo[k] = in_ring(ring, *k) or min(seg_dist(*ring[i - 1], *ring[i], *k) for i in range(len(ring))) < MARGIN
        return memo[k]

    # ground grid, y = 0 at the hall's corner
    x0, z0 = math.floor(b0[0] / STEP) * STEP - 2 * STEP, math.floor(b0[2] / STEP) * STEP - 2 * STEP
    nx, nz = math.ceil((b0[1] - x0) / STEP) + 3, math.ceil((b0[3] - z0) / STEP) + 3
    dem = load_dem(raw)
    sea, elev0, better, known = np.array([[dem(x0 + i * STEP, z0 + j * STEP) for i in range(nx)] for j in range(nz)]), dem(0, 0), None, np.zeros((nz, nx))
    if dtm:
        lidar = load_dtm(dtm)
        sea, known = with_dtm(sea, lidar, x0, z0)
        elev0 = float(surface(sea, x0, z0, STEP, 0, 0))
        better = lambda x, z: lidar(x, z) - elev0
    land = np.round((sea - elev0) * 100) / 100

    # roads and water, split where they leave the map; areas; named places
    roads, water, areas, places, seen, flow = [], [], [], [], set(), []
    NAMED = ('school', 'college', 'university', 'hospital', 'clinic', 'townhall', 'place_of_worship', 'police', 'community_centre', 'marketplace')
    for e in osm:
        t = e.get('tags', {})
        if e['id'] in seen or e['type'] == 'relation':
            continue
        seen.add(e['id'])
        if e['type'] == 'node':
            x, z = xz(e['lon'], e['lat'])
            if not keep(x, z):
                continue
            if t.get('name') and (t.get('place') or t.get('amenity') in NAMED):
                places.append([t['name'], t.get('place') or t['amenity'], round(x), round(z)])
            continue
        if not e.get('geometry'):
            continue
        pts = [xz(p['lon'], p['lat']) for p in e['geometry'] if p]
        if (t.get('highway') in WIDTH or t.get('waterway') in ('river', 'stream', 'drain', 'canal') ) and t.get('area') != 'yes':
            runs, run, outside = [], [], []
            for p in pts:
                if keep(*p):
                    if outside and not run:
                        outside[-1].append(p)
                    run.append(p)
                    continue
                if run or not outside:
                    outside.append(run[-1:])
                if run:
                    runs.append(run)
                    run = []
                outside[-1].append(p)
            for r in runs + [run]:
                if len(r) < 2:
                    continue
                r = flat(simplify(r) if r[0] != r[-1] else closed(r) + [r[0]])
                if 'highway' in t:
                    roads.append([t['highway'], WIDTH[t['highway']], t.get('name', ''), r])
                else:
                    wide, hidden = {'river': 7, 'canal': 3, 'stream': 3, 'drain': 2}[t['waterway']], t.get('tunnel', 'no') != 'no'
                    water.append(['culvert' if hidden else t['waterway'], wide, t.get('name', ''), r])
                    flow.append(([(r[i] / 10, r[i + 1] / 10) for i in range(0, len(r), 2)], wide, not hidden))
            if 'highway' not in t:  # its parts off the map: for the flow alone
                flow += [([(round(x * 10) / 10, round(z * 10) / 10) for x, z in q], 1, False) for q in outside if len(q) > 1]
            continue
        cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if not keep(cx, cz):
            continue
        le, na, am = t.get('leisure'), t.get('natural'), t.get('amenity')
        kind = ('water' if na == 'water' else 'pool' if le == 'swimming_pool' else 'court' if le == 'pitch' else 'green' if le in ('park', 'garden', 'playground') or na in ('grassland', 'wood', 'scrub')
                else 'school' if am in ('school', 'college', 'university') and 'building' not in t else 'parking' if am == 'parking' else '')
        if kind and pts[0] == pts[-1] and len(pts) > 3:
            areas.append([kind, t.get('name', ''), flat(closed(pts))])
        if t.get('name') and (t.get('place') or am in NAMED):
            places.append([t['name'], t.get('place') or am, round(cx), round(cz)])

    # the creeks' water runs downhill: the ground round them first
    net = Creeks(flow)
    before, graded = net.on_grid(land, x0, z0), grade(land, x0, z0, net, known)
    low = np.array(net.falling(before)) - before
    open_ = np.zeros(len(net.P), bool)
    for ids, _, is_open in net.lines:
        open_[ids] |= is_open
    climb = sum(max(0, before[i] - before[u]) for ids, _, o in net.lines if o for u, i in zip(ids, ids[1:]))
    print('creeks:', round(sum(math.dist(net.P[u], net.P[i]) for ids, _, o in net.lines if o for u, i in zip(ids, ids[1:])) / 1000, 2), 'km open; the ground climbed', round(float(climb), 1),
          'm along them, up to', round(-float(low[open_].min()), 1), 'm over a spot above; ground lowered by 1 m or more over', round(float((land - graded > 1).sum() * STEP ** 2 / 1e4), 1), 'ha, at most', round(float((land - graded).max()), 1), 'm')
    ground = [round(v * 100) for v in graded.ravel()]
    graded = np.array(ground).reshape(nz, nx) / 100
    bed = beds_of(graded, x0, z0, net, better)

    # road segments in 40 m cells, to drop outlines that sit on a road and to find the main roads
    cells = {}
    for cls, w, _, r in roads:
        p = [(r[i] / 10, r[i + 1] / 10) for i in range(0, len(r), 2)]
        for a, b in zip(p, p[1:]):
            n = max(1, math.ceil(math.dist(a, b) / 20))
            for i in range(n):
                s = [a[k] + (b[k] - a[k]) * i / n for k in (0, 1)] + [a[k] + (b[k] - a[k]) * (i + 1) / n for k in (0, 1)]
                cells.setdefault((round(s[0] / 40), round(s[1] / 40)), []).append((cls, w, *s))

    def roads_near(x, z): return [s for i in (-1, 0, 1) for j in (-1, 0, 1) for s in cells.get((round(x / 40) + i, round(z / 40) + j), ())]

    rows = []
    for line in (raw / 'buildings.json').read_text(encoding='utf8').splitlines():
        r = json.loads(line)
        q = [xz(*map(float, p.split())) for p in re.search(r'\(\(+([^()]*)\)', r['wkt']).group(1).split(',')][:-1]
        A = poly_area(q)
        if A < 9 or not keep(sum(p[0] for p in q) / len(q), sum(p[1] for p in q) / len(q)):
            continue
        f = rect_fit(q)
        if f and not any(math.dist(f[:2], p) < 4 for p in DROP):
            sx, sz = SRC_SHIFT.get(r['src'], (0, 0))
            rows.append((r, A, f[0] + sx, f[1] + sz, *f[2:]))
    # the NHA's blocks: one image for all of them, in place of any outline that covers a part of one
    def on_block(b):
        c, s = math.cos(b[6]), math.sin(b[6])
        pts = [(b[2] + u * b[4] * c + v * b[5] * s, b[3] + v * b[5] * c - u * b[4] * s) for u in (-.4, -.2, 0, .2, .4) for v in (-.4, -.2, 0, .2, .4)]
        by = 4 if b[1] > 80 else 1  # a large outline in the gap between two blocks is a part of them too (the image shows only sheds)
        return sum(any(abs(x - n[0]) < n[2] / 2 + by and abs(z - n[1]) < n[3] / 2 + by for n in NHA_BLOCKS) for x, z in pts) >= 5 or any(abs((n[0] - b[2]) * c - (n[1] - b[3]) * s) < b[4] / 2 and abs((n[0] - b[2]) * s + (n[1] - b[3]) * c) < b[5] / 2 for n in NHA_BLOCKS)
    nha = [b for b in rows if NHA_BOX[0] < b[2] < NHA_BOX[2] and NHA_BOX[1] < b[3] < NHA_BOX[3] and on_block(b)]
    rows = [b for b in rows if b not in nha]
    for i, (x, z, w, d, col, stair) in enumerate(NHA_BLOCKS):
        w, d = w - 2 * EAVES, d - 2 * EAVES
        rows.append((dict(id=f'nha-{i}', src='esri', **{'class': None}, name=None, num_floors=None, height=None, nha=(col, stair)), w * d, x, z, w, d, 0.0))
    x, z, w, d = NHA_HALL
    rows.append((dict(id='nha-hall', src='esri', **{'class': None}, name=None, num_floors=None, height=None, hall=True), w * d, x, z, w, d, 0.0))
    # an outline whose middle lies in a larger one is dropped (the same building twice, or a part of it)
    rows.sort(key=lambda b: (-b[1], b[0]['id']))
    grid, kept, inner = {}, [], 0
    for b in rows:
        x, z = b[2], b[3]
        hit = False
        for o in grid.get((int(x // 20), int(z // 20)), ()):
            c, s = math.cos(o[6]), math.sin(o[6])
            if abs((x - o[2]) * c - (z - o[3]) * s) < o[4] / 2 and abs((x - o[2]) * s + (z - o[3]) * c) < o[5] / 2:
                hit = True
                break
        if hit:
            inner += 1
            continue
        kept.append(b)
        R = math.hypot(b[4], b[5]) / 2
        for i in range(int((x - R) // 20), int((x + R) // 20) + 1):
            for j in range(int((z - R) // 20), int((z + R) // 20) + 1):
                grid.setdefault((i, j), []).append(b)
    rows = kept
    dens = {}
    for b in rows:
        dens.setdefault((int(b[2] // 40), int(b[3] // 40)), []).append(b)
    google = load_google(raw)
    blds, stats, names, blocks = [], {'dropped: inside another': inner, 'replaced by NHA blocks': len(nha)}, [], []

    def count(k): stats[k] = stats.get(k, 0) + 1
    for r, A, x, z, w, d, rot in sorted(rows, key=lambda b: (round(b[3]), round(b[2]), b[0]['id'])):
        rn = [(s, seg_dist(*s[2:], x, z)) for s in roads_near(x, z)]
        if any(dd < s[1] / 2 for s, dd in rn if s[0] not in ('footway', 'path', 'steps', 'service')):
            count('dropped: on a road')
            continue
        main_d = min((dd - s[1] / 2 - d / 2 for s, dd in rn if s[0] in ('secondary', 'tertiary')), default=1e9)
        near = sum(math.hypot(b[2] - x, b[3] - z) < 40 for i in (-1, 0, 1) for j in (-1, 0, 1) for b in dens.get((int(x // 40) + i, int(z // 40) + j), ()))
        kind, floors, upper, slab = classify(r['class'], A, x, z, w, main_d, near, rng(zlib.crc32(r['id'].encode())))
        given = r['num_floors'] or (r['height'] and max(1, round(r['height'] / 3)))
        # storeys from Google's height (2023, good to about 1.5 m) where the source gives none: up to 5 m one, then 3 m each
        seen = False
        if google and not given and kind in ('house', 'dense', 'subd', 'shop', 'apart', 'public', 'school'):
            c, sn = math.cos(rot), math.sin(rot)
            uv = [(u * w, v * d) for u in (-.35, -.18, 0, .18, .35) for v in (-.35, -.18, 0, .18, .35)]
            pp, hh = google([x + u * c + v * sn for u, v in uv], [z + v * c - u * sn for u, v in uv])
            if pp.mean() > PRESENT:
                floors, seen = 1 if NHA_BOX[0] < x < NHA_BOX[2] and NHA_BOX[1] < z < NHA_BOX[3] else max(1, min(6, int((sorted(hh[pp > .25])[(pp > .25).sum() // 2] + 1) // 3))), True
                upper = upper if floors > 1 else 0
                count('storeys from height')
        if r.get('nha'):  # five storeys (the architect's page; not confirmed) under a pitched sheet roof
            kind, floors, upper, slab = 'nha', 5, 0, 0
            blocks.append([len(blds), *r['nha']])
        if r.get('hall'):
            kind, floors, upper, slab = 'public', 1, 0, 0
            blocks.append([len(blds), '3f7f7c', ''])
        if given:
            floors = min(30, int(given))
            count('storeys given')
        count(kind)
        count(r['src'])
        if r['name']:
            names.append([len(blds), r['name']])
        # a row of 8: x, z, w, d in dm; turn in degrees; storeys; kind; flags (1 light upper storeys, 2 slab roof, 4 inside the barangay, 8 storeys given, 16 traced, 32 storeys from Google's height, 64 detected)
        blds.append([round(x * 10), round(z * 10), round(w * 10), round(d * 10), round(math.degrees(rot)), floors, KINDS.index(kind), upper + 2 * slab + 4 * in_ring(ring, x, z) + 8 * bool(given) + 16 * (r['src'] == 'esri') + 32 * seen])

    fill = []
    if google:
        G = Cells(b0)
        inside = np.zeros((G.nz, G.nx), bool)
        for j in range(0, G.nz, 4):
            for i in range(0, G.nx, 4):
                if keep(G.x0 + i + 1.5, G.z0 + j + 1.5):
                    inside[j:j + 4, i:i + 4] = True

        def ground_at(x, z):  # before the grading, so that the seeded choice of lots does not hang on it
            i, j = min(nx - 2, max(0, int((x - x0) // STEP))), min(nz - 2, max(0, int((z - z0) // STEP)))
            u, v = (x - x0) / STEP - i, (z - z0) / STEP - j
            return (land[j, i] * (1 - u) + land[j, i + 1] * u) * (1 - v) + (land[j + 1, i] * (1 - u) + land[j + 1, i + 1] * u) * v
        found, lots = missing_houses(raw, G, inside, blds, roads, water, areas, ground_at)

        def steep(x, z, w, d, t, _):  # a lot on the side of a graded valley
            c, s = math.cos(t), math.sin(t)
            y = surface(graded, x0, z0, STEP, *np.array([(x + u * w / 2 * c + v * d / 2 * s, z + v * d / 2 * c - u * w / 2 * s) for u in (-1, 1) for v in (-1, 1)]).T)
            return y.max() - y.min() > .16 * math.hypot(w, d)
        n = len(lots)
        lots = [q for q in lots if not steep(*q)]
        print(n - len(lots), 'of the estimated houses dropped: steep after the grading')
        for x, z, w, d, t, h in found:
            near = sum(math.hypot(b[2] - x, b[3] - z) < 40 for i in (-1, 0, 1) for j in (-1, 0, 1) for b in dens.get((int(x // 40) + i, int(z // 40) + j), ()))
            kind, _, upper, slab = classify(None, w * d, x, z, w, 1e9, near, rng(zlib.crc32(f'found {x:.0f} {z:.0f}'.encode())))
            floors = max(1, min(4, int((h + 1) // 3)))
            count('detected')
            blds.append([round(x * 10), round(z * 10), round(w * 10), round(d * 10), round(math.degrees(t)), floors, KINDS.index(kind), (upper if floors > 1 else 0) + 2 * slab + 4 * in_ring(ring, x, z) + 32 + 64])
        fill = [v for x, z, w, d, t, tree in lots for v in (round(x * 10), round(z * 10), round(w * 10), round(d * 10), round(math.degrees(t)), tree + 4 * in_ring(ring, x, z))]
    cut, cm = cut_creeks(graded, x0, z0, net, bed, roads, [(x / 10, z / 10, w / 10, d / 10, math.radians(t)) for x, z, w, d, t, *_ in blds + [fill[i:i + 6] for i in range(0, len(fill), 6)]])
    write_area(ring, Path(__file__).parent / 'area' / 'brgy175-area.zip')
    tall, area = canopy_trees(raw, keep, blds)
    tx0, tz0 = math.floor(b0[0]) - 10, math.floor(b0[2]) - 10
    pack = {'x0': tx0, 'z0': tz0, 'n': len(tall),
            'p': base64.b64encode(b''.join(struct.pack('<HH', round((x - tx0) * 10), round((z - tz0) * 10)) for x, z, _ in tall)).decode(),
            'h': base64.b64encode(bytes(min(255, round(h * 5)) for *_, h in tall)).decode()}

    def js(v): return json.dumps(v, ensure_ascii=True, separators=(',', ':'))
    head = ('/* Generated by tools/brgy175/build_map.py; do not edit by hand. Barangay 175, Camarin, North Caloocan.\n'
            '   Map data (c) OpenStreetMap contributors (ODbL); buildings: Overture Maps Foundation ' + OVERTURE + ' (ODbL; OpenStreetMap,\n'
            '   Google Open Buildings, Microsoft ML Buildings); ground: Copernicus DEM GLO-30 ((c) DLR e.V. 2010-2014, (c) Airbus Defence\n'
            '   and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA). Trees: Meta / WRI\n'
            '   global canopy height map v1 (CC BY 4.0). NHA blocks traced from Esri World Imagery (Vantor, 25 April 2025).\n'
            '   Detected houses and storeys from height: Google Open Buildings 2.5D Temporal v1, 30 June 2023 (CC BY 4.0). fill: estimated\n'
            '   houses, for the look. Storeys are estimated unless flagged.\n'
            '   Creek beds: downhill along the mapped creeks, depth estimated (ground.cut: spots of the fine grid, heights in cm).\n'
            '   Lengths in dm, ground heights in cm; trees: x and z in dm from (x0, z0) m as 16-bit numbers, heights in 0.2 m, in base64. */\n')
    body = [('origin', [LAT0, LON0]), ('elev0', round(elev0, 1)), ('kinds', KINDS), ('boundary', flat(ring)), ('ground', dict(x0=x0, z0=z0, step=STEP, nx=nx, nz=nz, dtm=[dtm_name, round(float((known > 0).mean()), 2)] if dtm else 0, cut=pack_cut(cut, cm), h=ground)),
            ('roads', roads), ('water', water), ('areas', areas), ('trees', pack), ('places', places), ('names', names), ('nha', blocks), ('fill', fill), ('b', [v for b in blds for v in b])]
    out.write_text(head + 'window.BRGY175={' + ',\n'.join(f'{k}:{js(v)}' for k, v in body) + '};\n', encoding='ascii', newline='\n')
    print(len(blds), 'buildings,', len(roads), 'roads,', len(water), 'water,', len(areas), 'areas,', nx, 'x', nz, 'ground,', out.stat().st_size, 'bytes')
    print(stats)
    print(len(tall), 'trees over', round(area / 1e6, 2), 'km2 of canopy of', TREE_MIN, 'm or more')
    print('ground', min(ground) / 100, max(ground) / 100, 'elev0', elev0, 'bounds', b0)


if __name__ == '__main__':
    if len(sys.argv) < 3 or sys.argv[1] not in ('fetch', 'canopy', 'google', 'build'):
        sys.exit(__doc__)
    if sys.argv[1] == 'fetch':
        fetch(Path(sys.argv[2]))
    elif sys.argv[1] == 'canopy':
        fetch_canopy(Path(sys.argv[2]))
    elif sys.argv[1] == 'google':
        fetch_google(Path(sys.argv[2]))
    else:
        opt = {k: sys.argv[sys.argv.index(k) + 1] for k in ('--dtm', '--dtm-name') if k in sys.argv}
        build(Path(sys.argv[2]), Path(sys.argv[3]), opt.get('--dtm'), opt.get('--dtm-name', 'a better ground file'))
