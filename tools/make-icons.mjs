// アイコン3種(192/512/apple-touch-icon 180)をコードだけで生成してPNGに書き出す(Node、zlibのみ。外部素材・外部URLなし)。
// 使い方: app/ で `node tools/make-icons.mjs` → icons/icon-192.png, icons/icon-512.png, icons/apple-touch-icon.png
// 図柄: 暗い紫の地に金の盾と星（RPG風）。
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BG = [0x12, 0x10, 0x1a];
const BG2 = [0x2a, 0x22, 0x40];
const GOLD = [0xf2, 0xc1, 0x4e];
const SHIELD = [0x1e, 0x1b, 0x2b];
const SS = 4;

// 星（5角）の内外判定
function inStar(x, y, cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? R : r;
    pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
  }
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// 盾: 上は角丸の四角、下は尖り
function inShield(x, y, inset) {
  const x0 = 0.22 + inset, x1 = 0.78 - inset, y0 = 0.18 + inset, ymid = 0.52, ytip = 0.86 - inset * 1.4;
  if (y < y0 || y > ytip) return false;
  if (y <= ymid) return x >= x0 && x <= x1;
  const t = (y - ymid) / (ytip - ymid);
  const half = ((x1 - x0) / 2) * Math.sqrt(1 - t * t);
  return Math.abs(x - 0.5) <= half;
}

export function colorAt(x, y) {
  if (inStar(x, y, 0.5, 0.47, 0.2, 0.085)) return GOLD;
  if (inShield(x, y, 0.035)) return SHIELD;
  if (inShield(x, y, 0)) return GOLD;
  const d = Math.hypot(x - 0.5, y - 0.45);
  return d < 0.48 ? BG2.map((c, i) => Math.round(c + (BG[i] - c) * Math.min(1, d / 0.48))) : BG;
}
export function render(size) {
  const rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 3); // 先頭はフィルタ種別0
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = colorAt((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size);
        r += c[0]; g += c[1]; b += c[2];
      }
      const n = SS * SS;
      row[1 + px * 3] = Math.round(r / n); row[2 + px * 3] = Math.round(g / n); row[3 + px * 3] = Math.round(b / n);
    }
    rows.push(row);
  }
  return Buffer.concat(rows);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

export function encodePng(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(render(size), { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const outDir = new URL('../icons/', import.meta.url);
  mkdirSync(outDir, { recursive: true });
  for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
    const png = encodePng(size);
    writeFileSync(new URL(name, outDir), png);
    console.log(`${name} ${size}x${size} ${png.length} bytes`);
  }
}
