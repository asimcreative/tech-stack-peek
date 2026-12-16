'use strict';

// End-to-end smoke test: loads the unpacked extension in Chromium, opens a
// local fixture page and checks that the popup renders the expected findings.
// Usage: npm run smoke
//
// Playwright cannot click the toolbar button, so the activeTab grant that a
// real click gives is replaced, in a temporary copy of the extension only,
// by a host permission for http://127.0.0.1/*. The shipped manifest is not
// changed.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const fixture = fs.readFileSync(path.join(root, 'test', 'fixtures', 'smoke.html'));
const shotDir = process.env.SMOKE_SCREENSHOTS || '';

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(fixture);
    }
    if (url.pathname === '/js/jquery-3.7.1.min.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end("window.jQuery = function () {}; window.jQuery.fn = { jquery: '3.7.1' };");
    }
    if (url.pathname.startsWith('/cdn-cgi/')) {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      return res.end('');
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function prepareExtension() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsp-ext-'));
  fs.cpSync(path.join(root, 'extension'), dir, { recursive: true });
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*'];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return dir;
}

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  try {
    const expected = chromium.executablePath();
    if (fs.existsSync(expected)) return undefined; // Playwright's own build is installed.
  } catch (e) {
    /* fall through */
  }
  // Fall back to any Playwright-managed full Chromium build on this machine.
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')
      : path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright'));
  if (!fs.existsSync(cache)) return undefined;
  const builds = fs
    .readdirSync(cache)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const build of builds) {
    const candidates = [
      path.join(cache, build, 'chrome-win64', 'chrome.exe'),
      path.join(cache, build, 'chrome-win', 'chrome.exe'),
      path.join(cache, build, 'chrome-linux', 'chrome'),
      path.join(cache, build, 'chrome-linux64', 'chrome'),
      path.join(cache, build, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
    ];
    const hit = candidates.find((p) => fs.existsSync(p));
    if (hit) return hit;
  }
  return undefined;
}

async function main() {
  const server = await startServer();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const extDir = prepareExtension();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tsp-profile-'));
  const executablePath = findChromium();

  const context = await chromium.launchPersistentContext(profile, {
    headless: process.env.HEADED ? false : true,
    executablePath,
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`]
  });

  try {
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    const extensionId = new URL(worker.url()).host;
    console.log(`browser: ${context.browser() ? context.browser().version() : 'chromium'} (${executablePath || 'playwright default'})`);
    console.log(`extension id: ${extensionId}`);

    const page = await context.newPage();
    await page.goto(base);
    const tabId = await worker.evaluate(async (url) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((t) => t.url && t.url.startsWith(url));
      return tab ? tab.id : null;
    }, base);
    assert.ok(Number.isInteger(tabId), 'fixture tab id');

    const popup = await context.newPage();
    await popup.setViewportSize({ width: 380, height: 640 });
    await popup.goto(`chrome-extension://${extensionId}/popup/popup.html?tabId=${tabId}`);
    await popup.waitForSelector('.tech, .status.error', { timeout: 15000 });

    const statusError = await popup.locator('.status.error').count();
    assert.equal(statusError, 0, 'popup shows no error: ' + (await popup.locator('#status').textContent()));

    const items = await popup.$$eval('.tech', (nodes) =>
      nodes.map((n) => ({
        name: n.querySelector('.tech-name').textContent,
        version: (n.querySelector('.tech-ver') || {}).textContent || '',
        confidence: n.querySelector('.pill').textContent,
        group: n.closest('.group').querySelector('h2 span').textContent,
        evidence: [...n.querySelectorAll('.ev li')].map((li) => li.textContent)
      }))
    );
    const byName = Object.fromEntries(items.map((i) => [i.name, i]));
    console.log('popup findings:');
    for (const i of items) console.log(`  [${i.group}] ${i.name}${i.version ? ' ' + i.version : ''} - ${i.confidence}`);

    assert.equal(byName.Livewire.confidence, 'Confirmed');
    assert.equal(byName.Laravel.confidence, 'Likely');
    assert.equal(byName['jQuery'].version, '3.7.1');
    assert.equal(byName['Alpine.js'].version, '3.13.5');
    assert.equal(byName['Tailwind CSS'].confidence, 'Likely');
    assert.equal(byName.Cloudflare.group, 'Hosting / CDN hints');
    assert.ok(byName.React.evidence.some((e) => e.includes('__reactContainer$')), 'React marker read from MAIN world');
    assert.ok(!JSON.stringify(items).includes('smoke-cookie-value'), 'cookie values never shown');

    const host = await popup.textContent('#page-host');
    assert.equal(host, new URL(base).host);
    const footer = await popup.getAttribute('.foot a', 'href');
    assert.equal(footer, 'https://www.asimsaleem.dev');

    const badge = await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
    console.log(`badge text: "${badge}"`);
    assert.equal(badge, 'LW');

    // Keyboard: expanding an item with Enter shows its evidence.
    await popup.focus('.tech summary');
    await popup.keyboard.press('Enter');
    assert.equal(await popup.locator('.tech').first().getAttribute('open'), '');

    if (shotDir) {
      fs.mkdirSync(shotDir, { recursive: true });
      await popup.screenshot({ path: path.join(shotDir, 'popup-light.png'), fullPage: true });
      await popup.emulateMedia({ colorScheme: 'dark' });
      await popup.screenshot({ path: path.join(shotDir, 'popup-dark.png'), fullPage: true });
      console.log(`screenshots: ${shotDir}`);
    }

    // Theme toggle persists in localStorage.
    await popup.click('#theme-toggle');
    const theme = await popup.evaluate(() => localStorage.getItem('tsp-theme'));
    assert.ok(theme === 'light' || theme === 'dark');

    // Badge clears when the scanned tab navigates.
    await page.reload();
    await page.waitForTimeout(300);
    const cleared = await worker.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);
    assert.equal(cleared, '', 'badge cleared on navigation');

    // A page extensions may not read shows a friendly message, not a crash.
    const blocked = await context.newPage();
    await blocked.goto('chrome://version/');
    const blockedId = await worker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return tabs.filter((t) => !t.url || !t.url.startsWith('http')).map((t) => t.id).pop();
    });
    const errPage = await context.newPage();
    await errPage.goto(`chrome-extension://${extensionId}/popup/popup.html?tabId=${blockedId}`);
    await errPage.waitForSelector('.status.error, .status.note', { timeout: 10000 });
    console.log(`restricted page message: "${await errPage.textContent('#status')}"`);

    console.log('smoke test passed');
  } finally {
    await context.close();
    server.close();
    fs.rmSync(extDir, { recursive: true, force: true });
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
