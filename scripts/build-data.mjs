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

const LINES = {
  pike: ['Halberdier', 'Pikeman', 'Spearman'],
  camel: ['Imperial Camel Rider', 'Heavy Camel Rider', 'Camel Rider'],
  monk: ['Monk'],
  skirm: ['Imperial Skirmisher', 'Elite Skirmisher', 'Skirmisher'],
  knight: ['Paladin', 'Cavalier', 'Knight'],
  lightcav: ['Winged Hussar', 'Hussar', 'Light Cavalry', 'Scout Cavalry'],
  onager: ['Siege Onager', 'Onager', 'Mangonel'],
  archer: ['Arbalester', 'Crossbowman', 'Archer'],
  hc: ['Hand Cannoneer'],
  bombard: ['Bombard Cannon'],
  champ: ['Champion', 'Two-Handed Swordsman', 'Long Swordsman', 'Man-at-Arms'],
  scorpion: ['Heavy Scorpion', 'Scorpion'],
  ram: ['Siege Ram', 'Capped Ram', 'Battering Ram'],
  treb: ['Trebuchet (Packed)'],
  eagle: ['Elite Eagle Warrior', 'Eagle Warrior', 'Eagle Scout'],
  galley: ['Galleon', 'War Galley', 'Galley'],
  fire: ['Fast Fire Ship', 'Fire Ship', 'Fire Galley'],
  demo: ['Heavy Demolition Ship', 'Demolition Ship', 'Demolition Raft'],
};
const TYPE_THREATS = {
  Cavalry: 'cavalry', Camel: 'camel', Archer: 'archer', 'Foot Archer': 'archer', 'Cavalry Archer': 'cavarcher',
  Infantry: 'infantry', Elephant: 'elephant', Gunpowder: 'gunpowder', Siege: 'siege', Monk: 'monk',
  Defensive: 'defensive', 'Counter-Units': 'counter',
};
const UU_THREATS = {
  Cavalry: 'cavalry', 'Foot Archer': 'archer', 'Mounted Archer': 'cavarcher', 'Ranged Mounted Unit': 'cavarcher',
  'Mounted Skirmisher': 'cavarcher', Infantry: 'infantry', 'Siege Weapon': 'siege', 'Siege Cavalry': 'siege',
  'Siege Gunpowder Unit': 'siege', 'Gunpowder Unit': 'gunpowder', 'Foot Gunner': 'gunpowder', 'Mounted Gunner': 'gunpowder',
  'Mounted Monk': 'monk', Skirmisher: 'archer',
};

const UU_ROLE = {
  Cavalry: 'knight', 'Foot Archer': 'archer', 'Mounted Archer': 'archer', 'Ranged Mounted Unit': 'archer', 'Mounted Skirmisher': 'skirm',
  Infantry: 'champ', 'Siege Weapon': 'onager', 'Siege Cavalry': 'scorpion', 'Gunpowder Unit': 'hc', 'Foot Gunner': 'hc', 'Mounted Gunner': 'hc',
  Skirmisher: 'skirm', Camel: 'camel', Elephant: 'knight', 'Ship': 'galley', 'Warship': 'galley',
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
  const availNodes = new Map(tree.filter((u) => u.use_type === 'Unit' && u.node_status !== 'NotAvailable').map((u) => [u.name, u]));
  const available = new Map([...availNodes].map(([n, u]) => [n, u.picture_index]));
  const tierOf = (n) => ({ name: n.replace(' (Packed)', ''), icon: availNodes.get(n).picture_index, age: availNodes.get(n).age_id });
  const counters = {};
  for (const [line, tiers] of Object.entries(LINES)) {
    const have = tiers.filter((t) => availNodes.has(t)).map(tierOf);
    if (have.length) counters[line] = { ...have[0], tiers: have };
  }
  for (const [i, part] of uniqueUnits.split(/,\s*(?![^()]*\))/).entries()) {
    const m = part.match(/^(.*?)\s*\(([^)]+)\)/);
    if (!m) continue;
    const as = UU_ROLE[m[2]];
    const base = m[1].trim();
    const elite = `Elite ${base}`;
    const have = [elite, base].filter((n) => availNodes.has(n)).map(tierOf);
    if (as && have.length) counters[`uu${i}`] = { ...have[0], as, tiers: have };
  }
  const threats = {};
  const typeText = sections[0].replace(/ civilization$/i, '');
  for (const part of typeText.split(/\s+and\s+/)) if (TYPE_THREATS[part]) threats[TYPE_THREATS[part]] = (threats[TYPE_THREATS[part]] || 0) + 2;
  for (const m of uniqueUnits.matchAll(/\(([^)]+)\)/g)) if (UU_THREATS[m[1]]) threats[UU_THREATS[m[1]]] = (threats[UU_THREATS[m[1]]] || 0) + 1;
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
    threats,
    counters,
    uniqueTechs,
    teamBonus: pick('Team Bonus:'),
    bestUnits: (curated[name] || []).slice(0, 3).map((n) => ({ name: n, icon: unitIcon(n) })),
  };
});
const missingIcons = new Set();
const unitAge = {};
for (const f of fs.readdirSync('ref/trees'))
  for (const u of JSON.parse(fs.readFileSync(`ref/trees/${f}`, 'utf8')).units_techs)
    if (u.use_type === 'Unit' && u.age_id) unitAge[u.name] = Math.min(unitAge[u.name] ?? 9, u.age_id);
fs.writeFileSync('data/unitage.json', JSON.stringify(unitAge));
fs.writeFileSync('data/civs.json', JSON.stringify(civs, null, 1));
const unitInfo = {};
const unitAges = {};
for (const f of fs.readdirSync('ref/trees'))
  for (const n of JSON.parse(fs.readFileSync(`ref/trees/${f}`, 'utf8')).units_techs)
    if (n.use_type === 'Unit') ((unitAges[n.node_id] ??= {})[n.age_id] = (unitAges[n.node_id][n.age_id] || 0) + 1);
for (const f of fs.readdirSync('ref/trees'))
  for (const n of JSON.parse(fs.readFileSync(`ref/trees/${f}`, 'utf8')).units_techs) {
    if (n.use_type !== 'Unit' || unitInfo[n.picture_index]) continue;
    const u = data.data.Unit[n.node_id];
    if (!u) continue;
    const help = (strings[u.LanguageNameId + 21000] || '').split('<br>')[1] || '';
    const sentences = help.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().split(/(?<=\.)(?<!vs\.)\s+(?=[A-Z])/);
    const pick = (re) => sentences.filter((t) => re.test(t)).map((t) => t.replace(re, '').replace(/\.$/, '').trim()).join('; ') || null;
    const strongRe = /^(?:Exceptionally |Very )?strong vs\.?\s*/i;
    const weakRe = /^Weak vs\.?\s*/i;
    const cost = Object.fromEntries(Object.entries(u.Cost || {}).filter(([, v]) => v > 0));
    unitInfo[n.picture_index] = {
      name: n.name,
      about: sentences.find((t) => !strongRe.test(t) && !weakRe.test(t))?.replace(/\.$/, '') || null,
      strong: pick(strongRe),
      weak: pick(weakRe),
      cost,
      hp: u.HP,
      atk: u.Attack,
      armor: [u.MeleeArmor, u.PierceArmor],
      range: u.Range || 0,
      age: Number(Object.entries(unitAges[n.node_id]).sort((a, b) => b[1] - a[1])[0][0]),
    };
  }
fs.writeFileSync('data/units.json', JSON.stringify(unitInfo));
for (const c of civs) for (const u of Object.values(c.counters)) if (!fs.existsSync(`assets/units/${u.icon}.png`)) missingIcons.add(u.icon);
if (missingIcons.size) {
  fs.writeFileSync('.scratch/missing-icons.txt', [...missingIcons].join(' '));
  throw new Error(`missing counter unit icons: ${[...missingIcons].join(' ')}`);
}
const noIcon = civs.flatMap((c) => c.bestUnits.filter((u) => !fs.existsSync(`assets/units/${u.icon}.png`)).map((u) => `${c.name}: ${u.name}`));
if (noIcon.length) throw new Error(`missing unit icon files: ${noIcon.join(', ')}`);
console.log(`civs: ${civs.length}`);
