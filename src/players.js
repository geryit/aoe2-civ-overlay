const CIV_WORDS = ["armenian", "armenians", "aztec", "aztecas", "aztecs", "bengali", "bengalis", "berber", "berbers", "bizantinos", "bohemian", "bohemians", "britanos", "briton", "britons", "bulgarian", "bulgarians", "burgundian", "burgundians", "burmese", "byzantine", "byzantines", "celt", "celtas", "celts", "chinese", "chinos", "coreanos", "cuman", "cumans", "dane", "danes", "dravidian", "dravidians", "eslavos", "espanoles", "espa\u00f1oles", "ethiopian", "ethiopians", "francos", "frank", "franks", "georgian", "georgians", "godos", "goth", "goths", "gurjara", "gurjaras", "hindustani", "hindustanis", "hun", "hunos", "huns", "inca", "incas", "italian", "italianos", "italians", "japanese", "japoneses", "jurchen", "jurchens", "khitan", "khitans", "khmer", "korean", "koreans", "lithuanian", "lithuanians", "magiares", "magyar", "magyars", "malay", "malian", "malians", "mapuche", "mayan", "mayans", "mayas", "mongol", "mongoles", "mongols", "muisca", "persas", "persian", "persians", "pole", "poles", "portuguese", "portugueses", "roman", "romans", "saracen", "saracens", "sarracenos", "saxon", "saxons", "shu", "sicilian", "sicilians", "slav", "slavs", "spanish", "tatar", "tatars", "teuton", "teutones", "teutons", "tupi", "turcos", "turk", "turks", "varangian", "varangians", "vietnamese", "vietnamitas", "viking", "vikingos", "vikings", "wei", "wu"];
const STOP_WORDS = new Set([...CIV_WORDS, 'play', 'all', 'army', 'idle', 'eco', 'best', 'final', 'finals', 'grand', 'map', 'game', 'show', 'over', 'team', 'vit', 'oni', 'wood', 'food', 'gold', 'stone', 'live', 'castle', 'feudal', 'dark', 'imperial', 'age', 'paused', 'relics', 'score', 'military', 'economy', 'like', 'dale', 'suscribete', 'subscribe', 'follow', 'donate', 'casting', 'cast', 'round', 'semifinal', 'semifinals', 'quarterfinal', 'quarterfinals', 'garrison', 'winner', 'loser', 'bracket', 'match', 'day', 'top', 'viewers', 'monthly', 'donation', 'count', 'subscriber']);

export const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

export function prepareNames(list) {
  const byNorm = new Map();
  for (const p of list) {
    const n = norm(p.key ?? p.name ?? '');
    if (n.length < 3 || /^\d+$/.test(n) || STOP_WORDS.has(n)) continue;
    if (p.elo == null && n.length < 5) continue;
    const prev = byNorm.get(n);
    if (!prev || (p.elo || 0) > (prev.elo || 0)) byNorm.set(n, { name: p.name, elo: p.elo ?? null, n });
  }
  return [...byNorm.values()].sort((a, b) => b.n.length - a.n.length);
}

function substringDistance(pattern, text) {
  const m = pattern.length;
  let prev = new Array(m + 1);
  for (let i = 0; i <= m; i++) prev[i] = i;
  let best = prev[m];
  for (let j = 1; j <= text.length; j++) {
    const cur = [0];
    for (let i = 1; i <= m; i++)
      cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (pattern[i - 1] === text[j - 1] ? 0 : 1));
    best = Math.min(best, cur[m]);
    prev = cur;
  }
  return best;
}

export function matchToken(token, names) {
  const parts = token.split(/[|.\s:_\[\]]+/).map((x) => norm(x)).filter((x) => x.length >= 3);
  const whole = norm(token);
  const base = [whole, ...parts.slice(-1)];
  const variants = [...new Set([...base, ...base.map((x) => x.replace(/\d+$/, ''))])].filter((x) => x.length >= 3);
  if (!variants.length) return null;
  let best = null;
  for (const p of names) {
    const L = p.n.length;
    let dist = null;
    for (const t of variants) {
      let d = null;
      if (t === p.n) d = 0;
      else if (p.elo == null) d = null;
      else if (L >= 4 && t.endsWith(p.n) && L / t.length >= 0.5) d = 0;
      else if (L >= 6 && t.length >= 5 && p.n.startsWith(t) && t.length / L >= 0.65) d = 1;
      else if (L >= 6 && t.startsWith(p.n) && t.length - L <= 3) d = 1;
      else if (L >= 8 && Math.abs(t.length - L) <= 3 && substringDistance(p.n, t) <= 1) d = 1;
      else if (L >= 6 && Math.abs(t.length - L) <= 1) {
        const e = editDistance(p.n, t);
        if (e <= (L >= 9 ? 2 : 1)) d = e;
      }
      if (d != null && (dist == null || d < dist)) dist = d;
    }
    if (dist == null) continue;
    const score = L - dist * 3;
    if (!best || score > best.score || (score === best.score && (p.elo || 0) > (best.player.elo || 0))) best = { player: p, dist, score };
  }
  return best;
}

export function aliasCore(alias) {
  const parts = alias.split(/[|.\s]+/).filter((x) => norm(x).length >= 3);
  return parts.length ? parts[parts.length - 1] : alias;
}

export function matchMap(lines, mapNames) {
  let best = null;
  for (const line of lines) {
    const t = norm(line);
    if (t.length < 4) continue;
    for (const name of mapNames) {
      const n = norm(name);
      if (n.length < 4) continue;
      let dist;
      if (t.includes(n)) dist = 0;
      else if (n.length >= 6) {
        dist = substringDistance(n, t);
        if (dist > 1) continue;
      } else continue;
      const score = n.length - dist * 3;
      if (!best || score > best.score) best = { name, score };
    }
  }
  return best?.name ?? null;
}

export function matchCiv(word, civNames) {
  const t = norm(word);
  if (t.length < 2) return null;
  let best = null;
  for (const name of civNames) {
    const n = norm(name);
    let dist;
    if (t === n) dist = 0;
    else if (n.length >= 5 && Math.abs(t.length - n.length) <= 1) {
      dist = editDistance(n, t);
      if (dist > 1) continue;
    } else continue;
    if (!best || dist < best.dist) best = { name, dist };
  }
  return best?.name ?? null;
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
