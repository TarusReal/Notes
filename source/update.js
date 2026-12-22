'use strict';
// Keeps the engine under Notes (Electron: Chromium + Node) up to date, from Electron's own public releases.
// Order: look up the version -> download -> checksum -> unpack beside the program -> try it out there ->
// swap the files once Notes has closed (update-worker.js; puts the old ones back if anything goes wrong).
const { app, net } = require('electron');
process.noAsar = true; // as in update-worker.js; the program itself isn't packed in one
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.dirname(process.execPath), DIR = path.join(ROOT, '_update'), STAGE = path.join(DIR, 'new');
const EXE = path.basename(process.execPath), APP = __dirname, STATE = path.join(DIR, 'state.json');
const skipFile = () => path.join(app.getPath('userData'), 'update.json');
const switches = process.argv.includes('--no-sandbox') ? ['--no-sandbox', '--disable-gpu'] : []; // tests only
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const num = (v) => v.split('.').map(Number);
const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

const children = new Set();
let ready = null; // version waiting to be put in place

/** Stay on the current main version while Electron still fixes it (the newest three); then go to the second newest. */
function pickVersion(tags, current) {
  const latest = num(tags.latest)[0], mine = num(current)[0];
  const v = tags[`${mine >= latest - 2 ? mine : latest - 1}-x-y`] || tags.latest;
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error('unexpected answer from the update server');
  return newer(v, current) ? v : null;
}

async function get(url) {
  const r = await net.fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`the update server answered ${r.status}`);
  return r;
}

function run(exe, args, env, timeout) {
  return new Promise((resolve, reject) => {
    const c = spawn(exe, args, { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; c.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    children.add(c);
    const t = setTimeout(() => { err = 'it did not answer in time'; c.kill(); }, timeout);
    c.on('error', reject);
    c.on('exit', (code) => { clearTimeout(t); children.delete(c); if (code === 0) resolve(); else reject(new Error(err.trim() || `code ${code}`)); });
  });
}
const nodeEnv = () => ({ ...process.env, ELECTRON_RUN_AS_NODE: '1' });
const worker = path.join(APP, 'update-worker.js');

async function download(version, onProgress) {
  const name = `electron-v${version}-${process.platform}-${process.arch}.zip`, base = `https://github.com/electron/electron/releases/download/v${version}/`;
  const sums = await (await get(base + 'SHASUMS256.txt')).text();
  const want = sums.split('\n').map((l) => l.trim().split(/\s+\*?/)).find(([, n]) => n === name)?.[0];
  if (!want) throw new Error('no checksum was published for this version');
  const r = await get(base + name), total = Number(r.headers.get('content-length')) || 0, zip = path.join(DIR, 'engine.zip');
  const hash = crypto.createHash('sha256'), out = await fs.promises.open(zip, 'w');
  let got = 0, shown = -1;
  try {
    for await (const chunk of r.body) {
      hash.update(chunk); await out.write(chunk); got += chunk.length;
      const pct = total ? Math.floor(got / total * 100) : 0;
      if (pct !== shown) { shown = pct; onProgress(pct); }
    }
  } finally { await out.close(); }
  if (hash.digest('hex') !== want) throw new Error('the download was damaged on the way');
  return zip;
}

/** report(state, percent) with 'downloading' | 'preparing'. Returns { version } (ready), { none: true } or { skipped: true }. */
async function update(report, manual) {
  if (ready) return { version: ready };
  const version = pickVersion(await (await get('https://registry.npmjs.org/-/package/electron/dist-tags')).json(), process.versions.electron);
  if (!version) return { none: true };
  if (!manual && readJson(skipFile())?.failed === version) return { skipped: true }; // don't download it again at every start
  try { fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR); }
  catch { throw new Error(`Notes may not change its own folder (${ROOT}). Move it to a folder of yours, such as Documents`); }
  report('downloading', 0);
  const zip = await download(version, (p) => report('downloading', p));
  report('preparing');
  try {
    await run(process.execPath, [worker, 'prepare', zip, STAGE, EXE, APP], nodeEnv(), 300000);
    fs.rmSync(zip, { force: true });
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    await run(path.join(STAGE, EXE), [...switches, `--self-test=${path.join(DIR, 'profile')}`], env, 120000);
  } catch (err) {
    if (!quitting) fs.writeFileSync(skipFile(), JSON.stringify({ failed: version }));
    throw new Error(`the new version did not pass its test, so nothing was changed (${err.message.split('\n').pop().slice(0, 200)})`);
  }
  fs.rmSync(path.join(STAGE, 'resources', 'app'), { recursive: true, force: true });
  fs.writeFileSync(STATE, JSON.stringify({ version, phase: 'ready' }));
  ready = version;
  return { version };
}

/** At the start: what became of the last update; clears up after it, or keeps one that is still waiting. */
async function resume() {
  const s = readJson(STATE);
  if (s?.phase === 'ready' && newer(s.version, process.versions.electron) && fs.existsSync(path.join(STAGE, EXE))) { ready = s.version; return null; }
  if (s?.phase === 'failed') fs.writeFileSync(skipFile(), JSON.stringify({ failed: s.version }));
  await fs.promises.rm(DIR, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {});
  return s;
}

let quitting = false;
/** Called while quitting: hands over to the worker, which waits until this program is gone. */
function quit(relaunch, file, allowed) {
  quitting = true;
  for (const c of children) c.kill();
  if (!ready || !allowed) return;
  spawn(path.join(STAGE, EXE), [worker, 'swap', ROOT, String(process.pid), relaunch ? '1' : '0', file || '', ...switches],
    { cwd: STAGE, env: nodeEnv(), detached: true, windowsHide: true, stdio: 'ignore' }).unref();
}

module.exports = { update, resume, quit, pickVersion, isReady: () => ready };
