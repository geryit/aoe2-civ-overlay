import { hueName } from './colors.js';

function borderHue(d, p) {
  const r = d[p], g = d[p + 1], b = d[p + 2];
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 90 || (max - min) / max < 0.4) return null;
  const dd = max - min;
  const h = max === r ? ((g - b) / dd) % 6 : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  return (h * 60 + 360) % 360;
}

const near = (a, b) => a != null && b != null && Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 28;

export function findBoxes(img, { yMax = 0.32 } = {}) {
  const { width: W, height: H, data } = img;
  const Lmin = Math.round(0.025 * H), Lmax = Math.round(0.038 * H);
  const Y = Math.min(H, Math.round(yMax * H));
  const dark = (x, y) => {
    const p = (y * W + x) * 4;
    return Math.max(data[p], data[p + 1], data[p + 2]) < 60;
  };
  const hue = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : borderHue(data, (y * W + x) * 4));
  const rowFrac = (y, x0, x1, c) => {
    let n = 0;
    for (let x = x0; x <= x1; x++) if (near(hue(x, y), c)) n++;
    return n / (x1 - x0 + 1);
  };
  const colorOf = (b) => {
    let r = 0, g = 0, bl = 0, n = 0;
    for (const yy of [b.y - 2, b.y + b.h + 1])
      for (let x = b.x; x < b.x + b.w; x++) {
        if (!near(hue(x, yy), b.hue)) continue;
        const p = (yy * W + x) * 4;
        r += data[p]; g += data[p + 1]; bl += data[p + 2]; n++;
      }
    const m = Math.max(r, g, bl) || 1;
    return hueName((r * 255) / m, (g * 255) / m, (bl * 255) / m);
  };
  const colFrac = (x, y0, y1, c) => {
    let n = 0;
    for (let y = y0; y <= y1; y++) if (near(hue(x, y), c)) n++;
    return n / (y1 - y0 + 1);
  };
  const verify = (x, y, w, h, c) => {
    if (x < 5 || y < 5 || x + w + 3 >= W || y + h + 3 >= H) return null;
    const edge = (f, ks) => {
      let k0 = null, best = 0, kb = ks[0];
      for (const k of ks) {
        const v = f(k);
        if (v > best) { best = v; kb = k; }
        if (k0 == null && v >= 0.7) k0 = k;
      }
      return { ok: best >= 0.7, at: k0 ?? kb, v: best };
    };
    const t = edge((yy) => rowFrac(yy, x, x + w - 1, c), [y - 1, y - 2, y - 3, y - 4]);
    const bo = edge((yy) => rowFrac(yy, x, x + w - 1, c), [y + h, y + h + 1, y + h + 2, y + h - 1]);
    const l = edge((xx) => colFrac(xx, y, y + h - 1, c), [x - 1, x - 2, x - 3]);
    const r = edge((xx) => colFrac(xx, y, y + h - 1, c), [x + w, x + w + 1, x + w + 2, x + w - 1]);
    if ([t, bo, l, r].filter((e) => e.ok).length < 3) return null;
    let top = t.at + 1, bottom = bo.at, left = l.at + 1, right = r.at;
    if (!t.ok) top = bottom - (right - left);
    if (!bo.ok) bottom = top + (right - left);
    if (!l.ok) left = right - (bottom - top);
    if (!r.ok) right = left + (bottom - top);
    const nw = right - left, nh = bottom - top;
    if (nw < Lmin || Math.abs(nw - nh) > 0.12 * nw) return null;
    let d = 0, n = 0;
    for (let yy = top + 1; yy < bottom - 1; yy += 2) for (let xx = left + 1; xx < right - 1; xx += 2) { n++; if (dark(xx, yy)) d++; }
    return d / n > 0.3 ? { x: left, y: top, w: nw, h: nh, hue: c } : null;
  };
  const boxes = [];
  for (let y = 2; y < Y; y++)
    for (let x = 2; x < W - Lmin; x++) {
      if (!dark(x, y)) continue;
      const c = hue(x - 1, y) ?? hue(x - 2, y) ?? hue(x - 3, y);
      if (c == null) continue;
      let top = 0;
      for (let k = 1; k <= 4; k++) top = Math.max(top, rowFrac(y - k, x, x + Lmin - 1, c));
      if (top < 0.6) continue;
      const yr = y + 2;
      let e = x, nd = 0;
      while (e - x < Lmax + 2 && !(near(hue(e + 1, yr), c) && near(hue(e + 2, yr), c))) { e++; if (dark(e, yr)) nd++; }
      const w = e - x + 1;
      if (w < Lmin || w > Lmax || nd / w < 0.5) continue;
      let bottom = -1;
      for (let yb = y + Math.round(w * 0.8); yb <= Math.min(H - 1, y + Math.round(w * 1.25)) && bottom < 0; yb++)
        if (rowFrac(yb, x, e, c) > 0.7) bottom = yb;
      if (bottom > 0 && Math.abs(bottom - y - w) <= 0.15 * w) {
        const v = verify(x, y, w, bottom - y, c);
        if (v) boxes.push(v);
      }
    }
  const out = [];
  const has = (x, y, w) => out.some((o) => Math.abs(o.x - x) < w / 2 && Math.abs(o.y - y) < w / 2);
  const queue = [...boxes];
  while (queue.length) {
    const b = queue.shift();
    if (has(b.x, b.y, b.w)) continue;
    out.push(b);
    const px = Math.round(b.w * 1.235), py = Math.round(b.w * 1.53);
    for (const [dx, dy] of [[px, 0], [-px, 0], [0, py], [0, -py]])
      for (let j = -2; j <= 2; j++) {
        const x = b.x + dx + (dy ? 0 : j), y = b.y + dy + (dy ? j : 0);
        if (has(x, y, b.w)) continue;
        const v = verify(x, y, b.w, b.h, b.hue);
        if (v && !has(v.x, v.y, v.w)) { queue.push(v); break; }
      }
  }
  return out.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, color: colorOf(b) }));
}

export const VEC_N = 24;

const masked = (x, y) => (y < VEC_N * 0.38 && x < VEC_N * 0.32) || (y > VEC_N * 0.58 && x > VEC_N * 0.4);

export function boxVector(img, b) {
  const { width: W, data } = img;
  const v = [];
  for (let gy = 0; gy < VEC_N; gy++)
    for (let gx = 0; gx < VEC_N; gx++) {
      if (masked(gx, gy)) continue;
      const x0 = b.x + (gx * b.w) / VEC_N, x1 = b.x + ((gx + 1) * b.w) / VEC_N;
      const y0 = b.y + (gy * b.h) / VEC_N, y1 = b.y + ((gy + 1) * b.h) / VEC_N;
      let s = 0, n = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++)
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const p = (y * W + x) * 4;
          s += 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
          n++;
        }
      v.push(s / n);
    }
  const m = v.reduce((a, c) => a + c, 0) / v.length;
  let norm = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; norm += v[i] * v[i]; }
  norm = Math.sqrt(norm) || 1;
  return Float32Array.from(v, (a) => a / norm);
}

export function prepareArmy(index, buffer) {
  const all = new Float32Array(buffer);
  const len = all.length / index.length;
  return index.map((t, i) => ({ ...t, v: all.subarray(i * len, (i + 1) * len) }));
}

export function classifyBox(img, box, templates) {
  const v = boxVector(img, box);
  let best = null, score = -1;
  for (const t of templates) {
    let s = 0;
    for (let i = 0; i < v.length; i++) s += v[i] * t.v[i];
    if (s > score) { score = s; best = t; }
  }
  return best ? { cls: best.cls, score } : null;
}

export const DIG_W = 7, DIG_H = 11;

function holes(set, rw, x0, y0, gw, gh) {
  const w = gw + 2, h = gh + 2;
  const ink = (x, y) => x > 0 && y > 0 && x <= gw && y <= gh && set.has((y0 + y - 1) * rw + x0 + x - 1);
  const seen = new Uint8Array(w * h);
  let count = 0;
  for (let i = 0; i < w * h; i++) {
    const sx = i % w, sy = (i / w) | 0;
    if (seen[i] || ink(sx, sy)) continue;
    let size = 0, border = false;
    const st = [i];
    seen[i] = 1;
    while (st.length) {
      const j = st.pop();
      const x = j % w, y = (j / w) | 0;
      size++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const k = ny * w + nx;
        if (!seen[k] && !ink(nx, ny)) { seen[k] = 1; st.push(k); }
      }
    }
    if (!border && size >= 2) count++;
  }
  return count;
}

export function countGlyphs(img, b) {
  const { width: W, data } = img;
  const rx = Math.round(b.x + 0.25 * b.w), ry = Math.round(b.y + 0.4 * b.h);
  const rw = Math.min(W - rx, Math.round(0.78 * b.w)), rh = Math.round(0.64 * b.h);
  const on = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) {
      const p = ((ry + y) * W + rx + x) * 4;
      on[y * rw + x] = Math.min(data[p], data[p + 1], data[p + 2]) > 175 ? 1 : 0;
    }
  const seen = new Uint8Array(rw * rh);
  const glyphs = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    const pix = [];
    let x0 = rw, y0 = rh, x1 = -1, y1 = -1;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop();
      pix.push(j);
      const x = j % rw, y = (j / rw) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const k of [j + 1, j - 1, j + rw, j - rw]) {
        if (k < 0 || k >= on.length || (Math.abs((k % rw) - x) > 1)) continue;
        if (on[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    const gh = y1 - y0 + 1, gw = x1 - x0 + 1;
    if (gh < 0.27 * b.h || gh > 0.5 * b.h || gw > 0.32 * b.h || y1 < rh - 0.22 * b.h || pix.length < gh * 1.2) continue;
    const set = new Set(pix);
    const bm = new Float32Array(DIG_W * DIG_H);
    for (let gy = 0; gy < DIG_H; gy++)
      for (let gx = 0; gx < DIG_W; gx++) {
        let n = 0, c = 0;
        for (let y = Math.floor(y0 + (gy * gh) / DIG_H); y < Math.ceil(y0 + ((gy + 1) * gh) / DIG_H); y++)
          for (let x = Math.floor(x0 + (gx * gw) / DIG_W); x < Math.ceil(x0 + ((gx + 1) * gw) / DIG_W); x++) { n++; if (set.has(y * rw + x)) c++; }
        bm[gy * DIG_W + gx] = n ? c / n : 0;
      }
    glyphs.push({ x: x0, w: gw, h: gh, aspect: gw / gh, bm, holes: holes(set, rw, x0, y0, gw, gh) });
  }
  glyphs.sort((a, b2) => a.x - b2.x);
  const lineH = Math.max(0, ...glyphs.map((g) => g.h));
  return glyphs.filter((g) => g.h >= lineH * 0.8);
}

export function readCount(glyphs, digits) {
  if (!glyphs.length || !digits) return null;
  let s = '';
  for (const g of glyphs) {
    let best = null, bd = Infinity;
    for (const d of digits) {
      let e = 0;
      for (let i = 0; i < g.bm.length; i++) e += (g.bm[i] - d.bm[i]) ** 2;
      e += (g.aspect - d.aspect) ** 2 * 20 + (d.holes != null && g.holes !== d.holes ? 4 : 0);
      if (e < bd) { bd = e; best = d; }
    }
    if (!best || bd > 12) return null;
    s += best.digit;
  }
  return s.length <= 3 ? +s : null;
}
