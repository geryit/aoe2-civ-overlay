import { FRAME_H, prepareTemplates, detect, recheck } from './detector.js';
import { groupTeams } from './teams.js';
import { emblemColor } from './colors.js';
import { prepareNames, matchToken, aliasCore } from './players.js';

const ELO_URL = 'https://aoe-elo.com/api?request=players';
const LADDER_URL = 'https://aoe-api.worldsedgelink.com/community/leaderboard/getLeaderBoard2?leaderboard_id=3&title=age2&sortBy=1&count=200&start=';
const LADDER_SIZE = 2000;
const NAMES_TTL_MS = 12 * 3600 * 1000;
const OCR_TIMEOUT_MS = 25000;

let templatesPromise;
let civsPromise;
let namesPromise;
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
  const block = clip(cx - 4.5 * s, cy - 1.2 * s, 5.5 * s, 3.8 * s);
  const strip = clip(cx - 10 * s, cy - 0.75 * s, 9.4 * s, 1.5 * s);
  return layout === 'row' ? [block] : layout === 'column' ? [strip] : [block, strip];
}

function layoutOf(teams) {
  const flat = teams.flat();
  const tol = Math.max(...flat.map((d) => d.size)) * 0.6;
  if (flat.every((d) => Math.abs(d.y - flat[0].y) < tol)) return 'row';
  if (teams.every((t) => t.every((d) => Math.abs(d.x - t[0].x) < tol * 2))) return 'column';
  return 'mixed';
}

async function findPlayers(frame, teams) {
  const { native, canvas } = frame;
  const W = native.width, H = native.height;
  const flat = teams.flat();
  const layout = layoutOf(teams);
  const crops = [];
  for (const [i, det] of flat.entries())
    for (const [j, r] of nameRegions(det, W, H, layout).entries()) crops.push({ id: `${i}:${j}`, r, dataUrl: await cropDataUrl(canvas, r) });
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
    const r = crops.find((c) => c.id === id).r;
    for (const w of words) {
      const m = matchToken(w.text, names);
      if (!m) continue;
      const wx = r.x + (w.x0 + w.x1) / 2, wy = r.y + (w.y0 + w.y1) / 2;
      flat.forEach((det, k) => {
        const s = det.size * H;
        const dx = (wx - det.x * W) / s, dy = (wy - det.y * H) / s;
        if (dx > 1 || dx < -10.5 || Math.abs(dy) > 3) return;
        cands.push({ k, player: m.player, cost: Math.hypot(dx + 1.5, dy) + m.dist * 2 });
      });
    }
  }
  cands.sort((a, b) => a.cost - b.cost);
  const byDet = new Map(), used = new Set();
  for (const c of cands) {
    if (byDet.has(c.k) || used.has(c.player.name.toLowerCase())) continue;
    byDet.set(c.k, { name: c.player.name, elo: c.player.elo });
    used.add(c.player.name.toLowerCase());
  }
  return byDet;
}

function unchanged(known, again) {
  const hits = again.filter(Boolean);
  return hits.length >= Math.ceil(known.length / 2) && again.every((r, i) => !r || r.civ === known[i].civ);
}

const validTeams = (t) => t && t.every((side) => side.length) && new Set(t.flat().map((d) => d.civ)).size >= 2;

function findTeams(frame, templates, prevSize) {
  const sizes = prevSize ? (() => { const s = Math.round(prevSize * FRAME_H); return [s - 1, s, s + 1]; })() : undefined;
  const top = [0, 0.2];
  const attempts = sizes ? [{ yRange: top, sizes }, { yRange: top }, { sizes }, {}] : [{ yRange: top }, {}];
  for (const opts of attempts) {
    const dets = detect(frame.small, templates, opts);
    const grouped = dets.length >= 2 ? groupTeams(dets) : null;
    if (validTeams(grouped)) return { dets, grouped };
  }
  return null;
}

async function analyze(tabKey, dataUrl, force) {
  const times = {};
  let t = performance.now();
  const lap = (k) => { const n = performance.now(); times[k] = Math.round(n - t); t = n; };
  const warm = warmOcr();
  loadNames().catch(() => {});
  const [templates, civs, frame] = await Promise.all([loadTemplates(), loadCivs(), decode(dataUrl)]);
  lap('decode');
  const prev = (await chrome.storage.session.get(tabKey))[tabKey];
  if (prev && !force && unchanged(prev.dets, recheck(frame.small, templates, prev.dets))) {
    lap('recheck');
    return { status: 'same', teams: prev.teams, civs, times };
  }
  const found = findTeams(frame, templates, prev?.size);
  lap('detect');
  if (!found) return { status: 'none', teams: prev?.teams ?? null, civs, times };
  const { dets, grouped } = found;
  await warm;
  lap('ocrWarm');
  const players = await findPlayers(frame, grouped).catch((e) => (console.warn('aoe2ov players:', e), new Map()));
  lap('ocr');
  let k = 0;
  const teams = grouped.map((side) =>
    side.map((det) => {
      const same = dets.filter((d) => d.civ === det.civ && (d.x < 0.5) === (det.x < 0.5));
      const color = emblemColor(frame.native, det) ?? same.map((d) => emblemColor(frame.native, d)).find(Boolean) ?? null;
      return { civ: det.civ, color, player: players.get(k++) ?? null };
    })
  );
  const size = dets.map((d) => d.size).sort((a, b) => a - b)[dets.length >> 1];
  await chrome.storage.session.set({ [tabKey]: { dets, teams, size } });
  return { status: prev ? 'changed' : 'found', teams, civs, times };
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
  if (msg?.type === 'badge' && sender.tab?.id != null) {
    flashBadge(sender.tab.id, msg.state);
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
  analyze(key, msg.dataUrl, msg.force)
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
