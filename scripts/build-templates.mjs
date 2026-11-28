import sharp from 'sharp';
import fs from 'node:fs';
import { TEMPLATE_SIZES } from '../src/detector.js';

const civs = JSON.parse(fs.readFileSync('data/civs.json', 'utf8')).map((c) => c.id);
const index = [];
const chunks = [];
let offset = 0;
for (const id of civs) {
  const src = `assets/emblems/${id}.png`;
  for (const size of TEMPLATE_SIZES) {
    const buf = await sharp(src).ensureAlpha().resize(size, size, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer();
    index.push({ civ: id, size, offset });
    chunks.push(buf);
    offset += buf.length;
  }
}
fs.writeFileSync('data/templates.bin', Buffer.concat(chunks));
fs.writeFileSync('data/templates.json', JSON.stringify(index));
console.log(`templates: ${civs.length} civs x ${TEMPLATE_SIZES.length} sizes, ${offset} bytes`);
