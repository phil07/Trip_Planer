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
test('Tag: rechnet in der gezeigten Reihenfolge; 18:30 vor 10:00 fällt als Verspätung auf', () => {
  const { t } = load({ entries: [e(1, 'Ramen', '18:30'), e(2, 'Museum', '10:00')] });
  assert.match(t.cardHtml(D), /is-bad[\s\S]*„Museum“ \(10:00\) erreichst du erst gegen 19/);
  const ok = load({ entries: [e(2, 'Museum', '10:00'), e(3, 'Teich'), e(1, 'Ramen', '18:30')] }).t;
  assert.match(ok.cardHtml(D), /Passt/);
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

// ── Reihenfolge mit festen Uhrzeiten (app.js) ──
const TO = (() => {
  const { ctx } = loadFeature('daycheck', [], { __e: [] }, `${appPrelude({ consts: ['clean', 'isHHMM'], funcs: ['esc', 'distanceKm', 'parseISODate', 'timedOrder'] })}
    var places = [], computedData = [], tripCountry = '', COUNTRY_LANG = {}; function todayISO() { return ''; } function dayEntries() { return []; }`); // prettier-ignore
  return ctx.timedOrder;
})();
// Orte auf einer Linie: Position in km, Start bei 0; 1 km = 2 Minuten
const order = (list, begin = 540) => {
  const x = (i) => (i < 0 ? 0 : list[i].km);
  const km = (a, b) => Math.abs(x(a) - x(b));
  const items = list.map((l, i) => ({ at: l.at ?? null, stay: l.stay ?? 60, node: l.km == null ? null : i })); // prettier-ignore
  return TO(items, begin, km, (a, b) => km(a, b) * 2, false).map((i) => list[i].n).join(''); // prettier-ignore
};
test('Reihenfolge: Termine zeitlich, auch wenn der Weg länger ist', () => {
  assert.equal(
    order([
      { n: 'R', at: 1110, km: 1 },
      { n: 'M', at: 600, km: 4 },
    ]),
    'MR',
  );
  // Freies Ziel kommt in die Lücke dazwischen, nicht hinter das Abendessen
  assert.equal(order([{ n: 'R', at: 1110, km: 1 }, { n: 'M', at: 600, km: 4 }, { n: 'B', km: 25 }]), 'MBR'); // prettier-ignore
  // Vor dem ersten Termin ist Zeit: das nahe Ziel zuerst
  assert.equal(
    order([
      { n: 'T', at: 780, km: 5 },
      { n: 'A', km: 2 },
    ]),
    'AT',
  );
  // Passt nichts vor den Termin, kommt es danach
  assert.equal(
    order([
      { n: 'A', km: 2, stay: 120 },
      { n: 'T', at: 570, km: 5 },
    ]),
    'TA',
  );
});
test('Reihenfolge: viele Punkte und Punkte ohne Standort, Termine bleiben in Folge', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ n: String(i), km: i + 1, stay: 20 }));
  const out = order([{ n: 'Z', at: 1200, km: 3 }, ...many, { n: 'Y', at: 600, km: 2 }, { n: '-', stay: 30 }]); // prettier-ignore
  assert.equal(out.length, 12);
  assert.equal(new Set(out).size, 12);
  assert.ok(out.indexOf('Y') < out.indexOf('Z'));
  assert.equal(out.at(-1), 'Z', out);
});
