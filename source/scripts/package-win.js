// Packages the app for Windows (x64) as a plain folder: dist/Notes-win32-x64/Notes.exe
// Usage: npm run package-win           (Windows build, from any OS)
//        node scripts/package-win.js linux   (Linux build, used here only to smoke-test the packaged layout)
const { packager } = require('@electron/packager');
const path = require('path');
const fs = require('fs');
const root = path.join(__dirname, '..');
const platform = process.argv[2] === 'linux' ? 'linux' : 'win32';

(async () => {
  const electronVersion = process.env.PN_ELECTRON || require(path.join(root, 'node_modules/electron/package.json')).version;
  const out = await packager({
    dir: root,
    out: path.join(root, 'dist'),
    name: 'Notes',
    executableName: platform === 'win32' ? 'Notes' : 'pdfnotes',
    platform,
    arch: 'x64',
    electronVersion,
    overwrite: true,
    asar: false, // keeps app://local file serving trivial and lets you inspect the files
    prune: false,
    icon: path.join(root, 'build', platform === 'win32' ? 'icon.ico' : 'icon.png'),
    win32metadata: { CompanyName: 'Notes', ProductName: 'Notes', FileDescription: 'Notes' }, // otherwise Electron's own
    appCopyright: 'Notes',
    ignore: [
      /^\/node_modules\/(?!(resedit|pe-library)($|\/))/, // these two put name and icon into an updated .exe
      /^\/test($|\/)/, /^\/dist($|\/)/, /^\/scripts($|\/)/,
      /^\/package-lock\.json$/, /^\/README\.md$/, /^\/build\/icon(-256\.png)$/, /^\/\.git/, /\.map$/,
    ],
  });
  for (const dir of out) fs.copyFileSync(path.join(root, 'README.md'), path.join(dir, 'README.md')); // beside the program
  console.log('packaged to', out.join(', '));
})().catch((e) => { console.error(e); process.exit(1); });
