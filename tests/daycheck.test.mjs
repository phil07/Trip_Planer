// Tagesplan: Passt der Tag? (features/daycheck.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFeature, appPrelude } from './helpers.mjs';

const D = '2099-01-02';
function load({ entries = [], today = '2099-01-01', extra = '', zone = 'Asia/Tokyo' } = {}) {
  const f = loadFeature(
    'daycheck',
    ['compute', 'sunset', 'sunsetMin', 'openAir', 'autoStay', 'cardHtml', 'rowText', 'rowWarn'],
    { __e: entries },
    `${appPrelude({ consts: ['clean', 'isHHMM'], funcs: ['esc', 'distanceKm', 'parseISODate'] })}
     var places = [{ name: 'Otaru', lat: 43.19, lng: 141 }], computedData = [{ isoStart: '2099-01-01', isoEnd: '2099-01-05' }];
     var tripCountry = 'Japan', COUNTRY_LANG = { Japan: { cc: 'jp' }, USA: { cc: 'us' } };
     function renderDayPlan() {} function softErr(e) { throw e; }
     function todayISO() { return '${today}'; }
     function dayEntries() { return __e; }
     function entryTime(e) { return e.ref.time; }
     function actTitle(a) { return a.title; }
     ${extra}`,
  );
  const home = { lat: 43.19, lng: 141, name: 'Unterkunft' };
  // 0,01° Breite ≈ 1,1 km ≙ 10 Minuten
  f.ctx.window.leave = {
    stay: () => home,
    here: () => null,
    travel: (a, b) => ({ min: Math.round(Math.abs(a.lat - b.lat) * 1000) }),
  };
  f.ctx.window.weatherFeature = { zoneAt: () => zone };
  return f;
}
const e = (id, title, time = '', o = {}) => ({ kind: 'act', id, done: false, ref: { id, title, time, day: D, type: '🏔️ Ausflug', lat: 43.2, lng: 141, ...o } }); // prettier-ignore

test('Sonnenuntergang: bekannte Orte auf wenige Minuten genau, Polartag und Polarnacht ohne Wert', () => {
  const { t } = load();
  const at = (day, lat, lng) => new Date(t.sunset(day, lat, lng)).toISOString().slice(11, 16);
  const near = (got, want) => {
    const m = (x) => +x.slice(0, 2) * 60 + +x.slice(3);
    assert.ok(Math.abs(m(got) - m(want)) <= 4, `${got} statt ${want}`);
  };
  near(at('2026-12-22', 43.06, 141.35), '07:03'); // Sapporo 16:03 JST
  near(at('2026-06-21', 52.52, 13.405), '19:33'); // Berlin 21:33 MESZ
  near(at('2026-12-21', -33.87, 151.21), '09:05'); // Sydney 20:05 AEDT
  assert.equal(t.sunset('2026-06-21', 69.65, 18.96), null); // Tromsø
  assert.equal(t.sunset('2026-12-21', 69.65, 18.96), null);
});
test('Zeitzone: aus dem Wetter, sonst nur bei Ländern mit einer Zone, sonst kein Hinweis', () => {
  const p = { lat: 43.06, lng: 141.35 };
  assert.ok(Math.abs(load().t.sunsetMin('2026-12-22', p) - (16 * 60 + 3)) <= 4);
  assert.equal(load({ zone: '', extra: `tripCountry = 'USA';` }).t.sunsetMin('2026-12-22', p), null); // prettier-ignore
});
test('Tag: Wege und Aufenthalt ergeben Ankunftszeiten, feste Uhrzeit bleibt', () => {
  const list = [e(1, 'Blauer Teich'), e(2, 'Museum', '', { lat: 43.21 }), e(3, 'Ramen', '14:00', { type: '🍣 Restaurant', lat: 43.21 })]; // prettier-ignore
  const { t } = load({ entries: list });
  const r = t.compute(D);
  assert.deepEqual([r.rows.get('act|1').at, r.rows.get('act|1').end], [550, 580]); // 9:10, 30 Min.
  assert.deepEqual([r.rows.get('act|2').at, r.rows.get('act|2').end], [590, 710]);
  assert.equal(r.rows.get('act|3').at, 840);
  assert.deepEqual([r.late.length, r.full, r.travel], [0, false, 40]);
  assert.match(t.cardHtml(D), /Passt: ca\. 09:00 bis 15:20 · 40 Min\. unterwegs/);
  assert.equal(t.rowText(list[0]), 'ca. 09:10 – 09:40');
  assert.equal(t.rowText(list[2]), 'bis ca. 15:00');
});
test('Tag: Termin nicht zu schaffen und Tag zu voll geben einen Hinweis', () => {
  const late = load({ entries: [e(1, 'Museum', '10:00'), e(2, 'Fähre', '11:00')] }).t;
  assert.match(late.cardHtml(D), /is-bad[\s\S]*„Fähre“ \(11:00\) erreichst du erst gegen 12:00/);
  const full = load({ entries: [1, 2, 3].map((i) => e(i, 'Ort', '', { stayMin: 360 })) }).t;
  assert.match(full.cardHtml(D), /Zu voll: Du wärst erst gegen 03:20|Mitternacht/);
  const evening = load({ entries: [e(1, 'Lichterfest', '21:00')] }).t;
  assert.match(evening.cardHtml(D), /Passt/); // bewusst abends geplant
});
test('Tag: Ohne Uhrzeit kommt ein Ziel erst nach dem Termin, wenn es davor nicht passt', () => {
  const { t } = load({ entries: [e(1, 'Museum'), e(2, 'Treffpunkt', '09:30')] });
  const r = t.compute(D);
  assert.equal(r.late.length, 0);
  assert.ok(r.rows.get('act|1').at >= r.rows.get('act|2').end);
});
test('Dunkel: nur Ziele im Freien, keine Abendziele, Museen oder Restaurants', () => {
  const list = [e(1, 'Blauer Teich', '16:30'), e(2, 'Blauer Teich bei Nacht', '18:00'), e(3, 'Ramen', '19:30', { type: '🍣 Restaurant' })]; // prettier-ignore
  const { t } = load({ entries: list });
  t.cardHtml(D);
  assert.match(t.rowWarn(list[0]), /schon dunkel \(Sonnenuntergang 16:\d\d\)/);
  assert.equal(t.rowWarn(list[1]) + t.rowWarn(list[2]), '');
  assert.equal(t.openAir(e(4, 'Kunstmuseum')), false);
  assert.equal(t.openAir(e(5, 'Ueno Park', '', { type: '🏯 Sehenswürdigkeit' })), true);
});
test('Vergangene Tage und Tage ohne Orte: keine Rechnung; Namen kommen ohne HTML an', () => {
  assert.equal(load({ entries: [e(1, 'X')], today: '2099-01-03' }).t.cardHtml(D), '');
  assert.equal(load({ entries: [e(1, 'X', '', { lat: null })] }).t.cardHtml(D), '');
  const { t } = load({ entries: [e(1, 'A', '10:00'), e(2, '<img src=x>', '10:05')] });
  assert.doesNotMatch(t.cardHtml(D), /<img/);
});
