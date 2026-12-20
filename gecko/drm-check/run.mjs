// Phase 1 of the move to Gecko: does a Firefox-based browser that is not Firefox get Widevine and play
// protected video? Starts Firefox with a fresh profile that presents itself to Mozilla's component
// server as the "velo" distribution, opens page.html and reports the result.
//
//   node gecko/drm-check/run.mjs <path to the firefox executable> [screenshot.png]
//
// Run npm ci in this folder first.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const executablePath = process.argv[2];
const screenshot = process.argv[3];
if (!executablePath) {
  console.error('usage: node run.mjs <firefox executable> [screenshot.png]');
  process.exit(2);
}

const files = {
  '/': [join(here, 'page.html'), 'text/html; charset=utf-8'],
  '/shaka-player.compiled.js': [require.resolve('shaka-player/dist/shaka-player.compiled.js'), 'text/javascript'],
};
const server = createServer(async (req, res) => {
  const file = files[req.url];
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file[1] }).end(await readFile(file[0]));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

// The component server address, with our own distribution name in place of Firefox's: what a Velo build would send.
const GMP_URL = 'https://aus5.mozilla.org/update/3/GMP/%VERSION%/%BUILD_ID%/%BUILD_TARGET%/%LOCALE%/%CHANNEL%/%OS_VERSION%/velo/1.0/update.xml';
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath,
  headless: false,
  extraPrefsFirefox: {
    'media.eme.enabled': true,
    'media.gmp-manager.updateEnabled': true,
    // A Velo build asks for it as "velo" by itself (gecko/build/velo-prefs.js); Firefox is told to here.
    ...(process.env.VELO_BRANDED === '1' ? {} : { 'media.gmp-manager.url': GMP_URL }),
    'media.gmp-widevinecdm.visible': true,
    'media.gmp-widevinecdm.enabled': true,
    'media.gmp-provider.enabled': true,
    'media.autoplay.default': 0,
  },
});
let result = null;
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for (let i = 0; i < 200 && !result; i++) {
    result = await page.evaluate(() => window.result);
    if (!result) await new Promise((r) => setTimeout(r, 1000));
  }
  if (screenshot) await page.screenshot({ path: screenshot });
} finally {
  await browser.close();
  server.close();
}
result ??= { ok: false, step: 'timeout', detail: 'no answer in 200 s' };
console.log(JSON.stringify({ firefox: executablePath, platform: process.platform, arch: process.arch, ...result }));
process.exit(result.ok ? 0 : 1);
