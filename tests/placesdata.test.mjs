// Wikidata-Umkreissuche und Overture-Leser (features/placesdata.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { mvt, pmtiles, place } from './helpers-pmtiles.mjs';

const SIGHT = '🏯 Sehenswürdigkeit',
  FOOD = '🍣 Restaurant',
  SHOP = '🛍️ Shopping';
function load({ fetch, wiki } = {}) {
  const c = { window: {}, TextDecoder, DataView, Uint8Array, AbortSignal, Response, Blob, DecompressionStream, URLSearchParams, setTimeout: (f) => f(), fetch }; // prettier-ignore
  c.isLatinTitle = (s) => !/[　-ヿ㐀-鿿]/.test(s || '');
  c.distanceKm = (a, b, x, y) => Math.hypot((a - x) * 111, (b - y) * 111 * Math.cos((a * Math.PI) / 180)); // prettier-ignore
  c.fetchWikiJson = wiki;
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../Trip-Planer/features/placesdata.js', import.meta.url), 'utf8'), c); // prettier-ignore
  return c.window.placeSources;
}
const LAT = 43.763,
  LNG = 142.359,
  N = 2 ** 14;
const X = Math.floor(((LNG + 180) / 360) * N),
  Y = Math.floor(((1 - Math.asinh(Math.tan((LAT * Math.PI) / 180)) / Math.PI) / 2) * N);
function server(archive, { list = true, full = false } = {}) {
  const asked = [];
  const fetch = async (url, init = {}) => {
    if (url.includes('list-type')) return new Response(list ? '<Key>tiles/2026-11-18.0/places.pmtiles</Key><Key>tiles/2026-12-16.0/places.pmtiles</Key><Key>tiles/2026-12-16.0/base.pmtiles</Key>' : ''); // prettier-ignore
    const [, a, b] = init.headers.range.match(/bytes=(\d+)-(\d+)/).map(Number);
    asked.push({ url, len: b - a + 1 });
    return new Response(archive.subarray(a, b + 1), { status: full ? 200 : 206 });
  };
  return { fetch, asked };
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test('Kachelnummern nach der PMTiles-Vorgabe', () => {
  const { tileId } = load()._test;
  assert.deepEqual([[0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0], [2, 0, 0]].map((t) => tileId(...t)), [0, 1, 2, 3, 4, 5]); // prettier-ignore
  const ids = new Set();
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) ids.add(tileId(3, x, y));
  assert.deepEqual([Math.min(...ids), Math.max(...ids), ids.size], [21, 84, 64]);
});
test('Overture: liest Orte aus der neuesten Datei, richtige Lage, nur passende Arten, nächste zuerst', async () => {
  const { tileId } = load()._test;
  const R = 'food_and_drink/restaurant';
  const tile = mvt([
    { px: 4000, py: 4000, props: place('Weit', R) },
    { px: 2048, py: 2048, props: place('麺屋 中央', R + '/asian_restaurant/ramen_restaurant') },
    { px: 2048, py: 2048, props: place('ATM', 'services_and_business/financial_service/atm') },
    { px: 2048, py: 2048, props: place('Zu', R, { operating_status: 'permanently_closed' }) },
    { px: 2048, py: 2048, props: place('Unsicher', R, { confidence: 0.4 }) },
    { px: 2048, py: 2048, props: place('Kette', 'food_and_drink/casual_eatery/fast_food_restaurant') }, // prettier-ignore
    { px: 2048, py: 2048, props: place('Kaufhaus', 'shopping/department_store') },
    { px: 2048, py: 2048, props: place('Sake Museum', 'arts_and_entertainment/museum') },
    { px: 2048, py: 2048, props: place('町内会資料室', 'arts_and_entertainment/museum') },
  ]);
  const s = server(pmtiles([[tileId(14, X, Y), tile]]));
  const S = load({ fetch: s.fetch });
  const food = plain(await S.overture(LAT, LNG, FOOD));
  assert.deepEqual(food.map((p) => p.title), ['麺屋 中央', 'Weit']); // prettier-ignore
  assert.equal(food[0].categories[0], 'ramen_restaurant');
  assert.equal(food[0].address, '1-2-3, Testdorf');
  assert.ok(Math.abs(food[0].lng - (((X + 0.5) / N) * 360 - 180)) < 1e-6);
  assert.ok(Math.abs(food[0].lat - LAT) < 0.02);
  const before = s.asked.length;
  assert.deepEqual(plain(await S.overture(LAT, LNG, SHOP)).map((p) => p.title), ['Kaufhaus']); // prettier-ignore
  assert.deepEqual(plain(await S.overture(LAT, LNG, SIGHT)).map((p) => [p.title, p.known, p.minor]), [['Sake Museum', true, true]]); // prettier-ignore
  assert.equal(s.asked.length, before); // schon geladene Stücke nicht noch einmal
  assert.ok(s.asked.every((a) => a.url.includes('2026-12-16.0/places.pmtiles')));
  assert.deepEqual(plain(await S.overture(LAT, LNG, '🏔️ Ausflug')), []);
});
test('Overture: bricht ab, statt die ganze Datei zu laden; ein Fehler blockiert den nächsten Versuch nicht', async () => {
  const a = pmtiles([[load()._test.tileId(14, X, Y), mvt([{ px: 1, py: 1, props: place('A', 'food_and_drink/restaurant') }])]]); // prettier-ignore
  await assert.rejects(load({ fetch: server(a, { full: true }).fetch }).overture(LAT, LNG, FOOD), /http 200/); // prettier-ignore
  await assert.rejects(load({ fetch: server(a, { list: false }).fetch }).overture(LAT, LNG, FOOD), /kein Stand/); // prettier-ignore
  const ok = server(a);
  let down = true;
  const S = load({ fetch: (...x) => (down ? Promise.reject(new TypeError('offline')) : ok.fetch(...x)) }); // prettier-ignore
  await assert.rejects(S.overture(LAT, LNG, FOOD), /offline/);
  down = false;
  assert.equal((await S.overture(LAT, LNG, FOOD)).length, 1);
});

const item = (id, title, links, img = 'Foto.jpg') => ({ title: id, coordinates: [{ lat: 43.77, lon: 142.36 }], pageprops: { 'wb-sitelinks': String(links), ...(img ? { page_image_free: img } : {}) }, entityterms: { label: [title] } }); // prettier-ignore
test('Wikidata: nur mit Foto und Artikel; Parks und Burgen nur, wenn bekannter', async () => {
  let url;
  const S = load({
    wiki: async (u) => {
      url = new URL(u);
      return { query: { pages: [item('Q1', 'Ueno Farm', 3), item('Q2', 'Zoo', 12), item('Q3', 'Ohne Foto', 5, ''), item('Q4', 'Ohne Artikel', 0), item('Q5', 'Kleiner Park', 1), item('Q6', '春光台公園', 9), item('Q7', 'Nur Logo', 4, 'X logo.png')] } }; // prettier-ignore
    },
  });
  const r = plain(await S.wikidata(LAT, LNG, 15, SIGHT));
  assert.deepEqual(r.map((p) => [p.title, p.wikidata, p.minor, p.known]), [['Ueno Farm', 'Q1', true, true], ['Zoo', 'Q2', false, true]]); // prettier-ignore
  assert.match(r[0].photoUrl, /Special:FilePath\/Foto\.jpg\?width=960$/);
  assert.match(url.searchParams.get('gsrsearch'), /^nearcoord:15km,43\.7630,142\.3590 haswbstatement:P31=Q33506\|/); // prettier-ignore
  assert.ok(url.href.length < 2000); // Grenze des eigenen Workers
  assert.deepEqual(plain(await S.wikidata(LAT, LNG, 15, FOOD)), []);
});
test('Wikidata: „überlastet“ einmal wiederholen, dann als Fehler melden', async () => {
  const answers = [{ error: { code: 'too-busy' } }, { query: { pages: [item('Q2', 'Zoo', 12)] } }];
  assert.equal((await load({ wiki: async () => answers.shift() }).wikidata(LAT, LNG, 15, SIGHT)).length, 1); // prettier-ignore
  await assert.rejects(load({ wiki: async () => ({ error: { code: 'too-busy' } }) }).wikidata(LAT, LNG, 15, SIGHT), /too-busy/); // prettier-ignore
});
