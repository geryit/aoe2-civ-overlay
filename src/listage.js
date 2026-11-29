const N = 12;

function integralRGB(img, x0, y0, w, h) {
  const { width: W, data } = img;
  const W1 = w + 1;
  const I = [new Float64Array(W1 * (h + 1)), new Float64Array(W1 * (h + 1)), new Float64Array(W1 * (h + 1))];
  for (let y = 0; y < h; y++)
    for (let c = 0; c < 3; c++) {
      let row = 0;
      const S = I[c];
      for (let x = 0; x < w; x++) {
        row += data[((y0 + y) * W + x0 + x) * 4 + c];
        S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row;
      }
    }
  return { I, W1 };
}

function vecAt(II, x, y, s) {
  const { I, W1 } = II;
  const v = new Float32Array(N * N * 3);
  let k = 0, sum = 0;
  for (let gy = 0; gy < N; gy++) {
    const ya = y + Math.floor((gy * s) / N), yb = y + Math.max(Math.floor(((gy + 1) * s) / N), Math.floor((gy * s) / N) + 1);
    for (let gx = 0; gx < N; gx++) {
      const xa = x + Math.floor((gx * s) / N), xb = x + Math.max(Math.floor(((gx + 1) * s) / N), Math.floor((gx * s) / N) + 1);
      const area = (xb - xa) * (yb - ya);
      for (let c = 0; c < 3; c++) {
        const S = I[c];
        const val = (S[yb * W1 + xb] - S[ya * W1 + xb] - S[yb * W1 + xa] + S[ya * W1 + xa]) / area;
        v[k++] = val;
        sum += val;
      }
    }
  }
  const m = sum / v.length;
  let nn = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; nn += v[i] * v[i]; }
  nn = Math.sqrt(nn) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= nn;
  return v;
}

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export function prepareListAges(index, buffer) {
  const all = new Float32Array(buffer);
  const L = all.length / index.length;
  const ex = index.map((t, i) => ({ ...t, v: all.subarray(i * L, (i + 1) * L) }));
  const means = [1, 2, 3, 4].map((age) => {
    const m = new Float32Array(L);
    const mine = ex.filter((e) => e.age === age);
    for (const e of mine) for (let i = 0; i < L; i++) m[i] += e.v[i];
    const n = Math.sqrt(m.reduce((a, x) => a + x * x, 0)) || 1;
    for (let i = 0; i < L; i++) m[i] /= n;
    return { age, v: m };
  });
  return { ex, means };
}

export function findListAge(img, line, T, { minScore = 0.8 } = {}) {
  const h = line.h;
  const xa = Math.max(0, line.x + line.w - Math.round(4 * h));
  const xb = Math.min(img.width, line.x + line.w + Math.round(5 * h) + Math.round(1.6 * h));
  const ya = Math.max(0, line.y - Math.round(0.7 * h));
  const yb = Math.min(img.height, line.y + Math.round(0.4 * h) + Math.round(1.6 * h));
  if (xb - xa < h || yb - ya < h) return null;
  const II = integralRGB(img, xa, ya, xb - xa, yb - ya);
  let loc = null;
  for (const k of [1.25, 1.35, 1.45, 1.55]) {
    const s = Math.round(h * k);
    for (let y = 0; y + s <= yb - ya; y++)
      for (let x = 0; x + s <= xb - xa; x++) {
        const v = vecAt(II, x, y, s);
        for (const m of T.means) {
          const sc = dot(v, m.v);
          if (!loc || sc > loc.sc) loc = { sc, x, y, s };
        }
      }
  }
  if (!loc) return null;
  let best = null;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const x = loc.x + dx, y = loc.y + dy;
      if (x < 0 || y < 0 || x + loc.s > xb - xa || y + loc.s > yb - ya) continue;
      const v = vecAt(II, x, y, loc.s);
      for (const e of T.ex) {
        const sc = dot(v, e.v);
        if (!best || sc > best.score) best = { age: e.age, score: sc, x: xa + x, y: ya + y, s: loc.s };
      }
    }
  return best && best.score >= minScore ? best : null;
}
