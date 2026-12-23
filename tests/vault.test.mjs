// Tests für features/vault.js: Passwortstärke und Backup-Container.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadFeature } from './helpers.mjs';

// Speicher wie IndexedDB (ein Objektspeicher mit keyPath „id“)
function fakeIdb() {
  const data = new Map();
  return {
    data,
    open() {
      const r = {};
      queueMicrotask(() => {
        r.result = {
          close() {},
          transaction() {
            const tx = {
              objectStore: () => ({
                get: (k) => ({ result: data.get(k) }),
                put: (v) => (data.set(v.id, v), {}),
                delete: (k) => (data.delete(k), {}),
              }),
            };
            setTimeout(() => tx.oncomplete(), 0);
            return tx;
          },
        };
        r.onsuccess();
      });
      return r;
    },
  };
}
function vault() {
  const idb = fakeIdb();
  const g = { crypto: webcrypto, Blob, TextEncoder, TextDecoder, Uint8Array, DataView, ArrayBuffer, btoa, atob, setTimeout, clearTimeout, indexedDB: idb, document: { addEventListener() {} } }; // prettier-ignore
  const { win } = loadFeature('vault', [], g);
  win.crypto = webcrypto;
  win.indexedDB = idb;
  return Object.assign(win.tripVault, { idb });
}
const V = vault();
const code = async (p) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e.code || e.message;
  }
};
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
// Erzeugt mit der App v490 (Format TPBK1, Tresor v2) – dürfen nie unlesbar werden
const old = (f) => readFileSync(new URL(`./fixtures/vault/${f}`, import.meta.url));

test('Passwortstärke: Naheliegendes ist schwach, Merksatz und Zufall sind stark', () => {
  for (const pw of [
    'passwort',
    'japan2026!',
    'Sommer2026!',
    '12345678',
    'qwertz123',
    'aaaaaaaaaaaaaaaa',
    'Geheim-Passwort',
    'abababababab',
    'kurz',
    'k7#Q',
  ])
    // prettier-ignore
    assert.equal(V.strength(pw), 1, pw);
  for (const pw of ['korrekt pferd batterie heftklammer', 'k7#Qz9!mLp2$', 'vT4mXw9LrK2nBz'])
    assert.equal(V.strength(pw), 3, pw);
  assert.equal(V.strength('Regenschirm-Tasse7'), 2);
  assert.equal(V.strength(''), 0);
});

test('Altes Backup TPBK1 lässt sich weiter öffnen', async () => {
  const u = new Uint8Array(old('backup-v490.tpbackup'));
  assert.equal(Buffer.from(u.subarray(0, 5)).toString(), 'TPBK1');
  assert.equal(V.isBackup(u), true);
  const r = await V.openBackup('altes-backup-passwort', u);
  assert.equal(r.payload.label, 'Testreise');
  assert.equal(r.docs[0].title, 'Testdokument');
  assert.equal(await r.docs[0].blob.text(), 'Inhalt');
  assert.equal(await code(V.openBackup('falsch', u)), 'bad-key');
});

test('Alter Tresor lässt sich mit und ohne Rundenangabe entsperren', async () => {
  const meta = JSON.parse(old('tresor-v490.json'));
  assert.equal(meta.iter, 600000);
  const v = vault();
  await v.unlock('altes-sync-passwort', meta);
  assert.deepEqual({ ...(await v.decryptJson(meta.probe)) }, { hallo: 'Welt' });
  const { iter, ...ohne } = meta;
  assert.ok(iter);
  assert.equal(await code(vault().unlock('altes-sync-passwort', ohne)), 'ok');
  assert.equal(await code(vault().unlock('falsch', meta)), 'bad-key');
  // Zu wenige oder absurd viele Runden werden abgelehnt statt still benutzt
  for (const n of [1000, 599999, 5e9, '600000', 600000.5])
    assert.equal(await code(vault().unlock('altes-sync-passwort', { ...meta, iter: n })), 'corrupt', n); // prettier-ignore
});

test('Neues Backup TPBK2: Rundenzahl steht in der Datei, Kopf ist abgesichert', async () => {
  const doc = {
    id: 'd1',
    title: 'Pass',
    cat: 'x',
    kind: 'file',
    created: 1,
    blob: new Blob(['abc']),
  };
  const u = await bytesOf(await V.buildBackup('neues-passwort', { label: 'Neu' }, [doc], []));
  assert.equal(Buffer.from(u.subarray(0, 5)).toString(), 'TPBK2');
  assert.equal(new DataView(u.buffer).getUint32(5), 600000);
  assert.equal(Buffer.from(u).includes('Pass'), false);
  const r = await V.openBackup('neues-passwort', u);
  assert.equal(r.payload.label, 'Neu');
  assert.equal(await r.docs[0].blob.text(), 'abc');
  assert.equal(await code(V.openBackup('falsch', u)), 'bad-key');
  const with_ = (f) => {
    const c = u.slice();
    f(c, new DataView(c.buffer));
    return code(V.openBackup('neues-passwort', c));
  };
  assert.equal(await with_((c, d) => d.setUint32(5, 1000)), 'corrupt', 'zu wenige Runden');
  assert.equal(await with_((c, d) => d.setUint32(5, 4e9)), 'corrupt', 'absurd viele Runden');
  assert.equal(await with_((c, d) => d.setUint32(5, 600001)), 'bad-key');
  assert.equal(await with_((c) => (c[10] ^= 1)), 'bad-key', 'Salt verändert');
  assert.equal(await with_((c) => (c[c.length - 1] ^= 1)), 'bad-key', 'Inhalt verändert');
  // Als TPBK1 umetikettiert: darf sich nicht öffnen lassen
  assert.equal(await with_((c) => (c[4] = 0x31)), 'bad-key');
});

test('Dateien aus einer späteren Version mit mehr Runden bleiben lesbar', async () => {
  // Container von Hand mit 700.000 Runden gebaut, unabhängig vom Code der App
  const te = new TextEncoder();
  const { subtle } = webcrypto;
  const key = async (salt) =>
    subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 700000, hash: 'SHA-256' }, await subtle.importKey('raw', te.encode('später'), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt']); // prettier-ignore
  const head = te.encode('{"label":"Später","docCount":0}');
  const header = Buffer.concat([Buffer.from('TPBK2'), Buffer.alloc(4), Buffer.alloc(16, 7)]);
  header.writeUInt32BE(700000, 5);
  const plain = Buffer.concat([Buffer.alloc(4), head]);
  plain.writeUInt32BE(head.length, 0);
  const iv = Buffer.alloc(12, 3);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, await key(header.subarray(9)), plain); // prettier-ignore
  const r = await V.openBackup('später', new Uint8Array(Buffer.concat([header, iv, Buffer.from(ct)]))); // prettier-ignore
  assert.equal(r.payload.label, 'Später');

  const salt = Buffer.alloc(16, 9);
  const check = await subtle.encrypt({ name: 'AES-GCM', iv }, await key(salt), te.encode('trip-planer-vault')); // prettier-ignore
  const b = (x) => Buffer.from(x).toString('base64');
  const meta = { app: 'trip-planer-vault', v: 2, iter: 700000, salt: b(salt), iv: b(iv), check: b(check) }; // prettier-ignore
  assert.equal(await code(vault().unlock('später', meta)), 'ok');
});
