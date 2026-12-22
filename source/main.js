'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const updater = require('./update');

// Everything the UI needs is served from app://local/ so that ES modules,
// fetch() and web workers behave the same way they would on a web server.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const APP_NAME = 'Notes'; // package.json keeps the old internal name, so that settings and Recent stay where they are
const RENDERER_DIR = path.join(__dirname, 'renderer');
let win = null;
let dirty = false;
let docName = '';
let asking = false;
let docPath = null;
let relaunch = false;    // start again after closing, to finish an update
let sessionEnding = false; // Windows is shutting down: no time to swap files
// An update tries out the new engine with this before it is put in place (see update.js).
const selfTest = app.commandLine.getSwitchValue('self-test');
if (selfTest) app.setPath('userData', selfTest);
let closing = false;
let pendingOpenPath = null;

function pdfFromArgv(argv, cwd = process.cwd()) {
  // First argument that looks like an existing .pdf file (skips electron flags).
  for (const a of argv.slice(1)) {
    if (/\.pdf$/i.test(a) && fs.existsSync(path.resolve(cwd, a))) return path.resolve(cwd, a);
  }
  return null;
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

function buildMenu() {
  const template = [
    {
      label: '&File',
      submenu: [
        { label: '&Open…', accelerator: 'CmdOrCtrl+O', registerAccelerator: false, click: () => send('command', 'open') },
        { label: '&Save', accelerator: 'CmdOrCtrl+S', registerAccelerator: false, click: () => send('command', 'save') },
        { label: 'Save &As…', accelerator: 'CmdOrCtrl+Shift+S', registerAccelerator: false, click: () => send('command', 'saveAs') },
        { type: 'separator' },
        { label: 'Check for &updates', click: () => checkUpdates(true) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: '&View',
      submenu: [
        { label: 'Zoom &In', accelerator: 'CmdOrCtrl+=', registerAccelerator: false, click: () => send('command', 'zoomIn') },
        { label: 'Zoom &Out', accelerator: 'CmdOrCtrl+-', registerAccelerator: false, click: () => send('command', 'zoomOut') },
        { label: '&Fit Width', accelerator: 'CmdOrCtrl+0', registerAccelerator: false, click: () => send('command', 'fitWidth') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** The one "unsaved changes" window, for closing the program and for opening another PDF: 'save', 'discard' or 'cancel'. */
async function askUnsaved() {
  if (asking || !win) return 'cancel'; // already on screen
  asking = true;
  try {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Save', "Don't save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      noLink: true, // ordinary Windows buttons in a row, all in the program's language
      title: APP_NAME,
      message: `Do you want to save changes to ${docName}?`,
      detail: "Your changes will be lost if you don't save them.",
    });
    return ['save', 'discard'][response] || 'cancel';
  } finally { asking = false; }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 850,
    minWidth: 700,
    minHeight: 500,
    backgroundColor: '#e9ebee',
    autoHideMenuBar: true,
    title: APP_NAME,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // preload needs require('electron'); contextIsolation keeps the page isolated
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); // nothing in the app leads anywhere else
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadURL('app://local/index.html');

  win.on('close', async (e) => {
    if (closing || !dirty) return;
    e.preventDefault();
    const answer = await askUnsaved();
    if (answer === 'cancel') relaunch = false;
    if (answer === 'discard') { closing = true; if (win) win.close(); }
    else if (answer === 'save') { send('command', 'saveThenClose'); }
  });
  win.on('session-end', () => { sessionEnding = true; });
  win.on('closed', () => { win = null; });
}

function serveApp() {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const full = path.normalize(path.join(RENDERER_DIR, rel));
    if (!full.startsWith(RENDERER_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(full).toString());
  });
}

async function runSelfTest() {
  try {
    serveApp();
    const w = new BrowserWindow({ show: false, width: 1200, height: 850, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
    await w.loadURL('app://local/index.html');
    const result = await w.webContents.executeJavaScript('window.__pdfnotes.selfTest()');
    if (result !== 'ok') throw new Error(result);
    app.exit(0);
  } catch (err) { console.error(String(err?.message || err)); app.exit(1); }
}

// ---------- updates ----------
let updating = null, loud = false;
const tellUpdate = (state, text, percent) => send('update', { state, text, percent, loud });
/** From the button (manual) or at the start (quiet: only speaks up when an update is ready). */
async function checkUpdates(manual) {
  if (manual) loud = true;
  if (updating) return; // already at it; from now on with messages if the button was pressed
  if (!app.isPackaged) { if (manual) tellUpdate('error', 'Updates only work in the packaged program.'); loud = false; return; }
  if (manual && !updater.isReady()) tellUpdate('checking', 'Looking for updates…');
  updating = updater.update((state, percent) => tellUpdate(state, state === 'downloading' ? `Downloading the update… ${percent} %` : 'Testing the update…', percent), manual);
  try {
    const r = await updating;
    if (r.none) tellUpdate('none', 'Notes is up to date.');
    else if (r.version) {
      tellUpdate('ready', 'An update is ready. It is installed when you close Notes.');
      if (loud) await offerRestart();
    } else tellUpdate('none', '');
  } catch (err) {
    console.error('update', err);
    tellUpdate('error', 'Could not update: ' + (/^net::|fetch failed/.test(err.message) ? 'no connection to the update server.' : err.message + '.'));
  } finally { updating = null; loud = false; }
}
async function offerRestart() {
  const { response } = await dialog.showMessageBox(win, {
    type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1, noLink: true, title: APP_NAME,
    message: 'An update is ready to be installed.', detail: 'Notes restarts and opens your PDF again. With "Later" it is installed when you close Notes.',
  });
  if (response === 0 && win) { relaunch = true; win.close(); }
}
app.on('will-quit', () => { if (app.isPackaged && !selfTest) updater.quit(relaunch, docPath, !sessionEnding && gotLock); });

const gotLock = !!selfTest || app.requestSingleInstanceLock();
if (selfTest) {
  app.whenReady().then(runSelfTest);
} else if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv, cwd) => {
    const p = pdfFromArgv(argv, cwd);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (p) send('open-path', p);
    }
  });

  app.whenReady().then(() => {
    serveApp();

    pendingOpenPath = pdfFromArgv(process.argv);
    buildMenu();
    createWindow();
    if (app.isPackaged) setTimeout(async () => { // after the window is up
      const last = await updater.resume();
      if (last?.phase === 'done') tellUpdate('installed', 'Notes was updated.');
      else if (last?.phase === 'failed') tellUpdate('error', 'The update could not be installed, so the previous version was put back.');
      checkUpdates(false);
    }, 4000);
  });

  app.on('window-all-closed', () => app.quit());
}

// ---------- IPC ----------
ipcMain.handle('get-initial-path', () => {
  const p = pendingOpenPath;
  pendingOpenPath = null;
  return p;
});

ipcMain.handle('open-dialog', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open PDF',
    properties: ['openFile'],
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths[0];
});

ipcMain.handle('read-file', async (_e, p) => {
  const buf = await fs.promises.readFile(p);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});

ipcMain.handle('save-dialog', async (_e, defaultPath) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Save PDF',
    defaultPath,
    filters: [{ name: 'PDF documents', extensions: ['pdf'] }],
  });
  if (r.canceled || !r.filePath) return null;
  return /\.pdf$/i.test(r.filePath) ? r.filePath : r.filePath + '.pdf';
});

ipcMain.handle('write-file', async (_e, p, data) => {
  // Write beside the target first, then rename, so a crash can't leave half a file.
  const tmp = p + '.pdfnotes-tmp';
  try {
    await fs.promises.writeFile(tmp, Buffer.from(data));
    await fs.promises.rename(tmp, p);
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  return true;
});

// ---------- recent files (stored in the app's user-data folder) ----------
const RECENT_MAX = 10;
const recentFile = () => path.join(app.getPath('userData'), 'recent.json');
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
function readRecent() {
  try {
    const list = JSON.parse(fs.readFileSync(recentFile(), 'utf8'));
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
function writeRecent(list) {
  try {
    fs.mkdirSync(path.dirname(recentFile()), { recursive: true });
    fs.writeFileSync(recentFile(), JSON.stringify(list.slice(0, RECENT_MAX), null, 1));
  } catch (err) { console.error('recent list', err); }
}
ipcMain.handle('recent-list', () => readRecent());
ipcMain.handle('recent-add', (_e, p) => {
  if (typeof p !== 'string' || !p) return readRecent();
  const list = [p, ...readRecent().filter((x) => !samePath(x, p))];
  writeRecent(list);
  return list.slice(0, RECENT_MAX);
});
ipcMain.handle('recent-remove', (_e, p) => {
  const list = readRecent().filter((x) => !samePath(x, p));
  writeRecent(list);
  return list;
});
ipcMain.handle('recent-clear', () => { writeRecent([]); return []; });
ipcMain.handle('file-exists', async (_e, p) => {
  try { return (await fs.promises.stat(p)).isFile(); } catch { return false; }
});

ipcMain.handle('ask-unsaved', () => askUnsaved());
ipcMain.on('set-dirty', (_e, v, name, p) => { dirty = !!v; docName = String(name || ''); docPath = p || null; });
ipcMain.on('close-cancelled', () => { relaunch = false; });
ipcMain.on('check-updates', () => checkUpdates(true));
ipcMain.on('set-title', (_e, t) => { if (win) win.setTitle(t); });
ipcMain.on('close-now', () => { closing = true; if (win) win.close(); });
