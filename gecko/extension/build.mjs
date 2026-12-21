// Builds Velo's built-in extension into gecko/extension/dist: the pages bundled with esbuild from
// gecko/extension/src and the shared code of the Electron Velo (src/), plus the static files.
//   node gecko/extension/build.mjs            (after npm ci in gecko/extension)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const dist = join(here, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: ['panel', 'settings', 'background', 'cosmetics', 'newtab', 'search', 'blocked'].map((n) => join(here, 'src', `${n}.ts`)),
  outdir: dist,
  bundle: true,
  format: 'esm',
  target: 'firefox140',
  // The shared code finds its packages (lucide and others) in this folder's node_modules.
  nodePaths: [join(here, 'node_modules')],
  legalComments: 'none',
  logLevel: 'warning',
});

// The version is Velo's own (gecko/VERSION).
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
manifest.version = readFileSync(join(here, '..', 'VERSION'), 'utf8').trim();
writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2));

cpSync(join(here, 'static'), dist, { recursive: true });
cpSync(join(repo, 'src', 'renderer', 'styles.css'), join(dist, 'styles.css'));
cpSync(join(repo, 'src', 'renderer', 'fonts'), join(dist, 'fonts'), { recursive: true });
// The Electron Velo's new tab page: its fonts come from velo://assets there, from the extension here;
// its script is a module (top-level await in src/newtab.ts). The same for the unified search.
const pages = join(repo, 'src', 'pages');
writeFileSync(join(dist, 'page.css'), readFileSync(join(pages, 'shared', 'page.css'), 'utf8').replaceAll('velo://assets/fonts/', 'fonts/'));
cpSync(join(pages, 'newtab', 'newtab.css'), join(dist, 'newtab.css'));
cpSync(join(pages, 'settings', 'settings.css'), join(dist, 'settings.css'));
cpSync(join(pages, 'search', 'search.css'), join(dist, 'search.css'));
cpSync(join(pages, 'blocked', 'blocked.css'), join(dist, 'blocked.css'));
writeFileSync(join(dist, 'blocked.html'), readFileSync(join(pages, 'blocked', 'index.html'), 'utf8').replace('<script src="blocked.js"></script>', '<script type="module" src="blocked.js"></script>'));
writeFileSync(join(dist, 'search.html'), readFileSync(join(pages, 'search', 'index.html'), 'utf8').replace('<script src="search.js"></script>', '<script type="module" src="search.js"></script>'));
writeFileSync(join(dist, 'newtab.html'), readFileSync(join(pages, 'newtab', 'index.html'), 'utf8').replace('<script src="newtab.js"></script>', '<script type="module" src="newtab.js"></script>'));
cpSync(join(repo, 'gecko', 'branding', 'velo', 'default32.png'), join(dist, 'icon-32.png'));
cpSync(join(repo, 'gecko', 'branding', 'velo', 'default64.png'), join(dist, 'icon-64.png'));
console.log(`Velo extension ${manifest.version} built in ${dist}`);
