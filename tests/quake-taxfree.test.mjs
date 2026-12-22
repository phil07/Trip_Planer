// Erdbeben/Tsunami (features/quake.js) und Steuererstattung (features/taxfree.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, loadFeature, appPrelude, makeStorage, read, J } from './helpers.mjs';

const NOW = Date.parse('2026-12-22T21:00:00+09:00');
const quake = loadFeature(
  'quake',
  [
    'parseCod',
    'parseQuakes',
    'parseTsunami',
    'tsunamiLevel',
    'nearQuake',
    'parseUsgs',
    'parseHazards',
    'hazardsFor',
    'hazardNear',
  ],
  {},
  appPrelude({ funcs: ['distanceKm'] }),
).t;
const rep = (o) => ({
  ctt: '20261222181346',
  eid: '20261222181109',
  at: '2026-12-22T18:11:00+09:00',
  ift: '発表',
  cod: '+43.0+141.5-10000/',
  mag: '5.1',
  maxi: '4',
  en_anm: 'Ishikari Region',
  ...o,
});

test('Erdbeben: Ort in Grad und in Grad/Minuten', () => {
  assert.deepEqual(J(quake.parseCod('+43.7+147.0-40000/')), { lat: 43.7, lng: 147 });
  const p = quake.parseCod('+4341.3+14658.7-52000/');
  assert.ok(Math.abs(p.lat - 43.688) < 0.01 && Math.abs(p.lng - 146.978) < 0.01);
  assert.equal(quake.parseCod(''), null);
  assert.equal(quake.parseCod(null), null);
});
test('Erdbeben: Meldungen eines Bebens werden zusammengefasst, Unvollständiges und Rücknahmen fehlen', () => {
  const list = [
    rep({ ctt: '3', maxi: undefined, cod: '+4301.0+14131.0-9000/', mag: '5.3', en_anm: '' }),
    rep({ ctt: '2' }),
    rep({ ctt: '1', maxi: '3', cod: '', mag: '', en_anm: '' }),
    rep({ eid: 'x', cod: '' }),
    rep({ eid: 'y', ift: '取消' }),
    null,
  ];
  const q = quake.parseQuakes(list, NOW);
  assert.equal(q.length, 1);
  assert.equal(q[0].mag, 5.3);
  assert.equal(q[0].maxi, '4');
  assert.equal(q[0].name, 'Ishikari Region');
  assert.throws(() => quake.parseQuakes({ error: 1 }, NOW));
});
test('Erdbeben: nur Beben in Reichweite und aus den letzten 12 Stunden', () => {
  const sapporo = { lat: 43.06, lng: 141.35 };
  const near = (o) => quake.nearQuake(quake.parseQuakes([rep(o)], NOW), sapporo, NOW);
  assert.ok(near({}).km < 20);
  assert.equal(near({ maxi: '2' }), null, 'schwach');
  assert.equal(near({ cod: '+32.5+130.6-10000/', maxi: '6+' }), null, 'Kumamoto ist zu weit weg');
  assert.ok(near({ cod: '+43.7+147.0-40000/', maxi: '5+' }), 'stark und unter 500 km');
  assert.equal(near({ at: '2026-12-22T05:00:00+09:00' }), null, 'zu alt');
  assert.equal(quake.nearQuake([], null, NOW), null);
});
test('Tsunami: Stufen; Vorhersage kleiner Änderungen und Aufhebung sind keine Warnung', () => {
  const lv = quake.tsunamiLevel;
  assert.equal(lv('大津波警報：発表'), 3);
  assert.equal(lv('津波警報'), 2);
  assert.equal(lv('津波注意報'), 1);
  for (const k of [
    '津波予報（若干の海面変動）',
    '警報解除',
    '津波注意報解除',
    '津波なし',
    '',
    null,
  ])
    assert.equal(lv(k), 0, String(k));
});
test('Tsunami: die neueste Meldung je Ereignis gilt, Aufhebung beendet die Warnung', () => {
  const ts = (ctt, kinds, o = {}) => ({
    ctt,
    eid: '20261222200000',
    rdt: '2026-12-22T20:05:00+09:00',
    ift: '発表',
    kind: kinds.map((kind) => ({ code: '100', kind })),
    ...o,
  });
  const warn = ts('1', ['津波予報（若干の海面変動）', '津波警報', '津波注意報']);
  assert.equal(quake.parseTsunami([warn], NOW).level, 2);
  assert.equal(quake.parseTsunami([ts('2', ['津波注意報解除']), warn], NOW), null);
  assert.equal(quake.parseTsunami([ts('2', [], { ift: '取消' }), warn], NOW), null);
  // Sammelmeldung für zwei Beben ersetzt auch die Einzelmeldung
  const both = ts('2', ['警報解除'], { eid: '20261222203000 20261222200000' });
  assert.equal(quake.parseTsunami([both, warn], NOW), null);
  assert.equal(quake.parseTsunami([{ ...warn, rdt: '2026-12-19T20:05:00+09:00' }], NOW), null);
  assert.equal(quake.parseTsunami([], NOW), null);
  assert.throws(() => quake.parseTsunami('x', NOW));
});

test('Erdbeben weltweit (USGS): Reichweite nach Stärke, Unbrauchbares fehlt', () => {
  const f = (id, mag, lng, lat, o = {}) => ({
    id,
    properties: { mag, place: id, time: NOW - 36e5, type: 'earthquake', ...o },
    geometry: { coordinates: [lng, lat, 10] },
  });
  const list = quake.parseUsgs({
    features: [f('nah', 5.2, 121, 15), f('fern', 5.2, 125, 15), f('sprengung', 5, 121, 15, { type: 'explosion' }), f('ohneOrt', 5), f('schwach', 4.4, 121, 15), null], // prettier-ignore
  });
  assert.deepEqual(J(list.map((q) => q.id)), ['nah', 'fern']);
  const manila = { lat: 14.6, lng: 120.98 };
  assert.equal(quake.nearQuake(list, manila, NOW).id, 'nah');
  assert.equal(quake.nearQuake([list[1]], manila, NOW), null);
  assert.throws(() => quake.parseUsgs({}));
});
test('GDACS: nur laufende Gefahren, passend zu Land oder Umgebung', () => {
  const g = (eventtype, alertlevel, lng, lat, iso2, o = {}) => ({
    geometry: { coordinates: [lng, lat] },
    properties: { eventtype, alertlevel, eventid: 1, eventname: 'X-26', country: iso2, iscurrent: 'true', datemodified: '2026-12-22T10:00:00', affectedcountries: [{ iso2 }], ...o }, // prettier-ignore
  });
  const list = quake.parseHazards({
    features: [
      g('TC', 'Green', 124, 13, 'PH'),
      g('FL', 'Green', 121, 14, 'PH'),
      g('FL', 'Red', 122, 14, 'PH', { iscurrent: 'false' }),
      g('DR', 'Red', 121, 14, 'PH'),
      g('EQ', 'Red', 121, 14, 'PH'),
      g('VO', 'Orange', 121, 14, 'PH'),
      g('WF', 'Red', 133, -25, 'AU'),
      null,
    ],
  });
  assert.deepEqual(J(list.map((h) => h.type)), ['WF', 'VO', 'TC']);
  const manila = { lat: 14.6, lng: 120.98 };
  const ph = quake.hazardsFor(list, manila, 'ph');
  assert.deepEqual(J(ph.map((h) => [h.type, quake.hazardNear(h)])), [['VO', true], ['TC', false]]); // prettier-ignore
  assert.deepEqual(J(quake.hazardsFor(list, null, 'au').map((h) => h.type)), ['WF']);
  assert.throws(() => quake.parseHazards([]));
});

const tax = (country = 'Japan', nonEu = false) =>
  loadFeature(
    'taxfree',
    ['summary', 'possible', 'lastDay', 'rule', 'RULES'],
    { localStorage: makeStorage(nonEu ? { tp_home_noneu: '1' } : {}) },
    `${appPrelude({ funcs: ['parseISODate', 'langForCountry'] })}
     var COUNTRY_LANG = { Japan: { cc: 'jp' }, Italien: { cc: 'it' }, Thailand: { cc: 'th' }, USA: { cc: 'us' }, Australien: { cc: 'au' } }, COUNTRY_LANG_LOWER = {}, COUNTRY_ALIASES = {};
     for (const k of Object.keys(COUNTRY_LANG)) COUNTRY_LANG_LOWER[k.toLowerCase()] = k;
     var tripCountry = ${JSON.stringify(country)}, places = [], computedData = [], budget = { entries: [] };`,
  ).t;
const buy = (o) => ({
  cat: 'Shopping',
  date: '2026-12-20',
  taxFree: true,
  amount: 110,
  cur: 'JPY',
  origAmount: 17600,
  ...o,
});
test('Steuererstattung: Höchstbetrag, kleine Beträge und 90-Tage-Grenze', () => {
  const s = tax().summary(
    [
      buy(),
      buy({ amount: 11, origAmount: 1760 }),
      buy({ date: '2026-11-02', amount: 500 }),
      buy({ taxFree: undefined }),
      buy({ cat: 'Essen' }),
      buy({ date: '2026-10-20' }),
    ],
    '2027-02-10',
  );
  assert.deepEqual(J(s), { n: 3, late: 1, small: 1, sum: 121, refund: 11 });
});
test('Steuererstattung: Länder mit Regel; EU nur bei Wohnsitz außerhalb', () => {
  assert.equal(tax().possible(buy()), true);
  assert.equal(tax('Thailand').possible(buy({ date: '2026-01-01' })), true);
  assert.equal(tax('USA').possible(buy()), false);
  assert.equal(tax('').possible(buy()), false);
  assert.equal(tax('Italien').possible(buy()), false);
  assert.equal(tax('Italien', true).possible(buy()), true);
});
test('Steuererstattung: Fristen und Mindestbetrag je Land', () => {
  const t = tax('Italien', true);
  assert.equal(t.lastDay('2026-11-30', 'eu'), '2027-02-28');
  assert.equal(t.lastDay('2026-11-30', 'm3'), '2027-02-28');
  assert.equal(t.lastDay('2026-12-20', 60), '2027-02-18');
  assert.equal(t.lastDay('2026-12-20', ''), '');
  const eur = (amount) => buy({ cur: undefined, origAmount: undefined, amount });
  assert.deepEqual(J(t.summary([eur(122), eur(61)], '2026-12-30')), { n: 2, late: 0, small: 1, sum: 183, refund: 33 }); // prettier-ignore
  const au = (o) => buy({ cur: 'AUD', origAmount: o, amount: o / 2 });
  assert.equal(tax('Australien').summary([au(200), au(90)], '2026-12-30').small, 2);
  assert.equal(tax('Australien').summary([au(200), au(110)], '2026-12-30').small, 0);
});
test('Länderdaten: vollständig, eindeutig und mit gültigen Notrufnummern', () => {
  const list = new Function('window', read('core/countries.js') + ';return window.tpCountries')({});
  assert.ok(list.length > 230);
  for (const k of [0, 1, 2]) assert.equal(new Set(list.map((c) => c[k])).size, list.length);
  for (const [cc, , , lang, name, cur, nums] of list) {
    assert.match(cc, /^[a-z]{2}$/);
    assert.match(lang, /^[a-z]{2,3}(-[A-Z]{2})?$/, cc);
    assert.ok(name, cc);
    assert.match(cur, /^[A-Z]{3}$/, cc);
    assert.match(nums, /^([epaf]\d{2,5}( [epaf]\d{2,5})*)?$/, cc);
  }
  const ccs = new Set(list.map((c) => c[0]));
  for (const cc of Object.keys(tax().RULES)) assert.ok(ccs.has(cc), cc);
});
test('Reiseland aus OpenStreetMap: Kürzel statt Name', () => {
  const A = loadApp({
    funcs: ['countryFromAddress'],
    extra: `var COUNTRY_LANG = { USA: { cc: 'us' }, Hongkong: { cc: 'hk' }, China: { cc: 'cn' } };`,
  });
  const f = A.countryFromAddress;
  assert.equal(f({ country: 'Vereinigte Staaten von Amerika', country_code: 'us' }), 'USA');
  assert.equal(f({ country: 'China', country_code: 'cn', 'ISO3166-2-lvl3': 'CN-HK' }), 'Hongkong');
  assert.equal(f({ country: 'China', country_code: 'cn' }), 'China');
  assert.equal(f({ country: 'Irgendwo', country_code: 'zz' }), 'Irgendwo');
  assert.equal(f(undefined), '');
});
