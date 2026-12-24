'use strict';
// Generates assets/icon.png (256x256 vinyl record) without external dependencies.
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const N = 256;
const SS = 3;
const px = Buffer.alloc(N * N * 4);

function sample(x, y) {
  const dx = x - N / 2;
  const dy = y - N / 2;
  const r = Math.sqrt(dx * dx + dy * dy) / (N / 2);
  if (r > 0.96) return [0, 0, 0, 0];
  if (r < 0.04) return [10, 10, 12, 255];
  if (r < 0.36) return [232, 163, 61, 255];
  if (r < 0.39) return [40, 28, 12, 255];
  let g = 20 + ((Math.floor(r * 120) % 2) ? 6 : 0);
  const a = Math.atan2(dy, dx);
  g += Math.max(0, Math.cos(a * 2 - 0.8)) ** 12 * 40 * (r > 0.4 ? 1 : 0);
  return [g, g, g + 3, 255];
}

for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++)
      for (let sx = 0; sx < SS; sx++) {
        const c = sample(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
        r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
      }
    const o = (y * N + x) * 4;
    if (a > 0) {
      px[o] = r / a; px[o + 1] = g / a; px[o + 2] = b / a; px[o + 3] = a / (SS * SS);
    }
  }
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0);
ihdr.writeUInt32BE(N, 4);
ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0;
  px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4);
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'assets', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('written', out, png.length, 'bytes');
