#!/usr/bin/env node
/**
 * HALO texture build, step 3: the x-ray layer. Draws, per board, what is
 * under the parts: copper-coloured nets between the real pin positions,
 * part outlines with reference designators, the perf board's 2.54 mm hole
 * grid (or the breadboard's hidden contact strips), in a technical-drawing
 * style on black (the shader adds it as light).
 *
 * Reads blender/out/halo/layout.json (pin and outline positions in board mm,
 * written by build_halo.py) and writes public/textures/halo/xray-*.webp.
 * Net names and GPIO numbers come from the poster's system architecture
 * figure (assets-src/halo/reference/system_architecture.png).
 *
 *   node blender/halo/schematic.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { REPO } from "./photo.mjs";

const layout = JSON.parse(await fs.readFile(path.join(REPO, "blender/out/halo/layout.json"), "utf8"));
const OUT = path.join(REPO, "public/textures/halo");
const PPM = 10;

const C = {
  grid: "#2c3138",
  outline: "#c9ccd1",
  ref: "#ecedee",
  name: "#8d949c",
  pin: "#ecedee",
  trace: "#e2622a",
  traceDim: "#7a3a1f",
  net: "#ff7a45",
  power: "#d9a441",
  title: "#ecedee",
};
const MONO = "Menlo, monospace";

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

class Sheet {
  constructor(x0, y0, w, h) {
    Object.assign(this, { x0, y0, w, h });
    this.parts = [];
  }
  add(s) {
    this.parts.push(s);
  }
  text(x, y, s, { size = 1.2, fill = C.name, anchor = "start", weight = "normal", rotate = 0, spacing = 0.04 } = {}) {
    const tr = rotate ? ` transform="rotate(${rotate} ${x} ${y})"` : "";
    this.add(`<text x="${x}" y="${y}" font-family="${MONO}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${spacing}"${tr}>${esc(s)}</text>`);
  }
  poly(pts, { stroke = C.trace, width = 0.42, dash = "", fill = "none", close = false, opacity = 1 } = {}) {
    const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + (close ? " Z" : "");
    this.add(`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ""} opacity="${opacity}"/>`);
  }
  dot(x, y, r = 0.55, fill = C.trace) {
    this.add(`<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${r}" fill="${fill}"/>`);
  }
  pad(x, y, s = 1.3, fill = C.pin) {
    this.add(`<rect x="${(x - s / 2).toFixed(2)}" y="${(y - s / 2).toFixed(2)}" width="${s}" height="${s}" fill="none" stroke="${fill}" stroke-width="0.22"/>`);
    this.add(`<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.28" fill="${fill}"/>`);
  }
  svg() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${this.x0} ${this.y0} ${this.w} ${this.h}" width="${Math.round(this.w * PPM)}" height="${Math.round(this.h * PPM)}"><rect x="${this.x0}" y="${this.y0}" width="${this.w}" height="${this.h}" fill="#000"/>${this.parts.join("")}</svg>`;
  }
}

function part(node, id) {
  const p = layout[node].parts.find((q) => q.id === id);
  if (!p) throw new Error(`layout has no ${id}`);
  return p;
}
const pin = (node, id, name) => {
  const p = part(node, id).pins[name];
  if (!p) throw new Error(`${id} has no pin ${name}`);
  return p;
};

function perfGrid(sheet, b) {
  const [mx, my] = b.margin;
  for (let x = mx; x <= b.w - mx + 0.01; x += 2.54) {
    for (let y = my; y <= b.h - my + 0.01; y += 2.54) {
      sheet.add(`<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.5" fill="none" stroke="${C.grid}" stroke-width="0.14"/>`);
    }
  }
  sheet.poly([[0.3, 0.3], [b.w - 0.3, 0.3], [b.w - 0.3, b.h - 0.3], [0.3, b.h - 0.3]], { stroke: C.outline, width: 0.3, close: true, opacity: 0.7 });
  // registration corners, like a fab drawing
  for (const [x, y, sx, sy] of [[1.2, 1.2, 1, 1], [b.w - 1.2, 1.2, -1, 1], [b.w - 1.2, b.h - 1.2, -1, -1], [1.2, b.h - 1.2, 1, -1]]) {
    sheet.poly([[x, y + sy * 3], [x, y], [x + sx * 3, y]], { stroke: C.outline, width: 0.25 });
  }
}

function outlines(sheet, node, skip = []) {
  for (const p of layout[node].parts) {
    if (!p.outline || skip.includes(p.id)) continue;
    sheet.poly(p.outline, { stroke: C.outline, width: 0.26, close: true, dash: p.id.endsWith("cell") ? "1.2 0.8" : "", opacity: 0.9 });
    for (const [name, [x, y]] of Object.entries(p.pins)) {
      if (["ANT", "USB", "IPEX", "UFL", "COAX", "TIP", "MID"].includes(name)) continue;
      sheet.pad(x, y, 1.25);
    }
  }
}

function label(sheet, p, ref, name, dx = 1.2, dy = 2.6) {
  const xs = p.outline.map((q) => q[0]);
  const ys = p.outline.map((q) => q[1]);
  const x = Math.min(...xs) + dx;
  const y = Math.min(...ys) + dy;
  sheet.text(x, y, ref, { size: 1.9, fill: C.ref, weight: "bold" });
  sheet.text(x, y + 1.8, name, { size: 1.15, fill: C.name });
}

/** Manhattan bus: drops from every pin to a horizontal (or vertical) rail. */
function bus(sheet, pins, at, { axis = "y", stroke = C.trace, width = 0.42, label: lbl, labelAt } = {}) {
  const coords = pins.map(([x, y]) => (axis === "y" ? x : y));
  const lo = Math.min(...coords);
  const hi = Math.max(...coords);
  if (axis === "y") {
    sheet.poly([[lo, at], [hi, at]], { stroke, width });
    for (const [x, y] of pins) {
      sheet.poly([[x, y], [x, at]], { stroke, width });
      sheet.dot(x, at, width * 1.2, stroke);
    }
  } else {
    sheet.poly([[at, lo], [at, hi]], { stroke, width });
    for (const [x, y] of pins) {
      sheet.poly([[x, y], [at, y]], { stroke, width });
      sheet.dot(at, y, width * 1.2, stroke);
    }
  }
  if (lbl) {
    const [lx, ly] = labelAt ?? (axis === "y" ? [lo + 0.8, at - 0.7] : [at + 0.7, lo + 1.5]);
    sheet.text(lx, ly, lbl, { size: 1.05, fill: stroke === C.power ? C.power : C.net });
  }
}

function resistor(sheet, x, y, vertical, text) {
  const pts = [];
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const off = i === 0 || i === n ? 0 : (i % 2 ? 0.7 : -0.7);
    pts.push(vertical ? [x + off, y + t * 4] : [x + t * 4, y + off]);
  }
  sheet.poly(pts, { stroke: C.outline, width: 0.24 });
  if (text) sheet.text(vertical ? x + 1.2 : x + 2, vertical ? y + 2.4 : y - 1.1, text, { size: 0.95, fill: C.name, anchor: vertical ? "start" : "middle" });
}

function title(sheet, x, y, lines) {
  sheet.text(x, y, lines[0], { size: 1.6, fill: C.title, weight: "bold", spacing: 0.12 });
  lines.slice(1).forEach((l, i) => sheet.text(x, y + 2.1 * (i + 1), l, { size: 1.1, fill: C.name, spacing: 0.08 }));
}

// ------------------------------------------------------------------ arm

function arm() {
  const b = layout.arm.board;
  const s = new Sheet(0, 0, b.w, b.h);
  perfGrid(s, b);
  outlines(s, "arm", ["arm-switch", "arm-max30102"]);
  const E = (n) => pin("arm", "arm-esp32", n);
  const B = (n) => pin("arm", "arm-bme280", n);
  const M = (n) => pin("arm", "arm-mpu6050", n);
  // ribbon to the MAX30102 lands here (ends measured from the photo)
  const rib = { VIN: [46.6, 33.9], GND: [47.9, 33.5], SCL: [49.4, 32.4], SDA: [50.9, 31.0] };
  for (const [k, [x, y]] of Object.entries(rib)) {
    s.pad(x, y, 1.1);
    s.text(x + 0.9, y + 0.4, k, { size: 0.8, fill: C.name });
  }
  bus(s, [E("D21"), B("SDA"), M("SDA"), rib.SDA], 30.6, { label: "SDA · GPIO 21", labelAt: [12.5, 30.0] });
  bus(s, [E("D22"), B("SCL"), M("SCL"), rib.SCL], 32.7, { label: "SCL · GPIO 22", labelAt: [12.5, 32.1] });
  bus(s, [E("3V3"), B("VCC"), M("VCC"), rib.VIN], 34.6, { stroke: C.power, width: 0.36, label: "3V3", labelAt: [18.0, 34.1] });
  // I2C addresses, from the poster figure
  s.text(B("SDO")[0] + 1.4, B("SDO")[1] + 4.8, "BME280 · 0x76", { size: 1.0, fill: C.net });
  s.text(M("INT")[0] - 16, M("INT")[1] + 3.4, "MPU6050 · 0x68", { size: 1.0, fill: C.net });
  s.text(rib.VIN[0] - 8.6, rib.VIN[1] + 2.6, "to MAX30102 · 0x57", { size: 1.0, fill: C.net });
  // power: LiPo -> TP4056 -> switch -> MT3608 -> VIN
  const T = (n) => pin("arm", "arm-tp4056", n);
  const B5 = (n) => pin("arm", "arm-mt3608", n);
  s.poly([[70.6, 1.6], [66.4, 1.6], [66.4, 44.2], [T("B+")[0], 44.2], T("B+")], { stroke: C.power, width: 0.45 });
  s.text(60.4, 43.4, "VBAT", { size: 1.05, fill: C.power });
  s.poly([T("OUT+"), [T("OUT+")[0], 50.6], [47.3, 50.6], [47.3, 54.0], [B5("VIN+")[0] + 2.0, 54.0], [B5("VIN+")[0] + 2.0, B5("VIN+")[1]], B5("VIN+")], { stroke: C.power, width: 0.42, dash: "1.4 0.9" });
  s.text(36.4, 56.9, "SW1 (off board)", { size: 0.95, fill: C.name });
  s.poly([B5("VOUT+"), [1.1, B5("VOUT+")[1]], [1.1, E("VIN")[1]], E("VIN")], { stroke: C.power, width: 0.45 });
  s.text(1.6, 49.0, "5V · VIN", { size: 1.05, fill: C.power, rotate: -90 });
  // battery sense divider on GPIO 33
  resistor(s, 62.2, 20.0, true, "100k");
  resistor(s, 62.2, 26.0, true, "100k");
  s.poly([[66.4, 20.0], [62.2, 20.0]], { stroke: C.power, width: 0.36 });
  s.poly([[62.2, 24.0], [62.2, 26.0]], { stroke: C.outline, width: 0.24 });
  s.poly([[62.2, 25.0], [57.0, 25.0]], { stroke: C.trace, width: 0.36 });
  s.text(51.0, 24.2, "GPIO 33", { size: 1.0, fill: C.net });
  label(s, part("arm", "arm-esp32"), "U1", "ESP32 DEVKIT · WROOM-32", 9.5, 7.5);
  label(s, part("arm", "arm-bme280"), "U2", "BME280");
  label(s, part("arm", "arm-mt3608"), "U5", "MT3608 BOOST");
  label(s, part("arm", "arm-tp4056"), "U4", "TP4056", 1.0, 9.0);
  label(s, part("arm", "arm-cell"), "BT1", "LIPO 403048", 3.0, 16.0);
  title(s, 70.5, 58.5, ["NODE A · ARM", "I2C · 3 SENSORS", "ESP-NOW · 2.4 GHz"]);
  return s;
}

// ---------------------------------------------------------------- chest

function chest() {
  const b = layout.chest.board;
  const s = new Sheet(0, 0, b.w, b.h);
  perfGrid(s, b);
  outlines(s, "chest", ["chest-switch", "chest-antenna"]);
  const E = (n) => pin("chest", "chest-esp32", n);
  const Q7 = (n) => pin("chest", "chest-mq7", n);
  const Q135 = (n) => pin("chest", "chest-mq135", n);
  const G = (n) => pin("chest", "chest-gps", n);
  const R = (n) => pin("chest", "chest-ra02", n);
  const T = (n) => pin("chest", "chest-tp4056", n);
  const B5 = (n) => pin("chest", "chest-mt3608", n);
  // analog gas sensors to ADC1
  const x7 = 62.0;
  s.poly([Q7("AO"), [x7, Q7("AO")[1]], [x7, E("D34")[1]], E("D34")]);
  s.text(x7 + 0.6, E("D34")[1] - 0.6, "AO · GPIO 34", { size: 1.0, fill: C.net });
  const x135 = 63.6;
  s.poly([Q135("AO"), [x135, Q135("AO")[1]], [x135, E("D35")[1]], E("D35")]);
  s.text(x135 - 9.5, Q135("AO")[1] - 0.8, "AO · GPIO 35", { size: 1.0, fill: C.net });
  // GPS UART to GPIO 16 and 17
  const xu = 99.2;
  s.poly([G("TX"), [xu, G("TX")[1]], [xu, E("RX2")[1]], E("RX2")]);
  s.poly([G("RX"), [xu + 1.6, G("RX")[1]], [xu + 1.6, E("TX2")[1]], E("TX2")]);
  s.text(xu - 6.0, E("TX2")[1] + 2.4, "UART · GPIO 16, 17", { size: 1.0, fill: C.net });
  // Ra-02 on SPI
  const spi = ["SCK", "MISO", "MOSI", "NSS"].map((n) => R(n));
  spi.forEach(([x, y], i) => {
    const yy = 68.2 + i * 0.0;
    s.poly([[x, y], [x, yy + i * 0.0], [96.0 + i * 0.9, yy], [96.0 + i * 0.9, 60.0 + i * 0.0]], { width: 0.34 });
  });
  s.text(96.2, 58.8, "SPI · SX1278", { size: 1.0, fill: C.net });
  // RF: coax from the IPEX socket, patch to the GPS u.FL
  s.poly([R("IPEX"), [128.0, R("IPEX")[1]], [128.0, -1.0]], { stroke: C.traceDim, width: 0.5, dash: "1.0 0.7" });
  s.text(128.6, 6.0, "RF · 433 MHz to SMA", { size: 1.0, fill: C.net, rotate: 90 });
  s.poly([[141.0, 46.5], G("UFL")], { stroke: C.traceDim, width: 0.5, dash: "1.0 0.7" });
  s.text(142.4, 60.0, "GPS RF", { size: 0.95, fill: C.name, rotate: 90 });
  // power: 5 V rail feeds VIN and both MQ heaters; 3V3 feeds the radios
  s.poly([B5("VOUT+"), [B5("VOUT+")[0], 52.6], [24.0, 52.6], [24.0, 46.0], [65.0, 46.0], [65.0, E("VIN")[1]], E("VIN")], { stroke: C.power, width: 0.45 });
  s.poly([Q7("VCC"), [60.4, Q7("VCC")[1]], [60.4, 46.0]], { stroke: C.power, width: 0.36 });
  s.poly([Q135("VCC"), [60.9, Q135("VCC")[1]], [60.9, 72.0], [60.4, 72.0], [60.4, 70.0]], { stroke: C.power, width: 0.36 });
  s.text(25.0, 45.2, "5V · MQ HEATERS · VIN", { size: 1.05, fill: C.power });
  s.poly([E("3V3"), [97.6, E("3V3")[1]], [97.6, 37.6], [R("3V3")[0], 37.6], R("3V3")], { stroke: C.power, width: 0.36 });
  s.poly([[97.6, G("VCC")[1]], G("VCC")], { stroke: C.power, width: 0.36 });
  s.text(99.0, 36.8, "3V3", { size: 1.05, fill: C.power });
  s.poly([[49.0, 9.0], [36.0, 9.0], [36.0, T("B+")[1]], T("B+")], { stroke: C.power, width: 0.45 });
  s.text(37.0, 8.2, "VBAT", { size: 1.05, fill: C.power });
  s.poly([T("OUT+"), [T("OUT+")[0], 12.0], [33.4, 12.0]], { stroke: C.power, width: 0.42, dash: "1.4 0.9" });
  s.text(34.0, 12.8, "SW1 (off board)", { size: 0.95, fill: C.name });
  // the poster gives divider values for the arm only, so the chest pair is unlabelled
  resistor(s, 118.0, 22.0, false, "");
  resistor(s, 124.0, 22.0, false, "");
  s.text(118.0, 26.4, "GPIO 33 · BATTERY SENSE", { size: 1.0, fill: C.net });
  label(s, part("chest", "chest-esp32"), "U1", "ESP32 DEVKIT", 4.2, 10.0);
  label(s, part("chest", "chest-mq7"), "U2", "MQ7 · CO", 2.5, 3.0);
  label(s, part("chest", "chest-mq135"), "U3", "MQ135", 2.5, 3.0);
  label(s, part("chest", "chest-ra02"), "U4", "RA-02 · SX1278", 1.0, 4.5);
  label(s, part("chest", "chest-gps"), "U5", "NEO-6M GPS", 6.5, 3.2);
  label(s, part("chest", "chest-tp4056"), "U6", "TP4056", 9.0, 3.4);
  label(s, part("chest", "chest-mt3608"), "U7", "MT3608", 2.0, 16.0);
  label(s, part("chest", "chest-cell"), "BT1", "18650", 3.0, 3.0);
  title(s, 3.0, 38.0, ["NODE B · CHEST", "ADC · UART · SPI", "LORA 433 MHz · SF9"]);
  return s;
}

// -------------------------------------------------------------- gateway

function gateway() {
  const [x0, y0, x1, y1] = layout.gateway.board.xrayWindow;
  const s = new Sheet(x0, y0, x1 - x0, y1 - y0);
  // hidden contact strips: every row of five holes shares one spring clip
  const strips = [
    { x: 0, rot: 0, holes0: 6.2 },
    { x: 19.7, rot: 1.4, holes0: 21.84 },
  ];
  for (const st of strips) {
    const g = [];
    for (let r = 0; r < 63; r++) {
      const y = 3.76 + r * 2.54;
      g.push(`<rect x="${(st.holes0 - 0.9).toFixed(2)}" y="${(y - 0.75).toFixed(2)}" width="${(4 * 2.54 + 1.8).toFixed(2)}" height="1.5" rx="0.6" fill="none" stroke="${C.grid}" stroke-width="0.16"/>`);
      for (let c = 0; c < 5; c++) g.push(`<rect x="${(st.holes0 + c * 2.54 - 0.32).toFixed(2)}" y="${(y - 0.32).toFixed(2)}" width="0.64" height="0.64" fill="${C.grid}"/>`);
    }
    g.push(`<rect x="${st.x + 0.3}" y="0.3" width="17.9" height="164.4" rx="0.5" fill="none" stroke="${C.outline}" stroke-width="0.28" opacity="0.7"/>`);
    s.add(`<g transform="rotate(${st.rot} ${st.x + 9.25} 0)">${g.join("")}</g>`);
  }
  outlines(s, "gateway", ["gateway-antenna", "gateway-usb", "gateway-breadboard"]);
  const R = (n) => pin("gateway", "gateway-ra02", n);
  const E = (n) => pin("gateway", "gateway-esp32", n);
  // SPI and control lines, drawn on the strips the jumpers use
  const lines = ["SCK", "MISO", "MOSI", "NSS"].map((n, i) => [R(n), 36.4 + i * 1.3]);
  for (const [[x, y], rail] of lines) s.poly([[x, y], [rail, y], [rail, 52.0]], { width: 0.36 });
  s.text(35.6, 55.0, "SPI", { size: 1.2, fill: C.net });
  s.poly([R("3V3"), [-1.4, R("3V3")[1]], [-1.4, E("3V3")[1]], E("3V3")], { stroke: C.power, width: 0.36 });
  s.text(-2.2, 40.0, "3V3", { size: 1.0, fill: C.power, rotate: -90 });
  s.poly([R("ANT"), [R("ANT")[0], -1.6]], { stroke: C.traceDim, width: 0.5, dash: "1.0 0.7" });
  s.text(R("ANT")[0] + 0.8, 1.2, "ANT · 433 MHz", { size: 1.0, fill: C.net });
  const usb = E("USB");
  s.poly([usb, [usb[0], 166.0]], { stroke: C.power, width: 0.5, dash: "1.4 0.9" });
  s.text(usb[0] + 0.9, 118.0, "USB SERIAL · 115200 BAUD", { size: 1.05, fill: C.power, rotate: 90 });
  label(s, part("gateway", "gateway-ra02"), "U2", "RA-02 RECEIVER", 1.0, 3.0);
  label(s, part("gateway", "gateway-esp32"), "U1", "ESP32 GATEWAY", 2.0, 4.0);
  title(s, 0.8, 140.0, ["LORA GATEWAY", "CRC CHECKED", "ONE TEXT LINE", "PER PACKET"]);
  return s;
}

await fs.mkdir(OUT, { recursive: true });
for (const [name, sheet] of [["arm", arm()], ["chest", chest()], ["gateway", gateway()]]) {
  const file = path.join(OUT, `xray-${name}.webp`);
  const info = await sharp(Buffer.from(sheet.svg())).webp({ quality: 88, effort: 6 }).toFile(file);
  console.log(`${path.relative(REPO, file)} ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)} KB`);
  if (process.argv.includes("--png")) await sharp(Buffer.from(sheet.svg())).png().toFile(path.join(REPO, "blender/out/halo", `xray-${name}.png`));
}
