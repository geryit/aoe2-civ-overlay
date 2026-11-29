import { hueName } from './colors.js';

function borderHue(d, p, minV = 90, minS = 0.4) {
  const r = d[p], g = d[p + 1], b = d[p + 2];
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < minV || (max - min) / max < minS) return null;
  const dd = max - min;
  const h = max === r ? ((g - b) / dd) % 6 : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  return (h * 60 + 360) % 360;
}

const near = (a, b) => a != null && b != null && Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 28;

export function findBoxes(img, { yMax = 0.32, minV = 90, minS = 0.4 } = {}) {
  const { width: W, height: H, data } = img;
  const Lmin = Math.round(0.025 * H), Lmax = Math.round(0.038 * H);
  const Y = Math.min(H, Math.round(yMax * H));
  const dark = (x, y) => {
    const p = (y * W + x) * 4;
    return Math.max(data[p], data[p + 1], data[p + 2]) < 60;
  };
  const hue = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : borderHue(data, (y * W + x) * 4, minV, minS));
  const rowFrac = (y, x0, x1, c) => {
    let n = 0;
    for (let x = x0; x <= x1; x++) if (near(hue(x, y), c)) n++;
    return n / (x1 - x0 + 1);
  };
  const colorOf = (b) => {
    let r = 0, g = 0, bl = 0, n = 0;
    for (const yy of [b.y - 2, b.y - 1, b.y, b.y + b.h - 1, b.y + b.h, b.y + b.h + 1])
      for (let x = b.x; x < b.x + b.w; x++) {
        if (!near(hue(x, yy), b.hue)) continue;
        const p = (yy * W + x) * 4;
        r += data[p]; g += data[p + 1]; bl += data[p + 2]; n++;
      }
    const m = Math.max(r, g, bl) || 1;
    b.rgb = n ? [r / n, g / n, bl / n] : null;
    return hueName((r * 255) / m, (g * 255) / m, (bl * 255) / m);
  };
  const colFrac = (x, y0, y1, c) => {
    let n = 0;
    for (let y = y0; y <= y1; y++) if (near(hue(x, y), c)) n++;
    return n / (y1 - y0 + 1);
  };
  const verify = (x, y, w, h, c) => {
    if (x < 8 || y < 6 || x + w + 6 >= W || y + h + 6 >= H) return null;
    const cands = (f, ks) => ks.map((k) => ({ at: k, v: f(k) })).filter((e) => e.v >= 0.6);
    const rows = (ks) => cands((yy) => rowFrac(yy, x + 2, x + w - 3, c), ks);
    const cols = (ks, y0, y1) => cands((xx) => colFrac(xx, y0, y1, c), ks);
    const range = (a, b2) => Array.from({ length: Math.abs(b2 - a) + 1 }, (_, i) => (a < b2 ? a + i : a - i));
    const T = rows(range(y - 1, y - 6)), B = rows(range(y + h - 3, y + h + 4));
    let best = null;
    const tops = T.length ? T : [null], bots = B.length ? B : [null];
    for (const t of tops) for (const bo of bots) {
      if (!t && !bo) continue;
      const y0 = t ? t.at + 1 : null, y1 = bo ? bo.at : null;
      const hh = y0 != null && y1 != null ? y1 - y0 : null;
      if (hh != null && (hh < Lmin || hh > Lmax + 2)) continue;
      const cy0 = y0 ?? y1 - w, cy1 = y1 ?? y0 + w;
      const L = cols(range(x - 1, x - 7), cy0 + 2, cy1 - 3), R = cols(range(x + w - 3, x + w + 5), cy0 + 2, cy1 - 3);
      for (const l of L.length ? L : [null]) for (const r of R.length ? R : [null]) {
        const n = [t, bo, l, r].filter(Boolean);
        if (n.length < 3) continue;
        const x0 = l ? l.at + 1 : null, x1 = r ? r.at : null;
        const ww = x0 != null && x1 != null ? x1 - x0 : null;
        const side = ww ?? hh;
        if (side < Lmin || side > Lmax + 2) continue;
        const skew = ww != null && hh != null ? Math.abs(ww - hh) : 0;
        if (skew > 0.12 * side) continue;
        const score = n.length * 2 + n.reduce((a2, e) => a2 + e.v, 0) - skew * 0.15 - (ww ?? hh) * 0.06;
        if (!best || score > best.score) best = { score, x0: x0 ?? x1 - side, y0: y0 ?? y1 - side, x1: x1 ?? x0 + side, y1: y1 ?? y0 + side, ev: [t?.v || 0, bo?.v || 0, l?.v || 0, r?.v || 0] };
      }
    }
    if (!best) return null;
    let d = 0, n = 0;
    for (let yy = best.y0 + 1; yy < best.y1 - 1; yy += 2) for (let xx = best.x0 + 1; xx < best.x1 - 1; xx += 2) { n++; if (dark(xx, yy)) d++; }
    return d / n > 0.3 ? { x: best.x0, y: best.y0, w: best.x1 - best.x0, h: best.y1 - best.y0, hue: c, ev: best.ev } : null;
  };
  const boxes = [];
  const tryBox = (x, e, y, c) => {
    const w = e - x + 1;
    if (w < Lmin || w > Lmax) return;
    let bottom = -1;
    for (let yb = y + Math.round(w * 0.8); yb <= Math.min(H - 1, y + Math.round(w * 1.25)) && bottom < 0; yb++)
      if (rowFrac(yb, x, e, c) > 0.7) bottom = yb;
    if (bottom > 0 && Math.abs(bottom - y - w) <= 0.15 * w) {
      const v = verify(x, y, w, bottom - y, c);
      if (v) boxes.push(v);
    }
  };
  const topOk = (x0, x1, y, c) => {
    let top = 0;
    for (let k = 1; k <= 4; k++) top = Math.max(top, rowFrac(y - k, x0, x1, c));
    return top >= 0.6;
  };
  const guess = Math.round(0.0315 * H);
  for (let y = Math.round(0.035 * H); y < Y; y++)
    for (let x = 3; x < W - 3; x++) {
      if (!dark(x, y)) continue;
      const c = hue(x - 1, y) ?? hue(x - 2, y) ?? hue(x - 3, y);
      if (c != null && x < W - Lmin && topOk(x, x + Lmin - 1, y, c)) {
        const yr = y + 2;
        let e = x, nd = 0;
        while (e - x < Lmax + 2 && !(near(hue(e + 1, yr), c) && near(hue(e + 2, yr), c))) { e++; if (dark(e, yr)) nd++; }
        if (nd / (e - x + 1) >= 0.5) tryBox(x, e, y, c);
        continue;
      }
      const cr = hue(x + 1, y) ?? hue(x + 2, y) ?? hue(x + 3, y);
      if (cr == null || x < Lmin || !topOk(x - Lmin + 1, x, y, cr)) continue;
      const yr = y + 2;
      let s0 = x;
      while (x - s0 < Lmax + 2 && !(near(hue(s0 - 1, yr), cr) && near(hue(s0 - 2, yr), cr))) s0--;
      if (x - s0 > Lmax) s0 = x - guess + 1;
      tryBox(s0, x, y, cr);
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
  const med = (a) => a.slice().sort((p, q) => p - q)[a.length >> 1];
  if (!out.length) return [];
  const S = Math.round(med(out.map((b) => (b.w + b.h) / 2)));
  const kept = out.filter((b) => Math.abs(b.w - S) <= 0.2 * S && Math.abs(b.h - S) <= 0.2 * S);
  const rowsOf = [];
  for (const b of kept.sort((p, q) => p.y - q.y)) {
    const r = rowsOf.find((r2) => Math.abs(r2[0].y - b.y) < S / 3);
    if (r) r.push(b); else rowsOf.push([b]);
  }
  const looksBox = (x, y, c) => {
    if (x < 3 || x + S + 3 >= W || y < 3 || y + S + 3 >= H) return false;
    const t = Math.max(rowFrac(y - 1, x + 2, x + S - 3, c), rowFrac(y, x + 2, x + S - 3, c), rowFrac(y - 2, x + 2, x + S - 3, c));
    const bo = Math.max(rowFrac(y + S - 1, x + 2, x + S - 3, c), rowFrac(y + S, x + 2, x + S - 3, c), rowFrac(y + S + 1, x + 2, x + S - 3, c));
    if (t < 0.6 || bo < 0.6) return false;
    let d = 0, n = 0;
    for (let yy = y + 3; yy < y + S - 3; yy += 2) for (let xx = x + 3; xx < x + S - 3; xx += 2) { n++; if (dark(xx, yy)) d++; }
    return d / n > 0.12;
  };
  const res = [];
  for (const r of rowsOf) {
    const y = Math.round(med(r.map((b) => b.y + b.h / 2)) - S / 2);
    const xs = r.map((b) => ({ x: b.x + b.w / 2 - S / 2, b })).sort((p, q) => p.x - q.x);
    const diffs = [];
    for (let i = 1; i < xs.length; i++) {
      const d = xs[i].x - xs[i - 1].x;
      for (let k = 1; k <= 3; k++) if (d / k >= 1.05 * S && d / k <= 1.35 * S) { diffs.push(d / k); break; }
    }
    const P = diffs.length ? med(diffs) : Math.round(S * 1.17);
    const chains = [];
    for (const e of xs) {
      const c = chains[chains.length - 1];
      if (c && e.x - c[c.length - 1].x < P * 3.5 && near(e.b.hue, c[0].b.hue)) c.push(e); else chains.push([e]);
    }
    for (const c of chains) {
      if (c.length === 1 && chains.some((o) => o.length > 1)) continue;
      const ks = c.map((e) => Math.round((e.x - c[0].x) / P));
      const x0 = med(c.map((e, i) => e.x - ks[i] * P));
      const hue0 = c[0].b.hue;
      const kmax = ks[ks.length - 1];
      const slots = new Set(ks);
      for (let k = -1; k <= kmax + 1; k++) {
        const x = Math.round(x0 + k * P);
        if (slots.has(k)) {
          const e = c[ks.indexOf(k)];
          res.push({ x, y, w: S, h: S, color: colorOf(e.b), rgb: e.b.rgb, real: true });
        } else if (looksBox(x, y, hue0)) {
          const nb = { x, y, w: S, h: S, hue: hue0 };
          res.push({ x, y, w: S, h: S, color: colorOf(nb), rgb: nb.rgb });
        }
      }
    }
  }
  const final = [];
  for (const b of res.sort((p, q) => (q.real ? 1 : 0) - (p.real ? 1 : 0)))
    if (!final.some((o) => Math.abs(o.x - b.x) < S / 2 && Math.abs(o.y - b.y) < S / 2)) final.push(b);
  return final.map(({ real, ...b }) => b);
}

export const VEC_N = 24;

const masked = (x, y) => (y < VEC_N * 0.38 && x < VEC_N * 0.32) || (y > VEC_N * 0.58 && x > VEC_N * 0.4);

export const VEC_INSET = 1;

export function rgbaVector(data, W, H, x0b, y0b, w, h) {
  const v = [];
  for (let gy = 0; gy < VEC_N; gy++)
    for (let gx = 0; gx < VEC_N; gx++) {
      if (masked(gx, gy)) continue;
      const x0 = x0b + (gx * w) / VEC_N, x1 = x0b + ((gx + 1) * w) / VEC_N;
      const y0 = y0b + (gy * h) / VEC_N, y1 = y0b + ((gy + 1) * h) / VEC_N;
      let s = 0, n = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++)
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const p = (y * W + x) * 4;
          s += Math.max(data[p], data[p + 1], data[p + 2]);
          n++;
        }
      v.push(n ? s / n : 0);
    }
  const m = v.reduce((a, c) => a + c, 0) / v.length;
  let norm = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; norm += v[i] * v[i]; }
  norm = Math.sqrt(norm) || 1;
  return Float32Array.from(v, (a) => a / norm);
}

export function boxVector(img, b) {
  return rgbaVector(img.data, img.width, img.height, b.x + VEC_INSET, b.y + VEC_INSET, b.w - 2 * VEC_INSET, b.h - 2 * VEC_INSET);
}

export function prepareArmy(index, buffer) {
  const all = new Float32Array(buffer);
  const len = all.length / index.length;
  return index.map((t, i) => ({ ...t, v: all.subarray(i * len, (i + 1) * len) }));
}

const SHIFTS = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1]];

export function classifyBox(img, box, templates, allowed = null, k = 5) {
  const r = classifyOnce(img, box, templates, allowed, k);
  if (!allowed || (r && r.score >= 0.9)) return r;
  const free = classifyOnce(img, box, templates, null, k);
  return free && free.score >= 0.92 && (!r || free.score - r.score >= 0.1) ? { ...free, converted: true } : r;
}

function classifyOnce(img, box, templates, allowed, k) {
  const vecs = SHIFTS.map(([dx, dy]) => boxVector(img, { ...box, x: box.x + dx, y: box.y + dy }));
  const top = [];
  for (const t of templates) {
    if (allowed && !allowed(t)) continue;
    let best = -1;
    for (const v of vecs) {
      let s2 = 0;
      for (let i = 0; i < v.length; i++) s2 += v[i] * t.v[i];
      if (s2 > best) best = s2;
    }
    if (top.length < k || best > top[top.length - 1].s) {
      top.push({ t, s: best });
      top.sort((p, q) => q.s - p.s);
      if (top.length > k) top.pop();
    }
  }
  if (!top.length) return null;
  const votes = new Map();
  for (const { t, s: sc } of top) if (sc >= top[0].s - 0.08) votes.set(t.unit, (votes.get(t.unit) || 0) + sc);
  const [unit] = [...votes.entries()].sort((p, q) => q[1] - p[1])[0];
  const best = top.find((x) => x.t.unit === unit);
  return { unit, cls: best.t.cls, icon: best.t.icon, score: best.s };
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

export function countGlyphs(img, b, thr = 175) {
  const { width: W, data } = img;
  const rx = Math.round(b.x + 0.25 * b.w), ry = Math.round(b.y + 0.4 * b.h);
  const rw = Math.min(W - rx, Math.round(0.9 * b.w)), rh = Math.min(img.height - ry, Math.round(0.75 * b.h));
  const on = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) {
      const p = ((ry + y) * W + rx + x) * 4;
      on[y * rw + x] = Math.min(data[p], data[p + 1], data[p + 2]) > thr ? 1 : 0;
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
    if (gh < 0.27 * b.h || gh > 0.5 * b.h || gw > 0.32 * b.h || y1 < 0.45 * b.h || pix.length < gh * 1.2) continue;
    const set = new Set(pix);
    const bm = new Float32Array(DIG_W * DIG_H);
    for (let gy = 0; gy < DIG_H; gy++)
      for (let gx = 0; gx < DIG_W; gx++) {
        let n = 0, c = 0;
        for (let y = Math.floor(y0 + (gy * gh) / DIG_H); y < Math.ceil(y0 + ((gy + 1) * gh) / DIG_H); y++)
          for (let x = Math.floor(x0 + (gx * gw) / DIG_W); x < Math.ceil(x0 + ((gx + 1) * gw) / DIG_W); x++) { n++; if (set.has(y * rw + x)) c++; }
        bm[gy * DIG_W + gx] = n ? c / n : 0;
      }
    glyphs.push({ x: x0, w: gw, h: gh, y1, aspect: gw / gh, bm, holes: holes(set, rw, x0, y0, gw, gh) });
  }
  glyphs.sort((a, b2) => a.x - b2.x);
  const lineH = Math.max(0, ...glyphs.map((g) => g.h));
  const base = Math.max(0, ...glyphs.map((g) => g.y1));
  const tall = glyphs.filter((g) => g.h >= lineH * 0.8 && base - g.y1 <= 0.12 * b.h);
  const run = tall.length ? [tall[tall.length - 1]] : [];
  for (let i = tall.length - 2; i >= 0; i--) {
    if (run[0].x - (tall[i].x + tall[i].w) > lineH * 0.5) break;
    run.unshift(tall[i]);
  }
  return run;
}

export function readBoxCount(img, b, digits) {
  const votes = new Map();
  for (const thr of [110, 125, 140, 160, 175, 205]) {
    const n = readCount(countGlyphs(img, b, thr), digits);
    if (n != null) votes.set(n, (votes.get(n) || 0) + 1);
  }
  let best = null, bv = 0;
  for (const [n, v] of votes) if (v > bv || (v === bv && String(n).length > String(best).length)) { best = n; bv = v; }
  return best;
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
