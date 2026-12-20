// Erzeugt Trip-Planer/i18n/dicts.js aus i18n/de.json und i18n/en.json.
// Die JSON-Dateien sind die Quelle; dicts.js ist ein klassisches Skript, das vor app.js lädt, damit t()
// schon beim ersten Bildaufbau (und offline) synchron alle Texte hat. Nach jeder Änderung an den JSON-Dateien:
//   node scripts/build-i18n.mjs
// tests/i18n.test.mjs prüft, dass dicts.js zum Stand der JSON-Dateien passt.
import { readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../Trip-Planer/i18n/', import.meta.url);
export const LANGS = ['de', 'en'];

export function renderDicts() {
  const dicts = {};
  for (const l of LANGS) dicts[l] = JSON.parse(readFileSync(new URL(`${l}.json`, dir), 'utf8'));
  return (
    '// Generiert von scripts/build-i18n.mjs aus de.json/en.json – nicht von Hand ändern.\n' +
    `self.I18N_DICTS = ${JSON.stringify(dicts)};\n`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL('dicts.js', dir), renderDicts());
  console.log('i18n/dicts.js geschrieben');
}
