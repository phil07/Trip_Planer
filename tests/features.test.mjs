// Tests für die Feature-Module: Öffnungszeiten, Verbindungen, Notfall, Wetter, Erinnerungen, Teilen.
// Lädt die echten Skripte aus Trip-Planer/features in eine vm mit Fake-Browser (siehe helpers.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadFeature, appPrelude, makeStorage, J } from './helpers.mjs';

const prelude =
  appPrelude({
    consts: [
      'isObj',
      'finiteOr',
      'isHHMM',
      'HOURS_SOURCES',
      'TRANSPORT_MODES',
      'TRANSPORT_MODE_KEYS',
      'clean',
      'ico',
      'readJsonKey_',
      'escHtml',
      'transportInto',
    ].filter((n) => n !== 'readJsonKey_'),
    funcs: [
      'distanceKm',
      'parseISODate',
      'localISO',
      'esc',
      'normHours',
      'transportMode',
      'transportModeText',
      'normTransport',
      'readJsonKey',
      'writeJson',
      'atTime',
    ],
  }) +
  '\nvar places = [], computedData = [], tripCountry = "", arrivalTransport = "";\nconst DEFAULT_CHECKOUT = "11:00";\nfunction safeSetItem(k, v) { localStorage.setItem(k, v); return true; }\n';

// ───────────────────────── Öffnungszeiten ─────────────────────────
const OH = loadFeature(
  'openinghours',
  ['fromOsm', 'issues', 'inWindow', 'parseDaySel'],
  {},
  prelude,
);
const osm = (s) => {
  const r = OH.t.fromOsm(s);
  return r && J(r);
};

test('fromOsm: Standardformen', () => {
  assert.deepEqual(osm('Tu-Su 09:30-17:00; Mo off'), {
    closed: [1],
    from: '09:30',
    to: '17:00',
    src: 'OpenStreetMap',
  });
  assert.deepEqual(osm('Mo-Fr 10:00-18:00; Sa,Su 10:00-17:00'), {
    closed: [],
    from: '10:00',
    to: '18:00',
    src: 'OpenStreetMap',
  });
  assert.deepEqual(osm('09:00-17:00'), {
    closed: [],
    from: '09:00',
    to: '17:00',
    src: 'OpenStreetMap',
  });
  assert.deepEqual(osm('10:00-14:00,17:00-22:00'), {
    closed: [],
    from: '10:00',
    to: '22:00',
    src: 'OpenStreetMap',
  });
});
test('fromOsm: Ruhetage Samstag/Sonntag', () => {
  assert.deepEqual(osm('Mo-Fr 08:00-16:00').closed, [0, 6]);
});
test('fromOsm: Wochenend-Bereich Fr-Mo läuft zyklisch', () => {
  assert.deepEqual(osm('Fr-Mo 10:00-18:00').closed, [2, 3, 4]);
});
test('fromOsm: über Mitternacht und 24:00', () => {
  assert.equal(osm('Mo-Su 18:00-02:00').to, '02:00');
  assert.equal(osm('Mo-Su 08:00-24:00').to, '23:59');
});
test('fromOsm: Feiertags-Regeln werden übersprungen', () => {
  assert.deepEqual(osm('Mo-Fr 09:00-17:00; PH off').closed, [0, 6]);
});
test('fromOsm: Unverständliches oder Mehrdeutiges ergibt null', () => {
  for (const s of [
    '24/7',
    '',
    '   ',
    null,
    5,
    'Jan-Mar Mo 09:00-10:00',
    'Mo-Fr',
    'sunrise-sunset',
    'PH off',
    'x'.repeat(600),
    'Mo-Fr 25:00-26:00',
  ]) {
    assert.equal(OH.t.fromOsm(s), null, `sollte null sein: ${s}`);
  }
});
test('inWindow: normal und über Mitternacht', () => {
  assert.equal(OH.t.inWindow('12:00', { from: '09:00', to: '17:00' }), true);
  assert.equal(OH.t.inWindow('18:00', { from: '09:00', to: '17:00' }), false);
  assert.equal(OH.t.inWindow('01:00', { from: '18:00', to: '02:00' }), true);
  assert.equal(OH.t.inWindow('12:00', { from: '18:00', to: '02:00' }), false);
});
test('issues: Ruhetag, Zeitfenster, Museum am Montag', () => {
  const mon = '2026-10-26',
    tue = '2026-10-27'; // 26.10.2026 = Montag
  const h = { closed: [1], from: '09:00', to: '17:00', src: 'manual' };
  assert.equal(OH.t.issues({ day: mon, hours: h })[0].text, 'Ruhetag am Montag');
  assert.match(
    OH.t.issues({ day: tue, time: '20:00', hours: h })[0].text,
    /Außerhalb der Öffnungszeit \(09:00–17:00 Uhr\)/,
  );
  assert.deepEqual(J(OH.t.issues({ day: tue, time: '10:00', hours: h })), []);
  vm.runInContext(`var tripCountry = 'Japan'`, OH.ctx);
  assert.equal(OH.t.issues({ day: mon, type: 'Museum', title: 'Kunstmuseum' })[0].level, 'info');
  vm.runInContext(`tripCountry = ''`, OH.ctx);
  assert.deepEqual(J(OH.t.issues({ day: mon, type: 'Museum', title: 'Kunstmuseum' })), []);
  assert.deepEqual(J(OH.t.issues({ day: tue, type: 'Museum', title: 'Kunstmuseum' })), []);
  assert.deepEqual(J(OH.t.issues({ title: 'ohne Tag', hours: h })), []);
  assert.deepEqual(J(OH.t.issues({ day: 'kaputt', hours: h })), []);
  assert.deepEqual(J(OH.t.issues(null)), []);
});

// Sprache im vm-Kontext umstellen, ohne DOM: core/i18n.js liest i18nLang bei jedem t()-Aufruf.
const setLang = (ctx, l) => vm.runInContext(`i18nLang = ${JSON.stringify(l)}`, ctx);
test('issues: Texte folgen der Sprache, auch Wochentage (ohne Neuladen)', () => {
  const mon = '2026-10-26';
  const h = { closed: [1], from: '09:00', to: '17:00', src: 'manual' };
  setLang(OH.ctx, 'en');
  try {
    assert.equal(OH.t.issues({ day: mon, hours: h })[0].text, 'Closed on Monday');
    assert.equal(
      OH.t.issues({ day: '2026-10-27', time: '20:00', hours: h })[0].text,
      'Outside opening hours (09:00–17:00)',
    );
  } finally {
    setLang(OH.ctx, 'de');
  }
  assert.equal(OH.t.issues({ day: mon, hours: h })[0].text, 'Ruhetag am Montag');
});

// ───────────────────────── Verbindungen ─────────────────────────
const TR = loadFeature(
  'transit',
  [
    'estimate',
    'estimateFor',
    'fmtDuration',
    'fmtKm',
    'endpoint',
    'isJapan',
    'summaryText',
    'connectionHtml',
    'MODES',
    'legInfo',
    'carDay',
  ],
  {},
  prelude,
);
const TOKYO = { lat: 35.681, lng: 139.767 },
  OSAKA = { lat: 34.702, lng: 135.495 },
  BERLIN = { lat: 52.52, lng: 13.405 },
  ROM = { lat: 41.9, lng: 12.5 };
const km = (a, b) =>
  6371 *
  2 *
  Math.asin(
    Math.sqrt(
      Math.sin(((b.lat - a.lat) * Math.PI) / 360) ** 2 +
        Math.cos((a.lat * Math.PI) / 180) *
          Math.cos((b.lat * Math.PI) / 180) *
          Math.sin(((b.lng - a.lng) * Math.PI) / 360) ** 2,
    ),
  );

test('fmtDuration: auf 5 Minuten gerundet, Stunden und Minuten', () => {
  assert.equal(TR.t.fmtDuration(0), '5 Min.');
  assert.equal(TR.t.fmtDuration(42), '40 Min.');
  assert.equal(TR.t.fmtDuration(60), '1 Std.');
  assert.equal(TR.t.fmtDuration(95), '1 Std. 35 Min.');
  assert.equal(TR.t.fmtDuration(300), '5 Std.');
});
test('fmtKm: Komma unter 10 km, sonst ganze Zahl', () => {
  assert.equal(TR.t.fmtKm(4.26), '4,3 km');
  assert.equal(TR.t.fmtKm(12.6), '13 km');
});
test('estimateFor: unbekanntes Verkehrsmittel → null', () => {
  assert.equal(TR.t.estimateFor('Rakete', TOKYO, OSAKA, 400), null);
  assert.equal(TR.t.estimateFor('Ausstehend', TOKYO, OSAKA, 400), null);
});
test('estimateFor: Flug ist auf langen Strecken schneller als Auto und Zug', () => {
  const d = km(BERLIN, { lat: 40.64, lng: -73.78 }); // Berlin–New York
  const fl = TR.t.estimateFor('Flug', BERLIN, { lat: 40.64, lng: -73.78 }, d);
  const car = TR.t.estimateFor('Mietwagen', BERLIN, { lat: 40.64, lng: -73.78 }, d);
  const train = TR.t.estimateFor('Zug', BERLIN, { lat: 40.64, lng: -73.78 }, d);
  assert.ok(fl.min < car.min && fl.min < train.min);
  assert.ok(fl.note.includes('Flughafen'));
  assert.equal(fl.mode, 'Flug');
});
test('estimateFor: kurze Flüge haben mindestens 30 Min. Flugzeit plus Flughafen-Aufwand', () => {
  assert.ok(TR.t.estimateFor('Flug', TOKYO, OSAKA, 10).min >= 30 + 180);
});
test('estimateFor: Zu Fuß braucht auf 5 km etwa 1,25 Std., Auto ist schneller als Bus', () => {
  const w = TR.t.estimateFor('Zu Fuß', TOKYO, OSAKA, 5);
  assert.ok(Math.abs(w.min - ((5 * 1.25) / 5) * 60) < 1e-6);
  assert.ok(
    TR.t.estimateFor('Mietwagen', ROM, BERLIN, 1200).min <
      TR.t.estimateFor('Bus', ROM, BERLIN, 1200).min,
  );
});
test('estimateFor: Strecke wird je Verkehrsmittel aus der Luftlinie hochgerechnet; Fähre langsam', () => {
  assert.equal(TR.t.estimateFor('Flug', TOKYO, OSAKA, 100).dist, 100);
  assert.equal(TR.t.estimateFor('Bus', TOKYO, OSAKA, 100).dist, 130);
  assert.equal(TR.t.estimateFor('Mietwagen', TOKYO, OSAKA, 100).gm, 'driving');
  assert.equal(TR.t.estimateFor('Zu Fuß', TOKYO, OSAKA, 3).gm, 'walking');
  assert.ok(
    TR.t.estimateFor('Fähre', TOKYO, OSAKA, 60).min >
      TR.t.estimateFor('Bus', TOKYO, OSAKA, 60).min - 1,
  );
});
test('estimateFor: Zug in Japan nutzt das Schnellzug-Netz (Tokio–Osaka deutlich unter 4 Std.), Zug im Ausland nicht', () => {
  const d = km(TOKYO, OSAKA);
  const jp = TR.t.estimateFor('Zug', TOKYO, OSAKA, d);
  assert.equal(jp.mode, 'Zug');
  assert.ok(jp.min > 120 && jp.min < 240, `Japan-Zug ${jp.min}`);
  const eu = TR.t.estimateFor('Zug', BERLIN, ROM, km(BERLIN, ROM));
  assert.ok(eu.min > jp.min);
  assert.equal(eu.mode, 'Zug');
});
test('estimate (Japan): kurze Strecken per Regionalzug, ohne Shinkansen-Anbindung nur langsam', () => {
  assert.ok(TR.t.estimate(TOKYO, { lat: 35.45, lng: 139.63 }, 30).min < 60);
});
test('isJapan / endpoint', () => {
  assert.equal(TR.t.isJapan(TOKYO), true);
  assert.equal(TR.t.isJapan(BERLIN), false);
  assert.equal(TR.t.endpoint({ lat: 0, lng: 0 }), null);
  assert.equal(TR.t.endpoint({ name: 'x' }), null);
  assert.deepEqual(J(TR.t.endpoint({ lat: 1, lng: 2 })), { lat: 1, lng: 2, hotel: false });
  assert.deepEqual(J(TR.t.endpoint({ lat: 1, lng: 2, hotelLat: 3, hotelLng: 4 })), {
    lat: 3,
    lng: 4,
    hotel: true,
  });
});
test('legInfo: Etappe mit Koordinaten – Schätzung folgt dem gewählten Transportmittel', () => {
  TR.ctx.places = [
    { name: 'Tokio (Ankunft)', ...TOKYO },
    { name: 'Osaka', ...OSAKA, transport: 'Flug' },
  ];
  TR.ctx.computedData = [{ isoEnd: '2026-10-25' }];
  const info = TR.t.legInfo(0);
  assert.equal(info.fromName, 'Tokio');
  assert.equal(info.toName, 'Osaka');
  assert.equal(info.day, '2026-10-25');
  assert.equal(info.est.mode, 'Flug');
  assert.match(TR.t.summaryText(info), /^Flug · ca\. \d+ km · ca\. \d/);
  assert.match(info.gmaps, /travelmode=transit$/);
  TR.ctx.places[1].transport = 'Mietwagen';
  assert.match(TR.t.legInfo(0).gmaps, /travelmode=driving$/);
  assert.equal(TR.t.legInfo(5), null);
});
test('carDay: Anreise zur ersten Station mit dem Auto', () => {
  TR.ctx.places = [{ name: 'Tokio', ...TOKYO, transport: 'Ausstehend' }];
  TR.ctx.computedData = [{ isoStart: '2026-10-25', isoEnd: '2026-10-27' }];
  TR.ctx.arrivalTransport = 'Mietwagen';
  assert.equal(TR.t.carDay('2026-10-26'), true);
  TR.ctx.arrivalTransport = '';
  assert.equal(TR.t.carDay('2026-10-26'), false);
});
test('carDay: Wechseltag nach der Etappe, sonst nach der Anreise zur Station', () => {
  TR.ctx.places = [
    { name: 'Tokio', ...TOKYO, transport: 'Flug · LH 716' },
    { name: 'Osaka', ...OSAKA, transport: 'Mietwagen' },
    { name: 'Rom', ...ROM, transport: 'Zug' },
  ];
  TR.ctx.computedData = [
    { isoStart: '2026-10-25', isoEnd: '2026-10-27' },
    { isoStart: '2026-10-27', isoEnd: '2026-10-29' },
    { isoStart: '2026-10-29', isoEnd: '2026-10-31' },
  ];
  assert.deepEqual(
    ['2026-10-25', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-11-05'].map((d) =>
      TR.t.carDay(d),
    ),
    [false, true, true, false, false, false],
  );
});
test('legInfo: ohne Koordinaten Distanz unbekannt, Google-Link nutzt Namen', () => {
  TR.ctx.places = [
    { name: 'Alt', hotel: 'Hotel A' },
    { name: 'Neu', hotel: '' },
  ];
  const info = TR.t.legInfo(0);
  assert.equal(info.km, null);
  assert.equal(TR.t.summaryText(info), 'Distanz unbekannt (keine Koordinaten)');
  assert.ok(info.gmaps.includes('origin=' + encodeURIComponent('Hotel A, Alt')));
  assert.ok(info.gmaps.includes('destination=Neu'));
});
test('legInfo: ohne Transportmittel Standard „Zug“', () => {
  TR.ctx.places = [
    { name: 'A', ...TOKYO },
    { name: 'B', ...OSAKA, transport: 'Ausstehend' },
  ];
  assert.equal(TR.t.legInfo(0).est.mode, 'Zug');
});
test('connectionHtml: maskiert Eingaben und zeigt Abfahrt/Sitzplatz', () => {
  assert.equal(TR.t.connectionHtml(null), '');
  const h = TR.t.connectionHtml({ train: 'Hikari <b>', dep: '09:30', seat: '12A', note: '<img>' });
  assert.ok(h.includes('Hikari &lt;b&gt; · ab 09:30 Uhr · Sitz 12A'));
  assert.ok(h.includes('&lt;img&gt;') && !h.includes('<img>'));
});

const TR2 = loadFeature(
  'transit',
  ['bookedMinutes', 'nearestShinkansen', 'isOpenLeg', 'isBooked', 'lineText', 'applyLabels'],
  {},
  prelude,
);
test('Verbindungen: gebuchte Dauer aus Ab/An, auch über Mitternacht; ungültige Zeiten → null', () => {
  assert.equal(TR2.t.bookedMinutes({ dep: '10:03', arr: '12:33' }), 150);
  assert.equal(TR2.t.bookedMinutes({ dep: '23:30', arr: '00:15' }), 45);
  assert.equal(TR2.t.bookedMinutes({ dep: '10:00', arr: '10:00' }), 1440);
  assert.equal(TR2.t.bookedMinutes({ dep: '9:00', arr: '10:00' }), null);
  assert.equal(TR2.t.bookedMinutes(null), null);
});
test('Verbindungen: offene Etappe, gebuchte Etappe, nächster Shinkansen-Bahnhof', () => {
  assert.equal(TR2.t.isOpenLeg({ to: { transport: '' } }), true);
  assert.equal(TR2.t.isOpenLeg({ to: { transport: 'Ausstehend' } }), true);
  assert.equal(TR2.t.isOpenLeg({ to: { transport: 'Zug' } }), false);
  assert.equal(TR2.t.isBooked({ train: 'Nozomi 21' }, 'x'), true);
  assert.equal(TR2.t.isBooked({}, 'x'), false);
  TR2.win.documentsFeature = { byRef: (r) => (r === 'leg1' ? [{ id: 1 }] : []) };
  assert.equal(TR2.t.isBooked(null, 'leg1'), true);
  const { st, d } = TR2.t.nearestShinkansen({ lat: 35.681, lng: 139.767 }); // Tokio Hbf.
  assert.ok(st && d < 2, `Abstand ${d}`);
});
test('Verbindungen: eingeklappte Zeile mit Zugnummer und Abfahrt', () => {
  const info = {
    km: 400,
    est: { mode: 'Shinkansen', dist: 400, min: 150, road: false },
    to: { transit: { train: 'Nozomi 21', dep: '10:03', arr: '12:33' } },
  };
  assert.equal(
    TR2.t.lineText(info),
    'Shinkansen · ca. 400 km · 2 Std. 30 Min. · Nozomi 21 · ab 10:03',
  );
  assert.equal(TR2.t.lineText({ km: null, to: {} }), 'Distanz unbekannt (keine Koordinaten)');
});

// ───────────────────────── Notfall ─────────────────────────
const EM = loadFeature(
  'emergency',
  [
    'urgentFor',
    'telHref',
    'normalize',
    'NUMBERS',
    'allergySentence',
    'SENTENCES',
    'ALLERGENS',
    'FIELDS',
  ],
  {},
  prelude,
);

test('NUMBERS: ≥ 40 Länder, nur Ziffern, Japan korrekt', () => {
  const n = J(EM.t.NUMBERS);
  assert.ok(Object.keys(n).length >= 40);
  for (const [land, v] of Object.entries(n))
    for (const [k, num] of Object.entries(v)) {
      assert.match(num, /^\d{2,5}$/, `${land}.${k}=${num}`);
      assert.ok('epafgt'.includes(k), `Art ${k} bei ${land}`);
    }
  assert.deepEqual(n.Japan, { p: '110', a: '119', f: '119' });
  assert.equal(n.Italien.e, '112');
});
test('urgentFor: gleiche Nummern werden zu einer Kachel, unbekanntes Land → 112', () => {
  const jp = J(EM.t.urgentFor('Japan'));
  assert.deepEqual(
    jp.map((x) => [x.show, x.title]),
    [
      ['110', 'Polizei'],
      ['119', 'Rettungsdienst & Feuerwehr'],
    ],
  );
  assert.ok(jp.every((x) => x.urgent && x.tel === x.show));
  const it = J(EM.t.urgentFor('Italien'));
  assert.deepEqual(
    it.map((x) => x.show),
    ['112', '113', '118', '115'],
  );
  const unknown = J(EM.t.urgentFor('Atlantis'));
  assert.deepEqual(
    unknown.map((x) => [x.show, x.title]),
    [['112', 'Notruf']],
  );
  assert.deepEqual(
    J(EM.t.urgentFor('')).map((x) => x.show),
    ['112'],
  );
});
test('telHref: nur gültige Rufnummern, Schutz vor Müll', () => {
  assert.equal(EM.t.telHref('+49 30 5000 0'), 'tel:+4930 50000'.replace(' ', ''));
  assert.equal(EM.t.telHref('0049 30 123456'), 'tel:+4930123456');
  assert.equal(EM.t.telHref('110'), 'tel:110');
  assert.equal(EM.t.telHref('12'), '');
  assert.equal(EM.t.telHref(''), '');
  assert.equal(EM.t.telHref(null), '');
  assert.equal(EM.t.telHref('1'.repeat(30)), '');
  assert.ok(!EM.t.telHref('javascript:alert(1)123').includes('javascript'));
});
test('normalize (Notfall-Ausweis): nur bekannte Felder, Länge begrenzt, Blutgruppe aus fester Liste', () => {
  const n = J(
    EM.t.normalize({
      name: '  Anna\u0000 Beispiel ',
      blood: '0-',
      allergies: 'x'.repeat(999),
      fremd: 'y',
      policy: 5,
    }),
  );
  assert.equal(n.name, 'Anna Beispiel');
  assert.equal(n.blood, '0−');
  assert.equal(n.allergies.length, 300);
  assert.equal(n.policy, '');
  assert.ok(!('fremd' in n));
  assert.equal(J(EM.t.normalize({ blood: 'Z+' })).blood, '');
  assert.equal(J(EM.t.normalize(null)).name, '');
  assert.equal(J(EM.t.normalize([1])).name, '');
});
test('Notfall-Sätze: vollständig (Japanisch, Lautschrift, Deutsch) und Allergiesatz mit Auslöser', () => {
  for (const s of J(EM.t.SENTENCES)) assert.ok(s.length === 3 && s.every((x) => x.length > 1));
  for (const a of J(EM.t.ALLERGENS)) assert.ok(a.length === 3 && a.every((x) => x.length > 0));
  assert.deepEqual(J(EM.t.allergySentence(['卵', 'tamago', 'Ei'])), [
    '私は卵アレルギーがあります。',
    'Watashi wa tamago arerugī ga arimasu.',
    'Ich habe eine Allergie gegen Ei.',
  ]);
  assert.equal(J(EM.t.allergySentence(null))[0], '私はアレルギーがあります。');
});

// ───────────────────────── Wetter ─────────────────────────
const WX = loadFeature('weather', ['wxInfo', 'normDay', 'num'], {}, prelude);
test('wxInfo: WMO-Codes auf Text abbilden', () => {
  const txt = (c) => J(WX.t.wxInfo(c))[2];
  assert.equal(txt(0), 'Sonnig');
  assert.equal(txt(3), 'Bedeckt');
  assert.equal(txt(45), 'Nebel');
  assert.equal(txt(53), 'Nieselregen');
  assert.equal(txt(63), 'Regen');
  assert.equal(txt(81), 'Regen');
  assert.equal(txt(73), 'Schnee');
  assert.equal(txt(95), 'Gewitter');
  assert.equal(txt(999), 'Wetter');
  assert.equal(txt('x'), 'Wetter');
});
test('normDay: nur gültige Tage mit Zahlen in sinnvollen Grenzen', () => {
  assert.equal(WX.t.normDay(null), null);
  assert.equal(WX.t.normDay({ d: '25.10.2026' }), null);
  assert.deepEqual(J(WX.t.normDay({ d: '2026-10-25', code: 61, tmin: 8, tmax: 17, pop: 70 })), {
    d: '2026-10-25',
    code: 61,
    tmin: 8,
    tmax: 17,
    pop: 70,
  });
  assert.deepEqual(J(WX.t.normDay({ d: '2026-10-25', code: 500, tmin: 'x', tmax: 200, pop: -1 })), {
    d: '2026-10-25',
    code: null,
    tmin: null,
    tmax: null,
    pop: null,
  });
});

const WX2 = loadFeature(
  'weather',
  ['normHour', 'loadCache', 'saveCache', 'wxIcon', 'isNight', 'fmtPop', 'fmtT', 'isRain'],
  {},
  prelude,
);
test('normHour: nur Stunden im Format JJJJ-MM-TTTHH:MM, Werte begrenzt', () => {
  assert.equal(WX2.t.normHour({ h: '2026-10-25 08:00' }), null);
  assert.equal(WX2.t.normHour(null), null);
  assert.deepEqual(J(WX2.t.normHour({ h: '2026-10-25T08:00', code: 2, t: 14.5, pop: 30 })), {
    h: '2026-10-25T08:00',
    code: 2,
    t: 14.5,
    pop: 30,
  });
  assert.equal(WX2.t.normHour({ h: '2026-10-25T08:00', t: 99 }).t, null);
});
test('Wetter-Cache: kaputte Einträge fliegen raus, beim Speichern bleiben die 24 neuesten', () => {
  const ls = WX2.ctx.localStorage;
  ls.setItem(
    'tp_weather_cache',
    JSON.stringify({
      geo: { ok: { lat: 35, lng: 139, t: 5 }, bad: { lat: 'x', lng: 1, t: 1 }, nope: 3 },
      fc: {
        a: { t: 10, days: [{ d: '2026-10-25', code: 1 }, { d: 'kaputt' }], hours: 'x' },
        leer: { t: 10, days: [] },
      },
    }),
  );
  const c = J(WX2.t.loadCache());
  assert.deepEqual(Object.keys(c.geo), ['ok']);
  assert.deepEqual(Object.keys(c.fc), ['a']);
  assert.equal(c.fc.a.days.length, 1);
  assert.deepEqual(c.fc.a.hours, []);
  const many = { geo: {}, fc: {} };
  for (let i = 0; i < 30; i++) many.geo['k' + i] = { lat: 1, lng: 1, t: i };
  WX2.t.saveCache(many);
  const saved = JSON.parse(ls.getItem('tp_weather_cache'));
  assert.equal(Object.keys(saved.geo).length, 24);
  assert.ok(!('k0' in saved.geo) && 'k29' in saved.geo);
});
test('Wetter-Anzeige: Nacht-Symbol, Formate, Regen ab 60 %', () => {
  assert.equal(WX2.t.isNight('2026-10-25T05:00'), true);
  assert.equal(WX2.t.isNight('2026-10-25T12:00'), false);
  assert.equal(WX2.t.isNight('2026-10-25T20:00'), true);
  assert.equal(WX2.t.fmtPop(null), '–');
  assert.equal(WX2.t.fmtPop(42.6), '43 %');
  assert.equal(WX2.t.fmtT(17.6), '18°');
  assert.equal(WX2.t.fmtT(null), '–');
  assert.equal(WX2.t.isRain({ pop: 60 }), true);
  assert.equal(WX2.t.isRain({ pop: 59 }), false);
  assert.ok(!WX2.t.isRain({ pop: null }));
  // ohne SVG-Satz (wxicons.js nicht geladen): Phosphor-Symbol als Rückfall
  assert.match(WX2.t.wxIcon(0, false), /wx-glyph/);
  WX2.win.wxSvg = (k) => `<svg data-k="${k}"></svg>`;
  assert.match(WX2.t.wxIcon(0, true), /data-k="moon"/);
  assert.match(WX2.t.wxIcon(0, false), /data-k="sun"/);
  assert.match(WX2.t.wxIcon(63, false), /data-k="rain"/);
  assert.match(WX2.t.wxIcon(45, false), /data-k="fog"/);
});

// ───────────────────────── Erinnerungen ─────────────────────────
const RM = loadFeature(
  'reminders',
  ['validHHMM', 'shiftDay', 'at', 'cleanMap', 'loadSettings'],
  {},
  prelude,
);
test('validHHMM / shiftDay / at', () => {
  assert.equal(RM.t.validHHMM('19:00'), true);
  assert.equal(RM.t.validHHMM('24:00'), false);
  assert.equal(RM.t.validHHMM('7:00'), false);
  assert.equal(RM.t.shiftDay('2026-10-31', 1), '2026-11-01');
  assert.equal(RM.t.shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(new Date(RM.t.at('2026-10-25', '08:30')).getHours(), 8);
});
test('cleanMap: alte, ungültige und überlange Einträge werden verworfen', () => {
  const now = Date.now();
  const out = J(RM.t.cleanMap({ a: now, b: now - 100 * 864e5, c: 'x', ['k'.repeat(300)]: now }));
  assert.deepEqual(Object.keys(out), ['a']);
  assert.deepEqual(J(RM.t.cleanMap(null)), {});
});
test('loadSettings: Standard alles an um 19:00, alte Einstellung on:false schaltet alles aus, Arten einzeln', () => {
  assert.deepEqual(J(RM.t.loadSettings()), {
    eveOn: true,
    dayOn: true,
    todoOn: true,
    goOn: true,
    eve: '19:00',
    on: true,
  });
  RM.ctx.localStorage.setItem('tp_reminders', JSON.stringify({ on: false, eve: '99:99' }));
  assert.deepEqual(J(RM.t.loadSettings()), {
    eveOn: false,
    dayOn: false,
    todoOn: false,
    goOn: false,
    eve: '19:00',
    on: false,
  });
  RM.ctx.localStorage.setItem(
    'tp_reminders',
    JSON.stringify({ eve: '20:15', dayOn: false, todoOn: false }),
  );
  const s = J(RM.t.loadSettings());
  assert.equal(s.eve, '20:15');
  assert.equal(s.eveOn, true);
  assert.equal(s.dayOn, false);
  assert.equal(s.on, true);
});

const RM2 = loadFeature(
  'reminders',
  ['todoEvents', 'buildEvents', 'at'],
  {},
  prelude + '\n' + appPrelude({ consts: ['clampNights', 'fmtDate'] }),
);
const ON = { eveOn: true, dayOn: true, todoOn: true, eve: '19:00', on: true };
test('Erinnerungen: ToDo mit Uhrzeit → 24 h vorher und zur Fälligkeit, erledigte und ohne Datum nicht', () => {
  RM2.win.todos = {
    load: () => [
      { id: 'a', t: 'JR Pass abholen', due: '2026-10-25', dueTime: '15:00', done: false },
      { id: 'b', t: 'erledigt', due: '2026-10-25', done: true },
      { id: 'c', t: 'ohne Datum', due: '', done: false },
    ],
  };
  const ev = J(RM2.t.todoEvents());
  assert.equal(ev.length, 2);
  const deadline = RM2.t.at('2026-10-25', '15:00');
  assert.equal(ev[0].notifyTo, deadline);
  assert.equal(ev[0].notifyFrom, deadline - 864e5);
  assert.equal(ev[0].text, 'ToDo fällig morgen um 15:00: JR Pass abholen');
  assert.equal(ev[1].text, 'ToDo jetzt fällig: JR Pass abholen');
  assert.equal(ev[1].notifyFrom, deadline);
});
test('Erinnerungen: Beginn in der Nacht wird auf 7 Uhr verschoben, ohne Uhrzeit gilt das Tagesende', () => {
  RM2.win.todos = { load: () => [{ id: 'n', t: 'Nacht', due: '2026-10-25', dueTime: '02:00' }] };
  const [first] = J(RM2.t.todoEvents());
  // 24 h vorher wäre 02:00 am Vortag → erst um 07:00
  assert.equal(new Date(first.notifyFrom).getHours(), 7);
  assert.ok(first.notifyFrom < first.notifyTo);
  RM2.win.todos = { load: () => [{ id: 'e', t: 'Tagesende', due: '2026-10-25' }] };
  const evs = J(RM2.t.todoEvents());
  assert.equal(evs.length, 1);
  assert.equal(new Date(evs[0].notifyTo).getHours(), 23);
  // 23:59 minus 24 h liegt in der Nacht → 7 Uhr am Fälligkeitstag, also „heute“
  assert.equal(evs[0].text, 'ToDo fällig heute: Tagesende');
  assert.equal(new Date(evs[0].notifyFrom).getHours(), 7);
});
test('Erinnerungen: Vorabend und Abreisetag je Station, Arten einzeln abschaltbar', () => {
  RM2.win.todos = { load: () => [] };
  RM2.ctx.places.push(
    { name: 'Osaka', nights: 2, checkout: '10:00' },
    { name: 'Kyoto', nights: 1 },
  );
  RM2.ctx.computedData.push(
    { isoStart: '2026-10-20', isoEnd: '2026-10-22' },
    { isoStart: '2026-10-22', isoEnd: '2026-10-23' },
  );
  const all = J(RM2.t.buildEvents(ON));
  const texts = all.map((e) => e.text);
  assert.ok(texts.includes("Morgen geht's los nach Osaka"));
  assert.ok(texts.includes("Morgen geht's nach Kyoto – Check-out bis 10:00"));
  assert.ok(
    texts.includes("Heute geht's nach Hause – Rückreise ab Kyoto – Check-out nicht vergessen"),
  );
  const day = all.find((e) => e.key === 'day|2026-10-22|Osaka');
  assert.equal(day.notifyTo, RM2.t.at('2026-10-22', '10:00'));
  assert.equal(day.notifyFrom, RM2.t.at('2026-10-22', '06:00'));
  const onlyDay = J(RM2.t.buildEvents({ ...ON, eveOn: false, todoOn: false }));
  assert.ok(onlyDay.length && onlyDay.every((e) => e.kind === 'day'));
});

// ───────────────────────── Teilen ─────────────────────────
const exportKeys =
  "const EXPORT_KEYS = ['tp_places','tp_acts','tp_journal','tp_theme','tp_start'];\nconst APP_VERSION = 'vtest';\n";
const SH = loadFeature(
  'share',
  ['bytesToB64url', 'b64urlToBytes', 'buildPayload'],
  { location: { origin: 'https://x.test', pathname: '/', hash: '', href: '' } },
  prelude + '\n' + exportKeys + 'var tripName = "Japan im Herbst";',
);
test('Base64url: Rundlauf für beliebige Bytes, ohne + / =', () => {
  const bytes = Uint8Array.from({ length: 300 }, (_, i) => (i * 37) % 256);
  const enc = SH.t.bytesToB64url(bytes);
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual([...SH.t.b64urlToBytes(enc)], [...bytes]);
  assert.throws(() => SH.t.b64urlToBytes('ab+c'));
  assert.throws(() => SH.t.b64urlToBytes('a b'));
});
test('buildPayload: ohne Design, Tagebuch und Notizen nur auf Wunsch', () => {
  SH.ctx.localStorage.setItem('tp_places', '[{"name":"A"}]');
  SH.ctx.localStorage.setItem('tp_acts', JSON.stringify([{ title: 'T', notes: 'geheim' }]));
  SH.ctx.localStorage.setItem('tp_journal', '[{"t":1}]');
  SH.ctx.localStorage.setItem('tp_theme', 'dark');
  const p = J(SH.t.buildPayload({ journal: false, notes: false }));
  assert.equal(p.app, 'trip-planer');
  assert.equal(p.shared, true);
  assert.equal(p.label, 'Japan im Herbst');
  assert.ok(!('tp_theme' in p.data));
  assert.ok(!('tp_journal' in p.data));
  assert.equal(JSON.parse(p.data.tp_acts)[0].notes, '');
  const q = J(SH.t.buildPayload({ journal: true, notes: true }));
  assert.ok('tp_journal' in q.data);
  assert.equal(JSON.parse(q.data.tp_acts)[0].notes, 'geheim');
});

test('Verbindungen: Feldbeschriftungen je Verkehrsmittel, auf Englisch', () => {
  const els = {};
  const el = (sel) => (els[sel] ??= { hidden: false, textContent: '', placeholder: '' });
  const d = { querySelector: el };
  const lab = (id) => els[`label[for="${id}"]`].textContent;
  const ph = (id) => els[`#${id}`].placeholder;
  setLang(TR2.ctx, 'en');
  try {
    TR2.t.applyLabels(d, 'Flug');
    assert.equal(lab('transit-from'), 'Departure airport');
    assert.equal(ph('transit-from'), 'e.g. Tokyo Narita (NRT)');
    assert.equal(lab('transit-train'), 'Flight number');
    assert.equal(lab('transit-arr'), 'Landing');
    assert.equal(lab('transit-seat'), 'Seat');
    assert.equal(els['#transit-terminal-wrap'].hidden, false);
    TR2.t.applyLabels(d, 'Mietwagen');
    assert.equal(lab('transit-from'), 'Pick-up location');
    assert.equal(lab('transit-dep'), 'Pick-up time');
    assert.equal(lab('transit-seat'), 'Branch · booking no.');
    assert.equal(els['#transit-gate-wrap'].hidden, true);
    TR2.t.applyLabels(d, 'Zug');
    assert.equal(lab('transit-gate'), 'Platform');
    assert.equal(lab('transit-arr'), 'Arrival');
    assert.equal(els['#transit-terminal-wrap'].hidden, true);
  } finally {
    setLang(TR2.ctx, 'de');
  }
  TR2.t.applyLabels(d, 'Bus');
  assert.equal(lab('transit-from'), 'Abfahrt von');
  assert.equal(lab('transit-seat'), 'Haltestelle · Sitz');
});
