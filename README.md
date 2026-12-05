# KALASAG Node System – Interactive Model

A self-contained interactive model of the KALASAG LoRa distress system: the survivor distress node, the mobile relay tower and the console with its USB LoRa transceiver, plus a simulated incident dashboard.

**Survivor node → Mobile relay tower → Console transceiver → Offline console**

**Navigation.** The top row picks a section; the second row depends on it. Every place has its own address, so Back / Forward work and links can be shared (old `#distress`, `#relay` and `#console` links still open that device):

| Section | Second row | Address |
| --- | --- | --- |
| **Devices** | Distress Node · Relay Tower · Console, then 3D model · True scale · Schematic · Layout (the device stays picked across the four views) | `#/devices/relay/schematic/2` |
| **Real-world simulation** | Placement scene · Simulation control (opens first) · Data flow | `#/simulation/control` |
| **Multisim** | the seven sub-circuits, 1–7 | `#/multisim/3` |
| **Interfaces** | Survivor UI · Dashboard | `#/interfaces/dashboard` |

Each device has two 3D views:

- **Hardware**: the assembled device with selectable parts, X-ray, exploded view, wires that follow the parts (routed like a laced harness: up from each pin, straight runs along the board with rounded bends; no two wires overlap, with at least 0.2 mm between them, assembled or exploded), and (for the node) a part-size editor with OBJ/STL import.
- **True scale** (route `measured`): the same device at true scale as plain blocks, with dimension lines, the size source of every part (✅ datasheet, ⚠️ shop listing, 📏 still to be measured) and every net drawn. Each part's label lists its wires (for example `GPIO17 → U2 RXEN`); click one to follow that wire.

**Camera.** Free cam is the main movement and is on after every load, tab or view switch (the real-world simulation opens in Orbit instead, which suits a first look at the whole site): drag to look, W A S D or the arrow keys to move, Q / E down / up, Shift faster, right-drag or two fingers to slide, the wheel or a pinch to move forward. **Viewpoint** buttons glide the camera to set views worked out from each device's own size, so they suit each device (and the Measured view's own blocks):

- Node: Front, Top, Inside, Left, Back (the wall fades when the camera is behind it)
- Relay: Box, Inside the box, Antenna, Battery case, Whole tower
- Console: Desk, Top, Inside, Antenna

Inside switches a closed case to X-ray. The **Orbit** toggle in the control bar switches to the orbit camera, which turns around the current viewpoint; auto-rotate and the relay's mast-height slider show only in Orbit mode.

**Real-world simulation** (`deployment.js`; maps in `site-map-175.js` and `site-map.js`, shared parts in `map-kit.js`). Two maps at true size; **Map** at the top of the side panel switches between them (the page reloads on the same address; the choice is remembered; `?map=brgy175` or `?map=illustrative` in the link picks one). The nodes, relays and console are copies of the assembled 3D models at true size, with a person for scale: an average Filipino woman (4 ft 11 in, 1.51 m) beside the survivor's node and an average Filipino man (5 ft 4 in, 1.63 m) beside each tower, the medians of the DOST-FNRI 2018–2019 Expanded National Nutrition Survey (**Enlarge devices** draws nodes 3× and the console 2×). Node spots in the houses: an inner concrete wall by the exit (recommended), a column, or the back wall; in the NHA block, the stairwell landing of the floor you pick. The site opens in Orbit at the whole map: drag moves across the ground, right-drag turns and tilts (never below the ground), the wheel zooms to the pointer.

**Barangay 175 map** (the default). The whole barangay in Camarin, North Caloocan, and 150 m round it, about 2.6 × 2.4 km, with its ground heights; **not a survey**. Metres from the Camia × Doña Aurora junction (14.765748 N, 121.044896 E), the barangay hall's corner.

| What | Source and date | How sure |
| --- | --- | --- |
| Boundary (red dashes), roads, creeks, courts, place names | OpenStreetMap, read on 30 November 2026 (boundary: relation 11322822) | **Mapped.** Road and creek widths are estimates by class |
| 11,331 building outlines | Overture Maps 2026-11-18.0: 1,580 from OpenStreetMap, 5,198 from Google Open Buildings, 4,553 from Microsoft ML Buildings | **Mapped**, the last two by machine. Each is drawn as a turned rectangle of the same area. Moved to fit the streets: Microsoft's 4 m east, Google's 1 m east and 2 m north; OpenStreetMap's stay |
| The 34 blocks of NHA Camarin Residences 3, their roof colours and stair heads, and the teal-roofed hall | Esri World Imagery (Vantor, WorldView-2, 0.5 m pixels, 25 April 2025) | **Traced by hand**, moved 1.7 m east and 2 m north to fit the OpenStreetMap streets; they replace 13 blocks traced from a Google view and 32 outlines. Good to about 8 m in place and 1 m in shape |
| 6,948 more houses | Google Open Buildings 2.5D Temporal, 30 June 2023 (about 4 m of detail), moved 1 m east and 2 m south to fit the streets | **Detected**: where its building presence is over 0.34 and no outline stands; a rectangle turned with the street |
| Storeys | 14 buildings from the outlines' own data; 16,591 from the height in the same Google data (good to about 1.5 m) | **Measured from above** for those; the rest **estimated** by use and size. The NHA blocks' five storeys ⚠️ (Google's 2023 heights fit five in the two northern rows, 12–15 m, and read 9–12 m in the southern one) and the hall's two are **assumed** until the team confirms |
| Wall and roof materials | – | **Estimated** by use and size (seeded: every build gives the same map) |
| 1,228 houses on lots left along the streets, most of them under trees | – | **Estimated**, for the look only. None on a street, court, school, park, steep slope or the NHA's open lot, or within 8 m of a creek |
| Ground heights, 32 m below to 21 m above the hall's corner (≈ 64 m above sea level) | Copernicus GLO-30, 30 m cells (radar of about 2010–2015) | **Estimated** from a surface model (roofs and trees are in it), smoothed. At 16 spots it was within about 2 m (RMS) of SRTM, which is no ground truth either. Tinted by height (dark green low, tan high) |
| Creek beds (9 km open) | The lines from OpenStreetMap, the ground from GLO-30 | **Estimated.** Where GLO-30 climbed along a creek (61 m in all, up to 7.5 m at a time) the ground within 40 m is lowered, never raised, until the water runs downhill: 18.5 ha by 1 m or more, at most 8.5 m. The beds are then cut, 1.5 m deep at a creek's head to 3 m after 3 km. Eight culverts are not cut and not drawn as open water |
| 34,365 trees | Meta / WRI global canopy height map v1 (1 m, imagery mostly from 2018–2020): the canopy of 3 m or more | **Measured from above**: heights good to about 3 m, one crown after another from the highest. Crown width and base are **estimated**; a crown over a roof starts above it. Far off a tree is an eight-sided crown; near ones are rounder, with trunks |
| Still missing | – | In the rows south of Taiwan Avenue 57 % of the lots' ground is built on this map (58 % with the estimated houses) against 73 % in Google's 2023 data; in the whole barangay 36 % (38 %) against 45 %. Building losses there are a little too low |

Houses and streets stand on the ground before the beds are cut: a house at a bank gets a foundation down to the bed, and a street over a bed is drawn as a bridge (its thickness and the 0.3 m of water are estimates). Trees, the radio and the heatmap use the cut ground.

**Estimated houses** (View tab): *Off*; *Show (look only)*, the default; *Show and count in the radio*. The outlines and the detected houses always count. Counting the estimated ones changes none of the links below and leaves 28 fewer of the 11,882 homes at 10 dB or more.

Six nodes on real buildings (proposals, no owner has been asked): **N** in NHA Camarin Residences 3, three settings near it (**A** dense rows at Doña Ana, **B** the subdivision on Norway Street, **C** a shophouse on Givenchy Street) and two outliers at the far edges (**O1** north-west, 3rd Street; **O2** south, Villa Ceseni). Relay spots: **P1** an NHA block roof, **M** a roof on Nissan Street midway to the hall, **H** a school roof on Paraiso Street, **R** the hall roof, **E** the open lot in the NHA (ground, emergency); Network uses P1, M, H and R, and the Auto order is P1 → M → R → E. With the defaults:

| Link | Margin | Then |
| --- | --- | --- |
| N, A, B, C → P1 | +47.5, +39.5, +20.7, +39.2 dB | P1 → R → console |
| O1 → H | +6.9 dB, under the 10 dB fading margin | H → P1 → R → console |
| O2 → P1 | −3.8 dB (and −10 dB back) | P1 → R → console |
| H → P1, P1 → R, R → console | +67.4, +62.9, +67.4 dB | M stands too (+72.3 dB onward) but is on no route |

In 40 runs (seeds 1–40) N, A, B and C reached green every time and O1 in 39. O2 is the weakest on purpose: after its retries the alert reached the console in 27 runs, but an answer reached the node in only 4. O1's house stands 14.5 m from the Bagong Silang River, where the ground was lowered by 2.4 m; before that its margin was 11 dB. Whether the ground itself blocks O2 is too close to call: on this map it rises 1.3 m above the line to P1, with SRTM's heights the line clears it by 0.3 m.

**To confirm with the NHA or the barangay** (these beat any satellite source):

- the number of each block, and which one is the pilot (drawn: the southern row's second pair, floor 3);
- the storeys of each row (the architect's page says 10 buildings of five storeys, 90 units each; a news article says 120 units; the 2025 image shows 34 blocks);
- which side the stairwells are on (the image shows a flat stair head with water tanks at two opposite corners of every block) and whether a mast may stand on one: the roofs themselves are pitched sheet roofs (spot P1);
- the open lot between the rows (spot E): the 2025 image shows a building site there, with foundations at its north-west corner;
- whether the nine long blocks east of it (OpenStreetMap: apartments) are NHA housing too;
- the NHA's site development plan, if the team can get it.

Map data © OpenStreetMap contributors and Overture Maps Foundation; `data/brgy175-map.js` is a database derived from them, under the Open Database License (ODbL). Trees: Meta and World Resources Institute, High Resolution Canopy Height Maps (CC BY 4.0). Ground: contains modified Copernicus data (© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved). NHA blocks: traced from Esri World Imagery; imagery © Esri and Vantor. Detected houses and building heights: Google Open Buildings 2.5D Temporal (CC BY 4.0).

To rebuild: `python tools/brgy175/build_map.py fetch RAW_DIR`, then `… build RAW_DIR data/brgy175-map.js` (needs `duckdb` and `numpy`; the raw downloads stay out of the repo, and Google's part alone reads 39 MB). Run from start to finish on 30 November 2026: 3 minutes to fetch, 80 seconds to build, and the same map file byte for byte. OpenStreetMap changes every day, and Overture keeps a release online only for about two months: set `OVERTURE` in the script to a newer one then.

**Better ground.** `… build RAW_DIR OUT --dtm GROUND.asc --dtm-name "LiPAD LiDAR DTM, 2014"` uses a bare-earth height file (Esri ASCII grid, UTM zone 51N or degrees, 1 to 10 m cells) where it has heights; a file for a part of the map is enough. The format, and how it is joined to GLO-30, are at the top of the script. [LiPAD](https://lipad.dream.upd.edu.ph/) (UP) gives its LiDAR ground free for academic use: fill in its two forms, then send by e-mail a formal letter of request and the area as a zipped shapefile, which is ready in `tools/brgy175/area/brgy175-area.zip` (the barangay's boundary, 2.64 km², WGS 84). Whether its LiDAR covers Camarin is not confirmed. The team has to ask: no file has been received, and `--dtm` is tested with made-up files only.

**Heatmap** (its own tab, in Placement scene and Simulation control; both maps). The signal round the antennas, from the same link budget and the same walls, roofs, trees and hills as the links: **an estimate without fading, not a measurement.** Show: *Off*, *Painted* (on the ground, houses and trees), *Raised* (a see-through surface, as high as the signal stands above the receiver's limit; a slider sets the scale) or *Both*. Signal from all towers, all nodes, everything, or one tower, node or the console (or click its marker); with several, the strongest at each spot. Value: signal (dBm) or margin (dB, the weaker of the two directions). Receiver height 1–20 m (1.7 m for a survivor's node, 4 m for a mast). White lines: solid at +10 dB, dashed at 0 dB. The readout under the pointer is traced exactly. *Homes covered* counts each home on its ground floor; with the defaults 8,735 of 11,882 (74 %) have 10 dB or more, 2,471 (21 %) 0–10 dB and 676 (6 %) less than 0 dB. The traces run in web workers on an 80, then 40, then 20 m grid (about 4 s for the four towers); the wall, slab, power and spreading-factor sliders recolour it at once. Opened as a file there are no workers: the page traces in slices, every 40 m, with a sample of the homes. The picture covers the barangay and 150 m round it.

**Smooth movement.** While the view moves and frames take longer than about 35 ms, fewer pixels are drawn (down to 60 % each way); it is sharp again as soon as the view stands still. The ground is drawn after what stands on it, so hidden ground costs nothing.

**Illustrative map.** Drawn at true size, about 800 × 950 m: a plan typical of North Caloocan neighbourhoods, **not a survey of Barangay 175** (no building on it stands for a real one). Four settings with one survivor node each: **A** a dense area (tight one- and two-storey houses with concrete hollow-block ground storeys, light upper storeys, coloured tin roofs, alleys about 1 m wide and a drainage canal), **B** a subdivision (gridded streets, two-storey concrete houses behind perimeter walls with gates, street trees), **C** the main road (shophouses with sari-sari awnings, power poles and lines, jeepneys) and **D** NHA blocks (three five-storey blocks; D is on the stairwell landing of the floor you pick, Floor 1–5). Around them: the school, chapel, covered court, a midway building, an open lot, and the barangay hall with the health centre about 620 m from the houses (assumed). A seeded generator places about 4,500 buildings, trees and perimeter walls the same way on every load, each kind drawn as one InstancedMesh; true-size devices far from the camera draw only their markers.

**Relay towers** (the illustrative map's spots). Spots on high ground: **P1** an NHA block roof (15 m), **P2** a four-storey building by the main road (12 m), **H** the school roof (10 m), **M** the midway building roof between the houses and the hall (12 m), and **E** the open lot on the ground (emergency, temporary); the tripod's mast stands on the roof. The V1.0 prototype has one relay tower: **As built: 1 tower** uses it at the first reachable spot in the Auto order P1 → P2 → H → E (or a hand-picked one). A real deployment would have more, and **Network** puts towers on P1, P2 and M (tick any spots). The reachability toggles still block a spot (rubble, no tower). Routing is worked out at install and whenever the towers, spots or radio change: each node uses the tower it reaches with the best margin; each tower forwards along the route whose weakest link is strongest (fewer hops on a tie), never over a link below 0 dB. Every tower could reach the console directly here, but through M the weakest hop is stronger, so the default routes are P1 → M → console and P2 → M → console. The link lines show every hop in use.

**Radio model.** Each link is coloured and labelled by its margin from an illustrative budget: 915 MHz free-space loss up to the two-ray breakpoint 4·hT·hR/λ (from the antenna heights), n = 3.5 beyond it; plus what the straight line between the two antennas crosses on the same building list that draws the map: for the buildings at each end, 12 dB per concrete wall or partition (**Wall loss**), 5 dB per light wall, 15 dB per slab (**Slab loss**) and 3 dB per tin roof (illustrative); each building in between counts the same way through its walls, or the path goes over the roofs by knife-edge diffraction (ITU-R P.526 J(v), three edges by Deygout's method), whichever loses less; on a map with ground heights a hilltop that stands above the line between the ground at the two ends is a knife edge too, and a line that runs into the ground cannot count as passing through; there the path may also go over the treetops instead of through the canopy, and crowns that overlap count once; tree canopy by Weissberger's model (0.45·f^0.284·d dB up to 14 m of canopy, ≈ 0.44 dB/m at 915 MHz, then 1.33·f^0.284·d^0.588); cable loss at each end (estimates); against the SX1262 sensitivity for the spreading factor (−129.5 dBm at SF9 BW125); green needs the 10 dB fading margin. TX: node and console 21 dBm (S3-05 radio sheet, assumed), relay 15 dBm (≈ 200 mW EIRP with its 8 dBi antenna); antennas 3 / 8 / 3 dBi from the parts register. The maps are not tuned to make links pass. With the defaults on the illustrative map, for example, the ground spot E reaches the console at about −3 dB while the rooftops reach it at +15 to +35 dB, and D on Floor 1 has about 16 dB less margin to P1 than on Floor 5 (one slab and one wall more). Clicking a link, node or relay shows every term, in both directions. **Radio what-if** sliders change the wall and slab loss, the slope beyond the breakpoint, the node and console TX power, the relay mast height (1.15–3.2 m), the fading σ, the spreading factor (with the sensitivity and time on air) and debris loss at the nodes, with a seed field and **Nominal** / **Worst case** (one tower at E, 20 dB debris, σ 6 dB) presets.

**Labels** in the simulation (Show → Labels) point at what they name by default, with a leader line to a dot on the object, as the device viewer's side labels do: nodes first, then relays, the hall, places and link margins, each taking a free spot near its object or shrinking to a short tag. **Over it** puts them on the objects; **Off** hides them. The choice is remembered in the browser.

**Simulation control** runs the scenario in simulated time (Play, Pause, Step, Reset, 0.5–2×; Space plays or pauses; Step's tooltip and the status line name the next event): earthquake at the chosen intensity → the nodes' ICM-20948 wake them → a survivor holds TRAPPED / NEED HELP / SAFE 3 s (blinking red) → node → relay → ACK (blinking blue) → relay → relay (in the Network) → console → laptop → console ACK back along the route (steady blue) → the operator dispatches a team and the help message goes back along the route (green). Every frame, ACKs and the help message included, passes or fails on its own direction's margin plus a seeded normal fading draw, so the same seed gives the same run. Each hop is its own exchange: a lost frame or a lost ACK is retried; each relay and the console drop duplicates by sequence number, and each relay stores and forwards an alert (it retries the next hop in rounds). Each node has its own alert, so several can be in flight at once. A story strip over the scene shows the steps for the alert in focus (with a Relay → relay step when its route has one); **Follow the alert** moves the camera with it, tower by tower. **Present** goes full screen with larger text; **Reset demo** puts every setting back. Timing is not to scale (pulses slowed down, waits shortened; the real time on air is shown). The intensity → PGA values and the wake threshold are illustrative and labelled so.

**Proposed alert rules** (shown in the simulation only, pending the S3-14 firmware and the team's agreement): a press after shaking the node felt is *Confirmed*; a press with no shaking is *Unverified* and the operator checks it first; a node that woke on shaking with no press for 30 s sends *AUTO* (choose "Survivor: cannot press" to see only AUTO); *SAFE* is logged and no team is sent. The operator takes confirmed TRAPPED, then confirmed NEED HELP, then AUTO, then unverified alerts.

**Data flow** shows the alert in focus (chips pick another): each hop's state (… pending, → sent, ✓ ACK, ✕ lost), its rule, the packet fields from an emulated node (sequence, type, spatial ID, relay, hop and route, an illustrative CRC-16, time on air), what the first relay heard, and the event log, updated in place. The laptop screen in the scene lists this run's alerts, most urgent first; clicking it explains that the Dashboard page is a separate demo with its own test data. **Survivor UI** is the node's front panel: the three buttons in a column as on the lid, each with "Press and hold 3 s" and a countdown, a flip guard over TRAPPED, a large status card read out to screen readers, and a "released too early" message for a short press; it sends from that node and shares the run with the simulation. The Dashboard itself is unchanged.

**Exploded view.** Parts move apart in height layers (floor, under the board, board, modules), each layer toward the lid by its own step, about twice the earlier separation. Inside a layer the parts are packed side by side in rows with gaps, from their bounding boxes, so none hides another. Wall parts move out through their wall, outside parts (antennas, adapter, laptop cable) follow the wall part they plug into, and the lid moves well clear to the right. Wires stay attached. The Measured view uses the same packing.

**Schematic** and **Layout** open the device's drawings as pages: Schematic has Schematic, Pin map, Parts and datasheets; Layout has top view, side sections, device in use and size table. **Multisim** shows the seven sub-circuits (what each checks, the expected numbers, the result and its circuit and graph images; "Not run yet" until they are run). Zoom and pan the drawings. The pages carry only the drawing: the build checklists, the firmware pin header and the design and layout notes are in `documents/notes/hardware/build-plan.md` (documents repo).

**Labels** (in the control bar) can show on hover (default), on the parts, at the sides with leader lines, or not at all. Parts of the same kind, such as the four standoffs, share one label. On a crowded phone screen, labels that have no room show as their number badge (the part list gives the names; pointing at one shows its name).

Both views read the same data file, `data/kalasag-layout.js`, generated from the team's parts register and layout data (`documents/notes/hardware/layout-data.json`, layout run of 2026-11-27); a copy of the register is in [references/parts-register.csv](references/parts-register.csv). Selecting a part shows its register row and datasheet links.

To refresh the generated files, in the team's documents folder:

- `node documents/tools/kalasag-layout/export-3d.mjs` writes `data/kalasag-layout.js`, `references/parts-register.csv` and the simulation pack (`data/kalasag-simulation.js`, `references/simulation/`: the netlists, and any result images saved in `documents/notes/hardware/simulation/results/` as `NN-name-circuit.png` / `NN-name-graph.png`).
- `node documents/tools/kalasag-layout/serve.mjs`, then open `http://127.0.0.1:8765/export`, renders every page of the three `*-layout.drawio` files and the three `*-revC.drawio` schematics to `references/drawings/*.svg` and `data/kalasag-drawings.js` (it needs internet for the draw.io viewer).

## Design notes

- **Radio band:** 915–918 MHz on all three devices. The SX1262 module is not chosen yet (proposed DX-SMART DX-LR30-900M22S, backup Ebyte E22-900M22S, as in the parts register); its carrier board is drawn at the listing size.
- **Survivor node:** 158 × 90 × 60 IP65 case on a wall, landscape. The three buttons sit in a column on the right of the lid with the status and battery LEDs beside them, under a hinged clear cover; TRAPPED has its own flip guard. Three IFR18650 cells (1S3P, 3.2 V, 4.5 Ah) lie side by side under the perfboard, which stands on ≈ 21 mm standoffs; the TP5000 charger, BMS and PTC fuse are on the floor. Power switch SW4 and DC jack J1 are included; there is no I/O expander. The antenna is an external ≈ 100–110 mm 915 MHz whip on an SMA bulkhead (J2) in the top wall.
- **Board (all three devices):** an ESP32-S3 N16R8 DevKit, 40 pins in two rows of 20. The exact board is not bought yet, so its size (≈ 64 × 26) and pin order are a stand-in from Espressif's ESP32-S3-DevKitC-1 v1.1 (⚠️): WROOM-1 module and PCB antenna at one end, two USB-C ports at the other. On the node it stands upright with the USB end toward the bottom wall; on the relay and console it lies flat with the USB end to the left.
- **Node wiring:** every wire follows the pin map (the nets in the layout data): buttons GPIO4 / 5 / 6, ICM-20948 INT GPIO7, battery sense GPIO1, radio SPI NSS 10 / MOSI 11 / SCK 12 / MISO 13, BUSY 14, DIO1 15, NRST 16, RXEN 17, I²C SDA 8 / SCL 9; the LEDs are sunk straight by GPIO39–41 (RGB) and GPIO42 (low battery).
- **Relay tower:** drawn at true scale (7 model units per metre). A 3.2 m C-stand with the 8 dBi antenna on top (tip ≈ 4.1 m). The 158 × 90 × 60 IP66 box sits at ≈ 1.2 m on the mast with the SMA up and the cable gland down. The 12 V 7 Ah battery is in its own case at the tripod foot; the 12 V lead carries an inline 2 A fuse F1 at the battery end and enters the box through gland J1. TX ≤ 15 dBm (≈ 200 mW EIRP with the 8 dBi antenna); battery sense divider R1 100k / R2 20k on GPIO1; radio pins as on the node (GPIO10–17), RTC on I²C GPIO8 / 9, status on the board's RGB LED (GPIO38).
- **Console:** ≈ 105 × 70 × 35 case lying on a desk, with a USB cut-out on the left wall and an SMA bulkhead on the right. The buzzer module runs on 3V3, active-low on GPIO18; radio pins GPIO10–17, RTC on GPIO8 / 9, status LED GPIO38. The 3 dBi magnetic-mount antenna and the laptop end of the USB cable are drawn at their layout positions.
- **What is not settled:** sizes marked ⚠️ or 📏 (case insides, button depth, cell holders, standoffs, whip length, mast tube and leg spread) still need measuring. Shapes are representative, not fabrication CAD. The RF links and the heatmap use the illustrative budget above on maps that are not surveys; they are not a radio survey; no battery runtime is simulated. The analog and power sub-circuits have Multisim netlists that are not run yet: their pages lead with the hand-calculated expected values and say "not simulated yet". The drawing pages say "draft, not engineer-reviewed". The open points for engineer review are listed in [references/documents-alignment.md](references/documents-alignment.md).

Earlier records are kept for history: [component audit](references/component-model-audit.md), [BOM transcription](references/hardware-bom.md) and the [previous sheet alignment](references/sheet-alignment.md).

## Test locally

Open `index.html` directly in a desktop browser. Three.js is embedded and the data file is a plain `<script>`, so no build step or network connection is needed. Do not use GitHub Pages as the test environment.

If your browser restricts local files, serve this folder with any static server, for example:

```sh
npx http-server -p 8000 -a 127.0.0.1
```

Then open `http://127.0.0.1:8000/index.html#/devices/relay/3d`.

Check all three tabs in both views, at desktop and phone widths. Free cam is on after load and after every tab or view switch; each viewpoint lands on the device; the Orbit toggle shows auto-rotate (and the relay's mast-height slider) and hides them again. Hardware: 26 node parts, 18 relay parts and 11 console parts, labels, X-ray and Exploded (no labels overlapping in On parts or Side mode, wires attached), the node's button cover and TRAPPED guard. Measured: Dimensions, Connections and Power nets toggles. Schematic and Layout pages for each device, the seven Multisim pages, Back / Forward. Real-world simulation (opens in Orbit): spot pickers, the Auto relay rule (and the fall-back to Auto when a hand-picked spot is unchecked), a full run to green (House B confirmed, Houses A and C AUTO, answered in that order), SAFE (logged, no team), intensity IV (an unverified press, checked first), "cannot press" (AUTO only), the Worst case preset, the NHA block scene (Floor 1 weaker than the upper floors), Reset demo and Present, the Heatmap tab (Painted, Raised, Both, its readout and Homes covered) and the Estimated houses switch on Barangay 175, the simulation at phone width and in the light theme, spot E with House C at its inner-wall spot (−4 dB: lost packets, retries, no link), spot E with House C at its column spot (+7 dB up, +1 dB back: a lost ACK, a retry, a duplicate dropped, then green), the same run twice with the same seed, Data flow (the log keeps its scroll), and the Survivor UI: a short press ("released too early"), a 3 s hold while another house's alert is in flight (both finish), and the TRAPPED guard. In Interfaces → Dashboard, send a test alert, acknowledge it and dispatch a response. The browser console should stay free of errors.

## Repeatable browser verification

With the local server running and Playwright available to Node, run:

```sh
MODEL_URL=http://127.0.0.1:8000/index.html node tests/browser-check.cjs
```

The checks use Chromium with WebGL software rendering at desktop and mobile sizes: free cam by default, every viewpoint framing its device, the Orbit toggle, real mouse and touch input, part selection, X-ray, exploded layout (no overlapping labels, wire endpoints attached), the routes and Back / Forward, the Schematic, Layout and Multisim pages, the real-world simulation (Auto relay rule, a full run with the proposed alert rules, SAFE, an unverified press, the Worst case preset, a lost packet and retry, the same run from the same seed, Data flow, Survivor UI, the NHA block scene, Reset demo, the Barangay 175 map with its heatmap and houses switch), the Measured view and its toggles, incident acknowledgement, dispatch and reset, and browser error capture. Set `ARTIFACT_DIR` to a local folder to save screenshots. Playwright is a test dependency only; the viewer stays offline and self-contained.

## Sources

The KALASAG Proposal, §6, gives the system context. Component selection follows the [component sheet](https://docs.google.com/spreadsheets/d/1QLaJ-uK42XSZoBPESpl_FkiHE4a3wLdfT5JuzkQpVLM/edit?gid=0); sizes, positions and pins follow the parts register and the schematics through `data/kalasag-layout.js`.

## Repository layout

- `index.html`: 3D viewer, the three Hardware builders and the dashboard simulation
- `measured.js`: the Measured view and the drawing pages (Schematic, Layout, Multisim)
- `nav.js`: grouped navigation and the router (hash routes)
- `deployment.js`: the real-world simulation, its Data flow page and the Survivor UI
- `radio.js`, `heat.js`, `heat-worker.js`: the link budget (used by the links and the heatmap), the heatmap, and its tracing in web workers
- `map-kit.js`, `site-map-175.js`, `site-map.js`: the simulation's maps (shared parts, Barangay 175, illustrative); `data/brgy175-map.js` is made by `tools/brgy175/build_map.py`, which also writes `tools/brgy175/area/brgy175-area.zip` (the area file for LiPAD)
- `data/kalasag-layout.js`: generated layout data (do not edit by hand; regenerate from the documents)
- `data/kalasag-drawings.js`, `references/drawings/`: exported schematic and layout drawing pages (generated; do not edit by hand)
- `data/kalasag-simulation.js`, `references/simulation/`: the Multisim sub-circuits, their netlists and result images (generated; do not edit by hand)
- `references/`: parts register copy, documents alignment record and earlier audits
- `kalasag_distress_node_3d.html`: compatibility redirect for the original URL
- `tests/browser-check.cjs`: local Chromium interaction and rendering checks
