import fs from 'node:fs';

const ex = JSON.parse(fs.readFileSync('.scratch/army/listex.json', 'utf8'));
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const kept = [];
for (const e of ex) if (!kept.some((k) => k.age === e.age && dot(k.v, e.v) > 0.97)) kept.push(e);
const L = kept[0].v.length;
const v = new Float32Array(kept.length * L);
kept.forEach((e, i) => v.set(e.v, i * L));
fs.writeFileSync('data/listages.json', JSON.stringify(kept.map((e) => ({ age: e.age }))));
fs.writeFileSync('data/listages.bin', Buffer.from(v.buffer));
const by = {};
for (const e of kept) by[e.age] = (by[e.age] || 0) + 1;
console.log(`list age templates: ${kept.length} of ${ex.length}`, JSON.stringify(by));
