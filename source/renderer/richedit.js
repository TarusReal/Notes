// In-place editor for a text box: ordinary text with math zones in it (Alt and +, as in OneNote).
// Lines are <div>s; each math zone is a <math-field> inside a line. A zero-width space beside each
// zone lets the caret sit right before/after it; it is removed again when the text is read back.
import { createMathField, loadMathLive, fieldResult, zoneSpaces, enterField, releaseField, insertTemplate } from './equation.js';
import { OBJ, cleanText } from './model.js';

const ZW = '\u200B';
const isZone = (n) => n && n.nodeType === 1 && n.tagName === 'MATH-FIELD';
const visible = (s) => s.replace(/\u200B/g, '');

/**
 * opts: { host, o, at: {clientX, clientY}?, onFinish(), onZoneFocus(mfOrNull), onStyleKey('b'|'i'), onZoneDone(result), onInput() }
 */
export async function openRichEditor(opts) {
  const { host, o } = opts;
  if (String(o.text || '').includes(OBJ)) await loadMathLive();
  const root = document.createElement('div');
  root.className = 'rich-editor';
  root.contentEditable = 'true';
  root.spellcheck = false;
  host.append(root);

  let active = null;     // zone that has the keyboard focus
  let finished = false;

  const handlers = {
    onExit(mf, dir) {
      zoneDone(mf);
      caretBeside(mf, ['forward', 'downward', 'lineend'].includes(dir) ? 'after' : 'before');
      const step = { upward: ['backward', 'line'], downward: ['forward', 'line'], linestart: ['backward', 'lineboundary'], lineend: ['forward', 'lineboundary'] }[dir];
      if (step) setTimeout(() => window.getSelection().modify('move', ...step), 0);
    },
    onEscape() { opts.onFinish(); },
    onStyleKey(k) { opts.onStyleKey && opts.onStyleKey(k); },
    onRemove(mf) { const prev = mf.previousSibling; mf.remove(); placeAfterNode(prev); },
    // While a zone has the caret, the box around it must not be editable, or the browser hands typed
    // characters to the box instead of the zone.
    onFocus(mf) { root.contentEditable = 'false'; active = mf; opts.onZoneFocus && opts.onZoneFocus(mf); },
    onBlur(mf) {
      zoneDone(mf);
      setTimeout(() => {
        if (active === mf && document.activeElement !== mf) { active = null; editableText(); opts.onZoneFocus && opts.onZoneFocus(null); }
        checkFocus();
      }, 0);
    },
  };
  const zoneDone = (mf) => { const r = fieldResult(mf); if (r && opts.onZoneDone) opts.onZoneDone(r); };

  // ---- build the content
  const lines = String(o.text || '').split('\n');
  let mi = 0;
  for (const line of lines) {
    const div = document.createElement('div');
    const parts = line.split(OBJ);
    parts.forEach((t, i) => {
      if (t) div.append(document.createTextNode(t));
      if (i < parts.length - 1) {
        const m = (o.math || [])[mi++];
        appendZone(div, createMathField(m ? m.latex : '', handlers));
      }
    });
    if (!div.firstChild) div.append(document.createElement('br'));
    root.append(div);
  }

  function appendZone(div, mf) {
    if (!div.lastChild || div.lastChild.nodeType !== 3) div.append(document.createTextNode(ZW));
    div.append(mf, document.createTextNode(ZW));
  }

  function isStartOfBox(n) {
    for (let x = n; x && x !== root; x = x.parentNode) if (x.previousSibling) return false;
    return true;
  }
  let caretMoved = false; // set once a zone is inserted, so the opening caret placement leaves it alone
  function editableText() { if (root.contentEditable !== 'true') root.contentEditable = 'true'; }
  // clicking into the text part while a zone had the caret: make the text editable before the click lands
  root.addEventListener('pointerdown', (e) => { if (!(e.target.closest && e.target.closest('math-field'))) editableText(); }, true);

  /** Makes sure the caret has a place right before and after a zone (an empty text node is not one). */
  function padZone(mf) {
    for (const side of ['previousSibling', 'nextSibling']) {
      const n = mf[side];
      if (n && n.nodeType === 3) { if (!n.data.includes(ZW) && (side === 'nextSibling' || n.data === '')) n.data = side === 'nextSibling' ? ZW + n.data : n.data + ZW; }
      else if (side === 'previousSibling') mf.before(document.createTextNode(ZW));
      else mf.after(document.createTextNode(ZW));
    }
  }

  // ---- caret helpers
  function setCaret(node, offset) {
    if (active) releaseField(active);
    editableText();
    const apply = () => {
      if (!node.isConnected) return;
      const sel = window.getSelection();
      const r = document.createRange();
      r.setStart(node, Math.min(offset, node.nodeType === 3 ? node.data.length : node.childNodes.length));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    };
    root.focus({ preventScroll: true });
    apply();
    // leaving a zone: the browser may move the caret to the start of the box once the zone has let go
    // of the focus; put it back then (but not if typing has already moved on from where we put it)
    setTimeout(() => {
      const sel = window.getSelection();
      if (sel.anchorNode === node && sel.anchorOffset >= offset) return;
      if (sel.anchorNode && node.nodeType === 3 && sel.anchorNode === node.parentNode) return;
      if (root.contains(sel.anchorNode) && sel.anchorNode !== root.firstChild && !(sel.anchorOffset === 0 && isStartOfBox(sel.anchorNode))) return;
      apply();
    }, 0);
  }
  function caretBeside(mf, where) {
    padZone(mf);
    const sib = where === 'after' ? mf.nextSibling : mf.previousSibling;
    if (sib && sib.nodeType === 3) {
      if (where === 'after') setCaret(sib, sib.data.startsWith(ZW) ? 1 : 0);
      else setCaret(sib, sib.data.endsWith(ZW) ? sib.data.length - 1 : sib.data.length);
    } else {
      const parent = mf.parentNode, idx = [...parent.childNodes].indexOf(mf);
      setCaret(parent, where === 'after' ? idx + 1 : idx);
    }
  }
  function placeAfterNode(n) {
    if (n && n.nodeType === 3) setCaret(n, n.data.length);
    else if (n) { const parent = n.parentNode; setCaret(parent, [...parent.childNodes].indexOf(n) + 1); }
    else { editableText(); root.focus(); }
  }
  function focusZone(mf, atEnd) {
    enterField(mf, atEnd);
  }
  /** The zone directly left/right of the text caret, if any. */
  function zoneBeside(dir) {
    const sel = window.getSelection();
    if (!sel.rangeCount || !sel.isCollapsed || !root.contains(sel.anchorNode)) return null;
    let n = sel.anchorNode;
    const off = sel.anchorOffset;
    if (n.nodeType === 3) {
      const rest = dir === 'left' ? n.data.slice(0, off) : n.data.slice(off);
      if (visible(rest) !== '') return null;
      n = dir === 'left' ? n.previousSibling : n.nextSibling;
    } else n = dir === 'left' ? n.childNodes[off - 1] : n.childNodes[off];
    while (n && n.nodeType === 3 && visible(n.data) === '') n = dir === 'left' ? n.previousSibling : n.nextSibling;
    return isZone(n) ? n : null;
  }

  // ---- inserting a zone at the caret (Alt and +)
  async function insertZone() {
    caretMoved = true;
    await loadMathLive();
    const sel = window.getSelection();
    let r = sel.rangeCount && root.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0) : null;
    if (!r) { const last = root.lastElementChild || root; r = document.createRange(); r.selectNodeContents(last); r.collapse(false); }
    r.deleteContents();
    let container = r.startContainer;
    if (container === root) { // caret between lines: put the zone into a line of its own
      const div = document.createElement('div');
      r.insertNode(div);
      r.setStart(div, 0); r.collapse(true);
      container = div;
    }
    const mf = createMathField('', handlers);
    r.insertNode(mf);
    const line = mf.parentNode;
    for (const br of [...line.childNodes].filter((n) => n.nodeName === 'BR')) br.remove();
    padZone(mf);
    focusZone(mf, false);
    return mf;
  }

  // ---- keys in the text part (keys typed inside a zone are handled by the zone)
  root.addEventListener('keydown', (e) => {
    if (e.target !== root) return;
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); opts.onFinish(); return; }
    if (e.altKey && !e.ctrlKey && (k === '+' || e.code === 'NumpadAdd')) { e.preventDefault(); e.stopPropagation(); insertZone(); return; }
    if ((e.ctrlKey || e.metaKey) && ['b', 'i', 'u'].includes(k.toLowerCase())) { // no rich-text formatting: bold/italic apply to the box
      e.preventDefault();
      if (k.toLowerCase() !== 'u' && opts.onStyleKey) opts.onStyleKey(k.toLowerCase());
      return;
    }
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    if (k === 'ArrowRight' || k === 'Delete') {
      const mf = zoneBeside('right');
      if (!mf) return;
      e.preventDefault();
      if (k === 'Delete' && !mf.value) { mf.remove(); return; }
      focusZone(mf, false);
    } else if (k === 'ArrowLeft' || k === 'Backspace') {
      const mf = zoneBeside('left');
      if (!mf) return;
      e.preventDefault();
      if (k === 'Backspace' && !mf.value) { const prev = mf.previousSibling; mf.remove(); placeAfterNode(prev); return; }
      focusZone(mf, true);
    }
  });
  root.addEventListener('paste', (e) => {
    if (e.target !== root && !(e.target instanceof Text)) return;
    e.preventDefault();
    const t = cleanText(e.clipboardData.getData('text/plain'));
    if (t) document.execCommand('insertText', false, t);
  });
  root.addEventListener('drop', (e) => e.preventDefault());
  root.addEventListener('input', () => opts.onInput && opts.onInput()); // from the text and from its equations

  // ---- finishing when focus leaves the box
  function checkFocus() {
    if (finished) return;
    const a = document.activeElement;
    if (a && root.contains(a)) return;
    opts.onFinish();
  }
  root.addEventListener('focusout', () => setTimeout(checkFocus, 0));

  // ---- initial caret; the app calls this as soon as the box is in place, before any further key arrives
  function placeCaret() {
    if (finished || caretMoved) return;
    if (opts.at && document.caretRangeFromPoint) {
      const hit = document.elementFromPoint(opts.at.clientX, opts.at.clientY);
      const zone = hit && hit.closest && hit.closest('math-field');
      if (zone && root.contains(zone)) { focusZone(zone, true); return; }
      const r = document.caretRangeFromPoint(opts.at.clientX, opts.at.clientY);
      if (r && root.contains(r.startContainer)) { setCaret(r.startContainer, r.startOffset); return; }
    }
    const last = root.lastElementChild;
    const tail = last && last.lastChild;
    if (tail && tail.nodeType === 3) setCaret(tail, tail.data.length);
    else if (last) setCaret(last, last.childNodes.length && last.lastChild.nodeName === 'BR' ? 0 : last.childNodes.length);
    else root.focus();
  }

  /** Reads the box back: { text, zones: [{ latex, typeset }] } (empty zones dropped). */
  function read() {
    const out = [''];
    const zones = [];
    let pendingBreak = false; // a line block just ended: the next content starts a new line
    const add = (t) => { if (pendingBreak) { out.push(''); pendingBreak = false; } out[out.length - 1] += t; };
    const walk = (node) => {
      const kids = [...node.childNodes];
      kids.forEach((c, i) => {
        if (c.nodeType === 3) { const v = visible(c.data); if (v) add(v); return; }
        if (isZone(c)) { const r = fieldResult(c); if (r) { add(OBJ); zones.push(r); } else if (zoneSpaces(c)) add(zoneSpaces(c)); return; }
        if (c.nodeName === 'BR') {
          const placeholder = kids.slice(i + 1).every((n) => n.nodeType === 3 && visible(n.data) === '');
          if (pendingBreak) { out.push(''); pendingBreak = false; }
          if (!placeholder) out.push('');
          return;
        }
        if (c.nodeName === 'DIV' || c.nodeName === 'P') {
          if (out[out.length - 1] !== '' || pendingBreak) out.push('');
          pendingBreak = false;
          walk(c);
          pendingBreak = true;
          return;
        }
        walk(c); // spans etc.
      });
    };
    walk(root);
    return { text: out.join('\n'), zones };
  }

  return {
    root,
    placeCaret,
    activeZone: () => (active && root.contains(active) ? active : null),
    insertZone,
    insertTemplate(t) { const mf = this.activeZone(); if (mf) insertTemplate(mf, t); },
    command(cmd) { const mf = this.activeZone(); if (mf) { mf.executeCommand(cmd); mf.focus(); } },
    toggleTextMode() { const mf = this.activeZone(); if (mf) { mf.executeCommand(['switchMode', mf.mode === 'text' ? 'math' : 'text']); mf.focus(); } },
    finish() {
      if (finished) return null;
      finished = true;
      const res = read();
      root.remove();
      return res;
    },
  };
}
