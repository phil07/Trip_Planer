// Build für PWA und Android-App: kopiert Trip-Planer/ nach dist/ und verkleinert dabei
// JavaScript und CSS mit esbuild. Kein Bündeln – jede Datei bleibt ein klassisches Skript
// mit denselben globalen Namen (data-click="…" in handlers.js ruft sie über den Namen auf;
// esbuild benennt globale Namen in Dateien ohne import/export nicht um).
// Ausgenommen: vendor/ (schon verkleinert) und version.js (die Veröffentlichung liest die Version daraus).
import { transform } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SRC = path.join(ROOT, 'Trip-Planer'),
  OUT = path.join(ROOT, 'dist');
const SKIP = new Set(['version.js']);

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true, filter: (s) => !/[\\/](graft|\.DS_Store)$/.test(s) });

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name),
      rel = path.relative(OUT, f).split(path.sep).join('/');
    if (e.isDirectory()) {
      if (rel !== 'vendor') walk(f);
    } else if (/\.(js|css)$/.test(e.name) && !SKIP.has(rel)) files.push([f, rel]);
  }
})(OUT);

let before = 0,
  after = 0;
for (const [f, rel] of files) {
  const src = fs.readFileSync(f, 'utf8');
  // Sicherheitsnetz: ein Skript darf nicht plötzlich zum Modul werden (dann würden globale Namen umbenannt)
  if (rel.endsWith('.js') && /^\s*(import|export)\s/m.test(src))
    throw new Error(`${rel}: ES-Modul – globale Namen würden umbenannt`);
  const { code } = await transform(src, {
    loader: rel.endsWith('.css') ? 'css' : 'js',
    minify: true,
    legalComments: 'none',
    charset: 'utf8',
    sourcefile: rel,
  });
  fs.writeFileSync(f, code);
  before += src.length;
  after += code.length;
}
const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(`dist/: ${files.length} Dateien verkleinert, ${kb(before)} → ${kb(after)}`);
