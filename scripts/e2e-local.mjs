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
console.log('overlay before icon click:', await page.$('.aoe2ov-root') ? 'VISIBLE (bad)' : 'none');
const sw = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
const clickIcon = () => sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.sendMessage(tab.id, { type: 'toggle' }); });
await clickIcon();
await new Promise((r) => setTimeout(r, 400));
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
console.log('badge during scan:', JSON.stringify(await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId)));

await page.waitForFunction(() => document.querySelectorAll('.aoe2ov-row').length >= 2, { timeout: Number(process.env.WAIT_MS || 120000), polling: 200 }).catch(() => console.log('no rows appeared'));
await new Promise((r) => setTimeout(r, 300));
console.log('badge after scan:', JSON.stringify(await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId)));
const teams = await page.$$eval('.aoe2ov-side', (ts) => ts.map((t) => [...t.querySelectorAll('.aoe2ov-row')].map((r) => [r.querySelector('.aoe2ov-code')?.textContent, r.querySelector('.aoe2ov-spike')?.textContent, r.querySelector('.aoe2ov-type')?.textContent, r.querySelector('.aoe2ov-player')?.textContent || '-', r.querySelector('.aoe2ov-player')?.title || '', r.querySelector('.aoe2ov-code')?.style.color].join(' '))));
console.log('scan 1 (icon click): done');
console.log(JSON.stringify(teams, null, 1));
console.log('win bar present:', !!(await page.$('.aoe2ov-win')));
console.log('top bar present:', !!(await page.$('.aoe2ov-bar')));
console.log('vs lines:', JSON.stringify(await page.$$eval('.aoe2ov-vs, .aoe2ov-map', (l) => l.map((x) => x.textContent + ' ' + [...x.querySelectorAll('img')].map((i) => i.alt + (i.naturalWidth ? '' : '[noimg]')).join('/') + ' | ' + (x.querySelector('.aoe2ov-wr')?.title || '')))));
await page.click('.aoe2ov-side1 .aoe2ov-row');
console.log('details best units:', await page.$$eval('.aoe2ov-side1 .aoe2ov-open .aoe2ov-best li', (l) => l.map((x) => x.textContent + (x.querySelector('img').naturalWidth ? '[img]' : '[noimg]')).join(', ')));
await new Promise((r) => setTimeout(r, 500));
await page.$('#movie_player').then((p) => p.screenshot({ path: `${out}/player.png` }));
const visible = () => page.$eval('.aoe2ov-root', (n) => getComputedStyle(n).display !== 'none').catch(() => false);
await clickIcon();
await new Promise((r) => setTimeout(r, 300));
console.log('after 2nd click visible:', await visible());
await clickIcon();
await new Promise((r) => setTimeout(r, 300));
console.log('after 3rd click visible:', await visible(), '| rows:', await page.$$eval('.aoe2ov-row', (r) => r.length));
await page.waitForFunction(async () => true);
await new Promise((r) => setTimeout(r, 1500));
await browser.close();
