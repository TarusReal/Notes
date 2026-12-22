const { chromium } = require('./playwright');
const fs = require('fs');
const path = require('path');

const MOCK_API = `
window.__saved = null;
window.__dialogs = [];
window.api = {
  getInitialPath: async () => null,
  openDialog: async () => null,
  readFile: async () => { throw new Error('not used'); },
  saveDialog: async (d) => { window.__dialogs.push(d); return '/tmp/pn-out.pdf'; },
  writeFile: async (p, data) => { window.__saved = { p, data }; return true; },
  pathForFile: () => '',
  setDirty: () => {}, setTitle: () => {}, closeNow: () => {},
  _recent: [],
  recentList: async function () { return this._recent.slice(); },
  recentAdd: async function (p) { this._recent = [p, ...this._recent.filter((x) => x !== p)].slice(0, 10); return this._recent; },
  recentRemove: async function (p) { this._recent = this._recent.filter((x) => x !== p); return this._recent; },
  recentClear: async function () { this._recent = []; return []; },
  fileExists: async () => true,
  onCommand: () => {}, onOpenPath: () => {},
};
`;

async function launch({ width = 1200, height = 850 } = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: +(process.env.DSF || 1) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  await page.addInitScript(MOCK_API);
  await page.goto('http://localhost:8765/index.html');
  await page.waitForFunction(() => window.__pdfnotes);
  return { browser, page, errors };
}

async function openPdf(page, file) {
  const b64 = fs.readFileSync(file).toString('base64');
  await page.evaluate(async (b64) => {
    const bin = atob(b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await window.__pdfnotes.loadDocument(u, '/tmp/sample.pdf');
  }, b64);
  await page.waitForTimeout(600);
}

async function savedBytes(page, outFile) {
  const b64 = await page.evaluate(() => {
    const d = window.__saved.data; let s = ''; const CH = 0x8000;
    for (let i = 0; i < d.length; i += CH) s += String.fromCharCode.apply(null, d.subarray(i, i + CH));
    return btoa(s);
  });
  fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
  return outFile;
}

module.exports = { launch, openPdf, savedBytes };
