import fs from 'node:fs';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const BASE = 'https://www.aoe2insights.com/stats/api/match-ups/';
const civs = Object.keys(JSON.parse(fs.readFileSync('ref/data.json', 'utf8')).civs);

async function matrix(extraFilters, second = 'civilization_opponent', keep = (b) => civs.includes(b), third = null) {
  const p = new URLSearchParams();
  p.append('by', 'civilization');
  p.append('by', second);
  if (third) p.append('by', third);
  p.append('aggregation', 'agg_win_rate');
  p.append('aggregation', 'agg_n_matches');
  p.append('filter', JSON.stringify({ field: 'ladder', operator: 'equals', value: 3 }));
  for (const f of extraFilters) p.append('filter', JSON.stringify(f));
  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await fetch(`${BASE}?${p}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (res.status === 200) {
      const { rows } = await res.json();
      const out = {};
      rows.civilization.forEach((a, i) => {
        const b = rows[second][i];
        if (!civs.includes(a) || !keep(b)) return;
        const value = [Math.round(rows.agg_win_rate[i] * 1000) / 10, rows.agg_n_matches[i]];
        if (third) {
          const m = rows[third][i];
          if (typeof m !== 'string' || m === 'Unknown' || value[1] < 5) return;
          ((out[m] ??= {})[a] ??= {})[b] = value;
        } else (out[a] ??= {})[b] = value;
      });
      return out;
    }
    const wait = Number(res.headers.get('retry-after')) || 3;
    console.warn(`HTTP ${res.status}, retry in ${wait}s`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  throw new Error('match-ups query failed');
}

const PRO = { field: 'elo_group', operator: 'equals', value: 1900 };
const top = await matrix([PRO]);
const maps = await matrix([PRO], 'map', (m) => typeof m === 'string' && m !== 'Unknown');
const pairMaps = await matrix([PRO], 'civilization_opponent', (b) => civs.includes(b), 'map');
fs.writeFileSync('data/matchups.json', JSON.stringify({ updated: new Date().toISOString().slice(0, 10), source: 'aoe2insights.com RM 1v1, 1900+ Elo', top, maps, pairMaps }));
const pairs = (m) => Object.values(m).reduce((n, o) => n + Object.keys(o).length, 0);
console.log(`matchups: ${pairs(top)} pairs; per map: ${Object.entries(pairMaps).map(([m, x]) => `${m} ${pairs(x)}`).sort().slice(0, 0).join('')}${Object.keys(pairMaps).length} maps`);
const mapGames = {};
for (const byMap of Object.values(maps)) for (const [m, [, n]] of Object.entries(byMap)) mapGames[m] = (mapGames[m] || 0) + n;
console.log('maps:', Object.entries(mapGames).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(', '));
