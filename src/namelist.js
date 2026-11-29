import { hueName } from './colors.js';

const CONTRAST = {
  blue: (r, g, b) => b - (r + g) / 2,
  red: (r, g, b) => r - (g + b) / 2,
  green: (r, g, b) => g - (r + b) / 2,
  yellow: (r, g, b) => (r + g) / 2 - b,
  cyan: (r, g, b) => (g + b) / 2 - r,
  purple: (r, g, b) => (r + b) / 2 - g,
  orange: (r, g, b) => r - b,
};

export function colorTextLines(img, colors, { x0 = 0.6, y0 = 0.3, y1 = 0.98 } = {}) {
  const { width: W, height: H, data } = img;
  const X0 = Math.round(W * x0), Y0 = Math.round(H * y0), Y1 = Math.round(H * y1);
  const want = new Set(colors);
  const rw = W - X0, rh = Y1 - Y0;
  const cls = new Array(rw * rh);
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) {
      const p = ((Y0 + y) * W + X0 + x) * 4;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < 120 || (mx - mn) / mx < 0.3) continue;
      const c = hueName(r, g, b);
      if (c && want.has(c) && CONTRAST[c](r, g, b) >= 45) cls[y * rw + x] = c;
    }
  const lines = [];
  for (const c of want) {
    const rows = new Uint16Array(rh);
    for (let y = 0; y < rh; y++) {
      let n = 0;
      for (let x = 0; x < rw; x++) if (cls[y * rw + x] === c) n++;
      rows[y] = n;
    }
    let y = 0;
    while (y < rh) {
      if (rows[y] < 4) { y++; continue; }
      let e = y;
      while (e + 1 < rh && rows[e + 1] >= 4) e++;
      const h = e - y + 1;
      if (h >= Math.round(H * 0.008) && h <= Math.round(H * 0.035)) {
        const cols = new Uint16Array(rw);
        for (let yy = y; yy <= e; yy++) for (let x = 0; x < rw; x++) if (cls[yy * rw + x] === c) cols[x]++;
        let x = 0;
        while (x < rw) {
          if (!cols[x]) { x++; continue; }
          let xe = x, gap = 0;
          for (let k = x + 1; k < rw; k++) {
            if (cols[k]) { xe = k; gap = 0; } else if (++gap > h * 1.6) break;
          }
          const w = xe - x + 1;
          let ink = 0;
          for (let k = x; k <= xe; k++) ink += cols[k];
          if (w >= h * 2.5 && ink / (w * h) > 0.12)
            lines.push({ color: c, x: X0 + x, y: Y0 + y, w, h });
          x = xe + 1;
        }
      }
      y = e + 1;
    }
  }
  return lines;
}

function otsu(vals) {
  const hist = new Array(256).fill(0);
  for (const v of vals) hist[v]++;
  const n = vals.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = n - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; th = t; }
  }
  return th;
}

export function lineBitmap(img, line, color, pad = 4, mode = 'contrast') {
  const { width: W, height: H, data } = img;
  const x0 = Math.max(0, line.x - pad), y0 = Math.max(0, line.y - pad);
  const x1 = Math.min(W, line.x + line.w + pad), y1 = Math.min(H, line.y + line.h + pad);
  const w = x1 - x0, h = y1 - y0;
  if (mode === 'gray' || mode === 'bright') {
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = ((y0 + y) * W + x0 + x) * 4;
        const v = Math.max(data[p], data[p + 1], data[p + 2]);
        const q = (y * w + x) * 4;
        out[q] = out[q + 1] = out[q + 2] = mode === 'gray' ? 255 - v : v >= 190 ? 0 : 255;
        out[q + 3] = 255;
      }
    return { width: w, height: h, data: out, x: x0, y: y0 };
  }
  const f = CONTRAST[color] || ((r, g, b) => Math.max(r, g, b));
  const vals = new Uint8Array(w * h);
  const bright = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = ((y0 + y) * W + x0 + x) * 4;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      vals[y * w + x] = Math.max(0, Math.min(255, Math.round(f(r, g, b) + 128)));
      bright[y * w + x] = Math.max(r, g, b) >= 110 ? 1 : 0;
    }
  const th = Math.max(150, otsu(vals));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const on = vals[i] > th && bright[i];
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = on ? 0 : 255;
    out[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data: out, x: x0, y: y0 };
}

export function parseListName(text) {
  const t0 = text.replace(/[\u2018\u2019`'"®©]/g, '').replace(/\s+/g, ' ').trim();
  if (!/[(\[{]\s*\d{3,4}\s*[)\]}]|[:;]\s*[\dOo]{2,}/.test(t0)) return null;
  const m = t0.match(/^(.*?)\s*(?:[(\[{]\s*(\d{3,4})\s*[)\]}])?\s*[:;]/) || t0.match(/^(.*?)\s*[(\[{]\s*(\d{3,4})/);
  if (!m) return null;
  let name = m[1].trim();
  name = name.replace(/^(?:\S{1,3}\s+)+(?=\S{3,})/, '').trim();
  if (name.length < 2) return null;
  return { name, elo: m[2] ? +m[2] : null };
}
