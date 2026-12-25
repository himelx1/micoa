#!/usr/bin/env node
/**
 * Generates the PWA icon set with zero dependencies.
 *
 * A tiny software rasteriser draws the Civica skyline (sky gradient, sun, three
 * blocks, window grid) into an RGBA buffer, which is then written out as PNG
 * using node:zlib for the compressed IDAT stream. Run `npm run icons`.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '../public/icons');
mkdirSync(outDir, { recursive: true });

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a, b, t) => a + (b - a) * t;

function drawIcon(size, { maskable = false } = {}) {
  const px = Buffer.alloc(size * size * 4);
  const set = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    px[i] = clamp(r, 0, 255);
    px[i + 1] = clamp(g, 0, 255);
    px[i + 2] = clamp(b, 0, 255);
    px[i + 3] = clamp(a, 0, 255);
  };
  const rect = (x0, y0, w, h, r, g, b) => {
    for (let y = Math.round(y0); y < Math.round(y0 + h); y++)
      for (let x = Math.round(x0); x < Math.round(x0 + w); x++) set(x, y, r, g, b);
  };

  // Sky gradient (top #1b2433 → horizon #2f4763) with a warm glow near the sun.
  for (let y = 0; y < size; y++) {
    const t = y / size;
    const r = mix(27, 74, t);
    const g = mix(36, 92, t);
    const b = mix(51, 122, t);
    for (let x = 0; x < size; x++) set(x, y, r, g, b);
  }

  const cx = size / 2;
  const sunX = maskable ? size * 0.66 : size * 0.7;
  const sunY = size * 0.3;
  const sunR = size * 0.12;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - sunX, y - sunY) / sunR;
      if (d < 1) {
        const glow = 1 - d;
        const i = (y * size + x) * 4;
        const k = glow * glow * 0.85;
        px[i] = clamp(px[i] + (255 - 214) * k + 214 * k * 0.2, 0, 255);
        px[i + 1] = clamp(mix(px[i + 1], 226, k), 0, 255);
        px[i + 2] = clamp(mix(px[i + 2], 152, k), 0, 255);
      }
    }
  }

  // Ground band.
  const groundY = size * 0.82;
  for (let y = Math.round(groundY); y < size; y++) {
    const t = (y - groundY) / (size - groundY);
    for (let x = 0; x < size; x++)
      set(x, y, mix(58, 39, t), mix(84, 56, t), mix(66, 44, t));
  }

  const baseY = groundY + size * 0.01;
  const block = (bx, bw, bh, color, windowColor) => {
    const x0 = cx + bx * size;
    const y0 = baseY - bh * size;
    rect(x0, y0, bw * size, bh * size + 1, ...color);
    // window grid
    const cols = Math.max(2, Math.round(bw * 9));
    const rows = Math.max(2, Math.round(bh * 12));
    const padX = (bw * size) / (cols * 2);
    const padY = (bh * size) / (rows * 2);
    const ww = Math.max(1, size * 0.012);
    const wh = Math.max(1, size * 0.012);
    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols; c += 2) {
        const wx = x0 + padX + (c * (bw * size)) / cols;
        const wy = y0 + padY + (r * (bh * size)) / rows;
        rect(wx, wy, ww, wh, ...windowColor);
      }
    }
  };

  // Distant blocks + foreground towers.
  block(-0.29, 0.13, 0.2, [86, 104, 128], [140, 168, 200]);
  block(0.16, 0.15, 0.16, [86, 104, 128], [140, 168, 200]);
  block(-0.13, 0.15, 0.34, [232, 163, 61], [40, 44, 56]);
  block(0.04, 0.17, 0.46, [99, 198, 164], [26, 52, 46]);
  block(-0.03, 0.04, 0.52, [232, 238, 248], [120, 150, 180]);

  // Vignette + rounded corner mask (non-maskable icons only).
  if (!maskable) {
    const radius = size * 0.19;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = Math.max(0, radius - x, x - (size - 1 - radius));
        const dy = Math.max(0, radius - y, y - (size - 1 - radius));
        const dist = Math.hypot(dx, dy);
        if (dist > radius) {
          const i = (y * size + x) * 4;
          px[i + 3] = 0;
        } else if (dist > radius - 2) {
          const i = (y * size + x) * 4;
          px[i + 3] = Math.round(((radius - dist) / 2) * 255);
        }
      }
    }
  }

  return encodePng(size, size, px);
}

const jobs = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['icon-maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, {}],
];

for (const [name, size, opts] of jobs) {
  writeFileSync(resolve(outDir, name), drawIcon(size, opts));
  console.log(`icons/${name}  ${size}×${size}`);
}
