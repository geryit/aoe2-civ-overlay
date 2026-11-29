import sharp from 'sharp';
import fs from 'node:fs';

const crops = JSON.parse(fs.readFileSync('.scratch/army/agecrops.json', 'utf8'));
const exemplars = JSON.parse(fs.readFileSync('.scratch/army/ageexemplars.json', 'utf8'));
const N = 14;
const items = [];
for (const e of exemplars) {
  const c = crops[e.key];
  const rgba = await sharp(c.f).extract({ left: c.x, top: c.y, width: c.w, height: c.h }).ensureAlpha().raw().toBuffer();
  const small = await sharp(rgba, { raw: { width: c.w, height: c.h, channels: 4 } }).resize(N, N, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const v = Array.from(small);
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  let n = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; n += v[i] * v[i]; }
  n = Math.sqrt(n) || 1;
  items.push({ label: e.label, size: c.w, rgba, v: v.map((x) => x / n), n: e.n });
}
items.sort((a, b) => b.n - a.n);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const kept = [];
for (const it of items) if (!kept.some((k) => k.label === it.label && k.size === it.size && dot(k.v, it.v) > 0.95)) kept.push(it);
const index = [];
const chunks = [];
let offset = 0;
for (const k of kept) {
  index.push({ civ: k.label, size: k.size, offset });
  chunks.push(k.rgba);
  offset += k.rgba.length;
}
fs.writeFileSync('data/ages.bin', Buffer.concat(chunks));
fs.writeFileSync('data/ages.json', JSON.stringify(index));
const by = {};
for (const k of kept) by[k.label] = (by[k.label] || 0) + 1;
console.log(`age templates: ${kept.length} of ${items.length}`, JSON.stringify(by), `${offset} bytes`);
