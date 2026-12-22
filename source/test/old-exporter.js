// Writes the editable objects into the PDF pages (so any PDF reader shows them)
// and stores the original PDF + object data inside the same file so it can be
// reopened here with everything still editable.
import {
  primitives, objectMatrix, mul, invert, dashArray, fontFile, LINE_HEIGHT,
} from './model.js';
const ASCENT = 0.928, DESCENT = 0.236;
const baselineOffset = (size) => (size * LINE_HEIGHT - (ASCENT + DESCENT) * size) / 2 + ASCENT * size;

const NOTES_KEY = 'PDFNotes';

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return { r: 0, g: 0, b: 0 };
  return { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 };
}

function containsAscii(bytes, needle) {
  const n = needle.length;
  const first = needle.charCodeAt(0);
  outer: for (let i = 0, end = bytes.length - n; i <= end; i++) {
    if (bytes[i] !== first) continue;
    for (let j = 1; j < n; j++) if (bytes[i + j] !== needle.charCodeAt(j)) continue outer;
    return true;
  }
  return false;
}

/** Returns {original, notes, images:Map} when the file was saved by this app, else null. */
export async function readNotes(bytes) {
  if (!containsAscii(bytes, '/' + NOTES_KEY)) return null;
  const { PDFDocument, PDFName, PDFDict, decodePDFRawStream } = PDFLib;
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const root = pdf.catalog.lookupMaybe(PDFName.of(NOTES_KEY), PDFDict);
  if (!root) return null;
  const dataStream = root.lookup(PDFName.of('Data'));
  const origStream = root.lookup(PDFName.of('Original'));
  if (!dataStream || !origStream) return null;
  const notes = JSON.parse(new TextDecoder().decode(decodePDFRawStream(dataStream).decode()));
  const original = new Uint8Array(decodePDFRawStream(origStream).decode());
  const images = new Map();
  const imgDict = root.lookupMaybe(PDFName.of('Images'), PDFDict);
  if (imgDict) {
    for (const [key, ref] of imgDict.entries()) {
      const s = imgDict.context.lookup(ref);
      const mime = s.dict.lookup(PDFName.of('Mime')).decodeText();
      images.set(key.decodeText(), { bytes: new Uint8Array(decodePDFRawStream(s).decode()), mime });
    }
  }
  return { original, notes, images };
}

/**
 * pages: [{ vt:[6], objects:[...] }]  (vt = pdf.js viewport transform at scale 1)
 * images: Map(id -> {bytes, mime:'png'|'jpeg'})
 * fetchFont(fileName) -> Promise<ArrayBuffer>
 */
export async function exportPdf({ origBytes, pages, images, fetchFont }) {
  const {
    PDFDocument, PDFName, rgb, pushGraphicsState, popGraphicsState, concatTransformationMatrix,
  } = PDFLib;

  const pdf = await PDFDocument.load(origBytes, { ignoreEncryption: true, updateMetadata: false });
  pdf.registerFontkit(fontkit);

  const fontCache = new Map();
  async function getFont(o) {
    const file = fontFile(o);
    if (!fontCache.has(file)) fontCache.set(file, pdf.embedFont(await fetchFont(file), { subset: true }));
    return fontCache.get(file);
  }
  const imageCache = new Map();
  async function getImage(id) {
    if (!imageCache.has(id)) {
      const rec = images.get(id);
      if (!rec) { imageCache.set(id, null); } else {
        imageCache.set(id, rec.mime === 'jpeg' ? await pdf.embedJpg(rec.bytes) : await pdf.embedPng(rec.bytes));
      }
    }
    return imageCache.get(id);
  }

  const pdfPages = pdf.getPages();
  const usedImages = new Set();

  for (let i = 0; i < pages.length && i < pdfPages.length; i++) {
    const { vt, objects } = pages[i];
    if (!objects.length) continue;
    const page = pdfPages[i];
    const P = invert(vt); // viewer coords (y down) -> PDF user space

    for (const o of objects) {
      const h = o.type === 'line' ? 0 : o.h;
      const C = mul(mul(P, objectMatrix(o)), [1, 0, 0, -1, 0, h]); // inner space is y-up with origin at box bottom-left
      page.pushOperators(pushGraphicsState(), concatTransformationMatrix(C[0], C[1], C[2], C[3], C[4], C[5]));
      try {
        const opacity = o.opacity == null ? 1 : o.opacity;
        if (o.type === 'image') {
          const img = await getImage(o.imageId);
          if (img) {
            usedImages.add(o.imageId);
            page.drawImage(img, { x: 0, y: 0, width: o.w, height: o.h, opacity });
          }
        } else if (o.type === 'text') {
          const font = await getFont(o);
          const lines = String(o.text || '').split('\n');
          const lh = o.size * LINE_HEIGHT;
          const c = hexToRgb(o.color);
          if (o.fill) {
            const bg = hexToRgb(o.fill);
            page.drawSvgPath(`M0 0 L${o.w} 0 L${o.w} ${o.h} L0 ${o.h} Z`, { x: 0, y: h, color: rgb(bg.r, bg.g, bg.b), opacity });
          }
          lines.forEach((line, idx) => {
            if (!line.trim()) return;
            const yDown = idx * lh + baselineOffset(o.size);
            let text = line;
            try { font.encodeText(text); } catch { text = Array.from(text).map((ch) => (ch.codePointAt(0) > 0xffff ? '?' : ch)).join(''); }
            page.drawText(text, { x: 0, y: h - yDown, size: o.size, font, color: rgb(c.r, c.g, c.b), opacity });
          });
        } else {
          const stroke = hexToRgb(o.stroke);
          const fill = o.fill ? hexToRgb(o.fill) : null;
          const dash = dashArray(o);
          const labelFontObj = { family: 'sans', bold: false, italic: true };
          for (const p of primitives(o)) {
            if (p.k === 'path') {
              if (p.strokeFill) {
                page.drawSvgPath(p.d, { x: 0, y: h, color: rgb(stroke.r, stroke.g, stroke.b), opacity });
              } else {
                const opts = { x: 0, y: h, opacity, borderOpacity: opacity };
                if (p.stroke && o.sw > 0) {
                  opts.borderColor = rgb(stroke.r, stroke.g, stroke.b);
                  opts.borderWidth = p.thin ? Math.max(0.5, o.sw * 0.6) : o.sw;
                  if (dash.array.length && !p.thin) {
                    opts.borderDashArray = dash.array;
                    opts.borderLineCap = dash.cap === 'round' ? 1 : 0;
                  }
                }
                if (p.fill && fill) opts.color = rgb(fill.r, fill.g, fill.b);
                if (opts.borderColor || opts.color) page.drawSvgPath(p.d, opts);
              }
            } else if (p.k === 'text') {
              const font = await getFont({ ...labelFontObj, italic: p.italic });
              let x = p.x;
              const wTxt = font.widthOfTextAtSize(p.text, p.size);
              if (p.anchor === 'end') x -= wTxt; else if (p.anchor === 'middle') x -= wTxt / 2;
              page.drawText(p.text, { x, y: h - p.y, size: p.size, font, color: rgb(stroke.r, stroke.g, stroke.b), opacity });
            }
          }
        }
      } finally {
        page.pushOperators(popGraphicsState());
      }
    }
  }

  // ---- embed the original + editable data so the file reopens fully editable ----
  const ctx = pdf.context;
  const imgDict = ctx.obj({});
  const imageMeta = {};
  for (const id of usedImages) {
    const rec = images.get(id);
    imgDict.set(PDFName.of(id), ctx.register(ctx.stream(rec.bytes, { Mime: rec.mime })));
    imageMeta[id] = rec.mime;
  }
  const notes = {
    app: 'PDFNotes', v: 1, savedAt: new Date().toISOString(),
    pages: pages.map((p) => ({ objects: p.objects })),
    images: imageMeta,
  };
  const dataRef = ctx.register(ctx.flateStream(new TextEncoder().encode(JSON.stringify(notes))));
  const origRef = ctx.register(ctx.stream(origBytes));
  const root = ctx.obj({ Version: 1, Data: dataRef, Original: origRef, Images: imgDict });
  pdf.catalog.set(PDFName.of(NOTES_KEY), root);

  // No object streams: keeps the catalog entry readable so we can detect our own files quickly.
  return pdf.save({ useObjectStreams: false });
}
