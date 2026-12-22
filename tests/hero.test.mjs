// Test für die Tagesleiste der Startseite: ein Segment je Reisetag (vergangen / heute / kommend),
// Von-/Bis-Datum und die Marke „Heute“ unter dem heutigen Segment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers.mjs';

const els = {};
const el = (id) =>
  (els[id] ??= {
    id,
    style: {},
    value: '',
    innerText: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    childElementCount: 1,
    dataset: {},
  });
const document = { getElementById: el, querySelector: () => null, querySelectorAll: () => [] };

const A = loadApp({
  consts: ['clampNights', 'isObj', 'finiteOr', 'clean'],
  funcs: ['localISO', 'parseISODate', 'todayISO', 'nightsWord', 'countryText', 'calculateDates'],
  globals: { document },
  extra: `var places = [], acts = [], startDate = '', tripName = '', tripCountry = '', computedData = [];
        var COUNTRY_LANG = {}; function renderHome() {}
        function defaultStartDate() { return todayISO(); }
        var setTrip = (s, nights) => { startDate = s; places = nights.map((n, i) => ({ name: 'S' + i, nights: n })); };`,
  also: ['setTrip'],
});

const iso = (off) => {
  const d = new Date();
  d.setDate(d.getDate() + off);
  return A.localISO(d);
};
function days(startOffset, nights) {
  A.setTrip(iso(startOffset), nights);
  A.calculateDates();
  const segs = [...els.homeDaysBar.innerHTML.matchAll(/<span class="([^"]*)"><\/span>/g)].map(
    (m) => m[1],
  );
  return { segs, now: els.homeDaysNow.textContent, hidden: els.heroCard.hidden };
}

test('vor dem Start: alle Tage kommend, keine Marke „Heute“', () => {
  const r = days(5, [3, 2]);
  assert.equal(r.segs.length, 6); // 5 Nächte = 6 Reisetage
  assert.ok(r.segs.every((c) => c === ''));
  assert.equal(r.now, '');
});
test('am Starttag: erstes Segment ist heute', () => {
  const r = days(0, [4, 4]);
  assert.equal(r.segs[0], 'now');
  assert.equal(r.now, 'Heute');
});
test('während der Reise: vergangene Tage, heute, kommende', () => {
  const r = days(-2, [4, 6]);
  assert.deepEqual(r.segs.slice(0, 4), ['past', 'past', 'now', '']);
  assert.equal(r.segs.length, 11);
});
test('nach dem Reiseende: alle Tage vergangen', () => {
  const r = days(-20, [4, 6]);
  assert.ok(r.segs.every((c) => c === 'past'));
  assert.equal(r.now, '');
});
test('ohne Stationen: Leiste ausgeblendet', () => {
  const r = days(3, []);
  assert.equal(r.segs.length, 0);
  assert.equal(r.hidden, true);
});
