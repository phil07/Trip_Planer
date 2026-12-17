import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// places.js importiert NATIVE_ORIGIN aus translate.js – für den data:-Import direkt einsetzen.
const src = readFileSync(new URL('../worker/places.js', import.meta.url), 'utf8').replace(
  /import \{ NATIVE_ORIGIN \} from '\.\/translate\.js';/,
  "const NATIVE_ORIGIN = 'https://localhost';",
);
const { handlePlaces, rateLimited } = await import(
  'data:text/javascript;base64,' + Buffer.from(src).toString('base64')
);

const call = (env, query, headers = { origin: 'https://x.test' }) => {
  const u = new URL('https://x.test/api/places?' + query);
  return handlePlaces(new Request(u, { headers }), env, u);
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

test('Places-Worker: nur eigene Herkunft und Android-App', async () => {
  const env = { OTM_KEY: 'k' };
  assert.equal((await call(env, 'p=status', { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call(env, 'p=status', {})).status, 403);
  assert.equal((await call(env, 'p=status', { 'sec-fetch-site': 'same-origin' })).status, 200);
  const nat = await call(env, 'p=status', { origin: 'https://localhost' });
  assert.equal(nat.status, 200);
  assert.equal(nat.headers.get('access-control-allow-origin'), 'https://localhost');
});

test('Places-Worker: Status verrät nur, welche Dienste eingerichtet sind', async () => {
  const res = await call({ OTM_KEY: 'geheim', YELP_KEY: 'auch' }, 'p=status');
  const d = await res.json();
  assert.deepEqual(d, {
    google: false,
    mapbox: false,
    otm: true,
    geoapify: false,
    yelp: true,
    ta: false,
    mapillary: false,
  });
  assert.ok(!JSON.stringify(d).includes('geheim'));
});

test('Places-Worker: ohne Secret 501, unbekannt/ungültig 400, falsche Methode 405', async () => {
  assert.equal((await call({}, 'p=otm.radius&lat=1&lng=2&radius=1000&limit=10')).status, 501);
  assert.equal((await call({ OTM_KEY: 'k' }, 'p=evil')).status, 400);
  assert.equal(
    (await call({ OTM_KEY: 'k' }, 'p=otm.radius&lat=200&lng=2&radius=1000&limit=10')).status,
    400,
  );
  assert.equal((await call({ OTM_KEY: 'k' }, 'p=otm.xid&xid=../../x')).status, 400);
  assert.equal(
    (await call({ GOOGLE_PLACES_KEY: 'k' }, 'p=google.photo&name=https://evil.test/x')).status,
    400,
  );
  const u = new URL('https://x.test/api/places?p=status');
  assert.equal(
    (
      await handlePlaces(
        new Request(u, { method: 'POST', headers: { origin: 'https://x.test' } }),
        {},
        u,
      )
    ).status,
    405,
  );
});

test('Places-Worker: hängt den Schlüssel an und gibt die Antwort des Dienstes weiter', async () => {
  let seen;
  const res = await withFetch(
    async (url, init) => {
      seen = { url: String(url), init };
      return new Response('[{"name":"Burg"}]', { status: 200 });
    },
    () => call({ OTM_KEY: 'OTMSECRET' }, 'p=otm.radius&lat=32.8&lng=130.7&radius=10000&limit=40'),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), [{ name: 'Burg' }]);
  assert.match(seen.url, /^https:\/\/api\.opentripmap\.com\/0\.1\/en\/places\/radius\?/);
  assert.match(seen.url, /apikey=OTMSECRET/);

  const g = await withFetch(
    async (url, init) => {
      seen = { url: String(url), init };
      return new Response('{"places":[]}');
    },
    () =>
      call({ GOOGLE_PLACES_KEY: 'GKEY' }, 'p=google.text&q=Ichiran&lat=32.8&lng=130.7&want=rating'),
  );
  assert.equal(g.status, 200);
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['X-Goog-Api-Key'], 'GKEY');
  assert.equal(JSON.parse(seen.init.body).textQuery, 'Ichiran');

  const y = await withFetch(
    async (url, init) => {
      seen = { url: String(url), init };
      return new Response('{}', { status: 401 });
    },
    () => call({ YELP_KEY: 'Y' }, 'p=yelp&categories=restaurants&lat=1&lng=2&radius=1000'),
  );
  assert.equal(y.status, 502);
  assert.equal(seen.init.headers.Authorization, 'Bearer Y');
  assert.ok(!(await y.text()).includes('Y"'));
});

test('Places-Worker: Bremse pro IP', () => {
  const t = 1e12;
  for (let i = 0; i < 240; i++) assert.equal(rateLimited('9.9.9.9', t), false);
  assert.equal(rateLimited('9.9.9.9', t), true);
  assert.equal(rateLimited('9.9.9.9', t + 11 * 60 * 1000), false);
});

test('Places-Worker: allgemeine Suche (google.search) prüft Suchwort, Land und Rechteck', async () => {
  let seen;
  const env = { GOOGLE_PLACES_KEY: 'G' };
  const res = await withFetch(
    async (url, init) => {
      seen = init;
      return new Response('{"places":[]}');
    },
    () => call(env, 'p=google.search&q=Godaido&region=JP&box=33.2,134.0,38.2,141.2'),
  );
  assert.equal(res.status, 200);
  const body = JSON.parse(seen.body);
  assert.equal(body.textQuery, 'Godaido');
  assert.equal(body.regionCode, 'JP');
  assert.equal(body.languageCode, 'de');
  assert.equal(body.maxResultCount, 20);
  assert.deepEqual(body.locationBias.rectangle.high, { latitude: 38.2, longitude: 141.2 });
  assert.match(seen.headers['X-Goog-FieldMask'], /places\.displayName.*places\.photos\.name/);
  const ok = await withFetch(
    async (url, init) => {
      seen = init;
      return new Response('{}');
    },
    () => call(env, 'p=google.search&q=Godaido'),
  );
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(seen.body).locationBias, undefined);
  await withFetch(
    async (url, init) => {
      seen = init;
      return new Response('{}');
    },
    () => call(env, 'p=google.search&q=Godaido&lang=ja'),
  );
  assert.equal(JSON.parse(seen.body).languageCode, 'ja');
  for (const bad of [
    'q=G',
    'q=Godaido&region=jp',
    'q=Godaido&box=1,2,3',
    'q=Godaido&box=50,0,40,10',
    'q=%3Cscript%3E',
    'q=Godaido&lang=JAP',
  ])
    assert.equal((await call(env, 'p=google.search&' + bad)).status, 400, bad);
});
