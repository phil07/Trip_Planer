// Tagesplan: Passt der Tag? (features/daycheck.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFeature, appPrelude } from './helpers.mjs';

const D = '2099-01-02';
function load({ entries = [], today = '2099-01-01', extra = '', zone = 'Asia/Tokyo' } = {}) {
  const f = loadFeature(
    'daycheck',
    ['compute', 'sunset', 'sunsetMin', 'openAir', 'autoStay', 'cardHtml', 'rowWarn'],
    { __e: entries },
    `${appPrelude({ consts: ['clean', 'isHHMM'], funcs: ['esc', 'distanceKm', 'parseISODate'] })}
     var places = [{ name: 'Otaru', lat: 43.19, lng: 141 }], computedData = [{ isoStart: '2099-01-01', isoEnd: '2099-01-05' }];
     var tripCountry = 'Japan', COUNTRY_LANG = { Japan: { cc: 'jp' }, USA: { cc: 'us' } };
     function renderDayPlan() {} function softErr(e) { throw e; }
     function todayISO() { return '${today}'; }
     function dayEntries() { return __e; }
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
const e = (id, title, o = {}) => ({ kind: 'act', id, done: false, ref: { id, title, day: D, type: '🏔️ Ausflug', lat: 43.2, lng: 141, ...o } }); // prettier-ignore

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
test('Tag: Wege und geschätzte Aufenthalte in der gezeigten Reihenfolge, ohne Uhrzeiten im Text', () => {
  const list = [e(1, 'Blauer Teich'), e(2, 'Museum', { lat: 43.21, time: '18:30', stayMin: 600 })];
  const { t } = load({ entries: list });
  const r = t.compute(D);
  assert.deepEqual([r.rows.get('act|1').at, r.rows.get('act|1').end], [550, 580]); // 10 Min. Weg, 30 Min. dort
  assert.deepEqual([r.rows.get('act|2').at, r.rows.get('act|2').end], [590, 710]); // alte Angaben zählen nicht
  assert.deepEqual([r.back, r.full], [730, false]);
  assert.equal(t.cardHtml(D), ''); // passt der Tag, steht da nichts
});
test('Tag: zu viele Ziele geben einen Hinweis, ein einzelnes nie', () => {
  const full = load({ entries: [1, 2, 3, 4, 5, 6, 7].map((i) => e(i, 'Museum ' + i)) }).t;
  assert.match(full.cardHtml(D), /is-bad[\s\S]*Viel für einen Tag/);
  assert.doesNotMatch(full.cardHtml(D), /\d\d:\d\d/);
  assert.equal(load({ entries: [e(1, 'Museum', { lat: 50 })] }).t.cardHtml(D), '');
});
test('Dunkel: nur Ziele im Freien, keine Abendziele, Museen oder Restaurants', () => {
  const day = [1, 2, 3, 4].map((i) => e(i, 'Museum ' + i));
  const list = [...day, e(5, 'Blauer Teich'), e(6, 'Blauer Teich bei Nacht'), e(7, 'Ramen', { type: '🍣 Restaurant' })]; // prettier-ignore
  const { t } = load({ entries: list });
  t.cardHtml(D);
  assert.match(t.rowWarn(list[4]), /Hier ist es dann schon dunkel/);
  assert.doesNotMatch(t.rowWarn(list[4]), /\d\d:\d\d/);
  assert.equal(t.rowWarn(list[0]) + t.rowWarn(list[5]) + t.rowWarn(list[6]), '');
  assert.equal(t.openAir(e(8, 'Kunstmuseum')), false);
  assert.equal(t.openAir(e(9, 'Ueno Park', { type: '🏯 Sehenswürdigkeit' })), true);
});
test('Vergangene Tage und Tage ohne Orte: keine Rechnung', () => {
  assert.equal(load({ entries: [e(1, 'X')], today: '2099-01-03' }).t.compute(D), null);
  assert.equal(load({ entries: [e(1, 'X', { lat: null })] }).t.compute(D), null);
});
