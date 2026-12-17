// Musterbelege verschiedener Anbieter (alle Daten erfunden). Jeder Fall prüft, was die Regeln der App
// ohne KI erkennen. Neue Anbieter: Text anonymisieren, hier eintragen, erwartete Felder angeben.
// Ausführen: node --test tests/bookings-corpus.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(
  new URL('../Trip-Planer/features/bookingread.js', import.meta.url),
  'utf8',
);
const ctx = { window: {}, document: {}, console, TextDecoder, atob };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const br = ctx.window.bookingRead;

// ─── Hotels (Text aus PDF/Mail) ───────────────────────────────────────────
const HOTELS = [
  [
    'Booking.com-Beleg (PDF, Spalten)',
    'Das ist Ihr Zahlungsbeleg\nBUCHUNGSINFORMATIONEN\nName der Unterkunft   Sakura Kanko Hotel\nAdresse der Unterkunft   Ashinomaki 1-2\nAnreise   Mittwoch, 2. Dezember 2026\nAbreise   Freitag, 4. Dezember 2026',
    { hotel: 'Sakura Kanko Hotel', checkin: '2026-12-02', checkout: '2026-12-04' },
  ],
  [
    'Booking.com-Bestätigung (Mail, englisch)',
    'Your booking is confirmed\nProperty name: Hotel Mitsui Garden Kyoto\nCheck-in Wed, Dec 2, 2026 (from 15:00)\nCheck-out Fri, Dec 4, 2026 (until 11:00)',
    {
      hotel: 'Hotel Mitsui Garden Kyoto',
      checkin: '2026-12-02',
      checkout: '2026-12-04',
      time: '11:00',
    },
  ],
  [
    'Expedia (PDF)',
    'Unterkunft in Tokyo\n25. Nov. 2026 – 28. Nov. 2026\nHOTEL Tokyo Trip Ueno Nishi Nippori\nBestätigung: T_1234567890\nBuchungsdetails\nCheck-in\nMi., 25. Nov. 2026\n15:00 Uhr\nCheck-out\nSa., 28. Nov. 2026',
    { hotel: 'Hotel Tokyo Trip Ueno Nishi Nippori', checkin: '2026-11-25', checkout: '2026-11-28' },
  ],
  [
    'Agoda (englisch)',
    'Booking ID: 1234567890\nProperty: Sakura Hotel Nagoya\nCheck-in: Wednesday, December 2, 2026\nCheck-out: Friday, December 4, 2026\nRoom type: Double',
    { hotel: 'Sakura Hotel Nagoya', checkin: '2026-12-02', checkout: '2026-12-04' },
  ],
  [
    'Trip.com (englisch, Spalten)',
    'Hotel Booking Confirmation\nHotel name   Sakura Inn Osaka\nCheck-in   Dec 2, 2026 (Wed) 15:00\nCheck-out   Dec 4, 2026 (Fri) 11:00',
    { hotel: 'Sakura Inn Osaka', checkin: '2026-12-02', checkout: '2026-12-04', time: '11:00' },
  ],
  [
    'Hotels.com (deutsch)',
    'Ihre Buchung ist bestätigt\nHotel: Hotel Gracery Shinjuku\nAnreise: 02.12.2026\nAbreise: 04.12.2026\nCheck-out bis 11:00 Uhr',
    {
      hotel: 'Hotel Gracery Shinjuku',
      checkin: '2026-12-02',
      checkout: '2026-12-04',
      time: '11:00',
    },
  ],
  [
    'Rakuten Travel (japanisch)',
    '【楽天トラベル】予約完了のお知らせ\n予約番号：RY1234567\n施設名：ホテルサクラ京都\nチェックイン：2026年12月2日（水）15:00\nチェックアウト：2026年12月4日（金）10:00',
    { hotel: 'ホテルサクラ京都', checkin: '2026-12-02', checkout: '2026-12-04', time: '10:00' },
  ],
  [
    'Jalan (japanisch)',
    'じゃらんnet 予約確認\n宿名：旅館さくら\n宿泊日：2026/12/02 から 2泊\nチェックアウト 10:00',
    { hotel: '旅館さくら', checkin: '2026-12-02', time: '10:00' },
  ],
  [
    'Airbnb (Name ohne Hotelwort, nur Daten)',
    'Deine Reservierung ist bestätigt\nGemütliches Machiya nahe Gion\nCheck-in\nMi., 2. Dez. 2026\nCheck-out\nFr., 4. Dez. 2026',
    { hotel: '', checkin: '2026-12-02', checkout: '2026-12-04' },
  ],
];
for (const [name, text, want] of HOTELS) {
  test(`Hotel: ${name}`, () => {
    assert.equal(br.extractHotelName(text), want.hotel, 'Name');
    const d = br.extractStayDates(text);
    assert.equal(d.checkin, want.checkin, 'Anreise');
    if (want.checkout) assert.equal(d.checkout, want.checkout, 'Abreise');
    if (want.time) assert.equal(br.extractCheckout(text), want.time, 'Check-out-Zeit');
  });
}

// ─── Züge, Flüge, Mietwagen ───────────────────────────────────────────────
const TRANSIT = [
  [
    'SmartEX (Shinkansen)',
    'SmartEX Reservation\nNozomi 215\nTokyo 09:33 → Shin-Osaka 12:00\nCar 7 Seat 3E',
    { train: 'Nozomi 215', dep: '09:33' },
  ],
  [
    'JR East eki-net',
    'Reservation details\nTrain: Hayabusa 21\nDeparture: Tokyo 08:20\nArrival: Sendai 09:51\nCar 5 Seat 12A',
    { train: 'Hayabusa 21', dep: '08:20' },
  ],
  [
    'Lufthansa (deutsch)',
    'Ihre Buchungsbestätigung\nFlug LH 716\nFrankfurt (FRA) - Tokio (HND)\nAbflug 10:15\nAnkunft 07:05',
    { train: 'LH 716', dep: '10:15' },
  ],
  [
    'Jetstar über Buchungsportal',
    'Flugdetails\nJetstar Japan 513\n15:25 Uhr\nAbflug\nTokyo, Japan (NRT-Narita Intl.)',
    { train: 'GK 513', dep: '15:25' },
  ],
  [
    'Nissan Rent a Car (maschinell übersetzt)',
    'Reservierungsnummer: 26120000001\nAbreisedatum und -zeit: 02.12.2026 09:30\nRückgabedatum und -uhrzeit:08.12.2026 19:00 Uhr\nAbflughafen: Bahnhof Sendai\nRücksendeadresse: Bahnhof Morioka\nFahrzeugklasse: (PH2) HINWEIS e-POWER',
    {
      kind: 'rental',
      train: 'Note e-POWER',
      dep: '09:30',
      from: 'Bahnhof Sendai',
      until: '2026-12-08',
    },
  ],
  [
    'Times Car (englisch)',
    'Reservation number: TC123456\nPick-up date: 2026/12/02 09:00\nPick-up location: Times Car Sapporo Station\nReturn date: 2026/12/05 18:00\nReturn location: Times Car Hakodate\nVehicle class: Compact',
    {
      kind: 'rental',
      train: 'Compact',
      dep: '09:00',
      from: 'Times Car Sapporo Station',
      until: '2026-12-05',
    },
  ],
  [
    'Toyota Rent a Car (deutsch)',
    'Ihre Reservierung:\nReservierungsnummer: W1234567\nAbholort: Mietstandort Hakata Eki\nRückgabeort: Miyazaki Tachibana-dori\nFahrzeugklasse: EA CLASS\nMietzeitraum: Montag, 30. November 2026, 9:30 Uhr - Freitag, 4. Dezember 2026, 19:00 Uhr',
    {
      kind: 'rental',
      train: 'EA CLASS',
      dep: '09:30',
      from: 'Mietstandort Hakata Eki',
      until: '2026-12-04',
    },
  ],
];
for (const [name, text, want] of TRANSIT) {
  test(`Verbindung: ${name}`, () => {
    const t = br.extractTransit(text);
    assert.ok(t, 'nichts erkannt');
    for (const [k, v] of Object.entries(want)) assert.equal(t[k] || '', v, k);
  });
}

// ─── Mails mit strukturierten Buchungsdaten (schema.org) ──────────────────
const dir = new URL('./fixtures/bookings/', import.meta.url);
const MAILS = {
  'booking-hotel.eml': {
    kind: 'hotel',
    hotel: 'Hotel Sakura Sendai',
    checkin: '2026-12-02',
    checkoutDate: '2026-12-04',
    checkout: '11:00',
  },
  'lufthansa-flug.html': {
    kind: 'flight',
    train: 'LH 716',
    dep: '17:45',
    from: 'FRA',
    to: 'HND',
    seat: '32K',
  },
  'mietwagen.eml': {
    kind: 'rental',
    train: 'Toyota Yaris',
    from: 'Sapporo Station',
    dep: '09:00',
    until: '2026-12-05',
  },
  'shinkansen.html': {
    kind: 'train',
    train: 'Nozomi 215',
    dep: '09:33',
    from: 'Tokyo',
    seat: '3E (Wagen 7)',
  },
};
for (const f of readdirSync(dir)) {
  test(`Mail: ${f}`, () => {
    const want = MAILS[f];
    assert.ok(want, `Erwartung für ${f} fehlt`);
    const r = br.readMailText(readFileSync(new URL(f, dir), 'latin1'));
    assert.ok(r.ld, 'keine strukturierten Daten');
    for (const [k, v] of Object.entries(want)) assert.equal(r.ld[k], v, k);
    assert.ok(r.text.length > 20 && !/<[a-z]/i.test(r.text), 'lesbarer Text');
  });
}
