// Erdbeben/Tsunami (features/quake.js) und Steuererstattung (features/taxfree.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFeature, appPrelude, J } from './helpers.mjs';

const NOW = Date.parse('2026-12-22T21:00:00+09:00');
const quake = loadFeature(
  'quake',
  ['parseCod', 'parseQuakes', 'parseTsunami', 'tsunamiLevel', 'nearQuake'],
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

const tax = (country = 'Japan') =>
  loadFeature(
    'taxfree',
    ['summary', 'possible'],
    {},
    `${appPrelude({ funcs: ['parseISODate'] })}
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
test('Steuererstattung: nur für das Reiseland Japan', () => {
  assert.equal(tax('Italien').possible(buy()), false);
  assert.equal(tax().possible(buy()), true);
});
