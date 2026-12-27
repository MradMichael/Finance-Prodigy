// Writes the Android app's icon pictures, android/app/src/main/res/mipmap-*/ic_launcher_foreground.png, from
// public/icon-512.png, so the phone shows the same gold E as the website. See docs/plans/android-icon.md.
//
// Android draws an app icon from two layers of 108 x 108 dp: a background, which is ESSA's ink as a plain colour
// (res/values/ic_launcher_background.xml), and this foreground, the gold tile with the E cut out of it, so the ink
// shows through. Each phone crops the pair to its own shape and promises only the middle circle of 66 dp, so the tile
// is 54 dp wide: its rounded corners then stay inside that circle.
//
// Run by hand when icon-512.png changes, and commit the output (android-icon.test.ts checks it). Needs Node only:
//   node client/scripts/build-android-icons.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { decodePng, encodePng } from "./png.mjs";

const LAYER_DP = 108;
const TILE_DP = 54;
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

// app/icon.svg's drawing, which icon-512.png was made from: the tile runs from 14 to 86 of 100, filled with this
// gradient on ink.
const INK = [0x0b, 0x1f, 0x1e];
const TILE_FROM = 0.14, TILE_TO = 0.86;
const GRADIENT = { x1: 0.3, y1: 0.14, x2: 0.7, y2: 0.9 };
const STOPS = [[0, [0xf6, 0xe3, 0xae]], [0.42, [0xe3, 0xc0, 0x76]], [0.74, [0xc9, 0x9c, 0x4c]], [1, [0xf0, 0xd5, 0x96]]];

/** The gold at a point of the drawing, both 0 to 1. */
function goldAt(u, v) {
  const dx = GRADIENT.x2 - GRADIENT.x1, dy = GRADIENT.y2 - GRADIENT.y1;
  const t = Math.min(1, Math.max(0, ((u - GRADIENT.x1) * dx + (v - GRADIENT.y1) * dy) / (dx * dx + dy * dy)));
  const i = STOPS.findIndex(([at], n) => n > 0 && t <= at);
  const [t0, c0] = STOPS[i - 1], [t1, c1] = STOPS[i];
  return c0.map((c, k) => c + ((c1[k] - c) * (t - t0)) / (t1 - t0));
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const icon = decodePng(fs.readFileSync(path.join(root, "public", "icon-512.png")));

/** How much gold, 0 to 1, a pixel of icon-512.png holds, ink being none. */
function goldShare(x, y) {
  const o = (y * icon.width + x) * 4;
  const gold = goldAt((x + 0.5) / icon.width, (y + 0.5) / icon.height);
  let along = 0, whole = 0;
  for (let k = 0; k < 3; k++) {
    along += (icon.data[o + k] - INK[k]) * (gold[k] - INK[k]);
    whole += (gold[k] - INK[k]) ** 2;
  }
  return Math.min(1, Math.max(0, along / whole));
}
const share = Float64Array.from({ length: icon.width * icon.height }, (_, i) => goldShare(i % icon.width, Math.floor(i / icon.width)));

/** The average gold share over a box of icon-512.png, its edges between pixels allowed. */
function boxShare(x0, y0, x1, y1) {
  let sum = 0;
  for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) {
    if (x < 0 || y < 0 || x >= icon.width || y >= icon.height) continue;
    sum += share[y * icon.width + x] * (Math.min(x + 1, x1) - Math.max(x, x0)) * (Math.min(y + 1, y1) - Math.max(y, y0));
  }
  return sum / ((x1 - x0) * (y1 - y0));
}

for (const [density, scale] of Object.entries(DENSITIES)) {
  const size = LAYER_DP * scale;
  const drawing = (TILE_DP * scale) / (TILE_TO - TILE_FROM); // the whole drawing's width, ink margin included
  const start = (size - drawing) / 2;
  const data = Buffer.alloc(size * size * 4);
  const step = icon.width / drawing;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const a = boxShare((x - start) * step, (y - start) * step, (x + 1 - start) * step, (y + 1 - start) * step);
    if (a < 1 / 255) continue;
    const o = (y * size + x) * 4;
    goldAt((x + 0.5 - start) / drawing, (y + 0.5 - start) / drawing).forEach((c, k) => { data[o + k] = Math.round(c); });
    data[o + 3] = Math.round(a * 255);
  }
  const out = path.join(root, "android", "app", "src", "main", "res", `mipmap-${density}`, "ic_launcher_foreground.png");
  fs.writeFileSync(out, encodePng({ width: size, height: size, data }));
  console.log(`wrote ${path.relative(root, out)}`);
}
