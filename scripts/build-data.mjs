import fs from 'node:fs';

const data = JSON.parse(fs.readFileSync('ref/data.json', 'utf8'));
const strings = JSON.parse(fs.readFileSync('ref/strings_en.json', 'utf8'));
const curated = JSON.parse(fs.readFileSync('data/curated.json', 'utf8'));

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
  const uniqueTechs = pick('Unique Techs:').split('\n').map((l) => l.replace(/^•\s*/, '')).filter(Boolean);
  const id = name.toLowerCase();
  if (!fs.existsSync(`assets/emblems/${id}.png`)) throw new Error(`missing emblem for ${name}`);
  return {
    id,
    name,
    type,
    bonuses,
    uniqueUnits,
    uniqueTechs,
    teamBonus: pick('Team Bonus:'),
    bestUnits: curated[name] || null,
  };
});
fs.writeFileSync('data/civs.json', JSON.stringify(civs, null, 1));
const missing = civs.filter((c) => !c.bestUnits).map((c) => c.name);
console.log(`civs: ${civs.length}, without curated best units: ${missing.join(', ') || 'none'}`);
