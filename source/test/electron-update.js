// The updater, for real: an older build downloads, tests and installs the current engine. Not part of run-all (needs the internet):
//   PN_ELECTRON=<older version> node scripts/package-win.js linux && xvfb-run -a node test/electron-update.js
// The files are fetched with curl and handed to the program, since its own network access may not know a proxy's certificate.
const { _electron } = require('./playwright');
const fs = require('fs'), path = require('path'), cp = require('child_process'); let bad = 0;
const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, x); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const T = '/tmp/pn-up', P = T + '/Notes', cache = '/tmp/pn-up-cache'; fs.mkdirSync(cache, { recursive: true });
const until = async (f, s = 90) => { for (let i = 0; i < s * 4; i++) { if (await f()) return true; await wait(250); } return false; };
const kill = () => { try { cp.execSync(`pkill -f ${P}/`); } catch { /* none */ } };
async function start(mode, args = []) {
  const app = await _electron.launch({ executablePath: P + '/pdfnotes', args: ['--no-sandbox', '--disable-gpu', ...args], env: { ...process.env, XDG_CONFIG_HOME: T + '/cfg' } });
  app.process().stderr.on('data', (d) => { if (/update/i.test(d)) console.log('   log:', String(d).trim().slice(0, 300)); });
  await app.evaluate(({ net }, [mode, cache]) => {
    const real = net.fetch.bind(net), load = process.getBuiltinModule; const fs = load('fs'), cp = load('child_process'), { Readable } = load('stream'); global.asked = [];
    net.fetch = async (u, o) => { if (String(u).startsWith('file:')) return real(u, o);
      global.asked.push(u); if (mode === 'offline') throw new Error('net::ERR_INTERNET_DISCONNECTED');
      const f = cache + '/' + u.split('/').slice(-2).join('_'); if (!fs.existsSync(f)) await new Promise((r, j) => cp.execFile('curl', ['-sfL', '-o', f, u], (e) => (e ? j(e) : r())));
      if (mode === 'damaged' && u.endsWith('.zip')) return new Response('nonsense');
      return new Response(Readable.toWeb(fs.createReadStream(f)), { headers: { 'content-length': String(fs.statSync(f).size) } }); };
  }, [mode, cache]);
  const win = await app.firstWindow(); await win.waitForFunction(() => window.__pdfnotes); return { app, win };
}
const ver = () => fs.readFileSync(P + '/version', 'utf8').trim();
const btn = (win) => win.$eval('#btnUpdate', (b) => b.className);
(async () => {
  kill(); fs.rmSync(T, { recursive: true, force: true }); fs.mkdirSync(T); fs.cpSync(path.join(__dirname, '../dist/Notes-linux-x64'), P, { recursive: true });
  fs.writeFileSync(P + '/my own file.txt', 'keep'); const pdf = T + '/a.pdf'; fs.copyFileSync(path.join(__dirname, 'sample.pdf'), pdf); const v0 = ver(); console.log('from', v0);
  for (const [mode, say] of [['offline', /no connection/], ['damaged', /damaged on the way/]]) {
    const { app, win } = await start(mode); await win.click('#btnUpdate'); let t = ''; await until(async () => { t = await win.textContent('#toast'); return say.test(t); }, 30); check(mode, say.test(t), t); await app.close(); await wait(500); check('  nothing changed', ver() === v0); }
  { // new engine that cannot run: caught by the test run
    const w = P + '/resources/app/renderer/app.js', src = fs.readFileSync(w, 'utf8'); fs.writeFileSync(w, src.replace("return 'the PDF was not drawn'", "return 'x'").replace("async function selfTest() {", "async function selfTest() { return 'broken on purpose';"));
    const { app, win } = await start('ok'); await win.click('#btnUpdate'); let t = ''; await until(async () => { t = await win.textContent('#toast'); return /did not pass/.test(t); }, 120); check('failing test run changes nothing', /broken on purpose/.test(t), t);
    await app.close(); await wait(1500); check('  still the old version', ver() === v0); fs.writeFileSync(w, src);
    const b = await start('ok'); await wait(7000); const asked = await b.app.evaluate(() => global.asked); check('  not downloaded again at the next start', asked.length === 1, asked.join()); await b.app.close(); await wait(1500); }
  { // quiet at the start, installed on closing; blocked swap first
    fs.rmSync(T + '/cfg', { recursive: true, force: true }); let { app, win } = await start('ok', [pdf]); const seen = new Set();
    await until(async () => { seen.add(await btn(win)); return /ready/.test(await btn(win)); }, 150); check('found, downloaded and tested by itself at the start', /ready/.test(await btn(win)), [...seen].join('|') + ' ' + await win.textContent('#toast'));
    await win.screenshot({ path: '/tmp/pn-up.png' }); check('  program files untouched so far', ver() === v0);
    fs.mkdirSync(P + '/vk_swiftshader_icd.json.new'); // makes the swap fail half way
    await app.close(); await until(() => { try { return /failed/.test(fs.readFileSync(P + '/_update/state.json')); } catch { return false; } }, 40); check('failed swap puts everything back', ver() === v0 && !fs.readdirSync(P).some((f) => f.endsWith('.new') && f !== 'vk_swiftshader_icd.json.new'));
    fs.rmSync(P + '/vk_swiftshader_icd.json.new', { recursive: true, force: true });
    ({ app, win } = await start('ok', [pdf])); let t = ''; await until(async () => { t = await win.textContent('#toast'); return /put back/.test(t); }, 20); check('  and says so; still works', /put back/.test(t), t);
    await app.evaluate(({ dialog }) => { global.dl = []; dialog.showMessageBox = async (_w, o) => { global.dl.push(o.buttons.join()); return { response: 0 }; }; });
    const gone = new Promise((r) => app.process().once('exit', r)); await wait(1500); await win.click('#btnUpdate'); await gone; console.log('   closed by Restart now');
    check('Restart now installs the update', await until(() => ver() !== v0, 40), ver());
    const again = () => { try { return cp.execSync(`pgrep -af "^${P}/pdfnotes"`).toString().split('\n').find((l) => l.includes(pdf)); } catch { return ''; } };
    check('  and Notes comes back with the PDF', await until(() => again(), 20), again()); check('  own files and the program are still there', fs.existsSync(P + '/my own file.txt') && fs.existsSync(P + '/resources/app/main.js'));
    check('  cleared up after itself', await until(() => !fs.existsSync(P + '/_update'), 30)); kill(); await wait(1500);
    ({ app, win } = await start('ok', [pdf])); check('runs on the new engine', (await app.evaluate(() => process.versions.electron)) === ver()); await win.click('#btnUpdate'); await until(async () => { t = await win.textContent('#toast'); return /up to date/.test(t); }, 20); check('then says it is up to date', /up to date/.test(t), t); await app.close(); }
  kill(); console.log(bad ? bad + ' FAILED' : 'all passed');
})().catch((e) => { console.error('FAILED', e); kill(); process.exit(1); });
