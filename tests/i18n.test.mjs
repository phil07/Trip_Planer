// Tests für core/i18n.js und die Wörterbücher unter Trip-Planer/i18n/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, runFiles } from './helpers.mjs';

const de = JSON.parse(read('i18n/de.json'));
const en = JSON.parse(read('i18n/en.json'));

const leaves = (o, p = '') =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'string' ? [[`${p}${k}`, v]] : leaves(v, `${p}${k}.`),
  );

const loadI18n = (storage = {}) => {
  const { ctx } = runFiles(['core/i18n.js'], '__out = { t, getLanguage, i18nDicts, i18nLookup };', {
    __out: null,
    localStorage: { getItem: (k) => storage[k] ?? null, setItem() {} },
  });
  const o = ctx.__out;
  o.i18nDicts.de = de;
  o.i18nDicts.en = en;
  return o;
};

test('i18n: de.json und en.json haben dieselben Schlüssel', () => {
  const a = leaves(de).map(([k]) => k);
  const b = leaves(en).map(([k]) => k);
  assert.deepEqual([...b].sort(), [...a].sort());
  for (const [k, v] of leaves(en)) assert.ok(v.trim(), `leere Übersetzung: ${k}`);
});

test('i18n: alle html.*-Texte stehen so im Markup von index.html', () => {
  const html = read('index.html').replace(/&#10;/g, ' ').replace(/\s+/g, ' ');
  const esc = (s) => s.replace(/&/g, '&amp;');
  for (const [k, v] of leaves(de.html)) {
    const n = v.replace(/\s+/g, ' ').trim();
    assert.ok(html.includes(n) || html.includes(esc(n)), `${k} fehlt in index.html: ${n}`);
  }
});

test('i18n: Standard ist Deutsch, t() liefert den deutschen Text', () => {
  const { t, getLanguage } = loadI18n();
  assert.equal(getLanguage(), 'de');
  assert.equal(t('app.language.label'), 'Sprache');
});

test('i18n: gespeicherte Sprache wird übernommen, unbekannte ignoriert', () => {
  assert.equal(loadI18n({ tp_lang: 'en' }).getLanguage(), 'en');
  assert.equal(loadI18n({ tp_lang: 'xx' }).getLanguage(), 'de');
});

test('i18n: Englisch, Rückfall auf Deutsch, dann auf den Schlüssel', () => {
  const { t, i18nDicts } = loadI18n({ tp_lang: 'en' });
  assert.equal(t('app.language.label'), 'Language');
  i18nDicts.de = { only: { de: 'Nur deutsch' } };
  assert.equal(t('only.de'), 'Nur deutsch');
  assert.equal(t('gibt.es.nicht'), 'gibt.es.nicht');
  assert.equal(t('app.language'), 'app.language'); // Zwischenknoten ist kein Text
});

test('i18n: Platzhalter {name} werden ersetzt, unbekannte bleiben stehen', () => {
  const { t, i18nDicts } = loadI18n();
  i18nDicts.de = { x: { greet: 'Hallo {name}, {n} Tage – {offen}' } };
  assert.equal(t('x.greet', { name: 'Anna', n: 3 }), 'Hallo Anna, 3 Tage – {offen}');
});
