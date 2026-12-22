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
