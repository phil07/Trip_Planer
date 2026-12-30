// Erzeugt Trip-Planer/i18n/dicts.js (de), en.js und ja.js aus i18n/de.json, en.json und ja.json.
// Die JSON-Dateien sind die Quelle; dicts.js ist ein klassisches Skript, das vor app.js lädt, damit t()
// schon beim ersten Bildaufbau (und offline) synchron alle Texte hat. Nach jeder Änderung an den JSON-Dateien:
//   node scripts/build-i18n.mjs
// tests/i18n.test.mjs prüft, dass dicts.js zum Stand der JSON-Dateien passt.
import { readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../Trip-Planer/i18n/', import.meta.url);
export const LANGS = ['de', 'en', 'ja'];

// de.json → dicts.js (immer geladen: Standard und Rückfall), jede andere Sprache → eigene Datei (en.js, ja.js),
// die boot.js nur bei gewählter Sprache bzw. core/i18n.js beim Umschalten lädt.
export const fileOf = (lang) => (lang === 'de' ? 'dicts.js' : `${lang}.js`);
export function renderDicts(lang = 'de') {
  const dict = JSON.parse(readFileSync(new URL(`${lang}.json`, dir), 'utf8'));
  return (
    `// Generiert von scripts/build-i18n.mjs aus ${lang}.json – nicht von Hand ändern.\n` +
    `(self.I18N_DICTS ||= {}).${lang} = ${JSON.stringify(dict)};\n`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const l of LANGS) writeFileSync(new URL(fileOf(l), dir), renderDicts(l));
  console.log(`i18n: ${LANGS.map(fileOf).join(', ')} geschrieben`);
}
