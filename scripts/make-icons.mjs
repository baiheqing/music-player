/**
 * Generates the tray and app icons as PNGs, with no image dependency.
 *
 * The mark is a record: an amber disc, a darker groove ring, a dark label
 * area and a transparent spindle hole. Coverage is supersampled 3x3 so the
 * edges stay smooth when Windows scales 32px down to 16px.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const AMBER = [232, 162, 76];
const GROOVE = [172, 108, 38];
const LABEL = [26, 18, 6];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/** One point of the mark, in device pixels. Returns null fully outside the disc. */
function sampleDisc(size, x, y) {
  const center = size / 2;
  const distance = Math.hypot(x - center, y - center);
  const outer = size * 0.47;
  const disc = clamp01(0.5 + (outer - distance));
  if (disc <= 0) return null;

  const label = size * 0.215;
  const grooveInner = size * 0.315;
  const grooveOuter = size * 0.35;
  const hole = size * 0.042;

  const alpha = disc * clamp01(0.5 + (distance - hole));
  if (alpha <= 0) return null;

  let color = AMBER;
  if (distance < label) color = LABEL;
  else if (distance >= grooveInner && distance <= grooveOuter) color = GROOVE;

  return { color, alpha };
}

function drawDisc(size) {
  const rgba = Buffer.alloc(size * size * 4, 0);
  const steps = [-1 / 3, 0, 1 / 3];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let alphaSum = 0;

      for (const dy of steps) {
        for (const dx of steps) {
          const point = sampleDisc(size, x + 0.5 + dx, y + 0.5 + dy);
          if (!point) continue;
          const weight = point.alpha;
          r += point.color[0] * weight;
          g += point.color[1] * weight;
          b += point.color[2] * weight;
          alphaSum += weight;
        }
      }

      if (alphaSum <= 0) continue;
      const offset = (y * size + x) * 4;
      rgba[offset] = Math.round(r / alphaSum);
      rgba[offset + 1] = Math.round(g / alphaSum);
      rgba[offset + 2] = Math.round(b / alphaSum);
      rgba[offset + 3] = Math.round((alphaSum / 9) * 255);
    }
  }

  return rgba;
}

const outDir = path.join(ROOT, 'resources');
mkdirSync(outDir, { recursive: true });

for (const [name, size] of [
  ['tray.png', 32],
  ['icon.png', 256],
]) {
  const file = path.join(outDir, name);
  writeFileSync(file, encodePng(size, drawDisc(size)));
  console.log(`[icons] ${path.relative(ROOT, file)} (${size}x${size})`);
}
