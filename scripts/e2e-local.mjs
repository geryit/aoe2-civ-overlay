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
browser.on('targetcreated', async (t) => {
  if (t.url().includes('offscreen.html')) {
    const cdp = await t.createCDPSession();
    await cdp.send('Runtime.enable');
    cdp.on('Runtime.consoleAPICalled', (e) => console.log('[offscreen]', e.args.map((a) => a.value ?? a.description).join(' ')));
    cdp.on('Runtime.exceptionThrown', (e) => console.log('[offscreen] exception', e.exceptionDetails.exception?.description || e.exceptionDetails.text));
    return;
  }
  if (!['service_worker', 'page', 'other', 'background_page'].includes(t.type()) || !t.url().startsWith('chrome-extension://')) return;
  const w = await t.worker().catch(() => null) || await t.page().catch(() => null);
  w?.on?.('console', (m) => console.log(`[${t.url().split('/').pop()}]`, m.text()));
  w?.on?.('pageerror', (e) => console.log(`[${t.url().split('/').pop()}] error`, e.message));
});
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
await new Promise((r) => setTimeout(r, 2500));
console.log('overlay before icon click:', await page.$('.aoe2ov-bar') ? 'VISIBLE (bad)' : 'none');
const sw = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
const clickIcon = () => sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.sendMessage(tab.id, { type: 'toggle' }); });
await clickIcon();
await page.waitForSelector('.aoe2ov-bar', { timeout: 10000 });
await new Promise((r) => setTimeout(r, 300));
console.log('button during scan:', await page.$eval('.aoe2ov-scan', (b) => b.textContent));
const status = () => page.$eval('.aoe2ov-status', (n) => n.textContent);
const waitDone = () => page.waitForFunction(() => document.querySelector('.aoe2ov-scan').textContent === 'Scan', { timeout: 120000, polling: 200 });
await page.waitForFunction(() => document.querySelector('.aoe2ov-scan').textContent === 'Scan', { timeout: 120000, polling: 200 });
const teams = await page.$$eval('.aoe2ov-side', (ts) => ts.map((t) => [...t.querySelectorAll('.aoe2ov-row')].map((r) => [r.querySelector('.aoe2ov-code')?.textContent, r.querySelector('.aoe2ov-spike')?.textContent, r.querySelector('.aoe2ov-type')?.textContent, r.querySelector('.aoe2ov-player')?.textContent || '-', r.querySelector('.aoe2ov-player')?.title || '', r.querySelector('.aoe2ov-code')?.style.color].join(' '))));
console.log('scan 1 (icon click):', await status(), '|', await page.$eval('.aoe2ov-status', (n) => n.title));
console.log(JSON.stringify(teams, null, 1));
console.log('win bar present:', !!(await page.$('.aoe2ov-win')));
await page.click('.aoe2ov-scan');
await new Promise((r) => setTimeout(r, 100));
await new Promise((r) => setTimeout(r, 300));
await waitDone();
console.log('scan 2 (button):', await status());
await new Promise((r) => setTimeout(r, 500));
await page.$('#movie_player').then((p) => p.screenshot({ path: `${out}/player.png` }));
await clickIcon();
await new Promise((r) => setTimeout(r, 300));
console.log('after second icon click:', await page.$('.aoe2ov-bar') ? 'still visible (bad)' : 'closed');
await browser.close();
