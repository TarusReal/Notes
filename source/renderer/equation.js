// Math zones inside text boxes: MathLive fields with OneNote's typing rules
// (linear input that is "built up" when Space or an operator is typed; \name + Space for symbols).
import { buildUp, forTypesetting, PENDING_SUP, PENDING_SUB, PENDING_ROOT, BIGOPS, FUNCTIONS, BODY } from './linear.js';
import { cleanText } from './model.js';
import { GALLERIES, OFFICE_SYMBOLS, OFFICE_STRUCTS } from './palette.js';

let ML = null;
export async function loadMathLive() {
  if (ML) return ML;
  ML = await import('./vendor/mathlive/mathlive.min.mjs');
  const MFE = ML.MathfieldElement;
  MFE.fontsDirectory = new URL('./vendor/mathlive/fonts/', import.meta.url).href;
  MFE.soundsDirectory = null;
  MFE.keypressSound = null;
  MFE.plonkSound = null;
  return ML;
}

// Typed character sequences converted at once (as in Office: <= is ≤ and so on). The key is the character
// just typed; each entry is [what stands before it, result]. Ctrl+Z right after gives the plain characters back.
const PAIRS = {
  '-': [[['+'], '\\pm']],
  '+': [[['-'], '\\mp']],
  '=': [[['<'], '\\le'], [['>'], '\\ge'], [['!'], '\\ne'], [['\\sim'], '\\cong'], [['/'], '\\ne']],
  '>': [[['<', '-'], '\\leftrightarrow'], [['-'], '\\rightarrow'], [['\\le'], '\\Leftrightarrow'], [['='], '\\Rightarrow'], [['/'], '\\ngtr']],
  '<': [[['/'], '\\nless']],
  '~': [[['\\sim'], '\\approx']],
  '.': [[['.', '.'], '\\ldots']],
};
// Characters that end the current piece of linear input, like Space does (they are then typed as usual).
const BUILD_KEYS = new Set(['+', '-', '=', '<', '>', ',', ';', ')', ']', '}', '|']);
// Characters that mean something else to TeX: what to insert so that the character itself appears.
const LITERAL = {
  '^': PENDING_SUP, '_': PENDING_SUB, '"': '\\char"22 ', '\\': '\\backslash ', '#': '\\#', '$': '\\$', '%': '\\%', '&': '\\&',
  '{': '\\lbrace ', '}': '\\rbrace ', '[': '\\lbrack ', ']': '\\rbrack ', '~': '\\sim ', ' ': '\\ ', '\u00a0': '\\ ', '\t': '\\ \\ \\ \\ ',
};
const lit = (c) => LITERAL[c] || c;
// Roots typed by name work like OneNote's √: a sign that takes the operand after it (\sqrt(x+1) Space).
const ROOT_NAMES = { '\\sqrt': 2, '\\cbrt': 3, '\\qdrt': 4 };
const typed = new WeakMap(); // the \name being typed in each field

/**
 * Creates a math zone. handlers: { onExit(mf, 'forward' | 'backward' | 'upward' | 'downward' | 'linestart' | 'lineend'),
 * onEscape(mf), onRemove(mf), onFocus(mf), onBlur(mf), onStyleKey('b' | 'i') }
 * MathLive must be loaded (loadMathLive) first.
 */
export function createMathField(latex, handlers) {
  const mf = new ML.MathfieldElement();
  mf.className = 'mathzone';
  // (no contenteditable="false" here: MathLive then treats the field as read-only)
  mf.mathVirtualKeyboardPolicy = 'manual';
  mf.value = latex || '';
  mf.addEventListener('mount', () => configure(mf), { once: true });
  configure(mf);
  mf.addEventListener('keydown', (e) => onKey(e, mf, handlers), { capture: true });
  mf.addEventListener('beforeinput', (e) => onText(e, mf), { capture: true });
  mf.addEventListener('paste', (e) => onPaste(e, mf), { capture: true });
  mf.addEventListener('focus', () => handlers.onFocus && handlers.onFocus(mf));
  mf.addEventListener('blur', () => { tidy(mf); handlers.onBlur && handlers.onBlur(mf); });
  return mf;
}
function configure(mf) {
  if (mf.shadowRoot && !mf.shadowRoot.querySelector('#pn-body')) { // shows that the caret is still inside the integral, sum ...
    const st = document.createElement('style');
    st.id = 'pn-body';
    st.textContent = '.eqbody:has(.ML__caret), .eqbody:has(.ML__placeholder-selected), .eqbody:has(.ML__selected), .eqfn:has(.ML__caret), .eqfn:has(.ML__placeholder-selected) { background: rgba(43, 95, 217, .16); border-radius: 3px; } .eqfn .ML__mathit { font-family: KaTeX_Main; font-style: normal; }';
    mf.shadowRoot.append(st);
  }
  try {
    mf.macros = { ...mf.macros, ...Object.fromEntries(Object.entries(OFFICE_SYMBOLS).map(([k, v]) => [k, { def: v, expand: true, captureSelection: true }])) };
    mf.inlineShortcuts = {}; // typing is handled here (typeChar), so nothing gets reinterpreted behind our back
    mf.smartFence = false;   // no closing brackets that weren't typed
    mf.smartSuperscript = false;
    mf.menuItems = [];       // the library's own right-click menu doesn't belong here
  } catch { /* options become settable once the element is attached */ }
}

/** Puts the caret into a field, with the keyboard connected at once (MathLive itself only does that 60 ms later). */
export function enterField(mf, atEnd) {
  mf.focus();
  const sink = mf._mathfield && mf._mathfield.keyboardDelegate;
  if (sink) sink.focus();
  mf.position = atEnd ? mf.lastOffset : 0;
}

/** The caret leaves the field. MathLive ignores that for 60 ms after it got the focus and would pull the caret back in. */
export function releaseField(mf) {
  const inner = mf._mathfield;
  if (!inner || typeof inner.onBlur !== 'function') return;
  inner.focusBlurInProgress = false;
  inner.onBlur();
}

/** Puts a palette template at the caret of a field. */
export function insertTemplate(mf, template) {
  if (mf.mode === 'latex') finishName(mf);
  mf.insert(withBody(template), { insertionMode: 'replaceSelection', selectionMode: 'placeholder', format: 'latex', mode: 'math', focus: true });
  mf.focus();
}

// ---- the box behind an integral, sum, limit, function (sin, log ...): gives it an inside and an outside, as a fraction has
const OP = `\\\\(?:${[...BIGOPS, ...FUNCTIONS].join('|')})(?![a-zA-Z])|\\\\operatorname\\*?\\{(?:[^{}]|\\{[^{}]*\\})*\\}`;
const OP_TEMPLATE = new RegExp(`^((?:${OP})((?:[_^]\\{(?:[^{}]|\\{[^{}]*\\})*\\})*))\\s*((?!\\\\left).+)?$`);
function withBody(template) {
  const m = OP_TEMPLATE.exec(template);
  return m && (m[2] || m[3]) && !template.includes(BODY) ? `${m[1]}${BODY}${m[3] || '#?'}}` : template;
}
const OP_NAMES = new Set([...BIGOPS, ...FUNCTIONS]);
const atomAt = (mf) => mf._mathfield.model.at(mf.position);
/** Something that applies to what comes after it: every integral, sum, limit and named function the library knows. */
const isOp = (a) => !!a && (((a.type === 'operator' || a.type === 'extensible-symbol') && !/^\\(Re|Im)$/.test(a.command)) || /^\\operatorname/.test(a.command || '')
  || (a.type === 'macro' && (OP_NAMES.has(String(a.command).slice(1)) || /lim(sup|inf)?$/.test(a.command))));
const isBigOp = (a) => isOp(a) && BIGOPS.has(String(a.command).slice(1));
const afterOp = (mf) => mf.selectionIsCollapsed && isOp(atomAt(mf));
const openBody = (mf) => mf.insert(`${BODY}\\placeholder{}}`, { insertionMode: 'replaceSelection', selectionMode: 'placeholder', format: 'latex', mode: 'math' });
/** In a still empty box: remove it again, so that ∫ can get its limits (\\int Space _0^1). */
function closeEmptyBody(mf) {
  const model = mf._mathfield.model, box = atomAt(mf).parent;
  if (!box || box.command !== '\\class' || !isOp(box.leftSibling)) return false;
  const [s, e] = model.getSiblingsRange(mf.position);
  if (mf.getValue(s, e, 'latex').replace(/\\placeholder\{\}/g, '').trim()) return false;
  const end = model.offsetOf(box);
  mf.selection = { ranges: [[s - 1, end]] };
  mf.executeCommand('deleteBackward');
  return true;
}

/** Between two slots of one structure (base|exponent, limits|content, a|/|b, name|brackets): not a place to write. */
function betweenSlots(mf) {
  const a = atomAt(mf), r = a && a.rightSibling, l = a && a.leftSibling;
  const isBox = (x) => !!x && x.command === '\\class';
  const isSlash = (x) => !!x && /^\\char/.test(x.command || '') && !!x.args && !!x.args[0] && x.args[0].number === 0x2f;
  if (!a || a.type === 'first' || !r) return false;
  if (isBox(a)) return r.type === 'subsup' || (r.type === 'leftright' && !!a.args && /eqfn/.test(String(a.args[0]))) || (isSlash(r) && isBox(r.rightSibling));
  const thin = (x) => !!x && x.command === '\\!'; // only the skewed fraction a/b has this
  if (thin(a) || thin(r) || thin(l)) return true;
  if (a.type === 'leftright' && r.type === 'subsup') return /\\left\./.test(mf.getValue(mf._mathfield.model.offsetOf(l || a), mf.position, 'latex')); // evaluation bar
  if (a.type === 'subsup' && isBox(r)) return isOp(l) || (!!l && l.type === 'group'); // limsup_x|..., left-hand scripts
  if (isSlash(a)) return isBox(l) && isBox(r);
  return isOp(a) && isBox(r);
}
/** One arrow step, straight from slot to slot. */
function step(mf, dir) {
  mf.executeCommand(dir > 0 ? 'moveToNextChar' : 'moveToPreviousChar');
  for (let i = 0; i < 4 && mf.selectionIsCollapsed && betweenSlots(mf); i++) mf.position += dir;
  const model = mf._mathfield.model, p = mf.position, next = model.at(p + 1);
  if (mf.selectionIsCollapsed && next && next.type === 'placeholder' && next.parent === atomAt(mf).parent) mf.selection = { ranges: [[p, p + 1]] };
}

function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }

const put = (mf, latex) => mf.insert(latex, { insertionMode: 'replaceSelection', selectionMode: 'after', format: 'latex', mode: 'math' });

/** Keys that are not text. Everything that produces a character goes through onText/typeChar instead. */
function onKey(e, mf, h) {
  if (e.isComposing) return;
  const k = e.key;
  if (k === 'Escape') { stop(e); tidy(mf); h.onEscape && h.onEscape(mf); return; }
  // AltGr (\ { } [ ] @ € ~ | on many keyboards) may be reported as Ctrl+Alt: that is typing, not a shortcut
  const altGr = (e.getModifierState && e.getModifierState('AltGraph')) || (e.ctrlKey && e.altKey);
  if (!altGr) {
    if ((e.ctrlKey || e.metaKey) && /^[bi]$/i.test(k)) { stop(e); h.onStyleKey && h.onStyleKey(k.toLowerCase()); return; } // as in the text around it
    if (e.ctrlKey || e.metaKey) return;
    if (e.altKey) { if (k === '+') stop(e); return; } // Alt++ inside a zone does nothing (no nested zones)
  }
  const latexMode = mf.mode === 'latex';
  if (Array.from(k).length === 1) {
    if (latexMode && /^[a-zA-Z]$/.test(k)) return; // a letter of a \name: the library shows its suggestions
    e.stopImmediatePropagation(); // the library must not treat the key as a command; its text arrives in onText
    return;
  }
  if (latexMode) {
    if (k === 'ArrowRight') { stop(e); finishName(mf); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { typed.set(mf, null); return; } // choosing from the suggestion list
    if (k === 'Backspace') { const n = typed.get(mf); if (n) typed.set(mf, n.slice(0, -1)); return; }
    if ((k === 'Enter' || k === 'Tab') && typed.get(mf)) { stop(e); finishName(mf); return; }
    return;
  }

  const collapsed = mf.selectionIsCollapsed;
  const atEnd = collapsed && mf.position >= mf.lastOffset, atStart = collapsed && mf.position <= 0;
  const range = mf._mathfield.model.getSiblingsRange(mf.position);
  const boxEnd = collapsed && (atEnd || (range && mf.position === range[1])); // end of the fraction part, limit, integral ...
  if (!e.shiftKey && boxEnd && k === 'ArrowRight') { // one step at a time: first finish what is still open, only then leave
    if (mf.mode === 'text') { stop(e); mf.executeCommand(['switchMode', 'math']); return; }
    if (buildUpAtCaret(mf)) { stop(e); return; }
  }
  if (!e.shiftKey && atEnd && (k === 'ArrowRight' || k === 'End')) { stop(e); tidy(mf); h.onExit && h.onExit(mf, k === 'End' ? 'lineend' : 'forward'); return; }
  if (!e.shiftKey && atStart && (k === 'ArrowLeft' || k === 'Home')) { stop(e); tidy(mf); h.onExit && h.onExit(mf, k === 'Home' ? 'linestart' : 'backward'); return; }
  if (!e.shiftKey && (k === 'ArrowRight' || k === 'ArrowLeft')) { stop(e); step(mf, k === 'ArrowRight' ? 1 : -1); return; }
  if (!e.shiftKey && collapsed && (k === 'ArrowUp' || k === 'ArrowDown')) { // no line of the equation in that direction: leave it
    stop(e);
    const before = mf.position;
    mf.executeCommand(k === 'ArrowUp' ? 'moveUp' : 'moveDown');
    const outer = atomAt(mf).parent;
    const nested = outer && outer.type !== 'root' && !(outer.type === 'array' && !outer.parent); // in a limit, fraction, integral ...
    if (mf.position === before && !nested) { tidy(mf); h.onExit && h.onExit(mf, k === 'ArrowUp' ? 'upward' : 'downward'); }
    return;
  }
  if (k === 'Backspace' && !mf.value) { stop(e); h.onRemove && h.onRemove(mf); return; }
  if (k === 'Backspace' && closeEmptyBody(mf)) { stop(e); return; }
  if (k === 'Backspace' && !e.shiftKey && afterOp(mf)) { // select the integral, sum ... with its limits; the next Backspace deletes it
    stop(e);
    const model = mf._mathfield.model, prev = atomAt(mf).leftSibling;
    mf.selection = { ranges: [[prev ? model.offsetOf(prev) : siblingsStart(mf), mf.position]] };
    return;
  }
  if (k === 'Enter') { stop(e); newLine(mf); }
}

/** Text arriving from the keyboard (including AltGr, dead keys like ^ and the emoji panel). */
function onText(e, mf) { // isTrusted: the library announces its own insertions with the same event
  if (!e.isTrusted || e.inputType !== 'insertText' || e.isComposing || !e.data) return;
  const chars = Array.from(e.data);
  if (mf.mode === 'latex' && chars.length === 1 && /[a-zA-Z]/.test(chars[0])) {
    if (typeof typed.get(mf) === 'string') typed.set(mf, typed.get(mf) + chars[0]);
    return;
  }
  stop(e);
  for (const c of chars) typeChar(mf, c);
}

function typeChar(mf, c) {
  if (c === '\n') { newLine(mf); return; }
  if (mf.mode === 'latex') {
    if (/[a-zA-Z]/.test(c)) { typed.set(mf, (typed.get(mf) || '') + c); mf.executeCommand(['typedText', c]); return; }
    // any other character ends the \name, as in OneNote: \int_0 -> ∫ then _0. Space is used up by that.
    if (finishName(mf) && c === ' ') { if (mf.mode === 'math') { buildUpAtCaret(mf); if (afterOp(mf)) openBody(mf); } return; }
  }
  if (mf.mode === 'text') { mf.executeCommand(['typedText', c === ' ' ? '\u2004' : c]); return; } // a space TeX doesn't merge with the next one
  if (c === '\\') { typed.set(mf, '\\'); mf.executeCommand(['switchMode', 'latex', '', '\\']); return; }
  if (c === '_' || c === '^') closeEmptyBody(mf);
  if (c === ' ') { // builds up x/y etc., otherwise a space, always
    const built = buildUpAtCaret(mf);
    if (afterOp(mf)) openBody(mf); else if (!built) put(mf, lit(c));
    return;
  }
  for (const [before, result] of PAIRS[c] || []) {
    const n = before.length, p = mf.position;
    if (!mf.selectionIsCollapsed || p - n < siblingsStart(mf)) continue;
    if (!before.every((b, i) => mf.getValue(p - n + i, p - n + i + 1, 'latex').trim() === b)) continue;
    put(mf, lit(c));
    mf.selection = { ranges: [[p - n, mf.position]] };
    put(mf, result);
    return;
  }
  if (BUILD_KEYS.has(c)) buildUpAtCaret(mf);
  // typed straight behind it: \int(x+1), \int_0^1-x go into its box; sin(x) needs none, the brackets do that
  if (afterOp(mf) && !"_^=<>,;)]}|/*'".includes(c) && (isBigOp(atomAt(mf)) || !'(['.includes(c))) openBody(mf);
  put(mf, lit(c));
}

/** Ends a \name being typed. Known names become their symbol or structure; anything else stays as typed. */
function finishName(mf) {
  const name = typed.get(mf);
  typed.delete(mf);
  if (typeof name !== 'string') { mf.executeCommand('complete'); expandStructCommand(mf); return true; } // picked from the list
  mf.executeCommand(['complete', 'reject']);
  if (mf.mode === 'latex') mf.executeCommand(['switchMode', 'math']);
  const word = name.slice(1);
  if (word === 'text') { mf.executeCommand(['switchMode', 'text']); return true; }
  if (ROOT_NAMES[name]) { put(mf, PENDING_ROOT[ROOT_NAMES[name]]); return true; }
  if (OFFICE_STRUCTS[word]) { insertTemplate(mf, OFFICE_STRUCTS[word]); return true; }
  const known = word && (OFFICE_SYMBOLS[word] || !ML.validateLatex(name).some((x) => x.code === 'unknown-command'));
  if (known) { mf.insert(name, { insertionMode: 'replaceSelection', selectionMode: 'placeholder', format: 'latex', mode: 'math' }); return true; }
  put(mf, lit('\\') + word);
  return false;
}

/** Pasted text goes in as it is, spaces and line breaks included. Formulas (LaTeX) stay formulas. */
function onPaste(e, mf) {
  const d = e.clipboardData;
  if (!d) return;
  const t = cleanText(d.getData('text/plain'));
  const isLatex = [...d.types].some((x) => /latex|math/.test(x)) || (/\\[a-zA-Z]+|^\s*\$.*\$\s*$/.test(t) && !/[a-zA-Z]:\\|^\\\\/.test(t));
  if (!t || isLatex || mf.mode === 'latex') return;
  stop(e);
  t.replace(/\n+$/, '').split('\n').forEach((line, i) => {
    if (i) newLine(mf);
    if (!line) return;
    if (mf.mode === 'text') for (const c of line) typeChar(mf, c);
    else put(mf, Array.from(line).map(lit).join(''));
  });
}

/** Enter: a new line in the equation; what follows the caret moves down with it, as in any text. */
function newLine(mf) {
  if (mf.mode === 'text') mf.executeCommand(['switchMode', 'math']);
  buildUpAtCaret(mf);
  const model = mf._mathfield.model;
  const box = () => { const a = model.at(mf.position); return a && a.parent; };
  const isLines = (a) => a && a.type === 'array' && /^(lines|displaylines|array)$/.test(a.environmentName || '');
  // inside a fraction, root, script ...: the new line starts after it (a matrix gets a new row instead)
  while (box() && box().type !== 'root' && box().type !== 'array') { const p = mf.position; mf.executeCommand('moveAfterParent'); if (mf.position === p) break; }
  const range = model.getSiblingsRange(mf.position);
  let tail = '';
  if ((!box() || box().type === 'root' || isLines(box())) && range && range[1] > mf.position) {
    tail = mf.getValue(mf.position, range[1], 'latex');
    mf.selection = { ranges: [[mf.position, range[1]]] };
    mf.executeCommand('deleteBackward');
  }
  if (!(box() && box().type === 'array' && mf.executeCommand('addRowAfter'))) {
    mf.setValue(`\\displaylines{${mf.getValue('latex')}\\\\ }`, { silenceNotifications: true, mode: 'math' });
    mf.position = mf.lastOffset;
  }
  if (tail) mf.insert(tail, { insertionMode: 'replaceSelection', selectionMode: 'before', format: 'latex', mode: 'math' });
}

function siblingsStart(mf) {
  const model = mf._mathfield && mf._mathfield.model;
  if (!model || typeof model.getSiblingsRange !== 'function') return 0;
  const r = model.getSiblingsRange(mf.position);
  return Array.isArray(r) ? r[0] : 0;
}
/** Rebuilds the linear input between the start of the current box (numerator, script, ...) and the caret. */
export function buildUpAtCaret(mf) {
  if (!mf.selectionIsCollapsed) return false;
  const p = mf.position;
  const s = siblingsStart(mf);
  if (s >= p) return false;
  const run = mf.getValue(s, p, 'latex');
  const r = buildUp(run);
  if (!r.changed) return false;
  mf.selection = { ranges: [[s, p]] };
  mf.insert(r.latex, { insertionMode: 'replaceSelection', selectionMode: 'after', format: 'latex', mode: 'math' });
  return true;
}

/** \cbrt, \matrix, \abs ... (Office names for structures) become the structure, ready to type into. */
function expandStructCommand(mf) {
  if (mf.mode !== 'math') return;
  const p = mf.position;
  if (p <= siblingsStart(mf)) return;
  const prev = mf.getValue(p - 1, p, 'latex');
  const m = /^\\([a-zA-Z]+)$/.exec(prev);
  if (!m || !OFFICE_STRUCTS[m[1]]) return;
  mf.selection = { ranges: [[p - 1, p]] };
  mf.insert(OFFICE_STRUCTS[m[1]], { insertionMode: 'replaceSelection', selectionMode: 'placeholder', format: 'latex', mode: 'math' });
}

/** When leaving a zone, anything still in linear form is built up (as OneNote does). */
export function tidy(mf) {
  if (mf.mode === 'latex') finishName(mf);
  if (mf.mode === 'text') mf.executeCommand(['switchMode', 'math']);
  const raw = mf.getValue('latex');
  const latex = buildUp(raw, { deep: true }).latex;
  if (latex !== raw) mf.setValue(latex, { silenceNotifications: true, mode: 'math' });
}

/** Final content of a zone: { latex, typeset } or null when it is empty (or only spaces: see zoneSpaces). */
export function fieldResult(mf) {
  tidy(mf);
  const latex = mf.getValue('latex');
  const stripped = latex.replace(/\\placeholder(\[[^\]]*\])?\{\}/g, '').replace(/\\ /g, '').trim();
  if (!stripped) return null;
  return { latex, typeset: forTypesetting(mf.getValue('latex-expanded')) };
}

/** The spaces of a zone that holds nothing else, so they can be kept as ordinary text. */
export const zoneSpaces = (mf) => ' '.repeat((mf.getValue('latex').match(/\\ /g) || []).length);

/** LaTeX for one palette entry, as shown on its button (empty boxes drawn like OneNote's dotted squares). */
export function previewMarkup(latex) {
  if (!ML) return '';
  const box = '\\textcolor{#9aa8c7}{\\square}';
  const show = latex.replace(/#\?/g, box);
  try { return ML.convertLatexToMarkup(show); } catch { return ''; }
}

export { GALLERIES };
