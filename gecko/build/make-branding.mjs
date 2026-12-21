// Draws Velo's branding images for Velo on Gecko from its logo (build/icon.svg, build/icon-small.svg),
// in the sizes and formats of Firefox's branding folder, into gecko/branding/velo/ (apply-branding.sh copies
// them over the "unofficial" branding the fork starts from). Run from the repository root:
//   node gecko/build/make-branding.mjs        (needs npm ci at the root, ImageMagick and png2icns)
// The macOS asset catalog (Assets.car) is compiled on a Mac by the build workflow, from appicon/.
import { Resvg } from '@resvg/resvg-js';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const OUT = 'gecko/branding/velo';
const BLUE = '#3264f0';
const DEEP = '#22307f';
const logo = readFileSync('build/icon.svg', 'utf8');
const small = readFileSync('build/icon-small.svg', 'utf8');
/** The logo's drawing (inside its <svg>), to place in other compositions. */
const inner = (svg) => svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const viewBox = (svg) => /viewBox="([^"]+)"/.exec(svg)[1].split(/\s+/).map(Number);

const png = (svg, width) => Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng());
const write = (path, data) => {
  mkdirSync(dirname(join(OUT, path)), { recursive: true });
  writeFileSync(join(OUT, path), data);
};

/** The logo alone, square (the small drawing below 64 px). */
const icon = (size) => png(size < 64 ? small : logo, size);

/** The logo on a canvas: `scale` of the height, optional background, wordmark beside it. */
function composition(w, h, { scale = 0.6, background = null, wordmark = false, textColor = '#ffffff' } = {}) {
  const [, , vw] = viewBox(logo);
  const side = h * scale;
  const x = wordmark ? w / 2 - side * 1.25 : (w - side) / 2;
  const y = (h - side) / 2;
  const bg = background ? `<rect width="${w}" height="${h}" fill="${background}"/>` : '';
  const text = wordmark
    ? `<text x="${x + side * 1.05}" y="${h / 2 + side * 0.2}" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="700" font-size="${side * 0.62}" fill="${textColor}">Velo</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}<g transform="translate(${x} ${y}) scale(${side / vw})">${inner(logo)}</g>${text}</svg>`;
}

/** ICO with PNG images (Windows Vista and later). */
function ico(sizes) {
  const images = sizes.map(icon);
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = 6 + entries.length;
  images.forEach((img, i) => {
    const s = sizes[i] >= 256 ? 0 : sizes[i];
    entries.writeUInt8(s, i * 16);
    entries.writeUInt8(s, i * 16 + 1);
    entries.writeUInt16LE(1, i * 16 + 4);
    entries.writeUInt16LE(32, i * 16 + 6);
    entries.writeUInt32LE(img.length, i * 16 + 8);
    entries.writeUInt32LE(offset, i * 16 + 12);
    offset += img.length;
  });
  return Buffer.concat([header, entries, ...images]);
}

const tmp = mkdtempSync(join(tmpdir(), 'velo-branding-'));
/** Through ImageMagick, for the installer's bitmaps and the stub's photo. */
function convert(pngData, path, extra = [], format = '') {
  const src = join(tmp, 'in.png');
  writeFileSync(src, pngData);
  mkdirSync(dirname(join(OUT, path)), { recursive: true });
  execFileSync('convert', [src, ...extra, format + join(OUT, path)]);
}
/** macOS icon file from the logo's sizes. */
function icns(path) {
  const files = [16, 32, 48, 128, 256, 512].map((s) => {
    const f = join(tmp, `icon${s}.png`);
    writeFileSync(f, icon(s));
    return f;
  });
  mkdirSync(dirname(join(OUT, path)), { recursive: true });
  execFileSync('png2icns', [join(OUT, path), ...files], { stdio: 'ignore' });
}

// Application icons and the private window's.
for (const s of [16, 22, 24, 32, 48, 64, 128, 256]) write(`default${s}.png`, icon(s));
for (const name of ['firefox.ico', 'firefox64.ico', 'document.ico', 'newtab.ico', 'newwindow.ico', 'pbmode.ico', 'document_pdf.ico']) write(name, ico([16, 20, 24, 32, 48, 64, 128, 256]));
for (const [name, s] of [['PrivateBrowsing_150.png', 300], ['PrivateBrowsing_70.png', 142], ['VisualElements_150.png', 300], ['VisualElements_70.png', 142]]) write(name, png(composition(s, s, { scale: 0.7 }), s));
icns('firefox.icns');
icns('document.icns');
icns('disk.icns');

// About dialog and internal pages.
for (const [name, s] of [['content/about-logo.png', 192], ['content/about-logo@2x.png', 384], ['content/about-logo-private.png', 192], ['content/about-logo-private@2x.png', 384]]) write(name, icon(s));
write('content/about-logo.svg', logo);
write('content/about.png', png(composition(300, 236, { scale: 0.62 }), 300));
const wordmark = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><text x="0" y="${h * 0.8}" font-family="Inter, Helvetica, Arial, sans-serif" font-weight="700" font-size="${h * 0.95}" fill="context-fill">Velo</text></svg>`;
write('content/about-wordmark.svg', wordmark(220, 99));
write('content/firefox-wordmark.svg', wordmark(220, 99));
write('content/document_pdf.svg', logo);

// Windows tiles (MSIX).
const msix = [
  ['Square44x44Logo.altform-unplated_targetsize-256.png', 256, 256], ['Square44x44Logo.targetsize-256.png', 256, 256],
  ['Square44x44Logo.altform-lightunplated_targetsize-256.png', 256, 256], ['Square44x44Logo.scale-200.png', 88, 88],
  ['Document44x44.png', 44, 44], ['StoreLogo.scale-200.png', 100, 100], ['SmallTile.scale-200.png', 142, 142],
  ['MedTile.scale-200.png', 300, 300], ['Square150x150Logo.scale-200.png', 300, 300], ['LargeTile.scale-200.png', 620, 620],
  ['Wide310x150Logo.scale-200.png', 620, 300],
];
for (const [name, w, h] of msix) write(`msix/Assets/${name}`, png(composition(w, h, { scale: w === h ? 0.8 : 0.6 }), w));

// Installer (NSIS bitmaps, the stub installer's background) and the macOS disk image's background.
// NSIS wants 24-bit bitmaps (BMP3, no alpha).
const header = png(composition(150, 57, { scale: 0.7, background: '#ffffff', wordmark: true, textColor: DEEP }), 150);
convert(header, 'wizHeader.bmp', ['-background', 'white', '-flatten', '-type', 'TrueColor'], 'BMP3:');
convert(header, 'wizHeaderRTL.bmp', ['-background', 'white', '-flatten', '-type', 'TrueColor'], 'BMP3:');
convert(png(composition(164, 314, { scale: 0.3, background: BLUE }), 164), 'wizWatermark.bmp', ['-background', BLUE, '-flatten', '-type', 'TrueColor'], 'BMP3:');
convert(png(composition(1344, 822, { scale: 0.22, background: BLUE, wordmark: true }), 1344), 'stubinstaller/bgstub.jpg', ['-quality', '90']);
const dmg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="880"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6fd"/><stop offset="1" stop-color="#dfe5f8"/></linearGradient></defs><rect width="1440" height="880" fill="url(#g)"/><path d="M640 440 h160 m-40 -40 l40 40 l-40 40" stroke="${BLUE}" stroke-width="14" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/></svg>`;
write('background.png', png(dmg, 1440));

// The asset catalog's sources (compiled to Assets.car on a Mac): AppIcon in every macOS size.
const appicon = [16, 32, 128, 256, 512].flatMap((s) => [[s, 1], [s, 2]]);
const images = appicon.map(([s, k]) => {
  const filename = `icon_${s}x${s}${k === 2 ? '@2x' : ''}.png`;
  write(`appicon/Velo.xcassets/AppIcon.appiconset/${filename}`, icon(s * k));
  return { idiom: 'mac', size: `${s}x${s}`, scale: `${k}x`, filename };
});
write('appicon/Velo.xcassets/AppIcon.appiconset/Contents.json', JSON.stringify({ images, info: { version: 1, author: 'velo' } }, null, 2));
write('appicon/Velo.xcassets/Contents.json', JSON.stringify({ info: { version: 1, author: 'velo' } }, null, 2));

rmSync(tmp, { recursive: true, force: true });
console.log(`Velo branding written to ${OUT}`);
