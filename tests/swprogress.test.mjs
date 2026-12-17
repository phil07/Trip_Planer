import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Service Worker: Vorladen meldet je Datei den Stand an die Seiten
test('sw.js: precache meldet done/total und am Ende precache-done', async () => {
  const listeners = {};
  const posted = [];
  const cached = new Set();
  const cache = {
    add: async (req) => {
      if (/missing/.test(req.url)) throw new Error('404');
      cached.add(req.url);
    },
  };
  const ctx = {
    console,
    Request: class {
      constructor(u) {
        this.url = u;
      }
    },
    Date,
    Promise,
    Array,
    Math,
    Object,
    String,
    Set,
    URL,
    importScripts() {},
    self: {
      APP_VERSION: 'v-test',
      addEventListener: (t, f) => {
        listeners[t] = f;
      },
      skipWaiting() {},
      clients: { claim() {}, matchAll: async () => [{ postMessage: (m) => posted.push(m) }] },
    },
    caches: { open: async () => cache, keys: async () => [] },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../Trip-Planer/sw.js', import.meta.url), 'utf8'), ctx);
  let work;
  listeners.install({
    waitUntil: (p) => {
      work = p;
    },
  });
  await work;
  const progress = posted.filter((m) => m.type === 'precache-progress');
  assert.equal(progress[0].done, 0);
  assert.equal(progress.at(-1).done, progress.at(-1).total);
  assert.equal(progress.length, progress.at(-1).total + 1, 'eine Meldung je Datei plus Start');
  assert.equal(posted.at(-1).type, 'precache-done');
  assert.ok(cached.size > 50, 'alle Dateien werden vorgeladen');
});
