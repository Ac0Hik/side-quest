// Draws the app icons (lime hexagon badge with a level-up chevron) as PNGs.
// No dependencies: rasterizes polygons by hand and encodes PNG with zlib.
// Run with `npm run icons`; the output in public/icons is committed.

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x0e, 0x10, 0x16];
const ACCENT = [0xc6, 0xf4, 0x32];

// Shapes in a unit square (0..1), centered on 0.5/0.5.
const HEX = [[0.5, 0], [0.9, 0.25], [0.9, 0.75], [0.5, 1], [0.1, 0.75], [0.1, 0.25]];
const CHEVRON = [[0.5, 0.26], [0.74, 0.5], [0.74, 0.66], [0.5, 0.42], [0.26, 0.66], [0.26, 0.5]];
const CHEVRON_2 = CHEVRON.map(([x, y]) => [x, y + 0.2]);

function inside(poly, x, y) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** `scale` is how much of the canvas the badge fills (smaller for maskable icons). */
function render(size, scale) {
  const SS = 4;
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const toUnit = (v) => (v / size - 0.5) / scale + 0.5;
  for (let py = 0; py < size; py++) {
    const row = py * (size * 3 + 1);
    raw[row] = 0;
    for (let px = 0; px < size; px++) {
      let cover = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = toUnit(px + (sx + 0.5) / SS);
          const y = toUnit(py + (sy + 0.5) / SS);
          if (inside(HEX, x, y) && !inside(CHEVRON, x, y) && !inside(CHEVRON_2, x, y)) cover++;
        }
      }
      const a = cover / (SS * SS);
      for (let ch = 0; ch < 3; ch++) raw[row + 1 + px * 3 + ch] = Math.round(BG[ch] + (ACCENT[ch] - BG[ch]) * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
const files = [
  ['icon-192.png', 192, 0.72],
  ['icon-512.png', 512, 0.72],
  ['icon-maskable-512.png', 512, 0.52],
  ['apple-touch-icon.png', 180, 0.66],
];
for (const [name, size, scale] of files) {
  writeFileSync(new URL(name, out), render(size, scale));
  console.log(`wrote public/icons/${name}`);
}

const pts = (poly) => poly.map(([x, y]) => `${x * 100},${y * 100}`).join(' ');
writeFileSync(
  new URL('favicon.svg', out),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <polygon fill="#C6F432" points="${pts(HEX)}"/>
  <polygon fill="#0E1016" points="${pts(CHEVRON)}"/>
  <polygon fill="#0E1016" points="${pts(CHEVRON_2)}"/>
</svg>
`,
);
console.log('wrote public/icons/favicon.svg');
