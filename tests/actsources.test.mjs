import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = { window: {}, AbortSignal, console, setTimeout, clearTimeout };
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(new URL('../Trip-Planer/features/actsources.js', import.meta.url), 'utf8'),
  ctx,
);
const S = ctx.window.actSources;

test('Wikivoyage: Listings (en „see“, de „vCard“) samt verschachtelter Vorlagen und Links lesen', () => {
  const wt = `== See ==
* {{see | name=Kumamoto Castle | alt=熊本城 | wikidata=Q750364 | content=One of the [[Japan#Castles|three great castles]] of Japan, rebuilt after the {{w|2016 Kumamoto earthquakes|2016 earthquake}}. }}
* {{vCard |type=castle |name=Burg Kumamoto |description=Mächtige Burganlage mit '''Museum''' im Hauptturm.}}
{{Quickbar|foo=bar}}`;
  const list = S.templates(wt);
  assert.equal(list.length, 2);
  assert.equal(list[0].wikidata, 'Q750364');
  assert.equal(
    S.wikiPlain(list[0].content),
    'One of the three great castles of Japan, rebuilt after the 2016 earthquake.',
  );
  assert.equal(S.wikiPlain(list[1].description), 'Mächtige Burganlage mit Museum im Hauptturm.');
});

test('Quelltext: Reiseführer und Lexikon mit Herkunft, Fakten am Ende, Länge begrenzt', () => {
  const info = {
    texts: [
      { src: 'Wikivoyage (en)', text: 'Great castle.' },
      { src: 'Wikipedia (de)', text: 'Die Burg Kumamoto ist eine Burg.' },
    ],
    facts: ['Art: Burg', 'Entstanden: 1607'],
  };
  assert.equal(
    S.sourceText(info),
    '[Wikivoyage (en)] Great castle.\n[Wikipedia (de)] Die Burg Kumamoto ist eine Burg.\n[Fakten] Art: Burg; Entstanden: 1607',
  );
  assert.equal(S.sourceText(info, 40), '[Wikivoyage (en)] Great castle.');
  assert.equal(S.richEnough(info, 'kurz'), true);
  assert.equal(
    S.richEnough({ texts: [{ src: 'Wikipedia (de)', text: 'Kurz.' }], facts: [] }, 'Kurz.'),
    false,
  );
});

test('Tagesausflüge: Ziele aus „Go next“/„Ausflüge“ lesen, nur erstes Ziel je Zeile, andere Abschnitte nicht', () => {
  const en = `== See ==
* [[Kumamoto Castle]] is great
== Go next ==
* [[Aso]] – active volcano, see also [[Kyushu]]
* [[Kurokawa Onsen|Kurokawa]] – hot spring village
* {{go | name=Amakusa | content=islands}}
=== By train ===
* [[Kagoshima]]
== Stay safe ==
* [[Police]]`;
  assert.deepEqual([...S.sectionLinks(en)], ['Aso', 'Kurokawa Onsen', 'Amakusa', 'Kagoshima']);
  const de = `== Ausflüge ==\n* [[Takachiho]]: Schlucht\n== Literatur ==\n* [[Buch]]`;
  assert.deepEqual([...S.sectionLinks(de)], ['Takachiho']);
});

test('Ausflugsziel: nur „See“/„Do“-Einträge, keine Lokale/Unterkünfte, mit Koordinaten und Text', () => {
  ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
  const wt = `== See ==
* {{see | name=Nakadake Crater | lat=32.884 | long=131.104 | content=The active crater of [[Mount Aso]]. }}
* {{see | name=Far Away Thing | lat=34.0 | long=135.0 | content=x }}
== Do ==
* {{do | name=Kusasenri | content=Grassy meadow with horses.}}
* {{listing | type=see | name=Aso Shrine | content=One of the oldest shrines.}}
* {{listing | type=eat | name=Some Diner | content=Food.}}
== Eat ==
* {{eat | name=Akaushi Don | content=Beef bowl.}}
== Sleep ==
* {{vCard | type=hotel | name=Aso Hotel }}`;
  const list = S.voyageIdeas(wt, { lat: 32.88, lng: 131.1 });
  assert.deepEqual([...list.map((x) => x.n)], ['Nakadake Crater', 'Kusasenri', 'Aso Shrine']);
  assert.equal(list[0].d, 'The active crater of Mount Aso.');
  assert.equal(list[0].lat, 32.884);
  assert.equal(list[1].lat, null);
});

test('Bild für japanischen Namen: Artikel in der Landessprache an genau dieser Stelle, keine de/en-Namenssuche', async () => {
  const asked = [];
  ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
  ctx.fetchWikiJson = async (url) => {
    asked.push(url);
    if (url.includes('wbsearchentities')) return { search: [] };
    if (url.startsWith('https://ja.wikipedia.org') && url.includes('geosearch'))
      return {
        query: {
          pages: [
            {
              title: '宮崎県庁',
              thumbnail: { source: 'https://x/kencho.jpg' },
              pageprops: { wikibase_item: 'Q1' },
            },
            {
              title: '橘橋 (宮崎市)',
              thumbnail: { source: 'https://x/tachibana.jpg' },
              pageprops: { wikibase_item: 'Q11546245' },
            },
          ],
        },
      };
    return {};
  };
  const r = await S.imageFor({ title: '橘橋', lat: 31.905, lng: 131.424 });
  assert.equal(r.url, 'https://x/tachibana.jpg');
  assert.equal(r.qid, 'Q11546245');
  assert.ok(
    asked.some((u) => u.includes('language=ja')),
    'Wikidata-Suche auf Japanisch',
  );
  assert.ok(
    !asked.some((u) => /\/\/(de|en)\.wikipedia\.org/.test(u)),
    'keine unscharfe de/en-Titelsuche',
  );
  assert.deepEqual([...S.scriptLangs('Kumamoto Castle')], []);
  assert.deepEqual([...S.scriptLangs('본정교')], ['ko']);
});

test('Fotos aus der Umgebung nur, wenn der Dateiname den Ort nennt; keine Flaggen/Karten', async () => {
  assert.equal(
    S.fileFits('File:Miyazaki Prefectural Art Museum 2010.jpg', [
      'Miyazaki Prefectural Art Museum',
    ]),
    true,
  );
  assert.equal(
    S.fileFits('File:Tachibana bridge Miyazaki.jpg', ['Miyazaki Prefectural Art Museum']),
    false,
  );
  assert.equal(S.fileFits('File:橘橋_宮崎市.jpg', ['橘橋']), true);
  ctx.fetchWikiJson = async (url) => {
    if (url.includes('commons.wikimedia.org') && url.includes('geosearch'))
      return {
        query: {
          pages: [
            {
              index: 1,
              title: 'File:Tachibana bridge Miyazaki.jpg',
              imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://x/bridge.jpg' }],
            },
            {
              index: 2,
              title: 'File:Miyazaki Prefectural Art Museum map.png',
              imageinfo: [{ mime: 'image/png', thumburl: 'https://x/map.png' }],
            },
            {
              index: 3,
              title: 'File:Miyazaki Prefectural Art Museum front.jpg',
              imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://x/museum.jpg' }],
            },
          ],
        },
      };
    if (url.includes('wbsearchentities')) return { search: [] };
    return {};
  };
  ctx.fetch = async () => ({ ok: false, json: async () => ({}) });
  const r = await S.imageFor({
    title: 'Miyazaki Prefectural Art Museum',
    lat: 31.917,
    lng: 131.416,
  });
  assert.equal(r.url, 'https://x/museum.jpg');
});

test('Bilder kombiniert: Anfragen mehrerer Karten gebündelt, Wikidata-Treffer wartet nicht auf langsame Quellen', async () => {
  const asked = [];
  ctx.fetch = () => new Promise(() => {}); // Overpass hängt
  ctx.fetchWikiJson = async (url) => {
    asked.push(url);
    const u = decodeURIComponent(url);
    if (u.includes('geosearch')) return new Promise(() => {}); // Commons in der Nähe hängt
    if (u.includes('wbgetentities')) {
      const ids = /ids=([^&]+)/.exec(u)[1].split('|');
      return {
        entities: Object.fromEntries(
          ids.map((id) => [
            id,
            {
              claims: {
                P18: [{ mainsnak: { datavalue: { value: id + ' photo.jpg' } } }],
                P625: [{ mainsnak: { datavalue: { value: { latitude: 35, longitude: 139 } } } }],
              },
            },
          ]),
        ),
      };
    }
    if (u.includes('commons.wikimedia.org') && u.includes('imageinfo')) {
      const titles = /titles=([^&]+)/.exec(u)[1].split('|');
      return {
        query: {
          pages: titles.map((t) => ({
            title: t,
            imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://x/' + t.slice(5) }],
          })),
        },
      };
    }
    return {};
  };
  const rs = await Promise.all(
    ['Q1', 'Q2', 'Q3'].map((q) =>
      S.imageFor({ title: 'Ort ' + q, wikidata: q, lat: 35, lng: 139 }),
    ),
  );
  assert.deepEqual(
    rs.map((r) => r.url),
    ['https://x/Q1 photo.jpg', 'https://x/Q2 photo.jpg', 'https://x/Q3 photo.jpg'],
  );
  assert.equal(
    asked.filter((u) => u.includes('wbgetentities')).length,
    1,
    'eine Sammelanfrage für drei Karten',
  );
  assert.equal(asked.filter((u) => u.includes('imageinfo') && !u.includes('geosearch')).length, 1);
});

test('KI-Tipps (Lokale): Photon bestätigt in der Nähe, fremde Treffer und erfundene Namen fallen weg, Nominatim als Rückfall', async () => {
  const calls = [];
  ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 100; // grob: 1° ≈ 100 km
  ctx.aiTextRace = async () => [
    { name: 'Ichiran', en: 'Ichiran' },
    { name: 'Weit weg', en: 'Far Away Ramen' },
    { name: 'Erfunden', en: 'Totally Invented Place' },
    { name: 'Nur Nominatim', en: 'Nominatim Cafe' },
  ];
  ctx.fetch = async (url) => {
    calls.push('photon');
    const q = decodeURIComponent(String(url).split('&q=')[1]);
    const f = {
      Ichiran: { name: 'Ichiran', c: [141.35, 43.06] },
      'Far Away Ramen': { name: 'Far Away Ramen', c: [150, 50] },
    }[q];
    return {
      json: async () => ({
        features: f ? [{ properties: { name: f.name }, geometry: { coordinates: f.c } }] : [],
      }),
    };
  };
  ctx.nominatimFetch = async (url) => {
    calls.push('nominatim');
    const hit = /Nominatim%20Cafe/.test(url);
    return {
      json: async () => (hit ? [{ name: 'Nominatim Cafe', lat: '43.061', lon: '141.351' }] : []),
    };
  };
  const out = await S.aiTips('Sapporo', 43.06, 141.35, 'Japan', 'food');
  assert.deepEqual(
    Array.from(out, (x) => x.title),
    ['Ichiran', 'Nominatim Cafe'],
  );
  assert.ok(out.every((x) => x.source === 'KI-Tipp'));
  assert.ok(calls.includes('photon') && calls.includes('nominatim'));
  // zweiter Aufruf: aus dem Zwischenspeicher, keine neuen Anfragen
  const n = calls.length;
  await S.aiTips('Sapporo', 43.06, 141.35, 'Japan', 'food');
  assert.equal(calls.length, n);
});

test('Falsches Bild: Auswahl sucht zuerst mit der echten Gemeinde, Allerweltsnamen zuletzt', async () => {
  const asked = [];
  const c = { window: {}, AbortSignal, console, setTimeout, clearTimeout, _t: (k) => k, distanceKm: () => 0 }; // prettier-ignore
  let busy = false;
  c.nominatimFetch = async () => ({ json: async () => ({ address: { town: 'Biei' } }) });
  c.townFromAddress = (x) => x.town;
  c.proxyFetch = c.fetch = async () => {
    throw new Error('offline');
  };
  c.fetchWikiJson = async (url) => {
    const q = new URL(url).searchParams;
    const what = q.get('gsrsearch') || q.get('generator');
    asked.push(what);
    if (busy) return { error: { code: 'cirrussearch-too-busy-error' } };
    const page = (t, mime = 'image/jpeg') => ({ title: `File:${t}`, index: 1, imageinfo: [{ mime, thumburl: `https://upload.wikimedia.org/${t}` }] }); // prettier-ignore
    if (/^Christmas tree Biei/.test(what)) return { query: { pages: [page('Biei.jpg'), page('Karte.svg', 'image/svg+xml'), page('Flag_of_Japan.jpg')] } }; // prettier-ignore
    if (/クリスマス/.test(what)) return { query: { pages: [page('Wohnzimmer.jpg')] } };
    return { query: {} };
  };
  vm.createContext(c);
  vm.runInContext(
    fs.readFileSync(new URL('../Trip-Planer/features/actsources.js', import.meta.url), 'utf8'),
    c,
  );
  const act = { title: 'Christmas tree', orig: 'クリスマスツリーの木', topPlace: 'Asahikawa', lat: 43.55, lng: 142.46 }; // prettier-ignore
  const got = [];
  assert.equal(await c.window.actSources.imageChoices(act, (l) => got.push(...l)), true);
  assert.deepEqual(
    got.map((x) => x.title),
    ['Biei', 'Wohnzimmer'],
  );
  assert.match(asked[0], /^Christmas tree Biei/);
  assert.match(asked.at(-1), /クリスマス/);
  // Überlastete Suche zählt als „nicht erreichbar“, nicht als „nichts gefunden“
  busy = true;
  assert.equal(await c.window.actSources.imageChoices(act, () => {}), false);
});

// ── Fotos über Beschreibung und Kategorien (echte Antworten von Commons und Nominatim, gekürzt) ──
const FILE = (title, cats, desc, extra = {}) => ({ title: 'File:' + title, index: 1, imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/' + title, extmetadata: { Categories: { value: cats }, ImageDescription: { value: desc } } }], ...extra }); // prettier-ignore
const OTOKOYAMA = FILE('Otokoyama, Asahikawa.jpg', 'Taken with HP PhotoSmart R817|GFDL-ja|Otokoyama Sake Brewery Museum', '本人（K. Takeda）撮影。'); // prettier-ignore
const OTO_PARK = FILE('Otokoyama-Park01.JPG', 'Erythronium japonicum|Parks in Asahikawa', 'ja:突哨山の男山自然公園（旭川市）'); // prettier-ignore
const RAMEN = FILE('Asahikawara-menmura.jpg', 'Powers (Asahikawa, Hokkaido)|Restaurants in Asahikawa', 'あさひかわラーメン村正面（2005年4月投稿者が撮影）'); // prettier-ignore

test('Foto passt nur, wenn ein ganzer Name UND der Ort stimmen', () => {
  ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
  const at = { lat: 43.796, lng: 142.409 };
  const fits = (p, names, places = ['Asahikawa'], pos = at) => S.photoFits(p, names, places, pos) > 0; // prettier-ignore
  assert.ok(fits(OTOKOYAMA, ['Otokoyama Sake Brewery Museum']));
  assert.ok(!fits(OTO_PARK, ['Otokoyama Sake Brewery Museum', '男山酒造り資料館']));
  assert.ok(fits(RAMEN, ['Asahikawa Ramen Village', 'あさひかわラーメン村']));
  assert.ok(!fits(RAMEN, ['Asahikawa Ramen Village'])); // nur Gattung und Ort: kein Beleg
  assert.ok(!fits(FILE('Otokoyama Sake Brewery Museum.jpg', '', ''), ['Otokoyama Sake Brewery Museum'], ['Asahikawa'], null)); // prettier-ignore
  // Koordinaten schlagen Namen: gleicher Name, aber 100 km weg
  const far = (lat) => FILE('Golden Garden Hall.jpg', 'Asahikawa', '', { coordinates: [{ lat, lon: 142.409 }] }); // prettier-ignore
  assert.ok(fits(far(43.797), ['Golden Garden Hall'], []));
  assert.ok(!fits(far(44.7), ['Golden Garden Hall']));
  // Weihnachtsbaum: Foto aus der richtigen Gemeinde ja, aus der Stadt der Station nein
  assert.ok(fits(FILE('The Christmas-tree called in Biei.jpg', '', ''), ['Christmas tree'], ['Biei'])); // prettier-ignore
  assert.ok(!fits(FILE('Christmas tree in Asahikawa station.jpg', '', ''), ['Christmas tree'], ['Biei'])); // prettier-ignore
  // Kurzer Name in Landesschrift braucht den Ort dazu
  assert.ok(!fits(FILE('x.jpg', '', '男山酒の樽'), ['男山酒'], ['Asahikawa'], null));
});

function imageCtx({ osm, commons = () => [], pages = {} }) {
  const c = { window: {}, AbortSignal, console: { ...console, log() {}, warn() {} }, setTimeout, clearTimeout, softErr() {} }; // prettier-ignore
  c.distanceKm = (a, b, x, y) => Math.hypot(a - x, b - y) * 111;
  c.townFromAddress = (a) => a?.city || '';
  c.isBusiness = (x) => x.type === '🍣 Restaurant';
  c.asked = [];
  c.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ elements: [], results: [] }),
  });
  c.nominatimFetch = async (u) => {
    c.asked.push(u);
    return { ok: true, json: async () => (u.includes('/reverse') ? { address: { city: 'Asahikawa' } } : osm) }; // prettier-ignore
  };
  c.fetchWikiJson = async (u) => {
    const q = new URL(u).searchParams;
    if (u.includes('commons') && q.get('iiprop')?.includes('extmetadata')) return { query: { pages: commons(q.get('gsrsearch')) } }; // prettier-ignore
    if (u.includes('ja.wikipedia') && q.get('titles')) return { query: { pages: q.get('titles').split('|').map((t) => pages[t] || { title: t, missing: true }) } }; // prettier-ignore
    return {};
  };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(new URL('../Trip-Planer/features/actsources.js', import.meta.url), 'utf8'), c); // prettier-ignore
  return c;
}
test('Ramen Village (Lokal): Bild über das OSM-Verzeichnis und den japanischen Artikel', async () => {
  const c = imageCtx({
    osm: [{ name: 'Asahikawa Ramen Village', extratags: { wikidata: 'Q11087091', wikipedia: 'ja:あさひかわラーメン村' }, namedetails: { name: 'あさひかわラーメン村', 'name:en': 'Asahikawa Ramen Village' } }], // prettier-ignore
    pages: { あさひかわラーメン村: { title: 'あさひかわラーメン村', thumbnail: { source: 'https://upload.wikimedia.org/mura.jpg' }, pageprops: { wikibase_item: 'Q11087091' } } }, // prettier-ignore
  });
  const r = await c.window.actSources.imageFor({ title: 'Asahikawa Ramen Village', topPlace: 'Asahikawa', lat: 43.7817, lng: 142.4141 }, { business: true }); // prettier-ignore
  assert.equal(r.url, 'https://upload.wikimedia.org/mura.jpg');
  assert.match(c.asked.join(), /bounded=1&viewbox=142\.394,43\.797,142\.434,43\.767/);
});
test('Otokoyama: Foto über die Commons-Kategorie; der gleichnamige Park wird übergangen', async () => {
  const c = imageCtx({
    osm: [{ name: 'Otokoyama Natural Park', namedetails: { name: '男山自然公園' } }, { name: 'Otokoyama Sake Brewery Museum', namedetails: { name: '男山酒造り資料館', 'name:en': 'Otokoyama Sake Brewery Museum' } }], // prettier-ignore
    commons: () => [OTO_PARK, { ...OTOKOYAMA, index: 2 }],
  });
  const r = await c.window.actSources.imageFor({ title: 'Otokoyama Sake Brewery Museum', topPlace: 'Asahikawa', lat: 43.796, lng: 142.4094 }); // prettier-ignore
  assert.equal(r.url, 'https://upload.wikimedia.org/Otokoyama, Asahikawa.jpg');
});

test('Vorschaubild der Website: Fotos ja, Logos nein (gemessen an echten Seiten)', () => {
  const photo = (name, type, bytes, w, h) => S.looksLikePhoto({ image: 'https://a.jp/' + name, type: 'image/' + type, bytes }, w, h); // prettier-ignore
  assert.ok(photo('02_01_003.jpg', 'jpeg', 353290, 1500, 1001)); // Kinosaki, Kanal am Abend
  assert.ok(photo('ogp.png', 'png', 357602, 1200, 630)); // Kaiyukan, Walhai
  assert.ok(photo('ogp.jpg', 'jpeg', 137408, 1200, 630)); // Otokoyama, Berge
  assert.ok(!photo('ogp.jpg', 'jpeg', 34322, 1200, 698)); // JR Tower, nur Schrift
  assert.ok(!photo('ogp-image.png', 'png', 12162, 1200, 630)); // teamLab, Schriftzug
  assert.ok(!photo('8f5099cf', 'png', 27789, 1200, 630)); // Baikoken, Schriftzug
  assert.ok(!photo('ogp-lg.png', 'png', 87458, 630, 630)); // Ichiran, rundes Logo
  assert.ok(!photo('logo.jpg', 'jpeg', 353290, 1500, 1001));
  assert.ok(!photo('a.jpg', 'jpeg', 0, 1500, 1001)); // Größe unbekannt
  assert.ok(!photo('banner.jpg', 'jpeg', 353290, 1500, 300));
});

test('Lokale: kein gleichnamiges Geschäft, keine andere Filiale', () => {
  ctx.distanceKm = (a, b, c, d) => Math.hypot(a - c, b - d) * 111;
  const at = { lat: 34.6683, lng: 135.5033 };
  const fits = (p, name, shop) => S.photoFits(p, [name], ['Osaka'], at, { type: '🍣 Restaurant', ...shop }) > 0; // prettier-ignore
  const mizuno = FILE('MIZUNO OSAKA CHAYAMACHI.jpg', 'Mizuno Corp.|July 2018 in Osaka|Shops in Kita-ku, Osaka', 'ミズノ大阪茶屋町を撮影。'); // prettier-ignore
  const hardRock = FILE('Hard Rock Cafe Universal Citywalk Osaka.jpg', 'Signs in Osaka', 'Hard Rock Cafe at USJ'); // prettier-ignore
  const ichiran = FILE('Ichiran ramenin in Dotonbori, Osaka.JPG', 'Restaurants in Dōtonbori|Shops in Chuo-ku, Osaka', '', { coordinates: [{ lat: 34.66904, lon: 135.50305 }] }); // prettier-ignore
  assert.ok(!fits(mizuno, 'Mizuno'));
  assert.ok(fits(FILE('Mizuno Osaka.jpg', 'Okonomiyaki restaurants in Osaka', ''), 'Mizuno'));
  assert.ok(!fits(hardRock, 'Hard Rock Cafe', { brand: true }));
  assert.ok(fits(ichiran, 'Ichiran', { brand: true })); // Foto genau an der Stelle
  assert.ok(!S.photoFits(ichiran, ['Ichiran'], ['Osaka'], { lat: 34.7, lng: 135.5 }, { type: '🍣 Restaurant', brand: true })); // prettier-ignore
});
