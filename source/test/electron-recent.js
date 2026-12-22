// Real Electron app: Recent menu (order, de-duplication, limit of 10, persistence across restarts,
// missing file -> error + removed), and the Rotate box showing its whole value.
const { _electron } = require('./playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = '/tmp/pn-recent';
const cfg = '/tmp/pn-recent-cfg'; // throwaway settings folder, so the test leaves no recent list behind
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); };

async function start(file) {
  const app = await _electron.launch({
    executablePath: process.env.PN_EXE || path.join(root, 'node_modules/electron/dist/electron'),
    args: [...(process.env.PN_EXE ? [] : [root]), '--no-sandbox', '--disable-gpu', ...(file ? [file] : [])].filter(Boolean),
    env: { ...process.env, XDG_CONFIG_HOME: cfg },
  });
  const win = await app.firstWindow();
  const logs = [];
  win.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
  win.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  await win.waitForFunction(() => window.__pdfnotes && window.__pdfnotes.S.pages.length > 0, null, { timeout: 30000 });
  return { app, win, logs };
}
const menuItems = (win) => win.$$eval('#recentMenu button[title]', (bs) => bs.map((b) => b.title));
const current = (win) => win.evaluate(() => window.__pdfnotes.S.path);

(async () => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(cfg, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'a folder with a fairly long name', 'and another level'), { recursive: true });
  const f = (n) => path.join(dir, `${n}.pdf`);
  for (const n of ['a', 'b', 'c']) fs.copyFileSync(path.join(__dirname, 'sample.pdf'), f(n));
  const deep = path.join(dir, 'a folder with a fairly long name', 'and another level', 'lecture notes week 7.pdf');
  fs.copyFileSync(path.join(__dirname, 'sample.pdf'), deep);

  let { app, win, logs } = await start(f('a'));
  for (const p of [f('b'), deep, f('c')]) await win.evaluate((p) => window.__pdfnotes.openPath(p), p);
  await win.waitForTimeout(300);

  // Opening the menu
  await win.click('#btnRecent');
  await win.waitForSelector('#recentMenu:not([hidden])');
  let items = await menuItems(win);
  check('newest first: c, deep, b, a', JSON.stringify(items) === JSON.stringify([f('c'), deep, f('b'), f('a')]), JSON.stringify(items.map((p) => path.basename(p))));
  await win.screenshot({ path: '/tmp/pn-recent-menu.png', clip: { x: 0, y: 0, width: 620, height: 300 } });
  await win.keyboard.press('Escape');
  check('Esc closes the menu', await win.$eval('#recentMenu', (m) => m.hidden));

  // Re-opening an entry moves it to the top without duplicating it
  await win.evaluate((p) => window.__pdfnotes.openPath(p), f('b'));
  await win.click('#btnRecent');
  items = await menuItems(win);
  check('re-opened file moves to top, no duplicate', items[0] === f('b') && items.length === 4, JSON.stringify(items.map((p) => path.basename(p))));

  // Clicking outside closes
  await win.mouse.click(600, 600);
  check('click outside closes the menu', await win.$eval('#recentMenu', (m) => m.hidden));

  // Missing file: error, entry removed, current document unchanged
  fs.unlinkSync(f('a'));
  const before = await current(win);
  await win.click('#btnRecent');
  await win.click(`#recentMenu button[title="${f('a')}"]`);
  await win.waitForTimeout(300);
  const toast = await win.$eval('#toast', (t) => ({ text: t.textContent, error: t.classList.contains('error'), shown: !t.hidden }));
  check('missing file shows an error', toast.shown && toast.error && toast.text.includes(f('a')), toast.text);
  check('current document is left open', (await current(win)) === before);
  await win.screenshot({ path: '/tmp/pn-recent-missing.png' });
  await win.click('#btnRecent');
  items = await menuItems(win);
  check('missing file removed from Recent', !items.includes(f('a')) && items.length === 3, JSON.stringify(items.map((p) => path.basename(p))));

  // Clicking an entry opens it
  await win.click(`#recentMenu button[title="${f('c')}"]`);
  await win.waitForTimeout(500);
  check('clicking an entry opens it', (await current(win)) === f('c'));

  // Limit of 10
  for (let i = 0; i < 12; i++) { const p = path.join(dir, `n${i}.pdf`); fs.copyFileSync(path.join(__dirname, 'sample.pdf'), p); await win.evaluate((p) => window.__pdfnotes.openPath(p), p); }
  await win.click('#btnRecent');
  items = await menuItems(win);
  check('keeps only the last 10', items.length === 10 && items[0].endsWith('n11.pdf') && items[9].endsWith('n2.pdf'), `${items.length} items`);
  await win.keyboard.press('Escape');

  // Rotate box shows its whole value
  await win.evaluate(() => {
    const { S, M } = window.__pdfnotes; const p = S.pages[0];
    const o = M.makeShape('rect', 100, 100, 120, 80, {}); o.rot = -127.5; p.objects.push(o);
    window.__pdfnotes.renderObjects(p); window.__pdfnotes.select(0, o.id);
  });
  await win.waitForTimeout(200);
  const rot = await win.$eval('#pRot', (i) => ({ v: i.value, fits: i.scrollWidth <= i.clientWidth, w: i.clientWidth, sw: i.scrollWidth }));
  check('Rotate box shows the whole value', rot.v === '-127.5' && rot.fits, JSON.stringify(rot));
  const rb = await win.locator('#pRot').boundingBox();
  await win.screenshot({ path: '/tmp/pn-rot.png', clip: { x: rb.x - 60, y: rb.y - 6, width: 140, height: rb.height + 12 } });
  await win.focus('#pRot'); await win.keyboard.press('ArrowUp');
  check('Up arrow key still steps the value (5° grid)', (await win.$eval('#pRot', (i) => i.value)) === '-125', await win.$eval('#pRot', (i) => i.value));

  check('no console problems', logs.length === 0, logs.join(' | '));
  await app.process().kill('SIGKILL');

  // Persistence across a restart (the restart itself opens `deep`, which moves it to the top)
  ({ app, win, logs } = await start(deep));
  await win.waitForTimeout(300);
  await win.click('#btnRecent');
  items = await menuItems(win);
  check('list survives a restart', items.length === 10 && items[0] === deep && items[1].endsWith('n11.pdf'), JSON.stringify(items.slice(0, 3).map((p) => path.basename(p))));
  await win.click('#recentMenu .clear');
  await win.click('#btnRecent');
  check('Clear list empties it', (await menuItems(win)).length === 0 && (await win.$eval('#recentMenu', (m) => m.textContent)).includes('No recently'));
  await app.process().kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 1500)); // let helper processes exit
  fs.rmSync(cfg, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  console.log(results.every(Boolean) ? '\nall passed' : '\nSOME FAILED');
})().catch((e) => { console.error(e); process.exit(1); });
