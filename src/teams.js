function uniqueCivs(dets) {
  const seen = new Set();
  return dets.filter((d) => !seen.has(d.civ) && seen.add(d.civ)).map((d) => d.civ);
}

function rows(dets, key) {
  const groups = [];
  for (const d of [...dets].sort((a, b) => a[key] - b[key])) {
    const g = groups.find((g) => Math.abs(g.at - d[key]) < d.size * 0.6);
    if (g) g.items.push(d);
    else groups.push({ at: d[key], items: [d] });
  }
  return groups;
}

export function groupTeams(dets) {
  if (!dets.length) return null;
  const bothSides = rows(dets, 'y')
    .map((g) => g.items)
    .filter((items) => items.some((d) => d.x < 0.5) && items.some((d) => d.x >= 0.5))
    .sort((a, b) => b.length - a.length);
  if (bothSides.length) {
    const row = bothSides[0].sort((a, b) => a.x - b.x);
    return [uniqueCivs(row.filter((d) => d.x < 0.5)), uniqueCivs(row.filter((d) => d.x >= 0.5))];
  }
  const cols = rows(dets, 'x')
    .map((g) => g.items.sort((a, b) => a.y - b.y))
    .filter((items) => items.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (cols.length) {
    const col = cols[0];
    let cut = 1, gap = -1;
    for (let i = 1; i < col.length; i++) {
      const g = col[i].y - col[i - 1].y;
      if (g > gap) { gap = g; cut = i; }
    }
    return [uniqueCivs(col.slice(0, cut)), uniqueCivs(col.slice(cut))];
  }
  return [uniqueCivs(dets.filter((d) => d.x < 0.5)), uniqueCivs(dets.filter((d) => d.x >= 0.5))];
}
