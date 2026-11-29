import puppeteer from 'puppeteer-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const exe = process.env.CHROME || `${os.homedir()}/.cache/puppeteer/chrome/mac_arm-157.0.8103.78/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const videoFile = process.argv[2] || '.scratch/sample.webm';
const out = process.env.OUT || '.scratch/e2e-local';
fs.mkdirSync(out, { recursive: true });
const ext = path.resolve(process.env.EXT || '.');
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
<div id="movie_player" style="position:relative;width:${process.env.PW || 1280}px;height:${process.env.PH || 745}px;overflow:hidden;background:#000">
<video src="/aoe2test.webm" autoplay muted loop playsinline style="width:100%;height:100%;object-fit:contain"></video></div></body>`;
const SITE = process.env.SITE || 'www.youtube.com';
const sitePage = SITE === 'www.youtube.com' ? html : `<!doctype html><body style="margin:0;background:#18181b"><div style="height:60px"></div><div class="player" style="width:${process.env.PW || 1280}px;height:${process.env.PH || 745}px;margin-left:40px;background:#000"><video src="/aoe2test.webm" autoplay muted loop playsinline style="width:100%;height:100%;object-fit:contain"></video></div></body>`;
page.on('request', (req) => {
  const u = new URL(req.url());
  if (u.protocol === 'chrome-extension:') return req.continue();
  if (u.hostname === 'example.com') return req.respond({ status: 200, contentType: 'text/html', body: '<p>other</p>' });
  if (u.hostname !== SITE) return req.abort();
  if (u.pathname === '/watch') return req.respond({ status: 200, contentType: 'text/html', body: sitePage });
  if (u.pathname === '/aoe2test.webm') return req.respond({ status: 200, contentType: 'video/webm', body: fs.readFileSync(videoFile) });
  req.abort();
});
const other = await browser.newPage();
await other.goto('https://example.com/');
await page.bringToFront();
await page.goto(`https://${SITE}/watch?v=localtest`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.querySelector('video').readyState >= 2, { timeout: 20000 });
await new Promise((r) => setTimeout(r, 2500));
console.log('overlay before icon click:', await page.$('.aoe2ov-root') ? 'VISIBLE (bad)' : 'none');
const sw = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
const clickIcon = () => sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.sendMessage(tab.id, { type: 'toggle' }); });
await clickIcon();
await new Promise((r) => setTimeout(r, 400));
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
console.log('icon enabled here / on example.com:', await sw.evaluate(async (id) => {
  const tabs = await chrome.tabs.query({});
  const ex = tabs.find((t) => t.id !== id && t.url?.includes('example.com')) || tabs.find((t) => t.id !== id);
  return [await chrome.action.isEnabled(id), ex ? await chrome.action.isEnabled(ex.id) : 'n/a'];
}, tabId));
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
console.log('army lines:', JSON.stringify(await page.$$eval('.aoe2ov-army', (els) => els.map((e) => `${e.textContent} [${e.title}]`))));
const hoverIcon = await page.$('.aoe2ov-army img[data-unit]') || await page.$('img[data-unit]');
if (hoverIcon) {
  await hoverIcon.hover();
  await new Promise((r) => setTimeout(r, 800));
  console.log('hover card:', await page.$eval('.aoe2ov-tip', (t) => t.innerText.replace(/\n/g, ' | ')).catch(() => 'none'));
  await (await page.$('#movie_player') || await page.$('.player')).screenshot({ path: `${out}/hover.png` });
  await page.mouse.move(1, 1);
  await new Promise((r) => setTimeout(r, 200));
  console.log('hover card after leave:', !!(await page.$('.aoe2ov-tip')));
}
await page.click('.aoe2ov-side1 .aoe2ov-row');
console.log('details best units:', await page.$$eval('.aoe2ov-side1 .aoe2ov-open .aoe2ov-best li', (l) => l.map((x) => x.textContent + (x.querySelector('img').naturalWidth ? '[img]' : '[noimg]')).join(', ')));
await new Promise((r) => setTimeout(r, 500));
await (await page.$('#movie_player') || await page.$('.player')).screenshot({ path: `${out}/player.png` });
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
