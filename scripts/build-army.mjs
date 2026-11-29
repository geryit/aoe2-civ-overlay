import fs from 'node:fs';

const meta = JSON.parse(fs.readFileSync('.scratch/army/crops/meta.json', 'utf8'));
const labels = JSON.parse(fs.readFileSync('.scratch/army/labels.json', 'utf8'));

const files = Object.keys(labels).filter((f) => meta[f]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const keep = files.filter((f) => {
  let best = null, bs = -1;
  for (const g of files) {
    if (g === f || meta[g].frame === meta[f].frame) continue;
    const s = dot(meta[f].v, meta[g].v);
    if (s > bs) { bs = s; best = g; }
  }
  return !best || labels[best] === labels[f] || bs < 0.6;
});
const index = keep.map((f) => ({ cls: labels[f] }));
const vecs = keep.flatMap((f) => meta[f].v);
fs.writeFileSync('data/army.json', JSON.stringify(index));
fs.writeFileSync('data/army.bin', Buffer.from(new Float32Array(vecs).buffer));
const byCls = {};
for (const t of index) byCls[t.cls] = (byCls[t.cls] || 0) + 1;
console.log(`${keep.length}/${files.length} templates kept`, JSON.stringify(byCls));
