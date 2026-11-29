import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const { version } = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
const files = [
  'manifest.json',
  'src', 'data',
  'assets', 'icons', 'vendor/tesseract',
];
for (const f of files) if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
fs.mkdirSync('dist', { recursive: true });
const out = `dist/aoe2-civ-overlay-${version}.zip`;
fs.rmSync(out, { force: true });
execFileSync('zip', ['-qr', '-X', out, ...files, '-x', '*.DS_Store']);
console.log(`${out} ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
