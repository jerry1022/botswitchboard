import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = dirname(dirname(fileURLToPath(import.meta.url)));

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length - 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    rgba.copy(raw, row + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function pixel(rgba, width, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width) return;
  const i = (y * width + x) * 4;
  rgba[i] = r;
  rgba[i + 1] = g;
  rgba[i + 2] = b;
  rgba[i + 3] = a;
}

function template(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const thick = Math.max(2, Math.round(size / 8));
  const inset = Math.round(size * 0.22);
  const mid = Math.floor(size / 2);
  for (let y = inset; y < size - inset; y += 1) {
    for (let x = mid - Math.floor(thick / 2); x < mid - Math.floor(thick / 2) + thick; x += 1) {
      pixel(rgba, size, x, y, 0, 0, 0, 255);
    }
  }
  for (let x = inset; x < size - inset; x += 1) {
    for (let y = mid - Math.floor(thick / 2); y < mid - Math.floor(thick / 2) + thick; y += 1) {
      pixel(rgba, size, x, y, 0, 0, 0, 255);
    }
  }
  return png(size, size, rgba);
}

function icon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = Math.round(size * 0.22);
  const thick = Math.max(4, Math.round(size / 10));
  const inset = Math.round(size * 0.28);
  const mid = Math.floor(size / 2);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x < radius ? radius - x : x >= size - radius ? x - (size - radius - 1) : 0;
      const dy = y < radius ? radius - y : y >= size - radius ? y - (size - radius - 1) : 0;
      if (dx * dx + dy * dy > radius * radius) continue;
      pixel(rgba, size, x, y, 240, 180, 41, 255);
    }
  }
  for (let y = inset; y < size - inset; y += 1) {
    for (let x = mid - Math.floor(thick / 2); x < mid - Math.floor(thick / 2) + thick; x += 1) {
      pixel(rgba, size, x, y, 26, 18, 3, 255);
    }
  }
  for (let x = inset; x < size - inset; x += 1) {
    for (let y = mid - Math.floor(thick / 2); y < mid - Math.floor(thick / 2) + thick; y += 1) {
      pixel(rgba, size, x, y, 26, 18, 3, 255);
    }
  }
  return png(size, size, rgba);
}

const assets = join(desktopDir, 'assets');
const build = join(desktopDir, 'build');
mkdirSync(assets, { recursive: true });
mkdirSync(build, { recursive: true });
writeFileSync(join(assets, 'trayTemplate.png'), template(16));
writeFileSync(join(assets, 'trayTemplate@2x.png'), template(32));
writeFileSync(join(assets, 'tray.png'), icon(16));
writeFileSync(join(assets, 'tray@2x.png'), icon(32));
writeFileSync(join(build, 'icon.png'), icon(512));
