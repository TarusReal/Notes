// Runs every check: node test/run-all.js [--app]   (--app: also the ones in the real Electron app)
// Linux only. Needs Playwright, Chrome, qpdf, poppler-utils, Python with Pillow and, for --app, xvfb-run.
const { spawnSync, spawn } = require('child_process');
const path = require('path');
const root = path.join(__dirname, '..');
const browser = ['linear.mjs', 'interact.js', 'open-tip.js', 'edit.js', 'rot.js', 'reopen.js', 'incremental.js', 'large.js', 'chars.js', 'unicode.js', 'equations.js',
  'arrows.js', 'slots.js', 'slot-steps.js', 'zonenav.js', 'review.js'];
const app = ['electron-e2e.js', 'electron-close.js', 'electron-switch.js', 'electron-recent.js', 'electron-eq.js', 'electron-review.js'];
const server = spawn('python3', ['-m', 'http.server', '8765'], { cwd: path.join(root, 'renderer'), stdio: 'ignore' });
let failed = 0;
setTimeout(() => {
  for (const f of [...browser, ...(process.argv.includes('--app') ? app : [])]) {
    const file = path.join(__dirname, f);
    const r = f.startsWith('electron') ? spawnSync('xvfb-run', ['-a', 'node', file], { cwd: root }) : spawnSync('node', [file], { cwd: root });
    const out = String(r.stdout);
    // "errors:" / "console problems:" lines list what the page logged; the local server has no favicon, hence the 404
    const logged = /(errors|console problems): (?!none|\[\]|\[ *\])/.test(out.replace(/errors: \[\s*'[^']*404[^']*'\s*\]/g, ''));
    const ok = r.status === 0 && !/^(FAIL|SOME FAILED)|\d+ FAILED/m.test(out) && !logged;
    if (!ok) failed++;
    console.log(ok ? 'ok    ' : 'FAILED', f);
    if (!ok) console.log(out.split('\n').filter((l) => /FAIL|rror|problem/.test(l)).slice(0, 8).join('\n'), String(r.stderr).split('\n').filter((l) => /Error/.test(l)).slice(0, 3).join('\n'));
  }
  server.kill();
  console.log(failed ? `${failed} suites failed` : 'all suites passed');
  process.exit(failed ? 1 : 0);
}, 1000);
