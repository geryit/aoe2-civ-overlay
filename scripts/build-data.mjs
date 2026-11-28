import fs from 'node:fs';

const data = JSON.parse(fs.readFileSync('ref/data.json', 'utf8'));
const strings = JSON.parse(fs.readFileSync('ref/strings_en.json', 'utf8'));
const curated = JSON.parse(fs.readFileSync('data/curated.json', 'utf8'));
const spikes = JSON.parse(fs.readFileSync('data/spike.json', 'utf8'));
const UNIT_ALIASES = { 'heavy cav archer': 'heavy cavalry archer', 'crossbowman (castle age)': 'crossbowman' };
const allUnits = new Map();
for (const f of fs.readdirSync('ref/trees'))
  for (const u of JSON.parse(fs.readFileSync(`ref/trees/${f}`, 'utf8')).units_techs)
    if (u.use_type === 'Unit' && !allUnits.has(u.name.toLowerCase())) allUnits.set(u.name.toLowerCase(), u.picture_index);
const unitIcon = (n) => {
  const key = UNIT_ALIASES[n.toLowerCase()] ?? n.toLowerCase();
  const icon = allUnits.get(key);
  if (icon == null) throw new Error(`no icon for unit ${n}`);
  return icon;
};

const CODES = {
  Armenians: 'ARM', Aztecs: 'AZT', Bengalis: 'BEN', Berbers: 'BER', Bohemians: 'BOH', Britons: 'BRI', Bulgarians: 'BUL',
  Burgundians: 'BUR', Burmese: 'BRM', Byzantines: 'BYZ', Celts: 'CEL', Chinese: 'CHI', Cumans: 'CUM', Danes: 'DAN',
  Dravidians: 'DRA', Ethiopians: 'ETH', Franks: 'FRA', Georgians: 'GEO', Goths: 'GOT', Gurjaras: 'GUR', Hindustanis: 'HIN',
  Huns: 'HUN', Incas: 'INC', Italians: 'ITA', Japanese: 'JAP', Jurchens: 'JUR', Khitans: 'KHI', Khmer: 'KHM', Koreans: 'KOR',
  Lithuanians: 'LIT', Magyars: 'MAG', Malay: 'MLY', Malians: 'MAL', Mapuche: 'MAP', Mayans: 'MAY', Mongols: 'MON',
  Muisca: 'MUI', Persians: 'PER', Poles: 'POL', Portuguese: 'POR', Romans: 'ROM', Saracens: 'SAR', Saxons: 'SAX', Shu: 'SHU',
  Sicilians: 'SIC', Slavs: 'SLA', Spanish: 'SPA', Tatars: 'TAT', Teutons: 'TEU', Tupi: 'TUP', Turks: 'TUR', Varangians: 'VAR',
  Vietnamese: 'VIE', Vikings: 'VIK', Wei: 'WEI', Wu: 'WU',
};

const clean = (s) => s.replace(/<br>\n?/g, '\n').replace(/<\/?b>/g, '').trim();
const civs = Object.entries(data.civs).map(([name, c]) => {
  const text = clean(strings[String(c.help_string_id)]);
  const sections = text.split(/\n\n+/);
  const type = sections[0].replace(/ civilization$/i, '');
  const bonuses = sections[1].split('\n').map((l) => l.replace(/^•\s*/, '')).filter(Boolean);
  const pick = (label) => {
    const sec = sections.find((s) => s.startsWith(label));
    return sec ? sec.slice(label.length).trim() : '';
  };
  const uniqueUnits = pick('Unique Units:') || pick('Unique Unit:');
  const tree = JSON.parse(fs.readFileSync(`ref/trees/${name.toUpperCase()}.json`, 'utf8')).units_techs;
  const units = new Map(tree.filter((u) => u.use_type === 'Unit').map((u) => [u.name.toLowerCase(), u]));
  const uu = uniqueUnits
    .split(/,\s*(?![^()]*\))/)
    .map((x) => x.replace(/\s*\(.*?\)/g, '').trim())
    .filter(Boolean)
    .map((n) => {
      const u = units.get(n.toLowerCase());
      if (!u || !fs.existsSync(`assets/units/${u.picture_index}.png`)) throw new Error(`missing unit icon for ${name}: ${n}`);
      return { name: n, icon: u.picture_index };
    });
  if (!CODES[name]) throw new Error(`missing code for ${name}`);
  if (!spikes[name]) throw new Error(`missing spike for ${name}`);
  const uniqueTechs = pick('Unique Techs:').split('\n').map((l) => l.replace(/^•\s*/, '')).filter(Boolean);
  const id = name.toLowerCase();
  if (!fs.existsSync(`assets/emblems/${id}.png`)) throw new Error(`missing emblem for ${name}`);
  return {
    id,
    name,
    code: CODES[name],
    type,
    spike: spikes[name],
    bonuses,
    uniqueUnits,
    uu,
    uniqueTechs,
    teamBonus: pick('Team Bonus:'),
    bestUnits: (curated[name] || []).slice(0, 3).map((n) => ({ name: n, icon: unitIcon(n) })),
  };
});
fs.writeFileSync('data/civs.json', JSON.stringify(civs, null, 1));
const noIcon = civs.flatMap((c) => c.bestUnits.filter((u) => !fs.existsSync(`assets/units/${u.icon}.png`)).map((u) => `${c.name}: ${u.name}`));
if (noIcon.length) throw new Error(`missing unit icon files: ${noIcon.join(', ')}`);
console.log(`civs: ${civs.length}`);
