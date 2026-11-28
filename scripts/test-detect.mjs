import sharp from 'sharp';
import fs from 'node:fs';
import { FRAME_H, prepareTemplates, detect, recheck } from '../src/detector.js';
import { groupTeams } from '../src/teams.js';

const file = process.argv[2] || 'ref/sample.webp';
const index = JSON.parse(fs.readFileSync('data/templates.json', 'utf8'));
const templates = prepareTemplates(index, fs.readFileSync('data/templates.bin'));
const meta = await sharp(file).metadata();
const width = Math.round((meta.width * FRAME_H) / meta.height);
const data = await sharp(file).ensureAlpha().resize(width, FRAME_H, { fit: 'fill' }).raw().toBuffer();
const t0 = performance.now();
const found = detect({ width, height: FRAME_H, data }, templates, { ...(process.env.SIZES ? { sizes: process.env.SIZES.split(',').map(Number) } : {}), ...(process.env.YMAX ? { yRange: [0, Number(process.env.YMAX)] } : {}) });
console.log(`${file}: ${found.length} detections in ${Math.round(performance.now() - t0)} ms`);
for (const f of found) console.log(f.civ.padEnd(12), 'score', f.score, 'margin', f.margin, 'at', Math.round(f.x * meta.width), Math.round(f.y * meta.height), 'size', Math.round(f.size * meta.height));
const t1 = performance.now();
const again = recheck({ width, height: FRAME_H, data }, templates, found);
console.log(`recheck: ${again.map((d) => (d ? d.civ : '-')).join(',')} in ${Math.round(performance.now() - t1)} ms`);
console.log('teams:', JSON.stringify(groupTeams(found)?.map((t) => t.map((d) => d.civ))));
