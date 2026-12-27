# Documents alignment (2026-11-28)

> **Change record, read newest last.** Each table says what changed on its date, and later tables replace earlier ones. The first table (2026-11-28) is history: its Rev B pins (buttons GPIO0–2, divider on GPIO4 / GPIO34), the PCF8574, the ADXL345, the 2 A fuse and the old part counts were all replaced later (Rev C pins, ICM-20948, 3 A fuse). For the current parts, pins and sizes, go by `data/kalasag-layout.js`, the parts register copy [parts-register.csv](parts-register.csv) and the README.

Branches: `feat/measured-layout` (2026-11-27), then `feat/s3-free-cam` (2026-11-28, ESP32-S3 Rev C). This record says what changed in the Hardware view, which team document drives each change, and what is still unmeasured. It replaces [sheet-alignment.md](sheet-alignment.md) for current work; that file is kept as history.

## Source documents

All of these live in the team's `documents/` folder, not in this repo.

| Document | What the model takes from it |
| --- | --- |
| `notes/hardware/module_list_with_datasheets.csv` (the parts register; copy in [parts-register.csv](parts-register.csv)) | Part names, quantities, sizes and datasheet links. Shown under each part's description. |
| `notes/hardware/layout-data.json` → `data/kalasag-layout.js` | Case sizes, every part's position and size, pin positions, nets, relay site positions and cable routes. Both views build from this file only. |
| `tools/kalasag-layout/pins-s3.mjs` and `diagrams/*-revC.drawio` | The shared ESP32-S3 N16R8 pin map (radio SPI GPIO10–13, BUSY 14, DIO1 15, NRST 16, RXEN 17, I²C 8 / 9; node buttons and INT1 on GPIO4–7, LEDs on 39–42, battery sense on 1; relay battery sense 1; console buzzer 18; relay and console status on the board's RGB LED, GPIO48, and the microSD slot on GPIO38–40), carried in the nets of the layout data. The three Rev C schematics (Schematic, Pin map, Parts and datasheets; no change notes) are exported to `references/drawings/*-revc-*.svg` and shown under **Devices → Schematic**. Since 2026-11-29 the pages carry only the drawing (pin map = pin table with a short Function column); the checklists, `pins_*.h` and the notes are in `notes/hardware/build-plan.md`. |
| `diagrams/*-layout.drawio` | The drawn layouts the 3D positions must match (same layout run). Exported page by page to `references/drawings/` and shown under **Devices → Layout**. |
| `notes/hardware/simulation-plan.md`, `notes/hardware/simulation/*.cir` | The seven Multisim sub-circuits, their expected results and (once run) the results and images, exported to `data/kalasag-simulation.js` and `references/simulation/` and shown under **Multisim → 1–7**. |
| `notes/hardware/relay-battery-sizing.md` | Relay battery outside the box, fuse at the battery end. |
| Team decisions of 2026-12-14 | ESP32-S3 N16R8 CAM board (Freenove type, 40-pin) on the relay and console, camera not fitted, microSD card as the backup log of received alerts; a plain ESP32-S3 N16R8 board with the same pin order on the node; relay mast a 3.2 m C-stand. |
| Team decisions of 2026-11-27 | ESP32-S3 N16R8 DevKit (40-pin) on all three devices, no PCF8574 on the node; 915–918 MHz band; relay battery in its own case; node with three IFR18650 cells in parallel (1S3P) and an external whip on an SMA bulkhead. |

## What changed

| Device | Change | Driven by |
| --- | --- | --- |
| All | Hardware builders read `data/kalasag-layout.js`; no hand-placed sizes or positions remain. Each part shows its register row and datasheet links. | Layout data, parts register |
| All | Radio text says 915–918 MHz; SX1262 drawn on its carrier board at the listing size (module not chosen; candidate Ebyte E22-900M22S). | Decisions, register |
| Node | Case 158 × 90 × 60 landscape (was ≈ 120 × 144 portrait): front cover, rear tray and wall plate resized. | Layout data (box) |
| Node | Buttons in a column on the right of the lid, LEDs D1 / D2 beside them; hinged clear cover and TRAPPED guard follow the column. | Layout data |
| Node | Three IFR18650 cells side by side under the perfboard (1S3P); perfboard on four ≈ 21 mm standoffs; TP5000, BMS and PTC fuse F1 on the floor. | Layout data, decisions |
| Node | Added PCF8574 (U5), power switch SW4 and DC jack J1; the old bottom cable gland is gone. | Register, Rev B |
| Node | Internal helical antenna replaced by an SMA bulkhead J2 on the top wall and an external ≈ 100–110 mm 915 MHz whip. | Decisions, layout data |
| Node | Wiring follows the Rev B pin map: buttons GPIO0–2, ADXL345 INT1 GPIO3, VBAT/2 GPIO4, SPI MISO 5 / SCK 6 / NSS 7 / MOSI 21, I²C SDA 8 / SCL 9, BUSY 10, DIO1 20; PCF8574 P0–P3 LEDs, P4 NRST, P5 RXEN; TXEN tied to DIO2. | Rev B pin map (nets) |
| Relay | Battery taken out of the box: 12 V 7 Ah in its own case at the tripod foot, 12 V lead with inline 2 A fuse F1 at the battery end, entering through gland J1 on the bottom wall. | Decisions, battery sizing note, layout data |
| Relay | Box 158 × 90 × 60 at ≈ 1.2 m on the mast, SMA up, gland down; electronics, S1 and J2 at their layout positions. Tower drawn at true scale (3.2 m C-stand, antenna tip ≈ 4.1 m). | Layout data (site) |
| Relay | Specs: TX ≤ 15 dBm (≈ 200 mW EIRP with 8 dBi); battery divider R1 100k / R2 20k on GPIO34; coax route ≈ 2.1 m of the 3 m cable. | Rev B, register |
| Console | Case ≈ 105 × 70 × 35 lying on a desk; micro-USB cut-out on the left wall, SMA bulkhead J2 on the right; parts per the layout data. | Layout data |
| Console | Buzzer module on 3V3, active-low on GPIO13 (was a 5 V buzzer); RXEN on GPIO33. | Rev B |
| Tests | `tests/browser-check.cjs` updated for the new part counts (relay 18, console 11), the true-scale relay framing and the Measured view; the cell count stays 3. | — |

### ESP32-S3 and the website camera (2026-11-28, `feat/s3-free-cam`)

| Device | Change | Driven by |
| --- | --- | --- |
| All | U1 is an ESP32-S3 N16R8 DevKit, 40 pins (2 × 20), built by one `s3Module()` from the data box: WROOM-1 module and PCB antenna at one end, two USB-C ports at the USB end, BOOT / RST, RGB LED, pin headers to the perfboard. Stand-in size ≈ 64 × 26 from the ESP32-S3-DevKitC-1 v1.1. | Decisions, pin map, layout data |
| Node | U1 stands upright (pins on the left and right, USB toward the bottom wall). PCF8574 (U5) removed: LEDs on GPIO39–42, radio NRST GPIO16 and RXEN GPIO17 straight from U1. Wiring follows the Rev C nets: buttons GPIO4–6, INT1 GPIO7, VBAT/2 GPIO1, SPI NSS 10 / MOSI 11 / SCK 12 / MISO 13, BUSY 14, DIO1 15, I²C 8 / 9. | Rev C pin map (nets) |
| Relay | U1 flat, USB to the left. Radio GPIO10–17, RTC I²C GPIO8 / 9, battery divider on GPIO1, status on the board's RGB LED (GPIO38), 5 V from the LM2596 on the 5V pin. | Rev C pin map |
| Console | U1 flat, USB to the left wall cut-out (USB-C on the stand-in). Buzzer active-low on GPIO18; radio GPIO10–17; RTC GPIO8 / 9; status LED GPIO38. | Rev C pin map |
| All | Exploded view: height layers, each with its own step toward the lid; parts packed side by side in rows inside a layer; wall parts out through their wall; outside parts follow their wall part; the lid moves clear to the right; about twice the earlier separation. The Measured view uses the same offsets (`explodeOffsets()`). The relay coax follows J2 when it moves. | Plan B5 |
| All | Free cam by default with viewpoint buttons worked out from each device's bounds (node Front / Top / Inside / Left / Back, relay Box / Inside the box / Antenna / Battery case / Whole tower, console Desk / Top / Inside / Antenna); Orbit toggle in the control bar; auto-rotate and the mast-height slider only in Orbit. | Plan B4 |
| All | Wires inside the cases are routed like a laced harness instead of straight diagonals: up from each pin, straight runs with rounded bends. `routeHarness()` places them shortest first, each at the lowest height and shape that keeps it clear of the others (≥ 0.2 mm) and off other wires' pins, so no two wires overlap, assembled or exploded; wires between parts under the node's board stay under it. Same router in the Measured view. Outside cables keep their curves. | Review feedback |
| Layout data | U2 (radio carrier) pins: the bottom pin row now stops short of the side column; DIO1 and GND (node) and NRST and RXEN (relay, console) were drawn 0.26 mm apart at the corner. `devices.mjs`, `layout.mjs` re-run (all checks pass). | Found by the wire router |
| All | Grouped navigation with hash routes (`nav.js`): Devices (3D model · Measured · Schematic · Layout), Real-world simulation, Multisim (1–7), Interfaces (Survivor UI · Dashboard). The in-stage Drawings button is gone; Schematic, Layout and Multisim open as pages. The Dashboard section is unchanged. | plan-drawings-nav-simulation, Part 2 |
| All | Real-world simulation (`deployment.js`): three houses with node spots, relay spots P1 / P2 / H / E with an Auto rule, console and laptop at the barangay hall, an illustrative link budget, a scripted run, Data flow and the Survivor UI. Device models are copies of the assembled 3D models. | plan-drawings-nav-simulation, Part 3 |
| Tests | `tests/browser-check.cjs`: 26 node parts (no PCF8574), relay 18, console 11; free cam default, viewpoints, Orbit toggle, no overlapping labels at full separation, wires attached, the routes and pages, the real-world simulation and the Survivor UI (updated 2026-11-29, not run: Playwright not installed). | — |

### CAM board and plain values (2026-12-14, `feat/cam-board-plain-values`)

| Device | Change | Driven by |
| --- | --- | --- |
| All | U1 is an ESP32-S3 N16R8 board, 40 pins in two rows of 20 in the Freenove-type CAM board's order, 67 × 29 (was the DevKitC-1 v1.1 stand-in, ≈ 64 × 26). On-board RGB LED on GPIO48. | Team decision |
| Relay, console | The CAM board: an empty camera socket on top, a microSD slot under the board. The card keeps the backup log of received alerts (1-bit SD_MMC on GPIO38–40). Status LED moved from GPIO38 to GPIO48. The current-flow model adds the card's standby current as a named gap. | Team decision, pin map |
| Relay | DC jack J3 comes from the layout data; the page no longer adds it by hand. | Layout data |
| All | No size-source or "assumed" marks on the page: values are shown as they are. The current-flow marks are ✅ datasheet · 🧮 calculated · 📋 power budget. | Team decision |

## For engineer review (not changed here)

- The ICM-20948 (U3, in place of the ADXL345 since 2026-11-29) senses the wall through the perfboard and ≈ 21 mm standoffs; the radio module sits above the cells.
- Parallel cells: matching and whether each cell needs its own fuse.
- Supply capacitors are drawn in zones away from U2 in all three layouts.
- Drive sheets and `10-module-alternatives-plan.md` still say one node cell.
