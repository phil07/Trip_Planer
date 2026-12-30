// ─── BUCHUNGEN AUS BESTÄTIGUNGEN LESEN ─────────────────────────────────────
// Wird eine Bestätigung an eine Unterkunft, Etappe, Anreise oder Rückreise angehängt, liest die
// App den Text aus: Hotelname bzw. Zug/Flug, Abfahrtszeit und Gleis/Sitz werden eingetragen.
// Der Text wird so gelesen:
//   PDF   -> Textebene (pdf.js, nur bei echten PDFs mit Text)
//   Foto  -> Texterkennung im Browser (Tesseract.js)
// Beide Bibliotheken werden erst beim ersten Bedarf geladen. Der gefundene Name wird
// vorgeschlagen bzw. eingetragen; die Erkennung ist eine Heuristik und kann danebenliegen,
// deshalb wird ein bereits eingetragener, abweichender Name nur nach Rückfrage ersetzt.
(function () {
  'use strict';
  // Notiz „Rückgabe: Flughafen“ in der App-Sprache (die Auswertung läuft in Tests auch ohne Wörterbuch)
  const returnNote = (x) =>
    typeof _t === 'function' ? _t('rest.rueckgabe', { x }) : `Rückgabe: ${x}`;
  // Text in der App-Sprache; ohne Wörterbuch (Tests) der deutsche
  const say = (key, de, params) => (typeof _t === 'function' ? _t(key, params) : de);
  const withClock = (hm) => say('rest2.modA.uhr', `${hm} Uhr`, { t: hm });
  // YYYY-MM-DD in der App-Sprache: 04.12.2026 / 4 Dec 2026 / 2026年12月4日; short ohne Jahr (04.12)
  const showDate = (iso, short) => {
    if (typeof getLanguage !== 'function' || getLanguage() === 'de')
      return short ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : iso.split('-').reverse().join('.');
    return new Date(iso + 'T12:00').toLocaleDateString(uiLocale(), {
      day: 'numeric',
      month: 'short',
      ...(!short && { year: 'numeric' }),
    });
  };
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_SRI = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const PDFJS_WORKER_SRI =
    'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2';
  // Zeichentabellen und Standardschriften: ohne sie liefern PDFs mit nicht eingebetteten
  // (v. a. japanischen) Schriften keinen Text und eine leere Seite – z. B. E-Tickets der
  // japanischen Fluglinien. cdnjs führt diese Dateien nicht, daher jsDelivr (gleiche Version).
  const PDFJS_ASSETS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/';
  const pdfSource = (data) => ({
    data,
    cMapUrl: PDFJS_ASSETS + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: PDFJS_ASSETS + 'standard_fonts/',
  });
  const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  const TESSERACT_SRI = 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F';
  const MAX_LEN = 80;
  // Konkrete Unterkunftsarten für freie Zeilen. Allgemeine Wörter wie „Unterkunft“ oder „Accommodation“
  // stehen oft im Seitentitel („Unterkunft in Tokyo“) und zählen deshalb nur in beschrifteten Zeilen.
  const KEYWORD =
    /\b(hotel|ryokan|minshuku|inn|hostel|resort|guest ?house|guesthouse|apartment|lodge|villa|pension|gasthof)\b/i;
  const GENERIC_TITLE =
    /\b(unterkunft|accommodation|booking|buchung|reise|trip plan|in (tokyo|japan|kyoto|osaka))\b/i;
  const LABEL =
    /^\s*(hotel(\s*name)?|property( name)?|unterkunft|accommodation( name)?|name of (the )?(hotel|property)|施設名|宿泊施設名?|宿名|ホテル名|宿泊先)\s*[:：]\s*(.+)$/i;
  // Booking.com & Co. ohne Doppelpunkt: "Name der Unterkunft   Hotel X" (Spaltenlücke) oder – bei eindeutigen
  // Beschriftungen – auch mit einfachem Leerzeichen ("Name der Unterkunft Hotel X", "Property name Hotel X").
  const LABEL_WORDS =
    'name der unterkunft|unterkunftsname|hotelname|hotel name|property name|name of (?:the )?(?:hotel|property)|accommodation name|unterkunft|hotel|property|accommodation';
  const LABEL_COL = new RegExp(`^\\s*(${LABEL_WORDS})\\s{3,}(.+)$`, 'i');
  const LABEL_LONG =
    /^\s*(name der unterkunft|unterkunftsname|hotel ?name|property name|name of (?:the )?(?:hotel|property)|accommodation name)\s+(?!der\b|of\b)(.+)$/i;
  const LABEL_ONLY = new RegExp(`^\\s*(${LABEL_WORDS})\\s*[:：]?\\s*$`, 'i');
  const NOISE =
    /(check[- ]?in|check[- ]?out|reservation|confirmation|booking|buchung|price|total|preis|guest|gast|room|zimmer|www\.|https?:|@|\d{2}[./-]\d{2})/i;

  // Ganz in Großbuchstaben geschriebene Wörter (ab 4 Buchstaben) normal schreiben: "HOTEL Tokyo" -> "Hotel Tokyo".
  // Kürzel wie "ANA" oder "APA" bleiben unverändert, gemischt geschriebene Wörter auch.
  const normCase = (name) =>
    name.replace(/\b[A-ZÄÖÜ]{4,}\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
  // Reiner Text -> Hotelname oder ''. Zuerst Zeilen mit Beschriftung ("Hotel: X"), dann freie Zeilen mit Schlüsselwort.
  function extractHotelName(text) {
    const name = findName(text);
    return name ? normCase(name) : '';
  }
  // Adresse der Unterkunft: beschriftete Zeile ("Anreise", "Adresse", "Address", "Anschrift", "住所")
  // mit dem Wert in derselben oder der nächsten Zeile (Airbnb zeigt die Adresse unter "Anreise").
  // Ohne Beschriftung nur eindeutige Formen: Chōme/丁目, japanische Postleitzahl, Straße mit Hausnummer.
  // Vor der Beschriftung kann ein von der Texterkennung falsch gelesenes Symbol stehen ("© Anreise").
  const ADDR_LABEL =
    /^[^\p{L}\p{N}]{0,4}(anreise|adresse|anschrift|unterkunftsadresse|hotel ?adresse|address|property address|hotel address|location|住所|所在地)\s*[:：]?\s*(.*)$/iu;
  const ADDR_AREA =
    /\bj[oō]\b|\b[a-z]+-(?:ku|shi|cho|machi)\b|[区市町郡県都道]|hokkaid[oō]|tokyo|kyoto|osaka|japan/i;
  const ADDR_STREET =
    /stra(?:ß|ss)e\b|str\.|\b(?:street|road|avenue|ave\.|lane|weg|gasse|allee|rue|calle|via)\b/i;
  const ADDR_CLEAR = /ch[oō]me|丁目|番地|〒|\b\d{3}-\d{4}\b/i;
  const NOT_ADDR =
    /check[- ]?in|check[- ]?out|\buhr\b|\b\d{1,2}:\d{2}\b|€|\$|¥|https?:|@|\btel|phone|telefon|fax|buchung|booking|reserv|bestätigung|confirmation/i;
  function looksLikeAddress(v, labelled = true) {
    const t = String(v || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (t.length < 6 || t.length > 160 || NOT_ADDR.test(t)) return false;
    const rest = stripDates(t);
    if (!/\d/.test(rest) || !/\p{L}{2}/u.test(rest)) return false;
    if (ADDR_CLEAR.test(rest))
      return /ch[oō]me|丁目|番地|〒/i.test(rest) || ADDR_AREA.test(rest) || labelled;
    if (ADDR_STREET.test(rest)) return true;
    return labelled && (ADDR_AREA.test(rest) || /\d+\s*-\s*\d+/.test(rest));
  }
  function extractHotelAddress(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const m = ADDR_LABEL.exec(lines[i]);
      if (!m) continue;
      const v = m[2].trim() || lines[i + 1] || '';
      if (looksLikeAddress(v)) return v;
    }
    return lines.find((l) => looksLikeAddress(l, false)) || '';
  }
  // Airbnb & Co. nennen oft keinen Namen, nur "Unterkunft in Asahikawa" – besser als nichts, wenn die Adresse da ist
  function extractStayTitle(text) {
    const m =
      /^[ \t]*((?:unterkunft|wohnung|apartment|haus|zimmer|place|home|room|stay|rental unit|entire home) in \p{L}[^\n]{1,40})$/imu.exec(
        String(text || ''),
      );
    return m ? m[1].trim() : '';
  }
  // Check-out-Uhrzeit: "Check-out: bis 11:00", "Check-out until 10:00 AM", "Abreise bis 11.00 Uhr", "Auschecken bis 10:30"
  // Datumsangaben entfernen, damit "04.12.2026" oder "Dec 4, 2026" nicht als Uhrzeit gelesen wird
  const stripDates = (l) =>
    l.replace(
      /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}\.\s?\d{1,2}\.\s?\d{2,4}\b|\d{4}年\d{1,2}月\d{1,2}日|\b\d{1,2}\.?\s+[a-zäé]{3,9}\.?,?\s+\d{4}\b|\b[a-zäé]{3,9}\.?\s+\d{1,2},?\s+\d{4}\b/gi,
      ' ',
    );
  function extractCheckout(text) {
    let m = null;
    for (const l of String(text || '').split(/\r?\n/)) {
      if (!/(check[- ]?out|auschecken|abreise|チェックアウト)/i.test(l)) continue;
      m =
        /(check[- ]?out|auschecken|abreise|チェックアウト)[^\n\d]{0,40}?(\d{1,2})[:.](\d{2})\s*([ap]\.?m\.?)?/i.exec(
          stripDates(l),
        );
      if (m) break;
    }
    if (!m) return '';
    let h = Number(m[2]);
    if (m[4] && /p/i.test(m[4]) && h < 12) h += 12;
    if (m[4] && /a/i.test(m[4]) && h === 12) h = 0;
    return h < 24 && Number(m[3]) < 60 ? `${String(h).padStart(2, '0')}:${m[3]}` : '';
  }
  // An- und Abreisedatum einer Unterkunft: "Anreise   Samstag, 12. Dezember 2026", "Check-in: Sat, 12 Dec 2026",
  // "Check-out 14.12.2026", "Arrival December 12, 2026". Liefert { checkin, checkout } als YYYY-MM-DD ('' wenn unbekannt).
  const STAY_MONTHS = {
    jan: 1,
    januar: 1,
    january: 1,
    jän: 1,
    feb: 2,
    februar: 2,
    february: 2,
    mär: 3,
    mar: 3,
    märz: 3,
    march: 3,
    apr: 4,
    april: 4,
    mai: 5,
    may: 5,
    jun: 6,
    juni: 6,
    june: 6,
    jul: 7,
    juli: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    okt: 10,
    oct: 10,
    oktober: 10,
    october: 10,
    nov: 11,
    november: 11,
    dez: 12,
    dec: 12,
    dezember: 12,
    december: 12,
  };
  function parseDateText(s) {
    const iso = (y, m, d) =>
      m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y < 2100
        ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        : '';
    let m =
      /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(s) ||
      /(\d{4})年\s?(\d{1,2})月\s?(\d{1,2})日/.exec(s);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = /\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})\b/.exec(s);
    if (m) return iso(+m[3], +m[2], +m[1]);
    m = /\b(\d{1,2})\.?\s+([a-zäé]{3,9})\.?,?\s+(\d{4})\b/i.exec(s);
    if (m && STAY_MONTHS[m[2].toLowerCase()])
      return iso(+m[3], STAY_MONTHS[m[2].toLowerCase()], +m[1]);
    m = /\b([a-zäé]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/i.exec(s);
    if (m && STAY_MONTHS[m[1].toLowerCase()])
      return iso(+m[3], STAY_MONTHS[m[1].toLowerCase()], +m[2]);
    return '';
  }
  function extractStayDates(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const find = (re) => {
      for (let i = 0; i < lines.length; i++) {
        const m = re.exec(lines[i]);
        if (!m) continue;
        const d =
          parseDateText(lines[i].slice(m.index + m[0].length)) || parseDateText(lines[i + 1] || '');
        if (d) return d;
      }
      return '';
    };
    return {
      checkin: find(
        /\b(anreise|check[- ]?in|einchecken|arrival|ankunft)\b|チェックイン|宿泊日|到着日/i,
      ),
      checkout: find(/\b(abreise|check[- ]?out|auschecken|departure)\b|チェックアウト|出発日/i),
    };
  }
  function findName(text) {
    const raw = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const lines = raw.map((l) => l.replace(/\s+/g, ' '));
    const clean = (s) =>
      s
        .replace(/^[\s"'„“*•\-–:]+|[\s"'“”*•\-–:,.;]+$/g, '')
        .slice(0, MAX_LEN)
        .trim();
    const ok = (v) => v && !NOISE.test(v) && v.length >= 3;
    for (let i = 0; i < lines.length; i++) {
      const m = LABEL.exec(lines[i]) || LABEL_COL.exec(raw[i]) || LABEL_LONG.exec(lines[i]);
      if (m) {
        const v = clean(m[m.length - 1].split(/\s{3,}/)[0]);
        if (ok(v)) return v;
      }
      // Beschriftung allein in der Zeile, Name darunter
      if (LABEL_ONLY.test(lines[i]) && lines[i + 1]) {
        const v = clean(lines[i + 1]);
        if (ok(v) && !LABEL_ONLY.test(v)) return v;
      }
    }
    for (const l of lines) {
      if (!KEYWORD.test(l) || NOISE.test(l) || GENERIC_TITLE.test(l) || l.length > MAX_LEN + 20)
        continue;
      // Nur die Wortgruppe um das Schlüsselwort (z. B. "Hotel Gracery Tokyo")
      const v = clean(l.split(/\s{2,}|\|/)[0]);
      if (v.length >= 4 && KEYWORD.test(v) && !GENERIC_TITLE.test(v)) return v;
    }
    return '';
  }

  // ─── Zug und Flug ──────────────────────────────────────────────────────
  const TRAIN_NAMES =
    'Nozomi|Hikari|Kodama|Sakura|Mizuho|Tsubame|Hayabusa|Komachi|Yamabiko|Nasuno|Kagayaki|Shinkansen|Limited Express|JR|ICE|TGV|Zug|Train';
  const TRAIN_RE = new RegExp(`\\b(${TRAIN_NAMES})\\b[\\s#:.-]*([A-Z]{0,3}\\s?\\d{1,4})`, 'i');
  const FLIGHT_CODE_RE = /\b([A-Z]{2})\s?(\d{2,4})\b/;
  // Buchungsportale (Expedia, Check24 …) schreiben oft den Namen der Fluglinie statt des Kürzels:
  // "Jetstar Japan 513" -> "GK 513". Längere Namen zuerst, damit "Japan Airlines" vor "Japan" greift.
  const AIRLINES = [
    ['Jetstar Japan', 'GK'],
    ['Japan Airlines', 'JL'],
    ['JAL', 'JL'],
    ['All Nippon Airways', 'NH'],
    ['ANA', 'NH'],
    ['Peach Aviation', 'MM'],
    ['Peach', 'MM'],
    ['Skymark', 'BC'],
    ['Spring Japan', 'IJ'],
    ['Zipair', 'ZG'],
    ['StarFlyer', '7G'],
    ['Solaseed Air', '6J'],
    ['Air Do', 'HD'],
    ['Fuji Dream Airlines', 'JH'],
    ['Jetstar', 'JQ'],
    ['Lufthansa', 'LH'],
    ['Eurowings', 'EW'],
    ['Condor', 'DE'],
    ['Austrian', 'OS'],
    ['Swiss', 'LX'],
    ['KLM', 'KL'],
    ['Air France', 'AF'],
    ['British Airways', 'BA'],
    ['Finnair', 'AY'],
    ['Turkish Airlines', 'TK'],
    ['Emirates', 'EK'],
    ['Qatar Airways', 'QR'],
    ['Etihad', 'EY'],
    ['Korean Air', 'KE'],
    ['Asiana', 'OZ'],
    ['Cathay Pacific', 'CX'],
    ['Singapore Airlines', 'SQ'],
    ['Thai Airways', 'TG'],
    ['EVA Air', 'BR'],
    ['China Airlines', 'CI'],
    ['Ryanair', 'FR'],
    ['easyJet', 'U2'],
    ['Wizz Air', 'W6'],
    ['United', 'UA'],
    ['Delta', 'DL'],
    ['American Airlines', 'AA'],
  ].sort((a, b) => b[0].length - a[0].length);
  const AIRLINE_RE = new RegExp(
    `\\b(${AIRLINES.map((a) => a[0].replace(/ /g, '\\s+')).join('|')})\\s*(?:flug|flight|nr\\.?|no\\.?|#)?\\s*(\\d{2,4})\\b`,
    'i',
  );
  const airlineCode = (name) =>
    (AIRLINES.find((a) => a[0].toLowerCase() === name.replace(/\s+/g, ' ').toLowerCase()) ||
      [])[1] || '';
  // Unbekannte Fluglinie, aber erkennbar am Namen ("Sunrise Airways 120"): Name und Nummer übernehmen.
  const AIRLINE_NAME_RE =
    /\b((?:[A-Z][\w&-]*\s+){0,3}[A-Z]?[\w&-]*(?:air|airlines?|airways|aviation|jet)\b)\s+(\d{2,4})\b/i;
  // Flughäfen mit Kürzel → lesbarer Name. Wichtig bei Städten mit mehreren Flughäfen
  // (Tokyo Narita/Haneda, Osaka Kansai/Itami, Frankfurt/Hahn, Berlin, London …).
  const AIRPORTS = {
    NRT: 'Tokyo Narita',
    HND: 'Tokyo Haneda',
    KIX: 'Osaka Kansai',
    ITM: 'Osaka Itami',
    UKB: 'Kobe',
    NGO: 'Nagoya Chubu',
    NKM: 'Nagoya Komaki',
    FUK: 'Fukuoka',
    CTS: 'Sapporo New Chitose',
    OKD: 'Sapporo Okadama',
    OKA: 'Okinawa Naha',
    HIJ: 'Hiroshima',
    KOJ: 'Kagoshima',
    KMJ: 'Kumamoto',
    SDJ: 'Sendai',
    KMQ: 'Komatsu',
    TAK: 'Takamatsu',
    MYJ: 'Matsuyama',
    NGS: 'Nagasaki',
    OIT: 'Oita',
    KMI: 'Miyazaki',
    TOY: 'Toyama',
    IZO: 'Izumo',
    YGJ: 'Yonago',
    KCZ: 'Kochi',
    TKS: 'Tokushima',
    UBJ: 'Yamaguchi Ube',
    OKJ: 'Okayama',
    OBO: 'Obihiro',
    KUH: 'Kushiro',
    MMB: 'Memanbetsu',
    AKJ: 'Asahikawa',
    KIJ: 'Niigata',
    FSZ: 'Shizuoka',
    MMY: 'Miyako',
    ASJ: 'Amami',
    KKJ: 'Kitakyushu',
    HKD: 'Hakodate',
    ISG: 'Ishigaki',
    AOJ: 'Aomori',
    AXT: 'Akita',
    FRA: 'Frankfurt am Main',
    HHN: 'Frankfurt-Hahn',
    MUC: 'München',
    BER: 'Berlin Brandenburg',
    DUS: 'Düsseldorf',
    HAM: 'Hamburg',
    STR: 'Stuttgart',
    CGN: 'Köln/Bonn',
    NUE: 'Nürnberg',
    HAJ: 'Hannover',
    LEJ: 'Leipzig/Halle',
    DRS: 'Dresden',
    BRE: 'Bremen',
    FMM: 'Memmingen',
    NRN: 'Weeze',
    DTM: 'Dortmund',
    FKB: 'Karlsruhe/Baden-Baden',
    VIE: 'Wien',
    ZRH: 'Zürich',
    GVA: 'Genf',
    BSL: 'Basel',
    AMS: 'Amsterdam',
    CDG: 'Paris Charles de Gaulle',
    ORY: 'Paris Orly',
    BVA: 'Paris Beauvais',
    LHR: 'London Heathrow',
    LGW: 'London Gatwick',
    STN: 'London Stansted',
    LTN: 'London Luton',
    IST: 'Istanbul',
    SAW: 'Istanbul Sabiha Gökçen',
    DXB: 'Dubai',
    DOH: 'Doha',
    AUH: 'Abu Dhabi',
    HEL: 'Helsinki',
    CPH: 'Kopenhagen',
    WAW: 'Warschau',
    PRG: 'Prag',
    MAD: 'Madrid',
    BCN: 'Barcelona',
    FCO: 'Rom Fiumicino',
    CIA: 'Rom Ciampino',
    MXP: 'Mailand Malpensa',
    LIN: 'Mailand Linate',
    BGY: 'Mailand Bergamo',
    ICN: 'Seoul Incheon',
    GMP: 'Seoul Gimpo',
    PUS: 'Busan',
    TPE: 'Taipeh Taoyuan',
    TSA: 'Taipeh Songshan',
    HKG: 'Hongkong',
    SIN: 'Singapur',
    BKK: 'Bangkok Suvarnabhumi',
    DMK: 'Bangkok Don Mueang',
    PVG: 'Shanghai Pudong',
    SHA: 'Shanghai Hongqiao',
    PEK: 'Peking Capital',
    PKX: 'Peking Daxing',
    JFK: 'New York JFK',
    EWR: 'New York Newark',
    LGA: 'New York LaGuardia',
    LAX: 'Los Angeles',
    SFO: 'San Francisco',
    HNL: 'Honolulu',
  };
  // "NRT" → "Tokyo Narita (NRT)"; unbekannte Kürzel bleiben, wie sie sind.
  const airportLabel = (code) => {
    const c = String(code || '')
      .trim()
      .toUpperCase();
    if (!AIRPORTS[c]) return c;
    const k = 'airport:' + c,
      name = typeof dataText === 'function' ? dataText(k) : k; // Deutsch: unverändert → Name aus AIRPORTS
    return `${name === k ? AIRPORTS[c] : name} (${c})`;
  };
  // Abflughafen: erstes Kürzel in Klammern ("Tokyo, Japan (NRT-Narita Intl.)", "Frankfurt (FRA) - Tokio (HND)"),
  // sonst das erste bekannte Kürzel ("NRT" in einer eigenen Zeile).
  function departureAirport(lines) {
    for (const l of lines) {
      if (ARR_LINE_RE.test(l)) continue;
      const m = /\(([A-Z]{3})(?=[\s)\-–,])/.exec(l);
      if (m) return m[1];
    }
    for (const l of lines) {
      if (ARR_LINE_RE.test(l)) continue;
      const m = l.match(/\b[A-Z]{3}\b/g);
      const hit = m && m.find((c) => AIRPORTS[c]);
      if (hit) return hit;
    }
    return '';
  }
  const DEP_LABEL_RE = /\b(abflug|abfahrt|departure|depart)\b/i;
  const ARR_LINE_RE = /^\s*(ankunft|arrival|arrive|landung)\b/i;
  // Uhrzeit mit OCR-Toleranz: "1O:40" (O statt 0), "10.40", "10;40"
  const TIME = '([0-9O]{1,2}[:.;,][0-9O]{2})';
  const AIRPORT_TIME_RE = new RegExp(`\\b([A-Z]{3})\\b[^\\d\\n]{0,25}${TIME}\\b`);
  const LABEL_RE =
    /\b(terminal|gate|seat|sitz|gleis|platform|wagen|car|haltestelle)\b\s*[:#]?\s*([^\s]*)/gi;
  const normTime = (t) => {
    const [h, m] = t.replace(/O/g, '0').split(/[:.;,]/);
    return `${h.padStart(2, '0')}:${m}`;
  };
  const FLIGHT_CTX = /(flug|flight|airline|abflug|departure|boarding)/i;
  const DEP_RE = /(abfahrt|abflug|departure|depart(s|ure)?)\D{0,20}(\d{1,2}[:.]\d{2})/i;
  const SEAT_RE =
    /\b(gleis|platform|gate|sitz|seat|wagen|car|terminal)\s*[:#]?\s*([A-Z0-9][A-Z0-9 ,/-]{0,18})/gi;
  // Verbindung aus dem Text: { train, dep, seat } oder null. Heuristisch wie der Hotelname.
  // Tabellen-Layout aus App-Screenshots: eine Zeile nur mit Beschriftungen ("Terminal Gate Boarding time"),
  // darunter die Werte in gleicher Reihenfolge ("2 - -"). Liefert zusätzliche Zeilen "Terminal 2".
  const HEADER_RE =
    /\b(boarding time|terminal|gate|boarding|class|klasse|seat|sitz|gleis|platform)\b/gi;
  function tableLines(lines) {
    const out = [];
    lines.forEach((l, i) => {
      const labels = l.match(HEADER_RE) || [];
      if (labels.length < 2 || /[a-z0-9]/i.test(l.replace(HEADER_RE, '')) || !lines[i + 1]) return;
      const vals = lines[i + 1].split(' ').filter((t) => !/^[>|<»›]+$/.test(t));
      labels.forEach((lab, k) => {
        const v =
          vals.length === labels.length
            ? vals[k]
            : k === 0
              ? vals[0]
              : k === labels.length - 1
                ? vals[vals.length - 1]
                : '';
        if (v) out.push(`${lab} ${v}`);
      });
    });
    return out;
  }
  // Texterkennung mit Wortpositionen: zu jeder Beschriftung das Wort direkt darunter suchen ("Seat" über "18K").
  function labelLinesFromWords(words) {
    const out = [];
    for (const w of words || []) {
      if (!w || !w.bbox || !/^(terminal|gate|seat|sitz|gleis|platform)$/i.test(w.text || ''))
        continue;
      const h = w.bbox.y1 - w.bbox.y0,
        cx = (w.bbox.x0 + w.bbox.x1) / 2;
      let best = null;
      for (const v of words) {
        if (v === w || !v.bbox) continue;
        const dy = v.bbox.y0 - w.bbox.y1;
        if (dy < -h * 0.3 || dy > h * 3.5) continue;
        const dx = Math.abs((v.bbox.x0 + v.bbox.x1) / 2 - cx);
        if (dx > Math.max(w.bbox.x1 - w.bbox.x0, v.bbox.x1 - v.bbox.x0)) continue;
        if (!best || dy < best.dy) best = { dy, text: v.text };
      }
      if (best) out.push(`${w.text} ${best.text}`);
    }
    return out;
  }
  // ─── Mietwagen ─────────────────────────────────────────────────────────
  // Bestätigungen von Autovermietungen (Toyota, Times, Nippon, Europcar …) haben feste Beschriftungen:
  // Abholort, Mietzeitraum/Abholung, Fahrzeugklasse, Reservierungsnummer, Rückgabeort.
  // Nissan Rent a Car (maschinell übersetzt): "Abreisedatum und -zeit", "Rückgabedatum und -uhrzeit",
  // "Abflughafen" (= Abholfiliale), "Rücksendeadresse" (= Rückgabefiliale), "Allradantrieb", "Einweggebühr".
  const RENTAL_RE =
    /\b(abholort|abholstation|abholfiliale|mietzeitraum|mietbeginn|fahrzeugklasse|rückgabeort|rückgabefiliale|rückgabedatum|rücksendeadresse|einweggebühr|allradantrieb|winterreifen|rent[- ]?a[- ]?car|rentacar|autovermietung|pick[- ]?up (location|station|date|time)|rental period|vehicle class|car class|return location|drop[- ]?off)\b/i;
  // Wert hinter einer Beschriftung; umbrochene Folgezeilen ohne eigene Beschriftung gehören dazu
  // ("Mietzeitraum: Montag, 30. November 2026, 9:30" + "Uhr - Freitag, 4. Dezember 2026, 19:00 Uhr").
  const IS_LABEL = /^[^:：\d]{2,40}[:：]/;
  // Adresszeile oder Telefonnummer unter einem Ortsnamen gehört nicht mehr zum Namen ("1-11-28 Higashiodori")
  const ADDR_LINE = /(^|\s)\d{1,4}-\d|\d-\s*$|^\W*\(?0\d{1,4}[-\s]\d|\b\d{3}-\d{4}\b|\bjapan\b/i;
  const labeled = (lines, re, addr = false) => {
    const head = new RegExp(`^\\s*(?:${re.source})\\s*[:：]\\s*(.+)$`, 'i');
    for (let i = 0; i < lines.length; i++) {
      const m = head.exec(lines[i]);
      if (!m) continue;
      let v = m[m.length - 1].trim();
      for (
        let k = 1;
        k <= 2 &&
        lines[i + k] &&
        !IS_LABEL.test(lines[i + k]) &&
        !/^[-–=_]{4,}/.test(lines[i + k]) &&
        !(addr && ADDR_LINE.test(lines[i + k]));
        k++
      )
        v += ' ' + lines[i + k];
      return v.trim();
    }
    return '';
  };
  function extractRental(lines) {
    // Texterkennung verliert Umlaute am Zeilenanfang: "Ruckgabedatum", "Riicksendeadresse" -> "Rück…"
    lines = lines.map((l) => l.replace(/^R(?:ii|ü|ue|u)ck/i, 'Rück'));
    if (lines.filter((l) => RENTAL_RE.test(l)).length < 2) return null;
    const from = labeled(
      lines,
      /abholort|abholstation|abholfiliale|abholung(?:sort)?|abflughafen|pick[- ]?up(?: location| station)?/,
      true,
    );
    const back = labeled(
      lines,
      /rückgabeort|rückgabestation|rückgabefiliale|rücksendeadresse|rückgabe|return(?: location| station)?|drop[- ]?off(?: location)?/,
      true,
    );
    const backTime = labeled(
      lines,
      /rückgabedatum(?: und -?(?:uhr)?zeit)?|rückgabezeit|return (?:date|time)(?: and time)?/,
    );
    const period = labeled(lines, /mietzeitraum|mietdauer|rental period|zeitraum/);
    const pickTime = labeled(
      lines,
      /abholung(?:szeit| am)?|abholdatum(?: und -?(?:uhr)?zeit)?|abreisedatum(?: und -?(?:uhr)?zeit)?|mietbeginn|pick[- ]?up(?: date| time)?(?: and time)?/,
    );
    const car = labeled(
      lines,
      /fahrzeugklasse|fahrzeug|fahrzeugtyp|vehicle(?: class)?|car class|car type/,
    );
    const resNo = labeled(
      lines,
      /reservierungsnummer|reservierungsnr\.?|buchungsnummer|buchungsnr\.?|reservation (?:number|no\.?)|booking (?:number|no\.?)|confirmation (?:number|no\.?)/,
    );
    // Zeit: erste Uhrzeit im Mietzeitraum bzw. bei der Abholung ("9:30 Uhr", "09.30")
    const T = new RegExp(`(?:^|[^\\d])${TIME}(?!\\d)`, 'g');
    // Datumsangaben vorher entfernen, sonst wird "12.12.2026" als 12:12 gelesen
    const times = (str) =>
      [
        ...String(str || '')
          .replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ')
          .matchAll(T),
      ].map((m) => normTime(m[1]));
    const periodParts = period.split(/\s+[-–]\s+|\s+bis\s+|\s+to\s+/i);
    const dep = times(periodParts[0])[0] || times(pickTime)[0] || '';
    const backWhen =
      periodParts.length > 1
        ? periodParts
            .slice(1)
            .join(' ')
            .replace(/\s*Uhr\b/i, ' Uhr')
            .trim()
        : backTime
            .replace(/^(\d{1,2}[:.]\d{2})$/, (m, hm) => withClock(hm))
            .replace(/(\d{1,2}:\d{2})(?!\s*Uhr)\s*$/, (m, hm) => withClock(hm))
            .trim();
    // Klassen-Kürzel vorn weg ("(PH2) Note e-POWER"); "HINWEIS e-POWER" ist der übersetzte Nissan Note
    const shortCar = car
      .replace(/^\s*\([^)]{1,8}\)\s*/, '')
      .replace(/\bHINWEIS(?=\s*e-?\s?POWER)/i, 'Note')
      .replace(/e-\s+POWER/i, 'e-POWER')
      .split(/\s*\(/)[0]
      .trim()
      .slice(0, 60);
    const note = back ? returnNote(back + (backWhen ? `, ${backWhen}` : '')).slice(0, 200) : '';
    if (!from && !dep && !shortCar) return null;
    // Mietzeitraum als Datum: damit der Wagen in alle Etappen bis zur Rückgabe kommt
    const start = parseDateText(periodParts[0] || '') || parseDateText(pickTime);
    const until =
      (periodParts.length > 1 ? parseDateText(periodParts.slice(1).join(' ')) : '') ||
      parseDateText(backTime);
    return {
      kind: 'rental',
      train: shortCar || say('app.transport.mietwagen', 'Mietwagen'),
      dep,
      arr: '',
      from: from.slice(0, 60),
      terminal: '',
      gate: '',
      seat: resNo ? `Nr. ${resNo}`.slice(0, 40) : '',
      note,
      start,
      until,
    };
  }
  // ─── E-Ticket / Reiseplan der Fluglinie (IATA-Format) ─────────────────────
  // "1 MIYAZAKI" / "6J110" / "H(Y) 07DEC2026 MON 1755 OK" / "13B" / "NAGOYA (CHUBU) 1 SOLASEED 07DEC2026 1905 MON":
  // Datum als 07DEC2026, Zeiten ohne Doppelpunkt, Fluglinien-Kürzel auch mit Ziffer (6J, 7G).
  const MONTHS = {
    JAN: 1,
    FEB: 2,
    MAR: 3,
    APR: 4,
    MAY: 5,
    JUN: 6,
    JUL: 7,
    AUG: 8,
    SEP: 9,
    OCT: 10,
    NOV: 11,
    DEC: 12,
  };
  const ET_SEG_RE =
    /\b(\d{1,2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{4}|\d{2})\b.*?\b([01]\d|2[0-3])([0-5]\d)\b/;
  const ET_FLIGHT_RE = /^(?:[A-Z]\d|\d[A-Z]|[A-Z]{2})\s?\d{1,4}$/;
  const cityCase = (t) => t.toLowerCase().replace(/(^|[\s(/-])\p{L}/gu, (c) => c.toUpperCase());
  function extractEticket(lines) {
    if (!lines.some((l) => /\b(e-?ticket|electronic ticket|itinerary|reiseplan)\b/i.test(l)))
      return null;
    const fi = lines.findIndex((l) => ET_FLIGHT_RE.test(l));
    if (fi < 0) return null;
    const fm = /^([A-Z0-9]{2})\s?(\d{1,4})$/.exec(lines[fi]);
    const segs = [];
    for (let i = Math.max(0, fi - 2); i < Math.min(lines.length, fi + 8) && segs.length < 2; i++) {
      const m = ET_SEG_RE.exec(lines[i]);
      if (m) segs.push({ i, m });
    }
    if (!segs.length) return null;
    const d = segs[0].m,
      year = d[3].length === 2 ? '20' + d[3] : d[3];
    const date = `${year}-${String(MONTHS[d[2]]).padStart(2, '0')}-${d[1].padStart(2, '0')}`;
    const dep = `${d[4]}:${d[5]}`,
      arr = segs[1] ? `${segs[1].m[4]}:${segs[1].m[5]}` : '';
    // Städte: Zeile vor der Flugnummer bzw. Anfang der Ankunftszeile; Kürzel aus der Preisberechnung ("KMI 6J NGO")
    const CITY = /^(?:\d\s+)?([A-Z][A-Z .()/-]{2,40}?)(?=\s+\d|\s*$)/;
    let from = (CITY.exec(lines[fi - 1] || '') || [])[1] || '';
    let to = segs[1] ? (CITY.exec(lines[segs[1].i]) || [])[1] || '' : '';
    const codes = lines
      .map((l) => new RegExp(`\\b([A-Z]{3}) ${fm[1]} ([A-Z]{3})`).exec(l))
      .find(Boolean);
    if (codes && AIRPORTS[codes[1]]) from = codes[1];
    else from = from ? cityCase(from.trim()) : '';
    if (codes && AIRPORTS[codes[2]]) to = codes[2];
    else to = to ? cityCase(to.trim()) : '';
    const seatLine = lines
      .slice(fi + 1, segs[1] ? segs[1].i : fi + 5)
      .find((l) => /^\d{1,2}[A-K]$/.test(l));
    return {
      train: `${fm[1]} ${fm[2]}`,
      dep,
      arr,
      from,
      to,
      date,
      terminal: '',
      gate: '',
      seat: seatLine || '',
      note: '',
    };
  }
  function extractTransit(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const rental = extractRental(lines);
    if (rental) return rental;
    const ticket = extractEticket(lines);
    if (ticket) return ticket;
    lines.push(...tableLines(lines));
    let train = '';
    for (const l of lines) {
      const m = TRAIN_RE.exec(l);
      if (m) {
        train = (m[1] + ' ' + m[2]).replace(/\s+/g, ' ').trim();
        break;
      }
    }
    // Fluglinie ausgeschrieben ("Jetstar Japan 513")
    if (!train) {
      for (const l of lines) {
        const m = AIRLINE_RE.exec(l);
        if (m) {
          train = airlineCode(m[1]) + ' ' + m[2];
          break;
        }
      }
    }
    // Flugnummer: zuerst in Zeilen mit Flug-Wort, sonst irgendwo (Screenshots haben oft nur "JL407" in einer Zeile)
    if (!train) {
      const ordered = [...lines.filter((l) => FLIGHT_CTX.test(l)), ...lines];
      for (const l of ordered) {
        const m = FLIGHT_CODE_RE.exec(l);
        if (m) {
          train = m[1] + ' ' + m[2];
          break;
        }
      }
    }
    const hm = normTime;
    let dep = '';
    for (const l of lines) {
      if (/(check[- ]?in|check[- ]?out|hotel|unterkunft)/i.test(l)) continue;
      const m = DEP_RE.exec(l);
      if (m) {
        dep = hm(m[3].replace(/O/g, '0'));
        break;
      }
    }
    // Uhrzeit über bzw. neben der Beschriftung ("15:25 Uhr" / "Abflug: Sa., 28. Nov."): Expedia u. a.
    // Bei zwei Spalten in einer Zeile ("15:25 uhr 17:55 uhr") ist die erste Zeit der Abflug.
    if (!dep) {
      const i = lines.findIndex(
        (l) => DEP_LABEL_RE.test(l) && !/(check[- ]?in|check[- ]?out)/i.test(l),
      );
      if (i >= 0) {
        for (const l of [lines[i], lines[i - 1], lines[i - 2]].filter(Boolean)) {
          const m = new RegExp(`(?:^|[^\\d])${TIME}(?!\\d)`).exec(l);
          if (m) {
            dep = hm(m[1]);
            break;
          }
        }
      }
    }
    // Ankunft: zweite Zeit in der Zeile über "Abflug … Ankunft …" bzw. Zeit über/neben "Ankunft"
    let arr = '';
    {
      const T = new RegExp(`(?:^|[^\\d])${TIME}(?!\\d)`, 'g');
      const times = (l) => [...l.matchAll(T)].map((m) => m[1]);
      const ai = lines.findIndex((l) => /\b(ankunft|arrival|arrives?|landung)\b/i.test(l));
      if (ai >= 0) {
        const sameLineDep = DEP_LABEL_RE.test(lines[ai]);
        const own = times(lines[ai]).filter((x) => !/[.,]/.test(x) || /[:]/.test(x));
        if (own.length && !sameLineDep) arr = hm(own[0]);
        else if (own.length >= 2) arr = hm(own[1]);
        else {
          for (const l of [lines[ai - 1], lines[ai - 2]].filter(Boolean)) {
            const ts = times(l);
            if (sameLineDep && ts.length >= 2) {
              arr = hm(ts[1]);
              break;
            }
            if (!sameLineDep && ts.length) {
              arr = hm(ts[ts.length - 1]);
              break;
            }
          }
        }
      }
      if (arr && arr === dep) arr = '';
    }
    // Ohne Beschriftung: Flughafen-Kürzel mit Uhrzeit ("NRT 10:40") ist der Abflug, wenn es eine Flugnummer gibt
    if (!dep && train && /^[A-Z]{2} \d/.test(train)) {
      // Flughafen und Zeit können in getrennten Zeilen stehen: einzelne Zeile und Zeilenpaare prüfen
      const cand = lines.flatMap((l, i) => [l, i + 1 < lines.length ? l + ' ' + lines[i + 1] : '']);
      for (const l of cand) {
        const m = AIRPORT_TIME_RE.exec(l);
        if (m) {
          dep = hm(m[2]);
          break;
        }
      }
    }
    // Fluglinie nur am Namen erkennbar
    if (!train) {
      for (const l of lines) {
        const m = AIRLINE_NAME_RE.exec(l);
        if (m && !/(reiseplan|itinerary|bestätigung|confirmation)/i.test(l)) {
          train = (m[1] + ' ' + m[2]).replace(/\s+/g, ' ').trim();
          break;
        }
      }
    }
    // Letzter Ausweg bei erkanntem Flug: erste Uhrzeit im Text, die nicht zu Hotel oder Check-in gehört
    if (!dep && train) {
      // Erst ab der Zeile mit der Flug-/Zugnummer suchen: davor steht oft die Uhr der Statusleiste
      const from = Math.max(
        0,
        lines.findIndex((l) => FLIGHT_CODE_RE.test(l) || TRAIN_RE.test(l)),
      );
      for (const l of lines.slice(from)) {
        if (/(check[- ]?in|check[- ]?out|hotel|unterkunft|uhr\s*\(|ortszeit|stornier)/i.test(l))
          continue;
        const m = new RegExp(`\\b${TIME}\\b`).exec(l);
        if (m) {
          dep = hm(m[1]);
          break;
        }
      }
    }
    // Beschriftung und Wert: "Terminal 2", "Gate 23", "Seat 18K" – oder der Wert steht in der nächsten Zeile
    const parts = { terminal: '', gate: '', seat: [] };
    const valueOk = (v) => /\d/.test(v) && v.length <= 8;
    // Terminal/Gate der Ankunft gehören nicht zur Abfahrt: Zeilen ab "Ankunft …" bis zum nächsten
    // "Abflug …" überspringen; stehen beide Spalten in einer Zeile ("Terminal 3 Terminal D, Gate 1"),
    // nur bis zur zweiten Beschriftung lesen.
    let arrival = false;
    lines.forEach((l, i) => {
      if (ARR_LINE_RE.test(l)) arrival = true;
      else if (/^\s*(abflug|abfahrt|departure|depart)\b/i.test(l)) arrival = false;
      if (arrival) return;
      const twice =
        l.search(/\bterminal\b.*?\bterminal\b/i) >= 0
          ? l.slice(0, l.toLowerCase().indexOf('terminal', l.toLowerCase().indexOf('terminal') + 8))
          : null;
      if (twice !== null) l = twice;
      LABEL_RE.lastIndex = 0;
      let m;
      while ((m = LABEL_RE.exec(l))) {
        let v = m[2].replace(/[.,;|>]+$/, '');
        if (!v && lines[i + 1] && !/^[A-Za-z]{3,}/.test(lines[i + 1]))
          v = lines[i + 1].split(' ')[0].replace(/[.,;|>]+$/, '');
        // Häufige OCR-Verwechslungen: I/l statt 1, O statt 0 (z. B. "I8K" -> "18K", "1O" -> "10")
        v = v
          .replace(/^[Il|](?=\d|[A-K]$)/, '1')
          .replace(/O/g, '0')
          .replace(/^(\d+)[lI]$/, '$11');
        if (!valueOk(v)) continue;
        const label = m[1].toLowerCase();
        if (label === 'terminal') {
          if (!parts.terminal) parts.terminal = v;
        } else if (label === 'gate' || label === 'gleis' || label === 'platform') {
          if (!parts.gate) parts.gate = v;
        } else if (label === 'wagen' || label === 'car')
          parts.seat.push(say('rest2.modA.wagen', `Wagen ${v}`, { v }));
        else parts.seat.push(v);
      }
    });
    const seat = [...new Set(parts.seat)].slice(0, 3).join(' · ').slice(0, 40);
    const terminal = parts.terminal.slice(0, 20),
      gate = parts.gate.slice(0, 20);
    if (!train && !dep) return null;
    const from = /^[A-Z0-9]{2} \d/.test(train) ? departureAirport(lines) : '';
    return { train: train.slice(0, 60), dep, arr, from, terminal, gate, seat, note: '' };
  }
  // Verbindung mit Abflughafen und Ankunft ist vollständig: dann wird nichts mehr nachgelesen.
  const hasFullTransit = (t) => !!(t && t.from && t.arr);
  const sameTransit = (a, b) => !!a && !!b && a.train === b.train && a.dep === b.dep;

  // Laden über core/lazy.js (loadScriptOnce: einmal je Adresse, mit SRI); Fehlermeldung bleibt übersetzt
  function loadScript(src, integrity) {
    return window
      .loadScriptOnce(src, integrity)
      .catch(() =>
        Promise.reject(
          new Error(
            _t('bookingread.buchungenAusBestaetigungen.bibliothekKonnteNichtGeladenWerden'),
          ),
        ),
      );
  }

  // pdf.js bei Bedarf laden (auch für die PDF-Anzeige in features/documents.js)
  // Worker-Skripte kennen kein SRI-Attribut: Datei mit Integritätsprüfung holen und als Blob-Worker starten
  // (CSP: worker-src erlaubt blob:). Schlägt das fehl (z. B. offline ohne Cache), bleibt der CDN-Pfad.
  let pdfWorkerUrl = null;
  async function pdfWorkerSrc() {
    if (pdfWorkerUrl) return pdfWorkerUrl;
    try {
      const r = await fetch(PDFJS_WORKER, { integrity: PDFJS_WORKER_SRI, mode: 'cors' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      pdfWorkerUrl = URL.createObjectURL(
        new Blob([await r.arrayBuffer()], { type: 'text/javascript' }),
      );
    } catch (e) {
      console.warn('pdf.js-Worker mit Integritätsprüfung nicht ladbar:', e.message || e);
      return PDFJS_WORKER;
    }
    return pdfWorkerUrl;
  }
  async function loadPdfJs() {
    if (!window.pdfjsLib) await loadScript(PDFJS, PDFJS_SRI);
    const lib = window.pdfjsLib;
    if (!lib) throw new Error(_t('bookingread.buchungenAusBestaetigungen.pdfJsNichtVerfuegbar'));
    lib.GlobalWorkerOptions.workerSrc = await pdfWorkerSrc();
    return lib;
  }
  // ─── Bordkarten-Barcode (IATA BCBP) ─────────────────────────────────────
  // Bordkarten tragen einen genormten Barcode (PDF417/Aztec/QR): "M1NAME/VORNAME  EPNR123 NRTFUKGK 0513 332Y012A0045 100".
  // Er enthält Flugnummer, Strecke, Tag im Jahr und Sitz – ohne Raten. Die Abflugzeit steht nicht darin.
  const BCBP_RE =
    /^M[1-4](.{20})[ A-Z](.{7})([A-Z]{3})([A-Z]{3})([A-Z0-9 ]{3})([0-9 ]{4}[A-Z ]?)(\d{3})([A-Z ])([0-9A-Z ]{4})/;
  function parseBCBP(raw, now = new Date()) {
    const m = BCBP_RE.exec(String(raw || ''));
    if (!m) return null;
    const carrier = m[5].trim(),
      fl = /^0*(\d{1,4})([A-Z]?)/.exec(m[6].trim());
    if (!/^[A-Z0-9]{2,3}$/.test(carrier) || !fl) return null;
    // Sitz "012A" -> "12A"; "INF"/Leer = kein Sitz
    const seatM = /^0*(\d{1,3}[A-Z])$/.exec(m[9].trim());
    // Tag im Jahr -> Datum: das nächste passende Datum ab ca. einem Monat vor heute
    let date = '';
    const doy = Number(m[7]);
    if (doy >= 1 && doy <= 366) {
      for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
        const d = new Date(Date.UTC(y, 0, doy));
        if (d.getTime() >= now.getTime() - 30 * 864e5) {
          date = d.toISOString().slice(0, 10);
          break;
        }
      }
    }
    return {
      train: `${carrier} ${fl[1]}${fl[2]}`,
      seat: seatM ? seatM[1] : '',
      from: m[3],
      to: m[4],
      date,
    };
  }
  const BARCODE_FORMATS = ['pdf417', 'aztec', 'qr_code', 'data_matrix'];
  const ZXING = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
  const ZXING_SRI = 'sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB';
  async function decodeBarcodes(canvas) {
    // 1) Eingebaute Erkennung des Browsers (Chrome/Android), 2) sonst ZXing bei Bedarf laden
    try {
      if ('BarcodeDetector' in window) {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const formats = BARCODE_FORMATS.filter((f) => supported.includes(f));
        if (
          formats.length === BARCODE_FORMATS.length ||
          (formats.includes('pdf417') && formats.includes('aztec'))
        ) {
          const found = await new window.BarcodeDetector({ formats }).detect(canvas);
          return found.map((b) => b.rawValue).filter(Boolean);
        }
      }
    } catch (e) {
      /* weiter mit ZXing */
    }
    try {
      if (!window.ZXing) await loadScript(ZXING, ZXING_SRI);
      const Z = window.ZXing;
      if (!Z) return [];
      const hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [
        Z.BarcodeFormat.PDF_417,
        Z.BarcodeFormat.AZTEC,
        Z.BarcodeFormat.QR_CODE,
        Z.BarcodeFormat.DATA_MATRIX,
      ]);
      hints.set(Z.DecodeHintType.TRY_HARDER, true);
      const reader = new Z.MultiFormatReader();
      reader.setHints(hints);
      const bmp = new Z.BinaryBitmap(
        new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(fitCanvas(canvas, 2000))),
      );
      const r = reader.decode(bmp);
      return r && r.getText() ? [r.getText()] : [];
    } catch (e) {
      return [];
    } // kein Barcode gefunden (NotFoundException) oder Bibliothek nicht ladbar
  }

  // ─── Bilder vorbereiten ────────────────────────────────────────────────
  async function blobToCanvas(blob) {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    return c;
  }
  function fitCanvas(src, maxSide) {
    const k = Math.min(1, maxSide / Math.max(src.width, src.height));
    if (k === 1) return src;
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * k);
    c.height = Math.round(src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  // Für die Texterkennung: Statusleiste bei Handy-Screenshots abschneiden (sonst wird deren Uhrzeit
  // zur "Abfahrt"), kleine Bilder vergrößern, Graustufen, dunkle Screenshots invertieren, Kontrast strecken.
  function prepareForOcr(src) {
    const top = src.height > src.width * 1.6 ? Math.round(src.height * 0.035) : 0;
    const h0 = src.height - top;
    let k = Math.max(1, 1600 / src.width);
    k = Math.min(k, 2400 / src.width, Math.sqrt(9e6 / (src.width * h0)));
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * k);
    c.height = Math.round(h0 * k);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, top, src.width, h0, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height),
      px = img.data,
      n = px.length / 4;
    const hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) {
      const v = ((px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000) | 0;
      px[i] = v;
      sum += v;
      hist[v]++;
    }
    const invert = sum / n < 110;
    let lo = 0,
      hi = 255,
      acc = 0;
    for (; lo < 255 && (acc += hist[lo]) < n * 0.02; lo++);
    acc = 0;
    for (; hi > 0 && (acc += hist[hi]) < n * 0.02; hi--);
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < px.length; i += 4) {
      let v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / span));
      if (invert) v = 255 - v;
      px[i] = px[i + 1] = px[i + 2] = v;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  async function ocr(canvasOrBlob) {
    if (!window.Tesseract) await loadScript(TESSERACT, TESSERACT_SRI);
    if (!window.Tesseract)
      throw new Error(_t('bookingread.buchungenAusBestaetigungen.texterkennungNichtVerfuegbar'));
    let res;
    // Englisch + Deutsch (Umlaute, "Abflug", "Gleis"); falls das deutsche Paket nicht lädt, nur Englisch
    try {
      res = await window.Tesseract.recognize(canvasOrBlob, 'eng+deu');
    } catch (e) {
      res = await window.Tesseract.recognize(canvasOrBlob, 'eng');
    }
    const data = res && res.data;
    if (!data) return '';
    // Wortpositionen nutzen, damit Werte unter ihrer Beschriftung gefunden werden (Spalten-Layout)
    let extra = [];
    try {
      extra = labelLinesFromWords(data.words);
    } catch (e) {
      window.softErr?.(e);
    }
    return (data.text || '') + '\n' + extra.join('\n');
  }
  // Textstücke einer PDF-Seite zu Zeilen zusammensetzen. Manche PDFs (z. B. Booking.com-Belege) zerlegen
  // Wörter in einzelne Buchstabengruppen ("H" "ot" "e" "l"); deshalb entscheidet der Abstand, ob ein
  // Leerzeichen dazwischen gehört. Eine breite Lücke (Tabellenspalte) wird zu drei Leerzeichen,
  // damit Beschriftung und Wert getrennt bleiben ("Name der Unterkunft   Hotel X").
  function joinTextItems(items) {
    let text = '',
      last = null;
    for (const it of items || []) {
      if (!it || typeof it.str !== 'string') continue;
      const tr = it.transform || [];
      const size = Math.abs(tr[3]) || Math.abs(tr[0]) || 10;
      const x = Number(tr[4]),
        y = Number(tr[5]);
      const w = Number(it.width),
        known = Number.isFinite(x) && Number.isFinite(w);
      if (
        last &&
        Number.isFinite(y) &&
        Number.isFinite(last.y) &&
        Math.abs(y - last.y) > size * 0.3
      ) {
        text = text.replace(/[ ]+$/, '') + '\n';
        last = null;
      }
      if (!it.str.trim()) {
        // Leerzeichen-Stück: breit = Spaltenlücke
        if (it.str || w) text += known && w > size * 1.5 ? '   ' : ' ';
        last = { y, end: known ? x + w : null, space: true };
        continue;
      }
      if (last && !last.space) {
        const gap = known && last.end != null ? x - last.end : null;
        text += gap == null ? ' ' : gap > size * 1.5 ? '   ' : gap > size * 0.2 ? ' ' : '';
      } else if (
        last &&
        last.space &&
        known &&
        last.end != null &&
        x - last.end > size * 1.5 &&
        !/ {3}$/.test(text)
      ) {
        text += '  ';
      }
      text += it.str;
      last = { y, end: known ? x + w : null, space: /\s$/.test(it.str) };
    }
    return text.replace(/[ ]+$/gm, '');
  }
  async function pdfRead(blob, wantCodes) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument(pdfSource(new Uint8Array(await blob.arrayBuffer()))).promise;
    let text = '';
    for (let p = 1; p <= Math.min(pdf.numPages, 3); p++) {
      const content = await (await pdf.getPage(p)).getTextContent();
      text += joinTextItems(content.items) + '\n';
    }
    // Seite 1 als Bild: für den Barcode und für gescannte PDFs ohne Textebene
    const noText = text.replace(/\s+/g, '').length < 20;
    let codes = [],
      c = null;
    if (wantCodes || noText || visionEnabled()) {
      const page = await pdf.getPage(1);
      const vp = page.getViewport({ scale: 2 });
      c = document.createElement('canvas');
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      if (wantCodes) codes = await decodeBarcodes(c);
      if (noText) text = await ocr(prepareForOcr(c));
    }
    return { text, codes, canvas: c };
  }
  async function imageRead(blob, wantCodes) {
    let canvas = null;
    try {
      canvas = await blobToCanvas(blob);
    } catch (e) {
      /* altes Gerät: direkt lesen */
    }
    if (!canvas) return { text: await ocr(blob), codes: [] };
    const codes = wantCodes ? await decodeBarcodes(canvas) : [];
    let text;
    try {
      text = await ocr(prepareForOcr(canvas));
    } catch (e) {
      if (/nicht verfügbar|geladen/.test(e.message)) throw e;
      text = await ocr(canvas);
    }
    return { text, codes, canvas };
  }
  // Text (und Barcodes) einer gespeicherten Bestätigung (über die Dokumente-Schnittstelle)
  async function readDocument(docId, wantCodes) {
    const d = await window.documentsFeature?.sync?.get(docId);
    if (!d) return { text: '', codes: [] };
    return d.kind === 'pdf'
      ? pdfRead(d.blob, wantCodes)
      : d.kind === 'mail'
        ? mailRead(d.blob)
        : imageRead(d.blob, wantCodes);
  }

  // ─── Buchungsmails (.eml, .html, eingefügter Text) ─────────────────────
  // Viele Anbieter (Booking.com, Fluglinien, Bahn, Mietwagen) legen in ihre Mails maschinenlesbare
  // Buchungsdaten nach schema.org (JSON-LD) – dieselben, aus denen Gmail seine Reisekarten baut.
  // Sind sie da, sind Hotel, Daten und Flugnummer exakt; sonst zählt der lesbare Text (Regeln + KI).
  const bytesOf = (bin) => Uint8Array.from(bin, (c) => c.charCodeAt(0) & 255);
  function decodeBytes(bin, charset) {
    try {
      return new TextDecoder(
        String(charset || 'utf-8')
          .toLowerCase()
          .replace(/^(x-)?(sjis|shift-jis)$/, 'shift_jis'),
      ).decode(bytesOf(bin));
    } catch (e) {
      try {
        return new TextDecoder('utf-8').decode(bytesOf(bin));
      } catch (e2) {
        return bin;
      }
    }
  }
  const qpDecode = (t) =>
    t
      .replace(/=\r?\n/g, '')
      .replace(/=([0-9A-F]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
  function b64Decode(t) {
    try {
      return atob(t.replace(/[^A-Za-z0-9+/=]/g, ''));
    } catch (e) {
      return '';
    }
  }
  function headerParam(h, name) {
    const m = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(h || '');
    return m ? (m[1] ?? m[2]) : '';
  }
  // MIME-Mail (als Binär-String) → Liste der Textteile { type, text }
  function mimeParts(bin, depth = 0) {
    const sep = /\r?\n\r?\n/.exec(bin);
    if (!sep || depth > 6) return [];
    const head = bin.slice(0, sep.index).replace(/\r?\n[ \t]+/g, ' '),
      body = bin.slice(sep.index + sep[0].length);
    const hdr = (n) => (new RegExp(`^${n}:\\s*(.*)$`, 'im').exec(head) || [])[1] || '';
    const ctype = hdr('Content-Type') || 'text/plain',
      cte = hdr('Content-Transfer-Encoding').trim().toLowerCase();
    if (/^multipart\//i.test(ctype)) {
      const b = headerParam(ctype, 'boundary');
      if (!b) return [];
      return body
        .split(new RegExp(`\r?\n?--${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:--)?[ \t]*\r?\n?`))
        .flatMap((part) => (part.trim() ? mimeParts(part, depth + 1) : []));
    }
    if (/^message\/rfc822/i.test(ctype)) return mimeParts(body, depth + 1);
    if (!/^text\/(plain|html)/i.test(ctype)) return [];
    const raw =
      cte === 'quoted-printable' ? qpDecode(body) : cte === 'base64' ? b64Decode(body) : body;
    return [
      {
        type: /html/i.test(ctype) ? 'html' : 'text',
        text: decodeBytes(raw, headerParam(ctype, 'charset')),
      },
    ];
  }
  const ENT = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    auml: 'ä',
    ouml: 'ö',
    uuml: 'ü',
    Auml: 'Ä',
    Ouml: 'Ö',
    Uuml: 'Ü',
    szlig: 'ß',
    euro: '€',
    yen: '¥',
    ndash: '–',
    mdash: '—',
  };
  const decodeEntities = (t) =>
    t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
      e[0] === '#'
        ? String.fromCodePoint(
            parseInt(
              e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1),
              e[1] === 'x' || e[1] === 'X' ? 16 : 10,
            ) || 32,
          )
        : (ENT[e] ?? m),
    );
  // HTML → lesbarer Text; Tabellenzellen mit Spaltenlücke, damit Beschriftung und Wert getrennt bleiben
  function htmlToText(html) {
    return decodeEntities(
      String(html || '')
        .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|tr|li|h[1-6]|table|section|header|footer)>/gi, '\n')
        .replace(/<\/t[dh]>/gi, '   ')
        .replace(/<[^>]+>/g, ''),
    )
      .replace(/[ \t ]*\n[ \t ]*/g, '\n')
      .replace(/[ \t ]{4,}/g, '   ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  // JSON-LD-Blöcke einer HTML-Seite → flache Liste von Objekten (auch @graph und Listen)
  function jsonLdObjects(html) {
    const out = [];
    const walk = (o) => {
      if (Array.isArray(o)) o.forEach(walk);
      else if (o && typeof o === 'object') {
        out.push(o);
        if (o['@graph']) walk(o['@graph']);
      }
    };
    for (const m of String(html || '').matchAll(
      /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
    )) {
      try {
        walk(JSON.parse(decodeEntities(m[1].trim())));
      } catch (e) {
        /* kaputter Block: überspringen */
      }
    }
    return out;
  }
  // Mail-Datei oder eingefügter Text → { text, ld }
  function readMailText(bin) {
    const isMime =
      /^(?:[\w-]+:.*\r?\n)+/m.test(bin.slice(0, 2000)) &&
      /^(content-type|mime-version|received|from|subject):/im.test(bin.slice(0, 4000));
    const parts = isMime
      ? mimeParts(bin)
      : [
          /<(html|body|table|div|script)\b/i.test(bin)
            ? { type: 'html', text: decodeBytes(bin) }
            : { type: 'text', text: decodeBytes(bin) },
        ];
    const html = parts
      .filter((p) => p.type === 'html')
      .map((p) => p.text)
      .join('\n');
    const plain = parts
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join('\n');
    const ld = structuredBooking(jsonLdObjects(html));
    return { text: html ? htmlToText(html) : plain, ld };
  }
  async function mailRead(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000)
      bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    const r = readMailText(bin);
    return { text: r.text, codes: [], canvas: null, ld: r.ld };
  }
  // schema.org-Reservierung → Felder der App. Uhrzeiten so, wie sie im Datum stehen (Ortszeit des Anbieters).
  const ldText = (v) =>
    typeof v === 'string'
      ? v.trim()
      : v && typeof v === 'object'
        ? String(v.name || v['@id'] || '').trim()
        : '';
  const ldDate = (v) => {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v || ''));
    return m ? m[1] : '';
  };
  const ldTime = (v) => {
    const m = /T(\d{2}):(\d{2})/.exec(String(v || ''));
    return m ? `${m[1]}:${m[2]}` : '';
  };
  const ldType = (o) =>
    []
      .concat(o?.['@type'] || [])
      .map(String)
      .join(' ');
  function structuredBooking(objs) {
    const res = (objs || []).filter((o) => /Reservation\b/.test(ldType(o)) && o.reservationFor);
    for (const r of res) {
      const t = ldType(r),
        f = Array.isArray(r.reservationFor) ? r.reservationFor[0] : r.reservationFor;
      const nr = ldText(r.reservationNumber || r.confirmationNumber);
      const seatOf = () =>
        ldText(r.airplaneSeat) ||
        ldText(r.reservedTicket?.ticketedSeat?.seatNumber) +
          (r.reservedTicket?.ticketedSeat?.seatSection
            ? ` (${say('rest2.modA.wagen', `Wagen ${ldText(r.reservedTicket.ticketedSeat.seatSection)}`, { v: ldText(r.reservedTicket.ticketedSeat.seatSection) })})`
            : '');
      if (/LodgingReservation/.test(t)) {
        const hotel = ldText(f).slice(0, 80);
        if (!hotel) continue;
        return {
          kind: 'hotel',
          hotel,
          checkin: ldDate(r.checkinTime || r.checkinDate),
          checkoutDate: ldDate(r.checkoutTime || r.checkoutDate),
          checkout: ldTime(r.checkoutTime),
          number: nr,
        };
      }
      if (/RentalCarReservation/.test(t)) {
        const back = ldText(r.dropoffLocation),
          until = ldDate(r.dropoffTime),
          bt = ldTime(r.dropoffTime);
        const when = [until ? showDate(until) : '', bt ? withClock(bt) : '']
          .filter(Boolean)
          .join(' ');
        return {
          kind: 'rental',
          train: (
            ldText(f) ||
            ldText(f.model) ||
            ldText(f.brand) ||
            say('app.transport.mietwagen', 'Mietwagen')
          ).slice(0, 60),
          from: ldText(r.pickupLocation).slice(0, 60),
          dep: ldTime(r.pickupTime),
          date: ldDate(r.pickupTime),
          start: ldDate(r.pickupTime),
          until,
          seat: nr ? `Nr. ${nr}`.slice(0, 40) : '',
          note: back ? returnNote(back + (when ? `, ${when}` : '')).slice(0, 200) : '',
        };
      }
      if (/FlightReservation/.test(t)) {
        const code = ldText(f.airline?.iataCode) || (typeof f.airline === 'object' ? '' : '');
        const num = String(f.flightNumber || '').trim();
        const train = /^(?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d/.test(num)
          ? num.replace(/^([A-Z0-9]{2})\s?/, '$1 ')
          : [code, num].filter(Boolean).join(' ');
        const ap = (a) => (a?.iataCode ? String(a.iataCode).toUpperCase() : ldText(a));
        if (!train) continue;
        return {
          kind: 'flight',
          train: train.slice(0, 60),
          dep: ldTime(f.departureTime),
          arr: ldTime(f.arrivalTime),
          date: ldDate(f.departureTime),
          from: ap(f.departureAirport),
          to: ap(f.arrivalAirport),
          terminal: ldText(f.departureTerminal),
          gate: ldText(f.departureGate),
          seat: seatOf(),
        };
      }
      if (/(Train|Bus|Boat)Reservation/.test(t)) {
        const name = [f.trainName || f.busName || f.name, f.trainNumber || f.busNumber]
          .map(ldText)
          .filter(Boolean)
          .join(' ');
        if (!name && !f.departureTime) continue;
        return {
          kind: /Bus/.test(t) ? 'bus' : /Boat/.test(t) ? 'ferry' : 'train',
          train: (
            name ||
            (/Bus/.test(t)
              ? say('app.transport.bus', 'Bus')
              : /Boat/.test(t)
                ? say('app.transport.faehre', 'Fähre')
                : say('app.transport.zug', 'Zug'))
          ).slice(0, 60),
          dep: ldTime(f.departureTime),
          arr: ldTime(f.arrivalTime),
          date: ldDate(f.departureTime),
          from: ldText(f.departureStation || f.departureBusStop || f.departureBoatTerminal).slice(
            0,
            60,
          ),
          to: ldText(f.arrivalStation || f.arrivalBusStop || f.arrivalBoatTerminal).slice(0, 60),
          terminal: '',
          gate: ldText(f.departurePlatform),
          seat: seatOf(),
        };
      }
    }
    return null;
  }

  // ─── KI-Ergänzung über den eigenen Worker ──────────────────────────────
  // Nur wenn die Regeln Felder nicht finden. Vorher werden E-Mail, Telefonnummern und
  // beschriftete Namen entfernt; der Worker speichert nichts.
  const API_BASE = window.Capacitor?.isNativePlatform?.()
    ? 'https://japan.iphilipp07-869.workers.dev'
    : '';
  function redact(text) {
    return String(text || '')
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[E-Mail]')
      .replace(/(\+|\b00)\d[\d ()/-]{7,}\d/g, '[Telefon]')
      .replace(
        /^.*\b(e-?mail|telefon|phone|tel\.?|mobil|passagier|passenger|reisende[rn]?|traveller|traveler|gast|guest name|name)\b\s*([:：]|\s{3,}).*$/gim,
        '',
      )
      .replace(/^M[1-4].{20}/gm, '') // Barcode-Inhalt beginnt mit dem Namen
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 6000);
  }
  async function aiExtract(kind, text) {
    if (navigator.onLine === false || !text || text.trim().length < 10) return null;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 25000);
      const res = await fetch(API_BASE + '/api/extract', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind,
          text: redact(text),
          ...(typeof getLanguage === 'function' ? { lang: getLanguage() } : {}),
        }),
      }).finally(() => clearTimeout(t));
      if (!res.ok) return null;
      const d = (await res.json())?.data;
      return d && typeof d === 'object' ? d : null;
    } catch (e) {
      console.warn('KI-Auslesen:', e.message || e);
      return null;
    }
  }

  // Ergebnisse zusammenführen: Barcode ist verlässlich (Flugnummer, Sitz), die Regeln danach,
  // die KI füllt nur, was noch fehlt. sources merkt sich, woher etwas kam (für den Prüfdialog).
  function mergeTransit(rules, codeInfo, ai, vision, structured) {
    const out = {
      train: '',
      dep: '',
      arr: '',
      terminal: '',
      gate: '',
      seat: '',
      from: '',
      to: '',
      date: '',
      note: '',
      kind: '',
      start: '',
      until: '',
    };
    const sources = new Set();
    const take = (src, label) => {
      if (!src) return;
      let used = false;
      for (const k of Object.keys(out)) {
        const v = k === 'train' ? src.train || src.number : src[k];
        if (!out[k] && typeof v === 'string' && v.trim()) {
          out[k] = v.trim();
          used = true;
        }
      }
      if (used) sources.add(label);
    };
    take(
      structured && structured.kind !== 'hotel' ? structured : null,
      _t('bookingread.src.mailDaten'),
    );
    take(codeInfo, _t('bookingread.src.barcode'));
    take(rules, _t('bookingread.src.text'));
    take(ai, _t('rest2.modA.ki'));
    take(vision, vision?.via || _t('bookingread.src.bildKi'));
    if (!/^\d{2}:\d{2}$/.test(out.dep)) out.dep = '';
    if (!/^\d{2}:\d{2}$/.test(out.arr)) out.arr = '';
    if (out.kind === 'rental') {
      /* Abholort bleibt, wie er ist */
    } else if (/^[A-Z]{3}$/.test(out.from)) out.from = airportLabel(out.from);
    // KI liefert gern "Tokyo, Japan (NRT-Narita Intl.)": auf Kürzel zurückführen
    else {
      const c = /\(([A-Z]{3})(?=[\s)\-–,])/.exec(out.from);
      if (c && AIRPORTS[c[1]]) out.from = airportLabel(c[1]);
    }
    out.from = out.from.slice(0, 60);
    return out.train || out.dep ? { value: out, sources: [...sources] } : null;
  }

  // ─── Bild-KI (Einstellungen → Bestätigungen lesen) ──────────────────────
  // Springt ein, wenn Regeln und Text-KI die wichtigen Angaben nicht finden: das Bild der
  // Bestätigung geht an ein Modell mit Bildverständnis – zuerst Puter (nur wenn dort schon
  // angemeldet, es wird nie ein Login geöffnet), sonst Cloudflare über den eigenen Worker.
  // Aus, solange nicht eingeschaltet: Bilder enthalten Namen, E-Mail und Telefonnummer.
  const VISION_KEY = 'tp_vision_ai';
  function visionEnabled() {
    try {
      return JSON.parse(localStorage.getItem(VISION_KEY) || 'false') === true;
    } catch (e) {
      return false;
    }
  }
  function setVisionEnabled(on) {
    try {
      localStorage.setItem(VISION_KEY, JSON.stringify(!!on));
    } catch (e) {
      window.softErr?.(e);
    }
  }
  // Anweisung je Art (Flug, Zug, Mietwagen, Unterkunft …) – dieselbe wie im Worker (features/extract-prompt.js)
  const visionPrompt = (mode) => window.TripExtractPrompt?.visionPrompt(mode) || '';
  const hhmm = (v) => {
    const m = /(\d{1,2})[:.](\d{2})/.exec(String(v || ''));
    return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
  };
  const s60 = (v, n) =>
    typeof v === 'string'
      ? v
          .replace(/[\u0000-\u001f\u007f]/g, ' ')
          .trim()
          .slice(0, n)
      : '';
  // Antwort der Puter-KI in dieselbe Form bringen wie die des Workers
  function visionFields(d) {
    if (!d || typeof d !== 'object') return null;
    const k = /^(flight|train|bus|ferry|rental|hotel|other)$/.test(d.kind) ? d.kind : 'other';
    if (k === 'hotel')
      return s60(d.hotel, 80)
        ? { hotel: s60(d.hotel, 80), checkout: hhmm(d.checkout_time), address: s60(d.address, 160) }
        : null;
    const o = {
      number: s60(d.number, 60),
      dep: hhmm(d.departure_time),
      arr: hhmm(d.arrival_time),
      date: /^\d{4}-\d{2}-\d{2}$/.test(d.departure_date || '') ? d.departure_date : '',
      from: s60(d.departure_place, 60),
      to: s60(d.arrival_place, 60),
      terminal: s60(d.terminal, 6),
      gate: s60(d.gate, 6),
      seat:
        k === 'rental'
          ? s60(d.booking_number, 30)
            ? `Nr. ${s60(d.booking_number, 30)}`
            : ''
          : s60(d.seat, 20),
      note: s60(d.note, 200),
      kind: k === 'other' ? '' : k,
    };
    if (k === 'rental' && o.to && !o.note.includes(o.to))
      o.note = returnNote(o.to + (o.note ? `, ${o.note}` : '')).slice(0, 200);
    return o.number || o.dep ? o : null;
  }
  function canvasToJpeg(canvas) {
    const c = fitCanvas(canvas, 1600);
    return new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.85));
  }
  async function visionExtract(canvas, mode = 'any') {
    if (!canvas || !visionEnabled() || navigator.onLine === false) return null;
    const blob = await canvasToJpeg(canvas);
    if (!blob) return null;
    // 1) Puter – nur wenn die Brücke läuft und man angemeldet ist
    try {
      if (
        typeof puterVision === 'function' &&
        typeof puterFrame !== 'undefined' &&
        puterFrame &&
        puterState?.signedIn
      ) {
        const raw = await puterVision(visionPrompt(mode), blob, 45000);
        const d = visionFields(
          typeof extractJsonObject === 'function' ? extractJsonObject(raw) : JSON.parse(raw),
        );
        if (d) return Object.assign(d, { via: `${_t('bookingread.src.bildKi')} (Puter)` });
      }
    } catch (e) {
      console.warn('Bild-KI (Puter):', e.message || e);
    }
    // 2) Cloudflare über den eigenen Worker
    try {
      const dataUrl = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(blob);
      });
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 45000);
      const res = await fetch(API_BASE + '/api/extract', {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: 'vision',
          mode,
          image: dataUrl,
          ...(typeof getLanguage === 'function' ? { lang: getLanguage() } : {}),
        }),
      }).finally(() => clearTimeout(t));
      if (!res.ok) return null;
      const d = (await res.json())?.data;
      return d && typeof d === 'object'
        ? Object.assign(d, { via: `${_t('bookingread.src.bildKi')} (Cloudflare)` })
        : null;
    } catch (e) {
      console.warn('Bild-KI (Cloudflare):', e.message || e);
      return null;
    }
  }

  // ─── Prüfdialog ─────────────────────────────────────────────────────────
  // Zeigt, was gelesen wurde; jedes Feld lässt sich vor dem Übernehmen ändern.
  function reviewDialog(kind, value, sources, current) {
    return new Promise((resolve) => {
      let dlg = document.getElementById('modal-booking-review');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'modal-booking-review';
        dlg.setAttribute('aria-labelledby', 'bookingReviewTitle');
        (document.getElementById('app') || document.body).appendChild(dlg);
      }
      // Leere Felder: sichtbar „nicht gefunden“, damit klar ist, was die Bestätigung nicht hergab
      const missing = [];
      const field = (id, label, v, attrs = '') => {
        const empty = !String(v || '').trim();
        if (empty) missing.push(label);
        return `<div class="form-group${empty ? ' br-missing' : ''}"><label for="${id}">${label}</label><input id="${id}" value="${esc(v || '')}" autocomplete="off" ${empty && !/type="time"/.test(attrs) ? `placeholder="${_t('rest.nichtGefunden')}"` : ''} ${attrs}></div>`;
      };
      const route = value.to
        ? _t('bookingread.misc.nachZiel', {
            to: /^[A-Z]{3}$/.test(value.to) ? airportLabel(value.to) : value.to,
          })
        : '';
      const dateTxt = value.date ? showDate(value.date) : '';
      const meta = [route, dateTxt].filter(Boolean).join(' · ');
      const replaced =
        kind === 'hotel'
          ? [
              current?.hotel,
              current?.checkout && _t('rest2.modA.checkOut', { t: current.checkout }),
            ]
              .filter(Boolean)
              .join(' · ')
          : [current?.train, current?.dep].filter(Boolean).join(' · ');
      dlg.innerHTML = `<h3 id="bookingReviewTitle">${kind === 'hotel' ? _t('bookingread.buchungenAusBestaetigungen.unterkunftUebernehmen') : value.kind === 'rental' ? _t('bookingread.buchungenAusBestaetigungen.mietwagenUebernehmen') : _t('bookingread.buchungenAusBestaetigungen.verbindungUebernehmen')}</h3>
                <div class="dialog-body">
                    <p class="form-hint">${_t('bookingread.buchungenAusBestaetigungen.gelesenAus')} ${esc(sources.join(', ') || _t('bookingread.buchungenAusBestaetigungen.text'))}${meta ? ` · ${esc(meta)}` : ''}${_t('rest2.dict.satzende')}${_t('bookingread.misc.bitteKurzPruefen')}</p>
                    ${replaced ? `<p class="form-hint">${_t('bookingread.buchungenAusBestaetigungen.ersetztReplaced', { replaced: esc(replaced) })}</p>` : ''}
                    ${
                      kind === 'hotel'
                        ? field(
                            'br-hotel',
                            _t('bookingread.field.unterkunft'),
                            value.hotel,
                            'maxlength="80"',
                          ) +
                          field(
                            'br-checkout',
                            _t('bookingread.field.checkOutBis'),
                            value.checkout,
                            'type="time"',
                          ) +
                          field(
                            'br-address',
                            _t('bookingread.field.adresse'),
                            value.address || '',
                            'maxlength="160"',
                          )
                        : value.kind === 'rental'
                          ? `
                    ${field('br-train', _t('bookingread.field.fahrzeug'), value.train, 'maxlength="60"')}
                    ${field('br-from', _t('bookingread.field.abholort'), value.from, 'maxlength="60"')}
                    ${field('br-dep', _t('bookingread.field.abholzeit'), value.dep, 'type="time"')}
                    ${field('br-seat', _t('bookingread.field.buchungsnr'), String(value.seat || '').replace(/^Nr\.\s*/, ''), 'maxlength="36"')}
                    ${field('br-until', _t('bookingread.buchungenAusBestaetigungen.rueckgabeAm'), value.until, 'type="date"')}
                    <p class="form-hint">${_t('bookingread.buchungenAusBestaetigungen.mitRueckgabedatumKommtDerMietwagen')}</p>
                    ${field('br-note', _t('bookingread.field.notiz'), value.note, 'maxlength="200"')}`
                          : `
                    ${field('br-train', _t('bookingread.field.flugZug'), value.train, 'maxlength="60"')}
                    ${field('br-from', _t('bookingread.buchungenAusBestaetigungen.abflughafenAbfahrtVon'), value.from, _t('bookingread.buchungenAusBestaetigungen.maxlength60PlaceholderZB'))}
                    <div class="input-row">
                        ${field('br-dep', _t('bookingread.buchungenAusBestaetigungen.abfahrtAbflug'), value.dep, 'type="time"')}
                        ${field('br-arr', _t('bookingread.buchungenAusBestaetigungen.ankunft'), value.arr, 'type="time"')}
                    </div>
                    <div class="input-row">
                        ${field('br-terminal', _t('transit.zugverbindungenZwischenStationen.terminal'), value.terminal, 'maxlength="20"')}
                        ${field('br-gate', _t('bookingread.field.gateGleis'), value.gate, 'maxlength="20"')}
                    </div>
                    ${field('br-seat', _t('bookingread.field.sitz'), value.seat, 'maxlength="40"')}`
                    }
                </div>
                <div class="dialog-actions">
                    <button type="button" class="btn" data-br="ok">${_t('bookingread.buchungenAusBestaetigungen.uebernehmen')}</button>
                    <button type="button" class="btn btn-secondary" data-br="cancel">${_t('bookingread.buchungenAusBestaetigungen.abbrechen')}</button>
                </div>`;
      if (missing.length)
        dlg
          .querySelector('.dialog-body .form-hint')
          ?.insertAdjacentHTML(
            'afterend',
            `<p class="form-hint br-missing-list">${_t('bookingread.buchungenAusBestaetigungen.nichtGefunden')} ${esc(missing.join(', '))} ${_t('bookingread.buchungenAusBestaetigungen.beiBedarfSelbstEintragen')}</p>`,
          );
      let result = null;
      dlg.querySelector('[data-br="ok"]').onclick = () => {
        const v = (id) => (dlg.querySelector('#' + id)?.value || '').trim();
        result =
          kind === 'hotel'
            ? { hotel: v('br-hotel'), checkout: v('br-checkout'), address: v('br-address') }
            : Object.assign(
                {},
                value,
                {
                  train: v('br-train'),
                  dep: v('br-dep'),
                  arr: v('br-arr'),
                  from: v('br-from'),
                  terminal: v('br-terminal'),
                  gate: v('br-gate'),
                  seat: v('br-seat'),
                },
                value.kind === 'rental' && v('br-seat')
                  ? { seat: `Nr. ${v('br-seat').replace(/^Nr\.\s*/, '')}` }
                  : {},
                dlg.querySelector('#br-note') ? { note: v('br-note') } : {},
                dlg.querySelector('#br-until') ? { until: v('br-until') } : {},
              );
        dlg.close();
      };
      dlg.querySelector('[data-br="cancel"]').onclick = () => dlg.close();
      dlg.addEventListener('close', () => resolve(result), { once: true });
      dlg.showModal();
    });
  }

  // Nach dem Anhängen (und beim erneuten Lesen): Daten lesen, prüfen lassen und eintragen.
  // quiet: automatischer Lauf beim Start – kein Dialog; eingetragen wird nur in leere Felder.
  async function suggest(docId, ref, quiet = false) {
    const toast = (msg) => {
      if (!quiet)
        typeof showResultToast === 'function' ? showResultToast(msg, 'ok') : showToast(msg);
    };
    const hotel = /^hotel:(-?\d+(?:\.\d+)?)$/.exec(ref || '');
    const isTransit =
      ref === 'arrival' || ref === 'return' || /^leg:-?\d+(\.\d+)?$/.test(ref || '');
    if (!hotel && !isTransit) return true;
    if (typeof places === 'undefined') return true;
    toast(
      hotel
        ? _t('bookingread.buchungenAusBestaetigungen.leseHotelnamenAusDerBestaetigung')
        : _t('bookingread.buchungenAusBestaetigungen.leseVerbindungAusDerBestaetigung'),
    );
    let read;
    try {
      read = await readDocument(docId, isTransit);
    } catch (e) {
      console.warn('Buchung lesen:', e);
      toast(_t('bookingread.buchungenAusBestaetigungen.bestaetigungKonnteNichtGelesenWerden'));
      return false;
    }
    const text = String(read.text || '');
    const codeInfo = (read.codes || []).map((c) => parseBCBP(c)).find(Boolean) || null;
    if (!text.trim() && !codeInfo && !read.ld && !(read.canvas && visionEnabled())) {
      toast(_t('bookingread.buchungenAusBestaetigungen.keinTextInDerBestaetigung'));
      return true;
    }
    return hotel
      ? applyHotel(Number(hotel[1]), text, toast, quiet, read.canvas, read.ld)
      : applyTransit(ref, text, codeInfo, toast, quiet, read.canvas, read.ld);
  }
  async function applyHotel(pid, text, toast, quiet, canvas, ld, preAi) {
    const sl = ld && ld.kind === 'hotel' ? ld : null;
    let name = sl?.hotel || extractHotelName(text),
      checkout = sl?.checkout || extractCheckout(text),
      address = sl?.address || extractHotelAddress(text);
    const sources = new Set(
      sl
        ? [_t('bookingread.src.mailDaten')]
        : name || checkout || address
          ? [_t('bookingread.src.text')]
          : [],
    );
    // KI liest bei jeder angehängten Bestätigung mit (nicht beim stillen Nachlesen, wenn schon alles da ist)
    if (!sl && (!name || !checkout || !quiet)) {
      if (!quiet && !name) toast(_t('bookingread.buchungenAusBestaetigungen.frageDieKiNachDem'));
      const ai = preAi || (text.trim() ? await aiExtract('hotel', text) : null);
      if (!name && ai?.hotel) {
        name = ai.hotel;
        sources.add(_t('rest2.modA.ki'));
      }
      if (!checkout && /^\d{2}:\d{2}$/.test(ai?.checkout || '')) {
        checkout = ai.checkout;
        sources.add(_t('rest2.modA.ki'));
      }
      if (!address && looksLikeAddress(ai?.address)) {
        address = String(ai.address).replace(/\s+/g, ' ').trim().slice(0, 160);
        sources.add(_t('rest2.modA.ki'));
      }
    }
    if (!name && canvas && visionEnabled()) {
      if (!quiet) toast(_t('bookingread.buchungenAusBestaetigungen.lasseDieBildKiDie'));
      const v = await visionExtract(canvas, 'hotel');
      if (v?.hotel) {
        name = v.hotel;
        sources.add(v.via || _t('bookingread.src.bildKi'));
      }
      if (!checkout && v?.checkout) checkout = v.checkout;
      if (!address && v?.address) address = v.address;
    }
    const p = places.find((x) => Number(x.id) === pid);
    if (!p) return true;
    // Kein Name, aber eine Adresse: eingetragenen Namen behalten, sonst den Titel nehmen. Beim stillen Nachlesen
    // zählt nur der Titel im Beleg – sonst bekäme ein inzwischen geändertes Hotel die alte Adresse.
    if (!name && address)
      name =
        (!quiet && p.hotel) ||
        extractStayTitle(text) ||
        _t('bookingread.misc.unterkunftIn', { city: clean(p.name) });
    if (!name) {
      toast(_t('bookingread.buchungenAusBestaetigungen.keinenHotelnamenGefundenBitteSelbst'));
      return true;
    }
    const newCheckout = checkout && checkout !== p.checkout;
    const newAddress = !!address && address !== (p.hotelAddress || '');
    if (p.hotel === name && !newCheckout && !newAddress) {
      toast(_t('bookingread.buchungenAusBestaetigungen.hotelNameIstSchonEingetragen', { name }));
      return true;
    }
    if (quiet) {
      if (!p.checkout && checkout) {
        p.checkout = checkout;
        saveData();
      }
      if (!p.hotel || (p.hotel === name && address && !p.hotelAddress))
        await saveHotel(pid, name, address);
      return true;
    }
    const ok = await reviewDialog(
      'hotel',
      { hotel: name, checkout, address },
      [...sources],
      p.hotel ? { hotel: p.hotel, checkout: p.checkout, address: p.hotelAddress || '' } : null,
    );
    const chosen = ok && ok.hotel.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!chosen) return true;
    const co = /^\d{2}:\d{2}$/.test(ok.checkout || '') ? ok.checkout : '';
    if (co && co !== p.checkout) {
      p.checkout = co;
      if (p.hotel === chosen) saveData();
    }
    const addr = String(ok.address || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    toast(
      _t('bookingread.buchungenAusBestaetigungen.hotelChosenEingetragenP', {
        chosen,
        p: co ? _t('bookingread.buchungenAusBestaetigungen.checkOutBisCo', { co }) : '',
      }),
    );
    if (p.hotel !== chosen || addr !== (p.hotelAddress || '')) await saveHotel(pid, chosen, addr);
    return true;
  }
  // Zielfeld der Verbindung: Anreise = Station 1, Rückreise = reiseweit, Etappe = Zielstation.
  function transitSlot(ref) {
    if (ref === 'arrival')
      return {
        get: () => places[0]?.transit || null,
        set: (v) => {
          if (places[0]) places[0].transit = v;
        },
      };
    if (ref === 'return')
      return {
        get: () => window.tripBooking?.return || null,
        set: (v) => {
          window.tripBooking.return = v;
        },
      };
    const p = places.find((x) => Number(x.id) === Number(ref.slice(4)));
    return p
      ? {
          get: () => p.transit || null,
          set: (v) => {
            p.transit = v;
          },
        }
      : null;
  }
  // Art der Verbindung für die Anweisung an die Bild-KI (nach gewähltem Verkehrsmittel)
  function modeForRef(ref) {
    let tr = '';
    if (ref === 'arrival') tr = typeof arrivalTransport !== 'undefined' ? arrivalTransport : '';
    else if (ref === 'return') tr = typeof returnTransport !== 'undefined' ? returnTransport : '';
    else {
      const m = /^leg:(-?\d+(?:\.\d+)?)$/.exec(ref || '');
      const p = m && places.find((x) => Number(x.id) === Number(m[1]));
      tr = p?.transport || '';
    }
    const label = typeof transportMode === 'function' ? transportMode(tr || '').label : '';
    return window.TripExtractPrompt?.modeOfLabel(label) || 'any';
  }
  // Mietwagen-Bestätigung an einer Verbindung ohne gewähltes Verkehrsmittel: „Mietwagen“ eintragen
  function setRentalMode(ref) {
    const unset = (v) => !v || /^ausstehend$/i.test(String(v).trim());
    const m = /^leg:(-?\d+(?:\.\d+)?)$/.exec(ref || '');
    if (m) {
      const p = places.find((x) => Number(x.id) === Number(m[1]));
      if (p && unset(p.transport)) p.transport = 'Mietwagen';
    }
  }
  // Verkehrsmittel aus dem ausgelesenen Beleg: Art aus der Quelle (Mail-Daten, KI, Bild), sonst aus der Nummer.
  const MODE_BY_KIND = {
    flight: 'Flug',
    train: 'Zug',
    bus: 'Bus',
    ferry: 'Fähre',
    rental: 'Mietwagen',
  };
  function modeOfBooking(v, hasBarcode) {
    if (MODE_BY_KIND[v.kind]) return MODE_BY_KIND[v.kind];
    const n = String(v.train || '').trim();
    if (!n) return '';
    const airport = /^[A-Z]{3}$/.test(v.from || '') || /\([A-Z]{3}\)/.test(v.from || '');
    if (/^[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/.test(n) && (airport || v.terminal || v.gate || hasBarcode))
      return 'Flug';
    if (
      /nozomi|hikari|kodama|sakura|mizuho|tsubame|hayabusa|komachi|kagayaki|yamabiko|shinkansen|limited express|\bICE\b|\bTGV\b|eurostar|intercity|\bIC\b|regional|\bzug\b|\btrain\b/i.test(
        n,
      )
    )
      return 'Zug';
    return '';
  }
  // Erkanntes Verkehrsmittel an Anreise, Etappe oder Rückreise eintragen. Beim stillen Nachlesen nur,
  // wenn noch keins gewählt ist; sonst ersetzt der gelesene Beleg die bisherige Wahl.
  function setDetectedMode(ref, mode, quiet) {
    if (!mode) return false;
    const unset = (v) => !v || /^ausstehend$/i.test(String(v).trim());
    const label = (v) => (typeof transportMode === 'function' ? transportMode(v || '').label : '');
    const apply = (cur, set) => {
      if (label(cur) === mode || (quiet && !unset(cur))) return false;
      set(mode);
      return true;
    };
    if (ref === 'arrival') return apply(arrivalTransport, (v) => (arrivalTransport = v));
    if (ref === 'return') return apply(returnTransport, (v) => (returnTransport = v));
    const m = /^leg:(-?\d+(?:\.\d+)?)$/.exec(ref || '');
    const p = m && places.find((x) => Number(x.id) === Number(m[1]));
    return p ? apply(p.transport, (v) => (p.transport = v)) : false;
  }
  async function applyTransit(ref, text, codeInfo, toast, quiet, canvas, ld) {
    const rules = extractTransit(text);
    const sl = ld && ld.kind !== 'hotel' ? ld : null;
    let merged = mergeTransit(rules, codeInfo, null, null, sl);
    const complete = (m) => !!(m && m.value.train && m.value.dep);
    // KI liest bei jeder angehängten Bestätigung mit und ergänzt, was Mail-Daten, Barcode und Regeln nicht hergeben.
    // Beim stillen Nachlesen nur, wenn Flug/Zug oder Abfahrt fehlen.
    let ai = null;
    if (!(sl && complete(merged)) && (!complete(merged) || !quiet) && text.trim()) {
      if (!quiet)
        toast(
          complete(merged)
            ? _t('bookingread.buchungenAusBestaetigungen.kiPrueftDieBestaetigung')
            : _t('bookingread.buchungenAusBestaetigungen.frageDieKiNachDen'),
        );
      ai = await aiExtract('transit', text);
      if (ai) merged = mergeTransit(rules, codeInfo, ai, null, sl);
    }
    // Bild-KI als letzte Stufe (nur wenn eingeschaltet)
    if (!complete(merged) && canvas && visionEnabled()) {
      if (!quiet) toast(_t('bookingread.buchungenAusBestaetigungen.lasseDieBildKiDie'));
      const v = await visionExtract(canvas, modeForRef(ref));
      if (v) merged = mergeTransit(rules, codeInfo, ai, v, sl);
    }
    const slot = transitSlot(ref);
    if (!slot) return true;
    if (!merged) {
      toast(_t('bookingread.buchungenAusBestaetigungen.keineZugFlugOderMietwagendaten'));
      return true;
    }
    const cur = slot.get();
    let pick = merged.value;
    if (quiet) {
      if (cur && cur.train) {
        // Belegte Verbindung beim Start nie überschreiben – nur den Abflughafen ergänzen,
        // wenn er fehlt und die Bestätigung zur selben Verbindung gehört.
        const norm = (x) =>
          String(x || '')
            .replace(/\s+/g, '')
            .toUpperCase();
        const add = {};
        if (norm(cur.train) === norm(pick.train)) {
          if (!cur.from && pick.from) add.from = pick.from;
          if (!cur.arr && /^\d{2}:\d{2}$/.test(pick.arr || '')) add.arr = pick.arr;
        }
        if (Object.keys(add).length) {
          slot.set(normTransit({ ...cur, ...add }));
          saveData();
        }
        return true;
      }
    } else {
      const ok = await reviewDialog(
        'transit',
        pick,
        merged.sources,
        cur && (cur.train || cur.dep) ? cur : null,
      );
      if (!ok) return true;
      pick = ok;
    }
    const value = normTransit({
      note: pick.note || cur?.note || '',
      train: pick.train,
      dep: /^\d{2}:\d{2}$/.test(pick.dep) ? pick.dep : '',
      arr: /^\d{2}:\d{2}$/.test(pick.arr || '') ? pick.arr : '',
      from: pick.from || '',
      terminal: pick.terminal || '',
      gate: pick.gate || '',
      seat: pick.seat || '',
    });
    if (!value) return true;
    slot.set(value);
    const modeSet = setDetectedMode(ref, modeOfBooking(pick, !!codeInfo), quiet);
    if (!modeSet && pick.kind === 'rental') setRentalMode(ref);
    // Nur nach Bestätigung im Prüfdialog, nie beim stillen Nachlesen
    const until = /^\d{4}-\d{2}-\d{2}$/.test(pick.until || '') ? pick.until : '';
    const more =
      !quiet && pick.kind === 'rental' && until ? spreadRental(ref, value, pick.start, until) : 0;
    saveData();
    if (more || modeSet) {
      try {
        window.renderPlaces?.();
        window.renderDayPlan?.();
      } catch (e) {
        window.softErr?.(e);
      }
    }
    const found = [
      value.train,
      value.from && _t('leave.ab', { name: value.from }),
      value.dep && _t('bookingread.buchungenAusBestaetigungen.abfahrtDep', { dep: value.dep }),
      value.arr && _t('bookingread.buchungenAusBestaetigungen.ankunftArr', { arr: value.arr }),
      value.terminal && _t('rest2.modA.terminal', { v: value.terminal }),
      value.gate && _t('rest2.modA.gate', { v: value.gate }),
      value.seat &&
        (/^Nr\.\s/.test(value.seat)
          ? _t('rest2.modA.nr', { v: value.seat.replace(/^Nr\.\s*/, '') })
          : _t('rest2.modA.sitz', { v: value.seat })),
    ]
      .filter(Boolean)
      .join(' · ');
    toast(
      _t('bookingread.misc.eingetragen', { found }) +
        (more
          ? _t(more === 1 ? 'bookingread.misc.auchInEine' : 'bookingread.misc.auchInN', {
              n: more,
              until: showDate(until, true),
            })
          : ''),
    );
    return true;
  }
  // Reisetag einer Verbindung: Anreise = Ankunft an Station 1, Etappe = Ankunft an der Zielstation, Rückreise = Ende.
  function legDate(ref) {
    if (typeof computedData === 'undefined') return '';
    if (ref === 'arrival') return computedData[0]?.isoStart || '';
    if (ref === 'return') return computedData[places.length - 1]?.isoEnd || '';
    const m = /^leg:(-?\d+(?:\.\d+)?)$/.exec(ref || '');
    const i = m ? places.findIndex((x) => Number(x.id) === Number(m[1])) : -1;
    return i >= 0 ? computedData[i]?.isoStart || '' : '';
  }
  // Mietwagen bis zur Rückgabe: in alle späteren Etappen eintragen, deren Reisetag im Mietzeitraum liegt
  // und die noch kein anderes Verkehrsmittel haben. Liefert die Zahl der zusätzlich belegten Etappen.
  function spreadRental(ref, value, start, until) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until || '')) return 0;
    const from = legDate(ref) || start || '';
    if (!from || from > until) return 0;
    const free = (tr) => {
      const label = typeof transportMode === 'function' ? transportMode(tr || '').label : '';
      return (
        !tr ||
        /^ausstehend$/i.test(String(tr).trim()) ||
        label === 'Mietwagen' ||
        /mietwagen|rental|auto/i.test(String(tr))
      );
    };
    const norm = (x) =>
      String(x || '')
        .replace(/\s+/g, '')
        .toUpperCase();
    const copy = normTransit({ train: value.train, seat: value.seat, note: value.note });
    let n = 0;
    const refs = places
      .slice(1)
      .map((p) => `leg:${Number(p.id)}`)
      .concat(['return']);
    for (const r of refs) {
      if (r === ref) continue;
      const d = legDate(r);
      if (!d || d <= from || d > until) continue;
      const tr =
        r === 'return'
          ? typeof returnTransport !== 'undefined'
            ? returnTransport
            : ''
          : places.find((x) => `leg:${Number(x.id)}` === r)?.transport;
      if (!free(tr)) continue;
      const slot = transitSlot(r),
        cur = slot?.get();
      if (!slot || (cur && cur.train && norm(cur.train) !== norm(value.train))) continue;
      if (cur && norm(cur.train) === norm(value.train) && cur.seat === copy.seat) continue;
      slot.set(normTransit({ ...(cur || {}), ...copy }));
      if (r === 'return') {
        if (!returnTransport) returnTransport = 'Mietwagen';
      } else setRentalMode(r);
      n++;
    }
    return n;
  }
  // Eine Bestätigung neu lesen (Aktualisieren-Teil der Pille); ohne docId alle Bestätigungen der Unterkunft.
  // Hotelbuchung ohne Verknüpfung (unter Dokumente abgelegt): Station über das Anreisedatum finden,
  // Dokument dort anhängen und den Hotelnamen eintragen. Liefert die Verknüpfung oder ''.
  function stationForStay(checkin, checkout) {
    if (!checkin || typeof places === 'undefined' || typeof computedData === 'undefined')
      return null;
    let best = null;
    places.forEach((p, i) => {
      const cd = computedData[i];
      if (!cd?.isoStart) return;
      const score =
        cd.isoStart === checkin
          ? 3
          : checkout && cd.isoEnd === checkout && checkin >= cd.isoStart
            ? 2
            : checkin >= cd.isoStart && checkin < (cd.isoEnd || cd.isoStart)
              ? 1
              : 0;
      if (score && (!best || score > best.score)) best = { p, score };
    });
    return best ? best.p : null;
  }
  async function autoLink(docId) {
    const toast = (msg) =>
      typeof showResultToast === 'function' ? showResultToast(msg, 'ok') : showToast(msg);
    let read;
    try {
      read = await readDocument(docId, false);
    } catch (e) {
      console.warn('Buchung lesen:', e);
      return '';
    }
    const text = String(read.text || '');
    const sl = read.ld && read.ld.kind === 'hotel' ? read.ld : null;
    let { checkin, checkout } = sl
      ? { checkin: sl.checkin, checkout: sl.checkoutDate }
      : extractStayDates(text);
    let ai = null;
    if (!checkin && text.trim()) {
      ai = await aiExtract('hotel', text);
      checkin = ai?.checkin || '';
      checkout = checkout || ai?.checkoutDate || '';
    }
    const p = stationForStay(checkin, checkout);
    if (!p) {
      if (checkin)
        toast(
          _t('bookingread.buchungenAusBestaetigungen.buchungAbJoinPasstZu', {
            join: showDate(checkin, true),
          }),
        );
      return '';
    }
    const ref = `hotel:${Number(p.id)}`;
    if (!(await window.documentsFeature?.setRef?.(docId, ref))) return '';
    await applyHotel(Number(p.id), text, toast, false, read.canvas, read.ld, ai);
    return ref;
  }
  async function scanRef(ref, docId) {
    const docs = (window.documentsFeature?.byRef?.(ref) || []).filter(
      (d) => !docId || d.id === docId,
    );
    if (!docs.length) return;
    if (typeof showResultToast === 'function')
      showResultToast(_t('bookingread.buchungenAusBestaetigungen.leseBestaetigungErneut'), 'ok');
    for (const d of docs) await suggest(d.id, ref, false);
  }
  // Einmalig nach dem Update: alle schon vorhandenen Bestätigungen auslesen.
  // Erledigte IDs stehen in tp_booking_scanned; gelesen wird nur, was dort noch fehlt.
  const SCANNED_KEY = 'tp_booking_scanned',
    RESCAN_KEY = 'tp_booking_rescan_v5',
    RESCAN_HOTEL_KEY = 'tp_booking_rescan_hotel_v1';
  function scannedIds() {
    try {
      return new Set(JSON.parse(localStorage.getItem(SCANNED_KEY) || '[]'));
    } catch (e) {
      return new Set();
    }
  }
  async function scanExisting() {
    const api = window.documentsFeature?.sync;
    if (!api || typeof places === 'undefined' || !places.length) return;
    const done = scannedIds();
    const all = (await api.all()).filter(
      (d) => /^(hotel:|leg:|arrival$|return$)/.test(d.ref || '') && !done.has(d.id),
    );
    for (const d of all) {
      const ok = await suggest(d.id, d.ref, true);
      if (ok) {
        done.add(d.id);
        try {
          localStorage.setItem(SCANNED_KEY, JSON.stringify([...done]));
        } catch (e) {
          window.softErr?.(e);
        }
      }
    }
    // Erkennung verbessert (Fluglinie ausgeschrieben, Expedia-Layout): Bestätigungen von Verbindungen,
    // die noch leer sind, einmalig erneut lesen. Belegte Verbindungen bleiben unberührt (keine Rückfrage).
    let again;
    try {
      again = new Set(JSON.parse(localStorage.getItem(RESCAN_KEY) || '[]'));
    } catch (e) {
      again = new Set();
    }
    const empty = (await api.all()).filter(
      (d) =>
        /^(leg:|arrival$|return$)/.test(d.ref || '') &&
        !again.has(d.id) &&
        !hasFullTransit(transitSlot(d.ref)?.get()),
    );
    for (const d of empty) {
      if (hasFullTransit(transitSlot(d.ref)?.get())) continue; // inzwischen von einer anderen Bestätigung gefüllt
      const ok = await suggest(d.id, d.ref, true);
      if (ok) {
        again.add(d.id);
        try {
          localStorage.setItem(RESCAN_KEY, JSON.stringify([...again]));
        } catch (e) {
          window.softErr?.(e);
        }
      }
    }
    // Hotelnamen-Erkennung verbessert (zerlegte Wörter in Booking.com-PDFs): Bestätigungen an Stationen
    // ohne Hotel einmalig erneut lesen. Eingetragen wird nur in leere Felder.
    let hot;
    try {
      hot = new Set(JSON.parse(localStorage.getItem(RESCAN_HOTEL_KEY) || '[]'));
    } catch (e) {
      hot = new Set();
    }
    const noHotel = (await api.all()).filter(
      (d) =>
        /^hotel:/.test(d.ref || '') &&
        !hot.has(d.id) &&
        places.some((p) => `hotel:${Number(p.id)}` === d.ref && !p.hotel),
    );
    for (const d of noHotel) {
      const ok = await suggest(d.id, d.ref, true);
      if (ok) {
        hot.add(d.id);
        try {
          localStorage.setItem(RESCAN_HOTEL_KEY, JSON.stringify([...hot]));
        } catch (e) {
          window.softErr?.(e);
        }
      }
    }
  }
  // Nach dem Start, wenn Reisedaten und Dokumente geladen sind. Ohne Netz einfach später erneut.
  if (typeof window.document !== 'undefined' && typeof setTimeout === 'function')
    setTimeout(() => {
      scanExisting().catch((e) => console.warn('Bestätigungen nachlesen:', e));
    }, 4000);

  // Schalter unter Einstellungen → Bestätigungen lesen
  function bindVisionSwitch() {
    const cb = document.getElementById('vision-ai-on');
    if (!cb || cb.dataset.bound) return;
    cb.dataset.bound = '1';
    cb.checked = visionEnabled();
    cb.addEventListener('change', () => {
      setVisionEnabled(cb.checked);
      if (typeof showToast === 'function')
        showToast(
          cb.checked
            ? _t('bookingread.buchungenAusBestaetigungen.bildKiFuerBestaetigungenEingeschaltet')
            : _t('bookingread.buchungenAusBestaetigungen.bildKiFuerBestaetigungenAusgeschaltet'),
        );
    });
  }
  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', bindVisionSwitch);
    else bindVisionSwitch();
  }
  window.bookingRead = {
    spreadRental,
    modeOfBooking,
    ocr,
    readMailText,
    htmlToText,
    structuredBooking,
    mailRead,
    extractHotelName,
    extractHotelAddress,
    joinTextItems,
    extractStayDates,
    stationForStay,
    autoLink,
    extractTransit,
    pdfSource,
    labelLinesFromWords,
    suggest,
    scanRef,
    loadPdfJs,
    parseBCBP,
    redact,
    mergeTransit,
    airportLabel,
    extractCheckout,
    visionEnabled,
    setVisionEnabled,
    visionFields,
    prepareForOcr,
    decodeBarcodes,
    applyTransit: (ref, text, codeInfo, quiet, canvas) =>
      applyTransit(
        ref,
        text,
        codeInfo,
        (msg) =>
          typeof showResultToast === 'function' ? showResultToast(msg, 'ok') : showToast(msg),
        quiet,
        canvas,
      ),
  };
})();
