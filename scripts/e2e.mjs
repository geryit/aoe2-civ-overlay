import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const exe = process.env.CHROME || `${os.homedir()}/.cache/puppeteer/chrome/mac_arm-157.0.8103.78/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const query = process.argv[2] || 'aoe2 3v3 grand final cast';
const seek = Number(process.argv[3] || 1500);
const out = process.argv[4] || '.scratch/e2e';
fs.mkdirSync(out, { recursive: true });
const ext = path.resolve('.');
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: process.env.HEADFUL ? false : 'new',
  userDataDir: fs.mkdtempSync('/tmp/aoe2ov-profile-'),
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required', '--window-size=1600,1000', '--mute-audio', ...(process.env.HEADFUL ? ['--window-position=3000,0'] : [])],
  defaultViewport: { width: 1600, height: 1000 },
});
const page = await browser.newPage();
await browser.setCookie({ name: 'SOCS', value: 'CAI', domain: '.youtube.com', path: '/', secure: true });
page.on('console', (m) => m.text().includes('aoe2') && console.log('console:', m.text()));
let url = query.startsWith('http') ? query : `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
await page.goto(url, { waitUntil: 'domcontentloaded' });
if (page.url().includes('consent.')) {
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /reject all/i.test(b.textContent))?.click());
  await page.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {});
}
if (!query.startsWith('http')) {
  await page.waitForSelector('a#video-title', { timeout: 20000 });
  const videos = await page.$$eval('a#video-title', (as) => as.slice(0, 5).map((a) => ({ t: a.title, h: a.href })));
  console.log(videos);
  url = videos[0].h;
}
const u = new URL(url);
u.searchParams.set('t', `${seek}s`);
await page.goto(u.toString(), { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#movie_player video', { timeout: 30000 });
for (let i = 0; i < 90; i++) {
  const st = await page.evaluate(() => {
    const reject = [...document.querySelectorAll('button')].find((b) => /^reject all$/i.test(b.textContent.trim()) || /reject all/i.test(b.getAttribute('aria-label') || ''));
    if (reject) { reject.click(); return 'consent'; }
    const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button');
    if (skip) { skip.click(); return 'skip'; }
    const v = document.querySelector('#movie_player video');
    if (document.querySelector('.ad-showing')) { if (v) { v.muted = true; v.play(); } return 'ad'; }
    if (v && v.paused) v.play();
    return v && v.currentTime > 1 ? 'playing' : 'loading';
  });
  if (i % 10 === 0) console.log('state', i, st, await page.evaluate(() => (document.querySelector('.ytp-error')?.innerText || '').slice(0, 120)));
  if (st === 'playing') break;
  await new Promise((r) => setTimeout(r, 1000));
}
await page.evaluate(() => { const v = document.querySelector('#movie_player video'); v.muted = true; v.play(); });
await page.waitForFunction(() => { const v = document.querySelector('#movie_player video'); return v && v.videoWidth > 0 && v.currentTime > 1 && !document.querySelector('.ad-showing'); }, { timeout: 90000, polling: 1000 }).catch(() => console.log('video wait timed out'));
await page.evaluate(() => {
  const p = document.querySelector('#movie_player');
  p.setPlaybackQualityRange?.('hd1080', 'hd1080');
});
await new Promise((r) => setTimeout(r, 6000));
console.log('video', await page.evaluate(() => { const v = document.querySelector('#movie_player video'); return { w: v.videoWidth, h: v.videoHeight, t: v.currentTime, title: document.title }; }));
await page.waitForSelector('.aoe2ov-panel', { timeout: 20000 }).catch(() => console.log('panel not created'));
await page.evaluate(() => document.querySelector('.aoe2ov-btn')?.click());
await page.waitForFunction(() => { const s = document.querySelector('.aoe2ov-status')?.textContent || ''; return s && !s.includes('scanning') && s !== 'waiting'; }, { timeout: 60000, polling: 500 }).catch(() => {});
const result = await page.evaluate(() => ({
  status: document.querySelector('.aoe2ov-status')?.textContent,
  teams: [...document.querySelectorAll('.aoe2ov-team')].map((t) => [...t.querySelectorAll('.aoe2ov-name b')].map((b) => b.textContent)),
}));
console.log(result);
const player = await page.$('#movie_player');
await player.screenshot({ path: `${out}/player.png` });
await page.evaluate(() => document.querySelector('.aoe2ov-panel')?.classList.add('aoe2ov-hidden'));
await player.screenshot({ path: `${out}/raw.png` });
await browser.close();
