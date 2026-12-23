import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { handleRatings, Ratings } from '../worker/ratings.js';
import { loadFeature, appPrelude, J } from './helpers.mjs';

// Echte SQLite-Datenbank hinter der Schnittstelle des Durable Objects
function setup() {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec: (q, ...args) => {
      const rows = db.prepare(q).all(...args);
      return { toArray: () => rows };
    },
  };
  const obj = new Ratings({ storage: { sql } });
  const env = {
    RATINGS: {
      idFromName: (n) => n,
      get: () => ({ fetch: (u, o) => obj.fetch(new Request(u, o)) }),
    },
  };
  const url = new URL('https://x.test/api/ratings');
  const call = async (
    body,
    { origin = 'https://x.test', method = 'POST', ip = '1.1.1.1' } = {},
  ) => {
    const r = await handleRatings(
      new Request(url, {
        method,
        body: method === 'POST' ? JSON.stringify(body) : undefined,
        headers: { origin, 'CF-Connecting-IP': ip },
      }),
      env,
      url,
    );
    return { status: r.status, body: r.status === 204 ? null : await r.json(), headers: r.headers };
  };
  return { db, call };
}
const K = (c) => c.repeat(22);

test('Bewertungen: Schnitt über alle Nutzer, je Person zählt nur eine, auch bei mehreren Namen', async () => {
  const { db, call } = setup();
  const get = [[K('a'), K('b')], [K('z')]];
  assert.deepEqual((await call({ get })).body.r, [null, null]);
  await call({ set: { user: K('1'), keys: [K('a'), K('b')], stars: 4.5 } });
  await call({ set: { user: K('2'), keys: [K('b')], stars: 2 } });
  assert.deepEqual((await call({ get })).body.r, [[3.25, 2], null]);
  const r = await call({ set: { user: K('2'), keys: [K('b')], stars: 0 }, get: [[K('b')]] });
  assert.deepEqual(r.body.r, [[2.25, 2]]); // 0 Sterne zählen mit
  await call({ set: { user: K('1'), keys: [K('a'), K('b')], stars: null } });
  assert.deepEqual((await call({ get })).body.r, [[0, 1], null]);
  // Weder Kennung noch IP stehen in der Datenbank
  const dump = JSON.stringify(db.prepare('SELECT * FROM ratings').all());
  assert.ok(!dump.includes(K('2')) && !dump.includes('1.1.1.1'));
});
test('Bewertungen: nur gültige Werte, nur die eigene App', async () => {
  const { call } = setup();
  const set = { user: K('1'), keys: [K('a')], stars: 3 };
  for (const bad of [5.5, -0.5, 3.3, '4', undefined])
    assert.equal((await call({ set: { ...set, stars: bad } })).status, 400, String(bad));
  assert.equal((await call({ set: { ...set, keys: ["' OR 1=1"] } })).status, 400);
  assert.equal((await call({ set: { ...set, user: 'x' } })).status, 400);
  assert.equal((await call({ get: Array(26).fill([K('a')]) })).status, 400);
  assert.equal((await call({ get: [] })).status, 400);
  assert.equal((await call(null)).status, 400);
  assert.equal((await call({ set }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call(null, { method: 'GET' })).status, 405);
  const app = await call({ set }, { origin: 'https://localhost' });
  assert.equal(app.status, 200);
  assert.equal(app.headers.get('access-control-allow-origin'), 'https://localhost');
});
test('Bewertungen: zu viele Abgaben von einem Anschluss werden gebremst, andere nicht', async () => {
  const { call } = setup();
  const one = (ip) => call({ set: { user: K('1'), keys: [K('a')], stars: 3 } }, { ip });
  for (let i = 0; i < 40; i++) assert.equal((await one('9.9.9.9')).status, 200);
  assert.equal((await one('9.9.9.9')).status, 429);
  assert.equal((await one('8.8.8.8')).status, 200);
});

const F = loadFeature(
  'ratings',
  ['plainKeys', 'entry', 'keysOf', 'save', 'mine', 'inner', 'html'],
  { crypto, navigator: { language: 'de-DE', onLine: false } },
  `${appPrelude({ consts: ['clean', 'isObj'], funcs: ['esc', 'readJsonKey', 'writeJson', 'starsHtml'] })}
   var places = [];
   function softErr() {}
   function safeSetItem(k, v) { localStorage.setItem(k, v); return true; }`,
);
const hit = (p, q) => {
  const a = F.t.plainKeys(p).own,
    b = F.t.plainKeys(q).all;
  return a.some((k) => b.includes(k));
};
test('Derselbe Ort wird trotz anderer Schreibweise und leicht anderer Lage erkannt', () => {
  const a = { title: 'Sensō-ji', orig: '浅草寺', lat: 35.71999, lng: 139.79999, type: 'x' };
  assert.ok(hit(a, { title: 'Senso-ji', lat: 35.72001, lng: 139.80001, type: 'x' }));
  assert.ok(
    hit(a, { title: 'Asakusa-Tempel', orig: '浅草寺', lat: 35.7148, lng: 139.7967, type: 'x' }),
  );
  assert.ok(hit({ title: 'A', wikidata: 'Q1' }, { title: 'B', wikidata: 'Q1', lat: 1, lng: 1 }));
  assert.ok(!hit(a, { title: 'Senso-ji', lat: 34.7, lng: 135.5, type: 'x' }));
  // Filialen einer Kette 700 m auseinander sind verschiedene Orte
  const r = { title: 'Ichiran', lat: 35.7, lng: 139.7, type: '🍣 Restaurant' };
  assert.ok(!hit(r, { ...r, lat: 35.7063 }));
  assert.ok(F.t.plainKeys(a).all.length <= 16);
});
test('Eigene Bewertung bleibt ohne Netz auf dem Gerät und wartet aufs Senden', async () => {
  const act = { id: 1, title: 'Senso-ji', lat: 35.7148, lng: 139.7967, type: 'x' };
  const e = F.t.entry(act);
  assert.match(F.t.html(act, 'card'), /Bewerten/);
  assert.equal(await F.t.save(e, 0), false);
  const own = Object.values(J(JSON.parse(F.ctx.localStorage.getItem('tp_ratings'))));
  assert.deepEqual([own.length, own[0].s, own[0].wait], [1, 0, true]);
  assert.match(F.t.inner(e, 'card'), /Deine: 0,0/);
  await F.t.save(e, null);
  assert.match(F.t.inner(e, 'card'), /Bewerten/);
  e.stat = { avg: 4.25, n: 12 };
  assert.match(F.t.inner(e, 'row'), /4,3.*\(12\)/);
});
