// Unit-Tests: verschlüsselte Ablage eigener API-Schlüssel (core/secrets.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const src = readFileSync(new URL('../Trip-Planer/core/secrets.js', import.meta.url), 'utf8');

// Minimaler IndexedDB-Ersatz: eine Datenbank, ein Store, Schlüssel als Objektreferenz (wie ein CryptoKey).
function fakeIndexedDB(db = { data: new Map(), deleted: 0 }) {
  const request = (fn) => {
    const r = {};
    queueMicrotask(() => {
      try {
        r.result = fn();
        r.onsuccess?.();
      } catch (e) {
        r.error = e;
        r.onerror?.();
      }
    });
    return r;
  };
  return {
    db,
    open() {
      const r = {};
      queueMicrotask(() => {
        r.result = {
          createObjectStore() {},
          close() {},
          transaction: () => ({
            objectStore: () => ({
              get: (k) => request(() => db.data.get(k)),
              put: (v, k) => request(() => void db.data.set(k, v)),
            }),
          }),
        };
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
    deleteDatabase() {
      const r = {};
      queueMicrotask(() => {
        db.data.clear();
        db.deleted++;
        r.onsuccess?.();
      });
      return r;
    },
  };
}
function setup(store = {}, idb = fakeIndexedDB(), opts = {}) {
  const ls = {
    store,
    get length() {
      return Object.keys(store).length;
    },
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => void (store[k] = String(v)),
    removeItem: (k) => void delete store[k],
  };
  const warns = [];
  const ctx = {
    window: {},
    localStorage: ls,
    indexedDB: opts.noIdb ? undefined : idb,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    queueMicrotask,
    console: { warn: (...a) => warns.push(a.join(' ')), log() {} },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return { s: ctx.window.tpSecrets, ls, idb, warns };
}

test('Klartext wird beim Start verschlüsselt, gelesen wird weiter der Klartext', async () => {
  const { s, ls } = setup({ tp_google_key_user: 'MEIN-G', tp_ta_key: 'TA-1' });
  await s.ready;
  assert.equal(s.get('tp_google_key_user'), 'MEIN-G');
  assert.equal(s.get('tp_ta_key'), 'TA-1');
  for (const k of ['tp_google_key_user', 'tp_ta_key']) {
    assert.ok(ls.store[k].startsWith('enc1:'), k);
    assert.ok(!ls.store[k].includes('MEIN-G') && !ls.store[k].includes('TA-1'));
  }
});

test('Migration ist idempotent: zweiter Start entschlüsselt nur, ändert nichts', async () => {
  const idb = fakeIndexedDB();
  const first = setup({ tp_google_key_user: 'MEIN-G' }, idb);
  await first.s.ready;
  const stored = first.ls.store.tp_google_key_user;
  const second = setup({ tp_google_key_user: stored }, idb);
  await second.s.ready;
  assert.equal(second.ls.store.tp_google_key_user, stored, 'nicht erneut verschlüsselt');
  assert.equal(second.s.get('tp_google_key_user'), 'MEIN-G');
});

test('set verschlüsselt, leerer Wert löscht, unbekannte Namen werden abgelehnt', async () => {
  const { s, ls } = setup();
  await s.ready;
  await s.set('tp_mapbox_key_user', '  pk.x  ');
  assert.equal(s.get('tp_mapbox_key_user'), 'pk.x');
  assert.match(ls.store.tp_mapbox_key_user, /^enc1:/);
  await s.set('tp_mapbox_key_user', '');
  assert.equal(s.get('tp_mapbox_key_user'), '');
  assert.equal(ls.getItem('tp_mapbox_key_user'), null);
  await assert.rejects(s.set('tp_theme', 'x'));
});

test('Geheimtext ist an den Namen gebunden und der Wert streut (zufälliger IV)', async () => {
  const idb = fakeIndexedDB();
  const a = setup({}, idb);
  await a.s.ready;
  await a.s.set('tp_otm_key_user', 'GLEICH');
  await a.s.set('tp_yelp_key_user', 'GLEICH');
  assert.notEqual(a.ls.store.tp_otm_key_user, a.ls.store.tp_yelp_key_user);
  // Geheimtext unter anderem Namen eingeschmuggelt: nicht entschlüsselbar → leer statt falscher Wert
  const b = setup({ tp_geoapify_key_user: a.ls.store.tp_otm_key_user }, idb);
  await b.s.ready;
  assert.equal(b.s.get('tp_geoapify_key_user'), '');
  assert.ok(b.warns.length >= 1);
});

test('Schlüssel in IndexedDB weg: Wert unlesbar → leer, Geheimtext bleibt erhalten, Neueintrag möglich', async () => {
  const first = setup({ tp_google_key_user: 'MEIN-G' });
  await first.s.ready;
  const stored = first.ls.store.tp_google_key_user;
  const second = setup({ tp_google_key_user: stored }, fakeIndexedDB());
  await second.s.ready;
  assert.equal(second.s.get('tp_google_key_user'), '');
  assert.equal(second.ls.store.tp_google_key_user, stored, 'nichts gelöscht');
  await second.s.set('tp_google_key_user', 'NEU');
  assert.equal(second.s.get('tp_google_key_user'), 'NEU');
});

test('ohne IndexedDB: Wert bleibt im Klartext lesbar, eine Warnung, nichts geht verloren', async () => {
  const { s, ls, warns } = setup({ tp_google_key_user: 'MEIN-G' }, undefined, { noIdb: true });
  await s.ready;
  assert.equal(s.get('tp_google_key_user'), 'MEIN-G');
  assert.equal(ls.store.tp_google_key_user, 'MEIN-G');
  assert.equal(warns.length, 1);
  await s.set('tp_mapbox_key_user', 'pk.x');
  assert.equal(s.get('tp_mapbox_key_user'), 'pk.x');
});

test('wipe leert Cache und löscht den Schlüssel in IndexedDB', async () => {
  const { s, idb } = setup({ tp_google_key_user: 'MEIN-G' });
  await s.ready;
  assert.ok(idb.db.data.size > 0);
  await s.wipe();
  assert.equal(s.get('tp_google_key_user'), '');
  assert.equal(idb.db.data.size, 0);
});
