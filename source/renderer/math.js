// Turns LaTeX into vector outlines with MathJax (offline, bundled), so an equation is drawn
// with exactly the same paths on screen and inside the saved PDF.
// Output units are MathJax's: 1000 per em, y pointing down, origin at the top-left of the box.

const MJ_BASE = new URL('./vendor/mathjax/', import.meta.url).href;
let loading = null;

export function loadMathJax() {
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    window.MathJax = {
      loader: { paths: { mathjax: MJ_BASE.replace(/\/$/, ''), fonts: MJ_BASE + 'fonts' } },
      svg: { fontCache: 'none' },
      tex: { maxBuffer: 20 * 1024, packages: { '[-]': ['noundefined'] } }, // unknown commands are errors, not red text
      startup: {
        typeset: false,
        ready() { window.MathJax.startup.defaultReady(); window.MathJax.startup.promise.then(resolve, reject); },
      },
      options: {
        enableMenu: false,
        // no screen-reader enrichment: it needs a speech web worker we don't ship
        menuOptions: { settings: { enrich: false, speech: false, braille: false, collapsible: false, assistiveMml: false } },
      },
    };
    const sc = document.createElement('script');
    sc.src = MJ_BASE + 'tex-svg.js';
    sc.onerror = () => reject(new Error('Could not load the equation renderer'));
    document.head.append(sc);
  });
  return loading;
}

// ---------------------------------------------------------------- path helpers
const r1 = (n) => Math.round(n * 10) / 10;

/** Parses SVG path data and returns it with every command made absolute (M L C Q Z), transformed by m. */
export function transformPath(d, m) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, lcx = null, lcy = null, lqx = null, lqy = null;
  const out = [];
  const num = () => parseFloat(tokens[i++]);
  const P = (px, py) => { const X = m[0] * px + m[2] * py + m[4], Y = m[1] * px + m[3] * py + m[5]; return `${r1(X)} ${r1(Y)}`; };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i++; continue; }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') { out.push('Z'); x = sx; y = sy; lcx = lqx = null; continue; }
    if (C === 'M') {
      let nx = num(), ny = num(); if (rel) { nx += x; ny += y; }
      x = sx = nx; y = sy = ny; out.push('M' + P(x, y));
      cmd = rel ? 'l' : 'L'; lcx = lqx = null; continue;
    }
    if (C === 'L') { let nx = num(), ny = num(); if (rel) { nx += x; ny += y; } x = nx; y = ny; out.push('L' + P(x, y)); lcx = lqx = null; continue; }
    if (C === 'H') { let nx = num(); if (rel) nx += x; x = nx; out.push('L' + P(x, y)); lcx = lqx = null; continue; }
    if (C === 'V') { let ny = num(); if (rel) ny += y; y = ny; out.push('L' + P(x, y)); lcx = lqx = null; continue; }
    if (C === 'C' || C === 'S') {
      let x1, y1;
      if (C === 'C') { x1 = num(); y1 = num(); if (rel) { x1 += x; y1 += y; } }
      else { x1 = lcx == null ? x : 2 * x - lcx; y1 = lcy == null ? y : 2 * y - lcy; }
      let x2 = num(), y2 = num(), nx = num(), ny = num();
      if (rel) { x2 += x; y2 += y; nx += x; ny += y; }
      out.push('C' + P(x1, y1) + ' ' + P(x2, y2) + ' ' + P(nx, ny));
      lcx = x2; lcy = y2; lqx = null; x = nx; y = ny; continue;
    }
    if (C === 'Q' || C === 'T') {
      let x1, y1;
      if (C === 'Q') { x1 = num(); y1 = num(); if (rel) { x1 += x; y1 += y; } }
      else { x1 = lqx == null ? x : 2 * x - lqx; y1 = lqy == null ? y : 2 * y - lqy; }
      let nx = num(), ny = num(); if (rel) { nx += x; ny += y; }
      out.push('Q' + P(x1, y1) + ' ' + P(nx, ny));
      lqx = x1; lqy = y1; lcx = null; x = nx; y = ny; continue;
    }
    if (C === 'A') { // not produced by MathJax's fonts; approximate with a straight line
      num(); num(); num(); num(); num();
      let nx = num(), ny = num(); if (rel) { nx += x; ny += y; } x = nx; y = ny; out.push('L' + P(x, y)); continue;
    }
    i++; // unknown: skip
  }
  return out.join('');
}

const mulM = (a, b) => [ // a·b (apply b first)
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];
function ownMatrix(node) {
  const list = node.transform && node.transform.baseVal;
  if (!list || !list.numberOfItems) return [1, 0, 0, 1, 0, 0];
  const c = list.consolidate().matrix;
  return [c.a, c.b, c.c, c.d, c.e, c.f];
}
function explicitFill(node, inherited) {
  const f = node.getAttribute && (node.getAttribute('fill') || node.style?.fill);
  if (!f || f === 'currentColor' || f === 'inherit') return inherited;
  if (f === 'none' || f === 'transparent') return 'none';
  return f;
}
function rectPath(x, y, w, h) { return `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`; }

let textFont = null;
/** Outline of characters the equation font lacks, from the font text boxes use. */
async function textFontPath(str, size, m) {
  if (!textFont) {
    const buf = await (await fetch(new URL('./vendor/fonts/DejaVuSans.ttf', import.meta.url))).arrayBuffer();
    textFont = window.fontkit.create(new Uint8Array(buf));
  }
  const run = textFont.layout(str);
  const k = size / textFont.unitsPerEm;
  let x = 0, out = '';
  run.glyphs.forEach((g, i) => {
    out += transformPath(g.path.toSVG(), mulM(m, [k, 0, 0, -k, x, 0]));
    x += run.positions[i].xAdvance * k;
  });
  return out;
}

/**
 * LaTeX -> { w, h, depth, paths: [{ d, fill? }] } in units of 1/1000 em.
 * Throws with MathJax's message when the LaTeX can't be typeset.
 */
export async function latexToOutline(latex) {
  await loadMathJax();
  const MJ = window.MathJax;
  const node = await MJ.tex2svgPromise(latex, { display: true });
  const errNode = node.querySelector('[data-mjx-error]');
  if (errNode) throw new Error(errNode.getAttribute('data-mjx-error') || 'Could not typeset this equation');
  const svg = node.querySelector('svg');
  const vb = (svg.getAttribute('viewBox') || '0 0 0 0').split(/[\s,]+/).map(Number);
  const root = [1, 0, 0, 1, -vb[0], -vb[1]];
  const paths = [];
  const walk = async (parent, m, fill) => {
    for (const n of parent.children) {
      const tag = n.tagName.toLowerCase();
      const f = explicitFill(n, fill);
      if (tag === 'defs' || tag === 'title' || tag === 'desc') continue;
      const M = mulM(m, ownMatrix(n));
      if (tag === 'g' || tag === 'a') { await walk(n, M, f); continue; }
      if (tag === 'svg') { // nested viewport: only its x/y offset matters here
        const x = parseFloat(n.getAttribute('x') || 0), y = parseFloat(n.getAttribute('y') || 0);
        await walk(n, mulM(M, [1, 0, 0, 1, x, y]), f);
        continue;
      }
      if (f === 'none') continue;
      let d = null;
      if (tag === 'path') d = transformPath(n.getAttribute('d') || '', M);
      else if (tag === 'rect') {
        const x = +n.getAttribute('x') || 0, y = +n.getAttribute('y') || 0, w = +n.getAttribute('width') || 0, h = +n.getAttribute('height') || 0;
        if (w > 0 && h > 0) d = transformPath(rectPath(x, y, w, h), M);
      } else if (tag === 'line') { // stroked line (e.g. \cancel): turn into a thin filled quad
        const x1 = +n.getAttribute('x1') || 0, y1 = +n.getAttribute('y1') || 0, x2 = +n.getAttribute('x2') || 0, y2 = +n.getAttribute('y2') || 0;
        const sw = parseFloat(n.getAttribute('stroke-width') || 60) / 2, len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const nx = (-(y2 - y1) / len) * sw, ny = ((x2 - x1) / len) * sw;
        d = transformPath(`M${x1 + nx} ${y1 + ny}L${x2 + nx} ${y2 + ny}L${x2 - nx} ${y2 - ny}L${x1 - nx} ${y1 - ny}Z`, M);
      } else if (tag === 'text') { // not in the equation font: take the glyphs from the text font instead
        d = await textFontPath(n.textContent, parseFloat(n.getAttribute('font-size')) || 884, M);
      } else if (tag === 'use') throw new Error('Could not draw this equation');
      if (d) paths.push(f ? { d, fill: f } : { d });
    }
  };
  await walk(svg, root, null);
  const valign = parseFloat(svg.style.verticalAlign || '0'); // in ex, negative = depth below baseline
  const exToUnits = vb[3] / (parseFloat(svg.getAttribute('height')) || 1);
  return { w: r1(vb[2]), h: r1(vb[3]), depth: r1(-valign * exToUnits), paths };
}
