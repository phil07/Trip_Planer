// Unit-Tests: Skripte erst bei Bedarf laden (core/lazy.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../Trip-Planer/core/lazy.js', import.meta.url), 'utf8');

function setup() {
  const added = [];
  const window = {};
  const document = {
    createElement: () => ({ remove() {} }),
    head: { appendChild: (s) => added.push(s) },
  };
  vm.runInNewContext(src, { window, document, console: { error() {} } });
  return { window, added };
}

test('loadScriptOnce: setzt Adresse, SRI und crossorigin', async () => {
  const { window, added } = setup();
  const p = window.loadScriptOnce('https://x/a.js', 'sha384-abc');
  assert.equal(added[0].src, 'https://x/a.js');
  assert.equal(added[0].integrity, 'sha384-abc');
  assert.equal(added[0].crossOrigin, 'anonymous');
  added[0].onload();
  await p;
});

test('loadScriptOnce: zweiter Aufruf lädt nicht erneut', async () => {
  const { window, added } = setup();
  const a = window.loadScriptOnce('https://x/a.js');
  const b = window.loadScriptOnce('https://x/a.js');
  assert.equal(a, b);
  assert.equal(added.length, 1);
  added[0].onload();
  await a;
});

test('loadScriptOnce: Fehler wird abgelehnt und spätere Versuche laden neu', async () => {
  const { window, added } = setup();
  const a = window.loadScriptOnce('https://x/a.js');
  added[0].onerror();
  await assert.rejects(a, /https:\/\/x\/a\.js/);
  const b = window.loadScriptOnce('https://x/a.js');
  assert.equal(added.length, 2);
  added[1].onload();
  await b;
});
