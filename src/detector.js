export const FRAME_H = 540;
export const TEMPLATE_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 25];

const GRID = 6;
const CVAR_FLOOR = 400;
const GATE_INNER = 50 * 50;
const PER_CIV = 6;
const PRE_SCORE = 0.7;
const MIN_SCORE = 0.76;
const MIN_MARGIN = 0.05;
const SOLO_SCORE = 0.88;
const MIN_VARIANCE = 15 * 15;
const MIN_CHROMA_RATIO = 0.45;
const COLOR_PENALTY = 0.004;

function bounds(s) {
  const b = [];
  for (let i = 0; i <= GRID; i++) b.push(Math.round((i * s) / GRID));
  return b;
}

export function prepareTemplates(index, buffer) {
  const bytes = new Uint8Array(buffer);
  return index.map(({ civ, size: s, offset }) => {
    const rgb = new Float32Array(s * s * 3);
    const a = new Float32Array(s * s);
    for (let i = 0; i < s * s; i++) {
      a[i] = bytes[offset + i * 4 + 3] / 255;
      rgb[i * 3] = bytes[offset + i * 4];
      rgb[i * 3 + 1] = bytes[offset + i * 4 + 1];
      rgb[i * 3 + 2] = bytes[offset + i * 4 + 2];
    }
    const b = bounds(s);
    const region = (x0, y0, x1, y1) => {
      let w = 0, r = 0, g = 0, bl = 0, n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = y * s + x;
          w += a[i]; n++;
          r += a[i] * rgb[i * 3]; g += a[i] * rgb[i * 3 + 1]; bl += a[i] * rgb[i * 3 + 2];
        }
      return { cov: n ? w / n : 0, r: r / (w || 1), g: g / (w || 1), b: bl / (w || 1) };
    };
    const cells = [];
    for (let cy = 0; cy < GRID; cy++)
      for (let cx = 0; cx < GRID; cx++) {
        const x0 = b[cx], x1 = b[cx + 1], y0 = b[cy], y1 = b[cy + 1];
        if (x1 <= x0 || y1 <= y0) continue;
        const m = region(x0, y0, x1, y1);
        if (m.cov > 0.9) cells.push({ k: cy * GRID + cx, x0, y0, x1, y1, r: m.r, g: m.g, b: m.b });
      }
    const inner = region(b[1], b[1], b[3], b[3]);
    const cm = [0, 0, 0];
    for (const c of cells) { cm[0] += c.r; cm[1] += c.g; cm[2] += c.b; }
    for (let k = 0; k < 3; k++) cm[k] /= cells.length || 1;
    let cvar = 0;
    for (const c of cells) cvar += (c.r - cm[0]) ** 2 + (c.g - cm[1]) ** 2 + (c.b - cm[2]) ** 2;
    cvar = cvar / ((cells.length || 1) * 3) + CVAR_FLOOR;
    const mask = [];
    for (let i = 0; i < s * s; i++) if (a[i] > 0.6) mask.push(i);
    const mean = [0, 0, 0];
    let chroma = 0;
    for (const i of mask) {
      for (let c = 0; c < 3; c++) mean[c] += rgb[i * 3 + c];
      chroma += Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) - Math.min(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    }
    chroma /= mask.length || 1;
    for (let c = 0; c < 3; c++) mean[c] /= mask.length;
    const dev = new Float32Array(mask.length * 3);
    let norm = 0;
    mask.forEach((i, k) => {
      for (let c = 0; c < 3; c++) {
        const v = rgb[i * 3 + c] - mean[c];
        dev[k * 3 + c] = v;
        norm += v * v;
      }
    });
    return { civ, s, b, cells, inner, cvar, mean, chroma, mask: Int32Array.from(mask), dev, norm: Math.sqrt(norm) };
  });
}

function integral(frame) {
  const { width: W, height: H, data } = frame;
  const W1 = W + 1;
  const I = [new Float64Array(W1 * (H + 1)), new Float64Array(W1 * (H + 1)), new Float64Array(W1 * (H + 1))];
  for (let c = 0; c < 3; c++) {
    const S = I[c];
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += data[(y * W + x) * 4 + c];
        S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row;
      }
    }
  }
  return I;
}

function ncc(frame, t, x, y) {
  const { width: W, data } = frame;
  const m = t.mask, n = m.length, s = t.s;
  const mean = [0, 0, 0];
  let chroma = 0;
  for (let k = 0; k < n; k++) {
    const i = m[k];
    const p = ((y + ((i / s) | 0)) * W + x + (i % s)) * 4;
    const r = data[p], g = data[p + 1], b = data[p + 2];
    mean[0] += r; mean[1] += g; mean[2] += b;
    chroma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  mean[0] /= n; mean[1] /= n; mean[2] /= n;
  if (t.chroma > 40 && chroma / n < t.chroma * MIN_CHROMA_RATIO) return -1;
  let dot = 0, nf = 0;
  for (let k = 0; k < n; k++) {
    const i = m[k];
    const p = ((y + ((i / s) | 0)) * W + x + (i % s)) * 4;
    for (let c = 0; c < 3; c++) {
      const v = data[p + c] - mean[c];
      dot += v * t.dev[k * 3 + c];
      nf += v * v;
    }
  }
  if (nf / (n * 3) < MIN_VARIANCE) return -1;
  const corr = nf > 0 && t.norm > 0 ? dot / (Math.sqrt(nf) * t.norm) : 0;
  const color = Math.sqrt(((mean[0] - t.mean[0]) ** 2 + (mean[1] - t.mean[1]) ** 2 + (mean[2] - t.mean[2]) ** 2) / 3);
  return corr - COLOR_PENALTY * color;
}

export function detect(frame, templates, opts = {}) {
  if (opts.sizes) templates = templates.filter((t) => opts.sizes.includes(t.s));
  const { width: W, height: H } = frame;
  const I = integral(frame);
  const W1 = W + 1;
  const boxMean = (x0, y0, x1, y1, out) => {
    const area = (x1 - x0) * (y1 - y0);
    for (let c = 0; c < 3; c++) {
      const S = I[c];
      out[c] = (S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0]) / area;
    }
  };
  const bySize = new Map();
  for (const t of templates) {
    if (!bySize.has(t.s)) bySize.set(t.s, []);
    bySize.get(t.s).push(t);
  }
  const perCivCand = new Map();
  const v = [0, 0, 0];
  const cellMeans = new Float64Array(GRID * GRID * 3);
  for (const [s, ts] of bySize) {
    const step = s >= 16 ? 2 : 1;
    const b = ts[0].b;
    const yStart = Math.max(0, Math.floor((opts.yRange?.[0] ?? 0) * H));
    const yEnd = Math.min(H, Math.ceil((opts.yRange?.[1] ?? 1) * H));
    for (let y = yStart; y + s <= yEnd; y += step)
      for (let x = 0; x + s <= W; x += step) {
        boxMean(x + b[1], y + b[1], x + b[3], y + b[3], v);
        const ir = v[0], ig = v[1], ib = v[2];
        let filled = false;
        for (const t of ts) {
          const dr = ir - t.inner.r, dg = ig - t.inner.g, db = ib - t.inner.b;
          if ((dr * dr + dg * dg + db * db) / 3 > GATE_INNER) continue;
          if (!filled) {
            for (let cy = 0; cy < GRID; cy++)
              for (let cx = 0; cx < GRID; cx++) {
                const k = cy * GRID + cx;
                if (b[cx + 1] <= b[cx] || b[cy + 1] <= b[cy]) continue;
                boxMean(x + b[cx], y + b[cy], x + b[cx + 1], y + b[cy + 1], v);
                cellMeans[k * 3] = v[0]; cellMeans[k * 3 + 1] = v[1]; cellMeans[k * 3 + 2] = v[2];
              }
            filled = true;
          }
          let d = 0;
          for (const c of t.cells) {
            const er = cellMeans[c.k * 3] - c.r, eg = cellMeans[c.k * 3 + 1] - c.g, eb = cellMeans[c.k * 3 + 2] - c.b;
            d += er * er + eg * eg + eb * eb;
          }
          d = d / (t.cells.length * 3) / t.cvar;
          let list = perCivCand.get(t.civ);
          if (!list) perCivCand.set(t.civ, (list = []));
          if (list.length >= PER_CIV * 4 && d >= list[list.length - 1].d) continue;
          const cx = x + s / 2, cy = y + s / 2;
          const near = list.findIndex((l) => Math.abs(l.cx - cx) < s * 0.6 && Math.abs(l.cy - cy) < s * 0.6);
          if (near >= 0) {
            if (d >= list[near].d) continue;
            list.splice(near, 1);
          }
          list.push({ x, y, s, d, cx, cy, t });
          list.sort((p, q) => p.d - q.d);
          if (list.length > PER_CIV * 4) list.pop();
        }
      }
  }
  const locs = [];
  for (const list of perCivCand.values())
    for (const c of list.slice(0, PER_CIV)) {
      let best = -1;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = c.x + dx, y = c.y + dy;
          if (x < 0 || y < 0 || x + c.s > W || y + c.s > H) continue;
          best = Math.max(best, ncc(frame, c.t, x, y));
        }
      if (best >= PRE_SCORE && !locs.some((l) => Math.abs(l.cx - c.cx) < c.s * 0.5 && Math.abs(l.cy - c.cy) < c.s * 0.5)) locs.push(c);
    }
  const sizes = [...bySize.keys()].sort((p, q) => p - q);
  const results = [];
  for (const l of locs) {
    const si = sizes.indexOf(l.s);
    const perCiv = new Map();
    for (let k = Math.max(0, si - 1); k <= Math.min(sizes.length - 1, si + 1); k++) {
      const s = sizes[k];
      const ox = Math.round(l.cx - s / 2), oy = Math.round(l.cy - s / 2);
      for (const t of bySize.get(s))
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = ox + dx, y = oy + dy;
            if (x < 0 || y < 0 || x + s > W || y + s > H) continue;
            const sc = ncc(frame, t, x, y);
            const prev = perCiv.get(t.civ);
            if (!prev || sc > prev.score) perCiv.set(t.civ, { civ: t.civ, score: sc, x, y, s });
          }
    }
    const ranked = [...perCiv.values()].sort((p, q) => q.score - p.score);
    const best = ranked[0];
    const second = best && ranked.find((r) => r !== best && (!opts.rival || opts.rival(best.civ, r.civ)));
    if (best && best.score >= (opts.minScore ?? MIN_SCORE) && best.score - (second ? second.score : 0) >= (opts.minMargin ?? MIN_MARGIN))
      results.push({ ...best, margin: best.score - (second ? second.score : 0), cx: best.x + best.s / 2, cy: best.y + best.s / 2 });
  }
  results.sort((p, q) => q.score - p.score);
  const kept = [];
  for (const r of results)
    if (!kept.some((k) => Math.abs(k.cx - r.cx) < Math.max(k.s, r.s) * 0.6 && Math.abs(k.cy - r.cy) < Math.max(k.s, r.s) * 0.6)) kept.push(r);
  const base = alignFilter(kept, opts.solo ?? SOLO_SCORE);
  return (opts.sweep === false ? base : sweepLines(frame, templates, base)).map((r) => toResult(r, W, H));
}

const SWEEP_SCORE = 0.74;

function bestCivAt(frame, templates, sizes, x, y) {
  let best = null, second = null;
  const perCiv = new Map();
  for (const t of templates) {
    if (!sizes.includes(t.s)) continue;
    const tx = Math.round(x - t.s / 2), ty = Math.round(y - t.s / 2);
    if (tx < 0 || ty < 0 || tx + t.s > frame.width || ty + t.s > frame.height) continue;
    const sc = ncc(frame, t, tx, ty);
    const p = perCiv.get(t.civ);
    if (!p || sc > p.score) perCiv.set(t.civ, { civ: t.civ, score: sc, x: tx, y: ty, s: t.s });
  }
  for (const v of perCiv.values()) {
    if (!best || v.score > best.score) { second = best; best = v; }
    else if (!second || v.score > second.score) second = v;
  }
  return best && { ...best, margin: best.score - (second ? second.score : 0), cx: best.x + best.s / 2, cy: best.y + best.s / 2 };
}

function sweepLines(frame, templates, dets) {
  const out = [...dets];
  const overlaps = (a, b) => Math.abs(a.cx - b.cx) < Math.max(a.s, b.s) * 0.6 && Math.abs(a.cy - b.cy) < Math.max(a.s, b.s) * 0.6;
  const lines = [];
  for (const axis of ['cy', 'cx']) {
    const groups = [];
    for (const d of dets) {
      const g = groups.find((g) => Math.abs(g.at - d[axis]) < d.s * 0.35 && Math.abs(g.s - d.s) <= 2);
      if (g) g.n++;
      else groups.push({ at: d[axis], s: d.s, n: 1 });
    }
    for (const g of groups) if (g.n >= 2) lines.push({ axis, ...g });
  }
  for (const line of lines) {
    const sizes = [line.s - 1, line.s, line.s + 1];
    const len = line.axis === 'cy' ? frame.width : frame.height;
    const hits = [];
    for (let p = Math.ceil(line.s / 2); p < len - line.s / 2; p++) {
      for (const off of [-1, 0, 1]) {
        const at = line.at + off;
        const r = line.axis === 'cy' ? bestCivAt(frame, templates, sizes, p, at) : bestCivAt(frame, templates, sizes, at, p);
        if (r && r.score >= SWEEP_SCORE && r.margin >= MIN_MARGIN) hits.push(r);
      }
    }
    hits.sort((a, b) => b.score - a.score);
    for (const h of hits) if (!out.some((o) => overlaps(o, h))) out.push(h);
  }
  return out;
}

function toResult(r, W, H) {
  return { civ: r.civ, score: +r.score.toFixed(3), margin: +r.margin.toFixed(3), x: r.cx / W, y: r.cy / H, size: r.s / H };
}

function alignFilter(dets, solo = SOLO_SCORE) {
  const aligned = (a, b) => {
    if (a === b || Math.abs(a.s - b.s) > Math.max(a.s, b.s) * 0.25) return false;
    const tol = Math.max(a.s, b.s) * 0.35;
    return Math.abs(a.cy - b.cy) < tol || Math.abs(a.cx - b.cx) < tol;
  };
  return dets.filter((d) => d.score >= solo || dets.some((o) => o.score >= MIN_SCORE && aligned(d, o)));
}

export function recheck(frame, templates, known) {
  const { width: W, height: H } = frame;
  return known.map((k) => {
    const s0 = Math.round(k.size * H);
    let best = null;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const r = bestCivAt(frame, templates, [s0 - 1, s0, s0 + 1], k.x * W + dx, k.y * H + dy);
        if (r && (!best || r.score > best.score)) best = r;
      }
    return best && best.score >= SWEEP_SCORE && best.margin >= MIN_MARGIN ? toResult(best, W, H) : null;
  });
}


export function mirrorDet(frame, templates, det, minScore = 0.6) {
  const { width: W, height: H } = frame;
  const s = Math.round(det.size * H);
  const sizes = [s - 1, s, s + 1];
  const cx = (1 - det.x) * W, cy = det.y * H;
  let best = null;
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      const r = bestCivAt(frame, templates, sizes, cx + dx, cy + dy);
      if (r && (!best || r.score > best.score)) best = r;
    }
  return best && best.score >= minScore ? toResult(best, W, H) : null;
}
