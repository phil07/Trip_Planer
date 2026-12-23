// Tests für features/vault.js: Passwortstärke und Backup-Container.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { loadFeature } from './helpers.mjs';

const { t: V } = loadFeature('vault', ['strength'], {
  crypto: webcrypto,
  Blob,
  TextEncoder,
  TextDecoder,
});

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
