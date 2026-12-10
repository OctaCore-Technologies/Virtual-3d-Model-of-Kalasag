/* Current flow (2D): Devices → Current flow, #/devices/<distress|relay|console>/current.
   SIMULATED current flow from the Rev C power budget and the datasheets, NOT measured. Three kinds of number:
   - modules (ESP32-S3, SX1262, ICM-20948, DS3231): the datasheet current for the state, the same cells as the budget's
     Power Model (documents/notes/hardware/power-budget, Rev C);
   - resistors, LEDs, pull-ups, dividers, the buzzer transistor: a small DC solve (Ohm's law, the models of the Multisim
     netlists in documents/notes/hardware/simulation);
   - wires, switches, fuses, cells: Kirchhoff's current law on the wire tree (wires are ideal, 0 Ω).
   The wires are the site's own wire list, wireModel() in index.html (the nets of data/kalasag-layout.js with the PASSIVES
   split out), each drawn once; a cable the data keeps as one link (adapter lead, USB cable) is drawn as its two cores.
   Conventional current (+ → part → −). Dot speed follows log10 of the current. Checks: CurrentFlow.checks().
   Uses the viewer's globals from index.html: wireModel, wireUse, hexOf (and through wireModel, LAY and PASSIVES). */
(function () {
'use strict';
if (typeof wireModel !== 'function' || typeof wireUse !== 'function') { console.error('current-flow.js: the viewer script did not load'); return; }
const NS = 'http://www.w3.org/2000/svg', G = 10;
const svgEl = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.append(e); return e; };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const io = t => String(t).replace(/^GPIO/, 'IO');

/* ---------- number formats ---------- */
const fmtI = a => { const x = Math.abs(a); if (a == null) return '—'; if (x < 5e-11) return '0 A'; if (x >= 1) return a.toFixed(3) + ' A';
  if (x >= 1e-3) return (a * 1e3).toFixed(x >= .1 ? 1 : x >= .01 ? 2 : 3) + ' mA'; if (x >= 1e-6) return (a * 1e6).toFixed(x >= 1e-4 ? 0 : x >= 1e-5 ? 1 : 2) + ' µA'; return (a * 1e9).toFixed(0) + ' nA'; };
const fmtmA = a => (a * 1e3).toFixed(3) + ' mA';
const fmtV = v => v == null ? '—' : (Math.abs(v) < 10 ? v.toFixed(3) : v.toFixed(2)) + ' V';
const fmtP = w => { const x = Math.abs(w); if (x < 5e-10) return '0 W'; if (x >= 1) return w.toFixed(3) + ' W'; if (x >= 1e-3) return (w * 1e3).toFixed(1) + ' mW'; if (x >= 1e-6) return (w * 1e6).toFixed(1) + ' µW'; return (w * 1e9).toFixed(0) + ' nW'; };

/* ---------- where each number comes from: [mark, text]. ✅ datasheet · 🧮 calculated · ⚠️ assumed · 📏 to be measured ---------- */
const SRC = {
  esp_sleep: ['✅', 'ESP32-S3 datasheet v2.2, Table 5-10: deep sleep with RTC memory and RTC peripherals on, 8 µA. Budget, Power Model C2–C3.'],
  esp_80: ['✅', 'ESP32-S3 datasheet v2.2, Table 5-9: 80 MHz, both cores busy, all peripheral clocks on, 47.3 mA. Budget, Power Model C4–C7.'],
  esp_160: ['✅', 'ESP32-S3 datasheet v2.2, Table 5-9: 160 MHz, both cores busy, all peripheral clocks on, 64.1 mA, Wi-Fi off. Budget, Power Model C8 and the relay and console rows.'],
  esp_idle: ['✅', 'ESP32-S3 idle at 160 MHz with all clocks on, 42.3 mA: the budget\'s console standby row (Power Model E16, Rev C changes F29).'],
  sx_sleep: ['✅', 'SX1262 asleep, about 0.6 µA (chip, configuration kept); the budget uses 1 µA (Power Model D2–D4, D7).'],
  sx_rx: ['✅', 'DX-LR30-900M22S manual v2.0: receive 10 mA (4.6 mA is the bare chip). Budget, Power Model D6.'],
  sx_tx: ['✅', 'SX1262 at +22 dBm, 915 MHz: 118 mA, the worst case (budget, Power Model D5). The proposed module\'s manual says 100 mA typical, with no power setting given.'],
  icm_lp: ['✅', 'ICM-20948 datasheet v1.3, Table 4: accelerometer only, low-power mode, 102.3 Hz, 68.9 µA (budget, Power Model E3–E7: 69 µA).'],
  icm_9: ['✅', 'ICM-20948 datasheet v1.3, Table 4: all 9 axes on, 3.11 mA. Budget, Power Model E8 (worst case only).'],
  icm_board: ['⚠️', 'ICM-20948 board: its own regulator and power LED, 0.1 mA assumed (budget, Runtime and Charging B3: "remove the power LED").'],
  rtc_sb: ['✅', 'DS3231: 110 µA standby, the maximum at 3.63 V (budget, Power Model F2–F3). Assumes the module\'s power LED is removed (parts notes §2.4).'],
  rtc_act: ['✅', 'DS3231: 200 µA active with I²C running, the maximum (budget, Power Model F4–F8).'],
  devkit: ['📏', 'DevKit board (power LED, USB chip, RGB LED, back-fed regulator): 2.0 mA planning value, not published (budget, Runtime and Charging B2). It could be 0.1–10 mA; to be measured.'],
  bms: ['✅', 'HY2112 protection chip, own draw 3 µA typical (parts notes §2.7; budget, Runtime and Charging B4).'],
  tp_drain: ['⚠️', 'TP5000 drain from the battery with no input, 4–6 µA (parts notes §5); the budget uses the upper figure (Runtime and Charging B5).'],
  tp_out: ['✅', 'TP5000 constant-current charge, I = 0.1 V / Rs (datasheet); modules ship with Rs = 0.1 Ω ⚠️, so 1.0 A (parts notes §2.6; budget, Runtime and Charging B26).'],
  tp_in: ['🧮', 'Charger input = 1.0 A × cell voltage / (5 V × 85 %), with 85 % assumed ⚠️ (budget, Runtime and Charging B30: 0.847 A at 3.6 V).'],
  div: ['🧮', 'Ohm\'s law on the divider, with the ADC input as about 10 MΩ ⚠️ (netlists 01 and 05).'],
  adc: ['⚠️', 'ADC input as about 10 MΩ to ground (netlists 01 and 05, assumed).'],
  led: ['🧮', 'DC solve: cell voltage = LED drop + current × (resistor + 30 Ω). LED models of netlist 02 ⚠️ (generic red ≈ 2.0 V, green and blue ≈ 3.1 V at 20 mA); a GPIO driven LOW as 30 Ω ⚠️ (netlist 02).'],
  gpio_sink: ['🧮', 'The LED current flows into the pin (LOW = on) and out on GND inside the DevKit.'],
  pullup: ['🧮', 'Pull-up: cell voltage / 10 kΩ while the pressed button holds the pin at 0 V. Not in the budget.'],
  cap: ['🧮', 'A capacitor carries no current in steady DC.'],
  cap_rf: ['🧮', 'A capacitor carries no current in steady DC. At the start of a transmit burst it supplies the step: netlist 06 expects a 30–40 mV dip with it, about 80 mV without.'],
  nss: ['🧮', 'NSS idles HIGH, so both ends of R10 sit at the rail: 0 A. (About 0.3 mA flows only during each SPI transfer, for microseconds.)'],
  cells: ['🧮', 'The cells supply whatever the rest draws (Kirchhoff). Three matched cells share it equally ⚠️: the real split depends on each cell (no fuse per cell in Rev C).'],
  adapter: ['🧮', 'The adapter supplies what the charger input draws (Kirchhoff).'],
  lm_in: ['🧮', 'LM2596 input: 5 V × output current / 85 % + battery voltage × 5 mA. 85 % is assumed ⚠️, 5 mA is TI\'s typical quiescent current (budget, Power Model B47–B48).'],
  lm_out: ['🧮', 'The LM2596 delivers what the DevKit\'s 5V pin draws (Kirchhoff).'],
  board20: ['⚠️', 'DevKit board overhead 20 mA assumed (power LED, USB bridge, regulator): the budget\'s relay and console built-up rows. Unmeasured.'],
  ldo: ['🧮', 'DevKit regulator: input current ≈ output current (linear); its own quiescent current is inside the 20 mA board figure ⚠️ (regulator model not specified). The voltage it drops becomes heat.'],
  battery: ['🧮', 'The 12 V battery supplies whatever the rest draws (Kirchhoff).'],
  usb: ['🧮', 'The laptop\'s USB port supplies whatever the console draws (Kirchhoff). USB 2.0 allows 0.5 A.'],
  buz: ['🧮', 'Netlist 07: GPIO18 LOW turns the module\'s PNP on; buzzer current = (3.3 V − 0.1 V saturation ⚠️) / 110 Ω ⚠️ ≈ 29 mA (expected ≈ 29 mA).'],
  buz_b: ['🧮', 'Netlist 07: base current = (3.3 V − 0.7 V ⚠️) / 1 kΩ ≈ 2.6 mA, out through the I/O pin into GPIO18 (expected ≈ 2.6 mA).'],
  led_tbc: ['⚠️', 'The DevKit\'s own RGB LED has no current figure in the budget or the datasheets and is not counted.'],
  rf: ['🧮', 'Radio frequency, not a DC current.'],
  signal: ['🧮', 'Logic signal: CMOS inputs draw no DC current (µA leakage at most).'],
  wire: ['🧮', 'Kirchhoff\'s current law on the wire tree: the sum of the currents of the parts beyond this wire.'],
};

/* ---------- small DC solves ---------- */
const VT = 0.025865; // kT/q at 27 °C, the SPICE default temperature
// Divider R1 (top) / R2 (bottom) with the ADC input Ra across R2.
const divider = (V, R1, R2, Ra) => { const p = R2 * Ra / (R2 + Ra), Va = V * p / (R1 + p); return { Va, I1: (V - Va) / R1, I2: Va / R2, Ia: Va / Ra }; };
// An LED with the SPICE diode model {IS, N, RS} in series with R ohms across V volts: bisection on the current.
const LED_RED = { IS: 2.2e-18, N: 2, RS: 5 }, LED_GB = { IS: 6.9e-19, N: 3, RS: 8 }; // netlist 02
function ledSolve(V, m, R) {
  let lo = 0, hi = V / R; const f = I => m.N * VT * Math.log(I / m.IS + 1) + I * (m.RS + R) - V;
  if (f(1e-12) > 0) return { I: 0, Vf: V };
  for (let i = 0; i < 100; i++) { const I = (lo + hi) / 2; if (f(I) > 0) hi = I; else lo = I; }
  const I = (lo + hi) / 2; return { I, Vf: m.N * VT * Math.log(I / m.IS + 1) + I * m.RS };
}

/* ---------- the survivor node ---------- */
// Rev C power budget, Power Model ✔ rows (mA): [value, source]. led: the LED allowance of the row (mA).
const NODE_ROWS = {
  sleep: { name: 'Deep sleep, armed', short: 'Deep sleep', what: 'Waiting for shaking: the ESP32-S3 is asleep and the ICM-20948 samples the accelerometer at 102 Hz, ready to pull IO7 low.',
    mcu: [.008, 'esp_sleep'], radio: [.001, 'sx_sleep'], imu: [.069, 'icm_lp'], rtc: [.11, 'rtc_sb'], leds: [], allow: 0, row: ['Armed/sensing; ICM-20948 accelerometer only, 102 Hz', 2.313, 'I3'] },
  awake: { name: 'Awake (the ICM-20948 woke it)', short: 'Awake', what: 'Shaking pulled IO7 low and woke the chip: it reads the sensor and decides what to do. Radio asleep, no light.',
    mcu: [47.3, 'esp_80'], radio: [.001, 'sx_sleep'], imu: [.069, 'icm_lp'], rtc: [.2, 'rtc_act'], leds: [], allow: 0, row: ['Wake/process', 49.695, 'I4'] },
  button: { name: 'Button press, LED on', short: 'Button + LED', what: 'A button holds its pin at 0 V, so its pull-up conducts, and one LED shows. Radio asleep.',
    mcu: [47.3, 'esp_80'], radio: [.001, 'sx_sleep'], imu: [.069, 'icm_lp'], rtc: [.2, 'rtc_act'], leds: null, allow: 10, row: ['Visible indication; one LED', 59.695, 'I7'] },
  tx: { name: 'LoRa transmit', short: 'Transmit', what: 'The radio sends a packet at +22 dBm: the current spike. About 0.23 s per packet at SF9 (calculated in the budget).',
    mcu: [47.3, 'esp_80'], radio: [118, 'sx_tx'], imu: [.069, 'icm_lp'], rtc: [.2, 'rtc_act'], leds: [], allow: 0, row: ['Transmit; 118 mA SX1262 worst case (+22 dBm)', 167.694, 'I5'] },
  listen: { name: 'Listening for the ACK, LED on', short: 'Listening', what: 'The radio receives while the red LED blinks "waiting for relay" (its on phase is shown).',
    mcu: [47.3, 'esp_80'], radio: [10, 'sx_rx'], imu: [.069, 'icm_lp'], rtc: [.2, 'rtc_act'], leds: ['R'], allow: 10, row: ['Receive / ACK window, status LED on', 69.694, 'I6'] },
  peak: { name: 'Budget peak (envelope)', short: 'Budget peak', what: 'Not a real state: the budget\'s worst-case sum, with the chip at 160 MHz, the radio transmitting, all 9 sensor axes and all four LEDs on.',
    mcu: [64.1, 'esp_160'], radio: [118, 'sx_tx'], imu: [3.11, 'icm_9'], rtc: [.2, 'rtc_act'], leds: ['R', 'G', 'B', 'LOW'], allow: 40, row: ['Peak TX + all LEDs allowance', 227.535, 'I8'] },
};
const LED_DEF = {
  R: { d: 'D1', k: 'R', r: 'R6', ohm: 150, pin: 'GPIO39', m: LED_RED, name: 'RGB red', color: '#e5383b' },
  G: { d: 'D1', k: 'G', r: 'R7', ohm: 47, pin: 'GPIO40', m: LED_GB, name: 'RGB green', color: '#2fb36b' },
  B: { d: 'D1', k: 'B', r: 'R8', ohm: 47, pin: 'GPIO41', m: LED_GB, name: 'RGB blue', color: '#2f6fd6' },
  LOW: { d: 'D2', k: 'K', r: 'R9', ohm: 150, pin: 'GPIO42', m: LED_RED, name: 'low-battery red', color: '#e5383b' },
};
const BUTTONS = [['SW1', 'R3', 'GPIO4', 'SAFE'], ['SW2', 'R4', 'GPIO5', 'NEED HELP'], ['SW3', 'R5', 'GPIO6', 'TRAPPED']];
const CELLS = ['BT1-A', 'BT1-B', 'BT1-C'];

function nodeModel(st) {
  const V = st.v, r = NODE_ROWS[st.act], items = [], anchors = { 'U1.3V3': V, 'U1.GND': 0 }, closed = ['SW4'];
  const add = (part, label, I, from, to, src, o = {}) => items.push({ part, label, I, from, to, src, ...o });
  add('U1', 'ESP32-S3 chip', r.mcu[0] / 1e3, 'U1.3V3', 'U1.GND', r.mcu[1], { budget: 'MCU' });
  add('U1', 'DevKit board overhead', 2e-3, 'U1.3V3', 'U1.GND', 'devkit', { budget: 'board', open: 'devkit' });
  add('U2', 'SX1262 radio', r.radio[0] / 1e3, 'U2.VCC', 'U2.GND', r.radio[1], { budget: 'radio' });
  add('U3', 'ICM-20948 sensor', r.imu[0] / 1e3, 'U3.VIN', 'U3.GND', r.imu[1], { budget: 'sensor' });
  add('U3', 'sensor board (regulator, LED)', 1e-4, 'U3.VIN', 'U3.GND', 'icm_board', { budget: 'board' });
  add('U4', 'DS3231 clock', r.rtc[0] / 1e3, 'U4.VCC', 'U4.GND', r.rtc[1], { budget: 'RTC' });
  add('BMS', 'protection chip (HY2112)', 3e-6, 'BMS.B+', 'BMS.B−', 'bms', { budget: 'board' });
  const dv = divider(V, 100e3, 100e3, 10e6);
  add('R1', 'divider, upper half', dv.I1, 'R1.b', 'R1.a', 'div', { budget: 'board' });
  add('R2', 'divider, lower half', dv.I2, 'R2.a', 'R2.b', 'div');
  add('U1', 'ADC input on IO1', dv.Ia, 'U1.GPIO1', 'U1.GND', 'adc');
  anchors['U1.GPIO1'] = dv.Va;
  add('C1', 'battery-sense filter', 0, 'C1.a', 'C1.b', 'cap');
  add('C2', 'radio supply capacitor', 0, 'C2.a', 'C2.b', 'cap_rf');
  add('R10', 'NSS pull-up', 0, 'R10.b', 'R10.a', 'nss'); anchors['U1.GPIO10'] = V;
  const lit = r.leds || [st.led], leds = {};
  for (const [c, L] of Object.entries(LED_DEF)) {
    const on = lit.includes(c), s = on ? ledSolve(V, L.m, L.ohm + 30) : { I: 0, Vf: 0 }; leds[c] = s.I;
    add(L.d, L.name + ' LED', s.I, `${L.d}.A`, `${L.d}.${L.k}`, 'led', { budget: on ? 'LED' : null, led: c });
    add(L.r, 'LED resistor (' + L.name + ')', s.I, `${L.r}.b`, `${L.r}.a`, 'led');
    if (on) { add('U1', `${io(L.pin)} sinks the ${L.name} LED`, s.I, `U1.${L.pin}`, 'U1.GND', 'gpio_sink'); anchors[`${L.d}.${L.k}`] = V - s.Vf; anchors[`U1.${L.pin}`] = s.I * 30; }
  }
  let pull = 0;
  for (const [sw, rr, pin, name] of BUTTONS) {
    const on = st.act === 'button' && st.button === sw, I = on ? V / 10e3 : 0; if (on) pull = I;
    add(rr, `pull-up (${name})`, I, `${rr}.b`, `${rr}.a`, 'pullup', { extra: on });
    if (on) closed.push(sw); else anchors[`U1.${pin}`] = V;
  }
  let Iadp = 0;
  if (st.power === 'cut') { add('TP5000', 'drain with no input', 6e-6, 'TP5000.BAT+', 'TP5000.BAT−', 'tp_drain', { budget: 'board' }); anchors['TP5000.IN+'] = 0; }
  else { Iadp = 1.0 * V / (5 * .85);
    add('TP5000', 'charger input', Iadp, 'TP5000.IN+', 'TP5000.IN−', 'tp_in', { conv: true });
    add('TP5000', 'charger output (constant current)', 1.0, 'TP5000.BAT−', 'TP5000.BAT+', 'tp_out', { source: true, conv: true }); anchors['TP5000.IN+'] = 5; }
  add('ADAPTER', '5 V adapter', null, 'ADAPTER.OUT−', 'ADAPTER.OUT', 'adapter', { slack: 'adapter' });
  for (const c of CELLS) add(c, 'LiFePO4 cell', null, `${c}.−`, `${c}.+`, 'cells', { slack: 'cells' });
  // The budget row and what differs from it, each gap named.
  const gaps = [[`battery-sense divider: ${fmtI(dv.I1)} by Ohm's law at ${V.toFixed(2)} V; the budget rounds it to 16 µA`, dv.I1 - 16e-6]];
  if (r.allow) { const sum = lit.reduce((s, c) => s + leds[c], 0); gaps.push([`LEDs: the DC solve gives ${fmtmA(sum)}; the budget allows ${r.allow} mA (≈ 10 mA per LED at a full 3.65 V pack)`, sum - r.allow / 1e3]); }
  if (pull) gaps.push(['the button\'s pull-up (3.2 V / 10 kΩ at 3.2 V): not in the budget', pull]);
  if (st.power !== 'cut') gaps.push(['no TP5000 drain while the adapter feeds it (the budget\'s board overhead counts 6 µA)', -6e-6]);
  return { items, anchors, closed, Iadp,
    compare: { label: 'Load on the cells\' rail', rail: 'U1.3V3', row: r.row, gaps, note: 'Budget rows are at 3.2 V.' } };
}

/* ---------- the relay tower ---------- */
const RELAY_ROWS = {
  listen: { name: 'Listening', short: 'Listening', what: 'The relay waits for packets: the ESP32-S3 at 160 MHz and the radio receiving. Always on the 12 V battery.',
    radio: [10, 'sx_rx'], built: [94.3, 'Relay listening, built up (Runtime and Charging B36)'], budget: [120, 'Continuous receive/listen (Power Model C11)'] },
  tx: { name: 'Transmitting (forwarding)', short: 'Transmitting', what: 'The relay forwards a packet at +22 dBm: the radio\'s worst-case current.',
    radio: [118, 'sx_tx'], built: [202.3, 'Relay transmitting, built up (Runtime and Charging B38)'], budget: [220, 'Transmit/forward (Power Model C12)'] },
};
const lmInput = (I5, Vb) => (5 * I5 / .85 + Vb * .005) / Vb;
function relayModel(st) {
  const Vb = st.v, r = RELAY_ROWS[st.act], items = [], add = (part, label, I, from, to, src, o = {}) => items.push({ part, label, I, from, to, src, ...o });
  const radio = r.radio[0] / 1e3, rtc = .2e-3, mcu = 64.1e-3, board = 20e-3;
  add('U1', 'ESP32-S3 chip, through the DevKit regulator', mcu, 'U1.5V', 'U1.GND', 'esp_160', { budget: 'MCU', chip: 3.3 });
  add('U1', 'DevKit board overhead', board, 'U1.5V', 'U1.GND', 'board20', { budget: 'board' });
  add('U1', 'regulator feeding the 3V3 pin', radio + rtc, 'U1.5V', 'U1.3V3', 'ldo');
  add('U1', 'on-board RGB status LED (IO38)', 0, 'U1.GPIO38', 'U1.GND', 'led_tbc', { tbc: true });
  add('U2', 'SX1262 radio', radio, 'U2.VCC', 'U2.GND', r.radio[1], { budget: 'radio' });
  add('U3', 'DS3231 clock', rtc, 'U3.VCC', 'U3.GND', 'rtc_act', { budget: 'RTC' });
  const I5 = mcu + board + radio + rtc, I12 = lmInput(I5, Vb);
  add('U4', 'LM2596 input', I12, 'U4.IN+', 'U4.IN−', 'lm_in', { conv: true });
  add('U4', 'LM2596 output (5.0 V)', I5, 'U4.OUT−', 'U4.OUT+', 'lm_out', { source: true, conv: true });
  const dv = divider(Vb, 100e3, 20e3, 10e6);
  add('R1', 'divider, upper half', dv.I1, 'R1.b', 'R1.a', 'div');
  add('R2', 'divider, lower half', dv.I2, 'R2.a', 'R2.b', 'div');
  add('U1', 'ADC input on IO1', dv.Ia, 'U1.GPIO1', 'U1.GND', 'adc');
  add('C1', 'battery-sense filter', 0, 'C1.a', 'C1.b', 'cap');
  add('C2', 'radio supply capacitor', 0, 'C2.a', 'C2.b', 'cap_rf');
  add('BT1', '12 V lead-acid battery', null, 'BT1.−', 'BT1.+', 'battery', { slack: 'battery' });
  return { items, closed: ['S1'], anchors: { 'BT1.+': Vb, 'U4.OUT+': 5, 'U1.3V3': 3.3, 'U1.GND': 0, 'U1.GPIO1': dv.Va },
    compare: { label: 'Current at the DevKit\'s 5V pin', rail: 'U1.5V', row: [r.built[1], r.built[0], ''], gaps: [], budget: r.budget, note: `The budget keeps ${r.budget[0]} mA at 5 V for headroom (${r.budget[1]}).` } };
}

/* ---------- the console ---------- */
const CONSOLE_ROWS = {
  standby: { name: 'Standby', short: 'Standby', what: 'On the laptop\'s USB: the ESP32-S3 idles and the radio listens.', mcu: [42.3, 'esp_idle'], radio: [10, 'sx_rx'], rtc: [.11, 'rtc_sb'],
    built: [72.3, 'Standby / USB bridge, ≈ 72 mA built up (Power Model E16)'], budget: [80, 'Power Model C16'] },
  listen: { name: 'Listening', short: 'Listening', what: 'The ESP32-S3 at 160 MHz and the radio receiving.', mcu: [64.1, 'esp_160'], radio: [10, 'sx_rx'], rtc: [.2, 'rtc_act'],
    built: [94.3, 'Radio receive, ≈ 94 mA built up (Power Model E17)'], budget: [150, 'Power Model C17'] },
  tx: { name: 'Transmitting', short: 'Transmitting', what: 'The console sends an ACK or a dispatch at +22 dBm.', mcu: [64.1, 'esp_160'], radio: [118, 'sx_tx'], rtc: [.2, 'rtc_act'],
    built: [202.3, 'No console row: the same parts as the relay\'s transmit row (Runtime and Charging B38)'], budget: null },
  buzz: { name: 'Transmit + buzzer', short: 'Buzzer on', what: 'An alert arrived: the buzzer sounds (IO18 LOW) while the radio transmits. The budget\'s peak row.', mcu: [64.1, 'esp_160'], radio: [118, 'sx_tx'], rtc: [.2, 'rtc_act'], buzzer: true,
    built: [232.3, 'TX + buzzer, ≈ 232 mA built up (Runtime and Charging B43)'], budget: [300, 'Power Model C18'] },
};
function consoleModel(st) {
  const r = CONSOLE_ROWS[st.act], items = [], add = (part, label, I, from, to, src, o = {}) => items.push({ part, label, I, from, to, src, ...o });
  const mcu = r.mcu[0] / 1e3, radio = r.radio[0] / 1e3, rtc = r.rtc[0] / 1e3, board = 20e-3;
  const Ib = r.buzzer ? (3.3 - .7) / 1e3 : 0, Ic = r.buzzer ? (3.3 - .1) / 110 : 0;
  add('U1', 'ESP32-S3 chip, through the DevKit regulator', mcu, 'U1.USB', 'U1.GND', r.mcu[1], { budget: 'MCU', chip: 3.3 });
  add('U1', 'DevKit board overhead (incl. the USB bridge)', board, 'U1.USB', 'U1.GND', 'board20', { budget: 'board' });
  add('U1', 'regulator feeding the 3V3 pin', radio + rtc + Ic + Ib, 'U1.USB', 'U1.3V3', 'ldo');
  add('U1', 'on-board RGB status LED (IO38)', 0, 'U1.GPIO38', 'U1.GND', 'led_tbc', { tbc: true });
  add('U2', 'SX1262 radio', radio, 'U2.VCC', 'U2.GND', r.radio[1], { budget: 'radio' });
  add('U3', 'DS3231 clock', rtc, 'U3.VCC', 'U3.GND', r.rtc[1], { budget: 'RTC' });
  add('U4', 'buzzer', Ic, 'U4.VCC', 'U4.GND', 'buz', { budget: r.buzzer ? 'buzzer' : null });
  add('U4', 'transistor base, out through I/O', Ib, 'U4.VCC', 'U4.I/O', 'buz_b', { extra: !!Ib });
  if (Ib) add('U1', 'IO18 sinks the base current', Ib, 'U1.GPIO18', 'U1.GND', 'buz_b');
  add('C1', 'radio supply capacitor', 0, 'C1.a', 'C1.b', 'cap_rf');
  add('C2', 'radio supply capacitor, fast', 0, 'C2.a', 'C2.b', 'cap_rf');
  add('LAPTOP', 'laptop USB port', null, 'LAPTOP.USB−', 'LAPTOP.USB', 'usb', { slack: 'usb' });
  const gaps = [];
  if (st.act === 'standby') gaps.push(['the DS3231\'s 0.11 mA standby: the budget\'s standby row leaves the clock out', rtc]);
  if (r.buzzer) gaps.push([`buzzer ${fmtmA(Ic)} from netlist 07 against the budget's 30 mA`, Ic - .03], ['the transistor\'s base current into IO18: not in the budget', Ib]);
  return { items, closed: [], anchors: { 'LAPTOP.USB': 5, 'U1.3V3': 3.3, 'U1.GND': 0, 'U1.GPIO18': r.buzzer ? 0 : 3.3 },
    compare: { label: 'Current from the laptop\'s USB port', rail: 'U1.USB', row: [r.built[1], r.built[0], ''], gaps, budget: r.budget,
      note: r.budget ? `The budget keeps ${r.budget[0]} mA at 5 V (${r.budget[1]}). USB 2.0 allows 500 mA.` : 'USB 2.0 allows 500 mA.' } };
}

/* ---------- the three devices: drawing layout, joins, states ----------
   Parts: [ref, symbol, x, y, w, h, pins {terminal: side + offset}, options]. Coordinates in drawing px on a 10 px grid;
   a pin on side l / r sits offset px down the edge, on t / b offset px along it. A pin with several wires is drawn as a
   pad: one slot per wire, 10 px apart. joins: copper inside a part (the solver treats them as ideal wires). */
const P = (ref, sym, x, y, w, h, pins, o = {}) => ({ ref, sym, x, y, w, h, pins, ...o });
const DEV = {
  node: {
    wm: 'node', route: 'distress', title: 'Survivor distress node', source: 'cells', model: nodeModel,
    controls: { power: [['cut', 'Power cut (on the cells)'], ['adapter', 'Adapter in (charging)']], states: NODE_ROWS,
      slider: { label: 'Cells', min: 3.0, max: 3.65, step: .01, def: 3.2, marks: [[3.0, 'ESP32-S3 minimum'], [3.2, 'budget, nominal'], [3.6, 'TP5000 charge voltage']] } },
    def: { power: 'cut', act: 'tx', v: 3.2, button: 'SW2', led: 'R' },
    cables: { 17: ['ADAPTER.OUT−', 'J1.IN−'] },
    joins: [['J1.IN', 'J1.+', 'J1', 'jack, + contact', true], ['J1.IN−', 'J1.−', 'J1', 'jack, − sleeve', true], ['F1.A', 'F1.B', 'F1', 'PTC fuse', true],
      ['BMS.B+', 'BMS.P+', 'BMS', '+ passes straight through', true], ['BMS.B−', 'BMS.P−', 'BMS', '− through its MOSFETs (on while the cells are in range)', true],
      ['TP5000.IN−', 'TP5000.BAT−', 'TP5000', 'one ground inside the charger', true]],
    switches: { SW4: ['SW4.1', 'SW4.2'], SW1: ['SW1.1', 'SW1.2'], SW2: ['SW2.1', 'SW2.2'], SW3: ['SW3.1', 'SW3.2'] },
    parts: [
      // power path along the top: + on the upper line, GND on the lower
      P('ADAPTER', 'adapter', 40, 50, 120, 90, { OUT: 'r30', 'OUT−': 'r60' }, { name: '5 V 2 A adapter', sub: 'wall outlet', pl: { OUT: '+', 'OUT−': '−' } }),
      P('J1', 'jack', 240, 50, 70, 90, { IN: 'l30', 'IN−': 'l60', '+': 'r30', '−': 'r60' }, { name: 'J1 DC jack' }),
      P('F1', 'ptc', 380, 60, 60, 40, { A: 'l20', B: 'r20' }, { name: 'F1 PTC', sub: '1.5 A hold ⚠️' }),
      P('TP5000', 'module', 500, 40, 170, 120, { 'IN+': 'l40', 'IN−': 'l70', 'BAT−': 'r50', 'BAT+': 'r70' }, { name: 'TP5000 charger', sub: '3.6 V · 1 A', ty: [30, 48, 94] }),
      P('BMS', 'module', 810, 40, 150, 120, { 'P−': 'l40', 'P+': 'l70', 'B−': 'r40', 'B+': 'r70' }, { name: 'BMS', sub: '1S LiFePO4', ty: [26, 60, 100], plUp: true, inner: [['B+', 'P+'], ['B−', 'P−']] }),
      P('BT1-A', 'cell', 1030, 20, 76, 150, { '+': 't20', '−': 'b20' }, { name: 'Cell A' }),
      P('BT1-B', 'cell', 1140, 20, 76, 150, { '+': 't20', '−': 'b20' }, { name: 'Cell B' }),
      P('BT1-C', 'cell', 1250, 20, 76, 150, { '+': 't20', '−': 'b20' }, { name: 'Cell C' }),
      P('SW4', 'toggle', 780, 190, 40, 50, { 1: 't20', 2: 'b20' }, { name: 'SW4', sub: 'power switch' }),
      P('U1', 'devkit', 560, 540, 480, 400, {
        '3V3': 't250', GPIO39: 't330', GPIO40: 't370', GPIO41: 't410', GPIO42: 't450', GND: 'b200',
        GPIO4: 'l60', GPIO5: 'l140', GPIO6: 'l220', GPIO1: 'l320',
        GPIO10: 'r30', GPIO11: 'r70', GPIO12: 'r100', GPIO13: 'r130', GPIO14: 'r160', GPIO15: 'r190', GPIO16: 'r220', GPIO17: 'r250', GPIO7: 'r330', GPIO8: 'r360', GPIO9: 'r390' },
        { name: 'U1 ESP32-S3 DevKit', sub: 'cells on the 3V3 pin' }),
      // status LEDs above U1, their resistors between
      P('R6', 'R', 880, 450, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot', noval: true }), P('R7', 'R', 920, 450, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot', noval: true }),
      P('R8', 'R', 960, 450, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot', noval: true }), P('R9', 'R', 1000, 450, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot', noval: true }),
      P('D1', 'rgb', 860, 340, 130, 80, { R: 'b30', G: 'b70', B: 'b110', A: 't70' }, { name: 'D1', lab: 'in' }),
      P('D2', 'led', 1000, 340, 20, 80, { K: 'b10', A: 't10' }, { name: 'D2' }),
      // radio, sensor and clock on the right
      P('R10', 'R', 1080, 470, 20, 60, { a: 'b10', b: 't10' }, { lab: 'r' }),
      P('U2', 'module', 1170, 540, 190, 280, { NSS: 'l40', MOSI: 'l70', SCK: 'l100', MISO: 'l130', BUSY: 'l160', DIO1: 'l190', NRST: 'l220', RXEN: 'l250', ANT: 't30', VCC: 't90', GND: 'r30', TXEN: 'b60', DIO2: 'b120' },
        { name: 'U2 SX1262', sub: 'LoRa radio' }),
      P('C2', 'Ce', 1310, 470, 60, 20, { a: 'l10', b: 'r10' }),
      P('J2', 'sma', 1190, 440, 20, 50, { IPEX: 'b10', SMA: 't10' }, { name: 'J2' }),
      P('ANT', 'ant', 1170, 330, 60, 80, { base: 'b30' }, { name: 'Antenna', lab: 'l' }),
      P('U3', 'module', 1170, 850, 190, 110, { INT: 'l20', SDA: 'l50', SCL: 'l80', VIN: 'r20', GND: 'r60' }, { name: 'U3 ICM-20948', sub: 'motion sensor' }),
      P('U4', 'module', 1170, 1010, 190, 90, { SDA: 'l30', SCL: 'l60', VCC: 'r20', GND: 'r60' }, { name: 'U4 DS3231', sub: 'clock' }),
      // buttons, pull-ups and the battery-sense divider on the left
      P('SW1', 'btn', 230, 560, 90, 70, { 1: 'r50', 2: 'l50' }, { name: 'SW1 SAFE', cap: '#2fb36b' }),
      P('SW2', 'btn', 230, 640, 90, 70, { 1: 'r50', 2: 'l50' }, { name: 'SW2 NEED HELP', cap: '#f2c230' }),
      P('SW3', 'btn', 230, 720, 90, 70, { 1: 'r50', 2: 'l50' }, { name: 'SW3 TRAPPED', cap: '#c8312a' }),
      P('R3', 'R', 510, 520, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot' }), P('R4', 'R', 460, 520, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot' }),
      P('R5', 'R', 410, 520, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot' }),
      P('R1', 'R', 490, 780, 20, 60, { a: 'b10', b: 't10' }),
      P('R2', 'R', 490, 880, 20, 60, { a: 't10', b: 'b10' }), P('C1', 'C', 370, 880, 20, 60, { a: 't10', b: 'b10' }),
    ],
    // The GND return from the BMS goes round the left and back under U1: the loop closes visibly.
    vias: { 35: [[20, 20], [20, 1150]] },
    badges: [['tp', 'TP5000', 'r', 'Near full charge the TP5000 holds the rail at 3.6 V ± 1 %, up to 3.636 V: above the ESP32-S3\'s 3.6 V absolute maximum (datasheet v2.2 §5.1; budget, Protection Plan).'],
      ['cells', 'BT1-B', 't', 'The parallel cells have no individual fuses in Rev C (budget, Protection Plan); the three cells are assumed to share the current equally.'],
      ['devkit', 'U1', 'b', 'The DevKit\'s sleep current is the largest unknown: 2.0 mA is a planning value (0.1–10 mA possible), to be measured (budget, Runtime and Charging).']],
  },
  relay: { wm: 'relay', route: 'relay', title: 'Mobile relay tower', source: 'battery', model: relayModel,
    controls: { states: RELAY_ROWS, slider: { label: 'Battery', min: 11.0, max: 12.6, step: .05, def: 12.0, marks: [[11.5, 'stop (proposed)'], [12.0, 'budget, nominal'], [12.6, 'full, at rest']] } },
    def: { act: 'listen', v: 12.0 }, split: { 'J1.out': { '12V': 'J1.out+', GND: 'J1.out−' } },
    joins: [['F1.A', 'F1.B', 'F1', 'blade fuse', true], ['J3.b+', 'J3.+', 'J3', 'DC jack, centre pin', true], ['J3.b−', 'J3.−', 'J3', 'DC jack, sleeve', true], ['J1.out+', 'J1.in+', 'J1', 'the lead through the gland', true], ['J1.out−', 'J1.in−', 'J1', 'the lead through the gland', true],
      ['U4.IN−', 'U4.OUT−', 'U4', 'one ground plane on the module', true]],
    switches: { S1: ['S1.1', 'S1.2'] },
    parts: [
      // 12 V path along the top: + on the upper line, GND on the lower
      P('BT1', 'cell', 40, 40, 100, 160, { '+': 't20', '−': 'b20' }, { name: 'BT1 12 V 7 Ah' }),
      P('F1', 'fuse', 170, 40, 60, 40, { A: 'l20', B: 'r20' }, { name: 'F1 blade fuse', sub: '3 A' }),
      P('J3', 'jack', 262, 40, 56, 160, { 'b+': 'l20', 'b−': 'l140', '+': 'r20', '−': 'r140' }, { name: 'J3 DC jack', pairs: [['b+', '+', '+'], ['b−', '−', '−']] }),
      P('J1', 'jack', 350, 40, 80, 160, { 'out+': 'l20', 'out−': 'l140', 'in+': 'r20', 'in−': 'r140' }, { name: 'J1 gland', pairs: [['out+', 'in+', '+'], ['out−', 'in−', '−']] }),
      P('S1', 'toggle', 490, 40, 70, 40, { 1: 'l20', 2: 'r20' }, { name: 'S1', sub: 'power switch' }),
      P('U4', 'module', 600, 30, 180, 190, { 'IN+': 'l30', 'IN−': 'l150', 'OUT−': 'b40', 'OUT+': 'b80' },
        { name: 'U4 LM2596', sub: 'buck, 12 V → 5 V', ty: [40, 58, 104], plUp: true, inner: [['IN−', 'OUT−']], fill: '#3a5a78' }),
      P('U1', 'devkit', 600, 360, 480, 400, { '5V': 't80', '3V3': 't250', GPIO38: 't350', LED: 't400', GND: 'b200', GPIO1: 'l320',
        GPIO10: 'r40', GPIO11: 'r70', GPIO12: 'r100', GPIO13: 'r130', GPIO14: 'r160', GPIO15: 'r190', GPIO16: 'r220', GPIO17: 'r250', GPIO8: 'r360', GPIO9: 'r390' },
        { name: 'U1 ESP32-S3 DevKit', sub: '5 V pin from the LM2596' }),
      // radio and clock on the right
      P('U2', 'module', 1210, 360, 190, 280, { NSS: 'l40', MOSI: 'l70', SCK: 'l100', MISO: 'l130', BUSY: 'l160', DIO1: 'l190', NRST: 'l220', RXEN: 'l250', ANT: 't30', VCC: 't90', GND: 'r30', TXEN: 'b60', DIO2: 'b120' },
        { name: 'U2 SX1262', sub: 'LoRa radio' }),
      P('C2', 'Ce', 1350, 290, 60, 20, { a: 'l10', b: 'r10' }),
      P('J2', 'sma', 1230, 260, 20, 50, { IPEX: 'b10', SMA: 't10' }, { name: 'J2' }),
      P('ANT', 'ant', 1210, 150, 60, 80, { N: 'b30' }, { name: 'Antenna', lab: 'l' }),
      P('U3', 'module', 1210, 670, 190, 110, { SDA: 'l50', SCL: 'l80', VCC: 'r20', GND: 'r60' }, { name: 'U3 DS3231', sub: 'clock', fill: '#2a5ea8' }),
      // battery sense on the left: the board's 12 V terminal, the divider and its filter
      P('R/C', 'board', 240, 560, 140, 80, { '12V': 'r20', GND: 'r60' }, { name: 'R/C', sub: '12 V terminal',
        note: 'The board\'s 12 V terminal: the switched 12 V arrives here and feeds the battery-sense divider (R1, R2). Its GND terminal carries no current; the divider returns through R2 to U1 GND.' }),
      P('R1', 'R', 460, 600, 20, 60, { a: 'b10', b: 't10' }, { lab: 'rot' }),
      P('R2', 'R', 460, 700, 20, 60, { a: 't10', b: 'b10' }, { lab: 'rot' }),
      P('C1', 'C', 540, 700, 20, 60, { a: 't10', b: 'b10' }, { lab: 'rot' }),
    ],
    // The GND return from the LM2596 goes round the left and back under U1: the loop closes visibly. The 3V3 wires pass
    // over the antenna rather than across its coax.
    vias: { 24: [[20, 260], [20, 820]], 19: [[1300, 130]], 20: [[1450, 120]] },
    badges: [['rp', 'BT1', 'r', 'Reverse polarity: the battery connects through the keyed DC jack J3 (centre +). Rev C has no reverse-polarity diode or MOSFET (budget, Protection Plan).']] },
  console: { wm: 'console', route: 'console', title: 'Console transceiver', source: 'usb', model: consoleModel,
    controls: { states: CONSOLE_ROWS },
    def: { act: 'listen', v: 5 }, cables: { 13: ['LAPTOP.USB−', 'USB.outer−'], 14: ['USB.inner−', 'U1.USB−'] },
    joins: [['USB.outer', 'USB.inner', 'USB', 'the cable through the cut-out', true], ['USB.outer−', 'USB.inner−', 'USB', 'the cable through the cut-out', true],
      ['U1.USB−', 'U1.GND', 'U1', 'USB ground is the board ground', true]],
    switches: {},
    parts: [
      // the laptop's USB port and the cable through the case cut-out, into U1 on the left
      P('LAPTOP', 'adapter', 40, 250, 130, 110, { USB: 'r30', 'USB−': 'r80' }, { name: 'Laptop', sub: 'USB port', pl: { USB: '5V', 'USB−': 'GND' } }),
      P('USB', 'jack', 250, 250, 80, 110, { outer: 'l30', 'outer−': 'l80', inner: 'r30', 'inner−': 'r80' }, { name: 'USB cut-out', pairs: [['outer', 'inner', '+'], ['outer−', 'inner−', '−']] }),
      P('U1', 'devkit', 420, 240, 480, 460, { USB: 'l40', 'USB−': 'l90', '3V3': 't250', GPIO38: 't350', LED: 't400', GPIO18: 'b60', GND: 'b140',
        GPIO10: 'r40', GPIO11: 'r70', GPIO12: 'r100', GPIO13: 'r130', GPIO14: 'r160', GPIO15: 'r190', GPIO16: 'r220', GPIO17: 'r250', GPIO8: 'r330', GPIO9: 'r360' },
        { name: 'U1 ESP32-S3 DevKit', sub: 'on the laptop\'s USB', plUp: true, inner: [['USB−', 'GND']] }),
      // the buzzer under U1
      P('U4', 'module', 440, 780, 200, 90, { 'I/O': 't40', GND: 't120', VCC: 'r40' }, { name: 'U4 buzzer', sub: 'sounds while IO18 is LOW', fill: '#7a4a2a' }),
      // radio and clock on the right
      P('U2', 'module', 1020, 260, 190, 260, { NSS: 'l20', MOSI: 'l50', SCK: 'l80', MISO: 'l110', BUSY: 'l140', DIO1: 'l170', NRST: 'l200', RXEN: 'l230', ANT: 't30', VCC: 't90', GND: 'r30', TXEN: 'b60', DIO2: 'b120' },
        { name: 'U2 SX1262', sub: 'LoRa radio' }),
      P('C1', 'Ce', 1160, 190, 60, 20, { a: 'l10', b: 'r10' }),
      P('C2', 'C', 1160, 140, 60, 20, { a: 'l10', b: 'r10' }),
      P('J2', 'sma', 1040, 160, 20, 50, { IPEX: 'b10', SMA: 't10' }, { name: 'J2' }),
      P('ANT', 'ant', 1020, 50, 60, 80, { base: 'b30' }, { name: 'Antenna', lab: 'l' }),
      P('U3', 'module', 1020, 550, 190, 110, { SDA: 'l20', SCL: 'l50', VCC: 'r20', GND: 'r60' }, { name: 'U3 DS3231', sub: 'clock', fill: '#2a5ea8' }),
    ],
    // 3V3 goes over the antenna (not across its coax) and down the right side, the buzzer's under U1.
    vias: { 15: [[680, 30], [1100, 30]], 16: [[670, 20], [1260, 20]], 17: [[660, 10], [1280, 10], [1280, 840]] } },
};
const KEY_OF = { distress: 'node', relay: 'relay', console: 'console' };

/* ---------- the circuit graph of a device: conductors (drawn wires), joins, pins ---------- */
const graphs = {};
function graph(key) {
  if (graphs[key]) return graphs[key];
  const D = DEV[key], wm = wireModel(D.wm), errors = [];
  const vtx = (end, net) => D.split?.[end]?.[net] || end;
  const conductors = [];
  for (const w of wm.wires) {
    conductors.push({ id: 'w' + w.k, k: w.k, a: vtx(w.a, w.n.id), b: vtx(w.b, w.n.id), net: w.n.id, use: w.use, color: hexOf(wireUse(w.n)[2]), rf: w.n.kind === 'rf' });
    const cab = D.cables?.[w.k];
    if (cab) conductors.push({ id: 'w' + w.k + '−', k: w.k, a: cab[0], b: cab[1], net: 'GND', use: 'gnd', color: hexOf(0x202226), core: '−', cable: true });
  }
  for (const c of conductors) if (D.cables?.[c.k] && !c.cable) c.core = '+';
  const joins = D.joins.map(([a, b, part, label, draw], i) => ({ id: 'j' + i, a, b, part, label, draw }));
  return graphs[key] = { key, D, wm, conductors, joins, errors };
}

/* ---------- the solver ---------- */
function solve(key, st) {
  const g = graph(key), D = g.D, m = D.model(st), errors = [];
  const edges = [...g.conductors.map(c => ({ id: c.id, a: c.a, b: c.b, kind: 'wire' })), ...g.joins.map(j => ({ id: j.id, a: j.a, b: j.b, kind: 'join' })),
    ...m.closed.map(sw => ({ id: 'sw:' + sw, a: D.switches[sw][0], b: D.switches[sw][1], kind: 'switch' }))];
  // Union-find: the pieces of copper, and no loops (each piece is a tree, so Kirchhoff gives every wire's current).
  const parent = new Map(), find = v => { while (parent.get(v) !== v) { parent.set(v, parent.get(parent.get(v))); v = parent.get(v); } return v; };
  const add = v => { if (!parent.has(v)) parent.set(v, v); };
  for (const e of edges) { add(e.a); add(e.b); const ra = find(e.a), rb = find(e.b); if (ra === rb) errors.push(`loop of ideal copper at ${e.id} (${e.a} – ${e.b})`); else parent.set(ra, rb); }
  for (const it of m.items) { if (!parent.has(it.from) && it.I) errors.push(`${it.part}: ${it.from} is not wired`); if (!parent.has(it.to) && it.I) errors.push(`${it.part}: ${it.to} is not wired`); add(it.from); add(it.to); }
  // Injections: the current each part pulls out of the copper at a terminal (+ = into the part).
  const inj = new Map(), put = (v, I) => inj.set(v, (inj.get(v) || 0) + I);
  for (const it of m.items) if (!it.slack && it.I) { put(it.from, it.I); put(it.to, -it.I); }
  // Sources take the slack: each group supplies what its + piece pulls, shared equally.
  const groups = {};
  for (const it of m.items) if (it.slack) (groups[it.slack] ||= []).push(it);
  for (const [name, its] of Object.entries(groups)) {
    const roots = new Set(its.map(it => find(it.to))); if (roots.size > 1) errors.push(`${name}: the + terminals are not on one piece`);
    let demand = 0; for (const [v, I] of inj) if (find(v) === find(its[0].to)) demand += I;
    for (const it of its) { it.I = demand / its.length; put(it.from, it.I); put(it.to, -it.I); }
  }
  // Tree solve, piece by piece: peel the leaves; a piece whose pulls do not add up to zero breaks Kirchhoff.
  const adj = new Map(); for (const e of edges) { (adj.get(e.a) || adj.set(e.a, []).get(e.a)).push(e); (adj.get(e.b) || adj.set(e.b, []).get(e.b)).push(e); }
  const flow = new Map(), seen = new Set(); let residual = 0, junctions = 0;
  for (const root of parent.keys()) {
    if (seen.has(root)) continue; const order = [root], par = new Map([[root, null]]); seen.add(root);
    for (let i = 0; i < order.length; i++) for (const e of adj.get(order[i]) || []) { const o = e.a === order[i] ? e.b : e.a; if (seen.has(o)) continue; seen.add(o); par.set(o, e); order.push(o); }
    const dem = new Map();
    for (let i = order.length - 1; i >= 0; i--) { const v = order[i]; let d = inj.get(v) || 0; for (const e of adj.get(v) || []) if (par.get(v) !== e) { const o = e.a === v ? e.b : e.a; if (par.get(o) === e) d += dem.get(o); } dem.set(v, d);
      const pe = par.get(v); if (pe) flow.set(pe.id, pe.b === v ? d : -d); } // + = from a to b
    residual = Math.max(residual, Math.abs(dem.get(root)));
    if (Math.abs(dem.get(root)) > 1e-12) errors.push(`Kirchhoff: the piece at ${root} is off by ${fmtI(dem.get(root))}`);
  }
  // Check every junction on its own: current in = current out (the parts' pulls included).
  let worst = 0;
  for (const v of parent.keys()) { let s = -(inj.get(v) || 0); for (const e of adj.get(v) || []) s += (e.b === v ? 1 : -1) * flow.get(e.id); worst = Math.max(worst, Math.abs(s)); if ((adj.get(v) || []).length + (inj.has(v) ? 1 : 0) > 1) junctions++; }
  if (worst > 1e-12) errors.push(`Kirchhoff: a junction is off by ${fmtI(worst)}`);
  // Voltages: each piece takes its anchor; two anchors on one piece must agree.
  const Vp = new Map();
  for (const [v, V] of Object.entries(m.anchors)) { if (!parent.has(v)) { errors.push(`voltage anchor ${v} is not wired`); continue; } const r = find(v);
    if (Vp.has(r) && Math.abs(Vp.get(r) - V) > 1e-9) errors.push(`two voltages on one piece at ${v}: ${Vp.get(r)} and ${V}`); else Vp.set(r, V); }
  const V = v => parent.has(v) && Vp.has(find(v)) ? Vp.get(find(v)) : null;
  // Power: each item's (V from − V to) × I; the sources' power must equal the loads'.
  let Psrc = 0, Pload = 0;
  for (const it of m.items) { it.P = 0; if (!it.I) continue; const a = V(it.from), b = V(it.to);
    if (a == null || b == null) { errors.push(`${it.part} ${it.label}: no voltage at ${a == null ? it.from : it.to}`); continue; }
    it.P = (a - b) * it.I; if (it.P < 0) Psrc -= it.P; else Pload += it.P; }
  if (Math.abs(Psrc - Pload) > 1e-9 + 1e-9 * Psrc) errors.push(`power: sources ${fmtP(Psrc)} but loads ${fmtP(Pload)}`);
  // The comparison with the budget row: the load on the rail, less the named gaps.
  const c = m.compare, railRoot = find(c.rail);
  let load = 0; for (const it of m.items) if (!it.slack && !it.source && it.I && find(it.from) === railRoot && find(it.to) !== railRoot) load += it.I;
  const gapSum = c.gaps.reduce((s, x) => s + x[1], 0), expect = c.row[1] / 1e3 + gapSum;
  if (Math.abs(load - expect) > 1e-9) errors.push(`budget: the load ${fmtmA(load)} is not the row ${c.row[1]} mA plus the named gaps (${fmtmA(gapSum)})`);
  const sources = Object.values(groups).flat();
  return { key, st, m, items: m.items, edges, flow, inj, V, find, errors, residual, worst, junctions, load, expect, Psrc, Pload, sources };
}

/* ---------- checks: every state, the slider's ends and middle, and the Multisim expected values ---------- */
function states(key) {
  const D = DEV[key], c = D.controls, out = [], vs = c.slider ? [c.slider.min, c.slider.def, c.slider.max] : [D.def.v];
  for (const power of c.power ? c.power.map(p => p[0]) : [undefined]) for (const act of Object.keys(c.states)) for (const v of vs) {
    if (key === 'node' && act === 'button') { for (const [sw] of BUTTONS) for (const led of Object.keys(LED_DEF)) out.push({ ...D.def, power, act, v, button: sw, led }); }
    else out.push({ ...D.def, power, act, v });
  }
  return out;
}
function expected() {
  const out = [], near = (name, got, want, tol, unit) => out.push({ name, ok: Math.abs(got - want) <= tol, got, want, unit });
  const inRange = (name, got, lo, hi, unit) => out.push({ name, ok: got >= lo && got <= hi, got, want: `${lo}–${hi}`, unit });
  const n = (v, act = 'sleep', power = 'cut', o = {}) => solve('node', { ...DEV.node.def, v, act, power, ...o });
  // Sub-circuit 1: battery sense, 1.39 / 1.59 / 1.82 V at 2.8 / 3.2 / 3.65 V and 14–18 µA.
  for (const [v, want] of [[2.8, 1.39], [3.2, 1.59], [3.65, 1.82]]) { const s = n(v), r1 = s.items.find(i => i.part === 'R1');
    near(`node IO1 at ${v} V (Multisim 1)`, s.V('U1.GPIO1'), want, .006, 'V'); inRange(`node divider current at ${v} V (Multisim 1)`, r1.I * 1e6, 14, 18.5, 'µA'); }
  // Sub-circuit 2: red 6.3 → 9.7 mA, green and blue 2.6 → 9.1 mA from 3.0 to 3.65 V.
  for (const [v, led, want] of [[3.0, 'R', 6.3], [3.65, 'R', 9.7], [3.0, 'G', 2.6], [3.65, 'G', 9.1], [3.0, 'B', 2.6], [3.65, 'B', 9.1], [3.0, 'LOW', 6.3], [3.65, 'LOW', 9.7]]) {
    const s = n(v, 'button', 'cut', { led }), it = s.items.find(i => i.led === led); near(`node ${LED_DEF[led].name} LED at ${v} V (Multisim 2)`, it.I * 1e3, want, .06, 'mA'); }
  // Budget: the charger input at 3.6 V is the budget's 0.847 A (Runtime and Charging B30); netlist 03 expects 0.85 A.
  near('node adapter current at 3.6 V (budget B30)', n(3.6, 'sleep', 'adapter').m.Iadp, .847058823529412, 1e-9, 'A');
  for (const act of ['sleep', 'awake', 'tx']) near(`node ${NODE_ROWS[act].short} total = budget row ${NODE_ROWS[act].row[2]} (± 0.1 µA: the budget rounds the divider)`, n(3.2, act).load * 1e3, NODE_ROWS[act].row[1], 1e-4, 'mA');
  near('node peak = 228 mA with the budget\'s 10 mA per LED', (n(3.2, 'peak').load - n(3.2, 'peak').items.filter(i => i.budget === 'LED').reduce((s, i) => s + i.I, 0) + .04) * 1e3, 227.535, 1e-4, 'mA');
  // Sub-circuit 5: relay battery sense, 1.83 / 2.10 / 2.40 V at 11 / 12.6 / 14.4 V and 92–120 µA.
  for (const [v, want] of [[11, 1.83], [12.6, 2.10], [14.4, 2.40]]) { const s = solve('relay', { ...DEV.relay.def, v }), r1 = s.items.find(i => i.part === 'R1');
    near(`relay IO1 at ${v} V (Multisim 5)`, s.V('U1.GPIO1'), want, .006, 'V'); inRange(`relay divider current at ${v} V (Multisim 5)`, r1.I * 1e6, 91, 121, 'µA'); }
  // Budget: the LM2596 input power for the budget's 0.12 / 0.22 / 0.35 A rows (Power Model E11–E13).
  for (const [I5, W] of [[.12, .765882352941177], [.22, 1.35411764705882], [.35, 2.11882352941177]]) near(`relay battery input at ${I5} A on 5 V (budget E11–E13)`, lmInput(I5, 12) * 12, W, 1e-9, 'W');
  // Sub-circuit 7: the buzzer ≈ 29 mA, GPIO18 sinks ≈ 2.6 mA.
  { const s = solve('console', { ...DEV.console.def, act: 'buzz' }); near('console buzzer current (Multisim 7)', s.items.find(i => i.src === 'buz').I * 1e3, 29, .5, 'mA');
    near('console IO18 base current (Multisim 7)', s.items.find(i => i.part === 'U1' && i.src === 'buz_b').I * 1e3, 2.6, .05, 'mA'); }
  return out;
}
let lastChecks = null;
function checks() {
  const fails = [], perDevice = {}; let runs = 0, junctions = 0;
  for (const key of Object.keys(DEV)) {
    let n = 0;
    for (const st of states(key)) { const s = solve(key, st); runs++; n++; junctions += s.junctions; for (const e of s.errors) fails.push(`${key} ${JSON.stringify(st)}: ${e}`); }
    perDevice[key] = n;
  }
  const exp = expected(); for (const x of exp) if (!x.ok) fails.push(`expected value: ${x.name}: got ${x.got}, want ${x.want} ${x.unit}`);
  for (const key of Object.keys(DEV)) { const g = graph(key), drawn = new Set(g.conductors.map(c => c.k));
    for (const w of g.wm.wires) if (!drawn.has(w.k)) fails.push(`${key}: wire ${w.k} (${w.a} → ${w.b}) is not drawn`); }
  for (const [key, msg] of routeProblems) fails.push(`${key}: ${msg}`);
  lastChecks = { ok: !fails.length, fails, runs, junctions, perDevice, expected: exp };
  if (fails.length) console.error('Current flow checks failed:\n' + fails.join('\n'));
  return lastChecks;
}
const routeProblems = [];

/* ---------- drawing geometry: pins, pads, routing on a grid ---------- */
const SIDE = { l: [-1, 0], r: [1, 0], t: [0, -1], b: [0, 1] }, DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const dirIndex = ([dx, dy]) => DIRS.findIndex(d => d[0] === dx && d[1] === dy);
const geos = {};
function geometry(key) {
  if (geos[key]) return geos[key];
  const g = graph(key), D = g.D, parts = {};
  for (const p of D.parts) parts[p.ref] = { ...p, pin: Object.fromEntries(Object.entries(p.pins).map(([t, s]) => [t, [s[0], +s.slice(1)]])) };
  const pinXY = (ref, t, off = 0) => { const p = parts[ref], s = p?.pin[t]; if (!s) return null; const [side, o] = s, q = o + off;
    return side === 'l' ? [p.x, p.y + q] : side === 'r' ? [p.x + p.w, p.y + q] : side === 't' ? [p.x + q, p.y] : [p.x + q, p.y + p.h]; };
  const split = v => { const i = v.indexOf('.'); return [v.slice(0, i), v.slice(i + 1)]; };
  // Pads: one slot per wire end, centred on the pin.
  const count = new Map(); for (const c of g.conductors) for (const v of [c.a, c.b]) count.set(v, (count.get(v) || 0) + 1);
  const pads = new Map();
  for (const [v, n] of count) { const [ref, t] = split(v); const s = parts[ref]?.pin[t];
    if (!s) { routeProblems.push([key, `no pin drawn for ${v}`]); continue; }
    const d = SIDE[s[0]], slots = []; for (let k = 0; k < n; k++) { const xy = pinXY(ref, t, (k - Math.floor((n - 1) / 2)) * G); slots.push({ x: xy[0], y: xy[1], d: dirIndex(d), used: null }); }
    pads.set(v, { v, ref, t, side: s[0], slots }); }
  // The grid.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of Object.values(parts)) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + p.w); y1 = Math.max(y1, p.y + p.h); }
  x0 = Math.floor(x0 / G) * G - 80; y0 = Math.floor(y0 / G) * G - 60; x1 = Math.ceil(x1 / G) * G + 80; y1 = Math.ceil(y1 / G) * G + 60;
  const NX = (x1 - x0) / G + 1, NY = (y1 - y0) / G + 1, N = NX * NY, cell = (x, y) => Math.round((y - y0) / G) * NX + Math.round((x - x0) / G);
  const blocked = new Uint8Array(N), reserved = new Int32Array(N).fill(-1);
  for (const p of Object.values(parts)) for (let x = p.x; x <= p.x + p.w; x += G) for (let y = p.y; y <= p.y + p.h; y += G) blocked[cell(x, y)] = 1;
  let padNo = 0; const padId = new Map();
  for (const pad of pads.values()) { const id = padNo++; padId.set(pad.v, id); for (const s of pad.slots) { const [dx, dy] = DIRS[s.d]; reserved[cell(s.x + dx * G, s.y + dy * G)] = id; } }
  const occH = new Uint16Array(N), occV = new Uint16Array(N), node = new Uint16Array(N);
  const xyOf = c => [x0 + (c % NX) * G, y0 + Math.floor(c / NX) * G];
  const BEND = 3, CROSS = 7;
  const order = [...g.conductors].sort((p, q) => {
    const rank = c => c.cable ? 0 : c.use === 'pwr' || c.use === 'gnd' ? 1 : ['adc', 'btn', 'out', 'int'].includes(c.use) ? 2 : c.rf ? 4 : 3;
    const len = c => { const a = pinXY(...split(c.a)), b = pinXY(...split(c.b)); return a && b ? Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) : 0; };
    return rank(p) - rank(q) || len(p) - len(q); });
  // A* over (cell, heading). A wire may cross another at right angles; it never runs along one, turns on one, or crosses
  // at another's corner. starts: [{x, y, d, g, slot}], the first cell entered with heading d at cost g; goals: cell → {need, slot, x, y}.
  function search(starts, goals, ia, ib, relax) {
    const gx = [...goals.values()].map(o => [o.x, o.y]), h = (x, y) => Math.min(...gx.map(([a, b]) => Math.abs(a - x) + Math.abs(b - y))) / G;
    const free = c => !blocked[c] && (reserved[c] < 0 || reserved[c] === ia || reserved[c] === ib);
    const cost = new Float64Array(N * 4).fill(Infinity), prev = new Int32Array(N * 4).fill(-1), heap = [], from = new Map();
    const push = (f, s) => { heap.push([f, s]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    for (const s of starts) { const c = cell(s.x, s.y);
      if (!s.via && !relax && (blocked[c] || (s.d % 2 === 0 ? occH[c] : occV[c]))) continue;
      const st = c * 4 + s.d; if (s.g < cost[st]) { cost[st] = s.g; from.set(st, s); push(s.g + h(s.x, s.y), st); } }
    let best = null;
    while (heap.length) {
      const [f, st] = pop(), c = st >> 2, d = st & 3, [cx, cy] = xyOf(c); if (best && f >= best.cost) break; const g0 = cost[st]; if (f - h(cx, cy) > g0 + 1e-9) continue;
      const goal = goals.get(c);
      if (goal) { const turn = goal.need >= 0 && d !== goal.need;
        if (!turn || relax || !(occH[c] || occV[c])) { const tc = g0 + (goal.slot ? 1 : 0) + (turn ? BEND : 0); if (!best || tc < best.cost) best = { cost: tc, st, goal }; } }
      for (const nd of [d, (d + 1) % 4, (d + 3) % 4]) {
        if (nd !== d && !relax && (occH[c] || occV[c])) continue;
        const [dx, dy] = DIRS[nd], x = cx + dx * G, y = cy + dy * G;
        if (x < x0 || x > x1 || y < y0 || y > y1) continue; const q = cell(x, y);
        if (!free(q) && !(relax && !blocked[q])) continue;
        const along = nd % 2 === 0 ? occH[q] : occV[q], across = nd % 2 === 0 ? occV[q] : occH[q];
        if (!relax && (along || (across && node[q]))) continue;
        const ns = q * 4 + nd, nc = g0 + 1 + (nd !== d ? BEND : 0) + (across ? CROSS : 0) + (relax && along ? 60 : 0);
        if (nc < cost[ns]) { cost[ns] = nc; prev[ns] = st; push(nc + h(x, y), ns); }
      }
    }
    if (!best) return null;
    const cells = []; let s = best.st; while (s >= 0) { cells.push(s); if (from.has(s) && prev[s] < 0) break; s = prev[s]; }
    cells.reverse(); return { cells, start: from.get(cells[0]), goal: best.goal, cost: best.cost };
  }
  // One wire: pad → (its waypoints, if any) → pad.
  function routeWire(c, relax) {
    const A = pads.get(c.a), B = pads.get(c.b); if (!A || !B) return null;
    const ia = padId.get(c.a), ib = padId.get(c.b), vias = D.vias?.[c.k] || [], pts = [];
    let starts = A.slots.filter(s => !s.used).map(s => { const [dx, dy] = DIRS[s.d]; return { x: s.x + dx * G, y: s.y + dy * G, d: s.d, g: 1, slot: s }; }), startSlot, goalSlot;
    for (let i = 0; i <= vias.length; i++) {
      const goals = new Map();
      if (i < vias.length) goals.set(cell(...vias[i]), { need: -1, x: vias[i][0], y: vias[i][1] });
      else for (const s of B.slots) if (!s.used) { const [dx, dy] = DIRS[s.d]; goals.set(cell(s.x + dx * G, s.y + dy * G), { need: (s.d + 2) % 4, slot: s, x: s.x, y: s.y }); }
      const r = search(starts, goals, ia, ib, relax); if (!r) return null;
      if (i === 0) { startSlot = r.start.slot; pts.push([startSlot.x, startSlot.y]); }
      for (const st of i === 0 ? r.cells : r.cells.slice(1)) pts.push(xyOf(st >> 2));
      if (i < vias.length) starts = [{ x: vias[i][0], y: vias[i][1], d: r.cells[r.cells.length - 1] & 3, g: 0, via: true }];
      else { goalSlot = r.goal.slot; pts.push([goalSlot.x, goalSlot.y]); }
    }
    return { pts, startSlot, goalSlot };
  }
  // Occupancy: which cells a wire runs through, across and turns on (counts, so a wire can be taken up again).
  function mark(pts, sgn) {
    const n = pts.length;
    for (let i = 1; i < n - 1; i++) { const q = cell(...pts[i]), hor = pts[i - 1][1] === pts[i][1] || pts[i + 1][1] === pts[i][1], ver = pts[i - 1][0] === pts[i][0] || pts[i + 1][0] === pts[i][0];
      if (hor) occH[q] += sgn; if (ver) occV[q] += sgn;
      if (hor && ver || i === 1 || i === n - 2) node[q] += sgn; }
  }
  // A route's cost against the others: steps, bends, crossings.
  function price(pts) { let p = 0;
    for (let i = 1; i < pts.length - 1; i++) { const q = cell(...pts[i]), hor = pts[i - 1][1] === pts[i][1] && pts[i + 1][1] === pts[i][1], ver = pts[i - 1][0] === pts[i][0] && pts[i + 1][0] === pts[i][0];
      p += 1 + (!hor && !ver ? BEND : 0) + (hor && occV[q] || ver && occH[q] ? CROSS : 0); }
    return p; }
  const routes = new Map(), done = new Map(); let fallbacks = 0;
  const lay = (c, r, relaxed) => { r.startSlot.used = c.id; r.goalSlot.used = c.id; mark(r.pts, 1); done.set(c.id, { ...r, relaxed }); };
  const lift = (c, r) => { r.startSlot.used = null; r.goalSlot.used = null; mark(r.pts, -1); done.delete(c.id); };
  for (const c of order) {
    let r = routeWire(c, false), relaxed = false; if (!r) { r = routeWire(c, true); relaxed = true; }
    if (!r) { routeProblems.push([key, `wire ${c.id} (${c.a} → ${c.b}) could not be routed`]); continue; } lay(c, r, relaxed);
  }
  // Rip up and reroute: each wire that crosses others (or found no clear route) is taken up and routed again among the
  // rest; the new route stays if it costs less.
  for (let pass = 0; pass < 4; pass++) { let better = 0;
    for (const c of order) { const r = done.get(c.id); if (!r) continue; lift(c, r); const old = price(r.pts);
      if (!r.relaxed && !r.pts.some((p, i) => i && i < r.pts.length - 1 && (occH[cell(...p)] || occV[cell(...p)]))) { lay(c, r, false); continue; }
      const n = routeWire(c, false);
      if (n && (r.relaxed || price(n.pts) < old - 1e-9)) { lay(c, n, false); better++; } else lay(c, r, r.relaxed); }
    if (!better) break; }
  let crossings = 0, overlaps = 0;
  for (let q = 0; q < N; q++) { if (occH[q] && occV[q] && !node[q]) crossings++; if (occH[q] > 1 || occV[q] > 1) overlaps++; }
  for (const [id, r] of done) { if (r.relaxed) { fallbacks++; routeProblems.push([key, `wire ${id} found no clear route`]); }
    const pts = r.pts, keep = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) { const [a, b, n] = [pts[i - 1], pts[i], pts[i + 1]]; if ((a[0] === b[0]) !== (b[0] === n[0]) || (a[1] === b[1]) !== (b[1] === n[1])) keep.push(b); }
    keep.push(pts[pts.length - 1]); routes.set(id, keep); }
  if (overlaps) routeProblems.push([key, `${overlaps} grid points where wires overlap`]);
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity; const grow = (x, y) => { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); };
  for (const p of Object.values(parts)) { grow(p.x - 30, p.y - 20); grow(p.x + p.w + 30, p.y + p.h + 30); } for (const r of routes.values()) for (const [x, y] of r) grow(x, y);
  return geos[key] = { key, parts, pads, routes, pinXY, crossings, overlaps, fallbacks, box: [bx0 - 20, by0 - 20, bx1 - bx0 + 40, by1 - by0 + 40] };
}

/* ---------- the view ---------- */
const CSS = `
#cf-view{position:absolute;inset:0;z-index:26;display:flex;flex-direction:column;background:var(--panel);color:var(--tx);font:13px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#cf-view[hidden]{display:none}
#cf-view .cf-head{display:flex;flex-direction:column;gap:6px;padding:8px 12px;border-bottom:1px solid var(--line)}
#cf-view .cf-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px}
#cf-view .cf-title b{font-size:15px}
#cf-view .cf-sim{font-size:12px;font-weight:700;color:#b87811;border:1px solid currentColor;border-radius:10px;padding:1px 9px}
#cf-view .cf-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
#cf-view .cf-seg{display:flex;flex-wrap:wrap;gap:4px}
#cf-view .cf-seg button,#cf-view .cf-tool{border:1px solid var(--line);background:none;color:var(--tx);border-radius:8px;padding:4px 10px;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
#cf-view .cf-seg button.on{background:var(--acc);border-color:var(--acc);color:#fff}
#cf-view .cf-lab{font-size:11px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
#cf-view label.cf-chk{display:flex;align-items:center;gap:4px;font-size:12px;color:var(--mut);cursor:pointer}
#cf-view select{font:inherit;font-size:12px;background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:2px 4px}
#cf-view .cf-slider{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--mut)}
#cf-view .cf-slider input{width:150px;accent-color:var(--acc)}
#cf-view .cf-slider output{font-weight:700;color:var(--tx);min-width:52px}
#cf-view .cf-main{flex:1;display:grid;grid-template-columns:1fr 340px;min-height:0}
#cf-view .cf-left{display:flex;flex-direction:column;min-width:0;min-height:0}
#cf-view .cf-stage{position:relative;flex:1;min-width:0;min-height:0;background:#fff;overflow:hidden;touch-action:none;cursor:grab}
#cf-view .cf-stage:active{cursor:grabbing}
#cf-view .cf-stage svg{display:block;width:100%;height:100%;user-select:none}
#cf-view .cf-tools{position:absolute;right:8px;top:8px;display:flex;gap:4px}
#cf-view .cf-tools button{border:1px solid #c9d2dc;background:#fff;color:#18202a;border-radius:8px;padding:3px 9px;font:inherit;font-size:12px;cursor:pointer}
#cf-view .cf-legend{border-top:1px solid var(--line);padding:5px 12px;font-size:11px;color:var(--mut)}
#cf-view .cf-legend b{font-weight:700}
#cf-view .cf-tip{position:absolute;pointer-events:none;background:#18202a;color:#fff;border-radius:6px;padding:3px 7px;font-size:11px;white-space:nowrap;transform:translate(10px,-130%)}
#cf-view .cf-tip[hidden]{display:none}
#cf-view .cf-side{border-left:1px solid var(--line);overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:12px}
#cf-view .cf-side h3{margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--mut)}
#cf-view .cf-side p{margin:0 0 4px}
#cf-view .cf-big{font-size:18px;font-weight:700}
#cf-view .cf-ok{color:#219565;font-weight:700}#cf-view .cf-bad{color:#dd524a;font-weight:700}
#cf-view .cf-gap{font-size:12px;color:var(--mut);margin:2px 0 0 10px}
#cf-view table{width:100%;border-collapse:collapse;font-size:12px}
#cf-view td{border-top:1px solid var(--line);padding:3px 4px;vertical-align:top}
#cf-view td.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
#cf-view .cf-src{font-size:11px;color:var(--mut)}
#cf-view .cf-open li{margin:0 0 4px;font-size:12px}#cf-view .cf-open{margin:0;padding-left:18px}
#cf-view details summary{cursor:pointer;font-size:12px;color:var(--mut)}
#cf-view .cf-fails{font-size:11px;color:#dd524a;white-space:pre-wrap}
#cf-view .wire-hit{fill:none;stroke:transparent;stroke-width:12;pointer-events:stroke;cursor:pointer}
#cf-view .part-hit{fill:transparent;cursor:pointer}
#cf-view svg.no-sig .sig{display:none}
#cf-view svg.no-val .val{display:none}
#cf-view svg .arrow{display:none}#cf-view svg.paused .arrow{display:inline}
@media (max-width:900px){#cf-view .cf-main{grid-template-columns:1fr;grid-template-rows:60% 40%}#cf-view .cf-side{border-left:0;border-top:1px solid var(--line)}#cf-view .cf-slider input{width:110px}}
@media (max-width:620px){#cf-view .cf-head{padding:6px 8px;gap:4px}#cf-view .cf-seg button{padding:3px 8px}#cf-view .cf-title b{font-size:13px}#cf-view .cf-legend{font-size:10px}}
`;
const view = el('section'); view.id = 'cf-view'; view.hidden = true; view.setAttribute('aria-label', 'Current flow');
const style = el('style'); style.textContent = CSS; document.head.append(style);
document.getElementById('stage')?.append(view);

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const ui = { key: null, st: {}, sel: null, playing: !reduceMotion.matches, sig: true, val: true, vb: null };
const stateOf = {}; for (const k of Object.keys(DEV)) stateOf[k] = { ...DEV[k].def };
// ?cfst=act:button,button:SW3,led:G,v:3.65 opens the view in that state (for screenshots of each state).
{ const q = new URLSearchParams(location.search).get('cfst'); if (q) for (const k of Object.keys(DEV)) for (const kv of q.split(',')) { const [a, b] = kv.split(':'); stateOf[k][a] = a === 'v' ? +b : b; } }
let sol = null, svg = null, dotPaths = [], raf = 0, lastT = 0;

// Dot speed: 18 px/s per decade of current above 0.1 µA (1 µA crawls, 1 A runs). No dots below 0.1 µA.
const speed = I => { const a = Math.abs(I); return a < 1e-7 ? 0 : 18 * (Math.log10(a) + 7); };
const MIN_I = 1e-7;

function show(device) {
  const key = KEY_OF[device] || device; if (!DEV[key]) return;
  if (!lastChecks) checks();
  ui.key = key; ui.st = stateOf[key]; ui.sel = null; view.hidden = false; build(); loop(true);
}
function hide() { view.hidden = true; cancelAnimationFrame(raf); raf = 0; }

function build() {
  const D = DEV[ui.key], c = D.controls;
  view.replaceChildren(); svg = null; ui.inner = []; ui.wireEls = new Map();
  const head = el('div', 'cf-head'), title = el('div', 'cf-title');
  const sim = el('span', 'cf-sim', 'Simulation from datasheets'); sim.title = 'Currents come from datasheets and the Rev C power budget, not from measurements.';
  title.append(el('b', '', `${D.title} · current flow`), sim);
  title.append(el('span', 'cf-src', 'Conventional current: + → part → GND.'));
  head.append(title);
  const row = el('div', 'cf-row');
  const seg = (label, opts, cur, on) => { const w = el('div', 'cf-row'), s = el('div', 'cf-seg'); w.append(el('span', 'cf-lab', label), s);
    for (const [v, t] of opts) { const b = el('button', v === cur ? 'on' : '', t); b.type = 'button'; b.setAttribute('aria-pressed', String(v === cur)); b.onclick = () => on(v); s.append(b); } return w; };
  if (c.power) row.append(seg('Power', c.power, ui.st.power, v => { ui.st.power = v; build(); }));
  row.append(seg('State', Object.entries(c.states).map(([k, r]) => [k, r.short]), ui.st.act, v => { ui.st.act = v; build(); }));
  head.append(row);
  const row2 = el('div', 'cf-row');
  if (ui.key === 'node' && ui.st.act === 'button') {
    const sb = el('select'); sb.setAttribute('aria-label', 'Which button'); for (const [sw, , , name] of BUTTONS) sb.append(new Option(`${sw} ${name}`, sw, false, sw === ui.st.button)); sb.onchange = () => { ui.st.button = sb.value; build(); };
    const sl = el('select'); sl.setAttribute('aria-label', 'Which LED'); for (const [k, L] of Object.entries(LED_DEF)) sl.append(new Option(`${L.d} ${L.name}`, k, false, k === ui.st.led)); sl.onchange = () => { ui.st.led = sl.value; build(); };
    const w = el('label', 'cf-chk'); w.append('Button ', sb, ' LED ', sl); row2.append(w);
  }
  if (c.slider) { const s = c.slider, w = el('label', 'cf-slider'), inp = el('input'), out = el('output');
    Object.assign(inp, { type: 'range', min: s.min, max: s.max, step: s.step, value: ui.st.v }); inp.setAttribute('aria-label', s.label + ' voltage');
    out.textContent = ui.st.v.toFixed(2) + ' V'; inp.oninput = () => { ui.st.v = +inp.value; out.textContent = ui.st.v.toFixed(2) + ' V'; update(); };
    w.title = s.marks.map(([v, t]) => `${v} V: ${t}`).join(' · '); w.append(s.label, inp, out); row2.append(w); }
  const play = el('button', 'cf-tool', ui.playing ? 'Pause' : 'Play'); play.type = 'button'; play.onclick = () => { ui.playing = !ui.playing; play.textContent = ui.playing ? 'Pause' : 'Play'; svg?.classList.toggle('paused', !ui.playing); loop(true); };
  const chk = (label, k) => { const w = el('label', 'cf-chk'), i = el('input'); i.type = 'checkbox'; i.checked = ui[k]; i.onchange = () => { ui[k] = i.checked; svg?.classList.toggle(k === 'sig' ? 'no-sig' : 'no-val', !ui[k]); }; w.append(i, label); return w; };
  row2.append(play, chk('Signal wires', 'sig'), chk('Values', 'val'));
  head.append(row2);
  const main = el('div', 'cf-main'), stage = el('div', 'cf-stage'), side = el('div', 'cf-side');
  const left = el('div', 'cf-left'); left.append(stage); main.append(left, side); view.append(head, main);
  const leg = el('div', 'cf-legend'); leg.innerHTML = '<b>Dots</b> move + → part → GND (conventional current). <b>Speed ∝ log<sub>10</sub> of the current</b>: each ×10 adds the same speed, so 1 µA crawls and 1 A runs; no dots under 0.1 µA. Wires: <b style="color:#d7261e">red</b> supply (tag: its voltage), <b>black</b> GND, thin = signal (no DC current), faded = no current now. Marks: ✅ datasheet · 🧮 calculated · ⚠️ assumed · 📏 to be measured.'; left.append(leg);
  drawSvg(stage);
  ui.side = side; update();
}

/* ---------- symbols ---------- */
const FILL = { U1: '#23282e', U2: '#2f6b45', U3: '#5b3f8c', U4: '#2a5ea8', TP5000: '#3a5a78', BMS: '#2f4f6b' };
const dark = hex => { const v = parseInt(hex.slice(1), 16); return ((v >> 16) * .3 + ((v >> 8) & 255) * .59 + (v & 255) * .11) < 140; };
const pathD = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
function drawSvg(stage) {
  const g = geometry(ui.key), gr = graph(ui.key);
  svg = svgEl('svg', { viewBox: g.box.join(' '), preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': `${DEV[ui.key].title}: wiring with simulated current flow` });
  svg.classList.toggle('no-sig', !ui.sig); svg.classList.toggle('no-val', !ui.val); svg.classList.toggle('paused', !ui.playing);
  const defs = svgEl('defs', {}, svg); svgEl('path', { d: 'M0 0L8 4L0 8z', fill: '#18202a' }, svgEl('marker', { id: 'cf-arrow', viewBox: '0 0 8 8', refX: 4, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' }, defs));
  svgEl('rect', { x: g.box[0] - 2000, y: g.box[1] - 2000, width: g.box[2] + 4000, height: g.box[3] + 4000, fill: '#ffffff' }, svg);
  const Lparts = svgEl('g', {}, svg), Lwires = svgEl('g', {}, svg), Ldots = svgEl('g', {}, svg), Lpins = svgEl('g', {}, svg), Lvals = svgEl('g', {}, svg), Ltags = svgEl('g', {}, svg);
  ui.layers = { Lparts, Lwires, Ldots, Lpins, Lvals, Ltags };
  ui.inner = []; // internal paths with dots: {pts, get(sol) → A from first to last point}
  for (const p of Object.values(g.parts)) drawPart(Lparts, p, g);
  // wires: halo, wire, hit
  ui.wireEls = new Map();
  for (const c of gr.conductors) { const pts = g.routes.get(c.id); if (!pts) continue; const d = pathD(pts), sig = !['pwr', 'gnd'].includes(c.use) && !c.rf ? ' sig' : '';
    const grp = svgEl('g', { class: 'wire' + sig, 'data-w': c.id }, Lwires);
    svgEl('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 6.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, grp);
    const line = svgEl('path', { d, fill: 'none', stroke: c.color, 'stroke-width': c.rf ? 3.4 : sig ? 1.8 : 2.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, grp);
    const hit = svgEl('path', { d, class: 'wire-hit' }, grp); hit.dataset.w = c.id;
    ui.wireEls.set(c.id, { grp, line, c, pts }); }
  // pins: gold dots, pad bars
  for (const pad of g.pads.values()) { const used = pad.slots.filter(s => s.used); if (!used.length) continue;
    if (used.length > 1) { const a = used[0], b = used[used.length - 1]; svgEl('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#c8a24a', 'stroke-width': 4, 'stroke-linecap': 'round' }, Lpins); }
    for (const s of used) svgEl('circle', { cx: s.x, cy: s.y, r: 2.6, fill: '#d9b24a', stroke: '#7a5f2c', 'stroke-width': .8 }, Lpins); }
  // badges for the design notes
  for (const [id, ref, side, text] of DEV[ui.key].badges || []) { const p = g.parts[ref]; if (!p) continue;
    const [x, y] = side === 'r' ? [p.x + p.w + 4, p.y + 4] : side === 'b' ? [p.x + p.w - 14, p.y + p.h + 14] : [p.x + p.w + 6, p.y - 6];
    const b = svgEl('g', { class: 'badge', 'data-open': id, cursor: 'pointer' }, Ltags); svgEl('circle', { cx: x, cy: y, r: 9, fill: '#f2c230', stroke: '#7a5a00' }, b);
    svgEl('text', { x, y: y + 4, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#3b2a00' }, b).textContent = '!'; svgEl('title', {}, b).textContent = 'Note: ' + text; }
  stage.append(svg);
  const tools = el('div', 'cf-tools'); for (const [t, f] of [['−', () => zoom(1.25)], ['Fit', fit], ['+', () => zoom(.8)]]) { const b = el('button', '', t); b.type = 'button'; b.onclick = f; tools.append(b); } stage.append(tools);
  const tip = el('div', 'cf-tip'); tip.hidden = true; stage.append(tip); ui.tip = tip;
  wirePanZoom(stage); ui.vb = null; fit();
}
function txt(parent, x, y, s, o = {}) { const t = svgEl('text', { x, y, 'font-size': o.size || 12, 'font-weight': o.weight || 700, 'text-anchor': o.anchor || 'middle', fill: o.fill || '#18202a', ...(o.halo ? { stroke: o.halo, 'stroke-width': 3, 'stroke-linejoin': 'round', 'paint-order': 'stroke' } : {}), ...(o.attrs || {}) }, parent); t.textContent = s; if (o.cls) t.setAttribute('class', o.cls); return t; }
function drawPart(L, p, g) {
  const grp = svgEl('g', { class: 'part', 'data-ref': p.ref }, L), pin = t => g.pinXY(p.ref, t), cx = p.x + p.w / 2, cy = p.y + p.h / 2, ink = '#18202a';
  const hit = () => { const r = svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, class: 'part-hit' }, grp); r.dataset.ref = p.ref; };
  const val = (x, y, anchor = 'middle', fill = '#3b4755', halo = '#fff') => { const t = txt(ui.layers.Lvals, x, y, '', { size: 10.5, weight: 600, anchor, fill, cls: 'val', halo }); t.dataset.val = p.ref; return t; };
  const inner = (pts, get) => ui.inner.push({ pts, get });
  const itemI = (from, to) => s => s.items.filter(i => i.part === p.ref && i.from === `${p.ref}.${from}` && i.to === `${p.ref}.${to}`).reduce((a, i) => a + (i.I || 0), 0);
  const joinI = (a, b) => s => { const j = graph(ui.key).joins.find(j => j.a === `${p.ref}.${a}` && j.b === `${p.ref}.${b}`); return j ? s.flow.get(j.id) || 0 : 0; };
  const swI = (a, b) => s => s.flow.get('sw:' + p.ref) || 0;
  const sym = p.sym;
  if (sym === 'module' || sym === 'devkit' || sym === 'adapter' || sym === 'board') {
    const f = sym === 'adapter' || sym === 'board' ? '#e3e7eb' : p.fill || FILL[p.ref] || '#3a5a78', tc = dark(f) ? '#fff' : ink;
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 6, fill: f, stroke: dark(f) ? '#11161b' : '#7d8894', 'stroke-width': 1.3 }, grp);
    // copper inside the part (a join): a dashed path from one terminal to the other, with dots
    for (const [ta, tb] of p.inner || []) { const A = pin(ta), B = pin(tb), sa = p.pin[ta][0], sb = p.pin[tb][0], H = s => s === 'l' || s === 'r';
      const inw = (q, s) => s === 'l' ? [q[0] + 12, q[1]] : s === 'r' ? [q[0] - 12, q[1]] : s === 't' ? [q[0], q[1] + 12] : [q[0], q[1] - 12];
      const pts = H(sa) && H(sb) ? [A, inw(A, sa), [inw(A, sa)[0], B[1]], B] : !H(sa) && !H(sb) ? [A, inw(A, sa), [B[0], inw(A, sa)[1]], B] : H(sa) ? [A, [B[0], A[1]], B] : [A, [A[0], B[1]], B];
      svgEl('path', { d: pathD(pts), fill: 'none', stroke: dark(f) ? '#8fb3d1' : '#5b6b7b', 'stroke-width': 1.4, 'stroke-dasharray': '3 3' }, grp);
      const js = graph(ui.key).joins, j = js.find(j => j.a === `${p.ref}.${ta}` && j.b === `${p.ref}.${tb}`), jr = js.find(j => j.b === `${p.ref}.${ta}` && j.a === `${p.ref}.${tb}`);
      inner(pts, s => j ? s.flow.get(j.id) || 0 : jr ? -(s.flow.get(jr.id) || 0) : 0); }
    const ny = p.ty ? p.y + p.ty[0] : p.sym === 'devkit' ? cy - 6 : cy - (p.sub ? 6 : 0);
    txt(grp, cx, ny, p.name || p.ref, { size: p.sym === 'devkit' ? 16 : 13, fill: tc }); if (p.sub) txt(grp, cx, p.ty ? p.y + p.ty[1] : ny + 16, p.sub, { size: 11, weight: 500, fill: tc });
    if (sym !== 'board') val(cx, p.ty ? p.y + p.ty[2] : ny + (p.sub ? 33 : 18), 'middle', dark(f) ? '#ffd76a' : '#7a4f00', f).dataset.two = '1';
    // pin names inside the edge (a halo in the part's colour hides an inner path behind them)
    for (const [t, [side]] of Object.entries(p.pin)) { const q = pin(t); if (!q) continue; const lab = p.pl?.[t] ?? io(t);
      const [x, y, a] = side === 'l' ? [q[0] + 6, q[1] + (p.plUp ? -5 : 4), 'start'] : side === 'r' ? [q[0] - 6, q[1] + (p.plUp ? -5 : 4), 'end'] : side === 't' ? [q[0], q[1] + 14, 'middle'] : [q[0], q[1] - 6, 'middle'];
      txt(grp, x, y, lab, { size: 10, weight: 600, anchor: a, fill: tc, halo: f }); }
  } else if (sym === 'R' || sym === 'C' || sym === 'Ce') {
    const a = pin('a'), b = pin('b'), H = a[1] === b[1], len = H ? Math.abs(b[0] - a[0]) : Math.abs(b[1] - a[1]), o = H ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]);
    const Q = (u, v) => (H ? [o + u, cy + v] : [cx - v, o + u]).join(' ');
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, fill: '#fff', 'fill-opacity': .9 }, grp);
    if (sym === 'R') { const z = len * .6, s0 = len * .2, n = 6, amp = 6; let d = `M${Q(0, 0)}L${Q(s0, 0)}`; for (let i = 0; i < n; i++) d += `L${Q(s0 + z * (i + .5) / n, i % 2 ? amp : -amp)}`; d += `L${Q(s0 + z, 0)}L${Q(len, 0)}`;
      svgEl('path', { d, fill: 'none', stroke: ink, 'stroke-width': 1.8, 'stroke-linejoin': 'round' }, grp); }
    else { const m = len / 2, gp = 3, hw = 9; svgEl('path', { d: `M${Q(0, 0)}L${Q(m - gp, 0)}M${Q(m + gp, 0)}L${Q(len, 0)}M${Q(m - gp, -hw)}L${Q(m - gp, hw)}`, fill: 'none', stroke: ink, 'stroke-width': 2 }, grp);
      svgEl('path', { d: sym === 'Ce' ? `M${Q(m + gp + 3, -hw)}Q${Q(m + gp - 1, 0)} ${Q(m + gp + 3, hw)}` : `M${Q(m + gp, -hw)}L${Q(m + gp, hw)}`, fill: 'none', stroke: ink, 'stroke-width': 2 }, grp); }
    const comp = graph(ui.key).wm.comps.find(c => c.ref === p.ref), label = `${p.ref} ${comp?.value || ''}`;
    if (H) { txt(grp, cx, p.y - 4, label, { size: 10.5 }); val(cx, p.y + p.h + 11); }
    else if (p.lab === 'rot') { const x = p.x + p.w + 9; txt(grp, x, cy, label, { size: 10, anchor: 'middle', attrs: { transform: `rotate(-90 ${x} ${cy})` } });
      if (!p.noval) { const v = val(x + 11, cy); v.setAttribute('transform', `rotate(-90 ${x + 11} ${cy})`); v.setAttribute('font-size', 9.5); } }
    else if (p.lab === 'r') { txt(grp, p.x + p.w + 4, cy - 2, label, { size: 10.5, anchor: 'start' }); val(p.x + p.w + 4, cy + 11, 'start'); }
    else { txt(grp, p.x - 4, cy - 2, label, { size: 10.5, anchor: 'end' }); val(p.x - 4, cy + 11, 'end'); }
    if (sym === 'R') inner([a, b], s => itemI('b', 'a')(s) * -1 || 0);
  } else if (sym === 'led' || sym === 'rgb') {
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 4, fill: '#fff', stroke: '#c9d2dc' }, grp);
    const A = pin('A'), ks = sym === 'rgb' ? [['R', '#e5383b'], ['G', '#2fb36b'], ['B', '#2f6fd6']] : [['K', '#e5383b']];
    const busY = A[1] + 14; if (sym === 'rgb') svgEl('path', { d: `M${A[0]} ${A[1]}L${A[0]} ${busY}M${pin(ks[0][0])[0]} ${busY}L${pin(ks[ks.length - 1][0])[0]} ${busY}`, stroke: ink, 'stroke-width': 1.6, fill: 'none' }, grp);
    for (const [k, col] of ks) { const K = pin(k), x = K[0], top = busY, bot = K[1], mid = (top + bot) / 2;
      svgEl('path', { d: `M${x} ${top}L${x} ${mid - 7}M${x} ${mid + 7}L${x} ${bot}`, stroke: ink, 'stroke-width': 1.6, fill: 'none' }, grp);
      const tri = svgEl('path', { d: `M${x - 7} ${mid - 7}L${x + 7} ${mid - 7}L${x} ${mid + 5}Z`, fill: '#fff', stroke: ink, 'stroke-width': 1.4 }, grp); tri.dataset.led = `${p.ref}.${k}`; tri.dataset.col = col;
      svgEl('path', { d: `M${x - 7} ${mid + 6}L${x + 7} ${mid + 6}`, stroke: ink, 'stroke-width': 1.8 }, grp);
      inner(sym === 'rgb' ? [[A[0], A[1]], [A[0], busY], [x, busY], [x, bot]] : [A, K], itemI('A', k)); }
    if (p.lab === 'in') { txt(grp, p.x + 4, p.y + 12, p.name || p.ref, { size: 10.5, anchor: 'start' }); const v = val(p.x + 50, p.y + p.h - 17); v.dataset.two = '1'; v.setAttribute('font-size', 9.5); }
    else { const lx = p.lab === 'l' ? p.x - 4 : p.x + p.w + 4, la = p.lab === 'l' ? 'end' : 'start'; txt(grp, lx, p.y + 12, p.name || p.ref, { size: 11, anchor: la }); val(lx, p.y + 26, la); }
  } else if (sym === 'btn') {
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 6, fill: '#fff', stroke: '#9aa6b2' }, grp);
    const a = pin('2'), b = pin('1'), y = a[1], x1 = p.x + 26, x2 = p.x + p.w - 26;
    svgEl('path', { d: `M${a[0]} ${y}L${x1} ${y}M${x2} ${y}L${b[0]} ${y}`, stroke: ink, 'stroke-width': 1.6 }, grp);
    svgEl('circle', { cx: x1, cy: y, r: 2.5, fill: ink }, grp); svgEl('circle', { cx: x2, cy: y, r: 2.5, fill: ink }, grp);
    const bar = svgEl('path', { d: `M${x1 - 3} ${y - 8}L${x2 + 3} ${y - 8}M${cx} ${y - 8}L${cx} ${y - 18}`, stroke: ink, 'stroke-width': 2 }, grp); bar.dataset.sw = p.ref;
    svgEl('circle', { cx, cy: y - 22, r: 6, fill: p.cap || '#ccc', stroke: '#444' }, grp);
    txt(grp, cx, p.y + p.h - 5, p.name || p.ref, { size: 10.5 }); val(p.x + 6, p.y + 13, 'start');
    inner([b, a], swI());
  } else if (sym === 'toggle') {
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 4, fill: '#fff', stroke: '#c9d2dc' }, grp);
    const a = pin('1'), b = pin('2'), H = p.pin['1'][0] === 'l', u = H ? [18, 0] : [0, 18];
    svgEl('path', { d: `M${a[0]} ${a[1]}L${a[0] + u[0]} ${a[1] + u[1]}M${b[0]} ${b[1]}L${b[0] - u[0]} ${b[1] - u[1]}M${a[0] + u[0]} ${a[1] + u[1]}L${b[0] - u[0]} ${b[1] - u[1]}`, stroke: ink, 'stroke-width': 1.8, fill: 'none' }, grp);
    if (H) for (const q of [[a[0] + u[0], a[1] + u[1]], [b[0] - u[0], b[1] - u[1]]]) svgEl('circle', { cx: q[0], cy: q[1], r: 2.2, fill: ink }, grp);
    if (H) { txt(grp, cx, p.y - (p.sub ? 17 : 5), p.name || p.ref, { size: 11 }); if (p.sub) txt(grp, cx, p.y - 5, p.sub, { size: 10, weight: 500 }); val(cx, p.y + p.h + 12); }
    else { txt(grp, p.x + p.w + 4, cy - 2, `${p.name || p.ref}`, { size: 11, anchor: 'start' }); if (p.sub) txt(grp, p.x + p.w + 4, cy + 11, p.sub, { size: 10, weight: 500, anchor: 'start' }); val(p.x + p.w + 4, cy + 24, 'start'); }
    inner([a, b], swI());
  } else if (sym === 'ptc' || sym === 'fuse') {
    const a = pin('A'), b = pin('B'); svgEl('rect', { x: a[0] + 12, y: a[1] - 7, width: b[0] - a[0] - 24, height: 14, fill: '#fff', stroke: ink, 'stroke-width': 1.5 }, grp);
    svgEl('path', { d: `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, stroke: ink, 'stroke-width': 1.2 }, grp);
    if (sym === 'ptc') svgEl('path', { d: `M${a[0] + 14} ${a[1] + 10}L${b[0] - 14} ${a[1] - 10}`, stroke: ink, 'stroke-width': 1.2 }, grp);
    txt(grp, cx, p.y - 16, (p.name || p.ref) + (p.sub ? ' · ' + p.sub : ''), { size: 10.5 }); val(cx, p.y - 3);
    inner([a, b], joinI('A', 'B'));
  } else if (sym === 'jack') {
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 5, fill: '#c4ccd4', stroke: '#7d8894' }, grp);
    for (const [i, o, pol] of p.pairs || [['IN', '+', '+'], ['IN−', '−', '−']]) { const a = pin(i), b = pin(o); svgEl('path', { d: pathD([a, b]), stroke: pol === '+' ? '#d7261e' : '#202226', 'stroke-width': 2.4 }, grp); inner([a, b], joinI(i, o)); }
    txt(grp, cx, p.y - 6, p.name || p.ref, { size: 11 }); val(cx, p.y + p.h + 13);
  } else if (sym === 'cell') {
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 6, fill: '#f3f6f9', stroke: '#9aa6b2' }, grp);
    const a = pin('+'), b = pin('−'); svgEl('path', { d: `M${a[0]} ${a[1]}L${a[0]} ${cy - 8}M${a[0] - 16} ${cy - 8}L${a[0] + 16} ${cy - 8}M${a[0] - 8} ${cy + 6}L${a[0] + 8} ${cy + 6}M${b[0]} ${cy + 6}L${b[0]} ${b[1]}`, stroke: ink, 'stroke-width': 2, fill: 'none' }, grp);
    txt(grp, a[0] + 19, cy - 10, '+', { size: 12, anchor: 'start' }); txt(grp, a[0] + 12, cy + 14, '−', { size: 12, anchor: 'start' });
    txt(grp, p.x + p.w - 5, p.y + p.h - 8, p.name || p.ref, { size: 10, anchor: 'end' }); const v = val(p.x + p.w - 5, p.y + p.h - 36, 'end'); v.dataset.two = '1'; v.setAttribute('font-size', 9.5);
    inner([b, [b[0], cy + 6], [a[0], cy - 8], a], itemI('−', '+'));
  } else if (sym === 'sma') {
    svgEl('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 3, fill: '#c4ccd4', stroke: '#7d8894' }, grp);
    const a = pin('IPEX'), b = pin('SMA'); svgEl('path', { d: pathD([a, b]), stroke: '#4a4038', 'stroke-width': 3 }, grp); txt(grp, p.x + p.w + 4, cy + 4, p.name || p.ref, { size: 10.5, anchor: 'start' });
  } else if (sym === 'ant') {
    const a = pin(Object.keys(p.pin)[0]); svgEl('path', { d: `M${a[0]} ${a[1]}L${a[0]} ${p.y + 18}M${a[0] - 16} ${p.y + 2}L${a[0]} ${p.y + 18}L${a[0] + 16} ${p.y + 2}`, stroke: ink, 'stroke-width': 2, fill: 'none' }, grp);
    if (p.lab === 'l') txt(grp, a[0] - 20, p.y + 30, p.name || p.ref, { size: 10.5, anchor: 'end' }); else txt(grp, a[0] + 20, p.y + 30, p.name || p.ref, { size: 10.5, anchor: 'start' });
  }
  hit();
}

/* ---------- state → picture and panel ---------- */
function update() {
  sol = solve(ui.key, ui.st);
  if (svg) paint();
  panel();
}
function paint() {
  const { Ldots, Ltags } = ui.layers; Ldots.replaceChildren(); dotPaths = [];
  for (const t of [...Ltags.querySelectorAll('.vtag')]) t.remove();
  const addDots = (pts, I) => { if (Math.abs(I) < MIN_I) return; const d = pathD(I >= 0 ? pts : [...pts].reverse());
    const rim = svgEl('path', { d, fill: 'none', stroke: '#5a4300', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-dasharray': '0 16' }, Ldots);
    const dot = svgEl('path', { d, fill: 'none', stroke: '#ffd21f', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-dasharray': '0 16' }, Ldots);
    const arrow = svgEl('path', { d, fill: 'none', stroke: 'none', 'marker-mid': 'url(#cf-arrow)', class: 'arrow' }, Ldots);
    dotPaths.push({ els: [rim, dot], v: speed(I), off: 0 }); };
  for (const [id, w] of ui.wireEls) { const I = sol.flow.get(id) || 0, on = Math.abs(I) >= MIN_I;
    w.grp.style.opacity = on || w.c.rf ? 1 : ['pwr', 'gnd'].includes(w.c.use) ? .45 : .6; if (on) addDots(w.pts, I); }
  for (const n of ui.inner) addDots(n.pts, n.get(sol));
  // part readouts
  for (const t of svg.querySelectorAll('[data-val]')) { const r = readout(t.dataset.val), pw = Math.abs(r.P) > 5e-10 ? fmtP(Math.abs(r.P)) : '';
    if (t.dataset.two) { t.replaceChildren(); const a = svgEl('tspan', { x: t.getAttribute('x') }, t); a.textContent = r.I; if (pw) { const b = svgEl('tspan', { x: t.getAttribute('x'), dy: '1.15em' }, t); b.textContent = pw; } }
    else t.textContent = r.I + (pw ? ' · ' + pw : ''); }
  for (const t of svg.querySelectorAll('[data-led]')) { const it = sol.items.find(i => `${i.part}.${i.led ? LED_DEF[i.led].k : ''}` === t.dataset.led && i.I > 0); t.setAttribute('fill', it ? t.dataset.col : '#fff'); }
  for (const t of svg.querySelectorAll('[data-sw]')) { const on = sol.flow.has('sw:' + t.dataset.sw); t.setAttribute('transform', on ? 'translate(0 7)' : ''); }
  // one voltage tag per supply piece, on its longest straight run
  const best = new Map(), gr = graph(ui.key);
  for (const c of gr.conductors) { if (c.use !== 'pwr') continue; const pts = ui.wireEls.get(c.id)?.pts; if (!pts) continue; const r = sol.find(c.a);
    for (let i = 1; i < pts.length; i++) { const L = Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]); if (!best.has(r) || L > best.get(r).L) best.set(r, { L, x: (pts[i][0] + pts[i - 1][0]) / 2, y: (pts[i][1] + pts[i - 1][1]) / 2, v: sol.V(c.a) }); } }
  for (const b of best.values()) { if (b.v == null) continue; const s = b.v.toFixed(b.v < 10 ? 2 : 1) + ' V', w = s.length * 6.4 + 12, gg = svgEl('g', { class: 'vtag val' }, Ltags);
    svgEl('rect', { x: b.x - w / 2, y: b.y - 19, width: w, height: 15, rx: 7.5, fill: b.v > 0 ? '#c81e17' : '#7f8c99', stroke: '#fff', 'stroke-width': 1.2 }, gg);
    txt(gg, b.x, b.y - 8, s, { size: 10, fill: '#fff' }); }
  for (const [id, w] of ui.wireEls) w.line.setAttribute('stroke-width', ui.sel?.w === id ? 4.2 : w.c.rf ? 3.4 : ['pwr', 'gnd'].includes(w.c.use) ? 2.6 : 1.8);
  for (const r of svg.querySelectorAll('.part-hit')) r.setAttribute('stroke', ui.sel?.ref === r.dataset.ref ? 'var(--acc,#e8590c)' : 'none'), r.setAttribute('stroke-width', 3);
}
function readout(ref) {
  const its = sol.items.filter(i => i.part === ref && i.I != null), P = its.reduce((s, i) => s + (i.P || 0), 0), conv = its.filter(i => i.conv);
  if (conv.length) return { I: `in ${fmtI(conv.find(i => !i.source).I)} · out ${fmtI(conv.find(i => i.source).I)}`, P };
  const inj = new Map(); for (const i of its) { inj.set(i.from, (inj.get(i.from) || 0) + i.I); inj.set(i.to, (inj.get(i.to) || 0) - i.I); }
  let I = 0; for (const v of inj.values()) if (v > 0) I += v;
  let pass = null; for (const j of graph(ui.key).joins) if (j.part === ref) pass = Math.max(pass || 0, Math.abs(sol.flow.get(j.id) || 0));
  if (DEV[ui.key].switches[ref]) pass = Math.abs(sol.flow.get('sw:' + ref) || 0);
  if (pass == null) return { I: its.length ? fmtI(I) : '', P };
  if (!its.length) return { I: fmtI(pass), P };
  return { I: pass > I ? `${fmtI(pass)} through` : fmtI(I), P: pass > I ? 0 : P };
}
function loop(restart) {
  if (restart) { cancelAnimationFrame(raf); raf = 0; lastT = 0; }
  if (view.hidden || !ui.playing || !svg) return;
  const step = t => { const dt = lastT ? Math.min(.1, (t - lastT) / 1000) : 0; lastT = t;
    for (const d of dotPaths) { d.off -= d.v * dt; if (d.off < -1600) d.off += 1600; for (const e of d.els) e.style.strokeDashoffset = d.off; }
    raf = requestAnimationFrame(step); };
  raf = requestAnimationFrame(step);
}

/* ---------- the side panel ---------- */
function srcLine(key) { const s = SRC[key]; return s ? `${s[0]} ${s[1]}` : ''; }
function panel() {
  const side = ui.side; if (!side) return; side.replaceChildren();
  const D = DEV[ui.key], r = D.controls.states[ui.st.act], s = sol, c = s.m.compare;
  // Now
  const now = el('section'); now.append(el('h3', '', 'Now'), el('p', '', '').appendChild(document.createTextNode('')).parentNode);
  now.lastChild.innerHTML = `<b>${r.name}</b>${ui.st.power ? ' · ' + (ui.st.power === 'cut' ? 'power cut, on the cells' : 'adapter in, charging') : ''}`;
  now.append(el('p', 'cf-src', r.what));
  const srcI = s.sources.reduce((a, i) => a + Math.max(0, i.I), 0), srcName = { cells: 'From the cells', battery: 'From the 12 V battery', usb: 'From the laptop\'s USB' }[D.source];
  const charging = ui.key === 'node' && ui.st.power === 'adapter';
  const big = el('p', 'cf-big'); big.textContent = charging ? `Adapter ${fmtmA(s.sources.find(i => i.slack === 'adapter').I)} · cells charging ${fmtmA(-s.sources.filter(i => i.slack === 'cells').reduce((a, i) => a + i.I, 0))}`
    : `${srcName} ${fmtmA(srcI)} · ${fmtP(s.Psrc)}`; now.append(big);
  const cmp = el('p'); cmp.innerHTML = `${c.label}: <b>${fmtmA(s.load)}</b>. Budget row ${c.row[2] ? `${c.row[2]} ` : ''}"${c.row[0]}": ${c.row[1]} mA`;
  now.append(cmp);
  if (c.gaps.length) { for (const [t, d] of c.gaps) now.append(el('p', 'cf-gap', `${d >= 0 ? '+' : '−'}${Math.abs(d) < 1e-4 ? fmtI(Math.abs(d)) : fmtmA(Math.abs(d))}: ${t}`)); }
  else now.append(el('p', 'cf-gap', 'Matches the row exactly.'));
  if (c.note) now.append(el('p', 'cf-src', c.note));
  side.append(now);
  // Checks
  const ch = lastChecks, sec = el('section'); sec.append(el('h3', '', 'Checks'));
  const ok = !s.errors.length && ch.ok;
  const p = el('p'); p.innerHTML = ok ? `<span class="cf-ok">✓ Kirchhoff holds</span>: current in = current out at all ${s.junctions} junctions here, and in all ${ch.runs} states checked across the three devices (${ch.junctions} junction checks). Sources' power = loads' power.`
    : `<span class="cf-bad">✗ A check failed.</span>`; sec.append(p);
  const ex = ch.expected.filter(x => x.ok).length; sec.append(el('p', 'cf-src', `Multisim expected values and budget figures reproduced: ${ex} of ${ch.expected.length}.`));
  if (!ok) { const f = el('pre', 'cf-fails'); f.textContent = [...s.errors, ...ch.fails].slice(0, 30).join('\n'); sec.append(f); }
  const det = el('details'); det.append(el('summary', '', 'Expected values')); const t = el('table');
  for (const x of ch.expected) { const tr = t.insertRow(); tr.insertCell().textContent = (x.ok ? '✓ ' : '✗ ') + x.name; const td = tr.insertCell(); td.className = 'n'; td.textContent = `${typeof x.got === 'number' ? +x.got.toPrecision(5) : x.got} ${x.unit}`; }
  det.append(t); sec.append(det); side.append(sec);
  // Selection
  const selSec = el('section'); selSec.append(el('h3', '', ui.sel ? 'Selected' : 'Selected (click a wire or part)'));
  if (ui.sel?.w) selSec.append(...wireInfo(ui.sel.w)); else if (ui.sel?.ref) selSec.append(...partInfo(ui.sel.ref)); else if (ui.sel?.open) selSec.append(el('p', '', DEV[ui.key].badges.find(b => b[0] === ui.sel.open)[3]));
  else selSec.append(el('p', 'cf-src', 'Each wire shows its current, voltage and where the number comes from; each part shows what it draws and its power.'));
  side.append(selSec);
  // Assumptions and limits
  const op = el('section'); op.append(el('h3', '', 'Assumptions and limits')); const ul = el('ul', 'cf-open');
  for (const tq of OPEN[ui.key]) ul.append(el('li', '', tq)); op.append(ul); side.append(op);
  // Parts table
  const all = el('details'); all.append(el('summary', '', 'Every part: current, power, source')); const tb = el('table');
  const byPart = new Map(); for (const i of s.items) (byPart.get(i.part) || byPart.set(i.part, []).get(i.part)).push(i);
  for (const [ref, its] of byPart) for (const i of its) { const tr = tb.insertRow(); tr.insertCell().textContent = `${ref} ${i.label}`; const a = tr.insertCell(); a.className = 'n'; a.textContent = fmtI(i.I);
    const b = tr.insertCell(); b.className = 'n'; b.textContent = fmtP(Math.abs(i.P || 0)); tr.insertCell().textContent = (SRC[i.src] || [''])[0]; tr.title = srcLine(i.src); }
  all.append(tb); side.append(all);
}
const OPEN = {
  node: ['Near full charge the TP5000 holds the rail at up to 3.636 V, above the ESP32-S3\'s 3.6 V absolute maximum (datasheet v2.2 §5.1).',
    'DevKit sleep current: 2.0 mA planning value (0.1–10 mA possible), to be measured.',
    'The three parallel cells have no individual fuses (Rev C); they are assumed to share the current equally.',
    'The LED, ADC and GPIO models are generic values (netlists 01, 02).'],
  relay: ['Reverse polarity: the battery connects through the keyed DC jack J3 (centre +); Rev C has no reverse-polarity diode or MOSFET.',
    'The on-board RGB status LED (IO38) has no published current figure and is not counted.', 'LM2596 efficiency (85 %) and quiescent current are assumed values.', 'DevKit board overhead: 20 mA assumed, to be measured.'],
  console: ['The on-board RGB status LED (IO38) has no published current figure and is not counted.', 'Buzzer module: 110 Ω and the transistor drops are assumed values (netlist 07).', 'DevKit board overhead: 20 mA assumed, to be measured.'],
};
function itemRows(its) { const t = el('table'); for (const i of its) { const tr = t.insertRow(); const a = tr.insertCell(); a.innerHTML = `${i.label}<div class="cf-src">${srcLine(i.src)}</div>`;
  const b = tr.insertCell(); b.className = 'n'; b.textContent = `${fmtI(i.I)}\n${fmtP(Math.abs(i.P || 0))}`; b.style.whiteSpace = 'pre'; } return t; }
function partInfo(ref) {
  const its = sol.items.filter(i => i.part === ref), g = geometry(ui.key), p = g.parts[ref], out = [];
  out.push(el('p', '', '').appendChild(Object.assign(el('b'), { textContent: (p?.name || ref) + (p?.sub ? ` · ${p.sub}` : '') })).parentNode);
  if (its.length) out.push(itemRows(its)); else { const j = graph(ui.key).joins.filter(j => j.part === ref), sw = DEV[ui.key].switches[ref];
    if (j.length) for (const x of j) out.push(el('p', '', `${x.label}: ${fmtI(Math.abs(sol.flow.get(x.id) || 0))} ${SRC.wire[0]}`));
    if (sw) out.push(el('p', '', `${sol.flow.has('sw:' + ref) ? 'Closed' : 'Open'}: ${fmtI(Math.abs(sol.flow.get('sw:' + ref) || 0))} ${SRC.wire[0]} (ideal, 0 Ω)`));
    if (!j.length && !sw) out.push(el('p', 'cf-src', p?.note ? p.note : ref === 'J2' || ref === 'ANT' ? srcLine('rf') : 'No DC current.')); }
  return out;
}
function wireInfo(id) {
  const gr = graph(ui.key), c = gr.conductors.find(x => x.id === id), I = sol.flow.get(id) || 0, out = [], v = sol.V(c.a);
  const [from, to] = I >= 0 ? [c.a, c.b] : [c.b, c.a], name = e => { const [r, t] = [e.slice(0, e.indexOf('.')), e.slice(e.indexOf('.') + 1)]; return `${r} ${io(t)}`; };
  out.push(el('p', '', '').appendChild(Object.assign(el('b'), { textContent: `${name(c.a)} — ${name(c.b)}` })).parentNode);
  out.push(el('p', 'cf-src', `Net ${c.net}${c.cable ? ' · the cable\'s − core (the data keeps the cable as one link)' : c.core === '+' ? ' · the cable\'s + core' : ''}`));
  if (c.rf) { out.push(el('p', '', srcLine('rf'))); return out; }
  if (Math.abs(I) < 5e-11) { out.push(el('p', '', `0 A · ${fmtV(v)}`), el('p', 'cf-src', ['pwr', 'gnd'].includes(c.use) ? srcLine('wire') : srcLine('signal'))); return out; }
  out.push(el('p', 'cf-big', `${fmtI(Math.abs(I))} · ${fmtV(v)}`), el('p', '', `Flows ${name(from)} → ${name(to)}. Power lost in the wire: 0 (drawn as ideal).`));
  // what it feeds: the parts beyond it
  const beyond = new Set(), seen = new Set([from]), q = [to]; seen.add(to);
  const adj = new Map(); for (const e of sol.edges) { (adj.get(e.a) || adj.set(e.a, []).get(e.a)).push(e); (adj.get(e.b) || adj.set(e.b, []).get(e.b)).push(e); }
  while (q.length) { const x = q.shift(); if (Math.abs(sol.inj.get(x) || 0) > 1e-12) beyond.add(x.slice(0, x.indexOf('.'))); for (const e of adj.get(x) || []) { if (e.id === id) continue; const o = e.a === x ? e.b : e.a; if (!seen.has(o)) { seen.add(o); q.push(o); } } }
  out.push(el('p', 'cf-src', `${srcLine('wire')} Beyond it: ${[...beyond].join(', ') || '—'}.`));
  return out;
}

/* ---------- pan and zoom ---------- */
function setVB(vb) { ui.vb = vb; svg?.setAttribute('viewBox', vb.join(' ')); }
// ?cfvb=x,y,w,h opens on that part of the drawing (for close-up screenshots).
function fit() { const g = geometry(ui.key), q = new URLSearchParams(location.search).get('cfvb'); setVB(q && !ui.vb ? q.split(',').map(Number) : [...g.box]); }
function zoom(f, cx, cy) { if (!ui.vb || !svg) return; const [x, y, w, h] = ui.vb, r = svg.getBoundingClientRect(), s = Math.max(w / r.width, h / r.height);
  const px = cx == null ? x + w / 2 : x + (cx - r.left - (r.width - w / s) / 2) * s, py = cy == null ? y + h / 2 : y + (cy - r.top - (r.height - h / s) / 2) * s;
  const nw = Math.min(6000, Math.max(120, w * f)), nh = h * nw / w; setVB([px - (px - x) * nw / w, py - (py - y) * nh / h, nw, nh]); }
function wirePanZoom(stage) {
  const pts = new Map(); let moved = false, start = null, pinch = null;
  const scale = () => { const r = svg.getBoundingClientRect(); return Math.max(ui.vb[2] / r.width, ui.vb[3] / r.height); };
  stage.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
  stage.addEventListener('pointerdown', e => { if (e.target.closest('.cf-tools')) return; stage.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = false; start = { x: e.clientX, y: e.clientY, vb: [...ui.vb], target: e.target };
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), vb: [...ui.vb], cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; } });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) { hover(e); return; } pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); setVB(pinch.vb); zoom(pinch.d / Math.max(1, d), pinch.cx, pinch.cy); moved = true; return; }
    const dx = e.clientX - start.x, dy = e.clientY - start.y; if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    if (moved && pts.size === 1) { const s = scale(); setVB([start.vb[0] - dx * s, start.vb[1] - dy * s, start.vb[2], start.vb[3]]); } });
  const up = e => { if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
    if (!moved && start && !pts.size) { const t = document.elementFromPoint(e.clientX, e.clientY) || start.target, w = t?.closest?.('[data-w]'), pr = t?.closest?.('.part-hit'), bd = t?.closest?.('.badge');
      ui.sel = bd ? { open: bd.dataset.open } : w ? { w: w.dataset.w } : pr ? { ref: pr.dataset.ref } : null; paint(); panel(); } };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  stage.addEventListener('pointerleave', () => { ui.tip.hidden = true; });
  function hover(e) { const t = e.target, w = t.closest?.('[data-w]'); if (!w || !sol) { ui.tip.hidden = true; return; } const I = sol.flow.get(w.dataset.w) || 0, c = graph(ui.key).conductors.find(x => x.id === w.dataset.w);
    const r = stage.getBoundingClientRect(); ui.tip.hidden = false; ui.tip.style.left = (e.clientX - r.left) + 'px'; ui.tip.style.top = (e.clientY - r.top) + 'px';
    ui.tip.textContent = c.rf ? 'RF coax: no DC current' : `${fmtI(Math.abs(I))} · ${fmtV(sol.V(c.a))} · ${c.net}`; }
}
reduceMotion.addEventListener?.('change', () => { ui.playing = !reduceMotion.matches; if (!view.hidden) build(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else loop(true); });

window.CurrentFlow = { show, hide, checks, solve, geometry, state: () => ({ key: ui.key, ...ui.st }), set: (o) => { Object.assign(ui.st, o); if (!view.hidden) build(); }, get shown() { return !view.hidden; } };
checks();
})();
