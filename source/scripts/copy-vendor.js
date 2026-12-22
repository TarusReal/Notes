// Copies browser-ready builds of the libraries into renderer/vendor so the
// packaged app does not need node_modules at runtime.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const nm = path.join(root, 'node_modules');
const out = path.join(root, 'renderer', 'vendor');

function copy(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
}

fs.rmSync(out, { recursive: true, force: true });

// PDF.js (viewer engine)
copy(path.join(nm, 'pdfjs-dist/build/pdf.min.mjs'), path.join(out, 'pdfjs/pdf.min.mjs'));
copy(path.join(nm, 'pdfjs-dist/build/pdf.worker.min.mjs'), path.join(out, 'pdfjs/pdf.worker.min.mjs'));
copy(path.join(nm, 'pdfjs-dist/web/pdf_viewer.css'), path.join(out, 'pdfjs/pdf_viewer.css'));
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  copy(path.join(nm, 'pdfjs-dist', d), path.join(out, 'pdfjs', d));
}
copy(path.join(nm, 'pdfjs-dist/LICENSE'), path.join(out, 'pdfjs/LICENSE'));

// pdf-lib + fontkit (writing into PDFs)
copy(path.join(nm, 'pdf-lib/LICENSE.md'), path.join(out, 'LICENSE-pdf-lib.md'));
copy(path.join(nm, '@pdf-lib/fontkit/package.json'), path.join(out, 'fontkit.package.json')); // ships no licence file; this names it (MIT)
copy(path.join(nm, 'pdf-lib/dist/pdf-lib.min.js'), path.join(out, 'pdf-lib.min.js'));
copy(path.join(nm, '@pdf-lib/fontkit/dist/fontkit.umd.min.js'), path.join(out, 'fontkit.umd.min.js'));

// Fonts (same files are used on screen and inside the saved PDF)
const fontSrc = path.join(nm, 'dejavu-fonts-ttf/ttf');
const fonts = [
  'DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSans-Oblique.ttf', 'DejaVuSans-BoldOblique.ttf',
  'DejaVuSerif.ttf', 'DejaVuSerif-Bold.ttf', 'DejaVuSerif-Italic.ttf', 'DejaVuSerif-BoldItalic.ttf',
  'DejaVuSansMono.ttf', 'DejaVuSansMono-Bold.ttf', 'DejaVuSansMono-Oblique.ttf', 'DejaVuSansMono-BoldOblique.ttf',
];
for (const f of fonts) copy(path.join(fontSrc, f), path.join(out, 'fonts', f));
copy(path.join(nm, 'dejavu-fonts-ttf/LICENSE'), path.join(out, 'fonts', 'LICENSE-DejaVu.txt'));

// MathLive (equation editing box) + its KaTeX fonts
copy(path.join(nm, 'mathlive/mathlive.min.mjs'), path.join(out, 'mathlive/mathlive.min.mjs'));
copy(path.join(nm, 'mathlive/fonts'), path.join(out, 'mathlive/fonts'));
copy(path.join(nm, 'mathlive/LICENSE.txt'), path.join(out, 'mathlive/LICENSE.txt'));
for (const f of ['mathlive-static.css', 'mathlive-fonts.css']) copy(path.join(nm, 'mathlive', f), path.join(out, 'mathlive', f));
// MathJax loads some TeX extensions on demand (e.g. \cancel, \unicode)
copy(path.join(nm, 'mathjax/input/tex/extensions'), path.join(out, 'mathjax/input/tex/extensions'));

// MathJax (turns finished equations into vector outlines) + the on-demand parts of its font
copy(path.join(nm, 'mathjax/tex-svg.js'), path.join(out, 'mathjax/tex-svg.js'));
copy(path.join(nm, 'mathjax/LICENSE'), path.join(out, 'mathjax/LICENSE'));
copy(path.join(nm, '@mathjax/mathjax-newcm-font/svg/dynamic'), path.join(out, 'mathjax/fonts/mathjax-newcm-font/svg/dynamic'));
copy(path.join(nm, '@mathjax/mathjax-newcm-font/package.json'), path.join(out, 'mathjax/fonts/mathjax-newcm-font/package.json')); // names its licence (Apache-2.0)

console.log('vendor files copied to', out);
