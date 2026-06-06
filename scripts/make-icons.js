// Generates the extension's PNG icons (no external dependencies).
// Draws a rounded green square with a white horizontal bar ("clear" mark).
// Run: npm run icons

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const OUT_DIR = path.join(__dirname, "..", "src", "icons");
const SIZES = [16, 48, 128];
const BG = [76, 175, 80]; // green (matches the options page theme)
const FG = [255, 255, 255]; // white bar

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
  }
  return (~c) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function buildPixels(size) {
  const radius = Math.round(size * 0.2);
  const barH = Math.max(2, Math.round(size * 0.14));
  const barInset = Math.round(size * 0.24);
  const barTop = Math.round((size - barH) / 2);

  // raw scanlines: each row is [filter=0, RGBA * width]
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type none
    for (let x = 0; x < size; x++) {
      const inside = insideRounded(x, y, size, radius);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (inside) {
        const isBar =
          y >= barTop &&
          y < barTop + barH &&
          x >= barInset &&
          x < size - barInset;
        [r, g, b] = isBar ? FG : BG;
        a = 255;
      }
      const off = rowStart + 1 + x * 4;
      raw[off] = r;
      raw[off + 1] = g;
      raw[off + 2] = b;
      raw[off + 3] = a;
    }
  }
  return raw;
}

function insideRounded(x, y, size, radius) {
  const minX = radius;
  const maxX = size - radius - 1;
  const minY = radius;
  const maxY = size - radius - 1;
  // corners
  if (x < minX && y < minY) return dist(x, y, minX, minY) <= radius;
  if (x > maxX && y < minY) return dist(x, y, maxX, minY) <= radius;
  if (x < minX && y > maxY) return dist(x, y, minX, maxY) <= radius;
  if (x > maxX && y > maxY) return dist(x, y, maxX, maxY) <= radius;
  return true;
}

function dist(x, y, cx, cy) {
  return Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
}

function makePng(size) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const idat = zlib.deflateSync(buildPixels(size));
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const file = path.join(OUT_DIR, `icon${size}.png`);
  fs.writeFileSync(file, makePng(size));
  console.log(`wrote ${file}`);
}
