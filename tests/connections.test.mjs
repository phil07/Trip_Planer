// Echte Verbindungen (Transitous): Startzeit der Suche und Lesen der Antwort
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFeature, appPrelude, J } from './helpers.mjs';

const { t } = loadFeature(
  'connections',
  ['startTime', 'parsePlan'],
  {},
  appPrelude({ consts: ['clean'], funcs: [] }),
);
const leg = (mode, from, to, start, end, o = {}) => ({ mode, from: { name: from, tz: 'Asia/Tokyo' }, to: { name: to, tz: 'Asia/Tokyo' }, startTime: start, endTime: end, scheduledStartTime: start, ...o }); // prettier-ignore

test('Suche beginnt um 8 Uhr am Ort, heute frühestens jetzt', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  assert.equal(t.startTime('2026-12-25', 139.7, now), '2026-12-24T23:00:00Z');
  assert.equal(t.startTime('2026-12-25', -74, now), '2026-12-25T13:00:00Z');
  assert.equal(t.startTime('2026-12-22', 9, now), '2026-12-22T10:00:00Z');
  assert.equal(t.startTime('kaputt', 9, now), '');
});
test('Antwort lesen: Fußwege zählen nicht, Ausfälle fehlen, Verspätung nur mit Echtzeit', () => {
  const r = t.parsePlan({
    nextPageCursor: 'N',
    itineraries: [
      { legs: [
        leg('WALK', 'START', 'Tokyo', '2026-12-25T00:00:00Z', '2026-12-25T00:10:00Z'),
        leg('HIGHSPEED_RAIL', 'Tokyo', 'Nagoya', '2026-12-25T00:15:00Z', '2026-12-25T01:50:00Z', { displayName: 'のぞみ1号', realTime: true, scheduledStartTime: '2026-12-25T00:10:00Z' }),
        leg('BUS', 'Nagoya', 'Hotel', '2026-12-25T02:00:00Z', '2026-12-25T02:20:00Z', { routeShortName: '12' }),
      ] },
      { legs: [leg('BUS', 'A', 'B', '2026-12-25T00:15:00Z', '2026-12-25T01:50:00Z', { cancelled: true })] },
      { legs: [leg('WALK', 'A', 'B', '2026-12-25T00:15:00Z', '2026-12-25T01:50:00Z')] },
      { legs: [leg('BUS', 'A', 'B', 'x', 'y')] },
    ],
  }); // prettier-ignore
  assert.equal(r.list.length, 1);
  assert.deepEqual([r.prev, r.next], ['', 'N']);
  const c = J(r.list[0]);
  assert.deepEqual([c.from, c.to, c.changes, c.delay], ['Tokyo', 'Hotel', 1, 5]);
  assert.deepEqual(c.lines.map((l) => l.name), ['Nozomi 1', '12']); // prettier-ignore
  assert.throws(() => t.parsePlan({ error: 'x' }));
});

const Z = loadFeature(
  'connections',
  ['wallToUtc'],
  {},
  appPrelude({ consts: ['clean'], funcs: [] }),
).t;
test('Uhrzeit am Ort → UTC, auch rund um die Zeitumstellung', () => {
  const f = (...a) => new Date(Z.wallToUtc(...a)).toISOString();
  assert.equal(f('2026-12-25', '14:00', 'Asia/Tokyo', 0), '2026-12-25T05:00:00.000Z');
  assert.equal(f('2026-07-01', '14:00', 'Europe/Rome', 0), '2026-07-01T12:00:00.000Z');
  assert.equal(f('2026-10-25', '09:00', 'Europe/Rome', 0), '2026-10-25T08:00:00.000Z');
  assert.equal(f('2026-12-25', '14:00', '', 139.7), '2026-12-25T05:00:00.000Z');
});
const L = loadFeature('leave', ['estimate'], {}, 'var places = [], computedData = [];').t;
test('Weg schätzen: kurz zu Fuß, sonst Bahn oder Bus, da oder zu weit = keine Angabe', () => {
  assert.equal(L.estimate(0.1), null);
  assert.deepEqual(J(L.estimate(1)), { min: 20, walk: true });
  assert.deepEqual(J(L.estimate(5)), { min: 35, walk: false });
  assert.equal(L.estimate(200), null);
  assert.equal(L.estimate(NaN), null);
});

// ── Ablauf ohne Browser: Suche im Tagesplan und Aufbruchszeit ──
const stop = (name) => ({ name, tz: 'Asia/Tokyo' });
const trip = (from, to) => ({
  startTime: from,
  endTime: to,
  legs: [{ mode: 'BUS', displayName: '205', from: stop('A'), to: stop('B'), startTime: from, endTime: to }], // prettier-ignore
});
const fromTo = { a: { lat: 35.01, lng: 135.76 }, b: { lat: 35.04, lng: 135.73 } };
function withApi(answer) {
  const asked = [];
  const f = loadFeature(
    'connections',
    ['find', 'rowHtml', 'inner', 'usable', 'state', 'sigOf'],
    {
      URLSearchParams,
      fetchWithTimeout: async (url) => {
        const q = new URL(url).searchParams;
        asked.push(q);
        return answer(q);
      },
    },
    `${appPrelude({ consts: ['clean'], funcs: ['esc'] })}
     var TRANSPORT = 'Zug';
     function transportMode() { return { label: TRANSPORT }; }
     function todayISO() { return '2026-12-22'; }`,
  );
  return { ...f, asked };
}
const okJson = (d) => ({ ok: true, json: async () => d });

test('Tagesplan-Suche: falsch geschätzte Zeitzone wird genau einmal korrigiert', async () => {
  const c = withApi(() =>
    okJson({ itineraries: [trip('2099-12-25T03:00:00Z', '2099-12-25T03:30:00Z')] }),
  );
  // Länge 100° → Schätzung UTC+7, wirklich UTC+9
  const q = { a: { lat: 35, lng: 100 }, b: { lat: 35.1, lng: 100 }, day: '2099-12-25', time: '14:00' }; // prettier-ignore
  const r = await c.t.find(q);
  assert.deepEqual(c.asked.map((x) => x.get('time')), ['2099-12-25T07:00:00Z', '2099-12-25T05:00:00Z']); // prettier-ignore
  assert.equal(r.target, Date.parse('2099-12-25T05:00:00Z'));
  assert.equal(c.asked[0].get('arriveBy'), 'true');
  await c.t.find({ ...q, cursor: 'P' });
  assert.equal(c.asked.length, 3); // Zone gemerkt, keine zweite Runde
  assert.equal(c.asked[2].get('pageCursor'), 'P');
});
test('Tagesplan-Suche: ohne Uhrzeit wird nach Abfahrten gefragt, ein Fehler kommt an', async () => {
  const c = withApi(() => okJson({ itineraries: [] }));
  const r = await c.t.find({ ...fromTo, day: '2099-12-25' });
  assert.equal(c.asked[0].get('arriveBy'), null);
  assert.equal(r.target, 0);
  const bad = withApi(() => ({ ok: false, status: 503 }));
  await assert.rejects(bad.t.find({ ...fromTo, day: '2099-12-25' }), /503/);
});
test('Etappe: Knopf nur für öffentliche Verkehrsmittel, Reisetage und bekannte Orte', () => {
  const c = withApi(() => okJson({ itineraries: [] }));
  const info = { ...fromTo, day: '2026-12-24', km: 50, to: { id: 7, transport: '' } };
  assert.equal(c.t.usable(info), true);
  assert.equal(c.t.usable({ ...info, day: '2026-12-21' }), false);
  assert.equal(c.t.usable({ ...info, a: null }), false);
  assert.equal(c.t.usable({ ...info, km: 1 }), false);
  assert.match(c.t.inner(info), /data-tc-act="go"/);
  c.t.state.set('7', { sig: c.t.sigOf(info), status: 'fail' });
  assert.match(c.t.inner(info), /nicht erreichbar/);
});

function leaveOn(entries, extra = '') {
  return loadFeature(
    'leave',
    ['plan', 'origin', 'events', 'homeHtml', 'rowHtml', 'choose', 'keyOf'],
    { __entries: entries },
    `${appPrelude({ consts: ['isObj', 'clean', 'isHHMM'], funcs: ['readJsonKey', 'writeJson', 'esc', 'distanceKm', 'atTime', 'localISO', 'parseISODate'] })}
     var places = [], computedData = [{ isoStart: '2099-01-01', isoEnd: '2099-01-05' }], userLocation = null;
     places.push({ name: 'Kyoto', lat: 35.0, lng: 135.76, hotelLat: 34.99, hotelLng: 135.75 });
     function renderDayPlan() {} function renderHome() {}
     function safeSetItem(k, v) { localStorage.setItem(k, v); return true; }
     function todayISO() { return '2099-01-02'; }
     function dayEntries(d) { return __entries.filter((e) => e.ref.day === d); }
     function actTitle(a) { return a.title; }
     function homeNextEntry() { return __entries[0]; }
     ${extra}`,
  );
}
const point = (id, time, lat, o = {}) => ({ kind: 'act', id, done: false, order: id, ref: { title: 'P' + id, day: '2099-01-02', time, lat, lng: 135.76, ...o } }); // prettier-ignore

test('Losgehen: Start ist Unterkunft, voriges Ziel oder der eigene Standort', () => {
  const list = [point(1, '10:00', 35.04), point(2, '14:00', 35.06), point(3, '', 35.02)];
  const L1 = leaveOn(list).t;
  assert.equal(L1.plan(list[0], '2099-01-02').from.name, 'Unterkunft');
  const p2 = L1.plan(list[1], '2099-01-02');
  assert.equal(p2.from.name, 'P1');
  const p3 = L1.plan(list[2], '2099-01-02');
  assert.deepEqual([p3.from.name, p3.leave], ['P2', 0]); // ohne gewählte Verbindung kein Aufbruch
  const here = leaveOn(list, 'userLocation = { lat: 35.03, lng: 135.76 };').t;
  assert.equal(here.plan(list[0], '2099-01-02').from.name, '');
  assert.match(here.homeHtml(list[0]), /ab deinem Standort/);
});
test('Losgehen: nichts bei erledigt, ohne Ort, vergangen, schon da oder viel zu weit', () => {
  const list = [point(1, '10:00', 35.04)];
  const { plan, rowHtml } = leaveOn(list).t;
  assert.equal(plan({ ...list[0], done: true }, '2099-01-02'), null);
  assert.equal(plan(point(1, '10:00', undefined), '2099-01-02'), null);
  assert.equal(plan(list[0], '2099-01-01'), null);
  assert.equal(plan(point(1, '10:00', 34.99, { lng: 135.75 }), '2099-01-02'), null);
  assert.equal(plan(point(1, '10:00', 40), '2099-01-02'), null);
  assert.equal(rowHtml({ ...list[0], done: true }, '2099-01-02'), '');
});
test('Losgehen: mit Mietwagen Fahrzeit über Straßen, kurze Wege zu Fuß, keine Zugverbindung', () => {
  const list = [point(1, '10:00', 35.2)]; // gut 23 km ab der Unterkunft
  const asked = [];
  const car = leaveOn(list);
  car.ctx.window.transit = { carDay: () => true, roadByCar: (a, b) => (asked.push([a, b]), null) };
  const { plan, rowHtml, choose, keyOf } = car.t;
  const guess = plan(list[0], '2099-01-02');
  assert.deepEqual([guess.car, guess.road, guess.walk], [true, false, false]);
  choose(keyOf(list[0], '2099-01-02'), { t: 1, tz: '', line: 'Bus 205' });
  car.ctx.window.transit.roadByCar = () => ({ km: 30, min: 41 });
  const p = plan(list[0], '2099-01-02');
  assert.deepEqual([p.min, p.road, p.exact], [50, true, false]);
  assert.match(rowHtml(list[0], '2099-01-02'), /<span>ca\. 50 Min\. mit dem Auto<\/span>/);
  assert.equal(plan(point(1, '10:00', 34.995, { lng: 135.755 }), '2099-01-02').walk, true);
});
test('Losgehen: der eigene Standort geht nur gerundet an den Routendienst', () => {
  const list = [point(1, '10:00', 35.2)];
  const asked = [];
  const here = leaveOn(list, 'userLocation = { lat: 35.03789, lng: 135.76123 };');
  here.ctx.window.transit = { carDay: () => true, roadByCar: (a) => (asked.push(a), null) };
  here.t.plan(list[0], '2099-01-02');
  assert.deepEqual(J(asked), [{ lat: 35.04, lng: 135.76 }]);
});
test('Losgehen: gewählte Verbindung ersetzt die Schätzung und lässt sich zurücknehmen', () => {
  const list = [point(1, '10:00', 35.04)];
  const { plan, choose, keyOf, rowHtml, homeHtml } = leaveOn(list).t;
  const key = keyOf(list[0], '2099-01-02'),
    t = Date.parse('2099-01-02T00:30:00Z');
  assert.match(rowHtml(list[0], '2099-01-02'), /<span>ca\. \d+ Min\. Weg<\/span>/);
  choose(key, { t, tz: '', line: 'Bus 205' });
  assert.deepEqual([plan(list[0], '2099-01-02').leave, plan(list[0], '2099-01-02').exact], [t, true]); // prettier-ignore
  assert.match(rowHtml(list[0], '2099-01-02'), /<span>Bus 205<\/span>/); // keine Uhrzeit im Tagesplan
  assert.match(homeHtml(list[0]), /Losgehen um \d\d:\d\d/);
  choose(key, null);
  assert.equal(plan(list[0], '2099-01-02').exact, false);
});

test('Verbindungsliste: Ortszeit, Umstiege, Folgetag, fremde Namen ohne HTML', () => {
  const c = withApi(() => okJson({ itineraries: [] }));
  const html = c.t.rowHtml(
    {
      dep: Date.parse('2026-12-24T13:00:00Z'),
      arr: Date.parse('2026-12-24T16:30:00Z'),
      depTz: 'Asia/Tokyo',
      arrTz: 'Asia/Tokyo',
      from: '<i>A',
      to: 'B',
      delay: 4,
      changes: 2,
      lines: [
        { mode: 'BUS', name: '205' },
        { mode: 'FERRY', name: 'Boot' },
        { mode: 'AIRPLANE', name: 'NH 1' },
      ],
    },
    '2026-12-23',
  );
  assert.match(html, /22:00 – 01:30/);
  assert.match(html, /2 Umstiege/);
  assert.match(html, /\+1 Tag/);
  assert.match(html, /\+4 Min\. verspätet/);
  assert.doesNotMatch(html, /<i>A/);
});
test('Losgehen: Benachrichtigung 10 Min. vor der gewählten Verbindung, sonst keine', () => {
  const now = new Date();
  now.setDate(now.getDate() + 1);
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; // prettier-ignore
  const list = [point(1, '10:00', 35.04, { day: iso }), point(2, '', 35.05, { day: iso })];
  const f = leaveOn(
    list,
    `todayISO = () => '${iso}'; computedData[0] = { isoStart: '2000-01-01', isoEnd: '2099-01-05' };`,
  ).t;
  assert.equal(f.events().length, 0); // auch nicht mit einer früher gespeicherten Uhrzeit
  const t = now.getTime();
  f.choose(f.keyOf(list[1], iso), { t, tz: '', line: 'Bus 205' });
  const ev = J(f.events());
  assert.equal(ev.length, 1);
  assert.equal(ev[0].kind, 'go');
  assert.equal(ev[0].notifyFrom, t - 6e5);
  assert.match(ev[0].text, /Losgehen um \d\d:\d\d: P2, Bus 205/);
});
