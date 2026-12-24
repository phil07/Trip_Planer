import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// proxy.js importiert aus translate.js und places.js – für den data:-Import direkt einsetzen.
const places = readFileSync(new URL('../worker/places.js', import.meta.url), 'utf8').replace(
  /import \{ NATIVE_ORIGIN \} from '\.\/translate\.js';/,
  "const NATIVE_ORIGIN = 'https://localhost';",
);
const { rateLimited } = await import(
  'data:text/javascript;base64,' + Buffer.from(places).toString('base64')
);
globalThis.__rateLimited = rateLimited;
const src = readFileSync(new URL('../worker/proxy.js', import.meta.url), 'utf8')
  .replace(
    /import \{ NATIVE_ORIGIN \} from '\.\/translate\.js';/,
    "const NATIVE_ORIGIN = 'https://localhost';",
  )
  .replace(
    /import \{ rateLimited \} from '\.\/places\.js';/,
    'const rateLimited = globalThis.__rateLimited;',
  );
const { handleProxy, proxyRule } = await import(
  'data:text/javascript;base64,' + Buffer.from(src).toString('base64')
);

const call = (target, headers = { origin: 'https://x.test' }, method = 'GET') => {
  const u = new URL('https://x.test/api/proxy?u=' + encodeURIComponent(target));
  return handleProxy(new Request(u, { headers, method }), {}, u);
};
const withFetch = async (fake, fn) => {
  const orig = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig;
  }
};

test('Proxy-Worker: nur erlaubte Adressen (Wikipedia/Wikidata/Wikivoyage/Commons-API, Nominatim, gtx)', () => {
  for (const ok of [
    'https://de.wikipedia.org/w/api.php?action=query',
    'https://ja.wikivoyage.org/w/api.php?a=1',
    'https://zh-yue.wikipedia.org/w/api.php?x',
    'https://www.wikidata.org/w/api.php?action=wbgetentities',
    'https://commons.wikimedia.org/w/api.php?x',
    'https://nominatim.openstreetmap.org/search?q=x',
    'https://nominatim.openstreetmap.org/reverse?lat=1',
    'https://translate.googleapis.com/translate_a/single?client=gtx&q=x',
  ])
    assert.ok(proxyRule(ok), ok);
  for (const bad of [
    'http://de.wikipedia.org/w/api.php?x',
    'https://de.wikipedia.org/wiki/Tokio',
    'https://evil.com/?https://de.wikipedia.org/w/api.php?',
    'https://de.wikipedia.org.evil.com/w/api.php?x',
    'https://user@nominatim.openstreetmap.org/search?q',
    'https://nominatim.openstreetmap.org:444/search?q',
    'https://nominatim.openstreetmap.org/status',
    'https://translate.googleapis.com/translate_tts?q=x',
    'javascript:alert(1)',
    '',
    'x'.repeat(2100),
  ])
    assert.equal(proxyRule(bad), null, bad);
});

test('Proxy-Worker: nur eigene Herkunft und Android-App, nur GET', async () => {
  const u = 'https://de.wikipedia.org/w/api.php?action=query';
  assert.equal((await call(u, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call(u, {})).status, 403);
  assert.equal((await call(u, { origin: 'https://x.test' }, 'POST')).status, 405);
  assert.equal((await call('https://evil.test/x')).status, 400);
  const res = await withFetch(
    async () => new Response('{"ok":1}', { headers: { 'content-type': 'application/json' } }),
    () => call(u, { origin: 'https://localhost' }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://localhost');
  assert.deepEqual(await res.json(), { ok: 1 });
});

test('Proxy-Worker: schickt Kennung an Nominatim, reicht Fehler weiter, nimmt kein HTML', async () => {
  let seen;
  const ok = await withFetch(
    async (url, init) => {
      seen = { url, init };
      return new Response('[]', { headers: { 'content-type': 'application/json' } });
    },
    () => call('https://nominatim.openstreetmap.org/search?q=Tokio&format=json'),
  );
  assert.equal(ok.status, 200);
  assert.equal(seen.url, 'https://nominatim.openstreetmap.org/search?q=Tokio&format=json');
  assert.match(seen.init.headers['user-agent'], /^TripPlaner\/1\.0/);
  const r429 = await withFetch(
    async () =>
      new Response('{}', { status: 429, headers: { 'content-type': 'application/json' } }),
    () => call('https://de.wikipedia.org/w/api.php?a=2'),
  );
  assert.equal(r429.status, 429);
  const html = await withFetch(
    async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }),
    () => call('https://de.wikipedia.org/w/api.php?a=3'),
  );
  assert.equal(html.status, 502);
});

test('Proxy-Worker: „überlastet“ (Status 200 mit error) wird nicht zwischengespeichert', async () => {
  const stored = [];
  globalThis.caches = { default: { match: async () => undefined, put: async (k) => void stored.push(k.url) } }; // prettier-ignore
  try {
    for (const body of ['{"error":{"code":"cirrussearch-too-busy-error"}}', '{"query":{}}'])
      await withFetch(
        async () => new Response(body, { headers: { 'content-type': 'application/json' } }),
        () => call('https://www.wikidata.org/w/api.php?a=' + body.length),
      );
    assert.equal(stored.length, 1);
  } finally {
    delete globalThis.caches;
  }
});
