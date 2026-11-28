import { prepareTemplates, detect, recheck } from './detector.js';
import { groupTeams } from './teams.js';

let templatesPromise;
let civsPromise;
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

async function toFrame(dataUrl) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

function unchanged(known, again) {
  const hits = again.filter(Boolean);
  return hits.length >= Math.ceil(known.length / 2) && again.every((r, i) => !r || r.civ === known[i].civ);
}

async function analyze(tabKey, dataUrl, force) {
  const [templates, civs, frame] = await Promise.all([loadTemplates(), loadCivs(), toFrame(dataUrl)]);
  const prev = (await chrome.storage.session.get(tabKey))[tabKey];
  if (prev && !force && unchanged(prev.dets, recheck(frame, templates, prev.dets)))
    return { status: 'same', teams: prev.teams, civs };
  let dets = [];
  if (prev) {
    const s = Math.round(prev.size * frame.height);
    dets = detect(frame, templates, { sizes: [s - 1, s, s + 1] });
  }
  if (dets.length < 2) dets = detect(frame, templates);
  const teams = dets.length >= 2 ? groupTeams(dets) : null;
  if (!teams || teams.flat().length < 2) return { status: 'none', teams: prev?.teams ?? null, civs };
  const size = dets.map((d) => d.size).sort((a, b) => a - b)[dets.length >> 1];
  await chrome.storage.session.set({ [tabKey]: { dets, teams, size } });
  return { status: prev ? 'changed' : 'found', teams, civs };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'frame') return false;
  const key = `${sender.tab?.id}:${msg.videoId}`;
  if (busy.has(key)) {
    reply({ status: 'busy' });
    return false;
  }
  busy.add(key);
  const t0 = performance.now();
  analyze(key, msg.dataUrl, msg.force)
    .then((r) => reply({ ...r, ms: Math.round(performance.now() - t0) }))
    .catch((e) => reply({ status: 'error', error: String(e) }))
    .finally(() => busy.delete(key));
  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const all = await chrome.storage.session.get(null);
  await chrome.storage.session.remove(Object.keys(all).filter((k) => k.startsWith(`${tabId}:`)));
});

chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, { type: 'scan' }).catch(() => {});
});
