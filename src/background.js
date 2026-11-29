import { FRAME_H, prepareTemplates, detect, recheck, mirrorDet } from './detector.js';
import { groupTeams } from './teams.js';
import { emblemColor, dominantColor, hueName } from './colors.js';
import { findBoxes, classifyBox, prepareArmy, readBoxCount } from './army.js';
import { colorTextLines, lineBitmap, parseListName } from './namelist.js';
import { prepareListAges, findListAge } from './listage.js';
import { prepareNames, matchToken, aliasCore, matchMap, matchCiv } from './players.js';

const ELO_URL = 'https://aoe-elo.com/api?request=players';
const LADDER_URL = 'https://aoe-api.worldsedgelink.com/community/leaderboard/getLeaderBoard2?leaderboard_id=3&title=age2&sortBy=1&count=200&start=';
const LADDER_SIZE = 2000;
const NAMES_TTL_MS = 12 * 3600 * 1000;
const OCR_TIMEOUT_MS = 25000;

let templatesPromise;
let civsPromise;
let matchupsPromise;

function loadMatchups() {
  matchupsPromise ??= fetch(chrome.runtime.getURL('data/matchups.json')).then((r) => r.json()).catch(() => null);
  return matchupsPromise;
}

function combine(m, a, b) {
  const ab = m?.[a]?.[b], ba = m?.[b]?.[a];
  const n = (ab?.[1] || 0) + (ba?.[1] || 0);
  if (!n) return null;
  const p = ((ab ? ab[0] * ab[1] : 0) + (ba ? (100 - ba[0]) * ba[1] : 0)) / n;
  return { p, n };
}

async function matchupFor(teams, civs, map) {
  if (teams?.length !== 2 || teams[0].length !== 1 || teams[1].length !== 1) return null;
  const data = await loadMatchups();
  const a = civs[teams[0][0].civ]?.name, b = civs[teams[1][0].civ]?.name;
  if (!data || !a || !b || a === b) return null;
  const pack = (r, onMap) => ({ p: [Math.round(r.p * 10) / 10, Math.round((100 - r.p) * 10) / 10], games: r.n, map: onMap });
  const onMap = map ? combine(data.pairMaps?.[map], a, b) : null;
  if (onMap && onMap.n >= 40) return pack(onMap, map);
  const r = combine(data.top, a, b);
  return r && r.n >= 40 ? pack(r, null) : null;
}
let namesPromise;
let armyPromise;
let agesPromise;

let listAgesPromise;

function loadListAges() {
  listAgesPromise ??= Promise.all([
    fetch(chrome.runtime.getURL('data/listages.json')).then((r) => r.json()),
    fetch(chrome.runtime.getURL('data/listages.bin')).then((r) => r.arrayBuffer()),
  ]).then(([index, buf]) => prepareListAges(index, buf));
  return listAgesPromise;
}

function loadAges() {
  agesPromise ??= Promise.all([
    fetch(chrome.runtime.getURL('data/ages.json')).then((r) => r.json()),
    fetch(chrome.runtime.getURL('data/ages.bin')).then((r) => r.arrayBuffer()),
  ]).then(([index, buf]) => prepareTemplates(index, buf));
  return agesPromise;
}

const AGE_NUM = { dark: 1, feudal: 2, castle: 3, imperial: 4 };
const AGE_BAND = 110;

async function findAges(frame) {
  const templates = await loadAges();
  const { native, canvas } = frame;
  const k = 1080 / native.height;
  const W = Math.round(native.width * k);
  const c = new OffscreenCanvas(W, AGE_BAND);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, native.width, AGE_BAND / k, 0, 0, W, AGE_BAND);
  const band = ctx.getImageData(0, 0, W, AGE_BAND);
  return detect(band, templates, { solo: 0.8, minScore: 0.75, minMargin: 0.02, sweep: false }).map((d) => {
    const up = d.civ.endsWith('_up');
    return { x: d.x, cx: d.x * native.width, cy: (d.y * AGE_BAND) / k, age: AGE_NUM[d.civ.replace('_up', '')] - (up ? 1 : 0), label: d.civ };
  });
}

async function applyAges(frame, teams) {
  const icons = await findAges(frame).catch((e) => (console.warn('aoe2ov ages:', e), []));
  const lines = await listLines(frame).catch(() => []);
  const entries = teams.flat();
  for (const e of entries) delete e.age;
  const colorN = {};
  for (const e of entries) if (e.color) colorN[e.color] = (colorN[e.color] || 0) + 1;
  for (const e of entries) {
    if (!e.color || colorN[e.color] !== 1) continue;
    const ages = lines.filter((pl) => pl.line.color === e.color && pl.age).map((pl) => pl.age);
    if (ages.length && ages.every((a) => a === ages[0])) { e.age = ages[0]; e.ageFrom = 'list'; }
  }
  const oneVsOne = teams.length === 2 && teams[0].length === 1 && teams[1].length === 1;
  if (oneVsOne) {
    for (const [si, side] of teams.entries()) {
      const e = side[0];
      const half = e.half ?? (e.x != null && (teams[0][0].x < 0.5) !== (teams[1][0].x < 0.5) ? (e.x < 0.5 ? 0 : 1) : si);
      const mine = icons.filter((i) => (i.x < 0.5 ? 0 : 1) === half).sort((a, b) => a.cy - b.cy)[0];
      if (mine && e.age == null) e.age = mine.age;
    }
  } else if (frame.armyBoxes?.length) {
    const counts = {};
    for (const e of entries) if (e.color) counts[e.color] = (counts[e.color] || 0) + 1;
    for (const icon of icons) {
      const below = frame.armyBoxes
        .filter((b) => b.color && b.y > icon.cy && Math.abs(b.x + b.w / 2 - icon.cx) < 6 * b.w)
        .sort((a, b) => Math.abs(a.x + a.w / 2 - icon.cx) + Math.abs(a.y - icon.cy) - (Math.abs(b.x + b.w / 2 - icon.cx) + Math.abs(b.y - icon.cy)))[0];
      const e = below && counts[below.color] === 1 ? entries.find((x) => x.color === below.color) : null;
      if (e && e.age == null) e.age = icon.age;
    }
  }
  const known = entries.map((e) => e.age ?? e.unitAge).filter(Boolean);
  for (const e of entries) {
    e.ageSrc = e.age != null ? 'icon' : e.unitAge ? 'units' : known.length ? 'others' : null;
    delete e.ageFrom;
    e.age ??= e.unitAge || (known.length ? Math.min(...known) : null);
    delete e.unitAge;
  }
}

function loadArmy() {
  armyPromise ??= Promise.all([
    fetch(chrome.runtime.getURL('data/army.json')).then((r) => r.json()),
    fetch(chrome.runtime.getURL('data/army.bin')).then((r) => r.arrayBuffer()),
    fetch(chrome.runtime.getURL('data/digits.json')).then((r) => r.json()),
    fetch(chrome.runtime.getURL('data/avail.json')).then((r) => r.json()),
    fetch(chrome.runtime.getURL('data/unitage.json')).then((r) => r.json()),
  ]).then(([index, buf, digits, avail, unitAge]) => ({ templates: prepareArmy(index, buf), digits, avail, unitAge }));
  return armyPromise;
}

const ARMY_MIN_SCORE = 0.78;
const LOOSE = { minV: 75, minS: 0.36 };
const NON_MILITARY = new Set(['villager', 'fishing', 'trade', 'tech', 'unknown', 'transport']);

async function decodeNative(dataUrl) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

function sideColors(boxes, W) {
  return [0, 1].map((h) => {
    let r = 0, g = 0, bl = 0, n = 0;
    for (const b of boxes) {
      if (!b.rgb || (b.x + b.w / 2 < W / 2 ? 0 : 1) !== h) continue;
      r += b.rgb[0]; g += b.rgb[1]; bl += b.rgb[2]; n++;
    }
    if (n < 2) return null;
    const m = Math.max(r, g, bl) || 1;
    return hueName((r * 255) / m, (g * 255) / m, (bl * 255) / m);
  });
}

async function findArmies(frame, teams, civs, extras = []) {
  const { templates, digits, avail, unitAge } = await loadArmy();
  const img = frame.native;
  const allBoxes = (im) => {
    const strict = findBoxes(im);
    const loose = findBoxes(im, LOOSE).filter((b) => !strict.some((t) => Math.abs(t.x - b.x) < t.w / 2 && Math.abs(t.y - b.y) < t.h / 2) && readBoxCount(im, b, digits) != null);
    return [...strict, ...loose.map((b) => ({ ...b, loose: true }))];
  };
  const boxes = allBoxes(img);
  if (!boxes.length) return null;
  const oneVsOne = teams.length === 2 && teams[0].length === 1 && teams[1].length === 1;
  const strictColors = sideColors(boxes.filter((b) => !b.loose), img.width);
  const looseColors = sideColors(boxes.filter((b) => b.loose), img.width);
  const halfColors = strictColors.map((c, i) => c ?? looseColors[i]);
  let leftEntry = 0;
  if (oneVsOne) {
    const a = teams[0][0], b = teams[1][0], hc = halfColors;
    let le = null;
    if (hc[0] && hc[1] && hc[0] !== hc[1]) {
      if (a.color === hc[0] && b.color === hc[1]) le = 0;
      else if (a.color === hc[1] && b.color === hc[0]) le = 1;
    }
    if (le == null && a.x != null && b.x != null && (a.x < 0.5) !== (b.x < 0.5)) le = a.x < 0.5 ? 0 : 1;
    if (le == null && hc[0] && (a.color === hc[0]) !== (b.color === hc[0])) le = a.color === hc[0] ? 0 : 1;
    if (le == null && hc[1] && (a.color === hc[1]) !== (b.color === hc[1])) le = a.color === hc[1] ? 1 : 0;
    leftEntry = le ?? 0;
    if (hc[0] && hc[1] && hc[0] !== hc[1]) {
      (leftEntry === 0 ? a : b).color = hc[0];
      (leftEntry === 0 ? b : a).color = hc[1];
    }
  }
  const entries = teams.flatMap((side, si) => side.map((e) => ({ e, si })));
  frame.armyBoxes = boxes;
  if (oneVsOne) {
    teams[0][0].half = leftEntry === 0 ? 0 : 1;
    teams[1][0].half = leftEntry === 0 ? 1 : 0;
  }
  const colorCount = {};
  for (const { e } of entries) if (e.color) colorCount[e.color] = (colorCount[e.color] || 0) + 1;
  const ownerOf = (b) => {
    const half = b.x + b.w / 2 < img.width / 2 ? 0 : 1;
    if (oneVsOne) return entries[half === 0 ? leftEntry : 1 - leftEntry];
    if (b.color && colorCount[b.color] === 1) return entries.find(({ e }) => e.color === b.color);
    return teams.length === 2 ? { e: null, si: half } : null;
  };
  const allowCache = new Map();
  const allowedFor = (civId) => {
    if (!civId || !avail?.[civId]) return null;
    if (!allowCache.has(civId)) {
      const ok = new Set(avail[civId]);
      allowCache.set(civId, (t) => !t.req || t.req.some((r) => ok.has(r)));
    }
    return allowCache.get(civId);
  };
  const frames = [img];
  for (const u of extras) {
    try { frames.push(await decodeNative(u)); } catch {}
  }
  const slots = boxes.map((b) => ({ b, owner: ownerOf(b), votes: new Map(), counts: [] }));
  const S = boxes[0].w;
  for (const [fi, im] of frames.entries()) {
    const bx = fi === 0 ? boxes : allBoxes(im);
    const pairs = fi === 0
      ? slots.map((slot) => [slot, slot.b])
      : slots.map((slot) => [slot, bx.find((b) => Math.abs(slot.b.x - b.x) < S / 2 && Math.abs(slot.b.y - b.y) < S / 2)]).filter(([, b]) => b);
    for (const [slot, b] of pairs) {
      const c = classifyBox(im, b, templates, allowedFor(slot.owner?.e?.civ));
      if (c && c.score >= 0.55) {
        const v = slot.votes.get(c.unit) || { c, sum: 0, n: 0 };
        v.sum += c.score; v.n++;
        slot.votes.set(c.unit, v);
      }
      const n = readBoxCount(im, b, digits);
      if (n != null) slot.counts.push(n);
    }
  }
  const armies = teams.map(() => ({}));
  let seen = 0;
  for (const sl of slots) {
    if (!sl.owner) continue;
    const best = [...sl.votes.values()].sort((p, q) => q.sum - p.sum)[0];
    if (!best) continue;
    const avg = best.sum / best.n;
    if (avg < ARMY_MIN_SCORE || NON_MILITARY.has(best.c.cls)) continue;
    const freq = {};
    for (const n of sl.counts) freq[n] = (freq[n] || 0) + 1;
    const n = sl.counts.length ? +Object.entries(freq).sort((p, q) => q[1] - p[1] || q[0] - p[0])[0][0] : 1;
    const ua = unitAge?.[best.c.unit];
    if (sl.owner.e && ua && !best.c.converted) sl.owner.e.unitAge = Math.max(sl.owner.e.unitAge || 0, ua);
    const a = armies[sl.owner.si];
    a[best.c.unit] ??= { unit: best.c.unit, cls: best.c.cls, icon: best.c.icon, n: 0 };
    a[best.c.unit].n += n || 1;
    seen++;
  }
  if (!seen) return [];
  return armies.map((a) => Object.values(a).sort((x, y) => y.n - x.n));
}
const busy = new Set();

function loadTemplates() {
  templatesPromise ??= Promise.all([
    fetch(chrome.runtime.getURL('data/templates.json')).then((r) => r.json()),
    fetch(chrome.runtime.getURL('data/templates.bin')).then((r) => r.arrayBuffer()),
  ]).then(([index, buf]) => prepareTemplates(index, buf));
  return templatesPromise;
}

function loadCivs() {
  civsPromise ??= fetch(chrome.runtime.getURL('data/civs.json'))
    .then((r) => r.json())
    .then((list) => Object.fromEntries(list.map((c) => [c.id, c])));
  return civsPromise;
}

async function fetchLadder() {
  const pages = [];
  for (let start = 1; start <= LADDER_SIZE; start += 200) pages.push(fetch(LADDER_URL + start).then((r) => r.json()));
  const out = [];
  for (const d of await Promise.all(pages)) {
    const groups = new Map((d.statGroups || []).map((g) => [g.id, g]));
    for (const st of d.leaderboardStats || []) {
      const m = groups.get(st.statgroup_id)?.members?.[0];
      if (m) out.push({ alias: m.alias, rating: st.rating });
    }
  }
  if (!out.length) throw new Error('empty ladder');
  return out;
}

async function fetchTournamentNames() {
  const players = await (await fetch(ELO_URL)).json();
  return players.map((p) => p.name);
}

async function fetchNameList() {
  const { names } = await chrome.storage.local.get('names');
  if (names && Date.now() - names.at < NAMES_TTL_MS) return names.list;
  const [ladder, tournament] = await Promise.all([fetchLadder().catch(() => []), fetchTournamentNames().catch(() => [])]);
  if (!ladder.length && !tournament.length) return names?.list ?? [];
  const list = [];
  for (const p of ladder) {
    const core = aliasCore(p.alias);
    list.push({ name: core, key: p.alias, elo: p.rating }, { name: core, key: core, elo: p.rating });
  }
  for (const n of tournament) list.push({ name: n, key: n, elo: null });
  await chrome.storage.local.set({ names: { at: Date.now(), list } });
  await chrome.storage.local.remove('elo');
  return list;
}

function loadNames() {
  namesPromise ??= fetchNameList().then(prepareNames);
  return namesPromise;
}

async function decode(dataUrl) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const native = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  const sw = Math.round((bitmap.width * FRAME_H) / bitmap.height);
  const sc = new OffscreenCanvas(sw, FRAME_H);
  const sctx = sc.getContext('2d', { willReadFrequently: true });
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(bitmap, 0, 0, sw, FRAME_H);
  return { native, small: sctx.getImageData(0, 0, sw, FRAME_H), canvas };
}

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (existing.length) return;
  await chrome.offscreen.createDocument({ url: 'src/offscreen.html', reasons: ['WORKERS'], justification: 'OCR of player names in the video frame' });
}

function warmOcr() {
  return ensureOffscreen()
    .then(() => chrome.runtime.sendMessage({ target: 'offscreen', type: 'warm' }))
    .catch(() => {});
}

async function cropDataUrl(canvas, r) {
  const c = new OffscreenCanvas(r.w, r.h);
  c.getContext('2d').drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
  const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

function nameRegions(det, W, H, layout) {
  const s = det.size * H, cx = det.x * W, cy = det.y * H;
  const clip = (x, y, w, h) => {
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    return { x: x0, y: y0, w: Math.max(1, Math.min(W, Math.round(x + w)) - x0), h: Math.max(1, Math.min(H, Math.round(y + h)) - y0) };
  };
  const block = clip(cx - 6.5 * s, cy - 1.4 * s, 7.5 * s, 4 * s);
  const strip = clip(cx - 10 * s, cy - 0.75 * s, 9.4 * s, 1.5 * s);
  const right = clip(cx + 0.5 * s, cy - 1.6 * s, 11 * s, 2.8 * s);
  const kinds = layout === 'row' ? [block, right] : layout === 'column' ? [strip, right] : [block, strip, right];
  return kinds.map((r) => ({ ...r, fallback: r === right }));
}

function layoutOf(teams) {
  const flat = teams.flat();
  const tol = Math.max(...flat.map((d) => d.size)) * 0.6;
  if (flat.every((d) => Math.abs(d.y - flat[0].y) < tol)) return 'row';
  if (teams.every((t) => t.every((d) => Math.abs(d.x - t[0].x) < tol * 2))) return 'column';
  return 'mixed';
}

async function findMap(frame) {
  const data = await loadMatchups();
  const names = data?.maps ? [...new Set(Object.values(data.maps).flatMap((m) => Object.keys(m)))] : [];
  if (!names.length) return null;
  const { native, canvas } = frame;
  const r = { x: Math.round(native.width * 0.3), y: Math.round(native.height * 0.8), w: Math.round(native.width * 0.32), h: Math.round(native.height * 0.2) };
  const res = await Promise.race([
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'ocr', crops: [{ id: 'map', scale: 2, dataUrl: await cropDataUrl(canvas, r) }] }),
    new Promise((resolve) => setTimeout(() => resolve(null), OCR_TIMEOUT_MS)),
  ]);
  const lines = res?.results?.[0]?.lines ?? [];
  return matchMap(lines, names);
}

function mapRates(teams, map, data, civs) {
  if (!map || !data?.maps) return null;
  return teams.map((side) =>
    side.map((e) => {
      const r = data.maps[civs[e.civ]?.name]?.[map];
      return r && r[1] >= 40 ? { wr: r[0], games: r[1] } : null;
    })
  );
}

async function findPlayers(frame, teams) {
  const { native, canvas } = frame;
  const W = native.width, H = native.height;
  const flat = teams.flat();
  const layout = layoutOf(teams);
  const crops = [];
  for (const [i, det] of flat.entries())
    for (const [j, r] of nameRegions(det, W, H, layout).entries()) crops.push({ id: `${i}:${j}`, r, fallback: r.fallback, owner: i, dataUrl: await cropDataUrl(canvas, r) });
  await ensureOffscreen();
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ error: 'ocr timeout' }), OCR_TIMEOUT_MS));
  const [names, res] = await Promise.all([
    loadNames(),
    Promise.race([chrome.runtime.sendMessage({ target: 'offscreen', type: 'ocr', crops: crops.map(({ id, dataUrl }) => ({ id, dataUrl })) }), timeout]),
  ]);
  if (res?.error) console.warn('aoe2ov ocr:', res.error);
  if (!res || res.error || !names.length) return new Map();
  const cands = [];
  for (const { id, words } of res.results) {
    const crop = crops.find((c) => c.id === id);
    const r = crop.r;
    for (const w of words) {
      const m = matchToken(w.text, names);
      if (!m) continue;
      const wx = r.x + (w.x0 + w.x1) / 2, wy = r.y + (w.y0 + w.y1) / 2;
      const color = dominantColor(native, r.x + w.x0, r.y + w.y0, r.x + w.x1, r.y + w.y1, { minVotes: 8, minShare: 0.6, minTextShare: 0.35 });
      flat.forEach((det, k) => {
        if (crop.fallback && k !== crop.owner) return;
        const s = det.size * H;
        const dx = (wx - det.x * W) / s, dy = (wy - det.y * H) / s;
        if (dx > 12 || dx < -10.5 || Math.abs(dy) > 3) return;
        const cost = Math.min(Math.hypot(dx + 1.5, dy), Math.hypot(dx - 3, dy) + 0.5);
        cands.push({ k, player: m.player, color, fallback: crop.fallback, cost: cost + m.dist * 2 });
      });
    }
  }
  cands.sort((a, b) => a.fallback - b.fallback || a.cost - b.cost);
  const byDet = new Map(), used = new Set();
  for (const c of cands) {
    if (byDet.has(c.k) || used.has(c.player.name.toLowerCase())) continue;
    byDet.set(c.k, { name: c.player.name, elo: c.player.elo, color: c.color });
    used.add(c.player.name.toLowerCase());
  }
  return byDet;
}

async function bitmapDataUrl(bm) {
  const c = new OffscreenCanvas(bm.width, bm.height);
  c.getContext('2d').putImageData(new ImageData(bm.data, bm.width, bm.height), 0, 0);
  const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

const RAW_NAME = /^[A-Za-z0-9_.\-]{3,20}$/;

const LIST_COLORS = ['blue', 'red', 'green', 'yellow', 'cyan', 'purple', 'orange'];

async function listLines(frame) {
  if (frame.listLines) return frame.listLines;
  const lines = colorTextLines(frame.native, LIST_COLORS).sort((a, b) => b.w - a.w).slice(0, 9);
  const out = [];
  if (lines.length) {
    const crops = [];
    for (const [i, l] of lines.entries())
      for (const mode of ['contrast', 'gray', 'bright']) crops.push({ id: `L${i}:${mode}`, mode: 'line', scale: 3, dataUrl: await bitmapDataUrl(lineBitmap(frame.native, l, l.color, 4, mode)) });
    await ensureOffscreen();
    const [names, res] = await Promise.all([
      loadNames(),
      Promise.race([chrome.runtime.sendMessage({ target: 'offscreen', type: 'ocr', crops }), new Promise((r) => setTimeout(() => r(null), OCR_TIMEOUT_MS))]),
    ]);
    const best = new Map();
    for (const r of res?.results || []) {
      const line = lines[+r.id.slice(1).split(':')[0]];
      const parsed = r.text && parseListName(r.text);
      if (!line || !parsed) continue;
      const m = names.length ? matchToken(parsed.name, names) : null;
      let found = null;
      if (m) found = { name: m.player.name, elo: m.player.elo ?? parsed.elo, score: 10 + m.player.n.length - m.dist * 3 };
      else {
        const core = aliasCore(parsed.name).replace(/[^A-Za-z0-9_.\-]/g, '');
        if (RAW_NAME.test(core) && r.conf >= 70) found = { name: core, elo: parsed.elo, score: r.conf / 20 };
      }
      const prev = best.get(line);
      if (!prev || (found?.score ?? 0) > (prev.found?.score ?? 0)) best.set(line, { line, found });
    }
    const T = await loadListAges().catch(() => null);
    for (const pl of best.values()) {
      const a = T ? findListAge(frame.native, pl.line, T, { minScore: 0.85 }) : null;
      if (a) pl.age = a.age;
      out.push(pl);
    }
  }
  frame.listLines = out;
  return out;
}

async function applyListNames(frame, teams, recolor = true) {
  const lines = await listLines(frame).catch((e) => (console.warn('aoe2ov list names:', e), []));
  if (!lines.length) return;
  const W = frame.native.width, H = frame.native.height;
  const entries = teams.flat();
  const taken = new Set();
  for (const e of entries) {
    if (e.x == null || e.y == null) continue;
    const ex = e.x * W, ey = e.y * H;
    const hit = lines.find((pl) => pl.found && !taken.has(pl) && ey >= pl.line.y - pl.line.h * 0.8 && ey <= pl.line.y + pl.line.h * 1.8 && ex > pl.line.x + pl.line.w && ex < pl.line.x + pl.line.w + pl.line.h * 14);
    if (!hit || (!recolor && e.color && e.color !== hit.line.color)) continue;
    taken.add(hit);
    e.color = hit.line.color;
    e.player = { name: hit.found.name, elo: hit.found.elo ?? null };
  }
  const byColor = new Map();
  for (const pl of lines) {
    if (taken.has(pl) || !pl.found) continue;
    const prev = byColor.get(pl.line.color);
    if (!prev || pl.found.score > prev.score) byColor.set(pl.line.color, pl.found);
  }
  const counts = {};
  for (const e of entries) if (e.color) counts[e.color] = (counts[e.color] || 0) + 1;
  for (const e of entries) {
    const f = e.color && counts[e.color] === 1 ? byColor.get(e.color) : null;
    if (f) e.player = { name: f.name, elo: f.elo ?? null };
  }
}

function unchanged(known, again) {
  const hits = again.filter(Boolean);
  return hits.length >= Math.ceil(known.length / 2) && again.every((r, i) => !r || r.civ === known[i].civ);
}

const validTeams = (t) => t && t.every((side) => side.length) && new Set(t.flat().map((d) => d.civ)).size >= 2;

function findTeams(frame, templates, prevSize, scope) {
  const sizes = prevSize ? (() => { const s = Math.round(prevSize * FRAME_H); return [s - 1, s, s + 1]; })() : undefined;
  const top = [0, 0.2];
  const attempts =
    scope === 'top' ? (sizes ? [{ yRange: top, sizes }, { yRange: top }] : [{ yRange: top }]) : sizes ? [{ sizes }, {}] : [{}];
  for (const opts of attempts) {
    const dets = detect(frame.small, templates, opts);
    const grouped = dets.length >= 2 ? groupTeams(dets) : null;
    if (validTeams(grouped)) return { dets, grouped };
    if (scope === 'top') {
      const loose = dets.length ? dets : detect(frame.small, templates, { ...opts, solo: 0.8 });
      const lone = loose.filter((d) => d.y < 0.09 && d.x > 0.2 && d.x < 0.8 && Math.abs(d.x - 0.5) > 0.05).sort((a, b) => b.score - a.score)[0];
      const other = lone && mirrorDet(frame.small, templates, lone);
      if (other) {
        const pair = [lone, other];
        const g = groupTeams(pair);
        if (validTeams(g)) return { dets: pair, grouped: g };
      }
    }
  }
  return null;
}

async function findTeamsByText(frame, civs) {
  const { native, canvas } = frame;
  const W = native.width, H = native.height;
  const r = { x: 0, y: 0, w: W, h: Math.round(H * 0.13) };
  await ensureOffscreen();
  const [names, res] = await Promise.all([
    loadNames(),
    Promise.race([
      chrome.runtime.sendMessage({ target: 'offscreen', type: 'ocr', crops: [{ id: 'top', scale: 2, dataUrl: await cropDataUrl(canvas, r) }] }),
      new Promise((resolve) => setTimeout(() => resolve(null), OCR_TIMEOUT_MS)),
    ]),
  ]);
  const words = res?.results?.[0]?.words ?? [];
  const civByName = new Map(Object.values(civs).map((c) => [c.name, c.id]));
  const civNames = [...civByName.keys()];
  const center = (w) => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 });
  const found = [];
  const sorted = [...words].sort((a, b) => a.x0 - b.x0);
  const merged = [...words];
  for (const a of sorted)
    for (const b of sorted) {
      const h = Math.max(a.y1 - a.y0, b.y1 - b.y0);
      if (b === a || b.x0 <= a.x0 || b.x0 < a.x1 - h * 1.5 || b.x0 - a.x1 > h * 1.2 || Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2) > h * 0.5) continue;
      merged.push({ text: a.text + b.text, x0: a.x0, y0: Math.min(a.y0, b.y0), x1: b.x1, y1: Math.max(a.y1, b.y1) });
    }
  for (const w of merged) {
    const name = matchCiv(w.text, civNames);
    if (!name) continue;
    const c = center(w);
    found.push({ civ: civByName.get(name), x: c.x, y: c.y, h: w.y1 - w.y0, len: w.text.length, w });
  }
  found.sort((a, b) => a.len - b.len);
  const unique = [];
  for (const f of found)
    if (!unique.some((u) => u.civ === f.civ && Math.abs(u.x - f.x) < W * 0.06 && Math.abs(u.y - f.y) < u.h * 1.5)) unique.push(f);
  const rows = [];
  for (const f of [...unique].sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(r.y - f.y) < Math.max(r.h, f.h) * 0.6);
    if (row) row.items.push(f);
    else rows.push({ y: f.y, h: f.h, items: [f] });
  }
  const line = rows
    .map((r) => r.items)
    .filter((items) => items.some((f) => f.x < W / 2) && items.some((f) => f.x >= W / 2))
    .sort((a, b) => b.length - a.length)[0];
  if (!line) return null;
  const seen = new Set();
  const picked = line.filter((f) => {
    const key = `${f.x < W / 2}:${f.civ}`;
    return !seen.has(key) && seen.add(key);
  });
  const sides = [picked.filter((f) => f.x < W / 2), picked.filter((f) => f.x >= W / 2)].map((side) => side.sort((a, b) => a.x - b.x));
  if (!sides[0].length || !sides[1].length || sides.some((s) => s.length > 4)) return null;
  const playerWords = words
    .map((w) => ({ w, m: names.length ? matchToken(w.text, names) : null, ...center(w) }))
    .filter((p) => p.m && !matchCiv(p.w.text, civNames));
  const cands = [];
  sides.forEach((side, si) =>
    side.forEach((f, fi) => {
      for (const p of playerWords) {
        if ((p.x < W / 2) !== (si === 0)) continue;
        const d = Math.hypot((p.x - f.x) / W, (p.y - f.y) / H);
        if (d < 0.15) cands.push({ key: `${si}:${fi}`, p, d });
      }
    })
  );
  cands.sort((a, b) => a.d - b.d);
  const assigned = new Map(), used = new Set();
  for (const c of cands) {
    if (assigned.has(c.key) || used.has(c.p.m.player.name)) continue;
    assigned.set(c.key, c.p);
    used.add(c.p.m.player.name);
  }
  const colorOf = (w) => dominantColor(native, w.x0, w.y0, w.x1, w.y1, { minVotes: 8, minShare: 0.6, minTextShare: 0.35 });
  const barColor = (w) => {
    const h = w.y1 - w.y0;
    return dominantColor(native, w.x0 - h, w.y1, w.x1 + h, w.y1 + 2 * h, { minVotes: 20, minShare: 0.7 });
  };
  return sides.map((side, si) =>
    side.map((f, fi) => {
      const p = assigned.get(`${si}:${fi}`);
      return {
        civ: f.civ,
        x: +(f.x / W).toFixed(3),
        y: +(f.y / H).toFixed(3),
        color: (p && colorOf(p.w)) ?? colorOf(f.w) ?? barColor(f.w) ?? null,
        player: p ? { name: p.m.player.name, elo: p.m.player.elo } : null,
      };
    })
  );
}

async function analyze(tabKey, dataUrl, force, extra = []) {
  const times = {};
  let t = performance.now();
  const lap = (k) => { const n = performance.now(); times[k] = Math.round(n - t); t = n; };
  const warm = warmOcr();
  loadNames().catch(() => {});
  const [templates, civs, frame] = await Promise.all([loadTemplates(), loadCivs(), decode(dataUrl)]);
  lap('decode');
  const prev = (await chrome.storage.session.get(tabKey))[tabKey];
  if (prev && !force && prev.mode !== 'text' && unchanged(prev.dets, recheck(frame.small, templates, prev.dets))) {
    lap('recheck');
    const data = await loadMatchups();
    const armies = await findArmies(frame, prev.teams, civs, extra).catch((e) => (console.warn('aoe2ov army:', e), null));
    await applyAges(frame, prev.teams);
    return { status: 'same', armies, teams: prev.teams, map: prev.map, mapRates: mapRates(prev.teams, prev.map, data, civs), matchup: await matchupFor(prev.teams, civs, prev.map), civs, times };
  }
  let found = findTeams(frame, templates, prev?.size, 'top');
  lap('detect');
  if (!found) {
    await warm;
    const textTeams = await findTeamsByText(frame, civs).catch((e) => (console.warn('aoe2ov text:', e), null));
    lap('text');
    if (textTeams) {
      const map = await findMap(frame).catch(() => null);
      lap('map');
      await chrome.storage.session.set({ [tabKey]: { mode: 'text', dets: [], teams: textTeams, map } });
      await applyListNames(frame, textTeams);
      const armies = await findArmies(frame, textTeams, civs, extra).catch(() => null);
      await applyListNames(frame, textTeams, false);
      await applyAges(frame, textTeams);
      const data = await loadMatchups();
      return { status: prev ? 'changed' : 'found', armies, teams: textTeams, map, mapRates: mapRates(textTeams, map, data, civs), matchup: await matchupFor(textTeams, civs, map), civs, times };
    }
    found = findTeams(frame, templates, prev?.size, 'full');
    lap('detectFull');
  }
  if (!found) return { status: 'none', teams: prev?.teams ?? null, civs, times };
  const { dets, grouped } = found;
  await warm;
  lap('ocrWarm');
  const players = await findPlayers(frame, grouped).catch((e) => (console.warn('aoe2ov players:', e), new Map()));
  lap('ocr');
  const map = await findMap(frame).catch(() => null);
  lap('map');
  let k = 0;
  const layout = layoutOf(grouped);
  const teams = grouped.map((side) =>
    side.map((det) => {
      const same = dets.filter((d) => d.civ === det.civ && (d.x < 0.5) === (det.x < 0.5));
      const found = players.get(k++) ?? null;
      const color = found?.color ?? emblemColor(frame.native, det, layout) ?? null;
      return { civ: det.civ, x: +det.x.toFixed(3), y: +det.y.toFixed(3), color, player: found && { name: found.name, elo: found.elo } };
    })
  );
  const size = dets.map((d) => d.size).sort((a, b) => a - b)[dets.length >> 1];
  await applyListNames(frame, teams);
  const armies = await findArmies(frame, teams, civs, extra).catch((e) => (console.warn('aoe2ov army:', e), null));
  await applyListNames(frame, teams, false);
  lap('army+names');
  await applyAges(frame, teams);
  lap('ages');
  await chrome.storage.session.set({ [tabKey]: { dets, teams, size, map } });
  const data = await loadMatchups();
  return { status: prev ? 'changed' : 'found', armies, teams, map, mapRates: mapRates(teams, map, data, civs), matchup: await matchupFor(teams, civs, map), civs, times };
}

const ICON = { 16: 'icons/icon16.png', 32: 'icons/icon32.png', 48: 'icons/icon48.png' };
const ICON_SCAN = { 16: 'icons/scan16.png', 32: 'icons/scan32.png', 48: 'icons/scan48.png' };
const blinkers = new Map();

function startScanIndicator(tabId) {
  stopScanIndicator(tabId);
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#d99a1e' }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: '…' }).catch(() => {});
  let on = false;
  const tick = () => {
    on = !on;
    chrome.action.setIcon({ tabId, path: on ? ICON_SCAN : ICON }).catch(() => {});
  };
  tick();
  blinkers.set(tabId, setInterval(tick, 350));
}

function stopScanIndicator(tabId, state) {
  clearInterval(blinkers.get(tabId));
  blinkers.delete(tabId);
  chrome.action.setIcon({ tabId, path: ICON }).catch(() => {});
  flashBadge(tabId, state);
}

function flashBadge(tabId, state) {
  if (state !== 'none' && state !== 'error') {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    return;
  }
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#c0392b' }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: state === 'none' ? '?' : '!' }).catch(() => {});
  setTimeout(() => chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {}), 3000);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'hello' && sender.tab?.id != null) {
    chrome.action.enable(sender.tab.id).catch(() => {});
    return false;
  }
  if (msg?.type === 'badge' && sender.tab?.id != null) {
    if (msg.state === 'scanning') startScanIndicator(sender.tab.id);
    else flashBadge(sender.tab.id, msg.state);
    return false;
  }
  if (msg?.type !== 'frame') return false;
  const tabId = sender.tab?.id;
  const key = `${tabId}:${msg.videoId}`;
  if (busy.has(key)) {
    reply({ status: 'busy' });
    return false;
  }
  busy.add(key);
  const t0 = performance.now();
  if (tabId != null) startScanIndicator(tabId);
  let state = 'error';
  analyze(key, msg.dataUrl, msg.force, Array.isArray(msg.extra) ? msg.extra.slice(0, 4) : [])
    .then((r) => {
      state = r.status;
      reply({ ...r, ms: Math.round(performance.now() - t0) });
    })
    .catch((e) => reply({ status: 'error', error: String(e) }))
    .finally(() => {
      busy.delete(key);
      if (tabId != null) stopScanIndicator(tabId, state);
    });
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const all = await chrome.storage.session.get(null);
  await chrome.storage.session.remove(Object.keys(all).filter((k) => k.startsWith(`${tabId}:`)));
});

chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, { type: 'toggle' }).catch(() => flashBadge(tab.id, 'error'));
});

chrome.action.disable();
chrome.runtime.onInstalled.addListener(() => chrome.action.disable());
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') chrome.action.disable(tabId).catch(() => {});
});
