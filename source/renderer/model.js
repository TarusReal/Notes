// Object model shared by the on-screen editor and the PDF exporter.
// All geometry is in "page units" = PDF points at 100% zoom, origin top-left, y down.
// Because the screen and the saved PDF both draw from the primitives below,
// what you see is what gets written into the file.

export const FONT_FAMILIES = {
  sans: {
    css: 'PN Sans',
    files: { r: 'DejaVuSans.ttf', b: 'DejaVuSans-Bold.ttf', i: 'DejaVuSans-Oblique.ttf', bi: 'DejaVuSans-BoldOblique.ttf' },
  },
  serif: {
    css: 'PN Serif',
    files: { r: 'DejaVuSerif.ttf', b: 'DejaVuSerif-Bold.ttf', i: 'DejaVuSerif-Italic.ttf', bi: 'DejaVuSerif-BoldItalic.ttf' },
  },
  mono: {
    css: 'PN Mono',
    files: { r: 'DejaVuSansMono.ttf', b: 'DejaVuSansMono-Bold.ttf', i: 'DejaVuSansMono-Oblique.ttf', bi: 'DejaVuSansMono-BoldOblique.ttf' },
  },
};

export const LINE_HEIGHT = 1.25;     // multiple of font size
export const ASCENT = 0.928;         // DejaVu hhea ascender / em
export const DESCENT = 0.236;        // DejaVu hhea descender / em

export const SHAPES = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  rtriangle: 'Right triangle',
  diamond: 'Diamond',
  pentagon: 'Pentagon',
  hexagon: 'Hexagon',
};

export function variantKey(o) {
  return o.bold && o.italic ? 'bi' : o.bold ? 'b' : o.italic ? 'i' : 'r';
}
export function fontFile(o) {
  return (FONT_FAMILIES[o.family] || FONT_FAMILIES.sans).files[variantKey(o)];
}
export function cssFontShorthand(o, size) {
  const fam = FONT_FAMILIES[o.family] || FONT_FAMILIES.sans;
  return `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${size}px "${fam.css}"`;
}

// ---------- 2D affine matrices [a b c d e f]: x' = a x + c y + e ; y' = b x + d y + f ----------
export const IDENTITY = [1, 0, 0, 1, 0, 0];
export function mul(m, n) { // apply n first, then m
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
export function invert(m) {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}
export const translate = (x, y) => [1, 0, 0, 1, x, y];
export function rotateM(deg) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}
export function apply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
export function rotPoint(x, y, deg) {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [x * c - y * s, x * s + y * c];
}

/** local box coords -> page coords */
export function objectMatrix(o) {
  if (o.type === 'line') return IDENTITY;
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  return mul(translate(cx, cy), mul(rotateM(o.rot || 0), translate(-o.w / 2, -o.h / 2)));
}

// ---------- ids / factories ----------
let counter = 0;
export function newId() {
  counter += 1;
  return 'o' + Date.now().toString(36) + counter.toString(36) + Math.random().toString(36).slice(2, 5);
}

export const DEFAULT_STYLE = { stroke: '#000000', fill: null, sw: 2, opacity: 1, dash: 'solid' };

export function makeShape(shape, x, y, w, h, style = {}) {
  return { id: newId(), type: 'shape', shape, x, y, w, h, rot: 0, ...DEFAULT_STYLE, ...style };
}
export function makeLine(x1, y1, x2, y2, arrowEnd, style = {}) {
  return {
    id: newId(), type: 'line', x1, y1, x2, y2, arrowStart: false, arrowEnd: !!arrowEnd,
    ...DEFAULT_STYLE, ...style,
  };
}
export function makeAxes(x, y, w, h, style = {}) {
  return {
    id: newId(), type: 'axes', x, y, w, h, rot: 0, origin: 'center', tick: 20, labels: true,
    ...DEFAULT_STYLE, ...style,
  };
}
// Text boxes can hold equations inside their lines: each U+FFFC in o.text stands for the next
// entry of o.math = [{ latex, outline }] (outline from MathJax, 1/1000 em units, null until drawn).
export const OBJ = '\uFFFC';
export const MATH_SCALE = 1.1; // equation em relative to the text size (Computer Modern looks small next to DejaVu)

export function makeText(x, y, style = {}) {
  return {
    id: newId(), type: 'text', x, y, w: 10, h: 10, rot: 0, text: '', math: [], size: 14,
    color: '#111111', fill: null, bold: false, italic: false, family: 'sans', opacity: 1, ...style,
  };
}
export function makeImage(x, y, w, h, imageId) {
  return { id: newId(), type: 'image', x, y, w, h, rot: 0, imageId, opacity: 1 };
}

// ---------- text metrics + layout ----------
let measureCtx = null;
function textWidth(o, s) {
  if (!s) return 0;
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const REF = 100; // measure big, scale down: avoids hinting differences at small sizes
  measureCtx.font = cssFontShorthand(o, REF);
  return (measureCtx.measureText(s).width * o.size) / REF;
}
/** Text from outside: Windows line ends, tabs (no tab stops here) and characters with a meaning of their own in text boxes. */
export function cleanText(s) {
  return s.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/[\u0000-\u0008\u000b-\u001f\u200b\ufffc]/g, '');
}

/** Metrics of one equation inside a text box, in page units. */
export function mathBox(o, m) {
  const k = (o.size * MATH_SCALE) / 1000;
  if (m && m.outline && m.outline.w > 0) {
    const h = m.outline.h * k, depth = (m.outline.depth || 0) * k;
    return { w: m.outline.w * k, above: h - depth, below: depth, k };
  }
  return null;
}

/**
 * Lays out a text box: lines of text and equation segments on a shared baseline.
 * Lines without equations keep the plain line height; equations make their line taller.
 */
export function layoutText(o) {
  const lines = String(o.text || '').split('\n');
  const lead = o.size * (LINE_HEIGHT - ASCENT - DESCENT);
  let y = 0, mi = 0, maxW = 0;
  const out = [];
  for (const line of lines) {
    const parts = line.split(OBJ);
    const segs = [];
    let x = 0, asc = ASCENT * o.size, desc = DESCENT * o.size;
    parts.forEach((txt, i) => {
      if (txt) { const w = textWidth(o, txt); segs.push({ t: 'text', s: txt, x, w }); x += w; }
      if (i < parts.length - 1) {
        const idx = mi++;
        const m = (o.math || [])[idx];
        const b = mathBox(o, m);
        if (b) {
          segs.push({ t: 'math', idx, x, w: b.w, above: b.above, below: b.below, k: b.k });
          x += b.w;
          asc = Math.max(asc, b.above); desc = Math.max(desc, b.below);
        } else { // not drawn yet: show its LaTeX for now
          const s = m && m.latex ? m.latex : '';
          const w = textWidth(o, s);
          segs.push({ t: 'text', s, x, w, pending: true });
          x += w;
        }
      }
    });
    const top = y;
    const baseline = top + lead / 2 + asc;
    const height = asc + desc + lead;
    out.push({ top, baseline, height, width: x, segs });
    y += height;
    maxW = Math.max(maxW, x);
  }
  return { lines: out, w: maxW, h: y };
}
export function refitText(o) {
  const L = layoutText(o);
  o.w = Math.max(L.w, o.size * 0.6);
  o.h = L.h;
  return L;
}
export const refit = refitText;

// ---------- geometry primitives ----------
const f = (n) => (Math.round(n * 1000) / 1000).toString();

function polygonPath(pts) {
  return pts.map((p, i) => (i ? 'L' : 'M') + f(p[0]) + ' ' + f(p[1])).join(' ') + ' Z';
}
function regularPolygon(n, w, h, startDeg) {
  const raw = [];
  for (let i = 0; i < n; i++) {
    const a = ((startDeg + (360 / n) * i) * Math.PI) / 180;
    raw.push([Math.cos(a), Math.sin(a)]);
  }
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return raw.map((p) => [((p[0] - minX) / (maxX - minX)) * w, ((p[1] - minY) / (maxY - minY)) * h]);
}

export function headLength(sw) { return 3.5 * sw + 7; }

function arrowHeadPath(tipX, tipY, ux, uy, sw) {
  const L = headLength(sw), half = L * 0.4;
  const bx = tipX - ux * L, by = tipY - uy * L;
  const px = -uy, py = ux;
  return `M${f(tipX)} ${f(tipY)} L${f(bx + px * half)} ${f(by + py * half)} L${f(bx - px * half)} ${f(by - py * half)} Z`;
}

/** Open tip: two strokes at 45°, like the arrow icon. */
function openHeadPath(tipX, tipY, ux, uy, sw) {
  const s = headLength(sw) * 0.75, px = -uy, py = ux;
  return `M${f(tipX - (ux - px) * s)} ${f(tipY - (uy - py) * s)} L${f(tipX)} ${f(tipY)} L${f(tipX - (ux + px) * s)} ${f(tipY - (uy + py) * s)}`;
}

export function dashArray(o) {
  const w = o.sw || 1;
  if (o.dash === 'dashed') return { array: [w * 4, w * 3], cap: 'butt' };
  if (o.dash === 'dotted') return { array: [0.1, w * 2.2], cap: 'round' };
  return { array: [], cap: 'butt' };
}

/**
 * Returns drawing primitives in the object's local coordinate space.
 *  { k:'path', d, fill:boolean (use object fill), strokeFill:boolean (fill with stroke colour), stroke:boolean }
 *  { k:'text', text, x, y (baseline), size, italic, anchor }
 */
export function primitives(o) {
  if (o.type === 'shape') {
    const { w, h } = o;
    let d;
    switch (o.shape) {
      case 'ellipse': {
        const k = 0.5522847498, cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
        d = `M${f(cx + rx)} ${f(cy)} C${f(cx + rx)} ${f(cy + k * ry)} ${f(cx + k * rx)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} ` +
          `C${f(cx - k * rx)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + k * ry)} ${f(cx - rx)} ${f(cy)} ` +
          `C${f(cx - rx)} ${f(cy - k * ry)} ${f(cx - k * rx)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} ` +
          `C${f(cx + k * rx)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - k * ry)} ${f(cx + rx)} ${f(cy)} Z`;
        break;
      }
      case 'triangle': d = polygonPath([[w / 2, 0], [w, h], [0, h]]); break;
      case 'rtriangle': d = polygonPath([[0, 0], [0, h], [w, h]]); break;
      case 'diamond': d = polygonPath([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]); break;
      case 'pentagon': d = polygonPath(regularPolygon(5, w, h, -90)); break;
      case 'hexagon': d = polygonPath(regularPolygon(6, w, h, 0)); break;
      default: d = polygonPath([[0, 0], [w, 0], [w, h], [0, h]]);
    }
    return [{ k: 'path', d, fill: true, stroke: true }];
  }

  if (o.type === 'line') {
    const dx = o.x2 - o.x1, dy = o.y2 - o.y1, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, L = headLength(o.sw);
    let sx = o.x1, sy = o.y1, ex = o.x2, ey = o.y2;
    const prims = [];
    if (o.openTip && (o.arrowEnd || o.arrowStart)) {
      const inset = Math.min(o.sw * 0.71, len / 2); // the pointed corner reaches this far beyond its lines
      if (o.arrowEnd) { ex -= ux * inset; ey -= uy * inset; }
      if (o.arrowStart) { sx += ux * inset; sy += uy * inset; }
      const shaft = `M${f(sx)} ${f(sy)} L${f(ex)} ${f(ey)}`;
      const heads = [o.arrowEnd && openHeadPath(ex, ey, ux, uy, o.sw), o.arrowStart && openHeadPath(sx, sy, -ux, -uy, o.sw)].filter(Boolean).join(' ');
      // one path when solid, so that a see-through arrow has no dark spot at the tip; the tip itself is never dashed
      if (!dashArray(o).array.length) return [{ k: 'path', d: `${shaft} ${heads}`, fill: false, stroke: true }];
      return [{ k: 'path', d: shaft, fill: false, stroke: true }, { k: 'path', d: heads, fill: false, stroke: true, solid: true }];
    }
    if (o.arrowEnd) { ex -= ux * L * 0.85; ey -= uy * L * 0.85; }
    if (o.arrowStart) { sx += ux * L * 0.85; sy += uy * L * 0.85; }
    prims.push({ k: 'path', d: `M${f(sx)} ${f(sy)} L${f(ex)} ${f(ey)}`, fill: false, stroke: true });
    if (o.arrowEnd) prims.push({ k: 'path', d: arrowHeadPath(o.x2, o.y2, ux, uy, o.sw), strokeFill: true });
    if (o.arrowStart) prims.push({ k: 'path', d: arrowHeadPath(o.x1, o.y1, -ux, -uy, o.sw), strokeFill: true });
    return prims;
  }

  if (o.type === 'axes') {
    const { w, h } = o, L = headLength(o.sw);
    const center = o.origin !== 'corner';
    const ox = center ? w / 2 : 0, oy = center ? h / 2 : h;
    const prims = [];
    // axis lines (stop short of the arrow tips)
    const xStart = center ? 0 : ox, yStart = center ? h : oy;
    prims.push({
      k: 'path', fill: false, stroke: true,
      d: `M${f(xStart)} ${f(oy)} L${f(Math.max(xStart, w - L * 0.85))} ${f(oy)} ` +
        `M${f(ox)} ${f(yStart)} L${f(ox)} ${f(Math.min(yStart, L * 0.85))}`,
    });
    prims.push({ k: 'path', d: arrowHeadPath(w, oy, 1, 0, o.sw), strokeFill: true });
    prims.push({ k: 'path', d: arrowHeadPath(ox, 0, 0, -1, o.sw), strokeFill: true });
    // tick marks
    const step = Number(o.tick) || 0;
    if (step >= 1) {
      let d = '';
      const tl = 3 + o.sw;
      const xEnd = w - L - 2, yEnd = L + 2;
      for (let x = ox + step; x <= xEnd; x += step) d += `M${f(x)} ${f(oy - tl)} L${f(x)} ${f(oy + tl)} `;
      if (center) for (let x = ox - step; x >= 2; x -= step) d += `M${f(x)} ${f(oy - tl)} L${f(x)} ${f(oy + tl)} `;
      for (let y = oy - step; y >= yEnd; y -= step) d += `M${f(ox - tl)} ${f(y)} L${f(ox + tl)} ${f(y)} `;
      if (center) for (let y = oy + step; y <= h - 2; y += step) d += `M${f(ox - tl)} ${f(y)} L${f(ox + tl)} ${f(y)} `;
      if (d) prims.push({ k: 'path', d: d.trim(), fill: false, stroke: true, thin: true });
    }
    if (o.labels) {
      const size = 14;
      prims.push({ k: 'text', text: 'x', x: w - 2, y: Math.min(h - 2, oy + size + 4), size, italic: true, anchor: 'end' });
      prims.push({ k: 'text', text: 'y', x: ox + 9, y: size, size, italic: true, anchor: 'start' });
      prims.push({ k: 'text', text: 'O', x: ox - 9, y: Math.min(h, oy + size + 2), size: 12, italic: false, anchor: 'end' });
    }
    return prims;
  }
  return [];
}

/** Axis-aligned bounding box of an object in page coordinates (rotation included). */
export function pageBounds(o) {
  if (o.type === 'line') {
    return { x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
  }
  const m = objectMatrix(o);
  const pts = [[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]].map(([x, y]) => apply(m, x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  return { x: minX, y: minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
}

export function cloneObject(o) { return JSON.parse(JSON.stringify(o)); }
export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
