'use strict';
// The slow or delicate steps of an update, run as a separate plain Node process (see update.js):
//   prepare <zip> <stage> <exe name> <app folder> <version>   unpack the new engine, name and icon it like this program
//   swap <program folder> <pid to wait for> <relaunch 0|1> [file to reopen] [switches…]
process.noAsar = true; // .asar files are plain files here; Electron would otherwise open them as folders
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { spawn } = require('child_process');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function unzip(zipFile, dest) {
  const b = fs.readFileSync(zipFile);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('the download is not a zip file');
  let p = b.readUInt32LE(e + 16);
  for (let n = b.readUInt16LE(e + 10); n > 0; n--) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('the zip file is damaged');
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nameLen = b.readUInt16LE(p + 28);
    const mode = (b.readUInt32LE(p + 38) >>> 16) & 0o777, local = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    const out = path.resolve(dest, name);
    if (out !== dest && !out.startsWith(dest + path.sep)) throw new Error('the zip file has an unexpected path');
    if (name.endsWith('/')) { fs.mkdirSync(out, { recursive: true }); continue; }
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28), raw = b.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('the zip file uses an unknown compression');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, method ? zlib.inflateRawSync(raw) : raw, mode ? { mode } : {});
  }
}

/** Icon and name in the .exe, as scripts/package-win.js sets them. */
async function brand(exe, ico, version) {
  const { Data, NtExecutable, NtExecutableResource, Resource } = await import('resedit');
  const pe = NtExecutable.from(fs.readFileSync(exe)), res = NtExecutableResource.from(pe);
  const group = Resource.IconGroupEntry.fromEntries(res.entries)[0];
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, Data.IconFile.from(fs.readFileSync(ico)).icons.map((i) => i.data));
  const info = Resource.VersionInfo.fromEntries(res.entries)[0], v = version.split('.').map(Number);
  info.setFileVersion(...v); info.setProductVersion(...v);
  info.setStringValues(info.getAllLanguagesForStringValues()[0], { CompanyName: 'Notes', ProductName: 'Notes', FileDescription: 'Notes', LegalCopyright: 'Notes', InternalName: 'Notes', OriginalFilename: 'Notes.exe', FileVersion: version, ProductVersion: version });
  info.outputToResourceEntries(res.entries);
  res.outputResource(pe);
  fs.writeFileSync(exe, Buffer.from(pe.generate()));
}

async function prepare(zip, stage, exeName, appDir) {
  unzip(zip, stage);
  fs.rmSync(path.join(stage, 'resources', 'default_app.asar'), { force: true });
  const exe = path.join(stage, exeName);
  fs.renameSync(path.join(stage, process.platform === 'win32' || exeName.endsWith('.exe') ? 'electron.exe' : 'electron'), exe);
  if (exeName.endsWith('.exe')) await brand(exe, path.join(appDir, 'build', 'icon.ico'), JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version);
  fs.cpSync(appDir, path.join(stage, 'resources', 'app'), { recursive: true }); // only for the test run
}

function filesIn(dir, rel = '') {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((d) => {
    const r = path.join(rel, d.name);
    if (r === path.join('resources', 'app')) return []; // the program itself stays as it is
    return d.isDirectory() ? filesIn(dir, r) : [r];
  });
}
/** Windows can hold a file for a moment after its program has ended (virus scanners do too). */
async function rename(a, b) {
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.renameSync(a, b); return; }
    catch (err) { if (i >= 60 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err; await sleep(250); }
  }
}

async function swap(root, pid, relaunch, file, switches) {
  const dir = path.join(root, '_update'), stage = path.join(dir, 'new'), old = path.join(dir, 'old'), stateFile = path.join(dir, 'state.json');
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const done = (phase, error) => fs.writeFileSync(stateFile, JSON.stringify({ ...state, phase, error }));
  const running = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; running(); i++) { if (i > 240) return; await sleep(250); }
  const files = filesIn(stage), moved = [];
  try {
    for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.copyFileSync(path.join(stage, f), path.join(root, f + '.new')); } // slow part first
    for (const f of files) {
      const target = path.join(root, f), had = fs.existsSync(target);
      if (had) await rename(target, path.join(old, f));
      moved.push([f, had]);
      await rename(target + '.new', target);
    }
    done('done');
  } catch (err) {
    for (const [f, had] of moved.reverse()) { // everything back as it was
      try { if (had) await rename(path.join(old, f), path.join(root, f)); else fs.rmSync(path.join(root, f), { force: true }); } catch { /* go on with the others */ }
    }
    for (const f of files) try { fs.rmSync(path.join(root, f + '.new'), { force: true }); } catch { /* harmless leftover */ }
    done('failed', err.message);
  }
  if (relaunch) {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    spawn(path.join(root, path.basename(process.execPath)), [...switches, ...(file ? [file] : [])], { cwd: root, env, detached: true, stdio: 'ignore' }).unref();
  }
}

const [mode, ...a] = process.argv.slice(2);
(mode === 'prepare' ? prepare(...a) : swap(a[0], Number(a[1]), a[2] === '1', a[3], a.slice(4)))
  .catch((err) => { console.error(err.message); process.exit(1); });
