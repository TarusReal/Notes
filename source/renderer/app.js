import * as pdfjsLib from './vendor/pdfjs/pdf.min.mjs';
import * as M from './model.js';
import { exportPdf, readNotes } from './exporter.js';
import { loadMathLive, previewMarkup, GALLERIES } from './equation.js';
import { forTypesetting } from './linear.js';
import { openRichEditor } from './richedit.js';
import { latexToOutline, loadMathJax } from './math.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const api = window.api;
const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const viewer = $('viewer');
const pagesEl = $('pages');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const S = {
  pdf: null,
  origBytes: null,
  path: null,
  hasNotes: false,       // true when the open file was written by this app (so Save can overwrite it)
  pages: [],
  images: new Map(),     // id -> { bytes, mime, url }
  scale: 1,
  fitMode: 'width',
  tool: 'select',
  sel: null,             // { page, id }
  dirty: false,
  hist: [],
  histIdx: -1,
  cleanIdx: -1,
  clip: null,
  lastPointer: null,     // { page, x, y } last pointer position over a page (page units)
  currentPage: 0,
  style: { stroke: '#000000', fill: null, sw: 2, dash: 'solid', opacity: 1, openTip: false },
  textStyle: { color: '#111111', fill: null, size: 14, bold: false, italic: false, family: 'sans' },
};
let edit = null;         // text box being written in { p, o, ed, typed }
let drag = null;         // active pointer drag

const fileName = (p) => (p || '').split(/[\\/]/).pop();

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------
let toastTimer = 0;
function toast(msg, isError = false, ms = 3200) {
  const t = $('toast');
  t.textContent = msg;
  t.className = isError ? 'error' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

const docName = () => (S.pdf ? fileName(S.path) || 'Untitled.pdf' : '');
function updateTitle() {
  const name = docName();
  const t = S.pdf ? `${S.dirty ? '• ' : ''}${name} — Notes` : 'Notes';
  document.title = t;
  api.setTitle(t);
}
function setDirty(v) {
  S.dirty = v;
  api.setDirty(v, docName(), S.path);
  updateTitle();
}

/** Unsaved = the current state isn't the one last saved, or something is being typed right now. */
const refreshDirty = () => setDirty(S.hist[S.histIdx] !== S.hist[S.cleanIdx] || !!(edit && edit.typed));

/** Error text for people: without Electron's wrapping, and in plain words for the usual cases. */
function errText(err) {
  const m = String(err?.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
  if (/^(EBUSY|EPERM|EACCES|EROFS)/.test(m)) return 'the file is read-only or open in another program. Close it there, or use Save As.';
  if (/^ENOENT/.test(m)) return 'the file or folder no longer exists.';
  if (/^ENOSPC/.test(m)) return 'the disk is full.';
  if (/^EISDIR/.test(m)) return 'there is a folder with that name.';
  if (err?.name === 'PasswordException') return 'it needs a password, and Notes can\'t open password-protected files yet.';
  return m;
}

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
}

const isTyping = (t) =>
  t && (t.tagName === 'MATH-FIELD' || (t.tagName === 'INPUT' && !['checkbox', 'range', 'color', 'button'].includes(t.type)) || t.isContentEditable);

// ---------------------------------------------------------------------------
// Loading a document
// ---------------------------------------------------------------------------
const pdfjsBase = new URL('./vendor/pdfjs/', import.meta.url).href;

function disposeDocument() {
  endEdit();
  for (const p of S.pages) { try { p.task?.cancel(); } catch { /* ignore */ } observer.unobserve(p.el); }
  for (const im of S.images.values()) URL.revokeObjectURL(im.url);
  S.images.clear();
  pagesEl.replaceChildren();
  S.pages = [];
  S.sel = null;
  if (S.pdf) { S.pdf.loadingTask.destroy().catch(() => {}); S.pdf = null; } // PDF.js 6: destroy lives on the loading task
}

async function loadDocument(bytes, path) {
  let saved = null;
  try { saved = await readNotes(bytes); } catch (err) { console.warn('Could not read embedded notes, opening as a plain PDF', err); }
  const orig = saved ? saved.original : bytes;

  const task = pdfjsLib.getDocument({
    data: orig.slice(),
    cMapUrl: pdfjsBase + 'cmaps/', cMapPacked: true,
    standardFontDataUrl: pdfjsBase + 'standard_fonts/',
    wasmUrl: pdfjsBase + 'wasm/', iccUrl: pdfjsBase + 'iccs/',
    isEvalSupported: false, enableScripting: false,
  });
  const pdf = await task.promise;

  // fetch page sizes
  const infos = [];
  for (let start = 1; start <= pdf.numPages; start += 80) {
    const batch = [];
    for (let i = start; i < start + 80 && i <= pdf.numPages; i++) batch.push(pdf.getPage(i));
    for (const pg of await Promise.all(batch)) {
      const vp = pg.getViewport({ scale: 1 });
      infos.push({ pg, w: vp.width, h: vp.height, vt: Array.from(vp.transform) });
    }
  }

  disposeDocument();
  S.pdf = pdf;
  S.origBytes = orig;
  S.path = path || null;
  S.hasNotes = !!saved;
  $('empty').hidden = true;

  if (saved) {
    for (const [id, rec] of saved.images) addImage(id, rec.bytes, rec.mime);
  }

  infos.forEach((info, i) => {
    const p = buildPage(i, info);
    p.objects = upgradeObjects((saved?.notes?.pages?.[i]?.objects || []).map(M.cloneObject));
    S.pages.push(p);
  });
  for (const p of S.pages) renderObjects(p);

  $('pageCount').textContent = '/ ' + pdf.numPages;
  $('pageNum').value = '1';
  S.currentPage = 0;
  S.fitMode = 'width';
  fitWidth();
  viewer.scrollTop = 0;

  S.hist = [serialize()];
  S.histIdx = 0;
  S.cleanIdx = 0;
  setDirty(false);
  deselect();
  refreshUi();
  drawMissing();
}

function buildPage(index, info) {
  const el0 = document.createElement('div');
  el0.className = 'page';
  el0.dataset.i = index;
  const canvas = document.createElement('canvas');
  canvas.className = 'pcanvas';
  const textDiv = document.createElement('div');
  textDiv.className = 'textLayer';
  const svg = el('svg', { class: 'olayer', viewBox: `0 0 ${info.w} ${info.h}` });
  const objs = el('g', { class: 'objs' }, svg);
  const sel = el('g', { class: 'sel' }, svg);
  const editLayer = document.createElement('div');
  editLayer.className = 'editlayer';
  el0.append(canvas, textDiv, svg, editLayer);
  pagesEl.append(el0);

  const p = {
    index, el: el0, canvas, textDiv, svg, objs, sel, editLayer,
    pg: info.pg, w: info.w, h: info.h, vt: info.vt, objects: [],
    visible: false, rendered: false, token: 0, task: null, textLayer: null,
  };
  svg.addEventListener('pointerdown', (e) => onSvgPointerDown(e, p));
  svg.addEventListener('dblclick', (e) => onSvgDblClick(e, p));
  el0.addEventListener('pointerdown', (e) => onPagePointerDown(e, p));
  el0.addEventListener('dblclick', (e) => onPageDblClick(e, p));
  el0.addEventListener('pointermove', (e) => {
    const r = el0.getBoundingClientRect();
    S.lastPointer = { page: index, x: (e.clientX - r.left) / S.scale, y: (e.clientY - r.top) / S.scale };
  });
  applyPageSize(p);
  observer.observe(el0);
  return p;
}

function applyPageSize(p) {
  const w = p.w * S.scale, h = p.h * S.scale;
  p.el.style.width = w + 'px';
  p.el.style.height = h + 'px';
  p.el.style.setProperty('--scale-factor', S.scale);
  p.el.style.setProperty('--total-scale-factor', S.scale);
  p.svg.setAttribute('width', w);
  p.svg.setAttribute('height', h);
}

// ---------------------------------------------------------------------------
// Rendering pages (lazily, only what is near the viewport)
// ---------------------------------------------------------------------------
const observer = new IntersectionObserver((entries) => {
  for (const en of entries) {
    const p = S.pages[Number(en.target.dataset.i)];
    if (!p) continue;
    p.visible = en.isIntersecting;
    if (p.visible) renderPage(p); else releasePage(p);
  }
}, { root: viewer, rootMargin: '900px 0px' });

async function renderPage(p) {
  const token = ++p.token;
  try { p.task?.cancel(); } catch { /* ignore */ }
  try { p.textLayer?.cancel(); } catch { /* ignore */ }
  const scale = S.scale;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vp = p.pg.getViewport({ scale });
  // browsers give up on canvases beyond a certain size: draw very large pages a little less sharp instead of blank
  const res = Math.min(dpr, 16000 / vp.width, 16000 / vp.height, Math.sqrt(5e7 / (vp.width * vp.height)));
  const canvas = document.createElement('canvas');
  canvas.className = 'pcanvas';
  canvas.width = Math.max(1, Math.floor(vp.width * res));
  canvas.height = Math.max(1, Math.floor(vp.height * res));
  const task = p.pg.render({ canvas, viewport: vp, transform: res !== 1 ? [res, 0, 0, res, 0, 0] : undefined });
  p.task = task;
  try { await task.promise; } catch (err) { if (err?.name !== 'RenderingCancelledException') console.error(err); return; }
  if (token !== p.token) return;
  p.canvas.replaceWith(canvas);
  p.canvas = canvas;
  p.rendered = true;

  const textDiv = document.createElement('div');
  textDiv.className = 'textLayer';
  try {
    const tl = new pdfjsLib.TextLayer({ textContentSource: p.pg.streamTextContent(), container: textDiv, viewport: vp });
    p.textLayer = tl;
    await tl.render();
    if (token !== p.token) return;
    p.textDiv.replaceWith(textDiv);
    p.textDiv = textDiv;
  } catch (err) { if (err?.name !== 'AbortException') console.warn('text layer', err); }
}

function releasePage(p) {
  p.token++;
  try { p.task?.cancel(); } catch { /* ignore */ }
  p.canvas.width = 1; p.canvas.height = 1;
  p.textDiv.replaceChildren();
  p.rendered = false;
}

// ---------------------------------------------------------------------------
// Zoom / navigation
// ---------------------------------------------------------------------------
function setScale(s) {
  S.scale = M.clamp(s, 0.25, 5);
  for (const p of S.pages) {
    applyPageSize(p);
    if (p.visible) renderPage(p);
  }
  $('zoomLabel').textContent = Math.round(S.scale * 100) + '%';
  renderSel();
  if (edit) positionEditor();
}
function fitWidth() {
  if (!S.pages.length) return;
  const maxW = Math.max(...S.pages.map((p) => p.w));
  S.fitMode = 'width';
  setScale((viewer.clientWidth - 40) / maxW);
}
function zoomBy(factor, cx, cy) {
  if (!S.pages.length) return;
  S.fitMode = 'free';
  const rect = viewer.getBoundingClientRect();
  const px = (cx ?? rect.left + rect.width / 2) - rect.left;
  const py = (cy ?? rect.top + rect.height / 2) - rect.top;
  const ax = px + viewer.scrollLeft, ay = py + viewer.scrollTop;
  const before = S.scale;
  setScale(S.scale * factor);
  const ratio = S.scale / before;
  viewer.scrollLeft = ax * ratio - px;
  viewer.scrollTop = ay * ratio - py;
}
function goToPage(n) {
  if (!S.pages.length) return;
  n = M.clamp(n, 1, S.pages.length);
  viewer.scrollTop = S.pages[n - 1].el.offsetTop - 14;
}
function updateCurrentPage() {
  if (!S.pages.length) return;
  const mid = viewer.scrollTop + viewer.clientHeight / 3;
  let cur = 0;
  for (let i = 0; i < S.pages.length; i++) {
    if (S.pages[i].el.offsetTop <= mid) cur = i; else break;
  }
  S.currentPage = cur;
  if (document.activeElement !== $('pageNum')) $('pageNum').value = String(cur + 1);
}
let scrollRaf = 0;
viewer.addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateCurrentPage(); });
});
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (S.fitMode === 'width') fitWidth(); }, 120);
});
viewer.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY);
}, { passive: false });

// ---------------------------------------------------------------------------
// Objects -> SVG
// ---------------------------------------------------------------------------
function imageUrl(id) { return S.images.get(id)?.url || ''; }

function buildObjEl(o) {
  const g = el('g', { class: 'obj', 'data-id': o.id });
  const m = M.objectMatrix(o);
  g.setAttribute('transform', `matrix(${m.map((n) => Math.round(n * 10000) / 10000).join(' ')})`);
  const op = o.opacity == null ? 1 : o.opacity;

  if (o.type === 'image') {
    el('image', { href: imageUrl(o.imageId), x: 0, y: 0, width: o.w, height: o.h, preserveAspectRatio: 'none', opacity: op }, g);
    return g;
  }
  if (o.type === 'text') {
    const fam = M.FONT_FAMILIES[o.family] || M.FONT_FAMILIES.sans;
    el('rect', { x: 0, y: 0, width: o.w, height: o.h, fill: o.fill || 'transparent', opacity: o.fill ? op : 1 }, g);
    const style = `font-family:"${fam.css}";font-weight:${o.bold ? 700 : 400};font-style:${o.italic ? 'italic' : 'normal'};white-space:pre`;
    for (const line of M.layoutText(o).lines) {
      for (const sg of line.segs) {
        if (sg.t === 'text') {
          const t = el('text', { x: sg.x, y: line.baseline, fill: sg.pending ? '#9aa8c7' : o.color, 'font-size': o.size, opacity: op, style, 'xml:space': 'preserve' }, g);
          t.textContent = sg.s;
        } else {
          const m = o.math[sg.idx];
          const mg = el('g', { transform: `translate(${sg.x} ${line.baseline - sg.above}) scale(${sg.k})`, 'fill-opacity': op }, g);
          for (const pth of m.outline.paths) el('path', { d: pth.d, fill: pth.fill || o.color }, mg);
        }
      }
    }
    return g;
  }

  // shapes, lines, axes
  const dash = M.dashArray(o);
  for (const pr of M.primitives(o)) {
    if (pr.k === 'path') {
      if (pr.strokeFill) {
        el('path', { d: pr.d, fill: o.stroke, stroke: 'none', 'fill-opacity': op }, g);
        continue;
      }
      const attrs = {
        d: pr.d,
        fill: pr.fill && o.fill ? o.fill : 'none',
        'fill-opacity': op, 'stroke-opacity': op,
        stroke: pr.stroke && o.sw > 0 ? o.stroke : 'none',
        'stroke-width': pr.thin ? Math.max(0.5, o.sw * 0.6) : o.sw,
      };
      if (dash.array.length && !pr.thin && !pr.solid) {
        attrs['stroke-dasharray'] = dash.array.join(' ');
        attrs['stroke-linecap'] = dash.cap;
      }
      el('path', attrs, g);
      if (pr.stroke) el('path', { d: pr.d, class: 'hit', 'stroke-width': Math.max(o.sw, 12), fill: 'none' }, g);
    } else if (pr.k === 'text') {
      const t = el('text', {
        x: pr.x, y: pr.y, fill: o.stroke, 'font-size': pr.size, opacity: op,
        'text-anchor': pr.anchor === 'end' ? 'end' : pr.anchor === 'middle' ? 'middle' : 'start',
        style: `font-family:"PN Sans";font-style:${pr.italic ? 'italic' : 'normal'}`,
      }, g);
      t.textContent = pr.text;
    }
  }
  return g;
}

function renderObjects(p) {
  p.objs.replaceChildren(...p.objects.map(buildObjEl));
  if (edit && edit.p === p) hideEditedEl();
}
function renderObj(p, o) {
  const old = p.objs.querySelector(`[data-id="${o.id}"]`);
  const fresh = buildObjEl(o);
  if (old) old.replaceWith(fresh); else p.objs.append(fresh);
  if (edit && edit.o === o) hideEditedEl();
}
function findObj(sel) {
  if (!sel) return null;
  const p = S.pages[sel.page];
  return p ? p.objects.find((o) => o.id === sel.id) || null : null;
}

// ---------------------------------------------------------------------------
// Selection overlay
// ---------------------------------------------------------------------------
const HANDLES = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };

function renderSel() {
  for (const p of S.pages) p.sel.replaceChildren();
  const o = findObj(S.sel);
  if (!o) return;
  if (edit && edit.o === o) return; // while typing, the box's own outline is the only frame
  const p = S.pages[S.sel.page];
  const k = 1 / S.scale;
  const hs = 9 * k;
  const handle = (parent, name, x, y, extra = {}) =>
    el('rect', { class: 'handle', 'data-handle': name, x: x - hs / 2, y: y - hs / 2, width: hs, height: hs, ...extra }, parent);

  if (o.type === 'line') {
    el('line', { class: 'sel-outline', x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2 }, p.sel);
    handle(p.sel, 'p1', o.x1, o.y1);
    handle(p.sel, 'p2', o.x2, o.y2);
    return;
  }
  const g = el('g', {}, p.sel);
  const m = M.objectMatrix(o);
  g.setAttribute('transform', `matrix(${m.join(' ')})`);
  // Text gets a little breathing room so the handles don't sit on the letters.
  const sized = o.type === 'text'; // size follows the content: corner handles scale it
  const pad = sized ? 5 * k : 0;
  el('rect', { class: 'sel-outline', x: -pad, y: -pad, width: o.w + 2 * pad, height: o.h + 2 * pad }, g);
  const names = sized ? ['nw', 'ne', 'se', 'sw'] : Object.keys(HANDLES);
  for (const n of names) handle(g, n, HANDLES[n][0] * (o.w + 2 * pad) - pad, HANDLES[n][1] * (o.h + 2 * pad) - pad);
  const ry = -26 * k - pad;
  el('line', { class: 'rot-line', x1: o.w / 2, y1: -pad, x2: o.w / 2, y2: ry }, g);
  el('circle', { class: 'handle rot', 'data-handle': 'rot', cx: o.w / 2, cy: ry, r: 5.5 * k }, g);
}

function select(pageIdx, id) {
  if (S.sel && S.sel.page === pageIdx && S.sel.id === id) { renderSel(); return; }
  S.sel = { page: pageIdx, id };
  renderSel();
  syncProps();
}
function deselect() {
  S.sel = null;
  renderSel();
  syncProps();
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
function serialize() { return JSON.stringify(S.pages.map((p) => p.objects)); }
function commit() {
  const snap = serialize();
  if (snap !== S.hist[S.histIdx]) {
    S.hist.length = S.histIdx + 1;
    if (S.cleanIdx > S.histIdx) S.cleanIdx = -1;
    S.hist.push(snap);
    if (S.hist.length > 150) { S.hist.shift(); S.cleanIdx -= 1; }
    S.histIdx = S.hist.length - 1;
  }
  refreshDirty();
  refreshUi();
}
function restore(idx) {
  endEdit();
  S.histIdx = idx;
  const arr = JSON.parse(S.hist[idx]);
  S.pages.forEach((p, i) => { p.objects = arr[i] || []; renderObjects(p); });
  if (S.sel && !findObj(S.sel)) S.sel = null;
  renderSel();
  syncProps();
  refreshDirty();
  refreshUi();
  drawMissing();
}
const undo = () => { if (S.histIdx > 0) restore(S.histIdx - 1); };
const redo = () => { if (S.histIdx < S.hist.length - 1) restore(S.histIdx + 1); };

function refreshUi() {
  const has = !!S.pdf;
  $('btnUndo').disabled = !has || S.histIdx <= 0;
  $('btnRedo').disabled = !has || S.histIdx >= S.hist.length - 1;
  $('btnSave').disabled = !has;
  $('btnSaveAs').disabled = !has;
  for (const b of document.querySelectorAll('#tools button, #shapes button')) b.disabled = !has;
  for (const id of ['btnZoomIn', 'btnZoomOut', 'btnFit', 'btnPrev', 'btnNext']) $(id).disabled = !has;
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------
function setTool(name) {
  endEdit();
  if (name === 'image') { $('imageFile').click(); return; }
  S.tool = name;
  for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('active', b.dataset.tool === name);
  document.body.classList.toggle('creating', name !== 'select');
  document.body.classList.toggle('tool-text', name === 'text' || name === 'math');
  if (name === 'math') { loadMathLive().catch(() => {}); loadMathJax().catch(() => {}); }
}

function toPage(e, p) {
  const r = p.el.getBoundingClientRect();
  return { x: (e.clientX - r.left) / S.scale, y: (e.clientY - r.top) / S.scale };
}

// ---------------------------------------------------------------------------
// Pointer interaction
// ---------------------------------------------------------------------------
function onPagePointerDown(e, p) {
  if (e.target.closest && e.target.closest('.rich-editor')) return;
  endEdit();
  if (S.tool !== 'select') return;
  if (e.target.closest('g.obj') || e.target.closest('[data-handle]')) return;
  deselect();
}

function onSvgPointerDown(e, p) {
  if (e.button !== 0) return;
  endEdit();
  if (S.tool !== 'select') { beginCreate(e, p); e.preventDefault(); e.stopPropagation(); return; }
  const h = e.target.closest('[data-handle]');
  if (h && S.sel && S.sel.page === p.index) {
    beginHandleDrag(e, p, h.dataset.handle);
    e.preventDefault(); e.stopPropagation();
    return;
  }
  const og = e.target.closest('g.obj');
  if (og) {
    select(p.index, og.dataset.id);
    beginMove(e, p);
    e.preventDefault(); e.stopPropagation();
  }
}

function onSvgDblClick(e, p) {
  if (S.tool !== 'select') return;
  const og = e.target.closest('g.obj');
  if (!og) return;
  const o = p.objects.find((x) => x.id === og.dataset.id);
  if (o && o.type === 'text') { select(p.index, o.id); startEdit(p, o, { clientX: e.clientX, clientY: e.clientY }); e.stopPropagation(); }
}

function onPageDblClick(e, p) {
  if (S.tool !== 'select') return;
  if (e.target.closest('g.obj') || e.target.tagName === 'SPAN' || (e.target.closest && e.target.closest('.rich-editor'))) return;
  createText(p, toPage(e, p));
}

function startDrag(d) {
  drag = d;
  document.body.classList.add('dragging');
  window.getSelection()?.removeAllRanges();
  document.addEventListener('pointermove', onDragMove);
  document.addEventListener('pointerup', onDragEnd);
  document.addEventListener('pointercancel', onDragEnd);
}

function beginMove(e, p) {
  const o = findObj(S.sel);
  if (!o) return;
  startDrag({ kind: 'move', p, o, start: toPage(e, p), snap: M.cloneObject(o), moved: false, cx: e.clientX, cy: e.clientY });
}

function beginHandleDrag(e, p, handle) {
  const o = findObj(S.sel);
  if (!o) return;
  const kind = handle === 'rot' ? 'rotate' : (handle === 'p1' || handle === 'p2') ? 'endpoint' : 'resize';
  startDrag({ kind, handle, p, o, start: toPage(e, p), snap: M.cloneObject(o), moved: false, cx: e.clientX, cy: e.clientY });
}

function beginCreate(e, p) {
  const pt = toPage(e, p);
  const tool = S.tool;
  if (tool === 'text' || tool === 'math') { // the rest of this click must not take the keyboard away from the new box
    const keep = (ev) => ev.preventDefault();
    window.addEventListener('mousedown', keep, { capture: true, once: true });
    window.addEventListener('pointerup', () => window.removeEventListener('mousedown', keep, { capture: true }), { capture: true, once: true });
  }
  if (tool === 'text') { createText(p, pt); return; }
  if (tool === 'math') { createText(p, pt, true); return; }
  let o;
  const st = { ...S.style };
  if (tool === 'line' || tool === 'arrow') o = M.makeLine(pt.x, pt.y, pt.x, pt.y, tool === 'arrow', st);
  else if (tool === 'axes') o = M.makeAxes(pt.x, pt.y, 1, 1, st);
  else o = M.makeShape(tool, pt.x, pt.y, 1, 1, st);
  p.objects.push(o);
  renderObj(p, o);
  S.sel = { page: p.index, id: o.id };
  renderSel();
  startDrag({ kind: 'create', p, o, start: pt, snap: M.cloneObject(o), moved: false, cx: e.clientX, cy: e.clientY });
}

function snapAngleEnd(x0, y0, x, y) {
  const a = Math.atan2(y - y0, x - x0), len = Math.hypot(x - x0, y - y0);
  const step = Math.PI / 12;
  const r = Math.round(a / step) * step;
  return [x0 + Math.cos(r) * len, y0 + Math.sin(r) * len];
}

function onDragMove(e) {
  if (!drag) return;
  const { p, o, snap, start, kind } = drag;
  const pt = toPage(e, p);
  if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 3) return;
  drag.moved = true;
  const dx = pt.x - start.x, dy = pt.y - start.y;

  if (kind === 'move') {
    let mx = dx, my = dy;
    if (e.shiftKey) { if (Math.abs(mx) > Math.abs(my)) my = 0; else mx = 0; }
    if (o.type === 'line') { o.x1 = snap.x1 + mx; o.y1 = snap.y1 + my; o.x2 = snap.x2 + mx; o.y2 = snap.y2 + my; }
    else { o.x = snap.x + mx; o.y = snap.y + my; }
  } else if (kind === 'rotate') {
    const cx = snap.x + snap.w / 2, cy = snap.y + snap.h / 2;
    let ang = (Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI + 90;
    if (e.shiftKey) ang = Math.round(ang / 15) * 15;
    ang = ((ang + 180) % 360 + 360) % 360 - 180;
    o.rot = Math.round(ang * 10) / 10;
  } else if (kind === 'endpoint') {
    let x = pt.x, y = pt.y;
    const fixed = drag.handle === 'p1' ? [snap.x2, snap.y2] : [snap.x1, snap.y1];
    if (e.shiftKey) [x, y] = snapAngleEnd(fixed[0], fixed[1], x, y);
    if (drag.handle === 'p1') { o.x1 = x; o.y1 = y; } else { o.x2 = x; o.y2 = y; }
  } else if (kind === 'resize') {
    applyResize(o, snap, drag.handle, pt, e.shiftKey);
  } else if (kind === 'create') {
    if (o.type === 'line') {
      let x = pt.x, y = pt.y;
      if (e.shiftKey) [x, y] = snapAngleEnd(snap.x1, snap.y1, x, y);
      o.x2 = x; o.y2 = y;
    } else {
      let w = Math.abs(dx), h = Math.abs(dy);
      if (e.shiftKey) { w = h = Math.max(w, h); }
      o.w = Math.max(1, w); o.h = Math.max(1, h);
      o.x = dx >= 0 ? start.x : start.x - o.w;
      o.y = dy >= 0 ? start.y : start.y - o.h;
    }
  }
  renderObj(p, o);
  renderSel();
  syncPropsValues();
}

function applyResize(o, s, handle, pt, shift) {
  const hx = { nw: -1, n: 0, ne: 1, e: 1, se: 1, s: 0, sw: -1, w: -1 }[handle];
  const hy = { nw: -1, n: -1, ne: -1, e: 0, se: 1, s: 1, sw: 1, w: 0 }[handle];
  const c0x = s.x + s.w / 2, c0y = s.y + s.h / 2;
  const [qx, qy] = M.rotPoint(pt.x - c0x, pt.y - c0y, -(s.rot || 0));
  const ax = -hx * s.w / 2, ay = -hy * s.h / 2;       // fixed (opposite) corner/edge, local frame
  let nw = hx ? (hx > 0 ? qx - ax : ax - qx) : s.w;
  let nh = hy ? (hy > 0 ? qy - ay : ay - qy) : s.h;
  const corner = hx !== 0 && hy !== 0;
  const keep = corner && (shift || o.type === 'image' || o.type === 'text');
  if (keep) {
    const k = Math.max(nw / s.w, nh / s.h, 0.02);
    nw = s.w * k; nh = s.h * k;
  }
  nw = Math.max(nw, 6); nh = Math.max(nh, 6);
  const cxl = hx ? ax + (hx * nw) / 2 : 0;
  const cyl = hy ? ay + (hy * nh) / 2 : 0;
  const [rx, ry] = M.rotPoint(cxl, cyl, s.rot || 0);
  const cx = c0x + rx, cy = c0y + ry;
  if (o.type === 'text') {
    o.size = M.clamp(Math.round(s.size * (nw / s.w) * 10) / 10, 4, 400);
    M.refit(o);
    o.x = cx - o.w / 2; o.y = cy - o.h / 2;
    return;
  }
  o.w = nw; o.h = nh; o.x = cx - nw / 2; o.y = cy - nh / 2;
}

function onDragEnd() {
  document.removeEventListener('pointermove', onDragMove);
  document.removeEventListener('pointerup', onDragEnd);
  document.removeEventListener('pointercancel', onDragEnd);
  document.body.classList.remove('dragging');
  const d = drag;
  drag = null;
  if (!d) return;
  if (d.kind === 'create') {
    const { p, o } = d;
    if (!d.moved || (o.type === 'line' ? Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 4 : o.w < 4 && o.h < 4)) {
      if (o.type === 'line') { o.x2 = o.x1 + 110; o.y2 = o.y1; }
      else if (o.type === 'axes') { o.w = 170; o.h = 170; o.x = d.start.x - 85; o.y = d.start.y - 85; }
      else { o.w = 110; o.h = o.shape === 'ellipse' || o.shape === 'rect' ? 70 : 90; o.x = d.start.x - o.w / 2; o.y = d.start.y - o.h / 2; }
    }
    renderObj(p, o);
    setTool('select');
    renderSel();
    syncProps();
    commit();
    return;
  }
  if (d.moved) { commit(); }
}

// ---------------------------------------------------------------------------
// Text editing (text with math zones: Alt and + inserts one at the caret, as in OneNote)
// ---------------------------------------------------------------------------
function createText(p, pt, withZone = false) {
  endEdit();
  const o = M.makeText(pt.x, pt.y, { ...S.textStyle });
  M.refitText(o);
  o.y = pt.y - (o.size * M.LINE_HEIGHT) / 2;
  p.objects.push(o);
  renderObj(p, o);
  setTool('select');
  S.sel = { page: p.index, id: o.id };
  renderSel();
  syncProps();
  startEdit(p, o).then(() => { if (withZone && edit && edit.o === o && edit.ed) edit.ed.insertZone(); });
}

/** Alt and +: a math zone at the caret of the text box being written in, or a new text box with one. */
function mathZoneHere() {
  if (edit) { if (edit.ed) edit.ed.insertZone(); return; }
  const t = insertionTarget();
  createText(S.pages[t.page], { x: t.x, y: t.y }, true);
}

function hideEditedEl() {
  const g = edit && edit.p.objs.querySelector(`[data-id="${edit.o.id}"]`);
  if (g) g.style.visibility = 'hidden';
}

// ---- drawing equations (MathJax outlines, cached by LaTeX)
const outlineCache = new Map(); // typeset LaTeX -> Promise<outline>
function outlineFor(typeset) {
  let pr = outlineCache.get(typeset);
  if (!pr) { pr = latexToOutline(typeset); outlineCache.set(typeset, pr); pr.catch(() => outlineCache.delete(typeset)); }
  return pr;
}

const undrawable = new Set(); // LaTeX that MathJax rejects: stays visible as LaTeX, not tried again
/**
 * Draws every equation that has no outline yet. Done apart from the edit itself, so that text is in the
 * undo history (and counts as unsaved) at once, however long the drawing takes. Saving waits for this.
 */
async function drawMissing() {
  const doc = S.pdf;
  const missing = () => S.pages.flatMap((p) => p.objects.filter((o) => o.type === 'text').flatMap((o) => (o.math || []).filter((m) => !m.outline && !undrawable.has(m.latex))));
  for (let todo = missing(); todo.length; todo = missing()) {
    for (const { latex, typeset } of todo) {
      let outline = null;
      try { outline = await outlineFor(typeset || forTypesetting(latex)); } catch (err) {
        undrawable.add(latex);
        toast('Could not draw an equation: ' + errText(err) + ' It is shown as LaTeX; double-click to fix it.', true, 8000);
      }
      if (S.pdf !== doc) return;
      if (outline) placeOutline(latex, outline);
    }
  }
}
function placeOutline(latex, outline) {
  const inHistory = serialize() === S.hist[S.histIdx];
  for (const p of S.pages) for (const o of p.objects) {
    const hits = o.type === 'text' ? (o.math || []).filter((m) => m.latex === latex && !m.outline) : [];
    if (!hits.length) continue;
    for (const m of hits) { m.outline = outline; delete m.typeset; }
    if (edit && edit.o === o) { M.refit(o); continue; }
    refitKeepTopLeft(o);
    renderObj(p, o);
  }
  renderSel();
  if (inHistory) S.hist[S.histIdx] = serialize(); // same state, now drawn: not a step of its own to undo
}

let editSeq = 0;
async function startEdit(p, o, at) {
  endEdit();
  const token = ++editSeq;
  edit = { p, o, ed: null, typed: false };
  hideEditedEl();
  renderSel();
  syncProps();
  let ed;
  try {
    ed = await openRichEditor({
      host: p.editLayer, o, at,
      onFinish: () => { if (edit && edit.ed === ed) endEdit(); },
      onInput: () => { if (edit && edit.o === o && !edit.typed) { edit.typed = true; refreshDirty(); } },
      onZoneFocus: () => { if (edit && edit.ed === ed) { syncProps(); if (!ed.activeZone()) closeGallery(); else decorateEqbar(); } },
      onStyleKey: (k) => { applyProp((x) => { if (k === 'b') x.bold = !x.bold; else x.italic = !x.italic; }, [k === 'b' ? 'bold' : 'italic']); },
      onZoneDone: (r) => { outlineFor(r.typeset).catch(() => {}); }, // start drawing it already
    });
  } catch (err) {
    console.error(err);
    toast('Could not start editing: ' + (err?.message || err), true, 7000);
    if (edit && edit.o === o) { edit = null; renderObjects(p); renderSel(); }
    return;
  }
  if (!edit || token !== editSeq || edit.o !== o) { ed.finish(); return; } // closed while loading
  edit.ed = ed;
  positionEditor();
  ed.placeCaret();
  loadMathJax().catch(() => {});
}

function refitKeepTopLeft(o) {
  const before = M.apply(M.objectMatrix(o), 0, 0);
  M.refit(o);
  const after = M.apply(M.objectMatrix(o), 0, 0);
  o.x += before[0] - after[0];
  o.y += before[1] - after[1];
  renderSel();
}

function positionEditor() {
  if (!edit || !edit.ed) return;
  const { o } = edit;
  const n = edit.ed.root;
  const fam = M.FONT_FAMILIES[o.family] || M.FONT_FAMILIES.sans;
  const k = S.scale;
  n.style.left = o.x * k + 'px';
  n.style.top = o.y * k + 'px';
  n.style.minWidth = Math.max(o.size * 2, 10) * k + 'px';
  n.style.fontFamily = `"${fam.css}"`;
  n.style.fontSize = o.size * k + 'px';
  n.style.fontWeight = o.bold ? '700' : '400';
  n.style.fontStyle = o.italic ? 'italic' : 'normal';
  n.style.color = o.color;
  n.style.background = o.fill ? o.fill : '';
  n.style.opacity = o.opacity == null ? 1 : o.opacity;
  n.style.transformOrigin = `${(o.w * k) / 2}px ${(o.h * k) / 2}px`;
  n.style.transform = `rotate(${o.rot || 0}deg)`;
  n.style.setProperty('--math-scale', M.MATH_SCALE);
}

function endEdit() {
  if (!edit) return;
  const { p, o, ed } = edit;
  edit = null;
  closeGallery();
  if (ed) {
    const res = ed.finish();
    const old = new Map((o.math || []).map((m) => [m.latex, m.outline]));
    o.text = res.text;
    o.math = res.zones.map((z) => (old.get(z.latex) ? { latex: z.latex, outline: old.get(z.latex) } : { latex: z.latex, outline: null, typeset: z.typeset }));
  }
  if (!String(o.text || '').trim()) { // nothing in it (an equation counts as a character)
    p.objects = p.objects.filter((x) => x !== o);
    if (S.sel && S.sel.id === o.id) S.sel = null;
    renderObjects(p);
  } else {
    refitKeepTopLeft(o);
    renderObj(p, o);
  }
  renderSel();
  syncProps();
  commit(); // no new step if nothing changed
  drawMissing();
}

/** Files saved by the previous version had equations as separate objects: turn them into text boxes holding one zone. */
function upgradeObjects(objects) {
  return objects.map((o) => {
    if (o.type !== 'math') { if (o.type === 'text' && !o.math) o.math = []; return o; }
    const t = M.makeText(o.x, o.y, { size: Math.round(((o.size || 16) / M.MATH_SCALE) * 10) / 10, color: o.color || '#111111', opacity: o.opacity ?? 1 });
    t.id = o.id; t.rot = o.rot || 0; t.text = M.OBJ; t.math = [{ latex: o.latex || '', outline: o.outline || null }];
    M.refitText(t);
    return t;
  });
}

// ---- equation toolbar + palette ----
const eqbar = $('eqbar'), eqGallery = $('eqGallery');
const HELP = [
  ['Alt and +', 'equation at the caret of the text you are writing (or a new text box with one)'],
  ['→', 'one step out: of the exponent, fraction, function, integral (highlighted) …; when nothing is open, back to the text'],
  ['Enter', 'new line; what follows the caret moves down with it'],
  ['x/y  Space', 'fraction · (a+b)/(c+d) drops the brackets'],
  ['x^2  Space', 'superscript · x^(n+1), e^-x^2'],
  ['x_ij  Space', 'subscript · x_i^2 for both'],
  ['Space', 'builds up what you typed; otherwise a normal space, as many as you like'],
  ['\\ Space', 'a plain backslash (every other character is typed as usual)'],
  ['\\alpha  Space', 'symbols by name: \\int \\sum \\infty \\partial \\pm \\to …'],
  ['\\sqrt(x+1)  \\cbrt  \\qdrt', 'roots (they take what comes after them)'],
  ['\\matrix \\abs \\cases', 'structures by name (Office names work)'],
  ['<=  >=  /=  +-  ->', '≤  ≥  ≠  ±  →     /\\in → ∉ (a slash negates)'],
  ['sin  cos  log  lim …', 'become functions when you press Space, with a box for what they apply to'],
  ['Text button or \\text  Space', 'optional: letters that are not slanted'],
  ['Esc', 'finish the text box'],
];
function buildEqbar() {
  eqbar.replaceChildren();
  for (const g of GALLERIES) {
    const b = document.createElement('button');
    b.className = 'eqgal' + (g.kind === 'structs' ? ' struct' : '');
    b.dataset.gal = g.id;
    b.title = g.title;
    b.innerHTML = `<span class="ml">${g.kind === 'structs' ? '' : g.label}</span><svg class="caret" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></svg>`;
    eqbar.append(b);
  }
  const sep = document.createElement('div'); sep.className = 'sep'; eqbar.append(sep);
  const t = document.createElement('button'); t.id = 'eqText'; t.title = 'Letters that are not slanted (or type \\text and Space)'; t.textContent = 'Text'; eqbar.append(t);
  const h = document.createElement('button'); h.id = 'eqHelp'; h.title = 'How to type equations'; h.textContent = '?'; eqbar.append(h);
}
buildEqbar();
function decorateEqbar() { // structure buttons show a small rendered formula (needs MathLive loaded)
  for (const b of eqbar.querySelectorAll('.eqgal.struct')) {
    const g = GALLERIES.find((x) => x.id === b.dataset.gal);
    const span = b.querySelector('.ml');
    if (!span.innerHTML) span.innerHTML = previewMarkup(g.label);
  }
}
// keep keyboard focus in the equation while clicking its toolbar
for (const n of [eqbar, eqGallery]) n.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

function closeGallery() { eqGallery.hidden = true; eqGallery.replaceChildren(); for (const b of eqbar.querySelectorAll('.open')) b.classList.remove('open'); }
function openGalleryPanel(btn, fill) {
  const wasOpen = btn.classList.contains('open');
  closeGallery();
  if (wasOpen) return;
  fill(eqGallery);
  btn.classList.add('open');
  eqGallery.hidden = false;
  const r = btn.getBoundingClientRect();
  const w = eqGallery.offsetWidth;
  eqGallery.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
  eqGallery.style.top = r.bottom + 4 + 'px';
}
function galleryContent(g) {
  return (panel) => {
    panel.className = g.kind;
    for (const sec of g.sections) {
      const h = document.createElement('div'); h.className = 'gh'; h.textContent = sec.name; panel.append(h);
      const grid = document.createElement('div'); grid.className = 'grid'; panel.append(grid);
      for (const [latex, tip, plain] of sec.items) {
        const b = document.createElement('button');
        b.className = 'gi';
        b.dataset.latex = latex;
        b.title = tip || latex.replace(/#\?/g, '□');
        if (plain) { b.textContent = plain; b.classList.add('plain'); } else b.innerHTML = previewMarkup(latex);
        grid.append(b);
      }
    }
    if (g.matrix) {
      const h = document.createElement('div'); h.className = 'gh'; h.textContent = 'With the caret inside a matrix'; panel.append(h);
      const row = document.createElement('div'); row.className = 'acts'; panel.append(row);
      for (const [cmd, label] of [['addRowAfter', '+ Row below'], ['addRowBefore', '+ Row above'], ['addColumnAfter', '+ Column right'], ['addColumnBefore', '+ Column left'], ['removeRow', '− Row'], ['removeColumn', '− Column']]) {
        const b = document.createElement('button'); b.className = 'ga'; b.dataset.cmd = cmd; b.textContent = label; row.append(b);
      }
    }
  };
}
function helpContent(panel) {
  panel.className = 'help';
  const h = document.createElement('div'); h.className = 'gh'; h.textContent = 'Typing equations (like OneNote)'; panel.append(h);
  const tbl = document.createElement('table');
  for (const [k, v] of HELP) { const tr = document.createElement('tr'); const a = document.createElement('td'); a.textContent = k; const b = document.createElement('td'); b.textContent = v; tr.append(a, b); tbl.append(tr); }
  panel.append(tbl);
}
eqbar.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  const ed = edit && edit.ed;
  if (!b || !ed || !ed.activeZone()) return;
  if (b.dataset.gal) { decorateEqbar(); openGalleryPanel(b, galleryContent(GALLERIES.find((g) => g.id === b.dataset.gal))); return; }
  if (b.id === 'eqHelp') { openGalleryPanel(b, helpContent); return; }
  if (b.id === 'eqText') { closeGallery(); ed.toggleTextMode(); }
});
eqGallery.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  const ed = edit && edit.ed;
  if (!b || !ed) return;
  if (b.dataset.latex) { ed.insertTemplate(b.dataset.latex); closeGallery(); }
  else if (b.dataset.cmd) { ed.command(b.dataset.cmd); }
});
document.addEventListener('pointerdown', (e) => { if (!eqGallery.hidden && !e.target.closest('#eqGallery') && !e.target.closest('#eqbar')) closeGallery(); }, true);

// ---------------------------------------------------------------------------
// Properties bar
// ---------------------------------------------------------------------------
const propsEl = $('props');
function selKey(o) { return o.type === 'shape' ? 'shape' : o.type; }

function syncProps() {
  const o = findObj(S.sel);
  propsEl.classList.toggle('empty', !o);
  if (!o) return;
  const key = edit && edit.o === o && edit.ed && edit.ed.activeZone() ? 'mathedit' : selKey(o);
  for (const n of propsEl.querySelectorAll('[data-for]')) n.hidden = !n.dataset.for.split(' ').includes(key);
  $('fillLabel').textContent = o.type === 'text' ? 'Background' : 'Fill';
  $('propTitle').textContent = o.type === 'shape' ? M.SHAPES[o.shape] : { line: o.arrowEnd || o.arrowStart ? 'Arrow' : 'Line', axes: 'Axes', text: 'Text', image: 'Image' }[o.type];
  if (key === 'mathedit') $('propTitle').textContent = 'Equation';
  syncPropsValues();
}
function syncPropsValues() {
  const o = findObj(S.sel);
  if (!o) return;
  const setv = (id, v) => { const n = $(id); if (document.activeElement !== n) n.value = v; };
  setv('pStroke', o.stroke || '#000000');
  setv('pFill', o.fill || '#ffffff');
  $('pNoFill').checked = !o.fill;
  setv('pSw', o.sw ?? 2);
  setv('pDash', o.dash || 'solid');
  setv('pColor', o.color || '#111111');
  setv('pFamily', o.family || 'sans');
  setv('pSize', Math.round((o.size || 14) * 10) / 10);
  $('pBold').classList.toggle('active', !!o.bold);
  $('pItalic').classList.toggle('active', !!o.italic);
  $('pArrowStart').checked = !!o.arrowStart;
  $('pArrowEnd').checked = !!o.arrowEnd;
  $('pOpenTip').checked = !!o.openTip;
  setv('pOrigin', o.origin || 'center');
  setv('pTick', o.tick ?? 20);
  $('pLabels').checked = o.labels !== false;
  setv('pOpacity', o.opacity ?? 1);
  setv('pRot', Math.round((o.rot || 0) * 10) / 10);
}

function applyProp(fn, rememberKey) {
  const o = findObj(S.sel);
  if (!o) return;
  fn(o);
  if (o.type === 'text') { refitKeepTopLeft(o); if (edit && edit.o === o) positionEditor(); }
  if (rememberKey) rememberDefaults(o, rememberKey);
  renderObj(S.pages[S.sel.page], o);
  renderSel();
  if (!S.dirty) setDirty(true);
  syncPropsValues();
}
function rememberDefaults(o, keys) {
  for (const k of keys) {
    if (k in S.style && o.type !== 'text' && o.type !== 'image') S.style[k] = o[k];
    if (k in S.textStyle && o.type === 'text') S.textStyle[k] = o[k];
  }
}
function bind(id, evt, handler) { $(id).addEventListener(evt, handler); }
function bindLive(id, fn, keys) {
  const n = $(id);
  const read = () => (n.type === 'checkbox' ? n.checked : n.value);
  n.addEventListener('input', () => { if (n.type !== 'number' || n.value !== '') applyProp((o) => fn(o, read()), keys); }); // an emptied number box is about to be retyped
  n.addEventListener('change', () => { commit(); if (n.type === 'number' && n.value === '') { n.blur(); syncPropsValues(); } });
}
bindLive('pStroke', (o, v) => { o.stroke = v; }, ['stroke']);
bindLive('pFill', (o, v) => { o.fill = v; }, ['fill']);
bindLive('pNoFill', (o, v) => { o.fill = v ? null : ($('pFill').value || '#ffffff'); }, ['fill']);
bindLive('pSw', (o, v) => { o.sw = M.clamp(parseFloat(v) || 0, 0, 40); }, ['sw']);
bindLive('pDash', (o, v) => { o.dash = v; }, ['dash']);
bindLive('pColor', (o, v) => { o.color = v; }, ['color']);
bindLive('pFamily', (o, v) => { o.family = v; }, ['family']);
bindLive('pSize', (o, v) => { o.size = M.clamp(parseFloat(v) || 14, 4, 400); }, ['size']);
bindLive('pArrowStart', (o, v) => { o.arrowStart = v; }, []);
bindLive('pArrowEnd', (o, v) => { o.arrowEnd = v; }, []);
bindLive('pOpenTip', (o, v) => { o.openTip = v; }, ['openTip']);
bindLive('pOrigin', (o, v) => { o.origin = v; }, []);
bindLive('pTick', (o, v) => { o.tick = M.clamp(parseFloat(v) || 0, 0, 200); }, []);
bindLive('pLabels', (o, v) => { o.labels = v; }, []);
bindLive('pOpacity', (o, v) => { o.opacity = M.clamp(parseFloat(v) || 1, 0.1, 1); }, ['opacity']);
bindLive('pRot', (o, v) => { o.rot = parseFloat(v) || 0; }, []);
bind('pBold', 'click', () => { applyProp((o) => { o.bold = !o.bold; }, ['bold']); commit(); });
bind('pItalic', 'click', () => { applyProp((o) => { o.italic = !o.italic; }, ['italic']); commit(); });
$('pNoFill').addEventListener('change', syncPropsValues);

function reorder(front) {
  const o = findObj(S.sel);
  if (!o) return;
  const p = S.pages[S.sel.page];
  p.objects = p.objects.filter((x) => x !== o);
  if (front) p.objects.push(o); else p.objects.unshift(o);
  renderObjects(p);
  commit();
}
function duplicateSel() {
  const o = findObj(S.sel);
  if (!o) return;
  const p = S.pages[S.sel.page];
  const c = M.cloneObject(o);
  c.id = M.newId();
  if (c.type === 'line') { c.x1 += 14; c.y1 += 14; c.x2 += 14; c.y2 += 14; } else { c.x += 14; c.y += 14; }
  p.objects.push(c);
  renderObj(p, c);
  select(p.index, c.id);
  commit();
}
function deleteSel() {
  const o = findObj(S.sel);
  if (!o) return;
  const p = S.pages[S.sel.page];
  p.objects = p.objects.filter((x) => x !== o);
  renderObjects(p);
  deselect();
  commit();
}
bind('pFront', 'click', () => reorder(true));
bind('pBack', 'click', () => reorder(false));
bind('pDup', 'click', duplicateSel);
bind('pDel', 'click', deleteSel);

// ---------------------------------------------------------------------------
// Images (paste, file, drop)
// ---------------------------------------------------------------------------
async function bitmapToBytes(bitmap, mimeOut) {
  const c = document.createElement('canvas');
  c.width = bitmap.width; c.height = bitmap.height;
  const ctx = c.getContext('2d');
  if (mimeOut === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bitmap, 0, 0);
  const blob = await new Promise((res) => c.toBlob(res, mimeOut, 0.92));
  return new Uint8Array(await blob.arrayBuffer());
}

function insertionTarget() {
  const lp = S.lastPointer;
  if (lp && S.pages[lp.page] && lp.x >= 0 && lp.y >= 0 && lp.x <= S.pages[lp.page].w && lp.y <= S.pages[lp.page].h) return lp;
  const p = S.pages[S.currentPage];
  return { page: S.currentPage, x: p.w / 2, y: p.h / 2 };
}

function addImage(id, bytes, mime) {
  S.images.set(id, { bytes, mime, url: URL.createObjectURL(new Blob([bytes], { type: mime === 'jpeg' ? 'image/jpeg' : 'image/png' })) });
}

async function insertImageBlob(blob, target) {
  if (!S.pdf) { toast('Open a PDF first.', true); return; }
  try {
    const bmp = await createImageBitmap(blob);
    let bytes, mime;
    if (blob.type === 'image/png') { bytes = new Uint8Array(await blob.arrayBuffer()); mime = 'png'; }
    else if (blob.type === 'image/jpeg') { bytes = await bitmapToBytes(bmp, 'image/jpeg'); mime = 'jpeg'; } // re-encoded so phone-photo rotation is baked in
    else { bytes = await bitmapToBytes(bmp, 'image/png'); mime = 'png'; }
    const id = M.newId();
    addImage(id, bytes, mime);

    const t = target || insertionTarget();
    const p = S.pages[t.page];
    let w = bmp.width * 0.75, h = bmp.height * 0.75;
    const k = Math.min(1, (p.w * 0.8) / w, (p.h * 0.8) / h);
    w *= k; h *= k;
    const o = M.makeImage(M.clamp(t.x - w / 2, 0, Math.max(0, p.w - w)), M.clamp(t.y - h / 2, 0, Math.max(0, p.h - h)), w, h, id);
    p.objects.push(o);
    renderObj(p, o);
    setTool('select');
    select(p.index, o.id);
    commit();
  } catch (err) {
    console.error(err);
    toast('Could not read that image.', true);
  }
}

$('imageFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) await insertImageBlob(f, null);
});

document.addEventListener('paste', async (e) => {
  const items = [...(e.clipboardData?.items || [])];
  const img = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'));
  const text = M.cleanText(e.clipboardData?.getData('text/plain') || '');
  if (isTyping(e.target)) { // text goes where the caret is; a picture can't, so it becomes an object of its own
    if (!edit || !img || text) return;
    e.preventDefault();
    const file = img.getAsFile();
    endEdit();
    await insertImageBlob(file, null);
    return;
  }
  e.preventDefault();
  if (!S.pdf) return;
  if (img) { await insertImageBlob(img.getAsFile(), null); return; }
  if (S.clip && (text === '[Notes object]' || !text)) { pasteObject(); return; }
  if (text.trim()) {
    const t = insertionTarget();
    const p = S.pages[t.page];
    const o = M.makeText(t.x, t.y, { ...S.textStyle, text });
    M.refitText(o);
    p.objects.push(o);
    renderObj(p, o);
    select(p.index, o.id);
    commit();
  }
});
document.addEventListener('copy', (e) => {
  if (isTyping(e.target) || window.getSelection()?.toString()) return;
  const o = findObj(S.sel);
  if (!o) return;
  S.clip = { o: M.cloneObject(o), image: S.images.get(o.imageId) };
  e.clipboardData.setData('text/plain', '[Notes object]');
  e.preventDefault();
});
document.addEventListener('cut', (e) => {
  if (isTyping(e.target)) return;
  const o = findObj(S.sel);
  if (!o) return;
  S.clip = { o: M.cloneObject(o), image: S.images.get(o.imageId) };
  e.clipboardData.setData('text/plain', '[Notes object]');
  e.preventDefault();
  deleteSel();
});
function pasteObject() {
  if (!S.clip) return;
  const t = insertionTarget();
  const p = S.pages[t.page];
  const c = M.cloneObject(S.clip.o);
  c.id = M.newId();
  if (c.type === 'image' && !S.images.has(c.imageId)) addImage(c.imageId, S.clip.image.bytes, S.clip.image.mime); // copied in another document
  const b = M.pageBounds(c);
  const dx = t.x - (b.x + b.w / 2), dy = t.y - (b.y + b.h / 2);
  if (c.type === 'line') { c.x1 += dx; c.y1 += dy; c.x2 += dx; c.y2 += dy; } else { c.x += dx; c.y += dy; }
  p.objects.push(c);
  renderObj(p, c);
  select(p.index, c.id);
  commit();
}

// drag & drop of files onto the window
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragover'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragover'); });
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragover');
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    if (!(await mayLeave())) return;
    await openBytes(new Uint8Array(await f.arrayBuffer()), api.pathForFile(f) || null);
  } else if (f.type.startsWith('image/')) {
    let target = null;
    const pageEl = e.target.closest?.('.page');
    if (pageEl) { const p = S.pages[Number(pageEl.dataset.i)]; target = { page: p.index, ...toPage(e, p) }; }
    await insertImageBlob(f, target);
  }
});

// ---------------------------------------------------------------------------
// Open / Save
// ---------------------------------------------------------------------------
/** Before another PDF replaces this one: true = go ahead (nothing unsaved, saved now, or not wanted). */
async function mayLeave() {
  endEdit(); // what is being typed counts too
  if (!S.dirty) return true;
  const answer = await api.askUnsaved();
  if (answer === 'save') return (await cmdSave(false)) && !S.dirty;
  return answer === 'discard';
}
async function openBytes(bytes, path) {
  try {
    await loadDocument(bytes, path);
    if (path) api.recentAdd(path).catch(() => {});
  } catch (err) {
    console.error(err);
    toast('Could not open this PDF: ' + errText(err), true, 6000);
  }
}
async function openPath(path) {
  try {
    const bytes = await api.readFile(path);
    await openBytes(new Uint8Array(bytes), path);
  } catch (err) {
    toast('Could not read the file: ' + errText(err), true, 6000);
  }
}
async function cmdOpen() {
  if (!(await mayLeave())) return;
  const p = await api.openDialog();
  if (p) await openPath(p);
}

async function fetchFont(file) {
  const r = await fetch(new URL('./vendor/fonts/' + file, import.meta.url));
  return r.arrayBuffer();
}

let saving = Promise.resolve();
/** One save at a time; a second Ctrl+S waits for the first. */
function cmdSave(forceAs = false) {
  const run = saving.then(() => save(forceAs));
  saving = run.catch(() => {});
  return run;
}
async function save(forceAs) {
  if (!S.pdf) return false;
  endEdit();
  commit(); // a value still being changed in the options bar
  await drawMissing();
  const doc = S.pdf, state = S.hist[S.histIdx]; // exactly this gets saved, whatever is edited meanwhile
  const pages = JSON.parse(state).map((objects, i) => ({ vt: S.pages[i].vt, objects }));
  if (!pages.some((p) => p.objects.length) && !S.hasNotes) { toast('Nothing to save yet — add some text, an image or a shape first.'); return false; }
  let target = S.path;
  if (forceAs || !target || !S.hasNotes) {
    target = await api.saveDialog(target || 'Untitled.pdf');
    if (!target) return false;
  }
  try {
    toast('Saving…', false, 20000);
    const out = await exportPdf({ origBytes: S.origBytes, pages, images: S.images, fetchFont });
    await api.writeFile(target, out);
    api.recentAdd(target).catch(() => {});
    toast('Saved ' + fileName(target));
    if (S.pdf !== doc) return true; // another document was opened meanwhile
    S.path = target;
    S.hasNotes = true;
    S.cleanIdx = S.hist.lastIndexOf(state);
    refreshDirty();
    return true;
  } catch (err) {
    console.error(err);
    toast('Could not save: ' + errText(err), true, 7000);
    return false;
  }
}

api.onCommand(async (name) => {
  if (name === 'open') await cmdOpen();
  else if (name === 'save') await cmdSave(false);
  else if (name === 'saveAs') await cmdSave(true);
  else if (name === 'saveThenClose') { if (await cmdSave(false) && !S.dirty) api.closeNow(); else api.closeCancelled(); }
  else if (name === 'zoomIn') zoomBy(1.15);
  else if (name === 'zoomOut') zoomBy(1 / 1.15);
  else if (name === 'fitWidth') fitWidth();
});
api.onOpenPath(async (p) => { if (await mayLeave()) await openPath(p); });

// ---------------------------------------------------------------------------
// Toolbar + keyboard
// ---------------------------------------------------------------------------
$('btnOpen').addEventListener('click', cmdOpen);

$('btnUpdate').addEventListener('click', () => api.checkUpdates());
api.onUpdate?.(({ state, text, percent, loud }) => {
  const b = $('btnUpdate');
  b.classList.toggle('busy', ['checking', 'downloading', 'preparing'].includes(state));
  b.classList.toggle('ready', state === 'ready');
  b.title = b.classList.contains('busy') ? text : state === 'ready' ? 'Update ready: click to restart Notes now' : 'Search for updates';
  if (loud ? text : ['ready', 'installed'].includes(state) || (state === 'error' && /put back/.test(text))) toast(text, state === 'error', state === 'error' ? 9000 : state === 'none' || percent === undefined && state !== 'preparing' ? 4000 : 60000);
});

/** Run in a hidden window by an update, with the new engine: open, draw on, save and reopen a PDF. */
async function selfTest() {
  const blank = await PDFLib.PDFDocument.create(); blank.addPage([400, 300]);
  await loadDocument(await blank.save(), null);
  S.pages[0].objects.push(M.makeShape('rect', 20, 20, 80, 40, {}), M.makeLine(20, 100, 120, 140, true, {}));
  commit();
  const pages = S.pages.map((p) => ({ vt: p.vt, objects: p.objects }));
  const saved = await exportPdf({ origBytes: S.origBytes, pages, images: S.images, fetchFont });
  await loadDocument(saved.slice(), null);
  if (S.pages.length !== 1 || S.pages[0].objects.length !== 2) return 'the saved PDF did not come back complete';
  const page = await (await pdfjsLib.getDocument({ data: saved.slice() }).promise).getPage(1), viewport = page.getViewport({ scale: 1 }), c = document.createElement('canvas');
  c.width = viewport.width; c.height = viewport.height;
  await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport, intent: 'print' }).promise;
  const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < px.length; i += 4) if (px[i] < 100 && px[i + 3] > 200) return 'ok';
  return 'the PDF was not drawn';
}

// ---- Recent files menu ----
const recentMenu = $('recentMenu'), btnRecent = $('btnRecent');
function splitPath(p) {
  const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
  return { name: p.slice(i + 1), dir: i > 0 ? p.slice(0, i) : '' };
}
function closeRecent() {
  recentMenu.hidden = true;
  btnRecent.setAttribute('aria-expanded', 'false');
}
async function openRecentMenu() {
  const list = await api.recentList();
  recentMenu.replaceChildren();
  if (!list.length) {
    const d = document.createElement('div'); d.className = 'empty'; d.textContent = 'No recently opened PDFs yet';
    recentMenu.append(d);
  }
  for (const p of list) {
    const { name, dir } = splitPath(p);
    const b = document.createElement('button');
    b.setAttribute('role', 'menuitem'); b.title = p;
    const n = document.createElement('span'); n.className = 'name'; n.textContent = name;
    // direction:rtl keeps the end of a long folder path visible; the bdi stops it reordering the text
    const d = document.createElement('span'); d.className = 'dir';
    const bdi = document.createElement('bdi'); bdi.textContent = dir; d.append(bdi);
    b.append(n, d);
    b.addEventListener('click', () => { closeRecent(); openRecent(p); });
    recentMenu.append(b);
  }
  if (list.length) {
    recentMenu.append(document.createElement('hr'));
    const c = document.createElement('button'); c.className = 'clear'; c.setAttribute('role', 'menuitem'); c.textContent = 'Clear list';
    c.addEventListener('click', async () => { await api.recentClear(); closeRecent(); toast('Recent list cleared'); });
    recentMenu.append(c);
  }
  recentMenu.hidden = false;
  btnRecent.setAttribute('aria-expanded', 'true');
  recentMenu.querySelector('button')?.focus();
}
async function openRecent(p) {
  if (!(await api.fileExists(p))) {
    await api.recentRemove(p);
    toast(`"${splitPath(p).name}" is no longer at ${p} — it was moved, renamed or deleted, so it was removed from Recent.`, true, 7000);
    return;
  }
  if (!(await mayLeave())) return;
  await openPath(p);
}
btnRecent.addEventListener('click', (e) => {
  e.stopPropagation();
  if (recentMenu.hidden) openRecentMenu(); else closeRecent();
});
document.addEventListener('pointerdown', (e) => { if (!recentMenu.hidden && !e.target.closest('#recentWrap')) closeRecent(); }, true);
recentMenu.addEventListener('keydown', (e) => {
  const items = [...recentMenu.querySelectorAll('button')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRecent(); btnRecent.focus(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); items[(i + 1) % items.length]?.focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); items[(i - 1 + items.length) % items.length]?.focus(); }
});
$('btnSave').addEventListener('click', () => cmdSave(false));
$('btnSaveAs').addEventListener('click', () => cmdSave(true));
$('btnUndo').addEventListener('click', undo);
$('btnRedo').addEventListener('click', redo);
$('btnZoomIn').addEventListener('click', () => zoomBy(1.15));
$('btnZoomOut').addEventListener('click', () => zoomBy(1 / 1.15));
$('btnFit').addEventListener('click', fitWidth);
$('btnPrev').addEventListener('click', () => goToPage(S.currentPage));
$('btnNext').addEventListener('click', () => goToPage(S.currentPage + 2));
$('pageNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') { goToPage(parseInt(e.target.value, 10) || 1); e.target.blur(); } });
$('pageNum').addEventListener('change', (e) => goToPage(parseInt(e.target.value, 10) || 1));
for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
viewer.addEventListener('pointerdown', (e) => { if (e.target === viewer || e.target === pagesEl) { endEdit(); deselect(); } });

const TOOL_KEYS = { v: 'select', t: 'text', e: 'math', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', x: 'axes' };

document.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  const typing = isTyping(e.target) || e.target.tagName === 'SELECT';
  const key = e.key.toLowerCase();

  // global commands that work everywhere
  if (ctrl && key === 'o') { e.preventDefault(); cmdOpen(); return; }
  if (ctrl && key === 's') { e.preventDefault(); cmdSave(e.shiftKey); return; }
  if (ctrl && (key === '=' || key === '+')) { e.preventDefault(); zoomBy(1.15); return; }
  if (ctrl && key === '-') { e.preventDefault(); zoomBy(1 / 1.15); return; }
  if (ctrl && key === '0') { e.preventDefault(); fitWidth(); return; }
  // Alt and + : math zone at the caret (or a new text box with one), as in OneNote
  if (e.altKey && !ctrl && (e.key === '+' || e.code === 'NumpadAdd') && S.pdf) { e.preventDefault(); mathZoneHere(); return; }
  if (typing) return;

  if (ctrl && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (ctrl && key === 'y') { e.preventDefault(); redo(); return; }
  if (ctrl && key === 'd') { e.preventDefault(); duplicateSel(); return; }
  if (ctrl && key === ']') { e.preventDefault(); reorder(true); return; }
  if (ctrl && key === '[') { e.preventDefault(); reorder(false); return; }
  if (ctrl && (key === 'b' || key === 'i')) {
    const o = findObj(S.sel);
    if (o && o.type === 'text') { e.preventDefault(); applyProp((x) => { if (key === 'b') x.bold = !x.bold; else x.italic = !x.italic; }, [key === 'b' ? 'bold' : 'italic']); commit(); }
    return;
  }
  if (ctrl) return;

  if (e.key === 'Escape') { if (S.tool !== 'select') setTool('select'); else deselect(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { if (S.sel) { e.preventDefault(); deleteSel(); } return; }
  if ((e.key === 'Enter' || e.key === 'F2') && S.sel) {
    const o = findObj(S.sel);
    if (o && o.type === 'text') { e.preventDefault(); startEdit(S.pages[S.sel.page], o); }
    return;
  }
  if (e.key.startsWith('Arrow') && S.sel) {
    const o = findObj(S.sel);
    if (!o) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (o.type === 'line') { o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; } else { o.x += dx; o.y += dy; }
    renderObj(S.pages[S.sel.page], o);
    renderSel();
    commit();
    return;
  }
  if (!e.altKey && TOOL_KEYS[key] && S.pdf) { e.preventDefault(); setTool(TOOL_KEYS[key]); }
});

window.addEventListener('beforeunload', () => { for (const im of S.images.values()) URL.revokeObjectURL(im.url); });

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------
(async function init() {
  refreshUi();
  setTool('select');
  updateTitle();
  const jobs = [];
  for (const fam of Object.values(M.FONT_FAMILIES)) {
    for (const [b, i] of [[0, 0], [1, 0], [0, 1], [1, 1]]) jobs.push(document.fonts.load(`${i ? 'italic ' : ''}${b ? 'bold ' : ''}16px "${fam.css}"`));
  }
  try { await Promise.all(jobs); } catch (err) { console.warn('font preload', err); }
  setTimeout(() => { loadMathLive().then(decorateEqbar).catch(() => {}); }, 1200); // ready before the first Alt and +
  const initial = await api.getInitialPath();
  if (initial) await openPath(initial);
})();

// Handy for debugging / automated tests.
window.__pdfnotes = { selfTest, S, M, mathZoneHere, createText, editState: () => edit, loadDocument, openBytes, openPath, openRecent, cmdSave, setTool, select, undo, redo, commit, renderObjects, zoomBy, fitWidth, insertImageBlob, startEdit, endEdit, goToPage };
