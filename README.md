# KALASAG Node System – Interactive Model

A self-contained interactive model of the KALASAG LoRa distress system: the survivor distress node, the mobile relay tower and the console with its USB LoRa transceiver, plus a simulated incident dashboard.

**Survivor node → Mobile relay tower → Console transceiver → Offline console**

Each device tab has two views:

- **Hardware**: the assembled device with selectable parts, X-ray, exploded view, wires that follow the parts, and (for the node) a part-size editor with OBJ/STL import.
- **Measured**: the same device at true scale as plain blocks, with dimension lines, the size source of every part (✅ datasheet, ⚠️ shop listing, 📏 still to be measured) and every net drawn. Each part's label lists its wires (for example `GPIO33 → U2 RXEN`); click one to follow that wire. **Layout drawing** opens the team's layout drawing for the device (top view, side sections, device in use, size table), with zoom and pan.

**Labels** (in the control bar) can show on hover (default), on the parts, at the sides with leader lines, or not at all. Parts of the same kind, such as the four standoffs, share one label. **Free cam** flies the camera anywhere: drag to look, W A S D or the arrow keys to move, Q / E down / up, Shift faster, Esc to return.

Both views read the same data file, `data/kalasag-layout.js`. The layout drawings are SVG exports of the team's `documents/diagrams/*-layout.drawio` files in `references/drawings/`, indexed by `data/kalasag-drawings.js`. To refresh them after the drawings change, run `node documents/tools/kalasag-layout/serve.mjs` in the team's documents folder and open `http://127.0.0.1:8765/export` (it needs internet for the draw.io viewer). It is generated from the team's parts register and layout data (`documents/notes/hardware/layout-data.json`, layout run of 2026-11-27); a copy of the register is in [references/parts-register.csv](references/parts-register.csv). Selecting a part shows its register row and datasheet links.

## Design notes

- **Radio band:** 915–918 MHz on all three devices. The SX1262 module is not chosen yet (candidate Ebyte E22-900M22S); its carrier board is drawn at the listing size.
- **Survivor node:** 158 × 90 × 60 IP65 case on a wall, landscape. The three buttons sit in a column on the right of the lid with the status and battery LEDs beside them, under a hinged clear cover; TRAPPED has its own flip guard. Three IFR18650 cells (1S3P, 3.2 V, 4.5 Ah) lie side by side under the perfboard, which stands on ≈ 21 mm standoffs; the TP5000 charger, BMS and PTC fuse are on the floor. PCF8574 I/O expander, power switch SW4 and DC jack J1 are included. The antenna is an external ≈ 100–110 mm 915 MHz whip on an SMA bulkhead (J2) in the top wall.
- **Node wiring:** every wire follows the Rev B pin map (the nets in the layout data): buttons GPIO0–2, ADXL345 INT1 GPIO3, battery sense GPIO4, radio SPI GPIO5–7 and GPIO21, I²C GPIO8/9, BUSY GPIO10, DIO1 GPIO20; the PCF8574 drives the LEDs (P0–P3), radio NRST (P4) and RXEN (P5).
- **Relay tower:** drawn at true scale (7 model units per metre). A 3.2 m C-stand with the 8 dBi antenna on top (tip ≈ 4.1 m). The 158 × 90 × 60 IP66 box sits at ≈ 1.2 m on the mast with the SMA up and the cable gland down. The 12 V 7 Ah battery is in its own case at the tripod foot; the 12 V lead carries an inline 2 A fuse F1 at the battery end and enters the box through gland J1. TX ≤ 15 dBm (≈ 200 mW EIRP with the 8 dBi antenna); battery sense divider R1 100k / R2 20k on GPIO34.
- **Console:** ≈ 105 × 70 × 35 case lying on a desk, with a micro-USB cut-out on the left wall and an SMA bulkhead on the right. The buzzer module runs on 3V3, active-low on GPIO13; radio RXEN is on GPIO33. The 3 dBi magnetic-mount antenna and the laptop end of the USB cable are drawn at their layout positions.
- **What is not settled:** sizes marked ⚠️ or 📏 (case insides, button depth, cell holders, standoffs, whip length, mast tube and leg spread) still need measuring. Shapes are representative, not fabrication CAD. No RF link, circuit or battery runtime is simulated. The open points for engineer review are listed in [references/documents-alignment.md](references/documents-alignment.md).

Earlier records are kept for history: [component audit](references/component-model-audit.md), [BOM transcription](references/hardware-bom.md) and the [previous sheet alignment](references/sheet-alignment.md).

## Test locally

Open `index.html` directly in a desktop browser. Three.js is embedded and the data file is a plain `<script>`, so no build step or network connection is needed. Do not use GitHub Pages as the test environment.

If your browser restricts local files, serve this folder with any static server, for example:

```sh
npx http-server -p 8000 -a 127.0.0.1
```

Then open `http://127.0.0.1:8000/index.html#relay`.

Check all three tabs in both views. Hardware: each relay framing preset (Enclosure, Antenna, Full tower), height panning, orbit and zoom, all 18 relay parts and 11 console parts, labels, X-ray and Exploded, the node's button cover and TRAPPED guard. Measured: Dimensions, Connections and Power nets toggles. In Dashboard, send a test alert, acknowledge it and dispatch a response.

## Repeatable browser verification

With the local server running and Playwright available to Node, run:

```sh
MODEL_URL=http://127.0.0.1:8000/index.html node tests/browser-check.cjs
```

The checks use Chromium with WebGL software rendering at desktop and mobile sizes, real mouse and touch input, part selection, X-ray, exploded-wire endpoints, the Measured view and its toggles, incident acknowledgement, dispatch and reset, tab persistence and browser error capture. Set `ARTIFACT_DIR` to a local folder to save screenshots. Playwright is a test dependency only; the viewer stays offline and self-contained.

## Sources

The KALASAG Proposal, §6, gives the system context. Component selection follows the [component sheet](https://docs.google.com/spreadsheets/d/1QLaJ-uK42XSZoBPESpl_FkiHE4a3wLdfT5JuzkQpVLM/edit?gid=0); sizes, positions and pins follow the parts register and the Rev B schematics through `data/kalasag-layout.js`.

## Repository layout

- `index.html`: 3D viewer, the three Hardware builders and the dashboard simulation
- `measured.js`: the Measured view
- `data/kalasag-layout.js`: generated layout data (do not edit by hand; regenerate from the documents)
- `data/kalasag-drawings.js`, `references/drawings/`: exported layout drawing pages (generated; do not edit by hand)
- `references/`: parts register copy, documents alignment record and earlier audits
- `kalasag_distress_node_3d.html`: compatibility redirect for the original URL
- `tests/browser-check.cjs`: local Chromium interaction and rendering checks
