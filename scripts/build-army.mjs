import fs from 'node:fs';

const all = JSON.parse(fs.readFileSync('.scratch/army/allv.json', 'utf8'));
const info = JSON.parse(fs.readFileSync('.scratch/army/clusters2.json', 'utf8'));
const rows = JSON.parse(fs.readFileSync('.scratch/army/clusterIcon.json', 'utf8'));
const manual = JSON.parse(fs.readFileSync('.scratch/army/labels3.json', 'utf8'));
const oldHint = JSON.parse(fs.readFileSync('.scratch/army/labels2.json', 'utf8'));
const iconLab = JSON.parse(fs.readFileSync('.scratch/army/iconlab.json', 'utf8'));
const { icons, avail } = JSON.parse(fs.readFileSync('.scratch/army/icons.json', 'utf8'));

const BASE = {
  Villager: 'villager', 'Fishing Ship': 'fishing', 'Trade Cart': 'trade', 'Trade Cog': 'trade', 'Transport Ship': 'transport',
  Monk: 'monk', Missionary: 'monk', 'Warrior Priest': 'monk',
  Archer: 'archer', Crossbowman: 'archer', Arbalester: 'archer', Longbowman: 'archer', 'Chu Ko Nu': 'archer', 'Plumed Archer': 'archer',
  'Genoese Crossbowman': 'archer', 'Rattan Archer': 'archer', 'Composite Bowman': 'archer', Slinger: 'archer', 'Fire Archer': 'archer',
  'Blackwood Archer': 'archer', 'Chakram Thrower': 'archer',
  Skirmisher: 'skirm', 'Imperial Skirmisher': 'skirm',
  'Cavalry Archer': 'cavarcher', 'Heavy Cavalry Archer': 'cavarcher', Mangudai: 'cavarcher', Kipchak: 'cavarcher', 'Camel Archer': 'cavarcher',
  Genitour: 'cavarcher', 'Bolas Rider': 'cavarcher', 'Mounted Crossbowman': 'cavarcher', 'Heavy Mounted Crossbowman': 'cavarcher',
  Arambai: 'cavarcher', Ratha: 'cavarcher', 'War Wagon': 'cavarcher', 'Xianbei Raider': 'cavarcher', 'Elephant Archer': 'elephant',
  'Scout Cavalry': 'lightcav', 'Light Cavalry': 'lightcav', Hussar: 'lightcav', 'Winged Hussar': 'lightcav', 'Steppe Lancer': 'lightcav',
  'Camel Scout': 'lightcav', 'Shrivamsha Rider': 'lightcav', 'Champi Scout': 'lightcav', 'Magyar Huszar': 'lightcav', 'Champi Runner': 'lightcav',
  Knight: 'cavalry', Cavalier: 'cavalry', Paladin: 'cavalry', Cataphract: 'cavalry', Boyar: 'cavalry', Leitis: 'cavalry', Monaspa: 'cavalry',
  Coustillier: 'cavalry', Konnik: 'cavalry', Keshik: 'cavalry', Tarkan: 'cavalry', Savar: 'cavalry', 'Hei Guang Cavalry': 'cavalry',
  'Iron Pagoda': 'cavalry', 'Tiger Cavalry': 'cavalry', Kona: 'cavalry', Jarl: 'cavalry', 'Cao Cao': 'cavalry', 'Liu Bei': 'cavalry', 'Sun Jian': 'cavalry',
  'Camel Rider': 'camel', 'Heavy Camel Rider': 'camel', 'Imperial Camel Rider': 'camel', Mameluke: 'camel', 'Flaming Camel': 'camel',
  'Battle Elephant': 'elephant', 'War Elephant': 'elephant', 'Ballista Elephant': 'elephant', 'Armored Elephant': 'siege', 'Siege Elephant': 'siege',
  Spearman: 'spear', Pikeman: 'spear', Halberdier: 'spear', Kamayuk: 'spear', 'Fire Lancer': 'spear',
  'Eagle Scout': 'eagle', 'Eagle Warrior': 'eagle',
  'Hand Cannoneer': 'gunpowder', Janissary: 'gunpowder', Conquistador: 'gunpowder', Grenadier: 'gunpowder',
  Mangonel: 'siege', Onager: 'siege', 'Siege Onager': 'siege', Scorpion: 'siege', 'Heavy Scorpion': 'siege', 'Battering Ram': 'siege',
  'Capped Ram': 'siege', 'Siege Ram': 'siege', 'Siege Tower': 'siege', 'Trebuchet (Packed)': 'siege', Trebuchet: 'siege', 'Traction Trebuchet': 'siege',
  'Mounted Trebuchet': 'siege', 'Bombard Cannon': 'siege', Petard: 'siege', Houfnice: 'siege', 'Organ Gun': 'siege', 'Rocket Cart': 'siege',
  'Heavy Rocket Cart': 'siege', 'Hussite Wagon': 'siege', 'War Chariot': 'cavarcher',
  Galley: 'ship', 'War Galley': 'ship', Galleon: 'ship', 'Fire Galley': 'fireship', 'Fire Ship': 'fireship', 'Fast Fire Ship': 'fireship', 'Demolition Raft': 'demoship',
  'Demolition Ship': 'demoship', 'Heavy Demolition Ship': 'demoship', 'Cannon Galleon': 'cannonship', Longship: 'ship', 'Turtle Ship': 'ship', Caravel: 'ship',
  Carrack: 'ship', Dromon: 'cannonship', 'Lou Chuan': 'ship', 'Dragon Ship': 'ship', Hulk: 'ship', 'War Hulk': 'ship', 'Catapult Galleon': 'cannonship', Thirisadai: 'ship',
  tech: 'tech', unknown: 'unknown',
};
const clsOf = (name) => BASE[name] ?? BASE[name.replace(/^(Elite|Heavy) /, '')] ?? 'infantry';
const picsByName = {};
for (const ic of icons) (picsByName[ic.name] ??= []).push(ic.pic);
const iconFor = (name) => picsByName[name]?.[0] ?? (name === 'Trebuchet' ? 29 : null);
const reqFor = (name) => (name === 'Villager' || name === 'tech' || name === 'unknown' ? null : name === 'Trebuchet' ? [29] : picsByName[name] ?? null);

const index = [];
const vecs = [];
const add = (unit, v, src) => {
  index.push({ unit, cls: clsOf(unit), icon: iconFor(unit), req: reqFor(unit), src });
  vecs.push(...v);
};
for (const ic of icons) add(ic.name, ic.v, 'icon');

const clusterLabel = {};
for (const r of rows) {
  if (manual[r.id] != null) { clusterLabel[r.id] = manual[r.id]; continue; }
  if (r.n < 3 || r.avg < 0.7) continue;
  if (oldHint[r.id] === 'tech') { clusterLabel[r.id] = 'tech'; continue; }
  const mt = r.top.match(/^(.+?):(\d+)(?: |$)/);
  if (!mt) continue;
  const [, name, cnt] = mt;
  if (+cnt / r.n >= 0.7) clusterLabel[r.id] = name;
}
const videoOf = (f) => { const b = f.split('/').pop(); return b.startsWith('t_') ? b.split('_')[1] : /^(f\d|rbw)/.test(b) ? 'oni' : b.split('_')[0]; };
let castN = 0;
const castMeta = [];
for (const [cid, label] of Object.entries(clusterLabel)) {
  for (const k of info[cid].members) {
    const m = all[k];
    let unit = label;
    if (label !== 'tech' && label !== 'unknown' && label !== 'Villager' && label !== 'Trebuchet') {
      const il = iconLab[k];
      if (il && il.s >= 0.7 && clsOf(il.name) === clsOf(label)) unit = il.name;
    }
    add(unit, m.v, 'cast');
    castMeta.push({ k, unit, video: videoOf(m.frame), civ: m.civ });
    castN++;
  }
}
const out = index.map(({ src, ...t }) => t);
fs.writeFileSync('data/army.json', JSON.stringify(out));
fs.writeFileSync('data/army.bin', Buffer.from(new Float32Array(vecs).buffer));
fs.writeFileSync('.scratch/army/castmeta.json', JSON.stringify(castMeta));
const used = [...new Set(out.map((t) => t.icon).filter((i) => i != null))];
for (const i of used) if (!fs.existsSync(`assets/units/${i}.png`)) fs.copyFileSync(`.scratch/allunits/${i}.png`, `assets/units/${i}.png`);
fs.writeFileSync('data/avail.json', JSON.stringify(avail));
const byCls = {};
for (const t of out) byCls[t.cls] = (byCls[t.cls] || 0) + 1;
console.log(`${out.length} templates (${icons.length} icons + ${castN} cast)`, JSON.stringify(byCls), 'labeled clusters', Object.keys(clusterLabel).length);
