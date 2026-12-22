// Writes the editable objects into the PDF pages (so any PDF reader shows them)
// and stores the object data inside the same file so it can be reopened here
// with everything still editable.
//
// Saving is an *incremental update* (ISO 32000, 7.5.6): the original file's bytes
// are left untouched and only new or changed objects are appended after them,
// followed by a new cross-reference section that points back to the old one.
// The original is therefore always the first OrigLength bytes of the saved file,
// so no second copy is needed and a save costs only what was added.
import {
  primitives, objectMatrix, mul, invert, dashArray, fontFile, layoutText,
} from './model.js';

const NOTES_KEY = 'PDFNotes';

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  if (!m) return { r: 0, g: 0, b: 0 };
  return { r: parseInt(m[1], 16) / 255, g: parseInt(m[2], 16) / 255, b: parseInt(m[3], 16) / 255 };
}

let colorCtx = null;
/** Any CSS colour (name, #rgb, rgb()) -> 0..1 components; used for colours set inside an equation. */
function cssToRgb(css) {
  if (/^#[0-9a-f]{6}$/i.test(css)) return hexToRgb(css);
  if (!colorCtx) colorCtx = document.createElement('canvas').getContext('2d');
  colorCtx.fillStyle = '#000000';
  colorCtx.fillStyle = css;
  const v = colorCtx.fillStyle;
  if (v.startsWith('#')) return hexToRgb(v);
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
  return m ? { r: m[1] / 255, g: m[2] / 255, b: m[3] / 255 } : { r: 0, g: 0, b: 0 };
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

const ascii = (str) => { const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 0xff; return u; };
const latin1 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };

function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---- minimal lossless PNG encoder (to give back the exact pixels of an embedded PNG) ----
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
async function zlib(u8) {
  const cs = new CompressionStream('deflate'); // 'deflate' = zlib format, which is what PNG wants
  const out = new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(await out);
}
async function encodePng(width, height, channels, pixels) {
  const stride = width * channels;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1); // filter 0
  const chunk = (type, data) => {
    const head = new Uint8Array(8); const dv = new DataView(head.buffer);
    dv.setUint32(0, data.length); head.set(ascii(type), 4);
    const crc = new Uint8Array(4); new DataView(crc.buffer).setUint32(0, crc32(concat([ascii(type), data])));
    return concat([head, data, crc]);
  };
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height);
  ihdr[8] = 8; ihdr[9] = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels]; // grey, grey+alpha, RGB, RGBA
  return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0))]);
}

/** Recovers the image file bytes from an image XObject that this app embedded. */
async function imageFromXObject(stream, mime) {
  const { PDFName, decodePDFRawStream } = PDFLib;
  if (mime === 'jpeg') return new Uint8Array(stream.contents); // JPEGs are embedded byte-for-byte (DCTDecode)
  const d = stream.dict;
  const w = d.lookup(PDFName.of('Width')).asNumber();
  const h = d.lookup(PDFName.of('Height')).asNumber();
  const cs = d.lookup(PDFName.of('ColorSpace'));
  const comps = cs && cs.toString() === '/DeviceGray' ? 1 : 3;
  const color = decodePDFRawStream(stream).decode();
  const smask = d.lookup(PDFName.of('SMask'));
  if (!smask) return encodePng(w, h, comps, color);
  const alpha = decodePDFRawStream(smask).decode();
  const n = w * h, out = new Uint8Array(n * (comps + 1));
  for (let i = 0, o = 0; i < n; i++) {
    for (let c = 0; c < comps; c++) out[o++] = color[i * comps + c];
    out[o++] = alpha[i];
  }
  return encodePng(w, h, comps + 1, out);
}

/** Returns {original, notes, images:Map} when the file was saved by this app, else null. */
export async function readNotes(bytes) {
  if (!containsAscii(bytes, '/' + NOTES_KEY)) return null;
  const { PDFDocument, PDFName, PDFDict, PDFNumber, decodePDFRawStream } = PDFLib;
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const root = pdf.catalog.lookupMaybe(PDFName.of(NOTES_KEY), PDFDict);
  if (!root) return null;
  const dataStream = root.lookup(PDFName.of('Data'));
  if (!dataStream) return null;
  const notes = JSON.parse(new TextDecoder().decode(decodePDFRawStream(dataStream).decode()));
  const images = new Map();
  const imgDict = root.lookupMaybe(PDFName.of('Images'), PDFDict);

  const origLen = root.lookupMaybe(PDFName.of('OrigLength'), PDFNumber);
  if (origLen) {
    // Version 2: the original is the start of this very file.
    const n = origLen.asNumber();
    if (!(n > 0 && n < bytes.length) || !/^\n\d+ \d+ obj\n/.test(latin1(bytes.subarray(n, n + 32)))) {
      throw new Error('The file was changed by another program after Notes saved it');
    }
    if (imgDict) {
      for (const [key, ref] of imgDict.entries()) {
        const id = key.decodeText();
        const mime = (notes.images && notes.images[id]) || 'png';
        images.set(id, { bytes: await imageFromXObject(imgDict.context.lookup(ref), mime), mime });
      }
    }
    return { original: bytes.slice(0, n), notes, images };
  }

  // Version 1 (older saves): a full copy of the original and raw image files were embedded.
  const origStream = root.lookup(PDFName.of('Original'));
  if (!origStream) return null;
  const original = new Uint8Array(decodePDFRawStream(origStream).decode());
  if (imgDict) {
    for (const [key, ref] of imgDict.entries()) {
      const st = imgDict.context.lookup(ref);
      const mime = st.dict.lookup(PDFName.of('Mime')).decodeText();
      images.set(key.decodeText(), { bytes: new Uint8Array(decodePDFRawStream(st).decode()), mime });
    }
  }
  return { original, notes, images };
}

// ---- incremental update writer ----

/** Where the original's last cross-reference section starts, and whether it is a table or a stream. Null if it isn't where the file says. */
function findLastXref(bytes) {
  const tail = latin1(bytes.subarray(Math.max(0, bytes.length - 4096)));
  const i = tail.lastIndexOf('startxref');
  const m = i >= 0 && /^startxref\s+(\d+)/.exec(tail.slice(i));
  if (!m) return null;
  const offset = Number(m[1]);
  if (!(offset > 0 && offset < bytes.length)) return null;
  const at = latin1(bytes.subarray(offset, offset + 32)).trimStart();
  if (!/^(xref\s|\d+\s+\d+\s+obj\b)/.test(at)) return null;
  // /Size of the newest section = 1 + highest object number in use. pdf-lib forgets objects it
  // consumes while parsing (object streams, xref streams), so new numbers must start above this.
  const sect = latin1(bytes.subarray(offset, Math.min(bytes.length, offset + 65536)));
  const sm = /\/Size\s+(\d+)/.exec(sect);
  let size = sm ? Number(sm[1]) : 0;
  const all = latin1(bytes);
  const re = /(\d+)\s+\d+\s+obj\b/g;
  for (let m2; (m2 = re.exec(all));) size = Math.max(size, Number(m2[1]) + 1);
  return { offset, isStream: !at.startsWith('xref'), size };
}

/** A cheap fingerprint of an object as loaded, to spot which ones the drawing code changed. */
function fingerprint(obj) {
  const { PDFStream } = PDFLib;
  if (obj instanceof PDFStream) return 'S' + obj.dict.toString() + '#' + (obj.contents ? obj.contents.length : -1);
  return obj.toString();
}

function serialize(obj) {
  const buf = new Uint8Array(obj.sizeInBytes());
  obj.copyBytesInto(buf, 0);
  return buf;
}

function subsections(nums) {
  const out = [];
  for (const n of nums) {
    const last = out[out.length - 1];
    if (last && last[0] + last[1] === n) last[1]++; else out.push([n, 1]);
  }
  return out;
}

function buildIncrement(origBytes, ctx, changed, xref) {
  const parts = [];
  let pos = origBytes.length;
  const push = (u8) => { parts.push(u8); pos += u8.length; };
  const entries = []; // [num, gen, offset]

  push(ascii('\n'));
  for (const [ref, obj] of changed) {
    entries.push([ref.objectNumber, ref.generationNumber, pos]);
    push(ascii(`${ref.objectNumber} ${ref.generationNumber} obj\n`));
    push(serialize(obj));
    push(ascii('\nendobj\n'));
  }

  const t = ctx.trailerInfo;
  const trailer = { Root: t.Root, Prev: xref.offset };
  if (t.Info) trailer.Info = t.Info;
  if (t.ID) trailer.ID = t.ID;

  if (!xref.isStream) {
    // Classic table, matching the original.
    const xrefAt = pos;
    let table = 'xref\n';
    for (const [start, count] of subsections(entries.map((e) => e[0]))) {
      table += `${start} ${count}\n`;
      for (const [, gen, off] of entries.filter((e) => e[0] >= start && e[0] < start + count)) {
        table += `${String(off).padStart(10, '0')} ${String(gen).padStart(5, '0')} n\r\n`;
      }
    }
    const dict = ctx.obj({ Size: ctx.largestObjectNumber + 1, ...trailer });
    push(ascii(table + 'trailer\n'));
    push(serialize(dict));
    push(ascii(`\nstartxref\n${xrefAt}\n%%EOF\n`));
  } else {
    // Cross-reference stream, matching the original (the two kinds must not be mixed).
    const num = ctx.largestObjectNumber + 1;
    const xrefAt = pos;
    entries.push([num, 0, xrefAt]);
    entries.sort((a, b) => a[0] - b[0]);
    const data = new Uint8Array(entries.length * 7);
    entries.forEach(([, gen, off], i) => {
      const o = i * 7;
      data[o] = 1;
      data[o + 1] = (off >>> 24) & 0xff; data[o + 2] = (off >>> 16) & 0xff; data[o + 3] = (off >>> 8) & 0xff; data[o + 4] = off & 0xff;
      data[o + 5] = (gen >>> 8) & 0xff; data[o + 6] = gen & 0xff;
    });
    const index = subsections(entries.map((e) => e[0])).flat();
    const stream = ctx.stream(data, { Type: 'XRef', Size: num + 1, W: [1, 4, 2], Index: index, ...trailer });
    push(ascii(`${num} 0 obj\n`));
    push(serialize(stream));
    push(ascii(`\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`));
  }
  return concat([origBytes, ...parts]);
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
  const ctx = pdf.context;
  if (ctx.trailerInfo.Encrypt) {
    throw new Error('This PDF is encrypted (password or permission protected), and Notes can\'t save into encrypted PDFs yet');
  }
  const xref = findLastXref(origBytes);
  if (!xref) { // damaged, though readable: nothing can be appended to it, so save on top of a repaired copy
    const repaired = await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
    return exportPdf({ origBytes: repaired, pages, images, fetchFont });
  }
  pdf.registerFontkit(fontkit);
  ctx.largestObjectNumber = Math.max(ctx.largestObjectNumber, xref.size - 1);
  const before = new Map();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) before.set(ref.tag, fingerprint(obj));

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
          const c = hexToRgb(o.color);
          if (o.fill) {
            const bg = hexToRgb(o.fill);
            page.drawSvgPath(`M0 0 L${o.w} 0 L${o.w} ${o.h} L0 ${o.h} Z`, { x: 0, y: h, color: rgb(bg.r, bg.g, bg.b), opacity });
          }
          for (const line of layoutText(o).lines) {
            for (const sg of line.segs) {
              if (sg.t === 'text') {
                if (!sg.s.trim()) continue;
                const font = await getFont(o);
                let text = sg.s;
                try { font.encodeText(text); } catch { text = Array.from(text).map((ch) => (ch.codePointAt(0) > 0xffff ? '?' : ch)).join(''); }
                page.drawText(text, { x: sg.x, y: h - line.baseline, size: o.size, font, color: rgb(c.r, c.g, c.b), opacity });
              } else { // equation: its outline paths, placed on the line's baseline
                for (const pth of o.math[sg.idx].outline.paths) {
                  const pc = pth.fill ? cssToRgb(pth.fill) : c;
                  page.drawSvgPath(pth.d, { x: sg.x, y: h - (line.baseline - sg.above), scale: sg.k, color: rgb(pc.r, pc.g, pc.b), opacity });
                }
              }
            }
          }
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
                  if (dash.array.length && !p.thin && !p.solid) {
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

  // ---- store the editable data; the original is simply the first OrigLength bytes ----
  const imgDict = ctx.obj({});
  const imageMeta = {};
  for (const id of usedImages) {
    const img = await getImage(id);
    imgDict.set(PDFName.of(id), img.ref); // the picture already drawn on the page doubles as the editable copy
    imageMeta[id] = images.get(id).mime;
  }
  const notes = {
    app: 'PDFNotes', v: 2, savedAt: new Date().toISOString(),
    pages: pages.map((p) => ({ objects: p.objects })),
    images: imageMeta,
  };
  const dataRef = ctx.register(ctx.flateStream(new TextEncoder().encode(JSON.stringify(notes))));
  const root = ctx.obj({ Version: 2, Data: dataRef, OrigLength: origBytes.length, Images: imgDict });
  pdf.catalog.set(PDFName.of(NOTES_KEY), root);

  await pdf.flush(); // writes the (subset) fonts and images into the document

  const changed = [];
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (before.get(ref.tag) !== fingerprint(obj)) changed.push([ref, obj]);
  }
  return buildIncrement(origBytes, ctx, changed, xref);
}
