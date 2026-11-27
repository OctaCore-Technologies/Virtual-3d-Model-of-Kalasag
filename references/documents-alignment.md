# Documents alignment (2026-11-27)

Branch: `feat/measured-layout`. This record says what changed in the Hardware view, which team document drives each change, and what is still unmeasured. It replaces [sheet-alignment.md](sheet-alignment.md) for current work; that file is kept as history.

## Source documents

All of these live in the team's `documents/` folder, not in this repo.

| Document | What the model takes from it |
| --- | --- |
| `notes/hardware/module_list_with_datasheets.csv` (the parts register; copy in [parts-register.csv](parts-register.csv)) | Part names, quantities, sizes, size source (✅ / ⚠️ / 📏) and datasheet links. Shown under each part's description. |
| `notes/hardware/layout-data.json` → `data/kalasag-layout.js` | Case sizes, every part's position and size, pin positions, nets, relay site positions and cable routes. Both views build from this file only. |
| `diagrams/kalasag-survivor-node-revB.drawio` (*Pin map and notes* page) | Node GPIO and PCF8574 assignments, carried in the nets of the layout data. |
| `diagrams/kalasag-relay-tower-revB.drawio`, `diagrams/kalasag-console-transceiver-revB.drawio` | Relay and console pin maps (RXEN on GPIO33, buzzer on GPIO13, divider on GPIO34). |
| `diagrams/*-layout.drawio` | The drawn layouts the 3D positions must match (same layout run). Exported page by page to `references/drawings/` and shown by the Measured view's **Layout drawing** button. |
| `notes/hardware/relay-battery-sizing.md` | Relay battery outside the box, fuse at the battery end. |
| Team decisions of 2026-11-27 | 915–918 MHz band; relay battery in its own case; node with three IFR18650 cells in parallel (1S3P) and an external whip on an SMA bulkhead. |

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

## Still unmeasured (📏) or from listings (⚠️)

- Node case inside size and wall thickness, button depth behind the panel, cell holders, standoff height, whip length, DC jack and power switch cut-outs.
- Relay box inside size, power switch S1, mast tube diameter and leg spread, antenna length.
- Console case inside size, micro-USB cut-out position, magnetic-mount antenna height.
- Module sizes marked ⚠️ come from shop listings (DS3231, ADXL345, TP5000, BMS, DevKit, LM2596, buzzer module, radio carrier).

## For engineer review (not changed here)

- The ADXL345 senses the wall through the perfboard and ≈ 21 mm standoffs; the radio module sits above the cells.
- Parallel cells: matching and whether each cell needs its own fuse.
- Supply capacitors are drawn in zones away from U2 in all three layouts.
- Drive sheets and `10-module-alternatives-plan.md` still say one node cell.
