// ESLint (Flat Config). Die App unter Trip-Planer/ besteht aus klassischen Skripten, die sich
// globale Namen teilen (index.html lädt sie nacheinander, handlers.js ruft Funktionen über
// data-click="…" beim Namen auf). Damit no-undef trotzdem echte Tippfehler findet, sammelt diese
// Datei die obersten Deklarationen aller App-Skripte und meldet sie als gemeinsame Globals.
import js from '@eslint/js';
import globals from 'globals';
import prettier from 'eslint-config-prettier';
import * as espree from 'espree';
import fs from 'node:fs';
import path from 'node:path';

const APP = 'Trip-Planer';
const appScripts = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'vendor' && e.name !== 'graft') walk(f);
    } else if (e.name.endsWith('.js')) appScripts.push(f);
  }
})(APP);

const shared = {};
const names = (pat, out) => {
  if (!pat) return;
  if (pat.type === 'Identifier') out.push(pat.name);
  else if (pat.type === 'ObjectPattern')
    pat.properties.forEach((p) => names(p.type === 'RestElement' ? p.argument : p.value, out));
  else if (pat.type === 'ArrayPattern') pat.elements.forEach((e) => names(e, out));
  else if (pat.type === 'AssignmentPattern') names(pat.left, out);
  else if (pat.type === 'RestElement') names(pat.argument, out);
};
const onWindow = /\b(?:window|self|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
for (const f of appScripts) {
  const src = fs.readFileSync(f, 'utf8');
  const ast = espree.parse(src, { ecmaVersion: 2022, sourceType: 'script' });
  for (const n of ast.body) {
    const out = [];
    if (n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') out.push(n.id.name);
    else if (n.type === 'VariableDeclaration') n.declarations.forEach((d) => names(d.id, out));
    out.forEach((name) => (shared[name] = 'writable'));
  }
  for (const m of src.matchAll(onWindow)) shared[m[1]] = 'writable';
}
// Fremdbibliotheken aus Trip-Planer/vendor/
for (const name of ['L', 'Capacitor', 'google', 'gapi', 'pdfjsLib', 'Tesseract'])
  shared[name] = 'readonly';

const rules = {
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
  'no-console': 'off',
  'no-redeclare': ['error', { builtinGlobals: false }],
  // Leere catch-Blöcke sind bewusst „Fehler egal“ (z. B. localStorage im privaten Modus)
  'no-empty': ['error', { allowEmptyCatch: true }],
  // Steuerzeichen in Regex sind gewollt: sie bereinigen Eingaben (Dateinamen, ICS, PDF-Text)
  'no-control-regex': 'off',
  // Geschützte/ideografische Leerzeichen in Regex und Texten sind gewollt (Japanisch, PDF-Text)
  'no-irregular-whitespace': [
    'error',
    { skipRegExps: true, skipStrings: true, skipTemplates: true },
  ],
  // == null prüft bewusst auf null und undefined zugleich
  eqeqeq: ['error', 'smart'],
};

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'coverage/**',
      'Trip-Planer/i18n/dicts.js',
      'Trip-Planer/i18n/en.js',
      'Trip-Planer/i18n/ja.js',
      'android/**',
      '.wrangler/**',
      '.claude/**',
      '.agents/**',
      'puter_bridge/**',
      'docs/video/**',
      '**/*.min.js',
      `${APP}/vendor/**`,
      `${APP}/graft/**`,
    ],
  },
  js.configs.recommended,
  {
    files: [`${APP}/**/*.js`],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...globals.browser, ...shared },
    },
    rules,
  },
  {
    // Diese Dateien exportieren zusätzlich für die Node-Unit-Tests (typeof module !== 'undefined')
    files: [`${APP}/features/calendar.js`, `${APP}/features/splitcosts.js`],
    languageOptions: { globals: { module: 'readonly' } },
  },
  {
    files: [`${APP}/sw.js`, `${APP}/features/reminders-sw.js`],
    languageOptions: { globals: { ...globals.serviceworker, ...shared } },
  },
  {
    files: ['worker/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.serviceworker, ...globals.worker },
    },
    rules,
  },
  {
    files: ['native/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: globals.browser },
    rules,
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
    rules,
  },
  {
    // Browser-Tests: page.evaluate(() => …) läuft in der App und nutzt deren Globals
    files: ['tests/e2e/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser, ...shared } },
  },
  prettier,
];
