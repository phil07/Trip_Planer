import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, loadFeature, J } from './helpers.mjs';

// Ein Aussichtspunkt bei Biei heißt in OSM „Christmas tree“. Die App übernahm Bild, Text und deutschen
// Namen vom Wikipedia-Artikel über Weihnachtsbäume, weil nur der Name verglichen wurde.
const distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
const TREE = { id: 1, title: 'Christmas tree', orig: 'クリスマスの木', lat: 43.554, lng: 142.444 };
const val = (value) => [{ mainsnak: { datavalue: { value } } }];
const at = (latitude, longitude) => ({ P625: val({ latitude, longitude }) });

function sources({ entity, page = 'Christmas tree', commons = [], search = [], down = false }) {
  const asked = [];
  const { win } = loadFeature('actsources', [], {
    distanceKm,
    AbortSignal,
    setTimeout,
    clearTimeout,
    fetch: async () => ({ ok: false, json: async () => ({}) }),
    fetchWikiJson: async (url) => {
      const u = decodeURIComponent(url);
      asked.push(u);
      if (u.includes('wbsearchentities')) return { search: search.map((id) => ({ id })) };
      if (u.includes('wbgetentities')) return down ? null : { entities: entity };
      if (u.includes('commons.wikimedia.org') && u.includes('geosearch'))
        return { query: { pages: commons } };
      if (u.includes('commons.wikimedia.org') && u.includes('titles=')) {
        const title = /titles=([^&]+)/.exec(u)[1];
        return {
          query: {
            pages: [{ title, imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://x/' + title }] }],
          },
        };
      }
      if (/\/\/(de|en)\.wikipedia\.org/.test(u))
        return {
          query: {
            pages: [
              {
                title: page,
                extract: 'A Christmas tree is a decorated tree, usually an evergreen conifer.',
                pageprops: { wikibase_item: 'Q1' },
                thumbnail: { source: 'https://x/article.jpg' },
              },
            ],
          },
        };
      return {};
    },
  });
  return { S: win.actSources, asked };
}

test('Bild: Artikel über einen Begriff gleichen Namens wird nicht genommen, Foto vor Ort schon', async () => {
  const entity = { Q1: { claims: { P18: val('Indoor tree.jpg') } } };
  const none = await sources({ entity }).S.imageFor({ ...TREE });
  assert.deepEqual([none.url, none.qid, none.generic], ['', undefined, true]);
  // auch mit bereits falsch gespeicherter Wikidata-ID
  assert.equal((await sources({ entity }).S.imageFor({ ...TREE, wikidata: 'Q1' })).url, '');
  const { S, asked } = sources({
    entity,
    commons: [
      {
        index: 1,
        title: 'File:The Christmas-tree called in Biei, Hokkaidou - panoramio.jpg',
        imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://x/biei.jpg' }],
      },
    ],
  });
  assert.equal((await S.imageFor({ ...TREE })).url, 'https://x/biei.jpg');
  assert.ok(
    asked.some((u) => u.includes('search=クリスマスの木')),
    'auch unter dem Namen vor Ort',
  );
});

test('Bild: Artikel gleichen Namens zählt, wenn er hier liegt – nicht am anderen Ende der Welt', async () => {
  const P18 = val('Lone tree.jpg');
  const here = { Q1: { claims: { P18, ...at(43.56, 142.45) } } };
  const far = { Q1: { claims: { P18, ...at(48.8, 2.3) } } };
  const r = await sources({ entity: here }).S.imageFor({ ...TREE });
  assert.deepEqual([r.url, r.qid], ['https://x/File:Lone tree.jpg', 'Q1']);
  assert.equal((await sources({ entity: far }).S.imageFor({ ...TREE })).url, '');
});

test('placeFits: Koordinaten, sonst Verortung; nicht erreichbar bleibt offen', async () => {
  const fits = (claims, a = TREE) => sources({ entity: { Q1: { claims } } }).S.placeFits('Q1', a);
  assert.equal(await fits({}), false);
  assert.equal(await fits({ P131: val({ id: 'Q2' }) }), true); // Fest ohne Koordinaten
  assert.equal(await fits(at(43.5, 142.4)), true);
  assert.equal(await fits(at(35, 139)), false);
  assert.equal(await fits(at(35, 139), { lat: null, lng: null }), true);
  assert.equal(await sources({ entity: {}, down: true }).S.placeFits('Q1', TREE), null);
});

test('Quellen für die Kurzinfo: kein Text aus dem Begriffsartikel', async () => {
  const bad = await sources({ entity: { Q1: { claims: {} } } }).S.gather({ ...TREE });
  assert.equal(bad.qid, '');
  assert.deepEqual(J(bad.texts), []);
  const entity = {
    Q1: { claims: at(43.55, 142.44), sitelinks: { enwiki: { title: 'Christmas tree' } } },
  };
  const ok = await sources({ entity }).S.gather({ ...TREE });
  assert.equal(ok.qid, 'Q1');
  assert.equal(ok.texts.length, 1);
  await assert.rejects(
    sources({ entity: {}, down: true }).S.gather({ ...TREE }),
    /nicht erreichbar/,
  );
});

test('Gespeicherte falsche Verknüpfung: Name, Text und Bild weg, eigene Daten bleiben', async () => {
  const fits = { Q1: false, Q2: true, Q3: null };
  const base = {
    type: '🏔️ Ausflug',
    desc: 'Text',
    descDe: true,
    titleDe: 'Weihnachtsbaum',
    srcV: 4,
  };
  const wm =
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d5/A.jpg/960px-A.jpg?utm_source=en';
  const acts = [
    {
      ...base,
      id: 1,
      wikidata: 'Q1',
      imgUrl: wm,
      notes: 'Notiz',
      day: '2026-12-23',
      favorite: true,
    },
    {
      ...base,
      id: 2,
      wikidata: 'Q1',
      imgUrl: 'https://lh3.googleusercontent.com/p',
      descEdited: true,
    },
    { ...base, id: 3, wikidata: 'Q2', imgUrl: wm },
    { ...base, id: 4, wikidata: 'Q3', imgUrl: wm },
    { ...base, id: 5, wikidata: 'Q1', imgUrl: wm, manual: true },
  ];
  let saved = 0;
  const A = loadApp({
    funcs: ['dropWrongPlaces'],
    consts: ['isBusiness', 'WIKIMEDIA_IMG_RE'],
    globals: {
      window: { actSources: { placeFits: async (q) => fits[q] } },
      acts,
      persist: () => saved++,
      renderActs() {},
      enrichTried: new Set([1]),
      descTried: new Set([1]),
    },
  });
  const before = J(acts);
  assert.equal(await A.dropWrongPlaces(), 2);
  const [a, b, c, d, e] = J(acts);
  assert.deepEqual(
    [a.wikidata, a.titleDe, a.desc, a.imgUrl, a.srcV],
    ['', '', '', null, undefined],
  );
  assert.deepEqual([a.notes, a.day, a.favorite], ['Notiz', '2026-12-23', true]);
  assert.equal(b.desc, 'Text');
  assert.match(b.imgUrl, /googleusercontent/);
  assert.equal(c.wdOk, 'Q2');
  assert.equal(c.imgUrl, wm);
  assert.deepEqual([d, e], [before[3], before[4]]);
  assert.equal(saved, 1);
});

test('Nach v485 übrig gebliebenes Bild (thumb.wikimedia.org) wird einmal neu gesucht', async () => {
  const wm =
    'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d5/A.jpg/960px-A.jpg?utm_source=en';
  const base = { type: '🏔️ Ausflug', wikidata: '', imgUrl: wm, desc: 'Floskel', descDe: true };
  const acts = [
    { ...base, id: 1, notes: 'Notiz' },
    { ...base, id: 2, desc: 'Eigener Text', descEdited: true },
    { ...base, id: 3, imgUrl: 'https://lh3.googleusercontent.com/p' },
    { ...base, id: 4, wikidata: undefined },
    { ...base, id: 5, manual: true },
  ];
  const A = loadApp({
    funcs: ['dropWrongPlaces'],
    consts: ['isBusiness', 'WIKIMEDIA_IMG_RE'],
    globals: {
      window: { actSources: { placeFits: async () => true } },
      acts,
      persist() {},
      renderActs() {},
      enrichTried: new Set(),
      descTried: new Set([1]),
    },
  });
  assert.equal(await A.dropWrongPlaces(), 2);
  assert.deepEqual([acts[0].imgUrl, acts[0].desc, acts[0].notes], [null, '', 'Notiz']);
  assert.deepEqual([acts[1].imgUrl, acts[1].desc], [null, 'Eigener Text']);
  assert.match(acts[2].imgUrl, /googleusercontent/);
  assert.deepEqual([acts[3].imgUrl, acts[4].imgUrl], [wm, wm]);
  acts[0].imgUrl = wm; // neu gefunden: bleibt
  assert.equal(await A.dropWrongPlaces(), 0);
  assert.equal(acts[0].imgUrl, wm);
});

test('Wikipedia-Suche nach Namen: nur Artikel mit Koordinaten in der Nähe', async () => {
  const pages = (coordinates) => ({
    query: {
      pages: [
        {
          index: 1,
          title: 'Christmas tree',
          coordinates,
          thumbnail: { source: 'https://x/a.jpg' },
          extract: 'x',
        },
      ],
    },
  });
  let answer;
  const A = loadApp({
    funcs: ['wikiPageNear', 'wikiThumbSearch', 'fetchWikiDetails', 'nameFits'],
    consts: ['WIKI_PLACE_KM', 'BAD_IMG_RE', 'imgNorm', 'imgFileName', 'goodImgUrl'],
    globals: { distanceKm, fetchWikiJson: async () => answer },
  });
  answer = pages();
  assert.equal(await A.wikiThumbSearch('en', 'Christmas tree', TREE), null);
  assert.equal((await A.fetchWikiDetails('Christmas tree', 'en', TREE)).near, false);
  answer = pages([{ lat: 35, lon: 139 }]);
  assert.equal(await A.wikiThumbSearch('en', 'Christmas tree', TREE), null);
  answer = pages([{ lat: 43.6, lon: 142.4 }]);
  assert.equal(await A.wikiThumbSearch('en', 'Christmas tree', TREE), 'https://x/a.jpg');
  assert.equal((await A.fetchWikiDetails('Christmas tree', 'en', TREE)).near, true);
});
