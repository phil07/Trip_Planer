// Unit-Tests: Hotelname aus Text einer Buchungsbestätigung. Ausführen: node --test tests/bookingread.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(
  new URL('../Trip-Planer/features/bookingread.js', import.meta.url),
  'utf8',
);
// bookingread.js nutzt _t() aus core/i18n.js; hier reicht der deutsche Text aus de.json.
const de = JSON.parse(
  readFileSync(new URL('../Trip-Planer/i18n/de.json', import.meta.url), 'utf8'),
);
const _t = (key, params = {}) =>
  String(key.split('.').reduce((o, k) => o?.[k], de) ?? key).replace(/\{(\w+)\}/g, (m, n) =>
    n in params ? params[n] : m,
  );
const ctx = { window: {}, document: {}, console, _t };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const extract = ctx.window.bookingRead.extractHotelName;

test('Beschriftung "Hotel:" wird übernommen', () => {
  assert.equal(
    extract('Buchungsbestätigung\nHotel: Hotel Gracery Shinjuku\nCheck-in 18.11.'),
    'Hotel Gracery Shinjuku',
  );
});
test('Property name in englischer Bestätigung', () => {
  assert.equal(extract('Property name: Royal Park Kyoto\nGuest: Max'), 'Royal Park Kyoto');
});
test('freie Zeile mit Schlüsselwort', () => {
  assert.equal(
    extract('Thank you for booking\nRoyal Park Hotel Kyoto\nCheck-in 22.11.2026'),
    'Royal Park Hotel Kyoto',
  );
});
test('Ryokan wird erkannt', () => {
  assert.equal(extract('Ryokan Sakura Hakone  |  2 Nächte'), 'Ryokan Sakura Hakone');
});
test('ohne Hotelangabe leer', () => {
  assert.equal(extract('Flug LH 716 Frankfurt - Tokio, Abflug 10:15'), '');
  assert.equal(extract(''), '');
});
test('Zeile mit Preis/Check-in wird nicht als Name genommen', () => {
  assert.equal(extract('Hotel check-in: 15:00\nTotal price hotel 520 EUR'), '');
});

test('Seitentitel "Unterkunft in Tokyo" wird nicht als Hotel genommen (Expedia-PDF)', () => {
  const text =
    'Unterkunft in Tokyo\n25. Nov. 2026 – 28. Nov. 2026\nHOTEL Tokyo Trip Ueno Nishi Nippori\nBestätigung: T_2603346607\nBuchungsdetails\nGebucht\nCheck-in\nMi., 25. Nov.\n15:00 Uhr';
  assert.equal(extract(text), 'Hotel Tokyo Trip Ueno Nishi Nippori');
});
test('Beschriftung "Unterkunft:" wird weiterhin übernommen', () => {
  assert.equal(extract('Unterkunft: Ryokan Sakura Hakone\nCheck-in 15:00'), 'Ryokan Sakura Hakone');
});

test('Großbuchstaben werden normal geschrieben, Kürzel bleiben', () => {
  assert.equal(extract('ROYAL PARK HOTEL Kyoto\nCheck-in 22.11.'), 'Royal Park Hotel Kyoto');
  assert.equal(extract('Hotel: APA Hotel Osaka Umeda'), 'APA Hotel Osaka Umeda');
});

test('Zug: Name und Nummer, Abfahrt und Gleis werden erkannt', () => {
  const t = ctx.window.bookingRead.extractTransit(
    'JR Pass Reservierung\nNozomi 215\nAbfahrt 09:33 Uhr\nGleis 14 Wagen 7 Sitz 12A\nTokio → Kyoto',
  );
  assert.equal(t.train, 'Nozomi 215');
  assert.equal(t.dep, '09:33');
  assert.equal(t.gate, '14');
  assert.match(t.seat, /Wagen 7/);
});
test('Flug: Flugnummer und Abflugzeit', () => {
  const t = ctx.window.bookingRead.extractTransit(
    'Flugnummer LH716\nAbflug 10:15\nFrankfurt (FRA) - Tokio (HND)',
  );
  assert.equal(t.train, 'LH 716');
  assert.equal(t.dep, '10:15');
});
test('Check-in-Zeit wird nicht als Abfahrt genommen', () => {
  const t = ctx.window.bookingRead.extractTransit('Hotel Gracery\nCheck-in ab 15:00\nNozomi 215');
  assert.equal(t.dep, '');
  assert.equal(t.train, 'Nozomi 215');
});
test('ohne Zug- oder Flugdaten: null', () => {
  assert.equal(
    ctx.window.bookingRead.extractTransit('Hotel Gracery Shinjuku\nCheck-in 15:00'),
    null,
  );
});

test('Flug-Screenshot ohne Beschriftung: Flugnummer, Abflug am Flughafen, Sitz', () => {
  const t = ctx.window.bookingRead.extractTransit(
    'Flight details\nScheduled\nJan 1 (Fri) JL407\nTokyo (Narita)\nNRT\n10:40\nFrankfurt\nFRA\n17:00\nTerminal 2\nSeat 18K',
  );
  assert.equal(t.train, 'JL 407');
  assert.equal(t.dep, '10:40');
  assert.equal(t.seat, '18K');
});

test('Flug-Screenshot, Variante 1: Beschriftung und Wert in getrennten Zeilen', () => {
  const t = ctx.window.bookingRead.extractTransit(
    'Flight details\nScheduled\nJan 1 (Fri) JL407\nTokyo\n(Narita)\nNRT\n10:40\nFrankfurt\nFRA\n17:00\n14h 20m\nTerminal\n2\nGate\n-\nBoarding time\n-\nBoarding\n-\nClass\nPremium\nEconomy\nSeat\n18K',
  );
  assert.equal(t.train, 'JL 407');
  assert.equal(t.dep, '10:40');
  assert.equal(t.terminal, '2');
  assert.equal(t.seat, '18K');
  assert.equal(t.gate, '');
});
test('Flug-Screenshot, Variante 2: alles in einer Zeile, Uhrzeit mit O statt 0', () => {
  const t = ctx.window.bookingRead.extractTransit(
    'JL407 NRT 1O:40 FRA 17:00\nTerminal 2 Gate - Boarding time -\nSeat 18K',
  );
  assert.equal(t.train, 'JL 407');
  assert.equal(t.dep, '10:40');
  assert.equal(t.terminal, '2');
  assert.equal(t.seat, '18K');
});

test('Sitz: OCR liest "I8K" statt "18K", Wert in der nächsten Zeile', () => {
  const t = ctx.window.bookingRead.extractTransit('JL407 NRT 10:40\nPremium\nEconomy\nSeat\nI8K >');
  assert.equal(t.seat, '18K');
});
test('Sitz: Wert in derselben Zeile mit Pfeil', () => {
  const t = ctx.window.bookingRead.extractTransit('JL407 NRT 10:40\nSeat 18K >');
  assert.equal(t.seat, '18K');
});

test('Echte Texterkennung des JAL-Screenshots: Werte stehen als Tabelle unter den Beschriftungen', () => {
  const ocr =
    'X Flight details\n(® Scheduled Jan 1 (Fri) JL407\nTokyo\n(Narita) Frankfurt\n10:40 14h 20m 17:00\nTerminal Gate Boarding time\n2 - -\nBoarding Class Seat\n- Premium 18K >\nEconomy\nOther wv\nManage bookings\nra Booking details / changes N\ne-ticket itinerary, etc.\n& Seat selection / change >\n(B) Baggage >\n';
  const t = ctx.window.bookingRead.extractTransit(ocr);
  assert.equal(t.train, 'JL 407');
  assert.equal(t.dep, '10:40');
  assert.equal(t.terminal, '2');
  assert.equal(t.gate, '');
  assert.equal(t.seat, '18K');
});
test('Wortpositionen: Wert direkt unter der Beschriftung', () => {
  const w = (text, x0, y0, x1, y1) => ({ text, bbox: { x0, y0, x1, y1 } });
  const lines = ctx.window.bookingRead.labelLinesFromWords([
    w('Terminal', 170, 780, 295, 812),
    w('Gate', 418, 780, 490, 812),
    w('2', 220, 838, 245, 876),
    w('-', 446, 850, 462, 858),
    w('Seat', 643, 930, 710, 960),
    w('18K', 610, 985, 690, 1028),
  ]);
  assert.deepEqual([...lines], ['Terminal 2', 'Gate -', 'Seat 18K']);
});

test('Uhr der Statusleiste wird nicht als Abflug genommen', () => {
  const t = ctx.window.bookingRead.extractTransit(
    '16:26 Ld\nFlight details\nScheduled Jan 1 (Fri) JL407\nTokyo\n10:40 14h 20m 17:00',
  );
  assert.equal(t.dep, '10:40');
});

test('Expedia-Flug: Fluglinie ausgeschrieben, Uhrzeit über "Abflug:", Ankunfts-Gate ignoriert', () => {
  const twoCol =
    'Flug nach Fukuoka\n28. Nov. 2026\nJetstar Japan\nBestätigung: KU52VX\nExpedia-Reiseplan: 73598920563000\nTokyo nach Fukuoka\n15:25 uhr 17:55 uhr\n' +
    'Abflug: Sa., 28. Nov. Ankunft: Sa., 28. Nov.\nTokyo, Japan (NRT-Narita Intl.) Fukuoka, Japan (FUK)\nTerminal 3 Terminal D, Gate 1\nDauer: 2 h 30 min\nJetstar Japan 513\nEconomy (Q)';
  const oneCol =
    'Flug nach Fukuoka\nJetstar Japan\nTokyo nach Fukuoka\n15:25 uhr\nAbflug: Sa., 28. Nov.\nTokyo, Japan (NRT-Narita Intl.)\nTerminal 3\nJetstar Japan 513\n' +
    '17:55 uhr\nAnkunft: Sa., 28. Nov.\nFukuoka, Japan (FUK)\nTerminal D, Gate 1';
  for (const text of [twoCol, oneCol]) {
    const t = ctx.window.bookingRead.extractTransit(text);
    assert.equal(t.train, 'GK 513');
    assert.equal(t.dep, '15:25');
    assert.equal(t.terminal, '3');
    assert.equal(t.gate, '');
    assert.equal(t.arr, '17:55');
  }
});
test('unbekannte Fluglinie wird am Namen erkannt', () => {
  const t = ctx.window.bookingRead.extractTransit('Sunrise Airways 120\nAbflug 08:10');
  assert.equal(t.train, 'Sunrise Airways 120');
  assert.equal(t.dep, '08:10');
});

test('Bordkarten-Barcode (BCBP): Flug, Strecke, Sitz und Datum', () => {
  const b = ctx.window.bookingRead.parseBCBP(
    'M1MUSTERMANN/MAX      EKU52VX NRTFUKGK 0513 332Y012A0045 100',
    new Date('2026-11-20T10:00:00Z'),
  );
  assert.deepEqual(
    { ...b },
    { train: 'GK 513', seat: '12A', from: 'NRT', to: 'FUK', date: '2026-11-28' },
  );
  assert.equal(ctx.window.bookingRead.parseBCBP('https://example.com/qr'), null);
  // Kein Sitz (Kleinkind) und Datum im nächsten Jahr
  const c = ctx.window.bookingRead.parseBCBP(
    'M1MUSTER/ERIKA        EABC123 FRAHNDLH 0716 005Y INF0001 100',
    new Date('2026-12-20T10:00:00Z'),
  );
  assert.equal(c.train, 'LH 716');
  assert.equal(c.seat, '');
  assert.equal(c.date, '2027-01-05');
});
test('Text für die KI: E-Mail, Telefon und Namen werden entfernt', () => {
  const r = ctx.window.bookingRead.redact(
    'Flug GK 513\nE-Mail-Adresse: max@example.com\nmax@example.com\nTelefonnummer +49 769 139 7119\nName: Max Muster\nAbflug 15:25',
  );
  assert.ok(!/example\.com|7119|Muster/.test(r), r);
  assert.match(r, /GK 513[\s\S]*Abflug 15:25/);
});
test('Zusammenführen: Barcode vor Text vor KI, KI füllt nur Lücken', () => {
  const m = ctx.window.bookingRead.mergeTransit(
    { train: 'GK 518', dep: '', terminal: '3' },
    { train: 'GK 513', seat: '12A', from: 'NRT', to: 'FUK' },
    { number: 'GK 999', dep: '15:25', gate: '5' },
  );
  assert.equal(m.value.train, 'GK 513');
  assert.equal(m.value.dep, '15:25');
  assert.equal(m.value.terminal, '3');
  assert.equal(m.value.seat, '12A');
  assert.equal(m.value.gate, '5');
  assert.deepEqual([...m.sources], ['Barcode', 'Text', 'KI']);
  assert.equal(ctx.window.bookingRead.mergeTransit(null, null, null), null);
});

test('Abflughafen: aus Klammer-Kürzel bzw. eigener Zeile, Ankunftsort zählt nicht', () => {
  const br = ctx.window.bookingRead;
  const expedia =
    'Jetstar Japan\n15:25 uhr 17:55 uhr\nAbflug: Sa., 28. Nov. Ankunft: Sa., 28. Nov.\nTokyo, Japan (NRT-Narita Intl.) Fukuoka, Japan (FUK)\nTerminal 3 Terminal D, Gate 1\nJetstar Japan 513';
  assert.equal(br.extractTransit(expedia).from, 'NRT');
  assert.equal(
    br.extractTransit('Flugnummer LH716\nAbflug 10:15\nFrankfurt (FRA) - Tokio (HND)').from,
    'FRA',
  );
  assert.equal(
    br.extractTransit(
      'Flight details\nJan 1 (Fri) JL407\nTokyo (Narita)\nNRT\n10:40\nFrankfurt\nFRA\n17:00',
    ).from,
    'NRT',
  );
  assert.equal(br.extractTransit('Nozomi 215\nAbfahrt 09:33').from, '');
  assert.equal(br.airportLabel('HHN'), 'Frankfurt-Hahn (HHN)');
  assert.equal(br.airportLabel('HND'), 'Tokyo Haneda (HND)');
  assert.equal(br.airportLabel('XYZ'), 'XYZ');
  // Zusammenführen: Kürzel wird lesbar, KI-Text mit Kürzel ebenso
  assert.equal(
    br.mergeTransit({ train: 'GK 513', dep: '15:25', from: 'NRT' }, null, null).value.from,
    'Tokyo Narita (NRT)',
  );
  assert.equal(
    br.mergeTransit({ train: 'GK 513', dep: '15:25' }, null, {
      from: 'Tokyo, Japan (NRT-Narita Intl.)',
    }).value.from,
    'Tokyo Narita (NRT)',
  );
  assert.equal(
    br.mergeTransit(null, { train: 'LH 716', from: 'FRA' }, null).value.from,
    'Frankfurt am Main (FRA)',
  );
});

test('Mietwagen: Abholort, Abholzeit, Fahrzeug, Buchungsnummer und Rückgabe (auch mit Zeilenumbrüchen)', () => {
  const br = ctx.window.bookingRead;
  const mail =
    'Ihre Reservierung:\nReservierungsnummer: W8350993\nZeitpunkt und Datum der Annahme: 2026-11-29\n14:29:32\n' +
    'Abholort: Mietstandort Hakata Eki Chikushi-guchi\nRückgabeort: Miyazaki Tachibana-dori\nVermietungsstandort\n' +
    'Fahrzeugklasse: EA CLASS Kampagne Begrenzt\nNichtraucher-Ökoauto (Ökoauto &\nElektrofahrzeug)\n' +
    'Mietzeitraum: Montag, 30. November 2026, 9:30\nUhr - Freitag, 4. Dezember 2026, 19:00 Uhr\nPassagiere: 2 Erwachsene, 0 Kinder';
  const t = br.extractTransit(mail);
  assert.equal(t.kind, 'rental');
  assert.equal(t.train, 'EA CLASS Kampagne Begrenzt Nichtraucher-Ökoauto');
  assert.equal(t.dep, '09:30');
  assert.equal(t.from, 'Mietstandort Hakata Eki Chikushi-guchi');
  assert.equal(t.seat, 'Nr. W8350993');
  assert.equal(
    t.note,
    'Rückgabe: Miyazaki Tachibana-dori Vermietungsstandort, Freitag, 4. Dezember 2026, 19:00 Uhr',
  );
  // Englische Bestätigung
  const en = br.extractTransit(
    'Reservation number: ABC123\nPick-up location: Naha Airport\nPick-up date: 12/05/2026 10:00\nReturn location: Naha Airport\nVehicle class: Compact',
  );
  assert.equal(en.kind, 'rental');
  assert.equal(en.from, 'Naha Airport');
  assert.equal(en.dep, '10:00');
  assert.equal(en.train, 'Compact');
  // Hotel- oder Flugtext wird nicht als Mietwagen gelesen
  assert.notEqual((br.extractTransit('Flugnummer LH716\nAbflug 10:15') || {}).kind, 'rental');
});

test('Hotel: Check-out-Uhrzeit aus der Bestätigung', () => {
  const co = ctx.window.bookingRead.extractCheckout;
  assert.equal(co('Check-in ab 15:00\nCheck-out: bis 11:00 Uhr'), '11:00');
  assert.equal(co('Check-out until 10:00 AM'), '10:00');
  assert.equal(co('Check-out until 12:00 PM'), '12:00');
  assert.equal(co('Abreise bis 10.30 Uhr'), '10:30');
  assert.equal(co('Check-in ab 15:00'), '');
});

test('E-Ticket einer japanischen Fluglinie (IATA-Format: 07DEC2026, 1755, Kürzel 6J)', () => {
  const text = ` eチケットお客様控
 ELECTRONIC TICKET ITINERARY/RECEIPT
 旅程表
ITINERARY
 便名
DATE
 TIME
 座席
SEAT
DEPARTURE   DEPARTURE
 06DEC2026 1   3
 MUSTER/MAX MR
2050000000000
ABC123
JAPAN - 6J KMI WEB REVENUE
30NOV2026
 1   MIYAZAKI
6J110
H(Y) 07DEC2026 MON   1755   OK
13B
2PC   07DEC/07DEC
 NAGOYA (CHUBU)   1   SOLASEED 07DEC2026   1905 MON
FARE CALCULATION
KMI 6J NGO20600JPY20600END`;
  const r = ctx.window.bookingRead.extractTransit(text);
  assert.equal(r.train, '6J 110');
  assert.equal(r.dep, '17:55');
  assert.equal(r.arr, '19:05');
  assert.equal(r.date, '2026-12-07');
  assert.equal(r.seat, '13B');
  assert.equal(r.from, 'KMI');
  assert.equal(r.to, 'NGO');
  assert.equal(
    ctx.window.bookingRead.mergeTransit(r, null, null, null).value.from,
    'Miyazaki (KMI)',
  );
});

// Booking.com-Beleg: Wörter in Buchstabenstücke zerlegt, Beschriftung und Wert in Spalten (erfundene Daten)
const item = (str, x, y, width, size = 10.5) => ({
  str,
  transform: [size, 0, 0, size, x, y],
  width,
});
test('PDF-Textstücke: zerlegte Wörter werden zusammengesetzt, Spaltenlücke bleibt', () => {
  const items = [
    item('Na', 0.5, 600, 12),
    item('m', 12.5, 600, 8.5),
    item('e', 21, 600, 5.7),
    item(' ', 26.7, 600, 2.9),
    item('de', 29.6, 600, 11.6),
    item('r', 41.2, 600, 3.7),
    item(' ', 44.9, 600, 2.9),
    item('U', 47.8, 600, 7.6),
    item('nt', 55.4, 600, 9.4),
    item('e', 64.8, 600, 5.7),
    item('rkunft', 70.5, 600, 30),
    item(' ', 100.5, 600, 197.7),
    item('Sa', 298.2, 600, 12),
    item('kur', 310.2, 600, 16),
    item('a', 326.2, 600, 5.6),
    item(' ', 331.8, 600, 2.9),
    item('H', 334.7, 600, 7.6),
    item('ot', 342.3, 600, 9.2),
    item('e', 351.5, 600, 5.7),
    item('l', 357.2, 600, 2.4),
    item('', 0.5, 580, 0),
    item('A', 0.5, 580, 7),
    item('nr', 7.5, 580, 10),
    item('e', 17.5, 580, 5.7),
    item('is', 23.2, 580, 7.3),
    item('e', 30.5, 580, 5.7),
    item(' ', 36.2, 580, 262),
    item('Mittwoch,', 298.2, 580, 45),
    item(' ', 343.2, 580, 2.9),
    item('2.', 346.1, 580, 8),
    item(' ', 354.1, 580, 2.9),
    item('Dezember', 357, 580, 44),
    item(' ', 401, 580, 2.9),
    item('2026', 403.9, 580, 22),
  ];
  const t = ctx.window.bookingRead.joinTextItems(items);
  assert.equal(t, 'Name der Unterkunft   Sakura Hotel\nAnreise   Mittwoch, 2. Dezember 2026');
  assert.equal(extract(t), 'Sakura Hotel');
});
test('Stücke ohne Breitenangabe: wie bisher mit Leerzeichen', () => {
  const t = ctx.window.bookingRead.joinTextItems([
    { str: 'Hotel', transform: [10, 0, 0, 10, 0, 5] },
    { str: 'Gracery', transform: [10, 0, 0, 10, 30, 5] },
  ]);
  assert.equal(t, 'Hotel Gracery');
});
test('Beschriftung ohne Doppelpunkt (Booking.com)', () => {
  assert.equal(
    extract(
      'BUCHUNGSINFORMATIONEN\nName der Unterkunft   Ryokan Sakura Hakone\nAdresse der Unterkunft   Hakone 1-2',
    ),
    'Ryokan Sakura Hakone',
  );
  assert.equal(extract('Name der Unterkunft Hotel Kita Sapporo'), 'Hotel Kita Sapporo');
  assert.equal(extract('Property name\nRoyal Park Kyoto\nCheck-in Sat 12 Dec'), 'Royal Park Kyoto');
});
test('An- und Abreisedatum aus der Bestätigung', () => {
  const d = ctx.window.bookingRead.extractStayDates(
    'Anreise   Mittwoch, 2. Dezember 2026\nAbreise   Freitag, 4. Dezember 2026',
  );
  assert.equal(d.checkin, '2026-12-02');
  assert.equal(d.checkout, '2026-12-04');
  const e = ctx.window.bookingRead.extractStayDates(
    'Check-in: Sat, 12 Dec 2026\nCheck-out\nDecember 14, 2026',
  );
  assert.equal(e.checkin, '2026-12-12');
  assert.equal(e.checkout, '2026-12-14');
  assert.equal(
    ctx.window.bookingRead.extractStayDates('Check-in 03.11.2026').checkin,
    '2026-11-03',
  );
  assert.equal(ctx.window.bookingRead.extractStayDates('Flug LH 716').checkin, '');
});
test('Redaktion: Name ohne Doppelpunkt wird vor der KI entfernt', () => {
  const r = ctx.window.bookingRead.redact(
    'Name   Erika Muster\nName der Unterkunft   Sakura Hotel',
  );
  assert.ok(!r.includes('Erika'));
  assert.ok(r.includes('Sakura Hotel'));
});

test('Mietwagen: Nissan-Rent-a-Car-Mail (maschinell übersetzt, erfundene Daten)', () => {
  const br = ctx.window.bookingRead;
  const mail =
    '【Reservierungsdetails】\nName: Erika Muster\nTelefonnummer: 01701234567\nReservierungsnummer: 26120000001\n' +
    'Abreisedatum und -zeit: 02.12.2026 09:30\nRückgabedatum und -uhrzeit:08.12.2026 19:00 Uhr\n' +
    'Abflughafen: Bahnhof Sendai\n1-1-1 Chuo, Aoba-ku,\nSendai, Miyagi 980-0021\nJapan\n022-000-0000\n' +
    'Rücksendeadresse: Westausgang des Bahnhofs Morioka\n1-2 Ekimae, Morioka 020-0000 Japan\n019-000-0000\n' +
    'Fahrzeugklasse: (PH2) HINWEIS e-\nPOWER\nKlassenaufwertung: WAHR\nAllradantrieb: Brauchen\nGesamtkosten: 100.000 Yen';
  const t = br.extractTransit(mail);
  assert.equal(t.kind, 'rental');
  assert.equal(t.dep, '09:30');
  assert.equal(t.from, 'Bahnhof Sendai');
  assert.equal(t.train, 'Note e-POWER');
  assert.equal(t.seat, 'Nr. 26120000001');
  assert.equal(t.note, 'Rückgabe: Westausgang des Bahnhofs Morioka, 08.12.2026 19:00 Uhr');
});
test('Mietwagen: Texterkennung ohne Umlaute ("Riicksendeadresse", "Ruckgabedatum")', () => {
  const t = ctx.window.bookingRead.extractTransit(
    'Abreisedatum und -zeit: 02.12.2026 09:30\nRuckgabedatum und -uhrzeit:08.12.2026 19:00 Uhr\n' +
      'Abflughafen: Bahnhof Sendai\n9 1-1-1 Chuo,\nRiicksendeadresse: Ostausgang des\nBahnhofs Morioka\nQ4-\nFahrzeugklasse: Kompakt',
  );
  assert.equal(t.note, 'Rückgabe: Ostausgang des Bahnhofs Morioka, 08.12.2026 19:00 Uhr');
  assert.equal(t.from, 'Bahnhof Sendai');
});
test('Mietwagen: Mietzeitraum als Datum (für alle Etappen bis zur Rückgabe)', () => {
  const br = ctx.window.bookingRead;
  const a = br.extractTransit(
    'Abreisedatum und -zeit: 02.12.2026 09:30\nRückgabedatum und -uhrzeit:08.12.2026 19:00 Uhr\nAbflughafen: Bahnhof Sendai\nFahrzeugklasse: Kompakt',
  );
  assert.equal(a.start, '2026-12-02');
  assert.equal(a.until, '2026-12-08');
  const b = br.extractTransit(
    'Abholort: Hakata\nRückgabeort: Miyazaki\nMietzeitraum: Montag, 30. November 2026, 9:30\nUhr - Freitag, 4. Dezember 2026, 19:00 Uhr\nFahrzeugklasse: EA',
  );
  assert.equal(b.start, '2026-11-30');
  assert.equal(b.until, '2026-12-04');
});

test('Verkehrsmittel aus dem Beleg: Art aus der Quelle, sonst aus der Nummer', () => {
  const mode = ctx.window.bookingRead.modeOfBooking;
  assert.equal(mode({ kind: 'rental', train: 'Yaris' }), 'Mietwagen');
  assert.equal(mode({ kind: 'flight', train: 'LH 716' }), 'Flug');
  assert.equal(mode({ kind: 'train', train: 'X' }), 'Zug');
  assert.equal(mode({ kind: 'bus', train: 'X' }), 'Bus');
  assert.equal(mode({ kind: 'ferry', train: 'X' }), 'Fähre');
  assert.equal(mode({ train: 'LH 716', from: 'NRT', terminal: '2' }), 'Flug');
  assert.equal(mode({ train: 'LH716' }, true), 'Flug');
  assert.equal(mode({ train: 'Nozomi 215' }), 'Zug');
  assert.equal(mode({ train: 'ICE 123' }), 'Zug');
  assert.equal(mode({ train: 'AB 12' }), '', 'ohne Hinweis auf Flug: nichts raten');
  assert.equal(mode({}), '');
});

test('Unterkunft: Adresse aus Airbnb-Screenshot, mit Beschriftung und in japanischer Form', () => {
  const addr = ctx.window.bookingRead.extractHotelAddress;
  // So liefert die Texterkennung den Screenshot wirklich (Symbol vor „Anreise“, ohne Längenstriche)
  const airbnb =
    'Unterkunft in Asahikawa\nGastgeber:in ist BreakOut\nCheck-in Check-out\nMi., 23. Dez. Sa., 26. Dez.\n15:00 10:00\n© Anreise\n4-chome-1-18 Nagayama 4 Jo\nC) So gelangst du in die Unterkunft';
  assert.equal(addr(airbnb), '4-chome-1-18 Nagayama 4 Jo');
  assert.equal(addr('Anreise\n4-chōme-1-18 Nagayama 4 Jō'), '4-chōme-1-18 Nagayama 4 Jō');
  assert.equal(addr('Adresse: Musterstraße 12, 80331 München'), 'Musterstraße 12, 80331 München');
  assert.equal(addr('住所 東京都新宿区歌舞伎町1-19-1'), '東京都新宿区歌舞伎町1-19-1');
});

test('Unterkunft: Datum, Telefon und Buchungsnummer sind keine Adresse', () => {
  const addr = ctx.window.bookingRead.extractHotelAddress;
  for (const x of [
    'Anreise   Samstag, 12. Dezember 2026\nCheck-in 15:00',
    'Anreise\nMi., 23. Dez. 2026',
    'Anreise: 2026-12-23',
    'Tel. +81 3-1234-5678',
    '03-1234-5678',
    'Buchungsnummer 123-4567 Japan',
    'Unterkunft in Tokyo, 2 Gäste',
    'Kein Hinweis',
  ])
    assert.equal(addr(x), '', x);
});
