export const PALETTE = {
  blue: '#4d7cff',
  red: '#ff4d4d',
  green: '#45d25a',
  yellow: '#ffd60a',
  cyan: '#2fd6f0',
  purple: '#d65cf0',
  orange: '#ff9326',
};

export function hueName(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 100 || (max - min) / max < 0.42) return null;
  const d = max - min;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 20 || h >= 335) return 'red';
  if (h < 37) return 'orange';
  if (h < 70) return 'yellow';
  if (h < 165) return 'green';
  if (h < 200) return 'cyan';
  if (h < 262) return 'blue';
  return 'purple';
}

export function dominantColor(img, x0, y0, x1, y1, { minVotes = 10, minShare = 0.45, minTextShare = 0 } = {}) {
  const { width: W, height: H, data } = img;
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0));
  x1 = Math.min(W, Math.round(x1)); y1 = Math.min(H, Math.round(y1));
  const votes = {};
  let total = 0, bright = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const p = (y * W + x) * 4;
      if (Math.max(data[p], data[p + 1], data[p + 2]) > 140) bright++;
      const c = hueName(data[p], data[p + 1], data[p + 2]);
      if (!c) continue;
      votes[c] = (votes[c] || 0) + 1;
      total++;
    }
  let best = null;
  for (const c in votes) if (!best || votes[c] > votes[best]) best = c;
  return best && votes[best] >= minVotes && votes[best] >= minShare * total && votes[best] >= minTextShare * bright ? best : null;
}

export function emblemColor(img, det, layout) {
  const s = det.size * img.height, cx = det.x * img.width, cy = det.y * img.height;
  if (layout === 'column') return dominantColor(img, cx - 1.7 * s, cy - 0.45 * s, cx - 0.6 * s, cy + 0.45 * s);
  return dominantColor(img, cx - 1.7 * s, cy - 1.2 * s, cx - 0.6 * s, cy + 0.6 * s);
}
