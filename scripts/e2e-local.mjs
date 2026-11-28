import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';

const exe = process.env.CHROME || '/Users/goksel/.cache/puppeteer/chrome/mac_arm-157.0.8103.78/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const videoFile = process.argv[2] || '.scratch/sample.webm';
const out = '.scratch/e2e-local';
fs.mkdirSync(out, { recursive: true });
const ext = path.resolve('.');
const browser = await puppeteer.launch({
  executablePath: exe,
  headless: 'new',
  userDataDir: fs.mkdtempSync('/tmp/aoe2ov-profile-'),
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1400, height: 900 },
});
const page = await browser.newPage();
await page.setRequestInterception(true);
const html = `<!doctype html><body style="margin:0;background:#000">
<div id="movie_player" style="position:relative;width:1280px;height:745px;overflow:hidden">
<video src="/aoe2test.webm" autoplay muted loop playsinline style="width:100%;height:100%;object-fit:contain"></video></div></body>`;
page.on('request', (req) => {
  const u = new URL(req.url());
  if (u.protocol === 'chrome-extension:') return req.continue();
  if (u.hostname !== 'www.youtube.com') return req.abort();
  if (u.pathname === '/watch') return req.respond({ status: 200, contentType: 'text/html', body: html });
  if (u.pathname === '/aoe2test.webm') return req.respond({ status: 200, contentType: 'video/webm', body: fs.readFileSync(videoFile) });
  req.abort();
});
await page.goto('https://www.youtube.com/watch?v=localtest', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('video').readyState >= 2, { timeout: 20000 });
await page.waitForSelector('.aoe2ov-panel', { timeout: 10000 });
const status = () => page.$eval('.aoe2ov-status', (n) => n.textContent);
const waitDone = () => page.waitForFunction(() => !/scanning/.test(document.querySelector('.aoe2ov-status').textContent), { timeout: 60000, polling: 200 });
console.log('before scan:', await status());
await page.keyboard.down('Alt');
await page.keyboard.press('KeyS');
await page.keyboard.up('Alt');
await new Promise((r) => setTimeout(r, 300));
await waitDone();
const teams = await page.$$eval('.aoe2ov-team', (ts) => ts.map((t) => [...t.querySelectorAll('.aoe2ov-name b')].map((b) => b.textContent)));
console.log('scan 1 (Alt+S):', await status(), JSON.stringify(teams));
await page.click('.aoe2ov-scan');
await new Promise((r) => setTimeout(r, 300));
await waitDone();
console.log('scan 2 (button):', await status());
await new Promise((r) => setTimeout(r, 500));
await page.$('#movie_player').then((p) => p.screenshot({ path: `${out}/player.png` }));
await browser.close();
