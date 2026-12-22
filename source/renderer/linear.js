// OneNote-style "build-up" of linear math input (after UnicodeMath, Unicode Technical Note #28).
//
// While typing, the editing box keeps the linear characters as they are:
//   /  stays a slash         ^  is kept as \char"5E      _  is kept as \_       *  stays *
// When Space (or an operator) is typed, the text before the caret is rebuilt:
//   x/y       -> \frac{x}{y}          (a+b)/(c+d) -> \frac{a+b}{c+d}   (outer brackets removed)
//   x^2       -> x^{2}                 x^(n+1)     -> x^{n+1}           e^-x  -> e^{-x}
//   x_ij      -> x_{ij}                x_i^2       -> x_{i}^{2}
//   a*b       -> a\ast b               /=  -> \ne    /<  -> \nless   /\in -> \notin  ...
//   sin, cos, lim, log ... typed as letters -> \sin, \cos, \lim, \log ...
//   \sqrt(x+1) -> \sqrt{x+1}         (√ ∛ ∜ take the operand after them, as in UnicodeMath)
//   e^-x^2   -> e^{-x^{2}}             (a second ^ nests; x_i^2 puts both scripts on x)
// Precedence follows UnicodeMath: scripts bind tighter than "/", which binds tighter than + - = etc.;
// a leading minus or plus belongs to the script or denominator it starts.

export const PENDING_SUP = '\\char"5E ';
export const BODY = '\\class{eqbody}{'; // the box behind an integral, sum, product or limit
const FN_BOX = '\\class{eqfn}{';
export const PENDING_SUB = '\\_';
export const PENDING_ROOT = { 2: '\\surd', 3: '∛', 4: '∜' }; // a root sign waiting for its operand

// commands -> number of required {arguments} (optional [..] is read when present)
const ARGS = {
  frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2, sqrt: 1, root: 0,
  overset: 2, underset: 2, stackrel: 2, xrightarrow: 1, xleftarrow: 1, xleftrightarrow: 1, xRightarrow: 1, xLeftarrow: 1,
  mathrm: 1, mathbf: 1, mathit: 1, mathbb: 1, mathcal: 1, mathfrak: 1, mathsf: 1, mathtt: 1, mathscr: 1, boldsymbol: 1, bm: 1,
  operatorname: 1, text: 1, textrm: 1, textit: 1, textbf: 1, mbox: 1, mathop: 1, mathord: 1, mathbin: 1, mathrel: 1,
  hat: 1, widehat: 1, check: 1, tilde: 1, widetilde: 1, acute: 1, grave: 1, dot: 1, ddot: 1, dddot: 1, breve: 1, bar: 1, vec: 1,
  mathring: 1, overline: 1, underline: 1, overrightarrow: 1, overleftarrow: 1, overleftrightarrow: 1, underrightarrow: 1,
  underleftarrow: 1, overbrace: 1, underbrace: 1, overparen: 1, underparen: 1, boxed: 1, cancel: 1, bcancel: 1, xcancel: 1,
  phantom: 1, hphantom: 1, vphantom: 1, placeholder: 1, color: 1, textcolor: 2, colorbox: 2, displaystyle: 0, char: 0,
  enclose: 2, class: 2, cssId: 2, unicode: 1, mathchoice: 4, bbox: 1,
};
const TEXTLIKE = new Set(['text', 'textrm', 'textit', 'textbf', 'mbox', 'operatorname', 'color', 'textcolor', 'colorbox', 'class', 'cssId', 'enclose', 'unicode', 'bbox']);

export const BIGOPS = new Set(['int', 'iint', 'iiint', 'iiiint', 'oint', 'oiint', 'oiiint', 'intop', 'smallint', 'sum', 'prod', 'coprod',
  'bigcup', 'bigcap', 'bigvee', 'bigwedge', 'bigoplus', 'bigotimes', 'bigodot', 'biguplus', 'bigsqcup',
  'lim', 'limsup', 'liminf', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'Pr', 'argmax', 'argmin']);

const RELS = new Set(['eq', 'ne', 'neq', 'le', 'leq', 'ge', 'geq', 'leqq', 'geqq', 'll', 'gg', 'lll', 'ggg', 'approx', 'approxeq', 'sim',
  'simeq', 'cong', 'equiv', 'propto', 'prec', 'succ', 'preceq', 'succeq', 'subset', 'supset', 'subseteq', 'supseteq', 'subsetneq',
  'supsetneq', 'sqsubset', 'sqsupset', 'sqsubseteq', 'sqsupseteq', 'in', 'ni', 'notin', 'perp', 'parallel', 'mid', 'nmid', 'vdash',
  'dashv', 'models', 'doteq', 'triangleq', 'asymp', 'bowtie', 'smile', 'frown', 'to', 'gets', 'leftarrow', 'rightarrow',
  'leftrightarrow', 'Leftarrow', 'Rightarrow', 'Leftrightarrow', 'longleftarrow', 'longrightarrow', 'longleftrightarrow',
  'Longleftarrow', 'Longrightarrow', 'Longleftrightarrow', 'iff', 'implies', 'impliedby', 'mapsto', 'longmapsto', 'uparrow',
  'downarrow', 'updownarrow', 'Uparrow', 'Downarrow', 'Updownarrow', 'nearrow', 'searrow', 'swarrow', 'nwarrow',
  'hookleftarrow', 'hookrightarrow', 'rightleftharpoons', 'leftrightharpoons', 'rightharpoonup', 'rightharpoondown',
  'leftharpoonup', 'leftharpoondown', 'leadsto', 'nless', 'ngtr', 'nleq', 'ngeq', 'nsim', 'ncong', 'nsubseteq', 'nsupseteq',
  'nparallel', 'nleftarrow', 'nrightarrow', 'nleftrightarrow', 'nLeftarrow', 'nRightarrow', 'nLeftrightarrow', 'coloneqq',
  'eqqcolon', 'lt', 'gt', 'exists', 'nexists']);
const BINS = new Set(['pm', 'mp', 'times', 'div', 'cdot', 'ast', 'star', 'circ', 'bullet', 'oplus', 'ominus', 'otimes', 'oslash',
  'odot', 'cup', 'cap', 'sqcup', 'sqcap', 'vee', 'wedge', 'land', 'lor', 'setminus', 'smallsetminus', 'uplus', 'amalg', 'dagger',
  'ddagger', 'wr', 'diamond', 'bigtriangleup', 'bigtriangledown', 'triangleleft', 'triangleright', 'ltimes', 'rtimes', 'neg',
  'lnot', 'forall', 'therefore', 'because', 'colon']);
const SPACES = new Set(['quad', 'qquad', 'enspace', 'thinspace', 'medspace', 'thickspace', 'space', 'nobreakspace']);

// Recognised function names (typed as plain letters, turned upright on build-up).
export const FUNCTIONS = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
  'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch', 'arsinh', 'arcosh', 'artanh', 'log', 'ln', 'lg', 'exp', 'lim', 'liminf', 'limsup',
  'max', 'min', 'sup', 'inf', 'det', 'dim', 'ker', 'deg', 'arg', 'gcd', 'hom', 'Pr', 'mod', 'lcm', 'sgn', 'tr', 'rank', 'span',
  'argmax', 'argmin', 'Re', 'Im'];
const STD_FUNCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth',
  'log', 'ln', 'lg', 'exp', 'lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'det', 'dim', 'ker', 'deg', 'arg', 'gcd', 'hom', 'Pr']);
const FN_SET = new Set(FUNCTIONS);
const fnLatex = (n) => (STD_FUNCTIONS.has(n) ? '\\' + n : `\\operatorname{${n}}`);

// "/" in front of these gives the negated relation (UnicodeMath).
const NEGATE = {
  '=': '\\ne', '<': '\\nless', '>': '\\ngtr', '\\le': '\\nleq', '\\leq': '\\nleq', '\\ge': '\\ngeq', '\\geq': '\\ngeq',
  '\\in': '\\notin', '\\ni': '\\not\\ni', '\\sim': '\\nsim', '\\cong': '\\ncong', '\\approx': '\\not\\approx', '\\equiv': '\\not\\equiv',
  '\\subset': '\\not\\subset', '\\supset': '\\not\\supset', '\\subseteq': '\\nsubseteq', '\\supseteq': '\\nsupseteq',
  '\\mid': '\\nmid', '\\parallel': '\\nparallel', '\\exists': '\\nexists', '\\leftarrow': '\\nleftarrow', '\\rightarrow': '\\nrightarrow',
  '\\to': '\\nrightarrow', '\\leftrightarrow': '\\nleftrightarrow', '\\Leftarrow': '\\nLeftarrow', '\\Rightarrow': '\\nRightarrow',
  '\\Leftrightarrow': '\\nLeftrightarrow', '\\prec': '\\nprec', '\\succ': '\\nsucc', '\\simeq': '\\not\\simeq', '\\propto': '\\not\\propto',
};

// ---------------------------------------------------------------- scanning helpers
function readBalanced(s, i, open, close) { // s[i] === open; returns index after the matching close
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return j + 1; }
  }
  return s.length;
}
function skipSpaces(s, i) { while (s[i] === ' ') i++; return i; }
function readArg(s, i) { // one TeX argument: {..}, \command, or a single character
  i = skipSpaces(s, i);
  if (s[i] === '{') { const e = readBalanced(s, i, '{', '}'); return { raw: s.slice(i, e), inner: s.slice(i + 1, e - 1), end: e, braced: true }; }
  if (s[i] === '\\') {
    const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
    const e = i + (m ? m[0].length : 1);
    return { raw: s.slice(i, e), inner: s.slice(i, e), end: e };
  }
  const ch = String.fromCodePoint(s.codePointAt(i) ?? 32);
  return { raw: ch, inner: ch, end: i + ch.length };
}
function readDelim(s, i) { // after \left / \right
  i = skipSpaces(s, i);
  if (s[i] === '\\') {
    const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
    return { d: m[0], end: i + m[0].length };
  }
  const ch = String.fromCodePoint(s.codePointAt(i) ?? 46);
  return { d: ch, end: i + ch.length };
}
function findRight(s, i, leftWord, rightWord) { // i is after the opening delimiter; returns start index of the matching \right
  let depth = 1;
  const re = new RegExp(`\\\\(${leftWord}|${rightWord})(?![a-zA-Z])`, 'g');
  re.lastIndex = i;
  for (let m; (m = re.exec(s));) {
    if (s[m.index - 1] === '\\') continue;
    if (m[1] === leftWord) depth++; else if (--depth === 0) return m.index;
  }
  return -1;
}

const isOperand = (t) => t && (t.t === 'ord' || t.t === 'big');

/**
 * The argument of ^ _ or a root sign: an optional leading sign, then either one bracket group
 * (brackets dropped) or a run of operands. A following ^ nests into a ^ argument (e^-x^2 = e^(-x^2)),
 * _ into _ ; a root takes scripts of both kinds.
 */
function collectArg(toks, j, kind) {
  const arg = [];
  if (kind !== 'rad' && toks[j] && toks[j].t === 'op' && toks[j].sign) { arg.push(toks[j]); j++; }
  if (isOperand(toks[j]) && toks[j].parenInner != null && !arg.length) { arg.push({ ...toks[j], latex: toks[j].parenInner }); return { arg, j: j + 1 }; }
  while (j < toks.length) {
    const t = toks[j];
    if (isOperand(t)) { arg.push(t); j++; continue; }
    if (!arg.some(isOperand)) break;
    const sup = t.t === 'sup' || (t.t === 'script' && t.kind === '^');
    const sub = t.t === 'sub' || (t.t === 'script' && t.kind === '_');
    const nests = kind === 'rad' ? sup || sub : kind === 'sup' ? sup : sub;
    if (!nests) break;
    arg.push(t); j++;
    if ((t.t === 'sup' || t.t === 'sub') && toks[j] && toks[j].t === 'op' && toks[j].sign) { arg.push(toks[j]); j++; }
  }
  return { arg, j };
}

// ---------------------------------------------------------------- tokenizer
// Token kinds: ord (operand piece), big (large operator), op (operator; .rel/.sign), script (already built ^/_),
// sup / sub (pending ^ / _), frac (pending /), ast (pending *), space, open / close (plain brackets).
function tokenize(s, deep) {
  const toks = [];
  const sub = (inner) => (deep ? buildUp(inner, { deep: true }).latex : inner);
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\n' || c === '\t') { i++; continue; }
    if (c === '\\') {
      if (s.startsWith('\\char"5E', i)) { i += 8; if (s[i] === ' ') i++; toks.push({ t: 'sup' }); continue; }
      if (s.startsWith('\\_', i)) { i += 2; toks.push({ t: 'sub' }); continue; }
      const m = /^\\([a-zA-Z]+)\*?/.exec(s.slice(i));
      if (!m) { // control symbol
        const sym = s.slice(i, i + 2); i += 2;
        if (sym === '\\\\') toks.push({ t: 'op', latex: sym, sep: true });
        else if (/^\\[,;:! >]$/.test(sym)) toks.push({ t: 'space', latex: sym });
        else if (sym === '\\{') toks.push({ t: 'open', latex: '\\lbrace' });
        else if (sym === '\\}') toks.push({ t: 'close', latex: '\\rbrace' });
        else toks.push({ t: 'ord', latex: sym });
        continue;
      }
      const name = m[1];
      let j = i + m[0].length;
      if (name === 'left' || name === 'mleft') {
        const L = readDelim(s, j);
        const rightWord = name === 'left' ? 'right' : 'mright';
        const r = findRight(s, L.end, name, rightWord);
        if (r < 0) { toks.push({ t: 'ord', latex: s.slice(i) }); break; }
        const inner = s.slice(L.end, r);
        const R = readDelim(s, r + rightWord.length + 1);
        const innerB = sub(inner);
        const latex = join([`\\${name}${L.d}`, innerB, `\\${rightWord}${R.d}`]); // join keeps \langle x from becoming \langlex
        toks.push({ t: 'ord', latex, parenInner: L.d === '(' && R.d === ')' ? inner : null });
        i = R.end;
        continue;
      }
      if (name === 'begin') {
        const env = readArg(s, j);
        const re = new RegExp(`\\\\(begin|end)\\{${env.inner.replace(/[*]/g, '\\*')}\\}`, 'g');
        re.lastIndex = env.end;
        let depth = 1, endAt = s.length, bodyEnd = s.length;
        for (let mm; (mm = re.exec(s));) { if (mm[1] === 'begin') depth++; else if (--depth === 0) { bodyEnd = mm.index; endAt = mm.index + mm[0].length; break; } }
        let pre = env.raw, k = env.end;
        while (s[k] === '{' || s[k] === '[') { const e = s[k] === '{' ? readBalanced(s, k, '{', '}') : readBalanced(s, k, '[', ']'); pre += s.slice(k, e); k = e; } // e.g. {array}{cc}
        toks.push({ t: 'ord', latex: `\\begin${pre}${sub(s.slice(k, bodyEnd))}\\end${env.raw}` });
        i = endAt;
        continue;
      }
      if (name === 'lbrace' || name === 'lbrack') { toks.push({ t: 'open', latex: m[0] }); i = j; continue; }
      if (name === 'rbrace' || name === 'rbrack') { toks.push({ t: 'close', latex: m[0] }); i = j; continue; }
      if (name === 'surd') { toks.push({ t: 'rad', n: 2 }); i = j; continue; }
      if (name === 'char') { const mm = /^\\char\s*("?[0-9A-Fa-f]+|'[0-7]+|`.)\s?/.exec(s.slice(i)); const e = i + (mm ? mm[0].length : 5); toks.push({ t: 'ord', latex: s.slice(i, e) }); i = e; continue; }
      if (s.startsWith(BODY, i) || s.startsWith(FN_BOX, i)) { // what an integral, function ... applies to; a custom function name
        const head = s.startsWith(BODY, i) ? BODY : FN_BOX;
        const e = readBalanced(s, i + head.length - 1, '{', '}');
        const inner = s.slice(i + head.length, e - 1);
        toks.push({ t: 'ord', latex: `${head}${head === BODY ? sub(inner) : inner}}` });
        i = e;
        continue;
      }
      let latex = m[0];
      const n = ARGS[name];
      if (n !== undefined) {
        j = skipSpaces(s, j);
        if (s[j] === '[' && n > 0) { const e = readBalanced(s, j, '[', ']'); latex += '[' + sub(s.slice(j + 1, e - 1)) + ']'; j = e; }
        for (let a = 0; a < n; a++) {
          const arg = readArg(s, j);
          latex += TEXTLIKE.has(name) || !arg.braced ? arg.raw : '{' + sub(arg.inner) + '}';
          j = arg.end;
        }
        toks.push({ t: 'ord', latex });
        i = j;
        continue;
      }
      i = j;
      if (BIGOPS.has(name)) toks.push({ t: 'big', latex });
      else if (RELS.has(name)) toks.push({ t: 'op', latex, rel: true });
      else if (BINS.has(name)) toks.push({ t: 'op', latex, sign: name === 'pm' || name === 'mp' });
      else if (SPACES.has(name)) toks.push({ t: 'space', latex });
      else toks.push({ t: 'ord', latex, cmd: true });
      continue;
    }
    if (c === '{') { const e = readBalanced(s, i, '{', '}'); toks.push({ t: 'ord', latex: '{' + sub(s.slice(i + 1, e - 1)) + '}' }); i = e; continue; }
    if (c === '^' || c === '_') {
      const arg = readArg(s, i + 1);
      toks.push({ t: 'script', kind: c, latex: c + (arg.braced ? '{' + sub(arg.inner) + '}' : arg.raw) });
      i = arg.end;
      continue;
    }
    if (c === '/') { toks.push({ t: 'frac' }); i++; continue; }
    if (c === '*') { toks.push({ t: 'ast' }); i++; continue; }
    if (c === '(' || c === '[') { toks.push({ t: 'open', latex: c }); i++; continue; }
    if (c === ')' || c === ']') { toks.push({ t: 'close', latex: c }); i++; continue; }
    if (c === '&') { toks.push({ t: 'op', latex: c, sep: true }); i++; continue; }
    if ('+-=<>,;:'.includes(c)) { toks.push({ t: 'op', latex: c, rel: '=<>'.includes(c), sign: c === '+' || c === '-' }); i++; continue; }
    if (/[0-9.]/.test(c)) { let e = i; while (e < s.length && /[0-9.]/.test(s[e])) e++; toks.push({ t: 'ord', latex: s.slice(i, e) }); i = e; continue; }
    const ch = String.fromCodePoint(s.codePointAt(i));
    if (ch === '√' || ch === '∛' || ch === '∜') { toks.push({ t: 'rad', n: ch === '√' ? 2 : ch === '∛' ? 3 : 4 }); i += ch.length; continue; }
    toks.push({ t: 'ord', latex: ch, letter: /^[a-zA-Z]$/.test(ch) });
    i += ch.length;
  }
  return toks;
}

// Plain ( ... ) pairs become one operand that remembers its inside (so "/" and scripts can drop the brackets).
function groupBrackets(toks) {
  const out = [];
  const stack = [];
  for (const t of toks) {
    if (t.t === 'open') { stack.push(out.length); out.push(t); continue; }
    if (t.t === 'close' && stack.length) {
      const at = stack.pop();
      const open = out[at];
      const inner = out.splice(at + 1);
      out.pop(); // the open token
      const innerLatex = joinTokens(inner);
      const pair = open.latex === '(' && t.latex === ')';
      out.push({ t: 'ord', latex: fence(open.latex, innerLatex, t.latex), parenInner: pair ? innerLatex : null, innerToks: inner, open: open.latex, close: t.latex });
      continue;
    }
    out.push(t.t === 'open' || t.t === 'close' ? { t: 'op', latex: t.latex } : t);
  }
  return out;
}

function tokLatex(t) {
  if (t.t === 'rad') return PENDING_ROOT[t.n];
  if (t.t === 'sup') return PENDING_SUP;
  if (t.t === 'sub') return PENDING_SUB;
  if (t.t === 'frac') return '/';
  if (t.t === 'ast') return '*';
  return t.latex;
}
function join(parts) {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    if (/\\[a-zA-Z]+$/.test(out) && /^[a-zA-Z0-9]/.test(p)) out += ' ';
    out += p;
  }
  return out;
}
function joinTokens(toks) { return join(toks.map(tokLatex)); }

// Letters typed one by one that spell a function name become that function.
function recogniseFunctions(toks) {
  const out = [];
  let changed = false;
  for (let i = 0; i < toks.length;) {
    if (toks[i].t === 'ord' && toks[i].letter) {
      let j = i;
      while (j < toks.length && toks[j].t === 'ord' && toks[j].letter) j++;
      const word = toks.slice(i, j).map((t) => t.latex).join('');
      if (j - i > 1 && FN_SET.has(word)) {
        out.push({ t: BIGOPS.has(word) ? 'big' : 'ord', latex: fnLatex(word), fn: true });
        changed = true;
      } else out.push(...toks.slice(i, j));
      i = j;
      continue;
    }
    out.push(toks[i]);
    i++;
  }
  return { toks: out, changed };
}

/**
 * Rebuilds linear input. Returns { latex, changed }.
 * options.deep: also rebuild inside every group (used when an equation is finished).
 */
export function buildUp(src, options = {}) {
  const deep = !!options.deep;
  let toks = tokenize(src, deep);
  let changed = false;

  // "/" followed by a relation -> negated relation
  for (let i = 0; i < toks.length - 1; i++) {
    if (toks[i].t === 'frac' && (toks[i + 1].t === 'op' || toks[i + 1].t === 'big') && NEGATE[toks[i + 1].latex]) {
      toks.splice(i, 2, { t: 'op', latex: NEGATE[toks[i + 1].latex], rel: true });
      changed = true;
    }
  }
  const fr = recogniseFunctions(toks);
  toks = fr.toks; changed = changed || fr.changed;
  toks = groupBrackets(toks);
  if (deep) {
    // also tidy up the inside of plain brackets
    toks = toks.map((t) => (t.innerToks ? { ...t, latex: rebracket(t, deep), parenInner: t.parenInner != null ? buildUp(t.parenInner, { deep }).latex : null } : t));
  }

  // ---- pass 1: scripts (bind to the operand just before them)
  const els = []; // { k: 'operand' | 'op' | 'frac' | 'pending' | 'space', latex, parenInner, sup, sub }
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t === 'ord' || t.t === 'big') { els.push({ k: 'operand', latex: t.latex, parenInner: t.parenInner ?? null, big: t.t === 'big' }); continue; }
    if (t.t === 'script') {
      const last = els[els.length - 1];
      if (last && last.k === 'operand') {
        if ((t.kind === '^' && last.sup) || (t.kind === '_' && last.sub)) { last.latex = `{${last.latex}}`; last.sup = last.sub = false; }
        last.latex += t.latex; last.parenInner = null;
        if (t.kind === '^') last.sup = true; else last.sub = true;
      } else els.push({ k: 'operand', latex: '{}' + t.latex, sup: t.kind === '^', sub: t.kind === '_' });
      continue;
    }
    if (t.t === 'rad') {
      const { arg, j } = collectArg(toks, i + 1, 'rad');
      if (!arg.some((a) => isOperand(a))) { els.push({ k: 'pending', latex: tokLatex(t) }); continue; }
      const index = t.n === 2 ? '' : `[${t.n}]`;
      els.push({ k: 'operand', latex: `\\sqrt${index}{${buildUp(joinTokens(arg), { deep: true }).latex}}` });
      changed = true;
      i = j - 1;
      continue;
    }
    if (t.t === 'sup' || t.t === 'sub') {
      const base = els[els.length - 1];
      const { arg, j } = collectArg(toks, i + 1, t.t);
      const hasOperand = arg.some((a) => isOperand(a));
      if (!base || base.k !== 'operand' || !hasOperand) { els.push({ k: 'pending', latex: tokLatex(t) }); continue; }
      const kind = t.t === 'sup' ? '^' : '_';
      if ((kind === '^' && base.sup) || (kind === '_' && base.sub)) { base.latex = `{${base.latex}}`; base.sup = base.sub = false; }
      base.latex += `${kind}{${buildUp(joinTokens(arg), { deep: true }).latex}}`;
      base.parenInner = null;
      if (kind === '^') base.sup = true; else base.sub = true;
      changed = true;
      i = j - 1;
      continue;
    }
    if (t.t === 'frac') { els.push({ k: 'frac' }); continue; }
    if (t.t === 'ast') { els.push({ k: 'op', latex: '\\ast' }); changed = true; continue; }
    if (t.t === 'space') { els.push({ k: 'space', latex: t.latex }); continue; }
    els.push({ k: 'op', latex: t.latex, sign: !!t.sign });
  }

  // ---- pass 2: fractions (left to right, so a/b/c = (a/b)/c)
  const out = [];
  const operandLatex = (run) => {
    if (run.length === 1 && run[0].parenInner != null) return buildUp(run[0].parenInner, { deep: true }).latex;
    return join(run.map((e) => e.latex));
  };
  for (let i = 0; i < els.length; i++) {
    const e = els[i];
    if (e.k !== 'frac') { out.push(e); continue; }
    let s = out.length;
    while (s > 0 && out[s - 1].k === 'operand') s--;
    const num = out.slice(s);
    let j = i + 1;
    const den = [];
    if (els[j] && els[j].k === 'op' && els[j].sign) { den.push(els[j]); j++; }
    if (els[j] && els[j].k === 'operand' && els[j].parenInner != null && !den.length) { den.push(els[j]); j++; }
    else while (els[j] && els[j].k === 'operand') { den.push(els[j]); j++; }
    if (!num.length || !den.some((d) => d.k === 'operand')) { out.push({ k: 'pending', latex: '/' }); continue; }
    out.length = s;
    out.push({ k: 'operand', latex: `\\frac{${operandLatex(num)}}{${operandLatex(den)}}` });
    changed = true;
    i = j - 1;
  }

  return { latex: join(out.map((e) => e.latex)), changed };
}

function rebracket(t, deep) { return fence(t.open, buildUp(joinTokens(t.innerToks), { deep }).latex, t.close); }

/** Typed brackets stay as typed; around something tall (fraction, sum, matrix ...) they grow with it. */
function fence(open, inner, close) {
  const tall = /\\(d?frac|binom|sqrt|begin|int|iint|iiint|oint|sum|prod|left|displaylines)(?![a-zA-Z])/.test(inner);
  return tall ? join([`\\left${open}`, inner, `\\right${close}`]) : join([open, inner, close]);
}

const uni = (c) => `\\unicode{x${c.codePointAt(0).toString(16).toUpperCase()}}`;
// Characters MathLive writes as commands that MathJax doesn't know.
const TEXT_CHARS = { textbackslash: '\\', textasciicircum: '^', textasciitilde: '~', textbraceleft: '{', textbraceright: '}', textdollar: '$',
  textquotedblleft: '“', textquotedblright: '”', textquoteleft: '‘', textquoteright: '’', textbar: '|', textless: '<', textgreater: '>',
  textunderscore: '_', textbullet: '•', textdegree: '°', texteuro: '€', euro: '€', ldots: '…', S: '§', P: '¶', pounds: '£', copyright: '©' };

const MATH_CHARS = { doubleprime: '\\prime\\prime ' };
for (const [n, c] of Object.entries({ euro: '€', degree: '°', pounds: '£', textbullet: '•', Coppa: 'Ϙ', coppa: 'ϙ', Sampi: 'Ϡ', sampi: 'ϡ', Yup: '⅄',
  backdoubleprime: '‶', lightning: '↯', differencedelta: '∆', parallelogram: '▱', boxbar: '◫' })) MATH_CHARS[n] = uni(c);
for (const [n, c] of Object.entries({ coloneqq: '≔', coloneq: '≔', mapsfrom: '↤', nvrightarrow: '⇸', leftarrowtriangle: '⇽', rightarrowtriangle: '⇾',
  leftrightarrowtriangle: '⇿', Colon: '∷', measeq: '≝', eqdef: '≞', questeq: '≟', nsubset: '⊄', nsupset: '⊅', originalof: '⊶', imageof: '⊷' })) MATH_CHARS[n] = `\\mathrel{${uni(c)}}`;

for (const n of 'ch arctg arcsec arccsc arsinh arcosh artanh arcsech arccsch cosec cotg ctg cth sh tg th lb arcctg'.split(' ')) MATH_CHARS[n] = `\\operatorname{${n}}`;

/** The inside of \text{...} for MathJax, which shows commands in there literally: special characters step outside. */
function plainText(cmd, inner) {
  const special = (c) => `}${uni(c)}${cmd}{`;
  return inner
    .replace(/\\([a-zA-Z]+)(\{\}| ?)|\\(.)|([$%#&~^_\\{}])/g, (all, name, _sp, sym, raw) => {
      if (name) return TEXT_CHARS[name] ? special(TEXT_CHARS[name]) : all;
      if (sym) return sym === ' ' ? '\u00a0' : special(sym);
      return raw === '{' || raw === '}' ? '' : special(raw === '~' ? '\u00a0' : raw);
    })
    .replace(/[ \u2004]/g, '\u00a0'); // every typed space counts
}
function mapCommand(s, re, fn) { // fn(command, inner) for each \command{...}, braces balanced
  let out = '';
  for (let i = 0; i < s.length;) {
    const m = s[i] === '\\' ? re.exec(s.slice(i)) : null;
    if (!m) { if (s[i] === '\\' && i + 1 < s.length) { out += s.slice(i, i + 2); i += 2; } else out += s[i++]; continue; }
    const at = i + m[0].length - 1, e = readBalanced(s, at, '{', '}');
    out += fn(m[1], s.slice(at + 1, e - 1), s.slice(e));
    i = e;
  }
  return out;
}

// The boxes are only for editing. Drawn without braces, so that spacing is TeX's own (sin(x) without a gap),
// unless a script belongs to the box as a whole.
const unwrapBody = (s) => mapCommand(s, /^(\\class\{eq(?:body|fn)\})\{/, (c, inner, rest) => {
  const t = unwrapBody(inner);
  if (c.includes('eqfn')) return `\\operatorname{${t}}`;
  return /^\s*[_^]/.test(rest) ? `{${t}}` : ` ${t} `;
});

/** Last clean-up before MathJax draws the equation. */
export function forTypesetting(latex) {
  let s = unwrapBody(latex);
  s = mapCommand(s, /^(\\(?:text|textrm|mbox|textbf|textit))\s*\{/, (cmd, inner) => `{${cmd}{${plainText(cmd, inner)}}}`);
  // several lines: left-aligned like text, each in full size
  s = mapCommand(s, /^(\\displaylines)\s*\{/, (_c, inner) => `\\begin{array}{l}${splitRows(inner).map((r) => `\\displaystyle{${r}}`).join('\\\\')}\\end{array}`);
  return s
    .replace(/\\char"([0-9A-F]+) ?/g, (_a, h) => uni(String.fromCodePoint(parseInt(h, 16))))
    .replace(/\\([a-zA-Z]+)/g, (all, n) => (Object.hasOwn(MATH_CHARS, n) ? MATH_CHARS[n] : all))
    .replace(/\\placeholder(\[[^\]]*\])?\{\}/g, '{}')
    .replace(/\\placeholder(\[[^\]]*\])?\{/g, '{')
    .replace(/\\middle\{(\\?[^{}]+)\}/g, '\\middle$1') // MathLive writes \middle{|}; MathJax wants \middle|
    .replace(/\\mleft/g, '\\left')
    .replace(/\\mright/g, '\\right');
}
function splitRows(s) { // at \\ outside braces and environments
  const rows = ['']; let depth = 0;
  for (let i = 0; i < s.length;) {
    const m = /^\\(begin|end)\{/.exec(s.slice(i));
    if (m) depth += m[1] === 'begin' ? 1 : -1;
    if (s.startsWith('\\\\', i)) { if (depth === 0) rows.push(''); else rows[rows.length - 1] += '\\\\'; i += 2; continue; }
    if (s[i] === '\\') { rows[rows.length - 1] += s.slice(i, i + 2); i += 2; continue; }
    if (s[i] === '{') depth++; else if (s[i] === '}') depth--;
    rows[rows.length - 1] += s[i++];
  }
  return rows;
}
