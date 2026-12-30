// Tests für core/i18n.js und die Wörterbücher unter Trip-Planer/i18n/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, runFiles } from './helpers.mjs';
import { renderDicts } from '../scripts/build-i18n.mjs';

const de = JSON.parse(read('i18n/de.json'));
const en = JSON.parse(read('i18n/en.json'));
const ja = JSON.parse(read('i18n/ja.json'));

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

test('i18n: Deutsch, Englisch und Japanisch haben dieselben Schlüssel und Platzhalter', () => {
  const holders = (v) => [...new Set(v.match(/\{\w+\}/g) || [])].sort();
  const src = new Map(leaves(de));
  for (const [lang, dict] of Object.entries({ en, ja })) {
    assert.deepEqual(leaves(dict).map(([k]) => k).sort(), [...src.keys()].sort(), lang); // prettier-ignore
    for (const [k, v] of leaves(dict)) {
      // Mehrzahl-Endungen gibt es im Japanischen nicht
      if (!(lang === 'ja' && k.startsWith('app.plural.')))
        assert.ok(v.trim(), `leere Übersetzung (${lang}): ${k}`);
      assert.deepEqual(holders(v), holders(src.get(k)), `${lang}: ${k}`);
    }
  }
});
test('i18n: im Japanischen steht kein deutscher Text', () => {
  for (const [k, v] of leaves(ja))
    if (k !== 'app.language.de')
      assert.doesNotMatch(v, /[äöüßÄÖÜ]|\b(und|der|die|das|nicht|bitte)\b/, `${k}: ${v}`);
});

// boot.js legt die Sprache fest, bevor gezeichnet wird
function boot(storage) {
  const wrote = [];
  const doc = { documentElement: { classList: { add() {}, remove() {} }, setAttribute() {}, style: { setProperty() {} } }, write: (x) => wrote.push(x), addEventListener() {} }; // prettier-ignore
  const keys = () => Object.keys(storage);
  const localStorage = { getItem: (k) => storage[k] ?? null, setItem: (k, v) => (storage[k] = String(v)), key: (i) => keys()[i], get length() { return keys().length; } }; // prettier-ignore
  const window = { addEventListener() {}, innerHeight: 800 };
  runFiles(['boot.js'], '', { window, document: doc, localStorage, requestAnimationFrame() {}, setTimeout() {} }); // prettier-ignore
  return { lang: storage.tp_lang, html: doc.documentElement.lang, wrote: wrote.join() };
}
test('Sprache beim Start: neue Nutzer Englisch, wer die App schon hat, behält Deutsch', () => {
  assert.deepEqual(boot({}), { lang: 'en', html: 'en', wrote: '<script src="i18n/en.js" defer></script>' }); // prettier-ignore
  assert.deepEqual(boot({ tp_places: '[]' }), { lang: 'de', html: 'de', wrote: '' });
  assert.equal(boot({ tp_places: '[]', tp_lang: 'en' }).lang, 'en');
  const j = boot({ tp_lang: 'ja' });
  assert.equal(j.html, 'ja');
  assert.match(j.wrote, /i18n\/ja\.js/);
  assert.equal(boot({ fremd: '1' }).lang, 'en'); // Daten anderer Seiten zählen nicht
});

test('i18n: i18n/dicts.js und en.js passen zu den JSON-Dateien (sonst: node scripts/build-i18n.mjs)', () => {
  assert.equal(read('i18n/dicts.js'), renderDicts());
  assert.equal(read('i18n/en.js'), renderDicts('en'));
  assert.equal(read('i18n/ja.js'), renderDicts('ja'));
});

test('i18n: mit dicts.js stehen die Texte sofort bereit, _t ist ein Alias von t', () => {
  const { ctx } = runFiles(['i18n/dicts.js', 'i18n/en.js', 'core/i18n.js'], '__out = { t, _t };', {
    __out: null,
    self: {},
    localStorage: { getItem: () => 'en', setItem() {} },
  });
  assert.equal(ctx.__out.t('app.language.label'), 'Language');
  assert.equal(ctx.__out._t('todos.new'), 'New task');
});

test('i18n: alle html.*-Texte stehen so im Markup von index.html', () => {
  const html = read('index.html').replace(/&#10;/g, ' ').replace(/\s+/g, ' ');
  const esc = (s) => s.replace(/&/g, '&amp;');
  for (const [k, v] of leaves(de.html)) {
    const n = v.replace(/\s+/g, ' ').trim();
    assert.ok(html.includes(n) || html.includes(esc(n)), `${k} fehlt in index.html: ${n}`);
  }
});

test('i18n: ohne boot.js gilt Deutsch, t() liefert den deutschen Text', () => {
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

// ── Mini-DOM für applyI18n/setLanguage: Elemente mit Attributen, Textknoten, TreeWalker, closest ──
function el(tag, attrs = {}, ...kids) {
  const e = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    children: [],
    parentElement: null,
    dataset: {},
    classList: {
      _s: new Set(),
      toggle(c, on) {
        on ? this._s.add(c) : this._s.delete(c);
      },
    },
    getAttribute: (a) => (a in e.attrs ? e.attrs[a] : null),
    setAttribute: (a, v) => {
      e.attrs[a] = String(v);
    },
    closest(sel) {
      for (let x = e; x; x = x.parentElement) {
        if (x.attrs.translate === 'no' && sel.includes('translate')) return x;
        if (['SCRIPT', 'STYLE'].includes(x.tagName)) return x;
      }
      return null;
    },
    querySelectorAll(sel) {
      const names = [...sel.matchAll(/\[([\w-]+)\]/g)].map((m) => m[1]);
      const out = [];
      const walk = (x) =>
        x.children.forEach((c) => {
          if (c.tagName) {
            if (names.some((n) => n in c.attrs)) out.push(c);
            walk(c);
          }
        });
      walk(e);
      return out;
    },
  };
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) e.dataset[k.slice(5)] = v;
  for (const k of kids) {
    const n = typeof k === 'string' ? { nodeValue: k } : k;
    n.parentElement = e;
    e.children.push(n);
  }
  return e;
}
function makeDoc(body) {
  const listeners = {};
  return {
    body,
    readyState: 'complete',
    documentElement: { lang: 'de' },
    events: [],
    addEventListener: (n, f) => (listeners[n] = f),
    dispatchEvent(ev) {
      this.events.push(ev);
    },
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    createTreeWalker(root) {
      const texts = [];
      const walk = (x) => x.children.forEach((c) => (c.tagName ? walk(c) : texts.push(c)));
      walk(root);
      let i = -1;
      return { nextNode: () => texts[++i] || null };
    },
  };
}
const loadWithDom = (body, storage = {}) => {
  const store = { ...storage };
  const document = makeDoc(body);
  const { ctx } = runFiles(
    ['core/i18n.js'],
    '__out = { setLanguage, applyI18n, getLanguage, i18nDicts, i18nReady };',
    {
      __out: null,
      document,
      localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
      CustomEvent: class {
        constructor(type, init) {
          this.type = type;
          this.detail = init?.detail;
        }
      },
      fetch: (url) =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve(url.endsWith('en.json') ? en : de),
        }),
    },
  );
  return { ...ctx.__out, document, store };
};

test('i18n: Sprachwechsel übersetzt Markup-Texte und Attribute und stellt sie wieder her', async () => {
  const input = el('input', { placeholder: 'z. B. Zugticket, Museum', 'aria-label': 'Betrag' });
  const keep = el('span', { translate: 'no' }, 'Deutsch');
  const free = el('p', {}, 'Freitext bleibt');
  const label = el('label', {}, '\n   Speichern  ');
  const body = el('div', {}, label, input, keep, free);
  const { setLanguage, i18nReady, document, store } = loadWithDom(body);
  await i18nReady;
  assert.equal(label.children[0].nodeValue, '\n   Speichern  ');
  await setLanguage('en');
  assert.equal(label.children[0].nodeValue, '\n   Save  '); // Leerraum ringsum bleibt
  assert.equal(input.getAttribute('placeholder'), 'e.g. train ticket, museum');
  assert.equal(input.getAttribute('aria-label'), 'Amount');
  assert.equal(keep.children[0].nodeValue, 'Deutsch'); // translate="no"
  assert.equal(free.children[0].nodeValue, 'Freitext bleibt'); // nicht im Wörterbuch
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(store.tp_lang, 'en');
  assert.equal(document.events.at(-1).type, 'tp:langchange');
  assert.equal(document.events.at(-1).detail.lang, 'en');
  await setLanguage('de');
  assert.equal(label.children[0].nodeValue, '\n   Speichern  ');
  assert.equal(input.getAttribute('placeholder'), 'z. B. Zugticket, Museum');
});

test('i18n: von der App inzwischen neu gesetzte Texte werden beim Zurückschalten nicht überschrieben', async () => {
  const status = el('span', {}, 'Nicht verbunden');
  const { setLanguage, i18nReady } = loadWithDom(el('div', {}, status));
  await i18nReady;
  await setLanguage('en');
  assert.equal(status.children[0].nodeValue, 'Not connected');
  status.children[0].nodeValue = 'Verbunden als Anna'; // App setzt neuen Stand
  await setLanguage('de');
  assert.equal(status.children[0].nodeValue, 'Verbunden als Anna');
});

test('i18n: unbekannte Sprache fällt auf Deutsch zurück, Schalter zeigt die aktive Sprache', async () => {
  const bDe = el('button', { 'data-lang': 'de' });
  const bEn = el('button', { 'data-lang': 'en' });
  const { setLanguage, getLanguage, i18nReady } = loadWithDom(el('div', {}, bDe, bEn), {
    tp_lang: 'en',
  });
  await i18nReady;
  assert.equal(getLanguage(), 'en');
  assert.equal(bEn.getAttribute('aria-pressed'), 'true');
  assert.equal(bDe.getAttribute('aria-pressed'), 'false');
  assert.equal(await setLanguage('fr'), 'de');
  assert.equal(bDe.getAttribute('aria-pressed'), 'true');
  assert.ok(bDe.classList._s.has('active'));
});

test('i18n: Wörterbuch nicht ladbar → Schlüssel bzw. deutscher Rückfall, kein Absturz', async () => {
  const { ctx } = runFiles(['core/i18n.js'], '__out = { t, i18nLoad };', {
    __out: null,
    fetch: () => Promise.resolve({ ok: false }),
  });
  assert.deepEqual({ ...(await ctx.__out.i18nLoad('en')) }, {});
  assert.equal(ctx.__out.t('app.language.label'), 'app.language.label');
});

test('i18n: jeder _t()-Schlüssel aus app.js steht in de.json', () => {
  const src = read('app.js');
  const have = new Set(leaves(de).map(([k]) => k));
  const used = [...src.matchAll(/'(app\.[\w.]+)'/g)].map((m) => m[1]);
  assert.ok(used.length > 400);
  assert.deepEqual(
    [...new Set(used)].filter((k) => !have.has(k)),
    [],
  );
});

test('i18n: jeder _t()-Schlüssel aus sync.js, pwa.js und den Feature-Modulen steht in de.json', () => {
  const have = new Set(leaves(de).map(([k]) => k));
  const files = {
    'sync.js': 'sync',
    'pwa.js': 'pwa',
    ...Object.fromEntries(
      [
        'bookingread',
        'calendar',
        'documents',
        'emergency',
        'journalplus',
        'offline',
        'openinghours',
        'poisheet',
        'reminders',
        'share',
        'splitcosts',
        'taxicard',
        'transit',
        'vault',
        'weather',
      ].map((n) => [`features/${n}.js`, n]),
    ),
  };
  const missing = [];
  for (const [file, ns] of Object.entries(files)) {
    const src = read(file);
    const used = [...src.matchAll(new RegExp(`'((?:${ns}|app)\\.[\\w.]+)'`, 'g'))].map((m) => m[1]);
    assert.ok(used.length > 5, file);
    for (const k of new Set(used)) if (!have.has(k)) missing.push(`${file}: ${k}`);
  }
  assert.deepEqual(missing, []);
});

test('i18n: Deutsch und Englisch haben dieselben Platzhalter', () => {
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  const enMap = new Map(leaves(en));
  const diff = leaves(de)
    .filter(([k]) => !k.startsWith('app.plural.'))
    .filter(([k, v]) => ph(v) !== ph(enMap.get(k) || ''))
    .map(([k]) => k);
  assert.deepEqual(diff, []);
});

test('i18n: jeder Rechtstext hat eine englische Fassung mit gleichem Aufbau und Verweis auf die deutsche', () => {
  const pairs = {
    'datenschutz.html': 'privacy.html',
    'nutzungsbedingungen.html': 'terms.html',
    'impressum.html': 'legal-notice.html',
  };
  const count = (s, re) => (s.match(re) || []).length;
  for (const [deFile, enFile] of Object.entries(pairs)) {
    const deHtml = read(deFile),
      enHtml = read(enFile);
    assert.match(enHtml, /<html lang="en">/, enFile);
    assert.equal(count(enHtml, /<h2>/g), count(deHtml, /<h2>/g), `${enFile}: Abschnitte`);
    assert.equal(count(enHtml, /<li>/g), count(deHtml, /<li>/g), `${enFile}: Listenpunkte`);
    // Die englische Fassung verweist auf die verbindliche deutsche und umgekehrt
    assert.ok(enHtml.includes(`href="${deFile}"`), `${enFile} → ${deFile}`);
    assert.ok(deHtml.includes(`href="${enFile}"`), `${deFile} → ${enFile}`);
    assert.match(enHtml, /Only the[\s\S]*?legally binding/, enFile);
    // gleicher Stand, gleiche Kontaktadresse
    const day = /Stand: (\d+)\. Dezember 2026/.exec(deHtml)?.[1];
    assert.ok(day && enHtml.includes(`Last updated: ${day} December 2026`), enFile);
    assert.ok(read(enFile.replace('.html', '-ja.html')).includes(`2026年12月${day}日`), enFile);
    for (const m of deHtml.match(/mailto:[^"]+/g)) assert.ok(enHtml.includes(m), enFile);
    // Links aus der englischen Fassung zeigen auf vorhandene Seiten
    for (const [, href] of enHtml.matchAll(/href="([\w-]+\.html)"/g)) assert.ok(read(href), href);
  }
});
