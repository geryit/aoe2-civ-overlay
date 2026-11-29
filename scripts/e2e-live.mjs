import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const exe = process.env.CHROME || `${os.homedir()}/.cache/puppeteer/chrome/mac_arm-157.0.8103.78/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const out = process.env.OUT || '.scratch/live';
fs.mkdirSync(out, { recursive: true });
const ext = path.resolve(process.env.EXT || '.');
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: process.env.HEADFUL ? false : 'new',
  userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'aoe2ov-live-')),
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
await page.evaluateOnNewDocument(() => {
  try {
    localStorage.setItem('video-quality', JSON.stringify({ default: 'chunked' }));
    localStorage.setItem('mature', 'true');
    localStorage.setItem('video-muted', JSON.stringify({ default: true }));
  } catch {}
});
let channel = process.argv[2];
if (!channel) {
  await page.goto('https://www.twitch.tv/directory/category/age-of-empires-ii?sort=VIEWER_COUNT', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('a[data-a-target="preview-card-image-link"]', { timeout: 30000 });
  const links = await page.$$eval('a[data-a-target="preview-card-image-link"]', (as) => as.slice(0, 8).map((a) => a.getAttribute('href')));
  console.log('live channels:', links.join(' '));
  channel = links[0].replace(/^\//, '');
}
await page.goto(`https://www.twitch.tv/${channel}`, { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 60; i++) {
  const st = await page.evaluate(() => {
    for (const b of document.querySelectorAll('button[data-a-target="content-classification-gate-overlay-start-watching-button"], button[data-a-target="player-overlay-mature-accept"]')) b.click();
    const v = [...document.querySelectorAll('video')].sort((a, b) => b.videoWidth - a.videoWidth)[0];
    if (v && v.paused) v.play().catch(() => {});
    return v ? { w: v.videoWidth, h: v.videoHeight, rs: v.readyState, t: Math.round(v.currentTime) } : null;
  });
  if (st && st.h >= 720 && st.rs >= 2 && st.t > 2) { console.log('video', JSON.stringify(st)); break; }
  if (i % 10 === 0) console.log('waiting', JSON.stringify(st));
  await new Promise((r) => setTimeout(r, 1000));
}
await new Promise((r) => setTimeout(r, 4000));
const sw = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
console.log('icon enabled:', await sw.evaluate((id) => chrome.action.isEnabled(id), tabId));
const raw = await page.$('video');
await page.screenshot({ path: `${out}/before.png` });
const frameData = await page.evaluate(() => {
  const v = [...document.querySelectorAll('video')].sort((a, b) => b.videoWidth - a.videoWidth)[0];
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  return c.toDataURL('image/png');
});
fs.writeFileSync(`${out}/frame.png`, Buffer.from(frameData.split(',')[1], 'base64'));
await sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: 'toggle' }), tabId);
const t0 = Date.now();
let badge = '';
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 500));
  badge = await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
  const rows = await page.$$eval('.aoe2ov-row', (r) => r.length);
  if (rows || (i > 4 && badge !== '…')) break;
}
console.log(`scan done in ${((Date.now() - t0) / 1000).toFixed(1)}s, badge ${JSON.stringify(badge)}`);
const result = await page.$$eval('.aoe2ov-side', (ts) => ts.map((t) => [...t.querySelectorAll('.aoe2ov-row')].map((r) => [r.querySelector('.aoe2ov-code')?.textContent, r.querySelector('.aoe2ov-player')?.textContent || '-', r.querySelector('.aoe2ov-player')?.title || '', r.querySelector('.aoe2ov-code')?.style.color, r.querySelector('.aoe2ov-vs')?.textContent || ''].join(' | '))));
console.log(JSON.stringify(result, null, 1));
await page.screenshot({ path: `${out}/after.png` });
const frameOk = await page.evaluate(() => {
  const v = [...document.querySelectorAll('video')].sort((a, b) => b.videoWidth - a.videoWidth)[0];
  const c = document.createElement('canvas');
  c.width = 64; c.height = 36;
  try { c.getContext('2d').drawImage(v, 0, 0, 64, 36); c.toDataURL(); return 'readable'; } catch (e) { return 'tainted: ' + e.message; }
});
console.log('video frame:', frameOk);
await browser.close();
