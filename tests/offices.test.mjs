import test from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './helpers.mjs';

// „Japan Meteorological Agency“ stand als Sehenswürdigkeit in der Liste: Behörden sind Büros.
const app = loadApp({
  consts: [
    'NOT_SIGHT_TITLE_RE',
    'OFFICE_TITLE_RE',
    'OFFICE_KEEP_RE',
    'notSightTitle',
    'famousAnyway',
    'nonSightByName',
    'EVENT_TITLE_RE',
  ],
  funcs: ['sightNotable'],
  // grabConst zählt Klammern und stolpert über „[^)]“ in dieser Regel
  globals: { window: {}, DAM_TITLE_RE: /ダム/ },
});
const sight = (title, more = {}) => ({ type: '🏯 Sehenswürdigkeit', title, ...more });

test('Behörden und Ämter sind keine Sehenswürdigkeiten', () => {
  for (const t of [
    'Japan Meteorological Agency',
    'Ministry of Justice (Japan)',
    'Embassy of Canada, Tokyo',
    'Canadian Embassy',
    'Tokyo Metropolitan Police Department',
    'Shibuya Ward Office',
    'Bundesministerium der Finanzen',
    'Kanadische Botschaft in Berlin',
    'Finanzamt Mitte',
    '気象庁',
    '千代田区役所',
    '駐日英国大使館',
    '神田警察署',
  ])
    assert.equal(app.notSightTitle(t), true, t);
});

test('Sehenswerte Amtsgebäude bleiben', () => {
  for (const t of [
    'Tokyo Metropolitan Government Building',
    '東京都庁',
    '東京都庁舎',
    'National Diet Building',
    'Former Hokkaidō Government Office Building',
    '北海道庁旧本庁舎',
    'Old British Consulate of Hakodate',
    'Police Museum',
    'Imperial Palace',
    'Austrian Parliament Building',
    'Reichstagsgebäude',
    'Altes Finanzamt',
    'Bank of Japan Headquarters',
    'Park Court',
  ])
    assert.equal(app.notSightTitle(t), false, t);
});

test('Schon gespeicherte Behörden fallen heraus, geschützte und bekannte bleiben', async () => {
  assert.equal(app.nonSightByName(sight('Canadian Embassy')), true);
  assert.equal(
    app.nonSightByName(
      sight('Japan Meteorological Agency', { titleDe: 'Japanischer Wetterdienst' }),
    ),
    true,
  );
  assert.equal(app.nonSightByName(sight('Imperial Household Agency', { voyage: 'x' })), false);
  assert.equal(app.nonSightByName(sight('Tokyo Metropolitan Government Building')), false);
  assert.equal(
    await app.sightNotable({ title: 'Japan Meteorological Agency', srcs: ['Wikipedia'] }),
    false,
  );
});
